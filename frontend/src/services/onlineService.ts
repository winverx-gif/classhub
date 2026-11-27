import { request } from './api';
import type { UserRole } from '../types';

export interface OnlineUser {
  id: number;
  name: string;
  studentId: string;
  role: UserRole;
  roles: UserRole[];
  groupName: string | null;
}

export interface OnlineView {
  /** 当前在线人数（正开着网站的人） */
  count: number;
  /** 全班账号总数 */
  total: number;
  users: OnlineUser[];
}

/** 在线人数 / 在线名单 */
export const fetchOnline = () => request<OnlineView>({ url: '/online', method: 'GET' });
