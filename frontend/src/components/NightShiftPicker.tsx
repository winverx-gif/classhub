import {
  Checkbox,
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  PrimaryButton,
  Stack,
  Text,
} from '@fluentui/react';
import { useEffect, useState } from 'react';

/** 周一 → 周日；存库和显示都用这一个字的简称（显示时拼成「一、二、五晚留」） */
export const NIGHT_DAYS = ['一', '二', '三', '四', '五', '六', '日'] as const;

/** 常用组合（点一下就选好） */
const PRESETS: { label: string; days: string[] }[] = [
  { label: '一、二', days: ['一', '二'] },
  { label: '三、四', days: ['三', '四'] },
  { label: '五', days: ['五'] },
  { label: '六', days: ['六'] },
  { label: '日', days: ['日'] },
  { label: '周一~周五', days: ['一', '二', '三', '四', '五'] },
];

/** 把「一、二、五」或「一二五」都解析成 ['一','二','五'] */
const parseDays = (value: string): string[] =>
  NIGHT_DAYS.filter((day) => (value ?? '').includes(day));

const toValue = (days: string[]): string => NIGHT_DAYS.filter((day) => days.includes(day)).join('、');

/**
 * 晚留日期选择器（2026-09-24 新增）
 *
 * 以前只有 5 个固定选项（一、二 / 三、四 / 五 / 六 / 日），遇到调休、临时加练就选不出来。
 * 现在是**日历式多选**：周一~周日随便勾几个，显示成「一、二、五晚留」；一个都不勾就是「不晚留」。
 * 存库格式和以前完全兼容（都是「一、二」这种拼好的串），所以历史数据不用迁。
 */
const NightShiftPicker = ({
  value,
  onChange,
  disabled,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  label?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<string[]>(() => parseDays(value));

  // 打开时同步一次当前值
  useEffect(() => {
    if (open) setDays(parseDays(value));
  }, [open, value]);

  const toggle = (day: string) =>
    setDays((prev) => (prev.includes(day) ? prev.filter((item) => item !== day) : [...prev, day]));

  return (
    <>
      <DefaultButton
        text={value ? `${value}晚留` : '不晚留'}
        title="选择晚留日期（周一到周日可以多选）"
        disabled={disabled}
        styles={{ root: { width: 150, justifyContent: 'space-between' } }}
        onClick={() => setOpen(true)}
      />
      <Dialog
        hidden={!open}
        onDismiss={() => setOpen(false)}
        dialogContentProps={{
          type: DialogType.normal,
          title: label ? `${label}：选晚留日期` : '选晚留日期',
          subText: '点一下切换选中；可以多选，也可以一个都不选（= 不晚留）',
        }}
        modalProps={{ isBlocking: false }}
      >
        <Stack tokens={{ childrenGap: 10 }}>
          <Stack horizontal wrap tokens={{ childrenGap: 12 }}>
            {NIGHT_DAYS.map((day) => (
              <Checkbox
                key={day}
                label={`周${day}`}
                checked={days.includes(day)}
                onChange={() => toggle(day)}
              />
            ))}
          </Stack>
          <Stack horizontal wrap tokens={{ childrenGap: 6 }}>
            <Text variant="small" styles={{ root: { color: '#605e5c', lineHeight: '24px' } }}>
              快捷：
            </Text>
            {PRESETS.map((preset) => (
              <DefaultButton
                key={preset.label}
                text={preset.label}
                styles={{ root: { height: 24, minWidth: 0, padding: '0 8px' } }}
                onClick={() => setDays(preset.days)}
              />
            ))}
            <DefaultButton
              text="不晚留"
              styles={{ root: { height: 24, minWidth: 0, padding: '0 8px' } }}
              onClick={() => setDays([])}
            />
          </Stack>
          <Text variant="small" styles={{ root: { color: '#0078d4' } }}>
            当前选择：{days.length ? `${toValue(days)}晚留` : '不晚留'}
          </Text>
        </Stack>
        <DialogFooter>
          <PrimaryButton
            text="确定"
            onClick={() => {
              onChange(toValue(days));
              setOpen(false);
            }}
          />
          <DefaultButton text="取消" onClick={() => setOpen(false)} />
        </DialogFooter>
      </Dialog>
    </>
  );
};

export default NightShiftPicker;
