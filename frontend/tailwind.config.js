/** Tailwind 只用于辅助布局，主题色仍由 Fluent UI 提供 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  corePlugins: {
    preflight: false, // 关闭预设样式，避免影响 Fluent UI 组件
  },
  theme: {
    extend: {
      colors: {
        'score-positive': '#107c10',
        'score-negative': '#a80000',
      },
    },
  },
  plugins: [],
};
