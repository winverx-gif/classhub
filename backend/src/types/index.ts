import { UserRole } from '@prisma/client';

/**
 * 周汇总表的「方面」（2026-12-16 新增）。
 * 五个正式方面 + other（老记录 / 还没归类的事由）。
 * 前端的 ScoreAspect 也是同一套字符串；顺序以 utils/constants.ts 的 SCORE_ASPECTS 为准。
 */
export type ScoreAspect = 'discipline' | 'hygiene' | 'classroom' | 'academic' | 'activity' | 'other';

export interface PublicUser {
  id: number;
  name: string;
  studentId: string;
  nickname: string | null;
  /**
   * 头像地址（带指纹的短地址，2026-09-30 晚起）：
   * 以前这里直接返回头像的 base64 data URL，GIF 头像一大，每次 /auth/me
   * 都要传几百 KB～几 MB 的 JSON；现在只给短地址，图片另走
   * `/api/avatars/:id/:指纹`（浏览器和 Cloudflare 都能长期缓存）。
   */
  avatarUrl: string | null;
  /** 已绑定的邮箱（可选功能）：绑了就能用邮箱验证码自己找回密码 */
  email?: string | null;
  /** 还在用初始默认密码（123456 / teacher123）——前端据此提醒他/她赶紧改 */
  usingDefaultPassword: boolean;
  /** 主身份（显示用） */
  role: UserRole;
  /** 全部身份（可能是多个：小组长 + 超级管理员……） */
  roles: UserRole[];
  /** 最终拥有的权限列表（角色默认 + 额外勾选），前端据此显示/隐藏功能入口 */
  permissions: string[];
  groupId: number | null;
  groupName?: string | null;
}

export interface LeaderboardRow {
  rank: number;
  userId: number;
  name: string;
  studentId: string;
  nickname?: string | null;
  avatar?: string | null;
  groupId: number | null;
  groupName: string | null;
  score: number;
  /** 本周被扣掉的总分（负数，没扣过就是 0） */
  deductionTotal: number;
  /** 本周有没有扣分记录（并列时扣分少的排前面） */
  hasDeduction: boolean;
}

export interface GroupLeaderboardRow {
  rank: number;
  groupId: number;
  groupName: string;
  memberCount: number;
  score: number;
  /** 本周被扣掉的总分（负数，没扣过就是 0） */
  deductionTotal: number;
  /** 本周有没有扣分记录（并列时「没扣分」的组排前面，2026-09-23 加） */
  hasDeduction: boolean;
  /**
   * 2026-12-16：本周各方面**原始总分**（不是平均分）。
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
  /** 组长；没设置就是 null */
  leader: AwardPerson | null;
  /** 全部组员（含组长；展示时按 id 去重） */
  members: AwardPerson[];
  /** 评选用到的该方面原始总分 */
  value: number;
  /** 本轮小组总分 / 扣分，用于同分时打破并列 */
  totalScore: number;
  deductionTotal: number;
}

export interface StudentAwardWinner {
  userId: number;
  name: string;
  studentId: string;
  groupId: number | null;
  groupName: string | null;
  /** 评选用到的数（纪律/卫生/学业/奉献=卫生+活动 / 奋进=本轮-上一轮） */
  value: number;
  /** 本轮个人总分（原始分），用于同分时打破并列 */
  totalScore: number;
  deductionTotal: number;
  /** 仅奋进之星：上一轮的个人总分 */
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

export interface SocketServerToClientEvents {
  'notification:new': (payload: { id: number; message: string; createdAt: string }) => void;
  'score:updated': (payload: { userId: number; groupId: number; value: number; newValue: number }) => void;
  'duty:updated': (payload: { startDate: string; groups: string[] }) => void;
  /** 2026-12-16：只改了积分方面（分数没变），排行榜 / 周汇总表收到后重新拉数据 */
  'leaderboard:updated': () => void;
}

export interface SocketClientToServerEvents {
  'join:group': (payload: { groupId: number }) => void;
}
