import { TeacherSubject, UserRole } from '@prisma/client';
import { getCapabilities, normalizeRoles, parsePermissions, primaryRole, resolveRoles, serializePermissions, ROLE_PRIORITY } from '../utils/permissions';
import { assertCanGrant, assertCanTouchTarget } from '../utils/accountGuards';
import bcrypt from 'bcryptjs';
import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
import { DEFAULT_STUDENT_PASSWORD, TEACHER_SUBJECT_LABEL } from '../utils/constants';
import { kickUserSockets } from '../socket';
import { avatarUrlOf } from '../utils/avatar';
import { compareStudentId } from '../utils/ranking';
import { claimUnarchivedScores } from '../utils/scoreGroup';

/**
 * 改别人账号之前先看两件事：
 *   · 对象是学生还是老师（isTargetTeacher）
 *   · 学生账号 → 要「学生管理」权限（可授权给别人）
 *     老师账号 → **只归超级管理员管**（2026-09-20 起改成按身份判断，不再做成可授权的权限码，
 *                免得一不小心把「改老师资料」的权限开给同学）
 */
export interface RequesterContext {
  id?: number;
  /** 身份清单（attachCapabilities 从数据库读出来的最新值） */
  roles?: UserRole[] | null;
  /** 最终生效的权限清单 */
  capabilities?: string[];
}

export const assertAccountAccess = (
  requester: RequesterContext | undefined,
  target: { name?: string },
  isTargetTeacher: boolean,
) => {
  if (isTargetTeacher) {
    if (!(requester?.roles ?? []).includes(UserRole.SUPER_ADMIN)) {
      throw ApiError.forbidden('老师账号只有超级管理员（服主 / 班主任）能管理');
    }
    return;
  }
  if (!(requester?.capabilities ?? []).includes('student:manage')) {
    throw ApiError.forbidden(`需要「学生管理」权限才能修改学生账号（${target.name ?? ''}）`);
  }
};

/** 统计「拥有超级管理员身份」的账号数（主身份或身份清单里含 SUPER_ADMIN 都算） */
const countSuperAdmins = async (): Promise<number> =>
  prisma.user.count({
    where: { OR: [{ role: UserRole.SUPER_ADMIN }, { roles: { has: UserRole.SUPER_ADMIN } }] },
  });

