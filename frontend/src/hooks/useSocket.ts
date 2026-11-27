import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { getToken, SOCKET_URL } from '../services/api';

let socket: Socket | null = null;

/**
 * 建立（或复用）Socket.IO 连接，token 通过 handshake.auth 传给后端。
 *
 * 注意：任何时候只保留一个连接实例，重复调用直接复用同一个。
 * 之前的写法是「发现 socket 存在就先断开再新建」，结果页面里有 5 处都调用了它，
 * 每一处都会把上一处刚建立的连接掐断 —— 导致：
 *   · 顶部的「实时已连接」指示灯永远是红色（它监听的是早就被掐断的那个连接）
 *   · 加分/公告的弹出通知收不到（监听器也绑在被掐断的连接上）
 */
export const connectSocket = (): Socket | null => {
  const token = getToken();
  if (!token) return null;

  if (socket) {
    const currentToken = (socket.auth as { token?: string } | undefined)?.token;
    // token 没变 → 直接复用；重新登录（token 变了）→ 才重建
    if (currentToken === token) return socket;
    socket.disconnect();
    socket = null;
  }

  socket = io(SOCKET_URL || window.location.origin, {
    path: '/socket.io',
    auth: { token },
    reconnection: true,
    reconnectionAttempts: 20,
    reconnectionDelay: 2000,
    // 这里刻意不指定 transports：
    // 默认策略是「先长轮询、再自动升级为 WebSocket」，穿过隧道 / 代理时最不容易卡住
  });

  return socket;
};

export const getSocket = (): Socket | null => socket;

export const disconnectSocket = (): void => {
  socket?.disconnect();
  socket = null;
};

/**
 * token 变了（比如改密码后服务端发了一张新凭证）时，让已有的实时连接改用新 token 重连。
 * 不重新登录也能继续收到通知。
 */
export const refreshSocketToken = (token: string): void => {
  if (!socket) return;
  socket.auth = { token };
  socket.disconnect();
  socket.connect();
};

export const joinGroupRoom = (groupId: number): void => {
  socket?.emit('join:group', { groupId });
};

export const leaveGroupRoom = (groupId: number): void => {
  socket?.emit('leave:group', { groupId });
};

/** 订阅 socket 事件（handler 用 ref 持有，避免重复绑定） */
export const useSocketEvent = <T,>(event: string, handler: (payload: T) => void, enabled = true): void => {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled) return undefined;
    const instance = connectSocket();
    if (!instance) return undefined;

    const listener = (payload: T) => handlerRef.current(payload);
    instance.on(event, listener as never);
    return () => {
      instance.off(event, listener as never);
    };
  }, [event, enabled]);
};

/** 连接状态（顶部指示灯） */
export const useSocketStatus = (enabled = true): { connected: boolean } => {
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return undefined;
    }
    const instance = connectSocket();
    if (!instance) return undefined;

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onError = () => setConnected(false);

    setConnected(instance.connected);
    instance.on('connect', onConnect);
    instance.on('disconnect', onDisconnect);
    instance.on('connect_error', onError);

    return () => {
      instance.off('connect', onConnect);
      instance.off('disconnect', onDisconnect);
      instance.off('connect_error', onError);
    };
  }, [enabled]);

  return { connected };
};
