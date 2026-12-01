import { IncomingMessage, Server as HttpServer } from 'http';
import { Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import prisma from '../utils/prisma';
import { verifyToken } from '../utils/jwt';
import { assertSessionActive } from '../middleware/auth';
import { setStudyOnlineUsers } from './index';
import { isUsingDefaultPassword } from '../services/authService';
import { getCapabilities, resolveRoles } from '../utils/permissions';
import {
  CHAT_ROOM_ID,
  HISTORY_PAGE_SIZE,
  getActiveBan,
  listMessages,
  recallMessage,
  sanitizeClientId,
  sanitizeContent,
  saveMessage,
} from '../services/chatService';

/**
 * 自习室聊天室的 WebSocket 服务（2026-11-27 新增）
 *
 * 为什么不用现成的 Socket.IO：上游（StudyWithMiku）前端用的是浏览器原生 WebSocket，
 * 消息格式是固定的 JSON（hello / history / chat / chat_ack / error …）。
 * 直接照它的协议实现一遍，前端那套「断线重连 + 发件箱重发 + 上滑翻历史」就不用重写。
 *
 * 扩出来的两种消息（我们新加的功能）：
 *   · chat_recalled —— 有人撤回 / 管理员删了某条消息（前端把那条显示成「已撤回」）
 *   · banned        —— 你被禁言了（带原因和到期时间），连接随即断开
 */

const WS_PATH = '/study/ws';
/** 服务端能力声明：前端据此决定「能不能靠 ack 重发」 */
const SERVER_CAPS = ['client_id_v1', 'chat_ack_v1', 'recall_v1', 'ban_v1'];
const CHAT_THROTTLE_MS = 1500;
const HISTORY_THROTTLE_MS = 400;
const PING_GRACE_MS = 70 * 1000;

type SessionMeta = {
  userId: number | null;
  username: string;
  authenticated: boolean;
  canModerate: boolean;
  lastMessageAt: number;
  lastHistoryAt: number;
  lastSeenAt: number;
};

type Session = { socket: WebSocket; meta: SessionMeta; sending: boolean };

const sessions = new Set<Session>();
let wss: WebSocketServer | null = null;

const newMeta = (): SessionMeta => ({
  userId: null,
  username: '',
  authenticated: false,
  canModerate: false,
  lastMessageAt: 0,
  lastHistoryAt: 0,
  lastSeenAt: Date.now(),
});

const sendJson = (socket: WebSocket, payload: unknown): void => {
  if (socket.readyState !== WebSocket.OPEN) return;
  try {
    socket.send(JSON.stringify(payload));
  } catch {
    /* 连接刚好断了，忽略 */
  }
};

const broadcast = (payload: unknown): void => {
  const text = JSON.stringify(payload);
  sessions.forEach(({ socket }) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(text);
    } catch {
      /* 忽略单个连接的错误 */
    }
  });
};

/**
 * 在线人数（2026-11-27 改口径）
 * 原来按「连接数」算：一个人开两个标签页就算 2 人，跟主站的「在线 1」对不上。
 * 现在跟主站一致：**登录用户按人去重**；游客（没登录的连接）才算人头。
 */
const computePresence = () => {
  const userIds = new Set<number>();
  let adminOnline = false;

  sessions.forEach(({ meta }) => {
    // 2026-11-28：只统计**已登录**的人。
    // 之前把「还没完成 auth 握手」和「断线残留」的连接也算成“游客”，
    // 于是自习室显示 3、主站显示 2（主站只认 userId），看起来像凭空多出一个人。
    if (!meta.userId) return;
    userIds.add(meta.userId);
    if (meta.canModerate) adminOnline = true;
  });

  return { count: userIds.size, adminOnline };
};

/** 让「在线人数 / 谁在线」变化广播出去 */
const broadcastPresence = (): void => {
  const { count, adminOnline } = computePresence();

  // 2026-11-27：把自习室的在线名单推给主站，主站顶部「在线 N」= 两边合并去重
  const ids = Array.from(
    new Set(Array.from(sessions).map((item) => item.meta.userId).filter((id): id is number => typeof id === 'number')),
  );
  setStudyOnlineUsers(ids);
  sessions.forEach(({ socket, meta }) => {
    sendJson(socket, {
      type: 'count',
      count,
      adminOnline,
      selfAdmin: meta.canModerate,
      selfUserId: meta.userId,
    });
  });
};

