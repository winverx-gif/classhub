import {
  Dialog,
  DialogType,
  IColumn,
  MessageBar,
  MessageBarType,
  Stack,
  Text,
} from '@fluentui/react';
import { useMemo } from 'react';
import LoadingSpinner from '../LoadingSpinner';
import ResponsiveList from '../ResponsiveList';
import ScoreBadge from '../ScoreBadge';
import { formatDate, formatDateTime } from '../../utils/format';
import type { LeaderboardRow, UserScoreDetail } from '../../types';

interface Props {
  /** 正在看谁（null = 弹窗关闭） */
  target: LeaderboardRow | null;
  detail: UserScoreDetail | null;
  loading: boolean;
  error: string | null;
  /** true = 从「历史存档」点开的（含已归档记录、且限定某一周） */
  archivedMode: boolean;
  /** 存档模式下限定的那一周（from = 那一周的周一 00:00，to = 下周一 00:00） */
  week: { from: string; to: string } | null;
  onDismiss: () => void;
}

/**
 * 某位同学的积分明细弹窗（从 Leaderboard 拆出来，2026-10-15）。
 * 只有本人 / 本组同学 / 小组长 / 积分员 / 班主任能点开（调用方先判权限）。
 */
const DetailDialog = ({ target, detail, loading, error, archivedMode, week, onDismiss }: Props) => {
  const columns = useMemo<IColumn[]>(
    () => [
      {
        key: 'time',
        name: '时间',
        minWidth: 130,
        maxWidth: 150,
        onRender: (item: UserScoreDetail['records'][number]) => formatDateTime(item.createdAt),
      },
      {
        key: 'subject',
        name: '科目',
        minWidth: 60,
        maxWidth: 70,
        onRender: (item: UserScoreDetail['records'][number]) => item.subjectLabel,
      },
      {
        key: 'reason',
        name: '事由',
        minWidth: 150,
        onRender: (item: UserScoreDetail['records'][number]) => item.reason,
      },
      {
        key: 'value',
        name: '分值',
        minWidth: 60,
        maxWidth: 70,
        onRender: (item: UserScoreDetail['records'][number]) => <ScoreBadge value={item.value} />,
      },
      {
        key: 'operator',
        name: '记录人',
        minWidth: 80,
        maxWidth: 120,
        onRender: (item: UserScoreDetail['records'][number]) => item.operatorName,
      },
      {
        key: 'archived',
        name: '状态',
        minWidth: 60,
        maxWidth: 80,
        onRender: (item: UserScoreDetail['records'][number]) =>
          item.archived ? (
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              历史存档
            </Text>
          ) : (
            <Text variant="small" styles={{ root: { color: '#107c10' } }}>
              本周
            </Text>
          ),
      },
    ],
    [],
  );

  return (
    <Dialog
      hidden={!target}
      onDismiss={onDismiss}
      minWidth={720}
      maxWidth={860}
      dialogContentProps={{
        type: DialogType.normal,
        title: target ? `${target.name} 的积分明细` : '积分明细',
        subText: target
          ? `${target.groupName ?? '未分组'} · 学号 ${target.studentId} · 当前 ${target.score} 分`
          : '',
      }}
      styles={{ main: { maxWidth: 880 } }}
      modalProps={{ isBlocking: true }}
    >
      {loading && <LoadingSpinner label="正在加载明细…" />}
      {error && <MessageBar messageBarType={MessageBarType.warning}>{error}</MessageBar>}
      {detail && (
        <Stack tokens={{ childrenGap: 10 }}>
          {archivedMode && (
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              {week
                ? `下面只显示 ${formatDate(week.from)} 那一周的加减分记录。`
                : '下面是这位同学的完整明细（含历史存档）。'}
              标着「本周」的是结算之后又加的；标签叫「历史存档」的是清零前的。
            </Text>
          )}
          <Stack horizontal wrap tokens={{ childrenGap: 12 }}>
            {archivedMode && target ? (
              <Text>
                那一周：<ScoreBadge value={target.score} size="large" />
                <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                  （当前 {detail.current} 分）
                </Text>
              </Text>
            ) : (
              <Text>
                当前积分：<ScoreBadge value={detail.current} size="large" />
              </Text>
            )}
            {detail.bySubject.length > 0 && (
              <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                按科目：{detail.bySubject.map((s) => `${s.label} ${s.value > 0 ? '+' : ''}${s.value}`).join('、')}
              </Text>
            )}
          </Stack>
          {detail.records.length === 0 ? (
            <Text styles={{ root: { color: '#605e5c' } }}>还没有任何加减分记录</Text>
          ) : (
            /* 2026-09-23：手机竖屏下改成卡片，分数 / 操作人一眼就看到 */
            <ResponsiveList
              items={detail.records}
              columns={columns}
              compact
              setKey="score-detail"
              renderCard={(item) => (
                <Stack tokens={{ childrenGap: 4 }}>
                  <Stack horizontal horizontalAlign="space-between" verticalAlign="center" tokens={{ childrenGap: 8 }}>
                    <Text styles={{ root: { fontWeight: 600 } }}>{item.subjectLabel}</Text>
                    <ScoreBadge value={item.value} size="large" />
                  </Stack>
                  <Text>{item.reason}</Text>
                  <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                    {formatDateTime(item.createdAt)} · 记录人 {item.operatorName} ·{' '}
                    {item.archived ? '历史存档' : '本周'}
                  </Text>
                </Stack>
              )}
            />
          )}
        </Stack>
      )}
    </Dialog>
  );
};

export default DetailDialog;
