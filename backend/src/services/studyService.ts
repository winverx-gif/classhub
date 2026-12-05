import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
import { avatarVersion } from '../utils/avatar';

/**
 * 自习室（Study With Miku 融合）—— 学习数据 / 日历 / 个人资料
 *
 * 2026-11-27 新增。这一层只做「每个学生自己的自习数据」，跟班级积分、成绩完全无关。
 * 上游（shshouse/StudyWithMiku）原本把这些存在 Supabase / Cloudflare D1 里，
 * 这里改用班里现成的 PostgreSQL（Prisma），账号也直接用 ClassHub 的账号。
 */

/** 学习数据的 JSON 体积上限：挡一下，别让前端把几 MB 的东西塞进来 */
const MAX_JSON_BYTES = 256 * 1024;

const assertJsonSize = (value: unknown, label: string): void => {
  const bytes = Buffer.byteLength(JSON.stringify(value ?? null), 'utf8');
  if (bytes > MAX_JSON_BYTES) {
    throw ApiError.badRequest(`${label} 太大了（上限 256KB）`);
  }
};

export type StudyDataSnapshot = {
  stats: Record<string, unknown>;
  todos: unknown[];
  settings: Record<string, unknown>;
  revision: number;
  updated_at: string;
};

const emptyData = (): StudyDataSnapshot => ({
  stats: {},
  todos: [],
  settings: {},
  revision: 0,
  updated_at: new Date(0).toISOString(),
});

const toSnapshot = (row: {
  stats: unknown;
  todos: unknown;
  settings: unknown;
  revision: number;
  updatedAt: Date;
}): StudyDataSnapshot => ({
  stats: (row.stats as Record<string, unknown>) ?? {},
  todos: Array.isArray(row.todos) ? (row.todos as unknown[]) : [],
  settings: (row.settings as Record<string, unknown>) ?? {},
  revision: row.revision,
  updated_at: row.updatedAt.toISOString(),
});

/** 读某个学生的自习数据；从没存过就返回一份空的（revision = 0，前端会走「首次写入」） */
export const getStudyData = async (userId: number): Promise<StudyDataSnapshot> => {
  const row = await prisma.studyData.findUnique({ where: { userId } });
  return row ? toSnapshot(row) : emptyData();
};

/**
 * 写自习数据（带版本号冲突检测）。
 * expectedRevision 对不上就抛 409，并把远端最新一份带回去，前端会自己合并后重试。
 */
export const saveStudyData = async (
  userId: number,
  input: {
    stats?: unknown;
    todos?: unknown;
    settings?: unknown;
    expectedRevision?: number | null;
  },
): Promise<StudyDataSnapshot> => {
  const existing = await prisma.studyData.findUnique({ where: { userId } });
  const currentRevision = existing?.revision ?? 0;

  if (
    typeof input.expectedRevision === 'number' &&
    Number.isFinite(input.expectedRevision) &&
    input.expectedRevision !== currentRevision
  ) {
    // 409：交给控制器把远端数据一起返回
    throw new StudyConflictError(existing ? toSnapshot(existing) : emptyData());
  }

  const stats = (input.stats ?? {}) as Record<string, unknown>;
  const todos = Array.isArray(input.todos) ? input.todos : [];
  const settings = (input.settings ?? {}) as Record<string, unknown>;

  assertJsonSize(stats, '学习统计');
  assertJsonSize(todos, '待办');
  assertJsonSize(settings, '设置');

  const saved = await prisma.studyData.upsert({
    where: { userId },
    create: {
      userId,
      stats: stats as never,
      todos: todos as never,
      settings: settings as never,
      revision: 1,
    },
    update: {
      stats: stats as never,
      todos: todos as never,
      settings: settings as never,
      revision: { increment: 1 },
    },
  });

  return toSnapshot(saved);
};

/** 版本冲突：控制器据此返回 409 + 远端最新数据 */
export class StudyConflictError extends Error {
  snapshot: StudyDataSnapshot;

  constructor(snapshot: StudyDataSnapshot) {
    super('数据已被其它设备修改');
    this.name = 'StudyConflictError';
    this.snapshot = snapshot;
  }
}

/** 日历：每天学了多久 + 学习计划 */
export const getStudyCalendar = async (userId: number) => {
  const row = await prisma.studyCalendar.findUnique({ where: { userId } });
  return {
    dailyLog: (row?.dailyLog as Record<string, unknown>) ?? {},
    plans: (row?.plans as Record<string, unknown>) ?? {},
  };
};

export const saveStudyCalendar = async (
  userId: number,
  input: { dailyLog?: unknown; plans?: unknown },
) => {  const dailyLog = (input.dailyLog ?? {}) as Record<string, unknown>;
  const plans = (input.plans ?? {}) as Record<string, unknown>;
  assertJsonSize(dailyLog, '日历记录');
  assertJsonSize(plans, '学习计划');

  const saved = await prisma.studyCalendar.upsert({
    where: { userId },
    create: { userId, dailyLog: dailyLog as never, plans: plans as never },
    update: { dailyLog: dailyLog as never, plans: plans as never },
  });

  return {
    dailyLog: (saved.dailyLog as Record<string, unknown>) ?? {},
    plans: (saved.plans as Record<string, unknown>) ?? {},
  };
};

