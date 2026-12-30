import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
import { emitToAll, emitToGroup } from '../socket';
import { DUTY_ANNOUNCEMENT_TITLE, getSemesterWeekNumber, getWeekNumber, getWeekStart } from '../utils/constants';
import { groupAvatarUrlOf } from '../utils/avatar';
import { createNotifications } from './notificationService';
import { createAnnouncement } from './announcementService';
import { getSemesterStart, getSetting, setSemesterStart, setSetting } from './settingService';
import { sortByStudentId } from '../utils/ranking';
import { buildDutyNoticeText, DEFAULT_DUTY_NOTICE, DUTY_NOTICE_KEY } from '../utils/dutyNotice';

/**
 * 本学期信息（2026-09-24 新增）：开始日期 + 现在属于第几周
 *
 * 为什么加：原来「第几周」用的是**日历周次**（ISO 周），跟学校说的「开学第几周」对不上，
 * 值日轮换、学期安排都不好对。现在以「学期开始日期」为第 1 周的起点。
 */
export const getSemester = async () => {
  const startDate = await getSemesterStart();
  const start = new Date(`${startDate}T00:00:00`);
  const startMonday = new Date(start);
  const startDay = (start.getDay() + 6) % 7; // 周一=0 … 周日=6
  startMonday.setDate(start.getDate() - startDay);
  const weekStart = getWeekStart();
  return {
    startDate,
    startMonday: startMonday.toISOString(),
    /** 当前是学期第几周（还没开学就返回 1）—— 和 constants 里同一个算法 */
    weekNumber: getSemesterWeekNumber(weekStart, startDate),
    weekStart: weekStart.toISOString(),
  };
};

export const setSemester = async (date: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw ApiError.badRequest('日期格式要像 2026-09-01');
  await setSemesterStart(date);
  return getSemester();
};

/** 值日说明文字（可编辑，默认用班里实际的通知内容） */
// 值日公告的文字规则 / 常量已抽到 `utils/dutyNotice.ts`（与前端同一口径）；这里转发出去，保持旧引用可用
export { buildDutyNoticeText, DEFAULT_DUTY_NOTICE, DUTY_NOTICE_KEY };

export interface DutyAssignmentInput {
  memberName: string;
  memberId?: number | null;
  dutyType?: string | null;
  nightShift?: string | null;
}

export interface SaveAssignmentsInput {
  groupId: number;
  startDate?: string | Date;
  indoor: DutyAssignmentInput[];
  outdoor: DutyAssignmentInput[];
  notice?: string;
  publishAnnouncement?: boolean;
  /** 谁操作的（2026-09-23）：值日公告的落款就用这个人，不再固定成最早创建的超管 */
  operatorId?: number;
}

const toWeekStart = (value?: string | Date) => {
  const date = value ? new Date(value) : new Date();
  date.setHours(0, 0, 0, 0);
  return getWeekStart(date);
};

/**
 * 小组显示名（2026-10-16 统一为「小组真名」）。
 *
 * 以前这里是「组长名 + 组」（`group.leader.name + '组'`），值日页 / 值日公告 /
 * 历史值日安排全用它，结果同一个组在值日模块叫「同学16组」、在小组管理 / 下拉框 /
 * 排行榜里却叫真名（如「浪漫古士」），到处对不上。
 * 站长 2026-10-16 定：全站统一用小组自己的名字 `group.name`。
 * 这个辅助函数保留，是为了「改一个地方、整个值日模块都跟着统一」。
 */
const groupLabel = (group: { name: string }) => group.name;

const toDto = (row: {
  id: number;
  groupId: number;
  location: string;
  memberName: string;
  memberId: number | null;
  dutyType: string | null;
  nightShift: string | null;
  sortOrder: number;
}) => ({
  id: row.id,
  groupId: row.groupId,
  location: row.location as 'indoor' | 'outdoor',
  memberName: row.memberName,
  memberId: row.memberId,
  dutyType: row.dutyType,
  nightShift: row.nightShift,
  sortOrder: row.sortOrder,
});

export const getDutyNotice = async (): Promise<string> =>
  (await getSetting(DUTY_NOTICE_KEY, DEFAULT_DUTY_NOTICE)) ?? DEFAULT_DUTY_NOTICE;

/**
 * 本周值日总览：值日小组 + 室内/室外每一行 + 生成的文字。
 * 2026-12-25：可传 weekStart 指定要查看/编辑的那一周 —— 值日页在周末会传下周的周一，
 * 这样周末排的下周值日不会到周一 00:00 突然变成「未安排」；不传仍按本周（首页等旧调用不受影响）。
 */
