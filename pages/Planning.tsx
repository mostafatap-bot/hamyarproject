import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CalendarRange,
  Clock,
  DollarSign,
  Printer,
  TrendingUp,
} from 'lucide-react';
import { appToast } from '../components/ui';
import {
  DelayClaim,
  DelayClaimCategory,
  LossClaim,
  LossClaimItem,
  Notification,
  PeriodicComparisonItem,
  PlanningActivity,
  PlanningDelayLog,
  PlanningProgressReport,
  Project,
} from '../types';
import { ModuleId, OrganizationType } from '../systemAdminTypes';
import { SystemAdminService } from '../services/systemAdminService';
import { EvmEngineService } from '../services/evmEngineService';
import { NotificationService } from '../services/notificationService';
import { PlanningWorkspaceInput } from '../services/planningReportTemplate';
import PlanningOfficialPrintModal, {
  PlanningPrintModalInitialState,
} from '../src/components/planning/PlanningOfficialPrintModal';
import { getTodayShamsi } from '../utils/dateUtils';
import {
  ContractRuleEngine,
  ContractStrategySummary,
  CpmAndTiaEngine,
  EvmSnapshotMetricsV2,
  PlanningV2Store,
  ProjectControlWorkspaceV2,
} from '../src/planning/v2';
import {
  DelaysAndClaimsWorkspace,
  LossClaimsWorkspace,
  ScheduleWorkspace,
  TrackingEvmWorkspace,
} from '../src/planning/v2/ui';

type PlanningSpaceId = 'SCHEDULE' | 'TRACKING_EVM' | 'DELAYS_TIA' | 'LOSS_CLAIMS';

const loadProjects = (): Project[] => {
  try {
    const raw = localStorage.getItem('hamyar_projects');
    if (!raw || raw === 'undefined' || raw === 'null') return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((p): p is Project => Boolean(p && typeof p === 'object' && p.id !== undefined && p.id !== null))
      : [];
  } catch {
    return [];
  }
};

interface PlanningErrorBoundaryProps {
  children: React.ReactNode;
  onRetry: () => void;
  onResetCache?: () => void;
}

class PlanningErrorBoundary extends React.Component<
  PlanningErrorBoundaryProps,
  { hasError: boolean; message: string }
> {
  constructor(props: PlanningErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'خطای غیرمنتظره در رندر بخش برنامه‌ریزی' };
  }

  componentDidCatch(error: Error) {
    console.error('PlanningErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/70 rounded-3xl p-8 text-center space-y-5 shadow-sm max-w-2xl mx-auto my-6"
          dir="rtl"
        >
          <div className="space-y-2">
            <h3 className="text-base font-black text-rose-700 dark:text-rose-400">
              بروز خطا در نمایش بخش کنترل و برنامه‌ریزی
            </h3>
            <p className="text-xs leading-6 text-stone-600 dark:text-slate-300 max-w-lg mx-auto">
              بخشی از داده‌های ذخیره‌شده یا ساختار موقت برنامه‌ریزی با خطا مواجه شد. می‌توانید دوباره همگام‌سازی کنید یا کش برنامه‌ریزی را بدون آسیب به اسناد قرارداد و صورت‌وضعیت‌ها بازسازی نمایید.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                try {
                  this.props.onRetry();
                } catch (e) {
                  console.error('Retry failed:', e);
                }
              }}
              className="px-4 py-2.5 rounded-xl bg-stone-900 dark:bg-amber-600 hover:bg-stone-800 dark:hover:bg-amber-500 text-white text-xs font-black transition-colors cursor-pointer"
            >
              تلاش مجدد و همگام‌سازی
            </button>
            {this.props.onResetCache && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  try {
                    this.props.onResetCache?.();
                  } catch (e) {
                    console.error('Cache reset failed:', e);
                  }
                }}
                className="px-4 py-2.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                بازسازی ایمن کش برنامه‌ریزی از قرارداد
              </button>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const createSafeEmptyWorkspace = (projectId: string, _project?: Project): ProjectControlWorkspaceV2 => ({
  version: 2,
  projectId: String(projectId || '1'),
  activeNodes: [],
  baselines: [],
  snapshots: [],
  delayEvents: [],
  claims: [],
  lastUpdatedAt: new Date().toISOString(),
});

