import { TeacherSubject } from '@prisma/client';
import { avatarUrlOf, groupAvatarUrlOf } from '../utils/avatar';
import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
import { emitToGroup, emitToUser } from '../socket';
import { getWeekStart, getSemesterWeekNumber, normalizeScoreAspect, TEACHER_SUBJECT_LABEL } from '../utils/constants';
import { createNotification } from './notificationService';
import { applyRanks, compareStudentId, groupRankKey, sortGroups } from '../utils/ranking';
import {
  getAutoSettle,
  getSemesterStart,
  getSkipWeeks,
  setAutoSettle,
  setSkipWeeks,
} from './settingService';
import { ensureScoreAspectMigration } from './scoreReasonService';
import { LeaderboardRow, GroupLeaderboardRow, ScoreAspect } from '../types';

export interface ScoreFilters {
  groupId?: number;
  userId?: number;
  subject?: TeacherSubject;
  /** 搜人：姓名 / 昵称 / 学号（2026-09-23 新增） */
  keyword?: string;
  from?: Date;
  to?: Date;
  includeArchived?: boolean;
  page?: number;
  pageSize?: number;
}

/**
 * 积分明细的可见范围（2026-09-20 收紧）：
 *   · 本人 —— 能看
 *   · 同一个小组的同学 / 小组长 —— 能看组员的明细
 *   · 有「积分管理」（积分员、班主任）或「反馈处理」权限的 —— 能看（否则没法撤销分 / 处理申诉）
 *   · 其他同学只能看排行榜里的「排名 + 总分」，看不到别人怎么加减的
 *
 * 超管因为拥有全部权限，自然落入第三条。
 */
export const canViewScoreDetail = (
  requester: { id: number; groupId: number | null },
  target: { userId: number; groupId: number | null },
  capabilities: string[] = [],
): boolean => {
  if (requester.id === target.userId) return true;
  if (capabilities.includes('score:manage') || capabilities.includes('feedback:manage')) return true;
  return Boolean(requester.groupId) && target.groupId === requester.groupId;
};

/** 不满足条件就抛 403，信息里告诉同学该找谁 */
export const assertCanViewDetail = async (
  requester: { id: number; capabilities?: string[] },
  targetUserId: number,
) => {
  const [me, target] = await Promise.all([
    prisma.user.findUnique({ where: { id: requester.id }, select: { groupId: true } }),
    prisma.user.findUnique({ where: { id: targetUserId }, select: { groupId: true, isTeacher: true } }),
  ]);
  if (!target) throw ApiError.notFound('该学生不存在');

  const allowed = canViewScoreDetail(
    { id: requester.id, groupId: me?.groupId ?? null },
    { userId: targetUserId, groupId: target.isTeacher ? null : target.groupId },
    requester.capabilities ?? [],
  );
  if (!allowed) {
    throw ApiError.forbidden('积分明细只能看自己的和本组同学的（要看别人的明细请找站长/班主任）');
  }
};

export const listScores = async (filters: ScoreFilters) => {
  const page = filters.page ?? 1;
  const pageSize = Math.min(filters.pageSize ?? 50, 200);

  const where = {
    ...(filters.groupId ? { groupId: filters.groupId } : {}),
    ...(filters.userId ? { userId: filters.userId } : {}),
    ...(filters.subject ? { subject: filters.subject } : {}),
    // 2026-09-23 新增：按学生姓名 / 昵称 / 学号搜（积分管理页的搜索框）
    ...(filters.keyword
      ? {
          user: {
            OR: [
              { name: { contains: filters.keyword, mode: 'insensitive' as const } },
              { nickname: { contains: filters.keyword, mode: 'insensitive' as const } },
              { studentId: { contains: filters.keyword } },
            ],
          },
        }
      : {}),
    ...(filters.includeArchived ? {} : { archived: false }),
    ...(filters.from || filters.to
      ? { createdAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } }
      : {}),
  };

  const [total, records] = await Promise.all([
    prisma.scoreRecord.count({ where }),
    prisma.scoreRecord.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        user: { select: { id: true, name: true, studentId: true, avatar: true } },
        group: { select: { id: true, name: true } },
        operator: { select: { id: true, name: true } },
      },
    }),
  ]);

  return {
    total,
    page,
    pageSize,
    items: records.map((r) => ({
      id: r.id,
      value: r.value,
      subject: r.subject,
      subjectLabel: TEACHER_SUBJECT_LABEL[r.subject],
      reason: r.reason,
      archived: r.archived,
      createdAt: r.createdAt,
      userId: r.userId,
      userName: r.user.name,
      // 2026-09-28（站长第 10 条）：积分记录行也带学生头像
      userAvatarUrl: avatarUrlOf(r.userId, r.user.avatar),
      studentId: r.user.studentId,
      groupId: r.groupId,
      groupName: r.group.name,
      operatorId: r.operatorId,
      operatorName: r.operator.name,
    })),
  };
};

