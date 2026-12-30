import {
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  IconButton,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useState } from 'react';
import * as scoreReasonService from '../services/scoreReasonService';
import type { ScoreReason, ScoreReasonKind } from '../services/scoreReasonService';
import { confirmDialog } from '../utils/confirmDialog';
import { getErrorMessage } from '../services/api';
import { SCORE_ASPECTS, scoreAspectLabel } from '../utils/constants';
import type { ScoreAspect } from '../types';
import ScoreReasonManager from './ScoreReasonManager';

interface Props {
  /** 常用事由清单（父组件拉好的） */
  reasons: ScoreReason[];
  /** 点一下：把这条事由（和它的方面、默认分值）带进表单 */
  onPick: (text: string, aspect: ScoreAspect, value?: number | null) => void;
  /** 增 / 删 / 改之后，让父组件重新拉一次清单 */
  onChanged: () => Promise<void> | void;
  /** 输入框里现在的文字：非空且不在清单里时，会出现「＋ 存为常用事由」 */
  currentText?: string;
  /** 表单当前选中的方面：把手写事由存成常用事由时，就归到这个方面 */
  currentAspect?: ScoreAspect | null;
  /** 有「积分管理」权限才能改名 / 删除 / 新增（没有就只能点选着用） */
  canManage?: boolean;
  label?: string;
}

/**
 * 加减分「常用事由」的一排快捷按钮（2026-09-21 新增，放在「新增积分」和「批量加减分」两个弹窗里）
 *
 * 现在在这里就能增、删、改、查：
 *   · 点左边的按钮 = 直接用它（很重要：以前 split 按钮上容易点到小箭头）；
 *   · 右边的小箭头 = 改名 / 删除（只有「积分管理」权限才有）；
 *   · 输入框里手写一个原因，点「＋ 存为常用事由」就存进清单；
 *   · 「管理」按钮 = 完整的清单维护（新增 / 改名 / 删除 / 上下调顺序）。
 */
