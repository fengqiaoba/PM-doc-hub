# 版本号管理与发版规范（VERSIONING）

本项目（`PM-doc-hub`）采用 **语义化版本 2.0.0（Semantic Versioning 2.0.0）** 与 **Monorepo 统一单一版本号** 策略。所有子包（`packages/shared`、`packages/cli`、`apps/server`、`apps/web`）、Git Tag、GitHub Release 与 GitHub Packages（Docker 镜像）均保持同一版本号。

---

## 1. 版本号格式与递增规则

版本号格式为 `MAJOR.MINOR.PATCH`（Git Tag 与 Release 标题统一带 `v` 前缀，如 `v1.0.0`）：

| 位数 | 名称 | 示例 | 何时递增 |
| :---: | --- | --- | --- |
| **MAJOR** | 主版本号 | `1.0.0` → `2.0.0` | **不兼容升级**：数据库结构发生破坏性变更需手动迁移、API/认证协议不兼容调整、重大架构或部署方式变更 |
| **MINOR** | 次版本号 | `1.0.0` → `1.1.0` | **向下兼容的新功能**：新增页面/功能模块、新增 CLI 子命令、新增 API 能力、较大幅度的交互与 UI 升级 |
| **PATCH** | 修订号 | `1.0.0` → `1.0.1` | **向下兼容的修复与微调**：Bug 修复、UI 细节对齐与文案优化、安全补丁、性能小幅改进、文档与部署脚本修正 |

### 预发布版本（Pre-release，可选）

在正式发布前如需灰度验证，可附加预发布标识符：
- 内部测试：`v1.1.0-alpha.1`
- 公开测试：`v1.1.0-beta.1`
- 发布候选：`v1.1.0-rc.1`

> **自动化区别**：推送含 `-` 的预发布 Tag 时，GitHub Release 会自动标记为 **Pre-release**，且 Docker 镜像**不会覆盖** `latest` 标签；仅正式稳定版（如 `v1.1.0`）会同步更新 Docker 的 `latest`、`1.1`、`1` 标签。

### 常见改动定版速查表

- 修复卡片按钮防抖、修复下载接口、修复弹窗对齐 → **PATCH（+0.0.1）**
- 新增「登录日志」菜单、新增「编辑原型」弹窗、更新弹窗支持单独删除文档 → **MINOR（+0.1.0）**
- 更换底层数据库引擎或重构鉴权导致旧版配置失效 → **MAJOR（+1.0.0）**
- 仅更新 `README.md` / 截图 / 注释 → **通常不单独发版**（随下一次 PATCH/MINOR 合并发布，如确需归档可发 PATCH）

---

## 2. 版本号同步范围

每次发版以下位置必须保持完全一致：

1. 根目录 `package.json`（`"version"`）
2. 四个工作区子包 `package.json`：
   - `packages/shared/package.json`
   - `packages/cli/package.json`
   - `apps/server/package.json`（`/api/health` 接口会自动读取此版本号）
   - `apps/web/package.json`
3. `package-lock.json`（确保 `npm ci` 一致）
4. `CHANGELOG.md`（记录本版本新增 / 优化 / 修复内容）
5. Git Tag：`vX.Y.Z`

项目内置了一键同步脚本，**禁止手工逐个改漏**：

```bash
npm run version:bump -- 1.1.0
```

---

## 3. 标准发版流程

所有发版操作均在开发仓库目录 `pm-doc-hub/agents/` 中执行：

### 步骤 1：确定版本号并同步文件

```bash
# 按上述 SemVer 规则确定目标版本（例如 1.0.1 或 1.1.0）
npm run version:bump -- 1.1.0
```

### 步骤 2：更新 `CHANGELOG.md`

在 [CHANGELOG.md](../CHANGELOG.md) 顶部按 Keep a Changelog 格式补充本次发布条目（分为 `新增` / `优化` / `修复` 三类）。

### 步骤 3：执行发版前全量校验

```bash
npm run build
npm run typecheck
npm run lint
npm test
```

确认工作区无无关文件（`git status` 干净，不提交 `.env.local`、`.runtime/`、`AGENTS.md`、`SPEC.md`）。

### 步骤 4：提交、打 Tag 并推送触发自动发布

```bash
git add -A
git commit -m "chore(release): v1.1.0"
git tag -a v1.1.0 -m "Release v1.1.0"
git push origin main --follow-tags
```

### 步骤 5：自动触发 GitHub Release 与 Packages（GHCR Docker 镜像）

推送 `v*.*.*` Tag 后，[.github/workflows/release.yml](../.github/workflows/release.yml) 会自动执行：

1. **Verify**：在云端运行 `npm ci`、`build`、`typecheck`、`lint`、`test`；
2. **Docker Multi-Arch Publish**：构建 `linux/amd64` + `linux/arm64` 双架构镜像并推送至 `ghcr.io/fengqiaoba/pm-doc-hub`，自动打上 `v1.1.0`、`1.1`、`1`、`latest` 标签；
3. **GitHub Release**：自动从 `CHANGELOG.md` 提取对应版本更新日志并发布正式 Release，同时附带 Docker 一键拉取部署命令。

### 步骤 6：同步更新本机稳定运行环境（可选）

如需将新版本同步到本机正在使用的 `pm-doc-hub/local/` 实例（端口 `3080`）：

```bash
../local/deploy-from-agents.sh
```
