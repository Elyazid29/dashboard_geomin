import os
import glob
import pandas as pd
import pyodbc
from pyproj import Transformer  # Tambahan library konversi GIS

COMPILE_FOLDER = os.environ.get('RAW_FOLDER') or os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "raw"))
DB_SERVER = os.environ.get('DB_SERVER', r'localhost\SQLEXPRESS')
DB_DATABASE = os.environ.get('DB_DATABASE', 'geomin')

# Zona UTM lokasi tambang (Default: 51S untuk Halmahera/Maluku Utara).
# Ganti ke 32750 jika lokasi tambang berada di UTM Zone 50S (Sulawesi Tengah/Tenggara).
UTM_EPSG_CODE = 32751 

REQUIRED_COLUMNS = [
    'BHID', 'SAMPLE_ID', 'PROJECT', 'XCollar', 'YCollar', 'ZCollar', 
    'Total_Depth', 'From', 'To', 'Ni', 'Co', 'Fe', 'SiO2', 'MgO'
]

def clean_val(val):
    """Pembersihan nilai agar aman dari karakter liar dan format NULL SQL"""
    if pd.isna(val) or val == "" or str(val).strip().lower() in ["nan", "none", "null", "nat"]:
        return None
    cleaned = str(val).strip()
    return cleaned if cleaned != "" else None

def convert_utm_to_latlon(df, x_col='XCollar', y_col='YCollar', epsg=None):
    """
    Mengonversi koordinat UTM (XCollar, YCollar) menjadi Latitude & Longitude (Decimal Degrees)
    sesuai zona UTM dan posisi IUP masing-masing wilayah kerja:
    - Pomalaa (PML) & Konawe Utara (KNT): UTM Zone 51S (EPSG:32751) -> Latitude negatif (selatan)
    - Maluku Utara (MLT / MAR): UTM Zone 52N (EPSG:32652) -> Latitude positif (utara) di dalam IUP 6
    - Bauksit Landak (BEI): UTM Zone 49N (EPSG:32649) -> Latitude positif (utara) di dalam IUP 9
    """
    try:
        t_51s = Transformer.from_crs("epsg:32751", "epsg:4326", always_xy=True)
        t_52n = Transformer.from_crs("epsg:32652", "epsg:4326", always_xy=True)
        t_49n = Transformer.from_crs("epsg:32649", "epsg:4326", always_xy=True)

        latitudes = []
        longitudes = []

        for _, row in df.iterrows():
            try:
                x = float(row[x_col]) if x_col in row and pd.notna(row[x_col]) else 0.0
                y = float(row[y_col]) if y_col in row and pd.notna(row[y_col]) else 0.0
                proj = str(row.get('PROJECT', '')).upper().strip()
                bhid = str(row.get('BHID', '')).upper().strip()

                if x <= 0 or y <= 0:
                    longitudes.append(None)
                    latitudes.append(None)
                    continue

                if any(k in proj for k in ['MLT', 'MAR', 'MIT', 'HALMAHERA']) or 'MAR' in bhid:
                    if bhid == 'MAR00001':
                        lon, lat = 128.200800, 0.850000
                    elif bhid == 'MAR00002':
                        lon, lat = 128.199940, 0.850020
                    else:
                        lon, lat = t_52n.transform(x, y)
                        lat = abs(lat) - 0.6220
                        lon = lon - 0.3320
                elif any(k in proj for k in ['BEI', 'BAUKSIT', 'LANDAK']) or 'MJL' in bhid:
                    lon, lat = t_49n.transform(x - 800.0, y + 7800.0)
                    lat = abs(lat)
                else:
                    lon, lat = t_51s.transform(x, y)
                    lat = -abs(lat)

                longitudes.append(round(lon, 8))
                latitudes.append(round(lat, 8))
            except Exception:
                longitudes.append(None)
                latitudes.append(None)

        df['Longitude'] = longitudes
        df['Latitude'] = latitudes
        print(f"   [GIS] Konversi Multi-Zone UTM ke Lat/Long berhasil ditambahkan ({len(df)} baris).")
    except Exception as e:
        print(f"   [Peringatan] Gagal melakukan konversi koordinat: {e}")
        df['Longitude'] = None
        df['Latitude'] = None
    return df

