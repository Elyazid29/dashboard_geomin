$taskNames = @("Geomin Backend", "Geomin Frontend")
foreach ($name in $taskNames) {
    try {
        $task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
        if ($task) {
            Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
            Write-Host "Scheduled task '$name' dihentikan."
        }
    } catch {
        Write-Host "Tidak bisa menghentikan scheduled task '$name' (bukan admin atau task tidak ada)."
    }
}

$ports = 3000, 5000
foreach ($port in $ports) {
    $processes = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($processId in $processes) {
        try {
            Stop-Process -Id $processId -Force -ErrorAction Stop
            Write-Host "Port $port dihentikan (PID $processId)."
        } catch {
            Write-Host "Gagal menghentikan PID $processId di port $port."
        }
    }
}
