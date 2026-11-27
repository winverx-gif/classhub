import { useEffect, useState } from 'react';

/** 发送验证码之后的倒计时（返回剩余秒数与启动函数） */
export const useCountdown = () => {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (seconds <= 0) return undefined;
    const timer = window.setTimeout(() => setSeconds((value) => (value <= 1 ? 0 : value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);

  const start = (from: number): void => setSeconds(Math.max(0, Math.floor(from)));
  const reset = (): void => setSeconds(0);

  return { seconds, start, reset };
};

export default useCountdown;
