export type UserRole =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'SCORER'
  | 'ANNOUNCER'
  | 'SUBJECT_REP_CHINESE'
  | 'SUBJECT_REP_MATH'
  | 'SUBJECT_REP_ENGLISH'
  | 'SUBJECT_REP_POLITICS'
  | 'SUBJECT_REP_HISTORY'
  | 'SUBJECT_REP_GEOGRAPHY'
  | 'SUBJECT_REP_PHYSICS'
  | 'SUBJECT_REP_CHEMISTRY'
  | 'SUBJECT_REP_BIOLOGY'
  | 'DUTY_MANAGER'
  | 'GROUP_ADMIN'
  | 'USER';

export type TeacherSubject =
  | 'CHINESE'
  | 'MATH'
  | 'ENGLISH'
  | 'POLITICS'
  | 'HISTORY'
  | 'GEOGRAPHY'
  | 'PHYSICS'
  | 'CHEMISTRY'
  | 'BIOLOGY'
  | 'OTHER';

/**
 * 积分所属方面（2026-12-16 新增）：周汇总表的五列 + other（老记录 / 还没归类）。
 * 和后端 types/index.ts 的 ScoreAspect 保持一致。
 */
export type ScoreAspect = 'discipline' | 'hygiene' | 'classroom' | 'academic' | 'activity' | 'other';

export type AnnouncementType = 'normal' | 'important' | 'duty' | 'homework';

export interface User {
  id: number;
  name: string;
  studentId: string;
  /** 昵称 / ID：学生自己设置，登录时可用它代替姓名 */
  nickname?: string | null;
  /**
   * 头像地址（带指纹的短地址）：2026-09-30 深夜起 `/auth/me` 只给这个，
   * 不再返回头像 base64（GIF 头像可能几 MB，会把每次 /me 拉成几 MB）。
   */
  avatarUrl?: string | null;
  /** 头像 base64（以前的写法，现已不再返回；代码里不要依赖它） */
  avatar?: string | null;
  /** 已绑定的邮箱（可选功能）：绑了就能用邮箱验证码自己找回密码 */
  email?: string | null;
  /** 还在用初始默认密码（123456 / teacher123）——前端会提醒改掉 */
  usingDefaultPassword?: boolean;
  role: UserRole;
  /** 全部身份：可能同时是「小组长 + 超级管理员」等多个身份 */
  roles?: UserRole[];
  /** 最终拥有的权限列表（角色默认 + 额外勾选） */
  permissions?: string[];
  groupId: number | null;
  groupName?: string | null;
}

export interface AuthResponse {
  token: string;
  user: User;
  /** 登录提醒（含 IP 与归属地）：登录成功后弹一张红色卡片提醒本人 */
  loginNotice?: LoginNotice | null;
}

/** 登录提醒通知（后端每次登录都会生成一条，并随登录响应带回） */
export interface LoginNotice {
  id: number;
  message: string;
  /** 通知类型：security（账号登录提醒；2026-09-30 前是 important） */
  type: NotificationType;
  createdAt: string;
}

export interface GroupMember {
  id: number;
  name: string;
  studentId: string;
  role: UserRole;
  roles?: UserRole[];
  isLeader?: boolean;
  /** 头像地址（带指纹；2026-09-28 第 11 条：随机点名要显示成员头像） */
  avatarUrl?: string | null;
}

/** 学生管理 / 教师管理页使用的行数据 */
export interface StudentRow {
  id: number;
  name: string;
  studentId: string;
  nickname?: string | null;
  avatar?: string | null;
  /** 头像地址（带指纹、可长期缓存；2026-09-28 第 10 条：学生管理列表也显示头像） */
  avatarUrl?: string | null;
  /** 是不是老师账号：true → 出现在「教师管理」，false → 出现在「学生管理」 */
  isTeacher?: boolean;
  /** 任课科目（老师账号用） */
  subject?: TeacherSubject | null;
  subjectLabel?: string | null;
  role: UserRole;
  /** 全部身份（可多选） */
  roles?: UserRole[];
  /** 生效的权限（角色默认 + 额外勾选） */
  permissions?: string[];
  /** 额外勾选的权限（用于勾选框回显） */
  extraPermissions?: string[];
  /** 被取消的权限 */
  deniedPermissions?: string[];
  groupId: number | null;
  groupName: string | null;
  score: number;
  createdAt?: string;
}

