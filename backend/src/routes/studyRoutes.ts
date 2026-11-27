import { Router } from 'express';
import { z } from 'zod';
import * as studyController from '../controllers/studyController';
import { authenticate } from '../middleware/auth';
import { attachCapabilities, requireCapability } from '../middleware/roleGuard';
import { validate } from '../middleware/validate';

/**
 * 自习室路由（2026-11-27 新增）
 *
 *   /api/study/data            我的学习数据（番茄钟统计 / 待办 / 设置）
 *   /api/study/calendar        我的学习日历
 *   /api/study/profiles        聊天里的头像（一次性批量取）
 *   /api/study/me              我能不能管聊天、有没有被封
 *   /api/study/messages/:id/recall   撤回 / 删除一条消息
 *   /api/study/bans            封禁名单 / 封号 / 解封（需要「自习室管理」权限）
 *
 * 聊天本身走 WebSocket：/api/study/ws（见 socket/studyChat.ts）
 */
const router = Router();

// 歌单名字：公开接口（不需要登录，只返回一个歌单标题）。
// 放在 authenticate 之前 —— 上游就允许匿名查，这里保持同样行为。
router.get('/playlist-name', studyController.getPlaylistName);

router.use(authenticate);

const dataSchema = z.object({
  stats: z.unknown().optional(),
  todos: z.unknown().optional(),
  settings: z.unknown().optional(),
  expectedRevision: z.number().int().min(0).nullable().optional(),
});

const calendarSchema = z.object({
  dailyLog: z.unknown().optional(),
  plans: z.unknown().optional(),
});

const banSchema = z.object({
  userId: z.number().int().positive(),
  minutes: z.number().int().positive().max(60 * 24 * 365).optional(),
  permanent: z.boolean().optional(),
  reason: z.string().max(100).optional(),
});

router.get('/data', studyController.getData);
router.put('/data', validate({ body: dataSchema }), studyController.putData);

router.get('/calendar', studyController.getCalendar);
router.put('/calendar', validate({ body: calendarSchema }), studyController.putCalendar);

router.get('/profiles', studyController.getProfiles);

// 撤回要自己判断「是不是本人 / 超没超 2 分钟」，所以这里只装权限、不拦人
router.post('/messages/:id/recall', attachCapabilities, studyController.recallMessage);

router.get('/me', attachCapabilities, studyController.getMyState);

// —— 管理（封号 / 解封 / 看名单）：需要「自习室管理」权限，默认只有超管 ——
const MODERATE_CAP = requireCapability('study:moderate');
router.get('/bans', MODERATE_CAP, studyController.listBans);
router.post('/bans', MODERATE_CAP, validate({ body: banSchema }), studyController.createBan);
router.delete('/bans/:id', MODERATE_CAP, studyController.deleteBan);

export default router;
