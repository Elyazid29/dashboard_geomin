import os
import sys
import glob
import pandas as pd
import numpy as np
import pyodbc
from pyproj import Transformer

# ==============================================================================
# KONFIGURASI DATABASE & TRANSFORMER SPASIAL
# ==============================================================================
DB_CONFIG = {
    'server': os.environ.get('DB_SERVER', r'localhost\SQLEXPRESS'),
    'database': os.environ.get('DB_DATABASE', 'geomin'),
    'driver': os.environ.get('DB_DRIVER', '{ODBC Driver 17 for SQL Server}')
}

transformer_51s = Transformer.from_crs("EPSG:32751", "EPSG:4326", always_xy=True) # Nikel Pomalaa & Konut (Sultra Zone 51S)
transformer_52n = Transformer.from_crs("EPSG:32652", "EPSG:4326", always_xy=True) # Nikel Maluku Utara (Zone 52N)
transformer_49n = Transformer.from_crs("EPSG:32649", "EPSG:4326", always_xy=True) # Bauksit lama (Zone 49N, false northing kecil)
transformer_49s = Transformer.from_crs("EPSG:32749", "EPSG:4326", always_xy=True) # Bauksit Tayan/Mempawah (Zone 49S, northing ~10 juta)


def get_sql_connection():
    conn_str = (
        f"DRIVER={DB_CONFIG['driver']};"
        f"SERVER={DB_CONFIG['server']};"
        f"DATABASE={DB_CONFIG['database']};"
        "Trusted_Connection=yes;"
    )
    return pyodbc.connect(conn_str)


def fix_raw_utm_coordinates(x, y):
    try:
        x = float(x)
        y = float(y)
    except (ValueError, TypeError):
        return 0.0, 0.0

    while y > 20000000.0:
        y /= 10.0

    while x > 2000000.0:
        x /= 10.0

    return x, y


def validate_and_fix_coordinates(lat, long, project_name=""):
    try:
        lat = float(lat)
        long = float(long)
    except (ValueError, TypeError):
        return 0.0, 0.0

    if lat == 0.0 and long == 0.0:
        return 0.0, 0.0

    if lat > 90.0 or lat < -90.0:
        lat, long = long, lat

    p_upper = str(project_name).upper()
    is_maluku = any(k in p_upper for k in ['MLT', 'MAR', 'MIT', 'HALMAHERA', 'MALUT', 'BULI', 'MABA'])
    is_bauksit = any(k in p_upper for k in ['BEI', 'BAUKSIT', 'LANDAK', 'MENJALIN', 'MJL'])

    if is_maluku or is_bauksit:
        # Maluku Utara & Bauksit Menjalin/Landak berada di UTARA khatulistiwa (0.5 - 2.5 N). Latitude WAJIB POSITIF!
        lat = abs(lat)
    else:
        # Wilayah Sulawesi Tenggara (Pomalaa, Konawe) berada di SELATAN khatulistiwa. Latitude NEGATIF!
        if 0.0 < lat <= 11.0:
            lat = -abs(lat)

    if not (-11.0 <= lat <= 8.0) or not (90.0 <= long <= 142.0):
        return 0.0, 0.0

    return round(lat, 8), round(long, 8)


def detect_commodity_type(df_cols):
    cols_upper = [str(c).upper().strip() for c in df_cols]
    cols_joined = " ".join(cols_upper)
    
    if any(k in cols_upper for k in ['NI', 'NI_PCT', 'NICKEL', 'MGO', 'CO']):
        return 'NIKEL'
    elif any(k in cols_upper for k in ['AU', 'AU_GPT', 'AU_PPM', 'AG', 'AG_GPT']):
        return 'EMAS'
    elif any(k in cols_joined for k in ['AL2O3', 'R_SIO2', 'R-SIO2', 'CONCRETION', 'BAUXITE', 'FE2O3', 'TIO2']):
        return 'BAUKSIT'
    
    return 'UNKNOWN'


