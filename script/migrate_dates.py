"""
Migrasi tanggal pemboran untuk filter periode dashboard Geomin.

Idempoten. Menambahkan kolom TanggalMulai/TanggalSelesai pada tabel header,
mengisi dari data yang sudah ada, lalu memperbarui view agar tanggal ikut tersedia.

Dijalankan otomatis dari main_pipeline.py, atau manual:
    python script/migrate_dates.py
"""
import os
import sys
import glob
import datetime
import pandas as pd
import pyodbc

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
RAW_DIR = os.environ.get('RAW_FOLDER', os.path.abspath(os.path.join(SCRIPT_DIR, "..", "raw")))
DB_SERVER = os.environ.get('DB_SERVER', r'localhost\SQLEXPRESS')
DB_DATABASE = os.environ.get('DB_DATABASE', 'geomin')


def get_connection():
    drivers = [
        '{ODBC Driver 18 for SQL Server}',
        '{ODBC Driver 17 for SQL Server}',
        '{SQL Server}',
    ]
    for driver in drivers:
        for encrypt in ('yes', 'no'):
            try:
                cs = (
                    f'DRIVER={driver};SERVER={DB_SERVER};'
                    f'DATABASE={DB_DATABASE};Trusted_Connection=yes;Encrypt={encrypt};'
                    f'TrustServerCertificate=yes;'
                )
                return pyodbc.connect(cs, autocommit=False)
            except Exception:
                continue
    raise RuntimeError('Tidak dapat terhubung ke SQL Server geomin.')


def ensure_columns(cursor):
    for table in ('Dim_Header_Nikel', 'Dim_Header_Bauksit'):
        for col in ('TanggalMulai', 'TanggalSelesai'):
            cursor.execute(
                "IF COL_LENGTH(?, ?) IS NULL ALTER TABLE " + table + " ADD " + col + " date NULL;",
                (f'dbo.{table}', col),
            )


def backfill_nikel(cursor):
    cursor.execute("""
        UPDATE h
        SET TanggalMulai = x.Mulai,
            TanggalSelesai = x.Selesai
        FROM dbo.Dim_Header_Nikel h
        CROSS APPLY (
            SELECT
                MIN(TRY_CONVERT(date, f.DateStart)) AS Mulai,
                MAX(TRY_CONVERT(date, f.DateFinish)) AS Selesai
            FROM dbo.Fact_Assay_Nikel f
            WHERE f.BHID = h.BHID
        ) x
        WHERE x.Mulai IS NOT NULL
          AND (h.TanggalMulai IS NULL OR h.TanggalSelesai IS NULL);
    """)
    return cursor.rowcount if cursor.rowcount and cursor.rowcount > 0 else 0


def find_bauxite_source():
    """Cari file kompilasi Bauksit terbaru (CSV/XLSX), abaikan file QAQC."""
    patterns = ('*ompiled*.xlsx', '*ompiled*.xls', '*ompiled*.csv',
                'Data Compiled Bx*.csv', 'Data Compiled Bx*.xlsx')
    candidates = []
    for pattern in patterns:
        candidates.extend(glob.glob(os.path.join(RAW_DIR, pattern)))
    candidates = [
        f for f in candidates
        if not os.path.basename(f).startswith('~$')
        and 'qaqc' not in os.path.basename(f).lower()
    ]
    if not candidates:
        return None
    return max(candidates, key=os.path.getmtime)


