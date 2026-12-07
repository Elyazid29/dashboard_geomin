# Geomin Enterprise Dashboard

Dashboard GIS multi-komoditas untuk data drillhole Nikel dan Bauksit.

- Frontend: Next.js 16 + React 19 + Tailwind CSS 4
- Backend: Express + SQL Server (`geomin`)
- ETL: Python (`pandas`, `pyodbc`, `pyproj`)
- Peta: Leaflet / React Leaflet
- Power BI: opsional, hanya tab embed

## Struktur Repository

```text
.
├── app/                 # Halaman Next.js
├── components/          # Komponen dashboard, peta, QC, Power BI
├── public/              # Aset statis frontend
├── data/                # referensi.html
├── backend/             # API Express + koneksi SQL Server
├── script/              # Pipeline ETL Python
├── iup/                 # GeoJSON/batas IUP untuk layer peta
├── setup.ps1            # Setup otomatis: restore DB, env, dependency, build
├── start.ps1            # Jalankan backend + frontend manual
├── stop.ps1             # Hentikan backend + frontend + scheduled task web
├── register-tasks.ps1   # Daftarkan auto-start, backup harian, ETL harian
├── unregister-tasks.ps1 # Hapus scheduled task Geomin
├── backup-db.ps1        # Backup database ke folder backup/
├── run-etl.ps1          # Jalankan pipeline ETL (dipakai scheduler)
├── run-backend.ps1      # Jalankan backend production (dipakai scheduler)
├── run-frontend.ps1     # Jalankan frontend production (dipakai scheduler)
├── PRASYARAT.md         # Link install Node/Python/SQL Server/ODBC
├── backend/.env.example
└── frontend/.env.example
```

Folder berikut **tidak** ada di Git dan harus disiapkan sendiri:

- `raw/` — file Excel/CSV sumber ETL
- `backup/` — backup database
- `logs/` — log backend, frontend, ETL, dan backup
- `node_modules/`, `.next/`, `.venv/` — dependency/build lokal
- `.env`, `.env.local` — konfigurasi rahasia

## Prasyarat di Komputer Teman

1. **Node.js 20 LTS atau 22 LTS** + npm
2. **Python 3.10+**
3. **SQL Server Express** (instance `SQLEXPRESS`) + **SQL Server Management Studio** (opsional)
4. **ODBC Driver 17 atau 18 for SQL Server**
5. Git

Database memakai **Windows Authentication**, jadi tidak perlu membuat login SQL.

## Langkah 1 — Clone Repository

```powershell
git clone https://github.com/Elyazid29/dashboard_geomin.git
cd dashboard_geomin
```

## Cara Cepat di Windows

Jika memakai paket siap pakai yang sudah berisi `backup/geomin_20261204.bak`:

