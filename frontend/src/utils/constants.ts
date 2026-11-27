import type { AnnouncementType, TeacherSubject, UserRole } from '../types';

/** 老师科目列表（下拉选择） */
export const SUBJECT_OPTIONS: { key: TeacherSubject; text: string }[] = [
  { key: 'CHINESE', text: '语文' },
  { key: 'MATH', text: '数学' },
  { key: 'ENGLISH', text: '英语' },
  { key: 'POLITICS', text: '政治' },
  { key: 'HISTORY', text: '历史' },
  { key: 'GEOGRAPHY', text: '地理' },
  { key: 'PHYSICS', text: '物理' },
  { key: 'CHEMISTRY', text: '化学' },
  { key: 'BIOLOGY', text: '生物' },
  { key: 'OTHER', text: '其他' },
];

/** 各科老师姓名（按班级实际情况修改即可） */
export const TEACHERS: { subject: TeacherSubject; name: string }[] = [
  { subject: 'CHINESE', name: '语文老师' },
  { subject: 'MATH', name: '数学老师' },
  { subject: 'ENGLISH', name: '英语老师' },
  { subject: 'POLITICS', name: '政治老师' },
  { subject: 'HISTORY', name: '历史老师' },
  { subject: 'GEOGRAPHY', name: '地理老师' },
  { subject: 'PHYSICS', name: '物理老师' },
  { subject: 'CHEMISTRY', name: '化学老师' },
  { subject: 'BIOLOGY', name: '生物老师' },
  { subject: 'OTHER', name: '班主任' },
];

/** 室内值日职务 */
export const INDOOR_DUTY_TYPES = ['扫地', '拖地', '抹面', '其他'];

/** 值日公告固定文案（与后端 dutyService 的默认说明文字保持一致） */
export const DUTY_ANNOUNCEMENT_FIXED_TEXT =
  '上午七点到校\n下午两点到校\n注意：上午上操时以及上午放学也要值日，由组内协调。';

/**
 * 晚留时段（应对调休，所以五 / 六 / 日 也能单选）
 * 存进数据库的就是 key（例如 '一、二'、'日'），展示时拼成「晚留」
 */
export const NIGHT_SHIFTS = ['一、二', '三、四', '五', '六', '日'] as const;

/** 排行榜/明细颜色：正绿负红 */
export const SCORE_COLORS = {
  positive: '#107c10',
  negative: '#a80000',
  zero: '#323130',
};

/** 角色 / 权限相关常量统一在 utils/permissions.ts 里维护，这里转发出去方便老代码引用 */
export {
  CAPABILITY_INFO,
  CAPABILITY_OPTIONS,
  ROLE_OPTIONS,
  roleDescription,
  roleLabel,
} from './permissions';

export const ANNOUNCEMENT_TYPES: { key: AnnouncementType; text: string }[] = [
  { key: 'normal', text: '普通公告' },
  { key: 'important', text: '重要公告' },
  { key: 'duty', text: '值日公告' },
  { key: 'homework', text: '作业布置' },
];

export const ANNOUNCEMENT_TYPE_LABEL: Record<AnnouncementType, string> = {
  normal: '普通',
  important: '重要',
  duty: '值日',
  homework: '作业',
};

/** 每种公告需要哪个权限（与后端 announcementService.ANNOUNCEMENT_TYPE_CAPABILITY 保持一致） */
export const ANNOUNCEMENT_TYPE_CAPABILITY: Record<AnnouncementType, string> = {
  normal: 'announcement:normal',
  important: 'announcement:important',
  duty: 'announcement:duty',
  homework: 'homework:manage',
};

/** 作业布置可选科目（9 科，不含「其他」） */
export const HOMEWORK_SUBJECTS = SUBJECT_OPTIONS.filter((item) => item.key !== 'OTHER');

/** 常用加减分原因（快捷标签） */
export const QUICK_REASONS = ['课堂积极发言', '作业按时完成', '作业认真完成', '小组合作表现好', '帮助同学', '卫生打扫认真', '上课说话', '作业未交', '违反纪律'];

export const DEFAULT_PAGE_SIZE = 20;
