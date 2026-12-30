#!/usr/bin/env node
/**
 * 双端一致性检查（2026-10-16 新增）
 *
 * 为什么要有它：ClassHub 有几处逻辑/常量**前后端各写一份**，靠人记着同步，
 * 一不小心就漂移，而且不会报错（前端预览和真正发出去的不一样、权限表对不上…）。
 * 这个脚本把「必须一致」的几样东西自动比对，跑一条命令就知道有没有跑偏。
 *
 * 目前查三类：
 *   ① 权限能力码：frontend/src/utils/permissions.ts ↔ backend/src/utils/permissions.ts
 *   ② 共享常量：INDOOR_DUTY_TYPES、DUTY_ANNOUNCEMENT_FIXED_TEXT（两份 constants.ts）
 *   ③ 值日公告文字：frontend/src/utils/dutyNotice.ts ↔ backend/src/utils/dutyNotice.ts
 *      （用 esbuild 把两份真实代码编出来，喂同样的数据比对输出）
 *
 * 用法（在项目根目录）：  node .\工具\check-parity.mjs
 * 退出码 0 = 全部一致；1 = 有不一致（脚本会打印差异）。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const FE = (p) => path.join(root, 'frontend', p);
const BE = (p) => path.join(root, 'backend', p);
const read = (p) => fs.readFileSync(p, 'utf8');

let problems = 0;
const ok = (m) => console.log('  \u2713 ' + m);
const bad = (m) => {
  problems++;
  console.log('  \u2717 ' + m);
};
const section = (t) => console.log('\n' + t);

// ── ① 能力码 ────────────────────────────────────────────────
section('① 权限能力码（fe ↔ be）');
try {
  // 只抓 CAPABILITY_INFO 里那种「'xxx:yyy': {」形式的字面 key，避免误抓别的字符串
  const capRe = /^[ \t]*'([a-z][a-z0-9]*(?::[A-Za-z0-9]+)+)'[ \t]*:[ \t]*\{/gm;
  const caps = (file) => new Set([...read(file).matchAll(capRe)].map((m) => m[1]));
  const feCaps = caps(FE('src/utils/permissions.ts'));
  const beCaps = caps(BE('src/utils/permissions.ts'));
  const onlyFe = [...feCaps].filter((c) => !beCaps.has(c));
  const onlyBe = [...beCaps].filter((c) => !feCaps.has(c));
  if (onlyFe.length === 0 && onlyBe.length === 0) {
    ok(`能力码一致（共 ${feCaps.size} 项：${[...feCaps].join('、')}）`);
  } else {
    if (onlyFe.length) bad(`后端缺这些能力码：${onlyFe.join('、')}`);
    if (onlyBe.length) bad(`前端缺这些能力码：${onlyBe.join('、')}`);
  }
} catch (e) {
  bad('能力码检查出错：' + e.message);
}

// ── ② 共享常量 ──────────────────────────────────────────────
section('② 共享常量（fe ↔ be constants.ts）');
const grabArray = (file, name) => {
  const m = read(file).match(new RegExp(name + '\\s*=\\s*\\[([^\\]]*)\\]'));
  return m ? m[1].replace(/\s+/g, ' ').trim() : null;
};
const grabLiteral = (file, name) => {
  const m = read(file).match(new RegExp(name + '\\s*=\\s*([\\s\\S]*?);'));
  return m ? m[1].replace(/\s+/g, '').trim() : null;
};
for (const [name, grab] of [
  ['INDOOR_DUTY_TYPES', grabArray],
  ['DUTY_ANNOUNCEMENT_FIXED_TEXT', grabLiteral],
  // 2026-12-16：周汇总表的五个方面，前后端必须一致
  ['SCORE_ASPECTS', grabArray],
]) {
  const fe = grab(FE('src/utils/constants.ts'), name);
  const be = grab(BE('src/utils/constants.ts'), name);
  if (fe && be && fe === be) ok(`${name} 一致`);
  else bad(`${name} 不一致：\n      fe = ${fe}\n      be = ${be}`);
}

// ── ③ 值日公告文字 ──────────────────────────────────────────
section('③ 值日公告文字生成（fe ↔ be）');
try {
  const requireFE = createRequire(FE('package.json'));
  const esbuild = requireFE('esbuild');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'classhub-parity-'));
  const build = (entry, out) =>
    esbuild.buildSync({ entryPoints: [entry], bundle: true, format: 'cjs', outfile: out });
  const feOut = path.join(tmp, 'fe.cjs');
  const beOut = path.join(tmp, 'be.cjs');
  build(FE('src/utils/dutyNotice.ts'), feOut);
  build(BE('src/utils/dutyNotice.ts'), beOut);
  const feMod = requireFE(feOut);
  const beMod = requireFE(beOut);

  const notice = '上午七点到校\n下午两点到校\n注意：上午上操时以及上午放学也要值日，由组内协调。';
  const samples = [
    {
      label: '浪漫古士',
      indoor: [
        { name: '张三', dutyType: '扫地', nightShift: '五' },
        { name: '李四', dutyType: '拖地', nightShift: '' },
      ],
      outdoor: [{ name: '王五', dutyType: '', nightShift: '三、四' }],
      notice,
    },
    { label: '同学16组', indoor: [], outdoor: [], notice: '' },
    { label: '苏炳阳组', indoor: [{ name: '赵六', dutyType: '', nightShift: '' }], outdoor: [], notice: '只到校' },
  ];
  const toBeRows = (rows) => rows.map((r) => ({ memberName: r.name, dutyType: r.dutyType, nightShift: r.nightShift }));

  samples.forEach((s, i) => {
    const fe = feMod.buildDutyNoticeText(s.label, s.indoor, s.outdoor, s.notice);
    const be = beMod.buildDutyNoticeText(s.label, toBeRows(s.indoor), toBeRows(s.outdoor), s.notice);
    if (fe === be) ok(`样例 ${i + 1}（${s.label}）输出一致`);
    else {
      const indent = (t) => t.split('\n').map((l) => '        ' + l).join('\n');
      bad(`样例 ${i + 1}（${s.label}）输出不一致：\n      — fe —\n${indent(fe)}\n      — be —\n${indent(be)}`);
    }
  });
  fs.rmSync(tmp, { recursive: true, force: true });
} catch (e) {
  bad('值日公告文字检查出错：' + e.message);
}

console.log('\n' + (problems === 0 ? '✅ 全部一致，没有发现漂移。' : `❌ 发现 ${problems} 处不一致，见上。`));
process.exit(problems === 0 ? 0 : 1);