1. Install prasyarat dari `PRASYARAT.md`.
2. Buka PowerShell di folder aplikasi.
3. Jalankan:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
.\setup.ps1
```

4. Setelah selesai:

```powershell
.\start.ps1
```

5. Untuk mematikan web:

```powershell
.\stop.ps1
```

6. Opsional, daftarkan auto-start, backup harian, dan ETL harian. Buka PowerShell **sebagai Administrator**, lalu:

```powershell
.\register-tasks.ps1
```

Atau langsung saat setup:

```powershell
.\setup.ps1 -RegisterTasks
```

`setup.ps1` melakukan:

- Restore database `geomin`.
- Membuat `backend/.env` dan `frontend/.env.local`.
- Membuat `JWT_SECRET` acak.
- `npm install` backend dan frontend.
- Build frontend.
- Membuat Python virtualenv dan install requirement ETL.
- Opsional mendaftarkan scheduled task bila `-RegisterTasks` dipakai.

Jika database atau dependency sudah ada, setup tidak menimpa konfigurasi lama.

## Langkah 2 — Restore Database

File backup **tidak ada di GitHub**. Minta file berikut secara terpisah:

```text
geomin_20261204.bak
```

### Cara A — SQL Server Management Studio

1. Buka SSMS, connect ke `.\SQLEXPRESS`.
2. Klik kanan **Databases** → **Restore Database**.
3. Pilih **Device** → **...** → **Add** → pilih `geomin_20261204.bak`.
4. Pastikan database tujuan bernama `geomin`.
5. Buka tab **Options**, centang **Overwrite the existing database (WITH REPLACE)** jika `geomin` sudah ada.
6. Klik **OK**.

### Cara B — sqlcmd

Cek nama file logika di dalam backup:

```powershell
sqlcmd -S ".\SQLEXPRESS" -E -Q "RESTORE FILELISTONLY FROM DISK=N'C:\path\geomin_20261204.bak';"
```

Restore (sesuaikan path `.mdf`/`.ldf` dengan versi SQL Server yang terpasang):

```powershell
sqlcmd -S ".\SQLEXPRESS" -E -Q "RESTORE DATABASE [geomin] FROM DISK=N'C:\path\geomin_20261204.bak' WITH MOVE 'geomin' TO 'C:\Program Files\Microsoft SQL Server\MSSQL16.SQLEXPRESS\MSSQL\DATA\geomin.mdf', MOVE 'geomin_log' TO 'C:\Program Files\Microsoft SQL Server\MSSQL16.SQLEXPRESS\MSSQL\DATA\geomin_log.ldf', REPLACE;"
```

Verifikasi:

```powershell
sqlcmd -S ".\SQLEXPRESS" -E -d geomin -Q "SELECT COUNT(*) AS total_header FROM dbo.Dim_Header_Nikel;"
```

## Langkah 3 — Konfigurasi Environment

### Backend

```powershell
Copy-Item backend\.env.example backend\.env
notepad backend\.env
```

Contoh isi `backend/.env`:

```dotenv
PORT=5000
DB_SERVER=.\SQLEXPRESS
DB_DATABASE=geomin
DB_DRIVER={ODBC Driver 17 for SQL Server}
RAW_FOLDER=
FRONTEND_ORIGIN=http://localhost:3000
JWT_SECRET=ganti_dengan_secret_acak_minimal_32_karakter
POWERBI_ENABLED=false
POWERBI_EMBED_URL=
DASHBOARD_CACHE_TTL_MS=30000
QUERY_TIMEOUT_MS=15000
```

- `RAW_FOLDER` boleh dikosongkan. Default-nya folder `raw/` di dalam repo.
- `JWT_SECRET` wajib diganti dengan string acak panjang.
- Power BI hanya tampil jika `POWERBI_ENABLED=true` **dan** `POWERBI_EMBED_URL` diisi.
- `DASHBOARD_CACHE_TTL_MS` mengatur cache dashboard (default 30 detik).
- `QUERY_TIMEOUT_MS` mengatur timeout query SQL (default 15 detik).

### Frontend

Lokasi file env mengikuti layout:

- Repo lokal dengan folder `frontend/` → `frontend/.env.local`
- Paket/GitHub yang menaruh Next.js di root → `.env.local`

Script `setup.ps1` dan `start.ps1` otomatis mendeteksi layout.

```powershell
Copy-Item .env.example .env.local
notepad .env.local
```

Contoh isi `.env.local`:

```dotenv
NEXT_PUBLIC_API_URL=http://localhost:5000
NEXT_PUBLIC_POWERBI_EMBED_URL=
```

## Langkah 4 — Install Dependency

### Backend

```powershell
cd backend
npm install
```

### Frontend

```powershell
cd ..\frontend
npm install
```

### Python ETL

Dari root repository:

```powershell
cd ..\script
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Jika PowerShell memblokir aktivasi venv:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

## Langkah 5 — Jalankan Aplikasi

Buka **dua terminal**.

### Terminal 1 — Backend

```powershell
cd backend
node index.js
```

Backend berjalan di `http://localhost:5000`.

### Terminal 2 — Frontend

```powershell
cd frontend
npm run build
npm start
```

Frontend berjalan di `http://localhost:3000`.

Buka `http://localhost:3000`.

## Akun Login

| Username | Password | Role |
|---|---|---|
| `admin` | `admin123` | Admin |
| `user` | `user123` | User |

- Password disimpan sebagai **hash bcrypt**. Password plain text lama otomatis di-hash saat backend start atau saat login sukses.
- Setiap user bisa mengganti password sendiri lewat menu **Akun**.
- Admin bisa menambah user, mengubah role, mereset password, menonaktifkan akun, dan membatasi proyek lewat menu **Users**.
- User nonaktif tidak bisa login.
- Admin selalu bisa melihat semua proyek. User hanya melihat proyek yang diizinkan.

Ganti password default sebelum dipakai di lingkungan nyata.

## Menjalankan ETL

Ada dua cara.

### A — Lewat Web

1. Login sebagai `admin` atau `user`.
2. Buka **Input Data & Sync ETL**.
3. Upload file Excel/CSV.
4. Centang **Auto Process** atau klik **Jalankan Master ETL Pipeline**.

File akan disimpan ke folder `raw/`, lalu pipeline Python dijalankan.

### B — Manual

Letakkan file sumber di folder `raw/`, lalu dari root repository:

```powershell
python script\main_pipeline.py
```

Pipeline menjalankan:

