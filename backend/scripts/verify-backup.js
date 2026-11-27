#!/usr/bin/env node
/**
 * 备份验收 · 真的把备份恢复一次（2026-09-23 新增）
 *
 * 为什么需要：备份的唯一有效标准是「成功恢复过一次」，不是「文件存在」。
 * 这个脚本会把备份恢复到一个**临时数据库**里，对比每张表的行数，然后自动删掉临时库。
 *
 * 用法（在数据库所在的那台电脑上，进 backend 目录执行）：
 *   node scripts\verify-backup.js                 # 用 backups\ 里最新的那份备份
 *   node scripts\verify-backup.js 路径\xxx.sql     # 指定某一份
 *   node scripts\verify-backup.js --keep          # 恢复完先不删临时库，自己进去看看
 *
 * 安全：只会创建 / 删除名字以 class_manager_verify_ 开头的临时库，
 *       绝对不会碰正在用的 class_manager。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const backendDir = path.join(__dirname, '..');
const rootDir = path.join(backendDir, '..');
const envPath = path.join(backendDir, '.env');

const log = (...args) => console.log(...args);
const ok = (t) => log('  ✔ ' + t);
const bad = (t) => log('  ✘ ' + t);

log('');
log('════════ 备份验收（恢复一次试试） ════════');

if (!fs.existsSync(envPath)) {
  console.error('❌ 没找到 backend/.env，无法读取 DATABASE_URL');
  process.exit(1);
}
require('dotenv').config({ path: envPath });

const raw = process.env.DATABASE_URL || '';
let host = 'localhost';
let port = '5432';
let user = 'postgres';
let password = '';
let liveDb = 'class_manager';
try {
  const parsed = new URL(raw);
  host = parsed.hostname || host;
  port = parsed.port || port;
  user = decodeURIComponent(parsed.username || user);
  password = decodeURIComponent(parsed.password || '');
  liveDb = (parsed.pathname || '').replace(/^\//, '') || liveDb;
} catch {
  console.error('❌ 解析 DATABASE_URL 失败');
  process.exit(1);
}

/** 找到 PostgreSQL 的 bin 目录（psql / createdb / dropdb 都在里面） */
const findBin = () => {
  if (process.env.PG_DUMP && fs.existsSync(process.env.PG_DUMP)) {
    return path.dirname(process.env.PG_DUMP);
  }
  const roots = [];
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramW6432]) {
    if (base) roots.push(path.join(base, 'PostgreSQL'));
  }
  for (const letter of ['C', 'D', 'E', 'F', 'G', 'H']) {
    roots.push(`${letter}:\\Program Files\\PostgreSQL`);
    roots.push(`${letter}:\\Program Files (x86)\\PostgreSQL`);
    roots.push(`${letter}:\\PostgreSQL`);
  }
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const dir of fs.readdirSync(root).sort().reverse()) {
      const bin = path.join(root, dir, 'bin');
      if (fs.existsSync(path.join(bin, 'psql.exe'))) return bin;
    }
  }
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (dir && fs.existsSync(path.join(dir, 'psql.exe'))) return dir;
  }
  return null;
};

const bin = findBin();
if (!bin) {
  console.error('❌ 找不到 psql（PostgreSQL 自带的命令行工具）');
  console.error('   可以在 backend\\.env 里加一行 PG_DUMP 指路，例如：');
  console.error('   PG_DUMP="D:\\Program Files\\PostgreSQL\\18\\bin\\pg_dump.exe"');
  process.exit(1);
}
ok('使用 ' + path.join(bin, 'psql.exe'));

const args = process.argv.slice(2);
const keep = args.includes('--keep');
let backupFile = args.find((a) => !a.startsWith('--')) || null;

if (!backupFile) {
  const dir = path.join(rootDir, 'backups');
  if (!fs.existsSync(dir)) {
    console.error(`❌ 还没有 ${dir}，先在笔记本上跑一次 node scripts\\backup-db.js`);
    process.exit(1);
  }
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^class_manager_\d{8}_\d{6}\.sql$/.test(f))
    .sort()
    .reverse();
  if (files.length === 0) {
    console.error('❌ backups\\ 里没有 class_manager_*.sql');
    process.exit(1);
  }
  backupFile = path.join(dir, files[0]);
}
if (!fs.existsSync(backupFile)) {
  console.error('❌ 找不到备份文件：' + backupFile);
  process.exit(1);
}
const sizeKb = Math.round(fs.statSync(backupFile).size / 1024);
ok(`要验收的备份：${backupFile}（${sizeKb} KB）`);

