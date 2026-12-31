import { toGregorian, toJalaali, jalaaliMonthLength } from 'jalaali-js';
import {
  EstimateItem,
  ItemType,
  MetreRow,
  Project,
  ProjectMinute,
  Statement,
  StatementFinancialSnapshot,
  StatementPaymentStatus,
  VariationOrder,
  WorkflowStatus,
} from '../types';
import {
  findMatchingBasePriceListItem,
  findMatchingEstimateForMetre,
  isBlockUnapprovedNewPricesInStatementsEnabled,
  isMetreRowUnapprovedNewPrice,
  isUnbudgetedBasePriceListAllowed,
  normalizeBoqCode,
  normalizeMinuteDigits,
} from './minutesMetreService';
import {
  normalizeCbsCode,
  resolveCostPlusNodeFeeInfo,
  resolveEffectiveGmpCeiling,
} from '../utils/cbsSync';

export interface UnifiedFinancialContext {
  project?: Project | null;
  projectId: string;
  estimates?: EstimateItem[];
  variations?: VariationOrder[];
}

export const DEFAULT_CONTRACT_TAX_PERCENT = 3;
export const DEFAULT_CONTRACT_VAT_PERCENT = 10;

export interface MultiplierBreakdown {
  base: number;
  chapter: number;
  total: number;
}

export interface MetreFinancialEvaluation {
  unitPrice: number;
  multiplier: number;
  multiplierBreakdown: MultiplierBreakdown;
  effectiveQty: number;
  rawAmount: number;
  withCoeffAmount: number;
  isUnbudgetedBaseItem: boolean;
  isHeldForUnapprovedNewPrice: boolean;
  payableRawAmount: number;
  payableWithCoeffAmount: number;
}

export const isVariationOrderApproved = (v: any): boolean => {
  if (!v || v.isArchived === true) return false;
  if (v.isFinalFrozen === true || v.isFrozen === true || v.finalFrozen === true) return true;
  const st = String(v.status || v.workflowStatus || '').trim().toUpperCase();
  return st === WorkflowStatus.APPROVED_FINAL || st === 'FINAL_APPROVED' || st === 'APPROVED_FINAL';
};

export interface BreakdownWorkMultiplierResult {
  total: number;
  feePercent: number;
  isFeeExempt: boolean;
  costCategory?: string;
  source:
    | 'CBS_BASELINE'
    | 'LUMP_SUM_BASELINE'
    | 'LUMP_SUM_INDEPENDENT'
    | 'COST_PLUS_EXEMPT'
    | 'COST_PLUS_FEE';
}

const findAuthoritativeBreakdownNodeAndMapping = (
  project?: Partial<Project> | null,
  itemCode?: string,
  cbsNodeId?: string,
  cbsNodes?: any[],
): { node: any | null; mapRow: any | null } => {
  const pid = String(project?.id || '').trim();
  const normId = String(cbsNodeId || '').trim();
  const rawCode = String(itemCode || '').trim();
  const normCbs = normalizeCbsCode(rawCode);
  const normBoq = normalizeBoqCode(rawCode);

  let effectiveNodes = Array.isArray(cbsNodes) ? cbsNodes : [];
  if (effectiveNodes.length === 0 && pid && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem('hamyar_cbs_nodes');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) effectiveNodes = parsed;
      }
    } catch {
      effectiveNodes = [];
    }
  }

  const projectNodes = effectiveNodes.filter(
    (n: any) =>
      n &&
      !n.isArchived &&
      (!pid || String(n.projectId || '').trim() === pid),
  );

  const matchedNode =
    (normId
      ? projectNodes.find((n: any) => String(n.id || '').trim() === normId)
      : undefined) ||
    (rawCode
      ? projectNodes.find((n: any) => {
          const nc = normalizeCbsCode(n.code);
          return (
            String(n.code || '').trim() === rawCode ||
            (normCbs !== '' && nc === normCbs) ||
            (normBoq !== '' && normalizeBoqCode(n.code) === normBoq)
          );
        })
      : undefined) ||
    null;

  const lookupCode = String(matchedNode?.code || rawCode).trim();
  const lookupNormCbs = normalizeCbsCode(lookupCode);
  const lookupNormBoq = normalizeBoqCode(lookupCode);

  const matchMappingList = (list?: any[]): any | null => {
    if (!Array.isArray(list) || !lookupCode) return null;
    return (
      list.find((r: any) => {
        if (!r) return false;
        const rc = String(r.cbsCode || r.wbsCode || '').trim();
        return (
          rc === lookupCode ||
          (lookupNormCbs !== '' && normalizeCbsCode(rc) === lookupNormCbs) ||
          (lookupNormBoq !== '' && normalizeBoqCode(rc) === lookupNormBoq)
        );
      }) || null
    );
  };

  // Breakdown contracts prioritize cbsMapping before wbsScheduleMapping (matching utils/cbsSync.ts)
  const mapRow =
    matchMappingList((project as any)?.cbsMapping) ||
    matchMappingList((project as any)?.wbsScheduleMapping) ||
    null;

  return { node: matchedNode, mapRow };
};

/**
 * Single Source of Truth for breakdown contract (CBS / LUMP_SUM / COST_PLUS) minute, metre, and statement multipliers:
 * - CBS: always 1.0000
 * - LUMP_SUM: baseline milestones & CBS packages always use 1.0000 (variationCoefficient/variationPlusMinusPercent
 *   applies ONLY to Variation Orders via resolveBreakdownVariationMultiplier, NEVER to normal lump-sum baseline work).
 *   STARRED/INVOICE items with an explicit independentCoefficient > 0 honor that coefficient.
 * - COST_PLUS: resolves authoritative node from cbsNodes -> cbsMapping -> wbsScheduleMapping via resolveCostPlusNodeFeeInfo,
 *   strictly honoring isFeeExempt (0% fee -> 1.0000), node-level costPlusFeePercent, TIERED_BY_CATEGORY rates,
 *   and baseManagementFeePercent with zero hardcoded 12% fallback.
 */
export const resolveBreakdownWorkMultiplier = (params: {
  project?: Partial<Project> | null;
  itemCode?: string;
  cbsNodeId?: string;
  cbsNodes?: any[];
  independentCoefficient?: number;
  itemType?: ItemType | string;
}): BreakdownWorkMultiplierResult => {
  const { project, itemCode, cbsNodeId, cbsNodes, independentCoefficient, itemType } = params;
  const cType = String(project?.contractType || '').trim().toUpperCase();

  if (cType === 'LUMP_SUM' || cType.includes('مقطوع') || cType.includes('سرجمع')) {
    const normType = String(itemType || 'NORMAL').trim().toUpperCase();
    const indCoef = Number(independentCoefficient);
    if (
      (normType === 'STARRED' || normType === 'INVOICE') &&
      Number.isFinite(indCoef) &&
      indCoef > 0 &&
      indCoef !== 1
    ) {
      return {
        total: indCoef,
        feePercent: 0,
        isFeeExempt: false,
        source: 'LUMP_SUM_INDEPENDENT',
      };
    }
    return {
      total: 1,
      feePercent: 0,
      isFeeExempt: false,
      source: 'LUMP_SUM_BASELINE',
    };
  }

  if (cType === 'COST_PLUS' || cType.includes('مدیریت پیمان')) {
    const { node, mapRow } = findAuthoritativeBreakdownNodeAndMapping(
      project,
      itemCode,
      cbsNodeId,
      cbsNodes,
    );
    const feeInfo = resolveCostPlusNodeFeeInfo(node, project as Project, mapRow);
    if (feeInfo.isFeeExempt) {
      return {
        total: 1,
        feePercent: 0,
        isFeeExempt: true,
        costCategory: feeInfo.costCategory,
        source: 'COST_PLUS_EXEMPT',
      };
    }
    const safeFee = Number.isFinite(feeInfo.feePercent) && feeInfo.feePercent >= 0 ? feeInfo.feePercent : 0;
    return {
      total: Number((1 + safeFee / 100).toFixed(4)),
      feePercent: safeFee,
      isFeeExempt: false,
      costCategory: feeInfo.costCategory,
      source: 'COST_PLUS_FEE',
    };
  }

  return {
    total: 1,
    feePercent: 0,
    isFeeExempt: false,
    source: 'CBS_BASELINE',
  };
};

/**
/**
 * Single source of truth for effective Lump-Sum variation multiplier (Circular 6405):
 * Combines base variationCoefficient (overhead/regional/site-mob factor, default 1)
 * with contractor bid plus/minus percentage (1 + variationPlusMinusPercent / 100).
 */
export const resolveLumpSumVariationEffectiveCoeff = (
  project?: Partial<Project> | null,
): number => {
  const lsTerms = (project as any)?.lumpSumTerms;
  if (!lsTerms) return 1;
  const baseCoefRaw = Number(lsTerms.variationCoefficient);
  const baseCoef =
    lsTerms.variationCoefficient !== undefined &&
    lsTerms.variationCoefficient !== null &&
    lsTerms.variationCoefficient !== '' &&
    Number.isFinite(baseCoefRaw) &&
    baseCoefRaw > 0
      ? baseCoefRaw
      : 1;
  const pmRaw = Number(lsTerms.variationPlusMinusPercent);
  const pmFactor =
    lsTerms.variationPlusMinusPercent !== undefined &&
    lsTerms.variationPlusMinusPercent !== null &&
    lsTerms.variationPlusMinusPercent !== '' &&
    Number.isFinite(pmRaw)
      ? 1 + Math.max(-99, Math.min(200, pmRaw)) / 100
      : 1;
  const effective = Number((baseCoef * pmFactor).toFixed(6));
  return Number.isFinite(effective) && effective > 0 ? effective : 1;
};

/**
 * Single source of truth for breakdown contract (CBS / LUMP_SUM / COST_PLUS) variation multipliers.
 * - LUMP_SUM: variationCoefficient × (1 + variationPlusMinusPercent/100); STARRED/INVOICE use independentCoefficient
 * - COST_PLUS: honors isFeeExempt (1.0), node costPlusFeePercent, TIERED_BY_CATEGORY, and baseManagementFeePercent
 * - CBS: 1
 */
export const resolveBreakdownVariationMultiplier = (
  project?: Partial<Project> | null,
  item?: {
    independentCoefficient?: number;
    costPlusFeePercent?: number;
    isFeeExempt?: boolean;
    costCategory?: string;
    itemType?: string;
    code?: string;
    cbsNodeId?: string;
    cbsNode?: any;
  } | null,
  resolvedType?: string,
): number => {
  const cType = String(project?.contractType || '').trim().toUpperCase();
  if (cType === 'LUMP_SUM' || cType.includes('مقطوع') || cType.includes('سرجمع')) {
    const t = String(resolvedType || item?.itemType || '').trim().toUpperCase();
    if (t === 'STARRED' || t === 'INVOICE') {
      const ic = Number(item?.independentCoefficient || 1);
      return Number.isFinite(ic) && ic > 0 ? ic : 1;
    }
    return resolveLumpSumVariationEffectiveCoeff(project);
  }
  if (cType === 'COST_PLUS' || cType.includes('مدیریت پیمان')) {
    if (item?.isFeeExempt || item?.cbsNode?.isFeeExempt) {
      return 1;
    }
    const syntheticNode = item?.cbsNode
      ? {
          ...item.cbsNode,
          ...(item.costPlusFeePercent !== undefined ? { costPlusFeePercent: item.costPlusFeePercent } : {}),
          ...(item.costCategory !== undefined ? { costCategory: item.costCategory } : {}),
          ...(item.isFeeExempt !== undefined ? { isFeeExempt: item.isFeeExempt } : {}),
        }
      : {
          code: item?.code,
          costPlusFeePercent: item?.costPlusFeePercent,
          costCategory: item?.costCategory,
          isFeeExempt: item?.isFeeExempt,
        };
    const { mapRow } = findAuthoritativeBreakdownNodeAndMapping(
      project,
      item?.code || item?.cbsNode?.code,
      item?.cbsNodeId || item?.cbsNode?.id,
    );
    const feeInfo = resolveCostPlusNodeFeeInfo(syntheticNode, project as Project, mapRow);
    if (feeInfo.isFeeExempt) return 1;
    const safeFee = Number.isFinite(feeInfo.feePercent) && feeInfo.feePercent >= 0 ? feeInfo.feePercent : 0;
    return Number((1 + safeFee / 100).toFixed(4));
  }
  return 1;
};

/**
 * Single source of truth for default legal variation ceiling percentages:
 * - CBS (EPC, نشریه ۵۴۹۰ ماده ۲۲): 20%
 * - LUMP_SUM (سرجمع, بخشنامه ۶۴۰۵): 10%
 * - COST_PLUS (مدیریت پیمان, GMP): 0%
 * - UNIT_PRICE (فهرست‌بهایی, نشریه ۴۳۱۱ ماده ۲۹): 25%
 */
export const resolveContractVariationCeilingPercent = (
  project?: Partial<Project> | null,
): number => {
  const cType = String(project?.contractType || '').trim().toUpperCase();
  if (cType === 'LUMP_SUM' || cType.includes('مقطوع') || cType.includes('سرجمع')) {
    const raw = (project as any)?.lumpSumTerms?.maxVariationCeilingPercent;
    const parsed = Number(raw);
    return raw !== undefined && raw !== null && raw !== '' && Number.isFinite(parsed) && parsed >= 0
      ? parsed
      : 10;
  }
  if (cType === 'COST_PLUS' || cType.includes('مدیریت پیمان')) {
    return 0;
  }
  if (cType === 'CBS' || cType === 'WBS' || cType.includes('ساختار')) {
    const raw =
      (project as any)?.cbsTerms?.maxVariationCeilingPercent ??
      (project as any)?.cbsTerms?.maxAllowedAdditionPct;
    const parsed = Number(raw);
    return raw !== undefined && raw !== null && raw !== '' && Number.isFinite(parsed) && parsed >= 0
      ? parsed
      : 20;
  }
  return 25;
};

export const isDocumentArchived = (doc: any): boolean => Boolean(doc && doc.isArchived === true);

export const isStatementRejected = (stmt: any): boolean => {
  if (!stmt) return false;
  const st = String(stmt.status || stmt.workflowStatus || '').trim().toUpperCase();
  return st === WorkflowStatus.REJECTED || st === 'REJECTED';
};

export const isStatementActiveInChain = (stmt: any): boolean => {
  if (!stmt || isDocumentArchived(stmt) || stmt.isSuperseded === true) return false;
  return !isStatementRejected(stmt);
};

export const isStatementEmployerApproved = (stmt: any): boolean => {
  if (!stmt || isDocumentArchived(stmt) || stmt.isSuperseded === true) return false;
  const st = String(stmt.status || stmt.workflowStatus || '').trim().toUpperCase();
  if (st === WorkflowStatus.REJECTED || st === 'REJECTED') return false;
  if (stmt.isFinalFrozen === true || stmt.isFrozen === true || stmt.finalFrozen === true) {
    return true;
  }
  return (
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    st === 'APPROVED_BY_EMPLOYER' ||
    st === 'FINAL_APPROVED' ||
    st === 'APPROVED_FINAL' ||
    st === 'APPROVED' ||
    st === 'PAID' ||
    st === 'CONFIRMED'
  );
};

/**
 * Single Source of Truth for whether an AdjustmentRecord (صورت‌وضعیت تعدیل)
 * is officially approved by the Employer / Final Frozen.
 * Strictly excludes DRAFT, REJECTED, APPROVED_INTERNAL (Contractor), APPROVED_BY_CONSULTANT,
 * and active workflow intermediate APPROVED_BY_EMPLOYER prior to FINAL_APPROVE (isFinalFrozen).
 */
export const isAdjustmentRecordApproved = (adj: any): boolean => {
  if (!adj || isDocumentArchived(adj) || adj.isSuperseded === true) return false;
  const st = String(adj.status || adj.workflowStatus || '').trim().toUpperCase();
  if (st === WorkflowStatus.REJECTED || st === 'REJECTED') return false;
  if (adj.isFinalFrozen === true || adj.isFrozen === true || adj.finalFrozen === true) {
    return true;
  }
  if (adj.isFinalFrozen === false) {
    return false;
  }
  if (
    st === WorkflowStatus.APPROVED_FINAL ||
    st === 'FINAL_APPROVED' ||
    st === 'APPROVED_FINAL' ||
    st === 'APPROVED' ||
    st === 'PAID' ||
    st === 'CONFIRMED'
  ) {
    return true;
  }
  // Intermediate Stage 15 (APPROVED_BY_EMPLOYER) in an active workflow (with workflowHistory)
  // is NOT finalized yet — Employer PM / Site Manager must still execute FINAL_APPROVE (isFinalFrozen = true).
  // Retain backward compatibility only for legacy static/seed records that have no workflowHistory.
  if (st === WorkflowStatus.APPROVED_BY_EMPLOYER || st === 'APPROVED_BY_EMPLOYER') {
    const hasWorkflowHistory = Array.isArray(adj.workflowHistory) && adj.workflowHistory.length > 0;
    return !hasWorkflowHistory;
  }
  return false;
};

/**
 * Single Source of Truth for reading an AdjustmentRecord's signed net payable amount
 * across Technical Office, Planning/EVM, Finance/Accounting, and Contract Management.
 * Preserves negative adjustments (employer credit when indices drop or final < provisional).
 */
export const resolveAdjustmentNetAmount = (adj: any): number => {
  if (!adj || typeof adj !== 'object') return 0;
  if (
    adj.isFinalFrozen === true &&
    adj.financialSnapshot?.isFrozenSnapshot === true &&
    adj.financialSnapshot.netPayableAdjustment !== undefined &&
    Number.isFinite(Number(adj.financialSnapshot.netPayableAdjustment))
  ) {
    return Math.round(Number(adj.financialSnapshot.netPayableAdjustment));
  }
  const candidates = [
    adj.netPayableAmount,
    adj.financialSnapshot?.netPayableAdjustment,
    adj.employerApprovedAmount,
    adj.netAdjustmentAmount,
    adj.totalAdjustmentAmount,
    adj.adjustmentAmount,
    adj.amount,
  ];
  for (const c of candidates) {
    if (c === undefined || c === null || c === '') continue;
    const num = Number(c);
    if (Number.isFinite(num)) return Math.round(num);
  }
  return 0;
};

export interface AdjustmentStatutoryEstimate {
  netAdjustment: number;
  goodPerformancePct: number;
  goodPerformanceDeduction: number;
  insurancePct: number;
  insuranceDeduction: number;
  taxPct: number;
  taxDeduction: number;
  advanceDeduction: number; // Always 0 per Circular 173073/101 (پیش‌پرداخت از تعدیل کسر نمی‌شود)
  totalStatutoryDeductions: number;
  vatEnabled: boolean;
  vatPct: number;
  vatAmount: number;
  estimatedNetCashPayable: number;
}

/**
 * Canonical statutory deductions & VAT estimate for an Adjustment bill (Circular 173073/101 & Article 37).
 * Advance payment is legally NEVER deducted from price escalation (تعدیل آحاد بها).
 */
export const computeAdjustmentStatutoryEstimate = (
  netAdjustment: number,
  project?: Project | null,
  options?: {
    chapterLines?: Array<{ chapterCode?: string; periodWorkAmount?: number; adjustmentAmount?: number }>;
    cbsNodes?: any[];
  },
): AdjustmentStatutoryEstimate => {
  const safeNet = Number.isFinite(Number(netAdjustment)) ? Math.round(Number(netAdjustment)) : 0;
  const rawRetention =
    (project as any)?.goodPerformanceRetentionPercent ??
    (project as any)?.goodPerformancePercent ??
    (project as any)?.performanceBondPercent;
  const goodPerformancePct =
    rawRetention !== undefined && Number.isFinite(Number(rawRetention))
      ? Math.max(0, Number(rawRetention))
      : 10;

  const flatInsurancePct = Number.isFinite(Number((project as any)?.insurancePercent))
    ? Math.max(0, Number((project as any).insurancePercent))
    : 5;

  const cType = String(project?.contractType || '').trim().toUpperCase();
  const cbsTerms = (project as any)?.cbsTerms;
  const hasCbsDiscInsurance =
    cType === 'CBS' &&
    cbsTerms &&
    (Number.isFinite(Number(cbsTerms.engineeringInsurancePercent)) ||
      Number.isFinite(Number(cbsTerms.procurementInsurancePercent)) ||
      Number.isFinite(Number(cbsTerms.constructionInsurancePercent)));

  let insurancePct = flatInsurancePct;
  if (hasCbsDiscInsurance) {
    const resolveDiscRate = (disc: 'ENG' | 'PROC' | 'CONST' | 'OTHER'): number => {
      if (disc === 'ENG' && cbsTerms.engineeringInsurancePercent !== undefined) {
        return Math.max(0, Number(cbsTerms.engineeringInsurancePercent));
      }
      if (disc === 'PROC' && cbsTerms.procurementInsurancePercent !== undefined) {
        return Math.max(0, Number(cbsTerms.procurementInsurancePercent));
      }
      if (disc === 'CONST' && cbsTerms.constructionInsurancePercent !== undefined) {
        return Math.max(0, Number(cbsTerms.constructionInsurancePercent));
      }
      return flatInsurancePct;
    };

    const pid = String(project?.id || '').trim();
    const projNodes = (Array.isArray(options?.cbsNodes) ? options!.cbsNodes! : []).filter(
      (n) => n && !n.isArchived && (!pid || !n.projectId || String(n.projectId).trim() === pid)
    );
    const byCode = new Map<string, any>();
    projNodes.forEach((n) => {
      const nc = normalizeCbsCodeClean(n.code);
      if (nc) byCode.set(nc, n);
    });

    const lines = Array.isArray(options?.chapterLines) ? options!.chapterLines! : [];
    let wSum = 0;
    let wRateSum = 0;
    for (const line of lines) {
      const w = Math.abs(Number(line?.periodWorkAmount || 0));
      if (w <= 0) continue;
      const code = normalizeCbsCodeClean(line?.chapterCode);
      const node = byCode.get(code) || { code };
      const disc = classifyCbsNodeDiscipline(node);
      wSum += w;
      wRateSum += w * resolveDiscRate(disc);
    }
    if (wSum > 0) {
      insurancePct = Number((wRateSum / wSum).toFixed(2));
    } else if (projNodes.length > 0) {
      // Fallback: weight by CBS leaf budgets if no statement lines passed
      const parentSet = new Set(projNodes.map((n) => String(n.parentId || '')).filter(Boolean));
      let bSum = 0;
      let bRateSum = 0;
      for (const n of projNodes) {
        if (parentSet.has(String(n.id || ''))) continue;
        const b = Number(n.budget ?? n.totalPrice ?? 0) || Number(n.quantity || 0) * Number(n.unitPrice || 0);
        if (b <= 0) continue;
        bSum += b;
        bRateSum += b * resolveDiscRate(classifyCbsNodeDiscipline(n));
      }
      if (bSum > 0) insurancePct = Number((bRateSum / bSum).toFixed(2));
    }
  }

  const taxPct = (project as any)?.isTaxExempt
    ? 0
    : Number.isFinite(Number((project as any)?.taxPercent))
      ? Math.max(0, Number((project as any).taxPercent))
      : 0;
  const vatEnabled = (project as any)?.includeVat !== false;
  const vatPct = vatEnabled
    ? Number.isFinite(Number((project as any)?.vatPercent))
      ? Math.max(0, Number((project as any).vatPercent))
      : 10
    : 0;

  if (safeNet <= 0) {
    return {
      netAdjustment: safeNet,
      goodPerformancePct,
      goodPerformanceDeduction: 0,
      insurancePct,
      insuranceDeduction: 0,
      taxPct,
      taxDeduction: 0,
      advanceDeduction: 0,
      totalStatutoryDeductions: 0,
      vatEnabled,
      vatPct,
      vatAmount: 0,
      estimatedNetCashPayable: safeNet,
    };
  }

  const goodPerformanceDeduction = Math.round((safeNet * goodPerformancePct) / 100);
  const insuranceDeduction = Math.round((safeNet * insurancePct) / 100);
  const taxDeduction = Math.round((safeNet * taxPct) / 100);
  const totalStatutoryDeductions =
    goodPerformanceDeduction + insuranceDeduction + taxDeduction;
  const vatAmount = Math.round((safeNet * vatPct) / 100);
  const estimatedNetCashPayable = safeNet - totalStatutoryDeductions + vatAmount;

  return {
    netAdjustment: safeNet,
    goodPerformancePct,
    goodPerformanceDeduction,
    insurancePct,
    insuranceDeduction,
    taxPct,
    taxDeduction,
    advanceDeduction: 0,
    totalStatutoryDeductions,
    vatEnabled,
    vatPct,
    vatAmount,
    estimatedNetCashPayable,
  };
};

/**
 * Exact Shamsi (Jalali) calendar period & quarter splitter with full leap-year support
 * (e.g. Esfand = 30 days in 1403, 1408, etc.) via jalaaliMonthLength.
 */