/**
 * 决定一条积分的方面：
 *   · 前端传了（正常情况）就按传的；
 *   · 没传（旧页面缓存 / 老脚本）就按这条事由在常用事由里的方面；
 *   · 都没有就放 other。
 */
const resolveScoreAspect = async (reason: string, requested?: unknown): Promise<ScoreAspect> => {
  if (requested !== undefined && requested !== null) return normalizeScoreAspect(requested);
  const found = await prisma.scoreReason.findUnique({ where: { text: reason.trim() }, select: { aspect: true } });
  return normalizeScoreAspect(found?.aspect);
};

/** 新增一条积分记录（正数加分 / 负数减分），并实时广播 */
export const createScore = async (input: {
  userId: number;
  value: number;
  subject: TeacherSubject;
  reason: string;
  operatorId: number;
  groupId?: number | null;
  aspect?: ScoreAspect | null;
}) => {
  if (input.value === 0) throw ApiError.badRequest('分值不能为 0');

  const target = await prisma.user.findUnique({
    where: { id: input.userId },
    include: { group: true },
  });
  if (!target) throw ApiError.notFound('学生不存在');

  const groupId = input.groupId ?? target.groupId;
  if (!groupId) throw ApiError.badRequest('该学生尚未加入任何小组，请先分组后再计分');

  const aspect = await resolveScoreAspect(input.reason, input.aspect);

  const record = await prisma.scoreRecord.create({
    data: {
      userId: input.userId,
      groupId,
      value: input.value,
      subject: input.subject,
      reason: input.reason,
      aspect,
      operatorId: input.operatorId,
      weekStart: getWeekStart(),
    },
    include: {
      user: { select: { name: true } },
      group: { select: { name: true } },
      operator: { select: { name: true } },
    },
  });

  const newValue = await getUserTotal(input.userId);

  // 实时广播：个人 + 所属小组
  emitToUser(input.userId, 'score:updated', {
    userId: input.userId,
    groupId,
    value: input.value,
    newValue,
  });
  emitToGroup(groupId, 'score:updated', {
    userId: input.userId,
    groupId,
    value: input.value,
    newValue,
  });

  const sign = input.value > 0 ? '+' : '';
  // 小组加减分：只通知本组同学，组外的人看不到
  await notifyGroupScore(groupId, input.userId, {
    self: `${record.operator.name} 在「${record.reason}」中给你 ${sign}${input.value} 分（你当前 ${newValue} 分）`,
    others: `本组 ${target.name} 在「${record.reason}」中 ${sign}${input.value} 分（他/她当前 ${newValue} 分）`,
  });

  return record;
};

/**
 * 批量加减分（2026-09-21 新增）
 *
 * 一次给多位同学记上**同一件事由、同一个分值**（科目也一样）。
 * 为什么需要：积分员和班主任经常全班 / 整组一起加分，以前要一个人一个人点，手都麻了。
 *   · 每个人各记一条记录（明细里还是能分开看到，也能单独撤销）；
 *   · 被加分的同学各收到一条自己的通知；
 *   · 同一小组里的其他人只收到 **一条汇总通知**（不刷屏）。
 */
