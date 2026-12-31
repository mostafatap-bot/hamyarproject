import {
  CbsContract,
  CbsMappingItem,
  ContractRevision,
  DailyReport,
  EstimateItem,
  PlanningActivity,
  Project,
  WorkflowStatus,
} from '../../../types';
import { EvmEngineService } from '../../../services/evmEngineService';
import {
  addDaysToShamsiDate,
  calculateShamsiDayDiff,
  compareShamsiDates,
  getTodayShamsi,
} from '../../../utils/dateUtils';
import {
  generateOperationalWbsSchedule,
  generateStandardWbsFromBoq,
} from '../../utils/cpmAndBoqWbsEngine';
import {
  Circular5090CalculationItem,
  Circular54842IdleResourceItem,
  ContractProgressMode,
  ContractStrategySummary,
  NodeGateBlockerStatus,
  PlanningContractFamily,
  ScheduleNodeV2,
} from './types';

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

const loadNonEmptyArray = <T,>(primaryKey: string, fallbackKey?: string): T[] => {
  const primary = loadStorage<T[]>(primaryKey, []);
  if (Array.isArray(primary) && primary.length > 0) return primary;
  if (fallbackKey) {
    const secondary = loadStorage<T[]>(fallbackKey, []);
    if (Array.isArray(secondary) && secondary.length > 0) return secondary;
  }
  return Array.isArray(primary) ? primary : [];
};

const saveStorage = <T,>(key: string, value: T): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error(`Error saving ${key}:`, err);
  }
};

