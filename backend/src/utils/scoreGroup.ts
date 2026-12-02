/**
 * 换小组时「积分跟着人走」—— 2026-12-02 新增
 *
 * 背景：以前把学生换到别的小组只改 `user.groupId`，他的积分记录还挂在旧组上：
 * 新组看不到他的分，旧组白拿一份 —— 等于「人走了，分留在了原来的组」。
 *
 * 现在：只要一个人被放进某个小组（新建分组 / 批量分组 / 改学生资料里的「所属小组」），
 * 就把他在这个结算周期里**还没归档**的积分记录一起搬到新组。效果正好是站长要的：
 *   新小组 += 他的分；旧小组 −= 他的分。
 *
 * ⚠️ 只搬 `archived: false` 的：
 *   · 已归档的是历史快照（周结算时写进 WeeklyArchive），搬了会篡改过去几周的榜；
 *   · 未归档的正好就是排行榜当前统计的那批（结算一次才清零）。
 *
 * 用 `groupId: { not: toGroupId }` 而不是只搬「旧组那一批」：这样「先移出小组、过几天再加进
 * 别的小组」也能把分带过去（移出时 groupId 变成 null，旧组信息已经丢了）。
 */
import type { Prisma } from '@prisma/client';

/** 把某人未结算的积分记录全部归到 toGroupId 名下，返回搬了几条 */
export const claimUnarchivedScores = async (
  tx: Prisma.TransactionClient,
  userId: number,
  toGroupId: number,
): Promise<number> => {
  const result = await tx.scoreRecord.updateMany({
    where: { userId, archived: false, groupId: { not: toGroupId } },
    data: { groupId: toGroupId },
  });
  return result.count;
};
