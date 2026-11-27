import { Router } from 'express';
import { z } from 'zod';
import { TeacherSubject } from '@prisma/client';
import * as userController from '../controllers/userController';
import { authenticate } from '../middleware/auth';
import { attachCapabilities, requireCapability, requireSuperAdmin } from '../middleware/roleGuard';
import { validate } from '../middleware/validate';
import { ROLE_PRIORITY } from '../utils/permissions';

const router = Router();
// attachCapabilities 只把最新身份+权限装进 req（不拦人）；
// 具体放不放行由「对象是学生还是老师」决定，见 userService.assertAccountAccess
router.use(authenticate, attachCapabilities);

/**
 * 身份取值直接取「身份优先级」表（utils/permissions.ts 里的唯一来源），
 * 不在这里手写一份 —— 2026-09-20 就是因为这里留着老的 6 个角色，
 * 新增「值日安排人员」后一保存就报 “Invalid enum value ... received 'DUTY_MANAGER'”。
 */
const roleValues = ROLE_PRIORITY as unknown as [string, ...string[]];

/**
 * 账号分两类，管的人也分两类：
 *   · 学生账号 → 「学生管理」权限（student:manage，可以授权给别人）
 *   · 老师账号 → **只有超级管理员**（2026-09-20 起按身份判断，不再做成权限码）
 * 改资料 / 改密码 / 删除时会先看目标账号属于哪一类（userService.assertAccountAccess）。
 */

const updateSchema = z.object({
  name: z.string().min(1, '姓名不能为空').max(20).optional(),
  nickname: z.string().max(16).nullable().optional(),
  groupId: z.number().int().positive().nullable().optional(),
  /** 老师账号标记：勾上就移到「教师管理」 */
  isTeacher: z.boolean().optional(),
  /** 任课科目（老师账号） */
  subject: z.nativeEnum(TeacherSubject).nullable().optional(),
  role: z.enum(roleValues).optional(),
  /** 全部身份（可多选：既是小组长又是超级管理员…） */
  roles: z.array(z.enum(roleValues)).optional(),
  /** 额外权限（勾选的权限代码） */
  permissions: z.array(z.string()).optional(),
  /** 被取消的权限 */
  deniedPermissions: z.array(z.string()).optional(),
});

/** 新建账号（「添加新用户」）：学生 / 老师都走这一个接口 */
const createSchema = z.object({
  isTeacher: z.boolean().optional(),
  subject: z.nativeEnum(TeacherSubject).nullable().optional(),
  /** 姓名：可以不填（老师自动叫「语文老师」，学生用登录账号当名字），之后能改 */
  name: z.string().max(20).optional(),
  nickname: z.string().max(16).nullable().optional(),
  /** 登录账号（学号 / 工号），留空自动生成 */
  loginName: z.string().max(30).optional(),
  /** 初始密码，不填 = 123456 */
  password: z.string().max(64).optional(),
  groupId: z.number().int().positive().nullable().optional(),
  roles: z.array(z.enum(roleValues)).optional(),
  permissions: z.array(z.string()).optional(),
  deniedPermissions: z.array(z.string()).optional(),
});

const resetPasswordSchema = z.object({
  newPassword: z.string().min(6, '密码至少 6 位').max(64).optional(),
});

/** 学生名单（只含学生） */
router.get('/', requireCapability('student:manage'), userController.list);
/** 老师名单（教师管理页）：只有超级管理员能进 */
router.get('/teachers', requireSuperAdmin, userController.listTeachers);
/** 新建账号：学生要学生管理权限，老师要超管（在 service 里判断） */
router.post('/', validate({ body: createSchema }), userController.create);
router.put('/:id', validate({ body: updateSchema }), userController.update);
/** 批量删除账号（「学生管理 → 批量删除」）：权限判断和单个删除完全一样（在 service 里） */
router.post(
  '/batch-delete',
  validate({ body: z.object({ ids: z.array(z.number().int().positive()).min(1, '至少选一个账号').max(200) }) }),
  userController.removeBatch,
);
router.delete('/:id', userController.remove);
router.put('/:id/password', validate({ body: resetPasswordSchema }), userController.resetPassword);

export default router;
