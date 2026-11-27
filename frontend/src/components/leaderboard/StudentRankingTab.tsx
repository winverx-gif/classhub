import {
  DefaultButton,
  DetailsList,
  DetailsListLayoutMode,
  Dropdown,
  IColumn,
  SelectionMode,
  Stack,
  Text,
} from '@fluentui/react';
import { useMemo } from 'react';
import Avatar from '../Avatar';
import FilterSearchBox from '../FilterSearchBox';
import Podium from '../Podium';
import ScoreBadge from '../ScoreBadge';
import DetailCell from './DetailCell';
import ScoreBar from './ScoreBar';
import type { Group, LeaderboardRow } from '../../types';

interface Props {
  /** 全班所有条目（只用来显示「共 N 人」） */
  rows: LeaderboardRow[];
  /** 搜索过滤之后的条目（排名仍是全班的名次） */
  visibleRows: LeaderboardRow[];
  groups: Group[];
  groupId: number | null;
  onGroupIdChange: (id: number | null) => void;
  keyword: string;
  onKeywordChange: (value: string) => void;
  /** 积分区间条的基准值（全班绝对值最大分） */
  maxScore: number;
  /** 当前登录用户的 id / 小组 id（用来高亮「我」「我的组」） */
  userId?: number;
  userGroupId?: number | null;
  /** 能不能看某个人的加减分明细 */
  canInspectDetail: (row: LeaderboardRow) => boolean;
  onOpenDetail: (row: LeaderboardRow) => void;
}

