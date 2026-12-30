import {
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as authService from '../services/authService';
import { getErrorMessage } from '../services/api';
import { useAuth } from '../hooks/useAuth';

/**
 * 还在用初始密码（学生 123456 / 初始班主任 teacher123）时，弹出**不可跳过**的窗口，
 * 必须把密码改掉才能继续用（后端也有一道同样的闸门，接口层面也会拦住）。
 *
 * 原来这里是「可以点今天先不改」的提醒，现已升级成强制；改完密码弹窗立即消失。
 */
const PasswordReminder = () => {
  const { user, logout, refresh, applyToken } = useAuth();
  const navigate = useNavigate();

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user?.usingDefaultPassword) return null;

  const mismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;

  const submit = async () => {
    if (!oldPassword) {
      setError('请先填当前密码（就是初始密码）');
      return;
    }
    if (newPassword.length < 6) {
      setError('新密码至少 6 位');
      return;
    }
    if (newPassword === oldPassword) {
      setError('新密码不能和初始密码一样');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一样');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await authService.changePassword(oldPassword, newPassword);
      // 改密码会让旧凭证作废（其它设备掉线），这里把本机的新凭证存下来，
      // 否则紧接着的 refresh() 会 401、把人踢回登录页
      applyToken(result.token);
      // 刷新用户信息：usingDefaultPassword 变成 false，这个弹窗自动消失
      await refresh();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      hidden={false}
      modalProps={{ isBlocking: true }}
      dialogContentProps={{
        type: DialogType.largeHeader,
        title: '先把初始密码改掉吧',
        subText: `${user.name}，你现在用的还是初始密码。初始密码全班都知道，改完才能继续使用系统。`,
      }}
    >
      <Stack tokens={{ childrenGap: 12 }}>
        {error && (
          <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
            {error}
          </MessageBar>
        )}

        <TextField
          label="当前密码（初始密码）"
          type="password"
          canRevealPassword
          placeholder="例如 123456"
          value={oldPassword}
          onChange={(_e, value) => setOldPassword(value ?? '')}
          autoComplete="current-password"
        />
        <TextField
          label="新密码"
          type="password"
          canRevealPassword
          placeholder="至少 6 位"
          description="只有自己知道的密码就行，别用学号、生日这类好猜的"
          value={newPassword}
          onChange={(_e, value) => setNewPassword(value ?? '')}
          autoComplete="new-password"
        />
        <TextField
          label="再输一次新密码"
          type="password"
          canRevealPassword
          placeholder="两次要一模一样"
          value={confirmPassword}
          errorMessage={mismatch ? '两次输入的密码不一样' : undefined}
          onChange={(_e, value) => setConfirmPassword(value ?? '')}
          autoComplete="new-password"
        />

        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          改完马上就能继续用，不用重新登录；忘了新密码可以找站长/班主任在「学生管理」里重置。
        </Text>
      </Stack>

      <DialogFooter>
        <PrimaryButton
          text={busy ? '保存中…' : '确定修改'}
          disabled={busy || mismatch}
          onClick={() => void submit()}
        />
        <DefaultButton
          text="退出登录"
          onClick={() => {
            logout();
            navigate('/login', { replace: true });
          }}
        />
      </DialogFooter>
    </Dialog>
  );
};

export default PasswordReminder;
