import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 统一的代理配置：开发(dev) 与 预览(preview) 都用它，保证 /api 与 /socket.io 同源转发到后端
const BACKEND = 'http://localhost:3001';

const proxy: Record<string, { target: string; changeOrigin?: boolean; ws?: boolean }> = {
  '/api': { target: BACKEND, changeOrigin: true, ws: true },
  '/socket.io': { target: BACKEND, changeOrigin: true, ws: true },
  // 自习室（2026-11-27）：Vue 子应用由后端托管，聊天用原生 WebSocket（/study/ws）
  '/study': { target: BACKEND, changeOrigin: true, ws: true },
};

/**
 * 自习室素材（2026-11-27 第二次修）：
 * 自习室页面里写的是根路径 `/1.mp4`、`/sticker/x.webp`、`/SpecialMusic/x.mp3`。
 * 站点根目录是 vite preview 在管，它会把这些“不存在的路径”当成 SPA 路由、回 index.html（text/html），
 * 视频和图片就全黑了。所以必须转发给后端，由后端 302 到 Cloudflare Pages。
 */
['/sticker', '/update', '/SpecialMusic', '/MikuVoice'].forEach((prefix) => {
  proxy[prefix] = { target: BACKEND, changeOrigin: true };
});
['/1.mp4', '/2.mp4', '/3.mp4'].forEach((file) => {
  proxy[file] = { target: BACKEND, changeOrigin: true };
});

export default defineConfig({
  plugins: [react()],
  // 构建时间戳：会注入到代码里，登录页最下面显示「前端版本」，
  // 用来一眼判断「网站上的前端到底更新了没有」（2026-09-21 加）
  define: {
    __APP_BUILD__: JSON.stringify(
      new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }),
    ),
  },
  server: {
    host: true,
    port: 5173,
    // 通过隧道域名访问时必须放开，否则会报 Blocked request. This host is not allowed.
    allowedHosts: true,
    proxy,
  },
  preview: {
    host: true,
    port: 4173,
    allowedHosts: true,
    proxy,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        /**
         * 手动分包：把「不常变的库」和「各页面」分开。
         * 好处：改了自己的代码后，同学浏览器里缓存的 React / Fluent UI 还能继续用，
         * 只需重新下载变动的那几个小文件。
         */
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('@fluentui') || id.includes('@uifabric')) return 'fluent';
          if (id.includes('react-router') || id.includes('/react-dom/') || id.includes('/react/') || id.includes('scheduler')) {
            return 'react';
          }
          return 'vendor';
        },
      },
    },
  },
});
