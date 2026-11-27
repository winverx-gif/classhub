import prisma from '../utils/prisma';
import { emitToUser } from '../socket';

/** 通知类型：决定前端展示方式（'security' = 账号登录提醒，2026-09-30 新增） */
export type NotificationType = 'normal' | 'important' | 'duty' | 'homework' | 'score' | 'security';

export interface CreateNotificationOptions {
  type?: NotificationType;
  /** 关联的公告 id，前端可点击跳转 */
  announcementId?: number | null;
}

/** 创建通知并通过 Socket.IO 实时推送 */
export const createNotification = async (
  userId: number,
  message: string,
  options: CreateNotificationOptions = {},
) => {
  const notification = await prisma.notification.create({
    data: {
      userId,
      message,
      type: options.type ?? 'normal',
      announcementId: options.announcementId ?? null,
    },
  });

  emitToUser(userId, 'notification:new', {
    id: notification.id,
    message: notification.message,
    type: notification.type,
    announcementId: notification.announcementId,
    createdAt: notification.createdAt.toISOString(),
  });

  return notification;
};

/** 批量通知，逐个推送 */
export const createNotifications = async (
  userIds: number[],
  message: string,
  options: CreateNotificationOptions = {},
) => {
  const results = [];
  for (const userId of userIds) {
    results.push(await createNotification(userId, message, options));
  }
  return results;
};

/** 通知全班（用于重要公告 / 值日公告） */
export const notifyAllUsers = async (message: string, options: CreateNotificationOptions = {}) => {
  const users = await prisma.user.findMany({ select: { id: true } });
  return createNotifications(
    users.map((u) => u.id),
    message,
    options,
  );
};

export const listNotifications = async (userId: number, onlyUnread = false) =>
  prisma.notification.findMany({
    where: { userId, ...(onlyUnread ? { read: false } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

export const markNotificationRead = async (userId: number, id: number) => {
  const target = await prisma.notification.findUnique({ where: { id } });
  if (!target || target.userId !== userId) {
    return null;
  }
  return prisma.notification.update({ where: { id }, data: { read: true } });
};

export const markAllRead = async (userId: number) =>
  prisma.notification.updateMany({ where: { userId, read: false }, data: { read: true } });

/**
 * 清空通知（删记录，不可恢复）。
 *
 *   scope = 'mine' → 只清自己的（谁都能用，在铃铛面板里点一下就行）
 *   scope = 'all'  → 清全班所有人的（需要「清空全部通知」权限，路由上已经拦了一道）
 */
export const clearNotifications = async (
  scope: 'mine' | 'all',
  userId: number,
): Promise<{ scope: 'mine' | 'all'; deleted: number }> => {
  const result = await prisma.notification.deleteMany({
    where: scope === 'all' ? {} : { userId },
  });
  return { scope, deleted: result.count };
};
