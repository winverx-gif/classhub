import { request } from './api';
import type {
  AwardsOverview,
  GroupLeaderboardRow,
  GroupScoreDetail,
  LeaderboardRow,
  Paginated,
  ScoreAspect,
  ScoreRecord,
  SettlementSettings,
  TeacherSubject,
  UserScoreDetail,
  WeeklyArchive,
} from '../types';

export interface ScoreQuery {
  groupId?: number;
  userId?: number;
  subject?: TeacherSubject;
  /** 搜学生：姓名 / 昵称 / 学号（2026-09-23 新增） */
  keyword?: string;
  from?: string;
  to?: string;
  includeArchived?: boolean;
  page?: number;
  pageSize?: number;
}

export const fetchScores = (params: ScoreQuery = {}) =>
  request<Paginated<ScoreRecord>>({ url: '/scores', method: 'GET', params });

/** 批量撤销加减分记录（2026-09-23 新增） */
export const deleteScoresBatch = (ids: number[]) =>
  request<{ count: number }>({ url: '/scores/batch-delete', method: 'POST', data: { ids } });

export const createScore = (data: {
  userId: number;
  value: number;
  subject: TeacherSubject;
  reason: string;
  aspect: ScoreAspect;
}) => request<ScoreRecord>({ url: '/scores', method: 'POST', data });

/** 批量加减分：一次给多位同学记同一条事由 / 同一个分值 */
export const createScoresBatch = (data: {
  userIds: number[];
  value: number;
  subject: TeacherSubject;
  reason: string;
  aspect: ScoreAspect;
}) =>
  request<{
    count: number;
    value: number;
    reason: string;
    subjectLabel: string;
    students: { userId: number; name: string; newValue: number }[];
  }>({ url: '/scores/batch', method: 'POST', data });

export const deleteScore = (id: number) => request<boolean>({ url: `/scores/${id}`, method: 'DELETE' });

export const fetchLeaderboard = (params: { groupId?: number; limit?: number } = {}) =>
  request<LeaderboardRow[]>({ url: '/scores/leaderboard', method: 'GET', params });

export const fetchGroupLeaderboard = () =>
  request<GroupLeaderboardRow[]>({ url: '/scores/leaderboard/groups', method: 'GET' });

/** 2026-12-16 深夜：标兵 / 之星评选（当前实时 + 上一轮存档） */
export const fetchAwards = () =>
  request<AwardsOverview>({ url: '/scores/awards', method: 'GET' });

export const fetchUserScores = (
  userId: number,
  includeArchived = true,
  range?: { from?: string; to?: string },
) =>
  request<UserScoreDetail>({
    url: `/scores/user/${userId}`,
    method: 'GET',
    params: {
      includeArchived,
      ...(range?.from ? { from: range.from } : {}),
      ...(range?.to ? { to: range.to } : {}),
    },
  });

export const fetchArchives = (limit = 20) =>
  request<WeeklyArchive[]>({ url: '/scores/archive', method: 'GET', params: { limit } });

export const fetchArchive = (id: number) =>
  request<WeeklyArchive>({ url: `/scores/archive/${id}`, method: 'GET' });

/** 批量删除历史存档（2026-11-25 新增）：一次最多 200 份 */
export const deleteArchivesBatch = (ids: number[]) =>
  request<{ count: number }>({ url: '/scores/archive/batch-delete', method: 'POST', data: { ids } });

/** 手动触发本周积分归零（有「积分管理」权限即可） */
export const triggerWeeklyReset = () =>
  request<{ archivedCount: number; groups: number }>({ url: '/admin/weekly-reset', method: 'POST' });

/** 结算设置：自动结算开关 + 本周是否已取消（2026-09-23 新增） */
export const fetchSettlementSettings = () =>
  request<SettlementSettings>({ url: '/scores/settlement', method: 'GET' });

export const updateSettlementSettings = (data: { autoSettle?: boolean; skipThisWeek?: boolean }) =>
  request<SettlementSettings>({ url: '/scores/settlement', method: 'PUT', data });

/**
 * 组级明细（2026-10-18）：一次拿回整组所有成员的记录，前端一个表显示。
 * 历史存档要传 from/to（那一周的周一 ~ 下周一）。
 */
export const fetchGroupScores = (
  groupId: number,
  includeArchived = true,
  range?: { from: string; to: string } | null,
) =>
  request<GroupScoreDetail>({
    url: `/scores/group/${groupId}`,
    method: 'GET',
    params: { includeArchived, ...(range ?? {}) },
  });
