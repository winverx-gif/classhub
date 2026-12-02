#!/usr/bin/env node
/**
 * 修「换小组后积分还挂在旧小组」—— 2026-12-02 加
 *
 * 背景：2026-12-02 之前，把学生换到别的小组只改 user.groupId，他没结算的积分记录
 * 还挂在旧组上。于是：新组看不到他的分，旧组白拿一份 —— 站长看到的就是「分没了」。
 *
 * 现在的代码（groupService / userService）已经在换组时把未结算的记录一起搬走；
 * 但**之前被换过的人**还留着重影，这个脚本补这一刀。
 *
 * 只动 archived = false 的记录（已归档的是历史快照，不碰）。
 *
 * 用法（在 backend 目录、数据库所在的笔记本上跑）：
 *   node scripts/fix-group-scores.js                    # 只预览：谁的分挂错了、错了几条
 *   node scripts/fix-group-scores.js --apply            # 真正写库
 *   node scripts/fix-group-scores.js --student 王小明 --apply
 *   node scripts/fix-group-scores.js --student 12 --apply   # 也可以给 id
 */
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

const readArg = (name) => {
  const index = process.argv.indexOf(name);
  return index > -1 ? process.argv[index + 1] : null;
};

const studentArg = readArg('--student');

const main = async () => {
  const where = { isTeacher: false, groupId: { not: null } };
  if (studentArg) {
    const id = Number(studentArg);
    where.OR = Number.isInteger(id) && String(id) === studentArg
      ? [{ id }, { name: studentArg }]
      : [{ name: studentArg }, { studentId: studentArg }];
  }

  const users = await prisma.user.findMany({
    where,
    select: { id: true, name: true, studentId: true, groupId: true, group: { select: { name: true } } },
    orderBy: [{ groupId: 'asc' }, { studentId: 'asc' }],
  });

  if (users.length === 0) {
    console.log('没找到匹配的学生。');
    return;
  }

  let affectedUsers = 0;
  let affectedRecords = 0;

  for (const user of users) {
    const rows = await prisma.scoreRecord.findMany({
      where: { userId: user.id, archived: false, groupId: { not: user.groupId } },
      select: { groupId: true, value: true },
    });
    if (rows.length === 0) continue;

    const groups = await prisma.group.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.groupId))] } } });
    const nameOf = new Map(groups.map((g) => [g.id, g.name]));
    const byGroup = new Map();
    rows.forEach((row) => {
      const item = byGroup.get(row.groupId) ?? { count: 0, total: 0 };
      item.count += 1;
      item.total += row.value;
      byGroup.set(row.groupId, item);
    });

    affectedUsers += 1;
    affectedRecords += rows.length;
    console.log(`\n${user.name}（学号 ${user.studentId}，id ${user.id}）→ 现在在「${user.group?.name ?? '未分组'}」`);
    for (const [groupId, item] of byGroup) {
      console.log(`  旧组「${nameOf.get(groupId) ?? groupId}」还挂着 ${item.count} 条 / ${item.total > 0 ? '+' : ''}${item.total} 分`);
    }

    if (APPLY) {
      const result = await prisma.scoreRecord.updateMany({
        where: { userId: user.id, archived: false, groupId: { not: user.groupId } },
        data: { groupId: user.groupId },
      });
      console.log(`  ✅ 已搬 ${result.count} 条到「${user.group?.name}」`);
    }
  }

  console.log('');
  if (affectedUsers === 0) {
    console.log('检查完了：没有「分挂在旧组」的学生，不用修。');
    return;
  }
  console.log(
    `${APPLY ? '已修' : '发现'} ${affectedUsers} 人、${affectedRecords} 条积分记录${
      APPLY ? '。' : '；确认无误后加 --apply 真正执行。'
    }`,
  );
};

main()
  .catch((error) => {
    console.error('执行失败：', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
