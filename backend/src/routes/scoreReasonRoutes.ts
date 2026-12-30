import { Router } from 'express';
import { z } from 'zod';
import {
  createScoreReason,
  deleteScoreReason,
  listScoreReasons,
  moveScoreReason,
  updateScoreReason,
} from '../services/scoreReasonService';
import { authenticate } from '../middleware/auth';
import { requireCapability } from '../middleware/roleGuard';
import { validate } from '../middleware/validate';
import { asyncHandler, ok } from '../utils/http';

const router = Router();
router.use(authenticate);

const textSchema = z.object({
  text: z.string().min(1, '事由不能为空').max(40),
  // 2026-10-16：事由类型（积极 / 消极）；不传则新增默认 positive、改名时保持原样
  kind: z.enum(['positive', 'negative']).optional(),
  // 2026-12-16：事由方面；不传则新增默认 other、改名时保持原样
  aspect: z.enum(['discipline', 'hygiene', 'classroom', 'academic', 'activity', 'other']).optional(),
  // 2026-12-25：这个常用事由的默认分值（可选，正整数；null = 不自动带分）
  value: z.number().int().min(1).max(100).nullable().optional(),
});

/** 查看：所有登录用户（加/减分表单要用） */
router.get('/', asyncHandler(async (_req, res) => ok(res, await listScoreReasons())));

/** 增 / 删 / 改 / 排序：需要「积分管理」权限（积分员、班主任） */
router.post('/', requireCapability('score:manage'), validate({ body: textSchema }), asyncHandler(async (req, res) => {
  const created = await createScoreReason(req.body.text, req.body.kind, req.body.aspect, req.body.value);
  return ok(res, created, `已添加事由：${created.text}`);
}));

router.put('/:id', requireCapability('score:manage'), validate({ body: textSchema }), asyncHandler(async (req, res) => {
  const updated = await updateScoreReason(
    Number(req.params.id),
    req.body.text,
    req.body.kind,
    req.body.aspect,
    req.body.value,
  );
  return ok(res, updated, `已改成：${updated.text}`);
}));

router.delete('/:id', requireCapability('score:manage'), asyncHandler(async (req, res) => {
  const removed = await deleteScoreReason(Number(req.params.id));
  return ok(res, removed, `已删除事由：${removed.text}`);
}));

router.post(
  '/:id/move',
  requireCapability('score:manage'),
  validate({ body: z.object({ direction: z.enum(['up', 'down']) }) }),
  asyncHandler(async (req, res) =>
    ok(res, await moveScoreReason(Number(req.params.id), req.body.direction), '顺序已更新'),
  ),
);

export default router;
