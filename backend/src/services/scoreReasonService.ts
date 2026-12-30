import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
import { normalizeScoreAspect } from '../utils/constants';
import type { ScoreAspect } from '../types';
import { emitToAll } from '../socket';
import { getSetting, setSetting } from './settingService';

/**
 * 加减分「常用事由」：增、删、改、查（2026-09-21 新增）
 *
 * 原来这些事由写死在前端常量里（QUICK_REASONS），改一条就得改代码、重新构建；
 * 现在存数据库，积分员 / 班主任在「积分管理 → 常用事由」里自己维护。
 * 查看：所有登录用户都能看；增 / 删 / 改 / 排序：需要「积分管理」权限（score:manage）。
 *
 * 2026-10-16 新增「事由类型」：`kind`（**只分两类，没有第三种**）
 *   · positive 积极事由 —— 只能用于**加分**
 *   · negative 消极事由 —— 只能用于**扣分**
 * 加减分表单里按类型分两组显示，提交时如果「积极事由 + 扣分」这种搭错了会直接拦住。
 * 升级前的老事由一律先算「积极」（表的默认值）；我们自己铺的那 9 条默认事由会自动归好类，
 * 站长自己加的到「常用事由管理」里点一下类型即可。
 *
 * 2026-12-16 新增「事由方面」：`aspect`（纪律/卫生/课堂/学业/活动/未分类）
 *   · 加减分时选的方面会**存进每一条积分记录**（ScoreRecord.aspect），周汇总表按它统计；
 *   · 常用事由也带一个默认方面，点快捷按钮时自动带进表单；
 *   · 老记录升级后先统一是 other，第一次用新版时按「常用事由」自动补一次；
 *     自定义事由还没归类的，到「常用事由管理」里选一下方面就行（改方面会把本周已记的一起挪过去）。
 */

export type ScoreReasonKind = 'positive' | 'negative';

/** 第一次用时（表还是空的）自动铺一份默认事由，省得手动填 */
export const DEFAULT_SCORE_REASONS: { text: string; kind: ScoreReasonKind; aspect: ScoreAspect }[] = [
  { text: '课堂积极发言', kind: 'positive', aspect: 'classroom' },
  { text: '作业按时完成', kind: 'positive', aspect: 'academic' },
  { text: '作业认真完成', kind: 'positive', aspect: 'academic' },
  { text: '小组合作表现好', kind: 'positive', aspect: 'classroom' },
  { text: '帮助同学', kind: 'positive', aspect: 'activity' },
  { text: '卫生打扫认真', kind: 'positive', aspect: 'hygiene' },
  { text: '上课说话', kind: 'negative', aspect: 'discipline' },
  { text: '作业未交', kind: 'negative', aspect: 'academic' },
  { text: '违反纪律', kind: 'negative', aspect: 'discipline' },
];

/** 一行事由（本地类型补丁下 findMany 会退化成 any，显式标注一下） */
interface ScoreReasonRow {
  id: number;
  text: string;
  sortOrder: number;
  aspect: string;
}

const cleanText = (text: string) => String(text ?? '').trim().replace(/\s+/g, ' ');

/** 只认两个值，别的（含 undefined）一律当「积极」 */
export const normalizeKind = (value: unknown): ScoreReasonKind =>
  value === 'negative' ? 'negative' : 'positive';

/** 默认分值：留空 = 不自动带分；否则必须是 1~100 的整数 */
const normalizeDefaultValue = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 100) {
    throw ApiError.badRequest('默认分值只能是 1~100 的整数；不想自动带分就留空');
  }
  return n;
};

/* ---------------- 老数据补类型（2026-10-16） ---------------- */

const KIND_MIGRATION_KEY = 'scoreReason.kindMigrated';
const KIND_LABEL: Record<ScoreReasonKind, string> = {
  positive: '积极',
  negative: '消极',
};

/**
 * 一次性把我们自己铺的那 9 条默认事由归好类。
 * 站长自己加的事由不动（升级后默认是「积极」），到「常用事由管理」里点一下就行。
 */
const backfillDefaultKinds = async () => {
  await Promise.all(
    DEFAULT_SCORE_REASONS.map((item) =>
      prisma.scoreReason.updateMany({
        where: { text: item.text, kind: { not: item.kind } },
        data: { kind: item.kind },
      }),
    ),
  );
  await setSetting(KIND_MIGRATION_KEY, 'done');
};

/* ---------------- 老数据补方面（2026-12-16） ---------------- */

const ASPECT_MIGRATION_KEY = 'scoreReason.aspectMigrated';
let aspectMigrationDone = false;
let aspectMigrationPromise: Promise<void> | null = null;

/**
 * 一次性给老事由 / 老记录补方面：
 *   1. 我们铺的 9 条默认事由按固定表归到五个方面（自定义事由不动，留 other 等站长在管理里选）；
 *   2. 还没归类的积分记录，按它的事由现在所属的方面补上（事由文本唯一）；
 *   3. 写一个 done 标记，以后不再跑。
 * 内存里也记一下，避免每次读排行榜都去查设置表（重启后会再查一次，很轻）。
 */
const migrateScoreAspects = async () => {
  if ((await getSetting(ASPECT_MIGRATION_KEY)) === 'done') {
    aspectMigrationDone = true;
    return;
  }

  await Promise.all(
    DEFAULT_SCORE_REASONS.map((item) =>
      prisma.scoreReason.updateMany({
        where: { text: item.text, aspect: { not: item.aspect } },
        data: { aspect: item.aspect },
      }),
    ),
  );

  const reasons = await prisma.scoreReason.findMany({ select: { text: true, aspect: true } });
  for (const reason of reasons) {
    const aspect = normalizeScoreAspect(reason.aspect);
    if (aspect === 'other') continue;
    await prisma.scoreRecord.updateMany({
      where: { reason: reason.text, aspect: 'other' },
      data: { aspect },
    });
  }

  await setSetting(ASPECT_MIGRATION_KEY, 'done');
  aspectMigrationDone = true;
};

