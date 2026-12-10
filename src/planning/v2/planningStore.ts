import {
  BaselineActivity,
  DailyReport,
  DelayClaim,
  DelayClaimCategory,
  DelayClaimItem,
  LossClaim,
  LossClaimItem,
  PeriodicPlanRecord,
  PlanningActivity,
  PlanningDelayLog,
  PlanningProgressReport,
  ProgressTrackingRecord,
  Project,
  ProjectBaseline,
  WorkflowEvent,
  WorkflowStatus,
} from '../../../types';
import {
  addDaysToShamsiDate,
  calculateShamsiDayDiff,
  compareShamsiDates,
  getTodayShamsi,
} from '../../../utils/dateUtils';
import { DatabaseBackupService } from '../../../services/databaseBackupService';
import { GlobalCacheService } from '../../../services/globalCacheService';
import { NotificationService } from '../../../services/notificationService';
import { PlanningContractAdapter } from './contractAdapter';
import {
  ContractRuleEngine,
  RebaselineLegalityCheckResult,
  WeightedProgressResultV2,
} from './contractRuleEngine';
import { CpmAndTiaEngine } from './cpmAndTiaEngine';
import {
  BaselineLegalTrigger,
  ContractStrategySummary,
  DelayEventCategoryV2,
  DelayEventLogV2,
  DelayResponsibilityType,
  EvmSnapshotMetricsV2,
  PeriodSnapshotV2,
  ProgressCollectionMethod,
  ProgressInputMode,
  ProjectControlWorkspaceV2,
  ScheduleBaselineV2,
  ScheduleNodeV2,
  SnapshotNodeEntryV2,
  UnifiedClaimDossierV2,
  UnifiedClaimItemV2,
} from './types';

const V2_KEY_PREFIX = 'hamyar_planning_v2_';

const loadStorage = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw === 'undefined' || raw === 'null') return fallback;
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback)) {
      return (Array.isArray(parsed)
        ? parsed.filter((x) => x !== null && x !== undefined)
        : fallback) as unknown as T;
    }
    return parsed as T;
  } catch {
    return fallback;
  }
};

const loadCleanArray = <T extends Record<string, any>>(key: string): T[] => {
  const arr = loadStorage<any[]>(key, []);
  return Array.isArray(arr)
    ? arr.filter((item): item is T => Boolean(item && typeof item === 'object'))
    : [];
};

const saveStorage = <T,>(key: string, value: T): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error(`Error writing ${key}:`, err);
  }
};

const mergeProjectSlice = <T extends { projectId?: string }>(
  key: string,
  projectId: string,
  nextSlice: T[],
): void => {
  const pId = String(projectId).trim();
  const existing = loadCleanArray<T>(key);
  const others = existing.filter(
    (item) => String(item?.projectId || '').trim() !== pId,
  );
  saveStorage(key, [...others, ...nextSlice]);
  GlobalCacheService.invalidate(key);
};

const safeNumOr = (v: any, fb = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
};

const safeStr = (v: any, fb = ''): string => {
  if (v === null || v === undefined) return fb;
  const s = String(v);
  return s === 'undefined' || s === 'null' ? fb : s;
};

const safeShamsi = (v: any, fb: string): string => {
  if (typeof v !== 'string') return fb;
  const trimmed = v.trim();
  return /^\d{4}\/\d{1,2}\/\d{1,2}$/.test(trimmed) ? trimmed : fb;
};

const normalizeEvmSnapshot = (raw: any): EvmSnapshotMetricsV2 => {
  const bac = safeNumOr(raw?.bac, 0);
  const pv = safeNumOr(raw?.pv, 0);
  const ev = safeNumOr(raw?.ev, 0);
  const ac = safeNumOr(raw?.ac, 0);
  const spi = safeNumOr(raw?.spi, 1);
  const cpi = safeNumOr(raw?.cpi, 1);
  return {
    bac,
    pv,
    ev,
    ac,
    baseAC: safeNumOr(raw?.baseAC, ac),
    adjustmentAmount: safeNumOr(raw?.adjustmentAmount, 0),
    sv: safeNumOr(raw?.sv, ev - pv),
    cv: safeNumOr(raw?.cv, ev - ac),
    spi,
    cpi,
    eacStandard: safeNumOr(raw?.eacStandard, bac),
    eacCriticalRatio: safeNumOr(raw?.eacCriticalRatio, bac),
    eacRevised: safeNumOr(raw?.eacRevised, safeNumOr(raw?.eacStandard, bac)),
    vac: safeNumOr(raw?.vac, 0),
    tcpi: safeNumOr(raw?.tcpi, 1),
    scheduleVarianceDays: safeNumOr(raw?.scheduleVarianceDays, 0),
    forecastEndDate: typeof raw?.forecastEndDate === 'string' && raw.forecastEndDate ? raw.forecastEndDate : '---',
    scheduleHealth: raw?.scheduleHealth || 'ON_TRACK',
    costHealth: raw?.costHealth || 'ON_BUDGET',
    directCostAC: safeNumOr(raw?.directCostAC, ac),
    managementFeeAC: safeNumOr(raw?.managementFeeAC, 0),
    gmpBurnRatePercent: safeNumOr(raw?.gmpBurnRatePercent, 0),
  };
};

const normalizeScheduleNode = (
  n: any,
  pId: string,
  idx: number,
  fallbackStart: string,
  fallbackEnd: string,
): ScheduleNodeV2 => {
  const code = safeStr(n?.code, String(idx + 1).padStart(2, '0'));
  const bStart = safeShamsi(n?.baselineStartDate, fallbackStart);
  const bEnd = safeShamsi(n?.baselineEndDate, bStart || fallbackEnd);
  return {
    ...n,
    id: safeStr(n?.id, `v2-node-${pId}-${idx + 1}`),
    projectId: safeStr(n?.projectId, pId),
    code,
    title: safeStr(n?.title, `فعالیت ${code}`),
    parentCode: n?.parentCode ? safeStr(n.parentCode) : undefined,
    level: Math.max(1, safeNumOr(n?.level, code.split('.').filter(Boolean).length || 1)),
    isSummaryTask: Boolean(n?.isSummaryTask),
    cbsNodeId: n?.cbsNodeId !== undefined && n?.cbsNodeId !== null ? safeStr(n.cbsNodeId) : code,
    mappedBoqCodes: Array.isArray(n?.mappedBoqCodes)
      ? n.mappedBoqCodes.filter((x: any) => x !== null && x !== undefined && x !== '').map((x: any) => String(x))
      : undefined,
    unit: n?.unit !== undefined && n?.unit !== null ? safeStr(n.unit) : undefined,
    totalQuantity: n?.totalQuantity !== undefined && n?.totalQuantity !== null && Number.isFinite(Number(n.totalQuantity)) ? Number(n.totalQuantity) : undefined,
    executedQuantity: n?.executedQuantity !== undefined && n?.executedQuantity !== null && Number.isFinite(Number(n.executedQuantity)) ? Number(n.executedQuantity) : undefined,
    unitPrice: n?.unitPrice !== undefined && n?.unitPrice !== null && Number.isFinite(Number(n.unitPrice)) ? Number(n.unitPrice) : undefined,
    allocatedAmount: n?.allocatedAmount !== undefined && n?.allocatedAmount !== null && Number.isFinite(Number(n.allocatedAmount)) ? Number(n.allocatedAmount) : undefined,
    weightPercent: safeNumOr(n?.weightPercent, 0),
    financialWeightPercent: safeNumOr(n?.financialWeightPercent, safeNumOr(n?.weightPercent, 0)),
    predecessorCodes: safeStr(n?.predecessorCodes, ''),
    baselineStartDate: bStart,
    baselineEndDate: bEnd,
    durationDays: Math.max(1, safeNumOr(n?.durationDays, 1)),
    plannedProgress: safeNumOr(n?.plannedProgress, 0),
    actualProgress: safeNumOr(n?.actualProgress, 0),
    isCriticalPath: Boolean(n?.isCriticalPath),
    status: n?.status || 'NOT_STARTED',
  };
};

const normalizeWorkspace = (
  raw: any,
  pId: string,
): ProjectControlWorkspaceV2 => {
  const today = getTodayShamsi();
  const activeNodes = (Array.isArray(raw?.activeNodes) ? raw.activeNodes : [])
    .filter((n: any) => Boolean(n && typeof n === 'object'))
    .map((n: any, idx: number) => normalizeScheduleNode(n, pId, idx, today, today));

  const baselines: ScheduleBaselineV2[] = (Array.isArray(raw?.baselines) ? raw.baselines : [])
    .filter((bl: any) => Boolean(bl && typeof bl === 'object'))
    .map((bl: any, idx: number) => ({
      ...bl,
      id: safeStr(bl.id, `v2-bl-${pId}-${idx + 1}`),
      projectId: safeStr(bl.projectId, pId),
      version: safeStr(bl.version, `BL-${String(idx + 1).padStart(2, '0')}`),
      title: safeStr(bl.title, 'برنامه مبنای پروژه'),
      approvalDate: safeShamsi(bl.approvalDate, today),
      legalTrigger: bl.legalTrigger || 'INITIAL_CONTRACT',
      totalBAC: safeNumOr(bl.totalBAC, 0),
      status: bl.status || 'ACTIVE',
      isLocked: Boolean(bl.isLocked),
      nodes: (Array.isArray(bl.nodes) ? bl.nodes : [])
        .filter((n: any) => Boolean(n && typeof n === 'object'))
        .map((n: any, nIdx: number) => normalizeScheduleNode(n, pId, nIdx, today, today)),
      createdAt: safeStr(bl.createdAt, new Date().toISOString()),
    }));

  const snapshots: PeriodSnapshotV2[] = (Array.isArray(raw?.snapshots) ? raw.snapshots : [])
    .filter((s: any) => Boolean(s && typeof s === 'object'))
    .map((s: any, idx: number) => {
      const dataDate = safeShamsi(s.dataDate || s.periodEndDate, today);
      return {
        ...s,
        id: safeStr(s.id, `v2-snap-${pId}-${idx + 1}`),
        projectId: safeStr(s.projectId, pId),
        snapshotNumber: safeStr(s.snapshotNumber, `SNAP-${String(idx + 1).padStart(3, '0')}`),
        title: safeStr(s.title, `گزارش دوره‌ای ${dataDate}`),
        snapshotKind: s.snapshotKind || 'PERIODIC_CONTROL',
        periodType: s.periodType || 'MONTHLY',
        dataDate,
        periodStartDate: safeShamsi(s.periodStartDate, dataDate),
        periodEndDate: safeShamsi(s.periodEndDate, dataDate),
        plannedPhysicalPercent: safeNumOr(s.plannedPhysicalPercent, 0),
        actualPhysicalPercent: safeNumOr(s.actualPhysicalPercent, 0),
        variancePercent: safeNumOr(s.variancePercent, 0),
        plannedFinancialPercent: safeNumOr(s.plannedFinancialPercent, 0),
        actualFinancialPercent: safeNumOr(s.actualFinancialPercent, 0),
        evm: normalizeEvmSnapshot(s.evm),
        nodeEntries: (Array.isArray(s.nodeEntries) ? s.nodeEntries : [])
          .filter((e: any) => Boolean(e && typeof e === 'object'))
          .map((e: any, eIdx: number) => ({
            ...e,
            nodeId: safeStr(e.nodeId, `entry-${eIdx}`),
            code: safeStr(e.code, ''),
            title: safeStr(e.title, ''),
            weightPercent: safeNumOr(e.weightPercent, 0),
            previousPlannedPercent: safeNumOr(e.previousPlannedPercent, 0),
            plannedPercent: safeNumOr(e.plannedPercent, 0),
            previousActualPercent: safeNumOr(e.previousActualPercent, 0),
            actualPercent: safeNumOr(e.actualPercent, 0),
            deltaActualPercent: safeNumOr(e.deltaActualPercent, 0),
            executedQuantity:
              e.executedQuantity !== undefined && e.executedQuantity !== null && Number.isFinite(Number(e.executedQuantity))
                ? Number(e.executedQuantity)
                : undefined,
            periodQuantity:
              e.periodQuantity !== undefined && e.periodQuantity !== null && Number.isFinite(Number(e.periodQuantity))
                ? Number(e.periodQuantity)
                : undefined,
          })),
        proposedNodes: Array.isArray(s.proposedNodes)
          ? s.proposedNodes
              .filter((pn: any) => Boolean(pn && typeof pn === 'object'))
              .map((pn: any, pIdx: number) => normalizeScheduleNode(pn, pId, pIdx, today, today))
          : undefined,
        recordedBy: safeStr(s.recordedBy, 'کنترل پروژه'),
        status: s.status || WorkflowStatus.DRAFT,
        workflowHistory: (Array.isArray(s.workflowHistory) ? s.workflowHistory : []).filter(
          (ev: any) => Boolean(ev && typeof ev === 'object'),
        ),
        createdAt: safeStr(s.createdAt, new Date().toISOString()),
      };
    });

  const delayEvents: DelayEventLogV2[] = (Array.isArray(raw?.delayEvents) ? raw.delayEvents : [])
    .filter((ev: any) => Boolean(ev && typeof ev === 'object'))
    .map((ev: any, idx: number) => {
      const sDate = safeShamsi(ev.startDate, today);
      return {
        ...ev,
        id: safeStr(ev.id, `v2-del-${pId}-${idx + 1}`),
        projectId: safeStr(ev.projectId, pId),
        eventCode: safeStr(ev.eventCode, `DEL-${String(idx + 1).padStart(3, '0')}`),
        title: safeStr(ev.title, `رویداد تاخیر ${idx + 1}`),
        activityCode: ev.activityCode ? safeStr(ev.activityCode) : undefined,
        activityTitle: ev.activityTitle ? safeStr(ev.activityTitle) : undefined,
        startDate: sDate,
        endDate: safeShamsi(ev.endDate, sDate),
        grossDays: Math.max(0, safeNumOr(ev.grossDays, 0)),
        responsibility: ev.responsibility || 'EXCUSABLE_COMPENSABLE',
        category: ev.category || 'TECHNICAL',
        rootCause: safeStr(ev.rootCause, ''),
        sourceType: ev.sourceType || 'MANUAL',
        createdAt: safeStr(ev.createdAt, new Date().toISOString()),
      };
    });

  const claims: UnifiedClaimDossierV2[] = (Array.isArray(raw?.claims) ? raw.claims : [])
    .filter((c: any) => Boolean(c && typeof c === 'object'))
    .map((c: any, idx: number) => ({
      ...c,
      id: safeStr(c.id, `v2-claim-${pId}-${idx + 1}`),
      projectId: safeStr(c.projectId, pId),
      claimKind: c.claimKind === 'FINANCIAL_LOSS' ? 'FINANCIAL_LOSS' : 'EOT_DELAY',
      claimNumber: safeStr(c.claimNumber, `CLM-${String(idx + 1).padStart(3, '0')}`),
      title: safeStr(c.title, `لایحه ${idx + 1}`),
      claimDate: safeShamsi(c.claimDate, today),
      targetPeriodStart: safeShamsi(c.targetPeriodStart, today),
      targetPeriodEnd: safeShamsi(c.targetPeriodEnd, today),
      sourceDelayEventIds: Array.isArray(c.sourceDelayEventIds)
        ? c.sourceDelayEventIds.filter(Boolean).map(String)
        : [],
      items: (Array.isArray(c.items) ? c.items : [])
        .filter((it: any) => Boolean(it && typeof it === 'object'))
        .map((it: any, iIdx: number) => ({
          ...it,
          id: safeStr(it.id, `clm-it-${idx + 1}-${iIdx + 1}`),
          title: safeStr(it.title, `ردیف ${iIdx + 1}`),
          startDate: safeShamsi(it.startDate, today),
          endDate: safeShamsi(it.endDate, today),
          grossDays: safeNumOr(it.grossDays, 0),
          claimedDays: safeNumOr(it.claimedDays, 0),
          approvedDays:
            it.approvedDays !== undefined && it.approvedDays !== null && Number.isFinite(Number(it.approvedDays))
              ? Number(it.approvedDays)
              : undefined,
          quantity:
            it.quantity !== undefined && it.quantity !== null && Number.isFinite(Number(it.quantity))
              ? Number(it.quantity)
              : undefined,
          unitRate:
            it.unitRate !== undefined && it.unitRate !== null && Number.isFinite(Number(it.unitRate))
              ? Number(it.unitRate)
              : undefined,
          totalClaimedAmount: safeNumOr(it.totalClaimedAmount, 0),
          consultantApprovedAmount:
            it.consultantApprovedAmount !== undefined && it.consultantApprovedAmount !== null && Number.isFinite(Number(it.consultantApprovedAmount))
              ? Number(it.consultantApprovedAmount)
              : undefined,
          employerApprovedAmount:
            it.employerApprovedAmount !== undefined && it.employerApprovedAmount !== null && Number.isFinite(Number(it.employerApprovedAmount))
              ? Number(it.employerApprovedAmount)
              : undefined,
        })),
      workflowHistory: (Array.isArray(c.workflowHistory) ? c.workflowHistory : []).filter(
        (ev: any) => Boolean(ev && typeof ev === 'object'),
      ),
      status: c.status || WorkflowStatus.DRAFT,
      totalGrossDays: safeNumOr(c.totalGrossDays, 0),
      totalOverlapDays: safeNumOr(c.totalOverlapDays, 0),
      totalNetJustifiedDays: safeNumOr(c.totalNetJustifiedDays, 0),
      totalCompensableDays: safeNumOr(c.totalCompensableDays, 0),
      totalNonCompensableDays: safeNumOr(c.totalNonCompensableDays, 0),
      totalClaimedAmount: safeNumOr(c.totalClaimedAmount, 0),
      createdAt: safeStr(c.createdAt, new Date().toISOString()),
    }));

  return {
    version: 2,
    projectId: pId,
    activeNodes,
    baselines,
    snapshots,
    delayEvents,
    claims,
    migratedFromLegacyAt: raw?.migratedFromLegacyAt,
    lastUpdatedAt: raw?.lastUpdatedAt || new Date().toISOString(),
  };
};

