import {
  DailyReport,
  DailyReportMaterial,
  DailyReportProblem,
  EstimateItem,
  Project,
  WorkflowStatus,
  WorkPermit,
} from '../types';
import { CbsNode } from '../constants';
import { WorkflowService } from './workflowService';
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

export type ExecutionReportKind =
  | 'SINGLE_REPORT'
  | 'SUMMARY_PERIODIC'
  | 'MATERIALS_BALANCE'
  | 'RESOURCES_FLEET'
  | 'STOPPAGES_HSE'
  | 'PROGRESS_CONTRACT';

export type ExecutionScopeMode = 'ALL_PROJECT' | 'ACTIVE_FILTERS';

export type ExecutionWorkflowFilter =
  | 'ALL'
  | 'APPROVED_ONLY'
  | 'IN_REVIEW_ONLY'
  | 'DRAFT_REJECTED';

export type ExecutionContractKind = 'FEHREST_BAHA' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS';

export interface ExecutionMivSummaryItem {
  materialName: string;
  unit: string;
  approvedQty: number;
  returnedQty: number;
  netIssuedQuota: number;
  consumedQty: number;
  remainingQty: number;
}

export interface ExecutionMrsMaterialItem {
  materialName: string;
  unit: string;
  inboundQty: number;
  serials: string[];
}

export interface ExecutionGeneralMaterialItem {
  name: string;
  unit: string;
  totalReceived: number;
  totalConsumed: number;
}

export interface ExecutionMaterialLedgerRow extends DailyReportMaterial {
  date: string;
  reportNumber: string;
  dayDelta: number;
  cumulativeBalance: number;
}

export interface ExecutionProgressMetric {
  code: string;
  description: string;
  unit: string;
  estimateQty: number;
  executedQty: number;
  percent: number;
  isExceeded: boolean;
}

export interface ExecutionWorkspaceInput {
  allProjectReports: DailyReport[];
  filteredProjectReports: DailyReport[];
  contractType: ExecutionContractKind;
  mivConsumptionSummary: ExecutionMivSummaryItem[];
  approvedMrsMaterials: ExecutionMrsMaterialItem[];
  materialsGeneralReport: ExecutionGeneralMaterialItem[];
  materialLedgerRows: ExecutionMaterialLedgerRow[];
  progressMetrics: ExecutionProgressMetric[];
  cbsNodes: CbsNode[];
  estimates: EstimateItem[];
  projectPermits: WorkPermit[];
  siteBlockers?: {
    openQcNcrCount: number;
    openHseNcrCount: number;
    flaggedPermitCount: number;
    total: number;
  };
}

