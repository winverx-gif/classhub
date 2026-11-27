/**
 * 极简 Markdown → 单文件 HTML（自带样式 + A4 打印规则）
 * 只支持本文档用到的语法：标题、粗体、行内代码、列表、表格、引用、分隔线、段落。
 */
const fs = require('fs');
const path = require('path');

const src = process.argv[2];
const out = process.argv[3];
const title = process.argv[4] || '文档';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

const lines = fs.readFileSync(src, 'utf8').split(/\r?\n/);
const html = [];
let i = 0;
let inList = false;
let inQuote = false;

const closeList = () => {
  if (inList) {
    html.push('</ul>');
    inList = false;
  }
};
const closeQuote = () => {
  if (inQuote) {
    html.push('</blockquote>');
    inQuote = false;
  }
};

while (i < lines.length) {
  const line = lines[i];

  // 表格：连续以 | 开头的行
  if (/^\|/.test(line)) {
    closeList();
    closeQuote();
    const rows = [];
    while (i < lines.length && /^\|/.test(lines[i])) {
      const cells = lines[i].split('|').slice(1, -1).map((c) => c.trim());
      rows.push(cells);
      i++;
    }
    const body = rows.filter((r) => !r.every((c) => /^:?-{2,}:?$/.test(c) || c === ''));
    html.push('<table>');
    body.forEach((r, idx) => {
      const tag = idx === 0 ? 'th' : 'td';
      html.push('<tr>' + r.map((c) => '<' + tag + '>' + inline(c) + '</' + tag + '>').join('') + '</tr>');
    });
    html.push('</table>');
    continue;
  }

  if (/^\s*$/.test(line)) {
    closeList();
    closeQuote();
    i++;
    continue;
  }
  if (/^---+$/.test(line)) {
    closeList();
    closeQuote();
    html.push('<hr />');
    i++;
    continue;
  }
  const h = /^(#{1,4})\s+(.*)$/.exec(line);
  if (h) {
    closeList();
    closeQuote();
    html.push('<h' + h[1].length + '>' + inline(h[2]) + '</h' + h[1].length + '>');
    i++;
    continue;
  }
  if (/^>\s?/.test(line)) {
    closeList();
    if (!inQuote) {
      html.push('<blockquote>');
      inQuote = true;
    }
    html.push('<p>' + inline(line.replace(/^>\s?/, '')) + '</p>');
    i++;
    continue;
  }
  if (/^[-*]\s+/.test(line)) {
    closeQuote();
    if (!inList) {
      html.push('<ul>');
      inList = true;
    }
    html.push('<li>' + inline(line.replace(/^[-*]\s+/, '')) + '</li>');
    i++;
    continue;
  }
  if (/^\d+[.)]\s+/.test(line)) {
    closeQuote();
    if (!inList) {
      html.push('<ul class="num">');
      inList = true;
    }
    html.push('<li>' + inline(line.replace(/^\d+[.)]\s+/, '')) + '</li>');
    i++;
    continue;
  }

  closeList();
  closeQuote();
  html.push('<p>' + inline(line) + '</p>');
  i++;
}
closeList();
closeQuote();

const css = `
  :root { --line:#e1dfdd; --muted:#605e5c; --blue:#0f6cbd; }
  * { box-sizing: border-box; }
  body { margin:0; background:#f3f2f1; font-family:"Microsoft YaHei","PingFang SC",system-ui,sans-serif; color:#201f1e; line-height:1.75; }
  .page { max-width: 900px; margin: 0 auto; background:#fff; padding: 40px 48px 64px; }
  h1 { font-size: 28px; margin: 0 0 8px; }
  h2 { font-size: 20px; margin: 32px 0 10px; padding-bottom:6px; border-bottom:2px solid var(--blue); }
  h3 { font-size: 16px; margin: 22px 0 8px; }
  h4 { font-size: 15px; margin: 18px 0 6px; }
  p { margin: 8px 0; }
  code { background:#f3f2f1; padding:1px 5px; border-radius:3px; font-family:Consolas,monospace; font-size:13px; }
  table { border-collapse: collapse; width:100%; margin: 12px 0 18px; font-size:14px; }
  th, td { border:1px solid var(--line); padding:7px 10px; text-align:left; vertical-align:top; }
  th { background:#f5faff; font-weight:700; }
  ul { margin: 8px 0; padding-left: 22px; }
  li { margin: 4px 0; }
  blockquote { margin: 14px 0; padding: 10px 16px; background:#fff9f0; border-left:4px solid #f7b52c; color:#3b3a39; }
  blockquote p { margin: 4px 0; font-size: 14px; }
  hr { border:none; border-top:1px solid var(--line); margin: 26px 0; }
  .tip { color: var(--muted); font-size: 13px; }
  @media print {
    body { background:#fff; }
    .page { max-width:none; padding:0; }
    h2 { page-break-after: avoid; }
    table, tr, blockquote { page-break-inside: avoid; }
    @page { size: A4; margin: 14mm 12mm; }
  }
  @media (max-width: 640px) {
    .page { padding: 20px 16px 40px; }
    h1 { font-size: 22px; }
    table { font-size: 13px; }
  }
`;

const doc = [
  '<!doctype html>',
  '<html lang="zh-CN"><head><meta charset="utf-8" />',
  '<meta name="viewport" content="width=device-width, initial-scale=1" />',
  '<title>' + esc(title) + '</title>',
  '<style>' + css + '</style>',
  '</head><body><div class="page">',
  html.join('\n'),
  '<p class="tip">本页由 <code>' + path.basename(src) + '</code> 自动生成，可直接双击打开或打印成 PDF。</p>',
  '</div></body></html>',
].join('\n');

fs.writeFileSync(out, doc, 'utf8');
console.log('生成: ' + out + '  (' + Math.round(fs.statSync(out).size / 1024) + ' KB)');
