import cron from 'node-cron';
import { Prisma } from '@prisma/client';
import prisma from '../utils/prisma';
import { getWeekStart, getSemesterWeekNumber } from '../utils/constants';
import { emitToAll } from '../socket';
import { createAnnouncement } from '../services/announcementService';
import { clearThisWeekSkip, shouldRunAutoSettle } from '../services/scoreService';
import { getSemesterStart } from '../services/settingService';
import { buildAwardsSnapshot } from '../services/awardService';

/**
 * 每周五 23:59:59：排行榜存档 + 积分归零
 * 1. 查询当前所有用户的积分汇总
 * 2. 快照写入 WeeklyArchive
 * 3. ScoreRecord 标记为已归档（相当于清零，历史仍可查）
 * 4. 发一条普通公告（全班可见的消息统一走公告；公告本身会带一条普通小提醒，不重点提示）
 *
 * 时间点 2026-09-21 从「周一 17:00」改成「周五 23:59:59」：
 * 周五放学前结算完，周末两周内的加分就会算到下一周（周一到周日一周）。
 */
export const runWeeklyReset = async (operatorId?: number) => {
  const weekStart = getWeekStart();
  // 2026-09-28：周次一律用「开学第几周」（以前是日历周次，公告里会出现「第 39 周结束」）
  const semesterWeek = getSemesterWeekNumber(weekStart, await getSemesterStart());
  const scoreRecords = await prisma.scoreRecord.findMany({
    where: { archived: false },
    select: { userId: true, value: true },
  });

  const totals = new Map<number, number>();
  scoreRecords.forEach((r) => totals.set(r.userId, (totals.get(r.userId) ?? 0) + r.value));

  // 2026-12-16 深夜：积分清空前先把本轮标兵 / 之星定格，跟着这次存档一起保存。
  // 必须在 upsert 和 archived 更新之前算，否则这一轮的分已经没了。
  const awards = await buildAwardsSnapshot({ weekStart, weekNumber: semesterWeek });

  const groups = await prisma.group.findMany({
    include: {
      members: { select: { id: true, name: true, studentId: true } },
    },
    orderBy: { id: 'asc' },
  });

  const snapshot = {
    generatedAt: new Date().toISOString(),
    weekStart: weekStart.toISOString(),
    weekNumber: semesterWeek,
    // AwardSnapshot 是 interface，Prisma 的 InputJsonValue 要求索引签名；写库前转一下即可
    awards: awards as unknown as Prisma.InputJsonValue,
    groups: groups
      .map((g) => ({
        id: g.id,
        name: g.name,
        total: g.members.reduce((sum, m) => sum + (totals.get(m.id) ?? 0), 0),
        members: g.members
          .map((m) => ({ id: m.id, name: m.name, studentId: m.studentId, score: totals.get(m.id) ?? 0 }))
          .sort((a, b) => b.score - a.score),
      }))
      .sort((a, b) => b.total - a.total),
  };

  await prisma.weeklyArchive.upsert({
    where: { weekStart },
    create: { weekStart, snapshot },
    update: { snapshot },
  });

  const archived = await prisma.scoreRecord.updateMany({
    where: { archived: false },
    data: { archived: true },
  });

  // 2026-09-24 修落款：以前不管谁点的结算，作者都取「最早创建的超管账号」（= admin「霍乐」）。
  // 现在优先用「谁点的」；定时任务（cron，没人操作）**传 null**，前端显示「系统」。
  // 2026-12-05 再修：以前 cron 会回退到最早创建的超管，于是服务器自动清零却署名了老师（霍乐），
  // 站长问「明明是服务器清零的，为什么署名是霍乐」——就是把人的名字安在了机器动作上。
  await createAnnouncement({
    title: `本周积分已清零（第 ${snapshot.weekNumber} 周结束）`,
    content:
      '上周排行榜已存档，可以在「排行榜 → 历史存档」里查看。新的一周开始啦，继续加油！',
    type: 'normal',
    authorId: operatorId ?? null,
    notify: false,
  });
  emitToAll('score:updated', { userId: 0, groupId: 0, value: 0, newValue: 0 });

  console.log(`[cron] 周积分归零完成：归档 ${archived.count} 条记录，${groups.length} 个小组`);
  await clearThisWeekSkip();
  return { archivedCount: archived.count, groups: groups.length };
};

/** 注册所有定时任务 */
export const initCronJobs = () => {
  const timezone = process.env.TZ || 'Asia/Shanghai';

  // 每周五 23:59:59：先问一下设置要不要自动结算（2026-09-23 起默认「手动结算」= 不自动跑）
  cron.schedule(
    '59 59 23 * * 5',
    () => {
      shouldRunAutoSettle()
        .then(async (decision) => {
          if (!decision.run) {
            console.log(`[cron] 本周不自动结算：${decision.reason}`);
            return;
          }
          await runWeeklyReset();
        })
        .catch((err) => console.error('[cron] 周积分归零失败', err));
    },
    { timezone },
  );

  console.log(
    `[cron] 定时任务已注册（时区 ${timezone}）：周五 23:59:59 积分结算（默认手动，可在积分管理里打开自动）`,
  );
};
