import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';
import { TEACHER_SUBJECT_LABEL } from '../utils/constants';
import { canManageHomeworkSubject } from '../utils/permissions';
import { createAnnouncement, updateAnnouncement } from './announcementService';
import { notifyAllUsers } from './notificationService';

/**
 * 作业布置
 *
 * 数据存在 `homework` 表里（按「日期 + 科目」一行一条，带序号）。
 * 2026-09-21 改成**按科目隔离**：有「语文作业布置」权限的人只能发 / 改语文，
 *   · 发布时只覆盖**自己有权限的那些科目**当天的记录（不会把别的课代表发的内容删掉）；
 *   · 公告内容用「当天全部科目」重新拼一份，并**更新已有的那条作业公告**（不会越堆越多）；
 *   · 全班通知 / 弹窗样式照旧（蓝色卡片）。
 */

/** 允许布置作业的科目（与积分科目共用一套代码，不含「其他」） */
export const HOMEWORK_SUBJECTS = [
  'CHINESE',
  'MATH',
  'ENGLISH',
  'POLITICS',
  'HISTORY',
  'GEOGRAPHY',
  'PHYSICS',
  'CHEMISTRY',
  'BIOLOGY',
] as const;

export type HomeworkSubject = (typeof HOMEWORK_SUBJECTS)[number];

const subjectLabel = (code: string): string =>
  TEACHER_SUBJECT_LABEL[code as keyof typeof TEACHER_SUBJECT_LABEL] ?? code;