export type FeedbackKind = 'suggestion' | 'bug' | 'appeal';
export type FeedbackStatus = 'pending' | 'done' | 'rejected';

export interface FeedbackRow {
  /** 2026-09-29锛堢珯闀跨 3 鏉★級锛氱敵璇夊搴旂殑绉垎璁板綍淇℃伅锛岀敤浜庣瓫閫?灞曠ず */
  subject?: string | null;
  scoreValue?: number | null;
  operatorName?: string | null;
  id: number;
  kind: FeedbackKind;
  kindLabel: string;
  content: string;
  anonymous: boolean;
  status: FeedbackStatus;
  statusLabel: string;
  reply: string | null;
  /** 2026-11-26：谁回复的（后端 handler 的姓名） */
  handlerName?: string | null;
  scoreRecordId: number | null;
  author: string;
  authorAvatar?: string | null;
  groupName?: string | null;
  isMine?: boolean;
  createdAt: string;
  handledAt: string | null;
  revokedScore?: number | null;
}

export interface Group {
  id: number;
  name: string;
  /** 小组头像（256×256 的 data URL 小图）——只有「改头像」接口会返回，列表里不再传 */
  avatar?: string | null;
  /** 小组头像地址（带指纹、可长期缓存；列表里给这个，不再传 base64，2026-09-23） */
  avatarUrl?: string | null;
  leaderId: number | null;
  leaderName: string | null;
  createdAt: string;
  totalScore: number;
  members: GroupMember[];
}

/** 「我的小组」页面的组员 */
export interface MyGroupMember {
  id: number;
  name: string;
  studentId: string;
  nickname?: string | null;
  avatar?: string | null;
  /** 头像图片地址（带指纹、可长期缓存；列表里只给这个，不再传 base64） */
  avatarUrl?: string | null;
  role: UserRole;
  roles: UserRole[];
  isLeader: boolean;
  score: number;
}

/** 「我的小组」页面与本组加减分动态共用的记录 */
export interface MyGroupRecord {
  id: number;
  userId: number;
  userName: string;
  groupName?: string;
  subjectLabel: string;
  value: number;
  reason: string;
  archived?: boolean;
  createdAt: string;
  operatorName: string;
}

/** 「我的小组」接口返回 */
export interface MyGroupView {
  group: {
    id: number;
    name: string;
    avatar?: string | null;
    /** 头像地址（带指纹、可长期缓存，2026-09-23 起列表只给这个） */
    avatarUrl?: string | null;
    leaderId: number | null;
    leaderName: string | null;
  } | null;
  members: MyGroupMember[];
  records: MyGroupRecord[];
  totalScore: number;
  rank: number | null;
  groupCount: number;
  /**
   * 本周本组有没有积分记录（2026-09-30 第 4 条）。
   * false = 刚结算完 / 开学初 → 「小组排名」显示灰色「暂无排名」
   */
  hasScores?: boolean;
}

export interface ScoreRecord {
  id: number;
  value: number;
  subject: TeacherSubject;
  subjectLabel: string;
  reason: string;
  archived: boolean;
  createdAt: string;
  userId: number;
  userName: string;
  /** 学生头像地址（带指纹；2026-09-28 第 10 条） */
  userAvatarUrl?: string | null;
  studentId: string;
  groupId: number;
  groupName: string;
  operatorId: number;
  operatorName: string;
}

export interface Paginated<T> {
  total: number;
  page: number;
  pageSize: number;
  items: T[];
}

export interface LeaderboardRow {
  rank: number;
  userId: number;
  name: string;
  studentId: string;
  nickname?: string | null;
  avatar?: string | null;
  /** 头像图片地址（带指纹、可长期缓存） */
  avatarUrl?: string | null;
  groupId: number | null;
  groupName: string | null;
  score: number;
  /** 还没结算的扣分总和（负数，没扣过就是 0）——平均分、总分都一样时扣分少的排前面 */
  deductionTotal: number;
  /** 本周有没有扣分记录 */
  hasDeduction: boolean;
}

