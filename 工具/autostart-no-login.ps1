<#
  让「开机自启」改成：不用登录 Windows 也自动启动
  ------------------------------------------------------------------
  背景：
    项目里的自启任务（ClassManager-AutoStart、ClassHub-Tunnel 等）都是「登录后」触发。
    笔记本重启后如果停在登录界面（没人登录），站点就不会起来 —— 2026-10-14 就是这么挂的。
    （对照：ClassManager-Backup 是「每天 22:00」触发，跟登录无关，所以它照常跑。）

  本脚本会把所有「登录时触发」的 Class* 任务改成：
    · 触发器   = 启动时(AtStartup) + 登录时(AtLogon)   ← 双保险
    · 运行身份 = 你的账号，但「不管用户是否登录都运行」（Windows 会加密保存密码）

  用法（【管理员】PowerShell）：
    cd D:\class-manager\class-manager
    powershell -ExecutionPolicy Bypass -File "工具\autostart-no-login.ps1"

  只想处理某一个任务：
    powershell -ExecutionPolicy Bypass -File "工具\autostart-no-login.ps1" -TaskName ClassHub-Tunnel

  撤销：任务计划程序 → 选中任务 → 属性 → 常规 → 改回「只在用户登录时运行」

  注意：如果你的 Windows 账号【没有密码】，这条路走不通 ——
        改用「开机自动登录」(Win+R 输入 netplwiz) 让重启后自动进桌面。
#>
param([string]$TaskName = '')

$ErrorActionPreference = 'Continue'

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Host '请用【管理员身份】打开 PowerShell，再跑本脚本。' -ForegroundColor Yellow
  Read-Host '按回车退出'
  exit 1
}

$user = $env:USERNAME

# ---- 找出要处理的「登录时触发」的任务 ----
if ($TaskName) {
  $targets = @(Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue)
} else {
  $targets = @(Get-ScheduledTask -ErrorAction SilentlyContinue |
    Where-Object { $_.TaskName -like 'Class*' } |
    Where-Object {
      $_.Triggers | Where-Object { $_.CimClass.CimClassName -eq 'MSFT_TaskLogonTrigger' }
    })
}

if ($targets.Count -eq 0) {
  Write-Host '没找到「登录时触发」的 Class* 任务。'
  Write-Host '（可能已经改过了，或任务名不叫 Class*。可以指定： -TaskName <任务名>）' -ForegroundColor Yellow
  Read-Host '按回车退出'
  exit 1
}

Write-Host ''
Write-Host '将要处理这些任务：' -ForegroundColor Cyan
foreach ($t in $targets) {
  $trig = ($t.Triggers | ForEach-Object { $_.CimClass.CimClassName }) -join ', '
  Write-Host ('  · ' + $t.TaskName + '   当前触发器: ' + $trig + '   身份: ' + $t.Principal.UserId) -ForegroundColor Gray
}

Write-Host ''
Write-Host ('请输入 [' + $user + '] 的 Windows 登录密码') -ForegroundColor Yellow
Write-Host '（Windows 会加密保存，只用于让任务在没人登录时也能跑；本脚本不保存、不发送）' -ForegroundColor DarkGray
$sec = Read-Host -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))

if ([string]::IsNullOrEmpty($plain)) {
  Write-Host ''
  Write-Host '密码是空的 —— 这条路走不通。' -ForegroundColor Yellow
  Write-Host '改用「开机自动登录」：Win+R → 输入 netplwiz → 取消勾选「要使用本计算机，用户必须输入用户名和密码」→ 输入一次密码。' -ForegroundColor Yellow
  Read-Host '按回车退出'
  exit 1
}

$ok = 0
$fail = 0
foreach ($t in $targets) {
  $action = $t.Actions[0]
  if (-not $action) { Write-Host ('  跳过 ' + $t.TaskName + '：没有动作') -ForegroundColor Yellow; $fail++; continue }
  $tStart   = New-ScheduledTaskTrigger -AtStartup
  $tLogon   = New-ScheduledTaskTrigger -AtLogon -User $user
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 5) `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
  try {
    Register-ScheduledTask -TaskName $t.TaskName -Action $action -Trigger @($tStart, $tLogon) `
      -Settings $settings -User $user -Password $plain -RunLevel Highest -Force | Out-Null
    Write-Host ('  ✔ ' + $t.TaskName) -ForegroundColor Green
    $ok++
  } catch {
    Write-Host ('  ✘ ' + $t.TaskName + ' : ' + $_.Exception.Message) -ForegroundColor Red
    $fail++
  }
}

Write-Host ''
Write-Host ('完成：成功 ' + $ok + ' 个，失败 ' + $fail + ' 个。') -ForegroundColor Cyan
Write-Host '验证：任务计划程序里看这些任务的触发器，应该多了「启动时」；' -ForegroundColor Gray
Write-Host '      然后把笔记本重启一次，不登录、等 1~2 分钟，看站点能不能自己回来。' -ForegroundColor Gray
Write-Host ''
Read-Host '按回车关闭'
