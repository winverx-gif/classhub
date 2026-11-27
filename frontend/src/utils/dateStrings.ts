import type { IDatePickerStrings } from '@fluentui/react';

/**
 * 中文日历文案（2026-09-24 新增）
 *
 * 为什么：Fluent 的 DatePicker 默认是英文（September 2026 / S M T W T F S），
 * 看着别扭。这里统一给所有 DatePicker 传一套中文文案。
 * 用法：<DatePicker strings={CN_DATE_PICKER_STRINGS} placeholder="选择日期" … />
 */
export const CN_DATE_PICKER_STRINGS: IDatePickerStrings = {
  months: [
    '一月',
    '二月',
    '三月',
    '四月',
    '五月',
    '六月',
    '七月',
    '八月',
    '九月',
    '十月',
    '十一月',
    '十二月',
  ],
  shortMonths: ['1 月', '2 月', '3 月', '4 月', '5 月', '6 月', '7 月', '8 月', '9 月', '10 月', '11 月', '12 月'],
  days: ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'],
  shortDays: ['日', '一', '二', '三', '四', '五', '六'],
  goToToday: '回到今天',
  prevMonthAriaLabel: '上个月',
  nextMonthAriaLabel: '下个月',
  prevYearAriaLabel: '上一年',
  nextYearAriaLabel: '下一年',
  prevYearRangeAriaLabel: '上一个年份范围',
  nextYearRangeAriaLabel: '下一个年份范围',
  closeButtonAriaLabel: '关闭',
  monthPickerHeaderAriaLabel: '{0}，点击可以选择年份',
  yearPickerHeaderAriaLabel: '{0}，点击可以选择月份',
  isRequiredErrorMessage: '请选择日期',
  invalidInputErrorMessage: '日期格式不对',
  isOutOfBoundsErrorMessage: '这个日期超出可选范围',
};

export const CN_DATE_PLACEHOLDER = '选择日期';

/**
 * DatePicker **输入框里** 的日期格式（2026-09-24 新增）
 *
 * 只改 strings 的话，弹出日历是中文，但输入框里还是英文的 “Tue Sep 01 2026”，
 * 所以还需要单独给它一个 formatDate。
 */
export const formatDateCN = (date?: Date): string => {
  if (!date) return '';
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const year = date.getFullYear();
  // 不补零：「2026年9月1日（周二）」，读起来更像中文
  return `${year}年${date.getMonth() + 1}月${date.getDate()}日（${weekdays[date.getDay()]}）`;
};
