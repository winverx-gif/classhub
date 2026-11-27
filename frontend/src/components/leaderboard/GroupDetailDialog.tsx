import {
  Dialog,
  DialogType,
  MessageBar,
  MessageBarType,
  Spinner,
  Stack,
  Text,
} from '@fluentui/react';
import type { IColumn } from '@fluentui/react';
import type { GroupScoreDetail, GroupScoreRecord } from '../../types';
import { formatDateTime } from '../../utils/format';
import ResponsiveList from '../ResponsiveList';
import ScoreBadge from '../ScoreBadge';

/**
 * 组级明细弹窗（2026-10-18，站长选 B 方案）。
 *
 * 布局**完全照学生明细那张表**（`DetailDialog`）：同一套列、同一个 ResponsiveList，
 * 只是多一列「学生」——因为这里是一个组的所有人混在一起。
 *
 * 列：时间 / 学生 / 科目 / 事由 / 分值 / 记录人 / 状态（本周 | 历史存档）
 */

const columns: IColumn[] = [
  {
    key: 'time',
    name: '时间',
    minWidth: 128,
    maxWidth: 148,
    onRender: (item: GroupScoreRecord) => formatDateTime(item.createdAt),
  },
  {
    key: 'student',
    name: '学生',
    minWidth: 84,
    maxWidth: 100,
    onRender: (item: GroupScoreRecord) => item.userName,
  },
  {
    key: 'subject',
    name: '科目',
    minWidth: 66,
    maxWidth: 76,
    onRender: (item: GroupScoreRecord) => item.subjectLabel,
  },
  {
    key: 'reason',
    name: '事由',
    minWidth: 110,
    onRender: (item: GroupScoreRecord) => item.reason,
  },
  {
    key: 'value',
    name: '分值',
    minWidth: 58,
    maxWidth: 66,
    onRender: (item: GroupScoreRecord) => <ScoreBadge value={item.value} />,
  },
  {
    key: 'operator',
    name: '记录人',
    minWidth: 76,
    maxWidth: 96,
    onRender: (item: GroupScoreRecord) => item.operatorName ?? '—',
  },
  {
    key: 'status',
    name: '状态',
    minWidth: 72,
    maxWidth: 84,
    onRender: (item: GroupScoreRecord) => (item.archived ? '历史存档' : '本周'),
  },
];

const GroupDetailDialog = ({
  groupName,
  weekLabel,
  detail,
  loading,
  error,
  onRetry,
  onDismiss,
}: {
  groupName: string;
  weekLabel: string | null;
  detail: GroupScoreDetail | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onDismiss: () => void;
}) => (
  <Dialog
    hidden={!groupName}
    onDismiss={onDismiss}
    dialogContentProps={{
      type: DialogType.normal,
      title: `${groupName} 的积分明细`,
    }}
    // 宽度用 Dialog 自己的 minWidth / maxWidth（只看 styles.main 不够，见 2026-10-18 的教训）
    minWidth={780}
    maxWidth={980}
    styles={{ main: { maxWidth: 1000 } }}
    modalProps={{ isBlocking: true }}
  >
    {loading && <Spinner label="正在加载明细…" />}

    {!loading && error && (
      <Stack tokens={{ childrenGap: 8 }}>
        <MessageBar messageBarType={MessageBarType.error} onDismiss={onRetry} dismissButtonAriaLabel="重试">
          {error}（点右边 × 重试）
        </MessageBar>
      </Stack>
    )}

    {!loading && !error && detail && (
      <Stack tokens={{ childrenGap: 12 }}>
        <Stack tokens={{ childrenGap: 4 }}>
          <Text styles={{ root: { color: '#605e5c' } }}>
            {detail.ranged ? `${weekLabel ?? ''} · ` : '本周 · '}
            共 {detail.records.length} 条记录
          </Text>
          <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 12 }} wrap>
            <Text styles={{ root: { fontWeight: 600 } }}>小组合计：</Text>
            <ScoreBadge value={detail.total} size="large" />
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              成员 {detail.members.length} 人 · 记录 {detail.records.length} 条
            </Text>
          </Stack>
          {detail.members.length > 0 && (
            <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
              每人小计：
              {detail.members
                .map((m) => `${m.name}(${m.total > 0 ? '+' : ''}${m.total})`)
                .join('、')}
            </Text>
          )}
        </Stack>

        {detail.records.length === 0 ? (
          <Text styles={{ root: { color: '#605e5c' } }}>
            {detail.ranged ? '这一周这个组没有积分记录' : '本周这个组还没有积分记录'}
          </Text>
        ) : (
          <ResponsiveList
            items={detail.records}
            columns={columns}
            compact
            setKey="group-score-detail"
            renderCard={(item: GroupScoreRecord) => (
              <Stack tokens={{ childrenGap: 4 }}>
                <Stack
                  horizontal
                  horizontalAlign="space-between"
                  verticalAlign="center"
                  tokens={{ childrenGap: 8 }}
                >
                  <Text styles={{ root: { fontWeight: 600 } }}>
                    {item.userName} · {item.subjectLabel}
                  </Text>
                  <ScoreBadge value={item.value} size="large" />
                </Stack>
                <Text>{item.reason}</Text>
                <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
                  {formatDateTime(item.createdAt)} · 记录人 {item.operatorName ?? '—'} ·{' '}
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

export default GroupDetailDialog;
