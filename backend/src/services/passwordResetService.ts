import bcrypt from 'bcryptjs';
import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
import { isMailConfigured, isEmailLike, normalizeEmail, sendMail } from '../utils/mailer';
import * as emailCode from '../utils/emailCode';
import { DEFAULT_STUDENT_PASSWORD } from '../utils/constants';
import { accountThrottle } from '../utils/loginThrottle';
import { createNotification } from './notificationService';
import { toPublicUser } from './authService';
import { kickUserSockets } from '../socket';

/**
 * 邮箱验证码「找回密码 / 绑定邮箱」（可选功能）
 *
 * 设计要点：
 *   · 绑定邮箱完全是自愿的：不绑也能用，忘了密码就找站长/班主任重置（学生管理 → 重置密码）。
 *   · 绑了邮箱的话，忘记密码可以自己在登录页点「忘记密码」，收一封验证码邮件，
 *     输入验证码 + 新密码（输两遍）就能改掉密码，不用麻烦老师。
 *   · 新密码一律要求输入两遍，前后端都校验（前端提示 + 后端兜底）。
 *   · 没配 SMTP（backend/.env 里没有 SMTP_*）时，这些接口会明确地告诉用户「功能没开」，
 *     前端也会自动把「忘记密码」入口的提示改成「找站长/班主任」。
 */

const SALT_ROUNDS = 10;
const PASSWORD_MIN = 6;
const PASSWORD_MAX = 64;
/** 这几个密码太容易被猜到，不许用 */
const WEAK_PASSWORDS = [DEFAULT_STUDENT_PASSWORD, 'teacher123', '12345678', '000000'];

const ensureMailReady = (): void => {
  if (!isMailConfigured()) {
    throw new ApiError(
      503,
      '班主任还没有配置发信邮箱，这个功能暂时用不了。忘了密码的话，直接找站长/班主任在「学生管理 → 重置密码」帮你重置',
    );
  }
};

const assertPasswordOk = (password: string): void => {
  const value = password ?? '';
  if (value.length < PASSWORD_MIN) throw ApiError.badRequest(`新密码至少 ${PASSWORD_MIN} 位`);
  if (value.length > PASSWORD_MAX) throw ApiError.badRequest(`新密码最多 ${PASSWORD_MAX} 位`);
  if (WEAK_PASSWORDS.includes(value)) {
    throw ApiError.badRequest('这个密码太容易猜了，换一个只有自己知道的密码');
  }
};

const mailBody = (code: string, purpose: emailCode.CodePurpose): { subject: string; text: string } => {
  const subject =
    purpose === 'reset'
      ? '【ClassHub】重置密码验证码'
      : purpose === 'bind'
        ? '【ClassHub】绑定邮箱验证码'
        : '【ClassHub】解绑邮箱验证码';

  const opening =
    purpose === 'reset'
      ? '你（或有人用你的邮箱）在 ClassHub · 示例班级 班级系统申请了重置密码。'
      : purpose === 'bind'
        ? '你正在 ClassHub · 示例班级 班级系统里把这个邮箱绑定到自己的账号上。'
        : '你正在 ClassHub · 示例班级 班级系统里解除这个邮箱的绑定（解绑后忘了密码就只能找站长/班主任了）。';

  return {
    subject,
    text: [
      opening,
      '',
      `   验证码：${code}`,
      '',
      `有效期 ${emailCode.CODE_TTL_MINUTES} 分钟，只能使用一次。`,
      '如果这不是你本人操作的，忽略这封邮件就行，你的账号没有任何变化。',
      '',
      '—— ClassHub 班级系统（系统自动发出，请不要回复）',
    ].join('\n'),
  };
};

/** 生成验证码并发邮件；发不出去就把这条验证码删掉，让用户可以马上重试 */
const sendCode = async (input: {
  email: string;
  purpose: emailCode.CodePurpose;
  userId?: number | null;
}): Promise<string> => {
  const code = await emailCode.issueCode(input);
  try {
    await sendMail({ to: input.email, ...mailBody(code, input.purpose) });
  } catch (err) {
    await emailCode.clearPendingCodes(input.email, input.purpose);
    const reason = err instanceof Error ? err.message : String(err);
    throw new ApiError(503, `验证码没能发出去：${reason}。可以过一会儿再试，或找站长/班主任重置密码`);
  }
  return code;
};