/** 把日期归一到「当天 00:00」（按服务器本地时区，也就是北京时间） */
export const normalizeHomeworkDate = (input?: string | null): Date => {
  const text = (input ?? '').trim();
  const base = text ? new Date(`${text.slice(0, 10)}T00:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) {
    throw ApiError.badRequest('日期格式不对，应该像 2026-09-20 这样');
  }
  base.setHours(0, 0, 0, 0);
  return base;
};

const isoDate = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** 默认标题（没自己起名时用它）：「9月30日 作业」 */
export const defaultHomeworkTitle = (date: Date): string =>
  `${date.getMonth() + 1}月${date.getDate()}日 作业`;

/**
 * 找某天那条作业公告（一天只保留一条）。
 *
 * 匹配两件事，缺一不可（2026-09-30 收紧，顺手修掉一个串天的 BUG）：
 *   ① 就是那一天创建的（createdAt 落在 [那天 00:00, 次日 00:00)）；
 *   ② 或者标题就是那天该有的标题（标题对得上 —— 补发过去某天 / 自定义标题时用）。
 * 以前的条件是 `createdAt >= 那天`（不封顶），于是「今天」发一份 9/28 的作业时，
 * 会把「9/29 那条公告」当成 9/28 的更新掉（orderBy desc 取到最新的那条）。
 */
/** 某天的 00:00（本地时区） */
const dayStart = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate());

/**
 * 2026-10-15 站长第 6 条：除了「作业所在那天」和「默认标题」，
 * 再允许按**额外几天**找一次（补发过去某天 / 隔天才来编辑时，公告是在另一天建的）。
 */
const findHomeworkAnnouncement = (date: Date, title: string, extraDays: Date[] = []) => {
  const days = [date, ...extraDays];
  return prisma.announcement.findFirst({
    where: {
      type: 'homework',
      OR: [
        ...days.map((day) => ({ createdAt: { gte: day, lt: new Date(day.getTime() + 86400000) } })),
        { title },
      ],
    },
    orderBy: { createdAt: 'desc' },
  });
};

/**
 * 查某天（默认今天）的作业，按科目分组
 *（带「谁最初发布的 / 谁最后改的、什么时候」和当天的公告标题，作业布置页用）
 */
export const listHomework = async (dateInput?: string | null) => {
  const date = normalizeHomeworkDate(dateInput);
  const rows = await prisma.homework.findMany({
    where: { date },
    orderBy: [{ sortOrder: 'asc' }],
  });

  // 谁发布的 / 谁最后改的：表里只存 id，这里一次把名字查出来
  const userIds = Array.from(
    new Set(
      rows
        .flatMap((row) => [row.authorId, row.updatedById])
        .filter((id): id is number => typeof id === 'number'),
    ),
  );
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })
    : [];
  const nameOf = new Map(users.map((user) => [user.id, user.name]));

  const subjects = HOMEWORK_SUBJECTS.map((code) => {
    const rowsOfSubject = rows
      .filter((row) => row.subject === code)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    // 最后改动这一科的人（同一科的多条理论上是一起发布的，取改动时间最晚的那条）
    const latest = rowsOfSubject.reduce<(typeof rowsOfSubject)[number] | null>(
      (acc, row) => (!acc || row.updatedAt > acc.updatedAt ? row : acc),
      null,
    );
    return {
      subject: code,
      subjectLabel: subjectLabel(code),
      items: rowsOfSubject.map((row) => ({ id: row.id, content: row.content, sortOrder: row.sortOrder })),
      /**
       * 这一科**最初**是谁发布的（课代表）。
       * 2026-09-30：发布时不再改写 authorId，所以这里显示的是原始发布人，不是最后编辑的人。
       */
      authors: Array.from(
        new Set(
          rowsOfSubject
            .map((row) => (row.authorId ? nameOf.get(row.authorId) : null))
            .filter((name): name is string => Boolean(name)),
        ),
      ),
      /** 最后改动这一科的人（和 authors 相同 = 就是本人改的，不用另外显示） */
      lastUpdatedBy: latest?.updatedById ? nameOf.get(latest.updatedById) ?? null : null,
      updatedAt: latest ? latest.updatedAt.toISOString() : null,
    };
  }).filter((group) => group.items.length > 0);

  // 当天那条作业公告的标题（作业布置页把它回填到标题框，不用每次重输 —— 2026-09-30 第 6 条）
  // 找「这一天」的那条作业公告。除了「作业所在那天」，再补一个锚点：
  // 这批作业**最早是什么时候创建的**（补发 / 隔天回来编辑时，公告建在另一天）。
  // 2026-10-15 站长第 6 条：以前只认「当天创建」+「默认标题」，写死的自定义标题隔天就找不到了，
  // 标题框会退回默认日期，再发布就把原来的标题冲掉。
  const anchor = rows.length
    ? rows.reduce((min, row) => (row.createdAt < min ? row.createdAt : min), rows[0].createdAt)
    : null;
  const announcement = await findHomeworkAnnouncement(
    date,
    defaultHomeworkTitle(date),
    anchor ? [dayStart(anchor)] : [],
  );

  return {
    date: isoDate(date),
    subjects,
    total: rows.length,
    /** 共几科（就是那一条作业公告里的科目数） */
    subjectCount: subjects.length,
    /** 当天那条作业公告的标题（没发过就是 null） */
    title: announcement?.title ?? null,
  };
};

export interface HomeworkItemInput {
  subject: string;
  content: string;
}

/**
 * 发布作业：覆盖当天的记录 + 生成一条「作业布置」公告 + 通知全班
 */
/** 把某天的全部作业拼成给全班看的 Markdown：**语文** + 1. xxx + 2. xxx
 *
 * 2026-09-23：一条作业可以写多行了（老师/课代表常常要写好几行要求）。
 * 第一行接在序号后面，后面的行缩进对齐 —— 渲染器会把缩进行当作这一条的续行，
 * 显示成分行但属于同一条，不会把编号弄乱。
 */
export const buildHomeworkMarkdown = (rows: { subject: string; content: string; sortOrder: number }[]): string =>
  HOMEWORK_SUBJECTS.filter((code) => rows.some((row) => row.subject === code))
    .map((code) => {
      const lines = rows
        .filter((row) => row.subject === code)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((row) => {
          const parts = row.content.split(/\r?\n/).map((line) => line.trimEnd());
          const [first = '', ...rest] = parts;
          return [`${row.sortOrder}. ${first}`, ...rest.filter((line) => line.trim()).map((line) => `   ${line}`)].join(
            '\n',
          );
        })
        .join('\n');
      return `**${subjectLabel(code)}**\n${lines}`;
    })
    .join('\n\n');

/**
 * 发布作业
 *
 * @param capabilities 当前操作人的权限（决定他能发布哪几科）
 */
export const publishHomework = async (
  input: { date?: string | null; title?: string; items?: HomeworkItemInput[]; notify?: boolean },
  authorId: number,
  capabilities: string[] = [],
) => {
  const date = normalizeHomeworkDate(input.date);

  const items = (input.items ?? [])
    .map((item) => ({
      subject: String(item?.subject ?? '').trim().toUpperCase(),
      content: String(item?.content ?? '').trim(),
    }))
    .filter((item) => item.content);

  if (items.length === 0) {
    throw ApiError.badRequest('还没有填任何作业，先在左边选科目加几条吧');
  }
  const unknown = items.find((item) => !HOMEWORK_SUBJECTS.includes(item.subject as HomeworkSubject));
  if (unknown) {
    throw ApiError.badRequest(`不认识的科目：${unknown.subject || '(空)'}`);
  }

  // 按科目权限把关：没有这一科权限就拒绝（例如语文课代表发不了数学）
  const forbidden = Array.from(
    new Set(
      items
        .filter((item) => !canManageHomeworkSubject(capabilities, item.subject))
        .map((item) => subjectLabel(item.subject)),
    ),
  );
  if (forbidden.length > 0) {
    throw ApiError.forbidden(
      `你没有「${forbidden.join('、')}」的作业布置权限 —— 每位课代表只能布置自己那一科，需要的话请班主任在「改资料 → 权限」里开通`,
    );
  }

  // 同一科目内按顺序编号 1、2、3……
  const counter = new Map<string, number>();
  const rows = items.map((item) => {
    const next = (counter.get(item.subject) ?? 0) + 1;
    counter.set(item.subject, next);
    return { date, subject: item.subject, content: item.content, sortOrder: next, authorId };
  });

  // 只覆盖「这次提交的科目 + 这次清空的科目」，其它科目的当天作业保持不动
  // 2026-10-18 修（站长报「再次布置作业时莫名多出来几条」）：
  // 以前只删「这次提交的科目」，于是把某一科的内容全删光再发布时，那一科的旧条目删不掉，
  // 页面上就会叠出旧的一行。前端现在会把「这次清空的科目」放进 clearedSubjects。
  // 没有权限/不合法的科目直接忽略（反正他也删不动）。
  const rawCleared =
    (input as unknown as { clearedSubjects?: string[] }).clearedSubjects ?? [];
  const clearedSubjects = Array.from(
    new Set(rawCleared.map((item: string) => String(item ?? '').trim().toUpperCase()).filter(Boolean)),
  ).filter(
    (subject) =>
      HOMEWORK_SUBJECTS.includes(subject as HomeworkSubject) &&
      canManageHomeworkSubject(capabilities, subject),
  );
  // 删除范围 = 这次提交的科目 + 这次清空的科目
  const replacedSubjects = Array.from(new Set([...counter.keys(), ...clearedSubjects]));

  // 2026-09-30（站长第 5 条）：这一科**最初**是谁发布的要留住。
  // 以前每次重新发布都删掉重建、把 authorId 改成当次的人，于是「作业汇总」里
  // 显示的是「最后编辑的人」，课代表的原发布人被盖掉了。
  // 现在：authorId 保留第一次发布的人（updatedById 记这次是谁改的）。
  const previousRows = await prisma.homework.findMany({
    where: { date, subject: { in: replacedSubjects } },
    select: { subject: true, authorId: true },
    orderBy: { id: 'asc' },
  });
  const originalAuthorOf = new Map<string, number>();
  previousRows.forEach((row) => {
    if (row.authorId && !originalAuthorOf.has(row.subject)) originalAuthorOf.set(row.subject, row.authorId);
  });

  await prisma.$transaction([
    prisma.homework.deleteMany({ where: { date, subject: { in: replacedSubjects } } }),
    prisma.homework.createMany({
      data: rows.map((row) => ({
        ...row,
        // 已经有人发过这一科 → 还是记他（原始发布人）；第一次发布 → 记当前这个人
        authorId: originalAuthorOf.get(row.subject) ?? row.authorId,
        // 最后改动的人 = 当前这个人
        updatedById: authorId,
      })),
    }),
  ]);

  // 公告里要显示「当天全部科目」，所以写完之后重新读一遍
  const dayRows = await prisma.homework.findMany({ where: { date } });

  // 页脚写清楚「一共几科、最后由谁什么时候更新的」——让同学一看就知道这条公告是各科课代表汇总出来的
  const publisher = await prisma.user.findUnique({ where: { id: authorId }, select: { name: true } });
  const daySubjects = new Set(dayRows.map((row) => row.subject));
  const stamp = new Date();
  const timeText = `${stamp.getHours()}:${String(stamp.getMinutes()).padStart(2, '0')}`;
  const markdown = `${buildHomeworkMarkdown(dayRows)}\n\n---\n📚 共 ${daySubjects.size} 科、${dayRows.length} 条作业；最后由「${publisher?.name ?? '老师'}」于 ${timeText} 汇总更新（各科课代表发的作业都会并到这一条公告里）`;

  if (markdown.length > 3900) {
    throw ApiError.badRequest('当天的作业内容太长了（超过公告长度上限），先少发几条吧');
  }

  const title = (input.title ?? '').trim() || defaultHomeworkTitle(date);

  // 一天只保留一条作业公告：已存在就改它，不存在才新建（否则每位课代表发一次就会多一条）
  const existingAnchor = await prisma.homework.findFirst({
    where: { date },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  });
  const existing = await findHomeworkAnnouncement(date, title, existingAnchor ? [dayStart(existingAnchor.createdAt)] : []);

  const notify = input.notify ?? true;
  let announcementId: number;
  let updated = false;

  if (existing) {
    const saved = await updateAnnouncement(existing.id, { title, content: markdown });
    if (notify) {
      await notifyAllUsers(
        `📚 ${replacedSubjects.map((code) => subjectLabel(code)).join('、')}作业已更新（今天共 ${daySubjects.size} 科，都在这一条公告里）`,
        { type: 'homework', announcementId: existing.id },
      );
    }
    announcementId = existing.id;
    updated = true;
  } else {
    const created = await createAnnouncement({
      title,
      content: markdown,
      type: 'homework',
      authorId,
      notify,
    });
    announcementId = created.id;
  }

  return {
    date: isoDate(date),
    total: dayRows.length,
    subjects: replacedSubjects.length,
    replacedSubjects: replacedSubjects.map((code) => subjectLabel(code)),
    announcementId,
    title,
    updated,
  };
};
