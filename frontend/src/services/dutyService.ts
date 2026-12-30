import { request } from './api';
import type { DutyHistoryWeek, DutyOverview } from '../types';

export interface AssignmentInput {
  memberName: string;
  memberId?: number | null;
  dutyType?: string | null;
  nightShift?: string | null;
}

export interface SaveAssignmentsPayload {
  groupId: number;
  startDate?: string;
  indoor: AssignmentInput[];
  outdoor: AssignmentInput[];
  notice?: string;
  publishAnnouncement?: boolean;
}

/** 值日安排（含室内/室外每人一行 + 生成好的通知文字）；weekStart 可指定要查看/编辑的那周周一 */
export const fetchCurrentDuty = (groupId?: number, weekStart?: string) =>
  request<DutyOverview>({
    url: '/duties/current',
    method: 'GET',
    params: {
      ...(groupId ? { groupId } : {}),
      ...(weekStart ? { weekStart } : {}),
    },
  });

/** 保存整周值日安排 */
export const saveAssignments = (data: SaveAssignmentsPayload) =>
  request<DutyOverview>({ url: '/duties/assignments', method: 'PUT', data });

export const fetchDutyHistory = (limit = 8) =>
  request<DutyHistoryWeek[]>({ url: '/duties/history', method: 'GET', params: { limit } });

export const applyDutyGroup = (groupId: number, startDate?: string) =>
  request<{ groupId: number; groupName: string; startDate: string; text: string }>({
    url: '/duties/apply',
    method: 'POST',
    data: { groupId, ...(startDate ? { startDate } : {}) },
  });

/** 本学期开始日期 + 第几周（2026-09-24 新增） */
export const fetchSemester = () =>
  request<{ startDate: string; startMonday: string; weekNumber: number; weekStart: string }>({
    url: '/duties/semester',
    method: 'GET',
  });

/** 设置本学期开始日期（需要「值日安排」权限） */
export const updateSemester = (date: string) =>
  request<{ startDate: string; weekNumber: number }>({
    url: '/duties/semester',
    method: 'PUT',
    data: { date },
  });

/**
 * 撤销本周值日（2026-09-23 定稿）：把本周的值日小组、排班明细、值日公告一起删掉，
 * 首页和值日页会变回「未安排」
 */
export const undoRotation = (startDate?: string) =>
  request<{
    undone: boolean;
    weekStart: string;
    groupIds: number[];
    removedAssignments: number;
    removedRecords: number;
    removedAnnouncements: number;
  }>({
    url: '/duties/rotation/undo',
    method: 'POST',
    data: startDate ? { startDate } : {},
  });

export const deleteAssignmentRow = (id: number) =>
  request<boolean>({ url: `/duties/${id}`, method: 'DELETE' });

/**
 * 删除一条「历史值日安排」（2026-10-16 新增）：只删那一周该组的排班明细，
 * 值日公告不动（要删公告去「公告栏」）。
 */
export const deleteDutyHistory = (groupId: number, startDate: string) =>
  request<{ groupId: number; removedAssignments: number }>({
    url: '/duties/history',
    method: 'DELETE',
    data: { groupId, startDate },
  });