/** 把 token 解析成「这个人是谁 + 能不能管聊天」 */
const resolveIdentity = async (token: string) => {
  const payload = verifyToken(token);
  await assertSessionActive(payload);

  const user = await prisma.user.findUnique({
    where: { id: payload.id },
    select: {
      id: true,
      name: true,
      // 2026-11-27：还在用初始密码的账号不许进自习室（主站有 passwordGate 拦，WS 不走那层）
      password: true,
      // 2026-11-27：自习室里显示的是「昵称」，没设昵称才退回真名
      nickname: true,
      role: true,
      roles: true,
      permissions: true,
      deniedPermissions: true,
    },
  });
  if (!user) return null;
  if (user.password && isUsingDefaultPassword(user.password)) return null;

  const roles = resolveRoles(user);
  const capabilities = getCapabilities(
    { role: user.role, roles: user.roles },
    user.permissions,
    user.deniedPermissions,
  );

  return {
    userId: user.id,
    username: user.nickname?.trim() || user.name,
    canModerate: capabilities.includes('study:moderate'),
  };
};

const handleChatMessage = async (session: Session, data: Record<string, unknown>): Promise<void> => {
  const { socket, meta } = session;
  const clientId = sanitizeClientId(data.clientId);
  const content = sanitizeContent(data.content ?? data.message);

  if (!content) {
    sendJson(socket, { type: 'error', code: 'empty_message', message: '消息不能为空', clientId });
    return;
  }
  if (!meta.authenticated || !meta.userId) {
    sendJson(socket, { type: 'error', code: 'unauthorized', message: '请先登录后发言', clientId });
    return;
  }

  const ban = await getActiveBan(meta.userId);
  if (ban) {
    sendJson(socket, {
      type: 'banned',
      until: ban.until ? ban.until.toISOString() : null,
      permanent: ban.permanent,
      reason: ban.reason,
    });
    return;
  }

  const now = Date.now();
  if (session.sending || (meta.lastMessageAt && now - meta.lastMessageAt < CHAT_THROTTLE_MS)) {
    sendJson(socket, { type: 'error', code: 'rate_limited', message: '发送太频繁了', clientId });
    return;
  }

  const id = clientId || `${now}-${Math.random().toString(36).slice(2, 10)}`;
  session.sending = true;
  try {
    const saved = await saveMessage({
      id,
      userId: meta.userId,
      username: meta.username,
      content,
      location: '',
    });

    meta.lastMessageAt = now;

    if (saved.status === 'duplicate') {
      if (clientId) sendJson(socket, { type: 'chat_ack', clientId, id });
      return;
    }

    broadcast({
      type: 'chat',
      message: clientId ? { ...saved.message, clientId } : saved.message,
    });
    if (clientId) sendJson(socket, { type: 'chat_ack', clientId, id });
  } finally {
    session.sending = false;
  }
};

const handleLoadHistory = async (session: Session, data: Record<string, unknown>): Promise<void> => {
  const { socket, meta } = session;
  const now = Date.now();
  if (meta.lastHistoryAt && now - meta.lastHistoryAt < HISTORY_THROTTLE_MS) {
    sendJson(socket, { type: 'error', code: 'rate_limited', message: '加载太频繁了' });
    return;
  }
  meta.lastHistoryAt = now;

  const before = Number(data.before);
  const limit = Math.min(
    Math.max(1, Math.floor(Number(data.limit ?? HISTORY_PAGE_SIZE)) || HISTORY_PAGE_SIZE),
    100,
  );
  const { messages, hasMore } = await listMessages({
    before: Number.isFinite(before) && before > 0 ? before : null,
    limit,
  });

  sendJson(socket, {
    type: 'history_chunk',
    before: before > 0 ? before : null,
    messages,
    hasMore,
  });
};

const handleAuth = async (session: Session, token: unknown): Promise<void> => {
  const { socket } = session;
  try {
    const identity = await resolveIdentity(String(token ?? ''));
    if (!identity) {
      sendJson(socket, { type: 'error', code: 'unauthorized', message: '登录无效，或你还在用初始密码——请先回主站改成自己的密码' });
      return;
    }
    session.meta = {
      ...session.meta,
      authenticated: true,
      userId: identity.userId,
      username: identity.username,
      canModerate: identity.canModerate,
    };
    sendJson(socket, {
      type: 'auth',
      ok: true,
      userId: identity.userId,
      username: identity.username,
      canModerate: identity.canModerate,
      caps: SERVER_CAPS,
    });
    broadcastPresence();

    const ban = await getActiveBan(identity.userId);
    if (ban) {
      sendJson(socket, {
        type: 'banned',
        until: ban.until ? ban.until.toISOString() : null,
        permanent: ban.permanent,
        reason: ban.reason,
      });
    }
  } catch {
    sendJson(socket, { type: 'error', code: 'unauthorized', message: '登录无效，或你还在用初始密码——请先回主站改成自己的密码' });
  }
};

