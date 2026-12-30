import {
  Checkbox,
  DefaultButton,
  Dropdown,
  IDropdownOption,
  MessageBar,
  MessageBarType,
  Panel,
  PanelType,
  PrimaryButton,
  Separator,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as announcementService from '../services/announcementService';
import { alertDialog, confirmDialog } from '../utils/confirmDialog';
import { getErrorMessage } from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import MarkdownContent from '../components/MarkdownContent';
import { markdownToPlainText } from '../utils/markdown';
import MarkdownEditor from '../components/MarkdownEditor';
import { useAuth } from '../hooks/useAuth';
import { useRealtimeVersion } from '../hooks/useNotification';
import { ANNOUNCEMENT_TYPE_CAPABILITY, ANNOUNCEMENT_TYPE_LABEL, ANNOUNCEMENT_TYPES } from '../utils/constants';
import { formatDateTime } from '../utils/format';
import type { Announcement, AnnouncementType } from '../types';

const typeStyle: Record<AnnouncementType, { color: string; background: string; card: string; shadow: string }> = {
  important: {
    color: '#a80000',
    background: '#a80000',
    card: 'linear-gradient(135deg, #fff7f7 0%, #ffffff 60%)',
    shadow: '0 3px 12px rgba(168,0,0,0.14)',
  },
  duty: {
    color: '#005a9e',
    background: '#0078d4',
    card: 'linear-gradient(135deg, #f5faff 0%, #ffffff 60%)',
    shadow: '0 3px 12px rgba(0,120,212,0.14)',
  },
  homework: {
    color: '#0b6a0b',
    background: '#107c10',
    card: 'linear-gradient(135deg, #f1faf1 0%, #ffffff 60%)',
    shadow: '0 3px 12px rgba(16,124,16,0.14)',
  },
  normal: {
    color: '#605e5c',
    background: '#a19f9d',
    card: '#ffffff',
    shadow: '0 1px 4px rgba(0,0,0,0.06)',
  },
};

const Announcements = () => {
  // 公告权限分成了普通 / 重要 / 值日（+ 作业布置）四项，可以单独勾选：
  // 能不能发、能不能改，都按这条公告自己的类型来判断
  const { canAnnounce, hasCap, canHomework } = useAuth();
  const navigate = useNavigate();
  const canManage = (type: AnnouncementType): boolean => hasCap(ANNOUNCEMENT_TYPE_CAPABILITY[type]);
  /** 2026-11-25：批量删除入口的权限 —— 四类公告权限里任意一个（含作业布置） */
  const canBulkManage = canAnnounce || canHomework;
  /**
   * 公告卡片上那个「去值日安排 / 去布置作业」按钮的判据（2026-10-16 修）。
   *
   * 它管的是「能不能点进去改内容」，所以要按**对应页面**的权限判，而不是
   * 「能不能发这一类公告」（ANNOUNCEMENT_TYPE_CAPABILITY）：
   *   · 值日 → `duty:manage`（能排值日就能进去改）
   *   · 作业 → `homework:manage` 或**任意单科码**（语文课代表只有 `homework:manage:CHINESE`）
   *
   * 以前一律用 ANNOUNCEMENT_TYPE_CAPABILITY，于是：
   *   · 作业那项写的是「全部科目」码 `homework:manage` → **单科课代表看不到按钮**；
   *   · 值日那项写的是 `announcement:duty` → **被单独授予「值日安排」权限、没发「值日公告」的人看不到按钮**。
   * 「发布公告」弹窗里的类型下拉仍用 `canManage`（那里判的确实是「能不能发这一类公告」）。
   */
  const canOpenEditor = (type: AnnouncementType): boolean => {
    if (type === 'homework') return canHomework;
    if (type === 'duty') return hasCap('duty:manage');
    return canManage(type);
  };
  const version = useRealtimeVersion();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Announcement[]>([]);
  const [filter, setFilter] = useState<AnnouncementType | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [type, setType] = useState<AnnouncementType>('normal');
  const [pinned, setPinned] = useState(false);
  const [busy, setBusy] = useState(false);
  // 2026-11-25：批量删除
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setItems(await announcementService.fetchAnnouncements(filter ? { type: filter } : {}));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load, version]);

  /* ===== 2026-11-25：批量删除 ===== */
  const toggleSelect = (id: number) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const exitSelect = () => {
    setSelectMode(false);
    setSelected([]);
  };

  const handleBulkDelete = async () => {
    if (selected.length === 0) return;
    // 删除不可恢复，要求手打 DELETE 才放行（2026-11-25 站长要求）
    const typed = window.prompt(
      `即将删除 ${selected.length} 条公告，删除后无法恢复。\n\n请输入 DELETE 确认：`,
      '',
    );
    if (typed === null) return;
    if (typed.trim() !== 'DELETE') {
      setError('没有输入 DELETE，已取消删除');
      return;
    }
    setBulkBusy(true);
    try {
      const result = await announcementService.deleteAnnouncements(selected);
      exitSelect();
      await load();
      await alertDialog(`已删除 ${result.count} 条公告`, '批量删除完成');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBulkBusy(false);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setType('normal');
    setPinned(false);
    setContent('');
    setPanelOpen(true);
  };

  const openEdit = (item: Announcement) => {
    // 2026-09-23 修：作业公告点「编辑」不再弹这个 Markdown 面板，
    // 直接跳到「作业布置」页 —— 作业要按科目重排、汇总成同一条公告，
    // 在这个面板里手改会被下一次发布覆盖掉，容易两边不一致。
    if (item.type === 'homework') {
      // 2026-09-28（站长第 8 条）：带上这条公告那一天的日期 —— 以前固定跳「今天」，
      // 第二天再点「去布置作业」就看不到公告里已经布置好的作业，得重新写一遍。
      const day = new Date(item.createdAt);
      const dateParam = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      navigate(`/homework?date=${dateParam}`);
      return;
    }
    // 2026-09-24：值日公告同理，只能在「值日安排」里改（内容是按排班生成的）
    if (item.type === 'duty') {
      navigate('/duty');
      return;
    }
    setEditing(item);
    setTitle(item.title);
    setContent(item.content);
    setType(item.type);
    setPinned(Boolean(item.pinned));
    setPanelOpen(true);
  };

  const handleTypeChange = (next: AnnouncementType) => {
    // 2026-09-24：选「值日公告」也不在这里发，直接跳到值日安排页
    //（值日公告的内容是按排班生成的，在这里改会被下一次发布覆盖）
    if (next === 'duty') {
      setPanelOpen(false);
      navigate('/duty');
      return;
    }

    // 2026-09-23：选「作业布置」不在这里发，直接跳到作业布置页
    //（那里会按科目排版、和别的课代表汇总成同一条公告）
    if (next === 'homework') {
      setPanelOpen(false);
      navigate('/homework');
      return;
    }

    setType(next);
    // （值日和作业类型的公告都改成跳去专门的页面发布了，这里不再拼固定文案）
  };

  const handleSubmit = async () => {
    if (!title.trim() || !content.trim()) {
      setError('标题和内容都不能为空');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (editing) {
        await announcementService.updateAnnouncement(editing.id, {
          title: title.trim(),
          content,
          type,
          pinned,
        });
      } else {
        await announcementService.createAnnouncement({
          title: title.trim(),
          content,
          type,
          pinned,
        });
      }
      setPanelOpen(false);
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const typeOptions: IDropdownOption[] = useMemo(
    () => [{ key: '', text: '全部类型' }, ...ANNOUNCEMENT_TYPES.map((t) => ({ key: t.key, text: t.text }))],
    [],
  );

  if (loading) return <LoadingSpinner label="正在加载公告…" />;

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}

      <PageHeader
        title="公告栏"
        subtitle="普通公告不会打扰到大家；重要公告和值日公告会弹出醒目提示并通知全班"
      >
        <Dropdown
          styles={{ root: { width: 170 } }}
          options={typeOptions}
          selectedKey={filter ?? ''}
          onChange={(_e, option) => setFilter(option?.key ? (option.key as AnnouncementType) : null)}
        />
        {canBulkManage && items.some((i) => canManage(i.type)) && (
          <DefaultButton
            text={selectMode ? '退出批量' : '批量管理'}
            iconProps={{ iconName: 'BulletedList' }}
            onClick={() => (selectMode ? exitSelect() : setSelectMode(true))}
          />
        )}
        {canAnnounce && <PrimaryButton text="发布公告" iconProps={{ iconName: 'Megaphone' }} onClick={openCreate} />}
      </PageHeader>

      <Separator />

      {selectMode && (
        <Stack
          horizontal
          verticalAlign="center"
          wrap
          tokens={{ childrenGap: 12 }}
          styles={{ root: { background: '#f3f6fb', borderRadius: 8, padding: '10px 14px' } }}
        >
          <Text>
            已选 <b>{selected.length}</b> 条
          </Text>
          <DefaultButton
            text="全选本页"
            onClick={() => setSelected(items.filter((i) => canManage(i.type)).map((i) => i.id))}
          />
          <DefaultButton text="取消选择" onClick={() => setSelected([])} />
          <DefaultButton
            text={bulkBusy ? '删除中…' : '删除选中'}
            styles={{ root: { color: '#a80000' } }}
            disabled={selected.length === 0 || bulkBusy}
            onClick={() => void handleBulkDelete()}
          />
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            删除需要输入 DELETE 确认，且无法恢复
          </Text>
        </Stack>
      )}

      {items.length === 0 && <Text styles={{ root: { color: '#605e5c' } }}>暂无公告</Text>}

      {items.map((item) => {
        const style = typeStyle[item.type];
        return (
          <div
            key={item.id}
            role="button"
            tabIndex={0}
            title={selectMode ? '点击选择 / 取消选择' : '点开查看详情'}
            // 2026-09-24：整张卡片可点，进公告详情页
            // 2026-11-25：批量模式下整张卡片改成「勾选 / 取消」
            onClick={() => {
              if (selectMode) {
                // 没有这一类公告权限的，不给勾（后端也会拒）
                if (canManage(item.type)) toggleSelect(item.id);
                return;
              }
              navigate(`/announcements/${item.id}`);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              if (selectMode) {
                if (canManage(item.type)) toggleSelect(item.id);
                return;
              }
              navigate(`/announcements/${item.id}`);
            }}
            style={{
              background: style.card,
              borderLeft: `5px solid ${style.background}`,
              borderRadius: 6,
              padding: '16px 18px',
              boxShadow: style.shadow,
              cursor: 'pointer',
              outline: selectMode && selected.includes(item.id) ? '3px solid #0078d4' : 'none',
              outlineOffset: selectMode && selected.includes(item.id) ? 2 : 0,
            }}
          >
            <Stack horizontal horizontalAlign="space-between" verticalAlign="start" wrap tokens={{ childrenGap: 8 }}>
              {selectMode && canManage(item.type) && (
                <Checkbox
                  checked={selected.includes(item.id)}
                  styles={{ root: { marginTop: 4, marginRight: 4 } }}
                  onChange={() => toggleSelect(item.id)}
                />
              )}
              <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 8 }} styles={{ root: { flex: 1, minWidth: 200 } }}>
                <Text
                  variant="large"
                  styles={{
                    root: {
                      fontWeight: item.type === 'important' ? 700 : 600,
                      color: item.type === 'normal' ? '#323130' : style.color,
                    },
                  }}
                >
                  {item.title}
                </Text>
                <span
                  style={{
                    fontSize: 11,
                    padding: '2px 8px',
                    borderRadius: 10,
                    background: style.background,
                    color: '#fff',
                    flexShrink: 0,
                  }}
                >
                  {ANNOUNCEMENT_TYPE_LABEL[item.type]}
                </span>
                {item.pinned && (
                  <span
                    style={{
                      fontSize: 11,
                      padding: '2px 8px',
                      borderRadius: 10,
                      background: '#b8860b',
                      color: '#fff',
                      flexShrink: 0,
                    }}
                  >
                    置顶
                  </span>
                )}
              </Stack>

              {!selectMode && (canOpenEditor(item.type) || canManage(item.type)) && (
                <Stack horizontal tokens={{ childrenGap: 8 }}>
                  {canManage(item.type) && (
                    <DefaultButton
                      text={item.pinned ? '取消置顶' : '置顶'}
                      title={item.pinned ? '取消置顶' : '固定到公告列表最上面'}
                      styles={{ root: { height: 28, minWidth: 0 } }}
                      onClick={async (event) => {
                        event?.stopPropagation();
                        try {
                          await announcementService.updateAnnouncement(item.id, { pinned: !item.pinned });
                          await load();
                        } catch (err) {
                          setError(getErrorMessage(err));
                        }
                      }}
                    />
                  )}
                  {canOpenEditor(item.type) && (
                    <>
                  <DefaultButton
                    text={
                      item.type === 'homework' ? '去布置作业' : item.type === 'duty' ? '去值日安排' : '编辑'
                    }
                    iconProps={{ iconName: 'Edit' }}
                    styles={{ root: { height: 28, minWidth: 0 } }}
                    title={
                      item.type === 'homework'
                        ? '作业公告请到「作业布置」页修改（那里会按科目重新汇总）'
                        : item.type === 'duty'
                          ? '值日公告请到「值日安排」页修改（内容是按排班自动生成的）'
                          : undefined
                    }
                    onClick={(event) => {
                      event?.stopPropagation();
                      openEdit(item);
                    }}
                  />
                  <DefaultButton
                    text="删除"
                    iconProps={{ iconName: 'Delete' }}
                    styles={{ root: { height: 28, minWidth: 0, color: '#a80000' } }}
                    onClick={async (event) => {
                      event?.stopPropagation();
                      if (!(await confirmDialog({ title: '删除公告', message: `确认删除公告「${item.title}」吗？删除后无法恢复。`, confirmText: '删除', danger: true }))) return;
                      try {
                        await announcementService.deleteAnnouncement(item.id);
                        await load();
                      } catch (err) {
                        setError(getErrorMessage(err));
                      }
                    }}
                  />
                    </>
                  )}
                </Stack>
              )}
            </Stack>

            {/* 2026-09-24：列表里默认**收缩**，只留标题 + 两行摘要，点整张卡片看详情 */}
            <div style={{ marginTop: 8 }}>
              <Text
                styles={{
                  root: {
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                    color: '#605e5c',
                    fontSize: 13,
                    lineHeight: '20px',
                  },
                }}
              >
                {markdownToPlainText(item.content).slice(0, 140)}
              </Text>
            </div>

            <Stack
              horizontal
              verticalAlign="center"
              horizontalAlign="space-between"
              tokens={{ childrenGap: 8 }}
              styles={{ root: { marginTop: 8 } }}
            >
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                {item.author?.name ?? '系统'} · {formatDateTime(item.createdAt)}
              </Text>
              <Text variant="small" styles={{ root: { color: '#0078d4' } }}>
                点开查看详情 →
              </Text>
            </Stack>
          </div>
        );
      })}

      <Panel
        isOpen={panelOpen}
        onDismiss={() => setPanelOpen(false)}
        type={PanelType.large}
        headerText={editing ? '编辑公告' : '发布公告'}
        closeButtonAriaLabel="关闭"
      >
        <Stack tokens={{ childrenGap: 16 }}>
          <TextField label="标题" required value={title} onChange={(_e, v) => setTitle(v ?? '')} />

          <Dropdown
            label="公告类型（决定是否会弹窗通知全班）"
            options={ANNOUNCEMENT_TYPES.filter((t) => canManage(t.key)).map((t) => ({ key: t.key, text: t.text }))}
            selectedKey={type}
            onChange={(_e, option) => handleTypeChange((option?.key as AnnouncementType) ?? 'normal')}
          />

          <Checkbox
            label="置顶（固定在公告列表最上面）"
            checked={pinned}
            onChange={(_e, checked) => setPinned(Boolean(checked))}
          />

          {type === 'normal' && (
            <MessageBar messageBarType={MessageBarType.info}>
              普通公告不会进行重点提示，不会打扰到大家。
            </MessageBar>
          )}
          {type === 'duty' && (
            <MessageBar messageBarType={MessageBarType.info} isMultiline>
              值日公告是按排班自动生成的，请到「值日安排」页发布 / 修改；
              在类型里选「值日公告」会直接跳过去。
            </MessageBar>
          )}
          {type === 'homework' && (
            <MessageBar messageBarType={MessageBarType.info} isMultiline>
              这是一条已有的作业公告（发布时会自动生成，也可以手动改）。
              要重新布置作业，请到左边的<strong>「作业布置」页</strong>——那里会按科目自动排版，
              并把各科课代表的内容汇总成这同一条公告。已帮你设置了：在类型里选「作业布置」会直接跳过去。
            </MessageBar>
          )}
          {type === 'important' && (
            <MessageBar messageBarType={MessageBarType.warning}>
              重要公告会：① 推送通知给全班；② 在每个人屏幕上弹出红色闪烁提醒。
            </MessageBar>
          )}

          <MarkdownEditor
            label="公告内容"
            value={content}
            onChange={setContent}
            rows={14}
            description="工具条点一下就能加标题 / 加粗 / 列表 / 表格，也能直接插图片（选文件或 Ctrl+V 粘贴截图），右边同步显示效果"
          />

          <Stack horizontal tokens={{ childrenGap: 8 }}>
            <PrimaryButton text={busy ? '保存中…' : '保存并发布'} disabled={busy} onClick={() => void handleSubmit()} />
            <DefaultButton text="取消" onClick={() => setPanelOpen(false)} />
          </Stack>
        </Stack>
      </Panel>
    </Stack>
  );
};

export default Announcements;
