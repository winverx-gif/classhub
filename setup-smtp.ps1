<#
  一键配置「邮箱找回密码 / 绑定邮箱」的发信邮箱（可选功能）

  背景：
    ClassHub 支持学生自己用邮箱验证码重置密码（忘记密码）。这需要班里有一个能
    「发信」的邮箱账号，把配置写进 backend\.env 里的 SMTP_* 几行。
    不做也行——不配 = 这个功能自动关闭，学生忘了密码就找班主任重置（学生管理 → 重置密码）。

  用法（在项目根目录执行）：
    powershell -ExecutionPolicy Bypass -File .\setup-smtp.ps1
    powershell -ExecutionPolicy Bypass -File .\setup-smtp.ps1 -Test          # 写完顺便发一封测试邮件
    powershell -ExecutionPolicy Bypass -File .\setup-smtp.ps1 -Disable       # 关掉这个功能（清空 SMTP_*）

  想省事就用 QQ 邮箱（免费）：
    mail.qq.com 登录 → 设置 → 账号 → 开启「POP3/SMTP服务」→ 生成一串「授权码」
    —— 注意：SMTP 密码填的是这串「授权码」，不是邮箱登录密码！

  关于目标文件：脚本默认改「笔记本上那份」backend\.env（Z:\class-manager\class-manager\backend\.env），
  找不到才改当前目录的 backend\.env；也可以用 -Target 指定。改之前会自动备份。
#>
param(
  [string]$Target,
  [switch]$Disable,
  [switch]$Test
)

$ErrorActionPreference = 'Stop'

function Line($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }

# ---------- 0. 找 .env ----------
if (-not $Target) {
  $candidates = @(
    'Z:\class-manager\class-manager\backend\.env',
    (Join-Path $PSScriptRoot 'backend\.env'),
    (Join-Path (Get-Location) 'backend\.env')
  )
  $Target = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}

if (-not $Target) {
  Line '找不到 backend\.env' 'Red'
  Line '请在项目根目录执行，或用 -Target 指定路径，例如：'
  Line '  .\setup-smtp.ps1 -Target "Z:\class-manager\class-manager\backend\.env"'
  exit 1
}
$Target = (Resolve-Path -LiteralPath $Target).Path

Line ''
Line '=== 配置发信邮箱（邮箱验证码找回密码）===' Cyan
Line ("目标文件：" + $Target)
Line ''

$lines = @(Get-Content -LiteralPath $Target -Encoding UTF8)
$current = @{}
foreach ($line in $lines) {
  if ($line -match '^\s*(SMTP_[A-Z_]+)\s*=\s*(.*)$') {
    $current[$Matches[1]] = $Matches[2].Trim().Trim('"')
  }
}
$hasSmtp = $current.Count -gt 0
if ($hasSmtp) {
  Line '当前配置：'
  foreach ($key in ($current.Keys | Sort-Object)) {
    $value = $current[$key]
    if ($key -eq 'SMTP_PASS' -and $value) { $value = ('*' * [Math]::Min(8, $value.Length)) + '(已隐藏)' }
    Line ("  " + $key + ' = ' + $value)
  }
} else {
  Line '当前没有 SMTP 配置（也就是「邮箱找回密码」现在是关闭的）。'
}
Line ''

# ---------- 1. 关掉功能 ----------
if ($Disable) {
  $backup = "$Target.bak-$(Get-Date -Format yyyyMMdd-HHmmss)"
  Copy-Item -LiteralPath $Target -Destination $backup -Force
  $kept = $lines | Where-Object { $_ -notmatch '^\s*SMTP_[A-Z_]+\s*=' }
  $kept = @($kept) + @(
    '# 邮箱功能已关闭（想重新开启就跑一次 .\setup-smtp.ps1）'
    'SMTP_HOST='
    'SMTP_PORT=465'
    'SMTP_SECURE=true'
    'SMTP_USER='
    'SMTP_PASS='
    'SMTP_FROM='
    'SMTP_FROM_NAME=ClassHub 班级系统'
  )
  [System.IO.File]::WriteAllLines($Target, $kept, (New-Object System.Text.UTF8Encoding($false)))
  Line '已关闭邮箱功能（SMTP_* 都清空了）。' Green
  Line ("原文件备份：" + (Split-Path $backup -Leaf))
  Line ''
  Line '记得重启后端才生效。' Yellow
  exit 0
}

# ---------- 2. 收集配置 ----------
Line '常用的两个邮箱服务（都要先去邮箱设置里开启 SMTP 并生成「授权码」）：'
Line '  [1] QQ 邮箱     smtp.qq.com   465 端口 SSL（推荐）'
Line '  [2] 163 邮箱    smtp.163.com  465 端口 SSL'
Line '  [3] 自定义服务器（学校邮箱等）'
Line ''
$choice = Read-Host '请选择 [1/2/3]（直接回车 = 1，保持原样 = 0）'

$hostName = ''
$port = 465
$secure = 'true'

