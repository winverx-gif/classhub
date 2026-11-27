import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { ApiError } from '../utils/http';

export const notFoundHandler = (_req: Request, res: Response) =>
  res.status(404).json({ success: false, message: '接口不存在', data: null });

export const errorHandler = (
  err: unknown,
  _req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction,
) => {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ success: false, message: err.message, data: null });
  }

  if (err instanceof ZodError) {
    const message = err.issues.map((i) => `${i.path.join('.') || '字段'}: ${i.message}`).join('；');
    return res.status(400).json({ success: false, message, data: null });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({ success: false, message: '数据已存在（唯一约束冲突）', data: null });
    }
    if (err.code === 'P2025') {
      return res.status(404).json({ success: false, message: '记录不存在', data: null });
    }
  }

  console.error('[UnhandledError]', err);
  return res.status(500).json({ success: false, message: '服务器内部错误', data: null });
};
