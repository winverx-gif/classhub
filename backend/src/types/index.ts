import { UserRole } from '@prisma/client';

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
  /** 本周被扣掉的总分（负数，没扣过分就是 0） */
  deductionTotal: number;
  /** 本周有没有扣分记录（并列时「没扣分」的组排前面，2026-09-23 加） */
  hasDeduction: boolean;
}

export interface SocketServerToClientEvents {
  'notification:new': (payload: { id: number; message: string; createdAt: string }) => void;
  'score:updated': (payload: { userId: number; groupId: number; value: number; newValue: number }) => void;
  'duty:updated': (payload: { startDate: string; groups: string[] }) => void;
}

export interface SocketClientToServerEvents {
  'join:group': (payload: { groupId: number }) => void;
}
