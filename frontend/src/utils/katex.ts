/**
 * 按需加载 KaTeX（2026-09-24 新增）
 *
 * 为什么要这样：数学公式渲染要靠 KaTeX，但它带一堆字体文件（接近 1MB），
 * 班里 99% 的公告/作业根本没有公式 —— 所以**只在正文里出现 $…$ 时才去加载**，
 * 而且从 CDN 拿，不进我们的构建产物（升级 KaTeX 不用重新打包网站）。
 *
 * 可用性：依次尝试「bootcdn → jsdelivr → unpkg」，第一个成功的就用它；
 * 全都拿不到（比如学校网络拦了 CDN）时返回 null，公式会**原样显示 $…$**，
 * 其它功能完全不受影响。
 */

declare global {
  interface Window {
    katex?: {
      render: (tex: string, element: HTMLElement, options?: Record<string, unknown>) => void;
    };
  }
}

const BASES = [
  'https://cdn.bootcdn.net/ajax/libs/KaTeX/0.16.9',
  'https://cdn.jsdelivr.net/npm/katex@0.16/dist',
  'https://unpkg.com/katex@0.16/dist',
];

let pending: Promise<Window['katex'] | null> | null = null;

const injectStylesheet = (base: string) => {
  const id = 'classhub-katex-css';
  if (document.getElementById(id)) return;
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = `${base}/katex.min.css`;
  document.head.appendChild(link);
};

const loadFrom = (index: number): Promise<Window['katex'] | null> =>
  new Promise((resolve) => {
    if (index >= BASES.length) {
      resolve(null);
      return;
    }
    const base = BASES[index];
    const script = document.createElement('script');
    script.src = `${base}/katex.min.js`;
    script.async = true;
    script.onload = () => {
      if (window.katex) {
        injectStylesheet(base);
        resolve(window.katex);
      } else {
        resolve(null);
      }
    };
    script.onerror = () => {
      script.remove();
      void loadFrom(index + 1).then(resolve);
    };
    document.head.appendChild(script);
  });

/** 需要时加载 KaTeX；拿不到就返回 null（调用方保持原文） */
export const ensureKatex = (): Promise<Window['katex'] | null> => {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.katex) return Promise.resolve(window.katex);
  if (!pending) pending = loadFrom(0);
  return pending;
};
