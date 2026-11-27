import { Request, Response } from 'express';
import * as studyService from '../services/studyService';
import * as chatService from '../services/chatService';
import { broadcastRecall, notifyBanned, notifyUnbanned } from '../socket/studyChat';
import { ApiError, asyncHandler, ok } from '../utils/http';
import { currentUserOrThrow } from '../middleware/roleGuard';

/**
 * 自习室接口（2026-11-27 新增）
 * 这一组接口全部要求登录 —— 自习室只用 ClassHub 的账号，不另建一套。
 */

const userIdOf = (req: Request): number => currentUserOrThrow(req).id;

/** 前端取「我的自习数据」 */
export const getData = asyncHandler(async (req: Request, res: Response) =>
  ok(res, { data: await studyService.getStudyData(userIdOf(req)) }),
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
    return ok(res, { data: saved }, '已保存');
  } catch (error) {
    if (error instanceof studyService.StudyConflictError) {
      res.status(409).json({ success: false, message: error.message, data: error.snapshot });
      return;
    }
    throw error;
  }
});

export const getCalendar = asyncHandler(async (req: Request, res: Response) =>
  ok(res, { data: await studyService.getStudyCalendar(userIdOf(req)) }),
);

export const putCalendar = asyncHandler(async (req: Request, res: Response) => {
  const { dailyLog, plans } = req.body as { dailyLog?: unknown; plans?: unknown };
  return ok(
    res,
    { data: await studyService.saveStudyCalendar(userIdOf(req), { dailyLog, plans }) },
    '已保存',
  );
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

/** 撤回自己的消息（2 分钟内）/ 管理员删除任何消息 */
export const recallMessage = asyncHandler(async (req: Request, res: Response) => {
  const user = currentUserOrThrow(req);
  const canModerate = (req.capabilities ?? []).includes('study:moderate');
  const messageId = String(req.params.id);
  const reason = String((req.body as { reason?: string }).reason ?? '');

  const recalled = await chatService.recallMessage({
    messageId,
    operatorId: user.id,
    canModerate,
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
