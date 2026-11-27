import { NextFunction, Request, Response } from 'express';
import { AnyZodObject, ZodTypeAny } from 'zod';

type Schemas = { body?: ZodTypeAny; query?: AnyZodObject; params?: AnyZodObject };

/** 统一的 zod 参数校验中间件（校验失败交给错误处理中间件） */
export const validate =
  (schemas: Schemas) => (req: Request, _res: Response, next: NextFunction) => {
    try {
      // body 在 Express 中为 any，可直接替换为解析后的值
      if (schemas.body) req.body = schemas.body.parse(req.body);
      // query / params 仅做校验，避免破坏 Express 的类型定义
      if (schemas.query) schemas.query.parse(req.query);
      if (schemas.params) schemas.params.parse(req.params);
      next();
    } catch (err) {
      next(err);
    }
  };
