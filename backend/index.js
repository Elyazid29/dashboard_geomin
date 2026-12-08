require('dotenv').config();
const { execFileSync, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const sql = require('msnodesqlv8');

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'change_me_in_production';
const ALLOWED_ORIGINS = (process.env.FRONTEND_ORIGIN || 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

// Izinkan juga akses lokal lewat 127.0.0.1, ::1, atau IP LAN (mis. 192.168.x.x)
// supaya membuka web dari alamat Network tidak diblokir CORS.
const isPrivateHost = (host) => {
    if (!host) return false;
    if (['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) return true;
    if (/^10\./.test(host)) return true;
    if (/^192\.168\./.test(host)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
    return false;
};

const isAllowedOrigin = (origin) => {
    if (!origin) return true;
    if (ALLOWED_ORIGINS.includes(origin)) return true;
    try {
        const u = new URL(origin);
        return u.protocol === 'http:' && isPrivateHost(u.hostname);
    } catch {
        return false;
    }
};
const QUERY_TIMEOUT_MS = Number(process.env.QUERY_TIMEOUT_MS || 60000);
const POWERBI_ENABLED = String(process.env.POWERBI_ENABLED || '').toLowerCase() === 'true'
    && Boolean(process.env.POWERBI_EMBED_URL);
const LOGS_DIR = path.resolve(__dirname, '..', 'logs');
const BACKUP_DIR = path.resolve(__dirname, '..', 'backup');

const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

function loginKey(req) {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const username = String(req.body?.username || '').trim().toLowerCase();
    return username ? `${ip}:${username}` : ip;
}

function getLoginRecord(req) {
    const key = loginKey(req);
    const now = Date.now();
    const rec = loginAttempts.get(key) || { count: 0, resetAt: now + LOGIN_WINDOW_MS };
    if (now > rec.resetAt) {
        rec.count = 0;
        rec.resetAt = now + LOGIN_WINDOW_MS;
    }
    return { key, rec, now };
}

// Hanya memeriksa kuota. Penambahan hitungan dilakukan saat login GAGAL,
// supaya login yang berhasil tidak pernah menghabiskan kuota.
function loginRateLimit(req, res, next) {
    const { key, rec, now } = getLoginRecord(req);
    loginAttempts.set(key, rec);
    if (rec.count >= LOGIN_MAX_ATTEMPTS) {
        const retry = Math.max(1, Math.ceil((rec.resetAt - now) / 1000));
        res.set('Retry-After', String(retry));
        return res.status(429).json({
            success: false,
            message: `Terlalu banyak percobaan login. Coba lagi dalam ${retry} detik.`
        });
    }
    next();
}

function noteLoginFailure(req) {
    const { key, rec } = getLoginRecord(req);
    rec.count += 1;
    loginAttempts.set(key, rec);
}

function resetLoginFailures(req) {
    loginAttempts.delete(loginKey(req));
}

// Batas wilayah kerja IUP Antam (Kalimantan, Sulawesi, Maluku Utara) untuk validasi koordinat.
const INDONESIA_BOUNDS = { minLat: -12, maxLat: 8, minLon: 94, maxLon: 142 };

// Normalisasi angka aman: null/undefined/'' -> fallback (bukan 0 paksa).
const toNum = (value, fallback = 0) => {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
};

// Filter periode: terima tanggal YYYY-MM-DD saja, tolak format lain.
const dateParam = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const d = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : null;
};

const dateWhere = (alias, from, to, params) => {
    let sql = '';
    if (from) {
        sql += ` AND ${alias}.TanggalMulai >= ?`;
        params.push(from);
    }
    if (to) {
        sql += ` AND ${alias}.TanggalMulai <= ?`;
        params.push(to);
    }
    return sql;
};

const isoDate = (value) => {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'string') return value.slice(0, 10);
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null;
};

app.use(cors({
    origin: (origin, callback) => {
        // Izinkan request tanpa Origin (health check/server-side), origin resmi, dan host lokal.
        if (isAllowedOrigin(origin)) return callback(null, true);
        return callback(null, false);
    },
    credentials: true
}));
app.use(express.json());

// Log request ringan untuk diagnosa login/UI. Tidak mencatat token/password.
app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
    }
    const started = Date.now();
    res.on('finish', () => {
        const ua = String(req.headers['user-agent'] || '-').slice(0, 90);
        const line = `${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - started}ms origin=${req.headers.origin || '-'} auth=${req.headers.authorization ? 'yes' : 'no'} ua=${ua}\n`;
        fs.appendFile(path.join(LOGS_DIR, 'requests.log'), line, () => {});
    });
    next();
});

// Cache ringan untuk endpoint dashboard yang query SQL-nya berat.
// TTL pendek: navigator bolak-balik langsung cepat, tapi ETL/manual entry
// langsung membatalkan cache supaya data tidak basi.
const DASHBOARD_CACHE_TTL_MS = Number(process.env.DASHBOARD_CACHE_TTL_MS || 30000);
const dashboardCache = new Map();
const CACHED_GET_PATHS = new Set([
    '/api/projects',
    '/api/date-range',
    '/api/resume-dashboard',
    '/api/qc-matrix',
    '/api/map-data'
]);

function clearDashboardCache() {
    dashboardCache.clear();
}

function requestToken(req) {
    const authHeader = req.headers['authorization'];
    return authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
}

app.use((req, res, next) => {
    if (req.method !== 'GET' || !CACHED_GET_PATHS.has(req.path)) return next();

    const token = requestToken(req);
    // Cache hanya boleh dipakai token yang masih valid. Token berbeda
    // menghasilkan cache berbeda supaya hak akses proyek tidak bocor.
    if (token) {
        try {
            jwt.verify(token, JWT_SECRET);
        } catch {
            return next();
        }
    }
    const tokenKey = token
        ? crypto.createHash('sha1').update(token).digest('hex')
        : 'anonymous';
    const key = `${req.originalUrl}|${tokenKey}`;
    const hit = dashboardCache.get(key);
    if (hit && Date.now() - hit.at < DASHBOARD_CACHE_TTL_MS) {
        res.set('X-Dashboard-Cache', 'HIT');
        return res.json(hit.body);
    }

    const originalJson = res.json.bind(res);
    res.json = (body) => {
        if (res.statusCode === 200 && body && body.success !== false) {
            dashboardCache.set(key, { at: Date.now(), body });
        }
        return originalJson(body);
    };
    next();
});

// Raw uploads directory
const RAW_DIR = process.env.RAW_FOLDER
    ? path.resolve(process.env.RAW_FOLDER)
    : path.resolve(__dirname, '..', 'raw');
if (!fs.existsSync(RAW_DIR)) {
    fs.mkdirSync(RAW_DIR, { recursive: true });
}

// Multer Storage Configuration
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, RAW_DIR);
    },
    filename: (req, file, cb) => {
        const timestamp = Date.now();
        const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        cb(null, `${timestamp}_${safeName}`);
    }
});
const upload = multer({
    storage,
    limits: { fileSize: 100 * 1024 * 1024 } // 100MB
});

// Database connection configuration
const SERVER = process.env.DB_SERVER || 'localhost\\SQLEXPRESS';
const DATABASE = process.env.DB_DATABASE || 'geomin';
const DRIVER_REGISTRY_PATHS = [
    'HKLM\\SOFTWARE\\ODBC\\ODBCINST.INI\\ODBC Drivers',
    'HKLM\\SOFTWARE\\WOW6432Node\\ODBC\\ODBCINST.INI\\ODBC Drivers'
];

let activeConnection = null;
let lastConnectionError = null;
let connectingPromise = null;
let queryQueue = Promise.resolve();

function getInstalledOdbcDrivers() {
    if (process.platform !== 'win32') return ['SQL Server'];
    const drivers = new Set();
    for (const registryPath of DRIVER_REGISTRY_PATHS) {
        try {
            const output = execFileSync('reg.exe', ['query', registryPath], {
                encoding: 'utf8',
                windowsHide: true,
                stdio: ['ignore', 'pipe', 'ignore']
            });
            for (const line of output.split(/\r?\n/)) {
                const match = line.match(/^\s{2,}(.+?)\s+REG_SZ\s+Installed\s*$/i);
                if (match) drivers.add(match[1].trim());
            }
        } catch (error) {}
    }
    return [...drivers];
}

function getConnectionCandidates() {
    const installedDrivers = getInstalledOdbcDrivers();
    const supportedDrivers = installedDrivers
        .filter((driver) => /(?:ODBC Driver (?:17|18) for SQL Server|^SQL Server$)/i.test(driver))
        .sort((left, right) => {
            const priority = (driver) => /ODBC Driver 18/i.test(driver) ? 0 : /ODBC Driver 17/i.test(driver) ? 1 : 2;
            return priority(left) - priority(right);
        });

    return supportedDrivers.map((driver) =>
        `Driver={${driver}};Server=${SERVER};Database=${DATABASE};Trusted_Connection=yes;Encrypt=yes;TrustServerCertificate=yes;Connection Timeout=5;`
    );
}

