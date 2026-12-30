import { request } from './api';
import type { AuthResponse, User } from '../types';

export interface AuthConfig {
  allowRegister: boolean;
  /** 班主任是否配好了发信邮箱（配好了才显示「忘记密码 → 邮箱验证码」这条自助通道） */
  emailResetEnabled?: boolean;
}

export interface SendCodeResult {
  email: string;
  /** 多少秒后可以再点「发送验证码」 */
  cooldownSeconds: number;
  /** 验证码多少分钟内有效 */
  expiresInMinutes: number;
  /** 本小时还能再发几次验证码（只有找回密码接口会返回，绑定/解绑不返回） */
  remainingSendsThisHour?: number;
  /** 今天（24 小时内）还能再发几次验证码 */
  remainingSendsToday?: number;
  /** 今天（24 小时内）还能重置几次密码 */
  remainingResetsToday?: number;
  /** 一天最多能重置几次密码 */
  dailyResetLimit?: number;
}

/** 登录：identifier 可以是姓名 / 昵称(ID) / 学号 */
export const login = (identifier: string, password: string) =>
  request<AuthResponse>({ url: '/auth/login', method: 'POST', data: { identifier, password } });

export const register = (data: {
  name: string;
  studentId: string;
  password: string;
  nickname?: string | null;
  groupId?: number | null;
}) => request<AuthResponse>({ url: '/auth/register', method: 'POST', data });

export const fetchMe = () => request<User>({ url: '/auth/me', method: 'GET' });

/** 2026-12-25：按活动自动续期（沿用当前凭证换一张新的 7 天 token，不会顶掉当前设备） */
export const refreshSession = () =>
  request<{ token: string }>({ url: '/auth/refresh', method: 'POST' });

export const fetchAuthConfig = () => request<AuthConfig>({ url: '/auth/config', method: 'GET' });

/** 学生自己改昵称 / 头像 */
export const updateProfile = (data: { nickname?: string | null; avatar?: string | null }) =>
  // 2026-09-30 深夜：头像（尤其是原样存的 GIF）可能是几百 KB 的 data URL，
  // 要经过「手机 → Cloudflare → 隧道 → 家里笔记本」，默认 15 秒超时太短，
  // 站长那张 348KB 的 GIF 就是卡在这里 —— 这条单独放到 60 秒。
  request<User>({ url: '/auth/profile', method: 'PUT', data, timeout: 60000 });

export const changePassword = (oldPassword: string, newPassword: string) =>
  request<{ token: string }>({
    url: '/auth/password',
    method: 'PUT',
    data: { oldPassword, newPassword },
  });

// ------------------------------------------------------------ 邮箱验证码（可选功能）

/** 忘记密码·第一步：把验证码发到邮箱 */
export const sendResetCode = (email: string) =>
  request<SendCodeResult>({ url: '/auth/password/send-code', method: 'POST', data: { email } });

/** 忘记密码·第二步：验证码 + 新密码（两遍） */
export const resetPasswordByCode = (data: {
  email: string;
  code: string;
  newPassword: string;
  confirmPassword: string;
}) => request<boolean>({ url: '/auth/password/reset', method: 'POST', data });

/** 绑定邮箱·第一步：把验证码发到要绑定的邮箱 */
export const sendBindCode = (email: string) =>
  request<SendCodeResult>({ url: '/auth/email/send-code', method: 'POST', data: { email } });

/** 绑定邮箱·第二步：验证码 */
export const bindEmail = (email: string, code: string) =>
  request<User>({ url: '/auth/email/bind', method: 'POST', data: { email, code } });

/** 解绑邮箱·第一步：把验证码发到当前绑定的邮箱（邮箱由服务器取） */
export const sendUnbindCode = () =>
  request<SendCodeResult>({ url: '/auth/email/unbind/send-code', method: 'POST' });

/** 解绑邮箱·第二步：验证码对了才解绑 */
export const unbindEmail = (code: string) =>
  request<User>({ url: '/auth/email/unbind', method: 'POST', data: { code } });

/** 把邮箱打码显示：zhangsan@qq.com → z******n@qq.com */
export const maskEmail = (email?: string | null): string => {
  const value = (email ?? '').trim();
  const at = value.indexOf('@');
  if (at <= 0) return value;
  const name = value.slice(0, at);
  const domain = value.slice(at);
  if (name.length <= 2) return `${name[0]}***${domain}`;
  return `${name[0]}${'*'.repeat(Math.max(3, name.length - 2))}${name[name.length - 1]}${domain}`;
};
