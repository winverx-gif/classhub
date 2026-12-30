import {
  Checkbox,
  DefaultButton,
  DetailsList,
  DetailsListLayoutMode,
  Dropdown,
  IColumn,
  IDropdownOption,
  Pivot,
  PivotItem,
  SelectionMode,
  Stack,
  Text,
} from '@fluentui/react';
import { useMemo, useState } from 'react';
import { compareStudentId } from '../../utils/studentSort';
import { matchStudentQuery } from '../../utils/studentSearch';
import Avatar from '../Avatar';
import DetailCell from './DetailCell';
import FilterSearchBox from '../FilterSearchBox';
import Podium from '../Podium';
import ResponsiveList from '../ResponsiveList';
import ScoreBadge from '../ScoreBadge';
import LoadingSpinner from '../LoadingSpinner';
import { formatDate, formatScore, scoreColor } from '../../utils/format';
import * as scoreService from '../../services/scoreService';
import { getErrorMessage } from '../../services/api';
import { AwardSnapshotView } from './AwardTab';
import type { Group, LeaderboardRow, WeeklyArchive } from '../../types';

interface OpenDetailOptions {
  includeArchived?: boolean;
  week?: { from: string; to: string } | null;
}

interface Props {
  archives: WeeklyArchive[];
  archiveId: number | null;
  onArchiveIdChange: (id: number | null) => void;
  archiveDetail: WeeklyArchive | null;
  archiveLoading: boolean;
  /** 当前小组列表（给存档排行补小组头像） */
  groups: Group[];
  /** 本周学生榜（给存档排行补学生头像） */
  rows: LeaderboardRow[];
  userId?: number;
  /** 2026-12-25：历史评选里高亮「我的组」用 */
  userGroupId?: number | null;
  canInspectDetail: (row: LeaderboardRow) => boolean;
  /** 能不能看某个小组的明细（本人组 / 小组长 / 积分员 / 反馈处理 / 超管） */
  canInspectGroup: (groupId: number) => boolean;
  onOpenDetail: (row: LeaderboardRow, options?: OpenDetailOptions) => void;
  /** 组级明细（2026-10-18）：历史小组榜点「明细」→ 直接打开整组的合并记录 */
  onOpenGroupDetail: (
    groupId: number,
    groupName: string,
    range: { from: string; to: string } | null,
  ) => void;
  /** 2026-11-25：能不能批量删除存档（有「积分管理」权限才显示） */
  canManageScores?: boolean;
  /** 2026-11-25：删除后让父页面重新拉存档列表 */
  onArchivesChanged?: () => void | Promise<void>;
}

/**
 * 「历史存档」页签（2026-10-15 从 Leaderboard 拆出）
 *
 * 存档里既能看小组排行、也能看学生排行（2026-09-24 第 9 条）。
 * 快照里只有「谁是谁」、没有头像地址，这里用「当前小组列表 / 本周学生榜」建两张对照表补上头像。
 */
