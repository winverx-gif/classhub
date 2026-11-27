<#
  班级小组积分管理系统 · 方案 A：Cloudflare 命名隧道（固定公网地址）

  作用：把 https://classhub.example.com 长期、固定地指向本机的前端（默认 4173 端口）。
  只需跑一次；之后由 Windows 服务负责开机自启、断线重连。

  用法（右键「以管理员身份运行 PowerShell」，然后）：
    cd D:\class-manager\class-manager
    powershell -ExecutionPolicy Bypass -File .\setup-tunnel-A.ps1

  前提（脚本会一步步提示）：
    1) 已经有一个域名，并且把域名的 NS 托管到了 Cloudflare（免费套餐即可）
    2) 项目根目录有 cloudflared.exe
#>
param(
  [string]$Hostname = '',
  [string]$TunnelName = 'class-manager',
  [int]$WebPort = 4173
)

$ErrorActionPreference = 'Continue'
$root = $PSScriptRoot

function Line { Write-Host ('─' * 60) -ForegroundColor DarkGray }
function Step([string]$text) { Write-Host ''; Write-Host ("▶ " + $text) -ForegroundColor Cyan }
function Ok([string]$text) { Write-Host ("  ✔ " + $text) -ForegroundColor Green }
function Warn([string]$text) { Write-Host ("  ! " + $text) -ForegroundColor Yellow }

Write-Host ''
Write-Host '=== 方案 A：Cloudflare 命名隧道（固定公网地址） ===' -ForegroundColor Cyan

# ---------- 0. 找 cloudflared ----------
$cf = Join-Path $root 'cloudflared.exe'
if (-not (Test-Path $cf)) {
  $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
  if ($cmd) { $cf = $cmd.Source }
}
if (-not ($cf -and (Test-Path $cf))) {
  Warn '没找到 cloudflared.exe（应该在项目根目录）'
  Write-Host '  下载命令（约 52MB，1~2 分钟）：' -ForegroundColor White
  Write-Host ('  Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile "' + (Join-Path $root 'cloudflared.exe') + '"') -ForegroundColor White
  Read-Host '按回车退出'
  exit 1
}
Ok ("cloudflared：" + $cf)

# ---------- 1. 管理员权限（装服务需要） ----------
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Warn '当前不是管理员，最后一步「装成 Windows 服务」会失败'
  Write-Host '  建议：在开始菜单搜 PowerShell → 右键「以管理员身份运行」→ 再跑一次本脚本' -ForegroundColor Yellow
}

# ---------- 2. 登录 Cloudflare ----------
Step '第 1 步：登录 Cloudflare（会弹浏览器，选你的域名并授权）'
$cert = Join-Path $env:USERPROFILE '.cloudflared\cert.pem'
if (Test-Path $cert) {
  Ok '之前已经登录过（cert.pem 存在），跳过登录'
  Warn '如果要换成别的域名，先删掉这个文件再重跑：' + $cert
} else {
  & $cf tunnel login
  if (-not (Test-Path $cert)) { Warn '看起来没有登录成功，请重跑本脚本'; Read-Host '按回车退出'; exit 1 }
  Ok '登录成功'
}

# ---------- 3. 创建命名隧道 ----------
Step '第 2 步：创建命名隧道'
$tunnelsJson = (& $cf tunnel list --output json 2>$null) | Out-String
$tunnelId = ''
if ($tunnelsJson -match [regex]::Escape($TunnelName)) {
  Ok ("隧道 " + $TunnelName + " 已存在，跳过创建")
} else {
  $out = (& $cf tunnel create $TunnelName 2>&1) | Out-String
  Write-Host $out.Trim() -ForegroundColor DarkGray
}
if ($tunnelsJson -match '"id"\s*:\s*"([0-9a-fA-F\-]{36})"') { $tunnelId = $Matches[1] }
if (-not $tunnelId) {
  # 退路：从凭证文件名里取（cloudflared tunnel create 会生成 <uuid>.json）
  $cred = Get-ChildItem (Join-Path $env:USERPROFILE '.cloudflared\*.json') -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^[0-9a-fA-F\-]{36}\.json$' } |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($cred) { $tunnelId = [System.IO.Path]::GetFileNameWithoutExtension($cred.Name) }
}
if (-not $tunnelId) { Warn '没拿到隧道 ID，请把上面的输出发给我'; Read-Host '按回车退出'; exit 1 }
Ok ("隧道 ID：" + $tunnelId)

# ---------- 4. 域名 ----------
Step '第 3 步：要用哪个域名'
if (-not $Hostname) {
  Write-Host '  例如：class.mysite.com（这个子域名必须属于你已经托管到 Cloudflare 的域名）' -ForegroundColor DarkGray
  $Hostname = (Read-Host '  请输入完整域名').Trim()
}
if (-not $Hostname) { Warn '域名不能为空'; Read-Host '按回车退出'; exit 1 }
Ok ("公网地址将是：https://" + $Hostname)