export const createScoresBatch = async (input: {
  userIds: number[];
  value: number;
  subject: TeacherSubject;
  reason: string;
  operatorId: number;
  aspect?: ScoreAspect | null;
}) => {
  if (input.value === 0) throw ApiError.badRequest('分值不能为 0');

  const ids = Array.from(new Set(input.userIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (ids.length === 0) throw ApiError.badRequest('请先勾选要加减分的同学');
  if (ids.length > 60) throw ApiError.badRequest(`一次最多给 60 人加减分（这次选了 ${ids.length} 人）`);

  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, groupId: true, isTeacher: true },
  });
  if (users.length !== ids.length) {
    throw ApiError.notFound('有同学找不到（可能刚被删除），刷新一下再试');
  }
  const teachers = users.filter((u) => u.isTeacher);
  if (teachers.length > 0) {
    throw ApiError.badRequest(`${teachers.map((u) => u.name).join('、')} 是老师账号，不参与加减分`);
  }
  const noGroup = users.filter((u) => !u.groupId);
  if (noGroup.length > 0) {
    throw ApiError.badRequest(`${noGroup.map((u) => u.name).join('、')} 还没分组，请先在「小组管理」里分组`);
  }

  const weekStart = getWeekStart();
  const aspect = await resolveScoreAspect(input.reason, input.aspect);
  await prisma.scoreRecord.createMany({
    data: users.map((user) => ({
      userId: user.id,
      groupId: user.groupId as number,
      value: input.value,
      subject: input.subject,
      reason: input.reason,
      aspect,
      operatorId: input.operatorId,
      weekStart,
    })),
  });

  // 每人加减之后的总分（一次查完，避免查出 N 次）
  const totals = await prisma.scoreRecord.groupBy({
    by: ['userId'],
    where: { userId: { in: ids }, archived: false },
    _sum: { value: true },
  });
  const totalOf = new Map(totals.map((row) => [row.userId, row._sum.value ?? 0]));

  const operator = await prisma.user.findUnique({ where: { id: input.operatorId }, select: { name: true } });
  const operatorName = operator?.name ?? '管理员';
  const subjectText = TEACHER_SUBJECT_LABEL[input.subject] ?? String(input.subject);
  const sign = input.value > 0 ? '+' : '';

  // 实时广播：每人一次 + 每个涉及的小组一次
  users.forEach((user) => {
    emitToUser(user.id, 'score:updated', {
      userId: user.id,
      groupId: user.groupId,
      value: input.value,
      newValue: totalOf.get(user.id) ?? 0,
    });
  });
  Array.from(new Set(users.map((user) => user.groupId as number))).forEach((groupId) => {
    emitToGroup(groupId, 'score:updated', { groupId, value: input.value, batch: true });
  });

  // 通知：按小组发，组外人一条汇总、被加分的同学一条自己的
  const byGroup = new Map<number, typeof users>();
  users.forEach((user) => {
    const groupId = user.groupId as number;
    byGroup.set(groupId, [...(byGroup.get(groupId) ?? []), user]);
  });

  for (const [groupId, members] of byGroup) {
    const memberIds = new Set(members.map((member) => member.id));
    const others = await prisma.user.findMany({ where: { groupId }, select: { id: true } });

    // 同组其他同学：只一条汇总
    const summary = `本组 ${members.length} 位同学在「${input.reason}」中各 ${sign}${input.value} 分（${subjectText}）`;
    for (const person of others) {
      if (memberIds.has(person.id)) continue;
      // eslint-disable-next-line no-await-in-loop
      await createNotification(person.id, summary, { type: 'score' });
    }

    // 被加分的同学：自己的那一条
    for (const member of members) {
      const newValue = totalOf.get(member.id) ?? 0;
      // eslint-disable-next-line no-await-in-loop
      await createNotification(
        member.id,
        `${operatorName} 在「${input.reason}」中给你 ${sign}${input.value} 分（${subjectText}；你当前 ${newValue} 分）`,
        { type: 'score' },
      );
    }
  }

  return {
    count: users.length,
    value: input.value,
    reason: input.reason,
    subjectLabel: subjectText,
    students: users.map((user) => ({
      userId: user.id,
      name: user.name,
      newValue: totalOf.get(user.id) ?? 0,
    })),
  };
};

/**
 * 批量撤销加减分记录（2026-09-23 新增）
 *
 * 为什么需要：导错日期、批量把事由选错、给一组人加错了——以前只能一条条点「撤销」。
 * 现在可以勾一堆一起撤。
 *
 * 通知方式：按小组汇总成**一条**（“本组 5 条积分记录被撤销：A +2（作业未交）、B …”），
 * 否则一次撤 30 条会给同组同学弹 30 个弹窗。
 */
