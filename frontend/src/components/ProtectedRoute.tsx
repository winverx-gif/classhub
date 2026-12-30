import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import LoadingSpinner from './LoadingSpinner';

/** 路由守卫：未登录跳转到登录页 */
const ProtectedRoute = () => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingSpinner label="正在校验登录状态…" height="100vh" />;
  if (!user) {
    // 2026-12-25：把查询串也带上，登录后仍能回到 ?tab=summary&present=1 这类直接展示地址
    return <Navigate to="/login" state={{ from: `${location.pathname}${location.search}${location.hash}` }} replace />;
  }

  return <Outlet />;
};

export default ProtectedRoute;
