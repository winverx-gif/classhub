<#
    2026-12-25：ClassHub 教室展示机开机脚本
    1. 等网络 / ClassHub 后端就绪（默认最多 180 秒；健康检查用 curl.exe -4，避开坏掉的 IPv6）
    2. 让屏幕常亮、不自动休眠（插电状态）
    3. 用 Edge 全屏应用窗口（普通配置，非 InPrivate）打开周汇总表，并自动进入展示模式
       —— 地址里的 tab=summary 会打开周汇总页，present=1 会铺满并保留背景 + 毛玻璃

    注意：不要用 Edge 的 --kiosk 展台模式。Edge kiosk 的两种模式都会强制 InPrivate，
         关闭窗口后登录 Cookie 会被清掉，每次开机都得重新登录。这里改用
         --app=<URL> --start-fullscreen 打开普通配置的全屏应用窗口，登录态才能保存。

    用法（任务计划程序里“登录时”运行它，触发器选“只在用户登录时运行”）：
        powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\ClassHub\ClassHub-开机展示.ps1"

    第一次使用（新 Edge 配置）：登录后停在 ClassHub 登录页，用键盘登录一次即可；
    登录会自动回到 ?tab=summary&present=1。之后登录态会按活动自动续期。

    默认用独立 Edge 配置，避免和日常浏览器抢窗口；想用默认 Edge 配置加 -UseDefaultProfile。
    需要改展示设备/账号时，可用 -Url 覆盖地址；不想每次改电源设置加 -NoPowerConfig。
    日志写到 %LOCALAPPDATA%\ClassHubDisplay\startup.log。
#>
[CmdletBinding()]
param(
    [string]$Url = 'https://classhub.example.com/leaderboard?tab=summary&present=1',
    [int]$WaitSeconds = 180,
    [string]$ProfileDirectory = (Join-Path $env:LOCALAPPDATA 'ClassHubDisplay\Edge'),
    [switch]$UseDefaultProfile,
    [switch]$NoPowerConfig
)

$ErrorActionPreference = 'Stop'
$stateDir = Join-Path $env:LOCALAPPDATA 'ClassHubDisplay'
$logPath = Join-Path $stateDir 'startup.log'
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

function Write-Log {
    param([string]$Message)
    $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
    try { Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8 } catch { }
    Write-Host $line
}

function Find-Edge {
    $candidates = @()
    if (${env:ProgramFiles(x86)}) {
        $candidates += (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe')
    }
    if ($env:ProgramFiles) {
        $candidates += (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
    }
    $candidates += (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\Application\msedge.exe')
    foreach ($path in $candidates) {
        if (Test-Path -LiteralPath $path) { return $path }
    }
    # 备选：从注册表的 App Paths 取
    foreach ($root in @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe',
                        'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe')) {
        try {
            $value = (Get-ItemProperty -LiteralPath $root -ErrorAction Stop).'(default)'
            if ($value -and (Test-Path -LiteralPath $value)) { return $value }
        } catch { }
    }
    return $null
}

Write-Log "开始：$Url"

# 已经有一个本站在跑展示窗口时，不重复开
# 兼容旧的 --kiosk 进程，也匹配新的 --app= 进程
try {
    $existing = Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe'" -ErrorAction SilentlyContinue |
        Where-Object {
            $_.CommandLine -and
            $_.CommandLine -like '*classhub.example.com*' -and
            ($_.CommandLine -like '*--app=*' -or $_.CommandLine -like '*--kiosk*')
        }
    if ($existing) {
        Write-Log '已有 ClassHub 展示窗口在运行，跳过。'
        exit 0
    }
} catch {
    Write-Log "检查旧 Edge 进程失败（继续启动）：$($_.Exception.Message)"
}

# 等网络 / 站点就绪
$wait = [Math]::Max(0, $WaitSeconds)
$uri = [Uri]$Url
$healthUrl = '{0}://{1}/api/health' -f $uri.Scheme, $uri.Authority
if ($wait -gt 0) {
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    } catch { }
    $curlCmd = Get-Command curl.exe -ErrorAction SilentlyContinue
    $curlExe = if ($curlCmd) { $curlCmd.Source } else { $null }
    $deadline = (Get-Date).AddSeconds($wait)
    $ready = $false
    while ((Get-Date) -lt $deadline) {
        try {
            if ($curlExe) {
                # 强制 IPv4：本地网络上 IPv6 会直接 reset，Invoke-WebRequest 会一直失败，
                # 最后只能等满 180 秒；Edge 自己会回退 IPv4，所以以前页面还能打开。
                $code = (& $curlExe -4 -sS --max-time 8 -o NUL -w '%{http_code}' $healthUrl 2>$null | Out-String).Trim()
                if ($LASTEXITCODE -eq 0 -and $code -eq '200') {
                    $ready = $true
                    break
                }
            } else {
                $response = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 8 -ErrorAction Stop
                if ($response.StatusCode -eq 200) {
                    $ready = $true
                    break
                }
            }
        } catch { }
        Start-Sleep -Seconds 3
    }
    if ($ready) {
        Write-Log "网络就绪：$healthUrl"
    } else {
        Write-Log "等待 ${wait} 秒后仍未连上 $healthUrl，继续打开（可能显示连接错误）"
    }
}

# 插电时屏幕常亮、不休眠。失败不影响打开页面。
if (-not $NoPowerConfig) {
    foreach ($setting in @('monitor-timeout-ac 0', 'standby-timeout-ac 0', 'hibernate-timeout-ac 0')) {
        try {
            $parts = $setting.Split(' ')
            $null = & powercfg.exe /change $parts[0] $parts[1] 2>&1
            if ($LASTEXITCODE -ne 0) {
                Write-Log "powercfg /change $setting 返回 $LASTEXITCODE（可能需要管理员权限）"
            }
        } catch {
            Write-Log "powercfg /change $setting 失败：$($_.Exception.Message)"
        }
    }
}

$edge = Find-Edge
if (-not $edge) {
    Write-Log '找不到 Microsoft Edge，无法打开展示页。'
    exit 1
}

# 不用 --kiosk：Edge kiosk 会强制 InPrivate，登录态不能保存。
# 这里用普通配置的全屏应用窗口；第一次登录一次，之后退出/重启仍保持登录。
$edgeArgs = @("--app=$Url", '--start-fullscreen', '--no-first-run', '--no-default-browser-check',
              '--disable-features=Translate,msEdgeFirstRunExperience', '--disable-session-crashed-bubble')
if (-not $UseDefaultProfile) {
    New-Item -ItemType Directory -Force -Path $ProfileDirectory | Out-Null
    $edgeArgs = @("--user-data-dir=`"$ProfileDirectory`"") + $edgeArgs
}

Write-Log "启动 Edge（$(if ($UseDefaultProfile) { '默认配置' } else { "独立配置：$ProfileDirectory" })）"
try {
    Start-Process -FilePath $edge -ArgumentList $edgeArgs | Out-Null
    Write-Log 'Edge 启动命令已发出。'
} catch {
    Write-Log "启动 Edge 失败：$($_.Exception.Message)"
    exit 1
}
