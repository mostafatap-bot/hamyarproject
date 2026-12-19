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
import {
  compareStatementsSequence,
  computeAdjustmentChapterValue,
  computeCbsStatementPeriodBreakdown,
  hasPostedAccountingJournalForStatement,
  isAdjustmentRecordApproved,
  isProjectAdjustmentDisabled,
  normalizeCbsCodeClean,
  recomputeUnitPriceStatementSnapshot,
  resolveAdjustmentNetAmount,
  resolveCbsAdjustmentConfig,
  resolveCbsRootEffectiveAmountFromBreakdown,
} from './services/financialCalculationEngine';
import { addDaysToShamsiDate } from './utils/dateUtils';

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

  // Server-side Contract Governance Guards (non-SYSTEM_ADMIN cannot bypass approval, delete contracts, or tamper audit logs)
  const ALLOWED_NON_ADMIN_AUDIT_EVENTS = new Set([
    'CONTRACT_CREATED_PENDING',
    'EDIT_REQUEST_SUBMITTED',
  ]);

  const mergeNonAdminContractAudits = (
    existingAudits: any[],
    incomingAudits: any[],
    actorUsername: string
  ): any[] => {
    const existingList = Array.isArray(existingAudits) ? existingAudits : [];
    const incomingList = Array.isArray(incomingAudits) ? incomingAudits : [];
    const existingIds = new Set<string>(
      existingList.map((a: any) => String(a?.id || '').trim()).filter(Boolean)
    );

    const newSafeEntries: any[] = [];
    for (const item of incomingList) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '').trim();
      if (!id || existingIds.has(id)) continue;
      if (!ALLOWED_NON_ADMIN_AUDIT_EVENTS.has(String(item.eventType || ''))) continue;
      existingIds.add(id);
      const { reviewedByName: _dropReviewer, ...rest } = item;
      newSafeEntries.push({
        ...rest,
        id,
        actorUsername,
        timestamp: Number(item.timestamp) || Date.now(),
      });
    }

    return [...newSafeEntries, ...existingList].slice(0, 1000);
  };

  const mergeNonAdminContractChangeRequests = (
    existingReqs: any[],
    incomingReqs: any[],
    actorUsername: string,
    isContractManager: boolean
  ): any[] => {
    const existingList = Array.isArray(existingReqs) ? existingReqs : [];
    if (!isContractManager) return existingList;

    const incomingList = Array.isArray(incomingReqs) ? incomingReqs : [];
    const existingIds = new Set<string>(
      existingList.map((r: any) => String(r?.id || '').trim()).filter(Boolean)
    );

    const newPending: any[] = [];
    for (const reqItem of incomingList) {
      if (!reqItem || typeof reqItem !== 'object') continue;
      const id = String(reqItem.id || '').trim();
      if (!id || existingIds.has(id)) continue;
      const reqType = String(reqItem.requestType || '');
      if (reqType !== 'EDIT' && reqType !== 'ARCHIVE' && reqType !== 'RESTORE') continue;
      existingIds.add(id);
      newPending.push({
        ...reqItem,
        id,
        status: 'PENDING',
        requestedByUsername: actorUsername,
        requestedAt: Number(reqItem.requestedAt) || Date.now(),
        reviewedByUsername: undefined,
        reviewedByName: undefined,
        reviewedAt: undefined,
        reviewedShamsiDate: undefined,
        reviewNote: undefined,
      });
    }

    return [...newPending, ...existingList];
  };

  const OPERATIONAL_PROGRESS_FIELDS = [
    'financialProgress',
    'approvedCumulativeAmount',
    'approvedAdjustmentAmount',
    'wbsScheduleMapping',
    'cbsMapping',
    'updatedAt',
  ] as const;

  const normalizeCbsCodeOnServer = (code: unknown): string => {
    const raw = String(code ?? '')
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/\s+/g, '')
      .trim();
    return raw.replace(/\.+$/g, '');
  };

  const isBreakdownContractTypeOnServer = (contractType: unknown): boolean => {
    const t = String(contractType || '').trim().toUpperCase();
    if (!t) return false;
    return (
      t === 'CBS' ||
      t === 'LUMP_SUM' ||
      t === 'COST_PLUS' ||
      t === 'WBS' ||
      t.includes('CBS') ||
      t.includes('LUMP') ||
      t.includes('COST_PLUS') ||
      t.includes('ساختار') ||
      t.includes('مقطوع') ||
      t.includes('سرجمع') ||
      t.includes('مدیریت پیمان')
    );
  };

  const getVariationClauseRefOnServer = (contractType: unknown): string => {
    const t = String(contractType || '').trim().toUpperCase();
    if (t === 'LUMP_SUM' || t.includes('مقطوع') || t.includes('سرجمع')) {
      return 'بخشنامه ۶۴۰۵ سرجمع (تغییر محدوده و مقادیر)';
    }
    if (t === 'COST_PLUS' || t.includes('مدیریت پیمان')) {
      return 'قرارداد مدیریت پیمان (کنترل سقف GMP)';
    }
    if (t === 'CBS' || t === 'WBS' || t.includes('ساختار')) {
      return 'ماده ۲۲ شرایط عمومی پیمان EPC (نشریه ۵۴۹۰)';
    }
    return 'ماده ۲۹ شرایط عمومی پیمان (نشریه ۴۳۱۱)';
  };

  const clampDurationDaysOnServer = (raw: unknown): number => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return 0;
    return Math.max(-3650, Math.min(3650, Math.round(n)));
  };

  const resolveVariationDurationDaysOnServer = (vo: any): number => {
    if (!vo || typeof vo !== 'object') return 0;
    return clampDurationDaysOnServer(
      vo.employerTimeImpactDays ??
        vo.consultantTimeImpactDays ??
        vo.timeImpactDays ??
        vo.durationDifference ??
        0
    );
  };

  const isVariationDescendantCodeOnServer = (ancestorCode: string, candidateCode: string): boolean => {
    const a = normalizeCbsCodeOnServer(ancestorCode);
    const c = normalizeCbsCodeOnServer(candidateCode);
    if (!a || !c || a === c) return false;
    if (c.startsWith(`${a}.`)) return true;
    const pParts = a.split('.');
    const cParts = c.split('.');
    if (cParts.length === pParts.length) {
      const pLast = pParts[pParts.length - 1];
      const cLast = cParts[cParts.length - 1];
      if (
        (pLast === '00' || pLast === '0' || pLast === '000') &&
        !(cLast === '00' || cLast === '0' || cLast === '000') &&
        pParts.slice(0, -1).join('.') === cParts.slice(0, -1).join('.')
      ) {
        return true;
      }
    }
    return false;
  };

  const buildFrozenVariationsByProjectOnServer = (
    variations?: any[]
  ): Map<string, Map<string, any>> => {
    const map = new Map<string, Map<string, any>>();
    if (!Array.isArray(variations)) return map;
    for (const v of variations) {
      if (!v || typeof v !== 'object' || v.isArchived === true) continue;
      const vid = String(v.id || '').trim();
      const pid = String(v.projectId || '').trim();
      if (!vid || !pid) continue;
      const st = String(v.status || v.workflowStatus || '').trim().toUpperCase();
      const isFrozen =
        v.isFinalFrozen === true ||
        v.isFrozen === true ||
        v.finalFrozen === true ||
        st === 'FINAL_APPROVED' ||
        st === 'APPROVED_FINAL';
      if (!isFrozen) continue;
      if (!map.has(pid)) map.set(pid, new Map<string, any>());
      map.get(pid)!.set(vid, v);
    }
    return map;
  };

  const buildAllActiveVariationIdsByProjectOnServer = (
    variations?: any[]
  ): Map<string, Set<string>> => {
    const map = new Map<string, Set<string>>();
    if (!Array.isArray(variations)) return map;
    for (const v of variations) {
      if (!v || typeof v !== 'object' || v.isArchived === true) continue;
      const vid = String(v.id || '').trim();
      const pid = String(v.projectId || '').trim();
      if (!vid || !pid) continue;
      if (!map.has(pid)) map.set(pid, new Set<string>());
      map.get(pid)!.add(vid);
    }
    return map;
  };

  const buildFrozenVariationIdsByProjectOnServer = (variations?: any[]): Map<string, Set<string>> => {
    const fullMap = buildFrozenVariationsByProjectOnServer(variations);
    const idMap = new Map<string, Set<string>>();
    for (const [pid, voMap] of fullMap.entries()) {
      idMap.set(pid, new Set<string>(voMap.keys()));
    }
    return idMap;
  };

  const computeServerBreakdownVariationSummary = (
    voItems: any[],
    existingProjNodes: any[] = [],
    projectInitialBudget = 0,
    voId = ''
  ) => {
    const items = Array.isArray(voItems) ? voItems : [];
    const parentCodeSet = new Set<string>();
    for (const p of items) {
      const pCode = String(p?.code || '').trim();
      if (!pCode) continue;
      if (items.some((c) => isVariationDescendantCodeOnServer(pCode, String(c?.code || '')))) {
        parentCodeSet.add(pCode);
      }
    }

    const existingByNormCode = new Map<string, any>();
    for (const n of Array.isArray(existingProjNodes) ? existingProjNodes : []) {
      const nc = normalizeCbsCodeOnServer(n?.code);
      if (nc && !existingByNormCode.has(nc)) existingByNormCode.set(nc, n);
    }

    const leafByNormCode = new Map<
      string,
      {
        code: string;
        normCode: string;
        title: string;
        unit: string;
        quantity: number;
        unitPrice: number;
        budget: number;
        weightPercent: number;
        origBudget: number;
        isLumpSumRow: boolean;
      }
    >();

    let totalOrigBudget = 0;
    let totalFinalBudget = 0;

    for (const vItem of items) {
      const rawCode = String(vItem?.code || '').trim();
      const normCode = normalizeCbsCodeOnServer(rawCode);
      if (!normCode || parentCodeSet.has(rawCode)) continue;

      const existing = existingByNormCode.get(normCode) || null;
      const isAddedByThisVo =
        Boolean(voId && existing && String(existing.addedViaVariationId || '').trim() === voId);
      const isExplicitlyNewItem =
        Boolean(vItem.isNewItem) ||
        isAddedByThisVo ||
        (vItem.originalQty !== undefined &&
          Number(vItem.originalQty) === 0 &&
          (vItem.originalAmount === undefined || Number(vItem.originalAmount) === 0));

      const origQty = isExplicitlyNewItem
        ? 0
        : Number(
            vItem.originalQty !== undefined && Number.isFinite(Number(vItem.originalQty))
              ? vItem.originalQty
              : existing?.quantity ?? 0
          );
      const finalQty = Math.max(
        0,
        Number(vItem.employerQty ?? vItem.consultantQty ?? vItem.contractorQty ?? origQty ?? 0) || 0
      );
      const rawUp = Number(
        vItem.unitPrice ||
          existing?.unitPrice ||
          (existing && Number(existing.quantity || 0) > 0
            ? Number(existing.budget || 0) / Number(existing.quantity)
            : 0)
      );
      const unitPrice = Number.isFinite(rawUp) && rawUp > 0 ? rawUp : 0;
      const isLump = Boolean(vItem.isLumpSumRow) || unitPrice <= 0;
      const explicitFinalAmt =
        vItem.employerAmount ?? vItem.consultantAmount ?? vItem.contractorAmount;

      const origBudget = isExplicitlyNewItem
        ? 0
        : vItem.originalAmount !== undefined && Number(vItem.originalAmount) > 0
          ? Math.round(Number(vItem.originalAmount))
          : existing
            ? Math.round(Number(existing.budget || 0))
            : unitPrice > 0
              ? Math.round(origQty * unitPrice)
              : 0;

      const finalWeightRaw = Number(
        vItem.employerWeightFactor ??
          vItem.consultantWeightFactor ??
          vItem.contractorWeightFactor ??
          vItem.weightFactor ??
          existing?.weightPercent ??
          0
      );
      const finalWeight = Number.isFinite(finalWeightRaw) ? Math.min(100, Math.max(0, finalWeightRaw)) : 0;

      let effBudget = 0;
      if (isLump && explicitFinalAmt !== undefined && Number.isFinite(Number(explicitFinalAmt))) {
        effBudget = Math.max(0, Math.round(Number(explicitFinalAmt)));
      } else if (unitPrice > 0) {
        effBudget = Math.max(0, Math.round(unitPrice * finalQty));
      } else if (explicitFinalAmt !== undefined && Number.isFinite(Number(explicitFinalAmt))) {
        effBudget = Math.max(0, Math.round(Number(explicitFinalAmt)));
      } else if (finalWeight > 0 && projectInitialBudget > 0) {
        effBudget = Math.max(0, Math.round((finalWeight / 100) * projectInitialBudget));
      } else if (existing) {
        effBudget = Math.max(0, Math.round(Number(existing.budget || 0)));
      }

      totalOrigBudget += origBudget;
      totalFinalBudget += effBudget;

      leafByNormCode.set(normCode, {
        code: normCode,
        normCode,
        title: typeof vItem.description === 'string' && vItem.description.trim()
          ? vItem.description.trim().slice(0, 1000)
          : String(existing?.title || `ردیف ${normCode}`).slice(0, 1000),
        unit: typeof vItem.unit === 'string' && vItem.unit.trim()
          ? vItem.unit.trim().slice(0, 60)
          : String(existing?.unit || 'مقطوع').slice(0, 60),
        quantity: isLump ? (finalQty > 0 ? finalQty : 1) : finalQty,
        unitPrice: isLump
          ? effBudget
          : unitPrice > 0
            ? unitPrice
            : finalQty > 0
              ? Math.round(effBudget / finalQty)
              : effBudget,
        budget: effBudget,
        weightPercent: finalWeight,
        origBudget,
        isLumpSumRow: isLump,
      });
    }

    return {
      leafByNormCode,
      totalOrigBudget: Math.round(totalOrigBudget),
      totalFinalBudget: Math.round(totalFinalBudget),
      netAmountDelta: Math.round(totalFinalBudget - totalOrigBudget),
    };
  };

  const resolveBreakdownVariationMultiplierOnServer = (
    project: any,
    item?: any,
    existingNode?: any
  ): number => {
    const cType = String(project?.contractType || '').trim().toUpperCase();
    if (cType === 'LUMP_SUM' || cType.includes('مقطوع') || cType.includes('سرجمع')) {
      const t = String(item?.itemType || '').trim().toUpperCase();
      if (t === 'STARRED' || t === 'INVOICE') {
        const ic = Number(item?.independentCoefficient || 1);
        return Number.isFinite(ic) && ic > 0 ? ic : 1;
      }
      const ls = project?.lumpSumTerms;
      const coef =
        ls?.variationCoefficient !== undefined
          ? Number(ls.variationCoefficient)
          : ls?.variationPlusMinusPercent !== undefined
            ? 1 + Number(ls.variationPlusMinusPercent) / 100
            : 1;
      return Number.isFinite(coef) && coef > 0 ? coef : 1;
    }
    if (cType === 'COST_PLUS' || cType.includes('مدیریت پیمان')) {
      const feePct = Number(
        existingNode?.costPlusFeePercent ??
          project?.costPlusTerms?.baseManagementFeePercent ??
          project?.costPlusTerms?.managementFeePercent ??
          project?.costPlusFeePercent ??
          12
      );
      return Number((1 + (Number.isFinite(feePct) && feePct >= 0 ? feePct : 12) / 100).toFixed(4));
    }
    return 1;
  };

  const computeAuthoritativeVariationAmountDeltaOnServer = (
    vo: any,
    project: any,
    existingProjNodes: any[] = []
  ): number => {
    if (!vo || typeof vo !== 'object') return 0;
    const items = Array.isArray(vo.items) ? vo.items : [];
    if (isBreakdownContractTypeOnServer(project?.contractType)) {
      const summary = computeServerBreakdownVariationSummary(
        items,
        existingProjNodes,
        Number(project?.initialBudget || 0),
        String(vo.id || '').trim()
      );
      let weightedDelta = 0;
      for (const [normCode, leaf] of summary.leafByNormCode.entries()) {
        const vItem = items.find((i: any) => normalizeCbsCodeOnServer(i?.code) === normCode);
        const existingNode = existingProjNodes.find(
          (n: any) => normalizeCbsCodeOnServer(n?.code) === normCode
        );
        const mult = resolveBreakdownVariationMultiplierOnServer(project, vItem, existingNode);
        weightedDelta += (leaf.budget - leaf.origBudget) * mult;
      }
      return Math.round(weightedDelta);
    }
    if (Number.isFinite(Number(vo.netAmountDelta))) {
      return Math.round(Number(vo.netAmountDelta));
    }
    let delta = 0;
    for (const it of items) {
      if (!it || typeof it !== 'object') continue;
      const origQ = Number(it.originalQty || 0);
      const effQ = Number(it.employerQty ?? it.consultantQty ?? it.contractorQty ?? origQ);
      const up = Number(it.unitPrice || 0);
      const ic = Number(it.independentCoefficient || 1);
      delta += (effQ - origQ) * up * (Number.isFinite(ic) && ic > 0 ? ic : 1);
    }
    return Math.round(delta);
  };

  const isActorProjectOwnerOnServer = (
    project: any,
    actorOrgId: string,
    actorUsername: string
  ): boolean => {
    if (!project || typeof project !== 'object') return false;
    const orgTrim = String(actorOrgId || '').trim();
    const userLower = String(actorUsername || '').trim().toLowerCase();
    if (orgTrim) {
      if (
        String(project.employerOrgId || '').trim() === orgTrim ||
        String(project.createdByOrgId || '').trim() === orgTrim ||
        String(project.ownerOrgId || '').trim() === orgTrim
      ) {
        return true;
      }
    }
    if (userLower && String(project.createdByUsername || '').trim().toLowerCase() === userLower) {
      return true;
    }
    return false;
  };

  const resolveActorContractFlagsOnServer = (
    actorRole: string,
    actorOrgType: string,
    actorUserRecord: any
  ): {
    isEmployerActor: boolean;
    isOrgLeadership: boolean;
    isEmployerContractManager: boolean;
  } => {
    const isEmployerActor = String(actorOrgType || '').trim().toUpperCase() === 'EMPLOYER';
    const jobLevel = String(actorUserRecord?.jobLevel || '').trim();
    const jobTitle = String(actorUserRecord?.jobTitle || '').trim();
    const isOrgLeadership =
      actorRole === 'ORG_ADMIN' ||
      actorRole === 'ORG_MANAGER' ||
      jobLevel.includes('مدیر پروژه') ||
      jobTitle.includes('مدیر پروژه') ||
      jobLevel.includes('مدیر ارشد سازمان') ||
      jobTitle.includes('مدیر ارشد سازمان') ||
      jobLevel.includes('سرپرست کارگاه') ||
      jobTitle.includes('سرپرست کارگاه');
    const isEmployerContractManager = isEmployerActor && isOrgLeadership;
    return { isEmployerActor, isOrgLeadership, isEmployerContractManager };
  };

  const mergeNonAdminProjects = (
    existingProjects: any[],
    incomingProjects: any[],
    actorUsername: string,
    isEmployerContractManager: boolean,
    options?: {
      isEmployerActor?: boolean;
      actorOrgId?: string;
      allowedProjectIds?: Set<string>;
      effectiveVariations?: any[];
      existingCbsNodes?: any[];
    }
  ): any[] => {
    const existingList = Array.isArray(existingProjects) ? existingProjects : [];
    const incomingList = Array.isArray(incomingProjects) ? incomingProjects : [];
    const isEmployerActor = options?.isEmployerActor === true;
    const actorOrgId = String(options?.actorOrgId || '').trim();
    const allowedProjectIds = options?.allowedProjectIds;
    const frozenVoMapByProject = buildFrozenVariationsByProjectOnServer(options?.effectiveVariations);
    const activeVoIdsByProject = buildAllActiveVariationIdsByProjectOnServer(options?.effectiveVariations);
    const cbsNodesAll = Array.isArray(options?.existingCbsNodes) ? options!.existingCbsNodes! : [];

    const incomingMap = new Map<string, any>();
    for (const p of incomingList) {
      const pid = String(p?.id || '').trim();
      if (pid) incomingMap.set(pid, p);
    }

    const handledIds = new Set<string>();
    const merged: any[] = [];

    // 1. Preserve ALL existing contracts verbatim; never allow non-admin delete, archive, approval-bypass, or cross-tenant edit
    for (const existing of existingList) {
      const pid = String(existing?.id || '').trim();
      if (!pid) {
        merged.push(existing);
        continue;
      }
      handledIds.add(pid);
      const inc = incomingMap.get(pid);
      const isOperational =
        existing.status !== 'ARCHIVED' &&
        existing.approvalStatus !== 'PENDING_APPROVAL' &&
        existing.approvalStatus !== 'REJECTED';

      const canReviseOwnPendingDraft =
        Boolean(inc) &&
        isEmployerContractManager &&
        (existing.approvalStatus === 'PENDING_APPROVAL' || existing.approvalStatus === 'REJECTED') &&
        isActorProjectOwnerOnServer(existing, actorOrgId, actorUsername);

      if (canReviseOwnPendingDraft) {
        // Authorized Employer contract manager may revise ONLY their own org's unapproved/rejected draft, forced to PENDING_APPROVAL
        merged.push({
          ...inc,
          id: pid,
          status: 'REGISTERED',
          approvalStatus: 'PENDING_APPROVAL',
          employerOrgId: existing.employerOrgId || inc.employerOrgId || actorOrgId || undefined,
          createdByOrgId: existing.createdByOrgId || actorOrgId || undefined,
          createdByUsername: existing.createdByUsername || actorUsername,
          submittedForApprovalAt: Number(inc.submittedForApprovalAt) || Date.now(),
          submittedForApprovalBy: inc.submittedForApprovalBy || actorUsername,
          approvedBy: undefined,
          approvedAt: undefined,
          approvedShamsiDate: undefined,
          rejectionReason: undefined,
        });
      } else if (inc && isOperational && (!allowedProjectIds || allowedProjectIds.has(pid))) {
        const safeUpdate: Record<string, any> = { ...existing };
        for (const field of OPERATIONAL_PROGRESS_FIELDS) {
          if (inc[field] !== undefined) {
            safeUpdate[field] = inc[field];
          }
        }
        // Employer may sync operational BOQ snapshot and upsert ONLY server-verified frozen Variation Order revisions
        if (isEmployerActor) {
          if (Array.isArray(inc.boqEstimateItems)) {
            safeUpdate.boqEstimateItems = inc.boqEstimateItems;
          }
          const frozenVoMap = frozenVoMapByProject.get(pid);
          const activeVoIds = activeVoIdsByProject.get(pid);
          const projCbsNodes = cbsNodesAll.filter((n: any) => String(n?.projectId || '').trim() === pid);
          if (Array.isArray(inc.revisions)) {
            const defaultClauseRef = getVariationClauseRefOnServer(existing.contractType);
            const incomingRevIds = new Set(
              inc.revisions.map((r: any) => String(r?.id || '').trim()).filter(Boolean)
            );
            // Retain existing revisions, allowing removal of a rev_vo_<id> ONLY if its source VO no longer exists (cascade delete rollback)
            let totalDurationDelta = 0;
            let nextRevs = (Array.isArray(existing.revisions) ? [...existing.revisions] : []).filter((r: any) => {
              if (r?.sourceOrigin === 'TECHNICAL_OFFICE_VARIATION') {
                const vid = String(r?.sourceVariationId || '').trim();
                const rid = String(r?.id || '').trim();
                if (vid && (!activeVoIds || !activeVoIds.has(vid)) && !incomingRevIds.has(rid)) {
                  totalDurationDelta -= clampDurationDaysOnServer(r?.durationDifference);
                  return false;
                }
              }
              return true;
            });

            if (frozenVoMap && frozenVoMap.size > 0) {
              for (const rawRev of inc.revisions) {
                if (!rawRev || typeof rawRev !== 'object') continue;
                if (rawRev.sourceOrigin !== 'TECHNICAL_OFFICE_VARIATION') continue;
                const voId = String(rawRev.sourceVariationId || '').trim();
                const frozenVo = voId ? frozenVoMap.get(voId) : undefined;
                if (!voId || !frozenVo) continue;
                const expectedId = `rev_vo_${voId}`;
                if (String(rawRev.id || '').trim() !== expectedId) continue;

                const authoritativeAmtDiff = computeAuthoritativeVariationAmountDeltaOnServer(
                  frozenVo,
                  existing,
                  projCbsNodes
                );
                const authoritativeDurationDays = resolveVariationDurationDaysOnServer(frozenVo);
                const existingSameRev = nextRevs.find(
                  (r: any) => String(r?.id || '') === expectedId || String(r?.sourceVariationId || '') === voId
                );
                const prevDurationDays = clampDurationDaysOnServer(existingSameRev?.durationDifference);
                totalDurationDelta += authoritativeDurationDays - prevDurationDays;

                const safeRevType = rawRev.type === 'SCOPE_CHANGE' ? 'SCOPE_CHANGE' : 'AMENDMENT';
                const cleanRev = {
                  id: expectedId,
                  version: typeof rawRev.version === 'string' ? rawRev.version.trim().slice(0, 160) : `ابلاغیه تغییر مقادیر`,
                  type: safeRevType,
                  date: typeof rawRev.date === 'string' ? rawRev.date.trim().slice(0, 32) : String(frozenVo.date || ''),
                  approvedDate: typeof rawRev.approvedDate === 'string' ? rawRev.approvedDate.trim().slice(0, 32) : '',
                  changesDescription: typeof rawRev.changesDescription === 'string' ? rawRev.changesDescription.slice(0, 2000) : '',
                  amountDifference: authoritativeAmtDiff,
                  durationDifference: authoritativeDurationDays,
                  status: 'APPROVED',
                  orderNumber: typeof rawRev.orderNumber === 'string' ? rawRev.orderNumber.trim().slice(0, 120) : String(frozenVo.directiveNumber || frozenVo.number || ''),
                  clauseRef: defaultClauseRef,
                  sourceVariationId: voId,
                  sourceOrigin: 'TECHNICAL_OFFICE_VARIATION',
                };
                nextRevs = nextRevs.filter(
                  (r: any) => String(r?.id || '') !== expectedId && String(r?.sourceVariationId || '') !== voId
                );
                nextRevs.push(cleanRev);
              }
            }
            safeUpdate.revisions = nextRevs;
            if (totalDurationDelta !== 0 && typeof existing.endDate === 'string' && existing.endDate.trim()) {
              safeUpdate.endDate = addDaysToShamsiDate(existing.endDate, totalDurationDelta);
            }
          }
        }
        merged.push(safeUpdate);
      } else {
        merged.push(existing);
      }
    }

    // 2. Allow ONLY Employer contract managers to register NEW contracts strictly as PENDING_APPROVAL owned by their org
    if (isEmployerContractManager) {
      const newlyAdded: any[] = [];
      for (const inc of incomingList) {
        const pid = String(inc?.id || '').trim();
        if (!pid || handledIds.has(pid)) continue;
        handledIds.add(pid);
        newlyAdded.push({
          ...inc,
          id: pid,
          status: 'REGISTERED',
          approvalStatus: 'PENDING_APPROVAL',
          employerOrgId: inc.employerOrgId || actorOrgId || undefined,
          createdByOrgId: actorOrgId || inc.createdByOrgId || undefined,
          createdByUsername: actorUsername,
          submittedForApprovalAt: Number(inc.submittedForApprovalAt) || Date.now(),
          submittedForApprovalBy: inc.submittedForApprovalBy || actorUsername,
          approvedBy: undefined,
          approvedAt: undefined,
          approvedShamsiDate: undefined,
          rejectionReason: undefined,
        });
      }
      if (newlyAdded.length > 0) {
        return [...newlyAdded, ...merged];
      }
    }

    return merged;
  };

  const mergeNonAdminSystemProjects = (
    existingSysProjects: any[],
    incomingSysProjects: any[],
    actorUsername: string,
    actorOrgId: string,
    isEmployerContractManager: boolean,
    mergedProjects?: any[]
  ): any[] => {
    const existingList = Array.isArray(existingSysProjects) ? existingSysProjects : [];
    const incomingList = Array.isArray(incomingSysProjects) ? incomingSysProjects : [];
    const existingIds = new Set<string>(
      existingList.map((p: any) => String(p?.id || '').trim()).filter(Boolean)
    );

    if (!isEmployerContractManager) return existingList;

    const ownedPendingIds = new Set<string>();
    if (Array.isArray(mergedProjects)) {
      for (const p of mergedProjects) {
        const pid = String(p?.id || '').trim();
        if (!pid) continue;
        if (
          (p.approvalStatus === 'PENDING_APPROVAL' || p.approvalStatus === 'REJECTED') &&
          isActorProjectOwnerOnServer(p, actorOrgId, actorUsername)
        ) {
          ownedPendingIds.add(pid);
        }
      }
    }

    const added: any[] = [];
    for (const inc of incomingList) {
      const pid = String(inc?.id || '').trim();
      if (!pid || existingIds.has(pid)) continue;
      if (ownedPendingIds.size > 0 && !ownedPendingIds.has(pid)) continue;
      existingIds.add(pid);
      added.push({
        ...inc,
        id: pid,
        isActive: false,
        status: 'REGISTERED',
        createdByOrgId: actorOrgId || inc.createdByOrgId || undefined,
        createdByUsername: actorUsername,
      });
    }
    return added.length > 0 ? [...added, ...existingList] : existingList;
  };

  const mergeNonAdminSystemAccess = (
    existingAccess: any[],
    incomingAccess: any[],
    actorOrgId: string,
    actorUsername: string,
    isEmployerContractManager: boolean,
    existingProjects: any[],
    mergedProjects: any[]
  ): any[] => {
    const existingList = Array.isArray(existingAccess) ? existingAccess : [];
    if (!isEmployerContractManager || !Array.isArray(incomingAccess)) {
      return existingList;
    }

    const existingApprovedIds = new Set<string>();
    for (const p of Array.isArray(existingProjects) ? existingProjects : []) {
      const pid = String(p?.id || '').trim();
      if (!pid) continue;
      if (p.approvalStatus !== 'PENDING_APPROVAL' && p.approvalStatus !== 'REJECTED') {
        existingApprovedIds.add(pid);
      }
    }

    // Only allow Employer Contract Managers to write org access entries for THEIR OWN pending/rejected contract drafts
    const ownedPendingProjMap = new Map<string, any>();
    for (const p of Array.isArray(mergedProjects) ? mergedProjects : []) {
      const pid = String(p?.id || '').trim();
      if (!pid || existingApprovedIds.has(pid)) continue;
      if (
        (p.approvalStatus === 'PENDING_APPROVAL' || p.approvalStatus === 'REJECTED') &&
        isActorProjectOwnerOnServer(p, actorOrgId, actorUsername)
      ) {
        ownedPendingProjMap.set(pid, p);
      }
    }

    if (ownedPendingProjMap.size === 0) {
      return existingList;
    }

    // Preserve ALL existing access rows for projects outside ownedPendingProjMap verbatim
    const preserved = existingList.filter((a: any) => {
      const pid = String(a?.projectId || '').trim();
      return !ownedPendingProjMap.has(pid);
    });

    const addedForOwnedPending: any[] = [];
    const seenPairs = new Set<string>();
    for (const inc of incomingAccess) {
      if (!inc || typeof inc !== 'object') continue;
      const pid = String(inc.projectId || '').trim();
      const oid = String(inc.orgId || '').trim();
      if (!pid || !oid || !ownedPendingProjMap.has(pid)) continue;
      const proj = ownedPendingProjMap.get(pid);
      const validOrgs = new Set(
        [proj.employerOrgId, proj.consultantOrgId, proj.contractorOrgId, actorOrgId]
          .map((x) => String(x || '').trim())
          .filter(Boolean)
      );
      if (!validOrgs.has(oid)) continue;
      const pairKey = `${oid}::${pid}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      addedForOwnedPending.push({
        id: String(inc.id || `acc_${oid}_${pid}`).trim(),
        orgId: oid,
        projectId: pid,
        isActive: inc.isActive !== false,
      });
    }

    // Retain existing rows for owned pending projects if incoming didn't send any for that project
    const projectsWithIncoming = new Set(addedForOwnedPending.map((a) => String(a.projectId).trim()));
    for (const ex of existingList) {
      const pid = String(ex?.projectId || '').trim();
      if (ownedPendingProjMap.has(pid) && !projectsWithIncoming.has(pid)) {
        preserved.push(ex);
      }
    }

    return [...preserved, ...addedForOwnedPending];
  };

  const mergeNonAdminCbsContracts = (
    existingContracts: any[],
    incomingContracts: any[],
    existingProjects: any[],
    mergedProjects: any[],
    allowedProjectIds: Set<string>,
    actorOrgId: string,
    actorUsername: string,
    isEmployerContractManager: boolean,
    isEmployerActor = false,
    effectiveVariations: any[] = [],
    effectiveCbsNodes: any[] = []
  ): any[] => {
    const existingList = Array.isArray(existingContracts) ? existingContracts : [];
    const incomingList = Array.isArray(incomingContracts) ? incomingContracts : [];
    const projMap = new Map<string, any>();
    for (const p of Array.isArray(existingProjects) ? existingProjects : []) {
      const pid = String(p?.id || '').trim();
      if (pid) projMap.set(pid, p);
    }
    const mergedProjMap = new Map<string, any>();
    for (const p of Array.isArray(mergedProjects) ? mergedProjects : []) {
      const pid = String(p?.id || '').trim();
      if (pid) mergedProjMap.set(pid, p);
    }

    const frozenVoMapByProject = buildFrozenVariationsByProjectOnServer(effectiveVariations);
    const activeVoIdsByProject = buildAllActiveVariationIdsByProjectOnServer(effectiveVariations);

    const incomingMap = new Map<string, any>();
    for (const c of incomingList) {
      const cid = String(c?.id || '').trim();
      if (cid) incomingMap.set(cid, c);
    }

    const handledIds = new Set<string>();
    const merged: any[] = [];

    // 1. Existing CBS contracts: non-SYSTEM_ADMIN can NEVER delete or alter core baseline/org bindings
    for (const existing of existingList) {
      const cid = String(existing?.id || '').trim();
      const pid = String(existing?.projectId || '').trim();
      if (!cid) {
        merged.push(existing);
        continue;
      }
      handledIds.add(cid);
      const inc = incomingMap.get(cid);
      if (!inc) {
        merged.push(existing);
        continue;
      }

      const proj = projMap.get(pid) || mergedProjMap.get(pid);
      if (!proj) {
        merged.push(existing);
        continue;
      }

      if (proj.status === 'ARCHIVED') {
        merged.push(existing);
        continue;
      }

      const isPendingOrRejected =
        proj.approvalStatus === 'PENDING_APPROVAL' || proj.approvalStatus === 'REJECTED';

      if (isPendingOrRejected) {
        if (isEmployerContractManager && isActorProjectOwnerOnServer(proj, actorOrgId, actorUsername)) {
          merged.push({
            ...inc,
            id: cid,
            projectId: pid,
            status: 'REGISTERED',
            employerOrgId: proj.employerOrgId || inc.employerOrgId || actorOrgId || undefined,
            createdByOrgId: existing.createdByOrgId || actorOrgId || undefined,
            createdByUsername: existing.createdByUsername || actorUsername,
          });
        } else {
          merged.push(existing);
        }
        continue;
      }

      // Operational contract: Employer may sync verified frozen VO revisions, derived currentAmount, and synced cbsMapping
      if (isEmployerActor && allowedProjectIds.has(pid)) {
        const frozenVoMap = frozenVoMapByProject.get(pid);
        const activeVoIds = activeVoIdsByProject.get(pid);
        const projCbsNodes = Array.isArray(effectiveCbsNodes)
          ? effectiveCbsNodes.filter((n: any) => String(n?.projectId || '').trim() === pid)
          : [];

        let nextRevisions = Array.isArray(existing.revisions) ? [...existing.revisions] : [];
        let revisionsChanged = false;
        let totalDurationDelta = 0;

        if (Array.isArray(inc.revisions)) {
          const incomingRevIds = new Set(
            inc.revisions.map((r: any) => String(r?.id || '').trim()).filter(Boolean)
          );
          const beforeLen = nextRevisions.length;
          nextRevisions = nextRevisions.filter((r: any) => {
            if (r?.sourceOrigin === 'TECHNICAL_OFFICE_VARIATION') {
              const vid = String(r?.sourceVariationId || '').trim();
              const rid = String(r?.id || '').trim();
              if (vid && (!activeVoIds || !activeVoIds.has(vid)) && !incomingRevIds.has(rid)) {
                totalDurationDelta -= clampDurationDaysOnServer(r?.durationDifference);
                return false;
              }
            }
            return true;
          });
          if (nextRevisions.length !== beforeLen) revisionsChanged = true;

          if (frozenVoMap && frozenVoMap.size > 0) {
            const defaultClauseRef = getVariationClauseRefOnServer(proj.contractType || existing.type);
            for (const rawRev of inc.revisions) {
              if (!rawRev || typeof rawRev !== 'object') continue;
              if (rawRev.sourceOrigin !== 'TECHNICAL_OFFICE_VARIATION') continue;
              const voId = String(rawRev.sourceVariationId || '').trim();
              const frozenVo = voId ? frozenVoMap.get(voId) : undefined;
              if (!voId || !frozenVo) continue;
              const expectedId = `rev_vo_${voId}`;
              if (String(rawRev.id || '').trim() !== expectedId) continue;

              const amtDiff = computeAuthoritativeVariationAmountDeltaOnServer(
                frozenVo,
                proj,
                projCbsNodes
              );
              const authoritativeDurationDays = resolveVariationDurationDaysOnServer(frozenVo);
              const existingSameRev = nextRevisions.find(
                (r: any) => String(r?.id || '') === expectedId || String(r?.sourceVariationId || '') === voId
              );
              const prevDurationDays = clampDurationDaysOnServer(existingSameRev?.durationDifference);
              totalDurationDelta += authoritativeDurationDays - prevDurationDays;

              const cleanRev = {
                id: expectedId,
                version: typeof rawRev.version === 'string' ? rawRev.version.trim().slice(0, 160) : `ابلاغیه تغییر مقادیر`,
                type: rawRev.type === 'SCOPE_CHANGE' ? 'SCOPE_CHANGE' : 'AMENDMENT',
                date: typeof rawRev.date === 'string' ? rawRev.date.trim().slice(0, 32) : String(frozenVo.date || ''),
                approvedDate: typeof rawRev.approvedDate === 'string' ? rawRev.approvedDate.trim().slice(0, 32) : '',
                changesDescription: typeof rawRev.changesDescription === 'string' ? rawRev.changesDescription.slice(0, 2000) : '',
                amountDifference: amtDiff,
                durationDifference: authoritativeDurationDays,
                status: 'APPROVED',
                orderNumber: typeof rawRev.orderNumber === 'string' ? rawRev.orderNumber.trim().slice(0, 120) : String(frozenVo.directiveNumber || frozenVo.number || ''),
                clauseRef: defaultClauseRef,
                sourceVariationId: voId,
                sourceOrigin: 'TECHNICAL_OFFICE_VARIATION',
              };
              nextRevisions = nextRevisions.filter(
                (r: any) => String(r?.id || '') !== expectedId && String(r?.sourceVariationId || '') !== voId
              );
              nextRevisions.push(cleanRev);
              revisionsChanged = true;
            }
          }
        }

        const nextCurrentEndDate =
          totalDurationDelta !== 0 && typeof existing.currentEndDate === 'string' && existing.currentEndDate.trim()
            ? addDaysToShamsiDate(existing.currentEndDate, totalDurationDelta)
            : existing.currentEndDate;

        const baseInitialAmount = Number(existing.initialAmount ?? proj.initialBudget ?? 0);
        const approvedDeltaSum = nextRevisions.reduce((sum: number, r: any) => {
          if (r && String(r.status || 'APPROVED').toUpperCase() === 'APPROVED') {
            return sum + (Number(r.amountDifference) || 0);
          }
          return sum;
        }, 0);
        const nextCurrentAmount = revisionsChanged
          ? Math.max(0, Math.round(baseInitialAmount + approvedDeltaSum))
          : existing.currentAmount;

        // Rebuild cbsMapping safely from server-merged CBS nodes when revisions change (keeps mapping strictly aligned with verified VO nodes)
        const nextCbsMapping =
          revisionsChanged && projCbsNodes.length > 0 && Array.isArray(inc.cbsMapping)
            ? inc.cbsMapping
                .filter((m: any) => {
                  const mc = normalizeCbsCodeOnServer(m?.cbsCode || m?.code || m?.wbsCode);
                  return mc && projCbsNodes.some((n: any) => normalizeCbsCodeOnServer(n?.code) === mc);
                })
                .map((m: any) => {
                  const mc = normalizeCbsCodeOnServer(m?.cbsCode || m?.code || m?.wbsCode);
                  const matchedNode = projCbsNodes.find((n: any) => normalizeCbsCodeOnServer(n?.code) === mc);
                  return {
                    ...m,
                    ...(matchedNode
                      ? {
                          allocatedAmount: Number(matchedNode.budget ?? m.allocatedAmount ?? 0),
                          financialWeightPercent: Number(matchedNode.weightPercent ?? m.financialWeightPercent ?? 0),
                          weightPercent: Number(matchedNode.weightPercent ?? m.weightPercent ?? 0),
                        }
                      : {}),
                  };
                })
            : existing.cbsMapping;

        merged.push({
          ...existing,
          ...(isEmployerContractManager
            ? {
                notes: Array.isArray(inc.notes) ? inc.notes : existing.notes,
                attachments: Array.isArray(inc.attachments) ? inc.attachments : existing.attachments,
                auditLogs: Array.isArray(inc.auditLogs) ? inc.auditLogs : existing.auditLogs,
              }
            : {}),
          // Strictly preserve immutable baseline and org-binding fields
          id: existing.id,
          projectId: existing.projectId,
          type: existing.type,
          status: existing.status,
          initialAmount: existing.initialAmount,
          currentAmount: nextCurrentAmount,
          ...(nextCurrentEndDate !== undefined ? { currentEndDate: nextCurrentEndDate } : {}),
          employerOrgId: existing.employerOrgId,
          consultantOrgId: existing.consultantOrgId,
          contractorOrgId: existing.contractorOrgId,
          cbsMapping: nextCbsMapping,
          revisions: nextRevisions,
        });
      } else {
        merged.push(existing);
      }
    }

    // 2. Newly inserted CBS contracts: ONLY Employer Contract Manager for their own PENDING_APPROVAL/REJECTED draft
    if (isEmployerContractManager) {
      for (const inc of incomingList) {
        const cid = String(inc?.id || '').trim();
        const pid = String(inc?.projectId || '').trim();
        if (!cid || !pid || handledIds.has(cid)) continue;
        const proj = mergedProjMap.get(pid);
        if (!proj) continue;
        const isPendingDraft =
          (proj.approvalStatus === 'PENDING_APPROVAL' || proj.approvalStatus === 'REJECTED') &&
          isActorProjectOwnerOnServer(proj, actorOrgId, actorUsername);
        if (!isPendingDraft) continue;
        handledIds.add(cid);
        merged.push({
          ...inc,
          id: cid,
          projectId: pid,
          status: 'REGISTERED',
          employerOrgId: proj.employerOrgId || inc.employerOrgId || actorOrgId || undefined,
          createdByOrgId: actorOrgId || inc.createdByOrgId || undefined,
          createdByUsername: actorUsername,
        });
      }
    }

    return merged;
  };

  const mergeNonAdminCbsNodes = (
    existingNodes: any[],
    incomingNodes: any[],
    existingProjects: any[],
    mergedProjects: any[],
    allowedProjectIds: Set<string>,
    actorOrgId: string,
    actorUsername: string,
    isEmployerContractManager: boolean,
    isEmployerActor: boolean,
    effectiveVariations?: any[]
  ): any[] => {
    const existingList = Array.isArray(existingNodes) ? existingNodes : [];
    const incomingList = Array.isArray(incomingNodes) ? incomingNodes : [];
    const frozenVoMapByProject = buildFrozenVariationsByProjectOnServer(effectiveVariations);
    const activeVoIdsByProject = buildAllActiveVariationIdsByProjectOnServer(effectiveVariations);
    const projMap = new Map<string, any>();
    for (const p of Array.isArray(existingProjects) ? existingProjects : []) {
      const pid = String(p?.id || '').trim();
      if (pid) projMap.set(pid, p);
    }
    const mergedProjMap = new Map<string, any>();
    for (const p of Array.isArray(mergedProjects) ? mergedProjects : []) {
      const pid = String(p?.id || '').trim();
      if (pid) mergedProjMap.set(pid, p);
    }

    const existingNodesByProj = new Map<string, any[]>();
    for (const n of existingList) {
      const pid = String(n?.projectId || '').trim();
      if (!pid) continue;
      if (!existingNodesByProj.has(pid)) existingNodesByProj.set(pid, []);
      existingNodesByProj.get(pid)!.push(n);
    }

    // Cache authoritative VO leaf summaries per project+variationId
    const voSummaryCache = new Map<string, ReturnType<typeof computeServerBreakdownVariationSummary>>();
    const getVoSummary = (pid: string, vid: string, proj: any) => {
      const ck = `${pid}::${vid}`;
      if (voSummaryCache.has(ck)) return voSummaryCache.get(ck)!;
      const vo = frozenVoMapByProject.get(pid)?.get(vid);
      if (!vo) return null;
      const summary = computeServerBreakdownVariationSummary(
        Array.isArray(vo.items) ? vo.items : [],
        existingNodesByProj.get(pid) || [],
        Number(proj?.initialBudget || 0)
      );
      voSummaryCache.set(ck, summary);
      return summary;
    };

    const incomingMap = new Map<string, any>();
    for (const n of incomingList) {
      const nid = String(n?.id || '').trim();
      if (nid) incomingMap.set(nid, n);
    }

    const handledIds = new Set<string>();
    const merged: any[] = [];
    const modifiedProjectIds = new Set<string>();

    // 1. Evaluate all existing CBS nodes
    for (const existing of existingList) {
      const nid = String(existing?.id || '').trim();
      const pid = String(existing?.projectId || '').trim();
      if (!nid) {
        merged.push(existing);
        continue;
      }
      handledIds.add(nid);
      const inc = incomingMap.get(nid);
      const proj = projMap.get(pid) || mergedProjMap.get(pid);

      // Unknown project, archived project, or project outside actor scope -> strictly immutable
      if (!proj || proj.status === 'ARCHIVED') {
        merged.push(existing);
        continue;
      }

      const isPendingOrRejected =
        proj.approvalStatus === 'PENDING_APPROVAL' || proj.approvalStatus === 'REJECTED';

      if (isPendingOrRejected) {
        // Owner Employer Contract Manager may freely revise/remove nodes on their own pending draft
        if (isEmployerContractManager && isActorProjectOwnerOnServer(proj, actorOrgId, actorUsername)) {
          if (inc) {
            merged.push({ ...inc, id: nid, projectId: pid });
          }
          // If !inc on owner's own pending draft, deletion is allowed
        } else {
          merged.push(existing);
        }
        continue;
      }

      // Deletion rollback: allow Employer to remove a node created SOLELY by a deleted (no-longer-present) VO
      if (!inc) {
        const addedByVoId = String(existing.addedViaVariationId || '').trim();
        const activeVoIds = activeVoIdsByProject.get(pid);
        if (
          isEmployerActor &&
          allowedProjectIds.has(pid) &&
          addedByVoId &&
          existing.isContractBaseline === false &&
          (!activeVoIds || !activeVoIds.has(addedByVoId))
        ) {
          modifiedProjectIds.add(pid);
          continue;
        }
        merged.push(existing);
        continue;
      }

      if (!allowedProjectIds.has(pid)) {
        merged.push(existing);
        continue;
      }

      if (isEmployerActor) {
        const vid = String(inc.lastVariationId || inc.addedViaVariationId || '').trim();
        const existingLastVoId = String(existing.lastVariationId || existing.addedViaVariationId || '').trim();
        const activeVoIds = activeVoIdsByProject.get(pid);
        const isRollbackOfDeletedVo = Boolean(
          existingLastVoId &&
            (!activeVoIds || !activeVoIds.has(existingLastVoId)) &&
            existing.preVariationSnapshot &&
            typeof existing.preVariationSnapshot === 'object' &&
            vid !== existingLastVoId
        );

        const voSummary = vid ? getVoSummary(pid, vid, proj) : null;
        const normNodeCode = normalizeCbsCodeOnServer(existing.code);
        const verifiedLeaf = voSummary?.leafByNormCode.get(normNodeCode) || null;

        if (verifiedLeaf) {
          modifiedProjectIds.add(pid);
          const preSnap =
            existing.preVariationSnapshot && typeof existing.preVariationSnapshot === 'object'
              ? existing.preVariationSnapshot
              : {
                  title: existing.title,
                  description: existing.description,
                  unit: existing.unit,
                  quantity: existing.quantity,
                  unitPrice: existing.unitPrice,
                  budget: existing.budget,
                  weightPercent: existing.weightPercent,
                };
          merged.push({
            ...existing,
            actualProgress: inc.actualProgress !== undefined ? inc.actualProgress : existing.actualProgress,
            progressPercent: inc.progressPercent !== undefined ? inc.progressPercent : existing.progressPercent,
            plannedProgress: inc.plannedProgress !== undefined ? inc.plannedProgress : existing.plannedProgress,
            actualCost: inc.actualCost !== undefined ? inc.actualCost : existing.actualCost,
            // Strictly derive mutated financial/structural fields from the server-verified frozen VO leaf item
            title: verifiedLeaf.title,
            description: verifiedLeaf.title,
            unit: verifiedLeaf.unit,
            quantity: verifiedLeaf.quantity,
            unitPrice: verifiedLeaf.unitPrice,
            budget: verifiedLeaf.budget,
            weightPercent: verifiedLeaf.weightPercent,
            lastVariationId: vid,
            addedViaVariationId: existing.addedViaVariationId,
            preVariationSnapshot: preSnap,
            updatedAt: Number(inc.updatedAt) || Date.now(),
            // Preserve immutable structural identity
            id: existing.id,
            projectId: existing.projectId,
            code: existing.code,
            parentId: existing.parentId,
            level: existing.level,
            isActive: existing.isActive,
            status: existing.status,
          });
        } else if (isRollbackOfDeletedVo) {
          modifiedProjectIds.add(pid);
          const snap = existing.preVariationSnapshot;
          const nextRow: any = {
            ...existing,
            title: snap.title ?? existing.title,
            description: snap.description ?? existing.description,
            unit: snap.unit ?? existing.unit,
            quantity: snap.quantity ?? existing.quantity,
            unitPrice: snap.unitPrice ?? existing.unitPrice,
            budget: snap.budget ?? existing.budget,
            weightPercent: snap.weightPercent ?? existing.weightPercent,
            updatedAt: Number(inc.updatedAt) || Date.now(),
          };
          delete nextRow.lastVariationId;
          delete nextRow.preVariationSnapshot;
          merged.push(nextRow);
        } else {
          merged.push({
            ...existing,
            actualProgress: inc.actualProgress !== undefined ? inc.actualProgress : existing.actualProgress,
            progressPercent: inc.progressPercent !== undefined ? inc.progressPercent : existing.progressPercent,
            plannedProgress: inc.plannedProgress !== undefined ? inc.plannedProgress : existing.plannedProgress,
            actualCost: inc.actualCost !== undefined ? inc.actualCost : existing.actualCost,
            updatedAt: Number(inc.updatedAt) || Date.now(),
            // Preserve immutable structural baseline
            id: existing.id,
            projectId: existing.projectId,
            code: existing.code,
            parentId: existing.parentId,
            level: existing.level,
            title: existing.title,
            unit: existing.unit,
            unitPrice: existing.unitPrice,
            budget: existing.budget,
            quantity: existing.quantity,
            weightPercent: existing.weightPercent,
            isActive: existing.isActive,
            status: existing.status,
          });
        }
      } else {
        // Contractor & Consultant are strictly read-only on hamyar_cbs_nodes
        merged.push(existing);
      }
    }

    // 2. Append incoming new CBS nodes ONLY for owner's pending draft OR server-verified frozen Variation Order leaf item by Employer
    for (const inc of incomingList) {
      const nid = String(inc?.id || '').trim();
      const pid = String(inc?.projectId || '').trim();
      if (!nid || !pid || handledIds.has(nid)) continue;
      handledIds.add(nid);

      const proj = mergedProjMap.get(pid) || projMap.get(pid);
      if (!proj || proj.status === 'ARCHIVED') continue;

      const isPendingOrRejected =
        proj.approvalStatus === 'PENDING_APPROVAL' || proj.approvalStatus === 'REJECTED';

      if (isPendingOrRejected) {
        if (isEmployerContractManager && isActorProjectOwnerOnServer(proj, actorOrgId, actorUsername)) {
          merged.push({ ...inc, id: nid, projectId: pid });
        }
        continue;
      }

      if (isEmployerActor && allowedProjectIds.has(pid)) {
        const vid = String(inc.addedViaVariationId || '').trim();
        const voSummary = vid ? getVoSummary(pid, vid, proj) : null;
        const normNodeCode = normalizeCbsCodeOnServer(inc.code);
        const verifiedLeaf = voSummary?.leafByNormCode.get(normNodeCode) || null;
        if (vid && verifiedLeaf && (verifiedLeaf.budget > 0 || verifiedLeaf.quantity > 0)) {
          modifiedProjectIds.add(pid);
          merged.push({
            ...inc,
            id: nid,
            projectId: pid,
            code: verifiedLeaf.code,
            title: verifiedLeaf.title,
            description: verifiedLeaf.title,
            unit: verifiedLeaf.unit,
            quantity: verifiedLeaf.quantity,
            unitPrice: verifiedLeaf.unitPrice,
            budget: verifiedLeaf.budget,
            weightPercent: verifiedLeaf.weightPercent,
            isContractBaseline: false,
            addedViaVariationId: vid,
            lastVariationId: vid,
          });
        }
      }
    }

    // 3. Authoritatively recompute leaf weights (100%) and parent roll-up budgets for any VO-modified project
    for (const pid of modifiedProjectIds) {
      const projNodes = merged.filter((n: any) => String(n?.projectId || '').trim() === pid);
      if (projNodes.length === 0) continue;
      const childrenByParent = new Map<string, any[]>();
      const nodeById = new Map<string, any>();
      for (const n of projNodes) {
        const id = String(n.id || '');
        nodeById.set(id, n);
        const parentId = n.parentId ? String(n.parentId) : '';
        if (parentId) {
          if (!childrenByParent.has(parentId)) childrenByParent.set(parentId, []);
          childrenByParent.get(parentId)!.push(n);
        }
      }
      const leaves = projNodes.filter((n) => !(childrenByParent.get(String(n.id))?.length));
      const totalLeafBudget = leaves.reduce((s, n) => s + Math.max(0, Number(n.budget || 0)), 0);
      if (totalLeafBudget > 0) {
        let sumW = 0;
        let largest = leaves[0];
        for (const lf of leaves) {
          const b = Math.max(0, Number(lf.budget || 0));
          const w = Number(((b / totalLeafBudget) * 100).toFixed(2));
          lf.weightPercent = w;
          sumW += w;
          if (b > Math.max(0, Number(largest?.budget || 0))) largest = lf;
        }
        const diff = Number((100 - sumW).toFixed(2));
        if (largest && Math.abs(diff) > 0 && Math.abs(diff) <= 5) {
          largest.weightPercent = Number(Math.max(0, largest.weightPercent + diff).toFixed(2));
        }
      }
      // Roll up parents bottom-up (max 8 levels safe)
      for (let pass = 0; pass < 8; pass++) {
        for (const n of projNodes) {
          const kids = childrenByParent.get(String(n.id));
          if (!kids || kids.length === 0) continue;
          n.budget = Math.round(kids.reduce((s, k) => s + Math.max(0, Number(k.budget || 0)), 0));
          n.weightPercent = Number(kids.reduce((s, k) => s + Number(k.weightPercent || 0), 0).toFixed(2));
        }
      }
    }

    return merged;
  };

  const mergeNonAdminCbsRevisions = (
    existingRevisions: any[],
    incomingRevisions: any[],
    existingProjects: any[],
    mergedProjects: any[],
    allowedProjectIds: Set<string>,
    actorOrgId: string,
    actorUsername: string,
    isEmployerContractManager: boolean,
    isEmployerActor: boolean,
    effectiveVariations: any[]
  ): any[] => {
    const existingList = Array.isArray(existingRevisions) ? existingRevisions : [];
    const incomingList = Array.isArray(incomingRevisions) ? incomingRevisions : [];
    const frozenVoIdsByProject = buildFrozenVariationIdsByProjectOnServer(effectiveVariations);
    const activeVoIdsByProject = buildAllActiveVariationIdsByProjectOnServer(effectiveVariations);

    const projMap = new Map<string, any>();
    for (const p of Array.isArray(existingProjects) ? existingProjects : []) {
      const pid = String(p?.id || '').trim();
      if (pid) projMap.set(pid, p);
    }
    const mergedProjMap = new Map<string, any>();
    for (const p of Array.isArray(mergedProjects) ? mergedProjects : []) {
      const pid = String(p?.id || '').trim();
      if (pid) mergedProjMap.set(pid, p);
    }

    const incomingIds = new Set(
      incomingList.map((r: any) => String(r?.id || '').trim()).filter(Boolean)
    );
    const merged: any[] = [];
    const handledIds = new Set<string>();

    // 1. Preserve existing revisions; allow Employer to remove ONLY a revision tied to a deleted VO
    for (const ex of existingList) {
      const rid = String(ex?.id || '').trim();
      const pid = String(ex?.projectId || '').trim();
      if (!rid) {
        merged.push(ex);
        continue;
      }
      handledIds.add(rid);
      const srcVoId = String(ex?.sourceVariationId || '').trim();
      if (
        !incomingIds.has(rid) &&
        isEmployerActor &&
        pid &&
        allowedProjectIds.has(pid) &&
        srcVoId &&
        (!activeVoIdsByProject.get(pid)?.has(srcVoId))
      ) {
        continue;
      }
      merged.push(ex);
    }

    // 2. Append new revisions ONLY for owner's pending draft OR Employer with verified frozen VO
    for (const inc of incomingList) {
      const rid = String(inc?.id || '').trim();
      const pid = String(inc?.projectId || '').trim();
      if (!rid || !pid || handledIds.has(rid)) continue;
      handledIds.add(rid);

      const proj = mergedProjMap.get(pid) || projMap.get(pid);
      if (!proj || proj.status === 'ARCHIVED') continue;

      const isPendingOrRejected =
        proj.approvalStatus === 'PENDING_APPROVAL' || proj.approvalStatus === 'REJECTED';
      if (isPendingOrRejected) {
        if (isEmployerContractManager && isActorProjectOwnerOnServer(proj, actorOrgId, actorUsername)) {
          merged.push({ ...inc, id: rid, projectId: pid });
        }
        continue;
      }

      if (isEmployerActor && allowedProjectIds.has(pid)) {
        const srcVoId = String(inc.sourceVariationId || '').trim();
        if (srcVoId && frozenVoIdsByProject.get(pid)?.has(srcVoId)) {
          merged.push({ ...inc, id: rid, projectId: pid, sourceVariationId: srcVoId });
        }
      }
    }

    return merged;
  };

  const isEstimateRowFrozenOnServer = (row: any): boolean => {
    if (!row || typeof row !== 'object') return false;
    if (row.isFinalFrozen === true) return true;
    const st = String(row.status || '').trim().toUpperCase();
    return st === 'APPROVED_BY_EMPLOYER' || st === 'APPROVED_FINAL' || st === 'FINAL_APPROVED';
  };

  const isUnitPriceContractTypeOnServer = (contractType: unknown): boolean => {
    const t = String(contractType || '').trim().toUpperCase();
    if (!t) return true;
    if (
      t.includes('CBS') ||
      t.includes('LUMP') ||
      t.includes('COST_PLUS') ||
      t.includes('ساختار') ||
      t.includes('مقطوع') ||
      t.includes('سرجمع') ||
      t.includes('مدیریت پیمان')
    ) {
      return false;
    }
    return true;
  };

  const hasEstimateVariationProvenanceOnServer = (row: any): boolean => {
    if (!row || typeof row !== 'object') return false;
    return Boolean(
      String(row.addedViaVariationId || '').trim() ||
      String(row.addedViaVariationNumber || '').trim()
    );
  };

  const mergeNonAdminEstimates = (
    existingEstimates: any[],
    incomingEstimates: any[],
    existingProjects: any[],
    isEmployerActor: boolean,
    effectiveVariations?: any[],
    allowedProjectIds?: Set<string>
  ): any[] => {
    const existingList = Array.isArray(existingEstimates) ? existingEstimates : [];
    const incomingList = Array.isArray(incomingEstimates) ? incomingEstimates : [];
    const projectsList = Array.isArray(existingProjects) ? existingProjects : [];
    const frozenVoIdsByProject = buildFrozenVariationIdsByProjectOnServer(effectiveVariations);
    const hasVerifiedFrozenVariationProvenance = (row: any, pid: string): boolean => {
      if (!row || typeof row !== 'object') return false;
      const vid = String(row.addedViaVariationId || '').trim();
      if (!vid || !pid) return false;
      return Boolean(frozenVoIdsByProject.get(pid)?.has(vid));
    };

    const lockedProjectIds = new Set<string>();
    const unitPriceProjectIds = new Set<string>();
    for (const p of projectsList) {
      const pid = String(p?.id || '').trim();
      if (!pid) continue;
      if (isUnitPriceContractTypeOnServer(p.contractType)) {
        unitPriceProjectIds.add(pid);
      }
      if (
        p.status === 'ARCHIVED' ||
        p.approvalStatus === 'PENDING_APPROVAL' ||
        p.approvalStatus === 'REJECTED'
      ) {
        lockedProjectIds.add(pid);
      }
    }

    const incomingMap = new Map<string, any>();
    for (const inc of incomingList) {
      const id = String(inc?.id || '').trim();
      if (id) incomingMap.set(id, inc);
    }

    const handledIds = new Set<string>();
    const merged: any[] = [];

    // 1. Evaluate all existing rows: enforce strict project scoping and Employer-only write governance
    for (const existing of existingList) {
      const id = String(existing?.id || '').trim();
      const pid = String(existing?.projectId || '').trim();
      if (!id) {
        merged.push(existing);
        continue;
      }
      handledIds.add(id);
      const inc = incomingMap.get(id);

      // Projects outside actor's allowed scope are strictly immutable
      if (pid && allowedProjectIds && !allowedProjectIds.has(pid)) {
        merged.push(existing);
        continue;
      }

      // Archived or unapproved contracts are strictly immutable for non-admin estimate mutations
      if (pid && lockedProjectIds.has(pid)) {
        merged.push(existing);
        continue;
      }

      const isUnitPriceProject = !pid || unitPriceProjectIds.has(pid);

      // Contractors & Consultants are strictly READ-ONLY on hamyar_estimates across ALL contract types (Unit-Price & CBS)
      if (!isEmployerActor) {
        merged.push(existing);
        continue;
      }

      const wasFrozen = isEstimateRowFrozenOnServer(existing);
      if (wasFrozen || isUnitPriceProject) {
        // Approved/Unit-Price BOQ rows can NEVER be deleted by non-SYSTEM_ADMIN
        if (!inc) {
          merged.push(existing);
          continue;
        }
        // Only an Employer actor (applying a server-verified final-frozen Variation Order) may update revised quantity/total
        const quantityChanged =
          inc.quantity !== undefined && Number(inc.quantity) !== Number(existing.quantity);
        if (
          isUnitPriceProject &&
          quantityChanged &&
          !hasVerifiedFrozenVariationProvenance(inc, pid)
        ) {
          merged.push(existing);
          continue;
        }
        const incomingVid = String(inc.addedViaVariationId || '').trim();
        const allowStampVid =
          Boolean(incomingVid) &&
          (incomingVid === String(existing.addedViaVariationId || '').trim() ||
            hasVerifiedFrozenVariationProvenance(inc, pid));
        const isCbsVoSynced = !isUnitPriceProject && hasVerifiedFrozenVariationProvenance(inc, pid);
        merged.push({
          ...existing,
          quantity: inc.quantity !== undefined ? inc.quantity : existing.quantity,
          total: inc.total !== undefined ? inc.total : existing.total,
          weightPercent: inc.weightPercent !== undefined ? inc.weightPercent : existing.weightPercent,
          addedViaVariationId: allowStampVid ? inc.addedViaVariationId : existing.addedViaVariationId,
          addedViaVariationNumber: allowStampVid ? (inc.addedViaVariationNumber ?? existing.addedViaVariationNumber) : existing.addedViaVariationNumber,
          priceAnalysisRef: inc.priceAnalysisRef ?? existing.priceAnalysisRef,
          workflowHistory: Array.isArray(inc.workflowHistory) ? inc.workflowHistory : existing.workflowHistory,
          updatedAt: Number(inc.updatedAt) || Date.now(),
          // Preserve immutable contract baseline & frozen lock (allow lump-sum CBS unitPrice sync from verified frozen VO)
          id: existing.id,
          projectId: existing.projectId,
          code: existing.code,
          itemCode: existing.itemCode,
          priceListId: existing.priceListId,
          unitPrice: isCbsVoSynced && inc.unitPrice !== undefined ? inc.unitPrice : existing.unitPrice,
          itemType: existing.itemType,
          originalContractQty:
            existing.originalContractQty !== undefined ? existing.originalContractQty : existing.quantity,
          isContractBaseline: existing.isContractBaseline,
          status: 'APPROVED_BY_EMPLOYER',
          isFinalFrozen: true,
        });
        continue;
      }

      // Non-frozen row on Non-Unit-Price contracts (e.g., CBS): Employer within allowed project may update
      if (!inc) {
        merged.push(existing);
        continue;
      }
      merged.push({ ...inc, id: existing.id, projectId: existing.projectId });
    }

    // 2. Append incoming new rows:
    //    - Blocked on locked contracts or out-of-scope projects
    //    - Contractors/Consultants strictly blocked across all contract types
    for (const inc of incomingList) {
      const id = String(inc?.id || '').trim();
      const pid = String(inc?.projectId || '').trim();
      if (!id || handledIds.has(id)) continue;
      if (pid && allowedProjectIds && !allowedProjectIds.has(pid)) continue;
      if (pid && lockedProjectIds.has(pid)) continue;
      handledIds.add(id);

      if (!isEmployerActor) {
        continue;
      }

      const isUnitPriceProject = !pid || unitPriceProjectIds.has(pid);
      if (isUnitPriceProject) {
        const isAllowedEmployerInsert =
          hasVerifiedFrozenVariationProvenance(inc, pid) || inc.isContractBaseline === true;
        if (!isAllowedEmployerInsert) {
          continue;
        }
        merged.push({
          ...inc,
          status: 'APPROVED_BY_EMPLOYER',
          isFinalFrozen: true,
        });
        continue;
      }

      // Non-Unit-Price (e.g., CBS): allow Employer insert only for server-verified frozen VO or baseline
      const isAllowedCbsInsert =
        hasVerifiedFrozenVariationProvenance(inc, pid) || inc.isContractBaseline === true;
      if (!isAllowedCbsInsert) continue;
      merged.push(inc);
    }

    return merged;
  };

  const normalizeDigitStrOnServer = (val: unknown): string =>
    String(val ?? '')
      .trim()
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

  const isMinuteHardFrozenOnServer = (m: any): boolean => {
    if (!m || typeof m !== 'object') return false;
    if (m.isFinalFrozen === true) return true;
    const st = String(m.status || m.workflowStatus || '').trim().toUpperCase();
    return st === 'APPROVED_FINAL' || st === 'FINAL_APPROVED';
  };

  const isMinuteFinalApprovedOnServer = (m: any): boolean => {
    if (!m || typeof m !== 'object') return false;
    if (isMinuteHardFrozenOnServer(m)) return true;
    const st = String(m.status || m.workflowStatus || '').trim().toUpperCase();
    return st === 'APPROVED_BY_EMPLOYER';
  };

  const isMinuteConsultantTierOnServer = (m: any): boolean => {
    if (!m || typeof m !== 'object') return false;
    const st = String(m.status || m.workflowStatus || '').trim().toUpperCase();
    return (
      st === 'APPROVED_BY_CONSULTANT' ||
      st === 'PENDING_EMPLOYER' ||
      st === 'SENT_TO_EMPLOYER' ||
      st === 'IN_EMPLOYER_REVIEW'
    );
  };

  const collectStatementMinuteLocksOnServer = (
    existingStatements: any[],
    existingCbsStatements: any[]
  ): { billedMinuteIds: Set<string>; rejectedStmtMinuteIds: Set<string> } => {
    const billedMinuteIds = new Set<string>();
    const rejectedStmtMinuteIds = new Set<string>();
    const allStmts = [
      ...(Array.isArray(existingStatements) ? existingStatements : []),
      ...(Array.isArray(existingCbsStatements) ? existingCbsStatements : []),
    ];
    for (const stmt of allStmts) {
      if (!stmt || typeof stmt !== 'object' || stmt.isArchived === true || stmt.isSuperseded === true) continue;
      const st = String(stmt.status || '').trim().toUpperCase();
      const ids = Array.isArray(stmt.selectedMinuteIds) ? stmt.selectedMinuteIds : [];
      for (const rawId of ids) {
        const mid = String(rawId || '').trim();
        if (!mid) continue;
        if (st === 'REJECTED') {
          rejectedStmtMinuteIds.add(mid);
        } else {
          billedMinuteIds.add(mid);
        }
      }
    }
    return { billedMinuteIds, rejectedStmtMinuteIds };
  };

  const mergeNonAdminMinutes = (
    existingMinutes: any[],
    incomingMinutes: any[],
    existingProjects: any[],
    existingStatements: any[],
    existingCbsStatements: any[],
    actorOrgId: string,
    actorOrgType: string,
    allowedProjectIds?: Set<string>
  ): any[] => {
    const existingList = Array.isArray(existingMinutes) ? existingMinutes : [];
    const incomingList = Array.isArray(incomingMinutes) ? incomingMinutes : [];
    const projectsList = Array.isArray(existingProjects) ? existingProjects : [];
    const normActorOrgType = String(actorOrgType || '').trim().toUpperCase();
    const normActorOrgId = String(actorOrgId || '').trim();
    const isEmployer = normActorOrgType === 'EMPLOYER';
    const isConsultant = normActorOrgType === 'CONSULTANT';
    const isContractor = normActorOrgType === 'CONTRACTOR' || (!isEmployer && !isConsultant);

    const canAccessProject = (pid: string): boolean => {
      if (!allowedProjectIds) return true;
      if (!pid) return true;
      return allowedProjectIds.has(pid);
    };

    const lockedProjectIds = new Set<string>();
    for (const p of projectsList) {
      const pid = String(p?.id || '').trim();
      if (!pid) continue;
      if (
        p.status === 'ARCHIVED' ||
        p.approvalStatus === 'PENDING_APPROVAL' ||
        p.approvalStatus === 'REJECTED'
      ) {
        lockedProjectIds.add(pid);
      }
    }

    const { billedMinuteIds, rejectedStmtMinuteIds } = collectStatementMinuteLocksOnServer(
      existingStatements,
      existingCbsStatements
    );

    const incomingMap = new Map<string, any>();
    for (const inc of incomingList) {
      const id = String(inc?.id || '').trim();
      if (id) incomingMap.set(id, inc);
    }

    const handledIds = new Set<string>();
    const activeNumberKeySet = new Set<string>();
    const merged: any[] = [];

    // 1. Evaluate existing minutes
    for (const existing of existingList) {
      const id = String(existing?.id || '').trim();
      const pid = String(existing?.projectId || '').trim();
      if (!id) {
        merged.push(existing);
        continue;
      }
      handledIds.add(id);
      const inc = incomingMap.get(id);

      // Cross-project isolation: actors cannot modify or delete minutes outside their assigned projects
      if (pid && !canAccessProject(pid)) {
        merged.push(existing);
        const numNorm = normalizeDigitStrOnServer(existing.number);
        if (numNorm) activeNumberKeySet.add(`${pid}::${numNorm}`);
        continue;
      }

      // Archived, superseded historical snapshots and locked contracts are strictly immutable
      if (
        existing.isArchived === true ||
        existing.isSuperseded === true ||
        (pid && lockedProjectIds.has(pid))
      ) {
        merged.push(existing);
        continue;
      }

      const isBilled = billedMinuteIds.has(id);
      const isHardFrozen = isMinuteHardFrozenOnServer(existing);
      const isEmployerTier = isMinuteFinalApprovedOnServer(existing);
      const isInRejectedStmtOnly = rejectedStmtMinuteIds.has(id) && !isBilled;

      // Billed minutes (included in any non-rejected, non-superseded statement), hard-frozen minutes,
      // or Employer-approved minutes when accessed by non-Employer actors cannot be deleted or tampered with.
      // Exception: Employer/Consultant may legally mark an UNBILLED final-approved minute as Superseded (with documented reason).
      if (isBilled || ((isHardFrozen || (isEmployerTier && !isEmployer)) && !isInRejectedStmtOnly)) {
        if (
          !isBilled &&
          isEmployerTier &&
          (isEmployer || isConsultant) &&
          inc?.isSuperseded === true &&
          typeof inc.supersededReason === 'string' &&
          inc.supersededReason.trim().length > 0
        ) {
          merged.push({
            ...existing,
            isSuperseded: true,
            supersededByMinuteId:
              typeof inc.supersededByMinuteId === 'string'
                ? inc.supersededByMinuteId.slice(0, 80)
                : existing.supersededByMinuteId,
            supersededByMinuteNumber:
              typeof inc.supersededByMinuteNumber === 'string'
                ? inc.supersededByMinuteNumber.slice(0, 80)
                : existing.supersededByMinuteNumber,
            supersededAt:
              typeof inc.supersededAt === 'string'
                ? inc.supersededAt.slice(0, 64)
                : new Date().toISOString(),
            supersededBy:
              typeof inc.supersededBy === 'string'
                ? inc.supersededBy.slice(0, 120)
                : '',
            supersededReason: inc.supersededReason.trim().slice(0, 1000),
          });
          continue;
        }
        merged.push(existing);
        const numNorm = normalizeDigitStrOnServer(existing.number);
        if (numNorm) activeNumberKeySet.add(`${pid}::${numNorm}`);
        continue;
      }

      // Strict Inter-Org Custody Lock: an actor may not edit or delete a minute held by another organization
      const holderOrgId = String(existing.currentOrgId || existing.ownerOrgId || '').trim();
      const isInActorCustody = !holderOrgId || !normActorOrgId || holderOrgId === normActorOrgId;

      // Deletion guard: only Draft/Rejected minutes belonging to the actor's org (and in actor custody) may be deleted
      if (!inc) {
        const existingStatus = String(existing.status || 'DRAFT').trim().toUpperCase();
        const isDeletableStatus = existingStatus === 'DRAFT' || existingStatus === 'REJECTED';
        const isOwnerOrg =
          !existing.ownerOrgId ||
          String(existing.ownerOrgId).trim() === normActorOrgId;
        if (!isDeletableStatus || !isOwnerOrg || !isInActorCustody) {
          merged.push(existing);
          const numNorm = normalizeDigitStrOnServer(existing.number);
          if (numNorm) activeNumberKeySet.add(`${pid}::${numNorm}`);
        }
        continue;
      }

      if (!isInActorCustody) {
        merged.push(existing);
        const numNorm = normalizeDigitStrOnServer(existing.number);
        if (numNorm) activeNumberKeySet.add(`${pid}::${numNorm}`);
        continue;
      }

      // Prevent forging approval status beyond actor's org authority
      let safeStatus = inc.status ?? existing.status ?? 'DRAFT';
      let safeFrozen = Boolean(inc.isFinalFrozen);
      if (!isEmployer && isMinuteFinalApprovedOnServer(inc)) {
        safeStatus = existing.status || 'DRAFT';
        safeFrozen = Boolean(existing.isFinalFrozen);
      } else if (isContractor && isMinuteConsultantTierOnServer(inc)) {
        safeStatus = existing.status || 'DRAFT';
        safeFrozen = false;
      }

      // Prevent duplicate minute number on rename within the same project
      const nextNumNorm = normalizeDigitStrOnServer(inc.number ?? existing.number);
      const existingNumNorm = normalizeDigitStrOnServer(existing.number);
      const numKey = nextNumNorm ? `${pid}::${nextNumNorm}` : '';
      const resolvedNumber =
        numKey && nextNumNorm !== existingNumNorm && activeNumberKeySet.has(numKey)
          ? existing.number
          : (inc.number ?? existing.number);

      const finalMinute = {
        ...inc,
        id: existing.id,
        projectId: existing.projectId,
        number: resolvedNumber,
        createdById: existing.createdById ?? inc.createdById,
        ownerOrgId: existing.ownerOrgId ?? inc.ownerOrgId,
        status: safeStatus,
        workflowStatus: safeStatus,
        isFinalFrozen: safeFrozen,
      };
      merged.push(finalMinute);
      const finalNumNorm = normalizeDigitStrOnServer(finalMinute.number);
      if (finalNumNorm) activeNumberKeySet.add(`${pid}::${finalNumNorm}`);
    }

    // 2. Append valid new minutes
    for (const inc of incomingList) {
      const id = String(inc?.id || '').trim();
      const pid = String(inc?.projectId || '').trim();
      if (!id || handledIds.has(id)) continue;
      if (pid && !canAccessProject(pid)) continue;
      if (pid && lockedProjectIds.has(pid)) continue;
      handledIds.add(id);

      // Allow archived historical copies created during rejected-statement revision
      if (inc.isArchived === true) {
        merged.push({
          ...inc,
          isFinalFrozen: false,
          status: 'DRAFT',
          workflowStatus: 'DRAFT',
        });
        continue;
      }

      // Block duplicate minute numbers within the same project
      const numNorm = normalizeDigitStrOnServer(inc.number);
      const numKey = numNorm ? `${pid}::${numNorm}` : '';
      if (numKey && activeNumberKeySet.has(numKey)) {
        continue;
      }

      // Block forging pre-approved status on creation
      let safeStatus = inc.status || 'DRAFT';
      let safeFrozen = Boolean(inc.isFinalFrozen);
      if (!isEmployer && isMinuteFinalApprovedOnServer(inc)) {
        safeStatus = 'DRAFT';
        safeFrozen = false;
      } else if (isContractor && isMinuteConsultantTierOnServer(inc)) {
        safeStatus = 'DRAFT';
        safeFrozen = false;
      }

      merged.push({
        ...inc,
        ownerOrgId: inc.ownerOrgId || normActorOrgId || undefined,
        currentOrgId: inc.currentOrgId || inc.ownerOrgId || normActorOrgId || undefined,
        status: safeStatus,
        workflowStatus: safeStatus,
        isFinalFrozen: safeFrozen,
      });
      if (numKey) activeNumberKeySet.add(numKey);
    }

    return merged;
  };

  const CONTRACTOR_METRE_AUDIT_FIELDS = [
    'contractorCount',
    'contractorLength',
    'contractorWidth',
    'contractorHeight',
    'contractorMultiplier',
    'contractorTotal',
  ];
  const CONSULTANT_METRE_AUDIT_FIELDS = [
    'consultantCount',
    'consultantLength',
    'consultantWidth',
    'consultantHeight',
    'consultantMultiplier',
    'consultantTotal',
    'consultantEditedBy',
    'consultantEditedAt',
  ];
  const EMPLOYER_METRE_AUDIT_FIELDS = [
    'employerCount',
    'employerLength',
    'employerWidth',
    'employerHeight',
    'employerMultiplier',
    'employerTotal',
    'employerEditedBy',
    'employerEditedAt',
  ];

  const REVIEW_LOCKED_METRE_COMMERCIAL_FIELDS = [
    'unitPrice',
    'itemCode',
    'priceListId',
    'itemType',
    'independentCoefficient',
    'isDeduction',
    'cbsNodeId',
    'cbsEntryBasis',
    'unit',
  ];

  const resolveMetreRowBasisOnServer = (row: any): 'PERCENT' | 'QUANTITY' => {
    const rawBasis = String(row?.cbsEntryBasis || '').trim().toUpperCase();
    if (rawBasis === 'PERCENT') return 'PERCENT';
    if (rawBasis === 'QUANTITY') return 'QUANTITY';
    const u = String(row?.unit || '').trim();
    if (u === 'درصد' || u === '%' || u === '٪' || u === 'درصد پیشرفت') {
      return 'PERCENT';
    }
    return 'QUANTITY';
  };

  const findAuthoritativeCbsNodeOnServer = (
    row: any,
    cbsNodes?: any[]
  ): { node: any; targetQty: number; budget: number; pctUnitPrice: number; qtyUnitPrice: number; rawUnit: string } | null => {
    if (!Array.isArray(cbsNodes) || cbsNodes.length === 0 || !row) return null;
    const pid = String(row.projectId || '').trim();
    const nodeId = String(row.cbsNodeId || '').trim();
    const code = normalizeDigitStrOnServer(row.itemCode || '').trim();
    const candidates = cbsNodes.filter(
      (n) =>
        n &&
        !n.isArchived &&
        (!pid || String(n.projectId || '').trim() === pid)
    );
    const matched =
      (nodeId ? candidates.find((n) => String(n.id || '').trim() === nodeId) : undefined) ||
      (code ? candidates.find((n) => normalizeDigitStrOnServer(n.code || '').trim() === code) : undefined);
    if (!matched) return null;
    const rawQty = Number(matched.quantity ?? 0);
    const rawUP = Number(matched.unitPrice ?? 0);
    const budget =
      Number(matched.budget ?? matched.totalPrice ?? 0) > 0
        ? Number(matched.budget ?? matched.totalPrice)
        : rawQty > 0 && rawUP > 0
          ? rawQty * rawUP
          : 0;
    const targetQty = rawQty > 0 ? rawQty : 0;
    if (budget <= 0) return null;
    const pctUnitPrice = budget / 100;
    const qtyUnitPrice = rawUP > 0 && rawQty > 0 ? rawUP : targetQty > 0 ? budget / targetQty : 0;
    return {
      node: matched,
      targetQty,
      budget,
      pctUnitPrice,
      qtyUnitPrice,
      rawUnit: String(matched.unit || '').trim() || 'واحد',
    };
  };

  const convertCbsTotalOnServer = (
    val: number,
    fromBasis: 'PERCENT' | 'QUANTITY',
    toBasis: 'PERCENT' | 'QUANTITY',
    targetQty: number
  ): number => {
    if (!Number.isFinite(val) || fromBasis === toBasis || targetQty <= 0) return val;
    if (fromBasis === 'QUANTITY' && toBasis === 'PERCENT') {
      return Number(((val / targetQty) * 100).toFixed(4));
    }
    return Number(((val / 100) * targetQty).toFixed(4));
  };

  const sanitizeFiniteNumberOnServer = (val: unknown, fallback = 0): number => {
    if (val === undefined || val === null || val === '') return fallback;
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return n;
  };

  const sanitizeMetreValuesOnServer = (row: any, existing: any | null): any => {
    const next = { ...row };
    const numericFields = [
      'count',
      'length',
      'width',
      'height',
      'multiplier',
      'partialTotal',
      'contractorCount',
      'contractorLength',
      'contractorWidth',
      'contractorHeight',
      'contractorMultiplier',
      'contractorTotal',
      'consultantCount',
      'consultantLength',
      'consultantWidth',
      'consultantHeight',
      'consultantMultiplier',
      'consultantTotal',
      'employerCount',
      'employerLength',
      'employerWidth',
      'employerHeight',
      'employerMultiplier',
      'employerTotal',
    ];
    for (const f of numericFields) {
      if (next[f] !== undefined) {
        const fallback =
          existing && Number.isFinite(Number(existing[f])) ? Number(existing[f]) : 0;
        next[f] = sanitizeFiniteNumberOnServer(next[f], fallback);
      }
    }

    // Unit price and independent coefficient must always be finite and non-negative
    if (next.unitPrice !== undefined) {
      const fallbackPrice =
        existing && Number.isFinite(Number(existing.unitPrice)) && Number(existing.unitPrice) >= 0
          ? Number(existing.unitPrice)
          : 0;
      const parsed = sanitizeFiniteNumberOnServer(next.unitPrice, fallbackPrice);
      next.unitPrice = parsed < 0 ? fallbackPrice : parsed;
    }
    if (next.independentCoefficient !== undefined) {
      const fallbackCoef =
        existing &&
        Number.isFinite(Number(existing.independentCoefficient)) &&
        Number(existing.independentCoefficient) > 0
          ? Number(existing.independentCoefficient)
          : 1;
      const parsed = sanitizeFiniteNumberOnServer(next.independentCoefficient, fallbackCoef);
      next.independentCoefficient = parsed <= 0 ? fallbackCoef : parsed;
    }

    // Clamp string fields to safe bounded lengths
    if (typeof next.itemCode === 'string') next.itemCode = next.itemCode.trim().slice(0, 80);
    if (typeof next.description === 'string') next.description = next.description.slice(0, 1000);
    if (typeof next.unit === 'string') next.unit = next.unit.trim().slice(0, 64);
    if (typeof next.locationNote === 'string') next.locationNote = next.locationNote.slice(0, 400);
    if (typeof next.priceListId === 'string') next.priceListId = next.priceListId.trim().slice(0, 120);

    return next;
  };

  const enforceTriPartyMetreFieldsOnServer = (
    existing: any | null,
    inc: any,
    actorOrgType: string,
    cbsNodes?: any[]
  ): any => {
    const normOrg = String(actorOrgType || '').trim().toUpperCase();
    const next = sanitizeMetreValuesOnServer(inc, existing);

    const preserveFields = (fields: string[]) => {
      for (const f of fields) {
        if (existing && existing[f] !== undefined) {
          next[f] = existing[f];
        } else {
          delete next[f];
        }
      }
    };

    const isCbsRow = Boolean(existing?.cbsNodeId || existing?.cbsEntryBasis || next.cbsNodeId || next.cbsEntryBasis);
    const cbsAuth = isCbsRow ? findAuthoritativeCbsNodeOnServer(existing || next, cbsNodes) : null;
    const existingBasis = existing ? resolveMetreRowBasisOnServer(existing) : resolveMetreRowBasisOnServer(next);
    const incomingBasis = resolveMetreRowBasisOnServer(next);
    const isBasisSwitching = Boolean(existing && isCbsRow && existingBasis !== incomingBasis);

    if (normOrg === 'EMPLOYER') {
      if (existing && existing.contractorTotal !== undefined) {
        preserveFields(CONTRACTOR_METRE_AUDIT_FIELDS);
      }
      if (existing && existing.consultantTotal !== undefined) {
        preserveFields(CONSULTANT_METRE_AUDIT_FIELDS);
      }
      if (existing && isCbsRow) {
        if (isBasisSwitching && cbsAuth && cbsAuth.targetQty > 0) {
          next.cbsNodeId = existing.cbsNodeId || cbsAuth.node.id;
          next.cbsEntryBasis = incomingBasis;
          next.unit = incomingBasis === 'PERCENT' ? 'درصد' : cbsAuth.rawUnit;
          next.unitPrice = incomingBasis === 'PERCENT' ? cbsAuth.pctUnitPrice : cbsAuth.qtyUnitPrice;
          if (existing.contractorTotal !== undefined) {
            next.contractorTotal = convertCbsTotalOnServer(
              Number(existing.contractorTotal),
              existingBasis,
              incomingBasis,
              cbsAuth.targetQty
            );
          }
          if (existing.consultantTotal !== undefined) {
            next.consultantTotal = convertCbsTotalOnServer(
              Number(existing.consultantTotal),
              existingBasis,
              incomingBasis,
              cbsAuth.targetQty
            );
          }
        } else {
          preserveFields(['cbsNodeId', 'cbsEntryBasis', 'unit', 'unitPrice']);
        }
      }
    } else if (normOrg === 'CONSULTANT') {
      preserveFields(EMPLOYER_METRE_AUDIT_FIELDS);
      if (existing && existing.contractorTotal !== undefined) {
        preserveFields(CONTRACTOR_METRE_AUDIT_FIELDS);
      }
      if (existing && existing.employerTotal !== undefined) {
        next.partialTotal = existing.partialTotal;
        preserveFields(REVIEW_LOCKED_METRE_COMMERCIAL_FIELDS);
      } else if (existing && isCbsRow) {
        if (isBasisSwitching && cbsAuth && cbsAuth.targetQty > 0) {
          next.cbsNodeId = existing.cbsNodeId || cbsAuth.node.id;
          next.cbsEntryBasis = incomingBasis;
          next.unit = incomingBasis === 'PERCENT' ? 'درصد' : cbsAuth.rawUnit;
          next.unitPrice = incomingBasis === 'PERCENT' ? cbsAuth.pctUnitPrice : cbsAuth.qtyUnitPrice;
          if (existing.contractorTotal !== undefined) {
            next.contractorTotal = convertCbsTotalOnServer(
              Number(existing.contractorTotal),
              existingBasis,
              incomingBasis,
              cbsAuth.targetQty
            );
          }
        } else {
          preserveFields(['cbsNodeId', 'cbsEntryBasis', 'unit', 'unitPrice']);
        }
      }
    } else {
      // Contractor (or unspecified non-admin role) cannot forge consultant/employer audit fields
      preserveFields(CONSULTANT_METRE_AUDIT_FIELDS);
      preserveFields(EMPLOYER_METRE_AUDIT_FIELDS);
      if (existing && (existing.consultantTotal !== undefined || existing.employerTotal !== undefined)) {
        next.partialTotal = existing.partialTotal;
        preserveFields(REVIEW_LOCKED_METRE_COMMERCIAL_FIELDS);
      } else if (isCbsRow && cbsAuth) {
        // Authoritative unit price from CBS baseline prevents client-side price tampering
        next.cbsNodeId = next.cbsNodeId || cbsAuth.node.id;
        next.unitPrice = incomingBasis === 'PERCENT' ? cbsAuth.pctUnitPrice : cbsAuth.qtyUnitPrice;
      }
    }

    // Keep partialTotal (and count for manual/CBS rows) strictly consistent with the highest present audit tier
    const authoritativeTotal =
      next.employerTotal !== undefined && next.employerTotal !== null
        ? Number(next.employerTotal)
        : next.consultantTotal !== undefined && next.consultantTotal !== null
          ? Number(next.consultantTotal)
          : next.contractorTotal !== undefined && next.contractorTotal !== null
            ? Number(next.contractorTotal)
            : undefined;
    if (authoritativeTotal !== undefined && Number.isFinite(authoritativeTotal)) {
      next.partialTotal = authoritativeTotal;
      if (next.isManualPartialTotal || isCbsRow) {
        next.count = authoritativeTotal;
      }
    }

    return next;
  };

  const mergeNonAdminMetres = (
    existingMetres: any[],
    incomingMetres: any[],
    effectiveMinutes: any[],
    existingProjects: any[],
    existingStatements: any[],
    existingCbsStatements: any[],
    actorOrgId: string,
    actorOrgType: string,
    preExistingMinutes?: any[],
    existingCbsNodes?: any[],
    allowedProjectIds?: Set<string>
  ): any[] => {
    const existingList = Array.isArray(existingMetres) ? existingMetres : [];
    const incomingList = Array.isArray(incomingMetres) ? incomingMetres : [];
    const minutesList = Array.isArray(effectiveMinutes) ? effectiveMinutes : [];
    const preMinutesList = Array.isArray(preExistingMinutes) ? preExistingMinutes : minutesList;
    const projectsList = Array.isArray(existingProjects) ? existingProjects : [];
    const normActorOrgId = String(actorOrgId || '').trim();
    const normActorOrgType = String(actorOrgType || '').trim().toUpperCase();
    const isEmployer = normActorOrgType === 'EMPLOYER';

    const canAccessProject = (pid: string): boolean => {
      if (!allowedProjectIds) return true;
      if (!pid) return true;
      return allowedProjectIds.has(pid);
    };

    // Build set of non-leaf CBS parent node IDs and codes per project so summary headers cannot be billed in hamyar_metres
    const cbsParentIdsByProj = new Map<string, Set<string>>();
    const cbsParentCodesByProj = new Map<string, Set<string>>();
    const allCbsNodesArr = Array.isArray(existingCbsNodes) ? existingCbsNodes : [];
    for (const n of allCbsNodesArr) {
      if (!n || n.isArchived) continue;
      const npid = String(n.projectId || '').trim();
      const parentId = String(n.parentId || '').trim();
      if (npid && parentId) {
        if (!cbsParentIdsByProj.has(npid)) cbsParentIdsByProj.set(npid, new Set<string>());
        cbsParentIdsByProj.get(npid)!.add(parentId);
      }
    }
    for (const n of allCbsNodesArr) {
      if (!n || n.isArchived) continue;
      const npid = String(n.projectId || '').trim();
      const pSet = cbsParentIdsByProj.get(npid);
      if (npid && pSet && pSet.has(String(n.id || '').trim())) {
        const nc = normalizeCbsCodeOnServer(n.code);
        if (nc) {
          if (!cbsParentCodesByProj.has(npid)) cbsParentCodesByProj.set(npid, new Set<string>());
          cbsParentCodesByProj.get(npid)!.add(nc);
        }
      }
    }
    const isCbsSummaryParentMetre = (row: any, pid: string): boolean => {
      if (!pid) return false;
      const pNodeIds = cbsParentIdsByProj.get(pid);
      const pCodes = cbsParentCodesByProj.get(pid);
      if (!pNodeIds && !pCodes) return false;
      const nid = String(row?.cbsNodeId || '').trim();
      if (nid && pNodeIds?.has(nid)) return true;
      const code = normalizeCbsCodeOnServer(row?.itemCode);
      if (code && pCodes?.has(code)) return true;
      return false;
    };

    const lockedProjectIds = new Set<string>();
    for (const p of projectsList) {
      const pid = String(p?.id || '').trim();
      if (!pid) continue;
      if (
        p.status === 'ARCHIVED' ||
        p.approvalStatus === 'PENDING_APPROVAL' ||
        p.approvalStatus === 'REJECTED'
      ) {
        lockedProjectIds.add(pid);
      }
    }

    const { billedMinuteIds, rejectedStmtMinuteIds } = collectStatementMinuteLocksOnServer(
      existingStatements,
      existingCbsStatements
    );

    const minuteMap = new Map<string, any>();
    for (const m of minutesList) {
      const mid = String(m?.id || '').trim();
      if (mid) minuteMap.set(mid, m);
    }

    const preMinuteMap = new Map<string, any>();
    for (const m of preMinutesList) {
      const mid = String(m?.id || '').trim();
      if (mid) preMinuteMap.set(mid, m);
    }

    const isAtomicEmployerFreezeTransition = (minuteIdRaw: unknown): boolean => {
      if (!isEmployer) return false;
      const mid = String(minuteIdRaw || '').trim();
      if (!mid || billedMinuteIds.has(mid)) return false;
      const preMin = preMinuteMap.get(mid);
      const effMin = minuteMap.get(mid);
      if (!preMin || !effMin) return false;
      if (preMin.isArchived === true || preMin.isSuperseded === true) return false;
      const holderOrgId = String(preMin.currentOrgId || preMin.ownerOrgId || '').trim();
      if (holderOrgId && normActorOrgId && holderOrgId !== normActorOrgId) return false;
      return !isMinuteHardFrozenOnServer(preMin) && isMinuteHardFrozenOnServer(effMin);
    };

    const isMinuteLockedForMetre = (minuteIdRaw: unknown): boolean => {
      const mid = String(minuteIdRaw || '').trim();
      if (!mid) return false;
      if (billedMinuteIds.has(mid)) return true;
      const preMin = preMinuteMap.get(mid);
      const effMin = minuteMap.get(mid);
      const refMin = preMin || effMin;
      if (!refMin) return false;
      if (refMin.isArchived === true || refMin.isSuperseded === true) return true;
      if (effMin && (effMin.isArchived === true || effMin.isSuperseded === true)) return true;
      if (isMinuteHardFrozenOnServer(refMin) && !rejectedStmtMinuteIds.has(mid)) {
        return true;
      }
      if (!isEmployer && (isMinuteFinalApprovedOnServer(refMin) || (effMin && isMinuteFinalApprovedOnServer(effMin))) && !rejectedStmtMinuteIds.has(mid)) {
        return true;
      }
      if (effMin && isMinuteHardFrozenOnServer(effMin) && !rejectedStmtMinuteIds.has(mid)) {
        // Allow Employer's atomic FINAL_APPROVE auto-stamp on the exact freeze transition; block all other cases
        return !isAtomicEmployerFreezeTransition(mid);
      }
      return false;
    };

    const isMinuteInActorCustody = (minuteIdRaw: unknown): boolean => {
      const mid = String(minuteIdRaw || '').trim();
      if (!mid) return true;
      const preMin = preMinuteMap.get(mid);
      if (preMin) {
        const holderOrgId = String(preMin.currentOrgId || preMin.ownerOrgId || '').trim();
        if (!holderOrgId || !normActorOrgId) return true;
        return holderOrgId === normActorOrgId;
      }
      // Brand-new minute created in this same sync: verify the actor's org is the owner (even if sent in the same batch)
      const effMin = minuteMap.get(mid);
      if (!effMin) return true;
      const creatorOrgId = String(effMin.ownerOrgId || effMin.currentOrgId || '').trim();
      if (!creatorOrgId || !normActorOrgId) return true;
      return creatorOrgId === normActorOrgId;
    };

    const incomingMap = new Map<string, any>();
    for (const inc of incomingList) {
      const id = String(inc?.id || '').trim();
      if (id) incomingMap.set(id, inc);
    }

    const handledIds = new Set<string>();
    const merged: any[] = [];

    // 1. Evaluate existing metres
    for (const existing of existingList) {
      const id = String(existing?.id || '').trim();
      const pid = String(existing?.projectId || '').trim();
      if (!id) {
        merged.push(existing);
        continue;
      }
      handledIds.add(id);
      const inc = incomingMap.get(id);

      // Cross-project isolation
      if (pid && !canAccessProject(pid)) {
        merged.push(existing);
        continue;
      }

      // Archived rows, locked projects, out-of-custody minutes, and metres belonging to billed/final-approved minutes are immutable
      if (
        existing.isArchived === true ||
        (pid && lockedProjectIds.has(pid)) ||
        isMinuteLockedForMetre(existing.minuteId) ||
        !isMinuteInActorCustody(existing.minuteId)
      ) {
        merged.push(existing);
        continue;
      }

      const atomicFreeze = isAtomicEmployerFreezeTransition(existing.minuteId);

      if (!inc) {
        // Block deletions during atomic freeze transition
        if (atomicFreeze) {
          merged.push(existing);
          continue;
        }
        // Allow deletion if parent minute no longer exists or is editable by actor's org
        const parentMin = existing.minuteId ? (preMinuteMap.get(String(existing.minuteId).trim()) || minuteMap.get(String(existing.minuteId).trim())) : null;
        if (parentMin) {
          const pStatus = String(parentMin.status || 'DRAFT').trim().toUpperCase();
          const isCurrentOrgHolder =
            !parentMin.currentOrgId ||
            String(parentMin.currentOrgId).trim() === normActorOrgId;
          const isOwnerOrg =
            !parentMin.ownerOrgId ||
            String(parentMin.ownerOrgId).trim() === normActorOrgId;
          const canDeleteFromParent =
            (pStatus === 'DRAFT' || pStatus === 'REJECTED')
              ? isOwnerOrg || isCurrentOrgHolder
              : isCurrentOrgHolder;
          if (!canDeleteFromParent) {
            merged.push(existing);
          }
        }
        continue;
      }

      // Prevent reassigning a metre into a locked/billed or out-of-custody minute
      if (
        inc.minuteId &&
        String(inc.minuteId).trim() !== String(existing.minuteId || '').trim() &&
        (isMinuteLockedForMetre(inc.minuteId) || !isMinuteInActorCustody(inc.minuteId) || atomicFreeze)
      ) {
        merged.push(existing);
        continue;
      }

      if (atomicFreeze) {
        // On Employer's atomic FINAL_APPROVE transition, permit stamping ONLY employer audit fields + consistent effective total
        const stamped: any = { ...existing };
        const sanitizedInc = sanitizeMetreValuesOnServer(inc, existing);
        for (const f of EMPLOYER_METRE_AUDIT_FIELDS) {
          if (sanitizedInc[f] !== undefined) {
            stamped[f] = sanitizedInc[f];
          }
        }
        const effTotal =
          stamped.employerTotal !== undefined && stamped.employerTotal !== null
            ? Number(stamped.employerTotal)
            : stamped.consultantTotal !== undefined && stamped.consultantTotal !== null
              ? Number(stamped.consultantTotal)
              : stamped.contractorTotal !== undefined && stamped.contractorTotal !== null
                ? Number(stamped.contractorTotal)
                : Number(stamped.partialTotal ?? 0);
        if (Number.isFinite(effTotal)) {
          stamped.partialTotal = effTotal;
          if (stamped.isManualPartialTotal || stamped.cbsNodeId || stamped.cbsEntryBasis) {
            stamped.count = effTotal;
          }
        }
        merged.push(stamped);
        continue;
      }

      const safeRow = enforceTriPartyMetreFieldsOnServer(existing, inc, actorOrgType, existingCbsNodes);
      merged.push({
        ...safeRow,
        id: existing.id,
        projectId: existing.projectId,
      });
    }

    // 2. Append valid new metres
    for (const inc of incomingList) {
      const id = String(inc?.id || '').trim();
      const pid = String(inc?.projectId || '').trim();
      if (!id || handledIds.has(id)) continue;
      if (pid && !canAccessProject(pid)) continue;
      if (pid && lockedProjectIds.has(pid)) continue;
      handledIds.add(id);

      if (inc.isArchived === true) {
        merged.push(sanitizeMetreValuesOnServer(inc, null));
        continue;
      }

      if (
        inc.minuteId &&
        (isMinuteLockedForMetre(inc.minuteId) ||
          !isMinuteInActorCustody(inc.minuteId) ||
          isAtomicEmployerFreezeTransition(inc.minuteId))
      ) {
        continue;
      }

      if (isCbsSummaryParentMetre(inc, pid)) {
        continue;
      }

      merged.push(enforceTriPartyMetreFieldsOnServer(null, inc, actorOrgType, existingCbsNodes));
    }

    return merged;
  };

  // =========================================================================
  // SERVER-SIDE FINANCIAL DOCUMENT INTEGRITY GUARDS
  // (Statements, CBS Statements, Variation Orders, Adjustments)
  // =========================================================================
  const isFinancialDocFinalApprovedOnServer = (doc: any): boolean => {
    if (!doc || typeof doc !== 'object') return false;
    if (doc.isFinalFrozen === true || doc.isFrozen === true || doc.finalFrozen === true) return true;
    const st = String(doc.status || doc.workflowStatus || '').trim().toUpperCase();
    return (
      st === 'APPROVED_BY_EMPLOYER' ||
      st === 'FINAL_APPROVED' ||
      st === 'APPROVED_FINAL' ||
      st === 'APPROVED' ||
      st === 'PAID'
    );
  };

  // Unit-price statements follow a two-step Employer approval:
  // Step 1 (Mode 1 internal APPROVE) -> status = APPROVED_BY_EMPLOYER, isFinalFrozen = false (unlocks FINAL_APPROVE / RETURN_TO_CONSULTANT)
  // Step 2 (FINAL_APPROVE) -> isFinalFrozen = true (captures immutable financialSnapshot and permanently locks document)
  const isUnitPriceStatementFinalFrozenOnServer = (doc: any): boolean => {
    if (!doc || typeof doc !== 'object') return false;
    if (doc.isFinalFrozen === true || doc.isFrozen === true || doc.finalFrozen === true) return true;
    const st = String(doc.status || doc.workflowStatus || '').trim().toUpperCase();
    if (st === 'FINAL_APPROVED' || st === 'APPROVED_FINAL' || st === 'PAID') return true;
    if ((st === 'APPROVED_BY_EMPLOYER' || st === 'APPROVED') && Boolean(doc.financialSnapshot)) {
      return true;
    }
    return false;
  };

  // Variation Orders follow a two-step Employer approval:
  // Step 1 (Mode 1 internal APPROVE) -> status = APPROVED_BY_EMPLOYER, isFinalFrozen = false (unlocks FINAL_APPROVE / RETURN_TO_CONSULTANT)
  // Step 2 (FINAL_APPROVE) -> isFinalFrozen = true (permanently locks Variation Order)
  const isVariationOrderFinalFrozenOnServer = (doc: any): boolean => {
    if (!doc || typeof doc !== 'object') return false;
    if (doc.isFinalFrozen === true || doc.isFrozen === true || doc.finalFrozen === true) return true;
    const st = String(doc.status || doc.workflowStatus || '').trim().toUpperCase();
    return st === 'FINAL_APPROVED' || st === 'APPROVED_FINAL';
  };

  const isFinancialDocConsultantTierOnServer = (doc: any): boolean => {
    if (!doc || typeof doc !== 'object') return false;
    const st = String(doc.status || doc.workflowStatus || '').trim().toUpperCase();
    return st === 'APPROVED_BY_CONSULTANT' || st === 'PENDING_EMPLOYER';
  };

  const FINANCIAL_NUMERIC_FIELDS = [
    'totalAmount',
    'grossAmount',
    'netAmount',
    'payableAmount',
    'cumulativeAmount',
    'previousAmount',
    'periodAmount',
    'adjustmentAmount',
    'baseAmount',
    'vatAmount',
    'retentionAmount',
    'insuranceAmount',
    'taxAmount',
    'prepaymentDeduction',
    'finalAmount',
    'approvedAmount',
    'totalWithCoeff',
    'totalRaw',
    'totalIndexAmount',
    'totalContractValue',
    'netPayableAmount',
    'materialsOnSiteCumulativeAmount',
  ];

  const normalizeStatementNumberOnServer = (num: any): string =>
    String(num ?? '')
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .trim()
      .toUpperCase();

  const parseStatementSeqOnServer = (stmt: any): number => {
    const norm = normalizeStatementNumberOnServer(stmt?.number);
    const digits = norm.replace(/[^\d]/g, '');
    const parsed = parseInt(digits, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };

  const isActiveStatementOnServer = (stmt: any): boolean => {
    if (!stmt || typeof stmt !== 'object') return false;
    if (stmt.isArchived === true || stmt.isSuperseded === true) return false;
    const st = String(stmt.status || '').trim().toUpperCase();
    return st !== 'REJECTED';
  };

  const sanitizeFinancialSnapshotOnServer = (snap: any): any => {
    if (!snap || typeof snap !== 'object') return undefined;
    const numKeys = [
      'previousRaw',
      'periodRaw',
      'cumulativeRaw',
      'previousGross',
      'periodGross',
      'cumulativeGross',
      'materialsOnSitePrevious',
      'materialsOnSitePeriod',
      'materialsOnSiteCumulative',
      'customDeductionsPrevious',
      'customAdditionsPrevious',
      'customDeductionsPeriod',
      'customAdditionsPeriod',
      'customDeductionsCumulative',
      'customAdditionsCumulative',
      'insPct',
      'perfPct',
      'taxPct',
      'advPct',
      'vatPct',
      'totalDedPct',
      'advanceCap',
      'remainingAdvanceBalance',
      'prevInsurance',
      'prevPerformance',
      'prevTax',
      'prevAdvance',
      'prevTotalDeductions',
      'prevVat',
      'prevNetPayable',
      'periodInsurance',
      'periodPerformance',
      'periodTax',
      'periodAdvance',
      'periodTotalDeductions',
      'periodVat',
      'periodNetPayable',
      'cumInsurance',
      'cumPerformance',
      'cumTax',
      'cumAdvance',
      'cumTotalDeductions',
      'cumVat',
      'cumNetPayable',
      'revisedContractBudget',
    ];
    const clean: Record<string, any> = {
      ...snap,
      frozenAt: typeof snap.frozenAt === 'string' ? snap.frozenAt.slice(0, 64) : new Date().toISOString(),
      frozenBy: typeof snap.frozenBy === 'string' ? snap.frozenBy.slice(0, 120) : '',
      applyDed: snap.applyDed !== false,
      applyVat: snap.applyVat !== false,
      contractIncludesVat: snap.contractIncludesVat !== false,
      isAdvanceFullyRecovered: Boolean(snap.isAdvanceFullyRecovered),
    };
    for (const k of numKeys) {
      if (snap[k] !== undefined) {
        clean[k] = sanitizeFiniteNumberOnServer(snap[k], 0);
      }
    }
    return clean;
  };

  const VALID_PAYMENT_METHODS = new Set(['BANK_TRANSFER', 'TREASURY_BILL', 'CHEQUE', 'OFFSET']);

  const sanitizePaymentRecordsOnServer = (records: any): any[] => {
    if (!Array.isArray(records)) return [];
    return records.slice(0, 100).map((p: any, i: number) => ({
      id: String(p?.id || `pay_${Date.now()}_${i}`).slice(0, 80),
      date: typeof p?.date === 'string' ? p.date.trim().slice(0, 32) : '',
      amount: Math.max(0, Math.round(sanitizeFiniteNumberOnServer(p?.amount, 0))),
      method: VALID_PAYMENT_METHODS.has(String(p?.method || '')) ? String(p.method) : 'BANK_TRANSFER',
      referenceNo: typeof p?.referenceNo === 'string' ? p.referenceNo.trim().slice(0, 160) : undefined,
      maturityDate:
        typeof p?.maturityDate === 'string' && p.maturityDate.trim()
          ? p.maturityDate.trim().slice(0, 32)
          : undefined,
      note: typeof p?.note === 'string' ? p.note.slice(0, 500) : undefined,
      recordedBy: typeof p?.recordedBy === 'string' ? p.recordedBy.slice(0, 120) : undefined,
      recordedAt: typeof p?.recordedAt === 'string' ? p.recordedAt.slice(0, 64) : undefined,
    }));
  };

  const derivePaymentTrackingPatchOnServer = (existing: any, inc: any) => {
    const cleanRecords = sanitizePaymentRecordsOnServer(inc?.paymentRecords);
    const paidAmount = cleanRecords.reduce((s, r) => s + Number(r.amount || 0), 0);
    const netTarget = Math.max(
      0,
      Math.round(
        sanitizeFiniteNumberOnServer(
          existing?.financialSnapshot?.periodNetPayable ??
            existing?.netPayableAmount ??
            existing?.netAmount ??
            existing?.periodAmount,
          0
        )
      )
    );
    const paymentStatus =
      netTarget > 0 && paidAmount >= netTarget
        ? 'PAID'
        : paidAmount > 0
          ? 'PARTIAL'
          : 'UNPAID';
    const lastPaymentDate =
      cleanRecords.length > 0
        ? cleanRecords[cleanRecords.length - 1].date || existing?.lastPaymentDate
        : undefined;
    const paymentDueDate =
      typeof inc?.paymentDueDate === 'string' && inc.paymentDueDate.trim()
        ? inc.paymentDueDate.trim().slice(0, 32)
        : existing?.paymentDueDate;

    return {
      paymentRecords: cleanRecords,
      paidAmount,
      paymentStatus,
      lastPaymentDate,
      paymentDueDate,
    };
  };

  const VALID_FINANCE_BOND_TYPES = new Set(['TENDER', 'PERFORMANCE', 'ADVANCE', 'RETENTION_RELEASE']);
  const VALID_FINANCE_BOND_STATUSES = new Set(['ACTIVE', 'EXTENDED', 'RELEASED', 'EXPIRED']);
  const VALID_FINANCE_TAX_KINDS = new Set(['SSO_INSURANCE', 'WITHHOLDING_TAX', 'VAT_RETURN']);
  const VALID_FINANCE_TAX_STATUSES = new Set(['PENDING', 'PAID', 'CLEARED']);
  const VALID_FINANCE_JOURNAL_STATUSES = new Set(['DRAFT', 'POSTED']);
  const VALID_FINANCE_JOURNAL_SOURCES = new Set([
    'MANUAL',
    'STATEMENT_APPROVAL',
    'DISBURSEMENT',
    'EXPENSE',
    'TAX_REMITTANCE',
  ]);
  const VALID_FINANCE_EXPENSE_CATEGORIES = new Set([
    'LABOR',
    'MATERIALS',
    'MACHINERY',
    'SUBCONTRACTOR',
    'SITE_OVERHEAD',
    'BOND_BANK_FEE',
  ]);
  const VALID_FINANCE_EXPENSE_SOURCES = new Set(['PETTY_CASH', 'COMPANY_BANK', 'CREDIT_PAYABLE']);
  const VALID_FINANCE_EXPENSE_STATUSES = new Set(['DRAFT', 'APPROVED', 'PAID']);

  const mergeNonAdminFinanceLedgerDocs = (
    existingDocs: any[],
    incomingDocs: any[],
    existingProjects: any[],
    actorOrgType: string,
    kind: 'BONDS' | 'TAX' | 'JOURNALS' | 'EXPENSES'
  ): any[] => {
    const existingList = Array.isArray(existingDocs) ? existingDocs : [];
    const incomingList = Array.isArray(incomingDocs) ? incomingDocs : [];
    const projectsList = Array.isArray(existingProjects) ? existingProjects : [];
    const normActorOrgType = String(actorOrgType || '').trim().toUpperCase();
    const isEmployer = normActorOrgType === 'EMPLOYER';
    const isConsultant = normActorOrgType === 'CONSULTANT';

    // Consultants have read-only oversight on financial bonds, tax clearances, journals & job costing ledgers
    if (isConsultant) {
      return existingList;
    }

    const lockedProjectIds = new Set<string>();
    const validProjectIds = new Set<string>();
    for (const p of projectsList) {
      const pid = String(p?.id || '').trim();
      if (!pid) continue;
      validProjectIds.add(pid);
      if (
        p.status === 'ARCHIVED' ||
        p.approvalStatus === 'PENDING_APPROVAL' ||
        p.approvalStatus === 'REJECTED'
      ) {
        lockedProjectIds.add(pid);
      }
    }

    const sanitizeDoc = (raw: any, fallbackId: string, existing: any | null): any | null => {
      if (!raw || typeof raw !== 'object') return null;
      const pid = String(existing?.projectId ?? raw.projectId ?? '').trim();
      if (!pid || !validProjectIds.has(pid) || lockedProjectIds.has(pid)) return null;
      const id = String(existing?.id ?? raw.id ?? fallbackId).trim().slice(0, 80);
      if (!id) return null;

      if (kind === 'BONDS') {
        const rawType = String(raw.bondType || 'PERFORMANCE').trim().toUpperCase();
        const rawStatus = String(raw.status || 'ACTIVE').trim().toUpperCase();
        const safeStatus = VALID_FINANCE_BOND_STATUSES.has(rawStatus) ? rawStatus : 'ACTIVE';
        return {
          id,
          projectId: pid,
          bondType: VALID_FINANCE_BOND_TYPES.has(rawType) ? rawType : 'PERFORMANCE',
          bondNumber: typeof raw.bondNumber === 'string' ? raw.bondNumber.trim().slice(0, 120) : '',
          issuingBank: typeof raw.issuingBank === 'string' ? raw.issuingBank.trim().slice(0, 180) : '',
          amount: Math.max(0, Math.round(sanitizeFiniteNumberOnServer(raw.amount, 0))),
          issueDate: typeof raw.issueDate === 'string' ? raw.issueDate.trim().slice(0, 32) : '',
          expiryDate: typeof raw.expiryDate === 'string' ? raw.expiryDate.trim().slice(0, 32) : '',
          // Only Employer may mark a bank guarantee RELEASED
          status: !isEmployer && safeStatus === 'RELEASED' ? (existing?.status || 'ACTIVE') : safeStatus,
          beneficiary: typeof raw.beneficiary === 'string' ? raw.beneficiary.trim().slice(0, 180) : undefined,
          note: typeof raw.note === 'string' ? raw.note.slice(0, 800) : undefined,
          createdBy: typeof (existing?.createdBy ?? raw.createdBy) === 'string' ? String(existing?.createdBy ?? raw.createdBy).slice(0, 120) : undefined,
          createdAt: typeof (existing?.createdAt ?? raw.createdAt) === 'string' ? String(existing?.createdAt ?? raw.createdAt).slice(0, 64) : new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      }

      if (kind === 'TAX') {
        const rawKind = String(raw.kind || 'SSO_INSURANCE').trim().toUpperCase();
        const rawStatus = String(raw.status || 'PENDING').trim().toUpperCase();
        const safeStatus = VALID_FINANCE_TAX_STATUSES.has(rawStatus) ? rawStatus : 'PENDING';
        return {
          id,
          projectId: pid,
          kind: VALID_FINANCE_TAX_KINDS.has(rawKind) ? rawKind : 'SSO_INSURANCE',
          statementId: typeof raw.statementId === 'string' && raw.statementId.trim() ? raw.statementId.trim().slice(0, 80) : undefined,
          statementNumber: typeof raw.statementNumber === 'string' && raw.statementNumber.trim() ? raw.statementNumber.trim().slice(0, 80) : undefined,
          workshopRowCode: typeof raw.workshopRowCode === 'string' && raw.workshopRowCode.trim() ? raw.workshopRowCode.trim().slice(0, 80) : undefined,
          periodTitle: typeof raw.periodTitle === 'string' ? raw.periodTitle.trim().slice(0, 180) : '',
          amount: Math.max(0, Math.round(sanitizeFiniteNumberOnServer(raw.amount, 0))),
          paymentDate: typeof raw.paymentDate === 'string' ? raw.paymentDate.trim().slice(0, 32) : '',
          receiptNo: typeof raw.receiptNo === 'string' && raw.receiptNo.trim() ? raw.receiptNo.trim().slice(0, 160) : undefined,
          // Only Employer may seal a tax/SSO clearance record as CLEARED
          status: !isEmployer && safeStatus === 'CLEARED' ? (existing?.status || 'PAID') : safeStatus,
          note: typeof raw.note === 'string' ? raw.note.slice(0, 800) : undefined,
          createdBy: typeof (existing?.createdBy ?? raw.createdBy) === 'string' ? String(existing?.createdBy ?? raw.createdBy).slice(0, 120) : undefined,
          createdAt: typeof (existing?.createdAt ?? raw.createdAt) === 'string' ? String(existing?.createdAt ?? raw.createdAt).slice(0, 64) : new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      }

      if (kind === 'JOURNALS') {
        const rawLines = Array.isArray(raw.lines) ? raw.lines.slice(0, 100) : [];
        const cleanLines = rawLines
          .map((ln: any, idx: number) => ({
            id: String(ln?.id || `ln_${Date.now()}_${idx}`).trim().slice(0, 80),
            accountCode: typeof ln?.accountCode === 'string' ? ln.accountCode.trim().slice(0, 32) : '',
            accountName: typeof ln?.accountName === 'string' ? ln.accountName.trim().slice(0, 180) : '',
            description: typeof ln?.description === 'string' ? ln.description.trim().slice(0, 400) : undefined,
            debit: Math.max(0, Math.round(sanitizeFiniteNumberOnServer(ln?.debit, 0))),
            credit: Math.max(0, Math.round(sanitizeFiniteNumberOnServer(ln?.credit, 0))),
            costCenter: typeof ln?.costCenter === 'string' && ln.costCenter.trim() ? ln.costCenter.trim().slice(0, 80) : undefined,
          }))
          .filter((ln: any) => ln.accountCode && (ln.debit > 0 || ln.credit > 0));

        if (cleanLines.length < 2) return null;
        const totalDebit = cleanLines.reduce((s: number, l: any) => s + l.debit, 0);
        const totalCredit = cleanLines.reduce((s: number, l: any) => s + l.credit, 0);
        // Double-entry invariant: debit must strictly equal credit and be positive
        if (totalDebit <= 0 || totalDebit !== totalCredit) return null;

        const rawStatus = String(raw.status || 'DRAFT').trim().toUpperCase();
        const requestedStatus = VALID_FINANCE_JOURNAL_STATUSES.has(rawStatus) ? rawStatus : 'DRAFT';
        // Only Employer may finalize/post an accounting voucher
        const safeStatus = !isEmployer && requestedStatus === 'POSTED' ? (existing?.status || 'DRAFT') : requestedStatus;
        const rawSource = String(raw.sourceType || 'MANUAL').trim().toUpperCase();

        return {
          id,
          projectId: pid,
          voucherNumber: typeof raw.voucherNumber === 'string' ? raw.voucherNumber.trim().slice(0, 64) : '',
          date: typeof raw.date === 'string' ? raw.date.trim().slice(0, 32) : '',
          description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 600) : '',
          status: safeStatus,
          sourceType: VALID_FINANCE_JOURNAL_SOURCES.has(rawSource) ? rawSource : 'MANUAL',
          sourceRefKey:
            typeof raw.sourceRefKey === 'string' && raw.sourceRefKey.trim()
              ? raw.sourceRefKey.trim().slice(0, 120)
              : undefined,
          lines: cleanLines,
          totalDebit,
          totalCredit,
          createdBy: typeof (existing?.createdBy ?? raw.createdBy) === 'string' ? String(existing?.createdBy ?? raw.createdBy).slice(0, 120) : undefined,
          createdAt: typeof (existing?.createdAt ?? raw.createdAt) === 'string' ? String(existing?.createdAt ?? raw.createdAt).slice(0, 64) : new Date().toISOString(),
          postedBy: safeStatus === 'POSTED' && typeof raw.postedBy === 'string' ? raw.postedBy.slice(0, 120) : existing?.postedBy,
          postedAt: safeStatus === 'POSTED' ? (typeof raw.postedAt === 'string' ? raw.postedAt.slice(0, 64) : existing?.postedAt || new Date().toISOString()) : undefined,
          updatedAt: new Date().toISOString(),
        };
      }

      // EXPENSES
      const rawCat = String(raw.category || 'SITE_OVERHEAD').trim().toUpperCase();
      const rawSrc = String(raw.paymentSource || 'PETTY_CASH').trim().toUpperCase();
      const rawSt = String(raw.status || 'DRAFT').trim().toUpperCase();
      const requestedStatus = VALID_FINANCE_EXPENSE_STATUSES.has(rawSt) ? rawSt : 'DRAFT';
      const safeStatus =
        !isEmployer && (requestedStatus === 'APPROVED' || requestedStatus === 'PAID')
          ? existing?.status || 'DRAFT'
          : requestedStatus;

      return {
        id,
        projectId: pid,
        expenseDate: typeof raw.expenseDate === 'string' ? raw.expenseDate.trim().slice(0, 32) : '',
        category: VALID_FINANCE_EXPENSE_CATEGORIES.has(rawCat) ? rawCat : 'SITE_OVERHEAD',
        title: typeof raw.title === 'string' ? raw.title.trim().slice(0, 240) : '',
        vendorName: typeof raw.vendorName === 'string' && raw.vendorName.trim() ? raw.vendorName.trim().slice(0, 180) : undefined,
        invoiceNo: typeof raw.invoiceNo === 'string' && raw.invoiceNo.trim() ? raw.invoiceNo.trim().slice(0, 120) : undefined,
        costCenter: typeof raw.costCenter === 'string' && raw.costCenter.trim() ? raw.costCenter.trim().slice(0, 80) : undefined,
        paymentSource: VALID_FINANCE_EXPENSE_SOURCES.has(rawSrc) ? rawSrc : 'PETTY_CASH',
        amount: Math.max(0, Math.round(sanitizeFiniteNumberOnServer(raw.amount, 0))),
        status: safeStatus,
        linkedJournalId:
          typeof raw.linkedJournalId === 'string' && raw.linkedJournalId.trim()
            ? raw.linkedJournalId.trim().slice(0, 80)
            : existing?.linkedJournalId,
        note: typeof raw.note === 'string' ? raw.note.slice(0, 800) : undefined,
        createdBy: typeof (existing?.createdBy ?? raw.createdBy) === 'string' ? String(existing?.createdBy ?? raw.createdBy).slice(0, 120) : undefined,
        createdAt: typeof (existing?.createdAt ?? raw.createdAt) === 'string' ? String(existing?.createdAt ?? raw.createdAt).slice(0, 64) : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    };

    const incomingMap = new Map<string, any>();
    for (const inc of incomingList) {
      const id = String(inc?.id || '').trim();
      if (id) incomingMap.set(id, inc);
    }

    const handledIds = new Set<string>();
    const merged: any[] = [];

    for (const existing of existingList) {
      const id = String(existing?.id || '').trim();
      const pid = String(existing?.projectId || '').trim();
      if (!id) {
        merged.push(existing);
        continue;
      }
      handledIds.add(id);
      const inc = incomingMap.get(id);
      const isSealedRecord =
        (kind === 'BONDS' && existing.status === 'RELEASED') ||
        (kind === 'TAX' && existing.status === 'CLEARED') ||
        (kind === 'JOURNALS' && existing.status === 'POSTED') ||
        (kind === 'EXPENSES' && (existing.status === 'APPROVED' || existing.status === 'PAID'));

      // Locked projects and sealed records cannot be altered by non-Employer
      if ((pid && lockedProjectIds.has(pid)) || (isSealedRecord && !isEmployer)) {
        merged.push(existing);
        continue;
      }

      if (!inc) {
        // Only Employer may delete existing finance ledger records
        if (!isEmployer) {
          merged.push(existing);
        }
        continue;
      }

      const clean = sanitizeDoc(inc, id, existing);
      merged.push(clean || existing);
    }

    for (let i = 0; i < incomingList.length; i++) {
      const inc = incomingList[i];
      const id = String(inc?.id || '').trim();
      if (id && handledIds.has(id)) continue;
      const clean = sanitizeDoc(inc, `${kind.toLowerCase()}_${Date.now()}_${i}`, null);
      if (clean) {
        handledIds.add(clean.id);
        merged.push(clean);
      }
    }

    return merged;
  };

  const sanitizeFinancialDocValuesOnServer = (doc: any, existing: any | null): any => {
    const next = { ...doc };
    for (const f of FINANCIAL_NUMERIC_FIELDS) {
      if (next[f] !== undefined && next[f] !== null && next[f] !== '') {
        const fallback =
          existing && Number.isFinite(Number(existing[f])) ? Number(existing[f]) : 0;
        next[f] = sanitizeFiniteNumberOnServer(next[f], fallback);
      }
    }
    if (Array.isArray(next.materialsOnSiteItems)) {
      next.materialsOnSiteItems = next.materialsOnSiteItems.slice(0, 500).map((m: any) => {
        const qty = Math.max(0, sanitizeFiniteNumberOnServer(m?.quantity, 0));
        const unitPrice = Math.max(0, sanitizeFiniteNumberOnServer(m?.unitPrice, 0));
        const pct = Math.min(100, Math.max(0, sanitizeFiniteNumberOnServer(m?.payablePercent, 70)));
        return {
          ...m,
          id: String(m?.id || '').slice(0, 80),
          title: typeof m?.title === 'string' ? m.title.slice(0, 300) : '',
          unit: typeof m?.unit === 'string' ? m.unit.slice(0, 60) : '',
          quantity: qty,
          unitPrice,
          payablePercent: pct,
          totalAmount: Math.round(qty * unitPrice * (pct / 100)),
          note: typeof m?.note === 'string' ? m.note.slice(0, 500) : undefined,
        };
      });
    }
    if (Array.isArray(next.customLineItems)) {
      next.customLineItems = next.customLineItems.slice(0, 200).map((c: any) => ({
        ...c,
        id: String(c?.id || '').slice(0, 80),
        title: typeof c?.title === 'string' ? c.title.slice(0, 300) : '',
        kind: c?.kind === 'ADDITION' ? 'ADDITION' : 'DEDUCTION',
        amount: Math.max(0, Math.round(sanitizeFiniteNumberOnServer(c?.amount, 0))),
        referenceNo: typeof c?.referenceNo === 'string' ? c.referenceNo.slice(0, 160) : undefined,
        note: typeof c?.note === 'string' ? c.note.slice(0, 500) : undefined,
      }));
    }
    if (typeof next.number === 'string') next.number = next.number.trim().slice(0, 80);
    if (typeof next.title === 'string') next.title = next.title.slice(0, 500);
    if (typeof next.description === 'string') next.description = next.description.slice(0, 4000);
    if (typeof next.revisionReason === 'string') next.revisionReason = next.revisionReason.slice(0, 1000);
    if (typeof next.supersededReason === 'string') next.supersededReason = next.supersededReason.slice(0, 1000);
    if (typeof next.revisesStatementNumber === 'string') next.revisesStatementNumber = next.revisesStatementNumber.slice(0, 80);
    if (next.revisionNumber !== undefined) {
      next.revisionNumber = Math.max(0, Math.min(99, Math.round(sanitizeFiniteNumberOnServer(next.revisionNumber, 0))));
    }
    if (typeof next.directiveNumber === 'string') next.directiveNumber = next.directiveNumber.trim().slice(0, 120);
    return next;
  };

  // Server-side authoritative tri-party column isolation, baseline integrity, leaf recalculation & 100% weight normalization for Variation Order items
  const sanitizeVariationItemsOnServer = (
    incomingItems: any,
    existingItems: any[] | null,
    actorOrgType: string,
    context?: {
      project?: any;
      cbsNodes?: any[];
      estimates?: any[];
      existingStatus?: string;
    }
  ): any[] => {
    const normActor = String(actorOrgType || '').trim().toUpperCase();
    const isEmployer = normActor === 'EMPLOYER';
    const isConsultant = normActor === 'CONSULTANT';
    const isContractor = normActor === 'CONTRACTOR' || (!isEmployer && !isConsultant);

    const project = context?.project || null;
    const isBreakdown = isBreakdownContractTypeOnServer(project?.contractType);
    const projId = String(project?.id || '').trim();
    const existingStatusNorm = String(context?.existingStatus || 'DRAFT').trim().toUpperCase();
    const isExistingVo = existingItems !== null;
    const isLockedMidWorkflow =
      isExistingVo && existingStatusNorm !== 'DRAFT' && existingStatusNorm !== 'REJECTED';

    // Build authoritative baseline lookup maps from DB (never trust spoofed baseline fields on create!)
    const projCbsNodes =
      isBreakdown && Array.isArray(context?.cbsNodes)
        ? context!.cbsNodes!.filter((n: any) => !projId || String(n?.projectId || '').trim() === projId)
        : [];
    const cbsParentIds = new Set<string>();
    const cbsByNormCode = new Map<string, any>();
    for (const n of projCbsNodes) {
      if (n?.parentId) cbsParentIds.add(String(n.parentId));
      const nc = normalizeCbsCodeOnServer(n?.code);
      if (nc && !cbsByNormCode.has(nc)) cbsByNormCode.set(nc, n);
    }

    const projEstimates =
      !isBreakdown && Array.isArray(context?.estimates)
        ? context!.estimates!.filter(
            (e: any) => (!projId || String(e?.projectId || '').trim() === projId) && e?.isArchived !== true
          )
        : [];
    const estByNormCode = new Map<string, any>();
    for (const e of projEstimates) {
      const ec = normalizeCbsCodeOnServer(e?.code || e?.itemCode);
      if (ec && !estByNormCode.has(ec)) estByNormCode.set(ec, e);
    }

    const existingArr = Array.isArray(existingItems) ? existingItems : [];
    const incomingArr = Array.isArray(incomingItems) ? incomingItems.slice(0, 5000) : [];
    const existingByCode = new Map<string, any>();
    for (const ex of existingArr) {
      const codeKey = String(ex?.code || '').trim();
      if (codeKey) existingByCode.set(codeKey, ex);
    }

    const cleanNonNeg = (val: any, fallback?: number): number | undefined => {
      if (val === undefined || val === null || val === '') return fallback;
      const n = Number(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(0, n);
    };

    const cleanWeight = (val: any, fallback?: number): number | undefined => {
      if (val === undefined || val === null || val === '') return fallback;
      const n = Number(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.min(100, Math.max(0, n));
    };

    const isItemBaseline = (row: any): boolean =>
      Boolean(
        row &&
          !row.isNewItem &&
          (Number(row.originalQty || 0) > 0 || Number(row.originalAmount || 0) > 0)
      );

    const handledCodes = new Set<string>();
    const result: any[] = [];

    for (const raw of incomingArr) {
      if (!raw || typeof raw !== 'object') continue;
      const code = String(raw.code || '').trim().slice(0, 80);
      if (!code || handledCodes.has(code)) continue;
      handledCodes.add(code);

      const ex = existingByCode.get(code);
      if (ex) {
        const isBaselineRow = isItemBaseline(ex);
        const nextItem: any = {
          ...ex,
          // Preserve immutable baseline fields on existing rows
          code: ex.code,
          originalQty: cleanNonNeg(ex.originalQty, 0) ?? 0,
          ...(ex.originalAmount !== undefined ? { originalAmount: cleanNonNeg(ex.originalAmount, 0) } : {}),
          isNewItem: Boolean(ex.isNewItem),
          ...(ex.isBasePriceListClauseItem !== undefined
            ? { isBasePriceListClauseItem: Boolean(ex.isBasePriceListClauseItem) }
            : {}),
        };

        // Metadata (description/unit/unitPrice) may only be edited on newly added rows WHILE in DRAFT/REJECTED
        if (!isBaselineRow && !isLockedMidWorkflow) {
          if (typeof raw.description === 'string') nextItem.description = raw.description.slice(0, 1000);
          if (typeof raw.unit === 'string') nextItem.unit = raw.unit.slice(0, 60);
          if (raw.unitPrice !== undefined) nextItem.unitPrice = cleanNonNeg(raw.unitPrice, Number(ex.unitPrice || 0)) ?? 0;
          if (raw.isLumpSumRow !== undefined) nextItem.isLumpSumRow = Boolean(raw.isLumpSumRow);
          if (typeof raw.priceAnalysisRef === 'string') nextItem.priceAnalysisRef = raw.priceAnalysisRef.slice(0, 160);
          if (raw.independentCoefficient !== undefined) {
            const ic = Number(raw.independentCoefficient);
            if (Number.isFinite(ic) && ic > 0 && ic <= 100) nextItem.independentCoefficient = ic;
          }
        }

        // Strict tri-party column isolation: each organization may ONLY modify its own review column
        if (isContractor) {
          const cq = cleanNonNeg(raw.contractorQty, ex.contractorQty);
          if (cq !== undefined) nextItem.contractorQty = cq;
          const ca = cleanNonNeg(raw.contractorAmount, ex.contractorAmount);
          if (ca !== undefined) nextItem.contractorAmount = ca;
          const cw = cleanWeight(raw.contractorWeightFactor, ex.contractorWeightFactor);
          if (cw !== undefined) nextItem.contractorWeightFactor = cw;
        } else if (isConsultant) {
          const cq = cleanNonNeg(raw.consultantQty, ex.consultantQty);
          if (cq !== undefined) nextItem.consultantQty = cq;
          const ca = cleanNonNeg(raw.consultantAmount, ex.consultantAmount);
          if (ca !== undefined) nextItem.consultantAmount = ca;
          const cw = cleanWeight(raw.consultantWeightFactor, ex.consultantWeightFactor);
          if (cw !== undefined) nextItem.consultantWeightFactor = cw;
        } else if (isEmployer) {
          const eq = cleanNonNeg(raw.employerQty, ex.employerQty);
          if (eq !== undefined) nextItem.employerQty = eq;
          const ea = cleanNonNeg(raw.employerAmount, ex.employerAmount);
          if (ea !== undefined) nextItem.employerAmount = ea;
          const ew = cleanWeight(raw.employerWeightFactor, ex.employerWeightFactor);
          if (ew !== undefined) nextItem.employerWeightFactor = ew;
        }

        result.push(nextItem);
      } else {
        // Mid-workflow structural lock: forbid inserting brand-new rows after leaving DRAFT/REJECTED
        if (isLockedMidWorkflow) continue;

        const normCode = normalizeCbsCodeOnServer(code);
        const baselineCbsNode = !isExistingVo && isBreakdown ? cbsByNormCode.get(normCode) : undefined;
        const baselineEstRow = !isExistingVo && !isBreakdown ? estByNormCode.get(normCode) : undefined;
        const isAuthBaseline = Boolean(baselineCbsNode || baselineEstRow);

        const nextItem: any = {
          ...raw,
          code,
          description: baselineCbsNode
            ? String(baselineCbsNode.title || '').slice(0, 1000)
            : baselineEstRow
              ? String(baselineEstRow.description || '').slice(0, 1000)
              : typeof raw.description === 'string'
                ? raw.description.slice(0, 1000)
                : '',
          unit: baselineCbsNode
            ? String(baselineCbsNode.unit || 'مقطوع').slice(0, 60)
            : baselineEstRow
              ? String(baselineEstRow.unit || 'واحد').slice(0, 60)
              : typeof raw.unit === 'string'
                ? raw.unit.slice(0, 60)
                : '',
          unitPrice: baselineCbsNode
            ? cleanNonNeg(
                baselineCbsNode.unitPrice ||
                  (Number(baselineCbsNode.quantity || 0) > 0
                    ? Number(baselineCbsNode.budget || 0) / Number(baselineCbsNode.quantity)
                    : Number(baselineCbsNode.budget || 0)),
                0
              ) ?? 0
            : baselineEstRow
              ? cleanNonNeg(baselineEstRow.unitPrice, 0) ?? 0
              : cleanNonNeg(raw.unitPrice, 0) ?? 0,
          originalQty: baselineCbsNode
            ? cleanNonNeg(baselineCbsNode.quantity, 0) ?? 0
            : baselineEstRow
              ? cleanNonNeg(baselineEstRow.quantity, 0) ?? 0
              : 0,
          isNewItem: !isAuthBaseline,
        };

        if (baselineCbsNode) {
          nextItem.originalAmount = cleanNonNeg(baselineCbsNode.budget, 0) ?? 0;
          nextItem.isLumpSumRow =
            Boolean(raw.isLumpSumRow) ||
            Number(baselineCbsNode.quantity || 0) <= 1 ||
            String(baselineCbsNode.unit || '').includes('مقطوع') ||
            Number(baselineCbsNode.unitPrice || 0) <= 0;
          nextItem.originalWeightFactor = cleanWeight(baselineCbsNode.weightPercent, 0) ?? 0;
          nextItem.cbsNodeId = baselineCbsNode.id;
        } else if (baselineEstRow) {
          nextItem.originalAmount = Math.round(
            Number(nextItem.originalQty || 0) * Number(nextItem.unitPrice || 0)
          );
        } else {
          nextItem.originalAmount = 0;
          if (raw.isLumpSumRow !== undefined) nextItem.isLumpSumRow = Boolean(raw.isLumpSumRow);
        }

        if (typeof raw.priceListId === 'string') nextItem.priceListId = raw.priceListId.trim().slice(0, 80);
        if (typeof raw.priceAnalysisRef === 'string') nextItem.priceAnalysisRef = raw.priceAnalysisRef.slice(0, 160);
        if (raw.independentCoefficient !== undefined) {
          const ic = Number(raw.independentCoefficient);
          nextItem.independentCoefficient = Number.isFinite(ic) && ic > 0 && ic <= 100 ? ic : 1;
        }

        if (isContractor) {
          const cq = cleanNonNeg(raw.contractorQty, undefined);
          if (cq !== undefined) nextItem.contractorQty = cq; else delete nextItem.contractorQty;
          const ca = cleanNonNeg(raw.contractorAmount, undefined);
          if (ca !== undefined) nextItem.contractorAmount = ca; else delete nextItem.contractorAmount;
          const cw = cleanWeight(raw.contractorWeightFactor, undefined);
          if (cw !== undefined) nextItem.contractorWeightFactor = cw; else delete nextItem.contractorWeightFactor;
          delete nextItem.consultantQty;
          delete nextItem.consultantAmount;
          delete nextItem.consultantWeightFactor;
          delete nextItem.employerQty;
          delete nextItem.employerAmount;
          delete nextItem.employerWeightFactor;
        } else if (isConsultant) {
          const cq = cleanNonNeg(raw.consultantQty, undefined);
          if (cq !== undefined) nextItem.consultantQty = cq; else delete nextItem.consultantQty;
          const ca = cleanNonNeg(raw.consultantAmount, undefined);
          if (ca !== undefined) nextItem.consultantAmount = ca; else delete nextItem.consultantAmount;
          const cw = cleanWeight(raw.consultantWeightFactor, undefined);
          if (cw !== undefined) nextItem.consultantWeightFactor = cw; else delete nextItem.consultantWeightFactor;
          if (isExistingVo) {
            nextItem.contractorQty = 0;
            delete nextItem.contractorAmount;
            delete nextItem.contractorWeightFactor;
          } else {
            const c0 = cleanNonNeg(raw.contractorQty, undefined);
            if (c0 !== undefined) nextItem.contractorQty = c0; else delete nextItem.contractorQty;
            const ca0 = cleanNonNeg(raw.contractorAmount, undefined);
            if (ca0 !== undefined) nextItem.contractorAmount = ca0; else delete nextItem.contractorAmount;
          }
          delete nextItem.employerQty;
          delete nextItem.employerAmount;
          delete nextItem.employerWeightFactor;
        } else if (isEmployer) {
          const eq = cleanNonNeg(raw.employerQty, undefined);
          if (eq !== undefined) nextItem.employerQty = eq; else delete nextItem.employerQty;
          const ea = cleanNonNeg(raw.employerAmount, undefined);
          if (ea !== undefined) nextItem.employerAmount = ea; else delete nextItem.employerAmount;
          const ew = cleanWeight(raw.employerWeightFactor, undefined);
          if (ew !== undefined) nextItem.employerWeightFactor = ew; else delete nextItem.employerWeightFactor;
          if (isExistingVo) {
            nextItem.contractorQty = 0;
            delete nextItem.contractorAmount;
            delete nextItem.contractorWeightFactor;
            delete nextItem.consultantQty;
            delete nextItem.consultantAmount;
            delete nextItem.consultantWeightFactor;
          }
        }

        result.push(nextItem);
      }
    }

    // Preserve any existing contract baseline rows (including lump-sum CBS rows where originalAmount > 0) omitted by an incoming edit
    for (const ex of existingArr) {
      const codeKey = String(ex?.code || '').trim();
      if (!codeKey || handledCodes.has(codeKey)) continue;
      if (isItemBaseline(ex)) {
        result.push(ex);
      }
    }

    // Authoritative server-side recalculation for Breakdown (CBS / LUMP_SUM / COST_PLUS) Variation Orders
    if (isBreakdown && result.length > 0) {
      const parentCodeSet = new Set<string>();
      for (const p of result) {
        const pCode = String(p.code || '').trim();
        if (result.some((c) => isVariationDescendantCodeOnServer(pCode, String(c.code || '')))) {
          parentCodeSet.add(pCode);
        }
      }
      const leafItems = result.filter((it) => !parentCodeSet.has(String(it.code || '').trim()));

      // 1. Recompute authoritative leaf amounts from qty * unitPrice (or validated lump-sum integer amounts)
      for (const it of leafItems) {
        const uPrice = Math.max(0, Number(it.unitPrice || 0));
        const isLump = Boolean(it.isLumpSumRow) || uPrice <= 0;
        const origQ = Math.max(0, Number(it.originalQty || 0));
        const origA = isLump
          ? Math.max(0, Math.round(Number(it.originalAmount || 0)))
          : Math.round(origQ * uPrice);
        it.originalAmount = origA;

        const contQ = Math.max(0, Number(it.contractorQty ?? origQ));
        const contA = isLump
          ? Math.max(0, Math.round(Number(it.contractorAmount ?? origA)))
          : Math.round(contQ * uPrice);
        it.contractorAmount = contA;

        if (it.consultantQty !== undefined || it.consultantAmount !== undefined) {
          const consQ = Math.max(0, Number(it.consultantQty ?? contQ));
          it.consultantAmount = isLump
            ? Math.max(0, Math.round(Number(it.consultantAmount ?? contA)))
            : Math.round(consQ * uPrice);
        }
        if (it.employerQty !== undefined || it.employerAmount !== undefined) {
          const empQ = Math.max(0, Number(it.employerQty ?? it.consultantQty ?? contQ));
          const fallbackCons = it.consultantAmount !== undefined ? Number(it.consultantAmount) : contA;
          it.employerAmount = isLump
            ? Math.max(0, Math.round(Number(it.employerAmount ?? fallbackCons)))
            : Math.round(empQ * uPrice);
        }
      }

      // 2. Auto-normalize leaf weights to EXACTLY 100.00% for each role
      const normalizeRoleWeights = (role: 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER') => {
        const getAmt = (it: any) =>
          role === 'CONTRACTOR'
            ? Number(it.contractorAmount ?? it.originalAmount ?? 0)
            : role === 'CONSULTANT'
              ? Number(it.consultantAmount ?? it.contractorAmount ?? it.originalAmount ?? 0)
              : Number(it.employerAmount ?? it.consultantAmount ?? it.contractorAmount ?? it.originalAmount ?? 0);

        const total = leafItems.reduce((s, it) => s + Math.max(0, getAmt(it)), 0);
        if (total <= 0) {
          for (const it of leafItems) {
            if (role === 'CONTRACTOR') {
              it.contractorWeightFactor = 0;
              it.weightFactor = 0;
            } else if (role === 'CONSULTANT') {
              it.consultantWeightFactor = 0;
            } else {
              it.employerWeightFactor = 0;
            }
          }
          return;
        }
        let sumW = 0;
        let largest = leafItems[0];
        let largestAmt = -1;
        for (const it of leafItems) {
          const a = Math.max(0, getAmt(it));
          const w = Number(((a / total) * 100).toFixed(2));
          sumW += w;
          if (a > largestAmt) {
            largestAmt = a;
            largest = it;
          }
          if (role === 'CONTRACTOR') {
            it.contractorWeightFactor = w;
            it.weightFactor = w;
          } else if (role === 'CONSULTANT') {
            it.consultantWeightFactor = w;
          } else {
            it.employerWeightFactor = w;
          }
        }
        const diff = Number((100 - sumW).toFixed(2));
        if (largest && Math.abs(diff) > 0 && Math.abs(diff) <= 5) {
          if (role === 'CONTRACTOR') {
            largest.contractorWeightFactor = Number(Math.max(0, largest.contractorWeightFactor + diff).toFixed(2));
            largest.weightFactor = largest.contractorWeightFactor;
          } else if (role === 'CONSULTANT') {
            largest.consultantWeightFactor = Number(Math.max(0, largest.consultantWeightFactor + diff).toFixed(2));
          } else {
            largest.employerWeightFactor = Number(Math.max(0, largest.employerWeightFactor + diff).toFixed(2));
          }
        }
      };
      normalizeRoleWeights('CONTRACTOR');
      if (leafItems.some((it) => it.consultantQty !== undefined || it.consultantAmount !== undefined)) {
        normalizeRoleWeights('CONSULTANT');
      }
      if (leafItems.some((it) => it.employerQty !== undefined || it.employerAmount !== undefined)) {
        normalizeRoleWeights('EMPLOYER');
      }

      // 3. Recompute parent summary node amounts and weights strictly from leaf descendants
      for (const p of result) {
        const pCode = String(p.code || '').trim();
        if (!parentCodeSet.has(pCode)) continue;
        const kids = leafItems.filter((lf) => isVariationDescendantCodeOnServer(pCode, String(lf.code || '')));
        if (kids.length === 0) continue;
        p.originalAmount = Math.round(kids.reduce((s, k) => s + Number(k.originalAmount || 0), 0));
        p.contractorAmount = Math.round(kids.reduce((s, k) => s + Number(k.contractorAmount || 0), 0));
        p.contractorWeightFactor = Number(kids.reduce((s, k) => s + Number(k.contractorWeightFactor || 0), 0).toFixed(2));
        p.weightFactor = p.contractorWeightFactor;
        if (kids.some((k) => k.consultantAmount !== undefined)) {
          p.consultantAmount = Math.round(
            kids.reduce((s, k) => s + Number(k.consultantAmount ?? k.contractorAmount ?? 0), 0)
          );
          p.consultantWeightFactor = Number(
            kids.reduce((s, k) => s + Number(k.consultantWeightFactor ?? k.contractorWeightFactor ?? 0), 0).toFixed(2)
          );
        }
        if (kids.some((k) => k.employerAmount !== undefined)) {
          p.employerAmount = Math.round(
            kids.reduce((s, k) => s + Number(k.employerAmount ?? k.consultantAmount ?? k.contractorAmount ?? 0), 0)
          );
          p.employerWeightFactor = Number(
            kids.reduce((s, k) => s + Number(k.employerWeightFactor ?? k.consultantWeightFactor ?? k.contractorWeightFactor ?? 0), 0).toFixed(2)
          );
        }
        // Keep unit-price metadata neutral on summary parents
        const cbsNode = cbsByNormCode.get(normalizeCbsCodeOnServer(pCode));
        if (cbsNode && cbsParentIds.has(String(cbsNode.id))) {
          p.isSummaryParent = true;
        }
      }
    }

    return result;
  };

  const stampWorkflowHistoryOnServer = (
    existingHistory: any,
    incomingHistory: any,
    actorUserId: string,
    actorDisplayName: string,
    actorOrgId: string
  ): any[] | undefined => {
    const baseHist = Array.isArray(existingHistory) ? existingHistory : [];
    const incHist = Array.isArray(incomingHistory) ? incomingHistory : [];
    if (baseHist.length === 0 && incHist.length === 0) return undefined;
    if (incHist.length <= baseHist.length) {
      return baseHist;
    }
    const appended = incHist.slice(baseHist.length, baseHist.length + 20).map((entry: any) => {
      if (!entry || typeof entry !== 'object') return entry;
      const stamped: any = { ...entry };
      if (actorUserId) {
        if ('userId' in stamped || !stamped.actorId) stamped.userId = actorUserId;
        if ('actorId' in stamped) stamped.actorId = actorUserId;
      }
      if (actorDisplayName) {
        if ('userName' in stamped || !stamped.actorName) stamped.userName = actorDisplayName;
        if ('actorName' in stamped) stamped.actorName = actorDisplayName;
      }
      if (actorOrgId) {
        if ('orgId' in stamped || !stamped.actorOrgId) stamped.orgId = actorOrgId;
        if ('actorOrgId' in stamped) stamped.actorOrgId = actorOrgId;
      }
      return stamped;
    });
    return [...baseHist, ...appended].slice(-500);
  };

  const isUnitPriceProjectOnServer = (proj: any): boolean => {
    if (!proj || typeof proj !== 'object') return false;
    const raw = String(proj.contractType || 'FEHREST_BAHA').trim().toUpperCase();
    return raw !== 'CBS' && raw !== 'LUMP_SUM' && raw !== 'COST_PLUS';
  };

  const isAdjustmentFinalFrozenOnServer = (doc: any): boolean => {
    if (!doc || typeof doc !== 'object') return false;
    return Boolean(doc.isFinalFrozen === true || isFinancialDocFinalApprovedOnServer(doc));
  };

  const sanitizeAdjustmentSnapshotOnServer = (
    rawSnap: any,
    isFrozen: boolean,
    frozenAt?: string,
    frozenBy?: string
  ): any => {
    if (!rawSnap || typeof rawSnap !== 'object') return undefined;
    const safeLines = Array.isArray(rawSnap.chapterLines)
      ? rawSnap.chapterLines.slice(0, 2000).map((line: any) => ({
          periodId: String(line?.periodId || '').slice(0, 80),
          chapterCode: String(line?.chapterCode || '').slice(0, 80),
          disciplineKey: String(line?.disciplineKey || 'CIVIL').slice(0, 40),
          prevCumulativeWork: Math.round(sanitizeFiniteNumberOnServer(line?.prevCumulativeWork, 0)),
          currCumulativeWork: Math.round(sanitizeFiniteNumberOnServer(line?.currCumulativeWork, 0)),
          periodWorkAmount: Math.round(sanitizeFiniteNumberOnServer(line?.periodWorkAmount, 0)),
          ...(line?.excludedForeignAmount !== undefined
            ? { excludedForeignAmount: Math.round(sanitizeFiniteNumberOnServer(line.excludedForeignAmount, 0)) }
            : {}),
          starredPortionAmount: Math.round(sanitizeFiniteNumberOnServer(line?.starredPortionAmount, 0)),
          baseIndex: sanitizeFiniteNumberOnServer(line?.baseIndex, 0),
          performanceIndex: sanitizeFiniteNumberOnServer(line?.performanceIndex, 0),
          ...(line?.capIndex !== undefined
            ? { capIndex: sanitizeFiniteNumberOnServer(line.capIndex, 0) }
            : {}),
          ...(line?.starredBaseIndex !== undefined
            ? { starredBaseIndex: sanitizeFiniteNumberOnServer(line.starredBaseIndex, 0) }
            : {}),
          effectivePerfIndex: sanitizeFiniteNumberOnServer(line?.effectivePerfIndex, 0),
          ...(line?.adjustableFactor !== undefined
            ? { adjustableFactor: sanitizeFiniteNumberOnServer(line.adjustableFactor, 1) }
            : {}),
          adjustmentAmount: Math.round(sanitizeFiniteNumberOnServer(line?.adjustmentAmount, 0)),
        }))
      : [];
    const nowIso = new Date().toISOString();
    const safeMode =
      rawSnap.adjustmentMode === 'CBS_FORMULA_EPC' || rawSnap.adjustmentMode === 'CBS_INDEX'
        ? rawSnap.adjustmentMode
        : 'UNIT_PRICE_INDEX';
    return {
      grossAdjustment: Math.round(sanitizeFiniteNumberOnServer(rawSnap.grossAdjustment, 0)),
      deductedProvisional: Math.round(sanitizeFiniteNumberOnServer(rawSnap.deductedProvisional, 0)),
      netPayableAdjustment: Math.round(sanitizeFiniteNumberOnServer(rawSnap.netPayableAdjustment, 0)),
      totalBaseWorkAmount: Math.round(sanitizeFiniteNumberOnServer(rawSnap.totalBaseWorkAmount, 0)),
      excludedInvoiceAmount: Math.round(sanitizeFiniteNumberOnServer(rawSnap.excludedInvoiceAmount, 0)),
      ...(rawSnap.excludedForeignTotalAmount !== undefined
        ? { excludedForeignTotalAmount: Math.round(sanitizeFiniteNumberOnServer(rawSnap.excludedForeignTotalAmount, 0)) }
        : {}),
      starredTotalAmount: Math.round(sanitizeFiniteNumberOnServer(rawSnap.starredTotalAmount, 0)),
      weightedAverageK: sanitizeFiniteNumberOnServer(rawSnap.weightedAverageK, 0),
      weightedIndexGrowthPercent: sanitizeFiniteNumberOnServer(rawSnap.weightedIndexGrowthPercent, 0),
      adjustmentMode: safeMode,
      ...(rawSnap.formulaFixedCoeff !== undefined
        ? { formulaFixedCoeff: sanitizeFiniteNumberOnServer(rawSnap.formulaFixedCoeff, 0) }
        : {}),
      chapterLines: safeLines,
      capturedAt:
        typeof rawSnap.capturedAt === 'string' && rawSnap.capturedAt.trim()
          ? rawSnap.capturedAt.trim().slice(0, 64)
          : nowIso,
      ...(isFrozen
        ? {
            frozenAt: frozenAt || nowIso,
            ...(frozenBy ? { frozenBy } : {}),
          }
        : {}),
      isFrozenSnapshot: Boolean(isFrozen),
    };
  };

  const recomputeAdjustmentOnServer = (params: {
    project: any;
    adjustment: any;
    rawSnap?: any;
    cbsStatements: any[];
    cbsNodes: any[];
    adjustmentPool: any[];
    selfId: string;
    isFrozen: boolean;
    frozenAt?: string;
    frozenBy?: string;
  }): {
    rejectedZeroWork?: boolean;
    snapshot?: any;
    netPayableAmount?: number;
    recordedStatementNetAmount?: number;
    deductedProvisionalAmount?: number;
    linkedProvisionalAdjustmentId?: string;
  } => {
    const {
      project,
      adjustment,
      rawSnap,
      cbsStatements,
      cbsNodes,
      adjustmentPool,
      selfId,
      isFrozen,
      frozenAt,
      frozenBy,
    } = params;
    const pid = String(project?.id || adjustment?.projectId || '').trim();
    const stmtId = String(adjustment?.statementId || '').trim();
    const adjType = String(adjustment?.adjustmentType || 'FINAL').trim().toUpperCase();

    // Compute authoritative approved provisional deduction from server pool
    const approvedProvisionals = (Array.isArray(adjustmentPool) ? adjustmentPool : []).filter(
      (other) =>
        other &&
        String(other.id || '').trim() !== selfId &&
        (!pid || String(other.projectId || '').trim() === pid) &&
        other.isArchived !== true &&
        String(other.statementId || '').trim() === stmtId &&
        String(other.adjustmentType || '').trim().toUpperCase() === 'PROVISIONAL' &&
        isAdjustmentRecordApproved(other)
    );
    const deductedProvisional =
      adjType === 'FINAL' || adjType === 'DIFFERENTIAL'
        ? Math.round(approvedProvisionals.reduce((sum, p) => sum + resolveAdjustmentNetAmount(p), 0))
        : 0;
    const linkedProvId = approvedProvisionals[0]?.id
      ? String(approvedProvisionals[0].id).trim()
      : undefined;

    const cbsStmt = (Array.isArray(cbsStatements) ? cbsStatements : []).find(
      (s) => s && String(s.id || '').trim() === stmtId && (!pid || String(s.projectId || '').trim() === pid)
    );

    if (cbsStmt && Array.isArray(cbsStmt.values)) {
      const cbsCfg = resolveCbsAdjustmentConfig(project, adjustment);
      const cbsBd = computeCbsStatementPeriodBreakdown({
        projectId: pid,
        statement: cbsStmt,
        cbsNodes,
        excludeForeignPortion: cbsCfg.excludeForeignPortion,
        foreignCurrencyPortionPercent: cbsCfg.foreignCurrencyPortionPercent,
        projectCurrency: project?.currency || 'ریال',
      });

      // Strictly reject phantom adjustments on zero-eligible-work CBS statements
      if (cbsBd.totalEligibleRialWork <= 0) {
        return { rejectedZeroWork: true };
      }

      const totalDays = Math.max(1, Number(adjustment?.totalDays || 1));
      const coeff =
        adjustment?.coefficient !== undefined && Number.isFinite(Number(adjustment.coefficient))
          ? Number(adjustment.coefficient)
          : cbsCfg.suggestedDefaultCoeff;
      const selectedCodes = Array.isArray(adjustment?.selectedRootCodes)
        ? adjustment.selectedRootCodes.map((c: any) => normalizeCbsCodeClean(String(c || '')))
        : [];
      const projNodes = (Array.isArray(cbsNodes) ? cbsNodes : []).filter(
        (n) => n && !n.isArchived && (!pid || !n.projectId || String(n.projectId).trim() === pid)
      );

      const collectDescendantsByCode = (rootCode: string): string[] => {
        const root = projNodes.find((n) => normalizeCbsCodeClean(n.code) === rootCode);
        if (!root) return [];
        const byParent = new Map<string, any[]>();
        for (const n of projNodes) {
          const p = String(n.parentId || '').trim();
          if (!p) continue;
          const arr = byParent.get(p) || [];
          arr.push(n);
          byParent.set(p, arr);
        }
        const walk = (nid: string): string[] => {
          const kids = byParent.get(nid) || [];
          const out: string[] = [];
          for (const k of kids) {
            out.push(normalizeCbsCodeClean(k.code));
            out.push(...walk(String(k.id || '')));
          }
          return out;
        };
        return walk(String(root.id || ''));
      };

      let grossTotal = 0;
      let totalWeightedWork = 0;
      let weightedRawGrowthSum = 0;
      let totalExcludedForeign = 0;
      const chapterLines: any[] = [];
      const delayType = String(adjustment?.delayType || 'ON_TIME').trim().toUpperCase() as
        | 'ON_TIME'
        | 'AUTHORIZED_DELAY'
        | 'UNAUTHORIZED_DELAY';

      for (const period of Array.isArray(adjustment?.periods) ? adjustment.periods : []) {
        const ratio = Number(period?.days || 0) / totalDays;
        for (const idx of Array.isArray(period?.indices) ? period.indices : []) {
          const normChCode = normalizeCbsCodeClean(String(idx?.chapterCode || ''));
          if (!normChCode) continue;
          if (selectedCodes.length > 0 && !selectedCodes.includes(normChCode)) {
            const descCodes = collectDescendantsByCode(normChCode);
            if (!descCodes.some((c) => selectedCodes.includes(c))) continue;
          }

          const amount = resolveCbsRootEffectiveAmountFromBreakdown({
            rootCode: normChCode,
            cbsNodes: projNodes,
            projectId: pid,
            amountMap: cbsBd.chapterMap,
            selectedCodes: selectedCodes.length > 0 ? selectedCodes : undefined,
          });
          const excludedForeignLine = resolveCbsRootEffectiveAmountFromBreakdown({
            rootCode: normChCode,
            cbsNodes: projNodes,
            projectId: pid,
            amountMap: cbsBd.foreignMap,
            selectedCodes: selectedCodes.length > 0 ? selectedCodes : undefined,
          });

          const baseIdx = Number(idx?.baseIndex || 0);
          const perfIdx = Number(idx?.performanceIndex || 0);
          const capIdx =
            idx?.capIndex !== undefined && Number.isFinite(Number(idx.capIndex))
              ? Number(idx.capIndex)
              : undefined;
          const computed = computeAdjustmentChapterValue({
            amount,
            baseIdx,
            perfIdx,
            ratio,
            coeff,
            delayType,
            capIdx,
            adjustableFactor: cbsCfg.adjustableFactor,
          });

          grossTotal += computed.val;
          totalExcludedForeign += excludedForeignLine * ratio;
          const periodShareWork = amount * ratio;
          totalWeightedWork += periodShareWork;
          if (baseIdx > 0) {
            weightedRawGrowthSum += periodShareWork * (computed.effectivePerfIdx / baseIdx - 1);
          }

          chapterLines.push({
            periodId: String(period?.id || '').slice(0, 80),
            chapterCode: String(idx?.chapterCode || normChCode).slice(0, 80),
            disciplineKey: String(idx?.discipline || 'CBS').slice(0, 40),
            prevCumulativeWork: 0,
            currCumulativeWork: Math.round(amount),
            periodWorkAmount: Math.round(amount),
            excludedForeignAmount: Math.round(excludedForeignLine),
            starredPortionAmount: 0,
            baseIndex: baseIdx,
            performanceIndex: perfIdx,
            ...(capIdx !== undefined ? { capIndex: capIdx } : {}),
            effectivePerfIndex: computed.effectivePerfIdx,
            adjustableFactor: cbsCfg.adjustableFactor,
            adjustmentAmount: Math.round(computed.val),
          });
        }
      }

      const grossAdjustment = Math.round(grossTotal);
      const netPayableAdjustment = grossAdjustment - deductedProvisional;
      const weightedAverageK = totalWeightedWork !== 0 ? grossTotal / totalWeightedWork : 0;
      const weightedIndexGrowthPercent =
        totalWeightedWork !== 0 ? (weightedRawGrowthSum / totalWeightedWork) * 100 : 0;
      const nowIso = new Date().toISOString();

      return {
        snapshot: {
          grossAdjustment,
          deductedProvisional,
          netPayableAdjustment,
          totalBaseWorkAmount: Math.round(totalWeightedWork),
          excludedInvoiceAmount: 0,
          excludedForeignTotalAmount: Math.round(totalExcludedForeign),
          starredTotalAmount: 0,
          weightedAverageK,
          weightedIndexGrowthPercent,
          adjustmentMode: cbsCfg.mode,
          ...(cbsCfg.mode === 'CBS_FORMULA_EPC' ? { formulaFixedCoeff: cbsCfg.fixedCoeff } : {}),
          chapterLines,
          capturedAt: nowIso,
          ...(isFrozen
            ? {
                frozenAt: frozenAt || nowIso,
                ...(frozenBy ? { frozenBy } : {}),
              }
            : {}),
          isFrozenSnapshot: Boolean(isFrozen),
        },
        netPayableAmount: netPayableAdjustment,
        recordedStatementNetAmount: Math.round(cbsBd.totalEligibleRialWork),
        deductedProvisionalAmount: deductedProvisional,
        ...(linkedProvId ? { linkedProvisionalAdjustmentId: linkedProvId } : {}),
      };
    }

    // Non-CBS fallback: sanitize snapshot and enforce line-sum gross + server-derived provisional deduction
    const sanitized = rawSnap
      ? sanitizeAdjustmentSnapshotOnServer(rawSnap, isFrozen, frozenAt, frozenBy)
      : undefined;
    if (sanitized) {
      const lineSum = Array.isArray(sanitized.chapterLines) && sanitized.chapterLines.length > 0
        ? Math.round(
            sanitized.chapterLines.reduce(
              (s: number, l: any) => s + Number(l?.adjustmentAmount || 0),
              0
            )
          )
        : sanitized.grossAdjustment;
      sanitized.grossAdjustment = lineSum;
      sanitized.deductedProvisional = deductedProvisional;
      sanitized.netPayableAdjustment = lineSum - deductedProvisional;
      return {
        snapshot: sanitized,
        netPayableAmount: sanitized.netPayableAdjustment,
        deductedProvisionalAmount: deductedProvisional,
        ...(linkedProvId ? { linkedProvisionalAdjustmentId: linkedProvId } : {}),
      };
    }

    return {
      deductedProvisionalAmount: deductedProvisional,
      ...(linkedProvId ? { linkedProvisionalAdjustmentId: linkedProvId } : {}),
    };
  };

  const validateAdjustmentPayloadOnServer = (
    candidate: any,
    pid: string,
    selfId: string,
    activePool: any[]
  ): boolean => {
    if (!candidate || typeof candidate !== 'object') return false;
    const stmtId = String(candidate.statementId || '').trim();
    if (!stmtId) return false;

    const totalDays = Number(candidate.totalDays);
    if (!Number.isFinite(totalDays) || totalDays <= 0 || totalDays > 3660) return false;

    const coeff = Number(candidate.coefficient ?? 0.95);
    if (!Number.isFinite(coeff) || coeff <= 0 || coeff > 2) return false;

    const periods = Array.isArray(candidate.periods) ? candidate.periods : [];
    if (periods.length === 0 || periods.length > 24) return false;

    let sumDays = 0;
    const delayType = String(candidate.delayType || 'ON_TIME').trim().toUpperCase();
    for (const p of periods) {
      if (!p || typeof p !== 'object') return false;
      const pDays = Number(p.days);
      if (!Number.isFinite(pDays) || pDays < 0 || pDays > 3660) return false;
      sumDays += pDays;
      const indices = Array.isArray(p.indices) ? p.indices : [];
      if (indices.length > 500) return false;
      for (const idx of indices) {
        if (!idx || typeof idx !== 'object') return false;
        const bIdx = Number(idx.baseIndex);
        const perfIdx = Number(idx.performanceIndex);
        if (!Number.isFinite(bIdx) || bIdx <= 0) return false;
        if (!Number.isFinite(perfIdx) || perfIdx <= 0) return false;
        if (delayType === 'UNAUTHORIZED_DELAY') {
          const capIdx = Number(idx.capIndex);
          if (idx.capIndex === undefined || !Number.isFinite(capIdx) || capIdx <= 0) {
            return false;
          }
        }
        if (
          idx.starredBaseIndex !== undefined &&
          idx.starredBaseIndex !== null &&
          String(idx.starredBaseIndex) !== ''
        ) {
          const sBase = Number(idx.starredBaseIndex);
          if (!Number.isFinite(sBase) || sBase <= 0) return false;
        }
      }
    }

    if (candidate.isMultiPeriod === true && Math.round(sumDays) !== Math.round(totalDays)) {
      return false;
    }

    const adjType = String(candidate.adjustmentType || 'FINAL').trim().toUpperCase();
    if (adjType === 'FINAL' && pid) {
      const dupFinal = activePool.some(
        (other) =>
          other &&
          String(other.id || '').trim() !== selfId &&
          String(other.projectId || '').trim() === pid &&
          other.isArchived !== true &&
          String(other.statementId || '').trim() === stmtId &&
          String(other.adjustmentType || 'FINAL').trim().toUpperCase() === 'FINAL'
      );
      if (dupFinal) return false;
    }

    return true;
  };

  const mergeNonAdminMaterialsDocs = (
    existingDocs: any[],
    incomingDocs: any[],
    existingProjects: any[],
    actorOrgId: string,
    actorOrgType: string,
    docKind: 'MRS' | 'MIV' | 'MRV' | 'STOCKTAKING'
  ): any[] => {
    const existingList = Array.isArray(existingDocs) ? existingDocs : [];
    const incomingList = Array.isArray(incomingDocs) ? incomingDocs : [];
    const projectsList = Array.isArray(existingProjects) ? existingProjects : [];
    const normOrgType = String(actorOrgType || '').trim().toUpperCase();
    const isEmployer = normOrgType === 'EMPLOYER';
    const isConsultant = normOrgType === 'CONSULTANT';
    const isContractor = normOrgType === 'CONTRACTOR' || (!isEmployer && !isConsultant);

    const lockedProjectIds = new Set<string>();
    const projectMap = new Map<string, any>();
    for (const p of projectsList) {
      const pid = String(p?.id || '').trim();
      if (!pid) continue;
      projectMap.set(pid, p);
      if (
        p.status === 'ARCHIVED' ||
        p.approvalStatus === 'PENDING_APPROVAL' ||
        p.approvalStatus === 'REJECTED'
      ) {
        lockedProjectIds.add(pid);
      }
    }

    const getDocStatusUpper = (doc: any) =>
      String(doc?.workflowStatus || doc?.status || 'DRAFT').trim().toUpperCase();

    const isEmployerTierStatus = (st: string) =>
      st === 'APPROVED_BY_EMPLOYER' || st === 'FINAL_APPROVED' || st === 'APPROVED';

    const isConsultantOrAboveStatus = (st: string) =>
      st === 'APPROVED_BY_CONSULTANT' ||
      st === 'SENT_TO_EMPLOYER' ||
      st === 'IN_EMPLOYER_REVIEW' ||
      isEmployerTierStatus(st);

    const sanitizeMrsItemsForActor = (incItems: any[], existingItems: any[]): any[] => {
      if (docKind !== 'MRS' || !isContractor) {
        return Array.isArray(incItems) ? incItems : [];
      }
      const existingItemById = new Map<string, any>(
        (Array.isArray(existingItems) ? existingItems : []).map((it: any) => [String(it?.id || ''), it])
      );
      return (Array.isArray(incItems) ? incItems : []).map((it: any) => {
        const prior = existingItemById.get(String(it?.id || ''));
        return {
          ...it,
          qcStatus: prior?.qcStatus || 'PENDING_LAB',
          testSheetNo: prior?.testSheetNo || '',
        };
      });
    };

    const incomingMap = new Map<string, any>();
    for (const inc of incomingList) {
      const id = String(inc?.id || '').trim();
      if (id) incomingMap.set(id, inc);
    }

    const handledIds = new Set<string>();
    const merged: any[] = [];

    for (const existing of existingList) {
      const id = String(existing?.id || '').trim();
      const pid = String(existing?.projectId || '').trim();
      if (!id) {
        merged.push(existing);
        continue;
      }
      handledIds.add(id);
      const inc = incomingMap.get(id);

      // Final frozen docs or locked projects are strictly immutable for non-SYSTEM_ADMIN
      if (existing.isFinalFrozen === true || (pid && lockedProjectIds.has(pid))) {
        merged.push(existing);
        continue;
      }

      // Deletion guard: only DRAFT or REJECTED docs belonging to actor's org (or unowned) may be deleted
      if (!inc) {
        const existingSt = getDocStatusUpper(existing);
        const isDeletable = existingSt === 'DRAFT' || existingSt === 'REJECTED';
        const isOwnerOrg =
          !existing.ownerOrgId ||
          String(existing.ownerOrgId).trim() === String(actorOrgId || '').trim();
        if (!isDeletable || !isOwnerOrg) {
          merged.push(existing);
        }
        continue;
      }

      const existingSt = getDocStatusUpper(existing);
      const isContractorCustody = (st: string) =>
        st === 'DRAFT' ||
        st === 'IN_REVIEW' ||
        st === 'APPROVED_INTERNAL' ||
        st === 'REJECTED';
      const isEmployerCustody = (st: string) =>
        st === 'SENT_TO_EMPLOYER' ||
        st === 'IN_EMPLOYER_REVIEW' ||
        st === 'APPROVED_BY_EMPLOYER' ||
        st === 'FINAL_APPROVED' ||
        st === 'APPROVED';

      // Custody immutability: once handed off beyond actor's organization, actor cannot overwrite or recall
      if (isContractor && !isContractorCustody(existingSt)) {
        merged.push(existing);
        continue;
      }
      if (isConsultant && isEmployerCustody(existingSt)) {
        merged.push(existing);
        continue;
      }

      const incSt = getDocStatusUpper(inc);
      let safeStatus = inc.status ?? existing.status ?? 'DRAFT';
      let safeWorkflowStatus = inc.workflowStatus ?? existing.workflowStatus;
      let safeFrozen = Boolean(inc.isFinalFrozen);

      if (!isEmployer && (safeFrozen || isEmployerTierStatus(incSt))) {
        safeStatus = existing.status || 'DRAFT';
        safeWorkflowStatus = existing.workflowStatus;
        safeFrozen = false;
      } else if (isContractor && isConsultantOrAboveStatus(incSt)) {
        safeStatus = existing.status || 'DRAFT';
        safeWorkflowStatus = existing.workflowStatus;
        safeFrozen = false;
      }

      const finalDoc: any = {
        ...inc,
        id: existing.id,
        projectId: existing.projectId,
        createdById: existing.createdById ?? inc.createdById,
        ownerOrgId: existing.ownerOrgId ?? inc.ownerOrgId,
        status: safeStatus,
        isFinalFrozen: safeFrozen,
        items: sanitizeMrsItemsForActor(inc.items, existing.items),
      };
      if (safeWorkflowStatus !== undefined) {
        finalDoc.workflowStatus = safeWorkflowStatus;
      }
      merged.push(finalDoc);
    }

    for (const inc of incomingList) {
      const id = String(inc?.id || '').trim();
      const pid = String(inc?.projectId || '').trim();
      if (!id || handledIds.has(id)) continue;
      if (pid && lockedProjectIds.has(pid)) continue;
      const proj = projectMap.get(pid);
      if (
        proj &&
        !isContractor &&
        !proj.allowConsultantEmployerCreation
      ) {
        // Non-contractor org cannot inject brand-new material docs unless project explicitly permits it
        continue;
      }
      handledIds.add(id);

      const incSt = getDocStatusUpper(inc);
      let safeStatus = inc.status || 'DRAFT';
      let safeWorkflowStatus = inc.workflowStatus;
      let safeFrozen = Boolean(inc.isFinalFrozen);

      if (!isEmployer && (safeFrozen || isEmployerTierStatus(incSt))) {
        safeStatus = 'DRAFT';
        safeWorkflowStatus = undefined;
        safeFrozen = false;
      } else if (isContractor && isConsultantOrAboveStatus(incSt)) {
        safeStatus = 'DRAFT';
        safeWorkflowStatus = undefined;
        safeFrozen = false;
      }

      merged.push({
        ...inc,
        ownerOrgId: inc.ownerOrgId || actorOrgId,
        status: safeStatus,
        ...(safeWorkflowStatus !== undefined ? { workflowStatus: safeWorkflowStatus } : {}),
        isFinalFrozen: safeFrozen,
        items: sanitizeMrsItemsForActor(inc.items, []),
      });
    }

    return merged;
  };

  const mergeNonAdminMaterialCatalog = (
    existingCatalog: any[],
    incomingCatalog: any[],
    existingProjects: any[],
    actorOrgType: string
  ): any[] => {
    const existingList = Array.isArray(existingCatalog) ? existingCatalog : [];
    const incomingList = Array.isArray(incomingCatalog) ? incomingCatalog : [];
    const projectsList = Array.isArray(existingProjects) ? existingProjects : [];
    const normOrgType = String(actorOrgType || '').trim().toUpperCase();
    const isContractor = normOrgType === 'CONTRACTOR';

    const projectMap = new Map<string, any>();
    for (const p of projectsList) {
      const pid = String(p?.id || '').trim();
      if (pid) projectMap.set(pid, p);
    }

    const canEditCatalogForProject = (pid: string): boolean => {
      const p = projectMap.get(pid);
      if (
        p &&
        (p.status === 'ARCHIVED' ||
          p.approvalStatus === 'PENDING_APPROVAL' ||
          p.approvalStatus === 'REJECTED')
      ) {
        return false;
      }
      return isContractor || Boolean(p?.allowConsultantEmployerCreation);
    };

    const result: any[] = [];
    const protectedProjectIds = new Set<string>();

    for (const ex of existingList) {
      const pid = String(ex?.projectId || '').trim();
      if (!canEditCatalogForProject(pid)) {
        protectedProjectIds.add(pid);
        result.push(ex);
      }
    }

    for (const inc of incomingList) {
      const pid = String(inc?.projectId || '').trim();
      if (protectedProjectIds.has(pid) || !canEditCatalogForProject(pid)) {
        continue;
      }
      result.push(inc);
    }

    return result;
  };

  // Non-SYSTEM_ADMIN Work Permits (hamyar_permits) server-side guard:
  // Enforces Employer Read-Only, project scope/lock, custody, 6/6 discipline gates,
  // checklist 100% gate before Consultant final issuance, concurrent discipline preservation,
  // and post-issuance immutability with explicit operational whitelist (Extension / Hold / Close-Out / Minute link).
  const mergeNonAdminWorkPermits = (
    existingPermits: any[],
    incomingPermits: any[],
    existingProjects: any[],
    actorOrgId: string,
    actorOrgType: string,
    options?: {
      allowedProjectIds?: Set<string>;
      actorUserRecord?: any;
      isContractManager?: boolean;
      existingHsePermits?: any[];
    }
  ): any[] => {
    const existingList = Array.isArray(existingPermits) ? existingPermits : [];
    const incomingList = Array.isArray(incomingPermits) ? incomingPermits : [];
    const projectsList = Array.isArray(existingProjects) ? existingProjects : [];
    const hsePermitsList = Array.isArray(options?.existingHsePermits) ? options!.existingHsePermits! : [];
    const orgTypeUpper = String(actorOrgType || '').trim().toUpperCase();
    const actorOrgIdStr = String(actorOrgId || '').trim();

    // Employer is strictly Read-Only on Work Permits
    if (orgTypeUpper === 'EMPLOYER') {
      return existingList;
    }

    const isContractor = orgTypeUpper === 'CONTRACTOR';
    const isConsultant = orgTypeUpper === 'CONSULTANT';
    if (!isContractor && !isConsultant) {
      return existingList;
    }

    const actorRec = options?.actorUserRecord || null;
    const actorRoleUpper = String(actorRec?.role || '').trim().toUpperCase();
    const actorRoleText = `${actorRec?.jobTitle || ''} ${actorRec?.jobLevel || ''} ${actorRec?.department || ''}`
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .toLowerCase();
    const actorIsManager =
      Boolean(options?.isContractManager) ||
      actorRoleUpper === 'ORG_ADMIN' ||
      actorRoleUpper === 'ORG_MANAGER' ||
      actorRoleText.includes('سرپرست کارگاه') ||
      actorRoleText.includes('رئیس کارگاه') ||
      actorRoleText.includes('مدیر کارگاه') ||
      actorRoleText.includes('مدیر پروژه') ||
      actorRoleText.includes('مدیر طرح') ||
      actorRoleText.includes('سرپرست نظارت') ||
      actorRoleText.includes('سرپرست عالی نظارت') ||
      actorRoleText.includes('سرپرست دستگاه نظارت') ||
      actorRoleText.includes('رئیس دستگاه نظارت') ||
      actorRoleText.includes('مدیر نظارت') ||
      actorRoleText.includes('ناظر مقیم') ||
      actorRoleText.includes('مدیرعامل');
    const actorIsHse =
      actorRoleText.includes('hse') ||
      actorRoleText.includes('ایمنی') ||
      actorRoleText.includes('بهداشت');

    const projectMap = new Map<string, any>();
    for (const p of projectsList) {
      const pid = String(p?.id || '').trim();
      if (pid) projectMap.set(pid, p);
    }

    const isProjectLocked = (pid: string): boolean => {
      if (!pid) return false;
      const p = projectMap.get(pid);
      if (!p) return false;
      return (
        p.status === 'ARCHIVED' ||
        p.approvalStatus === 'PENDING_APPROVAL' ||
        p.approvalStatus === 'REJECTED'
      );
    };

    const isProjectAllowed = (pid: string): boolean => {
      if (!options?.allowedProjectIds || !pid) return true;
      return options.allowedProjectIds.has(pid);
    };

    // Exact 6 mandatory discipline keys matching WorkPermitsTab PERMIT_DISCIPLINES
    const CONTRACTOR_DISC_KEYS = [
      'contractorDcc',
      'contractorSurveyor',
      'contractorCivil',
      'contractorMechanical',
      'contractorElectrical',
      'contractorHse',
    ];
    const CONSULTANT_DISC_KEYS = [
      'consultantDcc',
      'consultantSurveyor',
      'consultantCivil',
      'consultantMechanical',
      'consultantElectrical',
      'consultantHse',
    ];

    const normStatus = (doc: any): string =>
      String(doc?.workflowStatus || doc?.status || 'DRAFT').trim().toUpperCase();

    const isIssuedOrFrozen = (doc: any): boolean => {
      const st = normStatus(doc);
      const stage = String(doc?.disciplineRoutingStage || '').trim().toUpperCase();
      return (
        Boolean(doc?.isFinalFrozen) ||
        st === 'APPROVED_BY_CONSULTANT' ||
        st === 'APPROVED_FINAL' ||
        st === 'APPROVED_BY_EMPLOYER' ||
        st === 'APPROVED' ||
        stage === 'ISSUED'
      );
    };

    const isInConsultantCustody = (doc: any): boolean => {
      const st = normStatus(doc);
      return st === 'SENT_TO_CONSULTANT' || st === 'IN_CONSULTANT_REVIEW';
    };

    const allDisciplinesApproved = (doc: any, keys: string[]): boolean =>
      keys.every((k) => Boolean(doc?.[k]?.isApproved));

    const allChecklistApproved = (doc: any): boolean => {
      const list = Array.isArray(doc?.checklistResponses) ? doc.checklistResponses : [];
      if (list.length === 0) return false;
      return list.every((item: any) => String(item?.status || '').toUpperCase() === 'YES');
    };

    const isPrerequisiteClearedOnServer = (doc: any): boolean => {
      const preId = String(doc?.prerequisitePermitId || '').trim();
      const preNum = String(doc?.prerequisitePermitNumber || '').trim();
      if (!preId && !preNum) return true;
      const pid = String(doc?.projectId || '').trim();
      const prereq = existingList.find(
        (x: any) =>
          String(x?.projectId || '').trim() === pid &&
          ((preId && String(x?.id || '').trim() === preId) ||
            (preNum && String(x?.number || '').trim() === preNum))
      );
      if (!prereq) return false;
      return isIssuedOrFrozen(prereq) && allChecklistApproved(prereq);
    };

    const isHseGateClearedOnServer = (doc: any): boolean => {
      const hseId = String(doc?.linkedHsePermitId || '').trim();
      const hseNum = String(doc?.linkedHsePermitNumber || '').trim();
      const matched =
        hseId || hseNum
          ? hsePermitsList.find(
              (h: any) =>
                (hseId && String(h?.id || '').trim() === hseId) ||
                (hseNum && String(h?.permitNumber || '').trim() === hseNum)
            )
          : undefined;
      if (doc?.requiresHsePermit && !matched) return false;
      if (!matched) return true;
      const val = String(matched.validityStatus || 'ACTIVE').trim().toUpperCase();
      const wfSt = String(matched.workflowStatus || matched.status || '').trim().toUpperCase();
      if (val === 'SUSPENDED' || val === 'SUSPENDED_SWO' || val === 'EXPIRED' || val === 'CLOSED' || wfSt === 'REJECTED') {
        return false;
      }
      return true;
    };

    const mergeWorkflowHistory = (exHist: any, incHist: any): any[] => {
      const base = Array.isArray(exHist) ? [...exHist] : [];
      const incoming = Array.isArray(incHist) ? incHist : [];
      const seenIds = new Set(base.map((h: any) => String(h?.id || '')).filter(Boolean));
      for (const entry of incoming) {
        if (!entry || typeof entry !== 'object') continue;
        const eid = String(entry.id || '');
        if (eid && seenIds.has(eid)) continue;
        if (!eid && base.some((b: any) => b?.timestamp === entry.timestamp && b?.action === entry.action && b?.comment === entry.comment)) {
          continue;
        }
        if (eid) seenIds.add(eid);
        base.push(entry);
      }
      return base;
    };

    const mergeDisciplineField = (
      exDet: any,
      incDet: any,
      allowReopen: boolean,
      allowReset: boolean
    ): any => {
      if (allowReset) {
        return incDet !== undefined ? incDet : exDet;
      }
      const exDecided =
        Boolean(exDet?.isApproved) ||
        String(exDet?.approvalStatus || '').trim().toUpperCase() === 'REJECTED';
      if (exDecided) {
        const incReopened =
          allowReopen &&
          Boolean(incDet?.reopenedByManager) &&
          Number(incDet?.decidedAt || 0) >= Number(exDet?.decidedAt || 0);
        if (incReopened) {
          return incDet;
        }
        return exDet;
      }
      return incDet !== undefined ? incDet : exDet;
    };

    const incomingMap = new Map<string, any>();
    const incomingOrder: string[] = [];
    for (const item of incomingList) {
      const id = String(item?.id || '').trim();
      if (!id) continue;
      if (!incomingMap.has(id)) incomingOrder.push(id);
      incomingMap.set(id, item);
    }

    const existingMap = new Map<string, any>();
    for (const item of existingList) {
      const id = String(item?.id || '').trim();
      if (id) existingMap.set(id, item);
    }

    const result: any[] = [];
    const processedIds = new Set<string>();

    for (const ex of existingList) {
      const id = String(ex?.id || '').trim();
      if (!id) {
        result.push(ex);
        continue;
      }
      processedIds.add(id);

      const exPid = String(ex?.projectId || '').trim();
      const exProject = exPid ? projectMap.get(exPid) : null;
      const exStatus = normStatus(ex);
      const exOwnerOrg = String(ex?.ownerOrgId || '').trim();
      const inc = incomingMap.get(id);

      // Deleted in incoming payload
      if (!inc) {
        const canDelete =
          isContractor &&
          isProjectAllowed(exPid) &&
          !isProjectLocked(exPid) &&
          !isIssuedOrFrozen(ex) &&
          !isInConsultantCustody(ex) &&
          (exStatus === 'DRAFT' || exStatus === 'REJECTED') &&
          (!exOwnerOrg || !actorOrgIdStr || exOwnerOrg === actorOrgIdStr);
        if (!canDelete) {
          result.push(ex);
        }
        continue;
      }

      // Locked or out-of-scope project: strictly preserve existing
      if (!isProjectAllowed(exPid) || isProjectLocked(exPid)) {
        result.push(ex);
        continue;
      }

      // CASE A: Already Issued / Frozen Permit — core fields strictly immutable, only operational lifecycle whitelisted
      if (isIssuedOrFrozen(ex)) {
        const merged: any = {
          ...ex,
          isFinalFrozen: true,
          workflowHistory: mergeWorkflowHistory(ex.workflowHistory, inc.workflowHistory),
        };
        if (typeof inc.updatedAt === 'number' && inc.updatedAt > Number(ex.updatedAt || 0)) {
          merged.updatedAt = inc.updatedAt;
        }

        // Allow one-time linking to an execution minute (both Contractor & Consultant)
        if (!ex.linkedMinuteId && inc.linkedMinuteId) {
          merged.linkedMinuteId = String(inc.linkedMinuteId);
          if (inc.linkedMinuteNumber) merged.linkedMinuteNumber = String(inc.linkedMinuteNumber);
        }

        const exIsClosed = Boolean(ex.closeOut?.isClosed || String(ex.validityStatus || '').toUpperCase() === 'CLOSED');
        if (!exIsClosed) {
          const incValidity = String(inc.validityStatus || '').trim().toUpperCase();
          if (isContractor) {
            // Contractor may request extension (PENDING_CONSULTANT)
            if (
              inc.extensionRequest &&
              String(inc.extensionRequest.status || '').toUpperCase() === 'PENDING_CONSULTANT' &&
              String(ex.extensionRequest?.status || '').toUpperCase() !== 'PENDING_CONSULTANT'
            ) {
              merged.extensionRequest = inc.extensionRequest;
            } else if (
              ex.extensionRequest &&
              inc.extensionRequest?.contractorNotifiedOfModification === true
            ) {
              merged.extensionRequest = {
                ...ex.extensionRequest,
                contractorNotifiedOfModification: true,
              };
            }
            // Contractor HSE officer may issue or lift Hold
            if (
              actorIsHse &&
              (incValidity === 'SUSPENDED' || incValidity === 'VALID' || incValidity === 'EXTENDED') &&
              incValidity !== String(ex.validityStatus || '').trim().toUpperCase()
            ) {
              merged.validityStatus = incValidity;
              if (incValidity === 'SUSPENDED') {
                merged.suspensionReason = inc.suspensionReason ?? ex.suspensionReason;
                merged.suspendedBy = inc.suspendedBy ?? ex.suspendedBy;
                merged.suspendedAt = inc.suspendedAt ?? ex.suspendedAt;
              } else {
                // Lifting Hold: explicitly clear suspensionReason so Execution/Minutes never stay stuck in SWO
                merged.lastSuspensionReason = inc.lastSuspensionReason || ex.suspensionReason || ex.lastSuspensionReason || '';
                merged.suspensionReason = '';
                merged.resumeReason = inc.resumeReason ?? ex.resumeReason;
                merged.resumedBy = inc.resumedBy ?? ex.resumedBy;
                merged.resumedAt = inc.resumedAt ?? ex.resumedAt;
              }
            }
          } else if (isConsultant) {
            // Consultant may review/approve/modify/reject extension requests
            if (inc.extensionRequest !== undefined) {
              merged.extensionRequest = inc.extensionRequest;
            }
            if (Array.isArray(inc.extensionHistory)) {
              merged.extensionHistory = inc.extensionHistory;
            }
            if (
              inc.extensionRequest &&
              ['APPROVED', 'MODIFIED_AND_APPROVED'].includes(String(inc.extensionRequest.status || '').toUpperCase())
            ) {
              if (inc.endDate) merged.endDate = inc.endDate;
              if (inc.endTime) merged.endTime = inc.endTime;
              if (inc.originalEndDate || ex.originalEndDate || ex.endDate) {
                merged.originalEndDate = ex.originalEndDate || inc.originalEndDate || ex.endDate || ex.date;
              }
              if (typeof inc.extensionCount === 'number' && Number.isFinite(inc.extensionCount)) {
                merged.extensionCount = Math.max(Number(ex.extensionCount || 0), inc.extensionCount);
              }
              if (incValidity === 'EXTENDED' || incValidity === 'VALID') {
                merged.validityStatus = incValidity;
              }
            }
            // Consultant may issue or lift Hold
            if (incValidity === 'SUSPENDED' || incValidity === 'VALID' || incValidity === 'EXTENDED') {
              merged.validityStatus = incValidity;
              if (incValidity === 'SUSPENDED') {
                merged.suspensionReason = inc.suspensionReason ?? ex.suspensionReason;
                merged.suspendedBy = inc.suspendedBy ?? ex.suspendedBy;
                merged.suspendedAt = inc.suspendedAt ?? ex.suspendedAt;
              } else {
                // Lifting Hold: explicitly clear suspensionReason
                if (String(ex.validityStatus || '').trim().toUpperCase() === 'SUSPENDED' || ex.suspensionReason) {
                  merged.lastSuspensionReason = inc.lastSuspensionReason || ex.suspensionReason || ex.lastSuspensionReason || '';
                  merged.suspensionReason = '';
                }
                merged.resumeReason = inc.resumeReason ?? ex.resumeReason;
                merged.resumedBy = inc.resumedBy ?? ex.resumedBy;
                merged.resumedAt = inc.resumedAt ?? ex.resumedAt;
              }
            }
            // Consultant may Close Out permit (blocked while actively SUSPENDED; must lift Hold first)
            const exIsSuspended = String(ex.validityStatus || '').trim().toUpperCase() === 'SUSPENDED';
            if ((incValidity === 'CLOSED' || inc.closeOut?.isClosed) && !exIsSuspended) {
              merged.validityStatus = 'CLOSED';
              merged.suspensionReason = '';
              merged.closeOut = inc.closeOut;
              merged.originalEndDate = ex.originalEndDate || ex.endDate || ex.date;
              if (inc.endDate) merged.endDate = inc.endDate;
              if (inc.endTime) merged.endTime = inc.endTime;
            }
          }
        }
        result.push(merged);
        continue;
      }

      // CASE B: In Consultant Custody (SENT_TO_CONSULTANT / IN_CONSULTANT_REVIEW)
      if (isInConsultantCustody(ex)) {
        if (!isConsultant) {
          // Contractor cannot edit or recall a permit once sent to Consultant
          result.push(ex);
          continue;
        }

        const incStatus = normStatus(inc);
        const incWantsIssue = isIssuedOrFrozen(inc);
        const incWantsReturn = incStatus === 'REJECTED';

        const merged: any = {
          ...ex,
          checklistResponses: Array.isArray(inc.checklistResponses) ? inc.checklistResponses : ex.checklistResponses,
          supervisorConditions: inc.supervisorConditions !== undefined ? inc.supervisorConditions : ex.supervisorConditions,
          consultantSiteManagerApproval:
            inc.consultantSiteManagerApproval !== undefined
              ? inc.consultantSiteManagerApproval
              : ex.consultantSiteManagerApproval,
          assigneeId: inc.assigneeId !== undefined ? inc.assigneeId : ex.assigneeId,
          assigneeName: inc.assigneeName !== undefined ? inc.assigneeName : ex.assigneeName,
          rejectionReason: inc.rejectionReason !== undefined ? inc.rejectionReason : ex.rejectionReason,
          workflowHistory: mergeWorkflowHistory(ex.workflowHistory, inc.workflowHistory),
          updatedAt: Math.max(Number(ex.updatedAt || 0), Number(inc.updatedAt || 0)) || Date.now(),
        };

        for (const k of CONSULTANT_DISC_KEYS) {
          merged[k] = mergeDisciplineField(ex[k], inc[k], actorIsManager, false);
        }

        if (incWantsReturn) {
          merged.status = 'REJECTED';
          merged.workflowStatus = 'REJECTED';
          merged.isFinalFrozen = false;
          merged.disciplineRoutingStage = inc.disciplineRoutingStage || 'RETURNED_TO_CONTRACTOR';
          merged.currentOrgId = inc.currentOrgId || ex.ownerOrgId || ex.currentOrgId;
          merged.custodyOrgId = inc.custodyOrgId || ex.ownerOrgId || ex.custodyOrgId;
          // Allow Consultant return to reset contractor disciplines if included
          for (const k of CONTRACTOR_DISC_KEYS) {
            if (inc[k] !== undefined) merged[k] = inc[k];
          }
        } else if (incWantsIssue) {
          const contractor6Ok = allDisciplinesApproved(ex, CONTRACTOR_DISC_KEYS);
          const consultant6Ok = allDisciplinesApproved(merged, CONSULTANT_DISC_KEYS);
          const checklistOk = allChecklistApproved(merged);
          const prereqOk = isPrerequisiteClearedOnServer(ex);
          const hseOk = isHseGateClearedOnServer(ex);
          if (actorIsManager && contractor6Ok && consultant6Ok && checklistOk && prereqOk && hseOk) {
            merged.status = 'APPROVED_BY_CONSULTANT';
            merged.workflowStatus = 'APPROVED_BY_CONSULTANT';
            merged.disciplineRoutingStage = 'ISSUED';
            merged.isFinalFrozen = true;
            merged.supervisorManagerApproved = true;
            merged.validityStatus = inc.validityStatus || 'VALID';
            merged.assigneeId = '';
            merged.assigneeName = '';
            merged.currentOrgId = inc.currentOrgId || ex.currentOrgId;
            merged.custodyOrgId = inc.custodyOrgId || ex.custodyOrgId;
            if (inc.approvedAt !== undefined) merged.approvedAt = inc.approvedAt;
            if (inc.approvedBy !== undefined) merged.approvedBy = inc.approvedBy;
          } else {
            // Gate failed (non-manager, missing 6/6 disciplines, incomplete checklist, uncleared prerequisite, or HSE block): keep in Consultant review
            merged.status = ex.status;
            merged.workflowStatus = ex.workflowStatus;
            merged.disciplineRoutingStage = ex.disciplineRoutingStage;
            merged.isFinalFrozen = false;
            merged.supervisorManagerApproved = false;
            merged.consultantSiteManagerApproval = ex.consultantSiteManagerApproval;
          }
        } else {
          // Normal Consultant review progression
          const allowedReviewStatus =
            incStatus === 'SENT_TO_CONSULTANT' || incStatus === 'IN_CONSULTANT_REVIEW'
              ? incStatus
              : exStatus;
          merged.status = allowedReviewStatus;
          merged.workflowStatus = allowedReviewStatus;
          merged.isFinalFrozen = false;
          merged.supervisorManagerApproved = false;
          if (
            inc.disciplineRoutingStage &&
            String(inc.disciplineRoutingStage).toUpperCase() !== 'ISSUED'
          ) {
            merged.disciplineRoutingStage = inc.disciplineRoutingStage;
          }
        }

        result.push(merged);
        continue;
      }

      // CASE C: Contractor-Side Permit (DRAFT / IN_REVIEW / APPROVED_INTERNAL / REJECTED)
      const allowNonContractorEdit = Boolean(exProject?.allowConsultantEmployerCreation);
      if (!isContractor && !allowNonContractorEdit) {
        result.push(ex);
        continue;
      }
      if (isContractor && exOwnerOrg && actorOrgIdStr && exOwnerOrg !== actorOrgIdStr) {
        result.push(ex);
        continue;
      }

      const incStatus = normStatus(inc);
      const merged: any = {
        ...inc,
        id,
        projectId: exPid || inc.projectId,
        ownerOrgId: ex.ownerOrgId || inc.ownerOrgId || actorOrgIdStr,
        isFinalFrozen: false,
        supervisorConditions: ex.supervisorConditions,
        supervisorManagerApproved: false,
        consultantSiteManagerApproval: ex.consultantSiteManagerApproval,
        workflowHistory: mergeWorkflowHistory(ex.workflowHistory, inc.workflowHistory),
      };

      // Strictly preserve Consultant discipline approvals (Contractor can never tamper with them)
      for (const k of CONSULTANT_DISC_KEYS) {
        merged[k] = ex[k];
      }

      // Merge Contractor 6 disciplines (allow full reset only when reworking a REJECTED permit)
      const allowContReset = exStatus === 'REJECTED';
      for (const k of CONTRACTOR_DISC_KEYS) {
        merged[k] = mergeDisciplineField(ex[k], inc[k], actorIsManager, allowContReset);
      }

      // Block Contractor from jumping directly to Issued / Approved by Consultant
      if (isIssuedOrFrozen(inc)) {
        merged.status = ex.status;
        merged.workflowStatus = ex.workflowStatus;
        merged.disciplineRoutingStage = ex.disciplineRoutingStage;
        merged.isFinalFrozen = false;
        merged.currentOrgId = ex.currentOrgId;
        merged.custodyOrgId = ex.custodyOrgId;
      } else if (
        incStatus === 'SENT_TO_CONSULTANT' ||
        incStatus === 'IN_CONSULTANT_REVIEW' ||
        String(inc.disciplineRoutingStage || '').toUpperCase() === 'CONSULTANT_DISCIPLINES'
      ) {
        // Gate: Only Contractor Manager/Site Manager with 6/6 Contractor disciplines AND cleared prerequisite may send to Consultant
        if (actorIsManager && allDisciplinesApproved(merged, CONTRACTOR_DISC_KEYS) && isPrerequisiteClearedOnServer(merged)) {
          merged.status = 'SENT_TO_CONSULTANT';
          merged.workflowStatus = 'SENT_TO_CONSULTANT';
          merged.isFinalFrozen = false;
        } else {
          merged.status = ex.status;
          merged.workflowStatus = ex.workflowStatus;
          merged.disciplineRoutingStage = ex.disciplineRoutingStage;
          merged.currentOrgId = ex.currentOrgId;
          merged.custodyOrgId = ex.custodyOrgId;
        }
      } else if (!['DRAFT', 'IN_REVIEW', 'APPROVED_INTERNAL', 'REJECTED'].includes(incStatus)) {
        // Reject unknown / non-allowlisted workflow statuses
        merged.status = ex.status;
        merged.workflowStatus = ex.workflowStatus;
        merged.disciplineRoutingStage = ex.disciplineRoutingStage;
      }

      result.push(merged);
    }

    // Newly created permits in incoming payload
    for (const id of incomingOrder) {
      if (processedIds.has(id)) continue;
      const inc = incomingMap.get(id);
      if (!inc || typeof inc !== 'object') continue;
      const incPid = String(inc.projectId || '').trim();
      const incProject = incPid ? projectMap.get(incPid) : null;
      if (!isProjectAllowed(incPid) || isProjectLocked(incPid)) continue;
      if (!isContractor && !incProject?.allowConsultantEmployerCreation) continue;

      const incStatus = normStatus(inc);
      const safeCreateStatus =
        incStatus === 'DRAFT' || incStatus === 'IN_REVIEW' ? incStatus : 'DRAFT';

      const sanitizedNew: any = {
        ...inc,
        id,
        status: safeCreateStatus,
        workflowStatus: safeCreateStatus,
        isFinalFrozen: false,
        ownerOrgId: inc.ownerOrgId || actorOrgIdStr,
        currentOrgId: actorOrgIdStr || inc.currentOrgId,
        custodyOrgId: actorOrgIdStr || inc.custodyOrgId,
      };
      if (
        String(sanitizedNew.disciplineRoutingStage || '').toUpperCase() === 'ISSUED' ||
        String(sanitizedNew.disciplineRoutingStage || '').toUpperCase() === 'CONSULTANT_DISCIPLINES'
      ) {
        sanitizedNew.disciplineRoutingStage = 'CONTRACTOR_DISCIPLINES';
      }
      if (isContractor) {
        sanitizedNew.supervisorConditions = '';
        sanitizedNew.supervisorManagerApproved = false;
        sanitizedNew.consultantSiteManagerApproval = { isApproved: false, comment: '', approvalStatus: 'PENDING' };
        for (const k of CONSULTANT_DISC_KEYS) {
          if (sanitizedNew[k] && typeof sanitizedNew[k] === 'object') {
            sanitizedNew[k] = {
              ...sanitizedNew[k],
              isApproved: false,
              approvalStatus: 'PENDING',
            };
          }
        }
      }
      result.push(sanitizedNew);
    }

    return result;
  };

  // Non-SYSTEM_ADMIN Permit Consultant Checklists guard:
  // Only CONSULTANT (and SYSTEM_ADMIN) may modify hamyar_permit_consultant_checklists.
  const mergeNonAdminPermitChecklists = (
    existingChecklists: any[],
    incomingChecklists: any[],
    actorOrgType: string
  ): any[] => {
    const existingList = Array.isArray(existingChecklists) ? existingChecklists : [];
    const incomingList = Array.isArray(incomingChecklists) ? incomingChecklists : [];
    const orgTypeUpper = String(actorOrgType || '').trim().toUpperCase();
    if (orgTypeUpper !== 'CONSULTANT') {
      return existingList;
    }
    return incomingList;
  };

  // Server-side authoritative tri-party column isolation, leaf validation & approved-minutes ceiling cap for CBS Statement values[]
  const sanitizeCbsStatementValuesOnServer = (
    incomingValues: any,
    existingValues: any[] | null,
    actorOrgType: string,
    prevCumulativePctByNodeId: Map<string, number>,
    isEmployerFinalizing: boolean,
    validLeafIds?: Set<string> | null,
    minuteCumCeilingByNodeId?: Map<string, number> | null
  ): any[] => {
    const normActor = String(actorOrgType || '').trim().toUpperCase();
    const isEmployer = normActor === 'EMPLOYER';
    const isConsultant = normActor === 'CONSULTANT';
    const isContractor = normActor === 'CONTRACTOR' || (!isEmployer && !isConsultant);

    const enforceLeaves = Boolean(validLeafIds && validLeafIds.size > 0);
    const existingArr = Array.isArray(existingValues) ? existingValues : [];
    const incomingArr = Array.isArray(incomingValues) ? incomingValues.slice(0, 5000) : [];
    const existingByCbsId = new Map<string, any>();
    for (const ex of existingArr) {
      const cid = String(ex?.cbsId || ex?.cbsNodeId || '').trim();
      if (cid) existingByCbsId.set(cid, ex);
    }

    const cleanPct = (val: any, maxAllowed: number): number | undefined => {
      if (val === undefined || val === null || val === '') return undefined;
      const n = Number(val);
      if (!Number.isFinite(n)) return undefined;
      return Math.min(maxAllowed, Math.max(0, Number(n.toFixed(6))));
    };

    const cleanQty = (val: any): number | undefined => {
      if (val === undefined || val === null || val === '') return undefined;
      const n = Number(val);
      if (!Number.isFinite(n)) return undefined;
      return Math.max(0, Number(n.toFixed(4)));
    };

    const handled = new Set<string>();
    const result: any[] = [];

    for (const raw of incomingArr) {
      if (!raw || typeof raw !== 'object') continue;
      const cbsId = String(raw.cbsId || raw.cbsNodeId || '').trim().slice(0, 120);
      if (!cbsId || handled.has(cbsId)) continue;
      if (enforceLeaves && !validLeafIds!.has(cbsId)) continue;
      handled.add(cbsId);

      const ex = existingByCbsId.get(cbsId) || null;
      const prevPct = Math.min(100, Math.max(0, Number(prevCumulativePctByNodeId.get(cbsId) || 0)));
      const minuteCeiling =
        minuteCumCeilingByNodeId && minuteCumCeilingByNodeId.has(cbsId)
          ? Math.min(100, Math.max(0, Number(minuteCumCeilingByNodeId.get(cbsId) || 0)))
          : 100;
      const maxAllowed = Math.max(0, Number((minuteCeiling - prevPct).toFixed(4)));

      const exContPct = cleanPct(ex?.contractorProgressPercent ?? ex?.currentProgressPercent, maxAllowed) ?? 0;
      const exContQty = cleanQty(ex?.contractorQuantity ?? ex?.currentQuantity) ?? 0;
      const exConsPct = cleanPct(ex?.consultantProgressPercent, maxAllowed);
      const exConsQty = cleanQty(ex?.consultantQuantity);
      const exEmpPct = cleanPct(ex?.employerProgressPercent, maxAllowed);
      const exEmpQty = cleanQty(ex?.employerQuantity);

      let contractorProgressPercent = exContPct;
      let contractorQuantity = exContQty;
      let consultantProgressPercent = exConsPct;
      let consultantQuantity = exConsQty;
      let employerProgressPercent = exEmpPct;
      let employerQuantity = exEmpQty;

      if (isContractor) {
        const incContPct = cleanPct(raw.contractorProgressPercent ?? raw.currentProgressPercent, maxAllowed);
        const incContQty = cleanQty(raw.contractorQuantity ?? raw.currentQuantity);
        contractorProgressPercent = incContPct !== undefined ? incContPct : exContPct;
        contractorQuantity = incContQty !== undefined ? incContQty : exContQty;
        // Contractor can never alter or forge Consultant/Employer tiers
        if (!ex) {
          consultantProgressPercent = undefined;
          consultantQuantity = undefined;
          employerProgressPercent = undefined;
          employerQuantity = undefined;
        }
      } else if (isConsultant) {
        const incConsPct = cleanPct(raw.consultantProgressPercent, maxAllowed);
        const incConsQty = cleanQty(raw.consultantQuantity);
        if (incConsPct !== undefined) {
          consultantProgressPercent = incConsPct;
          consultantQuantity = incConsQty !== undefined ? incConsQty : (exConsQty ?? exContQty);
        }
      } else if (isEmployer) {
        const incEmpPct = cleanPct(raw.employerProgressPercent, maxAllowed);
        const incEmpQty = cleanQty(raw.employerQuantity);
        if (incEmpPct !== undefined) {
          employerProgressPercent = incEmpPct;
          employerQuantity = incEmpQty !== undefined ? incEmpQty : (exEmpQty ?? exConsQty ?? exContQty);
        }
        if (isEmployerFinalizing && employerProgressPercent === undefined) {
          employerProgressPercent = consultantProgressPercent ?? contractorProgressPercent;
          employerQuantity = consultantQuantity ?? contractorQuantity;
        }
      }

      const currentProgressPercent =
        employerProgressPercent !== undefined
          ? employerProgressPercent
          : consultantProgressPercent !== undefined
            ? consultantProgressPercent
            : contractorProgressPercent;
      const currentQuantity =
        employerQuantity !== undefined
          ? employerQuantity
          : consultantQuantity !== undefined
            ? consultantQuantity
            : contractorQuantity;

      const invoiceRef =
        typeof raw.invoiceReference === 'string'
          ? raw.invoiceReference.slice(0, 240)
          : typeof ex?.invoiceReference === 'string'
            ? ex.invoiceReference
            : undefined;
      const milestoneNote =
        typeof raw.milestoneNote === 'string'
          ? raw.milestoneNote.slice(0, 500)
          : typeof ex?.milestoneNote === 'string'
            ? ex.milestoneNote
            : undefined;

      result.push({
        cbsId,
        previousProgressPercent: prevPct,
        currentProgressPercent,
        currentQuantity,
        contractorProgressPercent,
        contractorQuantity,
        ...(consultantProgressPercent !== undefined ? { consultantProgressPercent } : {}),
        ...(consultantQuantity !== undefined ? { consultantQuantity } : {}),
        ...(employerProgressPercent !== undefined ? { employerProgressPercent } : {}),
        ...(employerQuantity !== undefined ? { employerQuantity } : {}),
        ...(invoiceRef !== undefined ? { invoiceReference: invoiceRef } : {}),
        ...(milestoneNote !== undefined ? { milestoneNote } : {}),
      });
    }

    // Preserve any existing valid-leaf CBS rows omitted by non-Contractor actors
    if (!isContractor) {
      for (const ex of existingArr) {
        const cbsId = String(ex?.cbsId || ex?.cbsNodeId || '').trim();
        if (!cbsId || handled.has(cbsId)) continue;
        if (enforceLeaves && !validLeafIds!.has(cbsId)) continue;
        handled.add(cbsId);
        result.push(ex);
      }
    }

    return result;
  };

  // Server-side authoritative financial recomputation for CBS Statements (Lump-Sum, EPC/CBS, Cost-Plus)
  const recomputeCbsStatementOnServer = (params: {
    project: any;
    statement: any;
    allStatements: any[];
    cbsNodes: any[];
    frozenBy?: string;
    frozenAt?: string;
  }) => {
    const { project, statement, allStatements, cbsNodes, frozenBy, frozenAt } = params;
    const pid = String(project?.id || statement?.projectId || '').trim();
    const projNodes = (Array.isArray(cbsNodes) ? cbsNodes : []).filter(
      (n) => n && !n.isArchived && (!n.projectId || String(n.projectId).trim() === pid)
    );
    const parentIdSet = new Set(projNodes.map((n) => String(n.parentId || '')).filter(Boolean));
    const leafNodes = projNodes.filter((n) => !parentIdSet.has(String(n.id || '')));

    const leafBudgetById = new Map<string, number>();
    const leafFeePctById = new Map<string, number>();
    const leafQtyById = new Map<string, number>();
    const leafUpById = new Map<string, number>();
    const leafMetaById = new Map<string, any>();
    const isCostPlus = String(project?.contractType || '').trim().toUpperCase() === 'COST_PLUS';
    const isCbsContract = String(project?.contractType || '').trim().toUpperCase() === 'CBS';
    const defaultFeePct = Number(
      project?.costPlusTerms?.baseManagementFeePercent ??
        project?.costPlusTerms?.managementFeePercent ??
        12
    );

    let totalLeafBudget = 0;
    for (const leaf of leafNodes) {
      const lid = String(leaf.id || '').trim();
      const qty = Number(leaf.quantity || 0);
      const up = Number(leaf.unitPrice || 0);
      const bgt = Number(leaf.budget ?? leaf.totalPrice ?? 0) || (qty * up);
      leafBudgetById.set(lid, bgt);
      leafQtyById.set(lid, qty);
      leafUpById.set(lid, up);
      leafMetaById.set(lid, leaf);
      leafFeePctById.set(
        lid,
        leaf.costPlusFeePercent !== undefined ? Number(leaf.costPlusFeePercent) : defaultFeePct
      );
      totalLeafBudget += bgt;
    }

    const computeAuthoritativeLeafValue = (v: any, cid: string, bgt: number): number => {
      const pct = Math.max(0, Math.min(100, Number(v?.currentProgressPercent || 0)));
      const q = Number(v?.currentQuantity);
      const leafQty = leafQtyById.get(cid) || 0;
      const leafUp = leafUpById.get(cid) || 0;
      if (
        Number.isFinite(q) &&
        q > 0 &&
        leafQty > 0 &&
        leafUp > 0 &&
        Math.abs((q / leafQty) * 100 - pct) < 0.005
      ) {
        return Math.min(bgt, Math.max(0, q * leafUp));
      }
      return (pct / 100) * bgt;
    };

    const cbsTerms = project?.cbsTerms;
    const hasDisciplineInsuranceRates =
      isCbsContract &&
      cbsTerms &&
      (Number.isFinite(Number(cbsTerms.engineeringInsurancePercent)) ||
        Number.isFinite(Number(cbsTerms.procurementInsurancePercent)) ||
        Number.isFinite(Number(cbsTerms.constructionInsurancePercent)));

    const flatInsurancePct = project?.insurancePercent !== undefined ? Number(project.insurancePercent) : 5;
    const resolveLeafInsurancePct = (cid: string): number => {
      const leaf = leafMetaById.get(cid);
      if (leaf && leaf.insurancePercent !== undefined && Number.isFinite(Number(leaf.insurancePercent))) {
        return Math.max(0, Number(leaf.insurancePercent));
      }
      if (!hasDisciplineInsuranceRates) return flatInsurancePct;
      const discText = `${String(leaf?.discipline || '')} ${String(leaf?.costCategory || '')} ${String(leaf?.title || '')}`.toUpperCase();
      const rootCode = normalizeCbsCodeOnServer(leaf?.code).split('.')[0] || '';
      if (
        discText.includes('ENG') ||
        discText.includes('مهندسی') ||
        discText.includes('طراحی') ||
        rootCode === '01'
      ) {
        return cbsTerms.engineeringInsurancePercent !== undefined
          ? Math.max(0, Number(cbsTerms.engineeringInsurancePercent))
          : flatInsurancePct;
      }
      if (
        discText.includes('PROC') ||
        discText.includes('تدارکات') ||
        discText.includes('خرید') ||
        discText.includes('تجهیزات') ||
        rootCode === '02'
      ) {
        return cbsTerms.procurementInsurancePercent !== undefined
          ? Math.max(0, Number(cbsTerms.procurementInsurancePercent))
          : flatInsurancePct;
      }
      if (
        discText.includes('CONST') ||
        discText.includes('اجرا') ||
        discText.includes('سیویل') ||
        discText.includes('نصب') ||
        discText.includes('راه‌اندازی') ||
        rootCode === '03' ||
        rootCode === '04'
      ) {
        return cbsTerms.constructionInsurancePercent !== undefined
          ? Math.max(0, Number(cbsTerms.constructionInsurancePercent))
          : flatInsurancePct;
      }
      return flatInsurancePct;
    };

    const contractBaseBudget = totalLeafBudget > 0 ? totalLeafBudget : Number(project?.initialBudget || 0);
    const selfId = String(statement?.id || '').trim();
    const priorActive = (Array.isArray(allStatements) ? allStatements : [])
      .filter((other) => {
        if (!other || String(other.id || '').trim() === selfId) return false;
        if (String(other.projectId || '').trim() !== pid) return false;
        if (!isActiveStatementOnServer(other)) return false;
        const st = String(other.status || '').trim().toUpperCase();
        if (st === 'DRAFT' || st === 'REJECTED') return false;
        return compareStatementsSequence(other, statement) < 0;
      })
      .sort(compareStatementsSequence);

    let previousAmount = 0;
    let prevFeeSum = 0;
    for (const ps of priorActive) {
      for (const v of Array.isArray(ps.values) ? ps.values : []) {
        const cid = String(v?.cbsId || v?.cbsNodeId || '').trim();
        const bgt = leafBudgetById.get(cid) || 0;
        if (bgt <= 0) continue;
        const val = computeAuthoritativeLeafValue(v, cid, bgt);
        previousAmount += val;
        if (isCostPlus) prevFeeSum += (val * (leafFeePctById.get(cid) ?? defaultFeePct)) / 100;
      }
    }

    let grossAmount = 0;
    let periodFeeSum = 0;
    let periodDisciplineInsuranceSum = 0;
    for (const v of Array.isArray(statement?.values) ? statement.values : []) {
      const cid = String(v?.cbsId || v?.cbsNodeId || '').trim();
      const bgt = leafBudgetById.get(cid) || 0;
      if (bgt <= 0) continue;
      const val = computeAuthoritativeLeafValue(v, cid, bgt);
      grossAmount += val;
      const feeVal = isCostPlus ? (val * (leafFeePctById.get(cid) ?? defaultFeePct)) / 100 : 0;
      periodFeeSum += feeVal;
      periodDisciplineInsuranceSum += ((val + feeVal) * resolveLeafInsurancePct(cid)) / 100;
    }

    previousAmount = Math.round(previousAmount);
    grossAmount = Math.round(grossAmount);
    const managementFeeAmount = isCostPlus ? Math.round(periodFeeSum) : 0;
    const prevManagementFeeAmount = isCostPlus ? Math.round(prevFeeSum) : 0;
    const effectivePrevGross = previousAmount + prevManagementFeeAmount;
    const effectivePeriodGross = grossAmount + managementFeeAmount;
    const cumulativeGross = effectivePrevGross + effectivePeriodGross;

    const applyDed = statement?.applyStatutoryDeductions !== false;
    const contractAllowsVat = !(project && project.includeVat === false);
    const applyVat = contractAllowsVat && statement?.applyVat !== false;

    const retentionPct =
      project?.goodPerformanceRetentionPercent !== undefined
        ? Number(project.goodPerformanceRetentionPercent)
        : project?.performanceBondPercent !== undefined
          ? Number(project.performanceBondPercent)
          : 10;
    const taxPct = project?.isTaxExempt ? 0 : project?.taxPercent !== undefined ? Number(project.taxPercent) : 3;
    const advanceDedPct =
      project?.advancePaymentDeductionPercent !== undefined
        ? Number(project.advancePaymentDeductionPercent)
        : project?.advancePaymentPercent !== undefined
          ? Number(project.advancePaymentPercent)
          : 0;
    const vatPct = !contractAllowsVat
      ? 0
      : project?.vatPercent !== undefined
        ? Number(project.vatPercent)
        : 10;

    const totalAdvanceGranted = Number(
      project?.advancePaymentAmount ??
        Math.round(((Number(project?.initialBudget || 0)) * Number(project?.advancePaymentPercent || 0)) / 100)
    );
    const rawPrevAdv = applyDed ? Math.round((effectivePrevGross * advanceDedPct) / 100) : 0;
    const rawCumAdv = applyDed ? Math.round((cumulativeGross * advanceDedPct) / 100) : 0;
    const cappedPrevAdv = totalAdvanceGranted > 0 ? Math.min(totalAdvanceGranted, rawPrevAdv) : rawPrevAdv;
    const cappedCumAdv = totalAdvanceGranted > 0 ? Math.min(totalAdvanceGranted, rawCumAdv) : rawCumAdv;
    const advanceDedAmount = applyDed ? Math.max(0, cappedCumAdv - cappedPrevAdv) : 0;

    const retentionAmount = applyDed ? Math.round((effectivePeriodGross * retentionPct) / 100) : 0;
    const insuranceAmount = applyDed
      ? hasDisciplineInsuranceRates
        ? Math.round(periodDisciplineInsuranceSum)
        : Math.round((effectivePeriodGross * flatInsurancePct) / 100)
      : 0;
    const insurancePct =
      hasDisciplineInsuranceRates && effectivePeriodGross > 0
        ? Number(((periodDisciplineInsuranceSum / effectivePeriodGross) * 100).toFixed(2))
        : flatInsurancePct;
    const taxAmount = applyDed ? Math.round((effectivePeriodGross * taxPct) / 100) : 0;
    const totalDeductions = retentionAmount + insuranceAmount + taxAmount + advanceDedAmount;
    const vatAmount = applyVat ? Math.round((effectivePeriodGross * vatPct) / 100) : 0;
    const netAmount = Math.round(effectivePeriodGross - totalDeductions + vatAmount);

    const cumulativeAmount = previousAmount + grossAmount;
    const periodProgressPercent =
      contractBaseBudget > 0 ? Number(((grossAmount / contractBaseBudget) * 100).toFixed(2)) : 0;
    const cumulativeProgressPercent =
      contractBaseBudget > 0
        ? Number(Math.min(100, (cumulativeAmount / contractBaseBudget) * 100).toFixed(2))
        : 0;

    const snapshot = {
      previousGrossAmount: previousAmount,
      periodGrossAmount: grossAmount,
      cumulativeGrossAmount: cumulativeAmount,
      managementFeeAmount,
      periodRetention: retentionAmount,
      periodInsurance: insuranceAmount,
      periodTax: taxAmount,
      periodAdvanceRecovery: advanceDedAmount,
      periodTotalDeductions: totalDeductions,
      periodVat: vatAmount,
      periodNetPayable: netAmount,
      periodProgressPercent,
      cumulativeProgressPercent,
      applyStatutoryDeductions: applyDed,
      applyVat,
      rates: {
        performanceBondPercent: retentionPct,
        insurancePercent: insurancePct,
        ...(hasDisciplineInsuranceRates ? { disciplineInsuranceApplied: true } : {}),
        withholdingTaxPercent: taxPct,
        advancePercent: advanceDedPct,
        vatPercent: vatPct,
        managementFeePercent: isCostPlus ? defaultFeePct : 0,
      },
      ...(frozenAt ? { frozenAt } : {}),
      ...(frozenBy ? { frozenBy } : {}),
    };

    return {
      previousAmount,
      grossAmount,
      cumulativeAmount,
      totalDeductions,
      vatAmount,
      netAmount,
      periodProgressPercent,
      cumulativeProgressPercent,
      snapshot,
    };
  };

  const mergeNonAdminFinancialDocs = (
    existingDocs: any[],
    incomingDocs: any[],
    existingProjects: any[],
    actorOrgId: string,
    actorOrgType: string,
    options?: {
      isUnitPriceStatements?: boolean;
      isCbsStatements?: boolean;
      isVariationOrders?: boolean;
      isUnitPriceAdjustments?: boolean;
      allowEmployerPaymentTracking?: boolean;
      existingAdjustments?: any[];
      existingCbsStatements?: any[];
      existingMinutes?: any[];
      existingMetres?: any[];
      existingEstimates?: any[];
      existingVariations?: any[];
      existingCbsNodes?: any[];
      existingJournals?: any[];
      allowedProjectIds?: Set<string>;
      actorUserId?: string;
      actorDisplayName?: string;
    }
  ): any[] => {
    const existingList = Array.isArray(existingDocs) ? existingDocs : [];
    const incomingList = Array.isArray(incomingDocs) ? incomingDocs : [];
    const projectsList = Array.isArray(existingProjects) ? existingProjects : [];
    const isUnitPriceStatements = options?.isUnitPriceStatements === true;
    const isCbsStatements = options?.isCbsStatements === true;
    const isVariationOrders = options?.isVariationOrders === true;
    const isUnitPriceAdjustments = options?.isUnitPriceAdjustments === true;
    const isDocLockedFinal = (doc: any): boolean =>
      isUnitPriceStatements || isCbsStatements
        ? isUnitPriceStatementFinalFrozenOnServer(doc)
        : isVariationOrders
          ? isVariationOrderFinalFrozenOnServer(doc)
          : isUnitPriceAdjustments
            ? isAdjustmentFinalFrozenOnServer(doc)
            : isFinancialDocFinalApprovedOnServer(doc);
    const allowEmployerPaymentTracking =
      options?.allowEmployerPaymentTracking === true ||
      isUnitPriceStatements ||
      isCbsStatements ||
      isUnitPriceAdjustments;
    const normActorOrgType = String(actorOrgType || '').trim().toUpperCase();
    const isEmployer = normActorOrgType === 'EMPLOYER';
    const isConsultant = normActorOrgType === 'CONSULTANT';
    const isContractor = normActorOrgType === 'CONTRACTOR' || (!isEmployer && !isConsultant);
    const allowedProjectIds =
      options?.allowedProjectIds instanceof Set ? options.allowedProjectIds : null;
    const actorUserId = String(options?.actorUserId || '').trim();
    const actorDisplayName = String(options?.actorDisplayName || '').trim();
    const existingMinutesList = Array.isArray(options?.existingMinutes) ? options!.existingMinutes! : [];
    const existingMetresList = Array.isArray(options?.existingMetres) ? options!.existingMetres! : [];
    const existingEstimatesList = Array.isArray(options?.existingEstimates) ? options!.existingEstimates! : [];
    const existingVariationsList = Array.isArray(options?.existingVariations) ? options!.existingVariations! : [];
    const existingCbsNodesList = Array.isArray(options?.existingCbsNodes) ? options!.existingCbsNodes! : [];
    const existingCbsStatementsList = Array.isArray(options?.existingCbsStatements) ? options!.existingCbsStatements! : [];
    const existingJournalsList = Array.isArray(options?.existingJournals) ? options!.existingJournals! : [];

    const lockedProjectIds = new Set<string>();
    const projectsById = new Map<string, any>();
    for (const p of projectsList) {
      const pid = String(p?.id || '').trim();
      if (!pid) continue;
      projectsById.set(pid, p);
      if (
        p.status === 'ARCHIVED' ||
        p.approvalStatus === 'PENDING_APPROVAL' ||
        p.approvalStatus === 'REJECTED'
      ) {
        lockedProjectIds.add(pid);
      }
    }

    const minutesById = new Map<string, any>();
    if (isUnitPriceStatements || isCbsStatements) {
      for (const m of existingMinutesList) {
        const mid = String(m?.id || '').trim();
        if (mid) minutesById.set(mid, m);
      }
    }

    const isMinuteFinalApprovedOnServer = (m: any): boolean => {
      if (!m || m.isArchived === true || m.isSuperseded === true) return false;
      if (m.isFinalFrozen === true) return true;
      const st = String(m.status || '').trim().toUpperCase();
      return st === 'APPROVED_BY_EMPLOYER' || st === 'APPROVED_FINAL' || st === 'FINAL_APPROVED';
    };

    const sanitizeUnitPriceSelectedMinutes = (
      rawIds: any,
      pid: string,
      selfId: string,
      activePool: any[]
    ): string[] => {
      if (!Array.isArray(rawIds)) return [];
      const billedElsewhere = new Set<string>();
      for (const other of activePool) {
        if (!other || String(other.id || '').trim() === selfId) continue;
        if (String(other.projectId || '').trim() !== pid) continue;
        if (!isActiveStatementOnServer(other)) continue;
        if (Array.isArray(other.selectedMinuteIds)) {
          for (const oid of other.selectedMinuteIds) {
            const s = String(oid || '').trim();
            if (s) billedElsewhere.add(s);
          }
        }
      }
      const unique: string[] = [];
      const seen = new Set<string>();
      for (const rawMid of rawIds) {
        const mid = String(rawMid || '').trim();
        if (!mid || seen.has(mid)) continue;
        seen.add(mid);
        if (billedElsewhere.has(mid)) continue;
        if (minutesById.size > 0) {
          const m = minutesById.get(mid);
          if (!m || String(m.projectId || '').trim() !== pid || m.isArchived === true || m.isSuperseded === true) {
            continue;
          }
        }
        unique.push(mid);
      }
      return unique;
    };

    const canAdvanceUnitPriceStatementOnServer = (
      candidate: any,
      pid: string,
      selfId: string,
      pool: any[]
    ): boolean => {
      const priorActive = pool
        .filter(
          (other) =>
            other &&
            String(other.id || '').trim() !== selfId &&
            String(other.projectId || '').trim() === pid &&
            isActiveStatementOnServer(other) &&
            compareStatementsSequence(other, candidate) < 0
        )
        .sort(compareStatementsSequence);

      if (priorActive.some((ps) => !isDocLockedFinal(ps))) {
        return false;
      }

      const cumMinuteIds = new Set<string>();
      for (const ps of priorActive) {
        if (Array.isArray(ps.selectedMinuteIds)) {
          for (const mid of ps.selectedMinuteIds) {
            const s = String(mid || '').trim();
            if (s) cumMinuteIds.add(s);
          }
        }
      }
      if (Array.isArray(candidate.selectedMinuteIds)) {
        for (const mid of candidate.selectedMinuteIds) {
          const s = String(mid || '').trim();
          if (s) cumMinuteIds.add(s);
        }
      }
      if (cumMinuteIds.size === 0) return false;

      if (minutesById.size > 0) {
        for (const mid of cumMinuteIds) {
          const m = minutesById.get(mid);
          if (!isMinuteFinalApprovedOnServer(m)) {
            return false;
          }
        }
      }
      return true;
    };

    const canAdvanceCbsStatementOnServer = (
      candidate: any,
      pid: string,
      selfId: string,
      pool: any[]
    ): boolean => {
      const priorActive = pool
        .filter(
          (other) =>
            other &&
            String(other.id || '').trim() !== selfId &&
            String(other.projectId || '').trim() === pid &&
            isActiveStatementOnServer(other) &&
            compareStatementsSequence(other, candidate) < 0
        )
        .sort(compareStatementsSequence);

      if (priorActive.some((ps) => !isDocLockedFinal(ps))) {
        return false;
      }

      if (Array.isArray(candidate.selectedMinuteIds) && candidate.selectedMinuteIds.length > 0 && minutesById.size > 0) {
        for (const rawMid of candidate.selectedMinuteIds) {
          const mid = String(rawMid || '').trim();
          if (!mid) continue;
          const m = minutesById.get(mid);
          if (!isMinuteFinalApprovedOnServer(m)) {
            return false;
          }
        }
      }
      return true;
    };

    const buildPriorCbsCumPctMap = (pid: string, selfId: string, candidate: any, pool: any[]): Map<string, number> => {
      const map = new Map<string, number>();
      for (const other of pool) {
        if (!other || String(other.id || '').trim() === selfId) continue;
        if (String(other.projectId || '').trim() !== pid) continue;
        if (!isActiveStatementOnServer(other)) continue;
        const st = String(other.status || '').trim().toUpperCase();
        if (st === 'DRAFT' || st === 'REJECTED') continue;
        if (compareStatementsSequence(other, candidate) >= 0) continue;
        for (const v of Array.isArray(other.values) ? other.values : []) {
          const cid = String(v?.cbsId || v?.cbsNodeId || '').trim();
          if (!cid) continue;
          map.set(cid, Math.min(100, (map.get(cid) || 0) + Math.max(0, Number(v?.currentProgressPercent || 0))));
        }
      }
      return map;
    };

    const buildCbsLeafAndMinuteCeilingContext = (
      pid: string,
      selfId: string,
      candidate: any,
      pool: any[]
    ): { validLeafIds: Set<string>; minuteCumCeilingByNodeId: Map<string, number> | null } => {
      const projNodes = existingCbsNodesList.filter(
        (n) => n && String(n.projectId || '').trim() === pid && n.isArchived !== true
      );
      const parentIdSet = new Set(projNodes.map((n) => String(n.parentId || '').trim()).filter(Boolean));
      const leafNodes = projNodes.filter((n) => !parentIdSet.has(String(n.id || '').trim()));
      const validLeafIds = new Set<string>();
      const nodeById = new Map<string, any>();
      const nodeByCode = new Map<string, any>();
      const normCode = (raw: unknown): string =>
        String(raw ?? '')
          .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
          .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
          .trim()
          .toLowerCase();

      for (const leaf of leafNodes) {
        const lid = String(leaf.id || '').trim();
        if (!lid) continue;
        validLeafIds.add(lid);
        nodeById.set(lid, leaf);
        const code = normCode(leaf.code);
        if (code) nodeByCode.set(code, leaf);
      }

      // Build approved CBS-minutes cumulative ceiling only when this statement explicitly links CBS minutes
      const candidateMinuteIds = Array.isArray(candidate?.selectedMinuteIds)
        ? candidate.selectedMinuteIds.map((x: any) => String(x || '').trim()).filter(Boolean)
        : [];
      if (candidateMinuteIds.length === 0 || existingMetresList.length === 0 || validLeafIds.size === 0) {
        return { validLeafIds, minuteCumCeilingByNodeId: null };
      }

      const cumMinuteIds = new Set<string>();
      for (const other of pool) {
        if (!other || String(other.id || '').trim() === selfId) continue;
        if (String(other.projectId || '').trim() !== pid) continue;
        if (!isActiveStatementOnServer(other)) continue;
        const st = String(other.status || '').trim().toUpperCase();
        if (st === 'DRAFT' || st === 'REJECTED') continue;
        if (compareStatementsSequence(other, candidate) >= 0) continue;
        if (Array.isArray(other.selectedMinuteIds)) {
          for (const mid of other.selectedMinuteIds) {
            const s = String(mid || '').trim();
            if (s && isMinuteFinalApprovedOnServer(minutesById.get(s))) cumMinuteIds.add(s);
          }
        }
      }
      for (const mid of candidateMinuteIds) {
        if (isMinuteFinalApprovedOnServer(minutesById.get(mid))) cumMinuteIds.add(mid);
      }
      if (cumMinuteIds.size === 0) {
        return { validLeafIds, minuteCumCeilingByNodeId: null };
      }

      const ceilingMap = new Map<string, number>();
      for (const row of existingMetresList) {
        if (!row || row.isArchived === true) continue;
        if (String(row.projectId || '').trim() !== pid) continue;
        const mid = String(row.minuteId || '').trim();
        if (!mid || !cumMinuteIds.has(mid)) continue;
        const leaf =
          (row.cbsNodeId ? nodeById.get(String(row.cbsNodeId).trim()) : undefined) ||
          (row.itemCode ? nodeByCode.get(normCode(row.itemCode)) : undefined);
        if (!leaf) continue;
        const lid = String(leaf.id || '').trim();
        const cQty = row.contractorTotal !== undefined ? row.contractorTotal : row.partialTotal;
        const consQty = row.consultantTotal !== undefined ? row.consultantTotal : cQty;
        const empQty = row.employerTotal !== undefined ? row.employerTotal : consQty;
        const finalQty = Number(empQty ?? row.partialTotal ?? 0);
        if (!Number.isFinite(finalQty) || finalQty === 0) continue;

        const unitStr = String(row.unit || '').trim();
        const isPctBasis =
          row.cbsEntryBasis === 'PERCENT' || unitStr === 'درصد' || unitStr === '%' || unitStr === '٪';
        const nodeTotalQty = Number(leaf.quantity || 0);
        const rowPct = isPctBasis ? finalQty : nodeTotalQty > 0 ? (finalQty / nodeTotalQty) * 100 : 0;
        ceilingMap.set(lid, Math.min(100, Math.max(0, Number(((ceilingMap.get(lid) || 0) + rowPct).toFixed(4)))));
      }

      return {
        validLeafIds,
        minuteCumCeilingByNodeId: ceilingMap.size > 0 ? ceilingMap : null,
      };
    };

    const linkedAdjustmentStatementIds = new Set<string>();
    if ((isUnitPriceStatements || isCbsStatements) && Array.isArray(options?.existingAdjustments)) {
      for (const adj of options.existingAdjustments) {
        if (!adj || adj.isArchived === true) continue;
        const sid = String(adj.statementId || '').trim();
        if (sid) linkedAdjustmentStatementIds.add(sid);
      }
    }

    const incomingMap = new Map<string, any>();
    for (const inc of incomingList) {
      const id = String(inc?.id || '').trim();
      if (id) incomingMap.set(id, inc);
    }

    const handledIds = new Set<string>();
    const merged: any[] = [];

    // 1. Protect existing records
    for (const existing of existingList) {
      const id = String(existing?.id || '').trim();
      const pid = String(existing?.projectId || '').trim();
      if (!id) {
        merged.push(existing);
        continue;
      }
      handledIds.add(id);
      const inc = incomingMap.get(id);

      // Per-project RBAC scope enforcement: non-admin actors may never mutate or delete financial docs of unassigned projects
      if (allowedProjectIds && pid && !allowedProjectIds.has(pid)) {
        merged.push(existing);
        continue;
      }

      // Archived, superseded records and locked contracts are strictly immutable
      if (
        existing.isArchived === true ||
        existing.isSuperseded === true ||
        (pid && lockedProjectIds.has(pid))
      ) {
        merged.push(existing);
        continue;
      }

      // Employer-final-approved/frozen financial documents are immutable,
      // EXCEPT Employer may:
      //  (a) legally supersede an UNPAID, unlinked, no-POSTED-journal, non-FINAL interim/pre-final unit-price statement with NO subsequent active statement (for Official Rev.N), OR
      //  (b) update payment disbursement tracking (Article 37 / Circular 5090) on unit-price statements, CBS statements, and adjustments.
      if (isDocLockedFinal(existing)) {
        if (allowEmployerPaymentTracking && isEmployer && inc) {
          if (isUnitPriceStatements || isCbsStatements) {
            const existingPaid =
              (Array.isArray(existing.paymentRecords) && existing.paymentRecords.length > 0) ||
              Number(existing.paidAmount || 0) > 0;
            const existingStmtType = String(existing.statementType || 'INTERIM').trim().toUpperCase();
            const hasLinkedAdj = linkedAdjustmentStatementIds.has(id);
            const hasPostedJournal = hasPostedAccountingJournalForStatement(
              id,
              pid,
              existingJournalsList
            ).hasPostedJournal;
            const existingSeq = parseStatementSeqOnServer(existing);
            const existingCreatedAt = String(existing.createdAt || '');
            const hasSubsequentActive =
              Boolean(pid) &&
              existingList.some((other) => {
                if (!other || String(other.id || '').trim() === id) return false;
                if (String(other.projectId || '').trim() !== pid) return false;
                if (!isActiveStatementOnServer(other)) return false;
                const otherSeq = parseStatementSeqOnServer(other);
                if (otherSeq !== existingSeq) return otherSeq > existingSeq;
                return String(other.createdAt || '') > existingCreatedAt;
              });

            if (
              inc.isSuperseded === true &&
              typeof inc.supersededReason === 'string' &&
              inc.supersededReason.trim().length > 0 &&
              !existingPaid &&
              !hasLinkedAdj &&
              !hasPostedJournal &&
              !hasSubsequentActive &&
              existingStmtType !== 'FINAL' &&
              existingStmtType !== 'FINAL_SUPPLEMENT'
            ) {
              merged.push({
                ...existing,
                isSuperseded: true,
                supersededByStatementId:
                  typeof inc.supersededByStatementId === 'string'
                    ? inc.supersededByStatementId.slice(0, 80)
                    : existing.supersededByStatementId,
                supersededByStatementNumber:
                  typeof inc.supersededByStatementNumber === 'string'
                    ? inc.supersededByStatementNumber.slice(0, 80)
                    : existing.supersededByStatementNumber,
                supersededAt: new Date().toISOString(),
                supersededBy:
                  actorDisplayName ||
                  (typeof inc.supersededBy === 'string' ? inc.supersededBy.slice(0, 120) : ''),
                supersededReason: inc.supersededReason.trim().slice(0, 1000),
              });
              continue;
            }
          }

          const paymentPatch = derivePaymentTrackingPatchOnServer(existing, inc);
          merged.push({
            ...existing,
            ...paymentPatch,
          });
        } else {
          merged.push(existing);
        }
        continue;
      }

      // Deletion guard: only Draft/Rejected documents owned by actor's org (or unowned) may be deleted,
      // and unit-price statements cannot be deleted if paid, posted to accounting, linked to adjustments, or followed by another active statement.
      if (!inc) {
        const existingStatus = String(existing.status || 'DRAFT').trim().toUpperCase();
        const isDeletableStatus = existingStatus === 'DRAFT' || existingStatus === 'REJECTED';
        const isOwnerOrg =
          !existing.ownerOrgId ||
          String(existing.ownerOrgId).trim() === String(actorOrgId || '').trim();

        let hasDependentStatementOrAdjustment = false;
        if (isUnitPriceStatements || isCbsStatements) {
          const existingPaid =
            (Array.isArray(existing.paymentRecords) && existing.paymentRecords.length > 0) ||
            Number(existing.paidAmount || 0) > 0;
          const hasPostedJournal = hasPostedAccountingJournalForStatement(
            id,
            pid,
            existingJournalsList
          ).hasPostedJournal;
          if (existingPaid || hasPostedJournal || linkedAdjustmentStatementIds.has(id)) {
            hasDependentStatementOrAdjustment = true;
          } else if (pid && isActiveStatementOnServer(existing)) {
            const existingSeq = parseStatementSeqOnServer(existing);
            const existingCreatedAt = String(existing.createdAt || '');
            hasDependentStatementOrAdjustment = existingList.some((other) => {
              if (!other || String(other.id || '').trim() === id) return false;
              if (String(other.projectId || '').trim() !== pid) return false;
              if (!isActiveStatementOnServer(other)) return false;
              const otherSeq = parseStatementSeqOnServer(other);
              if (otherSeq !== existingSeq) return otherSeq > existingSeq;
              return String(other.createdAt || '') > existingCreatedAt;
            });
          }
        }

        if (isUnitPriceAdjustments) {
          const existingPaid =
            (Array.isArray(existing.paymentRecords) && existing.paymentRecords.length > 0) ||
            Number(existing.paidAmount || 0) > 0;
          const isReferencedAsProvisional = existingList.some(
            (other) =>
              other &&
              String(other.id || '').trim() !== id &&
              other.isArchived !== true &&
              String(other.linkedProvisionalAdjustmentId || '').trim() === id
          );
          if (existingPaid || isReferencedAsProvisional) {
            hasDependentStatementOrAdjustment = true;
          }
        }

        if (!isDeletableStatus || !isOwnerOrg || hasDependentStatementOrAdjustment) {
          merged.push(existing);
        }
        continue;
      }

      // Custody-based lock before freeze on unit-price statements, CBS statements, variation orders, and adjustments:
      // an organization that does not currently hold custody cannot mutate substantive fields or status.
      if (isUnitPriceStatements || isCbsStatements || isVariationOrders || isUnitPriceAdjustments) {
        const existingCustodyOrg = String(existing.currentOrgId || existing.ownerOrgId || '').trim();
        const actorOrgTrim = String(actorOrgId || '').trim();
        if (existingCustodyOrg && actorOrgTrim && existingCustodyOrg !== actorOrgTrim) {
          merged.push(existing);
          continue;
        }
      }

      // Enforce organization-tier workflow authority on status transitions
      let safeStatus = inc.status ?? existing.status ?? 'DRAFT';
      let safeFrozen = Boolean(inc.isFinalFrozen);
      if (!isEmployer && isFinancialDocFinalApprovedOnServer(inc)) {
        safeStatus = existing.status || 'DRAFT';
        safeFrozen = Boolean(existing.isFinalFrozen);
      } else if (isContractor && isFinancialDocConsultantTierOnServer(inc)) {
        safeStatus = existing.status || 'DRAFT';
        safeFrozen = false;
      }

      const sanitized = sanitizeFinancialDocValuesOnServer(inc, existing);
      const stampedHistory = stampWorkflowHistoryOnServer(
        existing.workflowHistory,
        sanitized.workflowHistory,
        actorUserId,
        actorDisplayName,
        actorOrgId
      );
      const updatedDoc: any = {
        ...sanitized,
        id: existing.id,
        projectId: existing.projectId,
        createdById: existing.createdById ?? inc.createdById,
        ownerOrgId: existing.ownerOrgId ?? inc.ownerOrgId,
        status: safeStatus,
        isFinalFrozen: safeFrozen,
        ...(stampedHistory !== undefined ? { workflowHistory: stampedHistory } : {}),
      };

      if (isUnitPriceStatements) {
        const proj = pid ? projectsById.get(pid) : null;
        const contractAllowsVat = !(proj && proj.includeVat === false);
        const existingStatusNorm = String(existing.status || 'DRAFT').trim().toUpperCase();
        const nextStatusNorm = String(safeStatus || 'DRAFT').trim().toUpperCase();
        const isExistingDraftOrRejected =
          existingStatusNorm === 'DRAFT' || existingStatusNorm === 'REJECTED';
        const isExistingEditableByContractor =
          isExistingDraftOrRejected &&
          (!existing.currentOrgId ||
            String(existing.currentOrgId).trim() === String(actorOrgId || '').trim());

        // Mid-workflow content lock: once submitted beyond DRAFT/REJECTED, preserve core structural billing fields.
        // Consultant and Employer may still adjust Article 37 Materials on Site and Article 50 Custom Line Items while holding custody pre-freeze.
        if (!isExistingDraftOrRejected) {
          updatedDoc.selectedMinuteIds = existing.selectedMinuteIds;
          updatedDoc.number = existing.number;
          updatedDoc.statementType = existing.statementType;
          updatedDoc.startDate = existing.startDate;
          updatedDoc.endDate = existing.endDate;
          if (isContractor) {
            updatedDoc.materialsOnSiteItems = existing.materialsOnSiteItems;
            updatedDoc.materialsOnSiteCumulativeAmount = existing.materialsOnSiteCumulativeAmount;
            updatedDoc.customLineItems = existing.customLineItems;
          }
        } else if (pid) {
          // Sanitize minute bindings and block double-billing across active statements
          updatedDoc.selectedMinuteIds = sanitizeUnitPriceSelectedMinutes(
            updatedDoc.selectedMinuteIds,
            pid,
            id,
            existingList
          );
        }

        // Contractual gate before advancing beyond DRAFT/REJECTED
        const isAdvancingBeyondDraft =
          nextStatusNorm !== 'DRAFT' && nextStatusNorm !== 'REJECTED';
        if (isAdvancingBeyondDraft && pid) {
          const canAdvance = canAdvanceUnitPriceStatementOnServer(
            updatedDoc,
            pid,
            id,
            existingList
          );
          if (!canAdvance) {
            updatedDoc.status = existing.status || 'DRAFT';
            updatedDoc.isFinalFrozen = false;
            updatedDoc.currentOrgId = existing.currentOrgId;
            updatedDoc.workflowHistory = existing.workflowHistory;
            safeStatus = updatedDoc.status;
            safeFrozen = false;
          }
        }

        if (isContractor) {
          if (isExistingEditableByContractor) {
            updatedDoc.applyStatutoryDeductions = inc.applyStatutoryDeductions !== false;
            updatedDoc.applyVat = contractAllowsVat ? inc.applyVat !== false : false;
          } else {
            // Once submitted beyond DRAFT/REJECTED, Contractor cannot alter statutory deductions or VAT
            updatedDoc.applyStatutoryDeductions = existing.applyStatutoryDeductions !== false;
            updatedDoc.applyVat = contractAllowsVat ? existing.applyVat !== false : false;
          }
        } else if (!contractAllowsVat) {
          updatedDoc.applyVat = false;
        }

        // Immutable financialSnapshot protection + Server-side authoritative recomputation on Employer final approval
        if (existing.financialSnapshot) {
          updatedDoc.financialSnapshot = existing.financialSnapshot;
        } else if (
          isEmployer &&
          isDocLockedFinal({ status: safeStatus, isFinalFrozen: safeFrozen })
        ) {
          const nowIso = new Date().toISOString();
          updatedDoc.frozenBy = actorDisplayName || updatedDoc.frozenBy;
          updatedDoc.frozenAt = nowIso;
          if (proj && isUnitPriceProjectOnServer(proj) && existingMinutesList.length > 0) {
            const recomputed = recomputeUnitPriceStatementSnapshot({
              project: proj,
              statement: updatedDoc,
              allStatements: [
                ...existingList.filter((s) => String(s?.id || '').trim() !== id),
                updatedDoc,
              ],
              minutes: existingMinutesList,
              metres: existingMetresList,
              estimates: existingEstimatesList,
              variations: existingVariationsList,
              frozenBy: actorDisplayName || undefined,
              frozenAt: nowIso,
            });
            updatedDoc.financialSnapshot = recomputed.snapshot;
            updatedDoc.cumulativeAmount = recomputed.cumulativeAmount;
            updatedDoc.periodAmount = recomputed.periodAmount;
            updatedDoc.netPayableAmount = recomputed.netPayableAmount;
          } else if (inc.financialSnapshot && typeof inc.financialSnapshot === 'object') {
            updatedDoc.financialSnapshot = {
              ...sanitizeFinancialSnapshotOnServer(inc.financialSnapshot),
              frozenAt: nowIso,
              ...(actorDisplayName ? { frozenBy: actorDisplayName } : {}),
            };
          } else {
            delete updatedDoc.financialSnapshot;
          }
        } else {
          delete updatedDoc.financialSnapshot;
        }

        // Payment tracking is strictly Employer-controlled
        if (isEmployer) {
          Object.assign(updatedDoc, derivePaymentTrackingPatchOnServer(updatedDoc, inc));
        } else {
          updatedDoc.paymentRecords = existing.paymentRecords;
          updatedDoc.paidAmount = existing.paidAmount;
          updatedDoc.paymentStatus = existing.paymentStatus;
          updatedDoc.lastPaymentDate = existing.lastPaymentDate;
          updatedDoc.paymentDueDate = existing.paymentDueDate;
        }
      }

      if (isCbsStatements) {
        const proj = pid ? projectsById.get(pid) : null;
        const contractAllowsVat = !(proj && proj.includeVat === false);
        const existingStatusNorm = String(existing.status || 'DRAFT').trim().toUpperCase();
        const nextStatusNorm = String(safeStatus || 'DRAFT').trim().toUpperCase();
        const isExistingDraftOrRejected =
          existingStatusNorm === 'DRAFT' || existingStatusNorm === 'REJECTED';
        const isExistingEditableByContractor =
          isExistingDraftOrRejected &&
          (!existing.currentOrgId ||
            String(existing.currentOrgId).trim() === String(actorOrgId || '').trim());

        if (!isExistingDraftOrRejected) {
          updatedDoc.selectedMinuteIds = existing.selectedMinuteIds;
          updatedDoc.number = existing.number;
          updatedDoc.statementType = existing.statementType;
          updatedDoc.startDate = existing.startDate;
          updatedDoc.endDate = existing.endDate;
        } else if (pid && Array.isArray(updatedDoc.selectedMinuteIds)) {
          updatedDoc.selectedMinuteIds = sanitizeUnitPriceSelectedMinutes(
            updatedDoc.selectedMinuteIds,
            pid,
            id,
            existingList
          );
        }

        const isAdvancingBeyondDraft =
          nextStatusNorm !== 'DRAFT' && nextStatusNorm !== 'REJECTED';
        if (isAdvancingBeyondDraft && pid) {
          const canAdvance = canAdvanceCbsStatementOnServer(updatedDoc, pid, id, existingList);
          if (!canAdvance) {
            updatedDoc.status = existing.status || 'DRAFT';
            updatedDoc.isFinalFrozen = false;
            updatedDoc.currentOrgId = existing.currentOrgId;
            updatedDoc.workflowHistory = existing.workflowHistory;
            safeStatus = updatedDoc.status;
            safeFrozen = false;
          }
        }

        if (!isExistingDraftOrRejected && !isEmployer) {
          // Once submitted beyond DRAFT/REJECTED, neither Contractor nor Consultant may alter statutory deductions or VAT toggles
          updatedDoc.applyStatutoryDeductions = existing.applyStatutoryDeductions !== false;
          updatedDoc.applyVat = contractAllowsVat ? existing.applyVat !== false : false;
        } else if (isContractor) {
          if (isExistingEditableByContractor) {
            updatedDoc.applyStatutoryDeductions = inc.applyStatutoryDeductions !== false;
            updatedDoc.applyVat = contractAllowsVat ? inc.applyVat !== false : false;
          } else {
            updatedDoc.applyStatutoryDeductions = existing.applyStatutoryDeductions !== false;
            updatedDoc.applyVat = contractAllowsVat ? existing.applyVat !== false : false;
          }
        } else {
          updatedDoc.applyStatutoryDeductions = inc.applyStatutoryDeductions !== false;
          updatedDoc.applyVat = contractAllowsVat ? inc.applyVat !== false : false;
        }

        const isEmployerFinalizing =
          isEmployer && isDocLockedFinal({ status: safeStatus, isFinalFrozen: safeFrozen });

        const prevPctMap = buildPriorCbsCumPctMap(pid, id, updatedDoc, existingList);
        const cbsCtx = buildCbsLeafAndMinuteCeilingContext(pid, id, updatedDoc, existingList);
        updatedDoc.values = sanitizeCbsStatementValuesOnServer(
          updatedDoc.values,
          Array.isArray(existing.values) ? existing.values : [],
          normActorOrgType,
          prevPctMap,
          isEmployerFinalizing,
          cbsCtx.validLeafIds,
          cbsCtx.minuteCumCeilingByNodeId
        );

        const nowIso = new Date().toISOString();
        if (proj && existingCbsNodesList.length > 0) {
          const recomputed = recomputeCbsStatementOnServer({
            project: proj,
            statement: updatedDoc,
            allStatements: [
              ...existingList.filter((s) => String(s?.id || '').trim() !== id),
              updatedDoc,
            ],
            cbsNodes: existingCbsNodesList,
            frozenBy: isEmployerFinalizing ? (actorDisplayName || undefined) : undefined,
            frozenAt: isEmployerFinalizing ? nowIso : undefined,
          });
          updatedDoc.previousAmount = recomputed.previousAmount;
          updatedDoc.grossAmount = recomputed.grossAmount;
          updatedDoc.cumulativeAmount = recomputed.cumulativeAmount;
          updatedDoc.totalDeductions = recomputed.totalDeductions;
          updatedDoc.vatAmount = recomputed.vatAmount;
          updatedDoc.netAmount = recomputed.netAmount;
          updatedDoc.netPayableAmount = recomputed.netAmount;
          updatedDoc.periodProgressPercent = recomputed.periodProgressPercent;
          updatedDoc.cumulativeProgressPercent = recomputed.cumulativeProgressPercent;

          if (existing.financialSnapshot) {
            updatedDoc.financialSnapshot = existing.financialSnapshot;
          } else if (isEmployerFinalizing) {
            updatedDoc.isFinalFrozen = true;
            updatedDoc.frozenBy = actorDisplayName || updatedDoc.frozenBy;
            updatedDoc.frozenAt = nowIso;
            updatedDoc.financialSnapshot = recomputed.snapshot;
          } else {
            delete updatedDoc.financialSnapshot;
          }
        } else {
          if (existing.netPayableAmount !== undefined) {
            updatedDoc.netPayableAmount = existing.netPayableAmount;
          } else if (existing.netAmount !== undefined) {
            updatedDoc.netPayableAmount = existing.netAmount;
          } else {
            delete updatedDoc.netPayableAmount;
          }
          if (existing.financialSnapshot) {
            updatedDoc.financialSnapshot = existing.financialSnapshot;
          } else if (isEmployerFinalizing) {
            updatedDoc.isFinalFrozen = true;
            updatedDoc.frozenBy = actorDisplayName || updatedDoc.frozenBy;
            updatedDoc.frozenAt = nowIso;
          } else {
            delete updatedDoc.financialSnapshot;
          }
        }

        if (isEmployer) {
          Object.assign(updatedDoc, derivePaymentTrackingPatchOnServer(updatedDoc, inc));
        } else {
          updatedDoc.paymentRecords = existing.paymentRecords;
          updatedDoc.paidAmount = existing.paidAmount;
          updatedDoc.paymentStatus = existing.paymentStatus;
          updatedDoc.lastPaymentDate = existing.lastPaymentDate;
          updatedDoc.paymentDueDate = existing.paymentDueDate;
        }
      }

      if (isVariationOrders) {
        const proj = pid ? projectsById.get(pid) : null;
        const existingStatusNorm = String(existing.status || 'DRAFT').trim().toUpperCase();
        const isExistingDraftOrRejected =
          existingStatusNorm === 'DRAFT' || existingStatusNorm === 'REJECTED';
        if (!isExistingDraftOrRejected) {
          updatedDoc.number = existing.number;
          updatedDoc.date = existing.date;
          updatedDoc.variationType = existing.variationType;
          updatedDoc.directiveNumber = existing.directiveNumber;
        }
        // Duplicate number & directiveNumber guard on update/unarchive across active non-archived VOs in the same project
        if (pid && updatedDoc.isArchived !== true) {
          const wasArchived = existing.isArchived === true;
          const incNormVoNum = normalizeDigitStrOnServer(updatedDoc.number).toLowerCase();
          const existNormVoNum = normalizeDigitStrOnServer(existing.number).toLowerCase();
          if (incNormVoNum && (wasArchived || incNormVoNum !== existNormVoNum)) {
            const isDupVoNum =
              existingList.some(
                (m) =>
                  String(m?.id || '').trim() !== id &&
                  String(m?.projectId || '').trim() === pid &&
                  m?.isArchived !== true &&
                  normalizeDigitStrOnServer(m?.number).toLowerCase() === incNormVoNum
              ) ||
              merged.some(
                (m) =>
                  String(m?.id || '').trim() !== id &&
                  String(m?.projectId || '').trim() === pid &&
                  m?.isArchived !== true &&
                  normalizeDigitStrOnServer(m?.number).toLowerCase() === incNormVoNum
              );
            if (isDupVoNum) {
              merged.push(existing);
              continue;
            }
          }
          const incNormDirective = normalizeDigitStrOnServer(updatedDoc.directiveNumber).toLowerCase();
          const existNormDirective = normalizeDigitStrOnServer(existing.directiveNumber).toLowerCase();
          if (incNormDirective && (wasArchived || incNormDirective !== existNormDirective)) {
            const isDupDirective =
              existingList.some(
                (m) =>
                  String(m?.id || '').trim() !== id &&
                  String(m?.projectId || '').trim() === pid &&
                  m?.isArchived !== true &&
                  normalizeDigitStrOnServer(m?.directiveNumber).toLowerCase() === incNormDirective
              ) ||
              merged.some(
                (m) =>
                  String(m?.id || '').trim() !== id &&
                  String(m?.projectId || '').trim() === pid &&
                  m?.isArchived !== true &&
                  normalizeDigitStrOnServer(m?.directiveNumber).toLowerCase() === incNormDirective
              );
            if (isDupDirective) {
              merged.push(existing);
              continue;
            }
          }
        }
        // Workflow transition guard: Employer cannot jump directly from DRAFT/REJECTED to final frozen state
        if (
          isDocLockedFinal({ status: safeStatus, isFinalFrozen: safeFrozen }) &&
          existingStatusNorm !== 'APPROVED_BY_EMPLOYER' &&
          !isDocLockedFinal(existing)
        ) {
          updatedDoc.status = existing.status || 'DRAFT';
          updatedDoc.isFinalFrozen = false;
          delete updatedDoc.frozenBy;
          delete updatedDoc.frozenAt;
        }
        // Isolate tri-party time impact / EOT days fields by actor org type
        if (isDocLockedFinal(existing)) {
          updatedDoc.timeImpactDays = existing.timeImpactDays;
          updatedDoc.consultantTimeImpactDays = existing.consultantTimeImpactDays;
          updatedDoc.employerTimeImpactDays = existing.employerTimeImpactDays;
          updatedDoc.durationDifference = resolveVariationDurationDaysOnServer(existing);
        } else {
          if (normActorOrgType === 'CONTRACTOR') {
            updatedDoc.timeImpactDays =
              inc.timeImpactDays !== undefined && inc.timeImpactDays !== null && inc.timeImpactDays !== ''
                ? clampDurationDaysOnServer(inc.timeImpactDays)
                : existing.timeImpactDays;
            updatedDoc.consultantTimeImpactDays = existing.consultantTimeImpactDays;
            updatedDoc.employerTimeImpactDays = existing.employerTimeImpactDays;
          } else if (normActorOrgType === 'CONSULTANT') {
            updatedDoc.timeImpactDays = existing.timeImpactDays;
            updatedDoc.consultantTimeImpactDays =
              inc.consultantTimeImpactDays !== undefined &&
              inc.consultantTimeImpactDays !== null &&
              inc.consultantTimeImpactDays !== ''
                ? clampDurationDaysOnServer(inc.consultantTimeImpactDays)
                : existing.consultantTimeImpactDays;
            updatedDoc.employerTimeImpactDays = existing.employerTimeImpactDays;
          } else if (normActorOrgType === 'EMPLOYER') {
            updatedDoc.timeImpactDays = existing.timeImpactDays;
            updatedDoc.consultantTimeImpactDays = existing.consultantTimeImpactDays;
            updatedDoc.employerTimeImpactDays =
              inc.employerTimeImpactDays !== undefined &&
              inc.employerTimeImpactDays !== null &&
              inc.employerTimeImpactDays !== ''
                ? clampDurationDaysOnServer(inc.employerTimeImpactDays)
                : existing.employerTimeImpactDays;
          } else {
            updatedDoc.timeImpactDays = existing.timeImpactDays;
            updatedDoc.consultantTimeImpactDays = existing.consultantTimeImpactDays;
            updatedDoc.employerTimeImpactDays = existing.employerTimeImpactDays;
          }
          updatedDoc.durationDifference = resolveVariationDurationDaysOnServer(updatedDoc);
        }
        updatedDoc.items = sanitizeVariationItemsOnServer(
          updatedDoc.items,
          Array.isArray(existing.items) ? existing.items : [],
          normActorOrgType,
          {
            project: proj,
            cbsNodes: existingCbsNodesList,
            estimates: existingEstimatesList,
            existingStatus: existingStatusNorm,
          }
        );
        if (isBreakdownContractTypeOnServer(proj?.contractType)) {
          const projNodes = existingCbsNodesList.filter(
            (n: any) => String(n?.projectId || '').trim() === pid
          );
          const summary = computeServerBreakdownVariationSummary(
            updatedDoc.items,
            projNodes,
            Number(proj?.initialBudget || 0)
          );
          updatedDoc.totalOriginalAmount = summary.totalOrigBudget;
          updatedDoc.revisedTotalAmount = summary.totalFinalBudget;
          updatedDoc.totalAmountDelta = summary.netAmountDelta;
          updatedDoc.netAmountDelta = summary.netAmountDelta;
        }
        if (
          isEmployer &&
          isDocLockedFinal({ status: updatedDoc.status, isFinalFrozen: updatedDoc.isFinalFrozen })
        ) {
          const nowIso = new Date().toISOString();
          updatedDoc.isFinalFrozen = true;
          updatedDoc.frozenBy = actorDisplayName || updatedDoc.frozenBy;
          updatedDoc.frozenAt = nowIso;
        }
      }

      if (isUnitPriceAdjustments) {
        const proj = pid ? projectsById.get(pid) : null;
        if (proj && isProjectAdjustmentDisabled(proj)) {
          merged.push(existing);
          continue;
        }
        if (!validateAdjustmentPayloadOnServer(updatedDoc, pid, id, existingList)) {
          merged.push(existing);
          continue;
        }

        // Two-step Employer approval guard (matches VOs & Statements):
        // Employer cannot jump directly from DRAFT/APPROVED_INTERNAL/APPROVED_BY_CONSULTANT/REJECTED to final frozen state
        const existingAdjStatusNorm = String(existing.status || 'DRAFT').trim().toUpperCase();
        let effectiveSafeStatus = safeStatus;
        let effectiveSafeFrozen = safeFrozen;
        if (
          isEmployer &&
          isDocLockedFinal({ status: safeStatus, isFinalFrozen: safeFrozen }) &&
          existingAdjStatusNorm !== 'APPROVED_BY_EMPLOYER' &&
          !isDocLockedFinal(existing)
        ) {
          effectiveSafeStatus = 'APPROVED_BY_EMPLOYER';
          effectiveSafeFrozen = false;
          updatedDoc.status = effectiveSafeStatus;
          updatedDoc.isFinalFrozen = false;
          delete updatedDoc.frozenBy;
          delete updatedDoc.frozenAt;
        }

        const isTransitioningToFrozen =
          isEmployer && isDocLockedFinal({ status: effectiveSafeStatus, isFinalFrozen: effectiveSafeFrozen });
        const nowIso = new Date().toISOString();
        const rawSnap =
          inc.financialSnapshot && typeof inc.financialSnapshot === 'object'
            ? inc.financialSnapshot
            : existing.financialSnapshot;

        const recomputed = recomputeAdjustmentOnServer({
          project: proj,
          adjustment: updatedDoc,
          rawSnap,
          cbsStatements: existingCbsStatementsList,
          cbsNodes: existingCbsNodesList,
          adjustmentPool: existingList,
          selfId: id,
          isFrozen: isTransitioningToFrozen,
          frozenAt: isTransitioningToFrozen ? nowIso : undefined,
          frozenBy: isTransitioningToFrozen ? actorDisplayName || updatedDoc.frozenBy : undefined,
        });
        if (recomputed.rejectedZeroWork) {
          merged.push(existing);
          continue;
        }

        if (isTransitioningToFrozen) {
          updatedDoc.isFinalFrozen = true;
          updatedDoc.frozenBy = actorDisplayName || updatedDoc.frozenBy;
          updatedDoc.frozenAt = nowIso;
        } else {
          delete updatedDoc.frozenAt;
          delete updatedDoc.frozenBy;
        }
        if (recomputed.snapshot) {
          updatedDoc.financialSnapshot = recomputed.snapshot;
        }
        if (recomputed.netPayableAmount !== undefined) {
          updatedDoc.netPayableAmount = recomputed.netPayableAmount;
        }
        if (recomputed.recordedStatementNetAmount !== undefined) {
          updatedDoc.recordedStatementNetAmount = recomputed.recordedStatementNetAmount;
        }
        if (recomputed.deductedProvisionalAmount !== undefined) {
          updatedDoc.deductedProvisionalAmount = recomputed.deductedProvisionalAmount;
        }
        if (recomputed.linkedProvisionalAdjustmentId) {
          updatedDoc.linkedProvisionalAdjustmentId = recomputed.linkedProvisionalAdjustmentId;
        }

        // Payment tracking is strictly Employer-controlled
        if (isEmployer) {
          Object.assign(updatedDoc, derivePaymentTrackingPatchOnServer(updatedDoc, inc));
        } else {
          updatedDoc.paymentRecords = existing.paymentRecords;
          updatedDoc.paidAmount = existing.paidAmount;
          updatedDoc.paymentStatus = existing.paymentStatus;
          updatedDoc.lastPaymentDate = existing.lastPaymentDate;
          updatedDoc.paymentDueDate = existing.paymentDueDate;
        }
      }

      merged.push(updatedDoc);
    }

    // 2. Append valid new records
    for (const inc of incomingList) {
      const id = String(inc?.id || '').trim();
      const pid = String(inc?.projectId || '').trim();
      if (!id || handledIds.has(id)) continue;
      if (allowedProjectIds && (!pid || !allowedProjectIds.has(pid))) continue;
      if (pid && lockedProjectIds.has(pid)) continue;
      handledIds.add(id);

      if (inc.isArchived === true) {
        const archivedDoc: any = {
          ...sanitizeFinancialDocValuesOnServer(inc, null),
          isFinalFrozen: false,
          status: 'DRAFT',
        };
        if (isUnitPriceStatements) {
          delete archivedDoc.financialSnapshot;
          delete archivedDoc.paymentRecords;
          delete archivedDoc.paidAmount;
          delete archivedDoc.paymentStatus;
        }
        merged.push(archivedDoc);
        continue;
      }

      // Enforce contractual sequence, FINAL/FINAL_SUPPLEMENT uniqueness, and duplicate number rules on new unit-price and CBS statements
      if ((isUnitPriceStatements || isCbsStatements) && pid && isActiveStatementOnServer(inc)) {
        const incNormNum = normalizeStatementNumberOnServer(inc.number);
        const activeInProject = merged.filter(
          (m) => String(m?.projectId || '').trim() === pid && isActiveStatementOnServer(m)
        );
        if (incNormNum) {
          const isDuplicateActiveNumber = activeInProject.some(
            (m) => normalizeStatementNumberOnServer(m.number) === incNormNum
          );
          if (isDuplicateActiveNumber) {
            continue;
          }
        }

        const incStmtType = String(inc.statementType || 'INTERIM').trim().toUpperCase();
        const existingFinal = activeInProject.find(
          (m) => String(m.statementType || '').trim().toUpperCase() === 'FINAL'
        );
        if (incStmtType === 'FINAL' && existingFinal) {
          continue;
        }
        if (
          incStmtType !== 'FINAL' &&
          incStmtType !== 'FINAL_SUPPLEMENT' &&
          existingFinal &&
          isDocLockedFinal(existingFinal)
        ) {
          continue;
        }
        if (
          incStmtType === 'FINAL_SUPPLEMENT' &&
          (!existingFinal || !isDocLockedFinal(existingFinal))
        ) {
          continue;
        }

        const priorUnapproved = activeInProject.find(
          (m) =>
            compareStatementsSequence(m, inc) < 0 &&
            !isDocLockedFinal(m)
        );
        if (priorUnapproved) {
          continue;
        }
      }

      let safeStatus = inc.status || 'DRAFT';
      let safeFrozen = Boolean(inc.isFinalFrozen);
      if (!isEmployer && isFinancialDocFinalApprovedOnServer(inc)) {
        safeStatus = 'DRAFT';
        safeFrozen = false;
      } else if (isContractor && isFinancialDocConsultantTierOnServer(inc)) {
        safeStatus = 'DRAFT';
        safeFrozen = false;
      }

      const sanitizedNew = sanitizeFinancialDocValuesOnServer(inc, null);
      const stampedNewHistory = stampWorkflowHistoryOnServer(
        [],
        sanitizedNew.workflowHistory,
        actorUserId,
        actorDisplayName,
        actorOrgId
      );
      const createdDoc: any = {
        ...sanitizedNew,
        createdById: actorUserId || sanitizedNew.createdById,
        ownerOrgId: actorOrgId || sanitizedNew.ownerOrgId,
        status: safeStatus,
        isFinalFrozen: safeFrozen,
        ...(stampedNewHistory !== undefined ? { workflowHistory: stampedNewHistory } : {}),
      };

      if (isUnitPriceStatements) {
        const proj = pid ? projectsById.get(pid) : null;
        const contractAllowsVat = !(proj && proj.includeVat === false);
        if (pid) {
          createdDoc.selectedMinuteIds = sanitizeUnitPriceSelectedMinutes(
            createdDoc.selectedMinuteIds,
            pid,
            id,
            merged
          );
        }
        const nextStatusNorm = String(safeStatus || 'DRAFT').trim().toUpperCase();
        if (nextStatusNorm !== 'DRAFT' && nextStatusNorm !== 'REJECTED' && pid) {
          const canAdvance = canAdvanceUnitPriceStatementOnServer(createdDoc, pid, id, merged);
          if (!canAdvance) {
            createdDoc.status = 'DRAFT';
            createdDoc.isFinalFrozen = false;
            createdDoc.currentOrgId = actorOrgId || createdDoc.ownerOrgId;
            safeStatus = 'DRAFT';
            safeFrozen = false;
          }
        }
        // Contractors may choose with/without statutory deductions when creating a DRAFT statement;
        // VAT remains bounded by the contract's includeVat setting.
        createdDoc.applyStatutoryDeductions = inc.applyStatutoryDeductions !== false;
        createdDoc.applyVat = contractAllowsVat ? inc.applyVat !== false : false;
        if (
          isEmployer &&
          isDocLockedFinal({ status: safeStatus, isFinalFrozen: safeFrozen })
        ) {
          const nowIso = new Date().toISOString();
          createdDoc.frozenBy = actorDisplayName || createdDoc.frozenBy;
          createdDoc.frozenAt = nowIso;
          if (proj && isUnitPriceProjectOnServer(proj) && existingMinutesList.length > 0) {
            const recomputed = recomputeUnitPriceStatementSnapshot({
              project: proj,
              statement: createdDoc,
              allStatements: [...merged, createdDoc],
              minutes: existingMinutesList,
              metres: existingMetresList,
              estimates: existingEstimatesList,
              variations: existingVariationsList,
              frozenBy: actorDisplayName || undefined,
              frozenAt: nowIso,
            });
            createdDoc.financialSnapshot = recomputed.snapshot;
            createdDoc.cumulativeAmount = recomputed.cumulativeAmount;
            createdDoc.periodAmount = recomputed.periodAmount;
            createdDoc.netPayableAmount = recomputed.netPayableAmount;
          } else if (inc.financialSnapshot && typeof inc.financialSnapshot === 'object') {
            createdDoc.financialSnapshot = {
              ...sanitizeFinancialSnapshotOnServer(inc.financialSnapshot),
              frozenAt: nowIso,
              ...(actorDisplayName ? { frozenBy: actorDisplayName } : {}),
            };
          } else {
            delete createdDoc.financialSnapshot;
          }
        } else {
          delete createdDoc.financialSnapshot;
        }
        if (isEmployer && Array.isArray(inc.paymentRecords) && inc.paymentRecords.length > 0) {
          Object.assign(createdDoc, derivePaymentTrackingPatchOnServer(createdDoc, inc));
        } else {
          delete createdDoc.paymentRecords;
          delete createdDoc.paidAmount;
          delete createdDoc.paymentStatus;
          delete createdDoc.lastPaymentDate;
        }
      }

      if (isCbsStatements) {
        const proj = pid ? projectsById.get(pid) : null;
        const contractAllowsVat = !(proj && proj.includeVat === false);
        if (pid && Array.isArray(createdDoc.selectedMinuteIds)) {
          createdDoc.selectedMinuteIds = sanitizeUnitPriceSelectedMinutes(
            createdDoc.selectedMinuteIds,
            pid,
            id,
            merged
          );
        }
        const nextStatusNorm = String(safeStatus || 'DRAFT').trim().toUpperCase();
        if (nextStatusNorm !== 'DRAFT' && nextStatusNorm !== 'REJECTED' && pid) {
          const canAdvance = canAdvanceCbsStatementOnServer(createdDoc, pid, id, merged);
          if (!canAdvance) {
            createdDoc.status = 'DRAFT';
            createdDoc.isFinalFrozen = false;
            createdDoc.currentOrgId = actorOrgId || createdDoc.ownerOrgId;
            safeStatus = 'DRAFT';
            safeFrozen = false;
          }
        }
        createdDoc.applyStatutoryDeductions = inc.applyStatutoryDeductions !== false;
        createdDoc.applyVat = contractAllowsVat ? inc.applyVat !== false : false;

        const isEmployerFinalizing =
          isEmployer && isDocLockedFinal({ status: safeStatus, isFinalFrozen: safeFrozen });
        const prevPctMap = buildPriorCbsCumPctMap(pid, id, createdDoc, merged);
        const cbsCtx = buildCbsLeafAndMinuteCeilingContext(pid, id, createdDoc, merged);
        createdDoc.values = sanitizeCbsStatementValuesOnServer(
          createdDoc.values,
          null,
          normActorOrgType,
          prevPctMap,
          isEmployerFinalizing,
          cbsCtx.validLeafIds,
          cbsCtx.minuteCumCeilingByNodeId
        );

        const nowIso = new Date().toISOString();
        if (proj && existingCbsNodesList.length > 0) {
          const recomputed = recomputeCbsStatementOnServer({
            project: proj,
            statement: createdDoc,
            allStatements: [...merged, createdDoc],
            cbsNodes: existingCbsNodesList,
            frozenBy: isEmployerFinalizing ? (actorDisplayName || undefined) : undefined,
            frozenAt: isEmployerFinalizing ? nowIso : undefined,
          });
          createdDoc.previousAmount = recomputed.previousAmount;
          createdDoc.grossAmount = recomputed.grossAmount;
          createdDoc.cumulativeAmount = recomputed.cumulativeAmount;
          createdDoc.totalDeductions = recomputed.totalDeductions;
          createdDoc.vatAmount = recomputed.vatAmount;
          createdDoc.netAmount = recomputed.netAmount;
          createdDoc.netPayableAmount = recomputed.netAmount;
          createdDoc.periodProgressPercent = recomputed.periodProgressPercent;
          createdDoc.cumulativeProgressPercent = recomputed.cumulativeProgressPercent;
          if (isEmployerFinalizing) {
            createdDoc.isFinalFrozen = true;
            createdDoc.frozenBy = actorDisplayName || createdDoc.frozenBy;
            createdDoc.frozenAt = nowIso;
            createdDoc.financialSnapshot = recomputed.snapshot;
          } else {
            delete createdDoc.financialSnapshot;
          }
        } else {
          delete createdDoc.netPayableAmount;
          if (isEmployerFinalizing) {
            createdDoc.isFinalFrozen = true;
            createdDoc.frozenBy = actorDisplayName || createdDoc.frozenBy;
            createdDoc.frozenAt = nowIso;
          } else {
            delete createdDoc.financialSnapshot;
          }
        }

        if (isEmployer && Array.isArray(inc.paymentRecords) && inc.paymentRecords.length > 0) {
          Object.assign(createdDoc, derivePaymentTrackingPatchOnServer(createdDoc, inc));
        } else {
          delete createdDoc.paymentRecords;
          delete createdDoc.paidAmount;
          delete createdDoc.paymentStatus;
          delete createdDoc.lastPaymentDate;
        }
      }

      if (isVariationOrders) {
        const proj = pid ? projectsById.get(pid) : null;
        if (pid && createdDoc.isArchived !== true) {
          const incNormVoNum = normalizeDigitStrOnServer(createdDoc.number).toLowerCase();
          if (incNormVoNum) {
            const isDupVoNum = merged.some(
              (m) =>
                String(m?.projectId || '').trim() === pid &&
                m?.isArchived !== true &&
                normalizeDigitStrOnServer(m?.number).toLowerCase() === incNormVoNum
            );
            if (isDupVoNum) {
              continue;
            }
          }
          const incNormDirective = normalizeDigitStrOnServer(createdDoc.directiveNumber).toLowerCase();
          if (incNormDirective) {
            const isDupDirective = merged.some(
              (m) =>
                String(m?.projectId || '').trim() === pid &&
                m?.isArchived !== true &&
                normalizeDigitStrOnServer(m?.directiveNumber).toLowerCase() === incNormDirective
            );
            if (isDupDirective) {
              continue;
            }
          }
        }
        // New Variation Orders must ALWAYS start in DRAFT (cannot be created already frozen/final-approved)
        createdDoc.status = 'DRAFT';
        createdDoc.isFinalFrozen = false;
        delete createdDoc.frozenBy;
        delete createdDoc.frozenAt;
        // Isolate tri-party time impact / EOT days fields on creation
        if (normActorOrgType === 'CONTRACTOR') {
          createdDoc.timeImpactDays =
            inc.timeImpactDays !== undefined && inc.timeImpactDays !== null && inc.timeImpactDays !== ''
              ? clampDurationDaysOnServer(inc.timeImpactDays)
              : undefined;
          delete createdDoc.consultantTimeImpactDays;
          delete createdDoc.employerTimeImpactDays;
        } else if (normActorOrgType === 'CONSULTANT') {
          delete createdDoc.timeImpactDays;
          createdDoc.consultantTimeImpactDays =
            inc.consultantTimeImpactDays !== undefined &&
            inc.consultantTimeImpactDays !== null &&
            inc.consultantTimeImpactDays !== ''
              ? clampDurationDaysOnServer(inc.consultantTimeImpactDays)
              : undefined;
          delete createdDoc.employerTimeImpactDays;
        } else if (normActorOrgType === 'EMPLOYER') {
          delete createdDoc.timeImpactDays;
          delete createdDoc.consultantTimeImpactDays;
          createdDoc.employerTimeImpactDays =
            inc.employerTimeImpactDays !== undefined &&
            inc.employerTimeImpactDays !== null &&
            inc.employerTimeImpactDays !== ''
              ? clampDurationDaysOnServer(inc.employerTimeImpactDays)
              : undefined;
        } else {
          delete createdDoc.timeImpactDays;
          delete createdDoc.consultantTimeImpactDays;
          delete createdDoc.employerTimeImpactDays;
        }
        createdDoc.durationDifference = resolveVariationDurationDaysOnServer(createdDoc);
        createdDoc.items = sanitizeVariationItemsOnServer(
          createdDoc.items,
          null,
          normActorOrgType,
          {
            project: proj,
            cbsNodes: existingCbsNodesList,
            estimates: existingEstimatesList,
            existingStatus: 'DRAFT',
          }
        );
        if (isBreakdownContractTypeOnServer(proj?.contractType)) {
          const projNodes = existingCbsNodesList.filter(
            (n: any) => String(n?.projectId || '').trim() === pid
          );
          const summary = computeServerBreakdownVariationSummary(
            createdDoc.items,
            projNodes,
            Number(proj?.initialBudget || 0)
          );
          createdDoc.totalOriginalAmount = summary.totalOrigBudget;
          createdDoc.revisedTotalAmount = summary.totalFinalBudget;
          createdDoc.totalAmountDelta = summary.netAmountDelta;
          createdDoc.netAmountDelta = summary.netAmountDelta;
        }
      }

      if (isUnitPriceAdjustments) {
        const proj = pid ? projectsById.get(pid) : null;
        if (proj && isProjectAdjustmentDisabled(proj)) {
          continue;
        }
        if (!validateAdjustmentPayloadOnServer(createdDoc, pid, id, merged)) {
          continue;
        }
        // Two-step Employer approval guard: new adjustment cannot be created directly as final frozen
        let effectiveCreateStatus = safeStatus;
        let effectiveCreateFrozen = safeFrozen;
        if (isEmployer && isDocLockedFinal({ status: safeStatus, isFinalFrozen: safeFrozen })) {
          effectiveCreateStatus = 'APPROVED_BY_EMPLOYER';
          effectiveCreateFrozen = false;
          createdDoc.status = effectiveCreateStatus;
          createdDoc.isFinalFrozen = false;
        }
        const isCreatingFrozen =
          isEmployer && isDocLockedFinal({ status: effectiveCreateStatus, isFinalFrozen: effectiveCreateFrozen });
        const nowIso = new Date().toISOString();
        const recomputed = recomputeAdjustmentOnServer({
          project: proj,
          adjustment: createdDoc,
          rawSnap: inc.financialSnapshot && typeof inc.financialSnapshot === 'object' ? inc.financialSnapshot : undefined,
          cbsStatements: existingCbsStatementsList,
          cbsNodes: existingCbsNodesList,
          adjustmentPool: merged,
          selfId: id,
          isFrozen: isCreatingFrozen,
          frozenAt: isCreatingFrozen ? nowIso : undefined,
          frozenBy: isCreatingFrozen ? actorDisplayName || createdDoc.frozenBy : undefined,
        });
        if (recomputed.rejectedZeroWork) {
          continue;
        }

        if (isCreatingFrozen) {
          createdDoc.isFinalFrozen = true;
          createdDoc.frozenBy = actorDisplayName || createdDoc.frozenBy;
          createdDoc.frozenAt = nowIso;
        } else {
          createdDoc.isFinalFrozen = false;
          delete createdDoc.frozenAt;
          delete createdDoc.frozenBy;
        }
        if (recomputed.snapshot) {
          createdDoc.financialSnapshot = recomputed.snapshot;
        }
        if (recomputed.netPayableAmount !== undefined) {
          createdDoc.netPayableAmount = recomputed.netPayableAmount;
        }
        if (recomputed.recordedStatementNetAmount !== undefined) {
          createdDoc.recordedStatementNetAmount = recomputed.recordedStatementNetAmount;
        }
        if (recomputed.deductedProvisionalAmount !== undefined) {
          createdDoc.deductedProvisionalAmount = recomputed.deductedProvisionalAmount;
        }
        if (recomputed.linkedProvisionalAdjustmentId) {
          createdDoc.linkedProvisionalAdjustmentId = recomputed.linkedProvisionalAdjustmentId;
        }
        if (isEmployer && Array.isArray(inc.paymentRecords) && inc.paymentRecords.length > 0) {
          Object.assign(createdDoc, derivePaymentTrackingPatchOnServer(createdDoc, inc));
        } else {
          delete createdDoc.paymentRecords;
          delete createdDoc.paidAmount;
          delete createdDoc.paymentStatus;
          delete createdDoc.lastPaymentDate;
        }
      }

      merged.push(createdDoc);
    }

    return merged;
  };

  // =========================================================================
  // PROJECT-SCOPED BACKUP FILTERING FOR NON-SYSTEM_ADMIN USERS
  // =========================================================================
  const SYSTEM_ADMIN_ONLY_KV_KEYS = new Set([
    'hamyar_deleted_accounts',
  ]);

  const PROJECT_COLLECTION_KEYS = new Set([
    'hamyar_projects',
    'system_admin_projects',
  ]);

  const collectAllowedProjectIdsForActor = (
    actorUsername: string,
    actorRole: string,
    actorOrgId: string
  ): { allowedProjectIds: Set<string>; actorUserId: string } => {
    const allowedProjectIds = new Set<string>();
    const activeExplicitIds = new Set<string>();
    const inactiveExplicitIds = new Set<string>();
    const unameLower = String(actorUsername || '').trim().toLowerCase();
    const orgIdTrim = String(actorOrgId || '').trim();

    const users = store.getKvValue('system_admin_users');
    const accessList = store.getKvValue('system_admin_access');
    const projects = store.getKvValue('hamyar_projects');
    const sysProjects = store.getKvValue('system_admin_projects');

    const actorUser = Array.isArray(users)
      ? users.find((u: any) => String(u?.username || '').trim().toLowerCase() === unameLower)
      : null;
    const actorUserId = String(actorUser?.id || '').trim();

    if (Array.isArray(accessList)) {
      for (const acc of accessList) {
        if (!acc || typeof acc !== 'object') continue;
        const pid = String(acc.projectId || '').trim();
        if (!pid) continue;
        const matchesUser = Boolean(actorUserId && String(acc.userId || '').trim() === actorUserId);
        const matchesOrg = Boolean(orgIdTrim && String(acc.orgId || '').trim() === orgIdTrim);
        if (matchesUser || matchesOrg) {
          if (acc.isActive === false) {
            inactiveExplicitIds.add(pid);
          } else {
            activeExplicitIds.add(pid);
            allowedProjectIds.add(pid);
          }
        }
      }
    }

    // Explicitly deactivated (isActive: false) access records revoke access unless an active record overrides them
    const revokedProjectIds = new Set<string>();
    for (const pid of inactiveExplicitIds) {
      if (!activeExplicitIds.has(pid)) {
        revokedProjectIds.add(pid);
      }
    }

    if (Array.isArray(actorUser?.projectIds)) {
      for (const pid of actorUser.projectIds) {
        const s = String(pid || '').trim();
        if (s && !revokedProjectIds.has(s)) allowedProjectIds.add(s);
      }
    }

    const inspectProjectList = (list: any) => {
      if (!Array.isArray(list)) return;
      for (const p of list) {
        if (!p || typeof p !== 'object') continue;
        const pid = String(p.id || '').trim();
        if (!pid || revokedProjectIds.has(pid)) continue;
        const orgMatches =
          orgIdTrim &&
          (String(p.orgId || '').trim() === orgIdTrim ||
            String(p.ownerOrgId || '').trim() === orgIdTrim ||
            String(p.employerOrgId || '').trim() === orgIdTrim ||
            String(p.consultantOrgId || '').trim() === orgIdTrim ||
            String(p.contractorOrgId || '').trim() === orgIdTrim ||
            (Array.isArray(p.assignedOrgIds) &&
              p.assignedOrgIds.some((oid: any) => String(oid || '').trim() === orgIdTrim)) ||
            (Array.isArray(p.orgIds) &&
              p.orgIds.some((oid: any) => String(oid || '').trim() === orgIdTrim)));
        if (orgMatches) {
          allowedProjectIds.add(pid);
        }
      }
    };

    inspectProjectList(projects);
    inspectProjectList(sysProjects);

    for (const pid of revokedProjectIds) {
      allowedProjectIds.delete(pid);
    }

    void actorRole;
    return { allowedProjectIds, actorUserId };
  };

  const buildProjectScopedBackupSnapshot = (
    actorUsername: string,
    actorRole: string,
    actorOrgId: string
  ): { rawJson: string; keysCount: number; kvRevision: number; wipeEpoch: number } => {
    const built = store.buildFormattedBackupSnapshot();
    const parsed = JSON.parse(built.rawJson);
    const sourceData: Record<string, any> =
      parsed && parsed.data && typeof parsed.data === 'object' ? parsed.data : {};

    const { allowedProjectIds, actorUserId } = collectAllowedProjectIdsForActor(
      actorUsername,
      actorRole,
      actorOrgId
    );
    const orgIdTrim = String(actorOrgId || '').trim();
    const unameLower = String(actorUsername || '').trim().toLowerCase();

    const scopedData: Record<string, any> = {};
    for (const [key, val] of Object.entries(sourceData)) {
      if (SYSTEM_ADMIN_ONLY_KV_KEYS.has(key)) continue;

      if (PROJECT_COLLECTION_KEYS.has(key) && Array.isArray(val)) {
        scopedData[key] = val.filter((p: any) => {
          const pid = String(p?.id || '').trim();
          return pid && allowedProjectIds.has(pid);
        });
        continue;
      }

      if (key === 'system_admin_users' && Array.isArray(val)) {
        scopedData[key] = val
          .filter((u: any) => {
            if (!u || typeof u !== 'object') return false;
            const uOrg = String(u.orgId || '').trim();
            const uName = String(u.username || '').trim().toLowerCase();
            if (uName === unameLower || (orgIdTrim && uOrg === orgIdTrim)) return true;
            if (Array.isArray(u.projectIds)) {
              return u.projectIds.some((pid: any) => allowedProjectIds.has(String(pid || '').trim()));
            }
            return false;
          })
          .map((u: any) => {
            const { password: _p, passwordHash: _ph, securityCode: _sc, securityCodeHash: _sch, ...safeUser } = u;
            return safeUser;
          });
        continue;
      }

      if (key === 'system_admin_access' && Array.isArray(val)) {
        scopedData[key] = val.filter((a: any) => {
          const pid = String(a?.projectId || '').trim();
          const aOrg = String(a?.orgId || '').trim();
          return (pid && allowedProjectIds.has(pid)) || (orgIdTrim && aOrg === orgIdTrim);
        });
        continue;
      }

      if (key === 'hamyar_notifications' && Array.isArray(val)) {
        scopedData[key] = val.filter((n: any) => {
          if (!n || typeof n !== 'object') return false;
          const pid = String(n.projectId || '').trim();
          const targetUid = String(n.recipientUserId || n.userId || '').trim();
          const targetOrg = String(n.recipientOrgId || n.orgId || '').trim();
          if (actorUserId && targetUid && targetUid === actorUserId) return true;
          if (pid && allowedProjectIds.has(pid)) return true;
          if (!pid && !targetUid && orgIdTrim && targetOrg === orgIdTrim) return true;
          return false;
        });
        continue;
      }

      // Generic project-scoped filtering for any array whose records contain projectId / project_id / projId
      if (Array.isArray(val) && val.some((item: any) => item && typeof item === 'object' && ('projectId' in item || 'project_id' in item || 'projId' in item))) {
        scopedData[key] = val.filter((item: any) => {
          if (!item || typeof item !== 'object') return false;
          const pid = String(item.projectId || item.project_id || item.projId || '').trim();
          if (!pid) {
            // Keep global/unassigned items only if they belong to actor's org or have no org binding
            const itemOrg = String(item.orgId || item.ownerOrgId || '').trim();
            return !itemOrg || (orgIdTrim && itemOrg === orgIdTrim);
          }
          return allowedProjectIds.has(pid);
        });
        continue;
      }

      // Per-project dynamic keys such as hamyar_planning_v2_<projectId>
      if (key.startsWith('hamyar_planning_v2_')) {
        const suffixPid = key.slice('hamyar_planning_v2_'.length).trim();
        if (suffixPid && !allowedProjectIds.has(suffixPid)) continue;
      }

      scopedData[key] = val;
    }

    const scopedPayload = {
      ...parsed,
      keysCount: Object.keys(scopedData).length,
      scoped: true,
      data: scopedData,
    };

    return {
      rawJson: JSON.stringify(scopedPayload),
      keysCount: Object.keys(scopedData).length,
      kvRevision: built.kvRevision,
      wipeEpoch: built.wipeEpoch,
    };
  };

  app.set('trust proxy', 1);

  // 1. Gzip / Brotli Compression
  app.use(compression({
    level: 6,
    threshold: 1024,
    filter: (req, res) => {
      if (req.headers['x-no-compression']) return false;
      return compression.filter(req, res);
    }
  }));

  // 2. Strict CORS Allowlist (Configured Origins + Localhost + Exact Same-Host Only)
  const configuredOrigins = (process.env.ALLOWED_ORIGINS || process.env.APP_DOMAIN || process.env.APP_URL || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use(cors((req, callback) => {
    const origin = req.headers.origin;
    if (!origin) {
      return callback(null, { origin: true, credentials: true });
    }
    const cleanOrigin = origin.replace(/\/+$/, '');
    if (configuredOrigins.includes(cleanOrigin)) {
      return callback(null, { origin: true, credentials: true });
    }
    try {
      const url = new URL(cleanOrigin);
      const hostname = url.hostname.toLowerCase();
      const requestHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      const isExactSameHost =
        Boolean(requestHost) &&
        (url.host.toLowerCase() === requestHost || hostname === requestHost.split(':')[0]);
      if (hostname === 'localhost' || hostname === '127.0.0.1' || isExactSameHost) {
        return callback(null, { origin: true, credentials: true });
      }
    } catch {}
    return callback(new Error('دسترسی CORS از این مبدا مجاز نیست.'), { origin: false });
  }));

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Omit X-Frame-Options: SAMEORIGIN so hosted preview iframes can embed the app cleanly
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
    if (
      req.path.startsWith('/api/health') ||
      req.path.startsWith('/assets/') ||
      (process.env.NODE_ENV !== 'production' && !req.path.startsWith('/api/'))
    ) {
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
  const standardJsonParser = express.json({ limit: '5mb' });
  const syncJsonParser = express.json({ limit: '100mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/database/sync' || req.path === '/api/database/delta-sync') {
      return syncJsonParser(req, res, next);
    }
    return standardJsonParser(req, res, next);
  });
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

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
    if (isHttps) {
      cookieParts.push('Secure');
      cookieParts.push('Partitioned');
    }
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
    if (isHttps) {
      cookieParts.push('Secure');
      cookieParts.push('Partitioned');
    }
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
    const activeToken = extractToken(req);
    return res.status(200).json({
      success: true,
      token: activeToken || undefined,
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
    if (newPassword.length < 8) {
      return res.status(400).json({ success: false, error: 'رمز عبور جدید باید حداقل ۸ کاراکتر باشد.' });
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

  // 5b. Re-authenticate SYSTEM_ADMIN Password for High-Risk Actions (Delete, Backup Export/Import)
  app.post('/api/auth/verify-admin-password', authBruteForceGuard, requireAuth, requireRoles('SYSTEM_ADMIN'), async (req: AuthenticatedRequest, res: Response) => {
    const password = String(req.body?.password || '');
    if (!password) {
      return res.status(400).json({
        success: false,
        error: 'وارد کردن رمز ورود مدیر کل سیستم الزامی است.'
      });
    }

    const unameLower = req.auth!.username.trim().toLowerCase();
    const cred = store.getCredential(unameLower);
    if (!cred || cred.role !== 'SYSTEM_ADMIN') {
      return res.status(403).json({
        success: false,
        error: 'این عملیات منحصراً با احراز هویت مدیر کل سیستم مجاز است.'
      });
    }

    const isValid = await verifyPasswordAsync(password, cred.passwordHash);
    if (!isValid) {
      return res.status(401).json({
        success: false,
        error: 'رمز ورود مدیر کل سیستم نادرست است.'
      });
    }

    return res.status(200).json({
      success: true,
      verifiedAt: Date.now()
    });
  });

  // 6. Admin / Manager Password Reset (Strict Server-Side RBAC; auto-provisions missing credential rows for existing profiles)
  app.post('/api/auth/reset-password', requireAuth, requireRoles('SYSTEM_ADMIN', 'ORG_ADMIN', 'ORG_MANAGER'), async (req: AuthenticatedRequest, res: Response) => {
    const targetUserId = String(req.body?.targetUserId || '').trim();
    const targetUsername = String(req.body?.targetUsername || '').trim().toLowerCase();
    const newPassword = String(req.body?.newPassword || '');

    if ((!targetUserId && !targetUsername) || newPassword.length < 4) {
      return res.status(400).json({ success: false, error: 'مشخصات کاربر و رمز عبور معتبر (حداقل ۴ کاراکتر) الزامی است.' });
    }

    let targetCred = store.getCredentialByIdOrUsername(targetUserId, targetUsername);
    if (!targetCred) {
      // Fallback: look up profile in system_admin_users so seeded/imported users can be provisioned via password reset
      const kvUsers = store.getKvValue('system_admin_users');
      const matchedProfile = Array.isArray(kvUsers)
        ? kvUsers.find(
            (u: any) =>
              u &&
              ((targetUserId && String(u.id || '').trim() === targetUserId) ||
                (targetUsername && String(u.username || '').trim().toLowerCase() === targetUsername))
          )
        : undefined;
      if (!matchedProfile || !matchedProfile.username) {
        return res.status(404).json({ success: false, error: 'کاربر مورد نظر در سرور یافت نشد.' });
      }
      const matchedUnameLower = String(matchedProfile.username).trim().toLowerCase();
      if (isAccountTombstoned(matchedUnameLower, String(matchedProfile.id || ''))) {
        return res.status(403).json({ success: false, error: 'این حساب کاربری حذف شده و قابل فعال‌سازی نیست.' });
      }
      targetCred = {
        id: String(matchedProfile.id || `u_${Date.now()}`),
        username: String(matchedProfile.username).trim(),
        fullName: String(matchedProfile.fullName || matchedProfile.username).trim(),
        role: String(matchedProfile.role || 'ORG_USER'),
        orgId: String(matchedProfile.orgId || ''),
        isActive: matchedProfile.isActive !== false,
        passwordHash: '',
        mustChangePassword: true,
        updatedAt: Date.now()
      };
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

  // 6b. Audit Missing Server Credentials (Org-Scoped for Org Admins/Managers, Full for System Admin)
  app.get('/api/auth/credentials-status', requireAuth, requireRoles('SYSTEM_ADMIN', 'ORG_ADMIN', 'ORG_MANAGER'), (req: AuthenticatedRequest, res: Response) => {
    const actorRole = req.auth!.role;
    const actorOrgId = String(req.auth!.orgId || '').trim();
    const kvUsers = store.getKvValue('system_admin_users');
    const allUsers = Array.isArray(kvUsers) ? kvUsers : [];

    const missingUsers: Array<{ id: string; username: string; fullName: string; role: string; orgId: string }> = [];
    let provisionedCount = 0;

    for (const u of allUsers) {
      if (!u || !u.username || u.isActive === false) continue;
      const unameLower = String(u.username).trim().toLowerCase();
      if (isAccountTombstoned(unameLower, String(u.id || ''))) continue;
      const uOrgId = String(u.orgId || '').trim();
      if (actorRole !== 'SYSTEM_ADMIN' && (!actorOrgId || uOrgId !== actorOrgId)) continue;

      const existing = store.getCredential(unameLower);
      if (existing && existing.passwordHash) {
        provisionedCount++;
      } else {
        missingUsers.push({
          id: String(u.id || ''),
          username: String(u.username).trim(),
          fullName: String(u.fullName || u.username).trim(),
          role: String(u.role || 'ORG_USER'),
          orgId: uOrgId,
        });
      }
    }

    return res.status(200).json({
      success: true,
      provisionedCount,
      missingCount: missingUsers.length,
      missingUsers,
    });
  });

  // 6c. Provision Missing Server Credentials for Existing Profiles (SYSTEM_ADMIN Only; Explicit Password or Env Var)
  app.post('/api/auth/sync-missing-credentials', requireAuth, requireRoles('SYSTEM_ADMIN'), (req: AuthenticatedRequest, res: Response) => {
    const requestedPassword = String(req.body?.initialPassword || process.env.SEED_USERS_DEFAULT_PASSWORD || '').trim();
    if (requestedPassword.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'رمز عبور اولیه معتبر (حداقل ۶ کاراکتر) باید توسط مدیر کل ارسال یا در متغیر محیطی SEED_USERS_DEFAULT_PASSWORD تنظیم شود.'
      });
    }
    const mustChange = req.body?.forceMustChangePassword !== false;
    const kvUsers = store.getKvValue('system_admin_users');
    const allUsers = Array.isArray(kvUsers) ? kvUsers : [];
    const provisioned: string[] = [];

    for (const u of allUsers) {
      if (!u || !u.username || u.isActive === false) continue;
      const cleanUname = String(u.username).trim();
      const unameLower = cleanUname.toLowerCase();
      if (unameLower === 'admin' || isAccountTombstoned(unameLower, String(u.id || ''))) continue;
      if (store.getCredential(unameLower)) continue;

      store.upsertCredential({
        id: String(u.id || `u_${Date.now()}_${provisioned.length}`),
        username: cleanUname,
        fullName: String(u.fullName || cleanUname).trim(),
        role: String(u.role || 'ORG_USER'),
        orgId: String(u.orgId || '').trim(),
        isActive: true,
        passwordHash: hashPassword(requestedPassword),
        mustChangePassword: mustChange,
        updatedAt: Date.now(),
      });
      provisioned.push(cleanUname);
    }

    return res.status(200).json({
      success: true,
      provisionedCount: provisioned.length,
      provisionedUsernames: provisioned,
      mustChangePassword: mustChange,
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

    if (!username || !fullName || !securityCode || newPassword.length < 8) {
      return res.status(400).json({ success: false, error: 'تمامی فیلدها و رمز عبور جدید (حداقل ۸ کاراکتر) الزامی هستند.' });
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

            // Protect contract governance keys on full sync for non-SYSTEM_ADMIN callers
            const existingProjects = store.getKvValue('hamyar_projects');
            const actorOrgRecord = Array.isArray(existingOrgs)
              ? existingOrgs.find((o: any) => String(o?.id || '').trim() === String(actorOrgId || '').trim())
              : null;
            const actorOrgType = String(actorOrgRecord?.type || '').trim().toUpperCase();
            const {
              isEmployerActor,
              isOrgLeadership: isContractManager,
              isEmployerContractManager,
            } = resolveActorContractFlagsOnServer(actorRole, actorOrgType, actorUserRecord);

            if (actorRole !== 'ORG_ADMIN' && actorRole !== 'ORG_MANAGER') {
              if (existingUsers !== undefined) sanitizedData.system_admin_users = existingUsers;
            } else if (Array.isArray(sanitizedData.system_admin_users)) {
              if (Array.isArray(existingUsers)) {
                sanitizedData.system_admin_users = mergeOrgScopedUsers(actorOrgId, existingUsers, sanitizedData.system_admin_users);
              }
            }

            const { allowedProjectIds: fullSyncAllowedProjectIds, actorUserId: fullSyncActorUserId } =
              collectAllowedProjectIdsForActor(actorUsername, actorRole, actorOrgId);
            const fullSyncActorDisplayName =
              String(actorUserRecord?.fullName || actorUserRecord?.name || actorUsername || '').trim();

            // Merge hamyar_variations FIRST so estimates, project revisions, CBS nodes, contracts, revisions, and statements verify against authoritative frozen VOs
            const existingVariations = store.getKvValue('hamyar_variations');
            const existingCbsNodesBaseline = store.getKvValue('hamyar_cbs_nodes');
            const existingEstimatesBaseline = store.getKvValue('hamyar_estimates');
            let effectiveVariations: any[] = Array.isArray(existingVariations) ? existingVariations : [];
            if (existingVariations !== undefined || sanitizedData.hamyar_variations !== undefined) {
              sanitizedData.hamyar_variations = mergeNonAdminFinancialDocs(
                Array.isArray(existingVariations) ? existingVariations : [],
                Array.isArray(sanitizedData.hamyar_variations) ? sanitizedData.hamyar_variations : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                actorOrgId,
                actorOrgType,
                {
                  isVariationOrders: true,
                  allowedProjectIds: fullSyncAllowedProjectIds,
                  actorUserId: fullSyncActorUserId,
                  actorDisplayName: fullSyncActorDisplayName,
                  existingCbsNodes: Array.isArray(existingCbsNodesBaseline) ? existingCbsNodesBaseline : [],
                  existingEstimates: Array.isArray(existingEstimatesBaseline) ? existingEstimatesBaseline : [],
                }
              );
              effectiveVariations = sanitizedData.hamyar_variations;
            }

            let mergedProjectsFullSync: any[] = Array.isArray(existingProjects) ? existingProjects : [];
            if (existingProjects !== undefined || sanitizedData.hamyar_projects !== undefined) {
              sanitizedData.hamyar_projects = mergeNonAdminProjects(
                Array.isArray(existingProjects) ? existingProjects : [],
                Array.isArray(sanitizedData.hamyar_projects) ? sanitizedData.hamyar_projects : [],
                actorUsername,
                isEmployerContractManager,
                {
                  isEmployerActor,
                  actorOrgId,
                  allowedProjectIds: fullSyncAllowedProjectIds,
                  effectiveVariations,
                  existingCbsNodes: Array.isArray(existingCbsNodesBaseline) ? existingCbsNodesBaseline : [],
                }
              );
              mergedProjectsFullSync = sanitizedData.hamyar_projects;
            }
            const existingSysProjects = store.getKvValue('system_admin_projects');
            if (existingSysProjects !== undefined || sanitizedData.system_admin_projects !== undefined) {
              sanitizedData.system_admin_projects = mergeNonAdminSystemProjects(
                Array.isArray(existingSysProjects) ? existingSysProjects : [],
                Array.isArray(sanitizedData.system_admin_projects) ? sanitizedData.system_admin_projects : [],
                actorUsername,
                actorOrgId,
                isEmployerContractManager,
                mergedProjectsFullSync
              );
            }
            const existingAccess = store.getKvValue('system_admin_access');
            if (existingAccess !== undefined || sanitizedData.system_admin_access !== undefined) {
              sanitizedData.system_admin_access = mergeNonAdminSystemAccess(
                Array.isArray(existingAccess) ? existingAccess : [],
                Array.isArray(sanitizedData.system_admin_access) ? sanitizedData.system_admin_access : [],
                actorOrgId,
                actorUsername,
                isEmployerContractManager,
                Array.isArray(existingProjects) ? existingProjects : [],
                mergedProjectsFullSync
              );
            }
            const existingCbsNodes = existingCbsNodesBaseline;
            let effectiveCbsNodesFullSync: any[] = Array.isArray(existingCbsNodes) ? existingCbsNodes : [];
            if (existingCbsNodes !== undefined || sanitizedData.hamyar_cbs_nodes !== undefined) {
              sanitizedData.hamyar_cbs_nodes = mergeNonAdminCbsNodes(
                Array.isArray(existingCbsNodes) ? existingCbsNodes : [],
                Array.isArray(sanitizedData.hamyar_cbs_nodes) ? sanitizedData.hamyar_cbs_nodes : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                mergedProjectsFullSync,
                fullSyncAllowedProjectIds,
                actorOrgId,
                actorUsername,
                isEmployerContractManager,
                isEmployerActor,
                effectiveVariations
              );
              effectiveCbsNodesFullSync = sanitizedData.hamyar_cbs_nodes;
            }
            const existingCbsContracts = store.getKvValue('hamyar_cbs_contracts');
            if (existingCbsContracts !== undefined || sanitizedData.hamyar_cbs_contracts !== undefined) {
              sanitizedData.hamyar_cbs_contracts = mergeNonAdminCbsContracts(
                Array.isArray(existingCbsContracts) ? existingCbsContracts : [],
                Array.isArray(sanitizedData.hamyar_cbs_contracts) ? sanitizedData.hamyar_cbs_contracts : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                mergedProjectsFullSync,
                fullSyncAllowedProjectIds,
                actorOrgId,
                actorUsername,
                isEmployerContractManager,
                isEmployerActor,
                effectiveVariations,
                effectiveCbsNodesFullSync
              );
            }
            const existingCbsRevisions = store.getKvValue('hamyar_cbs_revisions');
            if (existingCbsRevisions !== undefined || sanitizedData.hamyar_cbs_revisions !== undefined) {
              sanitizedData.hamyar_cbs_revisions = mergeNonAdminCbsRevisions(
                Array.isArray(existingCbsRevisions) ? existingCbsRevisions : [],
                Array.isArray(sanitizedData.hamyar_cbs_revisions) ? sanitizedData.hamyar_cbs_revisions : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                mergedProjectsFullSync,
                fullSyncAllowedProjectIds,
                actorOrgId,
                actorUsername,
                isEmployerContractManager,
                isEmployerActor,
                effectiveVariations
              );
            }

            const existingChangeReqs = store.getKvValue('hamyar_contract_change_requests');
            if (existingChangeReqs !== undefined || sanitizedData.hamyar_contract_change_requests !== undefined) {
              sanitizedData.hamyar_contract_change_requests = mergeNonAdminContractChangeRequests(
                Array.isArray(existingChangeReqs) ? existingChangeReqs : [],
                Array.isArray(sanitizedData.hamyar_contract_change_requests) ? sanitizedData.hamyar_contract_change_requests : [],
                actorUsername,
                isEmployerContractManager
              );
            }
            const existingEstimates = store.getKvValue('hamyar_estimates');
            if (existingEstimates !== undefined || sanitizedData.hamyar_estimates !== undefined) {
              sanitizedData.hamyar_estimates = mergeNonAdminEstimates(
                Array.isArray(existingEstimates) ? existingEstimates : [],
                Array.isArray(sanitizedData.hamyar_estimates) ? sanitizedData.hamyar_estimates : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                isEmployerActor,
                effectiveVariations,
                fullSyncAllowedProjectIds
              );
            }
            const existingChangeAudits = store.getKvValue('hamyar_contract_change_audits');
            if (existingChangeAudits !== undefined || sanitizedData.hamyar_contract_change_audits !== undefined) {
              sanitizedData.hamyar_contract_change_audits = mergeNonAdminContractAudits(
                Array.isArray(existingChangeAudits) ? existingChangeAudits : [],
                Array.isArray(sanitizedData.hamyar_contract_change_audits) ? sanitizedData.hamyar_contract_change_audits : [],
                actorUsername
              );
            }
            const existingStatementsForMin = store.getKvValue('hamyar_statements');
            const existingCbsStatementsForMin = store.getKvValue('hamyar_cbs_statements');
            const existingMinutes = store.getKvValue('hamyar_minutes');
            const preExistingMinutesList: any[] = Array.isArray(existingMinutes) ? existingMinutes : [];
            const effectiveCbsNodesForMetre: any[] = Array.isArray(sanitizedData.hamyar_cbs_nodes)
              ? sanitizedData.hamyar_cbs_nodes
              : Array.isArray(existingCbsNodes)
                ? existingCbsNodes
                : [];
            let effectiveMinutesForMetre: any[] = preExistingMinutesList;
            if (existingMinutes !== undefined || sanitizedData.hamyar_minutes !== undefined) {
              sanitizedData.hamyar_minutes = mergeNonAdminMinutes(
                preExistingMinutesList,
                Array.isArray(sanitizedData.hamyar_minutes) ? sanitizedData.hamyar_minutes : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                Array.isArray(existingStatementsForMin) ? existingStatementsForMin : [],
                Array.isArray(existingCbsStatementsForMin) ? existingCbsStatementsForMin : [],
                actorOrgId,
                actorOrgType,
                fullSyncAllowedProjectIds
              );
              effectiveMinutesForMetre = sanitizedData.hamyar_minutes;
            }
            const existingMetres = store.getKvValue('hamyar_metres');
            if (existingMetres !== undefined || sanitizedData.hamyar_metres !== undefined) {
              sanitizedData.hamyar_metres = mergeNonAdminMetres(
                Array.isArray(existingMetres) ? existingMetres : [],
                Array.isArray(sanitizedData.hamyar_metres) ? sanitizedData.hamyar_metres : [],
                effectiveMinutesForMetre,
                Array.isArray(existingProjects) ? existingProjects : [],
                Array.isArray(existingStatementsForMin) ? existingStatementsForMin : [],
                Array.isArray(existingCbsStatementsForMin) ? existingCbsStatementsForMin : [],
                actorOrgId,
                actorOrgType,
                preExistingMinutesList,
                effectiveCbsNodesForMetre,
                fullSyncAllowedProjectIds
              );
            }
            const existingAdjustments = store.getKvValue('hamyar_adjustments');
            const existingFinanceJournalsForFin = store.getKvValue('hamyar_finance_journals');
            const effectiveMetresForStmt = Array.isArray(sanitizedData.hamyar_metres)
              ? sanitizedData.hamyar_metres
              : Array.isArray(existingMetres)
                ? existingMetres
                : [];
            const effectiveEstimatesForStmt = Array.isArray(sanitizedData.hamyar_estimates)
              ? sanitizedData.hamyar_estimates
              : Array.isArray(existingEstimates)
                ? existingEstimates
                : [];
            if (existingStatementsForMin !== undefined || sanitizedData.hamyar_statements !== undefined) {
              sanitizedData.hamyar_statements = mergeNonAdminFinancialDocs(
                Array.isArray(existingStatementsForMin) ? existingStatementsForMin : [],
                Array.isArray(sanitizedData.hamyar_statements) ? sanitizedData.hamyar_statements : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                actorOrgId,
                actorOrgType,
                {
                  isUnitPriceStatements: true,
                  existingAdjustments: Array.isArray(existingAdjustments) ? existingAdjustments : [],
                  existingMinutes: effectiveMinutesForMetre,
                  existingMetres: effectiveMetresForStmt,
                  existingEstimates: effectiveEstimatesForStmt,
                  existingVariations: effectiveVariations,
                  existingJournals: Array.isArray(existingFinanceJournalsForFin) ? existingFinanceJournalsForFin : [],
                  allowedProjectIds: fullSyncAllowedProjectIds,
                  actorUserId: fullSyncActorUserId,
                  actorDisplayName: fullSyncActorDisplayName,
                }
              );
            }
            if (existingCbsStatementsForMin !== undefined || sanitizedData.hamyar_cbs_statements !== undefined) {
              sanitizedData.hamyar_cbs_statements = mergeNonAdminFinancialDocs(
                Array.isArray(existingCbsStatementsForMin) ? existingCbsStatementsForMin : [],
                Array.isArray(sanitizedData.hamyar_cbs_statements) ? sanitizedData.hamyar_cbs_statements : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                actorOrgId,
                actorOrgType,
                {
                  isCbsStatements: true,
                  allowEmployerPaymentTracking: true,
                  existingAdjustments: Array.isArray(existingAdjustments) ? existingAdjustments : [],
                  existingMinutes: effectiveMinutesForMetre,
                  existingMetres: effectiveMetresForStmt,
                  existingCbsNodes: effectiveCbsNodesForMetre,
                  existingJournals: Array.isArray(existingFinanceJournalsForFin) ? existingFinanceJournalsForFin : [],
                  allowedProjectIds: fullSyncAllowedProjectIds,
                  actorUserId: fullSyncActorUserId,
                  actorDisplayName: fullSyncActorDisplayName,
                }
              );
            }
            if (existingAdjustments !== undefined || sanitizedData.hamyar_adjustments !== undefined) {
              const effectiveCbsStatementsForAdj = Array.isArray(sanitizedData.hamyar_cbs_statements)
                ? sanitizedData.hamyar_cbs_statements
                : Array.isArray(existingCbsStatementsForMin)
                  ? existingCbsStatementsForMin
                  : [];
              sanitizedData.hamyar_adjustments = mergeNonAdminFinancialDocs(
                Array.isArray(existingAdjustments) ? existingAdjustments : [],
                Array.isArray(sanitizedData.hamyar_adjustments) ? sanitizedData.hamyar_adjustments : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                actorOrgId,
                actorOrgType,
                {
                  isUnitPriceAdjustments: true,
                  allowEmployerPaymentTracking: true,
                  existingCbsStatements: effectiveCbsStatementsForAdj,
                  existingCbsNodes: effectiveCbsNodesForMetre,
                  allowedProjectIds: fullSyncAllowedProjectIds,
                  actorUserId: fullSyncActorUserId,
                  actorDisplayName: fullSyncActorDisplayName,
                }
              );
            }
            const existingFinanceBonds = store.getKvValue('hamyar_finance_bonds');
            if (existingFinanceBonds !== undefined || sanitizedData.hamyar_finance_bonds !== undefined) {
              sanitizedData.hamyar_finance_bonds = mergeNonAdminFinanceLedgerDocs(
                Array.isArray(existingFinanceBonds) ? existingFinanceBonds : [],
                Array.isArray(sanitizedData.hamyar_finance_bonds) ? sanitizedData.hamyar_finance_bonds : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                actorOrgType,
                'BONDS'
              );
            }
            const existingFinanceTax = store.getKvValue('hamyar_finance_tax_records');
            if (existingFinanceTax !== undefined || sanitizedData.hamyar_finance_tax_records !== undefined) {
              sanitizedData.hamyar_finance_tax_records = mergeNonAdminFinanceLedgerDocs(
                Array.isArray(existingFinanceTax) ? existingFinanceTax : [],
                Array.isArray(sanitizedData.hamyar_finance_tax_records) ? sanitizedData.hamyar_finance_tax_records : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                actorOrgType,
                'TAX'
              );
            }
            const existingFinanceJournals = store.getKvValue('hamyar_finance_journals');
            if (existingFinanceJournals !== undefined || sanitizedData.hamyar_finance_journals !== undefined) {
              sanitizedData.hamyar_finance_journals = mergeNonAdminFinanceLedgerDocs(
                Array.isArray(existingFinanceJournals) ? existingFinanceJournals : [],
                Array.isArray(sanitizedData.hamyar_finance_journals) ? sanitizedData.hamyar_finance_journals : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                actorOrgType,
                'JOURNALS'
              );
            }
            const existingFinanceExpenses = store.getKvValue('hamyar_finance_expenses');
            if (existingFinanceExpenses !== undefined || sanitizedData.hamyar_finance_expenses !== undefined) {
              sanitizedData.hamyar_finance_expenses = mergeNonAdminFinanceLedgerDocs(
                Array.isArray(existingFinanceExpenses) ? existingFinanceExpenses : [],
                Array.isArray(sanitizedData.hamyar_finance_expenses) ? sanitizedData.hamyar_finance_expenses : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                actorOrgType,
                'EXPENSES'
              );
            }
            const materialSyncPairs: Array<{ key: string; kind: 'MRS' | 'MIV' | 'MRV' | 'STOCKTAKING' }> = [
              { key: 'hamyar_mrs', kind: 'MRS' },
              { key: 'hamyar_mivs', kind: 'MIV' },
              { key: 'hamyar_mrvs', kind: 'MRV' },
              { key: 'hamyar_stocktaking', kind: 'STOCKTAKING' },
            ];
            for (const pair of materialSyncPairs) {
              const existingMat = store.getKvValue(pair.key);
              if (existingMat !== undefined || sanitizedData[pair.key] !== undefined) {
                sanitizedData[pair.key] = mergeNonAdminMaterialsDocs(
                  Array.isArray(existingMat) ? existingMat : [],
                  Array.isArray(sanitizedData[pair.key]) ? sanitizedData[pair.key] : [],
                  Array.isArray(existingProjects) ? existingProjects : [],
                  actorOrgId,
                  actorOrgType,
                  pair.kind
                );
              }
            }
            const existingMatCatalog = store.getKvValue('hamyar_material_catalog');
            if (existingMatCatalog !== undefined || sanitizedData.hamyar_material_catalog !== undefined) {
              sanitizedData.hamyar_material_catalog = mergeNonAdminMaterialCatalog(
                Array.isArray(existingMatCatalog) ? existingMatCatalog : [],
                Array.isArray(sanitizedData.hamyar_material_catalog) ? sanitizedData.hamyar_material_catalog : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                actorOrgType
              );
            }
            const existingPermits = store.getKvValue('hamyar_permits');
            if (existingPermits !== undefined || sanitizedData.hamyar_permits !== undefined) {
              const existingHsePermitsSync = store.getKvValue('hamyar_hse_work_permits');
              sanitizedData.hamyar_permits = mergeNonAdminWorkPermits(
                Array.isArray(existingPermits) ? existingPermits : [],
                Array.isArray(sanitizedData.hamyar_permits) ? sanitizedData.hamyar_permits : [],
                Array.isArray(existingProjects) ? existingProjects : [],
                actorOrgId,
                actorOrgType,
                {
                  allowedProjectIds: fullSyncAllowedProjectIds,
                  actorUserRecord,
                  isContractManager,
                  existingHsePermits: Array.isArray(existingHsePermitsSync) ? existingHsePermitsSync : [],
                }
              );
            }
            const existingPermitChecklists = store.getKvValue('hamyar_permit_consultant_checklists');
            if (
              existingPermitChecklists !== undefined ||
              sanitizedData.hamyar_permit_consultant_checklists !== undefined
            ) {
              sanitizedData.hamyar_permit_consultant_checklists = mergeNonAdminPermitChecklists(
                Array.isArray(existingPermitChecklists) ? existingPermitChecklists : [],
                Array.isArray(sanitizedData.hamyar_permit_consultant_checklists)
                  ? sanitizedData.hamyar_permit_consultant_checklists
                  : [],
                actorOrgType
              );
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

            // Pre-compute actor org & merge hamyar_variations FIRST on delta-sync so estimates, project revisions, CBS nodes, and statements verify against authoritative frozen VOs
            const existingProjectsBaselineDelta = store.getKvValue('hamyar_projects');
            const existingOrgsDelta = store.getKvValue('system_admin_organizations');
            const actorOrgRecDelta = Array.isArray(existingOrgsDelta)
              ? existingOrgsDelta.find((o: any) => String(o?.id || '').trim() === String(actorOrgId || '').trim())
              : null;
            const actorOrgTypeDelta = String(actorOrgRecDelta?.type || '').trim().toUpperCase();
            const {
              isEmployerActor: isEmployerActorDelta,
              isOrgLeadership: isContractManager,
              isEmployerContractManager: isEmployerContractManagerDelta,
            } = resolveActorContractFlagsOnServer(actorRole, actorOrgTypeDelta, actorUserRecord);

            if (actorRole !== 'ORG_ADMIN' && actorRole !== 'ORG_MANAGER') {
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

            const { allowedProjectIds: deltaAllowedProjectIdsTop, actorUserId: deltaActorUserIdTop } =
              collectAllowedProjectIdsForActor(actorUsername, actorRole, actorOrgId);
            const deltaActorRecTop = actorUserRecord;
            const deltaActorDisplayNameTop = String(
              deltaActorRecTop?.fullName || deltaActorRecTop?.name || actorUsername || ''
            ).trim();

            const existingVariationsDelta = store.getKvValue('hamyar_variations');
            const existingCbsNodesBaselineDelta = store.getKvValue('hamyar_cbs_nodes');
            const existingEstimatesBaselineDelta = store.getKvValue('hamyar_estimates');
            let effectiveVariationsDelta: any[] = Array.isArray(existingVariationsDelta) ? existingVariationsDelta : [];
            if (normalizedChanges.hamyar_variations) {
              if (normalizedChanges.hamyar_variations.deleted) {
                delete normalizedChanges.hamyar_variations;
              } else if (Array.isArray(normalizedChanges.hamyar_variations.value)) {
                normalizedChanges.hamyar_variations.value = mergeNonAdminFinancialDocs(
                  Array.isArray(existingVariationsDelta) ? existingVariationsDelta : [],
                  normalizedChanges.hamyar_variations.value,
                  Array.isArray(existingProjectsBaselineDelta) ? existingProjectsBaselineDelta : [],
                  actorOrgId,
                  actorOrgTypeDelta,
                  {
                    isVariationOrders: true,
                    allowedProjectIds: deltaAllowedProjectIdsTop,
                    actorUserId: deltaActorUserIdTop,
                    actorDisplayName: deltaActorDisplayNameTop,
                    existingCbsNodes: Array.isArray(existingCbsNodesBaselineDelta) ? existingCbsNodesBaselineDelta : [],
                    existingEstimates: Array.isArray(existingEstimatesBaselineDelta) ? existingEstimatesBaselineDelta : [],
                  }
                );
                effectiveVariationsDelta = normalizedChanges.hamyar_variations.value;
              }
            }

            // Protect contract governance keys on delta-sync for non-SYSTEM_ADMIN callers
            let mergedProjectsDelta: any[] = Array.isArray(existingProjectsBaselineDelta)
              ? existingProjectsBaselineDelta
              : [];
            if (normalizedChanges.hamyar_projects) {
              if (normalizedChanges.hamyar_projects.deleted) {
                delete normalizedChanges.hamyar_projects;
              } else if (Array.isArray(normalizedChanges.hamyar_projects.value)) {
                normalizedChanges.hamyar_projects.value = mergeNonAdminProjects(
                  Array.isArray(existingProjectsBaselineDelta) ? existingProjectsBaselineDelta : [],
                  normalizedChanges.hamyar_projects.value,
                  actorUsername,
                  isEmployerContractManagerDelta,
                  {
                    isEmployerActor: isEmployerActorDelta,
                    actorOrgId,
                    allowedProjectIds: deltaAllowedProjectIdsTop,
                    effectiveVariations: effectiveVariationsDelta,
                    existingCbsNodes: Array.isArray(existingCbsNodesBaselineDelta) ? existingCbsNodesBaselineDelta : [],
                  }
                );
                mergedProjectsDelta = normalizedChanges.hamyar_projects.value;
              }
            }
            if (normalizedChanges.system_admin_projects) {
              if (normalizedChanges.system_admin_projects.deleted) {
                delete normalizedChanges.system_admin_projects;
              } else if (Array.isArray(normalizedChanges.system_admin_projects.value)) {
                const existingSysProjects = store.getKvValue('system_admin_projects');
                normalizedChanges.system_admin_projects.value = mergeNonAdminSystemProjects(
                  Array.isArray(existingSysProjects) ? existingSysProjects : [],
                  normalizedChanges.system_admin_projects.value,
                  actorUsername,
                  actorOrgId,
                  isEmployerContractManagerDelta,
                  mergedProjectsDelta
                );
              }
            }
            if (normalizedChanges.system_admin_access) {
              if (normalizedChanges.system_admin_access.deleted || !isEmployerContractManagerDelta) {
                delete normalizedChanges.system_admin_access;
              } else if (Array.isArray(normalizedChanges.system_admin_access.value)) {
                const existingAccessDelta = store.getKvValue('system_admin_access');
                normalizedChanges.system_admin_access.value = mergeNonAdminSystemAccess(
                  Array.isArray(existingAccessDelta) ? existingAccessDelta : [],
                  normalizedChanges.system_admin_access.value,
                  actorOrgId,
                  actorUsername,
                  isEmployerContractManagerDelta,
                  Array.isArray(existingProjectsBaselineDelta) ? existingProjectsBaselineDelta : [],
                  mergedProjectsDelta
                );
              }
            }
            let effectiveCbsNodesDelta: any[] = Array.isArray(existingCbsNodesBaselineDelta)
              ? existingCbsNodesBaselineDelta
              : [];
            if (normalizedChanges.hamyar_cbs_nodes) {
              if (normalizedChanges.hamyar_cbs_nodes.deleted) {
                delete normalizedChanges.hamyar_cbs_nodes;
              } else if (Array.isArray(normalizedChanges.hamyar_cbs_nodes.value)) {
                normalizedChanges.hamyar_cbs_nodes.value = mergeNonAdminCbsNodes(
                  Array.isArray(existingCbsNodesBaselineDelta) ? existingCbsNodesBaselineDelta : [],
                  normalizedChanges.hamyar_cbs_nodes.value,
                  Array.isArray(existingProjectsBaselineDelta) ? existingProjectsBaselineDelta : [],
                  mergedProjectsDelta,
                  deltaAllowedProjectIdsTop,
                  actorOrgId,
                  actorUsername,
                  isEmployerContractManagerDelta,
                  isEmployerActorDelta,
                  effectiveVariationsDelta
                );
                effectiveCbsNodesDelta = normalizedChanges.hamyar_cbs_nodes.value;
              }
            }
            if (normalizedChanges.hamyar_cbs_contracts) {
              if (normalizedChanges.hamyar_cbs_contracts.deleted) {
                delete normalizedChanges.hamyar_cbs_contracts;
              } else if (Array.isArray(normalizedChanges.hamyar_cbs_contracts.value)) {
                const existingCbsContractsDelta = store.getKvValue('hamyar_cbs_contracts');
                normalizedChanges.hamyar_cbs_contracts.value = mergeNonAdminCbsContracts(
                  Array.isArray(existingCbsContractsDelta) ? existingCbsContractsDelta : [],
                  normalizedChanges.hamyar_cbs_contracts.value,
                  Array.isArray(existingProjectsBaselineDelta) ? existingProjectsBaselineDelta : [],
                  mergedProjectsDelta,
                  deltaAllowedProjectIdsTop,
                  actorOrgId,
                  actorUsername,
                  isEmployerContractManagerDelta,
                  isEmployerActorDelta,
                  effectiveVariationsDelta,
                  effectiveCbsNodesDelta
                );
              }
            }
            if (normalizedChanges.hamyar_cbs_revisions) {
              if (normalizedChanges.hamyar_cbs_revisions.deleted) {
                delete normalizedChanges.hamyar_cbs_revisions;
              } else if (Array.isArray(normalizedChanges.hamyar_cbs_revisions.value)) {
                const existingCbsRevsDelta = store.getKvValue('hamyar_cbs_revisions');
                normalizedChanges.hamyar_cbs_revisions.value = mergeNonAdminCbsRevisions(
                  Array.isArray(existingCbsRevsDelta) ? existingCbsRevsDelta : [],
                  normalizedChanges.hamyar_cbs_revisions.value,
                  Array.isArray(existingProjectsBaselineDelta) ? existingProjectsBaselineDelta : [],
                  mergedProjectsDelta,
                  deltaAllowedProjectIdsTop,
                  actorOrgId,
                  actorUsername,
                  isEmployerContractManagerDelta,
                  isEmployerActorDelta,
                  effectiveVariationsDelta
                );
              }
            }
            if (normalizedChanges.hamyar_contract_change_requests) {
              if (normalizedChanges.hamyar_contract_change_requests.deleted) {
                delete normalizedChanges.hamyar_contract_change_requests;
              } else if (Array.isArray(normalizedChanges.hamyar_contract_change_requests.value)) {
                const existingReqs = store.getKvValue('hamyar_contract_change_requests');
                normalizedChanges.hamyar_contract_change_requests.value = mergeNonAdminContractChangeRequests(
                  Array.isArray(existingReqs) ? existingReqs : [],
                  normalizedChanges.hamyar_contract_change_requests.value,
                  actorUsername,
                  isEmployerContractManagerDelta
                );
              }
            }
            if (normalizedChanges.hamyar_estimates) {
              if (normalizedChanges.hamyar_estimates.deleted) {
                delete normalizedChanges.hamyar_estimates;
              } else if (Array.isArray(normalizedChanges.hamyar_estimates.value)) {
                const existingEstimates = store.getKvValue('hamyar_estimates');
                normalizedChanges.hamyar_estimates.value = mergeNonAdminEstimates(
                  Array.isArray(existingEstimates) ? existingEstimates : [],
                  normalizedChanges.hamyar_estimates.value,
                  Array.isArray(existingProjectsBaselineDelta) ? existingProjectsBaselineDelta : [],
                  isEmployerActorDelta,
                  effectiveVariationsDelta,
                  deltaAllowedProjectIdsTop
                );
              }
            }
            if (normalizedChanges.hamyar_contract_change_audits) {
              if (normalizedChanges.hamyar_contract_change_audits.deleted) {
                delete normalizedChanges.hamyar_contract_change_audits;
              } else if (Array.isArray(normalizedChanges.hamyar_contract_change_audits.value)) {
                const existingAudits = store.getKvValue('hamyar_contract_change_audits');
                normalizedChanges.hamyar_contract_change_audits.value = mergeNonAdminContractAudits(
                  Array.isArray(existingAudits) ? existingAudits : [],
                  normalizedChanges.hamyar_contract_change_audits.value,
                  actorUsername
                );
              }
            }
            if (normalizedChanges.hamyar_minutes || normalizedChanges.hamyar_metres) {
              const existingProjectsForMin = store.getKvValue('hamyar_projects');
              const existingStatementsForMin = store.getKvValue('hamyar_statements');
              const existingCbsStatementsForMin = store.getKvValue('hamyar_cbs_statements');
              const existingMinutes = store.getKvValue('hamyar_minutes');
              const preExistingMinutesDelta: any[] = Array.isArray(existingMinutes) ? existingMinutes : [];
              const existingCbsNodesForDelta = Array.isArray(normalizedChanges.hamyar_cbs_nodes?.value)
                ? normalizedChanges.hamyar_cbs_nodes.value
                : store.getKvValue('hamyar_cbs_nodes');
              let effectiveMinutesForMetre: any[] = preExistingMinutesDelta;

              if (normalizedChanges.hamyar_minutes) {
                if (normalizedChanges.hamyar_minutes.deleted) {
                  delete normalizedChanges.hamyar_minutes;
                } else if (Array.isArray(normalizedChanges.hamyar_minutes.value)) {
                  normalizedChanges.hamyar_minutes.value = mergeNonAdminMinutes(
                    preExistingMinutesDelta,
                    normalizedChanges.hamyar_minutes.value,
                    Array.isArray(existingProjectsForMin) ? existingProjectsForMin : [],
                    Array.isArray(existingStatementsForMin) ? existingStatementsForMin : [],
                    Array.isArray(existingCbsStatementsForMin) ? existingCbsStatementsForMin : [],
                    actorOrgId,
                    actorOrgTypeDelta,
                    deltaAllowedProjectIdsTop
                  );
                  effectiveMinutesForMetre = normalizedChanges.hamyar_minutes.value;
                }
              }

              if (normalizedChanges.hamyar_metres) {
                if (normalizedChanges.hamyar_metres.deleted) {
                  delete normalizedChanges.hamyar_metres;
                } else if (Array.isArray(normalizedChanges.hamyar_metres.value)) {
                  const existingMetres = store.getKvValue('hamyar_metres');
                  normalizedChanges.hamyar_metres.value = mergeNonAdminMetres(
                    Array.isArray(existingMetres) ? existingMetres : [],
                    normalizedChanges.hamyar_metres.value,
                    effectiveMinutesForMetre,
                    Array.isArray(existingProjectsForMin) ? existingProjectsForMin : [],
                    Array.isArray(existingStatementsForMin) ? existingStatementsForMin : [],
                    Array.isArray(existingCbsStatementsForMin) ? existingCbsStatementsForMin : [],
                    actorOrgId,
                    actorOrgTypeDelta,
                    preExistingMinutesDelta,
                    Array.isArray(existingCbsNodesForDelta) ? existingCbsNodesForDelta : [],
                    deltaAllowedProjectIdsTop
                  );
                }
              }
            }

            if (
              normalizedChanges.hamyar_statements ||
              normalizedChanges.hamyar_cbs_statements ||
              normalizedChanges.hamyar_adjustments ||
              normalizedChanges.hamyar_finance_bonds ||
              normalizedChanges.hamyar_finance_tax_records ||
              normalizedChanges.hamyar_finance_journals ||
              normalizedChanges.hamyar_finance_expenses
            ) {
              const existingProjectsForFin = Array.isArray(normalizedChanges.hamyar_projects?.value)
                ? normalizedChanges.hamyar_projects.value
                : existingProjectsBaselineDelta;
              const actorOrgTypeForFin = actorOrgTypeDelta;
              const finKeys = [
                'hamyar_statements',
                'hamyar_cbs_statements',
                'hamyar_adjustments',
              ] as const;

              const needsStmtContext = Boolean(
                normalizedChanges.hamyar_statements || normalizedChanges.hamyar_cbs_statements
              );
              const existingAdjustmentsForFin = needsStmtContext
                ? store.getKvValue('hamyar_adjustments')
                : undefined;
              const existingMinutesForFin = needsStmtContext
                ? Array.isArray(normalizedChanges.hamyar_minutes?.value)
                  ? normalizedChanges.hamyar_minutes.value
                  : store.getKvValue('hamyar_minutes')
                : undefined;
              const existingMetresForFin = needsStmtContext
                ? Array.isArray(normalizedChanges.hamyar_metres?.value)
                  ? normalizedChanges.hamyar_metres.value
                  : store.getKvValue('hamyar_metres')
                : undefined;
              const existingEstimatesForFin = normalizedChanges.hamyar_statements
                ? Array.isArray(normalizedChanges.hamyar_estimates?.value)
                  ? normalizedChanges.hamyar_estimates.value
                  : store.getKvValue('hamyar_estimates')
                : undefined;
              const existingCbsNodesForFin =
                normalizedChanges.hamyar_cbs_statements || normalizedChanges.hamyar_adjustments
                  ? Array.isArray(normalizedChanges.hamyar_cbs_nodes?.value)
                    ? normalizedChanges.hamyar_cbs_nodes.value
                    : store.getKvValue('hamyar_cbs_nodes')
                  : undefined;
              const existingCbsStatementsBaselineForAdj = normalizedChanges.hamyar_adjustments
                ? store.getKvValue('hamyar_cbs_statements')
                : undefined;
              const existingJournalsForFin = needsStmtContext
                ? store.getKvValue('hamyar_finance_journals')
                : undefined;

              for (const finKey of finKeys) {
                if (!normalizedChanges[finKey]) continue;
                if (normalizedChanges[finKey].deleted) {
                  delete normalizedChanges[finKey];
                } else if (Array.isArray(normalizedChanges[finKey].value)) {
                  const existingFinDocs = store.getKvValue(finKey);
                  normalizedChanges[finKey].value = mergeNonAdminFinancialDocs(
                    Array.isArray(existingFinDocs) ? existingFinDocs : [],
                    normalizedChanges[finKey].value,
                    Array.isArray(existingProjectsForFin) ? existingProjectsForFin : [],
                    actorOrgId,
                    actorOrgTypeForFin,
                    finKey === 'hamyar_statements'
                      ? {
                          isUnitPriceStatements: true,
                          allowEmployerPaymentTracking: true,
                          existingAdjustments: Array.isArray(existingAdjustmentsForFin)
                            ? existingAdjustmentsForFin
                            : [],
                          existingMinutes: Array.isArray(existingMinutesForFin)
                            ? existingMinutesForFin
                            : [],
                          existingMetres: Array.isArray(existingMetresForFin)
                            ? existingMetresForFin
                            : [],
                          existingEstimates: Array.isArray(existingEstimatesForFin)
                            ? existingEstimatesForFin
                            : [],
                          existingVariations: effectiveVariationsDelta,
                          existingJournals: Array.isArray(existingJournalsForFin)
                            ? existingJournalsForFin
                            : [],
                          allowedProjectIds: deltaAllowedProjectIdsTop,
                          actorUserId: deltaActorUserIdTop,
                          actorDisplayName: deltaActorDisplayNameTop,
                        }
                      : finKey === 'hamyar_cbs_statements'
                        ? {
                            isCbsStatements: true,
                            allowEmployerPaymentTracking: true,
                            existingAdjustments: Array.isArray(existingAdjustmentsForFin)
                              ? existingAdjustmentsForFin
                              : [],
                            existingMinutes: Array.isArray(existingMinutesForFin)
                              ? existingMinutesForFin
                              : [],
                            existingMetres: Array.isArray(existingMetresForFin)
                              ? existingMetresForFin
                              : [],
                            existingCbsNodes: Array.isArray(existingCbsNodesForFin)
                              ? existingCbsNodesForFin
                              : [],
                            existingJournals: Array.isArray(existingJournalsForFin)
                              ? existingJournalsForFin
                              : [],
                            allowedProjectIds: deltaAllowedProjectIdsTop,
                            actorUserId: deltaActorUserIdTop,
                            actorDisplayName: deltaActorDisplayNameTop,
                          }
                        : {
                            isUnitPriceAdjustments: finKey === 'hamyar_adjustments',
                            allowEmployerPaymentTracking: true,
                            existingCbsStatements:
                              finKey === 'hamyar_adjustments'
                                ? Array.isArray(normalizedChanges.hamyar_cbs_statements?.value)
                                  ? normalizedChanges.hamyar_cbs_statements.value
                                  : Array.isArray(existingCbsStatementsBaselineForAdj)
                                    ? existingCbsStatementsBaselineForAdj
                                    : []
                                : undefined,
                            existingCbsNodes:
                              finKey === 'hamyar_adjustments' && Array.isArray(existingCbsNodesForFin)
                                ? existingCbsNodesForFin
                                : undefined,
                            allowedProjectIds: deltaAllowedProjectIdsTop,
                            actorUserId: deltaActorUserIdTop,
                            actorDisplayName: deltaActorDisplayNameTop,
                          }
                  );
                }
              }

              if (normalizedChanges.hamyar_finance_bonds) {
                if (normalizedChanges.hamyar_finance_bonds.deleted) {
                  delete normalizedChanges.hamyar_finance_bonds;
                } else if (Array.isArray(normalizedChanges.hamyar_finance_bonds.value)) {
                  const existingBonds = store.getKvValue('hamyar_finance_bonds');
                  normalizedChanges.hamyar_finance_bonds.value = mergeNonAdminFinanceLedgerDocs(
                    Array.isArray(existingBonds) ? existingBonds : [],
                    normalizedChanges.hamyar_finance_bonds.value,
                    Array.isArray(existingProjectsForFin) ? existingProjectsForFin : [],
                    actorOrgTypeForFin,
                    'BONDS'
                  );
                }
              }

              if (normalizedChanges.hamyar_finance_tax_records) {
                if (normalizedChanges.hamyar_finance_tax_records.deleted) {
                  delete normalizedChanges.hamyar_finance_tax_records;
                } else if (Array.isArray(normalizedChanges.hamyar_finance_tax_records.value)) {
                  const existingTax = store.getKvValue('hamyar_finance_tax_records');
                  normalizedChanges.hamyar_finance_tax_records.value = mergeNonAdminFinanceLedgerDocs(
                    Array.isArray(existingTax) ? existingTax : [],
                    normalizedChanges.hamyar_finance_tax_records.value,
                    Array.isArray(existingProjectsForFin) ? existingProjectsForFin : [],
                    actorOrgTypeForFin,
                    'TAX'
                  );
                }
              }

              if (normalizedChanges.hamyar_finance_journals) {
                if (normalizedChanges.hamyar_finance_journals.deleted) {
                  delete normalizedChanges.hamyar_finance_journals;
                } else if (Array.isArray(normalizedChanges.hamyar_finance_journals.value)) {
                  const existingJournals = store.getKvValue('hamyar_finance_journals');
                  normalizedChanges.hamyar_finance_journals.value = mergeNonAdminFinanceLedgerDocs(
                    Array.isArray(existingJournals) ? existingJournals : [],
                    normalizedChanges.hamyar_finance_journals.value,
                    Array.isArray(existingProjectsForFin) ? existingProjectsForFin : [],
                    actorOrgTypeForFin,
                    'JOURNALS'
                  );
                }
              }

              if (normalizedChanges.hamyar_finance_expenses) {
                if (normalizedChanges.hamyar_finance_expenses.deleted) {
                  delete normalizedChanges.hamyar_finance_expenses;
                } else if (Array.isArray(normalizedChanges.hamyar_finance_expenses.value)) {
                  const existingExpenses = store.getKvValue('hamyar_finance_expenses');
                  normalizedChanges.hamyar_finance_expenses.value = mergeNonAdminFinanceLedgerDocs(
                    Array.isArray(existingExpenses) ? existingExpenses : [],
                    normalizedChanges.hamyar_finance_expenses.value,
                    Array.isArray(existingProjectsForFin) ? existingProjectsForFin : [],
                    actorOrgTypeForFin,
                    'EXPENSES'
                  );
                }
              }
            }

            const deltaMaterialPairs: Array<{ key: string; kind: 'MRS' | 'MIV' | 'MRV' | 'STOCKTAKING' }> = [
              { key: 'hamyar_mrs', kind: 'MRS' },
              { key: 'hamyar_mivs', kind: 'MIV' },
              { key: 'hamyar_mrvs', kind: 'MRV' },
              { key: 'hamyar_stocktaking', kind: 'STOCKTAKING' },
            ];
            for (const pair of deltaMaterialPairs) {
              if (!normalizedChanges[pair.key]) continue;
              if (normalizedChanges[pair.key].deleted) {
                delete normalizedChanges[pair.key];
              } else if (Array.isArray(normalizedChanges[pair.key].value)) {
                const existingMatDelta = store.getKvValue(pair.key);
                normalizedChanges[pair.key].value = mergeNonAdminMaterialsDocs(
                  Array.isArray(existingMatDelta) ? existingMatDelta : [],
                  normalizedChanges[pair.key].value,
                  Array.isArray(existingProjectsBaselineDelta) ? existingProjectsBaselineDelta : [],
                  actorOrgId,
                  actorOrgTypeDelta,
                  pair.kind
                );
              }
            }
            if (normalizedChanges.hamyar_material_catalog) {
              if (normalizedChanges.hamyar_material_catalog.deleted) {
                delete normalizedChanges.hamyar_material_catalog;
              } else if (Array.isArray(normalizedChanges.hamyar_material_catalog.value)) {
                const existingCatalogDelta = store.getKvValue('hamyar_material_catalog');
                normalizedChanges.hamyar_material_catalog.value = mergeNonAdminMaterialCatalog(
                  Array.isArray(existingCatalogDelta) ? existingCatalogDelta : [],
                  normalizedChanges.hamyar_material_catalog.value,
                  Array.isArray(existingProjectsBaselineDelta) ? existingProjectsBaselineDelta : [],
                  actorOrgTypeDelta
                );
              }
            }
            if (normalizedChanges.hamyar_permits) {
              if (normalizedChanges.hamyar_permits.deleted) {
                delete normalizedChanges.hamyar_permits;
              } else if (Array.isArray(normalizedChanges.hamyar_permits.value)) {
                const existingPermitsDelta = store.getKvValue('hamyar_permits');
                const existingHsePermitsDelta = store.getKvValue('hamyar_hse_work_permits');
                normalizedChanges.hamyar_permits.value = mergeNonAdminWorkPermits(
                  Array.isArray(existingPermitsDelta) ? existingPermitsDelta : [],
                  normalizedChanges.hamyar_permits.value,
                  Array.isArray(existingProjectsBaselineDelta) ? existingProjectsBaselineDelta : [],
                  actorOrgId,
                  actorOrgTypeDelta,
                  {
                    allowedProjectIds: deltaAllowedProjectIdsTop,
                    actorUserRecord: deltaActorRecTop,
                    isContractManager,
                    existingHsePermits: Array.isArray(existingHsePermitsDelta) ? existingHsePermitsDelta : [],
                  }
                );
              }
            }
            if (normalizedChanges.hamyar_permit_consultant_checklists) {
              if (normalizedChanges.hamyar_permit_consultant_checklists.deleted) {
                delete normalizedChanges.hamyar_permit_consultant_checklists;
              } else if (Array.isArray(normalizedChanges.hamyar_permit_consultant_checklists.value)) {
                const existingChecklistsDelta = store.getKvValue('hamyar_permit_consultant_checklists');
                normalizedChanges.hamyar_permit_consultant_checklists.value = mergeNonAdminPermitChecklists(
                  Array.isArray(existingChecklistsDelta) ? existingChecklistsDelta : [],
                  normalizedChanges.hamyar_permit_consultant_checklists.value,
                  actorOrgTypeDelta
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

    const newNotifs = store.getNotificationsForUser(userId, unameLower, Number(lastNotifTime) || 0, req.auth!.role);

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
      'system_admin_access',
      'system_admin_projects',
      'hamyar_projects',
      'hamyar_contract_change_requests',
      'hamyar_contract_change_audits',
    ]);

    // Guarded financial/technical keys must always flow through /api/database/delta-sync or /api/database/sync
    // so server-side RBAC, custody, immutability, and snapshot recomputation guards are never bypassed or raced.
    const serverGuardedWorkflowKeys = new Set([
      'hamyar_estimates',
      'hamyar_minutes',
      'hamyar_metres',
      'hamyar_statements',
      'hamyar_cbs_statements',
      'hamyar_variations',
      'hamyar_adjustments',
      'hamyar_mrs',
      'hamyar_mivs',
      'hamyar_mrvs',
      'hamyar_stocktaking',
      'hamyar_material_catalog',
      'hamyar_permits',
      'hamyar_permit_consultant_checklists',
      'hamyar_finance_bonds',
      'hamyar_finance_tax_records',
      'hamyar_finance_journals',
      'hamyar_finance_expenses',
    ]);

    const docKeyStr = String(documentKey || '');
    const allowDocWrite =
      Boolean(docKeyStr && documentData !== undefined) &&
      !serverGuardedWorkflowKeys.has(docKeyStr) &&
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

  // Protected Database Backup Retrieve Endpoint (Requires Auth, Project-Scoped for Non-Admins, Zero Plaintext Credentials)
  app.get('/api/database/backup', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const mode = String(req.query?.mode || '').toLowerCase();
      const isSystemAdmin = req.auth!.role === 'SYSTEM_ADMIN';
      if (mode === 'full' && !isSystemAdmin) {
        return res.status(403).json({
          success: false,
          error: 'دریافت بکاپ کامل سیستمی فقط برای مدیر کل سیستم مجاز است.'
        });
      }

      if (!isSystemAdmin) {
        const scoped = buildProjectScopedBackupSnapshot(
          req.auth!.username,
          req.auth!.role,
          req.auth!.orgId
        );
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        if (scoped.keysCount === 0) {
          return res.status(200).json({
            success: true,
            empty: true,
            keysCount: 0,
            kvRevision: scoped.kvRevision,
            wipeEpoch: scoped.wipeEpoch,
            data: {}
          });
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.send(scoped.rawJson);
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
              server: { middlewareMode: true, hmr: false, allowedHosts: true },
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

        // Wait cleanly for Vite middleware on real browser requests so dist chunks are never mixed with dev middleware
        if (!viteInstance) {
          await Promise.race([
            startViteInBackground(),
            new Promise((resolve) => setTimeout(resolve, 30000)),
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
