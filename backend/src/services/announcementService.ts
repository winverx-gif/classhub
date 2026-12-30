import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
import { CAPABILITY_INFO } from '../utils/permissions';
import { createNotification, notifyAllUsers } from './notificationService';

export type AnnouncementType = 'normal' | 'important' | 'duty' | 'homework';

export const ANNOUNCEMENT_TYPES: AnnouncementType[] = ['normal', 'important', 'duty', 'homework'];

/** 每种公告需要的能力码（发布 / 编辑 / 删除都看它） */
export const ANNOUNCEMENT_TYPE_CAPABILITY: Record<AnnouncementType, string> = {
  normal: 'announcement:normal',
  important: 'announcement:important',
  duty: 'announcement:duty',
  homework: 'homework:manage',
};

/** 公告类型的中文名（拼错误提示用） */
export const ANNOUNCEMENT_TYPE_LABEL: Record<AnnouncementType, string> = {
  normal: '普通公告',
  important: '重要公告',
  duty: '值日公告',
  homework: '作业布置',
};

/** 需要某项能力才能动这类公告（控制器里调用） */
export const assertAnnouncementCapability = (
  type: string,
  capabilities: string[] | undefined,
): void => {
  const need = ANNOUNCEMENT_TYPE_CAPABILITY[type as AnnouncementType];
  if (need && (capabilities ?? []).includes(need)) return;
  const label = ANNOUNCEMENT_TYPE_LABEL[type as AnnouncementType] ?? '这种公告';
  const needLabel = need ? CAPABILITY_INFO[need]?.label ?? need : '公告管理';
  throw ApiError.forbidden(`你的权限不能发布 / 修改${label}（需要「${needLabel}」权限）`);
};

export const listAnnouncements = async (options?: { type?: string; limit?: number }) =>
  prisma.announcement.findMany({
    where: options?.type ? { type: options.type } : {},
    // 2026-12-25：置顶公告排最前，其余保持最新在前
    orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
    take: options?.limit ?? 100,
    include: { author: { select: { id: true, name: true } } },
  });

export const getAnnouncement = async (id: number) => {
  const announcement = await prisma.announcement.findUnique({
    where: { id },
    include: { author: { select: { id: true, name: true } } },
  });
  if (!announcement) throw ApiError.notFound('公告不存在');
  return announcement;
};

/**
 * 发布公告
 * - 普通公告：进公告栏 + 一条普通小提醒（不重点提示；2026-09-24 起也会发通知，以前完全不发）
 * - 重要公告 / 值日公告：全班推送 + 前端弹窗醒目提示
 */
export const createAnnouncement = async (input: {
  title: string;
  content: string;
  type?: AnnouncementType;
  /** 2026-12-25：置顶 */
  pinned?: boolean;
  /** 2026-12-05：传 null = 系统自动发布（定时任务），界面上显示「系统」 */
  authorId: number | null;
  notify?: boolean;
}) => {
  const type = input.type ?? 'normal';

  const announcement = await prisma.announcement.create({
    data: {
      title: input.title,
      content: input.content,
      type,
      pinned: input.pinned === true,
      authorId: input.authorId,
    },
    include: { author: { select: { id: true, name: true } } },
  });

  // 2026-09-24：普通公告也发通知了（以前才不发，铃铛里都看不到）
  const shouldNotify = input.notify ?? true;
  if (shouldNotify) {
    const prefix =
      type === 'duty'
        ? '🕒 值日公告'
        : type === 'homework'
          ? '📚 作业布置'
          : type === 'normal'
            ? '📢 公告'
            : '📣 重要公告';
    await notifyAllUsers(`${prefix}：${announcement.title}`, {
      type,
      announcementId: announcement.id,
    });
  }

  return announcement;
};

export const updateAnnouncement = async (
  id: number,
  input: {
    title?: string;
    content?: string;
    type?: AnnouncementType;
    pinned?: boolean;
    authorId?: number;
  },
) => {
  await getAnnouncement(id);
  return prisma.announcement.update({
    where: { id },
    data: {
      ...(input.title ? { title: input.title } : {}),
      ...(input.content ? { content: input.content } : {}),
      ...(input.type ? { type: input.type } : {}),
      // 2026-12-25：false 也要写进去，才能「取消置顶」
      ...(typeof input.pinned === 'boolean' ? { pinned: input.pinned } : {}),
      // 落款跟着最后编辑的人走（2026-09-24）
      ...(input.authorId ? { authorId: input.authorId } : {}),
    },
    include: { author: { select: { id: true, name: true } } },
  });
};

export const deleteAnnouncement = async (id: number) => {
  await getAnnouncement(id);
  await prisma.announcement.delete({ where: { id } });
  return true;
};

/** 按 id 取一批公告（批量删除前逐条做权限校验用，2026-11-25 新增） */
export const listAnnouncementsByIds = async (ids: number[]) =>
  prisma.announcement.findMany({
    where: { id: { in: ids } },
    select: { id: true, title: true, type: true },
  });

/**
 * 批量删除公告（2026-11-25 新增）
 * - 整批先校验再删，不给「删一半失败」留空子
 * - 返回实际删除条数
 */
export const deleteAnnouncements = async (ids: number[]) => {
  if (ids.length === 0) throw ApiError.badRequest('请先选择要删除的公告');
  const found = await prisma.announcement.findMany({ where: { id: { in: ids } }, select: { id: true } });
  if (found.length !== new Set(ids).size) {
    throw ApiError.notFound('部分公告不存在（可能已被别人删掉），请刷新后重试');
  }
  const result = await prisma.announcement.deleteMany({ where: { id: { in: ids } } });
  return { count: result.count };
};
