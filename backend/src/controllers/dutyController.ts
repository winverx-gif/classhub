import { Request, Response } from 'express';
import * as dutyService from '../services/dutyService';
import { asyncHandler, ok } from '../utils/http';
import { currentUserOrThrow } from '../middleware/roleGuard';

export const current = asyncHandler(async (req: Request, res: Response) => {
  const groupId = req.query.groupId ? Number(req.query.groupId) : undefined;
  // 2026-12-25：可选 weekStart = 要看/编辑的那周周一；不传按本周（首页不受影响）
  const weekStart = typeof req.query.weekStart === 'string' ? req.query.weekStart : undefined;
  return ok(res, await dutyService.getCurrentDuty(groupId, weekStart));
});

export const list = asyncHandler(async (req: Request, res: Response) => {
  const { startDate, weekNumber, groupId } = req.query as Record<string, string>;
  return ok(
    res,
    await dutyService.listDuties({
      startDate,
      weekNumber: weekNumber ? Number(weekNumber) : undefined,
      groupId: groupId ? Number(groupId) : undefined,
    }),
  );
});

/** 保存整周的值日安排（每人一行） */
export const save = asyncHandler(async (req: Request, res: Response) => {
  // 值日公告的落款用「当前登录的人」，不再固定成某个账号（2026-09-23）
  const result = await dutyService.saveAssignments({
    ...req.body,
    operatorId: currentUserOrThrow(req).id,
  });
  return ok(
    res,
    result,
    req.body.publishAnnouncement ? '值日安排已保存，并已发布值日公告' : '值日安排已保存',
  );
});

export const history = asyncHandler(async (req: Request, res: Response) => {
  const limit = req.query.limit ? Number(req.query.limit) : 8;
  return ok(res, await dutyService.listDutyHistory(limit));
});

export const applyCurrent = asyncHandler(async (req: Request, res: Response) => {
  const { groupId, startDate } = req.body;
  return ok(
    res,
    await dutyService.applyDutyForGroup(groupId, currentUserOrThrow(req).id, startDate),
    '值日小组已设定，值日公告已发布',
  );
});

/** 删除一条历史值日安排（只删排班明细，公告不动） */
export const deleteHistory = asyncHandler(async (req: Request, res: Response) => {
  const { groupId, startDate } = req.body;
  const result = await dutyService.deleteDutyHistory(Number(groupId), startDate);
  return ok(res, result, `已删除这条历史值日安排（${result.removedAssignments} 条排班）`);
});


export const semester = asyncHandler(async (_req: Request, res: Response) =>
  ok(res, await dutyService.getSemester()),
);

/** 设置本学期开始日期（需要「值日安排」权限） */
export const updateSemester = asyncHandler(async (req: Request, res: Response) =>
  ok(res, await dutyService.setSemester(String(req.body.date)), '本学期开始日期已更新'),
);

/** 撤销本周值日：值日小组、排班、值日公告一起删掉（2026-09-23 定稿） */
export const undo = asyncHandler(async (req: Request, res: Response) => {
  const startDate = typeof req.body?.startDate === 'string' ? req.body.startDate : undefined;
  const result = await dutyService.undoRotation(currentUserOrThrow(req).id, startDate);
  return ok(
    res,
    result,
    `已撤销值日：删除了 ${result.removedRecords} 条值日小组记录、${result.removedAssignments} 条排班、${result.removedAnnouncements} 条值日公告`,
  );
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  await dutyService.deleteAssignmentRow(id);
  return ok(res, true, '该行已删除');
});
