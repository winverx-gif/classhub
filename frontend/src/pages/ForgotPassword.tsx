import {
  DefaultButton,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Separator,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import * as authService from '../services/authService';
import type { SendCodeResult } from '../services/authService';
import { getErrorMessage } from '../services/api';
import { useCountdown } from '../hooks/useCountdown';
import { useAuth } from '../hooks/useAuth';

type Step = 'email' | 'reset' | 'done';

const WEAK_PASSWORDS = ['123456', 'teacher123', '12345678'];

/**
 * 忘记密码（邮箱验证码自助重置）
 *
 * 前提：这个账号在「个人中心 → 邮箱与密码找回」里绑定过邮箱，且班主任配置好了发信邮箱。
 * 没绑邮箱也不用慌：找班主任在「学生管理 → 重置密码」一样能重置。
 *
 * 三步走：填邮箱 → 填验证码 + 新密码（输两遍）→ 用新密码登录。
 */
const ForgotPassword = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { seconds, start } = useCountdown();

  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** 还剩下多少额度（每发送一次验证码都会刷新） */
  const [quota, setQuota] = useState<SendCodeResult | null>(null);

  useEffect(() => {
    authService
      .fetchAuthConfig()
      .then((config) => setEnabled(config.emailResetEnabled !== false))
      .catch(() => setEnabled(true));
  }, []);

  if (!loading && user) return <Navigate to="/" replace />;

  const sendCode = async () => {
    const value = email.trim();
    if (!value) {
      setError('请先输入你绑定时用的邮箱');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await authService.sendResetCode(value);
      setEmail(result.email);
      setQuota(result);
      start(result.cooldownSeconds || 60);
      setStep('reset');
      setNotice(
        `验证码已发到 ${result.email}，${result.expiresInMinutes || 10} 分钟内有效（垃圾邮件里也翻一下）` +
          (result.remainingResetsToday === undefined
            ? ''
            : `；今天还能重置密码 ${result.remainingResetsToday} 次`),
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submitReset = async () => {
    if (!/^\d{6}$/.test(code.trim())) {
      setError('验证码是 6 位数字，检查一下');
      return;
    }
    if (password.length < 6) {
      setError('新密码至少 6 位');
      return;
    }
    if (WEAK_PASSWORDS.includes(password)) {
      setError('新密码别用 123456 这种，太容易被猜到了');
      return;
    }
    if (password !== confirm) {
      setError('两次输入的新密码不一样，重新输一遍吧');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await authService.resetPasswordByCode({
        email: email.trim(),
        code: code.trim(),
        newPassword: password,
        confirmPassword: confirm,
      });
      setStep('done');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #eff6fc 0%, #f3f2f1 100%)',
        padding: 24,
      }}
    >
      <Stack
        tokens={{ childrenGap: 16, padding: 32 }}
        styles={{
          root: {
            width: 460,
            maxWidth: '100%',
            background: '#fff',
            borderRadius: 8,
            boxShadow: '0 8px 28px rgba(0,0,0,0.12)',
          },
        }}
      >
        <Stack tokens={{ childrenGap: 4 }}>
          <Text variant="xLarge" styles={{ root: { fontWeight: 700, color: '#0078d4' } }}>
            忘记密码
          </Text>
          <Text styles={{ root: { color: '#605e5c', fontSize: 13 } }}>
            用绑定的邮箱收验证码，自己把密码改回来
          </Text>
        </Stack>

        {enabled === false && (
          <MessageBar messageBarType={MessageBarType.warning} isMultiline>
            班主任还没有配置发信邮箱，所以暂时用不了「邮箱找回密码」。
            <br />
            忘了密码的话，直接找班主任，他在「学生管理 → 重置密码」里帮你重置就行。
          </MessageBar>
        )}

        {error && (
          <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
            {error}
          </MessageBar>
        )}
        {notice && !error && (
          <MessageBar messageBarType={MessageBarType.success} onDismiss={() => setNotice(null)}>
            {notice}
          </MessageBar>
        )}

        {enabled !== false && step === 'email' && (
          <Stack tokens={{ childrenGap: 12 }}>
            <TextField
              label="你绑定过的邮箱"
              placeholder="例如：123456@qq.com"
              value={email}
              onChange={(_e, value) => setEmail(value ?? '')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void sendCode();
              }}
              description="就是你之前在「个人中心 → 邮箱与密码找回」里绑定的那个邮箱"
            />
            <PrimaryButton
              text={busy ? '发送中…' : seconds > 0 ? `请 ${seconds} 秒后再试` : '发送验证码'}
              disabled={busy || seconds > 0}
              onClick={() => void sendCode()}
            />
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              没绑过邮箱？那就只能找班主任重置密码了（这个功能是可选的）。
            </Text>
            <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>
              额度：同一个邮箱 60 秒才能发一次验证码、1 小时最多 5 次、24 小时最多 10 次；
              同一个账号 24 小时最多重置 3 次密码。
            </Text>
          </Stack>
        )}

        {enabled !== false && step === 'reset' && (
          <Stack tokens={{ childrenGap: 12 }}>
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              验证码已经发到 {authService.maskEmail(email)}，请去邮箱查看（10 分钟内有效）。
            </Text>
            <TextField
              label="验证码（6 位数字）"
              value={code}
              maxLength={6}
              onChange={(_e, value) => setCode((value ?? '').replace(/\D/g, ''))}
              description="邮箱里那封《重置密码验证码》上面的 6 位数字"
            />
            <TextField
              label="新密码（至少 6 位）"
              type="password"
              canRevealPassword
              value={password}
              onChange={(_e, value) => setPassword(value ?? '')}
            />
            <TextField
              label="再输入一遍新密码"
              type="password"
              canRevealPassword
              value={confirm}
              onChange={(_e, value) => setConfirm(value ?? '')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitReset();
              }}
              description="两遍必须一模一样，写错了会提示你重来"
            />
            <PrimaryButton
              text={busy ? '提交中…' : '重置密码'}
              disabled={busy}
              onClick={() => void submitReset()}
            />
            <Stack horizontal tokens={{ childrenGap: 8 }}>
              <DefaultButton
                text={seconds > 0 ? `重发验证码（${seconds}s）` : '没收到？重发验证码'}
                disabled={busy || seconds > 0}
                onClick={() => void sendCode()}
              />
              <DefaultButton
                text="换个邮箱"
                disabled={busy}
                onClick={() => {
                  setStep('email');
                  setCode('');
                  setNotice(null);
                  setError(null);
                }}
              />
            </Stack>
            {quota?.remainingResetsToday !== undefined && (
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                今天还能重置密码 {quota.remainingResetsToday} 次（一天最多 {quota.dailyResetLimit ?? 3} 次）；
                本小时还能再发 {quota.remainingSendsThisHour ?? 0} 次验证码。
              </Text>
            )}
          </Stack>
        )}

        {enabled !== false && step === 'done' && (
          <Stack tokens={{ childrenGap: 12 }}>
            <MessageBar messageBarType={MessageBarType.success} isMultiline>
              密码已经重置成功！回到登录页，用「名字 / ID / 学号 + 新密码」登录就行。
            </MessageBar>
            <PrimaryButton text="去登录" onClick={() => navigate('/login', { replace: true })} />
          </Stack>
        )}

        <Separator />

        <Stack horizontal horizontalAlign="space-between" verticalAlign="center">
          <Link to="/login" style={{ color: '#0078d4', fontSize: 13 }}>
            返回登录
          </Link>
          <Link to="/" style={{ color: '#a19f9d', fontSize: 12 }}>
            ClassHub · 示例班级
          </Link>
        </Stack>
      </Stack>
    </div>
  );
};

export default ForgotPassword;
