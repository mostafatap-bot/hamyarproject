import { DatabaseSync } from 'node:sqlite';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface AuthCredentialRecord {
  id: string;
  username: string;
  fullName: string;
  role: string;
  orgId: string;
  isActive: boolean;
  passwordHash: string;
  securityCodeHash?: string;
  mustChangePassword?: boolean;
  updatedAt: number;
}

export interface ActiveSessionRecord {
  username: string;
  token: string;
  deviceInfo: string;
  ip: string;
  lastSeen: number;
}

export interface BackupSnapshotMeta {
  id: string;
  label: string;
  triggerType: string;
  keysCount: number;
  sizeKB: number;
  sha256: string;
  createdBy: string;
  createdAt: number;
}

export interface DeltaChangeEntry {
  value?: any;
  baseVersion?: number;
  deleted?: boolean;
}

export const SESSION_EXCLUDED_KEYS = new Set([
  'current_username',
  'user_role',
  'user_org_id',
  'theme',
  'hamyar_theme_color',
  'hamyar_macos_theme_v1',
  'hamyar_macos_preferences',
  'hamyar_macos_translucent',
  'hamyar_macos_compact',
  'hamyar_macos_dock_minimized',
  'hamyar_macos_font_scale',
  'hamyar_macos_reduce_motion',
  'hamyar_notification_sound_enabled',
  'hamyar_notifications_dnd',
  'hamyar_sidebar_open',
  'system_admin_current_user',
  'hamyar_custom_server_config',
  'hamyar_last_backup_timestamp',
  'hamyar_session',
  'hamyar_session_token',
  'hamyar_jwt_token',
  'hamyar_must_change_password',
  'login_error',
  'hamyar_saved_mysql_host',
  'hamyar_saved_mysql_user',
  'hamyar_saved_mysql_dbname',
  'hamyar_wipe_epoch'
]);

export function canonicalizeJson(value: any): any {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeJson(item));
  }
  const sorted: Record<string, any> = {};
  const keys = Object.keys(value).sort();
  for (const k of keys) {
    if (value[k] !== undefined) {
      sorted[k] = canonicalizeJson(value[k]);
    }
  }
  return sorted;
}