async function connectWithRetry() {
    // Hanya satu koneksi aktif. Request bersamaan menunggu promise yang sama.
    if (activeConnection) return;
    if (connectingPromise) return connectingPromise;

    connectingPromise = (async () => {
        let candidates;
        try {
            candidates = getConnectionCandidates();
        } catch (error) {
            lastConnectionError = error;
            console.error(`âŒ Gagal memeriksa driver ODBC: ${error.message}`);
            return;
        }

        if (candidates.length === 0) {
            lastConnectionError = new Error('Tidak ada ODBC Driver 17/18 atau SQL Server yang terdaftar.');
            console.error(`âŒ ${lastConnectionError.message}`);
            return;
        }

        for (const connectionString of candidates) {
            try {
                activeConnection = await sql.promises.open(connectionString);
                lastConnectionError = null;
                console.log(`âœ… Terhubung ke database ${DATABASE} via Windows Authentication.`);
                return;
            } catch (error) {
                lastConnectionError = error;
            }
        }
        console.error('âŒ Semua driver ODBC gagal terhubung ke SQL Server.');
    })();

    try {
        await connectingPromise;
    } finally {
        connectingPromise = null;
    }
}

connectWithRetry();

// ==============================================================================
// AUTO-MIGRASI KEAMANAN: role, hash password, hak akses proyek, audit log.
// ==============================================================================
async function ensureRoleModel() {
    for (let attempt = 0; attempt < 10; attempt++) {
        if (activeConnection) break;
        await new Promise((r) => setTimeout(r, 1000));
    }
    if (!activeConnection) return;
    try {
        await runQuery(`DELETE FROM dbo.Users WHERE Username IN ('geologist', 'management')`);

        // Kolom tambahan, idempoten.
        await runQuery(`IF COL_LENGTH('dbo.Users', 'AllowedProjects') IS NULL ALTER TABLE dbo.Users ADD AllowedProjects NVARCHAR(200) NULL`);
        await runQuery(`IF COL_LENGTH('dbo.Users', 'IsActive') IS NULL ALTER TABLE dbo.Users ADD IsActive BIT NOT NULL CONSTRAINT DF_Users_IsActive DEFAULT 1`);
        await runQuery(`IF COL_LENGTH('dbo.Users', 'LastLoginAt') IS NULL ALTER TABLE dbo.Users ADD LastLoginAt DATETIME2 NULL`);

        // Audit log untuk login, upload, ETL, user management, dan backup.
        await runQuery(`
            IF OBJECT_ID('dbo.Audit_Log', 'U') IS NULL
            CREATE TABLE dbo.Audit_Log (
                LogID INT IDENTITY(1,1) PRIMARY KEY,
                Username NVARCHAR(100) NULL,
                Action NVARCHAR(50) NOT NULL,
                Detail NVARCHAR(1000) NULL,
                IP NVARCHAR(64) NULL,
                CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Audit_Log_CreatedAt DEFAULT SYSUTCDATETIME()
            )
        `);

        const adminHash = bcrypt.hashSync('admin123', 10);
        const userHash = bcrypt.hashSync('user123', 10);

        const admin = await runQuery(`SELECT COUNT(*) AS n FROM dbo.Users WHERE Username = 'admin'`);
        if (admin.first[0].n === 0) {
            await runQuery(`INSERT INTO dbo.Users (Username, PasswordHash, FullName, Role, AllowedProjects, IsActive) VALUES ('admin', ?, 'Chief Administrator', 'Admin', NULL, 1)`, [adminHash]);
        }
        const userAcc = await runQuery(`SELECT COUNT(*) AS n FROM dbo.Users WHERE Username = 'user'`);
        if (userAcc.first[0].n === 0) {
            await runQuery(`INSERT INTO dbo.Users (Username, PasswordHash, FullName, Role, AllowedProjects, IsActive) VALUES ('user', ?, 'Exploration User', 'User', NULL, 1)`, [userHash]);
        } else {
            await runQuery(`UPDATE dbo.Users SET Role = 'User' WHERE Username = 'user'`);
        }

        // Hash semua password plain text lama. Login tetap bisa memakai bcrypt.
        const plain = await runQuery(`SELECT UserID, PasswordHash FROM dbo.Users WHERE PasswordHash IS NOT NULL AND PasswordHash NOT LIKE '$2%'`);
        for (const row of plain.first || []) {
            const hashed = await bcrypt.hash(String(row.PasswordHash), 10);
            await runQuery(`UPDATE dbo.Users SET PasswordHash = ? WHERE UserID = ?`, [hashed, row.UserID]);
        }

        console.log('âœ… Model keamanan siap: role, hash password, proyek, audit log.');
    } catch (err) {
        console.error('âš ï¸ Auto-migrasi keamanan gagal:', err.message);
    }
}
ensureRoleModel();

// Helper to execute SQL queries.
// Satu koneksi ODBC tidak boleh menerima dua perintah bersamaan. Semua query
// dan antre. Jangan putus koneksi saat "busy"/timeout: koneksi lama masih
// dipakai query sebelumnya, dan koneksi baru memicu error berantai.
async function runQuery(queryString, params = [], timeoutMs = QUERY_TIMEOUT_MS) {
    const execute = async () => {
        if (!activeConnection) {
            await connectWithRetry();
        }
        if (!activeConnection) {
            throw new Error(`Koneksi database tidak tersedia: ${lastConnectionError ? lastConnectionError.message : 'Unknown'}`);
        }

        // Timeout di sisi driver/SQL Server (detik). Jangan pakai timeoutMs
        // client-side: driver berhenti membaca hasil tapi query server tetap
        // berjalan, sehingga koneksi berikutnya kena "Connection is busy".
        const queryObject = {
            query_str: queryString,
            query_timeout: Math.max(1, Math.ceil(timeoutMs / 1000))
        };

        try {
            return await activeConnection.promises.query(queryObject, params);
        } catch (err) {
            // Putuskan koneksi hanya untuk kegagalan jaringan/fatal.
            if (/communication link failure|08S01|network|connection is closed/i.test(err.message)) {
                activeConnection = null;
            }
            throw err;
        }
    };

    const result = queryQueue.then(execute, execute);
    queryQueue = result.then(() => undefined, () => undefined);
    return result;
}

// Authentication Middleware
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) {
        return res.status(401).json({ success: false, message: 'Akses ditolak: Token autentikasi tidak ditemukan.' });
    }

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            console.warn('[AUTH] jwt.verify gagal:', err.message, '| tokenLen=', (token||'').length, '| prefix=', (token||'').slice(0,20));
            return res.status(403).json({ success: false, message: 'Sesi berakhir atau token tidak valid.' });
        }
        req.user = user;
        next();
    });
}

// Role Authorization Middleware
function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: `Akses ditolak: Membutuhkan salah satu role: [${roles.join(', ')}]. Role Anda saat ini: ${req.user ? req.user.role : 'None'}`
            });
        }
        next();
    };
}

// ==============================================================================
// HELPER: HAK AKSES PROYEK & AUDIT LOG
// ==============================================================================
function normalizeAllowedProjects(value) {
    if (value === null || value === undefined) return null;
    const parts = (Array.isArray(value) ? value : String(value).split(','))
        .map((item) => String(item).trim().toUpperCase())
        .filter(Boolean);
    return parts.length > 0 ? Array.from(new Set(parts)) : null;
}

function serializeAllowedProjects(value) {
    const list = normalizeAllowedProjects(value);
    return list ? list.join(',') : null;
}

function allowedProjectList(user) {
    if (!user) return null;
    if (user.role === 'Admin') return null;
    const list = normalizeAllowedProjects(user.allowedProjects);
    return list && list.length > 0 ? list : null;
}

function isProjectAllowed(user, code) {
    if (!code || String(code).toUpperCase() === 'ALL') return true;
    const allowed = allowedProjectList(user);
    return !allowed || allowed.includes(String(code).toUpperCase());
}

function projectScopeSql(alias, user, params) {
    const allowed = allowedProjectList(user);
    if (!allowed) return '';
    params.push(...allowed);
    return ` AND ${alias}.PROJECT IN (${allowed.map(() => '?').join(',')})`;
}

async function writeAudit(req, action, detail = null) {
    try {
        await runQuery(
            `INSERT INTO dbo.Audit_Log (Username, Action, Detail, IP) VALUES (?, ?, ?, ?)`,
            [
                req?.user?.username || req?.body?.username || null,
                String(action).slice(0, 50),
                detail ? String(detail).slice(0, 1000) : null,
                (req?.ip || req?.socket?.remoteAddress || null)
            ]
        );
    } catch (err) {
        console.warn('Audit log gagal:', err.message);
    }
}

function readJsonFile(filePath) {
    try {
        if (!fs.existsSync(filePath)) return null;
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
        return null;
    }
}

// ==============================================================================
// 1. AUTHENTICATION ENDPOINTS
// ==============================================================================

