param(
    [string]$SqlServer = ".\SQLEXPRESS",
    [string]$Database = "geomin",
    [switch]$SkipRestore,
    [switch]$SkipInstall,
    [switch]$ForceRestore,
    [switch]$RegisterTasks
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

# Dukung dua layout: repo lokal dengan folder frontend/, atau paket/GitHub
# yang menaruh Next.js langsung di root.
$frontendDir = Join-Path $root "frontend"
if (-not (Test-Path (Join-Path $frontendDir "package.json"))) {
    $frontendDir = $root
}

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host "=== $Message ===" -ForegroundColor Cyan
}

function Fail([string]$Message) {
    Write-Host ""
    Write-Host "ERROR: $Message" -ForegroundColor Red
    exit 1
}

function Open-SqlConnection([string]$DatabaseName = "master") {
    Add-Type -AssemblyName System.Data
    $connectionString = "Server=$SqlServer;Database=$DatabaseName;Integrated Security=True;TrustServerCertificate=True;Encrypt=False;Connect Timeout=15;"
    $connection = New-Object System.Data.SqlClient.SqlConnection $connectionString
    $connection.Open()
    return $connection
}

function Invoke-SqlScalar($Connection, [string]$Sql) {
    $command = $Connection.CreateCommand()
    $command.CommandText = $Sql
    $command.CommandTimeout = 0
    return $command.ExecuteScalar()
}

function Invoke-SqlNonQuery($Connection, [string]$Sql) {
    $command = $Connection.CreateCommand()
    $command.CommandText = $Sql
    $command.CommandTimeout = 0
    $command.ExecuteNonQuery() | Out-Null
}

Write-Step "Cek prasyarat"
$missing = @()
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { $missing += "Node.js" }
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { $missing += "npm" }
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { $missing += "Python" }

if ($missing.Count -gt 0) {
    Write-Host "Belum terpasang: $($missing -join ', ')" -ForegroundColor Yellow
    Write-Host "Baca PRASYARAT.md, install dulu, lalu jalankan setup lagi."
    exit 1
}

Write-Host "Node.js : $(node -v)"
Write-Host "npm     : $(npm.cmd -v)"
Write-Host "Python  : $(python --version)"

if (-not $SkipRestore) {
    Write-Step "Restore database $Database"
    $backup = Join-Path $root "backup\geomin_20261204.bak"
    if (-not (Test-Path $backup)) {
        Fail "File backup tidak ditemukan: $backup"
    }

    try {
        $connection = Open-SqlConnection "master"
    } catch {
        Fail "Tidak bisa connect ke SQL Server '$SqlServer'. Pastikan service SQL Server berjalan dan memakai Windows Authentication. Detail: $($_.Exception.Message)"
    }

    try {
        $exists = [int](Invoke-SqlScalar $connection "SELECT COUNT(*) FROM sys.databases WHERE name = N'$Database'")
        if ($exists -eq 1 -and -not $ForceRestore) {
            Write-Host "Database $Database sudah ada. Restore dilewati."
        } else {
            $dataPath = [string](Invoke-SqlScalar $connection "SELECT CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS nvarchar(4000))")
            if ([string]::IsNullOrWhiteSpace($dataPath)) {
                Fail "Tidak bisa membaca folder data SQL Server. Restore manual lewat SSMS."
            }

            $dataPath = $dataPath.TrimEnd('\')
            $mdf = Join-Path $dataPath "$Database.mdf"
            $ldf = Join-Path $dataPath "${Database}_log.ldf"
            $backupSql = $backup.Replace("'", "''")
            $mdfSql = $mdf.Replace("'", "''")
            $ldfSql = $ldf.Replace("'", "''")

            if ($exists -eq 1) {
                Write-Host "Database sudah ada. Restore ulang karena -ForceRestore."
                Invoke-SqlNonQuery $connection "ALTER DATABASE [$Database] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;"
            }

            Write-Host "Restore dari: $backup"
            Write-Host "Data MDF   : $mdf"
            Write-Host "Log LDF    : $ldf"
            try {
                Invoke-SqlNonQuery $connection "RESTORE DATABASE [$Database] FROM DISK=N'$backupSql' WITH MOVE 'geomin' TO N'$mdfSql', MOVE 'geomin_log' TO N'$ldfSql', REPLACE;"
            } catch {
                Fail "Restore gagal: $($_.Exception.Message)"
            }

            if ($exists -eq 1) {
                Invoke-SqlNonQuery $connection "ALTER DATABASE [$Database] SET MULTI_USER;"
            }
            Write-Host "Restore selesai." -ForegroundColor Green
        }
    } finally {
        $connection.Close()
    }
}

Write-Step "Membuat konfigurasi environment"
$rawFolder = Join-Path $root "raw"
New-Item -ItemType Directory -Path $rawFolder -Force | Out-Null
$logsFolder = Join-Path $root "logs"
New-Item -ItemType Directory -Path $logsFolder -Force | Out-Null
$backupFolder = Join-Path $root "backup"
New-Item -ItemType Directory -Path $backupFolder -Force | Out-Null

$backendEnvPath = Join-Path $root "backend\.env"
if (-not (Test-Path $backendEnvPath)) {
    $jwt = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 48 | ForEach-Object { [char]$_ })
    $backendEnv = @(
        "PORT=5000",
        "DB_SERVER=$SqlServer",
        "DB_DATABASE=$Database",
        "DB_DRIVER={ODBC Driver 17 for SQL Server}",
        "RAW_FOLDER=$rawFolder",
        "FRONTEND_ORIGIN=http://localhost:3000",
        "JWT_SECRET=$jwt",
        "POWERBI_ENABLED=false",
        "POWERBI_EMBED_URL="
    )
    Set-Content -Path $backendEnvPath -Value $backendEnv -Encoding UTF8
    Write-Host "Dibuat: backend\.env"
} else {
    Write-Host "Sudah ada: backend\.env (tidak ditimpa)"
}

