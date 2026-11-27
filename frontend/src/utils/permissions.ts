import type { UserRole } from '../types';

/**
 * 权限（能力）清单 —— 与后端 backend/src/utils/permissions.ts 保持一致。
 * 角色决定默认权限，管理员还可以再给某个人单独勾选「额外权限」。
 *
 * 公告类权限分成了三项（普通 / 重要 / 值日），界面上归在一个可展开的父项「公告管理」下。
 * 作业布置权限分成了「全部科目 + 9 个科目」（2026-09-21 新增），归在父项「作业布置」下。
 */

/** 同一类权限分组显示：界面上是一个可展开的父项，展开后逐项勾选 */
export const CAPABILITY_GROUPS: { key: string; label: string; description: string; selectAllLabel?: string }[] = [
  {
    key: 'announcement',
    label: '公告管理',
    description: '发布 / 编辑 / 删除公告；展开后可单独勾选「普通公告 / 重要公告 / 值日公告」',
    // 2026-10-18（站长要）：像「作业布置（全部科目）」一样，给个一键全勾的选项
    selectAllLabel: '全部类型公告',
  },
  {
    key: 'homework',
    label: '作业布置',
    description: '按科目分配作业权限：可以「全部科目」一起给，也可以只给某一科（例如「语文作业布置」）',
  },
];

/**
 * 可以布置作业的 9 个科目（与后端、常量的科目代码保持一致，不含「其他」）。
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

export const HOMEWORK_SUBJECT_LABELS: Record<string, string> = {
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

/** 能不能布置某一科的作业（「全部科目」权限 = 9 科都能） */
export const canManageHomeworkSubject = (
  capabilities: string[] | undefined,
  subject: string,
): boolean => {
  const caps = capabilities ?? [];
  if (caps.includes('homework:manage')) return true;
  return caps.includes(homeworkCapability(subject));
};

/** 有没有任何一个科目的作业布置权限（决定「作业布置」菜单是否显示） */
export const canManageAnyHomework = (capabilities: string[] | undefined): boolean =>
  (capabilities ?? []).some((cap) => cap === 'homework:manage' || cap.startsWith('homework:manage:'));

/** 有作业布置权限的科目（没权限就是空数组） */
export const allowedHomeworkSubjects = (capabilities: string[] | undefined): string[] =>
  HOMEWORK_SUBJECT_CODES.filter((code) => canManageHomeworkSubject(capabilities, code));

export const CAPABILITY_INFO: Record<
  string,
  { label: string; description: string; group?: string }
