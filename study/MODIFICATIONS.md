# 修改声明（MODIFICATIONS）

本目录 `study/` 的代码来自 **Study With Miku**
（https://github.com/shshouse/StudyWithMiku ，GPL-3.0，作者 shshouse）。

我们在此基础上做了修改，用于 **ClassHub 班级网站** 的在线自习室（部署在 `/study/`）。
按 GPL-3.0 第 5 条要求，这里列出**改过哪些文件、改了什么、什么时候改的、谁改的**。

- 修改者：user（ClassHub 站长）
- 修改起始日期：**2026-11-27**
- 修改方式：由 AI 辅助完成，站长负责决定与验收
- 本项目仓库：https://github.com/user-gif/classhub

---

## 一、改动原则（2026-12-04 站长定）

**最大限度保留上游成果。** 只有「换了架构就必须动」的地方才改，其余一律保留原样：

| 类型 | 例子 | 处理 |
|---|---|---|
| 架构绑定 | 登录与账号体系、后端接口、托管方式、子路径部署、素材 CDN | 改，并在此文件记录原因 |
| 上游内容 | 更新记录、一言、作者署名与邮箱、LICENSE、README 原文 | **保留原文，不代替原作者改写** |
| 可改可不改 | 界面文案、配色、图标 | 按班级需要调整 |

品牌相关一律「**标注来源**」而不是「替换」：例如年度总结海报页脚写
`classhub.example.com　基于 StudyWithMiku`，两边的名字都留着。

## 二、整体改动

| 项目 | 原版 | 我们的版本 |
|---|---|---|
| 部署位置 | 根域名 `study.mikumod.com` | 子路径 `/study/`（由 ClassHub 的 Node 后端托管） |
| 账号 | mikumod.com OAuth 跳转 | **ClassHub 账号**（读同源 JWT，`/api/auth/me`） |
| 后端 | Cloudflare Worker + D1 + Durable Object | **Express + Prisma + PostgreSQL**，聊天用原生 WebSocket |
| 音乐接口 | 公共 meting 实例（`VITE_METING_API`） | 网易云走公共主/备接口；QQ 走**自建** `@meting/core`，即 `/api/study/meting` |
| 素材 | 仓库内 `public/`，同域访问 | 独立托管在 Cloudflare Pages（不在本仓库） |
| PWA | 有（workbox） | **去掉** |

## 三、逐文件改动

### 新增文件

| 文件 | 说明 |
|---|---|
| `src/data/assetBase.js` | 素材基地址（`https://classhub-assets.pages.dev`），替代原版的根路径 `/sticker`、`/1.mp4` |
| `src/utils/playlistId.js` | 从分享链接里解析歌单 ID（已单独提 PR #42 回上游） |
| `src/utils/playlistSearch.js` | 2026-12-16：在 APlayer 播放列表顶部插入歌单搜索框，按歌名 / 歌手过滤；点结果播放后自动清空，换歌单时重置。**已提上游 PR #58**（2026-12-16，待审核） |
| `src/composables/useChatReply.js` | 2026-12-30：聊天室共享的“正在回复/引用哪条消息”状态，供 ChatPanel 和 PomodoroTimer 的音乐 / 倒数日分享共用；上游同款已提 PR #70 |

### 修改的文件

