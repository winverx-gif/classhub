<#
  ClassHub 开服（把网站重新开起来）

  用法（在本项目根目录）：
    .\start-site.ps1              # 开公网 + 本机服务（把之前禁用过的自启也一并恢复）
    .\start-site.ps1 -NoTunnel    # 只开本机（自己调试用，不对外）
    .\start-site.ps1 -Rebuild     # 顺便重新编译（改了代码时用）

  它做的事：
    1. 恢复被禁用的计划任务（ClassManager-AutoStart / ClassHub-Tunnel）
    2. 起隧道（没在跑就启动）
    3. 调用 start-prod.ps1 把前端 + 后端拉起来
    4. 等后端就绪，并从公网自测一次 https://classhub.example.com
#>
param(
  [switch]$NoTunnel,
  [switch]$Rebuild,
  [string]$Hostname = 'classhub.example.com',
  [int]$ApiPort = 3001
)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root
function Line([string]$t, [string]$c = 'Gray') { Write-Host $t -ForegroundColor $c }
function Ok([string]$t) { Write-Host ('  [OK] ' + $t) -ForegroundColor Green }
function Warn([string]$t) { Write-Host ('  [!] ' + $t) -ForegroundColor Yellow }
function Step([string]$t) { Write-Host ''; Write-Host $t -ForegroundColor Cyan }

Line ''
Line '—— ClassHub 开服 ——' 'White'

# 1) 恢复被禁用的自启任务
Step '1. 检查 / 恢复计划任务'
foreach ($name in @('ClassManager-AutoStart', 'ClassHub-Tunnel')) {
  $task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  if ($task) {
    if ($task.State -eq 'Disabled') {
      Enable-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue | Out-Null
      Ok ('已重新启用 ' + $name)
    } else {
      Ok ($name + ' 本来就是启用的')
    }
  }
}

# 2) 起隧道
if ($NoTunnel) {
  Step '2. 跳过隧道（-NoTunnel：只在本机可用）'
} else {
  Step '2. 起公网隧道'
  $running = @(Get-Process cloudflared -ErrorAction SilentlyContinue).Count -gt 0
  if ($running) {
    Ok '隧道已经在跑'
  } else {
    $task = Get-ScheduledTask -TaskName 'ClassHub-Tunnel' -ErrorAction SilentlyContinue
    if ($task) {
      Start-ScheduledTask -TaskName 'ClassHub-Tunnel'
      Start-Sleep -Seconds 4
      Ok '已启动计划任务 ClassHub-Tunnel'
    } else {
      $svc = Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue
      if ($svc) {
        & sc.exe start cloudflared | Out-Null
        Start-Sleep -Seconds 4
        Ok '已启动 cloudflared 服务'
      } else {
        Warn '没找到隧道任务或服务，先跑一次：.\setup-tunnel-laptop.ps1'
      }
    }
  }
}

# 3) 起前端 + 后端
Step '3. 启动前端 + 后端'
if ($Rebuild) {
  & (Join-Path $Root 'start-prod.ps1') -Rebuild
} else {
  & (Join-Path $Root 'start-prod.ps1')
}

# 4) 等后端就绪
Step '4. 等后端就绪'
$ready = $false
for ($i = 0; $i -lt 40; $i++) {
  try {
    $h = Invoke-RestMethod -Uri ('http://localhost:' + $ApiPort + '/api/health') -TimeoutSec 3
    $ready = $true
    if ($null -ne $h.online) { Ok ('后端就绪，当前在线 ' + $h.online + ' 人') } else { Ok '后端就绪' }
    break
  } catch { Start-Sleep -Seconds 1 }
}
if (-not $ready) { Warn '后端还没起来，看 logs\backend-error.log' }

# 5) 公网自测
if (-not $NoTunnel) {
  Step '5. 公网自测'
  $public = $false
  for ($i = 0; $i -lt 6; $i++) {
    try {
      $r = Invoke-WebRequest -Uri ('https://' + $Hostname + '/api/health') -TimeoutSec 15 -UseBasicParsing
      if ($r.StatusCode -eq 200) { Ok ('https://' + $Hostname + ' 正常（HTTP 200）'); $public = $true; break }
    } catch { Start-Sleep -Seconds 4 }
  }
  if (-not $public) {
    Warn '公网还没通（隧道刚起时可能要等 10~30 秒再试一次）'
    Line '  本机访问 http://localhost:4173 应该已经能用' 'DarkGray'
  }
}

Line ''
Line '—— 开服完成 ——' 'White'
Line ('  网址：https://' + $Hostname) 'Green'