/** 学生排行榜（2026-10-15 从 Leaderboard 拆出） */
const StudentRankingTab = ({
  rows,
  visibleRows,
  groups,
  groupId,
  onGroupIdChange,
  keyword,
  onKeywordChange,
  maxScore,
  userId,
  userGroupId,
  canInspectDetail,
  onOpenDetail,
}: Props) => {
  const columns = useMemo<IColumn[]>(
    () => [
      {
        key: 'rank',
        name: '排名',
        minWidth: 60,
        maxWidth: 70,
        isResizable: true,
        // 2026-09-30（站长第 4 条）：全班排行榜恢复成正常名次，不再显示「暂无排名」
        onRender: (item: LeaderboardRow) => (
          <Text
            styles={{
              root: {
                fontWeight: 700,
                color: item.rank <= 3 ? '#0078d4' : '#323130',
                fontSize: item.rank <= 3 ? 16 : 14,
              },
            }}
          >
            {item.rank <= 3 ? ['🥇', '🥈', '🥉'][item.rank - 1] : item.rank}
          </Text>
        ),
      },
      {
        key: 'avatar',
        name: '',
        minWidth: 46,
        maxWidth: 46,
        // 2026-09-28：头像统一走 components/Avatar（没上传头像的显示名字首字，不再是同一个灰圈）
        onRender: (item: LeaderboardRow) => <Avatar src={item.avatarUrl} name={item.name} size={32} />,
      },
      {
        key: 'name',
        name: '姓名',
        minWidth: 100,
        maxWidth: 140,
        isResizable: true,
        onRender: (item: LeaderboardRow) => item.name,
      },
      {
        // 2026-09-20：ID（昵称）单独开一列，放在姓名后面；不再写成「姓名（昵称）」
        key: 'nickname',
        name: 'ID（昵称）',
        minWidth: 100,
        maxWidth: 150,
        isResizable: true,
        onRender: (item: LeaderboardRow) =>
          item.nickname ? (
            item.nickname
          ) : (
            <Text variant="small" styles={{ root: { color: '#a19f9d' } }}>
              未设置
            </Text>
          ),
      },
      { key: 'studentId', name: '学号', minWidth: 100, maxWidth: 140, isResizable: true, onRender: (item) => item.studentId },
      {
        key: 'group',
        name: '小组',
        minWidth: 80,
        maxWidth: 140,
        isResizable: true,
        // 自己所在的小组加个标注，一眼能看出来
        onRender: (item: LeaderboardRow) =>
          item.groupId && item.groupId === userGroupId
            ? `${item.groupName ?? ''}（我的组）`
            : item.groupName ?? '未分组',
      },
      {
        key: 'score',
        name: '当前积分',
        minWidth: 90,
        maxWidth: 110,
        isResizable: true,
        // 正数绿色 #107c10，负数红色 #a80000，零分默认色
        onRender: (item: LeaderboardRow) => <ScoreBadge value={item.score} size="large" />,
      },
      {
        key: 'deduction',
        name: '本周扣分',
        minWidth: 90,
        maxWidth: 110,
        // 同分时按扣分多少分先后，所以把扣分摆出来给大家看
        onRender: (item: LeaderboardRow) =>
          item.hasDeduction ? (
            <ScoreBadge value={item.deductionTotal} />
          ) : (
            <Text variant="small" styles={{ root: { color: '#107c10' } }}>
              没扣过
            </Text>
          ),
      },
      {
        key: 'bar',
        name: '积分区间（左负右正）',
        minWidth: 160,
        maxWidth: 260,
        onRender: (item: LeaderboardRow) => <ScoreBar value={item.score} max={maxScore} />,
      },
      {
        key: 'detail',
        name: '明细',
        minWidth: 90,
        maxWidth: 110,
        // 只有本人 / 本组同学 / 小组长 / 积分员 / 班主任能看某个人的加减分明细
        // 2026-10-18 晚：统一走 DetailCell（没权限＝灰字「不可见」+ 悬停说明）
        onRender: (item: LeaderboardRow) => (
          <DetailCell
            allowed={canInspectDetail(item)}
            compact
            onClick={() => onOpenDetail(item)}
            title="看这位同学的加减分明细"
          />
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [maxScore, userId, userGroupId, canInspectDetail],
  );

  // 2026-09-30（站长第 2 条）：同分并列的人都要上台 ——「名次 ≤ 3」的全部上台。
  // 搜索时不显示领奖台（列表就是搜索结果）。
  const podiumRows = keyword.trim() ? [] : visibleRows.filter((row) => row.rank > 0 && row.rank <= 3);

  return (
    <Stack tokens={{ childrenGap: 8, padding: '12px 0' }}>
      <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
        共 {rows.length} 人（默认显示<strong>全班所有人</strong>的排名，所有人都能看）。
        正分显示绿色（#107c10），负分显示红色（#a80000）；「积分区间」以中线为 0，正分往右、负分往左。
        <br />
        <strong>同分怎么排</strong>：先比总分，一样时<strong>本周扣分少的排前面</strong>（没扣过＝0，最靠前）；
        分数和扣分都一样才算并列（同名次，不跳号：两个人并列第 1，下一个就是第 2 名）；
        并列的人按学号从小到大排（学号按数值比：7 在 17 前面）。
        数据随积分操作实时更新。<br />
        <strong>排名和分数所有人都能看；但每个人的加减分「明细」</strong>
        只有<strong>本人、本组同学、小组长、积分员和班主任</strong>能看（表格最后一列的「看明细」按钮）。
      </Text>

      {/* 2026-09-28（站长第 6 条）：前三名做成领奖台（头像 + 名字 + 分数），其余是普通列表 */}
      {podiumRows.length >= 3 && (
        <Podium
          entries={podiumRows.map((r) => ({
            key: r.userId,
            name: r.name,
            sub: `${r.nickname ?? '未设置昵称'} · 学号 ${r.studentId}`,
            score: r.score,
            avatarSrc: r.avatarUrl,
            rank: r.rank,
            highlight: r.userId === userId,
            // 2026-09-30（站长第 1 条）：台上的人也能点开明细
            // 2026-10-18 晚：看不见的人（别组）台上就不给按钮，列里也是「不可见」
            onDetail: canInspectDetail(r) ? () => onOpenDetail(r) : undefined,
          }))}
        />
      )}

      {/* 小组筛选 + 搜人：只放在学生排行榜里（小组榜本身是按组排名，不需要筛） */}
      <Stack horizontal wrap verticalAlign="end" tokens={{ childrenGap: 12 }}>
        <Dropdown
          label="小组筛选"
          styles={{ root: { width: 200 } }}
          placeholder="全班"
          options={[{ key: 0, text: '全班' }, ...groups.map((g) => ({ key: g.id, text: g.name }))]}
          selectedKey={groupId ?? 0}
          onChange={(_e, option) => onGroupIdChange(option?.key ? Number(option.key) : null)}
        />
        <FilterSearchBox
          label="搜索学生"
          placeholder="输入姓名 / ID / 学号"
          value={keyword}
          onChange={onKeywordChange}
        />
        {keyword.trim() && <DefaultButton text="清除搜索" onClick={() => onKeywordChange('')} />}
      </Stack>

      {keyword.trim() && (
        <Text variant="small" styles={{ root: { color: '#0078d4' } }}>
          搜到 {visibleRows.length} 人（排名仍是全班的名次）
        </Text>
      )}

      <DetailsList
        items={visibleRows}
        columns={columns}
        selectionMode={SelectionMode.none}
        layoutMode={DetailsListLayoutMode.justified}
        setKey="student-leaderboard"
      />
    </Stack>
  );
};

export default StudentRankingTab;
