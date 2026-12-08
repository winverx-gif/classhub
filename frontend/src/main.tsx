import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { loadTheme } from '@fluentui/react';
import { initializeIcons } from '@fluentui/font-icons-mdl2';
import App from './App';
import { appTheme } from './theme';
import { AuthProvider } from './hooks/useAuth';
import { NotificationProvider } from './hooks/useNotification';
import './index.css';

initializeIcons();

// 2026-12-08：用 loadTheme 而不是 ThemeProvider —— ThemeProvider 会包一层 div 并给整页铺白底，
// 把 body 的渐变背景完全盖住（第一次改版就踩了这个坑）。
loadTheme(appTheme);

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
      <BrowserRouter>
        <AuthProvider>
          <NotificationProvider>
            <App />
          </NotificationProvider>
        </AuthProvider>
      </BrowserRouter>
  </React.StrictMode>,
);
