import { NextFunction, Request, Response } from 'express';
import prisma from '../utils/prisma';
import { ApiError, asyncHandler } from '../utils/http';
import { verifyToken, JwtPayload } from '../utils/jwt';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: JwtPayload;
      /** 当前用户最终拥有的权限列表（由 requireCapability 填充） */
      capabilities?: string[];
    }
  }
}

/** 从 Header / query / handshake 中提取 token */
export const extractToken = (raw?: string | null): string | null => {
  if (!raw) return null;
  return raw.startsWith('Bearer ') ? raw.slice(7).trim() : raw.trim();
};

/**
 * 校验「这个登录凭证是不是目前唯一有效的那一个」。
 *
 * 规则：每次**登录**、**改密码**、**被管理员/邮箱流程重置密码**，都会把
 * `users.sessionVersion` 加 1；凭证（JWT）里带着签发时的版本号 `sv`。
 * 只要对不上，就说明这台设备已经被顶替（或密码被改），旧凭证一律作废。
 *
 * 效果：
 *   · 同一个账号同时只有一台设备在线（换个设备登录，前一台自动掉线）；
 *   · 改了密码，其它还登录着的设备全部退出；
 *   · 学生被老师重置密码后，他自己那边的旧登录也立即失效。
 */
export const assertSessionActive = async (payload: JwtPayload): Promise<void> => {
  const user = await prisma.user.findUnique({
    where: { id: payload.id },
    select: { sessionVersion: true },
  });
  if (!user) throw ApiError.unauthorized('账号不存在或已被删除，请重新登录');
  if ((payload.sv ?? 0) !== user.sessionVersion) {
    throw ApiError.unauthorized('这个账号已在别处登录，或密码刚被修改，当前设备已退出登录');
  }
};

/** JWT 校验中间件：验证失败 / 凭证已作废，直接 401 */
export const authenticate = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const token = extractToken(req.headers.authorization) || (req.query.token as string | undefined);
  if (!token) throw ApiError.unauthorized();

  const payload = verifyToken(token);
  await assertSessionActive(payload);

  req.user = payload;
  next();
});

/** 取出已登录用户，未登录抛 401 */
export const currentUser = (req: Request): JwtPayload => {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
};