// ------------------------------------------------------------ 忘记密码（未登录）

/** 第一步：用户填邮箱，我们发验证码过去 */
export const requestPasswordResetCode = async (email: string, ipKey?: string) => {
  const normalized = normalizeEmail(email);
  if (!isEmailLike(normalized)) throw ApiError.badRequest('邮箱地址看起来不对，检查一下再试');

  ensureMailReady();

  const user = await prisma.user.findFirst({ where: { email: normalized } });
  if (!user) {
    throw ApiError.notFound(
      '这个邮箱还没有绑定过账号。可以核对一下邮箱有没有写错，或者找站长/班主任重置密码',
    );
  }

  // 账号额度：24 小时内最多重置 MAX_RESETS_PER_DAY 次。
  // 正常同学一个月也用不上一次，这个额度是防着「有人拿别人的邮箱反复重置、把账号锁住」
  const resetsToday = await emailCode.countRecentResets(user.id);
  if (resetsToday >= emailCode.MAX_RESETS_PER_DAY) {
    throw new ApiError(
      429,
      `这个账号 24 小时内已经重置密码 ${emailCode.MAX_RESETS_PER_DAY} 次了（额度用完了），请明天再试；急着登录就找站长/班主任帮你重置`,
    );
  }

  await emailCode.assertCanSend(normalized, 'reset', ipKey);
  await sendCode({ email: normalized, purpose: 'reset', userId: user.id });

  // 把「还剩多少额度」一并告诉前端，让学生自己心里有数
  const [sendsLastHour, sendsLastDay] = await Promise.all([
    emailCode.countRecentSends(normalized, 'reset', 60 * 60 * 1000),
    emailCode.countRecentSends(normalized, 'reset', emailCode.DAY_MS),
  ]);

  return {
    email: normalized,
    cooldownSeconds: emailCode.RESEND_COOLDOWN_SECONDS,
    expiresInMinutes: emailCode.CODE_TTL_MINUTES,
    /** 本小时还能再发几次验证码 */
    remainingSendsThisHour: Math.max(
      0,
      emailCode.MAX_SENDS_PER_HOUR_PER_EMAIL - sendsLastHour,
    ),
    /** 今天（24 小时内）还能再发几次验证码 */
    remainingSendsToday: Math.max(0, emailCode.MAX_SENDS_PER_DAY_PER_EMAIL - sendsLastDay),
    /** 今天（24 小时内）还能重置几次密码 */
    remainingResetsToday: Math.max(0, emailCode.MAX_RESETS_PER_DAY - resetsToday),
    /** 一天最多能重置几次 */
    dailyResetLimit: emailCode.MAX_RESETS_PER_DAY,
  };
};

/** 第二步：用户填验证码 + 新密码（两遍），改掉密码 */
export const resetPasswordWithCode = async (input: {
  email: string;
  code: string;
  newPassword: string;
  confirmPassword: string;
}) => {
  const normalized = normalizeEmail(input.email);
  if (!isEmailLike(normalized)) throw ApiError.badRequest('邮箱地址看起来不对，检查一下再试');

  // 两次输入必须一致（前端会提示，这里再兜一道）
  if ((input.newPassword ?? '') !== (input.confirmPassword ?? '')) {
    throw ApiError.badRequest('两次输入的新密码不一样，请重新输入');
  }
  assertPasswordOk(input.newPassword);

  const userId = await emailCode.consumeCode({
    email: normalized,
    purpose: 'reset',
    code: input.code,
  });

  if (!userId) throw ApiError.badRequest('这个邮箱没有绑定过账号，请重新获取验证码');

  await prisma.user.update({
    where: { id: userId },
    data: {
      password: await bcrypt.hash(input.newPassword, SALT_ROUNDS),
      // 登录版本号 +1：这个账号在其它设备上的旧登录立即作废（防止别人还用旧登录态操作）
      sessionVersion: { increment: 1 },
    },
  });
  kickUserSockets(userId);

  // 密码改了，之前登录失败的临时锁定也一起清掉，免得新密码还要等几分钟才能登
  accountThrottle.clear(String(userId));
  await emailCode.clearPendingCodes(normalized, 'reset');

  await createNotification(
    userId,
    '你的密码刚刚用邮箱验证码重置了。如果不是你本人操作，请马上找站长/班主任。',
    { type: 'important' },
  );

  return true;
};

