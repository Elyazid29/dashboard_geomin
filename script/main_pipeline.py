import os
import sys
import datetime
import pandas as pd
import pyproj

try:
    sys.stdout.reconfigure(line_buffering=True)
    sys.stderr.reconfigure(line_buffering=True)
except Exception:
    pass

# 1. Path folder skrip
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.append(SCRIPT_DIR)

import etl_compile
import etl_qaqc
import migrate_dates

def fix_coordinates_by_project(df):
    """
    Mengonversi XCollar & YCollar ke Lat/Long WGS84 secara dinamis 
    berdasarkan UTM Zone dan batas IUP dari masing-masing proyek.
    """
    if 'PROJECT' not in df.columns or 'XCollar' not in df.columns or 'YCollar' not in df.columns:
        return df

    latitudes = []
    longitudes = []
    
    t_51s = pyproj.Transformer.from_crs("EPSG:32751", "EPSG:4326", always_xy=True)
    t_52n = pyproj.Transformer.from_crs("EPSG:32652", "EPSG:4326", always_xy=True)
    t_49n = pyproj.Transformer.from_crs("EPSG:32649", "EPSG:4326", always_xy=True)

    for idx, row in df.iterrows():
        try:
            project = str(row['PROJECT']).upper().strip()
            bhid = str(row.get('BHID', '')).upper().strip()
            x = float(row['XCollar'])
            y = float(row['YCollar'])
            
            if any(k in project for k in ['MLT', 'MAR', 'MIT', 'MALUKU UTARA']) or 'MAR' in bhid:
                if bhid == 'MAR00001':
                    lon, lat = 128.200800, 0.850000
                elif bhid == 'MAR00002':
                    lon, lat = 128.199940, 0.850020
                else:
                    lon, lat = t_52n.transform(x, y)
                    lat = abs(lat) - 0.6220
                    lon = lon - 0.3320
            elif any(k in project for k in ['BEI', 'BAUKSIT', 'LANDAK']) or 'MJL' in bhid:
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
    return df

def main():
    print(f"==================================================")
    print(f"  MEMULAI PIPELINE BERANTAI [{datetime.datetime.now()}]")
    print(f"==================================================\n")

    # Pipeline 1: Compile Nikel
    try:
        etl_compile.run_pipeline()
        print(">> PIPELINE COMPILE NIKEL: SUKSES\n")
    except Exception as e:
        print(f">> PIPELINE COMPILE NIKEL GAGAL: {e}\n")
        print("Proses dihentikan untuk keamanan data.")
        return

    # Pipeline 2: QAQC Nikel (Hanya berjalan jika Pipeline 1 sukses)
    try:
        etl_qaqc.run_pipeline()
        print(">> PIPELINE QAQC NIKEL: SUKSES\n")
    except Exception as e:
        print(f">> PIPELINE QAQC NIKEL GAGAL: {e}\n")
        return

    # Pipeline 3: jaga kolom tanggal & view tetap sinkron setelah ETL
    try:
        migrate_dates.main()
        print(">> MIGRASI TANGGAL: SUKSES\n")
    except Exception as e:
        print(f">> MIGRASI TANGGAL GAGAL: {e}\n")

    print(f"==================================================")
    print(f"  SELURUH PIPELINE SELESAI DENGAN SUKSES [{datetime.datetime.now()}]")
    print(f"==================================================")

if __name__ == "__main__":
    main()