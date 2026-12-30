import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import * as authService from '../services/authService';
import { clearToken, getToken, setToken } from '../services/api';
import { refreshSocketToken } from './useSocket';
import { resolveRoles, canManageAnyHomework } from '../utils/permissions';
import type { LoginNotice, User, UserRole } from '../types';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  loading: boolean;
  /** 全部身份（可能是多个：小组长 + 超级管理员…） */
  roles: UserRole[];
  login: (
    identifier: string,
    password: string,
  ) => Promise<{ user: User; loginNotice: LoginNotice | null }>;
  register: (data: {
    name: string;
    studentId: string;
    password: string;
    nickname?: string | null;
    groupId?: number | null;
  }) => Promise<User>;
  logout: () => void;
  refresh: () => Promise<void>;
  /** 用服务端新发的凭证替换本机这张（改密码后本机不用重新登录；其它设备已失效） */
  applyToken: (token: string) => void;
  isSuperAdmin: boolean;
  isGroupAdmin: boolean;
  canManage: boolean;
  /** 是否拥有某个权限（推荐用它来判断按钮 / 菜单是否显示） */
  hasCap: (capability: string) => boolean;
  canScore: boolean;
  /** 能不能发布公告（普通 / 重要 / 值日 任一项） */
  canAnnounce: boolean;
  /** 能不能发「会弹窗」的公告（重要 / 值日） */
  canAnnounceAll: boolean;
  /** 能不能用「作业布置」（默认只有超级管理员） */
  canHomework: boolean;
  canDuty: boolean;
  canStudent: boolean;
  canGroup: boolean;
  canGroupRename: boolean;
  canImport: boolean;
  canFeedback: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setTokenState] = useState<string | null>(getToken());
  const [loading, setLoading] = useState<boolean>(Boolean(getToken()));

  const logout = useCallback(() => {
    clearToken();
    setTokenState(null);
    setUser(null);
  }, []);

  /** 改密码 / 续期后：把服务端新发的凭证存下来并立刻重连实时连接 */
  const applyToken = useCallback((next: string) => {
    setToken(next);
    setTokenState(next);
    refreshSocketToken(next);
  }, []);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await authService.fetchMe();
      setUser(me);
      // 2026-12-25：每次打开 / 刷新页面也续一次登录有效期（失败不影响本次已恢复的登录态；
      // 真的过期时 api 拦截器会处理 401）
      try {
        const renewed = await authService.refreshSession();
        applyToken(renewed.token);
      } catch {
        /* 网络抖动先不退出；下一次请求或续期再处理 */
      }
    } catch {
      logout();
    } finally {
      setLoading(false);
    }
  }, [logout, applyToken]);

  // 首次进入 / 刷新页面时恢复登录态
  useEffect(() => {
    void refresh();
  }, [refresh]);

  /**
   * 2026-12-25：按活动自动续期。
   * 页面保持打开且可见时每 6 小时续一次；从别的标签切回来也会续（1 小时内不重复请求）。
   * 关闭页面满 7 天不活跃，原 token 自然过期，需要重新登录。
   */
  useEffect(() => {
    if (!token) return undefined;
    let lastAttemptAt = Date.now();
    const maybeExtend = async () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastAttemptAt < 60 * 60 * 1000) return;
      lastAttemptAt = Date.now();
      try {
        const renewed = await authService.refreshSession();
        applyToken(renewed.token);
      } catch {
        /* 401 时由 api 拦截器清 token / 跳登录；网络问题下次再试 */
      }
    };
    const timer = window.setInterval(() => void maybeExtend(), 6 * 60 * 60 * 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void maybeExtend();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [token, applyToken]);

  const login = useCallback(async (identifier: string, password: string) => {
    const result = await authService.login(identifier, password);
    setToken(result.token);
    setTokenState(result.token);
    setUser(result.user);
    // 换新凭证后立刻用它重连实时连接（上一条连接用的是旧凭证）
    refreshSocketToken(result.token);
    return { user: result.user, loginNotice: result.loginNotice ?? null };
  }, []);

  const register = useCallback(
    async (data: {
      name: string;
      studentId: string;
      password: string;
      nickname?: string | null;
      groupId?: number | null;
    }) => {
      const result = await authService.register(data);
      setToken(result.token);
      setTokenState(result.token);
      setUser(result.user);
      return result.user;
    },
    [],
  );

  const hasCap = useCallback(
    (capability: string) => Boolean(user?.permissions?.includes(capability)),
    [user],
  );

  // 全部身份：主身份 + 其他身份（老账号只有主身份也能正常工作）
  const roles = useMemo<UserRole[]>(() => (user ? resolveRoles(user) : []), [user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      loading,
      roles,
      login,
      register,
      logout,
      refresh,
      applyToken,
      isSuperAdmin: roles.includes('SUPER_ADMIN'),
      isGroupAdmin: roles.includes('GROUP_ADMIN'),
      canManage: roles.some((role) => role === 'SUPER_ADMIN' || role === 'GROUP_ADMIN'),
      hasCap,
      canScore: hasCap('score:manage'),
      canAnnounce:
        hasCap('announcement:normal') ||
        hasCap('announcement:important') ||
        hasCap('announcement:duty'),
      canAnnounceAll: hasCap('announcement:important') || hasCap('announcement:duty'),
      // 「作业布置」：有「全部科目」或任何一科（语文课代表等）都算
      canHomework: canManageAnyHomework(user?.permissions),
      canDuty: hasCap('duty:manage'),
      canStudent: hasCap('student:manage'),
      canGroup: hasCap('group:manage'),
      canGroupRename: hasCap('group:rename'),
      canImport: hasCap('student:import'),
      canFeedback: hasCap('feedback:manage'),
    }),
    [user, token, loading, roles, login, register, logout, refresh, applyToken, hasCap],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return context;
};
