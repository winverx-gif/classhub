<#
  一键加固 backend/.env
    - 生成 64 位随机 JWT_SECRET 并写入（原来那行会被替换）
    - 把 ALLOW_REGISTER 设为 false（没有这行就追加）
    - 自动备份原文件为 .env.bak-时间戳
  用法（在项目根目录执行）：
    .\set-secret.ps1                                  # 生成随机密钥
    .\set-secret.ps1 -Secret "你自己想用的长字符串"      # 或指定密钥
#>
param(
  [string]$Secret
)

$ErrorActionPreference = 'Stop'
$envPath = Join-Path $PSScriptRoot 'backend\.env'

if (-not (Test-Path $envPath)) {
  Write-Host '找不到 backend\.env，请确认在项目根目录执行本脚本' -ForegroundColor Red
  exit 1
}

if ([string]::IsNullOrWhiteSpace($Secret)) {
  $Secret = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
}

if ($Secret.Length -lt 32) {
  Write-Host '密钥太短，请使用 32 位以上随机字符串' -ForegroundColor Red
  exit 1
}

$backup = "$envPath.bak-$(Get-Date -Format yyyyMMdd-HHmmss)"
Copy-Item $envPath $backup
Write-Host ("已备份原文件：" + (Split-Path $backup -Leaf))

$lines = Get-Content $envPath
$hasSecret = $false
$hasAllow = $false
$newLines = foreach ($line in $lines) {
  if ($line -match '^\s*JWT_SECRET\s*=') {
    $hasSecret = $true
    'JWT_SECRET="' + $Secret + '"'
  }
  elseif ($line -match '^\s*ALLOW_REGISTER\s*=') {
    $hasAllow = $true
    'ALLOW_REGISTER=false'
  }
  else {
    $line
  }
}

$newLines = @($newLines)
if (-not $hasSecret) { $newLines += 'JWT_SECRET="' + $Secret + '"' }
if (-not $hasAllow) { $newLines += 'ALLOW_REGISTER=false' }

# 用无 BOM 的 UTF-8 写回，避免 dotenv 把 BOM 当成第一行内容
[System.IO.File]::WriteAllLines($envPath, $newLines, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ''
Write-Host '已完成：' -ForegroundColor Green
Write-Host ('  JWT_SECRET 已更新为 ' + $Secret.Substring(0, 8) + '...(共 ' + $Secret.Length + ' 位，完整值见 backend\.env)')
Write-Host '  ALLOW_REGISTER=false（已关闭自助注册）'
Write-Host ''
Write-Host '注意：必须重启后端进程才生效，重启后所有人需要重新登录一次。' -ForegroundColor Yellow
Write-Host ('如需回滚：Copy-Item "' + $backup + '" "' + $envPath + '" -Force') -ForegroundColor DarkGray
