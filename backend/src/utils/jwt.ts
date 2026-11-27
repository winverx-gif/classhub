import jwt from 'jsonwebtoken';
import { UserRole } from '@prisma/client';
import { ApiError } from './http';

export interface JwtPayload {
  id: number;
  studentId: string;
  role: UserRole;
  /** 全部身份（可能同时是小组长 + 超级管理员）；老 token 没有这个字段，
   *  代码里用 resolveRoles() 兜底成 [role] */
  roles?: UserRole[];
  groupId: number | null;
  /** 登录版本号：对应 User.sessionVersion。
   *  对不上就说明「已在别处登录 / 密码已被修改」→ 这个凭证作废。
   *  老 token 没有这个字段，按 0 处理（新列默认值也是 0，所以不会把所有人踢下线）。 */
  sv?: number;
}

const getSecret = (): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('缺少环境变量 JWT_SECRET');
  return secret;
};

export const signToken = (payload: JwtPayload): string =>
  jwt.sign(payload, getSecret(), {
    expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'],
  });

export const verifyToken = (token: string): JwtPayload => {
  try {
    return jwt.verify(token, getSecret()) as JwtPayload;
  } catch {
    throw ApiError.unauthorized('登录状态无效，请重新登录');
  }
};
