import { Router } from 'express';
import { z } from 'zod';
import * as feedbackController from '../controllers/feedbackController';
import { authenticate } from '../middleware/auth';
import { requireAnyCapability, requireCapability } from '../middleware/roleGuard';
import { validate } from '../middleware/validate';

const router = Router();
router.use(authenticate);

const createSchema = z.object({
  kind: z.enum(['suggestion', 'bug', 'appeal']).optional(),
  content: z.string().min(2, '请把情况写清楚一点').max(600, '内容请控制在 600 字以内'),
  anonymous: z.boolean().optional(),
  scoreRecordId: z.number().int().positive().optional(),
});

const handleSchema = z.object({
  status: z.enum(['done', 'rejected']).optional(),
  reply: z.string().max(600).optional(),
  revokeScore: z.boolean().optional(),
});

// 所有人都能提交、能看自己提交过的
router.post('/', validate({ body: createSchema }), feedbackController.create);
router.get('/mine', feedbackController.mine);

// 管理反馈需要「反馈处理」权限
router.get('/', requireAnyCapability(['feedback:manage', 'score:manage']), feedbackController.listAll);
router.put('/:id/handle', requireAnyCapability(['feedback:manage', 'score:manage']), validate({ body: handleSchema }), feedbackController.handle);
router.delete('/:id', requireAnyCapability(['feedback:manage', 'score:manage']), feedbackController.remove);

export default router;