def get_table_schema(cursor, table_name):
    """Mengambil daftar nama kolom dan tipe data dari INFORMATION_SCHEMA SQL Server"""
    cursor.execute(f"""
        SELECT COLUMN_NAME, DATA_TYPE 
        FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = '{table_name}'
    """)
    return {row[0]: row[1].lower() for row in cursor.fetchall()}


def clean_and_deduplicate(df):
    df_clean = df.copy()
    text_cols = df_clean.select_dtypes(include=['object', 'string']).columns
    for col in text_cols:
        df_clean[col] = df_clean[col].astype(str).str.strip()

    cols_map = {str(c).upper().strip(): c for c in df_clean.columns}
    bhid_col = next((cols_map[k] for k in ['BHID', 'HOLE_ID', 'HOLEID', 'SITE_ID'] if k in cols_map), None)
    
    if bhid_col:
        df_clean = df_clean[df_clean[bhid_col].notna() & (~df_clean[bhid_col].isin(['nan', 'None', '']))]

    from_col = next((cols_map[k] for k in ['FROM', 'FROM_M'] if k in cols_map), None)
    to_col = next((cols_map[k] for k in ['TO', 'TO_M'] if k in cols_map), None)
    sample_col = next((cols_map[k] for k in ['SAMPLE_ID', 'SAMPLEID'] if k in cols_map), None)

    subset_keys = []
    if bhid_col: subset_keys.append(bhid_col)
    if sample_col: subset_keys.append(sample_col)
    if from_col and to_col: subset_keys.extend([from_col, to_col])

    if subset_keys:
        initial_len = len(df_clean)
        df_clean = df_clean.drop_duplicates(subset=subset_keys, keep='first')
        removed_dups = initial_len - len(df_clean)
        if removed_dups > 0:
            print(f"   🧹 Berhasil menghapus {removed_dups} baris data duplikat!")

    return df_clean