const handleMessage = async (session: Session, raw: string): Promise<void> => {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    sendJson(session.socket, { type: 'error', code: 'bad_request', message: '消息格式错误' });
    return;
  }

  session.meta.lastSeenAt = Date.now();

  try {
    switch (data.type) {
      case 'ping':
        sendJson(session.socket, { type: 'pong' });
        return;
      case 'auth':
        await handleAuth(session, data.token);
        return;
      case 'username':
        if (!session.meta.authenticated) {
          session.meta.username = String(data.username ?? '').slice(0, 40);
          broadcastPresence();
        }
        return;
      case 'load_history':
        await handleLoadHistory(session, data);
        return;
      case 'chat':
      case 'message':
        await handleChatMessage(session, data);
        return;
      default:
        return;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : '服务出错了';
    sendJson(session.socket, { type: 'error', code: 'server_error', message });
  }
};

/** 撤回 / 删除：HTTP 接口处理完数据库后，从这里通知所有在线的人 */
export const broadcastRecall = (payload: { id: string; by: number | null; reason: string }): void => {
  broadcast({ type: 'chat_recalled', ...payload });
};

/** 封号后立刻把这个人踢下线 */
export const notifyBanned = (userId: number, ban: { until: string | null; permanent: boolean; reason: string }): void => {
  sessions.forEach((session) => {
    if (session.meta.userId !== userId) return;
    sendJson(session.socket, { type: 'banned', ...ban });
    session.socket.close();
  });
};

/** 撤销封禁后，不用重连就能继续说话：前端收到会清掉提示 */
export const notifyUnbanned = (userId: number): void => {
  sessions.forEach((session) => {
    if (session.meta.userId !== userId) return;
    sendJson(session.socket, { type: 'unbanned' });
  });
};

const rejectUpgrade = (socket: Duplex, status: number, message: string): void => {
  socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
};

export const initStudyChat = (httpServer: HttpServer): void => {
  wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname !== WS_PATH) return; // 其它 upgrade（Socket.IO）交给别人处理
    wss?.handleUpgrade(request, socket, head, (ws) => {
      wss?.emit('connection', ws, request);
    });
  });

  wss.on('connection', (socket: WebSocket, request: IncomingMessage) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const session: Session = { socket, meta: newMeta(), sending: false };
    sessions.add(session);

    const token = url.searchParams.get('token') ?? '';
    const guestName = String(url.searchParams.get('username') ?? '').slice(0, 40);
    session.meta.username = guestName;

    sendJson(socket, { type: 'hello', caps: SERVER_CAPS, roomId: CHAT_ROOM_ID });

    void (async () => {
      if (token) await handleAuth(session, token);
      try {
        const { messages, hasMore } = await listMessages({ before: null, limit: HISTORY_PAGE_SIZE });
        sendJson(socket, { type: 'history', messages, hasMore });
      } catch {
        sendJson(socket, { type: 'history', messages: [], hasMore: false });
      }
      broadcastPresence();
    })();

    socket.on('message', (raw) => {
      void handleMessage(session, raw.toString());
    });
    socket.on('close', () => {
      sessions.delete(session);
      broadcastPresence();
    });
    socket.on('error', () => {
      sessions.delete(session);
      broadcastPresence();
    });
  });

  // 定时清掉「没有心跳、也早就断开却没触发 close」的僵尸连接
  setInterval(() => {
    const now = Date.now();
    sessions.forEach((session) => {
      if (now - session.meta.lastSeenAt > PING_GRACE_MS && session.socket.readyState === WebSocket.OPEN) {
        session.socket.close();
      }
    });
  }, 60 * 1000).unref();
};

/** 供 HTTP 接口使用：当前在线人数（不区分登录与否） */
/** 自习室当前在线人数（和界面口径一致：登录用户去重） */
export const getStudyOnlineCount = (): number => computePresence().count;
