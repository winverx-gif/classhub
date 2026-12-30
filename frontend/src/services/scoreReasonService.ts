import { request } from './api';
import type { ScoreAspect } from '../types';

/**
 * 事由类型（2026-10-16 新增）—— **只分两类**：
 *   · positive 积极 —— 只能用于加分
 *   · negative 消极 —— 只能用于扣分
 * 升级前的老事由一律先算「积极」（表默认值），到「常用事由管理」里改一下即可。
 */
export type ScoreReasonKind = 'positive' | 'negative';

/** 一条「常用事由」 */
export interface ScoreReason {
  id: number;
  text: string;
  sortOrder: number;
  kind: ScoreReasonKind;
  /** 2026-12-16：默认归到哪个方面（纪律 / 卫生 / 课堂 / 学业 / 活动 / other） */
  aspect: ScoreAspect;
  /** 2026-12-25：默认分值（正整数）；null / 没填 = 不自动带分 */
  value?: number | null;
}

/** 类型下拉的选项（管理界面、分组标题都用它） */
export const SCORE_REASON_KIND_OPTIONS: { key: ScoreReasonKind; text: string }[] = [
  { key: 'positive', text: '积极（只能加分）' },
  { key: 'negative', text: '消极（只能扣分）' },
];

export const scoreReasonKindLabel = (kind: ScoreReasonKind): string =>
  SCORE_REASON_KIND_OPTIONS.find((item) => item.key === kind)?.text ?? '积极（只能加分）';

/** 查看（所有登录用户都能看，加减分表单要用） */
export const fetchScoreReasons = () =>
  request<ScoreReason[]>({ url: '/score-reasons', method: 'GET' });

/** 新增（需要「积分管理」权限）。不传类型就按「积极」，不传方面就按「其他」 */
export const createScoreReason = (
  text: string,
  kind: ScoreReasonKind = 'positive',
  aspect: ScoreAspect = 'other',
  value?: number | null,
) =>
  request<ScoreReason>({
    url: '/score-reasons',
    method: 'POST',
    data: { text, kind, aspect, ...(value !== undefined ? { value } : {}) },
  });

/**
 * 改名 / 改类型 / 改方面。
 * 不传 kind = 保持原类型；不传 aspect = 保持原方面（只改名时不会把归类弄丢）。
 * 改方面时后端会把**本周已记的这条事由**一起挪到新方面。
 */
export const updateScoreReason = (
  id: number,
  text: string,
  kind?: ScoreReasonKind,
  aspect?: ScoreAspect,
  value?: number | null,
) =>
  request<ScoreReason>({
    url: `/score-reasons/${id}`,
    method: 'PUT',
    data: {
      text,
      ...(kind ? { kind } : {}),
      ...(aspect ? { aspect } : {}),
      ...(value !== undefined ? { value } : {}),
    },
  });

/** 删除 */
export const deleteScoreReason = (id: number) =>
  request<{ id: number; text: string }>({ url: `/score-reasons/${id}`, method: 'DELETE' });

/** 上移 / 下移 */
export const moveScoreReason = (id: number, direction: 'up' | 'down') =>
  request<{ moved: boolean }>({ url: `/score-reasons/${id}/move`, method: 'POST', data: { direction } });

/**
 * 「事由类型」和「加分 / 扣分」搭不搭的检查（2026-10-16）。
 *
 * 返回 null = 没问题；返回字符串 = 要显示给用户的提示。
 * 手写的、不在清单里的事由不做限制（清单里没有它，也就无从判断它算哪一类）。
 */
export const reasonSignConflict = (list: ScoreReason[], text: string, sign: 1 | -1): string | null => {
  const value = text.trim();
  if (!value) return null;
  const found = list.find((item) => item.text === value);
  if (!found) return null;
  if (found.kind === 'positive' && sign < 0) return `「${found.text}」是积极事由，只能用于加分`;
  if (found.kind === 'negative' && sign > 0) return `「${found.text}」是消极事由，只能用于扣分`;
  return null;
};
