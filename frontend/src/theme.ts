/**
 * 全站主题（2026-12-08）
 *
 * 为什么有这个文件：以前用的是 Fluent 的**默认主题**（默认蓝 #0078d4、2px 圆角），
 * 所以整个站看起来像「后台管理系统」。这里只改令牌，不换组件库——
 * 主色、圆角、字体、中性色一次性统一。
 *
 * 注意：**不要**在这里改 bodyBackground 之类会影响到弹层/菜单的颜色，
 * 页面底色由 index.css 的背景层负责（透明 + 固定渐变）。
 */
import { createTheme } from '@fluentui/react';

const FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', sans-serif";

export const appTheme = createTheme({
  palette: {
    // 比默认 #0078d4 深一档的蓝，白底上对比度更稳
    themePrimary: '#0f6cbd',
    themeDarkAlt: '#0c5a9e',
    themeDark: '#0a4f8a',
    themeDarker: '#083f6f',
    themeSecondary: '#2b88d8',
    themeTertiary: '#71afe5',
    themeLight: '#c7e0f4',
    themeLighter: '#deecf9',
    themeLighterAlt: '#eff6fc',
  },
  defaultFontStyle: { fontFamily: FONT_STACK },
  fonts: {
    tiny: { fontFamily: FONT_STACK, fontSize: '10px', fontWeight: 'normal' },
    xSmall: { fontFamily: FONT_STACK, fontSize: '11px', fontWeight: 'normal' },
    small: { fontFamily: FONT_STACK, fontSize: '12px', fontWeight: 'normal' },
    smallPlus: { fontFamily: FONT_STACK, fontSize: '13px', fontWeight: 'normal' },
    medium: { fontFamily: FONT_STACK, fontSize: '14px', fontWeight: 'normal' },
    mediumPlus: { fontFamily: FONT_STACK, fontSize: '15px', fontWeight: 'normal' },
    large: { fontFamily: FONT_STACK, fontSize: '17px', fontWeight: 'normal' },
    xLarge: { fontFamily: FONT_STACK, fontSize: '20px', fontWeight: 'normal' },
    xLargePlus: { fontFamily: FONT_STACK, fontSize: '24px', fontWeight: 'normal' },
    xxLarge: { fontFamily: FONT_STACK, fontSize: '28px', fontWeight: 'normal' },
    xxLargePlus: { fontFamily: FONT_STACK, fontSize: '32px', fontWeight: 'normal' },
    superLarge: { fontFamily: FONT_STACK, fontSize: '42px', fontWeight: 'normal' },
    mega: { fontFamily: FONT_STACK, fontSize: '60px', fontWeight: 'normal' },
  },
  effects: {
    // Fluent v8 只有这一个圆角令牌：按钮 / 输入框 / 小卡片都吃它
    roundedCorner2: '6px',
  },
});