const mapLegacyStatusToWorkflow = (
  rawStatus?: string,
  workflowStatus?: WorkflowStatus,
): WorkflowStatus => {
  if (workflowStatus) return workflowStatus;
  if (rawStatus === 'APPROVED') return WorkflowStatus.APPROVED_BY_EMPLOYER;
  if (rawStatus === 'SUBMITTED') return WorkflowStatus.SENT_TO_CONSULTANT;
  return WorkflowStatus.DRAFT;
};

const mapLegacyDelayCategory = (
  cat?: PlanningDelayLog['category'],
): DelayEventCategoryV2 => {
  switch (cat) {
    case 'WEATHER':
      return 'WEATHER_FORCE_MAJEURE';
    case 'FINANCIAL':
      return 'FINANCIAL';
    case 'MATERIALS':
      return 'MATERIALS';
    case 'EMPLOYER_DELAY':
      return 'EMPLOYER_OBSTACLES';
    default:
      return 'TECHNICAL';
  }
};

const mapLegacyDelayResponsibility = (
  cat?: PlanningDelayLog['category'],
): DelayResponsibilityType => {
  if (cat === 'CONTRACTOR_DELAY') return 'NON_EXCUSABLE_CONTRACTOR';
  if (cat === 'WEATHER') return 'EXCUSABLE_NON_COMPENSABLE';
  return 'EXCUSABLE_COMPENSABLE';
};

const mapResponsibilityToLegacyDelayCategory = (
  resp: DelayResponsibilityType,
  cat: DelayEventCategoryV2,
): PlanningDelayLog['category'] => {
  if (resp === 'NON_EXCUSABLE_CONTRACTOR') return 'CONTRACTOR_DELAY';
  if (cat === 'WEATHER_FORCE_MAJEURE') return 'WEATHER';
  if (cat === 'FINANCIAL') return 'FINANCIAL';
  if (cat === 'MATERIALS') return 'MATERIALS';
  if (cat === 'EMPLOYER_OBSTACLES' || cat === 'PERMITS_LAND') return 'EMPLOYER_DELAY';
  return 'TECHNICAL';
};

const activityToNodeV2 = (act: PlanningActivity): ScheduleNodeV2 => {
  const today = getTodayShamsi();
  const bStart = safeShamsi(act?.baselineStartDate, today);
  const bEnd = safeShamsi(act?.baselineEndDate, bStart);
  const code = safeStr(act?.code, '');
  return {
    id: safeStr(act?.id, `v2-act-${Date.now()}`),
    projectId: safeStr(act?.projectId, '1'),
    code,
    title: safeStr(act?.title, code || 'فعالیت'),
    parentCode: act?.parentCode ? safeStr(act.parentCode) : undefined,
    level: act?.level || (code.split('.').filter(Boolean).length || 1),
    isSummaryTask: Boolean(act?.isSummaryTask),
    cbsNodeId: act?.cbsNodeId ? safeStr(act.cbsNodeId) : code,
    mappedBoqCodes: Array.isArray(act?.mappedBoqCodes)
      ? act.mappedBoqCodes.filter(Boolean).map(String)
      : undefined,
    discipline: act?.discipline,
    disciplineTitle: act?.disciplineTitle,
    unit: act?.unit ? safeStr(act.unit) : undefined,
    totalQuantity: act?.totalQuantity,
    executedQuantity: act?.executedQuantity,
    unitPrice: act?.unitPrice,
    allocatedAmount: act?.allocatedAmount,
    weightPercent: safeNumOr(act?.weightPercent, 0),
    financialWeightPercent:
      act?.financialWeightPercent !== undefined
        ? safeNumOr(act.financialWeightPercent, 0)
        : safeNumOr(act?.weightPercent, 0),
    predecessorCodes: act?.predecessorCodes ? safeStr(act.predecessorCodes) : '',
    baselineStartDate: bStart,
    baselineEndDate: bEnd,
    actualStartDate: act?.actualStartDate,
    actualEndDate: act?.actualEndDate,
    durationDays:
      safeNumOr(act?.durationDays, 0) ||
      Math.max(1, calculateShamsiDayDiff(bStart, bEnd)),
    plannedProgress: safeNumOr(act?.plannedProgress, 0),
    actualProgress: safeNumOr(act?.actualProgress, 0),
    earlyStartDate: act?.earlyStartDate,
    earlyFinishDate: act?.earlyFinishDate,
    lateStartDate: act?.lateStartDate,
    lateFinishDate: act?.lateFinishDate,
    totalFloatDays: act?.totalFloatDays,
    freeFloatDays: act?.freeFloatDays,
    isCriticalPath: Boolean(act?.isCriticalPath),
    isNearCritical:
      !act?.isCriticalPath &&
      act?.totalFloatDays !== undefined &&
      act.totalFloatDays > 0 &&
      act.totalFloatDays <= 10,
    status: act?.status || 'NOT_STARTED',
    originalBaselineStartDate: act?.originalBaselineStartDate,
    originalBaselineEndDate: act?.originalBaselineEndDate,
    originalDurationDays: act?.originalDurationDays,
    replanRevisionCount: act?.replanRevisionCount,
    actualProgressAtReplan: act?.actualProgressAtReplan,
    replanDate: act?.replanDate,
  };
};

const nodeV2ToActivity = (node: ScheduleNodeV2): PlanningActivity => ({
  id: node.id,
  projectId: node.projectId,
  code: node.code,
  title: node.title,
  cbsNodeId: node.cbsNodeId,
  weightPercent: node.weightPercent,
  financialWeightPercent: node.financialWeightPercent,
  discipline: node.discipline,
  disciplineTitle: node.disciplineTitle,
  mappedBoqCodes: node.mappedBoqCodes,
  baselineStartDate: node.baselineStartDate,
  baselineEndDate: node.baselineEndDate,
  actualStartDate: node.actualStartDate,
  actualEndDate: node.actualEndDate,
  durationDays: node.durationDays,
  plannedProgress: node.plannedProgress,
  actualProgress: node.actualProgress,
  isCriticalPath: node.isCriticalPath,
  earlyStartDate: node.earlyStartDate,
  earlyFinishDate: node.earlyFinishDate,
  lateStartDate: node.lateStartDate,
  lateFinishDate: node.lateFinishDate,
  totalFloatDays: node.totalFloatDays,
  freeFloatDays: node.freeFloatDays,
  isSummaryTask: node.isSummaryTask,
  parentCode: node.parentCode,
  level: node.level,
  status: node.status,
  predecessorCodes: node.predecessorCodes,
  unit: node.unit,
  totalQuantity: node.totalQuantity,
  unitPrice: node.unitPrice,
  allocatedAmount: node.allocatedAmount,
  executedQuantity: node.executedQuantity,
  originalBaselineStartDate: node.originalBaselineStartDate,
  originalBaselineEndDate: node.originalBaselineEndDate,
  originalDurationDays: node.originalDurationDays,
  replanRevisionCount: node.replanRevisionCount,
  actualProgressAtReplan: node.actualProgressAtReplan,
  replanDate: node.replanDate,
});

const baselineActivityToNodeV2 = (
  projectId: string,
  act: BaselineActivity,
): ScheduleNodeV2 => {
  const today = getTodayShamsi();
  const pStart = safeShamsi(act?.plannedStartDate, today);
  const pEnd = safeShamsi(act?.plannedEndDate, pStart);
  const code = safeStr(act?.code, '');
  return {
    id: safeStr(act?.id, `v2-blnode-${Date.now()}`),
    projectId,
    code,
    title: safeStr(act?.title, code || 'فعالیت'),
    level: code.split('.').filter(Boolean).length || 1,
    isSummaryTask: false,
    cbsNodeId: act?.cbsNodeId ? safeStr(act.cbsNodeId) : code,
    unit: act?.unit ? safeStr(act.unit) : undefined,
    totalQuantity: act?.totalQuantity,
    unitPrice: act?.unitPrice,
    allocatedAmount: act?.bac,
    weightPercent: safeNumOr(act?.weightPercent, 0),
    financialWeightPercent: safeNumOr(act?.weightPercent, 0),
    baselineStartDate: pStart,
    baselineEndDate: pEnd,
    durationDays:
      safeNumOr(act?.durationDays, 0) ||
      Math.max(1, calculateShamsiDayDiff(pStart, pEnd)),
    plannedProgress: 0,
    actualProgress: 0,
    isCriticalPath: Boolean(act?.isCriticalPath),
    status: 'NOT_STARTED',
  };
};

const nodeV2ToBaselineActivity = (
  node: ScheduleNodeV2,
  totalBAC: number,
): BaselineActivity => ({
  id: node.id,
  code: node.code,
  title: node.title,
  cbsNodeId: node.cbsNodeId,
  weightPercent: node.weightPercent,
  plannedStartDate: node.baselineStartDate,
  plannedEndDate: node.baselineEndDate,
  durationDays: node.durationDays,
  bac:
    node.allocatedAmount && node.allocatedAmount > 0
      ? node.allocatedAmount
      : Math.round((totalBAC * (node.financialWeightPercent ?? node.weightPercent)) / 100),
  unit: node.unit,
  totalQuantity: node.totalQuantity,
  unitPrice: node.unitPrice,
  isCriticalPath: node.isCriticalPath,
});

