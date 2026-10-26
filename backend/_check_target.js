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
  const v = await conn.promises.query('SELECT PROJECT, Komoditas, Total_Realisasi_Meter, Target_Meter_Bor, Total_Realisasi_Titik, Target_Jumlah_Titik FROM dbo.vw_Resume_Dashboard');
  console.log('=== vw_Resume_Dashboard ===');
  console.table(v.first);
  const sum = (v.first||[]).reduce((s,r)=>s+(Number(r.Target_Meter_Bor)||0),0);
  console.log('TOTAL Target_Meter_Bor =', sum);
  try {
    const d = await conn.promises.query("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME LIKE '%Plan%'");
    console.log('Plan tables:', JSON.stringify(d.first));
  } catch(e){ console.error('plan query err', e.message); }
  process.exit(0);
})();
