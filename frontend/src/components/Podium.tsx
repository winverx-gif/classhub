/**
 * 领奖台（2026-09-28 新增，站长第 6 条；2026-09-30 晚按站长反馈重做）
 *
 * 学生排行榜 / 小组排行榜 / 历史存档里，「名次 ≤ 3」的条目都用它渲染。
 *
 * 2026-09-30 晚的第 2 版（站长原话：「并列的人都要能展示在颁奖台上，同时不拥挤」）：
 * - 结构改成**按名次分层的台子**：第 1 名一行（金色、最高）→ 第 2 名一行（银色）→
 *   第 3 名一行（铜色、最矮），从上到下就是名次顺序。
 * - **同一个名次的人全部站在同一块台子上**（并列第 1 就有几个人一起站金色台子），
 *   台子的宽度跟着人数自动变宽；一行里人太多会自动换行，手机上也不会挤。
 * - 不再有「台下另外列一行」的并列选手（上一版那样，站长觉得别扭）。
 * - 奖牌和台子上的号码都按**名次**给：两个并列第 1 都是 🥇，都站在写着「1」的台子上。
 * - 高亮「我 / 我的组」：学生显示「（我）」，小组（square）显示「（我的组）」。
 *
 * 调用方的约定：直接传「所有名次 ≤ 3 的条目」，并且列表只显示「名次 > 3」的行 ——
 * 这样台上和列表不会重复，也不会有人既不上台、也不进列表。
 */
import { DefaultButton, Stack, Text } from '@fluentui/react';
import Avatar from './Avatar';
import ScoreBadge from './ScoreBadge';
import { scoreColor } from '../utils/format';

export interface PodiumEntry {
  key: string | number;
  /** 姓名 / 小组名 */
  name: string;
  /** 名字下面的小字（昵称 · 学号 / 人数等） */
  sub?: string;
  score: number;
  /**
   * 大数字的显示文本（2026-12-02）：小组榜改为按平均分排名后，要显示「11.00」这种两位小数，
   * 不能再用 ScoreBadge 的整数格式。传了它就用它，没传还是走 ScoreBadge（学生榜不受影响）。
   */
  scoreText?: string;
  avatarSrc?: string | null;
  /** 小组头像用圆角方形 */
  square?: boolean;
  /** 高亮「我」或「我的组」 */
  highlight?: boolean;
  /** 名次（1 / 2 / 3；没传就按顺序补） */
  rank?: number;
  /** 点「看明细」做什么 */
  onDetail?: () => void;
}

const MEDALS = ['🥇', '🥈', '🥉'];

/** 每级台子：颜色、高度、最小宽度（人数多时台子会跟着变宽，这里只是下限） */
const RANK_PLATFORM = [
  { background: 'linear-gradient(180deg,#f7d774,#d4a017)', height: 54, minWidth: 132 },
  { background: 'linear-gradient(180deg,#e9e9e9,#a6a6a6)', height: 42, minWidth: 116 },
  { background: 'linear-gradient(180deg,#ecc19c,#b06c3a)', height: 32, minWidth: 104 },
];

/** 每级台子上的人：头像大小、名字字号、卡片宽度 */
const RANK_SIZE = [
  { avatar: 60, name: 15, width: 124 },
  { avatar: 52, name: 14, width: 112 },
  { avatar: 46, name: 13, width: 108 },
];

const Podium = ({ entries }: { entries: PodiumEntry[] }) => {
  if (entries.length === 0) return null;

  // 名次由后端算好（并列不跳号）；万一调用方没传，就按顺序补一个 1、2、3…
  const ranked = entries.map((entry, index) => ({
    ...entry,
    rank: entry.rank && entry.rank > 0 ? entry.rank : index + 1,
  }));

  // 1 / 2 / 3 名各一行：并列的人都在同一行、同一块台子上
  const rows = [1, 2, 3]
    .map((rank) => ({ rank, people: ranked.filter((entry) => entry.rank === rank) }))
    .filter((row) => row.people.length > 0);

  return (
    <Stack tokens={{ childrenGap: 10 }} styles={{ root: { padding: '4px 4px 0' } }}>
      {rows.map((row) => {
        const platform = RANK_PLATFORM[row.rank - 1];
        const size = RANK_SIZE[row.rank - 1];
        return (
          // 一行 = 这一级台子上的人 + 台子本身。
          // 容器宽度是「内容宽度」（fit-content），所以一个人时台子窄、
          // 三个人并列时台子就变宽，人和台子始终对得上，也不会互相挤。
          <div
            key={row.rank}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              width: 'fit-content',
              maxWidth: '100%',
              margin: '0 auto',
            }}
          >
            <Stack
              horizontal
              wrap
              horizontalAlign="center"
              verticalAlign="end"
              tokens={{ childrenGap: 10 }}
              styles={{ root: { padding: '0 8px' } }}
            >
              {row.people.map((entry) => (
                <Stack
                  key={entry.key}
                  horizontalAlign="center"
                  tokens={{ childrenGap: 3 }}
                  styles={{ root: { width: size.width } }}
                >
                  <Text styles={{ root: { fontSize: size.name + 7, lineHeight: '22px' } }}>
                    {MEDALS[row.rank - 1]}
                  </Text>
                  <Avatar src={entry.avatarSrc} name={entry.name} size={size.avatar} square={entry.square} />
                  <Text
                    styles={{
                      root: {
                        fontWeight: 700,
                        fontSize: size.name,
                        textAlign: 'center',
                        color: entry.highlight ? '#0078d4' : '#323130',
                        wordBreak: 'break-all',
                      },
                    }}
                  >
                    {entry.name}
                    {entry.highlight ? (entry.square ? '（我的组）' : '（我）') : ''}
                  </Text>
                  {entry.sub && (
                    <Text variant="small" styles={{ root: { color: '#605e5c', textAlign: 'center' } }}>
                      {entry.sub}
                    </Text>
                  )}
                  {entry.scoreText ? (
                    <Text
                      styles={{
                        root: {
                          color: scoreColor(entry.score),
                          fontWeight: 600,
                          fontSize: row.rank === 1 ? 20 : 14,
                          fontVariantNumeric: 'tabular-nums',
                        },
                      }}
                    >
                      {entry.scoreText}
                    </Text>
                  ) : (
                    <ScoreBadge value={entry.score} size={row.rank === 1 ? 'large' : undefined} />
                  )}
                  {entry.onDetail && (
                    <DefaultButton
                      text="看明细"
                      onClick={entry.onDetail}
                      styles={{ root: { height: 24, minWidth: 0, padding: '0 8px' } }}
                    />
                  )}
                </Stack>
              ))}
            </Stack>

            {/* 台子：宽度撑满上面那一行（alignSelf: stretch），号码就是名次 */}
            <div
              style={{
                alignSelf: 'stretch',
                minWidth: platform.minWidth,
                height: platform.height,
                background: platform.background,
                borderRadius: '8px 8px 0 0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text styles={{ root: { color: '#ffffff', fontWeight: 700, fontSize: 16 } }}>{row.rank}</Text>
            </div>
          </div>
        );
      })}
    </Stack>
  );
};

export default Podium;
