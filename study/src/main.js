// Modified for ClassHub (2026-11-27~28) - see MODIFICATIONS.md in this folder
const trackers = [
  { url: import.meta.env.VITE_T1, stub: import.meta.env.VITE_T1_STUB },
  { url: import.meta.env.VITE_T2, init: import.meta.env.VITE_T2_INIT },
  { url: import.meta.env.VITE_T3 },
  { url: import.meta.env.VITE_T4 },
]
for (const t of trackers) {
  if (!t.url) continue
  if (t.stub) {
    try { new Function(t.stub)() } catch (e) {}
  }
  const script = document.createElement('script')
  script.async = true
  script.src = t.url
  if (t.init) {
    script.onload = () => {
      try { new Function(t.init)() } catch (e) {}
    }
  }
  document.head.appendChild(script)
}

// 上游这段是给「GitHub Pages 单页应用」兜底的：路径不是根目录、又没有扩展名就跳回根。
// 2026-11-27 融合时**必须删掉** —— 我们的自习室挂在 /study/ 下，
// pathname 是 '/study/'，会被它判定成“异常路径”然后 replace('/') 直接弹回主站。
// 现在后端已经把 /study 和 /study/* 都指向 index.html，不需要这段了。
import { createApp } from 'vue'
import App from './App.vue'
import './style.css'

createApp(App).mount('#app')