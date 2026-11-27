<#
  班级小组积分管理系统 · 让这台电脑「不睡眠」（长期开公网的关键一步）

  做的事（只对「插着电源」的情况生效，笔记本电池模式下不动）：
    · 永不自动睡眠 / 永不休眠 / 屏幕可以关但电脑不睡
    · 合上盖子也不睡眠

  用法（建议以管理员身份运行）：
    powershell -ExecutionPolicy Bypass -File .\setup-power.ps1

  想恢复系统默认：把下面几行里的 0 改成你想要的值（例如 15 表示 15 分钟）再执行。
#>
$ErrorActionPreference = 'Continue'

function Ok([string]$t) { Write-Host ("  ✔ " + $t) -ForegroundColor Green }
function Warn([string]$t) { Write-Host ("  ! " + $t) -ForegroundColor Yellow }

Write-Host ''
Write-Host '=== 关闭自动睡眠（插电时） ===' -ForegroundColor Cyan

& powercfg /change standby-timeout-ac 0
& powercfg /change hibernate-timeout-ac 0
& powercfg /change monitor-timeout-ac 10
& powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
& powercfg /setactive SCHEME_CURRENT

$lid = (powercfg /query SCHEME_CURRENT SUB_BUTTONS LIDACTION | Select-String -Pattern 'Current AC Power Setting Index' | Select-Object -First 1)
Ok '插电时：永不睡眠、永不休眠；屏幕 10 分钟自动黑（不影响运行）'
if ($lid -and $lid.Line -match '0x00000000') { Ok '合上盖子也不睡眠' } else { Warn '合盖设置可能没生效，可在「控制面板 → 电源选项 → 选择关闭盖子的功能」里手动设为「不采取任何操作」' }

Write-Host ''
Write-Host '还需要手动注意的：' -ForegroundColor Yellow
Write-Host '  · 笔记本请一直插着电源，别放书包里（散热）' -ForegroundColor Gray
Write-Host '  · 别手动关机 / 别长按电源键；Windows 更新重启后会自动恢复（已注册开机自启任务）' -ForegroundColor Gray
Write-Host '  · 提醒：睡眠状态下公网地址会打不开，这是最常见的「网站挂了」原因' -ForegroundColor Gray
Write-Host ''
Read-Host '按回车关闭本窗口'
