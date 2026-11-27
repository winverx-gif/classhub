import prisma from '../utils/prisma';
import { ApiError } from '../utils/http';

/**
 * 网站更新日志（2026-11-25 新增）
 * 给同学看的「网站更新了什么」，由有「公告」权限的人在站内维护。
 */
export interface ChangeLogInput {
  version: string;
  title: string;
  content: string;
  published?: boolean;
}

/** 列表：普通同学只看已发布；管理员可以带上未发布的草稿 */
export const listChangeLogs = async (includeUnpublished = false) =>
  prisma.changeLog.findMany({
    where: includeUnpublished ? {} : { published: true },
    orderBy: [{ version: 'desc' }, { id: 'desc' }],
  });

export const createChangeLog = async (input: ChangeLogInput) =>
  prisma.changeLog.create({
    data: {
      version: input.version,
      title: input.title,
      content: input.content,
      published: input.published ?? true,
    },
  });

export const updateChangeLog = async (id: number, input: Partial<ChangeLogInput>) => {
  const exists = await prisma.changeLog.findUnique({ where: { id } });
  if (!exists) throw ApiError.notFound('这条更新日志不存在');
  return prisma.changeLog.update({
    where: { id },
    data: {
      ...(input.version !== undefined ? { version: input.version } : {}),
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.published !== undefined ? { published: input.published } : {}),
    },
  });
};

export const deleteChangeLog = async (id: number) => {
  const exists = await prisma.changeLog.findUnique({ where: { id } });
  if (!exists) throw ApiError.notFound('这条更新日志不存在');
  await prisma.changeLog.delete({ where: { id } });
  return true;
};
