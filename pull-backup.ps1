# Pull ClassHub database backups from the laptop share to this desktop.
# Why: the only other copy lives on the laptop itself; if that disk dies, data is gone.
# Runs daily at 22:20 (the laptop backup job fires at 22:00).
#
# 2026-12-10: changed from "pull only the newest file" to "backfill everything missing".
#   The old version skipped whole days whenever the desktop was off/asleep at 22:20
#   (e.g. 2026-12-05 was never copied and could never be recovered by the job).
#   Now every daily .sql that is not here yet gets copied, so one missed run heals itself
#   on the next run.
#
# NOTE: keep this file pure ASCII -- PowerShell 5.1 reads .ps1 as GBK and Chinese text breaks.
# DEPENDENCY: the laptop must keep this IP. It was 192.0.2.1.105 before, now 192.0.2.10,
# so bind it in the router DHCP (MAC reservation) or set a static IP on the laptop.
# Hostname UNC (\\desktop-j3k3j5f\d) does NOT resolve for SMB, so we use the IP.

$ErrorActionPreference = 'Stop'

$Source = '\\192.0.2.10\d\class-manager\class-manager\backups'
$Dest   = 'D:\Users\user\Desktop\class-manager\class-manager\_db-backups'
$Keep   = 30
$Log    = Join-Path $Dest 'pull.log'

if (-not (Test-Path $Dest)) {
    New-Item -ItemType Directory -Path $Dest -Force | Out-Null
}

function Write-Log([string]$msg) {
    $line = ('[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg)
    Add-Content -Path $Log -Value $line -Encoding ASCII
    Write-Host $line
}

function Test-SameFile([string]$a, [string]$b) {
    if (-not (Test-Path $b)) { return $false }
    if ((Get-Item $a).Length -ne (Get-Item $b).Length) { return $false }
    return (Get-FileHash $a -Algorithm MD5).Hash -eq (Get-FileHash $b -Algorithm MD5).Hash
}

try {
    if (-not (Test-Path $Source)) {
        throw "source not reachable: $Source (is the laptop on and logged in?)"
    }

    $sourceFiles = Get-ChildItem $Source -Filter 'class_manager_*.sql' -File | Sort-Object Name
    if (-not $sourceFiles) {
        throw "no backup file found in $Source"
    }

    $pulled = 0
    $skipped = 0

    foreach ($file in $sourceFiles) {
        $target = Join-Path $Dest $file.Name
        if (Test-SameFile $file.FullName $target) {
            $skipped++
            continue
        }

        Copy-Item $file.FullName $target -Force

        # Z: sometimes reports the copy as done before the bytes hit disk; verify and retry once.
        if (-not (Test-SameFile $file.FullName $target)) {
            Start-Sleep -Milliseconds 400
            Copy-Item $file.FullName $target -Force
            if (-not (Test-SameFile $file.FullName $target)) {
                throw "checksum mismatch after copy: $($file.Name)"
            }
        }

        Write-Log "pulled $($file.Name) ($($file.Length) bytes)"
        $pulled++
    }

    if ($pulled -eq 0) {
        Write-Log "up to date: $skipped file(s) already local"
    }
    else {
        Write-Log "backfilled $pulled file(s); $skipped already local"
    }

    # Keep the newest $Keep copies, delete the rest.
    $files = Get-ChildItem $Dest -Filter 'class_manager_*.sql' -File |
        Sort-Object LastWriteTime -Descending
    if ($files.Count -gt $Keep) {
        $files | Select-Object -Skip $Keep | ForEach-Object {
            Remove-Item $_.FullName -Force
            Write-Log "removed old $($_.Name)"
        }
    }

    $count = (Get-ChildItem $Dest -Filter 'class_manager_*.sql' -File).Count
    Write-Log "ok: $count local copies in $Dest"
    exit 0
}
catch {
    Write-Log "ERROR: $($_.Exception.Message)"
    exit 1
}
