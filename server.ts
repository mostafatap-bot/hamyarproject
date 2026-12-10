import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import compression from 'compression';
import path from 'path';
import fs from 'fs';
import os from 'os';
import cluster from 'cluster';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import {
  SqliteDataStore,
  SESSION_EXCLUDED_KEYS,
  AuthCredentialRecord,
  DeltaChangeEntry
} from './server/sqliteStore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const getCliArg = (flag: string): string | undefined => {
  const index = process.argv.indexOf(flag);
  if (index !== -1 && index + 1 < process.argv.length) {
    return process.argv[index + 1];
  }
  return undefined;
};

const PORT = Number(getCliArg('--port') || process.env.PORT) || 3000;
const HOST = getCliArg('--host') || process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(__dirname, 'data');
const BACKUP_FILE = path.join(DATA_DIR, 'hamyar_database_backup.json');
const CREDENTIALS_FILE = path.join(DATA_DIR, 'auth_credentials.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'active_sessions.json');
const AUTH_SECRET_FILE = path.join(DATA_DIR, '.auth_secret');

// Check if clustering should be active (in production with multi-core CPUs, outside serverless containers like Cloud Run)
const IS_SERVERLESS = Boolean(process.env.K_SERVICE || process.env.K_REVISION);
const NUM_CPUS = os.cpus().length;
const SHOULD_CLUSTER =
  process.env.CLUSTER_MODE === 'true' ||
  (!IS_SERVERLESS && process.env.NODE_ENV === 'production' && !process.env.NO_CLUSTER && NUM_CPUS > 1);

// Ensure data persistence directory exists with restricted permissions
if (!fs.existsSync(DATA_DIR)) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  } catch {
    // Handled in workers
  }
}

