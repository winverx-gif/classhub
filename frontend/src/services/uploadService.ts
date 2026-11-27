import { request } from './api';

/**
 * 图片上传（2026-09-23 新增）
 *
 * 公告 / 作业的 Markdown 编辑器里「插入图片」用：
 * 前端先压缩成 data URL，后端存成文件（backend\uploads\年-月\xxx.jpg），返回一个站内地址，
 * 正文里只放这个地址 —— 不然一张图几十万字符塞进正文，公告列表会变得很大。
 */
export const uploadImage = (dataUrl: string) =>
  request<{ url: string; bytes: number }>({
    url: '/uploads/image',
    method: 'POST',
    data: { dataUrl },
    // 2026-09-30：图片 data URL 也是几百 KB，默认 15 秒超时容易在慢网络下误报超时
    timeout: 60000,
  });
