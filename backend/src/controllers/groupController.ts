import { Request, Response } from 'express';
import * as groupService from '../services/groupService';
import { asyncHandler, ok } from '../utils/http';
import { assertGroupAccess, currentUserOrThrow } from '../middleware/roleGuard';
import { hasRole } from '../utils/permissions';

export const list = asyncHandler(async (_req: Request, res: Response) => ok(res, await groupService.listGroups()));

/** 修改小组头像：超管 / 有「小组管理」权限的人随便改，组长只能改自己本组 */
export const updateAvatar = asyncHandler(async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const user = currentUserOrThrow(req);
  const canManageAll = hasRole(user, 'SUPER_ADMIN') || (req.capabilities ?? []).includes('group:manage');
  if (!canManageAll) {
    assertGroupAccess(req, id);
  }
  return ok(res, await groupService.updateGroupAvatar(id, req.body.avatar ?? null), '小组头像已更新');
});
/** 我的小组：所有登录用户都能看自己所在小组、组内成员和本组加减分 */
export const mine = asyncHandler(async (req: Request, res: Response) =>
  ok(res, await groupService.getMyGroup(currentUserOrThrow(req).id)),
);

export const create = asyncHandler(async (req: Request, res: Response) => {
  const { name, leaderId } = req.body;
  return ok(res, await groupService.createGroup(name, leaderId ?? null), '小组创建成功');
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const user = currentUserOrThrow(req);
  // 组长只能改本组组名，不能改组长；超管（含兼任其他身份的超管）不受限制
  if (!hasRole(user, 'SUPER_ADMIN')) {
    assertGroupAccess(req, id);
    return ok(res, await groupService.updateGroup(id, { name: req.body.name }), '小组信息已更新');
  }
  return ok(res, await groupService.updateGroup(id, req.body), '小组信息已更新');
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await groupService.deleteGroup(Number(req.params.id));
  return ok(res, true, '小组已删除');
});

/** 批量删除小组（2026-10-16）：删不掉的不报错，放 skipped 里带原因返回 */
export const removeBatch = asyncHandler(async (req: Request, res: Response) => {
  const ids: number[] = req.body.ids ?? [];
  const result = await groupService.deleteGroups(ids);
  return ok(res, result, `已删除 ${result.removedCount} 个小组`);
});

export const addMember = asyncHandler(async (req: Request, res: Response) => {
  const groupId = Number(req.params.id);
  return ok(res, await groupService.addMember(groupId, req.body), '成员已加入小组');
});

export const removeMember = asyncHandler(async (req: Request, res: Response) => {
  const groupId = Number(req.params.id);
  const userId = Number(req.params.userId);
  return ok(res, await groupService.removeMember(groupId, userId), '成员已移出小组');
});

export const importStudents = asyncHandler(async (req: Request, res: Response) => {
  const result = await groupService.importStudents(req.body.students);
  return ok(res, result, `导入完成：新增 ${result.created} 人，跳过 ${result.skipped} 人`);
});

export const candidates = asyncHandler(async (req: Request, res: Response) => {
  const keyword = (req.query.keyword as string | undefined)?.trim();
  return ok(res, await groupService.listCandidates(keyword));
});

export const ungrouped = asyncHandler(async (_req: Request, res: Response) =>
  ok(res, await groupService.listUngroupedStudents()),
);
/** 批量分组（2026-11-26）：把已有学生按姓名分进小组，不新建账号 */
export const assignGroupsBatch = asyncHandler(async (req: Request, res: Response) => {
  const result = await groupService.assignGroupsBatch(req.body.items as { name: string; groupName: string; isLeader?: boolean }[]);
  return ok(res, result, `已分组 ${result.updated} 人`);
});