export const getCurrentDuty = async (groupId?: number, weekStartParam?: string | Date) => {
  const weekStart = weekStartParam ? toWeekStart(weekStartParam) : getWeekStart();
  // 2026-09-28：对外显示的周次改成「开学第几周」（首页「本周值日小组」、值日公告都用它）
  const semesterStart = await getSemesterStart();
  const weekNumber = getSemesterWeekNumber(weekStart, semesterStart);

  const [dutyRows, notice] = await Promise.all([
    prisma.dutyRecord.findMany({
      where: { startDate: weekStart },
      // 2026-09-28（站长第 10 条）：连小组头像一起查，首页 / 值日页的小组卡片要用
      include: { group: { select: { id: true, name: true, avatar: true } } },
    }),
    getDutyNotice(),
  ]);

  const currentGroupId = groupId ?? dutyRows[0]?.groupId ?? null;
  /**
   * 2026-10-19：把「本周真的排了谁」和「当前页面在看/编辑哪个组」拆开。
   *
   * 以前只用一个 `currentGroupId = groupId ?? dutyRows[0]?.groupId`，然后拿它去查组、
   * 生成 groupName / groupLabel / text —— 于是前端只要选中下拉框里任何一个组
   * （默认就是列表第一个），顶部「本周值日小组」和公告预览就显示那个组，
   * 哪怕本周根本没有记录（站长看到的「撤销了 0 条记录，却还显示全员内向小可爱组」就是这个）。
   * 现在：编辑区数据照旧按传入的 groupId 查；「本周值日小组」只认 dutyRows 里的真实记录。
   */
  const recordRow = dutyRows[0] ?? null;

  const group = currentGroupId
    ? await prisma.group.findUnique({
        where: { id: currentGroupId },
        include: {
          leader: { select: { id: true, name: true } },
          members: { select: { id: true, name: true, studentId: true }, orderBy: { studentId: 'asc' } },
        },
      })
    : null;
  // 2026-10-16：组员按学号数值排（数据库只能按字符串排）
  if (group) group.members = sortByStudentId(group.members, (m) => m.studentId);

  const rows = currentGroupId
    ? await prisma.dutyAssignment.findMany({
        where: { groupId: currentGroupId, weekStart },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      })
    : [];

  const indoor = rows.filter((r) => r.location === 'indoor').map(toDto);
  const outdoor = rows.filter((r) => r.location === 'outdoor').map(toDto);
  const label = group ? groupLabel(group) : '';

  return {
    weekStart,
    weekNumber,
    groupId: currentGroupId,
    groupName: group?.name ?? null,
    /** 本周到底有没有值日小组（顶部文案 / 公告预览只看它） */
    hasDuty: Boolean(recordRow),
    /** 本周真实的值日小组（没记录就是 null，与「正在查看的组」无关） */
    dutyGroupId: recordRow?.groupId ?? null,
    dutyGroupName: recordRow?.group.name ?? null,
    dutyGroupLabel: recordRow ? groupLabel(recordRow.group) : null,
    // 2026-09-28（站长第 10 条）：值日小组头像（带指纹地址）
    groupAvatarUrl: group ? groupAvatarUrlOf(group.id, group.avatar) : null,
    groupLabel: label,
    members: group?.members ?? [],
    indoor,
    outdoor,
    notice,
    /** 推荐说明文字（前端「用推荐说明」按钮用） */
    noticeDefault: DEFAULT_DUTY_NOTICE,
    text: group ? buildDutyNoticeText(label, indoor, outdoor, notice) : '',
    duties: dutyRows.map((d) => ({
      id: d.id,
      groupId: d.groupId,
      groupName: d.group.name,
      groupAvatarUrl: groupAvatarUrlOf(d.group.id, d.group.avatar),
      location: d.location as 'indoor' | 'outdoor',
      weekNumber: getSemesterWeekNumber(d.startDate, semesterStart),
      startDate: d.startDate,
    })),
  };
};