function PlanningInner({ onRequestSafeReset }: { onRequestSafeReset: () => void }) {
  const [currentUser] = useState(() => {
    try {
      return SystemAdminService.getCurrentUser();
    } catch {
      return null;
    }
  });
  const userOrgType: OrganizationType | undefined = useMemo(() => {
    if (!currentUser?.orgId) return undefined;
    return SystemAdminService.getOrganization(currentUser.orgId)?.type;
  }, [currentUser]);

  const [projects, setProjects] = useState<Project[]>(loadProjects);
  const accessibleProjects = useMemo(
    () => projects.filter((p) => SystemAdminService.canUserAccessProject(p.id, currentUser)),
    [projects, currentUser],
  );

  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    const saved = localStorage.getItem('hamyar_selected_project_id');
    if (saved && saved !== 'undefined' && saved !== 'null') return saved;
    const list = loadProjects();
    return list.length > 0 ? String(list[0].id) : '1';
  });

  useEffect(() => {
    if (
      accessibleProjects.length > 0 &&
      !accessibleProjects.some((p) => String(p.id) === String(selectedProjectId))
    ) {
      setSelectedProjectId(String(accessibleProjects[0].id));
    }
  }, [accessibleProjects, selectedProjectId]);

  const activeProject: Project = useMemo(() => {
    return (
      accessibleProjects.find((p) => String(p.id) === String(selectedProjectId)) ||
      projects.find((p) => String(p.id) === String(selectedProjectId)) ||
      projects[0] ||
      ({ id: selectedProjectId || '1', title: 'پروژه فعال', initialBudget: 0 } as Project)
    );
  }, [accessibleProjects, projects, selectedProjectId]);

  const [activeSpace, setActiveSpace] = useState<PlanningSpaceId>('SCHEDULE');
  const [workspace, setWorkspace] = useState<ProjectControlWorkspaceV2>(() => {
    try {
      return PlanningV2Store.loadWorkspace(selectedProjectId, activeProject);
    } catch (e) {
      console.error('Initial loadWorkspace failed:', e);
      return createSafeEmptyWorkspace(selectedProjectId, activeProject);
    }
  });
  const [syncVersion, setSyncVersion] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [officialPrintState, setOfficialPrintState] =
    useState<PlanningPrintModalInitialState | null>(null);

  // Notification & Deep-Link state
  const [unreadRecordIds, setUnreadRecordIds] = useState<Set<string>>(() => {
    try {
      return currentUser ? NotificationService.getUnreadRecordIds(currentUser.id) : new Set();
    } catch {
      return new Set();
    }
  });
  const [highlightedRecordId, setHighlightedRecordId] = useState<string | null>(null);
  const [requestedEvmSubView, setRequestedEvmSubView] = useState<
    'OVERVIEW_SCURVE' | 'SNAPSHOTS' | undefined
  >(undefined);
  const [focusEvmNonce, setFocusEvmNonce] = useState(0);
  const [requestedDelaySubTab, setRequestedDelaySubTab] = useState<
    'DELAY_REGISTER_TIA' | 'EOT_CLAIMS' | undefined
  >(undefined);
  const [focusDelayNonce, setFocusDelayNonce] = useState(0);

  // Re-entrancy & debounce refs to guarantee zero synchronous storage loops
  const isSyncingRef = useRef(false);
  const syncTimerRef = useRef<number | null>(null);
  const highlightClearTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    if (msg.includes('خطا') || msg.includes('نامعتبر') || msg.includes('الزامی')) {
      appToast.error(msg);
    } else {
      appToast.success(msg);
    }
    setToastMessage(null);
  }, []);

  const handleRecordOpened = useCallback(
    (recordId: string) => {
      if (!currentUser || !recordId) return;
      const key = String(recordId);
      if (unreadRecordIds.has(key)) {
        NotificationService.markRecordAsRead(key, currentUser.id);
        setUnreadRecordIds((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [currentUser, unreadRecordIds],
  );

  // Refresh unread records when notifications change online or locally
  useEffect(() => {
    if (!currentUser) return;
    const refreshUnread = () => {
      setUnreadRecordIds(NotificationService.getUnreadRecordIds(currentUser.id));
    };
    window.addEventListener('notification-updated', refreshUnread);
    const unsub = NotificationService.subscribeToOnlineNotifications(currentUser.id, refreshUnread);
    return () => {
      window.removeEventListener('notification-updated', refreshUnread);
      if (typeof unsub === 'function') unsub();
    };
  }, [currentUser]);

  // Reload workspace safely without triggering recursive storage loops
  const refreshWorkspaceFromStore = useCallback(
    (runCrossModuleSync: boolean, forceContractWbs = false) => {
      if (isSyncingRef.current) return;
      isSyncingRef.current = true;
      try {
        const freshProjects = loadProjects();
        setProjects(freshProjects);
        const freshProject =
          freshProjects.find((p) => String(p.id) === String(selectedProjectId)) ||
          activeProject;
        if (runCrossModuleSync) {
          const res = PlanningV2Store.syncProjectWithContractAndExecution(
            selectedProjectId,
            getTodayShamsi(),
            freshProject,
            forceContractWbs ? { forceContractWbs: true } : undefined,
          );
          setWorkspace(res.workspace);
        } else {
          setWorkspace(PlanningV2Store.loadWorkspace(selectedProjectId, freshProject));
        }
        setSyncVersion((v) => v + 1);
      } catch (err) {
        console.error('refreshWorkspaceFromStore failed:', err);
        try {
          setWorkspace(PlanningV2Store.loadWorkspace(selectedProjectId, activeProject));
        } catch {
          setWorkspace(createSafeEmptyWorkspace(selectedProjectId, activeProject));
        }
      } finally {
        window.setTimeout(() => {
          isSyncingRef.current = false;
        }, 50);
      }
    },
    [selectedProjectId, activeProject],
  );

  useEffect(() => {
    refreshWorkspaceFromStore(true, true);
  }, [selectedProjectId]);

  useEffect(() => {
    const handleProjectChanged = (e?: Event) => {
      const custom = e as CustomEvent<{ projectId?: string }>;
      const nextId =
        custom?.detail?.projectId || localStorage.getItem('hamyar_selected_project_id');
      if (nextId && String(nextId) !== String(selectedProjectId)) {
        setSelectedProjectId(String(nextId));
      }
    };

    const scheduleModuleSync = (forceContract = false) => {
      if (isSyncingRef.current) return;
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
      syncTimerRef.current = window.setTimeout(() => {
        syncTimerRef.current = null;
        refreshWorkspaceFromStore(true, forceContract);
      }, 120);
    };

    const handleStorageEvent = (e: Event) => {
      // Only honor real StorageEvent or cross-module updates when not mid-sync
      if (e instanceof StorageEvent && e.key && e.key.startsWith('hamyar_planning_v2_')) {
        if (!isSyncingRef.current) {
          refreshWorkspaceFromStore(false);
        }
        return;
      }
      const key = e instanceof StorageEvent ? e.key || '' : '';
      const isContractKey =
        key === 'hamyar_projects' ||
        key === 'hamyar_cbs_contracts' ||
        key === 'hamyar_cbs_nodes' ||
        key === 'hamyar_estimates' ||
        key === 'hamyar_planning_activities' ||
        key === 'hamyar_variations';
      const isFinancialProgressKey =
        key === 'hamyar_minutes' ||
        key === 'hamyar_metres' ||
        key === 'hamyar_statements' ||
        key === 'hamyar_cbs_statements' ||
        key === 'hamyar_adjustments';
      if (isContractKey || isFinancialProgressKey || !key) {
        scheduleModuleSync(isContractKey);
      }
    };

    const contractEvents = [
      'cbs-contracts-updated',
      'cbs-nodes-updated',
      'estimates-updated',
      'wbs-updated',
      'projects-updated',
      'planning-activities-updated',
      'contracts-updated',
      'hamyar_remote_sync_completed',
      'hamyar_database_restored',
    ];
    const executionEvents = [
      'focus',
      'daily-reports-updated',
      'minutes-updated',
      'metres-updated',
      'statements-updated',
      'cbs-statements-updated',
      'adjustments-updated',
      'variations-updated',
      'qc-updated',
      'quality-control-updated',
      'hse-records-updated',
      'materials-updated',
      'hamyar-materials-extra-updated',
      'mrs-updated',
      'miv-updated',
      'permits-updated',
      'planning-reports-updated',
      'delay-claims-updated',
      'loss-claims-updated',
      'meetings-updated',
      'letters-updated',
      'dashboard-refresh',
    ];
    const onContractEvent = () => scheduleModuleSync(true);
    const onExecutionEvent = () => scheduleModuleSync(false);

    window.addEventListener('project-changed', handleProjectChanged);
    window.addEventListener('storage', handleStorageEvent);
    contractEvents.forEach((ev) => window.addEventListener(ev, onContractEvent));
    executionEvents.forEach((ev) => window.addEventListener(ev, onExecutionEvent));

    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
      window.removeEventListener('project-changed', handleProjectChanged);
      window.removeEventListener('storage', handleStorageEvent);
      contractEvents.forEach((ev) => window.removeEventListener(ev, onContractEvent));
      executionEvents.forEach((ev) => window.removeEventListener(ev, onExecutionEvent));
    };
  }, [selectedProjectId, refreshWorkspaceFromStore]);

  // Deep-link / notification navigation helper
  const focusRecordFromDeepLink = useCallback(
    (tabHint?: string | null, recordId?: string | null, targetProjectId?: string | null, modHint?: string | null) => {
      if (
        targetProjectId &&
        accessibleProjects.some((p) => String(p.id) === String(targetProjectId)) &&
        String(targetProjectId) !== String(selectedProjectId)
      ) {
        setSelectedProjectId(String(targetProjectId));
        localStorage.setItem('hamyar_selected_project_id', String(targetProjectId));
      }

      const normTab = (tabHint || '').toLowerCase();
      const normMod = (modHint || '').toUpperCase();

      if (
        normTab === 'reports' ||
        normTab === 'tracking' ||
        normTab === 'tracking_evm' ||
        normMod === 'PLANNING_REPORTS' ||
        normMod === 'PLANNING_TRACKING' ||
        normMod === 'PROGRESS_TRACKING'
      ) {
        setActiveSpace('TRACKING_EVM');
        setRequestedEvmSubView('SNAPSHOTS');
        setFocusEvmNonce((n) => n + 1);
      } else if (
        normTab === 'delays' ||
        normTab === 'delay' ||
        normTab === 'delays_tia' ||
        normMod === 'DELAY_CLAIMS'
      ) {
        setActiveSpace('DELAYS_TIA');
        setRequestedDelaySubTab('EOT_CLAIMS');
        setFocusDelayNonce((n) => n + 1);
      } else if (
        normTab === 'loss_claims' ||
        normTab === 'loss' ||
        normMod === 'LOSS_CLAIMS'
      ) {
        setActiveSpace('LOSS_CLAIMS');
      } else if (normTab === 'gantt' || normTab === 'schedule' || normMod === 'PLANNING') {
        setActiveSpace('SCHEDULE');
      }

      if (recordId) {
        const recKey = String(recordId);
        setHighlightedRecordId(recKey);
        handleRecordOpened(recKey);

        window.setTimeout(() => {
          const el = document.getElementById(`record-${recKey}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 220);

        if (highlightClearTimerRef.current !== null) {
          window.clearTimeout(highlightClearTimerRef.current);
        }
        highlightClearTimerRef.current = window.setTimeout(() => {
          setHighlightedRecordId(null);
          if (window.location.search.includes('recordId=')) {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }, 3500);
      }
    },
    [accessibleProjects, selectedProjectId, handleRecordOpened],
  );

  // Inspect initial URL params on mount
  useEffect(() => {
    if (!currentUser) return;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    const recordId = params.get('recordId');
    const projectId = params.get('projectId');
    if (tab || recordId) {
      focusRecordFromDeepLink(tab, recordId, projectId);
    }
  }, [currentUser, focusRecordFromDeepLink]);

  // Listen to global notification clicks and focus-record events
  useEffect(() => {
    const handleGlobalNotificationClick = (e: Event) => {
      const n = (e as CustomEvent<Notification>).detail;
      if (!n) return;
      const mod = (n.module || '').toUpperCase();
      if (
        mod.includes('PLANNING') ||
        mod.includes('PROGRESS') ||
        mod === 'DELAY_CLAIMS' ||
        mod === 'LOSS_CLAIMS'
      ) {
        NotificationService.markAsRead(n.id);
        focusRecordFromDeepLink(null, n.recordId, n.projectId, mod);
      }
    };

    const handleFocusRecord = (e: Event) => {
      const detail = (e as CustomEvent<{ recordId?: string; module?: string }>).detail;
      if (!detail?.recordId) return;
      focusRecordFromDeepLink(null, detail.recordId, null, detail.module);
    };

    window.addEventListener('hamyar-notification-clicked', handleGlobalNotificationClick);
    window.addEventListener('hamyar-focus-record', handleFocusRecord);
    return () => {
      window.removeEventListener('hamyar-notification-clicked', handleGlobalNotificationClick);
      window.removeEventListener('hamyar-focus-record', handleFocusRecord);
    };
  }, [focusRecordFromDeepLink]);

  // Permissions
  const isSystemAdmin = useMemo(
    () =>
      currentUser?.role === 'SYSTEM_ADMIN' ||
      localStorage.getItem('user_role') === 'SYSTEM_ADMIN' ||
      currentUser?.username === 'admin',
    [currentUser],
  );

  const canEditWbs = useMemo(() => {
    if (isSystemAdmin) return true;
    if (!currentUser) return false;
    return (
      SystemAdminService.checkPermission(currentUser.id, ModuleId.PLANNING, 'edit') ||
      SystemAdminService.checkPermission(currentUser.id, ModuleId.PLANNING, 'create')
    );
  }, [isSystemAdmin, currentUser]);

  const canCreatePlanning = useMemo(() => {
    if (isSystemAdmin) return true;
    if (!currentUser) return false;
    return SystemAdminService.checkPermission(currentUser.id, ModuleId.PLANNING, 'create');
  }, [isSystemAdmin, currentUser]);

  const canUnlockReplan = useMemo(() => {
    if (isSystemAdmin) return true;
    const role = currentUser?.role || localStorage.getItem('user_role') || '';
    return (
      role.includes('EMPLOYER') ||
      role.includes('CONSULTANT') ||
      userOrgType === OrganizationType.EMPLOYER ||
      userOrgType === OrganizationType.CONSULTANT
    );
  }, [isSystemAdmin, currentUser, userOrgType]);

  // Unread badges per Planning tab
  const unreadCounts = useMemo(() => {
    const snaps = Array.isArray(workspace?.snapshots) ? workspace.snapshots : [];
    const claims = Array.isArray(workspace?.claims) ? workspace.claims : [];
    const snapshots = snaps.filter((s) => s && unreadRecordIds.has(String(s.id))).length;
    const eotClaims = claims.filter(
      (c) => c && c.claimKind === 'EOT_DELAY' && unreadRecordIds.has(String(c.id)),
    ).length;
    const lossClaims = claims.filter(
      (c) => c && c.claimKind === 'FINANCIAL_LOSS' && unreadRecordIds.has(String(c.id)),
    ).length;
    return { snapshots, eotClaims, lossClaims };
  }, [workspace?.snapshots, workspace?.claims, unreadRecordIds]);

  // Derived Contract & EVM summary
  const contractSummary = useMemo<ContractStrategySummary>(() => {
    try {
      return PlanningV2Store.getContractStrategy(selectedProjectId, activeProject, workspace);
    } catch (err) {
      console.error('getContractStrategy failed:', err);
      const today = getTodayShamsi();
      const baseBudget = Number(activeProject?.initialBudget || activeProject?.baseBudget || 0) || 0;
      return {
        projectId: String(selectedProjectId || '1'),
        contractTitle: activeProject?.title || 'پروژه فعال',
        contractNumber: activeProject?.contractNumber ? String(activeProject.contractNumber) : '',
        contractType: 'FEHREST_BAHA',
        contractTypeLabel: 'قرارداد فهرست‌بها',
        progressMode: 'BOQ_WEIGHTED',
        rulesOfCreditLabel: 'مبنای پیش‌فرض قرارداد',
        methodologySummary: 'ارزیابی بر اساس داده‌های پایه قرارداد',
        hasValidBudget: baseBudget > 0,
        initialBudget: baseBudget,
        approvedVariationsAmount: 0,
        effectiveBAC: baseBudget,
        adjustmentAmount: 0,
        variationPercent: 0,
        ceilingThresholdLabel: 'سقف ۲۵٪ ماده ۲۹',
        isArticle29Applicable: true,
        isNear25Ceiling: false,
        isOver25Ceiling: false,
        costPlusFeePercent: 0,
        costCeiling: 0,
        directCostAC: 0,
        managementFeeAC: 0,
        gmpBurnRatePercent: 0,
        isNearCostCeiling: false,
        isOverCostCeiling: false,
        initialStartDate: activeProject?.startDate || today,
        initialEndDate: activeProject?.endDate || today,
        effectiveEndDate: activeProject?.endDate || today,
        approvedEotDays: 0,
        pendingEotDays: 0,
        approvedCompensableDays: 0,
        approvedNonCompensableDays: 0,
        approvedLossClaimAmount: 0,
        contractRevisionsCount: 0,
        currency: 'ریال',
      };
    }
  }, [selectedProjectId, activeProject, workspace, syncVersion]);

  const evmMetrics = useMemo<EvmSnapshotMetricsV2>(() => {
    try {
      return ContractRuleEngine.computeEvmAndForecast(
        Array.isArray(workspace?.activeNodes) ? workspace.activeNodes : [],
        contractSummary,
        getTodayShamsi(),
      );
    } catch (err) {
      console.error('computeEvmAndForecast failed:', err);
      const fallbackBac = Number(contractSummary.effectiveBAC || 0) || 0;
      return {
        bac: fallbackBac,
        pv: 0,
        ev: 0,
        ac: 0,
        baseAC: 0,
        adjustmentAmount: 0,
        sv: 0,
        cv: 0,
        spi: 1,
        cpi: 1,
        eacStandard: fallbackBac,
        eacCriticalRatio: fallbackBac,
        eacRevised: fallbackBac,
        vac: 0,
        tcpi: 1,
        directCostAC: 0,
        managementFeeAC: 0,
        gmpBurnRatePercent: 0,
        forecastEndDate: contractSummary.effectiveEndDate,
        scheduleVarianceDays: 0,
        scheduleHealth: 'ON_TRACK',
        costHealth: 'ON_BUDGET',
      };
    }
  }, [workspace?.activeNodes, contractSummary]);

  const handleManualSyncAll = () => {
    isSyncingRef.current = true;
    try {
      const freshProjects = loadProjects();
      setProjects(freshProjects);
      const freshProject =
        freshProjects.find((p) => String(p.id) === String(selectedProjectId)) ||
        activeProject;
      const res = PlanningV2Store.syncProjectWithContractAndExecution(
        selectedProjectId,
        getTodayShamsi(),
        freshProject,
        { forceContractWbs: true },
      );
      setWorkspace(res.workspace);
      setSyncVersion((v) => v + 1);
      showToast(
        `همگام‌سازی با ساختار شکست قرارداد، ${res.syncedDailyReportsCount} گزارش روزانه و ${res.approvedStatementsCount} صورت‌وضعیت انجام شد.`,
      );
    } catch (err) {
      console.error('handleManualSyncAll failed:', err);
      showToast('همگام‌سازی با برخی داده‌های ناقص مواجه شد. کش از قرارداد بازسازی شد.');
      try {
        const rebuilt = PlanningV2Store.resetCorruptedWorkspaceCache(selectedProjectId, activeProject);
        setWorkspace(rebuilt);
        setSyncVersion((v) => v + 1);
      } catch {
        setWorkspace(createSafeEmptyWorkspace(selectedProjectId, activeProject));
      }
    } finally {
      window.setTimeout(() => {
        isSyncingRef.current = false;
      }, 50);
    }
  };

  // Print input adapter directly from V2 workspace
  const planningWorkspaceInput: PlanningWorkspaceInput = useMemo(() => {
    const activeNodes = Array.isArray(workspace?.activeNodes) ? workspace.activeNodes.filter(Boolean) : [];
    const snaps = Array.isArray(workspace?.snapshots) ? workspace.snapshots.filter(Boolean) : [];
    const dEvents = Array.isArray(workspace?.delayEvents) ? workspace.delayEvents.filter(Boolean) : [];
    const claimsList = Array.isArray(workspace?.claims) ? workspace.claims.filter(Boolean) : [];

    const activities: PlanningActivity[] = activeNodes.map((n) => ({
      id: n.id,
      projectId: n.projectId,
      code: n.code || '',
      title: n.title || '',
      cbsNodeId: n.cbsNodeId,
      weightPercent: Number(n.weightPercent || 0),
      financialWeightPercent: Number(n.financialWeightPercent || 0),
      discipline: n.discipline,
      disciplineTitle: n.disciplineTitle,
      mappedBoqCodes: n.mappedBoqCodes,
      baselineStartDate: n.baselineStartDate,
      baselineEndDate: n.baselineEndDate,
      actualStartDate: n.actualStartDate,
      actualEndDate: n.actualEndDate,
      durationDays: Number(n.durationDays || 1),
      plannedProgress: Number(n.plannedProgress || 0),
      actualProgress: Number(n.actualProgress || 0),
      isCriticalPath: Boolean(n.isCriticalPath),
      earlyStartDate: n.earlyStartDate,
      earlyFinishDate: n.earlyFinishDate,
      lateStartDate: n.lateStartDate,
      lateFinishDate: n.lateFinishDate,
      totalFloatDays: n.totalFloatDays,
      freeFloatDays: n.freeFloatDays,
      isSummaryTask: Boolean(n.isSummaryTask),
      parentCode: n.parentCode,
      level: n.level,
      status: n.status || 'NOT_STARTED',
      predecessorCodes: n.predecessorCodes,
      unit: n.unit,
      totalQuantity: n.totalQuantity,
      unitPrice: n.unitPrice,
      allocatedAmount: n.allocatedAmount,
      executedQuantity: n.executedQuantity,
    }));

    const progressReports: PlanningProgressReport[] = snaps.map((snap) => ({
      id: snap.id,
      projectId: snap.projectId,
      reportNumber: snap.snapshotNumber,
      reportTitle: snap.title,
      reportType:
        snap.snapshotKind === 'REBASELINE_PROPOSAL' ? 'REBASELINE' : 'PERIODIC_PROGRESS',
      periodStartDate: snap.periodStartDate,
      periodEndDate: snap.periodEndDate || snap.dataDate,
      plannedPhysicalProgress: Number(snap.plannedPhysicalPercent || 0),
      actualPhysicalProgress: Number(snap.actualPhysicalPercent || 0),
      plannedFinancialProgress: Number(snap.plannedFinancialPercent || 0),
      actualFinancialProgress: Number(snap.actualFinancialPercent || 0),
      ev: Number(snap.evm?.ev ?? 0),
      pv: Number(snap.evm?.pv ?? 0),
      ac: Number(snap.evm?.ac ?? 0),
      cpi: Number(snap.evm?.cpi ?? 1),
      spi: Number(snap.evm?.spi ?? 1),
      description: snap.description,
      delaysSummary: snap.delaysSummary,
      correctiveActions: snap.correctiveActions,
      versionTag: snap.baselineVersion,
      status: snap.status,
      assigneeId: snap.assigneeId,
      assigneeName: snap.assigneeName,
      workflowHistory: snap.workflowHistory,
      createdById: snap.createdById,
      ownerOrgId: snap.ownerOrgId,
      currentOrgId: snap.currentOrgId,
      isFinalFrozen: snap.isFinalFrozen,
    }));

    const comparisonItems: PeriodicComparisonItem[] = snaps.map((snap) => ({
      id: snap.id,
      date: snap.dataDate,
      periodType: snap.periodType,
      periodLabel: snap.snapshotNumber,
      planTitle: snap.title,
      plannedPercent: Number(snap.plannedPhysicalPercent || 0),
      actualPercent: Number(snap.actualPhysicalPercent || 0),
      variance: Number(snap.variancePercent || 0),
      spi: Number(snap.evm?.spi ?? 1),
      status: snap.evm?.scheduleHealth || 'ON_TRACK',
    }));

    const delayLogs: PlanningDelayLog[] = dEvents.map((ev) => ({
      id: ev.id,
      projectId: ev.projectId,
      activityCode: ev.activityCode || '-',
      activityTitle: ev.activityTitle || ev.title,
      delayDays: Number(ev.grossDays || 0),
      category:
        ev.responsibility === 'NON_EXCUSABLE_CONTRACTOR'
          ? 'CONTRACTOR_DELAY'
          : ev.category === 'WEATHER_FORCE_MAJEURE'
          ? 'WEATHER'
          : ev.category === 'FINANCIAL'
          ? 'FINANCIAL'
          : ev.category === 'MATERIALS'
          ? 'MATERIALS'
          : 'EMPLOYER_DELAY',
      rootCause: ev.rootCause,
      impactAnalysis:
        ev.criticalImpactDays !== undefined
          ? `اثر مسیر بحرانی: ${ev.criticalImpactDays} روز`
          : '',
      correctiveAction: ev.correctiveAction || '',
      date: ev.startDate,
    }));

    const delayClaims: DelayClaim[] = claimsList
      .filter((c) => c.claimKind === 'EOT_DELAY')
      .map((c) => ({
        id: c.id,
        projectId: c.projectId,
        claimNumber: c.claimNumber,
        title: c.title,
        periodTitle: c.periodTitle,
        claimDate: c.claimDate,
        preparedBy: c.preparedBy,
        contractorName: c.contractorName,
        consultantName: c.consultantName,
        employerName: c.employerName,
        targetPeriodStart: c.targetPeriodStart,
        targetPeriodEnd: c.targetPeriodEnd,
        items: (c.items || []).filter(Boolean).map((it) => ({
          id: it.id,
          claimId: c.id,
          title: it.title,
          category: (it.category || 'TECHNICAL') as DelayClaimCategory,
          startDate: it.startDate,
          endDate: it.endDate,
          grossDays: Number(it.grossDays || 0),
          claimedDays: Number(it.claimedDays || 0),
          approvedDays: it.approvedDays,
          isJustified: it.responsibility !== 'NON_EXCUSABLE_CONTRACTOR',
          isCompensable: it.responsibility === 'EXCUSABLE_COMPENSABLE',
          impactType: it.impactType || 'CRITICAL_PATH',
          activityCode: it.activityCode,
          activityTitle: it.activityTitle,
          contractClauseRef: it.contractClauseRef,
          rootCause: it.rootCause,
          description: it.description,
        })),
        totalGrossDays: Number(c.totalGrossDays || 0),
        totalOverlapDays: Number(c.totalOverlapDays || 0),
        totalNetJustifiedDays: Number(c.totalNetJustifiedDays || 0),
        totalUnjustifiedDays: Math.max(
          0,
          Number(c.totalGrossDays || 0) - Number(c.totalOverlapDays || 0) - Number(c.totalNetJustifiedDays || 0),
        ),
        requestedNewEndDate: c.requestedNewEndDate,
        introduction: c.introduction,
        contractualSummary: c.legalBasisSummary,
        methodology: c.calculationMethodology,
        conclusion: c.conclusion,
        status: c.status,
        assigneeId: c.assigneeId,
        assigneeName: c.assigneeName,
        workflowHistory: c.workflowHistory,
        createdById: c.createdById,
        ownerOrgId: c.ownerOrgId,
        currentOrgId: c.currentOrgId,
        isFinalFrozen: c.isFinalFrozen,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      }));

    const lossClaims: LossClaim[] = claimsList
      .filter((c) => c.claimKind === 'FINANCIAL_LOSS')
      .map((c) => ({
        id: c.id,
        projectId: c.projectId,
        claimNumber: c.claimNumber,
        title: c.title,
        periodTitle: c.periodTitle,
        claimDate: c.claimDate,
        preparedBy: c.preparedBy,
        contractorName: c.contractorName,
        consultantName: c.consultantName,
        employerName: c.employerName,
        targetPeriodStart: c.targetPeriodStart,
        targetPeriodEnd: c.targetPeriodEnd,
        items: (c.items || []).filter(Boolean).map((it) => ({
          id: it.id,
          claimId: c.id,
          title: it.title,
          category: (it.category || 'SITE_OVERHEAD') as LossClaimItem['category'],
          startDate: it.startDate,
          endDate: it.endDate,
          daysCount: Number(it.claimedDays || 0),
          unit: it.unit || 'روز',
          quantity: Number(it.quantity || 1),
          unitRate: Number(it.unitRate || 0),
          totalClaimedAmount: Number(it.totalClaimedAmount || 0),
          consultantApprovedAmount: it.consultantApprovedAmount,
          employerApprovedAmount: it.employerApprovedAmount,
          contractClauseRef: it.contractClauseRef,
          rootCause: it.rootCause,
          calculationBasis: it.calculationBasis || '',
          description: it.description,
        })),
        totalClaimedAmount: Number(c.totalClaimedAmount || 0),
        totalConsultantApprovedAmount: c.totalConsultantApprovedAmount,
        totalEmployerApprovedAmount: c.totalEmployerApprovedAmount,
        introduction: c.introduction,
        legalBasisSummary: c.legalBasisSummary,
        calculationMethodology: c.calculationMethodology,
        conclusion: c.conclusion,
        status: c.status,
        assigneeId: c.assigneeId,
        assigneeName: c.assigneeName,
        workflowHistory: c.workflowHistory,
        createdById: c.createdById,
        ownerOrgId: c.ownerOrgId,
        currentOrgId: c.currentOrgId,
        isFinalFrozen: c.isFinalFrozen,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      }));

    let safeContractState: ReturnType<typeof EvmEngineService.calculateEffectiveProjectContractState>;
    try {
      safeContractState = EvmEngineService.calculateEffectiveProjectContractState(
        selectedProjectId,
        activeProject,
      );
    } catch (err) {
      console.error('calculateEffectiveProjectContractState failed:', err);
      safeContractState = {
        contractType: contractSummary.contractType,
        contractTypeLabel: contractSummary.contractTypeLabel,
        rulesOfCreditLabel: contractSummary.rulesOfCreditLabel,
        hasValidBudget: contractSummary.hasValidBudget,
        initialBudget: contractSummary.initialBudget || 0,
        approvedVariationsAmount: contractSummary.approvedVariationsAmount || 0,
        effectiveBAC: contractSummary.effectiveBAC || 0,
        adjustmentAmount: contractSummary.adjustmentAmount || 0,
        variationPercent: contractSummary.variationPercent || 0,
        ceilingThresholdLabel: contractSummary.ceilingThresholdLabel,
        isArticle29Applicable: contractSummary.isArticle29Applicable,
        isNear25Ceiling: contractSummary.isNear25Ceiling,
        isOver25Ceiling: contractSummary.isOver25Ceiling,
        costPlusFeePercent: contractSummary.costPlusFeePercent,
        costCeiling: contractSummary.costCeiling,
        isNearCostCeiling: contractSummary.isNearCostCeiling,
        isOverCostCeiling: contractSummary.isOverCostCeiling,
        approvedEotDays: contractSummary.approvedEotDays || 0,
        pendingEotDays: contractSummary.pendingEotDays || 0,
        approvedLossClaimAmount: contractSummary.approvedLossClaimAmount || 0,
      };
    }

    let safeAsPlannedVsAsBuiltRows: ReturnType<typeof CpmAndTiaEngine.computeAsPlannedVsAsBuilt> = [];
    try {
      safeAsPlannedVsAsBuiltRows = CpmAndTiaEngine.computeAsPlannedVsAsBuilt(
        activeNodes,
        getTodayShamsi(),
      );
    } catch (err) {
      console.error('computeAsPlannedVsAsBuilt failed:', err);
      safeAsPlannedVsAsBuiltRows = [];
    }

    return {
      activities,
      filteredActivities: activities,
      comparisonItems,
      progressReports,
      delayLogs,
      filteredDelayLogs: delayLogs,
      delayClaims,
      lossClaims,
      contractState: safeContractState,
      asPlannedVsAsBuiltRows: safeAsPlannedVsAsBuiltRows,
      evmForecast: evmMetrics,
    };
  }, [workspace, selectedProjectId, activeProject, evmMetrics, contractSummary]);

  return (
    <div
      className="theme-adaptive-module space-y-6 pb-12 text-right text-stone-900 dark:text-slate-100"
      dir="rtl"
    >
      {/* Toast Notification (matching TechnicalOffice) */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-[200] max-w-md px-5 py-3 rounded-2xl bg-stone-900 dark:bg-slate-800 text-white text-xs font-bold shadow-2xl border border-stone-700">
          {toastMessage}
        </div>
      )}

      {/* Dynamic Header matching TechnicalOffice */}
      <div className="bg-white dark:bg-slate-900 p-8 rounded-[2.5rem] border border-stone-200/80 dark:border-slate-800 shadow-sm flex flex-col xl:flex-row justify-between items-center gap-8">
        <div className="flex flex-wrap items-center gap-6">
          <div className="w-16 h-16 bg-stone-900 dark:bg-slate-800 rounded-[1.5rem] flex items-center justify-center text-amber-500 shadow-2xl shadow-stone-500/20 border border-transparent dark:border-slate-700 shrink-0">
            <CalendarRange size={32} />
          </div>
          <div>
            <h2 className="text-2xl font-black text-stone-900 dark:text-white tracking-tight">
              کنترل و برنامه‌ریزی هوشمند
            </h2>
            <p className="text-stone-500 dark:text-slate-400 text-xs font-bold mt-1">
              ساختار شکست قرارداد، گانت، ارزش کسب‌شده (EVM)، تاخیرات TIA و لوایح ضرر و زیان
            </p>
          </div>
          <div className="flex items-center gap-2 bg-white dark:bg-slate-800 text-stone-900 dark:text-white p-2.5 rounded-2xl border border-stone-300 dark:border-slate-700 shadow-sm">
            <Building2 size={18} className="text-amber-600 mr-2 shrink-0" />
            <select
              value={selectedProjectId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedProjectId(val);
                localStorage.setItem('hamyar_selected_project_id', val);
                window.dispatchEvent(
                  new CustomEvent('project-changed', { detail: { projectId: val } }),
                );
              }}
              className="bg-transparent text-xs font-black text-stone-900 dark:text-white outline-none cursor-pointer pl-4"
            >
              {accessibleProjects.length === 0 ? (
                <option value="">هیچ پروژه مجازی یافت نشد</option>
              ) : (
                accessibleProjects.map((p) => (
                  <option
                    key={p.id}
                    value={p.id}
                    className="bg-white dark:bg-slate-900 text-stone-900 dark:text-white font-bold"
                  >
                    {p.title} ({p.contractNumber || 'پروژه'})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <div className="flex bg-stone-100/80 dark:bg-slate-800/80 p-1.5 rounded-[1.5rem] gap-1.5 flex-wrap justify-center border border-stone-200/50 dark:border-slate-700/60">
          {(
            [
              {
                id: 'SCHEDULE',
                label: 'ساختار شکست و گانت',
                icon: <CalendarRange size={18} />,
                badge: 0,
              },
              {
                id: 'TRACKING_EVM',
                label: 'پایش و ارزش کسب‌شده',
                icon: <TrendingUp size={18} />,
                badge: unreadCounts.snapshots,
              },
              {
                id: 'DELAYS_TIA',
                label: 'تاخیرات و تحلیل TIA',
                icon: <Clock size={18} />,
                badge: unreadCounts.eotClaims,
              },
              {
                id: 'LOSS_CLAIMS',
                label: 'لوایح ضرر و زیان',
                icon: <DollarSign size={18} />,
                badge: unreadCounts.lossClaims,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSpace(tab.id)}
              className={`px-5 py-2.5 rounded-2xl text-xs font-black flex items-center gap-2.5 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                activeSpace === tab.id
                  ? 'bg-stone-900 text-white shadow-lg shadow-stone-900/20 dark:bg-amber-600'
                  : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-black leading-none">
                  {tab.badge}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Contract Context & Official Print Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-2 text-xs text-stone-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-black text-stone-900 dark:text-slate-100">
            {activeProject.title}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-bold">{contractSummary.contractTypeLabel}</span>
          {contractSummary.contractNumber && (
            <>
              <span aria-hidden="true">·</span>
              <span>شماره قرارداد: {contractSummary.contractNumber}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            شروع: {contractSummary.initialStartDate} · پایان مجاز: {contractSummary.effectiveEndDate}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setOfficialPrintState({ kind: 'OVERALL_STATUS' })}
          className="px-3 py-2 bg-stone-900 dark:bg-amber-600 hover:bg-stone-800 dark:hover:bg-amber-500 text-white rounded-xl text-[10px] font-bold transition-all flex items-center gap-1.5 shadow-sm hover:shadow-md whitespace-nowrap shrink-0 cursor-pointer"
          title="چاپ رسمی و خروجی گزارشات برنامه‌ریزی"
        >
          <Printer size={15} />
          <span>چاپ رسمی</span>
        </button>
      </div>

      {/* Active 4 Spaces wrapped in ErrorBoundary */}
      <PlanningErrorBoundary
        key={`${selectedProjectId}-${activeSpace}`}
        onRetry={handleManualSyncAll}
        onResetCache={onRequestSafeReset}
      >
        {activeSpace === 'SCHEDULE' && (
          <ScheduleWorkspace
            projectId={selectedProjectId}
            project={activeProject}
            workspace={workspace}
            contractSummary={contractSummary}
            canEditWbs={canEditWbs}
            canUnlockReplan={canUnlockReplan}
            onWorkspaceChange={setWorkspace}
            onSyncAll={handleManualSyncAll}
            onShowToast={showToast}
            onOpenPrintModal={(kind) => setOfficialPrintState({ kind })}
          />
        )}

        {activeSpace === 'TRACKING_EVM' && (
          <TrackingEvmWorkspace
            projectId={selectedProjectId}
            project={activeProject}
            workspace={workspace}
            contractSummary={contractSummary}
            evm={evmMetrics}
            currentUser={currentUser}
            userOrgType={userOrgType}
            canCreatePlanning={canCreatePlanning}
            unreadRecordIds={unreadRecordIds}
            highlightedRecordId={highlightedRecordId}
            requestedSubView={requestedEvmSubView}
            focusSubViewNonce={focusEvmNonce}
            onRecordOpened={handleRecordOpened}
            onWorkspaceChange={setWorkspace}
            onSyncAll={handleManualSyncAll}
            onShowToast={showToast}
            onOpenPrintModal={(kind, targetId) =>
              setOfficialPrintState({ kind, targetId })
            }
          />
        )}

        {activeSpace === 'DELAYS_TIA' && (
          <DelaysAndClaimsWorkspace
            projectId={selectedProjectId}
            project={activeProject}
            workspace={workspace}
            contractSummary={contractSummary}
            currentUser={currentUser}
            userOrgType={userOrgType}
            canCreatePlanning={canCreatePlanning}
            unreadRecordIds={unreadRecordIds}
            highlightedRecordId={highlightedRecordId}
            requestedSubTab={requestedDelaySubTab}
            focusSubTabNonce={focusDelayNonce}
            onRecordOpened={handleRecordOpened}
            onWorkspaceChange={setWorkspace}
            onShowToast={showToast}
            onOpenPrintModal={(kind, targetId) =>
              setOfficialPrintState({ kind, targetId })
            }
          />
        )}

        {activeSpace === 'LOSS_CLAIMS' && (
          <LossClaimsWorkspace
            projectId={selectedProjectId}
            project={activeProject}
            workspace={workspace}
            contractSummary={contractSummary}
            currentUser={currentUser}
            userOrgType={userOrgType}
            canCreatePlanning={canCreatePlanning}
            unreadRecordIds={unreadRecordIds}
            highlightedRecordId={highlightedRecordId}
            onRecordOpened={handleRecordOpened}
            onWorkspaceChange={setWorkspace}
            onShowToast={showToast}
            onOpenPrintModal={(kind, targetId) =>
              setOfficialPrintState({ kind, targetId })
            }
          />
        )}
      </PlanningErrorBoundary>

      {/* Unified Official Print & CSV Export Modal */}
      {officialPrintState && (
        <PlanningErrorBoundary
          key={`print-${selectedProjectId}`}
          onRetry={() => setOfficialPrintState(null)}
        >
          <PlanningOfficialPrintModal
            key={selectedProjectId}
            isOpen={Boolean(officialPrintState)}
            onClose={() => setOfficialPrintState(null)}
            initialState={officialPrintState}
            project={activeProject}
            workspaceInput={planningWorkspaceInput}
            hasActiveFilters={false}
          />
        </PlanningErrorBoundary>
      )}
    </div>
  );
}

export default function Planning() {
  const [recoveryKey, setRecoveryKey] = useState(0);

  const handleSafeResetCache = useCallback(() => {
    try {
      const savedId = localStorage.getItem('hamyar_selected_project_id');
      const allProjects = loadProjects();
      const targetId =
        savedId && savedId !== 'undefined' && savedId !== 'null'
          ? savedId
          : allProjects[0]?.id
          ? String(allProjects[0].id)
          : '1';
      const fallbackProject =
        allProjects.find((p) => String(p.id) === String(targetId)) || allProjects[0];
      PlanningV2Store.resetCorruptedWorkspaceCache(targetId, fallbackProject);
    } catch (err) {
      console.error('Safe cache reset failed:', err);
    } finally {
      setRecoveryKey((k) => k + 1);
    }
  }, []);

  const handleRetry = useCallback(() => {
    setRecoveryKey((k) => k + 1);
  }, []);

  return (
    <PlanningErrorBoundary
      key={recoveryKey}
      onRetry={handleRetry}
      onResetCache={handleSafeResetCache}
    >
      <PlanningInner key={recoveryKey} onRequestSafeReset={handleSafeResetCache} />
    </PlanningErrorBoundary>
  );
}