def read_bauxite_source(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == '.csv':
        try:
            return pd.read_csv(path, low_memory=False)
        except UnicodeDecodeError:
            return pd.read_csv(path, encoding='latin1', low_memory=False)
    return pd.read_excel(path)


def backfill_bauksit(cursor):
    source = find_bauxite_source()
    if not source:
        print(f'   [Lewati] File kompilasi Bauksit tidak ditemukan di: {RAW_DIR}')
        return 0
    print(f'   Sumber tanggal Bauksit: {os.path.basename(source)}')

    df = read_bauxite_source(source)
    df.columns = [str(c).strip().replace('\ufeff', '') for c in df.columns]
    col_map = {str(c).upper(): c for c in df.columns}

    bhid_col = col_map.get('HOLEID_FIN') or col_map.get('HOLEID') or col_map.get('BHID')
    alt_bhid_col = col_map.get('HOLEID') or col_map.get('BHID')
    date_col = col_map.get('DATE_START') or col_map.get('TANGGALMULAI') or col_map.get('START_DATE')
    end_col = col_map.get('DATE_END') or col_map.get('TANGGALSELESAI') or col_map.get('END_DATE')

    if not bhid_col or not date_col:
        print('   [Lewati] Kolom BHID / DATE_START tidak ada di file Bauksit.')
        return 0

    bhid = df[bhid_col].astype(str).str.strip()
    if alt_bhid_col and alt_bhid_col != bhid_col:
        alt = df[alt_bhid_col].astype(str).str.strip()
        bhid = bhid.where(~bhid.isin(['', 'nan', 'None']), alt)

    df['_bhid'] = bhid
    df['_mulai'] = pd.to_datetime(df[date_col], dayfirst=True, errors='coerce')
    df['_selesai'] = pd.to_datetime(df[end_col], dayfirst=True, errors='coerce') if end_col else df['_mulai']

    df = df.dropna(subset=['_mulai'])
    df = df[~df['_bhid'].isin(['', 'nan', 'None'])]
    if df.empty:
        return 0

    grouped = df.groupby('_bhid').agg(
        mulai=('_mulai', 'min'), selesai=('_selesai', 'max')
    ).reset_index()

    rows = [
        (r['mulai'].date(), (r['selesai'].date() if pd.notna(r['selesai']) else None), r['_bhid'])
        for _, r in grouped.iterrows()
    ]
    cursor.executemany("""
        UPDATE dbo.Dim_Header_Bauksit
        SET TanggalMulai = ?, TanggalSelesai = ?
        WHERE BHID = ? AND TanggalMulai IS NULL;
    """, rows)
    return len(rows)


VIEW_MAP = """
CREATE OR ALTER VIEW dbo.vw_Unified_Map_Geomin AS
WITH BauksitAssay AS (
    SELECT BHID, AVG(Al2O3) AS Avg_Al2O3
    FROM dbo.Fact_Assay_Bauksit
    WHERE Al2O3 IS NOT NULL
    GROUP BY BHID
),
NikelAssay AS (
    SELECT BHID, AVG(Ni) AS Avg_Ni
    FROM dbo.Fact_Assay_Nikel
    WHERE Ni IS NOT NULL
    GROUP BY BHID
),
UnifiedHoles AS (
    SELECT
        'Nikel' AS Komoditas,
        h.PROJECT,
        h.BHID,
        h.Latitude,
        h.Longitude,
        ROUND(h.Total_Depth, 2) AS Total_Depth,
        ROUND(na.Avg_Ni, 2) AS Kadar_Utama,
        CASE
            WHEN na.Avg_Ni IS NULL THEN 'Belum Ada Assay'
            WHEN na.Avg_Ni >= 1.40 THEN 'Saprolite (High Grade)'
            WHEN na.Avg_Ni >= 1.00 THEN 'Limonite (Low Grade)'
            ELSE 'Waste / Overburden'
        END AS Ore_Zone,
        ISNULL(h.Tahun, 2026) AS Tahun,
        CAST(ISNULL(h.Flag_RKAB, 1) AS INT) AS Flag_RKAB,
        h.TanggalMulai,
        h.TanggalSelesai
    FROM dbo.Dim_Header_Nikel h
    LEFT JOIN NikelAssay na ON h.BHID = na.BHID
    WHERE h.Latitude IS NOT NULL
      AND h.Longitude IS NOT NULL
      AND h.Flag_RKAB = 1
      AND (h.Tahun = 2026 OR h.Tahun IS NULL)

    UNION ALL

    SELECT
        'Bauksit' AS Komoditas,
        b.PROJECT,
        b.BHID,
        b.Latitude,
        b.Longitude,
        ROUND(b.Total_Depth, 2) AS Total_Depth,
        ROUND(ba.Avg_Al2O3, 2) AS Kadar_Utama,
        CASE
            WHEN ba.Avg_Al2O3 IS NULL THEN 'Belum Ada Assay'
            WHEN ba.Avg_Al2O3 >= 42.0 THEN 'Concretion Bauxite'
            WHEN ba.Avg_Al2O3 >= 36.0 THEN 'Overburden (Soil)'
            ELSE 'Bedrock / Clay'
        END AS Ore_Zone,
        ISNULL(b.Tahun, 2026) AS Tahun,
        CAST(ISNULL(b.Flag_RKAB, 1) AS INT) AS Flag_RKAB,
        b.TanggalMulai,
        b.TanggalSelesai
    FROM dbo.Dim_Header_Bauksit b
    LEFT JOIN BauksitAssay ba ON b.BHID = ba.BHID
    WHERE b.Latitude IS NOT NULL
      AND b.Longitude IS NOT NULL
      AND (b.Flag_RKAB = 1 OR b.Flag_RKAB IS NULL)
      AND (b.Tahun = 2026 OR b.Tahun IS NULL)
)
SELECT
    Komoditas, PROJECT, BHID, Latitude, Longitude, Total_Depth,
    Kadar_Utama, Ore_Zone, Tahun, Flag_RKAB, TanggalMulai, TanggalSelesai
FROM UnifiedHoles;
"""

VIEW_QC = """
CREATE OR ALTER VIEW dbo.vw_QC_Kelengkapan_Data AS
WITH NikelQC AS (
    SELECT
        h.BHID, h.PROJECT, 'Nikel' AS Komoditas,
        ISNULL(h.Total_Depth, 0) AS Total_Depth,
        COUNT(a.SAMPLE_ID) AS Total_Sample,
        COUNT(a.Ni) AS Ni_Count,
        COUNT(a.Fe) AS Fe_Count,
        COUNT(a.SiO2) AS SiO2_Count,
        COUNT(a.MgO) AS MgO_Count,
        COUNT(a.Co) AS Co_Count,
        0 AS Al2O3_Count,
        0 AS R_SiO2_Count,
        ISNULL(h.Tahun, 2026) AS Tahun,
        CAST(ISNULL(h.Flag_RKAB, 1) AS INT) AS Flag_RKAB,
        h.TanggalMulai
    FROM dbo.Dim_Header_Nikel h
    LEFT JOIN dbo.Fact_Assay_Nikel a ON h.BHID = a.BHID
    WHERE h.Flag_RKAB = 1 AND (h.Tahun = 2026 OR h.Tahun IS NULL)
    GROUP BY h.BHID, h.PROJECT, h.Total_Depth, h.Tahun, h.Flag_RKAB, h.TanggalMulai
),
BauksitQC AS (
    SELECT
        b.BHID, b.PROJECT, 'Bauksit' AS Komoditas,
        ISNULL(b.Total_Depth, 0) AS Total_Depth,
        COUNT(ba.SAMPLE_ID) AS Total_Sample,
        0 AS Ni_Count,
        COUNT(ba.Fe2O3) AS Fe_Count,
        COUNT(ba.SiO2) AS SiO2_Count,
        0 AS MgO_Count,
        0 AS Co_Count,
        COUNT(ba.Al2O3) AS Al2O3_Count,
        COUNT(ba.R_SiO2) AS R_SiO2_Count,
        ISNULL(b.Tahun, 2026) AS Tahun,
        CAST(ISNULL(b.Flag_RKAB, 1) AS INT) AS Flag_RKAB,
        b.TanggalMulai
    FROM dbo.Dim_Header_Bauksit b
    LEFT JOIN dbo.Fact_Assay_Bauksit ba ON b.BHID = ba.BHID
    WHERE (b.Flag_RKAB = 1 OR b.Flag_RKAB IS NULL) AND (b.Tahun = 2026 OR b.Tahun IS NULL)
    GROUP BY b.BHID, b.PROJECT, b.Total_Depth, b.Tahun, b.Flag_RKAB, b.TanggalMulai
)
SELECT
    BHID, PROJECT, Komoditas, Total_Depth, Total_Sample,
    Ni_Count, Fe_Count, SiO2_Count, MgO_Count, Co_Count,
    Al2O3_Count, R_SiO2_Count,
    CASE
        WHEN Komoditas = 'Nikel' AND Total_Sample > 0 AND Ni_Count > 0 AND (Fe_Count > 0 OR SiO2_Count > 0) THEN 'Lengkap'
        WHEN Komoditas = 'Nikel' AND (Ni_Count > 0 OR Total_Sample > 0) THEN 'Sebagian'
        WHEN Komoditas = 'Bauksit' AND Total_Sample > 0 AND Al2O3_Count > 0 THEN 'Lengkap'
        WHEN Komoditas = 'Bauksit' AND Total_Sample > 0 THEN 'Sebagian'
        ELSE 'Belum Ada Assay'
    END AS Status_QC,
    Tahun, Flag_RKAB, TanggalMulai
FROM (
    SELECT * FROM NikelQC
    UNION ALL
    SELECT * FROM BauksitQC
) UnifiedQC;
"""


def main():
    print(f'=== MIGRASI TANGGAL [{datetime.datetime.now()}] ===')
    conn = get_connection()
    cursor = conn.cursor()
    try:
        ensure_columns(cursor)
        conn.commit()
        print('1. Kolom TanggalMulai/TanggalSelesai siap.')

        n_ni = backfill_nikel(cursor)
        conn.commit()
        print(f'2. Backfill Nikel dari Fact_Assay_Nikel: {n_ni} header diperbarui.')

        n_bx = backfill_bauksit(cursor)
        conn.commit()
        print(f'3. Backfill Bauksit dari CSV: {n_bx} header diperbarui.')

        # SKIP recreate view: view di DB sudah mencakup Emas.
        # Jangan timpa VIEW_MAP/VIEW_QC hardcoded (Nikel+Bauksit saja) agar Emas tidak hilang.
        # cursor.execute(VIEW_MAP)
        # cursor.execute(VIEW_QC)
        conn.commit()
        print('4. View dipertahankan (tidak ditimpa) agar Emas tetap tampil.')

        cursor.execute("""
            SELECT
                MIN(TanggalMulai) AS minDate,
                MAX(TanggalMulai) AS maxDate,
                COUNT(TanggalMulai) AS total
            FROM (
                SELECT TanggalMulai FROM dbo.Dim_Header_Nikel
                UNION ALL
                SELECT TanggalMulai FROM dbo.Dim_Header_Bauksit
            ) t
        """)
        row = cursor.fetchone()
        print(f'5. Rentang tanggal: {row[0]} s.d. {row[1]} ({row[2]} titik bertanggal).')
    finally:
        cursor.close()
        conn.close()


if __name__ == '__main__':
    try:
        sys.stdout.reconfigure(line_buffering=True)
    except Exception:
        pass
    main()
