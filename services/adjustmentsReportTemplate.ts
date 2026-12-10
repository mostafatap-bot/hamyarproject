import {
  AdjustmentRecord,
  EstimateItem,
  MetreRow,
  Project,
  ProjectMinute,
  Statement,
  WorkflowStatus,
} from '../types';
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
import { MultiplierResolver } from './minutesReportTemplate';
import { numberToPersianWords, parsePersianNum } from './statementsReportTemplate';
import {
  KNOWN_DISCIPLINES,
  detectDiscipline,
  getMultiDisciplineChapterTitle,
} from '../src/utils/adjustmentDisciplineHelpers';

export type AdjustmentReportKind =
  | 'SUMMARY_ALL'
  | 'SINGLE_CALCULATION'
  | 'DISCIPLINE_CHAPTER_SUMMARY'
  | 'COMPARISON';

export type AdjustmentScopeMode = 'ALL_PROJECT' | 'ACTIVE_FILTERS';
export type AdjustmentWorkflowFilter = 'ALL' | 'IN_REVIEW_AND_APPROVED' | 'APPROVED_ONLY';
export type AdjustmentComparisonChangeFilter = 'ALL' | 'CHANGED_ONLY';

export interface AdjustmentsReportConfig {
  kind: AdjustmentReportKind;
  orientation: OfficialPrintOrientation;
  // SUMMARY_ALL options
  allScopeMode: AdjustmentScopeMode;
  allWorkflowFilter: AdjustmentWorkflowFilter;
  includeCoverageMatrix: boolean;
  // SINGLE_CALCULATION options
  includeDelayAndCapInfo: boolean;
  includeCumulativeChainCols: boolean;
  includeStarredBreakdown: boolean;
  // COMPARISON options
  compareBaseAdjustmentId: string; // 'AUTO_PREV_OR_PROV' or specific AdjustmentRecord.id
  comparisonChangeFilter: AdjustmentComparisonChangeFilter;
  // Shared
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export interface ComputedAdjustmentChapterRow {
  periodId: string;
  periodTitle: string;
  periodDays: number;
  totalDays: number;
  timeRatio: number;
  disciplineKey: string;
  disciplineTitle: string;
  chapterCode: string;
  chapterTitle: string;
  prevCumulativeWork: number;
  currCumulativeWork: number;
  periodWorkAmount: number;
  starredPortionAmount: number;
  baseIndex: number;
  performanceIndex: number;
  capIndex?: number;
  effectivePerfIndex: number;
  starredBaseIndexOverride?: number;
  kFactor: number; // e.g., 0.1425 (14.25%)
  adjustmentAmount: number;
  hasStarredOverrideApplied: boolean;
  hasCapApplied: boolean;
}

export interface ComputedAdjustmentPeriodGroup {
  periodId: string;
  periodTitle: string;
  days: number;
  totalDays: number;
  ratio: number;
  rows: ComputedAdjustmentChapterRow[];
  periodWeightedWorkSum: number;
  periodAdjustmentSum: number;
}

export interface ComputedAdjustmentBreakdown {
  record: AdjustmentRecord;
  linkedStatement: Statement | null;
  adjType: 'PROVISIONAL' | 'FINAL' | 'DIFFERENTIAL';
  adjTypeLabel: string;
  delayType: 'ON_TIME' | 'AUTHORIZED_DELAY' | 'UNAUTHORIZED_DELAY';
  delayTypeLabel: string;
  workflowLabel: string;
  isApproved: boolean;
  isInReview: boolean;
  isDraft: boolean;
  periodGroups: ComputedAdjustmentPeriodGroup[];
  flatRows: ComputedAdjustmentChapterRow[];
  totalBaseWorkAmount: number;
  excludedInvoiceAmount: number;
  starredTotalAmount: number;
  grossAdjustment: number;
  deductedProvisional: number;
  netPayableAdjustment: number;
  weightedAverageK: number;
  weightedIndexGrowthPercent: number;
  priorCumulativeAdj: number;
  currCumulativeAdj: number;
  isOutOfSync: boolean;
  liveStatementNetWork: number;
}

export interface ComputedDisciplineChapterAggRow {
  disciplineKey: string;
  disciplineTitle: string;
  chapterCode: string;
  chapterTitle: string;
  baseWorkAmount: number; // full period net work for this chapter
  weightedBaseIndex: number;
  weightedEffectivePerfIndex: number;
  effectiveK: number;
  adjustmentAmount: number;
  sharePercent: number;
}

export interface ComputedDisciplineGroup {
  disciplineKey: string;
  disciplineTitle: string;
  chapters: ComputedDisciplineChapterAggRow[];
  totalBaseWork: number;
  totalAdjustment: number;
  avgK: number;
  sharePercent: number;
}

export interface ComputedAdjustmentCoverageItem {
  statement: Statement;
  netPeriodWork: number;
  primaryAdjustment: AdjustmentRecord | null;
  finalAdjustment: AdjustmentRecord | null;
  provisionalAdjustment: AdjustmentRecord | null;
  statusLabel: string;
  isOutOfSync: boolean;
  netPayableAmount: number;
}

export interface ComputedAdjustmentComparisonRow {
  disciplineKey: string;
  disciplineTitle: string;
  chapterCode: string;
  chapterTitle: string;
  baseWorkAmount: number;
  currWorkAmount: number;
  baseAvgIndex: number;
  currAvgIndex: number;
  baseK: number;
  currK: number;
  baseAdjAmount: number;
  currAdjAmount: number;
  diffAdjAmount: number;
  isChanged: boolean;
}

export interface ComputedAdjustmentWorkspace {
  isCBS: boolean;
  contractBaseIndexPeriod: string;
  initialBudget: number;
  allBreakdowns: ComputedAdjustmentBreakdown[];
  coverageItems: ComputedAdjustmentCoverageItem[];
  coveredStatementsCount: number;
  totalStatementsCount: number;
  approvedAdjustmentTotal: number;
  pendingAdjustmentTotal: number;
  draftAdjustmentTotal: number;
  finalCount: number;
  provisionalCount: number;
  differentialCount: number;
  avgProjectK: number;
  avgProjectGrowthPercent: number;
  ratioToContractPercent: number;
  targetAdjustment: AdjustmentRecord | null;
  targetBreakdown: ComputedAdjustmentBreakdown | null;
  disciplineSummary: ComputedDisciplineGroup[];
  comparison: {
    baseAdjustment: AdjustmentRecord | null;
    baseBreakdown: ComputedAdjustmentBreakdown | null;
    baseLabel: string;
    rows: ComputedAdjustmentComparisonRow[];
    baseTotalNet: number;
    currTotalNet: number;
    diffTotal: number;
  };
  signatories: OfficialSignatoryBox[];
}

export interface ComputeAdjustmentWorkspaceParams {
  targetAdjustment: AdjustmentRecord | null;
  project: Project | undefined;
  selectedProjectId: string;
  adjustments: AdjustmentRecord[];
  statements: Statement[];
  minutes: ProjectMinute[];
  metres: MetreRow[];
  estimates?: EstimateItem[];
  cbsNodes?: any[];
  config: AdjustmentsReportConfig;
  getRowEffectivePrice: (row: any) => number;
  getMultipliers: MultiplierResolver;
  activeFilters: {
    searchQuery: string;
    statusFilter: string;
    typeFilter: string;
  };
}

const toEngDigits = (str?: string): string =>
  String(str || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

const cleanChapterCode = (rawCode?: string): string => {
  const cleaned = toEngDigits(String(rawCode || ''))
    .replace(/^[*#\s-]+/, '')
    .trim();
  if (!cleaned) return '01';
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (!digitsOnly) return '01';
  if (digitsOnly.length === 5) return digitsOnly.padStart(6, '0').substring(0, 2);
  const ch = digitsOnly.substring(0, 2);
  if (ch.length === 1 && !isNaN(Number(ch))) return '0' + ch;
  return ch;
};

const parseCompositeChapterKey = (
  rawKey: string,
  fallbackDiscipline?: string,
): { disciplineKey: string; chapterCode: string } => {
  const str = String(rawKey || '').trim();
  if (str.includes('_')) {
    const [disc, ch] = str.split('_');
    return {
      disciplineKey: disc || fallbackDiscipline || 'CIVIL',
      chapterCode: cleanChapterCode(ch),
    };
  }
  return {
    disciplineKey: fallbackDiscipline || 'CIVIL',
    chapterCode: cleanChapterCode(str),
  };
};

const makeCompositeChapterKey = (disciplineKey: string, chapterCode: string): string =>
  `${disciplineKey || 'CIVIL'}_${cleanChapterCode(chapterCode)}`;

const formatSignedCurrency = (val: number): string => {
  const r = Math.round(Number.isFinite(val) ? val : 0);
  if (r === 0) return '۰';
  if (r < 0) return `(${Math.abs(r).toLocaleString('fa-IR')}-)`;
  return `+${r.toLocaleString('fa-IR')}`;
};

const formatSignedPct = (pct: number, decimals = 2): string => {
  const n = Number.isFinite(pct) ? pct : 0;
  if (Math.abs(n) < 0.005) return '۰/۰۰٪';
  const formatted = Math.abs(n).toLocaleString('fa-IR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return n < 0 ? `(${formatted}-)٪` : `+${formatted}٪`;
};

const getAdjustmentTypeLabel = (type?: string): string => {
  if (type === 'PROVISIONAL') return 'علی‌الحساب (موقت)';
  if (type === 'DIFFERENTIAL') return 'مابه‌التفاوت قطعی و موقت';
  return 'تعدیل قطعی';
};

const getDelayTypeLabel = (delayType?: string): string => {
  if (delayType === 'AUTHORIZED_DELAY') return 'تاخیر مجاز پیمان';
  if (delayType === 'UNAUTHORIZED_DELAY') return 'تاخیر غیرمجاز (با سقف شاخص)';
  return 'در مدت اولیه پیمان';
};

const classifyAdjustmentWorkflow = (adj: AdjustmentRecord) => {
  const st = WorkflowService.getStatus(adj as any);
  const isApproved =
    Boolean(adj.isFinalFrozen) ||
    st === WorkflowStatus.APPROVED_FINAL ||
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
    st === WorkflowStatus.APPROVED_INTERNAL ||
    (adj.status as any) === 'APPROVED';
  const isDraft = st === WorkflowStatus.DRAFT || st === WorkflowStatus.REJECTED;
  const isInReview = !isApproved && !isDraft;
  const label = adj.isFinalFrozen ? 'تایید نهایی / قطعی' : WorkflowService.getStatusLabel(adj as any);
  return { isApproved, isInReview, isDraft, label };
};

const calculateChapterAdjustmentValue = (
  amount: number,
  baseIdx: number,
  perfIdx: number,
  ratio: number,
  coeff: number,
  delayType?: 'ON_TIME' | 'AUTHORIZED_DELAY' | 'UNAUTHORIZED_DELAY',
  capIdx?: number,
  starredPortionAmount?: number,
  starredBaseIndexOverride?: number,
) => {
  if (!baseIdx || baseIdx <= 0) {
    return {
      val: 0,
      effectivePerfIdx: perfIdx,
      hasCapApplied: false,
      hasStarredOverrideApplied: false,
    };
  }
  const hasCapApplied = Boolean(
    delayType === 'UNAUTHORIZED_DELAY' && capIdx && capIdx > 0 && perfIdx > capIdx,
  );
  const effectivePerfIdx =
    delayType === 'UNAUTHORIZED_DELAY' && capIdx && capIdx > 0
      ? Math.min(perfIdx, capIdx)
      : perfIdx;

  if (
    starredPortionAmount &&
    starredPortionAmount > 0 &&
    starredBaseIndexOverride &&
    starredBaseIndexOverride > 0 &&
    amount > 0
  ) {
    const clampedStarred = Math.min(amount, starredPortionAmount);
    const normalAmount = Math.max(0, amount - clampedStarred);
    const normalAdj = normalAmount * (effectivePerfIdx / baseIdx - 1) * ratio * coeff;
    const starredAdj =
      clampedStarred * (effectivePerfIdx / starredBaseIndexOverride - 1) * ratio * coeff;
    return {
      val: normalAdj + starredAdj,
      effectivePerfIdx,
      hasCapApplied,
      hasStarredOverrideApplied: true,
    };
  }

  return {
    val: amount * (effectivePerfIdx / baseIdx - 1) * ratio * coeff,
    effectivePerfIdx,
    hasCapApplied,
    hasStarredOverrideApplied: false,
  };
};

export const computeAdjustmentWorkspace = ({
  targetAdjustment,
  project,
  selectedProjectId,
  adjustments,
  statements,
  metres,
  estimates = [],
  cbsNodes = [],
  config,
  getRowEffectivePrice,
  getMultipliers,
  activeFilters,
}: ComputeAdjustmentWorkspaceParams): ComputedAdjustmentWorkspace => {
  const cType = String(project?.contractType || '').trim().toUpperCase();
  const isCBS =
    cType === 'CBS' ||
    cType === 'LUMP_SUM' ||
    cType === 'COST_PLUS' ||
    cType === 'ساختار شکست' ||
    cType === 'WBS';

  // Combine statements prop with hamyar_cbs_statements safely
  const allCombinedStatements: Statement[] = [...(statements || [])];
  try {
    const cbsRaw = localStorage.getItem('hamyar_cbs_statements');
    if (cbsRaw) {
      const parsed = JSON.parse(cbsRaw);
      if (Array.isArray(parsed)) {
        parsed.forEach((cs: any) => {
          if (!allCombinedStatements.some((s) => s.id === cs.id)) {
            allCombinedStatements.push(cs);
          }
        });
      }
    }
  } catch {
    // ignore storage parse failure
  }

  const projectStatements = allCombinedStatements
    .filter(
      (s) =>
        s &&
        String(s.projectId) === String(selectedProjectId) &&
        !(s as any).isArchived,
    )
    .sort((a, b) => parsePersianNum(a.number) - parsePersianNum(b.number));

  const projectAdjustmentsAll = (adjustments || [])
    .filter(
      (a) =>
        a &&
        String(a.projectId) === String(selectedProjectId) &&
        !(a as any).isArchived,
    )
    .sort((a, b) => {
      const stmtA = allCombinedStatements.find((s) => s.id === a.statementId);
      const stmtB = allCombinedStatements.find((s) => s.id === b.statementId);
      const numA = stmtA ? parsePersianNum(stmtA.number) : parsePersianNum(a.number);
      const numB = stmtB ? parsePersianNum(stmtB.number) : parsePersianNum(b.number);
      if (numA !== numB) return numA - numB;
      return parsePersianNum(a.number) - parsePersianNum(b.number);
    });

  // Resolve CBS nodes once
  let projCbsNodes: any[] = (cbsNodes || []).filter(
    (n) => String(n.projectId) === String(selectedProjectId),
  );
  if (projCbsNodes.length === 0) {
    try {
      const rawNodes = localStorage.getItem('hamyar_cbs_nodes');
      if (rawNodes) {
        projCbsNodes = JSON.parse(rawNodes).filter(
          (n: any) => String(n.projectId) === String(selectedProjectId),
        );
      }
    } catch {
      // ignore
    }
  }

  const projEstimates = (estimates || []).filter(
    (e) => String(e.projectId) === String(selectedProjectId) && !(e as any).isArchived,
  );

  // Cache chapter breakdowns per (statementId + excludeInvoice)
  interface StmtBreakdownCache {
    netMap: Map<string, number>;
    currMap: Map<string, number>;
    prevMap: Map<string, number>;
    starredNetMap: Map<string, number>;
    excludedInvoiceAmount: number;
    starredAmount: number;
    totalNetPeriod: number;
  }
  const stmtBreakdownCache = new Map<string, StmtBreakdownCache>();

  const getStatementBreakdown = (
    statementId: string,
    excludeInvoice: boolean,
  ): StmtBreakdownCache => {
    const cacheKey = `${statementId}__${excludeInvoice ? '1' : '0'}`;
    const cached = stmtBreakdownCache.get(cacheKey);
    if (cached) return cached;

    const emptyRes: StmtBreakdownCache = {
      netMap: new Map(),
      currMap: new Map(),
      prevMap: new Map(),
      starredNetMap: new Map(),
      excludedInvoiceAmount: 0,
      starredAmount: 0,
      totalNetPeriod: 0,
    };

    const stmt = allCombinedStatements.find((s) => s.id === statementId);
    if (!stmt) {
      stmtBreakdownCache.set(cacheKey, emptyRes);
      return emptyRes;
    }

    if (stmt.selectedMinuteIds && stmt.selectedMinuteIds.length > 0) {
      const currentNum = parsePersianNum(stmt.number);
      const projWbsStmts = allCombinedStatements.filter(
        (s) =>
          s.projectId === stmt.projectId &&
          !(s as any).isArchived &&
          s.selectedMinuteIds &&
          s.selectedMinuteIds.length > 0,
      );

      const currentMinuteIds = new Set<string>();
      const prevMinuteIds = new Set<string>();

      projWbsStmts.forEach((s) => {
        const num = parsePersianNum(s.number);
        if (num <= currentNum) {
          s.selectedMinuteIds?.forEach((id: string) => currentMinuteIds.add(id));
        }
        if (num < currentNum) {
          s.selectedMinuteIds?.forEach((id: string) => prevMinuteIds.add(id));
        }
      });
      if (currentMinuteIds.size === 0) {
        stmt.selectedMinuteIds.forEach((id: string) => currentMinuteIds.add(id));
      }

      let excludedInvoiceAmount = 0;
      let starredAmount = 0;
      const compositeSet = new Set<string>();
      const currentChapterMap = new Map<string, number>();
      const prevChapterMap = new Map<string, number>();
      const starredCurrMap = new Map<string, number>();
      const starredPrevMap = new Map<string, number>();

      currentMinuteIds.forEach((minId: string) => {
        const associatedMetres = metres.filter(
          (m) => m.minuteId === minId && !(m as any).isArchived,
        );
        associatedMetres.forEach((m) => {
          const itemType = String(m.itemType || 'NORMAL').toUpperCase();
          const price = getRowEffectivePrice(m);
          const multipliers = getMultipliers(
            m.itemCode,
            m.itemType || 'NORMAL',
            m.independentCoefficient || 1,
          );
          const amount = m.partialTotal * price * (multipliers?.total || 1);

          if (!prevMinuteIds.has(minId)) {
            if (itemType === 'INVOICE') excludedInvoiceAmount += amount;
            if (itemType === 'STARRED') starredAmount += amount;
          }
          if (excludeInvoice && itemType === 'INVOICE') return;

          const chapter = cleanChapterCode(m.itemCode);
          const disc = detectDiscipline(
            m.priceListId || (m as any).discipline,
            m.itemCode,
            m.description,
          );
          const compKey = makeCompositeChapterKey(disc.key, chapter);

          compositeSet.add(compKey);
          currentChapterMap.set(compKey, (currentChapterMap.get(compKey) || 0) + amount);
          currentChapterMap.set(chapter, (currentChapterMap.get(chapter) || 0) + amount);

          if (itemType === 'STARRED') {
            starredCurrMap.set(compKey, (starredCurrMap.get(compKey) || 0) + amount);
            starredCurrMap.set(chapter, (starredCurrMap.get(chapter) || 0) + amount);
          }
        });
      });

      prevMinuteIds.forEach((minId: string) => {
        const associatedMetres = metres.filter(
          (m) => m.minuteId === minId && !(m as any).isArchived,
        );
        associatedMetres.forEach((m) => {
          const itemType = String(m.itemType || 'NORMAL').toUpperCase();
          if (excludeInvoice && itemType === 'INVOICE') return;

          const chapter = cleanChapterCode(m.itemCode);
          const disc = detectDiscipline(
            m.priceListId || (m as any).discipline,
            m.itemCode,
            m.description,
          );
          const compKey = makeCompositeChapterKey(disc.key, chapter);

          compositeSet.add(compKey);
          const price = getRowEffectivePrice(m);
          const multipliers = getMultipliers(
            m.itemCode,
            m.itemType || 'NORMAL',
            m.independentCoefficient || 1,
          );
          const amount = m.partialTotal * price * (multipliers?.total || 1);

          prevChapterMap.set(compKey, (prevChapterMap.get(compKey) || 0) + amount);
          prevChapterMap.set(chapter, (prevChapterMap.get(chapter) || 0) + amount);

          if (itemType === 'STARRED') {
            starredPrevMap.set(compKey, (starredPrevMap.get(compKey) || 0) + amount);
            starredPrevMap.set(chapter, (starredPrevMap.get(chapter) || 0) + amount);
          }
        });
      });

      const netMap = new Map<string, number>();
      const starredNetMap = new Map<string, number>();
      const allKeys = new Set([...currentChapterMap.keys(), ...prevChapterMap.keys()]);
      allKeys.forEach((key) => {
        netMap.set(key, (currentChapterMap.get(key) || 0) - (prevChapterMap.get(key) || 0));
        starredNetMap.set(
          key,
          Math.max(0, (starredCurrMap.get(key) || 0) - (starredPrevMap.get(key) || 0)),
        );
      });

      let totalCurr = 0;
      let totalPrev = 0;
      compositeSet.forEach((k) => {
        totalCurr += currentChapterMap.get(k) || 0;
        totalPrev += prevChapterMap.get(k) || 0;
      });

      const res: StmtBreakdownCache = {
        netMap,
        currMap: currentChapterMap,
        prevMap: prevChapterMap,
        starredNetMap,
        excludedInvoiceAmount,
        starredAmount,
        totalNetPeriod: totalCurr - totalPrev,
      };
      stmtBreakdownCache.set(cacheKey, res);
      return res;
    }

    // CASE 2: CBS Statement with values
    if ((stmt as any).values && Array.isArray((stmt as any).values)) {
      const nodeMap = new Map<string, any>();
      projCbsNodes.forEach((n) => nodeMap.set(String(n.id), n));

      const netMap = new Map<string, number>();
      const currMap = new Map<string, number>();
      const prevMap = new Map<string, number>();
      let totalPeriod = 0;

      (stmt as any).values.forEach((v: any) => {
        const node = nodeMap.get(String(v.cbsId));
        if (!node) return;
        const hasChildValues = projCbsNodes.some(
          (child) =>
            String(child.parentId) === String(node.id) &&
            (stmt as any).values.some((sv: any) => String(sv.cbsId) === String(child.id)),
        );
        if (hasChildValues) return;

        const currProg = Number(v.currentProgressPercent) || 0;
        const prevProg = Number(v.previousProgressPercent) || 0;
        const periodProg = Math.max(0, currProg - prevProg);

        let nodeBudget = Number(node.budget) || 0;
        if (nodeBudget === 0 && node.quantity && node.unitPrice) {
          nodeBudget = Number(node.quantity) * Number(node.unitPrice);
        }

        let periodAmt = 0;
        let currAmt = 0;
        let prevAmt = 0;
        if (periodProg > 0 && nodeBudget > 0) {
          periodAmt = (periodProg / 100) * nodeBudget;
          currAmt = (currProg / 100) * nodeBudget;
          prevAmt = (prevProg / 100) * nodeBudget;
        } else if (v.currentQuantity && v.currentQuantity > 0 && node.unitPrice) {
          periodAmt = Number(v.currentQuantity) * Number(node.unitPrice);
          currAmt = periodAmt;
        } else if (currProg > 0 && nodeBudget > 0 && prevProg === 0) {
          periodAmt = (currProg / 100) * nodeBudget;
          currAmt = periodAmt;
        }

        if (periodAmt > 0 || currAmt > 0) {
          totalPeriod += periodAmt;
          let currNode: any = node;
          const visited = new Set<string>();
          while (currNode && !visited.has(String(currNode.id))) {
            visited.add(String(currNode.id));
            let cCode = currNode.code ? String(currNode.code).trim() : '';
            if (cCode.length === 1 && !isNaN(Number(cCode))) cCode = '0' + cCode;
            if (cCode) {
              netMap.set(cCode, (netMap.get(cCode) || 0) + periodAmt);
              currMap.set(cCode, (currMap.get(cCode) || 0) + currAmt);
              prevMap.set(cCode, (prevMap.get(cCode) || 0) + prevAmt);
            }
            if (currNode.parentId && nodeMap.has(String(currNode.parentId))) {
              currNode = nodeMap.get(String(currNode.parentId));
            } else if (currNode.code && String(currNode.code).includes('.')) {
              const pCode = String(currNode.code).split('.').slice(0, -1).join('.');
              currNode = projCbsNodes.find((pn) => pn.code === pCode) || null;
            } else {
              currNode = null;
            }
          }
        }
      });

      const res: StmtBreakdownCache = {
        netMap,
        currMap,
        prevMap,
        starredNetMap: new Map(),
        excludedInvoiceAmount: 0,
        starredAmount: 0,
        totalNetPeriod: totalPeriod,
      };
      stmtBreakdownCache.set(cacheKey, res);
      return res;
    }

    stmtBreakdownCache.set(cacheKey, emptyRes);
    return emptyRes;
  };

  const resolveChapterTitle = (
    chapterCode: string,
    disciplineKey: string,
    explicitTitle?: string,
  ): string => {
    if (explicitTitle && explicitTitle.trim() !== '') return explicitTitle;
    if (isCBS) {
      const matchedNode = projCbsNodes.find(
        (n) =>
          n.code === chapterCode ||
          String(n.code || '').startsWith(chapterCode + '.') ||
          String(n.code || '').split('.')[0] === chapterCode,
      );
      if (matchedNode?.title) return matchedNode.title;
    }
    if (disciplineKey === 'CIVIL') {
      const matchedEst = projEstimates.filter(
        (e) => e.code && cleanChapterCode(e.code) === cleanChapterCode(chapterCode),
      );
      if (matchedEst.length > 0) {
        const joined = matchedEst
          .map((e) => String(e.description || '').toLowerCase())
          .join(' ');
        const hasConcrete =
          joined.includes('بتن') ||
          joined.includes('درجا') ||
          joined.includes('عیار') ||
          joined.includes('مگر');
        const hasPrecast =
          joined.includes('پیش‌ساخته') ||
          joined.includes('پیش ساخته') ||
          joined.includes('بلوک');
        const padded = cleanChapterCode(chapterCode);
        if (padded === '07' || padded === '08' || padded === '10' || padded === '12') {
          if (hasConcrete && !hasPrecast) return 'کارهای بتنی درجا';
          if (hasPrecast) return 'بتن پیش‌ساخته و بلوک‌چینی';
        }
      }
    }
    return getMultiDisciplineChapterTitle(disciplineKey, chapterCode);
  };

  const getEffectiveAmountAndCum = (
    rawChapterCode: string,
    disciplineKey: string,
    bd: StmtBreakdownCache,
  ) => {
    if (!isCBS) {
      const comp = makeCompositeChapterKey(disciplineKey, rawChapterCode);
      const periodAmt = bd.netMap.get(rawChapterCode) ?? bd.netMap.get(comp) ?? bd.netMap.get(cleanChapterCode(rawChapterCode)) ?? 0;
      const currCum = bd.currMap.get(rawChapterCode) ?? bd.currMap.get(comp) ?? bd.currMap.get(cleanChapterCode(rawChapterCode)) ?? periodAmt;
      const prevCum = bd.prevMap.get(rawChapterCode) ?? bd.prevMap.get(comp) ?? bd.prevMap.get(cleanChapterCode(rawChapterCode)) ?? 0;
      const starredAmt = bd.starredNetMap.get(rawChapterCode) ?? bd.starredNetMap.get(comp) ?? bd.starredNetMap.get(cleanChapterCode(rawChapterCode)) ?? 0;
      return { periodAmt, currCum, prevCum, starredAmt };
    }
    const cleanC = rawChapterCode.length === 1 && !isNaN(Number(rawChapterCode)) ? '0' + rawChapterCode : rawChapterCode;
    const periodAmt = bd.netMap.get(rawChapterCode) ?? bd.netMap.get(cleanC) ?? 0;
    const currCum = bd.currMap.get(rawChapterCode) ?? bd.currMap.get(cleanC) ?? periodAmt;
    const prevCum = bd.prevMap.get(rawChapterCode) ?? bd.prevMap.get(cleanC) ?? 0;
    return { periodAmt, currCum, prevCum, starredAmt: 0 };
  };

  // Compute detailed breakdowns for ALL project adjustments in chronological chain order
  let runningCumulativeAdj = 0;
  const allBreakdownsFull: ComputedAdjustmentBreakdown[] = projectAdjustmentsAll.map((rec) => {
    const wfMeta = classifyAdjustmentWorkflow(rec);
    const linkedStmt = allCombinedStatements.find((s) => s.id === rec.statementId) || null;
    const excludeInvoice = rec.excludeInvoiceItems !== false;
    const bd = rec.statementId
      ? getStatementBreakdown(rec.statementId, excludeInvoice)
      : {
          netMap: new Map(),
          currMap: new Map(),
          prevMap: new Map(),
          starredNetMap: new Map(),
          excludedInvoiceAmount: 0,
          starredAmount: 0,
          totalNetPeriod: 0,
        };

    const totalDays = Math.max(1, Number(rec.totalDays) || 1);
    const coeff = Number(rec.coefficient) || 0.95;
    const delayType = (rec.delayType || 'ON_TIME') as
      | 'ON_TIME'
      | 'AUTHORIZED_DELAY'
      | 'UNAUTHORIZED_DELAY';
    const adjType = (rec.adjustmentType || 'FINAL') as
      | 'PROVISIONAL'
      | 'FINAL'
      | 'DIFFERENTIAL';

    let grossTotal = 0;
    let totalWeightedWork = 0;
    let weightedRawGrowthSum = 0;

    const periodGroups: ComputedAdjustmentPeriodGroup[] = (rec.periods || []).map((period) => {
      const days = Number(period.days) || 0;
      const ratio = totalDays > 0 ? days / totalDays : 0;
      let periodWeightedWorkSum = 0;
      let periodAdjustmentSum = 0;

      const rows: ComputedAdjustmentChapterRow[] = (period.indices || []).map((idx) => {
        const { disciplineKey, chapterCode } = parseCompositeChapterKey(
          idx.chapterCode,
          idx.discipline,
        );
        const discInfo =
          KNOWN_DISCIPLINES.find((d) => d.key === disciplineKey) || KNOWN_DISCIPLINES[0];

        const { periodAmt, currCum, prevCum, starredAmt } = getEffectiveAmountAndCum(
          idx.chapterCode,
          disciplineKey,
          bd,
        );

        const calcRes = calculateChapterAdjustmentValue(
          periodAmt,
          Number(idx.baseIndex) || 0,
          Number(idx.performanceIndex) || 0,
          ratio,
          coeff,
          delayType,
          idx.capIndex,
          starredAmt,
          rec.starredBaseIndexOverride,
        );

        const periodShareWork = periodAmt * ratio;
        totalWeightedWork += periodShareWork;
        periodWeightedWorkSum += periodShareWork;
        grossTotal += calcRes.val;
        periodAdjustmentSum += calcRes.val;

        if (idx.baseIndex > 0) {
          weightedRawGrowthSum +=
            periodShareWork * (calcRes.effectivePerfIdx / idx.baseIndex - 1);
        }

        const kFactor =
          idx.baseIndex > 0
            ? (calcRes.effectivePerfIdx / idx.baseIndex - 1) * coeff
            : 0;

        return {
          periodId: period.id,
          periodTitle: period.title,
          periodDays: days,
          totalDays,
          timeRatio: ratio,
          disciplineKey,
          disciplineTitle: idx.disciplineTitle || (isCBS ? 'ساختار شکست هزینه' : discInfo.title),
          chapterCode,
          chapterTitle: resolveChapterTitle(chapterCode, disciplineKey, idx.chapterTitle),
          prevCumulativeWork: prevCum,
          currCumulativeWork: currCum,
          periodWorkAmount: periodAmt,
          starredPortionAmount: starredAmt,
          baseIndex: Number(idx.baseIndex) || 0,
          performanceIndex: Number(idx.performanceIndex) || 0,
          capIndex: idx.capIndex,
          effectivePerfIndex: calcRes.effectivePerfIdx,
          starredBaseIndexOverride: rec.starredBaseIndexOverride,
          kFactor,
          adjustmentAmount: calcRes.val,
          hasStarredOverrideApplied: calcRes.hasStarredOverrideApplied,
          hasCapApplied: calcRes.hasCapApplied,
        };
      });

      return {
        periodId: period.id,
        periodTitle: period.title,
        days,
        totalDays,
        ratio,
        rows,
        periodWeightedWorkSum,
        periodAdjustmentSum,
      };
    });

    const flatRows = periodGroups.flatMap((g) => g.rows);
    const grossAdjustment = Math.round(grossTotal);
    const deductedProvisional =
      adjType === 'FINAL' || adjType === 'DIFFERENTIAL'
        ? Math.round(Number(rec.deductedProvisionalAmount) || 0)
        : 0;
    const netPayableAdjustment = grossAdjustment - deductedProvisional;
    const weightedAverageK = totalWeightedWork > 0 ? grossTotal / totalWeightedWork : 0;
    const weightedIndexGrowthPercent =
      totalWeightedWork > 0 ? (weightedRawGrowthSum / totalWeightedWork) * 100 : 0;

    const priorCumulativeAdj = runningCumulativeAdj;
    const currCumulativeAdj = priorCumulativeAdj + netPayableAdjustment;
    runningCumulativeAdj = currCumulativeAdj;

    const liveStatementNetWork = Math.round(bd.totalNetPeriod);
    const isOutOfSync =
      rec.recordedStatementNetAmount !== undefined &&
      Math.abs(rec.recordedStatementNetAmount - liveStatementNetWork) > 10;

    return {
      record: rec,
      linkedStatement: linkedStmt,
      adjType,
      adjTypeLabel: getAdjustmentTypeLabel(adjType),
      delayType,
      delayTypeLabel: getDelayTypeLabel(delayType),
      workflowLabel: wfMeta.label,
      isApproved: wfMeta.isApproved,
      isInReview: wfMeta.isInReview,
      isDraft: wfMeta.isDraft,
      periodGroups,
      flatRows,
      totalBaseWorkAmount: Math.round(totalWeightedWork),
      excludedInvoiceAmount: Math.round(bd.excludedInvoiceAmount),
      starredTotalAmount: Math.round(bd.starredAmount),
      grossAdjustment,
      deductedProvisional,
      netPayableAdjustment,
      weightedAverageK,
      weightedIndexGrowthPercent,
      priorCumulativeAdj,
      currCumulativeAdj,
      isOutOfSync,
      liveStatementNetWork,
    };
  });

  // Apply SUMMARY_ALL filters
  const filteredBreakdowns = allBreakdownsFull.filter((b) => {
    if (config.allWorkflowFilter === 'APPROVED_ONLY' && !b.isApproved) return false;
    if (
      config.allWorkflowFilter === 'IN_REVIEW_AND_APPROVED' &&
      !b.isApproved &&
      !b.isInReview
    ) {
      return false;
    }

    if (config.allScopeMode === 'ACTIVE_FILTERS') {
      const q = (activeFilters.searchQuery || '').trim().toLowerCase();
      if (q) {
        const matchNum = String(b.record.number || '').toLowerCase().includes(q);
        const matchStmt = String(b.linkedStatement?.number || '').toLowerCase().includes(q);
        const matchDesc = String(b.record.description || '').toLowerCase().includes(q);
        if (!matchNum && !matchStmt && !matchDesc) return false;
      }
      if (activeFilters.statusFilter === 'APPROVED' && !b.isApproved) return false;
      if (activeFilters.statusFilter === 'DRAFT' && !b.isDraft) return false;
      if (activeFilters.statusFilter === 'PENDING' && !b.isInReview) return false;
      if (
        activeFilters.typeFilter &&
        activeFilters.typeFilter !== 'ALL' &&
        b.adjType !== activeFilters.typeFilter
      ) {
        return false;
      }
    }
    return true;
  });

  let approvedAdjustmentTotal = 0;
  let pendingAdjustmentTotal = 0;
  let draftAdjustmentTotal = 0;
  let finalCount = 0;
  let provisionalCount = 0;
  let differentialCount = 0;
  let totalWeightedWorkAll = 0;
  let totalNetAll = 0;
  let totalWeightedGrowthAll = 0;

  filteredBreakdowns.forEach((b) => {
    if (b.isApproved) approvedAdjustmentTotal += b.netPayableAdjustment;
    else if (b.isInReview) pendingAdjustmentTotal += b.netPayableAdjustment;
    else draftAdjustmentTotal += b.netPayableAdjustment;

    if (b.adjType === 'PROVISIONAL') provisionalCount += 1;
    else if (b.adjType === 'DIFFERENTIAL') differentialCount += 1;
    else finalCount += 1;

    if (b.totalBaseWorkAmount > 0) {
      totalWeightedWorkAll += b.totalBaseWorkAmount;
      totalNetAll += b.netPayableAdjustment;
      totalWeightedGrowthAll +=
        b.totalBaseWorkAmount * (b.weightedIndexGrowthPercent / 100);
    }
  });

  const initialBudget = Number(
    project?.initialBudget || (project as any)?.baseBudget || 0,
  );
  const avgProjectK = totalWeightedWorkAll > 0 ? totalNetAll / totalWeightedWorkAll : 0;
  const avgProjectGrowthPercent =
    totalWeightedWorkAll > 0 ? (totalWeightedGrowthAll / totalWeightedWorkAll) * 100 : 0;
  const ratioToContractPercent =
    initialBudget > 0 ? (approvedAdjustmentTotal / initialBudget) * 100 : 0;

  // Statement coverage matrix
  const coverageItems: ComputedAdjustmentCoverageItem[] = projectStatements.map((stmt) => {
    const stmtBd = getStatementBreakdown(stmt.id, true);
    const netPeriodWork = stmtBd ? Math.round(stmtBd.totalNetPeriod) : 0;
    const linkedAdjs = allBreakdownsFull.filter((b) => b.record.statementId === stmt.id);
    const finalB = linkedAdjs.find(
      (b) => b.adjType === 'FINAL' || b.adjType === 'DIFFERENTIAL',
    );
    const provB = linkedAdjs.find((b) => b.adjType === 'PROVISIONAL');
    const primaryB = finalB || provB || null;

    const statusLabel = finalB
      ? `دارای تعدیل قطعی (شماره ${finalB.record.number})`
      : provB
        ? `علی‌الحساب (شماره ${provB.record.number})`
        : 'فاقد برگه تعدیل';

    return {
      statement: stmt,
      netPeriodWork,
      primaryAdjustment: primaryB?.record || null,
      finalAdjustment: finalB?.record || null,
      provisionalAdjustment: provB?.record || null,
      statusLabel,
      isOutOfSync: Boolean(primaryB?.isOutOfSync),
      netPayableAmount: primaryB?.netPayableAdjustment || 0,
    };
  });

  const coveredStmtIds = new Set(projectAdjustmentsAll.map((a) => a.statementId));
  const coveredStatementsCount = projectStatements.filter((s) =>
    coveredStmtIds.has(s.id),
  ).length;

  const contractBaseIndexPeriod =
    (project as any)?.adjustmentPeriod || 'سه‌ماهه مبنای پیمان';

  // Target adjustment
  const resolvedTarget =
    (targetAdjustment &&
      projectAdjustmentsAll.find((a) => a.id === targetAdjustment.id)) ||
    targetAdjustment ||
    projectAdjustmentsAll[projectAdjustmentsAll.length - 1] ||
    null;

  const targetBreakdown =
    (resolvedTarget &&
      allBreakdownsFull.find((b) => b.record.id === resolvedTarget.id)) ||
    allBreakdownsFull[allBreakdownsFull.length - 1] ||
    null;

  // Discipline & Chapter Summary for Target Adjustment
  const disciplineSummary: ComputedDisciplineGroup[] = (() => {
    if (!targetBreakdown) return [];
    const discMap = new Map<
      string,
      {
        disciplineKey: string;
        disciplineTitle: string;
        chMap: Map<
          string,
          {
            chapterCode: string;
            chapterTitle: string;
            weightedWorkSum: number;
            weightedBaseIdxWorkSum: number;
            weightedEffPerfIdxWorkSum: number;
            adjustmentSum: number;
          }
        >;
      }
    >();

    targetBreakdown.flatRows.forEach((r) => {
      let dGroup = discMap.get(r.disciplineKey);
      if (!dGroup) {
        dGroup = {
          disciplineKey: r.disciplineKey,
          disciplineTitle: r.disciplineTitle,
          chMap: new Map(),
        };
        discMap.set(r.disciplineKey, dGroup);
      }
      let cGroup = dGroup.chMap.get(r.chapterCode);
      if (!cGroup) {
        cGroup = {
          chapterCode: r.chapterCode,
          chapterTitle: r.chapterTitle,
          weightedWorkSum: 0,
          weightedBaseIdxWorkSum: 0,
          weightedEffPerfIdxWorkSum: 0,
          adjustmentSum: 0,
        };
        dGroup.chMap.set(r.chapterCode, cGroup);
      }
      const wWork = r.periodWorkAmount * r.timeRatio;
      cGroup.weightedWorkSum += wWork;
      cGroup.weightedBaseIdxWorkSum += wWork * r.baseIndex;
      cGroup.weightedEffPerfIdxWorkSum += wWork * r.effectivePerfIndex;
      cGroup.adjustmentSum += r.adjustmentAmount;
    });

    const totalGross = targetBreakdown.grossAdjustment || 1;
    return Array.from(discMap.values()).map((dg) => {
      const chapters: ComputedDisciplineChapterAggRow[] = Array.from(
        dg.chMap.values(),
      )
        .sort((a, b) => a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true }))
        .map((c) => {
          const wBase =
            c.weightedWorkSum > 0 ? c.weightedBaseIdxWorkSum / c.weightedWorkSum : 0;
          const wPerf =
            c.weightedWorkSum > 0 ? c.weightedEffPerfIdxWorkSum / c.weightedWorkSum : 0;
          const effK = c.weightedWorkSum > 0 ? c.adjustmentSum / c.weightedWorkSum : 0;
          return {
            disciplineKey: dg.disciplineKey,
            disciplineTitle: dg.disciplineTitle,
            chapterCode: c.chapterCode,
            chapterTitle: c.chapterTitle,
            baseWorkAmount: c.weightedWorkSum,
            weightedBaseIndex: wBase,
            weightedEffectivePerfIndex: wPerf,
            effectiveK: effK,
            adjustmentAmount: c.adjustmentSum,
            sharePercent: totalGross !== 0 ? (c.adjustmentSum / totalGross) * 100 : 0,
          };
        });

      const dWork = chapters.reduce((s, c) => s + c.baseWorkAmount, 0);
      const dAdj = chapters.reduce((s, c) => s + c.adjustmentAmount, 0);
      return {
        disciplineKey: dg.disciplineKey,
        disciplineTitle: dg.disciplineTitle,
        chapters,
        totalBaseWork: dWork,
        totalAdjustment: dAdj,
        avgK: dWork > 0 ? dAdj / dWork : 0,
        sharePercent: totalGross !== 0 ? (dAdj / totalGross) * 100 : 0,
      };
    });
  })();

  // Comparison computation (Current vs Linked Provisional or Previous Adjustment)
  const comparison = (() => {
    if (!targetBreakdown) {
      return {
        baseAdjustment: null,
        baseBreakdown: null,
        baseLabel: 'بدون سند مبنا',
        rows: [],
        baseTotalNet: 0,
        currTotalNet: 0,
        diffTotal: 0,
      };
    }

    let baseBreakdown: ComputedAdjustmentBreakdown | null = null;
    if (
      config.compareBaseAdjustmentId &&
      config.compareBaseAdjustmentId !== 'AUTO_PREV_OR_PROV'
    ) {
      baseBreakdown =
        allBreakdownsFull.find(
          (b) => b.record.id === config.compareBaseAdjustmentId,
        ) || null;
    } else {
      // 1st priority: linked provisional adjustment for the SAME statement
      const linkedProvId = targetBreakdown.record.linkedProvisionalAdjustmentId;
      if (linkedProvId) {
        baseBreakdown =
          allBreakdownsFull.find((b) => b.record.id === linkedProvId) || null;
      }
      if (!baseBreakdown) {
        baseBreakdown =
          allBreakdownsFull.find(
            (b) =>
              b.record.id !== targetBreakdown.record.id &&
              b.record.statementId === targetBreakdown.record.statementId &&
              b.adjType === 'PROVISIONAL',
          ) || null;
      }
      // 2nd priority: immediately preceding adjustment
      if (!baseBreakdown) {
        const idx = allBreakdownsFull.findIndex(
          (b) => b.record.id === targetBreakdown.record.id,
        );
        if (idx > 0) baseBreakdown = allBreakdownsFull[idx - 1];
      }
    }

    const baseLabel = baseBreakdown
      ? `تعدیل شماره ${baseBreakdown.record.number} (${baseBreakdown.adjTypeLabel})`
      : 'مقایسه با حالت صفر (فاقد برگه مبنا)';

    const aggregateByDiscCh = (bd: ComputedAdjustmentBreakdown | null) => {
      const m = new Map<
        string,
        {
          disciplineKey: string;
          disciplineTitle: string;
          chapterCode: string;
          chapterTitle: string;
          workSum: number;
          perfWorkSum: number;
          adjSum: number;
        }
      >();
      if (!bd) return m;
      bd.flatRows.forEach((r) => {
        const k = `${r.disciplineKey}__${r.chapterCode}`;
        const existing = m.get(k) || {
          disciplineKey: r.disciplineKey,
          disciplineTitle: r.disciplineTitle,
          chapterCode: r.chapterCode,
          chapterTitle: r.chapterTitle,
          workSum: 0,
          perfWorkSum: 0,
          adjSum: 0,
        };
        const wWork = r.periodWorkAmount * r.timeRatio;
        existing.workSum += wWork;
        existing.perfWorkSum += wWork * r.effectivePerfIndex;
        existing.adjSum += r.adjustmentAmount;
        m.set(k, existing);
      });
      return m;
    };

    const baseMap = aggregateByDiscCh(baseBreakdown);
    const currMap = aggregateByDiscCh(targetBreakdown);
    const allKeys = Array.from(new Set([...baseMap.keys(), ...currMap.keys()])).sort();

    const rowsAll: ComputedAdjustmentComparisonRow[] = allKeys.map((k) => {
      const b = baseMap.get(k);
      const c = currMap.get(k);
      const ref = c || b!;
      const bWork = b?.workSum || 0;
      const cWork = c?.workSum || 0;
      const bAvgIdx = bWork > 0 ? (b?.perfWorkSum || 0) / bWork : 0;
      const cAvgIdx = cWork > 0 ? (c?.perfWorkSum || 0) / cWork : 0;
      const bAdj = b?.adjSum || 0;
      const cAdj = c?.adjSum || 0;
      const bK = bWork > 0 ? bAdj / bWork : 0;
      const cK = cWork > 0 ? cAdj / cWork : 0;
      const diff = cAdj - bAdj;
      const isChanged = Math.abs(diff) >= 1;

      return {
        disciplineKey: ref.disciplineKey,
        disciplineTitle: ref.disciplineTitle,
        chapterCode: ref.chapterCode,
        chapterTitle: ref.chapterTitle,
        baseWorkAmount: bWork,
        currWorkAmount: cWork,
        baseAvgIndex: bAvgIdx,
        currAvgIndex: cAvgIdx,
        baseK: bK,
        currK: cK,
        baseAdjAmount: bAdj,
        currAdjAmount: cAdj,
        diffAdjAmount: diff,
        isChanged,
      };
    });

    const rows =
      config.comparisonChangeFilter === 'CHANGED_ONLY'
        ? rowsAll.filter((r) => r.isChanged)
        : rowsAll;

    const baseTotalNet = baseBreakdown?.grossAdjustment || 0;
    const currTotalNet = targetBreakdown.grossAdjustment;
    const diffTotal = currTotalNet - baseTotalNet;

    return {
      baseAdjustment: baseBreakdown?.record || null,
      baseBreakdown,
      baseLabel,
      rows,
      baseTotalNet,
      currTotalNet,
      diffTotal,
    };
  })();

  const signatoryRecords =
    config.kind === 'SUMMARY_ALL'
      ? filteredBreakdowns.map((b) => b.record)
      : resolvedTarget
        ? [resolvedTarget]
        : [];
  const signatories = resolveAggregatedSignatories(
    signatoryRecords,
    project,
    config.includeDigitalSignatures,
  );

  return {
    isCBS,
    contractBaseIndexPeriod,
    initialBudget,
    allBreakdowns: filteredBreakdowns,
    coverageItems,
    coveredStatementsCount,
    totalStatementsCount: projectStatements.length,
    approvedAdjustmentTotal,
    pendingAdjustmentTotal,
    draftAdjustmentTotal,
    finalCount,
    provisionalCount,
    differentialCount,
    avgProjectK,
    avgProjectGrowthPercent,
    ratioToContractPercent,
    targetAdjustment: resolvedTarget,
    targetBreakdown,
    disciplineSummary,
    comparison,
    signatories,
  };
};

// =====================================================================
// HTML & Print Rendering (Monochrome-Friendly Official Format)
// =====================================================================

const ADJUSTMENT_CUSTOM_CSS = `
  <style>
    .adj-section-title {
      font-size: 10.5px;
      font-weight: 800;
      color: #0f172a;
      border-bottom: 1.5px solid #0f172a;
      padding-bottom: 4px;
      margin: 13px 0 8px 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .adj-kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px;
      margin: 8px 0 10px 0;
    }
    .adj-kpi-card {
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 7px 9px;
      background: #f8fafc;
    }
    .adj-kpi-lbl {
      font-size: 8.5px;
      font-weight: 700;
      color: #475569;
      margin-bottom: 3px;
    }
    .adj-kpi-val {
      font-size: 11px;
      font-weight: 800;
      color: #0f172a;
      font-variant-numeric: tabular-nums;
    }
    .adj-kpi-sub {
      font-size: 8px;
      color: #64748b;
      margin-top: 2px;
      font-variant-numeric: tabular-nums;
    }
    .adj-meta-banner {
      border: 1px solid #334155;
      background: #f8fafc;
      padding: 7px 10px;
      border-radius: 4px;
      margin: 8px 0;
      font-size: 8.8px;
      line-height: 1.7;
      color: #0f172a;
    }
    .adj-period-banner {
      margin-top: 10px;
      padding: 6px 9px;
      border: 1.5px solid #0f172a;
      background: #f1f5f9;
      font-size: 9.5px;
      font-weight: 800;
      color: #0f172a;
      display: flex;
      justify-content: space-between;
      align-items: center;
      page-break-after: avoid;
    }
    .adj-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 6px;
      font-size: 8.5px;
      page-break-inside: auto;
    }
    .adj-table thead {
      display: table-header-group;
    }
    .adj-table tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .adj-table th {
      background: #e2e8f0;
      color: #0f172a;
      font-weight: 800;
      border: 1px solid #334155;
      padding: 5px 4px;
      text-align: center;
      line-height: 1.35;
    }
    .adj-table td {
      border: 1px solid #64748b;
      padding: 4px 4px;
      color: #0f172a;
      vertical-align: middle;
      line-height: 1.38;
      font-variant-numeric: tabular-nums;
    }
    .adj-table tbody tr:nth-child(even) td {
      background: #f8fafc;
    }
    .adj-table tfoot td {
      background: #f1f5f9;
      border: 1.5px solid #0f172a;
      font-weight: 800;
      padding: 6px 5px;
      color: #0f172a;
    }
    .adj-settlement-box {
      border: 1.5px solid #0f172a;
      border-radius: 4px;
      margin: 10px 0;
      overflow: hidden;
      page-break-inside: avoid;
    }
    .adj-settlement-title {
      background: #e2e8f0;
      color: #0f172a;
      font-size: 9.5px;
      font-weight: 800;
      padding: 6px 10px;
      border-bottom: 1px solid #334155;
    }
    .adj-settlement-grid {
      width: 100%;
      border-collapse: collapse;
      font-size: 9px;
    }
    .adj-settlement-grid td {
      border-bottom: 1px solid #cbd5e1;
      padding: 5px 10px;
      font-variant-numeric: tabular-nums;
    }
    .adj-settlement-grid tr:last-child td {
      border-bottom: 0;
      background: #f1f5f9;
      font-weight: 800;
      font-size: 9.5px;
    }
    .adj-words-box {
      margin-top: 8px;
      border: 1px solid #334155;
      border-radius: 4px;
      padding: 7px 10px;
      background: #f8fafc;
      font-size: 9px;
      line-height: 1.7;
      color: #0f172a;
    }
    .num-cell {
      text-align: center;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .desc-cell {
      text-align: right;
    }
    .code-cell {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      direction: ltr;
      text-align: center;
      font-weight: 700;
    }
    .pos-val {
      color: #065f46;
      font-weight: 700;
    }
    .neg-val {
      color: #991b1b;
      font-weight: 700;
    }
    .pill-tag {
      display: inline-block;
      border: 1px solid #475569;
      border-radius: 3px;
      padding: 1px 5px;
      font-size: 7.5px;
      font-weight: 700;
      background: #ffffff;
    }
  </style>
`;

const renderSummaryAllHtml = (
  project: Project | undefined,
  ws: ComputedAdjustmentWorkspace,
  config: AdjustmentsReportConfig,
): string => {
  const currency = project?.currency || 'ریال';
  const bds = ws.allBreakdowns;

  const totalBaseWork = bds.reduce((s, b) => s + b.totalBaseWorkAmount, 0);
  const totalGross = bds.reduce((s, b) => s + b.grossAdjustment, 0);
  const totalDeductedProv = bds.reduce((s, b) => s + b.deductedProvisional, 0);
  const totalNetPayable = bds.reduce((s, b) => s + b.netPayableAdjustment, 0);

  const kpiCards = `
    <div class="adj-kpi-grid">
      <div class="adj-kpi-card">
        <div class="adj-kpi-lbl">جمع تعدیل‌های مصوب (${escapeHtml(currency)})</div>
        <div class="adj-kpi-val pos-val">${formatFaCurrency(ws.approvedAdjustmentTotal)}</div>
        <div class="adj-kpi-sub">نسبت به مبلغ اولیه: ${formatFaNumber(ws.ratioToContractPercent, 2)}٪</div>
      </div>
      <div class="adj-kpi-card">
        <div class="adj-kpi-lbl">در جریان بررسی و پیش‌نویس (${escapeHtml(currency)})</div>
        <div class="adj-kpi-val">${formatFaCurrency(ws.pendingAdjustmentTotal + ws.draftAdjustmentTotal)}</div>
        <div class="adj-kpi-sub">تعداد اسناد: ${bds.length.toLocaleString('fa-IR')} برگه (قطعی: ${ws.finalCount.toLocaleString('fa-IR')} / موقت: ${ws.provisionalCount.toLocaleString('fa-IR')})</div>
      </div>
      <div class="adj-kpi-card">
        <div class="adj-kpi-lbl">میانگین وزنی ضریب تعدیل (K_avg)</div>
        <div class="adj-kpi-val">${formatSignedPct(ws.avgProjectK * 100, 2)}</div>
        <div class="adj-kpi-sub">ضریب معادل: ${formatFaNumber(1 + ws.avgProjectK, 4)} | شاخص مبنا: ${escapeHtml(ws.contractBaseIndexPeriod)}</div>
      </div>
      <div class="adj-kpi-card">
        <div class="adj-kpi-lbl">پوشش تعدیل صورت‌وضعیت‌ها</div>
        <div class="adj-kpi-val">${ws.coveredStatementsCount.toLocaleString('fa-IR')} از ${ws.totalStatementsCount.toLocaleString('fa-IR')} صورت‌وضعیت</div>
        <div class="adj-kpi-sub">ضریب رشد شاخص: ${formatSignedPct(ws.avgProjectGrowthPercent, 2)}</div>
      </div>
    </div>
  `;

  const rowsHtml =
    bds.length === 0
      ? `<tr><td colspan="12" class="num-cell" style="padding:16px;">هیچ برگه تعدیلی مطابق با فیلترهای انتخاب‌شده یافت نشد.</td></tr>`
      : bds
          .map((b, idx) => {
            const stmtLabel = b.linkedStatement
              ? `شماره ${b.linkedStatement.number} (${b.linkedStatement.endDate || b.linkedStatement.startDate || '---'})`
              : '---';
            return `
              <tr>
                <td class="num-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                <td class="code-cell">${escapeHtml(b.record.number || '---')}</td>
                <td class="num-cell">${escapeHtml(b.record.date || '---')}</td>
                <td class="num-cell"><span class="pill-tag">${escapeHtml(b.adjTypeLabel)}</span></td>
                <td class="desc-cell">${escapeHtml(stmtLabel)}</td>
                <td class="num-cell">${escapeHtml(b.delayTypeLabel)}</td>
                <td class="num-cell">${formatFaCurrency(b.totalBaseWorkAmount)}</td>
                <td class="num-cell">${formatSignedPct(b.weightedAverageK * 100, 2)}</td>
                <td class="num-cell">${formatSignedCurrency(b.grossAdjustment)}</td>
                <td class="num-cell">${b.deductedProvisional > 0 ? `(${formatFaCurrency(b.deductedProvisional)}-)` : '۰'}</td>
                <td class="num-cell ${b.netPayableAdjustment >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(b.netPayableAdjustment)}</td>
                <td class="num-cell">${formatFaCurrency(b.currCumulativeAdj)} · ${escapeHtml(b.workflowLabel)}</td>
              </tr>
            `;
          })
          .join('');

  const coverageHtml =
    config.includeCoverageMatrix && ws.coverageItems.length > 0
      ? `
        <div class="adj-section-title">
          <span>ماتریس پیوستگی و پوشش تعدیل صورت‌وضعیت‌های کارکرد</span>
          <span>تعداد کل صورت‌وضعیت‌ها: ${ws.coverageItems.length.toLocaleString('fa-IR')}</span>
        </div>
        <table class="adj-table">
          <thead>
            <tr>
              <th style="width:28px;">ردیف</th>
              <th>شماره صورت‌وضعیت</th>
              <th>بازه کارکرد</th>
              <th>خالص کارکرد دوره (ΔM)</th>
              <th>وضعیت پوشش تعدیل</th>
              <th>مبلغ تعدیل قابل پرداخت</th>
              <th>وضعیت همگام‌سازی</th>
            </tr>
          </thead>
          <tbody>
            ${ws.coverageItems
              .map(
                (cov, idx) => `
                  <tr>
                    <td class="num-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                    <td class="num-cell">صورت‌وضعیت شماره ${escapeHtml(cov.statement.number || '---')}</td>
                    <td class="num-cell">${escapeHtml(cov.statement.startDate || '---')} تا ${escapeHtml(cov.statement.endDate || '---')}</td>
                    <td class="num-cell">${formatFaCurrency(cov.netPeriodWork)}</td>
                    <td class="num-cell">${escapeHtml(cov.statusLabel)}</td>
                    <td class="num-cell">${cov.primaryAdjustment ? formatSignedCurrency(cov.netPayableAmount) : '---'}</td>
                    <td class="num-cell">${cov.isOutOfSync ? 'نیازمند همگام‌سازی با کارکرد جدید' : cov.primaryAdjustment ? 'همگام' : 'در انتظار صدور'}</td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>
      `
      : '';

  return `
    ${ADJUSTMENT_CUSTOM_CSS}
    ${kpiCards}
    <div class="adj-section-title">
      <span>فهرست تراز زنجیره‌ای برگه‌های تعدیل آحاد بها (بخشنامه ۱۷۳۰۷۳/۱۰۱)</span>
      <span>واحد مبالغ: ${escapeHtml(currency)}</span>
    </div>
    <table class="adj-table">
      <thead>
        <tr>
          <th style="width:26px;">ردیف</th>
          <th style="width:52px;">شماره</th>
          <th style="width:66px;">تاریخ</th>
          <th style="width:82px;">نوع تعدیل</th>
          <th>صورت‌وضعیت کارکرد مرجع</th>
          <th>وضعیت مدت پیمان</th>
          <th>خالص کارکرد دوره (ΔM)</th>
          <th style="width:60px;">متوسط K</th>
          <th>تعدیل ناخالص</th>
          <th>کسر علی‌الحساب</th>
          <th>خالص قابل پرداخت</th>
          <th>تجمعی تا دوره / وضعیت</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="6" class="desc-cell">جمع کل برگه‌های تعدیل (${bds.length.toLocaleString('fa-IR')} فقره)</td>
          <td class="num-cell">${formatFaCurrency(totalBaseWork)}</td>
          <td class="num-cell">${formatSignedPct(ws.avgProjectK * 100, 2)}</td>
          <td class="num-cell">${formatSignedCurrency(totalGross)}</td>
          <td class="num-cell">${totalDeductedProv > 0 ? `(${formatFaCurrency(totalDeductedProv)}-)` : '۰'}</td>
          <td class="num-cell ${totalNetPayable >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(totalNetPayable)}</td>
          <td class="num-cell">مصوب: ${formatFaCurrency(ws.approvedAdjustmentTotal)}</td>
        </tr>
      </tfoot>
    </table>
    <div class="adj-words-box">
      <div><strong>خالص کل تعدیل‌های پروژه به حروف:</strong> ${escapeHtml(numberToPersianWords(totalNetPayable, currency))}</div>
      <div><strong>جمع کل تعدیل‌های تایید نهایی (مصوب) به حروف:</strong> ${escapeHtml(numberToPersianWords(ws.approvedAdjustmentTotal, currency))}</div>
    </div>
    ${coverageHtml}
  `;
};

const renderSingleCalculationHtml = (
  project: Project | undefined,
  ws: ComputedAdjustmentWorkspace,
  config: AdjustmentsReportConfig,
): string => {
  const currency = project?.currency || 'ریال';
  const bd = ws.targetBreakdown;
  if (!bd) {
    return `${ADJUSTMENT_CUSTOM_CSS}<div class="adj-meta-banner">برگه تعدیلی برای نمایش انتخاب نشده است.</div>`;
  }

  const rec = bd.record;
  const stmt = bd.linkedStatement;
  const hasAnyStarredOverride = Boolean(
    rec.starredBaseIndexOverride && rec.starredBaseIndexOverride > 0,
  );
  const showCapCol =
    config.includeDelayAndCapInfo && bd.delayType === 'UNAUTHORIZED_DELAY';
  const showCumCols = config.includeCumulativeChainCols;
  const showStarredCol = config.includeStarredBreakdown && bd.starredTotalAmount > 0;

  const metaBanner = `
    <div class="adj-meta-banner">
      <strong>شماره برگه تعدیل:</strong> ${escapeHtml(rec.number || '---')} &nbsp;|&nbsp;
      <strong>نوع:</strong> ${escapeHtml(bd.adjTypeLabel)} &nbsp;|&nbsp;
      <strong>تاریخ تنظیم:</strong> ${escapeHtml(rec.date || '---')} &nbsp;|&nbsp;
      <strong>صورت‌وضعیت مرجع:</strong> شماره ${escapeHtml(stmt?.number || '---')} (${escapeHtml(stmt?.startDate || '---')} الی ${escapeHtml(stmt?.endDate || '---')})
      <br />
      <strong>دوره شاخص مبنا (I₀):</strong> ${escapeHtml(rec.baseIndexPeriod || ws.contractBaseIndexPeriod)} &nbsp;|&nbsp;
      <strong>ضریب بخشنامه:</strong> ${formatFaNumber(rec.coefficient || 0.95, 2)} &nbsp;|&nbsp;
      <strong>کل روزهای دوره کارکرد:</strong> ${(rec.totalDays || 30).toLocaleString('fa-IR')} روز &nbsp;|&nbsp;
      <strong>وضعیت مدت پیمان:</strong> ${escapeHtml(bd.delayTypeLabel)}
      ${rec.excludeInvoiceItems !== false ? ` &nbsp;|&nbsp; <strong>اقلام فاکتوری:</strong> کسر خودکار (${formatFaCurrency(bd.excludedInvoiceAmount)} ${escapeHtml(currency)})` : ''}
      ${hasAnyStarredOverride ? ` &nbsp;|&nbsp; <strong>شاخص مبنای اقلام ستاره‌دار:</strong> ${formatFaNumber(rec.starredBaseIndexOverride || 0, 2)} (${escapeHtml(rec.starredBasePeriodTitle || 'توافقی')})` : ''}
    </div>
  `;

  const periodsHtml =
    bd.periodGroups.length === 0
      ? `<div class="adj-meta-banner">هیچ دوره یا فصلی در این برگه تعدیل ثبت نشده است.</div>`
      : bd.periodGroups
          .map((pg, pIdx) => {
            const colSpanPrefix =
              3 +
              (showCumCols ? 2 : 0) +
              1 +
              (showStarredCol ? 1 : 0) +
              2 +
              (showCapCol ? 1 : 0) +
              1;
            return `
              <div class="adj-period-banner">
                <span>دوره ${(pIdx + 1).toLocaleString('fa-IR')}: ${escapeHtml(pg.periodTitle)}</span>
                <span>سهم زمانی دوره: ${pg.days.toLocaleString('fa-IR')} از ${pg.totalDays.toLocaleString('fa-IR')} روز (ضریب تسهیم: ${formatFaNumber(pg.ratio, 4)})</span>
              </div>
              <table class="adj-table">
                <thead>
                  <tr>
                    <th style="width:24px;">ردیف</th>
                    <th style="width:82px;">${ws.isCBS ? 'بخش' : 'رشته فهرست‌بها'}</th>
                    <th>کد و عنوان فصل / سرفصل</th>
                    ${showCumCols ? '<th>کارکرد تجمعی قبلی</th><th>کارکرد تجمعی فعلی</th>' : ''}
                    <th>خالص کارکرد دوره (ΔM)</th>
                    ${showStarredCol ? '<th>سهم ستاره‌دار</th>' : ''}
                    <th style="width:52px;">شاخص مبنا (I₀)</th>
                    <th style="width:52px;">شاخص دوره (I)</th>
                    ${showCapCol ? '<th style="width:54px;">سقف مجاز</th>' : ''}
                    <th style="width:74px;">ضریب تعدیل (K_f)</th>
                    <th>مبلغ تعدیل (${escapeHtml(currency)})</th>
                  </tr>
                </thead>
                <tbody>
                  ${pg.rows
                    .map(
                      (r, rIdx) => `
                        <tr>
                          <td class="num-cell">${(rIdx + 1).toLocaleString('fa-IR')}</td>
                          <td class="num-cell"><span class="pill-tag">${escapeHtml(r.disciplineTitle)}</span></td>
                          <td class="desc-cell">فصل ${escapeHtml(r.chapterCode)} — ${escapeHtml(r.chapterTitle)}</td>
                          ${
                            showCumCols
                              ? `<td class="num-cell">${formatFaCurrency(r.prevCumulativeWork)}</td><td class="num-cell">${formatFaCurrency(r.currCumulativeWork)}</td>`
                              : ''
                          }
                          <td class="num-cell">${formatFaCurrency(r.periodWorkAmount)}</td>
                          ${
                            showStarredCol
                              ? `<td class="num-cell">${r.starredPortionAmount > 0 ? formatFaCurrency(r.starredPortionAmount) : '۰'}</td>`
                              : ''
                          }
                          <td class="num-cell">${formatFaNumber(r.baseIndex, 2)}${r.hasStarredOverrideApplied ? ` / ${formatFaNumber(r.starredBaseIndexOverride || 0, 2)}` : ''}</td>
                          <td class="num-cell">${formatFaNumber(r.performanceIndex, 2)}</td>
                          ${
                            showCapCol
                              ? `<td class="num-cell">${formatFaNumber(r.capIndex ?? r.performanceIndex, 2)}${r.hasCapApplied ? ' (محدود)' : ''}</td>`
                              : ''
                          }
                          <td class="num-cell">${formatSignedPct(r.kFactor * 100, 2)} (${formatFaNumber(r.kFactor, 4)})</td>
                          <td class="num-cell ${r.adjustmentAmount >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(r.adjustmentAmount)}</td>
                        </tr>
                      `,
                    )
                    .join('')}
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="${colSpanPrefix}" class="desc-cell">جمع تعدیل دوره «${escapeHtml(pg.periodTitle)}» (سهم موزون کارکرد: ${formatFaCurrency(pg.periodWeightedWorkSum)} ${escapeHtml(currency)})</td>
                    <td class="num-cell ${pg.periodAdjustmentSum >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(pg.periodAdjustmentSum)}</td>
                  </tr>
                </tfoot>
              </table>
            `;
          })
          .join('');

  const settlementBox = `
    <div class="adj-settlement-box">
      <div class="adj-settlement-title">خلاصه تسویه مالی و زنجیره تجمعی تعدیل (${escapeHtml(currency)})</div>
      <table class="adj-settlement-grid">
        <tr>
          <td>جمع کارکرد موزون مشمول تعدیل دوره (پس از کسر ${formatFaCurrency(bd.excludedInvoiceAmount)} فاکتوری)</td>
          <td style="text-align:left; font-weight:700;">${formatFaCurrency(bd.totalBaseWorkAmount)} ${escapeHtml(currency)}</td>
        </tr>
        <tr>
          <td>متوسط وزنی ضریب تعدیل دوره (K_avg) و نرخ رشد شاخص</td>
          <td style="text-align:left; font-weight:700;">${formatSignedPct(bd.weightedAverageK * 100, 2)} (معادل ضریب ${formatFaNumber(bd.weightedAverageK, 4)}) · رشد شاخص: ${formatSignedPct(bd.weightedIndexGrowthPercent, 2)}</td>
        </tr>
        <tr>
          <td>مبلغ تعدیل ناخالص محاسبه‌شده دوره (پیش از کسر علی‌الحساب)</td>
          <td style="text-align:left; font-weight:700;">${formatSignedCurrency(bd.grossAdjustment)} ${escapeHtml(currency)}</td>
        </tr>
        ${
          bd.deductedProvisional > 0
            ? `<tr><td>کسر مبلغ تعدیل علی‌الحساب (موقت) پرداختی قبلی بابت همین صورت‌وضعیت</td><td style="text-align:left; color:#991b1b; font-weight:700;">(${formatFaCurrency(bd.deductedProvisional)}-) ${escapeHtml(currency)}</td></tr>`
            : ''
        }
        <tr>
          <td>تعدیل تجمعی تا دوره قبل / تعدیل تجمعی با احتساب این دوره</td>
          <td style="text-align:left; font-weight:700;">قبلی: ${formatFaCurrency(bd.priorCumulativeAdj)} | تجمعی نهایی: ${formatFaCurrency(bd.currCumulativeAdj)} ${escapeHtml(currency)}</td>
        </tr>
        <tr>
          <td>خالص مبلغ تعدیل قابل پرداخت این دوره</td>
          <td style="text-align:left; font-size:10.5px;">${formatSignedCurrency(bd.netPayableAdjustment)} ${escapeHtml(currency)}</td>
        </tr>
      </table>
    </div>
    <div class="adj-words-box">
      <div><strong>خالص مبلغ تعدیل قابل پرداخت به حروف:</strong> ${escapeHtml(numberToPersianWords(bd.netPayableAdjustment, currency))}</div>
      <div><strong>تعدیل تجمعی تا پایان این دوره به حروف:</strong> ${escapeHtml(numberToPersianWords(bd.currCumulativeAdj, currency))}</div>
    </div>
  `;

  return `
    ${ADJUSTMENT_CUSTOM_CSS}
    ${metaBanner}
    ${periodsHtml}
    ${settlementBox}
  `;
};

const renderDisciplineChapterSummaryHtml = (
  project: Project | undefined,
  ws: ComputedAdjustmentWorkspace,
): string => {
  const currency = project?.currency || 'ریال';
  const bd = ws.targetBreakdown;
  if (!bd) {
    return `${ADJUSTMENT_CUSTOM_CSS}<div class="adj-meta-banner">برگه تعدیلی برای خلاصه فصول انتخاب نشده است.</div>`;
  }

  const groups = ws.disciplineSummary;
  const grandWork = groups.reduce((s, g) => s + g.totalBaseWork, 0);
  const grandAdj = groups.reduce((s, g) => s + g.totalAdjustment, 0);
  const grandK = grandWork > 0 ? grandAdj / grandWork : 0;

  return `
    ${ADJUSTMENT_CUSTOM_CSS}
    <div class="adj-meta-banner">
      <strong>برگه تعدیل شماره:</strong> ${escapeHtml(bd.record.number || '---')} &nbsp;|&nbsp;
      <strong>صورت‌وضعیت مرجع:</strong> ${escapeHtml(bd.linkedStatement?.number || '---')} &nbsp;|&nbsp;
      <strong>تجمیع چنددوره‌ای:</strong> ${bd.periodGroups.length.toLocaleString('fa-IR')} دوره شاخص
    </div>
    <div class="adj-section-title">
      <span>خلاصه مالی تعدیل به تفکیک رشته‌های فهرست‌بها (جمع کل رشته‌ها)</span>
      <span>واحد مبالغ: ${escapeHtml(currency)}</span>
    </div>
    <table class="adj-table">
      <thead>
        <tr>
          <th style="width:28px;">ردیف</th>
          <th>رشته فهرست‌بها / بخش</th>
          <th>تعداد فصول</th>
          <th>کارکرد مشمول تعدیل</th>
          <th>میانگین ضریب K رشته</th>
          <th>مبلغ تعدیل ناخالص رشته</th>
          <th>سهم از کل تعدیل دوره</th>
        </tr>
      </thead>
      <tbody>
        ${groups
          .map(
            (g, idx) => `
              <tr>
                <td class="num-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                <td class="desc-cell">${escapeHtml(g.disciplineTitle)}</td>
                <td class="num-cell">${g.chapters.length.toLocaleString('fa-IR')}</td>
                <td class="num-cell">${formatFaCurrency(g.totalBaseWork)}</td>
                <td class="num-cell">${formatSignedPct(g.avgK * 100, 2)} (${formatFaNumber(g.avgK, 4)})</td>
                <td class="num-cell ${g.totalAdjustment >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(g.totalAdjustment)}</td>
                <td class="num-cell">${formatFaNumber(g.sharePercent, 1)}٪</td>
              </tr>
            `,
          )
          .join('')}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="3" class="desc-cell">جمع کل تمامی رشته‌ها</td>
          <td class="num-cell">${formatFaCurrency(grandWork)}</td>
          <td class="num-cell">${formatSignedPct(grandK * 100, 2)}</td>
          <td class="num-cell ${grandAdj >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(grandAdj)}</td>
          <td class="num-cell">۱۰۰/۰٪</td>
        </tr>
      </tfoot>
    </table>
    ${groups
      .map(
        (g) => `
          <div class="adj-period-banner">
            <span>تفکیک فصول ${escapeHtml(g.disciplineTitle)}</span>
            <span>جمع تعدیل رشته: ${formatSignedCurrency(g.totalAdjustment)} ${escapeHtml(currency)}</span>
          </div>
          <table class="adj-table">
            <thead>
              <tr>
                <th style="width:28px;">ردیف</th>
                <th style="width:52px;">کد فصل</th>
                <th>عنوان فصل / سرفصل</th>
                <th>کارکرد مشمول تعدیل</th>
                <th>میانگین شاخص مبنا</th>
                <th>میانگین شاخص موثر</th>
                <th>ضریب موثر فصل (K)</th>
                <th>مبلغ تعدیل فصل</th>
                <th style="width:56px;">سهم (٪)</th>
              </tr>
            </thead>
            <tbody>
              ${g.chapters
                .map(
                  (c, idx) => `
                    <tr>
                      <td class="num-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                      <td class="code-cell">${escapeHtml(c.chapterCode)}</td>
                      <td class="desc-cell">${escapeHtml(c.chapterTitle)}</td>
                      <td class="num-cell">${formatFaCurrency(c.baseWorkAmount)}</td>
                      <td class="num-cell">${formatFaNumber(c.weightedBaseIndex, 2)}</td>
                      <td class="num-cell">${formatFaNumber(c.weightedEffectivePerfIndex, 2)}</td>
                      <td class="num-cell">${formatSignedPct(c.effectiveK * 100, 2)}</td>
                      <td class="num-cell ${c.adjustmentAmount >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(c.adjustmentAmount)}</td>
                      <td class="num-cell">${formatFaNumber(c.sharePercent, 1)}٪</td>
                    </tr>
                  `,
                )
                .join('')}
            </tbody>
            <tfoot>
              <tr>
                <td colspan="3" class="desc-cell">جمع کل ${escapeHtml(g.disciplineTitle)}</td>
                <td class="num-cell">${formatFaCurrency(g.totalBaseWork)}</td>
                <td colspan="2" class="num-cell">---</td>
                <td class="num-cell">${formatSignedPct(g.avgK * 100, 2)}</td>
                <td class="num-cell ${g.totalAdjustment >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(g.totalAdjustment)}</td>
                <td class="num-cell">${formatFaNumber(g.sharePercent, 1)}٪</td>
              </tr>
            </tfoot>
          </table>
        `,
      )
      .join('')}
    <div class="adj-words-box">
      <div><strong>خالص تعدیل ناخالص برگه به حروف:</strong> ${escapeHtml(numberToPersianWords(grandAdj, currency))}</div>
    </div>
  `;
};

const renderComparisonHtml = (
  project: Project | undefined,
  ws: ComputedAdjustmentWorkspace,
): string => {
  const currency = project?.currency || 'ریال';
  const bd = ws.targetBreakdown;
  if (!bd) {
    return `${ADJUSTMENT_CUSTOM_CSS}<div class="adj-meta-banner">برگه تعدیلی برای مقایسه انتخاب نشده است.</div>`;
  }

  const cmp = ws.comparison;

  const rowsHtml =
    cmp.rows.length === 0
      ? `<tr><td colspan="11" class="num-cell" style="padding:14px;">تفاوتی میان این دو برگه تعدیل با فیلتر فعلی یافت نشد.</td></tr>`
      : cmp.rows
          .map(
            (r, idx) => `
              <tr>
                <td class="num-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                <td class="num-cell"><span class="pill-tag">${escapeHtml(r.disciplineTitle)}</span></td>
                <td class="desc-cell">فصل ${escapeHtml(r.chapterCode)} — ${escapeHtml(r.chapterTitle)}</td>
                <td class="num-cell">${formatFaCurrency(r.baseWorkAmount)}</td>
                <td class="num-cell">${formatFaCurrency(r.currWorkAmount)}</td>
                <td class="num-cell">${formatFaNumber(r.baseAvgIndex, 2)}</td>
                <td class="num-cell">${formatFaNumber(r.currAvgIndex, 2)}</td>
                <td class="num-cell">${formatSignedPct(r.baseK * 100, 2)}</td>
                <td class="num-cell">${formatSignedPct(r.currK * 100, 2)}</td>
                <td class="num-cell">${formatSignedCurrency(r.baseAdjAmount)}</td>
                <td class="num-cell">${formatSignedCurrency(r.currAdjAmount)}</td>
                <td class="num-cell ${r.diffAdjAmount >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(r.diffAdjAmount)}</td>
              </tr>
            `,
          )
          .join('');

  return `
    ${ADJUSTMENT_CUSTOM_CSS}
    <div class="adj-meta-banner">
      <strong>برگه تعدیل فعلی:</strong> شماره ${escapeHtml(bd.record.number || '---')} (${escapeHtml(bd.adjTypeLabel)}) &nbsp;|&nbsp;
      <strong>مبنای مقایسه:</strong> ${escapeHtml(cmp.baseLabel)}
    </div>
    <div class="adj-kpi-grid">
      <div class="adj-kpi-card">
        <div class="adj-kpi-lbl">تعدیل ناخالص برگه مبنا</div>
        <div class="adj-kpi-val">${formatFaCurrency(cmp.baseTotalNet)} ${escapeHtml(currency)}</div>
        <div class="adj-kpi-sub">${escapeHtml(cmp.baseLabel)}</div>
      </div>
      <div class="adj-kpi-card">
        <div class="adj-kpi-lbl">تعدیل ناخالص برگه فعلی</div>
        <div class="adj-kpi-val">${formatFaCurrency(cmp.currTotalNet)} ${escapeHtml(currency)}</div>
        <div class="adj-kpi-sub">شماره ${escapeHtml(bd.record.number || '---')}</div>
      </div>
      <div class="adj-kpi-card">
        <div class="adj-kpi-lbl">مابه‌التفاوت تعدیل (اختلاف کل)</div>
        <div class="adj-kpi-val ${cmp.diffTotal >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(cmp.diffTotal)} ${escapeHtml(currency)}</div>
        <div class="adj-kpi-sub">${cmp.rows.length.toLocaleString('fa-IR')} فصل مقایسه‌شده</div>
      </div>
      <div class="adj-kpi-card">
        <div class="adj-kpi-lbl">خالص قابل پرداخت درج‌شده</div>
        <div class="adj-kpi-val">${formatSignedCurrency(bd.netPayableAdjustment)} ${escapeHtml(currency)}</div>
        <div class="adj-kpi-sub">کسر علی‌الحساب ثبت‌شده: ${formatFaCurrency(bd.deductedProvisional)}</div>
      </div>
    </div>
    <div class="adj-section-title">
      <span>مقایسه فصل‌به‌فصل کارکرد، شاخص و ضریب تعدیل</span>
      <span>واحد مبالغ: ${escapeHtml(currency)}</span>
    </div>
    <table class="adj-table">
      <thead>
        <tr>
          <th style="width:26px;">ردیف</th>
          <th style="width:76px;">رشته</th>
          <th>فصل / سرفصل</th>
          <th>کارکرد مبنا</th>
          <th>کارکرد فعلی</th>
          <th>شاخص مبنا</th>
          <th>شاخص فعلی</th>
          <th>ضریب K مبنا</th>
          <th>ضریب K فعلی</th>
          <th>تعدیل مبنا</th>
          <th>تعدیل فعلی</th>
          <th>مابه‌التفاوت (±)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="9" class="desc-cell">جمع کل مقایسه فصل‌به‌فصل</td>
          <td class="num-cell">${formatSignedCurrency(cmp.baseTotalNet)}</td>
          <td class="num-cell">${formatSignedCurrency(cmp.currTotalNet)}</td>
          <td class="num-cell ${cmp.diffTotal >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(cmp.diffTotal)}</td>
        </tr>
      </tfoot>
    </table>
    <div class="adj-words-box">
      <div><strong>مابه‌التفاوت تعدیل دو دوره به حروف:</strong> ${escapeHtml(numberToPersianWords(cmp.diffTotal, currency))}</div>
    </div>
  `;
};

export const buildOfficialAdjustmentReportParts = (
  project: Project | undefined,
  ws: ComputedAdjustmentWorkspace,
  config: AdjustmentsReportConfig,
): OfficialEstimateReportParts => {
  const adjNum = ws.targetBreakdown?.record.number || '---';
  let reportTitle = 'گزارش جامع و تراز تجمعی تعدیل‌های پروژه';
  let subTitle = 'محاسبات تعدیل آحاد بها (بخشنامه ۱۷۳۰۷۳/۱۰۱ سازمان برنامه و بودجه)';
  let docCode = 'ADJ-SUM-101';
  let scopeText =
    config.allScopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
      ? config.activeFiltersSummary
      : 'کل دوره پیمان';
  let innerSectionsHtml = '';

  switch (config.kind) {
    case 'SUMMARY_ALL': {
      reportTitle = 'گزارش جامع و تراز تجمعی تعدیل‌های آحاد بها';
      subTitle = ws.isCBS
        ? 'قراردادهای ساختار شکست هزینه (CBS) — بخشنامه ۱۷۳۰۷۳/۱۰۱'
        : 'قراردادهای فهرست‌بهایی — کنترل پیوستگی و زنجیره تعدیل دوره‌ها';
      docCode = 'ADJ-SUM-101';
      innerSectionsHtml = renderSummaryAllHtml(project, ws, config);
      break;
    }
    case 'SINGLE_CALCULATION': {
      reportTitle = `برگه رسمی محاسبات تعدیل آحاد بها — شماره ${adjNum}`;
      subTitle = `بخشنامه ۱۷۳۰۷۳/۱۰۱ — مرتبط با صورت‌وضعیت کارکرد شماره ${ws.targetBreakdown?.linkedStatement?.number || '---'}`;
      docCode = `ADJ-CLC-${adjNum}`;
      scopeText = `${ws.targetBreakdown?.adjTypeLabel || '---'} · ${ws.targetBreakdown?.delayTypeLabel || '---'}`;
      innerSectionsHtml = renderSingleCalculationHtml(project, ws, config);
      break;
    }
    case 'DISCIPLINE_CHAPTER_SUMMARY': {
      reportTitle = `خلاصه تعدیل به تفکیک رشته‌ها و فصول — برگه شماره ${adjNum}`;
      subTitle = 'تجمیع چنددوره‌ای کارکرد پایه، ضریب موثر تعدیل (K) و سهم هر فصل';
      docCode = `ADJ-DIS-${adjNum}`;
      scopeText = `${ws.targetBreakdown?.periodGroups.length || 0} دوره شاخص`;
      innerSectionsHtml = renderDisciplineChapterSummaryHtml(project, ws);
      break;
    }
    case 'COMPARISON': {
      reportTitle = `گزارش مقایسه و مابه‌التفاوت تعدیل — برگه شماره ${adjNum}`;
      subTitle = 'تطبیق تعدیل علی‌الحساب و قطعی / مابه‌التفاوت فصل‌به‌فصل';
      docCode = `ADJ-CMP-${adjNum}`;
      scopeText = ws.comparison.baseLabel;
      innerSectionsHtml = renderComparisonHtml(project, ws);
      break;
    }
  }

  return assembleOfficialReportParts({
    project,
    reportTitle,
    subTitle,
    docCode,
    scopeText,
    orientation: config.orientation,
    innerSectionsHtml,
    signatories: ws.signatories,
  });
};

// =====================================================================
// Excel (CSV with UTF-8 BOM) Export
// =====================================================================

const escapeCsvCell = (val: unknown): string => {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

export const exportAdjustmentReportCsv = (
  project: Project | undefined,
  ws: ComputedAdjustmentWorkspace,
  config: AdjustmentsReportConfig,
): void => {
  const lines: string[] = [];
  const safeProj = (project?.title || 'adjustment').replace(
    /[^\w\u0600-\u06FF-]+/g,
    '_',
  );
  const adjNum = (ws.targetBreakdown?.record.number || 'all').replace(
    /[^\w\u0600-\u06FF-]+/g,
    '_',
  );
  let fileName = `ADJ_Report_${safeProj}.csv`;

  if (config.kind === 'SUMMARY_ALL') {
    fileName = `ADJ_Summary_${safeProj}.csv`;
    lines.push(
      [
        'ردیف',
        'شماره برگه تعدیل',
        'تاریخ',
        'نوع تعدیل',
        'صورت‌وضعیت مرجع',
        'وضعیت مدت پیمان',
        'خالص کارکرد دوره (ΔM)',
        'متوسط ضریب K (%)',
        'تعدیل ناخالص',
        'کسر علی‌الحساب',
        'خالص قابل پرداخت',
        'تعدیل تجمعی تا دوره',
        'وضعیت گردش کار',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    ws.allBreakdowns.forEach((b, idx) => {
      lines.push(
        [
          idx + 1,
          b.record.number,
          b.record.date,
          b.adjTypeLabel,
          b.linkedStatement?.number || '---',
          b.delayTypeLabel,
          b.totalBaseWorkAmount,
          (b.weightedAverageK * 100).toFixed(2),
          b.grossAdjustment,
          b.deductedProvisional,
          b.netPayableAdjustment,
          b.currCumulativeAdj,
          b.workflowLabel,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'DISCIPLINE_CHAPTER_SUMMARY') {
    fileName = `ADJ_Chapters_${adjNum}_${safeProj}.csv`;
    lines.push(
      [
        'ردیف',
        'رشته',
        'کد فصل',
        'عنوان فصل',
        'کارکرد مشمول تعدیل',
        'میانگین شاخص مبنا',
        'میانگین شاخص موثر',
        'ضریب موثر K (%)',
        'مبلغ تعدیل فصل',
        'سهم از کل (%)',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    let idx = 0;
    ws.disciplineSummary.forEach((g) => {
      g.chapters.forEach((c) => {
        idx += 1;
        lines.push(
          [
            idx,
            g.disciplineTitle,
            c.chapterCode,
            c.chapterTitle,
            Math.round(c.baseWorkAmount),
            c.weightedBaseIndex.toFixed(2),
            c.weightedEffectivePerfIndex.toFixed(2),
            (c.effectiveK * 100).toFixed(2),
            Math.round(c.adjustmentAmount),
            c.sharePercent.toFixed(2),
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      });
    });
  } else if (config.kind === 'COMPARISON') {
    fileName = `ADJ_Compare_${adjNum}_${safeProj}.csv`;
    lines.push(
      [
        'ردیف',
        'رشته',
        'کد فصل',
        'عنوان فصل',
        'کارکرد مبنا',
        'کارکرد فعلی',
        'شاخص مبنا',
        'شاخص فعلی',
        'ضریب K مبنا (%)',
        'ضریب K فعلی (%)',
        'تعدیل مبنا',
        'تعدیل فعلی',
        'مابه‌التفاوت',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    ws.comparison.rows.forEach((r, idx) => {
      lines.push(
        [
          idx + 1,
          r.disciplineTitle,
          r.chapterCode,
          r.chapterTitle,
          Math.round(r.baseWorkAmount),
          Math.round(r.currWorkAmount),
          r.baseAvgIndex.toFixed(2),
          r.currAvgIndex.toFixed(2),
          (r.baseK * 100).toFixed(2),
          (r.currK * 100).toFixed(2),
          Math.round(r.baseAdjAmount),
          Math.round(r.currAdjAmount),
          Math.round(r.diffAdjAmount),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else {
    fileName = `ADJ_Calculation_${adjNum}_${safeProj}.csv`;
    lines.push(
      [
        'ردیف',
        'دوره شاخص',
        'روزهای دوره',
        'رشته',
        'کد فصل',
        'عنوان فصل',
        'کارکرد تجمعی قبلی',
        'کارکرد تجمعی فعلی',
        'خالص کارکرد دوره (ΔM)',
        'سهم ستاره‌دار',
        'شاخص مبنا (I0)',
        'شاخص دوره (I)',
        'شاخص سقف مجاز',
        'ضریب تعدیل فصل (Kf %)',
        'مبلغ تعدیل فصل',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    (ws.targetBreakdown?.flatRows || []).forEach((r, idx) => {
      lines.push(
        [
          idx + 1,
          r.periodTitle,
          r.periodDays,
          r.disciplineTitle,
          r.chapterCode,
          r.chapterTitle,
          Math.round(r.prevCumulativeWork),
          Math.round(r.currCumulativeWork),
          Math.round(r.periodWorkAmount),
          Math.round(r.starredPortionAmount),
          r.baseIndex,
          r.performanceIndex,
          r.capIndex ?? r.performanceIndex,
          (r.kFactor * 100).toFixed(2),
          Math.round(r.adjustmentAmount),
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
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
