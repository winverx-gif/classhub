import { Router } from 'express';
import { z } from 'zod';
import { AVATAR_MAX_DATA_URL } from '../utils/constants';
import * as authController from '../controllers/authController';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';

const router = Router();

const registerSchema = z.object({
  name: z.string().min(1, '姓名不能为空').max(20),
  studentId: z.string().min(1, '学号不能为空').max(30),
  nickname: z.string().max(16).optional().nullable(),
  password: z.string().min(6, '密码至少 6 位').max(64),
  groupId: z.number().int().positive().optional().nullable(),
});

const loginSchema = z.object({
  identifier: z.string().min(1, '请输入名字或 ID').max(30).optional(),
  studentId: z.string().min(1).max(30).optional(),
  password: z.string().min(1, '请输入密码'),
});

const profileSchema = z.object({
  nickname: z.string().max(16).optional().nullable(),
  avatar: z.string().max(AVATAR_MAX_DATA_URL).optional().nullable(),
});

/** 邮箱验证码相关（绑定邮箱 / 忘记密码都走这几个接口） */
const emailSchema = z.object({
  email: z.string().trim().min(3, '请输入邮箱').max(120, '邮箱地址太长了'),
});

const resetCodeSchema = emailSchema;

const resetPasswordSchema = emailSchema.extend({
  code: z.string().trim().length(6, '验证码是 6 位数字'),
  newPassword: z.string().min(6, '新密码至少 6 位').max(64),
  // 重置密码要求输入两遍：这里也校验一次，两边一致才放行
  confirmPassword: z.string().min(1, '请再输入一遍新密码'),
});

const bindEmailSchema = emailSchema.extend({
  code: z.string().trim().length(6, '验证码是 6 位数字'),
});

/** 只要验证码的接口（解绑邮箱）：验证码发到当前已绑定的邮箱，不用前端传邮箱 */
const codeOnlySchema = z.object({
  code: z.string().trim().length(6, '验证码是 6 位数字'),
});

router.get('/config', authController.config);

// 邮箱验证码：绑定邮箱（需登录）与忘记密码（无需登录）
// 忘了密码的同学只要邮箱绑对了，就能自己重置，不用麻烦班主任
router.post(
  '/password/send-code',
  validate({ body: resetCodeSchema }),
  authController.requestPasswordResetCode,
);
router.post(
  '/password/reset',
  validate({ body: resetPasswordSchema }),
  authController.resetPasswordWithCode,
);
router.post(
  '/email/send-code',
  authenticate,
  validate({ body: emailSchema }),
  authController.requestEmailBindCode,
);
router.post(
  '/email/bind',
  authenticate,
  validate({ body: bindEmailSchema }),
  authController.bindEmail,
);
router.post('/email/unbind/send-code', authenticate, authController.requestEmailUnbindCode);
router.post(
  '/email/unbind',
  authenticate,
  validate({ body: codeOnlySchema }),
  authController.unbindEmail,
);

router.post('/register', validate({ body: registerSchema }), authController.register);
router.post('/login', validate({ body: loginSchema }), authController.login);
router.get('/me', authenticate, authController.me);
// 2026-12-25：按活动自动续期（沿用当前凭证换一张新的 7 天 token，不改 sessionVersion）
router.post('/refresh', authenticate, authController.refresh);
router.put('/profile', authenticate, validate({ body: profileSchema }), authController.updateProfile);
router.put(
  '/password',
  authenticate,
  validate({
    body: z.object({
      oldPassword: z.string().min(1),
      newPassword: z.string().min(6, '新密码至少 6 位'),
    }),
  }),
  authController.changePassword,
);
// 首次部署时创建初始超级管理员（系统已有用户时会拒绝）
router.post(
  '/bootstrap',
  validate({
    body: z.object({
      name: z.string().min(1),
      studentId: z.string().min(1),
      password: z.string().min(6),
    }),
  }),
  authController.bootstrap,
);

export default router;
