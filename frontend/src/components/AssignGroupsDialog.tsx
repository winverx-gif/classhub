import {
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useMemo, useState } from 'react';
import * as groupService from '../services/groupService';
import { getErrorMessage } from '../services/api';

interface Props {
  isOpen: boolean;
  onDismiss: () => void;
  onDone: () => void;
}

interface AssignItem {
  name: string;
  groupName: string;
  /** 2026-11-26：这一行是组长（后端会把小组 leaderId 设成他） */
  isLeader?: boolean;
}

/**
 * 批量分组（2026-11-26 新增）
 *
 * 直接贴「分组结果」那种文本就能用，例如：
 *
 *   第 1 组　组长：同学20
 *   　组员：同学11、同学06、同学13、同学12
 *   第 2 组　组长：同学22
 *   　组员：同学25、……
 *
 * 也支持每行「姓名,小组名」，或 JSON 数组。
 * 只改已有学生的 groupId —— 不新建账号（那是「批量导入学生」的事）。
 */
const AssignGroupsDialog = ({ isOpen, onDismiss, onDone }: Props) => {
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const items = useMemo<AssignItem[]>(() => {
    const trimmed = text.trim();
    if (!trimmed) return [];

    // JSON 数组
    if (trimmed.startsWith('[')) {
      try {
        const arr = JSON.parse(trimmed) as AssignItem[];
        return Array.isArray(arr)
          ? arr.filter((x) => x?.name && x?.groupName).map((x) => ({ name: String(x.name).trim(), groupName: String(x.groupName).trim() }))
          : [];
      } catch {
        return [];
      }
    }

    const out: AssignItem[] = [];
    let currentGroup = '';
    trimmed.split(/\r?\n/).forEach((raw) => {
      const line = raw.trim();
      if (!line) return;

      // 第 N 组　组长：姓名
      const header = line.match(/^第\s*(\d+)\s*组/);
      if (header) {
        currentGroup = `第${header[1]}组`;
        const leader = line.match(/组长[:：]\s*(.+)$/);
        if (leader) out.push({ name: leader[1].trim(), groupName: currentGroup, isLeader: true });
        return;
      }

      // 组员：甲、乙、丙
      const members = line.match(/^组员[:：]\s*(.+)$/);
      if (members) {
        if (!currentGroup) return;
        members[1]
          .split(/[、,，\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((name) => out.push({ name, groupName: currentGroup }));
        return;
      }

      // 每行「姓名,小组名」
      const csv = line.split(/[,，\t]/).map((v) => v.trim()).filter(Boolean);
      if (csv.length >= 2) out.push({ name: csv[0], groupName: csv[1] });
    });
    return out;
  }, [text]);

  const handleSubmit = async () => {
    if (items.length === 0) {
      setError('没解析出名单：请贴「第 1 组 组长：… / 组员：…」这样的文本，或每行「姓名,小组名」');
      return;
    }
    setSubmitting(true);
    setError(null);
    setResult(null);
    try {
      const res = await groupService.assignGroupsBatch(items);
      setResult(
        `已分组 ${res.updated} 人` +
          (res.leadersSet ? `，设置组长 ${res.leadersSet} 人` : '') +
          (res.createdGroups.length ? `，新建小组：${res.createdGroups.join('、')}` : '') +
          (res.notFound.length ? `；没找到：${res.notFound.join('、')}` : ''),
      );
      onDone();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      hidden={!isOpen}
      onDismiss={onDismiss}
      dialogContentProps={{
        type: DialogType.normal,
        title: '批量分组',
        subText: '把已有学生按姓名分进小组（只改组，不新建账号）。可直接粘贴「分组结果」的文本。',
      }}
      styles={{ main: { maxWidth: 760 } }}
      modalProps={{ isBlocking: false }}
    >
      <Stack tokens={{ childrenGap: 12 }}>
        {error && (
          <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
            {error}
          </MessageBar>
        )}
        {result && <MessageBar messageBarType={MessageBarType.success}>{result}</MessageBar>}
        <TextField
          multiline
          rows={12}
          value={text}
          onChange={(_e, v) => setText(v ?? '')}
          placeholder={
            '第 1 组　组长：同学20\n　组员：同学11、同学06、同学13、同学12\n第 2 组　组长：同学22\n　组员：……\n\n也可以每行「姓名,小组名」'
          }
        />
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          已解析：<b>{items.length}</b> 人
        </Text>
      </Stack>
      <DialogFooter>
        <PrimaryButton
          text={submitting ? '分组中…' : '开始分组'}
          disabled={submitting || items.length === 0}
          onClick={() => void handleSubmit()}
        />
        <DefaultButton text="关闭" onClick={onDismiss} />
      </DialogFooter>
    </Dialog>
  );
};

export default AssignGroupsDialog;
