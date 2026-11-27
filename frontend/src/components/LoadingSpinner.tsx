import { Spinner, SpinnerSize, Stack } from '@fluentui/react';

interface Props {
  label?: string;
  /** 占位高度：整页用 240，弹窗 / 列表里用 80~120 */
  height?: number | string;
  /** large = 整页加载；medium = 区块内；small = 行内（按钮旁、表格上方） */
  size?: SpinnerSize;
}

/**
 * 全站统一的「等待转圈」——直接用 Fluent UI 的 Spinner（不再自己写文字/样式）。
 * 三种尺寸固定用途：
 *   · large（默认）：整页 / 大区块
 *   · medium：弹窗、卡片里
 *   · small：行内小区域（例如表格上方那一行）
 */
const LoadingSpinner = ({ label = '加载中…', height = 240, size = SpinnerSize.large }: Props) => (
  <Stack
    horizontalAlign="center"
    verticalAlign="center"
    styles={{ root: { minHeight: height, width: '100%', padding: '20px 0' } }}
  >
    <Spinner size={size} label={label} labelPosition="bottom" />
  </Stack>
);

export default LoadingSpinner;
