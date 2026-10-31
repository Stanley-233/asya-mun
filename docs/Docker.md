# Docker 部署

ASYA 的推荐自托管方式是 **Docker Compose 懒人包**：一个应用容器 + 一个 PostgreSQL 容器。应用镜像同时包含前端页面、REST API 和 WebSocket，不需要额外的 nginx 或 Node 进程。

## 环境要求

- Docker Engine 24+ 或 Docker Desktop
- Docker Compose v2（`docker compose`）
- 至少 1 GB 可用内存
- 公网 HTTPS 部署需要 80/443 端口和一个已解析的域名

## 快速开始

### 方式一：下载 Release 中的懒人包

在 GitHub Release 下载 `asya-mun-docker-<version>.zip`，解压后运行：

```bash
# Linux / macOS
./docker-up.sh
```

```powershell
# Windows PowerShell
.\docker-up.ps1
```

如果 `.env` 不存在，脚本会：

1. 从 `.env.example` 生成 `.env`；
2. 写入随机的 `JWT_SECRET` 和 `POSTGRES_PASSWORD`；
3. 启动 `asya` 与 `db` 两个容器。

如果 `.env` 已存在但仍包含 `change-me` 占位符，脚本会停止并提示先修改密钥。

打开 <http://localhost:8080> 即可。**首次访问请立即注册 `SYS_ADMIN` 账号，然后在管理页关闭公开注册。**

> 如果拉取镜像提示 `denied`，说明 GHCR 包仍是 private。请先 `docker login ghcr.io`，或在 GitHub 包设置中把 `asya-mun` 改为 public。

### 方式二：从仓库运行

```bash
bash scripts/docker-up.sh
# 或
.\scripts\docker-up.ps1
```

两者等价；脚本会自动定位仓库根目录。

## 手动启动

如果不想用脚本，复制 `.env.example` 为 `.env`，至少修改：

```dotenv
POSTGRES_PASSWORD=<随机密码>
JWT_SECRET=<至少 32 字符的随机字符串>
```

然后：

```bash
docker compose up -d
```

查看状态和日志：

```bash
docker compose ps
docker compose logs -f asya
```

健康检查端点：`GET /healthz`。数据库可用时返回 `200 {"status":"ok"}`，否则返回 `503`。

## HTTPS

使用内置的 Caddy 覆盖文件：

```bash
./docker-up.sh --https --domain mun.example.com
```

或手动：

```bash
ASYA_BIND=127.0.0.1 ASYA_DOMAIN=mun.example.com \
  docker compose -f compose.yaml -f compose.https.yaml up -d
```

Caddy 会自动申请和续期证书。使用 HTTPS 时：

- `ASYA_BIND` 应为 `127.0.0.1`，避免绕过 Caddy 直接访问应用端口；
- 域名必须已经解析到服务器；
- 80/443 必须对外可达。

如果已有 Nginx、Traefik 或云负载均衡，可以不用 Caddy，只需把请求转发到 `asya:8080` 或宿主机 `ASYA_PORT`。应用已经处理 `X-Forwarded-For` 和 `X-Forwarded-Proto`。

