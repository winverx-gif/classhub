import { DefaultButton, MessageBar, MessageBarType, PrimaryButton, Stack, Text, TextField } from '@fluentui/react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { getErrorMessage, takeLoginNotice } from '../services/api';
import { fetchAuthConfig } from '../services/authService';

const LoginForm = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allowRegister, setAllowRegister] = useState(true);
  const [emailResetEnabled, setEmailResetEnabled] = useState(true);
  // 被别的设备顶替 / 密码被改时，后端会说明原因；这里显示一次
  const [kickedNotice, setKickedNotice] = useState<string | null>(() => takeLoginNotice());

  const from = (location.state as { from?: string } | null)?.from ?? '/';

  // 管理员可通过 ALLOW_REGISTER=false 关闭自助注册；
  // 班主任配好 SMTP 之后才显示「忘记密码」这条自助通道
  useEffect(() => {
    fetchAuthConfig()
      .then((config) => {
        setAllowRegister(config.allowRegister);
        setEmailResetEnabled(config.emailResetEnabled !== false);
      })
      .catch(() => {
        setAllowRegister(true);
        setEmailResetEnabled(true);
      });
  }, []);

  const handleSubmit = async () => {
    if (!identifier.trim() || !password) {
      setError('请输入你的名字（或 ID）和密码');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await login(identifier.trim(), password);
      // 登录提醒（含 IP / 归属地）不再在这里弹：
      // 2026-09-30（站长第 8 条）改成「登录后补弹未读通知」统一处理
      //（见 hooks/useNotification.tsx 的 catchUpUnread）——
      // 它读的是库里的未读通知，在这里再弹一次会弹两遍。
      navigate(from, { replace: true });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {kickedNotice && (
        <MessageBar
          messageBarType={MessageBarType.warning}
          onDismiss={() => setKickedNotice(null)}
        >
          {kickedNotice}
        </MessageBar>
      )}
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}
      <TextField
        label="名字 / ID"
        placeholder="输入你的名字（也可以在个人中心设一个 ID）"
        value={identifier}
        onChange={(_e, value) => setIdentifier(value ?? '')}
        autoComplete="username"
        description="用姓名就能登录；设过 ID 的同学，用 ID 也可以；学号同样有效"
      />
      <TextField
        label="密码"
        type="password"
        canRevealPassword
        placeholder="请输入密码"
        value={password}
        onChange={(_e, value) => setPassword(value ?? '')}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void handleSubmit();
        }}
        autoComplete="current-password"
        description="新同学的初始密码是 123456，首次登录会要求你先改成自己的密码"
      />
      <PrimaryButton
        text={submitting ? '登录中…' : '登录'}
        disabled={submitting}
        onClick={() => void handleSubmit()}
      />
      {emailResetEnabled && (
        <div style={{ textAlign: 'center' }}>
          <Link to="/forgot" style={{ color: '#0078d4', fontSize: 13 }}>
            忘记密码？（用绑定的邮箱收验证码自己重置）
          </Link>
        </div>
      )}
      {allowRegister && (
        <>
          <DefaultButton text="还没有账号？去注册" onClick={() => navigate('/register')} />
          <div style={{ textAlign: 'center' }}>
            <Link to="/register" style={{ color: '#0078d4', fontSize: 12 }}>
              用姓名和学号注册即可
            </Link>
          </div>
        </>
      )}
      {!allowRegister && (
        <MessageBar messageBarType={MessageBarType.info}>
          管理员已关闭自助注册，账号请联系班主任开通。
        </MessageBar>
      )}

      {/* 前端版本：判断「网站到底更新了没有」最直接的办法 */}
      <Text variant="small" styles={{ root: { textAlign: 'center', color: '#a19f9d' } }}>
        前端版本：{__APP_BUILD__}
      </Text>
    </Stack>
  );
};

export default LoginForm;
