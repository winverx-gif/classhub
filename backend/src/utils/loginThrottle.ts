import { ApiError } from './http';

/**
 * 登录失败限流（内存版，后端重启后清零）
 *
 * 为什么需要：关掉自助注册后，陌生人虽然进不来，但班里有同学可能拿别人的
 * 姓名 / 学号乱试密码。限制「同一个账号连续失败 5 次就临时锁定」能挡住这种事。
 *
 * 两把锁：
 *   · 账号锁：同一个账号 10 分钟内失败 5 次 → 锁 5 分钟（默认）
 *   · 网络锁：同一个 IP 10 分钟内失败 30 次 → 锁 5 分钟（默认，阈值放宽，
 *             因为学校里所有同学可能共用一个出口 IP，不能太敏感）
 */
export interface ThrottleOptions {
  /** 允许的失败次数 */
  maxFailures?: number;
  /** 统计窗口（毫秒） */
  windowMs?: number;
  /** 锁定时长（毫秒） */
  lockMs?: number;
  /** 提示语里的称呼，例如「这个账号」「当前网络」 */
  label?: string;
  /** 额外提示 */
  hint?: string;
  /** 取当前时间（测试时可注入假时钟） */
  now?: () => number;
}

interface Entry {
  failures: number;
  windowStart: number;
  lockedUntil: number;
}

export const createLoginThrottle = (options: ThrottleOptions = {}) => {
  const maxFailures = options.maxFailures ?? 5;
  const windowMs = options.windowMs ?? 10 * 60 * 1000;
  const lockMs = options.lockMs ?? 5 * 60 * 1000;
  const label = options.label ?? '这个账号';
  const hint = options.hint ? `（${options.hint}）` : '';
  const now = options.now ?? (() => Date.now());
  const store = new Map<string, Entry>();

  const keyOf = (key?: string | null) => (key ?? '').trim().toLowerCase();

  /** 被锁着就直接抛 429；窗口过期则顺手清掉计数 */
  const assertAllowed = (key?: string | null) => {
    const id = keyOf(key);
    if (!id) return;

    const entry = store.get(id);
    if (!entry) return;

    const t = now();
    if (entry.lockedUntil > t) {
      const minutes = Math.max(1, Math.ceil((entry.lockedUntil - t) / 60000));
      throw new ApiError(429, `${label}登录失败次数过多，已临时锁定，请 ${minutes} 分钟后再试${hint}`);
    }
    if (t - entry.windowStart > windowMs) {
      store.delete(id);
    }
  };

  /** 记一次失败；到达阈值就上锁 */
  const recordFailure = (key?: string | null) => {
    const id = keyOf(key);
    if (!id) return;

    const t = now();
    const entry = store.get(id);
    if (!entry || t - entry.windowStart > windowMs) {
      store.set(id, { failures: 1, windowStart: t, lockedUntil: 0 });
      return;
    }
    entry.failures += 1;
    if (entry.failures >= maxFailures) {
      entry.lockedUntil = t + lockMs;
    }
  };

  /** 登录成功：清掉这个账号的失败计数（IP 的计数不清，避免用别人的号当“洗白”工具） */
  const clear = (key?: string | null) => {
    const id = keyOf(key);
    if (id) store.delete(id);
  };

  return {
    assertAllowed,
    recordFailure,
    clear,
    maxFailures,
    /** 仅测试用 */
    size: () => store.size,
  };
};

/** 账号锁：10 分钟 5 次 */
export const accountThrottle = createLoginThrottle({
  maxFailures: 5,
  label: '这个账号',
  hint: '忘了密码可以找站长/班主任重置',
});

/** 网络锁：10 分钟 30 次（阈值放宽，避免学校同一个出口 IP 被误伤） */
export const ipThrottle = createLoginThrottle({
  maxFailures: 30,
  label: '当前网络',
});
