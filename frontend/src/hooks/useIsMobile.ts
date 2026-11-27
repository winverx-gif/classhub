import { useEffect, useState } from 'react';

/** 小于这个宽度就当成手机（左侧导航收成抽屉、内边距压缩） */
export const MOBILE_QUERY_MAX_WIDTH = 768;

/**
 * 判断当前是不是手机（窄屏）。
 * 用 resize 事件而不是 UA 字符串：既不依赖浏览器型号，转屏、拖窗口也能实时跟上。
 */
export const useIsMobile = (): boolean => {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : window.innerWidth <= MOBILE_QUERY_MAX_WIDTH,
  );

  useEffect(() => {
    const update = () => setIsMobile(window.innerWidth <= MOBILE_QUERY_MAX_WIDTH);
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return isMobile;
};

export default useIsMobile;
