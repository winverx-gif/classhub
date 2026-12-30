import {
  Checkbox,
  ComboBox,
  DatePicker,
  DefaultButton,
  Dropdown,
  IComboBoxOption,
  IDropdownOption,
  IconButton,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Separator,
  Stack,
  Text,
  TextField,
} from '@fluentui/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as dutyService from '../services/dutyService';
import * as groupService from '../services/groupService';
import { alertDialog, confirmDialog } from '../utils/confirmDialog';
import { getErrorMessage } from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import Avatar from '../components/Avatar';
import NightShiftPicker from '../components/NightShiftPicker';
import { useAuth } from '../hooks/useAuth';
import { useRealtimeVersion } from '../hooks/useNotification';
import { CN_DATE_PICKER_STRINGS, CN_DATE_PLACEHOLDER, formatDateCN } from '../utils/dateStrings';
import { formatDate } from '../utils/format';
import type { DutyHistoryWeek, DutyOverview, Group } from '../types';
import { buildDutyNoticeText } from '../utils/dutyNotice';

/** 职务候选（也可以自己手打，比如「擦黑板」；2026-09-24 加了「其他」） */
const DUTY_TYPE_PRESETS = ['扫地', '拖地', '抹面', '擦黑板', '倒垃圾', '其他'];

const pad2 = (value: number) => String(value).padStart(2, '0');
const localDateKey = (date: Date) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
/** 某天所在周的周一（本地时间 00:00） */
const mondayOf = (input: Date): Date => {
  const date = new Date(input);
  date.setHours(0, 0, 0, 0);
  const day = date.getDay(); // 0=周日
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
};

/** 往后 / 往前推 N 天 */
const addDays = (input: Date, days: number): Date => {
  const date = new Date(input);
  date.setDate(date.getDate() + days);
  return date;
};

/** 晚留选项：一、二 / 三、四 / 五 / 六 / 日（后三个用来应对调休） */

/** 编辑中的一行 */
interface Row {
  key: string;
  name: string;
  dutyType: string;
  nightShift: string;
}

let rowSeq = 0;
const newRow = (partial: Partial<Omit<Row, 'key'>> = {}): Row => ({
  key: `row-${++rowSeq}`,
  name: partial.name ?? '',
  dutyType: partial.dutyType ?? '',
  nightShift: partial.nightShift ?? '',
});

