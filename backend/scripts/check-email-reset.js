#!/usr/bin/env node
/**
 * 一站式自检：邮箱找回密码「为什么测试不成功」
 *
 * 用法（在 backend 目录里执行，需要先编译过一次）：
 *   node scripts/check-email-reset.js                    # 只查配置和数据库状态
 *   node scripts/check-email-reset.js 你的邮箱@qq.com     # 顺便检查这个邮箱有没有绑定，并发一封测试邮件
 *
 * 它会依次检查这 5 件事（这正是「忘记密码」成功发信的全部前提）：
 *   1. backend/.env 里 SMTP_* 四项是否都填了（没填 = 功能关闭）
 *   2. 这个邮箱有没有绑定到某个账号（**没绑定就一定发不出验证码**，这是安全设计）
 *   3. 数据库里一共绑了几个邮箱
 *   4. 真的连一次邮箱服务器，发一封测试邮件
 *   5. 把剩下的注意事项列出来（重启后端 / 验证码 10 分钟 / 60 秒冷却 / 24 小时额度）
 */
const path = require('path');
const fs = require('fs');

const backend = path.join(__dirname, '..');
const envPath = path.join(backend, '.env');

const ok = (t) => console.log('  ✔ ' + t);
const bad = (t) => console.log('  ✘ ' + t);
const info = (t) => console.log('    ' + t);

console.log('');
console.log('=== 邮箱找回密码 · 自检 ===');

if (!fs.existsSync(envPath)) {
  bad('没找到 backend/.env，请先配置好（或跑项目根目录的 setup-smtp.ps1）');
  process.exit(1);
}
require('dotenv').config({ path: envPath });
info('配置文件：' + envPath);
console.log('');

// ---------- 1. SMTP 配置 ----------
console.log('【1/5】发信邮箱配置');
const mailerPath = path.join(backend, 'dist', 'src', 'utils', 'mailer.js');
if (!fs.existsSync(mailerPath)) {
  bad('还没编译过（找不到 dist/src/utils/mailer.js）');
  info('先编译：cd backend && npm run build');
  info('或者在项目根目录执行：powershell -ExecutionPolicy Bypass -File .\\start-prod.ps1 -Rebuild');
  process.exit(1);
}
const mailer = require(mailerPath);
const status = mailer.describeMailConfig();
if (!status.enabled) {
  bad('没开启：SMTP_HOST / SMTP_USER / SMTP_PASS 至少有一项是空的');
  info('这种情况下网站上的「忘记密码？」入口会自动收起，学生只会看到「找站长/班主任重置」');
  info('开启方法：项目根目录跑一次 setup-smtp.ps1，然后重启后端');
  info('（或者手动在 backend\\.env 里填 SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASS）');
} else {
  ok(`已配置：${status.host}:${status.port}（${status.secure ? 'SSL' : '非 SSL / 自动 STARTTLS'}）`);
  info('发件地址：' + status.from);
}

// ---------- 2 & 3. 数据库里的绑定情况 ----------
console.log('');
console.log('【2/5】这个邮箱有没有绑定账号？');
const email = (process.argv[2] || '').trim().toLowerCase();

(async () => {
  let prisma = null;
  try {
    const { PrismaClient } = require('@prisma/client');
    prisma = new PrismaClient();
  } catch (err) {
    bad('加载数据库客户端失败：' + (err instanceof Error ? err.message : err));
    process.exit(1);
  }

  try {
    const boundCount = await prisma.user.count({ where: { email: { not: null } } });
    const totalUsers = await prisma.user.count();

    if (email) {
      const owner = await prisma.user.findFirst({
        where: { email },
        select: { name: true, studentId: true },
      });
      if (owner) {
        ok(`已绑定在【${owner.name}（学号 ${owner.studentId}）】名下，可以用它找回密码`);
      } else {
        bad(`这个邮箱【还没有绑定过任何账号】—— 所以「忘记密码」一定失败！`);
        info('「忘记密码」只对**已经绑定邮箱的账号**生效（安全设计：不然谁都能拿别人的邮箱重置密码）。');
        info('正确顺序：先用这个账号登录 → 个人中心 → 「邮箱与密码找回」→ 填这个邮箱 → 收验证码 → 确认绑定；');
        info('绑好之后，再去登录页点「忘记密码？」就会成功。');
        info('（临时办法：班主任在「学生管理 → 重置密码」里直接给他重置）');
      }
    } else {
      info('（没带邮箱参数，跳过）用法：node scripts/check-email-reset.js 你的邮箱@qq.com');
    }

    console.log('');
    console.log('【3/5】全班绑定情况');
    const bound = await prisma.user.findMany({
      where: { email: { not: null } },
      select: { name: true, email: true },
      take: 10,
    });
    if (boundCount === 0) {
      bad(`一共 ${totalUsers} 个账号，绑定邮箱的有 0 个`);
      info('也就是说现在谁都还不能用「忘记密码」，必须每人自己去个人中心绑一次');
    } else {
      ok(`一共 ${totalUsers} 个账号，其中 ${boundCount} 个绑了邮箱`);
      bound.forEach((u) => info(`${u.name} → ${u.email}`));
      if (boundCount > bound.length) info(`… 还有 ${boundCount - bound.length} 个没列出来`);
    }
  } catch (err) {
    bad('查数据库失败：' + (err instanceof Error ? err.message : err));
    info('常见原因：PostgreSQL 没启动 / .env 里的数据库密码不对');
    await prisma.$disconnect();
    process.exit(1);
  }

  // ---------- 4. 真发一封 ----------
  console.log('');
  console.log('【4/5】真的发一封测试邮件');
  const target = email || (process.env.SMTP_USER || '').trim();
  if (!status.enabled) {
    info('（发信邮箱没配置，跳过）');
  } else if (!target) {
    info('（没有收件地址，跳过）');
  } else {
    info('收件地址：' + target);
    try {
      await mailer.sendMail({
        to: target,
        subject: '【ClassHub】邮箱找回密码 · 自检邮件',
        text: [
          '这是 ClassHub 的自检邮件。',
          '',
          '收到它 = 发信通道正常。接下来请在手机上走一遍：',
          '  个人中心 → 邮箱与密码找回 → 绑定邮箱 → 收验证码',
          '  然后再去登录页点「忘记密码？」试一次完整流程。',
          '',
          '—— ClassHub 班级系统（自动发出，请不要回复）',
        ].join('\n'),
      });
      ok('发送成功，去收件箱看看（找不到就翻垃圾邮件）');
    } catch (err) {
      bad('发送失败：' + (err instanceof Error ? err.message : err));
      info('看上面的原因：授权码不对 / 端口和 SMTP_SECURE 不匹配 / 没开 SMTP 服务 / 断网');
    }
  }

  // ---------- 5. 剩下的前提 ----------
  console.log('');
  console.log('【5/5】还有几个容易漏掉的前提');
  info('· 改过 backend\\.env 之后，**必须重启后端**才生效：');
  info('  powershell -ExecutionPolicy Bypass -File .\\start-prod.ps1 -Rebuild');
  info('· 网页测试时不要在**已登录**状态下打开 /forgot（会自动跳回首页）——先退出登录');
  info('· 验证码 10 分钟内有效、只保留最新一条；同一邮箱 60 秒才能再发一次');
  info('· 同一个账号 24 小时最多成功重置 3 次（额度用完提示找站长/班主任）');
  info('· 页面上如果写「班主任还没有配置发信邮箱」= 后端没读到 SMTP 配置（多半没重启）');
  console.log('');

  await prisma.$disconnect();
})();
