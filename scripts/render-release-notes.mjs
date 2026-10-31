import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { extractChangelog } from "./lib/changelog.mjs";

const DEFAULT_REPO = "https://github.com/anomalyco/asya-mun";
const DEFAULT_IMAGE = "ghcr.io/anomalyco/asya-mun";

const PLATFORM_ORDER = [
  "win-x64",
  "linux-x64",
  "linux-arm64",
  "osx-x64",
  "osx-arm64",
];

function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith("--")) {
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      result[key.slice(2)] = true;
      continue;
    }
    result[key.slice(2)] = value;
    index += 1;
  }
  return result;
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${bytes} B`;
}

function describeArtifact(name) {
  if (/^asya-mun-docker-.+\.zip$/.test(name)) {
    return { platform: "Docker", kind: "一键部署包（Compose + 脚本）", order: -1 };
  }

  const match = name.match(/^asya-mun-server-(.+?)(-fd)?\.zip$/);
  if (!match) {
    return null;
  }

  const rid = match[1];
  const frameworkDependent = Boolean(match[2]);
  const index = PLATFORM_ORDER.indexOf(rid);
  return {
    platform: rid,
    kind: frameworkDependent ? "轻量版（需 ASP.NET Core 10 运行时）" : "自包含版",
    order: index === -1 ? PLATFORM_ORDER.length : index,
  };
}

function listArtifacts(distDir, version) {
  if (!existsSync(distDir)) {
    return [];
  }

  return readdirSync(distDir)
    .filter((name) => name.endsWith(".zip"))
    .map((name) => {
      const description = describeArtifact(name);
      if (!description) {
        return null;
      }
      const path = resolve(distDir, name);
      const size = statSync(path).size;
      return {
        name,
        ...description,
        size,
        isDocker: name === `asya-mun-docker-${version}.zip`,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.order - b.order) || a.name.localeCompare(b.name));
}

function markdownTable(artifacts) {
  if (artifacts.length === 0) {
    return "_本次 Release 没有找到可下载的压缩包。_";
  }

  const rows = artifacts.map(
    (artifact) =>
      `| \`${artifact.name}\` | ${artifact.platform} · ${artifact.kind} | ${formatSize(artifact.size)} |`
  );

  return [
    "| 文件 | 说明 | 大小 |",
    "| --- | --- | ---: |",
    ...rows,
  ].join("\n");
}

export function renderReleaseNotes({
  version,
  tag,
  commit,
  date,
  image,
  digest,
  changelog,
  distDir,
  repo = DEFAULT_REPO,
}) {
  const normalizedVersion = String(version).replace(/^v/, "");
  const releaseTag = tag || `v${normalizedVersion}`;
  const imageName = image || `${DEFAULT_IMAGE}:${normalizedVersion}`;
  const commitShort = commit ? String(commit).slice(0, 7) : "unknown";
  const buildDate = date || new Date().toISOString().slice(0, 10);
  const entry = extractChangelog(changelog || "", normalizedVersion);
  const changelogBody = entry?.body?.trim() || "_该版本暂无变更记录。_";
  const artifacts = listArtifacts(distDir || "dist", normalizedVersion);
  const dockerArtifact = artifacts.find((artifact) => artifact.isDocker);
  const dockerPack = dockerArtifact?.name || `asya-mun-docker-${normalizedVersion}.zip`;
  const digestLine = digest ? `\n镜像 digest：\`${digest}\`` : "";

  return `## 本次变更

${changelogBody}

## 一键部署（推荐）

下载 **${dockerPack}**，解压后运行：

\`\`\`bash
# Linux / macOS
./docker-up.sh
\`\`\`

\`\`\`powershell
# Windows PowerShell
.\\docker-up.ps1
\`\`\`

打开 <http://localhost:8080>。**首次访问请立即注册 SYS_ADMIN 账号，然后在管理页关闭公开注册。**

公网 HTTPS（需要一个已解析到服务器的域名）：

\`\`\`bash
./docker-up.sh --https --domain mun.example.com
\`\`\`

容器镜像：\`${imageName}\`（\`linux/amd64\`、\`linux/arm64\`）${digestLine}

手动拉取：

\`\`\`bash
docker pull ${imageName}
\`\`\`

## 下载文件

${markdownTable(artifacts)}

## 服务器二进制

每个平台提供两种版本：

- **自包含版**：无需安装 .NET，解压即用。
- **轻量版（\`-fd\`）**：需要目标机器已安装 ASP.NET Core 运行时 10.x，体积更小。

解压后运行 \`AsyaMun.Api\`（Linux/macOS）或 \`AsyaMun.Api.exe\`（Windows），并配置：

- \`ConnectionStrings__DefaultConnection\`：PostgreSQL 连接串。
- \`JWT_SECRET\`：JWT 签名密钥，至少 32 字符。
- \`ASPNETCORE_URLS\`：监听地址，例如 \`http://+:8080\`。

## 校验

\`\`\`bash
sha256sum -c SHA256SUMS.txt
\`\`\`

Windows PowerShell 可以用 \`Get-FileHash\` 对照 \`SHA256SUMS.txt\`。

## 升级

先把 \`.env\` 中的 \`ASYA_VERSION\` 改为新版本（或 \`latest\`），然后：

\`\`\`bash
docker compose pull
docker compose up -d
\`\`\`

升级前建议先备份数据库：

\`\`\`bash
docker compose exec -T db pg_dump -U asya -d asya -Fc -f /tmp/asya-backup.dump
docker cp "$(docker compose ps -q db):/tmp/asya-backup.dump" asya-backup.dump
\`\`\`

二进制版本：停止旧进程、备份数据库，解压新版本覆盖程序文件。数据库迁移会在服务启动时自动执行。

## 文档

- [Docker 部署](${repo}/blob/main/docs/Docker.md)
- [开发与发布](${repo}/blob/main/docs/Development.md)
- [完整版本记录](${repo}/blob/main/VERSION_CHANGELOG.md)

---

构建信息：\`${releaseTag}\` · \`${commitShort}\` · ${buildDate}

本项目基于 PolyForm Shield License 1.0.0 授权。
`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const version = args.version;
  if (!version) {
    console.error(
      "Usage: node render-release-notes.mjs --version X.Y.Z [--dist dist] [--image image:tag] [--output file]"
    );
    process.exit(1);
  }

  const changelogPath = resolve(args.changelog || "VERSION_CHANGELOG.md");
  const output = renderReleaseNotes({
    version,
    tag: args.tag,
    commit: args.commit,
    date: args.date,
    image: args.image,
    digest: args.digest,
    changelog: readFileSync(changelogPath, "utf8"),
    distDir: resolve(args.dist || "dist"),
    repo: args.repo,
  });

  if (args.output) {
    writeFileSync(resolve(args.output), output, "utf8");
    console.log(`Wrote release notes for v${String(version).replace(/^v/, "")} to ${args.output}`);
    return;
  }

  process.stdout.write(output);
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  main();
}