const DutySchedule = () => {
  // 本页所有编辑操作都要求「值日安排」权限
  const { canDuty: canEdit, user } = useAuth();
  const version = useRealtimeVersion();

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  /** 本学期开始日期（2026-09-24 新增）：用来算「第几周」 */
  const [semester, setSemester] = useState<{ startDate: string; weekNumber: number } | null>(null);
  const [semesterDraft, setSemesterDraft] = useState<Date | null>(null);
  const [savingSemester, setSavingSemester] = useState(false);

  /**
   * 2026-12-25：周末默认编辑「下周」的值日，避免周日刚排好、周一 00:00 变成「未安排」。
   * 2026-12-27：增加手动周次选择 —— 周末可以切回「上周」，撤销刚结束那一周的值日；
   * 排班仍按所选周精确保存，首页等旧调用不改。
   */
  const today = useMemo(() => new Date(), []);
  const currentWeekStart = useMemo(() => mondayOf(today), [today]);
  const isWeekend = today.getDay() === 0 || today.getDay() === 6;
  const defaultTargetWeekStart = useMemo(
    () => localDateKey(addDays(currentWeekStart, isWeekend ? 7 : 0)),
    [currentWeekStart, isWeekend],
  );
  const [targetWeekStart, setTargetWeekStart] = useState(defaultTargetWeekStart);
  /**
   * 周次选项：
   *   周末：上周（刚结束的学校周）/ 下周（默认）；
   *   工作日：上周 / 本周（默认）/ 下周。
   * 这样周末也能选回第 17 周并撤销，不用被“周末只能排下周”挡住。
   */
  const targetWeekOptions = useMemo<IDropdownOption[]>(() => {
    const offsets = isWeekend ? [0, 7] : [-7, 0, 7];
    return offsets.map((offset) => {
      const monday = addDays(currentWeekStart, offset);
      const sunday = addDays(monday, 6);
      const relative = isWeekend
        ? offset === 0 ? '上周' : '下周'
        : offset < 0 ? '上周' : offset === 0 ? '本周' : '下周';
      const weekNumber = semester ? semester.weekNumber + offset / 7 : null;
      const range = `${monday.getMonth() + 1}/${monday.getDate()}–${sunday.getMonth() + 1}/${sunday.getDate()}`;
      return {
        key: localDateKey(monday),
        text: weekNumber ? `${relative} · 第 ${weekNumber} 周（${range}）` : `${relative}（${range}）`,
      };
    });
  }, [currentWeekStart, isWeekend, semester]);
  const targetOffsetDays = useMemo(() => {
    const targetMonday = new Date(`${targetWeekStart}T00:00:00`);
    return Math.round((targetMonday.getTime() - currentWeekStart.getTime()) / 86400000);
  }, [targetWeekStart, currentWeekStart]);
  const isNextWeek = targetOffsetDays > 0;
  const weekWord = (() => {
    if (targetOffsetDays < 0) return '上周';
    if (targetOffsetDays > 0) return '下周';
    return isWeekend ? '上周' : '本周';
  })();

  useEffect(() => {
    dutyService
      .fetchSemester()
      .then((data) => {
        setSemester(data);
        setSemesterDraft(new Date(`${data.startDate}T00:00:00`));
      })
      .catch(() => {
        /* 读不到就先不显示 */
      });
  }, []);

  const handleSaveSemester = async () => {
    if (!semesterDraft) return;
    setSavingSemester(true);
    setError(null);
    const toIso = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    try {
      const data = await dutyService.updateSemester(toIso(semesterDraft));
      setSemester(data);
      setSuccess(`本学期开始日期已更新为 ${formatDateCN(new Date(`${data.startDate}T00:00:00`))}（现在是第 ${data.weekNumber} 周）`);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSavingSemester(false);
    }
  };
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [groups, setGroups] = useState<Group[]>([]);
  const [overview, setOverview] = useState<DutyOverview | null>(null);
  const [history, setHistory] = useState<DutyHistoryWeek[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);

  const [indoor, setIndoor] = useState<Row[]>([]);
  const [outdoor, setOutdoor] = useState<Row[]>([]);
  const [notice, setNotice] = useState('');
  const [publish, setPublish] = useState(true);

  const fillRows = (data: DutyOverview) => {
    setIndoor(
      data.indoor.length > 0
        ? data.indoor.map((a) => newRow({ name: a.memberName, dutyType: a.dutyType ?? '', nightShift: a.nightShift ?? '' }))
        : [],
    );
    setOutdoor(
      data.outdoor.length > 0
        ? data.outdoor.map((a) => newRow({ name: a.memberName, dutyType: a.dutyType ?? '', nightShift: a.nightShift ?? '' }))
        : [],
    );
    setNotice(data.notice ?? '');
  };

  /**
   * 把一条历史值日安排套进编辑区（2026-10-16 新增）。
   * 只填室内 / 室外名单（含职务、晚留），不动「说明文字」——历史条目里本来也没有。
   */
  const applyHistoryRows = (week: DutyHistoryWeek) => {
    setIndoor(
      week.indoor.map((a) => newRow({ name: a.memberName, dutyType: a.dutyType ?? '', nightShift: a.nightShift ?? '' })),
    );
    setOutdoor(
      week.outdoor.map((a) => newRow({ name: a.memberName, dutyType: a.dutyType ?? '', nightShift: a.nightShift ?? '' })),
    );
    setSuccess(
      `已把「${formatDate(week.startDate)}（第 ${week.weekNumber} 周 · ${week.groupName}）」的排班填进编辑区，检查后点保存即可`,
    );
  };

  /** 套用前如果小组不一样，先切组；等那一组的数据回来（见下面的 effect）再填 */
  const pendingApplyRef = useRef<DutyHistoryWeek | null>(null);
  const handleApplyHistory = (week: DutyHistoryWeek) => {
    if (week.groupId !== selectedGroupId) {
      pendingApplyRef.current = week;
      setSelectedGroupId(week.groupId);
    } else {
      applyHistoryRows(week);
    }
  };

  const load = useCallback(
    async (groupId?: number | null) => {
      try {
        setError(null);
        const [groupList, current, historyList] = await Promise.all([
          groupService.fetchGroups(),
          dutyService.fetchCurrentDuty(groupId ?? undefined, targetWeekStart),
          dutyService.fetchDutyHistory(8).catch(() => []),
        ]);
        setGroups(groupList);
        setOverview(current);
        setHistory(historyList);
        // 2026-10-19：以前默认选中小组列表的第一个组，光看页面就像「本周已经安排给这一组」了。
        // 现在默认选「本周记录里的组」；本周没安排就不选（下拉框显示「请选择小组」），
        // 避免再出现「没安排却显示某个组」的错觉。
        setSelectedGroupId((prev) => groupId ?? prev ?? current.dutyGroupId ?? null);
        fillRows(current);
      } catch (err) {
        setError(getErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [targetWeekStart],
  );

  useEffect(() => {
    void load(selectedGroupId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, targetWeekStart]);

  // 切换小组时重新拉取该组本周的排班
  useEffect(() => {
    if (selectedGroupId === null) return;
    void dutyService
      .fetchCurrentDuty(selectedGroupId, targetWeekStart)
      .then((data) => {
        setOverview(data);
        // 如果是「套用历史安排」顺带切过来的组，就用历史那一套名单，别被本周的空排班盖掉
        const pending = pendingApplyRef.current;
        if (pending && pending.groupId === selectedGroupId) {
          pendingApplyRef.current = null;
          applyHistoryRows(pending);
        } else {
          fillRows(data);
        }
      })
      .catch((err) => setError(getErrorMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGroupId, targetWeekStart]);

  /** 本页已经排上职务的同学（室内 + 室外）：同一人不再重复出现在候选里（2026-09-24） */
  const memberOptions = useMemo<IComboBoxOption[]>(
    () => (overview?.members ?? []).map((m) => ({ key: m.id, text: m.name })),
    [overview],
  );

  /** 本页已经排上职务的同学（室内 + 室外）：同一人不再重复出现在候选里（2026-09-24） */
  const usedNames = useMemo(
    () => new Set([...indoor, ...outdoor].map((row) => row.name.trim()).filter(Boolean)),
    [indoor, outdoor],
  );
  const dutyTypeOptions = useMemo<IComboBoxOption[]>(
    () => DUTY_TYPE_PRESETS.map((t) => ({ key: t, text: t })),
    [],
  );
  const groupLabel = overview?.groupLabel || overview?.groupName || '本组';

  const updateRow = (which: 'indoor' | 'outdoor', key: string, patch: Partial<Row>) => {
    const setter = which === 'indoor' ? setIndoor : setOutdoor;
    setter((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const removeRow = (which: 'indoor' | 'outdoor', key: string) => {
    const setter = which === 'indoor' ? setIndoor : setOutdoor;
    setter((prev) => prev.filter((r) => r.key !== key));
  };

  const handleSave = async (alsoPublish: boolean) => {
    if (!selectedGroupId) {
      setError(`请先选择${weekWord}值日小组`);
      return;
    }
    const toInput = (r: Row) => ({
      memberName: r.name.trim(),
      dutyType: r.dutyType.trim() || null,
      nightShift: r.nightShift || null,
    });
    const cleanIndoor = indoor.filter((r) => r.name.trim()).map(toInput);
    const cleanOutdoor = outdoor.filter((r) => r.name.trim()).map(toInput);

    if (cleanIndoor.length === 0 && cleanOutdoor.length === 0) {
      setError('请至少填写一个值日人员');
      return;
    }

    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await dutyService.saveAssignments({
        groupId: selectedGroupId,
        startDate: targetWeekStart,
        indoor: cleanIndoor,
        outdoor: cleanOutdoor,
        notice,
        publishAnnouncement: alsoPublish,
      });
      setOverview(result);
      setSuccess(alsoPublish ? '已保存，并发布了值日公告（全班会收到通知）' : '已保存');
      const historyList = await dutyService.fetchDutyHistory(8).catch(() => []);
      setHistory(historyList);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyGroup = async () => {
    if (!selectedGroupId) return;
    if (!(await confirmDialog({ title: `设为${weekWord}值日小组`, message: '系统会把组内同学先填进「室内」，并发布值日公告。', confirmText: '确定' }))) return;
    setBusy(true);
    setError(null);
    try {
      const result = await dutyService.applyDutyGroup(selectedGroupId, targetWeekStart);
      setSuccess(`已设定${weekWord}值日小组：${result.groupName}，值日公告已发布`);
      await load(selectedGroupId);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  /** 撤销当前编辑周的值日 = 直接删除：值日小组 / 排班 / 值日公告一起删掉 */
  const handleUndoRotation = async () => {
    if (
      !(await confirmDialog({
        title: `撤销${weekWord}值日（删除）`,
        message:
          `会把${weekWord}的值日**整个删掉**：\n` +
          `· ${weekWord}值日小组记录（首页变回「未安排」）\n` +
          `· ${weekWord}排班明细（每人一行）\n` +
          `· ${weekWord}的值日公告\n\n` +
          `作业、积分、其它公告都不受影响。删了可以重新「设为${weekWord}值日小组」。`,
        confirmText: '确认删除',
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await dutyService.undoRotation(targetWeekStart);
      setSuccess(
        `已撤销${weekWord}值日：删除了 ${result.removedRecords} 条值日小组记录、${result.removedAssignments} 条排班、${result.removedAnnouncements} 条值日公告`,
      );
      await load(null);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  /**
   * 删除一条历史值日安排（2026-10-16 新增）。
   * 只删排班明细；那一周的值日公告不动。
   */
  const handleDeleteHistory = async (week: DutyHistoryWeek) => {
    if (
      !(await confirmDialog({
        title: '删除这条历史值日安排',
        message:
          `将删除「${formatDate(week.startDate)}（第 ${week.weekNumber} 周 · ${week.groupName}）」的排班明细，这条历史就不再显示。\n\n` +
          '· 那一周的值日公告**不会删**（要删请去「公告栏」）；\n' +
          '· 删除后不可恢复。',
        confirmText: '删除',
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await dutyService.deleteDutyHistory(week.groupId, week.startDate);
      setSuccess(`已删除这条历史值日安排（${result.removedAssignments} 条排班）`);
      setHistory(await dutyService.fetchDutyHistory(8).catch(() => []));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const previewText = buildDutyNoticeText(groupLabel, indoor, outdoor, notice);

  if (loading) return <LoadingSpinner label="正在加载值日安排…" />;

  /** 历史值日安排（2026-10-16 起：只给能编辑值日的人看，学生看不到） */
  const historySection = (
    <Stack className="glass-card" tokens={{ childrenGap: 12, padding: 16 }}>
      <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
        历史值日安排
      </Text>
      {history.length === 0 && <Text styles={{ root: { color: '#605e5c' } }}>暂无历史记录</Text>}
      {history.map((week) => (
        <Stack key={`${week.startDate}-${week.groupId}`} tokens={{ childrenGap: 4 }}>
          <Stack horizontal horizontalAlign="space-between" verticalAlign="center" wrap tokens={{ childrenGap: 8 }}>
            <Text styles={{ root: { fontWeight: 600 } }}>
              {formatDate(week.startDate)}（第 {week.weekNumber} 周 · {week.groupName}）
            </Text>
            {canEdit && (
              <Stack horizontal tokens={{ childrenGap: 8 }}>
                <DefaultButton
                  text={`套用到${weekWord}`}
                  iconProps={{ iconName: 'Download' }}
                  title="把这一周的排班（人 + 职务 + 晚留）填进上面的编辑区，检查后自己点保存"
                  disabled={busy}
                  onClick={() => handleApplyHistory(week)}
                />
                <DefaultButton
                  text="删除"
                  iconProps={{ iconName: 'Delete' }}
                  title="只删这条历史的排班明细；那一周的值日公告不动"
                  disabled={busy}
                  styles={{ root: { color: '#a80000', borderColor: '#a80000' } }}
                  onClick={() => void handleDeleteHistory(week)}
                />
              </Stack>
            )}
          </Stack>
          <div style={{ whiteSpace: 'pre-wrap', color: '#605e5c', fontSize: 13, lineHeight: '20px' }}>
            {week.text}
          </div>
          <Separator />
        </Stack>
      ))}
    </Stack>
  );

  /**
   * 没有「值日安排」权限的人（学生 / 积分员 / 课代表…）：
   * 这一页本质是「排值日」的编辑工具，2026-10-16 站长定：
   * 菜单对无权限的人隐藏，直接敲 URL 进来也只给一句提示，
   * 不再展示跟首页 / 公告重复的只读内容。
   */
  if (!canEdit) {
    return (
      <Stack tokens={{ childrenGap: 16 }}>
        <MessageBar messageBarType={MessageBarType.info}>
          你没有权限看这一页：「值日安排」只有被授予&quot;值日安排&quot;权限的人才能打开。想知道本周谁值日，去「首页概览」或「公告」里的「本周值日安排」看就行。
        </MessageBar>
      </Stack>
    );
  }

  const renderRows = (which: 'indoor' | 'outdoor', rows: Row[]) => (
    <Stack tokens={{ childrenGap: 8 }}>
      {rows.map((row) => (
        <Stack key={row.key} horizontal wrap verticalAlign="end" tokens={{ childrenGap: 8 }}>
          <ComboBox
            allowFreeform
            autoComplete="on"
            placeholder="姓名"
            // 2026-09-24：同一位同学只能占一个职务 —— 已经被其他行用掉的人不再出现在候选里
            options={memberOptions.filter(
              (option) => option.text === row.name || !usedNames.has(option.text),
            )}
            text={row.name}
            disabled={!canEdit}
            styles={{ root: { width: 150 } }}
            onChange={(_e, _o, _i, value) => updateRow(which, row.key, { name: value ?? '' })}
          />
          {which === 'indoor' && (
            <ComboBox
              allowFreeform
              autoComplete="on"
              placeholder="职务（扫地 / 拖地 / 抹面）"
              options={dutyTypeOptions}
              text={row.dutyType}
              disabled={!canEdit}
              styles={{ root: { width: 200 } }}
              onChange={(_e, _o, _i, value) => updateRow(which, row.key, { dutyType: value ?? '' })}
            />
          )}
          {/* 2026-09-24：晚留改成「日历式多选」—— 周一~周日随便勾，显示成「一、二、五晚留」 */}
          <NightShiftPicker
            value={row.nightShift}
            disabled={!canEdit}
            label={row.name || undefined}
            onChange={(value) => updateRow(which, row.key, { nightShift: value })}
          />
          {canEdit && (
            <IconButton
              iconProps={{ iconName: 'Delete' }}
              title="删除这一行"
              ariaLabel="删除这一行"
              onClick={() => removeRow(which, row.key)}
            />
          )}
        </Stack>
      ))}
      {rows.length === 0 && (
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          还没有人，点下面的「＋ 添加一行」
        </Text>
      )}
    </Stack>
  );

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}
      {success && (
        <MessageBar messageBarType={MessageBarType.success} onDismiss={() => setSuccess(null)}>
          {success}
        </MessageBar>
      )}
      {isWeekend && isNextWeek && (
        <MessageBar messageBarType={MessageBarType.info}>
          今天是周末：当前编辑的是<strong>下周</strong>的值日安排（目标周从 {targetWeekStart} 开始），保存后周一 00:00 会直接接上，不会变成「未安排」。
        </MessageBar>
      )}
      {isWeekend && targetOffsetDays === 0 && (
        <MessageBar messageBarType={MessageBarType.info}>
          今天是周末：当前查看的是<strong>上周</strong>的值日（目标周从 {targetWeekStart} 开始）；要撤销它，点下面的「撤销上周值日」。
        </MessageBar>
      )}

      <Stack horizontal horizontalAlign="space-between" verticalAlign="center" wrap tokens={{ childrenGap: 12 }}>
        <Stack tokens={{ childrenGap: 2 }}>
          <Text variant="xLarge" styles={{ root: { fontWeight: 700 } }}>
            值日安排
          </Text>
          {/* 2026-09-24：删掉「本周起算日期 · 第 N 周」（原因同上），只留我所在小组 */}
          {user?.groupName && (
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              我所在小组：{user.groupName}
            </Text>
          )}
          {/* 2026-10-19：只看「本周真实记录」，不能拿下拉框选中的组冒充 */}
          <Text
            variant="small"
            styles={{ root: { color: overview?.hasDuty ? '#107c10' : '#a80000', fontWeight: 600 } }}
          >
            {weekWord}值日小组：
            {overview?.hasDuty
              ? overview.dutyGroupLabel || overview.dutyGroupName
              : `未安排（在右边选一个小组，点「设为${weekWord}值日小组」）`}
          </Text>
          {/* 本学期开始日期（2026-09-24 新增） */}
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            本学期开始：{semester ? formatDateCN(new Date(`${semester.startDate}T00:00:00`)) : '—'}
            {semester ? ` · 现在是第 ${semester.weekNumber} 周` : ''}
          </Text>
        </Stack>
        <Stack horizontal verticalAlign="end" tokens={{ childrenGap: 8 }} wrap>
          <Dropdown
            label="编辑周次"
            title="周末想撤销上一周的值日，先切到这里"
            styles={{ root: { width: 250 } }}
            options={targetWeekOptions}
            selectedKey={targetWeekStart}
            disabled={busy}
            onChange={(_e, option) => {
              if (!option) return;
              setTargetWeekStart(String(option.key));
              setSelectedGroupId(null);
              setSuccess(null);
              setError(null);
            }}
          />
          <Dropdown
            label={`${weekWord}值日小组`}
            styles={{ root: { width: 200 } }}
            options={groups.map((g) => ({ key: g.id, text: g.name }))}
            selectedKey={selectedGroupId ?? undefined}
            placeholder="请选择小组"
            onChange={(_e, option) => setSelectedGroupId(option ? Number(option.key) : null)}
          />
          {canEdit && (
            <PrimaryButton text={`设为${weekWord}值日小组`} disabled={busy} onClick={() => void handleApplyGroup()} />
          )}
          {canEdit && (
            <DefaultButton
              text={`撤销${weekWord}值日`}
              iconProps={{ iconName: 'Delete' }}
              disabled={busy}
              title={`把${weekWord}的值日整个删掉：值日小组、排班明细、值日公告都删除`}
              onClick={() => void handleUndoRotation()}
            />
          )}
          {canEdit && (
            <>
              <DatePicker
                label="修改学期开始"
                value={semesterDraft ?? undefined}
                strings={CN_DATE_PICKER_STRINGS}
                placeholder={CN_DATE_PLACEHOLDER}
                formatDate={formatDateCN}
                onSelectDate={(date) => setSemesterDraft(date ?? null)}
                styles={{ root: { width: 170 } }}
              />
              <DefaultButton
                text={savingSemester ? '保存中…' : '保存学期开始'}
                disabled={savingSemester || !semesterDraft}
                title="改完点这里：首页和值日页的周次会按这个日期算"
                onClick={() => void handleSaveSemester()}
              />
            </>
          )}
          <DefaultButton text="刷新" iconProps={{ iconName: 'Refresh' }} onClick={() => void load(selectedGroupId)} />
        </Stack>
      </Stack>

      {/* 预览：老师/同学看到的就是这个样子 */}
      <Stack
        tokens={{ childrenGap: 8, padding: 16 }}
        className="glass-card"
        styles={{ root: { borderLeft: '5px solid var(--accent)' } }}
      >
        <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
          值日公告预览
        </Text>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          保存时发布出去的就是下面这段内容（点「保存并发布值日公告」后，全班都会收到）
        </Text>
        {/* 2026-10-19：本周还是空的 / 正在编辑另一个组时，先说清楚预览里的是谁 */}
        {!overview?.hasDuty && (
          <Text variant="small" styles={{ root: { color: '#a80000' } }}>
            {weekWord}还没有值日小组：下面是「{groupLabel}」的预览，点「设为{weekWord}值日小组」或保存后才会变成{weekWord}安排。
          </Text>
        )}
        {overview?.hasDuty && overview.dutyGroupId !== selectedGroupId && (
          <Text variant="small" styles={{ root: { color: '#8a6d3b' } }}>
            {weekWord}值日小组是「{overview.dutyGroupLabel}」；你现在编辑的是「{groupLabel}」，保存后才会接替。
          </Text>
        )}
        <div
          style={{
            whiteSpace: 'pre-wrap',
            background: '#f5faff',
            borderRadius: 6,
            padding: '12px 16px',
            lineHeight: '24px',
            fontSize: 14,
          }}
        >
          {previewText}
        </div>
      </Stack>

      {/* 编辑区 */}
      <Stack className="glass-card" tokens={{ childrenGap: 16, padding: 16 }}>
        {!canEdit && (
          <MessageBar messageBarType={MessageBarType.info}>仅班主任可以编辑值日安排，你当前为查看模式。</MessageBar>
        )}

        <Stack horizontal horizontalAlign="space-between" verticalAlign="center" wrap tokens={{ childrenGap: 8 }}>
          <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
            室内值日（{indoor.length} 人）
          </Text>
          {canEdit && (
            <Stack horizontal tokens={{ childrenGap: 8 }}>
              <DefaultButton
                text="把本组同学全部填入"
                onClick={() => setIndoor((overview?.members ?? []).map((m) => newRow({ name: m.name })))}
              />
              <DefaultButton text="＋ 添加一行" onClick={() => setIndoor((prev) => [...prev, newRow()])} />
            </Stack>
          )}
        </Stack>
        {renderRows('indoor', indoor)}

        <Separator />

        <Stack horizontal horizontalAlign="space-between" verticalAlign="center" wrap tokens={{ childrenGap: 8 }}>
          <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
            室外值日（{outdoor.length} 人）
          </Text>
          {canEdit && (
            <DefaultButton text="＋ 添加一行" onClick={() => setOutdoor((prev) => [...prev, newRow()])} />
          )}
        </Stack>
        {renderRows('outdoor', outdoor)}

        <Separator />

        <Stack tokens={{ childrenGap: 6 }}>
          <TextField
            label="说明文字（每行一句，会加在值日安排最后）"
            multiline
            rows={3}
            value={notice}
            disabled={!canEdit}
            onChange={(_e, v) => setNotice(v ?? '')}
          />
          {canEdit && (
            <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 8 }}>
              <DefaultButton
                text="用推荐说明文字"
                iconProps={{ iconName: 'TextDocument' }}
                onClick={() => setNotice(overview?.noticeDefault ?? '')}
              />
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                推荐内容：上午七点到校 / 下午两点到校 / 注意：上午上操时以及上午放学也要值日，由组内协调。
              </Text>
            </Stack>
          )}
        </Stack>

        {canEdit && (
          <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 16 }}>
            <Checkbox
              label="保存时同时发布值日公告（全班通知）"
              checked={publish}
              onChange={(_e, c) => setPublish(Boolean(c))}
            />
            <PrimaryButton
              text={busy ? '保存中…' : '保存并发布值日公告'}
              disabled={busy}
              onClick={() => void handleSave(publish)}
            />
            <DefaultButton text="只保存，不发公告" disabled={busy} onClick={() => void handleSave(false)} />
          </Stack>
        )}
      </Stack>

      {/* 历史 */}
      {historySection}
    </Stack>
  );
};

export default DutySchedule;
