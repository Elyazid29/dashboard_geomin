param(
    [string]$Python = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$logDir = Join-Path $root "logs"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$logFile = Join-Path $logDir "etl.log"

function Write-Log([string]$Message) {
    $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Message"
    Write-Host $line
    Add-Content -Path $logFile -Value $line -Encoding UTF8
}

$pipeline = Join-Path $root "script\main_pipeline.py"
if (-not (Test-Path $pipeline)) {
    Write-Log "GAGAL: pipeline tidak ditemukan: $pipeline"
    exit 1
}

$venvPython = Join-Path $root "script\.venv\Scripts\python.exe"
if (-not $Python) {
    if (Test-Path $venvPython) {
        $Python = $venvPython
    } else {
        $Python = "python"
    }
}

Write-Log "Mulai ETL. Python: $Python"
Write-Log "Pipeline: $pipeline"

& $Python $pipeline 2>&1 | Tee-Object -FilePath $logFile -Append
$code = $LASTEXITCODE

if ($code -eq 0) {
    Write-Log "SUKSES: ETL selesai."
} else {
    Write-Log "GAGAL: ETL keluar dengan kode $code."
}

exit $code