> = {
  'score:manage': { label: '积分管理', description: '加分、减分、撤销积分、结算本周积分' },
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
  'duty:manage': { label: '值日安排', description: '编辑本周值日安排、设置轮换顺序' },
  'feedback:manage': { label: '反馈处理', description: '查看、回复、处理同学们的反馈与积分申诉' },
  'student:manage': { label: '学生管理', description: '修改学生资料、重置密码、删除账号' },
  'group:manage': { label: '小组管理', description: '新建 / 删除小组、添加或移出成员' },
  'group:rename': {
    label: '修改本组组名 / 头像',
    description: '只能改自己所在小组的组名和头像（小组长用）',
  },
  'student:import': { label: '导入学生名单', description: '批量导入学生名单（会创建学生账号）' },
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

export interface CapabilityItem {
  key: string;
  text: string;
  description: string;
  /** 归属的分组（没有就不显示父项） */
  group?: string;
}

/** 全部权限项（扁平），顺序与 CAPABILITY_INFO 一致 */
export const CAPABILITY_ITEMS: CapabilityItem[] = ALL_CAPABILITIES.map((key) => ({
  key,
  text: CAPABILITY_INFO[key].label,
  description: CAPABILITY_INFO[key].description,
  group: CAPABILITY_INFO[key].group,
}));

/** 不属于任何分组的权限（直接平铺显示） */
export const UNGROUPED_CAPABILITIES = CAPABILITY_ITEMS.filter((item) => !item.group);

/** 分组 + 组内的权限项（用于「公告管理 ▸ 普通公告 / 重要公告 / 值日公告」这种可展开结构） */
export const CAPABILITY_GROUP_ITEMS = CAPABILITY_GROUPS.map((group) => ({
  ...group,
  items: CAPABILITY_ITEMS.filter((item) => item.group === group.key),
}));

/** 兼容旧代码：等价于 CAPABILITY_ITEMS */
export const CAPABILITY_OPTIONS = CAPABILITY_ITEMS;

/** 某项权限属于哪个分组 */
export const capabilityGroup = (capability: string): string | undefined =>
  CAPABILITY_INFO[capability]?.group;

/** 角色名称 + 说明（也会显示在「权限说明」里） */
export const ROLE_OPTIONS: { key: UserRole; text: string; description: string }[] = [
  {
    key: 'SUPER_ADMIN',
    text: '超级管理员（服主 / 班主任）',
    description: '网站内所有数据都能修改：学生、小组、积分、公告、作业布置、值日、反馈。',
  },
  {
    key: 'ADMIN',
    text: '普通管理员（班长）',
    description: '负责发公告（普通 / 重要 / 值日）、排值日，能改自己所在小组的组名和头像。',
  },
  {
    key: 'SCORER',
    text: '积分员',
    description: '只负责小组加减分：加分、减分、撤销、结算；其他都不能动。',
  },
  {
    key: 'SUBJECT_REP_CHINESE',
    text: '语文课代表',
    description: '只能布置 / 修改语文作业，其它科目看不到也改不了。',
  },
  {
    key: 'SUBJECT_REP_MATH',
    text: '数学课代表',
    description: '只能布置 / 修改数学作业。',
  },
  {
    key: 'SUBJECT_REP_ENGLISH',
    text: '英语课代表',
    description: '只能布置 / 修改英语作业。',
  },
  {
    key: 'SUBJECT_REP_POLITICS',
    text: '政治课代表',
    description: '只能布置 / 修改政治作业。',
  },
  {
    key: 'SUBJECT_REP_HISTORY',
    text: '历史课代表',
    description: '只能布置 / 修改历史作业。',
  },
  {
    key: 'SUBJECT_REP_GEOGRAPHY',
    text: '地理课代表',
    description: '只能布置 / 修改地理作业。',
  },
  {
    key: 'SUBJECT_REP_PHYSICS',
    text: '物理课代表',
    description: '只能布置 / 修改物理作业。',
  },
  {
    key: 'SUBJECT_REP_CHEMISTRY',
    text: '化学课代表',
    description: '只能布置 / 修改化学作业。',
  },
  {
    key: 'SUBJECT_REP_BIOLOGY',
    text: '生物课代表',
    description: '只能布置 / 修改生物作业。',
  },
  {
    key: 'DUTY_MANAGER',
    text: '值日安排人员',
    description: '负责值日：排本周值日安排、设置轮换顺序，并发布值日公告。',
  },
  {
    key: 'GROUP_ADMIN',
    text: '小组长',
    description: '只能修改自己所在小组的组名和头像，其余只读。可以和其他身份同时拥有。',
  },
  { key: 'USER', text: '学生', description: '只读：可以看排行榜、公告和值日安排，但不能做任何修改。' },
];

/** 9 个科目课代表的身份（隶属在「课代表」这个父项下） */
export const SUBJECT_REP_ROLES: UserRole[] = HOMEWORK_SUBJECT_CODES.map((code) =>
  subjectRepRole(code),
);

/** 是不是「XX课代表」这种科目身份 */
export const isSubjectRepRole = (role: UserRole): boolean =>
  String(role).startsWith('SUBJECT_REP_');

/**
 * 身份的「父项」分组：界面上是一个可展开的大项（和权限里的「公告管理 / 作业布置」一个样式），
 * 展开后才是里面逐项的身份。
 * 目前只有一组：
 *   「课代表」→ 语文 / 数学 / 英语 / 政治 / 历史 / 地理 / 物理 / 化学 / 生物课代表（9 个）
 */
export interface RoleGroup {
  key: string;
  /** 学生版名称 */
  text: string;
  /** 教师版名称（教师管理页用） */
  teacherText: string;
  description: string;
  roles: UserRole[];
  /** 该分组里的「一键全勾」（2026-10-18 站长要）：如「全科课代表」 */
  selectAllLabel?: string;
}

export const ROLE_GROUPS: RoleGroup[] = [
  {
    key: 'representative',
    text: '课代表',
    teacherText: '作业管理（按科目）',
    description:
      '课代表按科目细分：勾上哪几科，他就能布置 / 修改哪几科的作业（可以同时勾好几科，也可以勾「全部科目」）。',
    roles: SUBJECT_REP_ROLES,
    // 2026-10-18（站长要）：一键勾上 9 科课代表
    selectAllLabel: '全科课代表',
  },
];

/** 这个身份是不是归属在某个父项下面（是的话就不平铺显示） */
export const isGroupedRole = (role: UserRole): boolean =>
  ROLE_GROUPS.some((group) => group.roles.includes(role));

/** 取父项名称：teacher=true 时用教师版说法 */
export const roleGroupText = (group: RoleGroup, teacher = false): string =>
  teacher ? group.teacherText : group.text;

/**
 * 「教师管理」里的身份名称：权限完全沿用学生那一套，
 * 只是换成更适合老师的说法（老师不可能被叫「积分员 / 课代表 / 小组长」）。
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

/** 教师版身份的一句话说明 */
export const TEACHER_ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  SUPER_ADMIN: '全部功能都能用：学生 / 老师账号、小组、积分、公告、作业布置、值日、反馈。',
  ADMIN: '协助管理：发公告（普通 / 重要 / 值日）、排值日，能改自己所在小组的组名和头像。',
  SCORER: '只负责加减分：加分、减分、撤销、结算，其他都不能动。',
  ANNOUNCER: '只负责发公告：普通公告和重要公告，并能布置全部 9 科作业。',
  SUBJECT_REP_CHINESE: '只负责语文作业的布置 / 修改。',
  SUBJECT_REP_MATH: '只负责数学作业的布置 / 修改。',
  SUBJECT_REP_ENGLISH: '只负责英语作业的布置 / 修改。',
  SUBJECT_REP_POLITICS: '只负责政治作业的布置 / 修改。',
  SUBJECT_REP_HISTORY: '只负责历史作业的布置 / 修改。',
  SUBJECT_REP_GEOGRAPHY: '只负责地理作业的布置 / 修改。',
  SUBJECT_REP_PHYSICS: '只负责物理作业的布置 / 修改。',
  SUBJECT_REP_CHEMISTRY: '只负责化学作业的布置 / 修改。',
  SUBJECT_REP_BIOLOGY: '只负责生物作业的布置 / 修改。',
  DUTY_MANAGER: '只负责值日：排本周值日、设置轮换顺序，并发布值日公告。',
  GROUP_ADMIN: '只能改自己所在小组的组名和头像，其余只读。',
  USER: '只读：能看排行榜、公告、值日安排和班级情况，不能做任何修改。',
};