export function computeDataChecksum(dataObj: Record<string, any>): string {
  const canonical = canonicalizeJson(dataObj || {});
  return crypto.createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

export function computeValueSha256(rawStr: string): string {
  return crypto.createHash('sha256').update(rawStr, 'utf8').digest('hex');
}

function getLatestItemTimestamp(it: any): number {
  if (!it || typeof it !== 'object') return 0;
  const wfTimes = Array.isArray(it.workflowHistory)
    ? it.workflowHistory.map((e: any) => Number(e?.timestamp) || 0)
    : [];
  return Math.max(
    Number(it.updatedAt) || 0,
    Number(it.readAt) || 0,
    Number(it.deletedAt) || 0,
    Number(it.createdAt) || 0,
    ...wfTimes
  );
}

const WORK_PERMIT_DISCIPLINE_FIELDS = [
  'contractorDcc',
  'contractorSurveyor',
  'contractorCivil',
  'contractorMechanical',
  'contractorElectrical',
  'contractorHse',
  'consultantDcc',
  'consultantSurveyor',
  'consultantCivil',
  'consultantMechanical',
  'consultantElectrical',
  'consultantHse',
  'contractorSurveyApproval',
  'contractorSafetyApproval',
  'contractorQcApproval',
  'contractorElectricalApproval',
  'contractorMechanicalApproval',
  'contractorDccApproval',
  'consultantSurveyApproval',
  'consultantSafetyApproval',
  'consultantQcApproval',
  'consultantElectricalApproval',
  'consultantMechanicalApproval',
  'consultantDccApproval',
];

function mergeWorkPermitDisciplines(olderPermit: any, newerPermit: any): any {
  if (!olderPermit || !newerPermit || typeof olderPermit !== 'object' || typeof newerPermit !== 'object') {
    return newerPermit;
  }
  const merged = { ...olderPermit, ...newerPermit };
  const newerStatus = String(newerPermit.workflowStatus || newerPermit.status || '').toUpperCase();
  const isReturnedToContractor = newerStatus === 'REJECTED';

  for (const field of WORK_PERMIT_DISCIPLINE_FIELDS) {
    const oldDet = olderPermit[field];
    const newDet = newerPermit[field];
    // If returned to contractor, consultant discipline approvals were intentionally reset
    if (isReturnedToContractor && field.startsWith('consultant')) {
      continue;
    }
    const oldDecidedAt = Number(oldDet?.decidedAt || 0);
    const newDecidedAt = Number(newDet?.decidedAt || 0);
    const wasReopenedByManager = Boolean(newDet?.reopenedByManager && newDecidedAt >= oldDecidedAt);

    if (
      oldDet &&
      typeof oldDet === 'object' &&
      (oldDet.isApproved || oldDet.approvalStatus === 'REJECTED') &&
      !wasReopenedByManager &&
      (!newDet || (!newDet.isApproved && newDet.approvalStatus !== 'REJECTED'))
    ) {
      merged[field] = oldDet;
    }
  }
  if (Array.isArray(olderPermit.workflowHistory) && Array.isArray(newerPermit.workflowHistory)) {
    const histMap = new Map<string, any>();
    for (const h of [...olderPermit.workflowHistory, ...newerPermit.workflowHistory]) {
      const hid = h?.id || `${h?.timestamp}_${h?.actorUserId}_${h?.action}`;
      if (hid) histMap.set(String(hid), h);
    }
    merged.workflowHistory = Array.from(histMap.values()).sort(
      (a, b) => (Number(a?.timestamp) || 0) - (Number(b?.timestamp) || 0),
    );
  }

  const mergedStatus = String(merged.workflowStatus || merged.status || '').toUpperCase();
  const isContractorStage =
    !mergedStatus ||
    mergedStatus === 'DRAFT' ||
    mergedStatus === 'IN_REVIEW' ||
    mergedStatus === 'APPROVED_INTERNAL';
  const allContApproved =
    Boolean(merged.contractorDcc?.isApproved) &&
    Boolean(merged.contractorSurveyor?.isApproved) &&
    Boolean(merged.contractorCivil?.isApproved) &&
    Boolean(merged.contractorMechanical?.isApproved) &&
    Boolean(merged.contractorElectrical?.isApproved) &&
    Boolean(merged.contractorHse?.isApproved);

  if (isContractorStage && allContApproved) {
    merged.assigneeId = '';
    merged.assigneeName = '';
    merged.disciplineRoutingStage = 'CONTRACTOR_MANAGER';
    if (mergedStatus === 'DRAFT' || mergedStatus === 'IN_REVIEW') {
      merged.status = 'APPROVED_INTERNAL';
      merged.workflowStatus = 'APPROVED_INTERNAL';
    }
  }
  return merged;
}

function smartMergeEntityArrays(remoteList: any[], incomingList: any[], keyName?: string): any[] {
  const mergedMap = new Map<string, any>();
  const nonIdItems: any[] = [];

  if (keyName === 'hamyar_permits') {
    const remoteById = new Map<string, any>();
    for (const r of remoteList) {
      const rid = r?.id || r?.number;
      if (rid) remoteById.set(String(rid), r);
    }
    return incomingList.map((inc) => {
      const id = inc?.id || inc?.number;
      if (!id) return inc;
      const existing = remoteById.get(String(id));
      if (!existing) return inc;
      const incTs = getLatestItemTimestamp(inc);
      const extTs = getLatestItemTimestamp(existing);
      return incTs >= extTs
        ? mergeWorkPermitDisciplines(existing, inc)
        : mergeWorkPermitDisciplines(inc, existing);
    });
  }

  for (const item of remoteList) {
    const id = item?.id || item?.serialNumber || item?.number;
    if (id) {
      mergedMap.set(String(id), item);
    } else {
      nonIdItems.push(item);
    }
  }

  for (const item of incomingList) {
    const id = item?.id || item?.serialNumber || item?.number;
    if (id) {
      const k = String(id);
      if (!mergedMap.has(k)) {
        mergedMap.set(k, item);
      } else {
        const existing = mergedMap.get(k);
        const incWf = Array.isArray(item?.workflowHistory) ? item.workflowHistory.length : 0;
        const extWf = Array.isArray(existing?.workflowHistory) ? existing.workflowHistory.length : 0;
        const incTs = getLatestItemTimestamp(item);
        const extTs = getLatestItemTimestamp(existing);
        if (k && keyName === 'hamyar_notifications') {
          const winner = incTs >= extTs ? { ...existing, ...item } : { ...item, ...existing };
          winner.readByUserIds = Array.from(
            new Set([
              ...(Array.isArray(existing?.readByUserIds) ? existing.readByUserIds : []),
              ...(Array.isArray(item?.readByUserIds) ? item.readByUserIds : []),
            ]),
          );
          winner.deletedByUserIds = Array.from(
            new Set([
              ...(Array.isArray(existing?.deletedByUserIds) ? existing.deletedByUserIds : []),
              ...(Array.isArray(item?.deletedByUserIds) ? item.deletedByUserIds : []),
            ]),
          );
          if (existing?.isDeleted === true || item?.isDeleted === true) {
            winner.isDeleted = true;
            winner.deletedAt = Math.max(Number(existing?.deletedAt) || 0, Number(item?.deletedAt) || 0) || winner.updatedAt;
          } else if (
            winner.toUserId !== 'ALL' &&
            (existing?.status === 'READ' || item?.status === 'READ')
          ) {
            winner.status = 'READ';
          }
          mergedMap.set(k, winner);
        } else if (incWf > extWf || incTs > extTs) {
          mergedMap.set(k, item);
        } else if (incTs === extTs) {
          if (existing?.isDeleted === true && item?.isDeleted !== true) {
            // keep existing tombstone
          } else if (existing?.status === 'READ' && item?.status === 'UNREAD') {
            // keep existing READ state if timestamps are equal
          } else {
            mergedMap.set(k, item);
          }
        }
      }
    } else if (nonIdItems.length === 0) {
      nonIdItems.push(item);
    }
  }

  return [...Array.from(mergedMap.values()), ...nonIdItems];
}

export class SqliteDataStore {
  private db: DatabaseSync;
  private txDepth = 0;
  private hashPasswordFn: (plain: string) => string;
  private backupFilePath: string;
  private sessionsFilePath: string;
  private notifsFilePath: string;

  constructor(options: {
    dataDir: string;
    backupFile: string;
    credentialsFile: string;
    sessionsFile: string;
    notifsFile: string;
    hashPassword: (plain: string) => string;
  }) {
    this.hashPasswordFn = options.hashPassword;
    this.backupFilePath = options.backupFile;
    this.sessionsFilePath = options.sessionsFile;
    this.notifsFilePath = options.notifsFile;
    const dbPath = path.join(options.dataDir, 'hamyar.db');
    this.db = this.openHealthyDatabase(dbPath);

    this.initSchema();
    this.migrateLegacyFilesIfNeeded(options);
  }

  private openHealthyDatabase(dbPath: string): DatabaseSync {
    const configurePragmas = (db: DatabaseSync) => {
      db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA wal_autocheckpoint = 20;
        PRAGMA busy_timeout = 5000;
        PRAGMA foreign_keys = ON;
      `);
    };

    const removeFileIfExists = (filePath: string) => {
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {}
    };

    const quarantineFile = (filePath: string, suffix: string) => {
      try {
        if (fs.existsSync(filePath)) {
          fs.renameSync(filePath, `${filePath}.${suffix}`);
        }
      } catch {
        removeFileIfExists(filePath);
      }
    };

    // 1. Standard startup path
    let initialDb: DatabaseSync | null = null;
    try {
      initialDb = new DatabaseSync(dbPath);
      configurePragmas(initialDb);
      return initialDb;
    } catch (err: any) {
      try { initialDb?.close(); } catch {}
      initialDb = null;

      const msg = String(err?.message || err || '');
      const isMalformed =
        msg.includes('malformed') ||
        msg.includes('not a database') ||
        err?.errcode === 11 ||
        err?.errcode === 26;
      if (!isMalformed) {
        throw err;
      }

      const stamp = `corrupt_${Date.now()}`;
      console.warn(`[SQLite] Detected malformed WAL/database (${msg}). Attempting non-destructive WAL recovery...`);

      // 2. First attempt: quarantine corrupted -wal/-shm sidecars and verify base hamyar.db
      quarantineFile(`${dbPath}-wal`, stamp);
      removeFileIfExists(`${dbPath}-shm`);

      try {
        const recoveredDb = new DatabaseSync(dbPath);
        const check = recoveredDb.prepare('PRAGMA integrity_check').get() as any;
        if (String(check?.integrity_check || '').toLowerCase() === 'ok') {
          configurePragmas(recoveredDb);
          console.log('[SQLite] Recovered base hamyar.db intact after clearing corrupted WAL sidecar.');
          return recoveredDb;
        }
        try { recoveredDb.close(); } catch {}
      } catch (retryErr: any) {
        console.warn('[SQLite] Base DB recovery also failed, quarantining corrupt DB file:', retryErr?.message);
      }

      // 3. Last resort: quarantine base DB too and initialize a fresh clean DB (legacy backup will auto-migrate if present)
      quarantineFile(dbPath, stamp);
      removeFileIfExists(`${dbPath}-wal`);
      removeFileIfExists(`${dbPath}-shm`);
      const freshDb = new DatabaseSync(dbPath);
      configurePragmas(freshDb);
      console.log('[SQLite] Initialized clean hamyar.db after quarantining corrupted database file.');
      return freshDb;
    }
  }

  private initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS hamyar_kv_store (
        key_name TEXT PRIMARY KEY,
        json_data TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        sha256 TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        updated_by TEXT NOT NULL DEFAULT '',
        updated_client_id TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS idx_kv_updated_at ON hamyar_kv_store(updated_at);

      CREATE TABLE IF NOT EXISTS hamyar_user_credentials (
        username TEXT PRIMARY KEY,
        id TEXT NOT NULL,
        full_name TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT 'ORG_USER',
        org_id TEXT NOT NULL DEFAULT '',
        is_active INTEGER NOT NULL DEFAULT 1,
        password_hash TEXT NOT NULL,
        security_code_hash TEXT,
        must_change_password INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hamyar_active_sessions (
        username TEXT PRIMARY KEY,
        session_token TEXT NOT NULL,
        device_info TEXT NOT NULL DEFAULT '',
        ip_address TEXT NOT NULL DEFAULT '',
        last_seen INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hamyar_live_notifications (
        id TEXT PRIMARY KEY,
        recipient_user_id TEXT NOT NULL,
        sender_user_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_notifs_rec_time ON hamyar_live_notifications(recipient_user_id, created_at);

      CREATE TABLE IF NOT EXISTS hamyar_backup_snapshots (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        trigger_type TEXT NOT NULL,
        keys_count INTEGER NOT NULL,
        size_kb INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        created_by TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_snapshots_created_at ON hamyar_backup_snapshots(created_at DESC);

      CREATE TABLE IF NOT EXISTS hamyar_meta (
        meta_key TEXT PRIMARY KEY,
        meta_value TEXT NOT NULL
      );
    `);
  }

  public withTransaction<T>(fn: () => T): T {
    if (this.txDepth > 0) {
      return fn();
    }
    this.db.exec('BEGIN IMMEDIATE');
    this.txDepth = 1;
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {}
      throw err;
    } finally {
      this.txDepth = 0;
    }
  }

  private getMeta(key: string): string | null {
    const row = this.db.prepare('SELECT meta_value FROM hamyar_meta WHERE meta_key = ?').get(key) as any;
    return row ? String(row.meta_value) : null;
  }

  private setMeta(key: string, value: string) {
    this.db
      .prepare(
        `INSERT INTO hamyar_meta (meta_key, meta_value) VALUES (?, ?)
         ON CONFLICT(meta_key) DO UPDATE SET meta_value = excluded.meta_value`
      )
      .run(key, value);
  }

  public getKvRevision(): number {
    const raw = this.getMeta('kv_revision');
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }

  private bumpKvRevision(): number {
    const next = this.getKvRevision() + 1;
    this.setMeta('kv_revision', String(next));
    return next;
  }

  public getWipeEpoch(): number {
    const raw = this.getMeta('wipe_epoch');
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }

  private bumpWipeEpoch(): number {
    const next = Math.max(this.getWipeEpoch() + 1, Date.now());
    this.setMeta('wipe_epoch', String(next));
    return next;
  }

  public stripAndMigrateUsersInData(
    dataObj: Record<string, any>,
    allowExtractPlaintext: boolean
  ): { dataChanged: boolean; credsChanged: boolean } {
    let dataChanged = false;
    let credsChanged = false;

    if (dataObj && Array.isArray(dataObj.system_admin_users)) {
      const credsMap = this.getAllCredentialsMap();
      dataObj.system_admin_users = dataObj.system_admin_users.map((u: any) => {
        if (!u || typeof u !== 'object') return u;
        const uname = String(u.username || '').trim();
        const unameLower = uname.toLowerCase();
        const plainPass = typeof u.password === 'string' && u.password.trim() !== '' ? u.password : '';
        const plainSec = typeof u.securityCode === 'string' && u.securityCode.trim() !== '' ? u.securityCode.trim() : '';

        if (allowExtractPlaintext && unameLower) {
          const existing = credsMap[unameLower];
          if (!existing) {
            const defaultPass = plainPass || (unameLower === 'admin' ? (process.env.ADMIN_DEFAULT_PASSWORD || 'admin') : '');
            if (defaultPass) {
              const rec: AuthCredentialRecord = {
                id: String(u.id || uname),
                username: uname,
                fullName: String(u.fullName || uname),
                role: String(u.role || 'ORG_USER'),
                orgId: String(u.orgId || ''),
                isActive: u.isActive !== false,
                passwordHash: this.hashPasswordFn(defaultPass),
                securityCodeHash: plainSec ? this.hashPasswordFn(plainSec) : undefined,
                mustChangePassword: false,
                updatedAt: Date.now()
              };
              this.upsertCredential(rec);
              credsMap[unameLower] = rec;
              credsChanged = true;
            }
          } else if (plainPass && !existing.passwordHash) {
            existing.passwordHash = this.hashPasswordFn(plainPass);
            if (plainSec && !existing.securityCodeHash) {
              existing.securityCodeHash = this.hashPasswordFn(plainSec);
            }
            existing.updatedAt = Date.now();
            this.upsertCredential(existing);
            credsChanged = true;
          }
        }

        if (plainPass || plainSec || u.password !== '' || u.securityCode !== '') {
          dataChanged = true;
        }

        const existingCred = unameLower ? credsMap[unameLower] : undefined;
        return {
          ...u,
          password: '',
          securityCode: '',
          hasPassword: Boolean(existingCred?.passwordHash || plainPass),
          hasSecurityCode: Boolean(existingCred?.securityCodeHash || plainSec)
        };
      });
    }

    return { dataChanged, credsChanged };
  }

  public checkpointWal(mode: 'PASSIVE' | 'TRUNCATE' = 'PASSIVE'): void {
    if (this.txDepth > 0) return;
    try {
      this.db.exec(`PRAGMA wal_checkpoint(${mode});`);
    } catch {}
  }

  private archiveMigratedLegacyFile(filePath: string) {
    try {
      if (filePath && fs.existsSync(filePath)) {
        fs.renameSync(filePath, `${filePath}.migrated.${Date.now()}`);
      }
    } catch {}
  }

  private migrateLegacyFilesIfNeeded(options: {
    backupFile: string;
    credentialsFile: string;
    sessionsFile: string;
    notifsFile: string;
  }) {
    const allowLegacyJsonImport = process.env.ENABLE_LEGACY_JSON_MIGRATION === 'true';

    this.withTransaction(() => {
      const alreadyInitialized = Boolean(
        this.getMeta('migrated_v2_from_files') || this.getMeta('factory_wiped_at')
      );

      // 1. Credentials migration (ONLY when explicitly opted-in via ENABLE_LEGACY_JSON_MIGRATION=true)
      const credsCountRow = this.db.prepare('SELECT COUNT(*) as cnt FROM hamyar_user_credentials').get() as any;
      if (allowLegacyJsonImport && !alreadyInitialized && Number(credsCountRow?.cnt || 0) === 0 && fs.existsSync(options.credentialsFile)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(options.credentialsFile, 'utf8'));
          if (parsed && typeof parsed === 'object') {
            for (const [k, v] of Object.entries(parsed)) {
              const c = v as AuthCredentialRecord;
              if (c && c.passwordHash) {
                this.upsertCredential({
                  ...c,
                  username: c.username || k,
                  updatedAt: Number(c.updatedAt) || Date.now()
                });
              }
            }
          }
          this.archiveMigratedLegacyFile(options.credentialsFile);
        } catch (err) {
          console.warn('[SQLite Migration] Credentials JSON migration warning:', err);
        }
      }

      // Ensure default admin credential exists and does not block first login
      const existingAdmin = this.getCredential('admin');
      if (!existingAdmin) {
        const initialAdminPass = (process.env.ADMIN_DEFAULT_PASSWORD || 'admin').trim() || 'admin';
        this.upsertCredential({
          id: 'admin',
          username: 'admin',
          fullName: 'مدیر کل سیستم',
          role: 'SYSTEM_ADMIN',
          orgId: 'SYSTEM',
          isActive: true,
          passwordHash: this.hashPasswordFn(initialAdminPass),
          mustChangePassword: false,
          updatedAt: Date.now()
        });
      } else if (existingAdmin.mustChangePassword) {
        this.upsertCredential({
          ...existingAdmin,
          mustChangePassword: false
        });
      }

      // Optional env-driven credential provisioning for seeded users missing credential rows
      const envSeedPass = String(process.env.SEED_USERS_DEFAULT_PASSWORD || '').trim();
      if (envSeedPass.length >= 6) {
        const kvUsers = this.getKvValue('system_admin_users');
        if (Array.isArray(kvUsers)) {
          for (const u of kvUsers) {
            if (!u || !u.username || u.isActive === false) continue;
            const cleanUname = String(u.username).trim();
            const unameLower = cleanUname.toLowerCase();
            if (unameLower === 'admin' || this.getCredential(unameLower)) continue;
            this.upsertCredential({
              id: String(u.id || `u_seed_${unameLower}`),
              username: cleanUname,
              fullName: String(u.fullName || cleanUname).trim(),
              role: String(u.role || 'ORG_USER'),
              orgId: String(u.orgId || '').trim(),
              isActive: true,
              passwordHash: this.hashPasswordFn(envSeedPass),
              mustChangePassword: true,
              updatedAt: Date.now()
            });
          }
        }
      }

      if (!alreadyInitialized) {
        // Legacy JSON imports are strictly opt-in so stale backup files can NEVER resurrect deleted contracts, users, or documents on restart
        if (allowLegacyJsonImport) {
          // 2. Sessions migration
          const sessCountRow = this.db.prepare('SELECT COUNT(*) as cnt FROM hamyar_active_sessions').get() as any;
          if (Number(sessCountRow?.cnt || 0) === 0 && fs.existsSync(options.sessionsFile)) {
            try {
              const parsed = JSON.parse(fs.readFileSync(options.sessionsFile, 'utf8'));
              if (parsed && typeof parsed === 'object') {
                for (const [k, v] of Object.entries(parsed)) {
                  const s = v as any;
                  if (s && s.token) {
                    this.upsertActiveSession(k.toLowerCase(), s.token, String(s.deviceInfo || ''), String(s.ip || ''), Number(s.lastSeen) || Date.now());
                  }
                }
              }
              this.archiveMigratedLegacyFile(options.sessionsFile);
            } catch {}
          }

          // 3. Notifications migration
          const notifCountRow = this.db.prepare('SELECT COUNT(*) as cnt FROM hamyar_live_notifications').get() as any;
          if (Number(notifCountRow?.cnt || 0) === 0 && fs.existsSync(options.notifsFile)) {
            try {
              const arr = JSON.parse(fs.readFileSync(options.notifsFile, 'utf8'));
              if (Array.isArray(arr)) {
                for (const n of arr.slice(0, 500)) {
                  if (n && n.id) {
                    this.addLiveNotification(n);
                  }
                }
              }
              this.archiveMigratedLegacyFile(options.notifsFile);
            } catch {}
          }

          // 4. KV Store migration from hamyar_database_backup.json (explicit opt-in only, archived immediately after import)
          const kvCountRow = this.db.prepare('SELECT COUNT(*) as cnt FROM hamyar_kv_store').get() as any;
          if (Number(kvCountRow?.cnt || 0) === 0 && fs.existsSync(options.backupFile)) {
            try {
              const raw = fs.readFileSync(options.backupFile, 'utf8');
              const parsed = JSON.parse(raw);
              if (parsed && parsed.data && typeof parsed.data === 'object') {
                this.stripAndMigrateUsersInData(parsed.data, true);
                const now = Date.now();
                const ins = this.db.prepare(
                  `INSERT OR REPLACE INTO hamyar_kv_store (key_name, json_data, version, sha256, updated_at, updated_by, updated_client_id)
                   VALUES (?, ?, 1, ?, ?, 'system-migration', '')`
                );
                for (const [k, v] of Object.entries(parsed.data)) {
                  if (SESSION_EXCLUDED_KEYS.has(k) || k.startsWith('__')) continue;
                  const encoded = typeof v === 'string' ? v : JSON.stringify(v);
                  ins.run(k, encoded, computeValueSha256(encoded), now);
                }
              }
              this.archiveMigratedLegacyFile(options.backupFile);
            } catch (err) {
              console.warn('[SQLite Migration] KV backup JSON migration warning:', err);
            }
          }
        }

        this.setMeta('migrated_v2_from_files', new Date().toISOString());
        const kvNowRow = this.db.prepare('SELECT COUNT(*) as cnt FROM hamyar_kv_store').get() as any;
        if (this.getKvRevision() === 0 && Number(kvNowRow?.cnt || 0) > 0) {
          this.setMeta('kv_revision', '1');
        }
      }

      // 5. Create initial boot snapshot if snapshots table is empty and KV store has data
      const snapCountRow = this.db.prepare('SELECT COUNT(*) as cnt FROM hamyar_backup_snapshots').get() as any;
      const kvTotalRow = this.db.prepare('SELECT COUNT(*) as cnt FROM hamyar_kv_store').get() as any;
      if (Number(snapCountRow?.cnt || 0) === 0 && Number(kvTotalRow?.cnt || 0) > 0) {
        this.createSnapshotRecord('اسنپ‌شات پایه پس از ارتقای SQLite WAL', 'BOOT_AUTO', 'system');
      }
    });
    this.checkpointWal('PASSIVE');
  }

  // =========================================================================
  // CREDENTIALS CRUD
  // =========================================================================
  private rowToCred(row: any): AuthCredentialRecord {
    return {
      id: String(row.id),
      username: String(row.username),
      fullName: String(row.full_name || ''),
      role: String(row.role || 'ORG_USER'),
      orgId: String(row.org_id || ''),
      isActive: Number(row.is_active) === 1,
      passwordHash: String(row.password_hash),
      securityCodeHash: row.security_code_hash ? String(row.security_code_hash) : undefined,
      mustChangePassword: Number(row.must_change_password) === 1,
      updatedAt: Number(row.updated_at || 0)
    };
  }

  public getCredential(usernameOrLower: string): AuthCredentialRecord | null {
    const row = this.db
      .prepare('SELECT * FROM hamyar_user_credentials WHERE LOWER(username) = LOWER(?)')
      .get(usernameOrLower.trim()) as any;
    return row ? this.rowToCred(row) : null;
  }

  public getCredentialByIdOrUsername(userId: string, usernameLower: string): AuthCredentialRecord | null {
    const row = this.db
      .prepare('SELECT * FROM hamyar_user_credentials WHERE LOWER(username) = ? OR id = ? LIMIT 1')
      .get(usernameLower, userId) as any;
    return row ? this.rowToCred(row) : null;
  }

  public getAllCredentialsMap(): Record<string, AuthCredentialRecord> {
    const rows = this.db.prepare('SELECT * FROM hamyar_user_credentials').all() as any[];
    const out: Record<string, AuthCredentialRecord> = {};
    for (const r of rows) {
      const c = this.rowToCred(r);
      out[c.username.toLowerCase()] = c;
    }
    return out;
  }

  public upsertCredential(rec: AuthCredentialRecord) {
    const unameLower = rec.username.trim().toLowerCase();
    this.db
      .prepare(
        `INSERT INTO hamyar_user_credentials (
          username, id, full_name, role, org_id, is_active, password_hash, security_code_hash, must_change_password, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(username) DO UPDATE SET
          id = excluded.id,
          full_name = excluded.full_name,
          role = excluded.role,
          org_id = excluded.org_id,
          is_active = excluded.is_active,
          password_hash = excluded.password_hash,
          security_code_hash = excluded.security_code_hash,
          must_change_password = excluded.must_change_password,
          updated_at = excluded.updated_at`
      )
      .run(
        unameLower,
        rec.id,
        rec.fullName,
        rec.role,
        rec.orgId || '',
        rec.isActive ? 1 : 0,
        rec.passwordHash,
        rec.securityCodeHash ?? null,
        rec.mustChangePassword ? 1 : 0,
        rec.updatedAt || Date.now()
      );
  }

  public deactivateUserCredential(usernameLower: string) {
    if (!usernameLower || usernameLower === 'admin') return;
    this.db
      .prepare('UPDATE hamyar_user_credentials SET is_active = 0, updated_at = ? WHERE username = ?')
      .run(Date.now(), usernameLower.toLowerCase());
  }

  public deleteNonAdminCredentials() {
    this.db.prepare("DELETE FROM hamyar_user_credentials WHERE username <> 'admin'").run();
  }

  // =========================================================================
  // ACTIVE SESSIONS CRUD
  // =========================================================================
  public getActiveSession(usernameLower: string): ActiveSessionRecord | null {
    const row = this.db
      .prepare('SELECT * FROM hamyar_active_sessions WHERE username = ?')
      .get(usernameLower.trim().toLowerCase()) as any;
    if (!row) return null;
    return {
      username: String(row.username),
      token: String(row.session_token),
      deviceInfo: String(row.device_info || ''),
      ip: String(row.ip_address || ''),
      lastSeen: Number(row.last_seen || 0)
    };
  }

  public upsertActiveSession(usernameLower: string, token: string, deviceInfo: string, ip: string, lastSeen = Date.now()) {
    this.db
      .prepare(
        `INSERT INTO hamyar_active_sessions (username, session_token, device_info, ip_address, last_seen)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(username) DO UPDATE SET
           session_token = excluded.session_token,
           device_info = excluded.device_info,
           ip_address = excluded.ip_address,
           last_seen = excluded.last_seen`
      )
      .run(usernameLower.trim().toLowerCase(), token, deviceInfo, ip, lastSeen);
  }

  public touchActiveSession(usernameLower: string) {
    this.db
      .prepare('UPDATE hamyar_active_sessions SET last_seen = ? WHERE username = ?')
      .run(Date.now(), usernameLower.trim().toLowerCase());
  }

  public deleteActiveSession(usernameLower: string, sessionToken?: string) {
    if (sessionToken) {
      this.db
        .prepare('DELETE FROM hamyar_active_sessions WHERE username = ? AND session_token = ?')
        .run(usernameLower.trim().toLowerCase(), sessionToken);
    } else {
      this.db.prepare('DELETE FROM hamyar_active_sessions WHERE username = ?').run(usernameLower.trim().toLowerCase());
    }
  }

  // =========================================================================
  // LIVE NOTIFICATIONS CRUD
  // =========================================================================
  public addLiveNotification(notifObj: any) {
    const id = String(notifObj.id);
    const rec = String(notifObj.recipient_user_id || notifObj.toUserId || 'ALL');
    const sender = String(notifObj.sender_user_id || notifObj.fromUserId || '');
    const createdAt = Number(notifObj.created_at || notifObj.createdAt || Date.now());
    const payloadJson = JSON.stringify(notifObj);

    this.db
      .prepare(
        `INSERT INTO hamyar_live_notifications (id, recipient_user_id, sender_user_id, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json`
      )
      .run(id, rec, sender, payloadJson, createdAt);

    // Keep latest 1000 notifications cleanly
    this.db
      .prepare(
        `DELETE FROM hamyar_live_notifications
         WHERE id NOT IN (SELECT id FROM hamyar_live_notifications ORDER BY created_at DESC LIMIT 1000)`
      )
      .run();
  }

  public getNotificationsForUser(userId: string, unameLower: string, sinceMs: number, userRole = ''): any[] {
    const uidLower = String(userId || '').trim().toLowerCase();
    const uname = String(unameLower || '').trim().toLowerCase();
    const isSysAdmin = String(userRole || '').toUpperCase() === 'SYSTEM_ADMIN' || uname === 'admin' || uidLower === 'admin';

    const rows = this.db
      .prepare(
        `SELECT recipient_user_id, payload_json FROM hamyar_live_notifications
         WHERE created_at > ?
         ORDER BY created_at ASC
         LIMIT 250`
      )
      .all(Number(sinceMs) || 0) as any[];

    const out: any[] = [];
    for (const r of rows) {
      const rawRec = String(r.recipient_user_id || '').trim().toLowerCase();
      if (!rawRec) continue;

      let matched =
        rawRec === 'all' ||
        (uidLower !== '' && rawRec === uidLower) ||
        (uname !== '' && rawRec === uname) ||
        (isSysAdmin && (rawRec === 'system_admin' || rawRec === 'admin'));

      if (!matched && rawRec.includes(',')) {
        const parts = rawRec.split(',').map((s) => s.trim()).filter(Boolean);
        matched =
          parts.includes('all') ||
          (uidLower !== '' && parts.includes(uidLower)) ||
          (uname !== '' && parts.includes(uname)) ||
          (isSysAdmin && (parts.includes('system_admin') || parts.includes('admin')));
      }

      if (!matched) continue;
      try {
        out.push(JSON.parse(r.payload_json));
        if (out.length >= 50) break;
      } catch {}
    }
    return out;
  }

  // =========================================================================
  // KV STORE (FULL, DELTA, VERSIONING, INCREMENTAL POLL)
  // =========================================================================
  private decodeKvValue(raw: string): any {
    try {
      const parsed = JSON.parse(raw);
      if (parsed !== null && (typeof parsed === 'object' || Array.isArray(parsed) || typeof parsed === 'boolean' || typeof parsed === 'number')) {
        return parsed;
      }
      return raw;
    } catch {
      return raw;
    }
  }

  public getKvValue(keyName: string): any | undefined {
    const row = this.db.prepare('SELECT json_data FROM hamyar_kv_store WHERE key_name = ?').get(keyName) as any;
    if (!row) return undefined;
    return this.decodeKvValue(String(row.json_data));
  }

  public getKvSnapshotData(): {
    data: Record<string, any>;
    keyVersions: Record<string, number>;
    keysCount: number;
    sizeKB: number;
    lastUpdated: number;
  } {
    const rows = this.db
      .prepare('SELECT key_name, json_data, version, updated_at, LENGTH(json_data) as byte_len FROM hamyar_kv_store')
      .all() as any[];

    const data: Record<string, any> = {};
    const keyVersions: Record<string, number> = {};
    let totalBytes = 0;
    let lastUpdated = 0;

    for (const r of rows) {
      const k = String(r.key_name);
      if (SESSION_EXCLUDED_KEYS.has(k) || k.startsWith('__')) continue;
      data[k] = this.decodeKvValue(String(r.json_data));
      keyVersions[k] = Number(r.version || 1);
      totalBytes += Number(r.byte_len || 0);
      const u = Number(r.updated_at || 0);
      if (u > lastUpdated) lastUpdated = u;
    }

    return {
      data,
      keyVersions,
      keysCount: Object.keys(data).length,
      sizeKB: Math.round(totalBytes / 1024),
      lastUpdated
    };
  }

  public getKvStats(): {
    keysCount: number;
    sizeKB: number;
    lastUpdated: number;
    snapshotsCount: number;
    lastSnapshotAt: number | null;
  } {
    const row = this.db
      .prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(json_data)), 0) as total_bytes, COALESCE(MAX(updated_at), 0) as max_ts FROM hamyar_kv_store')
      .get() as any;
    const snapRow = this.db
      .prepare('SELECT COUNT(*) as cnt, MAX(created_at) as last_snap FROM hamyar_backup_snapshots')
      .get() as any;

    return {
      keysCount: Number(row?.cnt || 0),
      sizeKB: Math.round(Number(row?.total_bytes || 0) / 1024),
      lastUpdated: Number(row?.max_ts || 0),
      snapshotsCount: Number(snapRow?.cnt || 0),
      lastSnapshotAt: snapRow?.last_snap ? Number(snapRow.last_snap) : null
    };
  }

  public getChangedKvSince(
    sinceMs: number,
    excludeClientId: string
  ): {
    changedData: Record<string, any>;
    keyVersions: Record<string, number>;
    deletedKeys: string[];
  } {
    const rows = this.db
      .prepare(
        `SELECT key_name, json_data, version, updated_client_id
         FROM hamyar_kv_store
         WHERE updated_at > ?
           AND (updated_client_id = '' OR updated_client_id <> ?)
         ORDER BY updated_at ASC`
      )
      .all(Number(sinceMs) || 0, excludeClientId || '') as any[];

    const changedData: Record<string, any> = {};
    const keyVersions: Record<string, number> = {};
    for (const r of rows) {
      const k = String(r.key_name);
      if (SESSION_EXCLUDED_KEYS.has(k) || k.startsWith('__')) continue;
      changedData[k] = this.decodeKvValue(String(r.json_data));
      keyVersions[k] = Number(r.version || 1);
    }

    return {
      changedData,
      keyVersions,
      deletedKeys: []
    };
  }

  public isAccountTombstoned(usernameLower: string, userId?: string): boolean {
    if (usernameLower === 'admin') return false;
    const delList = this.getKvValue('hamyar_deleted_accounts');
    if (!Array.isArray(delList) || delList.length === 0) return false;
    const users = this.getKvValue('system_admin_users');
    const matchedUser = Array.isArray(users)
      ? users.find((u: any) => String(u?.username || '').trim().toLowerCase() === usernameLower)
      : null;
    const uUpdatedAt = Number(matchedUser?.updatedAt || 0);
    const match = delList.find(
      (d: any) =>
        (d?.username && String(d.username).trim().toLowerCase() === usernameLower) ||
        (userId && d?.id && String(d.id).trim() === String(userId).trim())
    );
    if (!match) return false;
    return !(uUpdatedAt > Number(match.deletedAt || 0));
  }

  public replaceAllKvData(
    nextData: Record<string, any>,
    actorUsername: string,
    clientId: string,
    options?: { removeMissing?: boolean; forceBump?: boolean }
  ): {
    keysCount: number;
    sizeKB: number;
    keyVersions: Record<string, number>;
    changedCount: number;
  } {
    return this.withTransaction(() => {
      const now = Date.now();
      const existingRows = this.db
        .prepare('SELECT key_name, version, sha256 FROM hamyar_kv_store')
        .all() as any[];
      const existingMap = new Map<string, { version: number; sha256: string }>();
      for (const r of existingRows) {
        existingMap.set(String(r.key_name), { version: Number(r.version || 1), sha256: String(r.sha256) });
      }

      const upsertStmt = this.db.prepare(
        `INSERT INTO hamyar_kv_store (key_name, json_data, version, sha256, updated_at, updated_by, updated_client_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(key_name) DO UPDATE SET
           json_data = excluded.json_data,
           version = excluded.version,
           sha256 = excluded.sha256,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by,
           updated_client_id = excluded.updated_client_id`
      );

      let changedCount = 0;
      let removedCount = 0;
      const keyVersions: Record<string, number> = {};
      const incomingKeySet = new Set<string>();

      for (const [k, v] of Object.entries(nextData)) {
        if (SESSION_EXCLUDED_KEYS.has(k) || k.startsWith('__')) continue;
        incomingKeySet.add(k);
        const encoded = typeof v === 'string' ? v : JSON.stringify(v);
        const sha = computeValueSha256(encoded);
        const prev = existingMap.get(k);
        if (!options?.forceBump && prev && prev.sha256 === sha) {
          keyVersions[k] = prev.version;
          continue;
        }
        const nextVersion = prev ? prev.version + 1 : 1;
        upsertStmt.run(k, encoded, nextVersion, sha, now, actorUsername, clientId || '');
        keyVersions[k] = nextVersion;
        changedCount++;
      }

      if (options?.removeMissing) {
        const delStmt = this.db.prepare('DELETE FROM hamyar_kv_store WHERE key_name = ?');
        for (const existingKey of existingMap.keys()) {
          if (!incomingKeySet.has(existingKey)) {
            delStmt.run(existingKey);
            removedCount++;
          }
        }
      }

      if (changedCount > 0 || removedCount > 0 || options?.forceBump) {
        this.bumpKvRevision();
      }

      const stats = this.getKvStats();
      return {
        keysCount: stats.keysCount,
        sizeKB: stats.sizeKB,
        keyVersions,
        changedCount: changedCount + removedCount
      };
    });
  }

  public applyDeltaKvChanges(
    changes: Record<string, DeltaChangeEntry>,
    actorUsername: string,
    clientId: string
  ): {
    savedKeys: number;
    deletedKeys: number;
    keyVersions: Record<string, number>;
    mergedData: Record<string, any>;
    totalKeysInDb: number;
    fileSizeKB: number;
    lastUpdated: number;
  } {
    return this.withTransaction(() => {
      const now = Date.now();
      let savedKeys = 0;
      let deletedKeys = 0;
      const keyVersions: Record<string, number> = {};
      const mergedData: Record<string, any> = {};

      const selStmt = this.db.prepare('SELECT json_data, version, sha256 FROM hamyar_kv_store WHERE key_name = ?');
      const upsertStmt = this.db.prepare(
        `INSERT INTO hamyar_kv_store (key_name, json_data, version, sha256, updated_at, updated_by, updated_client_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(key_name) DO UPDATE SET
           json_data = excluded.json_data,
           version = excluded.version,
           sha256 = excluded.sha256,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by,
           updated_client_id = excluded.updated_client_id`
      );
      const delStmt = this.db.prepare('DELETE FROM hamyar_kv_store WHERE key_name = ?');

      for (const [k, entry] of Object.entries(changes)) {
        if (!k || SESSION_EXCLUDED_KEYS.has(k) || k.startsWith('__') || !entry || typeof entry !== 'object') {
          continue;
        }

        if (entry.deleted) {
          const res = delStmt.run(k);
          if (Number(res.changes || 0) > 0) deletedKeys++;
          continue;
        }

        const existingRow = selStmt.get(k) as any;
        const currentVersion = existingRow ? Number(existingRow.version || 1) : 0;
        let finalValue = entry.value;

        // Merge for background notification append streams and concurrent multi-discipline Work Permits (`hamyar_permits`)
        if (
          (k === 'hamyar_notifications' || k === 'hamyar_permits') &&
          existingRow &&
          Array.isArray(finalValue)
        ) {
          const currentParsed = this.decodeKvValue(String(existingRow.json_data));
          if (Array.isArray(currentParsed)) {
            finalValue = smartMergeEntityArrays(currentParsed, finalValue, k);
            mergedData[k] = finalValue;
          }
        }

        const encoded = typeof finalValue === 'string' ? finalValue : JSON.stringify(finalValue);
        const sha = computeValueSha256(encoded);

        if (existingRow && String(existingRow.sha256) === sha) {
          keyVersions[k] = currentVersion;
          continue;
        }

        const nextVersion = existingRow ? currentVersion + 1 : 1;
        upsertStmt.run(k, encoded, nextVersion, sha, now, actorUsername, clientId || '');
        keyVersions[k] = nextVersion;
        savedKeys++;
      }

      if (savedKeys > 0 || deletedKeys > 0) {
        this.bumpKvRevision();
      }

      const stats = this.getKvStats();
      return {
        savedKeys,
        deletedKeys,
        keyVersions,
        mergedData,
        totalKeysInDb: stats.keysCount,
        fileSizeKB: stats.sizeKB,
        lastUpdated: stats.lastUpdated || now
      };
    });
  }

  public wipeKvData(options: { keepHR: boolean; actorUsername: string; clientId: string }): {
    keysCount: number;
    keyVersions: Record<string, number>;
    wipeEpoch: number;
    kvRevision: number;
    serverTime: number;
  } {
    const result = this.withTransaction(() => {
      // Always take a pre-wipe safety snapshot first!
      const preStats = this.getKvStats();
      if (preStats.keysCount > 0) {
        this.createSnapshotRecord(
          options.keepHR ? 'پشتیبان خودکار پیش از خام‌سازی (با حفظ منابع انسانی)' : 'پشتیبان خودکار پیش از خام‌سازی کامل',
          'PRE_WIPE_AUTO',
          options.actorUsername || 'admin'
        );
      }

      const hrKeys = new Set([
        'hamyar_hr_personnel',
        'system_admin_users',
        'system_admin_organizations',
        'hamyar_deleted_accounts',
        'hamyar_deleted_personnel'
      ]);

      const coreEmptyArrayKeys = [
        'hamyar_projects',
        'system_admin_projects',
        'hamyar_estimates',
        'hamyar_minutes',
        'hamyar_metres',
        'hamyar_statements',
        'hamyar_cbs_nodes',
        'hamyar_cbs_statements',
        'hamyar_cbs_contracts',
        'hamyar_variations',
        'hamyar_adjustments',
        'hamyar_mrs',
        'hamyar_mivs',
        'hamyar_permits',
        'hamyar_daily_reports',
        'hamyar_qc_inspections',
        'hamyar_qc_ncrs',
        'hamyar_qc_lab_tests',
        'hamyar_qc_checklists',
        'hamyar_planning_activities',
        'hamyar_planning_reports',
        'hamyar_planning_delays',
        'hamyar_project_baselines',
        'hamyar_progress_trackings',
        'hamyar_periodic_plans',
        'hamyar_evm_periods',
        'hamyar_hse_work_permits',
        'hamyar_hse_incidents',
        'hamyar_hse_environmental',
        'hamyar_hse_periodic_reports',
        'hamyar_hse_plans',
        'hamyar_communications_chats',
        'hamyar_communications_meetings',
        'hamyar_communications_letters',
        'hamyar_official_letters',
        'hamyar_communications_conversations_v2',
        'hamyar_dcc_documents',
        'hamyar_dcc_transmittals',
        'delay_claims_list',
        'loss_claims_list',
        'hamyar_notifications',
        'hamyar_system_audit_logs',
        'system_admin_access',
        'hamyar_wbs'
      ];

      const snap = this.getKvSnapshotData();
      const nextData: Record<string, any> = {};
      for (const k of coreEmptyArrayKeys) {
        nextData[k] = [];
      }
      nextData.system_admin_seed_initialized_v7 = 'true';
      nextData.hamyar_purge_non_hr_data_v1 = 'true';

      if (options.keepHR) {
        for (const k of hrKeys) {
          const val = snap.data[k];
          if (val === undefined) {
            nextData[k] = [];
          } else if (Array.isArray(val) && (k === 'hamyar_hr_personnel' || k === 'system_admin_users' || k === 'system_admin_organizations')) {
            nextData[k] = val.map((item: any) =>
              item && typeof item === 'object' ? { ...item, projectIds: [] } : item
            );
          } else {
            nextData[k] = val;
          }
        }
      } else {
        this.deleteNonAdminCredentials();
        this.db.prepare("DELETE FROM hamyar_active_sessions WHERE LOWER(username) <> 'admin'").run();
        nextData.hamyar_hr_personnel = [];
        nextData.system_admin_organizations = [];
        nextData.hamyar_deleted_accounts = [];
        nextData.hamyar_deleted_personnel = [];
        nextData.system_admin_users = [
          {
            id: 'admin',
            username: 'admin',
            fullName: 'مدیر کل سیستم',
            orgId: 'SYSTEM',
            isActive: true,
            role: 'SYSTEM_ADMIN',
            password: '',
            hasPassword: true
          }
        ];
      }

      // Clear live realtime notifications table so wiped notifications never replay
      this.db.prepare('DELETE FROM hamyar_live_notifications').run();

      const replaceOut = this.replaceAllKvData(
        nextData,
        options.actorUsername || 'admin',
        options.clientId || '',
        { removeMissing: true, forceBump: true }
      );

      const now = Date.now();
      this.setMeta('factory_wiped_at', String(now));
      const wipeEpoch = this.bumpWipeEpoch();
      const kvRevision = this.getKvRevision();

      return {
        keysCount: replaceOut.keysCount,
        keyVersions: replaceOut.keyVersions,
        wipeEpoch,
        kvRevision,
        serverTime: now
      };
    });

    // Neutralize legacy JSON files on disk so a restart or migration can NEVER resurrect pre-wipe HR/project data
    try {
      const cleanSnap = this.buildFormattedBackupSnapshot();
      if (this.backupFilePath && fs.existsSync(this.backupFilePath)) {
        fs.writeFileSync(this.backupFilePath, cleanSnap.rawJson, 'utf8');
      }
      if (this.notifsFilePath && fs.existsSync(this.notifsFilePath)) {
        fs.writeFileSync(this.notifsFilePath, '[]', 'utf8');
      }
      if (!options.keepHR && this.sessionsFilePath && fs.existsSync(this.sessionsFilePath)) {
        fs.writeFileSync(this.sessionsFilePath, '{}', 'utf8');
      }
    } catch (err) {
      console.warn('[SQLite Wipe] Legacy JSON neutralization warning:', err);
    }

    return result;
  }

  // =========================================================================
  // SNAPSHOTS & POINT-IN-TIME ROLLBACK
  // =========================================================================
  public buildFormattedBackupSnapshot(): {
    snapshotObj: Record<string, any>;
    rawJson: string;
    checksum: string;
    keysCount: number;
    keyVersions: Record<string, number>;
    lastUpdated: number;
    kvRevision: number;
    wipeEpoch: number;
  } {
    const { data, keyVersions, keysCount, lastUpdated } = this.getKvSnapshotData();
    this.stripAndMigrateUsersInData(data, false);
    const checksum = computeDataChecksum(data);
    const kvRevision = this.getKvRevision();
    const wipeEpoch = this.getWipeEpoch();
    const now = Date.now();
    const snapshotObj = {
      version: '2.0.0-sqlite',
      integrityVersion: 'sha256-v1',
      appName: 'سامانه جامع مدیریت و کنترل پروژه همیار',
      exportDate: new Date(now).toISOString(),
      timestamp: now,
      checksum,
      kvRevision,
      wipeEpoch,
      stats: {
        totalKeys: keysCount,
        totalRecords: keysCount
      },
      keyVersions,
      data
    };
    const rawJson = JSON.stringify(snapshotObj, null, 2);
    return { snapshotObj, rawJson, checksum, keysCount, keyVersions, lastUpdated, kvRevision, wipeEpoch };
  }

  public createSnapshotRecord(label: string, triggerType: string, createdBy: string): BackupSnapshotMeta {
    return this.withTransaction(() => {
      const { rawJson, checksum, keysCount } = this.buildFormattedBackupSnapshot();
      const now = Date.now();
      const id = `snap_${now}_${crypto.randomBytes(4).toString('hex')}`;
      const sizeKB = Math.max(1, Math.round(Buffer.byteLength(rawJson, 'utf8') / 1024));

      this.db
        .prepare(
          `INSERT INTO hamyar_backup_snapshots (
            id, label, trigger_type, keys_count, size_kb, sha256, snapshot_json, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, label, triggerType, keysCount, sizeKB, checksum, rawJson, createdBy || 'system', now);

      this.pruneSnapshotsRetention(30);

      return {
        id,
        label,
        triggerType,
        keysCount,
        sizeKB,
        sha256: checksum,
        createdBy: createdBy || 'system',
        createdAt: now
      };
    });
  }

  private pruneSnapshotsRetention(maxKeep = 30) {
    const countRow = this.db.prepare('SELECT COUNT(*) as cnt FROM hamyar_backup_snapshots').get() as any;
    const total = Number(countRow?.cnt || 0);
    if (total <= maxKeep) return;

    this.db
      .prepare(
        `DELETE FROM hamyar_backup_snapshots
         WHERE id NOT IN (
           SELECT id FROM hamyar_backup_snapshots
           ORDER BY created_at DESC
           LIMIT ?
         )`
      )
      .run(maxKeep);
  }

  public listSnapshots(): BackupSnapshotMeta[] {
    const rows = this.db
      .prepare(
        `SELECT id, label, trigger_type, keys_count, size_kb, sha256, created_by, created_at
         FROM hamyar_backup_snapshots
         ORDER BY created_at DESC
         LIMIT 50`
      )
      .all() as any[];

    return rows.map((r) => ({
      id: String(r.id),
      label: String(r.label),
      triggerType: String(r.trigger_type),
      keysCount: Number(r.keys_count || 0),
      sizeKB: Number(r.size_kb || 0),
      sha256: String(r.sha256),
      createdBy: String(r.created_by || ''),
      createdAt: Number(r.created_at || 0)
    }));
  }

  public getSnapshotById(id: string): { meta: BackupSnapshotMeta; snapshotJson: string } | null {
    const r = this.db.prepare('SELECT * FROM hamyar_backup_snapshots WHERE id = ?').get(id) as any;
    if (!r) return null;
    return {
      meta: {
        id: String(r.id),
        label: String(r.label),
        triggerType: String(r.trigger_type),
        keysCount: Number(r.keys_count || 0),
        sizeKB: Number(r.size_kb || 0),
        sha256: String(r.sha256),
        createdBy: String(r.created_by || ''),
        createdAt: Number(r.created_at || 0)
      },
      snapshotJson: String(r.snapshot_json)
    };
  }

  public restoreSnapshotById(
    id: string,
    actorUsername: string,
    clientId: string
  ): { success: boolean; error?: string; safetySnapshotId?: string; restoredKeys?: number } {
    return this.withTransaction(() => {
      const target = this.getSnapshotById(id);
      if (!target) {
        return { success: false, error: 'نسخه پشتیبان درخواستی یافت نشد.' };
      }

      let parsed: any;
      try {
        parsed = JSON.parse(target.snapshotJson);
      } catch {
        return { success: false, error: 'ساختار داده نسخه پشتیبان خراب است.' };
      }

      if (!parsed || !parsed.data || typeof parsed.data !== 'object') {
        return { success: false, error: 'نسخه پشتیبان فاقد داده‌های معتبر است.' };
      }

      const actualChecksum = computeDataChecksum(parsed.data);
      if (target.meta.sha256 && actualChecksum !== target.meta.sha256) {
        return { success: false, error: 'بررسی یکپارچگی SHA-256 ناموفق بود؛ این اسنپ‌شات ممکن است دستکاری یا خراب شده باشد.' };
      }

      // Create pre-restore safety snapshot of current live database
      const currentStats = this.getKvStats();
      let safetySnapshotId: string | undefined;
      if (currentStats.keysCount > 0) {
        const safety = this.createSnapshotRecord(
          `پشتیبان خودکار پیش از بازگردانی (${target.meta.label})`,
          'PRE_RESTORE_AUTO',
          actorUsername || 'admin'
        );
        safetySnapshotId = safety.id;
      }

      this.stripAndMigrateUsersInData(parsed.data, false);
      const res = this.replaceAllKvData(parsed.data, actorUsername || 'admin', clientId || '', {
        removeMissing: true,
        forceBump: true
      });
      this.bumpWipeEpoch();

      return {
        success: true,
        safetySnapshotId,
        restoredKeys: res.keysCount
      };
    });
  }

  public deleteSnapshotById(id: string): boolean {
    const res = this.db.prepare('DELETE FROM hamyar_backup_snapshots WHERE id = ?').run(id);
    return Number(res.changes || 0) > 0;
  }

  public maybeCreatePeriodicSnapshot(): void {
    try {
      const stats = this.getKvStats();
      if (stats.keysCount === 0) return;
      const sixHoursMs = 6 * 60 * 60 * 1000;
      const now = Date.now();
      const latestAuto = this.db
        .prepare("SELECT created_at FROM hamyar_backup_snapshots WHERE trigger_type IN ('AUTO_PERIODIC', 'BOOT_AUTO') ORDER BY created_at DESC LIMIT 1")
        .get() as any;
      const lastAutoTime = Number(latestAuto?.created_at || 0);
      if (now - lastAutoTime >= sixHoursMs && stats.lastUpdated > lastAutoTime) {
        this.createSnapshotRecord('اسنپ‌شات خودکار دوره‌ای سرور', 'AUTO_PERIODIC', 'system-scheduler');
      }
    } catch {}
  }

  public close() {
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {}
    try {
      this.db.close();
    } catch {}
  }
}
