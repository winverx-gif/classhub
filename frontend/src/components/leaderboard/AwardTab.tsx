import { MessageBar, MessageBarType, Stack, Text } from '@fluentui/react';
import type {
  AwardSnapshot,
  AwardsOverview,
  GroupAwardSlot,
  GroupAwardWinner,
  StudentAwardSlot,
  StudentAwardWinner,
} from '../../types';

interface Props {
  overview: AwardsOverview | null;
  error?: string | null;
  /** 高亮「我的组」 */
  userGroupId?: number | null;
  /** 高亮「本人」 */
  userId?: number | null;
}

const groupScoreText = (slot: GroupAwardSlot, winner: GroupAwardWinner): string =>
  `${slot.key === 'discipline' ? '纪律' : '卫生'}得分 ${winner.value}`;

const studentScoreText = (slot: StudentAwardSlot, winner: StudentAwardWinner): string => {
  switch (slot.key) {
    case 'progress':
      return `本周 ${winner.totalScore} 分，上一轮 ${winner.previousTotal ?? 0} 分，进步 +${winner.value}`;
    case 'dedication':
      return `卫生 ${winner.hygiene ?? 0} + 活动 ${winner.activity ?? 0} = ${winner.value}`;
    case 'discipline':
      return `纪律得分 ${winner.value}`;
    case 'hygiene':
      return `卫生得分 ${winner.value}`;
    case 'academic':
      return `学业得分 ${winner.value}`;
    default:
      return `${winner.value} 分`;
  }
};

const GroupAwardCard = ({
  slot,
  userGroupId,
}: {
  slot: GroupAwardSlot;
  userGroupId?: number | null;
}) => {
  const winner = slot.winner;
  const isMine = Boolean(winner && userGroupId && winner.groupId === userGroupId);
  const members = winner
    ? winner.members.filter((member) => member.id !== winner.leader?.id)
    : [];

  return (
    <div className="award-tile">
      <div className="award-tag">{slot.label}</div>
      {winner ? (
        <>
          <div className="award-person-name">
            {winner.groupName}
            {isMine && <span className="award-me-tag">我的组</span>}
          </div>
          <div className="award-score">{groupScoreText(slot, winner)}</div>
          <div className="award-person-sub">组长：{winner.leader?.name ?? '未设置'}</div>
          <div className="award-person-sub award-members">
            组员：{members.length > 0 ? members.map((member) => member.name).join('、') : '暂无'}
          </div>
        </>
      ) : (
        <div className="award-empty">暂无</div>
      )}
    </div>
  );
};

const StudentAwardCard = ({
  slot,
  userId,
}: {
  slot: StudentAwardSlot;
  userId?: number | null;
}) => {
  const winner = slot.winner;
  const isSelf = Boolean(winner && userId && winner.userId === userId);

  return (
    <div className="award-tile">
      <div className="award-tag">{slot.label}</div>
      {winner ? (
        <>
          <div className="award-person-name">
            {winner.name}
            {isSelf && <span className="award-me-tag">本人</span>}
          </div>
          <div className="award-person-sub">
            {winner.groupName ?? '未分组'} · 学号 {winner.studentId}
          </div>
          <div className="award-score">{studentScoreText(slot, winner)}</div>
        </>
      ) : (
        <div className="award-empty">暂无</div>
      )}
    </div>
  );
};

export const AwardSnapshotView = ({
  snapshot,
  userGroupId,
  userId,
}: {
  snapshot: AwardSnapshot;
  userGroupId?: number | null;
  userId?: number | null;
}) => (
  <>
    <div className="award-subheading">小组标兵</div>
    <div className="award-grid award-grid-groups">
      {snapshot.groupAwards.map((slot) => (
        <GroupAwardCard key={slot.key} slot={slot} userGroupId={userGroupId} />
      ))}
    </div>
    <div className="award-subheading">个人之星</div>
    <div className="award-grid">
      {snapshot.studentAwards.map((slot) => (
        <StudentAwardCard key={slot.key} slot={slot} userId={userId} />
      ))}
    </div>
  </>
);

/**
 * 标兵 / 之星评选页签（2026-12-16 深夜新增）
 *
 * 站长口径：每周评选一次，积分什么时候清空（结算）就什么时候定格。
 * 2026-12-25：这个页签只展示「本轮（未结算）实时结果」；
 * 已经结算的历史评选统一归到「历史存档」页签里按周查看。
 */
const AwardTab = ({ overview, error, userGroupId, userId }: Props) => {

  return (
    <Stack tokens={{ childrenGap: 12, padding: '12px 0' }}>
      <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
        每周评选一次，<strong>积分结算（清零）时定格</strong>；平时先显示本轮暂时领先的名单。
        所有分数都是原始总分，不是平均分。已经结算的历史评选请到「历史存档」里按周查看。
      </Text>

      {error && (
        <MessageBar messageBarType={MessageBarType.warning}>
          评选数据加载失败：{error}
          {error.includes('404') ? '（如果刚更新过网站，请让管理员重启后台后再试）' : ''}
        </MessageBar>
      )}

      {!overview ? (
        <Text variant="small">正在加载评选结果…</Text>
      ) : (
        <>
          <div className="glass-card award-section">
            <div className="award-section-title">“标兵”“之星”评选</div>
            <div className="award-section-subtitle">
              本轮（未结算）· 第 {overview.current.weekNumber} 周 · 结算时会定格并存档
            </div>
            <AwardSnapshotView
              snapshot={overview.current}
              userGroupId={userGroupId}
              userId={userId}
            />
          </div>

          <div className="award-rule-note">
            评选规则：纪律 / 卫生标兵看小组该方面的原始总分；纪律 / 卫生 / 勤学之星看个人该方面原始总分；
            奉献之星 = 卫生 + 活动；奋进之星 = 本轮总分 − 上一轮总分（需要有进步）。
            每个奖只评 1 个，并列按「本轮总分 → 扣分少 → 学号 / 组名」排；该项没有正分时该奖空着。
            第一次结算之前还没有上一轮数据，奋进之星会先空着。
          </div>
        </>
      )}
    </Stack>
  );
};

export default AwardTab;
