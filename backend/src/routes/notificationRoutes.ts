import { Router } from 'express';
import * as notificationController from '../controllers/notificationController';
import { authenticate } from '../middleware/auth';
import { requireCapability } from '../middleware/roleGuard';

const router = Router();
router.use(authenticate);

router.get('/', notificationController.list);
router.put('/:id/read', notificationController.markRead);
router.put('/read-all', notificationController.markAllRead);

// 清空通知：
//   clear-mine → 谁都能清自己的（铃铛面板里的「清空我的通知」）
//   clear-all  → 需要「清空全部通知」权限（超级管理员默认有），清的是全班所有人的
router.post('/clear-mine', notificationController.clearMine);
router.post('/clear-all', requireCapability('notification:clear'), notificationController.clearAll);

export default router;