| 文件 | 改动 |
|---|---|
| `index.html` | canonical / og:url 从上游域名改成本站 `/study/` |
| `vite.config.js` | `base` 改为 `/study/`；移除 `vite-plugin-pwa`；构建产物直接给后端托管 |
| `package.json` | 依赖精简（去掉 PWA / copyfiles / wrangler 相关）；2026-12-30 的 `test` 脚本改为运行全部 `src/**/*.test.js` 与 `workers/*.test.js` |
| `src/main.js` | **删除**「路径不是根目录就 `location.replace('/')`」的兜底逻辑（子路径部署会被它弹回首页；同一修复已计划提 PR） |
| `src/App.vue` | 2026-12-16：初始化 APlayer 后调用 `installPlaylistSearch`；新增 `.miku-playlist-search*` 样式（歌单搜索框）；2026-12-30 同步上游播放器/歌单相关改动，合入时保留歌单搜索 |
| `src/services/meting.js` | 接口地址改为本站 `/api/study/meting`；歌单名接口改为 `/api/study/playlist-name`；封面地址同样走本站；**2026-12-16 同步上游 `2b6b0386`**：网易云元数据主/备接口自动切换（默认 qijieya → injahow，6 秒超时）；**2026-12-17**：网易云音频统一走本站 `type=proxy`（由后端按 qijieya → injahow → 自建依次兜底）；音频始终主源优先，不因歌单来自备用接口就反过来先试备用（备用源对 VIP 可能只给约 30 秒试听）；QQ 仍走自建；**2026-12-30**：补 `fetchSongById` / `defuseHtml` 与请求取消信号支持（兼容上游导入匹配与 useMusic 新签名） |
| `src/composables/useStudyAuth.js` | 重写登录：读 ClassHub 的 `class-manager-token`，`/api/auth/me` 取昵称头像；不再跳 mikumod 登录；2026-12-30 同步上游新同步引擎需要的 `sessionExpired` / `tokenUserChanged` / `previousTokenUserId` 共享状态，登出先清本地身份再通知主站，token 过期判断要求数值型 `exp` |
| `src/composables/useStudySync.js` | 2026-12-30 改用上游新同步引擎（`studySyncClient` / `studySyncState`），接口基地址仍为同源；日历保存对 ClassHub 旧后端使用 `calendarPayloadMode: 'full'`（整份快照），其余保持上游增量能力 |
| `src/composables/useUserProfiles.js` | ① 用户 id 由 UUID 改为数字（ClassHub 主键）② 兼容接口 `{data:{profiles}}` 包装 ③ 缓存 key 升到 v2 + 负缓存缩短 ④ 新增 `refreshProfiles` 强制刷新 |
| `src/composables/useMusic.js` | 2026-12-30：ClassHub 暂不提供上游的 Spotify / B站收藏夹导入（缺 Worker），旧版本存过的导入平台在启动时回退到默认歌单；导入解析/缓存代码与单测保留，以后配置 Worker 可恢复 |
| `src/composables/useOnlineCount.js` | 2026-12-27：`loadMoreMessages(limit)` 支持传入页大小（最大 100），用于刷新后补拉历史、找回已读位置；2026-12-30 同步上游新版（消息上限 / outbox 重试等），保留 `chat_recalled` / `banned` / `unbanned` 本地协议，并保留历史消息的 `recalledAt` / `recalledBy` / `recalledReason` 字段 |
| `src/components/PomodoroTimer.vue` | ① 聊天 WebSocket 地址改为 `/study/ws` ② 云同步面板显示 ClassHub 昵称/头像（无头像显示昵称首字彩色圆）③「修改」链接指向本站 `/profile` ④「关于」页重写（原项目/本项目仓库、站长 B 站、ClassHub 主站）⑤ 运行时间起点改为本站上线日 ⑥ 歌单 ID 支持粘贴整条链接（配合 `playlistId.js`）⑦ 2026-12-27：批量删除事件 `onBatchDeleteMessages`，并发复用单条管理员删除接口（最多 5 并发）⑧ 2026-12-30：全量同步上游的 workspace / 新同步引擎（`createStudyWorkspace`）；分享当前歌曲 / 倒数日时会带上共享引用状态 |
| `src/components/ChatPanel.vue` | ① 消息支持**撤回**（本人 2 分钟内）与**删除**（管理员）② 被撤回消息显示占位文字 ③ 回复引用被撤回消息时显示「已撤回的消息」④ 封面地址改用本站音乐接口 ⑤ 2026-12-16：封面地址改用**当前生效**的音乐接口（`getActiveMetingApi`，随主/备切换）⑥ 2026-12-27：只有「未读为 0、位于最新消息、页面可见」时才自动跟随新消息；有未读、在历史位置或页面在后台时保持原位 ⑦ 2026-12-27：管理员批量删除（批量模式、勾选、全选已加载、删除选中）⑧ 2026-12-27：刷新时等首批历史消息到达后再按已读位置/保存的滚动位置恢复；若最后已读消息比首批 50 条更早，自动补拉更早历史（修复刷新默认跳最新）⑨ 2026-12-30：以最新上游 ChatPanel 为主体，重新合入 ClassHub 的撤回 / 管理员删除 / 禁言 / 批量删除 / 自动滚动条件；新增引用功能（点击引用条跳转并高亮、未加载时自动补历史、消息引用条按文字 / 表情包 / 音乐 / 倒数日原形态显示并用深色 quoted 样式区分、回复状态下发文字和表情包时带引用）；输入框上方回复栏按站长反馈保持紧凑单行，不显示大预览卡 |
| `src/components/FloatingChatWindow.vue` | 透传 `recall` / `delete` / `ban` / `batch-delete` 事件与 `canModerate` 属性（`ban`、`batch-delete` 为本站新增） |
| `src/data/stickers.js` | 表情包地址改用 `ASSET_BASE` |
| `src/data/updates.js` | 更新图地址改用 `ASSET_BASE` |
| `src/data/localSongs.js` | 本地音乐地址改用 `ASSET_BASE` |

