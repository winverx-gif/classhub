/**
 * 统一头像组件（2026-09-28 新增，站长第 5 / 6 / 10 条）
 *
 * 站里以前每处都自己写一段 <img> + 占位 div，样式各不相同。现在统一走这里：
 * - 有头像：显示图片（lazy + async，列表长也不怕）
 * - 没头像：显示「名字首字」的圆形占位，底色按名字固定（不是一片灰，能区分人）
 * - 小组头像传 square，用圆角方形，跟学生头像区分开
 *
 * 头像地址直接来自后端：学生 `/api/avatars/:id/:指纹`、小组 `/api/groups/:id/avatar/:指纹`
 * （都是带指纹的地址，可以长期缓存；列表接口不传 base64）
 */

interface AvatarProps {
  /** 头像地址；没有就退回首字占位 */
  src?: string | null;
  /** 名字：既作为 alt，也用来取首字 */
  name?: string | null;
  /** 直径（像素），默认 32 */
  size?: number;
  /** 小组头像用圆角方形，默认圆形 */
  square?: boolean;
}

/** 首字占位的配色（挑的是 Fluent 里对比度够、彼此好区分的一组） */
const PALETTE = [
  '#0078d4',
  '#107c10',
  '#8764b8',
  '#c239b3',
  '#d83b01',
  '#038387',
  '#498205',
  '#8e562e',
];

const colorOf = (text: string): string => {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) % 100000;
  return PALETTE[hash % PALETTE.length];
};

export const Avatar = ({ src, name, size = 32, square = false }: AvatarProps) => {
  const label = (name ?? '').trim();
  const radius = square ? Math.round(size * 0.25) : '50%';

  if (src) {
    return (
      <img
        src={src}
        alt={label}
        title={label}
        loading="lazy"
        decoding="async"
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          objectFit: 'cover',
          display: 'block',
          flexShrink: 0,
          background: '#f3f2f1',
        }}
      />
    );
  }

  return (
    <div
      aria-label={label || undefined}
      title={label || undefined}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: label ? colorOf(label) : '#edebe9',
        color: label ? '#ffffff' : '#605e5c',
        fontSize: Math.max(11, Math.round(size * 0.42)),
        fontWeight: 600,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        userSelect: 'none',
      }}
    >
      {label.slice(0, 1) || '?'}
    </div>
  );
};

export default Avatar;
