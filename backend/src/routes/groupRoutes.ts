import { Router } from 'express';
import { z } from 'zod';
import { AVATAR_MAX_DATA_URL } from '../utils/constants';
import * as groupController from '../controllers/groupController';
import { authenticate } from '../middleware/auth';
import { requireAnyCapability, requireCapability } from '../middleware/roleGuard';
import { validate } from '../middleware/validate';

const router = Router();
router.use(authenticate);

const optionalPositive = z.number().int().positive().optional().nullable();

const createGroupSchema = z.object({
  name: z.string().min(1, '小组名称不能为空').max(30),
  leaderId: optionalPositive,
});

const updateGroupSchema = z.object({
  name: z.string().min(1).max(30).optional(),
  leaderId: optionalPositive,
});

/** 小组头像：256×256 的 data URL 小图（传 null 表示恢复默认） */
const avatarSchema = z.object({
  avatar: z.string().max(AVATAR_MAX_DATA_URL).nullable(),
});

const importSchema = z.object({
  students: z
    .array(
      z.object({
        name: z.string().min(1, '姓名不能为空'),
        studentId: z.string().min(1, '学号不能为空'),
        groupName: z.string().optional(),
      }),
    )
    .min(1, '导入名单不能为空'),
});

// 列表 / 学生候选：所有登录用户可见（选人加分的下拉要用）
router.get('/', groupController.list);
router.get('/candidates', groupController.candidates);
router.get('/ungrouped', groupController.ungrouped);
// 我的小组：所有登录用户都能看自己所在的小组（不需要额外权限）
router.get('/mine', groupController.mine);

// 建组 / 导入名单 / 删除小组 / 成员管理：需要「小组管理」权限
router.post('/', requireCapability('group:manage'), validate({ body: createGroupSchema }), groupController.create);
/** 批量分组（2026-11-26）：把**已有学生**按姓名分进小组，不新建账号 */
router.post(
  '/assign-batch',
  requireCapability('group:manage'),
  validate({
    body: z.object({
      items: z
        .array(
          z.object({
            name: z.string().min(1, '姓名不能为空').max(40),
            groupName: z.string().min(1, '小组名不能为空').max(30),
            isLeader: z.boolean().optional(),
          }),
        )
        .min(1, '名单不能为空')
        .max(200, '一次最多 200 人'),
    }),
  }),
  groupController.assignGroupsBatch,
);

// 导入名单会创建学生账号，单独需要「导入学生名单」权限
router.post('/import', requireCapability('student:import'), validate({ body: importSchema }), groupController.importStudents);
/** 批量删除小组（「小组管理 → 批量删除」） */
router.post(
  '/batch-delete',
  requireCapability('group:manage'),
  validate({ body: z.object({ ids: z.array(z.number().int().positive()).min(1, '至少选一个小组').max(200) }) }),
  groupController.removeBatch,
);
router.delete('/:id', requireCapability('group:manage'), groupController.remove);
router.post('/:id/members', requireCapability('group:manage'), groupController.addMember);
router.delete('/:id/members/:userId', requireCapability('group:manage'), groupController.removeMember);

// 改组名 / 设组长：小组管理权限，或「只能改本组组名」权限（控制器里再判断是不是自己组）
router.put(
  '/:id',
  requireAnyCapability(['group:manage', 'group:rename']),
  validate({ body: updateGroupSchema }),
  groupController.update,
);

// 改小组头像：小组长只能改自己组，管理员 / 超管能改任何组
router.put(
  '/:id/avatar',
  requireAnyCapability(['group:manage', 'group:rename']),
  validate({ body: avatarSchema }),
  groupController.updateAvatar,
);

export default router;
