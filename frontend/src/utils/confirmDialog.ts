import type { ReactNode } from 'react';

/**
 * 全站统一的「确认 / 提示」弹窗接口（Fluent UI 版）
 *
 * 为什么不用 hook：站里有十几处拖在事件处理里的 `window.confirm()`，
 * 用 hook 的话每个文件都要多写一行、还得改组件结构；这里做成「模块级单例」：
 *   · `<ConfirmProvider>` 挂载时把自己的 Fluent Dialog 注册进来（见 components/ConfirmProvider.tsx）
 *   · 组件里直接 `import { confirmDialog } from '../utils/confirmDialog'` 就能用：
 *       if (!(await confirmDialog({ title: '确认删除？', message: '删了就没了', danger: true }))) return;
 *   · 万一 Provider 还没挂上（极端情况），自动退回浏览器原生对话框，不会白屏
 */
export interface ConfirmOptions {
  title?: string;
  /** 字符串或 JSX；字符串会保留换行 */
  message: ReactNode;
  confirmText?: string;
  cancelText?: string;
  /** 危险操作：确认按钮变红 */
  danger?: boolean;
}

type ConfirmImpl = (options: ConfirmOptions) => Promise<boolean>;
type AlertImpl = (message: ReactNode, title?: string) => Promise<void>;

let confirmImpl: ConfirmImpl | null = null;
let alertImpl: AlertImpl | null = null;

export const registerDialog = (confirm: ConfirmImpl, alert: AlertImpl) => {
  confirmImpl = confirm;
  alertImpl = alert;
};

export const confirmDialog = (options: ConfirmOptions): Promise<boolean> => {
  if (confirmImpl) return confirmImpl(options);
  const text = typeof options.message === 'string' ? options.message : options.title ?? '确认操作？';
  return Promise.resolve(window.confirm(text));
};

export const alertDialog = (message: ReactNode, title?: string): Promise<void> => {
  if (alertImpl) return alertImpl(message, title);
  window.alert(typeof message === 'string' ? message : title ?? '');
  return Promise.resolve();
};
