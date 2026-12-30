import { Request, Response } from 'express';
import { z } from 'zod';
import * as studyService from '../services/studyService';
import * as chatService from '../services/chatService';
import * as metingService from '../services/metingService';
import { broadcastRecall, notifyBanned, notifyUnbanned } from '../socket/studyChat';
import { ApiError, asyncHandler, ok } from '../utils/http';
import { currentUserOrThrow } from '../middleware/roleGuard';

/**
 * 自习室接口（2026-11-27 新增）
 * 这一组接口全部要求登录 —— 自习室只用 ClassHub 的账号，不另建一套。
 */

const userIdOf = (req: Request): number => currentUserOrThrow(req).id;

/**
 * 前端取「我的自习数据」。
 * ⚠️ 直接返回快照本身（不要包 { data: ... }）：
 * 上游前端读的是 `result.data.stats`，我们 ok() 已经包了一层 data，
 * 再包一层就变成 `data.data.stats`，同步会永远失败（前端显示「未同步」）。
 */
export const getData = asyncHandler(async (req: Request, res: Response) =>
  ok(res, await studyService.getStudyData(userIdOf(req))),
);

/**
 * 保存「我的自习数据」。
 * 带 expectedRevision 时做冲突检测：对不上就 409 + 远端最新一份（前端会自动合并后重试）。
 */
export const putData = asyncHandler(async (req: Request, res: Response) => {
  const { stats, todos, settings, expectedRevision } = req.body as {
    stats?: unknown;
    todos?: unknown;
    settings?: unknown;
    expectedRevision?: number | null;
  };

  try {
    const saved = await studyService.saveStudyData(userIdOf(req), {
      stats,
      todos,
      settings,
      expectedRevision: typeof expectedRevision === 'number' ? expectedRevision : null,
    });
    return ok(res, saved, '已保存');
  } catch (error) {
    if (error instanceof studyService.StudyConflictError) {
      res.status(409).json({ success: false, message: error.message, data: error.snapshot });
      return;
    }
    throw error;
  }
});

export const getCalendar = asyncHandler(async (req: Request, res: Response) =>
  // 同上：直接返回 { dailyLog, plans }，别再包一层
  ok(res, await studyService.getStudyCalendar(userIdOf(req))),
);

export const putCalendar = asyncHandler(async (req: Request, res: Response) => {
  const { dailyLog, plans } = req.body as { dailyLog?: unknown; plans?: unknown };
  return ok(
    res,
    await studyService.saveStudyCalendar(userIdOf(req), { dailyLog, plans }),
    '已保存',
  );
});

/**
 * 年度总结海报的班级百分位（2026-12-05）
 * GET /api/study/report/rank?from=YYYY-MM-DD&to=YYYY-MM-DD
 * 只返回汇总（人数 / 名次 / 百分位），不返回别人的明细。
 */
const rankQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '开始日期格式应为 YYYY-MM-DD'),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '结束日期格式应为 YYYY-MM-DD'),
});

export const getClassRank = asyncHandler(async (req: Request, res: Response) => {
  const parsed = rankQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    throw ApiError.badRequest(parsed.error.issues[0]?.message ?? '日期参数不对');
  }
  if (parsed.data.from > parsed.data.to) throw ApiError.badRequest('开始日期不能晚于结束日期');
  return ok(res, await studyService.getClassRank(userIdOf(req), parsed.data));
});

/** 聊天头像：?ids=1,2,3（最多 50 个） */
export const getProfiles = asyncHandler(async (req: Request, res: Response) => {
  const raw = String(req.query.ids ?? '');
  const ids = raw
    .split(',')
    .map((item) => Number(item.trim()))
    .filter((id) => Number.isInteger(id) && id > 0);

  const profiles = await studyService.getProfiles(ids);
  return ok(res, { profiles });
});

/** 撤回自己的消息（2 分钟内）/ 管理员删除任何消息（asModerator = true） */
export const recallMessage = asyncHandler(async (req: Request, res: Response) => {
  const user = currentUserOrThrow(req);
  const canModerate = (req.capabilities ?? []).includes('study:moderate');
  const messageId = String(req.params.id);
  const body = (req.body ?? {}) as { reason?: string; asModerator?: boolean };
  const reason = String(body.reason ?? '');

  const recalled = await chatService.recallMessage({
    messageId,
    operatorId: user.id,
    canModerate,
    asModerator: Boolean(body.asModerator),
    reason,
  });

  broadcastRecall({
    id: recalled.id,
    by: recalled.recalledBy,
    reason: recalled.recalledReason,
  });

  return ok(res, recalled, '已撤回');
});

/** 封禁名单 */
export const listBans = asyncHandler(async (req: Request, res: Response) => {
  const includeExpired = String(req.query.all ?? '') === '1';
  return ok(res, await chatService.listBans({ includeExpired }));
});

