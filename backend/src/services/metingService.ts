/**
 * 自建音乐接口（2026-11-28）
 *
 * 为什么不用公共 meting 实例：实测 `api.qijieya.cn` / `api.injahow.cn` 对 QQ 音乐
 * 的 `type=url` 一律返回空 HTML，网易云正常。自己跑 @meting/core 之后，
 * QQ 每首歌都能拿到真实地址（`aqqmusic.tc.qq.com/...mp3`，4MB+，https 也能播）。
 *
 * ⚠️ 一个坑：后端是 CommonJS（tsconfig module=commonjs），而 @meting/core 是 **纯 ESM**（package "type":"module"）。
 * 直接 `import` 会被 tsc 编译成 `require()`，运行时报 "require is not defined in ES module scope"。
 * 所以这里用 `new Function('return import(...)')` 保留原生动态 import，运行时按 ESM 加载。
 *
 * 返回给前端的形态跟公共实例保持一致（前端一行都不用改）：
 *   ?type=playlist → 直接 JSON 数组
 *   ?type=url      → 302 到音频地址（http 自动改 https，否则 https 页面会被浏览器拦）
 *   ?type=pic      → 302 到封面
 *   ?type=lrc      → 原始歌词文本
 */

/** 支持的平台（@meting/core 的能力范围） */
export const METING_SERVERS = ['netease', 'tencent', 'kugou', 'kuwo', 'baidu'] as const;
export type MetingServer = (typeof METING_SERVERS)[number];

type MetingLike = {
  format(enable: boolean): MetingLike;
  playlist(id: string | number): Promise<string>;
  url(id: string | number, br?: number): Promise<string>;
  pic(id: string | number, size?: number): Promise<string>;
  lyric(id: string | number): Promise<string>;
};

const isServer = (value: string): value is MetingServer =>
  (METING_SERVERS as readonly string[]).includes(value);

/** 保留原生动态 import（不被 tsc 编译成 require） */
const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<{ default: new (server: string) => MetingLike }>;

let ctorPromise: Promise<new (server: string) => MetingLike> | null = null;

const getCtor = (): Promise<new (server: string) => MetingLike> => {
  if (!ctorPromise) {
    ctorPromise = dynamicImport('@meting/core')
      .then((mod) => mod.default)
      .catch((error) => {
        ctorPromise = null;
        throw error;
      });
  }
  return ctorPromise;
};

/** 每个平台复用一个实例（构造时会加载加密逻辑，别每次都 new） */
const instances = new Map<MetingServer, MetingLike>();
const instanceLocks = new Map<MetingServer, Promise<MetingLike>>();

const getInstance = async (server: MetingServer): Promise<MetingLike> => {
  const cached = instances.get(server);
  if (cached) return cached;

  const existing = instanceLocks.get(server);
  if (existing) return existing;

  const task = (async () => {
    const Ctor = await getCtor();
    const created = new Ctor(server);
    created.format(true);
    instances.set(server, created);
    return created;
  })().finally(() => {
    instanceLocks.delete(server);
  });

  instanceLocks.set(server, task);
  return task;
};