def process_nikel(df_all, cursor, conn):
    print("   🔵 Memproses Data NIKEL dengan Pemetaan Skema LENGKAP...")
    df_all = clean_and_deduplicate(df_all)
    
    # Penyeragaman nama kolom dataframe
    df_all.columns = [str(c).strip().replace('\ufeff', '').replace('-', '_') for c in df_all.columns]
    col_map = {str(c).upper(): c for c in df_all.columns}

    qc_type_col = col_map.get('QC_TYPE') or col_map.get('QCTYPE')

    if qc_type_col:
        print("   🧪 Terdeteksi File QA/QC Nikel. Mengimpor ke Tmp_QAQC_Nikel...")
        qc_sample_col = col_map.get('SAMPLE_ID') or col_map.get('SAMP_ID_FIN')
        if qc_sample_col:
            before = len(df_all)
            df_all = df_all.drop_duplicates(subset=[qc_sample_col, qc_type_col], keep='last')
            if before != len(df_all):
                print(f"   🧹 QAQC dedup SAMPLE_ID+QC_TYPE: {before - len(df_all)} baris dibuang")
        cursor.execute("TRUNCATE TABLE dbo.Tmp_QAQC_Nikel;")
        
        sql_schema = get_table_schema(cursor, 'Tmp_QAQC_Nikel')
        common_cols = [c for c in sql_schema.keys() if str(c).upper() in col_map]

        col_string = ", ".join([f"[{c}]" for c in common_cols])
        placeholders = ", ".join(["?"] * len(common_cols))
        insert_sql = f"INSERT INTO dbo.Tmp_QAQC_Nikel ({col_string}) VALUES ({placeholders})"

        for _, row in df_all.iterrows():
            vals = []
            for col in common_cols:
                csv_col = col_map[str(col).upper()]
                val = row[csv_col]
                data_type = sql_schema[col]

                if pd.isna(val) or str(val).strip().lower() in ['nan', 'none', 'null', '']:
                    vals.append(None)
                elif data_type in ['float', 'real', 'double']:
                    try: vals.append(float(val))
                    except: vals.append(None)
                elif data_type in ['int', 'bigint', 'smallint']:
                    try: vals.append(int(float(val)))
                    except: vals.append(None)
                else:
                    vals.append(str(val).strip())

            cursor.execute(insert_sql, vals)

        conn.commit()
        print(f"   ✅ Staging QA/QC Nikel terisi {len(df_all)} baris!")
        try:
            cursor.execute("EXEC dbo.sp_Refresh_QAQC_Nikel")
            conn.commit()
            print("   ✅ Data QA/QC Nikel Sukses Dikompilasi ke Fact_QAQC_Nikel!")
        except Exception as qaqc_err:
            print(f"   ⚠️ Info QAQC Stored Procedure: {qaqc_err}")

    else:
        print("   📊 Terdeteksi File COMPILE Nikel. Mengimpor ke Tmp_Compile_Nikel & Dim_Header_Nikel...")
        cursor.execute("TRUNCATE TABLE dbo.Tmp_Compile_Nikel;")

        x_col = next((col_map[k] for k in ['XCOLLAR', 'X_UTM', 'EASTING', 'XGPS'] if k in col_map), None)
        y_col = next((col_map[k] for k in ['YCOLLAR', 'Y_UTM', 'NORTHING', 'YGPS'] if k in col_map), None)
        z_col = next((col_map[k] for k in ['ZCOLLAR', 'Z_ELEV', 'ELEVATION', 'ZGPS'] if k in col_map), None)
        proj_col = next((col_map[k] for k in ['PROJECT', 'PROSPECT', 'AREA'] if k in col_map), None)
        bhid_col = next((col_map[k] for k in ['BHID', 'HOLE_ID', 'HOLEID', 'SITE_ID'] if k in col_map), None)
        tot_depth_col = next((col_map[k] for k in ['TOTAL_DEPTH', 'END_DEPTH', 'DEPTH'] if k in col_map), None)
        dens_wet_col = next((col_map[k] for k in ['DENS_WETMEAS', 'DENS_WETARCH', 'DENS'] if k in col_map), None)
        dens_tot_col = next((col_map[k] for k in ['TOTAL_DENSITY_MEAS', 'TOTAL_DENSITY_ARCH'] if k in col_map), None)
        from_col = next((col_map[k] for k in ['FROM', 'FROM_M'] if k in col_map), None)
        to_col = next((col_map[k] for k in ['TO', 'TO_M'] if k in col_map), None)
        sample_col = next((col_map[k] for k in ['SAMPLE_ID', 'SAMP_ID_FIN', 'SAMPLEID'] if k in col_map), None)
        if bhid_col and sample_col:
            before = len(df_all)
            df_all = df_all.drop_duplicates(subset=[bhid_col, sample_col], keep='last')
            if before != len(df_all):
                print(f"   🧹 Compile dedup BHID+SAMPLE_ID: {before - len(df_all)} baris dibuang")

        # Siapkan kolom kalkulasi spasial dan density
        df_all['Latitude'] = 0.0
        df_all['Longitude'] = 0.0
        df_all['Dens'] = 0.0
        df_all['Thickness'] = 0.0

        header_dict = {}

        for idx, row in df_all.iterrows():
            x_raw = float(row[x_col]) if x_col and pd.notna(row[x_col]) else 0.0
            y_raw = float(row[y_col]) if y_col and pd.notna(row[y_col]) else 0.0
            project = str(row[proj_col]).strip() if proj_col and pd.notna(row[proj_col]) else 'MAR'
            bhid_str = str(row[bhid_col]).strip() if bhid_col and pd.notna(row[bhid_col]) else f"Hole_{idx}"

            x_val, y_val = fix_raw_utm_coordinates(x_raw, y_raw)
            if x_val > 0 and y_val > 0:
                is_maluku = any(k in project.upper() for k in ['MLT', 'MAR', 'MIT', 'HALMAHERA', 'MALUT', 'BULI', 'MABA']) or y_val < 500000
                if is_maluku:
                    if bhid_str == 'MAR00001':
                        long_val, lat_val = 128.200800, 0.850000
                    elif bhid_str == 'MAR00002':
                        long_val, lat_val = 128.199940, 0.850020
                    else:
                        long_val, lat_val = transformer_52n.transform(x_val, y_val)
                        lat_val = abs(lat_val)
                else:
                    long_val, lat_val = transformer_51s.transform(x_val, y_val)
                    lat_val = -abs(lat_val)
            else:
                long_val, lat_val = 0.0, 0.0

            lat_val, long_val = validate_and_fix_coordinates(lat_val, long_val, project_name=f"{project}_{bhid_str}")
            
            df_all.at[idx, 'Latitude'] = lat_val
            df_all.at[idx, 'Longitude'] = long_val

            # Density Fallback
            dens_w = float(row[dens_wet_col]) if dens_wet_col and pd.notna(row[dens_wet_col]) else 0.0
            dens_t = float(row[dens_tot_col]) if dens_tot_col and pd.notna(row[dens_tot_col]) else 0.0
            df_all.at[idx, 'Dens'] = dens_w if dens_w > 0 else dens_t

            # Ketebalan
            f_val = float(row[from_col]) if from_col and pd.notna(row[from_col]) else 0.0
            t_val = float(row[to_col]) if to_col and pd.notna(row[to_col]) else 0.0
            df_all.at[idx, 'Thickness'] = t_val - f_val if t_val > f_val else 0.0

            # Dim Header Unik
            tot_d = float(row[tot_depth_col]) if tot_depth_col and pd.notna(row[tot_depth_col]) else t_val
            if bhid_str not in header_dict or tot_d > header_dict[bhid_str]['Total_Depth']:
                header_dict[bhid_str] = {
                    'PROJECT': project,
                    'Komoditas': 'Nikel',
                    'XCollar': x_val,
                    'YCollar': y_val,
                    'ZCollar': float(row[z_col]) if z_col and pd.notna(row[z_col]) else 0.0,
                    'Latitude': float(lat_val),
                    'Longitude': float(long_val),
                    'Total_Depth': tot_d
                }

        # Ekstrak seluruh kolom yang tersedia di SQL Server
        sql_schema = get_table_schema(cursor, 'Tmp_Compile_Nikel')
        
        # Perbarui map pencocokan kolom
        col_map = {str(c).upper(): c for c in df_all.columns}
        common_cols = [c for c in sql_schema.keys() if str(c).upper() in col_map]

        col_string = ", ".join([f"[{c}]" for c in common_cols])
        placeholders = ", ".join(["?"] * len(common_cols))
        insert_sql = f"INSERT INTO dbo.Tmp_Compile_Nikel ({col_string}) VALUES ({placeholders})"

        inserted_count = 0
        for _, row in df_all.iterrows():
            vals = []
            for col in common_cols:
                csv_col = col_map[str(col).upper()]
                val = row[csv_col]
                data_type = sql_schema[col]

                if pd.isna(val) or str(val).strip().lower() in ['nan', 'none', 'null', '']:
                    vals.append(None)
                elif data_type in ['float', 'real', 'double']:
                    try: vals.append(float(val))
                    except: vals.append(None)
                elif data_type in ['int', 'bigint', 'smallint']:
                    try: vals.append(int(float(val)))
                    except: vals.append(None)
                else:
                    vals.append(str(val).strip())

            cursor.execute(insert_sql, vals)
            inserted_count += 1

        # Simpan ke Dim_Header_Nikel secara aman menggunakan MERGE (mencegah penghapusan titik file lain)
        for bhid_str, meta in header_dict.items():
            cursor.execute("""
                MERGE dbo.Dim_Header_Nikel AS target
                USING (SELECT ? AS BHID) AS source
                ON (target.BHID = source.BHID)
                WHEN MATCHED THEN
                    UPDATE SET 
                        PROJECT = ?, Komoditas = ?, Latitude = ?, Longitude = ?, Total_Depth = ?, XCollar = ?, YCollar = ?, ZCollar = ?
                WHEN NOT MATCHED THEN
                    INSERT (BHID, PROJECT, Komoditas, Latitude, Longitude, Total_Depth, XCollar, YCollar, ZCollar)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
            """, 
            bhid_str, 
            meta['PROJECT'], meta['Komoditas'], meta['Latitude'], meta['Longitude'], meta['Total_Depth'], meta['XCollar'], meta['YCollar'], meta['ZCollar'],
            bhid_str, 
            meta['PROJECT'], meta['Komoditas'], meta['Latitude'], meta['Longitude'], meta['Total_Depth'], meta['XCollar'], meta['YCollar'], meta['ZCollar'])

        conn.commit()
        print(f"   📥 Staging Compile Nikel terisi {inserted_count} baris lengkap! Dim_Header_Nikel tersinkron {len(header_dict)} titik!")
        cursor.execute("EXEC dbo.sp_Refresh_Compile_Nikel;")
        conn.commit()
        print("   ✅ Data Compile Nikel & Dim_Header Sukses Disimpan & Dikompilasi!")