export const deleteScoresBatch = async (ids: number[]) => {
  const records = await prisma.scoreRecord.findMany({
    where: { id: { in: ids } },
    include: { user: { select: { name: true } } },
  });
  if (records.length === 0) throw ApiError.notFound('这些记录已经不存在了（可能刚被别人撤销过）');

  await prisma.scoreRecord.deleteMany({ where: { id: { in: records.map((r) => r.id) } } });

  // 实时刷新：每个受影响的学生只广播一次
  const affected = new Map<string, { userId: number; groupId: number }>();
  records.forEach((r) => affected.set(`${r.groupId}-${r.userId}`, { userId: r.userId, groupId: r.groupId }));
  for (const { userId, groupId } of affected.values()) {
    const newValue = await getUserTotal(userId);
    emitToGroup(groupId, 'score:updated', { userId, groupId, newValue });
  }

  // 按小组汇总一条通知
  const byGroup = new Map<number, typeof records>();
  records.forEach((r) => byGroup.set(r.groupId, [...(byGroup.get(r.groupId) ?? []), r]));
  for (const [groupId, list] of byGroup) {
    const members = await prisma.user.findMany({ where: { groupId }, select: { id: true } });
    const preview = list
      .slice(0, 4)
      .map((r) => `${r.user.name} ${r.value > 0 ? '+' : ''}${r.value}（${r.reason}）`)
      .join('、');
    const message =
      list.length === 1
        ? `本组 ${preview} 这条积分记录被撤销了`
        : `本组有 ${list.length} 条积分记录被撤销：${preview}${list.length > 4 ? ' 等' : ''}`;
    for (const member of members) {
      // eslint-disable-next-line no-await-in-loop
      await createNotification(member.id, message, { type: 'score' });
    }
  }

  return { count: records.length };
};

export const deleteScore = async (id: number) => {
  const record = await prisma.scoreRecord.findUnique({
    where: { id },
    include: { user: { select: { name: true } } },
  });
  if (!record) throw ApiError.notFound('积分记录不存在');
  await prisma.scoreRecord.delete({ where: { id } });
  const newValue = await getUserTotal(record.userId);
  emitToGroup(record.groupId, 'score:updated', {
    userId: record.userId,
    groupId: record.groupId,
    value: -record.value,
    newValue,
  });

  const sign = record.value > 0 ? '+' : '';
  // 撤销也要在本组内说明一下
  await notifyGroupScore(record.groupId, record.userId, {
    self: `你的一条积分被撤销：「${record.reason}」${sign}${record.value} 分（你当前 ${newValue} 分）`,
    others: `本组 ${record.user.name} 的「${record.reason}」${sign}${record.value} 分被撤销了`,
  });

  return true;
};

/**
 * 小组内部的加减分通知：只发给本组同学。
 * 被加减分的同学收到「给你…」，其他组员收到「本组…」；组外的人收不到。
 */
const notifyGroupScore = async (
  groupId: number,
  targetUserId: number,
  message: { self: string; others: string },
) => {
  const members = await prisma.user.findMany({
    where: { groupId },
    select: { id: true },
  });

  for (const member of members) {
    // eslint-disable-next-line no-await-in-loop
    await createNotification(member.id, member.id === targetUserId ? message.self : message.others, {
      type: 'score',
    });
  }
};

const getUserTotal = async (userId: number): Promise<number> => {
  const agg = await prisma.scoreRecord.aggregate({
    where: { userId, archived: false },
    _sum: { value: true },
  });
  return agg._sum.value ?? 0;
};

/**
 * 学生个人积分明细 + 汇总
 *
 * range（2026-09-24 新增）：只取某一段时间的记录（历史存档 → 学生排行 → 看明细 用）；
 * from = 那一周的周一 00:00（上海时间）、to = 下周一 00:00，左闭右开。
 */
