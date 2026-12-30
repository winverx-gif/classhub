import { Request, Response } from 'express';
import * as announcementService from '../services/announcementService';
import { assertAnnouncementCapability } from '../services/announcementService';
import { asyncHandler, ok } from '../utils/http';
import { currentUserOrThrow } from '../middleware/roleGuard';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const type = req.query.type as string | undefined;
  const limit = req.query.limit ? Number(req.query.limit) : undefined;
  return ok(res, await announcementService.listAnnouncements({ type, limit }));
});

export const detail = asyncHandler(async (req: Request, res: Response) =>
  ok(res, await announcementService.getAnnouncement(Number(req.params.id))),
);

export const create = asyncHandler(async (req: Request, res: Response) => {
  const authorId = currentUserOrThrow(req).id;
  const type = (req.body?.type ?? 'normal') as string;
  // 公告权限拆成了四项（普通 / 重要 / 值日 / 作业布置），按类型分别校验
  assertAnnouncementCapability(type, req.capabilities);
  const announcement = await announcementService.createAnnouncement({ ...req.body, authorId });
  return ok(res, announcement, '公告已发布');
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const existing = await announcementService.getAnnouncement(id);
  // 改的是哪类公告，就得有哪类的权限
  assertAnnouncementCapability(existing.type, req.capabilities);
  // 如果顺便把类型也改了，目标类型也得有权限
  if (req.body?.type && req.body.type !== existing.type) {
    assertAnnouncementCapability(req.body.type, req.capabilities);
  }
  // 2026-09-24：落款跟着「最后编辑的人」走（以前改完还挂着创建者，看着像没人管）
  // 2026-12-25：单独切换置顶（没有改标题 / 内容 / 类型）时不要改落款，
  // 否则别人点一下「置顶」就会把作者换成自己。
  const changesBody = Boolean(req.body?.title || req.body?.content || req.body?.type);
  return ok(
    res,
    await announcementService.updateAnnouncement(id, {
      ...req.body,
      ...(changesBody ? { authorId: currentUserOrThrow(req).id } : {}),
    }),
    '公告已更新',
  );
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const existing = await announcementService.getAnnouncement(id);
  assertAnnouncementCapability(existing.type, req.capabilities);
  await announcementService.deleteAnnouncement(id);
  return ok(res, true, '公告已删除');
});

/**
 * 批量删除公告（2026-11-25 新增）
 * 权限按「每条公告自己的类型」逐条校验：只要有一条没权限，整批拒绝，
 * 避免出现「删了一部分、剩下的一半没删掉」的中间状态。
 */
export const bulkRemove = asyncHandler(async (req: Request, res: Response) => {
  const ids = req.body.ids as number[];
  const list = await announcementService.listAnnouncementsByIds(ids);
  for (const item of list) {
    assertAnnouncementCapability(item.type, req.capabilities);
  }
  const result = await announcementService.deleteAnnouncements(ids);
  return ok(res, result, `已删除 ${result.count} 条公告`);
});
