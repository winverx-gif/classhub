import { Router } from 'express';
import { z } from 'zod';
import * as announcementController from '../controllers/announcementController';
import { authenticate } from '../middleware/auth';
import { requireAnyCapability } from '../middleware/roleGuard';
import { validate } from '../middleware/validate';

const router = Router();
router.use(authenticate);

const bodySchema = z.object({
  title: z.string().min(1, '请填写标题').max(80),
  content: z.string().min(1, '请填写内容').max(4000),
  type: z.enum(['normal', 'important', 'duty', 'homework']).optional(),
  notify: z.boolean().optional(),
  // 2026-12-25：置顶（只改置顶时也可以单独传）
  pinned: z.boolean().optional(),
});

// 查看：所有登录用户
router.get('/', announcementController.list);
router.get('/:id', announcementController.detail);

/**
 * 公告权限拆成了四项（普通 / 重要 / 值日 / 作业布置），可以单独勾选。
 * 路由这里只要「拥有其中任意一项」，具体是哪种类型在控制器里再按类型校验一次
 * （否则只有「普通公告」权限的人也能发重要公告）。
 */
const ANNOUNCEMENT_CAPS = [
  'announcement:normal',
  'announcement:important',
  'announcement:duty',
  'homework:manage',
];

router.post(
  '/',
  requireAnyCapability(ANNOUNCEMENT_CAPS),
  validate({ body: bodySchema }),
  announcementController.create,
);

router.put(
  '/:id',
  requireAnyCapability(ANNOUNCEMENT_CAPS),
  validate({ body: bodySchema.partial() }),
  announcementController.update,
);

router.delete('/:id', requireAnyCapability(ANNOUNCEMENT_CAPS), announcementController.remove);

// 批量删除：一次最多 100 条（2026-11-25 新增）
router.post(
  '/batch-delete',
  requireAnyCapability(ANNOUNCEMENT_CAPS),
  validate({
    body: z.object({
      ids: z
        .array(z.number().int().positive())
        .min(1, '先勾选要删除的公告')
        .max(100, '一次最多删除 100 条'),
    }),
  }),
  announcementController.bulkRemove,
);

export default router;
