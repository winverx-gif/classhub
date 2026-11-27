<#
  笔记本专用：把「classhub.example.com」的隧道跑起来（**不需要登录 Cloudflare**）

  为什么有这么一个脚本？
    登录 Cloudflare 那一步需要浏览器 + 能访问 Google / Cloudflare 的网络，
    而笔记本上没有代理工具。所以登录、建隧道、绑域名都已经在台式机上做完了，
    凭据（.cloudflared\cert.pem 和 <隧道ID>.json）跟着项目一起同步过来，
    笔记本只管"用凭据把隧道跑起来"。

  用法（在本项目根目录，**用管理员身份的 PowerShell**）：
    powershell -ExecutionPolicy Bypass -File .\setup-tunnel-laptop.ps1
    powershell -ExecutionPolicy Bypass -File .\setup-tunnel-laptop.ps1 -TestOnly    # 只试跑，不装任何东西
    powershell -ExecutionPolicy Bypass -File .\setup-tunnel-laptop.ps1 -UseService  # 改用 Windows 服务（默认用计划任务）

  怎么做常驻（默认）：
    建一个「登录自启」的计划任务 ClassHub-Tunnel —— 和 install-autostart.ps1 启动网站的方式一致。
    加了 -UseService 才会用 Windows 服务；那种方式会先把旧服务卸干净再装，
    避免卡在「正在等待服务 cloudflared 停止」。

  做完之后：
    · 开机登录后隧道自动连上
    · 网址：https://classhub.example.com  →  本机 http://localhost:4173（前端）
#>
param(
  [string]$Hostname = 'classhub.example.com',
  [int]$WebPort = 4173,
  [switch]$UseService,
  [Alias('UseTask')]
  [switch]$LegacyUseTaskSwitch,
  [switch]$TestOnly
)

$ErrorActionPreference = 'Stop'

function Line([string]$text, [string]$color = 'Gray') { Write-Host $text -ForegroundColor $color }
function Step([string]$text) { Write-Host ''; Write-Host ("=== " + $text + " ===") -ForegroundColor Cyan }
function Ok([string]$text) { Write-Host ("  [OK] " + $text) -ForegroundColor Green }
function Warn([string]$text) { Write-Host ("  [!] " + $text) -ForegroundColor Yellow }
function Bad([string]$text) { Write-Host ("  [X] " + $text) -ForegroundColor Red }

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$CredDir = Join-Path $env:USERPROFILE '.cloudflared'
$ProjectCredDir = Join-Path $Root '.cloudflared'
$Cloudflared = Join-Path $Root 'cloudflared.exe'
$LogDir = Join-Path $Root 'logs'
$TunnelName = 'class-manager'

Line ''
Line '—— ClassHub 公网隧道（笔记本一键） ——' 'Cyan'
Line ('  域名：https://' + $Hostname + '   →   本机前端：http://localhost:' + $WebPort)
Line ''

Step '1. 检查环境'
if (-not (Test-Path $Cloudflared)) { Bad ('找不到 ' + $Cloudflared); exit 1 }
Ok ('cloudflared 就绪：' + (& $Cloudflared --version))
if (-not (Test-Path $ProjectCredDir)) { Bad ('项目里没有 .cloudflared 目录（凭据要跟着同步过来）'); exit 1 }

$credJson = Get-ChildItem $ProjectCredDir -Filter '*.json' -File -ErrorAction SilentlyContinue | Select-Object -First 1
$certPem = Join-Path $ProjectCredDir 'cert.pem'
if (-not $credJson) { Bad '项目里没有隧道凭据 json（应该是 <隧道ID>.json）'; exit 1 }
if (-not (Test-Path $certPem)) { Warn '没有 cert.pem（不影响运行，只有 tunnel route/create 才需要）' }

$tunnelId = (Get-Content -LiteralPath $credJson.FullName -Raw | ConvertFrom-Json).TunnelID
if (-not $tunnelId) { Bad '凭据 json 里读不到 TunnelID，文件可能损坏'; exit 1 }
Ok ('隧道：' + $TunnelName + '（ID ' + $tunnelId + '）')

Step '2. 把凭据放到本机用户目录'
New-Item -ItemType Directory -Force -Path $CredDir | Out-Null
Copy-Item -LiteralPath $credJson.FullName -Destination (Join-Path $CredDir $credJson.Name) -Force
if (Test-Path $certPem) { Copy-Item -LiteralPath $certPem -Destination (Join-Path $CredDir 'cert.pem') -Force }
Ok ('已放到 ' + $CredDir)

$configPath = Join-Path $CredDir 'config.yml'
$config = @(
  '# ClassHub 公网隧道（由 setup-tunnel-laptop.ps1 生成）',
  ('tunnel: ' + $tunnelId),
  ('credentials-file: ' + (Join-Path $CredDir $credJson.Name)),
  'no-autoupdate: true',
  '',
  'ingress:',
  ('  - hostname: ' + $Hostname),
  ('    service: http://localhost:' + $WebPort),
  '  - service: http_status:404',
  ''
) -join "`r`n"
[System.IO.File]::WriteAllText($configPath, $config, (New-Object System.Text.UTF8Encoding($false)))
Ok ('已写好配置：' + $configPath)

