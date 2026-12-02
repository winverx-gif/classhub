#!/usr/bin/env node
/**
 * 从备份里把「被删掉的小组」的积分记录捞回来 —— 2026-12-02 事故恢复用
 *
 * 背景：删小组时 `score_records.group` 是 onDelete: Cascade，整组的积分记录会跟着删。
 * 这个脚本从 pg_dump 的 .sql 备份里读出那一组的记录，按每个人**现在所在的小组**重新插入：
 *   · 只补「现在库里没有」的记录（按 人 + 时间 + 分值 + 事由 判重，可重复跑）；
 *   · 已归档（archived=true）的照原样恢复，所以历史明细也会回来，但不会进当前榜；
 *   · 不存在的学生 / 没有小组的学生会跳过并列出，先处理完再跑一次。
 *
 * 用法（必须在**数据库所在的笔记本**上、backend 目录里跑）：
 *   node scripts/restore-group-scores.js --list
 *   node scripts/restore-group-scores.js --group "组长是给"                  # 预演，不写库
 *   node scripts/restore-group-scores.js --group "组长是给" --apply          # 真写
 *   node scripts/restore-group-scores.js --group-id 30 --apply
 *   node scripts/restore-group-scores.js --group "组长是给" --backup ..\backups\class_manager_20261201_220001.sql
 *
 * 不传 --backup 时用 `..\backups` 里最新的一份。
 */
const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');
const LIST = process.argv.includes('--list');

const readArg = (name) => {
  const index = process.argv.indexOf(name);
  return index > -1 ? process.argv[index + 1] : null;
};

const groupArg = readArg('--group');
const groupIdArg = readArg('--group-id');
const backupArg = readArg('--backup');
const fallbackGroupArg = readArg('--fallback-group'); // 学生现在没有小组时，记录先放到这个组

/** 备份目录里的 .sql，按时间从旧到新 */
const listBackups = () => {
  const dir = path.join(__dirname, '..', '..', 'backups');
  if (!fs.existsSync(dir)) throw new Error(`找不到备份目录：${dir}`);
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('class_manager_') && f.endsWith('.sql'))
    .sort();
  if (files.length === 0) throw new Error(`备份目录是空的：${dir}`);
  return files.map((f) => path.join(dir, f));
};

const unescape = (s) =>
  s
    .replace(/\\\\/g, '\\')
    .replace(/\\t/g, '\t')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r');

/** 读 pg_dump 里的一个 COPY 块 */
const readCopy = (lines, table) => {
  const start = lines.findIndex((line) => line.startsWith(`COPY public.${table} `));
  if (start === -1) return [];
  const rows = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (lines[i] === '\\.') break;
    if (lines[i] !== '') rows.push(lines[i]);
  }
  return rows;
};

const loadDump = (file) => {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const groups = readCopy(lines, 'groups').map((line) => {
    const cols = line.split('\t');
    return { id: Number(cols[0]), name: cols[1] };
  });
  const users = readCopy(lines, 'users').map((line) => {
    const cols = line.split('\t');
    return { id: Number(cols[0]), name: unescape(cols[1]), groupId: cols[5] === '\\N' ? null : Number(cols[5]) };
  });
  const scores = readCopy(lines, 'score_records').map((line) => {
    const cols = line.split('\t');
    return {
      id: Number(cols[0]),
      userId: Number(cols[1]),
      groupId: Number(cols[2]),
      value: Number(cols[3]),
      subject: cols[4],
      reason: unescape(cols[5]),
      operatorId: Number(cols[6]),
      createdAt: unescape(cols[7]),
      archived: cols[8] === 't',
      weekStart: unescape(cols[9]),
    };
  });
  return { groups, users, scores };
};

