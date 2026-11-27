import { Stack, Text } from '@fluentui/react';
import type { ReactNode } from 'react';

interface Props {
  /** 页面大标题 */
  title: string;
  /** 标题下面的一行说明（灰色小字），可省略 */
  subtitle?: ReactNode;
  /** 说明下面再加的一行（例如作业页「你负责的科目…」），可省略 */
  extra?: ReactNode;
  /** 右侧操作区（按钮、下拉框等），可省略 */
  children?: ReactNode;
  /** 标题块各行的间距，默认 2 */
  gap?: number;
  /** 右侧操作区的间距，默认 8 */
  actionsGap?: number;
  /** 标题块与右侧操作区的对齐方式，默认垂直居中（标题含多行说明时用 'end'） */
  align?: 'center' | 'end';
}

/**
 * 页面标题栏（2026-10-15 抽出）
 *
 * 各页面上方那段「大标题 + 一行说明 + 右边一排操作按钮」的写法本来一模一样，
 * 抽成一个组件，以后调样式只改这里一处。
 */
const PageHeader = ({
  title,
  subtitle,
  extra,
  children,
  gap = 2,
  actionsGap = 8,
  align = 'center',
}: Props) => (
  <Stack horizontal horizontalAlign="space-between" verticalAlign={align} wrap tokens={{ childrenGap: 12 }}>
    <Stack tokens={{ childrenGap: gap }}>
      <Text variant="xLarge" styles={{ root: { fontWeight: 700 } }}>
        {title}
      </Text>
      {subtitle && (
        <Text variant="small" styles={{ root: { color: '#605e5c' } }}>
          {subtitle}
        </Text>
      )}
      {extra}
    </Stack>
    {children && (
      <Stack horizontal verticalAlign="end" tokens={{ childrenGap: actionsGap }}>
        {children}
      </Stack>
    )}
  </Stack>
);

export default PageHeader;
