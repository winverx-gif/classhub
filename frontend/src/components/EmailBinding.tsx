import {
  DefaultButton,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useEffect, useState } from 'react';
import * as authService from '../services/authService';
import { getErrorMessage } from '../services/api';
import { useCountdown } from '../hooks/useCountdown';
import { useAuth } from '../hooks/useAuth';

/**
 * 「邮箱与密码找回」（个人中心里的一块卡片）
 *
 * 绑定邮箱是**可选**的：
 *   · 绑了 → 忘了密码可以在登录页点「忘记密码」，自己收验证码重置，不用麻烦班主任；
 *   · 不绑 → 一切照常用，忘了密码就找站长/班主任在「学生管理 → 重置密码」处理。
 *
 * 绑定、换绑、解绑**都要输验证码**（验证码发到对应邮箱）：
 *   · 绑定 / 换绑 → 验证码发到「要绑的那个新邮箱」，证明这邮箱是你的；
 *   · 解绑       → 验证码发到「当前绑定的邮箱」，防止别人拿你的账号一键解绑。
 */
const EmailBinding = () => {
  const { user, refresh } = useAuth();
  const { seconds, start } = useCountdown();
  const unbindCountdown = useCountdown();

  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // 解绑：先收验证码再确认
  const [unbinding, setUnbinding] = useState(false);
  const [unbindCode, setUnbindCode] = useState('');

  const boundEmail = user?.email ?? null;

  useEffect(() => {
    authService
      .fetchAuthConfig()
      .then((config) => setEnabled(config.emailResetEnabled !== false))
      .catch(() => setEnabled(true));
  }, []);

  // 没绑定 / 点了「更换邮箱」都显示表单；一旦绑好就自动收起来
  useEffect(() => {
    if (boundEmail && !editing) {
      setEmail('');
      setCode('');
      setPendingEmail('');
    }
  }, [boundEmail, editing]);

  const sendCode = async () => {
    const value = email.trim();
    if (!value) {
      setError('请先填一个邮箱');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await authService.sendBindCode(value);
      setPendingEmail(result.email);
      start(result.cooldownSeconds || 60);
      setMessage(`验证码已发到 ${result.email}，${result.expiresInMinutes || 10} 分钟内有效（垃圾邮件里也翻一下）`);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmBind = async () => {
    if (!pendingEmail) {
      setError('请先点「发送验证码」');
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setError('验证码是 6 位数字，检查一下');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await authService.bindEmail(pendingEmail, code.trim());
      await refresh();
      setEditing(false);
      setMessage(`绑定成功！以后忘了密码，可以用 ${authService.maskEmail(pendingEmail)} 自己重置。`);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  /** 点「解除绑定」：先发验证码到当前邮箱，再让人填 */
  const startUnbind = async () => {
    setUnbinding(true);
    setUnbindCode('');
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const result = await authService.sendUnbindCode();
      unbindCountdown.start(result.cooldownSeconds || 60);
      setMessage(`解绑验证码已发到 ${authService.maskEmail(result.email)}，${result.expiresInMinutes || 10} 分钟内有效`);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const resendUnbindCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await authService.sendUnbindCode();
      unbindCountdown.start(result.cooldownSeconds || 60);
      setMessage(`验证码已重新发到 ${authService.maskEmail(result.email)}`);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmUnbind = async () => {
    if (!/^\d{6}$/.test(unbindCode.trim())) {
      setError('验证码是 6 位数字，检查一下');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await authService.unbindEmail(unbindCode.trim());
      await refresh();
      setUnbinding(false);
      setUnbindCode('');
      setEditing(true);
      setMessage('已解除绑定。忘了密码时，请找站长/班主任在「学生管理 → 重置密码」帮你重置。');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const showForm = !boundEmail || editing;

  return (
    <Stack
      tokens={{ childrenGap: 10, padding: 16 }}
      styles={{ root: { background: '#fff', borderRadius: 4, borderLeft: '3px solid #0078d4' } }}
    >
      <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 8 }}>
        <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
          邮箱与密码找回（可选）
        </Text>
        {boundEmail && (
          <Text variant="small" styles={{ root: { color: '#107c10', fontWeight: 600 } }}>
            已绑定
          </Text>
        )}
      </Stack>

      <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
        绑定邮箱后，忘记密码可以在登录页点「忘记密码」，收一封验证码邮件就能自己改密码，不用麻烦班主任。
        不绑定也完全不影响使用。（绑定、换邮箱、解绑都需要邮箱验证码）
      </Text>

      {enabled === false && (
        <MessageBar messageBarType={MessageBarType.info} isMultiline>
          班主任还没有配置发信邮箱，这个功能暂时用不了（配好之后这里就能用了）。
        </MessageBar>
      )}

      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}
      {message && !error && (
        <MessageBar messageBarType={MessageBarType.success} onDismiss={() => setMessage(null)}>
          {message}
        </MessageBar>
      )}

      {boundEmail && !editing && (
        <Stack tokens={{ childrenGap: 10 }}>
          <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 12 }}>
            <Text styles={{ root: { fontWeight: 600 } }}>{authService.maskEmail(boundEmail)}</Text>
            <DefaultButton
              text="更换邮箱"
              iconProps={{ iconName: 'Edit' }}
              disabled={enabled === false || busy}
              onClick={() => {
                setEditing(true);
                setUnbinding(false);
                setError(null);
                setMessage(null);
              }}
            />
            <DefaultButton
              text={unbinding ? '取消解绑' : '解除绑定'}
              iconProps={{ iconName: 'Unlink' }}
              disabled={busy}
              onClick={() => {
                if (unbinding) {
                  setUnbinding(false);
                  setUnbindCode('');
                  setError(null);
                  setMessage(null);
                  return;
                }
                void startUnbind();
              }}
            />
          </Stack>

          {unbinding && (
            <Stack
              tokens={{ childrenGap: 10, padding: 12 }}
              styles={{ root: { maxWidth: 460, background: '#faf9f8', borderRadius: 4 } }}
            >
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                解绑需要验证码：我们已经把 6 位验证码发到 {authService.maskEmail(boundEmail)}，
                填进下面这一步就能解绑（解绑后就只能找站长/班主任重置密码了）。
              </Text>
              <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 8 }}>
                <TextField
                  placeholder="填入 6 位验证码"
                  value={unbindCode}
                  maxLength={6}
                  onChange={(_e, value) => setUnbindCode((value ?? '').replace(/\D/g, ''))}
                  styles={{ root: { width: 180 } }}
                />
                <PrimaryButton
                  text={busy ? '处理中…' : '确认解绑'}
                  disabled={busy}
                  onClick={() => void confirmUnbind()}
                />
                <DefaultButton
                  text={unbindCountdown.seconds > 0 ? `重发（${unbindCountdown.seconds}s）` : '重发验证码'}
                  disabled={busy || unbindCountdown.seconds > 0}
                  onClick={() => void resendUnbindCode()}
                />
              </Stack>
            </Stack>
          )}
        </Stack>
      )}

      {showForm && enabled !== false && (
        <Stack tokens={{ childrenGap: 10 }} styles={{ root: { maxWidth: 420 } }}>
          {boundEmail && editing && (
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              当前绑定的是 {authService.maskEmail(boundEmail)}，换绑需要验证新邮箱。
            </Text>
          )}
          <TextField
            label="邮箱"
            placeholder="例如：123456@qq.com"
            value={email}
            onChange={(_e, value) => setEmail(value ?? '')}
            description="建议用 QQ 邮箱或 163 邮箱，验证码收得快"
          />
          <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 8 }}>
            <DefaultButton
              text={seconds > 0 ? `请 ${seconds} 秒后再发` : '发送验证码'}
              disabled={busy || seconds > 0}
              onClick={() => void sendCode()}
            />
            <TextField
              placeholder="填入 6 位验证码"
              value={code}
              maxLength={6}
              onChange={(_e, value) => setCode((value ?? '').replace(/\D/g, ''))}
              styles={{ root: { width: 180 } }}
            />
            <PrimaryButton
              text={busy ? '处理中…' : '确认绑定'}
              disabled={busy || !pendingEmail}
              onClick={() => void confirmBind()}
            />
          </Stack>
          {pendingEmail && (
            <Text variant="small" styles={{ root: { color: '#0078d4' } }}>
              正在验证：{pendingEmail}
            </Text>
          )}
          {editing && (
            <DefaultButton
              text="取消"
              styles={{ root: { width: 90 } }}
              onClick={() => {
                setEditing(false);
                setError(null);
                setMessage(null);
              }}
            />
          )}
        </Stack>
      )}
    </Stack>
  );
};

export default EmailBinding;
