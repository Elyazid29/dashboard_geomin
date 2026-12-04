$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

# Dukung dua layout: repo lokal dengan folder frontend/, atau paket/GitHub
# yang menaruh Next.js langsung di root.
$frontendDir = Join-Path $root "frontend"
if (-not (Test-Path (Join-Path $frontendDir "package.json"))) {
    $frontendDir = $root
}

function Test-PortInUse([int]$Port) {
    return [bool](Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
}

if (Test-PortInUse 5000) {
    Write-Host "Port 5000 sudah dipakai. Jalankan .\stop.ps1 dulu." -ForegroundColor Yellow
    exit 1
}
if (Test-PortInUse 3000) {
    Write-Host "Port 3000 sudah dipakai. Jalankan .\stop.ps1 dulu." -ForegroundColor Yellow
    exit 1
}

if (-not (Test-Path (Join-Path $frontendDir ".next\BUILD_ID"))) {
    Write-Host "Build frontend dulu..." -ForegroundColor Cyan
    Push-Location $frontendDir
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
    Pop-Location
}

Write-Host "Menjalankan backend..." -ForegroundColor Cyan
Start-Process -FilePath "powershell.exe" -ArgumentList "-NoExit", "-Command", "Set-Location '$root\backend'; node index.js" -WindowStyle Normal

Start-Sleep -Seconds 2

Write-Host "Menjalankan frontend..." -ForegroundColor Cyan
Start-Process -FilePath "powershell.exe" -ArgumentList "-NoExit", "-Command", "Set-Location '$frontendDir'; npm.cmd start" -WindowStyle Normal

Start-Sleep -Seconds 4
Start-Process "http://localhost:3000"

Write-Host ""
Write-Host "Web dibuka di http://localhost:3000" -ForegroundColor Green
Write-Host "Backend dan frontend berjalan di dua jendela PowerShell."
Write-Host "Untuk mematikan: .\stop.ps1"
