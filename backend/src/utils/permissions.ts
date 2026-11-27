import { UserRole } from '@prisma/client';

/**
 * 权限（能力）清单：一个「权限」= 能做一类事。
 * 角色决定了默认拥有哪些权限；管理员还可以在「学生管理 → 改资料」里
 * 给某个人单独勾选「额外权限」，实现灵活授权。
 *
 * 身份可以同时拥有多个（比如「小组长 + 超级管理员」），
 * 最终权限 = 所有身份的默认权限之并集 + 额外勾选 - 被取消的。
 *
 * ⚠️ 本文件与 frontend/src/utils/permissions.ts 必须保持一致（两边的能力码一字不差）。
 */

/** 同一类权限可以分组显示：界面上是一个可展开的父项，展开后逐项勾选 */
export const CAPABILITY_GROUPS: { key: string; label: string; description: string }[] = [
  {
    key: 'announcement',
    label: '公告管理',
    description: '发布 / 编辑 / 删除公告；展开后可单独勾选「普通公告 / 重要公告 / 值日公告」',
  },
  {
    key: 'homework',
    label: '作业布置',
    description: '按科目分配作业权限：可以「全部科目」一起给，也可以只给某一科（例如「语文作业布置」）',
  },
];

/**
 * 可以布置作业的 9 个科目（与 homeworkService.HOMEWORK_SUBJECTS、
 * constants.TEACHER_SUBJECT_LABEL 保持一致，不含「其他」）。
 * 放在这里当唯一来源，是因为「权限码」和「科目」是一一对应的。
 */
export const HOMEWORK_SUBJECT_CODES = [
  'CHINESE',
  'MATH',
  'ENGLISH',
  'POLITICS',
  'HISTORY',
  'GEOGRAPHY',
  'PHYSICS',
  'CHEMISTRY',
  'BIOLOGY',
] as const;

export type HomeworkSubjectCode = (typeof HOMEWORK_SUBJECT_CODES)[number];

export const HOMEWORK_SUBJECT_LABELS: Record<HomeworkSubjectCode, string> = {
  CHINESE: '语文',
  MATH: '数学',
  ENGLISH: '英语',
  POLITICS: '政治',
  HISTORY: '历史',
  GEOGRAPHY: '地理',
  PHYSICS: '物理',
  CHEMISTRY: '化学',
  BIOLOGY: '生物',
};

/** 某一科的作业布置权限码，例如 homework:manage:CHINESE */
export const homeworkCapability = (subject: string): string => `homework:manage:${subject}`;

/** 某一科对应的「课代表」身份，例如 SUBJECT_REP_CHINESE */
export const subjectRepRole = (subject: string): UserRole => `SUBJECT_REP_${subject}` as UserRole;

/**
 * 能不能布置某一科的作业：
 *   · 「作业布置（全部科目）」→ 9 科都能
 *   · 「语文作业布置」这种单科权限 → 只能那一科
 */
export const canManageHomeworkSubject = (
  capabilities: string[] | undefined,
  subject: string,
): boolean => {
  const caps = capabilities ?? [];
  if (caps.includes('homework:manage')) return true;
  return caps.includes(homeworkCapability(subject));
};

/** 有没有任何一个科目的作业布置权限（决定「作业布置」菜单 / 页面是否显示） */
export const canManageAnyHomework = (capabilities: string[] | undefined): boolean =>
  (capabilities ?? []).some((cap) => cap === 'homework:manage' || cap.startsWith('homework:manage:'));

export const CAPABILITY_INFO: Record<
  string,
  { label: string; description: string; group?: string }