export const getUserDetail = async (
  userId: number,
  includeArchived = true,
  range?: { from?: Date; to?: Date },
) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { group: { select: { id: true, name: true } } },
  });
  if (!user) throw ApiError.notFound('学生不存在');

  const ranged = Boolean(range?.from || range?.to);

  const records = await prisma.scoreRecord.findMany({
    where: {
      userId,
      ...(includeArchived ? {} : { archived: false }),
      ...(ranged
        ? {
            createdAt: {
              ...(range?.from ? { gte: range.from } : {}),
              ...(range?.to ? { lt: range.to } : {}),
            },
          }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    include: { operator: { select: { name: true } } },
    take: 300,
  });

  // 「当前积分」= 未归档记录之和。
  // 做了时间过滤时（历史存档看某一周），这批记录只是那一周的，不能拿来当「当前积分」，
  // 要单独聚合一次；「按科目」在过滤模式下不显示（那个数的含义会含糊）。
  const current = ranged
    ? await getUserTotal(userId)
    : records.filter((r) => !r.archived).reduce((sum, r) => sum + r.value, 0);

  const bySubject = new Map<TeacherSubject, number>();
  if (!ranged) {
    records
      .filter((r) => !r.archived)
      .forEach((r) => bySubject.set(r.subject, (bySubject.get(r.subject) ?? 0) + r.value));
  }

  return {
    user: {
      id: user.id,
      name: user.name,
      studentId: user.studentId,
      role: user.role,
      groupId: user.groupId,
      groupName: user.group?.name ?? null,
    },
    current,
    bySubject: [...bySubject.entries()].map(([subject, value]) => ({
      subject,
      label: TEACHER_SUBJECT_LABEL[subject],
      value,
    })),
    records: records.map((r) => ({
      id: r.id,
      value: r.value,
      subject: r.subject,
      subjectLabel: TEACHER_SUBJECT_LABEL[r.subject],
      reason: r.reason,
      archived: r.archived,
      createdAt: r.createdAt,
      operatorName: r.operator.name,
    })),
  };
};

/** 个人排行榜（按当前积分降序） */
export const getLeaderboard = async (options?: { limit?: number; groupId?: number }): Promise<LeaderboardRow[]> => {
  const scope = options?.groupId ? { groupId: options.groupId } : {};

  const [agg, deductionAgg, users] = await Promise.all([
    prisma.scoreRecord.groupBy({
      by: ['userId'],
      where: { archived: false, ...scope },
      _sum: { value: true },
    }),
    // 本周每人被扣掉多少（负数），并列时用来分先后
    prisma.scoreRecord.groupBy({
      by: ['userId'],
      where: { archived: false, value: { lt: 0 }, ...scope },
      _sum: { value: true },
    }),
    prisma.user.findMany({
      where: {
        // 老师账号不参与排名（他们不在小组里，也没有积分）
        isTeacher: false,
        // 只要是「学生」就参与排名（含被授予超管的同学账号）；班主任那类老师账号由 isTeacher 排除
        ...(options?.groupId ? { groupId: options.groupId } : {}),
      },
      select: {
        id: true,
        name: true,
        studentId: true,
        nickname: true,
        avatar: true,
        groupId: true,
        group: { select: { name: true } },
      },
    }),
  ]);

  const scoreMap = new Map(agg.map((a) => [a.userId, a._sum.value ?? 0]));
  const deductionMap = new Map(deductionAgg.map((a) => [a.userId, a._sum.value ?? 0]));

  const rows = users
    .map((u) => {
      const deductionTotal = deductionMap.get(u.id) ?? 0;
      return {
        userId: u.id,
        name: u.name,
        studentId: u.studentId,
        nickname: u.nickname,
        // 2026-09-23 性能：不再把 base64 头像塞进排行榜（42 人一份就是 ~800KB），
        // 正文里只给带指纹的短地址，图片走 /api/avatars/...，浏览器和 Cloudflare 都能长期缓存
        avatarUrl: avatarUrlOf(u.id, u.avatar),
        groupId: u.groupId,
        groupName: u.group?.name ?? null,
        score: scoreMap.get(u.id) ?? 0,
        deductionTotal,
        hasDeduction: deductionTotal < 0,
      };
    })
    // 2026-09-23 并列规则（和小组榜一致）：先比总分；同分时本周扣分少的在前；再同就按学号
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.deductionTotal - a.deductionTotal ||
        compareStudentId(a.studentId, b.studentId),
    );

  // 2026-09-30（站长第 4 条）：站长说「暂无排名」只留给「我的小组」那一张卡（那里是
  // 「本周一条积分记录都没有」才显示），全班排行榜要恢复成正常名次。
  // 所以这里不再给 rank = 0：
  //   · 本周有积分记录 → 照旧按并列规则给名次；
  //   · 本周一条记录都没有（刚结算完 / 开学初）→ 按学号顺序给 1、2、3…
  //     （不能按并列规则给，否则全班都并列第 1、领奖台会把整个列表吞掉）
  const noScores = agg.length === 0;
  const ordered = noScores
    ? [...rows].sort((a, b) => compareStudentId(a.studentId, b.studentId))
    : rows;

  // 名次并列不跳号；「分数 + 本周扣分」都相同才算并列
  let rank = 0;
  let prevKey: string | null = null;
  const ranked = ordered.map((row, index) => {
    if (noScores) return { ...row, rank: index + 1 };
    const key = `${row.score}|${row.deductionTotal}`;
    if (prevKey === null || key !== prevKey) rank += 1;
    prevKey = key;
    return { ...row, rank };
  });

  return options?.limit ? ranked.slice(0, options.limit) : ranked;
};

