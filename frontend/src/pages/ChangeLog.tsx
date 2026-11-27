import {
  Checkbox,
  DefaultButton,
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
import { useCallback, useEffect, useState } from 'react';
import * as changelogService from '../services/changelogService';
import { getErrorMessage } from '../services/api';
import { confirmDialog } from '../utils/confirmDialog';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import MarkdownContent from '../components/MarkdownContent';
import MarkdownEditor from '../components/MarkdownEditor';
import { useAuth } from '../hooks/useAuth';
import { formatDateTime } from '../utils/format';
import type { ChangeLogEntry } from '../types';

/**
 * 网站更新日志（2026-11-25 新增）
 * 给同学看的「网站更新了什么」；有「普通公告」权限的人可以在站内直接写。
 */
const ChangeLog = () => {
  const { isSuperAdmin, hasCap } = useAuth();
  const canManage = isSuperAdmin || hasCap('announcement:normal');

  const [items, setItems] = useState<ChangeLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [panelOpen, setPanelOpen] = useState(false);
  const [editing, setEditing] = useState<ChangeLogEntry | null>(null);
  const [version, setVersion] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [published, setPublished] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setItems(await changelogService.fetchChangeLogs(canManage));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    const today = new Date();
    setVersion(
      `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`,
    );
    setTitle('');
    setContent('');
    setPublished(true);
    setPanelOpen(true);
  };

  const openEdit = (item: ChangeLogEntry) => {
    setEditing(item);
    setVersion(item.version);
    setTitle(item.title);
    setContent(item.content);
    setPublished(item.published);
    setPanelOpen(true);
  };

  const handleSubmit = async () => {
    if (!version.trim() || !title.trim() || !content.trim()) {
      setError('版本号、标题、内容都不能为空');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (editing) {
        await changelogService.updateChangeLog(editing.id, {
          version: version.trim(),
          title: title.trim(),
          content,
          published,
        });
      } else {
        await changelogService.createChangeLog({
          version: version.trim(),
          title: title.trim(),
          content,
          published,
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

  const handleDelete = async (item: ChangeLogEntry) => {
    if (
      !(await confirmDialog({
        title: '删除更新日志',
        message: `确认删除「${item.version} · ${item.title}」吗？删除后无法恢复。`,
        confirmText: '删除',
        danger: true,
      }))
    )
      return;
    try {
      await changelogService.deleteChangeLog(item.id);
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  if (loading) return <LoadingSpinner label="正在加载更新日志…" />;

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}

      <PageHeader title="更新日志" subtitle="网站每一次改动都记在这里；点标题可以看详情">
        {canManage && (
          <PrimaryButton text="写一条" iconProps={{ iconName: 'Add' }} onClick={openCreate} />
        )}
      </PageHeader>

      <Separator />

      {items.length === 0 && <Text styles={{ root: { color: '#605e5c' } }}>还没有更新日志</Text>}

      {items.map((item) => (
        <div
          key={item.id}
          style={{
            background: '#ffffff',
            borderLeft: '5px solid #0078d4',
            borderRadius: 6,
            padding: '14px 18px',
            boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
          }}
        >
          <Stack horizontal horizontalAlign="space-between" verticalAlign="start" wrap tokens={{ childrenGap: 8 }}>
            <Stack tokens={{ childrenGap: 4 }} styles={{ root: { flex: 1, minWidth: 220 } }}>
              <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 8 }}>
                <span
                  style={{
                    fontSize: 12,
                    padding: '2px 8px',
                    borderRadius: 10,
                    background: '#0078d4',
                    color: '#fff',
                  }}
                >
                  {item.version}
                </span>
                <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
                  {item.title}
                </Text>
                {canManage && !item.published && (
                  <span
                    style={{
                      fontSize: 11,
                      padding: '2px 8px',
                      borderRadius: 10,
                      background: '#f3f2f1',
                      color: '#605e5c',
                    }}
                  >
                    草稿
                  </span>
                )}
              </Stack>
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                {formatDateTime(item.createdAt)}
                {item.updatedAt !== item.createdAt ? ` · 最后修改 ${formatDateTime(item.updatedAt)}` : ''}
              </Text>
            </Stack>

            {canManage && (
              <Stack horizontal tokens={{ childrenGap: 8 }}>
                <DefaultButton
                  text="编辑"
                  iconProps={{ iconName: 'Edit' }}
                  styles={{ root: { height: 28, minWidth: 0 } }}
                  onClick={() => openEdit(item)}
                />
                <DefaultButton
                  text="删除"
                  iconProps={{ iconName: 'Delete' }}
                  styles={{ root: { height: 28, minWidth: 0, color: '#a80000' } }}
                  onClick={() => void handleDelete(item)}
                />
              </Stack>
            )}
          </Stack>

          <div style={{ marginTop: 8 }}>
            <MarkdownContent content={item.content} />
          </div>
        </div>
      ))}

      <Panel
        isOpen={panelOpen}
        onDismiss={() => setPanelOpen(false)}
        type={PanelType.large}
        headerText={editing ? '编辑更新日志' : '写一条更新日志'}
        closeButtonAriaLabel="关闭"
      >
        <Stack tokens={{ childrenGap: 16 }}>
          <TextField
            label="版本号 / 日期"
            required
            value={version}
            onChange={(_e, v) => setVersion(v ?? '')}
            placeholder="2026-11-25"
          />
          <TextField
            label="标题"
            required
            value={title}
            onChange={(_e, v) => setTitle(v ?? '')}
            placeholder="例：公告支持批量删除"
          />
          <Checkbox
            label="发布（取消勾选先存成草稿，只有管理员看得到）"
            checked={published}
            onChange={(_e, v) => setPublished(!!v)}
          />
          <MarkdownEditor label="内容" value={content} onChange={setContent} />
          <Stack horizontal tokens={{ childrenGap: 10 }}>
            <PrimaryButton text={busy ? '保存中…' : '保存'} disabled={busy} onClick={() => void handleSubmit()} />
            <DefaultButton text="取消" onClick={() => setPanelOpen(false)} />
          </Stack>
        </Stack>
      </Panel>
    </Stack>
  );
};

export default ChangeLog;