> = {
  'score:manage': {
    label: '积分管理',
    description: '加分、减分、撤销积分、结算本周积分',
  },
  'rollcall:use': {
    label: '随机点名',
    description: '使用「随机点名」页抽人（2026-09 起默认只给超级管理员，需要的话可单独授权）',
  },
  // —— 公告管理（三项，界面上归在 CAPABILITY_GROUPS 的 announcement 组里）——
  'announcement:normal': {
    label: '普通公告',
    description: '发布普通公告：进公告栏 + 一条普通小提醒，不重点提示、不打扰全班',
    group: 'announcement',
  },
  'announcement:important': {
    label: '重要公告',
    description: '发布重要公告：会给全班推送通知并弹红色提醒，请省着用',
    group: 'announcement',
  },
  'announcement:duty': {
    label: '值日公告',
    description: '发布值日公告（排值日时通常一起发，会自动带上三行值日要求）',
    group: 'announcement',
  },
  'homework:manage': {
    label: '作业布置（全部科目）',
    description: '使用「作业布置」页，9 个科目都能布置 / 修改',
    group: 'homework',
  },
  'duty:manage': {
    label: '值日安排',
    description: '编辑本周值日安排、设置轮换顺序',
  },
  'feedback:manage': {
    label: '反馈处理',
    description: '查看、回复、处理同学们的反馈与积分申诉',
  },
  'student:manage': {
    label: '学生管理',
    description: '修改学生资料、重置密码、删除账号',
  },
  'group:manage': {
    label: '小组管理',
    description: '新建 / 删除小组、添加或移出成员',
  },
  'group:rename': {
    label: '修改本组组名 / 头像',
    description: '只能改自己所在小组的组名和头像（小组长用）',
  },
  'student:import': {
    label: '导入学生名单',
    description: '批量导入学生名单（会创建学生账号）',
  },
  'notification:clear': {
    label: '清空全部通知',
    description: '一键清空班级所有人的通知记录（危险操作，一般只给服主 / 班主任）',
  },
  // —— 自习室（2026-11-27 新增）——
  'study:moderate': {
    label: '自习室管理',
    description: '在自习室撤回 / 删除任何人的发言、禁言（封号）与解封；默认只给服主',
  },
};

// —— 9 个科目的作业布置权限（2026-09-21 新增）——
// 例：给「语文课代表」只勾「语文作业布置」，他就只能布置 / 修改语文作业。
HOMEWORK_SUBJECT_CODES.forEach((code) => {
  CAPABILITY_INFO[homeworkCapability(code)] = {
    label: `${HOMEWORK_SUBJECT_LABELS[code]}作业布置`,
    description: `只能布置 / 修改${HOMEWORK_SUBJECT_LABELS[code]}作业（其它科目看不到、也发不了）`,
    group: 'homework',
  };
});

export const ALL_CAPABILITIES = Object.keys(CAPABILITY_INFO);

/** 某项权限属于哪个分组（没有分组就返回 undefined） */
export const capabilityGroup = (capability: string): string | undefined =>
  CAPABILITY_INFO[capability]?.group;

/**
 * 老版本的能力码 → 新能力码。
 * 2026-09 把「公告管理」拆成了三项，老数据里可能还存着 `announcement:all`，
 * 读的时候自动展开成三项，保证升级后老授权不丢。
 * 写入数据库时只会写新码（serializePermissions 会过滤掉老码）。
 */
export const LEGACY_CAPABILITY_ALIASES: Record<string, string[]> = {
  'announcement:all': ['announcement:normal', 'announcement:important', 'announcement:duty'],
};

/** 把老码展开成新码（其它代码原样保留） */
const expandLegacy = (list: string[]): string[] =>
  list.flatMap((item) => LEGACY_CAPABILITY_ALIASES[item] ?? [item]);

const isValidCode = (item: string): boolean =>
  ALL_CAPABILITIES.includes(item) || Object.prototype.hasOwnProperty.call(LEGACY_CAPABILITY_ALIASES, item);

/**
 * 「教师管理」里的身份名称。
 * 权限（能力码）完全沿袭学生那一套，只是换成更适合老师的说法：
 * 老师不可能被叫「积分员 / 课代表 / 小组长」，所以统一叫「XX管理员」。
 */
export const TEACHER_ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: '超级管理员（服主 / 班主任）',
  ADMIN: '管理员（协助管理）',
  SCORER: '积分管理员',
  ANNOUNCER: '公告管理员',
  SUBJECT_REP_CHINESE: '语文作业管理',
  SUBJECT_REP_MATH: '数学作业管理',
  SUBJECT_REP_ENGLISH: '英语作业管理',
  SUBJECT_REP_POLITICS: '政治作业管理',
  SUBJECT_REP_HISTORY: '历史作业管理',
  SUBJECT_REP_GEOGRAPHY: '地理作业管理',
  SUBJECT_REP_PHYSICS: '物理作业管理',
  SUBJECT_REP_CHEMISTRY: '化学作业管理',
  SUBJECT_REP_BIOLOGY: '生物作业管理',
  DUTY_MANAGER: '值日管理员',
  GROUP_ADMIN: '小组管理员',
  USER: '只读用户',
};

