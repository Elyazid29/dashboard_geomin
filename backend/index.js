require('dotenv').config();
const { execFileSync, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const sql = require('msnodesqlv8');

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'geomin_antigravity_jwt_super_secret_key_2026';

// Batas wilayah kerja IUP Antam (Kalimantan, Sulawesi, Maluku Utara) untuk validasi koordinat.
const INDONESIA_BOUNDS = { minLat: -12, maxLat: 8, minLon: 94, maxLon: 142 };

// Normalisasi angka aman: null/undefined/'' -> fallback (bukan 0 paksa).
const toNum = (value, fallback = 0) => {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
};

app.use(cors());
app.use(express.json());

// Raw uploads directory
const RAW_DIR = path.resolve(__dirname, '..', 'raw');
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
const SERVER = process.env.DB_SERVER || 'DESKTOP-JC2RL8F\\SQLEXPRESS';
const DATABASE = process.env.DB_DATABASE || 'geomin';
const DRIVER_REGISTRY_PATHS = [
    'HKLM\\SOFTWARE\\ODBC\\ODBCINST.INI\\ODBC Drivers',
    'HKLM\\SOFTWARE\\WOW6432Node\\ODBC\\ODBCINST.INI\\ODBC Drivers'
];

let activeConnection = null;
let lastConnectionError = null;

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
    let candidates;
    try {
        candidates = getConnectionCandidates();
    } catch (error) {
        lastConnectionError = error;
        console.error(`❌ Gagal memeriksa driver ODBC: ${error.message}`);
        return;
    }

    if (candidates.length === 0) {
        lastConnectionError = new Error('Tidak ada ODBC Driver 17/18 atau SQL Server yang terdaftar.');
        console.error(`❌ ${lastConnectionError.message}`);
        return;
    }

    for (const connectionString of candidates) {
        try {
            activeConnection = await sql.promises.open(connectionString);
            lastConnectionError = null;
            console.log(`✅ Terhubung ke database ${DATABASE} via Windows Authentication.`);
            return;
        } catch (error) {
            lastConnectionError = error;
        }
    }
    console.error('❌ Semua driver ODBC gagal terhubung ke SQL Server.');
}

connectWithRetry();

// ==============================================================================
// AUTO-MIGRASI MODEL ROLE (2 role: Admin & User)
// Menormalkan role lama (Geologist/Management) -> User dan memastikan akun demo.
// ==============================================================================
async function ensureRoleModel() {
    for (let attempt = 0; attempt < 10; attempt++) {
        if (activeConnection) break;
        await new Promise((r) => setTimeout(r, 1000));
    }
    if (!activeConnection) return;
    try {
        await runQuery(`UPDATE dbo.Users SET Role = 'User' WHERE Role IN ('Geologist', 'Management')`);
        const admin = await runQuery(`SELECT COUNT(*) AS n FROM dbo.Users WHERE Username = 'admin'`);
        if (admin.first[0].n === 0) {
            await runQuery(`INSERT INTO dbo.Users (Username, PasswordHash, FullName, Role) VALUES ('admin', 'admin123', 'Chief Administrator', 'Admin')`);
        }
        const userAcc = await runQuery(`SELECT COUNT(*) AS n FROM dbo.Users WHERE Username = 'user'`);
        if (userAcc.first[0].n === 0) {
            await runQuery(`INSERT INTO dbo.Users (Username, PasswordHash, FullName, Role) VALUES ('user', 'user123', 'Exploration User', 'User')`);
        } else {
            await runQuery(`UPDATE dbo.Users SET Role = 'User' WHERE Username = 'user'`);
        }
        console.log('✅ Auto-migrasi role selesai (Admin & User).');
    } catch (err) {
        console.error('⚠️ Auto-migrasi role gagal:', err.message);
    }
}
ensureRoleModel();

