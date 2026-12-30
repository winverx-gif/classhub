import { Request, Response } from 'express';
import * as scoreService from '../services/scoreService';
import * as awardService from '../services/awardService';
import { asyncHandler, ok } from '../utils/http';
import { currentUserOrThrow } from '../middleware/roleGuard';
import { TeacherSubject } from '@prisma/client';

const parseFilters = (req: Request) => {
  const { groupId, userId, subject, keyword, from, to, includeArchived, page, pageSize } = req.query as Record<
    string,
    string
  >;
  return {
    groupId: groupId ? Number(groupId) : undefined,
    userId: userId ? Number(userId) : undefined,
    subject: subject ? (subject as TeacherSubject) : undefined,
    keyword: keyword?.trim() ? keyword.trim() : undefined,
    from: from ? new Date(from) : undefined,
    to: to ? new Date(to) : undefined,
    includeArchived: includeArchived === 'true',
    page: page ? Number(page) : undefined,
    pageSize: pageSize ? Number(pageSize) : undefined,
  };
};

export const list = asyncHandler(async (req: Request, res: Response) => ok(res, await scoreService.listScores(parseFilters(req))));

export const create = asyncHandler(async (req: Request, res: Response) => {
  const operatorId = currentUserOrThrow(req).id;
  const record = await scoreService.createScore({ ...req.body, operatorId });
  return ok(res, record, req.body.value > 0 ? '加分成功' : '减分成功');
});

/** 批量加减分：一次给多位同学记同一条事由 / 同一个分值（2026-09-21 新增） */
export const batchCreate = asyncHandler(async (req: Request, res: Response) => {
  const result = await scoreService.createScoresBatch({
    ...req.body,
    operatorId: currentUserOrThrow(req).id,
  });
  const sign = result.value > 0 ? '+' : '';
  return ok(res, result, `已给 ${result.count} 位同学各 ${sign}${result.value} 分`);
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await scoreService.deleteScore(Number(req.params.id));
  return ok(res, true, '积分记录已撤销');
});

/** 批量撤销加减分记录（2026-09-23 新增） */
export const batchRemove = asyncHandler(async (req: Request, res: Response) => {
  const result = await scoreService.deleteScoresBatch(req.body.ids as number[]);
  return ok(res, result, `已撤销 ${result.count} 条积分记录`);
});

export const leaderboard = asyncHandler(async (req: Request, res: Response) => {
  const limit = req.query.limit ? Number(req.query.limit) : undefined;
  const groupId = req.query.groupId ? Number(req.query.groupId) : undefined;
  return ok(res, await scoreService.getLeaderboard({ limit, groupId }));
});

export const groupLeaderboard = asyncHandler(async (_req: Request, res: Response) =>
  ok(res, await scoreService.getGroupLeaderboard()),
);

/** 2026-12-16 深夜：标兵 / 之星评选（当前实时 + 上一次结算存档） */
export const awards = asyncHandler(async (_req: Request, res: Response) =>
  ok(res, await awardService.getAwardsOverview()),
);

export const userDetail = asyncHandler(async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const requester = currentUserOrThrow(req);
  // 明细可见范围：本人 / 同组同学 / 小组长（同组自动包含）/ 积分管理 / 反馈处理 / 超管，其余 403
  await scoreService.assertCanViewDetail(
    { id: requester.id, capabilities: req.capabilities ?? [] },
    id,
  );
  // 2026-09-24：排行榜「本周」的看明细不再带已归档记录（积分清零后就该看不到旧的了）；
  // 历史存档 → 学生排行 → 看明细 会显式传 includeArchived=true，并带 from/to 限定那一周。
  // 不传时保持老行为（含归档、不限时间）。
  const includeArchived = req.query.includeArchived !== 'false';
  const { from, to } = req.query as Record<string, string>;
  return ok(
    res,
    await scoreService.getUserDetail(id, includeArchived, {
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
    }),
  );
});

export const archives = asyncHandler(async (req: Request, res: Response) => {
  const limit = req.query.limit ? Number(req.query.limit) : 20;
  return ok(res, await scoreService.listArchives(limit));
});

export const archiveDetail = asyncHandler(async (req: Request, res: Response) =>
  ok(res, await scoreService.getArchiveById(Number(req.params.id))),
);

/** 批量删除历史存档（2026-11-25 新增） */
export const archiveBatchRemove = asyncHandler(async (req: Request, res: Response) => {
  const result = await scoreService.deleteArchives(req.body.ids as number[]);
  return ok(res, result, `已删除 ${result.count} 份历史存档`);
});

/** 结算设置：自动结算开关 / 本周是否已取消（所有人可读，界面要显示说明） */
export const settlementSettings = asyncHandler(async (_req: Request, res: Response) =>
  ok(res, await scoreService.getSettlementSettings()),
);

/** 改结算设置（需要「积分管理」权限） */
export const updateSettlementSettings = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as { autoSettle?: boolean; skipThisWeek?: boolean };
  const settings = await scoreService.updateSettlementSettings({
    autoSettle: typeof body.autoSettle === 'boolean' ? body.autoSettle : undefined,
    skipThisWeek: typeof body.skipThisWeek === 'boolean' ? body.skipThisWeek : undefined,
  });
  const message = settings.autoSettle
    ? settings.thisWeekSkipped
      ? '已打开自动结算，但本周已取消'
      : '已打开自动结算（每周五 23:59:59）'
    : '已关闭自动结算（改为手动结算）';
  return ok(res, settings, message);
});

/** 组级明细（2026-10-18）：本组所有成员的记录合并返回，前端一个表看完 */
export const groupDetail = asyncHandler(async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const requester = currentUserOrThrow(req);
  await scoreService.assertCanViewGroupDetail(
    { id: requester.id, capabilities: req.capabilities ?? [] },
    id,
  );
  const includeArchived = req.query.includeArchived !== 'false';
  const { from, to } = req.query as Record<string, string>;
  return ok(
    res,
    await scoreService.getGroupDetail(id, includeArchived, {
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
    }),
  );
});