# ---------- 5. 写 config.yml ----------
Step '第 4 步：写配置文件 config.yml'
$cfDir = Join-Path $env:USERPROFILE '.cloudflared'
$credFile = Join-Path $cfDir ($tunnelId + '.json')
if (-not (Test-Path $credFile)) { Warn ("凭证文件不存在：" + $credFile); Read-Host '按回车退出'; exit 1 }

$configPath = Join-Path $cfDir 'config.yml'
$configText = @"
tunnel: $TunnelName
credentials-file: $credFile
ingress:
  - hostname: $Hostname
    service: http://localhost:$WebPort
  - service: http_status:404
"@
[System.IO.File]::WriteAllText($configPath, $configText, (New-Object System.Text.UTF8Encoding($false)))
Ok ("已写入 " + $configPath)
Write-Host $configText.Trim() -ForegroundColor DarkGray

# ---------- 6. 解析域名 ----------
Step '第 5 步：把域名指向隧道（Cloudflare 里自动建 CNAME 记录）'
$dnsOut = (& $cf tunnel route dns $TunnelName $Hostname 2>&1) | Out-String
Write-Host $dnsOut.Trim() -ForegroundColor DarkGray
if ($dnsOut -match 'already exists') { Warn '这条解析已经存在了，跳过' } else { Ok '解析已创建' }

# ---------- 7. 试跑 ----------
Step '第 6 步：试跑隧道（15 秒）'
Write-Host '  如果这一步报错，先把报错内容发给我。' -ForegroundColor DarkGray
$try = Start-Process -FilePath $cf -ArgumentList 'tunnel', 'run', $TunnelName -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 15
if ($try.HasExited) {
  Warn '隧道退出了，可能是配置有问题（看 config.yml 与凭证路径）'
} else {
  Ok '隧道已连上 Cloudflare'
  Stop-Process -Id $try.Id -Force -ErrorAction SilentlyContinue
  Write-Host '  （先停掉试跑进程，接下来由 Windows 服务常驻）' -ForegroundColor DarkGray
}
Start-Sleep -Seconds 2

# ---------- 8. 复制配置到系统账户目录 ----------
Step '第 7 步：把配置复制到 Windows 服务用的目录'
$sysDir = Join-Path $env:SystemRoot 'System32\config\systemprofile\.cloudflared'
if ($isAdmin) {
  New-Item -ItemType Directory -Force -Path $sysDir | Out-Null
  Copy-Item $configPath (Join-Path $sysDir 'config.yml') -Force
  Copy-Item $credFile (Join-Path $sysDir ($tunnelId + '.json')) -Force
  Ok ("已复制到 " + $sysDir)
} else {
  Warn '不是管理员，跳过复制。装服务那一步会一起失败，请用管理员身份重跑。'
}

# ---------- 9. 装成 Windows 服务 ----------
Step '第 8 步：装成 Windows 服务（开机自启 + 崩了自动重启）'
$svc = Get-Service cloudflared -ErrorAction SilentlyContinue
if ($svc) {
  Ok 'cloudflared 服务已存在'
  if ($svc.Status -ne 'Running') { Start-Service cloudflared -ErrorAction SilentlyContinue }
} elseif ($isAdmin) {
  $install = (& $cf service install 2>&1) | Out-String
  Write-Host $install.Trim() -ForegroundColor DarkGray
  Start-Sleep -Seconds 3
  Start-Service cloudflared -ErrorAction SilentlyContinue
} else {
  Warn '请用管理员身份重跑本脚本以完成装服务'
}

Start-Sleep -Seconds 3
Line
$svc = Get-Service cloudflared -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq 'Running') { Ok ('cloudflared 服务状态：' + $svc.Status) }
else { Warn 'cloudflared 服务没有在运行，请看上面输出或发我截图' }

Line
Write-Host '完成！请用手机流量（不要连家里 WiFi）打开试试：' -ForegroundColor Green
Write-Host ('   https://' + $Hostname) -ForegroundColor White
Write-Host ''
Write-Host '如果打不开：' -ForegroundColor Yellow
Write-Host '  · 先确认前后端在跑：.\start-prod.ps1' -ForegroundColor Gray
Write-Host '  · 域名解析需要 1~5 分钟生效，可以等一会儿再试' -ForegroundColor Gray
Write-Host '  · 别忘了在 backend\.env 里加 ALLOW_REGISTER=false' -ForegroundColor Gray
Write-Host ''
Read-Host '按回车关闭本窗口'
