import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';

/**
 * 自习室聊天室（2026-11-27 新增）
 *
 * 原来的 StudyWithMiku 把聊天存在 Cloudflare D1 + Durable Object 里，
 * 每个房间一个常驻对象、WebSocket 直接在对象里广播。
 * 现在我们自己的服务器上跑，规则照搬，存储换成 PostgreSQL：
 *   · 房间固定一间（classhub），留 room_id 字段是为了以后真能分房间；
 *   · 消息主键用客户端生成的 id（前端叫 clientId）→ 断网重发不会变两条；
 *   · 撤回 / 管理员删除都是「打标记」，不真删（留证据，也能审计）。
 */

export const CHAT_ROOM_ID = 'classhub';
const CHAT_ROOM_NAME = '示例班级自习室';

export const MAX_MESSAGE_LENGTH = 500;
export const HISTORY_PAGE_SIZE = 50;
export const HISTORY_PAGE_LIMIT = 100;
/** 撤回时限：自己的消息 2 分钟内可以撤回（管理员不受限制） */
export const RECALL_WINDOW_MS = 2 * 60 * 1000;

const STICKER_MESSAGE_PATTERN = /^\[sticker:\d{1,4}\]$/;
const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export type ChatMessageView = {
  id: string;
  roomId: string;
  userId: number | null;
  username: string;
  content: string;
  location: string;
  createdAt: string;
  recalledAt: string | null;
  recalledBy: number | null;
  recalledReason: string;
};

const toView = (row: {
  id: string;
  roomId: string;
  userId: number | null;
  username: string;
  content: string;
  location: string;
  createdAt: Date;
  recalledAt: Date | null;
  recalledBy: number | null;
  recalledReason: string;
}): ChatMessageView => ({
  id: row.id,
  roomId: row.roomId,
  userId: row.userId,
  username: row.username,
  content: row.recalledAt ? '' : row.content,
  location: row.location,
  createdAt: row.createdAt.toISOString(),
  recalledAt: row.recalledAt ? row.recalledAt.toISOString() : null,
  recalledBy: row.recalledBy,
  recalledReason: row.recalledReason,
});

export const sanitizeClientId = (value: unknown): string => {
  const str = String(value ?? '').trim();
  return CLIENT_ID_PATTERN.test(str) ? str : '';
};

export const sanitizeContent = (value: unknown): string => {
  const str = String(value ?? '').trim().slice(0, MAX_MESSAGE_LENGTH);
  if (str.startsWith('[sticker:')) {
    return STICKER_MESSAGE_PATTERN.test(str) ? str : '';
  }
  return str;
};

export const sanitizeUsername = (value: unknown): string =>
  String(value ?? '').trim().slice(0, 40);

/** 确保房间那一行存在（第一次发消息时建） */
export const ensureRoom = async (): Promise<void> => {
  await prisma.chatRoom.upsert({
    where: { id: CHAT_ROOM_ID },
    create: { id: CHAT_ROOM_ID, name: CHAT_ROOM_NAME },
    update: {},
  });
};

/**
 * 取一页聊天记录（按时间正序返回）。
 * 传 before（毫秒时间戳）就是「再往上翻一页」。
 */
