import {
  DefaultButton,
  MessageBar,
  MessageBarType,
  Pivot,
  PivotItem,
  PrimaryButton,
  Separator,
  Stack,
  Text,
} from '@fluentui/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as scoreService from '../services/scoreService';
import * as groupService from '../services/groupService';
import { alertDialog, confirmDialog } from '../utils/confirmDialog';
import { matchStudentQuery } from '../utils/studentSearch';
import { getErrorMessage } from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import StudentRankingTab from '../components/leaderboard/StudentRankingTab';
import GroupRankingTab from '../components/leaderboard/GroupRankingTab';
import GroupSummaryTab from '../components/leaderboard/GroupSummaryTab';
import AwardTab from '../components/leaderboard/AwardTab';
import ArchiveTab from '../components/leaderboard/ArchiveTab';
import DetailDialog from '../components/leaderboard/DetailDialog';
import GroupDetailDialog from '../components/leaderboard/GroupDetailDialog';
import { useAuth } from '../hooks/useAuth';
import { useRealtimeVersion } from '../hooks/useNotification';
import type {
  AwardsOverview,
  Group,
  GroupLeaderboardRow,
  GroupScoreDetail,
  LeaderboardRow,
  UserScoreDetail,
  WeeklyArchive,
} from '../types';

/**
 * 积分排行榜。
 *
 * 2026-10-15 拆重构：以前这一个文件 1000 多行，把「数据加载 / 三个页签 / 明细弹窗」全塞在一起；
 * 现在页面只负责**取数、状态和页签切换**，三块界面各拆成一个组件：
 *   · components/leaderboard/StudentRankingTab —— 学生排行榜
 *   · components/leaderboard/GroupRankingTab  —— 小组排行榜
 *   · components/leaderboard/GroupSummaryTab  —— 周汇总表（2026-12-16）
 *   · components/leaderboard/AwardTab         —— 标兵 / 之星评选（2026-12-16 深夜）
 *   · components/leaderboard/ArchiveTab       —— 历史存档（里面还套着小组 / 学生两个子榜）
 *   · components/leaderboard/DetailDialog     —— 「看明细」弹窗
 *   · components/leaderboard/ScoreBar         —— 积分区间条
 * 行为、文案、名次口径都没动。
 */
const LEADERBOARD_TAB_KEYS = ['students', 'groups', 'summary', 'awards', 'archive'] as const;