const ArchiveTab = ({
  archives,
  archiveId,
  onArchiveIdChange,
  archiveDetail,
  archiveLoading,
  groups,
  rows,
  userId,
  userGroupId,
  canInspectDetail,
  canInspectGroup,
  onOpenDetail,
  onOpenGroupDetail,
  canManageScores,
  onArchivesChanged,
}: Props) => {
  const [keyword, setKeyword] = useState('');
  /* ===== 2026-11-25：批量删除历史存档 ===== */
  const [manageMode, setManageMode] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const togglePick = (id: number) =>
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const handleDeleteArchives = async () => {
    if (picked.length === 0) return;
    // 存档删了不能恢复，要求手打 DELETE（2026-11-25 站长要求）
    const typed = window.prompt(
      `即将删除 ${picked.length} 份历史存档，删除后那一周的历史排行就再也查不到了。\n\n请输入 DELETE 确认：`,
      '',
    );
    if (typed === null) return;
    if (typed.trim() !== 'DELETE') {
      setDeleteError('没有输入 DELETE，已取消删除');
      return;
    }
    setBusy(true);
    setDeleteError(null);
    try {
      await scoreService.deleteArchivesBatch(picked);
      setPicked([]);
      setManageMode(false);
      // 如果删掉的正好是当前选中的那一周，顺手取消选中
      if (archiveId !== null && picked.includes(archiveId)) onArchiveIdChange(null);
      await onArchivesChanged?.();
    } catch (err) {
      setDeleteError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const archiveOptions: IDropdownOption[] = archives.map((a) => ({
    key: a.id,
    text: `${formatDate(a.weekStart)} 那一周${
      a.topGroup ? `（${a.groupCount ?? 0} 组 · 第一名 ${a.topGroup}）` : ''
    }`,
  }));

  const groupAvatarById = useMemo(() => new Map(groups.map((g) => [g.id, g.avatarUrl ?? null])), [groups]);
  const avatarByUserId = useMemo(() => new Map(rows.map((r) => [r.userId, r.avatarUrl ?? null])), [rows]);

  const archiveStudents = useMemo<LeaderboardRow[]>(() => {
    const list: LeaderboardRow[] = [];
    (archiveDetail?.snapshot?.groups ?? []).forEach((group) => {
      (group.members ?? []).forEach((member) => {
        list.push({
          rank: 0,
          userId: member.id,
          name: member.name,
          studentId: member.studentId,
          nickname: null,
          avatar: null,
          // 快照里没有头像，用本周学生榜里的地址补上
          avatarUrl: avatarByUserId.get(member.id) ?? null,
          groupId: group.id,
          groupName: group.name,
          score: member.score,
          deductionTotal: 0,
          hasDeduction: false,
        });
      });
    });
    // 2026-10-16：并列时学号按数值比（以前用 localeCompare，"10" 会排到 "2" 前面）
    list.sort((a, b) => b.score - a.score || compareStudentId(a.studentId, b.studentId));
    let rank = 0;
    let prev: number | null = null;
    return list.map((row) => {
      if (prev === null || row.score !== prev) rank += 1;
      prev = row.score;
      return { ...row, rank };
    });
  }, [archiveDetail, avatarByUserId]);

  /**
   * 历史存档的小组排行：补上小组头像和名次。
   *
   * 2026-10-18 修（站长报「历史排行榜并列有问题」）：以前直接 rank = index + 1，
   * 而快照只按 total 降序、并列时顺序取决于组的 id —— 于是同分的两组被硬编号成第 5、第 6。
   * 2026-12-02 站长又改了规则：平均分升成第 1 级，改成「平均分(0.01) → 总分 → 扣分 → 组名」，
   * 和现役排行榜（后端 utils/ranking.ts）保持同一口径。
   * 扣分快照里没存，但每个成员的 score 都在 → 现场算。
   */
  const archiveGroupRows = useMemo(() => {
    const rows = (archiveDetail?.snapshot?.groups ?? []).map((g) => {
      // 存档里成员的分数就在 snapshot 里，类型上没声明，这里兜一下
      const members = (g as unknown as { members?: { score: number }[] }).members ?? [];
      const total = Number((g as unknown as { total?: number }).total) || 0;
      return {
        ...g,
        memberCount: members.length,
        // 平均分 = 总分 ÷ 人数，保留 2 位小数（精确到 0.01）
        average: members.length > 0 ? Math.round((total / members.length) * 100) / 100 : 0,
        deductionTotal: members.reduce((sum, m) => sum + (m.score < 0 ? m.score : 0), 0),
      };
    });
    rows.sort(
      (a, b) =>
        b.average - a.average ||
        b.total - a.total ||
        b.deductionTotal - a.deductionTotal ||
        String(a.name).localeCompare(String(b.name), 'zh-Hans-CN'),
    );
    let prevKey: string | null = null;
    let rank = 0;
    return rows.map((g) => {
      const key = `${g.average.toFixed(2)}|${g.total}|${g.deductionTotal}|${g.name}`;
      if (key !== prevKey) {
        rank += 1;
        prevKey = key;
      }
      return { ...g, rank, avatarUrl: groupAvatarById.get(g.id) ?? null };
    });
  }, [archiveDetail, groupAvatarById]);

  /**
   * 历史存档里点「看明细」：只看所点那一周。
   * from = 那一周的周一 00:00、to = 下周一 00:00（weekStart 是后端按上海时间算好的周一零点，
   * 直接当 from 就是正确的时间点，左闭右开，周日 23:59 的记录也不会漏）。
   */
  const weekFromSnapshot = archiveDetail?.snapshot?.weekStart
    ? {
        from: archiveDetail.snapshot.weekStart,
        to: new Date(new Date(archiveDetail.snapshot.weekStart).getTime() + 7 * 86400000).toISOString(),
      }
    : null;
  const openArchiveDetail = (row: LeaderboardRow) =>
    onOpenDetail(row, { includeArchived: true, week: weekFromSnapshot });

  const archiveColumns = useMemo<IColumn[]>(
    () => [
      // 名次用行上的 rank（列表切掉领奖台那 3 行后，index 会从 1 重新数）
      { key: 'rank', name: '排名', minWidth: 60, maxWidth: 70, onRender: (item: { rank: number }) => item.rank },
      {
        key: 'avatar',
        name: '',
        minWidth: 46,
        maxWidth: 46,
        // 2026-09-28（站长第 5 条）：历史存档的小组排行也显示小组头像
        onRender: (item: { name: string; avatarUrl?: string | null }) => (
          <Avatar src={item.avatarUrl} name={item.name} size={30} square />
        ),
      },
      { key: 'name', name: '小组', minWidth: 120, maxWidth: 180, onRender: (item: { name: string }) => item.name },
      {
        // 2026-12-02：平均分是主指标 → 用原来「小组总分」那种绿色大号；总分改灰字（和现役榜一致）
        key: 'average',
        name: '平均分',
        minWidth: 96,
        maxWidth: 120,
        onRender: (item: { total: number; members: { score: number }[] }) => {
          if (item.members.length === 0) return <Text styles={{ root: { color: '#a19f9d' } }}>—</Text>;
          const average = item.total / item.members.length;
          return (
            <Text
              styles={{
                root: {
                  color: scoreColor(average),
                  fontWeight: 600,
                  fontSize: 20,
                  fontVariantNumeric: 'tabular-nums',
                },
              }}
            >
              {average.toFixed(2)}
            </Text>
          );
        },
      },
      {
        key: 'total',
        name: '小组总分',
        minWidth: 96,
        maxWidth: 115,
        onRender: (item: { total: number }) => (
          <Text styles={{ root: { fontWeight: 600, color: '#605e5c' } }}>{formatScore(item.total)}</Text>
        ),
      },
      {
        key: 'members',
        name: '成员（按积分排序）',
        minWidth: 260,
        onRender: (item: { members: { name: string; score: number }[] }) =>
          item.members.map((m) => `${m.name}(${m.score > 0 ? '+' : ''}${m.score})`).join('、') || '—',
      },
      {
        // 2026-10-18（站长选 B）：点「明细」直接看整组成员合并的记录，不用再点学生
        key: 'detail',
        name: '明细',
        minWidth: 104,
        maxWidth: 120,
        // 2026-10-18 晚：和现役小组榜一致——没权限就显示灰字「不可见」
        onRender: (item: { id: number; name: string }) => (
          <DetailCell
            allowed={canInspectGroup(item.id)}
            onClick={() => onOpenGroupDetail(item.id, item.name, weekFromSnapshot)}
            title="看这一组的加减分明细"
          />
        ),
      },
    ],
    [onOpenGroupDetail, weekFromSnapshot, canInspectGroup],
  );

  const archiveStudentColumns = useMemo<IColumn[]>(
    () => [
      {
        key: 'rank',
        name: '排名',
        minWidth: 44,
        maxWidth: 56,
        onRender: (item: LeaderboardRow) => `#${item.rank}`,
      },
      {
        key: 'avatar',
        name: '',
        minWidth: 46,
        maxWidth: 46,
        // 2026-09-28（站长第 5 条）：历史存档的学生排行也显示头像
        onRender: (item: LeaderboardRow) => <Avatar src={item.avatarUrl} name={item.name} size={30} />,
      },
      {
        key: 'name',
        name: '学生',
        minWidth: 90,
        maxWidth: 130,
        onRender: (item: LeaderboardRow) => (
          <Text styles={{ root: { fontWeight: item.userId === userId ? 600 : 400 } }}>
            {item.name}
            {item.userId === userId ? '（我）' : ''}
          </Text>
        ),
      },
      {
        key: 'studentId',
        name: '学号',
        minWidth: 60,
        maxWidth: 80,
        onRender: (item: LeaderboardRow) => item.studentId,
      },
      {
        key: 'groupName',
        name: '小组',
        minWidth: 90,
        maxWidth: 140,
        onRender: (item: LeaderboardRow) => item.groupName ?? '—',
      },
      {
        key: 'score',
        name: '那周积分',
        minWidth: 80,
        maxWidth: 100,
        onRender: (item: LeaderboardRow) => <ScoreBadge value={item.score} size="large" />,
      },
      {
        key: 'detail',
        name: '明细',
        minWidth: 96,
        maxWidth: 110,
        // 权限和现在一致：本人 / 本组同学 / 小组长 / 积分员 / 班主任（后端也会再拦一次）
        // 2026-10-18 晚：统一走 DetailCell（没权限＝灰字「不可见」）
        onRender: (item: LeaderboardRow) => (
          <DetailCell
            allowed={canInspectDetail(item)}
            onClick={() => openArchiveDetail(item)}
            title="看这一周的加减分明细"
          />
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canInspectDetail, weekFromSnapshot, userId],
  );

  /** 2026-12-25：该次结算定格的标兵 / 之星（老存档没有 awards 字段） */
  const archiveAwards = archiveDetail?.snapshot?.awards ?? null;
  const archiveGroupPodiumRows = archiveGroupRows.filter((row) => row.rank > 0 && row.rank <= 3);
  const archiveStudentMatches = archiveStudents.filter((s) => matchStudentQuery(keyword, s));
  const archiveStudentPodiumRows =
    keyword.trim() || !archiveStudents.some((s) => s.score !== 0)
      ? []
      : archiveStudents.filter((row) => row.rank > 0 && row.rank <= 3);

  return (
    <Stack tokens={{ childrenGap: 12, padding: '12px 0' }}>
      <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
        积分默认是<strong>手动结算</strong>（遇到放假 / 调休自己挑时间最稳）。
        有「积分管理」权限的人可以在「积分管理」页一键结算，也可以打开自动结算（每周五 23:59:59）
        或按周「取消本周自动结算」。已经结算过的周会出现在下面，随时可查。
      </Text>
      <Dropdown
        label="选择周次"
        styles={{ root: { width: 260 } }}
        options={archiveOptions}
        selectedKey={archiveId ?? undefined}
        placeholder="暂无存档"
        onChange={(_e, option) => onArchiveIdChange(option?.key ? Number(option.key) : null)}
      />
      {canManageScores && (
        <Stack horizontal wrap verticalAlign="center" tokens={{ childrenGap: 10 }}>
          <DefaultButton
            text={manageMode ? '退出管理' : '管理存档'}
            iconProps={{ iconName: 'Delete' }}
            onClick={() => {
              setManageMode(!manageMode);
              setPicked([]);
              setDeleteError(null);
            }}
          />
          {manageMode && (
            <>
              <Text variant="small">
                已选 {picked.length} / {archives.length} 份
              </Text>
              <DefaultButton text="全选" onClick={() => setPicked(archives.map((a) => a.id))} />
              <DefaultButton text="清空" onClick={() => setPicked([])} />
              <DefaultButton
                text={busy ? '删除中…' : '删除选中'}
                styles={{ root: { color: '#a80000' } }}
                disabled={picked.length === 0 || busy}
                onClick={() => void handleDeleteArchives()}
              />
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                删除需输入 DELETE，且无法恢复
              </Text>
            </>
          )}
        </Stack>
      )}
      {manageMode && (
        <Stack
          tokens={{ childrenGap: 6 }}
          styles={{ root: { border: '1px solid #edebe9', borderRadius: 8, padding: '10px 14px', background: '#faf9f8' } }}
        >
          {archives.length === 0 && <Text variant="small">暂无存档</Text>}
          {archives.map((a) => (
            <Checkbox
              key={a.id}
              checked={picked.includes(a.id)}
              onChange={() => togglePick(a.id)}
              label={`${formatDate(a.weekStart)} 那一周${a.topGroup ? `（第一名 ${a.topGroup}）` : ''}`}
            />
          ))}
          {deleteError && <Text styles={{ root: { color: '#a80000' } }}>{deleteError}</Text>}
        </Stack>
      )}
      {archiveLoading ? (
        <LoadingSpinner height={80} label="正在加载这一周的存档…" />
      ) : archiveDetail?.snapshot ? (
        /* 2026-09-24：存档里既能看小组排行，也能看学生排行（学生榜也归档了） */
        <Pivot>
          <PivotItem headerText="小组排行" itemIcon="GroupedList">
            <Stack tokens={{ childrenGap: 10 }}>
            {/* 2026-09-28（站长第 5、6 条）：历史存档也带头像 + 前三名领奖台 */}
            {archiveGroupPodiumRows.length >= 3 && (
              <Podium
                entries={archiveGroupPodiumRows.map((r) => ({
                  key: r.rank,
                  name: r.name,
                  sub: `${r.members?.length ?? 0} 人 · 总分 ${formatScore(r.total)}`,
                  score: (r.members?.length ?? 0) > 0 ? r.total / (r.members?.length ?? 1) : 0,
                  scoreText: ((r.members?.length ?? 0) > 0 ? r.total / (r.members?.length ?? 1) : 0).toFixed(2),
                  avatarSrc: r.avatarUrl,
                  square: true,
                  rank: r.rank,
                  // 2026-10-18：历史存档的小组领奖台也要有「看明细」（以前漏传了，按钮就没了）
                  // 2026-10-18 晚：没权限就不给按钮
                  onDetail: canInspectGroup(r.id)
                    ? () => onOpenGroupDetail(r.id, r.name, weekFromSnapshot)
                    : undefined,
                }))}
              />
            )}
              <DetailsList
                items={archiveGroupRows}
                columns={archiveColumns}
                selectionMode={SelectionMode.none}
                layoutMode={DetailsListLayoutMode.justified}
              />
            </Stack>
          </PivotItem>
          <PivotItem headerText={`学生排行（${archiveStudents.length} 人）`} itemIcon="Trophy">
            <Stack tokens={{ childrenGap: 10 }}>
            {/* 2026-09-28（站长第 4 条）：历史存档的学生排行也能搜人 */}
            <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 12 }}>
              <FilterSearchBox
                label="搜索学生"
                placeholder="输入姓名 / 学号"
                value={keyword}
                onChange={setKeyword}
              />
              {keyword.trim() && <DefaultButton text="清除搜索" onClick={() => setKeyword('')} />}
              {keyword.trim() && (
                <Text variant="small" styles={{ root: { color: '#0078d4' } }}>
                  搜到 {archiveStudentMatches.length} 人（名次仍是那一周的名次）
                </Text>
              )}
            </Stack>

            {/* 2026-09-28（站长第 6 条）：前三名领奖台，其余普通列表 */}
            {archiveStudentPodiumRows.length >= 3 && (
              <Podium
                entries={archiveStudentPodiumRows.map((r) => ({
                  key: r.userId,
                  name: r.name,
                  sub: `学号 ${r.studentId}`,
                  score: r.score,
                  avatarSrc: r.avatarUrl,
                  rank: r.rank,
                  highlight: r.userId === userId,
                  // 2026-10-18 晚：和历史学生榜的列一致，看不见的人台上也不给按钮
                  onDetail: canInspectDetail(r)
                    ? () => onOpenDetail(r, { includeArchived: true, week: weekFromSnapshot })
                    : undefined,
                }))}
              />
            )}
            <ResponsiveList
              items={archiveStudentMatches}
              columns={archiveStudentColumns}
              setKey="archive-students"
              renderCard={(item) => (
                <Stack tokens={{ childrenGap: 4 }}>
                  <Stack horizontal horizontalAlign="space-between" verticalAlign="center">
                    <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 8 }}>
                      <Avatar src={item.avatarUrl} name={item.name} size={36} />
                      <Text styles={{ root: { fontWeight: 600 } }}>
                        #{item.rank} {item.name}
                        {item.userId === userId ? '（我）' : ''}
                      </Text>
                    </Stack>
                    <ScoreBadge value={item.score} size="large" />
                  </Stack>
                  <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                    {item.groupName} · 学号 {item.studentId}
                  </Text>
                  {/* 2026-10-18 晚：学生存档卡片也走 DetailCell，文案不再自己写一套 */}
                  <DetailCell
                    allowed={canInspectDetail(item)}
                    compact
                    onClick={() => openArchiveDetail(item)}
                    title="看这一周的加减分明细"
                  />
                </Stack>
              )}
            />
            </Stack>
          </PivotItem>
          {/* 2026-12-25：历史评选从「标兵·之星」页签下方挪到这里，按存档周次回看 */}
          <PivotItem headerText="标兵·之星" itemIcon="FavoriteStar">
            <Stack tokens={{ childrenGap: 10 }}>
              {archiveAwards ? (
                <div className="glass-card award-section">
                  <div className="award-section-subtitle">
                    第 {archiveAwards.weekNumber} 周 · 这次结算定格的评选结果
                  </div>
                  <AwardSnapshotView
                    snapshot={archiveAwards}
                    userGroupId={userGroupId}
                    userId={userId}
                  />
                </div>
              ) : (
                <Text styles={{ root: { color: '#605e5c' } }}>
                  这一周的存档里没有评选结果（评选功能上线前的老存档没有这份数据）。
                </Text>
              )}
            </Stack>
          </PivotItem>
        </Pivot>
      ) : (
        <Text styles={{ root: { color: '#605e5c' } }}>暂无历史存档</Text>
      )}
    </Stack>
  );
};

export default ArchiveTab;
