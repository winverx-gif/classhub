import { NextFunction, Request, Response } from 'express';
import { UserRole } from '@prisma/client';
import prisma from '../utils/prisma';
import { ApiError, asyncHandler } from '../utils/http';
import { currentUser } from './auth';
import {
  CAPABILITY_INFO,
  getCapabilities,
  hasRole,
  primaryRole,
  resolveRoles,
} from '../utils/permissions';

export { currentUser } from './auth';

/** 取出已登录用户，未登录抛 401 */
export const currentUserOrThrow = (req: Request) => {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
};

/**
 * 从数据库读取最新的身份和额外权限。
 * 这样「改了身份 / 勾了权限」立刻生效，不需要对方重新登录。
 */
export const loadCapabilities = async (userId: number) => {
  const fresh = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, roles: true, permissions: true, deniedPermissions: true, groupId: true },
  });
  if (!fresh) throw ApiError.unauthorized('账号不存在，请重新登录');

  const roles = resolveRoles(fresh);
  return {
    ...fresh,
    role: primaryRole(roles),
    roles,
    capabilities: getCapabilities({ role: fresh.role, roles: fresh.roles }, fresh.permissions, fresh.deniedPermissions),
  };
};

/** 要求拥有某个权限 */
export const requireCapability = (capability: string) =>
  asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
    const user = currentUserOrThrow(req);
    const { role, roles, capabilities, groupId } = await loadCapabilities(user.id);
    if (!capabilities.includes(capability)) {
      throw ApiError.forbidden(
        `需要「${CAPABILITY_INFO[capability]?.label ?? capability}」权限，请联系班主任开通`,
      );
    }
    req.capabilities = capabilities;
    // groupId 也一并刷成最新的（JWT 里那个是登录时的，换组后会过期）
    req.user = { ...user, role, roles, groupId };
    next();
  });

/**
 * 只把当前用户的权限装进 req.capabilities（不检查、不拦人）。
 * 用在「要不要放行得看具体情况」的接口上，例如：
 *   · /users 下改学生资料要 student:manage，改老师资料要超管；
 *   · /scores/user/:id 本人 / 同组 / 管理岗都能看，其他人 403。
 * 这样控制器能拿到最新权限自己判定，而且不用每个路由再额外查一次库。
 */
export const attachCapabilities = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const user = currentUserOrThrow(req);
    const { role, roles, capabilities, groupId } = await loadCapabilities(user.id);
    req.capabilities = capabilities;
    // groupId 也一并刷成最新的（JWT 里那个是登录时的，换组后会过期）
    req.user = { ...user, role, roles, groupId };
    next();
  },
);

/** 要求拥有其中任意一个权限 */
export const requireAnyCapability = (list: string[]) =>
  asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
    const user = currentUserOrThrow(req);
    const { role, roles, capabilities, groupId } = await loadCapabilities(user.id);
    if (!list.some((cap) => capabilities.includes(cap))) {
      const names = list.map((cap) => CAPABILITY_INFO[cap]?.label ?? cap).join(' 或 ');
      throw ApiError.forbidden(`需要「${names}」权限，请联系班主任开通`);
    }
    req.capabilities = capabilities;
    // groupId 也一并刷成最新的（JWT 里那个是登录时的，换组后会过期）
    req.user = { ...user, role, roles, groupId };
    next();
  });

/** 旧的按身份判断（保留兼容，新代码请用 requireCapability）；任一身
 *  份匹配即可通过 */
export const requireRole =
  (...roles: UserRole[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    const user = currentUserOrThrow(req);
    const effective = resolveRoles(user);
    if (!effective.some((role) => roles.includes(role))) {
      return next(ApiError.forbidden('当前身份没有该操作权限'));
    }
    next();
  };

export const requireSuperAdmin = requireRole(UserRole.SUPER_ADMIN);
export const requireAdmin = requireRole(UserRole.SUPER_ADMIN, UserRole.GROUP_ADMIN);

/** 组长可管理本组，班主任可管理所有组 */
export const assertGroupAccess = (req: Request, groupId: number) => {
  const user = currentUserOrThrow(req);
  if (hasRole(user, UserRole.SUPER_ADMIN)) return;
  const canGroup = (req.capabilities ?? []).includes('group:manage');
  if (canGroup) return;
  const canRenameOwn = (req.capabilities ?? []).includes('group:rename');
  if (canRenameOwn && user.groupId === groupId) return;
  throw ApiError.forbidden('只能修改自己所在小组的信息');
};
