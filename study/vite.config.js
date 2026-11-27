import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

/**
 * ClassHub 自习室（基于 shshouse/StudyWithMiku，GPL-3.0）
 *
 * 跟上游的差别（2026-11-27 融合时改的）：
 *   · base 固定成 /study/ —— 由 ClassHub 后端在同一个域名下托管；
 *   · 去掉了 PWA（workbox 会把几百兆素材塞进浏览器缓存，家用上行扛不住）；
 *   · 接口全部走同源的 /api/study/*，聊天走 /study/ws。
 */
export default defineConfig({
  base: '/study/',
  plugins: [vue()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
  server: {
    port: 3000,
    proxy: {
      '/api': { target: 'http://localhost:3001', changeOrigin: true },
      '/study/ws': { target: 'ws://localhost:3001', ws: true, changeOrigin: true },
    },
  },
  publicDir: 'public',
  assetsInclude: ['**/*.mp4', '**/*.webm', '**/*.ogg'],
  optimizeDeps: {
    include: ['vue'],
  },
})
