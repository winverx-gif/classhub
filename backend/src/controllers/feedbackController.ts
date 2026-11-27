import { Request, Response } from 'express';
import * as feedbackService from '../services/feedbackService';
import { asyncHandler, ok } from '../utils/http';
import { currentUserOrThrow } from '../middleware/roleGuard';

/** 提交反馈（所有人） */
export const create = asyncHandler(async (req: Request, res: Response) => {
  const user = currentUserOrThrow(req);
  const result = await feedbackService.createFeedback(user.id, req.body);
  return ok(res, result, '已提交，老师会看到的');
});

/** 我提交过的（所有人） */
export const mine = asyncHandler(async (req: Request, res: Response) => {
  const user = currentUserOrThrow(req);
  return ok(res, await feedbackService.listMyFeedback(user.id));
});

/** 全部反馈（需要 feedback:manage 权限） */
export const listAll = asyncHandler(async (req: Request, res: Response) => {
  const { status, kind } = req.query as Record<string, string>;
  // 2026-09-29（站长补充）：只有「反馈处理」权限的人能看到全部反馈；
  // 只有「积分」权限的人（积分员）看不到运维反馈，只能看到积分申诉。
  const capabilities = req.capabilities ?? [];
  const onlyAppeal = !capabilities.includes('feedback:manage');
  return ok(res, await feedbackService.listAllFeedback({ status, kind, onlyAppeal }));
});

/** 处理（需要 feedback:manage 权限） */
export const handle = asyncHandler(async (req: Request, res: Response) => {
  const user = currentUserOrThrow(req);
  const result = await feedbackService.handleFeedback(Number(req.params.id), req.body, user.id);
  return ok(res, result, '已处理');
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await feedbackService.deleteFeedback(Number(req.params.id));
  return ok(res, true, '已删除');
});