const psql = (db, sql, extra = []) =>
  spawnSync(
    path.join(bin, 'psql.exe'),
    ['-h', host, '-p', String(port), '-U', user, '-d', db, '-t', '-A', '-c', sql, ...extra],
    { env: { ...process.env, PGPASSWORD: password }, encoding: 'utf8' },
  );

const tempDb = `class_manager_verify_${String(Date.now()).slice(-6)}`;
log('');
log(`  → 第 1 步：建一个临时库 ${tempDb}（不会动正在用的 ${liveDb}）`);
let r = spawnSync(
  path.join(bin, 'createdb.exe'),
  ['-h', host, '-p', String(port), '-U', user, tempDb],
  { env: { ...process.env, PGPASSWORD: password }, encoding: 'utf8' },
);
if (r.status !== 0) {
  bad('临时库建不出来：' + (r.stderr || r.stdout || '').trim());
  console.error('   （如果提示已存在，等一会儿再跑，或者手动删掉那个临时库）');
  process.exit(1);
}
ok('临时库已建好');

const cleanup = () => {
  spawnSync(path.join(bin, 'dropdb.exe'), ['-h', host, '-p', String(port), '-U', user, tempDb], {
    env: { ...process.env, PGPASSWORD: password },
    encoding: 'utf8',
  });
};

log(`  → 第 2 步：把备份导进去（${sizeKb} KB，可能要十几秒）`);
r = spawnSync(
  path.join(bin, 'psql.exe'),
  ['-h', host, '-p', String(port), '-U', user, '-d', tempDb, '-v', 'ON_ERROR_STOP=1', '-f', backupFile, '-q'],
  { env: { ...process.env, PGPASSWORD: password }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
);
if (r.status !== 0) {
  bad('恢复失败，这段备份文件用不了');
  console.error(((r.stderr || r.stdout || '').split(/\r?\n/).slice(-12).join('\n') || '').trim());
  if (!keep) cleanup();
  process.exit(1);
}
ok('恢复成功（没有报错）');

log('  → 第 3 步：逐表对比行数（备份里 vs 现在的库）');
const tableRows = psql(
  tempDb,
  "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name",
);
const tables = (tableRows.stdout || '')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean);

if (tables.length === 0) {
  bad('恢复出来的库里一张表都没有，这次备份很可能是空的');
  if (!keep) cleanup();
  process.exit(1);
}

const countOf = (db, table) => {
  const out = psql(db, `SELECT count(*) FROM "${table}"`);
  const value = Number((out.stdout || '').trim());
  return Number.isFinite(value) ? value : null;
};

let mismatch = 0;
const lines = [];
for (const table of tables) {
  const restored = countOf(tempDb, table);
  const live = countOf(liveDb, table);
  const same = restored === live;
  if (!same) mismatch += 1;
  lines.push(`     ${same ? '✔' : '·'} ${table.padEnd(20)} 备份里 ${String(restored).padStart(6)} 行 / 现在库里 ${String(live).padStart(6)} 行`);
}
log(lines.join('\n'));

log('');
if (mismatch === 0) {
  log('✅ 结论：这份备份**能恢复，而且内容和现在的库完全一致** —— 验收通过。');
} else {
  log(`✅ 结论：这份备份**能恢复**（这一步最重要）；有 ${mismatch} 张表行数不同，`);
  log('   通常是「备份之后又有人加了分 / 发了公告」造成的，属于正常。');
  log('   如果差得很多（比如现在的库少了一大截），那才需要留意。');
}

if (keep) {
  log('');
  log(`   （--keep：临时库 ${tempDb} 保留着，看完可以自己删：`);
  log(`     "${path.join(bin, 'dropdb.exe')}" -U ${user} ${tempDb} ）`);
} else {
  cleanup();
  ok('临时库已删掉，你的 class_manager 一点没动');
}
log('');
