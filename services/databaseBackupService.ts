/**
 * Database Backup, Export, Restore and Server Synchronization Service
 * Supports JSON snapshots, SQL export for MySQL/PostgreSQL/SQLite,
 * and automated sync with a custom backend server.
 */

import { GlobalCacheService } from './globalCacheService';

export interface DatabaseBackupStats {
  totalKeys: number;
  totalRecords: number;
  totalSizeKB: number;
  lastBackupDate?: string;
  projectCount: number;
  userCount: number;
  statementCount: number;
  letterCount: number;
  meetingCount: number;
}

export interface DatabaseSnapshot {
  version: string;
  integrityVersion?: string;
  appName: string;
  exportDate: string;
  timestamp: number;
  checksum?: string;
  stats: DatabaseBackupStats;
  keyVersions?: Record<string, number>;
  wipeEpoch?: number;
  kvRevision?: number;
  data: Record<string, any>;
}

export interface ServerSnapshotMeta {
  id: string;
  label: string;
  triggerType: string;
  keysCount: number;
  sizeKB: number;
  sha256: string;
  createdBy: string;
  createdAt: number;
}

export interface SnapshotIntegrityResult {
  status: 'VALID' | 'INVALID' | 'LEGACY_NO_CHECKSUM';
  expectedChecksum?: string;
  actualChecksum?: string;
}

const SERVER_CONFIG_KEY = 'hamyar_custom_server_config';
const LAST_BACKUP_KEY = 'hamyar_last_backup_timestamp';
export const CLIENT_ID = (typeof window !== 'undefined' && (window as any).__hamyarClientId) ||
  ('client_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9));
if (typeof window !== 'undefined') (window as any).__hamyarClientId = CLIENT_ID;

export interface CustomServerConfig {
  serverUrl: string;
  apiKey?: string;
  autoSync: boolean;
  syncIntervalMinutes: number;
  lastSyncStatus?: 'SUCCESS' | 'FAILED' | 'IDLE';
  lastSyncTime?: string;
  lastSyncMessage?: string;
}

export interface DbStatusInfo {
  isServerAvailable: boolean;
  isDbConnected: boolean;
  status: 'CONNECTED' | 'DISCONNECTED' | 'SETUP_REQUIRED' | 'CONNECTING' | 'LOCAL_MODE' | 'SYNCING';
  recordsCount: number;
  engine?: string;
  snapshotsCount?: number;
  sizeKB?: number;
  serverHost?: string;
  dbuser?: string;
  dbname?: string;
  isConfigured?: boolean;
  lastSyncTime?: string;
  error?: string;
}

// Session keys that belong exclusively to the local browser window and must NEVER be synced to the shared database
export const EXCLUDED_SESSION_KEYS = new Set([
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
  'hamyar_selected_project_id',
  'hamyar_active_project_id',
  'hamyar_wipe_epoch',
  'hamyar_backup_etag'
]);

const JWT_STORAGE_KEY = 'hamyar_jwt_token';
let inMemoryAuthToken: string | null = null;

// Immediately purge any legacy persisted JWT from browser web storage
try {
  if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(JWT_STORAGE_KEY);
  if (typeof localStorage !== 'undefined') localStorage.removeItem(JWT_STORAGE_KEY);
} catch {}

const canonicalizeJson = (value: any): any => {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => canonicalizeJson(item));
  const sorted: Record<string, any> = {};
  for (const k of Object.keys(value).sort()) {
    if (value[k] !== undefined) {
      sorted[k] = canonicalizeJson(value[k]);
    }
  }
  return sorted;
};

// Pure-JS SHA-256 fallback for non-HTTPS LAN environments where crypto.subtle is unavailable
const sha256FallbackHex = (input: string): string => {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) W[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H).map((x) => x.toString(16).padStart(8, '0')).join('');
};

const computeSha256Hex = async (text: string): Promise<string> => {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
      const buf = new TextEncoder().encode(text);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {}
  return sha256FallbackHex(text);
};

const computeSnapshotDataSha256 = async (dataObj: Record<string, any>): Promise<string> => {
  return computeSha256Hex(JSON.stringify(canonicalizeJson(dataObj || {})));
};

const sanitizeUsersForStorageOrExport = (usersList: any[]): any[] => {
  if (!Array.isArray(usersList)) return usersList;
  return usersList.map((u: any) => {
    if (!u || typeof u !== 'object') return u;
    return {
      ...u,
      password: '',
      securityCode: '',
      hasPassword: u.hasPassword !== undefined ? Boolean(u.hasPassword) : true,
      hasSecurityCode: Boolean(u.hasSecurityCode)
    };
  });
};

const nativeStorageGetItem =
  typeof window !== 'undefined' && typeof Storage !== 'undefined'
    ? Storage.prototype.getItem
    : null;
const nativeStorageSetItem =
  typeof window !== 'undefined' && typeof Storage !== 'undefined'
    ? Storage.prototype.setItem
    : null;
const nativeStorageRemoveItem =
  typeof window !== 'undefined' && typeof Storage !== 'undefined'
    ? Storage.prototype.removeItem
    : null;

let autoSyncInitialized = false;
let autoSyncTimer: any = null;
let realtimePollTimer: any = null;
let debounceMutationTimer: any = null;
let isApplyingRemoteUpdate = false;
let lastNotifPollTime = 0;
let lastDataPollTime = 0;
let isPollingInProgress = false;
let hasPendingLocalSync = false;
let isSyncInFlight = false;
let activeDeltaSyncPromise: Promise<{ success: boolean; message: string; savedKeys?: number }> | null = null;
const dirtyKeys = new Map<string, 'SET' | 'DELETE'>();
let localKeyVersions: Record<string, number> = {};
let wipeGeneration = 0;

const WIPE_EPOCH_STORAGE_KEY = 'hamyar_wipe_epoch';
const BACKUP_ETAG_STORAGE_KEY = 'hamyar_backup_etag';

const getLocalBackupEtag = (): string => {
  try {
    const raw = nativeStorageGetItem
      ? nativeStorageGetItem.call(localStorage, BACKUP_ETAG_STORAGE_KEY)
      : localStorage.getItem(BACKUP_ETAG_STORAGE_KEY);
    return raw ? String(raw).trim() : '';
  } catch {
    return '';
  }
};

const setLocalBackupEtag = (etag: string | null) => {
  try {
    if (!etag) {
      if (nativeStorageRemoveItem) nativeStorageRemoveItem.call(localStorage, BACKUP_ETAG_STORAGE_KEY);
      else localStorage.removeItem(BACKUP_ETAG_STORAGE_KEY);
    } else {
      if (nativeStorageSetItem) nativeStorageSetItem.call(localStorage, BACKUP_ETAG_STORAGE_KEY, etag);
      else localStorage.setItem(BACKUP_ETAG_STORAGE_KEY, etag);
    }
  } catch {}
};