const buildEmptyEvmMetrics = (
  contractSummary: ContractStrategySummary,
  plannedFinancialPercent: number,
  actualFinancialPercent: number,
  acFallback = 0,
  dataDate?: string,
): EvmSnapshotMetricsV2 => {
  const bac =
    contractSummary.contractType === 'COST_PLUS' && contractSummary.costCeiling > 0
      ? contractSummary.costCeiling
      : contractSummary.effectiveBAC;
  const pv = Math.round((bac * plannedFinancialPercent) / 100);
  const ev = Math.round((bac * actualFinancialPercent) / 100);
  const ac = acFallback;
  const sv = ev - pv;
  const cv = ev - ac;
  const spi = pv > 0 ? Math.round((ev / pv) * 100) / 100 : 1;
  const cpi = ac > 0 ? Math.round((ev / ac) * 100) / 100 : 1;
  const eacStandard = cpi > 0 ? Math.round(bac / cpi) : bac;
  const cr = spi * cpi;
  const eacCriticalRatio =
    cr > 0 ? Math.round(ac + (bac - ev) / cr) : bac;
  const eacRevised = Math.round(ac + Math.max(0, bac - ev));

  return {
    bac,
    pv,
    ev,
    ac,
    baseAC: ac,
    adjustmentAmount: contractSummary.adjustmentAmount || 0,
    sv,
    cv,
    spi,
    cpi,
    eacStandard,
    eacCriticalRatio,
    eacRevised,
    vac: bac - eacStandard,
    tcpi:
      bac - ac !== 0
        ? Math.round(((bac - ev) / (bac - ac)) * 100) / 100
        : 1,
    directCostAC: contractSummary.directCostAC,
    managementFeeAC: contractSummary.managementFeeAC,
    gmpBurnRatePercent: contractSummary.gmpBurnRatePercent,
    forecastEndDate:
      contractSummary.effectiveEndDate || dataDate || getTodayShamsi(),
    scheduleVarianceDays: 0,
    scheduleHealth:
      spi >= 1.02
        ? 'AHEAD'
        : spi >= 0.95
        ? 'ON_TRACK'
        : spi >= 0.85
        ? 'SLIGHT_DELAY'
        : 'CRITICAL_DELAY',
    costHealth:
      cpi >= 1.02
        ? 'UNDER_BUDGET'
        : cpi >= 0.95
        ? 'ON_BUDGET'
        : cpi >= 0.85
        ? 'SLIGHT_OVER'
        : 'CRITICAL_OVER',
  };
};

