import crypto from 'crypto';

/**
 * 头像 URL 化（2026-09-21 性能优化）
 *
 * 以前列表接口直接把头像（base64 data URL，一张约 20~30KB）塞进 JSON 里：
 *   · 全班排行榜返回 42 张 → 每次打开排行榜都要传 ~1MB，家里百兆宽带下确实慢；
 *   · 而且浏览器 / Cloudflare 都没法缓存（它是 JSON 里的一坨文本）。
 *
 * 现在改成：列表里只给一个带指纹的短 URL，真正的图片由 `/api/avatars/:id/:hash` 单独返回，
 * 且带 `Cache-Control: public, max-age=31536000, immutable` —— 浏览器和 Cloudflare 都能长期缓存，
 * 换头像时 hash 变了、URL 也变了，所以不会出现「换了头像还是旧图」。
 */
export const avatarVersion = (avatar: string): string =>
  crypto.createHash('md5').update(avatar).digest('hex').slice(0, 8);

export const avatarUrlOf = (userId: number, avatar: string | null | undefined): string | null =>
  avatar ? `/api/avatars/${userId}/${avatarVersion(avatar)}` : null;

/**
 * 小组头像的 URL 化（2026-09-23）：和用户头像同一套做法。
 * 小组列表接口以前把 7 个组的 base64 头像全塞进 JSON（一份上百 KB），
 * 而几乎每个页面（首页、点名、加减分、值日、学生管理……）都拉一次小组列表，
 * 所以在手机上会明显发卡。现在只给一个可长期缓存的短地址。
 */
export const groupAvatarUrlOf = (
  groupId: number,
  avatar: string | null | undefined,
): string | null => (avatar ? `/api/groups/${groupId}/avatar/${avatarVersion(avatar)}` : null);
