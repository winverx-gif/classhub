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
  SearchBox,
  SpinButton,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useEffect, useMemo, useState } from 'react';
import * as groupService from '../services/groupService';
import * as scoreService from '../services/scoreService';
import * as scoreReasonService from '../services/scoreReasonService';
import { matchStudentQuery } from '../utils/studentSearch';
import type { ScoreReason } from '../services/scoreReasonService';
import QuickReasonButtons from './QuickReasonButtons';
import { useAuth } from '../hooks/useAuth';
import { getErrorMessage } from '../services/api';
import { useNotification } from '../hooks/useNotification';
import TeacherSelector from './TeacherSelector';
import LoadingSpinner from './LoadingSpinner';
import { SCORE_ASPECTS, SUBJECT_OPTIONS, scoreAspectLabel } from '../utils/constants';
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
}

/**
 * 批量加减分（2026-09-21 新增）
 *
 * 积分员 / 班主任的福音：挑一组同学（或整个小组），
 * 统一填一个科目 + 事由 + 分值，一次性给每个人各记一条。
 * 明细里仍然是「一人一条记录」，所以谁加了多少都能单独撤销。
 *
 * 2026-09-23 修：
 *   · 面板不再用 isLightDismiss —— 以前在面板里点空白处会把它关掉，
 *     重新打开时科目又变回「没选」，于是明明选过科目却提示「请选择科目」（这就是那个「有时」的来历）；
 *   · 科目会记在浏览器里，下次打开自动带上；
 *   · 两个按钮上直接写出当前科目和人数（未选时写「未选科目」），不用回头往上看。
 */
const SUBJECT_STORAGE_KEY = 'class-manager-batch-subject';

const readSavedSubject = (): TeacherSubject | null => {
  try {
    const raw = window.localStorage.getItem(SUBJECT_STORAGE_KEY);
    return raw ? (raw as TeacherSubject) : null;
  } catch {
    return null;
  }
};