/** 保存整周的值日安排（先清空该组该周，再写入），可选同时发布值日公告 */
export const saveAssignments = async (input: SaveAssignmentsInput) => {
  const group = await prisma.group.findUnique({
    where: { id: input.groupId },
    include: { leader: { select: { name: true } }, members: { select: { id: true, name: true } } },
  });
  if (!group) throw ApiError.notFound('小组不存在');

  const startDate = toWeekStart(input.startDate);
  const weekNumber = getWeekNumber(startDate);

  const clean = (list: DutyAssignmentInput[]) =>
    (list ?? [])
      .map((item) => ({ ...item, memberName: (item.memberName ?? '').trim() }))
      .filter((item) => item.memberName.length > 0);

  const indoor = clean(input.indoor);
  const outdoor = clean(input.outdoor);
  if (indoor.length === 0 && outdoor.length === 0) {
    throw ApiError.badRequest('请至少填写一个值日人员');
  }

  // 2026-09-24：同一位同学本周只能占一个职务（室内、室外、不同职务都算同一个人）
  const allNames = [...indoor, ...outdoor].map((item) => item.memberName);
  const duplicated = [...new Set(allNames.filter((name, index) => allNames.indexOf(name) !== index))];
  if (duplicated.length > 0) {
    throw ApiError.badRequest(
      `同一位同学一周只能安排一个职务：「${duplicated.join('、')}」出现了两次，先改掉再保存`,
    );
  }

  const findMemberId = (name: string, providedId?: number | null) => {
    if (providedId) return providedId;
    return group.members.find((m) => m.name === name)?.id ?? null;
  };

  const buildRows = (list: DutyAssignmentInput[], location: 'indoor' | 'outdoor') =>
    list.map((item, index) => ({
      groupId: input.groupId,
      weekStart: startDate,
      weekNumber,
      location,
      memberName: item.memberName,
      memberId: findMemberId(item.memberName, item.memberId),
      dutyType: location === 'indoor' ? (item.dutyType?.trim() || null) : null,
      nightShift: item.nightShift?.trim() || null,
      sortOrder: index,
    }));

  await prisma.$transaction([
    prisma.dutyAssignment.deleteMany({ where: { groupId: input.groupId, weekStart: startDate } }),
    prisma.dutyAssignment.createMany({
      data: [...buildRows(indoor, 'indoor'), ...buildRows(outdoor, 'outdoor')],
    }),
  ]);

  // 同步一份「本周值日小组」记录（首页、轮换、历史都用它）
  for (const location of ['indoor', 'outdoor'] as const) {
    await prisma.dutyRecord.upsert({
      where: { groupId_startDate_location: { groupId: input.groupId, startDate, location } },
      create: { groupId: input.groupId, startDate, location, weekNumber },
      update: { weekNumber },
    });
  }

  if (typeof input.notice === 'string') {
    await setSetting(DUTY_NOTICE_KEY, input.notice);
  }

  const label = groupLabel(group);
  const text = buildDutyNoticeText(label, indoor, outdoor, input.notice ?? (await getDutyNotice()));

  if (input.publishAnnouncement) {
    await publishDutyAnnouncement(input.groupId, startDate, text, input.operatorId);
  }

  emitToAll('duty:updated', { startDate: startDate.toISOString(), groups: [group.name] });

  return { ...(await getCurrentDuty(input.groupId, startDate)), text };
};

/**
 * 发布（或更新）值日公告：内容就是生成的这份值日安排
 *
 * 2026-09-23 落款修理：以前不管谁发，作者都取「最早创建的那个超管账号」（`orderBy id asc`），
 * 所以全班看到的落款永远是同一个名字（在你库里就是 admin 那个账号「霍乐」）。
 * 现在改成：谁点的就用谁当作者；只有自动轮换（cron）这种没人手动操作的情况，
 * 才回退到最早的超管账号。
 */
export const publishDutyAnnouncement = async (
  groupId: number,
  startDate: Date,
  text?: string,
  operatorId?: number,
) => {
  const [group, operator, fallbackAuthor] = await Promise.all([
    prisma.group.findUnique({
      where: { id: groupId },
      include: { leader: { select: { name: true } } },
    }),
    operatorId
      ? prisma.user.findUnique({ where: { id: operatorId }, select: { id: true } })
      : Promise.resolve(null),
    prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' }, orderBy: { id: 'asc' }, select: { id: true } }),
  ]);
  const author = operator ?? fallbackAuthor;
  if (!group || !author) return null;

  const weekStart = getWeekStart(startDate);
  const rows = await prisma.dutyAssignment.findMany({
    where: { groupId, weekStart },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });

  const label = groupLabel(group);
  const content =
    text ??
    buildDutyNoticeText(
      label,
      rows.filter((r) => r.location === 'indoor').map(toDto),
      rows.filter((r) => r.location === 'outdoor').map(toDto),
      await getDutyNotice(),
    );

  return createAnnouncement({
    title: `${DUTY_ANNOUNCEMENT_TITLE}（${label}）`,
    content,
    type: 'duty',
    authorId: author.id,
    notify: true,
  });
};

