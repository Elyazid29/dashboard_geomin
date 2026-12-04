param(
    [string]$SqlServer = "",
    [string]$Database = "",
    [string]$BackupDir = "",
    [int]$Keep = 14
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

if (-not $SqlServer) { $SqlServer = if ($env:DB_SERVER) { $env:DB_SERVER } else { ".\SQLEXPRESS" } }
if (-not $Database) { $Database = if ($env:DB_DATABASE) { $env:DB_DATABASE } else { "geomin" } }
if (-not $BackupDir) { $BackupDir = Join-Path $root "backup" }

$logDir = Join-Path $root "logs"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
if (-not (Test-Path $BackupDir)) { New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null }
$logFile = Join-Path $logDir "backup.log"

function Write-Log([string]$Message) {
    $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Message"
    Write-Host $line
    Add-Content -Path $logFile -Value $line -Encoding UTF8
}

function Resolve-Sqlcmd {
    $cmd = Get-Command sqlcmd.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = @(
        "C:\Program Files\Microsoft SQL Server\Client SDK\ODBC\170\Tools\Binn\SQLCMD.EXE",
        "C:\Program Files\Microsoft SQL Server\Client SDK\ODBC\180\Tools\Binn\SQLCMD.EXE",
        "C:\Program Files\Microsoft SQL Server\110\Tools\Binn\SQLCMD.EXE"
    )
    foreach ($path in $candidates) {
        if (Test-Path $path) { return $path }
    }
    return $null
}

$sqlcmd = Resolve-Sqlcmd
if (-not $sqlcmd) {
    Write-Log "GAGAL: sqlcmd.exe tidak ditemukan. Install SQL Server Command Line Tools."
    exit 1
}

function Invoke-Sql([string]$Query, [string]$DatabaseName = "master") {
    $output = & $sqlcmd -S $SqlServer -E -d $DatabaseName -b -h -1 -W -Q $Query 2>&1
    return @{
        Code = $LASTEXITCODE
        Output = (($output | ForEach-Object { "$_" }) -join "`n").Trim()
    }
}

function Backup-Database([string]$TargetPath) {
    $safeDb = $Database.Replace("]", "]]")
    $safePath = $TargetPath.Replace("'", "''")
    $query = "BACKUP DATABASE [$safeDb] TO DISK = N'$safePath' WITH INIT, COPY_ONLY"
    return Invoke-Sql $query
}

$fileName = "${Database}_$(Get-Date -Format 'yyyyMMdd_HHmmss').bak"
$primaryPath = Join-Path $BackupDir $fileName

Write-Log "Mulai backup database '$Database' di server '$SqlServer'."
$result = Backup-Database $primaryPath

if ($result.Code -ne 0 -or -not (Test-Path $primaryPath)) {
    Write-Log "Backup langsung ke folder proyek gagal. Mencoba folder backup default SQL Server."
    if ($result.Output) { Write-Log "Detail: $($result.Output)" }

    $defaultDirResult = Invoke-Sql "SELECT CAST(SERVERPROPERTY('InstanceDefaultBackupPath') AS nvarchar(4000))"
    $defaultDir = $defaultDirResult.Output
    if ($defaultDirResult.Code -ne 0 -or -not $defaultDir) {
        Write-Log "GAGAL: folder backup default SQL Server tidak tersedia. Beri izin tulis service SQL Server ke '$BackupDir'."
        exit 1
    }

    $tempPath = Join-Path $defaultDir $fileName
    Write-Log "Backup ke folder default: $tempPath"
    $result = Backup-Database $tempPath
    if ($result.Code -ne 0 -or -not (Test-Path $tempPath)) {
        Write-Log "GAGAL: backup ke folder default juga gagal."
        if ($result.Output) { Write-Log "Detail: $($result.Output)" }
        exit 1
    }

    Copy-Item -Path $tempPath -Destination $primaryPath -Force
    Remove-Item -Path $tempPath -Force -ErrorAction SilentlyContinue
    Write-Log "Backup dipindahkan ke folder proyek: $primaryPath"
}

if (-not (Test-Path $primaryPath)) {
    Write-Log "GAGAL: file backup tidak ditemukan setelah proses selesai."
    exit 1
}

$sizeMb = [math]::Round((Get-Item $primaryPath).Length / 1MB, 2)
Write-Log "SUKSES: backup dibuat ($sizeMb MB): $primaryPath"

$oldBackups = Get-ChildItem -Path $BackupDir -Filter "${Database}_*.bak" -File |
    Sort-Object LastWriteTime -Descending |
    Select-Object -Skip $Keep
foreach ($old in $oldBackups) {
    try {
        Remove-Item -Path $old.FullName -Force -ErrorAction Stop
        Write-Log "Hapus backup lama: $($old.Name)"
    } catch {
        Write-Log "Gagal menghapus backup lama '$($old.Name)': $($_.Exception.Message)"
    }
}

exit 0
