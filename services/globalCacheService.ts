/**
 * Global in-memory JSON & computed cache backed by localStorage/sessionStorage.
 * Eliminates repeated synchronous JSON.parse and derived-collection recomputations
 * while guaranteeing strict freshness via raw-value comparison and explicit invalidation.
 */

interface ParsedCacheEntry {
  raw: string;
  value: unknown;
}

interface ComputedCacheEntry<T = unknown> {
  value: T;
  depKeys: string[];
  depSnapshots: (string | null)[];
  sessionDepKeys: string[];
  sessionSnapshots: { session: string | null; local: string | null }[];
}

const MAX_COMPUTED_ENTRIES = 500;

const parsedCache = new Map<string, ParsedCacheEntry>();
const computedCache = new Map<string, ComputedCacheEntry>();
const keyToComputedKeys = new Map<string, Set<string>>();
const memoryOverflowStore = new Map<string, string>();

let hydrated = false;

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    String(e.message || '').toLowerCase().includes('quota')
  );
}

const EVICTABLE_HEAVY_PREFIXES = [
  'hamyar_wizard_draft_',
  'hamyar_drawings',
  'hamyar_contract_change_requests',
  'hamyar_official_letters',
  'hamyar_communications_letters',
  'hamyar_permits',
  'hamyar_minutes',
  'hamyar_notifications',
];

function isEvictableHeavyKey(key: string): boolean {
  return EVICTABLE_HEAVY_PREFIXES.some((prefix) => key === prefix || key.startsWith(prefix));
}

function safeGetLocal(key: string): string | null {
  try {
    if (memoryOverflowStore.has(key)) {
      return memoryOverflowStore.get(key) ?? null;
    }
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return memoryOverflowStore.has(key) ? (memoryOverflowStore.get(key) ?? null) : null;
  }
}

function safeGetSession(key: string): string | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function unlinkComputedKey(cacheKey: string, entry?: ComputedCacheEntry): void {
  if (!entry) return;
  for (const dep of entry.depKeys) {
    const set = keyToComputedKeys.get(dep);
    if (set) {
      set.delete(cacheKey);
      if (set.size === 0) keyToComputedKeys.delete(dep);
    }
  }
  for (const dep of entry.sessionDepKeys) {
    const set = keyToComputedKeys.get(dep);
    if (set) {
      set.delete(cacheKey);
      if (set.size === 0) keyToComputedKeys.delete(dep);
    }
  }
}

function linkComputedKey(cacheKey: string, depKeys: string[], sessionDepKeys: string[]): void {
  for (const dep of depKeys) {
    let set = keyToComputedKeys.get(dep);
    if (!set) {
      set = new Set<string>();
      keyToComputedKeys.set(dep, set);
    }
    set.add(cacheKey);
  }
  for (const dep of sessionDepKeys) {
    let set = keyToComputedKeys.get(dep);
    if (!set) {
      set = new Set<string>();
      keyToComputedKeys.set(dep, set);
    }
    set.add(cacheKey);
  }
}

function isComputedEntryFresh(
  entry: ComputedCacheEntry,
  depKeys: string[],
  sessionDepKeys: string[]
): boolean {
  if (entry.depKeys.length !== depKeys.length || entry.sessionDepKeys.length !== sessionDepKeys.length) {
    return false;
  }

  for (let i = 0; i < depKeys.length; i++) {
    if (entry.depKeys[i] !== depKeys[i]) return false;
    if (safeGetLocal(depKeys[i]) !== entry.depSnapshots[i]) return false;
  }

  for (let i = 0; i < sessionDepKeys.length; i++) {
    const k = sessionDepKeys[i];
    if (entry.sessionDepKeys[i] !== k) return false;
    const snap = entry.sessionSnapshots[i];
    if (safeGetSession(k) !== snap.session || safeGetLocal(k) !== snap.local) {
      return false;
    }
  }

  return true;
}

