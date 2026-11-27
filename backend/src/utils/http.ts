import { NextFunction, Request, Response } from 'express';

/** 业务异常：带 HTTP 状态码，交给统一错误处理中间件 */
export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }

  static badRequest(message = '请求参数有误') {
    return new ApiError(400, message);
  }
  static unauthorized(message = '未登录或登录已过期') {
    return new ApiError(401, message);
  }
  static forbidden(message = '没有操作权限') {
    return new ApiError(403, message);
  }
  static notFound(message = '资源不存在') {
    return new ApiError(404, message);
  }
  static conflict(message = '资源冲突') {
    return new ApiError(409, message);
  }
}

/** 包装 async 控制器，异常自动转交 next() */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

/** 统一成功返回结构 */
export const ok = <T>(res: Response, data: T, message = 'ok') =>
  res.json({ success: true, message, data });
