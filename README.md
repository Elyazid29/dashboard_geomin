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
├── start.ps1            # Jalankan backend + frontend
├── stop.ps1             # Hentikan backend + frontend
├── PRASYARAT.md         # Link install Node/Python/SQL Server/ODBC
├── backend/.env.example
└── frontend/.env.example
```

Folder berikut **tidak** ada di Git dan harus disiapkan sendiri:

- `raw/` — file Excel/CSV sumber ETL
- `backup/` — backup database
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

`setup.ps1` melakukan:

- Restore database `geomin`.
- Membuat `backend/.env` dan `frontend/.env.local`.
- Membuat `JWT_SECRET` acak.
- `npm install` backend dan frontend.
- Build frontend.
- Membuat Python virtualenv dan install requirement ETL.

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
POWERBI_EMBED_URL=
```

- `RAW_FOLDER` boleh dikosongkan. Default-nya folder `raw/` di dalam repo.
- `JWT_SECRET` wajib diganti dengan string acak panjang.
- `POWERBI_EMBED_URL` boleh dikosongkan jika tidak memakai tab Power BI.

### Frontend

```powershell
Copy-Item frontend\.env.example frontend\.env.local
notepad frontend\.env.local
```

Contoh isi `frontend/.env.local`:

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

## Power BI (Opsional)

Tab **Power BI Embed** hanya menampilkan report lewat iframe.

- Report Power BI **bukan** sumber data gauge, peta, atau matriks QC native.
- Filter dashboard tidak mengontrol report Power BI.
- Isi `POWERBI_EMBED_URL` di `backend/.env` atau `NEXT_PUBLIC_POWERBI_EMBED_URL` di `frontend/.env.local`.
- Jika dikosongkan, tab Power BI menampilkan pesan bahwa belum dikonfigurasi.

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

### Data tidak berubah setelah ETL

- Cek log ETL di halaman Input Data.
- Klik Refresh dashboard.
- Backend menyimpan cache 30 detik; cache dibersihkan setelah ETL sukses.
- Lakukan hard refresh browser (`Ctrl+F5`) bila perlu.

### Peta kosong

- Pastikan `Latitude`/`Longitude` valid.
- Cek filter proyek, periode, kadar, dan zona.
- Pastikan file `iup/IUP_Antam.json` ada.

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
