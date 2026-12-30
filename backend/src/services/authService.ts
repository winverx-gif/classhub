import bcrypt from 'bcryptjs';
import { UserRole } from '@prisma/client';
import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
import { JwtPayload, signToken } from '../utils/jwt';
import { getCapabilities, primaryRole, resolveRoles } from '../utils/permissions';
import { AVATAR_MAX_DATA_URL, DEFAULT_STUDENT_PASSWORD } from '../utils/constants';
import { avatarUrlOf } from '../utils/avatar';
import { accountThrottle, ipThrottle } from '../utils/loginThrottle';
import { lookupIpLocation, normalizeIp } from '../utils/ipLocation';
import { createNotification } from './notificationService';
import { kickUserSockets } from '../socket';
import { PublicUser } from '../types';

type UserWithGroup = {
  id: number;
  name: string;
  studentId: string;
  nickname: string | null;
  avatar: string | null;
  /** 绑定的邮箱（可选，用于「忘记密码」）——老数据 / select 时可能没带上 */
  email?: string | null;
  role: UserRole;
  roles?: UserRole[] | null;
  password?: string | null;
  /** 登录版本号（单设备登录用）：每次登录 / 改密码都 +1，旧凭证立即失效 */
  sessionVersion?: number | null;
  permissions?: string | null;
  deniedPermissions?: string | null;
  groupId: number | null;
  group?: { name: string } | null;
};

export const toPublicUser = (user: UserWithGroup): PublicUser => {
  const roles = resolveRoles(user);
  return {
    id: user.id,
    name: user.name,
    studentId: user.studentId,
    nickname: user.nickname,
    // 2026-09-30 晚：不再把头像 base64 塞进响应（GIF 头像可能几 MB，/auth/me 会被拖到几 MB），
    // 只给带指纹的短地址；真正的图走 /api/avatars/:id/:指纹，能长期缓存
    avatarUrl: avatarUrlOf(user.id, user.avatar),
    email: user.email ?? null,
    usingDefaultPassword: isUsingDefaultPassword(user.password),
    role: primaryRole(roles),
    roles,
    permissions: getCapabilities(
      { role: user.role, roles: user.roles },
      user.permissions,
      user.deniedPermissions,
    ),
    groupId: user.groupId,
    groupName: user.group?.name ?? null,
  };
};

const toPayload = (user: UserWithGroup): JwtPayload => {
  const roles = resolveRoles(user);
  return {
    id: user.id,
    studentId: user.studentId,
    role: primaryRole(roles),
    roles,
    groupId: user.groupId,
    sv: user.sessionVersion ?? 0,
  };
};

const SALT_ROUNDS = 10;

/** 初始默认密码（新同学 123456、初始班主任 teacher123）——还在用就提醒改 */
const KNOWN_DEFAULT_PASSWORDS = [DEFAULT_STUDENT_PASSWORD, 'teacher123'];

export const isUsingDefaultPassword = (hash?: string | null): boolean => {
  if (!hash) return false;
  return KNOWN_DEFAULT_PASSWORDS.some((pwd) => {
    try {
      return bcrypt.compareSync(pwd, hash);
    } catch {
      return false;
    }
  });
};

/** 是否允许自助注册（部署到公网时可设为 false） */
export const isRegisterAllowed = (): boolean => process.env.ALLOW_REGISTER !== 'false';

/** 每次登录是否给本人发一条「登录提醒」重要通知（backend/.env 里 LOGIN_NOTIFY=false 可关闭） */
export const isLoginNotifyEnabled = (): boolean => process.env.LOGIN_NOTIFY !== 'false';

/**
 * 登录提醒：告诉本人「刚从一个什么地方登录了」。
 * 这是发现「有人偷登我账号」最快的方式 —— 学生看到地点不对，就会去改密码。
 *
 * 有意做成「尽力而为」：查询归属地失败、写库失败都只记日志，绝不能把登录本身搞挂。
 */
const buildLoginNotification = async (
  userId: number,
  ip?: string | null,
  countryHint?: string | null,
) => {
  if (!isLoginNotifyEnabled()) return null;
  try {
    const location = await lookupIpLocation(ip, countryHint);
    const shownIp = normalizeIp(ip) || '未知';
    const message = `你的账号刚刚在「${location.label}」登录，IP 为 ${shownIp}。若非你本人操作，建议立即更改密码，防止账号被盗。`;
    // 2026-09-30（站长第 7 条）：用 'security' 类型，前端把它弹成「账号登录提醒」卡片
    //（红色 + 盾牌图标 + 停 12 秒，比普通重要通知更醒目）
    return await createNotification(userId, message, { type: 'security' });
  } catch (err) {
    console.error('[login-notify] 登录提醒发送失败：', err);
    return null;
  }
};

