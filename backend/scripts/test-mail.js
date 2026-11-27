#!/usr/bin/env node
/**
 * 发一封测试邮件，检查 backend/.env 里的 SMTP_* 配置对不对
 *
 * 用法（在 backend 目录里执行；需要先编译过一次，让 dist 存在）：
 *   node scripts/test-mail.js 你的邮箱@qq.com
 *
 * 它做的事情：
 *   1) 打印当前读到的配置（不含授权码）
 *   2) 真的连一次邮箱服务器并发一封测试邮件
 *   3) 把成功 / 失败的原因说清楚（失败信息会告诉你大概是哪一项写错了）
 *
 * 提示：如果提示找不到 dist/src/utils/mailer.js，先在项目根目录跑一次
 *       .\start-prod.ps1 -Rebuild（或 cd backend; npm run build）。
 */
const path = require('path');
const fs = require('fs');

const envPath = path.join(__dirname, '..', '.env');
if (!fs.existsSync(envPath)) {
  console.error('❌ 没找到 backend/.env，请先配置好（或跑项目根目录的 setup-smtp.ps1）');
  process.exit(1);
}
require('dotenv').config({ path: envPath });

const mailerPath = path.join(__dirname, '..', 'dist', 'src', 'utils', 'mailer.js');
if (!fs.existsSync(mailerPath)) {
  console.error('❌ 还没编译过（找不到 dist/src/utils/mailer.js）');
  console.error('   请先编译：cd backend && npm run build');
  console.error('   或者在项目根目录执行：powershell -ExecutionPolicy Bypass -File .\\start-prod.ps1 -Rebuild');
  process.exit(1);
}

const { describeMailConfig, sendMail, MailError } = require(mailerPath);

const to = (process.argv[2] || '').trim();

(async () => {
  console.log('');
  console.log('=== 邮箱发信自检 ===');
  const status = describeMailConfig();
  if (!status.enabled) {
    console.log('当前状态：未开启（backend/.env 里的 SMTP_HOST / SMTP_USER / SMTP_PASS 至少有一项是空的）');
    console.log('开启方法：跑一次项目根目录的 setup-smtp.ps1，或参照 backend/.env.example 手动填写。');
    process.exitCode = 1;
    return;
  }

  console.log('配置：');
  console.log(`  服务器：${status.host}:${status.port}（${status.secure ? 'SSL' : '非 SSL / 自动 STARTTLS'}）`);
  console.log(`  发件地址：${status.from}`);
  console.log(`  收件地址：${to || '（未指定）'}`);

  if (!to) {
    console.error('❌ 请把收件邮箱写在命令后面，例如：node scripts/test-mail.js 123456@qq.com');
    process.exitCode = 1;
    return;
  }

  console.log('');
  console.log('正在发信，请稍等…');
  try {
    await sendMail({
      to,
      subject: '【ClassHub】测试邮件',
      text: [
        '这是一封来自 ClassHub（示例班级 班级系统）的测试邮件。',
        '',
        '如果你在收件箱里看到它，说明「邮箱验证码找回密码 / 绑定邮箱」功能已经可以正常用了。',
        '',
        '—— ClassHub 班级系统（自动发出，请不要回复）',
      ].join('\n'),
    });
    console.log('✔ 发送成功！去收件箱看一眼（找不到就翻翻垃圾邮件文件夹）。');
  } catch (err) {
    console.error('❌ 发送失败：' + (err instanceof MailError || err instanceof Error ? err.message : err));
    console.error('   常见原因：');
    console.error('     · SMTP_PASS 填成了邮箱登录密码 —— 要填「授权码」');
    console.error('     · 邮箱没有开启 SMTP 服务（QQ 邮箱：设置 → 账号 → 开启 POP3/SMTP）');
    console.error('     · 端口 / SMTP_SECURE 不匹配（465 配 true，587 配 false）');
    process.exitCode = 1;
  }
  console.log('');
})();
