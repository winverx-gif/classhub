import axios, { AxiosError, AxiosInstance, AxiosRequestConfig } from 'axios';
import type { ApiEnvelope } from '../types';

export const TOKEN_KEY = 'class-manager-token';

export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);
export const setToken = (token: string): void => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = (): void => localStorage.removeItem(TOKEN_KEY);

/**
 * 被别的设备顶替 / 密码被修改时，后端会在 401 里说明原因。
 * 这里把原因暂存一下（sessionStorage，只在这个标签页里留一次），
 * 登录页会取出来显示一句提示，告诉用户「为什么突然退出了」。
 */
export const LOGIN_NOTICE_KEY = 'class-manager-login-notice';

export const setLoginNotice = (message: string): void => {
  try {
    window.sessionStorage.setItem(LOGIN_NOTICE_KEY, message);
  } catch {
    /* 无痕模式下可能不可用，忽略 */
  }
};

/** 取出并清掉提示（只显示一次） */
export const takeLoginNotice = (): string | null => {
  try {
    const value = window.sessionStorage.getItem(LOGIN_NOTICE_KEY);
    if (value) window.sessionStorage.removeItem(LOGIN_NOTICE_KEY);
    return value;
  } catch {
    return null;
  }
};

/** 退出登录时由 App 注册，避免 api 层直接依赖 router */
let unauthorizedHandler: (() => void) | null = null;
export const onUnauthorized = (handler: () => void) => {
  unauthorizedHandler = handler;
};

export const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || '';

/** 这些接口的 401 是「业务失败」（密码错误等），不能当作登录过期处理 */
const AUTH_ENDPOINTS = ['/auth/login', '/auth/register', '/auth/config', '/auth/bootstrap', '/auth/me'];

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiEnvelope<null>>) => {
    const url = error.config?.url ?? '';
    const isAuthEndpoint = AUTH_ENDPOINTS.some((endpoint) => url.includes(endpoint));
    const isLoginExpired = error.response?.status === 401 && !isAuthEndpoint && Boolean(getToken());

    // 只有「已登录但 token 失效」才退出登录；未登录时的 401 交给页面自己处理
    if (isLoginExpired) {
      const message = (error.response?.data as ApiEnvelope<null> | undefined)?.message;
      if (message) setLoginNotice(message);
      clearToken();
      unauthorizedHandler?.();
    }
    return Promise.reject(error);
  },
);

/** 取出后端统一响应体中的 data */
export const unwrap = <T>(response: { data: ApiEnvelope<T> }): T => response.data.data;

/** 统一的错误信息提取 */
export const getErrorMessage = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    const payload = error.response?.data as ApiEnvelope<null> | undefined;
    if (payload?.message) return payload.message;
    if (error.code === 'ECONNABORTED') {
      // 2026-09-30 深夜：头像 / 图片上传可能是几百 KB，家里上行带宽小时会慢，
      // 把提示写清楚一点，别让人以为是「服务器挂了」
      return '请求超时：网络较慢或后端没响应（上传较大的图会慢一些，可以再试一次）';
    }
    if (!error.response) return '无法连接服务器，请确认后端已启动';
    return `请求失败（${error.response.status}）`;
  }
  if (error instanceof Error) return error.message;
  return '未知错误';
};

export const request = async <T>(config: AxiosRequestConfig): Promise<T> =>
  unwrap<T>(await api.request<ApiEnvelope<T>>(config));

export default api;
