import { SearchBox, Stack, Text } from '@fluentui/react';
import type { ISearchBoxProps } from '@fluentui/react';

interface Props {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  /** 输入框宽度，默认 240 */
  width?: number;
  title?: string;
  disabled?: boolean;
}

/**
 * 带标签的搜索框（2026-09-24 新增）
 *
 * 为什么：Fluent 的 SearchBox 没有 label 属性，而旁边的 Dropdown / DatePicker 都有标签，
 * 混在一行里就会「一个高一个低、一个有一个没有」，看着很难受（用户反馈的截图就是这个）。
 * 这里统一成和 Dropdown 一样的「小标签 + 32px 高输入框」，宽度也能对齐。
 */
const FilterSearchBox = ({ label, placeholder, value, onChange, width = 240, title, disabled }: Props) => (
  <Stack tokens={{ childrenGap: 4 }} styles={{ root: { width } }}>
    <Text variant="small" styles={{ root: { fontWeight: 600, color: '#323130', lineHeight: '16px' } }}>
      {label}
    </Text>
    <SearchBox
      placeholder={placeholder}
      value={value}
      onChange={(_event, text) => onChange(text ?? '')}
      title={title}
      disabled={disabled}
      styles={{
        root: { width, height: 32 },
        field: { fontSize: 14 },
      }}
    />
  </Stack>
);

export default FilterSearchBox;
export type { ISearchBoxProps };
