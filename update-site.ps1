<#
  一键更新网站（尽量不打扰正在使用的同学）

  为什么需要它？
    · 前端（页面、样式、文案）：vite preview 每次都从磁盘读文件，
      所以只需要重新 build，**不用重启任何进程**，同学刷新一下就是新版
    · 后端（接口、权限、数据库字段）：Node 是把代码加载到内存里的，
      **必须重启进程**才生效（1~3 秒），这期间正在操作的同学可能遇到一次加载失败，刷新即可

  用法（在项目根目录）：
    .\update-site.ps1                 # 标准更新：编译前后端 + 重启（会先看在线人数，有人在用会让你确认）
    .\update-site.ps1 -Force          # 有人在用也照更新
    .\update-site.ps1 -FrontendOnly   # 只改了前端：只重新 build，**完全不停服务**（推荐！）
    .\update-site.ps1 -NoBuild        # 不编译，只重启（改了 .env / 想清一下内存时用）

  更新完会自动测一次公网地址，确认 https://classhub.example.com 正常。
#>
param(
  [switch]$Force,
  [switch]$FrontendOnly,
  [switch]$NoBuild,
  [string]$Hostname = 'classhub.example.com',
  [int]$ApiPort = 3001,
  [int]$WebPort = 4173
)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

function Line([string]$text, [string]$color = 'Gray') { Write-Host $text -ForegroundColor $color }
function Ok([string]$text) { Write-Host ('  [OK] ' + $text) -ForegroundColor Green }
function Warn([string]$text) { Write-Host ('  [!] ' + $text) -ForegroundColor Yellow }
function Step([string]$text) { Write-Host ''; Write-Host $text -ForegroundColor Cyan }

Line ''
Line '—— ClassHub 更新器 ——' 'White'
Line ('  网址：https://' + $Hostname + '    前端端口 ' + $WebPort + ' / 后端端口 ' + $ApiPort) 'DarkGray'

# 0) 只看在线人数：确认现在有没有人在用
Step '0. 看看现在有没有人在用'
$online = $null
try {
  $health = Invoke-RestMethod -Uri ('http://localhost:' + $ApiPort + '/api/health') -TimeoutSec 5
  $online = $health.online
} catch {
  Warn '后端没响应（可能没在跑），稍后会一并启动'
}

if ($null -eq $online) {
  Warn '读不到在线人数（后端版本较旧时会这样），跳过检查'
} elseif ($online -eq 0) {
  Ok '当前 0 人在线，放心更新'
} else {
  Warn ('当前有 ' + $online + ' 人在线')
  if (-not $Force -and -not $FrontendOnly) {
    Line ''
    Line ('  建议：等大家不用的时候再更新（顶栏「在线 N」或稍后重跑本脚本）') 'Yellow'
    Line ('  现在更新的话，他们那一瞬间可能要点一次刷新。') 'Yellow'
    Line ''
    $answer = Read-Host '  现在就更新吗？输入 y 继续（直接回车取消）'
    if ($answer.Trim().ToLower() -ne 'y') { Warn '已取消，没有做任何改动'; exit 0 }
  }
}

# 1) 只更新前端：不用重启，零中断
if ($FrontendOnly) {
  Step '1. 只重新构建前端（不重启任何进程）'
  Push-Location (Join-Path $Root 'frontend')
  $log = Join-Path $Root 'logs\build-frontend.log'
  & npm run build *>&1 | Tee-Object -FilePath $log | Out-Null
  $code = $LASTEXITCODE
  Pop-Location
  if ($code -ne 0) { Warn ('前端构建失败（退出码 ' + $code + '），看 logs\build-frontend.log'); exit 1 }
  Ok '前端已重新构建，页面文件已更新'
  Line '  同学只要刷新页面（手机上拉一下）就能看到新版，**没有中断**。' 'Green'
  exit 0
}

# 2) 标准更新 / 只重启
$started = Get-Date
if ($NoBuild) {
  Step '1. 只重启（不编译）'
} else {
  Step '1. 编译 + 重启（后端会有 1~3 秒中断）'
}

if ($NoBuild) {
  # 先把前后端停掉，再让 start-prod.ps1 重新拉起来（它自己不会重启已在跑的）
  foreach ($port in @($ApiPort, $WebPort)) {
    Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
      ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
  }
  Start-Sleep -Seconds 2
  & (Join-Path $Root 'start-prod.ps1')
} else {
  & (Join-Path $Root 'start-prod.ps1') -Rebuild
}

# 3) 等后端起来
Step '2. 等后端就绪'
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
  try {
    $null = Invoke-RestMethod -Uri ('http://localhost:' + $ApiPort + '/api/health') -TimeoutSec 3
    $ready = $true
    break
  } catch { Start-Sleep -Seconds 1 }
}
if ($ready) {
  $spent = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)
  Ok ('后端就绪，整个过程约 ' + $spent + ' 秒')
} else {
  Warn '过了 30 秒后端还没起来，看 logs\backend-error.log'
}

# 4) 公网自测
Step '3. 公网自测'
try {
  $r = Invoke-WebRequest -Uri ('https://' + $Hostname + '/api/health') -TimeoutSec 20 -UseBasicParsing
  if ($r.StatusCode -eq 200) {
    Ok ('https://' + $Hostname + ' 正常（HTTP 200）')
  } else {
    Warn ('公网返回 HTTP ' + $r.StatusCode)
  }
} catch {
  Warn ('公网自测失败：' + $_.Exception.Message)
  Line '  如果本机能开、公网不行：等 10 秒重试一次；还不行就检查隧道（Get-ScheduledTask ClassHub-Tunnel）' 'Yellow'
}

Line ''
Line '—— 完成 ——' 'White'
Line '  提醒：正在浏览的同学如果发现界面还是旧的，让他们刷新一下（Ctrl+F5 / 手机上拉刷新）。' 'DarkGray'
