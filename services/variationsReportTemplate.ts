import {
  EstimateItem,
  ItemType,
  Project,
  VariationItem,
  VariationOrder,
  WorkflowStatus,
} from '../types';
import { WorkflowService } from './workflowService';
import {
  isVariationOrderApproved,
  resolveBreakdownVariationMultiplier,
  resolveContractVariationCeilingPercent,
  resolveLumpSumVariationEffectiveCoeff,
} from './financialCalculationEngine';
import { resolveEffectiveGmpCeiling } from '../utils/cbsSync';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  OfficialSignatoryBox,
  assembleOfficialReportParts,
  escapeHtml,
  formatFaCurrency,
  formatFaNumber,
  getItemTypeFormalLabel,
  getPriceListDisplayTitle,
  resolveAggregatedSignatories,
  resolveEstimateItemType,
} from './officialReportTemplate';
import { MultiplierResolver } from './minutesReportTemplate';
import {
  getDisciplineChapterTitle,
  getUnifiedPlId,
  makeCompositeItemKey,
  normalizeChapterCode,
  numberToPersianWords,
  parsePersianNum,
} from './statementsReportTemplate';

export type VariationReportKind =
  | 'SUMMARY_ALL'
  | 'SINGLE_WORKSHEET'
  | 'THREE_PARTY_AUDIT'
  | 'CHAPTERS_AND_BOOKS'
  | 'CLAUSE_C_NEW_PRICES';

export type VariationScopeMode = 'ALL_PROJECT' | 'ACTIVE_FILTERS';
export type VariationWorkflowFilter = 'ALL' | 'IN_REVIEW_AND_APPROVED' | 'APPROVED_ONLY';
export type VariationPerspective = 'EFFECTIVE' | 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER';
export type VariationEffectFilter =
  | 'ALL'
  | 'MODIFIED_ONLY'
  | 'INCREASE_ONLY'
  | 'DECREASE_ONLY'
  | 'STARRED_AND_NEW';

export interface VariationsReportConfig {
  kind: VariationReportKind;
  orientation: OfficialPrintOrientation;
  // SUMMARY_ALL options
  allScopeMode: VariationScopeMode;
  allWorkflowFilter: VariationWorkflowFilter;
  includeArticle29Box: boolean;
  includePartyComparisonColumns: boolean;
  // Single variation options
  perspective: VariationPerspective;
  itemsEffectFilter: VariationEffectFilter;
  includeChapterSummaryInWorksheet: boolean;
  includeCbsWeights: boolean;
  includeDigitalSignatures: boolean;
  clauseCScope?: 'ALL_PROJECT' | 'SINGLE_VO';
  activeFiltersSummary?: string;
}

export interface ComputedVariationEnrichedItem {
  rawItem: VariationItem;
  code: string;
  description: string;
  unit: string;
  priceListId: string;
  priceListTitle: string;
  chapterCode: string;
  chapterTitle: string;
  resolvedType: ItemType;
  typeLabel: string;
  unitPrice: number;
  mult: number;
  origQty: number;
  contQty: number;
  consQty: number;
  empQty: number;
  effQty: number;
  diffQty: number;
  diffPct: number;
  origRaw: number;
  origWithCoeff: number;
  effRaw: number;
  effWithCoeff: number;
  diffRaw: number;
  diffWithCoeff: number;
  contWithCoeff: number;
  consWithCoeff: number;
  empWithCoeff: number;
  origWeightPct: number;
  effWeightPct: number;
  contWeightPct: number;
  consWeightPct: number;
  empWeightPct: number;
  hasDiscrepancyBetweenParties: boolean;
  isModified: boolean;
  isNewOrStarred: boolean;
  isNewRow: boolean;
  isBasePriceListClauseItem: boolean;
  priceAnalysisRef?: string;
  costCategory?: string;
  isFeeExempt?: boolean;
  costPlusFeePercent?: number;
  milestoneCondition?: string;
  targetDate?: string;
}

export interface ComputedVariationChapter {
  chapterCode: string;
  chapterTitle: string;
  priceListId: string;
  priceListTitle: string;
  origWithCoeff: number;
  effWithCoeff: number;
  additionsWithCoeff: number;
  reductionsWithCoeff: number;
  netDiffWithCoeff: number;
  origWeightPct: number;
  effWeightPct: number;
  deviationPct: number;
  totalCount: number;
  modifiedCount: number;
  items: ComputedVariationEnrichedItem[];
}

export interface ComputedVariationBook {
  priceListId: string;
  priceListTitle: string;
  disciplineLabel: string;
  origWithCoeff: number;
  effWithCoeff: number;
  additionsWithCoeff: number;
  reductionsWithCoeff: number;
  netDiffWithCoeff: number;
  deviationPct: number;
  chapters: ComputedVariationChapter[];
}

export interface VariationOrderBreakdownSummary {
  variation: VariationOrder;
  workflowLabel: string;
  isApproved: boolean;
  isInReview: boolean;
  isDraft: boolean;
  totalOrigRaw: number;
  totalOrigWithCoeff: number;
  totalEffRaw: number;
  totalEffWithCoeff: number;
  totalAdditionsWithCoeff: number;
  totalReductionsWithCoeff: number;
  starredNewWithCoeff: number;
  netDiffRaw: number;
  netDiffWithCoeff: number;
  contractorNetDiff: number;
  consultantNetDiff: number;
  employerNetDiff: number;
  additionPctOfContract: number;
  reductionPctOfContract: number;
  netPctOfContract: number;
  starredPctOfContract: number;
  totalItemsCount: number;
  modifiedCount: number;
  increasedCount: number;
  decreasedCount: number;
  starredCount: number;
  discrepancyCount: number;
  isOverAdd25: boolean;
  isOverRed25: boolean;
  isOverAbs25: boolean;
  isOverStarred10: boolean;
  missingPriceAnalysisRefCount: number;
  enrichedItems: ComputedVariationEnrichedItem[];
  books: ComputedVariationBook[];
  chapters: ComputedVariationChapter[];
}

export interface ClauseCReportRow extends ComputedVariationEnrichedItem {
  variationId: string;
  variationNumber: string;
  variationDate: string;
  variationStatusLabel: string;
  isApproved: boolean;
  pctOfInitialContract: number;
}

export interface ComputedVariationWorkspace {
  isCBS: boolean;
  isLumpSum: boolean;
  isCostPlus: boolean;
  effectiveGmpCeiling: number;
  lumpSumVariationCoeff: number;
  initialBudget: number;
  revisedContractBudget: number;
  approvedRevisedBudget: number;
  cumulativeAdditions: number;
  cumulativeReductions: number;
  cumulativeStarred: number;
  cumulativeStarredPct: number;
  cumulativeNetDiff: number;
  cumulativeAdditionPct: number;
  cumulativeReductionPct: number;
  cumulativeNetPct: number;
  approvedAdditions: number;
  approvedReductions: number;
  approvedStarred: number;
  approvedStarredPct: number;
  approvedNetDiff: number;
  approvedCount: number;
  inReviewCount: number;
  draftCount: number;
  missingPriceAnalysisRefCount: number;
  isCumulativeOverAdd25: boolean;
  isCumulativeOverRed25: boolean;
  isCumulativeOverStarred10: boolean;
  maxAllowedAddPct: number;
  maxAllowedRedPct: number;
  contractTypeLabel: string;
  allBreakdowns: VariationOrderBreakdownSummary[];
  targetVariation: VariationOrder | null;
  targetBreakdown: VariationOrderBreakdownSummary | null;
  filteredItems: ComputedVariationEnrichedItem[];
  filteredBooks: ComputedVariationBook[];
  auditRows: ComputedVariationEnrichedItem[];
  clauseCRows: ClauseCReportRow[];
  signatories: OfficialSignatoryBox[];
}

export interface ComputeVariationWorkspaceParams {
  targetVariation: VariationOrder | null;
  project: Project | undefined;
  selectedProjectId: string;
  variations: VariationOrder[];
  estimates: EstimateItem[];
  cbsNodes?: any[];
  config: VariationsReportConfig;
  checkItemVisibility: (item: any, type: 'variation' | 'estimate') => boolean;
  getMultipliers: MultiplierResolver;
  extractChapterFromRowCode?: (code: string) => string;
  findPriceListItem?: (code: string, priceListId?: string) => any;
  activeFilters: {
    varStatusFilter: string;
    varEffectFilter: string;
    searchTerm: string;
  };
}

const cleanItemCode = (raw?: string): string =>
  String(raw || '')
    .trim()
    .replace(/\s+/g, '');

const formatSignedCurrency = (val: number): string => {
  const rounded = Math.round(Number.isFinite(val) ? val : 0);
  if (rounded === 0) return '۰';
  if (rounded < 0) return `(${Math.abs(rounded).toLocaleString('fa-IR')}-)`;
  return `+${rounded.toLocaleString('fa-IR')}`;
};

