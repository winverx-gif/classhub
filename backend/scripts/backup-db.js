#!/usr/bin/env node
/**
 * 班级小组积分管理系统 · 数据库自动备份
 *
 * 用法（在数据库所在的那台电脑上，进 backend 目录执行）：
 *   node scripts/backup-db.js
 *
 * 做了什么：
 *   1. 用 pg_dump 把 class_manager 数据库导出到 <项目根>\backups\class_manager_年月日_时分秒.sql
 *   2. 只保留最近 30 份，旧的自动删除（可改 BACKUP_KEEP 环境变量调整）
 *
 * 装成每天自动备份（管理员 PowerShell）：
 *   powershell -ExecutionPolicy Bypass -File .\install-autostart.ps1
 *
 * 如果提示找不到 pg_dump：把 PostgreSQL 的 bin 目录加进 PATH，
 * 或者用 PG_DUMP 环境变量指定完整路径，例如：
 *   $env:PG_DUMP = 'C:\Program Files\PostgreSQL\16\bin\pg_dump.exe'
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const rootDir = path.join(__dirname, '..', '..');
const backendDir = path.join(__dirname, '..');
const envPath = path.join(backendDir, '.env');

const log = (...args) => console.log(...args);
const ok = (t) => log('  ✔ ' + t);
const warn = (t) => log('  ! ' + t);

log('');
log('=== 数据库备份 ===');

if (!fs.existsSync(envPath)) {
  console.error('❌ 没找到 backend/.env，无法读取 DATABASE_URL');
  process.exit(1);
}
require('dotenv').config({ path: envPath });

const databaseUrl = process.env.DATABASE_URL || '';
let host = 'localhost';
let port = '5432';
let user = 'postgres';
let password = '';
let database = 'class_manager';

try {
  const parsed = new URL(databaseUrl);
  host = parsed.hostname || host;
  port = parsed.port || port;
  user = decodeURIComponent(parsed.username || user);
  password = decodeURIComponent(parsed.password || '');
  database = (parsed.pathname || '').replace(/^\//, '') || database;
} catch {
  console.error('❌ 解析 DATABASE_URL 失败，请检查 backend/.env 里这一行');
  process.exit(1);
}

/** 找一个可用的 pg_dump.exe */
const findPgDump = () => {
  if (process.env.PG_DUMP && fs.existsSync(process.env.PG_DUMP)) return process.env.PG_DUMP;

  const roots = [];
  const addProgramFiles = (base) => {
    if (base) roots.push(path.join(base, 'PostgreSQL'));
  };
  addProgramFiles(process.env.ProgramFiles);
  addProgramFiles(process.env['ProgramFiles(x86)']);
  addProgramFiles(process.env.ProgramW6432);

  /**
   * 2026-09-23 修：PostgreSQL 不一定装在 C 盘！
   * 以前只搜 C:\Program Files\PostgreSQL，而这台笔记本装在 D 盘，
   * 于是脚本每次都「找不到 pg_dump」直接退出 —— 备份一份都没生成过。
   * 现在把每个盘符的常见安装位置都扫一遍。
   */
  for (const letter of ['C', 'D', 'E', 'F', 'G', 'H']) {
    roots.push(`${letter}:\\Program Files\\PostgreSQL`);
    roots.push(`${letter}:\\Program Files (x86)\\PostgreSQL`);
    roots.push(`${letter}:\\PostgreSQL`);
    roots.push(`${letter}:\\PostgresSQL`);
  }

  const candidates = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const dir of fs.readdirSync(root).sort().reverse()) {
      candidates.push(path.join(root, dir, 'bin', 'pg_dump.exe'));
    }
  }
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    candidates.push(path.join(dir, 'pg_dump.exe'));
    candidates.push(path.join(dir, 'pg_dump'));
  }
  return candidates.find((p) => fs.existsSync(p)) || null;
};

// 先把备份目录建好（以前是「找不到 pg_dump 就退出」，在创建目录之前，所以连 backups\ 都没有）
const backupDir = path.join(rootDir, 'backups');
fs.mkdirSync(backupDir, { recursive: true });

