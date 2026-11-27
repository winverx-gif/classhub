/**
 * 头像 data URL 的上限 —— 要和后端 `backend/src/utils/constants.ts` 的
 * `AVATAR_MAX_DATA_URL` 保持一致（440 万字符 ≈ 3MB 的 GIF）。
 */
const MAX_AVATAR_DATA_URL = 4_400_000;
/** GIF 原样存（保住动画），文件本身最大 3MB（再大传到公网太慢） */
const MAX_GIF_FILE_SIZE = 3 * 1024 * 1024;

/** 把用户选的图片裁成方图再压成小体积的 data URL（约 20KB）；GIF 除外，见下 */
export const fileToAvatar = (file: File, size = 160): Promise<string> =>
  new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('请选择图片文件'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      reject(new Error('图片太大了，请选 5MB 以内的'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('图片读取失败，换一张试试'));
    reader.onload = () => {
      const dataUrl = String(reader.result);
      // 2026-09-30（站长第 9 条）：GIF 头像是动图，canvas 只会画第一帧（上传后就不动了），
      // 所以跳过压缩、原图存下来，动画就保住了。
      // 但头像存的是 data URL（base64 ≈ 原体积 1.37 倍），后端限制 40 万字符，
      // 所以这里先拦一道，免得选完才发现存不下。
      if (file.type === 'image/gif') {
        // 2026-09-30（站长第 9 条）：GIF 是动图，canvas 只会画第一帧（上传后就不动了），
        // 所以跳过压缩、原图存下来，动画就保住了。
        // 代价是不能压缩：普通图片走下面的 canvas 压缩、多少 MB 都能变小，
        // GIF 只能按大小拦一道（否则传上去也很慢、还可能超过后端上限）。
        if (file.size > MAX_GIF_FILE_SIZE || dataUrl.length > MAX_AVATAR_DATA_URL) {
          reject(
            new Error(
              `这张 GIF 有 ${(file.size / 1024 / 1024).toFixed(1)}MB，超过 3MB 上限了。` +
                '普通图片会自动压缩，GIF 要保持动画所以不能压 —— 换一张小一点的 GIF，或者用静态图片吧。',
            ),
          );
          return;
        }
        resolve(dataUrl);
        return;
      }

      const image = new Image();
      image.onerror = () => reject(new Error('这张图片打不开，换一张试试'));
      image.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('当前浏览器不支持图片处理'));
          return;
        }
        // 等比缩放 + 居中裁切，保证是正方形
        const scale = Math.max(size / image.width, size / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        ctx.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      image.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });

/**
 * 把图片压缩成 data URL（2026-09-23 新增，给公告 / 作业编辑器的「插入图片」用）
 * 和头像不一样：不裁成方图，只等比缩小（默认最宽 1280px）+ JPEG 压缩，
 * 这样一张手机截图大概 100~300KB，后端再存成文件，不会把公网传得很慢。
 */
export const fileToImageDataUrl = (file: File, maxWidth = 1280, quality = 0.82): Promise<string> =>
  new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('请选择图片文件'));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      reject(new Error('图片太大了，请选 12MB 以内的'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('图片读取失败，换一张试试'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('这张图片打不开，换一张试试'));
      image.onload = () => {
        const scale = Math.min(1, maxWidth / image.width);
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('当前浏览器不支持图片处理'));
          return;
        }
        // GIF 保持原样（canvas 会把它变成静态图）
        if (file.type === 'image/gif') {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
