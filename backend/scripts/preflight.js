#!/usr/bin/env node
/**
 * 开公网前 · 一键体检
 *
 * 用法（在数据库所在的那台电脑上，进 backend 目录执行）：
 *   node scripts/preflight.js
 *
 * 它会自动检查并（在必要时）修复：
 *   1. JWT_SECRET 是不是还是默认值 / 太短 / 等于数据库密码 → 会自动换成 64 位随机串
 *   2. 自助注册开关 ALLOW_REGISTER 的状态
 *   3. 数据库能不能连上
 *   4. 数据库结构是否最新（通知表有没有 type / announcementId 字段）
 *   5. 有没有管理员账号、管理员密码是不是还是默认的 teacher123
 *   6. 演示数据有没有清掉
 *   7. 密码是怎么存的（2026-09-23 新增）：全部应该是 bcrypt 哈希，不是明文；
 *      并列出还有多少人没改初始密码 123456
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const envPath = path.join(__dirname, '..', '.env');
if (!fs.existsSync(envPath)) {
  console.error('❌ 没找到 backend/.env，请先复制 backend/.env.example 为 .env 并填好内容');
  process.exit(1);
}

require('dotenv').config({ path: envPath });

const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const results = [];
const add = (level, label, detail = '') => results.push({ level, label, detail });

/** ---------- 1. .env 安全检查（含自动修复） ---------- */
const raw = fs.readFileSync(envPath, 'utf8');
const lines = raw.split(/\r?\n/);
const getValue = (key) => {
  const line = lines.find((l) => new RegExp(`^\\s*${key}\\s*=`).test(l));
  if (!line) return null;
  return line
    .replace(/^\s*[A-Za-z_]+\s*=\s*/, '')
    .replace(/^"|"$/g, '')
    .trim();
};

const dbPassword = (getValue('DATABASE_URL') || '').match(/:\/\/[^:]+:([^@]*)@/)?.[1] || '';
const secret = getValue('JWT_SECRET') || '';
const secretProblems = [];
if (!secret) secretProblems.push('没有设置');
else if (secret.length < 32) secretProblems.push(`太短（只有 ${secret.length} 位）`);
else if (/your_jwt_secret|change_me|^secret$/i.test(secret)) secretProblems.push('用的是示例默认值');
else if (dbPassword && secret === dbPassword) secretProblems.push('和数据库密码一模一样');

if (secretProblems.length) {
  const fresh = crypto.randomBytes(32).toString('hex');
  let replaced = false;
  const next = lines.map((line) => {
    if (/^\s*JWT_SECRET\s*=/.test(line)) {
      replaced = true;
      return `JWT_SECRET="${fresh}"`;
    }
    return line;
  });
  if (!replaced) next.push(`JWT_SECRET="${fresh}"`);
  fs.writeFileSync(envPath, next.join('\r\n'), 'utf8');
  add('fixed', 'JWT_SECRET 已加固', `原问题：${secretProblems.join('、')}；已自动换成 64 位随机串，重启后端即可生效`);
} else {
  add('ok', 'JWT_SECRET 正常', `${secret.length} 位随机密钥`);
}

const allowRegister = getValue('ALLOW_REGISTER');
if (allowRegister === null) {
  add('warn', '自助注册：未设置（默认允许任何人注册）', '演示期间可以；正式使用前在 backend/.env 加一行 ALLOW_REGISTER=false');
} else if (allowRegister.toLowerCase() === 'false') {
  add('ok', '自助注册：已关闭', '只有管理员能建账号');
} else {
  add('warn', '自助注册：开着', '任何人拿到网址都能自己注册账号，演示完建议关闭');
}

