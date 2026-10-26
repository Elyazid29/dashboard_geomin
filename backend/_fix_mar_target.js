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
  
  console.log('=== INSERT MAR ke Dim_Plan_Tahunan ===');
  try {
    const check = await conn.promises.query("SELECT COUNT(*) AS n FROM dbo.Dim_Plan_Tahunan WHERE PROJECT = 'MAR'");
    if (check.first[0].n === 0) {
      await conn.promises.query(`
        INSERT INTO dbo.Dim_Plan_Tahunan (Tahun, PROJECT, Komoditas, Target_Meter_Bor, Target_Jumlah_Titik, Target_Tonase, Keterangan)
        VALUES (2026, 'MAR', 'Nikel', 1000, 20, 80000, 'Target RKAB 2026 Mariomai (MAR)')
      `);
      console.log('✅ MAR inserted: Target 1000m, 20 titik');
    } else {
      console.log('⚠️  MAR sudah ada di Dim_Plan_Tahunan');
    }
  } catch(e){ console.error('❌ Error INSERT:', e.message); }
  
  console.log('\n=== UPDATE Total RKAB ke 15500 ===');
  try {
    await conn.promises.query(`
      UPDATE dbo.Dim_Plan_Tahunan 
      SET Target_Meter_Bor = 15500, Target_Jumlah_Titik = 570, Target_Tonase = 580000,
          Keterangan = 'Total Target RKAB Nasional 2026 (update dgn MAR)'
      WHERE PROJECT = 'ALL'
    `);
    console.log('✅ Total RKAB updated: 15500m, 570 titik');
  } catch(e){ console.error('❌ Error UPDATE:', e.message); }
  
  console.log('\n=== HASIL AKHIR ===');
  const final = await conn.promises.query('SELECT PROJECT, Target_Meter_Bor, Target_Jumlah_Titik, Keterangan FROM dbo.Dim_Plan_Tahunan WHERE PROJECT <> \'ALL\' AND PROJECT NOT IN (\'PMI\',\'MIT\') ORDER BY PROJECT');
  console.table(final.first);
  const sumTarget = (final.first||[]).reduce((s,r)=>s+(Number(r.Target_Meter_Bor)||0),0);
  console.log(`\nTOTAL: ${sumTarget} meter`);
  
  process.exit(0);
})();