// POST /api/auth/login
app.post('/api/auth/login', loginRateLimit, async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ success: false, message: 'Username dan password wajib diisi.' });
    }

    try {
        const result = await runQuery(`SELECT * FROM dbo.Users WHERE Username = ?`, [username.trim()]);
        const users = result.first || [];
        if (users.length === 0) {
            noteLoginFailure(req);
            return res.status(401).json({ success: false, message: 'Username atau password salah.' });
        }

        const user = users[0];
        if (user.IsActive === false || user.IsActive === 0) {
            await writeAudit(req, 'LOGIN_DENIED', `Akun nonaktif: ${user.Username}`);
            return res.status(403).json({ success: false, message: 'Akun ini dinonaktifkan. Hubungi Admin.' });
        }

        // Dukung bcrypt. Password plain text lama otomatis di-hash saat login sukses.
        let isMatch = false;
        if (String(user.PasswordHash || '').startsWith('$2')) {
            isMatch = await bcrypt.compare(password, user.PasswordHash);
        } else {
            isMatch = password === user.PasswordHash;
        }

        if (!isMatch) {
            noteLoginFailure(req);
            await writeAudit(req, 'LOGIN_FAILED', `Password salah untuk: ${user.Username}`);
            return res.status(401).json({ success: false, message: 'Username atau password salah.' });
        }

        // Login berhasil: bersihkan kuota gagal untuk IP+username ini.
        resetLoginFailures(req);

        if (!String(user.PasswordHash || '').startsWith('$2')) {
            const hashed = await bcrypt.hash(password, 10);
            await runQuery(`UPDATE dbo.Users SET PasswordHash = ? WHERE UserID = ?`, [hashed, user.UserID]);
        }

        await runQuery(`UPDATE dbo.Users SET LastLoginAt = SYSUTCDATETIME() WHERE UserID = ?`, [user.UserID]);

        const tokenPayload = {
            userId: user.UserID,
            username: user.Username,
            fullName: user.FullName,
            role: user.Role,
            allowedProjects: normalizeAllowedProjects(user.AllowedProjects)
        };

        const token = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: '24h' });
        await writeAudit(req, 'LOGIN_SUCCESS', `Login berhasil: ${user.Username}`);

        res.json({
            success: true,
            message: `Selamat datang, ${user.FullName}!`,
            token,
            user: tokenPayload
        });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ success: false, message: 'Gagal melakukan login.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/auth/me
app.get('/api/auth/me', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    try {
        console.log('[AUTH] /api/auth/me ok user=', req.user?.username, 'id=', req.user?.userId);
        const result = await runQuery(
            `SELECT UserID, Username, FullName, Role, AllowedProjects, IsActive FROM dbo.Users WHERE UserID = ?`,
            [req.user.userId]
        );
        const user = (result.first || [])[0];
        if (!user) {
            return res.status(401).json({ success: false, message: 'Sesi tidak valid.' });
        }
        if (user.IsActive === false || user.IsActive === 0) {
            return res.status(403).json({ success: false, message: 'Akun ini dinonaktifkan.' });
        }
        res.json({
            success: true,
            user: {
                userId: user.UserID,
                username: user.Username,
                fullName: user.FullName,
                role: user.Role,
                allowedProjects: normalizeAllowedProjects(user.AllowedProjects)
            }
        });
    } catch (err) {
        console.error('Error /api/auth/me:', err);
        res.status(500).json({ success: false, message: 'Gagal mengambil data sesi.', error: 'INTERNAL_ERROR' });
    }
});

