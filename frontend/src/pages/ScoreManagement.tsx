import { CN_DATE_PICKER_STRINGS, CN_DATE_PLACEHOLDER, formatDateCN } from '../utils/dateStrings';
import {
  Checkbox,
  DatePicker,
  DefaultButton,
  Dropdown,
  IColumn,
  IDropdownOption,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  SearchBox,
  Separator,
  Stack,
  Text,
  Toggle,
} from '@fluentui/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import * as scoreService from '../services/scoreService';
import * as groupService from '../services/groupService';
import { alertDialog, confirmDialog } from '../utils/confirmDialog';
import { getErrorMessage } from '../services/api';
import ScoreForm from '../components/ScoreForm';
import BatchScoreForm from '../components/BatchScoreForm';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import ResponsiveList from '../components/ResponsiveList';
import FilterSearchBox from '../components/FilterSearchBox';
import ScoreBadge from '../components/ScoreBadge';
import Avatar from '../components/Avatar';
import { useAuth } from '../hooks/useAuth';
import { useRealtimeVersion } from '../hooks/useNotification';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { DEFAULT_PAGE_SIZE, SUBJECT_OPTIONS } from '../utils/constants';
import { formatDateTime, formatDate } from '../utils/format';
import type { Group, ScoreRecord, SettlementSettings, TeacherSubject } from '../types';

/** 不可变地把日期调整到当天 00:00 / 23:59:59 */
const startOfDay = (date: Date): string => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
};

const endOfDay = (date: Date): string => {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
};