// =========================================================================
// CRYPTOGRAPHIC UTILITIES (PBKDF2-SHA256 & HS256 JWT)
// =========================================================================
function getOrInitAuthSecret(): string {
  const envSecret = (process.env.AUTH_SECRET || process.env.JWT_SECRET || '').trim();
  if (envSecret.length >= 32) {
    return envSecret;
  }
  try {
    if (fs.existsSync(AUTH_SECRET_FILE)) {
      const existing = fs.readFileSync(AUTH_SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(64).toString('hex');
    fs.writeFileSync(AUTH_SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(64).toString('hex');
  }
}

const AUTH_SECRET = getOrInitAuthSecret();

const base64UrlEncode = (input: Buffer | string): string => {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
};

const base64UrlDecode = (input: string): string => {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
};

const PBKDF2_ITERATIONS = 100000;

function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.pbkdf2Sync(plain, salt, PBKDF2_ITERATIONS, 32, 'sha256').toString('hex');
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${salt}$${derived}`;
}

function verifyPassword(plain: string, storedHash?: string): boolean {
  if (!plain || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  const salt = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations < 10000 || !salt || !expectedHex) return false;

  try {
    const derived = crypto.pbkdf2Sync(plain, salt, iterations, 32, 'sha256');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

function verifyPasswordAsync(plain: string, storedHash?: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!plain || !storedHash || typeof storedHash !== 'string') return resolve(false);
    const parts = storedHash.split('$');
    if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return resolve(false);
    const iterations = Number(parts[1]);
    const salt = parts[2];
    const expectedHex = parts[3];
    if (!Number.isFinite(iterations) || iterations < 10000 || !salt || !expectedHex) return resolve(false);

    crypto.pbkdf2(plain, salt, iterations, 32, 'sha256', (err, derived) => {
      if (err) return resolve(false);
      try {
        const expectedBuf = Buffer.from(expectedHex, 'hex');
        if (derived.length !== expectedBuf.length) return resolve(false);
        return resolve(crypto.timingSafeEqual(derived, expectedBuf));
      } catch {
        return resolve(false);
      }
    });
  });
}

interface JwtPayload {
  sub: string;
  username: string;
  role: string;
  orgId: string;
  sessionToken: string;
  iat: number;
  exp: number;
}

function signJwt(payload: Omit<JwtPayload, 'iat' | 'exp'>, expiresInSec = 12 * 3600): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload: JwtPayload = {
    ...payload,
    iat: nowSec,
    exp: nowSec + expiresInSec
  };
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(fullPayload));
  const data = `${headerB64}.${payloadB64}`;
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(data).digest();
  return `${data}.${base64UrlEncode(sig)}`;
}

function verifyJwt(token: string): JwtPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const data = `${headerB64}.${payloadB64}`;
    const expectedSig = base64UrlEncode(crypto.createHmac('sha256', AUTH_SECRET).update(data).digest());
    const sigBuf = Buffer.from(sigB64, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const payload: JwtPayload = JSON.parse(base64UrlDecode(payloadB64));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.username || !payload.exp || nowSec > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  });
  return out;
}

// AuthCredentialRecord imported from ./server/sqliteStore

// =========================================================================
// CLUSTER PRIMARY (MASTER) PROCESS LOGIC
// =========================================================================
if (SHOULD_CLUSTER && cluster.isPrimary) {
  const workerCount = Math.min(NUM_CPUS, 8);
  console.log(`====================================================`);
  console.log(`🚀 سامانه جامع مدیریت و کنترل پروژه همیار`);
  console.log(`⚙️  حالت کلاسترینگ چند‌هسته‌ای فعال شد (Multi-Core Cluster)`);
  console.log(`🖥️  تعداد هسته‌های CPU شناسایی‌شده: ${NUM_CPUS}`);
  console.log(`⚡ تعداد ورکرها (Workers) فعال: ${workerCount}`);
  console.log(`====================================================`);

  for (let i = 0; i < workerCount; i++) {
    cluster.fork();
  }

  cluster.on('exit', (worker, code, signal) => {
    console.warn(`[Cluster] Worker ${worker.process.pid} died (${signal || code}). Spawning a new worker...`);
    cluster.fork();
  });
} else {
  // =========================================================================
  // WORKER PROCESS / SINGLE INSTANCE LOGIC
  // =========================================================================
  startWorkerServer();
}

interface AuthenticatedRequest extends Request {
  auth?: JwtPayload;
}

function startWorkerServer() {
  const app = express();
  const workerId = cluster.worker ? `Worker-${cluster.worker.id}` : 'Single-Worker';

  let inMemoryBackup: {
    rawJson: string;
    etag: string;
    mtime: number;
    sizeKB: number;
    keysCount: number;
    revision: number;
    wipeEpoch: number;
    clientId?: string;
  } | null = null;

  let writeQueue: Promise<any> = Promise.resolve();

  const NOTIFS_FILE = path.join(DATA_DIR, 'hamyar_live_notifications.json');

  const store = new SqliteDataStore({
    dataDir: DATA_DIR,
    backupFile: BACKUP_FILE,
    credentialsFile: CREDENTIALS_FILE,
    sessionsFile: SESSIONS_FILE,
    notifsFile: NOTIFS_FILE,
    hashPassword
  });

  const buildBackupCacheEntry = () => {
    const built = store.buildFormattedBackupSnapshot();
    const etagHash = crypto.createHash('md5').update(built.rawJson).digest('hex');
    return {
      rawJson: built.rawJson,
      etag: `"${etagHash}"`,
      mtime: built.lastUpdated || Date.now(),
      sizeKB: Math.round(Buffer.byteLength(built.rawJson, 'utf8') / 1024),
      keysCount: built.keysCount,
      revision: built.kvRevision,
      wipeEpoch: built.wipeEpoch,
      clientId: ''
    };
  };

  inMemoryBackup = buildBackupCacheEntry();

  // Periodic automatic snapshot check every 30 minutes (takes snapshot every 6h if data changed)
  const snapshotScheduler = setInterval(() => {
    store.maybeCreatePeriodicSnapshot();
  }, 30 * 60 * 1000);

  const loadCredentials = (): Record<string, AuthCredentialRecord> => store.getAllCredentialsMap();

  const isAccountTombstoned = (usernameLower: string, userId?: string): boolean =>
    store.isAccountTombstoned(usernameLower, userId);

  const mergeOrgScopedUsers = (actorOrgId: string, existingUsers: any[], incomingUsers: any[]): any[] => {
    const incomingMap = new Map<string, any>();
    incomingUsers.forEach((u: any) => {
      if (u && u.id) incomingMap.set(String(u.id), u);
    });

    const mergedUsers: any[] = [];
    const handledIds = new Set<string>();

    existingUsers.forEach((eu: any) => {
      const eid = String(eu?.id || '');
      handledIds.add(eid);
      const inc = incomingMap.get(eid);
      if (eu?.orgId !== actorOrgId || eu?.role === 'SYSTEM_ADMIN' || eu?.role === 'ORG_ADMIN') {
        mergedUsers.push(eu);
      } else if (inc) {
        if (inc.role === 'SYSTEM_ADMIN' || inc.role === 'ORG_ADMIN') {
          mergedUsers.push({ ...inc, role: eu.role, orgId: actorOrgId });
        } else {
          mergedUsers.push({ ...inc, orgId: actorOrgId });
        }
      }
    });

    incomingUsers.forEach((iu: any) => {
      const iid = String(iu?.id || '');
      if (!handledIds.has(iid) && iu?.orgId === actorOrgId && iu?.role !== 'SYSTEM_ADMIN' && iu?.role !== 'ORG_ADMIN') {
        mergedUsers.push(iu);
      }
    });

    return mergedUsers;
  };

  // 1. Gzip / Brotli Compression
  app.use(compression({
    level: 6,
    threshold: 1024,
    filter: (req, res) => {
      if (req.headers['x-no-compression']) return false;
      return compression.filter(req, res);
    }
  }));

  // 2. Strict CORS Allowlist & Global HTTP Security Headers
  const configuredOrigins = (process.env.ALLOWED_ORIGINS || process.env.APP_DOMAIN || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use(cors({
    origin: (origin, callback) => {
      // Allow same-origin/non-CORS requests (no Origin header)
      if (!origin) return callback(null, true);
      const cleanOrigin = origin.replace(/\/+$/, '');
      if (configuredOrigins.includes(cleanOrigin)) {
        return callback(null, true);
      }
      try {
        const url = new URL(cleanOrigin);
        const hostname = url.hostname.toLowerCase();
        if (
          hostname === 'localhost' ||
          hostname === '127.0.0.1' ||
          hostname.endsWith('.run.app')
        ) {
          return callback(null, true);
        }
      } catch {}
      return callback(new Error('دسترسی CORS از این مبدا مجاز نیست.'), false);
    },
    credentials: true
  }));

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    if (req.originalUrl.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  // 3. Rate Limiters (General + Strict Auth Brute-Force Protection)
  const rateLimitWindowMs = 60 * 1000;
  const maxRequestsPerMinute = 3000;
  const requestCounts = new Map<string, { count: number; resetTime: number }>();

  const authRateWindowMs = 5 * 60 * 1000;
  const maxAuthAttempts = 20;
  const authAttemptCounts = new Map<string, { count: number; resetTime: number }>();

  setInterval(() => {
    const now = Date.now();
    for (const [ip, record] of requestCounts.entries()) {
      if (now > record.resetTime) requestCounts.delete(ip);
    }
    for (const [key, record] of authAttemptCounts.entries()) {
      if (now > record.resetTime) authAttemptCounts.delete(key);
    }
  }, 2 * 60 * 1000);

  const getClientIp = (req: Request): string =>
    (req.headers['x-forwarded-for'] as string || req.socket.remoteAddress || 'unknown').split(',')[0].trim();

  const spikeRateLimiter = (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/health') || req.path.startsWith('/assets/')) {
      return next();
    }
    const ip = getClientIp(req);
    const now = Date.now();
    const record = requestCounts.get(ip);

    if (!record || now > record.resetTime) {
      requestCounts.set(ip, { count: 1, resetTime: now + rateLimitWindowMs });
      return next();
    }
    record.count++;
    if (record.count > maxRequestsPerMinute) {
      return res.status(429).json({
        success: false,
        error: 'تعداد درخواست‌های ارسالی بیش از حد مجاز است.'
      });
    }
    next();
  };

  const authBruteForceGuard = (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const uname = String(req.body?.username || '').trim().toLowerCase();
    const key = `${ip}::${uname}`;
    const now = Date.now();
    const record = authAttemptCounts.get(key);
    if (!record || now > record.resetTime) {
      authAttemptCounts.set(key, { count: 1, resetTime: now + authRateWindowMs });
      return next();
    }
    record.count++;
    if (record.count > maxAuthAttempts) {
      return res.status(429).json({
        success: false,
        error: 'تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً ۵ دقیقه دیگر مجدداً تلاش نمایید.'
      });
    }
    next();
  };

  app.use(spikeRateLimiter);
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ extended: true, limit: '100mb' }));

  // =========================================================================
  // AUTHENTICATION & AUTHORIZATION MIDDLEWARES
  // =========================================================================
  const extractToken = (req: Request): string => {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    const cookies = parseCookies(req);
    if (cookies.hamyar_token) return cookies.hamyar_token;
    return '';
  };

  const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        reason: 'AUTH_REQUIRED',
        error: 'احراز هویت الزامی است. لطفاً مجدداً وارد سامانه شوید.'
      });
    }

    const payload = verifyJwt(token);
    if (!payload) {
      return res.status(401).json({
        success: false,
        reason: 'INVALID_TOKEN',
        error: 'توکن نشست نامعتبر یا منقضی شده است.'
      });
    }

    const unameLower = payload.username.trim().toLowerCase();
    const credRecord = store.getCredential(unameLower);

    if (!credRecord || credRecord.isActive === false || isAccountTombstoned(unameLower, credRecord.id)) {
      return res.status(401).json({
        success: false,
        reason: 'ACCOUNT_DISABLED',
        error: 'حساب کاربری غیرفعال یا حذف شده است.'
      });
    }

    // Verify single active session via SQLite
    const active = store.getActiveSession(unameLower);
    if (active && active.token && payload.sessionToken && active.token !== payload.sessionToken) {
      return res.status(401).json({
        success: false,
        sessionValid: false,
        reason: 'DUPLICATE_LOGIN',
        error: 'نشست کاربری شما در دستگاه دیگری باز شده است. این نشست پایان یافت.'
      });
    }

    // Attach authoritative role/orgId from credentials store (never rely purely on stale claims)
    req.auth = {
      ...payload,
      role: credRecord.role || payload.role,
      orgId: credRecord.orgId || payload.orgId
    };
    next();
  };

  const requireRoles = (...allowedRoles: string[]) => {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      if (!req.auth) {
        return res.status(401).json({ success: false, error: 'احراز هویت الزامی است.' });
      }
      if (!allowedRoles.includes(req.auth.role)) {
        return res.status(403).json({
          success: false,
          error: 'شما مجوز لازم برای انجام این عملیات را ندارید.'
        });
      }
      next();
    };
  };

  const setAuthCookie = (req: Request, res: Response, jwtToken: string) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const cookieParts = [
      `hamyar_token=${encodeURIComponent(jwtToken)}`,
      'Path=/',
      'HttpOnly',
      `Max-Age=${12 * 3600}`,
      isHttps ? 'SameSite=None' : 'SameSite=Lax'
    ];
    if (isHttps) cookieParts.push('Secure');
    res.setHeader('Set-Cookie', cookieParts.join('; '));
  };

  const clearAuthCookie = (req: Request, res: Response) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const cookieParts = [
      'hamyar_token=',
      'Path=/',
      'HttpOnly',
      'Max-Age=0',
      isHttps ? 'SameSite=None' : 'SameSite=Lax'
    ];
    if (isHttps) cookieParts.push('Secure');
    res.setHeader('Set-Cookie', cookieParts.join('; '));
  };

  // =========================================================================
  // PUBLIC HEALTH & AUTHENTICATION ROUTES
  // =========================================================================

  // 1. Minimal Safe Healthcheck Endpoint (Zero sensitive server/DB details exposed)
  app.get('/api/health', (_req: Request, res: Response) => {
    const kvStats = store.getKvStats();
    res.status(200).json({
      status: 'ok',
      appName: 'سامانه جامع مدیریت و کنترل پروژه همیار',
      version: '2.0.0-sqlite',
      timestamp: new Date().toISOString(),
      database: {
        status: 'CONNECTED',
        engine: 'SQLite WAL',
        recordsCount: kvStats.keysCount,
        snapshotsCount: kvStats.snapshotsCount,
        sizeKB: kvStats.sizeKB,
        isConfigured: true
      }
    });
  });

  // 2. Server-Side Login (PBKDF2 Verified + Signed HS256 JWT + Single Session)
  app.post('/api/auth/login', authBruteForceGuard, async (req: Request, res: Response) => {
    const rawUsername = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (!rawUsername || !password) {
      return res.status(400).json({
        success: false,
        error: 'نام کاربری و کلمه عبور الزامی هستند.'
      });
    }

    const unameLower = rawUsername.toLowerCase();
    const cred = store.getCredential(unameLower);

    if (!cred) {
      return res.status(401).json({
        success: false,
        error: 'نام کاربری یا کلمه عبور اشتباه است.'
      });
    }

    if (isAccountTombstoned(unameLower, cred.id)) {
      return res.status(403).json({
        success: false,
        error: 'حساب کاربری شما توسط مدیر سازمان حذف شده است و دسترسی شما به سامانه مسدود گردید.'
      });
    }

    if (cred.isActive === false) {
      return res.status(403).json({
        success: false,
        error: 'حساب کاربری شما غیرفعال شده است. لطفاً با مدیر سیستم تماس بگیرید.'
      });
    }

    if (!(await verifyPasswordAsync(password, cred.passwordHash))) {
      return res.status(401).json({
        success: false,
        error: 'نام کاربری یا کلمه عبور اشتباه است.'
      });
    }

    const sessionToken = 'sess_' + crypto.randomBytes(16).toString('hex');
    const ip = getClientIp(req);
    const deviceInfo = String(req.headers['user-agent'] || 'Web Browser').slice(0, 250);

    store.upsertActiveSession(unameLower, sessionToken, deviceInfo, ip, Date.now());

    const jwtToken = signJwt({
      sub: cred.id,
      username: cred.username,
      role: cred.role,
      orgId: cred.orgId || '',
      sessionToken
    });

    setAuthCookie(req, res, jwtToken);

    // Enrich profile from sanitized KV store user list
    const backupUsers = store.getKvValue('system_admin_users');
    const profile = Array.isArray(backupUsers)
      ? backupUsers.find((u: any) => String(u?.username || '').trim().toLowerCase() === unameLower)
      : undefined;

    return res.status(200).json({
      success: true,
      token: jwtToken,
      sessionToken,
      mustChangePassword: unameLower === 'admin' ? false : Boolean(cred.mustChangePassword),
      user: {
        id: cred.id,
        username: cred.username,
        fullName: profile?.fullName || cred.fullName || cred.username,
        role: cred.role,
        orgId: cred.orgId || '',
        jobLevel: profile?.jobLevel || (cred.role === 'SYSTEM_ADMIN' ? 'مدیر ارشد سازمان' : ''),
        jobTitle: profile?.jobTitle || (cred.role === 'SYSTEM_ADMIN' ? 'مدیر کل سامانه' : ''),
        department: profile?.department || '',
        personnelId: profile?.personnelId,
        projectIds: profile?.projectIds || [],
        permissions: profile?.permissions || [],
        isActive: true
      }
    });
  });

  // 3. Authenticated Session Profile Verification
  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const unameLower = req.auth!.username.trim().toLowerCase();
    const cred = store.getCredential(unameLower);
    return res.status(200).json({
      success: true,
      user: {
        id: cred?.id || req.auth!.sub,
        username: cred?.username || req.auth!.username,
        fullName: cred?.fullName || req.auth!.username,
        role: cred?.role || req.auth!.role,
        orgId: cred?.orgId || req.auth!.orgId,
        mustChangePassword: unameLower === 'admin' ? false : Boolean(cred?.mustChangePassword)
      }
    });
  });

  // 4. Logout Current Verified Session
  app.post('/api/auth/logout', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const unameLower = req.auth!.username.trim().toLowerCase();
    store.deleteActiveSession(unameLower, req.auth!.sessionToken);
    clearAuthCookie(req, res);
    return res.status(200).json({ success: true });
  });

  // 5. Authenticated User Changes Own Password
  app.post('/api/auth/change-password', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const oldPassword = String(req.body?.oldPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (!oldPassword || !newPassword) {
      return res.status(400).json({ success: false, error: 'رمز عبور فعلی و رمز عبور جدید الزامی هستند.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.' });
    }

    const unameLower = req.auth!.username.trim().toLowerCase();
    if (unameLower === 'admin' && newPassword === 'admin') {
      return res.status(400).json({ success: false, error: 'رمز عبور مدیر کل نمی‌تواند مقدار پیش‌فرض admin باشد.' });
    }

    const cred = store.getCredential(unameLower);
    if (!cred || !(await verifyPasswordAsync(oldPassword, cred.passwordHash))) {
      return res.status(400).json({ success: false, error: 'رمز عبور فعلی اشتباه است.' });
    }

    store.upsertCredential({
      ...cred,
      passwordHash: hashPassword(newPassword),
      mustChangePassword: false,
      updatedAt: Date.now()
    });

    return res.status(200).json({
      success: true,
      message: 'رمز عبور با موفقیت تغییر یافت.'
    });
  });

  // 6. Admin / Manager Password Reset (Strict Server-Side RBAC)
  app.post('/api/auth/reset-password', requireAuth, requireRoles('SYSTEM_ADMIN', 'ORG_ADMIN', 'ORG_MANAGER'), async (req: AuthenticatedRequest, res: Response) => {
    const targetUserId = String(req.body?.targetUserId || '').trim();
    const targetUsername = String(req.body?.targetUsername || '').trim().toLowerCase();
    const newPassword = String(req.body?.newPassword || '');

    if ((!targetUserId && !targetUsername) || newPassword.length < 4) {
      return res.status(400).json({ success: false, error: 'مشخصات کاربر و رمز عبور معتبر (حداقل ۴ کاراکتر) الزامی است.' });
    }

    const targetCred = store.getCredentialByIdOrUsername(targetUserId, targetUsername);
    if (!targetCred) {
      return res.status(404).json({ success: false, error: 'کاربر مورد نظر در سرور یافت نشد.' });
    }

    const actorRole = req.auth!.role;
    const actorOrgId = req.auth!.orgId;

    if (actorRole !== 'SYSTEM_ADMIN') {
      if (targetCred.role === 'SYSTEM_ADMIN' || targetCred.role === 'ORG_ADMIN') {
        return res.status(403).json({
          success: false,
          error: 'تغییر رمز عبور این نقش فقط توسط مدیر کل سیستم امکان‌پذیر است.'
        });
      }
      if (!actorOrgId || targetCred.orgId !== actorOrgId) {
        return res.status(403).json({
          success: false,
          error: 'شما مجاز به تغییر رمز عبور کاربران سازمان‌های دیگر نیستید.'
        });
      }
      if (actorRole === 'ORG_MANAGER' && targetCred.role !== 'ORG_USER') {
        return res.status(403).json({
          success: false,
          error: 'سرپرست کارگاه فقط مجاز به تغییر رمز کارشناسان/واحدها است.'
        });
      }
    }

    store.upsertCredential({
      ...targetCred,
      passwordHash: hashPassword(newPassword),
      mustChangePassword: false,
      updatedAt: Date.now()
    });

    return res.status(200).json({
      success: true,
      message: 'رمز عبور کاربر با موفقیت در سرور به‌روزرسانی شد.'
    });
  });

  // 7. Create / Update User Credentials Safely (Server-Side Hashed, Strict RBAC)
  app.post('/api/auth/set-credentials', requireAuth, requireRoles('SYSTEM_ADMIN', 'ORG_ADMIN', 'ORG_MANAGER'), async (req: AuthenticatedRequest, res: Response) => {
    const { id, username, fullName, role, orgId, isActive, password, securityCode } = req.body || {};
    const cleanUsername = String(username || '').trim();
    const unameLower = cleanUsername.toLowerCase();

    if (!cleanUsername) {
      return res.status(400).json({ success: false, error: 'نام کاربری الزامی است.' });
    }

    const actorRole = req.auth!.role;
    const actorOrgId = req.auth!.orgId;
    const targetRole = String(role || 'ORG_USER');
    const targetOrgId = String(orgId || '');

    if (actorRole !== 'SYSTEM_ADMIN') {
      if (unameLower === 'admin' || targetRole === 'SYSTEM_ADMIN' || targetRole === 'ORG_ADMIN') {
        return res.status(403).json({
          success: false,
          error: 'تعریف یا ویرایش مدیر کل یا مدیر ارشد سازمان فقط توسط مدیر کل سیستم مجاز است.'
        });
      }
      if (!actorOrgId || targetOrgId !== actorOrgId) {
        return res.status(403).json({
          success: false,
          error: 'شما فقط مجاز به مدیریت کاربران سازمان خود هستید.'
        });
      }
      if (actorRole === 'ORG_MANAGER' && targetRole !== 'ORG_USER') {
        return res.status(403).json({
          success: false,
          error: 'تعیین یا تغییر نقش سرپرست کارگاه فقط توسط مدیر پروژه مجاز است.'
        });
      }
    }

    const existing = store.getCredential(unameLower);

    if (!existing && (!password || String(password).trim().length < 4)) {
      return res.status(400).json({ success: false, error: 'برای کاربر جدید تعیین رمز عبور (حداقل ۴ کاراکتر) الزامی است.' });
    }

    if (existing && actorRole !== 'SYSTEM_ADMIN' && (existing.role === 'SYSTEM_ADMIN' || existing.role === 'ORG_ADMIN' || existing.orgId !== actorOrgId)) {
      return res.status(403).json({ success: false, error: 'شما مجاز به تغییر مشخصات امنیتی این کاربر نیستید.' });
    }

    const nextCred: AuthCredentialRecord = {
      id: String(id || existing?.id || cleanUsername),
      username: cleanUsername,
      fullName: String(fullName || existing?.fullName || cleanUsername),
      role: targetRole,
      orgId: targetOrgId,
      isActive: isActive !== undefined ? Boolean(isActive) : (existing?.isActive ?? true),
      passwordHash: (password && String(password).trim() !== '') ? hashPassword(String(password)) : existing!.passwordHash,
      securityCodeHash: (securityCode && String(securityCode).trim() !== '') ? hashPassword(String(securityCode).trim()) : existing?.securityCodeHash,
      mustChangePassword: (password && String(password).trim() !== '') ? (unameLower === 'admin' && password === 'admin') : existing?.mustChangePassword,
      updatedAt: Date.now()
    };

    store.upsertCredential(nextCred);

    return res.status(200).json({ success: true });
  });

  // 8. Public Forgot Password Reset (Requires Valid Configured Security Code!)
  app.post('/api/auth/forgot-password', authBruteForceGuard, async (req: Request, res: Response) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || '').trim();
    const securityCode = String(req.body?.securityCode || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (!username || !fullName || !securityCode || newPassword.length < 4) {
      return res.status(400).json({ success: false, error: 'تمامی فیلدها و رمز عبور جدید (حداقل ۴ کاراکتر) الزامی هستند.' });
    }

    if (username === 'admin') {
      return res.status(403).json({ success: false, error: 'بازیابی رمز مدیر کل سیستم از این مسیر مجاز نیست.' });
    }

    const cred = store.getCredential(username);
    if (!cred || cred.isActive === false || isAccountTombstoned(username, cred.id)) {
      return res.status(400).json({ success: false, error: 'اطلاعات کاربری وارد شده صحیح نمی‌باشد.' });
    }

    if (cred.fullName.trim() !== fullName || !cred.securityCodeHash || !(await verifyPasswordAsync(securityCode, cred.securityCodeHash))) {
      return res.status(400).json({ success: false, error: 'مشخصات هویتی یا کد امنیتی دو مرحله‌ای اشتباه است.' });
    }

    store.upsertCredential({
      ...cred,
      passwordHash: hashPassword(newPassword),
      mustChangePassword: false,
      updatedAt: Date.now()
    });

    return res.status(200).json({
      success: true,
      message: 'کلمه عبور با موفقیت تغییر کرد. اکنون می‌توانید وارد شوید.'
    });
  });

  // =========================================================================
  // PROTECTED ADMINISTRATIVE & OPERATIONAL API ROUTES
  // =========================================================================

  // Concurrency & Server Info (System Admin Only, No raw filesystem paths leaked)
  app.get('/api/server/concurrency-info', requireAuth, requireRoles('SYSTEM_ADMIN'), (_req: Request, res: Response) => {
    const kvStats = store.getKvStats();
    res.status(200).json({
      status: 'OPTIMIZED',
      storageEngine: 'SQLite WAL (ACID)',
      targetCapacity: '1,000+ Concurrent Users / High Instant Spike',
      clustering: {
        enabled: SHOULD_CLUSTER,
        totalCpus: NUM_CPUS,
        worker: workerId
      },
      database: {
        keysCount: kvStats.keysCount,
        sizeKB: kvStats.sizeKB,
        snapshotsCount: kvStats.snapshotsCount
      },
      features: [
        'Transactional SQLite WAL Engine with Key-Level Versioning',
        'Incremental Key Delta-Sync (Eliminates Concurrent Overwrites)',
        'Automated & On-Demand SHA-256 Point-in-Time Snapshots & Rollback',
        'PBKDF2-SHA256 Server-Side Auth & HS256 JWT Validation',
        'Gzip / Brotli Compression + ETag Caching',
        'TCP Listen Backlog boosted to 2048 connections'
      ],
      system: {
        freeMemoryMB: Math.round(os.freemem() / 1024 / 1024),
        totalMemoryMB: Math.round(os.totalmem() / 1024 / 1024),
        heapUsedMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        loadAverage: os.loadavg()
      }
    });
  });

  app.get('/api/config', requireAuth, requireRoles('SYSTEM_ADMIN'), (_req: Request, res: Response) => {
    const kvStats = store.getKvStats();
    res.status(200).json({
      appName: 'سامانه جامع مدیریت و کنترل پروژه همیار',
      environment: process.env.NODE_ENV || 'production',
      port: PORT,
      storageEngine: 'SQLite WAL',
      hasBackup: kvStats.keysCount > 0,
      backupSizeKB: kvStats.sizeKB,
      snapshotsCount: kvStats.snapshotsCount,
      worker: workerId
    });
  });

  // Atomic Full Database Sync Endpoint (SQLite WAL Transaction + RBAC + Credential Stripping)
  app.post('/api/database/sync', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const payload = req.body;
    if (!payload || !payload.data || typeof payload.data !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'داده‌های ارسال‌شده برای پشتیبان‌گیری نامعتبر است.'
      });
    }

    const actorRole = req.auth!.role;
    const actorOrgId = req.auth!.orgId;
    const actorUsername = req.auth!.username;
    const removeMissing = Boolean(payload.replaceAll || payload.mode === 'OVERWRITE');
    const clientWipeEpoch = payload.wipeEpoch !== undefined ? Number(payload.wipeEpoch) : undefined;
    const serverWipeEpoch = store.getWipeEpoch();
    if (!removeMissing && serverWipeEpoch > 0 && clientWipeEpoch !== undefined && Number.isFinite(clientWipeEpoch) && clientWipeEpoch < serverWipeEpoch) {
      return res.status(409).json({
        success: false,
        reason: 'WIPE_EPOCH_MISMATCH',
        wipeEpoch: serverWipeEpoch,
        error: 'دیتابیس سرور بازنشانی شده است؛ همگام‌سازی داده‌های قدیمی مسدود گردید.'
      });
    }

    const sanitizedData: Record<string, any> = {};
    for (const [k, v] of Object.entries(payload.data)) {
      if (!SESSION_EXCLUDED_KEYS.has(k) && !k.startsWith('__')) {
        sanitizedData[k] = v;
      }
    }

    writeQueue = writeQueue.then(async () => {
      try {
        const result = store.withTransaction(() => {
          if (actorRole !== 'SYSTEM_ADMIN') {
            const existingOrgs = store.getKvValue('system_admin_organizations');
            if (existingOrgs !== undefined) {
              sanitizedData.system_admin_organizations = existingOrgs;
            }
            const existingUsers = store.getKvValue('system_admin_users');
            const actorUserRecord = Array.isArray(existingUsers)
              ? existingUsers.find((u: any) => String(u?.username || '').trim().toLowerCase() === String(actorUsername || '').trim().toLowerCase())
              : null;
            const isContractManager =
              actorRole === 'ORG_ADMIN' ||
              actorRole === 'ORG_MANAGER' ||
              String(actorUserRecord?.jobLevel || '').includes('مدیر پروژه') ||
              String(actorUserRecord?.jobTitle || '').includes('مدیر پروژه') ||
              String(actorUserRecord?.jobLevel || '').includes('سرپرست کارگاه') ||
              String(actorUserRecord?.jobTitle || '').includes('سرپرست کارگاه');

            if (!isContractManager) {
              if (existingUsers !== undefined) sanitizedData.system_admin_users = existingUsers;
              const existingAccess = store.getKvValue('system_admin_access');
              if (existingAccess !== undefined) sanitizedData.system_admin_access = existingAccess;
            } else if (actorRole !== 'ORG_ADMIN' && actorRole !== 'ORG_MANAGER') {
              if (existingUsers !== undefined) sanitizedData.system_admin_users = existingUsers;
            } else if (Array.isArray(sanitizedData.system_admin_users)) {
              if (Array.isArray(existingUsers)) {
                sanitizedData.system_admin_users = mergeOrgScopedUsers(actorOrgId, existingUsers, sanitizedData.system_admin_users);
              }
            }
          }

          store.stripAndMigrateUsersInData(sanitizedData, actorRole === 'SYSTEM_ADMIN');

          if (Array.isArray(sanitizedData.hamyar_deleted_accounts)) {
            sanitizedData.hamyar_deleted_accounts.forEach((d: any) => {
              const dUser = String(d?.username || '').trim().toLowerCase();
              if (dUser && dUser !== 'admin') store.deactivateUserCredential(dUser);
            });
          }

          return store.replaceAllKvData(sanitizedData, actorUsername, String(payload.clientId || ''), { removeMissing });
        });

        store.checkpointWal('PASSIVE');
        inMemoryBackup = null;

        return res.status(200).json({
          success: true,
          message: 'پایگاه داده تراکنشی SQLite WAL با موفقیت همگام‌سازی شد.',
          timestamp: new Date().toISOString(),
          keysCount: result.keysCount,
          fileSizeKB: result.sizeKB,
          keyVersions: result.keyVersions,
          wipeEpoch: store.getWipeEpoch(),
          kvRevision: store.getKvRevision()
        });
      } catch (err: any) {
        console.error(`[${workerId}] SQLite sync error:`, err);
        return res.status(500).json({
          success: false,
          error: 'خطا در ذخیره‌سازی تراکنشی SQLite: ' + (err?.message || 'Unknown')
        });
      }
    });
  });

  // Key-Level Differential Delta Sync Endpoint (Concurrent Edit Isolation + Key Versioning)
  app.post('/api/database/delta-sync', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body || {};
    const clientId = String(body.clientId || '');
    const actorRole = req.auth!.role;
    const actorOrgId = req.auth!.orgId;
    const actorUsername = req.auth!.username;

    const normalizedChanges: Record<string, DeltaChangeEntry> = {};
    if (body.changes && typeof body.changes === 'object') {
      for (const [k, entry] of Object.entries(body.changes)) {
        if (!SESSION_EXCLUDED_KEYS.has(k) && !k.startsWith('__') && entry && typeof entry === 'object') {
          normalizedChanges[k] = entry as DeltaChangeEntry;
        }
      }
    } else if (body.keys && typeof body.keys === 'object') {
      for (const [k, val] of Object.entries(body.keys)) {
        if (!SESSION_EXCLUDED_KEYS.has(k) && !k.startsWith('__')) {
          normalizedChanges[k] = { value: val };
        }
      }
    } else {
      return res.status(400).json({
        success: false,
        error: 'فرمت تغییرات ارسال‌شده برای delta-sync نامعتبر است.'
      });
    }

    const clientWipeEpoch = body.wipeEpoch !== undefined ? Number(body.wipeEpoch) : undefined;
    const serverWipeEpoch = store.getWipeEpoch();
    if (serverWipeEpoch > 0 && clientWipeEpoch !== undefined && Number.isFinite(clientWipeEpoch) && clientWipeEpoch < serverWipeEpoch) {
      return res.status(409).json({
        success: false,
        reason: 'WIPE_EPOCH_MISMATCH',
        wipeEpoch: serverWipeEpoch,
        error: 'دیتابیس سرور خام‌سازی یا بازگردانی شده است. لطفاً داده‌های جدید سرور دریافت شود.'
      });
    }

    writeQueue = writeQueue.then(async () => {
      try {
        const result = store.withTransaction(() => {
          // Enforce strict RBAC per key while allowing authorized PMs to save contract org assignments
          if (actorRole !== 'SYSTEM_ADMIN') {
            delete normalizedChanges.system_admin_organizations;
            const existingUsers = store.getKvValue('system_admin_users');
            const actorUserRecord = Array.isArray(existingUsers)
              ? existingUsers.find((u: any) => String(u?.username || '').trim().toLowerCase() === String(actorUsername || '').trim().toLowerCase())
              : null;
            const isContractManager =
              actorRole === 'ORG_ADMIN' ||
              actorRole === 'ORG_MANAGER' ||
              String(actorUserRecord?.jobLevel || '').includes('مدیر پروژه') ||
              String(actorUserRecord?.jobTitle || '').includes('مدیر پروژه') ||
              String(actorUserRecord?.jobLevel || '').includes('سرپرست کارگاه') ||
              String(actorUserRecord?.jobTitle || '').includes('سرپرست کارگاه');

            if (!isContractManager) {
              delete normalizedChanges.system_admin_users;
              delete normalizedChanges.system_admin_access;
            } else if (actorRole !== 'ORG_ADMIN' && actorRole !== 'ORG_MANAGER') {
              delete normalizedChanges.system_admin_users;
            } else if (normalizedChanges.system_admin_users && !normalizedChanges.system_admin_users.deleted && Array.isArray(normalizedChanges.system_admin_users.value)) {
              if (Array.isArray(existingUsers)) {
                normalizedChanges.system_admin_users.value = mergeOrgScopedUsers(
                  actorOrgId,
                  existingUsers,
                  normalizedChanges.system_admin_users.value
                );
              }
            }
          }

          if (normalizedChanges.system_admin_users && !normalizedChanges.system_admin_users.deleted) {
            const tempObj: Record<string, any> = { system_admin_users: normalizedChanges.system_admin_users.value };
            store.stripAndMigrateUsersInData(tempObj, actorRole === 'SYSTEM_ADMIN');
            normalizedChanges.system_admin_users.value = tempObj.system_admin_users;
          }

          if (normalizedChanges.hamyar_deleted_accounts && !normalizedChanges.hamyar_deleted_accounts.deleted && Array.isArray(normalizedChanges.hamyar_deleted_accounts.value)) {
            normalizedChanges.hamyar_deleted_accounts.value.forEach((d: any) => {
              const dUser = String(d?.username || '').trim().toLowerCase();
              if (dUser && dUser !== 'admin') store.deactivateUserCredential(dUser);
            });
          }

          return store.applyDeltaKvChanges(normalizedChanges, actorUsername, clientId);
        });

        if (result.savedKeys > 0 || result.deletedKeys > 0) {
          store.checkpointWal('PASSIVE');
          inMemoryBackup = null;
        }

        return res.status(200).json({
          success: true,
          message: 'تغییرات کلیدها به صورت تفاضلی و اتمیک در SQLite ثبت شد.',
          savedKeys: result.savedKeys,
          deletedKeys: result.deletedKeys,
          keyVersions: result.keyVersions,
          mergedData: result.mergedData,
          totalKeysInDb: result.totalKeysInDb,
          fileSizeKB: result.fileSizeKB,
          serverTime: result.lastUpdated,
          wipeEpoch: store.getWipeEpoch(),
          kvRevision: store.getKvRevision()
        });
      } catch (err: any) {
        console.error(`[${workerId}] Delta sync error:`, err);
        return res.status(500).json({
          success: false,
          error: 'خطا در همگام‌سازی تفاضلی دیتابیس: ' + (err?.message || 'Unknown')
        });
      }
    });
  });

  // Protected Factory Wipe Endpoint (System Admin Only — Takes Pre-Wipe Snapshot & Preserves Admin Credentials!)
  app.post('/api/database/wipe', requireAuth, requireRoles('SYSTEM_ADMIN'), (req: AuthenticatedRequest, res: Response) => {
    const keepHR = Boolean(req.body?.keepHR);
    const clientId = String(req.body?.clientId || '');
    const actorUsername = req.auth!.username;

    writeQueue = writeQueue.then(async () => {
      try {
        const wipeRes = store.wipeKvData({ keepHR, actorUsername, clientId });
        store.checkpointWal('PASSIVE');
        inMemoryBackup = null;
        return res.status(200).json({
          success: true,
          message: 'پاک‌سازی سرور با موفقیت انجام شد (یک اسنپ‌شات ایمنی پیش از حذف ثبت گردید).',
          keysCount: wipeRes.keysCount,
          keyVersions: wipeRes.keyVersions,
          wipeEpoch: wipeRes.wipeEpoch,
          kvRevision: wipeRes.kvRevision,
          serverTime: wipeRes.serverTime
        });
      } catch (err: any) {
        return res.status(500).json({ success: false, error: err?.message || 'Wipe failed' });
      }
    });
  });

  // Server Versioned Snapshots & Point-in-Time Rollback Endpoints (SYSTEM_ADMIN Only)
  app.get('/api/database/snapshots', requireAuth, requireRoles('SYSTEM_ADMIN'), (_req: Request, res: Response) => {
    try {
      const snapshots = store.listSnapshots();
      return res.status(200).json({ success: true, snapshots });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Snapshot list failed' });
    }
  });

  app.post('/api/database/snapshots', requireAuth, requireRoles('SYSTEM_ADMIN'), (req: AuthenticatedRequest, res: Response) => {
    const label = String(req.body?.label || '').trim() || `اسنپ‌شات دستی (${new Date().toLocaleString('fa-IR')})`;
    writeQueue = writeQueue.then(async () => {
      try {
        const snapshot = store.createSnapshotRecord(label, 'MANUAL', req.auth!.username);
        return res.status(201).json({ success: true, snapshot });
      } catch (err: any) {
        return res.status(500).json({ success: false, error: err?.message || 'Snapshot create failed' });
      }
    });
  });

  app.get('/api/database/snapshots/:id/download', requireAuth, requireRoles('SYSTEM_ADMIN'), (req: Request, res: Response) => {
    const id = String(req.params?.id || '').trim();
    const record = store.getSnapshotById(id);
    if (!record) {
      return res.status(404).json({ success: false, error: 'نسخه پشتیبان مورد نظر یافت نشد.' });
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="hamyar-snapshot-${id}.json"`);
    res.setHeader('X-Content-SHA256', record.meta.sha256);
    return res.status(200).send(record.snapshotJson);
  });

  app.post('/api/database/snapshots/:id/restore', requireAuth, requireRoles('SYSTEM_ADMIN'), (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params?.id || '').trim();
    const clientId = String(req.body?.clientId || '');
    writeQueue = writeQueue.then(async () => {
      try {
        const out = store.restoreSnapshotById(id, req.auth!.username, clientId);
        if (!out.success) {
          return res.status(400).json({ success: false, error: out.error || 'خطا در بازگردانی اسنپ‌شات.' });
        }
        store.checkpointWal('PASSIVE');
        inMemoryBackup = null;
        return res.status(200).json({
          success: true,
          message: `دیتابیس با موفقیت به نسخه پشتیبان بازگردانی شد (${out.restoredKeys} بخش). یک نسخه ایمنی پیش از بازگردانی ذخیره شد.`,
          safetySnapshotId: out.safetySnapshotId,
          restoredKeys: out.restoredKeys
        });
      } catch (err: any) {
        return res.status(500).json({ success: false, error: err?.message || 'Restore failed' });
      }
    });
  });

  app.delete('/api/database/snapshots/:id', requireAuth, requireRoles('SYSTEM_ADMIN'), (req: Request, res: Response) => {
    const id = String(req.params?.id || '').trim();
    const deleted = store.deleteSnapshotById(id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'نسخه پشتیبان مورد نظر یافت نشد.' });
    }
    return res.status(200).json({ success: true, message: 'اسنپ‌شات با موفقیت حذف شد.' });
  });

  // Setup & Test Connection Endpoints (System Admin Only — Honest Reporting on Node.js)
  app.post('/api/database/test-connection', requireAuth, requireRoles('SYSTEM_ADMIN'), (req: Request, res: Response) => {
    const { db_host, db_user, db_name } = req.body || {};
    if (!db_host || !db_user || !db_name) {
      return res.status(400).json({ success: false, error: 'تمام فیلدها الزامی هستند.' });
    }
    return res.status(400).json({
      success: false,
      error: 'در محیط سرور Node.js، ذخیره‌سازی مستقیماً روی موتور SQLite WAL انجام می‌شود و اتصال MySQL مخصوص هاست‌های PHP/cPanel است.'
    });
  });

  app.post('/api/database/setup', requireAuth, requireRoles('SYSTEM_ADMIN'), (req: Request, res: Response) => {
    const { db_host, db_user, db_name } = req.body || {};
    if (!db_host || !db_user || !db_name) {
      return res.status(400).json({ success: false, error: 'تمام فیلدها الزامی هستند.' });
    }
    return res.status(400).json({
      success: false,
      error: 'در محیط Node.js امکان پیکربندی مستقیم MySQL از این مسیر وجود ندارد.'
    });
  });

  // Single Session Management (Authenticated Caller Only)
  app.post('/api/session/register', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const unameLower = req.auth!.username.trim().toLowerCase();
    const sessionToken = req.auth!.sessionToken;
    const deviceInfo = String(req.body?.deviceInfo || req.headers['user-agent'] || 'Web Browser').slice(0, 250);
    const ip = getClientIp(req);

    store.upsertActiveSession(unameLower, sessionToken, deviceInfo, ip, Date.now());

    return res.status(200).json({
      success: true,
      username: req.auth!.username,
      sessionToken,
      timestamp: Date.now()
    });
  });

  app.post('/api/session/logout', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const unameLower = req.auth!.username.trim().toLowerCase();
    store.deleteActiveSession(unameLower, req.auth!.sessionToken);
    clearAuthCookie(req, res);
    return res.status(200).json({ success: true });
  });

  // Real-time Heartbeat & Incremental Key-Level Notification/Data Poll (JWT-Authenticated)
  app.post('/api/realtime/poll', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const { clientId = '', lastNotifTime = 0, lastDataUpdateTime = 0 } = req.body || {};
    const username = req.auth!.username;
    const unameLower = username.trim().toLowerCase();
    const userId = req.auth!.sub;
    const sessionToken = req.auth!.sessionToken;

    const currentActive = store.getActiveSession(unameLower);
    if (currentActive && currentActive.token !== sessionToken) {
      return res.status(200).json({
        success: true,
        sessionValid: false,
        reason: 'DUPLICATE_LOGIN',
        message: 'نشست کاربری شما در دستگاه دیگری باز شده است. هم‌زمان امکان حضور با یک نام کاربری در دو سیستم مجاز نمی‌باشد و این نشست پایان یافت.'
      });
    } else if (currentActive) {
      store.touchActiveSession(unameLower);
    } else {
      store.upsertActiveSession(unameLower, sessionToken, String(req.headers['user-agent'] || 'Web Browser').slice(0, 250), getClientIp(req), Date.now());
    }

    const newNotifs = store.getNotificationsForUser(userId, unameLower, Number(lastNotifTime) || 0);

    let changedData: Record<string, any> = {};
    let keyVersions: Record<string, number> = {};
    let hasDataChanges = false;

    if (Number(lastDataUpdateTime) > 0) {
      const delta = store.getChangedKvSince(Number(lastDataUpdateTime), String(clientId || ''));
      changedData = delta.changedData;
      keyVersions = delta.keyVersions;
      if (Object.keys(changedData).length > 0) {
        hasDataChanges = true;
        store.stripAndMigrateUsersInData(changedData, false);
      }
    }

    return res.status(200).json({
      success: true,
      sessionValid: true,
      serverTime: Date.now(),
      wipeEpoch: store.getWipeEpoch(),
      kvRevision: store.getKvRevision(),
      newNotifications: newNotifs,
      hasDataChanges,
      changedData: hasDataChanges ? changedData : {},
      keyVersions
    });
  });

  // Real-time Send Document Notification (Authenticated + Identity Bound + Atomic SQLite Write)
  app.post('/api/notifications/send', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const { notification, documentKey, documentData, clientId = '' } = req.body || {};
    if (!notification || !notification.id) {
      return res.status(400).json({ success: false, error: 'اطلاعات اعلان نامعتبر است.' });
    }

    const notifObj = {
      ...notification,
      fromUserId: req.auth!.sub,
      recipient_user_id: notification.toUserId || 'ALL',
      sender_user_id: req.auth!.sub,
      created_at: notification.createdAt || Date.now()
    };

    const protectedAdminKeys = new Set([
      'system_admin_users',
      'system_admin_organizations',
      'system_admin_access'
    ]);

    const docKeyStr = String(documentKey || '');
    const allowDocWrite =
      Boolean(docKeyStr && documentData !== undefined) &&
      (!protectedAdminKeys.has(docKeyStr) || req.auth!.role === 'SYSTEM_ADMIN');

    writeQueue = writeQueue.then(async () => {
      try {
        store.withTransaction(() => {
          store.addLiveNotification(notifObj);
          if (allowDocWrite) {
            let valToSave = documentData;
            if (docKeyStr === 'system_admin_users' && Array.isArray(valToSave)) {
              const tmp = { system_admin_users: valToSave };
              store.stripAndMigrateUsersInData(tmp, false);
              valToSave = tmp.system_admin_users;
            }
            store.applyDeltaKvChanges(
              { [docKeyStr]: { value: valToSave } },
              req.auth!.username,
              String(clientId || '')
            );
          }
        });
        if (allowDocWrite) {
          inMemoryBackup = null;
        }
      } catch (e) {
        console.warn('Error writing notification/docKey to SQLite:', e);
      }

      return res.status(200).json({
        success: true,
        id: notification.id,
        timestamp: Date.now()
      });
    });
  });

  // Protected Database Backup Retrieve Endpoint (Requires Auth, ETag Cached, Zero Plaintext Credentials)
  app.get('/api/database/backup', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const mode = String(req.query?.mode || '').toLowerCase();
      if (mode === 'full' && req.auth!.role !== 'SYSTEM_ADMIN') {
        return res.status(403).json({
          success: false,
          error: 'دریافت بکاپ کامل سیستمی فقط برای مدیر کل سیستم مجاز است.'
        });
      }

      const latestRevision = store.getKvRevision();
      if (!inMemoryBackup || inMemoryBackup.revision !== latestRevision) {
        inMemoryBackup = buildBackupCacheEntry();
      }

      if (inMemoryBackup.keysCount === 0) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        return res.status(200).json({
          success: true,
          empty: true,
          keysCount: 0,
          kvRevision: 0,
          wipeEpoch: store.getWipeEpoch(),
          data: {}
        });
      }

      res.setHeader('ETag', inMemoryBackup.etag);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');

      if (req.headers['if-none-match'] === inMemoryBackup.etag) {
        return res.status(304).end();
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.send(inMemoryBackup.rawJson);
    } catch (err: any) {
      console.error(`[${workerId}] Backup fetch error:`, err);
      return res.status(500).json({
        success: false,
        error: 'خطا در بارگذاری نسخه پشتیبان سرور.'
      });
    }
  });

  // Protected Server & Storage Stats (System Admin Only, Zero Local Paths Exposed)
  app.get('/api/database/stats', requireAuth, requireRoles('SYSTEM_ADMIN'), async (_req: Request, res: Response) => {
    const kvStats = store.getKvStats();
    res.status(200).json({
      status: 'ONLINE',
      storageEngine: 'SQLite WAL (ACID)',
      uptimeSeconds: Math.floor(process.uptime()),
      backupFile: {
        sizeKB: kvStats.sizeKB,
        keysCount: kvStats.keysCount,
        modifiedAt: kvStats.lastUpdated ? new Date(kvStats.lastUpdated).toISOString() : new Date().toISOString()
      },
      snapshotsCount: kvStats.snapshotsCount,
      lastSnapshotAt: kvStats.lastSnapshotAt ? new Date(kvStats.lastSnapshotAt).toISOString() : null,
      worker: workerId,
      clusterMode: SHOULD_CLUSTER,
      memoryUsageMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024)
    });
  });

  // =========================================================================
  // STATIC ASSET SERVING & SPA ROUTING
  // =========================================================================
  function bindStaticAndStart() {
    const distDir = path.resolve(__dirname, 'dist');
    const isProduction = process.env.NODE_ENV === 'production';

    if (isProduction && fs.existsSync(distDir)) {
      // Serve production static assets with fresh cache validation
      app.use(express.static(distDir, {
        etag: true,
        setHeaders: (res) => {
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        }
      }));

      // SPA fallback route (All non-API routes return index.html)
      app.use((_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    } else {
      if (fs.existsSync(distDir)) {
        app.use('/assets', express.static(path.join(distDir, 'assets'), {
          etag: true,
          maxAge: 0
        }));
      }

      // Development environment: Initialize Vite asynchronously after port 3000 is bound
      let viteInstance: any = null;
      let viteInitPromise: Promise<any> | null = null;
      const startViteInBackground = () => {
        if (viteInitPromise) return viteInitPromise;
        viteInitPromise = import('vite')
          .then(({ createServer }) =>
            createServer({
              server: { middlewareMode: true, hmr: false },
              appType: 'spa',
              root: __dirname,
            })
          )
          .then((v) => {
            viteInstance = v;
            return v;
          })
          .catch((err) => {
            console.warn('Vite middleware failed to initialize, falling back to static files:', err);
            return null;
          });
        return viteInitPromise;
      };

      app.use(async (req: Request, res: Response, next: NextFunction) => {
        if (req.originalUrl.startsWith('/api/')) return next();

        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');

        // Instant response for HEAD health probes on root
        if (req.method === 'HEAD' && (req.path === '/' || req.path === '/index.html')) {
          return res.status(200).set({ 'Content-Type': 'text/html' }).end();
        }

        // Wait briefly for Vite middleware on real browser requests so stale dist chunks are never mixed
        if (!viteInstance) {
          await Promise.race([
            startViteInBackground(),
            new Promise((resolve) => setTimeout(resolve, 12000)),
          ]);
        }

        if (!viteInstance) {
          const distIndex = path.join(distDir, 'index.html');
          if (fs.existsSync(distIndex)) {
            return res.sendFile(distIndex);
          }
          return res.sendFile(path.join(__dirname, 'index.html'));
        }

        viteInstance.middlewares(req, res, async (err?: any) => {
          if (err) return next(err);
          try {
            const htmlPath = path.resolve(__dirname, 'index.html');
            const template = fs.readFileSync(htmlPath, 'utf-8');
            const html = await viteInstance.transformIndexHtml(req.originalUrl, template);
            res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
          } catch (e) {
            next(e);
          }
        });
      });

      // Boosted Listen with 2048 backlog for instantaneous 1000-request bursts
      const server = app.listen(PORT, HOST, 2048, () => {
        console.log(`====================================================`);
        console.log(`🚀 سامانه جامع مدیریت و کنترل پروژه همیار`);
        console.log(`🌐 Server running on: http://${HOST}:${PORT}`);
        console.log(`👷 Instance: ${workerId} (PID: ${process.pid})`);
        console.log(`📦 Mode: ${process.env.NODE_ENV || 'development'}`);
        console.log(`📡 Healthcheck: http://${HOST}:${PORT}/api/health`);
        console.log(`⚡ Concurrency Capacity: 1000+ Concurrent Requests Ready`);
        console.log(`====================================================`);
        setTimeout(startViteInBackground, 50);
      });

      server.keepAliveTimeout = 65000;
      server.headersTimeout = 66000;
      server.maxConnections = 10000;

      const handleShutdown = (signal: string) => {
        console.log(`[${workerId}] Received ${signal}. Closing server gracefully...`);
        clearInterval(snapshotScheduler);
        store.close();
        server.close(() => {
          console.log(`[${workerId}] HTTP server closed successfully.`);
          process.exit(0);
        });
        setTimeout(() => {
          console.error(`[${workerId}] Forcefully shutting down.`);
          process.exit(1);
        }, 10000);
      };

      process.on('SIGTERM', () => handleShutdown('SIGTERM'));
      process.on('SIGINT', () => handleShutdown('SIGINT'));
      return;
    }

    // Boosted Listen with 2048 backlog for instantaneous 1000-request bursts (production branch)
    const server = app.listen(PORT, HOST, 2048, () => {
      console.log(`====================================================`);
      console.log(`🚀 سامانه جامع مدیریت و کنترل پروژه همیار`);
      console.log(`🌐 Server running on: http://${HOST}:${PORT}`);
      console.log(`👷 Instance: ${workerId} (PID: ${process.pid})`);
      console.log(`📦 Mode: ${process.env.NODE_ENV || 'development'}`);
      console.log(`📡 Healthcheck: http://${HOST}:${PORT}/api/health`);
      console.log(`⚡ Concurrency Capacity: 1000+ Concurrent Requests Ready`);
      console.log(`====================================================`);
    });

    // Tuning HTTP Keep-Alive & Connection pooling for high concurrency
    server.keepAliveTimeout = 65000; // 65 seconds
    server.headersTimeout = 66000;   // 66 seconds
    server.maxConnections = 10000;   // Allow up to 10,000 concurrent sockets

    // Graceful Shutdown
    const handleShutdown = (signal: string) => {
      console.log(`[${workerId}] Received ${signal}. Closing server gracefully...`);
      clearInterval(snapshotScheduler);
      store.close();
      server.close(() => {
        console.log(`[${workerId}] HTTP server closed successfully.`);
        process.exit(0);
      });
      // Force exit after 10s if connections refuse to close
      setTimeout(() => {
        console.error(`[${workerId}] Forcefully shutting down.`);
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => handleShutdown('SIGTERM'));
    process.on('SIGINT', () => handleShutdown('SIGINT'));
  }

  bindStaticAndStart();
}