/** 把某组设为值日小组：空的话自动把组内成员填进室内；weekStart 可指定周（周末排下周用） */
export const applyDutyForGroup = async (
  groupId: number,
  operatorId?: number,
  weekStartParam?: string | Date,
) => {
  const group = await prisma.group.findUnique({
    where: { id: groupId },
    include: {
      leader: { select: { name: true } },
      members: { select: { id: true, name: true, studentId: true }, orderBy: { studentId: 'asc' } },
    },
  });
  if (!group) throw ApiError.notFound('小组不存在');
  // 2026-10-16：组员按学号数值排
  group.members = sortByStudentId(group.members, (m) => m.studentId);

  const startDate = weekStartParam ? toWeekStart(weekStartParam) : getWeekStart();
  const weekNumber = getWeekNumber(startDate);

  // 这一周的值日小组记录只保留这一个组
  await prisma.dutyRecord.deleteMany({ where: { startDate } });
  for (const location of ['indoor', 'outdoor'] as const) {
    await prisma.dutyRecord.create({
      data: { groupId, startDate, location, weekNumber },
    });
  }

  // 如果还没排过班，就把组内成员先填进室内，老师再改职务和晚留
  const existing = await prisma.dutyAssignment.count({ where: { groupId, weekStart: startDate } });
  if (existing === 0 && group.members.length > 0) {
    await prisma.dutyAssignment.createMany({
      data: group.members.map((member, index) => ({
        groupId,
        weekStart: startDate,
        weekNumber,
        location: 'indoor',
        memberName: member.name,
        memberId: member.id,
        sortOrder: index,
      })),
    });
  }

  const label = groupLabel(group);
  const rows = await prisma.dutyAssignment.findMany({
    where: { groupId, weekStart: startDate },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });
  const text = buildDutyNoticeText(
    label,
    rows.filter((r) => r.location === 'indoor').map(toDto),
    rows.filter((r) => r.location === 'outdoor').map(toDto),
    await getDutyNotice(),
  );

  const members = await prisma.user.findMany({ where: { groupId }, select: { id: true } });
  const weekWord = startDate.getTime() > getWeekStart().getTime() ? '下周' : '本周';
  await createNotifications(
    members.map((m) => m.id),
    `${weekWord}轮到你们组值日（${startDate.toLocaleDateString('zh-CN')} 起），请查看值日安排。`,
    { type: 'score' },
  );
  await publishDutyAnnouncement(groupId, startDate, text, operatorId);
  emitToGroup(groupId, 'duty:updated', { startDate: startDate.toISOString(), groups: [group.name] });
  emitToAll('duty:updated', { startDate: startDate.toISOString(), groups: [group.name] });

  return { rotated: true, groupId, groupName: group.name, startDate, text };
};

/**
 * 撤销本周值日（2026-09-23 定稿：用户要的就是「直接删除」）
 *
 * 语义 = 把这周当没安排过：
 *   · 删掉本周的 dutyRecord（本周值日小组标记）→ 首页 / 值日页变回「未安排」；
 *   · 删掉本周的 dutyAssignment（每人一行）→ 排班内容一起清掉；
 *   · 删掉本周的值日公告（type=duty 且本周创建的）→ 公告栏不再挂着这条；
 *   · 轮换指针**不动**（这一周已经算「轮过」，下周一照常轮到下一组）。
 *
 * 想重排就正常走「设为本周值日小组」，完全不会受这次删除影响。
 */
export const undoRotation = async (_operatorId?: number, weekStartParam?: string | Date) => {
  const weekStart = weekStartParam ? toWeekStart(weekStartParam) : getWeekStart();

  const records = await prisma.dutyRecord.findMany({
    where: { startDate: weekStart },
    select: { groupId: true },
  });
  const groupIds = [...new Set(records.map((row) => row.groupId))];

  const [removedAssignments, removedRecords, removedAnnouncements] = await Promise.all([
    prisma.dutyAssignment.deleteMany({ where: { weekStart } }),
    prisma.dutyRecord.deleteMany({ where: { startDate: weekStart } }),
    // 2026-12-25：周末提前排下周时，值日公告会在上周六 / 日就发布；删除时往前多算两天，
    // 否则撤销下周值日会留下一条「还在说这周值日」的公告。
    prisma.announcement.deleteMany({
      where: {
        type: 'duty',
        createdAt: {
          gte: new Date(weekStart.getTime() - 2 * 86400000),
          lt: new Date(weekStart.getTime() + 7 * 86400000),
        },
      },
    }),
  ]);

  // 告诉被删掉的那几个组「这周不用你们值日了」，免得他们还挂着
  const weekWord = weekStart.getTime() > getWeekStart().getTime() ? '下周' : '本周';
  if (groupIds.length > 0) {
    const members = await prisma.user.findMany({
      where: { groupId: { in: groupIds } },
      select: { id: true, groupId: true },
    });
    for (const id of groupIds) {
      const ids = members.filter((m) => m.groupId === id).map((m) => m.id);
      if (ids.length === 0) continue;
      // eslint-disable-next-line no-await-in-loop
      await createNotifications(ids, `${weekWord}值日安排已撤销（暂时没有值日小组）。`, { type: 'duty' });
      emitToGroup(id, 'duty:updated', { startDate: weekStart.toISOString(), groups: [] });
    }
  }
  emitToAll('duty:updated', { startDate: weekStart.toISOString(), groups: [] });

  return {
    undone: true,
    weekStart,
    groupIds,
    removedAssignments: removedAssignments.count,
    removedRecords: removedRecords.count,
    removedAnnouncements: removedAnnouncements.count,
  };
};

