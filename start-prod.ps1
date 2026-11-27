<#
  班级小组积分管理系统 · 生产模式启动（长期运行用）

  说明：
    · 后端用 node dist/src/server.js（不用 ts-node-dev 热重载），更稳、不吃内存
    · 前后端都在后台隐藏窗口运行，日志写到 logs\ 目录
    · 会检查数据库、检查隧道服务；可重复执行（已经在跑的会跳过）
    · -Rebuild 会先停掉正在运行的服务再编译（否则 Prisma 引擎文件被占用会编译失败），
      并检查编译退出码，失败了会明确报错
    · 老的 start-all.ps1（开发模式本地启动器）已废弃，移到 _removed-old-files-2026-10-16.zip

  用法：
    .\start-prod.ps1                 # 正常启动
    .\start-prod.ps1 -Rebuild        # 改了代码后：重新编译再启动
    .\start-prod.ps1 -NoTunnel       # 不管隧道，只起本地服务

  被系统拦住执行时：
    powershell -ExecutionPolicy Bypass -File .\start-prod.ps1
#>
param(
  [switch]$Rebuild,
  [switch]$NoTunnel,
  [int]$ApiPort = 3001,
  [int]$WebPort = 4173
)

$ErrorActionPreference = 'Continue'
$root = $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

function Step([string]$text) { Write-Host ("▶ " + $text) -ForegroundColor Cyan }
function Ok([string]$text) { Write-Host ("  ✔ " + $text) -ForegroundColor Green }
function Warn([string]$text) { Write-Host ("  ! " + $text) -ForegroundColor Yellow }

function Test-OpenPort([int]$port) {
  return [bool](Test-NetConnection -ComputerName 'localhost' -Port $port -InformationLevel Quiet -WarningAction SilentlyContinue)
}

function Wait-Port([int]$port, [int]$seconds) {
  for ($i = 0; $i -lt $seconds; $i++) {
    if (Test-OpenPort $port) { return $true }
    Start-Sleep -Seconds 1
  }
  return (Test-OpenPort $port)
}

# 停掉占用某个端口的进程（重新编译前必须停：不然后端一直占着
# Prisma 的 query_engine-windows.dll.node，prisma generate 会 EPERM 报错，
# 而它一失败，npm run build 里的 tsc 就不会执行，dist 会停留在旧代码）
function Stop-PortProcess([int]$port, [string]$name) {
  $stopped = $false
  $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  foreach ($conn in $conns) {
    $procId = $conn.OwningProcess
    try {
      Stop-Process -Id $procId -Force -ErrorAction Stop
      Ok ("已停止旧的" + $name + "（PID " + $procId + "）")
      $stopped = $true
    } catch {
      Warn ("停止" + $name + "失败：" + $_.Exception.Message)
    }
  }
  return $stopped
}

# ---------- 0. 找 node / npm ----------
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
  foreach ($p in @("$env:ProgramFiles\nodejs\node.exe", "${env:ProgramFiles(x86)}\nodejs\node.exe", "$env:LOCALAPPDATA\Programs\nodejs\node.exe")) {
    if (Test-Path $p) { $node = $p; break }
  }
}
if (-not $node) {
  Warn '没找到 Node.js，请先安装（https://nodejs.org 下载 LTS 版）'
  exit 1
}
$nodeDir = Split-Path $node
$npm = Join-Path $nodeDir 'npm.cmd'
if (-not (Test-Path $npm)) { $npm = (Get-Command npm -ErrorAction SilentlyContinue).Source }
Ok ("Node：" + $node)

Write-Host ''
Write-Host '=== 班级积分系统 · 生产模式启动 ===' -ForegroundColor Cyan

# ---------- 1. 数据库 ----------
Step '检查 PostgreSQL'
$envPath = Join-Path $backend '.env'
if (-not (Test-Path $envPath)) { Warn '缺少 backend\.env，请先复制 .env.example 并填好 DATABASE_URL'; exit 1 }
$envLine = Get-Content $envPath | Where-Object { $_ -match '^\s*DATABASE_URL' } | Select-Object -First 1
if ($envLine -match '@([^:/]+):(\d+)') {
  $dbHost = $Matches[1]
  $dbPort = [int]$Matches[2]
  if (Test-OpenPort $dbPort) {
    Ok ("数据库可连通 " + $dbHost + ':' + $dbPort)
  } else {
    Warn ("连不上数据库 " + $dbHost + ':' + $dbPort + '，尝试启动 postgresql 服务…')
    Get-Service | Where-Object { $_.Name -like 'postgres*' } | ForEach-Object {
      try { Start-Service $_.Name; Ok ('已启动服务 ' + $_.Name) } catch { Warn ('启动失败：' + $_.Name) }
    }
    Start-Sleep -Seconds 5
    if (-not (Test-OpenPort $dbPort)) { Warn '数据库仍然连不上，请手动检查 PostgreSQL 服务'; exit 1 }
  }
}

