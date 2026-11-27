import {
  Checkbox,
  DefaultButton,
  Dropdown,
  IDropdownOption,
  MessageBar,
  MessageBarType,
  Pivot,
  PivotItem,
  PrimaryButton,
  Separator,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import * as feedbackService from '../services/feedbackService';
import * as scoreService from '../services/scoreService';
import { alertDialog, confirmDialog } from '../utils/confirmDialog';
import { getErrorMessage } from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import Avatar from '../components/Avatar';
import FilterSearchBox from '../components/FilterSearchBox';
import { useAuth } from '../hooks/useAuth';
import { useRealtimeVersion } from '../hooks/useNotification';
import { formatDate, formatDateTime } from '../utils/format';
import type { FeedbackKind, FeedbackRow } from '../types';
import {
  Badge,
  KIND_OPTIONS,
  KIND_STYLE,
  RANGE_OPTIONS,
  STATUS_FILTER,
  STATUS_STYLE,
} from '../components/feedback/feedbackMeta';

/**
 * 「要申诉的积分记录」下拉里的一条。
 * 2026-09-30（站长第 10 条 · 修订）：记录多了从下拉里一条条翻很费劲，
 * 所以除了显示用 label，还存下做筛选要用的字段。
 */
interface AppealRecordOption {
  id: number;
  /** 显示文本，例如「2026-09-30 语文 +1 分 · 作业认真完成」 */
  label: string;
  subjectLabel: string;
  /** 关键词匹配用的字符串（日期 + 科目 + 分值 + 事由） */
  haystack: string;
  createdAt: string;
  /** true = 上周及更早（已归档 / 历史存档） */
  archived: boolean;
}

const Feedback = () => {
  const { user, canFeedback, hasCap } = useAuth();
  /**
   * 2026-09-29（站长补充）：
   * - 有「反馈处理」权限 → 管理反馈页看到全部（含申诉）
   * - 只有「积分」权限（积分员）→ 也能进这个页，但只看得到积分申诉（后端已按权限过滤）
   */
  const canScoreAppeal = hasCap('score:manage');
  const canManageFeedback = canFeedback || canScoreAppeal;
  const version = useRealtimeVersion();

  const [kind, setKind] = useState<FeedbackKind>('suggestion');
  const [content, setContent] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [recordId, setRecordId] = useState<number | null>(null);
  const [myRecords, setMyRecords] = useState<AppealRecordOption[]>([]);
  // 2026-09-30（站长第 10 条 · 修订）：申诉记录选择框支持 关键词 / 科目 / 时间 筛选
  const [recordKeyword, setRecordKeyword] = useState('');
  const [recordSubject, setRecordSubject] = useState('');
  const [recordRange, setRecordRange] = useState('all');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [mine, setMine] = useState<FeedbackRow[]>([]);
  const [all, setAll] = useState<FeedbackRow[]>([]);
  const [pending, setPending] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [revokeFlags, setRevokeFlags] = useState<Record<number, boolean>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  // 2026-09-29（站长第 3 条）：管理反馈支持按 时间 / 科目 / 积分员 / 关键词 筛（纯前端筛，够用且不打扰后端）
  const [fbKeyword, setFbKeyword] = useState('');
  const [fbSubject, setFbSubject] = useState('');
  const [fbOperator, setFbOperator] = useState('');
  const [fbRange, setFbRange] = useState('all');
  // 2026-09-30（站长第 10 条）：同样的一套筛选做到「我的反馈」（学生自己那栏）
  // —— 搜自己的申诉：按 时间 / 科目 / 积分员 / 关键词
  const [myKeyword, setMyKeyword] = useState('');
  const [mySubject, setMySubject] = useState('');
  const [myOperator, setMyOperator] = useState('');
  const [myRange, setMyRange] = useState('all');

  /** 科目 / 积分员 的候选项：从当前列表里出现过的值里取，省一个接口 */
  const subjectOptions = useMemo(
    () => Array.from(new Set(all.map((i: FeedbackRow) => i.subject).filter((s: string | null | undefined): s is string => Boolean(s)))).sort(),
    [all],
  );
  const operatorOptions = useMemo(
    () =>
      Array.from(
        new Set(all.map((i: FeedbackRow) => i.operatorName).filter((s: string | null | undefined): s is string => Boolean(s))),
      ).sort(),
    [all],
  );

  /** 「我的反馈」那栏的候选项（从自己的记录里取） */
  const mySubjectOptions = useMemo(
    () =>
      Array.from(
        new Set(mine.map((i: FeedbackRow) => i.subject).filter((s: string | null | undefined): s is string => Boolean(s))),
      ).sort(),
    [mine],
  );
  const myOperatorOptions = useMemo(
    () =>
      Array.from(
        new Set(mine.map((i: FeedbackRow) => i.operatorName).filter((s: string | null | undefined): s is string => Boolean(s))),
      ).sort(),
    [mine],
  );

  /** 时间筛选的统一实现（今天 / 近 7 天 / 近 30 天 → 起始时间戳） */
  const rangeStart = (range: string): number => {
    if (range === 'today') {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    }
    if (range === 'week') return Date.now() - 7 * 86400000;
    if (range === 'month') return Date.now() - 30 * 86400000;
    return 0;
  };

  /** 按条件筛一批反馈（关键词匹配：内容 / 姓名 / 回复 / 科目 / 积分员） */
  const filterFeedback = (
    list: FeedbackRow[],
    keyword: string,
    subject: string,
    operator: string,
    range: string,
  ) => {
    const from = rangeStart(range);
    const kw = keyword.trim();
    return list.filter((item: FeedbackRow) => {
      if (subject && item.subject !== subject) return false;
      if (operator && item.operatorName !== operator) return false;
      if (from && new Date(item.createdAt).getTime() < from) return false;
      if (kw) {
        const text = `${item.content}${item.author}${item.reply ?? ''}${item.subject ?? ''}${item.operatorName ?? ''}`;
        if (!text.includes(kw)) return false;
      }
      return true;
    });
  };
  const filteredAll = useMemo(
    () => filterFeedback(all, fbKeyword, fbSubject, fbOperator, fbRange),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, fbKeyword, fbSubject, fbOperator, fbRange],
  );

  /** 2026-09-30（站长第 10 条）：「我的反馈」同样的一套筛选（学生自己用） */
  const filteredMine = useMemo(
    () => filterFeedback(mine, myKeyword, mySubject, myOperator, myRange),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mine, myKeyword, mySubject, myOperator, myRange],
  );

  /** 申诉记录里出现过的科目（用于下拉候选） */
  const recordSubjectOptions = useMemo(
    () => Array.from(new Set(myRecords.map((record) => record.subjectLabel))).sort(),
    [myRecords],
  );

  /** 按 关键词 / 科目 / 时间 筛过的申诉记录（筛完可能只有几条，选起来容易多了） */
  const filteredRecords = useMemo(() => {
    const from = rangeStart(recordRange);
    const kw = recordKeyword.trim().toLowerCase();
    return myRecords.filter((record) => {
      if (recordSubject && record.subjectLabel !== recordSubject) return false;
      if (from && new Date(record.createdAt).getTime() < from) return false;
      if (kw && !record.haystack.includes(kw)) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myRecords, recordKeyword, recordSubject, recordRange]);

  /** 下拉的选项：已经选中的那条如果被筛掉了，就把它置顶保留（否则看着像没选） */
  const recordOptions = useMemo(() => {
    const list = [...filteredRecords];
    if (recordId !== null && !list.some((record) => record.id === recordId)) {
      const selected = myRecords.find((record) => record.id === recordId);
      if (selected) list.unshift(selected);
    }
    return list.map((record) => ({
      key: record.id,
      text: record.archived ? `${record.label}\u3000（历史存档）` : record.label,
    }));
  }, [filteredRecords, recordId, myRecords]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [myList, allResult] = await Promise.all([
        feedbackService.fetchMyFeedback(),
        canManageFeedback ? feedbackService.fetchAllFeedback({ status: statusFilter }) : Promise.resolve(null),
      ]);
      setMine(myList);
      if (allResult) {
        setAll(allResult.items);
        setPending(allResult.pending);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [canManageFeedback, statusFilter]);

  useEffect(() => {
    void load();
  }, [load, version]);

  // 选「积分申诉」时，拉取我自己最近的加减分记录供选择
  useEffect(() => {
    if (kind !== 'appeal' || !user || myRecords.length > 0) return;
    void (async () => {
      try {
        const detail = await scoreService.fetchUserScores(user.id);
        setMyRecords(
          // 2026-09-30（站长第 10 条 · 修订）：以前只取最近 20 条，一条条翻很费劲；
          // 现在全带上（接口最多给 300 条，含历史存档），靠下面的筛选缩小范围。
          detail.records.map((record) => {
            const date = formatDate(record.createdAt);
            const valueText = `${record.value > 0 ? '+' : ''}${record.value}`;
            return {
              id: record.id,
              label: `${date} ${record.subjectLabel} ${valueText} 分 \u00b7 ${record.reason}`,
              subjectLabel: record.subjectLabel,
              haystack: `${date} ${record.subjectLabel} ${valueText} ${record.reason}`.toLowerCase(),
              createdAt: record.createdAt,
              archived: record.archived,
            };
          }),
        );
      } catch {
        // 拿不到记录也没关系，同学可以在内容里说明情况
      }
    })();
  }, [kind, user, myRecords.length]);

  const handleSubmit = async () => {
    setError(null);
    setMessage(null);
    if (kind === 'appeal' && !recordId) {
      setError('请先选择要申诉的那条积分记录');
      return;
    }
    if (content.trim().length < 2) {
      setError('请把情况写清楚一点（至少 2 个字）');
      return;
    }
    setSubmitting(true);
    try {
      await feedbackService.submitFeedback({
        kind,
        content: content.trim(),
        anonymous: kind === 'appeal' ? false : anonymous,
        scoreRecordId: kind === 'appeal' && recordId ? recordId : undefined,
      });
      setContent('');
      setAnonymous(false);
      setMessage('已提交 ✅ 超级管理员会收到通知');
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleProcess = async (item: FeedbackRow, status: 'done' | 'rejected') => {
    setBusyId(item.id);
    setError(null);
    setMessage(null);
    try {
      const result = await feedbackService.handleFeedback(item.id, {
        status,
        reply: drafts[item.id] ?? item.reply ?? undefined,
        revokeScore: Boolean(revokeFlags[item.id]),
      });
      setMessage(
        result.revokedScore !== null && result.revokedScore !== undefined
          ? `已处理，并撤销了那条积分记录（原 ${result.revokedScore > 0 ? '+' : ''}${result.revokedScore} 分）`
          : '已处理',
      );
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: FeedbackRow) => {
    if (!(await confirmDialog({ title: '删除反馈', message: '删除后无法恢复。', confirmText: '删除', danger: true }))) return;
    setBusyId(item.id);
    try {
      await feedbackService.deleteFeedback(item.id);
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const renderItem = (item: FeedbackRow, manageable: boolean) => (
    <Stack
      key={item.id}
      tokens={{ childrenGap: 8 }}
      styles={{
        root: {
          padding: 14,
          background: '#fff',
          borderRadius: 4,
          borderLeft: `4px solid ${KIND_STYLE[item.kind]?.background === '#fff4ce' ? '#f7a600' : '#0078d4'}`,
        },
      }}
    >
      <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 8 }}>
        <Badge
          text={item.kindLabel}
          color={KIND_STYLE[item.kind]?.color ?? '#323130'}
          background={KIND_STYLE[item.kind]?.background ?? '#f3f2f1'}
        />
        <Badge
          text={item.statusLabel}
          color={STATUS_STYLE[item.status]?.color ?? '#fff'}
          background={STATUS_STYLE[item.status]?.background ?? '#8a8886'}
        />
        <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 8 }}>
          {/* 2026-09-28（站长第 10 条）：反馈卡片显示提反馈的人的头像 */}
          <Avatar src={item.authorAvatar} name={item.author} size={28} />
          <Text styles={{ root: { fontWeight: 600 } }}>{item.author}</Text>
        </Stack>
        {item.groupName && (
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            {item.groupName}
          </Text>
        )}
        <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>
          {formatDateTime(item.createdAt)}
        </Text>
      </Stack>

      <Text styles={{ root: { whiteSpace: 'pre-wrap' } }}>{item.content}</Text>

      {item.reply && (
        <MessageBar messageBarType={MessageBarType.info} isMultiline>
          {/* 2026-11-26：以前写死「老师回复」，现在显示真正处理人的名字 */}
          {item.handlerName ?? '站务'}回复：{item.reply}
        </MessageBar>
      )}

      {/* 2026-09-28（站长第 7 条）：已经处理过的反馈不再显示「标记已处理 / 驳回」——
          以前处理完按钮还在原处，让人以为没生效（其实状态早就写进数据库了）。 */}
      {manageable && item.status === 'pending' && (
        <>
          <TextField
            placeholder="写个回复（可选）"
            value={drafts[item.id] ?? item.reply ?? ''}
            onChange={(_e, value) => setDrafts((prev) => ({ ...prev, [item.id]: value ?? '' }))}
            multiline
            autoAdjustHeight
          />
          {item.scoreRecordId !== null && item.scoreRecordId !== undefined && (
            <Checkbox
              label="同时撤销他/她申诉的那条积分记录"
              checked={Boolean(revokeFlags[item.id])}
              onChange={(_e, checked) =>
                setRevokeFlags((prev) => ({ ...prev, [item.id]: Boolean(checked) }))
              }
            />
          )}
          <Stack horizontal wrap tokens={{ childrenGap: 8 }}>
            <PrimaryButton
              text="标记已处理"
              disabled={busyId === item.id}
              onClick={() => void handleProcess(item, 'done')}
            />
            <DefaultButton
              text="驳回"
              disabled={busyId === item.id}
              onClick={() => void handleProcess(item, 'rejected')}
            />
            <DefaultButton
              text="删除"
              iconProps={{ iconName: 'Delete' }}
              disabled={busyId === item.id}
              onClick={() => void handleDelete(item)}
            />
          </Stack>
        </>
      )}
      {manageable && item.status !== 'pending' && (
        <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 8 }}>
          <Text variant="small" styles={{ root: { color: '#8a8886' } }}>
            这条反馈已经{item.statusLabel}，不需要重复处理；想移除就点删除。
          </Text>
          <DefaultButton
            text="删除"
            iconProps={{ iconName: 'Delete' }}
            disabled={busyId === item.id}
            onClick={() => void handleDelete(item)}
          />
        </Stack>
      )}
    </Stack>
  );

  if (loading) return <LoadingSpinner label="正在加载反馈…" />;

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      <Stack tokens={{ childrenGap: 4 }}>
        <Text variant="xxLarge" styles={{ root: { fontWeight: 700 } }}>
          反馈
        </Text>
        <Text styles={{ root: { color: '#605e5c' } }}>
          有想法、遇到问题、对加分有疑问，都可以写在这里。提交后会通知超级管理员。
        </Text>
      </Stack>

      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}
      {message && (
        <MessageBar messageBarType={MessageBarType.success} onDismiss={() => setMessage(null)}>
          {message}
        </MessageBar>
      )}

      <Pivot>
        <PivotItem headerText="我要反馈">
          <Stack tokens={{ childrenGap: 14, padding: '16px 0' }}>
            <Dropdown
              label="类型"
              options={KIND_OPTIONS}
              selectedKey={kind}
              onChange={(_e, option) => setKind((option?.key as FeedbackKind) ?? 'suggestion')}
              styles={{ root: { maxWidth: 420 } }}
            />
            {kind === 'appeal' && (
              <Stack tokens={{ childrenGap: 10 }} styles={{ root: { maxWidth: 560 } }}>
                {/* 2026-09-30（站长第 10 条 · 修订）：先按 关键词 / 科目 / 时间 把记录缩到几条，再选 */}
                <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 12 }}>
                  <FilterSearchBox
                    label="搜索积分记录"
                    placeholder="科目 / 日期 / 事由，如：语文、09-28"
                    value={recordKeyword}
                    onChange={setRecordKeyword}
                  />
                  <Dropdown
                    label="科目"
                    options={[
                      { key: '', text: '全部科目' },
                      ...recordSubjectOptions.map((s) => ({ key: s, text: s })),
                    ]}
                    selectedKey={recordSubject}
                    onChange={(_e, option) => setRecordSubject(String(option?.key ?? ''))}
                    styles={{ root: { width: 150 } }}
                  />
                  <Dropdown
                    label="时间"
                    options={RANGE_OPTIONS}
                    selectedKey={recordRange}
                    onChange={(_e, option) => setRecordRange(String(option?.key ?? 'all'))}
                    styles={{ root: { width: 140 } }}
                  />
                  {(recordKeyword || recordSubject || recordRange !== 'all') && (
                    <DefaultButton
                      text="清除筛选"
                      onClick={() => {
                        setRecordKeyword('');
                        setRecordSubject('');
                        setRecordRange('all');
                      }}
                    />
                  )}
                </Stack>
                <Dropdown
                  label="要申诉的积分记录"
                  required
                  placeholder={filteredRecords.length === 0 ? '没有符合条件的记录' : '选择一条记录'}
                  options={recordOptions}
                  selectedKey={recordId ?? undefined}
                  onChange={(_e, option) => setRecordId(Number(option?.key) || null)}
                  styles={{ root: { maxWidth: 560 } }}
                />
                <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                  共 {myRecords.length} 条积分记录
                  {filteredRecords.length !== myRecords.length ? `，筛选后剩 ${filteredRecords.length} 条` : ''}
                  ；标着「（历史存档）」的是上周及更早的记录。
                </Text>
              </Stack>
            )}
            <TextField
              label="内容"
              multiline
              rows={5}
              value={content}
              onChange={(_e, value) => setContent(value ?? '')}
              placeholder={
                kind === 'appeal'
                  ? '例如：周三的数学课我没有说话，但被扣了 2 分，能不能帮我看看？'
                  : '例如：希望值日安排能导出成图片，方便发到群里'
              }
              description={kind === 'appeal' ? '积分申诉需要实名，方便老师核对' : '最多 600 字'}
            />
            {kind !== 'appeal' && (
              <Checkbox
                label="匿名提交（不显示我的名字）"
                checked={anonymous}
                onChange={(_e, checked) => setAnonymous(Boolean(checked))}
              />
            )}
            <Stack horizontal tokens={{ childrenGap: 10 }}>
              <PrimaryButton
                text={submitting ? '提交中…' : '提交反馈'}
                disabled={submitting}
                onClick={() => void handleSubmit()}
              />
              <DefaultButton text="清空" onClick={() => setContent('')} />
            </Stack>
            <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>
              {user?.name ? `当前身份：${user.name}` : ''}
            </Text>
          </Stack>
        </PivotItem>

        <PivotItem headerText={`我的反馈（${mine.length}）`}>
          <Stack tokens={{ childrenGap: 12, padding: '16px 0' }}>
            {mine.length === 0 ? (
              <Text styles={{ root: { color: '#605e5c' } }}>还没有提交过反馈</Text>
            ) : (
              <>
                {/* 2026-09-30（站长第 10 条）：和「管理反馈」一样的一套筛选，
                    做在学生自己这栏上 —— 搜自己提交过的申诉（按 时间 / 科目 / 积分员 / 关键词）
                    注：「科目 / 积分员」只对积分申诉有值，意见 / 问题反馈这两项是空的。 */}
                <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 12 }}>
                  <Dropdown
                    label="时间"
                    options={RANGE_OPTIONS}
                    selectedKey={myRange}
                    onChange={(_e, option) => setMyRange(String(option?.key ?? 'all'))}
                    styles={{ root: { width: 140 } }}
                  />
                  <Dropdown
                    label="科目"
                    options={[{ key: '', text: '全部科目' }, ...mySubjectOptions.map((s) => ({ key: s, text: s }))]}
                    selectedKey={mySubject}
                    onChange={(_e, option) => setMySubject(String(option?.key ?? ''))}
                    styles={{ root: { width: 150 } }}
                  />
                  <Dropdown
                    label="积分员"
                    options={[{ key: '', text: '全部积分员' }, ...myOperatorOptions.map((s) => ({ key: s, text: s }))]}
                    selectedKey={myOperator}
                    onChange={(_e, option) => setMyOperator(String(option?.key ?? ''))}
                    styles={{ root: { width: 150 } }}
                  />
                  <FilterSearchBox
                    label="关键词"
                    placeholder="内容 / 科目 / 回复"
                    value={myKeyword}
                    onChange={setMyKeyword}
                  />
                  {(myKeyword || mySubject || myOperator || myRange !== 'all') && (
                    <DefaultButton
                      text="清除筛选"
                      onClick={() => {
                        setMyKeyword('');
                        setMySubject('');
                        setMyOperator('');
                        setMyRange('all');
                      }}
                    />
                  )}
                </Stack>
                <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                  共 {filteredMine.length} 条
                  {myKeyword || mySubject || myOperator || myRange !== 'all' ? '（已按条件筛选）' : ''}
                </Text>
                {filteredMine.length === 0 ? (
                  <Text styles={{ root: { color: '#605e5c' } }}>没有符合条件的记录，换个条件试试</Text>
                ) : (
                  filteredMine.map((item) => renderItem(item, false))
                )}
              </>
            )}
          </Stack>
        </PivotItem>

        {canManageFeedback && (
          <PivotItem headerText={`管理反馈（待处理 ${pending}）`}>
            <Stack tokens={{ childrenGap: 12, padding: '16px 0' }}>
              <Dropdown
                label="筛选"
                options={STATUS_FILTER}
                selectedKey={statusFilter}
                onChange={(_e, option) => setStatusFilter(String(option?.key ?? ''))}
                styles={{ root: { maxWidth: 220 } }}
              />
              {/* 2026-09-29（站长补充）：只有积分权限的人进来只看得到申诉，先说明一下 */}
              {!canFeedback && canScoreAppeal && (
                <MessageBar messageBarType={MessageBarType.info}>
                  你只有「积分」权限：这里只显示积分申诉；其它运维反馈只有超级管理员能看到。
                </MessageBar>
              )}
              {/* 2026-09-29（站长第 3 条）：按 时间 / 科目 / 积分员 / 关键词 筛 */}
              <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 12 }}>
                <Dropdown
                  label="时间"
                  options={RANGE_OPTIONS}
                  selectedKey={fbRange}
                  onChange={(_e, option) => setFbRange(String(option?.key ?? 'all'))}
                  styles={{ root: { width: 140 } }}
                />
                <Dropdown
                  label="科目"
                  options={[{ key: '', text: '全部科目' }, ...subjectOptions.map((s) => ({ key: s, text: s }))]}
                  selectedKey={fbSubject}
                  onChange={(_e, option) => setFbSubject(String(option?.key ?? ''))}
                  styles={{ root: { width: 150 } }}
                />
                <Dropdown
                  label="积分员"
                  options={[{ key: '', text: '全部积分员' }, ...operatorOptions.map((s) => ({ key: s, text: s }))]}
                  selectedKey={fbOperator}
                  onChange={(_e, option) => setFbOperator(String(option?.key ?? ''))}
                  styles={{ root: { width: 150 } }}
                />
                <FilterSearchBox
                  label="关键词"
                  placeholder="内容 / 姓名 / 回复"
                  value={fbKeyword}
                  onChange={setFbKeyword}
                />
                {(fbKeyword || fbSubject || fbOperator || fbRange !== 'all') && (
                  <DefaultButton
                    text="清除筛选"
                    onClick={() => {
                      setFbKeyword('');
                      setFbSubject('');
                      setFbOperator('');
                      setFbRange('all');
                    }}
                  />
                )}
              </Stack>
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                共 {filteredAll.length} 条
                {fbKeyword || fbSubject || fbOperator || fbRange !== 'all' ? '（已按条件筛选）' : ''}
              </Text>
              {filteredAll.length === 0 ? (
                <Text styles={{ root: { color: '#605e5c' } }}>这里还没有反馈</Text>
              ) : (
                filteredAll.map((item) => renderItem(item, true))
              )}
            </Stack>
          </PivotItem>
        )}
      </Pivot>
    </Stack>
  );
};

export default Feedback;
