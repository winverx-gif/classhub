import { DefaultButton, Dialog, DialogFooter, DialogType, PrimaryButton, Stack, Text } from '@fluentui/react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { registerDialog, type ConfirmOptions } from '../utils/confirmDialog';

/**
 * 全站统一的「确认 / 提示」弹窗（Fluent UI 版本）
 *
 * 为什么有它：以前散落着十几处 `window.confirm()` / `window.alert()` ——
 * 那是浏览器自带的对话框，和 Fluent 的界面完全不搭，手机上更丑。
 * 现在统一走这里：和站内其它弹窗一模一样的 Fluent Dialog，危险操作还带红色按钮。
 *
 * 两种用法：
 *   · 组件里（推荐，省事）：`const { confirm, alert } = useConfirm();`
 *   · 也可以在任意文件用模块级函数：`import { confirmDialog } from '../utils/confirmDialog'`
 */
interface ConfirmContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  alert: (message: ReactNode, title?: string) => Promise<void>;
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

interface PendingState {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

export const ConfirmProvider = ({ children }: { children: ReactNode }) => {
  const [pending, setPending] = useState<PendingState | null>(null);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setPending({ options, resolve });
      }),
    [],
  );

  const alert = useCallback(
    (message: ReactNode, title = '提示') =>
      new Promise<void>((resolve) => {
        setPending({ options: { title, message, confirmText: '知道了', cancelText: '' }, resolve: () => resolve() });
      }),
    [],
  );

  const value = useMemo(() => ({ confirm, alert }), [confirm, alert]);

  // 注册到模块级单例，这样其它文件可以不写 hook 直接用 confirmDialog / alertDialog
  useEffect(() => {
    registerDialog(confirm, alert);
  }, [confirm, alert]);

  const finish = (ok: boolean) => {
    if (!pending) return;
    pending.resolve(ok);
    setPending(null);
  };

  const options = pending?.options;

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <Dialog
        hidden={!pending}
        onDismiss={() => finish(false)}
        modalProps={{ isBlocking: true }}
        dialogContentProps={{
          type: DialogType.normal,
          title: options?.title ?? '确认操作',
        }}
      >
        <Stack tokens={{ childrenGap: 10 }}>
          {typeof options?.message === 'string' ? (
            <Text styles={{ root: { whiteSpace: 'pre-wrap', lineHeight: '22px' } }}>{options?.message}</Text>
          ) : (
            options?.message
          )}
        </Stack>
        <DialogFooter>
          {options?.cancelText !== '' && (
            <DefaultButton text={options?.cancelText ?? '取消'} onClick={() => finish(false)} />
          )}
          <PrimaryButton
            text={options?.confirmText ?? '确定'}
            onClick={() => finish(true)}
            styles={
              options?.danger ? { root: { background: '#a80000', borderColor: '#a80000' } } : undefined
            }
          />
        </DialogFooter>
      </Dialog>
    </ConfirmContext.Provider>
  );
};

/** 弹窗里用的统一「加载中」小转圈（直接复用 LoadingSpinner） */
export { default as InlineLoading } from './LoadingSpinner';

export const useConfirm = (): ConfirmContextValue => {
  const context = useContext(ConfirmContext);
  if (!context) throw new Error('useConfirm 必须在 <ConfirmProvider> 里面使用');
  return context;
};

export default ConfirmProvider;
