import { Request, Response, NextFunction } from 'express';
import zlib from 'zlib';

/**
 * 极简 gzip 压缩（2026-09-21）
 *
 * 为什么不用 `compression` 中间件：装它要 npm 联网，而这台服务器装东西不方便；
 * 用 Node 自带的 zlib 就够了 —— 只压 JSON（接口返回），超过 1KB 才压。
 * 静态资源（js/css）本来就由 Cloudflare 的 Brotli/gzip 负责，不用管。
 */
export const gzipJson = (_req: Request, res: Response, next: NextFunction) => {
  const accept = String(res.req.headers['accept-encoding'] ?? '');
  if (!accept.includes('gzip')) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);

  res.json = (body: unknown) => {
    let payload: Buffer;
    try {
      payload = Buffer.from(JSON.stringify(body) ?? '', 'utf8');
    } catch {
      return originalJson(body);
    }

    // 小响应不值得压（还要带 gzip 头，反而更麻烦）
    if (payload.length < 1024) return originalJson(body);

    const compressed = zlib.gzipSync(payload, { level: 6 });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(compressed.length));
    res.setHeader('Vary', 'Accept-Encoding');
    return res.end(compressed);
  };

  next();
};