const getLocalWipeEpoch = (): number => {
  try {
    const raw = nativeStorageGetItem
      ? nativeStorageGetItem.call(localStorage, WIPE_EPOCH_STORAGE_KEY)
      : localStorage.getItem(WIPE_EPOCH_STORAGE_KEY);
    const n = Number(raw || 0);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
};

const setLocalWipeEpoch = (epoch: number | undefined | null): void => {
  const n = Number(epoch || 0);
  if (!Number.isFinite(n) || n <= 0) return;
  try {
    const writer = nativeStorageSetItem || localStorage.setItem;
    writer.call(localStorage, WIPE_EPOCH_STORAGE_KEY, String(n));
  } catch {}
};

let currentDbStatus: DbStatusInfo = {
  isServerAvailable: false,
  isDbConnected: false,
  status: 'LOCAL_MODE',
  recordsCount: 0
};

export const DatabaseBackupService = {
  // Get all Hamyar-related keys from localStorage (excluding user session keys)
  getAllHamyarKeys: (): string[] => {
    const extraKnownKeys = new Set([
      'delay_claims_list',
      'loss_claims_list',
      'project_delays',
      'project_losses'
    ]);
    const internalMigrationFlags = new Set([
      'hamyar_purge_non_hr_data_v1',
      'system_admin_seed_initialized_v7'
    ]);
    const keySet = new Set<string>();
    const addIfBusinessKey = (key: string | null | undefined) => {
      if (
        key &&
        !EXCLUDED_SESSION_KEYS.has(key) &&
        !internalMigrationFlags.has(key) &&
        (
          key.startsWith('hamyar_') ||
          key.startsWith('system_admin_') ||
          key.startsWith('dcc_') ||
          key.startsWith('hse_') ||
          key.startsWith('ptr_') ||
          extraKnownKeys.has(key)
        )
      ) {
        keySet.add(key);
      }
    };
    for (let i = 0; i < localStorage.length; i++) {
      addIfBusinessKey(localStorage.key(i));
    }
    for (const overflowKey of GlobalCacheService.getOverflowKeys()) {
      addIfBusinessKey(overflowKey);
    }
    return Array.from(keySet);
  },

  // Calculate stats on current database storage
  getStats: (): DatabaseBackupStats => {
    const keys = DatabaseBackupService.getAllHamyarKeys();
    let totalChars = 0;
    let totalRecords = 0;

    let projectCount = 0;
    let userCount = 0;
    let statementCount = 0;
    let letterCount = 0;
    let meetingCount = 0;

    keys.forEach(k => {
      const val = localStorage.getItem(k) || '';
      totalChars += (k.length + val.length);
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed)) {
          totalRecords += parsed.length;
          if (k.includes('project')) projectCount += parsed.length;
          if (k.includes('user') || k === 'hamyar_hr_personnel') userCount += parsed.length;
          if (k.includes('statement')) statementCount += parsed.length;
          if (k.includes('letter')) letterCount += parsed.length;
          if (k.includes('meeting')) meetingCount += parsed.length;
        } else if (typeof parsed === 'object' && parsed !== null) {
          totalRecords += 1;
        }
      } catch {
        totalRecords += 1;
      }
    });

    const lastBackup = localStorage.getItem(LAST_BACKUP_KEY);

    return {
      totalKeys: keys.length,
      totalRecords,
      totalSizeKB: Math.round((totalChars * 2) / 1024), // UTF-16 approx 2 bytes/char
      lastBackupDate: lastBackup || undefined,
      projectCount,
      userCount,
      statementCount,
      letterCount,
      meetingCount
    };
  },

  // Export full database as a structured JSON snapshot (with zero plaintext credentials)
  createSnapshot: (): DatabaseSnapshot => {
    const keys = DatabaseBackupService.getAllHamyarKeys();
    const data: Record<string, any> = {};

    keys.forEach(k => {
      const raw = localStorage.getItem(k);
      if (raw !== null) {
        try {
          const parsed = JSON.parse(raw);
          data[k] = k === 'system_admin_users' ? sanitizeUsersForStorageOrExport(parsed) : parsed;
        } catch {
          data[k] = raw;
        }
      }
    });

    const stats = DatabaseBackupService.getStats();
    const now = new Date();
    const snapshot: DatabaseSnapshot = {
      version: '2.0.0',
      integrityVersion: 'sha256-v1',
      appName: 'سامانه جامع مدیریت و کنترل پروژه همیار',
      exportDate: now.toLocaleString('fa-IR'),
      timestamp: now.getTime(),
      stats,
      data
    };

    localStorage.setItem(LAST_BACKUP_KEY, now.toISOString());
    return snapshot;
  },

  createVerifiedSnapshot: async (): Promise<DatabaseSnapshot> => {
    const snapshot = DatabaseBackupService.createSnapshot();
    snapshot.checksum = await computeSnapshotDataSha256(snapshot.data);
    return snapshot;
  },

  verifySnapshotIntegrity: async (snapshot: DatabaseSnapshot | null | undefined): Promise<SnapshotIntegrityResult> => {
    if (!snapshot || !snapshot.data || typeof snapshot.data !== 'object') {
      return { status: 'INVALID' };
    }
    const expected = (snapshot.checksum || '').trim().toLowerCase();
    if (!expected) {
      return { status: 'LEGACY_NO_CHECKSUM' };
    }
    const canonicalActual = (await computeSnapshotDataSha256(snapshot.data)).toLowerCase();
    if (canonicalActual === expected) {
      return { status: 'VALID', expectedChecksum: expected, actualChecksum: canonicalActual };
    }
    const rawActual = (await computeSha256Hex(JSON.stringify(snapshot.data))).toLowerCase();
    if (rawActual === expected) {
      return { status: 'VALID', expectedChecksum: expected, actualChecksum: rawActual };
    }
    return { status: 'INVALID', expectedChecksum: expected, actualChecksum: canonicalActual };
  },

  // Trigger download of SHA-256 verified JSON backup file
  downloadJSONBackup: async () => {
    const snapshot = await DatabaseBackupService.createVerifiedSnapshot();
    const jsonStr = JSON.stringify(snapshot, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `hamyar-database-backup-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  // Export as SQL DDL/DML script for PostgreSQL / MySQL
  exportAsSQL: (): string => {
    const snapshot = DatabaseBackupService.createSnapshot();
    const sqlLines: string[] = [];

    sqlLines.push('-- ==========================================================');
    sqlLines.push('-- Hamyar Project Management System - Database Dump');
    sqlLines.push(`-- Export Date: ${snapshot.exportDate} (Timestamp: ${snapshot.timestamp})`);
    sqlLines.push(`-- Total Keys: ${snapshot.stats.totalKeys}, Total Records: ${snapshot.stats.totalRecords}`);
    sqlLines.push('-- Compatible with PostgreSQL, MySQL 8+, SQLite');
    sqlLines.push('-- ==========================================================\n');

    sqlLines.push('-- Table: app_key_value_store (Primary storage for document collections)');
    sqlLines.push('CREATE TABLE IF NOT EXISTS hamyar_key_value_store (');
    sqlLines.push('    key_name VARCHAR(190) PRIMARY KEY,');
    sqlLines.push('    json_data LONGTEXT NOT NULL,');
    sqlLines.push('    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
    sqlLines.push(');\n');

    sqlLines.push('-- Table: system_projects');
    sqlLines.push('CREATE TABLE IF NOT EXISTS system_projects (');
    sqlLines.push('    id VARCHAR(100) PRIMARY KEY,');
    sqlLines.push('    title VARCHAR(255) NOT NULL,');
    sqlLines.push('    contract_number VARCHAR(100),');
    sqlLines.push('    employer_name VARCHAR(255),');
    sqlLines.push('    consultant_name VARCHAR(255),');
    sqlLines.push('    contractor_name VARCHAR(255),');
    sqlLines.push('    raw_json LONGTEXT,');
    sqlLines.push('    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP');
    sqlLines.push(');\n');

    Object.entries(snapshot.data).forEach(([key, value]) => {
      const safeVal = key === 'system_admin_users' ? sanitizeUsersForStorageOrExport(value) : value;
      const escapedJson = JSON.stringify(safeVal).replace(/\\/g, '\\\\').replace(/'/g, "''");
      const escapedKey = key.replace(/\\/g, '\\\\').replace(/'/g, "''");
      sqlLines.push(`REPLACE INTO hamyar_key_value_store (key_name, json_data) VALUES ('${escapedKey}', '${escapedJson}');`);
    });

    return sqlLines.join('\n');
  },

  // Trigger download of SQL script
  downloadSQLScript: () => {
    const sql = DatabaseBackupService.exportAsSQL();
    const blob = new Blob([sql], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `hamyar-database-dump-${dateStr}.sql`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  // Restore database from JSON backup object (safeguards user session and credentials)
  restoreFromSnapshot: (
    snapshot: DatabaseSnapshot,
    mode: 'MERGE' | 'OVERWRITE' = 'MERGE',
    options?: { fromRemotePull?: boolean }
  ): { success: boolean; message: string; restoredKeys: number } => {
    if (!snapshot || !snapshot.data || typeof snapshot.data !== 'object') {
      return { success: false, message: 'فایل پشتیبان نامعتبر است یا فاقد داده‌های سیستمی می‌باشد.', restoredKeys: 0 };
    }

    const prevApplyingRemote = isApplyingRemoteUpdate;
    if (options?.fromRemotePull) {
      isApplyingRemoteUpdate = true;
    }

    let mutatedKeysCount = 0;
    const rawGet = (k: string) =>
      nativeStorageGetItem ? nativeStorageGetItem.call(localStorage, k) : localStorage.getItem(k);

    try {
      if (mode === 'OVERWRITE') {
        const snapshotKeys = new Set(Object.keys(snapshot.data));
        const existingKeys = DatabaseBackupService.getAllHamyarKeys();
        // Only remove business data keys that no longer exist in the authoritative snapshot!
        existingKeys.forEach(k => {
          if (!EXCLUDED_SESSION_KEYS.has(k) && !snapshotKeys.has(k)) {
            localStorage.removeItem(k);
            mutatedKeysCount++;
          }
        });
      }

      const getMergeItemTimestamp = (it: any): number => {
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
      };

      let restoredCount = 0;
      Object.entries(snapshot.data).forEach(([k, val]) => {
        // Absolute guarantee: never overwrite login session or browser configs
        if (EXCLUDED_SESSION_KEYS.has(k)) {
          return;
        }
        let cleanVal: any = val;
        if (k === 'system_admin_users' && Array.isArray(val)) {
          cleanVal = sanitizeUsersForStorageOrExport(val);
        } else if (k === 'hamyar_cbs_nodes' && Array.isArray(val)) {
          const seenIds = new Set<string>();
          cleanVal = val.map((n: any, idx: number) => {
            if (!n || typeof n !== 'object') return n;
            const rawId = String(n.id || `node_auto_${n.projectId || 'proj'}_${n.code || idx}_${idx}`);
            if (seenIds.has(rawId)) {
              const uniqueId = `${rawId}_dup${idx}`;
              seenIds.add(uniqueId);
              return { ...n, id: uniqueId };
            }
            seenIds.add(rawId);
            return n;
          });
        }

        // In MERGE mode, when pulling from remote server, only merge local items if the key has unsynced local mutations (dirtyKeys.has(k)).
        // Otherwise, the server database is authoritative so deletions and edits made by other users (e.g. Employer/Admin) are preserved.
        if (mode === 'MERGE' && Array.isArray(cleanVal) && (!options?.fromRemotePull || dirtyKeys.has(k))) {
          try {
            const localRaw = localStorage.getItem(k);
            if (localRaw) {
              const localList = JSON.parse(localRaw);
              if (Array.isArray(localList) && localList.length > 0) {
                const isKeyDirty = dirtyKeys.has(k);
                const mergedMap = new Map<string, any>();
                const localById = new Map<string, any>();
                localList.forEach(item => {
                  const id = item?.id || item?.serialNumber || item?.number;
                  if (id) localById.set(String(id), item);
                });

                cleanVal.forEach(remoteItem => {
                  const id = remoteItem?.id || remoteItem?.serialNumber || remoteItem?.number;
                  if (!id) return;
                  const keyStr = String(id);
                  const localItem = localById.get(keyStr);
                  if (localItem) {
                    const localWfLen = Array.isArray(localItem?.workflowHistory) ? localItem.workflowHistory.length : 0;
                    const remoteWfLen = Array.isArray(remoteItem?.workflowHistory) ? remoteItem.workflowHistory.length : 0;
                    const localTs = getMergeItemTimestamp(localItem);
                    const remoteTs = getMergeItemTimestamp(remoteItem);
                    if (localWfLen > remoteWfLen || localTs > remoteTs) {
                      mergedMap.set(keyStr, localItem);
                      return;
                    }
                  }
                  mergedMap.set(keyStr, remoteItem);
                });

                if (isKeyDirty || !options?.fromRemotePull) {
                  localById.forEach((localItem, keyStr) => {
                    if (!mergedMap.has(keyStr)) {
                      mergedMap.set(keyStr, localItem);
                    }
                  });
                }

                cleanVal = k === 'system_admin_users'
                  ? sanitizeUsersForStorageOrExport(Array.from(mergedMap.values()))
                  : Array.from(mergedMap.values());
              }
            }
          } catch {}
        }

        const stringified = typeof cleanVal === 'string' ? cleanVal : JSON.stringify(cleanVal);
        if (rawGet(k) !== stringified) {
          localStorage.setItem(k, stringified);
          mutatedKeysCount++;
        }
        restoredCount++;
      });

      // Enforce timestamped tombstones in MERGE mode so old backups never resurrect deleted accounts/personnel
      if (mode === 'MERGE') {
        try {
          const delAccRaw = localStorage.getItem('hamyar_deleted_accounts');
          const delAccList = delAccRaw ? JSON.parse(delAccRaw) : [];
          const usersRaw = localStorage.getItem('system_admin_users');
          if (Array.isArray(delAccList) && delAccList.length > 0 && usersRaw) {
            const users = JSON.parse(usersRaw);
            if (Array.isArray(users)) {
              const filtered = users.filter((u: any) => {
                const uId = String(u?.id || '').trim();
                const uName = String(u?.username || '').trim().toLowerCase();
                const uUpdatedAt = Number(u?.updatedAt || 0);
                const t = delAccList.find((d: any) =>
                  (d?.id && String(d.id).trim() === uId) ||
                  (d?.username && String(d.username).trim().toLowerCase() === uName)
                );
                return !t || uUpdatedAt > Number(t.deletedAt || 0);
              });
              localStorage.setItem('system_admin_users', JSON.stringify(filtered));
            }
          }
        } catch {}
        try {
          const delPersRaw = localStorage.getItem('hamyar_deleted_personnel');
          const delPersList = delPersRaw ? JSON.parse(delPersRaw) : [];
          const hrRaw = localStorage.getItem('hamyar_hr_personnel');
          if (Array.isArray(delPersList) && delPersList.length > 0 && hrRaw) {
            const hrList = JSON.parse(hrRaw);
            if (Array.isArray(hrList)) {
              const normDigits = (v?: string) => String(v || '').replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).trim();
              const filtered = hrList.filter((p: any) => {
                const pId = String(p?.id || '').trim();
                const pCode = normDigits(p?.personnelCode).toLowerCase();
                const pNat = normDigits(p?.nationalCode).replace(/[\s-]/g, '');
                const pUpdatedAt = Number(p?.updatedAt || 0);
                const t = delPersList.find((d: any) =>
                  (d?.id && String(d.id).trim() === pId) ||
                  (d?.personnelCode && pCode && normDigits(d.personnelCode).toLowerCase() === pCode) ||
                  (d?.nationalCode && pNat && normDigits(d.nationalCode).replace(/[\s-]/g, '') === pNat)
                );
                return !t || pUpdatedAt > Number(t.deletedAt || 0);
              });
              localStorage.setItem('hamyar_hr_personnel', JSON.stringify(filtered));
            }
          }
        } catch {}
      }

      if (mode === 'OVERWRITE') {
        // Ensure core keys exist as explicit empty arrays when omitted from a freshly wiped snapshot so legacy fallbacks never trigger
        const fallbackEmptyKeys = ['hamyar_projects', 'hamyar_hr_personnel', 'system_admin_organizations'];
        fallbackEmptyKeys.forEach((k) => {
          if (localStorage.getItem(k) === null) {
            localStorage.setItem(k, '[]');
          }
        });
      }

      if (snapshot.wipeEpoch !== undefined && snapshot.wipeEpoch !== null) {
        setLocalWipeEpoch(snapshot.wipeEpoch);
      }

      if (rawGet('system_admin_seed_initialized_v7') !== 'true') {
        localStorage.setItem('system_admin_seed_initialized_v7', 'true');
      }
      if (rawGet('hamyar_purge_non_hr_data_v1') !== 'true') {
        localStorage.setItem('hamyar_purge_non_hr_data_v1', 'true');
      }

      if (mutatedKeysCount > 0 || !options?.fromRemotePull) {
        GlobalCacheService.invalidate();
        window.dispatchEvent(new CustomEvent('hamyar_database_restored'));
        window.dispatchEvent(new CustomEvent('hamyar_remote_sync_completed', { detail: Object.keys(snapshot.data) }));
        window.dispatchEvent(new Event('storage'));
        window.dispatchEvent(new CustomEvent('hr-personnel-updated'));
        window.dispatchEvent(new CustomEvent('users-updated'));
        window.dispatchEvent(new CustomEvent('organizations-updated'));
        window.dispatchEvent(new CustomEvent('projects-updated'));
        window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: '' } }));
        window.dispatchEvent(new CustomEvent('user-changed'));
      }

      return {
        success: true,
        message: `اطلاعات پایگاه داده با موفقیت بازیابی شد (${restoredCount} بخش اطلاعاتی).`,
        restoredKeys: restoredCount
      };
    } catch (err: any) {
      return {
        success: false,
        message: `خطا در بازیابی اطلاعات: ${err?.message || 'خطای ناشناخته'}`,
        restoredKeys: 0
      };
    } finally {
      isApplyingRemoteUpdate = prevApplyingRemote;
    }
  },

  // Wipe / Factory Reset all application data (System Admin only)
  wipeAllApplicationData: async (options?: { keepHR?: boolean }): Promise<{ success: boolean; message: string; clearedKeys: number }> => {
    const keepHR = Boolean(options?.keepHR);
    const prevApplyingRemote = isApplyingRemoteUpdate;
    try {
      // 1. Advance wipeGeneration to invalidate any in-flight pollRealtime responses immediately
      wipeGeneration++;

      // 2. Cancel scheduled debounced syncs and wait for any in-flight sync to settle so it cannot write stale pre-wipe data AFTER the server wipe
      if (debounceMutationTimer) {
        clearTimeout(debounceMutationTimer);
        debounceMutationTimer = null;
      }
      hasPendingLocalSync = false;
      dirtyKeys.clear();
      setLocalBackupEtag(null);

      if (activeDeltaSyncPromise) {
        await activeDeltaSyncPromise.catch(() => {});
      }
      let waitCycles = 0;
      while (isSyncInFlight && waitCycles < 30) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        waitCycles++;
      }

      // 3. Server-first authoritative wipe (takes safety snapshot before wipe). NEVER report success if server wipe failed!
      const token = DatabaseBackupService.getAuthToken();
      const cleanUrl = DatabaseBackupService.getCleanServerUrl();
      let serverRes: {
        success: boolean;
        error?: string;
        wipeEpoch?: number;
        keyVersions?: Record<string, number>;
        serverTime?: number;
        keysCount?: number;
      } | null = null;

      if (cleanUrl && token && !token.startsWith('bootstrap_admin_')) {
        serverRes = await DatabaseBackupService.wipeServerDatabase(keepHR);
        if (!serverRes.success) {
          return {
            success: false,
            message: serverRes.error || 'خطا در پاک‌سازی پایگاه داده سرور. عملیات لغو شد تا اطلاعات قبلی پس از ورود مجدد بازنگردد.',
            clearedKeys: 0
          };
        }
      }

      // 4. Wipe localStorage inside isApplyingRemoteUpdate guard so Storage.prototype hooks NEVER mark keys dirty or trigger debounced syncs
      isApplyingRemoteUpdate = true;

      const hrKeys = new Set([
        'hamyar_hr_personnel',
        'system_admin_users',
        'system_admin_organizations',
        'hamyar_deleted_accounts',
        'hamyar_deleted_personnel'
      ]);

      const allKeys = DatabaseBackupService.getAllHamyarKeys();
      let clearedCount = 0;

      allKeys.forEach(k => {
        if (EXCLUDED_SESSION_KEYS.has(k)) return;
        if (keepHR && hrKeys.has(k)) return;
        localStorage.removeItem(k);
        clearedCount++;
      });

      // Explicitly set empty arrays for core collections so no legacy fallback re-populates
      const coreArrayKeys = [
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
        'hamyar_finance_bonds',
        'hamyar_finance_tax_records',
        'hamyar_finance_journals',
        'hamyar_finance_expenses',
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
        'hamyar_communications_conversations_v2',
        'hamyar_communications_messages_v2',
        'hamyar_communications_meetings',
        'hamyar_communications_letters',
        'hamyar_official_letters',
        'hamyar_drawings',
        'hamyar_dcc_custom_docs',
        'hamyar_dcc_documents',
        'hamyar_dcc_transmittals',
        'delay_claims_list',
        'hamyar_delay_claims',
        'loss_claims_list',
        'hamyar_loss_claims',
        'hamyar_contractor_statements',
        'hamyar_notifications',
        'hamyar_system_audit_logs',
        'system_admin_access'
      ];

      coreArrayKeys.forEach(k => {
        localStorage.setItem(k, '[]');
      });

      localStorage.removeItem('hamyar_selected_project_id');
      localStorage.removeItem('selected_project_id');

      if (!keepHR) {
        // Complete raw factory reset across ALL modules including HR & Organizations
        // Keep only the System Admin ('admin') metadata (credentials reside safely on server)
        const adminOnlyUsers = [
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
        localStorage.setItem('hamyar_hr_personnel', '[]');
        localStorage.setItem('system_admin_organizations', '[]');
        localStorage.setItem('hamyar_deleted_accounts', '[]');
        localStorage.setItem('hamyar_deleted_personnel', '[]');
        localStorage.setItem('system_admin_users', JSON.stringify(adminOnlyUsers));
      } else {
        // Keep HR & Orgs, but strip stale projectIds since all projects were wiped
        try {
          const rawOrgs = localStorage.getItem('system_admin_organizations');
          if (rawOrgs) {
            const orgs = JSON.parse(rawOrgs);
            if (Array.isArray(orgs)) {
              localStorage.setItem('system_admin_organizations', JSON.stringify(orgs.map((o: any) => ({ ...o, projectIds: [] }))));
            }
          }
          const rawUsers = localStorage.getItem('system_admin_users');
          if (rawUsers) {
            const users = JSON.parse(rawUsers);
            if (Array.isArray(users)) {
              localStorage.setItem('system_admin_users', JSON.stringify(users.map((u: any) => ({ ...u, projectIds: [] }))));
            }
          }
          const rawHr = localStorage.getItem('hamyar_hr_personnel');
          if (rawHr) {
            const hrList = JSON.parse(rawHr);
            if (Array.isArray(hrList)) {
              localStorage.setItem('hamyar_hr_personnel', JSON.stringify(hrList.map((p: any) => ({ ...p, projectIds: [] }))));
            }
          }
        } catch {}
      }

      // Ensure seed flags stay marked so reload never re-seeds sample data
      localStorage.setItem('system_admin_seed_initialized_v7', 'true');
      localStorage.setItem('hamyar_purge_non_hr_data_v1', 'true');

      if (debounceMutationTimer) {
        clearTimeout(debounceMutationTimer);
        debounceMutationTimer = null;
      }
      hasPendingLocalSync = false;
      dirtyKeys.clear();
      localKeyVersions = serverRes?.keyVersions && typeof serverRes.keyVersions === 'object'
        ? { ...serverRes.keyVersions }
        : {};
      setLocalWipeEpoch(serverRes?.wipeEpoch || Date.now());
      const syncWatermark = serverRes?.serverTime || Date.now();
      lastDataPollTime = syncWatermark;
      lastNotifPollTime = syncWatermark;

      isApplyingRemoteUpdate = prevApplyingRemote;
      GlobalCacheService.clearAll();

      window.dispatchEvent(new CustomEvent('hamyar_database_restored'));
      window.dispatchEvent(new CustomEvent('hamyar_remote_sync_completed', { detail: coreArrayKeys }));
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new CustomEvent('hr-personnel-updated'));
      window.dispatchEvent(new CustomEvent('users-updated'));
      window.dispatchEvent(new CustomEvent('organizations-updated'));
      window.dispatchEvent(new CustomEvent('projects-updated'));
      window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: '' } }));
      window.dispatchEvent(new CustomEvent('user-changed'));

      return {
        success: true,
        message: keepHR
          ? 'کلیه اطلاعات تمامی بخش‌ها (به جز منابع انسانی و سازمان‌ها) در کلاینت و پایگاه داده سرور با موفقیت حذف و نرم‌افزار خام شد.'
          : 'کلیه اطلاعات تمامی بخش‌ها به صورت کامل در کلاینت و پایگاه داده سرور حذف شد و نرم‌افزار برای شروع ثبت اطلاعات جدید کاملاً خام و آماده گردید.',
        clearedKeys: clearedCount
      };
    } catch (err: any) {
      return {
        success: false,
        message: `خطا در حذف اطلاعات: ${err?.message || 'خطای ناشناخته'}`,
        clearedKeys: 0
      };
    } finally {
      isApplyingRemoteUpdate = prevApplyingRemote;
    }
  },

  // Server Configuration management
  getServerConfig: (): CustomServerConfig => {
    const raw = localStorage.getItem(SERVER_CONFIG_KEY);
    const defaultUrl =
      typeof window !== 'undefined' && window.location.origin.startsWith('http')
        ? window.location.origin
        : '';
    const hostname =
      typeof window !== 'undefined' ? (window.location.hostname || '').toLowerCase() : '';
    const isManagedSameOrigin =
      Boolean(defaultUrl) &&
      (hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname.endsWith('.run.app'));

    if (!raw) {
      return {
        serverUrl: defaultUrl,
        apiKey: '',
        autoSync: true,
        syncIntervalMinutes: 15,
        lastSyncStatus: 'IDLE'
      };
    }
    try {
      const parsed = JSON.parse(raw);
      if (isManagedSameOrigin) {
        parsed.serverUrl = defaultUrl;
        if (parsed.autoSync === undefined || parsed.autoSync === false) {
          parsed.autoSync = true;
        }
      } else if (!parsed.serverUrl && defaultUrl) {
        parsed.serverUrl = defaultUrl;
      }
      if (parsed.autoSync === undefined) {
        parsed.autoSync = true;
      }
      return parsed;
    } catch {
      return {
        serverUrl: defaultUrl,
        apiKey: '',
        autoSync: true,
        syncIntervalMinutes: 15,
        lastSyncStatus: 'IDLE'
      };
    }
  },

  saveServerConfig: (config: CustomServerConfig) => {
    localStorage.setItem(SERVER_CONFIG_KEY, JSON.stringify(config));
    window.dispatchEvent(new CustomEvent('hamyar_server_config_updated', { detail: config }));
  },

  // --- Auth Token & Headers Helpers (In-Memory Bearer + HttpOnly Cookie) ---
  getAuthToken: (): string | null => {
    return inMemoryAuthToken;
  },

  setAuthToken: (token: string | null) => {
    inMemoryAuthToken = token ? String(token).trim() : null;
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(JWT_STORAGE_KEY);
      if (typeof localStorage !== 'undefined') localStorage.removeItem(JWT_STORAGE_KEY);
    } catch {}
  },

  getAuthHeaders: (extra?: Record<string, string>): Record<string, string> => {
    const token = DatabaseBackupService.getAuthToken();
    const cfg = DatabaseBackupService.getServerConfig();
    const bearer = token || cfg.apiKey || '';
    return {
      'Content-Type': 'application/json',
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(extra || {})
    };
  },

  getCleanServerUrl: (): string => {
    const defaultUrl =
      typeof window !== 'undefined' && window.location.origin.startsWith('http')
        ? window.location.origin.replace(/\/+$/, '')
        : '';
    const hostname =
      typeof window !== 'undefined' ? (window.location.hostname || '').toLowerCase() : '';
    if (
      defaultUrl &&
      (hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname.endsWith('.run.app'))
    ) {
      return defaultUrl;
    }
    const cfg = DatabaseBackupService.getServerConfig();
    const raw = (cfg.serverUrl || '').trim().replace(/\/+$/, '');
    if (raw) return raw;
    return defaultUrl;
  },

  // --- Server-Side Authentication Endpoints ---
  loginWithServer: async (
    username: string,
    password: string
  ): Promise<{
    success: boolean;
    token?: string;
    sessionToken?: string;
    mustChangePassword?: boolean;
    setupRequired?: boolean;
    user?: any;
    error?: string;
  }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    const unameTrim = String(username || '').trim();
    const unameLower = unameTrim.toLowerCase();

    const buildBootstrapAdminFallback = () => {
      const bootstrapToken = 'bootstrap_admin_' + Date.now();
      const sessionToken = 'sess_bootstrap_' + Date.now();
      DatabaseBackupService.setAuthToken(bootstrapToken);
      return {
        success: true,
        token: bootstrapToken,
        sessionToken,
        mustChangePassword: false,
        setupRequired: true,
        user: {
          id: 'admin',
          username: 'admin',
          fullName: 'مدیر کل سیستم',
          role: 'SYSTEM_ADMIN',
          orgId: 'SYSTEM',
          jobLevel: 'مدیر ارشد سازمان',
          jobTitle: 'مدیر کل سامانه',
          department: 'مدیریت ارشد',
          projectIds: [],
          permissions: [],
          isActive: true
        }
      };
    };

    if (!cleanUrl) {
      if (unameLower === 'admin' && password === 'admin') {
        return buildBootstrapAdminFallback();
      }
      return { success: false, error: 'آدرس سرور در دسترس نیست.' };
    }

    const tryLoginEndpoint = async (endpointUrl: string) => {
      const res = await fetch(endpointUrl, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: unameTrim, password })
      });
      const text = await res.text().catch(() => '');
      let data: any = null;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = null;
      }
      return { res, data };
    };

    try {
      let { res, data } = await tryLoginEndpoint(`${cleanUrl}/api/auth/login`);

      // If .htaccess rewrite is not active on the custom domain or returned non-JSON, retry direct index.php?action=auth-login
      if (res.status === 404 || res.status === 405 || data === null) {
        try {
          const fallbackAttempt = await tryLoginEndpoint(`${cleanUrl}/api/index.php?action=auth-login`);
          res = fallbackAttempt.res;
          data = fallbackAttempt.data;
        } catch {}
      }

      if (res.ok && data && data.success && data.token) {
        DatabaseBackupService.setAuthToken(data.token);
        return data;
      }

      // If the user is logging in as System Admin ('admin' / 'admin') for initial setup and the server
      // returned a 500 internal error (e.g. unconfigured MySQL database on initial deployment), allow bootstrap admin login
      if (
        unameLower === 'admin' &&
        password === 'admin' &&
        (res.status >= 500 || res.status === 404 || data === null || String(data?.error || '').includes('خطای داخلی سرور'))
      ) {
        return buildBootstrapAdminFallback();
      }

      return {
        success: false,
        error: data?.error || 'نام کاربری یا کلمه عبور اشتباه است.'
      };
    } catch {
      if (unameLower === 'admin' && password === 'admin') {
        return buildBootstrapAdminFallback();
      }
      return {
        success: false,
        error: 'امکان برقراری ارتباط امن با سرور احراز هویت وجود ندارد.'
      };
    }
  },

  verifyServerSession: async (): Promise<{ valid: boolean; user?: any; reason?: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    const token = DatabaseBackupService.getAuthToken();
    if (!cleanUrl) return { valid: false, reason: 'AUTH_REQUIRED' };
    if (token && token.startsWith('bootstrap_admin_')) {
      return {
        valid: true,
        user: {
          id: 'admin',
          username: 'admin',
          fullName: 'مدیر کل سیستم',
          role: 'SYSTEM_ADMIN',
          orgId: 'SYSTEM',
          mustChangePassword: false
        }
      };
    }

    try {
      let res = await fetch(`${cleanUrl}/api/auth/me`, {
        method: 'GET',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders()
      });
      if (res.status === 404) {
        res = await fetch(`${cleanUrl}/api/index.php?action=auth-me`, {
          method: 'GET',
          credentials: 'include',
          headers: DatabaseBackupService.getAuthHeaders()
        });
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (typeof data.token === 'string' && data.token.trim()) {
          DatabaseBackupService.setAuthToken(data.token.trim());
        }
        return { valid: true, user: data.user };
      }
      if (res.status === 401) {
        DatabaseBackupService.setAuthToken(null);
        return { valid: false, reason: data?.reason || 'INVALID_TOKEN' };
      }
      return { valid: Boolean(token) };
    } catch {
      // Offline/transient error: preserve session only if in-memory token was already verified
      return { valid: Boolean(token) };
    }
  },

  changePasswordOnServer: async (
    oldPassword: string,
    newPassword: string
  ): Promise<{ success: boolean; message?: string; error?: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    try {
      const res = await fetch(`${cleanUrl}/api/auth/change-password`, {
        method: 'POST',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: JSON.stringify({ oldPassword, newPassword })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true, message: data.message };
      }
      return { success: false, error: data?.error || 'خطا در تغییر رمز عبور.' };
    } catch {
      return { success: false, error: 'عدم ارتباط با سرور.' };
    }
  },

  verifyAdminPasswordOnServer: async (
    password: string,
    actionContext?: string
  ): Promise<{ success: boolean; verifiedAt?: number; error?: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!password) {
      return { success: false, error: 'لطفاً رمز ورود مدیر کل سیستم را وارد کنید.' };
    }
    try {
      const res = await fetch(`${cleanUrl}/api/auth/verify-admin-password`, {
        method: 'POST',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: JSON.stringify({ password, actionContext: actionContext || '' })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true, verifiedAt: data.verifiedAt || Date.now() };
      }
      return { success: false, error: data?.error || 'رمز ورود مدیر کل سیستم نادرست است.' };
    } catch {
      return { success: false, error: 'عدم برقراری ارتباط با سرور احراز هویت. لطفاً اتصال سرور را بررسی کنید.' };
    }
  },

  resetPasswordOnServer: async (
    targetUserId: string,
    targetUsername: string,
    newPassword: string
  ): Promise<{ success: boolean; message?: string; error?: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    try {
      const res = await fetch(`${cleanUrl}/api/auth/reset-password`, {
        method: 'POST',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: JSON.stringify({ targetUserId, targetUsername, newPassword })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true, message: data.message };
      }
      return { success: false, error: data?.error || 'خطا در تغییر رمز عبور کاربر.' };
    } catch {
      return { success: false, error: 'عدم ارتباط با سرور.' };
    }
  },

  setUserCredentialsOnServer: async (payload: {
    id?: string;
    username: string;
    fullName?: string;
    role?: string;
    orgId?: string;
    isActive?: boolean;
    password?: string;
    securityCode?: string;
  }): Promise<{ success: boolean; error?: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl || !DatabaseBackupService.getAuthToken()) {
      return { success: false, error: 'نشست احراز هویت معتبر نیست.' };
    }
    try {
      const res = await fetch(`${cleanUrl}/api/auth/set-credentials`, {
        method: 'POST',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true };
      }
      return { success: false, error: data?.error || 'خطا در ثبت مشخصات امنیتی کاربر در سرور.' };
    } catch {
      return { success: false, error: 'عدم ارتباط با سرور.' };
    }
  },

  forgotPasswordOnServer: async (
    username: string,
    fullName: string,
    securityCode: string,
    newPassword: string
  ): Promise<{ success: boolean; message?: string; error?: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    try {
      const res = await fetch(`${cleanUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, fullName, securityCode, newPassword })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true, message: data.message };
      }
      return { success: false, error: data?.error || 'اطلاعات بازیابی نادرست است.' };
    } catch {
      return { success: false, error: 'عدم ارتباط با سرور.' };
    }
  },

  wipeServerDatabase: async (keepHR: boolean): Promise<{
    success: boolean;
    error?: string;
    wipeEpoch?: number;
    keyVersions?: Record<string, number>;
    serverTime?: number;
    keysCount?: number;
  }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl || !DatabaseBackupService.getAuthToken()) {
      return { success: false, error: 'احراز هویت الزامی است.' };
    }
    try {
      const payload = JSON.stringify({ keepHR, clientId: CLIENT_ID });
      let res = await fetch(`${cleanUrl}/api/database/wipe`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: payload
      });
      if (res.status === 404 || res.status === 405) {
        res = await fetch(`${cleanUrl}/api/index.php?action=wipe`, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: DatabaseBackupService.getAuthHeaders(),
          body: payload
        });
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return {
          success: true,
          wipeEpoch: Number(data.wipeEpoch || 0) || undefined,
          keyVersions: data.keyVersions && typeof data.keyVersions === 'object' ? data.keyVersions : undefined,
          serverTime: Number(data.serverTime || 0) || undefined,
          keysCount: Number(data.keysCount || 0) || undefined
        };
      }
      return {
        success: false,
        error: data?.error || `پاک‌سازی پایگاه داده سرور ناموفق بود (کد وضعیت: ${res.status}).`
      };
    } catch {
      return { success: false, error: 'عدم ارتباط با سرور برای پاک‌سازی پایگاه داده.' };
    }
  },

  // Pull database from server and load into local storage (Requires Authenticated JWT)
  pullFromServer: async (mode: 'MERGE' | 'OVERWRITE' = 'OVERWRITE'): Promise<{ success: boolean; message: string; keysCount?: number }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl) {
      return { success: false, message: 'آدرس سرور یا وب‌سایت تنظیم نشده است.' };
    }
    if (!DatabaseBackupService.getAuthToken()) {
      return { success: false, message: 'احراز هویت الزامی است.' };
    }

    try {
      // Flush any pending local changes first so they reach the server before we pull the authoritative snapshot
      if (dirtyKeys.size > 0) {
        await DatabaseBackupService.flushPendingSync().catch(() => false);
      }
      const cacheBuster = `_t=${Date.now()}`;
      const hasLocalCore = Boolean(
        (nativeStorageGetItem ? nativeStorageGetItem.call(localStorage, 'system_admin_users') : localStorage.getItem('system_admin_users')) &&
        (nativeStorageGetItem ? nativeStorageGetItem.call(localStorage, 'hamyar_projects') : localStorage.getItem('hamyar_projects'))
      );
      const savedEtag = dirtyKeys.size === 0 && hasLocalCore ? getLocalBackupEtag() : '';
      const requestHeaders: Record<string, string> = {
        ...DatabaseBackupService.getAuthHeaders(),
        ...(savedEtag ? { 'If-None-Match': savedEtag } : {})
      };

      let res = await fetch(`${cleanUrl}/api/database/backup?${cacheBuster}`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: requestHeaders
      });
      if (res.status === 404) {
        res = await fetch(`${cleanUrl}/api/index.php?action=backup&${cacheBuster}`, {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          headers: requestHeaders
        });
      }

      if (res.status === 304) {
        return {
          success: true,
          message: 'اطلاعات محلی با آخرین نسخه پایگاه داده سرور کاملاً همگام است.',
          keysCount: 0
        };
      }

      if (res.status === 401) {
        return { success: false, message: 'نشست شما منقضی شده است.' };
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return { success: false, message: `سرور خطا اعلام کرد (${res.status}): ${errText}` };
      }

      const responseEtag = res.headers.get('ETag');
      const snapshot: DatabaseSnapshot & { setupRequired?: boolean; empty?: boolean } = await res.json();
      if (!snapshot || !snapshot.data) {
        return { success: false, message: 'داده‌های دریافت‌شده از سرور نامعتبر یا خالی می‌باشند.' };
      }

      // Do not overwrite local data if database setup is not completed yet or remote store is completely empty.
      // If the server booted fresh with 0 keys while the browser already holds current user data, push local data up to re-hydrate the server.
      if (snapshot.setupRequired || snapshot.empty || Object.keys(snapshot.data).length === 0) {
        setLocalBackupEtag(null);
        if (!snapshot.setupRequired) {
          const localKeys = DatabaseBackupService.getAllHamyarKeys();
          if (localKeys.length > 0 && DatabaseBackupService.getAuthToken()) {
            await DatabaseBackupService.syncWithServer().catch(() => {});
            return {
              success: true,
              message: 'پایگاه داده سرور با آخرین اطلاعات فعلی شما همگام‌سازی شد.',
              keysCount: localKeys.length
            };
          }
        }
        return {
          success: true,
          message: 'پایگاه داده سرور آماده پیکربندی و همگام‌سازی اولیه است.',
          keysCount: 0
        };
      }

      if (snapshot.keyVersions && typeof snapshot.keyVersions === 'object') {
        localKeyVersions = { ...localKeyVersions, ...snapshot.keyVersions };
      }
      if (snapshot.wipeEpoch !== undefined && snapshot.wipeEpoch !== null) {
        setLocalWipeEpoch(snapshot.wipeEpoch);
      }

      const hadDirtyKeys = dirtyKeys.size > 0;
      const result = DatabaseBackupService.restoreFromSnapshot(snapshot, mode, { fromRemotePull: true });
      if (result.success) {
        if (!hadDirtyKeys) {
          dirtyKeys.clear();
          if (responseEtag) {
            setLocalBackupEtag(responseEtag);
          }
        }
        return { 
          success: true, 
          message: `اطلاعات با موفقیت از پایگاه داده سرور دریافت و همگام‌سازی شد (${result.restoredKeys} بخش اطلاعاتی).`,
          keysCount: result.restoredKeys
        };
      } else {
        return { success: false, message: result.message };
      }
    } catch (err: any) {
      return { 
        success: false, 
        message: `خطا در دریافت اطلاعات از سرور: ${err?.message || 'عدم دسترسی به شبکه یا سرور'}` 
      };
    }
  },

  // Test connection to custom server
  testServerConnection: async (serverUrl: string, apiKey?: string): Promise<{ success: boolean; message: string; latencyMs: number }> => {
    const cleanUrl = (serverUrl || '').trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      return { success: false, message: 'آدرس سرور وارد نشده است.', latencyMs: 0 };
    }

    const start = performance.now();
    try {
      const endpoint = `${cleanUrl}/api/health`;
      const bearer = DatabaseBackupService.getAuthToken() || apiKey;
      const res = await fetch(endpoint, {
        method: 'GET',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {})
        }
      });
      const end = performance.now();
      const latencyMs = Math.round(end - start);

      if (res.ok) {
        return { success: true, message: `اتصال با سرور اختصاصی با موفقیت برقرار شد (پاسخ: ${latencyMs} میلی‌ثانیه).`, latencyMs };
      } else {
        return { success: false, message: `پاسخ از سرور دریافت شد اما وضعیت خطا اعلام کرد (کد وضعیت: ${res.status}).`, latencyMs };
      }
    } catch {
      const end = performance.now();
      return {
        success: false,
        message: `عدم برقراری ارتباط با سرور: لطفاً اتصال اینترنت، گواهی SSL، آدرس سرور و دسترسی CORS سرور را بررسی نمایید.`,
        latencyMs: Math.round(end - start)
      };
    }
  },

  // Push full database snapshot to server (used for initial setup or full restore)
  syncWithServer: async (options?: { replaceAll?: boolean }): Promise<{ success: boolean; message: string }> => {
    const config = DatabaseBackupService.getServerConfig();
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl) {
      return { success: false, message: 'آدرس سرور اختصاصی تنظیم نشده است.' };
    }
    if (!DatabaseBackupService.getAuthToken()) {
      return { success: false, message: 'برای همگام‌سازی ابتدا وارد حساب کاربری خود شوید.' };
    }

    const snapshot = DatabaseBackupService.createSnapshot();
    isSyncInFlight = true;
    hasPendingLocalSync = false;
    dirtyKeys.clear();

    try {
      const payloadStr = JSON.stringify({
        ...snapshot,
        replaceAll: Boolean(options?.replaceAll),
        clientId: CLIENT_ID,
        wipeEpoch: getLocalWipeEpoch()
      });
      let res = await fetch(`${cleanUrl}/api/database/sync`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: payloadStr
      });
      if (res.status === 404 || res.status === 405) {
        res = await fetch(`${cleanUrl}/api/index.php?action=sync`, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: DatabaseBackupService.getAuthHeaders(),
          body: payloadStr
        });
      }

      if (res.status === 401) {
        const errData = await res.json().catch(() => ({}));
        if (errData?.reason === 'DUPLICATE_LOGIN' || errData?.reason === 'ACCOUNT_DISABLED') {
          window.dispatchEvent(new CustomEvent('hamyar_force_logout', { detail: errData.error }));
        }
        return { success: false, message: errData?.error || 'نشست احراز هویت نامعتبر یا منقضی شده است.' };
      }

      if (res.status === 409) {
        const errData = await res.json().catch(() => ({}));
        if (errData?.reason === 'WIPE_EPOCH_MISMATCH') {
          dirtyKeys.clear();
          localKeyVersions = {};
          if (errData.wipeEpoch) setLocalWipeEpoch(errData.wipeEpoch);
          isSyncInFlight = false;
          await DatabaseBackupService.pullFromServer('OVERWRITE').catch(() => {});
          return { success: false, message: errData?.error || 'پایگاه داده سرور اخیراً خام‌سازی شده است و اطلاعات تازه دریافت شد.' };
        }
      }

      if (res.ok) {
        const resData = await res.json().catch(() => ({}));
        if (resData?.keyVersions && typeof resData.keyVersions === 'object') {
          localKeyVersions = { ...localKeyVersions, ...resData.keyVersions };
        }
        if (resData?.wipeEpoch) {
          setLocalWipeEpoch(resData.wipeEpoch);
        }
        lastDataPollTime = resData?.serverTime || Date.now();
        const updatedConfig: CustomServerConfig = {
          ...config,
          lastSyncStatus: 'SUCCESS',
          lastSyncTime: new Date().toLocaleString('fa-IR'),
          lastSyncMessage: 'همگام‌سازی کامل با پایگاه داده سرور با موفقیت انجام شد.'
        };
        DatabaseBackupService.saveServerConfig(updatedConfig);
        return { success: true, message: 'اطلاعات با موفقیت به سرور اختصاصی شما ارسال و ذخیره شد.' };
      } else {
        const errText = await res.text().catch(() => '');
        const updatedConfig: CustomServerConfig = {
          ...config,
          lastSyncStatus: 'FAILED',
          lastSyncTime: new Date().toLocaleString('fa-IR'),
          lastSyncMessage: `خطا در ثبت: ${res.status} ${errText}`
        };
        DatabaseBackupService.saveServerConfig(updatedConfig);
        return { success: false, message: `سرور درخواست را نپذیرفت (کد خطا: ${res.status}).` };
      }
    } catch (err: any) {
      const updatedConfig: CustomServerConfig = {
        ...config,
        lastSyncStatus: 'FAILED',
        lastSyncTime: new Date().toLocaleString('fa-IR'),
        lastSyncMessage: `عدم دسترسی به سرور: ${err?.message || ''}`
      };
      DatabaseBackupService.saveServerConfig(updatedConfig);
      return { success: false, message: 'امکان برقراری تماس با سرور میزبان وجود ندارد.' };
    } finally {
      isSyncInFlight = false;
    }
  },

  // Incremental Key-Level Delta Sync (Only dirty keys are uploaded; preserves concurrent edits by other users!)
  deltaSyncWithServer: async (): Promise<{ success: boolean; message: string; savedKeys?: number }> => {
    if (activeDeltaSyncPromise) {
      return activeDeltaSyncPromise;
    }
    if (dirtyKeys.size === 0) {
      return { success: true, message: 'تغییری برای همگام‌سازی وجود ندارد.', savedKeys: 0 };
    }
    if (isSyncInFlight) {
      hasPendingLocalSync = true;
      return { success: false, message: 'همگام‌سازی دیگری در حال اجرا است.' };
    }

    const config = DatabaseBackupService.getServerConfig();
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl || !DatabaseBackupService.getAuthToken()) {
      return { success: false, message: 'ارتباط یا نشست سرور برقرار نیست.' };
    }

    const runDeltaSync = async (): Promise<{ success: boolean; message: string; savedKeys?: number }> => {
      const batch = new Map(dirtyKeys);
      dirtyKeys.clear();
      hasPendingLocalSync = false;
      isSyncInFlight = true;

      const restoreBatch = () => {
        for (const [k, op] of batch.entries()) {
          if (!dirtyKeys.has(k)) dirtyKeys.set(k, op);
        }
      };

      const changes: Record<string, { value?: any; baseVersion?: number; deleted?: boolean }> = {};
      for (const [k, op] of batch.entries()) {
        if (EXCLUDED_SESSION_KEYS.has(k)) continue;
        if (op === 'DELETE') {
          changes[k] = { deleted: true, baseVersion: localKeyVersions[k] ?? 0 };
        } else {
          const raw = localStorage.getItem(k);
          if (raw === null) {
            changes[k] = { deleted: true, baseVersion: localKeyVersions[k] ?? 0 };
          } else {
            try {
              const parsed = JSON.parse(raw);
              changes[k] = {
                value: k === 'system_admin_users' ? sanitizeUsersForStorageOrExport(parsed) : parsed,
                baseVersion: localKeyVersions[k] ?? 0
              };
            } catch {
              changes[k] = { value: raw, baseVersion: localKeyVersions[k] ?? 0 };
            }
          }
        }
      }

      if (Object.keys(changes).length === 0) {
        isSyncInFlight = false;
        return { success: true, savedKeys: 0, message: 'تغییری وجود ندارد.' };
      }

      try {
        const deltaPayload = JSON.stringify({
          changes,
          clientId: CLIENT_ID,
          wipeEpoch: getLocalWipeEpoch()
        });
        let res = await fetch(`${cleanUrl}/api/database/delta-sync`, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: DatabaseBackupService.getAuthHeaders(),
          body: deltaPayload
        });

        if (res.status === 404 || res.status === 405) {
          res = await fetch(`${cleanUrl}/api/index.php?action=delta-sync`, {
            method: 'POST',
            credentials: 'include',
            cache: 'no-store',
            headers: DatabaseBackupService.getAuthHeaders(),
            body: deltaPayload
          });
        }

        if (res.status === 404 || res.status === 405) {
          // Fallback for older backends that don't yet expose /api/database/delta-sync
          isSyncInFlight = false;
          const fullRes = await DatabaseBackupService.syncWithServer();
          if (!fullRes.success) {
            restoreBatch();
          }
          return fullRes;
        }

        if (res.status === 401) {
          const errData = await res.json().catch(() => ({}));
          if (errData?.reason === 'DUPLICATE_LOGIN' || errData?.reason === 'ACCOUNT_DISABLED') {
            window.dispatchEvent(new CustomEvent('hamyar_force_logout', { detail: errData.error }));
          } else {
            restoreBatch();
          }
          return { success: false, message: errData?.error || 'نشست منقضی شده است.' };
        }

        if (res.status === 409) {
          const errData = await res.json().catch(() => ({}));
          if (errData?.reason === 'WIPE_EPOCH_MISMATCH') {
            dirtyKeys.clear();
            localKeyVersions = {};
            if (errData.wipeEpoch) setLocalWipeEpoch(errData.wipeEpoch);
            isSyncInFlight = false;
            await DatabaseBackupService.pullFromServer('OVERWRITE').catch(() => {});
            return { success: false, message: errData?.error || 'پایگاه داده سرور خام‌سازی شده است و داده‌های جدید دریافت گردید.' };
          }
        }

        if (res.ok) {
          const resData = await res.json().catch(() => ({}));
          if (resData?.keyVersions && typeof resData.keyVersions === 'object') {
            localKeyVersions = { ...localKeyVersions, ...resData.keyVersions };
          }
          if (resData?.wipeEpoch) {
            setLocalWipeEpoch(resData.wipeEpoch);
          }
          if (resData?.mergedData && typeof resData.mergedData === 'object' && Object.keys(resData.mergedData).length > 0) {
            DatabaseBackupService.applyChangedData(resData.mergedData);
          }
          lastDataPollTime = resData?.serverTime || Date.now();
          const updatedConfig: CustomServerConfig = {
            ...config,
            lastSyncStatus: 'SUCCESS',
            lastSyncTime: new Date().toLocaleString('fa-IR'),
            lastSyncMessage: `همگام‌سازی تفاضلی (${resData?.savedKeys ?? Object.keys(changes).length} کلید) با موفقیت انجام شد.`
          };
          DatabaseBackupService.saveServerConfig(updatedConfig);
          return { success: true, savedKeys: resData?.savedKeys ?? Object.keys(changes).length, message: updatedConfig.lastSyncMessage || '' };
        } else {
          restoreBatch();
          return { success: false, message: `خطا در ثبت تغییرات تفاضلی (${res.status}).` };
        }
      } catch {
        restoreBatch();
        return { success: false, message: 'امکان برقراری تماس با سرور برای همگام‌سازی تفاضلی وجود ندارد.' };
      } finally {
        isSyncInFlight = false;
        if (dirtyKeys.size > 0) {
          DatabaseBackupService.triggerDebouncedSync(250);
        }
      }
    };

    activeDeltaSyncPromise = runDeltaSync().finally(() => {
      activeDeltaSyncPromise = null;
    });
    return activeDeltaSyncPromise;
  },

  getDirtyKeysCount: (): number => dirtyKeys.size,

  clearDirtyKeys: (): void => {
    if (debounceMutationTimer) {
      clearTimeout(debounceMutationTimer);
      debounceMutationTimer = null;
    }
    dirtyKeys.clear();
    hasPendingLocalSync = false;
  },

  markKeysDirty: (keys: string[]): void => {
    if (!Array.isArray(keys)) return;
    keys.forEach((k) => {
      if (!k || EXCLUDED_SESSION_KEYS.has(k)) return;
      const cur = nativeStorageGetItem
        ? nativeStorageGetItem.call(localStorage, k)
        : localStorage.getItem(k);
      dirtyKeys.set(k, cur === null ? 'DELETE' : 'SET');
    });
  },

  flushPendingSync: async (explicitKeys?: string[], timeoutMs?: number): Promise<boolean> => {
    if (debounceMutationTimer) {
      clearTimeout(debounceMutationTimer);
      debounceMutationTimer = null;
    }
    if (Array.isArray(explicitKeys) && explicitKeys.length > 0) {
      DatabaseBackupService.markKeysDirty(explicitKeys);
    }
    if (!DatabaseBackupService.getAuthToken() || !DatabaseBackupService.getCleanServerUrl()) {
      return false;
    }

    const runFlush = async (): Promise<boolean> => {
      const maxPasses = timeoutMs ? 2 : 6;
      const maxWaitCycles = timeoutMs ? 5 : 30;
      let passes = 0;
      while (passes < maxPasses) {
        passes++;
        if (activeDeltaSyncPromise) {
          await activeDeltaSyncPromise.catch(() => {});
        }
        let waitCycles = 0;
        while (isSyncInFlight && waitCycles < maxWaitCycles) {
          await new Promise((resolve) => setTimeout(resolve, 80));
          waitCycles++;
        }
        if (isSyncInFlight) {
          return false;
        }
        if (dirtyKeys.size === 0) {
          return true;
        }
        const syncResult = await DatabaseBackupService.deltaSyncWithServer().catch(() => ({ success: false }));
        if (!syncResult?.success) {
          return false;
        }
      }
      return dirtyKeys.size === 0;
    };

    if (timeoutMs && timeoutMs > 0) {
      return Promise.race([
        runFlush(),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs))
      ]);
    }
    return runFlush();
  },

  // Server Snapshots & Point-in-Time Rollback APIs (SYSTEM_ADMIN Only)
  listServerSnapshots: async (): Promise<{ success: boolean; snapshots: ServerSnapshotMeta[]; error?: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl || !DatabaseBackupService.getAuthToken()) {
      return { success: false, snapshots: [], error: 'احراز هویت الزامی است.' };
    }
    try {
      const res = await fetch(`${cleanUrl}/api/database/snapshots`, {
        method: 'GET',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true, snapshots: Array.isArray(data.snapshots) ? data.snapshots : [] };
      }
      return { success: false, snapshots: [], error: data?.error || 'خطا در دریافت لیست اسنپ‌شات‌ها.' };
    } catch {
      return { success: false, snapshots: [], error: 'خطا در ارتباط با سرور.' };
    }
  },

  createServerSnapshot: async (label?: string): Promise<{ success: boolean; snapshot?: ServerSnapshotMeta; error?: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl || !DatabaseBackupService.getAuthToken()) {
      return { success: false, error: 'احراز هویت الزامی است.' };
    }
    try {
      // Flush pending local changes first so snapshot captures latest client edits
      if (dirtyKeys.size > 0) {
        await DatabaseBackupService.deltaSyncWithServer();
      }
      const res = await fetch(`${cleanUrl}/api/database/snapshots`, {
        method: 'POST',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: JSON.stringify({ label: label || '' })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true, snapshot: data.snapshot };
      }
      return { success: false, error: data?.error || 'خطا در ایجاد اسنپ‌شات.' };
    } catch {
      return { success: false, error: 'خطا در ارتباط با سرور.' };
    }
  },

  restoreServerSnapshot: async (id: string): Promise<{ success: boolean; message: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl || !DatabaseBackupService.getAuthToken()) {
      return { success: false, message: 'احراز هویت الزامی است.' };
    }
    try {
      const res = await fetch(`${cleanUrl}/api/database/snapshots/${encodeURIComponent(id)}/restore`, {
        method: 'POST',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: JSON.stringify({ clientId: CLIENT_ID })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        return { success: false, message: data?.error || 'خطا در بازگردانی اسنپ‌شات.' };
      }
      dirtyKeys.clear();
      localKeyVersions = {};
      setLocalBackupEtag(null);
      await DatabaseBackupService.pullFromServer('OVERWRITE');
      return { success: true, message: data.message || 'دیتابیس با موفقیت بازگردانی شد.' };
    } catch {
      return { success: false, message: 'خطا در ارتباط با سرور هنگام بازگردانی.' };
    }
  },

  deleteServerSnapshot: async (id: string): Promise<{ success: boolean; error?: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl || !DatabaseBackupService.getAuthToken()) {
      return { success: false, error: 'احراز هویت الزامی است.' };
    }
    try {
      const res = await fetch(`${cleanUrl}/api/database/snapshots/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders()
      });
      const data = await res.json().catch(() => ({}));
      return { success: Boolean(res.ok && data.success), error: data?.error };
    } catch {
      return { success: false, error: 'خطا در ارتباط با سرور.' };
    }
  },

  downloadServerSnapshot: async (id: string): Promise<{ success: boolean; error?: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl || !DatabaseBackupService.getAuthToken()) {
      return { success: false, error: 'احراز هویت الزامی است.' };
    }
    try {
      const res = await fetch(`${cleanUrl}/api/database/snapshots/${encodeURIComponent(id)}/download`, {
        method: 'GET',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders()
      });
      if (!res.ok) {
        return { success: false, error: `خطا در دانلود اسنپ‌شات (${res.status}).` };
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hamyar-snapshot-${id}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return { success: true };
    } catch {
      return { success: false, error: 'خطا در دانلود اسنپ‌شات.' };
    }
  },

  // Check current server and database connectivity
  checkDatabaseStatus: async (): Promise<DbStatusInfo> => {
    const config = DatabaseBackupService.getServerConfig();
    const cleanUrl = (config.serverUrl || '').trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      currentDbStatus = {
        isServerAvailable: false,
        isDbConnected: false,
        status: 'LOCAL_MODE',
        recordsCount: 0
      };
      window.dispatchEvent(new CustomEvent('hamyar_db_status_changed', { detail: currentDbStatus }));
      return currentDbStatus;
    }

    try {
      const bearer = DatabaseBackupService.getAuthToken();
      let res = await fetch(`${cleanUrl}/api/health`, {
        method: 'GET',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {})
        }
      });
      if (res.status === 404) {
        res = await fetch(`${cleanUrl}/api/index.php?action=health`, {
          method: 'GET',
          headers: { 'Content-Type': 'application/json' }
        });
      }

      if (!res.ok) {
        currentDbStatus = {
          isServerAvailable: false,
          isDbConnected: false,
          status: 'DISCONNECTED',
          recordsCount: 0,
          error: `کد خطای سرور: ${res.status}`
        };
        window.dispatchEvent(new CustomEvent('hamyar_db_status_changed', { detail: currentDbStatus }));
        return currentDbStatus;
      }

      const data = await res.json();
      const dbInfo = data?.database;

      if (dbInfo) {
        if (dbInfo.status === 'CONNECTED') {
          currentDbStatus = {
            isServerAvailable: true,
            isDbConnected: true,
            status: 'CONNECTED',
            recordsCount: dbInfo.recordsCount || 0,
            engine: dbInfo.engine || 'SQLite WAL',
            snapshotsCount: dbInfo.snapshotsCount ?? 0,
            sizeKB: dbInfo.sizeKB ?? 0,
            serverHost: dbInfo.host,
            dbuser: dbInfo.user,
            dbname: dbInfo.dbname,
            isConfigured: Boolean(dbInfo.isConfigured),
            lastSyncTime: config.lastSyncTime
          };
        } else if (dbInfo.status === 'SETUP_REQUIRED') {
          currentDbStatus = {
            isServerAvailable: true,
            isDbConnected: false,
            status: 'SETUP_REQUIRED',
            recordsCount: 0,
            serverHost: dbInfo.host,
            dbuser: dbInfo.user,
            dbname: dbInfo.dbname,
            isConfigured: false,
            error: dbInfo.error || 'پایگاه داده هنوز تنظیم نشده است.'
          };
        } else {
          currentDbStatus = {
            isServerAvailable: true,
            isDbConnected: false,
            status: 'DISCONNECTED',
            recordsCount: 0,
            serverHost: dbInfo.host,
            dbuser: dbInfo.user,
            dbname: dbInfo.dbname,
            isConfigured: Boolean(dbInfo.isConfigured),
            error: dbInfo.error || 'اتصال دیتابیس برقرار نیست.'
          };
        }
      } else {
        currentDbStatus = {
          isServerAvailable: true,
          isDbConnected: true,
          status: 'CONNECTED',
          recordsCount: 1,
          engine: 'SQLite WAL',
          lastSyncTime: config.lastSyncTime
        };
      }

      window.dispatchEvent(new CustomEvent('hamyar_db_status_changed', { detail: currentDbStatus }));
      return currentDbStatus;
    } catch (err: any) {
      currentDbStatus = {
        isServerAvailable: false,
        isDbConnected: false,
        status: 'LOCAL_MODE',
        recordsCount: 0,
        error: err?.message
      };
      window.dispatchEvent(new CustomEvent('hamyar_db_status_changed', { detail: currentDbStatus }));
      return currentDbStatus;
    }
  },

  getCurrentDbStatus: (): DbStatusInfo => currentDbStatus,

  // Test MySQL connection credentials directly via API
  testMySQLDirect: async (host: string, user: string, pass: string, dbname: string): Promise<{ success: boolean; message: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    try {
      let res = await fetch(`${cleanUrl}/api/database/test-connection`, {
        method: 'POST',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: JSON.stringify({ db_host: host, db_user: user, db_pass: pass, db_name: dbname })
      });
      if (res.status === 404 || res.status === 405) {
        res = await fetch(`${cleanUrl}/api/index.php?action=test-connection`, {
          method: 'POST',
          credentials: 'include',
          headers: DatabaseBackupService.getAuthHeaders(),
          body: JSON.stringify({ db_host: host, db_user: user, db_pass: pass, db_name: dbname })
        });
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true, message: data.message || 'اتصال به MySQL در هاست با موفقیت برقرار شد!' };
      } else {
        return { success: false, message: data.error || 'خطا در برقراری ارتباط با MySQL.' };
      }
    } catch (err: any) {
      return { success: false, message: `عدم پاسخ سرور: ${err?.message || 'بررسی نمایید که فایل‌های api روی هاست آپلود شده باشند.'}` };
    }
  },

  // Save MySQL credentials to host config.php and preserve local cache
  saveMySQLConfig: async (host: string, user: string, pass: string, dbname: string): Promise<{ success: boolean; message: string; permissionError?: boolean; configContent?: string }> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();

    // Save non-secret connection hints locally
    try {
      localStorage.setItem('hamyar_saved_mysql_host', host);
      localStorage.setItem('hamyar_saved_mysql_user', user);
      localStorage.setItem('hamyar_saved_mysql_dbname', dbname);
    } catch {}

    try {
      let res = await fetch(`${cleanUrl}/api/database/setup`, {
        method: 'POST',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: JSON.stringify({ db_host: host, db_user: user, db_pass: pass, db_name: dbname })
      });
      if (res.status === 404 || res.status === 405) {
        res = await fetch(`${cleanUrl}/api/index.php?action=setup`, {
          method: 'POST',
          credentials: 'include',
          headers: DatabaseBackupService.getAuthHeaders(),
          body: JSON.stringify({ db_host: host, db_user: user, db_pass: pass, db_name: dbname })
        });
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        await DatabaseBackupService.checkDatabaseStatus();
        return { success: true, message: data.message };
      } else {
        return { 
          success: false, 
          message: data.message || data.error || 'خطا در ذخیره‌سازی فایل config.php',
          permissionError: Boolean(data.permissionError),
          configContent: data.configContent
        };
      }
    } catch (err: any) {
      return { success: false, message: `خطا در ارتباط با وب‌سرویس: ${err?.message}` };
    }
  },

  // Trigger instant debounced incremental delta sync when data changes in real time
  triggerDebouncedSync: (delayMs: number = 600) => {
    const cfg = DatabaseBackupService.getServerConfig();
    if (!cfg.autoSync || !DatabaseBackupService.getAuthToken()) return;

    hasPendingLocalSync = true;
    if (debounceMutationTimer) clearTimeout(debounceMutationTimer);
    debounceMutationTimer = setTimeout(async () => {
      if (!DatabaseBackupService.getAuthToken()) {
        hasPendingLocalSync = false;
        return;
      }
      const status = DatabaseBackupService.getCurrentDbStatus();
      if (status.isDbConnected || Boolean(cfg.serverUrl)) {
        if (dirtyKeys.size > 0) {
          await DatabaseBackupService.deltaSyncWithServer();
        } else {
          hasPendingLocalSync = false;
        }
      } else {
        hasPendingLocalSync = false;
      }
    }, delayMs);
  },

  // Generate and download ready config.php
  downloadConfigFile: (host: string, user: string, pass: string, dbname: string) => {
    const randomKey = Array.from(crypto.getRandomValues(new Uint8Array(32)))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
    const content = `<?php
/**
 * ====================================================================
 * تنظیمات پایگاه داده MySQL - سامانه مدیریت پروژه همیار
 * ویژه هاست‌های InfinityFree و cPanel
 * ====================================================================
 */

if (!defined('DB_CONFIG_LOADED')) {
    define('DB_CONFIG_LOADED', true);

    define('DB_HOST', ${JSON.stringify(host || 'sql100.infinityfree.com')});
    define('DB_USER', ${JSON.stringify(user || 'epiz_12345678')});
    define('DB_PASS', ${JSON.stringify(pass || '')});
    define('DB_NAME', ${JSON.stringify(dbname || 'epiz_12345678_hamyardb')});
    define('DB_PORT', 3306);
    define('DB_CHARSET', 'utf8mb4');

    define('API_SECRET_KEY', ${JSON.stringify(randomKey)});
}
`;
    const blob = new Blob([content], { type: 'application/x-php;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'config.php';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },

  // Register active user session on server (Single session enforcement)
  registerUserSession: async (username: string, sessionToken: string): Promise<boolean> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl || !DatabaseBackupService.getAuthToken()) return true;

    try {
      const res = await fetch(`${cleanUrl}/api/session/register`, {
        method: 'POST',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: JSON.stringify({
          username,
          sessionToken,
          deviceInfo: typeof navigator !== 'undefined' ? navigator.userAgent : 'Web App'
        })
      });
      if (res.ok) {
        DatabaseBackupService.pollRealtime();
      }
      return res.ok;
    } catch {
      return false;
    }
  },

  // Logout active user session on server & invalidate JWT cookie
  logoutUserSession: async (_username?: string, _sessionToken?: string): Promise<void> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    const token = DatabaseBackupService.getAuthToken();
    try {
      if (cleanUrl && token) {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 1200) : null;
        try {
          await fetch(`${cleanUrl}/api/auth/logout`, {
            method: 'POST',
            credentials: 'include',
            keepalive: true,
            signal: controller?.signal,
            headers: DatabaseBackupService.getAuthHeaders(),
            body: JSON.stringify({})
          });
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    } catch {} finally {
      DatabaseBackupService.setAuthToken(null);
    }
  },

  // Send a live document notification to server immediately
  sendLiveNotification: async (notification: any, documentKey?: string, documentData?: any): Promise<boolean> => {
    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl || !DatabaseBackupService.getAuthToken()) return false;

    try {
      const res = await fetch(`${cleanUrl}/api/notifications/send`, {
        method: 'POST',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: JSON.stringify({
          notification,
          documentKey,
          documentData,
          clientId: CLIENT_ID
        })
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  // Apply remote changes into local storage without trigger loops or wiping unsaved user edits
  applyChangedData: (changedData: Record<string, any>) => {
    if (!changedData || typeof changedData !== 'object' || Object.keys(changedData).length === 0) return;
    setLocalBackupEtag(null);
    
    isApplyingRemoteUpdate = true;
    const changedKeys: string[] = [];

    try {
      const originalSetItem = (key: string, value: string) =>
        (nativeStorageSetItem || localStorage.setItem).call(localStorage, key, value);

      const normDigits = (v?: string) =>
        String(v || '')
          .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
          .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
          .trim();

      const mergeTombstones = (remoteList: any[], localList: any[], keyFn: (x: any) => string) => {
        const map = new Map<string, any>();
        [...localList, ...remoteList].forEach((t) => {
          if (!t || typeof t !== 'object') return;
          const kId = keyFn(t);
          if (!kId) return;
          const existing = map.get(kId);
          if (!existing || Number(t.deletedAt || 0) >= Number(existing.deletedAt || 0)) {
            map.set(kId, t);
          }
        });
        return Array.from(map.values()).slice(-500);
      };

      // 0. Process deletion tombstones FIRST so HR personnel & System Users respect them immediately
      const readLocalArray = (storageKey: string): any[] => {
        try {
          const r = localStorage.getItem(storageKey);
          const p = r ? JSON.parse(r) : [];
          return Array.isArray(p) ? p : [];
        } catch {
          return [];
        }
      };

      let activeDeletedAccounts = readLocalArray('hamyar_deleted_accounts');
      if (Array.isArray(changedData['hamyar_deleted_accounts'])) {
        activeDeletedAccounts = mergeTombstones(
          changedData['hamyar_deleted_accounts'],
          activeDeletedAccounts,
          (d) => String(d?.id || d?.username || '').toLowerCase()
        );
        const nextStr = JSON.stringify(activeDeletedAccounts);
        if (nextStr !== localStorage.getItem('hamyar_deleted_accounts')) {
          originalSetItem('hamyar_deleted_accounts', nextStr);
          changedKeys.push('hamyar_deleted_accounts');
        }
      }

      let activeDeletedPersonnel = readLocalArray('hamyar_deleted_personnel');
      if (Array.isArray(changedData['hamyar_deleted_personnel'])) {
        activeDeletedPersonnel = mergeTombstones(
          changedData['hamyar_deleted_personnel'],
          activeDeletedPersonnel,
          (d) => String(d?.id || d?.personnelCode || d?.nationalCode || '').toLowerCase()
        );
        const nextStr = JSON.stringify(activeDeletedPersonnel);
        if (nextStr !== localStorage.getItem('hamyar_deleted_personnel')) {
          originalSetItem('hamyar_deleted_personnel', nextStr);
          changedKeys.push('hamyar_deleted_personnel');
        }
      }

      const isUserSuppressedByTombstone = (u: any): boolean => {
        if (!u || activeDeletedAccounts.length === 0) return false;
        const uId = String(u.id || '').trim();
        const uName = String(u.username || '').trim().toLowerCase();
        const uUpdatedAt = Number(u.updatedAt || 0);
        const match = activeDeletedAccounts.find((d: any) =>
          (d?.id && String(d.id).trim() === uId) ||
          (d?.username && String(d.username).trim().toLowerCase() === uName)
        );
        if (!match) return false;
        return !(uUpdatedAt > Number(match.deletedAt || 0));
      };

      const isPersonnelSuppressedByTombstone = (p: any): boolean => {
        if (!p || activeDeletedPersonnel.length === 0) return false;
        const pId = String(p.id || '').trim();
        const pCode = normDigits(p.personnelCode).toLowerCase();
        const pNat = normDigits(p.nationalCode).replace(/[\s-]/g, '');
        const pUpdatedAt = Number(p.updatedAt || 0);
        const match = activeDeletedPersonnel.find((d: any) =>
          (d?.id && String(d.id).trim() === pId) ||
          (d?.personnelCode && pCode && normDigits(d.personnelCode).toLowerCase() === pCode) ||
          (d?.nationalCode && pNat && normDigits(d.nationalCode).replace(/[\s-]/g, '') === pNat)
        );
        if (!match) return false;
        return !(pUpdatedAt > Number(match.deletedAt || 0));
      };

      Object.entries(changedData).forEach(([k, val]) => {
        if (EXCLUDED_SESSION_KEYS.has(k)) return;
        if (k === 'hamyar_deleted_accounts' || k === 'hamyar_deleted_personnel') return;

        const currentRaw = localStorage.getItem(k);

        // Apply authoritative remote array collections (filtering tombstoned users/personnel, and only merging local items if the key is currently dirty locally)
        if (Array.isArray(val)) {
          try {
            const isKeyDirty = dirtyKeys.has(k);
            const filteredRemote = val.filter(item => {
              if (k === 'system_admin_users' && isUserSuppressedByTombstone(item)) return false;
              if (k === 'hamyar_hr_personnel' && isPersonnelSuppressedByTombstone(item)) return false;
              return true;
            });

            if (!isKeyDirty && k !== 'hamyar_notifications') {
              const finalRemote = k === 'system_admin_users' ? sanitizeUsersForStorageOrExport(filteredRemote) : filteredRemote;
              const remoteString = JSON.stringify(finalRemote);
              if (remoteString !== currentRaw) {
                originalSetItem(k, remoteString);
                changedKeys.push(k);
              }
              return;
            }

            const currentList: any[] = currentRaw ? JSON.parse(currentRaw) : [];
            if (Array.isArray(currentList)) {
              const mergedMap = new Map<string, any>();
              filteredRemote.forEach(item => {
                const id = item?.id || item?.serialNumber || item?.number;
                if (id) mergedMap.set(String(id), item);
              });
              const getLatestItemTimestamp = (it: any): number => {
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
              };
              currentList.forEach(item => {
                if (k === 'system_admin_users' && isUserSuppressedByTombstone(item)) return;
                if (k === 'hamyar_hr_personnel' && isPersonnelSuppressedByTombstone(item)) return;
                const id = item?.id || item?.serialNumber || item?.number;
                if (id) {
                  const keyStr = String(id);
                  if (!mergedMap.has(keyStr)) {
                    mergedMap.set(keyStr, item);
                  } else {
                    const remoteItem = mergedMap.get(keyStr);
                    const localWfLen = Array.isArray(item?.workflowHistory) ? item.workflowHistory.length : 0;
                    const remoteWfLen = Array.isArray(remoteItem?.workflowHistory) ? remoteItem.workflowHistory.length : 0;
                    const localTs = getLatestItemTimestamp(item);
                    const remoteTs = getLatestItemTimestamp(remoteItem);
                    if (k === 'hamyar_notifications') {
                      const winner = localTs > remoteTs ? { ...remoteItem, ...item } : { ...item, ...remoteItem };
                      const mergedReadBy = Array.from(
                        new Set([
                          ...(Array.isArray(remoteItem?.readByUserIds) ? remoteItem.readByUserIds : []),
                          ...(Array.isArray(item?.readByUserIds) ? item.readByUserIds : []),
                        ])
                      );
                      const mergedDeletedBy = Array.from(
                        new Set([
                          ...(Array.isArray(remoteItem?.deletedByUserIds) ? remoteItem.deletedByUserIds : []),
                          ...(Array.isArray(item?.deletedByUserIds) ? item.deletedByUserIds : []),
                        ])
                      );
                      winner.readByUserIds = mergedReadBy;
                      winner.deletedByUserIds = mergedDeletedBy;
                      if (item?.isDeleted === true || remoteItem?.isDeleted === true) {
                        winner.isDeleted = true;
                        winner.deletedAt = Math.max(Number(item?.deletedAt) || 0, Number(remoteItem?.deletedAt) || 0) || winner.updatedAt;
                      } else if (
                        winner.toUserId !== 'ALL' &&
                        (item?.status === 'READ' || remoteItem?.status === 'READ')
                      ) {
                        winner.status = 'READ';
                      }
                      mergedMap.set(keyStr, winner);
                    } else if (k === 'hamyar_permits') {
                      const olderItem = localTs >= remoteTs ? remoteItem : item;
                      const newerItem = localTs >= remoteTs ? item : remoteItem;
                      const winner = { ...olderItem, ...newerItem };
                      const newerStatus = String(newerItem?.workflowStatus || newerItem?.status || '').toUpperCase();
                      const isReturnedToContractor = newerStatus === 'REJECTED';
                      const discFields = [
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
                      for (const df of discFields) {
                        if (isReturnedToContractor && df.startsWith('consultant')) continue;
                        const oldDet = olderItem?.[df];
                        const newDet = newerItem?.[df];
                        const oldDecidedAt = Number(oldDet?.decidedAt || 0);
                        const newDecidedAt = Number(newDet?.decidedAt || 0);
                        const wasReopenedByManager = Boolean(newDet?.reopenedByManager && newDecidedAt >= oldDecidedAt);
                        if (
                          (oldDet?.isApproved || oldDet?.approvalStatus === 'REJECTED') &&
                          !wasReopenedByManager &&
                          !newDet?.isApproved &&
                          newDet?.approvalStatus !== 'REJECTED'
                        ) {
                          winner[df] = oldDet;
                        }
                      }
                      const mergedStatus = String(winner.workflowStatus || winner.status || '').toUpperCase();
                      const isContractorStage =
                        !mergedStatus ||
                        mergedStatus === 'DRAFT' ||
                        mergedStatus === 'IN_REVIEW' ||
                        mergedStatus === 'APPROVED_INTERNAL';
                      const allContApproved =
                        Boolean(winner.contractorDcc?.isApproved) &&
                        Boolean(winner.contractorSurveyor?.isApproved) &&
                        Boolean(winner.contractorCivil?.isApproved) &&
                        Boolean(winner.contractorMechanical?.isApproved) &&
                        Boolean(winner.contractorElectrical?.isApproved) &&
                        Boolean(winner.contractorHse?.isApproved);
                      if (isContractorStage && allContApproved) {
                        winner.assigneeId = '';
                        winner.assigneeName = '';
                        winner.disciplineRoutingStage = 'CONTRACTOR_MANAGER';
                        if (mergedStatus === 'DRAFT' || mergedStatus === 'IN_REVIEW') {
                          winner.status = 'APPROVED_INTERNAL';
                          winner.workflowStatus = 'APPROVED_INTERNAL';
                        }
                      }
                      mergedMap.set(keyStr, winner);
                    } else if (localWfLen > remoteWfLen || localTs > remoteTs) {
                      mergedMap.set(keyStr, item);
                    }
                  }
                }
              });
              const mergedListRaw = Array.from(mergedMap.values());
              const mergedList = k === 'system_admin_users' ? sanitizeUsersForStorageOrExport(mergedListRaw) : mergedListRaw;
              if (k === 'hamyar_notifications') {
                mergedList.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
              }
              const mergedString = JSON.stringify(mergedList);
              if (mergedString !== currentRaw) {
                originalSetItem(k, mergedString);
                changedKeys.push(k);
              }
              return;
            }
          } catch {}
        }

        const stringified = typeof val === 'string' ? val : JSON.stringify(val);
        // Only write if stringified is strictly different from current local storage
        if (stringified !== currentRaw) {
          originalSetItem(k, stringified);
          changedKeys.push(k);
        }
      });
    } finally {
      isApplyingRemoteUpdate = false;
    }

    // Absolutely zero events or re-renders if no keys actually changed!
    if (changedKeys.length === 0) {
      return;
    }

    // Invalidate Global Cache State for all remotely updated keys before notifying UI listeners
    GlobalCacheService.invalidateKeys(changedKeys);

    // Targeted event dispatching ONLY for keys that actually changed
    const keySet = new Set(changedKeys);
    if (keySet.has('hamyar_notifications')) {
      window.dispatchEvent(new Event('notification-updated'));
    }
    if (keySet.has('hamyar_official_letters') || keySet.has('hamyar_communications_letters')) {
      window.dispatchEvent(new Event('communications-updated'));
      window.dispatchEvent(new Event('letters-updated'));
    }
    if (keySet.has('hamyar_communications_meetings') || keySet.has('hamyar_meetings')) {
      window.dispatchEvent(new Event('meetings-updated'));
      window.dispatchEvent(new Event('communications-updated'));
    }
    if (
      keySet.has('hamyar_communications_chats') ||
      keySet.has('hamyar_communications_conversations_v2') ||
      keySet.has('hamyar_communications_messages_v2')
    ) {
      window.dispatchEvent(new Event('messages-updated'));
      window.dispatchEvent(new Event('communications-updated'));
    }
    if (keySet.has('hamyar_minutes')) {
      window.dispatchEvent(new Event('minutes-updated'));
    }
    if (keySet.has('hamyar_permits') || keySet.has('hamyar_permit_consultant_checklists')) {
      window.dispatchEvent(new Event('permits-updated'));
    }
    if (keySet.has('hamyar_mrs')) {
      window.dispatchEvent(new Event('mrs-updated'));
      window.dispatchEvent(new Event('materials-updated'));
    }
    if (keySet.has('hamyar_miv') || keySet.has('hamyar_mivs')) {
      window.dispatchEvent(new Event('miv-updated'));
      window.dispatchEvent(new Event('materials-updated'));
    }
    if (keySet.has('hamyar_mrvs') || keySet.has('hamyar_stocktaking')) {
      window.dispatchEvent(new Event('hamyar-materials-extra-updated'));
      window.dispatchEvent(new Event('materials-updated'));
    }
    if (keySet.has('hamyar_variations')) {
      window.dispatchEvent(new Event('variations-updated'));
    }
    if (keySet.has('hamyar_adjustments')) {
      window.dispatchEvent(new Event('adjustments-updated'));
    }
    if (keySet.has('hamyar_statements') || keySet.has('hamyar_cbs_statements')) {
      window.dispatchEvent(new Event('statements-updated'));
      window.dispatchEvent(new Event('cbs-statements-updated'));
    }
    if (
      keySet.has('hamyar_finance_bonds') ||
      keySet.has('hamyar_finance_tax_records') ||
      keySet.has('hamyar_finance_journals') ||
      keySet.has('hamyar_finance_expenses')
    ) {
      window.dispatchEvent(new Event('finance-records-updated'));
    }
    if (keySet.has('hamyar_cbs_contracts')) {
      window.dispatchEvent(new Event('cbs-contracts-updated'));
    }
    if (keySet.has('hamyar_cbs_nodes')) {
      window.dispatchEvent(new Event('cbs-nodes-updated'));
    }
    if (keySet.has('hamyar_estimates')) {
      window.dispatchEvent(new Event('estimates-updated'));
    }
    if (keySet.has('hamyar_wbs')) {
      window.dispatchEvent(new Event('wbs-updated'));
    }
    if (
      keySet.has('hamyar_dcc_documents') ||
      keySet.has('hamyar_dcc_custom_docs') ||
      keySet.has('hamyar_dcc_transmittals') ||
      keySet.has('hamyar_drawings')
    ) {
      window.dispatchEvent(new Event('dcc-documents-updated'));
      window.dispatchEvent(new Event('drawings-updated'));
    }
    if (keySet.has('hamyar_planning_activities')) {
      window.dispatchEvent(new Event('planning-activities-updated'));
    }
    if (
      keySet.has('hamyar_planning_reports') ||
      keySet.has('hamyar_project_replans') ||
      changedKeys.some((k) => k.startsWith('hamyar_planning_v2_'))
    ) {
      window.dispatchEvent(new Event('planning-reports-updated'));
    }
    if (keySet.has('hamyar_planning_delays')) {
      window.dispatchEvent(new Event('planning-delays-updated'));
    }
    if (keySet.has('hamyar_project_baselines')) {
      window.dispatchEvent(new Event('project-baselines-updated'));
    }
    if (keySet.has('hamyar_progress_trackings')) {
      window.dispatchEvent(new Event('progress-tracking-updated'));
    }
    if (keySet.has('hamyar_periodic_plans')) {
      window.dispatchEvent(new Event('periodic-plans-updated'));
    }
    if (keySet.has('delay_claims_list') || keySet.has('hamyar_delay_claims')) {
      window.dispatchEvent(new Event('delay-claims-updated'));
    }
    if (keySet.has('hamyar_loss_claims') || keySet.has('loss_claims_list')) {
      window.dispatchEvent(new Event('loss-claims-updated'));
    }
    if (
      keySet.has('hamyar_hse_records') ||
      keySet.has('hse_records') ||
      keySet.has('hamyar_hse_work_permits') ||
      keySet.has('hamyar_hse_incidents') ||
      keySet.has('hamyar_hse_environmental') ||
      keySet.has('hamyar_hse_periodic_reports') ||
      keySet.has('hamyar_hse_plans') ||
      keySet.has('hamyar_hse_ncrs') ||
      keySet.has('hamyar_hse_certificates')
    ) {
      window.dispatchEvent(new Event('hse-records-updated'));
    }
    if (
      keySet.has('hamyar_quality_control') ||
      keySet.has('hamyar_qc_inspections') ||
      keySet.has('hamyar_qc_ncrs') ||
      keySet.has('hamyar_qc_lab_tests') ||
      keySet.has('hamyar_qc_checklists')
    ) {
      window.dispatchEvent(new Event('quality-control-updated'));
      window.dispatchEvent(new Event('qc-updated'));
    }
    if (keySet.has('hamyar_daily_reports')) {
      window.dispatchEvent(new Event('daily-reports-updated'));
    }
    if (keySet.has('hamyar_hr_personnel')) {
      window.dispatchEvent(new Event('hr-personnel-updated'));
      window.dispatchEvent(new Event('user-changed'));
    }
    if (keySet.has('system_admin_users')) {
      window.dispatchEvent(new Event('users-updated'));
      window.dispatchEvent(new Event('user-changed'));
    }
    if (keySet.has('system_admin_organizations')) {
      window.dispatchEvent(new Event('organizations-updated'));
    }
    if (keySet.has('hamyar_projects') || keySet.has('hamyar_selected_project_id')) {
      window.dispatchEvent(new Event('projects-updated'));
      window.dispatchEvent(new Event('project-changed'));
    }
    if (keySet.has('hamyar_contract_change_requests') || keySet.has('hamyar_contract_change_audits')) {
      window.dispatchEvent(new Event('contract-governance-updated'));
    }

    // Always notify DCC Archive whenever any tracked project/document key updates remotely
    window.dispatchEvent(new CustomEvent('dcc-documents-updated', { detail: { keys: changedKeys } }));
    window.dispatchEvent(new CustomEvent('hamyar_remote_sync_completed', { detail: changedKeys }));
  },

  // High-frequency real-time poll for live notifications and single session verification
  pollRealtime: async () => {
    if (isPollingInProgress) return;
    const session = sessionStorage.getItem('hamyar_session');
    const username = sessionStorage.getItem('current_username') || localStorage.getItem('current_username');
    const sessionToken = sessionStorage.getItem('hamyar_session_token') || localStorage.getItem('hamyar_session_token');
    const jwtToken = DatabaseBackupService.getAuthToken();

    if (session !== 'true' || !username || !jwtToken) return;

    const cleanUrl = DatabaseBackupService.getCleanServerUrl();
    if (!cleanUrl) return;

    let currentUserId = username;
    if (username !== 'admin') {
      try {
        const rawUsers = localStorage.getItem('system_admin_users');
        if (rawUsers) {
          const uList = JSON.parse(rawUsers);
          const match = Array.isArray(uList) && uList.find((u: any) => u.username === username);
          if (match && match.id) currentUserId = match.id;
        }
      } catch {}
    }

    const pollGen = wipeGeneration;
    isPollingInProgress = true;
    try {
      const res = await fetch(`${cleanUrl}/api/realtime/poll`, {
        method: 'POST',
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders(),
        body: JSON.stringify({
          username,
          sessionToken,
          userId: currentUserId,
          userInternalId: currentUserId,
          userLoginName: username,
          clientId: CLIENT_ID,
          lastNotifTime: lastNotifPollTime,
          lastDataUpdateTime: lastDataPollTime
        })
      });

      // Discard stale poll response if a local factory wipe occurred while this request was in flight
      if (pollGen !== wipeGeneration) {
        return;
      }

      if (res.status === 401) {
        const errBody = await res.json().catch(() => null);
        if (
          errBody?.reason === 'DUPLICATE_LOGIN' ||
          errBody?.reason === 'ACCOUNT_DISABLED' ||
          errBody?.reason === 'INVALID_TOKEN' ||
          errBody?.reason === 'AUTH_REQUIRED'
        ) {
          DatabaseBackupService.setAuthToken(null);
          sessionStorage.clear();
          localStorage.removeItem('hamyar_session');
          localStorage.removeItem('hamyar_session_token');
          const msg = errBody?.error || 'نشست کاربری شما نامعتبر شده یا در دستگاه دیگری باز شده است.';
          localStorage.setItem('login_error', msg);
          window.dispatchEvent(new CustomEvent('hamyar_force_logout', { detail: msg }));
        }
        return;
      }

      if (!res.ok) return;

      const data = await res.json().catch(() => null);
      if (!data || !data.success || pollGen !== wipeGeneration) return;

      // 1. Single session validation check
      if (data.sessionValid === false) {
        DatabaseBackupService.setAuthToken(null);
        sessionStorage.clear();
        localStorage.removeItem('hamyar_session');
        localStorage.removeItem('hamyar_session_token');
        const msg = data.message || 'نشست شما در دستگاه دیگری باز شده است.';
        localStorage.setItem('login_error', msg);
        window.dispatchEvent(new CustomEvent('hamyar_force_logout', { detail: msg }));
        return;
      }

      // 1.5 Detect remote factory wipe / snapshot restore from another tab or admin session
      const remoteWipeEpoch = Number(data.wipeEpoch || 0);
      const localEpoch = getLocalWipeEpoch();
      if (remoteWipeEpoch > 0 && localEpoch > 0 && remoteWipeEpoch > localEpoch) {
        setLocalWipeEpoch(remoteWipeEpoch);
        dirtyKeys.clear();
        localKeyVersions = {};
        if (data.serverTime) lastDataPollTime = data.serverTime;
        isPollingInProgress = false;
        await DatabaseBackupService.pullFromServer('OVERWRITE').catch(() => {});
        return;
      } else if (remoteWipeEpoch > 0 && localEpoch === 0) {
        setLocalWipeEpoch(remoteWipeEpoch);
      }

      if (data.serverTime) {
        lastDataPollTime = data.serverTime;
      }

      // 2. Incoming live document notifications
      if (Array.isArray(data.newNotifications) && data.newNotifications.length > 0) {
        const maxCreated = Math.max(...data.newNotifications.map((n: any) => n.createdAt || 0));
        if (maxCreated > lastNotifPollTime) {
          lastNotifPollTime = maxCreated;
        }
        window.dispatchEvent(new CustomEvent('hamyar_incoming_realtime_notifications', { detail: data.newNotifications }));
      }

      // 3. Document / Data mutations from other users (exclude keys currently dirty locally so edits never race!)
      if (data.keyVersions && typeof data.keyVersions === 'object') {
        for (const [k, v] of Object.entries(data.keyVersions)) {
          if (!dirtyKeys.has(k)) {
            localKeyVersions[k] = Number(v);
          }
        }
      }
      if (!isSyncInFlight && data.hasDataChanges && data.changedData && typeof data.changedData === 'object') {
        const safeChanged: Record<string, any> = {};
        for (const [k, v] of Object.entries(data.changedData)) {
          if (!dirtyKeys.has(k)) {
            safeChanged[k] = v;
          }
        }
        if (Object.keys(safeChanged).length > 0) {
          DatabaseBackupService.applyChangedData(safeChanged);
        }
      }
    } catch {
      // Graceful offline fallback
    } finally {
      isPollingInProgress = false;
    }
  },

  // Initialize automated background sync & real-time storage mutation listener
  initAutoSync: () => {
    if (autoSyncInitialized || typeof window === 'undefined') return;
    autoSyncInitialized = true;

    // Seed lastNotifPollTime from existing stored notifications so old notifications never replay on refresh or re-login
    try {
      const existingRaw = localStorage.getItem('hamyar_notifications');
      const existingArr = existingRaw ? JSON.parse(existingRaw) : [];
      if (Array.isArray(existingArr) && existingArr.length > 0) {
        lastNotifPollTime = Math.max(0, ...existingArr.map((n: any) => Number(n?.createdAt || 0)));
      } else {
        lastNotifPollTime = 0;
      }
    } catch {
      lastNotifPollTime = 0;
    }
    lastDataPollTime = 0;

    // 1. Hook Storage.prototype (works in Firefox/Gecko, Chrome, Safari, Edge) to track dirty business keys
    if (!(window as any).__hamyarStorageHooked) {
      (window as any).__hamyarStorageHooked = true;
      const isTrackedBusinessKey = (key: string) =>
        !EXCLUDED_SESSION_KEYS.has(key) &&
        (key.startsWith('hamyar_') ||
          key.startsWith('system_admin_') ||
          key.startsWith('dcc_') ||
          key.startsWith('hse_') ||
          key.startsWith('ptr_') ||
          key === 'delay_claims_list' ||
          key === 'loss_claims_list');

      let localDccBroadcastTimer: ReturnType<typeof setTimeout> | null = null;
      const pendingLocalChangedKeys = new Set<string>();
      const scheduleLocalDccBroadcast = (key: string) => {
        pendingLocalChangedKeys.add(key);
        if (localDccBroadcastTimer) clearTimeout(localDccBroadcastTimer);
        localDccBroadcastTimer = setTimeout(() => {
          const keys = Array.from(pendingLocalChangedKeys);
          pendingLocalChangedKeys.clear();
          localDccBroadcastTimer = null;
          try {
            window.dispatchEvent(new CustomEvent('dcc-documents-updated', { detail: { keys } }));
          } catch {}
        }, 40);
      };

      try {
        const protoSetItem = nativeStorageSetItem || Storage.prototype.setItem;
        const protoRemoveItem = nativeStorageRemoveItem || Storage.prototype.removeItem;
        const protoGetItem = nativeStorageGetItem || Storage.prototype.getItem;

        Storage.prototype.setItem = function(key: string, value: string) {
          let isLocal = false;
          try {
            isLocal = this === window.localStorage;
          } catch {}
          const strValue = String(value);
          let hasChanged = true;
          if (isLocal) {
            try {
              const prevValue = protoGetItem.call(this, key);
              hasChanged = prevValue !== strValue;
            } catch {}
          }
          protoSetItem.call(this, key, strValue);
          if (isLocal && hasChanged) {
            GlobalCacheService.invalidate(key);
            if (isTrackedBusinessKey(key)) {
              scheduleLocalDccBroadcast(key);
            } else if (key === 'hamyar_selected_project_id' || key === 'hamyar_active_project_id') {
              try {
                window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: strValue } }));
              } catch {}
            }
          }
          if (isLocal && !isApplyingRemoteUpdate && isTrackedBusinessKey(key) && hasChanged) {
            setLocalBackupEtag(null);
            dirtyKeys.set(key, 'SET');
            DatabaseBackupService.triggerDebouncedSync(500);
          }
        };

        Storage.prototype.removeItem = function(key: string) {
          let isLocal = false;
          try {
            isLocal = this === window.localStorage;
          } catch {}
          let didExist = true;
          if (isLocal) {
            try {
              const prevValue = protoGetItem.call(this, key);
              didExist = prevValue !== null;
            } catch {}
          }
          protoRemoveItem.call(this, key);
          if (isLocal && didExist) {
            GlobalCacheService.invalidate(key);
            if (isTrackedBusinessKey(key)) {
              scheduleLocalDccBroadcast(key);
            }
          }
          if (isLocal && !isApplyingRemoteUpdate && isTrackedBusinessKey(key) && didExist) {
            setLocalBackupEtag(null);
            dirtyKeys.set(key, 'DELETE');
            DatabaseBackupService.triggerDebouncedSync(500);
          }
        };
      } catch (e) {
        console.warn('[AutoSync] Could not hook Storage.prototype:', e);
      }
    }

    // 1.1 Immediate micro-batched flush listener for critical HR / User mutations & deletions
    window.addEventListener('hamyar_request_immediate_sync', () => {
      DatabaseBackupService.triggerDebouncedSync(60);
    });

    // 2. Initial health check (Sync/Pull runs ONLY after user is authenticated with a valid JWT!)
    DatabaseBackupService.checkDatabaseStatus().then(async (status) => {
      if (status.isDbConnected && DatabaseBackupService.getAuthToken()) {
        if (localStorage.getItem('hamyar_purge_non_hr_sync_pending') === 'true') {
          localStorage.removeItem('hamyar_purge_non_hr_sync_pending');
          await DatabaseBackupService.syncWithServer({ replaceAll: true });
          return;
        }
        const localKeys = DatabaseBackupService.getAllHamyarKeys();
        const hasCoreData = Boolean(localStorage.getItem('system_admin_users') || localStorage.getItem('hamyar_projects'));
        if ((localKeys.length === 0 || !hasCoreData) && status.recordsCount > 0) {
          await DatabaseBackupService.pullFromServer('MERGE');
        } else if (localKeys.length > 0 && status.recordsCount === 0) {
          await DatabaseBackupService.syncWithServer();
        }
      }
    }).catch(() => {});

    // 3. Real-time heartbeat loop every 6 seconds (pauses automatically when browser tab is hidden)
    if (realtimePollTimer) clearInterval(realtimePollTimer);
    realtimePollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      DatabaseBackupService.pollRealtime();
    }, 6000);

    // 4. Periodic delta flush & connection check every 60 seconds (only pushes dirty keys if any exist)
    if (autoSyncTimer) clearInterval(autoSyncTimer);
    autoSyncTimer = setInterval(async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const cfg = DatabaseBackupService.getServerConfig();
      if (!cfg.autoSync || !DatabaseBackupService.getAuthToken()) return;

      const st = await DatabaseBackupService.checkDatabaseStatus();
      if (st.isDbConnected && dirtyKeys.size > 0) {
        await DatabaseBackupService.deltaSyncWithServer();
      }
    }, 60 * 1000);

    // 5. Tab focus & visibility listener: lightweight poll only when returning to active tab
    window.addEventListener('focus', () => {
      DatabaseBackupService.pollRealtime();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        DatabaseBackupService.pollRealtime();
      }
    });

    // 6. Flush pending dirty mutations reliably on page refresh or tab close using keepalive
    const flushOnUnload = () => {
      if (dirtyKeys.size === 0 || isSyncInFlight) return;
      const cleanUrl = DatabaseBackupService.getCleanServerUrl();
      const token = DatabaseBackupService.getAuthToken();
      if (!cleanUrl || !token) return;
      const changes: Record<string, { value?: any; baseVersion?: number; deleted?: boolean }> = {};
      for (const [k, op] of dirtyKeys.entries()) {
        if (EXCLUDED_SESSION_KEYS.has(k)) continue;
        if (op === 'DELETE') {
          changes[k] = { deleted: true, baseVersion: localKeyVersions[k] ?? 0 };
        } else {
          const raw = localStorage.getItem(k);
          if (raw === null) {
            changes[k] = { deleted: true, baseVersion: localKeyVersions[k] ?? 0 };
          } else {
            try {
              const parsed = JSON.parse(raw);
              changes[k] = {
                value: k === 'system_admin_users' ? sanitizeUsersForStorageOrExport(parsed) : parsed,
                baseVersion: localKeyVersions[k] ?? 0
              };
            } catch {
              changes[k] = { value: raw, baseVersion: localKeyVersions[k] ?? 0 };
            }
          }
        }
      }
      if (Object.keys(changes).length === 0) return;
      const bodyStr = JSON.stringify({ changes, clientId: CLIENT_ID, wipeEpoch: getLocalWipeEpoch() });
      const canKeepalive = bodyStr.length <= 60000;
      try {
        void fetch(`${cleanUrl}/api/database/delta-sync`, {
          method: 'POST',
          credentials: 'include',
          keepalive: canKeepalive,
          headers: DatabaseBackupService.getAuthHeaders(),
          body: bodyStr
        }).catch(() => {});
      } catch {}
    };
    window.addEventListener('pagehide', flushOnUnload);
    window.addEventListener('beforeunload', flushOnUnload);
  }
};