1. Compile Nikel
2. QA/QC Nikel
3. Migrasi tanggal dan pembaruan view

Jika database bukan `.\SQLEXPRESS`, set environment sebelum menjalankan:

```powershell
$env:DB_SERVER = ".\SQLEXPRESS"
$env:DB_DATABASE = "geomin"
$env:RAW_FOLDER = "C:\path\dashboard_geomin\raw"
python script\main_pipeline.py
```

### Data per komoditas

- Simpan sumber di subfolder `raw/nikel`, `raw/bauksit`, atau `raw/emas`.
- Nikel:
  ```powershell
  $env:RAW_FOLDER = "C:\magang\dashboard\raw\nikel"
  python script\main_pipeline.py
  ```
- Bauksit (router multi-komoditas, hanya file `Compiled`):
  ```powershell
  $env:RAW_FOLDER = "C:\magang\dashboard\raw\bauksit"
  python "script\Master Multi-Commodity Router Python.py" Compiled
  ```
- Emas: file `GAB_IR_*` sudah terdeteksi, tetapi tabel Fact/Dim Emas belum ada di database, jadi belum diproses.
- Setelah Bauksit, jalankan `python script\migrate_dates.py` dengan `RAW_FOLDER` yang sama agar tanggal bor dan view ikut terisi.

## Cara Membaca Dashboard

- **Gauge** — progress meter dan jumlah titik bor terhadap target RKAB.
- **Breakdown Komoditas** — proporsi realisasi Nikel vs Bauksit.
- **Bar Proyek** — realisasi per proyek (`PML`, `KNT`, `MLT`, `BEI`). Klik bar untuk memfilter proyek.
- **Peta Spasial** — sebaran titik bor berdasarkan koordinat, bisa diwarnai per komoditas atau zona geologi.
- **Matriks QA/QC** — kelengkapan assay per BHID.
  - Nikel dianggap lengkap jika `Ni`, `SiO2`, `MgO`, `Co` terisi.
  - Bauksit dianggap lengkap jika `Fe`, `SiO2`, `Al2O3`, `R_SiO2` terisi.
  - Parameter yang tidak relevan ditampilkan sebagai `–`.
  - Status: `Lengkap`, `Sebagian`, `Belum Ada Assay`.

## Power BI (Opsional, Default Disembunyikan)

Tab **Power BI Embed** hanya muncul jika dua syarat terpenuhi:

```dotenv
POWERBI_ENABLED=true
POWERBI_EMBED_URL=https://app.powerbi.com/view?r=...
```

Jika salah satu kosong, tab Power BI **tidak tampil** di dashboard. Endpoint `/api/embed-token` juga mengembalikan 404.

Catatan:

- Report Power BI **bukan** sumber data gauge, peta, atau matriks QC native.
- Filter dashboard tidak mengontrol report Power BI.
- Isi kedua nilai di `backend/.env`, lalu restart backend.
- Jika tidak dipakai, cukup biarkan `POWERBI_ENABLED=false`.

## Keamanan & Hak Akses

- Login memakai JWT 24 jam dan rate limit percobaan login.
- Password memakai bcrypt.
- Tabel `dbo.Users` punya kolom `AllowedProjects`, `IsActive`, dan `LastLoginAt`.
- `AllowedProjects` berisi daftar kode proyek dipisah koma, misal `PML,KNT`. Kosong berarti semua proyek.
- Backend memfilter endpoint dashboard (`projects`, `date-range`, `resume-dashboard`, `qc-matrix`, `map-data`, `geology-zones`) sesuai proyek yang diizinkan.
- Request ke proyek yang tidak diizinkan ditolak `403`.
- Endpoint upload, manual entry, dan ETL tetap membutuhkan login.

## Monitoring & Audit Log

Buka menu **Monitoring** (Admin):

- Status backend dan koneksi database.
- Uptime backend.
- Status Power BI aktif/disembunyikan.
- Kesehatan data: koordinat hilang, QC kosong, tanggal kosong, dan isu lain.
- Audit log 100 aktivitas terakhir.
- Tombol **Backup DB** untuk backup manual.

Audit disimpan di `dbo.Audit_Log` dan mencatat:

- Login sukses/gagal, akun nonaktif.
- Upload file dan hasil ETL.
- Manual entry titik bor.
- Perubahan password.
- Pembuatan/perubahan user.
- Backup database sukses/gagal.

Endpoint health publik:

```text
GET http://localhost:5000/api/health
```

## Auto-Start, Backup Otomatis, dan Scheduler ETL

Semua memakai **Windows Task Scheduler**.

Daftarkan (PowerShell sebagai Administrator):

