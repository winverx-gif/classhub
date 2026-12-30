import { Request, Response } from 'express';
import * as authService from '../services/authService';
import * as passwordResetService from '../services/passwordResetService';
import { isMailConfigured } from '../utils/mailer';
import { asyncHandler, ok } from '../utils/http';
import { currentUser } from '../middleware/auth';

export const register = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.register(req.body);
  return ok(res, result, '注册成功');
});

export const login = asyncHandler(async (req: Request, res: Response) => {
  const { identifier, studentId, password } = req.body;
  // 兼容旧前端：仍可传 studentId。
  // 真实来访 IP 优先用 Cloudflare 的 CF-Connecting-IP（隧道后面最准），限流与「登录提醒」都用它
  const clientIp =
    (req.headers['cf-connecting-ip'] as string | undefined)?.trim() || req.ip;
  const countryHint = (req.headers['cf-ipcountry'] as string | undefined) ?? null;
  const result = await authService.login(identifier ?? studentId, password, clientIp, countryHint);
  return ok(res, result, '登录成功');
});

export const me = asyncHandler(async (req: Request, res: Response) => {
  const user = await authService.getMe(currentUser(req).id);
  return ok(res, user);
});

/** 2026-12-25：沿用当前凭证再续 7 天（按活动自动续期；不会改登录版本号） */
export const refresh = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.refreshSession(currentUser(req).id);
  return ok(res, result, '登录状态已续期');
});

/** 学生自己改昵称(ID) / 头像 */
export const updateProfile = asyncHandler(async (req: Request, res: Response) => {
  const user = await authService.updateProfile(currentUser(req).id, req.body);
  return ok(res, user, '资料已更新');
});

export const changePassword = asyncHandler(async (req: Request, res: Response) => {
  const { oldPassword, newPassword } = req.body;
  // 改完会给当前设备一张新凭证（其它设备的旧凭证已作废），前端要把它存下来
  const result = await authService.changePassword(currentUser(req).id, oldPassword, newPassword);
  return ok(res, result, '密码修改成功，其它设备上的登录已自动退出');
});

export const bootstrap = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.bootstrapSuperAdmin(req.body);
  return ok(res, result, '初始管理员创建成功');
});

/** 公开配置：前端据此决定是否显示注册入口 / 邮箱找回入口 */
export const config = asyncHandler(async (_req: Request, res: Response) =>
  ok(res, {
    allowRegister: authService.isRegisterAllowed(),
    // 班主任在 backend/.env 里配好 SMTP_* 之后，这个才会是 true
    emailResetEnabled: isMailConfigured(),
    year: new Date().getFullYear(),
  }),
);

// ---------------- 邮箱验证码：忘记密码（未登录也能用） ----------------

/** 第一步：填邮箱，我们把 6 位验证码发过去 */
export const requestPasswordResetCode = asyncHandler(async (req: Request, res: Response) => {
  const result = await passwordResetService.requestPasswordResetCode(req.body.email, req.ip);
  return ok(res, result, '验证码已经发出，请去邮箱查收（垃圾邮件文件夹也看一眼）');
});

/** 第二步：填验证码 + 新密码（两遍） */
export const resetPasswordWithCode = asyncHandler(async (req: Request, res: Response) => {
  await passwordResetService.resetPasswordWithCode(req.body);
  return ok(res, true, '密码已重置，请用新密码登录');
});

// ---------------- 邮箱验证码：绑定 / 更换 / 解绑邮箱（要登录） ----------------

/** 填一个新邮箱，发验证码过去 */
export const requestEmailBindCode = asyncHandler(async (req: Request, res: Response) => {
  const result = await passwordResetService.requestEmailBindCode(
    currentUser(req).id,
    req.body.email,
    req.ip,
  );
  return ok(res, result, '验证码已经发出，请去邮箱查收（垃圾邮件文件夹也看一眼）');
});

/** 填验证码，完成绑定 */
export const bindEmail = asyncHandler(async (req: Request, res: Response) => {
  const user = await passwordResetService.bindEmailWithCode(
    currentUser(req).id,
    req.body.email,
    req.body.code,
  );
  return ok(res, user, '邮箱绑定成功');
});

/** 解绑：先把验证码发到当前绑定的邮箱 */
export const requestEmailUnbindCode = asyncHandler(async (req: Request, res: Response) => {
  const result = await passwordResetService.requestEmailUnbindCode(currentUser(req).id, req.ip);
  return ok(res, result, '验证码已经发出，请去邮箱查收（垃圾邮件文件夹也看一眼）');
});

/** 解绑：验证码对了才解绑 */
export const unbindEmail = asyncHandler(async (req: Request, res: Response) => {
  const user = await passwordResetService.unbindEmail(currentUser(req).id, req.body.code);
  return ok(res, user, '已解除邮箱绑定');
});