/** 带超时的调用，避免某个平台卡住拖垮接口 */
const withTimeout = async <T>(promise: Promise<T>, ms = 8000): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/** @meting/core 返回的是 JSON 字符串，解析失败就返回 null */
const parseJson = (raw: unknown): unknown => {
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/** 把 http 改成 https：页面是 https，音频用 http 会被浏览器当混合内容拦掉 */
const forceHttps = (url: string): string => url.replace(/^http:\/\//i, 'https://');

// ===== 缓存：歌单 10 分钟、封面 / 歌词 1 小时 =====
const cache = new Map<string, { value: unknown; at: number }>();
const CACHE_TTL: Record<string, number> = {
  playlist: 10 * 60 * 1000,
  pic: 60 * 60 * 1000,
  lrc: 60 * 60 * 1000,
};

const readCache = (key: string, type: string): unknown => {
  const hit = cache.get(key);
  if (!hit) return undefined;
  const ttl = CACHE_TTL[type] ?? 10 * 60 * 1000;
  if (Date.now() - hit.at > ttl) {
    cache.delete(key);
    return undefined;
  }
  return hit.value;
};

const writeCache = (key: string, value: unknown): void => {
  if (cache.size > 300) cache.clear();
  cache.set(key, { value, at: Date.now() });
};

export const isValidServer = isServer;

/** 歌单列表（已 format 成 {name, artist, url, pic, lrc}） */
export const getPlaylist = async (server: MetingServer, id: string, br: number) => {
  const key = `playlist:${server}:${id}:${br}`;
  const cached = readCache(key, 'playlist');
  if (cached !== undefined) return cached;

  const meting = await getInstance(server);
  const raw = await withTimeout(meting.playlist(id), 12000);
  const data = parseJson(raw);
  if (!Array.isArray(data)) throw new Error('歌单解析失败');

  // 把里面的 url / pic / lrc 换成我们自己的接口地址，前端拿到的仍是可直接用的地址
  // ⚠️ @meting/core 的歌单条目里**没有 `pic` 字段**（只有 `pic_id`），
  //    所以封面必须用 pic_id 拼，否则前端全是默认封面（2026-11-28 修）
  const normalized = data.map((song: Record<string, unknown>) => {
    const picId = String(song.pic_id ?? '').trim();
    const rawPic = String(song.pic ?? '').trim();
    const lyricId = String(song.lyric_id ?? '').trim();
    const songId = String(song.url_id ?? song.id ?? '').trim();

    return {
      ...song,
      url: `/api/study/meting?server=${server}&type=url&id=${encodeURIComponent(songId)}&br=${br}`,
      pic:
        picId || rawPic
          ? `/api/study/meting?server=${server}&type=pic&id=${encodeURIComponent(picId || rawPic)}&v=2`
          : '',
      lrc: lyricId
        ? `/api/study/meting?server=${server}&type=lrc&id=${encodeURIComponent(lyricId)}&v=2`
        : '',
    };
  });

  writeCache(key, normalized);
  return normalized;
};

/** 单曲真实地址（拿不到就返回空字符串，比如 VIP / 没版权） */
export const getSongUrl = async (server: MetingServer, id: string, br: number): Promise<string> => {
  const meting = await getInstance(server);
  const raw = await withTimeout(meting.url(id, br), 8000);
  const data = parseJson(raw) as { url?: string } | null;
  const url = typeof data?.url === 'string' ? data.url.trim() : '';
  return url ? forceHttps(url) : '';
};

export const getPicUrl = async (server: MetingServer, id: string): Promise<string> => {
  const key = `pic:${server}:${id}`;
  const cached = readCache(key, 'pic');
  if (typeof cached === 'string') return cached;

  const meting = await getInstance(server);
  const raw = await withTimeout(meting.pic(id, 300), 8000);
  const data = parseJson(raw) as { url?: string } | null;
  const url = typeof data?.url === 'string' ? forceHttps(data.url.trim()) : '';
  if (url) writeCache(key, url);
  return url;
};

/**
 * 歌词（2026-11-28 修）
 *
 * ⚠️ @meting/core 的 `lyric()` 返回的是 **JSON 字符串**（`{"lyric":"...","tlyric":""}`），
 * 但前端 APlayer 是 `lrcType: 3`（把 lrc 当 URL 去 XHR 拉文本）——
 * 拿到 JSON 解析不出时间轴，歌词就整块不显示。
 * 这里统一拆出 `lyric` 字段，翻译（tlyric）如果和原文不同就按行合并到后面。
 */
export const getLyric = async (server: MetingServer, id: string): Promise<string> => {
  const key = `lrc:${server}:${id}`;
  const cached = readCache(key, 'lrc');
  if (typeof cached === 'string') return cached;

  const meting = await getInstance(server);
  const raw = await withTimeout(meting.lyric(id), 8000);
  const text = typeof raw === 'string' ? raw : '';
  if (!text) return '';

  let plain = text;
  const parsed = parseJson(text) as { lyric?: string; tlyric?: string } | null;
  if (parsed && typeof parsed.lyric === 'string') {
    plain = parsed.lyric;
    const tlyric = typeof parsed.tlyric === 'string' ? parsed.tlyric.trim() : '';
    if (tlyric && tlyric !== plain) {
      // 翻译歌词单独一段会打乱时间轴，直接并到原文后面（同一时间戳出现两行）
      plain = `${plain}\n${tlyric}`;
    }
  }

  plain = plain.replace(/\r\n/g, '\n').trim();
  if (plain) writeCache(key, plain);
  return plain;
};
