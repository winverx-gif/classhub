/**
 * IP 归属地查询（给「登录提醒」通知用）
 *
 * 说明：
 *   · 站点在 Cloudflare 隧道后面，所以真实来访 IP 取 `CF-Connecting-IP`，退而取 req.ip；
 *   · 归属地优先用免费的 ip-api.com（中文结果，例如「中国 山东省 济南市（中国联通）」），
 *     查不到就退回 ipwho.is，再不行就用 Cloudflare 给的国家码（只有国家）；
 *   · **所有查询都是「尽力而为」**：超时 2.5 秒、失败就当查不到，绝不影响登录；
 *   · 结果按 IP 缓存 12 小时（全班常常共用一个出口 IP，缓存后基本不会重复请求）。
 *
 * 想彻底关掉「登录提醒」通知：backend/.env 里加 LOGIN_NOTIFY=false。
 */

const LOOKUP_TIMEOUT_MS = 2500;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

export type IpLocationSource = 'ip-api' | 'ipwho' | 'country' | 'local' | 'unknown';

export interface IpLocation {
  /** 给用户看的文字，例如「中国 山东省 济南市（中国联通）」 */
  label: string;
  source: IpLocationSource;
}

const cache = new Map<string, { value: IpLocation; expiresAt: number }>();

/** Cloudflare 的两位国家码 → 中文（常见的够了，查不到就原样显示） */
const COUNTRY_NAMES: Record<string, string> = {
  CN: '中国',
  HK: '中国香港',
  MO: '中国澳门',
  TW: '中国台湾',
  SG: '新加坡',
  MY: '马来西亚',
  JP: '日本',
  KR: '韩国',
  TH: '泰国',
  VN: '越南',
  PH: '菲律宾',
  ID: '印度尼西亚',
  IN: '印度',
  US: '美国',
  CA: '加拿大',
  MX: '墨西哥',
  BR: '巴西',
  GB: '英国',
  DE: '德国',
  FR: '法国',
  NL: '荷兰',
  ES: '西班牙',
  IT: '意大利',
  RU: '俄罗斯',
  AU: '澳大利亚',
  NZ: '新西兰',
  AE: '阿联酋',
  TR: '土耳其',
};

/** 把 x-forwarded-for / ::ffff:1.2.3.4 这类写法整理成纯 IP */
export const normalizeIp = (raw?: string | null): string => {
  const value = (raw ?? '').trim();
  if (!value) return '';
  const first = value.split(',')[0]?.trim() ?? '';
  return first.toLowerCase().startsWith('::ffff:') ? first.slice(7) : first;
};

/** 局域网 / 本机地址（这种地址查不到归属地，直接标明） */
export const isPrivateIp = (ip: string): boolean => {
  if (!ip) return true;
  if (ip === '::1' || ip === 'localhost') return true;
  if (/^(10|127)\./.test(ip)) return true;
  if (ip.startsWith('192.0.2.')) return true;
  if (ip.startsWith('169.254.')) return true;
  if (ip.startsWith('172.')) {
    const second = Number(ip.split('.')[1]);
    return second >= 16 && second <= 31;
  }
  return /^(fc|fd|fe80)/i.test(ip);
};

const clean = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const formatLabel = (places: unknown[], isp?: unknown): string => {
  const unique = [...new Set(places.map(clean).filter(Boolean))];
  const ispName = clean(isp);
  const label = unique.join(' ');
  return ispName ? `${label}（${ispName}）` : label;
};

/** 首选：ip-api.com（免费、无需 key、支持中文） */
const queryIpApi = async (ip: string): Promise<IpLocation | null> => {
  try {
    const response = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?lang=zh-CN&fields=status,country,regionName,city,isp`,
      { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, unknown>;
    if (clean(data.status) !== 'success') return null;
    const label = formatLabel([data.country, data.regionName, data.city], data.isp);
    return label ? { label, source: 'ip-api' } : null;
  } catch {
    return null;
  }
};

/** 备选：ipwho.is（HTTPS、免费、英文结果） */
const queryIpWho = async (ip: string): Promise<IpLocation | null> => {
  try {
    const response = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, unknown>;
    if (data.success === false) return null;
    const connection = (data.connection ?? {}) as Record<string, unknown>;
    const label = formatLabel([data.country, data.region, data.city], connection.isp);
    return label ? { label, source: 'ipwho' } : null;
  } catch {
    return null;
  }
};

/**
 * 查询 IP 归属地。永远不抛错，最差返回「归属地查询失败」。
 * @param rawIp 真实来访 IP（优先传 CF-Connecting-IP）
 * @param countryHint Cloudflare 的 CF-IPCountry（两位国家码），查不到详细地址时兜底用
 */
export const lookupIpLocation = async (
  rawIp?: string | null,
  countryHint?: string | null,
): Promise<IpLocation> => {
  const ip = normalizeIp(rawIp);
  if (!ip) return { label: '未知地区', source: 'unknown' };
  if (isPrivateIp(ip)) return { label: '局域网 / 本机', source: 'local' };

  const hit = cache.get(ip);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  const detailed = (await queryIpApi(ip)) ?? (await queryIpWho(ip));
  if (detailed) {
    cache.set(ip, { value: detailed, expiresAt: Date.now() + CACHE_TTL_MS });
    return detailed;
  }

  // 兜底：Cloudflare 只知道国家，但比「查不到」强
  const code = clean(countryHint).toUpperCase();
  const country = code ? COUNTRY_NAMES[code] ?? code : '';
  const fallback: IpLocation = country
    ? { label: `${country}（详细归属地暂未查到）`, source: 'country' }
    : { label: '归属地查询失败', source: 'unknown' };

  // 兜底结果缓存短一点（1 小时），下次还会再试一次详细查询
  cache.set(ip, { value: fallback, expiresAt: Date.now() + 60 * 60 * 1000 });
  return fallback;
};

/** 仅测试用 */
export const clearIpLocationCache = (): void => cache.clear();
