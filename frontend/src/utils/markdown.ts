/**
 * Markdown 渲染器（不依赖第三方库，2026-09-24 升级成「标准格式友好版」）
 *
 * 支持（尽量对齐 CommonMark / GFM 的常见写法）：
 *   · 标题 # ~ ######（# 渲染成 h2，避免跟页面自己的 h1 打架）
 *   · **加粗** / __加粗__ / *斜体* / _斜体_ / ~~删除线~~ / `行内代码`
 *   · ``` 与 ~~~ 围栏代码块（可写语言），四个空格缩进的代码块
 *   · 有序 / 无序 / 任务列表，**支持任意层嵌套**（按缩进判断）
 *   · 引用（可嵌套 > >）、分隔线、缩进继续行（列表项写多行）
 *   · [链接](url "标题") / ![图片](url "标题") / <https://自动链接> / 裸网址
 *   · | 表格 |，第二行 |:---|---:| 支持左对齐 / 居中 / 右对齐
 *   · $行内公式$ 与 $$块公式$$（交给 KaTeX 渲染，加载不到就原样显示）
 *   · 反斜杠转义 \* \_ \` 等；行尾两个空格或一个 \ 表示强制换行
 *
 * 安全：整段文本先做 HTML 转义，只插入白名单标签 —— 正文里写 <script> 只会显示成文字。
 * 注意：**不支持原始 HTML**（为了安全），也不支持引用式链接 [文本][引用] / 脚注 / 定义列表。
 */

const escapeHtml = (source: string): string =>
  source
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** 只允许 http(s) 和站内地址，防止 javascript: 这类危险链接 */
const safeUrl = (url: string): string | null => {
  const value = url.trim();
  return /^(https?:\/\/|\/)/i.test(value) ? escapeHtml(value) : null;
};

const tokenMarker = '\u0000';

/** 行内语法 */
const renderInline = (source: string): string => {
  const tokens: string[] = [];
  const stash = (html: string): string => tokenMarker + (tokens.push(html) - 1) + tokenMarker;

  let text = source;

  // 1) 反斜杠转义：\* 之类先抽出来，免得被后面的语法吃掉
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!>~|$])/g, (_match, char: string) => stash(escapeHtml(char)));

  // 2) 行内代码（内部不再解析任何语法）
  text = text.replace(/`([^`\n]+)`/g, (_match, code: string) => stash(`<code>${escapeHtml(code)}</code>`));

  // 3) 行内公式 $...$（两边不留空格的才算，避免把「$5 元」当成公式）
  text = text.replace(/\$(?!\s)([^$\n]*?)(?<!\s)\$/g, (_match, tex: string) =>
    stash(
      `<span class="md-math" data-display="inline" data-tex="${escapeHtml(tex)}">$${escapeHtml(tex)}$</span>`,
    ),
  );

  // 4) 图片 / 链接（可带 "标题"）
  text = text.replace(
    /!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)/g,
    (match, alt: string, url: string, title?: string) => {
      const href = safeUrl(url);
      if (!href) return match;
      return stash(`<img src="${href}" alt="${escapeHtml(alt)}"${title ? ` title="${escapeHtml(title)}"` : ''} loading="lazy" decoding="async" />`);
    },
  );
  text = text.replace(
    /\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)/g,
    (match, label: string, url: string, title?: string) => {
      const href = safeUrl(url);
      if (!href) return match;
      return stash(
        `<a href="${href}" target="_blank" rel="noreferrer noopener"${title ? ` title="${escapeHtml(title)}"` : ''}>${escapeHtml(label)}</a>`,
      );
    },
  );

  // 5) 自动链接：<https://…> 和裸网址
  text = text.replace(/<((?:https?:\/\/)[^>\s]+)>/g, (_match, url: string) => {
    const href = safeUrl(url);
    return href ? stash(`<a href="${href}" target="_blank" rel="noreferrer noopener">${escapeHtml(url)}</a>`) : _match;
  });
  text = text.replace(/(^|[\s(（])((?:https?:\/\/)[^\s<)）]+)/g, (_match, prefix: string, url: string) => {
    const href = safeUrl(url);
    return href ? `${prefix}${stash(`<a href="${href}" target="_blank" rel="noreferrer noopener">${escapeHtml(url)}</a>`)}` : _match;
  });

  // 5.5) 安全（2026-09-28 补）：把剩下的纯文本整体做 HTML 转义。
  // 文件头部注释一直写着「整段文本先做 HTML 转义」，但代码里漏了这一步，
  // 结果公告 / 作业正文里写 <script>、<img onerror> 会被当成真标签执行。
  // （已抽出的代码 / 公式 / 链接用的是 \u0000 占位符，不受影响）
  text = escapeHtml(text);

  // 6) 强调（*** → ** → * → _ → ~~，顺序不能乱）
  text = text
    .replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<em>$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');

  // 7) 把抽出来的片段放回去
  return text.replace(/\u0000(\d+)\u0000/g, (_match, index: string) => tokens[Number(index)] ?? '');
};

const splitRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());

const isTableSeparator = (line: string): boolean =>
  !!line && /\|/.test(line) && /^[\s|:-]+$/.test(line) && /-/.test(line);

const alignOf = (cell: string): string => {
  const value = cell.replace(/\s/g, '');
  if (/^:-+:$/.test(value)) return 'center';
  if (/^:-+$/.test(value)) return 'left';
  if (/^-+:$/.test(value)) return 'right';
  return '';
};

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

/** 这一行是不是「块级」的开头（用来判断段落该在哪里断） */
const isBlockStart = (line: string): boolean =>
  /^\s*(```|~~~)/.test(line) ||
  /^\s*([-*_])(\s*\1){2,}\s*$/.test(line) ||
  /^\s*#{1,6}\s+/.test(line) ||
  /^\s*>/.test(line) ||
  /^\s*\$\$\s*$/.test(line) ||
  LIST_ITEM.test(line) ||
  /^ {4}\S/.test(line);

