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
| 音乐接口 | 公共 meting 实例（`VITE_METING_API`） | **自建** `@meting/core`，走 `/api/study/meting` |
| 素材 | 仓库内 `public/`，同域访问 | 独立托管在 Cloudflare Pages（不在本仓库） |
| PWA | 有（workbox） | **去掉** |

## 三、逐文件改动

### 新增文件

| 文件 | 说明 |
|---|---|
| `src/data/assetBase.js` | 素材基地址（`https://classhub-assets.pages.dev`），替代原版的根路径 `/sticker`、`/1.mp4` |
| `src/utils/playlistId.js` | 从分享链接里解析歌单 ID（已单独提 PR #42 回上游） |

### 修改的文件

| 文件 | 改动 |
|---|---|
| `index.html` | canonical / og:url 从上游域名改成本站 `/study/` |
| `vite.config.js` | `base` 改为 `/study/`；移除 `vite-plugin-pwa`；构建产物直接给后端托管 |
| `package.json` | 依赖精简（去掉 PWA / copyfiles / wrangler 相关） |
| `src/main.js` | **删除**「路径不是根目录就 `location.replace('/')`」的兜底逻辑（子路径部署会被它弹回首页；同一修复已计划提 PR） |
| `src/services/meting.js` | 接口地址改为本站 `/api/study/meting`；歌单名接口改为 `/api/study/playlist-name`；封面地址同样走本站 |
| `src/composables/useStudyAuth.js` | 重写登录：读 ClassHub 的 `class-manager-token`，`/api/auth/me` 取昵称头像；不再跳 mikumod 登录 |
| `src/composables/useStudySync.js` | 接口基地址改为同源（`MIKUMOD_API = ''`），数据/日历走 `/api/study/*` |
| `src/composables/useUserProfiles.js` | ① 用户 id 由 UUID 改为数字（ClassHub 主键）② 兼容接口 `{data:{profiles}}` 包装 ③ 缓存 key 升到 v2 + 负缓存缩短 ④ 新增 `refreshProfiles` 强制刷新 |
| `src/components/PomodoroTimer.vue` | ① 聊天 WebSocket 地址改为 `/study/ws` ② 云同步面板显示 ClassHub 昵称/头像（无头像显示昵称首字彩色圆）③「修改」链接指向本站 `/profile` ④「关于」页重写（原项目/本项目仓库、站长 B 站、ClassHub 主站）⑤ 运行时间起点改为本站上线日 ⑥ 歌单 ID 支持粘贴整条链接（配合 `playlistId.js`） |
| `src/components/ChatPanel.vue` | ① 消息支持**撤回**（本人 2 分钟内）与**删除**（管理员）② 被撤回消息显示占位文字 ③ 回复引用被撤回消息时显示「已撤回的消息」④ 封面地址改用本站音乐接口 |
| `src/components/FloatingChatWindow.vue` | 透传 `recall` / `delete` / `ban` 事件与 `canModerate` 属性 |
| `src/data/stickers.js` | 表情包地址改用 `ASSET_BASE` |
| `src/data/updates.js` | 更新图地址改用 `ASSET_BASE` |
| `src/data/localSongs.js` | 本地音乐地址改用 `ASSET_BASE` |

### 未修改的核心逻辑（保持与上游一致）

聊天协议（`hello` / `history` / `chat` / `chat_ack` / `ping`）、番茄钟逻辑、学习日历、
待办、云同步的 revision 合并算法、播放器（APlayer）用法、贴纸协议。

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

- 验证：`study` 构建通过（1775 modules）、`reportImage` 测试 11/11。
- `workers/*` 是上游的 Cloudflare Worker + D1 版本，**本项目不用**（我们的在线人数在
  `backend/src/socket/index.ts`），保留仅为跟上上游。
- `public/update/` 下 3 张新背景图未取（网络原因），海报会回退纯色背景。

## 六、素材与许可证

- **素材（表情包 / 背景视频 / 音乐 / 更新图）不在本仓库**，也不在 GPL-3.0 授权范围内。
  它们的版权不在上游作者手里，我们只在自己的部署里使用，不构成再许可。
- 上游 LICENSE 原文保留在 `study/LICENSE`；项目整体许可证见仓库根目录 `LICENSE`。
