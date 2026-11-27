import { request } from './api';
import type { TeacherSubject } from '../types';

export interface HomeworkEntry {
  id?: number;
  content: string;
  sortOrder?: number;
}

export interface HomeworkSubjectGroup {
  subject: TeacherSubject;
  subjectLabel: string;
  items: HomeworkEntry[];
  /** 这一科**最初**发布的课代表（2026-09-30 起不再被“最后编辑的人”覆盖） */
  authors?: string[];
  /** 最后改动这一科的人（和 authors 相同 = 就是本人改的） */
  lastUpdatedBy?: string | null;
  /** 这一科最后更新时间（ISO） */
  updatedAt?: string | null;
}

export interface HomeworkView {
  /** 哪天的作业，形如 2026-09-20 */
  date: string;
  subjects: HomeworkSubjectGroup[];
  total: number;
  /** 共几科（就是那一条作业公告里的科目数） */
  subjectCount?: number;
  /** 当天那条作业公告的标题（没发过就是 null）——编辑作业时回填标题框用 */
  title?: string | null;
}

export interface PublishHomeworkResult {
  date: string;
  /** 当天全部科目加起来一共几条 */
  total: number;
  /** 这次提交（被覆盖）了几个科目 */
  subjects: number;
  /** 这次覆盖的科目中文名，例如 ['语文'] —— 课代表只发自己那一科时用得上 */
  replacedSubjects?: string[];
  announcementId: number;
  title: string;
  /** true = 当天已有一条作业公告，这次是更新它（不会多出一条） */
  updated?: boolean;
}

/** 查某天的作业（不传 date = 今天） */
export const fetchHomework = (date?: string) =>
  request<HomeworkView>({ url: '/homework', method: 'GET', params: date ? { date } : undefined });

/** 可布置作业的科目清单（只包含「当前这个人有权限布置」的科目） */
export const fetchHomeworkSubjects = () =>
  request<{ subject: TeacherSubject; label: string }[]>({ url: '/homework/subjects', method: 'GET' });

/** 发布作业：会覆盖当天的记录，并生成一条公告 + 通知全班（需要「作业布置」权限） */
export const publishHomework = (data: {
  date?: string;
  title?: string;
  notify?: boolean;
  items: { subject: string; content: string }[];
  /** 这次被清空的科目（前端把内容删光的科目带上来，后端据此删掉旧条目，防止「多出来几条」） */
  clearedSubjects?: string[];
}) => request<PublishHomeworkResult>({ url: '/homework/publish', method: 'POST', data });