const Leaderboard = () => {
  const { user, isSuperAdmin, hasCap } = useAuth();
  const version = useRealtimeVersion();
  /** 2026-12-25：支持直接打开某个页签，供教室平板开机脚本用：?tab=summary&present=1 */
  const [searchParams] = useSearchParams();
  const tabFromUrl = searchParams.get('tab');
  const autoPresentSummary = searchParams.get('present') === '1';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [groupRows, setGroupRows] = useState<GroupLeaderboardRow[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  /** 2026-12-16 深夜：标兵 / 之星（当前实时 + 上一轮存档）；失败不影响其它榜单 */
  const [awards, setAwards] = useState<AwardsOverview | null>(null);
  const [awardsError, setAwardsError] = useState<string | null>(null);
  // 2026-09：排行榜对全员开放，默认就是「全班」，每个人都能看到全班所有同学的排名
  const [groupId, setGroupId] = useState<number | null>(null);
  const [archives, setArchives] = useState<WeeklyArchive[]>([]);
  const [archiveId, setArchiveId] = useState<number | null>(null);
  /** 学生排行榜里搜人（2026-09-23 新增） */
  const [keyword, setKeyword] = useState('');
  /** 2026-09-29（站长第 4 条）：小组榜支持搜索（按组名 / 人数） */
  const [groupKeyword, setGroupKeyword] = useState('');
  const [tabKey, setTabKey] = useState(() =>
    LEADERBOARD_TAB_KEYS.includes(tabFromUrl as (typeof LEADERBOARD_TAB_KEYS)[number])
      ? (tabFromUrl as string)
      : 'students',
  );

  // 明细：只看得到自己的 + 本组同学的；积分员 / 反馈处理 / 超管能看全班
  const canSeeAllDetails = isSuperAdmin || hasCap('score:manage') || hasCap('feedback:manage');
  const canInspectDetail = useCallback(
    (row: LeaderboardRow) =>
      canSeeAllDetails ||
      row.userId === user?.id ||
      (Boolean(row.groupId) && row.groupId === user?.groupId),
    [canSeeAllDetails, user?.id, user?.groupId],
  );

  /**
   * 小组明细的可见范围（2026-10-18 晚）：和后端 assertCanViewGroupDetail 一致——
   * 本组 / 积分员 / 反馈处理 / 超管。没权限的组在列表和领奖台上都显示「不可见」，
   * 这样同学不会点了才被 403 打回来。
   */
  const canInspectGroup = useCallback(
    (gid: number | null | undefined) =>
      canSeeAllDetails || (Boolean(gid) && gid === user?.groupId),
    [canSeeAllDetails, user?.groupId],
  );

  const [detailTarget, setDetailTarget] = useState<LeaderboardRow | null>(null);
  const [detail, setDetail] = useState<UserScoreDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  /** true = 这条明细是从「历史存档 → 学生排行」点开的（含已归档记录） */
  const [detailArchivedMode, setDetailArchivedMode] = useState(false);
  /** 历史存档模式下要限定的那一周（from = 那一周的周一 00:00，to = 下周一 00:00） */
  const [detailWeek, setDetailWeek] = useState<{ from: string; to: string } | null>(null);

  /**
   * 打开「看明细」弹窗。
   * 2026-09-24：本周排行榜的明细只看本周（includeArchived=false）——
   * 积分清零后不应该还混着老记录；清零前的老记录统一去
   * 「历史存档 → 学生排行 → 看明细」看（那边 includeArchived=true + 限定那一周）。
   */
  const openDetail = async (
    row: LeaderboardRow,
    options: { includeArchived?: boolean; week?: { from: string; to: string } | null } = {},
  ) => {
    const includeArchived = options.includeArchived ?? false;
    setDetailTarget(row);
    setDetailArchivedMode(includeArchived);
    setDetailWeek(options.week ?? null);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      setDetail(await scoreService.fetchUserScores(row.userId, includeArchived, options.week ?? undefined));
    } catch (err) {
      setDetailError(getErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  };

  const load = useCallback(async () => {
    try {
      setError(null);
      // 2026-09-23 性能：历史存档不再跟主榜单一起拉（以前每次都把 12 份完整快照拉回来）
      // 2026-12-16 深夜：评优数据单独兜错，接口挂了也不影响学生 / 小组 / 周汇总表
      const awardsPromise = scoreService
        .fetchAwards()
        .then((data) => ({ ok: true as const, data }))
        .catch((err) => ({ ok: false as const, error: getErrorMessage(err) }));
      const [leaderboard, groupLeaderboard, groupList, awardsResult] = await Promise.all([
        scoreService.fetchLeaderboard(groupId ? { groupId } : {}),
        scoreService.fetchGroupLeaderboard(),
        groupService.fetchGroups(),
        awardsPromise,
      ]);
      setRows(leaderboard);
      setGroupRows(groupLeaderboard);
      setGroups(groupList);
      if (awardsResult.ok) {
        setAwards(awardsResult.data);
        setAwardsError(null);
      } else {
        setAwardsError(awardsResult.error);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  /** 历史存档列表：只拉「哪一周」这种很轻的摘要 */
  const loadArchives = useCallback(async () => {
    try {
      const list = await scoreService.fetchArchives(12);
      setArchives(list);
      setArchiveId((current) => current ?? list[0]?.id ?? null);
    } catch {
      /* 存档拉不到不影响排行榜本身 */
    }
  }, []);

  useEffect(() => {
    void loadArchives();
  }, [loadArchives, version]);

  /** 点开某一周才去拿那一份完整快照 */
  const [archiveDetail, setArchiveDetail] = useState<WeeklyArchive | null>(null);
  const [archiveLoading, setArchiveLoading] = useState(false);

  useEffect(() => {
    if (archiveId === null) {
      setArchiveDetail(null);
      return;
    }
    let cancelled = false;
    setArchiveLoading(true);
    scoreService
      .fetchArchive(archiveId)
      .then((data) => {
        if (!cancelled) setArchiveDetail(data);
      })
      .catch(() => {
        if (!cancelled) setArchiveDetail(null);
      })
      .finally(() => {
        if (!cancelled) setArchiveLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [archiveId]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const maxScore = useMemo(() => Math.max(...rows.map((r) => Math.abs(r.score)), 1), [rows]);

  /** 学生排行榜的搜索结果（按姓名 / ID / 学号筛，只影响显示，不影响名次） */
  const visibleRows = useMemo(
    () => rows.filter((row) => matchStudentQuery(keyword, row)),
    [rows, keyword],
  );

  /**
   * 小组明细（2026-10-18 站长选 B 方案）：点「明细」直接打开**整组**的合并记录。
   * 以前是「跳到学生排行榜 → 筛这个组 → 再点学生的明细」，三层，太难用。
   */
  const [groupTarget, setGroupTarget] = useState<{
    id: number;
    name: string;
    range: { from: string; to: string } | null;
  } | null>(null);
  const [groupDetail, setGroupDetail] = useState<GroupScoreDetail | null>(null);
  const [groupDetailLoading, setGroupDetailLoading] = useState(false);
  const [groupDetailError, setGroupDetailError] = useState<string | null>(null);

  const loadGroupDetail = useCallback(
    async (id: number, name: string, range: { from: string; to: string } | null) => {
      setGroupTarget({ id, name, range });
      setGroupDetail(null);
      setGroupDetailError(null);
      setGroupDetailLoading(true);
      try {
        setGroupDetail(await scoreService.fetchGroupScores(id, Boolean(range), range));
      } catch (e) {
        setGroupDetailError(e instanceof Error ? e.message : '加载小组明细失败');
      } finally {
        setGroupDetailLoading(false);
      }
    },
    [],
  );

  /** 现役小组榜：可能只传组 id */
  const openGroupDetail = useCallback(
    (gid: number, gname?: string) => {
      const name = gname ?? groupRows.find((g) => g.groupId === gid)?.groupName ?? '小组';
      void loadGroupDetail(gid, name, null);
    },
    [loadGroupDetail, groupRows],
  );

  if (loading) return <LoadingSpinner label="正在加载排行榜…" />;

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.warning} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}

      <PageHeader title="积分排行榜" actionsGap={12}>
        <DefaultButton text="刷新" iconProps={{ iconName: 'Refresh' }} onClick={() => void load()} />
      </PageHeader>

      <Pivot selectedKey={tabKey} onLinkClick={(item) => setTabKey(String(item?.props?.itemKey ?? 'students'))}>
        <PivotItem itemKey="students" headerText="学生排行榜">
          <StudentRankingTab
            rows={rows}
            visibleRows={visibleRows}
            groups={groups}
            groupId={groupId}
            onGroupIdChange={setGroupId}
            keyword={keyword}
            onKeywordChange={setKeyword}
            maxScore={maxScore}
            userId={user?.id}
            userGroupId={user?.groupId}
            canInspectDetail={canInspectDetail}
            onOpenDetail={openDetail}
          />
        </PivotItem>

        <PivotItem itemKey="groups" headerText="小组排行榜">
          <GroupRankingTab
            groupRows={groupRows}
            groupKeyword={groupKeyword}
            onGroupKeywordChange={setGroupKeyword}
            userGroupId={user?.groupId}
            canInspectGroup={canInspectGroup}
            onOpenGroupDetail={openGroupDetail}
          />
        </PivotItem>

        {/* 2026-12-16：照着后黑板做的「周汇总表」（仅本周均分是平均分，其余列是原始总分） */}
        <PivotItem itemKey="summary" headerText="周汇总表">
          <GroupSummaryTab
            groupRows={groupRows}
            userGroupId={user?.groupId}
            autoPresent={autoPresentSummary}
          />
        </PivotItem>

        {/* 2026-12-17 凌晨：每周结算时定格评选的「标兵 / 之星」。
            接口首次加载失败（例如后端还没重启）时先不显示页签，避免线上出现坏页签；
            成功加载过一次后，偶发刷新失败仍保留上一次数据。 */}
        {awards && (
          <PivotItem itemKey="awards" headerText="标兵·之星">
            <AwardTab
              overview={awards}
              error={awardsError}
              userGroupId={user?.groupId}
              userId={user?.id}
            />
          </PivotItem>
        )}

        <PivotItem itemKey="archive" headerText="历史存档">
          <ArchiveTab
          onOpenGroupDetail={(gid, gname, range) => void loadGroupDetail(gid, gname, range)}
            archives={archives}
            archiveId={archiveId}
            onArchiveIdChange={setArchiveId}
            archiveDetail={archiveDetail}
            archiveLoading={archiveLoading}
            groups={groups}
            rows={rows}
            userId={user?.id}
            userGroupId={user?.groupId}
            canInspectDetail={canInspectDetail}
            canInspectGroup={canInspectGroup}
            onOpenDetail={openDetail}
            canManageScores={isSuperAdmin || hasCap('score:manage')}
            onArchivesChanged={loadArchives}
          />
        </PivotItem>
      </Pivot>

      <Separator />
      <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 8 }}>
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          提示：排名和总分是全班公开的；加减分明细只有本人、本组同学、小组长、积分员和班主任能看。
          积分默认<strong>手动结算</strong>，下面这个按钮就是结算入口（也可在「积分管理」页打开自动结算）。
        </Text>
        {isSuperAdmin && (
          <PrimaryButton
            text="手动结算本周积分"
            iconProps={{ iconName: 'History' }}
            onClick={async () => {
              if (!(await confirmDialog({ title: '结算本周积分', message: '确认将本周积分清零并存档吗？该操作不可撤销。', confirmText: '结算', danger: true }))) return;
              try {
                const result = await scoreService.triggerWeeklyReset();
                await alertDialog(`已归档 ${result.archivedCount} 条记录`, '结算完成');
                await load();
              } catch (err) {
                await alertDialog(getErrorMessage(err), '操作失败');
              }
            }}
          />
        )}
      </Stack>

      {/* 某位同学的积分明细（只有本人 / 本组 / 管理岗能点开） */}
      {groupTarget && (
        <GroupDetailDialog
          groupName={groupTarget.name}
          weekLabel={groupTarget.range ? `${String(groupTarget.range.from).slice(0, 10)} 那一周` : '本周'}
          detail={groupDetail}
          loading={groupDetailLoading}
          error={groupDetailError}
          onRetry={() => void loadGroupDetail(groupTarget.id, groupTarget.name, groupTarget.range)}
          onDismiss={() => setGroupTarget(null)}
        />
      )}

      <DetailDialog
        target={detailTarget}
        detail={detail}
        loading={detailLoading}
        error={detailError}
        archivedMode={detailArchivedMode}
        week={detailWeek}
        onDismiss={() => setDetailTarget(null)}
      />
    </Stack>
  );
};

export default Leaderboard;
