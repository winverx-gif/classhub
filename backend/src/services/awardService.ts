/**
 * 标兵 / 之星评选（2026-12-16 深夜新增）
 *
 * 站长口径：
 *   · 每周评选一次，积分什么时候清空，就什么时候定格评选（手动 / 自动结算）
 *   · 标兵（小组）：纪律标兵、卫生标兵 = 该方面原始总分最高的小组
 *   · 之星（个人）：纪律、卫生、奋进、勤学（学业）、奉献（卫生 + 活动）
 *   · 每个奖只评 1 个；并列按「本轮总分 → 扣分少 → 学号 / 组名」打破
 *   · 全部用原始总分，不做平均分；某一项最高分 <= 0 时该奖空着
 *
 * 结算时会把评选结果写进 WeeklyArchive.snapshot.awards，下一轮仍能回看上一轮。
 * 当前这一轮的评选结果由本文件实时计算，不落库。
 */
import prisma from '../utils/prisma';
import { getSemesterStart } from './settingService';
import { getSemesterWeekNumber, getWeekStart, normalizeScoreAspect } from '../utils/constants';
import { compareStudentId } from '../utils/ranking';
import type {
  AwardPerson,
  AwardSnapshot,
  AwardsOverview,
  GroupAwardSlot,
  GroupAwardWinner,
  SettledAwardSnapshot,
  ScoreAspect,
  StudentAwardSlot,
  StudentAwardWinner,
} from '../types';

type AspectTotals = Record<ScoreAspect, number>;

const emptyAspects = (): AspectTotals => ({
  discipline: 0,
  hygiene: 0,
  classroom: 0,
  academic: 0,
  activity: 0,
  other: 0,
});

const totalOf = (aspects: AspectTotals): number =>
  aspects.discipline + aspects.hygiene + aspects.classroom + aspects.academic + aspects.activity + aspects.other;

interface LatestArchive {
  id: number;
  weekStart: Date;
  createdAt: Date;
  snapshot: unknown;
}

const latestArchiveSelect = {
  id: true,
  weekStart: true,
  createdAt: true,
  snapshot: true,
} as const;

const getLatestArchive = (): Promise<LatestArchive | null> => prisma.weeklyArchive.findFirst({
  orderBy: { weekStart: 'desc' },
  select: latestArchiveSelect,
});

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** 从上一份存档快照里取「每个学生那周的总分」。老存档也有 groups[].members[].score。 */
const readPreviousTotals = (snapshot: unknown): Map<number, number> => {
  const totals = new Map<number, number>();
  const groups = asRecord(snapshot)?.groups;
  if (!Array.isArray(groups)) return totals;

  for (const group of groups) {
    const members = asRecord(group)?.members;
    if (!Array.isArray(members)) continue;
    for (const member of members) {
      const record = asRecord(member);
      const id = Number(record?.id);
      const score = Number(record?.score);
      if (Number.isFinite(id) && Number.isFinite(score)) totals.set(id, score);
    }
  }
  return totals;
};

const toPerson = (user: { id: number; name: string; studentId: string }): AwardPerson => ({
  id: user.id,
  name: user.name,
  studentId: user.studentId,
});

/* ---------------- 并列规则（导出便于规则测试） ---------------- */

/**
 * 小组并列：方面得分 → 本轮总分 → 扣分少 → 组名拼音。
 * 候选只保留 evaluator 传入的「方面得分 > 0」，避免把 0 分小组评成标兵。
 */
export const pickGroupAwardWinner = (candidates: GroupAwardWinner[]): GroupAwardWinner | null => {
  const eligible = candidates.filter((candidate) => candidate.value > 0);
  eligible.sort(
    (a, b) =>
      b.value - a.value ||
      b.totalScore - a.totalScore ||
      b.deductionTotal - a.deductionTotal ||
      a.groupName.localeCompare(b.groupName, 'zh-Hans-CN'),
  );
  return eligible[0] ?? null;
};

