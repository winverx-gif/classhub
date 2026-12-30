import { TeacherSubject } from '@prisma/client';
import type { ScoreAspect } from '../types';

/** 一周的起点（周一 00:00:00） */
export const getWeekStart = (date: Date = new Date()): Date => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay(); // 0=周日
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
};

/** 该日期属于本年度的第几周（日历周次，主要留给数据库字段用） */
export const getWeekNumber = (date: Date = new Date()): number => {
  const start = getWeekStart(date);
  const yearStart = new Date(start.getFullYear(), 0, 1);
  const days = Math.floor((start.getTime() - yearStart.getTime()) / 86400000);
  return Math.ceil((days + yearStart.getDay() + 1) / 7);
};

/**
 * 学期周次（2026-09-28 新增）：以「本学期开始日期」所在那一周的周一为第 1 周。
 *
 * 为什么要有它：日历周次会出现「第 39 周」这种数字，跟学校说的「开学第几周」对不上——
 * 首页「本周值日小组」、积分结算公告、历史存档都统一改用这个（和值日安排页的口径一致）。
 * 还没开学时返回 1。
 */
export const getSemesterWeekNumber = (date: Date, semesterStart: Date | string): number => {
  const start = typeof semesterStart === 'string' ? new Date(`${semesterStart.slice(0, 10)}T00:00:00`) : new Date(semesterStart);
  const startMonday = getWeekStart(start);
  const weekStart = getWeekStart(date);
  const diffDays = Math.round((weekStart.getTime() - startMonday.getTime()) / 86400000);
  return Math.max(1, Math.floor(diffDays / 7) + 1);
};

export const TEACHER_SUBJECT_LABEL: Record<TeacherSubject, string> = {
  CHINESE: '语文',
  MATH: '数学',
  ENGLISH: '英语',
  POLITICS: '政治',
  HISTORY: '历史',
  GEOGRAPHY: '地理',
  PHYSICS: '物理',
  CHEMISTRY: '化学',
  BIOLOGY: '生物',
  OTHER: '其他',
};

/**
 * 周汇总表的五个方面（2026-12-16）。
 * 必须与前端 src/utils/constants.ts 里的同名常量一致；工具/check-parity.mjs 会比对。
 * 另外还有 other = 还没归类的记录（不在这个数组里，但 API 允许）。
 */
export const SCORE_ASPECTS = [
  { key: 'discipline', label: '纪律' },
  { key: 'hygiene', label: '卫生' },
  { key: 'classroom', label: '课堂' },
  { key: 'academic', label: '学业' },
  { key: 'activity', label: '活动' },
] as const;

/** 把来路不明的值收进 ScoreAspect：只认五个方面 + other，否则退回 fallback */
export const normalizeScoreAspect = (value: unknown, fallback: ScoreAspect = 'other'): ScoreAspect => {
  if (
    typeof value === 'string' &&
    (value === 'other' || SCORE_ASPECTS.some((item) => item.key === value))
  ) {
    return value as ScoreAspect;
  }
  return fallback;
};

/** 角色名称统一在 utils/permissions.ts 维护，这里转发出去方便引用 */
export { ROLE_LABELS as ROLE_LABEL } from './permissions';

/** 室内值日职务选项 */
export const INDOOR_DUTY_TYPES = ['扫地', '拖地', '抹面', '其他'];

/** 值日公告固定文案（只改这里，全站统一输出） */
export const DUTY_ANNOUNCEMENT_TITLE = '本周值日安排';
export const DUTY_ANNOUNCEMENT_FIXED_TEXT =
  '上午七点到校\n下午两点到校\n注意：上午上操时以及上午放学也要值日，由组内协调。';

export const DEFAULT_STUDENT_PASSWORD = '123456';

/**
 * 头像 data URL 的最大长度（2026-09-30 晚）。
 *
 * 以前是 40 万字符（≈ 280KB 图片）：
 *   · 静态图经前端 canvas 压成小图，完全够用；
 *   · 但 **GIF 不能压**（压了就不动），于是正常大小的动图全被挡在外面，
 *     站长的 GIF 因此直接传不上来。
 * 现在放宽到 440 万字符（≈ 3MB 的 GIF）。做这个改动时同时把头像 base64
 * **从 /auth/me 等响应里拿掉了**（只给带指纹的短地址 `/api/avatars/...`），
 * 所以响应不会因为这个变大；另外 express.json 的上限也要跟着放到 8mb。
 */
export const AVATAR_MAX_DATA_URL = 4_400_000;
