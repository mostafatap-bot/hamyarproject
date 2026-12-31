import { Project, ContractRevision, ContractWarranty } from '../types';
import { getTodayShamsi, parseShamsiDate, jalaliToDayNumber, addDaysToShamsiDate } from '../utils/dateUtils';
import { CanonicalContractType, normalizeContractType } from './contractAccessGuard';
import { ContractGovernanceService } from './contractGovernanceService';
import { SystemUser } from '../systemAdminTypes';
import {
  DEFAULT_CONTRACT_TAX_PERCENT,
  compareStatementsSequence,
  getCanonicalStatementGrossAmount,
  isAdjustmentRecordApproved,
  isDocumentArchived,
  isProjectAdjustmentDisabled,
  isStatementActiveInChain,
  isStatementEmployerApproved,
  resolveAdjustmentNetAmount,
  resolveCbsAdjustmentConfig,
} from './financialCalculationEngine';
import { resolveCostPlusNodeFeeInfo, resolveEffectiveGmpCeiling } from '../utils/cbsSync';

export interface WarrantyExpiryAlertItem {
  warrantyId: string;
  projectId: string;
  projectTitle: string;
  contractNumber: string;
  title: string;
  number: string;
  expiryDate: string;
  daysRemaining: number;
  severity: 'EXPIRED' | 'URGENT' | 'WARNING';
}

export interface ProjectWarrantyHealth {
  totalCount: number;
  activeCount: number;
  expiredCount: number;
  urgentCount: number; // 1..15 days
  warningCount: number; // 16..30 days
  alerts: WarrantyExpiryAlertItem[];
}

export interface ContractLegalFinancials {
  canonicalType: CanonicalContractType;
  legalFrameworkLabel: string;
  legalShortBadge: string;
  maxVariationCeilingPct: number;
  showClauseC10: boolean;
  isAdjustmentAllowed: boolean;
  adjustmentRegimeLabel: string;
  adjustmentRegimeShortBadge: string;

  initialBudget: number;
  baseBudget: number;
  revisionsDelta: number;
  approvedRevisionsCount: number;
  pendingRevisionsCount: number;
  pendingRevisionsDelta: number;
  positiveRevs: number;
  negativeRevs: number;
  newWorkDelta: number;
  adjustmentDelta: number;
  currentCeiling: number;

  positivePct: number;
  negativePct: number;
  newWorkPct: number;
  netPct: number;
  maxCeiling25: number;
  minFloor25: number;
  maxAllowedCeiling: number;
  minAllowedFloor: number;

  // Cost-Plus specific GMP & Revolving Fund metrics
  gmpCeiling: number;
  gmpUtilizationPct: number;
  revolvingFundAmount: number;
  managementFeePercent: number;
  fixedMonthlyFeeAmount: number;
  deductionsOnFeeOnly?: boolean;
  statutoryDeductionBase?: number;

  // Legal breach flags (backward compatible aliases kept)
  isNewWorkOver10: boolean;
  isOver25: boolean;
  isNear25: boolean;
  ceilingUsagePct: number;
  ceilingSummaryText: string;

  // Certified vs In-Progress Statement Work
  certifiedWork: number;
  inProgressWork: number;
  remainingBacklog: number;

  // Separated Statutory Bonds, Retentions, Insurance & VAT (Articles 34, 35, 36, 38 + VAT)
  advancePct: number;
  advanceAmount: number;
  performanceBondPct: number; // Article 34 (ضمانت‌نامه انجام تعهدات)
  performanceBondAmount: number;
  retentionPct: number; // Article 35 (کسور سپرده حسن انجام کار — 10%)
  retentionAmount: number;
  insurancePct: number; // Article 38 (بیمه تامین اجتماعی — نرخ مؤثر وزن‌دار برای CBS در صورت تعریف E/P/C)
  insuranceAmount: number;
  flatInsurancePct?: number;
  isWeightedEpcInsurance?: boolean;
  insuranceBreakdown?: {
    engineeringBase: number;
    engineeringRate: number;
    engineeringInsurance: number;
    procurementBase: number;
    procurementRate: number;
    procurementInsurance: number;
    constructionBase: number;
    constructionRate: number;
    constructionInsurance: number;
    otherBase: number;
    otherRate: number;
    otherInsurance: number;
  };
  hasNonMonotonicCbsStatement?: boolean;
  vatPct: number; // Value-Added Tax (+10% added on top of gross, separate from deductions)
  vatAmount: number;
  taxPct: number;
  taxAmount: number;
}

const getSignedShamsiDayDiff = (fromStr?: string, toStr?: string): number | null => {
  if (!fromStr || !toStr) return null;
  const p1 = parseShamsiDate(fromStr);
  const p2 = parseShamsiDate(toStr);
  if (!p1 || !p2) return null;
  return jalaliToDayNumber(p2.year, p2.month, p2.day) - jalaliToDayNumber(p1.year, p1.month, p1.day);
};

export const isStatementFinallyApproved = (stmt: any): boolean => {
  if (!stmt || typeof stmt !== 'object') return false;
  if (stmt.isArchived || stmt.isSuperseded === true) return false;
  if (isStatementEmployerApproved(stmt)) return true;
  const status = String(stmt.status || '').trim().toUpperCase();
  const wf = String(stmt.workflowStatus || '').trim().toUpperCase();
  if (status === 'REJECTED' || wf === 'REJECTED') return false;
  const approvedSet = new Set([
    'APPROVED',
    'APPROVED_BY_EMPLOYER',
    'FINAL_APPROVED',
    'APPROVED_FINAL',
    'EMPLOYER_APPROVED',
    'PAID',
    'SETTLED',
    'CONFIRMED',
  ]);
  return approvedSet.has(status) || approvedSet.has(wf) || Boolean(stmt.employerApprovedAt);
};

export const isRevisionApproved = (rev: Partial<ContractRevision> | null | undefined): boolean => {
  if (!rev) return false;
  const st = String(rev.status || 'APPROVED').trim().toUpperCase();
  return st === 'APPROVED' || st === 'FINAL_APPROVED';
};