/** 解析一个列表（支持嵌套），返回下一个待处理的行号 */
const parseList = (lines: string[], start: number, out: string[]): number => {
  const first = LIST_ITEM.exec(lines[start]);
  if (!first) return start + 1;
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const tag = ordered ? 'ol' : 'ul';
  /** 存的是「每条的内容」而不是整个 <li>，这样嵌套列表能插进 </li> 之前 */
  const items: { html: string; task: boolean }[] = [];
  let i = start;

  while (i < lines.length) {
    const item = LIST_ITEM.exec(lines[i]);
    if (!item) break;

    // 缩进更深 → 嵌套列表，挂到「上一条」里面
    if (item[1].length > indent) {
      const nested: string[] = [];
      i = parseList(lines, i, nested);
      if (items.length > 0) items[items.length - 1].html += nested.join('');
      continue;
    }
    if (item[1].length < indent) break;
    if (/\d/.test(item[2]) !== ordered) break; // 有序/无序切换 → 本层结束

    let content = item[3];
    let prefix = '';
    const task = /^\[([ xX])\]\s*(.*)$/.exec(content);
    if (task) {
      const checked = task[1].toLowerCase() === 'x';
      content = task[2];
      prefix = `<input type="checkbox" disabled${checked ? ' checked' : ''} /> `;
    }

    let li = prefix + renderInline(content);
    i += 1;

    // 后面缩进的行属于这一条（作业里一条写多行就是这种）
    while (i < lines.length) {
      const next = lines[i];
      if (!next.trim()) break;
      if (LIST_ITEM.test(next)) break;
      if (!/^\s/.test(next)) break;
      li += `<br />${renderInline(next.trim())}`;
      i += 1;
    }
    items.push({ html: li, task: Boolean(task) });
  }

  const body = items
    .map((entry) => `<li${entry.task ? ' class="md-task"' : ''}>${entry.html}</li>`)
    .join('');
  out.push(`<${tag}${ordered ? '' : ' class="md-list"'}>${body}</${tag}>`);
  return i;
};

