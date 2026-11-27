/**
 * 学号比较（2026-10-16 新增）—— 数字按**数值**比：7 < 17 < 100。
 *
 * ⚠️ 别直接用 `a.studentId.localeCompare(b.studentId)`：那是按**字符串**比，
 * 学号会排成「1, 10, 11, …, 19, 2, 20…」。
 * 后端对应的是 `backend/src/utils/ranking.ts` 里的 `compareStudentId`，两边口径要一致。
 */
export const compareStudentId = (a: string, b: string): number =>
  a.localeCompare(b, 'zh-Hans-CN', { numeric: true });