/** 个人并列：评选数值 → 本轮总分 → 扣分少 → 学号（数字按数值比）。 */
export const pickStudentAwardWinner = (candidates: StudentAwardWinner[]): StudentAwardWinner | null => {
  const eligible = candidates.filter((candidate) => candidate.value > 0);
  eligible.sort(
    (a, b) =>
      b.value - a.value ||
      b.totalScore - a.totalScore ||
      b.deductionTotal - a.deductionTotal ||
      compareStudentId(a.studentId, b.studentId),
  );
  return eligible[0] ?? null;
};

/** 从 WeeklyArchive.snapshot 里取出评选结果（老存档没有） */
const readAwardSnapshot = (snapshot: unknown): AwardSnapshot | null => {
  const awards = asRecord(asRecord(snapshot)?.awards);
  if (!awards) return null;
  if (!Array.isArray(awards.groupAwards) || !Array.isArray(awards.studentAwards)) return null;
  if (typeof awards.weekStart !== 'string') return null;
  return awards as unknown as AwardSnapshot;
};

/**
 * 计算当前这一轮的评选结果。
 *
 * @param options.latestArchive 指定「上一轮」用哪份存档；不传就查最新存档。
 *   weeklyReset 在写新存档之前调用，所以它拿到的就是上一轮。
 */
