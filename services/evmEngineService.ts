import {
  ProjectBaseline,
  BaselineActivity,
  ProgressTrackingRecord,
  ActivityProgressEntry,
  PeriodicPlanRecord,
  ActivityPlanEntry,
  PeriodicComparisonItem,
  EvmPeriodCalculation,
  SCurveDataPoint,
  PlanningActivity,
  WorkflowStatus,
  Project
} from '../types';
import {
  getTodayShamsi,
  parseShamsiDate,
  jalaliToDayNumber,
  compareShamsiDates,
  calculateActivityPlannedProgress,
  getDaysInShamsiMonth,
  SHAMSI_MONTH_NAMES
} from '../utils/dateUtils';
import {
  evaluateMetreRowFinancials,
  isAdjustmentRecordApproved,
  isDocumentArchived,
  isProjectAdjustmentDisabled,
  isStatementEmployerApproved,
  isVariationOrderApproved,
  resolveAdjustmentNetAmount,
  resolveBreakdownVariationMultiplier,
  resolveContractVariationCeilingPercent,
} from './financialCalculationEngine';
import { computeMaterialsActualCostForEvm } from './materialsInventoryEngine';
import { resolveCostPlusNodeFeeInfo, resolveEffectiveGmpCeiling } from '../utils/cbsSync';

const BASELINES_STORAGE_KEY = 'hamyar_project_baselines';
const PROGRESS_TRACKING_STORAGE_KEY = 'hamyar_progress_trackings';
const PERIODIC_PLANS_STORAGE_KEY = 'hamyar_periodic_plans';
const EVM_PERIODS_STORAGE_KEY = 'hamyar_evm_periods';
const STATEMENTS_STORAGE_KEY = 'hamyar_statements';
const CBS_STATEMENTS_STORAGE_KEY = 'hamyar_cbs_statements';
const MINUTES_STORAGE_KEY = 'hamyar_minutes';
const METRES_STORAGE_KEY = 'hamyar_metres';
const ESTIMATES_STORAGE_KEY = 'hamyar_estimates';
const CBS_NODES_STORAGE_KEY = 'hamyar_cbs_nodes';
const PROJECTS_STORAGE_KEY = 'hamyar_projects';

const loadFromStorage = <T,>(key: string, defaultValue: T): T => {
  try {
    const data = localStorage.getItem(key);
    if (!data || data === 'undefined' || data === 'null') return defaultValue;
    const parsed = JSON.parse(data);
    if (Array.isArray(defaultValue)) {
      return (Array.isArray(parsed)
        ? parsed.filter((x) => x !== null && x !== undefined)
        : defaultValue) as unknown as T;
    }
    return parsed as T;
  } catch {
    return defaultValue;
  }
};

const loadNonEmptyArray = <T,>(primaryKey: string, fallbackKey?: string): T[] => {
  const primary = loadFromStorage<T[]>(primaryKey, []);
  if (Array.isArray(primary) && primary.length > 0) return primary;
  if (fallbackKey) {
    const secondary = loadFromStorage<T[]>(fallbackKey, []);
    if (Array.isArray(secondary) && secondary.length > 0) return secondary;
  }
  return Array.isArray(primary) ? primary : [];
};

const saveToStorage = <T,>(key: string, value: T) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error(`Error saving ${key} to storage:`, e);
  }
};