# ---------- 2. 后端 ----------
Step '后端（Express + Prisma）'

# 重新编译前必须先停掉正在运行的后端/前端，否则 Prisma 引擎文件被占用，
# prisma generate 会失败（EPERM），接着 tsc 不会执行，dist 会停留旧代码。
if ($Rebuild) {
  Write-Host '  重新编译：先停掉正在运行的服务…' -ForegroundColor DarkGray
  $stoppedAny = $false
  if (Stop-PortProcess $ApiPort '后端') { $stoppedAny = $true }
  if (Stop-PortProcess $WebPort '前端') { $stoppedAny = $true }

  # 兜底：按端口找不到、但还残留的 node 进程（比如崩过没退干净的）也清掉，
  # 否则它会继续占着 Prisma 引擎文件，prisma generate 就会一直 EPERM
  $stale = @()
  try {
    $stale = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -and $_.CommandLine -like '*class-manager*' })
  } catch { $stale = @() }
  foreach ($proc in $stale) {
    try {
      Stop-Process -Id $proc.ProcessId -Force -ErrorAction Stop
      Ok ("已清理残留的 node 进程（PID " + $proc.ProcessId + "）")
      $stoppedAny = $true
    } catch { }
  }

  # 给 Windows 一点时间释放文件句柄（不然紧接着的 prisma generate 还是可能失败）
  Start-Sleep -Seconds 3
  if (-not $stoppedAny) { Ok '当前没有在运行的服务' }
}

Push-Location $backend
$serverJs = Join-Path $backend 'dist\src\server.js'
if ($Rebuild -or -not (Test-Path $serverJs)) {
  Write-Host '  编译中（prisma generate + tsc，约 20~60 秒）…' -ForegroundColor DarkGray
  & $npm run build *>&1 | Tee-Object -FilePath (Join-Path $logs 'build-backend.log') | Out-Null
  $backendBuildCode = $LASTEXITCODE
  if ($backendBuildCode -ne 0 -or -not (Test-Path $serverJs)) {
    Pop-Location
    Warn ("后端编译失败（退出码 " + $backendBuildCode + "），看 logs\build-backend.log")
    Warn '常见原因：后端还在运行、占着 Prisma 引擎文件；先关掉那些 node 进程再重跑'
    exit 1
  }
  Ok '后端编译完成'
} else {
  Ok '已有编译产物（要重新编译请加 -Rebuild）'
}

Write-Host '  同步数据库表结构（prisma db push）…' -ForegroundColor DarkGray
& node (Join-Path $backend 'node_modules\prisma\build\index.js') db push *>&1 |
  Tee-Object -FilePath (Join-Path $logs 'dbpush.log') | Out-Null
Ok '表结构已同步'