export const register = async (input: {
  name: string;
  studentId: string;
  password: string;
  nickname?: string | null;
  groupId?: number | null;
}) => {
  if (!isRegisterAllowed()) {
    throw ApiError.forbidden('管理员已关闭自助注册，请联系班主任开通账号');
  }

  const exists = await prisma.user.findUnique({ where: { studentId: input.studentId } });
  if (exists) throw ApiError.conflict('该学号已注册，请直接登录或联系管理员重置密码');

  const nickname = input.nickname?.trim() || null;
  if (nickname) {
    const taken = await prisma.user.findFirst({ where: { nickname } });
    if (taken) throw ApiError.conflict('这个 ID 已经被同学用了，换一个吧');
  }

  const user = await prisma.user.create({
    data: {
      name: input.name,
      studentId: input.studentId,
      nickname,
      password: await bcrypt.hash(input.password, SALT_ROUNDS),
      role: UserRole.USER,
      roles: [UserRole.USER],
      groupId: input.groupId ?? null,
    },
    include: { group: true },
  });

  return { token: signToken(toPayload(user)), user: toPublicUser(user) };
};

/**
 * 登录：姓名 / 昵称(ID) / 学号 都可以（默认用姓名）
 * 如果班里有同名同学，就用密码来区分。
 *
 * 单设备登录：登录成功会把 sessionVersion +1，于是
 *   · 这台设备拿到的是最新凭证 → 正常工作；
 *   · 之前登录过的设备（手机 / 别的电脑）凭证版本对不上 → 下次请求就 401 掉线。
 */
export const login = async (
  identifier: string,
  password: string,
  ipKey?: string,
  countryHint?: string | null,
) => {
  const keyword = (identifier ?? '').trim();
  if (!keyword) throw ApiError.badRequest('请输入名字或 ID');

  // 同一个网络失败太多次先挡住（阈值放宽，避免学校同一个出口 IP 被误伤）
  ipThrottle.assertAllowed(ipKey);

  const candidates = await prisma.user.findMany({
    where: {
      OR: [{ studentId: keyword }, { nickname: keyword }, { name: keyword }],
    },
    include: { group: true },
  });

  if (candidates.length === 0) {
    ipThrottle.recordFailure(ipKey);
    throw ApiError.unauthorized('没有找到这个名字 / ID，检查一下有没有打错字，或找站长/班主任确认');
  }

  // 用「账号 id」计数：同一个人的姓名、ID、学号算同一把锁，防止换个写法绕过
  const accountKey = candidates.map((item) => item.id).join(',');
  accountThrottle.assertAllowed(accountKey);

  for (const candidate of candidates) {
    // eslint-disable-next-line no-await-in-loop
    if (await bcrypt.compare(password, candidate.password)) {
      accountThrottle.clear(accountKey);
      // 登录版本号 +1：本设备成为唯一在线设备，其它设备上的旧凭证立刻作废
      const sessionVersion = (candidate.sessionVersion ?? 0) + 1;
      await prisma.user.update({ where: { id: candidate.id }, data: { sessionVersion } });
      // 2026-09-30（站长第 7 条）：**先发登录提醒，再踢旧连接**。
      // 以前是先 kickUserSockets 再发通知 —— 那时候被顶号那台设备的实时连接已经断了，
      // 推送发过去也没人收得到，它只能看到「已在别处登录」。现在顺序反过来：
      // 它还连着，能立刻收到这条带 IP / 归属地的提醒（记录也会留在铃铛里）。
      const notice = await buildLoginNotification(candidate.id, ipKey, countryHint);
      // 再断开其它设备上已经建立的实时连接（它们会立刻显示「实时未连接」）
      kickUserSockets(candidate.id);
      return {
        token: signToken(toPayload({ ...candidate, sessionVersion })),
        user: toPublicUser(candidate),
        loginNotice: notice
          ? {
              id: notice.id,
              message: notice.message,
              type: notice.type,
              createdAt: notice.createdAt,
            }
          : null,
      };
    }
  }

  accountThrottle.recordFailure(accountKey);
  ipThrottle.recordFailure(ipKey);
  // 刚好达到阈值：直接告诉用户被临时锁定了，别让他继续瞎试
  accountThrottle.assertAllowed(accountKey);
  ipThrottle.assertAllowed(ipKey);

  if (candidates.length > 1) {
    throw ApiError.unauthorized('班里有多位同学叫这个名字，密码也不对——请改用学号登录，或找站长/班主任重置密码');
  }
  throw ApiError.unauthorized('密码不对，再试一次（忘了密码可以找站长/班主任重置）');
};

