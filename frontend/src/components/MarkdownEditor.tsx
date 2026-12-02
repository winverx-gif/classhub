import {
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  IconButton,
  ITextField,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Separator,
  SpinButton,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useRef, useState } from 'react';
import type { ClipboardEvent as ReactClipboardEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import MarkdownContent from './MarkdownContent';
import { fileToImageDataUrl } from '../utils/avatar';
import { uploadImage } from '../services/uploadService';
import { getErrorMessage } from '../services/api';

interface Tool {
  iconName: string;
  title: string;
  /** 选中文字前后各插一段（没选就插占位文字，并选中它） */
  before?: string;
  after?: string;
  placeholder?: string;
  /** 整块插入（表格、代码块、块公式），会另起一行 */
  block?: string;
}

/** 工具栏：分组显示，中间用竖线隔开 */
const TOOL_GROUPS: Tool[][] = [
  [
    { iconName: 'Header1', title: '一级标题', before: '# ', placeholder: '标题' },
    { iconName: 'Header2', title: '二级标题', before: '## ', placeholder: '标题' },
    { iconName: 'Header3', title: '三级标题', before: '### ', placeholder: '标题' },
  ],
  [
    { iconName: 'Bold', title: '加粗（**文字**）', before: '**', after: '**', placeholder: '加粗' },
    { iconName: 'Italic', title: '斜体（*文字*）', before: '*', after: '*', placeholder: '斜体' },
    { iconName: 'Strikethrough', title: '删除线（~~文字~~）', before: '~~', after: '~~', placeholder: '删除' },
    { iconName: 'Code', title: '行内代码（`代码`）', before: '`', after: '`', placeholder: '代码' },
  ],
  [
    { iconName: 'BulletedList', title: '无序列表', before: '- ', placeholder: '列表项' },
    { iconName: 'NumberedList', title: '有序列表', before: '1. ', placeholder: '列表项' },
    { iconName: 'CheckboxComposite', title: '待办（- [ ] 事项）', before: '- [ ] ', placeholder: '要做的事' },
    { iconName: 'RightDoubleQuote', title: '引用', before: '> ', placeholder: '引用文字' },
  ],
  [
    { iconName: 'CodeEdit', title: '代码块', block: '```\n代码写在这里\n```' },
    { iconName: 'Remove', title: '分隔线', block: '---' },
  ],
  [
    { iconName: 'Link', title: '链接（[文字](网址)）', before: '[', after: '](https://)', placeholder: '链接文字' },
    { iconName: 'Media', title: '图片网址（![说明](网址)）', before: '![', after: '](https://)', placeholder: '图片说明' },
  ],
  [
    { iconName: 'Variable', title: '行内公式（$公式$）', before: '$', after: '$', placeholder: 'a^2+b^2=c^2' },
    { iconName: 'Calculator', title: '块公式（单独一行显示）', block: '$$\n\\frac{a}{b} = c\n$$' },
  ],
];

/**
 * Markdown 编辑器（图形化工具栏 + 实时预览 + 插图 + 公式）
 *
 * 2026-09-24 升级：
 *   · 表格改成「选行列数」生成骨架；新增行内 / 块公式按钮；新增语法帮助面板
 *   · 预览改用 MarkdownContent 渲染 —— 所以预览里也能看到数学公式
 */
interface Props {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  disabled?: boolean;
  description?: string;
  defaultShowPreview?: boolean;
  /** 兼容旧调用，现在不用了 */
  storageKey?: string;
}

const MarkdownEditor = ({
  label,
  value,
  onChange,
  rows = 6,
  disabled,
  description,
  defaultShowPreview = true,
}: Props) => {
  const [showPreview, setShowPreview] = useState(defaultShowPreview);
  const [expanded, setExpanded] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tableDialog, setTableDialog] = useState<{ row: number; col: number } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const fieldRef = useRef<ITextField | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const focusAndSelect = (start: number, end: number) => {
    window.requestAnimationFrame(() => {
      const field = fieldRef.current;
      if (!field) return;
      field.focus();
      field.setSelectionRange(start, end);
    });
  };

  const apply = (tool: Tool) => {
    if (disabled) return;
    const field = fieldRef.current;
    const start = field?.selectionStart ?? value.length;
    const end = field?.selectionEnd ?? start;

    if (tool.block) {
      const needsNewline = start > 0 && value[start - 1] !== '\n';
      const insertText = `${needsNewline ? '\n' : ''}${tool.block}`;
      const next = `${value.slice(0, start)}${insertText}${value.slice(end)}`;
      onChange(next);
      focusAndSelect(start + insertText.length, start + insertText.length);
      return;
    }

    const selected = value.slice(start, end) || tool.placeholder || '';
    const insertText = `${tool.before ?? ''}${selected}${tool.after ?? ''}`;
    onChange(`${value.slice(0, start)}${insertText}${value.slice(end)}`);
    const caretStart = start + (tool.before ?? '').length;
    focusAndSelect(caretStart, caretStart + selected.length);
  };

  const insertAtCursor = (snippet: string) => {
    const field = fieldRef.current;
    const start = field?.selectionStart ?? value.length;
    const end = field?.selectionEnd ?? start;
    const needsNewline = start > 0 && value[start - 1] !== '\n';
    const text = `${needsNewline ? '\n' : ''}${snippet}`;
    onChange(`${value.slice(0, start)}${text}${value.slice(end)}`);
    focusAndSelect(start + text.length, start + text.length);
  };

  /** 表格骨架：表头 + 对齐行 + 空行 */
  const buildTable = (rowCount: number, colCount: number) => {
    const line = (cell: (index: number) => string) =>
      `| ${Array.from({ length: colCount }, (_item, index) => cell(index)).join(' | ')} |`;
    return [
      line((index) => `表头${index + 1}`),
      line(() => '---'),
      ...Array.from({ length: Math.max(0, rowCount - 1) }, () => line(() => '内容')),
    ].join('\n');
  };

  const uploadFile = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const dataUrl = await fileToImageDataUrl(file);
      const result = await uploadImage(dataUrl);
      insertAtCursor(`![${file.name.replace(/[[\]()]/g, '')}](${result.url})`);
    } catch (err) {
      setError(getErrorMessage(err) || '图片上传失败：也可以先传图床，再点「插入图片网址」');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  /**
   * 有序列表回车自动接序号（2026-12-02 站长要求）
   *
   * 「1. 抄写课文」行尾按回车 → 下一行自动是「2. 」；3、4、5… 依次接下去。
   * 两条附带规则：
   *   · 当前这一行只有序号没有内容（比如「3. 」）时按回车 → 删掉序号，退出列表（和其它编辑器一致）；
   *   · 缩进会一起带过去，所以「1. / 2.」这种嵌套列表也不会乱。
   * 中文输入法选字时的回车不拦（`isComposing`），否则选词会把列表打断。
   */
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    if (event.nativeEvent.isComposing) return;
    const field = fieldRef.current;
    if (!field) return;

    const start = field.selectionStart ?? 0;
    const end = field.selectionEnd ?? start;
    if (start !== end) return; // 有选区就不插手

    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lineEndRaw = value.indexOf('\n', start);
    const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;
    if (start !== lineEnd) return; // 只在行尾回车时才接序号

    const matched = /^(\s*)(\d{1,4})([.)])(\s+)(.*)$/.exec(value.slice(lineStart, lineEnd));
    if (!matched) return;
    const [, indent, digits, separator, space, rest] = matched;

    event.preventDefault();
    if (!rest.trim()) {
      // 空条目 → 去掉序号，退出列表
      onChange(`${value.slice(0, lineStart)}${value.slice(lineEnd)}`);
      focusAndSelect(lineStart, lineStart);
      return;
    }

    const insertText = `\n${indent}${Number(digits) + 1}${separator}${space}`;
    onChange(`${value.slice(0, start)}${insertText}${value.slice(end)}`);
    focusAndSelect(start + insertText.length, start + insertText.length);
  };

  /** 直接粘贴截图也能传（2026-09-23 加） */
  const handlePaste = (event: ReactClipboardEvent<HTMLDivElement>) => {    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          void uploadFile(file);
          return;
        }
      }
    }
  };

  const charCount = value.length;
  const wordCount = value.replace(/\s/g, '').length;

  const toolbar: ReactNode = (
    <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 2 }}>
      {TOOL_GROUPS.map((group, groupIndex) => (
        <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 2 }} key={groupIndex}>
          {groupIndex > 0 && <Separator vertical styles={{ root: { height: 22, margin: '0 4px' } }} />}
          {group.map((tool) => (
            <IconButton
              key={tool.title}
              iconProps={{ iconName: tool.iconName }}
              title={tool.title}
              ariaLabel={tool.title}
              disabled={disabled}
              styles={{ root: { width: 30, height: 30 } }}
              onClick={() => apply(tool)}
            />
          ))}
        </Stack>
      ))}
      <Separator vertical styles={{ root: { height: 22, margin: '0 4px' } }} />
      <IconButton
        iconProps={{ iconName: 'Picture' }}
        title="插入图片（选文件上传；也可以直接 Ctrl+V 粘贴截图）"
        ariaLabel="插入图片"
        disabled={disabled || uploading}
        styles={{ root: { width: 30, height: 30 } }}
        onClick={() => fileInputRef.current?.click()}
      />
      <IconButton
        iconProps={{ iconName: 'Table' }}
        title="插入表格（可选行列数）"
        ariaLabel="插入表格"
        disabled={disabled}
        styles={{ root: { width: 30, height: 30 } }}
        onClick={() => setTableDialog({ row: 3, col: 3 })}
      />
      <Separator vertical styles={{ root: { height: 22, margin: '0 4px' } }} />
      <IconButton
        iconProps={{ iconName: showPreview ? 'Edit' : 'ReadingMode' }}
        title={showPreview ? '只看编辑' : '实时预览（公式也会渲染）'}
        ariaLabel="预览"
        styles={{ root: { width: 30, height: 30 } }}
        onClick={() => setShowPreview((prev) => !prev)}
      />
      <IconButton
        iconProps={{ iconName: 'Info' }}
        title="Markdown 语法速查"
        ariaLabel="语法帮助"
        styles={{ root: { width: 30, height: 30 } }}
        onClick={() => setHelpOpen(true)}
      />
      <IconButton
        iconProps={{ iconName: expanded ? 'BackToWindow' : 'FullScreen' }}
        title={expanded ? '退出放大编辑' : '放大编辑（写长公告用）'}
        ariaLabel="放大编辑"
        styles={{ root: { width: 30, height: 30 } }}
        onClick={() => setExpanded((prev) => !prev)}
      />
    </Stack>
  );

  return (
    <div className={expanded ? 'md-editor-expanded' : undefined}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void uploadFile(file);
        }}
      />
      {label && (
        <Text styles={{ root: { fontWeight: 600, display: 'block', marginBottom: 4 } }}>{label}</Text>
      )}
      {toolbar}
      {uploading && (
        <Text variant="small" styles={{ root: { color: '#0078d4', display: 'block', marginTop: 4 } }}>
          正在上传图片…
        </Text>
      )}
      {error && (
        <MessageBar
          messageBarType={MessageBarType.error}
          isMultiline={false}
          onDismiss={() => setError(null)}
          styles={{ root: { marginTop: 6 } }}
        >
          {error}
        </MessageBar>
      )}
      <div onPaste={handlePaste} style={{ marginTop: 6 }}>
        {/* 2026-09-24：原来是左右分栏，面板一窄两边都只剩 270px 左右，长文章根本看不清。
            改成上下：上面写、下面看，预览拿到整个宽度，高度可滚动。 */}
        <Stack tokens={{ childrenGap: 10 }} styles={{ root: { width: '100%' } }}>
          <Stack.Item styles={{ root: { minWidth: 0 } }}>
            <TextField
              componentRef={(ref) => {
                fieldRef.current = ref;
              }}
              multiline
              rows={rows}
              value={value}
              disabled={disabled}
              resizable
              placeholder="在这里写内容，工具栏点一下就能插入格式…"
              onChange={(_event, text) => onChange(text ?? '')}
              onKeyDown={handleKeyDown}
              styles={{ root: { width: '100%' } }}
            />
          </Stack.Item>
          {showPreview && (
            <Stack.Item styles={{ root: { minWidth: 0 } }}>
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                预览（实时，内容多可以滚动）
              </Text>
              <div
                style={{
                  border: '1px solid #edebe9',
                  borderRadius: 4,
                  padding: '8px 12px',
                  marginTop: 4,
                  minHeight: Math.max(160, rows * 20),
                  maxHeight: '50vh',
                  overflowY: 'auto',
                  background: '#ffffff',
                }}
              >
                {value.trim() ? (
                  <MarkdownContent content={value} />
                ) : (
                  <Text styles={{ root: { color: '#a19f9d' } }}>预览区（开始输入就会同步显示）</Text>
                )}
              </div>
            </Stack.Item>
          )}
        </Stack>
      </div>
      <Stack horizontal horizontalAlign="space-between" verticalAlign="center" styles={{ root: { marginTop: 4 } }}>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          {description ? `${description} · ` : ''}
          字数 {wordCount} · 字符 {charCount}
        </Text>
        {expanded && <DefaultButton text="退出放大编辑" onClick={() => setExpanded(false)} />}
      </Stack>

      {/* 表格行列选择（2026-09-24 新增） */}
      <Dialog
        hidden={!tableDialog}
        onDismiss={() => setTableDialog(null)}
        dialogContentProps={{ type: DialogType.normal, title: '插入表格', subText: '选好行列数，会生成一张带表头的空表格' }}
        modalProps={{ isBlocking: false }}
      >
        <Stack horizontal tokens={{ childrenGap: 16 }}>
          <SpinButton
            label="行数（含表头）"
            min={1}
            max={20}
            value={String(tableDialog?.row ?? 3)}
            onChange={(_e, text) =>
              setTableDialog((prev) => ({ row: Math.max(1, Math.min(20, Number(text) || 1)), col: prev?.col ?? 3 }))
            }
            styles={{ root: { width: 130 } }}
          />
          <SpinButton
            label="列数"
            min={1}
            max={10}
            value={String(tableDialog?.col ?? 3)}
            onChange={(_e, text) =>
              setTableDialog((prev) => ({ row: prev?.row ?? 3, col: Math.max(1, Math.min(10, Number(text) || 1)) }))
            }
            styles={{ root: { width: 130 } }}
          />
        </Stack>
        <DialogFooter>
          <PrimaryButton
            text="插入"
            onClick={() => {
              if (tableDialog) insertAtCursor(buildTable(tableDialog.row, tableDialog.col));
              setTableDialog(null);
            }}
          />
          <DefaultButton text="取消" onClick={() => setTableDialog(null)} />
        </DialogFooter>
      </Dialog>

      {/* 语法速查（2026-09-24 新增） */}
      <Dialog
        hidden={!helpOpen}
        onDismiss={() => setHelpOpen(false)}
        dialogContentProps={{ type: DialogType.normal, title: 'Markdown 语法速查' }}
        styles={{ main: { maxWidth: 640, minWidth: 320 } }}
        modalProps={{ isBlocking: false }}
      >
        <div style={{ maxHeight: '60vh', overflowY: 'auto' }}>
          <MarkdownContent content={HELP_DOC} />
        </div>
        <DialogFooter>
          <DefaultButton text="知道了" onClick={() => setHelpOpen(false)} />
        </DialogFooter>
      </Dialog>
    </div>
  );
};