/** 角色名称（给界面显示用） */
export const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: '超级管理员（服主 / 班主任）',
  ADMIN: '普通管理员（班长）',
  SCORER: '积分员',
  ANNOUNCER: '课代表（全部科目）',
  SUBJECT_REP_CHINESE: '语文课代表',
  SUBJECT_REP_MATH: '数学课代表',
  SUBJECT_REP_ENGLISH: '英语课代表',
  SUBJECT_REP_POLITICS: '政治课代表',
  SUBJECT_REP_HISTORY: '历史课代表',
  SUBJECT_REP_GEOGRAPHY: '地理课代表',
  SUBJECT_REP_PHYSICS: '物理课代表',
  SUBJECT_REP_CHEMISTRY: '化学课代表',
  SUBJECT_REP_BIOLOGY: '生物课代表',
  DUTY_MANAGER: '值日安排人员',
  GROUP_ADMIN: '小组长',
  USER: '学生',
};

/** 每个角色一句话说明（会显示在权限说明里） */
export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  SUPER_ADMIN: '网站内所有数据都能修改：学生、小组、积分、公告、作业布置、值日、反馈。',
  ADMIN: '负责发公告（普通 / 重要 / 值日）、排值日，能改自己所在小组的组名和头像。',
  SCORER: '只负责小组加减分：加分、减分、撤销、结算；其他都不能动。',
  // ⚠️ 2026-09-21：这个身份已从界面上撤下来（课代表按科目细分成了 9 个科目身份）。
  // 保留它是为了兼容老数据和老权限映射，不要再往界面上加回去了（界面列表见 frontend 的 ROLE_OPTIONS）。
  ANNOUNCER: '（已从界面隐藏的旧身份）通用课代表：普通 / 重要公告 + 全部 9 科作业。',
  SUBJECT_REP_CHINESE: '语文课代表：只能布置 / 修改语文作业，其它科目看不到也改不了。',
  SUBJECT_REP_MATH: '数学课代表：只能布置 / 修改数学作业。',
  SUBJECT_REP_ENGLISH: '英语课代表：只能布置 / 修改英语作业。',
  SUBJECT_REP_POLITICS: '政治课代表：只能布置 / 修改政治作业。',
  SUBJECT_REP_HISTORY: '历史课代表：只能布置 / 修改历史作业。',
  SUBJECT_REP_GEOGRAPHY: '地理课代表：只能布置 / 修改地理作业。',
  SUBJECT_REP_PHYSICS: '物理课代表：只能布置 / 修改物理作业。',
  SUBJECT_REP_CHEMISTRY: '化学课代表：只能布置 / 修改化学作业。',
  SUBJECT_REP_BIOLOGY: '生物课代表：只能布置 / 修改生物作业。',
  DUTY_MANAGER: '负责值日：排本周值日安排、设置轮换顺序，并发布值日公告。',
  GROUP_ADMIN: '只能修改自己所在小组的组名和头像，其余只读。可以和其他身份同时拥有。',
  USER: '只读：可以看排行榜、公告和值日安排，但不能做任何修改。',
};

/** 身份优先级（高 → 低）：用来决定「主身份」，以及谁是管理员 */
export const ROLE_PRIORITY: UserRole[] = [
  UserRole.SUPER_ADMIN,
  UserRole.ADMIN,
  UserRole.SCORER,
  UserRole.ANNOUNCER,
  UserRole.SUBJECT_REP_CHINESE,
  UserRole.SUBJECT_REP_MATH,
  UserRole.SUBJECT_REP_ENGLISH,
  UserRole.SUBJECT_REP_POLITICS,
  UserRole.SUBJECT_REP_HISTORY,
  UserRole.SUBJECT_REP_GEOGRAPHY,
  UserRole.SUBJECT_REP_PHYSICS,
  UserRole.SUBJECT_REP_CHEMISTRY,
  UserRole.SUBJECT_REP_BIOLOGY,
  UserRole.DUTY_MANAGER,
  UserRole.GROUP_ADMIN,
  UserRole.USER,
];