/** 把整段 Markdown 渲染成 HTML */
export const renderMarkdown = (source: string): string => {
  if (!source) return '';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const html: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // 围栏代码块 ``` / ~~~
    const fence = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      const marker = fence[1];
      const lang = fence[2];
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !new RegExp(`^\\s*${marker}`).test(lines[i])) {
        code.push(lines[i]);
        i += 1;
      }
      i += 1; // 跳过结束围栏
      html.push(
        `<pre class="md-code"${lang ? ` data-lang="${escapeHtml(lang)}"` : ''}><code>${escapeHtml(code.join('\n'))}</code></pre>`,
      );
      continue;
    }

    // 块公式 $$ … $$
    if (/^\s*\$\$\s*$/.test(line)) {
      const tex: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*\$\$\s*$/.test(lines[i])) {
        tex.push(lines[i]);
        i += 1;
      }
      i += 1;
      const value = tex.join('\n').trim();
      html.push(
        `<div class="md-math md-math-block" data-display="block" data-tex="${escapeHtml(value)}">$$${escapeHtml(value)}$$</div>`,
      );
      continue;
    }

    // 分隔线
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      html.push('<hr />');
      i += 1;
      continue;
    }

    // 标题
    const heading = /^\s*(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length + 1, 6);
      html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // 表格
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const head = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map(alignOf);
      i += 2;
      const body: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        body.push(splitRow(lines[i]));
        i += 1;
      }
      const cellStyle = (index: number) => (aligns[index] ? ` style="text-align:${aligns[index]}"` : '');
      const headHtml = head.map((cell, index) => `<th${cellStyle(index)}>${renderInline(cell)}</th>`).join('');
      const bodyHtml = body
        .map(
          (row) =>
            `<tr>${row.map((cell, index) => `<td${cellStyle(index)}>${renderInline(cell)}</td>`).join('')}</tr>`,
        )
        .join('');
      html.push(
        `<table class="md-table"><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`,
      );
      continue;
    }

    // 引用（连续多行合到一个 blockquote 里，支持 > > 嵌套）
    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quoted.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      html.push(`<blockquote>${renderMarkdown(quoted.join('\n'))}</blockquote>`);
      continue;
    }

    // 缩进代码块（四个空格）
    if (/^ {4}\S/.test(line)) {
      const code: string[] = [];
      while (i < lines.length && (/^ {4}\S/.test(lines[i]) || !lines[i].trim())) {
        code.push(lines[i].replace(/^ {4}/, ''));
        i += 1;
      }
      html.push(`<pre class="md-code"><code>${escapeHtml(code.join('\n').replace(/\n+$/, ''))}</code></pre>`);
      continue;
    }

    // 列表
    if (LIST_ITEM.test(line)) {
      i = parseList(lines, i, html);
      continue;
    }

    // 段落：把连续行合并成一段；行尾两个空格或 \ 表示强制换行
    const buffer: string[] = [];
    const startIndex = i;
    while (i < lines.length) {
      const current = lines[i];
      if (!current.trim()) break;
      if (i > startIndex && isBlockStart(current)) break;
      // 2026-09-28（站长第 12 条）：改成 GitHub 风格 breaks —— 单个换行也算换行。
      // 以前只有「行尾两个空格」或反斜杠才换行，所以公告里分行写的文字会被并成一段，
      // 值日公告那种自带换行的固定文案也会挤成一行。
      const hardBreak = true;
      const text = hardBreak ? current.replace(/( {2,}|\\)$/, '') : current;
      buffer.push(`${text}${hardBreak ? '\u0001BR\u0001' : ''}`);
      i += 1;
    }
    const paragraph = buffer
      .join(' ')
      // 去掉末尾的强制换行标记：每行都带标记后，「A / B / C」会多出一个收尾的 <br />
      .replace(/\u0001BR\u0001\s*$/, '')
      .split(/\u0001BR\u0001\s*/)
      .map((segment) => renderInline(segment.trim()))
      .join('<br />');
    html.push(`<p>${paragraph}</p>`);
  }

  return html.join('\n');
};

/** 去掉标记，只留纯文本（列表、通知摘要用） */
export const markdownToPlainText = (source: string): string =>
  (source ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+[.)])\s*/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
