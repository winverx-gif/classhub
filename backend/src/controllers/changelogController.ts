import { Request, Response } from 'express';
import * as changelogService from '../services/changelogService';
import { asyncHandler, ok } from '../utils/http';

/** 列表：只返回已发布的（所有登录用户） */
export const list = asyncHandler(async (_req: Request, res: Response) =>
  ok(res, await changelogService.listChangeLogs(false)),
);

/** 管理视图：连草稿一起返回（需要「普通公告」权限，见路由） */
export const listAll = asyncHandler(async (_req: Request, res: Response) =>
  ok(res, await changelogService.listChangeLogs(true)),
);

export const create = asyncHandler(async (req: Request, res: Response) =>
  ok(res, await changelogService.createChangeLog(req.body), '更新日志已发布'),
);

export const update = asyncHandler(async (req: Request, res: Response) =>
  ok(res, await changelogService.updateChangeLog(Number(req.params.id), req.body), '更新日志已保存'),
);

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await changelogService.deleteChangeLog(Number(req.params.id));
  return ok(res, true, '更新日志已删除');
});