export class EvmEngineService {
  /**
   * Normalize WBS / CBS code for hierarchical matching
   */
  public static normalizeWbsCode(raw: string | undefined | null): string {
    return String(raw || '')
      .trim()
      .replace(/[*#\s]+$/g, '')
      .replace(/[-/_]+/g, '.')
      .replace(/\.+/g, '.')
      .replace(/^\.|\.$/g, '');
  }

  /**
   * Extract only executable leaf activities so parent summary nodes are never double-counted.
   * Authoritative source used across Planning, PeriodicComparison, Modals, and Official Print.
   */
  public static getLeafActivities<T extends { code?: string; cbsCode?: string; cbsNodeId?: string }>(activities: T[]): T[] {
    if (!Array.isArray(activities) || activities.length === 0) return [];
    const cleanActs = activities.filter((a): a is T => Boolean(a && typeof a === 'object'));
    if (cleanActs.length === 0) return [];
    const codes = cleanActs.map(a => EvmEngineService.normalizeWbsCode(a.code || a.cbsCode || a.cbsNodeId || ''));
    const leafList = cleanActs.filter((_, idx) => {
      const myCode = codes[idx];
      if (!myCode) return true;
      return !codes.some((other, j) => j !== idx && other.startsWith(myCode + '.'));
    });
    return leafList.length > 0 ? leafList : cleanActs;
  }

  /**
   * Get active frozen Project Baseline if any
   */
  public static getActiveBaseline(projectId: string): ProjectBaseline | null {
    const baselines = EvmEngineService.getBaselines(projectId);
    return baselines.find(b => b.status === 'ACTIVE') || baselines[0] || null;
  }

  /**
   * Calculate weighted planned progress from Active Baseline as of a target Shamsi date
   */
  public static calculateBaselinePlannedProgressAsOf(
    projectId: string,
    fallbackActivities: PlanningActivity[],
    asOfDateShamsi?: string
  ): { plannedPercent: number; bacFromBaseline: number | null; baselineVersion: string | null } {
    const targetDate = asOfDateShamsi || getTodayShamsi();
    const activeBl = EvmEngineService.getActiveBaseline(projectId);

    if (activeBl && Array.isArray(activeBl.activities) && activeBl.activities.length > 0) {
      const leafBl = EvmEngineService.getLeafActivities(activeBl.activities);
      let sumW = 0;
      let weightedPlan = 0;
      leafBl.forEach(bAct => {
        const w = Number(bAct.weightPercent) || 0;
        const p = bAct.plannedStartDate && bAct.plannedEndDate
          ? calculateActivityPlannedProgress(bAct.plannedStartDate, bAct.plannedEndDate, targetDate).plannedProgress
          : 0;
        sumW += w;
        weightedPlan += p * w;
      });
      const factor = sumW > 0 ? sumW : 1;
      return {
        plannedPercent: Math.min(100, Math.round((weightedPlan / factor) * 100) / 100),
        bacFromBaseline: activeBl.totalBAC > 0 ? activeBl.totalBAC : null,
        baselineVersion: activeBl.version || null
      };
    }

    const leafActs = EvmEngineService.getLeafActivities(fallbackActivities || []);
    let sumW = 0;
    let weightedPlan = 0;
    leafActs.forEach(act => {
      const w = Number(act.weightPercent) || 0;
      const sDate = act.originalBaselineStartDate || act.baselineStartDate;
      const eDate = act.originalBaselineEndDate || act.baselineEndDate;
      const p = sDate && eDate
        ? calculateActivityPlannedProgress(sDate, eDate, targetDate).plannedProgress
        : (act.plannedProgress || 0);
      sumW += w;
      weightedPlan += p * w;
    });
    const factor = sumW > 0 ? sumW : 1;
    return {
      plannedPercent: Math.min(100, Math.round((weightedPlan / factor) * 100) / 100),
      bacFromBaseline: null,
      baselineVersion: null
    };
  }

  /**
   * Calculate Planned Value (PV)
   * PV = BAC * (Planned Progress / 100)
   */
  public static calculatePV(bac: number, plannedProgressPercent: number): number {
    if (!bac || bac <= 0) return 0;
    const progress = Math.max(0, Math.min(100, plannedProgressPercent));
    return Math.round(bac * (progress / 100));
  }

  /**
   * Calculate Earned Value (EV)
   * EV = BAC * (Actual Progress / 100)
   */
  public static calculateEV(bac: number, actualProgressPercent: number): number {
    if (!bac || bac <= 0) return 0;
    const progress = Math.max(0, Math.min(100, actualProgressPercent));
    return Math.round(bac * (progress / 100));
  }

  /**
   * Calculate monetary total of a traditional / price-list statement from minutes, metres, estimates, values and project coefficients
   */
  public static calculateTraditionalStatementAmount(
    statement: any,
    allMinutes: any[],
    allMetres: any[],
    allEstimates: any[],
    project?: Project | null,
    allVariations?: any[]
  ): number {
    if (!statement || isDocumentArchived(statement) || statement.isSuperseded === true) return 0;

    // 0. Honor immutable financialSnapshot captured upon Employer final approval
    if (statement.financialSnapshot) {
      const snapPeriod = Number(statement.financialSnapshot.periodGross);
      if (Number.isFinite(snapPeriod)) {
        return Math.round(
          snapPeriod + Number(statement.financialSnapshot.materialsOnSitePeriod || 0),
        );
      }
      const snapCum = Number(statement.financialSnapshot.cumulativeGross);
      if (Number.isFinite(snapCum) && snapCum > 0) {
        return Math.round(
          snapCum + Number(statement.financialSnapshot.materialsOnSiteCumulative || 0),
        );
      }
    }

    // 1. Prefer explicit period-only amounts first so summing multiple statements does not double-count cumulative work.
    // Note: netAmount/totalAmount/cumulativeAmount on a traditional statement may represent cumulative-to-date.
    const periodOnlyFields = [
      statement.periodAmount,
      statement.currentPeriodAmount,
      statement.netPeriodAmount,
      statement.grossPeriodAmount,
      statement.currentTotal
    ];
    for (const val of periodOnlyFields) {
      if (val !== undefined && val !== null && Number(val) > 0) {
        return Math.round(Number(val));
      }
    }

    // Fallback direct totals
    const directFields = [
      statement.employerTotalAmount,
      statement.employerTotal,
      statement.approvedAmount,
      statement.finalPayableAmount,
      statement.netAmount,
      statement.totalAmount,
      statement.totalCoeff,
      statement.payableAmount,
      statement.amount,
      statement.finalAmount,
      statement.cumulativeAmount,
      statement.consultantTotalAmount,
      statement.consultantTotal,
      statement.contractorTotalAmount,
      statement.contractorTotal,
      statement.total
    ];

    for (const val of directFields) {
      if (val !== undefined && val !== null && Number(val) > 0) {
        return Math.round(Number(val));
      }
    }

    // 2. Direct sum from values/items/rows array
    const rawItems = statement.values || statement.items || statement.rows || statement.workItems || [];
    if (Array.isArray(rawItems) && rawItems.length > 0) {
      let sumItems = 0;
      rawItems.forEach((v: any) => {
        const itemAmt = Number(
          v.amount ||
          v.total ||
          v.totalPrice ||
          v.approvedAmount ||
          v.employerAmount ||
          v.netAmount ||
          v.cumulativeFinancialValue ||
          v.currentPeriodValue ||
          0
        );

        if (itemAmt > 0) {
          sumItems += itemAmt;
        } else {
          const qty = Number(v.quantity || v.approvedQuantity || v.cumulativeQuantity || v.currentQuantity || 0);
          const uPrice = Number(v.unitPrice || v.price || v.basePrice || 0);
          if (qty > 0 && uPrice > 0) {
            sumItems += qty * uPrice;
          }
        }
      });

      if (sumItems > 0) {
        return Math.round(sumItems);
      }
    }

    // 3. Dynamic sum from linked minutes -> metres using unified Financial Calculation Engine
    const minIds: string[] = Array.isArray(statement.selectedMinuteIds)
      ? statement.selectedMinuteIds.filter(Boolean).map(String)
      : [];
    let totalWithCoeff = 0;

    const safeMinutes = (Array.isArray(allMinutes) ? allMinutes : []).filter(
      (min) => min && !isDocumentArchived(min) && min.isSuperseded !== true
    );
    const activeMinuteIds = new Set(safeMinutes.map((min) => String(min.id)));
    const safeEstimates = (Array.isArray(allEstimates) ? allEstimates : []).filter(Boolean);
    const safeMetres = (Array.isArray(allMetres) ? allMetres : []).filter(
      (m) => m && !isDocumentArchived(m)
    );
    const safeVariations = (Array.isArray(allVariations) ? allVariations : []).filter(
      (v) => v && !isDocumentArchived(v)
    );

    const evalCtx = {
      project: project || null,
      projectId: String(statement.projectId || project?.id || ''),
      estimates: safeEstimates,
      variations: safeVariations,
    };

    minIds.forEach((mid) => {
      if (activeMinuteIds.size > 0 && !activeMinuteIds.has(mid)) return;
      const associatedMetres = safeMetres.filter((m) => String(m.minuteId || '') === mid);
      associatedMetres.forEach((m) => {
        const evaluated = evaluateMetreRowFinancials(m, evalCtx, {
          quantityMode: 'ACTIVE',
        });
        totalWithCoeff += evaluated.payableWithCoeffAmount;
      });
    });

    if (totalWithCoeff > 0) {
      return Math.round(totalWithCoeff);
    }

    return 0;
  }

  /**
   * Calculate monetary total of a CBS / Lump-Sum / Cost-Plus statement from CBS nodes, values and project data.
   * Prefers period grossAmount (current period work) so summing multiple statements never double-counts cumulative values.
   */
  public static calculateCbsStatementAmount(statement: any, allCbsNodes: any[], project?: Project | null): number {
    if (!statement) return 0;

    // 0a. Prefer immutable Employer-approved financialSnapshot when frozen so EVM AC never drifts
    if (
      statement.isFinalFrozen &&
      statement.financialSnapshot &&
      Number.isFinite(Number(statement.financialSnapshot.periodGrossAmount))
    ) {
      const snapGross = Math.round(Number(statement.financialSnapshot.periodGrossAmount));
      const snapFee =
        project?.contractType === 'COST_PLUS' &&
        Number.isFinite(Number(statement.financialSnapshot.managementFeeAmount))
          ? Math.round(Number(statement.financialSnapshot.managementFeeAmount))
          : 0;
      return snapGross + snapFee;
    }

    // 0b. If statement carries an explicit period grossAmount from synced Technical Office / CBS chain (even 0 or negative rectification), honor it directly
    if (statement.grossAmount !== undefined && statement.grossAmount !== null && Number.isFinite(Number(statement.grossAmount))) {
      const baseGross = Math.round(Number(statement.grossAmount));
      const extraFee =
        project?.contractType === 'COST_PLUS' &&
        Number.isFinite(Number(statement.managementFeeAmount))
          ? Math.round(Number(statement.managementFeeAmount))
          : 0;
      return baseGross + extraFee;
    }

    // 1. Prefer period currentTotal / periodAmount first so multiple statements don't double-count cumulative amounts
    const periodFields = [
      statement.currentTotal,
      statement.periodAmount,
      statement.totalAmount,
      statement.approvedAmount,
      statement.finalPayableAmount,
      statement.netAmount,
      statement.payableAmount,
      statement.employerTotal,
      statement.consultantTotal,
      statement.contractorTotal,
      statement.amount,
      statement.total
    ];

    for (const val of periodFields) {
      if (val !== undefined && val !== null && Number(val) !== 0 && Number.isFinite(Number(val))) {
        return Math.round(Number(val));
      }
    }

    // 2. Calculate from values array (using period progress directly, or delta when only cumulativeProgressPercent exists)
    const rawValues = statement.values || statement.items || statement.rows || [];
    if (Array.isArray(rawValues) && rawValues.length > 0) {
      let total = 0;
      const projNodes = allCbsNodes.filter((n) => 
        !n.projectId || !statement.projectId || String(n.projectId).trim() === String(statement.projectId).trim()
      );

      const projectWbs = project?.wbsScheduleMapping || project?.cbsMapping || [];
      const isCostPlus = project?.contractType === 'COST_PLUS';
      const defaultFeePct = Number(
        (project as any)?.costPlusTerms?.baseManagementFeePercent ??
        (project as any)?.costPlusTerms?.managementFeePercent ??
        0
      );

      rawValues.forEach((v: any) => {
        const node = projNodes.find((n) => 
          (v.cbsNodeId && n.id === v.cbsNodeId) ||
          n.id === v.cbsId || 
          n.code === v.cbsId || 
          n.id === v.itemCode || 
          n.code === v.itemCode || 
          n.id === v.code || 
          n.code === v.code
        );

        const wbsItem = projectWbs.find((w) => 
          w.cbsCode === v.cbsId || 
          w.cbsCode === v.itemCode || 
          w.cbsCode === v.code
        );

        const resolvedFeePct = isCostPlus
          ? node
            ? resolveCostPlusNodeFeeInfo(node, project).feePercent
            : (wbsItem as any)?.isFeeExempt
              ? 0
              : Number((wbsItem as any)?.costPlusFeePercent ?? defaultFeePct)
          : 0;

        const directItemAmt = Number(
          v.currentAmount ??
          v.currentPeriodValue ??
          v.employerValue ??
          v.approvedAmount ??
          v.amount ??
          v.total ??
          v.netAmount ??
          0
        );

        if (directItemAmt !== 0 && Number.isFinite(directItemAmt)) {
          total += isCostPlus ? directItemAmt * (1 + resolvedFeePct / 100) : directItemAmt;
          return;
        }

        const nodeBudget =
          (isCostPlus && node?.directCostAmount !== undefined && Number.isFinite(Number(node.directCostAmount)))
            ? Math.max(0, Number(node.directCostAmount))
            : (node?.budget || wbsItem?.allocatedAmount || ((node?.quantity || wbsItem?.quantity || 1) * (node?.unitPrice || wbsItem?.unitPrice || 0)));

        const explicitPeriodPercent =
          v.employerProgressPercent ??
          v.consultantProgressPercent ??
          v.currentProgressPercent ??
          v.contractorProgressPercent;

        let periodPercent = 0;
        if (explicitPeriodPercent !== undefined && explicitPeriodPercent !== null && Number.isFinite(Number(explicitPeriodPercent))) {
          periodPercent = Number(explicitPeriodPercent);
        } else {
          const cumPercent = Number(v.cumulativeProgressPercent ?? v.progressPercent ?? 0);
          const prevPercent = Number(v.previousProgressPercent ?? 0);
          periodPercent = cumPercent - prevPercent;
        }

        if (periodPercent !== 0 && nodeBudget > 0) {
          let rowAmt = (periodPercent / 100) * nodeBudget;
          if (isCostPlus) {
            rowAmt = rowAmt * (1 + resolvedFeePct / 100);
          }
          total += rowAmt;
        } else {
          const qty = Number(v.employerQuantity ?? v.consultantQuantity ?? v.currentQuantity ?? v.approvedQuantity ?? v.quantity ?? 0);
          const uPrice = Number(node?.unitPrice || wbsItem?.unitPrice || (nodeBudget && (node?.quantity || 1) ? nodeBudget / (node?.quantity || 1) : 0));
          if (qty !== 0 && uPrice > 0) {
            let rowAmt = qty * uPrice;
            if (isCostPlus) {
              rowAmt = rowAmt * (1 + resolvedFeePct / 100);
            }
            total += rowAmt;
          }
        }
      });

      if (total !== 0) return Math.round(total);
    }

    // 3. Fallback to cumulativeAmount if only a single statement or no period breakdown exists
    if (statement.cumulativeAmount && Number(statement.cumulativeAmount) > 0) {
      return Math.round(Number(statement.cumulativeAmount));
    }

    return 0;
  }

  /**
   * Calculate Effective Contract Budget (BAC), Variations, 4-Contract-Type Rules, Adjustments, and Approved EOT / Loss Claims
   * Connects Planning & Control with Contract Management, Variations, Adjustments, EOT Claims, and Loss Claims.
   */
  public static calculateEffectiveProjectContractState(projectId: string, fallbackProject?: Project | null): {
    contractType: 'FEHREST_BAHA' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS';
    contractTypeLabel: string;
    rulesOfCreditLabel: string;
    hasValidBudget: boolean;
    initialBudget: number;
    approvedVariationsAmount: number;
    effectiveBAC: number;
    adjustmentAmount: number;
    variationPercent: number;
    ceilingThresholdLabel: string;
    isArticle29Applicable: boolean;
    isNear25Ceiling: boolean;
    isOver25Ceiling: boolean;
    costPlusFeePercent: number;
    costCeiling: number;
    isNearCostCeiling: boolean;
    isOverCostCeiling: boolean;
    approvedEotDays: number;
    pendingEotDays: number;
    approvedLossClaimAmount: number;
  } {
    const allProjects = loadFromStorage<Project[]>(PROJECTS_STORAGE_KEY, []).filter(Boolean);
    const proj = allProjects.find(p => p && String(p.id).trim() === String(projectId).trim()) || fallbackProject;

    const rawType = String(proj?.contractType || 'FEHREST_BAHA').toUpperCase();
    const contractType: 'FEHREST_BAHA' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS' =
      rawType === 'CBS' ? 'CBS' :
      rawType === 'LUMP_SUM' ? 'LUMP_SUM' :
      rawType === 'COST_PLUS' ? 'COST_PLUS' : 'FEHREST_BAHA';

    const contractTypeLabel =
      contractType === 'CBS' ? 'ساختار شکست کار و هزینه (CBS)' :
      contractType === 'LUMP_SUM' ? 'پیمان سرجمع (Lump-Sum / مایلستونی)' :
      contractType === 'COST_PLUS' ? 'مدیریت پیمان (Cost-Plus / درصدی)' :
      'فهرست‌بهای واحد پایه (متره و برآورد)';

    const rulesOfCreditLabel =
      contractType === 'CBS' ? 'مبنای سنجش پیشرفت: درصد تحقق گره‌های CBS و احجام بسته‌های کاری (Roll-up دقیق)' :
      contractType === 'LUMP_SUM' ? 'مبنای سنجش پیشرفت: تکمیل مایلستون‌ها منوط به عبور از دروازه کنترل کیفیت (QC Hold Point Gate)' :
      contractType === 'COST_PLUS' ? 'مبنای سنجش پیشرفت: هزینه مستقیم قابل بازپرداخت + ضریب حق‌الزحمه مدیریت پیمان در سقف GMP' :
      'مبنای سنجش پیشرفت: احجام صورتجلسات و ریزمتره‌های تاییدشده فهرست‌بها (BOQ) و تفکیک تعدیل آحادبها';

    // Remove synthetic 40B fallback — accurately preserve 0 if budget is not registered yet
    const initialBudget = Number(proj?.initialBudget || proj?.baseBudget || 0);
    const hasValidBudget = initialBudget > 0;

    // 1. Check approved Contract Revisions directly on Project (excluding PRICE_ADJUSTMENT so تعدیل stays isolated)
    const projRevisions = Array.isArray(proj?.revisions) ? proj.revisions : [];
    const approvedProjRevs = projRevisions.filter(
      (r: any) =>
        (!r.status || r.status === 'APPROVED') &&
        String(r.type || '').trim().toUpperCase() !== 'PRICE_ADJUSTMENT'
    );
    const syncedVariationIds = new Set<string>(
      approvedProjRevs.map((r: any) => String(r.sourceVariationId || '')).filter(Boolean)
    );
    const projRevisionsSum = approvedProjRevs.reduce(
      (sum: number, r: any) => sum + Number(r.amountDifference || 0),
      0
    );

    // 2. Check ONLY Final-Frozen Variation Orders in Technical Office (never count Step-1 unfrozen APPROVED_BY_EMPLOYER!)
    const variations = loadNonEmptyArray<any>('hamyar_variations', 'hamyar_variation_orders').filter(Boolean);
    const projVariations = variations.filter(v =>
      String(v.projectId ?? '').trim() === String(projectId).trim() &&
      !syncedVariationIds.has(String(v.id ?? '')) &&
      isVariationOrderApproved(v)
    );
    const isBreakdownType = contractType === 'CBS' || contractType === 'LUMP_SUM' || contractType === 'COST_PLUS';
    const projCbsNodesForVo = isBreakdownType
      ? loadFromStorage<any[]>('hamyar_cbs_nodes', []).filter(
          (n) => n && !n.isArchived && String(n.projectId ?? '').trim() === String(projectId).trim()
        )
      : [];
    const cbsNodeByCodeForVo = new Map<string, any>();
    projCbsNodesForVo.forEach((n) => {
      const nc = String(n.code || '').trim();
      if (nc && !cbsNodeByCodeForVo.has(nc)) cbsNodeByCodeForVo.set(nc, n);
    });

    const unsyncedVariationsSum = projVariations.reduce((sum, v) => {
      const delta = Number(
        v.totalAmountDelta ??
          v.netDifferenceAmount ??
          v.totalDifference ??
          v.amountDifference ??
          v.amountDelta ??
          0
      );
      if (delta !== 0 && Number.isFinite(delta)) return sum + delta;
      if (Array.isArray(v.items)) {
        const items = v.items.filter(Boolean);
        const parentCodes = new Set<string>();
        items.forEach((it: any) => {
          const c = String(it.code || '').trim();
          if (c.includes('.')) {
            const parts = c.split('.');
            for (let i = 1; i < parts.length; i++) {
              parentCodes.add(parts.slice(0, i).join('.'));
            }
          }
        });
        return sum + items.reduce((s: number, it: any) => {
          const c = String(it.code || '').trim();
          if (parentCodes.has(c)) return s;
          if (it.amountDelta !== undefined) return s + Number(it.amountDelta || 0);
          const origAmt = Number(it.originalAmount ?? (Number(it.originalQty || 0) * Number(it.unitPrice || 0)));
          const effQty = Number(it.employerQty ?? it.consultantQty ?? it.contractorQty ?? it.originalQty ?? 0);
          const effAmt = Number(it.employerAmount ?? it.consultantAmount ?? it.contractorAmount ?? (effQty * Number(it.unitPrice || 0)));
          const matchedNode = c ? cbsNodeByCodeForVo.get(c) : undefined;
          const mult = isBreakdownType
            ? resolveBreakdownVariationMultiplier(proj, { ...it, cbsNode: matchedNode })
            : 1;
          return s + Math.round((effAmt - origAmt) * mult);
        }, 0);
      }
      return sum;
    }, 0);

    // 3. Fallback: Check approved Contract Revisions in CBS Contracts
    const cbsContracts = loadFromStorage<any[]>('hamyar_cbs_contracts', []).filter(Boolean);
    const projContracts = cbsContracts.filter(c => String(c.projectId ?? '').trim() === String(projectId).trim());
    let contractRevisionsSum = 0;
    projContracts.forEach(c => {
      if (Array.isArray(c.revisions)) {
        c.revisions
          .filter(
            (r: any) =>
              r &&
              r.status === 'APPROVED' &&
              String(r.type || '').trim().toUpperCase() !== 'PRICE_ADJUSTMENT'
          )
          .forEach((r: any) => {
            contractRevisionsSum += Number(r.amountDifference || 0);
          });
      }
    });

    const combinedProjectAndVoSum = projRevisionsSum + unsyncedVariationsSum;
    const approvedVariationsAmount =
      combinedProjectAndVoSum !== 0 ? combinedProjectAndVoSum : contractRevisionsSum;
    const effectiveBAC = Math.max(0, initialBudget + approvedVariationsAmount);
    const variationPercent = initialBudget > 0 ? Number(((approvedVariationsAmount / initialBudget) * 100).toFixed(1)) : 0;

    // Price Escalation (تعدیل) — applies to adjustable Unit-Price, Lump-Sum, and CBS/EPC contracts (0 for Cost-Plus or FIXED_NO_ADJUSTMENT)
    const adjustments = loadNonEmptyArray<any>('hamyar_adjustments').filter(Boolean);
    const adjustmentAmount = isProjectAdjustmentDisabled(proj)
      ? 0
      : adjustments
          .filter(a =>
            a &&
            !isDocumentArchived(a) &&
            String(a.projectId ?? '').trim() === String(projectId).trim() &&
            isAdjustmentRecordApproved(a)
          )
          .reduce((sum, a) => sum + resolveAdjustmentNetAmount(a), 0);

    // Contract-type specific ceiling thresholds (aligned with contractLegalMetricsService)
    const isArticle29Applicable = contractType === 'FEHREST_BAHA';
    const maxVarCeilingPct = resolveContractVariationCeilingPercent(proj);
    const absVarPct = Math.abs(variationPercent);
    const hasPercentageCeiling = maxVarCeilingPct > 0 && contractType !== 'COST_PLUS';
    const isNear25Ceiling =
      hasPercentageCeiling && absVarPct >= maxVarCeilingPct * 0.8 && absVarPct <= maxVarCeilingPct;
    const isOver25Ceiling = hasPercentageCeiling && absVarPct > maxVarCeilingPct;

    const costPlusFeePercent = Number(
      (proj as any)?.costPlusTerms?.baseManagementFeePercent ??
      (proj as any)?.costPlusTerms?.managementFeePercent ??
      (proj as any)?.costPlusFeePercent ??
      12
    );
    const effectiveGmpCeiling =
      contractType === 'COST_PLUS' ? resolveEffectiveGmpCeiling(proj) : 0;
    const costCeiling =
      effectiveGmpCeiling > 0
        ? effectiveGmpCeiling
        : Number(
            (proj as any)?.costPlusTerms?.costCeiling ||
              (proj as any)?.costPlusTerms?.gmpAmount ||
              effectiveBAC ||
              0
          );

    const ceilingThresholdLabel =
      contractType === 'FEHREST_BAHA'
        ? `سقف قانونی ±${maxVarCeilingPct}٪ ماده ۲۹ نشریه ۴۳۱۱`
        : contractType === 'CBS'
        ? `سقف تغییرات محدوده EPC (ماده ۲۲ نشریه ۵۴۹۰: ±${maxVarCeilingPct}٪)`
        : contractType === 'LUMP_SUM'
        ? `سقف تغییرات پیمان سرجمع (بخشنامه ۶۴۰۵: ±${maxVarCeilingPct}٪)`
        : `سقف اعتبار هزینه (GMP) + حق‌الزحمه ${costPlusFeePercent}٪`;

    // 4. Delay / EOT Claims + Approved Variation/Contract Revision durationDifference
    const eotClaims = loadNonEmptyArray<any>('delay_claims_list', 'hamyar_delay_claims').filter(Boolean);
    const projEot = eotClaims.filter(c => String(c.projectId ?? '').trim() === String(projectId).trim());
    let approvedEotDays = 0;
    let pendingEotDays = 0;
    projEot.forEach(c => {
      const isApproved = c.status === WorkflowStatus.APPROVED_BY_EMPLOYER || c.status === 'APPROVED_BY_EMPLOYER' || c.status === 'APPROVED' || c.isFinalFrozen;
      const days = Number(c.totalEmployerApprovedDays ?? c.totalConsultantApprovedDays ?? c.totalNetDays ?? c.totalClaimedDays ?? 0);
      if (isApproved) approvedEotDays += days;
      else if (c.status !== WorkflowStatus.REJECTED) pendingEotDays += days;
    });

    const projRevisionEotDays = approvedProjRevs.reduce((sum: number, r: any) => {
      const d = Number(r?.durationDifference || 0);
      return d > 0 ? sum + d : sum;
    }, 0);
    const unsyncedVoEotDays = projVariations.reduce((sum: number, v: any) => {
      const d = Number(v?.timeExtensionDays ?? v?.durationDifference ?? 0);
      return Number.isFinite(d) && d > 0 ? sum + d : sum;
    }, 0);
    let contractRevisionEotDays = 0;
    projContracts.forEach(c => {
      if (Array.isArray(c.revisions)) {
        c.revisions.filter((r: any) => r && r.status === 'APPROVED').forEach((r: any) => {
          const d = Number(r.durationDifference || 0);
          if (d > 0) contractRevisionEotDays += d;
        });
      }
    });
    const combinedRevisionEotDays = Math.max(projRevisionEotDays + unsyncedVoEotDays, contractRevisionEotDays);
    if (combinedRevisionEotDays > approvedEotDays) {
      approvedEotDays = combinedRevisionEotDays;
    }

    // 5. Loss Claims
    const lossClaims = loadNonEmptyArray<any>('hamyar_loss_claims', 'loss_claims_list').filter(Boolean);
    const projLoss = lossClaims.filter(c => String(c.projectId ?? '').trim() === String(projectId).trim());
    let approvedLossClaimAmount = 0;
    projLoss.forEach(c => {
      const isApproved = c.status === WorkflowStatus.APPROVED_BY_EMPLOYER || c.status === 'APPROVED_BY_EMPLOYER' || c.status === 'APPROVED' || c.isFinalFrozen;
      if (isApproved) {
        approvedLossClaimAmount += Number(c.totalEmployerApprovedAmount ?? c.totalConsultantApprovedAmount ?? c.totalClaimedAmount ?? 0);
      }
    });

    return {
      contractType,
      contractTypeLabel,
      rulesOfCreditLabel,
      hasValidBudget,
      initialBudget,
      approvedVariationsAmount,
      effectiveBAC,
      adjustmentAmount,
      variationPercent,
      ceilingThresholdLabel,
      isArticle29Applicable,
      isNear25Ceiling,
      isOver25Ceiling,
      costPlusFeePercent,
      costCeiling,
      isNearCostCeiling: false,
      isOverCostCeiling: false,
      approvedEotDays,
      pendingEotDays,
      approvedLossClaimAmount
    };
  }

  /**
   * Automatically fetch Actual Cost (AC) directly from approved/frozen statements in all storage keys
   * Supports all 4 contract types (FEHREST_BAHA, CBS, LUMP_SUM, COST_PLUS)
   */
  public static fetchACFromApprovedStatements(projectId: string): {
    totalAC: number;
    baseAC: number;
    statementsAC?: number;
    unbilledMaterialsAC?: number;
    unbilledMaterialsFeeAC?: number;
    contractorInternalMaterialsAC?: number;
    employerSuppliedInboundValue?: number;
    materialsConsumedAC?: number;
    materialsInventoryValue?: number;
    unbilledMaterialsVoucherCount?: number;
    directCostAC: number;
    managementFeeAC: number;
    adjustmentAmount: number;
    statementCount: number;
    approvedStatementIds: string[];
    statementsSummary: Array<{ id: string; number: string; date: string; amount: number; type: 'TRADITIONAL' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS'; isCumulative?: boolean }>;
  } {
    const statements = loadFromStorage<any[]>(STATEMENTS_STORAGE_KEY, []);
    const cbsStatements = loadFromStorage<any[]>(CBS_STATEMENTS_STORAGE_KEY, []);
    const contractorStatements = loadStorageSafeArray('hamyar_contractor_statements');
    const priceListStatements = loadStorageSafeArray('hamyar_price_list_statements');
    const progressStatements = loadStorageSafeArray('hamyar_progress_statements');

    function loadStorageSafeArray(key: string): any[] {
      const arr = loadFromStorage<any[]>(key, []);
      return Array.isArray(arr) ? arr : [];
    }

    const allMinutes = loadFromStorage<any[]>(MINUTES_STORAGE_KEY, []).filter(
      (m) => m && !isDocumentArchived(m)
    );
    const allMetres = loadFromStorage<any[]>(METRES_STORAGE_KEY, []).filter(
      (m) => m && !isDocumentArchived(m)
    );
    const allEstimates = loadFromStorage<any[]>(ESTIMATES_STORAGE_KEY, []).filter(Boolean);
    const allVariations = loadNonEmptyArray<any>('hamyar_variations', 'hamyar_variation_orders').filter(
      (v) => v && !isDocumentArchived(v)
    );
    const allCbsNodes = loadFromStorage<any[]>(CBS_NODES_STORAGE_KEY, []).filter(Boolean);
    const allProjects = loadFromStorage<Project[]>(PROJECTS_STORAGE_KEY, []).filter(Boolean);

    const currentProject = allProjects.find(
      (p) => p && String(p.id).trim() === String(projectId).trim()
    );
    const projContractType = String(currentProject?.contractType || 'FEHREST_BAHA').toUpperCase();

    const seenIds = new Set<string>();
    const seenProjNumKeys = new Set<string>();
    const allCombinedStatements: Array<{ statement: any; defaultType: 'TRADITIONAL' | 'CBS' }> = [];

    const normalizeStmtNumForDedup = (raw: any): string => {
      const str = String(raw || '')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .trim();
      const digits = str.replace(/[^0-9]/g, '');
      const parsed = digits ? parseInt(digits, 10) : NaN;
      return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : str;
    };

    const addStatements = (list: any[], type: 'TRADITIONAL' | 'CBS') => {
      if (Array.isArray(list)) {
        list.forEach((s) => {
          if (!s) return;
          const sid = s.id ? String(s.id) : '';
          if (sid && seenIds.has(sid)) return;
          const sProj = String(s.projectId || s.project_id || s.projId || s.project || '').trim();
          const sNum = normalizeStmtNumForDedup(s.number);
          const statusUp = String(s.status || '').trim().toUpperCase();
          const isCountableForNumDedup =
            !isDocumentArchived(s) &&
            s.isSuperseded !== true &&
            statusUp !== WorkflowStatus.REJECTED &&
            statusUp !== 'REJECTED' &&
            Boolean(sProj && sNum);
          const projNumKey = isCountableForNumDedup ? `${sProj}::${sNum}` : '';
          if (projNumKey && seenProjNumKeys.has(projNumKey)) return;

          if (sid) seenIds.add(sid);
          if (projNumKey) seenProjNumKeys.add(projNumKey);
          allCombinedStatements.push({
            statement: sid ? s : { ...s, id: `stmt_${Math.random()}` },
            defaultType: type,
          });
        });
      }
    };

    addStatements(cbsStatements, 'CBS');
    addStatements(statements, 'TRADITIONAL');
    addStatements(contractorStatements, 'TRADITIONAL');
    addStatements(priceListStatements, 'TRADITIONAL');
    addStatements(progressStatements, 'CBS');

    const isProjectMatch = (s: any) => {
      if (!s) return false;
      if (!projectId) return false;
      const sProj = String(s.projectId || s.project_id || s.projId || s.project || '').trim();
      const targetProj = String(projectId).trim();
      // Never leak unassigned statements across projects
      if (!sProj) return false;

      const cleanS = sProj.toLowerCase().replace(/^p(roj)?[-_]?/i, '');
      const cleanTarget = targetProj.toLowerCase().replace(/^p(roj)?[-_]?/i, '');
      return sProj === targetProj || sProj.toLowerCase() === targetProj.toLowerCase() || cleanS === cleanTarget;
    };

    const isStatementApproved = (s: any) => {
      if (!s || isDocumentArchived(s) || s.isSuperseded === true) return false;
      if (isStatementEmployerApproved(s)) return true;

      const statusRaw =
        s.status ||
        s.workflowStatus ||
        (s.workflowHistory?.length ? s.workflowHistory[s.workflowHistory.length - 1]?.toStatus : '');
      const status = String(statusRaw || '').trim().toUpperCase();
      const statusFa = String(statusRaw || '').trim();

      if (
        status === WorkflowStatus.REJECTED ||
        status === 'REJECTED' ||
        status === WorkflowStatus.DRAFT ||
        status === 'DRAFT' ||
        statusFa.includes('رد شده')
      ) {
        return false;
      }

      const isEmployerApprovedStatus =
        status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
        status === 'APPROVED_BY_EMPLOYER' ||
        status === 'FINAL_APPROVED' ||
        status === 'FINAL_APPROVE' ||
        status === 'PAID' ||
        status === 'APPROVED' ||
        status === 'CONFIRMED' ||
        statusFa.includes('تایید نهایی') ||
        statusFa.includes('تایید کارفرما') ||
        statusFa.includes('مصوب کارفرما') ||
        statusFa.includes('منجمد');

      if (isEmployerApprovedStatus) return true;

      // Only inspect the LATEST workflow transition (never stale historical comments or rejection notes mentioning 'کارفرما')
      const lastEvent =
        Array.isArray(s.workflowHistory) && s.workflowHistory.length > 0
          ? s.workflowHistory[s.workflowHistory.length - 1]
          : null;
      if (
        lastEvent &&
        (lastEvent.toStatus === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          lastEvent.toStatus === 'APPROVED_BY_EMPLOYER' ||
          lastEvent.action === 'FINAL_APPROVE' ||
          lastEvent.action === 'APPROVE_BY_EMPLOYER')
      ) {
        return true;
      }

      return false;
    };

    let incrementalAC = 0;
    let maxCumulativeTraditionalAC = 0;
    let directCostAC = 0;
    let managementFeeAC = 0;
    const approvedStatementIds: string[] = [];
    const statementsSummary: Array<{ id: string; number: string; date: string; amount: number; type: 'TRADITIONAL' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS'; isCumulative?: boolean }> = [];

    const defaultCostPlusFeePct = Number(
      (currentProject as any)?.costPlusTerms?.baseManagementFeePercent ??
      (currentProject as any)?.costPlusTerms?.managementFeePercent ??
      (currentProject as any)?.costPlusFeePercent ??
      0
    );

    allCombinedStatements
      .filter(({ statement: s }) => !isDocumentArchived(s) && s?.isSuperseded !== true && isProjectMatch(s) && isStatementApproved(s))
      .forEach(({ statement: s, defaultType }) => {
        const isCbsStructure =
          defaultType === 'CBS' ||
          s.type === 'CBS' ||
          s.contractType === 'CBS' ||
          s.contractType === 'LUMP_SUM' ||
          s.contractType === 'COST_PLUS' ||
          projContractType === 'CBS' ||
          projContractType === 'LUMP_SUM' ||
          projContractType === 'COST_PLUS' ||
          (Array.isArray(s.values) && s.values.some((v: any) => v && (v.cbsId || v.currentProgressPercent !== undefined)));

        let amount = 0;
        if (isCbsStructure) {
          amount = EvmEngineService.calculateCbsStatementAmount(s, allCbsNodes, currentProject);
        } else {
          amount = EvmEngineService.calculateTraditionalStatementAmount(
            s,
            allMinutes,
            allMetres,
            allEstimates,
            currentProject,
            allVariations
          );
        }

        if (
          amount === 0 &&
          !s.financialSnapshot &&
          s.grossAmount === undefined &&
          currentProject?.initialBudget
        ) {
          if (Array.isArray(s.values) && s.values.length > 0) {
            const sumPerc = s.values.reduce((sum: number, v: any) => {
              if (!v) return sum;
              return sum + (Number(v.employerProgressPercent ?? v.currentProgressPercent ?? v.progressPercent ?? 0));
            }, 0);
            if (sumPerc > 0) {
              amount = Math.round((sumPerc / 100) * (currentProject.initialBudget * 0.1));
            }
          }
        }

        const resolvedType: 'TRADITIONAL' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS' =
          projContractType === 'LUMP_SUM' || s.contractType === 'LUMP_SUM' ? 'LUMP_SUM' :
          projContractType === 'COST_PLUS' || s.contractType === 'COST_PLUS' ? 'COST_PLUS' :
          isCbsStructure ? 'CBS' : 'TRADITIONAL';

        const typeTitlePrefix =
          resolvedType === 'LUMP_SUM' ? 'صورت‌وضعیت سرجمع (مایلستونی)' :
          resolvedType === 'COST_PLUS' ? 'صورت‌وضعیت مدیریت پیمان' :
          resolvedType === 'CBS' ? 'صورت‌وضعیت CBS' :
          'صورت‌وضعیت فهرست‌بها';

        // Check whether traditional statement represents cumulative work-to-date
        const hasSnapshotPeriod = Boolean(
          s.financialSnapshot &&
            (Number.isFinite(Number(s.financialSnapshot.periodGross)) ||
              Number.isFinite(Number(s.financialSnapshot.periodGrossAmount)))
        );
        const hasExplicitPeriodField = Boolean(
          hasSnapshotPeriod ||
          (s.periodAmount && Number(s.periodAmount) > 0) ||
          (s.currentPeriodAmount && Number(s.currentPeriodAmount) > 0) ||
          (s.netPeriodAmount && Number(s.netPeriodAmount) > 0) ||
          (s.grossPeriodAmount && Number(s.grossPeriodAmount) > 0) ||
          (s.currentTotal && Number(s.currentTotal) > 0)
        );
        const isCumulativeTraditional = !isCbsStructure && !hasExplicitPeriodField;

        if (isCumulativeTraditional) {
          maxCumulativeTraditionalAC = Math.max(maxCumulativeTraditionalAC, amount);
        } else {
          incrementalAC += amount;
        }

        if (resolvedType === 'COST_PLUS') {
          const explicitDirect = Number(
            s.financialSnapshot?.periodGrossAmount ?? s.directCostAmount ?? s.reimbursableCost ?? 0
          );
          const explicitFee = Number(
            s.financialSnapshot?.managementFeeAmount ?? s.managementFeeAmount ?? s.feeAmount ?? 0
          );
          if (explicitDirect > 0 || explicitFee > 0) {
            directCostAC += explicitDirect || Math.max(0, amount - explicitFee);
            managementFeeAC += explicitFee || Math.max(0, amount - explicitDirect);
          } else {
            const directPart = Math.round(amount / (1 + defaultCostPlusFeePct / 100));
            directCostAC += directPart;
            managementFeeAC += Math.max(0, amount - directPart);
          }
        } else {
          directCostAC += amount;
        }

        approvedStatementIds.push(s.id);
        statementsSummary.push({
          id: s.id,
          number: s.number
            ? String(s.number).startsWith('صورت')
              ? s.number
              : `${typeTitlePrefix} شماره ${s.number}`
            : `${typeTitlePrefix} ${s.id}`,
          date: s.date || s.statementDate || s.periodEndDate || s.endDate || s.startDate || getTodayShamsi(),
          amount,
          type: resolvedType,
          isCumulative: isCumulativeTraditional
        });
      });

    const baseAC = incrementalAC + maxCumulativeTraditionalAC;

    // Separate approved Price Escalation (تعدیل) so base CPI compares EV vs base AC cleanly (0 when contract disables adjustment)
    const projForAdjCheck = loadNonEmptyArray<Project>(PROJECTS_STORAGE_KEY).find(
      p => p && String(p.id ?? '').trim() === String(projectId).trim()
    );
    const adjustments = loadNonEmptyArray<any>('hamyar_adjustments');
    const adjustmentAmount = isProjectAdjustmentDisabled(projForAdjCheck)
      ? 0
      : adjustments
          .filter(a =>
            a &&
            !isDocumentArchived(a) &&
            String(a.projectId ?? '').trim() === String(projectId).trim() &&
            isAdjustmentRecordApproved(a)
          )
          .reduce((sum, a) => sum + resolveAdjustmentNetAmount(a), 0);

    const sortedSummary = [...statementsSummary].sort((a, b) => compareShamsiDates(b.date, a.date));
    const latestApprovedStatementDate = sortedSummary[0]?.date || null;

    // Integrate warehouse material consumption (net MIV - MRV) strictly AFTER the latest approved statement
    // (or full project net MIV consumption if no statement is approved yet) to avoid double-counting billed work.
    const mrsList = loadStorageSafeArray('hamyar_mrs');
    const mivList = loadStorageSafeArray('hamyar_mivs');
    const mrvList = loadStorageSafeArray('hamyar_mrvs');
    const stocktakingList = loadStorageSafeArray('hamyar_stocktaking');
    const catalogList = loadStorageSafeArray('hamyar_material_catalog');
    const effectiveProj = projForAdjCheck || currentProject || null;
    const claimedInvoiceRefs = new Set<string>();
    if (projContractType === 'COST_PLUS' && Array.isArray(cbsStatements)) {
      cbsStatements.forEach((s: any) => {
        if (!s || isDocumentArchived(s)) return;
        if (String(s.projectId ?? '').trim() !== String(projectId).trim()) return;
        const stUp = String(s.workflowStatus || s.status || '').trim().toUpperCase();
        if (stUp === 'REJECTED') return;
        (Array.isArray(s.values) ? s.values : []).forEach((v: any) => {
          if (Math.abs(Number(v?.currentProgressPercent || 0)) <= 0.0001) return;
          const rawRef = String(v?.invoiceReference || '').trim();
          if (!rawRef) return;
          rawRef
            .split(/[,،;|\n]+/)
            .map((t: string) => t.trim())
            .filter(Boolean)
            .forEach((tok: string) => claimedInvoiceRefs.add(tok));
        });
      });
    }

    const materialsAc = computeMaterialsActualCostForEvm({
      projectId,
      project: effectiveProj,
      mrsList,
      mivList,
      mrvList,
      stocktakingList,
      catalogList,
      estimates: allEstimates,
      latestApprovedStatementDate,
      approvedStatementsCount: approvedStatementIds.length,
      claimedInvoiceRefs,
    });

    const baseDirectCost =
      maxCumulativeTraditionalAC > 0 && incrementalAC === 0 ? baseAC : directCostAC;

    let unbilledMaterialsDirectAC = 0;
    let unbilledMaterialsFeeAC = 0;
    let unbilledMaterialsAC = 0;
    let contractorInternalMaterialsAC = 0;
    let unbilledMaterialsVoucherCount = materialsAc.unbilledVoucherCount;

    if (projContractType === 'LUMP_SUM') {
      // In Lump-Sum contracts, Contractor warehouse consumption does NOT increase Employer contractual AC
      contractorInternalMaterialsAC = materialsAc.unbilledConsumedCost;
      unbilledMaterialsDirectAC = 0;
      unbilledMaterialsFeeAC = 0;
      unbilledMaterialsAC = 0;
      unbilledMaterialsVoucherCount = 0;
    } else if (projContractType === 'COST_PLUS') {
      // In Cost-Plus contracts, once invoiced MRS tracking is active, strictly use unbilled invoiced MRS purchases
      // (avoid falling back to MIV consumption and double-counting already-billed purchases when issued).
      const useInvoicedInbound = materialsAc.invoicedInboundValue > 0;
      unbilledMaterialsDirectAC = useInvoicedInbound
        ? materialsAc.unbilledInvoicedInboundCost
        : materialsAc.unbilledConsumedCost;
      unbilledMaterialsVoucherCount = useInvoicedInbound
        ? materialsAc.unbilledInvoicedVoucherCount
        : materialsAc.unbilledVoucherCount;
      const materialsFeePct = Math.max(
        0,
        Number(
          (effectiveProj as any)?.costPlusTerms?.materialsFeePercent ??
            defaultCostPlusFeePct ??
            0
        ) || 0
      );
      unbilledMaterialsFeeAC = Math.round(unbilledMaterialsDirectAC * (materialsFeePct / 100));
      unbilledMaterialsAC = unbilledMaterialsDirectAC + unbilledMaterialsFeeAC;
    } else {
      unbilledMaterialsDirectAC = materialsAc.unbilledConsumedCost;
      unbilledMaterialsFeeAC = 0;
      unbilledMaterialsAC = unbilledMaterialsDirectAC;
    }

    const totalAC = baseAC + unbilledMaterialsAC;

    return {
      totalAC,
      baseAC,
      statementsAC: baseAC,
      unbilledMaterialsAC,
      unbilledMaterialsFeeAC,
      contractorInternalMaterialsAC,
      employerSuppliedInboundValue: materialsAc.employerSuppliedInboundValue,
      materialsConsumedAC: materialsAc.totalNetConsumedCost,
      materialsInventoryValue: materialsAc.totalInventoryValue,
      unbilledMaterialsVoucherCount,
      directCostAC: baseDirectCost + unbilledMaterialsDirectAC,
      managementFeeAC: managementFeeAC + unbilledMaterialsFeeAC,
      adjustmentAmount,
      statementCount: approvedStatementIds.length,
      approvedStatementIds,
      statementsSummary: sortedSummary,
    };
  }

  /**
   * Calculate all EVM Key Indices and Forecasting values
   */
  public static calculateEvmIndices(params: {
    bac: number;
    pv: number;
    ev: number;
    ac: number;
    forecastMethod?: 'STANDARD' | 'CRITICAL_RATIO' | 'REVISED_BUDGET';
  }): {
    sv: number; // Schedule Variance
    cv: number; // Cost Variance
    spi: number; // Schedule Performance Index
    cpi: number; // Cost Performance Index
    eac: number; // Estimate at Completion
    vac: number; // Variance at Completion
    tcpi: number; // To-Complete Performance Index
    status: {
      scheduleStatus: 'AHEAD' | 'ON_TRACK' | 'SLIGHT_DELAY' | 'CRITICAL_DELAY';
      costStatus: 'UNDER_BUDGET' | 'ON_BUDGET' | 'SLIGHT_OVER' | 'CRITICAL_OVER';
    };
  } {
    const { bac, pv, ev, ac, forecastMethod = 'STANDARD' } = params;

    // Schedule Variance: SV = EV - PV (ریالی)
    const sv = ev - pv;

    // Cost Variance: CV = EV - AC (ریالی)
    const cv = ev - ac;

    // Schedule Performance Index: SPI = EV / PV
    const spi = pv > 0 ? Math.round((ev / pv) * 1000) / 1000 : 1.0;

    // Cost Performance Index: CPI = EV / AC (returns 0 when no approved AC statement exists yet)
    const cpi = ac > 0 ? Math.round((ev / ac) * 1000) / 1000 : 0;

    // Estimate at Completion (EAC):
    let eac = bac;
    if (ac <= 0) {
      eac = bac;
    } else if (forecastMethod === 'STANDARD') {
      // EAC = BAC / CPI (فرض تداوم بازده هزینه فعلی)
      eac = cpi > 0 ? Math.round(bac / cpi) : Math.round(ac + Math.max(0, bac - ev));
    } else if (forecastMethod === 'CRITICAL_RATIO') {
      // EAC = AC + (BAC - EV) / (CPI * SPI) (فرض تاثیر توامان هزینه و زمان)
      const cr = Math.max(0.1, cpi * spi);
      eac = Math.round(ac + Math.max(0, bac - ev) / cr);
    } else {
      // EAC = AC + (BAC - EV) (فرض بازگشت بهره‌وری به برنامه اولیه)
      eac = Math.round(ac + Math.max(0, bac - ev));
    }

    // Variance at Completion: VAC = BAC - EAC
    const vac = ac > 0 ? bac - eac : 0;

    // To-Complete Performance Index: TCPI = (BAC - EV) / (BAC - AC)
    const remainingBudget = bac - ac;
    const remainingWork = bac - ev;
    const tcpi = remainingBudget > 0 ? Math.round((remainingWork / remainingBudget) * 1000) / 1000 : 1.0;

    // Qualitative status determination
    let scheduleStatus: 'AHEAD' | 'ON_TRACK' | 'SLIGHT_DELAY' | 'CRITICAL_DELAY' = 'ON_TRACK';
    if (spi >= 1.05) scheduleStatus = 'AHEAD';
    else if (spi >= 0.98) scheduleStatus = 'ON_TRACK';
    else if (spi >= 0.88) scheduleStatus = 'SLIGHT_DELAY';
    else scheduleStatus = 'CRITICAL_DELAY';

    let costStatus: 'UNDER_BUDGET' | 'ON_BUDGET' | 'SLIGHT_OVER' | 'CRITICAL_OVER' = 'ON_BUDGET';
    if (ac <= 0) {
      costStatus = 'ON_BUDGET';
    } else if (cpi >= 1.03) {
      costStatus = 'UNDER_BUDGET';
    } else if (cpi >= 0.98) {
      costStatus = 'ON_BUDGET';
    } else if (cpi >= 0.88) {
      costStatus = 'SLIGHT_OVER';
    } else {
      costStatus = 'CRITICAL_OVER';
    }

    return {
      sv,
      cv,
      spi,
      cpi,
      eac,
      vac,
      tcpi,
      status: {
        scheduleStatus,
        costStatus
      }
    };
  }

  /**
   * Calculate Weighted Physical & Financial Progress for a list of activities.
   * Uses unified leaf filtering (EvmEngineService.getLeafActivities) so summary rows are never double-counted.
   */
  public static calculateWeightedProgress(activities: Array<{
    code?: string;
    cbsCode?: string;
    cbsNodeId?: string;
    weightPercent: number;
    financialWeightPercent?: number;
    plannedProgress: number;
    actualProgress: number;
  }>): {
    planned: number;
    actual: number;
    financialPlanned: number;
    financialActual: number;
    totalWeight: number;
    isWeightNormalized: boolean;
  } {
    if (!activities || activities.length === 0) {
      return { planned: 0, actual: 0, financialPlanned: 0, financialActual: 0, totalWeight: 0, isWeightNormalized: true };
    }

    const evalList = EvmEngineService.getLeafActivities(activities);

    let sumWeight = 0;
    let weightedPlanned = 0;
    let weightedActual = 0;
    let sumFinWeight = 0;
    let weightedFinPlanned = 0;
    let weightedFinActual = 0;

    evalList.forEach(act => {
      const w = Number(act.weightPercent) || 0;
      const fw = act.financialWeightPercent !== undefined && Number(act.financialWeightPercent) > 0
        ? Number(act.financialWeightPercent)
        : w;
      const p = Number(act.plannedProgress) || 0;
      const a = Number(act.actualProgress) || 0;

      sumWeight += w;
      weightedPlanned += p * w;
      weightedActual += a * w;

      sumFinWeight += fw;
      weightedFinPlanned += p * fw;
      weightedFinActual += a * fw;
    });

    const isWeightNormalized = Math.abs(sumWeight - 100) <= 0.5;
    const factor = sumWeight > 0 ? sumWeight : 1;
    const finFactor = sumFinWeight > 0 ? sumFinWeight : 1;

    return {
      planned: Math.min(100, Math.round((weightedPlanned / factor) * 100) / 100),
      actual: Math.min(100, Math.round((weightedActual / factor) * 100) / 100),
      financialPlanned: Math.min(100, Math.round((weightedFinPlanned / finFactor) * 100) / 100),
      financialActual: Math.min(100, Math.round((weightedFinActual / finFactor) * 100) / 100),
      totalWeight: Math.round(sumWeight * 100) / 100,
      isWeightNormalized
    };
  }

  /**
   * Generate Cumulative S-Curve Time-Series Data Points (PV, EV, AC over time).
   * Never uses synthetic hardcoded months: derives true time-phased monthly Shamsi PV from active Baseline or WBS schedule.
   */
  public static generateCumulativeSCurveData(params: {
    projectId: string;
    bac: number;
    activities: PlanningActivity[];
    customPeriodRecords?: EvmPeriodCalculation[];
  }): SCurveDataPoint[] {
    const { projectId, bac, activities } = params;

    // 1. Check recorded workflow progress reports in hamyar_planning_reports
    const reports = loadFromStorage<any[]>('hamyar_planning_reports', [])
      .filter(r => String(r.projectId).trim() === String(projectId).trim() && r.reportType !== 'REBASELINE');

    if (reports.length > 0) {
      const sortedReports = [...reports].sort((a, b) =>
        compareShamsiDates(a.periodEndDate || a.periodStartDate || '', b.periodEndDate || b.periodStartDate || '')
      );

      return sortedReports.map(r => {
        const plannedP = Number(r.plannedPhysicalProgress) || 0;
        const actualP = Number(r.actualPhysicalProgress) || 0;
        const finP = Number(r.actualFinancialProgress) || (r.ac && bac > 0 ? Math.round((r.ac / bac) * 1000) / 10 : actualP);

        const pvAmount = r.pv ?? Math.round(bac * (plannedP / 100));
        const evAmount = r.ev ?? Math.round(bac * (actualP / 100));
        const acAmount = r.ac ?? 0;

        return {
          date: r.periodEndDate || r.periodStartDate || r.reportNumber || 'نامشخص',
          periodLabel: r.reportTitle || r.reportNumber || r.periodEndDate || 'گزارش پیشرفت',
          plannedPercent: plannedP,
          actualPercent: actualP,
          actualCostPercent: bac > 0 && acAmount > 0 ? Math.round((acAmount / bac) * 1000) / 10 : (acAmount === 0 ? 0 : finP),
          pvAmount,
          evAmount,
          acAmount,
          spi: r.spi ?? (pvAmount > 0 ? Math.round((evAmount / pvAmount) * 100) / 100 : 1),
          cpi: r.cpi ?? (acAmount > 0 ? Math.round((evAmount / acAmount) * 100) / 100 : 0),
          sv: evAmount - pvAmount,
          cv: evAmount - acAmount
        };
      });
    }

    // 2. Check recorded EVM periods if explicitly stored
    const storedPeriods = loadFromStorage<EvmPeriodCalculation[]>(EVM_PERIODS_STORAGE_KEY, [])
      .filter(p => String(p.projectId).trim() === String(projectId).trim());

    if (storedPeriods.length > 0) {
      const sorted = [...storedPeriods].sort((a, b) => compareShamsiDates(a.periodDate, b.periodDate));
      return sorted.map(p => ({
        date: p.periodDate,
        periodLabel: p.periodName,
        plannedPercent: p.plannedProgressPercent,
        actualPercent: p.actualProgressPercent,
        actualCostPercent: p.financialProgressPercent,
        pvAmount: p.cumulativePv,
        evAmount: p.cumulativeEv,
        acAmount: p.cumulativeAc,
        spi: p.spi,
        cpi: p.cpi,
        sv: p.sv,
        cv: p.cv
      }));
    }

    if (!activities || activities.length === 0) {
      return [];
    }

    // 3. Derive real Shamsi monthly S-Curve directly from Active Baseline (or project leaf activities) + real trackings/statements
    const activeBl = this.getActiveBaseline(projectId);
    const baselineSourceActs = activeBl && activeBl.activities.length > 0
      ? this.getLeafActivities(activeBl.activities).map(ba => ({
          startDate: ba.plannedStartDate,
          endDate: ba.plannedEndDate,
          weight: Number(ba.weightPercent) || 0
        }))
      : this.getLeafActivities(activities).map(a => ({
          startDate: a.originalBaselineStartDate || a.baselineStartDate,
          endDate: a.originalBaselineEndDate || a.baselineEndDate,
          weight: Number(a.weightPercent) || 0
        }));

    const parsedBounds = baselineSourceActs
      .map(item => ({
        s: parseShamsiDate(item.startDate),
        e: parseShamsiDate(item.endDate),
        weight: item.weight
      }))
      .filter(b => b.s && b.e);

    if (parsedBounds.length === 0) {
      return [];
    }

    let minYear = parsedBounds[0].s!.year;
    let minMonth = parsedBounds[0].s!.month;
    let maxYear = parsedBounds[0].e!.year;
    let maxMonth = parsedBounds[0].e!.month;

    parsedBounds.forEach(b => {
      const sScore = b.s!.year * 12 + b.s!.month;
      const eScore = b.e!.year * 12 + b.e!.month;
      if (sScore < minYear * 12 + minMonth) {
        minYear = b.s!.year;
        minMonth = b.s!.month;
      }
      if (eScore > maxYear * 12 + maxMonth) {
        maxYear = b.e!.year;
        maxMonth = b.e!.month;
      }
    });

    // Generate month-end checkpoints (cap safely at 36 months)
    const monthsList: Array<{ year: number; month: number; date: string; label: string }> = [];
    let cy = minYear;
    let cm = minMonth;
    for (let guard = 0; guard < 36; guard++) {
      const daysInM = getDaysInShamsiMonth(cy, cm);
      const pad = (n: number) => String(n).padStart(2, '0');
      monthsList.push({
        year: cy,
        month: cm,
        date: `${cy}/${pad(cm)}/${pad(daysInM)}`,
        label: `${SHAMSI_MONTH_NAMES[cm - 1]} ${String(cy).slice(-2)}`
      });
      if (cy > maxYear || (cy === maxYear && cm >= maxMonth)) break;
      cm++;
      if (cm > 12) {
        cm = 1;
        cy++;
      }
    }

    const todayStr = getTodayShamsi();
    const realAcResult = this.fetchACFromApprovedStatements(projectId);
    const statements = realAcResult.statementsSummary || [];
    const trackings = this.getProgressTrackings(projectId);
    const weightedProg = this.calculateWeightedProgress(activities);
    const currentActual = weightedProg.actual;
    const totalW = baselineSourceActs.reduce((s, x) => s + x.weight, 0) || 1;

    // Identify index of the month containing today (or last month before today)
    let currentMonthIdx = monthsList.findIndex(m => compareShamsiDates(todayStr, m.date) <= 0);
    if (currentMonthIdx === -1) currentMonthIdx = monthsList.length - 1;

    return monthsList.map((m, idx) => {
      let weightedPlanned = 0;
      baselineSourceActs.forEach((b, bIdx) => {
        if (parsedBounds[bIdx] || (b.startDate && b.endDate)) {
          const p = calculateActivityPlannedProgress(b.startDate, b.endDate, m.date).plannedProgress;
          weightedPlanned += p * b.weight;
        }
      });
      const plannedPercent = Math.min(100, Math.round((weightedPlanned / totalW) * 100) / 100);
      const pvAmount = Math.round(bac * (plannedPercent / 100));

      const isPastOrCurrent = idx <= currentMonthIdx;
      let actualPercent: number | undefined = undefined;
      let evAmount: number | undefined = undefined;
      let acAmount: number | undefined = undefined;
      let actualCostPercent: number | undefined = undefined;

      if (isPastOrCurrent) {
        // Check if an explicit progress tracking record exists in/up to this month
        const matchingTrack = trackings
          .filter(t => compareShamsiDates(t.date, m.date) <= 0)
          .sort((a, b) => compareShamsiDates(b.date, a.date))[0];

        if (idx === currentMonthIdx) {
          actualPercent = currentActual;
        } else if (matchingTrack) {
          actualPercent = Number(matchingTrack.totalWeightedActualProgress || 0);
        } else {
          // Proportional interpolation up to current actual progress
          const currentPlanAtToday = Math.max(0.1, monthsList[currentMonthIdx]
            ? (() => {
                let wp = 0;
                baselineSourceActs.forEach(b => {
                  wp += calculateActivityPlannedProgress(b.startDate, b.endDate, monthsList[currentMonthIdx].date).plannedProgress * b.weight;
                });
                return wp / totalW;
              })()
            : plannedPercent);
          actualPercent = Math.min(100, Math.round(((plannedPercent / currentPlanAtToday) * currentActual) * 10) / 10);
        }

        evAmount = Math.round(bac * ((actualPercent || 0) / 100));

        // Cumulative real AC from approved statements up to this month's date
        const acUpToMonth = statements
          .filter(st => compareShamsiDates(st.date, m.date) <= 0)
          .reduce((acc, st) => st.isCumulative ? Math.max(acc, st.amount) : acc + st.amount, 0);

        acAmount = idx === currentMonthIdx ? realAcResult.totalAC : acUpToMonth;
        actualCostPercent = bac > 0 && acAmount > 0 ? Math.round((acAmount / bac) * 1000) / 10 : 0;
      }

      const spi = isPastOrCurrent && pvAmount > 0 && evAmount !== undefined
        ? Math.round((evAmount / pvAmount) * 100) / 100
        : undefined;
      const cpi = isPastOrCurrent && acAmount !== undefined && acAmount > 0 && evAmount !== undefined
        ? Math.round((evAmount / acAmount) * 100) / 100
        : undefined;

      return {
        date: m.date,
        periodLabel: idx === currentMonthIdx ? `${m.label} (جاری)` : m.label,
        plannedPercent,
        actualPercent: actualPercent ?? 0,
        actualCostPercent,
        pvAmount,
        evAmount: evAmount ?? 0,
        acAmount,
        spi,
        cpi,
        sv: evAmount !== undefined ? evAmount - pvAmount : undefined,
        cv: evAmount !== undefined && acAmount !== undefined ? evAmount - acAmount : undefined
      };
    });
  }

  /**
   * Create and save a new Project Baseline snapshot (خط مبنای اولیه زمان‌بندی و بودجه)
   */
  public static createBaseline(params: {
    projectId: string;
    version: string;
    title: string;
    description?: string;
    totalBAC: number;
    activities: PlanningActivity[];
    user: { id: string; name: string };
  }): ProjectBaseline {
    const { projectId, version, title, description, totalBAC, activities, user } = params;

    const existingBaselines = loadFromStorage<ProjectBaseline[]>(BASELINES_STORAGE_KEY, []);

    // Set other baselines of this project to SUPERSEDED
    const updatedExisting = existingBaselines.map(b => {
      if (String(b.projectId).trim() === String(projectId).trim() && b.status === 'ACTIVE') {
        return { ...b, status: 'SUPERSEDED' as const };
      }
      return b;
    });

    const baselineActivities: BaselineActivity[] = activities.map(act => ({
      id: act.id,
      code: act.code,
      title: act.title,
      cbsNodeId: act.cbsNodeId,
      weightPercent: act.weightPercent || 0,
      plannedStartDate: act.baselineStartDate,
      plannedEndDate: act.baselineEndDate,
      durationDays: act.durationDays,
      bac: act.allocatedAmount || Math.round(totalBAC * ((act.weightPercent || 0) / 100)),
      unit: act.unit,
      totalQuantity: act.totalQuantity,
      unitPrice: act.unitPrice,
      isCriticalPath: act.isCriticalPath
    }));

    const newBaseline: ProjectBaseline = {
      id: `bl_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      projectId,
      version: version || `BL-0${existingBaselines.filter(b => b.projectId === projectId).length + 1}`,
      title: title || 'خط مبنای مصوب زمان‌بندی و بودجه',
      approvalDate: new Date().toLocaleDateString('fa-IR'),
      approvedBy: user.name,
      description,
      totalBAC,
      status: 'ACTIVE',
      isLocked: true,
      activities: baselineActivities,
      createdAt: new Date().toISOString(),
      createdById: user.id
    };

    saveToStorage(BASELINES_STORAGE_KEY, [newBaseline, ...updatedExisting]);
    return newBaseline;
  }

  /**
   * Get all baselines for a specific project
   */
  public static getBaselines(projectId: string): ProjectBaseline[] {
    const all = loadFromStorage<ProjectBaseline[]>(BASELINES_STORAGE_KEY, []);
    return all.filter(b => String(b.projectId).trim() === String(projectId).trim());
  }

  /**
   * Save a Progress Tracking Log (ثبت پیشرفت فیزیکی دوره‌ای فعالیت‌ها)
   */
  public static saveProgressTracking(record: ProgressTrackingRecord): ProgressTrackingRecord[] {
    const records = loadFromStorage<ProgressTrackingRecord[]>(PROGRESS_TRACKING_STORAGE_KEY, []);
    const exists = records.some(r => r.id === record.id);
    let updated: ProgressTrackingRecord[];

    if (exists) {
      updated = records.map(r => r.id === record.id ? record : r);
    } else {
      updated = [record, ...records];
    }

    saveToStorage(PROGRESS_TRACKING_STORAGE_KEY, updated);
    return updated;
  }

  /**
   * Get progress tracking logs for a project
   */
  public static getProgressTrackings(projectId: string): ProgressTrackingRecord[] {
    const records = loadFromStorage<ProgressTrackingRecord[]>(PROGRESS_TRACKING_STORAGE_KEY, []);
    return records.filter(r => String(r.projectId).trim() === String(projectId).trim());
  }

  /**
   * Save a Periodic Plan / Replan Log (ثبت و اصلاح دوره‌ای برنامه زمانی: روزانه، هفتگی، دو‌هفتگی، ماهانه)
   */
  public static savePeriodicPlan(record: PeriodicPlanRecord): PeriodicPlanRecord[] {
    const records = loadFromStorage<PeriodicPlanRecord[]>(PERIODIC_PLANS_STORAGE_KEY, []);
    const exists = records.some(r => r.id === record.id);
    let updated: PeriodicPlanRecord[];

    if (exists) {
      updated = records.map(r => r.id === record.id ? record : r);
    } else {
      updated = [record, ...records];
    }

    saveToStorage(PERIODIC_PLANS_STORAGE_KEY, updated);
    return updated;
  }

  /**
   * Get periodic plan records for a project
   */
  public static getPeriodicPlans(projectId: string): PeriodicPlanRecord[] {
    const records = loadFromStorage<PeriodicPlanRecord[]>(PERIODIC_PLANS_STORAGE_KEY, []);
    return records.filter(r => String(r.projectId).trim() === String(projectId).trim());
  }

  /**
   * Delete a periodic plan record
   */
  public static deletePeriodicPlan(id: string): void {
    const records = loadFromStorage<PeriodicPlanRecord[]>(PERIODIC_PLANS_STORAGE_KEY, []);
    saveToStorage(PERIODIC_PLANS_STORAGE_KEY, records.filter(r => r.id !== id));
  }

  /**
   * Delete a progress tracking record
   */
  public static deleteProgressTracking(id: string): void {
    const records = loadFromStorage<ProgressTrackingRecord[]>(PROGRESS_TRACKING_STORAGE_KEY, []);
    saveToStorage(PROGRESS_TRACKING_STORAGE_KEY, records.filter(r => r.id !== id));
  }

  /**
   * Generate combined Periodic Comparison between Periodic Plans and Progress Tracking Records
   */
  public static getPeriodicComparison(
    projectId: string,
    periodFilter?: 'ALL' | 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY'
  ): PeriodicComparisonItem[] {
    const plans = EvmEngineService.getPeriodicPlans(projectId);
    const trackings = EvmEngineService.getProgressTrackings(projectId);

    const periodLabels: Record<string, string> = {
      DAILY: 'روزانه',
      WEEKLY: 'هفتگی',
      BIWEEKLY: 'دو‌هفتگی',
      MONTHLY: 'ماهانه'
    };

    const items: PeriodicComparisonItem[] = [];
    const usedTrackingIds = new Set<string>();

    // 1. Match from Plans
    plans.forEach(plan => {
      if (periodFilter && periodFilter !== 'ALL' && plan.periodType !== periodFilter) {
        return;
      }

      // Find closest or matching tracking record for same period using true Shamsi day numbers
      const matchingTracking = trackings.find(t => {
        if (t.reportingPeriod !== plan.periodType) return false;
        if (t.date === plan.date) return true;
        const pT = parseShamsiDate(t.date);
        const pP = parseShamsiDate(plan.date);
        if (!pT || !pP) return false;
        return Math.abs(jalaliToDayNumber(pT.year, pT.month, pT.day) - jalaliToDayNumber(pP.year, pP.month, pP.day)) <= 7;
      }) || trackings.find(t => t.reportingPeriod === plan.periodType);

      if (matchingTracking) {
        usedTrackingIds.add(matchingTracking.id);
      }

      const pPlanned = plan.totalWeightedPlannedProgress || 0;
      const pActual = matchingTracking ? matchingTracking.totalWeightedActualProgress : (plan.totalWeightedActualProgress || 0);
      const variance = Math.round((pActual - pPlanned) * 100) / 100;
      const spi = pPlanned > 0 ? Math.round((pActual / pPlanned) * 100) / 100 : 1;

      let status: PeriodicComparisonItem['status'] = 'ON_TRACK';
      if (variance >= 2) status = 'AHEAD';
      else if (variance >= -2) status = 'ON_TRACK';
      else if (variance >= -8) status = 'SLIGHT_DELAY';
      else status = 'CRITICAL_DELAY';

      items.push({
        id: `comp_p_${plan.id}`,
        date: plan.date,
        periodType: plan.periodType,
        periodLabel: periodLabels[plan.periodType] || plan.periodType,
        planTitle: plan.title || `برنامه ${periodLabels[plan.periodType]} (${plan.planNumber})`,
        plannedPercent: pPlanned,
        actualPercent: pActual,
        variance,
        spi,
        status,
        planRecord: plan,
        trackingRecord: matchingTracking
      });
    });

    // 2. Add remaining tracking records that weren't paired
    trackings.forEach(track => {
      if (usedTrackingIds.has(track.id)) return;
      if (periodFilter && periodFilter !== 'ALL' && track.reportingPeriod !== periodFilter) {
        return;
      }

      const pPlanned = track.totalWeightedPlannedProgress || 0;
      const pActual = track.totalWeightedActualProgress || 0;
      const variance = Math.round((pActual - pPlanned) * 100) / 100;
      const spi = pPlanned > 0 ? Math.round((pActual / pPlanned) * 100) / 100 : 1;

      let status: PeriodicComparisonItem['status'] = 'ON_TRACK';
      if (variance >= 2) status = 'AHEAD';
      else if (variance >= -2) status = 'ON_TRACK';
      else if (variance >= -8) status = 'SLIGHT_DELAY';
      else status = 'CRITICAL_DELAY';

      items.push({
        id: `comp_t_${track.id}`,
        date: track.date,
        periodType: track.reportingPeriod,
        periodLabel: periodLabels[track.reportingPeriod] || track.reportingPeriod,
        planTitle: `گزارش پیشرفت ${periodLabels[track.reportingPeriod]} (${track.recordNumber})`,
        plannedPercent: pPlanned,
        actualPercent: pActual,
        variance,
        spi,
        status,
        trackingRecord: track
      });
    });

    // Sort by Shamsi date descending
    return items.sort((a, b) => compareShamsiDates(b.date, a.date));
  }
}
