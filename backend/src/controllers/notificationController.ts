import { Request, Response } from 'express';
import * as notificationService from '../services/notificationService';
import { asyncHandler, ok } from '../utils/http';
import { currentUserOrThrow } from '../middleware/roleGuard';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const onlyUnread = req.query.unread === 'true';
  const userId = currentUserOrThrow(req).id;
  const items = await notificationService.listNotifications(userId, onlyUnread);
  return ok(res, {
    items,
    unread: items.filter((i) => !i.read).length,
  });
});

export const markRead = asyncHandler(async (req: Request, res: Response) => {
  const userId = currentUserOrThrow(req).id;
  const result = await notificationService.markNotificationRead(userId, Number(req.params.id));
  return ok(res, result, '已标记为已读');
});

export const markAllRead = asyncHandler(async (req: Request, res: Response) => {
  const userId = currentUserOrThrow(req).id;
  await notificationService.markAllRead(userId);
  return ok(res, true, '全部已读');
});

/** 清空**我自己的**通知（所有登录用户都能用） */
export const clearMine = asyncHandler(async (req: Request, res: Response) => {
  const result = await notificationService.clearNotifications('mine', currentUserOrThrow(req).id);
  return ok(res, result, `已清空我的通知（${result.deleted} 条）`);
});

/** 清空**全班所有人**的通知（路由上已要求「清空全部通知」权限） */
export const clearAll = asyncHandler(async (_req: Request, res: Response) => {
  const result = await notificationService.clearNotifications('all', 0);
  return ok(res, result, `已清空全班的通知（${result.deleted} 条）`);
});
