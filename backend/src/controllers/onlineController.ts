import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler, ok } from '../utils/http';
import { getOnlineUserIds } from '../socket';
import { primaryRole, resolveRoles } from '../utils/permissions';

/**
 * 在线人数 / 在线名单
 *
 * 「在线」= 这个人的浏览器正连着实时连接（Socket.IO）＝ 人正开着网站。
 * 注意：关掉标签页后要等连接断开（一般几十秒内）才会从名单里消失。
 */
export const list = asyncHandler(async (_req: Request, res: Response) => {
  const ids = getOnlineUserIds();
  const [users, total] = await Promise.all([
    ids.length
      ? prisma.user.findMany({
          where: { id: { in: ids } },
          select: {
            id: true,
            name: true,
            studentId: true,
            role: true,
            roles: true,
            group: { select: { name: true } },
          },
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
    prisma.user.count(),
  ]);

  return ok(res, {
    count: ids.length,
    total,
    users: users.map((user) => {
      const roles = resolveRoles(user);
      return {
        id: user.id,
        name: user.name,
        studentId: user.studentId,
        role: primaryRole(roles),
        roles,
        groupName: user.group?.name ?? null,
      };
    }),
  });
});