export interface ExecutionReportConfig {
  kind: ExecutionReportKind;
  orientation: OfficialPrintOrientation;
  selectedReportId?: string;
  scopeMode: ExecutionScopeMode;
  workflowFilter: ExecutionWorkflowFilter;
  includeLabor: boolean;
  includeMachinery: boolean;
  includeWorkItems: boolean;
  includeMaterials: boolean;
  includeProblems: boolean;
  includePhotos: boolean;
  includeCostPlusFinancials: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export interface ExecutionUnifiedMaterialRow {
  materialName: string;
  unit: string;
  mrsInboundQty: number;
  mrsSerials: string[];
  mivIssuedQty: number;
  mrvReturnedQty: number;
  netQuota: number;
  siteReceivedQty: number;
  siteConsumedQty: number;
  remainingBalance: number;
  hasMivQuota: boolean;
}

export interface ExecutionSubcontractorRow {
  orgName: string;
  activeDays: number;
  manDays: number;
  manHours: number;
  wageCost: number;
  rolesList: string[];
}

export interface ExecutionTradeRow {
  role: string;
  manDays: number;
  manHours: number;
  wageCost: number;
  orgs: string[];
}

export interface ExecutionFleetRow {
  machineType: string;
  peakCount: number;
  machineDays: number;
  activeHours: number;
  standbyHours: number;
  totalHours: number;
  utilizationPct: number;
  breakdownDays: number;
  rentalCost: number;
}

export interface ExecutionCumulativeWorkRow {
  key: string;
  code: string;
  description: string;
  unit: string;
  quantity: number;
  nodeProgressPercent: number;
  weightPercent: number;
  actualCost: number;
  estimatedFee: number;
  costCategory: string;
  milestoneStatus: string;
  locations: string[];
  permits: string[];
}

export interface ExecutionProblemLogRow {
  reportId: string;
  reportNumber: string;
  reportDate: string;
  reportStatus: WorkflowStatus;
  problem: DailyReportProblem;
}

export interface ExecutionComputedWorkspace {
  contractType: ExecutionContractKind;
  contractBadge: string;
  targetReport: DailyReport | null;
  scopedReports: DailyReport[];
  nonRejectedScopedReports: DailyReport[];
  kpis: {
    totalReports: number;
    approvedReports: number;
    inReviewReports: number;
    draftRejectedReports: number;
    totalManDays: number;
    totalManHours: number;
    totalMachineActiveHours: number;
    totalMachineStandbyHours: number;
    totalEffectiveHours: number;
    totalStoppageHours: number;
    safeHseDays: number;
    incidentDays: number;
    totalTbtAttendees: number;
    openIssuesCount: number;
    resolvedIssuesCount: number;
    totalPhotosCount: number;
  };
  cumulativeWorkItems: ExecutionCumulativeWorkRow[];
  costPlusSummary: {
    defaultFeePercent: number;
    totalActualCost: number;
    totalEstimatedFee: number;
    reimbursableTotal: number;
    totalResourceDirectCost: number;
    laborWageCost: number;
    machineryRentalCost: number;
    materialDirectCost: number;
    contractBudget: number;
    budgetBurnPercent: number;
    costByCategory: Record<string, number>;
  };
  lumpSumSummary: {
    milestoneVerified: number;
    milestoneAchieved: number;
    milestoneInProgress: number;
    totalAchievedWeight: number;
  };
  cbsSummary: {
    totalCbsWeightLogged: number;
    trackedNodesCount: number;
    highProgressCount: number;
    exceededCount: number;
    avgProgressPercent: number;
  };
  unifiedMaterials: ExecutionUnifiedMaterialRow[];
  scopedMaterialLedger: ExecutionMaterialLedgerRow[];
  subcontractorSummary: ExecutionSubcontractorRow[];
  tradeSummary: ExecutionTradeRow[];
  fleetSummary: ExecutionFleetRow[];
  stoppageBreakdown: {
    key: string;
    label: string;
    hours: number;
    count: number;
    sharePercent: number;
  }[];
  problemsLog: ExecutionProblemLogRow[];
  progressMetrics: ExecutionProgressMetric[];
  signatories: OfficialSignatoryBox[];
  periodRangeLabel: string;
}

const toEnglishDigits = (value: string): string => {
  if (!value) return '';
  return value
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
};

const isReportApproved = (status?: WorkflowStatus | string): boolean => {
  return (
    status === WorkflowStatus.APPROVED_FINAL ||
    status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    status === WorkflowStatus.APPROVED_BY_CONSULTANT
  );
};

const isReportInReview = (status?: WorkflowStatus | string): boolean => {
  return (
    status === WorkflowStatus.IN_REVIEW ||
    status === WorkflowStatus.IN_CONSULTANT_REVIEW ||
    status === WorkflowStatus.IN_EMPLOYER_REVIEW ||
    status === WorkflowStatus.SENT_TO_CONSULTANT ||
    status === WorkflowStatus.SENT_TO_EMPLOYER ||
    status === WorkflowStatus.APPROVED_INTERNAL
  );
};

const isReportDraftOrRejected = (status?: WorkflowStatus | string): boolean => {
  return status === WorkflowStatus.DRAFT || status === WorkflowStatus.REJECTED;
};

export const getContractKindBadge = (ct: ExecutionContractKind): string => {
  if (ct === 'CBS') return 'پیمان ساختار شکست کار و هزینه (CBS / EPC)';
  if (ct === 'LUMP_SUM') return 'پیمان سرجمع / مقطوع (مبتنی بر مایلستون و مراحل پرداخت)';
  if (ct === 'COST_PLUS') return 'پیمان مدیریت پیمان / امانی (هزینه واقعی + حق‌الزحمه)';
  return 'پیمان فهرست‌بهایی (متره و برآورد احجام)';
};

const getShiftLabel = (shift?: string): string => {
  if (shift === 'NIGHT') return 'شب‌کار';
  if (shift === 'TWO_SHIFT' || shift === 'BOTH') return 'دو شیفت (روز و شب)';
  return 'روزکار';
};

const getHseStatusLabel = (hse?: string): string => {
  if (hse === 'MAJOR_INCIDENT') return 'حادثه شدید کارگاهی';
  if (hse === 'MINOR_INCIDENT') return 'حادثه جزئی کارگاهی';
  if (hse === 'NEAR_MISS') return 'شبه حادثه (Near Miss)';
  return 'روز ایمن (Safe)';
};

const getMachineStatusLabel = (status?: string): string => {
  if (status === 'STANDBY') return 'آماده‌به‌کار (Standby)';
  if (status === 'BREAKDOWN') return 'خراب / متوقف';
  if (status === 'REPAIR') return 'در حال تعمیر';
  return 'فعال در کارگاه';
};

const getProblemCategoryLabel = (cat?: string): string => {
  const map: Record<string, string> = {
    WEATHER: 'شرایط جوی و آب‌وهوا',
    EMPLOYER_DELAY: 'تاخیرات و موانع کارفرما',
    MATERIAL: 'کمبود و تاخیر تامین مصالح',
    MACHINERY: 'خرابی و کمبود ماشین‌آلات',
    HSE: 'توقفات ایمنی و HSE',
    TECHNICAL: 'ابهامات فنی، نقشه و نظارت',
    ADMINISTRATIVE: 'موانع اداری، مجوزها و مالی',
    GENERAL_STOPPAGE: 'توقف عمومی ثبت‌شده روزانه',
  };
  return map[cat || 'TECHNICAL'] || 'موانع فنی و اجرایی';
};

const getCostCategoryLabel = (cat?: string): string => {
  const map: Record<string, string> = {
    LABOR_SUBCONTRACTOR: 'دستمزد و پیمانکار جزء',
    MATERIAL: 'مصالح و متریال مستقیم',
    MACHINERY: 'اجاره و کارکرد ماشین‌آلات',
    OVERHEAD_PETTY_CASH: 'سربار کارگاهی و تنخواه',
  };
  return map[cat || 'LABOR_SUBCONTRACTOR'] || 'هزینه مستقیم اجرایی';
};

const getMilestoneStatusLabel = (status?: string): string => {
  if (status === 'VERIFIED') return 'تایید و ابلاغ شده (Verified)';
  if (status === 'ACHIEVED') return 'محقق شده (Achieved)';
  return 'در حال اجرا (In Progress)';
};

const getPhotoCategoryLabel = (cat?: string): string => {
  const map: Record<string, string> = {
    PROGRESS: 'پیشرفت عملیات اجرایی',
    QUALITY: 'کنترل کیفیت (QC)',
    HSE: 'ایمنی و بهداشت (HSE)',
    OBSTACLE: 'موانع و مشکلات کارگاه',
    ISSUE: 'موانع و مشکلات کارگاه',
    MATERIAL: 'مصالح و انبار پای کار',
    GENERAL: 'تصویر عمومی کارگاه',
  };
  return map[cat || 'PROGRESS'] || 'مستند تصویری کارگاه';
};

const getProblemImpactLabel = (impact?: string): string => {
  if (impact === 'HIGH') return 'شدید / بحرانی';
  if (impact === 'MEDIUM') return 'متوسط';
  return 'کم';
};

const getMaterialRef = (m: DailyReportMaterial): string => {
  const parts = [m.mivSerial, m.mrsSerial, m.invoiceRef].filter(Boolean);
  return parts.length > 0 ? parts.join(' / ') : m.location || '---';
};

export const computeExecutionWorkspace = (
  input: ExecutionWorkspaceInput,
  config: ExecutionReportConfig,
  project?: Project,
): ExecutionComputedWorkspace => {
  const baseReports =
    config.scopeMode === 'ACTIVE_FILTERS'
      ? input.filteredProjectReports
      : input.allProjectReports;

  const scopedReports = [...baseReports]
    .filter((r) => {
      if (config.workflowFilter === 'APPROVED_ONLY') return isReportApproved(r.status);
      if (config.workflowFilter === 'IN_REVIEW_ONLY') return isReportInReview(r.status);
      if (config.workflowFilter === 'DRAFT_REJECTED') return isReportDraftOrRejected(r.status);
      return true;
    })
    .sort((a, b) => toEnglishDigits(a.date || '').localeCompare(toEnglishDigits(b.date || '')));

  const nonRejectedScopedReports = scopedReports.filter(
    (r) => r.status !== WorkflowStatus.REJECTED,
  );

  const targetReport =
    input.allProjectReports.find((r) => r.id === config.selectedReportId) ||
    scopedReports[scopedReports.length - 1] ||
    input.allProjectReports[0] ||
    null;

  const dates = scopedReports.map((r) => (r.date || '').trim()).filter(Boolean);
  const periodRangeLabel =
    dates.length === 0
      ? 'بدون گزارش'
      : dates.length === 1
        ? `مورخ ${dates[0]}`
        : `از ${dates[0]} الی ${dates[dates.length - 1]}`;

  const defaultFeePercent = Number(
    (project as any)?.costPlusTerms?.baseManagementFeePercent ??
      (project as any)?.costPlusTerms?.managementFeePercent ??
      12,
  );

  // KPIs + Cumulative aggregations
  let approvedReports = 0;
  let inReviewReports = 0;
  let draftRejectedReports = 0;
  let totalManDays = 0;
  let totalManHours = 0;
  let totalMachineActiveHours = 0;
  let totalMachineStandbyHours = 0;
  let totalEffectiveHours = 0;
  let totalStoppageHours = 0;
  let safeHseDays = 0;
  let incidentDays = 0;
  let totalTbtAttendees = 0;
  let openIssuesCount = 0;
  let resolvedIssuesCount = 0;
  let totalPhotosCount = 0;

  // Cost-Plus & Lump-Sum
  let totalActualCost = 0;
  let totalEstimatedFee = 0;
  let laborWageCost = 0;
  let machineryRentalCost = 0;
  let materialDirectCost = 0;
  const costByCategory: Record<string, number> = {
    LABOR_SUBCONTRACTOR: 0,
    MATERIAL: 0,
    MACHINERY: 0,
    OVERHEAD_PETTY_CASH: 0,
  };
  let milestoneVerified = 0;
  let milestoneAchieved = 0;
  let milestoneInProgress = 0;
  let totalAchievedWeight = 0;
  let totalCbsWeightLogged = 0;

  // Subcontractor, Trade & Fleet maps
  const orgMap: Record<
    string,
    { orgName: string; activeDays: number; manDays: number; manHours: number; wageCost: number; roles: Set<string> }
  > = {};
  const tradeMap: Record<
    string,
    { role: string; manDays: number; manHours: number; wageCost: number; orgs: Set<string> }
  > = {};
  const fleetMap: Record<
    string,
    {
      machineType: string;
      peakCount: number;
      machineDays: number;
      activeHours: number;
      standbyHours: number;
      breakdownDays: number;
      rentalCost: number;
    }
  > = {};

  // Cumulative work items
  const workMap: Record<
    string,
    {
      key: string;
      code: string;
      description: string;
      unit: string;
      quantity: number;
      nodeProgressPercent: number;
      weightPercent: number;
      actualCost: number;
      estimatedFee: number;
      costCategory: string;
      milestoneStatus: string;
      locations: Set<string>;
      permits: Set<string>;
    }
  > = {};

  // Stoppages & Problems
  const stoppageStats: Record<string, { hours: number; count: number }> = {
    WEATHER: { hours: 0, count: 0 },
    EMPLOYER_DELAY: { hours: 0, count: 0 },
    MATERIAL: { hours: 0, count: 0 },
    MACHINERY: { hours: 0, count: 0 },
    HSE: { hours: 0, count: 0 },
    TECHNICAL: { hours: 0, count: 0 },
    ADMINISTRATIVE: { hours: 0, count: 0 },
    GENERAL_STOPPAGE: { hours: 0, count: 0 },
  };
  const problemsLog: ExecutionProblemLogRow[] = [];

  scopedReports.forEach((r) => {
    if (isReportApproved(r.status)) approvedReports++;
    else if (isReportInReview(r.status)) inReviewReports++;
    else draftRejectedReports++;
  });

  nonRejectedScopedReports.forEach((r) => {
    totalEffectiveHours += Number(r.effectiveWorkHours ?? 8);
    const genStop = Number(r.stoppageHours || 0);
    if (genStop > 0) {
      totalStoppageHours += genStop;
      stoppageStats.GENERAL_STOPPAGE.hours += genStop;
      stoppageStats.GENERAL_STOPPAGE.count += 1;
    }

    if (!r.hseStatus || r.hseStatus === 'SAFE') {
      safeHseDays++;
    } else {
      incidentDays++;
    }
    totalTbtAttendees += Number(r.toolboxTalkCount || 0);
    totalPhotosCount += (r.photos || []).length;

    const orgsSeenToday = new Set<string>();
    (r.labor || []).forEach((l) => {
      const cnt = Number(l.count || 0);
      const hrs = Number(l.workHours || 0);
      const mh = cnt * hrs;
      const wage = Number(l.dailyWageCost || 0);
      totalManDays += cnt;
      totalManHours += mh;
      laborWageCost += wage;

      const org = (l.organization || 'پیمانکار اصلی').trim() || 'پیمانکار اصلی';
      if (!orgMap[org]) {
        orgMap[org] = { orgName: org, activeDays: 0, manDays: 0, manHours: 0, wageCost: 0, roles: new Set() };
      }
      orgMap[org].manDays += cnt;
      orgMap[org].manHours += mh;
      orgMap[org].wageCost += wage;
      if (l.role) orgMap[org].roles.add(l.role.trim());
      orgsSeenToday.add(org);

      const roleName = (l.role || 'نیروی اجرایی عمومی').trim() || 'نیروی اجرایی عمومی';
      if (!tradeMap[roleName]) {
        tradeMap[roleName] = { role: roleName, manDays: 0, manHours: 0, wageCost: 0, orgs: new Set() };
      }
      tradeMap[roleName].manDays += cnt;
      tradeMap[roleName].manHours += mh;
      tradeMap[roleName].wageCost += wage;
      tradeMap[roleName].orgs.add(org);
    });
    orgsSeenToday.forEach((org) => {
      if (orgMap[org]) orgMap[org].activeDays += 1;
    });

    (r.machinery || []).forEach((m) => {
      const cnt = Number(m.count || 0);
      const active = Number(m.activeHours || 0);
      const standby = Number(m.standbyHours || 0);
      const rental = Number(m.dailyRentalCost || 0);
      totalMachineActiveHours += active;
      totalMachineStandbyHours += standby;
      machineryRentalCost += rental;

      const mType = (m.machineType || 'ماشین‌آلات عمومی').trim() || 'ماشین‌آلات عمومی';
      if (!fleetMap[mType]) {
        fleetMap[mType] = {
          machineType: mType,
          peakCount: 0,
          machineDays: 0,
          activeHours: 0,
          standbyHours: 0,
          breakdownDays: 0,
          rentalCost: 0,
        };
      }
      fleetMap[mType].peakCount = Math.max(fleetMap[mType].peakCount, cnt);
      fleetMap[mType].machineDays += cnt;
      fleetMap[mType].activeHours += active;
      fleetMap[mType].standbyHours += standby;
      fleetMap[mType].rentalCost += rental;
      if (m.status === 'BREAKDOWN' || m.status === 'REPAIR') {
        fleetMap[mType].breakdownDays += 1;
      }
    });

    (r.materials || []).forEach((mat) => {
      materialDirectCost += Number(mat.directCost || 0);
    });

    (r.workItems || []).forEach((wi) => {
      const code = String(wi.itemCode || wi.cbsNodeId || '---').trim();
      const desc = String(wi.description || 'عملیات اجرایی').trim();
      const unit = String(wi.unit || 'واحد').trim();
      const key = `${code}__${desc}`;
      if (!workMap[key]) {
        workMap[key] = {
          key,
          code,
          description: desc,
          unit,
          quantity: 0,
          nodeProgressPercent: 0,
          weightPercent: 0,
          actualCost: 0,
          estimatedFee: 0,
          costCategory: wi.costCategory || 'LABOR_SUBCONTRACTOR',
          milestoneStatus: wi.milestoneStatus || 'IN_PROGRESS',
          locations: new Set(),
          permits: new Set(),
        };
      }
      const entry = workMap[key];
      entry.quantity += Number(wi.quantity || 0);
      entry.nodeProgressPercent += Number(wi.nodeProgressPercent || 0);
      entry.weightPercent += Number(wi.weightPercent || 0);
      if (wi.location) entry.locations.add(wi.location.trim());
      if (wi.permitNumber) entry.permits.add(wi.permitNumber.trim());

      totalCbsWeightLogged += Number(wi.weightPercent || 0);

      if (input.contractType === 'COST_PLUS') {
        const cost = Number(wi.actualCost || 0);
        const feePct = wi.costPlusFeePercent !== undefined ? Number(wi.costPlusFeePercent) : defaultFeePercent;
        const fee = (cost * feePct) / 100;
        entry.actualCost += cost;
        entry.estimatedFee += fee;
        totalActualCost += cost;
        totalEstimatedFee += fee;
        const cat = wi.costCategory || 'LABOR_SUBCONTRACTOR';
        costByCategory[cat] = (costByCategory[cat] || 0) + cost;
      } else if (input.contractType === 'LUMP_SUM') {
        if (wi.milestoneStatus === 'VERIFIED') {
          entry.milestoneStatus = 'VERIFIED';
          milestoneVerified++;
          totalAchievedWeight += Number(wi.weightPercent || 0);
        } else if (wi.milestoneStatus === 'ACHIEVED') {
          if (entry.milestoneStatus !== 'VERIFIED') entry.milestoneStatus = 'ACHIEVED';
          milestoneAchieved++;
          totalAchievedWeight += Number(wi.weightPercent || 0);
        } else {
          milestoneInProgress++;
        }
      }
    });

    (r.problems || []).forEach((p) => {
      if (p.resolved) resolvedIssuesCount++;
      else openIssuesCount++;
      const hrs = Number(p.stoppageHours || 0);
      if (hrs > 0) {
        totalStoppageHours += hrs;
        const cat = p.category || 'TECHNICAL';
        if (!stoppageStats[cat]) stoppageStats[cat] = { hours: 0, count: 0 };
        stoppageStats[cat].hours += hrs;
        stoppageStats[cat].count += 1;
      }
      problemsLog.push({
        reportId: r.id,
        reportNumber: r.reportNumber,
        reportDate: r.date,
        reportStatus: r.status,
        problem: p,
      });
    });
  });

  // Unified Materials Balance (combining MRS, MIV, MRV, and Site Received/Consumed in scope)
  const scopedSiteMatMap: Record<string, { unit: string; received: number; consumed: number }> = {};
  nonRejectedScopedReports.forEach((r) => {
    (r.materials || []).forEach((m) => {
      if (!m.materialName) return;
      const key = m.materialName.trim();
      if (!scopedSiteMatMap[key]) {
        scopedSiteMatMap[key] = { unit: (m.unit || 'واحد').trim(), received: 0, consumed: 0 };
      }
      scopedSiteMatMap[key].received += Number(m.receivedQty || 0);
      scopedSiteMatMap[key].consumed += Number(m.consumedQty || 0);
    });
  });

  const allMaterialNames = new Set<string>();
  input.mivConsumptionSummary.forEach((m) => allMaterialNames.add(m.materialName.trim()));
  input.approvedMrsMaterials.forEach((m) => allMaterialNames.add(m.materialName.trim()));
  Object.keys(scopedSiteMatMap).forEach((k) => allMaterialNames.add(k));

  const unifiedMaterials: ExecutionUnifiedMaterialRow[] = Array.from(allMaterialNames)
    .map((name) => {
      const miv = input.mivConsumptionSummary.find((x) => x.materialName.trim() === name);
      const mrs = input.approvedMrsMaterials.find((x) => x.materialName.trim() === name);
      const site = scopedSiteMatMap[name];
      const unit = miv?.unit || mrs?.unit || site?.unit || 'واحد';
      const siteReceivedQty = site?.received || 0;
      const siteConsumedQty = site?.consumed || 0;
      const mivIssuedQty = miv?.approvedQty || 0;
      const mrvReturnedQty = miv?.returnedQty || 0;
      const netQuota = miv?.netIssuedQuota || 0;
      const remainingBalance = miv
        ? config.scopeMode === 'ACTIVE_FILTERS'
          ? Math.max(0, netQuota - siteConsumedQty)
          : miv.remainingQty
        : siteReceivedQty - siteConsumedQty;
      return {
        materialName: name,
        unit,
        mrsInboundQty: mrs?.inboundQty || 0,
        mrsSerials: mrs?.serials || [],
        mivIssuedQty,
        mrvReturnedQty,
        netQuota,
        siteReceivedQty,
        siteConsumedQty,
        remainingBalance,
        hasMivQuota: Boolean(miv),
      };
    })
    .sort((a, b) => b.siteConsumedQty - a.siteConsumedQty || b.netQuota - a.netQuota);

  // Scoped chronological material ledger
  const runningBalance: Record<string, number> = {};
  const scopedMaterialLedger: ExecutionMaterialLedgerRow[] = [];
  nonRejectedScopedReports.forEach((r) => {
    (r.materials || []).forEach((m) => {
      const key = (m.materialName || '').trim();
      const rec = Number(m.receivedQty || 0);
      const cons = Number(m.consumedQty || 0);
      const dayDelta = rec - cons;
      runningBalance[key] = (runningBalance[key] || 0) + dayDelta;
      scopedMaterialLedger.push({
        ...m,
        date: r.date,
        reportNumber: r.reportNumber,
        dayDelta,
        cumulativeBalance: runningBalance[key],
      });
    });
  });

  const subcontractorSummary: ExecutionSubcontractorRow[] = Object.values(orgMap)
    .map((o) => ({
      orgName: o.orgName,
      activeDays: o.activeDays,
      manDays: o.manDays,
      manHours: o.manHours,
      wageCost: o.wageCost,
      rolesList: Array.from(o.roles),
    }))
    .sort((a, b) => b.manHours - a.manHours);

  const tradeSummary: ExecutionTradeRow[] = Object.values(tradeMap)
    .map((t) => ({
      role: t.role,
      manDays: t.manDays,
      manHours: t.manHours,
      wageCost: t.wageCost,
      orgs: Array.from(t.orgs),
    }))
    .sort((a, b) => b.manHours - a.manHours);

  const fleetSummary: ExecutionFleetRow[] = Object.values(fleetMap)
    .map((f) => {
      const totalHours = f.activeHours + f.standbyHours;
      const utilizationPct = totalHours > 0 ? Number(((f.activeHours / totalHours) * 100).toFixed(1)) : 0;
      return {
        ...f,
        totalHours,
        utilizationPct,
      };
    })
    .sort((a, b) => b.totalHours - a.totalHours);

  const cumulativeWorkItems: ExecutionCumulativeWorkRow[] = Object.values(workMap).map((w) => ({
    key: w.key,
    code: w.code,
    description: w.description,
    unit: w.unit,
    quantity: w.quantity,
    nodeProgressPercent: Number(Math.min(100, w.nodeProgressPercent).toFixed(2)),
    weightPercent: Number(w.weightPercent.toFixed(2)),
    actualCost: w.actualCost,
    estimatedFee: w.estimatedFee,
    costCategory: w.costCategory,
    milestoneStatus: w.milestoneStatus,
    locations: Array.from(w.locations),
    permits: Array.from(w.permits),
  }));

  const stoppageDenom = totalStoppageHours > 0 ? totalStoppageHours : 1;
  const stoppageOrder = [
    'WEATHER',
    'EMPLOYER_DELAY',
    'MATERIAL',
    'MACHINERY',
    'HSE',
    'TECHNICAL',
    'ADMINISTRATIVE',
    'GENERAL_STOPPAGE',
  ];
  const stoppageBreakdown = stoppageOrder.map((key) => {
    const st = stoppageStats[key] || { hours: 0, count: 0 };
    return {
      key,
      label: getProblemCategoryLabel(key),
      hours: st.hours,
      count: st.count,
      sharePercent: totalStoppageHours > 0 ? Number(((st.hours / stoppageDenom) * 100).toFixed(1)) : 0,
    };
  });

  const contractBudget = Number(project?.initialBudget || 0);
  const reimbursableTotal = totalActualCost + totalEstimatedFee;
  const budgetBurnPercent =
    contractBudget > 0 ? Number(((reimbursableTotal / contractBudget) * 100).toFixed(1)) : 0;

  const progressMetrics = input.progressMetrics || [];
  const highProgressCount = progressMetrics.filter((p) => p.percent >= 80).length;
  const exceededCount = progressMetrics.filter((p) => p.isExceeded).length;
  const avgProgressPercent =
    progressMetrics.length > 0
      ? Number((progressMetrics.reduce((s, p) => s + p.percent, 0) / progressMetrics.length).toFixed(1))
      : 0;

  const sigDocs =
    config.kind === 'SINGLE_REPORT'
      ? targetReport
        ? [targetReport]
        : []
      : scopedReports;
  const signatories = resolveAggregatedSignatories(
    sigDocs,
    project,
    config.includeDigitalSignatures,
  );

  return {
    contractType: input.contractType,
    contractBadge: getContractKindBadge(input.contractType),
    targetReport,
    scopedReports,
    nonRejectedScopedReports,
    kpis: {
      totalReports: scopedReports.length,
      approvedReports,
      inReviewReports,
      draftRejectedReports,
      totalManDays,
      totalManHours,
      totalMachineActiveHours,
      totalMachineStandbyHours,
      totalEffectiveHours,
      totalStoppageHours,
      safeHseDays,
      incidentDays,
      totalTbtAttendees,
      openIssuesCount,
      resolvedIssuesCount,
      totalPhotosCount,
    },
    cumulativeWorkItems,
    costPlusSummary: {
      defaultFeePercent,
      totalActualCost,
      totalEstimatedFee,
      reimbursableTotal,
      totalResourceDirectCost: laborWageCost + machineryRentalCost + materialDirectCost,
      laborWageCost,
      machineryRentalCost,
      materialDirectCost,
      contractBudget,
      budgetBurnPercent,
      costByCategory,
    },
    lumpSumSummary: {
      milestoneVerified,
      milestoneAchieved,
      milestoneInProgress,
      totalAchievedWeight: Number(Math.min(100, totalAchievedWeight).toFixed(2)),
    },
    cbsSummary: {
      totalCbsWeightLogged: Number(Math.min(100, totalCbsWeightLogged).toFixed(2)),
      trackedNodesCount: progressMetrics.length,
      highProgressCount,
      exceededCount,
      avgProgressPercent,
    },
    unifiedMaterials,
    scopedMaterialLedger,
    subcontractorSummary,
    tradeSummary,
    fleetSummary,
    stoppageBreakdown,
    problemsLog,
    progressMetrics,
    signatories,
    periodRangeLabel,
  };
};

// --- SECTION BUILDERS ---

const buildSingleReportHtml = (
  project: Project | undefined,
  data: ExecutionComputedWorkspace,
  config: ExecutionReportConfig,
): string => {
  const r = data.targetReport;
  if (!r) {
    return `<div class="empty-box">هیچ گزارش روزانه‌ای جهت نمایش انتخاب نشده است.</div>`;
  }

  const currency = project?.currency || 'ریال';
  const ct = data.contractType;
  const showCostCols = ct === 'COST_PLUS' && config.includeCostPlusFinancials;
  const defaultFeePct = data.costPlusSummary.defaultFeePercent;

  const dayManDays = (r.labor || []).reduce((s, l) => s + Number(l.count || 0), 0);
  const dayManHours = (r.labor || []).reduce((s, l) => s + Number(l.count || 0) * Number(l.workHours || 0), 0);
  const dayLaborWage = (r.labor || []).reduce((s, l) => s + Number(l.dailyWageCost || 0), 0);
  const dayMachActive = (r.machinery || []).reduce((s, m) => s + Number(m.activeHours || 0), 0);
  const dayMachStandby = (r.machinery || []).reduce((s, m) => s + Number(m.standbyHours || 0), 0);
  const dayMachRental = (r.machinery || []).reduce((s, m) => s + Number(m.dailyRentalCost || 0), 0);
  const dayMatCost = (r.materials || []).reduce((s, m) => s + Number(m.directCost || 0), 0);
  const dayProbStoppage = (r.problems || []).reduce((s, p) => s + Number(p.stoppageHours || 0), 0);
  const totalDayStoppage = Number(r.stoppageHours || 0) + dayProbStoppage;

  let sectionIdx = 1;
  const sections: string[] = [];

  // 1. Operational Metadata & HSE Spec Table
  sections.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sectionIdx++)}. شناسنامه عملیاتی، شرایط جوی و وضعیت ایمنی (HSE) روزانه</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">شماره گزارش روزانه</td>
          <td class="spec-val mono-code">${escapeHtml(r.reportNumber || '---')}</td>
          <td class="spec-lbl">تاریخ اجرا</td>
          <td class="spec-val">${escapeHtml(r.date || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">شرایط جوی و دما</td>
          <td class="spec-val">${escapeHtml(r.weather || 'آفتابی')} | حداقل <span class="num-inline">${formatFaNumber(r.minTemp ?? 0)}°C</span> تا حداکثر <span class="num-inline">${formatFaNumber(r.maxTemp ?? 0)}°C</span></td>
          <td class="spec-lbl">نوبت کاری (شیفت)</td>
          <td class="spec-val">${escapeHtml(getShiftLabel(r.dayShift))}</td>
        </tr>
        <tr>
          <td class="spec-lbl">ساعات کار مفید کارگاه</td>
          <td class="spec-val"><span class="num-inline">${formatFaNumber(r.effectiveWorkHours ?? 8, 1)}</span> ساعت</td>
          <td class="spec-lbl">مجموع ساعات توقف</td>
          <td class="spec-val"><span class="num-inline">${formatFaNumber(totalDayStoppage, 1)}</span> ساعت ${r.stoppageReason ? `(${escapeHtml(r.stoppageReason)})` : ''}</td>
        </tr>
        <tr>
          <td class="spec-lbl">وضعیت ایمنی (HSE)</td>
          <td class="spec-val">${escapeHtml(getHseStatusLabel(r.hseStatus))}</td>
          <td class="spec-lbl">آموزش آغاز کار (TBT)</td>
          <td class="spec-val"><span class="num-inline">${formatFaNumber(r.toolboxTalkCount || 0)}</span> نفر حاضر</td>
        </tr>
        <tr>
          <td class="spec-lbl">تنظیم‌کننده گزارش</td>
          <td class="spec-val">${escapeHtml(r.preparedBy || '---')}</td>
          <td class="spec-lbl">وضعیت گردش کار</td>
          <td class="spec-val">${escapeHtml(WorkflowService.getStatusLabel(r.status) || 'ثبت‌شده')}</td>
        </tr>
        ${
          r.visitorsLog
            ? `<tr>
                <td class="spec-lbl">بازدیدکنندگان کارگاه</td>
                <td class="spec-val" colspan="3">${escapeHtml(r.visitorsLog)}</td>
              </tr>`
            : ''
        }
      </table>
    </section>
  `);

  // 2. Daily Description
  if (r.description && r.description.trim()) {
    sections.push(`
      <section class="keep-together block-gap">
        <div class="section-bar">${formatFaNumber(sectionIdx++)}. شرح کلی عملیات اجرایی، مشاهدات فنی و وقایع روزانه</div>
        <div class="resolution-box">${escapeHtml(r.description.trim())}</div>
      </section>
    `);
  }

  // 3. Labor
  if (config.includeLabor) {
    const laborRows = r.labor || [];
    sections.push(`
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sectionIdx++)}. آمار نیروی انسانی و اکیپ‌های اجرایی کارگاه (${formatFaNumber(dayManDays)} نفر-روز | ${formatFaNumber(dayManHours)} نفر-ساعت)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width: 5%;">ردیف</th>
              <th style="text-align: right;">نقش / تخصص نیروی انسانی</th>
              <th style="width: 22%; text-align: right;">سازمان / پیمانکار جزء</th>
              <th style="width: 10%;">تعداد (نفر)</th>
              <th style="width: 10%;">ساعت کار</th>
              <th style="width: 12%;">جمع نفر-ساعت</th>
              ${showCostCols ? `<th style="width: 16%;">دستمزد روزانه (${escapeHtml(currency)})</th>` : ''}
            </tr>
          </thead>
          <tbody>
            ${
              laborRows.length > 0
                ? laborRows
                    .map(
                      (l, idx) => `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="desc-cell strong">${escapeHtml(l.role || '---')}</td>
                    <td class="desc-cell">${escapeHtml(l.organization || 'پیمانکار اصلی')}</td>
                    <td class="num-cell">${formatFaNumber(l.count || 0)}</td>
                    <td class="num-cell">${formatFaNumber(l.workHours || 0, 1)}</td>
                    <td class="num-cell strong">${formatFaNumber(Number(l.count || 0) * Number(l.workHours || 0), 1)}</td>
                    ${showCostCols ? `<td class="num-cell">${formatFaCurrency(l.dailyWageCost || 0)}</td>` : ''}
                  </tr>`,
                    )
                    .join('')
                : `<tr><td colspan="${showCostCols ? 7 : 6}" class="empty-cell">آمار نیروی انسانی برای این گزارش ثبت نشده است.</td></tr>`
            }
          </tbody>
          ${
            laborRows.length > 0
              ? `<tfoot class="subtotal-footer">
                  <tr class="grand-row">
                    <td colspan="3" style="text-align: left;">جمع کل نیروی انسانی روزانه:</td>
                    <td class="num-cell">${formatFaNumber(dayManDays)}</td>
                    <td class="num-cell">---</td>
                    <td class="num-cell">${formatFaNumber(dayManHours, 1)}</td>
                    ${showCostCols ? `<td class="num-cell">${formatFaCurrency(dayLaborWage)}</td>` : ''}
                  </tr>
                </tfoot>`
              : ''
          }
        </table>
      </section>
    `);
  }

  // 4. Machinery
  if (config.includeMachinery) {
    const machRows = r.machinery || [];
    sections.push(`
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sectionIdx++)}. آمار ماشین‌آلات، تجهیزات کارگاهی و ساعات کارکرد (فعال: ${formatFaNumber(dayMachActive, 1)} ساعت | آماده‌به‌کار: ${formatFaNumber(dayMachStandby, 1)} ساعت)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width: 5%;">ردیف</th>
              <th style="text-align: right;">نوع دستگاه و ماشین‌آلات</th>
              <th style="width: 9%;">تعداد</th>
              <th style="width: 11%;">ساعت فعال</th>
              <th style="width: 12%;">ساعت Standby</th>
              <th style="width: 15%;">وضعیت دستگاه</th>
              ${showCostCols ? `<th style="width: 16%;">هزینه اجاره (${escapeHtml(currency)})</th>` : ''}
            </tr>
          </thead>
          <tbody>
            ${
              machRows.length > 0
                ? machRows
                    .map(
                      (m, idx) => `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="desc-cell strong">${escapeHtml(m.machineType || '---')}</td>
                    <td class="num-cell">${formatFaNumber(m.count || 0)}</td>
                    <td class="num-cell strong">${formatFaNumber(m.activeHours || 0, 1)}</td>
                    <td class="num-cell">${formatFaNumber(m.standbyHours || 0, 1)}</td>
                    <td class="center-cell"><span class="type-tag ${m.status === 'BREAKDOWN' || m.status === 'REPAIR' ? 'type-deduction' : ''}">${escapeHtml(getMachineStatusLabel(m.status))}</span></td>
                    ${showCostCols ? `<td class="num-cell">${formatFaCurrency(m.dailyRentalCost || 0)}</td>` : ''}
                  </tr>`,
                    )
                    .join('')
                : `<tr><td colspan="${showCostCols ? 7 : 6}" class="empty-cell">آمار ماشین‌آلات برای این گزارش ثبت نشده است.</td></tr>`
            }
          </tbody>
          ${
            machRows.length > 0
              ? `<tfoot class="subtotal-footer">
                  <tr class="grand-row">
                    <td colspan="3" style="text-align: left;">جمع کل کارکرد ماشین‌آلات:</td>
                    <td class="num-cell">${formatFaNumber(dayMachActive, 1)}</td>
                    <td class="num-cell">${formatFaNumber(dayMachStandby, 1)}</td>
                    <td class="center-cell">---</td>
                    ${showCostCols ? `<td class="num-cell">${formatFaCurrency(dayMachRental)}</td>` : ''}
                  </tr>
                </tfoot>`
              : ''
          }
        </table>
      </section>
    `);
  }

  // 5. Work Items (Contract-Aware for all 4 Contract Types)
  if (config.includeWorkItems) {
    const workItems = r.workItems || [];
    let dayActualCostSum = 0;
    let dayFeeSum = 0;

    let theadCols = '';
    if (ct === 'CBS') {
      theadCols = `
        <th style="width: 5%;">ردیف</th>
        <th style="width: 11%;">کد CBS</th>
        <th style="text-align: right;">شرح فعالیت ساختار شکست</th>
        <th style="width: 9%;">واحد</th>
        <th style="width: 10%;">مقدار روز</th>
        <th style="width: 10%;">پیشرفت گره</th>
        <th style="width: 10%;">سهم پروژه</th>
        <th style="width: 15%; text-align: right;">جبهه کاری / مجوز</th>
      `;
    } else if (ct === 'LUMP_SUM') {
      theadCols = `
        <th style="width: 5%;">ردیف</th>
        <th style="width: 11%;">کد مرحله</th>
        <th style="text-align: right;">شرح مایلستون / مرحله پرداخت</th>
        <th style="width: 10%;">وزن محقق</th>
        <th style="width: 15%;">وضعیت گیت پرداخت</th>
        <th style="width: 20%; text-align: right;">شرط تحقق / مستند</th>
        <th style="width: 14%; text-align: right;">جبهه کاری</th>
      `;
    } else if (ct === 'COST_PLUS') {
      theadCols = `
        <th style="width: 5%;">ردیف</th>
        <th style="width: 10%;">کد هزینه</th>
        <th style="text-align: right;">شرح هزینه و عملیات</th>
        <th style="width: 14%;">سرفصل هزینه</th>
        <th style="width: 14%;">هزینه واقعی (${escapeHtml(currency)})</th>
        <th style="width: 8%;">کارمزد</th>
        <th style="width: 14%;">قابل بازپرداخت (${escapeHtml(currency)})</th>
        <th style="width: 12%;">شماره سند/فاکتور</th>
      `;
    } else {
      theadCols = `
        <th style="width: 5%;">ردیف</th>
        <th style="width: 12%;">کد فهرست‌بها</th>
        <th style="text-align: right;">شرح عملیات اجرایی</th>
        <th style="width: 9%;">واحد</th>
        <th style="width: 11%;">مقدار کارکرد</th>
        <th style="width: 18%; text-align: right;">محل اجرا / جبهه کاری</th>
        <th style="width: 13%;">شماره مجوز کار</th>
      `;
    }

    const colSpanCount = ct === 'LUMP_SUM' || ct === 'FEHREST_BAHA' ? 7 : 8;

    const workBodyRows =
      workItems.length > 0
        ? workItems
            .map((wi, idx) => {
              if (ct === 'CBS') {
                return `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="num-cell mono-code">${escapeHtml(wi.itemCode || '---')}</td>
                    <td class="desc-cell strong">${escapeHtml(wi.description || '---')}</td>
                    <td class="center-cell">${escapeHtml(wi.unit || '---')}</td>
                    <td class="num-cell">${formatFaNumber(wi.quantity || 0, 2)}</td>
                    <td class="num-cell strong">${formatFaNumber(wi.nodeProgressPercent || 0, 2)}٪</td>
                    <td class="num-cell">${formatFaNumber(wi.weightPercent || 0, 2)}٪</td>
                    <td class="desc-cell">${escapeHtml(wi.location || '---')}${wi.permitNumber ? `<div class="row-subnote">مجوز: ${escapeHtml(wi.permitNumber)}</div>` : ''}</td>
                  </tr>`;
              }
              if (ct === 'LUMP_SUM') {
                return `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="num-cell mono-code">${escapeHtml(wi.itemCode || '---')}</td>
                    <td class="desc-cell strong">${escapeHtml(wi.description || '---')}</td>
                    <td class="num-cell strong">${formatFaNumber(wi.weightPercent || 0, 2)}٪</td>
                    <td class="center-cell"><span class="type-tag ${wi.milestoneStatus === 'VERIFIED' ? 'type-invoice' : wi.milestoneStatus === 'ACHIEVED' ? 'type-starred' : ''}">${escapeHtml(getMilestoneStatusLabel(wi.milestoneStatus))}</span></td>
                    <td class="desc-cell">${escapeHtml(wi.milestoneCondition || '---')}</td>
                    <td class="desc-cell">${escapeHtml(wi.location || '---')}</td>
                  </tr>`;
              }
              if (ct === 'COST_PLUS') {
                const cost = Number(wi.actualCost || 0);
                const feePct = wi.costPlusFeePercent !== undefined ? Number(wi.costPlusFeePercent) : defaultFeePct;
                const fee = (cost * feePct) / 100;
                dayActualCostSum += cost;
                dayFeeSum += fee;
                return `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="num-cell mono-code">${escapeHtml(wi.itemCode || '---')}</td>
                    <td class="desc-cell strong">${escapeHtml(wi.description || '---')}${wi.location ? `<div class="row-subnote">محل: ${escapeHtml(wi.location)}</div>` : ''}</td>
                    <td class="center-cell"><span class="type-tag">${escapeHtml(getCostCategoryLabel(wi.costCategory))}</span></td>
                    <td class="num-cell">${formatFaCurrency(cost)}</td>
                    <td class="num-cell">${formatFaNumber(feePct, 1)}٪</td>
                    <td class="num-cell strong">${formatFaCurrency(cost + fee)}</td>
                    <td class="center-cell mono-code">${escapeHtml(wi.invoiceRef || wi.permitNumber || '---')}</td>
                  </tr>`;
              }
              return `
                <tr>
                  <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                  <td class="num-cell mono-code">${escapeHtml(wi.itemCode || '---')}</td>
                  <td class="desc-cell strong">${escapeHtml(wi.description || '---')}</td>
                  <td class="center-cell">${escapeHtml(wi.unit || '---')}</td>
                  <td class="num-cell strong">${formatFaNumber(wi.quantity || 0, 2)}</td>
                  <td class="desc-cell">${escapeHtml(wi.location || '---')}</td>
                  <td class="center-cell mono-code">${escapeHtml(wi.permitNumber || '---')}</td>
                </tr>`;
            })
            .join('')
        : `<tr><td colspan="${colSpanCount}" class="empty-cell">کارکرد اجرایی برای این روز ثبت نشده است.</td></tr>`;

    sections.push(`
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sectionIdx++)}. ریز کارکرد احجام و عملیات اجرایی (${escapeHtml(data.contractBadge)})</div>
        <table class="formal-table compact-table">
          <thead><tr>${theadCols}</tr></thead>
          <tbody>${workBodyRows}</tbody>
          ${
            ct === 'COST_PLUS' && workItems.length > 0
              ? `<tfoot class="subtotal-footer">
                  <tr class="grand-row">
                    <td colspan="4" style="text-align: left;">جمع کل هزینه‌های واقعی و کارمزد روزانه:</td>
                    <td class="num-cell">${formatFaCurrency(dayActualCostSum)}</td>
                    <td class="num-cell">${formatFaCurrency(dayFeeSum)}</td>
                    <td class="num-cell">${formatFaCurrency(dayActualCostSum + dayFeeSum)}</td>
                    <td class="center-cell">---</td>
                  </tr>
                </tfoot>`
              : ''
          }
        </table>
        ${
          showCostCols && (dayLaborWage + dayMachRental + dayMatCost > 0)
            ? `<div class="sub-note-bar">
                <strong>جمع هزینه‌های مستقیم منابع ثبت‌شده در این روز:</strong>
                دستمزد نیروی انسانی: <span class="num-inline">${formatFaCurrency(dayLaborWage)}</span> ${escapeHtml(currency)} &nbsp;|&nbsp;
                اجاره ماشین‌آلات: <span class="num-inline">${formatFaCurrency(dayMachRental)}</span> ${escapeHtml(currency)} &nbsp;|&nbsp;
                مصالح مستقیم: <span class="num-inline">${formatFaCurrency(dayMatCost)}</span> ${escapeHtml(currency)} &nbsp;|&nbsp;
                <strong>مجموع منابع:</strong> <span class="num-inline">${formatFaCurrency(dayLaborWage + dayMachRental + dayMatCost)}</span> ${escapeHtml(currency)}
              </div>`
            : ''
        }
      </section>
    `);
  }

  // 6. Materials
  if (config.includeMaterials) {
    const mats = r.materials || [];
    sections.push(`
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sectionIdx++)}. گردش مصالح پای کار (وارده، مصرفی و مانده روزانه)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width: 5%;">ردیف</th>
              <th style="text-align: right;">نام و مشخصات مصالح</th>
              <th style="width: 10%;">واحد</th>
              <th style="width: 12%;">وارده پای کار</th>
              <th style="width: 12%;">مصرف روزانه</th>
              <th style="width: 12%;">تغییر خالص روز</th>
              <th style="width: 16%;">شماره حواله / سند</th>
              ${showCostCols ? `<th style="width: 15%;">بهای مستقیم (${escapeHtml(currency)})</th>` : ''}
            </tr>
          </thead>
          <tbody>
            ${
              mats.length > 0
                ? mats
                    .map((m, idx) => {
                      const delta = Number(m.receivedQty || 0) - Number(m.consumedQty || 0);
                      return `
                    <tr>
                      <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                      <td class="desc-cell strong">${escapeHtml(m.materialName || '---')}</td>
                      <td class="center-cell">${escapeHtml(m.unit || '---')}</td>
                      <td class="num-cell">${formatFaNumber(m.receivedQty || 0, 2)}</td>
                      <td class="num-cell strong">${formatFaNumber(m.consumedQty || 0, 2)}</td>
                      <td class="num-cell">${delta > 0 ? '+' : ''}${formatFaNumber(delta, 2)}</td>
                      <td class="center-cell mono-code">${escapeHtml(getMaterialRef(m))}</td>
                      ${showCostCols ? `<td class="num-cell">${formatFaCurrency(m.directCost || 0)}</td>` : ''}
                    </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="${showCostCols ? 8 : 7}" class="empty-cell">ورود یا مصرف مصالح برای این روز ثبت نشده است.</td></tr>`
            }
          </tbody>
        </table>
      </section>
    `);
  }

  // 7. Problems & Obstacles
  if (config.includeProblems) {
    const probs = r.problems || [];
    if (probs.length > 0) {
      sections.push(`
        <section class="block-gap">
          <div class="section-bar">${formatFaNumber(sectionIdx++)}. موانع اجرایی، مشکلات کارگاهی و ساعات توقف ثبت‌شده</div>
          <table class="formal-table compact-table">
            <thead>
              <tr>
                <th style="width: 5%;">ردیف</th>
                <th style="width: 18%;">دسته‌بندی مانع</th>
                <th style="text-align: right;">شرح مشکل / مانع اجرایی</th>
                <th style="width: 13%;">شدت اثرگذاری</th>
                <th style="width: 11%;">توقف (ساعت)</th>
                <th style="width: 12%;">وضعیت</th>
              </tr>
            </thead>
            <tbody>
              ${probs
                .map(
                  (p, idx) => `
                <tr class="${!p.resolved ? 'deduction-row' : ''}">
                  <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                  <td class="center-cell"><span class="type-tag">${escapeHtml(getProblemCategoryLabel(p.category))}</span></td>
                  <td class="desc-cell strong">${escapeHtml(p.description || '---')}</td>
                  <td class="center-cell"><span class="type-tag ${p.impact === 'HIGH' ? 'type-deduction' : p.impact === 'MEDIUM' ? 'type-starred' : ''}">${escapeHtml(getProblemImpactLabel(p.impact))}</span></td>
                  <td class="num-cell strong">${formatFaNumber(p.stoppageHours || 0, 1)}</td>
                  <td class="center-cell"><span class="type-tag ${p.resolved ? 'type-invoice' : 'type-deduction'}">${p.resolved ? 'رفع‌شده' : 'باز / فعال'}</span></td>
                </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </section>
      `);
    }
  }

  // 8. Photo Gallery (2-column structured grid)
  if (config.includePhotos && r.photos && r.photos.length > 0) {
    sections.push(`
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sectionIdx++)}. مستندات تصویری و گزارش مصور کارگاه (${formatFaNumber(r.photos.length)} تصویر)</div>
        <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; border: 1px solid #334155; border-top: none; padding: 8px; background: #ffffff;">
          ${r.photos
            .map(
              (ph, idx) => `
            <div class="keep-together" style="border: 1px solid #94a3b8; background: #f8fafc; padding: 6px; display: flex; flex-direction: column; gap: 5px;">
              <div style="height: 155px; background: #0f172a; display: flex; align-items: center; justify-content: center; overflow: hidden; border: 1px solid #cbd5e1;">
                <img src="${ph.dataUrl}" alt="${escapeHtml(ph.caption || `تصویر ${idx + 1}`)}" style="width: 100%; height: 100%; object-fit: cover;" />
              </div>
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 7.4pt;">
                <span class="type-tag">${escapeHtml(getPhotoCategoryLabel(ph.category))}</span>
                <span class="num-inline" style="color: #475569; font-weight: 600;">${escapeHtml(ph.takenDate || r.date || '---')}</span>
              </div>
              <div style="font-size: 7.8pt; font-weight: 700; color: #0f172a; line-height: 1.4;">${escapeHtml(ph.caption || `تصویر مستند شماره ${formatFaNumber(idx + 1)}`)}</div>
              ${ph.location ? `<div style="font-size: 7pt; color: #475569;">موقعیت: ${escapeHtml(ph.location)}</div>` : ''}
            </div>`,
            )
            .join('')}
        </div>
      </section>
    `);
  }

  return sections.join('');
};

