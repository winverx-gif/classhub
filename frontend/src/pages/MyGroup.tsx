import {
  DefaultButton,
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
import * as groupService from '../services/groupService';
import { getErrorMessage } from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import ScoreBadge from '../components/ScoreBadge';
import { useAuth } from '../hooks/useAuth';
import { useRealtimeVersion } from '../hooks/useNotification';
import { resolveRoles, roleLabels } from '../utils/permissions';
import { formatDateTime } from '../utils/format';
import type { MyGroupMember, MyGroupRecord, MyGroupView } from '../types';

/** 统计小卡片 */
const StatCard = ({
  label,
  value,
  color = '#323130',
  hint,
  avatar,
}: {
  label: string;
  value: string;
  color?: string;
  hint?: string;
  /** 小组头像（选填，只有「我的小组」那张卡会传） */
  avatar?: string | null;
}) => (
  <DocumentCard styles={{ root: { minWidth: 170, flex: 1 } }}>
    <DocumentCardTitle title={label} shouldTruncate showAsSecondaryTitle />
    <Stack tokens={{ padding: '0 16px 16px', childrenGap: 4 }}>
      {avatar && (
        <img
          src={avatar}
          alt=""
          style={{ width: 48, height: 48, borderRadius: 12, objectFit: 'cover' }}
        />
      )}
      <Text styles={{ root: { fontSize: 26, fontWeight: 700, color } }}>{value}</Text>
      {hint && (
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          {hint}
        </Text>
      )}
    </Stack>
  </DocumentCard>
);

/** 我的小组：看自己所在的组、组内成员、本组加减分情况 */
const MyGroup = () => {
  const { user } = useAuth();
  const version = useRealtimeVersion();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<MyGroupView | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await groupService.fetchMyGroup());
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, version]);

  const memberColumns = useMemo<IColumn[]>(
    () => [
      { key: 'rank', name: '组内排名', minWidth: 70, maxWidth: 80, onRender: (_item, index) => (index ?? 0) + 1 },
      {
        key: 'name',
        name: '姓名',
        minWidth: 110,
        maxWidth: 170,
        onRender: (item: MyGroupMember) => (
          <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 6 }}>
            <Text styles={{ root: { fontWeight: item.id === user?.id ? 700 : 400 } }}>{item.name}</Text>
            {item.id === user?.id && (
              <Text variant="small" styles={{ root: { color: '#0078d4' } }}>
                （我）
              </Text>
            )}
            {item.isLeader && (
              <Text variant="small" styles={{ root: { color: '#107c10' } }}>
                组长
              </Text>
            )}
          </Stack>
        ),
      },
      { key: 'studentId', name: '学号', minWidth: 90, maxWidth: 130, onRender: (item: MyGroupMember) => item.studentId },
      {
        key: 'roles',
        name: '身份',
        minWidth: 110,
        maxWidth: 180,
        onRender: (item: MyGroupMember) => roleLabels(resolveRoles(item)),
      },
      {
        key: 'score',
        name: '当前积分',
        minWidth: 90,
        maxWidth: 110,
        onRender: (item: MyGroupMember) => <ScoreBadge value={item.score} />,
      },
    ],
    [user],
  );

  const recordColumns = useMemo<IColumn[]>(
    () => [
      { key: 'time', name: '时间', minWidth: 130, maxWidth: 150, onRender: (item: MyGroupRecord) => formatDateTime(item.createdAt) },
      { key: 'user', name: '同学', minWidth: 80, maxWidth: 120, onRender: (item: MyGroupRecord) => item.userName },
      { key: 'subject', name: '科目', minWidth: 60, maxWidth: 70, onRender: (item: MyGroupRecord) => item.subjectLabel },
      { key: 'reason', name: '事由', minWidth: 160, maxWidth: 280, onRender: (item: MyGroupRecord) => item.reason },
      {
        key: 'value',
        name: '分值',
        minWidth: 60,
        maxWidth: 70,
        onRender: (item: MyGroupRecord) => <ScoreBadge value={item.value} />,
      },
      { key: 'operator', name: '记录人', minWidth: 80, maxWidth: 120, onRender: (item: MyGroupRecord) => item.operatorName },
    ],
    [],
  );

  if (loading) return <LoadingSpinner label="正在加载我的小组…" />;

  if (!data?.group) {
    return (
      <Stack tokens={{ childrenGap: 16 }}>
        {error && (
          <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
            {error}
          </MessageBar>
        )}
        <Stack styles={{ root: { background: '#fff', padding: 24, borderRadius: 4 } }} tokens={{ childrenGap: 8 }}>
          <Text variant="xLarge" styles={{ root: { fontWeight: 700 } }}>
            我的小组
          </Text>
          <Text styles={{ root: { color: '#605e5c' } }}>
            你还没有加入任何小组。等班主任把你分到小组后，这里就会显示你的小组、组里的同学和大家的加减分情况。
          </Text>
          <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
            想知道全班情况可以去看 <Link to="/leaderboard">排行榜</Link>。
          </Text>
        </Stack>
      </Stack>
    );
  }

  return (
    <Stack tokens={{ childrenGap: 16 }}>
      {error && (
        <MessageBar messageBarType={MessageBarType.error} onDismiss={() => setError(null)}>
          {error}
        </MessageBar>
      )}

      <PageHeader
        title="我的小组"
        subtitle="这里只显示你自己小组的情况，全班的排名请看「排行榜」"
      >
        <DefaultButton text="刷新" iconProps={{ iconName: 'Refresh' }} onClick={() => void load()} />
      </PageHeader>

      <Stack horizontal wrap tokens={{ childrenGap: 16 }}>
        <StatCard
          label="我的小组"
          value={data.group.name}
          hint={`组员 ${data.members.length} 人`}
          // 2026-09-23：列表接口不再传 base64 头像，改用可缓存的图片地址
          avatar={data.group.avatarUrl ?? data.group.avatar}
        />
        <StatCard
          label="小组总分"
          value={`${data.totalScore > 0 ? '+' : ''}${data.totalScore}`}
          color={data.totalScore > 0 ? '#107c10' : data.totalScore < 0 ? '#a80000' : '#323030'}
          hint="全组同学本周积分之和"
        />
        <StatCard
          label="小组排名"
          // 2026-09-30（站长第 4 条）：「暂无排名」只出现在这一张卡上——
          // 本周本组一条积分记录都没有（刚结算完 / 开学初）时名次没意义，显示灰字；
          // 只要本周有记录（哪怕加起来是 0 分）就照显真实名次。
          value={data.hasScores === false ? '暂无排名' : data.rank ? `第 ${data.rank} 名` : '—'}
          color={data.hasScores === false ? '#a19f9d' : '#0078d4'}
          hint={
            data.hasScores === false
              ? '本周本组还没有积分记录'
              : data.groupCount
                ? `共 ${data.groupCount} 个小组`
                : undefined
          }
        />
        <StatCard label="组长" value={data.group.leaderName ?? '未设置'} hint="负责本组组名、头像与日常事务" />
      </Stack>

      <Stack styles={{ root: { background: '#fff', padding: 16, borderRadius: 4 } }} tokens={{ childrenGap: 8 }}>
        <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
          组内成员（按积分排序）
        </Text>
        <DetailsList
          items={data.members}
          columns={memberColumns}
          selectionMode={SelectionMode.none}
          layoutMode={DetailsListLayoutMode.justified}
          setKey="my-group-members"
        />
      </Stack>

      <Stack styles={{ root: { background: '#fff', padding: 16, borderRadius: 4 } }} tokens={{ childrenGap: 8 }}>
        <Stack horizontal horizontalAlign="space-between" verticalAlign="center">
          <Text variant="large" styles={{ root: { fontWeight: 600 } }}>
            本组最近的加减分
          </Text>
          <Link to="/leaderboard" style={{ color: '#0078d4', fontSize: 13 }}>
            查看全班排行榜 →
          </Link>
        </Stack>
        <Separator />
        {data.records.length === 0 ? (
          <Text styles={{ root: { color: '#605e5c' } }}>本周还没有本组的积分记录</Text>
        ) : (
          <DetailsList
            items={data.records}
            columns={recordColumns}
            selectionMode={SelectionMode.none}
            layoutMode={DetailsListLayoutMode.justified}
            compact
          />
        )}
      </Stack>
    </Stack>
  );
};

export default MyGroup;
