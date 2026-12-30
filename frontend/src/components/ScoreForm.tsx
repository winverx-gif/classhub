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
import { QUICK_REASONS, SCORE_ASPECTS } from '../utils/constants';
import * as scoreReasonService from '../services/scoreReasonService';
import type { ScoreReason } from '../services/scoreReasonService';
import QuickReasonButtons from './QuickReasonButtons';
import StudentPicker from './StudentPicker';
import { useAuth } from '../hooks/useAuth';
import { useNotification } from '../hooks/useNotification';
import TeacherSelector from './TeacherSelector';
import type { ScoreAspect, TeacherSubject } from '../types';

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

/** 接口拉不到常用事由时的兜底（现在带类型 + 方面，和数据库里的默认 9 条一致） */
const FALLBACK_REASONS: ScoreReason[] = QUICK_REASONS.map((item, index) => ({
  id: -(index + 1),
  text: item.text,
  sortOrder: index,
  kind: item.kind,
  aspect: item.aspect,
}));

/** 加分 / 减分表单（Fluent Panel 弹出） */
const ScoreForm = ({ isOpen, onDismiss, onSubmitted, defaultStudentId, allowNegative = true }: Props) => {
  const { hasCap } = useAuth();
  const { pushToast } = useNotification();
  const [students, setStudents] = useState<Student[]>([]);
  const [groups, setGroups] = useState<{ id: number; name: string }[]>([]);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [studentId, setStudentId] = useState<number | null>(defaultStudentId ?? null);
  const [subject, setSubject] = useState<TeacherSubject | null>(null);
  /** 2026-12-16：这条积分计入周汇总表的哪个方面 */
  const [aspect, setAspect] = useState<ScoreAspect | null>(null);
  const [value, setValue] = useState<number>(1);
  const [reason, setReason] = useState('');

  /** 常用事由：从接口拿（可随时增删改），拉不到就用内置那几条兜底 */
  const [reasons, setReasons] = useState<ScoreReason[]>([]);
  const loadReasons = useCallback(async () => {
    try {
      const list = await scoreReasonService.fetchScoreReasons();
      setReasons(list.length > 0 ? list : FALLBACK_REASONS);
    } catch {
      setReasons(FALLBACK_REASONS);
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
    setAspect(null);
    setValue(1);
    setReason('');
  };

  /** 点常用事由：填事由，同时把它的方面 / 默认分值带进来（没填默认分就保留当前分值） */
  const pickReason = (text: string, pickedAspect: ScoreAspect, pickedValue?: number | null) => {
    setReason(text);
    setAspect(pickedAspect === 'other' ? null : pickedAspect);
    if (pickedValue != null) setValue(Math.abs(pickedValue));
  };

  /** 自己打字时，如果刚好打成一个常用事由，也自动带方面和默认分 */
  const changeReason = (text: string) => {
    setReason(text);
    const found = reasons.find((item) => item.text === text.trim());
    if (found) {
      setAspect((found.aspect ?? 'other') === 'other' ? null : found.aspect);
      if (found.value != null) setValue(Math.abs(found.value));
    }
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
    if (!aspect) {
      setError('请选择这条积分属于哪个方面（纪律 / 卫生 / 课堂 / 学业 / 活动）');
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
        aspect,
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

        {/* 2026-12-16：周汇总表的列。常用事由自带方面；手写的事由要在这里选一下。 */}
        <Dropdown
          label="方面（计入周汇总表的哪一列）"
          required
          placeholder="请选择：纪律 / 卫生 / 课堂 / 学业 / 活动"
          options={SCORE_ASPECTS.map((item) => ({ key: item.key, text: item.label }))}
          selectedKey={aspect}
          onChange={(_e, option) => setAspect((option?.key as ScoreAspect) ?? null)}
        />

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
          onChange={(_e, v) => changeReason(v ?? '')}
          placeholder="例如：课堂积极发言"
        />

        <Stack horizontal wrap tokens={{ childrenGap: 8 }}>
          <QuickReasonButtons
            reasons={reasons}
            onPick={pickReason}
            onChanged={loadReasons}
            currentText={reason}
            canManage={hasCap('score:manage')}
            currentAspect={aspect}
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
