import { Router } from 'express';
import { z } from 'zod';
import * as dutyController from '../controllers/dutyController';
import { authenticate } from '../middleware/auth';
import { requireCapability } from '../middleware/roleGuard';
import { validate } from '../middleware/validate';

const router = Router();
router.use(authenticate);

const assignmentSchema = z.object({
  memberName: z.string().min(1, '请填写姓名').max(20),
  memberId: z.number().int().positive().nullable().optional(),
  dutyType: z.string().max(20).nullable().optional(),
  nightShift: z.string().max(20).nullable().optional(),
});

const saveSchema = z.object({
  groupId: z.number().int().positive('请选择值日小组'),
  startDate: z.union([z.string(), z.date()]).optional(),
  indoor: z.array(assignmentSchema).default([]),
  outdoor: z.array(assignmentSchema).default([]),
  notice: z.string().max(500).optional(),
  publishAnnouncement: z.boolean().optional(),
});

// 查看：所有登录用户都能看
router.get('/', dutyController.list);
router.get('/current', dutyController.current);
router.get('/history', dutyController.history);

// 编辑：需要「值日安排」权限
router.put('/assignments', requireCapability('duty:manage'), validate({ body: saveSchema }), dutyController.save);

router.get('/semester', dutyController.semester);
router.put(
  '/semester',
  requireCapability('duty:manage'),
  validate({
    body: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式要像 2026-09-01') }),
  }),
  dutyController.updateSemester,
);

router.post(
  '/apply',
  requireCapability('duty:manage'),
  validate({
    body: z.object({
      groupId: z.number().int().positive(),
      startDate: z.union([z.string(), z.date()]).optional(),
    }),
  }),
  dutyController.applyCurrent,
);

// 删除一条历史值日安排（只删排班明细；必须放在 '/:id' 之前，否则 'history' 会被当成 id）
router.delete(
  '/history',
  requireCapability('duty:manage'),
  validate({
    body: z.object({
      groupId: z.number().int().positive(),
      startDate: z.union([z.string(), z.date()]),
    }),
  }),
  dutyController.deleteHistory,
);

// 撤销本次轮换：回到上一个值日小组（2026-09-23 新增）
router.post(
  '/rotation/undo',
  requireCapability('duty:manage'),
  validate({ body: z.object({ startDate: z.union([z.string(), z.date()]).optional() }).optional() }),
  dutyController.undo,
);

router.delete('/:id', requireCapability('duty:manage'), dutyController.remove);

export default router;
