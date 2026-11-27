import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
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
 */

export type ScoreReasonKind = 'positive' | 'negative';

/** 第一次用时（表还是空的）自动铺一份默认事由，省得手动填 */
export const DEFAULT_SCORE_REASONS: { text: string; kind: ScoreReasonKind }[] = [
  { text: '课堂积极发言', kind: 'positive' },
  { text: '作业按时完成', kind: 'positive' },
  { text: '作业认真完成', kind: 'positive' },
  { text: '小组合作表现好', kind: 'positive' },
  { text: '帮助同学', kind: 'positive' },
  { text: '卫生打扫认真', kind: 'positive' },
  { text: '上课说话', kind: 'negative' },
  { text: '作业未交', kind: 'negative' },
  { text: '违反纪律', kind: 'negative' },
];

/** 一行事由（本地类型补丁下 findMany 会退化成 any，显式标注一下） */
interface ScoreReasonRow {
  id: number;
  text: string;
  sortOrder: number;
}

const cleanText = (text: string) => String(text ?? '').trim().replace(/\s+/g, ' ');

/** 只认两个值，别的（含 undefined）一律当「积极」 */
export const normalizeKind = (value: unknown): ScoreReasonKind =>
  value === 'negative' ? 'negative' : 'positive';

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

export const listScoreReasons = async () => {
  const rows = await prisma.scoreReason.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
  if (rows.length > 0) {
    if ((await getSetting(KIND_MIGRATION_KEY)) === 'done') return rows;
    await backfillDefaultKinds();
    return prisma.scoreReason.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
  }

  // 空表 → 铺默认事由（幂等：有 created 过就不会再进来）
  await prisma.scoreReason.createMany({
    data: DEFAULT_SCORE_REASONS.map((item, index) => ({
      text: item.text,
      kind: item.kind,
      sortOrder: (index + 1) * 10,
    })),
    skipDuplicates: true,
  });
  await setSetting(KIND_MIGRATION_KEY, 'done');
  return prisma.scoreReason.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
};

export const createScoreReason = async (text: string, kind?: unknown) => {
  const value = cleanText(text);
  if (!value) throw ApiError.badRequest('事由不能为空');
  if (value.length > 40) throw ApiError.badRequest('事由最多 40 个字，太长的话精简一下');

  const exists = await prisma.scoreReason.findUnique({ where: { text: value } });
  if (exists) throw ApiError.conflict(`「${value}」已经有了`);

  const last = await prisma.scoreReason.findFirst({ orderBy: { sortOrder: 'desc' } });
  return prisma.scoreReason.create({
    data: { text: value, kind: normalizeKind(kind), sortOrder: (last?.sortOrder ?? 0) + 10 },
  });
};

export const updateScoreReason = async (id: number, text: string, kind?: unknown) => {
  const target = await prisma.scoreReason.findUnique({ where: { id } });
  if (!target) throw ApiError.notFound('这条事由不存在');

  const value = cleanText(text);
  if (!value) throw ApiError.badRequest('事由不能为空');
  if (value.length > 40) throw ApiError.badRequest('事由最多 40 个字');

  const same = await prisma.scoreReason.findUnique({ where: { text: value } });
  if (same && same.id !== id) throw ApiError.conflict(`「${value}」已经有了`);

  return prisma.scoreReason.update({
    where: { id },
    // 没传 kind 就保持原样（只改名字时不会把类型弄丢）
    data: { text: value, kind: kind === undefined ? target.kind : normalizeKind(kind) },
  });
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
