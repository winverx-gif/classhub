import { UserRole } from '@prisma/client';
import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
import { DEFAULT_STUDENT_PASSWORD, TEACHER_SUBJECT_LABEL } from '../utils/constants';
import { normalizeRoles, primaryRole, resolveRoles } from '../utils/permissions';
import { avatarUrlOf, groupAvatarUrlOf } from '../utils/avatar';
import bcrypt from 'bcryptjs';
import { getGroupLeaderboard } from './scoreService';
import { sortByStudentId } from '../utils/ranking';
import { claimUnarchivedScores } from '../utils/scoreGroup';

/**
 * 把某人放进某个小组，并让他的积分跟着走（2026-12-02）
 *
 * 必须放在事务里：改 groupId 和搬积分要么一起成功，要么一起失败，
 * 否则中途出错会出现「人在新组、分在旧组」的半截状态。
 */
const setUserGroupAndScores = (userId: number, groupId: number) =>
  prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({ where: { id: userId }, data: { groupId } });
    await claimUnarchivedScores(tx, userId, groupId);
    return updated;
  });

/** 把某个人的身份清单改成 next（同时更新主身份） */
const setUserRoles = async (userId: number, roles: UserRole[]) => {
  const normalized = normalizeRoles(roles);
  await prisma.user.update({
    where: { id: userId },
    data: { roles: normalized, role: primaryRole(normalized) },
  });
};

/** 给某人加上一个身份（不影响他原有的身份，比如超管当组长仍然还是超管） */
const grantRole = async (userId: number, role: UserRole, groupId?: number | null) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, roles: true },
  });
  if (!user) return;

  const next = normalizeRoles([...resolveRoles(user), role]);
  await prisma.user.update({
    where: { id: userId },
    data: {
      roles: next,
      role: primaryRole(next),
      ...(groupId !== undefined ? { groupId } : {}),
    },
  });
};

/** 收回某人的一个身份（他其他身份照旧保留） */
const revokeRole = async (userId: number, role: UserRole) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, roles: true },
  });
  if (!user) return;

  const rest = resolveRoles(user).filter((item) => item !== role);
  await setUserRoles(userId, rest.length ? rest : [UserRole.USER]);
};

/** 全组当前（未归档）积分之和 */
const groupTotals = async (groupIds?: number[]) => {
  const rows = await prisma.scoreRecord.groupBy({
    by: ['groupId'],
    where: { archived: false, ...(groupIds ? { groupId: { in: groupIds } } : {}) },
    _sum: { value: true },
  });
  return new Map(rows.map((r) => [r.groupId, r._sum.value ?? 0]));
};

export const listGroups = async () => {
  const groups = await prisma.group.findMany({
    orderBy: { id: 'asc' },
    include: {
      leader: { select: { id: true, name: true } },
      members: { select: { id: true, name: true, studentId: true, role: true, roles: true, avatar: true } },
    },
  });

  const totals = await groupTotals(groups.map((g) => g.id));

  return groups.map((group) => ({
    id: group.id,
    name: group.name,
    leaderId: group.leaderId,
    leaderName: group.leader?.name ?? null,
    createdAt: group.createdAt,
    // 2026-09-23 性能：不再把 base64 头像塞进列表（7 个组就是上百 KB），只给可缓存的短地址
    avatarUrl: groupAvatarUrlOf(group.id, group.avatar),
    totalScore: totals.get(group.id) ?? 0,
    members: group.members.map((m) => ({
      id: m.id,
      name: m.name,
      studentId: m.studentId,
      role: m.role,
      roles: m.roles,
      isLeader: m.id === group.leaderId,
      // 2026-09-28（站长第 11 条）：随机点名要显示组员头像；
      // 同样只给可缓存的短地址，不把 base64 塞进列表
      avatarUrl: avatarUrlOf(m.id, m.avatar),
    })),
  }));
};

export const createGroup = async (name: string, leaderId?: number | null) => {
  const exists = await prisma.group.findFirst({ where: { name } });
  if (exists) throw ApiError.conflict('同名小组已存在');

  const group = await prisma.group.create({ data: { name, leaderId: leaderId ?? null } });
  if (leaderId) {
    // 只给他「加上」组长身份，不会覆盖他原本的身份
    await grantRole(leaderId, UserRole.GROUP_ADMIN, group.id);
  }
  return group;
};

