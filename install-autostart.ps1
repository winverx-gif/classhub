<#
  班级小组积分管理系统 · 安装「开机自启」和「每日自动备份」

  做的事：
    1) 注册计划任务 ClassManager-AutoStart：每次登录 Windows 后自动跑 start-prod.ps1
    2) 注册计划任务 ClassManager-Backup：每天定时用 pg_dump 备份数据库（保留最近 30 份）
    3) 立刻启动一次，方便当场验证

  用法（以管理员身份运行 PowerShell）：
    cd D:\class-manager\class-manager
    powershell -ExecutionPolicy Bypass -File .\install-autostart.ps1

  可选参数：
    -SkipBackup              不注册备份任务
    -BackupTime '22:00'      备份时间（默认 22:00）
    -TaskName 'xxx'          自启任务名（默认 ClassManager-AutoStart）
#>
param(
  [string]$TaskName = 'ClassManager-AutoStart',
  [string]$BackupTaskName = 'ClassManager-Backup',
  [switch]$SkipBackup,
  [string]$BackupTime = '22:00',
  [switch]$RunNow
)

$ErrorActionPreference = 'Continue'
$root = $PSScriptRoot
$startScript = Join-Path $root 'start-prod.ps1'
$backupScript = Join-Path $root 'backend\scripts\backup-db.js'

function Ok([string]$t) { Write-Host ("  ✔ " + $t) -ForegroundColor Green }
function Warn([string]$t) { Write-Host ("  ! " + $t) -ForegroundColor Yellow }

Write-Host ''
Write-Host '=== 安装开机自启 + 每日备份 ===' -ForegroundColor Cyan

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Warn '没有管理员权限，注册计划任务会失败。'
  Write-Host '  请：开始菜单搜 PowerShell → 右键「以管理员身份运行」→ 重新跑本脚本' -ForegroundColor Yellow
  Read-Host '按回车退出'
  exit 1
}

if (-not (Test-Path $startScript)) { Warn ('找不到 ' + $startScript); Read-Host '按回车退出'; exit 1 }

# ---------- 1. 应用自启 ----------
Write-Host ''
Write-Host '▶ 注册开机自启任务' -ForegroundColor Cyan
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $startScript + '"') `
  -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogon -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 5) `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
  -RunLevel Highest -Force -Description '班级积分系统：登录后自动启动前后端与公网隧道' | Out-Null
Ok ($TaskName + ' 已注册（登录 Windows 后自动启动）')

# ---------- 2. 每日备份 ----------
if (-not $SkipBackup) {
  Write-Host ''
  Write-Host '▶ 注册每日数据库备份任务' -ForegroundColor Cyan
  if (-not (Test-Path $backupScript)) {
    Warn ('找不到 ' + $backupScript + '，跳过备份任务')
  } else {
    $node = (Get-Command node -ErrorAction SilentlyContinue).Source
    if (-not $node) {
      foreach ($p in @("$env:ProgramFiles\nodejs\node.exe", "$env:LOCALAPPDATA\Programs\nodejs\node.exe")) {
        if (Test-Path $p) { $node = $p; break }
      }
    }
    if (-not $node) {
      Warn '没找到 node.exe，跳过备份任务'
    } else {
      $bAction = New-ScheduledTaskAction -Execute $node -Argument ('"' + $backupScript + '"') -WorkingDirectory (Join-Path $root 'backend')
      $bTrigger = New-ScheduledTaskTrigger -Daily -At $BackupTime
      $bSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1)
      Register-ScheduledTask -TaskName $BackupTaskName -Action $bAction -Trigger $bTrigger -Settings $bSettings -RunLevel Highest -Force `
        -Description '班级积分系统：每天备份 PostgreSQL 数据库到 backups 目录' | Out-Null
      Ok ($BackupTaskName + ' 已注册（每天 ' + $BackupTime + ' 备份，保留最近 30 份）')
    }
  }
}

# ---------- 3. 立刻跑一次 ----------
Write-Host ''
Write-Host '▶ 立刻启动一次，顺便验证' -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $startScript

Write-Host ''
Write-Host '──────── 完成 ────────' -ForegroundColor Cyan
Write-Host '· 以后开机登录 Windows 就会自动启动，不用再手动点' -ForegroundColor Gray
Write-Host ('· 想看任务状态：任务计划程序 里找 ' + $TaskName) -ForegroundColor Gray
Write-Host '· 想立即手动启动：.\start-prod.ps1（重复跑也不会重复启动）' -ForegroundColor Gray
Write-Host '· 想让「不登录也自动启动」：把任务改成「不管用户是否登录都运行」' -ForegroundColor Gray
Write-Host '   （任务计划程序 → 选中任务 → 右键属性 → 常规 → 更改用户或组 → 勾选并输入一次 Windows 密码）' -ForegroundColor DarkGray
Write-Host ''
Read-Host '按回车关闭本窗口'
