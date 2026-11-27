import { request } from './api';
import type { ChangeLogEntry } from '../types';

/** 更新日志列表；all=true 走 `/changelog/all`（需要「普通公告」权限，能看草稿） */
export const fetchChangeLogs = (all = false) =>
  request<ChangeLogEntry[]>({ url: all ? '/changelog/all' : '/changelog', method: 'GET' });

export const createChangeLog = (data: {
  version: string;
  title: string;
  content: string;
  published?: boolean;
}) => request<ChangeLogEntry>({ url: '/changelog', method: 'POST', data });

export const updateChangeLog = (
  id: number,
  data: { version?: string; title?: string; content?: string; published?: boolean },
) => request<ChangeLogEntry>({ url: `/changelog/${id}`, method: 'PUT', data });

export const deleteChangeLog = (id: number) =>
  request<boolean>({ url: `/changelog/${id}`, method: 'DELETE' });
