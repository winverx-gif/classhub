import {
  DefaultButton,
  Dropdown,
  IconButton,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Separator,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useCallback, useEffect, useState } from 'react';
import * as scoreReasonService from '../services/scoreReasonService';
import { getErrorMessage } from '../services/api';
import LoadingSpinner from './LoadingSpinner';
import { SCORE_REASON_KIND_OPTIONS } from '../services/scoreReasonService';
import type { ScoreReason, ScoreReasonKind } from '../services/scoreReasonService';

/**
 * 加减分「常用事由」管理（在「积分管理」页底部）
 * 可以随意增、删、改、排序；改完立刻生效——加减分表单里那一排快捷按钮就是这份清单。
 * 需要「积分管理」权限（积分员 / 班主任）才能进来，其他人只看得到、用得到。
 */
const ScoreReasonManager = () => {
  const [reasons, setReasons] = useState<ScoreReason[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [newText, setNewText] = useState('');
  const [newKind, setNewKind] = useState<ScoreReasonKind | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [editingKind, setEditingKind] = useState<ScoreReasonKind>('positive');

  const load = useCallback(async () => {
    try {
      setError(null);
      setReasons(await scoreReasonService.fetchScoreReasons());
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<unknown>, successText: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setMessage(successText);
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const add = () => {
    const text = newText.trim();
    if (!text) {
      setError('先写一条事由再点添加');
      return;
    }
    if (!newKind) {
      setError('先选一下这条事由属于「积极」还是「消极」');
      return;
    }
    void run(async () => {
      await scoreReasonService.createScoreReason(text, newKind);
      setNewText('');
      setNewKind(null);
    }, `已添加事由：${text}`);
  };

  const saveEdit = () => {
    if (editingId === null) return;
    const text = editingText.trim();
    if (!text) {
      setError('事由不能为空');
      return;
    }
    void run(async () => {
      await scoreReasonService.updateScoreReason(editingId, text, editingKind);
      setEditingId(null);
      setEditingText('');
    }, `已改成：${text}`);
  };

  return (
    <Stack
      tokens={{ childrenGap: 10, padding: 16 }}
      styles={{ root: { background: '#fff', borderRadius: 4 } }}
    >
      <Stack tokens={{ childrenGap: 2 }}>
        <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
          常用事由管理
        </Text>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          这里就是「加减分」表单下面那一排快捷按钮的内容：可以随时增、删、改、上下调整顺序，改完立刻生效。
          查看对所有人生效（同学自己也能看到这份清单），增删改需要「积分管理」权限。
          「类型」：「积极」只能用于加分、「消极」只能用于扣分（升级前的老事由先都算「积极」，把扣分的那些改成「消极」就行）。
        </Text>
      </Stack>

      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}
      {message && !error && (
        <MessageBar messageBarType={MessageBarType.success} onDismiss={() => setMessage(null)}>
          {message}
        </MessageBar>
      )}

      <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 8 }}>
        <TextField
          label="新增一条常见事由"
          placeholder="例如：课堂积极发言"
          value={newText}
          onChange={(_e, value) => setNewText(value ?? '')}
          onKeyDown={(event) => {
            if (event.key === 'Enter') add();
          }}
          styles={{ root: { width: 260 } }}
        />
        <Dropdown
          label="类型"
          placeholder="选积极 / 消极"
          options={SCORE_REASON_KIND_OPTIONS}
          selectedKey={newKind ?? undefined}
          styles={{ root: { width: 180 } }}
          onChange={(_e, option) => setNewKind(option?.key ? (option.key as ScoreReasonKind) : null)}
        />
        <PrimaryButton
          text="添加"
          iconProps={{ iconName: 'Add' }}
          disabled={busy || !newKind}
          styles={{ root: { marginBottom: 1 } }}
          onClick={add}
        />
        <Text variant="small" styles={{ root: { color: '#a19f9d', paddingBottom: 10 } }}>
          共 {reasons.length} 条
        </Text>
      </Stack>

      <Separator />

      {loading ? (
        <LoadingSpinner height={80} label="正在加载常用事由…" />
      ) : reasons.length === 0 ? (
        <Text styles={{ root: { color: '#605e5c' } }}>
          还没有常用事由，上面加一条吧（加减分时也能直接手写原因）。
        </Text>
      ) : (
        reasons.map((reason, index) => (
          <Stack
            key={reason.id}
            horizontal
            wrap
            verticalAlign="center"
            tokens={{ childrenGap: 8 }}
            styles={{ root: { borderBottom: '1px solid #f3f2f1', paddingBottom: 6 } }}
          >
            <Text styles={{ root: { width: 26, textAlign: 'right', color: '#a19f9d', flexShrink: 0 } }}>
              {index + 1}.
            </Text>
            {editingId === reason.id ? (
              <>
                <TextField
                  value={editingText}
                  autoFocus
                  onChange={(_e, value) => setEditingText(value ?? '')}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') saveEdit();
                    if (event.key === 'Escape') setEditingId(null);
                  }}
                  styles={{ root: { flex: '1 1 200px', minWidth: 140 } }}
                />
                <Dropdown
                  options={SCORE_REASON_KIND_OPTIONS}
                  selectedKey={editingKind}
                  styles={{ root: { width: 180, flexShrink: 0 } }}
                  onChange={(_e, option) => setEditingKind((option?.key as ScoreReasonKind) ?? 'positive')}
                />
                <Stack horizontal tokens={{ childrenGap: 6 }} styles={{ root: { flexShrink: 0 } }}>
                  <PrimaryButton
                    text="保存"
                    disabled={busy}
                    styles={{ root: { height: 26, minWidth: 0, padding: '0 10px' } }}
                    onClick={saveEdit}
                  />
                  <DefaultButton
                    text="取消"
                    styles={{ root: { height: 26, minWidth: 0, padding: '0 10px' } }}
                    onClick={() => {
                      setEditingId(null);
                      setEditingText('');
                    }}
                  />
                </Stack>
              </>
            ) : (
              <>
                {/* 2026-09-23 修：以前文字用 flex:1（basis 0），窄屏幕上会被压成「一个字一行」；
                    现在给最小宽度 + keep-all，按钮单独一小组不参与挤压，换行就自然了 */}
                <Text styles={{ root: { flex: '1 1 180px', minWidth: 120, wordBreak: 'keep-all' } }}>
                  {reason.text}
                </Text>
                {/* 2026-10-16：直接在这里改类型（升级前的老事由都是「积极」，点一下归类） */}
                <Dropdown
                  options={SCORE_REASON_KIND_OPTIONS}
                  selectedKey={reason.kind ?? 'positive'}
                  disabled={busy}
                  styles={{ root: { width: 180, flexShrink: 0 } }}
                  onChange={(_e, option) => {
                    const nextKind = (option?.key as ScoreReasonKind) ?? 'positive';
                    void run(
                      async () => {
                        await scoreReasonService.updateScoreReason(reason.id, reason.text, nextKind);
                      },
                      `「${reason.text}」已设为：${scoreReasonService.scoreReasonKindLabel(nextKind)}`,
                    );
                  }}
                />
                <Stack horizontal tokens={{ childrenGap: 6 }} styles={{ root: { flexShrink: 0 } }}>
                  <IconButton
                    iconProps={{ iconName: 'Up' }}
                    title="上移"
                    disabled={busy || index === 0}
                    styles={{ root: { height: 26, width: 26 } }}
                    onClick={() =>
                      void run(async () => {
                        await scoreReasonService.moveScoreReason(reason.id, 'up');
                      }, '顺序已更新')
                    }
                  />
                  <IconButton
                    iconProps={{ iconName: 'Down' }}
                    title="下移"
                    disabled={busy || index === reasons.length - 1}
                    styles={{ root: { height: 26, width: 26 } }}
                    onClick={() =>
                      void run(async () => {
                        await scoreReasonService.moveScoreReason(reason.id, 'down');
                      }, '顺序已更新')
                    }
                  />
                  <DefaultButton
                    text="改名"
                    styles={{ root: { height: 26, minWidth: 0, padding: '0 10px' } }}
                    onClick={() => {
                      setEditingId(reason.id);
                      setEditingText(reason.text);
                      setEditingKind(reason.kind ?? 'positive');
                    }}
                  />
                  <DefaultButton
                    text="删除"
                    styles={{ root: { height: 26, minWidth: 0, padding: '0 10px', color: '#a80000', borderColor: '#a80000' } }}
                    disabled={busy}
                    onClick={() =>
                      void run(
                        async () => {
                          await scoreReasonService.deleteScoreReason(reason.id);
                        },
                        `已删除事由：${reason.text}`,
                      )
                    }
                  />
                </Stack>
              </>
            )}
          </Stack>
        ))
      )}
    </Stack>
  );
};

export default ScoreReasonManager;
