import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Request, Response } from 'express';
import { ApiError, asyncHandler, ok } from '../utils/http';

/**
 * 图片上传（2026-09-23 新增）
 *
 * 用途：公告 / 作业的 Markdown 编辑器里插图片（值日表截图、通知照片等）。
 * 为什么不用「把图片塞进公告正文」：base64 一张图就上百 KB，
 * 公告列表每次都要把整段正文传给全班手机，太浪费；所以存成文件、正文里只放链接。
 *
 * 存哪：backend\uploads\<年-月>\<随机名>.<后缀>
 * 怎么访问：GET /api/uploads/2026-09/ab12cd34.jpg（通过前端的 /api 代理转到后端）
 *
 * ⚠️ 这些图片**不在数据库里**，备份数据库时不会带上它们，
 *    要一起复制 uploads 整个目录（台账/README 里已写明）。
 */
export const UPLOAD_ROOT = path.join(__dirname, '..', '..', 'uploads');

/** 解码后的最大体积（前端已经压过一轮，正常在 200 KB 上下） */
const MAX_BYTES = 1_500_000;

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export const uploadImage = asyncHandler(async (req: Request, res: Response) => {
  const dataUrl = String((req.body ?? {}).dataUrl ?? '');
  const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) {
    throw ApiError.badRequest('只支持 PNG / JPG / WebP / GIF 图片（也可以直接粘贴图片网址）');
  }

  const mime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) throw ApiError.badRequest('图片内容为空，再选一次吧');
  if (buffer.length > MAX_BYTES) {
    throw ApiError.badRequest(
      `图片有点大（${Math.round(buffer.length / 1024)} KB），请在编辑器里重新选一张，或先压到 1.5 MB 以内`,
    );
  }

  const folder = new Date().toISOString().slice(0, 7); // 例如 2026-09
  const dir = path.join(UPLOAD_ROOT, folder);
  fs.mkdirSync(dir, { recursive: true });

  const name = `${crypto.randomBytes(8).toString('hex')}.${EXT_BY_MIME[mime] ?? 'jpg'}`;
  fs.writeFileSync(path.join(dir, name), buffer);

  return ok(
    res,
    { url: `/api/uploads/${folder}/${name}`, bytes: buffer.length },
    '图片已上传',
  );
});
