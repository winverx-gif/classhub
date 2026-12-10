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
        background: 'transparent',
        padding: 24,
      }}
    >
      <div className="auth-bg" aria-hidden="true" />
      <Stack
        className="glass-card"
        tokens={{ childrenGap: 20, padding: 32 }}
        styles={{
          root: {
            width: 420,
            maxWidth: '100%',
          },
        }}
      >
        <Stack tokens={{ childrenGap: 4 }}>
          <Text variant="xxLarge" styles={{ root: { fontWeight: 700, color: 'var(--accent)' } }}>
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
