# AI头条

AI 资讯社区 MVP：AI 定时抓取新闻/评测 + 用户发帖（审核制）+ 评论（楼中楼）+ 点赞点踩。

## 技术栈

- **前端**：Next.js (App Router) + TypeScript strict，原生 `<img>` 渲染，无 UI 框架
- **后端**：Fastify + pg（node-postgres）直连手写 SQL
- **数据库**：PostgreSQL，迁移为 `migrations/` 纯 SQL 文件按序号执行
- **测试**：Vitest（TDD，先红后绿）

## 目录结构

```
├── migrations/        # 数据库迁移（纯 SQL，按序号执行）
├── server/            # Fastify API + 抓取调度
│   ├── src/routes/    #   路由（内容/评论/互动/认证/审核/源管理）
│   ├── src/crawler/   #   RSS 抓取、过滤、去重、详情补抓、LLM 打分
│   └── src/__tests__/ #   Vitest 测试
└── web/               # Next.js 前台 + 管理后台
```

## 核心模型

- `contents` 一张表承载新闻/评测/用户帖（`type` 区分，`status` 控制审核态）
- `comments` 单表楼中楼（`parent_id`）
- `user_content_interactions` 单表点赞点踩（唯一索引一人一票，1s 内存限流防刷）

## 本地运行

### 1. 数据库

安装 PostgreSQL，创建开发库与测试库，按序执行迁移：

```bash
psql "postgres://user:pass@127.0.0.1:5432/aiforum" -f migrations/001_xxx.sql
# …依序执行全部迁移文件
```

### 2. 后端

```bash
cd server
cp .env.example .env    # 填入数据库连接串与 JWT_SECRET
npm install
npm run build           # tsc 编译
npm test                # 全量测试（连测试库）
node --env-file=.env dist/index.js   # API 启动于 3001
```

### 3. 前端

```bash
cd web
npm install
npm run dev             # http://127.0.0.1:3000（API 地址见 services/api.ts）
```

### 4. 管理后台

浏览器访问 `/admin`：登录管理员账号后可审核用户帖、管理抓取源与抓取间隔、手动触发抓取。

## 测试

```bash
cd server
npm test        # 185 个用例（需 TEST_DATABASE_URL 指向可用测试库）
```

## 说明

- 抓取由服务内定时调度驱动（间隔可在后台配置），内容过滤链：时间窗 → 垃圾过滤 → LLM 相关性打分（可选）→ 同事件标题去重 → source_url 去重
- 正文与封面为详情补抓所得，正文图片随抓取落库（`body_images`），显示失败自动隐藏（含防盗链 no-referrer 处理）
