import {
  DefaultButton,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Stack,
  TextField,
} from '@fluentui/react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { getErrorMessage } from '../services/api';
import { fetchAuthConfig } from '../services/authService';

/**
 * 注册表单
 * 注意：这里不再请求 /groups（该接口需要登录，未登录调用会拿到 401 并把用户踢回登录页）。
 * 所在小组由班主任在「小组管理」中分配。
 */
const RegisterForm = () => {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [nickname, setNickname] = useState('');
  const [studentId, setStudentId] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allowRegister, setAllowRegister] = useState<boolean | null>(null);

  useEffect(() => {
    fetchAuthConfig()
      .then((config) => setAllowRegister(config.allowRegister))
      .catch(() => setAllowRegister(true));
  }, []);

  const handleSubmit = async () => {
    if (!name.trim() || !studentId.trim() || !password) {
      setError('姓名、学号和密码都必须填写');
      return;
    }
    if (password.length < 6) {
      setError('密码至少 6 位');
      return;
    }
    if (password !== confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await register({
        name: name.trim(),
        studentId: studentId.trim(),
        password,
        nickname: nickname.trim() || null,
      });
      navigate('/', { replace: true });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (allowRegister === false) {
    return (
      <Stack tokens={{ childrenGap: 16 }}>
        <MessageBar messageBarType={MessageBarType.info}>
          管理员已关闭自助注册，请联系班主任为你开通账号（或使用老师分发的学号 + 默认密码登录）。
        </MessageBar>
        <DefaultButton text="返回登录" onClick={() => navigate('/login')} />
      </Stack>
    );
  }

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}
      <TextField
        label="姓名"
        required
        value={name}
        onChange={(_e, v) => setName(v ?? '')}
        description="登录时可以直接用这个名字"
      />
      <TextField
        label="ID（昵称，可选）"
        value={nickname}
        onChange={(_e, v) => setNickname(v ?? '')}
        placeholder="例如：小赵 / zhaoming"
        description="设了以后，登录时用姓名或这个 ID 都可以；也可以以后在「个人中心」再设"
      />
      <TextField
        label="学号"
        required
        value={studentId}
        onChange={(_e, v) => setStudentId(v ?? '')}
        description="学号只是给老师核对名单用的，登录时用姓名或 ID 即可"
      />
      <TextField
        label="密码（至少 6 位）"
        type="password"
        canRevealPassword
        required
        value={password}
        onChange={(_e, v) => setPassword(v ?? '')}
      />
      <TextField
        label="确认密码"
        type="password"
        canRevealPassword
        required
        value={confirm}
        onChange={(_e, v) => setConfirm(v ?? '')}
      />
      <PrimaryButton
        text={submitting ? '注册中…' : '注册并登录'}
        disabled={submitting || allowRegister === null}
        onClick={() => void handleSubmit()}
      />
      <DefaultButton text="返回登录" onClick={() => navigate('/login')} />
    </Stack>
  );
};

export default RegisterForm;
