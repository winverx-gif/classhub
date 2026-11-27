import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
import { avatarUrlOf } from '../utils/avatar';
import { emitToUser } from '../socket';
import { createNotification } from './notificationService';
import { hasCapability } from '../utils/permissions';

export const FEEDBACK_KINDS = ['suggestion', 'bug', 'appeal'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_KIND_LABEL: Record<FeedbackKind, string> = {
  suggestion: '意见 / 建议',
  bug: '问题反馈',
  appeal: '积分申诉',
};

export const FEEDBACK_STATUS_LABEL: Record<string, string> = {
  pending: '待处理',
  done: '已处理',
  rejected: '已驳回',
};

interface FeedbackRow {
  id: number;
  userId: number | null;
  kind: string;
  content: string;
  anonymous: boolean;
  status: string;
  reply: string | null;
  scoreRecordId: number | null;
  createdAt: Date;
  handledAt: Date | null;
  user?: { id: number; name: string; avatar?: string | null; group?: { name: string } | null } | null;
  /** 2026-11-26：处理人（回复者），用来显示「谁回复的」 */
  handler?: { id: number; name: string } | null;
  /** 2026-09-29（站长第 3 条）：申诉要能按「科目 / 积分员」筛，所以把申诉对应的那条积分记录带上 */
  scoreRecord?: { subject: string; value: number; operator: { name: string } | null } | null;
}

const toDto = (row: FeedbackRow, viewerId?: number) => ({
  id: row.id,
  kind: row.kind,
  kindLabel: FEEDBACK_KIND_LABEL[row.kind as FeedbackKind] ?? row.kind,
  content: row.content,
  anonymous: row.anonymous,
  status: row.status,
  statusLabel: FEEDBACK_STATUS_LABEL[row.status] ?? row.status,
  reply: row.reply,
  // 2026-11-26：谁回复的（以前前端写死「老师回复」）
  handlerName: row.handler?.name ?? null,
  scoreRecordId: row.scoreRecordId,
  author: row.anonymous ? '匿名同学' : row.user?.name ?? '已注销账号',
  // 2026-09-23 性能：只给带指纹的短地址，不再把 base64 头像塞进列表
  authorAvatar: row.anonymous || !row.user ? null : avatarUrlOf(row.user.id, row.user.avatar),
  groupName: row.user?.group?.name ?? null,
  isMine: viewerId !== undefined && row.userId === viewerId,
  // 2026-09-29：申诉列表的筛选/展示要用的那条积分记录（科目 / 加减分数 / 积分员）
  subject: row.scoreRecord?.subject ?? null,
  scoreValue: row.scoreRecord?.value ?? null,
  operatorName: row.scoreRecord?.operator?.name ?? null,
  createdAt: row.createdAt,
  handledAt: row.handledAt,
});

/** 提交反馈 / 意见 / 积分申诉 */
export const createFeedback = async (
  userId: number,
  input: { kind?: string; content?: string; anonymous?: boolean; scoreRecordId?: number },
) => {
  const content = (input.content ?? '').trim();
  if (content.length < 2) throw ApiError.badRequest('请把情况写清楚一点（至少 2 个字）');
  if (content.length > 600) throw ApiError.badRequest('内容太长了，请控制在 600 字以内');

  const kind: FeedbackKind = (FEEDBACK_KINDS as readonly string[]).includes(input.kind ?? '')
    ? (input.kind as FeedbackKind)
    : 'suggestion';

  let scoreRecordId: number | null = null;
  if (kind === 'appeal') {
    const recordId = Number(input.scoreRecordId);
    if (!recordId) throw ApiError.badRequest('请选择要申诉的那条积分记录');
    const record = await prisma.scoreRecord.findUnique({ where: { id: recordId } });
    if (!record) throw ApiError.notFound('这条积分记录不存在');
    if (record.userId !== userId) throw ApiError.forbidden('只能对自己的积分记录提出申诉');
    scoreRecordId = record.id;
  }

  const author = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, avatar: true },
  });
  // 积分申诉必须实名（要对应到具体那条记录）
  const anonymous = kind === 'appeal' ? false : Boolean(input.anonymous);

  const created = await prisma.feedback.create({
    data: { userId, kind, content, anonymous, scoreRecordId },
  });

  // 只通知超级管理员
  // 2026-09-29（站长第 3 条）：申诉只发给「有积分权限的人」（超管 + 积分员等）；
  // 其它反馈发给有「反馈处理」权限的人。以前一律只发超管，积分员根本收不到申诉。
  const needCapability = kind === 'appeal' ? 'score:manage' : 'feedback:manage';
  const holders = await prisma.user.findMany({
    select: { id: true, role: true, roles: true, permissions: true, deniedPermissions: true },
  });
  // 2026-09-29（站长补充）：申诉 → 发给有积分权限的人；其它运维反馈 → 只发给超级管理员
  const admins =
    kind === 'appeal'
      ? (
          await prisma.user.findMany({
            select: { id: true, role: true, roles: true, permissions: true, deniedPermissions: true },
          })
        ).filter((user) =>
          hasCapability(user, user.permissions, 'score:manage', user.deniedPermissions),
        )
      : await prisma.user.findMany({ where: { role: 'SUPER_ADMIN' }, select: { id: true } });
  // 2026-09-29：申诉类通知用「积分」紫色样式，普通反馈还是普通样式
  const who = anonymous ? '匿名同学' : author?.name ?? '有同学';
  for (const admin of admins) {
    await createNotification(admin.id, `${who}提交了一条${FEEDBACK_KIND_LABEL[kind]}，点「反馈」查看`, {
      type: kind === 'appeal' ? 'score' : 'normal',
    });
  }

  return toDto({ ...created, user: author }, userId);
};

