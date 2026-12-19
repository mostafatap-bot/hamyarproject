import * as XLSX from 'xlsx';
import { Project, WorkflowEvent, WorkflowStatus } from '../types';
import { WorkflowService } from './workflowService';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  assembleOfficialReportParts,
  escapeHtml,
  formatFaCurrency,
  formatFaNumber,
  resolveAggregatedSignatories,
} from './officialReportTemplate';

export interface CbsReportNode {
  id: string;
  projectId?: string;
  code: string;
  title: string;
  description?: string;
  parentId: string | null;
  level?: number;
  unit?: string;
  weightPercent?: number;
  budget?: number;
  quantity?: number;
  unitPrice?: number;
  milestoneCondition?: string;
  costPlusFeePercent?: number;
}

export interface CbsReportStatementValue {
  cbsId: string;
  currentProgressPercent: number;
  currentQuantity?: number;
  previousProgressPercent?: number;
  contractorProgressPercent?: number;
  consultantProgressPercent?: number;
  employerProgressPercent?: number;
  invoiceReference?: string;
  milestoneNote?: string;
}

export interface CbsReportStatement {
  id: string;
  projectId: string;
  number: string;
  statementType?: 'INTERIM' | 'PRE_FINAL' | 'FINAL';
  date: string;
  startDate?: string;
  endDate?: string;
  description?: string;
  status: WorkflowStatus | string;
  assigneeName?: string;
  assigneeId?: string;
  values: CbsReportStatementValue[];
  workflowHistory?: WorkflowEvent[];
  isFinalFrozen?: boolean;
  applyStatutoryDeductions?: boolean;
  applyVat?: boolean;
  financialSnapshot?: {
    frozenAt?: string;
    frozenBy?: string;
    periodGrossAmount?: number;
    cumulativeGrossAmount?: number;
    managementFeeAmount?: number;
    periodRetention?: number;
    periodInsurance?: number;
    periodTax?: number;
    periodAdvanceRecovery?: number;
    periodTotalDeductions?: number;
    periodVat?: number;
    performanceBondAmount?: number;
    insuranceAmount?: number;
    withholdingTaxAmount?: number;
    advanceAmortizationAmount?: number;
    totalDeductions?: number;
    vatAmount?: number;
    periodNetPayable?: number;
    applyStatutoryDeductions?: boolean;
    applyVat?: boolean;
    rates?: {
      performanceBondPercent?: number;
      insurancePercent?: number;
      withholdingTaxPercent?: number;
      advancePercent?: number;
      vatPercent?: number;
      managementFeePercent?: number;
    };
  };
}

export type CbsStatementReportKind =
  | 'SUMMARY_ALL'
  | 'COVER_SHEET'
  | 'CHAPTERS_SUMMARY'
  | 'DETAILED_BREAKDOWN'
  | 'TRI_PARTY_AUDIT';

export interface CbsStatementsReportConfig {
  kind: CbsStatementReportKind;
  orientation: OfficialPrintOrientation;
  allWorkflowFilter: 'ALL' | 'APPROVED_ONLY' | 'NON_DRAFT';
  onlyActiveRows: boolean;
  includeContractTermsBox: boolean;
  includeDigitalSignatures: boolean;
}

export type CbsBaselineReportKind =
  | 'FULL_TREE'
  | 'ROOT_CHAPTERS'
  | 'LEAF_SCHEDULE';

export interface CbsBaselineReportConfig {
  kind: CbsBaselineReportKind;
  orientation: OfficialPrintOrientation;
  scopeMode: 'ALL_PROJECT' | 'ACTIVE_FILTERS';
  includeUnitPriceCols: boolean;
  includeProgressCols: boolean;
  includeContractTermsBox: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

const normalizeStmtNum = (n?: string) => {
  const s = String(n || '0')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\d.-]/g, '');
  const parsed = parseInt(s, 10);
  return Number.isFinite(parsed) ? parsed : 0;
};

const getStatementTypeLabel = (type?: string) => {
  if (type === 'FINAL') return 'قطعی';
  if (type === 'PRE_FINAL') return 'ماقبل قطعی';
  return 'موقت کارکرد';
};

const getContractTypeMeta = (contractType?: string) => {
  if (contractType === 'LUMP_SUM') {
    return {
      shortLabel: 'قرارداد سرجمع (Lump Sum)',
      itemLabel: 'مرحله پرداخت (Milestone)',
      budgetColLabel: 'مبلغ مقطوع مرحله',
    };
  }
  if (contractType === 'COST_PLUS') {
    return {
      shortLabel: 'مدیریت پیمان (Cost Plus)',
      itemLabel: 'بسته هزینه (Cost Center)',
      budgetColLabel: 'سقف بودجه هدف',
    };
  }
  return {
    shortLabel: 'ساختار شکست هزینه (CBS)',
    itemLabel: 'بسته کاری (CBS)',
    budgetColLabel: 'مبلغ مصوب ردیف (BAC)',
  };
};

export interface CbsTreeNodeComputed {
  node: CbsReportNode;
  depth: number;
  isLeaf: boolean;
  budget: number;
  weightPercent: number;
  prevPct: number;
  currPct: number;
  cumPct: number;
  prevVal: number;
  currVal: number;
  cumVal: number;
  remainingVal: number;
  contractorPct: number;
  contractorVal: number;
  consultantPct: number;
  consultantVal: number;
  employerPct: number;
  employerVal: number;
  feePercent: number;
  periodFeeVal: number;
  invoiceReference?: string;
  milestoneNote?: string;
}

export interface CbsDeductionsResult {
  isCostPlus: boolean;
  applyDedFlag: boolean;
  applyVatFlag: boolean;
  managementFeePercent: number;
  managementFeeAmount: number;
  prevManagementFeeAmount: number;
  cumManagementFeeAmount: number;
  effectivePrevGross: number;
  effectivePeriodGross: number;
  cumulativeGross: number;
  performanceBondPercent: number;
  insurancePercent: number;
  withholdingTaxPercent: number;
  advancePercent: number;
  vatPercent: number;
  performanceBond: number;
  insurance: number;
  withholdingTax: number;
  advanceAmortization: number;
  totalDeductions: number;
  vatAmount: number;
  netPayable: number;
  cumPerformanceBond: number;
  cumInsurance: number;
  cumWithholdingTax: number;
  cumAdvanceAmortization: number;
  cumTotalDeductions: number;
  cumVatAmount: number;
  cumNetPayable: number;
  totalAdvanceGranted: number;
  remainingAdvanceBalance: number;
}

export interface CbsStatementReportBreakdown {
  statement: CbsReportStatement;
  contractTotal: number;
  previousGross: number;
  periodGross: number;
  cumulativeGross: number;
  weightedPeriodPct: number;
  weightedCumPct: number;
  contractorPeriodGross: number;
  consultantPeriodGross: number;
  employerPeriodGross: number;
  deductions: CbsDeductionsResult;
  orderedNodes: CbsTreeNodeComputed[];
  rootChapters: {
    id: string;
    code: string;
    title: string;
    budget: number;
    weightPercent: number;
    prevAmount: number;
    periodAmount: number;
    cumAmount: number;
    remainingAmount: number;
    cumPct: number;
    leafCount: number;
  }[];
}

export const computeCbsTreeRollups = (nodes: CbsReportNode[]) => {
  const map: Record<string, { budget: number; weightPercent: number; isLeaf: boolean }> = {};
  const childrenMap = new Map<string, CbsReportNode[]>();
  nodes.forEach((n) => {
    if (n.parentId) {
      const list = childrenMap.get(n.parentId) || [];
      list.push(n);
      childrenMap.set(n.parentId, list);
    }
  });

  const calc = (id: string): number => {
    const node = nodes.find((n) => n.id === id);
    if (!node) return 0;
    const ch = childrenMap.get(id) || [];
    if (ch.length === 0) {
      const direct = Number(node.budget || 0);
      const q = Number(node.quantity || 0);
      const up = Number(node.unitPrice || 0);
      const val = direct > 0 ? direct : q > 0 && up > 0 ? Math.round(q * up) : 0;
      map[id] = { budget: val, weightPercent: Number(node.weightPercent || 0), isLeaf: true };
      return val;
    }
    const sum = ch.reduce((acc, c) => acc + calc(c.id), 0);
    map[id] = { budget: sum, weightPercent: Number(node.weightPercent || 0), isLeaf: false };
    return sum;
  };

  nodes.filter((n) => !n.parentId).forEach((r) => calc(r.id));

  const leafTotal = nodes
    .filter((n) => (childrenMap.get(n.id) || []).length === 0)
    .reduce((s, n) => s + (map[n.id]?.budget || 0), 0);

  if (leafTotal > 0) {
    nodes.forEach((n) => {
      if (map[n.id]) {
        map[n.id].weightPercent = Number(((map[n.id].budget / leafTotal) * 100).toFixed(2));
      }
    });
  }

  return { map, leafTotal, childrenMap };
};