/** 封号（只封自习室；permanent=true 或 minutes=N） */
export const createBan = asyncHandler(async (req: Request, res: Response) => {
  const user = currentUserOrThrow(req);
  const { userId, minutes, permanent, reason } = req.body as {
    userId?: number;
    minutes?: number;
    permanent?: boolean;
    reason?: string;
  };

  const targetId = Number(userId);
  if (!Number.isInteger(targetId) || targetId <= 0) throw ApiError.badRequest('请选择要封号的同学');
  if (targetId === user.id) throw ApiError.badRequest('不能封自己');

  const ban = await chatService.banUser({
    userId: targetId,
    operatorId: user.id,
    minutes: minutes ?? null,
    permanent: Boolean(permanent),
    reason,
  });

  notifyBanned(targetId, {
    until: ban.until ? ban.until.toISOString() : null,
    permanent: ban.permanent,
    reason: ban.reason,
  });

  return ok(res, ban, ban.permanent ? '已永久封禁（仅自习室）' : '已封禁（仅自习室）');
});

/** 解封 */
export const deleteBan = asyncHandler(async (req: Request, res: Response) => {
  const banId = Number(req.params.id);
  if (!Number.isInteger(banId) || banId <= 0) throw ApiError.badRequest('参数不对');

  const revoked = await chatService.revokeBan(banId);
  notifyUnbanned(revoked.userId);
  return ok(res, revoked, '已解封');
});

/**
 * 歌单名字（公开接口，不需要登录）：前端拿它显示「我的歌单：某某」。
 * 和上游 worker 的 /playlist-name 行为一致：只认 netease / tencent，id 必须是数字。
 */
export const getPlaylistName = asyncHandler(async (req: Request, res: Response) => {
  const platform = String(req.query.platform ?? '').trim();
  const id = String(req.query.id ?? '').trim();
  const result = await studyService.fetchPlaylistName(platform, id);
  res.setHeader('Cache-Control', result.name ? 'public, max-age=86400' : 'no-store');
  return ok(res, result);
});

/** 进自习室前先问一下：我能不能管聊天、我有没有被封 */export const getMyState = asyncHandler(async (req: Request, res: Response) => {
  const user = currentUserOrThrow(req);
  const ban = await chatService.getActiveBan(user.id);
  const canModerate = (req.capabilities ?? []).includes('study:moderate');

  return ok(res, {
    canModerate,
    ban: ban
      ? {
          id: ban.id,
          reason: ban.reason,
          permanent: ban.permanent,
          until: ban.until ? ban.until.toISOString() : null,
        }
      : null,
  });
});
/**
 * 自建音乐接口（2026-11-28，公开）：前端把「音乐接口」指向这里，
 * 不再依赖第三方公共实例（那些对 QQ 音乐一律返回空）。
 *
 *   ?type=playlist → JSON 数组
 *   ?type=url      → 302 到音频（http 自动升 https）
 *   ?type=pic      → 302 到封面
 *   ?type=lrc      → 纯文本歌词
 */