/**
 * 把一批反馈里申诉对应的积分记录（科目 / 分数 / 积分员）补全。
 * Feedback 只存了 scoreRecordId（没建 Prisma 关联），所以按 id 手动查一份。
 * 2026-09-30（站长第 10 条）：「我的反馈」也要按科目 / 积分员筛，所以改成公共函数。
 */
const attachScoreRecords = async <T extends { scoreRecordId: number | null }>(rows: T[]) => {
  const recordIds = rows
    .map((row) => row.scoreRecordId)
    .filter((id): id is number => typeof id === 'number');
  const records = recordIds.length
    ? await prisma.scoreRecord.findMany({
        where: { id: { in: recordIds } },
        select: { id: true, subject: true, value: true, operator: { select: { name: true } } },
      })
    : [];
  return new Map(records.map((record) => [record.id, record]));
};

/** 我自己提交过的 */
export const listMyFeedback = async (userId: number) => {
  const rows = await prisma.feedback.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { user: { select: { id: true, name: true, avatar: true } }, handler: { select: { id: true, name: true } } },
  });
  // 2026-09-30（站长第 10 条）：自己的申诉也要能看到「科目 / 积分员」，并按它们筛
  const recordById = await attachScoreRecords(rows);
  return rows.map((row) =>
    toDto({ ...row, scoreRecord: recordById.get(row.scoreRecordId ?? -1) ?? null }, userId),
  );
};

/** 全部反馈（需要 feedback:manage 权限） */
export const listAllFeedback = async (filter?: { status?: string; kind?: string; onlyAppeal?: boolean }) => {
  const rows = await prisma.feedback.findMany({
    where: {
      // 2026-09-29锛堢珯闀胯ˉ鍏咃級锛氬彧鏈夌Н鍒嗘潈闄愩€佹病鏈夊弽棣堝鐞嗘潈闄愮殑浜猴紝鍙湅寰楀埌绉垎鐢宠瘔
      ...(filter?.onlyAppeal ? { kind: 'appeal' as const } : {}),
      ...(filter?.status ? { status: filter.status } : {}),
      ...(filter?.kind ? { kind: filter.kind } : {}),
    },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: 200,
    include: { user: { select: { id: true, name: true, avatar: true, group: { select: { name: true } } } }, handler: { select: { id: true, name: true } } },
  });
  const pending = await prisma.feedback.count({
    where: { status: 'pending', ...(filter?.onlyAppeal ? { kind: 'appeal' as const } : {}) },
  });
  // 2026-09-29（站长第 3 条）：申诉要能按「科目 / 积分员」筛，但 Feedback 只存了 scoreRecordId
  // （没建 Prisma 关联），所以这里按 id 手动补一份，供列表展示和筛选使用。
  const recordById = await attachScoreRecords(rows);

  return {
    items: rows.map((row) =>
      toDto({ ...row, scoreRecord: recordById.get(row.scoreRecordId ?? -1) ?? null }),
    ),
    pending,
  };
};

/** 处理反馈：回复 / 标记已处理 / 驳回 /（申诉）撤销那条积分 */
export const handleFeedback = async (
  id: number,
  input: { status?: string; reply?: string; revokeScore?: boolean },
  handlerId: number,
) => {
  const feedback = await prisma.feedback.findUnique({ where: { id } });
  if (!feedback) throw ApiError.notFound('这条反馈不存在');

  const status = input.status === 'rejected' ? 'rejected' : 'done';
  const reply = (input.reply ?? '').trim() || null;

  let revokedScore: number | null = null;
  if (input.revokeScore && feedback.scoreRecordId) {
    const record = await prisma.scoreRecord.findUnique({ where: { id: feedback.scoreRecordId } });
    if (record) {
      await prisma.scoreRecord.delete({ where: { id: record.id } });
      revokedScore = record.value;
      const total = await prisma.scoreRecord.aggregate({
        where: { userId: record.userId, archived: false },
        _sum: { value: true },
      });
      emitToUser(record.userId, 'score:updated', {
        userId: record.userId,
        groupId: record.groupId,
        value: record.value,
        newValue: total._sum.value ?? 0,
      });
      await createNotification(
        record.userId,
        `你申诉的那条积分记录已被撤销（原 ${record.value > 0 ? '+' : ''}${record.value} 分）`,
        { type: 'score' },
      );
    }
  }

  const updated = await prisma.feedback.update({
    where: { id },
    data: { status, reply, handledById: handlerId, handledAt: new Date() },
    include: { user: { select: { id: true, name: true, avatar: true } }, handler: { select: { id: true, name: true } } },
  });

  if (feedback.userId) {
    const tail = reply ? `：${reply}` : status === 'rejected' ? '：暂时不能通过' : '：已处理';
    await createNotification(
      feedback.userId,
      `你的${FEEDBACK_KIND_LABEL[feedback.kind as FeedbackKind]}有结果了${tail}`,
      { type: 'normal' },
    );
  }

  return { ...toDto(updated), revokedScore };
};

export const deleteFeedback = async (id: number) => {
  const feedback = await prisma.feedback.findUnique({ where: { id } });
  if (!feedback) throw ApiError.notFound('这条反馈不存在');
  await prisma.feedback.delete({ where: { id } });
  return true;
};