/** 排行榜 / 事由列表第一次用到时调用；已经做完就直接返回 */
export const ensureScoreAspectMigration = async (): Promise<void> => {
  if (aspectMigrationDone) return;
  if (!aspectMigrationPromise) {
    aspectMigrationPromise = migrateScoreAspects().finally(() => {
      aspectMigrationPromise = null;
    });
  }
  try {
    await aspectMigrationPromise;
  } catch (err) {
    // 自动补方面失败不能把排行榜整个拖垮：老记录先显示在「其他」列，下次再试
    console.warn('⚠️ 积分方面自动归类失败（不影响查看排行榜）：', err);
  }
};

export const listScoreReasons = async () => {
  const rows = await prisma.scoreReason.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
  if (rows.length > 0) {
    if ((await getSetting(KIND_MIGRATION_KEY)) !== 'done') await backfillDefaultKinds();
  } else {
    // 空表 → 铺默认事由（幂等：有 created 过就不会再进来）
    await prisma.scoreReason.createMany({
      data: DEFAULT_SCORE_REASONS.map((item, index) => ({
        text: item.text,
        kind: item.kind,
        aspect: item.aspect,
        sortOrder: (index + 1) * 10,
      })),
      skipDuplicates: true,
    });
    await setSetting(KIND_MIGRATION_KEY, 'done');
  }

  await ensureScoreAspectMigration();
  return prisma.scoreReason.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
};

export const createScoreReason = async (
  text: string,
  kind?: unknown,
  aspect?: unknown,
  defaultValue?: unknown,
) => {
  const value = cleanText(text);
  if (!value) throw ApiError.badRequest('事由不能为空');
  if (value.length > 40) throw ApiError.badRequest('事由最多 40 个字，太长的话精简一下');

  const exists = await prisma.scoreReason.findUnique({ where: { text: value } });
  if (exists) throw ApiError.conflict(`「${value}」已经有了`);

  const last = await prisma.scoreReason.findFirst({ orderBy: { sortOrder: 'desc' } });
  return prisma.scoreReason.create({
    data: {
      text: value,
      kind: normalizeKind(kind),
      aspect: normalizeScoreAspect(aspect),
      value: normalizeDefaultValue(defaultValue),
      sortOrder: (last?.sortOrder ?? 0) + 10,
    },
  });
};

export const updateScoreReason = async (
  id: number,
  text: string,
  kind?: unknown,
  aspect?: unknown,
  defaultValue?: unknown,
) => {
  const target = await prisma.scoreReason.findUnique({ where: { id } });
  if (!target) throw ApiError.notFound('这条事由不存在');

  const value = cleanText(text);
  if (!value) throw ApiError.badRequest('事由不能为空');
  if (value.length > 40) throw ApiError.badRequest('事由最多 40 个字');

  const same = await prisma.scoreReason.findUnique({ where: { text: value } });
  if (same && same.id !== id) throw ApiError.conflict(`「${value}」已经有了`);

  const nextAspect = aspect === undefined ? target.aspect : normalizeScoreAspect(aspect);
  // 不传默认分 = 保持原样；显式传 null / 空字符串 = 清空默认分
  const nextValue = defaultValue === undefined ? target.value : normalizeDefaultValue(defaultValue);

  const updated = await prisma.scoreReason.update({
    where: { id },
    // 没传 kind / aspect 就保持原样（只改名字时不会把类型、方面弄丢）
    data: {
      text: value,
      kind: kind === undefined ? target.kind : normalizeKind(kind),
      aspect: nextAspect,
      value: nextValue,
    },
  });

  // 改方面 = 把这条事由在本周（未结算）已经记的分一起挪到新方面。
  // 已归档的是过去几周的历史，不动；只改名字不会影响分。
  if (nextAspect !== target.aspect) {
    const moved = await prisma.scoreRecord.updateMany({
      where: { reason: target.text, archived: false },
      data: { aspect: nextAspect },
    });
    // 分数没变、分类变了：给所有在线页面一个刷新信号，周汇总表 / 排行榜会自己重拉
    if (moved.count > 0) emitToAll('leaderboard:updated', {});
  }

  return updated;
};

export const deleteScoreReason = async (id: number) => {
  const target = await prisma.scoreReason.findUnique({ where: { id } });
  if (!target) throw ApiError.notFound('这条事由不存在');
  await prisma.scoreReason.delete({ where: { id } });
  return { id, text: target.text };
};

/** 上移 / 下移：和相邻的一条交换 sortOrder */
export const moveScoreReason = async (id: number, direction: 'up' | 'down') => {
  const rows: ScoreReasonRow[] = await prisma.scoreReason.findMany({
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });
  const index = rows.findIndex((row) => row.id === id);
  if (index < 0) throw ApiError.notFound('这条事由不存在');

  const swapIndex = direction === 'up' ? index - 1 : index + 1;
  if (swapIndex < 0 || swapIndex >= rows.length) {
    return { moved: false }; // 已经在最前 / 最后，不算错误
  }

  const current = rows[index];
  const other = rows[swapIndex];
  await prisma.$transaction([
    prisma.scoreReason.update({ where: { id: current.id }, data: { sortOrder: other.sortOrder } }),
    prisma.scoreReason.update({ where: { id: other.id }, data: { sortOrder: current.sortOrder } }),
  ]);
  return { moved: true };
};

/** 类型的中文名（提示语里用） */
export const scoreReasonKindLabel = (kind: ScoreReasonKind) => KIND_LABEL[kind];
