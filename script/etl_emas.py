import os, glob, math
import pandas as pd
import pyodbc

RAW = os.environ.get("RAW_FOLDER") or os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "raw", "emas"))
DB_SERVER = os.environ.get("DB_SERVER", r"localhost\SQLEXPRESS")
DB_DATABASE = os.environ.get("DB_DATABASE", "geomin")

def conn():
    for driver in ["{ODBC Driver 18 for SQL Server}", "{ODBC Driver 17 for SQL Server}", "{SQL Server}"]:
        for enc in ["yes", "no"]:
            try:
                return pyodbc.connect(f"DRIVER={driver};SERVER={DB_SERVER};DATABASE={DB_DATABASE};Trusted_Connection=yes;Encrypt={enc};TrustServerCertificate=yes;")
            except Exception:
                pass
    raise RuntimeError("Tidak bisa konek SQL Server")

def clean(v):
    if v is None: return None
    if isinstance(v, float) and math.isnan(v): return None
    s = str(v).strip()
    if s == "" or s.lower() in {"nan","none","nat","null"}: return None
    return s

def num(v):
    if v is None: return None
    try:
        if isinstance(v, str):
            v = v.strip().replace(",", ".")
            if v == "": return None
        n = float(v)
        return None if math.isnan(n) else n
    except Exception:
        return None

def find(patterns):
    files=[]
    for p in patterns:
        files += glob.glob(os.path.join(RAW, p))
    files = [f for f in files if not os.path.basename(f).startswith("~$")]
    return max(files, key=os.path.getmtime) if files else None

def read_df(path):
    if not path: return None
    ext = os.path.splitext(path)[1].lower()
    if ext == ".csv":
        try: return pd.read_csv(path, low_memory=False)
        except UnicodeDecodeError: return pd.read_csv(path, encoding="latin1", low_memory=False)
    return pd.read_excel(path)

def norm_cols(df):
    df = df.copy()
    df.columns = [str(c).strip().replace("\ufeff","") for c in df.columns]
    return df

def load_collar(cnx):
    path = find(["*COLLAR*.xlsx","*COLLAR*.csv"])
    if not path:
        print("[COLLAR] file tidak ditemukan, skip")
        return 0
    df = norm_cols(read_df(path))
    print(f"[COLLAR] {os.path.basename(path)} rows={len(df)}")
    cur = cnx.cursor()
    cur.execute("IF OBJECT_ID('dbo.Tmp_Header_Emas','U') IS NOT NULL DROP TABLE dbo.Tmp_Header_Emas")
    cur.execute("""
        CREATE TABLE dbo.Tmp_Header_Emas (
            BHID varchar(100), PROJECT varchar(100), PROSPECT varchar(100), HOLE_TYPE varchar(50),
            X float, Y float, Z float, X_UTM float, Y_UTM float, Z_UTM float,
            Latitude float, Longitude float, Total_Depth float,
            DateStart varchar(50), DateFinish varchar(50), TanggalMulai date, TanggalSelesai date,
            Tahun int
        )
    """)
    rows=[]
    for _,r in df.iterrows():
        bhid = clean(r.get("BHID")) or clean(r.get("BHID_ORI"))
        if not bhid: continue
        ds = pd.to_datetime(r.get("DATE_STARTED"), errors="coerce")
        de = pd.to_datetime(r.get("DATE_COMPLETED"), errors="coerce")
        rows.append((
            bhid, clean(r.get("PROJECT")), clean(r.get("PROSPECT")), clean(r.get("HOLE_TYPE")),
            num(r.get("X")), num(r.get("Y")), num(r.get("Z")),
            num(r.get("X_UTM")), num(r.get("Y_UTM")), num(r.get("Z_UTM")),
            num(r.get("LATITUDE")), num(r.get("LONGITUDE")), num(r.get("MAX_DEPTH")),
            ds.strftime("%Y-%m-%d") if pd.notna(ds) else None,
            de.strftime("%Y-%m-%d") if pd.notna(de) else None,
            ds.date() if pd.notna(ds) else None,
            de.date() if pd.notna(de) else None,
            int(ds.year) if pd.notna(ds) else None
        ))
    cur.fast_executemany = True
    cur.executemany("""
        INSERT INTO dbo.Tmp_Header_Emas
        (BHID,PROJECT,PROSPECT,HOLE_TYPE,X,Y,Z,X_UTM,Y_UTM,Z_UTM,Latitude,Longitude,Total_Depth,DateStart,DateFinish,TanggalMulai,TanggalSelesai,Tahun)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    """, rows)
    cur.execute("""
        MERGE dbo.Dim_Header_Emas AS t
        USING (SELECT * FROM dbo.Tmp_Header_Emas) AS s ON t.BHID = s.BHID
        WHEN MATCHED THEN UPDATE SET
            PROJECT=s.PROJECT, PROSPECT=s.PROSPECT, HOLE_TYPE=s.HOLE_TYPE,
            X=s.X, Y=s.Y, Z=s.Z, X_UTM=s.X_UTM, Y_UTM=s.Y_UTM, Z_UTM=s.Z_UTM,
            Latitude=s.Latitude, Longitude=s.Longitude, Total_Depth=s.Total_Depth,
            DateStart=s.DateStart, DateFinish=s.DateFinish,
            TanggalMulai=COALESCE(s.TanggalMulai,t.TanggalMulai),
            TanggalSelesai=COALESCE(s.TanggalSelesai,t.TanggalSelesai),
            Tahun=COALESCE(s.Tahun,t.Tahun), Komoditas='Emas', Flag_RKAB=1
        WHEN NOT MATCHED THEN INSERT
            (BHID,PROJECT,PROSPECT,HOLE_TYPE,X,Y,Z,X_UTM,Y_UTM,Z_UTM,Latitude,Longitude,Total_Depth,DateStart,DateFinish,TanggalMulai,TanggalSelesai,Tahun,Komoditas,Flag_RKAB)
            VALUES (s.BHID,s.PROJECT,s.PROSPECT,s.HOLE_TYPE,s.X,s.Y,s.Z,s.X_UTM,s.Y_UTM,s.Z_UTM,s.Latitude,s.Longitude,s.Total_Depth,s.DateStart,s.DateFinish,s.TanggalMulai,s.TanggalSelesai,s.Tahun,'Emas',1);
    """)
    cnx.commit()
    print(f"[COLLAR] upsert {len(rows)} rows")
    return len(rows)