const main = async () => {
  const matches = (g) => (groupArg ? g.name === groupArg : g.id === Number(groupIdArg));

  let backupFile;
  let dump;
  if (backupArg) {
    backupFile = path.resolve(backupArg);
    dump = loadDump(backupFile);
  } else if (groupArg || groupIdArg) {
    // 2026-12-02 起：不指定备份时，**从新到旧找第一份包含这个组的**。
    // 不能直接拿最新一份：事故当天 22:00 的新备份里已经没有这个组了。
    const candidates = listBackups().reverse();
    for (const file of candidates) {
      const candidate = loadDump(file);
      if (candidate.groups.some(matches)) {
        backupFile = file;
        dump = candidate;
        break;
      }
    }
    if (!dump) {
      console.log('所有备份里都没有这个小组。可用的小组（最新备份里）：');
      const latest = loadDump(candidates[0]);
      console.table(latest.groups.map((g) => ({ id: g.id, 组名: g.name })));
      process.exitCode = 1;
      return;
    }
    console.log(`自动选备份：${backupFile}`);
  } else {
    backupFile = listBackups().pop();
    dump = loadDump(backupFile);
  }

  console.log(`备份：${backupFile}`);

  // 某个学生在那份备份里属于哪个组（用来显示「旧组」）
  const oldGroupOf = new Map(dump.users.map((u) => [u.id, u.groupId]));

  if (LIST) {
    console.table(
      dump.groups.map((g) => ({
        id: g.id,
        组名: g.name,
        积分条数: dump.scores.filter((s) => s.groupId === g.id).length,
        未结算条数: dump.scores.filter((s) => s.groupId === g.id && !s.archived).length,
      })),
    );
    return;
  }

  const target = groupArg
    ? dump.groups.filter((g) => g.name === groupArg)
    : groupIdArg
      ? dump.groups.filter((g) => g.id === Number(groupIdArg))
      : [];

  if (target.length === 0) {
    console.log('没指定/没找到小组。可用的：');
    console.table(dump.groups.map((g) => ({ id: g.id, 组名: g.name })));
    process.exitCode = 1;
    return;
  }
  const group = target[0];
  const records = dump.scores.filter((s) => s.groupId === group.id);
  console.log(`目标小组：「${group.name}」(id=${group.id})，备份里共 ${records.length} 条记录`);

  if (records.length === 0) {
    console.log('这个组在备份里没有积分记录，没什么可恢复的。');
    return;
  }

  // 现在的库里每个学生归哪个组
  const userIds = [...new Set(records.map((r) => r.userId))];
  const currentUsers = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, name: true, groupId: true, group: { select: { name: true } } },
  });
  const currentById = new Map(currentUsers.map((u) => [u.id, u]));

  // 操作人还在不在（operatorId 是外键）
  const operatorIds = [...new Set(records.map((r) => r.operatorId))];
  const existingOperators = new Set(
    (await prisma.user.findMany({ where: { id: { in: operatorIds } }, select: { id: true } })).map((u) => u.id),
  );

  const fallbackGroupId = fallbackGroupArg ? Number(fallbackGroupArg) : null;

  const plan = [];
  const skipped = [];
  for (const record of records) {
    const user = currentById.get(record.userId);
    if (!user) {
      skipped.push({ record, reason: `学生 id=${record.userId} 已经不在库里` });
      continue;
    }
    const targetGroupId = user.groupId ?? fallbackGroupId;
    if (!targetGroupId) {
      skipped.push({ record, reason: `${user.name} 现在没有小组（先分好组再跑一次）` });
      continue;
    }
    const operatorId = existingOperators.has(record.operatorId) ? record.operatorId : record.userId;
    // 判重：同一个人、同一时间、同一分值、同事由，已经在库里 → 不重复插
    // eslint-disable-next-line no-await-in-loop
    const exists = await prisma.scoreRecord.findFirst({
      where: {
        userId: record.userId,
        createdAt: new Date(record.createdAt),
        value: record.value,
        reason: record.reason,
      },
      select: { id: true },
    });
    if (exists) {
      skipped.push({ record, reason: `库里已有这条（id=${exists.id}）` });
      continue;
    }
    plan.push({ ...record, targetGroupId, operatorId, userName: user.name, targetGroupName: user.group?.name ?? null });
  }

  // 汇总：每个学生补多少条、多少分、去到哪个组
  const byUser = new Map();
  plan.forEach((item) => {
    const key = item.userId;
    const entry = byUser.get(key) ?? {
      学生: item.userName,
      现在的小组: item.targetGroupName ?? `id=${item.targetGroupId}`,
      条数: 0,
      合计: 0,
      其中已归档: 0,
    };
    entry.条数 += 1;
    entry.合计 += item.value;
    if (item.archived) entry.其中已归档 += 1;
    byUser.set(key, entry);
  });
  console.table([...byUser.values()]);

  if (skipped.length > 0) {
    console.log(`\n跳过 ${skipped.length} 条：`);
    const reasons = new Map();
    skipped.forEach((s) => reasons.set(s.reason, (reasons.get(s.reason) ?? 0) + 1));
    console.table([...reasons.entries()].map(([原因, 条数]) => ({ 原因, 条数 })));
  }

  console.log(`\n计划补 ${plan.length} 条${APPLY ? '，开始写库…' : '；确认无误后加 --apply 真正写入。'}`);
  if (!APPLY || plan.length === 0) return;

  let inserted = 0;
  for (const item of plan) {
    // eslint-disable-next-line no-await-in-loop
    await prisma.scoreRecord.create({
      data: {
        userId: item.userId,
        groupId: item.targetGroupId,
        value: item.value,
        subject: item.subject,
        reason: item.reason,
        operatorId: item.operatorId,
        createdAt: new Date(item.createdAt),
        archived: item.archived,
        weekStart: new Date(item.weekStart),
      },
    });
    inserted += 1;
  }
  console.log(`✅ 已补 ${inserted} 条。刷新排行榜核对一下。`);
};

main()
  .catch((error) => {
    console.error('执行失败：', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