// POST /api/auth/change-password (semua user login)
app.post('/api/auth/change-password', authenticateToken, async (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    if (!oldPassword || !newPassword) {
        return res.status(400).json({ success: false, message: 'Password lama dan password baru wajib diisi.' });
    }
    if (String(newPassword).length < 6) {
        return res.status(400).json({ success: false, message: 'Password baru minimal 6 karakter.' });
    }

    try {
        const result = await runQuery(`SELECT UserID, PasswordHash FROM dbo.Users WHERE UserID = ?`, [req.user.userId]);
        const user = (result.first || [])[0];
        if (!user) return res.status(404).json({ success: false, message: 'User tidak ditemukan.' });

        const hash = String(user.PasswordHash || '');
        const isMatch = hash.startsWith('$2')
            ? await bcrypt.compare(oldPassword, hash)
            : oldPassword === hash;
        if (!isMatch) {
            await writeAudit(req, 'PASSWORD_CHANGE_FAILED', 'Password lama salah.');
            return res.status(400).json({ success: false, message: 'Password lama salah.' });
        }

        const newHash = await bcrypt.hash(newPassword, 10);
        await runQuery(`UPDATE dbo.Users SET PasswordHash = ? WHERE UserID = ?`, [newHash, user.UserID]);
        await writeAudit(req, 'PASSWORD_CHANGE', 'Password diubah sendiri.');
        res.json({ success: true, message: 'Password berhasil diubah.' });
    } catch (err) {
        console.error('Error /api/auth/change-password:', err);
        res.status(500).json({ success: false, message: 'Gagal mengubah password.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/auth/users (Admin only)
app.get('/api/auth/users', authenticateToken, requireRole('Admin'), async (req, res) => {
    try {
        const result = await runQuery(`
            SELECT UserID, Username, FullName, Role, AllowedProjects, IsActive, LastLoginAt, CreatedAt
            FROM dbo.Users
            ORDER BY UserID
        `);
        const data = (result.first || []).map((u) => ({
            ...u,
            AllowedProjects: normalizeAllowedProjects(u.AllowedProjects)
        }));
        res.json({ success: true, data });
    } catch (err) {
        console.error('Error /api/auth/users:', err);
        res.status(500).json({ success: false, message: 'Gagal mengambil data user.', error: 'INTERNAL_ERROR' });
    }
});

// POST /api/auth/users (Admin only)
app.post('/api/auth/users', authenticateToken, requireRole('Admin'), async (req, res) => {
    const { username, password, fullName, role = 'User', allowedProjects, isActive = true } = req.body || {};
    if (!username || !password || !fullName) {
        return res.status(400).json({ success: false, message: 'Username, password, dan nama lengkap wajib diisi.' });
    }
    if (String(password).length < 6) {
        return res.status(400).json({ success: false, message: 'Password minimal 6 karakter.' });
    }
    if (!['Admin', 'User'].includes(role)) {
        return res.status(400).json({ success: false, message: 'Role harus Admin atau User.' });
    }

    try {
        const exists = await runQuery(`SELECT COUNT(*) AS n FROM dbo.Users WHERE Username = ?`, [username.trim()]);
        if (exists.first[0].n > 0) {
            return res.status(409).json({ success: false, message: 'Username sudah dipakai.' });
        }
        const hash = await bcrypt.hash(password, 10);
        await runQuery(
            `INSERT INTO dbo.Users (Username, PasswordHash, FullName, Role, AllowedProjects, IsActive)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
                username.trim(),
                hash,
                fullName.trim(),
                role,
                serializeAllowedProjects(allowedProjects),
                isActive === false || isActive === 0 ? 0 : 1
            ]
        );
        await writeAudit(req, 'USER_CREATE', `Membuat user ${username.trim()} (${role}).`);
        res.json({ success: true, message: `User ${username.trim()} berhasil dibuat.` });
    } catch (err) {
        console.error('Error POST /api/auth/users:', err);
        res.status(500).json({ success: false, message: 'Gagal membuat user.', error: 'INTERNAL_ERROR' });
    }
});

// PATCH /api/auth/users/:id (Admin only)
app.patch('/api/auth/users/:id', authenticateToken, requireRole('Admin'), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, message: 'ID user tidak valid.' });
    }

    const { fullName, role, password, allowedProjects, isActive } = req.body || {};
    if (role !== undefined && !['Admin', 'User'].includes(role)) {
        return res.status(400).json({ success: false, message: 'Role harus Admin atau User.' });
    }
    if (password !== undefined && String(password).length < 6) {
        return res.status(400).json({ success: false, message: 'Password minimal 6 karakter.' });
    }
    if (id === Number(req.user.userId)) {
        if (role !== undefined && role !== 'Admin') {
            return res.status(400).json({ success: false, message: 'Admin tidak bisa menurunkan role dirinya sendiri.' });
        }
        if (isActive === false || isActive === 0) {
            return res.status(400).json({ success: false, message: 'Admin tidak bisa menonaktifkan akunnya sendiri.' });
        }
    }

    try {
        const existing = await runQuery(`SELECT UserID FROM dbo.Users WHERE UserID = ?`, [id]);
        if (!existing.first.length) {
            return res.status(404).json({ success: false, message: 'User tidak ditemukan.' });
        }

        const updates = [];
        const params = [];
        if (fullName !== undefined) {
            updates.push('FullName = ?');
            params.push(String(fullName).trim());
        }
        if (role !== undefined) {
            updates.push('Role = ?');
            params.push(role);
        }
        if (password !== undefined) {
            updates.push('PasswordHash = ?');
            params.push(await bcrypt.hash(String(password), 10));
        }
        if (allowedProjects !== undefined) {
            updates.push('AllowedProjects = ?');
            params.push(serializeAllowedProjects(allowedProjects));
        }
        if (isActive !== undefined) {
            updates.push('IsActive = ?');
            params.push(isActive === false || isActive === 0 ? 0 : 1);
        }
        if (updates.length === 0) {
            return res.status(400).json({ success: false, message: 'Tidak ada perubahan.' });
        }

        params.push(id);
        await runQuery(`UPDATE dbo.Users SET ${updates.join(', ')} WHERE UserID = ?`, params);
        await writeAudit(req, 'USER_UPDATE', `Update user ID ${id}.`);
        res.json({ success: true, message: 'User berhasil diperbarui.' });
    } catch (err) {
        console.error('Error PATCH /api/auth/users:', err);
        res.status(500).json({ success: false, message: 'Gagal memperbarui user.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/audit-log (Admin only)
app.get('/api/audit-log', authenticateToken, requireRole('Admin'), async (req, res) => {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    try {
        const result = await runQuery(`
            SELECT TOP (${limit}) LogID, Username, Action, Detail, IP, CreatedAt
            FROM dbo.Audit_Log
            ORDER BY LogID DESC
        `);
        res.json({ success: true, data: result.first });
    } catch (err) {
        console.error('Error /api/audit-log:', err);
        res.status(500).json({ success: false, message: 'Gagal mengambil audit log.', error: 'INTERNAL_ERROR' });
    }
});

// ==============================================================================
// 2. FILE UPLOAD & MANUAL DATA ENTRY ENDPOINTS
// ==============================================================================

// POST /api/upload (Admin & User - Import file dan pemrosesan otomatis)
app.post('/api/upload', authenticateToken, requireRole('Admin', 'User'), upload.single('file'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, message: 'Tidak ada file yang diunggah.' });
    }

    const autoProcess = req.query.autoProcess === 'true' || req.body.autoProcess === 'true' || req.body.autoProcess === true;

    if (!autoProcess) {
        await writeAudit(req, 'UPLOAD', `Upload file ${req.file.originalname} (tanpa ETL).`);
        return res.json({
            success: true,
            message: `File '${req.file.originalname}' berhasil diunggah ke folder server!`,
            file: {
                filename: req.file.filename,
                originalname: req.file.originalname,
                size: req.file.size,
                path: req.file.path
            }
        });
    }

    // Jalankan pipeline ETL otomatis jika diminta
    const scriptPath = path.resolve(__dirname, '..', 'script', 'main_pipeline.py');
    console.log(`ðŸš€ [Auto-ETL] Mengeksekusi pipeline setelah upload '${req.file.originalname}': ${scriptPath}`);

    const processInstance = spawn('python', [scriptPath], {
        cwd: path.dirname(scriptPath)
    });

    let output = '';
    let errorOutput = '';

    processInstance.stdout.on('data', (data) => {
        const text = data.toString();
        output += text;
        console.log(`[Auto-ETL]: ${text.trim()}`);
    });

    processInstance.stderr.on('data', (data) => {
        const text = data.toString();
        errorOutput += text;
        console.error(`[Auto-ETL Err]: ${text.trim()}`);
    });

    processInstance.on('close', (code) => {
        if (code === 0) {
            clearDashboardCache();
            writeAudit(req, 'UPLOAD_ETL', `Upload + ETL sukses: ${req.file.originalname}.`);
            res.json({
                success: true,
                message: `File '${req.file.originalname}' berhasil diunggah dan seluruh Pipeline ETL sukses diproses!`,
                file: {
                    filename: req.file.filename,
                    originalname: req.file.originalname,
                    size: req.file.size
                },
                logs: output
            });
        } else {
            writeAudit(req, 'UPLOAD_ETL_FAILED', `Upload + ETL gagal (kode ${code}): ${req.file.originalname}.`);
            res.status(500).json({
                success: false,
                message: `File diunggah namun proses ETL otomatis keluar dengan kode ${code}.`,
                error: errorOutput || output,
                logs: output
            });
        }
    });
});

// POST /api/manual-entry (Admin & User)
app.post('/api/manual-entry', authenticateToken, requireRole('Admin', 'User'), async (req, res) => {
    const { bhid, project, commodity, x_utm, y_utm, z_elev, total_depth, epsg = 32751 } = req.body;

    if (!bhid || !commodity || x_utm === undefined || y_utm === undefined) {
        return res.status(400).json({ success: false, message: 'BHID, Komoditas, XCollar, dan YCollar wajib diisi.' });
    }

    // Convert UTM to Lat/Long using Python helper execution
    let lat = 0.0, long = 0.0;
    try {
        const pyScript = `from pyproj import Transformer; t = Transformer.from_crs("epsg:${epsg}", "epsg:4326", always_xy=True); lon, lat = t.transform(${float(x_utm)}, ${float(y_utm)}); print(f"{lat},{lon}")`;
        const out = execFileSync('python', ['-c', pyScript], { encoding: 'utf8', windowsHide: true });
        const [outLat, outLon] = out.trim().split(',');
        lat = parseFloat(outLat);
        long = parseFloat(outLon);
    } catch (pyErr) {
        console.warn('Gagal konversi koordinat via pyproj, gunakan estimasi fallback:', pyErr.message);
    }

    try {
        const isNickel = commodity.toUpperCase() === 'NIKEL';
        if (isNickel) {
            await runQuery(`
                MERGE dbo.Dim_Header_Nikel AS target
                USING (SELECT ? AS BHID) AS source
                ON (target.BHID = source.BHID)
                WHEN MATCHED THEN
                    UPDATE SET 
                        PROJECT = ?, Komoditas = 'Nikel', XCollar = ?, YCollar = ?, ZCollar = ?, 
                        Total_Depth = ?, Latitude = ?, Longitude = ?
                WHEN NOT MATCHED THEN
                    INSERT (BHID, PROJECT, Komoditas, XCollar, YCollar, ZCollar, Total_Depth, Latitude, Longitude)
                    VALUES (?, ?, 'Nikel', ?, ?, ?, ?, ?, ?);
            `, [
                bhid,
                project || 'MAR', parseFloat(x_utm), parseFloat(y_utm), parseFloat(z_elev || 0), parseFloat(total_depth || 0), lat, long,
                bhid, project || 'MAR', parseFloat(x_utm), parseFloat(y_utm), parseFloat(z_elev || 0), parseFloat(total_depth || 0), lat, long
            ]);
        } else {
            await runQuery(`
                MERGE dbo.Dim_Header_Bauksit AS target
                USING (SELECT ? AS BHID) AS source
                ON (target.BHID = source.BHID)
                WHEN MATCHED THEN
                    UPDATE SET 
                        PROJECT = ?, Komoditas = 'Bauksit', X_UTM = ?, Y_UTM = ?, Z_ELEV = ?, 
                        Total_Depth = ?, Latitude = ?, Longitude = ?
                WHEN NOT MATCHED THEN
                    INSERT (BHID, PROJECT, Komoditas, X_UTM, Y_UTM, Z_ELEV, Total_Depth, Latitude, Longitude)
                    VALUES (?, ?, 'Bauksit', ?, ?, ?, ?, ?, ?);
            `, [
                bhid,
                project || 'BEI', parseFloat(x_utm), parseFloat(y_utm), parseFloat(z_elev || 0), parseFloat(total_depth || 0), lat, long,
                bhid, project || 'BEI', parseFloat(x_utm), parseFloat(y_utm), parseFloat(z_elev || 0), parseFloat(total_depth || 0), lat, long
            ]);
        }

        clearDashboardCache();
        await writeAudit(req, 'MANUAL_ENTRY', `Simpan titik ${bhid} (${commodity}, proyek ${project || (isNickel ? 'MAR' : 'BEI')}).`);
        res.json({
            success: true,
            message: `Titik bor ${bhid} (${commodity}) berhasil disimpan ke database.`,
            data: { bhid, project, commodity, x_utm, y_utm, z_elev, total_depth, latitude: lat, longitude: long }
        });
    } catch (err) {
        console.error('Manual entry error:', err);
        res.status(500).json({ success: false, message: 'Gagal menyimpan data manual.', error: 'INTERNAL_ERROR' });
    }
});

// ==============================================================================
// 3. ETL PIPELINE SYNC TRIGGER
// ==============================================================================

// POST /api/sync-etl (Admin & User)
app.post('/api/sync-etl', authenticateToken, requireRole('Admin', 'User'), (req, res) => {
    const scriptPath = path.resolve(__dirname, '..', 'script', 'main_pipeline.py');
    console.log(`ðŸš€ Menjalankan Pipeline ETL: ${scriptPath}`);
    writeAudit(req, 'ETL_START', 'Menjalankan master pipeline ETL manual.');

    const processInstance = spawn('python', [scriptPath], {
        cwd: path.dirname(scriptPath)
    });

    let output = '';
    let errorOutput = '';

    processInstance.stdout.on('data', (data) => {
        const text = data.toString();
        output += text;
        console.log(`[ETL]: ${text.trim()}`);
    });

    processInstance.stderr.on('data', (data) => {
        const text = data.toString();
        errorOutput += text;
        console.error(`[ETL Err]: ${text.trim()}`);
    });

    processInstance.on('close', (code) => {
        console.log(`ETL Process exited with code ${code}`);
        if (code === 0) {
            clearDashboardCache();
            writeAudit(req, 'ETL_SUCCESS', 'Master pipeline ETL manual sukses.');
            res.json({
                success: true,
                message: 'Seluruh Pipeline ETL selesai dengan sukses!',
                logs: output
            });
        } else {
            writeAudit(req, 'ETL_FAILED', `Master pipeline ETL gagal (kode ${code}).`);
            res.status(500).json({
                success: false,
                message: `Pipeline ETL gagal dengan kode keluar ${code}.`,
                error: errorOutput || output,
                logs: output
            });
        }
    });
});

// ==============================================================================
// ==============================================================================
// 4. REPORTING, GAUGE & DASHBOARD EMBED DATA ENDPOINTS
// ==============================================================================

// GET /api/projects (Daftar Proyek & Statistik Agregat)
app.get('/api/projects', authenticateToken, async (req, res) => {
    try {
        const params = [];
        const scope = projectScopeSql('m', req.user, params);
        const result = await runQuery(`
            SELECT 
                m.PROJECT AS code,
                m.Komoditas AS commodity,
                COUNT(*) AS totalHoles,
                ROUND(SUM(m.Total_Depth), 2) AS totalDepth,
                ROUND(AVG(m.Total_Depth), 2) AS avgDepth,
                MIN(m.Latitude) AS minLat,
                MAX(m.Latitude) AS maxLat,
                MIN(m.Longitude) AS minLon,
                MAX(m.Longitude) AS maxLon
            FROM dbo.vw_Unified_Map_Geomin m
            WHERE 1=1${scope}
            GROUP BY m.PROJECT, m.Komoditas
            ORDER BY m.Komoditas DESC, m.PROJECT ASC
        `, params);

        const projectMeta = {
            'PML': { name: 'Pomalaa (PML)', location: 'Kolaka, Sulawesi Tenggara', description: 'Tambang Nikel Pomalaa Unit Bisnis Pertambangan Nikel' },
            'KNT': { name: 'Konawe Utara (KNT)', location: 'Konawe Utara, Sulawesi Tenggara', description: 'Tambang Nikel Konawe Utara UBPN Sultra' },
            'MLT': { name: 'Maluku Utara (MLT)', location: 'Halmahera Timur, Maluku Utara', description: 'Tambang Nikel Buli & Marimoi UBPN Malut' },
            'BEI': { name: 'Bauksit Tayan / BEI', location: 'Tayan & Mempawah, Kalimantan Barat', description: 'Proyek Eksplorasi Bauksit BEI UBP Bauksit' }
        };

        const projects = (result.first || []).map(p => {
            const meta = projectMeta[p.code] || { name: p.code, location: 'Indonesia', description: 'Proyek Eksplorasi' };
            return {
                code: p.code,
                name: meta.name,
                location: meta.location,
                description: meta.description,
                commodity: p.commodity,
                totalHoles: p.totalHoles,
                totalDepth: p.totalDepth,
                avgDepth: p.avgDepth,
                bounds: {
                    minLat: p.minLat,
                    maxLat: p.maxLat,
                    minLon: p.minLon,
                    maxLon: p.maxLon
                }
            };
        });

        // Add 'ALL' Summary
        const totalAllHoles = projects.reduce((acc, curr) => acc + curr.totalHoles, 0);
        const totalAllDepth = Math.round(projects.reduce((acc, curr) => acc + curr.totalDepth, 0) * 100) / 100;

        res.json({
            success: true,
            all: {
                code: 'ALL',
                name: 'Semua Proyek (All Sites)',
                location: 'Seluruh Wilayah IUP Indonesia',
                commodity: 'Multi-Commodity (Nikel & Bauksit)',
                totalHoles: totalAllHoles,
                totalDepth: totalAllDepth,
                avgDepth: Math.round((totalAllDepth / (totalAllHoles || 1)) * 100) / 100
            },
            projects
        });
    } catch (err) {
        console.error('Error /api/projects:', err);
        res.status(500).json({ success: false, message: 'Gagal mengambil data proyek.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/files (Katalog berkas CSV & Excel yang ada di dalam sistem)
app.get('/api/files', authenticateToken, (req, res) => {
    try {
        const rawFiles = fs.readdirSync(RAW_DIR)
            .filter(f => !f.startsWith('~$') && (f.endsWith('.csv') || f.endsWith('.xlsx') || f.endsWith('.xls')));

        const filesData = rawFiles.map(filename => {
            const fullPath = path.join(RAW_DIR, filename);
            const stats = fs.statSync(fullPath);
            const ext = path.extname(filename).toLowerCase();

            // Categorization
            let category = 'Dataset Geologi';
            let commodity = 'Umum';
            const lower = filename.toLowerCase();

            if (lower.includes('bei') || lower.includes('bx') || lower.includes('bauksit')) {
                commodity = 'Bauksit';
                category = lower.includes('qaqc') ? 'QA/QC Assay Bauksit (BEI)' : 'Master Kompilasi Bauksit (BEI)';
            } else if (lower.includes('pml') || lower.includes('pomalaa')) {
                commodity = 'Nikel';
                category = lower.includes('qaqc') ? 'QA/QC Assay Nikel (Pomalaa/Konut)' : 'Kompilasi Nikel (PML, KNT, MLT)';
            } else if (lower.includes('marimoi') || lower.includes('mar')) {
                commodity = 'Nikel';
                category = 'Kompilasi Nikel (Marimoi Halmahera)';
            } else if (lower.includes('qaqc')) {
                category = 'Data Kontrol Mutu (QA/QC Lab)';
            } else if (lower.includes('compile') || lower.includes('database')) {
                category = 'Master Kompilasi Database';
            }

            // Formatting size
            let sizeFormatted = '';
            if (stats.size >= 1024 * 1024) {
                sizeFormatted = (stats.size / (1024 * 1024)).toFixed(2) + ' MB';
            } else {
                sizeFormatted = (stats.size / 1024).toFixed(1) + ' KB';
            }

            return {
                fileName: filename,
                fileType: ext.replace('.', '').toUpperCase(),
                fileSize: sizeFormatted,
                sizeBytes: stats.size,
                commodity,
                category,
                lastModified: stats.mtime.toLocaleString('id-ID', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                }),
                lastModifiedTimestamp: stats.mtime.getTime(),
                status: 'Tersimpan di Server (Siap Diolah)'
            };
        });

        // Sort by last modified descending
        filesData.sort((a, b) => b.lastModifiedTimestamp - a.lastModifiedTimestamp);

        res.json({
            success: true,
            total: filesData.length,
            data: filesData
        });
    } catch (err) {
        console.error('Error /api/files:', err);
        res.status(500).json({ success: false, message: 'Gagal mengambil daftar file.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/date-range (Rentang tanggal pemboran yang tersedia untuk filter periode)
app.get('/api/date-range', authenticateToken, async (req, res) => {
    try {
        // Rentang harus mengikuti data yang benar-benar tampil di dashboard (RKAB 2026).
        const params = [];
        const scope = projectScopeSql('m', req.user, params);
        const result = await runQuery(`
            SELECT
                MIN(m.TanggalMulai) AS minDate,
                MAX(m.TanggalMulai) AS maxDate,
                COUNT(m.TanggalMulai) AS totalWithDate
            FROM dbo.vw_Unified_Map_Geomin m
            WHERE m.TanggalMulai IS NOT NULL${scope}
        `, params);
        const row = (result.first || [])[0] || {};
        res.json({
            success: true,
            minDate: isoDate(row.minDate),
            maxDate: isoDate(row.maxDate),
            totalWithDate: Number(row.totalWithDate) || 0
        });
    } catch (err) {
        console.error('Error /api/date-range:', err);
        res.status(500).json({ success: false, message: 'Gagal mengambil rentang tanggal.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/resume-dashboard (Widget Gauge Chart RKAB Plan vs Actual, dinamis per proyek dari Dim_Plan_Tahunan)
// GET /api/resume-dashboard (Widget Gauge Chart RKAB Plan vs Actual, dinamis per proyek & agregasi komoditas)
app.get('/api/resume-dashboard', authenticateToken, async (req, res) => {
    let { project } = req.query;
    if (project && project.toUpperCase() !== 'ALL' && !isProjectAllowed(req.user, project)) {
        return res.status(403).json({ success: false, message: 'Anda tidak punya akses ke proyek ini.' });
    }
    const from = dateParam(req.query.from);
    const to = dateParam(req.query.to);

    if (project) {
        const pUpper = project.trim().toUpperCase();
        if (pUpper === 'PMI') project = 'PML';
        if (pUpper === 'MIT' || pUpper === 'MAR') project = 'MLT';
    }

    const projectMeta = {
        'PML': { name: 'Pomalaa (PML)', commodity: 'Nikel', color: '#0ea5e9' },
        'KNT': { name: 'Konawe Utara (KNT)', commodity: 'Nikel', color: '#0284c7' },
        'MLT': { name: 'Maluku Utara (MLT)', commodity: 'Nikel', color: '#38bdf8' },
        'BEI': { name: 'Bauksit Tayan / BEI', commodity: 'Bauksit', color: '#ea580c' }
    };

    try {
        // Sama seperti vw_Resume_Dashboard, tapi realisasi bisa dibatasi periode tanggal.
        // Target RKAB tahunan tetap utuh; hanya realisasi yang dipotong periode.
        const params = [];
        let resumeQuery = `
            WITH Realisasi AS (
                SELECT
                    PROJECT,
                    MAX(Komoditas) AS Komoditas,
                    COUNT(DISTINCT BHID) AS Total_Realisasi_Titik,
                    ROUND(SUM(Total_Depth), 2) AS Total_Realisasi_Meter
                FROM dbo.vw_Unified_Map_Geomin m
                WHERE Flag_RKAB = 1
        `;
        resumeQuery += projectScopeSql('m', req.user, params);
        resumeQuery += dateWhere('m', from, to, params);
        resumeQuery += `
                GROUP BY PROJECT
            ), Rencana AS (
                SELECT Tahun, PROJECT, Komoditas, Target_Meter_Bor, Target_Jumlah_Titik
                FROM dbo.Dim_Plan_Tahunan p
                WHERE PROJECT <> 'ALL' AND PROJECT NOT IN ('PMI', 'MIT')
        `;
        resumeQuery += projectScopeSql('p', req.user, params);
        resumeQuery += `
            )
            SELECT
                ISNULL(p.Tahun, 2026) AS Tahun,
                COALESCE(r.PROJECT, p.PROJECT) AS PROJECT,
                COALESCE(r.Komoditas, p.Komoditas) AS Komoditas,
                ISNULL(r.Total_Realisasi_Meter, 0) AS Total_Realisasi_Meter,
                ISNULL(r.Total_Realisasi_Titik, 0) AS Total_Realisasi_Titik,
                ISNULL(p.Target_Meter_Bor, 0) AS Target_Meter_Bor,
                ISNULL(p.Target_Jumlah_Titik, 0) AS Target_Jumlah_Titik,
                ROUND((ISNULL(r.Total_Realisasi_Meter, 0) / NULLIF(p.Target_Meter_Bor, 0)) * 100, 2) AS Progress_Meter_Pct,
                ROUND((CAST(ISNULL(r.Total_Realisasi_Titik, 0) AS FLOAT) / NULLIF(p.Target_Jumlah_Titik, 0)) * 100, 2) AS Progress_Titik_Pct
            FROM Rencana p
            FULL OUTER JOIN Realisasi r ON p.PROJECT = r.PROJECT
            ORDER BY Total_Realisasi_Meter DESC
        `;
        const queryRes = await runQuery(resumeQuery, params);

        const allRows = queryRes.first || [];

        // Hitung total gabungan seluruh proyek yang terdaftar (Bukan nilai statis)
        const totalActualMeter = Math.round(allRows.reduce((sum, r) => sum + (Number(r.Total_Realisasi_Meter) || 0), 0) * 100) / 100;
        const totalTargetMeter = Math.round(allRows.reduce((sum, r) => sum + (Number(r.Target_Meter_Bor) || 0), 0) * 100) / 100;
        const totalActualPoints = allRows.reduce((sum, r) => sum + (Number(r.Total_Realisasi_Titik) || 0), 0);
        const totalTargetPoints = allRows.reduce((sum, r) => sum + (Number(r.Target_Jumlah_Titik) || 0), 0);

        const totalProgressMeterPct = totalTargetMeter > 0 ? Math.round((totalActualMeter / totalTargetMeter) * 10000) / 100 : 0;
        const totalProgressPointsPct = totalTargetPoints > 0 ? Math.round((totalActualPoints / totalTargetPoints) * 10000) / 100 : 0;

        // Breakdown Komoditas (Nikel, Bauksit, Emas)
        const commodityMap = {
            'Nikel': { commodity: 'Nikel', actualMeter: 0, targetMeter: 0, actualPoints: 0, targetPoints: 0, color: '#0284c7' },
            'Bauksit': { commodity: 'Bauksit', actualMeter: 0, targetMeter: 0, actualPoints: 0, targetPoints: 0, color: '#ea580c' },
            'Emas': { commodity: 'Emas', actualMeter: 0, targetMeter: 0, actualPoints: 0, targetPoints: 0, color: '#eab308' }
        };

        allRows.forEach(r => {
            const rawKom = String(r.Komoditas || 'Nikel').toLowerCase();
            const kom = rawKom.includes('bauk') ? 'Bauksit' : rawKom.includes('emas') || rawKom.includes('gold') ? 'Emas' : 'Nikel';
            if (!commodityMap[kom]) commodityMap[kom] = { commodity: kom, actualMeter: 0, targetMeter: 0, actualPoints: 0, targetPoints: 0, color: '#64748b' };
            commodityMap[kom].actualMeter += Number(r.Total_Realisasi_Meter) || 0;
            commodityMap[kom].targetMeter += Number(r.Target_Meter_Bor) || 0;
            commodityMap[kom].actualPoints += Number(r.Total_Realisasi_Titik) || 0;
            commodityMap[kom].targetPoints += Number(r.Target_Jumlah_Titik) || 0;
        });

        const byCommodity = Object.values(commodityMap).map(c => {
            const actual = Math.round(c.actualMeter * 100) / 100;
            const target = Math.round(c.targetMeter * 100) / 100;
            const sharePct = totalActualMeter > 0 ? Math.round((actual / totalActualMeter) * 10000) / 100 : 0;
            const progressPct = target > 0 ? Math.round((actual / target) * 10000) / 100 : 0;
            return {
                commodity: c.commodity,
                actualMeter: actual,
                targetMeter: target,
                actualPoints: c.actualPoints,
                targetPoints: c.targetPoints,
                sharePct,
                progressPct,
                color: c.color
            };
        });

        // Breakdown per Proyek
        const byProject = allRows.map(r => {
            const meta = projectMeta[r.PROJECT] || { name: `Proyek ${r.PROJECT}`, commodity: r.Komoditas, color: '#64748b' };
            const actual = Number(r.Total_Realisasi_Meter) || 0;
            const target = Number(r.Target_Meter_Bor) || 0;
            const sharePct = totalActualMeter > 0 ? Math.round((actual / totalActualMeter) * 10000) / 100 : 0;
            return {
                code: r.PROJECT,
                name: meta.name,
                commodity: r.Komoditas,
                actualMeter: actual,
                targetMeter: target,
                actualPoints: Number(r.Total_Realisasi_Titik) || 0,
                targetPoints: Number(r.Target_Jumlah_Titik) || 0,
                progressPct: Number(r.Progress_Meter_Pct) || (target > 0 ? Math.round((actual / target) * 10000) / 100 : 0),
                sharePct,
                color: meta.color
            };
        });

        // 1. Kasus Filter 'ALL' / 'Semua Proyek'
        if (!project || project.toUpperCase() === 'ALL') {
            return res.json({
                success: true,
                project: 'ALL',
                projectName: 'Total RKAB Nasional 2026',
                data: {
                    Tahun: 2026,
                    Total_Realisasi_Meter: totalActualMeter,
                    Total_Realisasi_Titik: totalActualPoints,
                    Target_Meter_Bor: totalTargetMeter,
                    Target_Jumlah_Titik: totalTargetPoints,
                    Progress_Meter_Pct: totalProgressMeterPct,
                    Progress_Titik_Pct: totalProgressPointsPct,
                    projectName: 'Total RKAB Nasional 2026'
                },
                breakdown: {
                    byCommodity,
                    byProject
                }
            });
        }

        // 2. Kasus Filter Proyek Spesifik (PML, KNT, MLT, BEI)
        const targetProj = project.trim().toUpperCase();
        const pRow = allRows.find(r => String(r.PROJECT || '').trim().toUpperCase() === targetProj);
        const meta = projectMeta[targetProj] || { name: `Proyek ${targetProj}`, commodity: 'Umum' };

        if (!pRow) {
            // Proyek ada di data eksplorasi tapi belum punya target RKAB.
            const actualRow = allRows.find(r => String(r.PROJECT || '').trim().toUpperCase() === targetProj);
            const actualMeter = 0;
            const actualPoints = 0;
            // fallback: hitung realisasi langsung dari peta
            let realMeter = 0, realPoints = 0, realKom = meta.commodity || 'Umum';
            try {
                const q = await runQuery(`
                    SELECT TOP 1 MAX(Komoditas) AS Komoditas, COUNT(DISTINCT BHID) AS Titik, ROUND(SUM(Total_Depth),2) AS Meter
                    FROM dbo.vw_Unified_Map_Geomin WHERE UPPER(PROJECT)=?`, [targetProj]);
                const rr = (q.first || [])[0];
                if (rr) { realPoints = Number(rr.Titik)||0; realMeter = Number(rr.Meter)||0; realKom = rr.Komoditas || realKom; }
            } catch (_) {}
            return res.json({
                success: true,
                project: targetProj,
                projectName: meta.name,
                data: {
                    Tahun: 2026,
                    PROJECT: targetProj,
                    Komoditas: realKom,
                    Total_Realisasi_Meter: realMeter,
                    Total_Realisasi_Titik: realPoints,
                    Target_Meter_Bor: 0,
                    Target_Jumlah_Titik: 0,
                    Progress_Meter_Pct: 0,
                    Progress_Titik_Pct: 0,
                    projectName: meta.name
                },
                warning: `Proyek '${targetProj}' belum memiliki target RKAB.`
            });
        }

        const projActualMeter = Number(pRow.Total_Realisasi_Meter) || 0;
        const projTargetMeter = Number(pRow.Target_Meter_Bor) || 0;
        const projActualPoints = Number(pRow.Total_Realisasi_Titik) || 0;
        const projTargetPoints = Number(pRow.Target_Jumlah_Titik) || 0;
        const projProgressMeterPct = projTargetMeter > 0 ? Math.round((projActualMeter / projTargetMeter) * 10000) / 100 : 0;
        const projProgressPointsPct = projTargetPoints > 0 ? Math.round((projActualPoints / projTargetPoints) * 10000) / 100 : 0;

        res.json({
            success: true,
            project: targetProj,
            projectName: meta.name,
            data: {
                Tahun: pRow.Tahun || 2026,
                PROJECT: targetProj,
                Komoditas: pRow.Komoditas,
                Total_Realisasi_Meter: projActualMeter,
                Total_Realisasi_Titik: projActualPoints,
                Target_Meter_Bor: projTargetMeter,
                Target_Jumlah_Titik: projTargetPoints,
                Progress_Meter_Pct: projProgressMeterPct,
                Progress_Titik_Pct: projProgressPointsPct,
                projectName: meta.name
            },
            breakdown: {
                byCommodity,
                byProject
            }
        });
    } catch (err) {
        console.error('Error /api/resume-dashboard:', err);
        res.status(500).json({ success: false, message: 'Gagal mengambil data resume RKAB.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/geology-zones (Daftar Zonasi Litologi/Mineralogi Geologi & Statistik)
app.get('/api/geology-zones', authenticateToken, async (req, res) => {
    try {
        const params = [];
        const scope = projectScopeSql('m', req.user, params);
        const result = await runQuery(`
            SELECT 
                m.Komoditas AS commodity,
                m.Ore_Zone AS zone,
                COUNT(*) AS totalHoles,
                ROUND(AVG(m.Kadar_Utama), 2) AS avgGrade,
                ROUND(MIN(m.Kadar_Utama), 2) AS minGrade,
                ROUND(MAX(m.Kadar_Utama), 2) AS maxGrade,
                ROUND(SUM(m.Total_Depth), 2) AS totalDepth
            FROM dbo.vw_Unified_Map_Geomin m
            WHERE 1=1${scope}
            GROUP BY m.Komoditas, m.Ore_Zone
            ORDER BY m.Komoditas DESC, totalHoles DESC
        `, params);

        const zonePalette = {
            'Saprolite (High Grade)': { color: '#f97316', description: 'Zona bijih nikel kadar tinggi (High Grade Saprolite)' },
            'Limonite (Low Grade)': { color: '#2563eb', description: 'Zona nikel laterit kadar menengah/rendah (Limonite)' },
            'Waste / Overburden': { color: '#64748b', description: 'Lapisan penutup tanah pucuk / non-ekonomis' },
            'Concretion Bauxite': { color: '#ea580c', description: 'Zona konkresi bauksit terkayakan (High Al2O3)' },
            'Overburden (Soil)': { color: '#eab308', description: 'Tanah penutup bauksit laterit' },
            'Bedrock / Clay': { color: '#475569', description: 'Batuan dasar lempung alas pemboran' }
        };

        const data = (result.first || []).map(r => {
            const meta = zonePalette[r.zone] || { color: '#10b981', description: 'Zona Litologi' };
            return {
                zone: r.zone,
                commodity: r.commodity,
                totalHoles: r.totalHoles,
                avgGrade: r.avgGrade,
                minGrade: r.minGrade,
                maxGrade: r.maxGrade,
                totalDepth: r.totalDepth,
                color: meta.color,
                description: meta.description
            };
        });

        res.json({ success: true, total: data.length, data });
    } catch (err) {
        console.error('Error /api/geology-zones:', err);
        res.status(500).json({ success: false, message: 'Gagal mengambil data zona geologi.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/qc-matrix (Matriks QA/QC Kelengkapan Data per BHID dengan Ore_Zone & Filter Cut-off Grade)
app.get('/api/qc-matrix', authenticateToken, async (req, res) => {
    let { project, minGrade, maxGrade, oreZone } = req.query;
    const from = dateParam(req.query.from);
    const to = dateParam(req.query.to);

    if (project && project.toUpperCase() !== 'ALL' && !isProjectAllowed(req.user, project)) {
        return res.status(403).json({ success: false, message: 'Anda tidak punya akses ke proyek ini.' });
    }

    if (project) {
        const pUpper = project.trim().toUpperCase();
        if (pUpper === 'PMI') project = 'PML';
        if (pUpper === 'MIT') project = 'MLT';
    }

    try {
        let query = `
            SELECT 
                qc.BHID,
                qc.PROJECT,
                qc.Komoditas,
                qc.Total_Depth,
                qc.Total_Sample,
                qc.Ni_Count,
                qc.Fe_Count,
                qc.SiO2_Count,
                qc.MgO_Count,
                qc.Co_Count,
                qc.Al2O3_Count,
                qc.R_SiO2_Count,
                qc.Status_QC,
                COALESCE(m.Ore_Zone, 'Waste / Overburden') AS Ore_Zone,
                m.Kadar_Utama
            FROM dbo.vw_QC_Kelengkapan_Data qc
            LEFT JOIN dbo.vw_Unified_Map_Geomin m ON qc.BHID = m.BHID
            WHERE 1=1
        `;
        const params = [];

        query += projectScopeSql('qc', req.user, params);

        if (project && project.toUpperCase() !== 'ALL') {
            query += ` AND qc.PROJECT = ?`;
            params.push(project.trim());
        }

        query += dateWhere('qc', from, to, params);

        if (minGrade !== undefined && minGrade !== '' && !isNaN(parseFloat(minGrade))) {
            query += ` AND m.Kadar_Utama >= ?`;
            params.push(parseFloat(minGrade));
        }

        if (maxGrade !== undefined && maxGrade !== '' && !isNaN(parseFloat(maxGrade))) {
            query += ` AND m.Kadar_Utama <= ?`;
            params.push(parseFloat(maxGrade));
        }

        if (oreZone && oreZone.toUpperCase() !== 'ALL') {
            query += ` AND m.Ore_Zone = ?`;
            params.push(oreZone.trim());
        }

        query += ` ORDER BY qc.Komoditas DESC, qc.BHID ASC`;

        const result = await runQuery(query, params);

        res.json({
            success: true,
            projectFilter: project || 'ALL',
            total: result.first.length,
            data: result.first
        });
    } catch (err) {
        console.error('Error /api/qc-matrix:', err);
        res.status(500).json({ success: false, message: 'Gagal mengambil matriks QA/QC.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/map-data (Spatial drillholes map data dengan Collar, Geologi, Dens, MC, Sample_Site persis Power BI)
app.get('/api/map-data', authenticateToken, async (req, res) => {
    let { project, minGrade, maxGrade, oreZone } = req.query;
    const from = dateParam(req.query.from);
    const to = dateParam(req.query.to);

    if (project && project.toUpperCase() !== 'ALL' && !isProjectAllowed(req.user, project)) {
        return res.status(403).json({ success: false, message: 'Anda tidak punya akses ke proyek ini.' });
    }

    if (project) {
        const pUpper = project.trim().toUpperCase();
        if (pUpper === 'PMI') project = 'PML';
        if (pUpper === 'MIT') project = 'MLT';
    }

    try {
        let query = `
            SELECT 
                m.Komoditas, 
                m.Komoditas AS Geologi,
                m.PROJECT, 
                m.BHID, 
                m.Latitude, 
                m.Longitude, 
                ROUND(m.Total_Depth, 2) AS Collar,
                ROUND(m.Total_Depth, 2) AS Total_Depth, 
                m.Kadar_Utama, 
                m.Ore_Zone,
                ROUND(COALESCE(n.ZCollar, b.Z_ELEV, 0), 2) AS Elevation,
                ROUND(an.AvgDens, 2) AS Dens,
                ROUND(an.AvgMC, 2) AS MC,
                COALESCE(an.SampleCount, ab.SampleCount, qc.Total_Sample, 0) AS Sample_Site,
                qc.Ni_Count,
                qc.Fe_Count,
                qc.Al2O3_Count,
                qc.R_SiO2_Count
            FROM dbo.vw_Unified_Map_Geomin m
            LEFT JOIN dbo.Dim_Header_Nikel n ON m.BHID = n.BHID
            LEFT JOIN dbo.Dim_Header_Bauksit b ON m.BHID = b.BHID
            LEFT JOIN dbo.vw_QC_Kelengkapan_Data qc ON m.BHID = qc.BHID
            LEFT JOIN (
                SELECT BHID, AVG(CAST(Dens AS FLOAT)) as AvgDens, AVG(CAST(MC AS FLOAT)) as AvgMC, COUNT(*) as SampleCount
                FROM dbo.Fact_Assay_Nikel
                GROUP BY BHID
            ) an ON m.BHID = an.BHID
            LEFT JOIN (
                SELECT BHID, COUNT(*) as SampleCount
                FROM dbo.Fact_Assay_Bauksit
                GROUP BY BHID
            ) ab ON m.BHID = ab.BHID
            WHERE 1=1
        `;
        const params = [];

        query += projectScopeSql('m', req.user, params);

        if (project && project.toUpperCase() !== 'ALL') {
            query += ` AND m.PROJECT = ?`;
            params.push(project.trim());
        }

        query += dateWhere('m', from, to, params);

        if (minGrade !== undefined && minGrade !== '' && !isNaN(parseFloat(minGrade))) {
            query += ` AND m.Kadar_Utama >= ?`;
            params.push(parseFloat(minGrade));
        }

        if (maxGrade !== undefined && maxGrade !== '' && !isNaN(parseFloat(maxGrade))) {
            query += ` AND m.Kadar_Utama <= ?`;
            params.push(parseFloat(maxGrade));
        }

        if (oreZone && oreZone.toUpperCase() !== 'ALL') {
            query += ` AND m.Ore_Zone = ?`;
            params.push(oreZone.trim());
        }

        const result = await runQuery(query, params);

        // Validasi & normalisasi koordinat agar data NULL/rusak tidak jadi titik (0,0) di laut.
        const rows = result.first || [];
        const data = rows.map((h) => {
            const lat = h.Latitude === null || h.Latitude === undefined || h.Latitude === '' ? NaN : Number(h.Latitude);
            const lon = h.Longitude === null || h.Longitude === undefined || h.Longitude === '' ? NaN : Number(h.Longitude);
            const inBounds =
                Number.isFinite(lat) && Number.isFinite(lon) &&
                lat >= INDONESIA_BOUNDS.minLat && lat <= INDONESIA_BOUNDS.maxLat &&
                lon >= INDONESIA_BOUNDS.minLon && lon <= INDONESIA_BOUNDS.maxLon;
            return {
                ...h,
                Latitude: Number.isFinite(lat) ? lat : null,
                Longitude: Number.isFinite(lon) ? lon : null,
                Coord_Valid: inBounds
            };
        });

        const validCount = data.filter((d) => d.Coord_Valid).length;
        const invalidCount = data.length - validCount;

        res.json({
            success: true,
            projectFilter: project || 'ALL',
            total: data.length,
            validCoordinates: validCount,
            invalidCoordinates: invalidCount,
            data
        });
    } catch (err) {
        console.error(`âŒ Query /api/map-data gagal: ${err.message}`);
        res.status(500).json({ success: false, message: 'Gagal mengambil data peta dari database.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/data-health (Diagnostik kualitas data: koordinat, proyek, komoditas, kelengkapan QC)
app.get('/api/data-health', authenticateToken, requireRole('Admin'), async (req, res) => {
    try {
        const result = await runQuery(`
            SELECT
                COUNT(*) AS Total_Holes,
                SUM(CASE WHEN Latitude IS NULL OR Longitude IS NULL THEN 1 ELSE 0 END) AS Missing_Coord,
                SUM(CASE WHEN Latitude < ? OR Latitude > ? OR Longitude < ? OR Longitude > ? THEN 1 ELSE 0 END) AS Out_Of_Bounds
            FROM dbo.vw_Unified_Map_Geomin
        `, [INDONESIA_BOUNDS.minLat, INDONESIA_BOUNDS.maxLat, INDONESIA_BOUNDS.minLon, INDONESIA_BOUNDS.maxLon]);

        const qc = await runQuery(`
            SELECT
                COUNT(*) AS Total_QC,
                SUM(CASE WHEN ISNULL(Ni_Count,0)=0 AND ISNULL(Fe_Count,0)=0 AND ISNULL(SiO2_Count,0)=0
                              AND ISNULL(MgO_Count,0)=0 AND ISNULL(Co_Count,0)=0 AND ISNULL(Al2O3_Count,0)=0
                              AND ISNULL(R_SiO2_Count,0)=0 THEN 1 ELSE 0 END) AS Empty_QC
            FROM dbo.vw_QC_Kelengkapan_Data
        `);

        const head = (result.first && result.first[0]) || {};
        const qcRow = (qc.first && qc.first[0]) || {};

        // Titik tanpa proyek / komoditas terdaftar
        const orphans = await runQuery(`
            SELECT
                SUM(CASE WHEN PROJECT IS NULL OR LTRIM(RTRIM(PROJECT)) = '' THEN 1 ELSE 0 END) AS Missing_Project,
                SUM(CASE WHEN Komoditas IS NULL OR LTRIM(RTRIM(Komoditas)) = '' THEN 1 ELSE 0 END) AS Missing_Commodity
            FROM dbo.vw_Unified_Map_Geomin
        `);
        const orphanRow = (orphans.first && orphans.first[0]) || {};

        const dates = await runQuery(`
            SELECT SUM(CASE WHEN TanggalMulai IS NULL THEN 1 ELSE 0 END) AS Missing_Date
            FROM (
                SELECT TanggalMulai FROM dbo.Dim_Header_Nikel
                WHERE Flag_RKAB = 1 AND Tahun = 2026
                UNION ALL
                SELECT TanggalMulai FROM dbo.Dim_Header_Bauksit
                WHERE (Flag_RKAB = 1 OR Flag_RKAB IS NULL) AND Tahun = 2026
            ) t
        `);
        const dateRow = (dates.first && dates.first[0]) || {};

        const integrity = await runQuery(`
            SELECT
                (SELECT COUNT(*) FROM dbo.Fact_Assay_Nikel
                 WHERE BHID IS NULL OR LTRIM(RTRIM(BHID)) = '') +
                (SELECT COUNT(*) FROM dbo.Fact_Assay_Bauksit
                 WHERE BHID IS NULL OR LTRIM(RTRIM(BHID)) = '') AS Missing_BHID,
                (SELECT COUNT(*) FROM dbo.Dim_Header_Nikel
                 WHERE Flag_RKAB = 1 AND (Tahun IS NULL OR Tahun <> 2026)) +
                (SELECT COUNT(*) FROM dbo.Dim_Header_Bauksit
                 WHERE Flag_RKAB = 1 AND (Tahun IS NULL OR Tahun <> 2026)) AS Flag_Mismatch
        `);
        const integrityRow = (integrity.first && integrity.first[0]) || {};

        const health = {
            totalHoles: toNum(head.Total_Holes),
            missingCoordinates: toNum(head.Missing_Coord),
            outOfBoundsCoordinates: toNum(head.Out_Of_Bounds),
            missingProject: toNum(orphanRow.Missing_Project),
            missingCommodity: toNum(orphanRow.Missing_Commodity),
            totalQcRows: toNum(qcRow.Total_QC),
            emptyQcRows: toNum(qcRow.Empty_QC),
            missingDates: toNum(dateRow.Missing_Date),
            missingAssayBhid: toNum(integrityRow.Missing_BHID),
            flagMismatch: toNum(integrityRow.Flag_Mismatch)
        };
        health.emptyQcPct = health.totalQcRows > 0
            ? Math.round((health.emptyQcRows / health.totalQcRows) * 10000) / 100
            : 0;

        const issues = [];
        if (health.totalHoles === 0) issues.push('Tidak ada titik bor pada view peta.');
        if (health.missingCoordinates > 0) issues.push(`${health.missingCoordinates} titik tanpa koordinat.`);
        if (health.outOfBoundsCoordinates > 0) issues.push(`${health.outOfBoundsCoordinates} titik di luar batas wilayah.`);
        if (health.missingProject > 0) issues.push(`${health.missingProject} titik tanpa proyek.`);
        if (health.missingCommodity > 0) issues.push(`${health.missingCommodity} titik tanpa komoditas.`);
        if (health.emptyQcPct > 20) issues.push(`${health.emptyQcRows} dari ${health.totalQcRows} titik belum punya data QC (${health.emptyQcPct}%).`);
        if (health.missingDates > 0) issues.push(`${health.missingDates} titik RKAB tanpa tanggal bor.`);
        if (health.missingAssayBhid > 0) issues.push(`${health.missingAssayBhid} baris assay tanpa BHID.`);
        if (health.flagMismatch > 0) issues.push(`${health.flagMismatch} titik ditandai RKAB tetapi tahunnya bukan 2026.`);

        health.issues = issues;
        health.isHealthy = issues.length === 0;

        res.json({ success: true, health });
    } catch (err) {
        console.error('Error /api/data-health:', err);
        res.status(500).json({ success: false, message: 'Gagal mengambil status kesehatan data.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/iup-geojson (IUP Boundary Layer)
app.get('/api/iup-geojson', authenticateToken, (req, res) => {
    const jsonPath = path.resolve(__dirname, '..', 'iup', 'IUP_Antam.json');
    if (!fs.existsSync(jsonPath)) {
        return res.status(404).json({ success: false, message: 'File IUP_Antam.json tidak ditemukan.' });
    }

    try {
        const geojsonData = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        res.json({
            success: true,
            data: geojsonData
        });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Gagal membaca GeoJSON batas IUP.', error: 'INTERNAL_ERROR' });
    }
});

// GET /api/embed-token (Power BI Embedded Configuration)
app.get('/api/embed-token', authenticateToken, (req, res) => {
    if (!POWERBI_ENABLED) {
        return res.status(404).json({ success: false, message: 'Power BI tidak diaktifkan pada server ini.' });
    }
    const embedUrl = process.env.POWERBI_EMBED_URL || '';
    res.json({
        success: true,
        embedUrl,
        reportId: 'RKAB-2026-Geomin-Report',
        accessToken: 'dummy_embed_token_for_iframe_or_pbi_client',
        expiration: new Date(Date.now() + 3600 * 1000).toISOString()
    });
});

// GET /api/health (Health check publik untuk monitoring uptime)
app.get('/api/health', async (req, res) => {
    const startedAt = process.uptime();
    let dbOk = false;
    let dbError = null;
    try {
        await runQuery('SELECT 1 AS ok');
        dbOk = true;
    } catch (err) {
        dbError = err.message;
    }

    res.json({
        success: true,
        status: dbOk ? 'ok' : 'degraded',
        database: {
            connected: dbOk,
            server: SERVER,
            name: DATABASE,
            error: dbError
        },
        powerbiEnabled: POWERBI_ENABLED,
        uptimeSeconds: Math.round(startedAt),
        timestamp: new Date().toISOString()
    });
});

// GET /api/config (Konfigurasi tampilan yang aman untuk frontend)
app.get('/api/config', authenticateToken, (req, res) => {
    res.json({
        success: true,
        powerbiEnabled: POWERBI_ENABLED,
        powerbiConfigured: Boolean(process.env.POWERBI_EMBED_URL),
        allowedProjects: allowedProjectList(req.user),
        projects: ['PML', 'KNT', 'MLT', 'BEI'],
        role: req.user.role
    });
});

// POST /api/backup-db (Admin only, backup penuh ke folder backup)
app.post('/api/backup-db', authenticateToken, requireRole('Admin'), async (req, res) => {
    try {
        if (!fs.existsSync(BACKUP_DIR)) {
            fs.mkdirSync(BACKUP_DIR, { recursive: true });
        }
        const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '_');
        const fileName = `${DATABASE}_${stamp}.bak`;
        const backupPath = path.join(BACKUP_DIR, fileName);
        const safeDb = String(DATABASE).replace(/]/g, ']]');
        const safePath = backupPath.replace(/'/g, "''");

        await runQuery(
            `BACKUP DATABASE [${safeDb}] TO DISK = N'${safePath}' WITH INIT, COPY_ONLY`,
            [],
            10 * 60 * 1000
        );

        const stats = fs.existsSync(backupPath) ? fs.statSync(backupPath) : null;
        await writeAudit(req, 'DB_BACKUP', `Backup database ke ${fileName} (${stats ? stats.size : 0} byte).`);

        res.json({
            success: true,
            message: 'Backup database berhasil dibuat.',
            file: {
                name: fileName,
                path: backupPath,
                sizeBytes: stats ? stats.size : 0
            }
        });
    } catch (err) {
        console.error('Error /api/backup-db:', err);
        await writeAudit(req, 'DB_BACKUP_FAILED', err.message);
        res.status(500).json({
            success: false,
            message: 'Backup database gagal. Pastikan service SQL Server punya izin tulis ke folder backup.',
            error: err.message
        });
    }
});

app.listen(PORT, () => {
    console.log(`ðŸš€ Server Backend Enterprise berjalan di http://localhost:${PORT}`);
});


