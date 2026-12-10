import {
  DelayClaim,
  DelayClaimCategory,
  LossClaim,
  LossClaimCategory,
  PeriodicComparisonItem,
  PlanningActivity,
  PlanningDelayLog,
  PlanningProgressReport,
  Project,
  WorkflowEvent,
  WorkflowStatus,
} from '../types';
import { WorkflowService } from './workflowService';
import { EvmEngineService } from './evmEngineService';
import {
  addDaysToShamsiDate,
  calculateShamsiDayDiff,
  compareShamsiDates,
  getTodayShamsi,
} from '../utils/dateUtils';
import type { AsPlannedVsAsBuiltRow, EvmSnapshotMetricsV2 } from '../src/planning/v2/types';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  OfficialSignatoryBox,
  assembleOfficialReportParts,
  escapeHtml,
  formatFaCurrency,
  formatFaNumber,
  resolveAggregatedSignatories,
} from './officialReportTemplate';

export type PlanningReportKind =
  | 'OVERALL_STATUS'
  | 'PERIODIC_COMPARISON'
  | 'PROGRESS_REPORT'
  | 'DELAY_LOGS_REGISTER'
  | 'SINGLE_DELAY_CLAIM'
  | 'SINGLE_LOSS_CLAIM'
  | 'CRITICAL_PATH_FLOAT'
  | 'FORECASTING_TREND'
  | 'AS_PLANNED_VS_BUILT';

export type PlanningScopeMode = 'ALL_PROJECT' | 'ACTIVE_FILTERS';
export type PlanningWorkflowFilter = 'ALL' | 'APPROVED_ONLY' | 'OPEN_PENDING_ONLY';

