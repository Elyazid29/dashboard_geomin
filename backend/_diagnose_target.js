require('dotenv').config();
const sql = require('msnodesqlv8');
const { execFileSync } = require('child_process');
const SERVER = process.env.DB_SERVER || 'DESKTOP-JC2RL8F\\SQLEXPRESS';
const DATABASE = process.env.DB_DATABASE || 'geomin';
function drivers() {
  const regs = ['HKLM\\SOFTWARE\\ODBC\\ODBCINST.INI\\ODBC Drivers','HKLM\\SOFTWARE\\WOW6432Node\\ODBC\\ODBCINST.INI\\ODBC Drivers'];
  const set = new Set();
  for (const r of regs) { try { const out = execFileSync('reg.exe', ['query', r], { encoding: 'utf8', windowsHide: true }); for (const line of out.split(/\r?\n/)) { const m = line.match(/^\s{2,}(.+?)\s+REG_SZ\s+Installed\s*$/i); if (m) set.add(m[1].trim()); } } catch (e) {} }
  return [...set].filter(d => /(?:ODBC Driver (?:17|18) for SQL Server|^SQL Server$)/i.test(d)).sort((a,b)=>(/ODBC Driver 18/i.test(a)?0:/ODBC Driver 17/i.test(a)?1:2)-(/ODBC Driver 18/i.test(b)?0:/ODBC Driver 17/i.test(b)?1:2));
}
(async () => {
  const cands = drivers().map(d => `Driver={${d}};Server=${SERVER};Database=${DATABASE};Trusted_Connection=yes;Encrypt=yes;TrustServerCertificate=yes;Connection Timeout=5;`);
  let conn=null; for (const c of cands){ try{ conn=await sql.promises.open(c); break;}catch(e){} }
  if(!conn){ console.error('NO CONNECTION'); process.exit(1); }
  
  console.log('=== 1. CEK VIEW vw_Resume_Dashboard ===');
  const v = await conn.promises.query('SELECT PROJECT, Komoditas, Total_Realisasi_Meter, Total_Realisasi_Titik, Target_Meter_Bor, Target_Jumlah_Titik FROM dbo.vw_Resume_Dashboard ORDER BY PROJECT');
  console.table(v.first);
  const totalTarget = (v.first||[]).reduce((s,r)=>s+(Number(r.Target_Meter_Bor)||0),0);
  console.log(`\nTOTAL Target_Meter_Bor: ${totalTarget}`);
  
  console.log('\n=== 2. CEK TABEL SUMBER (Dim_Plan_Tahunan atau sejenis) ===');
  try {
    const tables = await conn.promises.query("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE='BASE TABLE' AND TABLE_NAME LIKE '%Plan%' OR TABLE_NAME LIKE '%Target%' OR TABLE_NAME LIKE '%RKAB%'");
    console.log('Tabel Plan/Target ditemukan:', tables.first.map(t=>t.TABLE_NAME));
    
    if (tables.first.length > 0) {
      const tblName = tables.first[0].TABLE_NAME;
      console.log(`\nQuery ${tblName}:`);
      const plan = await conn.promises.query(`SELECT TOP 20 * FROM dbo.${tblName}`);
      console.table(plan.first);
    }
  } catch(e){ console.error('Tabel plan tidak ditemukan:', e.message); }
  
  console.log('\n=== 3. CEK DEFINISI VIEW vw_Resume_Dashboard ===');
  try {
    const def = await conn.promises.query("SELECT OBJECT_DEFINITION(OBJECT_ID('dbo.vw_Resume_Dashboard')) AS ViewDef");
    console.log(def.first[0].ViewDef);
  } catch(e){ console.error('Gagal ambil definisi view:', e.message); }
  
  console.log('\n=== 4. CEK DATA MAR vs MLT ===');
  const mar = await conn.promises.query("SELECT * FROM dbo.vw_Resume_Dashboard WHERE PROJECT IN ('MAR','MLT')");
  console.table(mar.first);
  
  process.exit(0);
})();