export const computeCbsDeductionsFromProject = (
  project: Project | undefined,
  periodGross: number,
  prevGross: number,
  customPeriodFee?: number,
  customPrevFee?: number,
  options?: { applyDeductions?: boolean; applyVat?: boolean },
): CbsDeductionsResult => {
  const applyDedFlag = options?.applyDeductions !== false;
  const applyVatFlag = options?.applyVat !== false;

  const isCostPlus = project?.contractType === 'COST_PLUS';
  const managementFeePercent = isCostPlus
    ? Number(
        (project as any)?.costPlusTerms?.baseManagementFeePercent ??
          (project as any)?.costPlusTerms?.managementFeePercent ??
          12,
      )
    : 0;

  const managementFeeAmount = isCostPlus
    ? customPeriodFee !== undefined
      ? Math.round(customPeriodFee)
      : Math.round((periodGross * managementFeePercent) / 100)
    : 0;
  const prevManagementFeeAmount = isCostPlus
    ? customPrevFee !== undefined
      ? Math.round(customPrevFee)
      : Math.round((prevGross * managementFeePercent) / 100)
    : 0;
  const cumManagementFeeAmount = prevManagementFeeAmount + managementFeeAmount;

  const effectivePeriodGross = periodGross + managementFeeAmount;
  const effectivePrevGross = prevGross + prevManagementFeeAmount;
  const cumulativeGross = effectivePrevGross + effectivePeriodGross;

  const performanceBondPercent =
    project?.goodPerformanceRetentionPercent !== undefined
      ? Number(project.goodPerformanceRetentionPercent)
      : project?.performanceBondPercent !== undefined
        ? Number(project.performanceBondPercent)
        : 10;
  const insurancePercent =
    project?.insurancePercent !== undefined ? Number(project.insurancePercent) : 5;
  const withholdingTaxPercent = project?.isTaxExempt
    ? 0
    : project?.taxPercent !== undefined
      ? Number(project.taxPercent)
      : 3;
  const advancePercent =
    (project as any)?.advancePaymentDeductionPercent !== undefined
      ? Number((project as any).advancePaymentDeductionPercent)
      : project?.advancePaymentPercent !== undefined
        ? Number(project.advancePaymentPercent)
        : 0;
  const vatPercent =
    (project as any)?.includeVat === false
      ? 0
      : (project as any)?.vatPercent !== undefined
        ? Number((project as any).vatPercent)
        : 10;

  const totalAdvanceGranted = Number(
    project?.advancePaymentAmount ??
      Math.round(
        ((project?.initialBudget || 0) * Number(project?.advancePaymentPercent || 0)) / 100,
      ),
  );

  const rawPrevAdvance = applyDedFlag ? Math.round((effectivePrevGross * advancePercent) / 100) : 0;
  const rawCumAdvance = applyDedFlag ? Math.round((cumulativeGross * advancePercent) / 100) : 0;
  const cappedPrevAdvance =
    totalAdvanceGranted > 0 ? Math.min(totalAdvanceGranted, rawPrevAdvance) : rawPrevAdvance;
  const cumAdvanceAmortization =
    totalAdvanceGranted > 0 ? Math.min(totalAdvanceGranted, rawCumAdvance) : rawCumAdvance;
  const advanceAmortization = applyDedFlag
    ? Math.max(0, cumAdvanceAmortization - cappedPrevAdvance)
    : 0;

  const performanceBond = applyDedFlag
    ? Math.round((effectivePeriodGross * performanceBondPercent) / 100)
    : 0;
  const insurance = applyDedFlag ? Math.round((effectivePeriodGross * insurancePercent) / 100) : 0;
  const withholdingTax = applyDedFlag
    ? Math.round((effectivePeriodGross * withholdingTaxPercent) / 100)
    : 0;
  const totalDeductions = performanceBond + insurance + withholdingTax + advanceAmortization;
  const vatAmount = applyVatFlag ? Math.round((effectivePeriodGross * vatPercent) / 100) : 0;
  const netPayable = Math.round(effectivePeriodGross - totalDeductions + vatAmount);

  const cumPerformanceBond = applyDedFlag
    ? Math.round((cumulativeGross * performanceBondPercent) / 100)
    : 0;
  const cumInsurance = applyDedFlag ? Math.round((cumulativeGross * insurancePercent) / 100) : 0;
  const cumWithholdingTax = applyDedFlag
    ? Math.round((cumulativeGross * withholdingTaxPercent) / 100)
    : 0;
  const cumTotalDeductions =
    cumPerformanceBond + cumInsurance + cumWithholdingTax + cumAdvanceAmortization;
  const cumVatAmount = applyVatFlag ? Math.round((cumulativeGross * vatPercent) / 100) : 0;
  const cumNetPayable = Math.round(cumulativeGross - cumTotalDeductions + cumVatAmount);
  const remainingAdvanceBalance = Math.max(0, totalAdvanceGranted - cumAdvanceAmortization);

  return {
    isCostPlus,
    applyDedFlag,
    applyVatFlag,
    managementFeePercent,
    managementFeeAmount,
    prevManagementFeeAmount,
    cumManagementFeeAmount,
    effectivePrevGross,
    effectivePeriodGross,
    cumulativeGross,
    performanceBondPercent,
    insurancePercent,
    withholdingTaxPercent,
    advancePercent,
    vatPercent,
    performanceBond,
    insurance,
    withholdingTax,
    advanceAmortization,
    totalDeductions,
    vatAmount,
    netPayable,
    cumPerformanceBond,
    cumInsurance,
    cumWithholdingTax,
    cumAdvanceAmortization,
    cumTotalDeductions,
    cumVatAmount,
    cumNetPayable,
    totalAdvanceGranted,
    remainingAdvanceBalance,
  };
};