$frontendEnvPath = Join-Path $frontendDir ".env.local"
if (-not (Test-Path $frontendEnvPath)) {
    $frontendEnv = @(
        "NEXT_PUBLIC_API_URL=http://localhost:5000",
        "NEXT_PUBLIC_POWERBI_EMBED_URL="
    )
    Set-Content -Path $frontendEnvPath -Value $frontendEnv -Encoding UTF8
    Write-Host "Dibuat: $frontendEnvPath"
} else {
    Write-Host "Sudah ada: $frontendEnvPath (tidak ditimpa)"
}

if (-not $SkipInstall) {
    Write-Step "Install dependency backend"
    Push-Location (Join-Path $root "backend")
    & npm.cmd install
    if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "npm install backend gagal." }
    Pop-Location

    Write-Step "Install dependency frontend"
    Push-Location $frontendDir
    & npm.cmd install
    if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "npm install frontend gagal." }
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "Build frontend gagal." }
    Pop-Location

    Write-Step "Install dependency Python ETL"
    Push-Location (Join-Path $root "script")
    if (-not (Test-Path ".venv")) {
        python -m venv .venv
        if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "Gagal membuat virtualenv Python." }
    }
    & ".\.venv\Scripts\python.exe" -m pip install --upgrade pip
    if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "Gagal upgrade pip." }
    & ".\.venv\Scripts\python.exe" -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "Gagal install requirements Python." }
    Pop-Location
}

Write-Step "Selesai"
Write-Host "Setup berhasil." -ForegroundColor Green
Write-Host "Jalankan web dengan: .\start.ps1"
Write-Host "Login: admin / admin123 atau user / user123"

if ($RegisterTasks) {
    Write-Step "Mendaftarkan scheduled task"
    & (Join-Path $root "register-tasks.ps1")
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Pendaftaran task gagal. Jalankan PowerShell sebagai Administrator lalu:" -ForegroundColor Yellow
        Write-Host "  .\register-tasks.ps1" -ForegroundColor Yellow
    }
} else {
    Write-Host ""
    Write-Host "Opsional: daftarkan auto-start, backup harian, dan ETL harian:" -ForegroundColor Cyan
    Write-Host "  .\register-tasks.ps1   (jalankan sebagai Administrator)" -ForegroundColor Cyan
}
