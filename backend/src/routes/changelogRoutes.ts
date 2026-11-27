import { Router } from 'express';
import { z } from 'zod';
import * as changelogController from '../controllers/changelogController';
import { authenticate } from '../middleware/auth';
import { requireCapability } from '../middleware/roleGuard';
import { validate } from '../middleware/validate';

const router = Router();
router.use(authenticate);

const bodySchema = z.object({
  version: z.string().min(1, '请填写版本号 / 日期').max(40),
  title: z.string().min(1, '请填写标题').max(80),
  content: z.string().min(1, '请填写内容').max(8000),
  published: z.boolean().optional(),
});

// 查看：所有登录用户（只返回已发布的）
router.get('/', changelogController.list);

/**
 * 编辑权限复用「普通公告」的能力码（announcement:normal），
 * 不新增能力码 —— 以免动到双端 permissions.ts 和角色预设。
 */
const MANAGE_CAP = requireCapability('announcement:normal');

// 管理视图：连草稿一起看，必须单独一个路由，避免「?all=true 绕过权限」
router.get('/all', MANAGE_CAP, changelogController.listAll);

router.post('/', MANAGE_CAP, validate({ body: bodySchema }), changelogController.create);

router.put('/:id', MANAGE_CAP, validate({ body: bodySchema.partial() }), changelogController.update);

router.delete('/:id', MANAGE_CAP, changelogController.remove);

export default router;