export const computeCbsStatementReportBreakdown = (
  statement: CbsReportStatement,
  allProjectStatements: CbsReportStatement[],
  nodes: CbsReportNode[],
  project: Project | undefined,
): CbsStatementReportBreakdown => {
  const { map: rollups, leafTotal, childrenMap } = computeCbsTreeRollups(nodes);
  const contractTotal = leafTotal > 0 ? leafTotal : Number(project?.initialBudget || 0);
  const targetNum = normalizeStmtNum(statement.number);

  const prevStatements = allProjectStatements.filter((s) => {
    const st = String(s.status || '').toUpperCase();
    return (
      s.id !== statement.id &&
      normalizeStmtNum(s.number) < targetNum &&
      st !== WorkflowStatus.DRAFT &&
      st !== 'DRAFT' &&
      st !== WorkflowStatus.REJECTED &&
      st !== 'REJECTED'
    );
  });

  const defaultFeePct = Number(
    (project as any)?.costPlusTerms?.baseManagementFeePercent ??
      (project as any)?.costPlusTerms?.managementFeePercent ??
      12,
  );

  const nodeMetricMap = new Map<string, CbsTreeNodeComputed>();

  const calcNode = (node: CbsReportNode, depth: number): CbsTreeNodeComputed => {
    const ch = childrenMap.get(node.id) || [];
    const budget = rollups[node.id]?.budget ?? Number(node.budget || 0);
    const weightPercent = rollups[node.id]?.weightPercent ?? Number(node.weightPercent || 0);
    const feePercent =
      node.costPlusFeePercent !== undefined ? Number(node.costPlusFeePercent) : defaultFeePct;

    if (ch.length === 0) {
      let prevPct = 0;
      prevStatements.forEach((ps) => {
        const pv = (ps.values || []).find((v) => v.cbsId === node.id);
        if (pv) prevPct += Number(pv.currentProgressPercent || 0);
      });
      prevPct = Math.min(100, Math.max(0, prevPct));

      const sv = (statement.values || []).find((v) => v.cbsId === node.id);
      const currPct = sv ? Number(sv.currentProgressPercent || 0) : 0;
      const cumPct = Math.min(100, prevPct + currPct);

      const contP =
        sv?.contractorProgressPercent !== undefined && sv?.contractorProgressPercent !== null
          ? Number(sv.contractorProgressPercent)
          : currPct;
      const consP =
        sv?.consultantProgressPercent !== undefined && sv?.consultantProgressPercent !== null
          ? Number(sv.consultantProgressPercent)
          : contP;
      const empP =
        sv?.employerProgressPercent !== undefined && sv?.employerProgressPercent !== null
          ? Number(sv.employerProgressPercent)
          : consP;

      const prevVal = Math.round((prevPct / 100) * budget);
      const currVal = Math.round((currPct / 100) * budget);
      const cumVal = Math.round((cumPct / 100) * budget);
      const periodFeeVal =
        project?.contractType === 'COST_PLUS' ? Math.round((currVal * feePercent) / 100) : 0;

      const item: CbsTreeNodeComputed = {
        node,
        depth,
        isLeaf: true,
        budget,
        weightPercent,
        prevPct,
        currPct,
        cumPct,
        prevVal,
        currVal,
        cumVal,
        remainingVal: Math.max(0, budget - cumVal),
        contractorPct: contP,
        contractorVal: Math.round((contP / 100) * budget),
        consultantPct: consP,
        consultantVal: Math.round((consP / 100) * budget),
        employerPct: empP,
        employerVal: Math.round((empP / 100) * budget),
        feePercent,
        periodFeeVal,
        invoiceReference: sv?.invoiceReference,
        milestoneNote: sv?.milestoneNote,
      };
      nodeMetricMap.set(node.id, item);
      return item;
    }

    const childMetrics = ch.map((c) => calcNode(c, depth + 1));
    const prevVal = childMetrics.reduce((s, c) => s + c.prevVal, 0);
    const currVal = childMetrics.reduce((s, c) => s + c.currVal, 0);
    const cumVal = childMetrics.reduce((s, c) => s + c.cumVal, 0);
    const contractorVal = childMetrics.reduce((s, c) => s + c.contractorVal, 0);
    const consultantVal = childMetrics.reduce((s, c) => s + c.consultantVal, 0);
    const employerVal = childMetrics.reduce((s, c) => s + c.employerVal, 0);
    const periodFeeVal = childMetrics.reduce((s, c) => s + c.periodFeeVal, 0);

    const prevPct = budget > 0 ? (prevVal / budget) * 100 : 0;
    const currPct = budget > 0 ? (currVal / budget) * 100 : 0;
    const cumPct = Math.min(100, prevPct + currPct);

    const item: CbsTreeNodeComputed = {
      node,
      depth,
      isLeaf: false,
      budget,
      weightPercent,
      prevPct,
      currPct,
      cumPct,
      prevVal,
      currVal,
      cumVal,
      remainingVal: Math.max(0, budget - cumVal),
      contractorPct: budget > 0 ? (contractorVal / budget) * 100 : 0,
      contractorVal,
      consultantPct: budget > 0 ? (consultantVal / budget) * 100 : 0,
      consultantVal,
      employerPct: budget > 0 ? (employerVal / budget) * 100 : 0,
      employerVal,
      feePercent,
      periodFeeVal,
    };
    nodeMetricMap.set(node.id, item);
    return item;
  };

  const orderedNodes: CbsTreeNodeComputed[] = [];
  const appendPreOrder = (parentId: string | null) => {
    const list = nodes.filter((n) => n.parentId === parentId);
    list.forEach((n) => {
      const m = nodeMetricMap.get(n.id);
      if (m) orderedNodes.push(m);
      appendPreOrder(n.id);
    });
  };

  const roots = nodes.filter((n) => !n.parentId);
  roots.forEach((r) => calcNode(r, 0));
  appendPreOrder(null);

  const leaves = orderedNodes.filter((n) => n.isLeaf);
  const previousGross = leaves.reduce((s, n) => s + n.prevVal, 0);
  const periodGross = leaves.reduce((s, n) => s + n.currVal, 0);
  const cumulativeGross = previousGross + periodGross;
  const contractorPeriodGross = leaves.reduce((s, n) => s + n.contractorVal, 0);
  const consultantPeriodGross = leaves.reduce((s, n) => s + n.consultantVal, 0);
  const employerPeriodGross = leaves.reduce((s, n) => s + n.employerVal, 0);

  let periodFeeSum = 0;
  let prevFeeSum = 0;
  leaves.forEach((l) => {
    periodFeeSum += (l.currVal * l.feePercent) / 100;
    prevFeeSum += (l.prevVal * l.feePercent) / 100;
  });

  const baseDeductions = computeCbsDeductionsFromProject(
    project,
    periodGross,
    previousGross,
    periodFeeSum,
    prevFeeSum,
    {
      applyDeductions: statement.applyStatutoryDeductions !== false,
      applyVat: statement.applyVat !== false,
    },
  );

  // Honor immutable Employer-approved financialSnapshot when frozen so Official A4/PDF/Excel reports never drift
  const snap = statement.isFinalFrozen ? statement.financialSnapshot : undefined;
  const hasValidSnap = Boolean(
    snap &&
      Number.isFinite(Number(snap.periodGrossAmount)) &&
      Number.isFinite(Number(snap.periodNetPayable)),
  );

  const effectivePeriodGrossOut = hasValidSnap
    ? Math.round(Number(snap!.periodGrossAmount))
    : periodGross;
  const effectiveCumulativeGrossOut =
    hasValidSnap && Number.isFinite(Number(snap!.cumulativeGrossAmount))
      ? Math.round(Number(snap!.cumulativeGrossAmount))
      : cumulativeGross;

  const deductions: CbsDeductionsResult = hasValidSnap
    ? (() => {
        const snapMgmtFee = Number.isFinite(Number(snap!.managementFeeAmount))
          ? Math.round(Number(snap!.managementFeeAmount))
          : baseDeductions.managementFeeAmount;
        const snapEffPeriodGross = effectivePeriodGrossOut + (baseDeductions.isCostPlus ? snapMgmtFee : 0);
        const rawPerf = snap!.periodRetention ?? snap!.performanceBondAmount;
        const rawIns = snap!.periodInsurance ?? snap!.insuranceAmount;
        const rawTax = snap!.periodTax ?? snap!.withholdingTaxAmount;
        const rawAdv = snap!.periodAdvanceRecovery ?? snap!.advanceAmortizationAmount;
        const rawTotDed = snap!.periodTotalDeductions ?? snap!.totalDeductions;
        const rawVat = snap!.periodVat ?? snap!.vatAmount;
        const snapPerf = rawPerf !== undefined && Number.isFinite(Number(rawPerf))
          ? Math.round(Number(rawPerf))
          : baseDeductions.performanceBond;
        const snapIns = rawIns !== undefined && Number.isFinite(Number(rawIns))
          ? Math.round(Number(rawIns))
          : baseDeductions.insurance;
        const snapTax = rawTax !== undefined && Number.isFinite(Number(rawTax))
          ? Math.round(Number(rawTax))
          : baseDeductions.withholdingTax;
        const snapAdv = rawAdv !== undefined && Number.isFinite(Number(rawAdv))
          ? Math.round(Number(rawAdv))
          : baseDeductions.advanceAmortization;
        const snapTotDed = rawTotDed !== undefined && Number.isFinite(Number(rawTotDed))
          ? Math.round(Number(rawTotDed))
          : snapPerf + snapIns + snapTax + snapAdv;
        const snapVat = rawVat !== undefined && Number.isFinite(Number(rawVat))
          ? Math.round(Number(rawVat))
          : baseDeductions.vatAmount;
        const snapNet = Math.round(Number(snap!.periodNetPayable));
        const prevPerf = Math.max(0, baseDeductions.cumPerformanceBond - baseDeductions.performanceBond);
        const prevIns = Math.max(0, baseDeductions.cumInsurance - baseDeductions.insurance);
        const prevTax = Math.max(0, baseDeductions.cumWithholdingTax - baseDeductions.withholdingTax);
        const prevAdv = Math.max(0, baseDeductions.cumAdvanceAmortization - baseDeductions.advanceAmortization);
        const prevVat = Math.max(0, baseDeductions.cumVatAmount - baseDeductions.vatAmount);
        const prevNet = baseDeductions.cumNetPayable - baseDeductions.netPayable;
        return {
          ...baseDeductions,
          applyDedFlag: snap!.applyStatutoryDeductions !== undefined ? snap!.applyStatutoryDeductions : baseDeductions.applyDedFlag,
          applyVatFlag: snap!.applyVat !== undefined ? snap!.applyVat : baseDeductions.applyVatFlag,
          managementFeePercent: snap!.rates?.managementFeePercent ?? baseDeductions.managementFeePercent,
          performanceBondPercent: snap!.rates?.performanceBondPercent ?? baseDeductions.performanceBondPercent,
          insurancePercent: snap!.rates?.insurancePercent ?? baseDeductions.insurancePercent,
          withholdingTaxPercent: snap!.rates?.withholdingTaxPercent ?? baseDeductions.withholdingTaxPercent,
          advancePercent: snap!.rates?.advancePercent ?? baseDeductions.advancePercent,
          vatPercent: snap!.rates?.vatPercent ?? baseDeductions.vatPercent,
          managementFeeAmount: snapMgmtFee,
          cumManagementFeeAmount: baseDeductions.prevManagementFeeAmount + snapMgmtFee,
          effectivePeriodGross: snapEffPeriodGross,
          cumulativeGross: baseDeductions.effectivePrevGross + snapEffPeriodGross,
          performanceBond: snapPerf,
          insurance: snapIns,
          withholdingTax: snapTax,
          advanceAmortization: snapAdv,
          totalDeductions: snapTotDed,
          vatAmount: snapVat,
          netPayable: snapNet,
          cumPerformanceBond: prevPerf + snapPerf,
          cumInsurance: prevIns + snapIns,
          cumWithholdingTax: prevTax + snapTax,
          cumAdvanceAmortization: prevAdv + snapAdv,
          cumTotalDeductions: prevPerf + prevIns + prevTax + prevAdv + snapTotDed,
          cumVatAmount: prevVat + snapVat,
          cumNetPayable: prevNet + snapNet,
          remainingAdvanceBalance: Math.max(0, baseDeductions.totalAdvanceGranted - (prevAdv + snapAdv)),
        };
      })()
    : baseDeductions;

  const weightedPeriodPct = leaves.reduce((s, l) => s + (l.currPct * l.weightPercent) / 100, 0);
  const weightedCumPct = Math.min(
    100,
    leaves.reduce((s, l) => s + (l.cumPct * l.weightPercent) / 100, 0),
  );

  const collectLeaves = (pid: string): CbsTreeNodeComputed[] => {
    const ch = childrenMap.get(pid) || [];
    if (ch.length === 0) {
      const m = nodeMetricMap.get(pid);
      return m ? [m] : [];
    }
    return ch.flatMap((c) => collectLeaves(c.id));
  };

  const rootChapters = roots.map((r) => {
    const rm = nodeMetricMap.get(r.id);
    const rLeaves = collectLeaves(r.id);
    const budget = rm?.budget || 0;
    const cumAmt = rm?.cumVal || 0;
    return {
      id: r.id,
      code: r.code,
      title: r.title,
      budget,
      weightPercent: rm?.weightPercent || 0,
      prevAmount: rm?.prevVal || 0,
      periodAmount: rm?.currVal || 0,
      cumAmount: cumAmt,
      remainingAmount: Math.max(0, budget - cumAmt),
      cumPct: budget > 0 ? Math.min(100, (cumAmt / budget) * 100) : 0,
      leafCount: rLeaves.length,
    };
  });

  return {
    statement,
    contractTotal,
    previousGross,
    periodGross: effectivePeriodGrossOut,
    cumulativeGross: effectiveCumulativeGrossOut,
    weightedPeriodPct,
    weightedCumPct,
    contractorPeriodGross,
    consultantPeriodGross,
    employerPeriodGross,
    deductions,
    orderedNodes,
    rootChapters,
  };
};