/**
 * 年度总结海报的「班级百分位」—— 2026-12-05 新增
 *
 * 上游海报比的是**他们全站 1940 个用户**（数据写死在 `study/src/data/siteSnapshot.js`），
 * 我们照搬就变成「全站 1940 位用户里你超过了 X%」——那是别人的站，跟班里没关系。
 * 这里用班里真实的 `study_calendars` 算：区间内每个人的学习秒数 → 我的名次 / 百分位。
 *
 * 口径和前端 `buildYearlyReport` 一致：按日期键过滤 [from, to]，单日最多算 86400 秒
 * （多端同时计时会把一天记成几十小时，不截断就失真）。
 */
export const getClassRank = async (userId: number, range: { from: string; to: string }) => {
  const CAP_SECONDS = 86400;
  const rows = await prisma.studyCalendar.findMany({ select: { userId: true, dailyLog: true } });

  const totals = rows.map((row) => {
    const dailyLog = (row.dailyLog ?? {}) as Record<string, { studyTime?: unknown }>;
    let seconds = 0;
    for (const [date, entry] of Object.entries(dailyLog)) {
      if (date < range.from || date > range.to) continue;
      const value = Number(entry?.studyTime) || 0;
      seconds += Math.min(Math.max(0, value), CAP_SECONDS);
    }
    return { userId: row.userId, seconds };
  });

  const mine = totals.find((item) => item.userId === userId)?.seconds ?? 0;
  const active = totals.filter((item) => item.seconds > 0);
  const members = active.length;
  const ahead = active.filter((item) => item.seconds > mine).length;

  return {
    members,
    rank: mine > 0 ? ahead + 1 : null,
    percentile: mine > 0 && members > 0 ? Math.round(((members - ahead) / members) * 100) : null,
    mySeconds: mine,
    classSeconds: totals.reduce((sum, item) => sum + item.seconds, 0),
  };
};

/**
 * 聊天头像：聊天记录里显示的是名字首字 / 头像。
 * 头像直接用主站那条「公开 + 长缓存」的 /api/avatars/:id/:hash，不另存一份。
 */
export const getProfiles = async (ids: number[]) => {
  const unique = Array.from(new Set(ids.filter((id) => Number.isInteger(id) && id > 0))).slice(0, 50);
  if (unique.length === 0) return {} as Record<string, { username: string; avatar_url: string | null }>;

  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true, nickname: true, avatar: true },
  });

  const result: Record<string, { username: string; avatar_url: string | null }> = {};
  users.forEach((user) => {
    result[String(user.id)] = {
      // 2026-11-27：聊天里显示昵称，没设昵称才用真名
      username: user.nickname?.trim() || user.name,
      avatar_url: user.avatar ? `/api/avatars/${user.id}/${avatarVersion(user.avatar)}` : null,
    };
  });
  return result;
};

// ===== 歌单名字（2026-11-27 新增）=====
// 上游是 Cloudflare Worker 里的 /playlist-name，前端拿它显示「我的歌单：某某」。
// 融合后由本站后端代理，理由：① 歌单名字接口不需要鉴权，但放在自己域名下更好管；
// ② 顺便加一层内存缓存，一天内同一个歌单只打一次网易云 / QQ 音乐。

const PLAYLIST_ID_PATTERN = /^\d{1,20}$/;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const PLAYLIST_NAME_SOURCES: Record<
  string,
  (id: string) => { url: string; referer: string; pick: (data: unknown) => unknown }
> = {
  netease: (id) => ({
    url: `https://music.163.com/api/playlist/detail?id=${id}&n=0&s=0`,
    referer: 'https://music.163.com/',
    pick: (data) => (data as { result?: { name?: string } })?.result?.name,
  }),
  tencent: (id) => ({
    url: `https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0&disstid=${id}&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0`,
    referer: 'https://y.qq.com/',
    pick: (data) => (data as { cdlist?: { dissname?: string }[] })?.cdlist?.[0]?.dissname,
  }),
};

const playlistNameCache = new Map<string, { name: string; at: number }>();
const PLAYLIST_NAME_TTL_MS = 24 * 60 * 60 * 1000;

export const fetchPlaylistName = async (
  platform: string,
  id: string,
): Promise<{ name: string; reason: string }> => {
  const build = PLAYLIST_NAME_SOURCES[platform];
  if (!build) return { name: '', reason: 'unknown_platform' };
  if (!PLAYLIST_ID_PATTERN.test(id)) return { name: '', reason: 'bad_id' };

  const cacheKey = `${platform}:${id}`;
  const cached = playlistNameCache.get(cacheKey);
  if (cached && Date.now() - cached.at < PLAYLIST_NAME_TTL_MS) {
    return { name: cached.name, reason: '' };
  }

  const { url, referer, pick } = build(id);
  let reason = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Referer: referer, 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        reason = `http_${response.status}`;
        continue;
      }
      const data = (await response.json()) as unknown;
      const name = pick(data);
      if (typeof name === 'string' && name.trim()) {
        const clean = name.trim().slice(0, 100);
        playlistNameCache.set(cacheKey, { name: clean, at: Date.now() });
        return { name: clean, reason: '' };
      }
      reason = 'no_name';
    } catch (error) {
      reason = `fetch_error:${String(error).slice(0, 60)}`;
    }
  }
  return { name: '', reason };
};
