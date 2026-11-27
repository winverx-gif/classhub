import { DetailsList, DetailsListLayoutMode, IColumn, SelectionMode, Stack } from '@fluentui/react';
import type { ReactNode } from 'react';
import { useIsMobile } from '../hooks/useIsMobile';

interface Props<T> {
  items: T[];
  /** 宽屏（电脑 / 横屏平板）用表格 */
  columns: IColumn[];
  /** 窄屏（竖屏手机）用卡片：一行一张，自己决定怎么排 */
  renderCard: (item: T, index: number) => ReactNode;
  compact?: boolean;
  setKey?: string;
}

/**
 * 手机 / 电脑两套排版的列表（2026-09-23 新增）
 *
 * 为什么需要：Fluent 的 DetailsList 在竖屏手机上会把列挤没 ——
 * 「积分明细」里分值和操作人直接看不见，同学得把手机横过来（用户反馈的原话）。
 * 这里统一处理：宽屏照旧用表格；窄屏换成一行一张的小卡片，竖屏也看得全。
 */
const ResponsiveList = <T,>({ items, columns, renderCard, compact, setKey }: Props<T>) => {
  const isMobile = useIsMobile();

  if (!isMobile) {
    return (
      <DetailsList
        items={items}
        columns={columns}
        selectionMode={SelectionMode.none}
        layoutMode={DetailsListLayoutMode.justified}
        compact={compact}
        setKey={setKey}
      />
    );
  }

  return (
    <Stack tokens={{ childrenGap: 8 }}>
      {items.length === 0 && (
        <div style={{ padding: 12, color: '#605e5c', fontSize: 13 }}>没有数据</div>
      )}
      {items.map((item, index) => (
        <div
          key={index}
          style={{
            background: '#fff',
            border: '1px solid #edebe9',
            borderRadius: 6,
            padding: '10px 12px',
          }}
        >
          {renderCard(item, index)}
        </div>
      ))}
    </Stack>
  );
};

export default ResponsiveList;
