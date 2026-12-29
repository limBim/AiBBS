# AI头条 论坛 PRD（MVP）

> 目标：实用优先，不过度设计。三类内容（AI新闻 / 评测报告 / 用户帖）共用一套信息流与评论互动体系。

## 0. 产品定位

- AI 资讯社区：信息流聚合 AI 新闻、评测报告、用户帖子
- 用户帖**先审后发**；新闻/评测由 AI 抓取渠道自动录入，**不走审核**
- 原则：单库、三表、无中间件、无多余抽象

## 1. 核心数据模型（3 张表）

### users
- id (PK)
- username（唯一）
- password_hash
- role：`user` | `admin`
- created_at

### contents（三类内容统一表）
- id (PK)
- type：`news` | `review` | `post`
- title / body
- author_id → users.id（新闻/评测可为空，抓取渠道内容由任务写入）
- source_url：新闻/评测的原始出处，用户帖为空
- status：`pending` | `published` | `rejected`（+ reject_reason，可空）
- publish_at：信息流排序字段
- created_at

### comments
- id (PK)
- content_id → contents.id
- parent_id → comments.id（NULL 为一级评论，非 NULL 为楼中楼）
- root_id → comments.id（所属一级评论，便于一次查询取整楼）
- user_id / body / created_at

### 模型说明
- 三类内容共用 contents 一张表，靠 type 区分；详情页、评论区、互动逻辑三套共用
- 新闻/评测：定时任务写入，status 直接 `published`
- 用户帖：用户提交，status = `pending`，走审核流
- 评论只允许挂在 `published` 的内容上
- 楼中楼只做两层：回复的回复平铺在同一一级评论下，不无限嵌套

## 2. 内容来源与审核流程

### 用户帖审核（最简版）
- 用户发帖 → `pending` → 管理员后台待审列表 → 通过（`published`）/ 拒绝（`rejected` + 原因）
- 状态只有三个：pending / published / rejected；不做多级审核、不做申诉、不做定时复审

### 新闻/评测 AI 抓取渠道
- 定时任务 → 抓取各大热点网站与论坛 → 筛选（AI 相关性）→ 去重 → 录入
- 去重是硬要求：`source_url` 相同直接跳过，辅以标题哈希兜底
- 抓取失败/超时只记日志，不影响线上服务

## 3. 页面清单（MVP）

| 页面 | 说明 |
|---|---|
| 首页信息流 | 时间倒序混排三类内容，type 标签区分，SSR 利于收录 |
| 内容详情页 | 正文 + 评论区（楼中楼） |
| 发帖页 | 登录用户投稿，提交后提示"待审核" |
| 后台审核页 | 管理员待审列表 + 通过/拒绝 |
| 登录/注册 | 基础前提，从简 |

## 4. 技术栈

- 前端：Next.js（SSR）
- 后端：Node.js + Fastify（已锁定，2026-12-22）
- 数据库：PostgreSQL，pg 驱动直连 + 手写 SQL，SQL 文件迁移
- 测试：Vitest（TDD，先写失败测试）
- 认证：JWT + httpOnly cookie（最简）
- 部署：单机单进程 + PG，无需容器编排

## 5. 明确不做

- 个性化推荐算法（纯时间排序）
- 积分 / 等级体系
- 私信
- 付费内容
- Redis、消息队列、微服务

## 6. 核心布局方案（3 个备选，见下方对比）

- **方案 A · 单列卡片信息流**：36氪/虎嗅式，单列大卡片、大标题、type/来源标签、摘要，适合新闻阅读
- **方案 B · 极简行列表**：HN/Reddit 式，紧凑行列表、标题 + meta 一行，信息密度最高
- **方案 C · 双栏 + 侧栏**：左侧信息流 + 右侧栏（热榜 / 分类导航），扩展性最强

## 7. 项目规则（已落盘 `.trae/rules/project_rules.md`，即《开发宪法》，效力最高）

- 完整 40 条纪律 + 4 条补充决定见宪法原文：TDD 铁律、增量①→②→③→④锁定、≤3 文件/轮、禁骨架代码
- TypeScript strict，无例外；禁 any
- API 响应统一格式：`{ code, data, message }`
- 数据库迁移：`migrations/001_xxx.sql` 纯 SQL 按序号执行，不引入迁移框架
- 目录结构：`web/`（Next.js）+ `server/`（API）+ `migrations/`，API 路由统一前缀 `/api`

## 8. 增量与待确认

- 增量顺序（已锁定）：① 内容展示+评论 → ② 用户发帖+审核流 → ③ 管理员录入入口 → ④ AI 抓取渠道
- 已确认：后端 Fastify；pg 直连；Vitest；AI 抓取列为增量④
- 待确认：首页布局方案选 A / B / C（影响首页与全局样式）