### 未修改的核心逻辑（保持与上游一致）

聊天协议（`hello` / `history` / `chat` / `chat_ack` / `ping`）、番茄钟逻辑、学习日历、
待办、云同步的 revision 合并算法、播放器（APlayer）的核心用法（2026-12-16 只在列表顶部挂了搜索框，见上）、贴纸协议。

## 四、上游没有、我们新增的后端能力

这些在 `backend/` 里，不属于上游代码，但配合上面的前端改动：

| 接口 / 表 | 用途 |
|---|---|
| `GET/PUT /api/study/data` | 学习数据同步（带 `expectedRevision` 冲突检测） |
| `GET/PUT /api/study/calendar` | 学习日历 |
| `GET /api/study/profiles` | 聊天头像与昵称 |
| `GET /api/study/playlist-name` | 歌单名 |
| `GET /api/study/meting` | 自建音乐接口 |
| `POST /api/study/messages/:id/recall` | 撤回 / 删除消息 |
| `GET/POST/DELETE /api/study/bans` | 禁言（封号） |
| WebSocket `/study/ws` | 聊天（协议与上游兼容，新增 `chat_recalled` / `banned` / `unbanned`） |
| 表 `chat_messages` / `chat_bans` / `study_data` / `study_calendars` / `study_profiles` | 对应存储 |

## 五、上游同步记录