export const evaluateProjectWarranties = (
  p: Project,
  todayShamsi?: string
): ProjectWarrantyHealth => {
  const today = todayShamsi || getTodayShamsi();
  const list: ContractWarranty[] = Array.isArray(p.warranties) ? p.warranties : [];
  let activeCount = 0;
  let expiredCount = 0;
  let urgentCount = 0;
  let warningCount = 0;
  const alerts: WarrantyExpiryAlertItem[] = [];

  const getWarrantyLabelFa = (w: ContractWarranty): string => {
    const legacyTitle = (w as any).title;
    if (legacyTitle) return String(legacyTitle);
    if (w.description && w.description.trim()) return w.description.trim();
    switch (w.type) {
      case 'PERFORMANCE_BOND':
        return 'ضمانت‌نامه انجام تعهدات';
      case 'ADVANCE_PAYMENT':
        return 'ضمانت‌نامه پیش‌پرداخت';
      case 'BID_BOND':
        return 'ضمانت‌نامه شرکت در مناقصه';
      case 'RETAINAGE':
        return 'ضمانت‌نامه استرداد کسور حسن انجام کار';
      case 'INSURANCE_CAR':
        return 'بیمه‌نامه تمام خطر پیمانکاران (CAR)';
      case 'THIRD_PARTY_INSURANCE':
        return 'بیمه‌نامه مسئولیت مدنی و شخص ثالث';
      default:
        return 'ضمانت‌نامه / بیمه‌نامه';
    }
  };

  list.forEach((w) => {
    const st = String(w.status || 'ACTIVE').toUpperCase();
    if (st === 'RELEASED') return;
    activeCount++;
    const days = getSignedShamsiDayDiff(today, w.expiryDate);
    const label = getWarrantyLabelFa(w);
    const refNo = w.referenceNumber || (w as any).number || '—';
    if (st === 'EXPIRED' || (days !== null && days <= 0)) {
      expiredCount++;
      alerts.push({
        warrantyId: w.id,
        projectId: p.id,
        projectTitle: p.title,
        contractNumber: p.contractNumber || `PRJ-${p.id}`,
        title: label,
        number: refNo,
        expiryDate: w.expiryDate || '—',
        daysRemaining: days ?? 0,
        severity: 'EXPIRED',
      });
    } else if (days !== null && days <= 15) {
      urgentCount++;
      alerts.push({
        warrantyId: w.id,
        projectId: p.id,
        projectTitle: p.title,
        contractNumber: p.contractNumber || `PRJ-${p.id}`,
        title: label,
        number: refNo,
        expiryDate: w.expiryDate || '—',
        daysRemaining: days,
        severity: 'URGENT',
      });
    } else if (days !== null && days <= 30) {
      warningCount++;
      alerts.push({
        warrantyId: w.id,
        projectId: p.id,
        projectTitle: p.title,
        contractNumber: p.contractNumber || `PRJ-${p.id}`,
        title: label,
        number: refNo,
        expiryDate: w.expiryDate || '—',
        daysRemaining: days,
        severity: 'WARNING',
      });
    }
  });

  alerts.sort((a, b) => a.daysRemaining - b.daysRemaining);

  return {
    totalCount: list.length,
    activeCount,
    expiredCount,
    urgentCount,
    warningCount,
    alerts,
  };
};

export interface LegalCalculationSources {
  cbsStatements?: any[];
  cbsNodes?: any[];
  regularStatements?: any[];
  variations?: any[];
  adjustments?: any[];
}

