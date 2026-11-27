import { request } from './api';
import type { StudentRow, TeacherSubject, UserRole } from '../types';

/** 学生名单（只含学生；老师请在「教师管理」里看） */
export const fetchStudents = (params: { keyword?: string; groupId?: number } = {}) =>
  request<StudentRow[]>({ url: '/users', method: 'GET', params });

/** 老师名单（「教师管理」页） */
export const fetchTeachers = (params: { keyword?: string } = {}) =>
  request<StudentRow[]>({ url: '/users/teachers', method: 'GET', params });

export interface CreateAccountPayload {
  /** true = 老师账号，false / 不填 = 学生账号 */
  isTeacher?: boolean;
  /** 任课科目（老师账号） */
  subject?: TeacherSubject | null;
  /** 姓名：可以不填（老师会自动叫「语文老师」，学生用登录账号当姓名） */
  name?: string;
  nickname?: string | null;
  /** 登录账号（学号 / 工号），留空自动生成 */
  loginName?: string;
  /** 初始密码，不填 = 123456 */
  password?: string;
  groupId?: number | null;
  roles?: UserRole[];
  permissions?: string[];
  deniedPermissions?: string[];
}

/** 新建账号（「添加新用户」） */
export const createAccount = (data: CreateAccountPayload) =>
  request<StudentRow & { defaultPassword: string }>({ url: '/users', method: 'POST', data });

export const updateStudent = (
  id: number,
  data: {
    name?: string;
    nickname?: string | null;
    groupId?: number | null;
    /** 勾上就移到「教师管理」，取消勾选就回到「学生管理」 */
    isTeacher?: boolean;
    /** 任课科目（老师账号） */
    subject?: TeacherSubject | null;
    role?: UserRole;
    /** 全部身份（可多选：小组长 + 超级管理员…） */
    roles?: UserRole[];
    permissions?: string[];
    deniedPermissions?: string[];
  },
) => request<StudentRow>({ url: `/users/${id}`, method: 'PUT', data });

export const deleteStudent = (id: number) =>
  request<{ id: number; name: string; studentId: string }>({ url: `/users/${id}`, method: 'DELETE' });

/**
 * 批量删除账号（学生管理页的「批量删除」，2026-10-16 新增）。
 * 删不掉的（比如是当前登录账号、最后一个超管）会放在 `skipped` 里带原因返回。
 */
export const deleteStudents = (ids: number[]) =>
  request<{
    removedCount: number;
    removed: { id: number; name: string; studentId: string }[];
    skipped: { id: number; name: string | null; reason: string }[];
  }>({ url: '/users/batch-delete', method: 'POST', data: { ids } });

/** 改密码（不填就用默认的 123456）；改完对方需要用新密码重新登录 */
export const resetStudentPassword = (id: number, newPassword?: string) =>
  request<{ id: number; name: string; studentId: string; defaultPassword: string }>({
    url: `/users/${id}/password`,
    method: 'PUT',
    data: newPassword ? { newPassword } : {},
  });
