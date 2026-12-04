param(
    [string]$BackupTime = "01:00",
    [string]$EtlTime = "02:00",
    [switch]$SkipWeb,
    [switch]$SkipBackup,
    [switch]$SkipEtl
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$principal = [Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "Jalankan PowerShell sebagai Administrator untuk mendaftarkan scheduled task." -ForegroundColor Red
    exit 1
}

$ps = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
if (-not (Test-Path $ps)) { $ps = (Get-Command powershell.exe).Source }

$taskPrincipal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$webSettings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit ([TimeSpan]::Zero)
$jobSettings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Hours 2)

function New-GeominAction([string]$ScriptName) {
    return New-ScheduledTaskAction `
        -Execute $ps `
        -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$root\$ScriptName`"" `
        -WorkingDirectory $root
}

if (-not $SkipWeb) {
    $backendTrigger = New-ScheduledTaskTrigger -AtStartup
    try { $backendTrigger.Delay = "PT30S" } catch {}
    Register-ScheduledTask `
        -TaskName "Geomin Backend" `
        -Action (New-GeominAction "run-backend.ps1") `
        -Trigger $backendTrigger `
        -Principal $taskPrincipal `
        -Settings $webSettings `
        -Description "Menjalankan backend Geomin saat Windows start." `
        -Force | Out-Null
    Write-Host "Terdaftar: Geomin Backend (saat startup, delay 30 detik)." -ForegroundColor Green

    $frontendTrigger = New-ScheduledTaskTrigger -AtStartup
    try { $frontendTrigger.Delay = "PT45S" } catch {}
    Register-ScheduledTask `
        -TaskName "Geomin Frontend" `
        -Action (New-GeominAction "run-frontend.ps1") `
        -Trigger $frontendTrigger `
        -Principal $taskPrincipal `
        -Settings $webSettings `
        -Description "Menjalankan frontend Geomin production saat Windows start." `
        -Force | Out-Null
    Write-Host "Terdaftar: Geomin Frontend (saat startup, delay 45 detik)." -ForegroundColor Green
}

if (-not $SkipBackup) {
    $backupTrigger = New-ScheduledTaskTrigger -Daily -At $BackupTime
    Register-ScheduledTask `
        -TaskName "Geomin Backup" `
        -Action (New-GeominAction "backup-db.ps1") `
        -Trigger $backupTrigger `
        -Principal $taskPrincipal `
        -Settings $jobSettings `
        -Description "Backup harian database geomin ke folder backup." `
        -Force | Out-Null
    Write-Host "Terdaftar: Geomin Backup (harian $BackupTime)." -ForegroundColor Green
}

if (-not $SkipEtl) {
    $etlTrigger = New-ScheduledTaskTrigger -Daily -At $EtlTime
    Register-ScheduledTask `
        -TaskName "Geomin ETL" `
        -Action (New-GeominAction "run-etl.ps1") `
        -Trigger $etlTrigger `
        -Principal $taskPrincipal `
        -Settings $jobSettings `
        -Description "Menjalankan pipeline ETL Geomin harian." `
        -Force | Out-Null
    Write-Host "Terdaftar: Geomin ETL (harian $EtlTime)." -ForegroundColor Green
}

Write-Host ""
Write-Host "Scheduled task Geomin:" -ForegroundColor Cyan
Get-ScheduledTask -TaskName "Geomin *" -ErrorAction SilentlyContinue |
    Select-Object TaskName, State |
    Format-Table -AutoSize

Write-Host "Untuk menghapus: .\unregister-tasks.ps1"
