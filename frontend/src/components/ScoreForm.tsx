import {
  DefaultButton,
  Dropdown,
  MessageBar,
  MessageBarType,
  Panel,
  PanelType,
  PrimaryButton,
  SpinButton,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useCallback, useEffect, useState } from 'react';
import * as groupService from '../services/groupService';
import * as scoreService from '../services/scoreService';
import { getErrorMessage } from '../services/api';
import { QUICK_REASONS } from '../utils/constants';
import * as scoreReasonService from '../services/scoreReasonService';
import type { ScoreReason } from '../services/scoreReasonService';
import QuickReasonButtons from './QuickReasonButtons';
import StudentPicker from './StudentPicker';
import { useAuth } from '../hooks/useAuth';
import { useNotification } from '../hooks/useNotification';
import TeacherSelector from './TeacherSelector';
import type { TeacherSubject } from '../types';

interface Student {
  id: number;
  name: string;
  studentId: string;
  groupId: number | null;
}

interface Props {
  isOpen: boolean;
  onDismiss: () => void;
  onSubmitted?: () => void;
  defaultStudentId?: number | null;
  /** 能不能减分（默认能）。随机点名里传 false：只能加分，不能扣分 */
  allowNegative?: boolean;
}

/** 加分 / 减分表单（Fluent Panel 弹出） */
const ScoreForm = ({ isOpen, onDismiss, onSubmitted, defaultStudentId, allowNegative = true }: Props) => {
  const { hasCap } = useAuth();
  const { pushToast } = useNotification();
  const [students, setStudents] = useState<Student[]>([]);
  const [groups, setGroups] = useState<{ id: number; name: string }[]>([]);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [studentId, setStudentId] = useState<number | null>(defaultStudentId ?? null);
  const [subject, setSubject] = useState<TeacherSubject | null>(null);
  const [value, setValue] = useState<number>(1);
  const [reason, setReason] = useState('');

  /** 常用事由：从接口拿（可随时增删改），拉不到就用内置那几条兑底 */
  const [reasons, setReasons] = useState<ScoreReason[]>([]);
  const loadReasons = useCallback(async () => {
    try {
      const list = await scoreReasonService.fetchScoreReasons();
      if (list.length > 0) {
        setReasons(list);
      } else {
        // 2026-10-16：兜底事由补上 kind，一律算「积极」
        setReasons(QUICK_REASONS.map((text, index) => ({ id: -(index + 1), text, sortOrder: index, kind: 'positive' as const })));
      }
    } catch {
      setReasons(QUICK_REASONS.map((text, index) => ({ id: -(index + 1), text, sortOrder: index, kind: 'positive' as const })));
    }
  }, []);

  useEffect(() => {
    void loadReasons();
  }, [loadReasons]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    void groupService.fetchGroups().then((list) =>
      setGroups(list.map((g) => ({ id: g.id, name: `组名：${g.name}（${g.members.length} 人）` }))),
    );
    void groupService.fetchCandidates().then((list) =>
      setStudents(list.map((c) => ({ id: c.id, name: c.name, studentId: c.studentId, groupId: c.groupId }))),
    );
  }, [isOpen]);

  useEffect(() => {
    if (defaultStudentId) setStudentId(defaultStudentId);
  }, [defaultStudentId]);

  const reset = () => {
    setStudentId(defaultStudentId ?? null);
    setSubject(null);
    setValue(1);
    setReason('');
  };

  const handleSubmit = async (isPositive: boolean) => {
    if (!studentId) {
      setError('请选择要计分的学生');
      return;
    }
    if (!subject) {
      setError('请选择老师科目');
      return;
    }
    if (!reason.trim()) {
      setError('请填写加减分原因');
      return;
    }
    // 2026-10-16：积极事由只能加分、消极事由只能扣分（手写的、不在清单里的事由不拦）
    const conflict = scoreReasonService.reasonSignConflict(reasons, reason, isPositive ? 1 : -1);
    if (conflict) {
      setError(conflict);
      return;
    }
    const finalValue = isPositive ? Math.abs(value) : -Math.abs(value);
    if (finalValue === 0) {
      setError('分值不能为 0');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await scoreService.createScore({
        userId: studentId,
        value: finalValue,
        subject,
        reason: reason.trim(),
      });
      pushToast(`${finalValue > 0 ? '加分' : '减分'}成功：${finalValue} 分`, 'success');
      reset();
      onSubmitted?.();
      onDismiss();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Panel
      isOpen={isOpen}
      onDismiss={onDismiss}
      type={PanelType.medium}
      headerText="积分操作"
      closeButtonAriaLabel="关闭"
    >
      <Stack tokens={{ childrenGap: 16 }}>
        {error && (
          <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
            {error}
          </MessageBar>
        )}

        <Dropdown
          label="只看某个小组（可留空，留空＝全班）"
          placeholder="全班"
          options={groups.map((g) => ({ key: g.id, text: g.name }))}
          selectedKey={groupId ?? undefined}
          onChange={(_e, option) => {
            setGroupId((option?.key as number) ?? null);
            setStudentId(null);
          }}
        />

        {/* 2026-09-23：改成可搜索的选人（以前是下拉框，42 人很难找） */}
        <StudentPicker
          students={students}
          groupId={groupId}
          value={studentId}
          onChange={setStudentId}
        />

        <TeacherSelector selected={subject} onChange={setSubject} required />

        <Stack horizontal verticalAlign="end" tokens={{ childrenGap: 12 }}>
          <SpinButton
            label="分值"
            min={1}
            max={100}
            step={1}
            value={String(Math.abs(value))}
            onValidate={(v) => setValue(Math.min(Math.max(Number(v) || 1, 1), 100))}
            onIncrement={(v) => setValue(Math.min(Number(v) + 1, 100))}
            onDecrement={(v) => setValue(Math.max(Number(v) - 1, 1))}
            styles={{ root: { width: 140 } }}
          />
          <Text variant="small" styles={{ root: { color: '#605e5c', paddingBottom: 8 } }}>
            {allowNegative ? '点击下方「加分」或「减分」决定正负' : '这里只能加分（不能减分）'}
          </Text>
        </Stack>

        <TextField
          label="加减分原因"
          required
          multiline
          rows={2}
          value={reason}
          onChange={(_e, v) => setReason(v ?? '')}
          placeholder="例如：课堂积极发言"
        />

        <Stack horizontal wrap tokens={{ childrenGap: 8 }}>
          <QuickReasonButtons
            reasons={reasons}
            onPick={setReason}
            onChanged={loadReasons}
            currentText={reason}
            canManage={hasCap('score:manage')}
          />
        </Stack>

        <Stack horizontal tokens={{ childrenGap: 12 }}>
          <PrimaryButton
            text={submitting ? '提交中…' : `加分 +${Math.abs(value)}`}
            disabled={submitting}
            iconProps={{ iconName: 'Add' }}
            onClick={() => void handleSubmit(true)}
            styles={{ root: { background: '#107c10', borderColor: '#107c10' } }}
          />
          {allowNegative && (
            <DefaultButton
              text={`减分 -${Math.abs(value)}`}
              disabled={submitting}
              iconProps={{ iconName: 'Remove' }}
              onClick={() => void handleSubmit(false)}
              styles={{ root: { color: '#a80000', borderColor: '#a80000' } }}
            />
          )}
          <DefaultButton text="重置" onClick={reset} />
        </Stack>
      </Stack>
    </Panel>
  );
};

export default ScoreForm;
