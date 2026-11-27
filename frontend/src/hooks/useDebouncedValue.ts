import { useEffect, useState } from 'react';

/**
 * 防抖：值在 delay 毫秒内没再变才「落地」。
 *
 * 用在哪：搜索框。以前是每敲一个字就发一次接口请求，中文输入法一个字一个字地敲、
 * 或者网速慢的时候，会出现「搜不到 / 卡住 / 列表又变回全部名单」（旧请求比新请求晚回来）。
 * 现在统一「停手 300ms 再查」，并且页面里会丢掉过期响应。
 */
export const useDebouncedValue = <T,>(value: T, delay = 300): T => {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);

  return debounced;
};

export default useDebouncedValue;
