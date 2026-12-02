/**
 * 排行榜排序 / 名次 —— 全项目**唯一一份**口径
 *
 * 2026-10-15 新增：以前「小组排行榜」和「我的小组 → 小组排名」各写了一套排序，
 * 同一个组一边显示「并列第 2」、一边显示「第 4」（站长 2026-10-15 第 2 条）。
 * 现在统一走这里，谁也别再自己写一套。
 *
 * 并列规则（2026-09-23 立，2026-10-15 补学号口径，2026-10-18 改成小组 5 级，
 * 2026-12-02 站长重新定成小组 4 级：平均分优先）：
 *   · 学生榜：先比总分 → 同分按**学号升序**（数字按数值比：7 在 17 前面）→ 都一样才并列
 *   · 小组榜（4 级）：① 平均分高（2 位小数）② 平均分同 → 总分高 ③ 再同 → 扣分少的在前
 *     ④ 再同 → 按组名拼音（首字）
 *   · 并列名次不跳号（5、5、6）
 */

/** 学号比较：数字按数值大小（7 < 17 < 27 < 100）；非纯数字则退化成本地化比较 */
export const compareStudentId = (a: string, b: string): number =>
  a.localeCompare(b, 'zh-Hans-CN', { numeric: true });

/**
 * 学号排序（列表用）—— 2026-10-16 补。
 *
 * Prisma 里写 `orderBy: { studentId: 'asc' }` 是按**字符串**排的：学号会变成
 * "1, 10, 11, …, 19, 2, 20…"（站长 2026-10-16 报的：加减分 / 批量操作两个弹窗的学生列表）。
 * 学号是字符串列，数据库排不了数值序，所以取回来之后用这个再排一次。
 */
export const sortByStudentId = <T>(rows: T[], getId: (row: T) => string): T[] =>
  [...rows].sort((a, b) => compareStudentId(getId(a), getId(b)));

export interface GroupRankRow {
  score: number;
  deductionTotal: number;
  groupName: string;
  /** 组内人数（算平均分用） */
  memberCount?: number;
}

/**
 * 小组平均分（总分 ÷ 人数），**保留 2 位小数**（精确到 0.01）。
 * 2026-12-02 站长改：平均分从「第 3 级并列规则」升成**第 1 排序键**。
 */
export const groupAverage = (r: GroupRankRow): number => {
  const count = r.memberCount ?? 0;
  if (count <= 0) return 0;
  return Math.round((r.score / count) * 100) / 100;
};

/**
 * 小组排行（2026-12-02 站长重新定的规则，共 4 级）：
 *   ① 平均分高（总分 ÷ 人数，精确到 0.01）
 *   ② 平均分相同 → 总分高
 *   ③ 再相同 → **扣分少**的在前
 *      （deductionTotal 存的是负数，越接近 0 扣得越少 → 按它降序就是「扣分少的在前」）
 *   ④ 再相同 → 按小组名（首字拼音）排
 * 学生排行不走这里，学生只按分数排。
 */
export const sortGroups = <T extends GroupRankRow>(rows: T[]): T[] =>
  [...rows].sort(
    (a, b) =>
      groupAverage(b) - groupAverage(a) ||
      b.score - a.score ||
      b.deductionTotal - a.deductionTotal ||
      a.groupName.localeCompare(b.groupName, 'zh-Hans-CN'),
  );

/**
 * 给**已排好序**的行贴名次。
 * @param sequential true = 按顺序给 1、2、3…（「一条积分记录都没有」时用；
 *        否则会全部并列第 1，领奖台会把整个列表吞掉）
 */
export const applyRanks = <T>(
  rows: T[],
  keyOf: (row: T) => string,
  sequential = false,
): (T & { rank: number })[] => {
  let rank = 0;
  let prev: string | null = null;
  return rows.map((row, index) => {
    if (sequential) return { ...row, rank: index + 1 };
    const key = keyOf(row);
    if (prev === null || key !== prev) rank += 1;
    prev = key;
    return { ...row, rank };
  });
};

/** 并列判定：总分 + 扣分 + 平均分(2 位) + 组名 全一样才算并列 */
export const groupRankKey = (r: GroupRankRow) =>
  `${r.score}|${r.deductionTotal}|${groupAverage(r).toFixed(2)}|${r.groupName}`;