const formatSignedNumber = (val: number, decimals = 2): string => {
  const n = Number.isFinite(val) ? val : 0;
  if (Math.abs(n) < 0.0001) return '۰';
  const formatted = Math.abs(n).toLocaleString('fa-IR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
  return n < 0 ? `(${formatted}-)` : `+${formatted}`;
};

const formatSignedPct = (pct: number): string => {
  const n = Number.isFinite(pct) ? pct : 0;
  if (Math.abs(n) < 0.01) return '۰/۰٪';
  const f = Math.abs(n).toLocaleString('fa-IR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  });
  return n < 0 ? `(${f}-)٪` : `+${f}٪`;
};

const PERSPECTIVE_LABELS: Record<VariationPerspective, string> = {
  EFFECTIVE: 'مبنای مؤثر (تایید نهایی / آخرین مرجع)',
  CONTRACTOR: 'پیشنهادی / ادعایی پیمانکار',
  CONSULTANT: 'بررسی و تایید مشاور',
  EMPLOYER: 'ابلاغی / مصوب کارفرما',
};

const WORKFLOW_FILTER_LABELS: Record<VariationWorkflowFilter, string> = {
  ALL: 'همه وضعیت‌های گردش کار',
  IN_REVIEW_AND_APPROVED: 'تایید نهایی + در جریان بررسی',
  APPROVED_ONLY: 'فقط دستورکارهای مصوب / قطعی',
};

const EFFECT_FILTER_LABELS: Record<VariationEffectFilter, string> = {
  ALL: 'تمامی ردیف‌های دستورکار',
  MODIFIED_ONLY: 'فقط ردیف‌های دارای تغییر مقدار',
  INCREASE_ONLY: 'فقط ردیف‌های اضافه‌کار (+)',
  DECREASE_ONLY: 'فقط ردیف‌های کسرکار (−)',
  STARRED_AND_NEW: 'فقط اقلام ستاره‌دار، فاکتوری و جدید',
};

const VARIATION_TYPE_LABELS: Record<string, string> = {
  QUANTITY_CHANGE: 'تغییر مقادیر در سقف پیمان',
  BUDGET_REALLOCATION: 'جابه‌جایی بودجه و مقادیر (بدون تغییر سقف)',
  NEW_WORK_PACKAGE: 'ابلاغ کار / بسته کاری جدید',
  SCOPE_OMISSION: 'حذف بخشی از موضوع پیمان',
  CEILING_AMENDMENT: 'الحاقیه اصلاح سقف مبلغ پیمان',
};

const getEffectFilterLabel = (filter: VariationEffectFilter, isCBS: boolean): string => {
  if (isCBS && filter === 'STARRED_AND_NEW') {
    return 'فقط ردیف‌ها و فعالیت‌های جدید ابلاغی';
  }
  return EFFECT_FILTER_LABELS[filter];
};

const classifyVariationWorkflow = (vo: VariationOrder) => {
  const wf = WorkflowService.getStatus(vo as any);
  const isApproved = isVariationOrderApproved(vo);
  const isDraft = wf === WorkflowStatus.DRAFT || wf === WorkflowStatus.REJECTED;
  const isInReview = !isApproved && !isDraft;
  const label = vo.isFinalFrozen
    ? 'قطعی و ابلاغ نهایی'
    : WorkflowService.getStatusLabel(vo);
  return { isApproved, isInReview, isDraft, label };
};

export const computeVariationWorkspace = ({
  targetVariation,
  project,
  selectedProjectId,
  variations,
  estimates,
  cbsNodes = [],
  config,
  checkItemVisibility,
  getMultipliers,
  extractChapterFromRowCode,
  findPriceListItem,
  activeFilters,
}: ComputeVariationWorkspaceParams): ComputedVariationWorkspace => {
  const contractTypeUpper = String(project?.contractType || '').trim().toUpperCase();
  const isCBS = ['CBS', 'LUMP_SUM', 'COST_PLUS', 'ساختار شکست', 'WBS'].includes(contractTypeUpper);
  const isLumpSum = contractTypeUpper === 'LUMP_SUM';
  const isCostPlus = contractTypeUpper === 'COST_PLUS';
  const contractTypeLabel = isLumpSum
    ? 'قرارداد سرجمع (مقطوع)'
    : isCostPlus
      ? 'قرارداد مدیریت پیمان'
      : isCBS
        ? 'قرارداد ساختار شکست'
        : 'فهرست‌بهایی';

  const defaultCeilingPct = resolveContractVariationCeilingPercent(project);
  const effectiveGmpCeiling = isCostPlus ? resolveEffectiveGmpCeiling(project) : 0;
  const lumpSumVariationCoeff = isLumpSum
    ? resolveLumpSumVariationEffectiveCoeff(project)
    : 1;
  const maxAllowedAddPct = Number(
    (isLumpSum
      ? project?.lumpSumTerms?.maxVariationCeilingPercent
      : isCostPlus
        ? 0
        : ((project as any)?.cbsTerms?.maxVariationCeilingPercent ?? (project as any)?.cbsTerms?.maxAllowedAdditionPct)) ??
      defaultCeilingPct,
  );
  const maxAllowedRedPct = Number(
    (isLumpSum
      ? project?.lumpSumTerms?.maxVariationCeilingPercent
      : isCostPlus
        ? 0
        : ((project as any)?.cbsTerms?.maxVariationCeilingPercent ?? (project as any)?.cbsTerms?.maxAllowedReductionPct)) ??
      defaultCeilingPct,
  );

  const projEstimates = estimates.filter(
    (e) =>
      String(e.projectId) === String(selectedProjectId) &&
      !(e as any).isArchived &&
      checkItemVisibility(e, 'estimate'),
  );
  const projCbsNodes = cbsNodes.filter(
    (n) => String(n.projectId) === String(selectedProjectId),
  );
  const leafCbsNodes = projCbsNodes.filter(
    (n) => !projCbsNodes.some((ch) => ch.parentId === n.id),
  );
  const baselineCbsNodes = leafCbsNodes.length > 0 ? leafCbsNodes : projCbsNodes;

  // Build composite & unique fallback lookup maps so duplicate item codes across price lists never collide
  const estByComposite = new Map<string, EstimateItem>();
  const estCodeCount = new Map<string, number>();
  const estByCodeSingle = new Map<string, EstimateItem>();

  projEstimates.forEach((est) => {
    const code = cleanItemCode(est.code);
    if (!code) return;
    const plId = getUnifiedPlId(project, est.priceListId);
    estByComposite.set(makeCompositeItemKey(plId, code), est);
    estCodeCount.set(code, (estCodeCount.get(code) || 0) + 1);
    if (!estByCodeSingle.has(code)) estByCodeSingle.set(code, est);
  });

  const cbsByCode = new Map<string, any>();
  const cbsRootTitleByPrefix = new Map<string, string>();
  const cbsParentIds = new Set<string>(
    projCbsNodes.map((n) => String(n.parentId || '')).filter(Boolean),
  );
  projCbsNodes.forEach((node) => {
    const c = cleanItemCode(node.code);
    if (c) {
      cbsByCode.set(c, node);
      if (!node.parentId) {
        const prefix = c.split(/[.\-/]/)[0]?.padStart(2, '0') || c;
        const title = node.title || node.name || '';
        if (title) {
          cbsRootTitleByPrefix.set(prefix, title);
          cbsRootTitleByPrefix.set(c.split(/[.\-/]/)[0] || c, title);
        }
      }
    }
  });

  const estBaseline = isCBS
    ? baselineCbsNodes.reduce((s, n) => s + Number(n.budget || 0), 0)
    : projEstimates.reduce((sum, e) => {
        const mult =
          getMultipliers(e.code, e.itemType, e.independentCoefficient, {
            priceListId: e.priceListId,
          }).total || 1;
        return sum + Number(e.quantity || 0) * Number(e.unitPrice || 0) * mult;
      }, 0);

  const initialBudget =
    Number(project?.initialBudget || 0) > 0
      ? Number(project?.initialBudget || 0)
      : estBaseline;

  const visibleProjectVariations = variations
    .filter(
      (v) =>
        String(v.projectId) === String(selectedProjectId) &&
        !(v as any).isArchived &&
        checkItemVisibility(v, 'variation'),
    )
    .sort((a, b) => parsePersianNum(a.number) - parsePersianNum(b.number));

  const computeSingleBreakdown = (
    vo: VariationOrder,
    perspective: VariationPerspective,
  ): VariationOrderBreakdownSummary => {
    const wfMeta = classifyVariationWorkflow(vo);
    const rawItems = vo.items || [];

    // Filter out parent summary nodes in breakdown contracts to prevent double-counting
    const isParentCodeInVo = (codeStr: string): boolean => {
      if (!isCBS) return false;
      const c = cleanItemCode(codeStr);
      if (!c) return false;
      const matched = cbsByCode.get(c);
      if (matched && cbsParentIds.has(String(matched.id))) return true;
      const parts = c.split('.');
      const lastPart = parts[parts.length - 1];
      const isZeroHdr = lastPart === '00' || lastPart === '0' || lastPart === '000';
      const prefix = isZeroHdr ? parts.slice(0, -1).join('.') : c;
      return rawItems.some((other) => {
        const oc = cleanItemCode(other.code || other.itemCode);
        if (!oc || oc === c) return false;
        return oc.startsWith(`${prefix}.`);
      });
    };

    const items = isCBS
      ? rawItems.filter((it) => !isParentCodeInVo(it.code || it.itemCode || ''))
      : rawItems;

    // Also inspect VO items themselves for root header names in case cbsNodes missed any
    if (isCBS) {
      rawItems.forEach((it) => {
        const c = cleanItemCode(it.code || it.itemCode);
        if (c && isParentCodeInVo(c)) {
          const prefix = c.split(/[.\-/]/)[0]?.padStart(2, '0') || c;
          if (!cbsRootTitleByPrefix.has(prefix) && it.description) {
            cbsRootTitleByPrefix.set(prefix, it.description);
          }
        }
      });
    }

    let totalOrigRaw = 0;
    let totalOrigWithCoeff = 0;
    let totalEffRaw = 0;
    let totalEffWithCoeff = 0;
    let totalAdditionsWithCoeff = 0;
    let totalReductionsWithCoeff = 0;
    let starredNewWithCoeff = 0;

    let contractorTotalWithCoeff = 0;
    let consultantTotalWithCoeff = 0;
    let employerTotalWithCoeff = 0;

    let modifiedCount = 0;
    let increasedCount = 0;
    let decreasedCount = 0;
    let starredCount = 0;
    let discrepancyCount = 0;
    let missingPriceAnalysisRefCount = 0;

    const enrichedItems: ComputedVariationEnrichedItem[] = items.map((item) => {
      const code = cleanItemCode(item.code || item.itemCode);
      const rawPlId = getUnifiedPlId(project, item.priceListId);
      let matchedEst = estByComposite.get(makeCompositeItemKey(rawPlId, code));
      if (!matchedEst && (estCodeCount.get(code) || 0) === 1) {
        matchedEst = estByCodeSingle.get(code);
      }
      if (!matchedEst && !item.priceListId) {
        matchedEst = estByCodeSingle.get(code);
      }

      const matchedCbs = isCBS ? cbsByCode.get(code) : undefined;
      const plInfo = !matchedEst && !isCBS ? findPriceListItem?.(code, item.priceListId) : undefined;

      const resolvedPlId = isCBS
        ? contractTypeUpper || 'CBS'
        : getUnifiedPlId(
            project,
            item.priceListId || matchedEst?.priceListId || plInfo?.priceListId,
          );
      const priceListTitle = isCBS
        ? contractTypeLabel
        : getPriceListDisplayTitle(project, resolvedPlId);

      const fallbackOrigQty = isCBS
        ? Number(matchedCbs?.quantity || 0)
        : Number(matchedEst?.quantity || 0);
      const isExplicitNew =
        Boolean((item as any).isNewItem) ||
        (item.originalQty !== undefined && Number(item.originalQty) === 0);
      const origQty = isExplicitNew
        ? 0
        : item.originalQty !== undefined
          ? Number(item.originalQty)
          : fallbackOrigQty;

      const contQty =
        item.contractorQty !== undefined ? Number(item.contractorQty) : origQty;
      const consQty =
        item.consultantQty !== undefined ? Number(item.consultantQty) : contQty;
      const empQty =
        item.employerQty !== undefined ? Number(item.employerQty) : consQty;

      let effQty = empQty;
      if (perspective === 'CONTRACTOR') effQty = contQty;
      else if (perspective === 'CONSULTANT') effQty = consQty;
      else if (perspective === 'EMPLOYER') effQty = empQty;

      const cbsDerivedPrice = matchedCbs
        ? Number(matchedCbs.unitPrice) ||
          (Number(matchedCbs.quantity) > 0
            ? Number(matchedCbs.budget || 0) / Number(matchedCbs.quantity)
            : Number(matchedCbs.budget || 0))
        : 0;

      const unitPrice =
        Number(item.unitPrice) ||
        (isCBS ? cbsDerivedPrice : Number(matchedEst?.unitPrice || plInfo?.price || 0));

      const resolvedType = resolveEstimateItemType({
        code,
        itemCode: item.itemCode || code,
        itemType: item.itemType || matchedEst?.itemType,
        description: item.description || matchedEst?.description || plInfo?.description,
        independentCoefficient:
          item.independentCoefficient ?? matchedEst?.independentCoefficient,
        priceListId: resolvedPlId,
      });

      const multObj = isCBS
        ? {
            total: resolveBreakdownVariationMultiplier(
              project,
              {
                independentCoefficient: item.independentCoefficient,
                costPlusFeePercent: (item as any).costPlusFeePercent ?? matchedCbs?.costPlusFeePercent,
                isFeeExempt:
                  (item as any).isFeeExempt !== undefined
                    ? Boolean((item as any).isFeeExempt)
                    : Boolean(matchedCbs?.isFeeExempt),
                costCategory: (item as any).costCategory ?? matchedCbs?.costCategory,
                code,
                cbsNodeId: (item as any).cbsNodeId ?? matchedCbs?.id,
                cbsNode: matchedCbs,
                itemType: resolvedType,
              },
              resolvedType,
            ),
          }
        : getMultipliers(
            code,
            resolvedType,
            item.independentCoefficient ?? matchedEst?.independentCoefficient ?? 1,
            {
              priceListId: resolvedPlId,
              isUnbudgetedBasePriceListItem: Boolean(item.isBasePriceListClauseItem),
            },
          );
      const mult = multObj?.total || 1;

      const diffQty = Number((effQty - origQty).toFixed(4));
      const diffPct =
        origQty > 0
          ? ((effQty - origQty) / origQty) * 100
          : effQty > 0
            ? 100
            : 0;

      const origRaw =
        isCBS && (item.originalAmount !== undefined || unitPrice === 0)
          ? Number(
              item.originalAmount ??
                (origQty * unitPrice || Number(matchedCbs?.budget || 0)),
            )
          : origQty * unitPrice;
      const contRaw =
        isCBS && (item.contractorAmount !== undefined || unitPrice === 0)
          ? Number(item.contractorAmount ?? (contQty * unitPrice || origRaw))
          : contQty * unitPrice;
      const consRaw =
        isCBS && (item.consultantAmount !== undefined || unitPrice === 0)
          ? Number(item.consultantAmount ?? (consQty * unitPrice || contRaw))
          : consQty * unitPrice;
      const empRaw =
        isCBS && (item.employerAmount !== undefined || unitPrice === 0)
          ? Number(item.employerAmount ?? (empQty * unitPrice || consRaw))
          : empQty * unitPrice;

      let effRaw = empRaw;
      if (perspective === 'CONTRACTOR') effRaw = contRaw;
      else if (perspective === 'CONSULTANT') effRaw = consRaw;
      else if (perspective === 'EMPLOYER') effRaw = empRaw;

      const origWithCoeff = origRaw * mult;
      const effWithCoeff = effRaw * mult;
      const diffRaw = effRaw - origRaw;
      const diffWithCoeff = effWithCoeff - origWithCoeff;

      const contWithCoeff = contRaw * mult;
      const consWithCoeff = consRaw * mult;
      const empWithCoeff = empRaw * mult;

      totalOrigRaw += origRaw;
      totalOrigWithCoeff += origWithCoeff;
      totalEffRaw += effRaw;
      totalEffWithCoeff += effWithCoeff;

      contractorTotalWithCoeff += contWithCoeff;
      consultantTotalWithCoeff += consWithCoeff;
      employerTotalWithCoeff += empWithCoeff;

      const isBasePriceListClauseItem = Boolean(item.isBasePriceListClauseItem);
      const priceAnalysisRef = String(
        item.priceAnalysisRef || (matchedEst as any)?.priceAnalysisRef || '',
      ).trim() || undefined;

      const isModified =
        Math.abs(diffQty) > 0.0001 ||
        Math.abs(diffWithCoeff) > 1 ||
        (origQty === 0 && effQty > 0);
      const isNewOrStarred =
        !isBasePriceListClauseItem &&
        (resolvedType === 'STARRED' ||
          resolvedType === 'INVOICE' ||
          (origQty === 0 && origRaw === 0 && (effQty > 0 || effRaw > 0)));

      if (isModified) {
        modifiedCount += 1;
        if (diffWithCoeff > 1 || (Math.abs(diffWithCoeff) <= 1 && diffQty > 0.0001)) {
          increasedCount += 1;
          if (diffWithCoeff > 0) totalAdditionsWithCoeff += diffWithCoeff;
        } else if (diffWithCoeff < -1 || (Math.abs(diffWithCoeff) <= 1 && diffQty < -0.0001)) {
          decreasedCount += 1;
          if (diffWithCoeff < 0) totalReductionsWithCoeff += Math.abs(diffWithCoeff);
        }
      }

      if (isNewOrStarred && effWithCoeff > 0) {
        starredCount += 1;
        starredNewWithCoeff += diffWithCoeff > 0 ? diffWithCoeff : effWithCoeff;
      }
      if (
        !isCBS &&
        !isBasePriceListClauseItem &&
        (resolvedType === 'STARRED' || resolvedType === 'INVOICE') &&
        effQty > 0 &&
        !priceAnalysisRef
      ) {
        missingPriceAnalysisRefCount += 1;
      }

      const hasDiscrepancyBetweenParties =
        Math.abs(contQty - consQty) > 0.0001 ||
        Math.abs(consQty - empQty) > 0.0001 ||
        Math.abs(contQty - empQty) > 0.0001 ||
        Math.abs(contWithCoeff - consWithCoeff) > 1 ||
        Math.abs(consWithCoeff - empWithCoeff) > 1;
      if (hasDiscrepancyBetweenParties) discrepancyCount += 1;

      const chCode = isCBS
        ? cleanItemCode(code).split(/[.\-/]/)[0]?.padStart(2, '0') || '01'
        : normalizeChapterCode(extractChapterFromRowCode?.(code) || code);

      const matchedPlObj = project?.priceLists?.find((pl) => pl.id === resolvedPlId);
      const chTitle = isCBS
        ? cbsRootTitleByPrefix.get(chCode) ||
          cbsRootTitleByPrefix.get(cleanItemCode(code).split(/[.\-/]/)[0] || chCode) ||
          `سرفصل ${chCode}`
        : getDisciplineChapterTitle(chCode, matchedPlObj, priceListTitle, [
            item.description || matchedEst?.description || plInfo?.description || '',
          ]);

      const origWeightPct = Number(
        item.originalWeightFactor ?? matchedCbs?.weightPercent ?? 0,
      );
      const contWeightPct = Number(
        item.contractorWeightFactor ?? item.weightFactor ?? origWeightPct,
      );
      const consWeightPct = Number(item.consultantWeightFactor ?? contWeightPct);
      const empWeightPct = Number(item.employerWeightFactor ?? consWeightPct);
      let effWeightPct = empWeightPct;
      if (perspective === 'CONTRACTOR') effWeightPct = contWeightPct;
      else if (perspective === 'CONSULTANT') effWeightPct = consWeightPct;
      else if (perspective === 'EMPLOYER') effWeightPct = empWeightPct;

      return {
        rawItem: item,
        code,
        description:
          item.description ||
          matchedEst?.description ||
          matchedCbs?.title ||
          matchedCbs?.name ||
          plInfo?.description ||
          '---',
        unit:
          item.unit || matchedEst?.unit || matchedCbs?.unit || plInfo?.unit || '-',
        priceListId: resolvedPlId,
        priceListTitle,
        chapterCode: chCode,
        chapterTitle: chTitle,
        resolvedType,
        typeLabel: isCBS
          ? origQty === 0 && origRaw === 0
            ? 'ردیف جدید'
            : 'ردیف پیمان'
          : isBasePriceListClauseItem
            ? 'پایه فهرست‌بها (جدید)'
            : getItemTypeFormalLabel(resolvedType),
        unitPrice,
        mult,
        origQty,
        contQty,
        consQty,
        empQty,
        effQty,
        diffQty,
        diffPct,
        origRaw,
        origWithCoeff,
        effRaw,
        effWithCoeff,
        diffRaw,
        diffWithCoeff,
        contWithCoeff,
        consWithCoeff,
        empWithCoeff,
        origWeightPct,
        effWeightPct,
        contWeightPct,
        consWeightPct,
        empWeightPct,
        hasDiscrepancyBetweenParties,
        isModified,
        isNewOrStarred,
        isNewRow: isExplicitNew || (!matchedEst && !matchedCbs && origQty === 0 && origRaw === 0),
        isBasePriceListClauseItem,
        priceAnalysisRef,
        costCategory: (item as any).costCategory ?? (matchedCbs as any)?.costCategory,
        isFeeExempt:
          (item as any).isFeeExempt !== undefined
            ? Boolean((item as any).isFeeExempt)
            : Boolean((matchedCbs as any)?.isFeeExempt),
        costPlusFeePercent:
          (item as any).costPlusFeePercent !== undefined
            ? Number((item as any).costPlusFeePercent)
            : (matchedCbs as any)?.costPlusFeePercent !== undefined
              ? Number((matchedCbs as any).costPlusFeePercent)
              : undefined,
        milestoneCondition: String((item as any).milestoneCondition ?? (matchedCbs as any)?.milestoneCondition ?? '').trim() || undefined,
        targetDate: String((item as any).targetDate ?? (matchedCbs as any)?.targetDate ?? '').trim() || undefined,
      };
    });

    // Ensure normalized weights summing to 100% for breakdown reports
    if (isCBS && enrichedItems.length > 0) {
      if (totalOrigWithCoeff > 0) {
        const sumOrigW = enrichedItems.reduce((s, it) => s + it.origWeightPct, 0);
        if (Math.abs(sumOrigW - 100) > 0.1) {
          enrichedItems.forEach((it) => {
            it.origWeightPct = Number(((it.origWithCoeff / totalOrigWithCoeff) * 100).toFixed(2));
          });
        }
      }
      if (totalEffWithCoeff > 0) {
        let running = 0;
        let maxIdx = 0;
        let maxAmt = -1;
        enrichedItems.forEach((it, idx) => {
          const amt = Math.max(0, it.effWithCoeff);
          it.effWeightPct = Number(((amt / totalEffWithCoeff) * 100).toFixed(2));
          running += it.effWeightPct;
          if (amt > maxAmt) {
            maxAmt = amt;
            maxIdx = idx;
          }
        });
        if (Math.abs(running - 100) > 0.001 && enrichedItems[maxIdx]) {
          enrichedItems[maxIdx].effWeightPct = Number(
            Math.max(0, enrichedItems[maxIdx].effWeightPct + (100 - running)).toFixed(2),
          );
        }
      }
    }

    const books = buildGroupedBooksAndChapters(enrichedItems);
    const chapters = books.flatMap((b) => b.chapters);

    const netDiffRaw = totalEffRaw - totalOrigRaw;
    const netDiffWithCoeff = totalEffWithCoeff - totalOrigWithCoeff;
    const contractorNetDiff = contractorTotalWithCoeff - totalOrigWithCoeff;
    const consultantNetDiff = consultantTotalWithCoeff - totalOrigWithCoeff;
    const employerNetDiff = employerTotalWithCoeff - totalOrigWithCoeff;

    const denom = initialBudget > 0 ? initialBudget : totalOrigWithCoeff || 1;
    const additionPctOfContract =
      denom > 0 ? (totalAdditionsWithCoeff / denom) * 100 : 0;
    const reductionPctOfContract =
      denom > 0 ? (totalReductionsWithCoeff / denom) * 100 : 0;
    const netPctOfContract = denom > 0 ? (netDiffWithCoeff / denom) * 100 : 0;
    const starredPctOfContract =
      denom > 0 ? (starredNewWithCoeff / denom) * 100 : 0;

    return {
      variation: vo,
      workflowLabel: wfMeta.label,
      isApproved: wfMeta.isApproved,
      isInReview: wfMeta.isInReview,
      isDraft: wfMeta.isDraft,
      totalOrigRaw,
      totalOrigWithCoeff,
      totalEffRaw,
      totalEffWithCoeff,
      totalAdditionsWithCoeff,
      totalReductionsWithCoeff,
      starredNewWithCoeff,
      netDiffRaw,
      netDiffWithCoeff,
      contractorNetDiff,
      consultantNetDiff,
      employerNetDiff,
      additionPctOfContract,
      reductionPctOfContract,
      netPctOfContract,
      starredPctOfContract,
      totalItemsCount: enrichedItems.length,
      modifiedCount,
      increasedCount,
      decreasedCount,
      starredCount,
      discrepancyCount,
      isOverAdd25: !isCostPlus && maxAllowedAddPct > 0 && additionPctOfContract > maxAllowedAddPct,
      isOverRed25: !isCostPlus && maxAllowedRedPct > 0 && reductionPctOfContract > maxAllowedRedPct,
      isOverAbs25: isCostPlus
        ? effectiveGmpCeiling > 0 &&
          vo.variationType !== 'CEILING_AMENDMENT' &&
          Math.round(totalEffWithCoeff) > effectiveGmpCeiling
        : maxAllowedAddPct > 0 &&
          (Math.abs(netPctOfContract) > maxAllowedAddPct ||
            additionPctOfContract > maxAllowedAddPct ||
            reductionPctOfContract > maxAllowedRedPct),
      isOverStarred10: !isCBS && starredPctOfContract > 10,
      missingPriceAnalysisRefCount,
      enrichedItems,
      books,
      chapters,
    };
  };

  // Compute all visible variations for SUMMARY_ALL
  const allComputedBreakdowns = visibleProjectVariations.map((vo) =>
    computeSingleBreakdown(vo, 'EFFECTIVE'),
  );

  // Apply SUMMARY_ALL filters (workflow filter + optional active page filters)
  const filteredBreakdowns = allComputedBreakdowns.filter((bd) => {
    if (config.allWorkflowFilter === 'APPROVED_ONLY' && !bd.isApproved) {
      return false;
    }
    if (
      config.allWorkflowFilter === 'IN_REVIEW_AND_APPROVED' &&
      !bd.isApproved &&
      !bd.isInReview
    ) {
      return false;
    }
    if (config.allScopeMode === 'ACTIVE_FILTERS') {
      if (activeFilters.varStatusFilter === 'APPROVED' && !bd.isApproved) {
        return false;
      }
      if (activeFilters.varStatusFilter === 'IN_REVIEW' && !bd.isInReview) {
        return false;
      }
      if (activeFilters.varStatusFilter === 'DRAFT' && !bd.isDraft) {
        return false;
      }
      if (
        activeFilters.varEffectFilter === 'INCREASE' &&
        bd.netDiffWithCoeff <= 0
      ) {
        return false;
      }
      if (
        activeFilters.varEffectFilter === 'DECREASE' &&
        bd.netDiffWithCoeff >= 0
      ) {
        return false;
      }
      if (
        activeFilters.varEffectFilter === 'WITH_STARRED' &&
        bd.starredCount === 0
      ) {
        return false;
      }
      const q = (activeFilters.searchTerm || '').trim().toLowerCase();
      if (q) {
        const matchesMeta =
          String(bd.variation.number || '')
            .toLowerCase()
            .includes(q) ||
          String(bd.variation.description || '')
            .toLowerCase()
            .includes(q) ||
          bd.enrichedItems.some(
            (it) =>
              it.code.toLowerCase().includes(q) ||
              it.description.toLowerCase().includes(q),
          );
        if (!matchesMeta) return false;
      }
    }
    return true;
  });

  let cumulativeAdditions = 0;
  let cumulativeReductions = 0;
  let cumulativeStarred = 0;
  let cumulativeNetDiff = 0;
  let approvedAdditions = 0;
  let approvedReductions = 0;
  let approvedStarred = 0;
  let approvedNetDiff = 0;
  let approvedCount = 0;
  let inReviewCount = 0;
  let draftCount = 0;
  let missingPriceAnalysisRefCount = 0;

  filteredBreakdowns.forEach((bd) => {
    cumulativeAdditions += bd.totalAdditionsWithCoeff;
    cumulativeReductions += bd.totalReductionsWithCoeff;
    cumulativeStarred += bd.starredNewWithCoeff;
    cumulativeNetDiff += bd.netDiffWithCoeff;
    missingPriceAnalysisRefCount += bd.missingPriceAnalysisRefCount;
    if (bd.isApproved) {
      approvedCount += 1;
      approvedAdditions += bd.totalAdditionsWithCoeff;
      approvedReductions += bd.totalReductionsWithCoeff;
      approvedStarred += bd.starredNewWithCoeff;
      approvedNetDiff += bd.netDiffWithCoeff;
    } else if (bd.isInReview) {
      inReviewCount += 1;
    } else {
      draftCount += 1;
    }
  });

  const budgetDenom = initialBudget > 0 ? initialBudget : 1;
  const cumulativeAdditionPct = (cumulativeAdditions / budgetDenom) * 100;
  const cumulativeReductionPct = (cumulativeReductions / budgetDenom) * 100;
  const cumulativeStarredPct = (cumulativeStarred / budgetDenom) * 100;
  const cumulativeNetPct = (cumulativeNetDiff / budgetDenom) * 100;
  const approvedStarredPct = (approvedStarred / budgetDenom) * 100;
  const revisedContractBudget = initialBudget + cumulativeNetDiff;
  const approvedRevisedBudget = initialBudget + approvedNetDiff;

  // Target Variation for single-document modes
  const resolvedTarget =
    (targetVariation &&
      visibleProjectVariations.find((v) => v.id === targetVariation.id)) ||
    targetVariation ||
    visibleProjectVariations[visibleProjectVariations.length - 1] ||
    null;

  const targetBreakdown = resolvedTarget
    ? computeSingleBreakdown(resolvedTarget, config.perspective)
    : null;

  const filteredItems = (targetBreakdown?.enrichedItems || []).filter((item) => {
    if (config.itemsEffectFilter === 'MODIFIED_ONLY') return item.isModified;
    if (config.itemsEffectFilter === 'INCREASE_ONLY')
      return item.diffQty > 0.0001;
    if (config.itemsEffectFilter === 'DECREASE_ONLY')
      return item.diffQty < -0.0001;
    if (config.itemsEffectFilter === 'STARRED_AND_NEW')
      return item.isNewOrStarred;
    return true;
  });

  const filteredBooks = buildGroupedBooksAndChapters(filteredItems);
  const auditRows = (targetBreakdown?.enrichedItems || []).filter((item) =>
    config.itemsEffectFilter === 'MODIFIED_ONLY'
      ? item.isModified || item.hasDiscrepancyBetweenParties
      : config.itemsEffectFilter === 'INCREASE_ONLY'
        ? item.diffQty > 0.0001
        : config.itemsEffectFilter === 'DECREASE_ONLY'
          ? item.diffQty < -0.0001
          : config.itemsEffectFilter === 'STARRED_AND_NEW'
            ? item.isNewOrStarred
            : true,
  );

  // Build Clause C (بند ج ماده ۲۹) Starred / Invoice / New Price Schedule rows
  const clauseCSourceBreakdowns =
    config.clauseCScope === 'SINGLE_VO' && targetBreakdown
      ? [targetBreakdown]
      : filteredBreakdowns;
  const clauseCRows: ClauseCReportRow[] = [];
  clauseCSourceBreakdowns.forEach((bd) => {
    bd.enrichedItems.forEach((it) => {
      if (!it.isNewOrStarred || it.effWithCoeff <= 0) return;
      const contrib = it.diffWithCoeff > 0 ? it.diffWithCoeff : it.effWithCoeff;
      clauseCRows.push({
        ...it,
        variationId: bd.variation.id,
        variationNumber: bd.variation.number || '---',
        variationDate: bd.variation.date || '---',
        variationStatusLabel: bd.workflowLabel,
        isApproved: bd.isApproved,
        pctOfInitialContract: (contrib / budgetDenom) * 100,
      });
    });
  });

  const signatoryRecords =
    config.kind === 'SUMMARY_ALL' ||
    (config.kind === 'CLAUSE_C_NEW_PRICES' && config.clauseCScope !== 'SINGLE_VO')
      ? filteredBreakdowns.map((b) => b.variation)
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
    isLumpSum,
    isCostPlus,
    effectiveGmpCeiling,
    lumpSumVariationCoeff,
    initialBudget,
    revisedContractBudget,
    approvedRevisedBudget,
    cumulativeAdditions,
    cumulativeReductions,
    cumulativeStarred,
    cumulativeStarredPct,
    cumulativeNetDiff,
    cumulativeAdditionPct,
    cumulativeReductionPct,
    cumulativeNetPct,
    approvedAdditions,
    approvedReductions,
    approvedStarred,
    approvedStarredPct,
    approvedNetDiff,
    approvedCount,
    inReviewCount,
    draftCount,
    missingPriceAnalysisRefCount,
    isCumulativeOverAdd25: !isCostPlus && maxAllowedAddPct > 0 && cumulativeAdditionPct > maxAllowedAddPct,
    isCumulativeOverRed25: !isCostPlus && maxAllowedRedPct > 0 && cumulativeReductionPct > maxAllowedRedPct,
    isCumulativeOverStarred10: !isCBS && cumulativeStarredPct > 10,
    maxAllowedAddPct,
    maxAllowedRedPct,
    contractTypeLabel,
    allBreakdowns: filteredBreakdowns,
    targetVariation: resolvedTarget,
    targetBreakdown,
    filteredItems,
    filteredBooks,
    auditRows,
    clauseCRows,
    signatories,
  };
};

function buildGroupedBooksAndChapters(
  items: ComputedVariationEnrichedItem[],
): ComputedVariationBook[] {
  const bookMap = new Map<
    string,
    {
      priceListId: string;
      priceListTitle: string;
      chaptersMap: Map<string, ComputedVariationChapter>;
      origWithCoeff: number;
      effWithCoeff: number;
      additionsWithCoeff: number;
      reductionsWithCoeff: number;
      netDiffWithCoeff: number;
    }
  >();

  items.forEach((item) => {
    let book = bookMap.get(item.priceListId);
    if (!book) {
      book = {
        priceListId: item.priceListId,
        priceListTitle: item.priceListTitle,
        chaptersMap: new Map(),
        origWithCoeff: 0,
        effWithCoeff: 0,
        additionsWithCoeff: 0,
        reductionsWithCoeff: 0,
        netDiffWithCoeff: 0,
      };
      bookMap.set(item.priceListId, book);
    }

    book.origWithCoeff += item.origWithCoeff;
    book.effWithCoeff += item.effWithCoeff;
    if (item.diffWithCoeff > 0) book.additionsWithCoeff += item.diffWithCoeff;
    if (item.diffWithCoeff < 0)
      book.reductionsWithCoeff += Math.abs(item.diffWithCoeff);
    book.netDiffWithCoeff += item.diffWithCoeff;

    let ch = book.chaptersMap.get(item.chapterCode);
    if (!ch) {
      ch = {
        chapterCode: item.chapterCode,
        chapterTitle: item.chapterTitle,
        priceListId: item.priceListId,
        priceListTitle: item.priceListTitle,
        origWithCoeff: 0,
        effWithCoeff: 0,
        additionsWithCoeff: 0,
        reductionsWithCoeff: 0,
        netDiffWithCoeff: 0,
        origWeightPct: 0,
        effWeightPct: 0,
        deviationPct: 0,
        totalCount: 0,
        modifiedCount: 0,
        items: [],
      };
      book.chaptersMap.set(item.chapterCode, ch);
    }

    ch.origWithCoeff += item.origWithCoeff;
    ch.effWithCoeff += item.effWithCoeff;
    ch.origWeightPct = Number((ch.origWeightPct + (item.origWeightPct || 0)).toFixed(2));
    ch.effWeightPct = Number((ch.effWeightPct + (item.effWeightPct || 0)).toFixed(2));
    if (item.diffWithCoeff > 0) ch.additionsWithCoeff += item.diffWithCoeff;
    if (item.diffWithCoeff < 0)
      ch.reductionsWithCoeff += Math.abs(item.diffWithCoeff);
    ch.netDiffWithCoeff += item.diffWithCoeff;
    ch.totalCount += 1;
    if (item.isModified) ch.modifiedCount += 1;
    ch.items.push(item);
  });

  return Array.from(bookMap.values()).map((book) => {
    const chapters = Array.from(book.chaptersMap.values())
      .sort((a, b) => a.chapterCode.localeCompare(b.chapterCode))
      .map((ch) => ({
        ...ch,
        deviationPct:
          ch.origWithCoeff > 0
            ? (ch.netDiffWithCoeff / ch.origWithCoeff) * 100
            : ch.netDiffWithCoeff > 0
              ? 100
              : 0,
      }));
    return {
      priceListId: book.priceListId,
      priceListTitle: book.priceListTitle,
      disciplineLabel: book.priceListTitle,
      origWithCoeff: book.origWithCoeff,
      effWithCoeff: book.effWithCoeff,
      additionsWithCoeff: book.additionsWithCoeff,
      reductionsWithCoeff: book.reductionsWithCoeff,
      netDiffWithCoeff: book.netDiffWithCoeff,
      deviationPct:
        book.origWithCoeff > 0
          ? (book.netDiffWithCoeff / book.origWithCoeff) * 100
          : book.netDiffWithCoeff > 0
            ? 100
            : 0,
      chapters,
    };
  });
}

// =====================================================================
// HTML & Print Builder (Shared Official Monochrome-Friendly Styles)
// =====================================================================

const VARIATION_CUSTOM_CSS = `
  <style>
    .var-section-title {
      font-size: 10px;
      font-weight: 800;
      color: #0f172a;
      border-bottom: 1.3px solid #0f172a;
      padding-bottom: 2px;
      margin: 5px 0 3px 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .var-kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 4px;
      margin: 3px 0 4px 0;
    }
    .var-kpi-card {
      border: 1px solid #cbd5e1;
      border-radius: 3px;
      padding: 4px 6px;
      background: #f8fafc;
    }
    .var-kpi-lbl {
      font-size: 7.8px;
      font-weight: 700;
      color: #475569;
      margin-bottom: 1px;
    }
    .var-kpi-val {
      font-size: 10.2px;
      font-weight: 800;
      color: #0f172a;
      font-variant-numeric: tabular-nums;
    }
    .var-kpi-sub {
      font-size: 7.4px;
      color: #64748b;
      margin-top: 1px;
      font-variant-numeric: tabular-nums;
    }
    .art29-strip {
      border: 1px solid #334155;
      border-radius: 3px;
      padding: 4px 7px;
      margin: 3px 0 4px 0;
      background: #ffffff;
    }
    .art29-strip-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 8.8px;
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 3px;
      padding-bottom: 2px;
      border-bottom: 1px dashed #cbd5e1;
    }
    .art29-badge {
      font-size: 7.8px;
      font-weight: 800;
      padding: 1px 5px;
      border: 1px solid #334155;
      border-radius: 3px;
      background: #f8fafc;
      color: #0f172a;
    }
    .art29-badge-warn {
      border-color: #991b1b;
      color: #991b1b;
      background: #fef2f2;
    }
    .art29-bars-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
    .art29-bar-label {
      display: flex;
      justify-content: space-between;
      font-size: 7.8px;
      font-weight: 700;
      color: #334155;
      margin-bottom: 2px;
    }
    .art29-track {
      height: 5px;
      border: 1px solid #64748b;
      background: #f1f5f9;
      border-radius: 2px;
      overflow: hidden;
    }
    .art29-fill-add {
      height: 100%;
      background: #0f172a;
    }
    .art29-fill-red {
      height: 100%;
      background: #64748b;
    }
    .var-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 2px;
      font-size: 8.1px;
      page-break-inside: auto;
    }
    .var-table thead {
      display: table-header-group;
    }
    .var-table tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .var-table th {
      background: #e2e8f0;
      color: #0f172a;
      font-weight: 800;
      border: 1px solid #334155;
      padding: 2.5px 3.5px;
      text-align: center;
      line-height: 1.22;
    }
    .var-table td {
      border: 1px solid #64748b;
      padding: 2.5px 3.5px;
      color: #0f172a;
      vertical-align: middle;
      line-height: 1.25;
      font-variant-numeric: tabular-nums;
    }
    .var-table tbody tr:nth-child(even) td {
      background: #f8fafc;
    }
    .var-table tfoot td {
      background: #f1f5f9;
      border: 1.3px solid #0f172a;
      font-weight: 800;
      padding: 3.5px 4px;
      color: #0f172a;
    }
    .var-chapter-row td {
      background: #f1f5f9 !important;
      font-weight: 800;
      color: #0f172a;
      border-top: 1.3px solid #334155;
      border-bottom: 1px solid #334155;
    }
    .var-subtotal-row td {
      background: #f8fafc !important;
      font-weight: 700;
      border-top: 1px solid #334155;
      border-bottom: 1.3px solid #334155;
    }
    .var-book-header {
      margin-top: 5px;
      padding: 3px 7px;
      border: 1.3px solid #0f172a;
      background: #f1f5f9;
      font-size: 9px;
      font-weight: 800;
      color: #0f172a;
      display: flex;
      justify-content: space-between;
      align-items: center;
      page-break-after: avoid;
    }
    .var-words-box {
      margin-top: 3px;
      border: 1px solid #334155;
      border-radius: 3px;
      padding: 3.5px 7px;
      background: #f8fafc;
      font-size: 8.3px;
      line-height: 1.4;
      color: #0f172a;
    }
    .var-meta-banner {
      border: 1px solid #334155;
      background: #f8fafc;
      padding: 3.5px 7px;
      border-radius: 3px;
      margin: 3px 0;
      font-size: 8.3px;
      line-height: 1.38;
    }
    .num-cell {
      text-align: center;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .pos-val {
      color: #065f46;
      font-weight: 700;
    }
    .neg-val {
      color: #991b1b;
      font-weight: 700;
    }
    .code-cell {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      direction: ltr;
      text-align: center;
      font-weight: 700;
      font-size: 7.8px;
    }
    .desc-cell {
      text-align: center !important;
      vertical-align: middle !important;
    }
    .tag-pill {
      display: inline-block;
      border: 1px solid #475569;
      border-radius: 3px;
      padding: 1px 4px;
      font-size: 7.5px;
      font-weight: 700;
      background: #ffffff;
    }
    .tag-starred {
      border-color: #92400e;
      color: #92400e;
      background: #fffbeb;
    }
    .tag-invoice {
      border-color: #1e40af;
      color: #1e3a8a;
      background: #eff6ff;
    }
    .tag-diff {
      border-color: #991b1b;
      color: #991b1b;
      background: #fef2f2;
    }
    .tag-ref {
      display: inline-block;
      margin-top: 2px;
      padding: 0.5px 4px;
      border: 1px dashed #64748b;
      border-radius: 2px;
      font-size: 6.8px;
      font-weight: 700;
      color: #334155;
      background: #f8fafc;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      direction: ltr;
    }
    .tag-ref-missing {
      border-color: #b45309;
      color: #92400e;
      background: #fffbeb;
    }
    .art29-bars-grid-3 {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 6px;
    }
    .art29-fill-starred {
      height: 100%;
      background: #b45309;
    }
    .art29-fill-breach {
      height: 100%;
      background: #991b1b;
    }
    .var-audit-notice {
      margin: 3px 0 4px 0;
      padding: 3.5px 7px;
      border: 1px solid #b45309;
      background: #fffbeb;
      border-radius: 3px;
      font-size: 7.9px;
      font-weight: 700;
      color: #92400e;
    }
  </style>
`;

const renderArticle29ControlStrip = (
  title: string,
  initialBudget: number,
  additions: number,
  reductions: number,
  netDiff: number,
  currency: string,
  maxAddPct: number = 25,
  maxRedPct: number = 25,
  options?: {
    starredAmount?: number;
    isCBS?: boolean;
    isLumpSum?: boolean;
    isCostPlus?: boolean;
    effectiveGmpCeiling?: number;
    projectedTotalWithFee?: number;
    gmpCeilingDelta?: number;
    isCeilingAmendment?: boolean;
    lumpSumVariationCoeff?: number;
    starredCapPct?: number;
  },
): string => {
  if (options?.isCostPlus) {
    const effGmp = Math.max(0, Number(options.effectiveGmpCeiling || 0));
    const projectedTotal = Math.max(
      0,
      Number(options.projectedTotalWithFee ?? initialBudget + netDiff),
    );
    const gmpDelta = Number(options.gmpCeilingDelta || 0);
    const nextGmp = options.isCeilingAmendment ? Math.max(0, effGmp + gmpDelta) : effGmp;
    const utilPct = nextGmp > 0 ? (projectedTotal / nextGmp) * 100 : 0;
    const isOverGmp = !options.isCeilingAmendment && effGmp > 0 && projectedTotal > effGmp + 1;
    const badgeText = options.isCeilingAmendment
      ? `الحاقیه اصلاح سقف تضمین‌شده GMP (${formatSignedCurrency(gmpDelta)} ${escapeHtml(currency)})`
      : effGmp > 0
        ? isOverGmp
          ? 'هشدار عبور تعهدات از سقف تضمین‌شده (GMP)'
          : 'منطبق با سقف تضمین‌شده (GMP)'
        : 'قرارداد مدیریت پیمان (بدون سقف GMP ثابت)';
    return `
      <div class="art29-strip">
        <div class="art29-strip-header">
          <span>${escapeHtml(title)} (کنترل سقف تضمین‌شده مدیریت پیمان — GMP)</span>
          <span class="art29-badge ${isOverGmp ? 'art29-badge-warn' : ''}">
            ${badgeText}
          </span>
        </div>
        <div class="art29-bars-grid">
          <div>
            <div class="art29-bar-label">
              <span>سقف تضمین‌شده GMP ${options.isCeilingAmendment ? '(پس از الحاقیه)' : '(مصوب فعلی)'}</span>
              <span>${nextGmp > 0 ? `${formatFaCurrency(nextGmp)} ${escapeHtml(currency)}` : 'نامحدود (فاقد GMP)'}</span>
            </div>
            <div class="art29-track">
              <div class="${isOverGmp ? 'art29-fill-breach' : 'art29-fill-add'}" style="width: ${Math.min(100, Math.max(0, utilPct)).toFixed(1)}%;"></div>
            </div>
          </div>
          <div>
            <div class="art29-bar-label">
              <span>جمع تعهدات پیش‌بینی‌شده (هزینه مستقیم + حق‌الزحمه)</span>
              <span>${formatFaCurrency(projectedTotal)} ${escapeHtml(currency)}${nextGmp > 0 ? ` (${formatFaNumber(utilPct, 1)}٪ از GMP)` : ''}</span>
            </div>
            <div class="art29-track">
              <div class="${netDiff < 0 ? 'art29-fill-red' : 'art29-fill-add'}" style="width: ${Math.min(100, Math.max(0, utilPct)).toFixed(1)}%;"></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  const denom = initialBudget > 0 ? initialBudget : 1;
  const addPct = (additions / denom) * 100;
  const redPct = (reductions / denom) * 100;
  const netPct = (netDiff / denom) * 100;
  const addCap = maxAddPct > 0 ? maxAddPct : 25;
  const redCap = maxRedPct > 0 ? maxRedPct : 25;
  const showClauseC = !options?.isCBS && options?.starredAmount !== undefined;
  const starredAmount = Math.max(0, Number(options?.starredAmount || 0));
  const starredCap = options?.starredCapPct && options.starredCapPct > 0 ? options.starredCapPct : 10;
  const starredPct = (starredAmount / denom) * 100;
  const isStarredOver = showClauseC && starredPct > starredCap;
  const isAddRedOver =
    !options?.isCeilingAmendment &&
    (addPct > addCap || redPct > redCap || netPct > addCap || netPct < -redCap);
  const isOver = isAddRedOver || isStarredOver;

  const addBarWidth = Math.min(100, (addPct / addCap) * 100);
  const redBarWidth = Math.min(100, (redPct / redCap) * 100);
  const starredBarWidth = Math.min(100, (starredPct / starredCap) * 100);

  const badgeText = options?.isCeilingAmendment
    ? 'الحاقیه اصلاح سقف قرارداد'
    : isAddRedOver && isStarredOver
      ? `هشدار عبور از سقف ±${formatFaNumber(addCap)}٪ و سقف ${formatFaNumber(starredCap)}٪ بند ج ماده ۲۹`
      : isStarredOver
        ? `هشدار عبور اقلام جدید از سقف ${formatFaNumber(starredCap)}٪ بند ج ماده ۲۹`
        : isAddRedOver
          ? 'هشدار عبور از سقف مجاز پیمان'
          : 'در محدوده مجاز پیمان';
  const lumpCoeffNote =
    options?.isLumpSum &&
    options.lumpSumVariationCoeff &&
    Math.abs(options.lumpSumVariationCoeff - 1) > 0.0001
      ? ` · ضریب تغییرات سرجمع: ${formatFaNumber(options.lumpSumVariationCoeff, 3)}`
      : '';

  return `
    <div class="art29-strip">
      <div class="art29-strip-header">
        <span>${escapeHtml(title)} (سقف قراردادی +${formatFaNumber(addCap)}٪ / −${formatFaNumber(redCap)}٪${showClauseC ? ` · بند ج ${formatFaNumber(starredCap)}٪` : ''}${lumpCoeffNote})</span>
        <span class="art29-badge ${isOver ? 'art29-badge-warn' : ''}">
          ${badgeText}
        </span>
      </div>
      <div class="${showClauseC ? 'art29-bars-grid-3' : 'art29-bars-grid'}">
        <div>
          <div class="art29-bar-label">
            <span>تجمع اضافه‌کارها (+${formatFaNumber(addCap)}٪ مجاز)</span>
            <span>${formatFaNumber(addPct, 2)}٪ (${formatFaCurrency(additions)} ${escapeHtml(currency)})</span>
          </div>
          <div class="art29-track">
            <div class="${addPct > addCap ? 'art29-fill-breach' : 'art29-fill-add'}" style="width: ${addBarWidth.toFixed(1)}%;"></div>
          </div>
        </div>
        <div>
          <div class="art29-bar-label">
            <span>تجمع کسرکارها (−${formatFaNumber(redCap)}٪ مجاز)</span>
            <span>${formatFaNumber(redPct, 2)}٪ (${formatFaCurrency(reductions)} ${escapeHtml(currency)})</span>
          </div>
          <div class="art29-track">
            <div class="${redPct > redCap ? 'art29-fill-breach' : 'art29-fill-red'}" style="width: ${redBarWidth.toFixed(1)}%;"></div>
          </div>
        </div>
        ${
          showClauseC
            ? `
        <div>
          <div class="art29-bar-label">
            <span>اقلام جدید/ستاره‌دار (سقف ${formatFaNumber(starredCap)}٪ بند ج)</span>
            <span>${formatFaNumber(starredPct, 2)}٪ (${formatFaCurrency(starredAmount)} ${escapeHtml(currency)})</span>
          </div>
          <div class="art29-track">
            <div class="${isStarredOver ? 'art29-fill-breach' : 'art29-fill-starred'}" style="width: ${starredBarWidth.toFixed(1)}%;"></div>
          </div>
        </div>
        `
            : ''
        }
      </div>
    </div>
  `;
};

const renderSummaryAllHtml = (
  project: Project | undefined,
  ws: ComputedVariationWorkspace,
  config: VariationsReportConfig,
): string => {
  const currency = project?.currency || 'ریال';
  const bds = ws.allBreakdowns;

  const kpiCards = `
    <div class="var-kpi-grid">
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">مبلغ اولیه پیمان (${escapeHtml(currency)})</div>
        <div class="var-kpi-val">${formatFaCurrency(ws.initialBudget)}</div>
        <div class="var-kpi-sub">تعداد دستورکار در گزارش: ${formatFaNumber(bds.length)} فقره</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">جمع کل اضافه‌کارها (+)</div>
        <div class="var-kpi-val pos-val">+${formatFaCurrency(ws.cumulativeAdditions)}</div>
        <div class="var-kpi-sub">${formatFaNumber(ws.cumulativeAdditionPct, 2)}٪ نسبت به مبلغ پیمان</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">جمع کل کسرکارها (−)</div>
        <div class="var-kpi-val neg-val">(${formatFaCurrency(ws.cumulativeReductions)}-)</div>
        <div class="var-kpi-sub">${formatFaNumber(ws.cumulativeReductionPct, 2)}٪ نسبت به مبلغ پیمان</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">مبلغ اصلاح‌شده پیمان (تعدیل‌نشده)</div>
        <div class="var-kpi-val">${formatFaCurrency(ws.approvedRevisedBudget)}</div>
        <div class="var-kpi-sub">مصوب قطعی (${ws.approvedCount.toLocaleString('fa-IR')} فقره)${Math.abs(ws.revisedContractBudget - ws.approvedRevisedBudget) > 1 ? ` · با احتساب در جریان: ${formatFaCurrency(ws.revisedContractBudget)}` : ` · خالص: ${formatSignedPct(ws.cumulativeNetPct)}`}</div>
      </div>
    </div>
  `;

  const art29Html = config.includeArticle29Box
    ? renderArticle29ControlStrip(
        ws.isCostPlus ? 'کنترل تجمعی سقف تضمین‌شده (GMP) قرارداد' : 'کنترل تجمعی سقف تغییرات پیمان',
        ws.initialBudget,
        ws.cumulativeAdditions,
        ws.cumulativeReductions,
        ws.cumulativeNetDiff,
        currency,
        ws.maxAllowedAddPct,
        ws.maxAllowedRedPct,
        {
          starredAmount: ws.cumulativeStarred,
          isCBS: ws.isCBS,
          isLumpSum: ws.isLumpSum,
          isCostPlus: ws.isCostPlus,
          effectiveGmpCeiling: ws.effectiveGmpCeiling,
          projectedTotalWithFee: ws.revisedContractBudget,
          lumpSumVariationCoeff: ws.lumpSumVariationCoeff,
          starredCapPct: 10,
        },
      )
    : '';

  const auditNoticeHtml =
    !ws.isCBS && ws.missingPriceAnalysisRefCount > 0
      ? `<div class="var-audit-notice">هشدار کنترل کیفی اسناد: تعداد ${ws.missingPriceAnalysisRefCount.toLocaleString('fa-IR')} ردیف ستاره‌دار / فاکتوری در دستورکارهای این گزارش فاقد «شماره صورتجلسه آنالیز بها» هستند.</div>`
      : '';

  const rowsHtml =
    bds.length === 0
      ? `<tr><td colspan="${config.includePartyComparisonColumns ? 12 : 10}" class="num-cell" style="padding: 16px;">هیچ دستورکاری مطابق با فیلترهای انتخاب‌شده یافت نشد.</td></tr>`
      : bds
          .map((bd, idx) => {
            const partyCols = config.includePartyComparisonColumns
              ? `
                <td class="num-cell">${formatSignedCurrency(bd.contractorNetDiff)}</td>
                <td class="num-cell">${formatSignedCurrency(bd.consultantNetDiff)}</td>
              `
              : '';
            return `
              <tr>
                <td class="num-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                <td class="code-cell">${escapeHtml(bd.variation.number || '---')}</td>
                <td class="num-cell">${escapeHtml(bd.variation.date || '---')}</td>
                <td class="desc-cell">${escapeHtml(bd.variation.description || '---')}</td>
                <td class="num-cell">${bd.modifiedCount.toLocaleString('fa-IR')} از ${bd.totalItemsCount.toLocaleString('fa-IR')}</td>
                <td class="num-cell pos-val">${bd.totalAdditionsWithCoeff > 0 ? `+${formatFaCurrency(bd.totalAdditionsWithCoeff)}` : '۰'}</td>
                <td class="num-cell neg-val">${bd.totalReductionsWithCoeff > 0 ? `(${formatFaCurrency(bd.totalReductionsWithCoeff)}-)` : '۰'}</td>
                <td class="num-cell">${bd.starredNewWithCoeff > 0 ? formatFaCurrency(bd.starredNewWithCoeff) : '۰'}</td>
                <td class="num-cell ${bd.netDiffWithCoeff >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(bd.netDiffWithCoeff)}</td>
                <td class="num-cell">${formatSignedPct(bd.netPctOfContract)}</td>
                ${partyCols}
                <td class="num-cell">${escapeHtml(bd.workflowLabel)}</td>
              </tr>
            `;
          })
          .join('');

  const partyHeaders = config.includePartyComparisonColumns
    ? `
      <th>خالص پیمانکار (${escapeHtml(currency)})</th>
      <th>خالص مشاور (${escapeHtml(currency)})</th>
    `
    : '';

  const totalContractor = bds.reduce((s, b) => s + b.contractorNetDiff, 0);
  const totalConsultant = bds.reduce((s, b) => s + b.consultantNetDiff, 0);

  return `
    ${VARIATION_CUSTOM_CSS}
    ${kpiCards}
    ${art29Html}
    ${auditNoticeHtml}
    <div class="var-section-title">
      <span>${ws.isCBS ? 'فهرست جامع ابلاغیه‌های تغییر مقادیر پیمان' : 'فهرست جامع دستورکارها و تراز تغییر مقادیر پروژه'}</span>
      <span>واحد مبالغ: ${escapeHtml(currency)}</span>
    </div>
    <table class="var-table">
      <thead>
        <tr>
          <th style="width:28px;">ردیف</th>
          <th style="width:62px;">شماره ابلاغ</th>
          <th style="width:68px;">تاریخ</th>
          <th>${ws.isCBS ? 'موضوع و شرح تغییر مقادیر' : 'موضوع و شرح دستورکار'}</th>
          <th style="width:60px;">اقلام متغیر</th>
          <th>${ws.isCBS ? 'جمع اضافات (+)' : 'اضافه‌کار با ضرایب'}</th>
          <th>${ws.isCBS ? 'جمع کاهش‌ها (−)' : 'کسرکار با ضرایب'}</th>
          <th>${ws.isCBS ? 'ردیف‌های جدید' : 'ستاره‌دار / فاکتوری (بند ج)'}</th>
          <th>خالص تغییرات (±)</th>
          <th style="width:55px;">درصد پیمان</th>
          ${partyHeaders}
          <th style="width:92px;">وضعیت گردش کار</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="5" class="desc-cell">جمع کل ${ws.isCBS ? 'ابلاغیه‌های تغییر مقادیر' : 'دستورکارهای'} درج‌شده (${bds.length.toLocaleString('fa-IR')} فقره · مصوب: ${ws.approvedCount.toLocaleString('fa-IR')} فقره)</td>
          <td class="num-cell pos-val">+${formatFaCurrency(ws.cumulativeAdditions)}</td>
          <td class="num-cell neg-val">(${formatFaCurrency(ws.cumulativeReductions)}-)</td>
          <td class="num-cell ${ws.isCumulativeOverStarred10 ? 'neg-val' : ''}">${formatFaCurrency(ws.cumulativeStarred)}${!ws.isCBS ? ` (${formatFaNumber(ws.cumulativeStarredPct, 1)}٪)` : ''}</td>
          <td class="num-cell ${ws.cumulativeNetDiff >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(ws.cumulativeNetDiff)}</td>
          <td class="num-cell">${formatSignedPct(ws.cumulativeNetPct)}</td>
          ${
            config.includePartyComparisonColumns
              ? `<td class="num-cell">${formatSignedCurrency(totalContractor)}</td><td class="num-cell">${formatSignedCurrency(totalConsultant)}</td>`
              : ''
          }
          <td class="num-cell">${
            ws.isCostPlus
              ? ws.effectiveGmpCeiling > 0
                ? ws.revisedContractBudget > ws.effectiveGmpCeiling + 1
                  ? 'عبور از سقف GMP'
                  : 'در سقف GMP'
                : 'مدیریت پیمان'
              : ws.isCumulativeOverAdd25 || ws.isCumulativeOverRed25 || ws.isCumulativeOverStarred10
                ? ws.isCBS
                  ? 'خارج از سقف مجاز پیمان'
                  : 'خارج از سقف ماده ۲۹'
                : `مجاز (+${formatFaNumber(ws.maxAllowedAddPct)}٪/−${formatFaNumber(ws.maxAllowedRedPct)}٪)`
          }</td>
        </tr>
      </tfoot>
    </table>
    <div class="var-words-box">
      <div><strong>خالص تغییرات تجمعی پیمان به حروف:</strong> ${escapeHtml(numberToPersianWords(ws.cumulativeNetDiff, currency))}</div>
      <div><strong>مبلغ رسمی اصلاح‌شده پیمان (مصوب قطعی) به حروف:</strong> ${escapeHtml(numberToPersianWords(ws.approvedRevisedBudget, currency))}</div>
      ${Math.abs(ws.revisedContractBudget - ws.approvedRevisedBudget) > 1 ? `<div><strong>مبلغ پیش‌بینی‌شده (با احتساب دستورکارهای در جریان) به حروف:</strong> ${escapeHtml(numberToPersianWords(ws.revisedContractBudget, currency))}</div>` : ''}
    </div>
  `;
};

const renderSingleWorksheetHtml = (
  project: Project | undefined,
  ws: ComputedVariationWorkspace,
  config: VariationsReportConfig,
): string => {
  const currency = project?.currency || 'ریال';
  const bd = ws.targetBreakdown;
  if (!bd) {
    return `${VARIATION_CUSTOM_CSS}<div class="var-meta-banner">دستورکاری برای نمایش انتخاب نشده است.</div>`;
  }

  const showCbsWeights = ws.isCBS && config.includeCbsWeights;
  const vo = bd.variation;
  // In breakdown contracts we omit the Fehrest Baha 'ضریب' column
  const showCoeffCol = !ws.isCBS;
  const baseColsBeforeAmounts = (showCbsWeights ? 10 : 8) + (showCoeffCol ? 1 : 0);
  const colCount = baseColsBeforeAmounts + 3;
  const voTypeLabel =
    vo.variationType === 'CEILING_AMENDMENT' && ws.isCostPlus
      ? 'الحاقیه اصلاح سقف تضمین‌شده (GMP)'
      : vo.variationType
        ? VARIATION_TYPE_LABELS[vo.variationType]
        : '';
  const voEotDays = Math.round(
    Number(
      (vo as any).employerTimeImpactDays ??
        (vo as any).consultantTimeImpactDays ??
        (vo as any).timeImpactDays ??
        (vo as any).durationDifference ??
        0,
    ),
  );
  const voGmpDelta =
    ws.isCostPlus && vo.variationType === 'CEILING_AMENDMENT'
      ? Math.round(Number((vo as any).gmpCeilingDelta || 0))
      : 0;

  const metaBanner = `
    <div class="var-meta-banner">
      <strong>${ws.isCBS ? 'شماره تغییر مقادیر:' : 'شماره دستورکار / ابلاغیه:'}</strong> ${escapeHtml(vo.number || '---')} &nbsp;|&nbsp;
      <strong>تاریخ:</strong> ${escapeHtml(vo.date || '---')} &nbsp;|&nbsp;
      ${vo.directiveNumber ? `<strong>شماره نامه ابلاغی:</strong> ${escapeHtml(vo.directiveNumber)} &nbsp;|&nbsp;` : ''}
      ${voTypeLabel ? `<strong>نوع تغییر:</strong> ${escapeHtml(voTypeLabel)} &nbsp;|&nbsp;` : ''}
      ${voEotDays !== 0 ? `<strong>تاثیر زمانی (تمدید):</strong> ${voEotDays > 0 ? '+' : ''}${voEotDays.toLocaleString('fa-IR')} روز &nbsp;|&nbsp;` : ''}
      ${voGmpDelta !== 0 ? `<strong>تغییر سقف GMP:</strong> ${formatSignedCurrency(voGmpDelta)} ${escapeHtml(currency)} &nbsp;|&nbsp;` : ''}
      <strong>وضعیت:</strong> ${escapeHtml(bd.workflowLabel)} &nbsp;|&nbsp;
      <strong>مبنای محاسبه:</strong> ${escapeHtml(PERSPECTIVE_LABELS[config.perspective])}
      <br />
      <strong>موضوع تغییرات:</strong> ${escapeHtml(vo.description || '---')}
    </div>
  `;

  const art29Html = config.includeArticle29Box
    ? renderArticle29ControlStrip(
        ws.isCBS
          ? `تاثیر تغییر مقادیر شماره ${vo.number || '---'} بر سقف پیمان`
          : `تاثیر دستورکار شماره ${vo.number || '---'} بر سقف ماده ۲۹ پیمان`,
        ws.initialBudget,
        bd.totalAdditionsWithCoeff,
        bd.totalReductionsWithCoeff,
        bd.netDiffWithCoeff,
        currency,
        ws.maxAllowedAddPct,
        ws.maxAllowedRedPct,
        {
          starredAmount: bd.starredNewWithCoeff,
          isCBS: ws.isCBS,
          isLumpSum: ws.isLumpSum,
          isCostPlus: ws.isCostPlus,
          effectiveGmpCeiling: ws.effectiveGmpCeiling,
          projectedTotalWithFee: bd.totalEffWithCoeff,
          gmpCeilingDelta: voGmpDelta,
          isCeilingAmendment: vo.variationType === 'CEILING_AMENDMENT',
          lumpSumVariationCoeff: ws.lumpSumVariationCoeff,
          starredCapPct: 10,
        },
      )
    : '';

  const singleAuditNoticeHtml =
    !ws.isCBS && bd.missingPriceAnalysisRefCount > 0
      ? `<div class="var-audit-notice">تذکر مستندات قیمت جدید: تعداد ${bd.missingPriceAnalysisRefCount.toLocaleString('fa-IR')} ردیف ستاره‌دار/فاکتوری در این دستورکار فاقد «شماره صورتجلسه آنالیز بها» است.</div>`
      : '';

  const chapterSummarySection =
    config.includeChapterSummaryInWorksheet && ws.filteredBooks.length > 0
      ? `
        <div class="var-section-title">
          <span>جدول خلاصه تغییرات به تفکیک ${ws.isCBS ? 'سرفصل‌های ساختار مبنا' : 'دفترچه‌ها و فصول'}</span>
          <span>واحد مبالغ: ${escapeHtml(currency)}</span>
        </div>
        <table class="var-table">
          <thead>
            <tr>
              <th>ردیف</th>
              ${ws.isCBS ? '' : '<th>فهرست بها</th>'}
              <th>${ws.isCBS ? 'سرفصل ساختار مبنا' : 'فصل / بخش'}</th>
              <th>مبلغ اولیه برآورد</th>
              <th>${ws.isCBS ? 'اضافات (+)' : 'اضافه‌کار با ضرایب (+)'}</th>
              <th>${ws.isCBS ? 'کاهش‌ها (−)' : 'کسرکار با ضرایب (−)'}</th>
              <th>خالص تغییرات (±)</th>
              <th>مبلغ پس از تغییر</th>
              ${ws.isCBS ? '<th>وزن اولیه ← جدید</th>' : ''}
              <th>درصد تغییر</th>
            </tr>
          </thead>
          <tbody>
            ${ws.filteredBooks
              .flatMap((book) => book.chapters)
              .map(
                (ch, idx) => `
                  <tr>
                    <td class="num-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                    ${ws.isCBS ? '' : `<td class="desc-cell">${escapeHtml(ch.priceListTitle)}</td>`}
                    <td class="desc-cell">${ws.isCBS ? `${escapeHtml(ch.chapterCode)} — ${escapeHtml(ch.chapterTitle)}` : `فصل ${escapeHtml(ch.chapterCode)} — ${escapeHtml(ch.chapterTitle)}`}</td>
                    <td class="num-cell">${formatFaCurrency(ch.origWithCoeff)}</td>
                    <td class="num-cell pos-val">${ch.additionsWithCoeff > 0 ? `+${formatFaCurrency(ch.additionsWithCoeff)}` : '۰'}</td>
                    <td class="num-cell neg-val">${ch.reductionsWithCoeff > 0 ? `(${formatFaCurrency(ch.reductionsWithCoeff)}-)` : '۰'}</td>
                    <td class="num-cell ${ch.netDiffWithCoeff >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(ch.netDiffWithCoeff)}</td>
                    <td class="num-cell">${formatFaCurrency(ch.effWithCoeff)}</td>
                    ${ws.isCBS ? `<td class="num-cell">${formatFaNumber(ch.origWeightPct, 2)}٪ ← ${formatFaNumber(ch.effWeightPct, 2)}٪</td>` : ''}
                    <td class="num-cell">${formatSignedPct(ch.deviationPct)}</td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>
      `
      : '';

  const booksHtml =
    ws.filteredBooks.length === 0
      ? `<div class="var-meta-banner" style="text-align:center;">هیچ ردیفی مطابق فیلتر «${escapeHtml(getEffectFilterLabel(config.itemsEffectFilter, ws.isCBS))}» یافت نشد.</div>`
      : ws.filteredBooks
          .map((book) => {
            let rowCounter = 0;
            const chaptersRows = book.chapters
              .map((ch) => {
                const itemsRows = ch.items
                  .map((it) => {
                    rowCounter += 1;
                    const badgeClass =
                      it.resolvedType === 'STARRED'
                        ? 'tag-pill tag-starred'
                        : it.resolvedType === 'INVOICE'
                          ? 'tag-pill tag-invoice'
                          : 'tag-pill';
                    const weightCols = showCbsWeights
                      ? `
                        <td class="num-cell">${formatFaNumber(it.origWeightPct, 2)}٪</td>
                        <td class="num-cell">${formatFaNumber(it.effWeightPct, 2)}٪</td>
                      `
                      : '';
                    const priceRefHtml =
                      !ws.isCBS && (it.resolvedType === 'STARRED' || it.resolvedType === 'INVOICE')
                        ? it.priceAnalysisRef
                          ? `<div><span class="tag-ref">آنالیز: ${escapeHtml(it.priceAnalysisRef)}</span></div>`
                          : `<div><span class="tag-ref tag-ref-missing">فاقد مرجع آنالیز بها</span></div>`
                        : ws.isCostPlus && (it.isFeeExempt || it.costPlusFeePercent !== undefined)
                          ? `<div><span class="tag-ref">${
                              it.isFeeExempt
                                ? 'معاف از حق‌الزحمه مدیریت'
                                : `حق‌الزحمه مدیریت: ${formatFaNumber(Number(it.costPlusFeePercent || 0), 1)}٪`
                            }</span></div>`
                          : ws.isLumpSum && (it.milestoneCondition || it.targetDate)
                            ? `<div><span class="tag-ref">${escapeHtml(
                                [
                                  it.milestoneCondition ? `مایلستون: ${it.milestoneCondition}` : '',
                                  it.targetDate ? `تحویل: ${it.targetDate}` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · '),
                              )}</span></div>`
                            : '';
                    return `
                      <tr>
                        <td class="num-cell">${rowCounter.toLocaleString('fa-IR')}</td>
                        <td class="code-cell">${escapeHtml(it.code)}</td>
                        <td class="num-cell"><span class="${badgeClass}">${escapeHtml(it.typeLabel)}</span></td>
                        <td class="desc-cell">${escapeHtml(it.description)}${priceRefHtml}</td>
                        <td class="num-cell">${escapeHtml(it.unit)}</td>
                        <td class="num-cell">${formatFaNumber(it.origQty, 2)}</td>
                        <td class="num-cell">${formatFaNumber(it.effQty, 2)}</td>
                        <td class="num-cell ${it.diffQty > 0 ? 'pos-val' : it.diffQty < 0 ? 'neg-val' : ''}">${formatSignedNumber(it.diffQty, 2)}</td>
                        ${weightCols}
                        <td class="num-cell">${formatFaCurrency(it.unitPrice)}</td>
                        ${showCoeffCol ? `<td class="num-cell">${formatFaNumber(it.mult, 4)}</td>` : ''}
                        <td class="num-cell">${formatFaCurrency(it.origWithCoeff)}</td>
                        <td class="num-cell">${formatFaCurrency(it.effWithCoeff)}</td>
                        <td class="num-cell ${it.diffWithCoeff > 0 ? 'pos-val' : it.diffWithCoeff < 0 ? 'neg-val' : ''}">${formatSignedCurrency(it.diffWithCoeff)}</td>
                      </tr>
                    `;
                  })
                  .join('');

                return `
                  <tr class="var-chapter-row">
                    <td colspan="${colCount}" class="desc-cell">
                      ${ws.isCBS ? `سرفصل ${escapeHtml(ch.chapterCode)} — ${escapeHtml(ch.chapterTitle)}` : `فصل ${escapeHtml(ch.chapterCode)} — ${escapeHtml(ch.chapterTitle)}`} (${ch.items.length.toLocaleString('fa-IR')} ردیف)
                    </td>
                  </tr>
                  ${itemsRows}
                  <tr class="var-subtotal-row">
                    <td colspan="${baseColsBeforeAmounts}" class="desc-cell">جمع ${ws.isCBS ? 'سرفصل' : 'فصل'} ${escapeHtml(ch.chapterCode)} (${escapeHtml(ch.chapterTitle)}) ${showCbsWeights ? `— وزن: ${formatFaNumber(ch.origWeightPct, 2)}٪ ← ${formatFaNumber(ch.effWeightPct, 2)}٪` : ''}</td>
                    <td class="num-cell">${formatFaCurrency(ch.origWithCoeff)}</td>
                    <td class="num-cell">${formatFaCurrency(ch.effWithCoeff)}</td>
                    <td class="num-cell ${ch.netDiffWithCoeff >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(ch.netDiffWithCoeff)}</td>
                  </tr>
                `;
              })
              .join('');

            return `
              <div class="var-book-header">
                <span>${ws.isCBS ? 'جدول تفصیلی تغییر مقادیر و اوزان ساختار مبنا' : `دفترچه فهرست بها: ${escapeHtml(book.priceListTitle)}`}</span>
                <span>خالص تغییر این بخش: ${formatSignedCurrency(book.netDiffWithCoeff)} ${escapeHtml(currency)} (${formatSignedPct(book.deviationPct)})</span>
              </div>
              <table class="var-table">
                <thead>
                  <tr>
                    <th style="width:26px;">ردیف</th>
                    <th style="width:58px;">${ws.isCBS ? 'کد ساختار' : 'شماره ردیف'}</th>
                    <th style="width:52px;">نوع</th>
                    <th>${ws.isCBS ? 'شرح بسته کاری / فعالیت' : 'شرح ردیف'}</th>
                    <th style="width:40px;">واحد</th>
                    <th style="width:55px;">مقدار پیمان</th>
                    <th style="width:55px;">مقدار جدید</th>
                    <th style="width:55px;">تفاوت (Δ)</th>
                    ${showCbsWeights ? '<th style="width:48px;">وزن اولیه</th><th style="width:48px;">وزن جدید</th>' : ''}
                    <th style="width:68px;">بهای واحد</th>
                    ${showCoeffCol ? '<th style="width:48px;">ضریب</th>' : ''}
                    <th>${ws.isCBS ? 'مبلغ اولیه پیمان' : 'مبلغ پیمان با ضرایب'}</th>
                    <th>${ws.isCBS ? 'مبلغ جدید پیمان' : 'مبلغ جدید با ضرایب'}</th>
                    <th>مبلغ تغییر (±)</th>
                  </tr>
                </thead>
                <tbody>
                  ${chaptersRows}
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="${baseColsBeforeAmounts}" class="desc-cell">جمع کل ${escapeHtml(book.priceListTitle)} ${showCbsWeights ? `(جمع وزن جدید: ${formatFaNumber(ws.filteredItems.reduce((s, i) => s + i.effWeightPct, 0), 2)}٪)` : ''}</td>
                    <td class="num-cell">${formatFaCurrency(book.origWithCoeff)}</td>
                    <td class="num-cell">${formatFaCurrency(book.effWithCoeff)}</td>
                    <td class="num-cell ${book.netDiffWithCoeff >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(book.netDiffWithCoeff)}</td>
                  </tr>
                </tfoot>
              </table>
            `;
          })
          .join('');

  const filteredOrigSum = ws.filteredItems.reduce((s, i) => s + i.origWithCoeff, 0);
  const filteredEffSum = ws.filteredItems.reduce((s, i) => s + i.effWithCoeff, 0);
  const filteredNetSum = ws.filteredItems.reduce((s, i) => s + i.diffWithCoeff, 0);
  const filteredAddSum = ws.filteredItems.reduce(
    (s, i) => s + (i.diffWithCoeff > 0 ? i.diffWithCoeff : 0),
    0,
  );
  const filteredRedSum = ws.filteredItems.reduce(
    (s, i) => s + (i.diffWithCoeff < 0 ? Math.abs(i.diffWithCoeff) : 0),
    0,
  );

  return `
    ${VARIATION_CUSTOM_CSS}
    ${metaBanner}
    <div class="var-kpi-grid">
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">${ws.isCBS ? 'مبلغ اولیه ساختار مبنا' : 'مبلغ اولیه اقلام دستورکار'}</div>
        <div class="var-kpi-val">${formatFaCurrency(filteredOrigSum)}</div>
        <div class="var-kpi-sub">${ws.filteredItems.length.toLocaleString('fa-IR')} ردیف نمایشی</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">${ws.isCBS ? 'جمع اضافات (+)' : 'جمع اضافه‌کارها (+)'}</div>
        <div class="var-kpi-val pos-val">+${formatFaCurrency(filteredAddSum)}</div>
        <div class="var-kpi-sub">${bd.increasedCount.toLocaleString('fa-IR')} ردیف افزایشی</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">${ws.isCBS ? 'جمع کاهش‌ها (−)' : 'جمع کسرکارها (−)'}</div>
        <div class="var-kpi-val neg-val">(${formatFaCurrency(filteredRedSum)}-)</div>
        <div class="var-kpi-sub">${bd.decreasedCount.toLocaleString('fa-IR')} ردیف کاهشی</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">${ws.isCBS ? 'خالص تغییر مقادیر (±)' : 'خالص تغییرات دستورکار (±)'}</div>
        <div class="var-kpi-val ${filteredNetSum >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(filteredNetSum)}</div>
        <div class="var-kpi-sub">مبلغ جدید: ${formatFaCurrency(filteredEffSum)} ${escapeHtml(currency)}</div>
      </div>
    </div>
    ${art29Html}
    ${singleAuditNoticeHtml}
    ${chapterSummarySection}
    <div class="var-section-title">
      <span>کاربرگ تفصیلی تغییر مقادیر ردیف‌ها — ${escapeHtml(getEffectFilterLabel(config.itemsEffectFilter, ws.isCBS))}</span>
      <span>واحد مبالغ: ${escapeHtml(currency)}</span>
    </div>
    ${booksHtml}
    <div class="var-words-box">
      <div><strong>خالص مبلغ تغییر مقادیر به حروف:</strong> ${escapeHtml(numberToPersianWords(filteredNetSum, currency))}</div>
      <div><strong>جمع اضافات (+):</strong> ${escapeHtml(numberToPersianWords(filteredAddSum, currency))} &nbsp;|&nbsp; <strong>جمع کاهش‌ها (−):</strong> ${escapeHtml(numberToPersianWords(filteredRedSum, currency))}</div>
    </div>
  `;
};

const renderThreePartyAuditHtml = (
  project: Project | undefined,
  ws: ComputedVariationWorkspace,
  config: VariationsReportConfig,
): string => {
  const currency = project?.currency || 'ریال';
  const bd = ws.targetBreakdown;
  if (!bd) {
    return `${VARIATION_CUSTOM_CSS}<div class="var-meta-banner">دستورکاری برای مقایسه سه‌جانبه انتخاب نشده است.</div>`;
  }

  const rows = ws.auditRows;
  const totalOrig = rows.reduce((s, r) => s + r.origWithCoeff, 0);
  const totalCont = rows.reduce((s, r) => s + r.contWithCoeff, 0);
  const totalCons = rows.reduce((s, r) => s + r.consWithCoeff, 0);
  const totalEmp = rows.reduce((s, r) => s + r.empWithCoeff, 0);

  const rowsHtml =
    rows.length === 0
      ? `<tr><td colspan="14" class="num-cell" style="padding:14px;">ردیفی برای مقایسه سه‌جانبه مطابق فیلتر فعلی یافت نشد.</td></tr>`
      : rows
          .map((it, idx) => {
            const diffStatus = it.hasDiscrepancyBetweenParties
              ? '<span class="tag-pill tag-diff">دارای اختلاف نظر</span>'
              : '<span class="tag-pill">توافق سه‌جانبه</span>';
            const priceRefTag =
              !ws.isCBS && (it.resolvedType === 'STARRED' || it.resolvedType === 'INVOICE') && it.priceAnalysisRef
                ? `<div><span class="tag-ref">آنالیز: ${escapeHtml(it.priceAnalysisRef)}</span></div>`
                : '';
            return `
              <tr>
                <td class="num-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                <td class="code-cell">${escapeHtml(it.code)}</td>
                <td class="desc-cell">${escapeHtml(it.description)}${priceRefTag}</td>
                <td class="num-cell">${escapeHtml(it.unit)}</td>
                <td class="num-cell">${formatFaNumber(it.origQty, 2)}</td>
                <td class="num-cell">${formatFaNumber(it.contQty, 2)}</td>
                <td class="num-cell">${formatFaNumber(it.consQty, 2)}</td>
                <td class="num-cell">${formatFaNumber(it.empQty, 2)}</td>
                <td class="num-cell">${formatFaCurrency(it.origWithCoeff)}</td>
                <td class="num-cell">${formatFaCurrency(it.contWithCoeff)}</td>
                <td class="num-cell">${formatFaCurrency(it.consWithCoeff)}</td>
                <td class="num-cell">${formatFaCurrency(it.empWithCoeff)}</td>
                <td class="num-cell ${it.empWithCoeff - it.contWithCoeff !== 0 ? 'neg-val' : ''}">${formatSignedCurrency(it.empWithCoeff - it.contWithCoeff)}</td>
                <td class="num-cell">${diffStatus}</td>
              </tr>
            `;
          })
          .join('');

  return `
    ${VARIATION_CUSTOM_CSS}
    <div class="var-meta-banner">
      <strong>مستند تطبیقی سه‌جانبه دستورکار شماره:</strong> ${escapeHtml(bd.variation.number || '---')} &nbsp;|&nbsp;
      <strong>تاریخ:</strong> ${escapeHtml(bd.variation.date || '---')} &nbsp;|&nbsp;
      <strong>موضوع:</strong> ${escapeHtml(bd.variation.description || '---')}
    </div>
    <div class="var-kpi-grid">
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">مبلغ اولیه اقلام پیمان</div>
        <div class="var-kpi-val">${formatFaCurrency(totalOrig)}</div>
        <div class="var-kpi-sub">${rows.length.toLocaleString('fa-IR')} ردیف</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">مبلغ پیشنهادی پیمانکار</div>
        <div class="var-kpi-val">${formatFaCurrency(totalCont)}</div>
        <div class="var-kpi-sub">اختلاف از پیمان: ${formatSignedCurrency(totalCont - totalOrig)}</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">مبلغ تاییدیه مشاور</div>
        <div class="var-kpi-val">${formatFaCurrency(totalCons)}</div>
        <div class="var-kpi-sub">تعدیل مشاور نسبت به پیمانکار: ${formatSignedCurrency(totalCons - totalCont)}</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">مبلغ ابلاغی / نهایی کارفرما</div>
        <div class="var-kpi-val">${formatFaCurrency(totalEmp)}</div>
        <div class="var-kpi-sub">ردیف‌های دارای اختلاف رای: ${bd.discrepancyCount.toLocaleString('fa-IR')} مورد</div>
      </div>
    </div>
    <div class="var-section-title">
      <span>${ws.isCBS ? 'ماتریس تطبیقی مقادیر و مبالغ ساختار مبنا (پیمانکار / مشاور / کارفرما)' : 'ماتریس تطبیقی مقادیر و مبالغ با ضرایب (پیمانکار / مشاور / کارفرما)'}</span>
      <span>واحد مبالغ: ${escapeHtml(currency)}</span>
    </div>
    <table class="var-table">
      <thead>
        <tr>
          <th rowspan="2" style="width:26px;">ردیف</th>
          <th rowspan="2" style="width:58px;">${ws.isCBS ? 'کد ساختار' : 'شماره ردیف'}</th>
          <th rowspan="2">${ws.isCBS ? 'شرح بسته کاری' : 'شرح عملیات'}</th>
          <th rowspan="2" style="width:38px;">واحد</th>
          <th colspan="4">مقادیر (واحد کار)</th>
          <th colspan="4">${ws.isCBS ? `مبالغ کل (${escapeHtml(currency)})` : `مبالغ کل با احتساب ضرایب (${escapeHtml(currency)})`}</th>
          <th rowspan="2">تفاوت کارفرما و پیمانکار</th>
          <th rowspan="2" style="width:74px;">وضعیت تطبیق</th>
        </tr>
        <tr>
          <th>پیمان</th>
          <th>پیمانکار</th>
          <th>مشاور</th>
          <th>کارفرما</th>
          <th>اولیه پیمان</th>
          <th>پیمانکار</th>
          <th>مشاور</th>
          <th>کارفرما</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="8" class="desc-cell">جمع کل مبالغ سه‌جانبه ${ws.isCBS ? '' : 'با ضرایب '}(${rows.length.toLocaleString('fa-IR')} ردیف)</td>
          <td class="num-cell">${formatFaCurrency(totalOrig)}</td>
          <td class="num-cell">${formatFaCurrency(totalCont)}</td>
          <td class="num-cell">${formatFaCurrency(totalCons)}</td>
          <td class="num-cell">${formatFaCurrency(totalEmp)}</td>
          <td class="num-cell">${formatSignedCurrency(totalEmp - totalCont)}</td>
          <td class="num-cell">${bd.discrepancyCount > 0 ? `${bd.discrepancyCount.toLocaleString('fa-IR')} اختلاف` : 'تطبیق کامل'}</td>
        </tr>
      </tfoot>
    </table>
    <div class="var-words-box">
      <div><strong>خالص تغییرات مورد تایید مشاور به حروف:</strong> ${escapeHtml(numberToPersianWords(totalCons - totalOrig, currency))}</div>
      <div><strong>خالص تغییرات نهایی / کارفرما به حروف:</strong> ${escapeHtml(numberToPersianWords(totalEmp - totalOrig, currency))}</div>
    </div>
  `;
};

const renderChaptersAndBooksHtml = (
  project: Project | undefined,
  ws: ComputedVariationWorkspace,
  config: VariationsReportConfig,
): string => {
  const currency = project?.currency || 'ریال';
  const bd = ws.targetBreakdown;
  if (!bd) {
    return `${VARIATION_CUSTOM_CSS}<div class="var-meta-banner">دستورکاری برای تجمیع فصول و دفترچه‌ها انتخاب نشده است.</div>`;
  }

  const books = ws.filteredBooks;
  const grandOrig = books.reduce((s, b) => s + b.origWithCoeff, 0);
  const grandAdd = books.reduce((s, b) => s + b.additionsWithCoeff, 0);
  const grandRed = books.reduce((s, b) => s + b.reductionsWithCoeff, 0);
  const grandNet = books.reduce((s, b) => s + b.netDiffWithCoeff, 0);
  const grandEff = books.reduce((s, b) => s + b.effWithCoeff, 0);
  const grandDev = grandOrig > 0 ? (grandNet / grandOrig) * 100 : 0;

  const bookTablesHtml =
    books.length === 0
      ? `<div class="var-meta-banner">هیچ داده‌ای برای تجمیع ${ws.isCBS ? 'سرفصل‌های ساختار' : 'فصول'} یافت نشد.</div>`
      : books
          .map(
            (book) => `
              <div class="var-book-header">
                <span>${ws.isCBS ? 'خلاصه تغییرات به تفکیک سرفصل‌های اصلی ساختار مبنا' : `خلاصه فصول دفترچه: ${escapeHtml(book.priceListTitle)}`}</span>
                <span>خالص تغییر: ${formatSignedCurrency(book.netDiffWithCoeff)} ${escapeHtml(currency)} (${formatSignedPct(book.deviationPct)})</span>
              </div>
              <table class="var-table">
                <thead>
                  <tr>
                    <th style="width:28px;">ردیف</th>
                    <th style="width:52px;">${ws.isCBS ? 'کد سرفصل' : 'کد فصل'}</th>
                    <th>${ws.isCBS ? 'عنوان سرفصل ساختار مبنا' : 'عنوان فصل / سرفصل'}</th>
                    <th style="width:65px;">اقلام متغیر / کل</th>
                    <th>مبلغ اولیه پیمان</th>
                    <th>${ws.isCBS ? 'اضافات (+)' : 'اضافه‌کار با ضرایب (+)'}</th>
                    <th>${ws.isCBS ? 'کاهش‌ها (−)' : 'کسرکار با ضرایب (−)'}</th>
                    <th>خالص تغییرات (±)</th>
                    <th>مبلغ اصلاح‌شده</th>
                    ${ws.isCBS ? '<th style="width:76px;">وزن اولیه ← جدید</th>' : ''}
                    <th style="width:65px;">${ws.isCBS ? 'درصد تغییر' : 'انحراف فصل'}</th>
                  </tr>
                </thead>
                <tbody>
                  ${book.chapters
                    .map(
                      (ch, idx) => `
                        <tr>
                          <td class="num-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                          <td class="code-cell">${escapeHtml(ch.chapterCode)}</td>
                          <td class="desc-cell">${escapeHtml(ch.chapterTitle)}</td>
                          <td class="num-cell">${ch.modifiedCount.toLocaleString('fa-IR')} / ${ch.totalCount.toLocaleString('fa-IR')}</td>
                          <td class="num-cell">${formatFaCurrency(ch.origWithCoeff)}</td>
                          <td class="num-cell pos-val">${ch.additionsWithCoeff > 0 ? `+${formatFaCurrency(ch.additionsWithCoeff)}` : '۰'}</td>
                          <td class="num-cell neg-val">${ch.reductionsWithCoeff > 0 ? `(${formatFaCurrency(ch.reductionsWithCoeff)}-)` : '۰'}</td>
                          <td class="num-cell ${ch.netDiffWithCoeff >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(ch.netDiffWithCoeff)}</td>
                          <td class="num-cell">${formatFaCurrency(ch.effWithCoeff)}</td>
                          ${ws.isCBS ? `<td class="num-cell">${formatFaNumber(ch.origWeightPct, 2)}٪ ← ${formatFaNumber(ch.effWeightPct, 2)}٪</td>` : ''}
                          <td class="num-cell">${formatSignedPct(ch.deviationPct)}</td>
                        </tr>
                      `,
                    )
                    .join('')}
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="4" class="desc-cell">جمع کل ${escapeHtml(book.priceListTitle)}</td>
                    <td class="num-cell">${formatFaCurrency(book.origWithCoeff)}</td>
                    <td class="num-cell pos-val">+${formatFaCurrency(book.additionsWithCoeff)}</td>
                    <td class="num-cell neg-val">(${formatFaCurrency(book.reductionsWithCoeff)}-)</td>
                    <td class="num-cell ${book.netDiffWithCoeff >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(book.netDiffWithCoeff)}</td>
                    <td class="num-cell">${formatFaCurrency(book.effWithCoeff)}</td>
                    ${ws.isCBS ? `<td class="num-cell">${formatFaNumber(book.chapters.reduce((s, c) => s + c.origWeightPct, 0), 2)}٪ ← ${formatFaNumber(book.chapters.reduce((s, c) => s + c.effWeightPct, 0), 2)}٪</td>` : ''}
                    <td class="num-cell">${formatSignedPct(book.deviationPct)}</td>
                  </tr>
                </tfoot>
              </table>
            `,
          )
          .join('');

  // For breakdown contracts, omit the redundant "دفترچه‌های فهرست بها" overview table and go straight to headers summary
  const booksOverviewTableHtml = ws.isCBS
    ? ''
    : `
    <table class="var-table">
      <thead>
        <tr>
          <th style="width:28px;">ردیف</th>
          <th>دفترچه فهرست بها / بخش کل</th>
          <th>تعداد فصول</th>
          <th>مبلغ اولیه برآورد</th>
          <th>جمع اضافه‌کار (+)</th>
          <th>جمع کسرکار (−)</th>
          <th>خالص تغییرات (±)</th>
          <th>مبلغ جدید اصلاح‌شده</th>
          <th>درصد انحراف</th>
        </tr>
      </thead>
      <tbody>
        ${books
          .map(
            (b, idx) => `
              <tr>
                <td class="num-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                <td class="desc-cell">${escapeHtml(b.priceListTitle)}</td>
                <td class="num-cell">${b.chapters.length.toLocaleString('fa-IR')}</td>
                <td class="num-cell">${formatFaCurrency(b.origWithCoeff)}</td>
                <td class="num-cell pos-val">${b.additionsWithCoeff > 0 ? `+${formatFaCurrency(b.additionsWithCoeff)}` : '۰'}</td>
                <td class="num-cell neg-val">${b.reductionsWithCoeff > 0 ? `(${formatFaCurrency(b.reductionsWithCoeff)}-)` : '۰'}</td>
                <td class="num-cell ${b.netDiffWithCoeff >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(b.netDiffWithCoeff)}</td>
                <td class="num-cell">${formatFaCurrency(b.effWithCoeff)}</td>
                <td class="num-cell">${formatSignedPct(b.deviationPct)}</td>
              </tr>
            `,
          )
          .join('')}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="3" class="desc-cell">جمع کل تمامی دفترچه‌ها و فصول دستورکار</td>
          <td class="num-cell">${formatFaCurrency(grandOrig)}</td>
          <td class="num-cell pos-val">+${formatFaCurrency(grandAdd)}</td>
          <td class="num-cell neg-val">(${formatFaCurrency(grandRed)}-)</td>
          <td class="num-cell ${grandNet >= 0 ? 'pos-val' : 'neg-val'}">${formatSignedCurrency(grandNet)}</td>
          <td class="num-cell">${formatFaCurrency(grandEff)}</td>
          <td class="num-cell">${formatSignedPct(grandDev)}</td>
        </tr>
      </tfoot>
    </table>
    `;

  return `
    ${VARIATION_CUSTOM_CSS}
    <div class="var-meta-banner">
      <strong>${ws.isCBS ? 'شماره تغییر مقادیر:' : 'دستورکار شماره:'}</strong> ${escapeHtml(bd.variation.number || '---')} &nbsp;|&nbsp;
      <strong>تاریخ:</strong> ${escapeHtml(bd.variation.date || '---')} &nbsp;|&nbsp;
      <strong>مبنای محاسبه:</strong> ${escapeHtml(PERSPECTIVE_LABELS[config.perspective])} &nbsp;|&nbsp;
      <strong>موضوع:</strong> ${escapeHtml(bd.variation.description || '---')}
    </div>
    ${booksOverviewTableHtml}
    ${bookTablesHtml}
    <div class="var-words-box">
      <div><strong>خالص تغییرات به حروف:</strong> ${escapeHtml(numberToPersianWords(grandNet, currency))}</div>
    </div>
  `;
};

const renderClauseCNewPricesHtml = (
  project: Project | undefined,
  ws: ComputedVariationWorkspace,
  config: VariationsReportConfig,
): string => {
  const currency = project?.currency || 'ریال';
  const rows = ws.clauseCRows;
  const totalAmount = rows.reduce(
    (s, r) => s + (r.diffWithCoeff > 0 ? r.diffWithCoeff : r.effWithCoeff),
    0,
  );
  const approvedTotal = rows
    .filter((r) => r.isApproved)
    .reduce((s, r) => s + (r.diffWithCoeff > 0 ? r.diffWithCoeff : r.effWithCoeff), 0);
  const denom = ws.initialBudget > 0 ? ws.initialBudget : 1;
  const totalPct = (totalAmount / denom) * 100;
  const approvedPct = (approvedTotal / denom) * 100;
  const ceilingAmount = Math.round(ws.initialBudget * 0.1);
  const remainingCap = ceilingAmount - totalAmount;
  const missingRefCount = rows.filter(
    (r) => (r.resolvedType === 'STARRED' || r.resolvedType === 'INVOICE') && !r.priceAnalysisRef,
  ).length;
  const isOver10 = totalPct > 10;

  const rowsHtml =
    rows.length === 0
      ? `<tr><td colspan="12" class="num-cell" style="padding:16px;">هیچ ردیف ستاره‌دار، فاکتوری یا قیمت جدید مشمول بند ج ماده ۲۹ در دامنه انتخاب‌شده ثبت نشده است.</td></tr>`
      : rows
          .map((it, idx) => {
            const contrib = it.diffWithCoeff > 0 ? it.diffWithCoeff : it.effWithCoeff;
            const badgeClass =
              it.resolvedType === 'STARRED'
                ? 'tag-pill tag-starred'
                : it.resolvedType === 'INVOICE'
                  ? 'tag-pill tag-invoice'
                  : 'tag-pill';
            return `
              <tr>
                <td class="num-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                <td class="code-cell">${escapeHtml(it.variationNumber)}</td>
                <td class="code-cell">${escapeHtml(it.code)}</td>
                <td class="num-cell"><span class="${badgeClass}">${escapeHtml(it.typeLabel)}</span></td>
                <td class="desc-cell">${escapeHtml(it.description)}</td>
                <td class="num-cell">${escapeHtml(it.unit)}</td>
                <td class="num-cell">${formatFaNumber(it.effQty, 2)}</td>
                <td class="num-cell">${formatFaCurrency(it.unitPrice)}</td>
                <td class="num-cell">${formatFaNumber(it.mult, 4)}</td>
                <td class="num-cell pos-val">${formatFaCurrency(contrib)}</td>
                <td class="num-cell">${formatFaNumber(it.pctOfInitialContract, 2)}٪</td>
                <td class="num-cell">${
                  it.priceAnalysisRef
                    ? `<span class="tag-ref">${escapeHtml(it.priceAnalysisRef)}</span>`
                    : `<span class="tag-ref tag-ref-missing">ثبت نشده</span>`
                }</td>
              </tr>
            `;
          })
          .join('');

  return `
    ${VARIATION_CUSTOM_CSS}
    <div class="var-kpi-grid">
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">سقف مجاز ۱۰٪ بند ج ماده ۲۹ (${escapeHtml(currency)})</div>
        <div class="var-kpi-val">${formatFaCurrency(ceilingAmount)}</div>
        <div class="var-kpi-sub">۱۰٪ مبلغ اولیه پیمان (${formatFaCurrency(ws.initialBudget)})</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">مجموع اقلام جدید در گزارش</div>
        <div class="var-kpi-val ${isOver10 ? 'neg-val' : ''}">${formatFaCurrency(totalAmount)}</div>
        <div class="var-kpi-sub">${formatFaNumber(totalPct, 2)}٪ از مبلغ اولیه پیمان (${rows.length.toLocaleString('fa-IR')} ردیف)</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">بخش مصوب قطعی (ابلاغ‌شده)</div>
        <div class="var-kpi-val">${formatFaCurrency(approvedTotal)}</div>
        <div class="var-kpi-sub">${formatFaNumber(approvedPct, 2)}٪ از مبلغ اولیه پیمان</div>
      </div>
      <div class="var-kpi-card">
        <div class="var-kpi-lbl">${remainingCap >= 0 ? 'ظرفیت باقیمانده سقف ۱۰٪' : 'مازاد عبور از سقف ۱۰٪'}</div>
        <div class="var-kpi-val ${remainingCap >= 0 ? 'pos-val' : 'neg-val'}">${formatFaCurrency(Math.abs(remainingCap))}</div>
        <div class="var-kpi-sub">${isOver10 ? 'نیاز به مصوبه مراجع ذی‌صلاح / الحاقیه' : 'در محدوده مجاز بند ج ماده ۲۹'}</div>
      </div>
    </div>
    ${
      missingRefCount > 0
        ? `<div class="var-audit-notice">هشدار حسابرسی بند ج ماده ۲۹: تعداد ${missingRefCount.toLocaleString('fa-IR')} ردیف ستاره‌دار/فاکتوری فاقد شماره صورتجلسه آنالیز بها هستند. تکمیل مرجع آنالیز بها پیش از ابلاغ نهایی الزامی است.</div>`
        : ''
    }
    <div class="var-section-title">
      <span>فهرست تفصیلی اقلام قیمت جدید، ستاره‌دار و فاکتوری مشمول بند «ج» ماده ۲۹ (${config.clauseCScope === 'SINGLE_VO' ? `دستورکار شماره ${escapeHtml(ws.targetVariation?.number || '---')}` : 'تجمعی کل پروژه'})</span>
      <span>واحد مبالغ: ${escapeHtml(currency)}</span>
    </div>
    <table class="var-table">
      <thead>
        <tr>
          <th style="width:26px;">ردیف</th>
          <th style="width:52px;">دستورکار</th>
          <th style="width:62px;">شماره ردیف</th>
          <th style="width:58px;">نوع قلم</th>
          <th>شرح ردیف قیمت جدید / ستاره‌دار</th>
          <th style="width:38px;">واحد</th>
          <th style="width:52px;">مقدار</th>
          <th style="width:68px;">بهای واحد</th>
          <th style="width:46px;">ضریب</th>
          <th>مبلغ کل با ضریب</th>
          <th style="width:52px;">سهم پیمان</th>
          <th style="width:76px;">صورتجلسه آنالیز بها</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="9" class="desc-cell">جمع کل اقلام قیمت جدید مشمول بند ج ماده ۲۹ (${rows.length.toLocaleString('fa-IR')} ردیف)</td>
          <td class="num-cell ${isOver10 ? 'neg-val' : 'pos-val'}">${formatFaCurrency(totalAmount)}</td>
          <td class="num-cell ${isOver10 ? 'neg-val' : ''}">${formatFaNumber(totalPct, 2)}٪</td>
          <td class="num-cell">${isOver10 ? 'عبور از سقف ۱۰٪' : 'مجاز (≤ ۱۰٪)'}</td>
        </tr>
      </tfoot>
    </table>
    <div class="var-words-box">
      <div><strong>جمع کل اقلام جدید (موضوع بند ج ماده ۲۹) به حروف:</strong> ${escapeHtml(numberToPersianWords(totalAmount, currency))}</div>
      <div><strong>توضیح مقرراتی:</strong> ردیف‌های پایه فهرست‌بهای منضم به پیمان (که خارج از برآورد اولیه اجرا شده‌اند) مطابق شرایط عمومی پیمان مشمول سقف ۱۰٪ قیمت جدید نبوده و صرفاً در سقف ±۲۵٪ کل تغییرات محاسبه می‌شوند.</div>
    </div>
  `;
};

export const buildOfficialVariationReportParts = (
  project: Project | undefined,
  ws: ComputedVariationWorkspace,
  config: VariationsReportConfig,
): OfficialEstimateReportParts => {
  const voNum = ws.targetVariation?.number || '---';
  const filterMeta =
    config.allScopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
      ? config.activeFiltersSummary
      : WORKFLOW_FILTER_LABELS[config.allWorkflowFilter];

  let reportTitle = ws.isCBS
    ? 'گزارش جامع تغییر مقادیر و تراز پیمان'
    : 'گزارش جامع دستورکارها و تراز ماده ۲۹ پیمان';
  let subTitle = ws.isCBS
    ? `${ws.contractTypeLabel} — دفتر فنی و کنترل تغییر مقادیر پیمان`
    : 'کنترل تغییر مقادیر، اقلام جدید و سقف ۲۵٪ موضوع ماده ۲۹ شرایط عمومی پیمان';
  let docCode = 'VO-SUM-29';
  let scopeText = filterMeta;
  let innerSectionsHtml = '';

  switch (config.kind) {
    case 'SUMMARY_ALL': {
      reportTitle = ws.isCBS
        ? 'گزارش جامع تغییر مقادیر و تراز پیمان'
        : 'گزارش جامع کل دستورکارها و تراز تغییرات پیمان';
      subTitle = ws.isCBS
        ? `${ws.contractTypeLabel} — دفتر فنی و کنترل تغییر مقادیر پیمان`
        : 'قراردادهای فهرست‌بهایی — دفتر فنی و کنترل پیمان (ماده ۲۹)';
      docCode = ws.isCBS ? 'VO-SUM' : 'VO-SUM-29';
      scopeText = filterMeta;
      innerSectionsHtml = renderSummaryAllHtml(project, ws, config);
      break;
    }
    case 'SINGLE_WORKSHEET': {
      reportTitle = ws.isCBS
        ? `کاربرگ تفصیلی تغییر مقادیر و اوزان — شماره ${voNum}`
        : `کاربرگ رسمی جدول تغییر مقادیر — دستورکار شماره ${voNum}`;
      subTitle = ws.isCBS
        ? 'تفکیک ردیف‌ها و اوزان جدید به تفکیک سرفصل‌های ساختار مبنا'
        : 'تفکیک ردیف‌ها به تفکیک دفترچه و فصول فهرست بها با ضرایب پیمان';
      docCode = `VO-WS-${voNum}`;
      scopeText = `${PERSPECTIVE_LABELS[config.perspective]} · ${getEffectFilterLabel(config.itemsEffectFilter, ws.isCBS)}`;
      innerSectionsHtml = renderSingleWorksheetHtml(project, ws, config);
      break;
    }
    case 'THREE_PARTY_AUDIT': {
      reportTitle = ws.isCBS
        ? `گزارش تطبیقی سه‌جانبه تغییر مقادیر — شماره ${voNum}`
        : `گزارش تطبیقی سه‌جانبه تغییر مقادیر — دستورکار شماره ${voNum}`;
      subTitle = 'مقایسه مقادیر و مبالغ پیشنهادی پیمانکار، تاییدیه مشاور و ابلاغ نهایی کارفرما';
      docCode = `VO-AUD-${voNum}`;
      scopeText = getEffectFilterLabel(config.itemsEffectFilter, ws.isCBS);
      innerSectionsHtml = renderThreePartyAuditHtml(project, ws, config);
      break;
    }
    case 'CHAPTERS_AND_BOOKS': {
      reportTitle = ws.isCBS
        ? `خلاصه مالی تغییر مقادیر به تفکیک سرفصل‌های ساختار — شماره ${voNum}`
        : `خلاصه مالی تغییر مقادیر به تفکیک فصول و دفترچه‌ها — دستورکار ${voNum}`;
      subTitle = ws.isCBS
        ? 'تجمیع اضافات، کاهش‌ها، مبلغ جدید، تغییر وزن و درصد انحراف هر سرفصل ساختار مبنا'
        : 'تجمیع اضافه‌کار، کسرکار، مبلغ اصلاح‌شده و درصد انحراف هر فصل';
      docCode = `VO-CHB-${voNum}`;
      scopeText = PERSPECTIVE_LABELS[config.perspective];
      innerSectionsHtml = renderChaptersAndBooksHtml(project, ws, config);
      break;
    }
    case 'CLAUSE_C_NEW_PRICES': {
      reportTitle = 'جدول کنترل اقلام قیمت جدید، ستاره‌دار و فاکتوری (بند ج ماده ۲۹)';
      subTitle = 'پایش سقف مجاز ۱۰٪ قیمت‌های جدید نسبت به مبلغ اولیه پیمان و مرجع صورتجلسات آنالیز بها';
      docCode = config.clauseCScope === 'SINGLE_VO' ? `VO-CLSC-${voNum}` : 'VO-CLSC-ALL';
      scopeText =
        config.clauseCScope === 'SINGLE_VO'
          ? `دستورکار شماره ${voNum} · ${PERSPECTIVE_LABELS[config.perspective]}`
          : filterMeta;
      innerSectionsHtml = renderClauseCNewPricesHtml(project, ws, config);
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
  let s = String(val ?? '');
  const trimmedStart = s.replace(/^\uFEFF/, '');
  const isSignedNumeric = /^[+-]\d+(?:[.,]\d+)?%?$/.test(trimmedStart.trim());
  if (
    !isSignedNumeric &&
    trimmedStart.length > 0 &&
    /^[=@\t\r+-]/.test(trimmedStart)
  ) {
    s = `'${s}`;
  }
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

export const exportVariationReportCsv = (
  project: Project | undefined,
  ws: ComputedVariationWorkspace,
  config: VariationsReportConfig,
): void => {
  const lines: string[] = [];
  const safeProj = (project?.title || 'variation').replace(
    /[^\w\u0600-\u06FF-]+/g,
    '_',
  );
  const voNum = (ws.targetVariation?.number || 'all').replace(
    /[^\w\u0600-\u06FF-]+/g,
    '_',
  );
  let fileName = `VO_Report_${safeProj}.csv`;

  if (config.kind === 'SUMMARY_ALL') {
    fileName = ws.isCBS ? `VO_Summary_${safeProj}.csv` : `VO_Summary_Art29_${safeProj}.csv`;
    lines.push(
      [
        'ردیف',
        'شماره ابلاغ',
        'تاریخ',
        ws.isCBS ? 'موضوع تغییر مقادیر' : 'شرح دستورکار',
        'اقلام متغیر',
        'کل اقلام',
        ws.isCBS ? 'جمع اضافات' : 'اضافه‌کار با ضرایب',
        ws.isCBS ? 'جمع کاهش‌ها' : 'کسرکار با ضرایب',
        ws.isCBS ? 'ردیف‌های جدید' : 'اقلام ستاره‌دار/فاکتوری (بند ج)',
        ...(ws.isCBS ? [] : ['سهم بند ج (%)']),
        ws.isCBS ? 'خالص تغییرات' : 'خالص تغییرات با ضرایب',
        'درصد از پیمان',
        'خالص پیمانکار',
        'خالص مشاور',
        'وضعیت گردش کار',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    ws.allBreakdowns.forEach((bd, idx) => {
      lines.push(
        [
          idx + 1,
          bd.variation.number,
          bd.variation.date,
          bd.variation.description,
          bd.modifiedCount,
          bd.totalItemsCount,
          Math.round(bd.totalAdditionsWithCoeff),
          Math.round(bd.totalReductionsWithCoeff),
          Math.round(bd.starredNewWithCoeff),
          ...(ws.isCBS ? [] : [bd.starredPctOfContract.toFixed(2)]),
          Math.round(bd.netDiffWithCoeff),
          bd.netPctOfContract.toFixed(2),
          Math.round(bd.contractorNetDiff),
          Math.round(bd.consultantNetDiff),
          bd.workflowLabel,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'CLAUSE_C_NEW_PRICES') {
    fileName = `VO_ClauseC_NewPrices_${config.clauseCScope === 'SINGLE_VO' ? voNum : 'All'}_${safeProj}.csv`;
    lines.push(
      [
        'ردیف',
        'شماره دستورکار',
        'تاریخ دستورکار',
        'دفترچه فهرست بها',
        'شماره ردیف',
        'نوع قلم',
        'شرح ردیف قیمت جدید',
        'واحد',
        'مقدار',
        'بهای واحد',
        'ضریب',
        'مبلغ کل با ضریب',
        'درصد از مبلغ اولیه پیمان',
        'شماره صورتجلسه آنالیز بها',
        'وضعیت دستورکار',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    ws.clauseCRows.forEach((it, idx) => {
      const contrib = it.diffWithCoeff > 0 ? it.diffWithCoeff : it.effWithCoeff;
      lines.push(
        [
          idx + 1,
          it.variationNumber,
          it.variationDate,
          it.priceListTitle,
          it.code,
          it.typeLabel,
          it.description,
          it.unit,
          it.effQty,
          Math.round(it.unitPrice),
          it.mult.toFixed(4),
          Math.round(contrib),
          it.pctOfInitialContract.toFixed(2),
          it.priceAnalysisRef || 'ثبت نشده',
          it.variationStatusLabel,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'THREE_PARTY_AUDIT') {
    fileName = `VO_ThreeParty_Audit_${voNum}_${safeProj}.csv`;
    lines.push(
      [
        'ردیف',
        ...(ws.isCBS ? [] : ['فهرست بها']),
        ws.isCBS ? 'سرفصل ساختار مبنا' : 'فصل',
        ws.isCBS ? 'کد ساختار' : 'شماره ردیف',
        ws.isCBS ? 'شرح بسته کاری' : 'شرح عملیات',
        'واحد',
        'مقدار پیمان',
        'مقدار پیمانکار',
        'مقدار مشاور',
        'مقدار کارفرما',
        'بهای واحد',
        ...(ws.isCBS ? [] : ['ضریب', 'شماره صورتجلسه آنالیز بها']),
        'مبلغ پیمان',
        'مبلغ پیمانکار',
        'مبلغ مشاور',
        'مبلغ کارفرما',
        'اختلاف سه‌جانبه',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    ws.auditRows.forEach((it, idx) => {
      lines.push(
        [
          idx + 1,
          ...(ws.isCBS ? [] : [it.priceListTitle]),
          `${it.chapterCode} - ${it.chapterTitle}`,
          it.code,
          it.description,
          it.unit,
          it.origQty,
          it.contQty,
          it.consQty,
          it.empQty,
          Math.round(it.unitPrice),
          ...(ws.isCBS ? [] : [it.mult.toFixed(4), it.priceAnalysisRef || '']),
          Math.round(it.origWithCoeff),
          Math.round(it.contWithCoeff),
          Math.round(it.consWithCoeff),
          Math.round(it.empWithCoeff),
          it.hasDiscrepancyBetweenParties ? 'دارای اختلاف' : 'توافق',
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'CHAPTERS_AND_BOOKS') {
    fileName = ws.isCBS ? `VO_Headers_${voNum}_${safeProj}.csv` : `VO_Chapters_Books_${voNum}_${safeProj}.csv`;
    lines.push(
      [
        'ردیف',
        ...(ws.isCBS ? [] : ['دفترچه فهرست بها']),
        ws.isCBS ? 'کد سرفصل' : 'کد فصل',
        ws.isCBS ? 'عنوان سرفصل ساختار مبنا' : 'عنوان فصل',
        'اقلام متغیر',
        'کل اقلام',
        ws.isCBS ? 'مبلغ اولیه پیمان' : 'مبلغ اولیه با ضرایب',
        ws.isCBS ? 'اضافات' : 'اضافه‌کار با ضرایب',
        ws.isCBS ? 'کاهش‌ها' : 'کسرکار با ضرایب',
        'خالص تغییر',
        ws.isCBS ? 'مبلغ جدید پیمان' : 'مبلغ جدید با ضرایب',
        ...(ws.isCBS ? ['وزن اولیه (%)', 'وزن جدید (%)'] : []),
        'درصد تغییر',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    let idx = 0;
    ws.filteredBooks.forEach((book) => {
      book.chapters.forEach((ch) => {
        idx += 1;
        lines.push(
          [
            idx,
            ...(ws.isCBS ? [] : [book.priceListTitle]),
            ch.chapterCode,
            ch.chapterTitle,
            ch.modifiedCount,
            ch.totalCount,
            Math.round(ch.origWithCoeff),
            Math.round(ch.additionsWithCoeff),
            Math.round(ch.reductionsWithCoeff),
            Math.round(ch.netDiffWithCoeff),
            Math.round(ch.effWithCoeff),
            ...(ws.isCBS ? [ch.origWeightPct, ch.effWeightPct] : []),
            ch.deviationPct.toFixed(2),
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      });
    });
  } else {
    fileName = `VO_Worksheet_${voNum}_${safeProj}.csv`;
    lines.push(
      [
        'ردیف',
        ...(ws.isCBS ? [] : ['دفترچه فهرست بها']),
        ws.isCBS ? 'سرفصل ساختار مبنا' : 'فصل',
        ws.isCBS ? 'کد ساختار' : 'شماره ردیف',
        'نوع آیتم',
        ws.isCBS ? 'شرح بسته کاری' : 'شرح ردیف',
        'واحد',
        'مقدار پیمان',
        'مقدار جدید',
        'تفاوت مقدار',
        ...(ws.isCBS ? ['وزن اولیه (%)', 'وزن جدید (%)'] : []),
        'بهای واحد',
        ...(ws.isCBS ? [] : ['ضریب', 'شماره صورتجلسه آنالیز بها']),
        ws.isCBS ? 'مبلغ اولیه پیمان' : 'مبلغ پیمان با ضرایب',
        ws.isCBS ? 'مبلغ جدید پیمان' : 'مبلغ جدید با ضرایب',
        ws.isCBS ? 'مبلغ تغییر' : 'مبلغ تغییر با ضرایب',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    ws.filteredItems.forEach((it, idx) => {
      lines.push(
        [
          idx + 1,
          ...(ws.isCBS ? [] : [it.priceListTitle]),
          `${it.chapterCode} - ${it.chapterTitle}`,
          it.code,
          it.typeLabel,
          it.description,
          it.unit,
          it.origQty,
          it.effQty,
          it.diffQty,
          ...(ws.isCBS ? [it.origWeightPct, it.effWeightPct] : []),
          Math.round(it.unitPrice),
          ...(ws.isCBS ? [] : [it.mult.toFixed(4), it.priceAnalysisRef || '']),
          Math.round(it.origWithCoeff),
          Math.round(it.effWithCoeff),
          Math.round(it.diffWithCoeff),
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
