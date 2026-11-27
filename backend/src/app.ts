import express from 'express';
import fs from 'fs';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import routes from './routes';
import { gzipJson } from './middleware/compress';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';

dotenv.config();

export const createApp = () => {
  const app = express();

  app.set('trust proxy', 1);
  app.use(
    cors({
      origin: process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(',') : true,
      credentials: true,
    }),
  );
  // 2026-09-30 晚：头像改成原样存 GIF（不压缩）后，请求体可能是几 MB 的 data URL，
// 所以从 2mb 放到 8mb（配合 utils/constants.ts 的 AVATAR_MAX_DATA_URL = 440 万字符）
app.use(express.json({ limit: '8mb' }));
  app.use(express.urlencoded({ extended: true }));

  // 接口 JSON 用 gzip 压一下（家宽上传小，列表响应能少传一大半）
  app.use(gzipJson);

  // 简易访问日志
  app.use((req, _res, next) => {
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[${new Date().toLocaleTimeString('zh-CN')}] ${req.method} ${req.originalUrl}`);
    }
    next();
  });

  // 公告 / 作业里上传的图片（2026-09-23 新增）：backend\uploads 下按 年-月 存放
  // 放在 /api 路由之前，浏览器和 Cloudflare 都能长期缓存，不占接口响应
  app.use(
    '/api/uploads',
    express.static(path.join(__dirname, '..', 'uploads'), {
      index: false,
      fallthrough: true,
      maxAge: '30d',
      immutable: true,
      dotfiles: 'ignore',
    }),
  );

  app.use('/api', routes);

  /**
   * 自习室（2026-11-27 新增）：StudyWithMiku 那个 Vue 前端，构建产物放在 项目根/study/dist，
   * 由后端直接托管在 /study 下。前端（vite preview，4173）把 /study 代理到这里。
   * 聊天用原生 WebSocket：/study/ws（见 socket/studyChat.ts）。
   */
  const studyDist = path.join(__dirname, '..', '..', '..', 'study', 'dist');
  if (fs.existsSync(studyDist)) {
    app.use(
      '/study',
      express.static(studyDist, {
        index: 'index.html',
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          // 带 hash 的静态资源可以长期缓存，index.html 不能
          if (/[\\/]assets[\\/]/.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    // 单页应用兜底：/study 下的其它路径都回 index.html
    app.get(['/study', '/study/*'], (_req, res) => {
      res.sendFile(path.join(studyDist, 'index.html'));
    });
  } else {
    console.warn('⚠️ 没找到 study/dist，自习室页面暂时不可用（先在 study 目录构建一次）');
  }

  /**
   * 自习室素材（2026-11-27）：上游代码里写的是根路径，例如 '/sticker/1.png'、
   * '/SpecialMusic/xxx.mp3'、'/1.mp4' —— 那是「public 目录挂在站点根上」的老习惯。
   * 我们不想为了这个去改它几十处字符串（以后还要跟上游同步），
   * 所以直接把 study/public 也挂到根路径上，两边都能访问到。
   * （素材 149MB，不进 git，见 .gitignore）
   */
  const studyPublic = path.join(__dirname, '..', '..', '..', 'study', 'public');
  if (fs.existsSync(studyPublic)) {
    app.use(
      express.static(studyPublic, {
        index: false,
        fallthrough: true,
        maxAge: '7d',
        dotfiles: 'ignore',
      }),
    );
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};

export default createApp;
