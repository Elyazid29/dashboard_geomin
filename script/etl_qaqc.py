import os
import glob
import pandas as pd
import pyodbc

QAQC_FOLDER = os.environ.get('RAW_FOLDER') or os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "raw"))
DB_SERVER = os.environ.get('DB_SERVER', r'localhost\SQLEXPRESS')
DB_DATABASE = os.environ.get('DB_DATABASE', 'geomin')

REQUIRED_COLUMNS = [
    'SEND_DATE', 'PROJECT', 'DESPATCH_ID', 'LAB_ID', 'RECEIPT_DATE', 'LAB_DATE', 'REPORTDATE',
    'SITE_ID', 'SAMPLE_ID', 'SAMPLE_TAG', 'SAMPLE_TAG_QC', 'QC_TYPE', 'STANDARD_ID',
    'Ni_pct', 'Co_pct', 'Fe2O3_pct', 'Fe_pct', 'SiO2_pct', 'CaO_pct', 'MgO_pct', 'MnO_pct',
    'Cr2O3_pct', 'Al2O3_pct', 'P2O5_pct', 'TiO2_pct', 'SO3_pct', 'LOI_pct'
]

def clean_val(val):
    """Pembersihan nilai agar aman dari karakter liar dan format NULL SQL"""
    if pd.isna(val) or val == "" or str(val).strip().lower() in ["nan", "none", "null", "nat"]:
        return None
    cleaned = str(val).strip()
    return cleaned if cleaned != "" else None

def get_latest_file(folder_path):
    """Mencari file QAQC terbaru (.csv, .xlsx, .xls) berdasarkan waktu modifikasi"""
    extensions = ("*.csv", "*.xlsx", "*.xls")
    all_files = []
    for ext in extensions:
        all_files.extend(glob.glob(os.path.join(folder_path, ext)))
    
    qaqc_files = [
        f for f in all_files 
        if not os.path.basename(f).startswith("~$") and "qaqc" in os.path.basename(f).lower()
    ]
    if qaqc_files:
        return max(qaqc_files, key=os.path.getmtime)

    valid_files = [f for f in all_files if not os.path.basename(f).startswith("~$")]
    if not valid_files:
        raise FileNotFoundError(f"Tidak ada file QAQC yang valid di folder: {folder_path}")
    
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
    print("--- [2/2] MENJALANKAN ETL QAQC NIKEL ---")
    
    FILE_PATH = get_latest_file(QAQC_FOLDER)
    print(f"File QAQC terbaru ditemukan: {os.path.basename(FILE_PATH)}")

    df = read_data_file(FILE_PATH)

    # A. PENYERAGAMAN DAN PEMBERSIHAN NAMA KOLOM
    df.columns = df.columns.astype(str).str.strip().str.replace('\ufeff', '')
    col_case_map = {c.upper(): c for c in df.columns}
    for req in REQUIRED_COLUMNS:
        if req.upper() in col_case_map and col_case_map[req.upper()] != req:
            df.rename(columns={col_case_map[req.upper()]: req}, inplace=True)

    # B. VALIDASI KEBERADAAN KOLOM WAJIB
    missing_cols = [col for col in REQUIRED_COLUMNS if col not in df.columns]
    if missing_cols:
        raise ValueError(f"Struktur kolom tidak valid! Kolom hilang: {missing_cols}")
    print("1. Validasi struktur kolom: SUKSES.")

    # C. PEMBERSIHAN DUPLIKAT DATA (Berdasarkan SAMPLE_ID & QC_TYPE)
    initial_count = len(df)
    df = df.drop_duplicates(subset=['SAMPLE_ID', 'QC_TYPE'], keep='last')
    dedup_count = len(df)
    if initial_count != dedup_count:
        print(f"   [Peringatan] Ditemukan dan dihapus {initial_count - dedup_count} baris duplikat QAQC.")

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.fast_executemany = True

    try:
        cursor.execute("TRUNCATE TABLE dbo.Tmp_QAQC_Nikel;")
        conn.commit()
        print("2. Staging Tmp_QAQC_Nikel berhasil di-TRUNCATE.")

        columns = list(df.columns)
        quoted_columns = [f"[{col}]" for col in columns]
        col_string = ", ".join(quoted_columns)
        placeholders = ", ".join(["?"] * len(columns))

        insert_query = f"INSERT INTO dbo.Tmp_QAQC_Nikel ({col_string}) VALUES ({placeholders})"

        # Parameter binding dinamis
        for _, row in df.iterrows():
            values = [clean_val(row[col]) for col in columns]
            cursor.execute(insert_query, values)
            
        conn.commit()
        print("3. Data mentah QAQC berhasil di-insert ke Tabel Temporary.")

        cursor.execute("EXEC dbo.sp_Refresh_QAQC_Nikel;")
        conn.commit()
        print("4. Stored Procedure sp_Refresh_QAQC_Nikel SUKSES dijalankan!")

    finally:
        cursor.close()
        conn.close()

if __name__ == "__main__":
    run_pipeline()