# PM-doc-hub

面向产品经理与产品团队的开源原型与文档一体化托管平台（界面名称：**文档托管中心**），集中管理 **HTML 原型**、**需求说明书（PRD）** 与 **迭代记录（Changelog）**，支持零外部数据库单容器部署、在线阅读与 Mermaid 流程图渲染、历史版本并排差异对比与一键恢复、外部分享权限控制以及本地目录自动同步。

[![CI](https://github.com/fengqiaoba/PM-doc-hub/actions/workflows/ci.yml/badge.svg)](https://github.com/fengqiaoba/PM-doc-hub/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/fengqiaoba/PM-doc-hub?color=0f766e&label=Release)](https://github.com/fengqiaoba/PM-doc-hub/releases)
[![GHCR](https://img.shields.io/badge/GHCR-pm--doc--hub-1d4ed8?logo=docker&logoColor=white)](https://github.com/fengqiaoba/PM-doc-hub/pkgs/container/pm-doc-hub)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-0f766e.svg)](./LICENSE)
[![React 19](https://img.shields.io/badge/React-19-087ea4.svg)](https://react.dev/)
[![Fastify 5](https://img.shields.io/badge/Fastify-5-1c1917.svg)](https://fastify.dev/)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5-2563eb.svg)](https://www.typescriptlang.org/)
[![SQLite WAL](https://img.shields.io/badge/SQLite-WAL-0369a1.svg)](https://www.sqlite.org/)

在 Vibe Coding（AI 协同编程）与敏捷迭代并行的工作流中，产品经理每天会产出大量可交互 HTML 原型、Axure 导出文件夹以及持续演进的 Markdown 需求说明书与迭代记录。如果文件长期分散在本机目录、群聊和网盘中，很快就会出现原型与文档脱节、链接失效、版本混乱、对外评审难控等问题。

**PM 文档托管中心**将零散文件沉淀为可长期维护的团队数字资产：**无需部署独立数据库**，单进程 / 单容器即可在 macOS、Linux（amd64 / arm64）与 Docker 环境中开箱即用。

## 平台价值

- **免装独立数据库，极简跨平台自托管**：内置 SQLite（WAL 模式 + 外键约束）与本地持久化卷 `DATA_DIR`，单应用容器即可跑通全站，整站迁移只需拷贝一个数据目录。
- **Vibe Coding 与 Axure 原型统一接入**：拖放上传单 HTML、ZIP、RAR 或完整项目文件夹，自动识别 `index.html` / `preview.html` 入口并生成 WebP 首页预览图。
- **原型、PRD、迭代记录同卡同版管理**：单行彩色版本标签（`原型` / `PRD` / `迭代`）一眼掌握收录状态与版本号；支持独立编辑元信息、按需单独删除或替换关联文档、智能下载（单 HTML 直下 / 含文档或多文件自动打包 ZIP）。
- **版本全链路可追溯，非破坏式一键回滚**：每次创建、更新或恢复均生成不可变修订快照（`v.1`、`v.2`...），支持历史原型在线预览、分资产下载、开关切换两版并排对比（文件名/版本号红绿差异高亮 + Markdown 逐行 Diff）与一键非破坏恢复。
- **在线文档阅读与 Mermaid 灯箱**：需求说明书自动提取多级目录，迭代记录按日期与摘要拆分目录；内置安全模式 Mermaid 流程图渲染、大图灯箱查看与源码折叠。
- **本地目录免登录增量同步（`pm-sync`）**：配合个人同步令牌，自动扫描本地中文原型目录与 PRD / 迭代记录，自动对齐线上分组并增量发布。
- **可控分享与组织治理**：外部分享支持开关、截止时间与 AES-256-GCM 加密访问密码；内置部门树、三级角色、邀请码注册、个人配额、一屏平台数据看板、SQLite 在线热备份与独立登录审计日志。

## 核心场景

### 高信息密度原型工作台

- **左侧多级原型分组树**：支持无限级父子分组、悬停操作菜单、20 组预设色 + 自定义 HEX + HSV 二维调色盘自定义文件夹图标色、同级上下排序、安全删除（子分组自动提升、原型归入未分组）以及个人存储配额实时进度条。
- **右侧卡片 / 列表双视图**：卡片展示 16:10 首页预览图、单行彩色版本标签（`原型 / PRD / 迭代`）、公开与分享状态徽章及底部快捷操作；所有筛选、分组、搜索与分页状态写入 URL Query，进入文档阅读后返回无损还原列表上下文。
- **轻重分离的编辑与更新流程**：
  - **编辑原型**：轻量修改原型名称与彩色路径所属分组，不产生冗余历史版本；
  - **更新原型**：左侧拖入区配对右侧版本号输入框，实时展示当前文档名称与版本号作为参考，支持替换原型/文档或单独移除当前 PRD / 迭代记录，无实际变更时自动拦截提交避免污染历史版本。

![高信息密度原型工作台](./docs/screenshots/01-workspace.png)

![上传原型弹窗](./docs/screenshots/01b-upload-modal.png)

### 在线文档阅读与 Mermaid 流程图

- 从卡片「查看文档」进入项目文档目录页，再进入沉浸式独立阅读页（顶部吸顶三栏标题栏与白纸正文同宽对齐 + 左侧 196px 悬浮目录卡片 + 居中白纸阅读画布）。
- 支持 Markdown 表格、代码高亮、Mermaid 流程图安全渲染、点击放大灯箱与源码折叠；支持直接打开任意历史修订版本的文档。

![在线文档阅读与 Mermaid 流程图](./docs/screenshots/02-doc-reader-mermaid.png)

### 历史版本、并排对比与一键恢复

- **单版本详情视图**：左侧切换 `当前修订 (v.N)` / `修订 v.X`，右侧清晰列出该修订下的原型、需求说明书、迭代记录文件名与版本号，支持新窗口预览历史原型、在线预览历史文档或分别下载。
- **并排版本对比视图**：右上角开关一键切入「对比版本 vs 参照版本」双栏对比，自动用薄荷绿（新增/变更）与红色虚线删除线（旧版/移除）高亮资产差异，文档正文变更时可一键展开 Markdown 逐行并排 Diff。
- **一键非破坏恢复**：将目标旧修订恢复为线上最新版，自动生成 `v.(N+1)` 恢复记录并保留全部历史轨迹。

![历史版本、并排对比与一键恢复](./docs/screenshots/03-revisions-compare.png)

### 团队协同、公开广场与运维治理

- **部门原型**：按部门树查看与协作管理授权范围内的团队原型资产。
- **公开广场**：支持多级业务分类树、顶部产品端切换条、关键词搜索与按更新/访问量排序。
- **后台管理与审计**：包含邀请码、部门人员与存储配额、业务分类、一屏平台数据看板（PV/UV、14 天趋势与刷新时间、热门排行、磁盘空间预算、SQLite 一键热备份）以及独立的登录日志审计页。

![公开广场](./docs/screenshots/04-square.png)

![平台数据与 SQLite 在线热备份](./docs/screenshots/05-analytics.png)

## 主要特性

| 领域 | 能力 |
| --- | --- |
| 原型接入 | 单 HTML、ZIP、RAR、完整项目文件夹；自动识别 `index.html` / `preview.html` 入口并校验压缩包路径安全 |
| 文档托管 | 同项目关联「需求说明书」「迭代记录」（UTF-8 Markdown，上限 5 MB），独立版本号，更新时支持替换或单独删除 |
| 在线阅读 | 悬浮多级目录与滚动高亮、迭代记录日期拆分、Mermaid 安全模式懒渲染、灯箱查看大图与源码折叠 |
| 版本管理 | 不可变修订快照、历史原型/文档预览、分资产下载、开关切换并排对比、Markdown 行级 Diff、非破坏一键恢复 |
| 资产管理 | 多级分组与自定义文件夹配色、卡片/列表双视图、单行彩色版本标签、独立编辑元信息、智能单文件/ZIP 整包下载 |
| 预览截图 | 低内存串行 Headless Chrome/Chromium 队列，自动生成 1280×800 WebP 首页预览图 |
| 分享控制 | 独立分享链接 `/s/:shareCode/`、开关、截止时间、AES-256-GCM 密码加密、改密/重置自动递增 `share_version` 使旧会话失效 |
| 组织治理 | 超管 / 部门管理员 / 普通成员三级权限、部门树与授权范围、邀请码、强制改密、个人配额（默认 500 MB） |
| 数据与运维 | 一屏平台数据看板、独立登录审计日志、SQLite `VACUUM INTO` 在线热备份、Docker Compose、Caddy 自动 HTTPS、`pm-sync` CLI |

## 技术架构

| 组件 | 职责 |
| --- | --- |
| **Vite 6 + React 19 + TypeScript + Tailwind CSS v4 + React Router v7** | 前端工作台、在线文档阅读器、公开广场与后台管理单页应用 |
| **Fastify 5 + TypeScript** | 统一后端服务：REST API、SPA 静态托管、原型网关（`/p/:id/`）、历史快照网关（`/r/:revId/`）与分享网关（`/s/:shareCode/`），支持运行时 `BASE_PATH` |
| **Drizzle ORM + SQLite（`better-sqlite3`）** | 嵌入式数据库（开启 WAL、`busy_timeout=5000`、`foreign_keys=ON`），免装外部数据库，支持启动自动增量迁移与 `VACUUM INTO` 在线热备份 |
| **本地持久化卷（`DATA_DIR`）** | 存放 SQLite 主库、HTML 原型与历史快照静态文件、WebP 首页预览图与滚动热备份文件 |
| **markdown-it + Mermaid** | Markdown 文档安全渲染、目录提取与客户端流程图可视化 |
| **AdmZip + node-unrar-js** | ZIP / RAR 解包校验与整包 ZIP 打包下载 |
| **puppeteer-core + Chrome / Chromium** | 低内存串行队列自动截取原型首页 WebP 预览图（自动探测 macOS Chrome / Linux Chromium） |
| **`pm-sync` CLI（`@pm-doc-hub/cli`）** | 基于个人同步令牌（Bearer `pmh_...`）的本地原型目录扫描与增量同步工具 |
| **Docker Compose + Caddy（可选）** | 支持 `linux/amd64` 与 `linux/arm64` 多架构构建，可选内置 Caddy 自动申请与续期 HTTPS 证书 |
| **Vitest + ESLint + TypeScript** | 单元测试、集成测试、代码规范与严格类型检查 |

```mermaid
flowchart LR
    U["产品经理 / 评审访客"] --> C["Caddy（可选）\n域名与自动 HTTPS"]
    C --> A["Fastify 5 单进程全栈服务\nSPA / REST API / 静态与分享网关"]
    CLI["pm-sync CLI\n本地目录自动同步"] -->|Bearer Sync Token| A
    A --> DB[("SQLite (WAL)\n用户 / 部门 / 分组 / 分类\n元数据 / Markdown / 修订与日志")]
    A --> FS[("持久化目录 DATA_DIR\nHTML 原型 / 历史快照 / WebP 预览图")]
    A -.低内存串行队列.-> CH["Headless Chrome / Chromium\n1280×800 WebP 预览图"]
    A -->|VACUUM INTO 热备份| BK[("DATA_DIR/backups\n默认保留最近 7 份")]
```

### 数据存储边界

- **静态文件与数据库清晰分层**：HTML、JS、CSS、图片等原型静态资产（含历史修订快照）与 WebP 预览图存放在 `DATA_DIR/prototypes` 与 `DATA_DIR/previews`；结构化业务数据、Markdown 文档正文、历史修订记录与审计日志保存在 `DATA_DIR/db/pm-doc-hub.db`。
- **单目录即全量数据**：所有持久化状态均收敛在 `DATA_DIR` 下，备份、升级或跨机器迁移只需保护与迁移该目录即可。

## 目录结构

```text
PM-doc-hub/
├── packages/
│   ├── shared/              # @pm-doc-hub/shared（共享类型、Zod 校验、树工具、行级 Diff、格式化）
│   └── cli/                 # @pm-doc-hub/cli（pm-sync 本地同步命令行工具）
├── apps/
│   ├── server/              # @pm-doc-hub/server（Fastify 5 + Drizzle + SQLite + 截图队列 + API 测试）
│   └── web/                 # @pm-doc-hub/web（Vite 6 + React 19 + Tailwind CSS v4 前端工作台）
├── deploy/                  # Caddyfile、systemd 服务模板
├── docs/                    # 版本号管理规范（VERSIONING.md）与功能演示截图
├── scripts/                 # start-local.sh 启动脚本、backup-sqlite.mjs 热备份脚本、bump-version.mjs 版本号同步脚本
├── .github/workflows/       # CI 校验（ci.yml）与自动发布 Release + 多架构 GHCR 镜像（release.yml）
├── CHANGELOG.md             # 完整版本变更记录
├── Dockerfile               # 多架构（amd64 / arm64）单容器镜像构建
├── docker-compose.yml       # 一键部署配置（支持直拉 GHCR 预构建镜像或本地源码构建，含可选 caddy profile）
└── .env.example             # 环境变量模板
```

仓库已通过 `.gitignore` 排除 `node_modules/`、`dist/`、`data/`、`.runtime/`、`.env`、`.env.local`、`*.db` 等本地运行产物与敏感文件。

## 快速开始

### 1. macOS / Linux 本机直接运行（推荐本地体验与个人部署）

环境要求：Node.js 22+、npm（若需自动生成首页预览图，安装 Chrome 或 Chromium 即可自动探测）。

```bash
cp .env.example .env
npm install
npm run build
./scripts/start-local.sh
```

- 默认访问地址：`http://localhost:3080`
- 默认初始超级管理员：`admin` / `Admin@123456`（首次登录后请立即修改密码）

开发热重载模式（前后端同时启动）：

```bash
npm run dev
```

### 2. Docker Compose 部署（支持 `linux/amd64` 与 `linux/arm64`）

1. 复制环境变量模板并修改关键安全配置（务必替换 `JWT_SECRET`、`ENCRYPTION_KEY` 与初始管理员密码）：

```bash
cp .env.example .env
```

2. **方式 A：直接拉取预构建镜像一键启动（推荐，免本地编译）**

每个正式版本都会自动发布多架构镜像至 GitHub Container Registry（`ghcr.io/fengqiaoba/pm-doc-hub`）：

```bash
# 拉取最新正式版并启动（也可通过 APP_VERSION=v1.0.0 锁定指定版本）
docker compose pull
docker compose up -d
```

3. **方式 B：从当前源码本地构建并启动**

```bash
docker compose up -d --build
```

4. 如需启用内置 Caddy 自动 HTTPS 反向代理：

```bash
CADDY_DOMAIN=pm.example.com docker compose --profile caddy up -d
```

5. 如需挂在同域子路径下（例如 `/pm-hub`），在 `.env` 中设置 `BASE_PATH=/pm-hub` 即可运行时直接生效，无需重新编译前端。

### 3. SQLite 在线热备份与恢复

- **后台一键触发**：登录管理员账号，在「平台数据」看板中点击 **一键立即备份**；
- **命令行 / 定时任务触发**：

```bash
npm run backup
```

备份通过 SQLite 原生 `VACUUM INTO` 在线执行，不中断正常读写，默认保存至 `<DATA_DIR>/backups/pm-doc-hub-YYYYMMDD-HHMMSS.db` 并滚动保留最近 7 份。

### 4. 使用 `pm-sync` 多目标增量同步

在平台「个人中心」创建同步令牌（`pmh_...`）后，可将本地原型工作区一键增量同步至多个目标（如同时同步本机与云端，基于 SHA-256 指纹跳过无变更项目）：

```bash
# 1. 配置工作区与同步目标（可同时添加 local 与 cloud）
pm-sync workspace set ./你的原型根目录
pm-sync target set local --url http://localhost:3080 --token pmh_本地令牌
pm-sync target set cloud --url https://your-domain.com/manage --token pmh_云端令牌

# 2. 为新原型目录初始化清单，或批量增量同步全部项目
pm-sync init ./某个原型目录
pm-sync push --all
pm-sync status --all
pm-sync watch --all
```

## 质量检查

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

GitHub Actions 会在每次推送与 Pull Request 时自动运行类型检查、代码规范、单元测试/集成测试以及全量生产构建；推送 `v*.*.*` 版本标签时会自动完成构建校验、推送多架构 GHCR Docker 镜像并发布 GitHub Release。

## 版本管理与更新日志

- 版本号遵循 **SemVer 2.0.0** 语义化规范，详见 [版本号管理规范（docs/VERSIONING.md）](./docs/VERSIONING.md)。
- 历史版本变更与 Docker 镜像标签详见 [更新日志（CHANGELOG.md）](./CHANGELOG.md) 与 [GitHub Releases](https://github.com/fengqiaoba/PM-doc-hub/releases)。

## 安全说明

- 切勿提交 `.env`、`.env.local`、`data/`、`*.db` 或真实生产密钥与原型数据。
- 生产环境务必修改 `.env` 中的 `JWT_SECRET`、`ENCRYPTION_KEY`（建议分别使用独立的 32 位以上随机字符串）以及默认管理员密码。
- 登录密码使用 `bcryptjs` 不可逆哈希存储；外部分享密码采用独立密钥 `AES-256-GCM` 加密保存；归档解包内置路径穿越校验，防止恶意压缩包写入越界路径。

## 开源协议

本项目采用 **[GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE)** 开源协议，版权归属 `Copyright (c) 2026 fengqiaoba`。

- 允许个人与团队免费下载、部署和学习使用；
- 任何对本项目的修改若进行分发，或部署于服务器对外提供网络服务（SaaS），均须遵循 **AGPL-3.0** 协议完整开源相应源码，**不得直接用于商业闭源产品或闭源云服务**；
- 如需用于闭源商业集成或去除 AGPL-3.0 开源义务，请另行联系版权方 `fengqiaoba` 获取商业授权：📧 [fengqiaobaobao@gmail.com](mailto:fengqiaobaobao@gmail.com)。

## 联系与支持

- 反馈建议 / 商业授权联系：[fengqiaobaobao@gmail.com](mailto:fengqiaobaobao@gmail.com)
- 如果觉得这个项目对你的产品工作有帮助，喜欢就点一颗 **⭐ Star** 支持一下吧！