const ScoreManagement = () => {
  // 加减分要求「积分管理」权限
  const { canScore: isSuperAdmin } = useAuth();
  const version = useRealtimeVersion();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [records, setRecords] = useState<ScoreRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [subject, setSubject] = useState<TeacherSubject | null>(null);
  const [from, setFrom] = useState<Date | null>(null);
  const [to, setTo] = useState<Date | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  /** 批量加减分（一次给多位同学记同一条事由） */
  const [batchOpen, setBatchOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  /** 搜索学生（姓名 / 昵称 / 学号），2026-09-23 新增 */
  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebouncedValue(keyword, 350);
  /** 勾选中的记录 id（批量撤销用，2026-09-23 新增） */
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  /** 结算设置：自动结算开关 + 本周是否已取消（2026-09-23 新增） */
  const [settlement, setSettlement] = useState<SettlementSettings | null>(null);
  const [savingSettlement, setSavingSettlement] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSettlement = useCallback(async () => {
    try {
      setSettlement(await scoreService.fetchSettlementSettings());
    } catch {
      /* 读不到就先不显示这一块，不影响其它功能 */
    }
  }, []);

  useEffect(() => {
    void loadSettlement();
  }, [loadSettlement, version]);

  const changeSettlement = async (payload: { autoSettle?: boolean; skipThisWeek?: boolean }) => {
    setSavingSettlement(true);
    setError(null);
    try {
      const next = await scoreService.updateSettlementSettings(payload);
      setSettlement(next);
      setNotice(
        next.autoSettle
          ? next.thisWeekSkipped
            ? '已打开自动结算，但本周已经取消过：本周不会自动清零。'
            : '已打开自动结算：每周五 23:59:59 自动清零并归档。'
          : '已关闭自动结算：现在只能手动点「立即结算本周积分」。',
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSavingSettlement(false);
    }
  };

  const load = useCallback(async () => {
    try {
      setError(null);
      const [pageData, groupList] = await Promise.all([
        scoreService.fetchScores({
          groupId: groupId ?? undefined,
          subject: subject ?? undefined,
          keyword: debouncedKeyword.trim() || undefined,
          from: from ? startOfDay(from) : undefined,
          to: to ? endOfDay(to) : undefined,
          includeArchived,
          page,
          pageSize: DEFAULT_PAGE_SIZE,
        }),
        groupService.fetchGroups().catch(() => []),
      ]);
      setRecords(pageData.items);
      setTotal(pageData.total);
      setGroups(groupList);
      // 筛选条件变了之后，把已经不在列表里的勾选去掉，避免「看不见却被撤销」
      setSelectedIds((prev) => prev.filter((id) => pageData.items.some((item) => item.id === id)));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [groupId, subject, debouncedKeyword, from, to, includeArchived, page]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const handleDelete = async (item: ScoreRecord) => {
    if (!(await confirmDialog({ title: '撤销这条积分记录', message: `${item.userName} ${item.value > 0 ? '+' : ''}${item.value} 分（${item.reason}）\n\n撤销后本组同学会收到说明。`, confirmText: '撤销', danger: true }))) return;
    try {
      await scoreService.deleteScore(item.id);
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  /** 批量撤销勾选的记录（2026-09-23 新增） */
  const handleBatchDelete = async () => {
    if (selectedIds.length === 0) return;
    if (
      !(await confirmDialog({
        title: '批量撤销积分记录',
        message: `确认撤销勾选的 ${selectedIds.length} 条记录吗？\n\n撤销后相应同学的总分会自动扣回来，本组同学会收到一条汇总说明。${includeArchived ? '\n\n（你当前勾选了「包含历史记录」，历史存档里的记录也可能被撤到。）' : ''}`,
        confirmText: `撤销 ${selectedIds.length} 条`,
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError(null);
    try {
      const result = await scoreService.deleteScoresBatch(selectedIds);
      setNotice(`已撤销 ${result.count} 条积分记录`);
      setSelectedIds([]);
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleSelected = (id: number) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));

  const columns = useMemo<IColumn[]>(
    () => [
      {
        key: 'select',
        name: '',
        minWidth: 36,
        maxWidth: 36,
        onRender: (item: ScoreRecord) => (
          <Checkbox
            checked={selectedIds.includes(item.id)}
            onChange={() => toggleSelected(item.id)}
            ariaLabel={`选择 ${item.userName} 的这条记录`}
            styles={{ root: { marginBottom: 0 } }}
          />
        ),
      },
      { key: 'time', name: '时间', minWidth: 140, maxWidth: 160, isResizable: true, onRender: (item: ScoreRecord) => formatDateTime(item.createdAt) },
      { key: 'user', name: '学生', minWidth: 90, maxWidth: 120, isResizable: true, onRender: (item) => item.userName },
      { key: 'studentId', name: '学号', minWidth: 90, maxWidth: 120, onRender: (item) => item.studentId },
      { key: 'group', name: '小组', minWidth: 70, maxWidth: 100, onRender: (item) => item.groupName },
      { key: 'subject', name: '科目', minWidth: 60, maxWidth: 80, onRender: (item) => item.subjectLabel },
      { key: 'reason', name: '事由', minWidth: 160, maxWidth: 260, isResizable: true, onRender: (item) => item.reason },
      {
        key: 'value',
        name: '分值',
        minWidth: 70,
        maxWidth: 90,
        onRender: (item: ScoreRecord) => <ScoreBadge value={item.value} />,
      },
      { key: 'operator', name: '操作人', minWidth: 80, maxWidth: 110, onRender: (item) => item.operatorName },
      {
        key: 'status',
        name: '状态',
        minWidth: 70,
        maxWidth: 90,
        onRender: (item: ScoreRecord) => (item.archived ? '已归档' : '本周'),
      },
      {
        key: 'actions',
        name: '操作',
        minWidth: 90,
        maxWidth: 110,
        onRender: (item: ScoreRecord) =>
          isSuperAdmin ? (
            <DefaultButton
              text="撤销"
              styles={{ root: { height: 26, minWidth: 0, padding: '0 10px', color: '#a80000' } }}
              onClick={() => void handleDelete(item)}
            />
          ) : (
            <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>
              —
            </Text>
          ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isSuperAdmin, selectedIds],
  );

  const subjectOptions: IDropdownOption[] = [{ key: '', text: '全部科目' }, ...SUBJECT_OPTIONS.map((s) => ({ key: s.key, text: s.text }))];
  const totalPages = Math.max(Math.ceil(total / DEFAULT_PAGE_SIZE), 1);

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}
      {!isSuperAdmin && (
        <MessageBar messageBarType={MessageBarType.info}>
          仅班主任 / 积分员可以加分、减分或撤销记录，你当前为只读模式。
        </MessageBar>
      )}

      <PageHeader title="积分管理">
        {isSuperAdmin && (
          <PrimaryButton text="新增积分" iconProps={{ iconName: 'Add' }} onClick={() => setFormOpen(true)} />
        )}
        {isSuperAdmin && (
          <DefaultButton
            text="批量操作"
            iconProps={{ iconName: 'People' }}
            title="批量加分 / 批量减分：一次给多位同学记同一条事由 / 同一个分值"
            onClick={() => setBatchOpen(true)}
          />
        )}
        <DefaultButton text="刷新" iconProps={{ iconName: 'Refresh' }} onClick={() => void load()} disabled={busy} />
      </PageHeader>

      <Stack className="glass-card" horizontal wrap verticalAlign="end" tokens={{ childrenGap: 12 }}>
        <Dropdown
          label="小组"
          styles={{ root: { width: 180 } }}
          options={[{ key: 0, text: '全部小组' }, ...groups.map((g) => ({ key: g.id, text: g.name }))]}
          selectedKey={groupId ?? 0}
          onChange={(_e, option) => {
            setPage(1);
            setGroupId(option?.key ? Number(option.key) : null);
          }}
        />
        <FilterSearchBox
          label="搜索学生"
          placeholder="姓名 / 学号 / 昵称"
          value={keyword}
          onChange={(text) => {
            setPage(1);
            setKeyword(text);
          }}
          title="输入姓名或学号（例如「同学14」或「9」），下面只留这个人的记录"
        />
        <Dropdown
          label="科目"
          styles={{ root: { width: 160 } }}
          options={subjectOptions}
          selectedKey={subject ?? ''}
          onChange={(_e, option) => {
            setPage(1);
            setSubject(option?.key ? (option.key as TeacherSubject) : null);
          }}
        />
        <DatePicker strings={CN_DATE_PICKER_STRINGS} placeholder={CN_DATE_PLACEHOLDER} formatDate={formatDateCN} label="开始日期" value={from ?? undefined} onSelectDate={(date) => { setPage(1); setFrom(date ?? null); }} styles={{ root: { width: 180 } }} />
        <DatePicker strings={CN_DATE_PICKER_STRINGS} placeholder={CN_DATE_PLACEHOLDER} formatDate={formatDateCN} label="结束日期" value={to ?? undefined} onSelectDate={(date) => { setPage(1); setTo(date ?? null); }} styles={{ root: { width: 180 } }} />
        <Checkbox
          label="包含历史（已归档）记录"
          checked={includeArchived}
          onChange={(_e, checked) => {
            setPage(1);
            setIncludeArchived(Boolean(checked));
          }}
        />
        <DefaultButton
          text="重置筛选"
          onClick={() => {
            setGroupId(null);
            setSubject(null);
            setKeyword('');
            setSelectedIds([]);
            setFrom(null);
            setTo(null);
            setIncludeArchived(false);
            setPage(1);
          }}
        />
      </Stack>

      {loading ? (
        <LoadingSpinner label="正在加载积分明细…" />
      ) : (
        <Stack className="glass-card" styles={{ root: { padding: 16 } }} tokens={{ childrenGap: 10 }}>
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            共 {total} 条记录，当前第 {page}/{totalPages} 页
            {from || to ? ` · 时间范围 ${from ? formatDate(from) : '不限'} ~ ${to ? formatDate(to) : '不限'}` : ''}
          </Text>

          {/* 批量撤销（2026-09-23 新增）：勾选后一次撤掉多条 */}
          {isSuperAdmin && (
            <Stack
              horizontal
              wrap
              verticalAlign="center"
              tokens={{ childrenGap: 10, padding: '6px 0' }}
            >
              <Checkbox
                label="全选本页"
                checked={records.length > 0 && records.every((item) => selectedIds.includes(item.id))}
                onChange={(_e, checked) =>
                  setSelectedIds(checked ? records.map((item) => item.id) : [])
                }
                styles={{ root: { marginBottom: 0 } }}
              />
              <Text styles={{ root: { color: selectedIds.length ? '#0078d4' : '#8a8886' } }}>
                已选 {selectedIds.length} 条
              </Text>
              <PrimaryButton
                text={busy ? '处理中…' : `批量撤销${selectedIds.length ? `（${selectedIds.length}）` : ''}`}
                iconProps={{ iconName: 'Delete' }}
                disabled={busy || selectedIds.length === 0}
                styles={{ root: { background: '#a80000', borderColor: '#a80000' } }}
                onClick={() => void handleBatchDelete()}
              />
              {selectedIds.length > 0 && (
                <DefaultButton text="清空勾选" onClick={() => setSelectedIds([])} />
              )}
              <Text variant="small" styles={{ root: { color: '#8a8886' } }}>
                勾选多条 → 批量撤销（一次最多 200 条）
              </Text>
            </Stack>
          )}
          {/* 2026-09-23：手机上改成一行的卡片，竖屏也能看到分值 / 操作人（以前只有横屏才看得到） */}
          <ResponsiveList
            items={records}
            columns={columns}
            compact
            setKey="score-records"
            renderCard={(item) => (
              <Stack tokens={{ childrenGap: 4 }}>
                <Stack horizontal horizontalAlign="space-between" verticalAlign="center" tokens={{ childrenGap: 8 }}>
                  <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 8 }}>
                    {/* 2026-09-28（站长第 10 条）：积分记录行也显示学生头像 */}
                    <Avatar src={item.userAvatarUrl} name={item.userName} size={30} />
                    {isSuperAdmin && (
                      <Checkbox
                        checked={selectedIds.includes(item.id)}
                        onChange={() => toggleSelected(item.id)}
                        ariaLabel={`选择 ${item.userName} 的这条记录`}
                        styles={{ root: { marginBottom: 0 } }}
                      />
                    )}
                    <Text styles={{ root: { fontWeight: 600 } }}>
                    {item.userName}
                    <Text variant="small" styles={{ root: { color: '#605e5c', fontWeight: 400 } }}>
                      {' '}
                      （学号 {item.studentId}）
                    </Text>
                  </Text>
                  </Stack>
                  <ScoreBadge value={item.value} size="large" />
                </Stack>
                <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                  {formatDateTime(item.createdAt)} · {item.subjectLabel} · {item.groupName}
                </Text>
                <Text>{item.reason}</Text>
                <Stack
                  horizontal
                  horizontalAlign="space-between"
                  verticalAlign="center"
                  tokens={{ childrenGap: 8 }}
                >
                  <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                    操作人：{item.operatorName} · {item.archived ? '已归档' : '本周'}
                  </Text>
                  {isSuperAdmin && (
                    <DefaultButton
                      text="撤销"
                      styles={{ root: { height: 26, minWidth: 0, padding: '0 10px', color: '#a80000' } }}
                      onClick={() => void handleDelete(item)}
                    />
                  )}
                </Stack>
              </Stack>
            )}
          />
          <Stack horizontal horizontalAlign="end" tokens={{ childrenGap: 8 }}>
            <DefaultButton text="上一页" disabled={page <= 1} onClick={() => setPage((p) => Math.max(p - 1, 1))} />
            <DefaultButton text="下一页" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(p + 1, totalPages))} />
          </Stack>
        </Stack>
      )}

      <Separator />

      {notice && (
        <MessageBar messageBarType={MessageBarType.success} onDismiss={() => setNotice(null)}>
          {notice}
        </MessageBar>
      )}

      {/* 积分结算：2026-09-23 起默认手动结算，也可以打开自动 / 按周取消 */}
      <Stack
        className="glass-card"
        tokens={{ childrenGap: 10, padding: 16 }}
      >
        <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
          积分结算
        </Text>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          默认是<strong>手动结算</strong>：想清零存档时点下面的按钮（遇到放假、调休、值周自己选时间最稳）。
          也可以打开自动结算；某周不想自动（例如调休），就点「取消本周自动结算」。
          结算后本周记录转为「已归档」，排行榜存进「历史存档」，仍可随时查。
        </Text>

        <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 16 }}>
          <Toggle
            label="自动结算（每周五 23:59:59）"
            checked={Boolean(settlement?.autoSettle)}
            disabled={!isSuperAdmin || savingSettlement || !settlement}
            onText="开"
            offText="关"
            onChange={(_e, checked) => void changeSettlement({ autoSettle: Boolean(checked) })}
            styles={{ root: { marginBottom: 0 } }}
          />

          {isSuperAdmin && (
            <PrimaryButton
              text={busy ? '结算中…' : '立即结算本周积分'}
              iconProps={{ iconName: 'History' }}
              disabled={busy}
              onClick={async () => {
                if (!(await confirmDialog({ title: '立即结算本周积分', message: '确认立即归档并清零本周积分吗？该操作不可撤销（历史存档里仍可查）。', confirmText: '结算', danger: true }))) return;
                setBusy(true);
                try {
                  const result = await scoreService.triggerWeeklyReset();
                  await alertDialog(`已归档 ${result.archivedCount} 条记录，涉及 ${result.groups} 个小组`, '结算完成');
                  await Promise.all([load(), loadSettlement()]);
                } catch (err) {
                  setError(getErrorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}

          {isSuperAdmin && settlement?.autoSettle && (
            <DefaultButton
              text={settlement.thisWeekSkipped ? '恢复本周自动结算' : '取消本周自动结算'}
              iconProps={{ iconName: settlement.thisWeekSkipped ? 'Undo' : 'Cancel' }}
              disabled={savingSettlement}
              onClick={() => void changeSettlement({ skipThisWeek: !settlement.thisWeekSkipped })}
            />
          )}
        </Stack>
      </Stack>

      <ScoreForm isOpen={formOpen} onDismiss={() => setFormOpen(false)} onSubmitted={() => void load()} />

      {/* 批量操作：勾好一组同学，一次记同一条事由 */}
      <BatchScoreForm isOpen={batchOpen} onDismiss={() => setBatchOpen(false)} onSubmitted={() => void load()} />

      {/* 加减分常用事由改成在「新增积分 / 批量操作」弹窗里点「管理」（2026-09-23：
          这里原本还有一块重复的常用事由管理，页面很长、手机上得滑半天，已移除） */}
    </Stack>
  );
};

export default ScoreManagement;
