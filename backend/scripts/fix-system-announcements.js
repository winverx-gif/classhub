#!/usr/bin/env node
/**
 * 把「每周积分已清零」这类**系统自动发布**的公告，落款改成「系统」—— 2026-12-05
 *
 * 背景：以前 cron 结算时会借用「最早创建的超管账号」（id=1，老师账号「霍乐」）当作者，
 * 于是服务器自己清零，公告却署名了老师。现在代码已经改成 `authorId = null`，
 * 前端显示「系统」。但**已经发出去的旧公告**还挂着那个人的 id，这个脚本补一刀。
 *
 * 用法（数据库所在的笔记本上，backend 目录）：
 *   node scripts/fix-system-announcements.js              # 只预览：哪些公告会被改成系统
 *   node scripts/fix-system-announcements.js --apply      # 真改
 *
 * 只动标题以「本周积分已清零」开头的公告，不碰别的手发公告。
 */
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

const main = async () => {
  const rows = await prisma.announcement.findMany({
    where: { title: { startsWith: '本周积分已清零' }, authorId: { not: null } },
    select: { id: true, title: true, createdAt: true, author: { select: { name: true } } },
    orderBy: { createdAt: 'asc' },
  });

  if (rows.length === 0) {
    console.log('没有需要改的公告（已经都是「系统」或没有这类公告）。');
    return;
  }

  console.table(
    rows.map((r) => ({
      id: r.id,
      标题: r.title,
      现在署名: r.author?.name ?? '系统',
      时间: r.createdAt.toISOString().slice(0, 16).replace('T', ' '),
    })),
  );

  if (!APPLY) {
    console.log(`\n共 ${rows.length} 条待改；确认后加 --apply 真正写入。`);
    return;
  }

  const result = await prisma.announcement.updateMany({
    where: { id: { in: rows.map((r) => r.id) } },
    data: { authorId: null },
  });
  console.log(`✅ 已把 ${result.count} 条公告的落款改成「系统」。`);
};

main()
  .catch((error) => {
    console.error('执行失败：', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
