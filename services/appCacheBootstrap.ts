/**
 * Application Cache & Module Hydration Bootstrap
 *
 * Implements progressive hydration for instant post-login entry:
 * 1. Core phase (blocking, ~100-300ms): loads only the Dashboard/initial module and
 *    essential identity/project/notification caches so the user enters immediately.
 * 2. Background phase (non-blocking, idle-scheduled): gently warms remaining operational
 *    caches (HR profiles, 33 operational keys, HSE, DCC aggregation) and prefetches
 *    remaining React page modules without stalling the UI.
 */

import { GlobalCacheService } from './globalCacheService';
import { SystemAdminService } from './systemAdminService';
import { HRService } from './hrService';
import { NotificationService } from './notificationService';
import { HseService } from './hseService';
import { DccService } from './dccService';
import { ensureSampleFehrestBahaTestDataSeeded } from './sampleFehrestBahaSeed';
import {
  preloadCoreModules,
  isCoreModuleLoaded,
  startBackgroundModulePreload,
  stopBackgroundModulePreload,
  areAllAppModulesLoaded,
} from '../src/utils/appModuleLoader';

const OPERATIONAL_CACHE_KEYS = [
  'hamyar_minutes',
  'hamyar_statements',
  'hamyar_cbs_statements',
  'hamyar_cbs_nodes',
  'hamyar_cbs_contracts',
  'hamyar_variations',
  'hamyar_estimates',
  'hamyar_adjustments',
  'hamyar_mrs',
  'hamyar_mivs',
  'hamyar_mrvs',
  'hamyar_permits',
  'hamyar_daily_reports',
  'hamyar_cbs_sent_transfers',
  'hamyar_execution_imported_items',
  'hamyar_planning_reports',
  'hamyar_project_replans',
  'hamyar_wbs',
  'hamyar_qc_inspections',
  'hamyar_qc_ncrs',
  'hamyar_qc_lab_tests',
  'hamyar_qc_checklists',
  'hamyar_delay_claims',
  'hamyar_loss_claims',
  'hamyar_official_letters',
  'hamyar_communications_meetings',
  'hamyar_communications_chats',
  'hamyar_communications_conversations_v2',
  'hamyar_communications_messages_v2',
  'hamyar_drawings',
  'hamyar_dcc_custom_docs',
  'hamyar_dcc_transmittals',
  'hamyar_system_audit_logs',
];

const yieldFrame = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });

const scheduleIdleSlice = (delayMs = 120): Promise<void> =>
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
        ric(() => resolve(), { timeout: 1500 });
      } else {
        resolve();
      }
    }, delayMs);
  });

let coreCacheWarmed = false;
let inFlightWarmup: Promise<void> | null = null;
let bgWarmupRunId = 0;

export function resetAppHydrationState(): void {
  coreCacheWarmed = false;
  bgWarmupRunId += 1;
  stopBackgroundModulePreload();
}

export function cancelBackgroundWarmup(): void {
  bgWarmupRunId += 1;
  stopBackgroundModulePreload();
}

/**
 * Ultra-fast core cache warmup: prepares only the minimal data required for
 * immediate Workspace Shell + Dashboard rendering (organizations, projects,
 * permissions, active user profile, and unread notifications).
 */
export async function warmUpCoreCache(
  onProgress?: (percent: number, stageLabel: string) => void
): Promise<void> {
  try {
    onProgress?.(25, 'در حال آماده‌سازی اطلاعات کاربری و پروژه‌ها...');
    ensureSampleFehrestBahaTestDataSeeded();
    const orgs = SystemAdminService.getOrganizations();
    if (orgs.length > 0) {
      SystemAdminService.getOrganization(orgs[0].id);
    }
    SystemAdminService.getProjects();
    SystemAdminService.getProjectsRaw();
    SystemAdminService.getAccess();
    SystemAdminService.getUsers();
    const currentUser = SystemAdminService.getCurrentUser();
    await yieldFrame();

    onProgress?.(75, 'در حال بارگذاری پروفایل و اعلان‌های کاربری...');
    if (currentUser) {
      HRService.getUserHRProfile(currentUser);
      NotificationService.getUserNotifications(currentUser.id, currentUser.orgId);
      NotificationService.getUnreadCount(currentUser.id, currentUser.orgId);
    }
    coreCacheWarmed = true;
    onProgress?.(100, 'میز کار آماده ورود است');
  } catch (err) {
    console.warn('Core cache warmup encountered a non-fatal error:', err);
    coreCacheWarmed = true;
    onProgress?.(100, 'میز کار آماده ورود است');
  }
}

/**
 * Non-blocking background cache warmup: gently pre-parses remaining operational
 * datasets, HR profiles, HSE datasets, and DCC aggregation during browser idle slices.
 * Safe to interrupt on logout; any module accessed early falls back seamlessly to
 * on-demand parsing in GlobalCacheService.
 */
