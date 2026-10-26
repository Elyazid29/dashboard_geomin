# GeoCore Enterprise Dashboard

Dashboard GIS multi-komoditas untuk data drillhole Nikel dan Bauksit. Repository ini berisi frontend Next.js, backend Express/SQL Server, script ETL Python, data contoh, dan referensi UI.

## Struktur

- `app/`, `components/` — frontend Next.js
- `backend/` — API Express dan koneksi SQL Server
- `script/` — pipeline ETL Python
- `data/` — data contoh dan `referensi.html`

## Menjalankan aplikasi

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

Buka `http://localhost:3000`.

### Backend

Salin `backend/.env.example` menjadi `backend/.env`, isi konfigurasi SQL Server, lalu:

```powershell
cd backend
npm install
node index.js
```

API peta tersedia di `http://localhost:5000/api/map-data`.

File rahasia `.env`, dependency `node_modules`, cache `.next`, dan cache Python sengaja tidak diunggah ke GitHub.