import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as notificationService from '../services/notificationService';
import { getErrorMessage } from '../services/api';
import { useAuth } from './useAuth';
import { connectSocket, disconnectSocket, useSocketEvent } from './useSocket';
import type { Notification, Toast, ToastCategory } from '../types';

/** 不同类别的弹窗停留时长（毫秒）；0 表示不弹窗，只进通知列表 */
const TOAST_DURATION: Record<ToastCategory, number> = {
  // 2026-09-24：普通通知以前是 0（不弹），用户要求「即使是普通通知也要弹出来」，改成 4 秒
  normal: 4000,
  important: 10000,
  duty: 7000,
  score: 5000,
  success: 3000,
  error: 5000,
  // 登录提醒：多停一会儿，让学生看清楚 IP 和归属地
  security: 12000,
  // 作业布置：和值日公告差不多，多看几秒
  homework: 8000,
};

/**
 * 「上次看到通知的时间」按账号存在浏览器里（2026-09-30 第 8 条）
 *
 * 登录后只把「上次看到之后」的未读通知补弹一次，刷新页面不会重复弹老的。
 */
const seenKeyOf = (userId: number) => `class-manager-notification-seen-${userId}`;

interface PushToastOptions {
  title?: string;
  notificationId?: number;
  /** 关联的公告 id（2026-09-24）：点弹窗直接跳到公告详情页 */
  announcementId?: number | null;
}

interface NotificationContextValue {
  toasts: Toast[];
  pushToast: (message: string, category?: ToastCategory, options?: PushToastOptions) => void;
  dismissToast: (id: number) => void;
  notifications: Notification[];
  unreadCount: number;
  refresh: () => Promise<void>;
  markAsRead: (id: number) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  /** 清空我自己的通知（返回删掉了几条） */
  clearMine: () => Promise<number>;
  /** 清空全班所有人的通知（需要「清空全部通知」权限，没权限后端会抛 403） */
  clearAll: () => Promise<number>;
  /** 积分 / 值日 发生变更时自增，页面可依赖它刷新数据 */
  realtimeVersion: number;
  lastError: string | null;
  clearError: () => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export const NotificationProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [realtimeVersion, setRealtimeVersion] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const toastIdRef = useRef(0);
  /**
   * 实时刷新的「合并闸门」（2026-09-23 性能优化）
   *
   * 以前每收到一个 score:updated 就把版本号 +1，页面立刻重新拉一遍数据。
   * 批量操作一次给几十个人加分时，客户端会连着收到一堆事件，
   * 于是同一份排行榜被反复重拉 —— 手机上就表现为「卡」。
   * 现在改成：来事件先排个队，600ms 内的多次事件只触发一次刷新。
   */
  const realtimeTimerRef = useRef<number | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  const bumpRealtime = useCallback(() => {
    if (realtimeTimerRef.current !== null) return; // 已经排好队，等它到点
    realtimeTimerRef.current = window.setTimeout(() => {
      realtimeTimerRef.current = null;
      setRealtimeVersion((value) => value + 1);
    }, 600);
  }, []);