| 日期 | 上游提交 | 同步内容 | 冲突处理 |
|---|---|---|---|
| 2026-12-04 | `0329c66`（2026-12-03） | 取上游 `StudyCalendar.vue` / `Updates.vue` / `songNameMap.js` / `updates.js` / `PomodoroTimer.vue` / `package.json`，新增 `services/reportImage.js`、`services/reportImage.test.js`、`data/siteSnapshot.js`、`workers/online-counter.js`、`workers/online-counter.test.js` | 三方合并（我们的 `study/` ／ 上游旧版 `5969daa` ／ 上游新版），共 2 处冲突：`PomodoroTimer.vue` 取本地（提示文案空格差异）、`package.json` 保留本地精简脚本并补 `preview`/`test` |
| 2026-12-16 | `2b6b0386`（2026-12-16 23:23，issue #57 的修复） | 取上游 `src/services/meting.js` 的公共接口主/备自动切换（6 秒超时、失败轮换）与 `src/components/ChatPanel.vue` 的当前接口封面地址 | 结合本站分流：网易云元数据走主/备，QQ 仍走自建；上游变量用 `VITE_METING_API_1/_2`，本站保留 `VITE_METING_API_NETEASE` / `_FALLBACK` 并兼容上游变量；`VITE_METING_API` 仍表示自建接口。后端 `type=proxy` 同时补了 qijieya → injahow 兜底 |
| 2026-12-30 | `482e84b`（2026-12-28；主体为 2026-12-25 的 `72e762f`） | 全量同步上游 `main`（相对上次完整同步 `0329c66` 共 57 个文件，+6612 / −1229；含 ChatPanel 重写、新同步/workspace 引擎、歌曲/歌单导入、播放器与缓存、更多单测和 worker；最后补入 `482e84b` 的“更新一言”） | 以 `0329c66` 为共同基线逐文件合入；保留 ClassHub 登录、同源接口、自建 meting、撤回/删除/禁言/批量删除和本地自动滚动；详见下文补充 |

> 2026-12-17 晚间本站再改（不属于上游同步）：网易云音频统一走 `type=proxy`，后端按
> qijieya → injahow → 自建 `@meting/core` 依次兜底，并识别 200 空 HTML；原因和验证见
> `文档/更新记录/更新说明-2026-12-17.md` 第六节。上游 `VITE_METING_API` 那套变量和 `meting.js`
> 的元数据主/备逻辑仍保持一致。

**2026-12-30 全量同步补充**：
- 以最新上游 `482e84b`（主体 `72e762f`，另有 12-28“更新一言”）的 ChatPanel / PomodoroTimer / 同步引擎为主体合入；ClassHub 本地能力全部重新接上（登录、同源 `/api/study/*`、撤回/管理员删除/禁言/批量删除、自动滚动与未读条件）。
- `useStudyAuth` 保留 ClassHub 账号体系；`useStudySync` 改用上游新引擎，但 `api` 仍为空（同源），日历保存对现有 ClassHub 后端以整份快照兼容（`calendarPayloadMode: 'full'`）。
- 上游新带来的 Spotify / B站收藏夹导入依赖上游的 Cloudflare Worker 接口；ClassHub 没有这个服务，已按站长要求隐藏这两个平台入口并在链接解析处拦截，旧存储的导入平台回退默认歌单。对应 Worker/导入代码与单测仍保留，将来配置后可恢复。
- `package.json` 仍保留 ClassHub 精简依赖与脚本；测试脚本改为运行全部新旧单测（`src/**/*.test.js`、`workers/*.test.js`）。
- 测试适配：上游 OAuth 认证测试替换为 ClassHub 认证测试；`PomodoroTimer` 测试 mock 补充 `refreshProfiles` 并保持 onMounted 顺序；素材地址测试适配 `ASSET_BASE`。

- 验证（2026-12-30）：`node --test "src/**/*.test.js" "workers/*.test.js"` **171/171 通过**；`vite build` 通过（1786 modules）；站点前端已同步 `Z:`，线上索引引用 `index-CSFuwQdc.js`。
- `workers/*` 是上游的 Cloudflare Worker + D1 版本，**本项目不用**（我们的在线人数在
  `backend/src/socket/index.ts`），保留仅为跟上上游。
- `public/update/` 下 3 张新背景图（12-16 时）未取（网络原因），海报会回退纯色背景；2026-12-30 补取了上游新增的 `miku18.jpg`。

## 六、素材与许可证

- **素材（表情包 / 背景视频 / 音乐 / 更新图）不在本仓库**，也不在 GPL-3.0 授权范围内。
  它们的版权不在上游作者手里，我们只在自己的部署里使用，不构成再许可。
- 上游 LICENSE 原文保留在 `study/LICENSE`；项目整体许可证见仓库根目录 `LICENSE`。
