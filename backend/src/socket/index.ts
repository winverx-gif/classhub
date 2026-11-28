import { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { verifyToken } from '../utils/jwt';
import { assertSessionActive } from '../middleware/auth';

let io: Server | null = null;

/**
 * 在线人数：userId → 这个人的 socket 集合（一个人可能开了多个标签页 / 多端）。
 * 握手时已经校验过登录凭证，所以被顶替的旧设备不会算进来。
 */
const onlineSockets = new Map<number, Set<string>>();

const addOnline = (userId: number, socketId: string): void => {
  const set = onlineSockets.get(userId) ?? new Set<string>();
  set.add(socketId);
  onlineSockets.set(userId, set);
};

const removeOnline = (userId: number, socketId: string): void => {
  const set = onlineSockets.get(userId);
  if (!set) return;
  set.delete(socketId);
  if (set.size === 0) onlineSockets.delete(userId);
};

/**
 * 自习室里在线的人（2026-11-27 新增）
 * 自习室用的是原生 WebSocket（不是 Socket.IO），所以两边各记各的。
 * 但「在线人数」应该是一个整体的数：在看主站的 + 在自习室的，按人去重。
 * 自习室那边每次人数变化会调用 setStudyOnlineUsers 把名单推过来。
 */
let studyUserIds: number[] = [];

export const setStudyOnlineUsers = (ids: number[]): void => {
  studyUserIds = ids;
  broadcastOnline();
};

/** 合并后的在线用户 id（主站 Socket.IO ∪ 自习室 WebSocket，去重） */
const allOnlineUserIds = (): number[] =>
  Array.from(new Set([...onlineSockets.keys(), ...studyUserIds]));

/** 当前在线的用户 id（每个人只算一次；含自习室里的人） */
export const getOnlineUserIds = (): number[] => allOnlineUserIds();

/** 当前在线人数（含自习室里的人） */
export const getOnlineCount = (): number => allOnlineUserIds().length;

/** 在线人数变化时广播给所有人（顶部那一行「在线 N 人」会实时更新） */
const broadcastOnline = (): void => {
  io?.emit('online:updated', { count: allOnlineUserIds().length });
};

export const getIO = (): Server | null => io;

/** 初始化 Socket.IO：握手阶段校验 JWT，登录用户进入 user:{id} 房间 */
export const initSocket = (httpServer: HttpServer): Server => {
  io = new Server(httpServer, {
    cors: { origin: process.env.FRONTEND_URL?.split(',') ?? '*', credentials: true },
    path: '/socket.io',
  });

  // 握手阶段同时校验 JWT 和「登录版本号」：
  // 被别的设备顶替 / 改过密码的凭证，连实时连接也建不起来
  io.use(async (socket, next) => {
    const token = (socket.handshake.auth?.token as string) || (socket.handshake.query?.token as string);
    try {
      const payload = verifyToken(token ?? '');
      await assertSessionActive(payload);
      socket.data.user = payload;
      next();
    } catch (err) {
      next(err instanceof Error ? err : new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as { id: number; groupId: number | null };

    socket.join(`user:${user.id}`);
    if (user.groupId) socket.join(`group:${user.groupId}`);

    // 记入在线名单
    addOnline(user.id, socket.id);
    broadcastOnline();

    socket.on('join:group', ({ groupId }: { groupId: number }) => {
      if (typeof groupId === 'number') socket.join(`group:${groupId}`);
    });

    socket.on('leave:group', ({ groupId }: { groupId: number }) => {
      socket.leave(`group:${groupId}`);
    });

    socket.on('disconnect', () => {
      removeOnline(user.id, socket.id);
      broadcastOnline();
    });

    socket.emit('connected', { userId: user.id });
    // 新连接者自己也立刻拿到一份当前在线数
    socket.emit('online:updated', { count: onlineSockets.size });
  });

  return io;
};

export const emitToUser = (userId: number, event: string, payload: unknown) => {
  io?.to(`user:${userId}`).emit(event, payload);
};

export const emitToGroup = (groupId: number, event: string, payload: unknown) => {
  io?.to(`group:${groupId}`).emit(event, payload);
};

export const emitToAll = (event: string, payload: unknown) => {
  io?.emit(event, payload);
};

/**
 * 把这个人的实时连接全部断开。
 * 用在哪里：换设备登录、修改密码、老师重置密码 —— 被顶替的设备会立刻变成
 * 「实时未连接」，配合下一次接口请求返回 401 自动退回登录页。
 */
export const kickUserSockets = (userId: number) => {
  io?.in(`user:${userId}`).disconnectSockets(true);
};