// ------------------------------------------------------------ 绑定 / 更换 / 解绑邮箱（登录后）

/** 已登录：填一个新邮箱，我们发验证码过去 */
export const requestEmailBindCode = async (userId: number, email: string, ipKey?: string) => {
  const normalized = normalizeEmail(email);
  if (!isEmailLike(normalized)) throw ApiError.badRequest('邮箱地址看起来不对，检查一下再试');

  ensureMailReady();

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) throw ApiError.notFound('用户不存在');
  if (user.email === normalized) throw ApiError.badRequest('这个邮箱已经绑定在你的账号上了');

  const taken = await prisma.user.findFirst({ where: { email: normalized } });
  if (taken) throw ApiError.conflict('这个邮箱已经绑定过别的账号了，换一个，或先让对方解绑');

  await emailCode.assertCanSend(normalized, 'bind', ipKey);
  await sendCode({ email: normalized, purpose: 'bind', userId });

  return {
    email: normalized,
    cooldownSeconds: emailCode.RESEND_COOLDOWN_SECONDS,
    expiresInMinutes: emailCode.CODE_TTL_MINUTES,
  };
};

/** 已登录：填验证码，完成绑定（换绑也是走这里） */
export const bindEmailWithCode = async (userId: number, email: string, code: string) => {
  const normalized = normalizeEmail(email);
  if (!isEmailLike(normalized)) throw ApiError.badRequest('邮箱地址看起来不对，检查一下再试');

  const codeUserId = await emailCode.consumeCode({ email: normalized, purpose: 'bind', code });
  if (!codeUserId || codeUserId !== userId) {
    throw ApiError.badRequest('这个验证码和当前登录的账号对不上，请重新获取');
  }

  const taken = await prisma.user.findFirst({ where: { email: normalized } });
  if (taken && taken.id !== userId) {
    throw ApiError.conflict('这个邮箱已经绑定过别的账号了，换一个吧');
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { email: normalized },
    include: { group: true },
  });

  await createNotification(
    userId,
    `已绑定邮箱 ${normalized}。以后忘了密码，可以在登录页点「忘记密码」自己重置。`,
  );

  return toPublicUser(updated);
};

/** 已登录：解绑前把验证码发到**当前绑定的那个邮箱**（邮箱由服务端取，不让前端指定，避免被改成别人的） */
export const requestEmailUnbindCode = async (userId: number, ipKey?: string) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) throw ApiError.notFound('用户不存在');
  if (!user.email) throw ApiError.badRequest('你的账号还没有绑定邮箱');

  ensureMailReady();

  const email = normalizeEmail(user.email);
  await emailCode.assertCanSend(email, 'unbind', ipKey);
  await sendCode({ email, purpose: 'unbind', userId });

  return {
    email,
    cooldownSeconds: emailCode.RESEND_COOLDOWN_SECONDS,
    expiresInMinutes: emailCode.CODE_TTL_MINUTES,
  };
};

/**
 * 已登录：输入验证码才能解除绑定
 *
 * 为什么要这一步：解绑相当于把这个账号的「自助找回密码」能力关掉；万一别人用初始密码
 * 登进了你的账号，也不能一键把你的邮箱解掉。验证码发给原邮箱，只有邮箱主人能拿到。
 */
export const unbindEmail = async (userId: number, code: string) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) throw ApiError.notFound('用户不存在');
  if (!user.email) throw ApiError.badRequest('你的账号还没有绑定邮箱');

  const email = normalizeEmail(user.email);
  const codeUserId = await emailCode.consumeCode({ email, purpose: 'unbind', code });
  if (!codeUserId || codeUserId !== userId) {
    throw ApiError.badRequest('这个验证码和当前登录的账号对不上，请重新获取');
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { email: null },
    include: { group: true },
  });

  await emailCode.clearPendingCodes(email, 'unbind');
  await createNotification(
    userId,
    `已解除邮箱绑定（${email}）。以后忘了密码，请找站长/班主任重置。`,
    { type: 'important' },
  );

  return toPublicUser(updated);
};
