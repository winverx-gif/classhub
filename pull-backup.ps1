# Pull the latest ClassHub database backup from the laptop share to this desktop.
# Why: the only other copy lives on the laptop itself; if that disk dies, data is gone.
# Runs daily at 22:20 (the laptop backup job fires at 22:00).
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

try {
    if (-not (Test-Path $Source)) {
        throw "source not reachable: $Source (is the laptop on and logged in?)"
    }

    $latest = Get-ChildItem $Source -Filter 'class_manager_*.sql' -File |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    if (-not $latest) {
        throw "no backup file found in $Source"
    }

    $target = Join-Path $Dest $latest.Name
    if ((Test-Path $target) -and ((Get-Item $target).Length -eq $latest.Length)) {
        Write-Log "already have $($latest.Name) ($($latest.Length) bytes) - skip"
    }
    else {
        Copy-Item $latest.FullName $target -Force
        Write-Log "pulled $($latest.Name) ($($latest.Length) bytes)"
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