export const updateGroup = async (
  id: number,
  data: { name?: string; leaderId?: number | null },
) => {
  const group = await prisma.group.findUnique({ where: { id } });
  if (!group) throw ApiError.notFound('小组不存在');

  if (data.name) {
    const dup = await prisma.group.findFirst({ where: { name: data.name, id: { not: id } } });
    if (dup) throw ApiError.conflict('同名小组已存在');
  }

  const updated = await prisma.group.update({
    where: { id },
    data: {
      ...(data.name ? { name: data.name } : {}),
      ...(data.leaderId !== undefined ? { leaderId: data.leaderId } : {}),
    },
  });

  if (data.leaderId) {
    // 新任组长：入组并加上「小组长」身份；原组长只收回「小组长」，
    // 他原来别的身份（比如超级管理员 / 普通管理员）不受影响
    if (group.leaderId && group.leaderId !== data.leaderId) {
      await revokeRole(group.leaderId, UserRole.GROUP_ADMIN);
    }
    await grantRole(data.leaderId, UserRole.GROUP_ADMIN, id);
  }

  return updated;
};

export const deleteGroup = async (id: number) => {
  /**
   * 2026-12-02（事故补刀）：`ScoreRecord.group` 是 `onDelete: Cascade`，
   * 删小组会把挂在这个组名下的积分记录一起删掉 —— 这次「换小组把分弄丢」很可能就是
   * 「把人换走 → 旧组空了 → 删掉旧组」这条链路。
   * 所以：只要还有**没结算**的记录，就不许删；先把人移走（分数会跟着人走）或先结算。
   * 已归档的历史记录允许跟着删 —— 每周的 `WeeklyArchive` 快照里还留着那一周的榜。
   */
  const liveScores = await prisma.scoreRecord.count({ where: { groupId: id, archived: false } });
  if (liveScores > 0) {
    throw ApiError.badRequest(
      `这个小组还挂着 ${liveScores} 条没结算的积分记录，删掉会丢分：先把组员移到别的小组（分数会跟着人走），或者先结算本周积分，再删这个小组。`,
    );
  }

  const members = await prisma.user.findMany({
    where: { groupId: id },
    select: { id: true, role: true, roles: true },
  });

  await prisma.user.updateMany({ where: { groupId: id }, data: { groupId: null } });
  for (const member of members) {
    if (resolveRoles(member).includes(UserRole.GROUP_ADMIN)) {
      // eslint-disable-next-line no-await-in-loop
      await revokeRole(member.id, UserRole.GROUP_ADMIN);
    }
  }

  await prisma.group.delete({ where: { id } });
  return true;
};

/**
 * 批量删除小组（2026-10-16 新增，给「小组管理 → 批量删除」用）。
 *
 * 逐个走 `deleteGroup`：组员变未分组、组长身份收回；**还有未结算积分记录的小组会被拦下**
 * （2026-12-02 起，防 Cascade 连带删记录）。
 * 删不掉的（比如小组已经被别处删了、还有没结算的分）跳过并带原因返回，不整批失败。
 */
export const deleteGroups = async (ids: number[]) => {
  const unique = [...new Set(ids)];
  const targets = await prisma.group.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });

  const removed: { id: number; name: string }[] = [];
  const skipped: { id: number; name: string | null; reason: string }[] = [];

  for (const id of unique) {
    const name = targets.find((row) => row.id === id)?.name ?? null;
    if (name === null) {
      skipped.push({ id, name: null, reason: '小组不存在' });
      continue;
    }
    try {
      // eslint-disable-next-line no-await-in-loop
      await deleteGroup(id);
      removed.push({ id, name });
    } catch (err) {
      skipped.push({ id, name, reason: err instanceof Error ? err.message : '删除失败' });
    }
  }

  return { removedCount: removed.length, removed, skipped };
};

export const addMember = async (groupId: number, input: { userId?: number; name?: string; studentId?: string }) => {
  const group = await prisma.group.findUnique({ where: { id: groupId } });
  if (!group) throw ApiError.notFound('小组不存在');

  if (input.userId) {
    return setUserGroupAndScores(input.userId, groupId);
  }

  if (!input.name || !input.studentId) throw ApiError.badRequest('请提供 userId 或 姓名+学号');

  const exists = await prisma.user.findUnique({ where: { studentId: input.studentId } });
  if (exists) {
    // 2026-12-02：换小组时积分跟着人走（以前只改 groupId，分留在旧组）
    return setUserGroupAndScores(exists.id, groupId);
  }

  return prisma.user.create({
    data: {
      name: input.name,
      studentId: input.studentId,
      password: await bcrypt.hash(DEFAULT_STUDENT_PASSWORD, 10),
      groupId,
      role: UserRole.USER,
      roles: [UserRole.USER],
    },
  });
};

