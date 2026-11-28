import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import type { AppDatabase, UserAccount, UserRole } from './src/types.ts';

dotenv.config();

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'arosmk-db.json');

function hashPassword(password: string, salt?: string): string {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return `${usedSalt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  if (!stored.includes(':')) return password === stored;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function createSeedDatabase(): AppDatabase {
  return {
    users: [],
    schoolProfile: {
      namaSekolah: '',
      namaKepalaSekolah: '',
      nuptk: '',
      npsn: '',
      akreditasi: 'A',
      kurikulum: 'Kurikulum Merdeka',
      kodePos: '',
      alamatSekolah: '',
      telp: '',
      logoDataUrl: '',
    },
    students: [],
    teachers: [],
    subjects: [],
    classRooms: [],
    subjectTeachers: [],
    homeroomTeachers: [],
    journals: [],
    kktpSettings: [],
    grades: [],
    attendance: [],
  };
}

function loadDb(): AppDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const seed = createSeedDatabase();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf-8');
  return JSON.parse(raw) as AppDatabase;
}

function saveDb(db: AppDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
}

function sanitizeDbForClient(db: AppDatabase) {
  return {
    ...db,
    users: db.users.map(({ password: _p, ...rest }) => rest),
  };
}

function isValidGasWebAppUrl(rawUrl: string): boolean {
  try {
    const parsedUrl = new URL(rawUrl.trim());
    return (
      parsedUrl.protocol === 'https:' &&
      (parsedUrl.hostname === 'script.google.com' ||
        parsedUrl.hostname.endsWith('.googleusercontent.com'))
    );
  } catch {
    return false;
  }
}

function formatSyncTime(): string {
  return new Date().toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function pushDatabaseToGas(
  targetUrl: string,
  db: AppDatabase
): Promise<{ ok: boolean; spreadsheetUrl?: string; error?: string }> {
  try {
    const response = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'syncPush',
        data: {
          ...sanitizeDbForClient(db),
          users: db.users.map((u) => ({
            id: u.id,
            username: u.username,
            passwordHash: '[synced-from-server]',
            role: u.role,
            fullName: u.fullName,
            createdAt: u.createdAt,
          })),
        },
      }),
      redirect: 'follow',
    });

    const text = await response.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        error:
          'Respon Google Apps Script bukan JSON. Pastikan Web App di-deploy dengan akses "Anyone" dan kode Code.gs terbaru.',
      };
    }

    if (!parsed.ok) {
      return {
        ok: false,
        error: String(parsed.error || 'Sinkronisasi ditolak oleh Spreadsheet.'),
      };
    }

    return {
      ok: true,
      spreadsheetUrl:
        typeof parsed.spreadsheetUrl === 'string' ? parsed.spreadsheetUrl : undefined,
    };
  } catch {
    return {
      ok: false,
      error:
        'Gagal menghubungi URL Web App Google Apps Script. Periksa koneksi internet dan izin deployment.',
    };
  }
}

function triggerBackgroundGasSync(): void {
  const currentDb = loadDb();
  const targetUrl = (currentDb.schoolProfile.gasWebAppUrl || '').trim();
  if (!targetUrl || !isValidGasWebAppUrl(targetUrl)) return;

  void pushDatabaseToGas(targetUrl, currentDb).then((result) => {
    if (!result.ok) return;
    const latest = loadDb();
    latest.schoolProfile.lastSyncAt = formatSyncTime();
    if (result.spreadsheetUrl) {
      latest.schoolProfile.spreadsheetUrl = result.spreadsheetUrl;
    }
    saveDb(latest);
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Get full application state (without password hashes)
  app.get('/api/state', (_req, res) => {
    const db = loadDb();
    res.json(sanitizeDbForClient(db));
  });

  // Download full database backup as JSON (sanitized without password hashes)
  app.get('/api/backup', (_req, res) => {
    const db = loadDb();
    const sanitized = sanitizeDbForClient(db);
    const now = new Date();
    const dateTag = now.toISOString().slice(0, 10);
    const filename = `Backup_Database_AroSMK_${dateTag}.json`;
    const backupPayload = {
      backupMeta: {
        app: 'AroSMK - Aplikasi Rapor Online SMK',
        exportedAt: now.toISOString(),
        formatVersion: '1.0',
      },
      ...sanitized,
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(JSON.stringify(backupPayload, null, 2));
  });

  // Login endpoint
  app.post('/api/auth/login', (req, res) => {
    const { username, password, role } = req.body as {
      username?: string;
      password?: string;
      role?: UserRole;
    };
    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    const cleanPassword = typeof password === 'string' ? password : '';
    if (!cleanUsername || !cleanPassword) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }
    const db = loadDb();
    if (db.users.length === 0) {
      res.status(401).json({
        error: 'Belum ada akun terdaftar di database. Silakan daftar terlebih dahulu di menu Pengguna Baru.',
      });
      return;
    }
    const found = db.users.find(
      (u) =>
        u.username.trim().toLowerCase() === cleanUsername.toLowerCase() &&
        (!role || u.role === role)
    );
    if (!found || !verifyPassword(cleanPassword, found.password)) {
      res.status(401).json({ error: 'Username atau password tidak sesuai.' });
      return;
    }
    res.json({
      user: {
        id: found.id,
        username: found.username,
        role: found.role,
        fullName: found.fullName,
        loginTime: new Date().toLocaleString('id-ID', {
          timeZone: 'Asia/Jakarta',
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      },
    });
  });

  // Register ("Daftar Baru") endpoint
  app.post('/api/auth/register', (req, res) => {
    const { username, password, role, fullName } = req.body as {
      username?: string;
      password?: string;
      role?: UserRole;
      fullName?: string;
    };
    if (!username?.trim() || !password || !role || !fullName?.trim()) {
      res.status(400).json({ error: 'Semua kolom pendaftaran wajib diisi.' });
      return;
    }
    if (password.length < 4) {
      res.status(400).json({ error: 'Password minimal 4 karakter.' });
      return;
    }
    const db = loadDb();
    const exists = db.users.some(
      (u) => u.username.toLowerCase() === username.trim().toLowerCase()
    );
    if (exists) {
      res.status(409).json({ error: 'Username sudah terdaftar. Gunakan username lain.' });
      return;
    }
    const newUser: UserAccount = {
      id: `usr-${Date.now()}`,
      username: username.trim(),
      password: hashPassword(password),
      role,
      fullName: fullName.trim(),
      createdAt: new Date().toISOString(),
    };
    db.users.push(newUser);
    saveDb(db);
    triggerBackgroundGasSync();
    res.json({
      message: 'Pendaftaran berhasil! Silakan masuk dengan akun baru Anda.',
      user: {
        id: newUser.id,
        username: newUser.username,
        role: newUser.role,
        fullName: newUser.fullName,
      },
    });
  });

  // Sync collection updates cleanly
  app.put('/api/collection/:name', (req, res) => {
    const name = req.params.name as keyof AppDatabase;
    const allowed: (keyof AppDatabase)[] = [
      'schoolProfile',
      'students',
      'teachers',
      'subjects',
      'classRooms',
      'subjectTeachers',
      'homeroomTeachers',
      'journals',
      'kktpSettings',
      'grades',
      'attendance',
    ];
    if (!allowed.includes(name)) {
      res.status(400).json({ error: 'Koleksi data tidak valid.' });
      return;
    }
    const db = loadDb();
    if (name === 'schoolProfile' && req.body.data && typeof req.body.data === 'object') {
      db.schoolProfile = {
        ...db.schoolProfile,
        ...req.body.data,
        gasWebAppUrl:
          req.body.data.gasWebAppUrl !== undefined
            ? req.body.data.gasWebAppUrl
            : db.schoolProfile.gasWebAppUrl,
        spreadsheetUrl:
          req.body.data.spreadsheetUrl !== undefined
            ? req.body.data.spreadsheetUrl
            : db.schoolProfile.spreadsheetUrl,
        lastSyncAt:
          req.body.data.lastSyncAt !== undefined
            ? req.body.data.lastSyncAt
            : db.schoolProfile.lastSyncAt,
      };
    } else {
      (db[name] as unknown) = req.body.data;
    }
    saveDb(db);
    triggerBackgroundGasSync();
    res.json({ ok: true, data: db[name] });
  });

  // Auto-save Google Apps Script Web App URL configuration
  app.put('/api/spreadsheet/config', (req, res) => {
    const { gasWebAppUrl } = req.body as { gasWebAppUrl?: string };
    const cleaned = String(gasWebAppUrl || '').trim();
    if (cleaned && !isValidGasWebAppUrl(cleaned)) {
      res.status(400).json({
        error:
          'URL harus berasal dari deployment Web App Google Apps Script (https://script.google.com/...).',
      });
      return;
    }
    const db = loadDb();
    const changed = (db.schoolProfile.gasWebAppUrl || '') !== cleaned;
    db.schoolProfile.gasWebAppUrl = cleaned;
    if (!cleaned || changed) {
      if (!cleaned) {
        db.schoolProfile.spreadsheetUrl = '';
      }
    }
    saveDb(db);
    res.json({
      ok: true,
      schoolProfile: db.schoolProfile,
      state: sanitizeDbForClient(db),
    });
  });

  // Serve Code.gs & Index.html download or raw text preview
  app.get('/api/gas-files/:filename', (req, res) => {
    const file = req.params.filename;
    if (file !== 'Code.gs' && file !== 'Index.html') {
      res.status(404).json({ error: 'File tidak ditemukan' });
      return;
    }
    const filePath = path.resolve(process.cwd(), file);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'File belum tersedia' });
      return;
    }
    if (req.query.raw === '1') {
      res.type('text/plain; charset=utf-8').send(fs.readFileSync(filePath, 'utf-8'));
      return;
    }
    res.download(filePath, file);
  });

  // Sync database with Google Apps Script Spreadsheet Web App URL
  app.post('/api/spreadsheet/sync', async (req, res) => {
    const { gasWebAppUrl, direction } = req.body as {
      gasWebAppUrl?: string;
      direction?: 'push' | 'pull';
    };

    const db = loadDb();
    const targetUrl = (gasWebAppUrl || db.schoolProfile.gasWebAppUrl || '').trim();
    if (!targetUrl) {
      res.status(400).json({
        error: 'URL Web App Google Apps Script belum diisi.',
      });
      return;
    }

    if (!isValidGasWebAppUrl(targetUrl)) {
      res.status(400).json({
        error:
          'URL harus berasal dari deployment Web App Google Apps Script (https://script.google.com/...).',
      });
      return;
    }

    try {
      const mode = direction === 'pull' ? 'pull' : 'push';
      const nowIso = formatSyncTime();

      if (mode === 'pull') {
        const pullUrl = new URL(targetUrl);
        pullUrl.searchParams.set('action', 'pull');
        const response = await fetch(pullUrl.toString(), { method: 'GET', redirect: 'follow' });
        const text = await response.text();
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(text) as Record<string, unknown>;
        } catch {
          res.status(502).json({
            error:
              'Respon Google Apps Script bukan JSON. Pastikan Web App di-deploy dengan akses "Anyone" dan kode Code.gs terbaru.',
          });
          return;
        }
        if (!parsed.ok) {
          res.status(502).json({ error: String(parsed.error || 'Sinkronisasi ditolak oleh Spreadsheet.') });
          return;
        }
        let pulledSpreadsheetUrl: string | undefined;
        if (parsed.data && typeof parsed.data === 'object') {
          const remote = parsed.data as Partial<AppDatabase> & { spreadsheetUrl?: string };
          pulledSpreadsheetUrl =
            typeof remote.spreadsheetUrl === 'string' ? remote.spreadsheetUrl : undefined;
          if (remote.schoolProfile) {
            db.schoolProfile = { ...db.schoolProfile, ...remote.schoolProfile };
          }
          if (Array.isArray(remote.students)) db.students = remote.students;
          if (Array.isArray(remote.teachers)) db.teachers = remote.teachers;
          if (Array.isArray(remote.subjects)) db.subjects = remote.subjects;
          if (Array.isArray(remote.classRooms)) db.classRooms = remote.classRooms;
          if (Array.isArray(remote.subjectTeachers)) db.subjectTeachers = remote.subjectTeachers;
          if (Array.isArray(remote.homeroomTeachers)) db.homeroomTeachers = remote.homeroomTeachers;
          if (Array.isArray(remote.journals)) db.journals = remote.journals;
          if (Array.isArray(remote.kktpSettings)) db.kktpSettings = remote.kktpSettings;
          if (Array.isArray(remote.grades)) db.grades = remote.grades;
          if (Array.isArray(remote.attendance)) db.attendance = remote.attendance;
        }
        db.schoolProfile.gasWebAppUrl = targetUrl;
        if (pulledSpreadsheetUrl) db.schoolProfile.spreadsheetUrl = pulledSpreadsheetUrl;
        db.schoolProfile.lastSyncAt = nowIso;
        saveDb(db);

        res.json({
          ok: true,
          spreadsheetUrl: db.schoolProfile.spreadsheetUrl || null,
          lastSyncAt: nowIso,
          state: sanitizeDbForClient(db),
        });
        return;
      }

      const pushResult = await pushDatabaseToGas(targetUrl, db);
      if (!pushResult.ok) {
        res.status(502).json({ error: pushResult.error || 'Gagal melakukan sinkronisasi.' });
        return;
      }

      db.schoolProfile.gasWebAppUrl = targetUrl;
      if (pushResult.spreadsheetUrl) {
        db.schoolProfile.spreadsheetUrl = pushResult.spreadsheetUrl;
      }
      db.schoolProfile.lastSyncAt = nowIso;
      saveDb(db);

      res.json({
        ok: true,
        spreadsheetUrl: db.schoolProfile.spreadsheetUrl || null,
        lastSyncAt: nowIso,
        state: sanitizeDbForClient(db),
      });
    } catch {
      res.status(502).json({
        error: 'Gagal menghubungi URL Web App Google Apps Script. Periksa koneksi internet dan izin deployment.',
      });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: hmrDisabled ? false : true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`AroSMK server running on http://localhost:${PORT}`);
  });
}

startServer();