/** 教师管理页 / 新建用户弹窗里用的身份清单（顺序取自 ROLE_PRIORITY，单一来源） */
export const TEACHER_ROLE_OPTIONS: { key: UserRole; text: string; description: string }[] = (
  [
    'SUPER_ADMIN',
    'ADMIN',
    'SCORER',
    'DUTY_MANAGER',
    'GROUP_ADMIN',
    'USER',
  ] as UserRole[]
).map((key) => ({
  key,
  text: TEACHER_ROLE_LABELS[key],
  description: TEACHER_ROLE_DESCRIPTIONS[key],
}));

/** 取身份名称：teacher=true 时用教师版说法 */
export const roleLabelIn = (role: UserRole, teacher = false): string =>
  teacher ? TEACHER_ROLE_LABELS[role] ?? role : roleLabel(role);

/** 多个身份的名称（教师版） */
export const teacherRoleLabels = (roles: UserRole[]): string =>
  roles.map((role) => roleLabelIn(role, true)).join('、');

/**
 * 已从界面上撤下来的老身份（保留兼容，但不在勾选列表里出现）。
 * 目前只有 ANNOUNCER（原来的通用「课代表」，2026-09-21 已按科目拆成 9 个科目课代表）。
 * 万一行里还存着这个身份，名字照样能显示出来，不会变成英文代码。
 */
export const LEGACY_ROLE_LABELS: Partial<Record<UserRole, string>> = {
  ANNOUNCER: '课代表（全部科目 · 旧身份）',
};

export const LEGACY_ROLE_DESCRIPTIONS: Partial<Record<UserRole, string>> = {
  ANNOUNCER: '旧版的通用课代表：普通 / 重要公告 + 全部 9 科作业。现在请改用「课代表」下面的 9 个科目课代表。',
};

export const roleLabel = (role: UserRole): string =>
  ROLE_OPTIONS.find((item) => item.key === role)?.text ?? LEGACY_ROLE_LABELS[role] ?? role;

export const roleDescription = (role: UserRole): string =>
  ROLE_OPTIONS.find((item) => item.key === role)?.description ?? LEGACY_ROLE_DESCRIPTIONS[role] ?? '';