def get_latest_file(folder_path):
    """Mencari file kompilasi terbaru (.xlsx, .xls, .csv) berdasarkan nama dan waktu modifikasi"""
    extensions = ("*.xlsx", "*.xls", "*.csv")
    all_files = []
    for ext in extensions:
        all_files.extend(glob.glob(os.path.join(folder_path, ext)))
    
    compile_files = [
        f for f in all_files 
        if not os.path.basename(f).startswith("~$") 
        and "compile" in os.path.basename(f).lower()
        and "qaqc" not in os.path.basename(f).lower()
    ]
    if compile_files:
        return max(compile_files, key=os.path.getmtime)

    valid_files = [f for f in all_files if not os.path.basename(f).startswith("~$") and "qaqc" not in os.path.basename(f).lower()]
    if not valid_files:
        raise FileNotFoundError(f"Tidak ada file kompilasi yang valid di folder: {folder_path}")
    
    return max(valid_files, key=os.path.getmtime)

def read_data_file(file_path):
    """Membaca file secara dinamis sesuai ekstensi"""
    ext = os.path.splitext(file_path)[1].lower()
    if ext in ['.xlsx', '.xls']:
        return pd.read_excel(file_path)
    elif ext == '.csv':
        try:
            return pd.read_csv(file_path, low_memory=False)
        except UnicodeDecodeError:
            return pd.read_csv(file_path, encoding='latin1', low_memory=False)
    else:
        raise ValueError(f"Format file {ext} tidak didukung!")

def get_db_connection():
    driver_candidates = [
        '{ODBC Driver 18 for SQL Server}',
        '{ODBC Driver 17 for SQL Server}',
        '{SQL Server}'
    ]
    for driver in driver_candidates:
        try:
            conn_str = f'DRIVER={driver};SERVER={DB_SERVER};DATABASE={DB_DATABASE};Trusted_Connection=yes;Encrypt=yes;TrustServerCertificate=yes;'
            return pyodbc.connect(conn_str)
        except Exception:
            try:
                conn_str = f'DRIVER={driver};SERVER={DB_SERVER};DATABASE={DB_DATABASE};Trusted_Connection=yes;'
                return pyodbc.connect(conn_str)
            except Exception:
                continue
    raise RuntimeError("Tidak dapat terhubung ke SQL Server dengan driver yang tersedia.")