export const listMessages = async (options: { before?: number | null; limit?: number } = {}) => {
  const limit = Math.min(
    Math.max(1, Math.floor(options.limit ?? HISTORY_PAGE_SIZE)),
    HISTORY_PAGE_LIMIT,
  );
  const before = typeof options.before === 'number' && options.before > 0 ? new Date(options.before) : null;

  const rows = await prisma.chatMessage.findMany({
    where: {
      roomId: CHAT_ROOM_ID,
      ...(before ? { createdAt: { lt: before } } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  return {
    messages: page.reverse().map(toView),
    hasMore,
  };
};

/**
 * 存一条消息。
 * 返回 'saved' = 新消息；'duplicate' = 这条 id 已经存在（前端重发，不用再广播一遍）。
 */
export const saveMessage = async (input: {
  id: string;
  userId: number | null;
  username: string;
  content: string;
  location?: string;
}): Promise<{ status: 'saved' | 'duplicate'; message: ChatMessageView }> => {
  await ensureRoom();

  const existing = await prisma.chatMessage.findUnique({ where: { id: input.id } });
  if (existing) {
    return { status: 'duplicate', message: toView(existing) };
  }

  const created = await prisma.chatMessage.create({
    data: {
      id: input.id,
      roomId: CHAT_ROOM_ID,
      userId: input.userId,
      username: sanitizeUsername(input.username) || '同学',
      content: input.content,
      location: (input.location ?? '').slice(0, 20),
    },
  });

  return { status: 'saved', message: toView(created) };
};

/**
 * 撤回 / 删除一条消息（2026-11-27 改：把「撤回」和「删除」拆成两个动作）
 *   · 撤回（asModerator = false）：**所有人都一样**，只能撤回自己的，**2 分钟内**
 *     —— 管理员也不例外，自己发的超时同样撤不回
 *   · 删除（asModerator = true）：管理员专用，任何人的消息、任何时间都能删
 */
export const recallMessage = async (input: {
  messageId: string;
  operatorId: number;
  canModerate: boolean;
  asModerator?: boolean;
  reason?: string;
}): Promise<ChatMessageView> => {
  const message = await prisma.chatMessage.findUnique({ where: { id: input.messageId } });
  if (!message) throw ApiError.notFound('这条消息不存在');
  if (message.recalledAt) throw ApiError.badRequest('这条消息已经撤回 / 删除了');

  const isOwner = message.userId !== null && message.userId === input.operatorId;
  const asModerator = Boolean(input.asModerator);

  if (asModerator) {
    if (!input.canModerate) throw ApiError.forbidden('只有管理员能删除别人的消息');
  } else {
    if (!isOwner) throw ApiError.forbidden('只能撤回自己发的消息');
    if (Date.now() - message.createdAt.getTime() > RECALL_WINDOW_MS) {
      throw ApiError.forbidden('超过 2 分钟了，撤不回来了（可以找管理员删）');
    }
  }

  const updated = await prisma.chatMessage.update({
    where: { id: message.id },
    data: {
      recalledAt: new Date(),
      recalledBy: input.operatorId,
      recalledReason: (input.reason ?? (asModerator && !isOwner ? '管理员删除' : '')).slice(0, 60),
    },
  });

  return toView(updated);
};

/** 把一条消息原样取出来（广播撤回事件时要用到 userId） */
export const getMessage = async (messageId: string): Promise<ChatMessageView | null> => {
  const row = await prisma.chatMessage.findUnique({ where: { id: messageId } });
  return row ? toView(row) : null;
};

// ===== 封号 / 禁言（只封自习室） =====

export type StudyBanView = {
  id: number;
  userId: number;
  username: string;
  reason: string;
  permanent: boolean;
  until: string | null;
  createdAt: string;
  revokedAt: string | null;
};

/** 这个人现在有没有生效中的封禁（permanent 或 until 未到） */
export const getActiveBan = async (userId: number) => {
  const now = new Date();
  return prisma.studyBan.findFirst({
    where: {
      userId,
      revokedAt: null,
      OR: [{ permanent: true }, { until: { gt: now } }],
    },
    orderBy: { createdAt: 'desc' },
  });
};

export const isBanned = async (userId: number): Promise<boolean> => Boolean(await getActiveBan(userId));

/**
 * 封号（只影响自习室聊天，不影响主站）。
 * minutes = 0 且 permanent = false → 视为无效，要求至少 1 分钟。
 */
export const banUser = async (input: {
  userId: number;
  operatorId: number;
  minutes?: number | null;
  permanent?: boolean;
  reason?: string;
}) => {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { name: true } });
  if (!user) throw ApiError.notFound('这个学生不存在');

  const permanent = Boolean(input.permanent);
  let until: Date | null = null;
  if (!permanent) {
    const minutes = Math.floor(Number(input.minutes ?? 0));
    if (!Number.isFinite(minutes) || minutes <= 0) {
      throw ApiError.badRequest('封号时长至少 1 分钟（或者选「永久」）');
    }
    until = new Date(Date.now() + minutes * 60 * 1000);
  }

  const created = await prisma.studyBan.create({
    data: {
      userId: input.userId,
      reason: (input.reason ?? '').slice(0, 100),
      permanent,
      until,
      createdBy: input.operatorId,
    },
  });

  return { ...created, username: user.name };
};

/** 解封（把生效中的记录标成已撤销） */
export const revokeBan = async (banId: number) => {
  const ban = await prisma.studyBan.findUnique({ where: { id: banId } });
  if (!ban) throw ApiError.notFound('没有这条封禁记录');
  if (ban.revokedAt) throw ApiError.badRequest('这条封禁已经解除过了');

  return prisma.studyBan.update({ where: { id: banId }, data: { revokedAt: new Date() } });
};

/** 封禁名单（默认只看生效中的） */
export const listBans = async (options: { includeExpired?: boolean } = {}): Promise<StudyBanView[]> => {
  const now = new Date();
  const rows = await prisma.studyBan.findMany({
    where: options.includeExpired
      ? {}
      : {
          revokedAt: null,
          OR: [{ permanent: true }, { until: { gt: now } }],
        },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  const userIds = Array.from(new Set(rows.map((row) => row.userId)));
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })
    : [];
  const nameOf = new Map(users.map((user) => [user.id, user.name]));

  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    username: nameOf.get(row.userId) ?? `#${row.userId}`,
    reason: row.reason,
    permanent: row.permanent,
    until: row.until ? row.until.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
  }));
};

/**
 * 清理：7 天前的聊天记录自动清掉（上游也是这个策略）。
 * 由 server 启动时 + 每天定时跑一次。
 */
export const cleanupOldMessages = async (days = 7): Promise<number> => {
  const before = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const result = await prisma.chatMessage.deleteMany({ where: { createdAt: { lt: before } } });
  return result.count;
};