const QuickReasonButtons = ({
  reasons,
  onPick,
  onChanged,
  currentText = '',
  currentAspect = null,
  canManage = false,
  label = '常用事由',
}: Props) => {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<ScoreReason | null>(null);
  const [renameText, setRenameText] = useState('');
  const [manageOpen, setManageOpen] = useState(false);

  const text = currentText.trim();
  const canAddCurrent = canManage && Boolean(text) && !reasons.some((reason) => reason.text === text);

  const addCurrent = async (kind: ScoreReasonKind) => {
    if (!currentAspect) {
      setError('先在上面选好这条积分属于哪个方面，再存成常用事由');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await scoreReasonService.createScoreReason(text, kind, currentAspect);
      await onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const saveRename = async () => {
    if (!renaming) return;
    const next = renameText.trim();
    if (!next) {
      setError('事由不能为空');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await scoreReasonService.updateScoreReason(renaming.id, next);
      setRenaming(null);
      await onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  /**
   * 直接改一条已有事由的类型（积极 ↔ 消极），2026-10-16 补。
   * 以前只能在右边的「管理」里改，站长找不到；现在点这条的小箭头就能改。
   */
  const changeKind = async (reason: ScoreReason, kind: ScoreReasonKind) => {
    setBusy(true);
    setError(null);
    try {
      await scoreReasonService.updateScoreReason(reason.id, reason.text, kind);
      await onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  /**
   * 把一条事由移到另一个方面（2026-12-16）。
   * 后端会把它**本周已记的积分记录**也一起挪过去，所以周汇总表的数会即时跟着变。
   */
  const changeAspect = async (reason: ScoreReason, aspect: ScoreAspect) => {
    if (reason.aspect === aspect) return;
    setBusy(true);
    setError(null);
    try {
      await scoreReasonService.updateScoreReason(reason.id, reason.text, undefined, aspect);
      await onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (reason: ScoreReason) => {
    const ok = await confirmDialog({
      title: '删除常用事由',
      message: `确认删除「${reason.text}」吗？删掉之后这一排按钮里就没有它了（已经记过的分不受影响）。`,
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    setError(null);
    try {
      await scoreReasonService.deleteScoreReason(reason.id);
      await onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  return (
    <Stack tokens={{ childrenGap: 6 }}>
      <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 8 }}>
        <Text variant="small" styles={{ root: { fontWeight: 600, color: '#605e5c' } }}>
          {label}
        </Text>
        <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>
          {canManage ? '点一下直接用；小箭头可改名 / 删除 / 改方面 / 改积极消极' : '点一下直接用'}
        </Text>
        {canManage && (
          <DefaultButton
            text="管理"
            iconProps={{ iconName: 'Settings' }}
            styles={{ root: { height: 26 } }}
            onClick={() => setManageOpen(true)}
          />
        )}
      </Stack>

      {/* 手写的原因存进清单（2026-10-16）；2026-12-16 起保存时带上当前选中的方面 */}
      {canAddCurrent && (
        <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 8 }}>
          <DefaultButton
            text="＋ 存为积极事由"
            disabled={busy}
            styles={{ root: { height: 26, color: '#107c10', borderColor: '#107c10' } }}
            title="把上面输入框里的原因存进「积极事由」（只能用于加分）"
            onClick={() => void addCurrent('positive')}
          />
          <DefaultButton
            text="＋ 存为消极事由"
            disabled={busy}
            styles={{ root: { height: 26, color: '#a80000', borderColor: '#a80000' } }}
            title="把上面输入框里的原因存进「消极事由」（只能用于扣分）"
            onClick={() => void addCurrent('negative')}
          />
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            {currentAspect
              ? `存进去会归到「${scoreAspectLabel(currentAspect)}」`
              : '先在表单里选好方面，再存常用事由'}
          </Text>
        </Stack>
      )}

      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}

      {/* 2026-10-16：按「事由类型」分两组——积极只能加分、消极只能扣分 */}
      <Stack tokens={{ childrenGap: 10 }}>
        {(
          [
            { key: 'positive', label: '积极事由（只能用于加分）', color: '#107c10' },
            { key: 'negative', label: '消极事由（只能用于扣分）', color: '#a80000' },
          ] as const
        ).map((group) => {
          const items = reasons.filter((reason) => reason.kind === group.key);
          if (items.length === 0) return null;
          return (
            <Stack key={group.key} tokens={{ childrenGap: 6 }}>
              {/* 类型标题独占一行；下面每个方面各占一行（未归类的老事由放「未分类」） */}
              <Text variant="small" styles={{ root: { fontWeight: 600, color: group.color } }}>
                {group.label}
              </Text>
              {[...SCORE_ASPECTS, { key: 'other' as const, label: '未分类' }].map((aspectGroup) => {
                const aspectItems = items.filter(
                  (reason) => (reason.aspect ?? 'other') === aspectGroup.key,
                );
                if (aspectItems.length === 0) return null;
                return (
                  <Stack
                    key={aspectGroup.key}
                    horizontal
                    tokens={{ childrenGap: 8 }}
                    styles={{ root: { alignItems: 'flex-start' } }}
                  >
                    <Text
                      variant="small"
                      styles={{
                        root: { color: '#605e5c', fontWeight: 600, minWidth: 46, lineHeight: '32px' },
                      }}
                    >
                      {aspectGroup.label}
                    </Text>
                    {/* 2026-12-16：按钮单独放一个可换行的列，这样换行后仍然和第一行按钮对齐
                        （以前整行一起 wrap，换行会跑到方面标签下面） */}
                    <Stack
                      horizontal
                      wrap
                      verticalAlign="center"
                      tokens={{ childrenGap: 8 }}
                      styles={{ root: { flex: 1, minWidth: 0 } }}
                    >
                      {aspectItems.map((reason) => (
                // 2026-09-23 修：以前用 Fluent 的「split 按钮」（文字 + 小箭头在一个按钮里），
                // 手机上很容易点到箭头那半边，结果只弹出「改名 / 删除」而没把事由填进输入框。
                // 现在拆成两个独立按钮：左边的大按钮 = 直接用这条事由；右边的箭头 = 改名 / 删除。
                // 2026-09-24 修：拆成两个按钮后，左边文字按钮和右边小箭头的高度各写各的（都是 height: 30），
                // 但 Fluent 对 IconButton 的盒模型不同 —— 它那 1px 边框是「额外加上去」的，
                // 于是实际渲染成 32px，比左边高 2px（上下各冒出一线），看着就是「两个组件大小不一样」。
                // 现在两个都写 height/minHeight 32 + boxSizing: border-box，边框算在高度里面，绝对齐平。
                <Stack key={reason.id} horizontal tokens={{ childrenGap: 0 }} styles={{ root: { alignItems: 'stretch' } }}>
                  <DefaultButton
                    text={
                      reason.value != null
                        ? `${reason.text}（${reason.value} 分）`
                        : reason.text
                    }
                    title={
                      reason.value != null
                        ? `点一下就用这条事由，并自动填入 ${reason.value} 分`
                        : '点一下就用这条事由'
                    }
                    styles={{
                      root: {
                        height: 32,
                        minHeight: 32,
                        boxSizing: 'border-box',
                        minWidth: 0,
                        borderTopRightRadius: canManage ? 0 : undefined,
                        borderBottomRightRadius: canManage ? 0 : undefined,
                      },
                    }}
                    onClick={() => onPick(reason.text, reason.aspect ?? 'other', reason.value ?? null)}
                  />
                  {canManage && (
                    <IconButton
                      // 2026-09-23 再修：IconButton 一旦带 menuProps，Fluent 会**自动再追加一个**下箭头，
                      // 我又用 iconProps 指定了一个 → 屏幕上就是两个箭头。
                      // 现在只用 menuIconProps（把那一个箭头定成 ChevronDown），不再写 iconProps。
                      menuIconProps={{ iconName: 'ChevronDown' }}
                      title="改名 / 改方面 / 改积极消极 / 删除"
                      ariaLabel={`${reason.text}：改名、改方面、改积极消极或删除`}
                      styles={{
                        root: {
                          height: 32,
                          minHeight: 32,
                          width: 32,
                          minWidth: 32,
                          boxSizing: 'border-box',
                          padding: 0,
                          border: '1px solid #8a8886',
                          borderLeft: 'none',
                          borderTopLeftRadius: 0,
                          borderBottomLeftRadius: 0,
                        },
                      }}
                      menuProps={{
                        items: [
                          // 2026-12-16：把事由移到别的方面（本周已记的积分也会一起挪过去）
                          {
                            key: 'move-aspect',
                            text: '移到别的方面',
                            iconProps: { iconName: 'MoveToFolder' },
                            subMenuProps: {
                              items: SCORE_ASPECTS.filter(
                                (item) => item.key !== (reason.aspect ?? 'other'),
                              ).map((item) => ({
                                key: `aspect-${item.key}`,
                                text: item.label,
                                onClick: () => void changeAspect(reason, item.key),
                              })),
                            },
                          },
                          // 2026-10-16：直接列出「改成另一半」，一下就能把归错类的事由搬过去
                          reason.kind === 'positive'
                            ? { key: 'to-negative', text: '改为消极事由（只能扣分）', iconProps: { iconName: 'Switch' } }
                            : { key: 'to-positive', text: '改为积极事由（只能加分）', iconProps: { iconName: 'Switch' } },
                          { key: 'rename', text: '改名', iconProps: { iconName: 'Edit' } },
                          { key: 'delete', text: '删除', iconProps: { iconName: 'Delete' } },
                        ],
                        onItemClick: (_event, item) => {
                          if (!item) return;
                          if (item.key === 'rename') {
                            setRenaming(reason);
                            setRenameText(reason.text);
                          } else if (item.key === 'delete') {
                            void remove(reason);
                          } else if (item.key === 'to-positive') {
                            void changeKind(reason, 'positive');
                          } else if (item.key === 'to-negative') {
                            void changeKind(reason, 'negative');
                          }
                        },
                      }}
                    />
                  )}
                        </Stack>
                      ))}
                    </Stack>
                  </Stack>
                );
              })}
            </Stack>
          );
        })}
        {reasons.length === 0 && (
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            还没有常用事由，点上面「管理」加几条，或者手写一个原因再点「＋ 存为常用事由」。
          </Text>
        )}
      </Stack>

      {/* 改名 */}
      <Dialog
        hidden={!renaming}
        onDismiss={() => setRenaming(null)}
        dialogContentProps={{ type: DialogType.normal, title: '改名' }}
        modalProps={{ isBlocking: true }}
      >
        <TextField
          label="新的说法"
          value={renameText}
          autoFocus
          onChange={(_e, value) => setRenameText(value ?? '')}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void saveRename();
          }}
        />
        <DialogFooter>
          <PrimaryButton text={busy ? '保存中…' : '保存'} disabled={busy} onClick={() => void saveRename()} />
          <DefaultButton text="取消" onClick={() => setRenaming(null)} />
        </DialogFooter>
      </Dialog>

      {/* 完整管理（新增 / 改名 / 删除 / 上下调顺序） */}
      <Dialog
        hidden={!manageOpen}
        onDismiss={() => {
          setManageOpen(false);
          void onChanged();
        }}
        dialogContentProps={{ type: DialogType.largeHeader, title: '常用事由管理', subText: '增、删、改、调顺序；改完立刻生效' }}
        styles={{ main: { maxWidth: 720, width: '92vw' } }}
        modalProps={{ isBlocking: false }}
      >
        <ScoreReasonManager />
        <DialogFooter>
          <PrimaryButton
            text="完成"
            onClick={() => {
              setManageOpen(false);
              void onChanged();
            }}
          />
        </DialogFooter>
      </Dialog>

    </Stack>
  );
};

export default QuickReasonButtons;
