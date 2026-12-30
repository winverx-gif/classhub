import { NextFunction, Request, Response } from 'express';
import prisma from '../utils/prisma';
import { ApiError, asyncHandler } from '../utils/http';
import { extractToken } from './auth';
import { verifyToken } from '../utils/jwt';
import { isUsingDefaultPassword } from '../services/authService';

/**
 * 「还在用初始密码」时，除下面这些接口外一律返回 403，前端会弹一个必须改密码的窗口。
 * 这样学生登录后必须先改掉 123456，不能一直拖着（比只弹提醒更结实）。
 */
const ALLOWED_BEFORE_PASSWORD_CHANGE = [
  '/auth/login',
  '/auth/register',
  '/auth/config',
  '/auth/me',
  '/auth/refresh',
  // 注意：这个前缀会连带放行 /auth/password/send-code 与 /auth/password/reset
  // —— 忘了密码的同学本来就没法登录，不能拦他
  '/auth/password',
  '/auth/profile',
  '/auth/bootstrap',
  '/notifications',
  '/health',
  // 故意不放行 /auth/email/*：还在用 123456 的账号必须先改密码，才能再绑邮箱
];

/** 判断某个路径在「未改初始密码」时是否允许访问（也可以单独拿来做测试） */
export const isPathAllowedBeforePasswordChange = (path: string): boolean =>
  ALLOWED_BEFORE_PASSWORD_CHANGE.some((item) => path === item || path.startsWith(`${item}/`));

export const passwordChangeGate = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    if (isPathAllowedBeforePasswordChange(req.path)) return next();

    // 没带 token / token 无效：交给下游的鉴权中间件去返回 401
    const token =
      extractToken(req.headers.authorization) || (req.query.token as string | undefined);
    if (!token) return next();
    let userId: number;
    try {
      userId = verifyToken(token).id;
    } catch {
      return next();
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { password: true },
    });
    if (user && isUsingDefaultPassword(user.password)) {
      throw ApiError.forbidden('你还在使用初始密码，请先改成自己的密码再使用其他功能');
    }

    return next();
  },
);