/** 各角色的默认权限（与后端 backend/src/utils/permissions.ts 保持一致） */
export const ROLE_DEFAULT_CAPABILITIES: Record<UserRole, string[]> = {
  SUPER_ADMIN: ALL_CAPABILITIES,
  ADMIN: [
    'announcement:normal',
    'announcement:important',
    'announcement:duty',
    'duty:manage',
    'group:rename',
  ],
  SCORER: ['score:manage'],
  // 2026-09-21：课代表（通用）能布置全部 9 科作业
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

export const defaultCapabilities = (role: UserRole): string[] => ROLE_DEFAULT_CAPABILITIES[role] ?? [];

/** 身份优先级（高 → 低）：显示顺序、以及谁算「管理员」 */
export const ROLE_PRIORITY: UserRole[] = [
  'SUPER_ADMIN',
  'ADMIN',
  'SCORER',
  'ANNOUNCER',
  'SUBJECT_REP_CHINESE',
  'SUBJECT_REP_MATH',
  'SUBJECT_REP_ENGLISH',
  'SUBJECT_REP_POLITICS',
  'SUBJECT_REP_HISTORY',
  'SUBJECT_REP_GEOGRAPHY',
  'SUBJECT_REP_PHYSICS',
  'SUBJECT_REP_CHEMISTRY',
  'SUBJECT_REP_BIOLOGY',
  'DUTY_MANAGER',
  'GROUP_ADMIN',
  'USER',
];

/**
 * 把「主身份 role + 全部身份 roles」合并成一份完整身份清单。
 * 老数据（roles 为空）会退化成只有 role，行为和以前一样。
 */
export const resolveRoles = (
  user?: { role?: UserRole; roles?: UserRole[] | null } | null,
): UserRole[] => {
  const set = new Set<UserRole>();
  if (user?.role) set.add(user.role);
  (user?.roles ?? []).forEach((role) => set.add(role));
  if (set.size === 0) set.add('USER');
  return ROLE_PRIORITY.filter((role) => set.has(role));
};

/** 「超级管理员、小组长」这样的身份文字（可多个） */
export const roleLabels = (roles: UserRole[]): string => roles.map(roleLabel).join('、');

/** 多个身份的默认权限之并集 */
export const defaultCapabilitiesForRoles = (roles: UserRole[]): string[] =>
  Array.from(new Set(roles.flatMap((role) => defaultCapabilities(role))));

/**
 * 「作业布置（全部科目）」勾上时，9 个单科**等于是被它包含了**。
 * 后端就是这个口径（`canManageHomeworkSubject`：有 `homework:manage` 就任何一科都能发），
 * 所以界面上要跟着联动：勾了「全部科目」，下面 9 个单科一起亮（只读）。
 * 2026-10-16 新增（站长要求）。
 */
export const ALL_HOMEWORK_CAPABILITY = 'homework:manage';

export const isHomeworkSubjectCapability = (key: string): boolean =>
  key.startsWith('homework:manage:');

/** 这一项**实际生效**吗：自己勾了，或者被「全部科目」包含了 */
export const isCapabilityEffectivelyOn = (key: string, permissions: string[]): boolean =>
  permissions.includes(key) ||
  (isHomeworkSubjectCapability(key) && permissions.includes(ALL_HOMEWORK_CAPABILITY));

/** 这一项是「自己没勾、但被全部科目包含」的只读派生项吗 */
export const isCapabilityDerived = (key: string, permissions: string[]): boolean =>
  !permissions.includes(key) && isCapabilityEffectivelyOn(key, permissions);

/**
 * 勾 / 取消「作业布置」里某一科时的处理（2026-10-18 站长要「自由勾选」）：
 *   · 没勾「全部科目」→ 就正常增删这一科；
 *   · 勾着「全部科目」时**也能取消某一科** —— 取消的一瞬把「全部科目」拆开，
 *     变成「除了这一科，其它 8 科都单独勾上」，语义仍然是「他不能布置这一科」。
 */
export const toggleHomeworkSubject = (
  permissions: string[],
  key: string,
  next: boolean,
): string[] => {
  if (!isHomeworkSubjectCapability(key)) {
    return next
      ? Array.from(new Set([...permissions, key]))
      : permissions.filter((item) => item !== key);
  }
  const hasAll = permissions.includes(ALL_HOMEWORK_CAPABILITY);
  if (!hasAll) {
    return next
      ? Array.from(new Set([...permissions, key]))
      : permissions.filter((item) => item !== key);
  }
  if (next) return permissions; // 「全部科目」已经包含它，不必重复加
  const others = HOMEWORK_SUBJECT_CODES.map((code) => `homework:manage:${code}`).filter(
    (item) => item !== key,
  );
  return Array.from(
    new Set([
      ...permissions.filter(
        (item) => item !== ALL_HOMEWORK_CAPABILITY && !isHomeworkSubjectCapability(item),
      ),
      ...others,
    ]),
  );
};
