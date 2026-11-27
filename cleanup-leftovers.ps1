<#
  班级小组积分管理系统 · 一次性清理「没人用的旧文件」

  作用：把仓库里已经废弃的文件挪到 _removed-old-files\ 里（默认不直接删，方便反悔）；
        加 -Permanent 参数则直接删除。

  用法（在项目根目录执行）：
    powershell -ExecutionPolicy Bypass -File .\cleanup-leftovers.ps1              # 移到 _removed-old-files\
    powershell -ExecutionPolicy Bypass -File .\cleanup-leftovers.ps1 -Permanent   # 直接删除

  被清理的文件（都已确认没有任何代码引用）：
    · backend/src/services/notificationController.ts   早期放错目录的转发壳
    · backend/src/middleware/guards.ts                  与 roleGuard.ts 重复的旧文件
    · backend/src/utils/mailer.ts                       已下线的「邮箱找回密码」残留
    · backend/src/services/passwordResetService.ts      同上
    · frontend/src/pages/ForgotPassword.tsx             同上
    · docker-compose.yml / Dockerfile.frontend / Dockerfile.backend / nginx.conf
      / frontend/nginx.conf / DEPLOY-PUBLIC.md / NO-DOCKER.md   早期 Docker 部署方案
#>
param(
  [switch]$Permanent
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$dest = Join-Path $root '_removed-old-files'

$files = @(
  'backend\src\services\notificationController.ts',
  'backend\src\middleware\guards.ts',
  'backend\src\utils\mailer.ts',
  'backend\src\services\passwordResetService.ts',
  'frontend\src\pages\ForgotPassword.tsx',
  'docker-compose.yml',
  'Dockerfile.frontend',
  'Dockerfile.backend',
  'nginx.conf',
  'frontend\nginx.conf',
  'DEPLOY-PUBLIC.md',
  'NO-DOCKER.md'
)

Write-Host ''
Write-Host '=== 清理没人用的旧文件 ===' -ForegroundColor Cyan
Write-Host ('项目目录：' + $root)
if ($Permanent) {
  Write-Host '模式：直接删除（-Permanent）' -ForegroundColor Yellow
} else {
  Write-Host ('模式：移到 ' + $dest + '（想直接删掉请加 -Permanent）') -ForegroundColor DarkGray
}
Write-Host ''

$found = @()
foreach ($rel in $files) { if (Test-Path (Join-Path $root $rel)) { $found += $rel } }

if ($found.Count -eq 0) {
  Write-Host '这些文件已经不在了，无需清理 ✔' -ForegroundColor Green
  Read-Host '按回车退出'
  exit 0
}

Write-Host ('将处理 ' + $found.Count + ' 个文件：') -ForegroundColor Yellow
$found | ForEach-Object { Write-Host ('  · ' + $_) -ForegroundColor Gray }
$answer = Read-Host '确认继续吗？输入 y 回车'
if ($answer -ne 'y' -and $answer -ne 'Y') {
  Write-Host '已取消，什么都没改。' -ForegroundColor DarkGray
  Read-Host '按回车退出'
  exit 0
}

if (-not $Permanent) { New-Item -ItemType Directory -Force -Path $dest | Out-Null }

$done = 0
foreach ($rel in $found) {
  $src = Join-Path $root $rel
  if ($Permanent) {
    Remove-Item -LiteralPath $src -Force
    Write-Host ('  已删除 ' + $rel) -ForegroundColor Green
  } else {
    $dst = Join-Path $dest $rel
    New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
    Move-Item -LiteralPath $src -Destination $dst -Force
    Write-Host ('  已移走 ' + $rel) -ForegroundColor Green
  }
  $done += 1
}

Write-Host ''
Write-Host ('完成，共处理 ' + $done + ' 个文件。') -ForegroundColor Cyan
if (-not $Permanent) {
  Write-Host ('它们现在都在：' + $dest) -ForegroundColor Gray
  Write-Host '确认没问题后，直接把这个文件夹删掉就彻底干净了。' -ForegroundColor Gray
}
Write-Host ''
Write-Host '接下来建议跑一次自检：' -ForegroundColor Yellow
Write-Host '  .\start-prod.ps1 -Rebuild     # 重新编译并启动' -ForegroundColor White
Write-Host ''
Read-Host '按回车退出'