## 配置项

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ASYA_IMAGE` | `ghcr.io/anomalyco/asya-mun` | 镜像地址 |
| `ASYA_VERSION` | `latest` | 镜像标签；生产环境建议固定为具体版本 |
| `ASYA_BIND` | `0.0.0.0` | 宿主机监听地址；HTTPS 场景设为 `127.0.0.1` |
| `ASYA_PORT` | `8080` | 宿主机端口 |
| `POSTGRES_PASSWORD` | 无 | 必填，数据库密码 |
| `JWT_SECRET` | 无 | 必填，至少 32 字符 |
| `ASYA_DOMAIN` | 无 | 仅 HTTPS 覆盖文件使用 |
| `ASYA_AI_KEYS_PATH` | `/app/.asya-keys` | AI API Key 加密密钥目录；Compose 已挂载为 `asya-ai-keys` 卷 |
| `ASYA_TRUST_FORWARDED_HEADERS` | `false`；HTTPS 覆盖文件设为 `true` | 信任反向代理传入的 `X-Forwarded-For/Proto`；仅在后端端口不直接暴露时开启 |
| `TZ` | `Asia/Shanghai` | 日志时区 |

`JWT_SECRET` 或 `POSTGRES_PASSWORD` 修改后，已有登录会话会失效；数据库密码修改还需要同步修改 PostgreSQL 容器内的密码，生产环境请通过重新初始化或 `ALTER USER` 处理。

## 数据与备份

三个命名卷：

- `asya-db`：PostgreSQL 数据，包括用户、会议、消息和附件；
- `asya-extensions`：插件目录。每次启动会把镜像内的内置插件刷新到该卷，同时保留外部安装的插件和 `.settings.json` 启停状态；
- `asya-ai-keys`：ASP.NET Data Protection 密钥，用于加密用户保存的 AI API Key。丢失后用户需要重新填写 API Key，请和数据库一起保留。细节见 [AI 批注助手](./AI-Assistant.md)。

备份（先写入容器内临时文件，再复制到宿主机，避免 Windows PowerShell 的 `>` 破坏二进制格式）：

```bash
docker compose exec -T db pg_dump -U asya -d asya -Fc -f /tmp/asya-backup.dump
docker cp "$(docker compose ps -q db):/tmp/asya-backup.dump" asya-backup.dump
```

恢复（先停止应用，避免恢复过程中继续写入）：

```bash
docker cp asya-backup.dump "$(docker compose ps -q db):/tmp/asya-backup.dump"
docker compose stop asya
docker compose exec -T db pg_restore -U asya -d asya --clean --if-exists /tmp/asya-backup.dump
docker compose start asya
```

建议在升级前备份。附件存储在 PostgreSQL large objects 中，`pg_dump` 会一并备份，不需要单独备份文件目录。`asya-ai-keys` 卷不在数据库备份内，迁移到新服务器时要一起复制。

## 升级

先把 `.env` 中的 `ASYA_VERSION` 改为新版本（或 `latest`），然后：

```bash
docker compose pull
docker compose up -d
```

数据库迁移在应用启动时自动执行。升级前先备份；跨大版本升级建议先在测试环境验证。

回滚时把 `.env` 中的 `ASYA_VERSION` 改回旧版本，再执行 `docker compose up -d`。如果新版本已经执行了不兼容的迁移，需要同时恢复备份。

## 从源码构建（仅在仓库中）

```bash
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

本地镜像名为 `asya-mun:local`。构建过程会：

1. 用 Node 24 + pnpm 构建 Next.js 静态导出；
2. 用 .NET 10 SDK 发布 `AsyaMun.Api`；
3. 把静态产物放进运行时镜像的 `wwwroot`。

## 安全建议

- 不要把 PostgreSQL 端口暴露到公网；本 compose 默认不映射 5432。
- 公网部署使用 HTTPS，并设置 `ASYA_BIND=127.0.0.1`。
- 首次注册管理员后立即关闭公开注册。
- 定期备份 `asya-db` 卷，并验证恢复流程。
- 插件当前是服务器级、同源运行的受信任代码；不要安装不可信插件。
- 当前版本适合“一租户一实例/一库”。共享多租户需要额外的租户隔离改造，不在本部署包范围内。

## 常见问题

**容器启动后不断重启**

先看日志：

```bash
docker compose logs asya
```

常见原因是数据库还没就绪、`JWT_SECRET` 太短，或连接串中的密码包含 `;` 等特殊字符。使用脚本生成 `.env` 可以避免大部分问题。

**页面能打开但接口 502 / 数据库错误**

检查数据库健康状态：

```bash
docker compose ps
docker compose exec db pg_isready -U asya -d asya
```

**升级后插件丢失**

确认 `asya-extensions` 卷仍然存在：

```bash
docker volume ls | grep asya
```

不要在升级时执行 `docker compose down -v`，`-v` 会删除数据卷。
