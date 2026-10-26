require('dotenv').config();
const sql = require('msnodesqlv8');
const { execFileSync } = require('child_process');

const SERVER = process.env.DB_SERVER || 'DESKTOP-JC2RL8F\\SQLEXPRESS';
const DATABASE = process.env.DB_DATABASE || 'geomin';

function drivers() {
  const regs = [
    'HKLM\\SOFTWARE\\ODBC\\ODBCINST.INI\\ODBC Drivers',
    'HKLM\\SOFTWARE\\WOW6432Node\\ODBC\\ODBCINST.INI\\ODBC Drivers'
  ];
  const set = new Set();
  for (const r of regs) {
    try {
      const out = execFileSync('reg.exe', ['query', r], { encoding: 'utf8', windowsHide: true });
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(/^\s{2,}(.+?)\s+REG_SZ\s+Installed\s*$/i);
        if (m) set.add(m[1].trim());
      }
    } catch (e) {}
  }
  return [...set].filter((d) => /(?:ODBC Driver (?:17|18) for SQL Server|^SQL Server$)/i.test(d))
    .sort((a, b) => (/ODBC Driver 18/i.test(a) ? 0 : /ODBC Driver 17/i.test(a) ? 1 : 2) - (/ODBC Driver 18/i.test(b) ? 0 : /ODBC Driver 17/i.test(b) ? 1 : 2));
}

(async () => {
  const cands = drivers().map((d) =>
    `Driver={${d}};Server=${SERVER};Database=${DATABASE};Trusted_Connection=yes;Encrypt=yes;TrustServerCertificate=yes;Connection Timeout=5;`
  );
  let conn = null;
  for (const c of cands) {
    try { conn = await sql.promises.open(c); break; } catch (e) {}
  }
  if (!conn) { console.error('NO CONNECTION'); process.exit(1); }

  // 1. Normalisasi role lama -> User
  await conn.promises.query(`UPDATE dbo.Users SET Role = 'User' WHERE Role IN ('Geologist', 'Management')`);
  console.log('Roles normalized (Geologist/Management -> User).');

  // 2. Pastikan akun demo 'admin' ada
  const adminRes = await conn.promises.query(`SELECT COUNT(*) AS n FROM dbo.Users WHERE Username = 'admin'`);
  if (adminRes.first[0].n === 0) {
    await conn.promises.query(`INSERT INTO dbo.Users (Username, PasswordHash, FullName, Role) VALUES ('admin', 'admin123', 'Chief Administrator', 'Admin')`);
    console.log('Seeded admin.');
  }

  // 3. Pastikan akun demo 'user' ada (gabungan geologist)
  const userRes = await conn.promises.query(`SELECT COUNT(*) AS n FROM dbo.Users WHERE Username = 'user'`);
  if (userRes.first[0].n === 0) {
    await conn.promises.query(`INSERT INTO dbo.Users (Username, PasswordHash, FullName, Role) VALUES ('user', 'user123', 'Exploration User', 'User')`);
    console.log('Seeded user.');
  } else {
    await conn.promises.query(`UPDATE dbo.Users SET Role = 'User' WHERE Username = 'user'`);
  }

  const res = await conn.promises.query('SELECT UserID, Username, FullName, Role FROM dbo.Users ORDER BY UserID');
  console.log(JSON.stringify(res.first, null, 2));
  process.exit(0);
})();