export const PlanningV2Store = {
  getWorkspaceStorageKey(projectId: string): string {
    return `${V2_KEY_PREFIX}${String(projectId).trim()}`;
  },

  /**
   * Checks whether a project already has a persisted V2 workspace.
   */
  hasWorkspace(projectId: string): boolean {
    try {
      return Boolean(localStorage.getItem(this.getWorkspaceStorageKey(projectId)));
    } catch {
      return false;
    }
  },

  /**
   * Zero-loss automatic idempotent migration from all legacy V1 Planning keys
   * into unified ProjectControlWorkspaceV2.
   */
  migrateFromLegacy(
    projectId: string,
    fallbackProject?: Project | null,
  ): ProjectControlWorkspaceV2 {
    const pId = String(projectId).trim();
    const nowIso = new Date().toISOString();
    const contractSummary = PlanningContractAdapter.computeContractStrategySummary(
      pId,
      fallbackProject,
    );

    // 1. Activities -> activeNodes (or generate from Contract/BOQ if none exist yet)
    const legacyActivities = loadCleanArray<PlanningActivity>(
      'hamyar_planning_activities',
    ).filter((a) => String(a.projectId || '').trim() === pId);

    let activeNodes: ScheduleNodeV2[] =
      legacyActivities.length > 0
        ? legacyActivities.map(activityToNodeV2)
        : PlanningContractAdapter.generateWbsNodesFromContractSource(
            pId,
            fallbackProject,
          );

    if (activeNodes.length > 0) {
      activeNodes = ContractRuleEngine.evaluateNodesAsOfDate(
        activeNodes,
        contractSummary,
        getTodayShamsi(),
      );
      activeNodes = CpmAndTiaEngine.recalculateCpm(
        activeNodes,
        contractSummary.initialStartDate,
        contractSummary.effectiveEndDate,
        false,
      );
    }

    // 2. Baselines -> ScheduleBaselineV2[]
    const legacyBaselines = loadCleanArray<ProjectBaseline>(
      'hamyar_project_baselines',
    ).filter((b) => String(b.projectId || '').trim() === pId);

    const baselines: ScheduleBaselineV2[] = legacyBaselines.map((bl, idx) => ({
      id: safeStr(bl.id, `v2-bl-${pId}-${idx + 1}`),
      projectId: pId,
      version: safeStr(bl.version, `BL-${String(idx + 1).padStart(2, '0')}`),
      title: safeStr(bl.title, 'برنامه مبنای پروژه'),
      approvalDate: safeShamsi(bl.approvalDate, getTodayShamsi()),
      approvedBy: bl.approvedBy,
      legalTrigger: 'INITIAL_CONTRACT',
      description: bl.description,
      totalBAC: safeNumOr(bl.totalBAC, safeNumOr(contractSummary.effectiveBAC, 0)),
      status: bl.status || 'ACTIVE',
      isLocked: Boolean(bl.isLocked),
      nodes: Array.isArray(bl.activities)
        ? bl.activities.filter(Boolean).map((a) => baselineActivityToNodeV2(pId, a))
        : [],
      createdAt: bl.createdAt || nowIso,
      createdById: bl.createdById,
    }));

    // 3. Unify PeriodicPlanRecord + ProgressTrackingRecord + PlanningProgressReport -> PeriodSnapshotV2[]
    const legacyPlans = loadCleanArray<PeriodicPlanRecord>(
      'hamyar_periodic_plans',
    ).filter((r) => String(r.projectId || '').trim() === pId);
    const legacyTrackings = loadCleanArray<ProgressTrackingRecord>(
      'hamyar_progress_trackings',
    ).filter((r) => String(r.projectId || '').trim() === pId);
    const legacyReports = loadCleanArray<PlanningProgressReport>(
      'hamyar_planning_reports',
    ).filter((r) => String(r.projectId || '').trim() === pId);

    const snapshotMap = new Map<string, PeriodSnapshotV2>();

    // Pass A: Official PlanningProgressReport records
    legacyReports.forEach((rep, idx) => {
      const repId = safeStr(rep.id, `rep-${idx + 1}`);
      const dataDate = safeShamsi(rep.periodEndDate, getTodayShamsi());
      const snapKind =
        rep.reportType === 'REBASELINE'
          ? 'REBASELINE_PROPOSAL'
          : 'PERIODIC_CONTROL';
      const evm = buildEmptyEvmMetrics(
        contractSummary,
        safeNumOr(rep.plannedFinancialProgress ?? rep.plannedPhysicalProgress, 0),
        safeNumOr(rep.actualFinancialProgress ?? rep.actualPhysicalProgress, 0),
        safeNumOr(rep.ac, 0),
        dataDate,
      );
      if (safeNumOr(rep.pv, 0) > 0) evm.pv = safeNumOr(rep.pv, 0);
      if (safeNumOr(rep.ev, 0) > 0) evm.ev = safeNumOr(rep.ev, 0);
      if (safeNumOr(rep.ac, 0) > 0) evm.ac = safeNumOr(rep.ac, 0);
      if (safeNumOr(rep.spi, 0) > 0) evm.spi = safeNumOr(rep.spi, 1);
      if (safeNumOr(rep.cpi, 0) > 0) evm.cpi = safeNumOr(rep.cpi, 1);

      snapshotMap.set(repId, {
        id: repId,
        projectId: pId,
        snapshotNumber: safeStr(rep.reportNumber, `SNAP-${idx + 1}`),
        title: safeStr(rep.reportTitle, `گزارش دوره‌ای ${dataDate}`),
        snapshotKind: snapKind,
        periodType: 'MONTHLY',
        dataDate,
        periodStartDate: safeShamsi(rep.periodStartDate, contractSummary.initialStartDate),
        periodEndDate: dataDate,
        baselineVersion: rep.versionTag || baselines.find((b) => b.status === 'ACTIVE')?.version,
        plannedPhysicalPercent: safeNumOr(rep.plannedPhysicalProgress, 0),
        actualPhysicalPercent: safeNumOr(rep.actualPhysicalProgress, 0),
        variancePercent:
          Math.round(
            (safeNumOr(rep.actualPhysicalProgress, 0) -
              safeNumOr(rep.plannedPhysicalProgress, 0)) *
              100,
          ) / 100,
        plannedFinancialPercent: safeNumOr(
          rep.plannedFinancialProgress ?? rep.plannedPhysicalProgress,
          0,
        ),
        actualFinancialPercent: safeNumOr(
          rep.actualFinancialProgress ?? rep.actualPhysicalProgress,
          0,
        ),
        evm,
        nodeEntries: [],
        proposedNodes: Array.isArray(rep.proposedActivities)
          ? rep.proposedActivities.filter(Boolean).map(activityToNodeV2)
          : undefined,
        description: rep.description,
        delaysSummary: rep.delaysSummary,
        correctiveActions: rep.correctiveActions,
        recordedBy: safeStr(rep.assigneeName, 'کنترل پروژه'),
        createdAt: nowIso,
        status: rep.status || WorkflowStatus.DRAFT,
        assigneeId: rep.assigneeId,
        assigneeName: rep.assigneeName,
        workflowHistory: Array.isArray(rep.workflowHistory) ? rep.workflowHistory.filter(Boolean) : [],
        createdById: rep.createdById,
        ownerOrgId: rep.ownerOrgId,
        currentOrgId: rep.currentOrgId,
        isFinalFrozen: rep.isFinalFrozen,
      });
    });

    // Pass B: Merge ProgressTrackingRecord (by date or id)
    legacyTrackings.forEach((tr, tIdx) => {
      const trId = safeStr(tr.id, `tr-${tIdx + 1}`);
      const trDate = safeShamsi(tr.date, getTodayShamsi());
      const existingByDate = Array.from(snapshotMap.values()).find(
        (s) =>
          s.dataDate === trDate &&
          s.snapshotKind === 'PERIODIC_CONTROL',
      );

      const entries: SnapshotNodeEntryV2[] = (Array.isArray(tr.activityEntries) ? tr.activityEntries : [])
        .filter(Boolean)
        .map(
          (ae) => ({
            nodeId: safeStr(ae.activityId),
            code: safeStr(ae.activityCode),
            title: safeStr(ae.activityTitle),
            weightPercent: safeNumOr(ae.weightPercent, 0),
            previousPlannedPercent: safeNumOr(tr.totalWeightedPlannedProgress, 0),
            plannedPercent: safeNumOr(tr.totalWeightedPlannedProgress, 0),
            previousActualPercent: safeNumOr(ae.previousProgress, 0),
            actualPercent: safeNumOr(ae.currentProgress, 0),
            deltaActualPercent: safeNumOr(ae.progressDelta, 0),
            executedQuantity: ae.executedQuantity,
            sourceTag: 'MANUAL',
            notes: ae.notes,
          }),
        );

      if (existingByDate) {
        if (existingByDate.nodeEntries.length === 0 && entries.length > 0) {
          existingByDate.nodeEntries = entries;
        }
        existingByDate.periodType = tr.reportingPeriod || existingByDate.periodType;
      } else {
        const planned = safeNumOr(tr.totalWeightedPlannedProgress, 0);
        const actual = safeNumOr(tr.totalWeightedActualProgress, 0);
        snapshotMap.set(trId, {
          id: trId,
          projectId: pId,
          snapshotNumber: safeStr(tr.recordNumber, `TR-${trDate}`),
          title: `ثبت پیشرفت دوره‌ای ${trDate}`,
          snapshotKind: 'PERIODIC_CONTROL',
          periodType: tr.reportingPeriod || 'WEEKLY',
          dataDate: trDate,
          periodStartDate: contractSummary.initialStartDate,
          periodEndDate: trDate,
          plannedPhysicalPercent: planned,
          actualPhysicalPercent: actual,
          variancePercent: Math.round((actual - planned) * 100) / 100,
          plannedFinancialPercent: planned,
          actualFinancialPercent: actual,
          evm: buildEmptyEvmMetrics(contractSummary, planned, actual, 0, trDate),
          nodeEntries: entries,
          description: tr.siteObservations,
          recordedBy: safeStr(tr.recordedBy, 'کنترل پروژه'),
          recordedByRole: tr.recordedByRole,
          createdAt: tr.createdAt || nowIso,
          status: mapLegacyStatusToWorkflow(tr.status, tr.workflowStatus),
          assigneeId: tr.assigneeId,
          assigneeName: tr.assigneeName,
          workflowHistory: Array.isArray(tr.workflowHistory) ? tr.workflowHistory.filter(Boolean) : [],
          createdById: tr.createdById,
          ownerOrgId: tr.ownerOrgId,
          currentOrgId: tr.currentOrgId,
          isFinalFrozen: tr.isFinalFrozen,
        });
      }
    });

    // Pass C: Merge PeriodicPlanRecord
    legacyPlans.forEach((pl, pIdx) => {
      const plId = safeStr(pl.id, `pl-${pIdx + 1}`);
      const plDate = safeShamsi(pl.date, getTodayShamsi());
      const existingByDate = Array.from(snapshotMap.values()).find(
        (s) =>
          s.dataDate === plDate &&
          s.snapshotKind === 'PERIODIC_CONTROL',
      );
      if (existingByDate) {
        if (existingByDate.plannedPhysicalPercent === 0 && safeNumOr(pl.totalWeightedPlannedProgress, 0) > 0) {
          existingByDate.plannedPhysicalPercent = safeNumOr(pl.totalWeightedPlannedProgress, 0);
        }
        if (pl.revisionReason && !existingByDate.description) {
          existingByDate.description = pl.revisionReason;
        }
      } else {
        const planned = safeNumOr(pl.totalWeightedPlannedProgress, 0);
        const actual = safeNumOr(pl.totalWeightedActualProgress, 0);
        const entries: SnapshotNodeEntryV2[] = (Array.isArray(pl.activityEntries) ? pl.activityEntries : [])
          .filter(Boolean)
          .map(
            (pe) => ({
              nodeId: safeStr(pe.activityId),
              code: safeStr(pe.activityCode),
              title: safeStr(pe.activityTitle),
              weightPercent: safeNumOr(pe.weightPercent, 0),
              previousPlannedPercent: safeNumOr(pe.previousPlannedProgress, 0),
              plannedPercent: safeNumOr(pe.currentPlannedProgress, 0),
              previousActualPercent: safeNumOr(pe.actualProgressAtPeriod, 0),
              actualPercent: safeNumOr(pe.actualProgressAtPeriod, 0),
              deltaActualPercent: 0,
              sourceTag: 'MANUAL',
              notes: pe.notes,
            }),
          );
        snapshotMap.set(plId, {
          id: plId,
          projectId: pId,
          snapshotNumber: safeStr(pl.planNumber, `PL-${plDate}`),
          title: safeStr(pl.title, `برنامه مقطعی ${plDate}`),
          snapshotKind: 'PERIODIC_CONTROL',
          periodType: pl.periodType || 'MONTHLY',
          dataDate: plDate,
          periodStartDate: contractSummary.initialStartDate,
          periodEndDate: plDate,
          plannedPhysicalPercent: planned,
          actualPhysicalPercent: actual,
          variancePercent: Math.round((actual - planned) * 100) / 100,
          plannedFinancialPercent: planned,
          actualFinancialPercent: actual,
          evm: buildEmptyEvmMetrics(contractSummary, planned, actual, 0, plDate),
          nodeEntries: entries,
          description: pl.revisionReason,
          recordedBy: safeStr(pl.recordedBy, 'برنامه‌ریزی'),
          recordedByRole: pl.recordedByRole,
          createdAt: pl.createdAt || nowIso,
          status: mapLegacyStatusToWorkflow(pl.status, pl.workflowStatus),
          assigneeId: pl.assigneeId,
          assigneeName: pl.assigneeName,
          workflowHistory: Array.isArray(pl.workflowHistory) ? pl.workflowHistory.filter(Boolean) : [],
          createdById: pl.createdById,
          ownerOrgId: pl.ownerOrgId,
          currentOrgId: pl.currentOrgId,
          isFinalFrozen: pl.isFinalFrozen,
        });
      }
    });

    const snapshots = Array.from(snapshotMap.values()).sort((a, b) =>
      compareShamsiDates(a.dataDate, b.dataDate),
    );

    // 4. Delays -> DelayEventLogV2[]
    const legacyDelays = loadCleanArray<PlanningDelayLog>(
      'hamyar_planning_delays',
    ).filter((d) => String(d.projectId || '').trim() === pId);

    const delayEvents: DelayEventLogV2[] = legacyDelays.map((d, idx) => {
      const startD = safeShamsi(d.date, contractSummary.initialStartDate);
      const days = Math.max(1, safeNumOr(d.delayDays, 1));
      const endD = addDaysToShamsiDate(startD, Math.max(0, days - 1));
      return {
        id: safeStr(d.id, `v2-del-${pId}-${idx + 1}`),
        projectId: pId,
        eventCode: `DEL-${String(idx + 1).padStart(3, '0')}`,
        title: d.activityTitle
          ? `تاخیر در ${d.activityTitle}`
          : `رویداد تاخیر ${idx + 1}`,
        activityCode: d.activityCode ? safeStr(d.activityCode) : undefined,
        activityTitle: d.activityTitle ? safeStr(d.activityTitle) : undefined,
        startDate: startD,
        endDate: endD,
        grossDays: days,
        responsibility: mapLegacyDelayResponsibility(d.category),
        category: mapLegacyDelayCategory(d.category),
        contractClauseRef:
          d.category === 'FINANCIAL'
            ? 'بخشنامه ۵۰۹۰'
            : 'ماده ۳۰ شرایط عمومی پیمان',
        rootCause: safeStr(d.rootCause, ''),
        correctiveAction: d.correctiveAction,
        sourceType: 'MANUAL',
        createdAt: nowIso,
      };
    });

    // 5. Unified Claims (DelayClaim + LossClaim from dual legacy keys)
    const legacyDelayClaimsRaw = [
      ...loadCleanArray<DelayClaim>('hamyar_delay_claims'),
      ...loadCleanArray<DelayClaim>('delay_claims_list'),
    ].filter((c) => String(c.projectId || '').trim() === pId);

    const legacyLossClaimsRaw = [
      ...loadCleanArray<LossClaim>('hamyar_loss_claims'),
      ...loadCleanArray<LossClaim>('loss_claims_list'),
    ].filter((c) => String(c.projectId || '').trim() === pId);

    const claimMap = new Map<string, UnifiedClaimDossierV2>();

    legacyDelayClaimsRaw.forEach((dc, idx) => {
      const dcId = safeStr(dc.id, `dc-${idx + 1}`);
      if (claimMap.has(dcId)) return;
      const items: UnifiedClaimItemV2[] = (Array.isArray(dc.items) ? dc.items : [])
        .filter(Boolean)
        .map((it: DelayClaimItem, itIdx: number) => ({
          id: safeStr(it.id, `dci-${itIdx + 1}`),
          title: safeStr(it.title, `ردیف ${itIdx + 1}`),
          category: it.category,
          startDate: safeShamsi(it.startDate, getTodayShamsi()),
          endDate: safeShamsi(it.endDate, getTodayShamsi()),
          grossDays: safeNumOr(it.grossDays, 0),
          claimedDays: safeNumOr(it.claimedDays, 0),
          approvedDays: it.approvedDays,
          responsibility:
            it.isJustified === false
              ? 'NON_EXCUSABLE_CONTRACTOR'
              : it.isCompensable === false
              ? 'EXCUSABLE_NON_COMPENSABLE'
              : 'EXCUSABLE_COMPENSABLE',
          impactType: it.impactType,
          sourceType: it.sourceType,
          sourceRefId: it.sourceRefId,
          activityCode: it.activityCode ? safeStr(it.activityCode) : undefined,
          activityTitle: it.activityTitle ? safeStr(it.activityTitle) : undefined,
          contractClauseRef: it.contractClauseRef,
          rootCause: it.rootCause,
          description: it.description,
        }));

      const totalComp = items
        .filter((i) => i.responsibility === 'EXCUSABLE_COMPENSABLE')
        .reduce((s, i) => s + safeNumOr(i.approvedDays ?? i.claimedDays, 0), 0);
      const totalNonComp = items
        .filter((i) => i.responsibility === 'EXCUSABLE_NON_COMPENSABLE')
        .reduce((s, i) => s + safeNumOr(i.approvedDays ?? i.claimedDays, 0), 0);

      claimMap.set(dcId, {
        id: dcId,
        projectId: pId,
        claimKind: 'EOT_DELAY',
        claimNumber: safeStr(dc.claimNumber, `EOT-${idx + 1}`),
        title: safeStr(dc.title, `لایحه تاخیر ${idx + 1}`),
        periodTitle: dc.periodTitle,
        claimDate: safeShamsi(dc.claimDate, getTodayShamsi()),
        targetPeriodStart: safeShamsi(dc.targetPeriodStart, contractSummary.initialStartDate),
        targetPeriodEnd: safeShamsi(dc.targetPeriodEnd, getTodayShamsi()),
        preparedBy: dc.preparedBy,
        contractorName: dc.contractorName,
        consultantName: dc.consultantName,
        employerName: dc.employerName,
        sourceDelayEventIds: [],
        items,
        totalGrossDays: safeNumOr(dc.totalGrossDays, 0),
        totalOverlapDays: safeNumOr(dc.totalOverlapDays, 0),
        totalNetJustifiedDays: safeNumOr(dc.totalNetJustifiedDays, 0),
        totalCompensableDays:
          totalComp > 0 ? totalComp : safeNumOr(dc.totalNetJustifiedDays, 0),
        totalNonCompensableDays: totalNonComp,
        requestedNewEndDate: dc.requestedNewEndDate,
        totalClaimedAmount: 0,
        introduction: dc.introduction || '',
        legalBasisSummary: dc.contractualSummary,
        calculationMethodology: dc.methodology,
        conclusion: dc.conclusion || '',
        contractSyncApplied: Boolean(
          dc.isFinalFrozen ||
            dc.status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
            dc.status === WorkflowStatus.APPROVED_FINAL,
        ),
        status: dc.status || WorkflowStatus.DRAFT,
        assigneeId: dc.assigneeId,
        assigneeName: dc.assigneeName,
        workflowHistory: Array.isArray(dc.workflowHistory) ? dc.workflowHistory.filter(Boolean) : [],
        createdById: dc.createdById,
        ownerOrgId: dc.ownerOrgId,
        currentOrgId: dc.currentOrgId,
        isFinalFrozen: dc.isFinalFrozen,
        createdAt: dc.createdAt || nowIso,
        updatedAt: dc.updatedAt,
      });
    });

    legacyLossClaimsRaw.forEach((lc, idx) => {
      const lcId = safeStr(lc.id, `lc-${idx + 1}`);
      if (claimMap.has(lcId)) return;
      const items: UnifiedClaimItemV2[] = (Array.isArray(lc.items) ? lc.items : [])
        .filter(Boolean)
        .map((it: LossClaimItem, itIdx: number) => ({
          id: safeStr(it.id, `lci-${itIdx + 1}`),
          title: safeStr(it.title, `ردیف ${itIdx + 1}`),
          category: it.category,
          startDate: safeShamsi(it.startDate || lc.targetPeriodStart, getTodayShamsi()),
          endDate: safeShamsi(it.endDate || lc.targetPeriodEnd, getTodayShamsi()),
          grossDays: safeNumOr(it.daysCount, 0),
          claimedDays: safeNumOr(it.daysCount, 0),
          sourceType: it.sourceType,
          sourceRefId: it.sourceRefId,
          contractClauseRef: it.contractClauseRef,
          rootCause: it.rootCause,
          calculationBasis: it.calculationBasis,
          unit: it.unit,
          quantity: it.quantity,
          unitRate: it.unitRate,
          totalClaimedAmount: safeNumOr(it.totalClaimedAmount, 0),
          consultantApprovedAmount: it.consultantApprovedAmount,
          employerApprovedAmount: it.employerApprovedAmount,
          description: it.description,
        }));

      claimMap.set(lcId, {
        id: lcId,
        projectId: pId,
        claimKind: 'FINANCIAL_LOSS',
        claimNumber: safeStr(lc.claimNumber, `LOSS-${idx + 1}`),
        title: safeStr(lc.title, `لایحه خسارت ${idx + 1}`),
        periodTitle: lc.periodTitle,
        claimDate: safeShamsi(lc.claimDate, getTodayShamsi()),
        targetPeriodStart: safeShamsi(lc.targetPeriodStart, contractSummary.initialStartDate),
        targetPeriodEnd: safeShamsi(lc.targetPeriodEnd, getTodayShamsi()),
        preparedBy: lc.preparedBy,
        contractorName: lc.contractorName,
        consultantName: lc.consultantName,
        employerName: lc.employerName,
        sourceDelayEventIds: [],
        items,
        totalGrossDays: 0,
        totalOverlapDays: 0,
        totalNetJustifiedDays: safeNumOr(lc.contractSummary?.approvedDelayDays, 0),
        totalCompensableDays: safeNumOr(lc.contractSummary?.approvedDelayDays, 0),
        totalNonCompensableDays: 0,
        requestedNewEndDate: contractSummary.effectiveEndDate,
        totalClaimedAmount: safeNumOr(lc.totalClaimedAmount, 0),
        totalConsultantApprovedAmount: lc.totalConsultantApprovedAmount,
        totalEmployerApprovedAmount: lc.totalEmployerApprovedAmount,
        introduction: lc.introduction || '',
        legalBasisSummary: lc.legalBasisSummary,
        calculationMethodology: lc.calculationMethodology,
        conclusion: lc.conclusion || '',
        status: lc.status || WorkflowStatus.DRAFT,
        assigneeId: lc.assigneeId,
        assigneeName: lc.assigneeName,
        workflowHistory: Array.isArray(lc.workflowHistory) ? lc.workflowHistory.filter(Boolean) : [],
        createdById: lc.createdById,
        ownerOrgId: lc.ownerOrgId,
        currentOrgId: lc.currentOrgId,
        isFinalFrozen: lc.isFinalFrozen,
        createdAt: lc.createdAt || nowIso,
        updatedAt: lc.updatedAt,
      });
    });

    const workspace: ProjectControlWorkspaceV2 = {
      version: 2,
      projectId: pId,
      activeNodes,
      baselines,
      snapshots,
      delayEvents,
      claims: Array.from(claimMap.values()),
      migratedFromLegacyAt: nowIso,
      lastUpdatedAt: nowIso,
    };

    saveStorage(this.getWorkspaceStorageKey(pId), workspace);
    return workspace;
  },

  /**
   * Loads the unified V2 workspace for a project, migrating automatically once if absent.
   */
  loadWorkspace(
    projectId: string,
    fallbackProject?: Project | null,
  ): ProjectControlWorkspaceV2 {
    const pId = String(projectId || '').trim() || '1';
    const existing = loadStorage<ProjectControlWorkspaceV2 | null>(
      this.getWorkspaceStorageKey(pId),
      null,
    );
    if (existing && typeof existing === 'object' && existing.version === 2) {
      return normalizeWorkspace(existing, pId);
    }
    return normalizeWorkspace(this.migrateFromLegacy(pId, fallbackProject), pId);
  },

  /**
   * Safe cache reset: rebuilds only the Planning V2 WBS/CPM cache from authoritative
   * Contract/CBS/BOQ sources while preserving existing user snapshots, delays, and claims if salvageable.
   */
  resetCorruptedWorkspaceCache(
    projectId: string,
    fallbackProject?: Project | null,
  ): ProjectControlWorkspaceV2 {
    const pId = String(projectId || '').trim() || '1';
    const key = this.getWorkspaceStorageKey(pId);
    let existingRaw: any = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw && raw !== 'undefined' && raw !== 'null') {
        existingRaw = JSON.parse(raw);
      }
    } catch {
      existingRaw = null;
    }
    try {
      localStorage.removeItem(key);
    } catch {}
    GlobalCacheService.invalidate(key);

    if (existingRaw && typeof existingRaw === 'object') {
      const salvaged = normalizeWorkspace(existingRaw, pId);
      const regeneratedNodes = PlanningContractAdapter.generateWbsNodesFromContractSource(
        pId,
        fallbackProject,
      );
      const saved = this.saveWorkspace(
        {
          ...salvaged,
          activeNodes: regeneratedNodes.length > 0 ? regeneratedNodes : salvaged.activeNodes,
        },
        { syncLegacyMirror: false },
      );
      return this.syncProjectWithContractAndExecution(pId, getTodayShamsi(), fallbackProject, {
        forceContractWbs: true,
      }).workspace || saved;
    }

    return this.syncProjectWithContractAndExecution(pId, getTodayShamsi(), fallbackProject, {
      forceContractWbs: true,
    }).workspace;
  },

  /**
   * Persists the unified V2 workspace and mirrors compatible records back to V1 storage
   * so existing dashboards, Contracts, and Print views remain synchronized during transition.
   */
  saveWorkspace(
    workspace: ProjectControlWorkspaceV2,
    options?: { syncLegacyMirror?: boolean },
  ): ProjectControlWorkspaceV2 {
    const pId = String(workspace.projectId).trim();
    const normalized = normalizeWorkspace(workspace, pId);
    const updated: ProjectControlWorkspaceV2 = {
      ...normalized,
      version: 2,
      projectId: pId,
      lastUpdatedAt: new Date().toISOString(),
    };
    saveStorage(this.getWorkspaceStorageKey(pId), updated);
    GlobalCacheService.invalidate(this.getWorkspaceStorageKey(pId));

    if (options?.syncLegacyMirror !== false) {
      this.syncLegacyMirrors(updated);
    }

    try {
      window.dispatchEvent(
        new CustomEvent('planning-v2-updated', { detail: { projectId: pId } }),
      );
      window.dispatchEvent(new Event('planning-updated'));
      window.dispatchEvent(new Event('dashboard-refresh'));
    } catch {
      // ignore in non-browser contexts
    }

    return updated;
  },

  /**
   * Mirrors V2 state back into V1 legacy arrays strictly for this projectId.
   */
  syncLegacyMirrors(workspace: ProjectControlWorkspaceV2): void {
    const pId = workspace.projectId;
    const activeNodes = Array.isArray(workspace.activeNodes) ? workspace.activeNodes : [];
    const baselines = Array.isArray(workspace.baselines) ? workspace.baselines : [];
    const snapshots = Array.isArray(workspace.snapshots) ? workspace.snapshots : [];
    const delayEvents = Array.isArray(workspace.delayEvents) ? workspace.delayEvents : [];
    const claims = Array.isArray(workspace.claims) ? workspace.claims : [];

    // 1. Activities
    mergeProjectSlice<PlanningActivity>(
      'hamyar_planning_activities',
      pId,
      activeNodes.map(nodeV2ToActivity),
    );

    // 2. Baselines
    mergeProjectSlice<ProjectBaseline>(
      'hamyar_project_baselines',
      pId,
      baselines.map((bl) => ({
        id: bl.id,
        projectId: pId,
        version: bl.version,
        title: bl.title,
        approvalDate: bl.approvalDate,
        approvedBy: bl.approvedBy,
        description: bl.description,
        totalBAC: bl.totalBAC,
        status: bl.status,
        isLocked: bl.isLocked,
        activities: (bl.nodes || []).map((n) => nodeV2ToBaselineActivity(n, bl.totalBAC)),
        createdAt: bl.createdAt,
        createdById: bl.createdById,
      })),
    );

    // 3. Reports
    mergeProjectSlice<PlanningProgressReport>(
      'hamyar_planning_reports',
      pId,
      snapshots.map((snap) => ({
        id: snap.id,
        projectId: pId,
        reportNumber: snap.snapshotNumber,
        reportTitle: snap.title,
        reportType:
          snap.snapshotKind === 'REBASELINE_PROPOSAL'
            ? 'REBASELINE'
            : 'PERIODIC_PROGRESS',
        periodStartDate: snap.periodStartDate,
        periodEndDate: snap.periodEndDate || snap.dataDate,
        plannedPhysicalProgress: safeNumOr(snap.plannedPhysicalPercent, 0),
        actualPhysicalProgress: safeNumOr(snap.actualPhysicalPercent, 0),
        plannedFinancialProgress: safeNumOr(snap.plannedFinancialPercent, 0),
        actualFinancialProgress: safeNumOr(snap.actualFinancialPercent, 0),
        ev: safeNumOr(snap.evm?.ev, 0),
        pv: safeNumOr(snap.evm?.pv, 0),
        ac: safeNumOr(snap.evm?.ac, 0),
        cpi: safeNumOr(snap.evm?.cpi, 1),
        spi: safeNumOr(snap.evm?.spi, 1),
        description: snap.description,
        delaysSummary: snap.delaysSummary,
        correctiveActions: snap.correctiveActions,
        proposedActivities: snap.proposedNodes
          ? snap.proposedNodes.map(nodeV2ToActivity)
          : undefined,
        versionTag: snap.baselineVersion,
        status: snap.status,
        assigneeId: snap.assigneeId,
        assigneeName: snap.assigneeName,
        workflowHistory: snap.workflowHistory,
        createdById: snap.createdById,
        ownerOrgId: snap.ownerOrgId,
        currentOrgId: snap.currentOrgId,
        isFinalFrozen: snap.isFinalFrozen,
      })),
    );

    // 4. Delay Logs
    mergeProjectSlice<PlanningDelayLog>(
      'hamyar_planning_delays',
      pId,
      delayEvents.map((ev) => ({
        id: ev.id,
        projectId: pId,
        activityCode: ev.activityCode || '-',
        activityTitle: ev.activityTitle || ev.title,
        delayDays: safeNumOr(ev.grossDays, 0),
        category: mapResponsibilityToLegacyDelayCategory(
          ev.responsibility,
          ev.category,
        ),
        rootCause: ev.rootCause,
        impactAnalysis:
          ev.criticalImpactDays !== undefined
            ? `تاثیر مسیر بحرانی: ${ev.criticalImpactDays} روز (شناوری پایه: ${ev.baselineTotalFloatDays || 0} روز)`
            : '',
        correctiveAction: ev.correctiveAction || '',
        date: ev.startDate,
      })),
    );

    // 5. EOT Claims -> both legacy keys
    const legacyDelayClaims: DelayClaim[] = claims
      .filter((c) => c.claimKind === 'EOT_DELAY')
      .map((c) => ({
        id: c.id,
        projectId: pId,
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
        items: (c.items || []).map((it) => ({
          id: it.id,
          claimId: c.id,
          title: it.title,
          category: (it.category || 'TECHNICAL') as DelayClaimCategory,
          startDate: it.startDate,
          endDate: it.endDate,
          grossDays: safeNumOr(it.grossDays, 0),
          claimedDays: safeNumOr(it.claimedDays, 0),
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
        totalGrossDays: safeNumOr(c.totalGrossDays, 0),
        totalOverlapDays: safeNumOr(c.totalOverlapDays, 0),
        totalNetJustifiedDays: safeNumOr(c.totalNetJustifiedDays, 0),
        totalUnjustifiedDays: Math.max(
          0,
          safeNumOr(c.totalGrossDays, 0) - safeNumOr(c.totalOverlapDays, 0) - safeNumOr(c.totalNetJustifiedDays, 0),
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
    mergeProjectSlice<DelayClaim>('hamyar_delay_claims', pId, legacyDelayClaims);
    mergeProjectSlice<DelayClaim>('delay_claims_list', pId, legacyDelayClaims);

    // 6. Loss Claims -> both legacy keys
    const legacyLossClaims: LossClaim[] = claims
      .filter((c) => c.claimKind === 'FINANCIAL_LOSS')
      .map((c) => ({
        id: c.id,
        projectId: pId,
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
        items: (c.items || []).map((it) => ({
          id: it.id,
          claimId: c.id,
          title: it.title,
          category: (it.category || 'SITE_OVERHEAD') as LossClaimItem['category'],
          startDate: it.startDate,
          endDate: it.endDate,
          daysCount: safeNumOr(it.claimedDays, 0),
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
        totalClaimedAmount: safeNumOr(c.totalClaimedAmount, 0),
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
    mergeProjectSlice<LossClaim>('hamyar_loss_claims', pId, legacyLossClaims);
    mergeProjectSlice<LossClaim>('loss_claims_list', pId, legacyLossClaims);
  },

  /**
   * Computes ContractStrategySummary combined with V2 workspace EOT/Loss claim statistics.
   */
  getContractStrategy(
    projectId: string,
    fallbackProject?: Project | null,
    workspaceOverride?: ProjectControlWorkspaceV2,
  ): ContractStrategySummary {
    const ws = workspaceOverride || this.loadWorkspace(projectId, fallbackProject);
    const eotClaims = ws.claims.filter((c) => c.claimKind === 'EOT_DELAY');
    const lossClaims = ws.claims.filter((c) => c.claimKind === 'FINANCIAL_LOSS');

    const isApproved = (c: UnifiedClaimDossierV2) =>
      c.isFinalFrozen ||
      c.status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
      c.status === WorkflowStatus.APPROVED_FINAL;

    const approvedEot = eotClaims.filter(isApproved);
    const pendingEot = eotClaims.filter(
      (c) =>
        !isApproved(c) &&
        c.status !== WorkflowStatus.DRAFT &&
        c.status !== WorkflowStatus.REJECTED,
    );
    const approvedLoss = lossClaims.filter(isApproved);

    return PlanningContractAdapter.computeContractStrategySummary(
      projectId,
      fallbackProject,
      {
        approvedEotDays: approvedEot.reduce(
          (s, c) => s + Number(c.totalNetJustifiedDays || 0),
          0,
        ),
        pendingEotDays: pendingEot.reduce(
          (s, c) => s + Number(c.totalNetJustifiedDays || 0),
          0,
        ),
        approvedCompensableDays: approvedEot.reduce(
          (s, c) =>
            s +
            Number(
              c.totalCompensableDays ?? c.totalNetJustifiedDays ?? 0,
            ),
          0,
        ),
        approvedNonCompensableDays: approvedEot.reduce(
          (s, c) => s + Number(c.totalNonCompensableDays || 0),
          0,
        ),
        approvedLossClaimAmount: approvedLoss.reduce(
          (s, c) =>
            s +
            Number(
              c.totalEmployerApprovedAmount ??
                c.totalConsultantApprovedAmount ??
                c.totalClaimedAmount ??
                0,
            ),
          0,
        ),
      },
    );
  },

  /**
   * Synchronizes project schedule with Contract/CBS/BOQ structure, Execution (Daily Reports),
   * Technical Office (BOQ/Metres/Statements/Variations), QC gates, evaluates as of dataDate,
   * runs Forward/Backward CPM pass, and computes EVM forecast.
   */
  syncProjectWithContractAndExecution(
    projectId: string,
    dataDate?: string,
    fallbackProject?: Project | null,
    options?: { forceContractWbs?: boolean },
  ): {
    workspace: ProjectControlWorkspaceV2;
    contractSummary: ContractStrategySummary;
    weightedProgress: WeightedProgressResultV2;
    evm: EvmSnapshotMetricsV2;
    syncedDailyReportsCount: number;
    approvedStatementsCount: number;
  } {
    const refDate = dataDate || getTodayShamsi();
    const ws = this.loadWorkspace(projectId, fallbackProject);
    const contractSummary = this.getContractStrategy(projectId, fallbackProject, ws);

    const contractNodes = PlanningContractAdapter.generateWbsNodesFromContractSource(
      projectId,
      fallbackProject,
    );

    const normNodeKey = (v: any): string =>
      String(v || '')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .trim()
        .toLowerCase();

    // Determine authoritative approved progress from the latest officially APPROVED snapshot
    // so unapproved DRAFT snapshots never contaminate activeNodes.
    const latestApprovedSnap = [...ws.snapshots]
      .filter(
        (s) =>
          s.isFinalFrozen ||
          s.status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          s.status === WorkflowStatus.APPROVED_FINAL,
      )
      .sort((a, b) => compareShamsiDates(b.dataDate, a.dataDate))[0];

    const approvedEntryByNode = new Map<string, SnapshotNodeEntryV2>();
    if (latestApprovedSnap?.nodeEntries) {
      latestApprovedSnap.nodeEntries.forEach((e) => {
        if (e.nodeId) approvedEntryByNode.set(normNodeKey(e.nodeId), e);
        if (e.code) approvedEntryByNode.set(normNodeKey(e.code), e);
      });
    }

    let nodes: ScheduleNodeV2[];
    if (contractNodes.length > 0) {
      const prevByCode = new Map<string, ScheduleNodeV2>();
      ws.activeNodes.forEach((n) => {
        const kCode = normNodeKey(n.code);
        const kCbs = normNodeKey(n.cbsNodeId);
        if (kCode) prevByCode.set(kCode, n);
        if (kCbs && !prevByCode.has(kCbs)) prevByCode.set(kCbs, n);
        if (n.id && !prevByCode.has(normNodeKey(n.id))) {
          prevByCode.set(normNodeKey(n.id), n);
        }
      });

      nodes = contractNodes.map((cn) => {
        const prev =
          prevByCode.get(normNodeKey(cn.code)) ||
          prevByCode.get(normNodeKey(cn.cbsNodeId)) ||
          prevByCode.get(normNodeKey(cn.id));
        const approvedEntry =
          approvedEntryByNode.get(normNodeKey(prev?.id || cn.id)) ||
          approvedEntryByNode.get(normNodeKey(cn.code)) ||
          approvedEntryByNode.get(normNodeKey(cn.cbsNodeId));

        if (!prev) {
          return approvedEntry
            ? {
                ...cn,
                actualProgress: approvedEntry.actualPercent,
                executedQuantity: approvedEntry.executedQuantity ?? cn.executedQuantity,
              }
            : cn;
        }

        const hasReplan = Boolean(
          !options?.forceContractWbs && prev.replanRevisionCount && prev.replanRevisionCount > 0,
        );
        return {
          ...cn,
          id: prev.id || cn.id,
          baselineStartDate: hasReplan ? prev.baselineStartDate : cn.baselineStartDate,
          baselineEndDate: hasReplan ? prev.baselineEndDate : cn.baselineEndDate,
          durationDays: hasReplan ? prev.durationDays : cn.durationDays,
          predecessorCodes: options?.forceContractWbs
            ? cn.predecessorCodes
            : (cn.predecessorCodes ?? prev.predecessorCodes),
          actualProgress: approvedEntry
            ? approvedEntry.actualPercent
            : Number(prev.actualProgress || cn.actualProgress || 0),
          executedQuantity: approvedEntry?.executedQuantity ?? prev.executedQuantity,
          actualStartDate: prev.actualStartDate,
          actualEndDate: prev.actualEndDate,
          qcGatePassed: prev.qcGatePassed,
          originalBaselineStartDate: prev.originalBaselineStartDate,
          originalBaselineEndDate: prev.originalBaselineEndDate,
          originalDurationDays: prev.originalDurationDays,
          replanRevisionCount: options?.forceContractWbs ? 0 : prev.replanRevisionCount,
          actualProgressAtReplan: prev.actualProgressAtReplan,
        };
      });
    } else {
      nodes = options?.forceContractWbs ? [] : ws.activeNodes;
    }

    const syncRes = ContractRuleEngine.syncActualProgressFromSources(
      nodes,
      projectId,
      contractSummary,
    );

    const evaluated = ContractRuleEngine.evaluateNodesAsOfDate(
      syncRes.nodes,
      contractSummary,
      refDate,
    );

    const cpmSolved = CpmAndTiaEngine.recalculateCpm(
      evaluated,
      contractSummary.initialStartDate,
      contractSummary.effectiveEndDate,
      false,
    );

    const weightedProgress = ContractRuleEngine.computeWeightedProgress(
      cpmSolved,
      contractSummary,
    );
    const evm = ContractRuleEngine.computeEvmAndForecast(
      cpmSolved,
      contractSummary,
      refDate,
    );

    const nodesChanged = JSON.stringify(ws.activeNodes) !== JSON.stringify(cpmSolved);
    const hasSavedBefore = Boolean(localStorage.getItem(this.getWorkspaceStorageKey(projectId)));
    const resultWs =
      nodesChanged || !hasSavedBefore
        ? this.saveWorkspace({
            ...ws,
            activeNodes: cpmSolved,
          })
        : ws;

    return {
      workspace: resultWs,
      contractSummary,
      weightedProgress,
      evm,
      syncedDailyReportsCount: syncRes.syncedDailyReportsCount,
      approvedStatementsCount: syncRes.approvedStatementsCount,
    };
  },

  /**
   * Seeds or regenerates WBS nodes directly from authoritative Contract CBS / Milestones / BOQ.
   */
  initializeWbsFromContract(
    projectId: string,
    fallbackProject?: Project | null,
    replaceExisting = false,
  ): ProjectControlWorkspaceV2 {
    const ws = this.loadWorkspace(projectId, fallbackProject);
    if (ws.activeNodes.length > 0 && !replaceExisting) {
      return ws;
    }

    const contractSummary = this.getContractStrategy(projectId, fallbackProject, ws);
    const generated = PlanningContractAdapter.generateWbsNodesFromContractSource(
      projectId,
      fallbackProject,
    );
    const evaluated = ContractRuleEngine.evaluateNodesAsOfDate(
      generated,
      contractSummary,
      getTodayShamsi(),
    );
    const cpmSolved = CpmAndTiaEngine.recalculateCpm(
      evaluated,
      contractSummary.initialStartDate,
      contractSummary.effectiveEndDate,
      false,
    );

    return this.saveWorkspace({
      ...ws,
      activeNodes: cpmSolved,
    });
  },

  /**
   * Updates active WBS nodes and recalculates CPM + contract rules.
   */
  updateActiveNodes(
    projectId: string,
    nextNodes: ScheduleNodeV2[],
    fallbackProject?: Project | null,
    dataDate?: string,
  ): ProjectControlWorkspaceV2 {
    const ws = this.loadWorkspace(projectId, fallbackProject);
    const contractSummary = this.getContractStrategy(projectId, fallbackProject, ws);
    const evaluated = ContractRuleEngine.evaluateNodesAsOfDate(
      nextNodes,
      contractSummary,
      dataDate || getTodayShamsi(),
    );
    const cpmSolved = CpmAndTiaEngine.recalculateCpm(
      evaluated,
      contractSummary.initialStartDate,
      contractSummary.effectiveEndDate,
      false,
    );
    return this.saveWorkspace({
      ...ws,
      activeNodes: cpmSolved,
    });
  },

  /**
   * Locks a new Schedule Baseline (or Re-baseline) with PMBOK + Art. 29/30 governance validation.
   */
  lockNewBaseline(
    projectId: string,
    params: {
      title: string;
      version?: string;
      approvalDate?: string;
      approvedBy?: string;
      legalTrigger: BaselineLegalTrigger;
      legalReferenceNumber?: string;
      description?: string;
      canSupervisorUnlock: boolean;
      isContractExpired?: boolean;
      overrideNodes?: ScheduleNodeV2[];
    },
    fallbackProject?: Project | null,
  ): {
    success: boolean;
    legality: RebaselineLegalityCheckResult;
    baseline?: ScheduleBaselineV2;
    workspace?: ProjectControlWorkspaceV2;
  } {
    const ws = this.loadWorkspace(projectId, fallbackProject);
    const contractSummary = this.getContractStrategy(projectId, fallbackProject, ws);
    const today = params.approvalDate || getTodayShamsi();

    const isSupervisorUnlocked =
      localStorage.getItem(`hamyar_replan_unlocked_${projectId}`) === 'true';
    const isContractExpired =
      params.isContractExpired ??
      compareShamsiDates(today, contractSummary.effectiveEndDate) > 0;

    const legality = ContractRuleEngine.validateBaselineChangeLegality({
      trigger: params.legalTrigger,
      contractSummary,
      legalReferenceNumber: params.legalReferenceNumber,
      canSupervisorUnlock: params.canSupervisorUnlock,
      isContractExpired,
      isSupervisorUnlocked,
    });

    if (!legality.allowed) {
      return { success: false, legality };
    }

    const baseNodes = params.overrideNodes || ws.activeNodes;
    const isRebaseline =
      params.legalTrigger !== 'INITIAL_CONTRACT' && ws.baselines.length > 0;

    const stampedNodes: ScheduleNodeV2[] = baseNodes.map((n) => ({
      ...n,
      originalBaselineStartDate:
        n.originalBaselineStartDate || n.baselineStartDate,
      originalBaselineEndDate: n.originalBaselineEndDate || n.baselineEndDate,
      originalDurationDays: n.originalDurationDays || n.durationDays,
      replanRevisionCount: isRebaseline
        ? Number(n.replanRevisionCount || 0) + 1
        : Number(n.replanRevisionCount || 0),
      actualProgressAtReplan: isRebaseline
        ? n.actualProgress
        : n.actualProgressAtReplan,
      replanDate: isRebaseline ? today : n.replanDate,
      linkedEotRef:
        params.legalTrigger === 'ARTICLE_30_EOT'
          ? params.legalReferenceNumber
          : n.linkedEotRef,
      linkedVariationRef:
        params.legalTrigger === 'ARTICLE_29_VARIATION'
          ? params.legalReferenceNumber
          : n.linkedVariationRef,
    }));

    const version =
      params.version ||
      `BL-${String(ws.baselines.length + 1).padStart(2, '0')}`;
    const baseline: ScheduleBaselineV2 = {
      id: `v2-bl-${Date.now()}`,
      projectId: String(projectId).trim(),
      version,
      title: params.title,
      approvalDate: today,
      approvedBy: params.approvedBy,
      legalTrigger: params.legalTrigger,
      legalReferenceNumber: params.legalReferenceNumber,
      approvedEotDaysApplied:
        params.legalTrigger === 'ARTICLE_30_EOT'
          ? contractSummary.approvedEotDays
          : undefined,
      description: params.description,
      totalBAC: contractSummary.effectiveBAC,
      status: 'ACTIVE',
      isLocked: true,
      nodes: stampedNodes,
      createdAt: new Date().toISOString(),
    };

    const nextBaselines: ScheduleBaselineV2[] = [
      ...ws.baselines.map((b) => ({
        ...b,
        status: b.status === 'ACTIVE' ? ('SUPERSEDED' as const) : b.status,
      })),
      baseline,
    ];

    const evaluatedNodes = ContractRuleEngine.evaluateNodesAsOfDate(
      stampedNodes,
      contractSummary,
      today,
    );

    const updatedWs = this.saveWorkspace({
      ...ws,
      activeNodes: evaluatedNodes,
      baselines: nextBaselines,
    });

    return {
      success: true,
      legality,
      baseline,
      workspace: updatedWs,
    };
  },

  /**
   * Captures or updates a unified PeriodSnapshotV2 for a target Data Date,
   * preserving full EVM, weighted physical/financial S-curve values, and per-node entries.
   * Keeps DRAFT snapshots isolated from live ws.activeNodes unless applyToActiveNodes is true.
   */
  recordPeriodSnapshot(
    projectId: string,
    params: {
      snapshotId?: string;
      title: string;
      snapshotKind?: PeriodSnapshotV2['snapshotKind'];
      periodType: PeriodSnapshotV2['periodType'];
      progressMethod?: ProgressCollectionMethod;
      inputMode?: ProgressInputMode;
      dataDate: string;
      periodStartDate?: string;
      periodEndDate?: string;
      recordedBy: string;
      recordedByRole?: string;
      createdById?: string;
      ownerOrgId?: string;
      description?: string;
      delaysSummary?: string;
      correctiveActions?: string;
      legalTriggerRef?: string;
      status?: WorkflowStatus;
      workflowHistory?: WorkflowEvent[];
      proposedNodes?: ScheduleNodeV2[];
      nodesOverride?: ScheduleNodeV2[];
      nodeEntriesOverride?: SnapshotNodeEntryV2[];
      applyToActiveNodes?: boolean;
    },
    fallbackProject?: Project | null,
  ): {
    snapshot: PeriodSnapshotV2;
    workspace: ProjectControlWorkspaceV2;
  } {
    const ws = this.loadWorkspace(projectId, fallbackProject);
    const contractSummary = this.getContractStrategy(projectId, fallbackProject, ws);

    const entryOverrideById = new Map<string, SnapshotNodeEntryV2>();
    (params.nodeEntriesOverride || []).forEach((e) => {
      entryOverrideById.set(e.nodeId, e);
    });

    const baseNodes = params.nodesOverride || ws.activeNodes;
    const nodesForEval: ScheduleNodeV2[] =
      entryOverrideById.size > 0
        ? baseNodes.map((n) => {
            const ov = entryOverrideById.get(n.id);
            if (!ov || n.isSummaryTask) return n;
            const nextPct = Math.min(100, Math.max(0, Number(ov.actualPercent || 0)));
            return {
              ...n,
              actualProgress: Math.round(nextPct * 100) / 100,
              executedQuantity:
                ov.executedQuantity !== undefined ? ov.executedQuantity : n.executedQuantity,
              status:
                nextPct >= 100
                  ? 'COMPLETED'
                  : nextPct > 0
                  ? 'IN_PROGRESS'
                  : n.status === 'DELAYED'
                  ? 'DELAYED'
                  : 'NOT_STARTED',
            };
          })
        : baseNodes;

    const evaluatedNodes = ContractRuleEngine.evaluateNodesAsOfDate(
      nodesForEval,
      contractSummary,
      params.dataDate,
    );

    const weighted = ContractRuleEngine.computeWeightedProgress(
      evaluatedNodes,
      contractSummary,
    );
    const evm = ContractRuleEngine.computeEvmAndForecast(
      evaluatedNodes,
      contractSummary,
      params.dataDate,
    );

    const sortedPrior = [...ws.snapshots]
      .filter(
        (s) =>
          s.id !== params.snapshotId &&
          s.status !== WorkflowStatus.REJECTED &&
          compareShamsiDates(s.dataDate, params.dataDate) < 0,
      )
      .sort((a, b) => compareShamsiDates(b.dataDate, a.dataDate));
    const prevApprovedSnapshot =
      sortedPrior.find(
        (s) =>
          s.isFinalFrozen ||
          s.status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          s.status === WorkflowStatus.APPROVED_FINAL,
      ) || sortedPrior[0];

    const prevEntryById = new Map<string, SnapshotNodeEntryV2>();
    (prevApprovedSnapshot?.nodeEntries || []).forEach((e) => {
      prevEntryById.set(e.nodeId, e);
    });

    const evaluatedById = new Map<string, ScheduleNodeV2>();
    evaluatedNodes.forEach((n) => evaluatedById.set(n.id, n));

    const nodeEntries: SnapshotNodeEntryV2[] = evaluatedNodes
      .filter((n) => !n.isSummaryTask)
      .map((n) => {
        const ov = entryOverrideById.get(n.id);
        const prev = prevEntryById.get(n.id);
        const prevActual =
          ov?.previousActualPercent !== undefined
            ? ov.previousActualPercent
            : prev
            ? prev.actualPercent
            : 0;
        const prevPlan =
          ov?.previousPlannedPercent !== undefined
            ? ov.previousPlannedPercent
            : prev
            ? prev.plannedPercent
            : 0;
        const actualPct = ov ? ov.actualPercent : n.actualProgress;
        const evNode = evaluatedById.get(n.id) || n;
        const defaultSourceTag: SnapshotNodeEntryV2['sourceTag'] =
          params.progressMethod === 'STATEMENT_METRE'
            ? 'STATEMENT'
            : params.progressMethod === 'DAILY_REPORTS'
            ? 'DAILY_REPORT'
            : params.progressMethod === 'HYBRID_RECONCILED'
            ? 'RECONCILED'
            : 'MANUAL';

        return {
          nodeId: n.id,
          code: n.code,
          title: n.title,
          weightPercent: n.weightPercent,
          previousPlannedPercent: prevPlan,
          plannedPercent: evNode.plannedProgress,
          previousActualPercent: prevActual,
          actualPercent: Math.round(Math.min(100, Math.max(0, actualPct)) * 100) / 100,
          deltaActualPercent:
            ov?.deltaActualPercent !== undefined
              ? Math.round(ov.deltaActualPercent * 100) / 100
              : Math.round((actualPct - prevActual) * 100) / 100,
          executedQuantity: ov?.executedQuantity ?? evNode.executedQuantity,
          periodQuantity: ov?.periodQuantity,
          entryMode: ov?.entryMode || params.inputMode,
          sourceTag: ov?.sourceTag || defaultSourceTag,
          sourceRefLabel: ov?.sourceRefLabel,
          notes: ov?.notes,
        };
      });

    const activeBaseline = ws.baselines.find((b) => b.status === 'ACTIVE');
    const existingIdx = params.snapshotId
      ? ws.snapshots.findIndex((s) => s.id === params.snapshotId)
      : -1;
    const existingSnap = existingIdx !== -1 ? ws.snapshots[existingIdx] : undefined;

    const targetStatus = params.status || existingSnap?.status || WorkflowStatus.DRAFT;
    const isApprovedStatus =
      targetStatus === WorkflowStatus.APPROVED_BY_EMPLOYER ||
      targetStatus === WorkflowStatus.APPROVED_FINAL;
    const shouldApplyLive = Boolean(params.applyToActiveNodes || isApprovedStatus);

    const snapshot: PeriodSnapshotV2 = {
      id: params.snapshotId || `v2-snap-${Date.now()}`,
      projectId: String(projectId).trim(),
      snapshotNumber: existingSnap
        ? existingSnap.snapshotNumber
        : `SNAP-${String(ws.snapshots.length + 1).padStart(3, '0')}`,
      title: params.title,
      snapshotKind: params.snapshotKind || 'PERIODIC_CONTROL',
      periodType: params.periodType,
      progressMethod: params.progressMethod || existingSnap?.progressMethod || 'MANUAL_PERIODIC',
      inputMode: params.inputMode || existingSnap?.inputMode || 'CUMULATIVE_PERCENT',
      appliedToLiveWbs: shouldApplyLive,
      dataDate: params.dataDate,
      periodStartDate:
        params.periodStartDate ||
        prevApprovedSnapshot?.dataDate ||
        contractSummary.initialStartDate,
      periodEndDate: params.periodEndDate || params.dataDate,
      baselineVersion: activeBaseline?.version,
      plannedPhysicalPercent: weighted.plannedPercent,
      actualPhysicalPercent: weighted.actualPercent,
      variancePercent:
        Math.round((weighted.actualPercent - weighted.plannedPercent) * 100) / 100,
      plannedFinancialPercent: weighted.financialPlannedPercent,
      actualFinancialPercent: weighted.financialActualPercent,
      evm,
      nodeEntries,
      proposedNodes: params.proposedNodes,
      description: params.description,
      delaysSummary: params.delaysSummary,
      correctiveActions: params.correctiveActions,
      legalTriggerRef: params.legalTriggerRef,
      recordedBy: params.recordedBy,
      recordedByRole: params.recordedByRole,
      createdAt: existingSnap ? existingSnap.createdAt : new Date().toISOString(),
      status: targetStatus,
      assigneeId: existingSnap?.assigneeId,
      assigneeName: existingSnap?.assigneeName,
      currentOrgId: existingSnap?.currentOrgId || params.ownerOrgId,
      ownerOrgId: existingSnap?.ownerOrgId || params.ownerOrgId,
      createdById: existingSnap?.createdById || params.createdById,
      isFinalFrozen: existingSnap?.isFinalFrozen,
      workflowHistory: params.workflowHistory || existingSnap?.workflowHistory || [],
    };

    const nextSnapshots =
      existingIdx !== -1
        ? ws.snapshots.map((s, i) => (i === existingIdx ? snapshot : s))
        : [...ws.snapshots, snapshot];

    nextSnapshots.sort((a, b) => compareShamsiDates(a.dataDate, b.dataDate));

    const updatedWs = this.saveWorkspace({
      ...ws,
      activeNodes: shouldApplyLive ? evaluatedNodes : ws.activeNodes,
      snapshots: nextSnapshots,
    });

    return { snapshot, workspace: updatedWs };
  },

  /**
   * Commits an approved/frozen PeriodSnapshotV2 onto ws.activeNodes, re-evaluates dates & CPM,
   * and marks appliedToLiveWbs on the snapshot.
   */
  applyApprovedSnapshotToWorkspace(
    workspace: ProjectControlWorkspaceV2,
    approvedSnapshot: PeriodSnapshotV2,
    fallbackProject?: Project | null,
  ): ProjectControlWorkspaceV2 {
    const contractSummary = this.getContractStrategy(
      workspace.projectId,
      fallbackProject,
      workspace,
    );

    const baseNodes =
      approvedSnapshot.snapshotKind === 'REBASELINE_PROPOSAL' &&
      approvedSnapshot.proposedNodes &&
      approvedSnapshot.proposedNodes.length > 0
        ? approvedSnapshot.proposedNodes
        : workspace.activeNodes;

    const entryById = new Map<string, SnapshotNodeEntryV2>();
    const entryByCode = new Map<string, SnapshotNodeEntryV2>();
    (approvedSnapshot.nodeEntries || []).forEach((e) => {
      entryById.set(e.nodeId, e);
      if (e.code) entryByCode.set(String(e.code).trim().toLowerCase(), e);
    });

    const committedNodes: ScheduleNodeV2[] = baseNodes.map((node) => {
      if (node.isSummaryTask) return node;
      const entry =
        entryById.get(node.id) ||
        entryByCode.get(String(node.code || '').trim().toLowerCase());
      if (!entry) return node;
      const pct = Math.round(Math.min(100, Math.max(0, Number(entry.actualPercent || 0))) * 100) / 100;
      return {
        ...node,
        actualProgress: pct,
        executedQuantity:
          entry.executedQuantity !== undefined ? entry.executedQuantity : node.executedQuantity,
        status:
          pct >= 100
            ? 'COMPLETED'
            : pct > 0
            ? 'IN_PROGRESS'
            : node.status === 'DELAYED'
            ? 'DELAYED'
            : 'NOT_STARTED',
      };
    });

    const evaluated = ContractRuleEngine.evaluateNodesAsOfDate(
      committedNodes,
      contractSummary,
      getTodayShamsi(),
    );
    const cpmSolved = CpmAndTiaEngine.recalculateCpm(
      evaluated,
      contractSummary.initialStartDate,
      contractSummary.effectiveEndDate,
      false,
    );

    const committedSnap: PeriodSnapshotV2 = {
      ...approvedSnapshot,
      appliedToLiveWbs: true,
    };

    const nextSnapshots = workspace.snapshots.map((s) =>
      s.id === committedSnap.id ? committedSnap : s,
    );

    return this.saveWorkspace({
      ...workspace,
      activeNodes: cpmSolved,
      snapshots: nextSnapshots,
    });
  },

  /**
   * Scans verified Daily Reports (Execution) and synthesizes DelayEventLogV2 candidates
   * not yet imported into workspace.delayEvents.
   */
  extractDailyReportDelayCandidates(
    projectId: string,
    workspaceOverride?: ProjectControlWorkspaceV2,
  ): DelayEventLogV2[] {
    const pId = String(projectId).trim();
    const ws = workspaceOverride || this.loadWorkspace(pId);
    const existingRefs = new Set(
      ws.delayEvents
        .map((e) => e.sourceRefId)
        .filter((x): x is string => Boolean(x)),
    );

    const dailyReports = loadCleanArray<DailyReport>('hamyar_daily_reports').filter(
      (r) =>
        Boolean(r && r.date) &&
        String(r.projectId || '1').trim() === pId &&
        r.status !== WorkflowStatus.DRAFT &&
        r.status !== WorkflowStatus.REJECTED,
    );

    const candidates: DelayEventLogV2[] = [];
    const nowIso = new Date().toISOString();

    dailyReports.forEach((rep) => {
      const repId = safeStr(rep.id, `${rep.date}-${candidates.length + 1}`);
      if (existingRefs.has(repId)) return;
      const reportStoppage = Number(rep.stoppageHours || 0);
      const highProblemStops = (Array.isArray(rep.problems) ? rep.problems : []).filter(
        (pr) => Boolean(pr) && (Number(pr.stoppageHours || 0) > 0 || pr.impact === 'HIGH'),
      );
      if (reportStoppage <= 0 && highProblemStops.length === 0) return;

      const primaryProb = highProblemStops[0];
      const cat: DelayEventCategoryV2 =
        primaryProb?.category === 'WEATHER'
          ? 'WEATHER_FORCE_MAJEURE'
          : primaryProb?.category === 'MATERIAL'
          ? 'MATERIALS'
          : primaryProb?.category === 'HSE'
          ? 'HSE_STOP'
          : primaryProb?.category === 'EMPLOYER_DELAY'
          ? 'EMPLOYER_OBSTACLES'
          : 'TECHNICAL';

      const responsibility: DelayResponsibilityType =
        cat === 'WEATHER_FORCE_MAJEURE'
          ? 'EXCUSABLE_NON_COMPENSABLE'
          : cat === 'HSE_STOP'
          ? 'NON_EXCUSABLE_CONTRACTOR'
          : 'EXCUSABLE_COMPENSABLE';

      const estDays = Math.max(
        1,
        Math.round((reportStoppage || primaryProb?.stoppageHours || 8) / 8),
      );

      candidates.push({
        id: `del-dr-${rep.id}`,
        projectId: pId,
        eventCode: `DR-${rep.reportNumber || rep.date}`,
        title:
          rep.stoppageReason ||
          primaryProb?.description ||
          `توقف ثبت‌شده در گزارش روزانه ${rep.date}`,
        startDate: rep.date,
        endDate: addDaysToShamsiDate(rep.date, Math.max(0, estDays - 1)),
        grossDays: estDays,
        responsibility,
        category: cat,
        contractClauseRef:
          responsibility === 'EXCUSABLE_COMPENSABLE'
            ? 'ماده ۳۰ شرایط عمومی پیمان'
            : responsibility === 'EXCUSABLE_NON_COMPENSABLE'
            ? 'بند ج ماده ۳۰ (حوادث قهریه و جوی)'
            : 'مسئولیت پیمانکار',
        rootCause:
          rep.stoppageReason ||
          primaryProb?.description ||
          `مستند به گزارش روزانه شماره ${rep.reportNumber}`,
        sourceType: 'DAILY_REPORT',
        sourceRefId: rep.id,
        sourceLabel: `گزارش روزانه ${rep.reportNumber || rep.date}`,
        createdAt: nowIso,
      });
    });

    // Surface Article 20 (>14 days) Overdue Consultant / Employer Transmittals & Drawings from DCC
    const coveredDocNums = new Set<string>();
    const transmittals = loadCleanArray<any>('hamyar_dcc_transmittals').filter(
      (t) => String(t?.projectId || '1').trim() === pId,
    );
    const todaySh = getTodayShamsi();
    transmittals.forEach((tr) => {
      const trId = safeStr(tr.id, '');
      if (!trId || existingRefs.has(trId)) return;
      const st = String(tr.replyStatus || tr.status || 'PENDING_REPLY');
      if (st !== 'PENDING_REPLY' && st !== 'OVERDUE_SLA') return;
      const issueDate = safeStr(tr.issueDate, todaySh);
      const allowed = Number(tr.slaDeadlineDays || 14);
      const elapsed = tr.issueTimestamp
        ? Math.max(0, Math.floor((Date.now() - Number(tr.issueTimestamp)) / (1000 * 60 * 60 * 24)))
        : Math.max(0, calculateShamsiDayDiff(issueDate, todaySh));
      if (elapsed <= allowed) return;
      const excessDays = elapsed - allowed;
      (Array.isArray(tr.documentNumbers) ? tr.documentNumbers : []).forEach((n: any) =>
        coveredDocNums.add(String(n || '').trim().toUpperCase()),
      );

      candidates.push({
        id: `del-dcc-trn-${trId}`,
        projectId: pId,
        eventCode: tr.transmittalNumber || `TRN-${trId}`,
        title: `تاخیر بررسی مشاور/کارفرما در برگه ارسال ${tr.transmittalNumber || ''} (${excessDays} روز مازاد ماده ۲۰)`,
        startDate: addDaysToShamsiDate(issueDate, allowed),
        endDate: todaySh,
        grossDays: excessDays,
        responsibility: 'EXCUSABLE_COMPENSABLE',
        category: 'EMPLOYER_OBSTACLES',
        contractClauseRef: 'ماده ۲۰ شرایط عمومی پیمان (تاخیر تایید نقشه‌ها و مدارک بیش از ۱۴ روز)',
        rootCause: tr.title || `توقف بررسی مدارک منضم به ${tr.transmittalNumber} نزد دستگاه نظارت`,
        activityCode: tr.wbsCode ? String(tr.wbsCode) : undefined,
        sourceType: 'DCC_TRANSMITTAL' as any,
        sourceRefId: trId,
        sourceLabel: `برگه ارسال DCC: ${tr.transmittalNumber || trId}`,
        createdAt: nowIso,
      });
    });

    const drawings = loadCleanArray<any>('hamyar_drawings').filter(
      (d) => String(d?.projectId || '1').trim() === pId,
    );
    drawings.forEach((drw) => {
      const drwId = safeStr(drw.id, '');
      const docNum = safeStr(drw.drawingNumber, '');
      if (!drwId || existingRefs.has(drwId) || (docNum && coveredDocNums.has(docNum.toUpperCase()))) {
        return;
      }
      const eff = String(drw.workflowStatus || drw.status || '').toUpperCase();
      if (eff !== 'IN_CONSULTANT_REVIEW' && eff !== 'IN_EMPLOYER_REVIEW') return;
      const hist = Array.isArray(drw.workflowHistory) ? drw.workflowHistory : [];
      const extEv = [...hist]
        .reverse()
        .find((h: any) => h?.action === 'SEND_TO_CONSULTANT' || h?.action === 'SEND_TO_EMPLOYER');
      const sentAt = extEv?.timestamp ? Number(extEv.timestamp) : undefined;
      const allowed = Number(drw.slaAllowedDays || 14);
      const elapsed = sentAt
        ? Math.max(0, Math.floor((Date.now() - sentAt) / (1000 * 60 * 60 * 24)))
        : Math.max(0, calculateShamsiDayDiff(safeStr(drw.documentDate, todaySh), todaySh));
      if (elapsed <= allowed) return;
      const excessDays = elapsed - allowed;
      const baseDate = safeStr(drw.documentDate, todaySh);

      candidates.push({
        id: `del-dcc-drw-${drwId}`,
        projectId: pId,
        eventCode: docNum || drwId,
        title: `تاخیر ابلاغ نقشه/مدرک ${docNum} (${excessDays} روز مازاد مهلت ۱۴ روزه ماده ۲۰)`,
        startDate: addDaysToShamsiDate(baseDate, allowed),
        endDate: todaySh,
        grossDays: excessDays,
        responsibility: 'EXCUSABLE_COMPENSABLE',
        category: 'EMPLOYER_OBSTACLES',
        contractClauseRef: 'ماده ۲۰ شرایط عمومی پیمان (مهلت بررسی مدارک فنی)',
        rootCause: drw.title || `عدم پاسخ‌گویی به مدرک فنی ${docNum} در موعد مقرر`,
        activityCode: drw.wbsCode ? String(drw.wbsCode) : undefined,
        sourceType: 'DCC_DRAWING' as any,
        sourceRefId: drwId,
        sourceLabel: `مدرک فنی DCC: ${docNum || drwId}`,
        createdAt: nowIso,
      });
    });

    return candidates.sort((a, b) => compareShamsiDates(a.startDate, b.startDate));
  },

  saveDelayEvent(
    projectId: string,
    event: DelayEventLogV2,
    fallbackProject?: Project | null,
  ): ProjectControlWorkspaceV2 {
    const ws = this.loadWorkspace(projectId, fallbackProject);
    const idx = ws.delayEvents.findIndex((e) => e.id === event.id);
    const nextEvents =
      idx !== -1
        ? ws.delayEvents.map((e, i) => (i === idx ? event : e))
        : [...ws.delayEvents, event];
    return this.saveWorkspace({
      ...ws,
      delayEvents: nextEvents,
    });
  },

  deleteDelayEvent(
    projectId: string,
    eventId: string,
    fallbackProject?: Project | null,
  ): ProjectControlWorkspaceV2 {
    const pId = String(projectId).trim();
    const ws = this.loadWorkspace(pId, fallbackProject);
    const nextWs = this.saveWorkspace({
      ...ws,
      delayEvents: ws.delayEvents.filter((e) => String(e.id) !== String(eventId)),
    });
    NotificationService.deleteNotificationsByRecordId(eventId);
    void DatabaseBackupService.flushPendingSync([
      this.getWorkspaceStorageKey(pId),
      'hamyar_planning_delays',
      'hamyar_notifications',
    ]);
    try {
      window.dispatchEvent(new Event('planning-reports-updated'));
      window.dispatchEvent(new Event('dashboard-refresh'));
    } catch {}
    return nextWs;
  },

  deleteSnapshot(
    projectId: string,
    snapshotId: string,
    fallbackProject?: Project | null,
  ): ProjectControlWorkspaceV2 {
    const pId = String(projectId).trim();
    const ws = this.loadWorkspace(pId, fallbackProject);
    const target = ws.snapshots.find((s) => String(s.id) === String(snapshotId));
    const remainingSnapshots = ws.snapshots.filter((s) => String(s.id) !== String(snapshotId));

    // Also remove any mirrored legacy records matching this snapshot id
    const cleanLegacyList = (key: string) => {
      const list = loadStorage<any[]>(key, []);
      if (Array.isArray(list)) {
        const filtered = list.filter((item) => String(item?.id) !== String(snapshotId));
        if (filtered.length !== list.length) {
          saveStorage(key, filtered);
          GlobalCacheService.invalidate(key);
        }
      }
    };
    cleanLegacyList('hamyar_periodic_plans');
    cleanLegacyList('hamyar_progress_trackings');
    cleanLegacyList('hamyar_planning_reports');

    // Reset node progress back to contract/execution baseline if deleted snapshot had been committed
    const resetNodes = target?.appliedToLiveWbs
      ? ws.activeNodes.map((n) =>
          n.isSummaryTask
            ? n
            : {
                ...n,
                actualProgress: 0,
                executedQuantity: 0,
                status: 'NOT_STARTED' as const,
              },
        )
      : ws.activeNodes;

    this.saveWorkspace({
      ...ws,
      activeNodes: resetNodes,
      snapshots: remainingSnapshots,
    });

    const synced = this.syncProjectWithContractAndExecution(
      pId,
      getTodayShamsi(),
      fallbackProject,
      { forceContractWbs: Boolean(target?.appliedToLiveWbs) },
    );

    NotificationService.deleteNotificationsByRecordId(snapshotId);
    void DatabaseBackupService.flushPendingSync([
      this.getWorkspaceStorageKey(pId),
      'hamyar_planning_reports',
      'hamyar_planning_activities',
      'hamyar_periodic_plans',
      'hamyar_progress_trackings',
      'hamyar_notifications',
    ]);
    try {
      window.dispatchEvent(new Event('planning-reports-updated'));
      window.dispatchEvent(new Event('dashboard-refresh'));
    } catch {}
    return synced.workspace;
  },

  deleteClaimDossier(
    projectId: string,
    claimId: string,
    fallbackProject?: Project | null,
  ): ProjectControlWorkspaceV2 {
    const pId = String(projectId).trim();
    const ws = this.loadWorkspace(pId, fallbackProject);
    const target = ws.claims.find((c) => String(c.id) === String(claimId));

    if (target?.claimKind === 'EOT_DELAY') {
      PlanningContractAdapter.revertTimeExtensionFromContract(
        pId,
        claimId,
        target.syncedContractRevisionId,
      );
    }

    const nextClaims = ws.claims.filter((c) => String(c.id) !== String(claimId));
    this.saveWorkspace({
      ...ws,
      claims: nextClaims,
    });

    const synced = this.syncProjectWithContractAndExecution(
      pId,
      getTodayShamsi(),
      fallbackProject,
    );

    NotificationService.deleteNotificationsByRecordId(claimId);
    void DatabaseBackupService.flushPendingSync([
      this.getWorkspaceStorageKey(pId),
      'hamyar_delay_claims',
      'delay_claims_list',
      'hamyar_loss_claims',
      'loss_claims_list',
      'hamyar_cbs_contracts',
      'hamyar_projects',
      'hamyar_notifications',
    ]);
    try {
      window.dispatchEvent(new Event('delay-claims-updated'));
      window.dispatchEvent(new Event('loss-claims-updated'));
      window.dispatchEvent(new Event('cbs-contracts-updated'));
      window.dispatchEvent(new Event('projects-updated'));
      window.dispatchEvent(new Event('dashboard-refresh'));
    } catch {}
    return synced.workspace;
  },

  /**
   * Saves an EOT Delay Claim or Financial Loss Claim dossier.
   * Automatically executes Bidirectional Contract EOT Sync if approved by Employer/final frozen.
   */
  saveClaimDossier(
    projectId: string,
    dossier: UnifiedClaimDossierV2,
    fallbackProject?: Project | null,
  ): {
    workspace: ProjectControlWorkspaceV2;
    dossier: UnifiedClaimDossierV2;
    contractSynced: boolean;
  } {
    const ws = this.loadWorkspace(projectId, fallbackProject);
    let finalDossier = { ...dossier, projectId: String(projectId).trim() };
    let contractSynced = false;

    const isEmployerApproved =
      finalDossier.status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
      finalDossier.status === WorkflowStatus.APPROVED_FINAL ||
      Boolean(finalDossier.isFinalFrozen);

    if (
      finalDossier.claimKind === 'EOT_DELAY' &&
      isEmployerApproved &&
      !finalDossier.contractSyncApplied &&
      finalDossier.totalNetJustifiedDays > 0
    ) {
      const syncRes = PlanningContractAdapter.syncApprovedTimeExtensionToContract({
        projectId,
        sourceClaimId: finalDossier.id,
        claimNumber: finalDossier.claimNumber,
        extensionDays: finalDossier.totalNetJustifiedDays,
        approvalDate: finalDossier.claimDate || getTodayShamsi(),
        description: `${finalDossier.title} (${finalDossier.totalNetJustifiedDays} روز تمدید خالص مسیر بحرانی)`,
      });
      if (syncRes.synced) {
        contractSynced = true;
        finalDossier = {
          ...finalDossier,
          contractSyncApplied: true,
          syncedContractRevisionId: syncRes.revisionId,
          syncedContractAt: getTodayShamsi(),
          requestedNewEndDate:
            syncRes.newEndDate || finalDossier.requestedNewEndDate,
        };
      }
    }

    const idx = ws.claims.findIndex((c) => c.id === finalDossier.id);
    const nextClaims =
      idx !== -1
        ? ws.claims.map((c, i) => (i === idx ? finalDossier : c))
        : [...ws.claims, finalDossier];

    const savedWs = this.saveWorkspace({
      ...ws,
      claims: nextClaims,
    });

    return {
      workspace: savedWs,
      dossier: finalDossier,
      contractSynced,
    };
  },

  updateClaimWorkflowStatus(
    projectId: string,
    claimId: string,
    nextStatus: WorkflowStatus,
    workflowEvent?: WorkflowEvent,
    options?: {
      isFinalFrozen?: boolean;
      assigneeId?: string;
      assigneeName?: string;
      currentOrgId?: string;
    },
    fallbackProject?: Project | null,
  ): {
    workspace: ProjectControlWorkspaceV2;
    dossier?: UnifiedClaimDossierV2;
    contractSynced: boolean;
  } {
    const ws = this.loadWorkspace(projectId, fallbackProject);
    const existing = ws.claims.find((c) => c.id === claimId);
    if (!existing) {
      return { workspace: ws, contractSynced: false };
    }

    const updatedDossier: UnifiedClaimDossierV2 = {
      ...existing,
      status: nextStatus,
      isFinalFrozen:
        options?.isFinalFrozen !== undefined
          ? options.isFinalFrozen
          : existing.isFinalFrozen,
      assigneeId:
        options?.assigneeId !== undefined ? options.assigneeId : existing.assigneeId,
      assigneeName:
        options?.assigneeName !== undefined
          ? options.assigneeName
          : existing.assigneeName,
      currentOrgId:
        options?.currentOrgId !== undefined
          ? options.currentOrgId
          : existing.currentOrgId,
      workflowHistory: workflowEvent
        ? [...(existing.workflowHistory || []), workflowEvent]
        : existing.workflowHistory,
      updatedAt: getTodayShamsi(),
    };

    return this.saveClaimDossier(projectId, updatedDossier, fallbackProject);
  },
};
