# Dev

## 环境要求

- .NET SDK 10（目标框架 `net10.0`）
- Node.js 24 + pnpm（前端）
- PostgreSQL

## 后端（ASP.NET）

```bash
# 1. 本机 PostgreSQL 准备一个库（和 appsettings.json 里的默认连接串对应即可）
createdb asya

# 2. 配置连接串（默认 Host=localhost;Database=asya;Username=asya;Password=asya）
#    PowerShell:
#      $env:ConnectionStrings__DefaultConnection = "Host=localhost;Port=5432;Database=asya;Username=asya;Password=你的密码"
#    bash:
#      export ConnectionStrings__DefaultConnection="Host=localhost;Port=5432;Database=asya;Username=asya;Password=你的密码"

# 3. 启动后端
cd backend-dotnet/src/AsyaMun.Api
dotnet run
# 默认 http://localhost:5151，接口文档在 /scalar
```

数据库表结构由 EF Core Migrations 管理：全新空库首启自动迁移；既有 Flyway 库会自动标记为首个迁移已应用，避免重复建表。

后端已拆为 `AsyaMun.Api`、`AsyaMun.Application`、`AsyaMun.Core`，迁移位于 Core。职责和验证命令见 [后端架构](./Backend-Architecture.md)。

## 前端

```bash
cd frontend
pnpm install
pnpm dev
# 开发调试走 Next dev（http://localhost:3000），/api、/scalar、/openapi 由 Next 重写到 5151
```

开发启动与生产构建会自动编译 `extension/` 中的内置插件。插件结构、构建选装和部署后的管理命令见 [插件文档](./Extensions.md)。

## 单进程模式（后端直接托管前端）

不跑 `next dev`、让后端把静态产物和 API/WebSocket 一起托管时：

```powershell
# 1. 先构建静态前端
Push-Location frontend
$env:NEXT_PUBLIC_API_BASE_URL = ''
$env:SKIP_TYPE_CHECK = 'true'          # 与现有发布流程一致
pnpm build                           # 生成 frontend/out
Pop-Location

# 2. 从仓库根目录指定静态前端目录，再启动后端
$env:ASYA_WEBROOT = (Resolve-Path frontend/out).Path
dotnet run --project backend-dotnet/src/AsyaMun.Api
# http://localhost:5151 直接提供整站（前端页面 + API + WebSocket 同源）
```

## Docker

仓库根目录提供 `Dockerfile`、`compose.yaml` 和启动脚本，适合自托管和 SaaS 单实例部署：

```bash
# 本地构建 + 启动（应用 + PostgreSQL）
cp .env.example .env    # 修改 JWT_SECRET / POSTGRES_PASSWORD
docker compose -f compose.yaml -f compose.build.yaml up -d --build

# 使用 Release 镜像
docker compose up -d
```

`.env.example` 列出了全部配置；`scripts/docker-up.sh` / `scripts/docker-up.ps1` 会生成随机密钥并启动服务。前端在镜像构建阶段完成静态导出，运行时只依赖 PostgreSQL。健康检查端点为 `/healthz`。

详细说明见 [Docker 部署](./Docker.md)。

## 发布二进制（zip）

```powershell
.\scripts\publish-server.ps1          # 默认当前平台 RID
.\scripts\publish-server.ps1 -Rid linux-x64
# 产物：dist\asya-mun-server-<RID>.zip（自包含单文件，含内嵌前端）
#        dist\asya-mun-server-<RID>-fd.zip（轻量版，需目标机已装 .NET 运行时）
```

## Release 发布

打 `vX.Y.Z` 标签（与 `VERSION` 文件一致）触发 `.github/workflows/publish-binaries.yml`，自动：

- 交叉编译 `linux-x64 / linux-arm64 / win-x64 / osx-x64 / osx-arm64` 五个平台的服务端二进制；
- 每个平台同时产出**自包含版**与 **`-fd` 轻量版**（framework-dependent）；
- 构建并推送 `linux/amd64` / `linux/arm64` 多架构镜像到 GHCR；
- 生成 `asya-mun-docker-<version>.zip` 懒人包（Compose、Caddy、启动脚本、环境变量模板）；
- 生成带变更记录、文件大小、镜像信息和校验命令的 Release 说明，连同 `SHA256SUMS.txt` 一起挂到 GitHub Release。

发布说明由 `scripts/render-release-notes.mjs` 生成；对应的单元测试可用 `pnpm test:release` 运行。服务器装过一次 .NET 运行时后，后续只需更新 `-fd` 小包，无需重复下载运行时。