export const removeMember = async (groupId: number, userId: number) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.groupId !== groupId) throw ApiError.notFound('该成员不在此小组中');

  const group = await prisma.group.findUnique({ where: { id: groupId } });
  const updated = await prisma.user.update({ where: { id: userId }, data: { groupId: null } });
  if (group?.leaderId === userId) {
    // 移出的人如果本来是组长，只收回组长身份
    await revokeRole(userId, UserRole.GROUP_ADMIN);
  }

  return updated;
};

/** 批量导入学生：JSON 数组 [{ name, studentId, groupName? }] */
export const importStudents = async (
  items: { name: string; studentId: string; groupName?: string }[],
) => {
  const defaultPassword = await bcrypt.hash(DEFAULT_STUDENT_PASSWORD, 10);
  let created = 0;
  let skipped = 0;
  const createdGroups: string[] = [];
  const groupCache = new Map<string, number>();

  for (const item of items) {
    const dup = await prisma.user.findUnique({ where: { studentId: item.studentId } });
    if (dup) {
      skipped += 1;
      continue;
    }

    let groupId: number | null = null;
    if (item.groupName) {
      const name = item.groupName.trim();
      if (groupCache.has(name)) {
        groupId = groupCache.get(name)!;
      } else {
        let group = await prisma.group.findFirst({ where: { name } });
        if (!group) {
          group = await prisma.group.create({ data: { name } });
          createdGroups.push(name);
        }
        groupCache.set(name, group.id);
        groupId = group.id;
      }
    }

    await prisma.user.create({
      data: {
        name: item.name,
        studentId: item.studentId,
        password: defaultPassword,
        groupId,
        role: UserRole.USER,
        roles: [UserRole.USER],
      },
    });
    created += 1;
  }

  return { created, skipped, createdGroups, defaultPassword: DEFAULT_STUDENT_PASSWORD };
};

/** 未分组学生名单（供 MemberPicker 使用） */
export const listUngroupedStudents = async () => {
  const rows = await prisma.user.findMany({
    where: { groupId: null, isTeacher: false },
    select: { id: true, name: true, studentId: true, role: true },
    orderBy: { studentId: 'asc' },
  });
  // 数据库只能按字符串排（1,10,11,…,2），2026-10-16 改成按数值重排
  return sortByStudentId(rows, (row) => row.studentId);
};

