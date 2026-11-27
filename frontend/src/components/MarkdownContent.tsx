import { useEffect, useMemo, useRef } from 'react';
import { renderMarkdown } from '../utils/markdown';
import { ensureKatex } from '../utils/katex';

/**
 * 渲染 Markdown 内容（已做 HTML 转义，安全）
 *
 * 2026-09-24：加上了数学公式渲染 —— 正文里出现 $…$ / $$…$$ 时，
 * 才去 CDN 加载 KaTeX 并把公式画出来；加载不到就保持原文（$…$），不影响其它内容。
 */
const MarkdownContent = ({ content, className }: { content: string; className?: string }) => {
  const html = useMemo(() => renderMarkdown(content ?? ''), [content]);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>('.md-math[data-tex]'));
    if (nodes.length === 0) return;

    let cancelled = false;
    void ensureKatex().then((katex) => {
      if (cancelled || !katex) return; // 没加载到就保持原样
      nodes.forEach((node) => {
        const tex = node.dataset.tex ?? '';
        if (!tex) return;
        try {
          katex.render(tex, node, {
            displayMode: node.dataset.display === 'block',
            throwOnError: false,
            strict: false,
          });
        } catch {
          /* 公式写错了就保持原文，不炸整个页面 */
        }
      });
    });

    return () => {
      cancelled = true;
    };
  }, [html]);

  return (
    <div
      ref={rootRef}
      className={`markdown-body ${className ?? ''}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

export default MarkdownContent;
