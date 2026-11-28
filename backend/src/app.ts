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
          // index.html 不能缓存：否则改了代码、换了 hash 文件名，同学浏览器还在用旧页面
          if (/index\.html$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            return;
          }
          // 带 hash 的静态资源可以长期缓存
          if (/[\\/]assets[\\/]/.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    // 单页应用兜底：/study 下的其它路径都回 index.html
    app.get(['/study', '/study/*'], (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(studyDist, 'index.html'));
    });
  } else {
    console.warn('⚠️ 没找到 study/dist，自习室页面暂时不可用（先在 study 目录构建一次）');
  }

  /**
   * 自习室素材（2026-11-27）：上游代码里写的是根路径，例如 '/sticker/1.png'、
   * '/SpecialMusic/xxx.mp3'、'/1.mp4' —— 那是「public 目录挂在站点根上」的老习惯。
   *
   * 素材 149MB，站点是家宽上行，扛不住全班同时看视频，所以：
   *   1. 小文件（表情包 / 音乐 / 更新图 / 2.mp4 / 3.mp4）→ 302 到 jsDelivr（免费 CDN，缓存上游仓库）
   *   2. 大文件（1.mp4，24MB 超过 jsDelivr 单文件 20MB 限制）→ 用本机那份
   * 上游仓库是公开的，所以不涉及「再分发」素材。
   * 想换 CDN 改环境变量 STUDY_ASSET_CDN 即可，代码不用动。
   */
  /**
   * 自习室素材（2026-11-27）—— 全部走 Cloudflare Pages 项目 `classhub-assets`：
   *   /sticker/* /update/* /SpecialMusic/* /MikuVoice/*  +  /1.mp4 /2.mp4 /3.mp4
   * 实测 1.mp4 下载 7.7 MB/s，不占家宽上行；本机 study/public 那份留作备份。
   * 想换 CDN 设环境变量 STUDY_ASSET_CDN 即可（例如回退到 jsDelivr）。
   */
  const STUDY_ASSET_CDN = process.env.STUDY_ASSET_CDN || 'https://classhub-assets.pages.dev';

  /** 把 '/SpecialMusic/06 - 雪の日.mp3' 这类路径按段编码（CDN 对空格 / 中文很敏感） */
  const encodeAssetPath = (requestPath: string): string =>
    requestPath
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const requestPath = req.path;

    const isVideo = /^\/[123]\.mp4$/.test(requestPath);
    const isAssetDir = /^\/(sticker|update|SpecialMusic|MikuVoice)\//.test(requestPath);
    if (!isVideo && !isAssetDir) return next();

    // 浏览器 / Cloudflare 都能缓存这个跳转，避免每次都回源
    res.setHeader('Cache-Control', 'public, max-age=604800');
    return res.redirect(302, `${STUDY_ASSET_CDN}${encodeAssetPath(requestPath)}`);
  });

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
