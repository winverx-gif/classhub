import { request } from './api';
import type { FeedbackKind, FeedbackRow } from '../types';

/** 提交反馈（anonymous 仅在非申诉时有效） */
export const submitFeedback = (data: {
  kind: FeedbackKind;
  content: string;
  anonymous?: boolean;
  scoreRecordId?: number;
}) => request<FeedbackRow>({ url: '/feedback', method: 'POST', data });

/** 我提交过的（含老师的回复） */
export const fetchMyFeedback = () => request<FeedbackRow[]>({ url: '/feedback/mine', method: 'GET' });

/** 全部反馈（需要「反馈处理」权限） */
export const fetchAllFeedback = (params: { status?: string; kind?: string } = {}) =>
  request<{ items: FeedbackRow[]; pending: number }>({ url: '/feedback', method: 'GET', params });

/** 处理反馈 */
export const handleFeedback = (
  id: number,
  data: { status?: 'done' | 'rejected'; reply?: string; revokeScore?: boolean },
) => request<FeedbackRow>({ url: `/feedback/${id}/handle`, method: 'PUT', data });

export const deleteFeedback = (id: number) => request<boolean>({ url: `/feedback/${id}`, method: 'DELETE' });
