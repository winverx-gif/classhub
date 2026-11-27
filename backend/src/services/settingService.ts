import prisma from '../utils/prisma';

/** 读取配置项，不存在时返回默认值 */
export const getSetting = async (key: string, fallback?: string): Promise<string | null> => {
  const row = await prisma.setting.findUnique({ where: { key } });
  return row?.value ?? fallback ?? null;
};

export const setSetting = async (key: string, value: string) => {
  return prisma.setting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
};

/* ---------------- 学期开始日期（2026-09-24 新增） ---------------- */

/** 本学期开始日期（YYYY-MM-DD）：用来算「第几周」、给值日安排页显示 */
export const SEMESTER_START_KEY = 'semester.startDate';

/** 没设置过就猜一个：9 月之后算秋季学期（9/1 开学），否则算春季学期（2/1 开学） */
export const defaultSemesterStart = (now = new Date()): string => {
  const year = now.getFullYear();
  const month = now.getMonth() + 1; // 1~12
  const start = month >= 8 ? `${year}-09-01` : `${year}-02-01`;
  return start;
};

export const getSemesterStart = async (): Promise<string> =>
  (await getSetting(SEMESTER_START_KEY, '')) || defaultSemesterStart();

export const setSemesterStart = async (date: string) => setSetting(SEMESTER_START_KEY, date);

/* ---------------- 积分结算（2026-09-23 新增：改成手动结算优先） ---------------- */

/** 自动结算开关：'on' = 每周五 23:59:59 自动清零归档；'off'（默认）= 只能手动结算 */
export const AUTO_SETTLE_KEY = 'score.autoSettle';
/** 「这几周不要自动结算」的周次清单（存的是每周周一 00:00 的 ISO 字符串，用逗号分隔） */
export const SKIP_WEEKS_KEY = 'score.skipWeeks';

export const getAutoSettle = async (): Promise<boolean> =>
  (await getSetting(AUTO_SETTLE_KEY, 'off')) === 'on';

export const setAutoSettle = async (enabled: boolean) => setSetting(AUTO_SETTLE_KEY, enabled ? 'on' : 'off');

export const getSkipWeeks = async (): Promise<string[]> => {
  const raw = (await getSetting(SKIP_WEEKS_KEY, '')) ?? '';
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
};

export const setSkipWeeks = async (weeks: string[]) => setSetting(SKIP_WEEKS_KEY, weeks.join(','));
