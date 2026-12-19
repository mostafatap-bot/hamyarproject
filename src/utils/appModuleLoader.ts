import React, { lazy } from 'react';

export interface LoadedAppModules {
  Dashboard: React.ComponentType<any>;
  Projects: React.ComponentType<any>;
  TechnicalOffice: React.ComponentType<any>;
  Materials: React.ComponentType<any>;
  Communications: React.ComponentType<any>;
  Execution: React.ComponentType<any>;
  CbsStatements: React.ComponentType<any>;
  CbsManagement: React.ComponentType<any>;
  CbsContracts: React.ComponentType<any>;
  QualityControl: React.ComponentType<any>;
  Planning: React.ComponentType<any>;
  Hse: React.ComponentType<any>;
  DccArchive: React.ComponentType<any>;
  FinanceAccounting: React.ComponentType<any>;
  Organizations: React.ComponentType<any>;
  ProjectAssignments: React.ComponentType<any>;
  OrgAdmins: React.ComponentType<any>;
  AllUsers: React.ComponentType<any>;
  SystemAuditLogs: React.ComponentType<any>;
  HR: React.ComponentType<any>;
}

export type ModuleKey = keyof LoadedAppModules;

const moduleImporters: Record<ModuleKey, () => Promise<{ default: React.ComponentType<any> }>> = {
  Dashboard: () => import('../../pages/Dashboard'),
  Projects: () => import('../../pages/Projects'),
  TechnicalOffice: () => import('../../pages/TechnicalOffice'),
  Materials: () => import('../../pages/Materials'),
  Communications: () => import('../../pages/Communications'),
  Execution: () => import('../../pages/Execution'),
  CbsStatements: () => import('../../pages/CbsStatements'),
  CbsManagement: () => import('../../pages/CbsManagement'),
  CbsContracts: () => import('../../pages/CbsContracts'),
  QualityControl: () => import('../../pages/QualityControl'),
  Planning: () => import('../../pages/Planning'),
  Hse: () => import('../../pages/Hse'),
  DccArchive: () => import('../../pages/DccArchive'),
  FinanceAccounting: () => import('../../pages/FinanceAccounting'),
  Organizations: () => import('../../pages/admin/Organizations'),
  ProjectAssignments: () => import('../../pages/admin/ProjectAssignments'),
  OrgAdmins: () => import('../../pages/admin/OrgAdmins'),
  AllUsers: () => import('../../pages/admin/AllUsers').then((m) => ({ default: m.AllUsers })),
  SystemAuditLogs: () => import('../../pages/admin/SystemAuditLogs').then((m) => ({ default: m.SystemAuditLogs })),
  HR: () => import('../../pages/HR').then((m) => ({ default: m.HR })),
};

const TAB_TO_MODULE_KEY: Record<string, ModuleKey> = {
  dashboard: 'Dashboard',
  projects: 'Projects',
  'project-definition': 'Projects',
  'cbs-management': 'CbsManagement',
  'cbs-contracts': 'CbsContracts',
  'technical-office': 'TechnicalOffice',
  'cbs-statements': 'CbsStatements',
  materials: 'Materials',
  communications: 'Communications',
  'communications-secretariat': 'Communications',
  'communications-letters': 'Communications',
  'communications-meetings': 'Communications',
  'communications-chats': 'Communications',
  execution: 'Execution',
  'quality-control': 'QualityControl',
  planning: 'Planning',
  hse: 'Hse',
  'dcc-archive': 'DccArchive',
  'finance-accounting': 'FinanceAccounting',
  'finance-treasury': 'FinanceAccounting',
  'finance-bonds': 'FinanceAccounting',
  'finance-tax': 'FinanceAccounting',
  'finance-ledger': 'FinanceAccounting',
  'finance-costing': 'FinanceAccounting',
  'finance-reports': 'FinanceAccounting',
  hr: 'HR',
  'hr-personnel': 'HR',
  'org-users': 'HR',
  'admin-orgs': 'Organizations',
  'admin-assignments': 'ProjectAssignments',
  'admin-users': 'OrgAdmins',
  'admin-all-users': 'AllUsers',
  'system-audit': 'SystemAuditLogs',
};

// Preferred background preload order: lighter & frequently used modules first, giant modules later
const BACKGROUND_PRELOAD_ORDER: ModuleKey[] = [
  'Communications',
  'DccArchive',
  'FinanceAccounting',
  'Planning',
  'Hse',
  'HR',
  'Materials',
  'Execution',
  'QualityControl',
  'Projects',
  'CbsManagement',
  'CbsContracts',
  'CbsStatements',
  'TechnicalOffice',
  'Organizations',
  'ProjectAssignments',
  'OrgAdmins',
  'AllUsers',
  'SystemAuditLogs',
];

// Synchronously accessible cache of resolved components once preloaded
const resolvedModules: Partial<LoadedAppModules> = {};
const inFlightByKey: Partial<Record<ModuleKey, Promise<boolean>>> = {};

