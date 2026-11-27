import { Router } from 'express';
import { getOnlineCount } from '../socket';
import authRoutes from './authRoutes';
import groupRoutes from './groupRoutes';
import scoreRoutes from './scoreRoutes';
import scoreReasonRoutes from './scoreReasonRoutes';
import { avatarVersion } from '../utils/avatar';
import prisma from '../utils/prisma';
import announcementRoutes from './announcementRoutes';
import dutyRoutes from './dutyRoutes';
import notificationRoutes from './notificationRoutes';
import userRoutes from './userRoutes';
import feedbackRoutes from './feedbackRoutes';
import homeworkRoutes from './homeworkRoutes';
import changelogRoutes from './changelogRoutes';
import studyRoutes from './studyRoutes';
import { runWeeklyReset } from '../cron/weeklyReset';
import * as userController from '../controllers/userController';
import * as onlineController from '../controllers/onlineController';
import { authenticate } from '../middleware/auth';
import { currentUserOrThrow, requireAnyCapability, requireCapability } from '../middleware/roleGuard';
import { passwordChangeGate } from '../middleware/passwordGate';
import { HOMEWORK_SUBJECT_CODES } from '../utils/permissions';
import * as uploadController from '../controllers/uploadController';
import { asyncHandler, ok } from '../utils/http';

const router = Router();

/** 进程启动时间（/api/health 会返回，方便确认「服务到底重启了没有」） */
const SERVER_STARTED_AT = new Date().toISOString();

// 健康检查：顺便报一下当前在线人数（公开接口，只有人数、没有名单）。
// 用途：更新网站前，用 update-site.ps1 看一眼「现在有没有人在用」
router.get('/health', (_req, res) =>
  ok(res, {
    status: 'up',
    time: new Date().toISOString(),
    /** 后端进程启动时间：和前端版本一起看，就知道网站到底更新到哪一版了 */
    startedAt: SERVER_STARTED_AT,
    online: getOnlineCount(),
  }),
);

// 头像（公开 + 长期缓存）：URL 里带内容指纹，浏览器和 Cloudflare 都能缓存一年，
// 换头像后指纹变化、URL 也会变。放在 passwordChangeGate 之前，免得没改密码的同学头像裂图。
router.get(
  '/avatars/:id/:hash',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const hash = String(req.params.hash);
    const user = await prisma.user.findUnique({ where: { id }, select: { avatar: true } });
    const avatar = user?.avatar;
    if (!avatar || avatarVersion(avatar) !== hash) {
      res.status(404).end();
      return;
    }
    const base64 = avatar.slice(avatar.indexOf(',') + 1);
    const buffer = Buffer.from(base64, 'base64');
    // 2026-09-30 深夜：以前这里写死 image/jpeg —— 现在头像可能是**原样存的 GIF**（为了保住动画），
    // 被当成 JPEG 返回，浏览器就可能不动了。改成按 data URL 里的真实类型给（小组头像那条早就这么做了）。
    const mime = /^data:(image\/[a-z+]+);/i.exec(avatar)?.[1] ?? 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Length', String(buffer.length));
    res.end(buffer);
  }),
);

// 小组头像（公开 + 长期缓存，2026-09-23 新增）：和用户头像一个套路，URL 里带内容指纹。
// 之前小组列表接口直接把 base64 头像塞进 JSON，一份上百 KB，几乎每个页面都要拉一次，手机上很卡。
router.get(
  '/groups/:id/avatar/:hash',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const hash = String(req.params.hash);
    const group = await prisma.group.findUnique({ where: { id }, select: { avatar: true } });
    const avatar = group?.avatar;
    if (!avatar || avatarVersion(avatar) !== hash) {
      res.status(404).end();
      return;
    }
    const base64 = avatar.slice(avatar.indexOf(',') + 1);
    const buffer = Buffer.from(base64, 'base64');
    const mime = /^data:(image\/[a-z+]+);/i.exec(avatar)?.[1] ?? 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Length', String(buffer.length));
    res.end(buffer);
  }),
);

// 还在用初始密码（123456 / teacher123）时，除了登录/改密码/通知等少数接口，其余一律 403；
// 前端会据此弹出「必须改密码」的窗口，改完立即恢复正常。
router.use(passwordChangeGate);

router.use('/auth', authRoutes);
router.use('/groups', groupRoutes);
router.use('/scores', scoreRoutes);
// 加减分「常用事由」：查看人人可用，增删改需要「积分管理」权限（在路由里控制）
router.use('/score-reasons', scoreReasonRoutes);
router.use('/announcements', announcementRoutes);
// 网站更新日志（2026-11-25 新增）
router.use('/changelog', changelogRoutes);
// 自习室（2026-11-27 新增）：学习数据 / 日历 / 聊天撤回 / 封号
router.use('/study', studyRoutes);
router.use('/homework', homeworkRoutes);
router.use('/duties', dutyRoutes);
router.use('/notifications', notificationRoutes);
router.use('/users', userRoutes);
router.use('/feedback', feedbackRoutes);

// 在线人数 / 在线名单（所有人可看）
router.get('/online', authenticate, onlineController.list);

/**
 * 上传图片（公告 / 作业的 Markdown 编辑器插图用，2026-09-23 新增）
 *
 * 谁能传：能发公告（普通 / 重要 / 值日）或能布置作业的人。
 * 文件落在 backend\uploads\<年-月>\，由 app.ts 里的静态目录对外提供。
 */
const IMAGE_UPLOAD_CAPABILITIES = [
  'announcement:normal',
  'announcement:important',
  'announcement:duty',
  'homework:manage',
  ...HOMEWORK_SUBJECT_CODES.map((code) => `homework:manage:${code}`),
];

router.post(
  '/uploads/image',
  authenticate,
  requireAnyCapability(IMAGE_UPLOAD_CAPABILITIES),
  uploadController.uploadImage,
);

// 手动结算本周积分（需要「积分管理」权限）
router.post(
  '/admin/weekly-reset',
  authenticate,
  requireCapability('score:manage'),
  asyncHandler(async (req, res) => ok(res, await runWeeklyReset(currentUserOrThrow(req).id), '积分已归零并存档')),
);

export default router;
