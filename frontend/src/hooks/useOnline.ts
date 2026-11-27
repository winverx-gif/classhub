import { useCallback, useEffect, useState } from 'react';
import { fetchOnline } from '../services/onlineService';
import type { OnlineUser } from '../services/onlineService';
import { useSocketEvent } from './useSocket';

/**
 * 在线人数（实时）
 *
 * 「在线」= 浏览器正连着实时连接 = 人正开着网站。
 * 人数变化由服务端通过 socket 推过来（只更新数字，很轻）；
 * 在线名单在需要时（打开面板）才重新拉一次，避免全班同时刷新。
 */
export const useOnline = (enabled = true) => {
  const [count, setCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [users, setUsers] = useState<OnlineUser[]>([]);
  const [loaded, setLoaded] = useState(false);

  /** 重新拉一次在线名单（打开面板时调用） */
  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const data = await fetchOnline();
      setCount(data.count);
      setTotal(data.total);
      setUsers(data.users);
      setLoaded(true);
    } catch {
      /* 拉不到就先保持原样，不打扰用户 */
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  // 服务端推「在线人数变了」→ 只更新数字；名单等下次打开面板时再拉
  useSocketEvent<{ count: number }>(
    'online:updated',
    (payload) => {
      if (typeof payload?.count === 'number') setCount(payload.count);
    },
    enabled,
  );

  return { count, total, users, loaded, refresh };
};

export default useOnline;