if (Test-OpenPort $ApiPort) {
  Ok ("后端已经在运行（" + $ApiPort + "），跳过")
} else {
  Start-Process -FilePath $node -ArgumentList 'dist/src/server.js' -WorkingDirectory $backend -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logs 'backend.log') `
    -RedirectStandardError (Join-Path $logs 'backend-error.log')
  if (Wait-Port $ApiPort 60) { Ok ("后端已就绪：http://localhost:" + $ApiPort) }
  else { Warn '后端 60 秒内没起来，请看 logs\backend-error.log' }
}
Pop-Location

# ---------- 3. 前端 ----------
Step '前端（静态站点 + 代理）'
Push-Location $frontend
$indexHtml = Join-Path $frontend 'dist\index.html'
if ($Rebuild -or -not (Test-Path $indexHtml)) {
  Write-Host '  构建中（vite build，约 20~60 秒）…' -ForegroundColor DarkGray
  & $npm run build *>&1 | Tee-Object -FilePath (Join-Path $logs 'build-frontend.log') | Out-Null
  $frontendBuildCode = $LASTEXITCODE
  if ($frontendBuildCode -ne 0 -or -not (Test-Path $indexHtml)) {
    Pop-Location
    Warn ("前端构建失败（退出码 " + $frontendBuildCode + "），看 logs\build-frontend.log")
    exit 1
  }
  Ok '前端构建完成'
} else {
  Ok '已有构建产物（改了前端代码请加 -Rebuild）'
}

if (Test-OpenPort $WebPort) {
  Ok ("前端已经在运行（" + $WebPort + "），跳过")
} else {
  Start-Process -FilePath $node -ArgumentList 'node_modules\vite\bin\vite.js', 'preview', '--port', "$WebPort", '--host' `
    -WorkingDirectory $frontend -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logs 'frontend.log') `
    -RedirectStandardError (Join-Path $logs 'frontend-error.log')
  if (Wait-Port $WebPort 60) { Ok ("前端已就绪：http://localhost:" + $WebPort) }
  else { Warn '前端 60 秒内没起来，请看 logs\frontend-error.log' }
}
Pop-Location

# ---------- 3.5 自习室（Vue 子应用，2026-11-27 新增）----------
# 自习室的构建产物由后端在 /study 下托管（backend/src/app.ts 里找 study/dist）。
# 没装依赖（study\node_modules 不存在）就跳过：主站照常，只是 /study 打不开。
$studyDir = Join-Path (Split-Path $frontend -Parent) 'study'
$studyIndex = Join-Path $studyDir 'dist\index.html'
if (Test-Path (Join-Path $studyDir 'node_modules')) {
  Step '自习室（/study）'
  Push-Location $studyDir
  if ($Rebuild -or -not (Test-Path $studyIndex)) {
    Write-Host '  构建中（vite build，约 10~30 秒）…' -ForegroundColor DarkGray
    & $npm run build *>&1 | Tee-Object -FilePath (Join-Path $logs 'build-study.log') | Out-Null
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $studyIndex)) {
      Pop-Location
      # 自习室坏了不影响主站，所以只警告不退出
      Warn '自习室构建失败（主站不受影响），看 logs\build-study.log'
    } else {
      Ok '自习室构建完成'
    }
  } else {
    Ok '自习室有构建产物（改了 study\ 里的代码请加 -Rebuild）'
  }
  if (Test-Path $studyIndex) { Ok '自习室地址：/study' }
  Pop-Location
} else {
  Warn '自习室还没装依赖（study\node_modules 不存在），本次跳过；主站不受影响'
}

# ---------- 4. 隧道 ----------
if (-not $NoTunnel) {
  Step '公网隧道（Cloudflare）'
  $svc = Get-Service cloudflared -ErrorAction SilentlyContinue
  if ($svc) {
    if ($svc.Status -ne 'Running') {
      try { Start-Service cloudflared; Ok '已启动 cloudflared 服务' } catch { Warn 'cloudflared 服务启动失败（需要管理员）' }
    } else { Ok 'cloudflared 服务运行中' }
  } else {
    $cf = Join-Path $root 'cloudflared.exe'
    $cfg = Join-Path $env:USERPROFILE '.cloudflared\config.yml'
    if ((Test-Path $cf) -and (Test-Path $cfg)) {
      Start-Process -FilePath $cf -ArgumentList 'tunnel', 'run' -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logs 'tunnel.log') `
        -RedirectStandardError (Join-Path $logs 'tunnel-error.log')
      Ok '已临时启动隧道（建议先跑 .\setup-tunnel-A.ps1 装成服务，更稳）'
    } else {
      Warn '还没配置隧道，跑一次 .\setup-tunnel-A.ps1 就能拿到固定公网地址'
    }
  }
}

# ---------- 5. 汇总 ----------
$publicUrl = ''
$cfgPath = Join-Path $env:USERPROFILE '.cloudflared\config.yml'
if (Test-Path $cfgPath) {
  $m = Select-String -Path $cfgPath -Pattern 'hostname:\s*(\S+)' | Select-Object -First 1
  if ($m) { $publicUrl = 'https://' + $m.Matches[0].Groups[1].Value }
}

Write-Host ''
Write-Host '──────── 启动完成 ────────' -ForegroundColor Cyan
Write-Host ('本机访问：http://localhost:' + $WebPort) -ForegroundColor Green
if ($publicUrl) { Write-Host ('公网地址：' + $publicUrl) -ForegroundColor Green }
Write-Host '· 服务在后台运行，这个窗口可以关掉' -ForegroundColor Gray
Write-Host ('· 日志目录：' + $logs) -ForegroundColor Gray
Write-Host '· 这台电脑别关机、别睡眠（可跑 .\setup-power.ps1 一键设置）' -ForegroundColor Gray
Write-Host ''