/** 历史值日安排（按周倒序，含每一行人员） */
export const listDutyHistory = async (limit = 8) => {
  const semesterStart = await getSemesterStart();
  const rows = await prisma.dutyAssignment.findMany({
    orderBy: [{ weekStart: 'desc' }, { sortOrder: 'asc' }],
    take: limit * 30,
    include: { group: { include: { leader: { select: { name: true } } } } },
  });

  const weekMap = new Map<
    string,
    { startDate: Date; weekNumber: number; groupId: number; groupName: string; items: typeof rows }
  >();

  for (const row of rows) {
    const key = `${row.weekStart.toISOString()}#${row.groupId}`;
    if (!weekMap.has(key)) {
      weekMap.set(key, {
        startDate: row.weekStart,
        weekNumber: row.weekNumber,
        groupId: row.groupId,
        groupName: groupLabel(row.group),
        items: [],
      });
    }
    weekMap.get(key)!.items.push(row);
  }

  return [...weekMap.values()]
    .sort((a, b) => b.startDate.getTime() - a.startDate.getTime())
    .slice(0, limit)
    .map((week) => ({
      startDate: week.startDate,
      weekNumber: getSemesterWeekNumber(week.startDate, semesterStart),
      /** 2026-10-16：带上 groupId，前端「套用到本周 / 删除」要用 */
      groupId: week.groupId,
      groupName: week.groupName,
      text: buildDutyNoticeText(
        week.groupName,
        week.items.filter((r) => r.location === 'indoor').map(toDto),
        week.items.filter((r) => r.location === 'outdoor').map(toDto),
        '',
      ),
      indoor: week.items.filter((r) => r.location === 'indoor').map(toDto),
      outdoor: week.items.filter((r) => r.location === 'outdoor').map(toDto),
    }));
};

export const deleteAssignmentRow = async (id: number) => {
  await prisma.dutyAssignment.delete({ where: { id } });
  return true;
};

/**
 * 删除一条「历史值日安排」（2026-10-16 新增）
 *
 * 只删那一周该组的**排班明细**（duty_assignments）——历史列表里的这一条就消失了。
 * 那一周的值日公告**不动**（已经发出去的通知，在「公告栏」里单独删）。
 */
export const deleteDutyHistory = async (groupId: number, startDate: string | Date) => {
  const weekStart = toWeekStart(startDate);
  const removed = await prisma.dutyAssignment.deleteMany({ where: { groupId, weekStart } });
  return { groupId, weekStart, removedAssignments: removed.count };
};

/** 查询指定周的原始记录（兼容旧接口） */
export const listDuties = async (options?: { startDate?: string; weekNumber?: number; groupId?: number }) => {
  const startDate = options?.startDate ? toWeekStart(options.startDate) : undefined;
  // 注：options.weekNumber 过滤用的仍是数据库里的日历周次（不动存储），下面返回给前端的才是学期周次
  const semesterStart = await getSemesterStart();
  const duties = await prisma.dutyRecord.findMany({
    where: {
      ...(startDate ? { startDate } : {}),
      ...(options?.weekNumber ? { weekNumber: options.weekNumber } : {}),
      ...(options?.groupId ? { groupId: options.groupId } : {}),
    },
    orderBy: [{ startDate: 'asc' }, { location: 'asc' }],
    include: { group: { select: { id: true, name: true } } },
  });
  return duties.map((d) => ({
    id: d.id,
    groupId: d.groupId,
    groupName: d.group.name,
    weekNumber: getSemesterWeekNumber(d.startDate, semesterStart),
    startDate: d.startDate,
    location: d.location as 'indoor' | 'outdoor',
  }));
};