const BatchScoreForm = ({ isOpen, onDismiss, onSubmitted }: Props) => {
  const { pushToast } = useNotification();
  const { hasCap } = useAuth();

  const [students, setStudents] = useState<Student[]>([]);
  const [groups, setGroups] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [groupId, setGroupId] = useState<number | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [keyword, setKeyword] = useState('');
  const [subject, setSubject] = useState<TeacherSubject | null>(readSavedSubject);
  /** 2026-12-16：这条积分计入周汇总表的哪个方面 */
  const [aspect, setAspect] = useState<ScoreAspect | null>(null);
  const [reason, setReason] = useState('');
  const [quickReasons, setQuickReasons] = useState<string[]>([]);
  const [reasons, setReasons] = useState<ScoreReason[]>([]);
  const [value, setValue] = useState(1);

  /** 选科目：同时记住（下次打开自动带上，免得又要重选一遍） */
  const changeSubject = (next: TeacherSubject | null) => {
    setSubject(next);
    try {
      if (next) window.localStorage.setItem(SUBJECT_STORAGE_KEY, next);
      else window.localStorage.removeItem(SUBJECT_STORAGE_KEY);
    } catch {
      /* 无痕模式下存不了，忽略即可 */
    }
  };

  const subjectText = subject
    ? SUBJECT_OPTIONS.find((item) => item.key === subject)?.text ?? String(subject)
    : '未选科目';

  const loadReasons = async () => {
    try {
      setReasons(await scoreReasonService.fetchScoreReasons());
    } catch {
      /* 拉不到就不显示快捷按钮，手写原因照样能用 */
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setPicked([]);
    setReason('');
    setAspect(null);
    // 科目不清空：保留上次选的（读不到就空着）
    setSubject(readSavedSubject());
    setValue(1);
    setKeyword('');
    setGroupId(null);
    setLoading(true);
    Promise.all([
      groupService.fetchCandidates(),
      groupService.fetchGroups(),
      scoreReasonService.fetchScoreReasons().catch(() => []),
    ])
      .then(([candidates, groupList, reasonList]) => {
        setStudents(candidates);
        setGroups(groupList.map((group) => ({ id: group.id, name: group.name })));
        setReasons(reasonList);
      })
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [isOpen]);

  const visible = useMemo(
    () =>
      students
        .filter((student) => (groupId ? student.groupId === groupId : true))
        .filter((student) => matchStudentQuery(keyword, student)),
    [students, groupId, keyword],
  );

  const toggle = (id: number, checked: boolean) =>
    setPicked((prev) => (checked ? [...prev, id] : prev.filter((item) => item !== id)));

  const pickAllVisible = () => setPicked(Array.from(new Set([...picked, ...visible.map((s) => s.id)])));
  const clearAll = () => setPicked([]);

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
  // 已勾选、但不在当前「查看的小组 / 关键词」名单里的人（切小组后提示用）
  const pickedOutsideVisible = picked.filter((id) => !visible.some((s) => s.id === id)).length;

  const submit = async (sign: 1 | -1) => {
    if (picked.length === 0) {
      setError('先勾选要加减分的同学（可以用「全选当前名单」）');
      return;
    }
    if (!subject) {
      setError('还没选科目：请在上面「老师科目」里选一个（语文 / 数学 / 英语……），加分和减分都要选');
      return;
    }
    const text = reason.trim();
    if (!text) {
      setError('填一下事由（也可以在下面点常用事由）');
      return;
    }
    if (!aspect) {
      setError('请选择这批积分属于哪个方面（纪律 / 卫生 / 课堂 / 学业 / 活动）');
      return;
    }
    // 2026-10-16：积极事由只能加分、消极事由只能扣分（手写的、不在清单里的事由不拦）
    const conflict = scoreReasonService.reasonSignConflict(reasons, text, sign);
    if (conflict) {
      setError(conflict);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await scoreService.createScoresBatch({
        userIds: picked,
        value: Math.abs(value) * sign,
        subject,
        reason: text,
        aspect,
      });
      pushToast(
        `已给 ${result.count} 位同学各 ${sign > 0 ? '+' : '-'}${Math.abs(value)} 分（${result.subjectLabel}·${scoreAspectLabel(aspect)}·${text}）`,
        'success',
      );
      onSubmitted?.();
      onDismiss();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const groupOptions: IDropdownOption[] = [
    { key: 0, text: '全部同学' },
    ...groups.map((group) => ({ key: group.id, text: group.name })),
  ];

  return (
    <Panel
      isOpen={isOpen}
      onDismiss={onDismiss}
      type={PanelType.medium}
      headerText="批量操作（加减分）"
      closeButtonAriaLabel="关闭"
    >
      <Stack tokens={{ childrenGap: 14 }}>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          一次给多位同学记上<strong>同一件事由、同一个分值</strong>。每个人在明细里仍然是单独一条记录，
          谁加了多少都能单独撤销。最多一次 60 人。
        </Text>

        {error && (
          <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
            {error}
          </MessageBar>
        )}

        <TeacherSelector
          label="老师科目（会记住上次选的）"
          selected={subject}
          onChange={changeSubject}
          showTeacherName={false}
          required
        />

        {/* 2026-12-16：周汇总表的列。常用事由自带方面；手写的事由要在这里选一下。 */}
        <Dropdown
          label="方面（计入周汇总表的哪一列）"
          required
          placeholder="请选择：纪律 / 卫生 / 课堂 / 学业 / 活动"
          options={SCORE_ASPECTS.map((item) => ({ key: item.key, text: item.label }))}
          selectedKey={aspect}
          onChange={(_e, option) => setAspect((option?.key as ScoreAspect) ?? null)}
        />

        <TextField
          label="加减分原因（同一条会发给所有人）"
          required
          multiline
          rows={2}
          value={reason}
          onChange={(_e, text) => changeReason(text ?? '')}
          placeholder="例如：课堂积极发言"
        />
        <QuickReasonButtons
          reasons={reasons}
          onPick={pickReason}
          onChanged={loadReasons}
          currentText={reason}
          currentAspect={aspect}
          canManage={hasCap('score:manage')}
        />

        <SpinButton
          label="分值"
          min={1}
          max={100}
          value={String(value)}
          onIncrement={(next) => setValue(Math.min(100, Math.max(1, Number(next) + 1)))}
          onDecrement={(next) => setValue(Math.min(100, Math.max(1, Number(next) - 1)))}
          onValidate={(next) => setValue(Math.min(100, Math.max(1, Number(next) || 1)))}
          styles={{ root: { width: 180 } }}
        />

        <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 10 }}>
          <Dropdown
            label="查看哪个小组的同学"
            styles={{ root: { width: 180 } }}
            options={groupOptions}
            selectedKey={groupId ?? 0}
            onChange={(_e, option) => {
              // 2026-10-15 站长第 3 条：切小组**不再清空**已勾选的同学（以前这里 setPicked([])，
              // 选一半换组看一眼，回来就全没了）。改完的勾选会跨小组保留。
              setGroupId(option?.key ? Number(option.key) : null);
            }}
          />
          <SearchBox
            placeholder="搜姓名 / 学号"
            styles={{ root: { width: 180 } }}
            value={keyword}
            onChange={(_e, text) => setKeyword(text ?? '')}
          />
          <DefaultButton text="全选当前名单" onClick={pickAllVisible} />
          <DefaultButton text="清空" onClick={clearAll} />
          <Text styles={{ root: { paddingBottom: 8, color: '#0078d4', fontWeight: 600 } }}>
            已选 {picked.length} 人
            {pickedOutsideVisible > 0 ? `（另有 ${pickedOutsideVisible} 人不在当前名单里，仍会一起提交）` : ''}
          </Text>
        </Stack>

        <Stack
          tokens={{ childrenGap: 6 }}
          styles={{ root: { background: '#faf9f8', borderRadius: 4, padding: 12, maxHeight: 320, overflowY: 'auto' } }}
        >
          {loading && <LoadingSpinner height={100} label="正在加载同学名单…" />}
          {!loading && visible.length === 0 && (
            <Text styles={{ root: { color: '#605e5c' } }}>没有找到同学，换个小组或换个关键词试试</Text>
          )}
          {!loading &&
            visible.map((student) => (
              <Checkbox
                key={student.id}
                label={`${student.name}（学号 ${student.studentId}）`}
                checked={picked.includes(student.id)}
                onChange={(_e, checked) => toggle(student.id, Boolean(checked))}
              />
            ))}
        </Stack>

        <Stack horizontal tokens={{ childrenGap: 12 }} wrap>
          <PrimaryButton
            text={
              submitting
                ? '提交中…'
                : `批量加分 +${Math.abs(value)}（${subjectText} · ${picked.length} 人）`
            }
            disabled={submitting}
            iconProps={{ iconName: 'Add' }}
            styles={{ root: { background: '#107c10', borderColor: '#107c10' } }}
            onClick={() => void submit(1)}
          />
          <DefaultButton
            text={
              submitting
                ? '提交中…'
                : `批量减分 -${Math.abs(value)}（${subjectText} · ${picked.length} 人）`
            }
            disabled={submitting}
            iconProps={{ iconName: 'Remove' }}
            onClick={() => void submit(-1)}
          />
        </Stack>
      </Stack>
    </Panel>
  );
};

export default BatchScoreForm;
