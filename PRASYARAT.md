# Prasyarat di Laptop Teman

Install semua ini sebelum menjalankan `setup.ps1`.

## 1. Node.js LTS

Download: https://nodejs.org/

- Pilih **LTS**.
- Install dengan pengaturan default.
- Setelah selesai, buka PowerShell baru dan cek:

```powershell
node -v
npm -v
```

## 2. Python 3.10+

Download: https://www.python.org/downloads/windows/

- Saat install, centang **Add Python to PATH**.
- Cek:

```powershell
python --version
```

## 3. SQL Server Express

Download: https://www.microsoft.com/en-us/sql-server/sql-server-downloads

- Pilih **Express**.
- Pilih tipe instalasi **Basic**.
- Instance default: `SQLEXPRESS`.
- Pakai **Windows Authentication**.

Cek service berjalan:

```powershell
Get-Service -Name "MSSQL*"
```

## 4. SQL Server Management Studio (SSMS)

Download: https://learn.microsoft.com/en-us/sql/ssms/download-sql-server-management-studio-ssms

SSMS berguna untuk:

- Melihat database `geomin`.
- Restore manual jika `setup.ps1` gagal.
- Cek tabel dan view.

## 5. ODBC Driver for SQL Server

Download: https://learn.microsoft.com/en-us/sql/connect/odbc/download-odbc-driver-for-sql-server

Install **ODBC Driver 17 for SQL Server** atau **18**.

## 6. Internet

Dibutuhkan sekali saat `setup.ps1` menjalankan:

- `npm install`
- `pip install`

Setelah dependency terpasang, web bisa dijalankan tanpa internet.

## Urutan Menjalankan

1. Extract folder `geomin_siap_pakai`.
2. Buka PowerShell di folder itu.
3. Jalankan:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
.\setup.ps1
```

4. Setelah selesai:

```powershell
.\start.ps1
```

5. Browser terbuka di `http://localhost:3000`.

Jika PowerShell memblokir script:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
powershell -ExecutionPolicy Bypass -File .\start.ps1
```