export interface GroupLeaderboardRow {
  rank: number;
  groupId: number;
  groupName: string;
  /** 小组头像地址（带指纹、可长期缓存；2026-09-28 第 5 条起小组榜也显示头像） */
  avatarUrl?: string | null;
  memberCount: number;
  score: number;
  /** 本周被扣掉的总分（负数，没扣过就是 0） */
  deductionTotal: number;
  /** 本周有没有扣分记录（并列时「没扣分」的组排前面） */
  hasDeduction: boolean;
  /**
   * 2026-12-16：本周各方面原始总分（不是平均分）。
   * 周汇总表直接显示原始总分；只有「本周总分」展示时除以 memberCount 得到本周均分。
   * other = 还没归类的记录。
   */
  aspects: Record<ScoreAspect, number>;
}

/* ---------------- 2026-12-16 深夜：标兵 / 之星评选 ---------------- */

export type GroupAwardKey = 'discipline' | 'hygiene';
export type StudentAwardKey = 'discipline' | 'hygiene' | 'progress' | 'academic' | 'dedication';

export interface AwardPerson {
  id: number;
  name: string;
  studentId: string;
}

export interface GroupAwardWinner {
  groupId: number;
  groupName: string;
  leader: AwardPerson | null;
  /** 全部组员（含组长；展示时按 id 去重） */
  members: AwardPerson[];
  value: number;
  totalScore: number;
  deductionTotal: number;
}

export interface StudentAwardWinner {
  userId: number;
  name: string;
  studentId: string;
  groupId: number | null;
  groupName: string | null;
  value: number;
  totalScore: number;
  deductionTotal: number;
  /** 仅奋进之星：上一轮个人总分 */
  previousTotal?: number;
  /** 仅奉献之星：卫生和活动两个组成分 */
  hygiene?: number;
  activity?: number;
}

export interface GroupAwardSlot {
  key: GroupAwardKey;
  label: string;
  winner: GroupAwardWinner | null;
}

export interface StudentAwardSlot {
  key: StudentAwardKey;
  label: string;
  winner: StudentAwardWinner | null;
}

export interface AwardSnapshot {
  version: number;
  generatedAt: string;
  weekStart: string;
  weekNumber: number;
  groupAwards: GroupAwardSlot[];
  studentAwards: StudentAwardSlot[];
}

export interface SettledAwardSnapshot extends AwardSnapshot {
  archiveId: number;
  settledAt: string;
}

export interface AwardsOverview {
  current: AwardSnapshot;
  lastSettled: SettledAwardSnapshot | null;
}

/** 积分结算设置（2026-09-23 新增：默认手动结算） */
export interface SettlementSettings {
  /** 是否打开「每周五 23:59:59 自动结算」 */
  autoSettle: boolean;
  /** 本周周一 00:00 的 ISO 时间 */
  weekStart: string;
  /** 本周是不是已经被手动取消自动结算 */
  thisWeekSkipped: boolean;
}

export interface UserScoreDetail {
  user: User;
  current: number;
  bySubject: { subject: TeacherSubject; label: string; value: number }[];
  records: {
    id: number;
    value: number;
    subject: TeacherSubject;
    subjectLabel: string;
    reason: string;
    archived: boolean;
    createdAt: string;
    operatorName: string;
  }[];
}

export interface WeeklyArchive {
  id: number;
  weekStart: string;
  createdAt: string;
  /** 列表接口只给这些摘要字段（2026-09-23：不再一次传 12 份完整快照，手机上很卡） */
  weekNumber?: number | null;
  groupCount?: number;
  studentCount?: number;
  topGroup?: string | null;
  topTotal?: number;
  /** 完整快照：只有点开某一周（GET /scores/archive/:id）才会有 */
  snapshot?: {
    generatedAt: string;
    weekStart: string;
    weekNumber: number;
    /** 2026-12-16 深夜：该次结算定格的标兵 / 之星（老存档没有） */
    awards?: AwardSnapshot;
    groups: {
      id: number;
      name: string;
      total: number;
      members: { id: number; name: string; studentId: string; score: number }[];
    }[];
  };
}

export interface Announcement {
  id: number;
  title: string;
  content: string;
  type: AnnouncementType;
  /** 2026-12-25：置顶（列表里排最前面） */
  pinned: boolean;
  createdAt: string;
  /** 2026-12-05：系统自动发布的公告（每周结算）没有作者 → null */
  authorId: number | null;
  author: { id: number; name: string } | null;
}

