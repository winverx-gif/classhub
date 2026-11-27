import { UserRole } from '@prisma/client';
import { ApiError } from './http';
import { resolveRoles } from './permissions';

/**
 * 账号操作的「授权边界」——纯函数、不碰数据库，方便单测（2026-10-16 加固）。
 *
 * 背景：改资料 / 新建账号时，「身份」和「额外权限」都是前端直接传上来的。
 * 以前只检查「目标是不是学生 → 要 student:manage」，**完全不看传上来的身份是什么**，
 * 于是持有「学生管理」权限的人可以：
 *   · 给自己（或任何人）勾上「超级管理员」；
 *   · 新建一个身份是超管的账号、密码自己定，然后登进去；
 *   · 给超管账号「改密码」或删掉（拿着新密码就能登录成超管）；
 *   · 把「学生管理」发给别人 → 这个权限自己扩散，绕一圈还是能拿到超管。
 * 现在这几条全部只允许**超级管理员**做。
 */

/** 请求者上下文（userController.requesterOf 传过来的那份） */
export interface Requester {
  id?: number;
  roles?: UserRole[] | null;
  capabilities?: string[] | null;
}

/** 请求者自己是不是超级管理员 */
export const requesterIsSuperAdmin = (requester?: Requester): boolean =>
  (requester?.roles ?? []).includes(UserRole.SUPER_ADMIN);

/**
 * 边界 A：**不是超管的人不能动「超级管理员账号」**。
 * 用在改资料 / 改密码 / 删除之前。
 */
export const assertCanTouchTarget = (
  requester: Requester | undefined,
  target: { role: UserRole; roles?: UserRole[] | null; name?: string },
): void => {
  if (requesterIsSuperAdmin(requester)) return;
  if (resolveRoles(target).includes(UserRole.SUPER_ADMIN)) {
    throw ApiError.forbidden('超级管理员账号只有超级管理员能操作');
  }
};

/**
 * 边界 B：**不是超管的人，不能把别人「变成」超管，也不能新发「学生管理」权限**。
 *
 * 注意判的是「有没有变化」：给一个本来就是超管的账号改名（身份没变）不会被拦，
 * 但**授予或撤销**超管身份、以及**新授予** `student:manage` 会被拦。
 */
export const assertCanGrant = (
  requester: Requester | undefined,
  nextRoles: UserRole[],
  nextCapabilities: string[],
  currentRoles: UserRole[] = [],
  currentCapabilities: string[] = [],
): void => {
  if (requesterIsSuperAdmin(requester)) return;

  if (nextRoles.includes(UserRole.SUPER_ADMIN) !== currentRoles.includes(UserRole.SUPER_ADMIN)) {
    throw ApiError.forbidden('只有超级管理员能授予或撤销「超级管理员」身份');
  }
  if (nextCapabilities.includes('student:manage') && !currentCapabilities.includes('student:manage')) {
    throw ApiError.forbidden('只有超级管理员能授予「学生管理」权限');
  }
};