```powershell
.\register-tasks.ps1
```

Task yang dibuat:

| Task | Jadwal | Fungsi |
|---|---|---|
| `Geomin Backend` | Saat Windows start (+30 detik) | Menjalankan backend |
| `Geomin Frontend` | Saat Windows start (+45 detik) | Menjalankan frontend production |
| `Geomin Backup` | Setiap hari 01:00 | Backup database ke `backup/` |
| `Geomin ETL` | Setiap hari 02:00 | Menjalankan pipeline ETL |

Ubah jam:

```powershell
.\register-tasks.ps1 -BackupTime "02:30" -EtlTime "03:00"
```

Hapus semua task:

```powershell
.\unregister-tasks.ps1
```

Backup manual:

```powershell
.\backup-db.ps1
```

Backup disimpan sebagai `backup/geomin_YYYYMMDD_HHMMSS.bak`. Default menyimpan 14 backup terakhir.

Log operasional ada di folder `logs/`:

- `backend.log`
- `frontend.log`
- `etl.log`
- `backup.log`

Catatan:

- Scheduled task berjalan sebagai `SYSTEM`.
- Jika backup gagal karena izin folder, beri service SQL Server akses tulis ke folder `backup/`, atau script otomatis mencoba folder backup default SQL Server lalu menyalinnya.
- Jangan jalankan `start.ps1` bersamaan dengan task auto-start pada port yang sama.

## Troubleshooting

### Backend gagal connect ke SQL Server

- Pastikan service `SQL Server (SQLEXPRESS)` berjalan.
- Cek nama instance: `.\SQLEXPRESS` atau `localhost\SQLEXPRESS`.
- Pastikan ODBC Driver 17/18 terpasang.
- Coba tes koneksi:

```powershell
sqlcmd -S ".\SQLEXPRESS" -E -d geomin -Q "SELECT 1;"
```

### Frontend tidak bisa memanggil API

- Pastikan backend jalan di port `5000`.
- Cek `frontend/.env.local`: `NEXT_PUBLIC_API_URL=http://localhost:5000`.
- Setelah mengubah `.env.local`, jalankan ulang `npm run build` lalu `npm start`.

### Login stuck atau halaman blank setelah `npm run build`

- Jangan menjalankan `npm run build` saat `npm start` masih hidup. Chunk lama ikut terhapus, browser memuat JS 404, dan tombol login tidak merespons.
- Hentikan frontend dulu (`Ctrl+C` atau `.\stop.ps1`), lalu build dan start ulang:
```powershell
cd frontend
npm run build
npm start
```
- Setelah rebuild, lakukan hard refresh browser (`Ctrl+F5`).

### Data tidak berubah setelah ETL

- Cek log ETL di halaman Input Data.
- Klik Refresh dashboard.
- Backend menyimpan cache 30 detik; cache dibersihkan setelah ETL sukses.
- Lakukan hard refresh browser (`Ctrl+F5`) bila perlu.

### Peta kosong

- Pastikan `Latitude`/`Longitude` valid.
- Cek filter proyek, periode, kadar, dan zona.
- Pastikan file `iup/IUP_Antam.json` ada.

### Backup database gagal

- Pastikan service SQL Server berjalan.
- Jika pesan izin tulis, beri service SQL Server akses ke folder `backup/`.
- Coba manual:

```powershell
.\backup-db.ps1
Get-Content .\logs\backup.log -Tail 50
```

### Scheduled task tidak berjalan

- Pastikan `register-tasks.ps1` dijalankan sebagai Administrator.
- Cek status:

```powershell
Get-ScheduledTask -TaskName "Geomin *" | Format-Table TaskName, State
```

- Cek log di folder `logs/`.
- Jalankan script manual untuk memastikan tidak ada error:

```powershell
.\run-backend.ps1
.\run-etl.ps1
```

### `python` tidak dikenali

- Install Python dan centang **Add Python to PATH**.
- Atau pakai `py`:

```powershell
py script\main_pipeline.py
```

## Catatan Keamanan

- Jangan commit `backend/.env`, `frontend/.env.local`, atau file backup database.
- File backup `geomin_20261204.bak` dibagikan terpisah, bukan lewat GitHub.
- Folder `raw/` berisi data lapangan; bagikan hanya ke pihak yang berwenang.
- Ganti `JWT_SECRET` dan password default sebelum produksi.
- Batasi proyek user lewat menu **Users** jika data tidak boleh dilihat semua orang.
- Audit log berguna untuk menelusuri siapa melakukan upload, ETL, atau perubahan user.
- Power BI tetap disembunyikan sampai benar-benar dikonfigurasi.