/**
 * 小组排行榜
 *
 * 排序口径全部在 `utils/ranking.ts`（2026-12-02 站长改成 4 级）：
 *   ① 平均分高（总分 ÷ 人数，精确到 0.01）
 *   ② 平均分相同 → 总分高
 *   ③ 再相同 → **扣分少的在前**（没被扣过 = 0，排最前）
 *   ④ 再相同 → 组名拼音（首字）
 * 统计范围 = 还没结算（archived=false）的记录，结算一次就清零重算。
 */
export const getGroupLeaderboard = async (): Promise<GroupLeaderboardRow[]> => {
  // 2026-12-16：第一次用新版时按「常用事由」把老记录补上方面（幂等，失败也不影响榜单）
  await ensureScoreAspectMigration();

  const [groups, aspectAgg, deductionAgg] = await Promise.all([
    prisma.group.findMany({
      select: { id: true, name: true, avatar: true, _count: { select: { members: true } } },
    }),
    // 按「小组 × 方面」汇总；周汇总表直接用它，组总分由各方面相加得到
    prisma.scoreRecord.groupBy({
      by: ['groupId', 'aspect'],
      where: { archived: false },
      _sum: { value: true },
    }),
    // 本周的扣分记录（value < 0），用来判断「这个组有没有被扣过分」
    prisma.scoreRecord.groupBy({
      by: ['groupId'],
      where: { archived: false, value: { lt: 0 } },
      _sum: { value: true },
    }),
  ]);

  const emptyAspects = (): Record<ScoreAspect, number> => ({
    discipline: 0,
    hygiene: 0,
    classroom: 0,
    academic: 0,
    activity: 0,
    other: 0,
  });

  const aspectMap = new Map<number, Record<ScoreAspect, number>>();
  for (const row of aspectAgg) {
    const aspects = aspectMap.get(row.groupId) ?? emptyAspects();
    const aspect = normalizeScoreAspect(row.aspect);
    aspects[aspect] += row._sum.value ?? 0;
    aspectMap.set(row.groupId, aspects);
  }

  const deductionMap = new Map<number, number>();
  deductionAgg.forEach((row) => deductionMap.set(row.groupId, row._sum.value ?? 0));

  const rows = groups.map((g) => {
    const deductionTotal = deductionMap.get(g.id) ?? 0;
    const aspects = aspectMap.get(g.id) ?? emptyAspects();
    const score = Object.values(aspects).reduce((sum, value) => sum + value, 0);
    return {
      groupId: g.id,
      groupName: g.name,
      // 2026-09-28（站长第 5 条）：小组榜也要给小组头像。列表只给带指纹的地址，不传 base64
      avatarUrl: groupAvatarUrlOf(g.id, g.avatar),
      memberCount: g._count.members,
      score,
      deductionTotal,
      hasDeduction: deductionTotal < 0,
      aspects,
    };
  });

  // 排序 + 名次统一走 utils/ranking（和「我的小组 → 小组排名」共用同一份口径）
  // 2026-09-30（站长第 4 条）：一条积分记录都没有时按 1、2、3… 顺序给，不能都并列第 1，
  // 否则领奖台会把整个列表吞掉（「暂无排名」只留给「我的小组」）。
  return applyRanks(sortGroups(rows), groupRankKey, aspectAgg.length === 0);
};

