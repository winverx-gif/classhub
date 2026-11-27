#!/usr/bin/env node
/**
 * ⚠️ 已过时：ClassHub 现在「正在使用」邮箱功能，别再跑这个脚本了。
 *
 * 历史背景：
 *   有一阵子项目里没有「忘记密码 / 绑定邮箱」功能，这个脚本用来清掉它留下的
 *   users.email 字段和 email_codes 表。现在功能又加回来了（可选开启），
 *   如果再执行清理，会把同学们绑好的邮箱和验证码记录一起删掉（班级数据不受影响，
 *   但绑定邮箱的同学要重新绑一次）。
 *
 * 所以现在的行为是：
 *   · 直接跑：只打印提醒，什么都不做；
 *   · node scripts/drop-email-reset.js --force：确实要彻底关掉邮箱功能时才用。
 *
 * 顺带一提：想「关闭」邮箱找回功能，不必删字段——把 backend/.env 里的
 * SMTP_HOST / SMTP_USER / SMTP_PASS 三行清空就自动关闭了（前端入口也会自动收起）。
 */
const path = require('path');
const fs = require('fs');

const forced = process.argv.includes('--force');

if (!forced) {
  console.log('');
  console.log('=== 这个脚本已经过时了，本次什么都没做 ===');
  console.log('');
  console.log('ClassHub 目前启用了「邮箱验证码找回密码 / 绑定邮箱」（可选功能），');
  console.log('users.email 字段和 email_codes 表都在正常使用中。');
  console.log('');
  console.log('· 只是想关掉这个功能：把 backend/.env 里的 SMTP_HOST、SMTP_USER、SMTP_PASS 清空即可，');
  console.log('  不用动数据库（清空后前端也会自动隐藏「忘记密码」入口）。');
  console.log('· 确实要连字段一起删掉：node scripts/drop-email-reset.js --force');
  console.log('');
  process.exit(0);
}

const envPath = path.join(__dirname, '..', '.env');
if (!fs.existsSync(envPath)) {
  console.error('❌ 没找到 backend/.env，请先配置好数据库连接');
  process.exit(1);
}
require('dotenv').config({ path: envPath });

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

(async () => {
  console.log('');
  console.log('=== 强制清理「邮箱找回密码」留下的数据库对象 ===');
  try {
    await prisma.$executeRawUnsafe('DROP TABLE IF EXISTS "email_codes"');
    console.log('  ✔ 已删除表 email_codes（如果本来就没有，这里也不会报错）');

    await prisma.$executeRawUnsafe('ALTER TABLE "users" DROP COLUMN IF EXISTS "email"');
    console.log('  ✔ 已删除 users 表的 email 字段');
    console.log('');
    console.log('完成。班级数据（学生、小组、积分、公告……）完全没有被改动。');
    console.log('提醒：下次跑 prisma db push 时，它会按 schema 把这两个对象再建回来。');
  } catch (err) {
    console.error('❌ 清理失败：' + (err instanceof Error ? err.message : err));
    console.error('   常见原因：PostgreSQL 没启动 / .env 里的密码不对');
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