export const calculateShamsiPeriodAndQuarters = (
  startDate?: string,
  endDate?: string,
): { totalDays: number; quarters: { title: string; days: number; year: number; quarterIndex: number }[] } => {
  const parseParts = (str?: string): { y: number; m: number; d: number } | null => {
    if (!str) return null;
    const eng = normalizeMinuteDigits(str).trim();
    const parts = eng.split(/[\/\-]/).map((p) => parseInt(p, 10));
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
    if (parts[0] < 1200 || parts[1] < 1 || parts[1] > 12 || parts[2] < 1 || parts[2] > 31) {
      return null;
    }
    return { y: parts[0], m: parts[1], d: parts[2] };
  };

  const s = parseParts(startDate);
  const e = parseParts(endDate);
  if (!s || !e) {
    return { totalDays: 30, quarters: [] };
  }

  const gStart = toGregorian(s.y, s.m, Math.min(s.d, jalaaliMonthLength(s.y, s.m)));
  const gEnd = toGregorian(e.y, e.m, Math.min(e.d, jalaaliMonthLength(e.y, e.m)));
  const startUtc = Date.UTC(gStart.gy, gStart.gm - 1, gStart.gd);
  const endUtc = Date.UTC(gEnd.gy, gEnd.gm - 1, gEnd.gd);
  const diffDays = Math.round((endUtc - startUtc) / 86400000);
  const totalDays = Math.max(1, diffDays + 1);

  const quarterNames = [
    'سه‌ماهه اول (بهار)',
    'سه‌ماهه دوم (تابستان)',
    'سه‌ماهه سوم (پاییز)',
    'سه‌ماهه چهارم (زمستان)',
  ];
  const quarterMap = new Map<
    string,
    { title: string; days: number; year: number; quarterIndex: number }
  >();

  if (diffDays >= 0 && totalDays <= 2500) {
    let currY = s.y;
    let currM = s.m;
    let currD = Math.min(s.d, jalaaliMonthLength(s.y, s.m));
    for (let i = 0; i < totalDays; i++) {
      const qIdx = Math.min(3, Math.floor((currM - 1) / 3));
      const key = `${currY}_Q${qIdx + 1}`;
      const existing = quarterMap.get(key);
      if (existing) {
        existing.days += 1;
      } else {
        quarterMap.set(key, {
          title: `${quarterNames[qIdx]} ${currY.toLocaleString('fa-IR', { useGrouping: false })}`,
          days: 1,
          year: currY,
          quarterIndex: qIdx + 1,
        });
      }
      const maxDaysInMonth = jalaaliMonthLength(currY, currM);
      currD += 1;
      if (currD > maxDaysInMonth) {
        currD = 1;
        currM += 1;
        if (currM > 12) {
          currM = 1;
          currY += 1;
        }
      }
    }
  }

  return { totalDays, quarters: Array.from(quarterMap.values()) };
};

/**
 * Canonical Circular 101/173073 chapter adjustment formula:
 * - Supports Unauthorized Delay cap index: min(I, I_cap)
 * - Supports signed Starred-items base index override (works for both positive & negative/rectification periods)
 */
export const computeAdjustmentChapterValue = (params: {
  amount: number;
  baseIdx: number;
  perfIdx: number;
  ratio: number;
  coeff: number;
  delayType?: 'ON_TIME' | 'AUTHORIZED_DELAY' | 'UNAUTHORIZED_DELAY';
  capIdx?: number;
  starredPortionAmount?: number;
  starredBaseIndexOverride?: number;
  adjustableFactor?: number;
}): {
  val: number;
  effectivePerfIdx: number;
  hasCapApplied: boolean;
  hasStarredOverrideApplied: boolean;
} => {
  const {
    amount,
    baseIdx,
    perfIdx,
    ratio,
    coeff,
    delayType,
    capIdx,
    starredPortionAmount,
    starredBaseIndexOverride,
    adjustableFactor = 1,
  } = params;

  const safeAdjFactor = Number.isFinite(adjustableFactor)
    ? Math.max(0, Math.min(1, adjustableFactor))
    : 1;

  if (!Number.isFinite(baseIdx) || baseIdx <= 0) {
    return {
      val: 0,
      effectivePerfIdx: perfIdx,
      hasCapApplied: false,
      hasStarredOverrideApplied: false,
    };
  }

  const hasCapApplied = Boolean(
    delayType === 'UNAUTHORIZED_DELAY' &&
      capIdx !== undefined &&
      Number.isFinite(capIdx) &&
      capIdx > 0 &&
      perfIdx > capIdx,
  );
  const effectivePerfIdx =
    delayType === 'UNAUTHORIZED_DELAY' &&
    capIdx !== undefined &&
    Number.isFinite(capIdx) &&
    capIdx > 0
      ? Math.min(perfIdx, capIdx)
      : perfIdx;

  const starredAmt = Number(starredPortionAmount || 0);
  if (
    Number.isFinite(starredAmt) &&
    Math.abs(starredAmt) > 0 &&
    starredBaseIndexOverride !== undefined &&
    Number.isFinite(starredBaseIndexOverride) &&
    starredBaseIndexOverride > 0
  ) {
    // Exact decomposition: amount = normalAmount + starredAmt (works for positive, negative & mixed signs)
    const normalAmount = amount - starredAmt;
    const normalAdj = normalAmount * (effectivePerfIdx / baseIdx - 1) * ratio * coeff * safeAdjFactor;
    const starredAdj =
      starredAmt * (effectivePerfIdx / starredBaseIndexOverride - 1) * ratio * coeff * safeAdjFactor;
    return {
      val: normalAdj + starredAdj,
      effectivePerfIdx,
      hasCapApplied,
      hasStarredOverrideApplied: true,
    };
  }

  return {
    val: amount * (effectivePerfIdx / baseIdx - 1) * ratio * coeff * safeAdjFactor,
    effectivePerfIdx,
    hasCapApplied,
    hasStarredOverrideApplied: false,
  };
};

// --- CBS / EPC Adjustment Shared Helpers (Single Source of Truth for Client & Server) ---

export type CbsAdjustmentMode = 'UNIT_PRICE_INDEX' | 'CBS_INDEX' | 'CBS_FORMULA_EPC' | 'DISABLED';

export interface ResolvedCbsAdjustmentConfig {
  isCbsContract: boolean;
  isLumpSumContract: boolean;
  indexType: 'FIXED_NO_ADJUSTMENT' | 'INDEX_BASED' | 'FORMULA_BASED';
  mode: CbsAdjustmentMode;
  fixedCoeff: number; // ضریب ثابت غیرمشمول تعدیل (a)
  engWeight: number; // وزن مهندسی (b)
  procWeight: number; // وزن تدارکات (c)
  constWeight: number; // وزن اجرا (d)
  adjustableFactor: number; // 1 - fixedCoeff در حالت فرمولی، برابر 1 در سایر حالات
  suggestedDefaultCoeff: number; // 1.0 برای فرمولی، 0.95 برای شاخصی (یا ضریب اختصاصی قرارداد)
  formulaParsedFromNotes: boolean;
  formulaNotes: string;
  hasForeignCurrencyPortion: boolean;
  foreignCurrencyCode: string;
  baseExchangeRate?: number;
  excludeForeignPortion: boolean;
  foreignCurrencyPortionPercent: number; // 0..100
  isFixedCoeffLockedByContract: boolean;
  isForeignPortionLockedByContract: boolean;
}

export const normalizeCbsCodeClean = (rawCode?: string | null): string => {
  const cleaned = normalizeMinuteDigits(String(rawCode || '')).trim();
  if (!cleaned) return '';
  return cleaned
    .split('.')
    .map((seg) => {
      const s = seg.trim();
      return s.length === 1 && /^\d$/.test(s) ? `0${s}` : s;
    })
    .join('.');
};

export const classifyCbsNodeDiscipline = (node: any): 'ENG' | 'PROC' | 'CONST' | 'OTHER' => {
  if (!node) return 'OTHER';
  const discText = `${String(node.discipline || '')} ${String(node.costCategory || '')} ${String(node.title || '')}`.toUpperCase();
  const rootCode = normalizeCbsCodeClean(node.code).split('.')[0] || '';
  if (
    discText.includes('ENG') ||
    discText.includes('مهندسی') ||
    discText.includes('طراحی') ||
    rootCode === '01'
  ) {
    return 'ENG';
  }
  if (
    discText.includes('PROC') ||
    discText.includes('تدارکات') ||
    discText.includes('خرید') ||
    discText.includes('تجهیزات') ||
    rootCode === '02'
  ) {
    return 'PROC';
  }
  if (
    discText.includes('CONST') ||
    discText.includes('اجرا') ||
    discText.includes('سیویل') ||
    discText.includes('نصب') ||
    discText.includes('راه‌اندازی') ||
    rootCode === '03' ||
    rootCode === '04'
  ) {
    return 'CONST';
  }
  return 'OTHER';
};

