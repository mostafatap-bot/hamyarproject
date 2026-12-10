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

let hydrated = false;

function safeGetLocal(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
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
    hydrated = false;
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

  if (typeof localStorage !== 'undefined') {
    try {
      const origSetItem = localStorage.setItem.bind(localStorage);
      const origRemoveItem = localStorage.removeItem.bind(localStorage);
      let pendingDccNotify = false;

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

      localStorage.setItem = (key: string, value: string): void => {
        const prev = safeGetLocal(key);
        origSetItem(key, value);
        if (prev !== value) {
          GlobalCacheService.invalidate(key);
          if (isWatchedAppKey(key)) {
            scheduleDccSyncNotify(key);
          }
        }
      };

      localStorage.removeItem = (key: string): void => {
        const prev = safeGetLocal(key);
        origRemoveItem(key);
        if (prev !== null) {
          GlobalCacheService.invalidate(key);
          if (isWatchedAppKey(key)) {
            scheduleDccSyncNotify(key);
          }
        }
      };
    } catch {
      // ignore if environment restricts overriding Storage methods
    }
  }
}

export default GlobalCacheService;