export function startBackgroundCacheWarmup(initialDelayMs = 800): void {
  if (typeof window === 'undefined') return;
  if (GlobalCacheService.isHydrated()) return;

  const runId = ++bgWarmupRunId;

  void (async () => {
    try {
      await scheduleIdleSlice(initialDelayMs);
      if (runId !== bgWarmupRunId) return;

      // Batch 1: HR personnel & user profiles in small slices
      const personnel = HRService.getPersonnelList();
      HRService.getDeletedPersonnelTombstones();
      if (personnel.length > 0) {
        HRService.getPersonnelById(personnel[0].id);
        if (personnel[0].userId) {
          HRService.getPersonnelByUserId(personnel[0].userId);
        }
      }
      const users = SystemAdminService.getUsers().slice(0, 60);
      for (let i = 0; i < users.length; i += 15) {
        if (runId !== bgWarmupRunId) return;
        for (const u of users.slice(i, i + 15)) {
          HRService.getUserHRProfile(u);
        }
        await scheduleIdleSlice(140);
      }

      // Batch 2: Pre-parse operational localStorage keys in small idle chunks
      const chunkSize = 6;
      for (let i = 0; i < OPERATIONAL_CACHE_KEYS.length; i += chunkSize) {
        if (runId !== bgWarmupRunId) return;
        GlobalCacheService.preparseKeys(OPERATIONAL_CACHE_KEYS.slice(i, i + chunkSize));
        await scheduleIdleSlice(140);
      }

      // Batch 3: HSE datasets
      if (runId !== bgWarmupRunId) return;
      HseService.getWorkPermits();
      HseService.getIncidents();
      HseService.getHseNcrs();
      HseService.getHseCertificates();
      HseService.getPermitTypes();
      HseService.getEnvironmentalReports();
      HseService.getPeriodicReports();
      HseService.getHsePlans();
      await scheduleIdleSlice(180);

      // Batch 4: Heavy cross-module DCC document aggregation last
      if (runId !== bgWarmupRunId) return;
      DccService.getAllDocuments('ALL');

      if (runId === bgWarmupRunId) {
        GlobalCacheService.markHydrated(true);
      }
    } catch (err) {
      console.warn('Background cache warmup encountered a non-fatal error:', err);
      if (runId === bgWarmupRunId) {
        GlobalCacheService.markHydrated(true);
      }
    }
  })();
}

/**
 * Full synchronous/frame-yielded cache warmup (retained for explicit full-warmup callers).
 */
export async function warmUpGlobalCache(
  onProgress?: (percent: number, stageLabel: string) => void
): Promise<void> {
  ensureSampleFehrestBahaTestDataSeeded();
  if (GlobalCacheService.isHydrated()) {
    onProgress?.(100, 'داده‌های سامانه آماده است');
    return;
  }

  if (inFlightWarmup) {
    await inFlightWarmup;
    onProgress?.(100, 'داده‌های سامانه آماده است');
    return;
  }

  inFlightWarmup = (async () => {
    try {
      await warmUpCoreCache((p, label) => onProgress?.(Math.round(p * 0.35), label));
      await yieldFrame();

      onProgress?.(55, 'در حال کش‌گذاری اطلاعات پرسنلی و عملیاتی...');
      const users = SystemAdminService.getUsers().slice(0, 60);
      for (const u of users) {
        HRService.getUserHRProfile(u);
      }
      GlobalCacheService.preparseKeys(OPERATIONAL_CACHE_KEYS.slice(0, 14));
      await yieldFrame();

      onProgress?.(80, 'در حال آماده‌سازی ماژول‌های کنترل پروژه، کیفیت و مکاتبات...');
      GlobalCacheService.preparseKeys(OPERATIONAL_CACHE_KEYS.slice(14));
      await yieldFrame();

      onProgress?.(92, 'در حال آماده‌سازی ایمنی (HSE) و آرشیو اسناد (DCC)...');
      HseService.getWorkPermits();
      HseService.getIncidents();
      HseService.getHseNcrs();
      HseService.getHseCertificates();
      HseService.getPermitTypes();
      HseService.getEnvironmentalReports();
      HseService.getPeriodicReports();
      HseService.getHsePlans();
      DccService.getAllDocuments('ALL');
      await yieldFrame();

      GlobalCacheService.markHydrated(true);
      onProgress?.(100, 'سامانه آماده استفاده است');
    } catch (err) {
      console.warn('Global cache warmup encountered a non-fatal error:', err);
      GlobalCacheService.markHydrated(true);
      onProgress?.(100, 'سامانه آماده استفاده است');
    }
  })();

  try {
    await inFlightWarmup;
  } finally {
    inFlightWarmup = null;
  }
}

/**
 * Checks whether the core module (Dashboard / active tab) and core cache are ready
 * so the workspace can render immediately.
 */
export function isAppCoreReady(initialTab?: string): boolean {
  return isCoreModuleLoaded(initialTab) && (coreCacheWarmed || GlobalCacheService.isHydrated());
}

/**
 * Checks whether both all page modules and the Global Cache State are fully hydrated.
 */
export function isAppFullyHydrated(): boolean {
  return areAllAppModulesLoaded() && GlobalCacheService.isHydrated();
}

/**
 * Fast progressive pre-workspace hydration pipeline:
 * 1. Loads ONLY the core page module (Dashboard + optional deep-linked tab)
 * 2. Warms ONLY the core identity/project/notification caches
 * 3. Kicks off gentle background cache & module preloading after returning
 */
export async function hydrateAppBeforeWorkspace(
  onProgress?: (percent: number, stageLabel: string) => void,
  initialTab?: string
): Promise<void> {
  if (isAppCoreReady(initialTab)) {
    onProgress?.(100, 'میز کار آماده است');
    startBackgroundCacheWarmup(600);
    startBackgroundModulePreload(1200);
    return;
  }

  onProgress?.(20, 'در حال بارگذاری میز کار سامانه...');
  await preloadCoreModules(initialTab, (modPercent) => {
    const mapped = Math.min(65, Math.max(20, Math.round(20 + modPercent * 0.45)));
    onProgress?.(mapped, 'در حال بارگذاری میز کار سامانه...');
  });

  await warmUpCoreCache((cachePercent, label) => {
    const mapped = Math.min(100, Math.max(65, Math.round(65 + cachePercent * 0.35)));
    onProgress?.(mapped, label);
  });

  // Schedule non-blocking background warmup for remaining modules & operational caches
  startBackgroundCacheWarmup(900);
  startBackgroundModulePreload(1500);
}