const IS_DEV_MODE = Boolean(
  typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function importModuleWithRetry(
  key: ModuleKey,
  delaysMs: number[] = [400, 1200]
): Promise<{ default: React.ComponentType<any> }> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= delaysMs.length; attempt++) {
    try {
      const mod = await moduleImporters[key]();
      if (mod?.default) {
        resolvedModules[key] = mod.default;
      }
      return mod;
    } catch (err) {
      lastErr = err;
      if (attempt < delaysMs.length) {
        await sleep(delaysMs[attempt]);
      }
    }
  }
  throw lastErr;
}

function createLazyWithRetry(key: ModuleKey) {
  return lazy(async () => {
    if (resolvedModules[key]) {
      return { default: resolvedModules[key]! };
    }
    return importModuleWithRetry(key, [400, 1200]);
  });
}

// Lazy fallbacks with automatic retry for instant on-demand loading
const lazyFallbacks: LoadedAppModules = {
  Dashboard: createLazyWithRetry('Dashboard'),
  Projects: createLazyWithRetry('Projects'),
  TechnicalOffice: createLazyWithRetry('TechnicalOffice'),
  Materials: createLazyWithRetry('Materials'),
  Communications: createLazyWithRetry('Communications'),
  Execution: createLazyWithRetry('Execution'),
  CbsStatements: createLazyWithRetry('CbsStatements'),
  CbsManagement: createLazyWithRetry('CbsManagement'),
  CbsContracts: createLazyWithRetry('CbsContracts'),
  QualityControl: createLazyWithRetry('QualityControl'),
  Planning: createLazyWithRetry('Planning'),
  Hse: createLazyWithRetry('Hse'),
  DccArchive: createLazyWithRetry('DccArchive'),
  FinanceAccounting: createLazyWithRetry('FinanceAccounting'),
  Organizations: createLazyWithRetry('Organizations'),
  ProjectAssignments: createLazyWithRetry('ProjectAssignments'),
  OrgAdmins: createLazyWithRetry('OrgAdmins'),
  AllUsers: createLazyWithRetry('AllUsers'),
  SystemAuditLogs: createLazyWithRetry('SystemAuditLogs'),
  HR: createLazyWithRetry('HR'),
};

const MODULE_KEYS = Object.keys(moduleImporters) as ModuleKey[];

let inFlightPreload: Promise<LoadedAppModules> | null = null;
let allLoaded = false;
let bgPreloadRunId = 0;

const yieldFrame = () =>
  new Promise<void>((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });

const scheduleIdle = (delayMs = 250): Promise<void> =>
  new Promise((resolve) => {
    if (typeof window === 'undefined') {
      setTimeout(resolve, delayMs);
      return;
    }
    const ric = (window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    }).requestIdleCallback;
    setTimeout(() => {
      if (typeof ric === 'function') {
        ric(() => resolve(), { timeout: 1800 });
      } else {
        resolve();
      }
    }, delayMs);
  });

export function resolveModuleKeyForTab(tabId?: string): ModuleKey | null {
  if (!tabId) return null;
  return TAB_TO_MODULE_KEY[tabId] || null;
}

export async function preloadAppModule(
  key: ModuleKey,
  options?: { silent?: boolean }
): Promise<boolean> {
  if (resolvedModules[key]) return true;
  if (inFlightByKey[key]) {
    return inFlightByKey[key]!;
  }

  const silent = options?.silent === true;
  const retryDelays = silent ? [350] : [400, 1200];

  const task = (async (): Promise<boolean> => {
    try {
      await importModuleWithRetry(key, retryDelays);
      return Boolean(resolvedModules[key]);
    } catch (err) {
      if (!silent) {
        console.warn(`Module preload skipped for ${key} (will load on demand):`, err);
      }
      return false;
    } finally {
      delete inFlightByKey[key];
      if (MODULE_KEYS.every((k) => Boolean(resolvedModules[k]))) {
        allLoaded = true;
      }
    }
  })();

  inFlightByKey[key] = task;
  return task;
}

export function preloadAppModuleByTab(tabId?: string): Promise<void> {
  const key = resolveModuleKeyForTab(tabId);
  if (!key || resolvedModules[key]) {
    return Promise.resolve();
  }
  return preloadAppModule(key, { silent: true }).then(() => undefined);
}

export function isCoreModuleLoaded(initialTab?: string): boolean {
  if (!resolvedModules.Dashboard) return false;
  const tabKey = resolveModuleKeyForTab(initialTab);
  if (tabKey && tabKey !== 'Dashboard') {
    return Boolean(resolvedModules[tabKey]);
  }
  return true;
}

export function areAllAppModulesLoaded(): boolean {
  return allLoaded;
}

/**
 * Loads only the minimal modules required to enter the workspace immediately (Dashboard + initial tab if deep-linked).
 */