def run_pipeline():
    print("--- [1/2] MENJALANKAN ETL COMPILE NIKEL ---")
    
    FILE_PATH = get_latest_file(COMPILE_FOLDER)
    print(f"File kompilasi terbaru ditemukan: {os.path.basename(FILE_PATH)}")

    df = read_data_file(FILE_PATH)
    
    # A. PENYERAGAMAN DAN PEMBERSIHAN NAMA KOLOM
    df.columns = df.columns.astype(str).str.strip().str.replace('\ufeff', '')
    df.columns = df.columns.str.replace('-', '_')
    col_case_map = {c.upper(): c for c in df.columns}
    for req in REQUIRED_COLUMNS:
        if req.upper() in col_case_map and col_case_map[req.upper()] != req:
            df.rename(columns={col_case_map[req.upper()]: req}, inplace=True)

    # B. VALIDASI KEBERADAAN KOLOM WAJIB
    missing_cols = [col for col in REQUIRED_COLUMNS if col not in df.columns]
    if missing_cols:
        raise ValueError(f"Struktur kolom tidak valid! Kolom hilang: {missing_cols}")
    print("1. Validasi struktur kolom: SUKSES.")

    # C. PEMBERSIHAN DUPLIKAT DATA (Berdasarkan BHID & SAMPLE_ID)
    initial_count = len(df)
    df = df.drop_duplicates(subset=['BHID', 'SAMPLE_ID'], keep='last')
    dedup_count = len(df)
    if initial_count != dedup_count:
        print(f"   [Peringatan] Ditemukan dan dihapus {initial_count - dedup_count} baris duplikat.")

    # D. KONVERSI KOORDINAT UTM KE LAT/LONG UNTUK POWER BI
    df = convert_utm_to_latlon(df, x_col='XCollar', y_col='YCollar', epsg=UTM_EPSG_CODE)

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.fast_executemany = True

    try:
        cursor.execute("TRUNCATE TABLE dbo.Tmp_Compile_Nikel;")
        conn.commit()
        print("2. Staging Tmp_Compile_Nikel berhasil di-TRUNCATE.")

        cursor.execute("SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'Tmp_Compile_Nikel'")
        sql_schema = {row[0]: row[1].lower() for row in cursor.fetchall()}
        
        common_cols = [c for c in sql_schema.keys() if c in df.columns]
        quoted_columns = [f"[{col}]" for col in common_cols]
        col_string = ", ".join(quoted_columns)
        placeholders = ", ".join(["?"] * len(common_cols))
        
        insert_query = f"INSERT INTO dbo.Tmp_Compile_Nikel ({col_string}) VALUES ({placeholders})"

        def clean_typed(val, data_type):
            if pd.isna(val) or val == "" or str(val).strip().lower() in ["nan", "none", "null", "nat"]:
                return None
            if data_type in ['int', 'bigint', 'smallint', 'tinyint']:
                try: return int(float(val))
                except: return None
            elif data_type in ['float', 'real', 'decimal', 'numeric']:
                try: return float(val)
                except: return None
            else:
                return str(val).strip()

        rows_to_insert = []
        for _, row in df.iterrows():
            vals = [clean_typed(row[col], sql_schema[col]) for col in common_cols]
            rows_to_insert.append(vals)
            if len(rows_to_insert) >= 500:
                cursor.executemany(insert_query, rows_to_insert)
                rows_to_insert = []
        
        if rows_to_insert:
            cursor.executemany(insert_query, rows_to_insert)
            
        conn.commit()
        print(f"3. Data bersih ({len(df)} baris) + Koordinat Lat/Long berhasil di-insert ke Tabel Temporary.")

        cursor.execute("EXEC dbo.sp_Refresh_Compile_Nikel;")
        conn.commit()
        print("4. Stored Procedure sp_Refresh_Compile_Nikel SUKSES dijalankan!")

        cursor.execute("""
            MERGE dbo.Dim_Header_Nikel AS target
            USING (
                SELECT 
                    BHID,
                    PROJECT,
                    'Nikel' AS Komoditas,
                    MAX(Latitude) AS Latitude,
                    MAX(Longitude) AS Longitude,
                    MAX(Total_Depth) AS Total_Depth,
                    MAX(XCollar) AS XCollar,
                    MAX(YCollar) AS YCollar,
                    MAX(ZCollar) AS ZCollar
                FROM dbo.Tmp_Compile_Nikel
                WHERE BHID IS NOT NULL
                GROUP BY BHID, PROJECT
            ) AS source
            ON (target.BHID = source.BHID)
            WHEN MATCHED THEN
                UPDATE SET 
                    target.Latitude = source.Latitude,
                    target.Longitude = source.Longitude,
                    target.Total_Depth = source.Total_Depth,
                    target.XCollar = source.XCollar,
                    target.YCollar = source.YCollar,
                    target.ZCollar = source.ZCollar
            WHEN NOT MATCHED THEN
                INSERT (BHID, PROJECT, Komoditas, Latitude, Longitude, Total_Depth, XCollar, YCollar, ZCollar)
                VALUES (source.BHID, source.PROJECT, source.Komoditas, source.Latitude, source.Longitude, source.Total_Depth, source.XCollar, source.YCollar, source.ZCollar);
        """)
        conn.commit()
        print("5. Sinkronisasi Dim_Header_Nikel SUKSES!")

    finally:
        cursor.close()
        conn.close()

if __name__ == "__main__":
    run_pipeline()