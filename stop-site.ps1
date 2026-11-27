<#
  ClassHub 关服 / 停机（随时可以再开起来）

  用法（在本项目根目录）：
    .\stop-site.ps1                    # 【只关公网】停掉隧道 → 外面访问不了，本机 localhost:4173 还能用
    .\stop-site.ps1 -All               # 连本机的前端+后端也停（笔记本可以歇着了）
    .\stop-site.ps1 -All -DisableAutostart   # 上面 + 禁掉「登录自启」，重启电脑也不会自动开（长期关服）

  说明：
    · 只关 Node 服务，**不动数据库**（PostgreSQL 继续跑着没关系，每天 22:00 的自动备份照常）
    · 域名和 DNS 记录都会留着：重新开服后地址还是 https://classhub.example.com，同学不用改
    · 想重新开：跑 .\start-site.ps1（或重启电脑后登录也行，除非你禁用了自启）
#>
param(
  [switch]$All,
  [switch]$DisableAutostart,
  [int]$ApiPort = 3001,
  [int]$WebPort = 4173
)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
function Line([string]$t, [string]$c = 'Gray') { Write-Host $t -ForegroundColor $c }
function Ok([string]$t) { Write-Host ('  [OK] ' + $t) -ForegroundColor Green }
function Warn([string]$t) { Write-Host ('  [!] ' + $t) -ForegroundColor Yellow }
function Step([string]$t) { Write-Host ''; Write-Host $t -ForegroundColor Cyan }

Line ''
Line '—— ClassHub 关服 ——' 'White'

# 1) 停隧道（关公网）
Step '1. 停掉公网隧道'
$tunnelStopped = $false

# 1a) 计划任务方式（setup-tunnel-laptop.ps1 默认用这种）
$task = Get-ScheduledTask -TaskName 'ClassHub-Tunnel' -ErrorAction SilentlyContinue
if ($task) {
  Stop-ScheduledTask -TaskName 'ClassHub-Tunnel' -ErrorAction SilentlyContinue
  Ok '已停止计划任务 ClassHub-Tunnel'
  $tunnelStopped = $true
}

# 1b) Windows 服务方式（如果当初用了 -UseService）
$svc = Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue
if ($svc) {
  # 注意：这里用 sc.exe stop（不阻塞），不用 Stop-Service（可能一直卡在"正在停止"）
  & sc.exe stop cloudflared | Out-Null
  Start-Sleep -Seconds 3
  Ok '已请求停止 cloudflared 服务'
  $tunnelStopped = $true
}

# 1c) 兜底：把还在跑的 cloudflared 进程清掉
$procs = @(Get-Process cloudflared -ErrorAction SilentlyContinue)
if ($procs.Count -gt 0) {
  $procs | Stop-Process -Force -ErrorAction SilentlyContinue
  Ok ('已结束 ' + $procs.Count + ' 个 cloudflared 进程')
  $tunnelStopped = $true
}

if ($tunnelStopped) {
  Line '  现在外面访问 https://classhub.example.com 会看到 Cloudflare 的报错页（正常的）' 'DarkGray'
} else {
  Warn '没找到隧道任务/服务/进程，可能已经是关着的'
}

# 2) 可选：停本机的前端 + 后端
if ($All) {
  Step '2. 停掉本机的前端 + 后端'
  $killed = 0
  foreach ($port in @($ApiPort, $WebPort)) {
    foreach ($conn in @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) {
      try { Stop-Process -Id $conn.OwningProcess -Force -ErrorAction Stop; $killed++ } catch { }
    }
  }
  # 兜底：残留的 node 进程（命令里带 class-manager 的）
  try {
    foreach ($p in @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine -like '*class-manager*' })) {
      try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop; $killed++ } catch { }
    }
  } catch { }
  Start-Sleep -Seconds 1
  Ok ('已停止 ' + $killed + ' 个进程（后端 ' + $ApiPort + ' / 前端 ' + $WebPort + '）')
} else {
  Step '2. 本机服务保持运行（只关了公网）'
  Line '  想让笔记本也歇着：加参数 -All' 'DarkGray'
}

# 3) 可选：禁掉登录自启
if ($DisableAutostart) {
  Step '3. 禁掉「登录自启」'
  foreach ($name in @('ClassManager-AutoStart', 'ClassHub-Tunnel')) {
    $t = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if ($t) {
      Disable-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue | Out-Null
      Ok ('已禁用计划任务 ' + $name)
    }
  }
  Line '  以后想恢复：.\start-site.ps1 会自动把它们重新启用' 'DarkGray'
  Line '  （每日 22:00 的数据库备份任务没有动，照常运行）' 'DarkGray'
}

Line ''
Line '—— 已关服 ——' 'White'
Line '  重新开服：powershell -ExecutionPolicy Bypass -File .\start-site.ps1' 'Green'
Line '  数据库没有停，数据都在；域名也留着，开起来地址不变。' 'DarkGray'