/** 学生自己修改昵称(ID) / 头像 */
export const updateProfile = async (
  userId: number,
  input: { nickname?: string | null; avatar?: string | null },
) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw ApiError.notFound('用户不存在');

  const data: { nickname?: string | null; avatar?: string | null } = {};

  if (input.nickname !== undefined) {
    const nickname = (input.nickname ?? '').trim();
    if (!nickname) {
      data.nickname = null;
    } else {
      if (!/^[\u4e00-\u9fa5A-Za-z0-9_-]{2,16}$/.test(nickname)) {
        throw ApiError.badRequest('ID 请填 2~16 位，只能是中文、字母、数字、下划线或短横线');
      }
      const taken = await prisma.user.findFirst({ where: { nickname, id: { not: userId } } });
      if (taken) throw ApiError.conflict('这个 ID 已经被同学用了，换一个吧');
      data.nickname = nickname;
    }
  }

  if (input.avatar !== undefined) {
    const avatar = (input.avatar ?? '').trim();
    if (!avatar) {
      data.avatar = null;
    } else if (!avatar.startsWith('data:image/')) {
      throw ApiError.badRequest('头像格式不正确，请重新选择图片');
    } else if (avatar.length > AVATAR_MAX_DATA_URL) {
      throw ApiError.badRequest('头像太大了（GIF 最大 3MB 左右），换一张小一点的图片');
    } else {
      data.avatar = avatar;
    }
  }

  const updated = await prisma.user.update({ where: { id: userId }, data, include: { group: true } });
  return toPublicUser(updated);
};

export const getMe = async (userId: number) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { group: true } });
  if (!user) throw ApiError.notFound('用户不存在');
  return toPublicUser(user);
};

/**
 * 2026-12-25：按活动自动续期。
 * 只重新签发同一张登录凭证（不改 sessionVersion，所以不会把当前设备踢下线），
 * 也不发登录提醒 / 不中断实时连接。
 */
export const refreshSession = async (userId: number) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { group: true } });
  if (!user) throw ApiError.notFound('用户不存在');
  return { token: signToken(toPayload(user)) };
};

/**
 * 学生自己改密码。
 *
 * 改完会：① 登录版本号 +1 → **其它设备上的登录全部退出**；
 *          ② 给当前这台设备换一张新凭证（返回 token），所以本机不用重新登录。
 */
export const changePassword = async (userId: number, oldPassword: string, newPassword: string) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw ApiError.notFound('用户不存在');

  const matched = await bcrypt.compare(oldPassword, user.password);
  if (!matched) throw ApiError.badRequest('原密码不正确');

  const sessionVersion = ((user as { sessionVersion?: number }).sessionVersion ?? 0) + 1;
  await prisma.user.update({
    where: { id: userId },
    data: {
      password: await bcrypt.hash(newPassword, SALT_ROUNDS),
      sessionVersion,
    },
  });
  kickUserSockets(userId);

  return {
    token: signToken(toPayload({ ...user, sessionVersion })),
  };
};

/**
 * 管理员 / 班主任重置某个学生的密码。
 * 同时把登录版本号 +1：学生那边如果还登录着，会被自动踢下线，必须用新密码重新登录。
 */
export const resetPassword = async (targetUserId: number, newPassword: string) => {
  await prisma.user.update({
    where: { id: targetUserId },
    data: {
      password: await bcrypt.hash(newPassword, SALT_ROUNDS),
      sessionVersion: { increment: 1 },
    },
  });
  kickUserSockets(targetUserId);
  return true;
};

/** 初始化超级管理员（仅当系统内没有任何用户时可用），便于首次部署 */
export const bootstrapSuperAdmin = async (input: { name: string; studentId: string; password: string }) => {
  const count = await prisma.user.count();
  if (count > 0) throw ApiError.forbidden('系统已初始化，无法再次创建初始管理员');
  const user = await prisma.user.create({
    data: {
      name: input.name,
      studentId: input.studentId,
      password: await bcrypt.hash(input.password, SALT_ROUNDS),
      role: UserRole.SUPER_ADMIN,
      roles: [UserRole.SUPER_ADMIN],
    },
    include: { group: true },
  });
  return { token: signToken(toPayload(user)), user: toPublicUser(user) };
};
