import {
  DetailsList,
  DetailsListLayoutMode,
  DocumentCard,
  DocumentCardTitle,
  IColumn,
  MessageBar,
  MessageBarType,
  SelectionMode,
  Separator,
  Stack,
  Text,
} from '@fluentui/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useRealtimeVersion } from '../hooks/useNotification';
import { getErrorMessage } from '../services/api';
import { useNavigate } from 'react-router-dom';
import * as announcementService from '../services/announcementService';
import * as dutyService from '../services/dutyService';
import * as groupService from '../services/groupService';
import * as scoreService from '../services/scoreService';
import LoadingSpinner from '../components/LoadingSpinner';
import ScoreBadge from '../components/ScoreBadge';
import Avatar from '../components/Avatar';
import { ANNOUNCEMENT_TYPE_LABEL } from '../utils/constants';
import { formatDateTime, scoreColor } from '../utils/format';
import type { Announcement, DutyRecord } from '../types';

/** 首页「最近积分变动」的统一展示行（老师看全班 / 学生看本组） */
type ScoreFeedRow = {
  id: number;
  createdAt: string;
  userName: string;
  groupName: string;
  subjectLabel: string;
  reason: string;
  value: number;
};

const StatCard = ({
  label,
  value,
  color = '#323130',
  hint,
  avatar,
  avatarSquare = false,
}: {
  label: string;
  value: string;
  color?: string;
  hint?: string;
  /** 有头像时显示在数值左边（2026-09-28 第 10 条：本周值日小组卡片带小组头像） */
  avatar?: string | null;
  avatarSquare?: boolean;
}) => (
  <DocumentCard styles={{ root: { minWidth: 180, flex: 1, background: 'rgba(255,255,255,0.88)', border: '1px solid rgba(255,255,255,0.75)', borderRadius: 14, boxShadow: '0 10px 30px rgba(15,34,54,0.06)' } }}>
    <DocumentCardTitle title={label} shouldTruncate showAsSecondaryTitle />
    <Stack tokens={{ padding: '0 16px 16px', childrenGap: 4 }}>
      <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 10 }}>
        {avatar && <Avatar src={avatar} name={value} size={36} square={avatarSquare} />}
        <Text styles={{ root: { fontSize: 28, fontWeight: 700, color } }}>{value}</Text>
      </Stack>
      {hint && (
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          {hint}
        </Text>
      )}
    </Stack>
  </DocumentCard>
);