/** ---------- 2~6. 数据库检查 ---------- */
(async () => {
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    const dbLabel = (process.env.DATABASE_URL || '').replace(/\/\/([^:]+):[^@]+@/, '//$1:******@');
    add('ok', '数据库连接成功', dbLabel);

    const columns = await prisma.$queryRawUnsafe(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'notifications'",
    );
    const names = (columns || []).map((c) => c.column_name);
    if (names.length === 0) {
      add('bad', '数据表不存在', '在 backend 目录执行：npx prisma db push');
    } else if (names.includes('type') && names.includes('announcementId')) {
      add('ok', '数据库结构是最新的', '通知表字段齐全');
    } else {
      add('bad', '数据库结构是旧的', '通知表缺少 type / announcementId 字段 → 在 backend 目录执行：npx prisma db push');
    }

    const [userCount, adminCount, groupCount] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { role: 'SUPER_ADMIN' } }),
      prisma.group.count(),
    ]);
    add('ok', '数据概览', `共 ${userCount} 个账号（管理员 ${adminCount} 个）、${groupCount} 个小组`);

    if (adminCount === 0) {
      add('bad', '没有管理员账号', '无法登录后台，需要先建一个超级管理员');
    } else {
      const admins = await prisma.user.findMany({
        where: { role: 'SUPER_ADMIN' },
        select: { name: true, studentId: true, password: true },
      });
      const stillDefault = [];
      for (const admin of admins) {
        // eslint-disable-next-line no-await-in-loop
        if (await bcrypt.compare('teacher123', admin.password)) stillDefault.push(admin.studentId);
      }
      if (stillDefault.length) {
        add('warn', `管理员 ${stillDefault.join('、')} 的密码还是默认的 teacher123`, '登录后到「个人中心 → 修改密码」改掉');
      } else {
        add('ok', '管理员密码已修改', `账号：${admins.map((a) => a.studentId).join('、')}`);
      }
    }

    const demoCount = await prisma.user.count({
      where: { studentId: { in: ['2024001', '2024002', '2024003', '2024004', '2024005', '2024006', '2024007', '2024008', '2024009'] } },
    });
    if (demoCount > 0) {
      add('warn', `还有 ${demoCount} 个演示学生（2024001 等）`, '正式使用前在「学生管理」里逐个删掉');
    } else {
      add('ok', '演示数据已清理');
    }

    /** ---------- 7. 密码安全自检（2026-09-23 新增） ----------
     *  回答两个问题：① 数据库里存的是不是明文？② 还有多少学生没改初始密码？
     */
    const allUsers = await prisma.user.findMany({
      select: { id: true, name: true, studentId: true, isTeacher: true, password: true },
    });
    const notHashed = allUsers.filter((u) => !/^\$2[aby]\$\d{2}\$/.test(u.password || ''));
    if (notHashed.length > 0) {
      add(
        'bad',
        `有 ${notHashed.length} 个账号的密码不是加密存储（可能是明文）`,
        `例如：${notHashed.slice(0, 5).map((u) => u.studentId).join('、')} → 请立刻给他们重置密码`,
      );
    } else {
      add(
        'ok',
        '密码存储方式安全',
        `全部 ${allUsers.length} 个账号都是 bcrypt 哈希（$2a$10$…），数据库里看不到明文，也无法反推出原密码`,
      );
    }

    const DEFAULT_STUDENT_PWD = '123456';
    const stillDefaultStudents = [];
    for (const u of allUsers) {
      if (u.isTeacher) continue;
      // eslint-disable-next-line no-await-in-loop
      if (await bcrypt.compare(DEFAULT_STUDENT_PWD, u.password)) stillDefaultStudents.push(u);
    }
    if (stillDefaultStudents.length > 0) {
      add(
        'warn',
        `还有 ${stillDefaultStudents.length} 位学生没改初始密码（123456）`,
        `例如：${stillDefaultStudents.slice(0, 8).map((u) => `${u.name}(${u.studentId})`).join('、')}` +
          `${stillDefaultStudents.length > 8 ? ' 等' : ''} → 他们登录后会被强制弹窗改密码（不改进不了别的页面）`,
      );
    } else {
      add('ok', '没有学生还在用初始密码 123456');
    }
  } catch (error) {
    add('bad', '数据库连不上', String(error.message).split('\n')[0]);
  }

  /** ---------- 输出 ---------- */
  const icon = { ok: '✅', warn: '⚠️', bad: '❌', fixed: '🛠️' };
  console.log('\n════════ 开公网前体检报告 ════════\n');
  for (const r of results) {
    console.log(`${icon[r.level]} ${r.label}${r.detail ? `\n     ${r.detail}` : ''}`);
  }

  const mustFix = results.filter((r) => r.level === 'bad').length;
  const attention = results.filter((r) => r.level === 'warn').length;
  console.log('\n════════ 结论 ════════');
  if (mustFix > 0) {
    console.log(`❌ 有 ${mustFix} 项必须先处理（见上面 ❌ 的说明），否则会有功能报错。`);
  } else if (attention > 0) {
    console.log(`⚠️ 没有阻塞性问题；有 ${attention} 项建议处理，不处理也能跑。`);
  } else {
    console.log('✅ 全部通过，可以开公网了。');
  }

  console.log('\n脚本查不到的几件事，请自己确认：');
  console.log('  · 跑网站的电脑不要睡眠、不要关机');
  console.log('  · 网址只单发给老师，别发班级群');
  console.log('  · 给老师用「学生」角色的只读账号，别把管理员的密码给他');
  console.log('  · 数据库 5432 端口不要映射到公网，只开网页的 HTTPS\n');

  await prisma.$disconnect();
})();
