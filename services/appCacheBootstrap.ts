/**
 * Application Cache & Module Hydration Bootstrap
 *
 * Coordinates preloading all vital React page modules AND warming up the
 * Global Cache State across all core services right after login (and on
 * authenticated session reload) BEFORE rendering the main workspace.
 * Yields animation frames between micro-batches so the loading spinner stays 60fps.
 */

import { GlobalCacheService } from './globalCacheService';
import { SystemAdminService } from './systemAdminService';
import { HRService } from './hrService';
import { NotificationService } from './notificationService';
import { HseService } from './hseService';
import { DccService } from './dccService';
import { ensureSampleFehrestBahaTestDataSeeded } from './sampleFehrestBahaSeed';
import {
  preloadAllAppModules,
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

let inFlightWarmup: Promise<void> | null = null;

/**
 * Warms up the Global Cache State across all core services in frame-yielded steps.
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
      // Step 1: Organizations, Projects, Access, Users & Active User Identity
      onProgress?.(15, 'در حال بارگذاری ساختار سازمان‌ها، پروژه‌ها و کاربران...');
      ensureSampleFehrestBahaTestDataSeeded();
      const orgs = SystemAdminService.getOrganizations();
      if (orgs.length > 0) {
        SystemAdminService.getOrganization(orgs[0].id);
      }
      SystemAdminService.getProjects();
      SystemAdminService.getProjectsRaw();
      SystemAdminService.getAccess();
      const users = SystemAdminService.getUsers();
      const currentUser = SystemAdminService.getCurrentUser();
      await yieldFrame();

      // Step 2: HR Personnel, Indexes & Active User / Key Profiles
      onProgress?.(35, 'در حال کش‌گذاری اطلاعات پرسنلی و پروفایل‌های کاربری...');
      const personnel = HRService.getPersonnelList();
      HRService.getDeletedPersonnelTombstones();
      if (personnel.length > 0) {
        HRService.getPersonnelById(personnel[0].id);
        if (personnel[0].userId) {
          HRService.getPersonnelByUserId(personnel[0].userId);
        }
      }
      if (currentUser) {
        HRService.getUserHRProfile(currentUser);
      }
      // Pre-warm HR profiles for active users (capped to avoid long stalls on huge orgs)
      const usersToWarm = users.slice(0, 60);
      for (const u of usersToWarm) {
        HRService.getUserHRProfile(u);
      }
      await yieldFrame();

      // Step 3: Notifications & Core Operational Datasets
      onProgress?.(60, 'در حال آماده‌سازی اسناد دفتر فنی، پیمان و اعلان‌ها...');
      if (currentUser) {
        NotificationService.getUserNotifications(currentUser.id, currentUser.orgId);
        NotificationService.getUnreadCount(currentUser.id, currentUser.orgId);
      }
      GlobalCacheService.preparseKeys(OPERATIONAL_CACHE_KEYS.slice(0, 14));
      await yieldFrame();

      // Step 4: Planning, QC, Communications & Remaining Datasets
      onProgress?.(80, 'در حال آماده‌سازی ماژول‌های کنترل پروژه، کیفیت و مکاتبات...');
      GlobalCacheService.preparseKeys(OPERATIONAL_CACHE_KEYS.slice(14));
      await yieldFrame();

      // Step 5: HSE & Unified DCC Document Archive Aggregation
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
 * Checks whether both all page modules and the Global Cache State are hydrated.
 */
export function isAppFullyHydrated(): boolean {
  return areAllAppModulesLoaded() && GlobalCacheService.isHydrated();
}

/**
 * Full pre-workspace hydration pipeline:
 * 1. Preloads all React page modules (0% -> 60% of bar)
 * 2. Warms up Global Cache State across all core services (60% -> 100% of bar)
 */
export async function hydrateAppBeforeWorkspace(
  onProgress?: (percent: number, stageLabel: string) => void
): Promise<void> {
  if (isAppFullyHydrated()) {
    onProgress?.(100, 'سامانه آماده استفاده است');
    return;
  }

  onProgress?.(10, 'در حال بارگذاری کامل ماژول‌های سامانه...');
  await preloadAllAppModules((_done, _total, modPercent) => {
    const mapped = Math.min(60, Math.max(10, Math.round(10 + modPercent * 0.5)));
    onProgress?.(mapped, 'در حال بارگذاری کامل ماژول‌های سامانه...');
  });

  await warmUpGlobalCache((cachePercent, label) => {
    const mapped = Math.min(100, Math.max(60, Math.round(60 + cachePercent * 0.4)));
    onProgress?.(mapped, label);
  });
}