export interface PlanningReportConfig {
  kind: PlanningReportKind;
  orientation: OfficialPrintOrientation;
  scopeMode: PlanningScopeMode;
  workflowFilter: PlanningWorkflowFilter;
  selectedComparisonId?: string;
  selectedProgressReportId?: string;
  selectedDelayClaimId?: string;
  selectedLossClaimId?: string;
  includeWbsTable?: boolean;
  includePeriodicHistory?: boolean;
  includeEvmFinancials?: boolean;
  includeWorkflowHistory?: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export interface PlanningWorkspaceInput {
  activities: PlanningActivity[];
  filteredActivities?: PlanningActivity[];
  comparisonItems: PeriodicComparisonItem[];
  progressReports: PlanningProgressReport[];
  delayLogs: PlanningDelayLog[];
  filteredDelayLogs?: PlanningDelayLog[];
  delayClaims: DelayClaim[];
  lossClaims: LossClaim[];
  directComparisonItem?: PeriodicComparisonItem | null;
  directProgressReport?: PlanningProgressReport | null;
  directDelayClaim?: DelayClaim | null;
  directLossClaim?: LossClaim | null;
  contractState?: ReturnType<typeof EvmEngineService.calculateEffectiveProjectContractState>;
  asPlannedVsAsBuiltRows?: AsPlannedVsAsBuiltRow[];
  evmForecast?: EvmSnapshotMetricsV2;
}

export interface PlanningComputedWorkspace {
  contractBadge: string;
  contractState: ReturnType<typeof EvmEngineService.calculateEffectiveProjectContractState>;
  scopedActivities: PlanningActivity[];
  leafActivities: PlanningActivity[];
  weightedProgress: ReturnType<typeof EvmEngineService.calculateWeightedProgress>;
  activeBaselineVersion?: string | null;
  bac: number;
  pv: number;
  ev: number;
  ac: number;
  evm: ReturnType<typeof EvmEngineService.calculateEvmIndices>;
  acData: ReturnType<typeof EvmEngineService.fetchACFromApprovedStatements>;
  comparisonItems: PeriodicComparisonItem[];
  targetComparison: PeriodicComparisonItem | null;
  progressReports: PlanningProgressReport[];
  targetProgressReport: PlanningProgressReport | null;
  scopedDelayLogs: PlanningDelayLog[];
  targetDelayClaim: DelayClaim | null;
  targetLossClaim: LossClaim | null;
  asPlannedVsAsBuiltRows: AsPlannedVsAsBuiltRow[];
  evmForecast?: EvmSnapshotMetricsV2;
  signatories: OfficialSignatoryBox[];
  todayShamsi: string;
  effectiveEndDate: string;
}

export const resolvePlanningContractTypeBadge = (contractType?: string): string => {
  const norm = String(contractType || '').trim().toUpperCase();
  if (norm === 'LUMP_SUM' || norm.includes('سرجمع') || norm.includes('مقطوع')) {
    return 'قرارداد سرجمع (مقطوع)';
  }
  if (norm === 'COST_PLUS' || norm.includes('مدیریت پیمان') || norm.includes('امانی')) {
    return 'قرارداد مدیریت پیمان (Cost-Plus)';
  }
  if (norm === 'CBS' || norm === 'EPC' || norm === 'WBS' || norm.includes('ساختار شکست')) {
    return 'قرارداد ساختار شکست (CBS)';
  }
  return 'قرارداد فهرست‌بهایی';
};

const getActivityStatusLabel = (status?: PlanningActivity['status']): string => {
  if (status === 'COMPLETED') return 'تکمیل شده';
  if (status === 'IN_PROGRESS') return 'در حال اجرا';
  if (status === 'DELAYED') return 'دارای تاخیر';
  return 'شروع نشده';
};

const getComparisonStatusLabel = (status?: PeriodicComparisonItem['status']): string => {
  if (status === 'AHEAD') return 'پیشرفت فراتر از برنامه';
  if (status === 'ON_TRACK') return 'منطبق بر برنامه';
  if (status === 'SLIGHT_DELAY') return 'تاخیر جزئی';
  return 'تاخیر بحرانی';
};

const getDelayLogCategoryLabel = (cat?: PlanningDelayLog['category'] | string): string => {
  const map: Record<string, string> = {
    WEATHER: 'شرایط جوی و محیطی',
    MATERIALS: 'تامین مصالح و تجهیزات',
    FINANCIAL: 'مسائل مالی و پرداخت‌ها',
    TECHNICAL: 'فنی، نقشه و اجرا',
    EMPLOYER_DELAY: 'تاخیرات و موانع کارفرما',
    CONTRACTOR_DELAY: 'تاخیر اجرایی پیمانکار',
  };
  return map[String(cat || '')] || String(cat || 'سایر');
};

const getDelayClaimCategoryLabel = (cat?: DelayClaimCategory | string): string => {
  const map: Record<string, string> = {
    TECHNICAL: 'فنی، اجرایی و کارگاهی',
    CONTRACTUAL: 'قراردادی، حقوقی و ابلاغی',
    FINANCIAL: 'مالی، پرداخت مطالبات و پیش‌پرداخت (بخشنامه ۵۰۹۰)',
    ENGINEERING_DESIGN: 'طراحی، مهندسی و ابلاغ نقشه‌ها',
    EMPLOYER_OBSTACLES: 'معارضین، موانع و تاخیرات کارفرما/مشاور',
    WEATHER_FORCE_MAJEURE: 'شرایط نامساعد جوی و حوادث قهریه',
    PERMITS_LAND: 'مجوزها، واگذاری زمین و انشعابات',
  };
  return map[String(cat || '')] || String(cat || 'عمومی');
};

const getLossClaimCategoryLabel = (cat?: LossClaimCategory | string): string => {
  const map: Record<string, string> = {
    SITE_OVERHEAD: 'بالاسری عمومی و اختصاصی کارگاه در ایام تاخیر مجاز',
    IDLE_EQUIPMENT_LABOR: 'خواب ماشین‌آلات و نیروی انسانی معطل (بخشنامه ۵۴/۸۴۲)',
    FINANCIAL_INTEREST_5090: 'خسارت تاخیر در تادیه مطالبات (بخشنامه ۵۰۹۰)',
    INFLATION_PRICE_DIFF: 'مابه‌التفاوت نرخ تورم و پوشش ناکافی تعدیل',
    SUSPENSION_TERMINATION: 'خسارات تعلیق پیمان (ماده ۴۹) یا خاتمه پیمان',
    OTHER_DAMAGES: 'سایر خسارات مستند مالی',
  };
  return map[String(cat || '')] || String(cat || 'سایر');
};

const isWorkflowApproved = (doc: any): boolean => {
  if (!doc) return false;
  if (doc.isFinalFrozen) return true;
  const st = doc.workflowStatus || doc.status;
  return (
    st === WorkflowStatus.APPROVED_FINAL ||
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    st === 'APPROVED'
  );
};

const filterByWorkflowMode = <T>(
  list: T[],
  workflowFilter: PlanningWorkflowFilter,
): T[] => {
  if (workflowFilter === 'ALL') return list;
  if (workflowFilter === 'APPROVED_ONLY') return list.filter((item) => isWorkflowApproved(item));
  return list.filter((item) => !isWorkflowApproved(item));
};

const renderWorkflowTimelineTableHtml = (history?: WorkflowEvent[]): string => {
  const safeHistory = Array.isArray(history) ? history.filter(Boolean) : [];
  if (safeHistory.length === 0) {
    return `
      <section class="keep-together block-gap">
        <div class="section-bar">سوابق گردش کار و امضاهای ثبت‌شده سند</div>
        <div class="empty-box">تاکنون رخداد گردش کار یا ارجاع رسمی برای این سند ثبت نشده است.</div>
      </section>
    `;
  }

  const rows = [...safeHistory]
    .sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0))
    .map((ev, idx) => {
      const dt = ev.timestamp ? new Date(ev.timestamp).toLocaleDateString('fa-IR') : '---';
      return `
        <tr>
          <td class="num-cell">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell strong">${escapeHtml(WorkflowService.getActionLabel(ev.action, undefined, ev.actorUserId))}</td>
          <td class="desc-cell">
            <div class="strong">${escapeHtml(ev.actorName || '---')}</div>
            ${ev.actorTitle || ev.actorOrgName ? `<div class="row-subnote">${escapeHtml([ev.actorTitle, ev.actorOrgName].filter(Boolean).join(' · '))}</div>` : ''}
          </td>
          <td class="desc-cell">${escapeHtml(ev.assigneeName || '---')}</td>
          <td class="num-cell">${escapeHtml(ev.signatureDate || dt)}</td>
          <td class="desc-cell">${escapeHtml(ev.comment || '---')}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <section class="block-gap">
      <div class="section-bar">سوابق گردش کار، ارجاعات و تاییدات سلسله‌مراتبی</div>
      <table class="official-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 18%;">عملیات</th>
            <th style="width: 24%;">اقدام‌کننده / سازمان</th>
            <th style="width: 18%;">گیرنده ارجاع</th>
            <th style="width: 11%;">تاریخ</th>
            <th style="width: 24%; text-align: right;">هامش و توضیحات</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
  `;
};

export const computePlanningWorkspace = (
  input: PlanningWorkspaceInput,
  config: PlanningReportConfig,
  project?: Project,
): PlanningComputedWorkspace => {
  const projectId = String(project?.id || '1');
  const todayShamsi = getTodayShamsi();
  const contractState =
    input.contractState || EvmEngineService.calculateEffectiveProjectContractState(projectId, project);

  const initialEndDate = project?.endDate || '---';
  const effectiveEndDate =
    initialEndDate !== '---' && contractState.approvedEotDays > 0
      ? addDaysToShamsiDate(initialEndDate, contractState.approvedEotDays)
      : initialEndDate;

  const rawActivities = (Array.isArray(input?.activities) ? input.activities : []).filter(Boolean);
  const rawFilteredActivities = Array.isArray(input?.filteredActivities)
    ? input.filteredActivities.filter(Boolean)
    : rawActivities;
  const rawComparisons = (Array.isArray(input?.comparisonItems) ? input.comparisonItems : []).filter(Boolean);
  const rawReports = (Array.isArray(input?.progressReports) ? input.progressReports : []).filter(Boolean);
  const rawDelayLogs = (Array.isArray(input?.delayLogs) ? input.delayLogs : []).filter(Boolean);
  const rawFilteredDelayLogs = Array.isArray(input?.filteredDelayLogs)
    ? input.filteredDelayLogs.filter(Boolean)
    : rawDelayLogs;
  const rawDelayClaims = (Array.isArray(input?.delayClaims) ? input.delayClaims : []).filter(Boolean);
  const rawLossClaims = (Array.isArray(input?.lossClaims) ? input.lossClaims : []).filter(Boolean);

  const baseActivities =
    config.scopeMode === 'ACTIVE_FILTERS'
      ? rawFilteredActivities
      : rawActivities;

  const leafActivities = EvmEngineService.getLeafActivities(rawActivities);
  const weightedProgress = EvmEngineService.calculateWeightedProgress(rawActivities);
  const acData = EvmEngineService.fetchACFromApprovedStatements(projectId);
  const activeBaseline = EvmEngineService.getActiveBaseline(projectId);
  const bac = contractState.effectiveBAC || Number(project?.initialBudget || 0);
  const pv = EvmEngineService.calculatePV(bac, weightedProgress.planned);
  const ev = EvmEngineService.calculateEV(bac, weightedProgress.actual);
  const ac = acData.totalAC;
  const evm = EvmEngineService.calculateEvmIndices({
    bac,
    pv,
    ev,
    ac,
  });

  const filteredComparisons = filterByWorkflowMode(
    rawComparisons,
    config.workflowFilter,
  );
  const targetComparison =
    input?.directComparisonItem ||
    (config.selectedComparisonId
      ? rawComparisons.find((c) => c.id === config.selectedComparisonId)
      : undefined) ||
    filteredComparisons[0] ||
    rawComparisons[0] ||
    null;

  const filteredReports = filterByWorkflowMode(
    rawReports,
    config.workflowFilter,
  );
  const targetProgressReport =
    input?.directProgressReport ||
    (config.selectedProgressReportId
      ? rawReports.find((r) => r.id === config.selectedProgressReportId)
      : undefined) ||
    filteredReports[0] ||
    rawReports[0] ||
    null;

  const scopedDelayLogs =
    config.scopeMode === 'ACTIVE_FILTERS'
      ? rawFilteredDelayLogs
      : rawDelayLogs;

  const targetDelayClaim =
    input?.directDelayClaim ||
    (config.selectedDelayClaimId
      ? rawDelayClaims.find((c) => c.id === config.selectedDelayClaimId)
      : undefined) ||
    rawDelayClaims[0] ||
    null;

  const targetLossClaim =
    input?.directLossClaim ||
    (config.selectedLossClaimId
      ? rawLossClaims.find((c) => c.id === config.selectedLossClaimId)
      : undefined) ||
    rawLossClaims[0] ||
    null;

  let sigRecords: { workflowHistory?: WorkflowEvent[] }[] = [];
  if (config.kind === 'SINGLE_DELAY_CLAIM' && targetDelayClaim) {
    sigRecords = [targetDelayClaim];
  } else if (config.kind === 'SINGLE_LOSS_CLAIM' && targetLossClaim) {
    sigRecords = [targetLossClaim];
  } else if (config.kind === 'PROGRESS_REPORT' && targetProgressReport) {
    sigRecords = [targetProgressReport];
  } else if (config.kind === 'PERIODIC_COMPARISON' && targetComparison) {
    const rec = targetComparison.trackingRecord || targetComparison.planRecord;
    sigRecords = rec ? [rec] : [];
  } else if (config.kind === 'OVERALL_STATUS') {
    sigRecords = [
      ...rawComparisons
        .map((c) => c.trackingRecord || c.planRecord)
        .filter(Boolean),
      ...rawReports,
    ] as { workflowHistory?: WorkflowEvent[] }[];
  }

  const signatories = resolveAggregatedSignatories(
    sigRecords,
    project,
    config.includeDigitalSignatures,
  );

  const rawAsPlanned = Array.isArray(input?.asPlannedVsAsBuiltRows)
    ? input.asPlannedVsAsBuiltRows.filter(Boolean)
    : [];

  const fallbackAsPlannedRows: AsPlannedVsAsBuiltRow[] =
    rawAsPlanned.length > 0
      ? rawAsPlanned
      : baseActivities
          .filter((n) => !n.isSummaryTask)
          .map((n) => {
            const bStart = n.originalBaselineStartDate || n.baselineStartDate;
            const bEnd = n.originalBaselineEndDate || n.baselineEndDate;
            const baseDur =
              n.originalDurationDays || Math.max(1, calculateShamsiDayDiff(bStart, bEnd));
            const aStart = n.actualStartDate || n.baselineStartDate;
            const aEnd =
              n.actualEndDate ||
              (n.actualProgress >= 100
                ? n.baselineEndDate
                : n.actualProgress > 0 && compareShamsiDates(todayShamsi, n.baselineEndDate) > 0
                  ? todayShamsi
                  : n.baselineEndDate);
            const actualDur = Math.max(1, calculateShamsiDayDiff(aStart, aEnd));
            const varianceDays = calculateShamsiDayDiff(bEnd, aEnd);
            return {
              nodeId: n.id,
              code: n.code,
              title: n.title,
              baselineStart: bStart,
              baselineEnd: bEnd,
              actualOrForecastStart: aStart,
              actualOrForecastEnd: aEnd,
              baselineDurationDays: baseDur,
              actualDurationDays: actualDur,
              varianceDays: compareShamsiDates(aEnd, bEnd) < 0 ? -Math.abs(varianceDays) : varianceDays,
              totalFloatDays: Number(n.totalFloatDays || 0),
              isCriticalPath: Boolean(n.isCriticalPath),
              actualProgress: Number(n.actualProgress || 0),
            };
          });

  return {
    contractBadge: resolvePlanningContractTypeBadge(project?.contractType),
    contractState,
    scopedActivities: baseActivities,
    leafActivities,
    weightedProgress,
    activeBaselineVersion: activeBaseline?.version || null,
    bac,
    pv,
    ev,
    ac,
    evm,
    acData,
    comparisonItems: filteredComparisons,
    targetComparison,
    progressReports: filteredReports,
    targetProgressReport,
    scopedDelayLogs,
    targetDelayClaim,
    targetLossClaim,
    asPlannedVsAsBuiltRows: fallbackAsPlannedRows,
    evmForecast: input.evmForecast,
    signatories,
    todayShamsi,
    effectiveEndDate,
  };
};

// --- SECTION BUILDERS ---

const buildOverallStatusHtml = (
  project: Project | undefined,
  data: PlanningComputedWorkspace,
  config: PlanningReportConfig,
): string => {
  const currency = project?.currency || 'ریال';
  const cState = data.contractState;
  const evm = data.evm;
  const variancePercent = Number(
    (data.weightedProgress.actual - data.weightedProgress.planned).toFixed(2),
  );
  const cpiText = evm.cpi > 0 ? formatFaNumber(evm.cpi, 2) : 'بدون کارکرد مصوب';

  const kpiHtml = `
    <div class="meta-strip">
      <div class="meta-strip-cell"><strong>ساختار قراردادی:</strong> ${escapeHtml(data.contractBadge)}</div>
      <div class="meta-strip-cell"><strong>خط مبنای فعال:</strong> ${escapeHtml(data.activeBaselineVersion || 'برنامه جاری WBS')}</div>
      <div class="meta-strip-cell"><strong>تاریخ گزارش / مقطع پایش:</strong> <span class="num-inline">${escapeHtml(data.todayShamsi)}</span></div>
      <div class="meta-strip-cell"><strong>مبلغ موثر پیمان (BAC):</strong> <span class="num-inline">${formatFaCurrency(cState.effectiveBAC)} ${escapeHtml(currency)}</span></div>
      <div class="meta-strip-cell"><strong>تغییرات ابلاغی / الحاقیه:</strong> <span class="num-inline">${cState.approvedVariationsAmount >= 0 ? '+' : ''}${formatFaCurrency(cState.approvedVariationsAmount)} ${escapeHtml(currency)}</span></div>
      <div class="meta-strip-cell"><strong>تمدید مدت مصوب (EOT):</strong> <span class="num-inline">${formatFaNumber(cState.approvedEotDays)} روز (پایان موثر: ${escapeHtml(data.effectiveEndDate)})</span></div>
    </div>

    <div class="kpi-grid-4">
      <div class="kpi-box">
        <div class="kpi-lbl">پیشرفت برنامه‌ای تجمعی (PV٪)</div>
        <div class="kpi-val">${formatFaNumber(data.weightedProgress.planned, 2)}٪</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">پیشرفت واقعی تجمعی (EV٪)</div>
        <div class="kpi-val">${formatFaNumber(data.weightedProgress.actual, 2)}٪</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">انحراف پیشرفت فیزیکی</div>
        <div class="kpi-val">${variancePercent >= 0 ? '+' : ''}${formatFaNumber(variancePercent, 2)}٪</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">شاخص عملکرد زمانی / هزینه</div>
        <div class="kpi-val">SPI: ${formatFaNumber(evm.spi, 2)} | CPI: ${cpiText}</div>
      </div>
    </div>
  `;

  const evmTableHtml =
    config.includeEvmFinancials !== false
      ? `
      <section class="keep-together block-gap">
        <div class="section-bar">۱. تراز مالی پروژه بر مبنای مدیریت ارزش کسب‌شده (EVM)</div>
        <table class="official-table compact-table center-cells">
          <thead>
            <tr>
              <th>بودجه کل مصوب (BAC)</th>
              <th>ارزش برنامه‌ریزی‌شده (PV)</th>
              <th>ارزش کسب‌شده (EV)</th>
              <th>هزینه واقعی مصوب (AC)</th>
              <th>انحراف زمانی (SV)</th>
              <th>انحراف هزینه (CV)</th>
              <th>برآورد هزینه پایان (EAC)</th>
              <th>شاخص تکمیل (TCPI)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="mono strong">${formatFaCurrency(data.bac)}</td>
              <td class="mono">${formatFaCurrency(data.pv)}</td>
              <td class="mono strong">${formatFaCurrency(data.ev)}</td>
              <td class="mono">${formatFaCurrency(data.ac)}</td>
              <td class="mono">${evm.sv >= 0 ? '+' : ''}${formatFaCurrency(evm.sv)}</td>
              <td class="mono">${evm.cv >= 0 ? '+' : ''}${formatFaCurrency(evm.cv)}</td>
              <td class="mono strong">${evm.eac > 0 ? formatFaCurrency(evm.eac) : '---'}</td>
              <td class="mono">${evm.tcpi > 0 ? formatFaNumber(evm.tcpi, 2) : '---'}</td>
            </tr>
          </tbody>
        </table>
      </section>
    `
      : '';

  const periodicHistoryHtml =
    config.includePeriodicHistory !== false && data.comparisonItems.length > 0
      ? `
      <section class="block-gap">
        <div class="section-bar">۲. سوابق پایش و مقایسه دوره‌ای پیشرفت فیزیکی</div>
        <table class="official-table compact-table">
          <thead>
            <tr>
              <th style="width: 5%;">ردیف</th>
              <th style="width: 14%;">دوره پایش</th>
              <th style="width: 11%;">تاریخ مقطع</th>
              <th style="width: 26%; text-align: right;">عنوان دوره / برنامه</th>
              <th style="width: 9%;">برنامه‌ای</th>
              <th style="width: 9%;">واقعی</th>
              <th style="width: 9%;">انحراف</th>
              <th style="width: 7%;">SPI</th>
              <th style="width: 10%;">وضعیت دوره</th>
            </tr>
          </thead>
          <tbody>
            ${data.comparisonItems
              .map(
                (c, idx) => `
              <tr>
                <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                <td class="center-cell strong">${escapeHtml(c.periodLabel)}</td>
                <td class="num-cell">${escapeHtml(c.date)}</td>
                <td class="desc-cell">${escapeHtml(c.planTitle || 'برنامه دوره‌ای')}</td>
                <td class="num-cell">${formatFaNumber(c.plannedPercent, 2)}٪</td>
                <td class="num-cell strong">${formatFaNumber(c.actualPercent, 2)}٪</td>
                <td class="num-cell">${c.variance >= 0 ? '+' : ''}${formatFaNumber(c.variance, 2)}٪</td>
                <td class="num-cell strong">${formatFaNumber(c.spi, 2)}</td>
                <td class="center-cell status-text">${escapeHtml(getComparisonStatusLabel(c.status))}</td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table>
      </section>
    `
      : '';

  const wbsRows = data.scopedActivities;
  const wbsSectionHtml =
    config.includeWbsTable !== false
      ? `
      <section class="block-gap">
        <div class="section-bar">۳. فهرست ساختار شکست کار (WBS)، برنامه زمان‌بندی CPM و پیشرفت فعالیت‌ها</div>
        <table class="official-table compact-table">
          <thead>
            <tr>
              <th style="width: 4%;">ردیف</th>
              <th style="width: 9%;">کد WBS</th>
              <th style="text-align: right;">عنوان بسته کاری / فعالیت</th>
              <th style="width: 7%;">وزن (٪)</th>
              <th style="width: 9%;">شروع مصوب</th>
              <th style="width: 9%;">پایان مصوب</th>
              <th style="width: 7%;">مدت / TF</th>
              <th style="width: 8%;">برنامه‌ای</th>
              <th style="width: 8%;">واقعی</th>
              <th style="width: 8%;">انحراف</th>
              <th style="width: 10%;">وضعیت / مسیر</th>
            </tr>
          </thead>
          <tbody>
            ${
              wbsRows.length > 0
                ? wbsRows
                    .map((act, idx) => {
                      const plan = Number(act.plannedProgress || 0);
                      const actual = Number(act.actualProgress || 0);
                      const diff = Number((actual - plan).toFixed(2));
                      return `
                  <tr class="${act.isCriticalPath ? 'tinted-special-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="num-cell mono-code" dir="ltr">${escapeHtml(act.code || '---')}</td>
                    <td class="desc-cell">
                      <div class="strong">${escapeHtml(act.title)}</div>
                      ${act.disciplineTitle ? `<div class="row-subnote">رشته: ${escapeHtml(act.disciplineTitle)}</div>` : ''}
                    </td>
                    <td class="num-cell">${formatFaNumber(Number(act.weightPercent || 0), 2)}٪</td>
                    <td class="num-cell">${escapeHtml(act.baselineStartDate || '---')}</td>
                    <td class="num-cell">${escapeHtml(act.baselineEndDate || '---')}</td>
                    <td class="num-cell">${formatFaNumber(act.durationDays || 0)} روز<div class="row-subnote">TF: ${formatFaNumber(act.totalFloatDays ?? 0)}</div></td>
                    <td class="num-cell">${formatFaNumber(plan, 1)}٪</td>
                    <td class="num-cell strong">${formatFaNumber(actual, 1)}٪</td>
                    <td class="num-cell">${diff >= 0 ? '+' : ''}${formatFaNumber(diff, 1)}٪</td>
                    <td class="center-cell">
                      <span class="type-tag ${act.isCriticalPath ? 'type-deduction' : ''}">
                        ${escapeHtml(getActivityStatusLabel(act.status))}${act.isCriticalPath ? ' (بحرانی)' : ''}
                      </span>
                    </td>
                  </tr>
                `;
                    })
                    .join('')
                : `<tr><td colspan="11" class="empty-cell">فعالیتی با شرایط انتخاب‌شده یافت نشد.</td></tr>`
            }
          </tbody>
        </table>
      </section>
    `
      : '';

  const narrativeHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">۴. تحلیل مدیریتی و توصیه‌های کنترل پروژه</div>
      <div class="resolution-box">
        بر اساس محاسبات ارزش کسب‌شده با شاخص عملکرد زمانی SPI = ${formatFaNumber(evm.spi, 2)} و انحراف فیزیکی کل (${variancePercent >= 0 ? '+' : ''}${formatFaNumber(variancePercent, 2)}٪)، وضعیت زمان‌بندی و پیشرفت مالی پروژه (${escapeHtml(data.contractBadge)}) تحت نظارت دستگاه نظارت و کارفرما رصد شده است. در صورت بروز تاخیرات مجاز یا تغییرات ابلاغی مقادیر، مستندات مطابق شرایط عمومی پیمان (نشریه ۴۳۱۱) بررسی و در خط مبنا اعمال می‌گردد.
      </div>
    </section>
  `;

  return `${kpiHtml}${evmTableHtml}${periodicHistoryHtml}${wbsSectionHtml}${narrativeHtml}`;
};

const buildPeriodicComparisonHtml = (
  data: PlanningComputedWorkspace,
  config: PlanningReportConfig,
): string => {
  const item = data.targetComparison;
  if (!item) {
    return `<div class="empty-box">هیچ دوره پایش و مقایسه‌ای برای چاپ یافت نشد.</div>`;
  }

  const wfStatus = item.trackingRecord?.workflowStatus || item.planRecord?.workflowStatus;
  const wfLabel = wfStatus ? WorkflowService.getStatusLabel(wfStatus) : 'ثبت‌شده در سامانه';

  const summaryHtml = `
    <div class="meta-strip">
      <div class="meta-strip-cell"><strong>دوره ارزیابی:</strong> ${escapeHtml(item.periodLabel)}</div>
      <div class="meta-strip-cell"><strong>تاریخ مقطع پایش:</strong> <span class="num-inline">${escapeHtml(item.date)}</span></div>
      <div class="meta-strip-cell"><strong>عنوان برنامه دوره:</strong> ${escapeHtml(item.planTitle || 'برنامه دوره‌ای')}</div>
      <div class="meta-strip-cell"><strong>وضعیت انطباق زمانی:</strong> ${escapeHtml(getComparisonStatusLabel(item.status))}</div>
      <div class="meta-strip-cell"><strong>ساختار قرارداد:</strong> ${escapeHtml(data.contractBadge)}</div>
      <div class="meta-strip-cell"><strong>وضعیت گردش کار:</strong> ${escapeHtml(wfLabel)}</div>
    </div>

    <div class="kpi-grid-4">
      <div class="kpi-box">
        <div class="kpi-lbl">پیشرفت برنامه‌ای مصوب (Plan)</div>
        <div class="kpi-val">${formatFaNumber(item.plannedPercent, 2)}٪</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">پیشرفت واقعی محقق‌شده (Actual)</div>
        <div class="kpi-val">${formatFaNumber(item.actualPercent, 2)}٪</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">انحراف پیشرفت (Variance)</div>
        <div class="kpi-val">${item.variance >= 0 ? '+' : ''}${formatFaNumber(item.variance, 2)}٪</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">شاخص عملکرد زمانی (SPI)</div>
        <div class="kpi-val">${formatFaNumber(item.spi, 2)}</div>
      </div>
    </div>
  `;

  const wbsHtml =
    config.includeWbsTable !== false
      ? `
      <section class="block-gap">
        <div class="section-bar">۱. جدول وضعیت تفکیکی فعالیت‌های WBS در مقطع پایش</div>
        <table class="official-table compact-table">
          <thead>
            <tr>
              <th style="width: 4%;">ردیف</th>
              <th style="width: 9%;">کد WBS</th>
              <th style="text-align: right;">عنوان فعالیت</th>
              <th style="width: 7%;">وزن (٪)</th>
              <th style="width: 9%;">شروع مصوب</th>
              <th style="width: 9%;">پایان مصوب</th>
              <th style="width: 6%;">مدت</th>
              <th style="width: 8%;">برنامه‌ای</th>
              <th style="width: 8%;">واقعی</th>
              <th style="width: 8%;">انحراف</th>
              <th style="width: 10%;">وضعیت</th>
            </tr>
          </thead>
          <tbody>
            ${
              data.scopedActivities.length > 0
                ? data.scopedActivities
                    .map((act, idx) => {
                      const plan = Number(act.plannedProgress || 0);
                      const actual = Number(act.actualProgress || 0);
                      const diff = Number((actual - plan).toFixed(2));
                      return `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="num-cell mono-code" dir="ltr">${escapeHtml(act.code || '---')}</td>
                    <td class="desc-cell strong">${escapeHtml(act.title)}</td>
                    <td class="num-cell">${formatFaNumber(Number(act.weightPercent || 0), 2)}٪</td>
                    <td class="num-cell">${escapeHtml(act.baselineStartDate || '---')}</td>
                    <td class="num-cell">${escapeHtml(act.baselineEndDate || '---')}</td>
                    <td class="num-cell">${formatFaNumber(act.durationDays || 0)}</td>
                    <td class="num-cell">${formatFaNumber(plan, 1)}٪</td>
                    <td class="num-cell strong">${formatFaNumber(actual, 1)}٪</td>
                    <td class="num-cell">${diff >= 0 ? '+' : ''}${formatFaNumber(diff, 1)}٪</td>
                    <td class="center-cell status-text">${escapeHtml(getActivityStatusLabel(act.status))}</td>
                  </tr>
                `;
                    })
                    .join('')
                : `<tr><td colspan="11" class="empty-cell">فعالیتی ثبت نشده است.</td></tr>`
            }
          </tbody>
        </table>
      </section>
    `
      : '';

  const analysisNote =
    item.trackingRecord?.siteObservations ||
    item.planRecord?.revisionReason ||
    'در این دوره ارزیابی، پیشرفت فیزیکی واقعی فعالیت‌ها در مقایسه با برنامه مبنای مصوب پایش گردید و موارد نیازمند اقدام جبرانی جهت پیگیری ابلاغ شده است.';

  const notesHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">۲. تحلیل علل انحرافات، موانع اجرایی و تمهیدات جبرانی</div>
      <div class="resolution-box">${escapeHtml(analysisNote)}</div>
    </section>
  `;

  const historyEvents =
    item.trackingRecord?.workflowHistory || item.planRecord?.workflowHistory;
  const wfHtml = config.includeWorkflowHistory
    ? renderWorkflowTimelineTableHtml(historyEvents)
    : '';

  return `${summaryHtml}${wbsHtml}${notesHtml}${wfHtml}`;
};

const buildProgressReportHtml = (
  project: Project | undefined,
  data: PlanningComputedWorkspace,
  config: PlanningReportConfig,
): string => {
  const rep = data.targetProgressReport;
  if (!rep) {
    return `<div class="empty-box">هیچ گزارش پیشرفت دوره‌ای برای چاپ یافت نشد.</div>`;
  }
  const currency = project?.currency || 'ریال';
  const typeLabel =
    rep.reportType === 'REBASELINE'
      ? `لایه بازتنظیم خط مبنا (${rep.versionTag || 'Rebaseline'})`
      : 'گزارش رسمی پیشرفت فیزیکی و مالی دوره‌ای';

  const summaryHtml = `
    <div class="meta-strip">
      <div class="meta-strip-cell"><strong>شماره گزارش:</strong> <span class="num-inline mono-code">${escapeHtml(rep.reportNumber)}</span></div>
      <div class="meta-strip-cell"><strong>نوع سند:</strong> ${escapeHtml(typeLabel)}</div>
      <div class="meta-strip-cell"><strong>بازه دوره گزارش:</strong> <span class="num-inline">${escapeHtml(rep.periodStartDate)} الی ${escapeHtml(rep.periodEndDate)}</span></div>
      <div class="meta-strip-cell"><strong>عنوان گزارش:</strong> ${escapeHtml(rep.reportTitle)}</div>
      <div class="meta-strip-cell"><strong>وضعیت گردش کار:</strong> ${escapeHtml(WorkflowService.getStatusLabel(rep.status))}</div>
      <div class="meta-strip-cell"><strong>ساختار قرارداد:</strong> ${escapeHtml(data.contractBadge)}</div>
    </div>

    <div class="kpi-grid-4">
      <div class="kpi-box">
        <div class="kpi-lbl">پیشرفت فیزیکی برنامه‌ای</div>
        <div class="kpi-val">${formatFaNumber(rep.plannedPhysicalProgress, 2)}٪</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">پیشرفت فیزیکی واقعی</div>
        <div class="kpi-val">${formatFaNumber(rep.actualPhysicalProgress, 2)}٪</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">شاخص عملکرد زمانی (SPI)</div>
        <div class="kpi-val">${formatFaNumber(rep.spi, 2)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">شاخص عملکرد هزینه (CPI)</div>
        <div class="kpi-val">${rep.cpi > 0 ? formatFaNumber(rep.cpi, 2) : 'بدون کارکرد مصوب'}</div>
      </div>
    </div>

    <section class="keep-together block-gap">
      <div class="section-bar">۱. خلاصه مقادیر مالی و شاخص‌های ارزش کسب‌شده در دوره گزارش</div>
      <table class="official-table compact-table center-cells">
        <thead>
          <tr>
            <th>پیشرفت مالی برنامه‌ای</th>
            <th>پیشرفت مالی واقعی</th>
            <th>ارزش برنامه‌ریزی‌شده PV (${escapeHtml(currency)})</th>
            <th>ارزش کسب‌شده EV (${escapeHtml(currency)})</th>
            <th>هزینه واقعی مصوب AC (${escapeHtml(currency)})</th>
            <th>انحراف زمانی (SV)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="mono">${formatFaNumber(rep.plannedFinancialProgress || rep.plannedPhysicalProgress, 2)}٪</td>
            <td class="mono strong">${formatFaNumber(rep.actualFinancialProgress || 0, 2)}٪</td>
            <td class="mono">${formatFaCurrency(rep.pv || 0)}</td>
            <td class="mono strong">${formatFaCurrency(rep.ev || 0)}</td>
            <td class="mono">${formatFaCurrency(rep.ac || 0)}</td>
            <td class="mono">${(rep.ev - rep.pv) >= 0 ? '+' : ''}${formatFaCurrency((rep.ev || 0) - (rep.pv || 0))}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="keep-together block-gap">
      <div class="section-bar">۲. شرح عملیات اجراشده و ارزیابی پیشرفت دوره</div>
      <div class="resolution-box">${escapeHtml(rep.description || 'شرح تفصیلی پیشرفت دوره توسط تنظیم‌کننده ثبت نگردیده است.')}</div>
    </section>

    <section class="keep-together block-gap">
      <div class="section-bar">۳. خلاصه تاخیرات، گلوگاه‌های اجرایی و اقدامات اصلاحی پیشنهادی</div>
      <table class="official-table">
        <tbody>
          <tr>
            <th style="width: 24%; text-align: right;">خلاصه تاخیرات و موانع دوره</th>
            <td class="desc-cell">${escapeHtml(rep.delaysSummary || 'تاخیر یا مانع خاصی در این دوره گزارش نشده است.')}</td>
          </tr>
          <tr>
            <th style="width: 24%; text-align: right;">اقدامات اصلاحی و جبرانی</th>
            <td class="desc-cell">${escapeHtml(rep.correctiveActions || 'ادامه رصد و کنترل مستمر طبق برنامه مصوب.')}</td>
          </tr>
        </tbody>
      </table>
    </section>
  `;

  const proposedTable =
    rep.reportType === 'REBASELINE' && Array.isArray(rep.proposedActivities) && rep.proposedActivities.length > 0
      ? `
      <section class="block-gap">
        <div class="section-bar">۴. جدول فعالیت‌های پیشنهادی بازتنظیم خط مبنا (Re-baseline)</div>
        <table class="official-table compact-table">
          <thead>
            <tr>
              <th style="width: 5%;">ردیف</th>
              <th style="width: 11%;">کد WBS</th>
              <th style="text-align: right;">عنوان فعالیت</th>
              <th style="width: 10%;">وزن (٪)</th>
              <th style="width: 13%;">شروع پیشنهادی</th>
              <th style="width: 13%;">پایان پیشنهادی</th>
              <th style="width: 10%;">مدت (روز)</th>
            </tr>
          </thead>
          <tbody>
            ${rep.proposedActivities
              .filter(Boolean)
              .map(
                (act, idx) => `
              <tr>
                <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                <td class="num-cell mono-code" dir="ltr">${escapeHtml(act.code)}</td>
                <td class="desc-cell strong">${escapeHtml(act.title)}</td>
                <td class="num-cell">${formatFaNumber(act.weightPercent || 0, 2)}٪</td>
                <td class="num-cell">${escapeHtml(act.baselineStartDate)}</td>
                <td class="num-cell">${escapeHtml(act.baselineEndDate)}</td>
                <td class="num-cell">${formatFaNumber(act.durationDays || 0)}</td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table>
      </section>
    `
      : '';

  const wfHtml = config.includeWorkflowHistory
    ? renderWorkflowTimelineTableHtml(rep.workflowHistory)
    : '';

  return `${summaryHtml}${proposedTable}${wfHtml}`;
};

const buildDelayLogsRegisterHtml = (data: PlanningComputedWorkspace): string => {
  const logs = data.scopedDelayLogs;
  const totalDays = logs.reduce((s, d) => s + (Number(d.delayDays) || 0), 0);
  const employerCount = logs.filter((d) => d.category === 'EMPLOYER_DELAY' || d.category === 'FINANCIAL').length;
  const siteCount = logs.length - employerCount;

  const summaryHtml = `
    <div class="kpi-grid-4">
      <div class="kpi-box">
        <div class="kpi-lbl">تعداد کل انحرافات ثبت‌شده</div>
        <div class="kpi-val">${formatFaNumber(logs.length)} مورد</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">مجموع روزهای تاخیر ثبت‌شده</div>
        <div class="kpi-val">${formatFaNumber(totalDays)} روز</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">موانع کارفرمایی / مالی</div>
        <div class="kpi-val">${formatFaNumber(employerCount)} مورد</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">موانع فنی / اجرایی / جوی</div>
        <div class="kpi-val">${formatFaNumber(siteCount)} مورد</div>
      </div>
    </div>
  `;

  const rowsHtml =
    logs.length > 0
      ? logs
          .map(
            (d, idx) => `
        <tr>
          <td class="num-cell">${formatFaNumber(idx + 1)}</td>
          <td class="num-cell">${escapeHtml(d.date)}</td>
          <td class="num-cell mono-code" dir="ltr">${escapeHtml(d.activityCode || '---')}</td>
          <td class="desc-cell strong">${escapeHtml(d.activityTitle || '---')}</td>
          <td class="center-cell">${escapeHtml(getDelayLogCategoryLabel(d.category))}</td>
          <td class="num-cell strong">${formatFaNumber(Number(d.delayDays || 0))} روز</td>
          <td class="desc-cell">${escapeHtml(d.rootCause || '---')}</td>
          <td class="desc-cell">${escapeHtml(d.impactAnalysis || '---')}</td>
          <td class="desc-cell">${escapeHtml(d.correctiveAction || '---')}</td>
        </tr>
      `,
          )
          .join('')
      : `<tr><td colspan="9" class="empty-cell">هیچ مورد انحراف یا تاخیری در سطح WBS ثبت نشده است.</td></tr>`;

  return `
    ${summaryHtml}
    <section class="block-gap">
      <div class="section-bar">دفتر ثبت انحرافات زمانی و اقدامات اصلاحی بسته‌های کاری (WBS)</div>
      <table class="official-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="width: 9%;">تاریخ</th>
            <th style="width: 8%;">کد WBS</th>
            <th style="width: 15%; text-align: right;">عنوان فعالیت</th>
            <th style="width: 13%;">دسته‌بندی</th>
            <th style="width: 7%;">تاخیر</th>
            <th style="width: 15%; text-align: right;">علت ریشه‌ای</th>
            <th style="width: 14%; text-align: right;">تحلیل اثرات</th>
            <th style="width: 15%; text-align: right;">اقدام اصلاحی</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        ${
          logs.length > 0
            ? `<tfoot><tr class="totals-row"><td colspan="5" style="text-align: left;">جمع کل روزهای تاخیر ثبت‌شده:</td><td class="num-cell">${formatFaNumber(totalDays)} روز</td><td colspan="3"></td></tr></tfoot>`
            : ''
        }
      </table>
    </section>
  `;
};

const buildSingleDelayClaimHtml = (
  data: PlanningComputedWorkspace,
  config: PlanningReportConfig,
): string => {
  const claim = data.targetDelayClaim;
  if (!claim) {
    return `<div class="empty-box">هیچ لایحه تاخیراتی برای چاپ یافت نشد.</div>`;
  }

  const metaStrip = `
    <div class="meta-strip">
      <div class="meta-strip-cell"><strong>شماره لایحه EOT:</strong> <span class="num-inline mono-code">${escapeHtml(claim.claimNumber)}</span></div>
      <div class="meta-strip-cell"><strong>تاریخ صدور:</strong> <span class="num-inline">${escapeHtml(claim.claimDate)}</span></div>
      <div class="meta-strip-cell"><strong>وضعیت پرونده:</strong> ${escapeHtml(WorkflowService.getStatusLabel(claim.status))}</div>
      <div class="meta-strip-cell"><strong>بازه وقوع تاخیرات:</strong> <span class="num-inline">${escapeHtml(claim.targetPeriodStart)} الی ${escapeHtml(claim.targetPeriodEnd)}</span></div>
      <div class="meta-strip-cell"><strong>تاریخ پایان پیشنهادی:</strong> <span class="num-inline">${escapeHtml(claim.requestedNewEndDate || '---')}</span></div>
      <div class="meta-strip-cell"><strong>تعداد رویدادهای مستند:</strong> <span class="num-inline">${formatFaNumber((claim.items || []).length)} فقره</span></div>
    </div>

    <div class="kpi-grid-4">
      <div class="kpi-box">
        <div class="kpi-lbl">مجموع ناخالص تاخیرات</div>
        <div class="kpi-val">${formatFaNumber(claim.totalGrossDays || 0)} روز</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">کسر همپوشانی بازه‌ها</div>
        <div class="kpi-val">-${formatFaNumber(claim.totalOverlapDays || 0)} روز</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">خالص تمدید مجاز درخواستی (Net EOT)</div>
        <div class="kpi-val">${formatFaNumber(claim.totalNetJustifiedDays || 0)} روز تقویمی</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">تاخیرات غیرمجاز (در صورت وجود)</div>
        <div class="kpi-val">${formatFaNumber(claim.totalUnjustifiedDays || 0)} روز</div>
      </div>
    </div>
  `;

  const introHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. مقدمه و مبانی حقوقی و بخشنامه‌ای لایحه</div>
      <div class="resolution-box">${escapeHtml(claim.introduction || 'بر اساس مستندات کارگاهی و مکاتبات ابلاغی پروژه، دلایل وقوع تاخیرات خارج از قصور پیمانکار به شرح زیر تقدیم می‌گردد.')}</div>
    </section>
  `;

  const itemsRows = (Array.isArray(claim.items) ? claim.items : [])
    .filter(Boolean)
    .map(
      (it, idx) => `
    <tr>
      <td class="num-cell">${formatFaNumber(idx + 1)}</td>
      <td class="desc-cell">
        <div class="strong">${escapeHtml(it.title)}</div>
        ${it.rootCause ? `<div class="row-subnote">علت ریشه‌ای: ${escapeHtml(it.rootCause)}</div>` : ''}
      </td>
      <td class="desc-cell">${escapeHtml(getDelayClaimCategoryLabel(it.category))}</td>
      <td class="num-cell">${escapeHtml(it.startDate)} الی ${escapeHtml(it.endDate)}</td>
      <td class="num-cell">${formatFaNumber(it.grossDays || 0)} روز</td>
      <td class="num-cell strong">${formatFaNumber(it.claimedDays || 0)} روز</td>
      <td class="desc-cell">${escapeHtml(it.contractClauseRef || '---')}</td>
    </tr>
  `,
    )
    .join('');

  const itemsTable = `
    <section class="block-gap">
      <div class="section-bar">۲. جدول تفکیکی رویدادها، موانع اجرایی و تاخیرات مستند حادث‌شده</div>
      <table class="official-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="width: 26%; text-align: right;">عنوان رویداد / مانع کارگاهی</th>
            <th style="width: 18%; text-align: right;">دسته‌بندی</th>
            <th style="width: 16%;">بازه زمانی</th>
            <th style="width: 9%;">روز ناخالص</th>
            <th style="width: 9%;">روز ادعایی</th>
            <th style="width: 18%; text-align: right;">مستند / ماده قانونی</th>
          </tr>
        </thead>
        <tbody>
          ${itemsRows || `<tr><td colspan="7" class="empty-cell">ردیفی در این لایحه ثبت نشده است.</td></tr>`}
        </tbody>
        <tfoot>
          <tr class="totals-row">
            <td colspan="4" style="text-align: left;">جمع کل ناخالص / کسر همپوشانی / خالص تمدید مجاز درخواستی (Net EOT):</td>
            <td class="num-cell">${formatFaNumber(claim.totalGrossDays || 0)} روز</td>
            <td class="num-cell">${formatFaNumber(claim.totalNetJustifiedDays || 0)} روز خالص</td>
            <td class="center-cell">همپوشانی: -${formatFaNumber(claim.totalOverlapDays || 0)} روز</td>
          </tr>
        </tfoot>
      </table>
    </section>
  `;

  const conclusionHtml = claim.conclusion
    ? `
      <section class="keep-together block-gap">
        <div class="section-bar">۳. جمع‌بندی، نتیجه‌گیری و درخواست تمدید مدت پیمان</div>
        <div class="resolution-box">${escapeHtml(claim.conclusion)}</div>
      </section>
    `
    : '';

  const wfHtml = config.includeWorkflowHistory
    ? renderWorkflowTimelineTableHtml(claim.workflowHistory)
    : '';

  return `${metaStrip}${introHtml}${itemsTable}${conclusionHtml}${wfHtml}`;
};

const buildSingleLossClaimHtml = (
  project: Project | undefined,
  data: PlanningComputedWorkspace,
  config: PlanningReportConfig,
): string => {
  const claim = data.targetLossClaim;
  if (!claim) {
    return `<div class="empty-box">هیچ لایحه ضرر و زیانی برای چاپ یافت نشد.</div>`;
  }

  const currency = project?.currency || 'ریال';
  const totalClaimed = Number(claim.totalClaimedAmount || 0);
  const totalConsultant = Number(claim.totalConsultantApprovedAmount ?? totalClaimed);
  const totalEmployer = Number(claim.totalEmployerApprovedAmount ?? totalConsultant);

  const metaStrip = `
    <div class="meta-strip">
      <div class="meta-strip-cell"><strong>شماره لایحه خسارت:</strong> <span class="num-inline mono-code">${escapeHtml(claim.claimNumber)}</span></div>
      <div class="meta-strip-cell"><strong>تاریخ صدور:</strong> <span class="num-inline">${escapeHtml(claim.claimDate)}</span></div>
      <div class="meta-strip-cell"><strong>دوره مالی لایحه:</strong> ${escapeHtml(claim.periodTitle || '---')}</div>
      <div class="meta-strip-cell"><strong>بازه زمانی ادعا:</strong> <span class="num-inline">${escapeHtml(claim.targetPeriodStart)} الی ${escapeHtml(claim.targetPeriodEnd)}</span></div>
      <div class="meta-strip-cell"><strong>وضعیت سند:</strong> ${escapeHtml(WorkflowService.getStatusLabel(claim.status))}</div>
      <div class="meta-strip-cell"><strong>تعداد اقلام خسارت:</strong> <span class="num-inline">${formatFaNumber((claim.items || []).length)} ردیف</span></div>
    </div>

    <div class="kpi-grid-4">
      <div class="kpi-box">
        <div class="kpi-lbl">جمع کل ادعای پیمانکار (${escapeHtml(currency)})</div>
        <div class="kpi-val">${formatFaCurrency(totalClaimed)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">مبلغ تایید مهندس مشاور (${escapeHtml(currency)})</div>
        <div class="kpi-val">${formatFaCurrency(totalConsultant)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">مبلغ مصوب کارفرما (${escapeHtml(currency)})</div>
        <div class="kpi-val">${formatFaCurrency(totalEmployer)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">نسبت تایید به ادعا</div>
        <div class="kpi-val">${totalClaimed > 0 ? `${formatFaNumber((totalEmployer / totalClaimed) * 100, 1)}٪` : '---'}</div>
      </div>
    </div>
  `;

  const introHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. مقدمه و مبانی قانونی و بخشنامه‌ای لایحه ضرر و زیان</div>
      <div class="resolution-box">
        ${escapeHtml(claim.introduction || 'بر اساس مستندات موجود و سوابق کارگاهی منضم به این لایحه، خسارات مالی وارده به شرح تفصیلی زیر محاسبه و جهت رسیدگی ایفاد می‌گردد.')}${
    claim.legalBasisSummary ? `\n\nمبانی استنادی: ${escapeHtml(claim.legalBasisSummary)}` : ''
  }
      </div>
    </section>
  `;

  const itemRows = (Array.isArray(claim.items) ? claim.items : [])
    .filter(Boolean)
    .map((it, idx) => {
      const itClaimed = Number(it.totalClaimedAmount || 0);
      const itCons = Number(it.consultantApprovedAmount ?? itClaimed);
      const itEmp = Number(it.employerApprovedAmount ?? itCons);
      return `
      <tr>
        <td class="num-cell">${formatFaNumber(idx + 1)}</td>
        <td class="desc-cell">
          <div class="strong">${escapeHtml(it.title)}</div>
          ${it.description ? `<div class="row-subnote">${escapeHtml(it.description)}</div>` : ''}
          ${it.rootCause ? `<div class="row-subnote">علت ریشه‌ای: ${escapeHtml(it.rootCause)}</div>` : ''}
        </td>
        <td class="desc-cell">${escapeHtml(getLossClaimCategoryLabel(it.category))}</td>
        <td class="desc-cell">${escapeHtml(it.contractClauseRef || '---')}</td>
        <td class="num-cell">${formatFaNumber(it.quantity || 0)} ${escapeHtml(it.unit || '')}</td>
        <td class="num-cell">${formatFaCurrency(it.unitRate || 0)}</td>
        <td class="num-cell strong">${formatFaCurrency(itClaimed)}</td>
        <td class="num-cell strong">${formatFaCurrency(itCons)}</td>
        <td class="num-cell strong">${formatFaCurrency(itEmp)}</td>
      </tr>
    `;
    })
    .join('');

  const itemsTable = `
    <section class="block-gap">
      <div class="section-bar">۲. جدول تفکیکی اقلام خسارت مالی و تراز رسیدگی سه‌جانبه</div>
      <table class="official-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="width: 22%; text-align: right;">شرح رویداد و قلم ادعا</th>
            <th style="width: 14%; text-align: right;">سرفصل خسارت</th>
            <th style="width: 13%; text-align: right;">استناد قانونی</th>
            <th style="width: 9%;">مقدار / کارکرد</th>
            <th style="width: 10%;">نرخ واحد</th>
            <th style="width: 9%;">ادعای پیمانکار</th>
            <th style="width: 9%;">تایید مشاور</th>
            <th style="width: 10%;">تصویب کارفرما</th>
          </tr>
        </thead>
        <tbody>
          ${itemRows || `<tr><td colspan="9" class="empty-cell">هیچ ردیف ادعایی در این لایحه ثبت نشده است.</td></tr>`}
        </tbody>
        <tfoot>
          <tr class="totals-row">
            <td colspan="6" style="text-align: left;">جمع کل مبالغ لایحه ضرر و زیان (${escapeHtml(currency)}):</td>
            <td class="num-cell">${formatFaCurrency(totalClaimed)}</td>
            <td class="num-cell">${formatFaCurrency(totalConsultant)}</td>
            <td class="num-cell">${formatFaCurrency(totalEmployer)}</td>
          </tr>
        </tfoot>
      </table>
    </section>
  `;

  const conclusionHtml = claim.conclusion
    ? `
      <section class="keep-together block-gap">
        <div class="section-bar">۳. جمع‌بندی و نتیجه‌گیری نهایی</div>
        <div class="resolution-box">${escapeHtml(claim.conclusion)}</div>
      </section>
    `
    : '';

  const wfHtml = config.includeWorkflowHistory
    ? renderWorkflowTimelineTableHtml(claim.workflowHistory)
    : '';

  return `${metaStrip}${introHtml}${itemsTable}${conclusionHtml}${wfHtml}`;
};

const buildCriticalPathFloatHtml = (
  data: PlanningComputedWorkspace,
): string => {
  const rows = [...data.scopedActivities]
    .filter((a) => !a.isSummaryTask)
    .sort((a, b) => Number(a.totalFloatDays ?? 9999) - Number(b.totalFloatDays ?? 9999));

  const criticalCount = rows.filter((a) => a.isCriticalPath).length;
  const nearCriticalCount = rows.filter(
    (a) => !a.isCriticalPath && Number(a.totalFloatDays ?? 0) > 0 && Number(a.totalFloatDays ?? 0) <= 10,
  ).length;
  const maxFloat = rows.reduce((m, a) => Math.max(m, Number(a.totalFloatDays ?? 0)), 0);

  const kpiHtml = `
    <div class="kpi-grid-4">
      <div class="kpi-box">
        <div class="kpi-lbl">تعداد گره‌های اجرایی شبکه</div>
        <div class="kpi-val">${formatFaNumber(rows.length)} فعالیت</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">فعالیت‌های مسیر بحرانی (TF ≤ ۰)</div>
        <div class="kpi-val">${formatFaNumber(criticalCount)} فعالیت</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">فعالیت‌های نزدیک به بحرانی (۱ تا ۱۰ روز)</div>
        <div class="kpi-val">${formatFaNumber(nearCriticalCount)} فعالیت</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">بیشینه شناوری کل شبکه</div>
        <div class="kpi-val">${formatFaNumber(maxFloat)} روز</div>
      </div>
    </div>
  `;

  const bodyRows = rows
    .map((act, idx) => {
      const tf = Number(act.totalFloatDays ?? 0);
      const ff = Number(act.freeFloatDays ?? 0);
      const clsLabel = act.isCriticalPath
        ? 'بحرانی (Critical)'
        : tf > 0 && tf <= 10
          ? 'نزدیک بحرانی (Near-Critical)'
          : 'غیربحرانی (دارای شناوری)';
      return `
        <tr class="${act.isCriticalPath ? 'tinted-special-row' : ''}">
          <td class="num-cell">${formatFaNumber(idx + 1)}</td>
          <td class="num-cell mono-code" dir="ltr">${escapeHtml(act.code || '---')}</td>
          <td class="desc-cell">
            <div class="strong">${escapeHtml(act.title)}</div>
            ${act.predecessorCodes ? `<div class="row-subnote">پیش‌نیاز: ${escapeHtml(act.predecessorCodes)}</div>` : ''}
          </td>
          <td class="num-cell">${formatFaNumber(act.durationDays || 1)} روز</td>
          <td class="num-cell">${escapeHtml(act.earlyStartDate || act.baselineStartDate || '---')}</td>
          <td class="num-cell">${escapeHtml(act.earlyFinishDate || act.baselineEndDate || '---')}</td>
          <td class="num-cell">${escapeHtml(act.lateStartDate || act.baselineStartDate || '---')}</td>
          <td class="num-cell">${escapeHtml(act.lateFinishDate || act.baselineEndDate || '---')}</td>
          <td class="num-cell strong">${formatFaNumber(tf)} روز</td>
          <td class="num-cell">${formatFaNumber(ff)} روز</td>
          <td class="center-cell status-text">${escapeHtml(clsLabel)}</td>
        </tr>
      `;
    })
    .join('');

  return `
    ${kpiHtml}
    <section class="block-gap">
      <div class="section-bar">تحلیل شبکه CPM، تاریخ‌های زودترین و دیرترین و رتبه‌بندی شناوری کل (Total Float)</div>
      <table class="official-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="width: 8%;">کد WBS</th>
            <th style="text-align: right;">شرح فعالیت / پیش‌نیاز</th>
            <th style="width: 7%;">مدت</th>
            <th style="width: 9%;">زودترین شروع (ES)</th>
            <th style="width: 9%;">زودترین پایان (EF)</th>
            <th style="width: 9%;">دیرترین شروع (LS)</th>
            <th style="width: 9%;">دیرترین پایان (LF)</th>
            <th style="width: 8%;">شناوری کل (TF)</th>
            <th style="width: 8%;">شناوری آزاد (FF)</th>
            <th style="width: 11%;">سطح بحرانیت</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRows || `<tr><td colspan="11" class="empty-cell">فعالیتی برای تحلیل مسیر بحرانی یافت نشد.</td></tr>`}
        </tbody>
      </table>
    </section>
  `;
};

const buildForecastingTrendHtml = (
  project: Project | undefined,
  data: PlanningComputedWorkspace,
): string => {
  const currency = project?.currency || 'ریال';
  const f = data.evmForecast;
  const eacStd = f?.eacStandard ?? (data.evm.cpi > 0 ? Math.round(data.bac / data.evm.cpi) : data.bac);
  const cr = data.evm.spi * (data.evm.cpi || 1);
  const eacCr = f?.eacCriticalRatio ?? (cr > 0 ? Math.round(data.ac + (data.bac - data.ev) / cr) : data.bac);
  const eacRev = f?.eacRevised ?? Math.round(data.ac + Math.max(0, data.bac - data.ev));
  const vacStd = data.bac - eacStd;
  const forecastDate = f?.forecastEndDate || data.effectiveEndDate;
  const schedVarDays = f?.scheduleVarianceDays ?? 0;

  const kpiHtml = `
    <div class="kpi-grid-4">
      <div class="kpi-box">
        <div class="kpi-lbl">تاریخ پایان مجاز پیمان</div>
        <div class="kpi-val">${escapeHtml(data.effectiveEndDate)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">تاریخ پیش‌بینی اتمام (EAC Time)</div>
        <div class="kpi-val">${escapeHtml(forecastDate)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">برآورد انحراف زمانی پایان کار</div>
        <div class="kpi-val">${schedVarDays >= 0 ? '+' : ''}${formatFaNumber(schedVarDays)} روز</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">شاخص عملکرد مورد نیاز تا پایان (TCPI)</div>
        <div class="kpi-val">${formatFaNumber(f?.tcpi ?? data.evm.tcpi, 2)}</div>
      </div>
    </div>
  `;

  const scenariosTable = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. ماتریس سناریوهای پیش‌بینی هزینه در پایان پیمان (${escapeHtml(currency)})</div>
      <table class="official-table compact-table center-cells">
        <thead>
          <tr>
            <th>روش پیش‌بینی (EAC Formula)</th>
            <th>بودجه مصوب (BAC)</th>
            <th>هزینه واقعی تجمعی (AC)</th>
            <th>برآورد کل در اتمام (EAC)</th>
            <th>هزینه باقیمانده (ETC)</th>
            <th>انحراف بودجه اتمام (VAC)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="desc-cell strong">۱) سناریوی استاندارد بهره‌وری هزینه (BAC / CPI)</td>
            <td class="mono">${formatFaCurrency(data.bac)}</td>
            <td class="mono">${formatFaCurrency(data.ac)}</td>
            <td class="mono strong">${formatFaCurrency(eacStd)}</td>
            <td class="mono">${formatFaCurrency(Math.max(0, eacStd - data.ac))}</td>
            <td class="mono">${vacStd >= 0 ? '+' : ''}${formatFaCurrency(vacStd)}</td>
          </tr>
          <tr>
            <td class="desc-cell strong">۲) سناریوی ترکیبی زمان و هزینه (AC + (BAC - EV) / (SPI × CPI))</td>
            <td class="mono">${formatFaCurrency(data.bac)}</td>
            <td class="mono">${formatFaCurrency(data.ac)}</td>
            <td class="mono strong">${formatFaCurrency(eacCr)}</td>
            <td class="mono">${formatFaCurrency(Math.max(0, eacCr - data.ac))}</td>
            <td class="mono">${data.bac - eacCr >= 0 ? '+' : ''}${formatFaCurrency(data.bac - eacCr)}</td>
          </tr>
          <tr>
            <td class="desc-cell strong">۳) سناریوی اصلاح روند از امروز (AC + (BAC - EV))</td>
            <td class="mono">${formatFaCurrency(data.bac)}</td>
            <td class="mono">${formatFaCurrency(data.ac)}</td>
            <td class="mono strong">${formatFaCurrency(eacRev)}</td>
            <td class="mono">${formatFaCurrency(Math.max(0, eacRev - data.ac))}</td>
            <td class="mono">${data.bac - eacRev >= 0 ? '+' : ''}${formatFaCurrency(data.bac - eacRev)}</td>
          </tr>
        </tbody>
      </table>
    </section>
  `;

  const trendRows = data.progressReports
    .map((rep, idx) => `
      <tr>
        <td class="num-cell">${formatFaNumber(idx + 1)}</td>
        <td class="num-cell mono-code" dir="ltr">${escapeHtml(rep.reportNumber)}</td>
        <td class="num-cell">${escapeHtml(rep.periodEndDate)}</td>
        <td class="desc-cell">${escapeHtml(rep.reportTitle)}</td>
        <td class="num-cell">${formatFaNumber(rep.plannedPhysicalProgress, 1)}٪</td>
        <td class="num-cell strong">${formatFaNumber(rep.actualPhysicalProgress, 1)}٪</td>
        <td class="num-cell strong">${formatFaNumber(rep.spi, 2)}</td>
        <td class="num-cell strong">${formatFaNumber(rep.cpi, 2)}</td>
      </tr>
    `)
    .join('');

  const trendTable = `
    <section class="block-gap">
      <div class="section-bar">۲. روند تاریخی شاخص‌های SPI و CPI در مقاطع پایش پروژه</div>
      <table class="official-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 12%;">شماره مقطع</th>
            <th style="width: 11%;">تاریخ مبنا</th>
            <th style="text-align: right;">عنوان گزارش مقطع</th>
            <th style="width: 10%;">برنامه (٪)</th>
            <th style="width: 10%;">واقعی (٪)</th>
            <th style="width: 9%;">SPI</th>
            <th style="width: 9%;">CPI</th>
          </tr>
        </thead>
        <tbody>
          ${trendRows || `<tr><td colspan="8" class="empty-cell">هنوز گزارش مقطعی برای رسم روند تاریخی ثبت نشده است.</td></tr>`}
        </tbody>
      </table>
    </section>
  `;

  return `${kpiHtml}${scenariosTable}${trendTable}`;
};

const buildAsPlannedVsBuiltHtml = (
  data: PlanningComputedWorkspace,
): string => {
  const rows = data.asPlannedVsAsBuiltRows;
  const delayedCount = rows.filter((r) => r.varianceDays > 0).length;
  const aheadOrOnTimeCount = rows.filter((r) => r.varianceDays <= 0).length;
  const maxSlip = rows.reduce((m, r) => Math.max(m, r.varianceDays), 0);

  const kpiHtml = `
    <div class="kpi-grid-4">
      <div class="kpi-box">
        <div class="kpi-lbl">کل فعالیت‌های مقایسه‌شده</div>
        <div class="kpi-val">${formatFaNumber(rows.length)} ردیف</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">فعالیت‌های منطبق یا پیشرو</div>
        <div class="kpi-val">${formatFaNumber(aheadOrOnTimeCount)} ردیف</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">فعالیت‌های دارای لغزش پایان</div>
        <div class="kpi-val">${formatFaNumber(delayedCount)} ردیف</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-lbl">بیشینه انحراف زمانی فعالیت</div>
        <div class="kpi-val">${maxSlip >= 0 ? '+' : ''}${formatFaNumber(maxSlip)} روز</div>
      </div>
    </div>
  `;

  const bodyRows = rows
    .map((r, idx) => `
      <tr class="${r.isCriticalPath ? 'tinted-special-row' : ''}">
        <td class="num-cell">${formatFaNumber(idx + 1)}</td>
        <td class="num-cell mono-code" dir="ltr">${escapeHtml(r.code)}</td>
        <td class="desc-cell">
          <div class="strong">${escapeHtml(r.title)}</div>
          ${r.isCriticalPath ? `<div class="row-subnote">قرار گرفته در مسیر بحرانی</div>` : ''}
        </td>
        <td class="num-cell">${escapeHtml(r.baselineStart)} تا ${escapeHtml(r.baselineEnd)}</td>
        <td class="num-cell">${formatFaNumber(r.baselineDurationDays)} روز</td>
        <td class="num-cell">${escapeHtml(r.actualOrForecastStart)} تا ${escapeHtml(r.actualOrForecastEnd)}</td>
        <td class="num-cell">${formatFaNumber(r.actualDurationDays)} روز</td>
        <td class="num-cell strong">${r.varianceDays > 0 ? `+${formatFaNumber(r.varianceDays)} روز تاخیر` : `${formatFaNumber(r.varianceDays)} روز`}</td>
        <td class="num-cell">${formatFaNumber(r.totalFloatDays)} روز</td>
        <td class="num-cell strong">${formatFaNumber(r.actualProgress, 1)}٪</td>
      </tr>
    `)
    .join('');

  return `
    ${kpiHtml}
    <section class="block-gap">
      <div class="section-bar">جدول تطبیقی برنامه مبنا با عملکرد واقعی (As-Planned vs. As-Built Schedule Analysis)</div>
      <table class="official-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="width: 8%;">کد</th>
            <th style="text-align: right;">عنوان فعالیت</th>
            <th style="width: 15%;">بازه برنامه مبنا</th>
            <th style="width: 7%;">مدت مبنا</th>
            <th style="width: 15%;">بازه واقعی / پیش‌بینی</th>
            <th style="width: 7%;">مدت واقعی</th>
            <th style="width: 10%;">انحراف زمانی</th>
            <th style="width: 7%;">شناوری</th>
            <th style="width: 7%;">پیشرفت</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRows || `<tr><td colspan="10" class="empty-cell">فعالیتی برای مقایسه یافت نشد.</td></tr>`}
        </tbody>
      </table>
    </section>
  `;
};

// --- MAIN REPORT PARTS ASSEMBLER ---

export const buildOfficialPlanningReportParts = (
  project: Project | undefined,
  data: PlanningComputedWorkspace,
  config: PlanningReportConfig,
): OfficialEstimateReportParts => {
  const safeContractCode = String(project?.contractNumber || project?.id || '001').replace(/\s+/g, '-');
  const scopeBase =
    config.scopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
      ? config.activeFiltersSummary
      : 'کل پروژه و فعالیت‌های مجاز';
  const workflowText =
    config.workflowFilter === 'APPROVED_ONLY'
      ? 'فقط موارد تایید نهایی'
      : config.workflowFilter === 'OPEN_PENDING_ONLY'
        ? 'فقط موارد جاری / باز'
        : 'همه وضعیت‌ها';

  let reportTitle = '';
  let subTitle = '';
  let docCode = '';
  let scopeText = `${scopeBase} (${workflowText})`;
  let innerSectionsHtml = '';

  if (config.kind === 'PERIODIC_COMPARISON') {
    const pLabel = data.targetComparison?.periodLabel || 'دوره جاری';
    const pDate = data.targetComparison?.date || data.todayShamsi;
    reportTitle = 'گزارش رسمی مقایسه دوره‌ای برنامه زمان‌بندی و پیشرفت فیزیکی (Plan vs. Actual)';
    subTitle = `${data.contractBadge} — ${pLabel} (مقطع ${pDate})`;
    docCode = `PMIS-PLN-PER-${safeContractCode}`;
    scopeText = `مقطع ${pLabel} (${pDate})`;
    innerSectionsHtml = buildPeriodicComparisonHtml(data, config);
  } else if (config.kind === 'PROGRESS_REPORT') {
    const rNo = String(data.targetProgressReport?.reportNumber || '001');
    reportTitle = 'گزارش رسمی پیشرفت فیزیکی، مالی و ارزش کسب‌شده دوره';
    subTitle = `${data.contractBadge} — شماره گزارش: ${rNo}`;
    docCode = `PMIS-PLN-REP-${rNo.replace(/\s+/g, '-')}`;
    scopeText = `گزارش شماره ${rNo} (${workflowText})`;
    innerSectionsHtml = buildProgressReportHtml(project, data, config);
  } else if (config.kind === 'DELAY_LOGS_REGISTER') {
    reportTitle = 'دفتر ثبت جامع انحرافات زمانی و اقدامات اصلاحی WBS';
    subTitle = `${data.contractBadge} — تاریخ تهیه: ${data.todayShamsi}`;
    docCode = `PMIS-PLN-DLOG-${safeContractCode}`;
    scopeText = scopeBase;
    innerSectionsHtml = buildDelayLogsRegisterHtml(data);
  } else if (config.kind === 'SINGLE_DELAY_CLAIM') {
    const cNo = String(data.targetDelayClaim?.claimNumber || 'EOT-01');
    reportTitle = 'لایحه رسمی ادعای تمدید مدت پیمان و تاخیرات مجاز (EOT Claim)';
    subTitle = `${data.contractBadge} — شماره لایحه: ${cNo} مورخ ${data.targetDelayClaim?.claimDate || data.todayShamsi}`;
    docCode = `PMIS-CLM-EOT-${cNo.replace(/\s+/g, '-')}`;
    scopeText = `لایحه EOT شماره ${cNo}`;
    innerSectionsHtml = buildSingleDelayClaimHtml(data, config);
  } else if (config.kind === 'SINGLE_LOSS_CLAIM') {
    const lNo = String(data.targetLossClaim?.claimNumber || 'LOSS-01');
    reportTitle = 'لایحه رسمی ادعای ضرر و زیان و خسارات مالی پیمان';
    subTitle = `${data.contractBadge} — شماره لایحه: ${lNo} مورخ ${data.targetLossClaim?.claimDate || data.todayShamsi}`;
    docCode = `PMIS-CLM-LOSS-${lNo.replace(/\s+/g, '-')}`;
    scopeText = `لایحه خسارت شماره ${lNo}`;
    innerSectionsHtml = buildSingleLossClaimHtml(project, data, config);
  } else if (config.kind === 'CRITICAL_PATH_FLOAT') {
    reportTitle = 'گزارش تخصصی تحلیل مسیر بحرانی، شناوری کل و آزاد شبکه (CPM & Float)';
    subTitle = `${data.contractBadge} — مقطع ${data.todayShamsi}`;
    docCode = `PMIS-PLN-CPM-${safeContractCode}`;
    scopeText = scopeBase;
    innerSectionsHtml = buildCriticalPathFloatHtml(data);
  } else if (config.kind === 'FORECASTING_TREND') {
    reportTitle = 'گزارش جامع پیش‌بینی اتمام هزینه و زمان پروژه (Forecasting & Trend)';
    subTitle = `${data.contractBadge} — مقطع ${data.todayShamsi}`;
    docCode = `PMIS-PLN-FCST-${safeContractCode}`;
    scopeText = `${scopeBase} (${workflowText})`;
    innerSectionsHtml = buildForecastingTrendHtml(project, data);
  } else if (config.kind === 'AS_PLANNED_VS_BUILT') {
    reportTitle = 'گزارش تطبیقی برنامه مبنا با عملکرد واقعی (As-Planned vs. As-Built)';
    subTitle = `${data.contractBadge} — مقطع ${data.todayShamsi}`;
    docCode = `PMIS-PLN-APAB-${safeContractCode}`;
    scopeText = scopeBase;
    innerSectionsHtml = buildAsPlannedVsBuiltHtml(data);
  } else {
    reportTitle = 'گزارش جامع وضعیت کلی پروژه، WBS و ارزیابی ارزش کسب‌شده (EVM)';
    subTitle = `${data.contractBadge} — برنامه‌ریزی و کنترل پروژه`;
    docCode = `PMIS-PLN-ALL-${safeContractCode}`;
    innerSectionsHtml = buildOverallStatusHtml(project, data, config);
  }

  return assembleOfficialReportParts({
    project,
    reportTitle,
    subTitle,
    docCode,
    scopeText,
    orientation: config.orientation,
    innerSectionsHtml,
    signatories: data.signatories,
  });
};

// --- CSV / EXCEL EXPORT (UTF-8 BOM) ---

const escapeCsvCell = (val: unknown): string => {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const exportPlanningReportCsv = (
  project: Project | undefined,
  data: PlanningComputedWorkspace,
  config: PlanningReportConfig,
): void => {
  const lines: string[] = [];
  const safeName = String(project?.title || 'planning').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  let filename = `Planning_${safeName}.csv`;

  if (config.kind === 'SINGLE_DELAY_CLAIM' && data.targetDelayClaim) {
    const c = data.targetDelayClaim;
    filename = `DelayClaim_${String(c.claimNumber || 'EOT').replace(/[^\w\u0600-\u06FF-]+/g, '_')}_${safeName}.csv`;
    lines.push(
      ['ردیف', 'عنوان رویداد', 'دسته‌بندی', 'شروع', 'پایان', 'روز ناخالص', 'روز ادعایی', 'مستند قانونی', 'علت ریشه‌ای']
        .map(escapeCsvCell)
        .join(','),
    );
    (Array.isArray(c.items) ? c.items : []).filter(Boolean).forEach((it, idx) => {
      lines.push(
        [
          idx + 1,
          it.title,
          getDelayClaimCategoryLabel(it.category),
          it.startDate,
          it.endDate,
          it.grossDays,
          it.claimedDays,
          it.contractClauseRef,
          it.rootCause,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'SINGLE_LOSS_CLAIM' && data.targetLossClaim) {
    const c = data.targetLossClaim;
    filename = `LossClaim_${String(c.claimNumber || 'LOSS').replace(/[^\w\u0600-\u06FF-]+/g, '_')}_${safeName}.csv`;
    lines.push(
      ['ردیف', 'عنوان قلم', 'سرفصل', 'استناد قانونی', 'مقدار', 'واحد', 'نرخ واحد (ریال)', 'ادعای پیمانکار (ریال)', 'تایید مشاور (ریال)', 'تصویب کارفرما (ریال)']
        .map(escapeCsvCell)
        .join(','),
    );
    (Array.isArray(c.items) ? c.items : []).filter(Boolean).forEach((it, idx) => {
      const claimed = Number(it.totalClaimedAmount || 0);
      const cons = Number(it.consultantApprovedAmount ?? claimed);
      const emp = Number(it.employerApprovedAmount ?? cons);
      lines.push(
        [idx + 1, it.title, getLossClaimCategoryLabel(it.category), it.contractClauseRef, it.quantity, it.unit, it.unitRate, claimed, cons, emp]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'DELAY_LOGS_REGISTER') {
    filename = `Planning_DelayLogs_${safeName}.csv`;
    lines.push(
      ['ردیف', 'تاریخ', 'کد WBS', 'عنوان فعالیت', 'دسته‌بندی', 'روز تاخیر', 'علت ریشه‌ای', 'تحلیل اثرات', 'اقدام اصلاحی']
        .map(escapeCsvCell)
        .join(','),
    );
    (Array.isArray(data.scopedDelayLogs) ? data.scopedDelayLogs : []).filter(Boolean).forEach((d, idx) => {
      lines.push(
        [idx + 1, d.date, d.activityCode, d.activityTitle, getDelayLogCategoryLabel(d.category), d.delayDays, d.rootCause, d.impactAnalysis, d.correctiveAction]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'PROGRESS_REPORT' && data.targetProgressReport) {
    const r = data.targetProgressReport;
    filename = `ProgressReport_${String(r.reportNumber || '001').replace(/[^\w\u0600-\u06FF-]+/g, '_')}_${safeName}.csv`;
    lines.push(['شاخص / فیلد', 'مقدار'].map(escapeCsvCell).join(','));
    const pairs: [string, unknown][] = [
      ['شماره گزارش', r.reportNumber],
      ['عنوان', r.reportTitle],
      ['دوره', `${r.periodStartDate} الی ${r.periodEndDate}`],
      ['پیشرفت فیزیکی برنامه‌ای (٪)', r.plannedPhysicalProgress],
      ['پیشرفت فیزیکی واقعی (٪)', r.actualPhysicalProgress],
      ['شاخص SPI', r.spi],
      ['شاخص CPI', r.cpi],
      ['PV (ریال)', r.pv],
      ['EV (ریال)', r.ev],
      ['AC (ریال)', r.ac],
      ['وضعیت', WorkflowService.getStatusLabel(r.status)],
    ];
    pairs.forEach(([k, v]) => lines.push([k, v].map(escapeCsvCell).join(',')));
  } else if (config.kind === 'CRITICAL_PATH_FLOAT') {
    filename = `Planning_CriticalPath_Float_${safeName}.csv`;
    lines.push(
      ['ردیف', 'کد WBS', 'عنوان فعالیت', 'پیش‌نیاز', 'مدت (روز)', 'ES', 'EF', 'LS', 'LF', 'شناوری کل (TF)', 'شناوری آزاد (FF)', 'مسیر بحرانی']
        .map(escapeCsvCell)
        .join(','),
    );
    [...data.scopedActivities]
      .filter((a) => !a.isSummaryTask)
      .sort((a, b) => Number(a.totalFloatDays ?? 9999) - Number(b.totalFloatDays ?? 9999))
      .forEach((act, idx) => {
        lines.push(
          [
            idx + 1,
            act.code,
            act.title,
            act.predecessorCodes || '',
            act.durationDays,
            act.earlyStartDate || act.baselineStartDate,
            act.earlyFinishDate || act.baselineEndDate,
            act.lateStartDate || act.baselineStartDate,
            act.lateFinishDate || act.baselineEndDate,
            act.totalFloatDays ?? 0,
            act.freeFloatDays ?? 0,
            act.isCriticalPath ? 'بله' : 'خیر',
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      });
  } else if (config.kind === 'AS_PLANNED_VS_BUILT') {
    filename = `Planning_AsPlanned_AsBuilt_${safeName}.csv`;
    lines.push(
      ['ردیف', 'کد', 'عنوان فعالیت', 'شروع مبنا', 'پایان مبنا', 'مدت مبنا', 'شروع واقعی/پیش‌بینی', 'پایان واقعی/پیش‌بینی', 'مدت واقعی', 'انحراف (روز)', 'شناوری کل', 'پیشرفت واقعی (٪)']
        .map(escapeCsvCell)
        .join(','),
    );
    data.asPlannedVsAsBuiltRows.forEach((r, idx) => {
      lines.push(
        [
          idx + 1,
          r.code,
          r.title,
          r.baselineStart,
          r.baselineEnd,
          r.baselineDurationDays,
          r.actualOrForecastStart,
          r.actualOrForecastEnd,
          r.actualDurationDays,
          r.varianceDays,
          r.totalFloatDays,
          r.actualProgress,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'FORECASTING_TREND') {
    filename = `Planning_Forecasting_Trend_${safeName}.csv`;
    lines.push(['ردیف', 'شماره گزارش', 'تاریخ', 'عنوان', 'برنامه (٪)', 'واقعی (٪)', 'SPI', 'CPI'].map(escapeCsvCell).join(','));
    data.progressReports.forEach((r, idx) => {
      lines.push(
        [idx + 1, r.reportNumber, r.periodEndDate, r.reportTitle, r.plannedPhysicalProgress, r.actualPhysicalProgress, r.spi, r.cpi]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else {
    filename =
      config.kind === 'PERIODIC_COMPARISON'
        ? `Periodic_Comparison_${safeName}.csv`
        : `Planning_WBS_EVM_${safeName}.csv`;
    lines.push(
      ['ردیف', 'کد WBS', 'عنوان فعالیت', 'وزن (٪)', 'شروع مصوب', 'پایان مصوب', 'مدت (روز)', 'شناوری کل', 'برنامه‌ای (٪)', 'واقعی (٪)', 'انحراف (٪)', 'وضعیت']
        .map(escapeCsvCell)
        .join(','),
    );
    data.scopedActivities.forEach((act, idx) => {
      const plan = Number(act.plannedProgress || 0);
      const actual = Number(act.actualProgress || 0);
      lines.push(
        [
          idx + 1,
          act.code,
          act.title,
          act.weightPercent,
          act.baselineStartDate,
          act.baselineEndDate,
          act.durationDays,
          act.totalFloatDays ?? 0,
          plan,
          actual,
          Number((actual - plan).toFixed(2)),
          getActivityStatusLabel(act.status),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
