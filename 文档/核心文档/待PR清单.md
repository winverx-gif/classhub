# 待 PR 回上游的清单（StudyWithMiku）

> 2026-11-27 建，2026-11-28 修订。
> 上游：https://github.com/shshouse/StudyWithMiku （GPL-3.0，作者 shshouse）
> 我们的仓库：https://github.com/user-gif/classhub

## 过滤原则（2026-11-28 站长定）

**我们做的是「ClassHub 特色初音自习室」，不是原版的分支复刻。**
所以只有下面两类才值得 PR 回上游：

1. **上游代码本身的 bug**（跟怎么部署、用什么后端无关）
2. **对所有部署方式都成立的功能**（前端能力、协议行为）

**因为我们的架构 / 托管选择而产生的东西，一律不 PR** —— 那是我们的方案，不是他的问题。
例如：Express+Prisma 后端、自建 meting、Cloudflare Pages 托管、素材 faststart、
主站账号打通、主站人数合并……这些上游根本没有对应场景，提过去只会给人添堵。

## ✅ 已提

### ② 歌单 ID 自动提取（PR #42）

- 链接：https://github.com/shshouse/StudyWithMiku/pull/42
- 规模：2 个文件，+84 / −3
- 性质：纯前端能力，任何部署都需要 → 符合原则
- 备注：第一次提交用 CRLF 写回整文件（+2311/−2230），用 `git checkout main -- 文件` 还原后按 LF 重写才修好。
  **以后给上游提 PR 先看 `git diff --stat` 是不是只动了那几行。**

## 🔜 还可以提

### ③ 子路径部署被弹回首页（bug）

- 位置：`src/main.js`
- 代码：
  ```js
  if (window.location.pathname !== '/' && !window.location.pathname.includes('.')) {
    window.location.replace('/')   // ← 删掉这段
  }
  ```
- 影响：只要不部署在根域名（比如挂 `/study/`），一进页面就被弹回站点首页
- 为什么值得提：这是**上游代码的 bug**，跟他怎么部署无关；而且改动只有 3 行，风险接近零
- 难度：低

### ① 撤回 / 删除 / 禁言（功能）

- 性质：通用功能，任何部署都用得上 → 符合原则
- 但要**按 Worker + D1 的架构重写**（我们那套 Express+Prisma 的代码不能直接搬）：
  - D1：`chat_messages` 加 `recalled_at` / `recalled_by` / `recalled_reason`；新表 `chat_bans`
  - 协议：上行 `chat_recall`；下行 `chat_recalled` / `banned` / `unbanned`
  - 前端：`ChatPanel.vue` 加按钮 + 已撤回占位；`useOnlineCount.js` 处理新事件
  - 测试：`workers/online-counter.test.js` 补用例
- 难度：中高（2 小时以上），**等 PR #42 有反馈再动**

## ❌ 明确不提（因我们自己的原因产生的）

| 项 | 为什么不做 |
|---|---|
| 在线人数按人去重 | 站长判断收益低：上游主站不显示人数，只有自习室一个小数字，误差 1~2 无所谓 |
| 主站人数合并自习室 | 这是 ClassHub 的产品设计（我们有主站），上游没有主站 |
| 自建 meting / 换音乐接口 | 我们是为了解决公共实例挂掉，属部署方案；上游用 `VITE_METING_API` 自己配 |
| 歌词 JSON → 纯文本 | 我们后端返回格式的问题（`@meting/core` 的返回结构），上游用的是公共 PHP 实例，本来就是纯文本 |
| 封面 pic_id 适配 | 同上，我们自己的数据适配 |
| 素材 faststart / Pages 不支持 Range | 我们自己的托管选择。上游素材直接放同域静态目录，不需要 Range |
| 班级账号登录、头像昵称同步 | 强绑定 ClassHub 的账号体系 |
| 素材走 CDN | 部署选择 |

## 结论（一句话）

> **目前只有 #42（歌单ID）和「子路径弹回」值得提。**
> 撤回/禁言是好东西，但要重写 Worker 版，等 #42 有回音再说；其余全部留在我们自己这边。

## 操作流程

```powershell
gh repo fork shshouse/StudyWithMiku --clone=false
git clone --depth 1 --filter=blob:none --sparse https://github.com/user-gif/StudyWithMiku.git
git sparse-checkout set src          # 只取源码，不拉 149MB 素材
git checkout -b feat/xxx
# 改完先看 diff 规模：git diff --stat
npm test                             # 上游有 node --test
gh pr create --repo shshouse/StudyWithMiku --base main --head user-gif:feat/xxx
```

## 附：视频 moov 在尾的坑（我们自己记，不 PR）

**现象**：背景视频不显示，浏览器原生播放器卡在 0:00 转圈。

**原因**：上游 mp4 的 `moov` 在文件末尾（`ftyp → mdat → moov`）；浏览器要先取 moov 才能解码，
于是发 Range 请求去取尾巴，而 Cloudflare Pages **不返回 206**（实测 Range 仍返回 200 + 完整 25MB），
尾巴永远拿不到 → 卡在 0:00。

**修复**：ffmpeg 重封装成 faststart（`moov` 挪到前面），`-c copy` 不重新编码、体积不变：

```powershell
ffmpeg -i in.mp4 -c copy -movflags +faststart out.mp4
```

然后重新上传。**以后换视频素材必须先 faststart。**