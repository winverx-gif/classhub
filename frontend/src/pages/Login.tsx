import { Stack, Text } from '@fluentui/react';
import { Navigate } from 'react-router-dom';
import LoginForm from '../components/LoginForm';
import { useAuth } from '../hooks/useAuth';

const Login = () => {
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
            width: 420,
            maxWidth: '100%',
            background: '#fff',
            borderRadius: 8,
            boxShadow: '0 8px 28px rgba(0,0,0,0.12)',
          },
        }}
      >
        <Stack tokens={{ childrenGap: 4 }}>
          <Text variant="xxLarge" styles={{ root: { fontWeight: 700, color: '#0078d4' } }}>
            ClassHub
          </Text>
          <Text styles={{ root: { color: '#605e5c' } }}>示例班级</Text>
        </Stack>
        <LoginForm />
      </Stack>
    </div>
  );
};

export default Login;