def load_assay(cnx):
    path = find(["*ASSAY.xlsx","*ASSAY.csv"])
    # avoid QAQC file
    if path and "qaqc" in os.path.basename(path).lower():
        # find non-qaqc
        files = [f for f in glob.glob(os.path.join(RAW, "*ASSAY*.xlsx")) + glob.glob(os.path.join(RAW, "*ASSAY*.csv")) if "qaqc" not in os.path.basename(f).lower() and not os.path.basename(f).startswith("~$")]
        path = max(files, key=os.path.getmtime) if files else None
    if not path:
        print("[ASSAY] file tidak ditemukan, skip")
        return 0
    df = norm_cols(read_df(path))
    print(f"[ASSAY] {os.path.basename(path)} rows={len(df)}")
    cur = cnx.cursor()
    cur.execute("TRUNCATE TABLE dbo.Tmp_Compile_Emas")
    cols = ["PROJECT","BHID","BHID_ORI","FROM","TO","INTERVAL","QC_TYPE","SAMPLE_TYPE","SAMPLE_METHOD","SAMPLE_NUM","DESPATCH_ID","Au_ppm","Ag_ppm","As_ppm","Cu_ppm","Pb_ppm","Zn_ppm","Sb_ppm","Hg_ppm","Fe_pct","S_pct","Mn_ppm","Bi_ppm","Mo_ppm","Ni_ppm","Co_ppm","BATCH_NUMBER"]
    rows=[]
    for _,r in df.iterrows():
        bhid = clean(r.get("BHID")) or clean(r.get("BHID_ORI"))
        if not bhid: continue
        rows.append((
            clean(r.get("PROJECT")), bhid, clean(r.get("BHID_ORI")),
            num(r.get("FROM")), num(r.get("TO")), num(r.get("INTERVAL")),
            clean(r.get("QC_TYPE")), clean(r.get("SAMPLE_TYPE")), clean(r.get("SAMPLE_METHOD")),
            clean(r.get("SAMPLE_NUM")), clean(r.get("DESPATCH_ID")),
            num(r.get("Au_ppm")), num(r.get("Ag_ppm")), num(r.get("As_ppm")), num(r.get("Cu_ppm")),
            num(r.get("Pb_ppm")), num(r.get("Zn_ppm")), num(r.get("Sb_ppm")), num(r.get("Hg_ppm")),
            num(r.get("Fe_pct")), num(r.get("S_pct")), num(r.get("Mn_ppm")), num(r.get("Bi_ppm")),
            num(r.get("Mo_ppm")), num(r.get("Ni_ppm")), num(r.get("Co_ppm")),
            clean(r.get("BATCH_NUMBER"))
        ))
    cur.fast_executemany = True
    for i in range(0, len(rows), 5000):
        chunk = rows[i:i+5000]
        cur.executemany(f"INSERT INTO dbo.Tmp_Compile_Emas ({','.join('['+c+']' for c in cols)}) VALUES ({','.join('?' for _ in cols)})", chunk)
        cnx.commit()
        print(f"  inserted {min(i+5000,len(rows))}/{len(rows)}")
    # refresh fact
    cur.execute("TRUNCATE TABLE dbo.Fact_Assay_Emas")
    cur.execute(f"INSERT INTO dbo.Fact_Assay_Emas ({','.join('['+c+']' for c in cols)}) SELECT {','.join('['+c+']' for c in cols)} FROM dbo.Tmp_Compile_Emas")
    cnx.commit()
    print(f"[ASSAY] loaded {len(rows)} rows")
    return len(rows)

def main():
    print("=== ETL EMAS ===")
    print("RAW:", RAW)
    cnx = conn()
    try:
        c = load_collar(cnx)
        a = load_assay(cnx)
        cur = cnx.cursor()
        cur.execute("SELECT COUNT(*) FROM dbo.Dim_Header_Emas"); print("Dim_Header_Emas:", cur.fetchone()[0])
        cur.execute("SELECT COUNT(*) FROM dbo.Fact_Assay_Emas"); print("Fact_Assay_Emas:", cur.fetchone()[0])
    finally:
        cnx.close()
    print("DONE")

if __name__ == '__main__':
    main()