export const GlobalCacheService = {
  isHydrated(): boolean {
    return hydrated;
  },

  markHydrated(flag: boolean = true): void {
    hydrated = Boolean(flag);
  },

  getParsed<T>(key: string, fallback: T): T {
    const raw = safeGetLocal(key);
    if (raw === null || raw === '' || raw === 'undefined' || raw === 'null') {
      parsedCache.delete(key);
      return fallback;
    }

    const cached = parsedCache.get(key);
    if (cached && cached.raw === raw) {
      return cached.value as T;
    }

    try {
      const parsed = JSON.parse(raw);
      if (parsed === null || parsed === undefined) {
        parsedCache.delete(key);
        return fallback;
      }
      parsedCache.set(key, { raw, value: parsed });
      return parsed as T;
    } catch {
      parsedCache.delete(key);
      return fallback;
    }
  },

  getParsedArray<T>(key: string, fallback: T[] = []): T[] {
    const parsed = GlobalCacheService.getParsed<unknown>(key, null);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  },

  getComputed<T>(
    cacheKey: string,
    depKeys: string[],
    computeFn: () => T,
    sessionDepKeys: string[] = []
  ): T {
    const normalizedDeps = Array.isArray(depKeys) ? depKeys : [];
    const normalizedSessionDeps = Array.isArray(sessionDepKeys) ? sessionDepKeys : [];

    const existing = computedCache.get(cacheKey);
    if (existing && isComputedEntryFresh(existing, normalizedDeps, normalizedSessionDeps)) {
      return existing.value as T;
    }

    const value = computeFn();

    // Snapshot storage state AFTER computeFn so any self-healing storage writes inside
    // computeFn (e.g. user normalization or orgId sync) stay consistent with the cached entry.
    const depSnapshots = normalizedDeps.map((k) => safeGetLocal(k));
    const sessionSnapshots = normalizedSessionDeps.map((k) => ({
      session: safeGetSession(k),
      local: safeGetLocal(k),
    }));

    if (existing) {
      unlinkComputedKey(cacheKey, existing);
    } else if (computedCache.size >= MAX_COMPUTED_ENTRIES) {
      const oldestKey = computedCache.keys().next().value;
      if (oldestKey !== undefined) {
        const oldestEntry = computedCache.get(oldestKey);
        unlinkComputedKey(oldestKey, oldestEntry);
        computedCache.delete(oldestKey);
      }
    }

    const nextEntry: ComputedCacheEntry<T> = {
      value,
      depKeys: normalizedDeps.slice(),
      depSnapshots,
      sessionDepKeys: normalizedSessionDeps.slice(),
      sessionSnapshots,
    };

    computedCache.set(cacheKey, nextEntry);
    linkComputedKey(cacheKey, nextEntry.depKeys, nextEntry.sessionDepKeys);

    return value;
  },

  preparseKeys(keys: string[]): void {
    if (!Array.isArray(keys)) return;
    for (const key of keys) {
      if (!key) continue;
      const raw = safeGetLocal(key);
      if (raw === null || raw === '' || raw === 'undefined' || raw === 'null') {
        parsedCache.delete(key);
        continue;
      }
      const existing = parsedCache.get(key);
      if (existing && existing.raw === raw) {
        continue;
      }
      try {
        const parsed = JSON.parse(raw);
        if (parsed !== null && parsed !== undefined) {
          parsedCache.set(key, { raw, value: parsed });
        }
      } catch {
        parsedCache.delete(key);
      }
    }
  },

  invalidate(key?: string): void {
    if (!key) {
      parsedCache.clear();
      computedCache.clear();
      keyToComputedKeys.clear();
      return;
    }

    parsedCache.delete(key);

    const affected = keyToComputedKeys.get(key);
    if (affected) {
      const keysToRemove = Array.from(affected);
      for (const computedKey of keysToRemove) {
        const entry = computedCache.get(computedKey);
        unlinkComputedKey(computedKey, entry);
        computedCache.delete(computedKey);
      }
    }
  },

  invalidateKeys(keys: string[]): void {
    if (!Array.isArray(keys) || keys.length === 0) return;
    for (const key of keys) {
      if (key) {
        GlobalCacheService.invalidate(key);
      }
    }
  },

  clearAll(): void {
    parsedCache.clear();
    computedCache.clear();
    keyToComputedKeys.clear();
    memoryOverflowStore.clear();
    hydrated = false;
  },

  getOverflowKeys(): string[] {
    return Array.from(memoryOverflowStore.keys());
  },
};

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key) {
      GlobalCacheService.invalidate(event.key);
    } else {
      GlobalCacheService.invalidate();
    }
  });

  if (typeof Storage !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const winAny = window as any;
      if (!winAny.__hamyarStorageQuotaPatched) {
        winAny.__hamyarStorageQuotaPatched = true;
        const origProtoGet = Storage.prototype.getItem;
        const origProtoSet = Storage.prototype.setItem;
        const origProtoRemove = Storage.prototype.removeItem;
        let pendingDccNotify = false;

        // Clean any legacy own-property overrides on localStorage so Storage.prototype wrappers stay authoritative
        try {
          if (Object.prototype.hasOwnProperty.call(localStorage, 'setItem')) delete (localStorage as any).setItem;
          if (Object.prototype.hasOwnProperty.call(localStorage, 'getItem')) delete (localStorage as any).getItem;
          if (Object.prototype.hasOwnProperty.call(localStorage, 'removeItem')) delete (localStorage as any).removeItem;
        } catch {}

        const scheduleDccSyncNotify = (changedKey: string) => {
          if (pendingDccNotify) return;
          pendingDccNotify = true;
          queueMicrotask(() => {
            pendingDccNotify = false;
            try {
              window.dispatchEvent(
                new CustomEvent('dcc-documents-updated', { detail: { key: changedKey } })
              );
            } catch {
              // ignore
            }
          });
        };

        const isWatchedAppKey = (key: string): boolean =>
          key.startsWith('hamyar_') ||
          key.startsWith('system_admin_') ||
          key === 'delay_claims_list' ||
          key === 'loss_claims_list' ||
          key === 'current_user_id' ||
          key === 'current_username' ||
          key === 'user_org_id' ||
          key === 'user_role';

        const evictHeavyKeysForSpace = (storage: Storage, protectKey: string): boolean => {
          const candidates: { key: string; len: number; val: string }[] = [];
          for (let i = 0; i < storage.length; i++) {
            const k = storage.key(i);
            if (!k || k === protectKey) continue;
            if (isEvictableHeavyKey(k)) {
              const v = origProtoGet.call(storage, k);
              if (v !== null) {
                candidates.push({ key: k, len: v.length, val: v });
              }
            }
          }
          if (candidates.length === 0) return false;
          candidates.sort((a, b) => b.len - a.len);
          for (const c of candidates) {
            memoryOverflowStore.set(c.key, c.val);
            origProtoRemove.call(storage, c.key);
            return true;
          }
          return false;
        };

        Storage.prototype.getItem = function (key: string): string | null {
          let isLocal = false;
          try {
            isLocal = this === window.localStorage;
          } catch {}
          if (isLocal && memoryOverflowStore.has(key)) {
            return memoryOverflowStore.get(key) ?? null;
          }
          return origProtoGet.call(this, key);
        };

        Storage.prototype.setItem = function (key: string, value: string): void {
          let isLocal = false;
          try {
            isLocal = this === window.localStorage;
          } catch {}
          const strVal = String(value);
          if (!isLocal) {
            origProtoSet.call(this, key, strVal);
            return;
          }

          const prev = memoryOverflowStore.has(key)
            ? (memoryOverflowStore.get(key) ?? null)
            : origProtoGet.call(this, key);

          let storedPhysically = false;
          try {
            origProtoSet.call(this, key, strVal);
            storedPhysically = true;
            memoryOverflowStore.delete(key);
          } catch (err) {
            if (!isQuotaExceededError(err)) throw err;

            if (!isEvictableHeavyKey(key)) {
              for (let attempt = 0; attempt < 8 && !storedPhysically; attempt++) {
                const freed = evictHeavyKeysForSpace(this, key);
                if (!freed) break;
                try {
                  origProtoSet.call(this, key, strVal);
                  storedPhysically = true;
                  memoryOverflowStore.delete(key);
                } catch (retryErr) {
                  if (!isQuotaExceededError(retryErr)) throw retryErr;
                }
              }
            }

            if (!storedPhysically) {
              try {
                origProtoRemove.call(this, key);
              } catch {}
              memoryOverflowStore.set(key, strVal);
            }
          }

          if (prev !== strVal) {
            GlobalCacheService.invalidate(key);
            if (isWatchedAppKey(key)) {
              scheduleDccSyncNotify(key);
            }
          }
        };

        Storage.prototype.removeItem = function (key: string): void {
          let isLocal = false;
          try {
            isLocal = this === window.localStorage;
          } catch {}
          if (!isLocal) {
            origProtoRemove.call(this, key);
            return;
          }
          const hadOverflow = memoryOverflowStore.has(key);
          const prev = hadOverflow
            ? (memoryOverflowStore.get(key) ?? null)
            : origProtoGet.call(this, key);
          memoryOverflowStore.delete(key);
          origProtoRemove.call(this, key);
          if (prev !== null) {
            GlobalCacheService.invalidate(key);
            if (isWatchedAppKey(key)) {
              scheduleDccSyncNotify(key);
            }
          }
        };
      }
    } catch {
      // ignore if environment restricts overriding Storage methods
    }
  }
}

export default GlobalCacheService;