/** 历史排行榜存档列表（2026-09-23 起只返回摘要）
 *
 * 以前这个接口把每一周的完整快照（所有小组 + 每个组员的分数）都塞进列表里，
 * 排行榜页一打开就要传 12 份，手机上很明显地卡。
 * 现在只给「哪一周 + 几个组 + 多少人 + 第一名是谁」，
 * 点开某一周时再调 `/scores/archive/:id` 拿那一份完整快照。
 */
export const listArchives = async (limit = 20) => {
  const [rows, semesterStart] = await Promise.all([
    prisma.weeklyArchive.findMany({ orderBy: { weekStart: 'desc' }, take: limit }),
    getSemesterStart(),
  ]);
  return rows.map((row) => {
    const snapshot = row.snapshot as unknown as {
      weekNumber?: number;
      groups?: { name: string; total: number; members?: unknown[] }[];
    } | null;
    const groups = snapshot?.groups ?? [];
    return {
      id: row.id,
      weekStart: row.weekStart,
      createdAt: row.createdAt,
      // 2026-09-28：周次统一成「开学第几周」。老存档里存的是日历周次（39 这种），
      // 这里按那份存档的 weekStart 重算一遍，保证新旧存档显示一致
      weekNumber: getSemesterWeekNumber(row.weekStart, semesterStart),
      groupCount: groups.length,
      studentCount: groups.reduce((sum, group) => sum + (group.members?.length ?? 0), 0),
      topGroup: groups[0]?.name ?? null,
      topTotal: groups[0]?.total ?? 0,
    };
  });
};

export const getArchiveById = async (id: number) => {
  const archive = await prisma.weeklyArchive.findUnique({ where: { id } });
  if (!archive) throw ApiError.notFound('存档不存在');
  return archive;
};

/* ---------------- 结算设置（2026-09-23 新增） ----------------
 *
 * 为什么改：原来固定「每周五 23:59:59 自动清零」，但一遇到节假日调休、
 * 或者老师想自己挑时间结算，自动清零就会把还没统计完的一周清掉。
 * 现在默认**手动结算**（排行榜页/积分管理页各有一个按钮），
 * 想自动也行：打开开关；某周不想自动（例如值周/放假）= 点「取消本周自动结算」。
 */
export const getSettlementSettings = async () => {
  const weekKey = getWeekStart().toISOString();
  const [autoSettle, skipWeeks] = await Promise.all([getAutoSettle(), getSkipWeeks()]);
  return {
    autoSettle,
    /** 本周周一 00:00（ISO），用来判断「本周是不是被取消了」 */
    weekStart: weekKey,
    thisWeekSkipped: skipWeeks.includes(weekKey),
  };
};

export const updateSettlementSettings = async (input: {
  autoSettle?: boolean;
  skipThisWeek?: boolean;
}) => {
  const weekKey = getWeekStart().toISOString();
  if (typeof input.autoSettle === 'boolean') {
    await setAutoSettle(input.autoSettle);
  }
  if (typeof input.skipThisWeek === 'boolean') {
    const weeks = await getSkipWeeks();
    const next = input.skipThisWeek
      ? Array.from(new Set([...weeks, weekKey]))
      : weeks.filter((item) => item !== weekKey);
    await setSkipWeeks(next);
  }
  return getSettlementSettings();
};

/** 定时任务用：这一次到底要不要自动结算，以及为什么跳过 */
export const shouldRunAutoSettle = async (): Promise<{ run: boolean; reason?: string }> => {
  const settings = await getSettlementSettings();
  if (!settings.autoSettle) return { run: false, reason: '自动结算已关闭（当前是手动结算）' };
  if (settings.thisWeekSkipped) return { run: false, reason: '本周已经取消过一次自动结算' };
  return { run: true };
};