// Helper to execute SQL queries
async function runQuery(queryString, params = []) {
    if (!activeConnection) {
        await connectWithRetry();
    }
    if (!activeConnection) {
        throw new Error(`Koneksi database tidak tersedia: ${lastConnectionError ? lastConnectionError.message : 'Unknown'}`);
    }
    try {
        if (params.length > 0) {
            return await activeConnection.promises.query(queryString, params);
        }
        return await activeConnection.promises.query(queryString);
    } catch (err) {
        // Reset on network/fatal disconnect
        if (/connection|network|communication/i.test(err.message)) {
            activeConnection = null;
        }
        throw err;
    }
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
// 1. AUTHENTICATION ENDPOINTS
// ==============================================================================

// POST /api/auth/login
app.post('/api/auth/login', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ success: false, message: 'Username dan password wajib diisi.' });
    }

    try {
        const result = await runQuery(`SELECT * FROM dbo.Users WHERE Username = ?`, [username.trim()]);
        const users = result.first || [];
        if (users.length === 0) {
            return res.status(401).json({ success: false, message: 'Username atau password salah.' });
        }

        const user = users[0];
        // Support bcrypt or direct comparison for seeds
        let isMatch = (password === user.PasswordHash);
        if (!isMatch && user.PasswordHash.startsWith('$2')) {
            isMatch = await bcrypt.compare(password, user.PasswordHash);
        }

        if (!isMatch) {
            return res.status(401).json({ success: false, message: 'Username atau password salah.' });
        }

        const tokenPayload = {
            userId: user.UserID,
            username: user.Username,
            fullName: user.FullName,
            role: user.Role
        };

        const token = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: '24h' });

        res.json({
            success: true,
            message: `Selamat datang, ${user.FullName}!`,
            token,
            user: tokenPayload
        });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ success: false, message: 'Gagal melakukan login.', error: err.message });
    }
});

// GET /api/auth/me
app.get('/api/auth/me', authenticateToken, (req, res) => {
    res.json({
        success: true,
        user: req.user
    });
});

// GET /api/auth/users (Admin only)
app.get('/api/auth/users', authenticateToken, requireRole('Admin'), async (req, res) => {
    try {
        const result = await runQuery(`SELECT UserID, Username, FullName, Role, CreatedAt FROM dbo.Users ORDER BY UserID`);
        res.json({ success: true, data: result.first });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Gagal mengambil data user.', error: err.message });
    }
});

// ==============================================================================
// 2. FILE UPLOAD & MANUAL DATA ENTRY ENDPOINTS
// ==============================================================================

// POST /api/upload (Admin & User - Import file dan pemrosesan otomatis)
app.post('/api/upload', authenticateToken, requireRole('Admin', 'User'), upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, message: 'Tidak ada file yang diunggah.' });
    }

    const autoProcess = req.query.autoProcess === 'true' || req.body.autoProcess === 'true' || req.body.autoProcess === true;

    if (!autoProcess) {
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
    console.log(`🚀 [Auto-ETL] Mengeksekusi pipeline setelah upload '${req.file.originalname}': ${scriptPath}`);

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

        res.json({
            success: true,
            message: `Titik bor ${bhid} (${commodity}) berhasil disimpan ke database.`,
            data: { bhid, project, commodity, x_utm, y_utm, z_elev, total_depth, latitude: lat, longitude: long }
        });
    } catch (err) {
        console.error('Manual entry error:', err);
        res.status(500).json({ success: false, message: 'Gagal menyimpan data manual.', error: err.message });
    }
});

// ==============================================================================
// 3. ETL PIPELINE SYNC TRIGGER
// ==============================================================================