export const getMeting = asyncHandler(async (req: Request, res: Response) => {
  const server = String(req.query.server ?? '').trim().toLowerCase();
  const type = String(req.query.type ?? '').trim().toLowerCase();
  const id = String(req.query.id ?? '').trim();
  const br = Math.max(64, Math.min(9999, Number(req.query.br) || 320));

  if (!metingService.isValidServer(server)) throw ApiError.badRequest('不支持的平台');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw ApiError.badRequest('歌曲 / 歌单 ID 格式不对');

  try {
    /**
     * 网易云音频地址（2026-11-28 定稿：**实时解析 + 302 跳转**）
     *
     * 为什么不是代理转发：音频走家宽上行太费（一首 4~8MB），同学一多会拖慢整个站。
     * 为什么不是直接用公共实例的直链：那是带 vkey 的，20 分钟就过期，
     * 歌单缓存久了再点就失效，浏览器还可能把时长算错（表现为「一打开就在结尾播几秒」）。
     *
     * 所以：每次播放 → 后端实时向公共实例要一次新鲜地址 → 302 给浏览器 → 浏览器直连 CDN。
     * 好处：不占家宽、地址不过期、CDN 原生支持 Range（能拖进度条）。
     * 响应不缓存（no-store），避免浏览器拿着上一个过期地址。
     */
    if (type === 'proxy') {
      // 2026-12-16：同步上游 2b6b0386 的兜底。公共实例时好时坏，
      // 主源失败 / 超时 / 返回非音频地址时，自动换备用源（默认 qijieya → injahow）。
      // 2026-12-17：补两个坑。
      //   1) 查不到音源时公共实例会返回 200 + 空 HTML（不是 302），旧代码把它当成功、
      //      302 到接口本身，浏览器拿到 HTML 就报「音频加载失败」。现在只看真实音频响应。
      //   2) 两个公共实例都不行时，最后再走自建 @meting/core；前端不再自己决定用哪个源。
      const proxyBases = [...new Set([
        process.env.STUDY_NETEASE_PROXY_BASE || 'https://api.qijieya.cn/meting/',
        process.env.STUDY_NETEASE_PROXY_FALLBACK_BASE || 'https://api.injahow.cn/meting/',
      ].filter(Boolean))];
      // 注意：音频不要因为「歌单来自备用」就反过来先试备用。
      // qijieya 对 VIP 会给完整版，injahow/自建在没登录态时只给约 30 秒试听（实测《又三郎》720KB）。
      // 所以始终先试主源，宁可多等几秒，也不要先拿到试听就停。
      const proxyOrder = proxyBases;
      const params = `?server=${encodeURIComponent(server)}&type=url&id=${encodeURIComponent(id)}&br=${br}`;

      let finalUrl = '';
      let lastError = '';
      let sawNoAudio = false;
      let sawSourceError = false;
      for (const upstreamBase of proxyOrder) {
        try {
          const upstream = await fetch(`${upstreamBase}${params}`, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            redirect: 'follow',
            signal: AbortSignal.timeout(6000),
          });

          // 立刻释放上游连接，只留一个地址
          try {
            await upstream.body?.cancel();
          } catch {
            /* 忽略 */
          }

          if (!upstream.ok) {
            sawSourceError = true;
            lastError = `${upstreamBase} 返回 ${upstream.status}`;
            continue;
          }

          // 正常是 302 到 CDN，fetch 跟随后拿到音频响应；200 + text/html 是「没音源」
          const contentType = String(upstream.headers.get('content-type') ?? '').toLowerCase();
          if (!contentType.startsWith('audio/') && !contentType.includes('application/octet-stream')) {
            sawNoAudio = true;
            lastError = `${upstreamBase} 没返回音频（${upstream.status} ${contentType || '无 Content-Type'}）`;
            continue;
          }

          const candidate = upstream.url;
          if (!candidate || !/^https?:\/\//.test(candidate)) {
            sawNoAudio = true;
            lastError = `${upstreamBase} 没返回音频地址`;
            continue;
          }

          finalUrl = candidate;
          break;
        } catch (error) {
          sawSourceError = true;
          lastError = `${upstreamBase} ${error instanceof Error ? error.message : '请求失败'}`;
        }
      }

      // 公共实例全部失败 / 没音源时，最后用自建接口兜底（VIP 能拿到时也能播）
      if (!finalUrl) {
        try {
          const selfUrl = await metingService.getSongUrl(server, id, br);
          if (selfUrl) finalUrl = selfUrl;
          else {
            sawNoAudio = true;
            lastError = `${lastError ? `${lastError}；` : ''}自建接口没给出音频`;
          }
        } catch (error) {
          sawSourceError = true;
          lastError = `${lastError ? `${lastError}；` : ''}自建接口 ${error instanceof Error ? error.message : '请求失败'}`;
        }
      }

      if (!finalUrl) {
        console.warn('[study] 网易云音频不可用:', lastError);
        if (sawNoAudio && !sawSourceError) {
          res.status(404).json({ success: false, message: '这首歌暂时没有可用音频（可能受版权或会员限制）' });
        } else {
          res.status(502).json({ success: false, message: `音频源全部不可用：${lastError || '未知错误'}` });
        }
        return;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.redirect(302, finalUrl);
      return;
    }
    if (type === 'url') {
      const url = await metingService.getSongUrl(server, id, br);
      if (!url) {
        // VIP / 没版权：返回 404，前端播放器会自己跳过，不会一直转圈
        res.status(404).json({ success: false, message: '这首歌暂时取不到音频' });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=600');
      res.redirect(302, url);
      return;
    }

    if (type === 'pic') {
      const url = await metingService.getPicUrl(server, id);
      if (!url) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.redirect(302, url);
      return;
    }

    if (type === 'lrc') {
      const text = await metingService.getLyric(server, id);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      // 2026-11-28：**不要缓存歌词**。之前设了 max-age=3600，
      // 结果浏览器还抱着「旧版本返回 JSON」的那份，改完代码也看不到修正（显示成 \n 字面量）。
      res.setHeader('Cache-Control', 'no-store');
      res.send(text);
      return;
    }

    if (type === 'playlist') {
      const data = await metingService.getPlaylist(server, id, br);
      // 浏览器不要缓存歌单 JSON：里面的 lrc/pic 地址带版本号，
      // 后端换了格式就得让前端重新拿一份（服务端另有 10 分钟内存缓存）
      res.setHeader('Cache-Control', 'no-store');
      res.json(data);
      return;
    }

    throw ApiError.badRequest('不支持的 type');
  } catch (error) {
    if (error instanceof ApiError) throw error;
    res.status(502).json({
      success: false,
      message: `音乐接口出错：${error instanceof Error ? error.message : '未知错误'}`,
    });
  }
});