Step '3. 试跑隧道（前台跑 12 秒，看能不能连上 Cloudflare）'
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$testLog = Join-Path $LogDir 'tunnel-test.log'
Remove-Item $testLog -ErrorAction SilentlyContinue
$proc = Start-Process -FilePath $Cloudflared `
  -ArgumentList @('tunnel', '--config', $configPath, 'run', $TunnelName) `
  -RedirectStandardError $testLog -WindowStyle Hidden -PassThru
Start-Sleep -Seconds 12
$testText = (Get-Content -LiteralPath $testLog -Raw -ErrorAction SilentlyContinue)
$connected = $testText -match 'Registered tunnel connection'
if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1
if ($connected) {
  Ok '隧道连上了 Cloudflare（几秒内就绪正常）'
} else {
  Warn '这次试跑没看到「Registered tunnel connection」，先看看日志：'
  if ($testText) { ($testText -split "`n" | Select-Object -Last 8) | ForEach-Object { '      ' + $_.Trim() } }
  Line ''
  Line '  常见原因：笔记本完全连不上 Cloudflare（可以试手机热点）、或校园网/防火墙拦截。' -ForegroundColor Yellow
  Line '  先别急着装常驻：把上面几行发给我。' -ForegroundColor Yellow
  exit 1
}

if ($TestOnly) {
  Step '完成（-TestOnly：没有安装任何常驻项）'
  Line ('  手动跑：' + $Cloudflared + ' tunnel --config "' + $configPath + '" run ' + $TunnelName)
  exit 0
}

Step '4. 让隧道常驻（开机自动连）'

# 先清掉可能残留的 cloudflared 进程：刚才试跑的那个、以及旧服务留下的
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1

function New-TunnelTask {
  $taskName = 'ClassHub-Tunnel'
  $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($existing) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false }
  $action = New-ScheduledTaskAction -Execute $Cloudflared -Argument ('tunnel --config "' + $configPath + '" run ' + $TunnelName) -WorkingDirectory $Root
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'ClassHub 公网隧道（登录后自动启动）' | Out-Null
  Start-ScheduledTask -TaskName $taskName
  Ok ('已创建计划任务 ' + $taskName + '（登录后自动启动）')
}

if ($UseService) {
  # 用 Windows 服务：先把旧服务停干净、卸掉，再装（避免卡在「正在等待服务停止」）
  $svc = Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue
  if ($svc) {
    Warn '检测到旧服务，先停掉并卸载（避免卡住）'
    & sc.exe stop cloudflared | Out-Null
    Start-Sleep -Seconds 3
    Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
    & sc.exe delete cloudflared | Out-Null
    Start-Sleep -Seconds 2
  }
  & $Cloudflared service install
  Start-Sleep -Seconds 6
  $svc = Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue
  if ($svc) {
    if ($svc.Status -ne 'Running') { Start-Service -Name 'cloudflared' -ErrorAction SilentlyContinue; Start-Sleep -Seconds 3 }
    $svc = Get-Service -Name 'cloudflared'
    Ok ('服务状态：' + $svc.Status)
  } else {
    Warn '服务装不上，改用计划任务方式'
    New-TunnelTask
  }
} else {
  New-TunnelTask
  Line '     想改用 Windows 服务：加参数 -UseService（会先卸载旧服务再装）' 'DarkGray'
}

Step '5. 从公网自测（最多等 30 秒）'
$okPublic = $false
for ($i = 1; $i -le 6; $i++) {
  Start-Sleep -Seconds 5
  try {
    $resp = Invoke-WebRequest -Uri ('https://' + $Hostname + '/api/health') -TimeoutSec 10 -UseBasicParsing
    Ok ('公网返回 HTTP ' + $resp.StatusCode + '（第 ' + $i + ' 次尝试成功）')
    $okPublic = $true
    break
  } catch {
    Warn ('第 ' + $i + ' 次还没通：' + $_.Exception.Message)
  }
}

Line ''
if ($okPublic) {
  Line '—— 全部完成 ——' 'Green'
} else {
  Line '—— 隧道在跑，但公网还没通 ——' 'Yellow'
  Line '  多半是前端没在跑（4173 端口）。先执行：' 'Yellow'
  Line '    powershell -ExecutionPolicy Bypass -File .\start-prod.ps1 -Rebuild' 'White'
  Line '  然后再跑一次本脚本，或直接手机用流量打开试试。' 'Yellow'
}
Line ('  公网址：https://' + $Hostname)
Line ('  本机前端：http://localhost:' + $WebPort + '（必须一直开着）')
Line ''
