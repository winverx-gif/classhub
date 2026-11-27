# ClassHub · 班级管理系统

> 一个自建、自运维的班级网站：公告、作业、值日、积分排行榜、随机点名、小组、反馈、更新日志，
> 外带一个基于 [Study With Miku](https://github.com/shshouse/StudyWithMiku) 的**在线自习室**（番茄钟 + 学习日历 + 聊天室）。
>
> 整个项目 **GPL-3.0** 开源；代码主要由 AI 代写，站长负责决定做什么、验收、运维。

---

## 功能

| 模块 | 能干什么 |
|---|---|
| 公告 | 普通 / 重要 / 值日三类公告，Markdown + 图片，批量删除 |
| 作业布置 | 按 9 个科目分别授权，课代表只能管自己那一科 |
| 值日 | 本周值日小组、轮换顺序、历史记录 |
| 积分 | 加减分、常用事由、撤销、每周结算与历史存档 |
| 排行榜 | 学生榜 / 小组榜 / 历史榜，并列同名次 |
| 随机点名 | 记忆已抽过的人，可手动指定 |
| 小组 / 学生 / 教师 | 分组、批量分组、批量导入、权限面板一键全勾 |
| 反馈 | 学生提交 + 管理员处理，显示处理人 |
| 更新日志 | 站内展示版本更新 |
| 自习室（`/study`） | 番茄钟、待办、学习日历、云同步、聊天室（撤回 / 禁言） |

## 技术栈

- **前端**：React 18 + TypeScript + Fluent UI v8 + Vite（17 个页面）
- **后端**：Express + Prisma + PostgreSQL + Socket.IO + node-cron（102 个接口）
- **自习室**：Vue 3 + Vite（独立子应用，挂在 `/study`，聊走原生 WebSocket）
- **认证**：JWT（7 天）+ bcrypt；**精简依赖**：不装 `compression`，gzip 用 Node 自带 zlib

## 目录结构

```
backend/
  prisma/schema.prisma      ← 20 张表（改这里要 prisma db push）
  src/routes/               ← 接口门牌（按模块分文件）
  src/controllers/          ← 接活 + 权限校验
  src/services/             ← 业务规则（最重要的在这）
  src/utils/permissions.ts  ← 能力码中枢（与前端那份必须逐字一致）
  src/socket/               ← Socket.IO（在线人数）+ 自习室 WebSocket
  scripts/                  ← 备份 / 恢复演练 / 体检
frontend/
  src/pages/                ← 17 个页面
  src/components/           ← 组件（Markdown 编辑器、响应式列表等）
  src/utils/permissions.ts  ← 必须与后端一致
study/                      ← 自习室（Vue 子应用，素材不在本仓库）
文档/                       ← 核心文档 / 更新记录
工具/                       ← md2html.js、check-parity.mjs（双端一致性检查）
```

## 本地跑起来

需要 Node.js 18+ 和 PostgreSQL。

```bash
# 1) 后端
cd backend
npm install
cp .env.example .env          # 填 DATABASE_URL / JWT_SECRET
npx prisma db push            # 建表（本项目只用 db push，不用 migrate）
npm run build && npm start    # http://localhost:3001/api

# 2) 前端
cd frontend
npm install
npm run dev                   # http://localhost:5173（/api 自动代理到 3001）

# 3) 自习室（可选）
cd study
npm install
npm run dev                   # http://localhost:3000
```

第一次启动后，用 `backend/scripts` 里的脚本或前端「注册」页建第一个账号（第一个账号是超级管理员）。

## 权限模型

身份（角色）× 能力码（capability）两层：

- 一个账号可以同时拥有多个身份（例如「小组长 + 超级管理员」）；
- 每个身份自带一组默认能力码，管理员还能给单个人**额外授权 / 取消授权**；
- 能力码写在 `src/utils/permissions.ts`，**前后端两份必须逐字一致**（`工具/check-parity.mjs` 自动比对）。

## 文档

| 想知道什么 | 看哪份 |
|---|---|
| 为什么这么设计（含「不做」清单） | `文档/核心文档/决策记录.md` |
| 代码怎么组织、接口/表/权限 | `文档/核心文档/项目技术文档.md` |
| 每批改了什么 | `文档/更新记录/更新说明-YYYY-MM-DD.md` |
| 许可证与第三方来源 | `文档/核心文档/许可证与来源.md` |

## 许可证

**GNU GPL v3.0**（见 `LICENSE`）。

- 本项目包含上游作品 **Study With Miku**（`study/`，GPL-3.0，作者 shshouse）。
  我们改动的部分：改用本项目的账号登录、接口改走本项目后端、聊天改成自建 WebSocket、新增撤回 / 禁言 / 房间隔离。
- **素材不在 GPL 范围内，也不随本仓库分发**：表情包、背景视频、音乐、更新图（上游 `public/`，约 149MB）
  版权不在上游作者手里，因此不进仓库。线上由部署方放在自己的对象存储 / CDN（本站用 Cloudflare Pages），
  后端把 `/sticker`、`/update`、`/SpecialMusic`、`/MikuVoice`、`*.mp4` 这些路径 302 跳过去，不占服务器带宽。
- 第三方组件各自保留原许可证，明细见 `文档/核心文档/许可证与来源.md`。

## 说明

这是一个真实的班级网站在用的代码，不是演示项目。里面很多设计取舍（比如「为什么不用 SQLite」「为什么日活 3~4 人还要做权限」）都写在 `文档/核心文档/决策记录.md` 里，想改之前建议先看一眼。