const renderContractInfoGridHtml = (
  project: Project | undefined,
  statement?: CbsReportStatement,
) => {
  const currency = project?.currency || 'ریال';
  const meta = getContractTypeMeta(project?.contractType);
  return `
    <div class="meta-strip">
      <div class="meta-strip-cell"><strong>کارفرما:</strong> ${escapeHtml(project?.employerName || '---')}</div>
      <div class="meta-strip-cell"><strong>مشاور:</strong> ${escapeHtml(project?.consultantName || '---')}</div>
      <div class="meta-strip-cell"><strong>پیمانکار:</strong> ${escapeHtml(project?.contractorName || '---')}</div>
      <div class="meta-strip-cell"><strong>ساختار قرارداد:</strong> ${escapeHtml(meta.shortLabel)}</div>
      <div class="meta-strip-cell"><strong>مبلغ پیمان:</strong> ${formatFaCurrency(project?.initialBudget || 0)} ${escapeHtml(currency)}</div>
      ${
        statement
          ? `<div class="meta-strip-cell"><strong>دوره کارکرد:</strong> ${escapeHtml(statement.startDate || statement.date)} الی ${escapeHtml(statement.endDate || statement.date)}</div>`
          : `<div class="meta-strip-cell"><strong>شماره پیمان:</strong> ${escapeHtml(project?.contractNumber || '---')}</div>`
      }
    </div>
  `;
};

