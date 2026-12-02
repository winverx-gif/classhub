import {
  DetailsList,
  DetailsListLayoutMode,
  DetailsRow,
  IColumn,
  IDetailsRowProps,
  SelectionMode,
  Stack,
  Text,
} from '@fluentui/react';
import { useMemo } from 'react';
import Avatar from '../Avatar';
import DetailCell from './DetailCell';
import FilterSearchBox from '../FilterSearchBox';
import Podium from '../Podium';
import ScoreBadge from '../ScoreBadge';
import { formatScore, scoreColor } from '../../utils/format';
import type { GroupLeaderboardRow } from '../../types';

interface Props {
  groupRows: GroupLeaderboardRow[];
  groupKeyword: string;
  onGroupKeywordChange: (value: string) => void;
  /** 当前登录用户的小组 id（高亮「我的组」） */
  userGroupId?: number | null;
  /** 能不能看某个小组的明细（本人组 / 小组长 / 积分员 / 反馈处理 / 超管） */
  canInspectGroup: (groupId: number) => boolean;
  /** 点「看明细」= 直接打开整组合并明细 */
  onOpenGroupDetail: (groupId: number, groupName?: string) => void;
}

/** 小组排行榜（2026-10-15 从 Leaderboard 拆出；2026-09-29 第 4 条起支持搜索） */
const GroupRankingTab = ({
  groupRows,
  groupKeyword,
  onGroupKeywordChange,
  userGroupId,
  canInspectGroup,
  onOpenGroupDetail,
}: Props) => {
  /** 把自己所在小组那一行标出来（浅蓝底 + 粗体） */
  const onRenderRow = (props?: IDetailsRowProps) => {
    if (!props) return null;
    const row = props.item as GroupLeaderboardRow;
    const isMine = Boolean(userGroupId) && row.groupId === userGroupId;
    return <DetailsRow {...props} styles={isMine ? { root: { background: '#e8f2fb' } } : undefined} />;
  };

  const columns = useMemo<IColumn[]>(
    () => [
      {
        key: 'rank',
        name: '排名',
        minWidth: 60,
        maxWidth: 70,
        // 2026-09-30（站长第 4 条）：全班排行榜恢复成正常名次，不再显示「暂无排名」
        onRender: (item: GroupLeaderboardRow) => item.rank,
      },
      {
        key: 'avatar',
        name: '',
        minWidth: 46,
        maxWidth: 46,
        // 2026-09-28（站长第 5 条）：小组榜也要有小组头像（圆角方形，和学生头像区分开）
        onRender: (item: GroupLeaderboardRow) => (
          <Avatar src={item.avatarUrl} name={item.groupName} size={32} square />
        ),
      },
      {
        key: 'name',
        name: '小组',
        minWidth: 120,
        maxWidth: 200,
        onRender: (item: GroupLeaderboardRow) =>
          item.groupId === userGroupId ? (
            <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 6 }}>
              <Text styles={{ root: { fontWeight: 700, color: '#0078d4' } }}>{item.groupName}</Text>
              <Text variant="small" styles={{ root: { color: '#0078d4' } }}>
                我的组
              </Text>
            </Stack>
          ) : (
            item.groupName
          ),
      },
      { key: 'members', name: '人数', minWidth: 60, maxWidth: 80, onRender: (item: GroupLeaderboardRow) => item.memberCount },
      {
        // 2026-12-02 站长：平均分是主指标，用原来「小组总分」那种**绿色大号**样式；总分配灰字
        key: 'average',
        name: '平均分',
        minWidth: 96,
        maxWidth: 120,
        onRender: (item: GroupLeaderboardRow) => {
          if (item.memberCount <= 0) return <Text styles={{ root: { color: '#a19f9d' } }}>—</Text>;
          const average = item.score / item.memberCount;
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
        key: 'score',
        name: '小组总分',
        minWidth: 96,
        maxWidth: 115,
        // 2026-12-02 站长：总和平均分换个样式——总分就用原来平均分那种灰色小字
        onRender: (item: GroupLeaderboardRow) => (
          <Text styles={{ root: { fontWeight: 600, color: '#605e5c' } }}>{formatScore(item.score)}</Text>
        ),
      },
      {
        key: 'deduction',
        name: '本周扣分',
        minWidth: 90,
        maxWidth: 120,
        // 并列时用来分先后：没有扣分记录的组排前面，所以把扣分摆出来给大家看
        onRender: (item: GroupLeaderboardRow) =>
          item.hasDeduction ? (
            <ScoreBadge value={item.deductionTotal} />
          ) : (
            <Text variant="small" styles={{ root: { color: '#107c10' } }}>
              没扣过
            </Text>
          ),
      },
      {
        key: 'detail',
        name: '明细',
        minWidth: 110,
        maxWidth: 130,
        // 2026-10-18：不再跳去学生榜，直接开「整组合并明细」弹窗
        // 2026-10-18 晚：没权限的组显示灰字「不可见」，不再让同学点了才吃 403
        onRender: (item: GroupLeaderboardRow) => (
          <DetailCell
            allowed={canInspectGroup(item.groupId)}
            onClick={() => onOpenGroupDetail(item.groupId, item.groupName)}
            title="看这一组的加减分明细"
          />
        ),
      },
    ],
    [userGroupId, canInspectGroup, onOpenGroupDetail],
  );

  const trimmed = groupKeyword.trim();
  const filtered = trimmed
    ? groupRows.filter((g) => `${g.groupName}${g.memberCount}`.includes(trimmed))
    : groupRows;
  const podiumRows = trimmed ? [] : filtered.filter((row) => row.rank > 0 && row.rank <= 3);

  return (
    <Stack tokens={{ childrenGap: 8, padding: '12px 0' }}>
      <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
        蓝色底纹、带「我的组」标记的就是你所在的小组。<br />
        <strong>小组排行规则</strong>（2026-12-02 更新，依次比较，共 4 级）：
        ① <strong>平均分高</strong>的在前（总分÷人数，精确到 0.01）；
        ② 平均分相同 → <strong>总分高</strong>的在前；
        ③ 再相同 → <strong>扣分少</strong>的在前；
        ④ 再相同 → 按<strong>组名首字</strong>排。四条都一样才并列（同名次、不跳号：5、5、6）。<br />
        <strong>加减分明细</strong>只有<strong>本人、本组同学、小组长、积分员和班主任</strong>能看，
        别组的「看明细」那一列会显示灰色「不可见」（后端也会再拦一次）。
      </Text>
      {/* 2026-09-29（站长第 4 条）：小组榜也能搜（按组名 / 人数） */}
      <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 12 }}>
        <FilterSearchBox
          label="搜索小组"
          placeholder="组名 / 人数"
          value={groupKeyword}
          onChange={onGroupKeywordChange}
        />
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          共 {filtered.length} 个小组{trimmed ? '（已按关键词筛选）' : ''}
        </Text>
      </Stack>

      {/* 2026-09-28（站长第 6 条）：小组前三名也做领奖台（小组头像 + 组名 + 总分） */}
      {podiumRows.length >= 3 && (
        <Podium
          entries={podiumRows.map((r) => ({
            key: r.groupId,
            name: r.groupName,
            sub: `${r.memberCount} 人 · 总分 ${formatScore(r.score)}`,
            score: r.memberCount > 0 ? r.score / r.memberCount : 0,
            scoreText: (r.memberCount > 0 ? r.score / r.memberCount : 0).toFixed(2),
            avatarSrc: r.avatarUrl,
            square: true,
            rank: r.rank,
            highlight: r.groupId === userGroupId,
            // 2026-09-30（站长第 1 条）：小组领奖台也点得进明细
            // 2026-10-18 晚：没权限就不给按钮（Podium 不传 onDetail 就不渲染）
            onDetail: canInspectGroup(r.groupId) ? () => onOpenGroupDetail(r.groupId) : undefined,
          }))}
        />
      )}
      <DetailsList
        items={filtered}
        columns={columns}
        selectionMode={SelectionMode.none}
        layoutMode={DetailsListLayoutMode.justified}
        onRenderRow={onRenderRow}
        setKey="group-leaderboard"
      />
    </Stack>
  );
};

export default GroupRankingTab;
