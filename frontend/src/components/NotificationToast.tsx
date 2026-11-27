import { MessageBar, MessageBarType, Stack, Text } from '@fluentui/react';
import { useNotification } from '../hooks/useNotification';
import type { Toast, ToastCategory } from '../types';

interface ToastStyle {
  label: string;
  type: MessageBarType;
  /** 大卡片：重要公告 / 值日 / 作业，居中更醒目 */
  big: boolean;
  width: number;
  /** 左侧图标（2026-09-24：重要公告以前用 MessageBar 默认的红❌，用户嫌难看） */
  icon: string;
  /** 自定义配色（2026-09-24：作业要和普通 / 重要 / 值日一眼看出差别） */
  tint?: { background: string; border: string; icon: string };
}

/**
 * 各类通知 → Fluent MessageBar 的样式
 *
 * 2026-09-21 统一改成 Fluent UI 标准 MessageBar（不再是手写的彩色卡片）；
 * 2026-09-24 又换掉了左侧图标：默认的红叉太像报错，重要公告改成小喇叭。
 */
const STYLES: Record<ToastCategory, ToastStyle> = {
  important: { label: '重要公告', type: MessageBarType.error, big: true, width: 420, icon: 'Megaphone' },
  security: { label: '账号登录提醒', type: MessageBarType.error, big: true, width: 420, icon: 'Shield' },
  duty: { label: '值日公告', type: MessageBarType.info, big: true, width: 400, icon: 'Calendar' },
  // 作业单独一套配色（淡紫），和蓝色（值日）/ 红色（重要）/ 无色（普通）都不一样
  homework: {
    label: '作业布置',
    type: MessageBarType.info,
    big: true,
    width: 420,
    icon: 'ReadingMode',
    tint: { background: '#f7f4fd', border: '#d9cbf0', icon: '#6b3fb5' },
  },
  score: { label: '积分变动', type: MessageBarType.success, big: false, width: 380, icon: 'AddFavorite' },
  success: { label: '操作成功', type: MessageBarType.success, big: false, width: 360, icon: 'CheckMark' },
  error: { label: '出错了', type: MessageBarType.error, big: false, width: 380, icon: 'Warning' },
  normal: { label: '通知', type: MessageBarType.info, big: false, width: 360, icon: 'Info' },
};

/** 站内弹出通知：右下角滑入的 Fluent MessageBar，点一下看详情，超时自动消失 */
const NotificationToast = ({ onToastClick }: { onToastClick?: (toast: Toast) => void }) => {
  const { toasts, dismissToast } = useNotification();

  if (toasts.length === 0) return null;

  const open = (toast: Toast) => {
    onToastClick?.(toast);
    dismissToast(toast.id);
  };

  return (
    <Stack
      tokens={{ childrenGap: 10 }}
      className="toast-wrap"
      styles={{ root: { position: 'fixed', right: 24, bottom: 24, zIndex: 1000000, alignItems: 'flex-end' } }}
    >
      {toasts.map((toast) => {
        const style = STYLES[toast.category] ?? STYLES.normal;
        return (
          <div key={toast.id} className="toast-enter" style={{ width: style.width, maxWidth: '100%' }}>
            <MessageBar
              messageBarType={style.type}
              isMultiline
              onDismiss={() => dismissToast(toast.id)}
              dismissButtonAriaLabel="关闭"
              tabIndex={0}
              onClick={() => open(toast)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') open(toast);
              }}
              messageBarIconProps={{
                iconName: style.icon,
                styles: { root: { fontSize: style.big ? 18 : 15 } },
              }}
              styles={{
                root: {
                  cursor: 'pointer',
                  boxShadow: style.big ? '0 10px 30px rgba(0,0,0,0.20)' : '0 6px 18px rgba(0,0,0,0.14)',
                  ...(style.tint ? { background: style.tint.background, borderColor: style.tint.border } : {}),
                },
                icon: style.tint ? { color: style.tint.icon } : undefined,
                // 内容太长（比如一条长公告）时内部可滚动，不让弹窗长成一整列
                text: { fontWeight: 'normal', maxHeight: 240, overflowY: 'auto' },
              }}
            >
              <Text styles={{ root: { fontWeight: 700, fontSize: style.big ? 14 : 13 } }}>
                {toast.title ?? style.label}
              </Text>
              <div
                style={{
                  whiteSpace: 'pre-wrap',
                  lineHeight: '20px',
                  fontSize: style.big ? 14 : 13,
                  wordBreak: 'break-word',
                  maxHeight: 160,
                  overflowY: 'auto',
                }}
              >
                {toast.message}
              </div>
              {style.big && (
                <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                  点一下可查看公告详情
                </Text>
              )}
            </MessageBar>
          </div>
        );
      })}
    </Stack>
  );
};

export default NotificationToast;