export const computeContractLegalFinancials = (
  p: Project,
  sources: LegalCalculationSources = {}
): ContractLegalFinancials => {
  const canonicalType = normalizeContractType(p.contractType);
  const initialBudget = Number(p.initialBudget || 0);
  const baseBudget = Number(p.baseBudget || p.initialBudget || 0);

  const allRevs = Array.isArray(p.revisions) ? p.revisions : [];
  const approvedRevs = allRevs.filter((r) => isRevisionApproved(r));
  const pendingRevs = allRevs.filter((r) => {
    const st = String(r.status || '').trim().toUpperCase();
    return st === 'DRAFT' || st === 'UNDER_REVIEW' || st === 'PENDING' || st === 'PENDING_APPROVAL';
  });

  // Only APPROVED revisions affect legal contract ceiling & variation limits
  const revisionsDelta = approvedRevs.reduce((s, r) => s + Number(r.amountDifference || 0), 0);
  const pendingRevisionsDelta = pendingRevs.reduce((s, r) => s + Number(r.amountDifference || 0), 0);

  // Price Adjustment (تعدیل آحادبها) is always excluded from quantity-variation ceilings
  const quantityRevs = approvedRevs.filter((r) => r.type !== 'PRICE_ADJUSTMENT');
  const positiveRevs = quantityRevs
    .filter((r) => Number(r.amountDifference || 0) > 0)
    .reduce((s, r) => s + Number(r.amountDifference || 0), 0);
  const negativeRevs = Math.abs(
    quantityRevs
      .filter((r) => Number(r.amountDifference || 0) < 0)
      .reduce((s, r) => s + Number(r.amountDifference || 0), 0)
  );
  const approvedAdjustmentDocs = Array.isArray(sources.adjustments)
    ? sources.adjustments.filter(
        (a: any) =>
          a &&
          !isDocumentArchived(a) &&
          String(a.projectId ?? '') === String(p.id ?? '') &&
          isAdjustmentRecordApproved(a),
      )
    : [];
  const approvedStatementAdjustmentsDelta = Array.isArray(sources.adjustments)
    ? approvedAdjustmentDocs.reduce(
        (sum: number, a: any) => sum + resolveAdjustmentNetAmount(a),
        0,
      )
    : Number((p as any).approvedAdjustmentAmount || 0);

  // Deduplicate PRICE_ADJUSTMENT revisions against approved AdjustmentTab records to prevent double-counting
  const approvedAdjIds = new Set(
    approvedAdjustmentDocs.map((a: any) => String(a.id || '').trim()).filter(Boolean)
  );
  const approvedAdjNums = new Set(
    approvedAdjustmentDocs
      .map((a: any) => String(a.number || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const approvedAdjAmounts = approvedAdjustmentDocs.map((a: any) =>
    Math.round(resolveAdjustmentNetAmount(a))
  );
  const revAdjustmentDelta = approvedRevs
    .filter((r) => {
      if (r.type !== 'PRICE_ADJUSTMENT') return false;
      if (approvedAdjustmentDocs.length === 0) return true;
      const revSource = String((r as any).source || '').trim().toUpperCase();
      if (revSource === 'ADJUSTMENT_TAB' || revSource === 'HAMYAR_ADJUSTMENTS') return false;
      const refAdjId = String((r as any).linkedAdjustmentId || (r as any).adjustmentId || (r as any).referenceId || '').trim();
      if (refAdjId && approvedAdjIds.has(refAdjId)) return false;
      const revDocNo = String((r as any).documentNumber || (r as any).number || '').trim().toLowerCase();
      if (revDocNo && approvedAdjNums.has(revDocNo)) return false;
      const revAmt = Math.round(Number(r.amountDifference || 0));
      if (revAmt !== 0 && approvedAdjAmounts.some((amt) => amt === revAmt)) return false;
      return true;
    })
    .reduce((s, r) => s + Number(r.amountDifference || 0), 0);
  const adjustmentDisabled = isProjectAdjustmentDisabled(p);
  const adjustmentDelta = adjustmentDisabled ? 0 : revAdjustmentDelta + approvedStatementAdjustmentsDelta;

  // Clause C (10% new prices) for UNIT_PRICE: combine approved SCOPE_CHANGE revisions with approved new-price variation orders
  const revNewWorkDelta = approvedRevs
    .filter((r) => r.type === 'SCOPE_CHANGE')
    .reduce((s, r) => s + Math.max(0, Number(r.amountDifference || 0)), 0);

  let variationNewPriceDelta = 0;
  if (canonicalType === 'UNIT_PRICE' && Array.isArray(sources.variations)) {
    sources.variations.forEach((v: any) => {
      if (!v || v.isArchived) return;
      const vStatus = String(v.status || '').toUpperCase();
      if (vStatus !== 'APPROVED' && vStatus !== 'FINAL_APPROVED') return;
      if (Array.isArray(v.items)) {
        v.items.forEach((it: any) => {
          const isNewPrice =
            Boolean(it?.isNewPrice) ||
            Boolean(it?.isStarred) ||
            String(it?.itemType || '').toUpperCase() === 'STARRED' ||
            String(it?.itemType || '').toUpperCase() === 'NEW_PRICE' ||
            String(it?.code || '').includes('*');
          if (isNewPrice) {
            const diffAmt = Number(it.diffAmount ?? it.totalPrice ?? (Number(it.newQuantity || it.quantity || 0) * Number(it.unitPrice || 0)));
            if (diffAmt > 0) variationNewPriceDelta += diffAmt;
          }
        });
      }
    });
  }

  const newWorkDelta = Math.max(revNewWorkDelta, variationNewPriceDelta);
  const currentCeiling = Math.max(0, initialBudget + revisionsDelta);

  const positivePct = initialBudget > 0 ? Number(((positiveRevs / initialBudget) * 100).toFixed(1)) : 0;
  const negativePct = initialBudget > 0 ? Number(((negativeRevs / initialBudget) * 100).toFixed(1)) : 0;
  const newWorkPct = initialBudget > 0 ? Number(((newWorkDelta / initialBudget) * 100).toFixed(1)) : 0;
  const netPct = initialBudget > 0 ? Number(((revisionsDelta / initialBudget) * 100).toFixed(1)) : 0;

  // Statement Certified Work (STRICTLY APPROVED, excluding archived/superseded/rejected) vs In-Progress Work
  const cbsStmts = (sources.cbsStatements || []).filter(
    (s: any) => s && !s.isArchived && s.isSuperseded !== true && isStatementActiveInChain(s),
  );
  const cbsNodes = sources.cbsNodes || [];
  const regStmts = (sources.regularStatements || []).filter(
    (s: any) => s && !s.isArchived && s.isSuperseded !== true && isStatementActiveInChain(s),
  );

  const isCostPlusContract = canonicalType === 'COST_PLUS';
  const cbsParentIdSet = new Set(
    cbsNodes.map((n: any) => String(n?.parentId || '').trim()).filter(Boolean),
  );
  const cbsNodeById = new Map<string, any>();
  cbsNodes.forEach((n: any) => {
    if (n?.id) cbsNodeById.set(String(n.id).trim(), n);
  });

  const hasExplicitCostPlusCumFee = (s: any): boolean => {
    const snap = s?.financialSnapshot;
    if (
      snap &&
      Number.isFinite(Number(snap.cumulativeEffectiveGrossAmount)) &&
      Number(snap.cumulativeEffectiveGrossAmount) > 0
    ) {
      return true;
    }
    if (
      snap &&
      Number.isFinite(Number(snap.cumulativeManagementFeeAmount ?? snap.cumulativeManagementFee))
    ) {
      return true;
    }
    if (
      Number.isFinite(Number(s?.cumulativeEffectiveGrossAmount)) &&
      Number(s.cumulativeEffectiveGrossAmount) > 0
    ) {
      return true;
    }
    if (Number.isFinite(Number(s?.cumulativeManagementFeeAmount ?? s?.cumulativeManagementFee))) {
      return true;
    }
    return false;
  };

  const computeCostPlusStmtPeriodFee = (s: any): number => {
    const snap = s?.financialSnapshot;
    const explicitSnapFee = Number(snap?.managementFeeAmount);
    if (Number.isFinite(explicitSnapFee) && explicitSnapFee > 0) {
      return Math.round(explicitSnapFee);
    }
    const explicitTopFee = Number(s?.managementFeeAmount ?? s?.feeAmount);
    if (Number.isFinite(explicitTopFee) && explicitTopFee > 0) {
      return Math.round(explicitTopFee);
    }
    let feeSum = 0;
    (Array.isArray(s?.values) ? s.values : []).forEach((v: any) => {
      const cid = String(v?.cbsId || v?.cbsNodeId || '').trim();
      const node = cbsNodeById.get(cid);
      if (!node || cbsParentIdSet.has(cid)) return;
      const pct = Number(v?.currentProgressPercent || 0);
      const bgt = Number(node.directCostAmount ?? node.budget ?? 0);
      if (pct > 0 && bgt > 0) {
        const feePct = resolveCostPlusNodeFeeInfo(node, p).feePercent;
        feeSum += ((pct / 100) * bgt * feePct) / 100;
      }
    });
    return Math.round(feeSum);
  };

  const buildLegacyCostPlusCumFeeMap = (list: any[]): Map<string, number> => {
    const map = new Map<string, number>();
    if (!isCostPlusContract || list.length === 0) return map;
    const sorted = [...list].sort(compareStatementsSequence);
    let runningFee = 0;
    for (const st of sorted) {
      const stKey = String(st?.id || '').trim();
      const statusUpper = String(st?.status || '').trim().toUpperCase();
      const isCountable =
        statusUpper !== 'DRAFT' && statusUpper !== 'REJECTED' && statusUpper !== 'REVISED';
      const periodFee = computeCostPlusStmtPeriodFee(st);
      const cumFeeForThis = runningFee + periodFee;
      if (stKey) map.set(stKey, Math.round(cumFeeForThis));
      if (isCountable) runningFee += periodFee;
    }
    return map;
  };

  const legacyCbsCumFeeById = buildLegacyCostPlusCumFeeMap(cbsStmts);
  const legacyRegCumFeeById = buildLegacyCostPlusCumFeeMap(regStmts);

  const calcCbsStmtAmount = (s: any, cumFeeMap: Map<string, number> = legacyCbsCumFeeById): number => {
    if (isCostPlusContract && !hasExplicitCostPlusCumFee(s)) {
      const snap = s?.financialSnapshot;
      const directCum = Number(
        snap && Number.isFinite(Number(snap.cumulativeGrossAmount))
          ? snap.cumulativeGrossAmount
          : s?.cumulativeAmount ?? 0,
      );
      const cumFee = cumFeeMap.get(String(s?.id || '').trim()) || 0;
      if (Number.isFinite(directCum) && directCum > 0) {
        return Math.round(directCum + cumFee);
      }
      let sum = 0;
      (Array.isArray(s?.values) ? s.values : []).forEach((v: any) => {
        const cid = String(v?.cbsId || v?.cbsNodeId || '').trim();
        const node = cbsNodeById.get(cid);
        if (node && !cbsParentIdSet.has(cid)) {
          const bgt = Number(node.directCostAmount ?? node.budget ?? 0);
          const feePct = resolveCostPlusNodeFeeInfo(node, p).feePercent;
          const cumPct =
            Number(v?.previousProgressPercent || 0) + Number(v?.currentProgressPercent || 0);
          sum += (cumPct / 100) * bgt * (1 + feePct / 100);
        }
      });
      if (sum > 0) return Math.round(sum);
    }

    const direct = getCanonicalStatementGrossAmount(s);
    if (direct > 0) return direct;
    let sum = 0;
    (s.values || []).forEach((v: any) => {
      const cid = String(v?.cbsId || v?.cbsNodeId || '').trim();
      const node = cbsNodeById.get(cid);
      if (node && !cbsParentIdSet.has(cid)) {
        const feeMult = isCostPlusContract
          ? 1 + resolveCostPlusNodeFeeInfo(node, p).feePercent / 100
          : 1;
        sum += ((Number(v.currentProgressPercent) || 0) / 100) * (Number(node.budget) || 0) * feeMult;
      }
    });
    return Math.round(sum);
  };

  let certifiedWork = 0;
  let maxAllStatementsWork = 0;
  let hasNonMonotonicCbsStatement = false;

  if (cbsStmts.length > 0) {
    const approvedCbs = cbsStmts.filter(isStatementFinallyApproved);
    if (approvedCbs.length > 0) {
      certifiedWork = Math.max(...approvedCbs.map((s) => calcCbsStmtAmount(s, legacyCbsCumFeeById)), 0);
    }
    const unapprovedCbs = cbsStmts.filter((s) => !isStatementFinallyApproved(s));
    if (
      certifiedWork > 0 &&
      unapprovedCbs.some((s) => {
        const amt = calcCbsStmtAmount(s, legacyCbsCumFeeById);
        return amt > 0 && amt < certifiedWork;
      })
    ) {
      hasNonMonotonicCbsStatement = true;
    }
    maxAllStatementsWork = Math.max(...cbsStmts.map((s) => calcCbsStmtAmount(s, legacyCbsCumFeeById)), 0);
  }
  if (certifiedWork === 0 && regStmts.length > 0) {
    const calcRegAmt = (s: any) =>
      isCostPlusContract
        ? calcCbsStmtAmount(s, legacyRegCumFeeById)
        : getCanonicalStatementGrossAmount(s);
    const approvedReg = regStmts.filter(isStatementFinallyApproved);
    if (approvedReg.length > 0) {
      certifiedWork = Math.max(...approvedReg.map(calcRegAmt), 0);
    }
    maxAllStatementsWork = Math.max(
      maxAllStatementsWork,
      ...regStmts.map(calcRegAmt),
      0,
    );
  }

  const inProgressWork = Math.max(0, maxAllStatementsWork - certifiedWork);

  // Contract-type-specific legal rules (4 Iranian contract patterns)
  let legalFrameworkLabel = 'ماده ۲۹ نشریه ۴۳۱۱ (سقف ±۲۵٪ و بند ج ۱۰٪)';
  let legalShortBadge = 'ماده ۲۹ (±۲۵٪)';
  let maxVariationCeilingPct = 25;
  let showClauseC10 = true;
  let isAdjustmentAllowed = !adjustmentDisabled;
  let adjustmentRegimeLabel = 'تعدیل آحاد بها (بخشنامه ۱۷۳۰۷۳/۱۰۱)';
  let adjustmentRegimeShortBadge = 'تعدیل آحاد بها';

  const rawGmpCeiling = Number(p.costPlusTerms?.gmpCeiling || 0);
  const gmpCeiling = resolveEffectiveGmpCeiling(p);
  const revolvingFundAmount = Number(p.costPlusTerms?.revolvingFundAmount || 0);
  const managementFeePercent = Number(p.costPlusTerms?.baseManagementFeePercent ?? 12);
  const fixedMonthlyFeeAmount = Number(p.costPlusTerms?.fixedMonthlyFeeAmount || 0);
  const effectiveGmp = gmpCeiling > 0 ? gmpCeiling : currentCeiling;
  const gmpUtilizationPct =
    effectiveGmp > 0 ? Number(((certifiedWork / effectiveGmp) * 100).toFixed(1)) : 0;

  let isNewWorkOver10 = false;
  let isOver25 = false;
  let isNear25 = false;
  let ceilingUsagePct = 0;
  let ceilingSummaryText = '';

  if (canonicalType === 'UNIT_PRICE') {
    legalFrameworkLabel = 'ماده ۲۹ شرایط عمومی پیمان (نشریه ۴۳۱۱)';
    legalShortBadge = 'ماده ۲۹ (±۲۵٪)';
    maxVariationCeilingPct = 25;
    showClauseC10 = true;
    isAdjustmentAllowed = !adjustmentDisabled;
    adjustmentRegimeLabel = adjustmentDisabled
      ? 'فهرست‌بها — بدون تعدیل'
      : 'تعدیل آحاد بها (بخشنامه ۱۷۳۰۷۳/۱۰۱)';
    adjustmentRegimeShortBadge = adjustmentDisabled ? 'بدون تعدیل' : 'تعدیل آحاد بها';
    isNewWorkOver10 = newWorkPct > 10;
    isOver25 = positivePct > 25 || negativePct > 25 || isNewWorkOver10;
    isNear25 = !isOver25 && (positivePct >= 20 || negativePct >= 20 || newWorkPct >= 8);
    ceilingUsagePct = Math.min(100, (Math.max(positivePct, negativePct) / 25) * 100);
    ceilingSummaryText = `${positivePct}٪ از ۲۵٪`;
  } else if (canonicalType === 'CBS') {
    maxVariationCeilingPct = Number((p as any).cbsTerms?.maxVariationCeilingPercent ?? 20);
    legalFrameworkLabel = `ماده ۲۲ نشریه ۵۴۹۰ (تغییر محدوده EPC تا ±${maxVariationCeilingPct}٪)`;
    legalShortBadge = `EPC (±${maxVariationCeilingPct}٪)`;
    showClauseC10 = false;
    isAdjustmentAllowed = !adjustmentDisabled;
    if (adjustmentDisabled) {
      adjustmentRegimeLabel = 'EPC/CBS مقطوع — بدون تعدیل';
      adjustmentRegimeShortBadge = 'EPC مقطوع';
    } else {
      const cbsAdjCfg = resolveCbsAdjustmentConfig(p);
      if (cbsAdjCfg.mode === 'CBS_FORMULA_EPC') {
        adjustmentRegimeLabel = 'تعدیل فرمولی EPC (نشریه ۵۴۹۰)';
        adjustmentRegimeShortBadge = 'تعدیل فرمولی EPC';
      } else {
        adjustmentRegimeLabel = 'تعدیل شاخصی ساختار شکست (CBS)';
        adjustmentRegimeShortBadge = 'تعدیل شاخصی CBS';
      }
    }
    isNewWorkOver10 = false;
    isOver25 = positivePct > maxVariationCeilingPct || negativePct > maxVariationCeilingPct;
    isNear25 =
      !isOver25 &&
      (positivePct >= maxVariationCeilingPct * 0.8 || negativePct >= maxVariationCeilingPct * 0.8);
    ceilingUsagePct =
      maxVariationCeilingPct > 0
        ? Math.min(100, (Math.max(positivePct, negativePct) / maxVariationCeilingPct) * 100)
        : 0;
    ceilingSummaryText = `${positivePct}٪ از ${maxVariationCeilingPct}٪ (EPC)`;
  } else if (canonicalType === 'LUMP_SUM') {
    maxVariationCeilingPct = Number(p.lumpSumTerms?.maxVariationCeilingPercent ?? 10);
    legalFrameworkLabel = `بخشنامه ۶۴۰۵ سرجمع (سقف تغییر کار ±${maxVariationCeilingPct}٪)`;
    legalShortBadge = `سرجمع (±${maxVariationCeilingPct}٪)`;
    showClauseC10 = false;
    isAdjustmentAllowed = !adjustmentDisabled;
    if (adjustmentDisabled) {
      adjustmentRegimeLabel = 'سرجمع مقطوع — بدون تعدیل (بخشنامه ۶۴۰۵)';
      adjustmentRegimeShortBadge = 'سرجمع مقطوع';
    } else {
      const lsAdjCfg = resolveCbsAdjustmentConfig(p);
      if (lsAdjCfg.mode === 'CBS_FORMULA_EPC') {
        adjustmentRegimeLabel = 'تعدیل فرمولی سرجمع (بخشنامه ۶۴۰۵)';
        adjustmentRegimeShortBadge = 'تعدیل فرمولی سرجمع';
      } else {
        adjustmentRegimeLabel = 'تعدیل شاخصی سرجمع (بخشنامه ۶۴۰۵)';
        adjustmentRegimeShortBadge = 'تعدیل شاخصی سرجمع';
      }
    }
    isNewWorkOver10 = false;
    isOver25 = positivePct > maxVariationCeilingPct || negativePct > maxVariationCeilingPct;
    isNear25 =
      !isOver25 &&
      (positivePct >= maxVariationCeilingPct * 0.8 || negativePct >= maxVariationCeilingPct * 0.8);
    ceilingUsagePct =
      maxVariationCeilingPct > 0
        ? Math.min(100, (Math.max(positivePct, negativePct) / maxVariationCeilingPct) * 100)
        : 0;
    ceilingSummaryText = `${positivePct}٪ از ${maxVariationCeilingPct}٪ (سرجمع)`;
  } else {
    // COST_PLUS (مدیریت پیمان)
    maxVariationCeilingPct = 0;
    legalFrameworkLabel = 'کنترل سقف تضمین‌شده (GMP) و تنخواه‌گردان مدیریت پیمان';
    legalShortBadge = gmpCeiling > 0 ? 'سقف GMP' : 'مدیریت پیمان';
    showClauseC10 = false;
    isAdjustmentAllowed = false; // Open-book real invoice contracts never get Nashriyeh 4311 price-index adjustment
    adjustmentRegimeLabel = 'مدیریت پیمان (فاقد تعدیل شاخصی)';
    adjustmentRegimeShortBadge = 'مدیریت پیمان (بدون تعدیل)';
    isNewWorkOver10 = false;
    isOver25 = gmpCeiling > 0 && certifiedWork > gmpCeiling;
    isNear25 = !isOver25 && gmpCeiling > 0 && gmpUtilizationPct >= 88;
    ceilingUsagePct = Math.min(100, gmpUtilizationPct);
    ceilingSummaryText =
      gmpCeiling > 0
        ? `${gmpUtilizationPct}٪ از سقف GMP`
        : fixedMonthlyFeeAmount > 0
          ? `کارمزد ${managementFeePercent}٪ + ثابت ماهانه`
          : `کارمزد ${managementFeePercent}٪`;
  }

  const effectiveCeilingPct = Number.isFinite(maxVariationCeilingPct)
    ? maxVariationCeilingPct
    : canonicalType === 'CBS'
      ? 20
      : 25;
  const maxAllowedCeiling =
    canonicalType === 'COST_PLUS' && gmpCeiling > 0
      ? gmpCeiling
      : Math.round(initialBudget * (1 + effectiveCeilingPct / 100));
  const minAllowedFloor =
    canonicalType === 'COST_PLUS'
      ? 0
      : Math.round(initialBudget * Math.max(0, 1 - effectiveCeilingPct / 100));

  const remainingBacklog = Math.max(
    0,
    (canonicalType === 'COST_PLUS' && gmpCeiling > 0 ? gmpCeiling : currentCeiling) - certifiedWork
  );

  // Separated Statutory Guarantees, Retentions & VAT
  const advancePct = p.advancePaymentPercent !== undefined ? Number(p.advancePaymentPercent) : 20;
  // Article 34: Performance Bond (ضمانت‌نامه انجام تعهدات هنگام انعقاد — معمولاً ۵٪)
  const performanceBondPct = p.performanceBondPercent !== undefined ? Number(p.performanceBondPercent) : 5;
  // Article 35: Good Performance Retention (کسور سپرده حسن انجام کار از هر صورت‌وضعیت — ۱۰٪)
  const retentionPct =
    p.goodPerformanceRetentionPercent !== undefined ? Number(p.goodPerformanceRetentionPercent) : 10;
  // Article 38: Social Security Insurance (بیمه تامین اجتماعی)
  const flatInsurancePct = p.insurancePercent !== undefined ? Number(p.insurancePercent) : 5;
  let insurancePct = flatInsurancePct;
  let isWeightedEpcInsurance = false;
  let insuranceBreakdown: ContractLegalFinancials['insuranceBreakdown'] = undefined;

  if (canonicalType === 'CBS' && p.cbsTerms) {
    const hasDifferentiatedRates =
      p.cbsTerms.engineeringInsurancePercent !== undefined ||
      p.cbsTerms.procurementInsurancePercent !== undefined ||
      p.cbsTerms.constructionInsurancePercent !== undefined;

    if (hasDifferentiatedRates) {
      const engRate = Number(p.cbsTerms.engineeringInsurancePercent ?? flatInsurancePct);
      const procRate = Number(p.cbsTerms.procurementInsurancePercent ?? flatInsurancePct);
      const constRate = Number(p.cbsTerms.constructionInsurancePercent ?? flatInsurancePct);

      const leafItems: { budget: number; phaseText: string }[] = [];
      const mappingCatByCode = new Map<string, string>();
      if (Array.isArray(p.cbsMapping)) {
        p.cbsMapping.forEach((m) => {
          const code = String(m.cbsCode || m.wbsCode || '').trim();
          if (code && (m.costCategory || m.discipline)) {
            mappingCatByCode.set(code, `${m.costCategory || ''} ${m.discipline || ''}`);
          }
        });
      }
      if (cbsNodes.length > 0) {
        const parentIds = new Set(
          cbsNodes.map((n: any) => String(n?.parentId || '').trim()).filter(Boolean),
        );
        cbsNodes.forEach((n: any) => {
          const nid = String(n?.id || '').trim();
          const isLeaf = !n?.isSummary && (!nid || !parentIds.has(nid));
          const b = Number(n?.budget || n?.allocatedAmount || 0);
          if (isLeaf && b > 0) {
            const nCode = String(n?.code || '').trim();
            const mappedCat = nCode ? mappingCatByCode.get(nCode) || '' : '';
            leafItems.push({
              budget: b,
              phaseText: `${mappedCat} ${n?.costCategory || ''} ${n?.category || ''} ${n?.phase || ''} ${n?.title || ''}`,
            });
          }
        });
      } else if (Array.isArray(p.cbsMapping) && p.cbsMapping.length > 0) {
        const codes = p.cbsMapping.map((m) => String(m.cbsCode || m.wbsCode || '').trim());
        p.cbsMapping.forEach((m, idx) => {
          const code = codes[idx];
          const hasChild = Boolean(
            code && codes.some((other, j) => j !== idx && other.startsWith(`${code}.`)),
          );
          const isLeaf = !m.isSummary && !hasChild;
          const b = Number(m.allocatedAmount || 0);
          if (isLeaf && b > 0) {
            leafItems.push({
              budget: b,
              phaseText: `${m.costCategory || ''} ${m.discipline || ''} ${m.description || ''}`,
            });
          }
        });
      }

      const totalLeafBudget = leafItems.reduce((s, it) => s + it.budget, 0);
      if (totalLeafBudget > 0) {
        let engineeringBase = 0;
        let procurementBase = 0;
        let constructionBase = 0;
        let otherBase = 0;

        leafItems.forEach((it) => {
          const t = it.phaseText.toLowerCase();
          if (t.includes('(e)') || t.includes('مهندسی') || t.includes('طراحی') || t.includes('engineering')) {
            engineeringBase += it.budget;
          } else if (
            t.includes('(p)') ||
            t.includes('تدارکات') ||
            t.includes('تأمین') ||
            t.includes('تامین') ||
            t.includes('خرید') ||
            t.includes('procurement')
          ) {
            procurementBase += it.budget;
          } else if (
            t.includes('(c)') ||
            t.includes('(c&c)') ||
            t.includes('اجرا') ||
            t.includes('نصب') ||
            t.includes('راه‌اندازی') ||
            t.includes('تحویل') ||
            t.includes('ساخت') ||
            t.includes('سیویل') ||
            t.includes('ابنیه') ||
            t.includes('مکانیکال') ||
            t.includes('الکتریکال') ||
            t.includes('construction') ||
            t.includes('commissioning')
          ) {
            constructionBase += it.budget;
          } else {
            otherBase += it.budget;
          }
        });

        const scaleFactor = currentCeiling > 0 ? currentCeiling / totalLeafBudget : 1;
        const scaledEng = Math.round(engineeringBase * scaleFactor);
        const scaledProc = Math.round(procurementBase * scaleFactor);
        const scaledConst = Math.round(constructionBase * scaleFactor);
        const scaledOther = Math.max(0, currentCeiling - scaledEng - scaledProc - scaledConst);

        const engineeringInsurance = Math.round((scaledEng * engRate) / 100);
        const procurementInsurance = Math.round((scaledProc * procRate) / 100);
        const constructionInsurance = Math.round((scaledConst * constRate) / 100);
        const otherInsurance = Math.round((scaledOther * flatInsurancePct) / 100);
        const totalWeightedIns =
          engineeringInsurance + procurementInsurance + constructionInsurance + otherInsurance;

        insurancePct =
          currentCeiling > 0 ? Number(((totalWeightedIns / currentCeiling) * 100).toFixed(2)) : flatInsurancePct;
        isWeightedEpcInsurance = true;
        insuranceBreakdown = {
          engineeringBase: scaledEng,
          engineeringRate: engRate,
          engineeringInsurance,
          procurementBase: scaledProc,
          procurementRate: procRate,
          procurementInsurance,
          constructionBase: scaledConst,
          constructionRate: constRate,
          constructionInsurance,
          otherBase: scaledOther,
          otherRate: flatInsurancePct,
          otherInsurance,
        };
      }
    }
  }

  // VAT (مالیات بر ارزش افزوده — ۱۰٪ اضافه بر کارکرد، مستقل از کسورات)
  const vatPct =
    p.isTaxExempt || p.includeVat === false
      ? 0
      : p.vatPercent !== undefined
        ? Number(p.vatPercent)
        : 10;
  // Unified default withholding tax rate matching financialCalculationEngine (DEFAULT_CONTRACT_TAX_PERCENT = 3%)
  const taxPct = p.isTaxExempt
    ? 0
    : p.taxPercent !== undefined
      ? Number(p.taxPercent)
      : DEFAULT_CONTRACT_TAX_PERCENT;

  const deductionsOnFeeOnly =
    canonicalType === 'COST_PLUS' && Boolean(p.costPlusTerms?.deductionsOnFeeOnly);

  let statutoryDeductionBase = currentCeiling;
  if (deductionsOnFeeOnly) {
    let estimatedFeeBase = 0;
    const cpRows = Array.isArray(p.cbsMapping) ? p.cbsMapping : [];
    const cpTerms = p.costPlusTerms || {};
    if (cpRows.length > 0) {
      cpRows.forEach((r) => {
        const direct = Math.max(
          0,
          Number(r.directCostAmount ?? r.estimatedCeiling ?? r.allocatedAmount ?? 0)
        );
        const rowFeePct = r.isFeeExempt
          ? 0
          : r.costPlusFeePercent !== undefined
            ? Math.max(0, Number(r.costPlusFeePercent))
            : managementFeePercent;
        estimatedFeeBase += Math.round((direct * rowFeePct) / 100);
      });
    }
    if (cpTerms.feeModel === 'FIXED_FEE_PLUS_PERCENT' && fixedMonthlyFeeAmount > 0) {
      const startDiff = getSignedShamsiDayDiff(p.startDate, p.endDate);
      const approxMonths = Math.max(1, Math.round((startDiff && startDiff > 0 ? startDiff : 365) / 30));
      estimatedFeeBase += Math.round(fixedMonthlyFeeAmount * approxMonths);
    }
    if (estimatedFeeBase <= 0 && currentCeiling > 0 && managementFeePercent > 0) {
      estimatedFeeBase = Math.round((currentCeiling * managementFeePercent) / (100 + managementFeePercent));
    }
    statutoryDeductionBase = Math.min(currentCeiling, Math.max(0, estimatedFeeBase));
  }

  const advanceAmount = Math.round((initialBudget * advancePct) / 100);
  const performanceBondAmount = Math.round((initialBudget * performanceBondPct) / 100);
  const retentionAmount = Math.round((statutoryDeductionBase * retentionPct) / 100);
  const insuranceAmount =
    isWeightedEpcInsurance && insuranceBreakdown
      ? insuranceBreakdown.engineeringInsurance +
        insuranceBreakdown.procurementInsurance +
        insuranceBreakdown.constructionInsurance +
        insuranceBreakdown.otherInsurance
      : Math.round((statutoryDeductionBase * insurancePct) / 100);
  const vatAmount = Math.round((statutoryDeductionBase * vatPct) / 100);
  const taxAmount = Math.round((statutoryDeductionBase * taxPct) / 100);

  return {
    canonicalType,
    legalFrameworkLabel,
    legalShortBadge,
    maxVariationCeilingPct,
    showClauseC10,
    isAdjustmentAllowed,
    adjustmentRegimeLabel,
    adjustmentRegimeShortBadge,
    initialBudget,
    baseBudget,
    revisionsDelta,
    approvedRevisionsCount: approvedRevs.length,
    pendingRevisionsCount: pendingRevs.length,
    pendingRevisionsDelta,
    positiveRevs,
    negativeRevs,
    newWorkDelta,
    adjustmentDelta,
    currentCeiling,
    positivePct,
    negativePct,
    newWorkPct,
    netPct,
    maxCeiling25: maxAllowedCeiling,
    minFloor25: minAllowedFloor,
    maxAllowedCeiling,
    minAllowedFloor,
    gmpCeiling,
    gmpUtilizationPct,
    revolvingFundAmount,
    managementFeePercent,
    fixedMonthlyFeeAmount,
    deductionsOnFeeOnly,
    statutoryDeductionBase,
    isNewWorkOver10,
    isOver25,
    isNear25,
    ceilingUsagePct,
    ceilingSummaryText,
    certifiedWork,
    inProgressWork,
    remainingBacklog,
    advancePct,
    advanceAmount,
    performanceBondPct,
    performanceBondAmount,
    retentionPct,
    retentionAmount,
    insurancePct,
    insuranceAmount,
    flatInsurancePct,
    isWeightedEpcInsurance,
    insuranceBreakdown,
    hasNonMonotonicCbsStatement,
    vatPct,
    vatAmount,
    taxPct,
    taxAmount,
  };
};

/**
 * Checks all active approved projects for warranties/insurance policies expiring within 30 days
 * and dispatches at most ONE deduplicated notification per contract per Shamsi day.
 */
export const checkAndNotifyExpiringWarranties = (
  projects: Project[],
  currentUser: SystemUser | null | undefined
): WarrantyExpiryAlertItem[] => {
  const today = getTodayShamsi();
  const allAlerts: WarrantyExpiryAlertItem[] = [];

  projects.forEach((p) => {
    if (p.status === 'ARCHIVED' || p.approvalStatus === 'PENDING_APPROVAL' || p.approvalStatus === 'REJECTED') {
      return;
    }
    const health = evaluateProjectWarranties(p, today);
    if (health.alerts.length === 0) return;
    allAlerts.push(...health.alerts);

    const storageGuardKey = `hamyar_warranty_alert_sent_${p.id}_${today}`;
    try {
      if (localStorage.getItem(storageGuardKey)) return;
      localStorage.setItem(storageGuardKey, '1');
    } catch {
      return;
    }

    const expiredText = health.expiredCount > 0 ? `${health.expiredCount} مورد منقضی‌شده` : '';
    const urgentText = health.urgentCount > 0 ? `${health.urgentCount} مورد بحرانی (≤۱۵ روز)` : '';
    const warnText = health.warningCount > 0 ? `${health.warningCount} مورد نزدیک سررسید (≤۳۰ روز)` : '';
    const summaryParts = [expiredText, urgentText, warnText].filter(Boolean).join('، ');
    const firstItem = health.alerts[0];

    ContractGovernanceService.notifySystemAdmins({
      actor: currentUser || {
        id: 'system',
        username: 'system',
        fullName: 'پایش خودکار تضامین',
        role: 'SYSTEM_ADMIN',
        isActive: true,
        projectIds: [],
        permissions: [],
      },
      project: p,
      documentTitle: `هشدار سررسید تضامین و بیمه‌نامه — ${p.title}`,
      message: `در قرارداد «${p.title}» (${p.contractNumber || p.id}) وضعیت تضامین نیازمند تمدید فوری است: ${summaryParts}. نزدیک‌ترین مورد: «${firstItem.title}» به سررسید ${firstItem.expiryDate}.`,
      priority: health.expiredCount > 0 || health.urgentCount > 0 ? 'URGENT' : 'HIGH',
    });
  });

  return allAlerts;
};

export type GuaranteeLifecyclePhase =
  | 'IN_EXECUTION'
  | 'TEMP_DELIVERED_WARRANTY_ACTIVE'
  | 'GUARANTEE_ENDING_SOON'
  | 'GUARANTEE_MATURED_PENDING_FINAL'
  | 'FINAL_DELIVERED_CLOSED';

export interface ContractGuaranteeRetentionStatus {
  phase: GuaranteeLifecyclePhase;
  phaseLabel: string;
  phaseTone: 'neutral' | 'info' | 'warning' | 'danger' | 'success';
  guaranteeMonths: number;
  tempDeliveryDate?: string;
  expectedFinalDeliveryDate?: string;
  finalDeliveryDate?: string;
  daysUntilFinalDelivery: number | null;
  retentionPct: number;
  totalRetentionDeducted: number; // Accumulated Article 35 retention on certified work
  firstHalfReleasable: number; // 50% releasable upon Temporary Delivery (Article 35)
  secondHalfReleasable: number; // 50% releasable upon Final Delivery (Article 35)
  currentlyHeldRetention: number; // Still withheld based on delivery milestone
  firstHalfEligible: boolean;
  secondHalfEligible: boolean;
}

/**
 * Evaluates Article 35 Good Performance Retention release milestones (50% on Temporary Delivery,
 * 50% on Final Delivery after guarantee period) and Guarantee Period countdown.
 */
export const computeGuaranteeAndRetentionStatus = (
  p: Project,
  fin: Pick<ContractLegalFinancials, 'certifiedWork' | 'retentionPct' | 'currentCeiling' | 'deductionsOnFeeOnly' | 'statutoryDeductionBase'>,
  todayShamsi?: string
): ContractGuaranteeRetentionStatus => {
  const today = todayShamsi || getTodayShamsi();
  const guaranteeMonths = Math.max(1, Number(p.guaranteePeriodMonths ?? 12));
  const tempDate = p.tempDeliveryDate && p.tempDeliveryDate.trim() ? p.tempDeliveryDate.trim() : undefined;
  const finalDate = p.finalDeliveryDate && p.finalDeliveryDate.trim() ? p.finalDeliveryDate.trim() : undefined;

  const retentionPct = Number(fin.retentionPct ?? 10);
  const effectiveRetentionBase =
    fin.deductionsOnFeeOnly && fin.currentCeiling > 0 && fin.statutoryDeductionBase !== undefined
      ? Math.round(Number(fin.certifiedWork || 0) * (fin.statutoryDeductionBase / fin.currentCeiling))
      : Number(fin.certifiedWork || 0);
  const totalRetentionDeducted = Math.round((effectiveRetentionBase * retentionPct) / 100);
  const firstHalfReleasable = Math.round(totalRetentionDeducted * 0.5);
  const secondHalfReleasable = totalRetentionDeducted - firstHalfReleasable;

  let expectedFinalDeliveryDate: string | undefined;
  let daysUntilFinalDelivery: number | null = null;

  if (tempDate) {
    expectedFinalDeliveryDate = addDaysToShamsiDate(tempDate, guaranteeMonths * 30);
    daysUntilFinalDelivery = getSignedShamsiDayDiff(today, expectedFinalDeliveryDate);
  }

  let phase: GuaranteeLifecyclePhase = 'IN_EXECUTION';
  let phaseLabel = 'در حال اجرا (پیش از تحویل موقت)';
  let phaseTone: ContractGuaranteeRetentionStatus['phaseTone'] = 'neutral';
  let currentlyHeldRetention = totalRetentionDeducted;
  let firstHalfEligible = false;
  let secondHalfEligible = false;

  if (finalDate) {
    phase = 'FINAL_DELIVERED_CLOSED';
    phaseLabel = 'تحویل قطعی انجام شده (آزادسازی ۱۰۰٪)';
    phaseTone = 'success';
    currentlyHeldRetention = 0;
    firstHalfEligible = true;
    secondHalfEligible = true;
  } else if (tempDate) {
    firstHalfEligible = true;
    currentlyHeldRetention = secondHalfReleasable;
    if (daysUntilFinalDelivery !== null && daysUntilFinalDelivery <= 0) {
      phase = 'GUARANTEE_MATURED_PENDING_FINAL';
      phaseLabel = 'اتمام دوره تضمین — آماده تحویل قطعی';
      phaseTone = 'danger';
      secondHalfEligible = true;
    } else if (daysUntilFinalDelivery !== null && daysUntilFinalDelivery <= 30) {
      phase = 'GUARANTEE_ENDING_SOON';
      phaseLabel = `نزدیک پایان دوره تضمین (${daysUntilFinalDelivery.toLocaleString('fa-IR')} روز مانده)`;
      phaseTone = 'warning';
    } else {
      phase = 'TEMP_DELIVERED_WARRANTY_ACTIVE';
      phaseLabel =
        daysUntilFinalDelivery !== null
          ? `دوره تضمین فعال (${daysUntilFinalDelivery.toLocaleString('fa-IR')} روز مانده)`
          : 'دوره تضمین فعال';
      phaseTone = 'info';
    }
  } else if (p.status === 'COMPLETED') {
    phase = 'IN_EXECUTION';
    phaseLabel = 'تکمیل اجرا — منتظر ثبت تاریخ تحویل موقت';
    phaseTone = 'warning';
  }

  return {
    phase,
    phaseLabel,
    phaseTone,
    guaranteeMonths,
    tempDeliveryDate: tempDate,
    expectedFinalDeliveryDate,
    finalDeliveryDate: finalDate,
    daysUntilFinalDelivery,
    retentionPct,
    totalRetentionDeducted,
    firstHalfReleasable,
    secondHalfReleasable,
    currentlyHeldRetention,
    firstHalfEligible,
    secondHalfEligible,
  };
};

export interface ContractEvmSnapshot {
  earnedValue: number; // EV = CurrentCeiling * (actualProgress / 100)
  plannedValue: number; // PV = CurrentCeiling * (plannedProgress / 100)
  actualCertifiedCost: number; // AC = Certified Approved Statements (کارکرد تاییدشده)
  wipAmount: number; // Statements currently in progress (not yet final-approved)
  uncertifiedWorkGap: number; // EV - AC when positive (physical progress ahead of billing)
  spi: number;
  cpi: number | null; // EV / AC when AC > 0 (on certified-statement basis)
  billingCoverageRatio: number | null; // AC / EV (نسبت پوشش صورت‌وضعیت تاییدشده به ارزش کسب‌شده)
  cpiBasis: 'CERTIFIED_STATEMENTS';
}

export const computeContractEvmSnapshot = (
  fin: Pick<ContractLegalFinancials, 'currentCeiling' | 'certifiedWork' | 'inProgressWork'>,
  plannedProgress: number,
  actualProgress: number
): ContractEvmSnapshot => {
  const ceiling = Math.max(0, Number(fin.currentCeiling || 0));
  const ev = Math.round((ceiling * Math.max(0, Number(actualProgress || 0))) / 100);
  const pv = Math.round((ceiling * Math.max(0, Number(plannedProgress || 0))) / 100);
  const ac = Math.max(0, Number(fin.certifiedWork || 0));
  const wipAmount = Math.max(0, Number(fin.inProgressWork || 0));
  const uncertifiedWorkGap = Math.max(0, ev - ac);
  const spi = plannedProgress > 0 ? Number((actualProgress / plannedProgress).toFixed(2)) : 1.0;
  const cpi = ac > 0 && ev > 0 ? Number(Math.min(9.99, ev / ac).toFixed(2)) : null;
  const billingCoverageRatio = ev > 0 ? Number(Math.min(9.99, ac / ev).toFixed(2)) : null;

  return {
    earnedValue: ev,
    plannedValue: pv,
    actualCertifiedCost: ac,
    wipAmount,
    uncertifiedWorkGap,
    spi,
    cpi,
    billingCoverageRatio,
    cpiBasis: 'CERTIFIED_STATEMENTS',
  };
};