/** 结算完成后把「本周跳过」清掉，免得越积越多 */
export const clearThisWeekSkip = async () => {
  const weekKey = getWeekStart().toISOString();
  const weeks = await getSkipWeeks();
  const next = weeks.filter((item) => item !== weekKey);
  if (next.length !== weeks.length) await setSkipWeeks(next);
};

/**
 * 组级明细权限（2026-10-18）：口径同单人明细 ——
 * 本人所在组的同学 / 小组长 / 有 score:manage、feedback:manage / 超管。
 */
export const assertCanViewGroupDetail = async (
  requester: { id: number; capabilities?: string[] },
  groupId: number,
) => {
  const me = await prisma.user.findUnique({ where: { id: requester.id }, select: { groupId: true } });
  const caps = requester.capabilities ?? [];
  const allowed =
    caps.includes('score:manage') ||
    caps.includes('feedback:manage') ||
    (Boolean(me?.groupId) && me?.groupId === groupId);
  if (!allowed) throw ApiError.forbidden('小组明细只能看本组的；要看别组请找站长/班主任');
};

/**
 * 组级明细（2026-10-18 新功能，站长选 B 方案）：
 * 把「本组所有学生」在时间范围内的加减分记录**合并**返回，前端一个表看完，
 * 不用再「组 → 学生 → 明细」点三层。
 */
export const getGroupDetail = async (
  groupId: number,
  includeArchived = true,
  range?: { from?: Date; to?: Date },
) => {
  const group = await prisma.group.findUnique({
    where: { id: groupId },
    include: {
      members: { select: { id: true, name: true, studentId: true, isTeacher: true } },
    },
  });
  if (!group) throw ApiError.notFound('小组不存在');

  // 老师账号不进积分榜，也不算进组明细
  const students = group.members.filter((m) => !m.isTeacher);
  const ids = students.map((m) => m.id);
  const ranged = Boolean(range?.from || range?.to);

  const records =
    ids.length === 0
      ? []
      : await prisma.scoreRecord.findMany({
          where: {
            userId: { in: ids },
            ...(includeArchived ? {} : { archived: false }),
            ...(ranged
              ? {
                  createdAt: {
                    ...(range?.from ? { gte: range.from } : {}),
                    ...(range?.to ? { lt: range.to } : {}),
                  },
                }
              : {}),
          },
          orderBy: { createdAt: 'desc' },
          include: {
            operator: { select: { name: true } },
            user: { select: { id: true, name: true, studentId: true } },
          },
          take: 500,
        });

  const totals = new Map<number, number>();
  records.forEach((r) => totals.set(r.userId, (totals.get(r.userId) ?? 0) + r.value));

  const members = students
    .map((m) => ({
      userId: m.id,
      name: m.name,
      studentId: m.studentId,
      total: totals.get(m.id) ?? 0,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'zh-Hans-CN'));

  return {
    group: { id: group.id, name: group.name },
    total: members.reduce((sum, m) => sum + m.total, 0),
    ranged,
    members,
    records: records.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.user.name,
      studentId: r.user.studentId,
      value: r.value,
      reason: r.reason,
      subject: r.subject,
      // 2026-10-18：科目显示成中文（和单人明细一致）
      subjectLabel: r.subject ? (TEACHER_SUBJECT_LABEL[r.subject] ?? String(r.subject)) : '其他',
      createdAt: r.createdAt,
      archived: r.archived,
      operatorName: r.operator?.name ?? null,
    })),
  };
};

/* ================= 2026-11-25：历史存档（WeeklyArchive）批量删除 ================= */
/**
 * 批量删除历史存档。
 * - 只删 weekly_archives 里的快照，不动积分记录、不动排行榜
 * - 先整批校验再删，避免"删一半"的中间状态
 */
export const deleteArchives = async (ids: number[]) => {
  if (ids.length === 0) throw ApiError.badRequest('请先选择要删除的存档');
  const found = await prisma.weeklyArchive.findMany({ where: { id: { in: ids } }, select: { id: true } });
  if (found.length !== new Set(ids).size) {
    throw ApiError.notFound('部分存档不存在（可能已被删掉），请刷新后重试');
  }
  const result = await prisma.weeklyArchive.deleteMany({ where: { id: { in: ids } } });
  return { count: result.count };
};