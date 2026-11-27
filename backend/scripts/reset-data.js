#!/usr/bin/env node
/**
 * 清理演示数据 / 测试账号（直接连数据库，不依赖 psql）
 *
 * 用法（在 backend 目录下执行，数据库在哪台电脑就在哪台跑）：
 *   node scripts/reset-data.js                       # 预演：只列出会被删除的内容，不动数据
 *   node scripts/reset-data.js --yes                 # 删除演示数据 + user/ncx 等测试账号
 *   node scripts/reset-data.js --names a,b --yes     # 指定要删的额外账号名
 *   node scripts/reset-data.js --all --yes           # 清空全部业务数据（全新开始，ID 重新从 1 计）
 *   node scripts/reset-data.js --admin admin 密码     # 创建/重置超级管理员账号
 *
 * 组合示例（推荐的真实上线流程）：
 *   node scripts/reset-data.js --all --yes --admin admin 你的密码
 */
const path = require('path');
const bcrypt = require('bcryptjs');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// seed 脚本造的演示数据
const DEMO_STUDENT_IDS = [
  '2024001', '2024002', '2024003', '2024004', '2024005',
  '2024006', '2024007', '2024008', '2024009',
];
const DEMO_GROUP_NAMES = ['第一组', '第二组', '第三组'];
const DEMO_ANNOUNCEMENT_TITLE = '欢迎使用班级小组积分管理系统';

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const getValue = (flag, fallback = null) => {
  const index = args.indexOf(flag);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const modeAll = has('--all');
const confirmed = has('--yes');
const extraNames = getValue('--names', 'user,ncx')
  .split(',')
  .map((v) => v.trim())
  .filter(Boolean);

// --admin <学号> <密码>
const adminIndex = args.indexOf('--admin');
const adminStudentId = adminIndex >= 0 ? args[adminIndex + 1] : null;
const adminPassword = adminIndex >= 0 ? args[adminIndex + 2] : null;

const line = () => console.log('─'.repeat(60));

const upsertAdmin = async () => {
  if (!adminStudentId) return;
  if (!adminPassword || adminPassword.length < 6) {
    console.error('❌ --admin 后面要跟「学号 密码」，密码至少 6 位');
    process.exit(1);
  }
  const hashed = await bcrypt.hash(adminPassword, 10);
  const user = await prisma.user.upsert({
    where: { studentId: adminStudentId },
    update: { role: 'SUPER_ADMIN', password: hashed, groupId: null },
    create: {
      name: adminStudentId === 'admin' ? '班主任' : adminStudentId,
      studentId: adminStudentId,
      password: hashed,
      role: 'SUPER_ADMIN',
    },
  });
  console.log(`✅ 超级管理员已就绪：${user.name}（学号 ${user.studentId}）`);
};

const main = async () => {
  if (!process.env.DATABASE_URL) {
    console.error('❌ 未找到 DATABASE_URL，请确认 backend/.env 存在');
    process.exit(1);
  }

  const dbLabel = process.env.DATABASE_URL.replace(/\/\/([^:]+):[^@]+@/, '//$1:******@');
  console.log(`\n数据库：${dbLabel}\n`);

  // ---------- 预演：列出将被删除的内容 ----------
  console.log('将要删除的内容：');
  console.log('');

  if (modeAll) {
    const [users, groups, scores, duties, announcements, notifications, archives] = await Promise.all([
      prisma.user.count(),
      prisma.group.count(),
      prisma.scoreRecord.count(),
      prisma.dutyRecord.count(),
      prisma.announcement.count(),
      prisma.notification.count(),
      prisma.weeklyArchive.count(),
    ]);
    console.log(`  [清空模式] 全部业务数据：`);
    console.log(`    用户 ${users} 个 / 小组 ${groups} 个 / 积分记录 ${scores} 条 / 值日记录 ${duties} 条`);
    console.log(`    公告 ${announcements} 条 / 通知 ${notifications} 条 / 排行榜存档 ${archives} 条`);
  } else {
    const demoUsers = await prisma.user.findMany({
      where: {
        OR: [{ studentId: { in: DEMO_STUDENT_IDS } }, { name: { in: extraNames } }],
      },
      include: { group: { select: { name: true } } },
    });
    const demoGroups = await prisma.group.findMany({ where: { name: { in: DEMO_GROUP_NAMES } } });

    if (demoUsers.length === 0 && demoGroups.length === 0) {
      console.log('  没有找到需要清理的演示数据 / 测试账号');
    }
    demoUsers.forEach((u) => {
      console.log(`  账号：${u.name}（学号 ${u.studentId}）${u.group ? ' · 小组 ' + u.group.name : ''} · 角色 ${u.role}`);
    });
    demoGroups.forEach((g) => console.log(`  小组：${g.name}`));
    console.log(`  公告：「${DEMO_ANNOUNCEMENT_TITLE}」（如存在）`);
    console.log(`  配置：值日轮换顺序（会被重置，之后需要在「值日安排」页重新设置）`);
  }

  console.log('');
  line();

  if (!confirmed) {
    console.log('以上是预演结果，没有做任何修改。');
    console.log('确认无误后，加上 --yes 再执行一次即可删除：');
    console.log(`  node scripts/reset-data.js ${modeAll ? '--all ' : ''}--yes`);
    return;
  }

  // ---------- 执行删除 ----------
  if (modeAll) {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "users", "groups", "score_records", "weekly_archives", "announcements", "duty_records", "notifications", "settings" RESTART IDENTITY CASCADE',
    );
    console.log('✅ 已清空全部业务数据（ID 重新从 1 开始）');
  } else {
    const userResult = await prisma.user.deleteMany({
      where: { OR: [{ studentId: { in: DEMO_STUDENT_IDS } }, { name: { in: extraNames } }] },
    });
    const groupResult = await prisma.group.deleteMany({ where: { name: { in: DEMO_GROUP_NAMES } } });
    const announcementResult = await prisma.announcement.deleteMany({ where: { title: DEMO_ANNOUNCEMENT_TITLE } });
    const settingResult = await prisma.setting.deleteMany({
      where: { key: { in: ['duty.rotationOrder', 'duty.rotationIndex'] } },
    });

    console.log(`✅ 已删除账号 ${userResult.count} 个（含其积分记录、通知）`);
    console.log(`✅ 已删除演示小组 ${groupResult.count} 个（含组内值日记录；原组内其他成员变为未分组）`);
    console.log(`✅ 已删除演示公告 ${announcementResult.count} 条`);
    console.log(`✅ 已重置值日轮换配置 ${settingResult.count} 项`);
  }

  await upsertAdmin();
};

main()
  .catch((err) => {
    console.error('\n❌ 执行失败：', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
