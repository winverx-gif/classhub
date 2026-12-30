// Modified for ClassHub (2026-11-27~28) - see MODIFICATIONS.md in this folder
/**
 * 素材地址（2026-11-27）
 *
 * 自习室的素材（表情包 / 音乐 / 视频 / 更新图）不再放在本站，
 * 而是放在 Cloudflare Pages 项目 `classhub-assets` 上（149MB，不占家宽上行）。
 *
 * 为什么直接写绝对地址，而不是用 `/sticker/...` 这种根路径：
 *   本站根目录是 vite preview 管的，它会把找不到的路径当成 SPA 路由、回 index.html，
 *   视频/图片就会拿到一段 HTML，表现为“背景全黑 / 表情裂图”。
 *   直接指 CDN，少一层转发，也绕开浏览器对旧根路径的缓存。
 *
 * 换 CDN 时只改这里（构建时也可以用 VITE_ASSET_BASE 覆盖）。
 */
export const ASSET_BASE = import.meta.env?.VITE_ASSET_BASE || 'https://classhub-assets.pages.dev'