const Dashboard = () => {
  const { user, hasCap } = useAuth();
  const version = useRealtimeVersion();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feed, setFeed] = useState<ScoreFeedRow[]>([]);
  /**
   * 有「积分管理」或「反馈处理」权限的人看全班动态，其他同学只看本组。
   * （2026-09-20：明细只给本人 / 本组同学 / 小组长 / 积分员 / 班主任看，
   *  所以这里去掉了 student:manage —— 班长看本组的就够了）
   */
  const canSeeAllScores = hasCap('score:manage') || hasCap('feedback:manage');
  const [feedScope, setFeedScope] = useState<'class' | 'group'>('class');
  const navigate = useNavigate();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  /** 点开的公告详情（2026-09-24：改成直接跳详情页，不再弹对话框） */
  const [duties, setDuties] = useState<DutyRecord[]>([]);
  const [groupCount, setGroupCount] = useState(0);
  const [myScore, setMyScore] = useState<number | null>(null);
  /**
   * 2026-12-04（站长）：卡片标题从「小组积分前三」改成「小组平均分前三」，
   * 数值也从总分换成平均分。原因：排行榜页 2026-12-02 已经把**平均分**定成小组的主指标
   * （平均分 → 总分 → 扣分少 → 组名），但这张首页卡片还在显示总分，
   * 于是出现了「第 2 名 70 分排在 77 分前面」的怪事——排序对，显示错。
   * 平均分算法和 `utils/ranking.ts` 的 groupAverage 保持一致（保留 2 位小数）。
   */
  const [topGroups, setTopGroups] = useState<
    { name: string; average: number; totalScore: number; memberCount: number }[]
  >([]);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [scorePage, announcementList, dutyOverview, groups, leaderboard, myGroup] = await Promise.all([
        canSeeAllScores ? scoreService.fetchScores({ pageSize: 8 }) : Promise.resolve(null),
        announcementService.fetchAnnouncements({ limit: 4 }),
        dutyService.fetchCurrentDuty().catch(() => null),
        groupService.fetchGroups().catch(() => []),
        scoreService.fetchGroupLeaderboard().catch(() => []),
        canSeeAllScores ? Promise.resolve(null) : groupService.fetchMyGroup().catch(() => null),
      ]);

      if (canSeeAllScores) {
        setFeed(
          (scorePage?.items ?? []).map((item) => ({
            id: item.id,
            createdAt: item.createdAt,
            userName: item.userName,
            groupName: item.groupName,
            subjectLabel: item.subjectLabel,
            reason: item.reason,
            value: item.value,
          })),
        );
        setFeedScope('class');
      } else {
        // 小组加减分只给本组看，所以首页也只列本组的记录
        setFeed(
          (myGroup?.records ?? []).slice(0, 8).map((item) => ({
            id: item.id,
            createdAt: item.createdAt,
            userName: item.userName,
            groupName: item.groupName ?? myGroup?.group?.name ?? '',
            subjectLabel: item.subjectLabel,
            reason: item.reason,
            value: item.value,
          })),
        );
        setFeedScope('group');
      }
      setAnnouncements(announcementList);
      setDuties(dutyOverview?.duties ?? []);
      setGroupCount(groups.length);
      setTopGroups(
        leaderboard.slice(0, 3).map((g) => ({
          name: g.groupName,
          // 组里没人就除以 0 → NaN，这里直接给 0，显示时再换成「—」
          average: g.memberCount > 0 ? Math.round((g.score / g.memberCount) * 100) / 100 : 0,
          totalScore: g.score,
          memberCount: g.memberCount,
        })),
      );

      if (user) {
        const detail = await scoreService.fetchUserScores(user.id).catch(() => null);
        setMyScore(detail?.current ?? null);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [user, canSeeAllScores]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const todayCount = useMemo(() => {
    const today = new Date().toDateString();
    return feed.filter((s) => new Date(s.createdAt).toDateString() === today).length;
  }, [feed]);

  const columns = useMemo<IColumn[]>(
    () => [
      { key: 'time', name: '时间', minWidth: 130, maxWidth: 150, onRender: (item: ScoreFeedRow) => formatDateTime(item.createdAt) },
      {
        key: 'user',
        name: '学生',
        minWidth: 100,
        maxWidth: 130,
        onRender: (item: ScoreFeedRow) => `${item.userName}（${item.groupName}）`,
      },
      { key: 'subject', name: '科目', minWidth: 60, maxWidth: 70, onRender: (item: ScoreFeedRow) => item.subjectLabel },
      { key: 'reason', name: '事由', minWidth: 160, maxWidth: 260, onRender: (item: ScoreFeedRow) => item.reason },
      {
        key: 'value',
        name: '分值',
        minWidth: 60,
        maxWidth: 70,
        onRender: (item: ScoreFeedRow) => <ScoreBadge value={item.value} />,
      },
    ],
    [],
  );

  if (loading) return <LoadingSpinner label="正在加载首页数据…" />;

  return (
    <Stack tokens={{ childrenGap: 20 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.warning} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}

      <Stack horizontal wrap tokens={{ childrenGap: 16 }}>
        <StatCard
          label="我的当前积分"
          value={myScore === null ? '—' : String(myScore)}
          color={myScore && myScore < 0 ? '#a80000' : myScore && myScore > 0 ? '#107c10' : '#323130'}
          hint={user?.groupName ? `所在小组：${user.groupName}` : '暂未分组，请联系班主任'}
        />
        {/* 2026-11-26：原来写「最近 8 条记录中今日发生条数」，太拗口 */}
        <StatCard label="今日积分变动" value={String(todayCount)} hint="今日记录（最近 8 条内）" />
        <StatCard label="班级小组数" value={String(groupCount)} hint="含全部已创建小组" />
        <StatCard
          label="本周值日小组"
          value={duties[0]?.groupName?.trim() || '未安排'}
          avatar={duties[0]?.groupAvatarUrl ?? undefined}
          avatarSquare
          color={duties[0]?.groupName?.trim() ? '#323130' : '#a80000'}
          hint={
            duties[0]
              ? `第 ${duties[0].weekNumber} 周起`
              : '还没设置：请到「值日安排」里选一个小组'
          }
        />
      </Stack>

      <Stack horizontal wrap tokens={{ childrenGap: 16 }}>
        <Stack className="glass-card" styles={{ root: { flex: 2, minWidth: 320, padding: 16 } }} tokens={{ childrenGap: 8 }}>
          <Stack horizontal horizontalAlign="space-between" verticalAlign="center">
            <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
              {feedScope === 'class' ? '全班最近积分变动' : '本组最近积分变动'}
            </Text>
            <Stack horizontal tokens={{ childrenGap: 12 }}>
              {feedScope === 'group' && (
                <Link to="/mygroup" style={{ color: '#0078d4', fontSize: 13 }}>
                  我的小组 →
                </Link>
              )}
              <Link to="/leaderboard" style={{ color: '#0078d4', fontSize: 13 }}>
                查看排行榜 →
              </Link>
            </Stack>
          </Stack>
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            {feedScope === 'class'
              ? '你有积分管理权限，这里显示全班的加减分记录。'
              : '小组加减分只有本组同学和老师能看到；全班都能看的事情会发在「公告」里。'}
          </Text>
          <Separator />
          {feed.length === 0 ? (
            <Text styles={{ root: { color: '#605e5c' } }}>本周还没有积分记录</Text>
          ) : (
            <DetailsList
              items={feed}
              columns={columns}
              selectionMode={SelectionMode.none}
              layoutMode={DetailsListLayoutMode.justified}
              compact
            />
          )}
        </Stack>

        <Stack className="glass-card" styles={{ root: { flex: 1, minWidth: 280, padding: 16 } }} tokens={{ childrenGap: 12 }}>
          <Stack horizontal horizontalAlign="space-between" verticalAlign="center">
            <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
              最新公告
            </Text>
            <Link to="/announcements" style={{ color: '#0078d4', fontSize: 13 }}>
              全部 →
            </Link>
          </Stack>
          {announcements.length === 0 && <Text styles={{ root: { color: '#605e5c' } }}>暂无公告</Text>}
          {announcements.map((item) => (
            <div
              key={item.id}
              className={`announcement-${item.type}`}
              style={{ paddingLeft: 10, paddingTop: 4, paddingBottom: 4, cursor: 'pointer' }}
              role="button"
              tabIndex={0}
              title="点一下看公告详情"
              // 2026-09-24：首页的最新公告可以直接点开看详情（不用再跳到公告页找）
              onClick={() => navigate(`/announcements/${item.id}`)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') navigate(`/announcements/${item.id}`);
              }}
            >
              <Text styles={{ root: { fontWeight: item.type === 'important' ? 600 : 500 } }}>
                [{ANNOUNCEMENT_TYPE_LABEL[item.type]}] {item.title}
              </Text>
              <div>
                <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                  {item.author?.name ?? '系统'} · {formatDateTime(item.createdAt)}
                </Text>
              </div>
            </div>
          ))}

          <Separator />
          <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
            小组平均分前三
          </Text>
          {topGroups.length === 0 && <Text styles={{ root: { color: '#605e5c' } }}>暂无数据</Text>}
          {topGroups.map((group, index) => (
            <Stack key={group.name} horizontal horizontalAlign="space-between" verticalAlign="center">
              <Text>
                {index + 1}. {group.name}
              </Text>
              {/* 悬停能看到「总分 / 人数」——首页位置紧，信息塞进 title 里 */}
              <Text
                title={`总分 ${group.totalScore} · ${group.memberCount} 人`}
                styles={{
                  root: {
                    color: group.memberCount > 0 ? scoreColor(group.average) : '#a19f9d',
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                  },
                }}
              >
                {group.memberCount > 0 ? group.average.toFixed(2) : '—'}
              </Text>
            </Stack>
          ))}
        </Stack>
      </Stack>

      {/* 2026-09-24：首页点公告改成直接跳公告详情页（和列表、通知弹窗一致），不再弹对话框 */}
    </Stack>
  );
};

export default Dashboard;
