$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# Dukung dua layout: repo lokal dengan folder frontend/, atau paket/GitHub
# yang menaruh Next.js langsung di root.
$frontendDir = Join-Path $root "frontend"
if (-not (Test-Path (Join-Path $frontendDir "package.json"))) {
    $frontendDir = $root
}
Set-Location $frontendDir

$logDir = Join-Path $root "logs"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$logFile = Join-Path $logDir "frontend.log"

if ((Test-Path $logFile) -and ((Get-Item $logFile).Length -gt 10MB)) {
    Move-Item -Path $logFile -Destination "$logFile.1" -Force
}

function Write-Log([string]$Message) {
    "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Message" |
        Tee-Object -FilePath $logFile -Append
}

$npm = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
if (-not $npm) {
    Write-Log "GAGAL: npm.cmd tidak ditemukan."
    exit 1
}

if (-not (Test-Path (Join-Path (Get-Location) ".next\BUILD_ID"))) {
    Write-Log "Build frontend belum ada. Menjalankan npm run build..."
    & $npm run build 2>&1 | Tee-Object -FilePath $logFile -Append
    if ($LASTEXITCODE -ne 0) {
        Write-Log "GAGAL: build frontend keluar dengan kode $LASTEXITCODE."
        exit $LASTEXITCODE
    }
}

$env:NODE_ENV = "production"
$env:PORT = "3000"
Write-Log "Menjalankan frontend production di port 3000..."

& $npm start 2>&1 | Tee-Object -FilePath $logFile -Append
$code = $LASTEXITCODE

Write-Log "Frontend berhenti dengan kode $code."
exit $code