const buildSummaryPeriodicHtml = (
  project: Project | undefined,
  data: ExecutionComputedWorkspace,
): string => {
  const currency = project?.currency || 'ریال';
  const ct = data.contractType;
  const k = data.kpis;

  const kpiSection = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. شاخص‌های کلان عملیاتی دوره (${escapeHtml(data.periodRangeLabel)})</div>
      <div class="kpi-grid-4" style="margin-top: 6px;">
        <div class="kpi-box">
          <div class="kpi-lbl">گزارشات روزانه ثبت‌شده</div>
          <div class="kpi-val">${formatFaNumber(k.totalReports)} (${formatFaNumber(k.approvedReports)} مصوب)</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">کارکرد نیروی انسانی</div>
          <div class="kpi-val">${formatFaNumber(k.totalManDays)} نفر-روز | ${formatFaNumber(k.totalManHours)} ساعت</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">کارکرد ماشین‌آلات</div>
          <div class="kpi-val">${formatFaNumber(k.totalMachineActiveHours, 1)} فعال | ${formatFaNumber(k.totalMachineStandbyHours, 1)} Standby</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">ساعات کار مفید / توقف</div>
          <div class="kpi-val">${formatFaNumber(k.totalEffectiveHours, 1)} مفید | ${formatFaNumber(k.totalStoppageHours, 1)} توقف</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">روزهای ایمن HSE</div>
          <div class="kpi-val">${formatFaNumber(k.safeHseDays)} ایمن / ${formatFaNumber(k.incidentDays)} حادثه</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">حاضرین آموزش TBT</div>
          <div class="kpi-val">${formatFaNumber(k.totalTbtAttendees)} نفر</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">موانع کارگاهی (باز / رفع‌شده)</div>
          <div class="kpi-val">${formatFaNumber(k.openIssuesCount)} باز / ${formatFaNumber(k.resolvedIssuesCount)} رفع‌شده</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">مستندات تصویری پیوست</div>
          <div class="kpi-val">${formatFaNumber(k.totalPhotosCount)} تصویر</div>
        </div>
      </div>
    </section>
  `;

  const reportsTable = `
    <section class="block-gap">
      <div class="section-bar">۲. دفتر روزنگار گزارشات کارگاهی در بازه انتخابی (${formatFaNumber(data.scopedReports.length)} گزارش)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="width: 11%;">شماره گزارش</th>
            <th style="width: 9%;">تاریخ</th>
            <th style="width: 13%;">جوی / دما / شیفت</th>
            <th style="width: 9%;">مفید / توقف</th>
            <th style="width: 10%;">نیرو (نفر/ساعت)</th>
            <th style="width: 10%;">ماشین (فعال)</th>
            <th style="width: 9%;">HSE / TBT</th>
            <th style="text-align: right;">خلاصه عملیات اجرایی</th>
            <th style="width: 11%;">وضعیت تایید</th>
          </tr>
        </thead>
        <tbody>
          ${
            data.scopedReports.length > 0
              ? data.scopedReports
                  .map((r, idx) => {
                    const md = (r.labor || []).reduce((s, l) => s + Number(l.count || 0), 0);
                    const mh = (r.labor || []).reduce((s, l) => s + Number(l.count || 0) * Number(l.workHours || 0), 0);
                    const ma = (r.machinery || []).reduce((s, m) => s + Number(m.activeHours || 0), 0);
                    const stp =
                      Number(r.stoppageHours || 0) +
                      (r.problems || []).reduce((s, p) => s + Number(p.stoppageHours || 0), 0);
                    const snippet = (r.description || '').trim();
                    return `
                  <tr class="${r.status === WorkflowStatus.REJECTED ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell mono-code">${escapeHtml(r.reportNumber || '---')}</td>
                    <td class="num-cell">${escapeHtml(r.date || '---')}</td>
                    <td class="center-cell">${escapeHtml(r.weather || 'آفتابی')} (${formatFaNumber(r.minTemp ?? 0)}°/${formatFaNumber(r.maxTemp ?? 0)}°)<div class="row-subnote">${escapeHtml(getShiftLabel(r.dayShift))}</div></td>
                    <td class="num-cell">${formatFaNumber(r.effectiveWorkHours ?? 8, 1)} / ${formatFaNumber(stp, 1)}</td>
                    <td class="num-cell">${formatFaNumber(md)} / ${formatFaNumber(mh)}</td>
                    <td class="num-cell">${formatFaNumber(ma, 1)} س</td>
                    <td class="center-cell">${escapeHtml(getHseStatusLabel(r.hseStatus))}<div class="row-subnote">TBT: ${formatFaNumber(r.toolboxTalkCount || 0)}</div></td>
                    <td class="desc-cell">${escapeHtml(snippet.length > 130 ? `${snippet.slice(0, 130)}...` : snippet || '---')}</td>
                    <td class="center-cell"><span class="status-text">${escapeHtml(WorkflowService.getStatusLabel(r.status) || '---')}</span></td>
                  </tr>`;
                  })
                  .join('')
              : `<tr><td colspan="10" class="empty-cell">هیچ گزارش روزانه‌ای در این دامنه یافت نشد.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `;

  const workItemsSection = `
    <section class="block-gap">
      <div class="section-bar">۳. تجمیع کارکردهای اجرایی دوره بر اساس ساختار پیمان (${escapeHtml(data.contractBadge)})</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 11%;">کد ردیف / سرفصل</th>
            <th style="text-align: right;">شرح عملیات اجرایی</th>
            <th style="width: 8%;">واحد</th>
            <th style="width: 10%;">مجموع مقدار</th>
            ${ct === 'CBS' ? `<th style="width: 9%;">پیشرفت گره</th><th style="width: 9%;">وزن پروژه</th>` : ''}
            ${ct === 'LUMP_SUM' ? `<th style="width: 9%;">وزن مایلستون</th><th style="width: 13%;">وضعیت گیت</th>` : ''}
            ${ct === 'COST_PLUS' ? `<th style="width: 13%;">هزینه واقعی (${escapeHtml(currency)})</th><th style="width: 12%;">کارمزد (${escapeHtml(currency)})</th>` : ''}
            <th style="width: 18%; text-align: right;">جبهه‌های کاری</th>
          </tr>
        </thead>
        <tbody>
          ${
            data.cumulativeWorkItems.length > 0
              ? data.cumulativeWorkItems
                  .map(
                    (w, idx) => `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell mono-code">${escapeHtml(w.code)}</td>
                    <td class="desc-cell strong">${escapeHtml(w.description)}</td>
                    <td class="center-cell">${escapeHtml(w.unit)}</td>
                    <td class="num-cell strong">${formatFaNumber(w.quantity, 2)}</td>
                    ${ct === 'CBS' ? `<td class="num-cell strong">${formatFaNumber(w.nodeProgressPercent, 2)}٪</td><td class="num-cell">${formatFaNumber(w.weightPercent, 2)}٪</td>` : ''}
                    ${ct === 'LUMP_SUM' ? `<td class="num-cell strong">${formatFaNumber(w.weightPercent, 2)}٪</td><td class="center-cell"><span class="type-tag">${escapeHtml(getMilestoneStatusLabel(w.milestoneStatus))}</span></td>` : ''}
                    ${ct === 'COST_PLUS' ? `<td class="num-cell">${formatFaCurrency(w.actualCost)}</td><td class="num-cell strong">${formatFaCurrency(w.estimatedFee)}</td>` : ''}
                    <td class="desc-cell">${escapeHtml(w.locations.slice(0, 3).join('، ') || '---')}</td>
                  </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="${ct === 'FEHREST_BAHA' ? 6 : 8}" class="empty-cell">کارکرد تجمیعی در این بازه ثبت نشده است.</td></tr>`
          }
        </tbody>
        ${
          ct === 'COST_PLUS' && data.cumulativeWorkItems.length > 0
            ? `<tfoot class="subtotal-footer">
                <tr class="grand-row">
                  <td colspan="5" style="text-align: left;">جمع کل هزینه واقعی و کارمزد دوره (مدیریت پیمان):</td>
                  <td class="num-cell">${formatFaCurrency(data.costPlusSummary.totalActualCost)}</td>
                  <td class="num-cell">${formatFaCurrency(data.costPlusSummary.totalEstimatedFee)}</td>
                  <td class="center-cell">قابل پرداخت: ${formatFaCurrency(data.costPlusSummary.reimbursableTotal)}</td>
                </tr>
              </tfoot>`
            : ''
        }
      </table>
    </section>
  `;

  return `${kpiSection}${reportsTable}${workItemsSection}`;
};

const buildMaterialsBalanceHtml = (
  project: Project | undefined,
  data: ExecutionComputedWorkspace,
): string => {
  const currency = project?.currency || 'ریال';
  const isCostPlus = data.contractType === 'COST_PLUS';
  const totalTypes = data.unifiedMaterials.length;
  const totalMivCount = data.unifiedMaterials.filter((m) => m.hasMivQuota).length;
  const totalSiteRec = data.unifiedMaterials.reduce((s, m) => s + m.siteReceivedQty, 0);
  const totalSiteCons = data.unifiedMaterials.reduce((s, m) => s + m.siteConsumedQty, 0);

  const kpisHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. خلاصه وضعیت انبار، سهمیه‌های دفتر فنی و مصرف کارگاهی</div>
      <div class="kpi-grid-4" style="margin-top: 6px;">
        <div class="kpi-box">
          <div class="kpi-lbl">تعداد اقلام مصالح پایش‌شده</div>
          <div class="kpi-val">${formatFaNumber(totalTypes)} قلم</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">اقلام دارای سهمیه حواله MIV</div>
          <div class="kpi-val">${formatFaNumber(totalMivCount)} قلم</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">مجموع وارده پای کار</div>
          <div class="kpi-val">${formatFaNumber(totalSiteRec, 2)}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">مجموع مصرفی پای کار</div>
          <div class="kpi-val">${formatFaNumber(totalSiteCons, 2)}</div>
        </div>
      </div>
    </section>
  `;

  const balanceTable = `
    <section class="block-gap">
      <div class="section-bar">۲. جدول جامع تراز مصالح (انطباق MRS / MIV / MRV و مصرف روزانه کارگاه)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="text-align: right;">نام و مشخصات مصالح</th>
            <th style="width: 7%;">واحد</th>
            <th style="width: 10%;">ورودی MRS</th>
            <th style="width: 10%;">حواله MIV</th>
            <th style="width: 9%;">برگشت MRV</th>
            <th style="width: 10%;">سهمیه خالص</th>
            <th style="width: 10%;">وارده پای کار</th>
            <th style="width: 10%;">مصرف‌شده</th>
            <th style="width: 11%;" class="highlight-col">مانده مجاز / پای کار</th>
            <th style="width: 11%;">وضعیت انطباق</th>
          </tr>
        </thead>
        <tbody>
          ${
            data.unifiedMaterials.length > 0
              ? data.unifiedMaterials
                  .map((m, idx) => {
                    const isLow = m.hasMivQuota && m.netQuota > 0 && m.remainingBalance / m.netQuota <= 0.15;
                    const isDeficit = m.remainingBalance < 0;
                    return `
                  <tr class="${isDeficit ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="desc-cell strong">${escapeHtml(m.materialName)}${m.mrsSerials.length > 0 ? `<div class="row-subnote">MRS: ${escapeHtml(m.mrsSerials.slice(0, 3).join('، '))}</div>` : ''}</td>
                    <td class="center-cell">${escapeHtml(m.unit)}</td>
                    <td class="num-cell">${m.mrsInboundQty > 0 ? formatFaNumber(m.mrsInboundQty, 2) : '---'}</td>
                    <td class="num-cell">${m.hasMivQuota ? formatFaNumber(m.mivIssuedQty, 2) : '---'}</td>
                    <td class="num-cell">${m.mrvReturnedQty > 0 ? formatFaNumber(m.mrvReturnedQty, 2) : '۰'}</td>
                    <td class="num-cell strong">${m.hasMivQuota ? formatFaNumber(m.netQuota, 2) : '---'}</td>
                    <td class="num-cell">${formatFaNumber(m.siteReceivedQty, 2)}</td>
                    <td class="num-cell strong">${formatFaNumber(m.siteConsumedQty, 2)}</td>
                    <td class="num-cell strong highlight-col">${formatFaNumber(m.remainingBalance, 2)}</td>
                    <td class="center-cell"><span class="type-tag ${isDeficit ? 'type-deduction' : isLow ? 'type-starred' : 'type-invoice'}">${isDeficit ? 'کسری / مغایرت' : isLow ? 'آستانه اتمام' : 'متعادل'}</span></td>
                  </tr>`;
                  })
                  .join('')
              : `<tr><td colspan="11" class="empty-cell">هیچ قلم مصالحی در حواله‌ها یا گزارشات کارگاه ثبت نشده است.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `;

  const ledgerTable = `
    <section class="block-gap">
      <div class="section-bar">۳. کاردکس و دفتر روزنگار ورود و مصرف مصالح کارگاه (${formatFaNumber(data.scopedMaterialLedger.length)} ردیف تراکنش)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="width: 10%;">تاریخ</th>
            <th style="width: 11%;">شماره گزارش</th>
            <th style="text-align: right;">نام مصالح</th>
            <th style="width: 8%;">واحد</th>
            <th style="width: 10%;">وارده روز</th>
            <th style="width: 10%;">مصرف روز</th>
            <th style="width: 10%;">مانده تجمعی</th>
            <th style="width: 12%;">سند / حواله</th>
            ${isCostPlus ? `<th style="width: 13%;">بهای مستقیم (${escapeHtml(currency)})</th>` : ''}
          </tr>
        </thead>
        <tbody>
          ${
            data.scopedMaterialLedger.length > 0
              ? data.scopedMaterialLedger
                  .map(
                    (row, idx) => `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="num-cell">${escapeHtml(row.date || '---')}</td>
                    <td class="center-cell mono-code">${escapeHtml(row.reportNumber || '---')}</td>
                    <td class="desc-cell strong">${escapeHtml(row.materialName || '---')}</td>
                    <td class="center-cell">${escapeHtml(row.unit || '---')}</td>
                    <td class="num-cell">${formatFaNumber(row.receivedQty || 0, 2)}</td>
                    <td class="num-cell strong">${formatFaNumber(row.consumedQty || 0, 2)}</td>
                    <td class="num-cell strong highlight-col">${formatFaNumber(row.cumulativeBalance, 2)}</td>
                    <td class="center-cell mono-code">${escapeHtml(getMaterialRef(row))}</td>
                    ${isCostPlus ? `<td class="num-cell">${formatFaCurrency(row.directCost || 0)}</td>` : ''}
                  </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="${isCostPlus ? 10 : 9}" class="empty-cell">تراکنش روزانه مصالحی در این بازه ثبت نشده است.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `;

  return `${kpisHtml}${balanceTable}${ledgerTable}`;
};

const buildResourcesFleetHtml = (
  project: Project | undefined,
  data: ExecutionComputedWorkspace,
): string => {
  const currency = project?.currency || 'ریال';
  const isCostPlus = data.contractType === 'COST_PLUS';
  const totalFleetHrs = data.kpis.totalMachineActiveHours + data.kpis.totalMachineStandbyHours;
  const overallUtil =
    totalFleetHrs > 0
      ? Number(((data.kpis.totalMachineActiveHours / totalFleetHrs) * 100).toFixed(1))
      : 0;

  const kpisHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. شاخص‌های تجمیعی بسیج نیرو و راندمان ناوگان ماشین‌آلات (${escapeHtml(data.periodRangeLabel)})</div>
      <div class="kpi-grid-4" style="margin-top: 6px;">
        <div class="kpi-box">
          <div class="kpi-lbl">پیمانکاران جزء و اکیپ‌ها</div>
          <div class="kpi-val">${formatFaNumber(data.subcontractorSummary.length)} سازمان / اکیپ</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">کل نفر-روز / نفر-ساعت</div>
          <div class="kpi-val">${formatFaNumber(data.kpis.totalManDays)} روز | ${formatFaNumber(data.kpis.totalManHours)} ساعت</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">انواع ماشین‌آلات فعال</div>
          <div class="kpi-val">${formatFaNumber(data.fleetSummary.length)} رده دستگاه</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">ضریب بهره‌وری ناوگان</div>
          <div class="kpi-val">${formatFaNumber(overallUtil, 1)}٪</div>
        </div>
      </div>
    </section>
  `;

  const subTable = `
    <section class="block-gap">
      <div class="section-bar">۲. عملکرد و حضور نیروی انسانی به تفکیک پیمانکاران جزء و سازمان‌ها</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="text-align: right;">نام سازمان / پیمانکار جزء</th>
            <th style="width: 11%;">روزهای حضور</th>
            <th style="width: 12%;">جمع نفر-روز</th>
            <th style="width: 13%;">جمع نفر-ساعت</th>
            <th style="width: 28%; text-align: right;">تخصص‌ها و رده‌های شغلی</th>
            ${isCostPlus ? `<th style="width: 15%;">جمع دستمزد (${escapeHtml(currency)})</th>` : ''}
          </tr>
        </thead>
        <tbody>
          ${
            data.subcontractorSummary.length > 0
              ? data.subcontractorSummary
                  .map(
                    (s, idx) => `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="desc-cell strong">${escapeHtml(s.orgName)}</td>
                    <td class="num-cell">${formatFaNumber(s.activeDays)} روز</td>
                    <td class="num-cell strong">${formatFaNumber(s.manDays)}</td>
                    <td class="num-cell strong highlight-col">${formatFaNumber(s.manHours, 1)}</td>
                    <td class="desc-cell">${escapeHtml(s.rolesList.slice(0, 5).join('، ') || '---')}</td>
                    ${isCostPlus ? `<td class="num-cell">${formatFaCurrency(s.wageCost)}</td>` : ''}
                  </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="${isCostPlus ? 7 : 6}" class="empty-cell">آمار نیروی انسانی برای این بازه ثبت نشده است.</td></tr>`
          }
        </tbody>
        ${
          data.subcontractorSummary.length > 0
            ? `<tfoot class="subtotal-footer">
                <tr class="grand-row">
                  <td colspan="3" style="text-align: left;">جمع کل نیروی انسانی کارگاه:</td>
                  <td class="num-cell">${formatFaNumber(data.kpis.totalManDays)}</td>
                  <td class="num-cell">${formatFaNumber(data.kpis.totalManHours, 1)}</td>
                  <td class="center-cell">---</td>
                  ${isCostPlus ? `<td class="num-cell">${formatFaCurrency(data.costPlusSummary.laborWageCost)}</td>` : ''}
                </tr>
              </tfoot>`
            : ''
        }
      </table>
    </section>
  `;

  const tradeTable = `
    <section class="block-gap">
      <div class="section-bar">۳. تفکیک کارکرد نیروی انسانی بر اساس تخصص و رده شغلی</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="text-align: right;">تخصص / رده شغلی</th>
            <th style="width: 13%;">جمع نفر-روز</th>
            <th style="width: 14%;">جمع نفر-ساعت</th>
            <th style="width: 30%; text-align: right;">پیمانکاران تامین‌کننده</th>
            ${isCostPlus ? `<th style="width: 16%;">دستمزد تجمیعی (${escapeHtml(currency)})</th>` : ''}
          </tr>
        </thead>
        <tbody>
          ${
            data.tradeSummary.length > 0
              ? data.tradeSummary
                  .map(
                    (t, idx) => `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="desc-cell strong">${escapeHtml(t.role)}</td>
                    <td class="num-cell">${formatFaNumber(t.manDays)}</td>
                    <td class="num-cell strong">${formatFaNumber(t.manHours, 1)}</td>
                    <td class="desc-cell">${escapeHtml(t.orgs.slice(0, 4).join('، ') || '---')}</td>
                    ${isCostPlus ? `<td class="num-cell">${formatFaCurrency(t.wageCost)}</td>` : ''}
                  </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="${isCostPlus ? 6 : 5}" class="empty-cell">داده‌ای برای تخصص‌ها ثبت نشده است.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `;

  const fleetTable = `
    <section class="block-gap">
      <div class="section-bar">۴. تحلیل بهره‌وری ناوگان ماشین‌آلات کارگاهی (ساعت فعال، Standby و خرابی)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="text-align: right;">نوع دستگاه و ماشین‌آلات</th>
            <th style="width: 9%;">اوج تعداد</th>
            <th style="width: 10%;">دستگاه-روز</th>
            <th style="width: 11%;">ساعت فعال</th>
            <th style="width: 11%;">ساعت Standby</th>
            <th style="width: 11%;" class="highlight-col">ضریب بهره‌وری</th>
            <th style="width: 10%;">روز خرابی/تعمیر</th>
            ${isCostPlus ? `<th style="width: 14%;">اجاره تجمیعی (${escapeHtml(currency)})</th>` : ''}
          </tr>
        </thead>
        <tbody>
          ${
            data.fleetSummary.length > 0
              ? data.fleetSummary
                  .map(
                    (fl, idx) => `
                  <tr class="${fl.breakdownDays > 0 ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="desc-cell strong">${escapeHtml(fl.machineType)}</td>
                    <td class="num-cell">${formatFaNumber(fl.peakCount)}</td>
                    <td class="num-cell">${formatFaNumber(fl.machineDays)}</td>
                    <td class="num-cell strong">${formatFaNumber(fl.activeHours, 1)}</td>
                    <td class="num-cell">${formatFaNumber(fl.standbyHours, 1)}</td>
                    <td class="num-cell strong highlight-col">${formatFaNumber(fl.utilizationPct, 1)}٪</td>
                    <td class="num-cell">${formatFaNumber(fl.breakdownDays)}</td>
                    ${isCostPlus ? `<td class="num-cell">${formatFaCurrency(fl.rentalCost)}</td>` : ''}
                  </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="${isCostPlus ? 9 : 8}" class="empty-cell">آمار ماشین‌آلات در این بازه ثبت نشده است.</td></tr>`
          }
        </tbody>
        ${
          data.fleetSummary.length > 0
            ? `<tfoot class="subtotal-footer">
                <tr class="grand-row">
                  <td colspan="4" style="text-align: left;">جمع کل کارکرد ناوگان ماشین‌آلات:</td>
                  <td class="num-cell">${formatFaNumber(data.kpis.totalMachineActiveHours, 1)}</td>
                  <td class="num-cell">${formatFaNumber(data.kpis.totalMachineStandbyHours, 1)}</td>
                  <td class="num-cell">${formatFaNumber(overallUtil, 1)}٪</td>
                  <td class="center-cell">---</td>
                  ${isCostPlus ? `<td class="num-cell">${formatFaCurrency(data.costPlusSummary.machineryRentalCost)}</td>` : ''}
                </tr>
              </tfoot>`
            : ''
        }
      </table>
    </section>
  `;

  return `${kpisHtml}${subTable}${tradeTable}${fleetTable}`;
};

const buildStoppagesHseHtml = (data: ExecutionComputedWorkspace): string => {
  const k = data.kpis;
  const kpisHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. شاخص‌های توقفات، موانع اجرایی و انضباط ایمنی (مستندات پشتیبان ادعای تاخیر و HSE)</div>
      <div class="kpi-grid-4" style="margin-top: 6px;">
        <div class="kpi-box">
          <div class="kpi-lbl">مجموع ساعات توقف کارگاه</div>
          <div class="kpi-val">${formatFaNumber(k.totalStoppageHours, 1)} ساعت</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">موانع باز در انتظار رفع</div>
          <div class="kpi-val">${formatFaNumber(k.openIssuesCount)} مورد</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">موانع حل‌شده دوره</div>
          <div class="kpi-val">${formatFaNumber(k.resolvedIssuesCount)} مورد</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">روزهای ایمن / حاضرین TBT</div>
          <div class="kpi-val">${formatFaNumber(k.safeHseDays)} روز ایمن | ${formatFaNumber(k.totalTbtAttendees)} نفر</div>
        </div>
      </div>
    </section>
  `;

  const stoppageTable = `
    <section class="block-gap">
      <div class="section-bar">۲. جدول تفکیک علل و ساعات توقف کارگاه (مبنای تحلیل تاخیرات مجاز و غیرمجاز)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 6%;">ردیف</th>
            <th style="text-align: right;">علت و دسته‌بندی توقف</th>
            <th style="width: 14%;">تعداد وقوع</th>
            <th style="width: 18%;">مجموع ساعات توقف</th>
            <th style="width: 18%;" class="highlight-col">سهم از کل توقفات</th>
          </tr>
        </thead>
        <tbody>
          ${data.stoppageBreakdown
            .map(
              (st, idx) => `
            <tr class="${st.hours > 0 ? '' : 'tinted-special-row'}">
              <td class="num-cell">${formatFaNumber(idx + 1)}</td>
              <td class="desc-cell strong">${escapeHtml(st.label)}</td>
              <td class="num-cell">${formatFaNumber(st.count)}</td>
              <td class="num-cell strong">${formatFaNumber(st.hours, 1)} ساعت</td>
              <td class="num-cell highlight-col">${formatFaNumber(st.sharePercent, 1)}٪</td>
            </tr>`,
            )
            .join('')}
        </tbody>
        <tfoot class="subtotal-footer">
          <tr class="grand-row">
            <td colspan="2" style="text-align: left;">جمع کل ساعات توقف ثبت‌شده در بازه گزارش:</td>
            <td class="num-cell">${formatFaNumber(data.stoppageBreakdown.reduce((s, x) => s + x.count, 0))}</td>
            <td class="num-cell">${formatFaNumber(k.totalStoppageHours, 1)} ساعت</td>
            <td class="num-cell">${k.totalStoppageHours > 0 ? '۱۰۰٫۰٪' : '۰٫۰٪'}</td>
          </tr>
        </tfoot>
      </table>
    </section>
  `;

  const problemsTable = `
    <section class="block-gap">
      <div class="section-bar">۳. دفتر ثبت موانع، مشکلات کارگاهی و اقدامات اصلاحی (${formatFaNumber(data.problemsLog.length)} مورد)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="width: 10%;">تاریخ</th>
            <th style="width: 11%;">شماره گزارش</th>
            <th style="width: 16%;">دسته‌بندی مانع</th>
            <th style="text-align: right;">شرح مانع و مشکل اجرایی</th>
            <th style="width: 12%;">شدت اثرگذاری</th>
            <th style="width: 9%;">توقف (س)</th>
            <th style="width: 10%;">وضعیت</th>
          </tr>
        </thead>
        <tbody>
          ${
            data.problemsLog.length > 0
              ? data.problemsLog
                  .map(
                    (row, idx) => `
                  <tr class="${!row.problem.resolved ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="num-cell">${escapeHtml(row.reportDate || '---')}</td>
                    <td class="center-cell mono-code">${escapeHtml(row.reportNumber || '---')}</td>
                    <td class="center-cell"><span class="type-tag">${escapeHtml(getProblemCategoryLabel(row.problem.category))}</span></td>
                    <td class="desc-cell strong">${escapeHtml(row.problem.description || '---')}</td>
                    <td class="center-cell"><span class="type-tag ${row.problem.impact === 'HIGH' ? 'type-deduction' : row.problem.impact === 'MEDIUM' ? 'type-starred' : ''}">${escapeHtml(getProblemImpactLabel(row.problem.impact))}</span></td>
                    <td class="num-cell strong">${formatFaNumber(row.problem.stoppageHours || 0, 1)}</td>
                    <td class="center-cell"><span class="type-tag ${row.problem.resolved ? 'type-invoice' : 'type-deduction'}">${row.problem.resolved ? 'رفع‌شده' : 'باز / فعال'}</span></td>
                  </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="8" class="empty-cell">هیچ مانع یا مشکل اجرایی در این بازه ثبت نشده است.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `;

  const hseRegister = `
    <section class="block-gap">
      <div class="section-bar">۴. روزنگار وضعیت ایمنی (HSE)، آموزش‌های آغاز کار (TBT) و شرایط جوی کارگاه</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 11%;">تاریخ</th>
            <th style="width: 12%;">شماره گزارش</th>
            <th style="width: 16%;">شرایط جوی و دما</th>
            <th style="width: 11%;">ساعات مفید</th>
            <th style="width: 11%;">توقف عمومی</th>
            <th style="width: 16%;">وضعیت ایمنی HSE</th>
            <th style="width: 10%;">حاضرین TBT</th>
          </tr>
        </thead>
        <tbody>
          ${
            data.nonRejectedScopedReports.length > 0
              ? data.nonRejectedScopedReports
                  .map(
                    (r, idx) => `
                  <tr class="${r.hseStatus && r.hseStatus !== 'SAFE' ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="num-cell">${escapeHtml(r.date || '---')}</td>
                    <td class="center-cell mono-code">${escapeHtml(r.reportNumber || '---')}</td>
                    <td class="center-cell">${escapeHtml(r.weather || 'آفتابی')} (${formatFaNumber(r.minTemp ?? 0)}° تا ${formatFaNumber(r.maxTemp ?? 0)}°)</td>
                    <td class="num-cell">${formatFaNumber(r.effectiveWorkHours ?? 8, 1)} س</td>
                    <td class="num-cell">${formatFaNumber(r.stoppageHours || 0, 1)} س</td>
                    <td class="center-cell"><span class="type-tag ${r.hseStatus && r.hseStatus !== 'SAFE' ? 'type-deduction' : 'type-invoice'}">${escapeHtml(getHseStatusLabel(r.hseStatus))}</span></td>
                    <td class="num-cell strong">${formatFaNumber(r.toolboxTalkCount || 0)} نفر</td>
                  </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="8" class="empty-cell">گزارشی در این بازه جهت پایش HSE وجود ندارد.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `;

  return `${kpisHtml}${stoppageTable}${problemsTable}${hseRegister}`;
};

const buildProgressContractHtml = (
  project: Project | undefined,
  data: ExecutionComputedWorkspace,
): string => {
  const currency = project?.currency || 'ریال';
  const ct = data.contractType;
  let contractIntelHtml = '';

  if (ct === 'COST_PLUS') {
    const cp = data.costPlusSummary;
    contractIntelHtml = `
      <section class="keep-together block-gap">
        <div class="section-bar">۱. تراز مالی و پایش مصرف بودجه قرارداد مدیریت پیمان / امانی (Cost-Plus)</div>
        <div class="kpi-grid-4" style="margin-top: 6px;">
          <div class="kpi-box">
            <div class="kpi-lbl">جمع هزینه‌های واقعی سرفصل‌ها (${escapeHtml(currency)})</div>
            <div class="kpi-val">${formatFaCurrency(cp.totalActualCost)}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">کارمزد تخمینی پیمانکار (${formatFaNumber(cp.defaultFeePercent, 1)}٪)</div>
            <div class="kpi-val">${formatFaCurrency(cp.totalEstimatedFee)}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">جمع کل قابل بازپرداخت (${escapeHtml(currency)})</div>
            <div class="kpi-val">${formatFaCurrency(cp.reimbursableTotal)}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">نرخ مصرف سقف بودجه پیمان</div>
            <div class="kpi-val">${formatFaNumber(cp.budgetBurnPercent, 1)}٪</div>
          </div>
        </div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="text-align: right;">سرفصل هزینه‌های مستقیم مدیریت پیمان</th>
              <th style="width: 24%;">مبلغ ثبت‌شده (${escapeHtml(currency)})</th>
              <th style="width: 18%;">سهم از کل هزینه</th>
            </tr>
          </thead>
          <tbody>
            ${[
              { key: 'LABOR_SUBCONTRACTOR', label: 'دستمزد نیروی انسانی و پیمانکاران جزء' },
              { key: 'MATERIAL', label: 'خرید و تامین مصالح و متریال مستقیم' },
              { key: 'MACHINERY', label: 'اجاره و کارکرد ماشین‌آلات و تجهیزات' },
              { key: 'OVERHEAD_PETTY_CASH', label: 'سربار کارگاهی و تنخواه اجرایی' },
            ]
              .map((cat) => {
                const val = cp.costByCategory[cat.key] || 0;
                const share = cp.totalActualCost > 0 ? (val / cp.totalActualCost) * 100 : 0;
                return `
                  <tr>
                    <td class="desc-cell strong">${cat.label}</td>
                    <td class="num-cell strong">${formatFaCurrency(val)}</td>
                    <td class="num-cell">${formatFaNumber(share, 1)}٪</td>
                  </tr>`;
              })
              .join('')}
          </tbody>
          <tfoot class="subtotal-footer">
            <tr class="grand-row">
              <td style="text-align: left;">جمع کل هزینه‌های مستقیم + کارمزد (سقف بودجه: ${cp.contractBudget > 0 ? formatFaCurrency(cp.contractBudget) : 'ثبت نشده'}):</td>
              <td class="num-cell">${formatFaCurrency(cp.reimbursableTotal)}</td>
              <td class="num-cell">۱۰۰٫۰٪</td>
            </tr>
          </tfoot>
        </table>
      </section>
    `;
  } else if (ct === 'LUMP_SUM') {
    const ls = data.lumpSumSummary;
    contractIntelHtml = `
      <section class="keep-together block-gap">
        <div class="section-bar">۱. پایش مراحل پرداخت و گیت‌های تحقق مایلستون قرارداد سرجمع (Lump-Sum)</div>
        <div class="kpi-grid-4" style="margin-top: 6px;">
          <div class="kpi-box">
            <div class="kpi-lbl">وزن تجمعی محقق‌شده</div>
            <div class="kpi-val">${formatFaNumber(ls.totalAchievedWeight, 2)}٪</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">مایلستون‌های تایید و ابلاغ‌شده</div>
            <div class="kpi-val">${formatFaNumber(ls.milestoneVerified)} گیت</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">مایلستون‌های محقق (در انتظار تایید)</div>
            <div class="kpi-val">${formatFaNumber(ls.milestoneAchieved)} گیت</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">مایلستون‌های در حال اجرا</div>
            <div class="kpi-val">${formatFaNumber(ls.milestoneInProgress)} گیت</div>
          </div>
        </div>
      </section>
    `;
  } else {
    const cbs = data.cbsSummary;
    contractIntelHtml = `
      <section class="keep-together block-gap">
        <div class="section-bar">۱. خلاصه وضعیت پیشرفت فیزیکی و انحراف مقادیر (${escapeHtml(data.contractBadge)})</div>
        <div class="kpi-grid-4" style="margin-top: 6px;">
          <div class="kpi-box">
            <div class="kpi-lbl">تعداد اقلام / گره‌های تحت پایش</div>
            <div class="kpi-val">${formatFaNumber(cbs.trackedNodesCount)} ردیف</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">${ct === 'CBS' ? 'وزن ثبت‌شده ساختار شکست' : 'میانگین پیشرفت فیزیکی'}</div>
            <div class="kpi-val">${formatFaNumber(ct === 'CBS' ? cbs.totalCbsWeightLogged : cbs.avgProgressPercent, 1)}٪</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">ردیف‌های بالای ۸۰٪ پیشرفت</div>
            <div class="kpi-val">${formatFaNumber(cbs.highProgressCount)} ردیف</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">هشدار افزایش مقدار / تجاوز از برآورد</div>
            <div class="kpi-val">${formatFaNumber(cbs.exceededCount)} ردیف</div>
          </div>
        </div>
      </section>
    `;
  }

  const progressTable = `
    <section class="block-gap">
      <div class="section-bar">۲. جدول تفصیلی مقایسه برآورد / ساختار شکست با کارکرد تجمعی اجراشده (${formatFaNumber(data.progressMetrics.length)} ردیف)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 12%;">${ct === 'FEHREST_BAHA' ? 'کد فهرست‌بها' : 'کد ساختار شکست'}</th>
            <th style="text-align: right;">شرح ردیف / فعالیت</th>
            <th style="width: 8%;">واحد</th>
            <th style="width: 13%;">${ct === 'COST_PLUS' ? `بودجه مصوب (${escapeHtml(currency)})` : 'مقدار برآورد'}</th>
            <th style="width: 13%;">${ct === 'COST_PLUS' ? `هزینه واقعی (${escapeHtml(currency)})` : 'کارکرد تجمعی اجرا'}</th>
            <th style="width: 12%;">مانده / انحراف</th>
            <th style="width: 10%;" class="highlight-col">درصد پیشرفت</th>
            <th style="width: 11%;">وضعیت کنترلی</th>
          </tr>
        </thead>
        <tbody>
          ${
            data.progressMetrics.length > 0
              ? data.progressMetrics
                  .map((pm, idx) => {
                    const remaining = pm.estimateQty - pm.executedQty;
                    return `
                  <tr class="${pm.isExceeded ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell mono-code">${escapeHtml(pm.code || '---')}</td>
                    <td class="desc-cell strong">${escapeHtml(pm.description || '---')}</td>
                    <td class="center-cell">${escapeHtml(pm.unit || '---')}</td>
                    <td class="num-cell">${ct === 'COST_PLUS' ? formatFaCurrency(pm.estimateQty) : formatFaNumber(pm.estimateQty, 2)}</td>
                    <td class="num-cell strong">${ct === 'COST_PLUS' ? formatFaCurrency(pm.executedQty) : formatFaNumber(pm.executedQty, 2)}</td>
                    <td class="num-cell">${ct === 'COST_PLUS' ? formatFaCurrency(remaining) : formatFaNumber(remaining, 2)}</td>
                    <td class="num-cell strong highlight-col">${formatFaNumber(pm.percent, 1)}٪</td>
                    <td class="center-cell"><span class="type-tag ${pm.isExceeded ? 'type-deduction' : pm.percent >= 80 ? 'type-invoice' : ''}">${pm.isExceeded ? 'تجاوز از برآورد' : pm.percent >= 100 ? 'تکمیل‌شده' : pm.percent >= 80 ? 'نزدیک به اتمام' : 'در حال اجرا'}</span></td>
                  </tr>`;
                  })
                  .join('')
              : `<tr><td colspan="9" class="empty-cell">اقلام برآورد یا گره‌های ساختار شکست برای این پروژه تعریف نشده است.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `;

  return `${contractIntelHtml}${progressTable}`;
};

// --- MAIN REPORT PARTS ASSEMBLER ---

export const buildOfficialExecutionReportParts = (
  project: Project | undefined,
  data: ExecutionComputedWorkspace,
  config: ExecutionReportConfig,
): OfficialEstimateReportParts => {
  const safeContractCode = (project?.contractNumber || project?.id || '001').replace(/\s+/g, '-');

  let reportTitle = '';
  let subTitle = '';
  let docCode = '';
  let innerSectionsHtml = '';

  const scopeBase =
    config.scopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
      ? config.activeFiltersSummary
      : 'کل گزارشات مجاز پروژه';

  const workflowLabel =
    config.workflowFilter === 'APPROVED_ONLY'
      ? 'فقط گزارشات تاییدشده'
      : config.workflowFilter === 'IN_REVIEW_ONLY'
        ? 'در گردش بررسی'
        : config.workflowFilter === 'DRAFT_REJECTED'
          ? 'پیش‌نویس / عودتی'
          : 'همه وضعیت‌ها';

  let scopeText = `${scopeBase} (${workflowLabel})`;

  if (config.kind === 'SINGLE_REPORT') {
    const rNo = data.targetReport?.reportNumber || '000';
    reportTitle = 'گزارش رسمی روزانه عملیات کارگاهی';
    subTitle = `${data.contractBadge} — شماره گزارش: ${rNo} مورخ ${data.targetReport?.date || '---'}`;
    docCode = `PMIS-EXE-DR-${rNo.replace(/\s+/g, '-')}`;
    scopeText = `گزارش تکی مورخ ${data.targetReport?.date || '---'}`;
    innerSectionsHtml = buildSingleReportHtml(project, data, config);
  } else if (config.kind === 'SUMMARY_PERIODIC') {
    reportTitle = 'گزارش جامع دوره‌ای عملیات اجرایی کارگاه';
    subTitle = `${data.contractBadge} — بازه ${data.periodRangeLabel}`;
    docCode = `PMIS-EXE-SUM-${safeContractCode}`;
    innerSectionsHtml = buildSummaryPeriodicHtml(project, data);
  } else if (config.kind === 'MATERIALS_BALANCE') {
    reportTitle = 'گزارش رسمی تراز و کاردکس مصالح کارگاهی (MRS / MIV / MRV)';
    subTitle = `${data.contractBadge} — بازه ${data.periodRangeLabel}`;
    docCode = `PMIS-EXE-MAT-${safeContractCode}`;
    innerSectionsHtml = buildMaterialsBalanceHtml(project, data);
  } else if (config.kind === 'RESOURCES_FLEET') {
    reportTitle = 'گزارش تحلیل منابع انسانی، پیمانکاران جزء و بهره‌وری ماشین‌آلات';
    subTitle = `${data.contractBadge} — بازه ${data.periodRangeLabel}`;
    docCode = `PMIS-EXE-RES-${safeContractCode}`;
    innerSectionsHtml = buildResourcesFleetHtml(project, data);
  } else if (config.kind === 'STOPPAGES_HSE') {
    reportTitle = 'گزارش جامع توقفات، موانع کارگاهی و انضباط ایمنی (HSE / TBT)';
    subTitle = `${data.contractBadge} — مستندات پشتیبان ادعای تاخیر و پایش ایمنی (${data.periodRangeLabel})`;
    docCode = `PMIS-EXE-HSE-${safeContractCode}`;
    innerSectionsHtml = buildStoppagesHseHtml(data);
  } else {
    reportTitle = 'گزارش تحلیلی پیشرفت فیزیکی و پایش تخصصی قرارداد';
    subTitle = `${data.contractBadge} — مقایسه برآورد/ساختار شکست با کارکرد تجمعی اجرا`;
    docCode = `PMIS-EXE-PRG-${safeContractCode}`;
    innerSectionsHtml = buildProgressContractHtml(project, data);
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

// --- CSV EXPORT (UTF-8 BOM, TAILORED TO ACTIVE TAB) ---

const escapeCsvCell = (val: unknown): string => {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const exportExecutionReportCsv = (
  project: Project | undefined,
  data: ExecutionComputedWorkspace,
  config: ExecutionReportConfig,
): void => {
  const lines: string[] = [];
  const safeName = (project?.title || 'execution').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  let filename = `Execution_Report_${safeName}.csv`;

  if (config.kind === 'SINGLE_REPORT' && data.targetReport) {
    const r = data.targetReport;
    filename = `DailyReport_${(r.reportNumber || '001').replace(/[^\w\u0600-\u06FF-]+/g, '_')}_${safeName}.csv`;
    lines.push(['بخش', 'کد / عنوان', 'جزئیات', 'واحد / رده', 'مقدار / ساعت', 'توضیحات'].map(escapeCsvCell).join(','));
    (r.labor || []).forEach((l) => {
      lines.push(['نیروی انسانی', l.role, l.organization || 'پیمانکار اصلی', 'نفر-ساعت', Number(l.count || 0) * Number(l.workHours || 0), `${l.count} نفر × ${l.workHours} ساعت`].map(escapeCsvCell).join(','));
    });
    (r.machinery || []).forEach((m) => {
      lines.push(['ماشین‌آلات', m.machineType, getMachineStatusLabel(m.status), 'ساعت فعال', m.activeHours || 0, `تعداد: ${m.count} | Standby: ${m.standbyHours || 0}`].map(escapeCsvCell).join(','));
    });
    (r.workItems || []).forEach((wi) => {
      lines.push(['کارکرد اجرایی', wi.itemCode || '---', wi.description || '---', wi.unit || '---', wi.quantity || 0, wi.location || wi.invoiceRef || '---'].map(escapeCsvCell).join(','));
    });
    (r.materials || []).forEach((m) => {
      lines.push(['مصالح پای کار', m.materialName, getMaterialRef(m), m.unit || '---', m.consumedQty || 0, `وارده: ${m.receivedQty || 0}`].map(escapeCsvCell).join(','));
    });
    (r.problems || []).forEach((p) => {
      lines.push(['موانع و توقفات', getProblemCategoryLabel(p.category), p.description, p.resolved ? 'رفع‌شده' : 'باز', p.stoppageHours || 0, getProblemImpactLabel(p.impact)].map(escapeCsvCell).join(','));
    });
  } else if (config.kind === 'SUMMARY_PERIODIC') {
    filename = `Execution_Summary_${safeName}.csv`;
    lines.push(
      ['ردیف', 'شماره گزارش', 'تاریخ', 'آب‌وهوا', 'شیفت', 'ساعت مفید', 'ساعت توقف', 'نفر-روز', 'نفر-ساعت', 'ماشین‌آلات (فعال)', 'وضعیت HSE', 'حاضرین TBT', 'وضعیت تایید']
        .map(escapeCsvCell)
        .join(','),
    );
    data.scopedReports.forEach((r, idx) => {
      const md = (r.labor || []).reduce((s, l) => s + Number(l.count || 0), 0);
      const mh = (r.labor || []).reduce((s, l) => s + Number(l.count || 0) * Number(l.workHours || 0), 0);
      const ma = (r.machinery || []).reduce((s, m) => s + Number(m.activeHours || 0), 0);
      const stp =
        Number(r.stoppageHours || 0) +
        (r.problems || []).reduce((s, p) => s + Number(p.stoppageHours || 0), 0);
      lines.push(
        [
          idx + 1,
          r.reportNumber,
          r.date,
          r.weather || 'آفتابی',
          getShiftLabel(r.dayShift),
          r.effectiveWorkHours ?? 8,
          stp,
          md,
          mh,
          ma,
          getHseStatusLabel(r.hseStatus),
          r.toolboxTalkCount || 0,
          WorkflowService.getStatusLabel(r.status),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'MATERIALS_BALANCE') {
    filename = `Execution_Materials_Balance_${safeName}.csv`;
    lines.push(
      ['ردیف', 'نام مصالح', 'واحد', 'ورودی MRS', 'حواله MIV', 'برگشت MRV', 'سهمیه خالص', 'وارده پای کار', 'مصرف‌شده', 'مانده مجاز/پای کار']
        .map(escapeCsvCell)
        .join(','),
    );
    data.unifiedMaterials.forEach((m, idx) => {
      lines.push(
        [
          idx + 1,
          m.materialName,
          m.unit,
          m.mrsInboundQty,
          m.mivIssuedQty,
          m.mrvReturnedQty,
          m.netQuota,
          m.siteReceivedQty,
          m.siteConsumedQty,
          m.remainingBalance,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'RESOURCES_FLEET') {
    filename = `Execution_Resources_Fleet_${safeName}.csv`;
    lines.push(['نوع منبع', 'عنوان سازمان / دستگاه', 'روز حضور / دستگاه-روز', 'نفر-روز / اوج تعداد', 'نفر-ساعت / ساعت فعال', 'Standby / تخصص‌ها', 'ضریب بهره‌وری / هزینه'].map(escapeCsvCell).join(','));
    data.subcontractorSummary.forEach((s) => {
      lines.push(['پیمانکار / نیرو', s.orgName, s.activeDays, s.manDays, s.manHours, s.rolesList.join(' | '), s.wageCost].map(escapeCsvCell).join(','));
    });
    data.fleetSummary.forEach((f) => {
      lines.push(['ناوگان ماشین‌آلات', f.machineType, f.machineDays, f.peakCount, f.activeHours, f.standbyHours, `${f.utilizationPct}%`].map(escapeCsvCell).join(','));
    });
  } else if (config.kind === 'STOPPAGES_HSE') {
    filename = `Execution_Stoppages_HSE_${safeName}.csv`;
    lines.push(['ردیف', 'تاریخ', 'شماره گزارش', 'دسته‌بندی مانع', 'شرح مشکل', 'شدت اثرگذاری', 'ساعت توقف', 'وضعیت'].map(escapeCsvCell).join(','));
    data.problemsLog.forEach((row, idx) => {
      lines.push(
        [
          idx + 1,
          row.reportDate,
          row.reportNumber,
          getProblemCategoryLabel(row.problem.category),
          row.problem.description,
          getProblemImpactLabel(row.problem.impact),
          row.problem.stoppageHours || 0,
          row.problem.resolved ? 'رفع‌شده' : 'باز',
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else {
    filename = `Execution_Progress_Contract_${safeName}.csv`;
    lines.push(['ردیف', 'کد', 'شرح ردیف / فعالیت', 'واحد', 'برآورد / بودجه', 'کارکرد تجمعی', 'مانده', 'درصد پیشرفت', 'وضعیت'].map(escapeCsvCell).join(','));
    data.progressMetrics.forEach((pm, idx) => {
      lines.push(
        [
          idx + 1,
          pm.code,
          pm.description,
          pm.unit,
          pm.estimateQty,
          pm.executedQty,
          pm.estimateQty - pm.executedQty,
          `${pm.percent}%`,
          pm.isExceeded ? 'تجاوز از برآورد' : pm.percent >= 100 ? 'تکمیل‌شده' : 'در حال اجرا',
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