const normKey = (v: any): string =>
  String(v || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim()
    .toLowerCase();

const isDocApproved = (doc: any): boolean => {
  if (!doc) return false;
  if (doc.isFinalFrozen) return true;
  const st = doc.workflowStatus || doc.status;
  return (
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    st === WorkflowStatus.APPROVED_FINAL ||
    st === 'APPROVED_BY_EMPLOYER' ||
    st === 'APPROVED_FINAL' ||
    st === 'APPROVED' ||
    st === 'VERIFIED' ||
    st === 'PASSED'
  );
};

export interface Statement5090Candidate {
  id: string;
  number: string;
  date: string;
  approvedDate: string;
  netAmount: number;
  paidAmount?: number;
  paymentDate?: string;
  isPaid: boolean;
}

export const PlanningContractAdapter = {
  getProject(projectId: string, fallback?: Project | null): Project | undefined {
    const allProjects = loadCleanArray<Project>('hamyar_projects');
    return (
      allProjects.find((p) => String(p.id ?? '').trim() === String(projectId ?? '').trim()) ||
      fallback ||
      undefined
    );
  },

  getPrimaryContract(projectId: string): CbsContract | undefined {
    const contracts = loadCleanArray<CbsContract>('hamyar_cbs_contracts');
    const matched = contracts.filter(
      (c) => String(c.projectId ?? '').trim() === String(projectId ?? '').trim(),
    );
    return (
      matched.find((c) => c.status === 'ACTIVE' || c.status === 'APPROVED') ||
      matched[0]
    );
  },

  resolveContractFamily(
    project?: Project | null,
    contract?: CbsContract | null,
  ): PlanningContractFamily {
    const raw = String(
      contract?.type || project?.contractType || 'FEHREST_BAHA',
    ).toUpperCase();
    if (raw === 'CBS' || raw === 'EPC') return 'CBS';
    if (raw === 'LUMP_SUM') return 'LUMP_SUM';
    if (raw === 'COST_PLUS') return 'COST_PLUS';
    return 'FEHREST_BAHA';
  },

  resolveProgressMode(family: PlanningContractFamily): ContractProgressMode {
    if (family === 'CBS') return 'CBS_NODE_ROLLUP';
    if (family === 'LUMP_SUM') return 'MILESTONE_QC_GATED';
    if (family === 'COST_PLUS') return 'COST_PLUS_BURN_RATE';
    return 'BOQ_WEIGHTED';
  },

  computeContractStrategySummary(
    projectId: string,
    fallbackProject?: Project | null,
    overrideEotStats?: {
      approvedEotDays: number;
      pendingEotDays: number;
      approvedCompensableDays: number;
      approvedNonCompensableDays: number;
      approvedLossClaimAmount: number;
    },
  ): ContractStrategySummary {
    const project = this.getProject(projectId, fallbackProject);
    const contract = this.getPrimaryContract(projectId);
    const contractType = this.resolveContractFamily(project, contract);
    const progressMode = this.resolveProgressMode(contractType);

    const legacyState = EvmEngineService.calculateEffectiveProjectContractState(
      projectId,
      project,
    );
    const acData = EvmEngineService.fetchACFromApprovedStatements(projectId);

    const approvedEotDays = overrideEotStats
      ? overrideEotStats.approvedEotDays
      : legacyState.approvedEotDays;
    const pendingEotDays = overrideEotStats
      ? overrideEotStats.pendingEotDays
      : legacyState.pendingEotDays;
    const approvedCompensableDays = overrideEotStats
      ? overrideEotStats.approvedCompensableDays
      : approvedEotDays;
    const approvedNonCompensableDays = overrideEotStats
      ? overrideEotStats.approvedNonCompensableDays
      : 0;
    const approvedLossClaimAmount = overrideEotStats
      ? overrideEotStats.approvedLossClaimAmount
      : legacyState.approvedLossClaimAmount;

    const initialStartDate =
      contract?.startDate || project?.startDate || getTodayShamsi();
    const initialEndDate =
      contract?.initialEndDate || project?.endDate || addDaysToShamsiDate(initialStartDate, 365);

    const contractRevisionDays = (Array.isArray(contract?.revisions) ? contract!.revisions : [])
      .filter((r) => Boolean(r && typeof r === 'object') && r.status === 'APPROVED')
      .reduce((sum, r) => sum + (Number.isFinite(Number(r.durationDifference)) ? Number(r.durationDifference) : 0), 0);

    const projectRevisionDays = (Array.isArray(project?.revisions) ? project!.revisions : [])
      .filter((r) => Boolean(r && typeof r === 'object') && (!r.status || r.status === 'APPROVED'))
      .reduce((sum, r) => sum + (Number.isFinite(Number(r.durationDifference)) ? Number(r.durationDifference) : 0), 0);

    const effectiveRevisionDays = Math.max(contractRevisionDays, projectRevisionDays);
    const effectiveEotAppliedDays = Math.max(approvedEotDays, effectiveRevisionDays);
    const effectiveEndDate =
      contract?.currentEndDate && contractRevisionDays >= effectiveEotAppliedDays && contractRevisionDays > 0
        ? contract.currentEndDate
        : project?.endDate && projectRevisionDays > 0 && projectRevisionDays >= effectiveEotAppliedDays && !contract?.initialEndDate
          ? project.endDate
          : effectiveEotAppliedDays > 0
            ? addDaysToShamsiDate(initialEndDate, effectiveEotAppliedDays)
            : initialEndDate;

    const costCeiling =
      legacyState.costCeiling || legacyState.effectiveBAC || legacyState.initialBudget;
    const gmpBurnRatePercent =
      costCeiling > 0
        ? Math.round((acData.totalAC / costCeiling) * 1000) / 10
        : 0;

    const methodologyMap: Record<PlanningContractFamily, string> = {
      FEHREST_BAHA:
        'سنجش پیشرفت مبتنی بر احجام متره/برآورد فهرست‌بها (BOQ)، پایش تغییر مقادیر ±۲۵٪ ماده ۲۹ و تفکیک تعدیل آحادبها از هزینه پایه',
      CBS:
        'همسوسازی درختی گره‌های ساختار شکست هزینه و کار (CBS = WBS)، کنترل انحراف وزنی گره‌ها و سقف تغییرات قراردادی',
      LUMP_SUM:
        'تحقق‌پذیری پیشرفت مشروط به اتمام مایلستون‌های تحویلی و عبور از دروازه کنترل کیفیت (QC Hold Point) با سقف ۹۵٪ پیش از تایید بازرسی',
      COST_PLUS:
        'پایش نرخ مصرف سقف هزینه مجاز (GMP Burn Rate)، هزینه‌های مستقیم مستند به صورت‌وضعیت و فاکتور به علاوه درصد حق‌الزحمه مدیریت پیمان',
    };

    return {
      projectId,
      contractId: contract?.id,
      contractNumber: contract?.number || project?.contractNumber,
      contractTitle: contract?.title || project?.title,
      contractType,
      contractTypeLabel: legacyState.contractTypeLabel,
      progressMode,
      rulesOfCreditLabel: legacyState.rulesOfCreditLabel,
      methodologySummary: methodologyMap[contractType],
      hasValidBudget: legacyState.hasValidBudget || Number(contract?.initialAmount || 0) > 0,
      initialBudget: legacyState.initialBudget || Number(contract?.initialAmount || 0),
      approvedVariationsAmount: legacyState.approvedVariationsAmount,
      effectiveBAC:
        legacyState.effectiveBAC || Number(contract?.initialAmount || 0),
      adjustmentAmount: legacyState.adjustmentAmount,
      variationPercent: legacyState.variationPercent,
      ceilingThresholdLabel: legacyState.ceilingThresholdLabel,
      isArticle29Applicable: legacyState.isArticle29Applicable,
      isNear25Ceiling: legacyState.isNear25Ceiling,
      isOver25Ceiling: legacyState.isOver25Ceiling,
      costPlusFeePercent: legacyState.costPlusFeePercent,
      costCeiling,
      directCostAC: acData.directCostAC,
      managementFeeAC: acData.managementFeeAC,
      gmpBurnRatePercent,
      isNearCostCeiling: contractType === 'COST_PLUS' && gmpBurnRatePercent >= 85 && gmpBurnRatePercent <= 100,
      isOverCostCeiling: contractType === 'COST_PLUS' && gmpBurnRatePercent > 100,
      initialStartDate,
      initialEndDate,
      effectiveEndDate,
      approvedEotDays: effectiveEotAppliedDays,
      pendingEotDays,
      approvedCompensableDays,
      approvedNonCompensableDays,
      approvedLossClaimAmount,
      contractRevisionsCount: (contract?.revisions || []).length,
      currency: contract?.currency || project?.currency || 'ریال',
    };
  },

  /**
   * Generates clean V2 WBS/Schedule nodes from the authoritative contractual source
   * tailored to each of the 4 contract types.
   */
  generateWbsNodesFromContractSource(
    projectId: string,
    fallbackProject?: Project | null,
  ): ScheduleNodeV2[] {
    const project = this.getProject(projectId, fallbackProject);
    const contract = this.getPrimaryContract(projectId);
    const family = this.resolveContractFamily(project, contract);
    const startDate = contract?.startDate || project?.startDate || '1404/01/01';
    const endDate =
      contract?.currentEndDate ||
      contract?.initialEndDate ||
      project?.endDate ||
      addDaysToShamsiDate(startDate, 365);

    const pIdTrim = String(projectId ?? '').trim();
    const cbsNodesStorage = loadCleanArray<any>('hamyar_cbs_nodes').filter(
      (n) => String(n.projectId || '1').trim() === pIdTrim && !n.isArchived,
    );

    // Authoritative Contract WBS/Schedule mapping across ALL 4 contract families (including FEHREST_BAHA):
    // Prefer project.wbsScheduleMapping (written synchronously by Projects, CbsContracts, and TechnicalOffice)
    // and fall back to contract.cbsMapping or project.cbsMapping.
    const rawMappingsSource: any[] =
      Array.isArray(project?.wbsScheduleMapping) && project!.wbsScheduleMapping.length > 0
        ? project!.wbsScheduleMapping
        : Array.isArray(contract?.cbsMapping) && contract!.cbsMapping.length > 0
        ? contract!.cbsMapping
        : Array.isArray(project?.cbsMapping) && project!.cbsMapping.length > 0
        ? project!.cbsMapping
        : [];
    const rawMappings = rawMappingsSource.filter((m) => Boolean(m && typeof m === 'object'));

    if (rawMappings.length > 0) {
      return rawMappings.map((m, idx) => {
        const code = String(m.wbsCode || m.cbsCode || m.code || String(idx + 1).padStart(2, '0')).trim();
        const title = String(m.description || m.wbsName || m.title || `فعالیت ${code}`).trim();
        const bStart = String(m.baselineStartDate || m.baselineStart || startDate).trim() || startDate;
        const bEnd = String(m.baselineEndDate || m.baselineFinish || endDate).trim() || endDate;
        const isMilestone = m.activityType === 'MILESTONE' || Number(m.durationDays) === 0;
        const dur = isMilestone
          ? 0
          : Number(m.durationDays) || Math.max(1, calculateShamsiDayDiff(bStart, bEnd));
        const boqLinks: string[] | undefined =
          Array.isArray(m.mappedBoqCodes) && m.mappedBoqCodes.length > 0
            ? m.mappedBoqCodes.filter((x: any) => x !== null && x !== undefined && x !== '').map((x: any) => String(x))
            : m.linkedContractCode
            ? [String(m.linkedContractCode)]
            : undefined;
        return {
          id: `v2-node-${pIdTrim}-${code || idx + 1}`,
          projectId: pIdTrim,
          code,
          title,
          level: code.split('.').filter(Boolean).length || 1,
          isSummaryTask: false,
          cbsNodeId: String(m.linkedContractCode || m.cbsCode || code),
          mappedBoqCodes: boqLinks,
          discipline: m.discipline ? String(m.discipline) : undefined,
          disciplineTitle: m.disciplineTitle ? String(m.disciplineTitle) : undefined,
          unit: String(m.unit || (family === 'LUMP_SUM' || isMilestone ? 'مرحله' : 'مقطوع')),
          totalQuantity: m.quantity !== undefined && m.quantity !== null ? Number(m.quantity) : undefined,
          unitPrice: m.unitPrice !== undefined && m.unitPrice !== null ? Number(m.unitPrice) : undefined,
          allocatedAmount: Number(m.allocatedAmount ?? m.budgetedCost ?? 0) || 0,
          weightPercent: Number(m.weightPercent || 0) || 0,
          financialWeightPercent: Number(m.financialWeightPercent || m.weightPercent || 0) || 0,
          predecessorCodes: m.predecessorCodes ? String(m.predecessorCodes) : '',
          baselineStartDate: bStart,
          baselineEndDate: bEnd,
          durationDays: dur,
          plannedProgress: 0,
          actualProgress: Number(m.actualProgress || 0) || 0,
          earlyStartDate: m.earlyStartDate,
          earlyFinishDate: m.earlyFinishDate,
          lateStartDate: m.lateStartDate,
          lateFinishDate: m.lateFinishDate,
          totalFloatDays: m.totalFloatDays,
          freeFloatDays: m.freeFloatDays,
          isCriticalPath: Boolean(m.isCriticalPath),
          milestoneCondition: m.milestoneCondition,
          requiresQcHoldGate: family === 'LUMP_SUM',
          qcGatePassed: false,
          status: 'NOT_STARTED',
        };
      });
    }

    // Secondary Contract Schedule check: contract.scheduleActivities or hamyar_planning_activities
    const contractSchedActs = Array.isArray(contract?.scheduleActivities)
      ? contract!.scheduleActivities.filter((sa) => Boolean(sa && typeof sa === 'object'))
      : [];
    if (contractSchedActs.length > 0) {
      return contractSchedActs.map((sa, idx) => {
        const code = String(sa.wbsCode || sa.activityId || `WBS-1.${idx + 1}`).trim();
        const bStart = String(sa.startDate || startDate);
        const bEnd = String(sa.endDate || endDate);
        const isMilestone = sa.activityType === 'MILESTONE' || Number(sa.durationDays) === 0;
        const dur = isMilestone ? 0 : Number(sa.durationDays) || Math.max(1, calculateShamsiDayDiff(bStart, bEnd));
        return {
          id: `v2-node-${pIdTrim}-${code || idx + 1}`,
          projectId: pIdTrim,
          code,
          title: String(sa.name || `فعالیت ${code}`),
          level: code.split('.').filter(Boolean).length || 1,
          isSummaryTask: false,
          cbsNodeId: String(sa.linkedContractCode || code),
          mappedBoqCodes: sa.linkedContractCode ? [String(sa.linkedContractCode)] : undefined,
          unit: isMilestone ? 'مرحله' : 'مقطوع',
          weightPercent: Number(sa.weightFactor || 0) || 0,
          financialWeightPercent: Number(sa.weightFactor || 0) || 0,
          predecessorCodes: sa.predecessors && String(sa.predecessors) !== '-' ? String(sa.predecessors) : '',
          baselineStartDate: bStart,
          baselineEndDate: bEnd,
          durationDays: dur,
          plannedProgress: 0,
          actualProgress: 0,
          requiresQcHoldGate: family === 'LUMP_SUM',
          qcGatePassed: false,
          status: 'NOT_STARTED',
        };
      });
    }

    const storedPlanningActs = loadCleanArray<PlanningActivity>('hamyar_planning_activities').filter(
      (a) => String(a.projectId || '1').trim() === pIdTrim,
    );
    if (storedPlanningActs.length > 0) {
      return storedPlanningActs.map((a, idx) => {
        const code = String(a.code || `WBS-1.${idx + 1}`).trim();
        const bStart = String(a.baselineStartDate || startDate);
        const bEnd = String(a.baselineEndDate || endDate);
        const dur = Number(a.durationDays ?? Math.max(1, calculateShamsiDayDiff(bStart, bEnd))) || 1;
        return {
          id: String(a.id || `v2-act-${pIdTrim}-${idx + 1}`),
          projectId: pIdTrim,
          code,
          title: String(a.title || `فعالیت ${code}`),
          parentCode: a.parentCode ? String(a.parentCode) : undefined,
          level: a.level || code.split('.').filter(Boolean).length || 1,
          isSummaryTask: Boolean(a.isSummaryTask),
          cbsNodeId: String(a.cbsNodeId || code),
          mappedBoqCodes: Array.isArray(a.mappedBoqCodes) ? a.mappedBoqCodes.filter(Boolean).map(String) : undefined,
          discipline: a.discipline,
          disciplineTitle: a.disciplineTitle,
          unit: String(a.unit || 'مقطوع'),
          totalQuantity: a.totalQuantity,
          unitPrice: a.unitPrice,
          allocatedAmount: a.allocatedAmount,
          weightPercent: Number(a.weightPercent || 0) || 0,
          financialWeightPercent: Number(a.financialWeightPercent || a.weightPercent || 0) || 0,
          predecessorCodes: a.predecessorCodes ? String(a.predecessorCodes) : '',
          baselineStartDate: bStart,
          baselineEndDate: bEnd,
          durationDays: dur,
          plannedProgress: 0,
          actualProgress: Number(a.actualProgress || 0) || 0,
          requiresQcHoldGate: family === 'LUMP_SUM',
          qcGatePassed: false,
          status: 'NOT_STARTED',
        };
      });
    }

    if (cbsNodesStorage.length > 0) {
      const parentIds = new Set(cbsNodesStorage.map((n) => n.parentId).filter(Boolean));
      const leafCbs = cbsNodesStorage.filter((n) => !parentIds.has(n.id));
      const cbsList = leafCbs.length > 0 ? leafCbs : cbsNodesStorage;
      const totalCbsBudget = cbsList.reduce(
        (s, n) => s + (Number(n.allocatedBudget || n.budget || 0) || 0),
        0,
      );
      return cbsList.map((n, idx) => {
        const w =
          Number(n.weightPercent) ||
          (totalCbsBudget > 0
            ? Math.round(((Number(n.allocatedBudget || n.budget || 0) / totalCbsBudget) * 100) * 100) / 100
            : Math.round((100 / Math.max(1, cbsList.length)) * 100) / 100);
        const bStart = String(n.baselineStartDate || startDate);
        const bEnd = String(n.baselineEndDate || endDate);
        return {
          id: String(n.id || `v2-cbs-${idx + 1}`),
          projectId: pIdTrim,
          code: String(n.code || idx + 1),
          title: String(n.title || n.name || `گره ${idx + 1}`),
          parentCode: n.parentCode ? String(n.parentCode) : undefined,
          level: String(n.code || '').split('.').filter(Boolean).length || 1,
          isSummaryTask: false,
          cbsNodeId: String(n.id || n.code || idx + 1),
          unit: String(n.unit || 'بسته کاری'),
          totalQuantity: n.quantity,
          unitPrice: n.unitPrice,
          allocatedAmount: Number(n.allocatedBudget || n.budget || 0) || 0,
          weightPercent: w,
          financialWeightPercent: w,
          baselineStartDate: bStart,
          baselineEndDate: bEnd,
          durationDays: Math.max(1, calculateShamsiDayDiff(bStart, bEnd)),
          plannedProgress: 0,
          actualProgress: 0,
          requiresQcHoldGate: family === 'LUMP_SUM',
          qcGatePassed: false,
          status: 'NOT_STARTED',
        };
      });
    }

    // 2. Fallback for FEHREST_BAHA when only BOQ estimate exists without explicit WBS schedule mapping
    const estimates = loadCleanArray<EstimateItem>('hamyar_estimates').filter(
      (e) => String(e.projectId || '1').trim() === pIdTrim && !(e as any).isArchived,
    );
    if (estimates.length > 0 && project) {
      const operational = generateOperationalWbsSchedule(estimates, {
        ...project,
        startDate,
        endDate,
      });
      const baseList = operational.length > 0 ? operational : generateStandardWbsFromBoq(estimates, project);
      return (Array.isArray(baseList) ? baseList : []).filter(Boolean).map((item, idx) => {
        const bStart = String(item.baselineStartDate || startDate);
        const bEnd = String(item.baselineEndDate || endDate);
        const dur = Number(item.durationDays || 0) || Math.max(1, calculateShamsiDayDiff(bStart, bEnd));
        const cbsCode = String(item.cbsCode || String(idx + 1).padStart(2, '0'));
        return {
          id: `v2-boq-${pIdTrim}-${cbsCode}`,
          projectId: pIdTrim,
          code: cbsCode,
          title: String(item.description || `فعالیت ${cbsCode}`),
          level: cbsCode.split('.').filter(Boolean).length || 1,
          isSummaryTask: false,
          cbsNodeId: cbsCode,
          mappedBoqCodes: Array.isArray(item.mappedBoqCodes) ? item.mappedBoqCodes.filter(Boolean).map(String) : undefined,
          discipline: item.discipline,
          disciplineTitle: item.disciplineTitle,
          unit: item.unit,
          totalQuantity: item.quantity,
          unitPrice: item.unitPrice,
          allocatedAmount: item.allocatedAmount,
          weightPercent: Number(item.weightPercent || 0) || 0,
          financialWeightPercent: Number(item.financialWeightPercent || item.weightPercent || 0) || 0,
          predecessorCodes: item.predecessorCodes ? String(item.predecessorCodes) : '',
          baselineStartDate: bStart,
          baselineEndDate: bEnd,
          durationDays: dur,
          plannedProgress: 0,
          actualProgress: 0,
          earlyStartDate: item.earlyStartDate,
          earlyFinishDate: item.earlyFinishDate,
          lateStartDate: item.lateStartDate,
          lateFinishDate: item.lateFinishDate,
          totalFloatDays: item.totalFloatDays,
          freeFloatDays: item.freeFloatDays,
          isCriticalPath: Boolean(item.isCriticalPath),
          requiresQcHoldGate: family === 'LUMP_SUM',
          status: 'NOT_STARTED',
        };
      });
    }

    return [];
  },

  /**
   * Computes real cross-module blockers (QC NCRs, QC Hold Points, HSE NCRs/SWO,
   * Work Permits, and Rejected/Quarantined MRS materials) linked to a ScheduleNodeV2.
   */
  computeGateBlockersForNode(
    projectId: string,
    node: Pick<ScheduleNodeV2, 'id' | 'code' | 'cbsNodeId' | 'title'>,
  ): NodeGateBlockerStatus {
    const pId = String(projectId ?? '').trim();
    const ncrs = loadCleanArray<any>('hamyar_qc_ncrs').filter(
      (n) => String(n.projectId || '1').trim() === pId && n.status !== 'CLOSED' && n.status !== 'VERIFIED' && !n.isFinalFrozen,
    );
    const hseNcrs = loadCleanArray<any>('hamyar_hse_ncrs').filter(
      (n) => String(n.projectId || '1').trim() === pId && n.status !== 'CLOSED',
    );
    const rfis = loadCleanArray<any>('hamyar_qc_inspections').filter(
      (r) => String(r.projectId || '1').trim() === pId,
    );
    const mrsList = loadCleanArray<any>('hamyar_mrs').filter(
      (m) => String(m.projectId || '1').trim() === pId,
    );
    const allProjectPermits = [
      ...loadCleanArray<any>('hamyar_hse_work_permits'),
      ...loadCleanArray<any>('hamyar_permits'),
    ].filter((p) => String(p.projectId || '1').trim() === pId);

    const isPermitIssuedActive = (p: any): boolean => {
      const wfSt = String(p?.workflowStatus || p?.status || '').trim().toUpperCase();
      const rawStatus = String(p?.status || '').trim().toUpperCase();
      const val = String(p?.validityStatus || '').trim().toUpperCase();
      const stage = String(p?.disciplineRoutingStage || '').trim().toUpperCase();
      if (['SUSPENDED', 'SUSPENDED_SWO', 'EXPIRED', 'CLOSED'].includes(val)) return false;
      if (p?.closeOut?.isClosed || p?.suspensionReason) return false;
      if (['DRAFT', 'IN_REVIEW', 'REJECTED', 'SENT_TO_CONSULTANT', 'IN_CONSULTANT_REVIEW'].includes(wfSt)) return false;
      return (
        Boolean(p?.isFinalFrozen) ||
        ['APPROVED', 'APPROVED_FINAL', 'APPROVED_BY_CONSULTANT', 'APPROVED_BY_EMPLOYER', 'ISSUED', 'ACTIVE'].includes(wfSt) ||
        rawStatus === 'ACTIVE' ||
        stage === 'ISSUED'
      );
    };

    const keys = [normKey(node.id), normKey(node.code), normKey(node.cbsNodeId)].filter(Boolean);
    const nodeTitle = normKey(node.title);

    const matches = (rec: any): boolean => {
      if (!rec) return false;
      const fields = [
        rec.wbsNodeId,
        rec.wbsCode,
        rec.cbsNodeId,
        rec.activityCode,
        rec.activityId,
        rec.targetWbsCode,
      ]
        .map(normKey)
        .filter(Boolean);
      if (fields.some((f) => keys.includes(f))) return true;
      const txt = normKey(`${rec.title || ''} ${rec.subject || ''} ${rec.location || ''} ${rec.description || ''}`);
      return Boolean(nodeTitle && nodeTitle.length > 3 && txt.includes(nodeTitle));
    };

    const openQcNcrs = ncrs.filter(matches).length;
    const openHseNcrs = hseNcrs.filter(matches).length;
    const holdPointRfis = rfis.filter(
      (r) =>
        (r.itpPointType === 'HOLD' || r.inspectionPointType === 'HOLD_POINT' || r.pointType === 'HOLD_POINT') &&
        !isDocApproved(r) &&
        matches(r),
    ).length;
    const blockedMrs = mrsList.filter((m) => {
      const rejected =
        m.qcStatus === 'REJECTED' ||
        m.qcStatus === 'QUARANTINE' ||
        (Array.isArray(m.items) && m.items.some((it: any) => it.qcStatus === 'REJECTED'));
      return rejected && matches(m);
    }).length;
    const matchedPermits = allProjectPermits.filter(matches);
    const activePermits = matchedPermits.filter(isPermitIssuedActive).length;
    const suspendedPermits = matchedPermits.filter((p) => {
      const val = String(p?.validityStatus || '').trim().toUpperCase();
      return val === 'SUSPENDED' || val === 'SUSPENDED_SWO' || Boolean(p?.suspensionReason);
    }).length;
    const expiredPermits = matchedPermits.filter((p) => {
      const val = String(p?.validityStatus || '').trim().toUpperCase();
      return val === 'EXPIRED' && !p?.closeOut?.isClosed;
    }).length;

    const blockerReasons: string[] = [];
    if (openQcNcrs > 0) blockerReasons.push(`${openQcNcrs} عدم انطباق باز کنترل کیفیت (NCR)`);
    if (holdPointRfis > 0) blockerReasons.push(`${holdPointRfis} گیت توقف بازرسی کنترل کیفیت (Hold Point)`);
    if (openHseNcrs > 0) blockerReasons.push(`${openHseNcrs} اخطار ایمنی باز (HSE)`);
    if (blockedMrs > 0) blockerReasons.push(`${blockedMrs} محموله مصالح مردود/قرنطینه (MRS)`);
    if (suspendedPermits > 0) blockerReasons.push(`${suspendedPermits} مجوز کار متوقف (SWO/Hold)`);
    if (expiredPermits > 0) blockerReasons.push(`${expiredPermits} مجوز کار منقضی‌شده`);

    return {
      openQcNcrs,
      openHseNcrs,
      holdPointRfis,
      blockedMrs,
      activePermits,
      hasBlocker: blockerReasons.length > 0,
      blockerReasons,
    };
  },

  /**
   * Checks if QC verification passed for Lump-Sum milestones linked to this node.
   */
  hasPassedQcMilestoneGate(projectId: string, node: ScheduleNodeV2): boolean {
    if (node.qcGatePassed) return true;
    const pId = String(projectId ?? '').trim();
    const rfis = loadCleanArray<any>('hamyar_qc_inspections').filter(
      (r) => String(r.projectId || '1').trim() === pId && isDocApproved(r),
    );
    const ncrs = loadCleanArray<any>('hamyar_qc_ncrs').filter(
      (n) => String(n.projectId || '1').trim() === pId && n.status !== 'CLOSED' && n.status !== 'VERIFIED',
    );
    const keys = [normKey(node.id), normKey(node.code), normKey(node.cbsNodeId)].filter(Boolean);
    const matches = (rec: any) =>
      rec && [rec.wbsNodeId, rec.wbsCode, rec.cbsNodeId, rec.activityCode]
        .map(normKey)
        .some((k) => keys.includes(k));
    const hasOpenNcr = ncrs.some(matches);
    if (hasOpenNcr) return false;
    return rfis.some(matches);
  },

  /**
   * Extracts real approved statements from Technical Office & Contracts
   * so Circular 5090 financial delay calculations can auto-populate.
   */
  extractApprovedStatementsFor5090(
    projectId: string,
    contractTotalBudget: number,
  ): { candidates: Statement5090Candidate[]; prebuilt5090Items: Circular5090CalculationItem[] } {
    const pId = String(projectId ?? '').trim();
    const rawLists = [
      ...loadCleanArray<any>('hamyar_statements'),
      ...loadCleanArray<any>('hamyar_cbs_statements'),
      ...loadCleanArray<any>('hamyar_contractor_statements'),
      ...loadCleanArray<any>('hamyar_progress_statements'),
      ...loadCleanArray<any>('hamyar_price_list_statements'),
    ];

    const seen = new Set<string>();
    const candidates: Statement5090Candidate[] = [];
    const prebuilt5090Items: Circular5090CalculationItem[] = [];

    for (const s of rawLists) {
      if (!s || String(s.projectId || '1').trim() !== pId) continue;
      if (!isDocApproved(s)) continue;
      const key = `${s.id || ''}-${s.number || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const netAmount = Number(
        s.employerApprovedAmount ??
          s.netAmount ??
          s.totalAmount ??
          s.grossAmount ??
          s.payableAmount ??
          0,
      );
      if (netAmount <= 0) continue;

      const approvedDueDate =
        s.approvedDate || s.dueDate || s.date || getTodayShamsi();
      const paymentDate = s.paymentDate || s.settledDate || undefined;
      const refEnd = paymentDate || getTodayShamsi();
      const rawLateDays = calculateShamsiDayDiff(approvedDueDate, refEnd);
      const lateDays = Number.isFinite(rawLateDays) ? Math.max(0, rawLateDays) : 0;

      candidates.push({
        id: String(s.id || s.number),
        number: String(s.number || s.statementNumber || s.id),
        date: String(s.date || approvedDueDate),
        approvedDate: approvedDueDate,
        netAmount,
        paidAmount: s.paidAmount !== undefined ? Number(s.paidAmount) : undefined,
        paymentDate,
        isPaid: Boolean(paymentDate || s.isPaid),
      });

      if (lateDays > 0 && contractTotalBudget > 0) {
        // Standard Circular 5090 time ratio & daily financial interest basis
        const justifiedDelayDays5090 = Math.max(
          1,
          Math.round((netAmount * lateDays) / contractTotalBudget),
        );
        const compensation = Math.round(netAmount * (lateDays / 365) * 0.2);
        prebuilt5090Items.push({
          id: `c5090-${s.id || s.number}`,
          statementId: String(s.id || ''),
          statementNumber: String(s.number || s.id),
          statementAmount: netAmount,
          approvedDueDate,
          actualPaymentDate: refEnd,
          latePaymentDays: lateDays,
          contractAmountBasis: contractTotalBudget,
          justifiedDelayDays5090,
          financialCompensationAmount: compensation,
          description: `تاخیر پرداخت صورت‌وضعیت شماره ${s.number || s.id}`,
        });
      }
    }

    return { candidates, prebuilt5090Items };
  },

  /**
   * Auto-extracts standby machinery & idle labor from verified Daily Reports (Execution)
   * within [startDate, endDate] for Circular 54/842 Loss Claim calculations.
   */
  extractIdleResourcesFor54842(
    projectId: string,
    startDate?: string,
    endDate?: string,
  ): Circular54842IdleResourceItem[] {
    const pId = String(projectId ?? '').trim();
    const dailyReports = loadCleanArray<DailyReport>('hamyar_daily_reports').filter(
      (r) =>
        String(r.projectId || '1').trim() === pId &&
        r.status !== WorkflowStatus.DRAFT &&
        r.status !== WorkflowStatus.REJECTED,
    );

    const machineGroups = new Map<
      string,
      { title: string; hours: number; costSum: number; refs: Set<string>; minDate: string; maxDate: string }
    >();

    const laborStoppages = new Map<
      string,
      { title: string; hours: number; costSum: number; refs: Set<string>; minDate: string; maxDate: string }
    >();

    for (const r of dailyReports) {
      if (!r || !r.date) continue;
      if (startDate && compareShamsiDates(r.date, startDate) < 0) continue;
      if (endDate && compareShamsiDates(r.date, endDate) > 0) continue;

      const repRef = String(r.reportNumber || r.date || '');
      for (const m of (Array.isArray(r.machinery) ? r.machinery : [])) {
        if (!m) continue;
        const standby = Number(m.standbyHours || 0);
        if (standby > 0 || m.status === 'STANDBY') {
          const effectiveHours = standby > 0 ? standby : 8 * Math.max(1, Number(m.count || 1));
          const titleStr = String(m.machineType || 'ماشین‌آلات');
          const key = normKey(titleStr);
          const existing = machineGroups.get(key) || {
            title: titleStr,
            hours: 0,
            costSum: 0,
            refs: new Set<string>(),
            minDate: r.date,
            maxDate: r.date,
          };
          existing.hours += effectiveHours;
          existing.costSum += Number(m.dailyRentalCost || 0) * Math.max(1, Number(m.count || 1));
          existing.refs.add(repRef);
          if (compareShamsiDates(r.date, existing.minDate) < 0) existing.minDate = r.date;
          if (compareShamsiDates(r.date, existing.maxDate) > 0) existing.maxDate = r.date;
          machineGroups.set(key, existing);
        }
      }

      if (Number(r.stoppageHours || 0) > 0) {
        const stopHrs = Number(r.stoppageHours || 0);
        for (const l of (Array.isArray(r.labor) ? r.labor : [])) {
          if (!l) continue;
          const roleStr = String(l.role || 'نیروی انسانی');
          const key = normKey(roleStr);
          const existing = laborStoppages.get(key) || {
            title: `نیروی معطل: ${roleStr}`,
            hours: 0,
            costSum: 0,
            refs: new Set<string>(),
            minDate: r.date,
            maxDate: r.date,
          };
          const headCount = Math.max(1, Number(l.count || 1));
          existing.hours += stopHrs * headCount;
          existing.costSum += (Number(l.dailyWageCost || 0) / 8) * stopHrs * headCount;
          existing.refs.add(repRef);
          if (compareShamsiDates(r.date, existing.minDate) < 0) existing.minDate = r.date;
          if (compareShamsiDates(r.date, existing.maxDate) > 0) existing.maxDate = r.date;
          laborStoppages.set(key, existing);
        }
      }
    }

    const items: Circular54842IdleResourceItem[] = [];
    machineGroups.forEach((g, key) => {
      const avgRate = g.costSum > 0 && g.hours > 0 ? Math.round(g.costSum / g.hours) : 0;
      items.push({
        id: `idle-m-${key}`,
        resourceKind: 'MACHINERY',
        resourceTitle: `توقف ماشین‌آلات: ${g.title}`,
        dateFrom: g.minDate,
        dateTo: g.maxDate,
        daysOrHoursCount: Math.round(g.hours * 10) / 10,
        unit: 'ساعت توقف',
        standbyRate: avgRate,
        totalAmount: Math.round(g.hours * avgRate),
        dailyReportRefs: Array.from(g.refs),
      });
    });

    laborStoppages.forEach((g, key) => {
      const avgRate = g.costSum > 0 && g.hours > 0 ? Math.round(g.costSum / g.hours) : 0;
      items.push({
        id: `idle-l-${key}`,
        resourceKind: 'LABOR',
        resourceTitle: g.title,
        dateFrom: g.minDate,
        dateTo: g.maxDate,
        daysOrHoursCount: Math.round(g.hours * 10) / 10,
        unit: 'نفر-ساعت توقف',
        standbyRate: avgRate,
        totalAmount: Math.round(g.hours * avgRate),
        dailyReportRefs: Array.from(g.refs),
      });
    });

    return items;
  },

  /**
   * BIDIRECTIONAL CONTRACT SYNC:
   * When an EOT Delay Claim or Re-baseline Time Extension is approved by Employer,
   * automatically writes an idempotent ContractRevision ('TIME_EXTENSION') into
   * hamyar_cbs_contracts & updates contract.currentEndDate + duration + project.endDate.
   */
  syncApprovedTimeExtensionToContract(params: {
    projectId: string;
    sourceClaimId: string;
    claimNumber: string;
    extensionDays: number;
    approvalDate?: string;
    description?: string;
    clauseRef?: string;
  }): { synced: boolean; revisionId?: string; newEndDate?: string } {
    const {
      projectId,
      sourceClaimId,
      claimNumber,
      extensionDays,
      approvalDate = getTodayShamsi(),
      description,
      clauseRef = 'ماده ۳۰ شرایط عمومی پیمان',
    } = params;

    if (!extensionDays || extensionDays <= 0) {
      return { synced: false };
    }

    const pId = String(projectId ?? '').trim();
    const contracts = loadCleanArray<CbsContract>('hamyar_cbs_contracts');
    const targetIdx = contracts.findIndex(
      (c) =>
        String(c.projectId ?? '').trim() === pId &&
        (c.status === 'ACTIVE' || c.status === 'APPROVED'),
    );
    const fallbackIdx =
      targetIdx !== -1
        ? targetIdx
        : contracts.findIndex((c) => String(c.projectId ?? '').trim() === pId);

    const revId = `rev-eot-${sourceClaimId}`;
    let computedNewEndDate: string | undefined;

    if (fallbackIdx !== -1) {
      const target = contracts[fallbackIdx];
      const existingRevs = (Array.isArray(target.revisions) ? target.revisions : []).filter(Boolean);
      const alreadyIdx = existingRevs.findIndex(
        (r) => r.id === revId || r.sourceVariationId === sourceClaimId,
      );

      const totalOtherApprovedDays = existingRevs
        .filter((_, idx) => idx !== alreadyIdx)
        .filter((r) => r.status === 'APPROVED')
        .reduce((s, r) => s + Number(r.durationDifference || 0), 0);

      const baseEndDate = target.initialEndDate || target.currentEndDate || getTodayShamsi();
      const totalExtDays = totalOtherApprovedDays + extensionDays;
      computedNewEndDate = addDaysToShamsiDate(baseEndDate, totalExtDays);

      const newRev: ContractRevision = {
        id: revId,
        version: alreadyIdx !== -1 ? existingRevs[alreadyIdx].version : `EOT-${existingRevs.length + 1}`,
        type: 'TIME_EXTENSION',
        date: approvalDate,
        approvedDate: approvalDate,
        changesDescription:
          description ||
          `تمدید مدت پیمان به میزان ${extensionDays} روز بر اساس لایحه تاخیرات مصوب ${claimNumber}`,
        amountDifference: 0,
        durationDifference: extensionDays,
        status: 'APPROVED',
        orderNumber: claimNumber,
        clauseRef,
        sourceVariationId: sourceClaimId,
        sourceOrigin: 'TECHNICAL_OFFICE_VARIATION',
      };

      const nextRevs =
        alreadyIdx !== -1
          ? existingRevs.map((r, i) => (i === alreadyIdx ? newRev : r))
          : [...existingRevs, newRev];

      const baseDuration =
        target.duration && alreadyIdx === -1
          ? target.duration
          : calculateShamsiDayDiff(target.startDate, baseEndDate);

      contracts[fallbackIdx] = {
        ...target,
        revisions: nextRevs,
        currentEndDate: computedNewEndDate,
        duration: Math.max(baseDuration, baseDuration + totalExtDays),
        auditLogs: [
          ...(Array.isArray(target.auditLogs) ? target.auditLogs : []),
          {
            id: `log-eot-${Date.now()}`,
            user: 'سیستم برنامه‌ریزی و کنترل پروژه',
            action: 'TIME_EXTENSION_SYNCED',
            details: `الحاقیه زمانی ${extensionDays} روزه از لایحه ${claimNumber} ثبت شد (پایان جدید: ${computedNewEndDate})`,
            date: approvalDate,
          },
        ],
      };

      saveStorage('hamyar_cbs_contracts', contracts);
    }

    // Also update project's endDate & revisions in hamyar_projects
    const projects = loadCleanArray<Project>('hamyar_projects');
    const projIdx = projects.findIndex((p) => String(p.id ?? '').trim() === pId);
    if (projIdx !== -1) {
      const proj = projects[projIdx];
      const baseEnd = proj.endDate || computedNewEndDate || getTodayShamsi();
      const nextEnd = computedNewEndDate || addDaysToShamsiDate(baseEnd, extensionDays);
      computedNewEndDate = nextEnd;

      const projRevs = (Array.isArray((proj as any).revisions) ? (proj as any).revisions : []).filter(Boolean);
      const hasRev = projRevs.some((r: any) => r.id === revId || r.sourceVariationId === sourceClaimId);
      const nextProjRevs = hasRev
        ? projRevs
        : [
            ...projRevs,
            {
              id: revId,
              version: `EOT-${projRevs.length + 1}`,
              type: 'TIME_EXTENSION',
              date: approvalDate,
              approvedDate: approvalDate,
              changesDescription: `تمدید مدت پیمان ${extensionDays} روز (${claimNumber})`,
              amountDifference: 0,
              durationDifference: extensionDays,
              status: 'APPROVED',
              sourceVariationId: sourceClaimId,
            },
          ];

      projects[projIdx] = {
        ...proj,
        endDate: nextEnd,
        revisions: nextProjRevs,
      } as Project;
      saveStorage('hamyar_projects', projects);
    }

    try {
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(
        new CustomEvent('contracts-updated', { detail: { projectId: pId } }),
      );
    } catch {
      // ignore in non-browser environment
    }

    return {
      synced: true,
      revisionId: revId,
      newEndDate: computedNewEndDate,
    };
  },

  /**
   * Reverts a previously synced EOT Time Extension revision from Contract and Project records
   * when an approved EOT claim dossier is deleted.
   */
  revertTimeExtensionFromContract(
    projectId: string,
    sourceClaimId: string,
    revisionId?: string,
  ): void {
    const pId = String(projectId ?? '').trim();
    const targetRevId = revisionId || `rev-eot-${sourceClaimId}`;
    let updatedAny = false;
    let recalculatedEndDate: string | undefined;

    const contracts = loadCleanArray<CbsContract>('hamyar_cbs_contracts');
    const nextContracts = contracts.map((c) => {
      if (String(c.projectId || '').trim() !== pId) return c;
      const revs = (Array.isArray(c.revisions) ? c.revisions : []).filter(Boolean);
      const filteredRevs = revs.filter(
        (r) => r.id !== targetRevId && r.sourceVariationId !== sourceClaimId,
      );
      if (filteredRevs.length === revs.length) return c;
      updatedAny = true;

      const approvedDaysSum = filteredRevs
        .filter((r) => r.status === 'APPROVED')
        .reduce((s, r) => s + Number(r.durationDifference || 0), 0);
      const baseEnd = c.initialEndDate || c.startDate || getTodayShamsi();
      const baseDur = calculateShamsiDayDiff(c.startDate || baseEnd, baseEnd);
      const nextEnd = addDaysToShamsiDate(baseEnd, approvedDaysSum);
      recalculatedEndDate = nextEnd;

      return {
        ...c,
        revisions: filteredRevs,
        currentEndDate: nextEnd,
        duration: Math.max(1, baseDur + approvedDaysSum),
      };
    });

    if (updatedAny) {
      saveStorage('hamyar_cbs_contracts', nextContracts);
    }

    const projects = loadCleanArray<Project>('hamyar_projects');
    let projUpdated = false;
    const nextProjects = projects.map((proj) => {
      if (String(proj.id || '').trim() !== pId) return proj;
      const projRevs = (Array.isArray((proj as any).revisions) ? (proj as any).revisions : []).filter(Boolean);
      const filteredProjRevs = projRevs.filter(
        (r: any) => r.id !== targetRevId && r.sourceVariationId !== sourceClaimId,
      );
      if (filteredProjRevs.length === projRevs.length && !recalculatedEndDate) return proj;
      projUpdated = true;
      return {
        ...proj,
        ...(recalculatedEndDate ? { endDate: recalculatedEndDate } : {}),
        revisions: filteredProjRevs,
      } as Project;
    });

    if (projUpdated) {
      saveStorage('hamyar_projects', nextProjects);
    }

    if (updatedAny || projUpdated) {
      try {
        window.dispatchEvent(new Event('storage'));
        window.dispatchEvent(
          new CustomEvent('contracts-updated', { detail: { projectId: pId } }),
        );
        window.dispatchEvent(new Event('cbs-contracts-updated'));
        window.dispatchEvent(new Event('projects-updated'));
      } catch {
        // ignore in non-browser contexts
      }
    }
  },
};
