/**
 * 值日公告文字的生成规则（2026-10-16 从前 dutyService 抽出，单独成文件）。
 *
 * 为什么要抽出来：这段文字**前后端各要生成一份**——
 *   · 后端：真正保存 / 发布值日公告时用（`services/dutyService.ts`）；
 *   · 前端：值日安排在编辑时的「公告预览」用（`pages/DutySchedule.tsx`）。
 * 以前两份各写各的，很容易改一边忘一边，出现「预览的和发出去的不一样」。
 * 现在两边都以本文件为唯一口径，并可用 `工具\check-parity.mjs` 自动比对输出。
 *
 * ⚠️ 改这里时，`frontend/src/utils/dutyNotice.ts` 必须同步改（脚本会报警）。
 */

export const DUTY_NOTICE_KEY = 'duty.notice';

export const DEFAULT_DUTY_NOTICE = [
  '上午七点到校',
  '下午两点到校',
  '注意：上午上操时以及上午放学也要值日，由组内协调。',
].join('\n');

/** 生成文字时用得到的一行（后端是 DutyAssignment 的字段名） */
export interface DutyNoticeRow {
  memberName: string;
  dutyType?: string | null;
  nightShift?: string | null;
}

/**
 * 生成值日安排文字 —— 完全按老师通知的格式：
 *
 * 本周由同学20组值日
 * 室内：
 * 　　扫地：同学42 五晚留
 * 室外：
 * 　　雷晓雷 三、四晚留
 * 上午七点到校
 */
export const buildDutyNoticeText = (
  label: string,
  indoor: DutyNoticeRow[],
  outdoor: DutyNoticeRow[],
  notice?: string,
): string => {
  const lines: string[] = [`本周由${label}值日`];

  const nightText = (value?: string | null) => (value && value.trim() ? ` ${value.trim()}晚留` : '');

  if (indoor.length > 0) {
    lines.push('室内：');
    indoor.forEach((item) => {
      lines.push(`　　${item.dutyType ? `${item.dutyType}：` : ''}${item.memberName}${nightText(item.nightShift)}`);
    });
  }

  if (outdoor.length > 0) {
    lines.push('室外：');
    outdoor.forEach((item) => {
      lines.push(`　　${item.memberName}${nightText(item.nightShift)}`);
    });
  }

  if (indoor.length === 0 && outdoor.length === 0) {
    lines.push('（本周值日人员待安排）');
  }

  const footer = (notice ?? DEFAULT_DUTY_NOTICE).trim();
  if (footer) lines.push(footer);

  return lines.join('\n');
};