export interface DutyAssignment {
  id: number;
  groupId: number;
  location: 'indoor' | 'outdoor';
  memberName: string;
  memberId: number | null;
  dutyType: string | null;
  nightShift: string | null;
  sortOrder: number;
}

/** 本周值日小组记录（首页卡片用） */
export interface DutyRecord {
  id: number;
  groupId: number;
  groupName: string;
  /** 值日小组头像地址（带指纹；2026-09-28 第 10 条） */
  groupAvatarUrl?: string | null;
  location: 'indoor' | 'outdoor';
  weekNumber: number;
  startDate: string;
}

export interface DutyMemberOption {
  id: number;
  name: string;
  studentId: string;
}

export interface DutyOverview {
  weekStart: string;
  weekNumber: number;
  groupId: number | null;
  groupName: string | null;
  /** 2026-10-19：本周是否真有值日小组记录（下拉框选中某个组不等于已安排） */
  hasDuty: boolean;
  /** 本周真实的值日小组（与「当前查看 / 编辑的组」分开） */
  dutyGroupId: number | null;
  dutyGroupName: string | null;
  dutyGroupLabel: string | null;
  /** 值日小组头像地址（带指纹；2026-09-28 第 10 条） */
  groupAvatarUrl?: string | null;
  /** 显示名：有组长时是「张三组」 */
  groupLabel: string;
  members: DutyMemberOption[];
  indoor: DutyAssignment[];
  outdoor: DutyAssignment[];
  /** 说明文字（上午七点到校…） */
  notice: string;
  /** 推荐的说明文字（一键填回默认） */
  noticeDefault?: string;
  /** 按老师格式生成的整段值日安排 */
  text: string;
  duties: DutyRecord[];
}

export interface DutyHistoryWeek {
  startDate: string;
  weekNumber: number;
  /** 2026-10-16：这条历史属于哪个小组（「套用到本周 / 删除」要用） */
  groupId: number;
  groupName: string;
  text: string;
  indoor: DutyAssignment[];
  outdoor: DutyAssignment[];
}

/**
 * 通知类型。
 * security = 「账号登录提醒」（2026-09-30 第 7、8 条：登录提醒有独立样式，
 * 且在别的设备上被顶号时，新登录会先发这条再踢旧连接，所以旧设备也能收到）
 */
export type NotificationType = 'normal' | 'important' | 'duty' | 'homework' | 'score' | 'security';

/** Toast 展示类别：继承通知类型，另加页面操作反馈与登录提醒 */
export type ToastCategory = NotificationType | 'success' | 'error' | 'security';

export interface Notification {
  id: number;
  userId: number;
  message: string;
  type: NotificationType;
  announcementId?: number | null;
  read: boolean;
  createdAt: string;
}

export interface Toast {
  id: number;
  message: string;
  category: ToastCategory;
  title?: string;
  /** 关联的通知 id，点击后标记已读 */
  notificationId?: number;
  /** 关联的公告 id（2026-09-24）：点弹窗直接跳到公告详情页 */
  announcementId?: number | null;
}

export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
}

/** 组级明细里的一条加减分记录（2026-10-18 新功能） */
export interface GroupScoreRecord {
  id: number;
  userId: number;
  userName: string;
  studentId: string;
  value: number;
  reason: string;
  subject: string | null;
  /** 科目的中文名（后端算好，前端直接显示） */
  subjectLabel: string;
  createdAt: string;
  archived: boolean;
  operatorName: string | null;
}

/** 组级明细：这个组在一段时间内，所有成员的记录合并（2026-10-18） */
export interface GroupScoreDetail {
  group: { id: number; name: string };
  total: number;
  /** true = 带时间范围（历史存档那一周） */
  ranged: boolean;
  members: { userId: number; name: string; studentId: string; total: number }[];
  records: GroupScoreRecord[];
}
/** 网站更新日志（2026-11-25 新增） */
export interface ChangeLogEntry {
  id: number;
  version: string;
  title: string;
  content: string;
  published: boolean;
  createdAt: string;
  updatedAt: string;
}