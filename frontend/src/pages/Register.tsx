import { Stack, Text } from '@fluentui/react';
import { Navigate } from 'react-router-dom';
import RegisterForm from '../components/RegisterForm';
import { useAuth } from '../hooks/useAuth';

const Register = () => {
  const { user, loading } = useAuth();
  if (!loading && user) return <Navigate to="/" replace />;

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
        tokens={{ childrenGap: 20, padding: 32 }}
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
          <Text variant="xxLarge" styles={{ root: { fontWeight: 700, color: '#0078d4' } }}>
            注册账号
          </Text>
          <Text styles={{ root: { color: '#605e5c' } }}>
            使用真实姓名与学号注册，方便老师统计积分
          </Text>
        </Stack>
        <RegisterForm />
      </Stack>
    </div>
  );
};

export default Register;