  useEffect(
    () => () => {
      if (realtimeTimerRef.current !== null) window.clearTimeout(realtimeTimerRef.current);
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    },
    [],
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, category: ToastCategory = 'normal', options: PushToastOptions = {}) => {
      // 时长为 0 的类别不弹、只进通知列表（目前没有这种类别：
      // 2026-09-24 起普通通知也是 4 秒，以前是 0）
      if (TOAST_DURATION[category] === 0) return;

      toastIdRef.current += 1;
      const id = toastIdRef.current;
      setToasts((prev) => [
        ...prev.slice(-3),
        {
          id,
          message,
          category,
          title: options.title,
          notificationId: options.notificationId,
          announcementId: options.announcementId ?? null,
        },
      ]);
      window.setTimeout(() => dismissToast(id), TOAST_DURATION[category]);
    },
    [dismissToast],
  );

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const result = await notificationService.fetchNotifications();
      setNotifications(result.items);
    } catch (error) {
      setLastError(getErrorMessage(error));
    }
  }, [user]);

  /**
   * 通知列表的「合并刷新」（2026-09-23）
   *
   * 批量操作会给同组同学各发一条通知，客户端短时间内会连收好几条，
   * 以前每收一条就拉一次通知列表，手机会看着一卡一卡的。
   * 现在 800ms 内的多条合并成一次。
   */
  const refreshSoon = useCallback(() => {
    if (refreshTimerRef.current !== null) return;
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void refresh();
    }, 800);
  }, [refresh]);

  /**
   * 登录后补弹未读通知（2026-09-30 站长第 8 条）
   *
   * 以前登录只拉列表、不弹：别人在你登录前发的公告（重要 / 值日 / 作业），
   * 登录后铃铛里虽然有一条，但屏幕上什么都不出现，很容易错过。
   * 现在登录后把「上次看到之后」的未读通知按原样式补弹一次（最多 3 条），
   * 并把「上次看到的时间」记在浏览器里 —— 刷新页面不会重复弹老的。
   */
  const catchUpUnread = useCallback(
    async (userId: number) => {
      const key = seenKeyOf(userId);
      try {
        const stored = window.localStorage.getItem(key);
        const since = stored ? new Date(stored).getTime() : 0;
        const result = await notificationService.fetchNotifications();
        setNotifications(result.items);
        // 只补弹「上次看到之后」的未读通知，最多 3 条，免得一登录就弹一脸
        const fresh = result.items
          .filter((item) => !item.read && new Date(item.createdAt).getTime() > since)
          .slice(0, 3)
          .reverse(); // 老的先弹、新的后弹（新的一直摞在最下面）
        fresh.forEach((item) =>
          pushToast(item.message, item.type, {
            notificationId: item.id,
            announcementId: item.announcementId ?? undefined,
          }),
        );
        window.localStorage.setItem(key, new Date().toISOString());
      } catch (error) {
        // 补弹失败不影响正常使用（该看到的通知都在铃铛里），退回普通拉取
        setLastError(getErrorMessage(error));
        void refresh();
      }
    },
    [pushToast, refresh],
  );

  const markAsRead = useCallback(async (id: number) => {
    await notificationService.markRead(id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllAsRead = useCallback(async () => {
    await notificationService.markAllRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  /** 清空我的通知：连同屏幕上正在弹的卡片一起收掉 */
  const clearMine = useCallback(async () => {
    const result = await notificationService.clearMine();
    setNotifications([]);
    setToasts([]);
    return result.deleted;
  }, []);

  /** 清空全班通知（后端会校验「清空全部通知」权限） */
  const clearAll = useCallback(async () => {
    const result = await notificationService.clearAll();
    setNotifications([]);
    setToasts([]);
    return result.deleted;
  }, []);

  // 登录后建立连接并拉取通知（顺带补弹未读的几条），退出时断开
  useEffect(() => {
    if (!user) {
      disconnectSocket();
      setNotifications([]);
      return;
    }
    connectSocket();
    // 2026-09-30（站长第 8 条）：拉列表 + 补弹「上次看到之后」的未读通知
    void catchUpUnread(user.id);
  }, [user, catchUpUnread]);

  // 实时事件订阅
  useSocketEvent<{
    id: number;
    message: string;
    type?: ToastCategory;
    announcementId?: number | null;
    createdAt: string;
  }>(
    'notification:new',
    (payload) => {
      pushToast(payload.message, payload.type ?? 'normal', {
        notificationId: payload.id,
        announcementId: payload.announcementId ?? undefined,
      });
      // 实时收到的通知也算「已经看到」，免得刷新页面后又补弹一次
      if (user) window.localStorage.setItem(seenKeyOf(user.id), new Date().toISOString());
      refreshSoon();
    },
    Boolean(user),
  );

  useSocketEvent('score:updated', bumpRealtime, Boolean(user));
  useSocketEvent('duty:updated', bumpRealtime, Boolean(user));
  // 2026-12-16：只改了常用事由的「方面」时也刷新排行榜 / 周汇总表
  useSocketEvent('leaderboard:updated', bumpRealtime, Boolean(user));

  const value = useMemo<NotificationContextValue>(
    () => ({
      toasts,
      pushToast,
      dismissToast,
      notifications,
      unreadCount: notifications.filter((n) => !n.read).length,
      refresh,
      markAsRead,
      markAllAsRead,
      clearMine,
      clearAll,
      realtimeVersion,
      lastError,
      clearError: () => setLastError(null),
    }),
    [
      toasts,
      pushToast,
      dismissToast,
      notifications,
      refresh,
      markAsRead,
      markAllAsRead,
      clearMine,
      clearAll,
      realtimeVersion,
      lastError,
    ],
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
};

export const useNotification = (): NotificationContextValue => {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('useNotification 必须在 NotificationProvider 内使用');
  return context;
};

/** 页面刷新用：依赖它即可在积分/值日变更时自动重新拉取 */
export const useRealtimeVersion = (): number => useNotification().realtimeVersion;
