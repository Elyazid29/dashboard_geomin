$ErrorActionPreference = "Stop"

$principal = [Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "Jalankan PowerShell sebagai Administrator untuk menghapus scheduled task." -ForegroundColor Red
    exit 1
}

$names = @("Geomin Backend", "Geomin Frontend", "Geomin Backup", "Geomin ETL")
foreach ($name in $names) {
    $task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if ($task) {
        try {
            Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
        } catch {}
        Unregister-ScheduledTask -TaskName $name -Confirm:$false
        Write-Host "Dihapus: $name" -ForegroundColor Green
    } else {
        Write-Host "Tidak ada: $name" -ForegroundColor DarkGray
    }
}