export const buildOfficialCbsStatementReportParts = ({
  project,
  targetStatement,
  allProjectStatements,
  nodes,
  config,
}: {
  project: Project | undefined;
  targetStatement: CbsReportStatement | null;
  allProjectStatements: CbsReportStatement[];
  nodes: CbsReportNode[];
  config: CbsStatementsReportConfig;
}): OfficialEstimateReportParts => {
  const currency = project?.currency || 'ریال';
  const contractMeta = getContractTypeMeta(project?.contractType);
  const isLumpSum = project?.contractType === 'LUMP_SUM';
  const isCostPlus = project?.contractType === 'COST_PLUS';

  const sortedStatements = [...allProjectStatements].sort(
    (a, b) => normalizeStmtNum(a.number) - normalizeStmtNum(b.number),
  );

  const filteredSummaryStatements = sortedStatements.filter((s) => {
    const st = String(s.status || '').toUpperCase();
    if (config.allWorkflowFilter === 'APPROVED_ONLY') {
      return Boolean(
        s.isFinalFrozen ||
          st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          st === 'APPROVED_BY_EMPLOYER' ||
          st === 'APPROVED' ||
          st === 'PAID',
      );
    }
    if (config.allWorkflowFilter === 'NON_DRAFT') {
      return st !== WorkflowStatus.DRAFT && st !== 'DRAFT' && st !== WorkflowStatus.REJECTED && st !== 'REJECTED';
    }
    return true;
  });

  const activeTarget = targetStatement || sortedStatements[sortedStatements.length - 1] || null;
  const activeBd = activeTarget
    ? computeCbsStatementReportBreakdown(activeTarget, sortedStatements, nodes, project)
    : null;

  let reportTitle = 'گزارش رسمی صورت‌وضعیت ساختار شکست هزینه';
  let subTitle = contractMeta.shortLabel;
  let docCode = `CBS-STMT-${activeTarget?.number || 'ALL'}`;
  let scopeText = '';
  let innerSectionsHtml = '';
  let signatureDocs: { workflowHistory?: WorkflowEvent[] }[] = [];

  if (config.kind === 'SUMMARY_ALL') {
    reportTitle = 'گزارش جامع کل صورت‌وضعیت‌های پیمان';
    subTitle = `${contractMeta.shortLabel} — واحد مالی: ${currency}`;
    docCode = `CBS-SUM-${project?.contractNumber || '01'}`;
    scopeText = `تعداد ${formatFaNumber(filteredSummaryStatements.length)} صورت‌وضعیت`;
    signatureDocs = filteredSummaryStatements;

    const breakdowns = filteredSummaryStatements.map((s) =>
      computeCbsStatementReportBreakdown(s, sortedStatements, nodes, project),
    );
    const totalGross = breakdowns.reduce((sum, b) => sum + b.deductions.effectivePeriodGross, 0);
    const totalDeds = breakdowns.reduce((sum, b) => sum + b.deductions.totalDeductions, 0);
    const totalVat = breakdowns.reduce((sum, b) => sum + b.deductions.vatAmount, 0);
    const totalNet = breakdowns.reduce((sum, b) => sum + b.deductions.netPayable, 0);

    innerSectionsHtml = `
      ${config.includeContractTermsBox ? renderContractInfoGridHtml(project) : ''}
      <div class="kpi-grid-4">
        <div class="kpi-box"><div class="kpi-lbl">تعداد دوره‌ها</div><div class="kpi-val">${formatFaNumber(breakdowns.length)} دوره</div></div>
        <div class="kpi-box"><div class="kpi-lbl">جمع ناخالص تاییدشده</div><div class="kpi-val">${formatFaCurrency(totalGross)} ${escapeHtml(currency)}</div></div>
        <div class="kpi-box"><div class="kpi-lbl">جمع کسورات قانونی</div><div class="kpi-val">${formatFaCurrency(totalDeds)} ${escapeHtml(currency)}</div></div>
        <div class="kpi-box"><div class="kpi-lbl">جمع خالص قابل پرداخت</div><div class="kpi-val">${formatFaCurrency(totalNet)} ${escapeHtml(currency)}</div></div>
      </div>
      <table class="official-table">
        <thead>
          <tr>
            <th style="width:4%">ردیف</th>
            <th style="width:7%">شماره</th>
            <th style="width:9%">نوع</th>
            <th style="width:15%">بازه دوره</th>
            <th style="width:21%">شرح صورت‌وضعیت</th>
            <th style="width:7%">پیشرفت٪</th>
            <th style="width:11%">ناخالص دوره</th>
            <th style="width:10%">کسورات قانونی</th>
            <th style="width:8%">ارزش افزوده</th>
            <th style="width:11%">خالص پرداختی</th>
            <th style="width:10%">وضعیت</th>
          </tr>
        </thead>
        <tbody>
          ${breakdowns
            .map((b, i) => {
              const stLabel = b.statement.isFinalFrozen
                ? 'تصویب نهایی'
                : WorkflowService.getStatusLabel(b.statement.status as any);
              return `
                <tr>
                  <td class="c">${formatFaNumber(i + 1)}</td>
                  <td class="c mono"><strong>${escapeHtml(b.statement.number)}</strong></td>
                  <td class="c">${escapeHtml(getStatementTypeLabel(b.statement.statementType))}</td>
                  <td class="c mono">${escapeHtml(b.statement.startDate || b.statement.date || '---')} الی ${escapeHtml(b.statement.endDate || b.statement.date || '---')}</td>
                  <td>${escapeHtml(b.statement.description || `صورت‌وضعیت شماره ${b.statement.number}`)}</td>
                  <td class="c mono">${b.weightedPeriodPct.toFixed(2)}٪</td>
                  <td class="c mono"><strong>${formatFaCurrency(b.deductions.effectivePeriodGross)}</strong></td>
                  <td class="c mono">${formatFaCurrency(b.deductions.totalDeductions)}</td>
                  <td class="c mono">${formatFaCurrency(b.deductions.vatAmount)}</td>
                  <td class="c mono"><strong>${formatFaCurrency(b.deductions.netPayable)}</strong></td>
                  <td class="c">${escapeHtml(stLabel)}</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
        <tfoot>
          <tr class="totals-row">
            <td colspan="6">جمع کل صورت‌وضعیت‌های دوره (${formatFaNumber(breakdowns.length)} فقره)</td>
            <td class="c mono">${formatFaCurrency(totalGross)}</td>
            <td class="c mono">${formatFaCurrency(totalDeds)}</td>
            <td class="c mono">${formatFaCurrency(totalVat)}</td>
            <td class="c mono">${formatFaCurrency(totalNet)}</td>
            <td class="c">${escapeHtml(currency)}</td>
          </tr>
        </tfoot>
      </table>
    `;
  } else if (activeBd) {
    signatureDocs = [activeBd.statement];
    scopeText = `صورت‌وضعیت شماره ${activeBd.statement.number} (${getStatementTypeLabel(activeBd.statement.statementType)})`;

    if (config.kind === 'COVER_SHEET') {
      reportTitle = `برگ روکش مالی و صورت‌حساب رسمی شماره ${activeBd.statement.number}`;
      docCode = `CBS-COV-${activeBd.statement.number}`;
      const d = activeBd.deductions;

      innerSectionsHtml = `
        ${config.includeContractTermsBox ? renderContractInfoGridHtml(project, activeBd.statement) : ''}
        <div class="kpi-grid-4">
          <div class="kpi-box"><div class="kpi-lbl">کارکرد دوره (${isCostPlus ? 'با حق‌الزحمه' : 'ناخالص'})</div><div class="kpi-val">${formatFaCurrency(d.effectivePeriodGross)} ${escapeHtml(currency)}</div></div>
          <div class="kpi-box"><div class="kpi-lbl">تجمعی تا پایان دوره</div><div class="kpi-val">${formatFaCurrency(d.cumulativeGross)} ${escapeHtml(currency)}</div></div>
          <div class="kpi-box"><div class="kpi-lbl">جمع کسورات دوره</div><div class="kpi-val">${formatFaCurrency(d.totalDeductions)} ${escapeHtml(currency)}</div></div>
          <div class="kpi-box"><div class="kpi-lbl">خالص قابل پرداخت دوره</div><div class="kpi-val">${formatFaCurrency(d.netPayable)} ${escapeHtml(currency)}</div></div>
        </div>
        <h3 class="sec-title">جدول محاسبه کسورات قانونی و تراز قابل پرداخت (${escapeHtml(currency)})</h3>
        <table class="official-table">
          <thead>
            <tr>
              <th>شرح ردیف مالی و کسورات قانونی پیمان</th>
              <th style="width:14%">ضریب / نرخ</th>
              <th style="width:18%">تجمعی تا دوره قبل</th>
              <th style="width:18%">مبلغ این دوره</th>
              <th style="width:18%">تجمعی تا پایان دوره</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>۱. ${isCostPlus ? 'جمع هزینه‌های مستقیم تاییدشده (Direct Cost)' : 'مبلغ ناخالص کارکرد تاییدشده'}</strong></td>
              <td class="c mono">${activeBd.weightedPeriodPct.toFixed(2)}٪ دوره</td>
              <td class="c mono">${formatFaCurrency(activeBd.previousGross)}</td>
              <td class="c mono"><strong>${formatFaCurrency(activeBd.periodGross)}</strong></td>
              <td class="c mono">${formatFaCurrency(activeBd.cumulativeGross)}</td>
            </tr>
            ${
              d.isCostPlus
                ? `
                  <tr>
                    <td>اضافه می‌شود: حق‌الزحمه مدیریت پیمان</td>
                    <td class="c mono">+${d.managementFeePercent}٪</td>
                    <td class="c mono">+${formatFaCurrency(d.prevManagementFeeAmount)}</td>
                    <td class="c mono">+${formatFaCurrency(d.managementFeeAmount)}</td>
                    <td class="c mono">+${formatFaCurrency(d.cumManagementFeeAmount)}</td>
                  </tr>
                  <tr class="subtotal-row">
                    <td colspan="2"><strong>جمع هزینه مستقیم و حق‌الزحمه (مبنای کسورات)</strong></td>
                    <td class="c mono">${formatFaCurrency(d.effectivePrevGross)}</td>
                    <td class="c mono">${formatFaCurrency(d.effectivePeriodGross)}</td>
                    <td class="c mono">${formatFaCurrency(d.cumulativeGross)}</td>
                  </tr>
                `
                : ''
            }
            <tr>
              <td>کسر می‌شود: سپرده حسن انجام کار</td>
              <td class="c mono">${d.performanceBondPercent}٪</td>
              <td class="c mono">(${formatFaCurrency(d.cumPerformanceBond - d.performanceBond)})</td>
              <td class="c mono">(${formatFaCurrency(d.performanceBond)})</td>
              <td class="c mono">(${formatFaCurrency(d.cumPerformanceBond)})</td>
            </tr>
            <tr>
              <td>کسر می‌شود: سپرده حق بیمه تامین اجتماعی</td>
              <td class="c mono">${d.insurancePercent}٪</td>
              <td class="c mono">(${formatFaCurrency(d.cumInsurance - d.insurance)})</td>
              <td class="c mono">(${formatFaCurrency(d.insurance)})</td>
              <td class="c mono">(${formatFaCurrency(d.cumInsurance)})</td>
            </tr>
            <tr>
              <td>کسر می‌شود: مالیات تکلیفی پیمان</td>
              <td class="c mono">${d.withholdingTaxPercent}٪</td>
              <td class="c mono">(${formatFaCurrency(d.cumWithholdingTax - d.withholdingTax)})</td>
              <td class="c mono">(${formatFaCurrency(d.withholdingTax)})</td>
              <td class="c mono">(${formatFaCurrency(d.cumWithholdingTax)})</td>
            </tr>
            <tr>
              <td>کسر می‌شود: استرداد اقساط پیش‌پرداخت ${d.totalAdvanceGranted > 0 ? `(مانده تعهد: ${formatFaCurrency(d.remainingAdvanceBalance)})` : ''}</td>
              <td class="c mono">${d.advancePercent}٪</td>
              <td class="c mono">(${formatFaCurrency(d.cumAdvanceAmortization - d.advanceAmortization)})</td>
              <td class="c mono">(${formatFaCurrency(d.advanceAmortization)})</td>
              <td class="c mono">(${formatFaCurrency(d.cumAdvanceAmortization)})</td>
            </tr>
            <tr class="subtotal-row">
              <td colspan="2"><strong>جمع کل کسورات قانونی پیمان</strong></td>
              <td class="c mono">(${formatFaCurrency(d.cumTotalDeductions - d.totalDeductions)})</td>
              <td class="c mono">(${formatFaCurrency(d.totalDeductions)})</td>
              <td class="c mono">(${formatFaCurrency(d.cumTotalDeductions)})</td>
            </tr>
            ${
              d.vatPercent > 0
                ? `
                  <tr>
                    <td>اضافه می‌شود: مالیات و عوارض ارزش افزوده (VAT)</td>
                    <td class="c mono">+${d.vatPercent}٪</td>
                    <td class="c mono">+${formatFaCurrency(d.cumVatAmount - d.vatAmount)}</td>
                    <td class="c mono">+${formatFaCurrency(d.vatAmount)}</td>
                    <td class="c mono">+${formatFaCurrency(d.cumVatAmount)}</td>
                  </tr>
                `
                : ''
            }
          </tbody>
          <tfoot>
            <tr class="totals-row">
              <td colspan="2">خالص مبلغ قابل پرداخت به پیمانکار (Net Payable)</td>
              <td class="c mono">${formatFaCurrency(d.cumNetPayable - d.netPayable)}</td>
              <td class="c mono">${formatFaCurrency(d.netPayable)} ${escapeHtml(currency)}</td>
              <td class="c mono">${formatFaCurrency(d.cumNetPayable)} ${escapeHtml(currency)}</td>
            </tr>
          </tfoot>
        </table>
        ${
          activeBd.statement.isFinalFrozen && activeBd.statement.financialSnapshot
            ? `<div style="margin-top:10px;padding:7px 10px;border:1px solid #a7f3d0;background:#ecfdf5;color:#065f46;border-radius:6px;font-size:9.5px;font-weight:bold;">
                تاییدیه اصالت سند: ارقام این برگ روکش مطابق تصویر مالی قطعی و غیرقابل تغییر (Frozen Snapshot) در زمان تصویب نهایی کارفرما ثبت شده است${
                  activeBd.statement.financialSnapshot.frozenBy
                    ? ` (تصویب‌کننده: ${escapeHtml(activeBd.statement.financialSnapshot.frozenBy)})`
                    : ''
                }.
              </div>`
            : ''
        }
      `;
    } else if (config.kind === 'CHAPTERS_SUMMARY') {
      reportTitle = `خلاصه مالی سرفصل‌های اصلی (فصول) — صورت‌وضعیت شماره ${activeBd.statement.number}`;
      docCode = `CBS-CHP-${activeBd.statement.number}`;

      innerSectionsHtml = `
        ${config.includeContractTermsBox ? renderContractInfoGridHtml(project, activeBd.statement) : ''}
        <table class="official-table">
          <thead>
            <tr>
              <th style="width:5%">ردیف</th>
              <th style="width:10%">کد سرفصل</th>
              <th style="width:27%">عنوان سرفصل اصلی</th>
              <th style="width:8%">وزن ٪</th>
              <th style="width:13%">مبلغ کل پیمان</th>
              <th style="width:12%">تجمعی قبل</th>
              <th style="width:12%">کارکرد این دوره</th>
              <th style="width:13%">تجمعی کل (٪)</th>
            </tr>
          </thead>
          <tbody>
            ${activeBd.rootChapters
              .map(
                (rc, idx) => `
                  <tr>
                    <td class="c">${formatFaNumber(idx + 1)}</td>
                    <td class="c mono"><strong>${escapeHtml(rc.code)}</strong></td>
                    <td><strong>${escapeHtml(rc.title)}</strong></td>
                    <td class="c mono">${rc.weightPercent.toFixed(2)}٪</td>
                    <td class="c mono">${formatFaCurrency(rc.budget)}</td>
                    <td class="c mono">${formatFaCurrency(rc.prevAmount)}</td>
                    <td class="c mono"><strong>${formatFaCurrency(rc.periodAmount)}</strong></td>
                    <td class="c mono">${formatFaCurrency(rc.cumAmount)} (${rc.cumPct.toFixed(1)}٪)</td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
          <tfoot>
            <tr class="totals-row">
              <td colspan="3">جمع کل سرفصل‌های اصلی (${formatFaNumber(activeBd.rootChapters.length)} سرفصل)</td>
              <td class="c mono">۱۰۰.۰۰٪</td>
              <td class="c mono">${formatFaCurrency(activeBd.contractTotal)}</td>
              <td class="c mono">${formatFaCurrency(activeBd.previousGross)}</td>
              <td class="c mono">${formatFaCurrency(activeBd.periodGross)}</td>
              <td class="c mono">${formatFaCurrency(activeBd.cumulativeGross)} (${activeBd.weightedCumPct.toFixed(1)}٪)</td>
            </tr>
          </tfoot>
        </table>
      `;
    } else if (config.kind === 'DETAILED_BREAKDOWN') {
      reportTitle = `گزارش تفصیلی کارکرد ساختار شکست — صورت‌وضعیت شماره ${activeBd.statement.number}`;
      docCode = `CBS-DET-${activeBd.statement.number}`;

      const displayRows = config.onlyActiveRows
        ? activeBd.orderedNodes.filter((n) => n.currVal > 0 || n.prevVal > 0)
        : activeBd.orderedNodes;

      innerSectionsHtml = `
        ${config.includeContractTermsBox ? renderContractInfoGridHtml(project, activeBd.statement) : ''}
        <table class="official-table">
          <thead>
            <tr>
              <th style="width:9%">کد</th>
              <th style="width:27%">شرح ${escapeHtml(contractMeta.itemLabel)}</th>
              <th style="width:7%">وزن ٪</th>
              <th style="width:12%">${escapeHtml(contractMeta.budgetColLabel)}</th>
              <th style="width:9%">تجمعی قبل</th>
              <th style="width:8%">دوره ٪</th>
              <th style="width:12%">مبلغ این دوره</th>
              <th style="width:8%">تجمعی ٪</th>
              <th style="width:12%">ارزش تجمعی کل</th>
              ${isLumpSum || isCostPlus ? '<th style="width:12%">مستند / سند</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${displayRows
              .map((r) => {
                const indent = r.depth * 14;
                const rowClass = !r.isLeaf ? 'subtotal-row' : '';
                const refText = isLumpSum
                  ? r.milestoneNote || r.node.milestoneCondition || '—'
                  : isCostPlus
                    ? r.invoiceReference || (r.isLeaf ? `+${r.feePercent}٪` : '—')
                    : '';
                return `
                  <tr class="${rowClass}">
                    <td class="c mono">${escapeHtml(r.node.code)}</td>
                    <td style="padding-right:${6 + indent}px">${!r.isLeaf ? '<strong>' : ''}${escapeHtml(r.node.title)}${!r.isLeaf ? '</strong>' : ''}</td>
                    <td class="c mono">${r.weightPercent.toFixed(2)}٪</td>
                    <td class="c mono">${formatFaCurrency(r.budget)}</td>
                    <td class="c mono">${r.prevPct.toFixed(1)}٪</td>
                    <td class="c mono"><strong>${r.currPct.toFixed(1)}٪</strong></td>
                    <td class="c mono"><strong>${formatFaCurrency(r.currVal)}</strong></td>
                    <td class="c mono">${r.cumPct.toFixed(1)}٪</td>
                    <td class="c mono">${formatFaCurrency(r.cumVal)}</td>
                    ${isLumpSum || isCostPlus ? `<td class="c">${escapeHtml(refText)}</td>` : ''}
                  </tr>
                `;
              })
              .join('')}
          </tbody>
          <tfoot>
            <tr class="totals-row">
              <td colspan="2">جمع کل صورت‌وضعیت دوره ${escapeHtml(activeBd.statement.number)}</td>
              <td class="c mono">۱۰۰.۰۰٪</td>
              <td class="c mono">${formatFaCurrency(activeBd.contractTotal)}</td>
              <td class="c mono">${formatFaCurrency(activeBd.previousGross)}</td>
              <td class="c mono">${activeBd.weightedPeriodPct.toFixed(2)}٪</td>
              <td class="c mono">${formatFaCurrency(activeBd.periodGross)}</td>
              <td class="c mono">${activeBd.weightedCumPct.toFixed(2)}٪</td>
              <td class="c mono">${formatFaCurrency(activeBd.cumulativeGross)}</td>
              ${isLumpSum || isCostPlus ? `<td class="c">${isCostPlus ? `حق‌الزحمه: +${formatFaCurrency(activeBd.deductions.managementFeeAmount)}` : 'سرجمع'}</td>` : ''}
            </tr>
          </tfoot>
        </table>
      `;
    } else {
      // TRI_PARTY_AUDIT
      reportTitle = `گزارش ممیزی و مقایسه سه‌جانبه (پیمانکار / مشاور / کارفرما) — دوره ${activeBd.statement.number}`;
      docCode = `CBS-TRI-${activeBd.statement.number}`;

      const leafRows = activeBd.orderedNodes.filter(
        (n) =>
          n.isLeaf &&
          (!config.onlyActiveRows ||
            n.currVal > 0 ||
            n.contractorVal > 0 ||
            n.consultantVal > 0 ||
            n.employerVal > 0),
      );

      innerSectionsHtml = `
        ${config.includeContractTermsBox ? renderContractInfoGridHtml(project, activeBd.statement) : ''}
        <div class="kpi-grid-4">
          <div class="kpi-box"><div class="kpi-lbl">ادعایی پیمانکار</div><div class="kpi-val">${formatFaCurrency(activeBd.contractorPeriodGross)} ${escapeHtml(currency)}</div></div>
          <div class="kpi-box"><div class="kpi-lbl">تایید / اصلاح مشاور</div><div class="kpi-val">${formatFaCurrency(activeBd.consultantPeriodGross)} ${escapeHtml(currency)}</div></div>
          <div class="kpi-box"><div class="kpi-lbl">تصویب کارفرما</div><div class="kpi-val">${formatFaCurrency(activeBd.employerPeriodGross)} ${escapeHtml(currency)}</div></div>
          <div class="kpi-box"><div class="kpi-lbl">اختلاف مصوب با ادعا</div><div class="kpi-val">${formatFaCurrency(activeBd.periodGross - activeBd.contractorPeriodGross)} ${escapeHtml(currency)}</div></div>
        </div>
        <table class="official-table">
          <thead>
            <tr>
              <th style="width:9%">کد</th>
              <th style="width:27%">شرح بسته / مرحله</th>
              <th style="width:12%">مبلغ ردیف</th>
              <th style="width:13%">ادعای پیمانکار</th>
              <th style="width:13%">تایید مشاور</th>
              <th style="width:13%">تصویب کارفرما</th>
              <th style="width:13%">اختلاف (مصوب - ادعا)</th>
            </tr>
          </thead>
          <tbody>
            ${leafRows
              .map((r) => {
                const diff = r.currVal - r.contractorVal;
                return `
                  <tr>
                    <td class="c mono">${escapeHtml(r.node.code)}</td>
                    <td>${escapeHtml(r.node.title)}</td>
                    <td class="c mono">${formatFaCurrency(r.budget)}</td>
                    <td class="c mono">${formatFaCurrency(r.contractorVal)} (${r.contractorPct.toFixed(1)}٪)</td>
                    <td class="c mono">${formatFaCurrency(r.consultantVal)} (${r.consultantPct.toFixed(1)}٪)</td>
                    <td class="c mono">${formatFaCurrency(r.employerVal)} (${r.employerPct.toFixed(1)}٪)</td>
                    <td class="c mono"><strong>${diff > 0 ? '+' : ''}${formatFaCurrency(diff)}</strong></td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
          <tfoot>
            <tr class="totals-row">
              <td colspan="3">جمع کل ممیزی سه‌جانبه دوره</td>
              <td class="c mono">${formatFaCurrency(activeBd.contractorPeriodGross)}</td>
              <td class="c mono">${formatFaCurrency(activeBd.consultantPeriodGross)}</td>
              <td class="c mono">${formatFaCurrency(activeBd.employerPeriodGross)}</td>
              <td class="c mono">${formatFaCurrency(activeBd.periodGross - activeBd.contractorPeriodGross)}</td>
            </tr>
          </tfoot>
        </table>
      `;
    }
  }

  const signatories = resolveAggregatedSignatories(
    signatureDocs,
    project,
    config.includeDigitalSignatures,
  );

  return assembleOfficialReportParts({
    project,
    reportTitle,
    subTitle,
    docCode,
    scopeText,
    orientation: config.orientation,
    innerSectionsHtml,
    signatories,
  });
};

export const exportCbsStatementReportXlsx = ({
  project,
  targetStatement,
  allProjectStatements,
  nodes,
  config,
}: {
  project: Project | undefined;
  targetStatement: CbsReportStatement | null;
  allProjectStatements: CbsReportStatement[];
  nodes: CbsReportNode[];
  config: CbsStatementsReportConfig;
}) => {
  const wb = XLSX.utils.book_new();
  const sorted = [...allProjectStatements].sort(
    (a, b) => normalizeStmtNum(a.number) - normalizeStmtNum(b.number),
  );

  if (config.kind === 'SUMMARY_ALL') {
    const rows = sorted.map((s, i) => {
      const bd = computeCbsStatementReportBreakdown(s, sorted, nodes, project);
      return {
        'ردیف': i + 1,
        'شماره': s.number,
        'نوع': getStatementTypeLabel(s.statementType),
        'بازه': `${s.startDate || s.date} الی ${s.endDate || s.date}`,
        'شرح': s.description || '',
        'پیشرفت دوره (%)': Number(bd.weightedPeriodPct.toFixed(2)),
        'ناخالص دوره': bd.deductions.effectivePeriodGross,
        'جمع کسورات': bd.deductions.totalDeductions,
        'ارزش افزوده': bd.deductions.vatAmount,
        'خالص قابل پرداخت': bd.deductions.netPayable,
      };
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'خلاصه صورت وضعیت ها');
  } else if (targetStatement) {
    const bd = computeCbsStatementReportBreakdown(targetStatement, sorted, nodes, project);
    if (config.kind === 'CHAPTERS_SUMMARY') {
      const rows = bd.rootChapters.map((rc, i) => ({
        'ردیف': i + 1,
        'کد': rc.code,
        'عنوان سرفصل': rc.title,
        'وزن %': rc.weightPercent,
        'مبلغ پیمان': rc.budget,
        'تجمعی قبل': rc.prevAmount,
        'کارکرد دوره': rc.periodAmount,
        'تجمعی کل': rc.cumAmount,
        'درصد تجمعی': Number(rc.cumPct.toFixed(2)),
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'خلاصه سرفصل ها');
    } else {
      const rows = bd.orderedNodes.map((r) => ({
        'کد': r.node.code,
        'شرح': r.node.title,
        'نوع': r.isLeaf ? 'بسته اجرایی' : 'سرفصل',
        'وزن %': r.weightPercent,
        'مبلغ مبنا': r.budget,
        'تجمعی قبل %': Number(r.prevPct.toFixed(2)),
        'ادعای پیمانکار': r.contractorVal,
        'تایید مشاور': r.consultantVal,
        'تصویب کارفرما': r.employerVal,
        'کارکرد دوره %': Number(r.currPct.toFixed(2)),
        'مبلغ دوره': r.currVal,
        'تجمعی کل': r.cumVal,
        'مانده': r.remainingVal,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), `صورت وضعیت ${targetStatement.number}`);
    }
  }

  XLSX.writeFile(
    wb,
    `CBS_Report_${config.kind}_${project?.contractNumber || 'Project'}.xlsx`,
  );
};

export const buildOfficialCbsBaselineReportParts = ({
  project,
  nodes,
  visibleNodes,
  getRealizedPct,
  currentVersion,
  config,
}: {
  project: Project | undefined;
  nodes: CbsReportNode[];
  visibleNodes: CbsReportNode[];
  getRealizedPct: (nodeId: string) => number;
  currentVersion: string;
  config: CbsBaselineReportConfig;
}): OfficialEstimateReportParts => {
  const currency = project?.currency || 'ریال';
  const meta = getContractTypeMeta(project?.contractType);
  const isLumpSum = project?.contractType === 'LUMP_SUM';
  const isCostPlus = project?.contractType === 'COST_PLUS';
  const { map: rollups, leafTotal, childrenMap } = computeCbsTreeRollups(nodes);

  const sourceNodes = config.scopeMode === 'ACTIVE_FILTERS' ? visibleNodes : nodes;
  const totalBudget = leafTotal > 0 ? leafTotal : Number(project?.initialBudget || 0);

  const leafNodes = nodes.filter((n) => (childrenMap.get(n.id) || []).length === 0);
  const totalEarned = leafNodes.reduce((s, n) => {
    const b = rollups[n.id]?.budget || 0;
    const p = getRealizedPct(n.id);
    return s + Math.round((b * p) / 100);
  }, 0);
  const realizedPct = totalBudget > 0 ? (totalEarned / totalBudget) * 100 : 0;

  let reportTitle = 'برآورد و ساختار شکست هزینه مبنای پیمان (CBS)';
  if (isLumpSum) reportTitle = 'جدول تفکیک مبلغ پیمان و مراحل پرداخت (قرارداد سرجمع)';
  if (isCostPlus) reportTitle = 'ساختار مراکز هزینه هدف و حق‌الزحمه (قرارداد مدیریت پیمان)';

  if (config.kind === 'ROOT_CHAPTERS') {
    reportTitle = `خلاصه مدیریتی سرفصل‌های اصلی — ${reportTitle}`;
  } else if (config.kind === 'LEAF_SCHEDULE') {
    reportTitle = `فهرست اجرایی بسته‌ها / مراحل — ${reportTitle}`;
  }

  const rootChapters = nodes.filter((n) => !n.parentId);
  const rowsToRender =
    config.kind === 'ROOT_CHAPTERS'
      ? rootChapters
      : config.kind === 'LEAF_SCHEDULE'
        ? sourceNodes.filter((n) => (childrenMap.get(n.id) || []).length === 0)
        : sourceNodes;

  const totalEtc = Math.max(0, totalBudget - totalEarned);

  const innerSectionsHtml = `
    ${config.includeContractTermsBox ? renderContractInfoGridHtml(project) : ''}
    <div class="kpi-grid-4">
      <div class="kpi-box"><div class="kpi-lbl">مبلغ برآورد مبنا (BAC)</div><div class="kpi-val">${formatFaCurrency(totalBudget)} ${escapeHtml(currency)}</div></div>
      <div class="kpi-box"><div class="kpi-lbl">تعداد ردیف‌های گزارش</div><div class="kpi-val">${formatFaNumber(rowsToRender.length)} ردیف</div></div>
      <div class="kpi-box"><div class="kpi-lbl">ارزش کسب‌شده (EV)</div><div class="kpi-val">${formatFaCurrency(totalEarned)} (${realizedPct.toFixed(1)}٪)</div></div>
      <div class="kpi-box"><div class="kpi-lbl">مانده کار (ETC)</div><div class="kpi-val">${formatFaCurrency(totalEtc)} ${escapeHtml(currency)}</div></div>
    </div>
    <table class="official-table">
      <thead>
        <tr>
          <th style="width:5%">ردیف</th>
          <th style="width:10%">کد</th>
          <th>شرح ${escapeHtml(meta.itemLabel)}</th>
          ${config.includeUnitPriceCols ? '<th style="width:8%">واحد</th><th style="width:9%">مقدار</th><th style="width:11%">فی واحد</th>' : ''}
          <th style="width:8%">وزن ٪</th>
          <th style="width:14%">${escapeHtml(meta.budgetColLabel)}</th>
          ${config.includeProgressCols ? '<th style="width:8%">محقق٪</th><th style="width:12%">مانده ETC</th>' : ''}
        </tr>
      </thead>
      <tbody>
        ${rowsToRender
          .map((node, idx) => {
            const aggB = rollups[node.id]?.budget ?? Number(node.budget || 0);
            const effW = rollups[node.id]?.weightPercent ?? Number(node.weightPercent || 0);
            const pct = getRealizedPct(node.id);
            const etc = Math.max(0, aggB - Math.round((aggB * pct) / 100));
            const isLeaf = (childrenMap.get(node.id) || []).length === 0;
            const indent = config.kind === 'FULL_TREE' ? (node.level || 0) * 14 : 0;
            return `
              <tr class="${!isLeaf && config.kind === 'FULL_TREE' ? 'subtotal-row' : ''}">
                <td class="c">${formatFaNumber(idx + 1)}</td>
                <td class="c mono">${escapeHtml(node.code)}</td>
                <td style="padding-right:${6 + indent}px">${!isLeaf ? '<strong>' : ''}${escapeHtml(node.title)}${!isLeaf ? '</strong>' : ''}</td>
                ${
                  config.includeUnitPriceCols
                    ? `<td class="c">${escapeHtml(node.unit || '—')}</td><td class="c mono">${formatFaNumber(node.quantity || 0)}</td><td class="c mono">${formatFaCurrency(node.unitPrice || 0)}</td>`
                    : ''
                }
                <td class="c mono">${effW.toFixed(2)}٪</td>
                <td class="c mono"><strong>${formatFaCurrency(aggB)}</strong></td>
                ${
                  config.includeProgressCols
                    ? `<td class="c mono">${pct.toFixed(1)}٪</td><td class="c mono">${formatFaCurrency(etc)}</td>`
                    : ''
                }
              </tr>
            `;
          })
          .join('')}
      </tbody>
      <tfoot>
        <tr class="totals-row">
          <td colspan="${config.includeUnitPriceCols ? 6 : 3}">جمع کل ساختار شکست مبنای پیمان (نسخه ${escapeHtml(currentVersion)})</td>
          <td class="c mono">۱۰۰.۰۰٪</td>
          <td class="c mono">${formatFaCurrency(totalBudget)} ${escapeHtml(currency)}</td>
          ${
            config.includeProgressCols
              ? `<td class="c mono">${realizedPct.toFixed(1)}٪</td><td class="c mono">${formatFaCurrency(totalEtc)}</td>`
              : ''
          }
        </tr>
      </tfoot>
    </table>
  `;

  const signatories = resolveAggregatedSignatories(
    [],
    project,
    config.includeDigitalSignatures,
  );

  return assembleOfficialReportParts({
    project,
    reportTitle,
    subTitle: `${meta.shortLabel} — نسخه ${currentVersion}`,
    docCode: `CBS-BAC-${currentVersion}`,
    scopeText:
      config.scopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
        ? `فیلتر فعال: ${config.activeFiltersSummary}`
        : `کل ساختار (${formatFaNumber(rowsToRender.length)} ردیف)`,
    orientation: config.orientation,
    innerSectionsHtml,
    signatories,
  });
};

export const exportCbsBaselineReportXlsx = ({
  project,
  nodes,
  visibleNodes,
  getRealizedPct,
  config,
}: {
  project: Project | undefined;
  nodes: CbsReportNode[];
  visibleNodes: CbsReportNode[];
  getRealizedPct: (nodeId: string) => number;
  config: CbsBaselineReportConfig;
}) => {
  const { map: rollups, childrenMap } = computeCbsTreeRollups(nodes);
  const sourceNodes = config.scopeMode === 'ACTIVE_FILTERS' ? visibleNodes : nodes;
  const rowsToRender =
    config.kind === 'ROOT_CHAPTERS'
      ? nodes.filter((n) => !n.parentId)
      : config.kind === 'LEAF_SCHEDULE'
        ? sourceNodes.filter((n) => (childrenMap.get(n.id) || []).length === 0)
        : sourceNodes;

  const excelRows = rowsToRender.map((node, idx) => {
    const aggB = rollups[node.id]?.budget ?? Number(node.budget || 0);
    const effW = rollups[node.id]?.weightPercent ?? Number(node.weightPercent || 0);
    const pct = getRealizedPct(node.id);
    const earned = Math.round((aggB * pct) / 100);
    return {
      'ردیف': idx + 1,
      'کد': node.code,
      'عنوان': node.title,
      'واحد': node.unit || '-',
      'مقدار': Number(node.quantity || 0),
      'فی واحد': Number(node.unitPrice || 0),
      'وزن (%)': effW,
      'برآورد مبنا (BAC)': aggB,
      'درصد محقق شده': Number(pct.toFixed(2)),
      'ارزش کسب شده (EV)': earned,
      'مانده (ETC)': Math.max(0, aggB - earned),
    };
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(excelRows), 'ساختار شکست مبنا');
  XLSX.writeFile(wb, `CBS_Baseline_${config.kind}_${project?.contractNumber || 'Project'}.xlsx`);
};