export const parseEpcFormulaNotes = (
  notes?: string | null
): {
  fixedCoeff?: number;
  engWeight?: number;
  procWeight?: number;
  constWeight?: number;
  parsed: boolean;
} => {
  const raw = normalizeMinuteDigits(String(notes || '')).replace(/٫/g, '.').trim();
  if (!raw) return { parsed: false };

  const fixedMatch =
    raw.match(/\(\s*(0?\.\d+|1(?:\.0+)?)\s*\+/) ||
    raw.match(/(?:^|[=\s(])a\s*=\s*(0?\.\d+|1(?:\.0+)?)/i);
  const engMatch =
    raw.match(/(0?\.\d+)\s*\*?\s*\(\s*E\s*\/\s*E/i) ||
    raw.match(/b\s*=\s*(0?\.\d+)/i);
  const procMatch =
    raw.match(/(0?\.\d+)\s*\*?\s*\(\s*P\s*\/\s*P/i) ||
    raw.match(/c\s*=\s*(0?\.\d+)/i);
  const constMatch =
    raw.match(/(0?\.\d+)\s*\*?\s*\(\s*C\s*\/\s*C/i) ||
    raw.match(/d\s*=\s*(0?\.\d+)/i);

  const toNum = (m?: RegExpMatchArray | null): number | undefined => {
    if (!m || !m[1]) return undefined;
    const v = Number(m[1]);
    return Number.isFinite(v) && v >= 0 && v <= 1 ? v : undefined;
  };

  const fixedCoeff = toNum(fixedMatch);
  const engWeight = toNum(engMatch);
  const procWeight = toNum(procMatch);
  const constWeight = toNum(constMatch);
  const parsed =
    fixedCoeff !== undefined ||
    engWeight !== undefined ||
    procWeight !== undefined ||
    constWeight !== undefined;
  return { fixedCoeff, engWeight, procWeight, constWeight, parsed };
};

export const resolveCbsAdjustmentConfig = (
  project?: any,
  record?: { cbsFormulaParams?: any } | null,
  options?: { enforceContractTerms?: boolean }
): ResolvedCbsAdjustmentConfig => {
  const cType = String(project?.contractType || '').trim().toUpperCase();
  const isLumpSumContract = cType === 'LUMP_SUM' || cType === 'سرجمع';
  const isCbsContract =
    cType === 'CBS' ||
    isLumpSumContract ||
    cType === 'ساختار شکست' ||
    cType === 'WBS';

  // C1: Read Lump-Sum adjustment configuration strictly from lumpSumTerms (not cbsTerms)
  const terms = isLumpSumContract
    ? project?.lumpSumTerms || {}
    : project?.cbsTerms || {};
  const rawIdxType = String(
    isLumpSumContract ? terms.adjustmentType : terms.adjustmentIndexType
  )
    .trim()
    .toUpperCase();

  const adjustmentDisabled = isProjectAdjustmentDisabled(project);
  const indexType: 'FIXED_NO_ADJUSTMENT' | 'INDEX_BASED' | 'FORMULA_BASED' =
    adjustmentDisabled || rawIdxType === 'FIXED_NO_ADJUSTMENT'
      ? 'FIXED_NO_ADJUSTMENT'
      : rawIdxType === 'FORMULA_BASED'
        ? 'FORMULA_BASED'
        : 'INDEX_BASED';

  const mode: CbsAdjustmentMode = adjustmentDisabled
    ? 'DISABLED'
    : !isCbsContract
      ? 'UNIT_PRICE_INDEX'
      : indexType === 'FORMULA_BASED'
        ? 'CBS_FORMULA_EPC'
        : 'CBS_INDEX';

  const formulaNotes = String(terms.adjustmentFormulaNotes || '').trim();
  const parsedNotes = parseEpcFormulaNotes(formulaNotes);
  const overrides = record?.cbsFormulaParams || {};
  const enforceContractTerms = Boolean(options?.enforceContractTerms);

  const clamp01 = (val: any, fallback: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(1, n));
  };

  const hasContractFixedCoeff =
    (terms.adjustmentFixedCoeff !== undefined &&
      terms.adjustmentFixedCoeff !== null &&
      Number.isFinite(Number(terms.adjustmentFixedCoeff))) ||
    parsedNotes.fixedCoeff !== undefined;

  const contractFixedCoeff = hasContractFixedCoeff
    ? clamp01(terms.adjustmentFixedCoeff ?? parsedNotes.fixedCoeff, 0.15)
    : undefined;

  // C7: Contract-defined fixedCoeff always takes precedence over client/record overrides;
  // when enforced on server and contract didn't specify a value, enforce minimum floor 0.15.
  const fixedCoeff =
    mode === 'CBS_FORMULA_EPC'
      ? contractFixedCoeff !== undefined
        ? contractFixedCoeff
        : enforceContractTerms
          ? Math.max(0.15, clamp01(overrides.fixedCoeff, 0.15))
          : clamp01(overrides.fixedCoeff, 0.15)
      : 0;

  const engWeight =
    mode === 'CBS_FORMULA_EPC'
      ? terms.adjustmentEngWeight !== undefined && Number.isFinite(Number(terms.adjustmentEngWeight))
        ? clamp01(terms.adjustmentEngWeight, 0)
        : parsedNotes.engWeight !== undefined
          ? clamp01(parsedNotes.engWeight, 0)
          : enforceContractTerms
            ? 0
            : clamp01(overrides.engWeight, 0)
      : 0;

  const procWeight =
    mode === 'CBS_FORMULA_EPC'
      ? terms.adjustmentProcWeight !== undefined && Number.isFinite(Number(terms.adjustmentProcWeight))
        ? clamp01(terms.adjustmentProcWeight, 0)
        : parsedNotes.procWeight !== undefined
          ? clamp01(parsedNotes.procWeight, 0)
          : enforceContractTerms
            ? 0
            : clamp01(overrides.procWeight, 0)
      : 0;

  const constWeight =
    mode === 'CBS_FORMULA_EPC'
      ? terms.adjustmentConstWeight !== undefined && Number.isFinite(Number(terms.adjustmentConstWeight))
        ? clamp01(terms.adjustmentConstWeight, 0)
        : parsedNotes.constWeight !== undefined
          ? clamp01(parsedNotes.constWeight, 0)
          : enforceContractTerms
            ? 0
            : clamp01(overrides.constWeight, 0)
      : 0;

  const hasForeignCurrencyPortion = Boolean(terms.hasForeignCurrencyPortion);
  const foreignCurrencyCode = String(terms.foreignCurrencyCode || 'EUR').trim() || 'EUR';
  const baseExchangeRate =
    terms.baseExchangeRate !== undefined && Number(terms.baseExchangeRate) > 0
      ? Number(terms.baseExchangeRate)
      : undefined;

  // C7: When contract has a foreign currency portion, it cannot be re-included in Rial escalation via client override
  const excludeForeignPortion = hasForeignCurrencyPortion
    ? true
    : enforceContractTerms
      ? false
      : overrides.excludeForeignPortion !== undefined
        ? Boolean(overrides.excludeForeignPortion)
        : false;

  const hasContractFxPct =
    terms.foreignCurrencyPortionPercent !== undefined &&
    terms.foreignCurrencyPortionPercent !== null &&
    Number.isFinite(Number(terms.foreignCurrencyPortionPercent));
  const contractFxPct = hasContractFxPct
    ? Math.max(0, Math.min(100, Number(terms.foreignCurrencyPortionPercent)))
    : undefined;
  const overrideFxPct =
    overrides.foreignCurrencyPortionPercent !== undefined &&
    Number.isFinite(Number(overrides.foreignCurrencyPortionPercent))
      ? Math.max(0, Math.min(100, Number(overrides.foreignCurrencyPortionPercent)))
      : 0;
  const foreignCurrencyPortionPercent =
    contractFxPct !== undefined
      ? enforceContractTerms
        ? Math.max(contractFxPct, overrideFxPct)
        : contractFxPct
      : enforceContractTerms
        ? 0
        : overrideFxPct;

  const rawDefaultCoeff = Number(terms.adjustmentDefaultCoeff);
  const suggestedDefaultCoeff =
    mode === 'DISABLED'
      ? 0
      : Number.isFinite(rawDefaultCoeff) && rawDefaultCoeff > 0 && rawDefaultCoeff <= 1
        ? rawDefaultCoeff
        : mode === 'CBS_FORMULA_EPC'
          ? 1
          : 0.95;

  return {
    isCbsContract,
    isLumpSumContract,
    indexType,
    mode,
    fixedCoeff,
    engWeight,
    procWeight,
    constWeight,
    adjustableFactor:
      mode === 'DISABLED'
        ? 0
        : mode === 'CBS_FORMULA_EPC'
          ? Math.max(0, Math.min(1, 1 - fixedCoeff))
          : 1,
    suggestedDefaultCoeff,
    formulaParsedFromNotes: parsedNotes.parsed,
    formulaNotes,
    hasForeignCurrencyPortion,
    foreignCurrencyCode,
    baseExchangeRate,
    excludeForeignPortion,
    foreignCurrencyPortionPercent,
    isFixedCoeffLockedByContract: mode === 'CBS_FORMULA_EPC' && hasContractFixedCoeff,
    isForeignPortionLockedByContract: hasForeignCurrencyPortion,
  };
};

export const computeCbsNodePeriodWorkAmount = (valueRow: any, leafNode: any): number => {
  if (!valueRow) return 0;
  // Prefer historical frozen amount recorded directly on the statement value row when available
  const frozenPeriodAmt = Number(valueRow.periodAmount ?? valueRow.frozenPeriodAmount ?? NaN);
  if (Number.isFinite(frozenPeriodAmt) && frozenPeriodAmt > 0 && valueRow.isSnapshotLocked === true) {
    return frozenPeriodAmt;
  }
  if (!leafNode) return 0;
  const qty = Number(leafNode.quantity || 0);
  const up = Number(leafNode.unitPrice || 0);
  const histBudget = Number(valueRow.nodeBudgetSnapshot ?? valueRow.budgetSnapshot ?? NaN);
  const bgt =
    Number.isFinite(histBudget) && histBudget > 0
      ? histBudget
      : Number(leafNode.budget ?? leafNode.totalPrice ?? 0) || qty * up;
  const pct = Math.max(0, Math.min(100, Number(valueRow.currentProgressPercent || 0)));
  const q = Number(valueRow.currentQuantity);

  // Authoritative match with recomputeCbsStatementOnServer:
  // currentProgressPercent is ALREADY the period progress (NOT cumulative!).
  if (
    Number.isFinite(q) &&
    q > 0 &&
    qty > 0 &&
    up > 0 &&
    Math.abs((q / qty) * 100 - pct) < 0.005
  ) {
    return bgt > 0 ? Math.min(bgt, Math.max(0, q * up)) : Math.max(0, q * up);
  }
  if (pct > 0 && bgt > 0) {
    return (pct / 100) * bgt;
  }
  if (Number.isFinite(q) && q > 0 && up > 0) {
    return bgt > 0 ? Math.min(bgt, Math.max(0, q * up)) : Math.max(0, q * up);
  }
  return 0;
};

export interface CbsVoBaseIndexMeta {
  isVoNewLeaf: boolean;
  isMixedWithBase?: boolean;
  variationId?: string;
  baseIndexPeriod?: string;
  baseIndexOverride?: number;
}

export interface CbsStatementPeriodBreakdown {
  chapterMap: Map<string, number>; // Eligible Rial period work rolled up to every ancestor code
  prevCumulativeMap: Map<string, number>; // Eligible Rial previous cumulative work rolled up to every ancestor code
  currCumulativeMap: Map<string, number>; // Eligible Rial current cumulative work (prev + period) rolled up to every ancestor code
  baseChapterMap: Map<string, number>; // Original contract baseline eligible Rial work rolled up
  voChapterMap: Map<string, number>; // VO new-leaf eligible Rial work rolled up (separate base index)
  voWeightedBaseIndexMap: Map<string, number>; // Work-weighted average VO baseIndexOverride per code
  rawChapterMap: Map<string, number>; // Total period work (Rial + Foreign) rolled up
  foreignMap: Map<string, number>; // Excluded foreign portion rolled up
  voMetaByCode: Map<string, CbsVoBaseIndexMeta>; // VO-originated leaf/root base-index provenance
  totalPeriodWork: number;
  totalEligibleRialWork: number;
  totalBaseEligibleRialWork: number;
  totalVoEligibleRialWork: number;
  totalExcludedForeignWork: number;
  leafCount: number;
}

export const computeCbsStatementPeriodBreakdown = (params: {
  projectId: string;
  statement: any;
  cbsNodes: any[];
  excludeForeignPortion?: boolean;
  foreignCurrencyPortionPercent?: number;
  projectCurrency?: string;
}): CbsStatementPeriodBreakdown => {
  const {
    projectId,
    statement,
    cbsNodes,
    excludeForeignPortion = false,
    foreignCurrencyPortionPercent = 0,
    projectCurrency = 'ریال',
  } = params;

  const chapterMap = new Map<string, number>();
  const prevCumulativeMap = new Map<string, number>();
  const currCumulativeMap = new Map<string, number>();
  const baseChapterMap = new Map<string, number>();
  const voChapterMap = new Map<string, number>();
  const voWeightedBaseIndexMap = new Map<string, number>();
  const voBaseIdxNumMap = new Map<string, number>();
  const voBaseIdxDenMap = new Map<string, number>();
  const rawChapterMap = new Map<string, number>();
  const foreignMap = new Map<string, number>();
  const voMetaByCode = new Map<string, CbsVoBaseIndexMeta>();
  const empty: CbsStatementPeriodBreakdown = {
    chapterMap,
    prevCumulativeMap,
    currCumulativeMap,
    baseChapterMap,
    voChapterMap,
    voWeightedBaseIndexMap,
    rawChapterMap,
    foreignMap,
    voMetaByCode,
    totalPeriodWork: 0,
    totalEligibleRialWork: 0,
    totalBaseEligibleRialWork: 0,
    totalVoEligibleRialWork: 0,
    totalExcludedForeignWork: 0,
    leafCount: 0,
  };

  if (!statement || !Array.isArray(statement.values)) return empty;
  const pid = String(projectId || statement.projectId || '').trim();
  const projNodes = (Array.isArray(cbsNodes) ? cbsNodes : []).filter(
    (n) => n && !n.isArchived && (!pid || !n.projectId || String(n.projectId).trim() === pid)
  );
  if (projNodes.length === 0) return empty;

  const nodeMap = new Map<string, any>();
  const codeToNode = new Map<string, any>();
  const parentIdSet = new Set<string>();
  for (const n of projNodes) {
    const nid = String(n.id || '').trim();
    if (nid) nodeMap.set(nid, n);
    const normCode = normalizeCbsCodeClean(n.code);
    if (normCode) codeToNode.set(normCode, n);
    const parentId = String(n.parentId || '').trim();
    if (parentId) parentIdSet.add(parentId);
  }

  const fxRatio =
    excludeForeignPortion && Number.isFinite(foreignCurrencyPortionPercent)
      ? Math.max(0, Math.min(1, foreignCurrencyPortionPercent / 100))
      : 0;
  const normProjCurrency = String(projectCurrency || 'ریال').trim().toUpperCase();

  let totalPeriodWork = 0;
  let totalEligibleRialWork = 0;
  let totalBaseEligibleRialWork = 0;
  let totalVoEligibleRialWork = 0;
  let totalExcludedForeignWork = 0;
  let leafCount = 0;

  for (const v of statement.values) {
    const cid = String(v?.cbsId || v?.cbsNodeId || '').trim();
    const node = nodeMap.get(cid);
    if (!node) continue;

    // Unconditionally skip summary parent nodes even if children are absent in stmt.values
    if (parentIdSet.has(cid)) continue;

    const rawAmount = computeCbsNodePeriodWorkAmount(v, node);

    const nodeCurr = String(node.currency || '').trim().toUpperCase();
    const isExplicitForeignNode =
      node.isForeignCurrency === true ||
      Boolean(
        nodeCurr &&
          nodeCurr !== 'ریال' &&
          nodeCurr !== 'IRR' &&
          nodeCurr !== 'RIAL' &&
          nodeCurr !== normProjCurrency
      );

    let nodeBudget = Number(node.budget ?? node.totalPrice ?? 0) || 0;
    if (nodeBudget <= 0 && node.quantity && node.unitPrice) {
      nodeBudget = Number(node.quantity) * Number(node.unitPrice);
    }
    const prevProg = Math.max(0, Number(v?.previousProgressPercent) || 0);
    const rawPrevAmount = prevProg > 0 && nodeBudget > 0 ? (prevProg / 100) * nodeBudget : 0;

    if (rawAmount <= 0 && rawPrevAmount <= 0) continue;

    let excludedForeign = 0;
    let excludedPrevForeign = 0;
    if (excludeForeignPortion) {
      if (isExplicitForeignNode) {
        excludedForeign = rawAmount;
        excludedPrevForeign = rawPrevAmount;
      } else if (fxRatio > 0) {
        excludedForeign = rawAmount * fxRatio;
        excludedPrevForeign = rawPrevAmount * fxRatio;
      }
    }
    const eligibleRial = Math.max(0, rawAmount - excludedForeign);
    const prevEligibleRial = Math.max(0, rawPrevAmount - excludedPrevForeign);
    const currEligibleRial = prevEligibleRial + eligibleRial;

    if (rawAmount > 0) {
      totalPeriodWork += rawAmount;
      totalEligibleRialWork += eligibleRial;
      totalExcludedForeignWork += excludedForeign;
      leafCount += 1;
    }

    const addedVoId = String(node.addedViaVariationId || '').trim();
    const nodeBasePeriod = String(node.baseIndexPeriod || '').trim();
    const nodeBaseOverride =
      node.baseIndexOverride !== undefined && Number.isFinite(Number(node.baseIndexOverride)) && Number(node.baseIndexOverride) > 0
        ? Number(node.baseIndexOverride)
        : undefined;
    const isVoLeaf = Boolean(addedVoId || nodeBasePeriod || nodeBaseOverride !== undefined);

    if (rawAmount > 0) {
      if (isVoLeaf) {
        totalVoEligibleRialWork += eligibleRial;
      } else {
        totalBaseEligibleRialWork += eligibleRial;
      }
    }

    // Roll up to node and every ancestor code
    let currNode: any = node;
    const visited = new Set<string>();
    while (currNode && !visited.has(String(currNode.id || ''))) {
      visited.add(String(currNode.id || ''));
      const cCode = normalizeCbsCodeClean(currNode.code);
      if (cCode) {
        if (prevEligibleRial > 0) {
          prevCumulativeMap.set(cCode, (prevCumulativeMap.get(cCode) || 0) + prevEligibleRial);
        }
        if (currEligibleRial > 0) {
          currCumulativeMap.set(cCode, (currCumulativeMap.get(cCode) || 0) + currEligibleRial);
        }
        if (rawAmount > 0) {
          rawChapterMap.set(cCode, (rawChapterMap.get(cCode) || 0) + rawAmount);
          chapterMap.set(cCode, (chapterMap.get(cCode) || 0) + eligibleRial);
          if (isVoLeaf) {
            voChapterMap.set(cCode, (voChapterMap.get(cCode) || 0) + eligibleRial);
            if (nodeBaseOverride !== undefined && eligibleRial > 0) {
              voBaseIdxNumMap.set(cCode, (voBaseIdxNumMap.get(cCode) || 0) + eligibleRial * nodeBaseOverride);
              voBaseIdxDenMap.set(cCode, (voBaseIdxDenMap.get(cCode) || 0) + eligibleRial);
            }
          } else {
            baseChapterMap.set(cCode, (baseChapterMap.get(cCode) || 0) + eligibleRial);
          }
          if (excludedForeign > 0) {
            foreignMap.set(cCode, (foreignMap.get(cCode) || 0) + excludedForeign);
          }
          if (isVoLeaf && !voMetaByCode.has(cCode)) {
            voMetaByCode.set(cCode, {
              isVoNewLeaf: true,
              ...(addedVoId ? { variationId: addedVoId } : {}),
              ...(nodeBasePeriod ? { baseIndexPeriod: nodeBasePeriod } : {}),
              ...(nodeBaseOverride !== undefined ? { baseIndexOverride: nodeBaseOverride } : {}),
            });
          }
        }
      }
      const pId = String(currNode.parentId || '').trim();
      if (pId && nodeMap.has(pId)) {
        currNode = nodeMap.get(pId);
      } else if (cCode.includes('.')) {
        const pCode = cCode.split('.').slice(0, -1).join('.');
        currNode = codeToNode.get(pCode) || null;
      } else {
        currNode = null;
      }
    }
  }

  // Compute work-weighted average VO base index per code & flag mixed roots (base + VO)
  voBaseIdxDenMap.forEach((den, code) => {
    const num = voBaseIdxNumMap.get(code) || 0;
    if (den > 0 && num > 0) {
      const avgBase = Math.round((num / den) * 100) / 100;
      voWeightedBaseIndexMap.set(code, avgBase);
      const existingMeta = voMetaByCode.get(code);
      if (existingMeta) {
        existingMeta.baseIndexOverride = avgBase;
      }
    }
  });
  voMetaByCode.forEach((meta, code) => {
    meta.isMixedWithBase = (baseChapterMap.get(code) || 0) > 0;
  });

  return {
    chapterMap,
    prevCumulativeMap,
    currCumulativeMap,
    baseChapterMap,
    voChapterMap,
    voWeightedBaseIndexMap,
    rawChapterMap,
    foreignMap,
    voMetaByCode,
    totalPeriodWork,
    totalEligibleRialWork,
    totalBaseEligibleRialWork,
    totalVoEligibleRialWork,
    totalExcludedForeignWork,
    leafCount,
  };
};

export const resolveCbsRootEffectiveAmountFromBreakdown = (params: {
  rootCode: string;
  cbsNodes: any[];
  projectId: string;
  amountMap: Map<string, number>;
  selectedCodes?: string[];
}): number => {
  const { rootCode, cbsNodes, projectId, amountMap, selectedCodes } = params;
  const paddedRoot = normalizeCbsCodeClean(rootCode);
  const pid = String(projectId || '').trim();
  const projNodes = (Array.isArray(cbsNodes) ? cbsNodes : []).filter(
    (n) => n && !n.isArchived && (!pid || !n.projectId || String(n.projectId).trim() === pid)
  );

  const byId = new Map<string, any>();
  const childrenByParentId = new Map<string, any[]>();
  const byCode = new Map<string, any>();
  for (const n of projNodes) {
    const nid = String(n.id || '').trim();
    const code = normalizeCbsCodeClean(n.code);
    if (nid) byId.set(nid, n);
    if (code) byCode.set(code, n);
  }
  for (const n of projNodes) {
    const pId = String(n.parentId || '').trim();
    const code = normalizeCbsCodeClean(n.code);
    let parentKey = '';
    if (pId && byId.has(pId)) {
      parentKey = pId;
    } else if (code.includes('.')) {
      const pNode = byCode.get(code.split('.').slice(0, -1).join('.'));
      if (pNode) parentKey = String(pNode.id || '');
    }
    if (parentKey) {
      const list = childrenByParentId.get(parentKey) || [];
      list.push(n);
      childrenByParentId.set(parentKey, list);
    }
  }

  const rootNode = byCode.get(paddedRoot);
  if (!rootNode) {
    return amountMap.get(paddedRoot) || amountMap.get(rootCode) || 0;
  }

  const collectDescendantCodes = (node: any): string[] => {
    const kids = childrenByParentId.get(String(node.id || '')) || [];
    const out: string[] = [];
    for (const k of kids) {
      out.push(normalizeCbsCodeClean(k.code));
      out.push(...collectDescendantCodes(k));
    }
    return out;
  };

  const childCodes = collectDescendantCodes(rootNode);
  if (childCodes.length === 0) {
    return amountMap.get(paddedRoot) || 0;
  }

  if (!selectedCodes || selectedCodes.length === 0) {
    return amountMap.get(paddedRoot) || 0;
  }

  const selectedSet = new Set(selectedCodes.map((c) => normalizeCbsCodeClean(c)));
  const selectedChildrenCount = childCodes.filter((c) => selectedSet.has(c)).length;
  const isRootFullySelected =
    (selectedSet.has(paddedRoot) && selectedChildrenCount === childCodes.length) ||
    selectedChildrenCount === childCodes.length;
  if (isRootFullySelected) {
    return amountMap.get(paddedRoot) || 0;
  }

  const sumTopSelected = (node: any): number => {
    const kids = childrenByParentId.get(String(node.id || '')) || [];
    let s = 0;
    for (const k of kids) {
      const kc = normalizeCbsCodeClean(k.code);
      if (selectedSet.has(kc)) {
        s += amountMap.get(kc) || 0;
      } else {
        s += sumTopSelected(k);
      }
    }
    return s;
  };

  const subSum = sumTopSelected(rootNode);
  if (subSum > 0 || selectedChildrenCount > 0) {
    return subSum;
  }
  if (selectedSet.has(paddedRoot)) {
    return amountMap.get(paddedRoot) || 0;
  }
  return 0;
};

export interface StatementDelayEvaluation {
  status: 'ON_TIME' | 'AUTHORIZED_DELAY' | 'UNAUTHORIZED_DELAY' | 'UNKNOWN';
  suggestedDelayType: 'ON_TIME' | 'AUTHORIZED_DELAY' | 'UNAUTHORIZED_DELAY';
  suggestedCoefficient: number;
  isStraddling: boolean;
  authorizedDelayDays: number;
  overrunDays: number;
  approvedExtensionDays: number;
  initialEndDate?: string;
  extendedEndDate?: string;
  summaryText: string;
}

const parseShamsiToUtcDay = (dateStr?: string | null): number | null => {
  if (!dateStr) return null;
  const eng = normalizeMinuteDigits(String(dateStr)).trim();
  const match = eng.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (!match) return null;
  const jy = parseInt(match[1], 10);
  const jm = parseInt(match[2], 10);
  const jd = parseInt(match[3], 10);
  if (jy < 1200 || jy > 1600 || jm < 1 || jm > 12 || jd < 1) return null;
  const maxD = jalaaliMonthLength(jy, jm);
  const safeD = Math.min(jd, maxD);
  const g = toGregorian(jy, jm, safeD);
  return Math.floor(Date.UTC(g.gy, g.gm - 1, g.gd) / 86_400_000);
};

const utcDayToShamsiStr = (utcDay: number): string => {
  const dt = new Date(utcDay * 86_400_000);
  const j = toJalaali(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  return `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`;
};

/**
 * Circular 173073/101 Clause 1-8:
 * Automatically evaluates whether a statement period falls within:
 *  - Initial contract duration (ON_TIME -> 0.95)
 *  - Approved contract time extension (AUTHORIZED_DELAY -> 0.975)
 *  - Past legal extended completion date (UNAUTHORIZED_DELAY -> I_cap required)
 */
export const evaluateStatementDelayStatus = (
  project?: Project | null,
  statement?: { startDate?: string; endDate?: string } | null,
  options?: { variations?: any[]; delayClaims?: any[] },
): StatementDelayEvaluation => {
  const initialEndDay = parseShamsiToUtcDay(project?.endDate);
  const stmtStartDay = parseShamsiToUtcDay(statement?.startDate);
  const stmtEndDay = parseShamsiToUtcDay(statement?.endDate);
  const pid = String(project?.id || '').trim();

  let approvedExtensionDays = 0;
  let explicitExtendedEndDay: number | null = null;
  const countedVoIds = new Set<string>();
  const countedClaimIds = new Set<string>();

  const revisions = Array.isArray(project?.revisions) ? project!.revisions! : [];
  revisions.forEach((rev: any) => {
    if (!rev) return;
    const st = String(rev.status || 'APPROVED').trim().toUpperCase();
    if (st === 'DRAFT' || st === 'REJECTED' || st === 'UNDER_REVIEW') return;

    const revType = String(rev.type || '').trim().toUpperCase();
    const extDays = Number(
      rev.durationExtensionDays ??
        rev.timeExtensionDays ??
        rev.extensionDays ??
        rev.durationDifference ??
        0,
    );
    const revNewEnd = parseShamsiToUtcDay(rev.newEndDate);
    const hasTimeImpact =
      revType === 'TIME_EXTENSION' ||
      (Number.isFinite(extDays) && extDays > 0) ||
      revNewEnd !== null;
    if (!hasTimeImpact) return;

    const srcVoId = String(
      rev.sourceVariationId ||
        (typeof rev.id === 'string' && rev.id.startsWith('rev_vo_') ? rev.id.slice(7) : '')
    ).trim();
    if (srcVoId) countedVoIds.add(srcVoId);

    const srcClaimId = String(
      rev.sourceClaimId ||
        (typeof rev.id === 'string' && rev.id.startsWith('rev_eot_') ? rev.id.slice(8) : '')
    ).trim();
    if (srcClaimId) countedClaimIds.add(srcClaimId);

    if (Number.isFinite(extDays) && extDays > 0) {
      approvedExtensionDays += Math.round(extDays);
    }
    if (revNewEnd !== null && (explicitExtendedEndDay === null || revNewEnd > explicitExtendedEndDay)) {
      explicitExtendedEndDay = revNewEnd;
    }
  });

  // C6: Include approved Variation Order time extensions not yet copied into project.revisions
  if (Array.isArray(options?.variations)) {
    options!.variations!.forEach((vo: any) => {
      if (!vo || vo.isArchived === true) return;
      if (pid && String(vo.projectId || '').trim() !== pid) return;
      const vid = String(vo.id || '').trim();
      if (vid && countedVoIds.has(vid)) return;
      const st = String(vo.status || '').trim().toUpperCase();
      const isApproved =
        vo.isFinalFrozen === true || st === 'APPROVED_BY_EMPLOYER' || st === 'APPROVED';
      if (!isApproved) return;
      const voDays = Number(
        vo.employerTimeImpactDays ??
          vo.consultantTimeImpactDays ??
          vo.durationDifference ??
          vo.timeImpactDays ??
          0,
      );
      if (Number.isFinite(voDays) && voDays > 0) {
        approvedExtensionDays += Math.round(voDays);
        if (vid) countedVoIds.add(vid);
      }
    });
  }

  // C6: Include approved EOT delay claims (delay_claims_list / hamyar_delay_claims) not yet in revisions
  if (Array.isArray(options?.delayClaims)) {
    options!.delayClaims!.forEach((claim: any) => {
      if (!claim || claim.isArchived === true) return;
      if (pid && String(claim.projectId || '').trim() !== pid) return;
      const cid = String(claim.id || '').trim();
      if (cid && countedClaimIds.has(cid)) return;
      const st = String(claim.status || '').trim().toUpperCase();
      const isApproved =
        claim.isFinalFrozen === true || st === 'APPROVED_BY_EMPLOYER' || st === 'APPROVED';
      if (!isApproved) return;
      const claimDays = Number(
        claim.totalEmployerApprovedDays ??
          claim.totalConsultantApprovedDays ??
          claim.totalNetDays ??
          claim.approvedDays ??
          0,
      );
      if (Number.isFinite(claimDays) && claimDays > 0) {
        approvedExtensionDays += Math.round(claimDays);
        if (cid) countedClaimIds.add(cid);
      }
      const claimNewEnd = parseShamsiToUtcDay(claim.approvedEndDate || claim.newEndDate);
      if (
        claimNewEnd !== null &&
        (explicitExtendedEndDay === null || claimNewEnd > explicitExtendedEndDay)
      ) {
        explicitExtendedEndDay = claimNewEnd;
      }
    });
  }

  if (initialEndDay === null) {
    return {
      status: 'UNKNOWN',
      suggestedDelayType: 'ON_TIME',
      suggestedCoefficient: 0.95,
      isStraddling: false,
      authorizedDelayDays: 0,
      overrunDays: 0,
      approvedExtensionDays,
      summaryText: '',
    };
  }

  const computedExtendedDay = initialEndDay + approvedExtensionDays;
  const extendedEndDay =
    explicitExtendedEndDay !== null
      ? Math.max(computedExtendedDay, explicitExtendedEndDay)
      : computedExtendedDay;
  const initialEndDate = utcDayToShamsiStr(initialEndDay);
  const extendedEndDate = utcDayToShamsiStr(extendedEndDay);

  if (stmtEndDay === null) {
    return {
      status: 'UNKNOWN',
      suggestedDelayType: 'ON_TIME',
      suggestedCoefficient: 0.95,
      isStraddling: false,
      authorizedDelayDays: 0,
      overrunDays: 0,
      approvedExtensionDays,
      initialEndDate,
      extendedEndDate,
      summaryText: '',
    };
  }

  if (stmtEndDay <= initialEndDay) {
    return {
      status: 'ON_TIME',
      suggestedDelayType: 'ON_TIME',
      suggestedCoefficient: 0.95,
      isStraddling: false,
      authorizedDelayDays: 0,
      overrunDays: 0,
      approvedExtensionDays,
      initialEndDate,
      extendedEndDate,
      summaryText: `دوره کارکرد در مدت اولیه پیمان (تا ${initialEndDate}) قرار دارد.`,
    };
  }

  if (stmtEndDay <= extendedEndDay) {
    const isStraddling = stmtStartDay !== null && stmtStartDay <= initialEndDay;
    const authDays =
      stmtStartDay !== null && stmtStartDay > initialEndDay
        ? stmtEndDay - stmtStartDay + 1
        : stmtEndDay - initialEndDay;
    return {
      status: 'AUTHORIZED_DELAY',
      suggestedDelayType: 'AUTHORIZED_DELAY',
      suggestedCoefficient: 0.975,
      isStraddling,
      authorizedDelayDays: Math.max(1, authDays),
      overrunDays: 0,
      approvedExtensionDays,
      initialEndDate,
      extendedEndDate,
      summaryText: isStraddling
        ? `دوره کارکرد از مرز پایان اولیه پیمان (${initialEndDate}) عبور کرده و ${Math.max(1, authDays).toLocaleString('fa-IR')} روز آن در بازه تمدید مجاز (تا ${extendedEndDate}) قرار دارد.`
        : `دوره کارکرد در بازه تمدید مجاز پیمان (تا ${extendedEndDate}) قرار دارد (ضریب پیشنهادی ۰.۹۷۵).`,
    };
  }

  const isStraddling = stmtStartDay !== null && stmtStartDay <= extendedEndDay;
  const overrunDays =
    stmtStartDay !== null && stmtStartDay > extendedEndDay
      ? stmtEndDay - stmtStartDay + 1
      : stmtEndDay - extendedEndDay;
  return {
    status: 'UNAUTHORIZED_DELAY',
    suggestedDelayType: 'UNAUTHORIZED_DELAY',
    suggestedCoefficient: 0.95,
    isStraddling,
    authorizedDelayDays:
      stmtStartDay !== null && extendedEndDay > initialEndDay && stmtStartDay <= extendedEndDay
        ? Math.max(0, extendedEndDay - Math.max(initialEndDay, stmtStartDay - 1))
        : 0,
    overrunDays: Math.max(1, overrunDays),
    approvedExtensionDays,
    initialEndDate,
    extendedEndDate,
    summaryText: isStraddling
      ? `هشدار بند ۱-۸: ${Math.max(1, overrunDays).toLocaleString('fa-IR')} روز از این صورت‌وضعیت پس از تاریخ اتمام قانونی پیمان (${extendedEndDate}) است — ثبت شاخص سقف مجاز (I_cap) الزامی است.`
      : `هشدار بند ۱-۸: کل دوره کارکرد پس از تاریخ اتمام قانونی پیمان (${extendedEndDate}) و در تاخیر غیرمجاز قرار دارد — ثبت شاخص سقف مجاز (I_cap) الزامی است.`,
  };
};

/**
 * Single Source of Truth for extracting a statement's canonical cumulative gross amount
 * across both Unit-Price (فهرست‌بهایی) and CBS/Lump-Sum/Cost-Plus statements.
 * For Cost-Plus statements, returns cumulative Direct Cost + cumulative Management Fee
 * whenever effective or cumulative fee fields are available.
 */
export const getCanonicalStatementGrossAmount = (stmt: any): number => {
  if (!stmt || typeof stmt !== 'object') return 0;
  const snap = stmt.financialSnapshot;
  if (snap && typeof snap === 'object') {
    const snapCumEffective = Number(snap.cumulativeEffectiveGrossAmount);
    if (Number.isFinite(snapCumEffective) && snapCumEffective > 0) {
      return Math.round(snapCumEffective);
    }
    if (Number.isFinite(Number(snap.cumulativeGross))) {
      return Math.max(
        0,
        Math.round(
          Number(snap.cumulativeGross) +
            Number(snap.materialsOnSiteCumulative || 0),
        ),
      );
    }
    const snapCumDirect = Number(snap.cumulativeGrossAmount);
    if (Number.isFinite(snapCumDirect) && snapCumDirect > 0) {
      const snapCumFee = Number(
        snap.cumulativeManagementFeeAmount ?? snap.cumulativeManagementFee,
      );
      if (Number.isFinite(snapCumFee) && snapCumFee > 0) {
        return Math.round(snapCumDirect + snapCumFee);
      }
      // Legacy Statement #1 snapshot fallback (previousGrossAmount === 0 => period fee == cumulative fee)
      const snapPrevDirect = Number(snap.previousGrossAmount ?? stmt.previousAmount ?? 0);
      const snapPeriodFee = Number(snap.managementFeeAmount ?? 0);
      if (
        (!Number.isFinite(snapPrevDirect) || snapPrevDirect <= 0) &&
        Number.isFinite(snapPeriodFee) &&
        snapPeriodFee > 0
      ) {
        return Math.round(snapCumDirect + snapPeriodFee);
      }
      return Math.round(snapCumDirect);
    }
  }

  const topCumEffective = Number(stmt.cumulativeEffectiveGrossAmount);
  if (Number.isFinite(topCumEffective) && topCumEffective > 0) {
    return Math.round(topCumEffective);
  }

  const topCumDirect = Number(stmt.cumulativeAmount);
  const topCumFee = Number(
    stmt.cumulativeManagementFeeAmount ?? stmt.cumulativeManagementFee,
  );
  if (
    Number.isFinite(topCumDirect) &&
    topCumDirect > 0 &&
    Number.isFinite(topCumFee) &&
    topCumFee > 0
  ) {
    return Math.round(topCumDirect + topCumFee);
  }

  const candidates = [
    stmt.cumulativeAmount,
    stmt.grossAmount,
    stmt.totalAmount,
    stmt.approvedAmount,
    stmt.netPayableAmount,
    stmt.netAmount,
    stmt.periodAmount,
  ];
  for (const c of candidates) {
    const num = Number(c);
    if (Number.isFinite(num) && num > 0) {
      return Math.round(num);
    }
  }
  return 0;
};

export const isMinuteAllowedInStatementStatus = (min: any, isBreakdownContract = false): boolean => {
  if (!min || isDocumentArchived(min) || min.isSuperseded === true) return false;
  if (min.isFinalFrozen === true) return true;
  const st = String(min.status || min.workflowStatus || '').trim().toUpperCase();
  if (isBreakdownContract) {
    // Breakdown contracts (LUMP_SUM / COST_PLUS / CBS) align strictly with server-side
    // canAdvanceCbsStatementOnServer: only Employer final-approved / frozen minutes are eligible.
    return (
      st === WorkflowStatus.APPROVED_FINAL ||
      st === 'APPROVED_FINAL' ||
      st === 'FINAL_APPROVED' ||
      st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
      st === 'APPROVED_BY_EMPLOYER' ||
      st === 'APPROVED'
    );
  }
  return (
    st === WorkflowStatus.APPROVED_FINAL ||
    st === 'APPROVED_FINAL' ||
    st === 'FINAL_APPROVED' ||
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    st === 'APPROVED_BY_EMPLOYER' ||
    st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
    st === 'APPROVED_BY_CONSULTANT' ||
    st === WorkflowStatus.APPROVED_INTERNAL ||
    st === 'APPROVED_INTERNAL' ||
    st === 'APPROVED'
  );
};

export const normalizeShamsiDateForCompare = (dateStr?: string | null): string => {
  const raw = normalizeMinuteDigits(dateStr).trim();
  if (!raw) return '';
  const parts = raw.split(/[\/\-]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length !== 3) return raw;
  const y = parts[0].padStart(4, '0');
  const m = parts[1].padStart(2, '0');
  const d = parts[2].padStart(2, '0');
  return `${y}/${m}/${d}`;
};

const getStatementTypeOrderRank = (stmt?: Partial<Statement> | null): number => {
  const t = String(stmt?.statementType || 'INTERIM').trim().toUpperCase();
  if (t === 'FINAL_SUPPLEMENT') return 3;
  if (t === 'FINAL') return 2;
  if (t === 'PRE_FINAL') return 1;
  return 0;
};

export const compareStatementsSequence = (
  a: Partial<Statement>,
  b: Partial<Statement>,
): number => {
  const numA = parseInt(normalizeMinuteDigits(a?.number).replace(/[^0-9]/g, ''), 10) || 0;
  const numB = parseInt(normalizeMinuteDigits(b?.number).replace(/[^0-9]/g, ''), 10) || 0;
  const rankA = getStatementTypeOrderRank(a);
  const rankB = getStatementTypeOrderRank(b);

  if (numA > 0 && numB > 0 && numA !== numB) {
    return numA - numB;
  }
  if ((numA === 0) !== (numB === 0)) {
    // Non-numeric PRE_FINAL / FINAL statements belong after numbered interim statements
    if (numA === 0 && rankA > 0) return 1;
    if (numB === 0 && rankB > 0) return -1;
    const dateA = normalizeShamsiDateForCompare(a?.startDate || a?.endDate);
    const dateB = normalizeShamsiDateForCompare(b?.startDate || b?.endDate);
    if (dateA && dateB && dateA !== dateB) return dateA.localeCompare(dateB);
    return numA - numB;
  }
  if (rankA !== rankB) return rankA - rankB;

  const dateA = normalizeShamsiDateForCompare(a?.startDate || a?.endDate);
  const dateB = normalizeShamsiDateForCompare(b?.startDate || b?.endDate);
  if (dateA && dateB && dateA !== dateB) return dateA.localeCompare(dateB);

  const timeA = Number((a as any)?.createdAt || (a as any)?.updatedAt || 0);
  const timeB = Number((b as any)?.createdAt || (b as any)?.updatedAt || 0);
  if (timeA !== timeB) return timeA - timeB;

  return String(a?.id || '').localeCompare(String(b?.id || ''));
};

export const resolveProjectAdvanceDeductionPercent = (project?: Project | null): number => {
  if (!project) return 0;
  const direct = Number(project.advancePaymentDeductionPercent);
  if (Number.isFinite(direct) && direct >= 0 && project.advancePaymentDeductionPercent !== undefined) {
    return direct;
  }
  const legacy = Number((project as any).advanceRetentionPercent);
  if (Number.isFinite(legacy) && legacy >= 0 && (project as any).advanceRetentionPercent !== undefined) {
    return legacy;
  }
  return 0;
};

export const resolveProjectAdvancePaymentCap = (project?: Project | null): number => {
  if (!project) return 0;
  const explicitAmt = Number(project.advancePaymentAmount);
  if (Number.isFinite(explicitAmt) && explicitAmt > 0) {
    return Math.round(explicitAmt);
  }
  const advPct = Number(project.advancePaymentPercent);
  const budget = Number(project.initialBudget);
  if (Number.isFinite(advPct) && advPct > 0 && Number.isFinite(budget) && budget > 0) {
    return Math.round((budget * advPct) / 100);
  }
  return 0;
};

export const isProjectAdjustmentDisabled = (project?: Project | null): boolean => {
  if (!project) return false;
  const raw = String(project.adjustmentPeriod || '').trim();
  const norm = raw.replace(/\s+/g, ' ').toUpperCase();
  const isPeriodExplicitlyDisabled =
    norm.includes('فاقد تعدیل') ||
    norm.includes('بدون تعدیل') ||
    norm === 'NONE' ||
    norm === 'NO_ADJUSTMENT';

  if (isPeriodExplicitlyDisabled) return true;

  const cType = String(project.contractType || '').trim().toUpperCase();
  if (cType === 'COST_PLUS') return true;
  if (cType === 'CBS') {
    const cbsTerms = (project as any)?.cbsTerms;
    if (String(cbsTerms?.adjustmentIndexType || '').trim().toUpperCase() === 'FIXED_NO_ADJUSTMENT') {
      return true;
    }
    if (cbsTerms?.isAdjustable === false) {
      return true;
    }
    if (!cbsTerms?.isAdjustable && !raw) {
      return true;
    }
  }
  if (cType === 'LUMP_SUM' || cType === 'سرجمع') {
    const lsAdjType = String((project as any)?.lumpSumTerms?.adjustmentType || '')
      .trim()
      .toUpperCase();
    // C2: Unconditionally block adjustment when Lump-Sum is explicitly configured as FIXED_NO_ADJUSTMENT
    if (lsAdjType === 'FIXED_NO_ADJUSTMENT') {
      return true;
    }
    if (!lsAdjType && !raw) {
      return true;
    }
  }
  return false;
};

export const computeRevisedContractBudget = (
  project?: Project | null,
  variations: VariationOrder[] = [],
): {
  initialBudget: number;
  approvedVariationsNetDiff: number;
  revisedBudget: number;
  article29MaxCeiling: number;
} => {
  const initialBudget = Math.round(Number(project?.initialBudget || 0));
  const pid = String(project?.id || '').trim();
  const isBreakdown = isBreakdownStyleContract(project);
  let approvedVariationsNetDiff = 0;

  const countedVariationIds = new Set<string>();
  const countedVariationNumbers = new Set<string>();

  if (pid && Array.isArray(variations) && variations.length > 0) {
    const isDirectCbsChild = (parentCode: string, childCode: string): boolean => {
      if (!parentCode || !childCode || parentCode === childCode) return false;
      const pParts = parentCode.split('.');
      const cParts = childCode.split('.');
      if (cParts.length === pParts.length + 1 && childCode.startsWith(parentCode + '.')) {
        return true;
      }
      if (cParts.length === pParts.length) {
        const pLast = pParts[pParts.length - 1];
        const cLast = cParts[cParts.length - 1];
        if (
          (pLast === '00' || pLast === '0' || pLast === '000') &&
          !(cLast === '00' || cLast === '0' || cLast === '000') &&
          pParts.slice(0, -1).join('.') === cParts.slice(0, -1).join('.')
        ) {
          return true;
        }
      }
      return false;
    };

    const isCbsDescendant = (ancestorCode: string, candidateCode: string): boolean => {
      if (!ancestorCode || !candidateCode || ancestorCode === candidateCode) return false;
      if (candidateCode.startsWith(ancestorCode + '.')) return true;
      return isDirectCbsChild(ancestorCode, candidateCode);
    };

    variations.forEach((v) => {
      if (!v || String(v.projectId || '').trim() !== pid) return;
      if (!isVariationOrderApproved(v)) return;
      if (v.id) countedVariationIds.add(String(v.id).trim());
      if (v.number) countedVariationNumbers.add(String(v.number).trim().toLowerCase());

      const items = Array.isArray(v.items) ? v.items : [];
      const parentCodeSet = new Set<string>();
      if (isBreakdown) {
        items.forEach((p: any) => {
          const pCode = String(p?.code || '').trim();
          if (pCode && items.some((c: any) => isCbsDescendant(pCode, String(c?.code || '').trim()))) {
            parentCodeSet.add(pCode);
          }
        });
      }

      let voLeafDeltaSum = 0;
      items.forEach((it: any) => {
        const codeStr = String(it?.code || '').trim();
        if (isBreakdown && codeStr && parentCodeSet.has(codeStr)) return;

        const origQty = Number(it?.originalQty || 0);
        const effQty = Number(
          it?.employerQty ?? it?.consultantQty ?? it?.contractorQty ?? origQty,
        );
        const up = Number(it?.unitPrice || 0);

        if (isBreakdown) {
          const { node: cbsNode } = findAuthoritativeBreakdownNodeAndMapping(
            project,
            codeStr,
            it?.cbsNodeId,
          );
          const itemMult = resolveBreakdownVariationMultiplier(
            project,
            {
              independentCoefficient: it?.independentCoefficient,
              costPlusFeePercent: it?.costPlusFeePercent ?? (cbsNode as any)?.costPlusFeePercent,
              isFeeExempt:
                it?.isFeeExempt !== undefined
                  ? Boolean(it.isFeeExempt)
                  : Boolean((cbsNode as any)?.isFeeExempt),
              costCategory: it?.costCategory ?? (cbsNode as any)?.costCategory,
              code: codeStr,
              cbsNodeId: it?.cbsNodeId ?? (cbsNode as any)?.id,
              cbsNode,
              itemType: it?.itemType,
            },
            it?.itemType,
          );
          const isLump = Boolean(it?.isLumpSumRow) || up <= 0;
          if (isLump) {
            const origAmt = Number(it?.originalAmount ?? 0);
            const effAmt = Number(
              it?.employerAmount ?? it?.consultantAmount ?? it?.contractorAmount ?? origAmt,
            );
            const lumpDiff = (effAmt - origAmt) * itemMult;
            if (Number.isFinite(lumpDiff) && lumpDiff !== 0) {
              voLeafDeltaSum += lumpDiff;
              approvedVariationsNetDiff += lumpDiff;
            }
            return;
          }
          const rawDiff = (effQty - origQty) * up * itemMult;
          if (Number.isFinite(rawDiff) && rawDiff !== 0) {
            voLeafDeltaSum += rawDiff;
            approvedVariationsNetDiff += rawDiff;
          }
          return;
        }

        const rawDiff = (effQty - origQty) * up;
        if (!Number.isFinite(rawDiff) || rawDiff === 0) return;
        const itemType: ItemType =
          it?.itemType || (codeStr.includes('*') ? 'STARRED' : 'NORMAL');
        const rawPlId = String(it?.priceListId || '').trim();
        const effectivePlId =
          rawPlId && rawPlId.toLowerCase() !== 'all' && rawPlId.toLowerCase() !== 'default'
            ? rawPlId
            : undefined;
        const mult = resolveContractItemMultipliers(
          project,
          codeStr,
          itemType,
          it?.independentCoefficient,
          {
            priceListId: effectivePlId,
            isUnbudgetedBasePriceListItem: Boolean(it?.isBasePriceListClauseItem),
          },
        ).total;
        voLeafDeltaSum += rawDiff * mult;
        approvedVariationsNetDiff += rawDiff * mult;
      });

      if (
        isBreakdown &&
        voLeafDeltaSum === 0 &&
        String((v as any).variationType || '').trim().toUpperCase() === 'CEILING_AMENDMENT' &&
        Number.isFinite(Number((v as any).gmpCeilingDelta)) &&
        Number((v as any).gmpCeilingDelta) !== 0
      ) {
        approvedVariationsNetDiff += Number((v as any).gmpCeilingDelta);
      }
    });
  }

  // Also incorporate approved direct contract revisions (project.revisions) without double-counting
  // any revision that was synced from an already-counted VariationOrder record.
  const projectRevisions = Array.isArray((project as any)?.revisions)
    ? ((project as any).revisions as any[])
    : [];
  projectRevisions.forEach((rev) => {
    if (!rev || rev.isArchived) return;
    const revSt = String(rev.status || '').trim().toUpperCase();
    const isRevApproved =
      Boolean(rev.isFinalFrozen) ||
      revSt === 'APPROVED' ||
      revSt === 'APPROVED_BY_EMPLOYER' ||
      revSt === 'APPROVED_FINAL' ||
      revSt === 'FINAL_APPROVED' ||
      revSt === 'تایید نهایی' ||
      revSt === 'تایید نهایی کارفرما' ||
      revSt === 'مصوب' ||
      revSt === 'ابلاغ شده';
    if (!isRevApproved) return;

    const srcVarId = String(rev.sourceVariationId || rev.variationId || '').trim();
    const revId = String(rev.id || '').trim();
    const revOrderNum = String(rev.orderNumber || rev.number || '').trim().toLowerCase();
    if (
      (srcVarId && countedVariationIds.has(srcVarId)) ||
      (revId && countedVariationIds.has(revId)) ||
      (revOrderNum && countedVariationNumbers.has(revOrderNum)) ||
      (rev.sourceOrigin === 'VARIATION_ORDER' && countedVariationIds.size > 0)
    ) {
      return;
    }

    let revDiff = 0;
    if (
      rev.amountDifference !== undefined &&
      rev.amountDifference !== null &&
      Number.isFinite(Number(rev.amountDifference))
    ) {
      revDiff = Number(rev.amountDifference);
    } else if (Number(rev.newBudget || 0) > 0 && initialBudget > 0) {
      revDiff = Number(rev.newBudget) - initialBudget;
    }

    if (Number.isFinite(revDiff) && revDiff !== 0) {
      approvedVariationsNetDiff += revDiff;
    }
  });

  approvedVariationsNetDiff = Math.round(approvedVariationsNetDiff);
  const revisedBudget = Math.max(0, initialBudget + approvedVariationsNetDiff);
  const cTypeUpper = String(project?.contractType || '').trim().toUpperCase();
  let article29MaxCeiling = Math.round(initialBudget * 1.25);
  if (cTypeUpper === 'COST_PLUS' || cTypeUpper.includes('مدیریت پیمان')) {
    const effGmp = resolveEffectiveGmpCeiling(project);
    article29MaxCeiling = effGmp > 0 ? effGmp : revisedBudget;
  } else {
    const ceilingPct = resolveContractVariationCeilingPercent(project);
    article29MaxCeiling = Math.round(initialBudget * (1 + ceilingPct / 100));
  }

  return {
    initialBudget,
    approvedVariationsNetDiff,
    revisedBudget,
    article29MaxCeiling,
  };
};

export const computeStatementMaterialsOnSiteAmount = (
  stmt?: Partial<Statement> | null,
  defaultPercent = 70,
): number => {
  if (!stmt) return 0;
  const clampedDefault = Math.max(
    0,
    Math.min(100, Number.isFinite(Number(defaultPercent)) ? Number(defaultPercent) : 70),
  );
  const items = Array.isArray(stmt.materialsOnSiteItems)
    ? stmt.materialsOnSiteItems
    : [];
  if (items.length > 0) {
    const sum = items.reduce((acc, it) => {
      const qty = Number(it?.quantity || 0);
      const up = Number(it?.unitPrice || 0);
      const pct = Number(it?.payablePercent ?? clampedDefault);
      const computed = qty * up * (Math.max(0, Math.min(100, pct)) / 100);
      return acc + (Number.isFinite(computed) ? computed : 0);
    }, 0);
    return Math.round(sum);
  }
  const direct = Number(stmt.materialsOnSiteCumulativeAmount || 0);
  return Number.isFinite(direct) && direct > 0 ? Math.round(direct) : 0;
};

export const computeStatementCustomLines = (
  stmt?: Partial<Statement> | null,
): { additions: number; deductions: number; net: number } => {
  const items = Array.isArray(stmt?.customLineItems) ? stmt!.customLineItems : [];
  let additions = 0;
  let deductions = 0;
  items.forEach((it) => {
    const amt = Math.round(Math.abs(Number(it?.amount || 0)));
    if (!Number.isFinite(amt) || amt <= 0) return;
    if (it.kind === 'ADDITION') {
      additions += amt;
    } else {
      deductions += amt;
    }
  });
  return {
    additions,
    deductions,
    net: additions - deductions,
  };
};

export interface StatementStatutoryBreakdown {
  applyDed: boolean;
  applyVat: boolean;
  contractIncludesVat: boolean;
  deductionsOnFeeOnly?: boolean;
  insPct: number;
  perfPct: number;
  taxPct: number;
  advPct: number;
  vatPct: number;
  totalDedPct: number;
  advanceCap: number;
  remainingAdvanceBalance: number;
  isAdvanceFullyRecovered: boolean;
  materialsOnSitePrevious: number;
  materialsOnSitePeriod: number;
  materialsOnSiteCumulative: number;
  customDeductionsPrevious: number;
  customAdditionsPrevious: number;
  customDeductionsPeriod: number;
  customAdditionsPeriod: number;
  customDeductionsCumulative: number;
  customAdditionsCumulative: number;
  prevInsurance: number;
  prevPerformance: number;
  prevTax: number;
  prevAdvance: number;
  prevTotalDeductions: number;
  prevVat: number;
  prevNetPayable: number;
  periodInsurance: number;
  periodPerformance: number;
  periodTax: number;
  periodAdvance: number;
  periodTotalDeductions: number;
  periodVat: number;
  periodNetPayable: number;
  cumInsurance: number;
  cumPerformance: number;
  cumTax: number;
  cumAdvance: number;
  cumTotalDeductions: number;
  cumVat: number;
  cumNetPayable: number;
}

/**
 * Computes pro-rata fixed monthly management fee for COST_PLUS contracts configured with
 * feeModel === 'FIXED_FEE_PLUS_PERCENT', aligned across TechnicalOffice, snapshot freezing, and official reports.
 */
export const computeCostPlusFixedMonthlyFeeForStatement = (
  project: Project | null | undefined,
  statement: any,
  hasActivity: boolean,
): number => {
  if (!project || project.contractType !== 'COST_PLUS') return 0;
  const cpTerms: any = (project as any).costPlusTerms || {};
  if (cpTerms.feeModel !== 'FIXED_FEE_PLUS_PERCENT') return 0;
  const monthlyFee = Math.max(0, Number(cpTerms.fixedMonthlyFeeAmount || 0));
  if (monthlyFee <= 0) return 0;

  const startDay = parseShamsiToUtcDay(
    statement?.startDate || statement?.periodStartDate || statement?.periodStart,
  );
  const endDay = parseShamsiToUtcDay(
    statement?.endDate || statement?.periodEndDate || statement?.periodEnd,
  );
  if (startDay !== null && endDay !== null) {
    const days = endDay - startDay;
    if (Number.isFinite(days) && days > 0) {
      return Math.round(monthlyFee * Math.min(60, days / 30));
    }
  }
  return hasActivity ? Math.round(monthlyFee) : 0;
};

/**
 * Single Source of Truth for Statement statutory deductions (Publication 4311 Articles 35/36/37),
 * Article 37 Materials on Site, contractual/ad-hoc deductions & additions (Article 50 / QC NCR / on-account),
 * contract-driven VAT (includeVat + vatPercent), 3% default withholding tax,
 * Cost-Plus deductionsOnFeeOnly rule, and capped advance payment recovery.
 */
export const computeStatementStatutoryBreakdown = (params: {
  project?: Project | null;
  previousGross: number;
  cumulativeGross: number;
  previousManagementFee?: number;
  cumulativeManagementFee?: number;
  statementType?: Statement['statementType'] | string;
  applyStatutoryDeductions?: boolean;
  applyVat?: boolean;
  applyVatToMaterialsOnSite?: boolean;
  applyStatutoryToMaterialsOnSite?: boolean;
  previousMaterialsOnSite?: number;
  cumulativeMaterialsOnSite?: number;
  previousCustomDeductions?: number;
  previousCustomAdditions?: number;
  periodCustomDeductions?: number;
  periodCustomAdditions?: number;
}): StatementStatutoryBreakdown => {
  const { project, previousGross, cumulativeGross } = params;

  const materialsOnSitePrevious = Math.round(Number(params.previousMaterialsOnSite || 0));
  const materialsOnSiteCumulative = Math.round(Number(params.cumulativeMaterialsOnSite || 0));
  const materialsOnSitePeriod = materialsOnSiteCumulative - materialsOnSitePrevious;

  const customDeductionsPrevious = Math.round(Number(params.previousCustomDeductions || 0));
  const customAdditionsPrevious = Math.round(Number(params.previousCustomAdditions || 0));
  const customDeductionsPeriod = Math.round(Number(params.periodCustomDeductions || 0));
  const customAdditionsPeriod = Math.round(Number(params.periodCustomAdditions || 0));
  const customDeductionsCumulative = customDeductionsPrevious + customDeductionsPeriod;
  const customAdditionsCumulative = customAdditionsPrevious + customAdditionsPeriod;

  // Article 37: Materials on site net balance adds to gross billable work base;
  // contract-level toggles allow excluding Materials on Site from VAT and/or statutory deduction base when stipulated.
  const includeMosInStatutory =
    params.applyStatutoryToMaterialsOnSite !== undefined
      ? params.applyStatutoryToMaterialsOnSite
      : project?.unitPriceTerms?.applyStatutoryToMaterialsOnSite !== false;
  const includeMosInVat =
    params.applyVatToMaterialsOnSite !== undefined
      ? params.applyVatToMaterialsOnSite
      : project?.unitPriceTerms?.applyVatToMaterialsOnSite !== false;

  const effectivePreviousGross = previousGross + materialsOnSitePrevious;
  const effectiveCumulativeGross = cumulativeGross + materialsOnSiteCumulative;

  const isCostPlusContract =
    String(project?.contractType || '').trim().toUpperCase() === 'COST_PLUS';
  const deductionsOnFeeOnly = Boolean(
    isCostPlusContract && (project as any)?.costPlusTerms?.deductionsOnFeeOnly,
  );

  let prevStatutoryBase =
    previousGross + (includeMosInStatutory ? materialsOnSitePrevious : 0);
  let cumStatutoryBase =
    cumulativeGross + (includeMosInStatutory ? materialsOnSiteCumulative : 0);
  let prevVatBase = previousGross + (includeMosInVat ? materialsOnSitePrevious : 0);
  let cumVatBase = cumulativeGross + (includeMosInVat ? materialsOnSiteCumulative : 0);

  if (deductionsOnFeeOnly) {
    const fallbackFeePct = Math.max(
      0,
      Number(
        (project as any)?.costPlusTerms?.baseManagementFeePercent ??
          (project as any)?.costPlusTerms?.managementFeePercent ??
          0,
      ),
    );
    const prevFeeBase =
      params.previousManagementFee !== undefined && Number.isFinite(Number(params.previousManagementFee))
        ? Math.round(Number(params.previousManagementFee))
        : fallbackFeePct > 0
          ? Math.round((previousGross * fallbackFeePct) / (100 + fallbackFeePct))
          : 0;
    const cumFeeBase =
      params.cumulativeManagementFee !== undefined && Number.isFinite(Number(params.cumulativeManagementFee))
        ? Math.round(Number(params.cumulativeManagementFee))
        : fallbackFeePct > 0
          ? Math.round((cumulativeGross * fallbackFeePct) / (100 + fallbackFeePct))
          : 0;

    prevStatutoryBase = prevFeeBase;
    cumStatutoryBase = cumFeeBase;
    prevVatBase = prevFeeBase;
    cumVatBase = cumFeeBase;
  }

  const applyDed = params.applyStatutoryDeductions !== false;
  const contractIncludesVat = project?.includeVat !== false;
  const applyVat = applyDed && params.applyVat !== false && contractIncludesVat;

  const insPct = applyDed ? Number(project?.insurancePercent ?? 5) : 0;
  const perfPct = applyDed ? Number(project?.goodPerformanceRetentionPercent ?? 10) : 0;
  const taxPct = applyDed
    ? project?.isTaxExempt
      ? 0
      : Number(project?.taxPercent ?? DEFAULT_CONTRACT_TAX_PERCENT)
    : 0;
  const advPct = applyDed ? resolveProjectAdvanceDeductionPercent(project) : 0;
  const vatPct = applyVat ? Number(project?.vatPercent ?? DEFAULT_CONTRACT_VAT_PERCENT) : 0;
  const totalDedPct = insPct + perfPct + taxPct + advPct;

  const advanceCap = resolveProjectAdvancePaymentCap(project);
  const rawPrevAdv = Math.round((prevStatutoryBase * advPct) / 100);
  const rawCumAdv = Math.round((cumStatutoryBase * advPct) / 100);

  let prevAdvance = rawPrevAdv;
  let cumAdvance = rawCumAdv;
  if (advanceCap > 0 && advPct > 0) {
    prevAdvance = Math.max(0, Math.min(rawPrevAdv, advanceCap));
    cumAdvance = Math.max(0, Math.min(rawCumAdv, advanceCap));
  }
  // Article 40 (GCC 4311): Final statement must settle 100% of any unrecovered advance payment balance
  const normStmtType = String(params.statementType || '').trim().toUpperCase();
  if (normStmtType === 'FINAL' && advanceCap > 0 && applyDed) {
    cumAdvance = advanceCap;
  }

  const periodAdvance = cumAdvance - prevAdvance;
  const remainingAdvanceBalance =
    advanceCap > 0 ? Math.max(0, advanceCap - cumAdvance) : 0;
  const isAdvanceFullyRecovered = advanceCap > 0 && cumAdvance >= advanceCap;

  const prevInsurance = Math.round((prevStatutoryBase * insPct) / 100);
  const prevPerformance = Math.round((prevStatutoryBase * perfPct) / 100);
  const prevTax = Math.round((prevStatutoryBase * taxPct) / 100);
  const prevTotalDeductions =
    prevInsurance + prevPerformance + prevTax + prevAdvance;
  const prevVat = Math.round((prevVatBase * vatPct) / 100);
  const prevNetPayable =
    effectivePreviousGross -
    prevTotalDeductions +
    prevVat -
    customDeductionsPrevious +
    customAdditionsPrevious;

  const cumInsurance = Math.round((cumStatutoryBase * insPct) / 100);
  const cumPerformance = Math.round((cumStatutoryBase * perfPct) / 100);
  const cumTax = Math.round((cumStatutoryBase * taxPct) / 100);
  const cumTotalDeductions =
    cumInsurance + cumPerformance + cumTax + cumAdvance;
  const cumVat = Math.round((cumVatBase * vatPct) / 100);
  const cumNetPayable =
    effectiveCumulativeGross -
    cumTotalDeductions +
    cumVat -
    customDeductionsCumulative +
    customAdditionsCumulative;

  // Differential period statutory rounding guarantees exact additive reconciliation: prev + period === cumulative (zero ±1 Rial drift)
  const periodInsurance = cumInsurance - prevInsurance;
  const periodPerformance = cumPerformance - prevPerformance;
  const periodTax = cumTax - prevTax;
  const periodTotalDeductions =
    periodInsurance + periodPerformance + periodTax + periodAdvance;
  const periodVat = cumVat - prevVat;
  const periodNetPayable = cumNetPayable - prevNetPayable;

  return {
    applyDed,
    applyVat,
    contractIncludesVat,
    deductionsOnFeeOnly,
    insPct,
    perfPct,
    taxPct,
    advPct,
    vatPct,
    totalDedPct,
    advanceCap,
    remainingAdvanceBalance,
    isAdvanceFullyRecovered,
    materialsOnSitePrevious,
    materialsOnSitePeriod,
    materialsOnSiteCumulative,
    customDeductionsPrevious,
    customAdditionsPrevious,
    customDeductionsPeriod,
    customAdditionsPeriod,
    customDeductionsCumulative,
    customAdditionsCumulative,
    prevInsurance,
    prevPerformance,
    prevTax,
    prevAdvance,
    prevTotalDeductions,
    prevVat,
    prevNetPayable,
    periodInsurance,
    periodPerformance,
    periodTax,
    periodAdvance,
    periodTotalDeductions,
    periodVat,
    periodNetPayable,
    cumInsurance,
    cumPerformance,
    cumTax,
    cumAdvance,
    cumTotalDeductions,
    cumVat,
    cumNetPayable,
  };
};

export interface StatementValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export const validateStatementBeforeSave = (params: {
  form: Partial<Statement>;
  editingId: string | null;
  project?: Project | null;
  projectId: string;
  statements: Statement[];
  finalReadiness?: FinalStatementReadinessResult | null;
}): StatementValidationResult => {
  const { form, editingId, project, projectId, statements, finalReadiness } = params;
  const errors: string[] = [];
  const warnings: string[] = [];

  const targetPid = String(projectId || '').trim();
  const activeProjectStmts = statements.filter(
    (s) =>
      String(s.projectId || '').trim() === targetPid &&
      s.id !== editingId &&
      isStatementActiveInChain(s),
  );

  const trimmedNum = String(form.number || '').trim();
  if (!trimmedNum) {
    errors.push('وارد کردن شماره صورت‌وضعیت الزامی است.');
  } else {
    const normNum = normalizeMinuteDigits(trimmedNum);
    const duplicate = activeProjectStmts.find(
      (s) => normalizeMinuteDigits(String(s.number || '').trim()) === normNum,
    );
    if (duplicate) {
      errors.push(
        `شماره صورت‌وضعیت «${trimmedNum}» تکراری است و قبلاً در این پروژه ثبت شده است.`,
      );
    }
  }

  const startNorm = normalizeShamsiDateForCompare(form.startDate);
  const endNorm = normalizeShamsiDateForCompare(form.endDate);
  if (!startNorm || !endNorm) {
    errors.push('وارد کردن تاریخ شروع و پایان دوره کارکرد الزامی است.');
  } else if (startNorm > endNorm) {
    errors.push('تاریخ شروع دوره نمی‌تواند بزرگ‌تر از تاریخ پایان دوره باشد.');
  }

  const stmtType = String(form.statementType || 'INTERIM').trim().toUpperCase();
  const existingFinal = activeProjectStmts.find(
    (s) => String(s.statementType || '').trim().toUpperCase() === 'FINAL',
  );
  if (stmtType === 'FINAL' && existingFinal) {
    errors.push(
      `برای این قرارداد قبلاً صورت‌وضعیت قطعی (شماره ${existingFinal.number}) ثبت شده است و امکان ثبت صورت‌وضعیت قطعی تکراری وجود ندارد.`,
    );
  }
  if (
    stmtType !== 'FINAL' &&
    stmtType !== 'FINAL_SUPPLEMENT' &&
    existingFinal &&
    isStatementEmployerApproved(existingFinal)
  ) {
    errors.push(
      `صورت‌وضعیت قطعی پیمان (شماره ${existingFinal.number}) تایید نهایی شده است و صدور صورت‌وضعیت موقت یا ماقبل قطعی جدید مجاز نیست (تنها «متمم قطعی» مجاز است).`,
    );
  }
  if (stmtType === 'FINAL_SUPPLEMENT' && (!existingFinal || !isStatementEmployerApproved(existingFinal))) {
    errors.push(
      'صدور «متمم صورت‌وضعیت قطعی» تنها پس از تایید نهایی صورت‌وضعیت قطعی پیمان مجاز است.',
    );
  }

  // Sequential billing integrity (Article 37): block creating a newer statement while prior active statement is unapproved
  const candidateForSort: Partial<Statement> = {
    ...form,
    id: editingId || '__new__',
    number: trimmedNum,
  };
  const priorActiveStmts = activeProjectStmts
    .filter((s) => compareStatementsSequence(s, candidateForSort) < 0)
    .sort(compareStatementsSequence);

  if (!editingId) {
    const unapprovedPrior = priorActiveStmts.find(
      (s) => !isStatementEmployerApproved(s),
    );
    if (unapprovedPrior) {
      errors.push(
        `امکان ثبت صورت‌وضعیت جدید تا زمان تایید نهایی صورت‌وضعیت قبلی (شماره ${unapprovedPrior.number}) وجود ندارد.`,
      );
    }
  }

  // Period continuity & overlap validation against immediately preceding active statement (Circular 100/6405)
  const immediatePrevStmt =
    priorActiveStmts.length > 0 ? priorActiveStmts[priorActiveStmts.length - 1] : undefined;
  if (immediatePrevStmt && startNorm && endNorm && stmtType !== 'FINAL_SUPPLEMENT') {
    const prevEndNorm = normalizeShamsiDateForCompare(immediatePrevStmt.endDate);
    if (prevEndNorm) {
      if (startNorm < prevEndNorm) {
        errors.push(
          `تاریخ شروع دوره (${form.startDate}) با تاریخ پایان صورت‌وضعیت قبلی (شماره ${immediatePrevStmt.number} تا ${immediatePrevStmt.endDate}) هم‌پوشانی دارد.`,
        );
      } else if (startNorm === prevEndNorm) {
        warnings.push(
          `تاریخ شروع این دوره دقیقاً برابر با تاریخ پایان صورت‌وضعیت قبلی (شماره ${immediatePrevStmt.number}) است؛ معمولاً دوره جدید از روز بعد آغاز می‌شود.`,
        );
      } else {
        const prevEndMs = parseFlexibleDateToMs(immediatePrevStmt.endDate);
        const currStartMs = parseFlexibleDateToMs(form.startDate);
        if (prevEndMs !== null && currStartMs !== null) {
          const gapDays = Math.round((currStartMs - prevEndMs) / (24 * 60 * 60 * 1000)) - 1;
          if (gapDays > 1) {
            warnings.push(
              `فاصله ${gapDays.toLocaleString('fa-IR')} روزه بین پایان صورت‌وضعیت قبلی (${immediatePrevStmt.endDate}) و شروع دوره جدید (${form.startDate}) وجود دارد؛ این گسستگی می‌تواند بر توزین شاخص تعدیل (بخشنامه ۱۰۰/۶۴۰۵) اثر بگذارد.`,
            );
          }
        }
      }
    }
  }

  const selectedIds = Array.isArray(form.selectedMinuteIds)
    ? form.selectedMinuteIds.filter(Boolean)
    : [];
  const priorMinuteIds = new Set<string>(
    priorActiveStmts.flatMap((s) => s.selectedMinuteIds || []),
  );
  if (stmtType === 'INTERIM' && selectedIds.length === 0) {
    errors.push(
      'برای ثبت صورت‌وضعیت موقت باید حداقل یک صورت‌جلسه کارکرد تاییدشده انتخاب نمایید.',
    );
  } else if (selectedIds.length === 0 && priorMinuteIds.size === 0) {
    errors.push(
      'صورت‌وضعیت نمی‌تواند فاقد هرگونه صورت‌جلسه کارکرد (دوره جاری یا دوره‌های قبل) باشد.',
    );
  }

  // Article 40 Final Statement Blocker Gate
  if (stmtType === 'FINAL' && finalReadiness?.hasBlockers) {
    for (const chk of finalReadiness.checks) {
      if (!chk.passed && chk.severity === 'BLOCKER') {
        errors.push(`مانع قانونی ماده ۴۰ (${chk.label}): ${chk.detail}`);
      }
    }
  }

  if (project?.startDate && project?.endDate && startNorm && endNorm) {
    const projStart = normalizeShamsiDateForCompare(project.startDate);
    const projEnd = normalizeShamsiDateForCompare(project.endDate);
    if ((projStart && startNorm < projStart) || (projEnd && endNorm > projEnd)) {
      warnings.push(
        'بازه زمانی صورت‌وضعیت خارج از بازه زمانی مصوب پیمان است.',
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
};

export const isBreakdownStyleContract = (project?: Project | null): boolean => {
  if (!project) return false;
  const cType = String(project.contractType || '').trim().toUpperCase();
  return (
    cType === 'CBS' ||
    cType === 'LUMP_SUM' ||
    cType === 'COST_PLUS' ||
    cType === 'ساختار شکست' ||
    cType === 'سرجمع' ||
    cType === 'WBS'
  );
};

export const extractNormalizedChapterCode = (itemCode?: string): string => {
  const cleaned = normalizeMinuteDigits(itemCode).replace(/\*/g, '').trim();
  if (!cleaned) return '';
  if (/[.\-/_]/.test(cleaned)) {
    const firstSeg = cleaned.split(/[.\-/_]+/)[0].replace(/\D/g, '');
    if (firstSeg) return firstSeg.padStart(2, '0').substring(0, 2);
  }
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (!digitsOnly) return '';
  if (digitsOnly.length === 5) return digitsOnly.padStart(6, '0').substring(0, 2);
  if (digitsOnly.length >= 2) return digitsOnly.substring(0, 2);
  return `0${digitsOnly}`;
};

export const normalizeChapterRef = (val?: string): string => {
  const digits = normalizeMinuteDigits(val).replace(/\D/g, '');
  if (!digits) return '';
  return digits.length === 1 ? `0${digits}` : digits.substring(0, 2);
};

const CIVIL_CHAPTER_TITLES: Record<string, string> = {
  '01': 'عملیات تخریب',
  '02': 'عملیات خاکی با دست',
  '03': 'عملیات خاکی با ماشین',
  '04': 'عملیات بنایی با سنگ',
  '05': 'قالب‌بندی و چوب‌بست',
  '06': 'کارهای فولادی با میلگرد',
  '07': 'بتن درجا',
  '08': 'کارهای بتنی و بلوک‌چینی',
  '09': 'کارهای فولادی سنگین',
  '10': 'سقف سبک و تیرچه بلوک',
  '11': 'آجرکاری و شفته‌ریزی',
  '12': 'بتن سبک و بتن مگر',
  '13': 'عایق‌کاری رطوبتی',
  '14': 'عایق‌کاری حرارتی و صوتی',
  '15': 'کارهای دست، ابزار و یراق',
  '16': 'کارهای فلزی سبک',
  '17': 'کارهای آلومینیومی',
  '18': 'کارهای چوبی',
  '19': 'کارهای پلاستیکی و پلیمری',
  '20': 'شیشه‌بری و نصب شیشه',
  '21': 'رنگ‌آمیزی',
  '22': 'کارهای آسفالتی',
  '23': 'درزگیری و بندکشی',
  '24': 'کاشی و سرامیک‌کاری',
  '25': 'موزاییک‌کاری',
  '26': 'سنگ‌کاری با سنگ پلاک',
  '27': 'کارهای سنگی با سنگ لاشه',
  '28': 'پوشش‌های دیواری و تزئینی',
  '29': 'کارهای محوطه‌سازی و راه‌سازی',
  '30': 'کارهای متفرقه',
};

const MECHANICAL_CHAPTER_TITLES: Record<string, string> = {
  '01': 'لوله‌کشی فولادی سیاه و گالوانیزه',
  '02': 'لوله‌کشی چدنی و فاضلابی',
  '03': 'لوله‌کشی پلیمری و پنج‌لایه',
  '04': 'شیرآلات و تجهیزات کنترلی',
  '05': 'عایق‌کاری حرارتی و برودتی لوله‌ها',
  '06': 'کانال‌کشی و تهویه مطبوع',
  '07': 'دیگ‌ها، مشعل‌ها و مبدل‌های حرارتی',
  '08': 'چیلر، برج خنک‌کننده و هواساز',
  '09': 'پمپ‌ها و بوسترپمپ‌ها',
  '10': 'منابع انبساط، ذخیره و سختی‌گیر',
  '11': 'دستگاه‌های حرارتی و برودتی (فن‌کوئل و رادیاتور)',
  '12': 'تجهیزات بهداشتی و اطفاء حریق',
  '13': 'سیستم‌های گازرسانی',
  '14': 'تجهیزات کنترل اتوماتیک و BMS مکانیکی',
};

const ELECTRICAL_CHAPTER_TITLES: Record<string, string> = {
  '01': 'لوله‌گذاری فولادی و PVC برق',
  '02': 'سینی، نردبان کابل و ترانکینگ',
  '03': 'سیم‌کشی و کابل‌کشی فشار ضعیف',
  '04': 'کابل‌کشی فشار متوسط و مفصل‌بندی',
  '05': 'کلید، پریز و متعلقات نصبی',
  '06': 'چراغ‌ها و سیستم روشنایی',
  '07': 'تابلوهای برق و کلیدهای حفاظتی',
  '08': 'سیستم اتصال زمین (ارتینگ) و صاعقه‌گیر',
  '09': 'سیستم‌های جریان ضعیف، اعلام حریق و تلفن',
  '10': 'ترانسفورماتور، دیزل‌ژنراتور و UPS',
  '11': 'آسانسور و پله‌برقی',
};

const ROAD_CHAPTER_TITLES: Record<string, string> = {
  '01': 'عملیات تخریب و پاکسازی مسیر',
  '02': 'عملیات خاکی و خاکبرداری',
  '03': 'عملیات خاکریزی و کوبیدن',
  '04': 'زیراساس (Sub-base)',
  '05': 'اساس (Base)',
  '06': 'عملیات قیرپاشی و آسفالت',
  '07': 'ابنیه فنی، پل‌ها و آبروها',
  '08': 'دیوارهای حائل و گابیون',
  '09': 'خط‌کشی، علائم و ایمنی راه',
  '10': 'عملیات تونل و حفاری',
};

const WATER_SEWAGE_CHAPTER_TITLES: Record<string, string> = {
  '01': 'عملیات خاکی و ترانشه‌برداری',
  '02': 'بسترسازی و خاکریزی اطراف لوله',
  '03': 'لوله‌گذاری خطوط انتقال و توزیع آب',
  '04': 'لوله‌گذاری شبکه جمع‌آوری فاضلاب',
  '05': 'آدم‌رو (منهول) و اتاقک‌های شیرآلات',
  '06': 'اتصالات، شیرآلات و متعلقات خطوط',
  '07': 'آزمایش هیدرواستاتیک و شستشو',
  '08': 'انشعابات و متعلقات خانگی',
};

/**
 * Resolves a human-readable Persian chapter title based on the discipline / price list
 * (preventing Civil/Abniyeh labels from being forced onto Mechanical, Electrical, Road, or Water chapters).
 */
export const resolveDisciplineChapterTitle = (
  chapterCode: string,
  options?: {
    priceListId?: string;
    priceListTitle?: string;
    project?: Project | null;
    sampleDescriptions?: string[];
  },
): string => {
  const padded = normalizeChapterRef(chapterCode) || String(chapterCode || '00').padStart(2, '0');
  const project = options?.project;
  const plId = String(options?.priceListId || '').trim();

  let plTitle = String(options?.priceListTitle || '').trim();
  if (!plTitle && project?.priceLists?.length) {
    const matchedPl =
      plId && plId !== 'default'
        ? project.priceLists.find((p: any) => String(p.id) === plId)
        : project.priceLists.length === 1
          ? project.priceLists[0]
          : undefined;
    if (matchedPl) {
      plTitle = String(matchedPl.title || '');
    }
  }

  // 1. Check custom chapter title defined on project coefficients first
  const coeffMatch = project?.coefficients?.chapterCoefficients?.find((cc: any) => {
    const sameChapter = normalizeChapterRef(cc?.chapterCode) === padded;
    if (!sameChapter) return false;
    if (plId && plId !== 'default' && cc?.priceListId) {
      return String(cc.priceListId) === plId;
    }
    return !cc?.priceListId;
  });
  if (coeffMatch && (coeffMatch as any).chapterTitle && String((coeffMatch as any).chapterTitle).trim()) {
    return String((coeffMatch as any).chapterTitle).trim();
  }

  const normPl = `${plTitle} ${plId}`.toLowerCase();
  if (normPl.includes('مکانیک') || normPl.includes('تاسیسات مکانیک') || normPl.includes('mech')) {
    return MECHANICAL_CHAPTER_TITLES[padded] || `فصل ${padded} (تاسیسات مکانیکی)`;
  }
  if (normPl.includes('برق') || normPl.includes('الکتریک') || normPl.includes('elec')) {
    return ELECTRICAL_CHAPTER_TITLES[padded] || `فصل ${padded} (تاسیسات برقی)`;
  }
  if (normPl.includes('راه') || normPl.includes('باند') || normPl.includes('آسفالت') || normPl.includes('road')) {
    return ROAD_CHAPTER_TITLES[padded] || `فصل ${padded} (راه و باند)`;
  }
  if (normPl.includes('آب') || normPl.includes('فاضلاب') || normPl.includes('انتقال') || normPl.includes('water')) {
    return WATER_SEWAGE_CHAPTER_TITLES[padded] || `فصل ${padded} (شبکه آب و فاضلاب)`;
  }

  const isExplicitCivil =
    !normPl.trim() ||
    normPl.includes('ابنیه') ||
    normPl.includes('ساختمان') ||
    normPl.includes('عمران') ||
    normPl.includes('civil') ||
    normPl.includes('default');

  if (isExplicitCivil) {
    if (options?.sampleDescriptions && options.sampleDescriptions.length > 0) {
      const combinedDesc = options.sampleDescriptions.join(' ').toLowerCase();
      const hasConcrete =
        combinedDesc.includes('بتن') ||
        combinedDesc.includes('درجا') ||
        combinedDesc.includes('بتن‌ریزی') ||
        combinedDesc.includes('بتن ریزی') ||
        combinedDesc.includes('عیار') ||
        combinedDesc.includes('مگر');
      const hasPrecastOrBlock =
        combinedDesc.includes('پیش ساخته') ||
        combinedDesc.includes('پیش‌ساخته') ||
        combinedDesc.includes('بلوک');

      if (padded === '07' || padded === '08' || padded === '10' || padded === '12') {
        if (hasConcrete && !hasPrecastOrBlock) return 'کارهای بتنی درجا';
        if (hasPrecastOrBlock) return 'بتن پیش‌ساخته و بلوک‌چینی';
      }
    }
    return CIVIL_CHAPTER_TITLES[padded] || `عملیات فصل ${padded}`;
  }

  return `فصل ${padded}${plTitle ? ` (${plTitle})` : ''}`;
};

/**
 * Single Source of Truth for contract multipliers across all 4 contract types,
 * STARRED/INVOICE items, composite (priceListId, chapterCode) chapter multipliers,
 * and unbudgeted base price list overrides.
 */
export const resolveContractItemMultipliers = (
  project: Project | null | undefined,
  itemCode: string,
  itemType: ItemType | string = 'NORMAL',
  independentCoefficient?: number,
  options?: {
    isUnbudgetedBasePriceListItem?: boolean;
    priceListId?: string;
    cbsNodeId?: string;
    cbsNodes?: any[];
  },
): MultiplierBreakdown => {
  const normType = String(itemType || 'NORMAL').trim().toUpperCase();
  const indCoef = Number(independentCoefficient);
  const safeIndCoef = Number.isFinite(indCoef) && indCoef > 0 ? indCoef : 1;

  if (!project) {
    if (normType === 'STARRED' || normType === 'INVOICE') {
      return { base: safeIndCoef, chapter: 1, total: safeIndCoef };
    }
    return { base: 1, chapter: 1, total: 1 };
  }

  const cType = String(project.contractType || 'FEHREST_BAHA').trim().toUpperCase();
  if (cType === 'CBS' || cType === 'LUMP_SUM' || cType === 'COST_PLUS') {
    const res = resolveBreakdownWorkMultiplier({
      project,
      itemCode,
      cbsNodeId: options?.cbsNodeId,
      cbsNodes: options?.cbsNodes,
      independentCoefficient,
      itemType: normType,
    });
    return { base: res.total, chapter: 1, total: res.total };
  }

  if (normType === 'STARRED' || normType === 'INVOICE') {
    return { base: safeIndCoef, chapter: 1, total: safeIndCoef };
  }

  // Optional custom contract coefficient for unbudgeted base price list items (FEHREST_BAHA)
  if (
    options?.isUnbudgetedBasePriceListItem &&
    project.unitPriceTerms?.applyContractCoefficientsToUnbudgetedBaseItems === false &&
    isUnbudgetedBasePriceListAllowed(project)
  ) {
    const customCoeff = Number(project.unitPriceTerms.customUnbudgetedBaseCoefficient || 1) || 1;
    return { base: customCoeff, chapter: 1, total: customCoeff };
  }

  if (!project.coefficients) {
    return { base: 1, chapter: 1, total: 1 };
  }

  const c = project.coefficients;
  let base =
    (Number(c.regional) || 1) *
    (Number(c.overhead) || 1) *
    (Number(c.contractor) || 1) *
    (Number(c.equipment) || 1) *
    (Number(c.others) || 1);

  if (Array.isArray(c.generalCoefficients)) {
    c.generalCoefficients.forEach((gc: any) => {
      const val = Number(gc?.value);
      if (Number.isFinite(val) && val > 0) {
        base *= val;
      }
    });
  }

  const chapterPart = extractNormalizedChapterCode(itemCode);
  const reqPlId = String(options?.priceListId || '').trim();
  const chapterList = Array.isArray(c.chapterCoefficients) ? c.chapterCoefficients : [];
  const matchesChapterCode = (cc: any) =>
    normalizeChapterRef(cc?.chapterCode) === chapterPart ||
    normalizeChapterRef(cc?.chapterTitle) === chapterPart;

  // Prefer exact composite (priceListId, chapterCode) match for multi-discipline contracts;
  // fall back to discipline-agnostic chapter coefficients (without priceListId) for backward compatibility.
  const chapterMatch =
    chapterPart && chapterList.length > 0
      ? (reqPlId && reqPlId !== 'default'
          ? chapterList.find(
              (cc: any) =>
                matchesChapterCode(cc) &&
                String(cc?.priceListId || '').trim() === reqPlId,
            )
          : undefined) ||
        chapterList.find(
          (cc: any) =>
            matchesChapterCode(cc) &&
            !String(cc?.priceListId || '').trim(),
        ) ||
        (!reqPlId || reqPlId === 'default'
          ? chapterList.find((cc: any) => matchesChapterCode(cc))
          : undefined)
      : undefined;

  const chapterCoeff =
    chapterMatch && Number.isFinite(Number(chapterMatch.multiplier)) && Number(chapterMatch.multiplier) > 0
      ? Number(chapterMatch.multiplier)
      : 1;

  return {
    base,
    chapter: chapterCoeff,
    total: base * chapterCoeff,
  };
};

/**
 * Checks whether a NORMAL metre row is absent from the project's BOQ estimate
 * while existing in one of the attached contract base price lists.
 */
export const isRowUnbudgetedBaseItemOnProject = (
  project: Project | null | undefined,
  projectId: string,
  estimates: EstimateItem[] = [],
  itemCode?: string,
  itemType: ItemType | string = 'NORMAL',
  priceListId?: string,
): boolean => {
  if (!project || isBreakdownStyleContract(project)) return false;
  if (String(itemType || 'NORMAL').trim().toUpperCase() !== 'NORMAL') return false;
  const normCode = normalizeBoqCode(itemCode);
  if (!normCode) return false;

  const matchedEst = findMatchingEstimateForMetre(estimates, projectId, itemCode, priceListId);
  if (matchedEst) return false;

  return Boolean(findMatchingBasePriceListItem(project, itemCode, priceListId));
};

/**
 * Single Source of Truth for effective unit price of a metre row:
 * 1) STARRED/INVOICE explicit row price (or approved variation price if available)
 * 2) Multi-discipline matched Estimate unitPrice
 * 3) Approved VariationOrder unitPrice (matching code + optional priceListId)
 * 4) Explicit row unitPrice (> 0)
 * 5) Attached contract base price list unitPrice
 */
export const resolveMetreEffectiveUnitPrice = (
  row: Partial<MetreRow>,
  ctx: UnifiedFinancialContext,
): number => {
  const { project, projectId, estimates = [], variations = [] } = ctx;
  const itemType = String(row.itemType || 'NORMAL').trim().toUpperCase();
  const normCode = normalizeBoqCode(row.itemCode);
  const rowPlId = String(row.priceListId || '').trim();

  // Check approved Variation Orders (latest approved takes precedence for new/revised rates)
  let approvedVariationPrice = 0;
  if (normCode && Array.isArray(variations) && variations.length > 0) {
    const projectVariations = variations.filter(
      (v) =>
        v &&
        String(v.projectId || '').trim() === String(projectId || '').trim() &&
        isVariationOrderApproved(v),
    );
    for (let i = projectVariations.length - 1; i >= 0; i--) {
      const vo = projectVariations[i];
      const voItems = Array.isArray(vo.items) ? vo.items : [];
      const exactPlMatch =
        rowPlId && rowPlId !== 'all'
          ? voItems.find(
              (it: any) =>
                normalizeBoqCode(it?.code) === normCode &&
                String(it?.priceListId || '').trim() === rowPlId &&
                Number(it?.unitPrice || 0) > 0,
            )
          : undefined;
      const codeMatch =
        exactPlMatch ||
        voItems.find(
          (it: any) => normalizeBoqCode(it?.code) === normCode && Number(it?.unitPrice || 0) > 0,
        );
      if (codeMatch && Number(codeMatch.unitPrice) > 0) {
        approvedVariationPrice = Number(codeMatch.unitPrice);
        break;
      }
    }
  }

  if (itemType === 'STARRED' || itemType === 'INVOICE') {
    if (approvedVariationPrice > 0) return approvedVariationPrice;
    const explicit = Number(row.unitPrice);
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
  }

  const matchedEst = findMatchingEstimateForMetre(estimates, projectId, row.itemCode, row.priceListId);
  if (matchedEst && Number.isFinite(Number(matchedEst.unitPrice)) && Number(matchedEst.unitPrice) > 0) {
    return Number(matchedEst.unitPrice);
  }

  if (approvedVariationPrice > 0) {
    return approvedVariationPrice;
  }

  const explicit = Number(row.unitPrice);
  if (Number.isFinite(explicit) && explicit > 0) {
    return explicit;
  }

  const matchedBase = findMatchingBasePriceListItem(project || undefined, row.itemCode, row.priceListId);
  if (matchedBase && Number.isFinite(matchedBase.unitPrice) && matchedBase.unitPrice > 0) {
    return matchedBase.unitPrice;
  }

  return 0;
};

/**
 * Resolves authoritative quantity for a metre row (Employer -> Consultant -> Contractor -> partialTotal).
 */
export const resolveAuthoritativeMetreQuantity = (
  row: Partial<MetreRow>,
  mode: 'ACTIVE' | 'EMPLOYER_FINAL' = 'ACTIVE',
): number => {
  if (mode === 'EMPLOYER_FINAL') {
    const cQty = row.contractorTotal !== undefined ? Number(row.contractorTotal) : Number(row.partialTotal || 0);
    const consQty = row.consultantTotal !== undefined ? Number(row.consultantTotal) : cQty;
    const empQty = row.employerTotal !== undefined ? Number(row.employerTotal) : consQty;
    return Number.isFinite(empQty) ? empQty : 0;
  }
  const active = Number(row.partialTotal ?? 0);
  return Number.isFinite(active) ? active : 0;
};

/**
 * Unified row-level financial evaluator shared by Technical Office, AdjustmentTab, Dashboard, and EVM.
 */
export const evaluateMetreRowFinancials = (
  row: Partial<MetreRow>,
  ctx: UnifiedFinancialContext,
  options?: { quantityMode?: 'ACTIVE' | 'EMPLOYER_FINAL'; overrideUnitPrice?: number },
): MetreFinancialEvaluation => {
  const { project, projectId, estimates = [], variations = [] } = ctx;
  const isUnbudgetedBaseItem = isRowUnbudgetedBaseItemOnProject(
    project,
    projectId,
    estimates,
    row.itemCode,
    row.itemType,
    row.priceListId,
  );

  const unitPrice =
    options?.overrideUnitPrice !== undefined && Number.isFinite(options.overrideUnitPrice)
      ? options.overrideUnitPrice
      : resolveMetreEffectiveUnitPrice(row, ctx);

  const multiplierBreakdown = resolveContractItemMultipliers(
    project,
    row.itemCode || '',
    row.itemType || 'NORMAL',
    row.independentCoefficient,
    {
      isUnbudgetedBasePriceListItem: isUnbudgetedBaseItem,
      priceListId: row.priceListId,
    },
  );

  const effectiveQty = resolveAuthoritativeMetreQuantity(row, options?.quantityMode || 'ACTIVE');
  const rawAmount = effectiveQty * unitPrice;
  const withCoeffAmount = rawAmount * multiplierBreakdown.total;

  const shouldHoldUnapproved =
    !isBreakdownStyleContract(project) &&
    isBlockUnapprovedNewPricesInStatementsEnabled(project || undefined);

  const isHeldForUnapprovedNewPrice =
    shouldHoldUnapproved &&
    isMetreRowUnapprovedNewPrice({
      row,
      estimates,
      variations,
      project: project || undefined,
      projectId,
    });

  return {
    unitPrice,
    multiplier: multiplierBreakdown.total,
    multiplierBreakdown,
    effectiveQty,
    rawAmount,
    withCoeffAmount,
    isUnbudgetedBaseItem,
    isHeldForUnapprovedNewPrice,
    payableRawAmount: isHeldForUnapprovedNewPrice ? 0 : rawAmount,
    payableWithCoeffAmount: isHeldForUnapprovedNewPrice ? 0 : withCoeffAmount,
  };
};

const parseStatementSeq = (val: unknown): number => {
  const digits = normalizeMinuteDigits(val).replace(/[^0-9]/g, '');
  return parseInt(digits, 10) || 0;
};

/**
 * Computes authoritative cumulative payable financial spend for a standard/unit-price project
 * using the exact same rules as Technical Office Statements (filtering archived docs,
 * prioritizing employer-approved statements -> active statements -> active non-archived metres,
 * and holding unapproved new-price rows when enabled on the contract).
 */
export const computeProjectApprovedStatementSpend = (params: {
  project?: Project | null;
  projectId: string;
  statements?: Statement[];
  minutes?: ProjectMinute[];
  metres?: MetreRow[];
  estimates?: EstimateItem[];
  variations?: VariationOrder[];
  approvedOnly?: boolean;
}): {
  payableTotal: number;
  grossTotal: number;
  heldNewPriceTotal: number;
  source: 'APPROVED_STATEMENTS' | 'ACTIVE_STATEMENTS' | 'ACTIVE_METRES' | 'NONE';
  statementCount: number;
} => {
  const {
    project,
    projectId,
    statements = [],
    minutes = [],
    metres = [],
    estimates = [],
    variations = [],
    approvedOnly = false,
  } = params;

  const targetPid = String(projectId || '').trim();
  const activeStatements = statements.filter((s: any) => {
    if (!s || isDocumentArchived(s) || s.isSuperseded === true) return false;
    if (String(s.projectId || '').trim() !== targetPid) return false;
    const st = String(s.status || '').trim().toUpperCase();
    return st !== WorkflowStatus.REJECTED && st !== 'REJECTED';
  });

  const approvedStatements = activeStatements.filter((s) => isStatementEmployerApproved(s));
  const nonDraftStatements = activeStatements.filter((s: any) => {
    const st = String(s.status || '').trim().toUpperCase();
    return st !== WorkflowStatus.DRAFT && st !== 'DRAFT';
  });

  const chosenStatements =
    approvedStatements.length > 0
      ? approvedStatements
      : approvedOnly
        ? []
        : nonDraftStatements.length > 0
          ? nonDraftStatements
          : activeStatements;

  const activeMinuteIds = new Set(
    minutes
      .filter(
        (m: any) =>
          m &&
          !isDocumentArchived(m) &&
          m.isSuperseded !== true &&
          String(m.projectId || '').trim() === targetPid,
      )
      .map((m) => String(m.id)),
  );

  const activeMetres = metres.filter(
    (m: any) => m && !isDocumentArchived(m) && String(m.projectId || '').trim() === targetPid,
  );

  const ctx: UnifiedFinancialContext = { project, projectId: targetPid, estimates, variations };

  const sumMinuteIds = (minuteIds: Set<string>) => {
    let payableTotal = 0;
    let grossTotal = 0;
    let heldNewPriceTotal = 0;
    for (const m of activeMetres) {
      if (!m.minuteId || !minuteIds.has(String(m.minuteId))) continue;
      const evalRes = evaluateMetreRowFinancials(m, ctx, { quantityMode: 'ACTIVE' });
      grossTotal += evalRes.withCoeffAmount;
      payableTotal += evalRes.payableWithCoeffAmount;
      if (evalRes.isHeldForUnapprovedNewPrice) {
        heldNewPriceTotal += evalRes.withCoeffAmount;
      }
    }
    return {
      payableTotal: Math.round(payableTotal),
      grossTotal: Math.round(grossTotal),
      heldNewPriceTotal: Math.round(heldNewPriceTotal),
    };
  };

  if (chosenStatements.length > 0) {
    // Union all selectedMinuteIds up to the latest chosen statement (cumulative billing model)
    const sorted = [...chosenStatements].sort(compareStatementsSequence);
    const latestChosen = sorted[sorted.length - 1] as Statement | undefined;

    // Honor immutable financialSnapshot on employer-approved frozen statements so historical EVM/Dashboard never shifts retroactively
    if (latestChosen?.financialSnapshot && Number.isFinite(latestChosen.financialSnapshot.cumulativeGross)) {
      const snapGross = Math.round(
        latestChosen.financialSnapshot.cumulativeGross +
          (latestChosen.financialSnapshot.materialsOnSiteCumulative || 0),
      );
      return {
        payableTotal: snapGross,
        grossTotal: snapGross,
        heldNewPriceTotal: 0,
        source: approvedStatements.length > 0 ? 'APPROVED_STATEMENTS' : 'ACTIVE_STATEMENTS',
        statementCount: chosenStatements.length,
      };
    }

    const cumulativeMinuteIds = new Set<string>();
    sorted.forEach((s: any) => {
      if (Array.isArray(s.selectedMinuteIds)) {
        s.selectedMinuteIds.forEach((mid: any) => {
          const idStr = String(mid || '').trim();
          if (idStr && (activeMinuteIds.size === 0 || activeMinuteIds.has(idStr))) {
            cumulativeMinuteIds.add(idStr);
          }
        });
      }
    });

    const sums = sumMinuteIds(cumulativeMinuteIds);
    return {
      ...sums,
      source: approvedStatements.length > 0 ? 'APPROVED_STATEMENTS' : 'ACTIVE_STATEMENTS',
      statementCount: chosenStatements.length,
    };
  }

  if (approvedOnly) {
    return {
      payableTotal: 0,
      grossTotal: 0,
      heldNewPriceTotal: 0,
      source: 'NONE',
      statementCount: 0,
    };
  }

  // Fallback when no statements exist yet: sum active non-archived metres of non-archived minutes (still honoring payment hold)
  let payableTotal = 0;
  let grossTotal = 0;
  let heldNewPriceTotal = 0;
  for (const m of activeMetres) {
    if (m.minuteId && activeMinuteIds.size > 0 && !activeMinuteIds.has(String(m.minuteId))) {
      continue;
    }
    const evalRes = evaluateMetreRowFinancials(m, ctx, { quantityMode: 'ACTIVE' });
    grossTotal += evalRes.withCoeffAmount;
    payableTotal += evalRes.payableWithCoeffAmount;
    if (evalRes.isHeldForUnapprovedNewPrice) {
      heldNewPriceTotal += evalRes.withCoeffAmount;
    }
  }

  return {
    payableTotal: Math.round(payableTotal),
    grossTotal: Math.round(grossTotal),
    heldNewPriceTotal: Math.round(heldNewPriceTotal),
    source: activeMetres.length > 0 ? 'ACTIVE_METRES' : 'NONE',
    statementCount: 0,
  };
};

// =====================================================================
// Article 37 / Circular 5090 Payment & Cash-Flow Tracking Helpers
// =====================================================================

const parseFlexibleDateToMs = (raw?: string | null): number | null => {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = normalizeMinuteDigits(raw).trim();
  if (!trimmed) return null;

  // Match Shamsi YYYY/MM/DD or YYYY-MM-DD (year between 1300 and 1550)
  const shamsiMatch = trimmed.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (shamsiMatch) {
    const jy = parseInt(shamsiMatch[1], 10);
    const jm = parseInt(shamsiMatch[2], 10);
    const jd = parseInt(shamsiMatch[3], 10);
    if (jy >= 1300 && jy <= 1550 && jm >= 1 && jm <= 12 && jd >= 1 && jd <= 31) {
      try {
        const g = toGregorian(jy, jm, jd);
        return new Date(g.gy, g.gm - 1, g.gd).getTime();
      } catch {
        return null;
      }
    }
  }

  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

export interface StatementPaymentSummary {
  paidAmount: number;
  remainingPayable: number;
  paymentStatus: StatementPaymentStatus;
  paymentProgressPct: number;
  paymentCount: number;
  lastPaymentDate?: string;
  referenceDateMs: number | null;
  statutoryWindowDays: number;
  elapsedDaysSinceApproval: number;
  overdueDays: number;
  isOverdue5090: boolean;
}

/**
 * Computes payment disbursement progress and Article 37 / Circular 5090 overdue days.
 * Under Article 37 GCC, Employer payment window is 20 calendar days from statement submission/approval.
 */
export const computeStatementPaymentSummary = (
  stmt: Partial<Statement> | null | undefined,
  periodNetPayable: number,
  nowMs: number = Date.now(),
  statutoryWindowDays: number = 20,
): StatementPaymentSummary => {
  const safeNet = Math.max(0, Math.round(Number(periodNetPayable || 0)));
  const records = Array.isArray(stmt?.paymentRecords) ? stmt!.paymentRecords : [];
  const recordsSum = records.reduce(
    (sum, r) => sum + Math.max(0, Math.round(Number(r?.amount || 0))),
    0,
  );
  const paidAmount =
    records.length > 0
      ? recordsSum
      : Math.max(0, Math.round(Number(stmt?.paidAmount || 0)));

  const remainingPayable = Math.max(0, safeNet - paidAmount);
  const paymentStatus: StatementPaymentStatus =
    safeNet <= 0
      ? 'PAID'
      : paidAmount >= safeNet
        ? 'PAID'
        : paidAmount > 0
          ? 'PARTIAL'
          : 'UNPAID';

  const paymentProgressPct =
    safeNet > 0 ? Math.min(100, (paidAmount / safeNet) * 100) : 100;

  const lastPaymentDate =
    records.length > 0
      ? records[records.length - 1]?.date || stmt?.lastPaymentDate
      : stmt?.lastPaymentDate;

  // Determine statutory due anchor: explicit paymentDueDate, else financialSnapshot.frozenAt, else last workflow approval event, else statement date
  let referenceDateMs: number | null = null;
  let overdueDays = 0;
  let elapsedDaysSinceApproval = 0;

  const isEmployerApproved = stmt ? isStatementEmployerApproved(stmt) : false;

  if (isEmployerApproved && remainingPayable > 0) {
    const dueMs = parseFlexibleDateToMs(stmt?.paymentDueDate);
    if (dueMs !== null) {
      referenceDateMs = dueMs;
      overdueDays = Math.max(0, Math.floor((nowMs - dueMs) / 86400000));
      elapsedDaysSinceApproval = overdueDays + statutoryWindowDays;
    } else {
      const approvalAnchorMs =
        parseFlexibleDateToMs(stmt?.financialSnapshot?.frozenAt) ??
        (() => {
          const hist = Array.isArray(stmt?.workflowHistory) ? stmt!.workflowHistory : [];
          for (let i = hist.length - 1; i >= 0; i--) {
            const act = String((hist[i] as any)?.action || '').toUpperCase();
            if (act === 'APPROVE' || act === 'FINAL_APPROVE') {
              const t = parseFlexibleDateToMs((hist[i] as any)?.timestamp);
              if (t !== null) return t;
            }
          }
          return null;
        })() ??
        parseFlexibleDateToMs(stmt?.date || stmt?.endDate);

      if (approvalAnchorMs !== null) {
        referenceDateMs = approvalAnchorMs;
        elapsedDaysSinceApproval = Math.max(
          0,
          Math.floor((nowMs - approvalAnchorMs) / 86400000),
        );
        overdueDays = Math.max(0, elapsedDaysSinceApproval - statutoryWindowDays);
      }
    }
  }

  return {
    paidAmount,
    remainingPayable,
    paymentStatus,
    paymentProgressPct,
    paymentCount: records.length,
    lastPaymentDate,
    referenceDateMs,
    statutoryWindowDays,
    elapsedDaysSinceApproval,
    overdueDays,
    isOverdue5090: isEmployerApproved && remainingPayable > 0 && overdueDays > 0,
  };
};

// =====================================================================
// Article 40 Final Statement Readiness Audit (چک‌لیست آمادگی صورت‌وضعیت قطعی)
// =====================================================================

export interface FinalStatementReadinessCheck {
  id: string;
  label: string;
  passed: boolean;
  severity: 'BLOCKER' | 'WARNING';
  detail: string;
}

export interface FinalStatementReadinessResult {
  checks: FinalStatementReadinessCheck[];
  passedCount: number;
  totalCount: number;
  hasBlockers: boolean;
  readyPercent: number;
}

export const evaluateFinalStatementReadiness = (params: {
  unbilledApprovedMinutesCount: number;
  pendingVariationsCount: number;
  openQcNcrCount: number;
  openQcHoldPointCount: number;
  remainingAdvanceBalance: number;
  materialsOnSiteCumulative: number;
  openHsePenaltyCount: number;
}): FinalStatementReadinessResult => {
  const {
    unbilledApprovedMinutesCount,
    pendingVariationsCount,
    openQcNcrCount,
    openQcHoldPointCount,
    remainingAdvanceBalance,
    materialsOnSiteCumulative,
    openHsePenaltyCount,
  } = params;

  const checks: FinalStatementReadinessCheck[] = [
    {
      id: 'UNBILLED_MINUTES',
      label: 'منظور شدن کلیه صورت‌جلسات مصوب کارکرد در زنجیره صورت‌وضعیت',
      passed: unbilledApprovedMinutesCount === 0,
      severity: 'WARNING',
      detail:
        unbilledApprovedMinutesCount === 0
          ? 'تمام صورت‌جلسات مصوب کارکرد در صورت‌وضعیت‌ها درج شده‌اند.'
          : `${unbilledApprovedMinutesCount.toLocaleString('fa-IR')} صورت‌جلسه مصوب هنوز به این صورت‌وضعیت قطعی اضافه نشده است.`,
    },
    {
      id: 'PENDING_VARIATIONS',
      label: 'تعیین تکلیف کلیه ابلاغیه‌های تغییر مقادیر و قیمت جدید (ماده ۲۹)',
      passed: pendingVariationsCount === 0,
      severity: 'BLOCKER',
      detail:
        pendingVariationsCount === 0
          ? 'هیچ تغییر مقادیر یا قیمت جدید بلاتکلیفی وجود ندارد.'
          : `${pendingVariationsCount.toLocaleString('fa-IR')} دستورکار تغییر مقادیر / قیمت جدید هنوز به تایید نهایی نرسیده است.`,
    },
    {
      id: 'MATERIALS_ON_SITE_ZERO',
      label: 'تسویه و صفر شدن موجودی مصالح پای‌کار (ماده ۳۷ و ۴۰)',
      passed: Math.round(materialsOnSiteCumulative) === 0,
      severity: 'BLOCKER',
      detail:
        Math.round(materialsOnSiteCumulative) === 0
          ? 'موجودی مصالح پای‌کار در صورت‌وضعیت قطعی صفر (تعیین تکلیف‌شده) است.'
          : `مبلغ ${Math.round(materialsOnSiteCumulative).toLocaleString('fa-IR')} ریال مصالح پای‌کار باقی مانده است که در صورت‌وضعیت قطعی باید تعیین تکلیف و صفر شود.`,
    },
    {
      id: 'ADVANCE_RECOVERED',
      label: 'استهلاک کامل پیش‌پرداخت قرارداد پیش از تسویه قطعی',
      passed: Math.round(remainingAdvanceBalance) <= 0,
      severity: 'WARNING',
      detail:
        Math.round(remainingAdvanceBalance) <= 0
          ? 'مانده پیش‌پرداخت پیمان به‌طور کامل مستهلک شده است.'
          : `مبلغ ${Math.round(remainingAdvanceBalance).toLocaleString('fa-IR')} ریال از پیش‌پرداخت هنوز مستهلک نشده است (نیاز به کسر یکجا در قطعی).`,
    },
    {
      id: 'QC_NCR_CLOSED',
      label: 'بسته‌شدن گزارش‌های عدم انطباق (NCR) و نقاط توقف کیفیت (QC)',
      passed: openQcNcrCount === 0 && openQcHoldPointCount === 0,
      severity: 'WARNING',
      detail:
        openQcNcrCount === 0 && openQcHoldPointCount === 0
          ? 'هیچ NCR یا Hold Point باز در پرونده کیفیت پروژه باقی نمانده است.'
          : `${openQcNcrCount.toLocaleString('fa-IR')} مورد NCR باز و ${openQcHoldPointCount.toLocaleString('fa-IR')} نقطه توقف کیفیت منتظر تایید است.`,
    },
    {
      id: 'HSE_PENALTIES_SETTLED',
      label: 'تعیین تکلیف جرایم ایمنی (ماده ۲۱ HSE)',
      passed: openHsePenaltyCount === 0,
      severity: 'WARNING',
      detail:
        openHsePenaltyCount === 0
          ? 'جریمه ایمنی تسویه‌نشده‌ای در پرونده HSE وجود ندارد.'
          : `${openHsePenaltyCount.toLocaleString('fa-IR')} مورد جریمه ایمنی HSE باز وجود دارد؛ در صورت لزوم در بخش کسورات موردی لحاظ کنید.`,
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  const totalCount = checks.length;
  const hasBlockers = checks.some((c) => !c.passed && c.severity === 'BLOCKER');
  const readyPercent = totalCount > 0 ? Math.round((passedCount / totalCount) * 100) : 100;

  return {
    checks,
    passedCount,
    totalCount,
    hasBlockers,
    readyPercent,
  };
};

// =====================================================================
// Legal Rectification & Official Revision Eligibility Rules (GCC 4311)
// =====================================================================

export interface MinuteRectificationEligibility {
  isBilledInActiveStatement: boolean;
  billedStatementNumbers: string[];
  canSupersedeAndReplace: boolean;
  canIssueDeltaRectification: boolean;
  legalGuidance: string;
}

/**
 * Determines lawful correction options for a final-approved ProjectMinute:
 * - If already billed in any active (non-rejected, non-superseded) statement: direct superseding is FORBIDDEN;
 *   only a Delta Rectification Minute (+/-) referencing the original minute may be issued for the next period.
 * - If NOT yet billed in any statement: either Supersede & Replace OR Delta Rectification is permitted.
 */
export const evaluateMinuteRectificationEligibility = (
  minute: ProjectMinute,
  allStatements: Statement[],
): MinuteRectificationEligibility => {
  const activeReferencing = (allStatements || []).filter(
    (s) =>
      s.projectId === minute.projectId &&
      isStatementActiveInChain(s) &&
      Array.isArray(s.selectedMinuteIds) &&
      s.selectedMinuteIds.includes(minute.id),
  );
  const billedStatementNumbers = activeReferencing.map((s) => s.number);
  const isBilledInActiveStatement = billedStatementNumbers.length > 0;

  if (minute.isSuperseded) {
    return {
      isBilledInActiveStatement,
      billedStatementNumbers,
      canSupersedeAndReplace: false,
      canIssueDeltaRectification: false,
      legalGuidance:
        'این صورت‌جلسه قبلاً ابطال و جایگزین شده است و امکان اصلاح مجدد آن وجود ندارد.',
    };
  }

  if (isBilledInActiveStatement) {
    return {
      isBilledInActiveStatement: true,
      billedStatementNumbers,
      canSupersedeAndReplace: false,
      canIssueDeltaRectification: true,
      legalGuidance: `این صورت‌جلسه قبلاً در صورت‌وضعیت شماره ${billedStatementNumbers.join('، ')} منظور شده است؛ بنابراین ابطال یا ویرایش مستقیم آن مجاز نیست و باید از طریق «صورت‌جلسه اصلاحی / برگشت مقدار (+/-)» در دوره بعدی اصلاح گردد.`,
    };
  }

  return {
    isBilledInActiveStatement: false,
    billedStatementNumbers: [],
    canSupersedeAndReplace: true,
    canIssueDeltaRectification: true,
    legalGuidance:
      'این صورت‌جلسه هنوز در هیچ صورت‌وضعیتی منظور نشده است؛ می‌توانید آن را «ابطال و با نسخه جایگزین» اصلاح کنید یا «صورت‌جلسه اصلاحی (+/-)» صادر نمایید.',
  };
};

export interface StatementRevisionEligibility {
  canIssueRevision: boolean;
  canIssueFinalSupplement: boolean;
  mustUseNextPeriodRectification: boolean;
  blockers: string[];
  legalGuidance: string;
  nextRevisionNumber: number;
}

/**
 * Checks whether a POSTED accounting journal entry already exists for the given statement
 * in `hamyar_finance_journals` (or an explicitly supplied array).
 */
export const hasPostedAccountingJournalForStatement = (
  statementId: string,
  projectId?: string,
  journalsInput?: any[],
): { hasPostedJournal: boolean; voucherNumbers: string[] } => {
  const sid = String(statementId || '').trim();
  if (!sid) return { hasPostedJournal: false, voucherNumbers: [] };

  let journals: any[] = Array.isArray(journalsInput) ? journalsInput : [];
  if (!Array.isArray(journalsInput)) {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem('hamyar_finance_journals');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) journals = parsed;
        }
      }
    } catch {
      journals = [];
    }
  }

  const targetPid = String(projectId || '').trim();
  const matched = journals.filter((j) => {
    if (!j || j.isArchived) return false;
    if (String(j.status || '').trim().toUpperCase() !== 'POSTED') return false;
    if (targetPid && String(j.projectId || '').trim() !== targetPid) return false;
    const ref = String(j.sourceRefKey || '').trim();
    const docId = String(j.sourceDocumentId || '').trim();
    return (
      docId === sid ||
      ref === `STMT:${sid}` ||
      ref === `STMT_APP:${sid}` ||
      ref === `PAY:${sid}` ||
      ref.startsWith(`PAY:${sid}:`)
    );
  });

  return {
    hasPostedJournal: matched.length > 0,
    voucherNumbers: matched
      .map((j) => String(j.voucherNumber || j.id || '').trim())
      .filter(Boolean),
  };
};

/**
 * Determines lawful correction path for an Employer-approved / frozen Statement under GCC 4311 Articles 37 & 40:
 * - Interim/Pre-Final with NO payments, NO POSTED accounting journal, NO linked adjustments, and NO subsequent active statement:
 *   Official Revision (Rev.N) allowed (old version becomes Superseded).
 * - Interim/Pre-Final WITH payment, POSTED journal, linked adjustment, or subsequent active statement:
 *   Hard-locked under Article 37; must be rectified via next period / Delta Minute.
 * - Final Statement (Article 40): Strictly sealed; only a Final Supplement (متمم قطعی) with Employer Director authority is allowed.
 */
export const evaluateStatementRevisionEligibility = (
  stmt: Statement,
  allStatements: Statement[],
  allAdjustments: { projectId: string; statementId: string; isArchived?: boolean }[],
  allJournals?: any[],
): StatementRevisionEligibility => {
  const nextRevisionNumber = (Number(stmt.revisionNumber || 0) || 0) + 1;

  if (stmt.isSuperseded) {
    return {
      canIssueRevision: false,
      canIssueFinalSupplement: false,
      mustUseNextPeriodRectification: false,
      blockers: ['این نسخه قبلاً با نسخه جدیدتر جایگزین (ابطال) شده است.'],
      legalGuidance: 'این نسخه در بایگانی ممیزی قفل شده و قابل تجدیدنظر مجدد نیست.',
      nextRevisionNumber,
    };
  }

  const stmtType = String(stmt.statementType || 'INTERIM').trim().toUpperCase();
  if (stmtType === 'FINAL' || stmtType === 'FINAL_SUPPLEMENT') {
    return {
      canIssueRevision: false,
      canIssueFinalSupplement: true,
      mustUseNextPeriodRectification: false,
      blockers: [
        'صورت‌وضعیت قطعی (ماده ۴۰) پس از تایید نهایی قابل بازگشایی یا نسخه‌گذاری عادی نیست.',
      ],
      legalGuidance:
        'طبق ماده ۴۰ شرایط عمومی پیمان، اصلاح صورت‌وضعیت قطعی صرفاً از طریق صدور «صورت‌وضعیت متمم قطعی» با مصوبه و تایید نهایی کارفرما مجاز است.',
      nextRevisionNumber,
    };
  }

  const blockers: string[] = [];
  const paySum = computeStatementPaymentSummary(
    stmt,
    Number(stmt.financialSnapshot?.periodNetPayable ?? stmt.netPayableAmount ?? 0),
  );
  if (paySum.paidAmount > 0) {
    blockers.push(
      `مبلغ ${paySum.paidAmount.toLocaleString('fa-IR')} ریال پرداخت / سند خزانه روی این صورت‌وضعیت ثبت شده است.`,
    );
  }

  const postedJournalCheck = hasPostedAccountingJournalForStatement(
    stmt.id,
    stmt.projectId,
    allJournals,
  );
  if (postedJournalCheck.hasPostedJournal) {
    const vouchersText = postedJournalCheck.voucherNumbers.length > 0
      ? ` (شماره سند: ${postedJournalCheck.voucherNumbers.join('، ')})`
      : '';
    blockers.push(
      `سند حسابداری قطعی‌شده${vouchersText} در بخش «امور مالی و حسابداری» برای این صورت‌وضعیت ثبت شده است.`,
    );
  }

  const activeChain = (allStatements || [])
    .filter((s) => s.projectId === stmt.projectId && isStatementActiveInChain(s))
    .sort(compareStatementsSequence);
  const myIdx = activeChain.findIndex((s) => s.id === stmt.id);
  if (myIdx >= 0 && myIdx < activeChain.length - 1) {
    const nextStmt = activeChain[myIdx + 1];
    blockers.push(
      `صورت‌وضعیت بعدی (شماره ${nextStmt.number}) پس از این دوره ثبت شده و به زنجیره تجمعی آن متصل است.`,
    );
  }

  const hasLinkedAdj = (allAdjustments || []).some(
    (a) =>
      a.projectId === stmt.projectId &&
      a.statementId === stmt.id &&
      !a.isArchived,
  );
  if (hasLinkedAdj) {
    blockers.push('سند تعدیل آحاد بها به این صورت‌وضعیت متصل شده است.');
  }

  if (blockers.length > 0) {
    return {
      canIssueRevision: false,
      canIssueFinalSupplement: false,
      mustUseNextPeriodRectification: true,
      blockers,
      legalGuidance:
        'مطابق ماده ۳۷ شرایط عمومی پیمان، به دلیل ماهیت علی‌الحساب و تجمعی صورت‌وضعیت‌های موقت و وجود سوابق وابسته (پرداخت، سند حسابداری قطعی، تعدیل یا دوره بعدی)، بازگشایی این دوره مجاز نیست. اصلاح باید از طریق «صورت‌جلسه اصلاحی (+/-)» یا ردیف تعدیل در صورت‌وضعیت دوره بعدی انجام شود.',
      nextRevisionNumber,
    };
  }

  return {
    canIssueRevision: true,
    canIssueFinalSupplement: false,
    mustUseNextPeriodRectification: false,
    blockers: [],
    legalGuidance:
      'از آنجا که هنوز هیچ پرداخت، سند حسابداری قطعی، سند تعدیل یا صورت‌وضعیت بعدی روی این دوره ثبت نشده است، صدور «نسخه تجدیدنظرشده رسمی (Rev)» با بایگانی خودکار نسخه فعلی و طی مجدد گردش امضا مجاز است.',
    nextRevisionNumber,
  };
};

// =====================================================================
// Article 29 Ceilings (±25% Total & 10% Clause C New Prices) Governance
// =====================================================================

export interface StatementArticle29Compliance {
  initialBudget: number;
  approvedVariationsDelta: number;
  revisedBudget: number;
  article29MaxCeiling: number;
  cumulativeGross: number;
  starredCumulativeGross: number;
  newPriceCeiling10Pct: number;
  percentOfInitialBudget: number;
  percentOfRevisedBudget: number;
  starredPercentOfInitialBudget: number;
  exceedsRevisedBudget: boolean;
  exceedsArticle29Ceiling25Pct: boolean;
  exceedsClauseCNewPrice10Pct: boolean;
  hasHardCeilingBreach: boolean;
  warnings: string[];
  blockers: string[];
}

export const evaluateStatementArticle29Compliance = (params: {
  project?: Project | null;
  projectId: string;
  cumulativeGross: number;
  starredCumulativeGross?: number;
  variations?: VariationOrder[];
}): StatementArticle29Compliance => {
  const { project, projectId, variations = [] } = params;
  const projectForBudget =
    project && !project.id && projectId ? { ...project, id: projectId } : project;
  const budgetSummary = computeRevisedContractBudget(projectForBudget, variations);
  const initialBudget = Math.max(0, budgetSummary.initialBudget);
  const approvedVariationsDelta = budgetSummary.approvedVariationsNetDiff;
  const revisedBudget = budgetSummary.revisedBudget;
  const article29MaxCeiling = budgetSummary.article29MaxCeiling;
  const newPriceCeiling10Pct = Math.round(initialBudget * 0.1);

  const cumulativeGross = Math.max(0, Math.round(Number(params.cumulativeGross || 0)));
  const starredCumulativeGross = Math.max(
    0,
    Math.round(Number(params.starredCumulativeGross || 0)),
  );

  const percentOfInitialBudget =
    initialBudget > 0 ? (cumulativeGross / initialBudget) * 100 : 0;
  const percentOfRevisedBudget =
    revisedBudget > 0 ? (cumulativeGross / revisedBudget) * 100 : 0;
  const starredPercentOfInitialBudget =
    initialBudget > 0 ? (starredCumulativeGross / initialBudget) * 100 : 0;

  const exceedsRevisedBudget = revisedBudget > 0 && cumulativeGross > revisedBudget;
  const exceedsArticle29Ceiling25Pct =
    initialBudget > 0 && cumulativeGross > article29MaxCeiling;
  const exceedsClauseCNewPrice10Pct =
    initialBudget > 0 && starredCumulativeGross > newPriceCeiling10Pct;

  const warnings: string[] = [];
  const blockers: string[] = [];

  if (exceedsArticle29Ceiling25Pct) {
    const msg = `جمع کارکرد تجمعی (${cumulativeGross.toLocaleString('fa-IR')} ریال — ${percentOfInitialBudget.toFixed(1)}٪ مبلغ اولیه پیمان) از سقف قانونی ۲۵٪ ماده ۲۹ (${article29MaxCeiling.toLocaleString('fa-IR')} ریال) عبور کرده است.`;
    if (cumulativeGross > revisedBudget) {
      blockers.push(
        `${msg} صدور یا ارسال بدون ابلاغیه الحاقیه مصوب (تغییر مقادیر) یا مجوز مکتوب مدیر کارفرما مجاز نیست.`,
      );
    } else {
      warnings.push(
        `${msg} (تحت پوشش مبلغ پیمان اصلاح‌شده مصوب به میزان ${revisedBudget.toLocaleString('fa-IR')} ریال).`,
      );
    }
  } else if (exceedsRevisedBudget) {
    warnings.push(
      `مبلغ کارکرد تجمعی (${cumulativeGross.toLocaleString('fa-IR')} ریال) از مبلغ پیمان اصلاح‌شده فعلی (${revisedBudget.toLocaleString('fa-IR')} ریال) بیشتر است؛ ثبت و تصویب دستورکار تغییر مقادیر ماده ۲۹ توصیه می‌شود.`,
    );
  }

  if (exceedsClauseCNewPrice10Pct) {
    blockers.push(
      `مجموع اقلام قیمت جدید / ستاره‌دار (${starredCumulativeGross.toLocaleString('fa-IR')} ریال — ${starredPercentOfInitialBudget.toFixed(1)}٪ مبلغ اولیه) از سقف قانونی ۱۰٪ بند «ج» ماده ۲۹ (${newPriceCeiling10Pct.toLocaleString('fa-IR')} ریال) فراتر رفته است.`,
    );
  }

  return {
    initialBudget,
    approvedVariationsDelta,
    revisedBudget,
    article29MaxCeiling,
    cumulativeGross,
    starredCumulativeGross,
    newPriceCeiling10Pct,
    percentOfInitialBudget,
    percentOfRevisedBudget,
    starredPercentOfInitialBudget,
    exceedsRevisedBudget,
    exceedsArticle29Ceiling25Pct,
    exceedsClauseCNewPrice10Pct,
    hasHardCeilingBreach: blockers.length > 0,
    warnings,
    blockers,
  };
};

// =====================================================================
// Article 29 Cumulative Variation Order Compliance Evaluator (±25% & 10% Clause C)
// =====================================================================

export interface VariationArticle29Compliance {
  initialBudget: number;
  priorApprovedAdditions: number;
  priorApprovedReductions: number;
  priorApprovedNetDiff: number;
  priorApprovedStarred: number;
  currentAdditions: number;
  currentReductions: number;
  currentNetDiff: number;
  currentStarred: number;
  cumulativeAdditions: number;
  cumulativeReductions: number;
  cumulativeNetDiff: number;
  cumulativeStarred: number;
  projectedRevisedBudget: number;
  cumulativeAdditionsPct: number;
  cumulativeReductionsPct: number;
  cumulativeNetPct: number;
  cumulativeStarredPct: number;
  currentStarredPct: number;
  ceiling25Amount: number;
  clauseC10Amount: number;
  exceeds25Additions: boolean;
  exceeds25Reductions: boolean;
  exceeds10ClauseC: boolean;
  hasAnyBreach: boolean;
  missingPriceAnalysisCodes: string[];
  warnings: string[];
}

export const evaluateVariationOrderArticle29Compliance = (params: {
  project?: Project | null;
  projectId: string;
  currentVariation: Partial<VariationOrder>;
  allVariations: VariationOrder[];
  currentBreakdown: {
    totalAdditionsWithCoeff: number;
    totalReductionsWithCoeff: number;
    netDiffWithCoeff: number;
    starredNewWithCoeff: number;
    totalOrigWithCoeff?: number;
  };
  getPriorBreakdown?: (vo: VariationOrder) => {
    totalAdditionsWithCoeff: number;
    totalReductionsWithCoeff: number;
    netDiffWithCoeff: number;
    starredNewWithCoeff: number;
  };
  editingVariationId?: string | null;
}): VariationArticle29Compliance => {
  const {
    project,
    projectId,
    currentVariation,
    allVariations = [],
    currentBreakdown,
    getPriorBreakdown,
    editingVariationId,
  } = params;

  const pid = String(projectId || project?.id || '').trim();
  const excludeId = String(editingVariationId || currentVariation?.id || '').trim();
  const initialBudget =
    Math.round(Number(project?.initialBudget || 0)) ||
    Math.round(Number(currentBreakdown.totalOrigWithCoeff || 0)) ||
    0;

  let priorApprovedAdditions = 0;
  let priorApprovedReductions = 0;
  let priorApprovedNetDiff = 0;
  let priorApprovedStarred = 0;

  allVariations.forEach((vo) => {
    if (!vo || String(vo.projectId || '').trim() !== pid) return;
    if (excludeId && String(vo.id || '').trim() === excludeId) return;
    if (!isVariationOrderApproved(vo)) return;

    if (getPriorBreakdown) {
      const bd = getPriorBreakdown(vo);
      priorApprovedAdditions += Number(bd.totalAdditionsWithCoeff || 0);
      priorApprovedReductions += Number(bd.totalReductionsWithCoeff || 0);
      priorApprovedNetDiff += Number(bd.netDiffWithCoeff || 0);
      priorApprovedStarred += Number(bd.starredNewWithCoeff || 0);
      return;
    }

    const items = Array.isArray(vo.items) ? vo.items : [];
    items.forEach((it: any) => {
      const origQty = Number(it?.originalQty || 0);
      const effQty = Number(
        it?.employerQty ?? it?.consultantQty ?? it?.contractorQty ?? origQty,
      );
      const up = Number(it?.unitPrice || 0);
      const diffQty = effQty - origQty;
      if (!Number.isFinite(diffQty) || Math.abs(diffQty) <= 0.0001) return;
      const itemType: ItemType =
        it?.itemType || (String(it?.code || '').includes('*') ? 'STARRED' : 'NORMAL');
      const rawPlId = String(it?.priceListId || '').trim();
      const effectivePlId =
        rawPlId && rawPlId.toLowerCase() !== 'all' && rawPlId.toLowerCase() !== 'default'
          ? rawPlId
          : undefined;
      const isBasePl = Boolean(it?.isBasePriceListClauseItem);
      const mult = resolveContractItemMultipliers(
        project,
        String(it?.code || ''),
        itemType,
        it?.independentCoefficient,
        { priceListId: effectivePlId, isUnbudgetedBasePriceListItem: isBasePl },
      ).total;
      const delta = diffQty * up * mult;
      if (delta > 0) priorApprovedAdditions += delta;
      else if (delta < 0) priorApprovedReductions += Math.abs(delta);
      priorApprovedNetDiff += delta;

      const isStarOrNew =
        !isBasePl &&
        (itemType === 'STARRED' ||
          itemType === 'INVOICE' ||
          Boolean(it?.isNewItem) ||
          origQty === 0);
      if (isStarOrNew && delta > 0) {
        priorApprovedStarred += delta;
      }
    });
  });

  const currentAdditions = Math.max(0, Math.round(Number(currentBreakdown.totalAdditionsWithCoeff || 0)));
  const currentReductions = Math.max(0, Math.round(Number(currentBreakdown.totalReductionsWithCoeff || 0)));
  const currentNetDiff = Math.round(Number(currentBreakdown.netDiffWithCoeff || 0));
  const currentStarred = Math.max(0, Math.round(Number(currentBreakdown.starredNewWithCoeff || 0)));

  priorApprovedAdditions = Math.round(priorApprovedAdditions);
  priorApprovedReductions = Math.round(priorApprovedReductions);
  priorApprovedNetDiff = Math.round(priorApprovedNetDiff);
  priorApprovedStarred = Math.round(priorApprovedStarred);

  const cumulativeAdditions = priorApprovedAdditions + currentAdditions;
  const cumulativeReductions = priorApprovedReductions + currentReductions;
  const cumulativeNetDiff = priorApprovedNetDiff + currentNetDiff;
  const cumulativeStarred = priorApprovedStarred + currentStarred;
  const projectedRevisedBudget = Math.max(0, initialBudget + cumulativeNetDiff);

  const safeBase = initialBudget > 0 ? initialBudget : 1;
  const cumulativeAdditionsPct = initialBudget > 0 ? (cumulativeAdditions / safeBase) * 100 : 0;
  const cumulativeReductionsPct = initialBudget > 0 ? (cumulativeReductions / safeBase) * 100 : 0;
  const cumulativeNetPct = initialBudget > 0 ? (cumulativeNetDiff / safeBase) * 100 : 0;
  const cumulativeStarredPct = initialBudget > 0 ? (cumulativeStarred / safeBase) * 100 : 0;
  const currentStarredPct = initialBudget > 0 ? (currentStarred / safeBase) * 100 : 0;

  const ceiling25Amount = Math.round(initialBudget * 0.25);
  const clauseC10Amount = Math.round(initialBudget * 0.1);

  const exceeds25Additions = initialBudget > 0 && cumulativeAdditionsPct > 25;
  const exceeds25Reductions = initialBudget > 0 && cumulativeReductionsPct > 25;
  const exceeds10ClauseC = initialBudget > 0 && cumulativeStarredPct > 10;

  const missingPriceAnalysisCodes: string[] = [];
  (currentVariation?.items || []).forEach((it) => {
    const t = String(it?.itemType || '').toUpperCase();
    const isStarredOrInv =
      t === 'STARRED' || t === 'INVOICE' || String(it?.code || '').includes('*');
    const effQty = Number(it?.employerQty ?? it?.consultantQty ?? it?.contractorQty ?? 0);
    if (
      isStarredOrInv &&
      effQty > 0 &&
      (Boolean(it?.isNewItem) || Number(it?.originalQty || 0) === 0) &&
      !String(it?.priceAnalysisRef || '').trim()
    ) {
      missingPriceAnalysisCodes.push(String(it.code));
    }
  });

  const warnings: string[] = [];
  if (exceeds25Additions) {
    warnings.push(
      `جمع تجمعی افزایش مقادیر (${cumulativeAdditionsPct.toFixed(2)}٪ مبلغ اولیه پیمان) از سقف قانونی ۲۵٪ ماده ۲۹ عبور کرده است.`,
    );
  }
  if (exceeds25Reductions) {
    warnings.push(
      `جمع تجمعی کاهش مقادیر (${cumulativeReductionsPct.toFixed(2)}٪ مبلغ اولیه پیمان) از سقف قانونی ۲۵٪ ماده ۲۹ عبور کرده است.`,
    );
  }
  if (exceeds10ClauseC) {
    warnings.push(
      `جمع تجمعی اقلام قیمت جدید / ستاره‌دار (${cumulativeStarredPct.toFixed(2)}٪ مبلغ اولیه پیمان) از سقف قانونی ۱۰٪ بند «ج» ماده ۲۹ فراتر رفته است.`,
    );
  }
  if (missingPriceAnalysisCodes.length > 0) {
    warnings.push(
      `${missingPriceAnalysisCodes.length.toLocaleString('fa-IR')} ردیف ستاره‌دار/فاکتوری جدید فاقد شماره صورتجلسه آنالیز بها است (${missingPriceAnalysisCodes.slice(0, 3).join('، ')}).`,
    );
  }

  return {
    initialBudget,
    priorApprovedAdditions,
    priorApprovedReductions,
    priorApprovedNetDiff,
    priorApprovedStarred,
    currentAdditions,
    currentReductions,
    currentNetDiff,
    currentStarred,
    cumulativeAdditions,
    cumulativeReductions,
    cumulativeNetDiff,
    cumulativeStarred,
    projectedRevisedBudget,
    cumulativeAdditionsPct,
    cumulativeReductionsPct,
    cumulativeNetPct,
    cumulativeStarredPct,
    currentStarredPct,
    ceiling25Amount,
    clauseC10Amount,
    exceeds25Additions,
    exceeds25Reductions,
    exceeds10ClauseC,
    hasAnyBreach: exceeds25Additions || exceeds25Reductions || exceeds10ClauseC,
    missingPriceAnalysisCodes,
    warnings,
  };
};

// =====================================================================
// Article 37 (10+10d) & Article 40 (30+30d) In-Review SLA Tracker
// =====================================================================

export interface StatementReviewSlaStatus {
  isInReview: boolean;
  stage: 'CONSULTANT_REVIEW' | 'EMPLOYER_REVIEW' | 'NONE';
  stageLabel: string;
  articleRef: string;
  statutoryLimitDays: number;
  elapsedDays: number;
  remainingDays: number;
  overdueDays: number;
  isOverdue: boolean;
  isNearDue: boolean;
}

export const computeStatementReviewSla = (
  stmt: Partial<Statement> | null | undefined,
  nowMs: number = Date.now(),
): StatementReviewSlaStatus => {
  const empty: StatementReviewSlaStatus = {
    isInReview: false,
    stage: 'NONE',
    stageLabel: '',
    articleRef: 'ماده ۳۷',
    statutoryLimitDays: 10,
    elapsedDays: 0,
    remainingDays: 10,
    overdueDays: 0,
    isOverdue: false,
    isNearDue: false,
  };
  if (!stmt || isDocumentArchived(stmt) || stmt.isSuperseded || isStatementEmployerApproved(stmt)) {
    return empty;
  }

  const st = String(stmt.status || '').trim().toUpperCase();
  if (!st || st === 'DRAFT' || st === 'REJECTED') {
    return empty;
  }

  let stage: 'CONSULTANT_REVIEW' | 'EMPLOYER_REVIEW' | 'NONE' = 'NONE';
  if (
    st.includes('CONSULTANT') &&
    st !== 'APPROVED_BY_CONSULTANT'
  ) {
    stage = 'CONSULTANT_REVIEW';
  } else if (
    st.includes('EMPLOYER') ||
    st === 'APPROVED_BY_CONSULTANT' ||
    st === 'SENT_TO_EMPLOYER' ||
    st === 'IN_REVIEW_EMPLOYER'
  ) {
    stage = 'EMPLOYER_REVIEW';
  } else {
    return empty;
  }

  const stmtType = String(stmt.statementType || 'INTERIM').trim().toUpperCase();
  const isFinalFlow = stmtType === 'FINAL' || stmtType === 'FINAL_SUPPLEMENT';
  const statutoryLimitDays = isFinalFlow ? 30 : 10;
  const articleRef = isFinalFlow ? 'ماده ۴۰' : 'ماده ۳۷';
  const stageLabel =
    stage === 'CONSULTANT_REVIEW' ? 'رسیدگی مشاور' : 'رسیدگی کارفرما';

  let enteredMs: number | null = null;
  const hist = Array.isArray(stmt.workflowHistory) ? stmt.workflowHistory : [];
  for (let i = hist.length - 1; i >= 0; i--) {
    const entry: any = hist[i];
    const act = String(entry?.action || '').trim().toUpperCase();
    const toSt = String(entry?.toStatus || '').trim().toUpperCase();
    if (
      (stage === 'CONSULTANT_REVIEW' &&
        (act === 'SEND_TO_CONSULTANT' || toSt.includes('CONSULTANT'))) ||
      (stage === 'EMPLOYER_REVIEW' &&
        (act === 'SEND_TO_EMPLOYER' || toSt.includes('EMPLOYER')))
    ) {
      const parsed =
        typeof entry?.timestamp === 'number'
          ? entry.timestamp
          : parseFlexibleDateToMs(entry?.timestamp);
      if (parsed !== null) {
        enteredMs = parsed;
        break;
      }
    }
  }

  if (enteredMs === null && hist.length > 0) {
    const lastEntry: any = hist[hist.length - 1];
    enteredMs =
      typeof lastEntry?.timestamp === 'number'
        ? lastEntry.timestamp
        : parseFlexibleDateToMs(lastEntry?.timestamp);
  }
  if (enteredMs === null) {
    const rawUpdated = (stmt as any).updatedAt ?? (stmt as any).createdAt;
    enteredMs =
      typeof rawUpdated === 'number'
        ? rawUpdated
        : parseFlexibleDateToMs(rawUpdated);
  }

  const elapsedDays =
    enteredMs !== null
      ? Math.max(0, Math.floor((nowMs - enteredMs) / (24 * 60 * 60 * 1000)))
      : 0;
  const overdueDays = Math.max(0, elapsedDays - statutoryLimitDays);
  const remainingDays = Math.max(0, statutoryLimitDays - elapsedDays);
  const isOverdue = overdueDays > 0;
  const isNearDue = !isOverdue && remainingDays <= (isFinalFlow ? 5 : 2);

  return {
    isInReview: true,
    stage,
    stageLabel,
    articleRef,
    statutoryLimitDays,
    elapsedDays,
    remainingDays,
    overdueDays,
    isOverdue,
    isNearDue,
  };
};

// =====================================================================
// Authoritative Unit-Price Statement Snapshot Recomputer (Client & Server)
// =====================================================================

export const recomputeUnitPriceStatementSnapshot = (params: {
  project?: Project | null;
  statement: Statement;
  allStatements: Statement[];
  minutes: ProjectMinute[];
  metres: MetreRow[];
  estimates?: EstimateItem[];
  variations?: VariationOrder[];
  frozenBy?: string;
  frozenAt?: string;
}): {
  snapshot: StatementFinancialSnapshot;
  cumulativeAmount: number;
  periodAmount: number;
  netPayableAmount: number;
  starredCumulativeGross: number;
} => {
  const {
    project,
    statement,
    allStatements,
    minutes,
    metres,
    estimates = [],
    variations = [],
    frozenBy,
    frozenAt,
  } = params;

  const targetPid = String(statement.projectId || project?.id || '').trim();
  const activeProjectMinutes = (minutes || []).filter(
    (m) =>
      m &&
      String(m.projectId || '').trim() === targetPid &&
      !isDocumentArchived(m) &&
      m.isSuperseded !== true,
  );
  const activeMinuteIdSet = new Set(activeProjectMinutes.map((m) => String(m.id)));

  const priorActiveStmts = (allStatements || [])
    .filter(
      (s) =>
        s &&
        String(s.projectId || '').trim() === targetPid &&
        s.id !== statement.id &&
        isStatementActiveInChain(s) &&
        compareStatementsSequence(s, statement) < 0,
    )
    .sort(compareStatementsSequence);

  const prevStmt =
    priorActiveStmts.length > 0 ? priorActiveStmts[priorActiveStmts.length - 1] : undefined;

  const prevMinuteIds = new Set<string>();
  priorActiveStmts.forEach((ps) => {
    (ps.selectedMinuteIds || []).forEach((mid) => {
      const s = String(mid || '').trim();
      if (s && activeMinuteIdSet.has(s)) prevMinuteIds.add(s);
    });
  });

  const currMinuteIds = new Set<string>();
  (statement.selectedMinuteIds || []).forEach((mid) => {
    const s = String(mid || '').trim();
    if (s && activeMinuteIdSet.has(s) && !prevMinuteIds.has(s)) {
      currMinuteIds.add(s);
    }
  });

  const ctx: UnifiedFinancialContext = {
    project: project || undefined,
    projectId: targetPid,
    estimates,
    variations,
  };

  const sumForMinuteIds = (minuteSet: Set<string>) => {
    let raw = 0;
    let gross = 0;
    let contractorGross = 0;
    let consultantGross = 0;
    let employerGross = 0;
    let starredGross = 0;

    for (const row of metres || []) {
      if (!row || isDocumentArchived(row)) continue;
      if (String(row.projectId || '').trim() !== targetPid) continue;
      const mid = String(row.minuteId || '').trim();
      if (!mid || !minuteSet.has(mid)) continue;

      const evalRes = evaluateMetreRowFinancials(row, ctx, { quantityMode: 'ACTIVE' });
      raw += evalRes.payableRawAmount;
      gross += evalRes.payableWithCoeffAmount;

      const normType = String(row.itemType || 'NORMAL').trim().toUpperCase();
      if (normType === 'STARRED' || normType === 'INVOICE') {
        starredGross += evalRes.payableWithCoeffAmount;
      }

      if (!evalRes.isHeldForUnapprovedNewPrice) {
        const contQty = Number(row.contractorTotal ?? row.partialTotal ?? 0);
        const consQty =
          row.consultantTotal !== undefined && row.consultantTotal !== null
            ? Number(row.consultantTotal)
            : contQty;
        const empQty =
          row.employerTotal !== undefined && row.employerTotal !== null
            ? Number(row.employerTotal)
            : consQty;
        const factor = evalRes.unitPrice * evalRes.multiplier;
        contractorGross += contQty * factor;
        consultantGross += consQty * factor;
        employerGross += empQty * factor;
      }
    }

    return {
      raw: Math.round(raw),
      gross: Math.round(gross),
      contractor: Math.round(contractorGross),
      consultant: Math.round(consultantGross),
      employer: Math.round(employerGross),
      starredGross: Math.round(starredGross),
    };
  };

  const prevAgg = sumForMinuteIds(prevMinuteIds);
  const currAgg = sumForMinuteIds(currMinuteIds);

  const isCostPlusProj = project?.contractType === 'COST_PLUS';
  const prevHasSnapshotGross = Boolean(
    prevStmt?.financialSnapshot && Number.isFinite(Number(prevStmt.financialSnapshot.cumulativeGross)),
  );
  let prevFixedMonthlyFee = 0;
  if (isCostPlusProj && !prevHasSnapshotGross) {
    priorActiveStmts.forEach((ps) => {
      const psSt = String(ps.status || '').toUpperCase();
      if (psSt !== 'DRAFT' && psSt !== 'REJECTED') {
        prevFixedMonthlyFee += computeCostPlusFixedMonthlyFeeForStatement(
          project,
          ps,
          Number(ps.periodAmount ?? ps.cumulativeAmount ?? 0) !== 0 ||
            (Array.isArray(ps.selectedMinuteIds) && ps.selectedMinuteIds.length > 0),
        );
      }
    });
  }
  const periodFixedMonthlyFee = isCostPlusProj
    ? computeCostPlusFixedMonthlyFeeForStatement(
        project,
        statement,
        currAgg.gross !== 0 || (Array.isArray(statement.selectedMinuteIds) && statement.selectedMinuteIds.length > 0),
      )
    : 0;

  const previousRaw =
    prevStmt?.financialSnapshot && Number.isFinite(Number(prevStmt.financialSnapshot.cumulativeRaw))
      ? Math.round(Number(prevStmt.financialSnapshot.cumulativeRaw))
      : prevAgg.raw;
  const previousGross = prevHasSnapshotGross
    ? Math.round(Number(prevStmt!.financialSnapshot!.cumulativeGross))
    : prevAgg.gross + prevFixedMonthlyFee;
  const periodRaw = currAgg.raw;
  const periodGross = currAgg.gross + periodFixedMonthlyFee;
  const cumulativeRaw = previousRaw + periodRaw;
  const cumulativeGross = previousGross + periodGross;
  const starredCumulativeGross = prevAgg.starredGross + currAgg.starredGross;

  const projectMosPct = project?.materialsOnSitePercent ?? 70;
  const prevMaterialsOnSite = prevStmt
    ? prevStmt.financialSnapshot?.materialsOnSiteCumulative ??
      computeStatementMaterialsOnSiteAmount(prevStmt, projectMosPct)
    : 0;
  const cumMaterialsOnSite = computeStatementMaterialsOnSiteAmount(statement, projectMosPct);

  const prevCustomAgg = priorActiveStmts.reduce(
    (acc, ps) => {
      const c = computeStatementCustomLines(ps);
      acc.deductions += c.deductions;
      acc.additions += c.additions;
      return acc;
    },
    { deductions: 0, additions: 0 },
  );
  const currCustom = computeStatementCustomLines(statement);

  const prevMgmtFeeForStat = isCostPlusProj
    ? Math.round(Math.max(0, previousGross - previousRaw))
    : undefined;
  const cumMgmtFeeForStat = isCostPlusProj
    ? Math.round(Math.max(0, cumulativeGross - cumulativeRaw))
    : undefined;

  const statutory = computeStatementStatutoryBreakdown({
    project,
    previousGross,
    cumulativeGross,
    previousManagementFee: prevMgmtFeeForStat,
    cumulativeManagementFee: cumMgmtFeeForStat,
    statementType: statement.statementType,
    applyStatutoryDeductions: statement.applyStatutoryDeductions !== false,
    applyVat: statement.applyVat !== false,
    previousMaterialsOnSite: prevMaterialsOnSite,
    cumulativeMaterialsOnSite: cumMaterialsOnSite,
    previousCustomDeductions: prevCustomAgg.deductions,
    previousCustomAdditions: prevCustomAgg.additions,
    periodCustomDeductions: currCustom.deductions,
    periodCustomAdditions: currCustom.additions,
  });

  const projectForBudget =
    project && !project.id && targetPid ? { ...project, id: targetPid } : project;
  const revisedContractBudget = computeRevisedContractBudget(
    projectForBudget,
    variations,
  ).revisedBudget;

  const snapshot: StatementFinancialSnapshot = {
    frozenAt: frozenAt || new Date().toISOString(),
    frozenBy: frozenBy || undefined,
    previousRaw,
    periodRaw,
    cumulativeRaw,
    previousGross,
    periodGross,
    cumulativeGross,
    contractor: {
      previous: prevAgg.contractor,
      current: currAgg.contractor,
      cumulative: prevAgg.contractor + currAgg.contractor,
    },
    consultant: {
      previous: prevAgg.consultant,
      current: currAgg.consultant,
      cumulative: prevAgg.consultant + currAgg.consultant,
    },
    employer: {
      previous: prevAgg.employer,
      current: currAgg.employer,
      cumulative: prevAgg.employer + currAgg.employer,
    },
    materialsOnSitePrevious: statutory.materialsOnSitePrevious,
    materialsOnSitePeriod: statutory.materialsOnSitePeriod,
    materialsOnSiteCumulative: statutory.materialsOnSiteCumulative,
    customDeductionsPrevious: statutory.customDeductionsPrevious,
    customAdditionsPrevious: statutory.customAdditionsPrevious,
    customDeductionsPeriod: statutory.customDeductionsPeriod,
    customAdditionsPeriod: statutory.customAdditionsPeriod,
    customDeductionsCumulative: statutory.customDeductionsCumulative,
    customAdditionsCumulative: statutory.customAdditionsCumulative,
    applyDed: statutory.applyDed,
    applyVat: statutory.applyVat,
    contractIncludesVat: statutory.contractIncludesVat,
    insPct: statutory.insPct,
    perfPct: statutory.perfPct,
    taxPct: statutory.taxPct,
    advPct: statutory.advPct,
    vatPct: statutory.vatPct,
    totalDedPct: statutory.totalDedPct,
    advanceCap: statutory.advanceCap,
    remainingAdvanceBalance: statutory.remainingAdvanceBalance,
    isAdvanceFullyRecovered: statutory.isAdvanceFullyRecovered,
    prevInsurance: statutory.prevInsurance,
    prevPerformance: statutory.prevPerformance,
    prevTax: statutory.prevTax,
    prevAdvance: statutory.prevAdvance,
    prevTotalDeductions: statutory.prevTotalDeductions,
    prevVat: statutory.prevVat,
    prevNetPayable: statutory.prevNetPayable,
    periodInsurance: statutory.periodInsurance,
    periodPerformance: statutory.periodPerformance,
    periodTax: statutory.periodTax,
    periodAdvance: statutory.periodAdvance,
    periodTotalDeductions: statutory.periodTotalDeductions,
    periodVat: statutory.periodVat,
    periodNetPayable: statutory.periodNetPayable,
    cumInsurance: statutory.cumInsurance,
    cumPerformance: statutory.cumPerformance,
    cumTax: statutory.cumTax,
    cumAdvance: statutory.cumAdvance,
    cumTotalDeductions: statutory.cumTotalDeductions,
    cumVat: statutory.cumVat,
    cumNetPayable: statutory.cumNetPayable,
    revisedContractBudget,
    contractCoefficientsSnapshot: project?.coefficients,
  };

  return {
    snapshot,
    cumulativeAmount: cumulativeGross,
    periodAmount: periodGross,
    netPayableAmount: statutory.periodNetPayable,
    starredCumulativeGross,
  };
};

export interface AdjustmentWorkflowGateResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Pure contractual & data-integrity gate evaluated before advancing or final-approving
 * an AdjustmentRecord (صورت‌وضعیت تعدیل) in the Technical Office workflow.
 */
export const evaluateAdjustmentWorkflowGate = (params: {
  adjustment: any;
  action: string;
  linkedStatement?: any;
  allProjectAdjustments?: any[];
  liveStatementNetWork?: number | null;
  isCbsContract?: boolean;
  project?: any;
  variations?: any[];
  delayClaims?: any[];
}): AdjustmentWorkflowGateResult => {
  const {
    adjustment,
    action,
    linkedStatement,
    allProjectAdjustments = [],
    liveStatementNetWork,
    isCbsContract = false,
    project,
    variations,
    delayClaims,
  } = params;

  const advancementActions = new Set([
    'SUBMIT',
    'SEND_TO_CONSULTANT',
    'SEND_TO_EMPLOYER',
    'APPROVE',
    'APPROVE_INTERNAL',
    'FINAL_APPROVE',
  ]);
  if (!advancementActions.has(action)) {
    return { allowed: true };
  }

  if (!adjustment || typeof adjustment !== 'object') {
    return { allowed: false, reason: 'سند تعدیل نامعتبر است.' };
  }

  // H5-1: Contract-level adjustment eligibility gate (COST_PLUS & FIXED_NO_ADJUSTMENT Lump-Sum/CBS)
  if (project && isProjectAdjustmentDisabled(project)) {
    return {
      allowed: false,
      reason: 'این قرارداد طبق شرایط پیمان مشمول تعدیل نیست (مدیریت پیمان یا مقطوع بدون تعدیل) و امکان پیش‌برد گردش سند تعدیل وجود ندارد.',
    };
  }

  // 1. Structural integrity check on all advancement actions
  if (!adjustment.statementId) {
    return {
      allowed: false,
      reason: 'صورت‌وضعیت کارکرد مرجع برای این سند تعدیل انتخاب نشده است.',
    };
  }

  // H5-2: Superseded / Archived / Rejected linked statement gate
  if (linkedStatement) {
    if (linkedStatement.isSuperseded === true) {
      return {
        allowed: false,
        reason: `صورت‌وضعیت کارکرد مرجع (شماره ${linkedStatement.number || '---'}) ابطال و جایگزین (Superseded) شده است و امکان پیش‌برد تعدیل روی آن وجود ندارد.`,
      };
    }
    if (
      linkedStatement.isArchived === true ||
      String(linkedStatement.status || '').trim().toUpperCase() === 'REJECTED'
    ) {
      return {
        allowed: false,
        reason: `صورت‌وضعیت کارکرد مرجع (شماره ${linkedStatement.number || '---'}) رد یا بایگانی شده و مبنای معتبر تعدیل نیست.`,
      };
    }
  }

  // H5-3: Zero-work CBS/Lump-Sum gate
  if (
    isCbsContract &&
    liveStatementNetWork !== null &&
    liveStatementNetWork !== undefined &&
    Number.isFinite(Number(liveStatementNetWork)) &&
    Number(liveStatementNetWork) <= 0
  ) {
    return {
      allowed: false,
      reason: 'کارکرد ریالی مشمول تعدیل برای این صورت‌وضعیت صفر است؛ امکان ارسال یا تصویب سند تعدیل وجود ندارد.',
    };
  }

  // H5-4: Legal coefficient ceiling & UNAUTHORIZED_DELAY cap enforcement
  const cbsCfg = project
    ? resolveCbsAdjustmentConfig(project, adjustment, { enforceContractTerms: true })
    : null;
  const coeff = Number(
    adjustment.coefficient ?? (cbsCfg ? cbsCfg.suggestedDefaultCoeff : 0.95),
  );
  if (!Number.isFinite(coeff) || coeff <= 0 || coeff > 1) {
    return {
      allowed: false,
      reason: 'ضریب تعدیل ثبت‌شده نامعتبر است و باید بزرگ‌تر از صفر و حداکثر ۱.۰ باشد.',
    };
  }
  if (
    adjustment.delayType === 'UNAUTHORIZED_DELAY' &&
    (!cbsCfg || cbsCfg.mode !== 'CBS_FORMULA_EPC') &&
    coeff > 0.95
  ) {
    return {
      allowed: false,
      reason: 'در وضعیت تاخیر غیرمجاز (روش شاخصی)، ضریب تعدیل نمی‌تواند از ۰.۹۵ بیشتر باشد.',
    };
  }

  // H5-5: Authoritative contract deadline / EOT delay-status gate (matches server-side check)
  if (project && linkedStatement) {
    const delayEval = evaluateStatementDelayStatus(project, linkedStatement, {
      variations,
      delayClaims,
    });
    if (
      delayEval.status === 'UNAUTHORIZED_DELAY' &&
      adjustment.delayType !== 'UNAUTHORIZED_DELAY'
    ) {
      return {
        allowed: false,
        reason: `طبق تاریخ پایان قانونی پیمان (${delayEval.extendedEndDate || '---'})، این صورت‌وضعیت در بازه تاخیر غیرمجاز است؛ ابتدا وضعیت سند را به «تاخیر غیرمجاز» تغییر داده و شاخص سقف مجاز (I_cap) را ثبت کنید.`,
      };
    }
  }

  const totalDays = Number(adjustment.totalDays || 0);
  if (!Number.isFinite(totalDays) || totalDays <= 0) {
    return {
      allowed: false,
      reason: 'تعداد کل روزهای دوره کارکرد تعدیل باید بزرگ‌تر از صفر باشد.',
    };
  }

  const periods = Array.isArray(adjustment.periods) ? adjustment.periods : [];
  if (periods.length === 0) {
    return {
      allowed: false,
      reason: 'حداقل یک دوره شاخص در جدول محاسبات تعدیل الزامی است.',
    };
  }

  if (adjustment.isMultiPeriod) {
    const sumDays = periods.reduce((acc: number, p: any) => acc + (Number(p?.days) || 0), 0);
    if (sumDays !== totalDays) {
      return {
        allowed: false,
        reason: `مجموع روزهای سه‌ماهه‌ها (${sumDays.toLocaleString('fa-IR')}) با کل روزهای دوره کارکرد (${totalDays.toLocaleString('fa-IR')}) برابر نیست.`,
      };
    }
  }

  let totalIndicesCount = 0;
  for (const p of periods) {
    const idxList = Array.isArray(p?.indices) ? p.indices : [];
    totalIndicesCount += idxList.length;
    for (const idx of idxList) {
      if (!Number.isFinite(Number(idx?.baseIndex)) || Number(idx?.baseIndex) <= 0) {
        return {
          allowed: false,
          reason: `شاخص مبنا (I₀) در فصل ${idx?.chapterCode || '---'} نامعتبر است و باید بزرگ‌تر از صفر باشد.`,
        };
      }
      if (!Number.isFinite(Number(idx?.performanceIndex)) || Number(idx?.performanceIndex) <= 0) {
        return {
          allowed: false,
          reason: `شاخص دوره کارکرد (I) در فصل ${idx?.chapterCode || '---'} نامعتبر است و باید بزرگ‌تر از صفر باشد.`,
        };
      }
      if (
        adjustment.delayType === 'UNAUTHORIZED_DELAY' &&
        (idx?.capIndex === undefined || !Number.isFinite(Number(idx?.capIndex)) || Number(idx?.capIndex) <= 0)
      ) {
        return {
          allowed: false,
          reason: `در وضعیت تاخیر غیرمجاز (بند ۱-۸)، شاخص سقف مجاز (I_cap) برای فصل ${idx?.chapterCode || '---'} باید بزرگ‌تر از صفر باشد.`,
        };
      }
    }
  }

  if (totalIndicesCount === 0) {
    return {
      allowed: false,
      reason: 'هیچ فصل یا ردیف شاخصی در جدول محاسبات این تعدیل ثبت نشده است.',
    };
  }

  // 2. Out-of-Sync Statement Net Work Gate (blocks external send, approval, and final freeze on stale figures)
  const syncCheckedActions = new Set([
    'SEND_TO_CONSULTANT',
    'SEND_TO_EMPLOYER',
    'APPROVE',
    'APPROVE_INTERNAL',
    'FINAL_APPROVE',
  ]);
  if (
    syncCheckedActions.has(action) &&
    adjustment.recordedStatementNetAmount !== undefined &&
    liveStatementNetWork !== null &&
    liveStatementNetWork !== undefined &&
    Number.isFinite(Number(liveStatementNetWork))
  ) {
    const recordedNet = Math.round(Number(adjustment.recordedStatementNetAmount));
    const liveNet = Math.round(Number(liveStatementNetWork));
    if (Math.abs(recordedNet - liveNet) > 10) {
      return {
        allowed: false,
        reason: `مبلغ کارکرد صورت‌وضعیت مرجع (${liveNet.toLocaleString('fa-IR')} ریال) با مبلغ مبنای ثبت‌شده در این تعدیل (${recordedNet.toLocaleString('fa-IR')} ریال) مغایرت دارد. ابتدا دکمه «همگام‌سازی» را اجرا کنید.`,
      };
    }
  }

  const adjType = String(adjustment.adjustmentType || 'FINAL').trim().toUpperCase();

  // 3. Linked Statement Employer-Approval Gate for FINAL adjustments on FINAL_APPROVE
  if (action === 'FINAL_APPROVE' && adjType === 'FINAL') {
    if (!linkedStatement) {
      return {
        allowed: false,
        reason: 'صورت‌وضعیت کارکرد مرجع این تعدیل یافت نشد و امکان تایید نهایی وجود ندارد.',
      };
    }
    if (!isStatementEmployerApproved(linkedStatement)) {
      return {
        allowed: false,
        reason: `امکان تایید نهایی تعدیل قطعی وجود ندارد؛ ابتدا صورت‌وضعیت کارکرد مرجع (شماره ${linkedStatement.number || '---'}) باید به تایید نهایی کارفرما برسد.`,
      };
    }
  }

  // 4. Approved Provisional Deduction Reconciliation Gate for FINAL / DIFFERENTIAL adjustments
  const provisionalCheckedActions = new Set([
    'SEND_TO_CONSULTANT',
    'SEND_TO_EMPLOYER',
    'FINAL_APPROVE',
  ]);
  if (
    provisionalCheckedActions.has(action) &&
    (adjType === 'FINAL' || adjType === 'DIFFERENTIAL')
  ) {
    const approvedProvisionalSum = allProjectAdjustments
      .filter(
        (a: any) =>
          a &&
          a.id !== adjustment.id &&
          !isDocumentArchived(a) &&
          a.statementId === adjustment.statementId &&
          String(a.adjustmentType || '').trim().toUpperCase() === 'PROVISIONAL' &&
          isAdjustmentRecordApproved(a),
      )
      .reduce((sum: number, a: any) => sum + resolveAdjustmentNetAmount(a), 0);

    const expectedDeducted = Math.round(approvedProvisionalSum);
    const actualDeducted = Math.round(Number(adjustment.deductedProvisionalAmount || 0));
    if (Math.abs(actualDeducted - expectedDeducted) > 10) {
      return {
        allowed: false,
        reason: `جمع تعدیل‌های علی‌الحساب مصوب این صورت‌وضعیت (${expectedDeducted.toLocaleString('fa-IR')} ریال) با مبلغ کسر علی‌الحساب ثبت‌شده در این سند (${actualDeducted.toLocaleString('fa-IR')} ریال) مغایرت دارد. ابتدا در فرم ویرایش تعدیل، کسر علی‌الحساب را تطبیق دهید.`,
      };
    }
  }

  return { allowed: true };
};




