<#
  看门狗：每 5 分钟检查一次，网站挂了就拉起来
  由「修复-重启后不自动恢复.ps1」注册为计划任务 ClassHub-Watchdog
  日志：logs\watchdog.log
#>
$ErrorActionPreference = 'Continue'
$root = Split-Path $PSScriptRoot -Parent
$log = Join-Path $root 'logs\watchdog.log'
$start = Join-Path $root 'start-prod.ps1'

function Log([string]$m) {
  ('[' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '] ' + $m) | Out-File -FilePath $log -Append -Encoding utf8
}

$api = $false
try {
  $h = Invoke-RestMethod -Uri 'http://localhost:3001/api/health' -TimeoutSec 8
  $api = [bool]($h.success -and $h.data.status -eq 'up')
} catch { $api = $false }

$web = [bool](Test-NetConnection -ComputerName 'localhost' -Port 4173 -InformationLevel Quiet -WarningAction SilentlyContinue)
$cf = [bool](Get-Process cloudflared -ErrorAction SilentlyContinue)

if ($api -and $web -and $cf) { return }

Log ('异常：api=' + $api + ' web=' + $web + ' tunnel=' + $cf + ' → 拉起 start-prod.ps1')
try {
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $start *>> $log
  Log '启动脚本执行完毕'
} catch {
  Log ('启动失败：' + $_.Exception.Message)
}