/** 学生/账号列表（带当前积分）—— 只包含学生（老师请看 listTeachers） */
export const listStudents = async (filters: { keyword?: string; groupId?: number } = {}) => {
  const users = await prisma.user.findMany({
    where: {
      isTeacher: false,
      ...(filters.groupId ? { groupId: filters.groupId } : {}),
      ...(filters.keyword
        ? {
            OR: [
              { name: { contains: filters.keyword, mode: 'insensitive' } },
              { studentId: { contains: filters.keyword, mode: 'insensitive' } },
              { nickname: { contains: filters.keyword, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    include: { group: { select: { id: true, name: true } } },
    // 学号列在库里是字符串，这里只用来让 take 稳定；最终顺序在下面按数值重排
    orderBy: { studentId: 'asc' },
    take: 1000,
  });

  const scoreRows = await prisma.scoreRecord.groupBy({
    by: ['userId'],
    where: { archived: false },
    _sum: { value: true },
  });
  const scoreMap = new Map(scoreRows.map((r) => [r.userId, r._sum.value ?? 0]));

  // 2026-10-16（站长）：整个列表**纯按学号**排（以前是先按身份分组，小组长在最前），
  // 学号按数值比；不再用 ROLE_PRIORITY
  return users
    .map((u) => toAccountRow(u, scoreMap.get(u.id) ?? 0))
    .sort((a, b) => compareStudentId(a.studentId, b.studentId));
};

/** 老师账号列表（教师管理页用） */
export const listTeachers = async (filters: { keyword?: string } = {}) => {
  const users = await prisma.user.findMany({
    where: {
      isTeacher: true,
      ...(filters.keyword
        ? {
            OR: [
              { name: { contains: filters.keyword, mode: 'insensitive' } },
              { studentId: { contains: filters.keyword, mode: 'insensitive' } },
              { nickname: { contains: filters.keyword, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    include: { group: { select: { id: true, name: true } } },
    orderBy: [{ role: 'asc' }, { studentId: 'asc' }],
    take: 500,
  });

  return users
    .map((u) => toAccountRow(u, null))
    .sort(
      (a, b) =>
        ROLE_PRIORITY.indexOf(a.role) - ROLE_PRIORITY.indexOf(b.role) ||
        // 2026-10-16：同样改成按数值比
        compareStudentId(a.studentId, b.studentId),
    );
};

/** 数据库行 → 前端行（学生/老师共用） */
const toAccountRow = (
  u: {
    id: number;
    name: string;
    studentId: string;
    nickname: string | null;
    avatar: string | null;
    isTeacher: boolean;
    subject: TeacherSubject | null;
    role: UserRole;
    roles: UserRole[] | null;
    permissions: string | null;
    deniedPermissions: string | null;
    groupId: number | null;
    group: { id: number; name: string } | null;
    createdAt: Date;
  },
  score: number | null,
) => ({
  id: u.id,
  name: u.name,
  studentId: u.studentId,
  nickname: u.nickname,
  // 2026-09-23 性能：头像只给带指纹的短 URL（以前额外把 base64 也塞进列表，
  // 学生管理页 42 个人就是 ~800KB，手机上很卡；真正的图片走 /api/avatars/...，可长期缓存）
  avatarUrl: avatarUrlOf(u.id, u.avatar),
  isTeacher: u.isTeacher,
  subject: u.subject,
  subjectLabel: u.subject ? TEACHER_SUBJECT_LABEL[u.subject] : null,
  role: primaryRole(resolveRoles(u)),
  roles: resolveRoles(u),
  permissions: getCapabilities(u, u.permissions, u.deniedPermissions),
  extraPermissions: parsePermissions(u.permissions),
  deniedPermissions: parsePermissions(u.deniedPermissions),
  groupId: u.groupId,
  groupName: u.group?.name ?? null,
  score: score ?? 0,
  createdAt: u.createdAt,
});

/**
 * 新建账号（学生或老师）。
 * 「添加新用户」就是调它：学生 → 进学生管理；老师 → 进教师管理。
 * 权限管理与学生完全一样（同一套能力码），只是老师那边的身份名称叫「XX 管理员」。
 */
export interface CreateAccountInput {
  isTeacher?: boolean;
  /** 任课科目（老师账号） */
  subject?: TeacherSubject | null;
  name?: string;
  nickname?: string | null;
  /** 登录账号（学号 / 工号），留空自动生成 T001 / S001 这样的 */
  loginName?: string;
  password?: string;
  groupId?: number | null;
  roles?: UserRole[];
  permissions?: string[];
  deniedPermissions?: string[];
}

/** 自动找一个没被占用的登录账号（T001、T002… / S001、S002…） */
const generateLoginName = async (isTeacher: boolean): Promise<string> => {
  const prefix = isTeacher ? 'T' : 'S';
  for (let i = 1; i <= 999; i += 1) {
    const candidate = `${prefix}${String(i).padStart(3, '0')}`;
    // eslint-disable-next-line no-await-in-loop
    const taken = await prisma.user.findUnique({ where: { studentId: candidate } });
    if (!taken) return candidate;
  }
  throw ApiError.badRequest('自动编号用完了，请在「登录账号」里自己填一个');
};

export const createAccount = async (input: CreateAccountInput, requester?: RequesterContext) => {
  const isTeacher = Boolean(input.isTeacher);
  assertAccountAccess(requester, {}, isTeacher);

  const subject = isTeacher ? input.subject ?? TeacherSubject.OTHER : null;
  const studentId = (input.loginName ?? '').trim() || (await generateLoginName(isTeacher));
  const exists = await prisma.user.findUnique({ where: { studentId } });
  if (exists) throw ApiError.conflict(`登录账号「${studentId}」已经有人用了，换一个吧`);

  const fallbackName = isTeacher
    ? `${TEACHER_SUBJECT_LABEL[(subject ?? TeacherSubject.OTHER) as TeacherSubject]}老师`
    : studentId;
  const name = (input.name ?? '').trim() || fallbackName;

  const nickname = (input.nickname ?? '').trim() || null;
  if (nickname) {
    const taken = await prisma.user.findFirst({ where: { nickname } });
    if (taken) throw ApiError.conflict('这个 ID 已经被用了，换一个吧');
  }

  const password = (input.password ?? '').trim() || DEFAULT_STUDENT_PASSWORD;
  if (password.length < 6) throw ApiError.badRequest('密码至少 6 位');
  if (password.length > 64) throw ApiError.badRequest('密码太长了（最多 64 位）');

  const roles = normalizeRoles(input.roles && input.roles.length ? input.roles : [UserRole.USER]);
  const nextPermissions = serializePermissions(input.permissions ?? []);
  const nextDenied = serializePermissions(input.deniedPermissions ?? []);
  assertCanGrant(
    requester,
    roles,
    getCapabilities({ role: primaryRole(roles), roles }, nextPermissions, nextDenied),
  );

  const created = await prisma.user.create({
    data: {
      name,
      studentId,
      nickname,
      password: await bcrypt.hash(password, 10),
      role: primaryRole(roles),
      roles,
      isTeacher,
      subject,
      // 老师不参加小组
      groupId: isTeacher ? null : input.groupId ?? null,
      permissions: nextPermissions,
      deniedPermissions: nextDenied,
    },
    include: { group: { select: { id: true, name: true } } },
  });

  return { ...toAccountRow(created, 0), defaultPassword: password };
};

/** 修改学生资料（姓名 / 所属小组 / 角色） */
export const updateStudent = async (
  id: number,
  input: {
    name?: string;
    nickname?: string | null;
    groupId?: number | null;
    /** 是不是老师账号：勾上就从「学生管理」移到「教师管理」 */
    isTeacher?: boolean;
    /** 任课科目（老师账号用） */
    subject?: TeacherSubject | null;
    /** 主身份（旧写法：只传一个身份，会替换掉原有身份清单） */
    role?: UserRole;
    /** 全部身份（新写法：可以同时是「小组长 + 超级管理员」，推荐用它） */
    roles?: UserRole[];
    /** 额外勾选的权限 */
    permissions?: string[];
    /** 被取消的权限（角色自带也不给） */
    deniedPermissions?: string[];
  },
  requester?: RequesterContext,
) => {
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw ApiError.notFound('该账号不存在');

  assertAccountAccess(requester, target, target.isTeacher);
  assertCanTouchTarget(requester, target);
  // 勾上 / 取消「老师账号」也是跨类别的改动，两边权限都要有
  if (input.isTeacher !== undefined && target.isTeacher !== input.isTeacher) {
    assertAccountAccess(requester, target, input.isTeacher);
  }

  if (input.groupId) {
    const group = await prisma.group.findUnique({ where: { id: input.groupId } });
    if (!group) throw ApiError.notFound('所选小组不存在');
  }

  const currentRoles = resolveRoles(target);
  // 目标“现在”实际拥有的权限（用来判断这次是不是“新授予”）
  const currentCapabilities = getCapabilities(
    { role: target.role, roles: target.roles },
    target.permissions,
    target.deniedPermissions,
  );
  const nextRoles =
    input.roles !== undefined
      ? normalizeRoles(input.roles)
      : input.role !== undefined
        ? normalizeRoles([input.role])
        : currentRoles;

  const nextPermissions =
    input.permissions !== undefined ? serializePermissions(input.permissions) : target.permissions;
  const nextDenied =
    input.deniedPermissions !== undefined
      ? serializePermissions(input.deniedPermissions)
      : target.deniedPermissions;
  const nextCapabilities = getCapabilities(
    { role: primaryRole(nextRoles), roles: nextRoles },
    nextPermissions,
    nextDenied,
  );

  // 授权边界：不是超管就不能把别人变超管 / 发「学生管理」（见 assertCanGrant）
  assertCanGrant(requester, nextRoles, nextCapabilities, currentRoles, currentCapabilities);

  // 最后一个管理员不能被降级，也不能被取消掉关键权限
  if (currentRoles.includes(UserRole.SUPER_ADMIN)) {
    const stillSuperAdmin = nextRoles.includes(UserRole.SUPER_ADMIN);
    const losesKeyPermission = !nextCapabilities.includes('student:manage');
    if (!stillSuperAdmin || losesKeyPermission) {
      const adminCount = await countSuperAdmins();
      if (adminCount <= 1) {
        throw ApiError.badRequest(
          '这是最后一个管理员，不能取消他/她的「学生管理」权限（请先把另一个人设成超级管理员）',
        );
      }
    }
  }

  const updatedData = {
    ...(input.name ? { name: input.name } : {}),
    ...(input.nickname !== undefined ? { nickname: input.nickname?.trim() || null } : {}),
    ...(input.groupId !== undefined ? { groupId: input.groupId } : {}),
    ...(input.isTeacher !== undefined ? { isTeacher: input.isTeacher } : {}),
    ...(input.subject !== undefined ? { subject: input.subject } : {}),
    ...(input.roles !== undefined || input.role !== undefined
      ? { roles: nextRoles, role: primaryRole(nextRoles) }
      : {}),
    ...(input.permissions !== undefined ? { permissions: serializePermissions(input.permissions) } : {}),
    ...(input.deniedPermissions !== undefined
      ? { deniedPermissions: serializePermissions(input.deniedPermissions) }
      : {}),
  };

  // 2026-12-02：改「所属小组」时积分跟着人走（新组加上、旧组减掉）。
  // 只换到**另一个真实小组**才搬；设成「未分组」（null）时不搬，免得分数凭空消失。
  const movedToOtherGroup =
    input.groupId !== undefined && input.groupId !== null && input.groupId !== target.groupId;

  const updated = movedToOtherGroup
    ? await prisma.$transaction(async (tx) => {
        const row = await tx.user.update({
          where: { id },
          data: updatedData,
          include: { group: { select: { id: true, name: true } } },
        });
        await claimUnarchivedScores(tx, id, input.groupId as number);
        return row;
      })
    : await prisma.user.update({
        where: { id },
        data: updatedData,
        include: { group: { select: { id: true, name: true } } },
      });

  return toAccountRow(updated, null);
};

/**
 * 删除账号（会连同该学生的积分记录、通知一起删除；
 * 如果是组长，小组的组长位置会自动清空）
 */
export const deleteStudent = async (id: number, requesterId: number, requester?: RequesterContext) => {
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw ApiError.notFound('该账号不存在');

  assertAccountAccess(requester, target, target.isTeacher);
  assertCanTouchTarget(requester, target);

  if (target.id === requesterId) {
    throw ApiError.badRequest('不能删除当前登录的账号');
  }
  if (resolveRoles(target).includes(UserRole.SUPER_ADMIN)) {
    const adminCount = await countSuperAdmins();
    if (adminCount <= 1) throw ApiError.badRequest('至少保留一个管理员账号');
  }

  await prisma.user.delete({ where: { id } });
  return { id: target.id, name: target.name, studentId: target.studentId };
};

/**
 * 批量删除账号（2026-10-16 新增，给「学生管理 → 批量删除」用）。
 *
 * 逐个走 `deleteStudent`，所以「不能删自己 / 至少留一个超管 / 老师账号要超管」这些规则一律照旧；
 * 删不掉的不报错，放进 `skipped` 带原因返回，由前端提示（避免一个删不了就整批失败）。
 */
export const deleteStudents = async (ids: number[], requesterId: number, requester?: RequesterContext) => {
  const unique = [...new Set(ids)];
  const targets = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  const nameOf = (id: number) => targets.find((row) => row.id === id)?.name ?? null;

  const removed: { id: number; name: string; studentId: string }[] = [];
  const skipped: { id: number; name: string | null; reason: string }[] = [];

  for (const id of unique) {
    try {
      // eslint-disable-next-line no-await-in-loop
      removed.push(await deleteStudent(id, requesterId, requester));
    } catch (err) {
      skipped.push({ id, name: nameOf(id), reason: err instanceof Error ? err.message : '删除失败' });
    }
  }

  return { removedCount: removed.length, removed, skipped };
};

/**
 * 重置某个账号的密码（默认 123456）。
 * 同时把登录版本号 +1：对方如果还登录着，会被踢下线，必须用新密码重新登录。
 */
export const resetStudentPassword = async (
  id: number,
  newPassword: string,
  requester?: RequesterContext,
) => {
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw ApiError.notFound('该账号不存在');

  assertAccountAccess(requester, target, target.isTeacher);
  assertCanTouchTarget(requester, target);

  const password = newPassword?.trim() || DEFAULT_STUDENT_PASSWORD;
  if (password.length < 6) throw ApiError.badRequest('密码至少 6 位');
  if (password.length > 64) throw ApiError.badRequest('密码太长了（最多 64 位）');

  await prisma.user.update({
    where: { id },
    data: {
      password: await bcrypt.hash(password, 10),
      sessionVersion: { increment: 1 },
    },
  });
  kickUserSockets(id);

  return { id, name: target.name, studentId: target.studentId, defaultPassword: password };
};
