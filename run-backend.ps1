$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location (Join-Path $root "backend")

$logDir = Join-Path $root "logs"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$logFile = Join-Path $logDir "backend.log"

if ((Test-Path $logFile) -and ((Get-Item $logFile).Length -gt 10MB)) {
    Move-Item -Path $logFile -Destination "$logFile.1" -Force
}

$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) {
    $candidate = "C:\Program Files\nodejs\node.exe"
    if (Test-Path $candidate) { $node = $candidate }
}
if (-not $node) {
    "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] GAGAL: node.exe tidak ditemukan." |
        Tee-Object -FilePath $logFile -Append
    exit 1
}

$env:NODE_ENV = "production"
"[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] Menjalankan backend: $node index.js" |
    Tee-Object -FilePath $logFile -Append

& $node "index.js" 2>&1 | Tee-Object -FilePath $logFile -Append
$code = $LASTEXITCODE

"[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] Backend berhenti dengan kode $code." |
    Tee-Object -FilePath $logFile -Append
exit $code
