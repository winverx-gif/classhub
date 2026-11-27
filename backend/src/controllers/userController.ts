import { Request, Response } from 'express';
import * as userService from '../services/userService';
import { asyncHandler, ok } from '../utils/http';
import { currentUserOrThrow } from '../middleware/roleGuard';

/** 把「当前请求者的身份 + 权限」传给 service（老师账号要超管、学生账号要 student:manage） */
const requesterOf = (req: Request) => ({ id: req.user?.id, roles: req.user?.roles, capabilities: req.capabilities });

/** 学生名单（只含学生；老师请看 listTeachers） */
export const list = asyncHandler(async (req: Request, res: Response) => {
  const keyword = (req.query.keyword as string | undefined)?.trim() || undefined;
  const groupId = req.query.groupId ? Number(req.query.groupId) : undefined;
  return ok(res, await userService.listStudents({ keyword, groupId }));
});

/** 老师名单（「教师管理」页用） */
export const listTeachers = asyncHandler(async (req: Request, res: Response) => {
  const keyword = (req.query.keyword as string | undefined)?.trim() || undefined;
  return ok(res, await userService.listTeachers({ keyword }));
});

/** 新建账号（学生 / 老师）：替代原来只能在名单导入里创建账号的做法 */
export const create = asyncHandler(async (req: Request, res: Response) => {
  const account = await userService.createAccount(req.body, requesterOf(req));
  return ok(
    res,
    account,
    `已创建${account.isTeacher ? '老师' : '学生'}账号：${account.name}（登录名 ${account.studentId}，初始密码 ${account.defaultPassword}）`,
  );
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const account = await userService.updateStudent(id, req.body, requesterOf(req));
  return ok(res, account, '资料已更新');
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  const requesterId = currentUserOrThrow(req).id;
  const result = await userService.deleteStudent(Number(req.params.id), requesterId, requesterOf(req));
  return ok(res, result, `已删除账号：${result.name}（${result.studentId}）`);
});

/** 批量删除账号（2026-10-16）：删不掉的不报错，放 skipped 里带原因返回 */
export const removeBatch = asyncHandler(async (req: Request, res: Response) => {
  const requesterId = currentUserOrThrow(req).id;
  const ids: number[] = req.body.ids ?? [];
  const result = await userService.deleteStudents(ids, requesterId, requesterOf(req));
  return ok(res, result, `已删除 ${result.removedCount} 个账号`);
});

/** 改密码：不填新密码就用默认的 123456；改完对方需要重新登录 */
export const resetPassword = asyncHandler(async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const newPassword = req.body.newPassword as string | undefined;
  const result = await userService.resetStudentPassword(id, newPassword ?? '', requesterOf(req));
  return ok(res, result, `${result.name} 的密码已设为 ${result.defaultPassword}（他/她需要用新密码重新登录）`);
});
