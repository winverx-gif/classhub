import { request } from './api';
import type { Notification } from '../types';

export const fetchNotifications = (unreadOnly = false) =>
  request<{ items: Notification[]; unread: number }>({
    url: '/notifications',
    method: 'GET',
    params: unreadOnly ? { unread: true } : undefined,
  });

export const markRead = (id: number) =>
  request<Notification | null>({ url: `/notifications/${id}/read`, method: 'PUT' });

export const markAllRead = () => request<boolean>({ url: '/notifications/read-all', method: 'PUT' });

/** 清空我的通知（谁都能用） */
export const clearMine = () =>
  request<{ scope: 'mine' | 'all'; deleted: number }>({
    url: '/notifications/clear-mine',
    method: 'POST',
  });

/** 清空全班所有人的通知（需要「清空全部通知」权限，否则后端返回 403） */
export const clearAll = () =>
  request<{ scope: 'mine' | 'all'; deleted: number }>({
    url: '/notifications/clear-all',
    method: 'POST',
  });
