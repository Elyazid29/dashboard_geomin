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

  console.log('=== SEMUA TABEL ===');
  const objs = await conn.promises.query("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME");
  const tables = objs.first.map(o => o.TABLE_NAME);
  console.log(tables.join(', '));

  console.log('\n=== Dim_Plan_Tahunan SEMUA baris ===');
  const all = await conn.promises.query("SELECT PlanID, Tahun, PROJECT, Komoditas, Target_Meter_Bor, Target_Jumlah_Titik, Target_Tonase, Keterangan, CreatedAt FROM dbo.Dim_Plan_Tahunan ORDER BY PlanID");
  console.table(all.first);
  const sum = (all.first||[]).filter(r=>!['ALL','PMI','MIT'].includes(r.PROJECT)).reduce((s,r)=>s+(Number(r.Target_Meter_Bor)||0),0);
  console.log('SUM target (proyek unik, exclude ALL/PMI/MIT):', sum);

  console.log('\n=== Scan semua tabel: apakah ada nilai 25000? ===');
  const cols = await conn.promises.query(`
    SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
    WHERE DATA_TYPE IN ('int','bigint','decimal','numeric','float','money','smallint','real')
    ORDER BY TABLE_NAME, COLUMN_NAME`);
  const hits = [];
  for (const c of cols.first) {
    try {
      const q = await conn.promises.query(`SELECT COUNT(*) AS n FROM dbo.[${c.TABLE_NAME}] WHERE [${c.COLUMN_NAME}] = 25000`);
      if (q.first[0].n > 0) hits.push(`${c.TABLE_NAME}.${c.COLUMN_NAME} = ${q.first[0].n} baris`);
    } catch (e) {}
  }
  console.log(hits.length ? hits.join('\n') : 'TIDAK ada nilai 25000 di tabel manapun.');

  process.exit(0);
})();
