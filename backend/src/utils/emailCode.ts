import { randomInt } from 'crypto';
import bcrypt from 'bcryptjs';
import prisma from './prisma';
import { ApiError } from './http';

/**
 * 邮箱验证码（找回密码 / 绑定邮箱 / 解绑邮箱共用）
 *
 * 规矩（都是为了别被同学乱刷）：
 *   · 验证码 6 位数字，10 分钟内有效，用完即废
 *   · 同一个邮箱 60 秒内只能发一次，一小时最多 5 次，24 小时最多 10 次
 *   · 同一个 IP 一小时最多发 20 次（学校出口 IP 常常是共用的，所以放宽一点）
 *   · 一个验证码最多试错 5 次，超过就得重新获取
 *   · 数据库里只存 bcrypt 哈希，不存明文（万一数据被人看到也不能拿来用）
 */

export type CodePurpose = 'reset' | 'bind' | 'unbind';

export const CODE_TTL_MINUTES = 10;
export const RESEND_COOLDOWN_SECONDS = 60;
export const MAX_VERIFY_ATTEMPTS = 5;
export const MAX_SENDS_PER_HOUR_PER_EMAIL = 5;
export const MAX_SENDS_PER_DAY_PER_EMAIL = 10;
/** 同一个账号 24 小时内最多能成功重置几次密码 */
export const MAX_RESETS_PER_DAY = 3;

export const CODE_TTL_MS = CODE_TTL_MINUTES * 60 * 1000;
const RESEND_COOLDOWN_MS = RESEND_COOLDOWN_SECONDS * 1000;
const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SENDS_PER_HOUR_PER_IP = 20;
const SALT_ROUNDS = 10;

/** IP 发信计数（内存，后端重启清零） */
const ipSendLog = new Map<string, number[]>();

const generateCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, '0');

const purposeLabel = (purpose: CodePurpose): string =>
  purpose === 'reset' ? '找回密码' : purpose === 'bind' ? '绑定邮箱' : '解绑邮箱';

/** 冷却 + 频率限制；不通过就抛 429 */
export const assertCanSend = async (
  email: string,
  purpose: CodePurpose,
  ipKey?: string,
): Promise<void> => {
  const last = await prisma.emailCode.findFirst({
    where: { email, purpose },
    orderBy: { createdAt: 'desc' },
  });
  if (last) {
    const elapsed = Date.now() - last.createdAt.getTime();
    if (elapsed < RESEND_COOLDOWN_MS) {
      const wait = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
      throw new ApiError(429, `刚发过一次验证码，请 ${wait} 秒后再点「发送验证码」`);
    }
  }

  const hourAgo = new Date(Date.now() - HOUR_MS);
  const emailCount = await prisma.emailCode.count({
    where: { email, purpose, createdAt: { gte: hourAgo } },
  });
  if (emailCount >= MAX_SENDS_PER_HOUR_PER_EMAIL) {
    throw new ApiError(
      429,
      `这个邮箱一小时内最多发 ${MAX_SENDS_PER_HOUR_PER_EMAIL} 次验证码，请过一会儿再试`,
    );
  }

  // 整天额度：防止有人跨小时慢慢刷（或者被同学拿来恶作剧）
  const dayAgo = new Date(Date.now() - DAY_MS);
  const dayCount = await prisma.emailCode.count({
    where: { email, purpose, createdAt: { gte: dayAgo } },
  });
  if (dayCount >= MAX_SENDS_PER_DAY_PER_EMAIL) {
    throw new ApiError(
      429,
      `这个邮箱 24 小时内最多发 ${MAX_SENDS_PER_DAY_PER_EMAIL} 次验证码，请明天再试（急着登录就找站长/班主任帮你重置）`,
    );
  }

  const ip = (ipKey ?? '').trim();
  if (ip) {
    const now = Date.now();
    const hits = (ipSendLog.get(ip) ?? []).filter((time) => now - time < HOUR_MS);
    if (hits.length >= MAX_SENDS_PER_HOUR_PER_IP) {
      throw new ApiError(429, '当前网络发验证码太频繁了，请过一会儿再试');
    }
    hits.push(now);
    ipSendLog.set(ip, hits);
  }

  // 顺手清掉早就过期的旧记录，别让表一直长
  await prisma.emailCode.deleteMany({
    where: { expiresAt: { lt: new Date(Date.now() - HOUR_MS) } },
  });
};

/** 生成并入库（返回明文验证码，交给调用方去发邮件） */
export const issueCode = async (input: {
  email: string;
  purpose: CodePurpose;
  userId?: number | null;
}): Promise<string> => {
  const code = generateCode();

  // 同一个邮箱 + 用途只保留最新一个未用过的验证码
  await prisma.emailCode.deleteMany({
    where: { email: input.email, purpose: input.purpose, usedAt: null },
  });

  await prisma.emailCode.create({
    data: {
      email: input.email,
      purpose: input.purpose,
      userId: input.userId ?? null,
      codeHash: await bcrypt.hash(code, SALT_ROUNDS),
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    },
  });

  return code;
};

/** 校验验证码；对了就把这次记录标记成已用，返回记录里带的 userId */
export const consumeCode = async (input: {
  email: string;
  purpose: CodePurpose;
  code: string;
}): Promise<number | null> => {
  const code = (input.code ?? '').trim();
  if (!/^\d{6}$/.test(code)) throw ApiError.badRequest('验证码是 6 位数字，请检查一下');

  const record = await prisma.emailCode.findFirst({
    where: {
      email: input.email,
      purpose: input.purpose,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!record) {
    throw ApiError.badRequest(
      `验证码已过期或还没发过（${purposeLabel(input.purpose)}验证码 ${CODE_TTL_MINUTES} 分钟内有效），请重新获取`,
    );
  }

  if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
    throw ApiError.badRequest('这个验证码错误次数太多，已经作废了，请重新获取一个新的');
  }

  const matched = await bcrypt.compare(code, record.codeHash);
  if (!matched) {
    const updated = await prisma.emailCode.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    const left = MAX_VERIFY_ATTEMPTS - updated.attempts;
    if (left <= 0) {
      throw ApiError.badRequest('验证码错误次数太多，已经作废了，请重新获取一个新的');
    }
    throw ApiError.badRequest(`验证码不对，还可以再试 ${left} 次`);
  }

  await prisma.emailCode.update({ where: { id: record.id }, data: { usedAt: new Date() } });
  return record.userId;
};

/** 清掉某个邮箱还没用掉的验证码（换绑 / 解绑之后用） */
export const clearPendingCodes = async (email: string, purpose?: CodePurpose): Promise<void> => {
  await prisma.emailCode.deleteMany({
    where: {
      email,
      usedAt: null,
      ...(purpose ? { purpose } : {}),
    },
  });
};

/** 统计某个账号最近 24 小时成功重置过几次密码（用于「一天最多重置 3 次」的额度） */
export const countRecentResets = async (userId: number): Promise<number> =>
  prisma.emailCode.count({
    where: { userId, purpose: 'reset', usedAt: { gte: new Date(Date.now() - DAY_MS) } },
  });

/** 统计某个邮箱最近一段时间发过多少次验证码（用于把「还剩几次」告诉前端） */
export const countRecentSends = async (
  email: string,
  purpose: CodePurpose,
  windowMs: number,
): Promise<number> =>
  prisma.emailCode.count({
    where: { email, purpose, createdAt: { gte: new Date(Date.now() - windowMs) } },
  });
