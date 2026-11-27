import type { IDropdownOption } from '@fluentui/react';

/**
 * 「反馈 / 申诉」页的**展示用元数据 + 小组件**（2026-10-16 从 `pages/Feedback.tsx` 抽出）。
 *
 * 为什么抽出来：Feedback.tsx 已经 700 行出头，是前端最大的页面。把这种
 * 「纯静态、不碰 state」的东西挪走，页面里就只剩真正的业务逻辑，读起来清楚些。
 * 这些内容没有任何副作用，抽出来风险为零。
 */

export const KIND_OPTIONS: IDropdownOption[] = [
  { key: 'suggestion', text: '意见 / 建议（想加点什么、哪里不顺手）' },
  { key: 'bug', text: '问题反馈（哪里点不开、数据不对）' },
  { key: 'appeal', text: '积分申诉（对某条加减分有疑问）' },
];

/** 2026-09-29（站长第 3 条）：管理反馈的「时间」筛选 */
export const RANGE_OPTIONS: IDropdownOption[] = [
  { key: 'all', text: '全部时间' },
  { key: 'today', text: '今天' },
  { key: 'week', text: '近 7 天' },
  { key: 'month', text: '近 30 天' },
];

export const STATUS_FILTER: IDropdownOption[] = [
  { key: '', text: '全部' },
  { key: 'pending', text: '待处理' },
  { key: 'done', text: '已处理' },
  { key: 'rejected', text: '已驳回' },
];

export const STATUS_STYLE: Record<string, { color: string; background: string }> = {
  pending: { color: '#ffffff', background: '#c50f1f' },
  done: { color: '#ffffff', background: '#107c10' },
  rejected: { color: '#ffffff', background: '#8a8886' },
};

export const KIND_STYLE: Record<string, { color: string; background: string }> = {
  suggestion: { color: '#005a9e', background: '#eff6fc' },
  bug: { color: '#8a4b00', background: '#fff4ce' },
  appeal: { color: '#a80000', background: '#fdf3f4' },
};

export const Badge = ({ text, color, background }: { text: string; color: string; background: string }) => (
  <span
    style={{
      display: 'inline-block',
      padding: '1px 8px',
      borderRadius: 10,
      fontSize: 12,
      fontWeight: 600,
      color,
      background,
      whiteSpace: 'nowrap',
    }}
  >
    {text}
  </span>
);
