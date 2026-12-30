import { Router } from 'express';
import { z } from 'zod';
import { TeacherSubject } from '@prisma/client';
import * as scoreController from '../controllers/scoreController';
import { authenticate } from '../middleware/auth';
import { attachCapabilities, requireAnyCapability, requireCapability } from '../middleware/roleGuard';
import { validate } from '../middleware/validate';

const router = Router();
router.use(authenticate);

const createScoreSchema = z.object({
  userId: z.number().int().positive('请选择学生'),
  value: z
    .number()
    .int('分值必须是整数')
    .refine((v) => v !== 0, '分值不能为 0')
    .refine((v) => Math.abs(v) <= 100, '单次分值请在 ±100 以内'),
  subject: z.nativeEnum(TeacherSubject, { errorMap: () => ({ message: '请选择科目（语文 / 数学……）' }) }),
  reason: z.string().min(1, '请填写加减分原因').max(200),
  // 2026-12-16：方面（纪律/卫生/课堂/学业/活动）。不传仍可创建（旧页面缓存会走「按事由查默认方面」）
  aspect: z
    .enum(['discipline', 'hygiene', 'classroom', 'academic', 'activity', 'other'])
    .optional(),
  groupId: z.number().int().positive().optional().nullable(),
});

// 全班记录列表：只有能看明细的人（积分管理 / 学生管理 / 反馈处理）能拉
router.get('/', requireAnyCapability(['score:manage', 'student:manage', 'feedback:manage']), scoreController.list);
router.get('/leaderboard', scoreController.leaderboard);
router.get('/leaderboard/groups', scoreController.groupLeaderboard);
// 2026-12-16 深夜：标兵 / 之星评选（当前实时 + 上一次结算存档）
router.get('/awards', scoreController.awards);
router.get('/archive', scoreController.archives);
router.get('/archive/:id', scoreController.archiveDetail);

// 批量删除历史存档（2026-11-25 新增）：一次最多 200 份
router.post(
  '/archive/batch-delete',
  requireCapability('score:manage'),
  validate({
    body: z.object({
      ids: z
        .array(z.number().int().positive())
        .min(1, '先勾选要删除的存档')
        .max(200, '一次最多删除 200 份存档'),
    }),
  }),
  scoreController.archiveBatchRemove,
);
router.get('/settlement', scoreController.settlementSettings);
router.get('/user/:id', attachCapabilities, scoreController.userDetail);
router.get('/group/:id', attachCapabilities, scoreController.groupDetail);

router.post('/', requireCapability('score:manage'), validate({ body: createScoreSchema }), scoreController.create);

// 批量加减分：一次给多位同学记上同一件事由、同一个分值
router.post(
  '/batch',
  requireCapability('score:manage'),
  validate({
    body: z.object({
      userIds: z.array(z.number().int().positive()).min(1, '请至少勾选一位同学').max(60, '一次最多 60 人'),
      value: z
        .number()
        .int('分值必须是整数')
        .refine((v) => v !== 0, '分值不能为 0')
        .refine((v) => Math.abs(v) <= 100, '单次分值请在 ±100 以内'),
      subject: z.nativeEnum(TeacherSubject, { errorMap: () => ({ message: '请选择科目（语文 / 数学……）' }) }),
      reason: z.string().min(1, '请填写加减分原因').max(200),
      aspect: z
        .enum(['discipline', 'hygiene', 'classroom', 'academic', 'activity', 'other'])
        .optional(),
    }),
  }),
  scoreController.batchCreate,
);

// 结算设置：自动结算开关 + 「取消本周自动结算」（2026-09-23 新增）
router.put(
  '/settlement',
  requireCapability('score:manage'),
  validate({
    body: z.object({
      autoSettle: z.boolean().optional(),
      skipThisWeek: z.boolean().optional(),
    }),
  }),
  scoreController.updateSettlementSettings,
);

router.delete('/:id', requireCapability('score:manage'), scoreController.remove);

// 批量撤销加减分记录（2026-09-23 新增）：一次最多 200 条
router.post(
  '/batch-delete',
  requireCapability('score:manage'),
  validate({
    body: z.object({
      ids: z.array(z.number().int().positive()).min(1, '先勾选要撤销的记录').max(200, '一次最多撤销 200 条'),
    }),
  }),
  scoreController.batchRemove,
);

export default router;