const pgDump = findPgDump();
if (!pgDump) {
  console.error('❌ 找不到 pg_dump（PostgreSQL 自带的备份工具）');
  console.error('   我找过这些地方：C/D/E/F/G/H:\\Program Files\\PostgreSQL\\*\\bin\\pg_dump.exe');
  console.error('   办法一：在 backend\\.env 里加一行（推荐，路径换成本机实际的）：');
  console.error('           PG_DUMP="D:\\Program Files\\PostgreSQL\\18\\bin\\pg_dump.exe"');
  console.error('   办法二：把 PostgreSQL 的 bin 目录加进系统 PATH');
  console.error('   查本机装在哪：Get-ChildItem -Path C:\\,D:\\ -Filter pg_dump.exe -Recurse -ErrorAction SilentlyContinue');
  process.exit(1);
}
ok('使用 ' + pgDump);

const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const stamp =
  now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + '_' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
const outFile = path.join(backupDir, `class_manager_${stamp}.sql`);

log(`  正在导出 ${user}@${host}:${port}/${database} …`);
const result = spawnSync(
  pgDump,
  ['-h', host, '-p', String(port), '-U', user, '-d', database, '-f', outFile, '--no-owner', '--no-privileges', '--encoding=UTF8'],
  { env: { ...process.env, PGPASSWORD: password }, encoding: 'utf8' },
);

if (result.error) {
  console.error('❌ 启动 pg_dump 失败：' + result.error.message);
  process.exit(1);
}
if (result.status !== 0) {
  console.error('❌ 备份失败（退出码 ' + result.status + '）');
  if (result.stderr) console.error(result.stderr.trim());
  console.error('   常见原因：PostgreSQL 服务没启动 / 密码不对 / 端口不对');
  process.exit(1);
}

const sizeKb = Math.max(1, Math.round(fs.statSync(outFile).size / 1024));
ok(`备份完成：${outFile}（${sizeKb} KB）`);

/** 只保留最近 N 份 */
const keep = Math.max(3, Number(process.env.BACKUP_KEEP || 30));
const files = fs
  .readdirSync(backupDir)
  .filter((f) => /^class_manager_\d{8}_\d{6}\.sql$/.test(f))
  .sort()
  .reverse();
for (const old of files.slice(keep)) {
  fs.unlinkSync(path.join(backupDir, old));
  warn('已删除旧备份 ' + old);
}

/* ---------------- 2026-09-28（站长第 13 条）：把后台上传的图片也备一份 ---------------- */
// 公告里从本地上传的图片存在 backend\uploads\ 下，不在数据库里。
// 以前备份只导 SQL，笔记本一挂图片就全没了；这里把它整个复制进 backups\uploads_<时间>\。
const uploadsDir = path.join(rootDir, 'backend', 'uploads');
if (fs.existsSync(uploadsDir)) {
  const uploadsTarget = path.join(backupDir, `uploads_${stamp}`);
  fs.cpSync(uploadsDir, uploadsTarget, { recursive: true });
  const countFiles = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
      if (entry.isDirectory()) return sum + countFiles(path.join(dir, entry.name));
      return sum + 1;
    }, 0);
  ok(`图片也已备份：${uploadsTarget}（${countFiles(uploadsTarget)} 个文件）`);

  // 图片备份也按同一个 keep 条数清理，避免硬盘越堆越满
  const oldUploads = fs
    .readdirSync(backupDir)
    .filter((f) => /^uploads_\d{8}_\d{6}$/.test(f))
    .sort()
    .reverse();
  for (const old of oldUploads.slice(keep)) {
    fs.rmSync(path.join(backupDir, old), { recursive: true, force: true });
    warn('已删除旧图片备份 ' + old);
  }
} else {
  warn('没有 backend\\uploads 目录（还没人传过图片），跳过图片备份');
}
ok(`当前保留 ${Math.min(files.length, keep)} 份备份（最多 ${keep} 份）`);

log('');
log('恢复方法（需要时）：');
log('  1. 新建一个空库：   createdb -U postgres class_manager_restore');
log('  2. 导入备份文件：   psql -U postgres -d class_manager_restore -f "' + outFile + '"');
log('  （不要把备份直接导回正在用的库，容易冲突；确认没问题后再改 .env 指向新库）');
log('');
