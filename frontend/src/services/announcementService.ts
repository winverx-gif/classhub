import { request } from './api';
import type { Announcement, AnnouncementType } from '../types';

export const fetchAnnouncements = (params: { type?: AnnouncementType; limit?: number } = {}) =>
  request<Announcement[]>({ url: '/announcements', method: 'GET', params });

export const createAnnouncement = (data: {
  title: string;
  content: string;
  type?: AnnouncementType;
  notify?: boolean;
  pinned?: boolean;
}) => request<Announcement>({ url: '/announcements', method: 'POST', data });

export const updateAnnouncement = (
  id: number,
  data: { title?: string; content?: string; type?: AnnouncementType; pinned?: boolean },
) => request<Announcement>({ url: `/announcements/${id}`, method: 'PUT', data });

export const deleteAnnouncement = (id: number) =>
  request<boolean>({ url: `/announcements/${id}`, method: 'DELETE' });

/** 批量删除公告（2026-11-25 新增）：一次最多 100 条 */
export const deleteAnnouncements = (ids: number[]) =>
  request<{ count: number }>({ url: '/announcements/batch-delete', method: 'POST', data: { ids } });

/** 单条公告（公告详情页用，2026-09-24 新增） */
export const fetchAnnouncement = (id: number) =>
  request<Announcement>({ url: `/announcements/${id}`, method: 'GET' });