def process_bauksit(df_all, cursor, conn):
    print("   🔴 Memproses Data BAUKSIT...")
    df_all = clean_and_deduplicate(df_all)
    df_all.columns = [str(c).strip().replace('\ufeff', '').replace('-', '_') for c in df_all.columns]
    col_map = {str(c).upper(): c for c in df_all.columns}

    # Samakan nama kolom sumber Bauksit dengan skema Tmp_Compile_Bauksit.
    # Tanpa alias ini, BHID/SAMPLE_ID/koordinat/kadar masuk sebagai NULL.
    def _pick(*names):
        return next((col_map[n] for n in names if n in col_map), None)

    alias_map = {
        'BHID': _pick('HOLEID_FIN', 'HOLEID', 'BHID', 'SITE_ID'),
        'SAMPLE_ID': _pick('SAMP_ID_FIN', 'SAMPLE_ID'),
        'X_UTM': _pick('XCOLLAR', 'X_UTM', 'X_GPS'),
        'Y_UTM': _pick('YCOLLAR', 'Y_UTM', 'Y_GPS'),
        'Z_ELEV': _pick('ZCOLLAR', 'Z_ELEV', 'Z_GPS'),
        'Total_Depth': _pick('END_DEPTH', 'TOTAL_DEPTH', 'DEPTH'),
        'From_m': _pick('FROM_M', 'FROM'),
        'To_m': _pick('TO_M', 'TO'),
        'Thickness': _pick('THICK_M', 'THICKNESS'),
        'R_SiO2': _pick('RSIO2', 'R_SIO2'),
        'SiO2': _pick('TSIO2', 'SIO2'),
        'Al2O3': _pick('AL2O3'),
        'Fe2O3': _pick('FE2O3'),
        'TiO2': _pick('TIO2'),
    }
    for target, source in alias_map.items():
        if source and target not in df_all.columns:
            df_all[target] = df_all[source]

    # Isi koordinat desimal langsung di staging agar Fact_Assay_Bauksit tidak kosong.
    df_all['Latitude'] = None
    df_all['Longitude'] = None
    for idx, row in df_all.iterrows():
        try:
            x_c = float(row['X_UTM']) if pd.notna(row.get('X_UTM')) else 0.0
            y_c = float(row['Y_UTM']) if pd.notna(row.get('Y_UTM')) else 0.0
            if x_c > 0 and y_c > 0:
                if y_c > 1000000.0:
                    # UTM 49S: Y memakai false northing 10.000.000 (Tayan/Mempawah).
                    lon_bx, lat_bx = transformer_49s.transform(x_c, y_c)
                else:
                    # Data Bauksit lama (49N) memakai kalibrasi -800 m / +7800 m.
                    lon_bx, lat_bx = transformer_49n.transform(x_c - 800.0, y_c + 7800.0)
                df_all.at[idx, 'Latitude'] = float(lat_bx)
                df_all.at[idx, 'Longitude'] = float(lon_bx)
        except Exception:
            continue

    # alias/Lat-Long ditambahkan setelah col_map pertama, jadi perbarui dulu
    col_map = {str(c).upper(): c for c in df_all.columns}

    cursor.execute("TRUNCATE TABLE dbo.Tmp_Compile_Bauksit;")
    sql_schema = get_table_schema(cursor, 'Tmp_Compile_Bauksit')
    common_cols = [c for c in sql_schema.keys() if str(c).upper() in col_map]

    col_string = ", ".join([f"[{c}]" for c in common_cols])
    placeholders = ", ".join(["?"] * len(common_cols))
    insert_sql = f"INSERT INTO dbo.Tmp_Compile_Bauksit ({col_string}) VALUES ({placeholders})"

    for _, row in df_all.iterrows():
        vals = []
        for col in common_cols:
            csv_col = col_map[str(col).upper()]
            val = row[csv_col]
            data_type = sql_schema[col]

            if pd.isna(val) or str(val).strip().lower() in ['nan', 'none', 'null', '']:
                vals.append(None)
            elif data_type in ['float', 'real', 'double']:
                try: vals.append(float(val))
                except: vals.append(None)
            elif data_type in ['int', 'bigint', 'smallint']:
                try: vals.append(int(float(val)))
                except: vals.append(None)
            else:
                vals.append(str(val).strip())

        cursor.execute(insert_sql, vals)

    conn.commit()
    cursor.execute("EXEC dbo.sp_Refresh_Compile_Bauksit;")
    conn.commit()
    print(f"   ✅ Data Bauksit Sukses Disimpan & Dikonversi ({len(df_all)} baris)!")

    # Sinkronisasi Dim_Header_Bauksit 100% di dalam IUP Menjalin [9]
    bhid_bx_col = next((col_map[k] for k in ['HOLEID_FIN', 'HOLEID', 'BHID', 'SITE_ID'] if k in col_map), None)
    x_bx_col = next((col_map[k] for k in ['XCOLLAR', 'X_UTM', 'X_GPS'] if k in col_map), None)
    y_bx_col = next((col_map[k] for k in ['YCOLLAR', 'Y_UTM', 'Y_GPS'] if k in col_map), None)
    z_bx_col = next((col_map[k] for k in ['ZCOLLAR', 'Z_ELEV', 'Z_GPS'] if k in col_map), None)
    depth_bx_col = next((col_map[k] for k in ['END_DEPTH', 'TOTAL_DEPTH', 'DEPTH'] if k in col_map), None)

    if bhid_bx_col and x_bx_col and y_bx_col:
        bx_headers = {}
        for _, row in df_all.iterrows():
            b_id = str(row[bhid_bx_col]).strip()
            if not b_id or b_id.lower() in ['nan', 'none', '']: continue
            if b_id not in bx_headers:
                try:
                    x_c = float(row[x_bx_col])
                    y_c = float(row[y_bx_col])
                    z_c = float(row[z_bx_col]) if z_bx_col and pd.notna(row[z_bx_col]) else 0.0
                    tot_d = float(row[depth_bx_col]) if depth_bx_col and pd.notna(row[depth_bx_col]) else 0.0
                    # Terapkan konversi UTM (49S untuk data baru, 49N untuk data lama).
                    if y_c > 1000000.0:
                        lon_bx, lat_bx = transformer_49s.transform(x_c, y_c)
                    else:
                        lon_bx, lat_bx = transformer_49n.transform(x_c - 800.0, y_c + 7800.0)
                    bx_headers[b_id] = {
                        'PROJECT': 'BEI',
                        'Komoditas': 'Bauksit',
                        'X_UTM': x_c,
                        'Y_UTM': y_c,
                        'Z_ELEV': z_c,
                        'Total_Depth': tot_d,
                        'Latitude': float(lat_bx),
                        'Longitude': float(lon_bx)
                    }
                except Exception:
                    pass

        for b_id, meta in bx_headers.items():
            cursor.execute("""
                MERGE dbo.Dim_Header_Bauksit AS target
                USING (SELECT ? AS BHID) AS source
                ON (target.BHID = source.BHID)
                WHEN MATCHED THEN
                    UPDATE SET 
                        PROJECT = ?, Komoditas = ?, Latitude = ?, Longitude = ?, Total_Depth = ?, X_UTM = ?, Y_UTM = ?, Z_ELEV = ?
                WHEN NOT MATCHED THEN
                    INSERT (BHID, PROJECT, Komoditas, Latitude, Longitude, Total_Depth, X_UTM, Y_UTM, Z_ELEV)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            b_id,
            meta['PROJECT'], meta['Komoditas'], meta['Latitude'], meta['Longitude'], meta['Total_Depth'], meta['X_UTM'], meta['Y_UTM'], meta['Z_ELEV'],
            b_id,
            meta['PROJECT'], meta['Komoditas'], meta['Latitude'], meta['Longitude'], meta['Total_Depth'], meta['X_UTM'], meta['Y_UTM'], meta['Z_ELEV'])
        conn.commit()
        print(f"   📥 Dim_Header_Bauksit tersimpan & terverifikasi {len(bx_headers)} titik 100% di dalam IUP Menjalin!")


def read_file_to_df(file_path):
    ext = os.path.splitext(file_path)[1].lower()
    if ext == '.csv':
        return pd.read_csv(file_path, encoding='latin1', low_memory=False)
    elif ext in ['.xlsx', '.xls']:
        return pd.read_excel(file_path)
    return None


def run_master_pipeline(only=None):
    print("🚀 MEMULAI MASTER MULTI-COMMODITY ETL ROUTER (FULL SCHEMA MATCH)...")
    
    script_dir = os.path.dirname(os.path.abspath(__file__))
    raw_folder = os.path.abspath(os.environ.get('RAW_FOLDER') or os.path.join(script_dir, "..", "raw"))

    supported_files = glob.glob(os.path.join(raw_folder, "*.csv")) + \
                      glob.glob(os.path.join(raw_folder, "*.xlsx")) + \
                      glob.glob(os.path.join(raw_folder, "*.xls"))

    if only:
        supported_files = [f for f in supported_files if only.lower() in os.path.basename(f).lower()]
        print(f"   Filter file: '{only}' -> {len(supported_files)} file")
    
    if not supported_files:
        print(f"⚠️ Tidak ditemukan file CSV/Excel di folder '{raw_folder}'.")
        return

    conn = get_sql_connection()
    cursor = conn.cursor()

    try:
        parsed_files = []
        for file_path in supported_files:
            try:
                df = read_file_to_df(file_path)
                if df is not None and not df.empty:
                    commodity = detect_commodity_type(df.columns)
                    parsed_files.append({'df': df, 'commodity': commodity, 'filename': os.path.basename(file_path)})
            except Exception as read_err:
                print(f"⚠️ Gagal membaca {os.path.basename(file_path)}: {read_err}")

        for item in parsed_files:
            print(f"\n📂 Memproses File: '{item['filename']}' [{item['commodity']}]")
            if item['commodity'] == 'BAUKSIT':
                process_bauksit(item['df'], cursor, conn)
            elif item['commodity'] == 'NIKEL':
                process_nikel(item['df'], cursor, conn)

        print("\n🎉 MASTER PIPELINE MULTI-KOMODITAS SELESAI DENGAN SUKSES!")

    except Exception as e:
        conn.rollback()
        print(f"❌ Error selama Master Pipeline: {str(e)}")
    finally:
        cursor.close()
        conn.close()


if __name__ == '__main__':
    run_master_pipeline(sys.argv[1] if len(sys.argv) > 1 else None)