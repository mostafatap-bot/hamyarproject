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
  Organizations: React.ComponentType<any>;
  ProjectAssignments: React.ComponentType<any>;
  OrgAdmins: React.ComponentType<any>;
  AllUsers: React.ComponentType<any>;
  SystemAuditLogs: React.ComponentType<any>;
  HR: React.ComponentType<any>;
}

type ModuleKey = keyof LoadedAppModules;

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
  Organizations: () => import('../../pages/admin/Organizations'),
  ProjectAssignments: () => import('../../pages/admin/ProjectAssignments'),
  OrgAdmins: () => import('../../pages/admin/OrgAdmins'),
  AllUsers: () => import('../../pages/admin/AllUsers').then((m) => ({ default: m.AllUsers })),
  SystemAuditLogs: () => import('../../pages/admin/SystemAuditLogs').then((m) => ({ default: m.SystemAuditLogs })),
  HR: () => import('../../pages/HR').then((m) => ({ default: m.HR })),
};

// Synchronously accessible cache of resolved components once preloaded
const resolvedModules: Partial<LoadedAppModules> = {};

// Lazy fallbacks only used as a safety net if a module somehow failed during preload
const lazyFallbacks: LoadedAppModules = {
  Dashboard: lazy(moduleImporters.Dashboard),
  Projects: lazy(moduleImporters.Projects),
  TechnicalOffice: lazy(moduleImporters.TechnicalOffice),
  Materials: lazy(moduleImporters.Materials),
  Communications: lazy(moduleImporters.Communications),
  Execution: lazy(moduleImporters.Execution),
  CbsStatements: lazy(moduleImporters.CbsStatements),
  CbsManagement: lazy(moduleImporters.CbsManagement),
  CbsContracts: lazy(moduleImporters.CbsContracts),
  QualityControl: lazy(moduleImporters.QualityControl),
  Planning: lazy(moduleImporters.Planning),
  Hse: lazy(moduleImporters.Hse),
  DccArchive: lazy(moduleImporters.DccArchive),
  Organizations: lazy(moduleImporters.Organizations),
  ProjectAssignments: lazy(moduleImporters.ProjectAssignments),
  OrgAdmins: lazy(moduleImporters.OrgAdmins),
  AllUsers: lazy(moduleImporters.AllUsers),
  SystemAuditLogs: lazy(moduleImporters.SystemAuditLogs),
  HR: lazy(moduleImporters.HR),
};

const MODULE_KEYS = Object.keys(moduleImporters) as ModuleKey[];

let inFlightPreload: Promise<LoadedAppModules> | null = null;
let allLoaded = false;

const yieldFrame = () =>
  new Promise<void>((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });

async function loadSingleModule(key: ModuleKey): Promise<void> {
  if (resolvedModules[key]) return;
  try {
    const mod = await moduleImporters[key]();
    if (mod?.default) {
      resolvedModules[key] = mod.default;
    }
  } catch {
    // One automatic retry for transient network hiccups
    try {
      const mod = await moduleImporters[key]();
      if (mod?.default) {
        resolvedModules[key] = mod.default;
      }
    } catch (err) {
      console.error(`Failed to preload module ${key}:`, err);
    }
  }
}

export function areAllAppModulesLoaded(): boolean {
  return allLoaded;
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
    Organizations: resolvedModules.Organizations || lazyFallbacks.Organizations,
    ProjectAssignments: resolvedModules.ProjectAssignments || lazyFallbacks.ProjectAssignments,
    OrgAdmins: resolvedModules.OrgAdmins || lazyFallbacks.OrgAdmins,
    AllUsers: resolvedModules.AllUsers || lazyFallbacks.AllUsers,
    SystemAuditLogs: resolvedModules.SystemAuditLogs || lazyFallbacks.SystemAuditLogs,
    HR: resolvedModules.HR || lazyFallbacks.HR,
  };
}

/**
 * Preloads all application modules in smooth batches so the login spinner
 * stays fluid while every section becomes instantaneously available after entry.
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

    // Load in batches of 3 with a frame yield between batches to keep the spinner at 60fps
    const batchSize = 3;
    const pending = MODULE_KEYS.filter((k) => !resolvedModules[k]);

    for (let i = 0; i < pending.length; i += batchSize) {
      const batch = pending.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (key) => {
          await loadSingleModule(key);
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