switch ($choice) {
  '0' {
    if (-not $hasSmtp) { Line '没有可保持的配置，请重新运行并选择 1/2/3' Red; exit 1 }
    $hostName = $current['SMTP_HOST']
    $port = [int]($current['SMTP_PORT'] -as [int])
    if ($port -le 0) { $port = 465 }
    $secure = $current['SMTP_SECURE']
  }
  '2' { $hostName = 'smtp.163.com' }
  '3' {
    $hostName = (Read-Host '邮箱服务器地址（例如 smtp.example.com）').Trim()
    $portInput = (Read-Host '端口（465 = SSL，587 = STARTTLS；回车用 465）').Trim()
    if ($portInput) { $port = [int]$portInput }
    $secure = if ($port -eq 465) { 'true' } else { 'false' }
  }
  default { $hostName = 'smtp.qq.com' }
}

$userInput = Read-Host '发信邮箱地址（例如 123456@qq.com）'
if (-not $userInput.Trim()) { Line '邮箱地址不能为空' Red; exit 1 }
$userAddress = $userInput.Trim()

Line ''
Line '授权码怎么拿（QQ 邮箱）：mail.qq.com → 设置 → 账号 → POP3/SMTP 服务 → 开启 → 生成授权码'
$pass = (Read-Host '授权码（不是邮箱登录密码，粘贴进来即可）').Trim()
if (-not $pass) { Line '授权码不能为空' Red; exit 1 }

$fromNameInput = Read-Host '发件人显示名（回车 = ClassHub 班级系统）'
$fromName = if ($fromNameInput.Trim()) { $fromNameInput.Trim() } else { 'ClassHub 班级系统' }

# ---------- 3. 写回 .env ----------
$backup = "$Target.bak-$(Get-Date -Format yyyyMMdd-HHmmss)"
Copy-Item -LiteralPath $Target -Destination $backup -Force

$newValues = [ordered]@{
  'SMTP_HOST'      = $hostName
  'SMTP_PORT'      = "$port"
  'SMTP_SECURE'    = $secure
  'SMTP_USER'      = $userAddress
  'SMTP_PASS'      = $pass
  'SMTP_FROM'      = $userAddress
  'SMTP_FROM_NAME' = $fromName
}

$written = @{}
$result = foreach ($line in $lines) {
  if ($line -match '^\s*(SMTP_[A-Z_]+)\s*=') {
    $key = $Matches[1]
    if ($newValues.Contains($key) -and -not $written.ContainsKey($key)) {
      $written[$key] = $true
      $key + '=' + $newValues[$key]
    } else {
      # 多余 / 重复的 SMTP_ 行丢掉
    }
  } else {
    $line
  }
}
$result = @($result)
foreach ($key in $newValues.Keys) {
  if (-not $written.ContainsKey($key)) { $result += ($key + '=' + $newValues[$key]) }
}

# .env 用无 BOM 的 UTF-8 写回（带 BOM 会让 dotenv 把第一行读歪）
[System.IO.File]::WriteAllLines($Target, $result, (New-Object System.Text.UTF8Encoding($false)))

Line ''
Line '配置已写入 ✔' Green
Line ("  SMTP_HOST = " + $hostName)
Line ("  SMTP_PORT = " + $port + '（' + $(if ($secure -eq 'true') { 'SSL' } else { 'STARTTLS / 明文' }) + '）')
Line ("  SMTP_USER = " + $userAddress)
Line ("  发件人显示名 = " + $fromName)
Line ("  原文件已备份为：" + (Split-Path $backup -Leaf))
Line ''

# ---------- 4. 顺带测试 / 给下一步提示 ----------
$backend = Join-Path (Split-Path $Target -Parent) '.'
$testScript = Join-Path $backend 'scripts\test-mail.js'
$distMailer = Join-Path $backend 'dist\src\utils\mailer.js'

if ($Test -or (Read-Host '现在发一封测试邮件吗？[y/N]') -match '^[Yy]') {
  $inbox = Read-Host '发到哪个邮箱？（直接回车 = 就发到上面那个发信邮箱自己）'
  if (-not $inbox.Trim()) { $inbox = $userAddress }
  if (-not (Test-Path -LiteralPath $distMailer)) {
    Line ''
    Line '还没编译过后端，先编译一次再测试：' Yellow
    Line '  powershell -ExecutionPolicy Bypass -File .\start-prod.ps1 -Rebuild'
    Line ('跑完再执行：node backend\scripts\test-mail.js ' + $inbox)
    exit 0
  }
  Line ''
  Push-Location $backend
  node scripts\test-mail.js $inbox.Trim()
  Pop-Location
}

Line ''
Line '接下来（顺序别弄反）：' Cyan
Line '  1) 让后端重新读配置：powershell -ExecutionPolicy Bypass -File .\start-prod.ps1 -Rebuild'
Line '  2) 自己先测一遍：打开网站 → 登录 → 个人中心 → 「邮箱与密码找回」→ 绑定自己的邮箱'
Line '  3) 然后在登录页点「忘记密码」，走一遍收验证码 → 改密码的流程'
Line '  4) 通知同学们：想用这个功能就自己去个人中心绑邮箱（不绑也没关系）'
Line ''
Line '想关掉这个功能：跑 .\setup-smtp.ps1 -Disable（清空 SMTP_* 即可，数据库不用动）' Gray
Line ''
