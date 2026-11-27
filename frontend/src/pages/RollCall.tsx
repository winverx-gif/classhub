import {
  Checkbox,
  DefaultButton,
  Dropdown,
  IDropdownOption,
  MessageBar,
  MessageBarType,
  Dialog,
  DialogFooter,
  DialogType,
  PrimaryButton,
  Separator,
  Stack,
  Text,
} from '@fluentui/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as groupService from '../services/groupService';
import { getErrorMessage } from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import Avatar from '../components/Avatar';
import FilterSearchBox from '../components/FilterSearchBox';
import { matchStudentQuery } from '../utils/studentSearch';
import ScoreForm from '../components/ScoreForm';
import { useAuth } from '../hooks/useAuth';

interface Candidate {
  id: number;
  name: string;
  studentId: string;
  groupId: number | null;
  groupName: string | null;
  /** 头像地址（2026-09-28 第 11 条起，抽中后也要显示头像） */
  avatarUrl?: string | null;
}

const PICKED_KEY = 'class-manager-rollcall-picked';
/** 2026-09-28（站长第 11 条）：自选的抽取范围（只抽勾选的这几位同学），同样存浏览器里 */
const MANUAL_KEY = 'class-manager-rollcall-manual';

const RollCall = () => {
  // 2026-09：随机点名只给「随机点名」权限的人用（默认＝超级管理员）
  const { canScore: isSuperAdmin, hasCap } = useAuth();
  const allowed = hasCap('rollcall:use');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [scopeGroupId, setScopeGroupId] = useState<number | null>(null);
  const [noRepeat, setNoRepeat] = useState(true);
  const [pickedIds, setPickedIds] = useState<number[]>(() => {
    try {
      const raw = window.localStorage.getItem(PICKED_KEY);
      const parsed = raw ? (JSON.parse(raw) as number[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [rolling, setRolling] = useState(false);
  const [display, setDisplay] = useState('按空格键开始');
  const [displayCandidate, setDisplayCandidate] = useState<Candidate | null>(null);
  const [result, setResult] = useState<Candidate | null>(null);
  const [round, setRound] = useState(1);
  const [scoreOpen, setScoreOpen] = useState(false);
  const timerRef = useRef<number | null>(null);
  const lastPickedRef = useRef<number | null>(null);

  // 2026-09-28（站长第 11 条）：自选抽取范围（null / 空 = 不限制，用上面的「抽取范围」下拉）
  const [manualIds, setManualIds] = useState<number[] | null>(() => {
    try {
      const raw = window.localStorage.getItem(MANUAL_KEY);
      const parsed = raw ? (JSON.parse(raw) as number[]) : null;
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
    } catch {
      return null;
    }
  });
  const [manualOpen, setManualOpen] = useState(false);
  const [manualKeyword, setManualKeyword] = useState('');

  const load = useCallback(async () => {
    try {
      setError(null);
      const groups = await groupService.fetchGroups();
      const list: Candidate[] = groups.flatMap((group) =>
        group.members.map((member) => ({
          id: member.id,
          name: member.name,
          studentId: member.studentId,
          groupId: group.id,
          groupName: group.name,
          avatarUrl: member.avatarUrl ?? null,
        })),
      );
      setCandidates(list);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [load]);

  // 本轮已抽记录存浏览器里，刷新/换页面也不会丢
  useEffect(() => {
    window.localStorage.setItem(PICKED_KEY, JSON.stringify(pickedIds));
  }, [pickedIds]);

  // 自选范围也存浏览器里：老师选过一次，下次打开还在
  useEffect(() => {
    if (manualIds && manualIds.length > 0) window.localStorage.setItem(MANUAL_KEY, JSON.stringify(manualIds));
    else window.localStorage.removeItem(MANUAL_KEY);
  }, [manualIds]);

  /** 候选池：优先用「自选」，否则按「抽取范围」下拉（2026-09-28 站长第 11 条） */
  const pool = useMemo(() => {
    if (manualIds && manualIds.length > 0) return candidates.filter((c) => manualIds.includes(c.id));
    return scopeGroupId ? candidates.filter((c) => c.groupId === scopeGroupId) : candidates;
  }, [candidates, scopeGroupId, manualIds]);

  /** 自选对话框里的人（跟着「抽取范围」下拉走，再按搜索词过滤） */
  const manualOptions = useMemo(
    () => (scopeGroupId ? candidates.filter((c) => c.groupId === scopeGroupId) : candidates),
    [candidates, scopeGroupId],
  );
  const manualFiltered = useMemo(
    () => manualOptions.filter((c) => matchStudentQuery(manualKeyword, c)),
    [manualOptions, manualKeyword],
  );

  const remaining = useMemo(
    () => (noRepeat ? pool.filter((c) => !pickedIds.includes(c.id)) : pool),
    [pool, pickedIds, noRepeat],
  );

  const groupOptions: IDropdownOption[] = useMemo(() => {
    const ids = [...new Set(candidates.map((c) => c.groupId).filter((id): id is number => Boolean(id)))];
    return [
      { key: 0, text: '全班' },
      ...ids.map((id) => ({
        key: id,
        text: candidates.find((c) => c.groupId === id)?.groupName ?? `小组 ${id}`,
      })),
    ];
  }, [candidates]);

  const start = useCallback(() => {
    if (rolling) return;
    if (pool.length === 0) {
      setError('还没有学生，先去「小组管理」导入名单');
      return;
    }

    setError(null);
    setResult(null);

    // 决定这一轮的可抽名单
    let usable = noRepeat ? pool.filter((c) => !pickedIds.includes(c.id)) : [...pool];
    if (usable.length === 0) {
      // 全班都抽过一轮了 → 自动开始新一轮
      setPickedIds([]);
      setRound((r) => r + 1);
      usable = [...pool];
    }
    // 尽量不和上一次重复
    if (usable.length > 1 && lastPickedRef.current !== null) {
      const filtered = usable.filter((c) => c.id !== lastPickedRef.current);
      if (filtered.length > 0) usable = filtered;
    }

    const finalPick = usable[Math.floor(Math.random() * usable.length)];
    // 2026-10-15 站长第 4 条：滚动只在「抽取范围」里滚。
  // 以前写的是 pool.length > 1 ? pool : candidates —— 范围里只剩 1 人时会退回全班，
  // 看起来就是「明明只选了 n 个人，却在滚全班」。
  const spinnerPool = pool.length > 0 ? pool : candidates;

    setRolling(true);
    let ticks = 0;
    const totalTicks = 22 + Math.floor(Math.random() * 12); // 约 1.5~2.4 秒

    timerRef.current = window.setInterval(() => {
      ticks += 1;
      if (ticks >= totalTicks) {
        if (timerRef.current) window.clearInterval(timerRef.current);
        timerRef.current = null;
        setRolling(false);
        setDisplay(finalPick.name); setDisplayCandidate(finalPick);
        setResult(finalPick);
        lastPickedRef.current = finalPick.id;
        if (noRepeat) setPickedIds((prev) => (prev.includes(finalPick.id) ? prev : [...prev, finalPick.id]));
      } else {
        const tickCandidate = spinnerPool[Math.floor(Math.random() * spinnerPool.length)] ?? null;
        setDisplay(tickCandidate?.name ?? '');
        setDisplayCandidate(tickCandidate);
      }
    }, 70);
  }, [candidates, noRepeat, pickedIds, pool, rolling]);

  // 空格 / 回车 也能触发，方便老师站着按
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.code === 'Enter') {
        const target = event.target as HTMLElement | null;
        if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
        event.preventDefault();
        start();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [start]);

  if (loading) return <LoadingSpinner label="正在加载学生名单…" />;

  if (!allowed) {
    return (
      <MessageBar messageBarType={MessageBarType.warning} isMultiline>
        你没有「随机点名」权限。这个功能默认只给超级管理员（服主 / 班主任）使用，
        需要的话请班主任在「教师管理 / 学生管理 → 改资料 → 权限」里勾上「随机点名」。
      </MessageBar>
    );
  }

  const pickedNames = pickedIds
    .map((id) => candidates.find((c) => c.id === id)?.name)
    .filter((name): name is string => Boolean(name));

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}

      <PageHeader
        title="随机点名"
        subtitle="上课随机提问用：点大按钮（或直接按空格键）抽取，投影到大屏上学生也看得清"
        actionsGap={12}
      >
        <Dropdown
          label="抽取范围"
          styles={{ root: { width: 180 } }}
          options={groupOptions}
          selectedKey={scopeGroupId ?? 0}
          onChange={(_e, option) => setScopeGroupId(option?.key ? Number(option.key) : null)}
        />
        <Checkbox
          label="不重复抽取"
          checked={noRepeat}
          onChange={(_e, checked) => setNoRepeat(Boolean(checked))}
          styles={{ root: { paddingBottom: 8 } }}
        />
      </PageHeader>

      {/* 抽取区 */}
      <Stack
        horizontalAlign="center"
        verticalAlign="center"
        tokens={{ childrenGap: 18, padding: '40px 24px' }}
        styles={{ root: { background: '#ffffff', borderRadius: 8, boxShadow: '0 2px 10px rgba(0,0,0,0.06)' } }}
      >
        <Stack horizontalAlign="center" tokens={{ childrenGap: 6 }}>
          {/* 2026-09-29：头像跟着名字一起滚（以前只有抽完才显示头像） */}
          {(rolling ? displayCandidate : !rolling && result ? result : null) && (
            <Avatar
              src={(result && !rolling ? result : displayCandidate)?.avatarUrl ?? null}
              name={(result && !rolling ? result : displayCandidate)?.name ?? ''}
              size={96}
            />
          )}
          <div
            className={`roll-name ${rolling ? 'rolling' : ''} ${result && !rolling ? 'roll-pop' : ''}`}
            style={{ minHeight: 110 }}
          >
            {display}
          </div>
        </Stack>

        {result && !rolling ? (
          <Stack horizontalAlign="center" tokens={{ childrenGap: 6 }}>
            <Text styles={{ root: { fontSize: 18, color: '#605e5c' } }}>
              {result.groupName ?? '未分组'} · 学号 {result.studentId}
            </Text>
          </Stack>
        ) : (
          <Text styles={{ root: { fontSize: 15, color: '#605e5c' } }}>
            范围：
            {manualIds && manualIds.length > 0
              ? `自选 ${manualIds.length} 人`
              : scopeGroupId
                ? groupOptions.find((o) => o.key === scopeGroupId)?.text
                : '全班'}{' '}
            ·{' '}
            {noRepeat ? `本轮还剩 ${remaining.length} 人` : `共 ${pool.length} 人`} · 第 {round} 轮
          </Text>
        )}

        <Stack horizontal wrap horizontalAlign="center" tokens={{ childrenGap: 12 }}>
          <PrimaryButton
            text={rolling ? '抽取中…' : '开始抽取'}
            disabled={rolling || pool.length === 0}
            onClick={start}
            styles={{ root: { height: 46, fontSize: 17, padding: '0 32px' } }}
          />
          {isSuperAdmin && result && !rolling && (
            <DefaultButton
              text="给 TA 加分"
              iconProps={{ iconName: 'AddFavorite' }}
              styles={{ root: { height: 46, fontSize: 16 } }}
              onClick={() => setScoreOpen(true)}
            />
          )}
          <DefaultButton
            text="重置本轮"
            iconProps={{ iconName: 'Refresh' }}
            styles={{ root: { height: 46 } }}
            disabled={rolling}
            onClick={() => {
              setPickedIds([]);
              setRound((r) => r + 1);
              setResult(null);
              setDisplay('按空格键开始');
              lastPickedRef.current = null;
            }}
          />
        </Stack>

        <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>
          提示：直接按键盘「空格」或「回车」也能抽，老师站着讲台边上更方便
        </Text>
      </Stack>

      {/* 2026-09-28（站长第 11 条）：可以只从指定的几位同学里抽（选择记在浏览器里，下次打开还在） */}
      <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 12 }}>
        <DefaultButton
          text={manualIds && manualIds.length > 0 ? `自选范围：${manualIds.length} 人` : '自选抽取范围'}
          iconProps={{ iconName: 'People' }}
          onClick={() => setManualOpen(true)}
        />
        {manualIds && manualIds.length > 0 && (
          <DefaultButton text="恢复全班 / 本组" onClick={() => setManualIds(null)} />
        )}
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          {manualIds && manualIds.length > 0
            ? `开始抽取只会在勾选的这 ${manualIds.length} 人里进行`
            : '点左边按钮可以只抽指定的几位同学；不选就是全班 / 上面选的小组'}
        </Text>
      </Stack>

      <Dialog
        hidden={!manualOpen}
        onDismiss={() => setManualOpen(false)}
        dialogContentProps={{ type: DialogType.normal, title: '自选抽取范围' }}
        styles={{ main: { maxWidth: 560 } }}
        modalProps={{ isBlocking: false }}
      >
        <Stack tokens={{ childrenGap: 10 }}>
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            勾选要参与抽取的同学（列表跟着上面的「抽取范围」下拉走）。选好后开始抽取只会在这些人里抽；
            选择会记在浏览器里，下次打开还在。清空或点「恢复全班 / 本组」就回到不限制。
          </Text>
          <FilterSearchBox
            label="搜索"
            placeholder="姓名 / 学号"
            value={manualKeyword}
            onChange={setManualKeyword}
          />
          <Stack horizontal wrap tokens={{ childrenGap: 8 }}>
            <DefaultButton text="全选当前列表" onClick={() => setManualIds(manualFiltered.map((c) => c.id))} />
            <DefaultButton text="清空" onClick={() => setManualIds(null)} />
          </Stack>
          <div
            style={{
              maxHeight: 260,
              overflowY: 'auto',
              border: '1px solid #edebe9',
              borderRadius: 4,
              padding: 8,
            }}
          >
            <Stack wrap horizontal tokens={{ childrenGap: 4 }}>
              {manualFiltered.map((c) => (
                <Checkbox
                  key={c.id}
                  label={`${c.name}${c.groupName ? `（${c.groupName}）` : ''}`}
                  checked={Boolean(manualIds?.includes(c.id))}
                  onChange={(_e, checked) => {
                    setManualIds((prev) => {
                      const base = prev ?? [];
                      if (checked) return base.includes(c.id) ? base : [...base, c.id];
                      return base.filter((id) => id !== c.id);
                    });
                  }}
                  styles={{ root: { width: 160 } }}
                />
              ))}
              {manualFiltered.length === 0 && (
                <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>
                  没有匹配的同学
                </Text>
              )}
            </Stack>
          </div>
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            已选 {manualIds?.length ?? 0} 人（0 人 = 不限制）
          </Text>
          <DialogFooter>
            <PrimaryButton text="完成" onClick={() => setManualOpen(false)} />
          </DialogFooter>
        </Stack>
      </Dialog>

      <Separator />

      {/* 本轮已抽 */}
      <Stack tokens={{ childrenGap: 8, padding: 16 }} styles={{ root: { background: '#fff', borderRadius: 4 } }}>
        <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
          本轮已抽到（{pickedNames.length} 人）
        </Text>
        {pickedNames.length === 0 ? (
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            还没开始抽
          </Text>
        ) : (
          <Stack horizontal wrap tokens={{ childrenGap: 8 }}>
            {pickedNames.map((name, index) => (
              <span
                key={`${name}-${index}`}
                style={{
                  background: '#eff6fc',
                  color: '#005a9e',
                  borderRadius: 14,
                  padding: '3px 12px',
                  fontSize: 14,
                }}
              >
                {name}
              </span>
            ))}
          </Stack>
        )}
      </Stack>

      <ScoreForm
        isOpen={scoreOpen}
        onDismiss={() => setScoreOpen(false)}
        defaultStudentId={result?.id ?? null}
        onSubmitted={() => setScoreOpen(false)}
        // 2026-09-23：随机点名只给加分，不给减分（被抽到的同学不会因为点名被扣分）
        allowNegative={false}
      />
    </Stack>
  );
};

export default RollCall;