/** 角色的默认权限 */
export const ROLE_CAPABILITIES: Record<UserRole, string[]> = {
  SUPER_ADMIN: ALL_CAPABILITIES,
  ADMIN: [
    'announcement:normal',
    'announcement:important',
    'announcement:duty',
    'duty:manage',
    'group:rename',
  ],
  SCORER: ['score:manage'],
  // 2026-09-21：课代表（通用）能发普通 / 重要公告，并且能布置全部 9 科作业
  ANNOUNCER: ['announcement:normal', 'announcement:important', 'homework:manage'],
  // 9 个科目课代表：各自只有自己那一科的作业布置权限
  SUBJECT_REP_CHINESE: [homeworkCapability('CHINESE')],
  SUBJECT_REP_MATH: [homeworkCapability('MATH')],
  SUBJECT_REP_ENGLISH: [homeworkCapability('ENGLISH')],
  SUBJECT_REP_POLITICS: [homeworkCapability('POLITICS')],
  SUBJECT_REP_HISTORY: [homeworkCapability('HISTORY')],
  SUBJECT_REP_GEOGRAPHY: [homeworkCapability('GEOGRAPHY')],
  SUBJECT_REP_PHYSICS: [homeworkCapability('PHYSICS')],
  SUBJECT_REP_CHEMISTRY: [homeworkCapability('CHEMISTRY')],
  SUBJECT_REP_BIOLOGY: [homeworkCapability('BIOLOGY')],
  DUTY_MANAGER: ['duty:manage', 'announcement:duty'],
  GROUP_ADMIN: ['group:rename'],
  USER: [],
};

/** 只带身份信息的最小结构（User 记录 / JWT / 前端传参都能满足） */
export type RoleHolder = { role: UserRole; roles?: UserRole[] | null };

const isUserRole = (value: unknown): value is UserRole =>
  typeof value === 'string' && (ROLE_PRIORITY as string[]).includes(value);

/** 清洗前端传来的身份清单：去重、去掉无效值，并保证至少有一个身份 */
export const normalizeRoles = (input?: (UserRole | string)[] | null): UserRole[] => {
  const set = new Set<UserRole>();
  (input ?? []).forEach((item) => {
    if (isUserRole(item)) set.add(item);
  });
  if (set.size === 0) set.add(UserRole.USER);
  return ROLE_PRIORITY.filter((role) => set.has(role));
};

/**
 * 把「主身份 role + 附加身份 roles」合并成一份完整的身份清单。
 * 老数据（roles 为空）会自动退化成只有 role，行为与以前完全一致。
 */
export const resolveRoles = (user: RoleHolder): UserRole[] => {
  const set = new Set<UserRole>();
  if (isUserRole(user.role)) set.add(user.role);
  (user.roles ?? []).forEach((role) => {
    if (isUserRole(role)) set.add(role);
  });
  if (set.size === 0) set.add(UserRole.USER);
  return ROLE_PRIORITY.filter((role) => set.has(role));
};

/** 主身份 = 身份清单里优先级最高的那个（显示用） */
export const primaryRole = (roles: UserRole[]): UserRole =>
  ROLE_PRIORITY.find((role) => roles.includes(role)) ?? UserRole.USER;

/** 是否拥有其中任意一个身份 */
export const hasRole = (user: RoleHolder, ...roles: UserRole[]): boolean =>
  resolveRoles(user).some((role) => roles.includes(role));

/** 是不是「纯学生」：只有 USER 一个身份（决定积分明细的可见范围） */
export const isPlainUser = (user: RoleHolder): boolean =>
  resolveRoles(user).every((role) => role === UserRole.USER);

/** 把数据库里存的 "a,b,c" 解析成数组（过滤无效项，并把老码展开成新码） */
export const parsePermissions = (raw?: string | null): string[] =>
  expandLegacy(
    (raw ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item && isValidCode(item)),
  );

export const serializePermissions = (list: string[]): string | null => {
  const valid = Array.from(new Set(expandLegacy(list).filter((item) => ALL_CAPABILITIES.includes(item))));
  return valid.length ? valid.join(',') : null;
};

/**
 * 某个人最终的权限 = （所有身份的默认权限之并集 + 额外勾选的权限） - 被取消的权限
 */
export const getCapabilities = (
  user: RoleHolder,
  rawPermissions?: string | null,
  rawDenied?: string | null,
): string[] => {
  const denied = parsePermissions(rawDenied);
  const roles = resolveRoles(user);
  const base = Array.from(
    new Set([
      ...roles.flatMap((role) => ROLE_CAPABILITIES[role] ?? []),
      ...parsePermissions(rawPermissions),
    ]),
  );
  return base.filter((capability) => !denied.includes(capability));
};

export const hasCapability = (
  user: RoleHolder,
  rawPermissions: string | null | undefined,
  capability: string,
  rawDenied?: string | null,
): boolean => getCapabilities(user, rawPermissions, rawDenied).includes(capability);
