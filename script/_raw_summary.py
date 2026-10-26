import pandas as pd, os, glob

raw = r"C:\magang\dashboard\raw"
print("=== XLSX sheets ===")
for f in glob.glob(os.path.join(raw, "*.xlsx")):
    try:
        xl = pd.ExcelFile(f)
        print(f"\n{os.path.basename(f)}")
        print("  sheets:", xl.sheet_names)
        for s in xl.sheet_names:
            df = xl.parse(s, nrows=3)
            print(f"    [{s}] cols: {list(df.columns)[:20]}")
    except Exception as e:
        print(f"  ERROR {f}: {e}")

print("\n=== TOTALS per CSV (CSV files) ===")
for f in glob.glob(os.path.join(raw, "*.csv")):
    try:
        df = pd.read_csv(f, low_memory=False)
        cols = list(df.columns)
        holes = None
        for c in ["BHID", "HOLEID", "HOLE_ID"]:
            if c in cols: holes = c; break
        depth = None
        for c in ["End_Depth", "END_DEPTH", "Total_Depth", "TOTAL_DEPTH"]:
            if c in cols: depth = c; break
        proj = "PROJECT" if "PROJECT" in cols else None
        if holes and depth:
            grp = df.groupby(holes)[depth].max().reset_index()
            if proj:
                s = grp.groupby(proj)[depth].sum()
                tot = grp[depth].sum()
                print(f"{os.path.basename(f)}: holes={len(grp)} total={tot:.2f} m -> {dict((k, round(v,2)) for k,v in s.items())}")
            else:
                print(f"{os.path.basename(f)}: holes={len(grp)} total={grp[depth].sum():.2f} m (no PROJECT col)")
        else:
            print(f"{os.path.basename(f)}: holes col={holes} depth col={depth} (skip)")
    except Exception as e:
        print(f"  ERROR {f}: {e}")