export async function preloadCoreModules(
  initialTab?: string,
  onProgress?: (percent: number) => void
): Promise<LoadedAppModules> {
  const targets: ModuleKey[] = ['Dashboard'];
  const tabKey = resolveModuleKeyForTab(initialTab);
  if (tabKey && tabKey !== 'Dashboard') {
    targets.push(tabKey);
  }

  if (targets.every((k) => Boolean(resolvedModules[k]))) {
    onProgress?.(100);
    return getAppModules();
  }

  onProgress?.(20);
  let completed = 0;
  await Promise.all(
    targets.map(async (key) => {
      await preloadAppModule(key);
      completed += 1;
      onProgress?.(Math.min(100, Math.round((completed / targets.length) * 100)));
    })
  );

  onProgress?.(100);
  return getAppModules();
}

/**
 * Gently preloads remaining page modules one-by-one during browser idle periods
 * AFTER the user is already inside the Dashboard, so startup stays instant and
 * subsequent tab navigation feels snappy with zero UI stutter.
 * Disabled in Vite dev mode where each page is served as an unbundled graph of raw TSX modules.
 */
export function startBackgroundModulePreload(delayMs = 1400): void {
  if (allLoaded || IS_DEV_MODE || typeof window === 'undefined') return;
  const runId = ++bgPreloadRunId;

  void (async () => {
    await scheduleIdle(delayMs);
    if (runId !== bgPreloadRunId) return;

    for (const key of BACKGROUND_PRELOAD_ORDER) {
      if (runId !== bgPreloadRunId) return;
      if (resolvedModules[key]) continue;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      const loaded = await preloadAppModule(key, { silent: true });
      if (!loaded) {
        // Stop speculative preloading on first network/server interruption; tabs still lazy-load on demand
        return;
      }
      await scheduleIdle(320);
    }

    if (runId === bgPreloadRunId && MODULE_KEYS.every((k) => Boolean(resolvedModules[k]))) {
      allLoaded = true;
    }
  })();
}

export function stopBackgroundModulePreload(): void {
  bgPreloadRunId += 1;
}

export function getAppModules(): LoadedAppModules {
  return {
    Dashboard: resolvedModules.Dashboard || lazyFallbacks.Dashboard,
    Projects: resolvedModules.Projects || lazyFallbacks.Projects,
    TechnicalOffice: resolvedModules.TechnicalOffice || lazyFallbacks.TechnicalOffice,
    Materials: resolvedModules.Materials || lazyFallbacks.Materials,
    Communications: resolvedModules.Communications || lazyFallbacks.Communications,
    Execution: resolvedModules.Execution || lazyFallbacks.Execution,
    CbsStatements: resolvedModules.CbsStatements || lazyFallbacks.CbsStatements,
    CbsManagement: resolvedModules.CbsManagement || lazyFallbacks.CbsManagement,
    CbsContracts: resolvedModules.CbsContracts || lazyFallbacks.CbsContracts,
    QualityControl: resolvedModules.QualityControl || lazyFallbacks.QualityControl,
    Planning: resolvedModules.Planning || lazyFallbacks.Planning,
    Hse: resolvedModules.Hse || lazyFallbacks.Hse,
    DccArchive: resolvedModules.DccArchive || lazyFallbacks.DccArchive,
    FinanceAccounting: resolvedModules.FinanceAccounting || lazyFallbacks.FinanceAccounting,
    Organizations: resolvedModules.Organizations || lazyFallbacks.Organizations,
    ProjectAssignments: resolvedModules.ProjectAssignments || lazyFallbacks.ProjectAssignments,
    OrgAdmins: resolvedModules.OrgAdmins || lazyFallbacks.OrgAdmins,
    AllUsers: resolvedModules.AllUsers || lazyFallbacks.AllUsers,
    SystemAuditLogs: resolvedModules.SystemAuditLogs || lazyFallbacks.SystemAuditLogs,
    HR: resolvedModules.HR || lazyFallbacks.HR,
  };
}

/**
 * Legacy helper retained for compatibility: preloads all application modules in batches.
 */
export async function preloadAllAppModules(
  onProgress?: (loadedCount: number, totalCount: number, percent: number) => void
): Promise<LoadedAppModules> {
  const total = MODULE_KEYS.length;

  if (allLoaded) {
    onProgress?.(total, total, 100);
    return getAppModules();
  }

  if (inFlightPreload) {
    const result = await inFlightPreload;
    onProgress?.(total, total, 100);
    return result;
  }

  inFlightPreload = (async () => {
    let completed = MODULE_KEYS.filter((k) => Boolean(resolvedModules[k])).length;
    onProgress?.(completed, total, Math.round((completed / total) * 100));

    const batchSize = 3;
    const pending = MODULE_KEYS.filter((k) => !resolvedModules[k]);

    for (let i = 0; i < pending.length; i += batchSize) {
      const batch = pending.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (key) => {
          await preloadAppModule(key);
          completed += 1;
          onProgress?.(completed, total, Math.min(100, Math.round((completed / total) * 100)));
        })
      );
      await yieldFrame();
    }

    allLoaded = MODULE_KEYS.every((k) => Boolean(resolvedModules[k]));
    onProgress?.(total, total, 100);
    return getAppModules();
  })();

  try {
    return await inFlightPreload;
  } finally {
    inFlightPreload = null;
  }
}
