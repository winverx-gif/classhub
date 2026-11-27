import { Router } from 'express';
import { z } from 'zod';
import * as homeworkController from '../controllers/homeworkController';
import { authenticate } from '../middleware/auth';
import { attachCapabilities } from '../middleware/roleGuard';
import { validate } from '../middleware/validate';

const router = Router();
router.use(authenticate);

/** 发布作业的请求体：一天 + 若干条（科目 + 内容） */
const publishSchema = z.object({
  date: z.string().max(10).optional(),
  title: z.string().max(80).optional(),
  notify: z.boolean().optional(),
  items: z
    .array(
      z.object({
        subject: z.string().min(1).max(20),
        content: z.string().min(1, '作业内容不能为空').max(300),
      }),
    )
    .min(1, '至少要有一条作业'),
});

// 查看作业：所有登录用户（老师用来回填，学生以后也能看）
// 科目清单：只返回「当前这个人有权限布置」的科目（语文课代表只有语文）
router.get('/subjects', attachCapabilities, homeworkController.subjects);
router.get('/', homeworkController.list);

// 发布作业：要有作业布置权限（「全部科目」或某一科）；
// 具体哪几种科目能发，在 service 里按科目逐条校验（语文课代表发数学会被 403）
router.post(
  '/publish',
  attachCapabilities,
  validate({ body: publishSchema }),
  homeworkController.publish,
);

export default router;
