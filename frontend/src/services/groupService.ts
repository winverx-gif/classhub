import { request } from './api';
import type { Group, MyGroupView } from '../types';

export const fetchGroups = () => request<Group[]>({ url: '/groups', method: 'GET' });

/** 我的小组：自己所在小组 + 组内成员 + 本组最近加减分（所有登录用户都能看） */
export const fetchMyGroup = () => request<MyGroupView>({ url: '/groups/mine', method: 'GET' });

/** 改小组头像（小组长只能改自己组；管理员 / 超管能改任何组；传 null 恢复默认） */
export const updateGroupAvatar = (id: number, avatar: string | null) =>
  request<{ id: number; name: string; avatarUrl: string | null }>({
    url: `/groups/${id}/avatar`,
    method: 'PUT',
    data: { avatar },
    // 2026-09-30 深夜：和头像一样，GIF 可能是几百 KB，默认 15 秒不够 → 60 秒
    timeout: 60000,
  });

export const createGroup = (name: string, leaderId?: number | null) =>
  request<Group>({ url: '/groups', method: 'POST', data: { name, leaderId: leaderId ?? null } });

export const updateGroup = (id: number, data: { name?: string; leaderId?: number | null }) =>
  request<Group>({ url: `/groups/${id}`, method: 'PUT', data });

export const deleteGroup = (id: number) => request<boolean>({ url: `/groups/${id}`, method: 'DELETE' });

/**
 * 批量删除小组（小组管理页的「批量删除」，2026-10-16 新增）。
 * ⚠️ 和单个删除一样：组员会变成未分组，**该小组的积分记录也会跟着删掉**（表上级联）。
 */
export const deleteGroups = (ids: number[]) =>
  request<{
    removedCount: number;
    removed: { id: number; name: string }[];
    skipped: { id: number; name: string | null; reason: string }[];
  }>({ url: '/groups/batch-delete', method: 'POST', data: { ids } });

export const addMember = (groupId: number, data: { userId?: number; name?: string; studentId?: string }) =>
  request<unknown>({ url: `/groups/${groupId}/members`, method: 'POST', data });

export const removeMember = (groupId: number, userId: number) =>
  request<unknown>({ url: `/groups/${groupId}/members/${userId}`, method: 'DELETE' });

export const importStudents = (students: { name: string; studentId: string; groupName?: string }[]) =>
  request<{ created: number; skipped: number; createdGroups: string[]; defaultPassword: string }>({
    url: '/groups/import',
    method: 'POST',
    data: { students },
  });

export const fetchCandidates = (keyword?: string) =>
  request<{ id: number; name: string; studentId: string; groupId: number | null }[]>({
    url: '/groups/candidates',
    method: 'GET',
    params: keyword ? { keyword } : undefined,
  });

export const fetchUngrouped = () =>
  request<{ id: number; name: string; studentId: string; role: string }[]>({ url: '/groups/ungrouped', method: 'GET' });
/** 批量分组（2026-11-26）：按姓名把已有学生分进小组；isLeader 的会被设为组长 */
export const assignGroupsBatch = (items: { name: string; groupName: string; isLeader?: boolean }[]) =>
  request<{
    updated: number;
    updatedNames: string[];
    notFound: string[];
    createdGroups: string[];
    leadersSet: number;
  }>({
    url: '/groups/assign-batch',
    method: 'POST',
    data: { items },
  });