// POST /api/sync-etl (Admin & User)
app.post('/api/sync-etl', authenticateToken, requireRole('Admin', 'User'), (req, res) => {
    const scriptPath = path.resolve(__dirname, '..', 'script', 'main_pipeline.py');
    console.log(`🚀 Menjalankan Pipeline ETL: ${scriptPath}`);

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
            res.json({
                success: true,
                message: 'Seluruh Pipeline ETL selesai dengan sukses!',
                logs: output
            });
        } else {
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
app.get('/api/projects', async (req, res) => {
    try {
        const result = await runQuery(`
            SELECT 
                PROJECT AS code,
                Komoditas AS commodity,
                COUNT(*) AS totalHoles,
                ROUND(SUM(Total_Depth), 2) AS totalDepth,
                ROUND(AVG(Total_Depth), 2) AS avgDepth,
                MIN(Latitude) AS minLat,
                MAX(Latitude) AS maxLat,
                MIN(Longitude) AS minLon,
                MAX(Longitude) AS maxLon
            FROM dbo.vw_Unified_Map_Geomin
            GROUP BY PROJECT, Komoditas
            ORDER BY Komoditas DESC, PROJECT ASC
        `);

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
        res.status(500).json({ success: false, message: 'Gagal mengambil data proyek.', error: err.message });
    }
});

// GET /api/files (Katalog berkas CSV & Excel yang ada di dalam sistem)
app.get('/api/files', (req, res) => {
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
        res.status(500).json({ success: false, message: 'Gagal mengambil daftar file.', error: err.message });
    }
});

// GET /api/resume-dashboard (Widget Gauge Chart RKAB Plan vs Actual, dinamis per proyek dari Dim_Plan_Tahunan)
// GET /api/resume-dashboard (Widget Gauge Chart RKAB Plan vs Actual, dinamis per proyek & agregasi komoditas)
app.get('/api/resume-dashboard', async (req, res) => {
    let { project } = req.query;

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
        // Query semua proyek dari vw_Resume_Dashboard SQL Server
        const queryRes = await runQuery(`
            SELECT 
                Tahun,
                PROJECT,
                Komoditas,
                Total_Realisasi_Meter,
                Total_Realisasi_Titik,
                Target_Meter_Bor,
                Target_Jumlah_Titik,
                Progress_Meter_Pct,
                Progress_Titik_Pct
            FROM dbo.vw_Resume_Dashboard
            ORDER BY Total_Realisasi_Meter DESC
        `);

        const allRows = queryRes.first || [];

        // Hitung total gabungan seluruh proyek yang terdaftar (Bukan nilai statis)
        const totalActualMeter = Math.round(allRows.reduce((sum, r) => sum + (Number(r.Total_Realisasi_Meter) || 0), 0) * 100) / 100;
        const totalTargetMeter = Math.round(allRows.reduce((sum, r) => sum + (Number(r.Target_Meter_Bor) || 0), 0) * 100) / 100;
        const totalActualPoints = allRows.reduce((sum, r) => sum + (Number(r.Total_Realisasi_Titik) || 0), 0);
        const totalTargetPoints = allRows.reduce((sum, r) => sum + (Number(r.Target_Jumlah_Titik) || 0), 0);

        const totalProgressMeterPct = totalTargetMeter > 0 ? Math.round((totalActualMeter / totalTargetMeter) * 10000) / 100 : 0;
        const totalProgressPointsPct = totalTargetPoints > 0 ? Math.round((totalActualPoints / totalTargetPoints) * 10000) / 100 : 0;

        // Breakdown Komoditas (Nikel vs Bauksit)
        const commodityMap = {
            'Nikel': { commodity: 'Nikel', actualMeter: 0, targetMeter: 0, actualPoints: 0, targetPoints: 0, color: '#0284c7' },
            'Bauksit': { commodity: 'Bauksit', actualMeter: 0, targetMeter: 0, actualPoints: 0, targetPoints: 0, color: '#ea580c' }
        };

        allRows.forEach(r => {
            const kom = (r.Komoditas || 'Nikel').toLowerCase().includes('bauk') ? 'Bauksit' : 'Nikel';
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
            return res.status(404).json({
                success: false,
                message: `Proyek '${project}' tidak ditemukan di tabel target.`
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
        res.status(500).json({ success: false, message: 'Gagal mengambil data resume RKAB.', error: err.message });
    }
});

// GET /api/geology-zones (Daftar Zonasi Litologi/Mineralogi Geologi & Statistik)
app.get('/api/geology-zones', async (req, res) => {
    try {
        const result = await runQuery(`
            SELECT 
                Komoditas AS commodity,
                Ore_Zone AS zone,
                COUNT(*) AS totalHoles,
                ROUND(AVG(Kadar_Utama), 2) AS avgGrade,
                ROUND(MIN(Kadar_Utama), 2) AS minGrade,
                ROUND(MAX(Kadar_Utama), 2) AS maxGrade,
                ROUND(SUM(Total_Depth), 2) AS totalDepth
            FROM dbo.vw_Unified_Map_Geomin
            GROUP BY Komoditas, Ore_Zone
            ORDER BY Komoditas DESC, totalHoles DESC
        `);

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
        res.status(500).json({ success: false, message: 'Gagal mengambil data zona geologi.', error: err.message });
    }
});

// GET /api/qc-matrix (Matriks QA/QC Kelengkapan Data per BHID dengan Ore_Zone & Filter Cut-off Grade)
app.get('/api/qc-matrix', async (req, res) => {
    let { project, minGrade, maxGrade, oreZone } = req.query;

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
                COALESCE(m.Kadar_Utama, 0.0) AS Kadar_Utama
            FROM dbo.vw_QC_Kelengkapan_Data qc
            LEFT JOIN dbo.vw_Unified_Map_Geomin m ON qc.BHID = m.BHID
            WHERE 1=1
        `;
        const params = [];

        if (project && project.toUpperCase() !== 'ALL') {
            query += ` AND qc.PROJECT = ?`;
            params.push(project.trim());
        }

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
        res.status(500).json({ success: false, message: 'Gagal mengambil matriks QA/QC.', error: err.message });
    }
});

// GET /api/map-data (Spatial drillholes map data dengan Collar, Geologi, Dens, MC, Sample_Site persis Power BI)
app.get('/api/map-data', async (req, res) => {
    let { project, minGrade, maxGrade, oreZone } = req.query;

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

        if (project && project.toUpperCase() !== 'ALL') {
            query += ` AND m.PROJECT = ?`;
            params.push(project.trim());
        }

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
        console.error(`❌ Query /api/map-data gagal: ${err.message}`);
        res.status(500).json({ success: false, message: 'Gagal mengambil data peta dari database.', error: err.message });
    }
});

// GET /api/data-health (Diagnostik kualitas data: koordinat, proyek, komoditas, kelengkapan QC)
app.get('/api/data-health', async (req, res) => {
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

        const health = {
            totalHoles: toNum(head.Total_Holes),
            missingCoordinates: toNum(head.Missing_Coord),
            outOfBoundsCoordinates: toNum(head.Out_Of_Bounds),
            missingProject: toNum(orphanRow.Missing_Project),
            missingCommodity: toNum(orphanRow.Missing_Commodity),
            totalQcRows: toNum(qcRow.Total_QC),
            emptyQcRows: toNum(qcRow.Empty_QC)
        };
        health.isHealthy =
            health.missingCoordinates === 0 &&
            health.outOfBoundsCoordinates === 0 &&
            health.missingProject === 0 &&
            health.missingCommodity === 0;

        res.json({ success: true, health });
    } catch (err) {
        console.error('Error /api/data-health:', err);
        res.status(500).json({ success: false, message: 'Gagal mengambil status kesehatan data.', error: err.message });
    }
});

// GET /api/iup-geojson (IUP Boundary Layer)
app.get('/api/iup-geojson', (req, res) => {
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
        res.status(500).json({ success: false, message: 'Gagal membaca GeoJSON batas IUP.', error: err.message });
    }
});

// GET /api/embed-token (Power BI Embedded Configuration)
app.get('/api/embed-token', (req, res) => {
    const embedUrl = process.env.POWERBI_EMBED_URL || 'https://app.powerbi.com/view?r=eyJrIjoiMDFlMGEwNmEtYmNiZS00NjJkLTk2MTEtNzY0NzdmODAxNTg3IiwidCI6IjQ5NzA4NzgyLTAyN2QtNDExYy04Y2E3LWVkMjU5YjRlNzM4MSIsImMiOjEwfQ%3D%3D';
    res.json({
        success: true,
        embedUrl,
        reportId: 'RKAB-2026-Geomin-Report',
        accessToken: 'dummy_embed_token_for_iframe_or_pbi_client',
        expiration: new Date(Date.now() + 3600 * 1000).toISOString()
    });
});

app.listen(PORT, () => {
    console.log(`🚀 Server Backend Enterprise berjalan di http://localhost:${PORT}`);
});