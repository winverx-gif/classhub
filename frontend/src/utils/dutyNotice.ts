/**
 * 值日公告文字的生成规则（2026-10-16 从 `pages/DutySchedule.tsx` 抽出）。
 *
 * 前端这份**只用于值日安排在编辑时的「公告预览」**；真正发出去的文字由后端
 * `backend/src/utils/dutyNotice.ts` 生成。两份规则必须逐字一致
 * （`工具\check-parity.mjs` 会自动比对，对不上会报警）。
 *
 * ⚠️ 改这里时，后端那份也要同步改。
 */

/** 生成文字时用得到的一行（前端是编辑区的 Row） */
export interface DutyNoticeRow {
  name: string;
  dutyType: string;
  nightShift: string;
}

/** 按老师的格式拼出值日安排文字（与后端生成规则一致） */
export const buildDutyNoticeText = (
  label: string,
  indoor: DutyNoticeRow[],
  outdoor: DutyNoticeRow[],
  notice: string,
): string => {
  const night = (value: string) => (value.trim() ? ` ${value.trim()}晚留` : '');
  const lines: string[] = [`本周由${label}值日`];

  const validIndoor = indoor.filter((r) => r.name.trim());
  const validOutdoor = outdoor.filter((r) => r.name.trim());

  if (validIndoor.length > 0) {
    lines.push('室内：');
    validIndoor.forEach((r) => {
      lines.push(`　　${r.dutyType.trim() ? `${r.dutyType.trim()}：` : ''}${r.name.trim()}${night(r.nightShift)}`);
    });
  }
  if (validOutdoor.length > 0) {
    lines.push('室外：');
    validOutdoor.forEach((r) => lines.push(`　　${r.name.trim()}${night(r.nightShift)}`));
  }
  if (validIndoor.length === 0 && validOutdoor.length === 0) {
    lines.push('（本周值日人员待安排）');
  }
  if (notice.trim()) lines.push(notice.trim());

  return lines.join('\n');
};
