[CmdletBinding()]
param(
    # Build the image from this checkout instead of pulling from GHCR.
    [switch]$Build,
    # Enable the optional Caddy HTTPS layer (ports 80/443).
    [switch]$Https,
    # Domain for -Https. Prompted for when omitted and not present in .env.
    [string]$Domain
)

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = if (Test-Path (Join-Path $scriptDir 'compose.yaml')) { $scriptDir } else { Split-Path -Parent $scriptDir }
Set-Location $root

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw '未找到 Docker。请先安装 Docker Desktop（Windows/macOS）或 Docker Engine（Linux）。'
}
docker compose version | Out-Null
if ($LASTEXITCODE -ne 0) { throw '未找到 Docker Compose v2。请升级 Docker Desktop 或安装 compose 插件。' }

function New-Secret([int]$ByteCount) {
    $buffer = New-Object byte[] $ByteCount
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($buffer) } finally { $rng.Dispose() }
    return [Convert]::ToBase64String($buffer).Replace('+', '-').Replace('/', '_').TrimEnd('=')
}

function Set-EnvValue([string]$Path, [string]$Key, [string]$Value) {
    $lines = @(Get-Content -Path $Path)
    $found = $false
    $lines = $lines | ForEach-Object {
        if ($_ -match "^$([regex]::Escape($Key))=") {
            $found = $true
            "$Key=$Value"
        }
        else {
            $_
        }
    }
    if (-not $found) {
        $lines += "$Key=$Value"
    }
    Set-Content -Path $Path -Value $lines -Encoding ascii
}

$envFile = Join-Path $root '.env'
if (-not (Test-Path $envFile)) {
    Copy-Item (Join-Path $root '.env.example') $envFile
    Set-EnvValue $envFile 'JWT_SECRET' (New-Secret 48)
    Set-EnvValue $envFile 'POSTGRES_PASSWORD' (New-Secret 24)
    Write-Host '已生成 .env，并写入随机 JWT_SECRET 与 POSTGRES_PASSWORD。' -ForegroundColor Green
}

if ((Get-Content $envFile -Raw) -match 'change-me') {
    throw '.env 仍包含占位密钥。请修改 JWT_SECRET 和 POSTGRES_PASSWORD，或删除 .env 后重新运行本脚本。'
}

$domainValue = $Domain
if (-not $domainValue) {
    $line = Get-Content $envFile | Where-Object { $_ -match '^ASYA_DOMAIN=' } | Select-Object -First 1
    if ($line) { $domainValue = ($line -replace '^ASYA_DOMAIN=', '').Trim() }
}
if ($Https) {
    if ([string]::IsNullOrWhiteSpace($domainValue) -or $domainValue -eq 'mun.example.com') {
        $domainValue = Read-Host '请输入用于 HTTPS 的域名（例如 mun.example.com）'
    }
    if ([string]::IsNullOrWhiteSpace($domainValue) -or $domainValue -eq 'mun.example.com') {
        throw '使用 -Https 时必须提供域名。'
    }
    Set-EnvValue $envFile 'ASYA_DOMAIN' $domainValue
    Set-EnvValue $envFile 'ASYA_BIND' '127.0.0.1'
}

$compose = @('compose', '-f', 'compose.yaml')
if ($Build) { $compose += @('-f', 'compose.build.yaml') }
if ($Https) { $compose += @('-f', 'compose.https.yaml') }
$compose += @('up', '-d')
if ($Build) { $compose += '--build' }

Write-Host '正在启动 ASYA...' -ForegroundColor Cyan
& docker @compose
if ($LASTEXITCODE -ne 0) { throw 'docker compose 启动失败。' }

$portLine = Get-Content $envFile | Where-Object { $_ -match '^ASYA_PORT=' } | Select-Object -First 1
$port = if ($portLine) { ($portLine -replace '^ASYA_PORT=', '').Trim() } else { '8080' }
$url = if ($Https) { "https://$domainValue" } else { "http://localhost:$port" }

Write-Host ''
Write-Host "ASYA 已启动：$url" -ForegroundColor Green
Write-Host '首次访问请立即注册 SYS_ADMIN 账号，然后在管理页关闭公开注册。'
Write-Host '查看日志：docker compose logs -f asya'
Write-Host '停止服务：docker compose down'
Write-Host '升级服务：docker compose pull && docker compose up -d'
