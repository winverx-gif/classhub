import { Request, Response } from 'express';
import * as homeworkService from '../services/homeworkService';
import { HOMEWORK_SUBJECTS } from '../services/homeworkService';
import { TEACHER_SUBJECT_LABEL } from '../utils/constants';
import { canManageHomeworkSubject } from '../utils/permissions';
import { asyncHandler, ok } from '../utils/http';
import { currentUserOrThrow } from '../middleware/roleGuard';

/**
 * 作业布置页左侧那一列：**只返回当前这个人有权限布置的科目**。
 *   · 超级管理员 / 课代表（全部科目）→ 9 科
 *   · 语文课代表 → 只有语文
 * 前端拿这份清单渲染左栏，所以课代表看不到、也点不到别人的科目。
 */
export const subjects = asyncHandler(async (req: Request, res: Response) => {
  const capabilities = req.capabilities ?? [];
  const allowed = HOMEWORK_SUBJECTS.filter((code) => canManageHomeworkSubject(capabilities, code));
  return ok(
    res,
    allowed.map((code) => ({ subject: code, label: TEACHER_SUBJECT_LABEL[code] })),
  );
});

/** 查某天的作业（默认今天）—— 老师用来回填，学生也能看（当天全科） */
export const list = asyncHandler(async (req: Request, res: Response) =>
  ok(res, await homeworkService.listHomework(req.query.date as string | undefined)),
);

/** 发布作业（只覆盖自己有权限的科目 + 更新当天的作业公告 + 通知全班） */
export const publish = asyncHandler(async (req: Request, res: Response) =>
  ok(
    res,
    await homeworkService.publishHomework(
      req.body,
      currentUserOrThrow(req).id,
      req.capabilities ?? [],
    ),
    '作业已发布，全班都收到通知了',
  ),
);