export const buildAwardsSnapshot = async (options: {
  weekStart?: Date;
  weekNumber?: number;
  latestArchive?: LatestArchive | null;
} = {}): Promise<AwardSnapshot> => {
  const weekStart = options.weekStart ?? getWeekStart();
  const weekNumber = options.weekNumber ?? getSemesterWeekNumber(weekStart, await getSemesterStart());

  const latestArchivePromise: Promise<LatestArchive | null> =
    options.latestArchive !== undefined ? Promise.resolve(options.latestArchive) : getLatestArchive();

  const [
    userAspectAgg,
    userDeductionAgg,
    groupAspectAgg,
    groupDeductionAgg,
    groups,
    students,
    latestArchive,
  ] = await Promise.all([
    prisma.scoreRecord.groupBy({
      by: ['userId', 'aspect'],
      where: { archived: false },
      _sum: { value: true },
    }),
    prisma.scoreRecord.groupBy({
      by: ['userId'],
      where: { archived: false, value: { lt: 0 } },
      _sum: { value: true },
    }),
    prisma.scoreRecord.groupBy({
      by: ['groupId', 'aspect'],
      where: { archived: false },
      _sum: { value: true },
    }),
    prisma.scoreRecord.groupBy({
      by: ['groupId'],
      where: { archived: false, value: { lt: 0 } },
      _sum: { value: true },
    }),
    prisma.group.findMany({
      orderBy: { id: 'asc' },
      include: {
        leader: { select: { id: true, name: true, studentId: true } },
        members: { select: { id: true, name: true, studentId: true } },
      },
    }),
    prisma.user.findMany({
      where: { isTeacher: false },
      select: {
        id: true,
        name: true,
        studentId: true,
        groupId: true,
        group: { select: { name: true } },
      },
    }),
    latestArchivePromise,
  ]);

  const userAspects = new Map<number, AspectTotals>();
  for (const row of userAspectAgg) {
    const current = userAspects.get(row.userId) ?? emptyAspects();
    current[normalizeScoreAspect(row.aspect)] += row._sum.value ?? 0;
    userAspects.set(row.userId, current);
  }
  const userDeduction = new Map(userDeductionAgg.map((row) => [row.userId, row._sum.value ?? 0]));

  const groupAspects = new Map<number, AspectTotals>();
  for (const row of groupAspectAgg) {
    const current = groupAspects.get(row.groupId) ?? emptyAspects();
    current[normalizeScoreAspect(row.aspect)] += row._sum.value ?? 0;
    groupAspects.set(row.groupId, current);
  }
  const groupDeduction = new Map(groupDeductionAgg.map((row) => [row.groupId, row._sum.value ?? 0]));

  const previousTotals = readPreviousTotals(latestArchive?.snapshot);
  const hasPreviousPeriod = previousTotals.size > 0;

  const makeStudentWinner = (
    student: (typeof students)[number],
    value: number,
    extra: Pick<StudentAwardWinner, 'previousTotal' | 'hygiene' | 'activity'> = {},
  ): StudentAwardWinner => {
    const aspects = userAspects.get(student.id) ?? emptyAspects();
    return {
      userId: student.id,
      name: student.name,
      studentId: student.studentId,
      groupId: student.groupId,
      groupName: student.group?.name ?? null,
      value,
      totalScore: totalOf(aspects),
      deductionTotal: userDeduction.get(student.id) ?? 0,
      ...extra,
    };
  };

  const makeGroupWinner = (
    group: (typeof groups)[number],
    aspect: 'discipline' | 'hygiene',
  ): GroupAwardWinner => {
    const aspects = groupAspects.get(group.id) ?? emptyAspects();
    return {
      groupId: group.id,
      groupName: group.name,
      leader: group.leader ? toPerson(group.leader) : null,
      members: group.members
        .map(toPerson)
        .sort((a, b) => compareStudentId(a.studentId, b.studentId)),
      value: aspects[aspect],
      totalScore: totalOf(aspects),
      deductionTotal: groupDeduction.get(group.id) ?? 0,
    };
  };

  const pickGroup = (aspect: 'discipline' | 'hygiene') =>
    pickGroupAwardWinner(groups.map((group) => makeGroupWinner(group, aspect)));

  const pickAspectStar = (aspect: 'discipline' | 'hygiene' | 'academic') =>
    pickStudentAwardWinner(
      students.map((student) => {
        const aspects = userAspects.get(student.id) ?? emptyAspects();
        return makeStudentWinner(student, aspects[aspect]);
      }),
    );

  const dedicationCandidates = students.map((student) => {
    const aspects = userAspects.get(student.id) ?? emptyAspects();
    return makeStudentWinner(student, aspects.hygiene + aspects.activity, {
      hygiene: aspects.hygiene,
      activity: aspects.activity,
    });
  });

  const progressCandidates = hasPreviousPeriod
    ? students
        .map((student) => {
          const currentTotal = totalOf(userAspects.get(student.id) ?? emptyAspects());
          // 上一轮负数、这一轮还没有任何正分的学生不算「进步」；避免刚清零就凭 0 分上榜。
          if (currentTotal <= 0) return null;
          const previousTotal = previousTotals.get(student.id) ?? 0;
          const improvement = currentTotal - previousTotal;
          if (improvement <= 0) return null;
          return makeStudentWinner(student, improvement, { previousTotal });
        })
        .filter((candidate): candidate is StudentAwardWinner => candidate !== null)
    : [];

  const groupAwards: GroupAwardSlot[] = [
    { key: 'discipline', label: '纪律标兵', winner: pickGroup('discipline') },
    { key: 'hygiene', label: '卫生标兵', winner: pickGroup('hygiene') },
  ];

  const studentAwards: StudentAwardSlot[] = [
    { key: 'discipline', label: '纪律之星', winner: pickAspectStar('discipline') },
    { key: 'hygiene', label: '卫生之星', winner: pickAspectStar('hygiene') },
    { key: 'progress', label: '奋进之星', winner: pickStudentAwardWinner(progressCandidates) },
    { key: 'academic', label: '勤学之星', winner: pickAspectStar('academic') },
    { key: 'dedication', label: '奉献之星', winner: pickStudentAwardWinner(dedicationCandidates) },
  ];

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    weekStart: weekStart.toISOString(),
    weekNumber,
    groupAwards,
    studentAwards,
  };
};

/** 排行榜「标兵·之星」页签用：当前实时 + 最近一份带评选结果的存档 */
export const getAwardsOverview = async (): Promise<AwardsOverview> => {
  const [latestArchive, semesterStart] = await Promise.all([getLatestArchive(), getSemesterStart()]);
  const weekStart = getWeekStart();
  const current = await buildAwardsSnapshot({
    weekStart,
    weekNumber: getSemesterWeekNumber(weekStart, semesterStart),
    latestArchive,
  });

  let lastSettled: SettledAwardSnapshot | null = null;
  if (latestArchive) {
    const awards = readAwardSnapshot(latestArchive.snapshot);
    if (awards) {
      lastSettled = {
        ...awards,
        archiveId: latestArchive.id,
        settledAt: latestArchive.createdAt.toISOString(),
      };
    }
  }

  return { current, lastSettled };
};
