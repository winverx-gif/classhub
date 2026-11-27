import {
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Stack,
  TextField,
} from '@fluentui/react';
import { useState } from 'react';
import * as groupService from '../services/groupService';
import { getErrorMessage } from '../services/api';

interface Props {
  isOpen: boolean;
  onDismiss: () => void;
  onDone: () => void;
  /** 默认密码（后端返回后再提示） */
}

/**
 * 批量导入学生（2026-11-26 从「小组管理」挪到「学生管理」）
 *
 * 这个功能本质是**创建学生账号**：按学号判断，已存在的会跳过。
 * 它不属于小组管理 —— 小组那边现在用「批量分组」（只改组、不建号）。
 */
const ImportStudentsDialog = ({ isOpen, onDismiss, onDone }: Props) => {
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const parse = (): { name: string; studentId: string; groupName?: string }[] => {
    const trimmed = text.trim();
    if (!trimmed) throw new Error('请粘贴名单内容');

    if (trimmed.startsWith('[')) {
      const parsed = JSON.parse(trimmed) as { name: string; studentId: string; groupName?: string }[];
      if (!Array.isArray(parsed)) throw new Error('JSON 格式应为数组');
      return parsed;
    }

    return trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name, studentId, groupName] = line.split(/[,，\t]/).map((v) => v?.trim());
        if (!name || !studentId) throw new Error(`行格式有误：${line}（应为 姓名,学号[,小组]）`);
        return { name, studentId, groupName: groupName || undefined };
      });
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    setResult(null);
    try {
      const students = parse();
      const res = await groupService.importStudents(students);
      setResult(
        `导入完成：新增 ${res.created} 人，跳过（学号已存在）${res.skipped} 人。` +
          (res.createdGroups.length ? ` 新建小组：${res.createdGroups.join('、')}。` : '') +
          ` 新同学默认密码为 ${res.defaultPassword}。`,
      );
      setText('');
      onDone();
    } catch (err) {
      setError(err instanceof Error && !('response' in err) ? err.message : getErrorMessage(err));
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
        title: '批量导入学生',
        subText: '支持两种格式：每行「姓名,学号,小组名」或用英文逗号分隔；也可粘贴 JSON 数组。',
      }}
      styles={{ main: { maxWidth: 720 } }}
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
          rows={10}
          value={text}
          onChange={(_e, v) => setText(v ?? '')}
          placeholder={'张小明,2024001,第一组\n李小红,2024002,第一组\n或\n[{"name":"张小明","studentId":"2024001","groupName":"第一组"}]'}
        />
      </Stack>
      <DialogFooter>
        <PrimaryButton
          text={submitting ? '导入中…' : '开始导入'}
          disabled={submitting}
          onClick={() => void handleSubmit()}
        />
        <DefaultButton text="关闭" onClick={onDismiss} />
      </DialogFooter>
    </Dialog>
  );
};

export default ImportStudentsDialog;