/** 帮助面板的内容：直接用我们自己的渲染器展示，顺便当语法自测 */
const HELP_DOC = `
**标题**：\`# 一级\` \`## 二级\` \`### 三级\`

**强调**：\`**加粗**\` → **加粗**；\`*斜体*\` → *斜体*；\`~~删除线~~\` → ~~删除线~~；\`\\\`行内代码\\\`\`

**列表**：\`- 无序\`、\`1. 有序\`、\`- [ ] 待办\`；**缩进两格就是下一层**；**有序列表在行尾按回车会自动接下一个序号**（空条目再回车就退出列表）：

- 第一层
  - 第二层
    - 第三层

**引用**：\`> 引用文字\`（可以 \`> >\` 套两层）

**链接与图片**：\`[文字](https://网址)\`、\`![说明](https://图片网址)\`，也可以 <https://classhub.example.com> 这样直接写网址。

**表格**：第二行写 \`:---\` 左对齐、\`:---:\` 居中、\`---:\` 右对齐

| 科目 | 作业 | 备注 |
|:---|:---:|---:|
| 语文 | 抄写课文 | 2 页 |
| 数学 | 练习册 | 第 3 章 |

**公式**：行内 \`$a^2+b^2=c^2$\` → $a^2+b^2=c^2$；单独一行用 \`$$\` 包起来：

$$
\\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}
$$

> 公式由 KaTeX 渲染（首次使用时从 CDN 加载）；断网或 CDN 被拦时会原样显示成文字，其它内容不受影响。

**代码块**：三个反引号包起来，可以写语言名

\\\`\\\`\\\`js
\\\`\\\`\\\`

**换行**：行尾敲**两个空格**再回车 = 强制换行；**分隔线**：单独一行写 \`---\`

> 为了安全，正文里的 HTML 标签会被当成文字显示；引用式链接 \`[文字][1]\` 暂不支持。
`;

export default MarkdownEditor;