/** 可被加入小组的全部学生（含已分组，便于调组） */
export const listCandidates = async (keyword?: string) => {
  const rows = await prisma.user.findMany({
    where: {
      // 学生都可以被加进小组 / 加减分（含被授予超管的同学账号），老师账号由 isTeacher 排除
      isTeacher: false,
      ...(keyword
        ? {
            OR: [
              { name: { contains: keyword, mode: 'insensitive' } },
              { studentId: { contains: keyword, mode: 'insensitive' } },
              { nickname: { contains: keyword, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    select: { id: true, name: true, studentId: true, groupId: true },
    orderBy: { studentId: 'asc' },
    take: 300,
  });
  // 2026-10-16：加减分 / 批量操作两个弹窗的学生列表以前是 1,10,11,…,19,2，按数值重排
  return sortByStudentId(rows, (row) => row.studentId);
};

/**
 * 「我的小组」：任何登录用户都能看自己所在的小组、组内成员和本组最近的加减分。
 * 没分组 / 不属于任何小组时返回空，前端给友好提示。
 */
/** 修改小组头像（avatar 传 null 就是恢复默认） */
export const updateGroupAvatar = async (id: number, avatar: string | null) => {
  const group = await prisma.group.findUnique({ where: { id }, select: { id: true } });
  if (!group) throw ApiError.notFound('小组不存在');
  const updated = await prisma.group.update({
    where: { id },
    data: { avatar },
    select: { id: true, name: true },
  });
  // 2026-09-30 深夜：不再把头像 base64 原样回传（GIF 可能几 MB，等于白传一遍），
  // 只给带指纹的短地址；图本身走 /api/groups/:id/avatar/:指纹（能长期缓存）
  return { ...updated, avatarUrl: groupAvatarUrlOf(updated.id, avatar) };
};

export const getMyGroup = async (userId: number) => {
  const empty = { group: null, members: [], records: [], totalScore: 0, rank: null, groupCount: 0, hasScores: false };

  const me = await prisma.user.findUnique({ where: { id: userId }, select: { groupId: true } });
  if (!me?.groupId) return empty;

  const group = await prisma.group.findUnique({
    where: { id: me.groupId },
    include: {
      leader: { select: { id: true, name: true } },
      members: {
        select: {
          id: true,
          name: true,
          studentId: true,
          nickname: true,
          avatar: true,
          role: true,
          roles: true,
        },
      },
    },
  });
  if (!group) return empty;

  const scoreRows = await prisma.scoreRecord.groupBy({
    by: ['userId'],
    where: { groupId: group.id, archived: false },
    _sum: { value: true },
  });
  const scoreMap = new Map(scoreRows.map((r) => [r.userId, r._sum.value ?? 0]));

  const members = group.members
    .map((m) => ({
      id: m.id,
      name: m.name,
      studentId: m.studentId,
      nickname: m.nickname,
      // 2026-09-23 性能：组员头像也改成短地址（原来 6 个人就是上百 KB 的 base64）
      avatarUrl: avatarUrlOf(m.id, m.avatar),
      role: primaryRole(resolveRoles(m)),
      roles: resolveRoles(m),
      isLeader: m.id === group.leaderId,
      score: scoreMap.get(m.id) ?? 0,
    }))
    .sort((a, b) => b.score - a.score);

  const records = await prisma.scoreRecord.findMany({
    where: { groupId: group.id, archived: false },
    orderBy: { createdAt: 'desc' },
    take: 30,
    include: {
      user: { select: { id: true, name: true } },
      operator: { select: { name: true } },
    },
  });

  // 本组在小组排行榜里的名次 —— 直接复用小榜单，保证两处口径一致
  // （2026-10-15 修：以前这里按总分排 + 序号编号，导致同一组一边「并列第 2」一边「第 4」）
  const board = await getGroupLeaderboard();
  const rank = board.find((row) => row.groupId === group.id)?.rank ?? 0;

  return {
    group: {
      id: group.id,
      name: group.name,
      avatarUrl: groupAvatarUrlOf(group.id, group.avatar),
      leaderId: group.leaderId,
      leaderName: group.leader?.name ?? null,
    },
    members,
    records: records.map((r) => ({
      id: r.id,
      userId: r.user.id,
      userName: r.user.name,
      groupName: group.name,
      subjectLabel: TEACHER_SUBJECT_LABEL[r.subject] ?? r.subject,
      value: r.value,
      reason: r.reason,
      archived: r.archived,
      createdAt: r.createdAt,
      operatorName: r.operator?.name ?? '系统',
    })),
    totalScore: members.reduce((sum, m) => sum + m.score, 0),
    rank: rank > 0 ? rank : null,
    groupCount: board.length,
    /**
     * 2026-09-30（站长第 4 条）：本周本组到底有没有积分记录。
     * 有 → 「小组排名」显示真实名次；
     * 没有（刚结算完 / 开学初）→ 「我的小组」那张卡显示灰色「暂无排名」。
     * 注意判据是「有没有记录」，不是「加起来是不是 0」：+3 和 -3 加起来是 0，但那是真实的名次。
     */
    hasScores: scoreRows.length > 0,
  };
};
/* ================= 2026-11-26：批量分组（把已有学生按姓名分进小组） ================= */
/**
 * 批量分组：
 * - 按**姓名**找到现有学生（不新建账号；找不到的记录进 notFound）
 * - 按组名找小组，没有就新建
 * - 直接改 user.groupId
 *
 * 为什么不做成"批量导入学生"：那个接口按学号判断，学号已存在就跳过，
 * 对"重新分组"这种场景完全无效（2026-11-26 站长确认是早期逻辑错位）。
 */
export const assignGroupsBatch = async (items: { name: string; groupName: string; isLeader?: boolean }[]) => {
  if (items.length === 0) throw ApiError.badRequest('名单是空的');

  const updatedNames: string[] = [];
  const notFound: string[] = [];
  const createdGroups: string[] = [];
  const groupCache = new Map<string, number>();
  let leadersSet = 0;

  for (const item of items) {
    const name = item.name?.trim();
    const groupName = item.groupName?.trim();
    if (!name || !groupName) continue;

    const user = await prisma.user.findFirst({ where: { name }, select: { id: true } });
    if (!user) {
      notFound.push(name);
      continue;
    }

    let groupId = groupCache.get(groupName);
    if (!groupId) {
      let group = await prisma.group.findFirst({ where: { name: groupName } });
      if (!group) {
        group = await prisma.group.create({ data: { name: groupName } });
        createdGroups.push(groupName);
      }
      groupId = group.id;
      groupCache.set(groupName, groupId);
    }

    // 2026-12-02：批量分组也走「积分跟着人走」，否则一次批量调整会坑一批人
    await setUserGroupAndScores(user.id, groupId);

    // 2026-11-26：名单里标了「组长」的，顺手把小组组长设成他
    if (item.isLeader) {
      await prisma.group.update({ where: { id: groupId }, data: { leaderId: user.id } });
      await grantRole(user.id, UserRole.GROUP_ADMIN, groupId);
      leadersSet += 1;
    }

    updatedNames.push(name);
  }

  return { updated: updatedNames.length, updatedNames, notFound, createdGroups, leadersSet };
};