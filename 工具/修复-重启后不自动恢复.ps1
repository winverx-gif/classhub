<#
  修复：Windows 更新重启后，网站停在那儿不自己恢复
  ------------------------------------------------------------
  诊断结论（2026-12-11）：
    · 12-11 17:32 Windows 更新（KB5143583）自动重启，重启后停在登录界面
    · ClassManager-AutoStart / ClassHub-Tunnel 都是「登录时触发 + 只在用户登录时运行」
      → 没人登录 = 任务不跑 = 网站一直挂着（17:32 → 20:52，3 小时 20 分）
    · 20:52 RDP 登录后才把任务带起来，所以看起来像"重新登录了一遍"
    · 10-14 写的 autostart-no-login.ps1 显然没执行过（触发器仍是 Logon、登录类型仍是 Interactive）

  本脚本把这三个任务改成：
    · 触发器   = 启动时 + 登录时（双保险）
    · 运行身份 = 你的账号，但「不管用户是否登录都运行」（会加密保存密码）
    · ClassManager-Backup 保留每天 22:00，同样改成"不管是否登录"

  用法（笔记本上，【管理员】PowerShell）：
    powershell -ExecutionPolicy Bypass -File "D:\class-manager\class-manager\工具\修复-重启后不自动恢复.ps1"

  可选：
    -NoWatchdog   不装看门狗（默认会装：每 5 分钟检查一次，网站挂了自动拉起）

  撤销：任务计划程序 → 选中任务 → 属性 → 改回「只在用户登录时运行」
#>
param([switch]$NoWatchdog)

$ErrorActionPreference = 'Continue'
$root = Split-Path $PSScriptRoot -Parent
$user = $env:USERNAME

function Ok([string]$t) { Write-Host ('  ✔ ' + $t) -ForegroundColor Green }
function Warn([string]$t) { Write-Host ('  ! ' + $t) -ForegroundColor Yellow }

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Warn '请用【管理员身份】打开 PowerShell 再跑。'
  Read-Host '按回车退出'
  exit 1
}

Write-Host ''
Write-Host '=== 修复：重启后网站不自动恢复 ===' -ForegroundColor Cyan
Write-Host ('项目目录：' + $root) -ForegroundColor Gray
Write-Host ''

$sec = Read-Host ('请输入 [' + $user + '] 的 Windows 登录密码') -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
if ([string]::IsNullOrEmpty($plain)) {
  Warn '密码为空。改用开机自动登录：Win+R → netplwiz → 取消勾选"要使用本计算机，用户必须输入用户名和密码"。'
  Read-Host '按回车退出'
  exit 1
}

$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 5) `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew

function Set-StartupTask([string]$name) {
  $t = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  if (-not $t) { Warn ($name + ' 不存在，跳过'); return }
  try {
    Register-ScheduledTask -TaskName $name -Action $t.Actions `
      -Trigger @((New-ScheduledTaskTrigger -AtStartup), (New-ScheduledTaskTrigger -AtLogon -User $user)) `
      -Settings $settings -User $user -Password $plain -RunLevel Highest -Force | Out-Null
    Ok ($name + ' → 启动时 + 登录时，不登录也运行')
  } catch {
    Warn ($name + ' 失败：' + $_.Exception.Message)
  }
}

Write-Host ''
Write-Host '▶ 改自启任务' -ForegroundColor Cyan
Set-StartupTask 'ClassManager-AutoStart'
Set-StartupTask 'ClassHub-Tunnel'

Write-Host ''
Write-Host '▶ 改备份任务（保留每天 22:00，改成不登录也跑）' -ForegroundColor Cyan
$b = Get-ScheduledTask -TaskName 'ClassManager-Backup' -ErrorAction SilentlyContinue
if ($b) {
  try {
    Register-ScheduledTask -TaskName 'ClassManager-Backup' -Action $b.Actions -Trigger $b.Triggers `
      -Settings $settings -User $user -Password $plain -RunLevel Highest -Force | Out-Null
    Ok 'ClassManager-Backup → 不管是否登录都运行'
  } catch {
    Warn ('ClassManager-Backup 失败：' + $_.Exception.Message)
  }
} else { Warn 'ClassManager-Backup 不存在，跳过' }

if (-not $NoWatchdog) {
  Write-Host ''
  Write-Host '▶ 装看门狗（每 5 分钟检查一次，挂了自动拉起）' -ForegroundColor Cyan
  $wd = Join-Path $PSScriptRoot 'watchdog.ps1'
  if (-not (Test-Path $wd)) {
    Warn ('找不到 ' + $wd + '，跳过看门狗')
  } else {
    $wdAction = New-ScheduledTaskAction -Execute 'powershell.exe' `
      -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $wd + '"') `
      -WorkingDirectory $root
    $wdTrigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(2)) `
      -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)
    $wdSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
      -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 20)
    try {
      Register-ScheduledTask -TaskName 'ClassHub-Watchdog' -Action $wdAction -Trigger $wdTrigger `
        -Settings $wdSettings -User $user -Password $plain -RunLevel Highest -Force | Out-Null
      Ok 'ClassHub-Watchdog → 每 5 分钟一次'
    } catch {
      Warn ('看门狗失败：' + $_.Exception.Message)
    }
  }
}

Write-Host ''
Write-Host '=== 当前结果 ===' -ForegroundColor Cyan
foreach ($n in 'ClassManager-AutoStart', 'ClassHub-Tunnel', 'ClassManager-Backup', 'ClassHub-Watchdog') {
  $t = Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue
  if (-not $t) { continue }
  $trig = ($t.Triggers | ForEach-Object { $_.CimClass.CimClassName -replace 'MSFT_Task', '' -replace 'Trigger', '' }) -join ','
  Write-Host ('  ' + $n.PadRight(24) + ' 触发器: ' + $trig.PadRight(22) + ' 登录类型: ' + $t.Principal.LogonType)
}

Write-Host ''
Write-Host '验证方法：重启笔记本，【不要登录】，等 2 分钟，在台式机打开 https://classhub.example.com 应该能通。' -ForegroundColor Yellow
Write-Host '如果还是不通，看 D:\class-manager\class-manager\logs\ 的启动日志，或把这句话发我。' -ForegroundColor Gray
Read-Host '按回车关闭'