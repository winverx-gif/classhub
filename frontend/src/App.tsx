import { lazy, useEffect } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import RequireCapability from './components/RequireCapability';
import ConfirmProvider from './components/ConfirmProvider';
import Login from './pages/Login';
import Register from './pages/Register';
import ForgotPassword from './pages/ForgotPassword';
import { onUnauthorized } from './services/api';
import { useAuth } from './hooks/useAuth';

/**
 * 代码分割：首页/登录/注册之外的其他页面都「用到时才下载」。
 * 首屏只需要 React + Fluent UI + 布局 + 首页，其余每个页面各是一个小文件，
 * 切换菜单时才按需加载（加载过程由 Layout 里的 Suspense 兜住，不会白屏）。
 */
const Dashboard = lazy(() => import('./pages/Dashboard'));
const MyGroup = lazy(() => import('./pages/MyGroup'));
const GroupManagement = lazy(() => import('./pages/GroupManagement'));
const StudentManagement = lazy(() => import('./pages/StudentManagement'));
const TeacherManagement = lazy(() => import('./pages/TeacherManagement'));
const ScoreManagement = lazy(() => import('./pages/ScoreManagement'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const RollCall = lazy(() => import('./pages/RollCall'));
const Announcements = lazy(() => import('./pages/Announcements'));
const AnnouncementDetail = lazy(() => import('./pages/AnnouncementDetail'));
const ChangeLog = lazy(() => import('./pages/ChangeLog'));
const Homework = lazy(() => import('./pages/Homework'));
const DutySchedule = lazy(() => import('./pages/DutySchedule'));
const Feedback = lazy(() => import('./pages/Feedback'));
const Profile = lazy(() => import('./pages/Profile'));

const App = () => {
  const { logout } = useAuth();
  const navigate = useNavigate();

  // 401 时自动退出并跳回登录页
  useEffect(() => {
    onUnauthorized(() => {
      logout();
      navigate('/login', { replace: true });
    });
  }, [logout, navigate]);

  return (
    <ConfirmProvider>
      <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      {/* 忘记密码：邮箱验证码自助重置（没配发信邮箱时页面会提示找站长/班主任） */}
      <Route path="/forgot" element={<ForgotPassword />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="mygroup" element={<MyGroup />} />
          {/* 2026-10-16：光靠菜单隐藏挡不住「直接敲网址」——管理页统一包一层权限守卫 */}
          <Route
            path="groups"
            element={
              <RequireCapability anyOf={['group:manage', 'group:rename']}>
                <GroupManagement />
              </RequireCapability>
            }
          />
          <Route
            path="students"
            element={
              <RequireCapability capability="student:manage">
                <StudentManagement />
              </RequireCapability>
            }
          />
          <Route path="teachers" element={<TeacherManagement />} />
          <Route
            path="scores"
            element={
              <RequireCapability capability="score:manage">
                <ScoreManagement />
              </RequireCapability>
            }
          />
          <Route path="leaderboard" element={<Leaderboard />} />
          <Route path="rollcall" element={<RollCall />} />
          <Route path="announcements" element={<Announcements />} />
          {/* 2026-09-24：公告详情单独一个路由 —— 它渲染在 Layout 内容区里，
              左侧导航和顶栏都不会被遮住，左上角有「返回公告列表」 */}
          <Route path="announcements/:id" element={<AnnouncementDetail />} />
          {/* 2026-11-25：网站更新日志（所有人可看） */}
          <Route path="changelog" element={<ChangeLog />} />
          <Route path="homework" element={<Homework />} />
          <Route path="duty" element={<DutySchedule />} />
          <Route path="feedback" element={<Feedback />} />
          <Route path="profile" element={<Profile />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
    </ConfirmProvider>
  );
};

export default App;
