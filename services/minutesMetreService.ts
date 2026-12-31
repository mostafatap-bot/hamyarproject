import * as XLSX from 'xlsx';
import {
  EstimateItem,
  MetreRow,
  PriceList,
  PriceListItem,
  Project,
  ProjectMinute,
  UnbudgetedBasePriceListPolicy,
  VariationOrder,
  WorkflowStatus,
} from '../types';
import {
  NonConformanceReport,
  QCInspection,
  QCLabTest,
} from '../src/types/qc';
import { normalizeCbsCode, resolveCostPlusNodeFeeInfo } from '../utils/cbsSync';

/**
 * Normalize Persian/Arabic digits and trim whitespace for consistent code/number comparisons.
 */
export const normalizeMinuteDigits = (val: unknown): string =>
  String(val ?? '')
    .trim()
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export const normalizeBoqCode = (val: unknown): string =>
  normalizeMinuteDigits(val)
    .replace(/[.\/\s-*]/g, '')
    .toUpperCase();

export const isBreakdownProjectType = (project?: Project | null): boolean => {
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

export interface BreakdownWorkPackage {
  id: string;
  code: string;
  description: string;
  unit: string;
  rawUnit: string;
  targetQty: number;
  estCap: number;
  unitPrice: number;
  pctUnitPrice: number;
  qtyUnitPrice: number;
  budget: number;
  weightPercent: number;
  chapterCode: string;
  isPercentBased: boolean;
  costPlusFeePercent?: number;
  isFeeExempt?: boolean;
  costCategory?: string;
  milestoneCondition?: string;
  targetDate?: string;
  wbsCode?: string;
}

export const buildBreakdownWorkPackages = (params: {
  project?: Project | null;
  projectId: string;
  cbsNodes?: any[];
  estimates?: EstimateItem[];
}): BreakdownWorkPackage[] => {
  const { project, projectId, cbsNodes = [], estimates = [] } = params;
  if (!projectId || (project && !isBreakdownProjectType(project))) return [];

  const contractBudget = Number(project?.initialBudget || 0);
  const isCostPlusContract = String(project?.contractType || '').trim().toUpperCase() === 'COST_PLUS';

  const mappingByCode = new Map<string, any>();
  (project?.cbsMapping || []).forEach((m: any) => {
    const k = normalizeCbsCode(m?.cbsCode || m?.wbsCode);
    if (k && !mappingByCode.has(k)) mappingByCode.set(k, m);
  });
  (project?.wbsScheduleMapping || []).forEach((m: any) => {
    const k = normalizeCbsCode(m?.cbsCode || m?.wbsCode);
    if (k && !mappingByCode.has(k)) mappingByCode.set(k, m);
  });

  const projNodes = (Array.isArray(cbsNodes) ? cbsNodes : []).filter(
    (n) =>
      n &&
      String(n.projectId || '').trim() === String(projectId).trim() &&
      !n.isArchived &&
      String(n.status || '').toUpperCase() !== 'DEACTIVATED' &&
      String(n.status || '').toUpperCase() !== 'ARCHIVED',
  );

  const buildPackageItem = (rawNode: {
    id: string;
    code: string;
    title: string;
    unit?: string;
    quantity?: number;
    unitPrice?: number;
    budget?: number;
    weightPercent?: number;
    costPlusFeePercent?: number;
    isFeeExempt?: boolean;
    costCategory?: string;
    milestoneCondition?: string;
    targetDate?: string;
    wbsCode?: string;
  }): BreakdownWorkPackage => {
    const code = String(rawNode.code || '').trim();
    const mapRow = mappingByCode.get(normalizeCbsCode(code));
    const rawUnit = String(rawNode.unit || '').trim();
    const rawQty = Number(rawNode.quantity ?? 0);
    const rawUP = Number(rawNode.unitPrice ?? 0);
    const rawWeight = Number(rawNode.weightPercent ?? 0);
    const rawBudget =
      Number(rawNode.budget ?? 0) > 0
        ? Number(rawNode.budget)
        : rawQty > 0 && rawUP > 0
          ? rawQty * rawUP
          : rawWeight > 0 && contractBudget > 0
            ? (rawWeight / 100) * contractBudget
            : rawUP;

    const weightPercent =
      rawWeight > 0
        ? rawWeight
        : contractBudget > 0 && rawBudget > 0
          ? Number(((rawBudget / contractBudget) * 100).toFixed(4))
          : 0;

    const isExplicitPercentUnit =
      !rawUnit ||
      rawUnit === '---' ||
      rawUnit === 'درصد' ||
      rawUnit === '%' ||
      rawUnit === '٪' ||
      ((rawUnit === 'پروژه' ||
        rawUnit === 'مرحله' ||
        rawUnit === 'مقطوع' ||
        rawUnit === 'کلی' ||
        rawUnit === 'بسته' ||
        rawUnit === 'بسته کاری' ||
        rawUnit === 'مجموعه' ||
        rawUnit === 'پکیج' ||
        rawUnit === 'لوت') &&
        rawQty <= 1);

    const targetQty = rawQty > 0 ? rawQty : 100;
    const estCap = isExplicitPercentUnit ? 100 : targetQty;
    const unit = isExplicitPercentUnit ? 'درصد' : rawUnit;
    const pctUnitPrice =
      rawBudget > 0
        ? rawBudget / 100
        : rawQty > 0 && rawUP > 0
          ? (rawQty * rawUP) / 100
          : 0;
    const qtyUnitPrice =
      rawUP > 0 && rawQty > 0
        ? rawUP
        : targetQty > 0 && rawBudget > 0
          ? rawBudget / targetQty
          : 0;
    const unitPrice = isExplicitPercentUnit ? pctUnitPrice : qtyUnitPrice;

    const firstSeg = normalizeMinuteDigits(code).split(/[.-]/)[0].replace(/\D/g, '');
    const chapterCode = firstSeg
      ? firstSeg.length === 1
        ? `0${firstSeg}`
        : firstSeg.substring(0, 2)
      : '01';

    const feeInfo = isCostPlusContract
      ? resolveCostPlusNodeFeeInfo(rawNode, project || undefined, mapRow, rawBudget)
      : null;

    return {
      id: String(rawNode.id || `cbs_${code}`),
      code,
      description: String(rawNode.title || code).trim(),
      unit,
      rawUnit: rawUnit || unit || 'واحد',
      targetQty,
      estCap,
      unitPrice,
      pctUnitPrice,
      qtyUnitPrice,
      budget: rawBudget,
      weightPercent,
      chapterCode,
      isPercentBased: isExplicitPercentUnit,
      costPlusFeePercent: isCostPlusContract
        ? feeInfo?.feePercent ?? 0
        : rawNode.costPlusFeePercent,
      isFeeExempt: isCostPlusContract
        ? Boolean(feeInfo?.isFeeExempt)
        : Boolean(rawNode.isFeeExempt ?? mapRow?.isFeeExempt),
      costCategory: rawNode.costCategory || mapRow?.costCategory || feeInfo?.costCategory,
      milestoneCondition: rawNode.milestoneCondition || mapRow?.milestoneCondition,
      targetDate: rawNode.targetDate || mapRow?.targetDate || mapRow?.baselineEndDate,
      wbsCode: rawNode.wbsCode || mapRow?.wbsCode,
    };
  };

  if (projNodes.length > 0) {
    const parentIds = new Set(projNodes.map((n) => n.parentId).filter(Boolean));
    const leafNodes = projNodes.filter((n) => {
      if (parentIds.has(n.id)) return false;
      const code = String(n.code || '').trim();
      const hasCodeChild = projNodes.some(
        (other) =>
          other.id !== n.id &&
          String(other.code || '')
            .trim()
            .startsWith(`${code}.`),
      );
      return !hasCodeChild;
    });
    const sourceNodes = leafNodes.length > 0 ? leafNodes : projNodes;
    return sourceNodes
      .map((n) =>
        buildPackageItem({
          id: n.id,
          code: n.code,
          title: n.title || n.description,
          unit: n.unit,
          quantity: n.quantity,
          unitPrice: n.unitPrice,
          budget: n.budget ?? n.totalPrice,
          weightPercent: n.weightPercent,
          costPlusFeePercent: n.costPlusFeePercent,
          isFeeExempt: n.isFeeExempt,
          costCategory: n.costCategory,
          milestoneCondition: n.milestoneCondition,
          targetDate: n.targetDate,
          wbsCode: n.wbsCode,
        }),
      )
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  }

  // Prefer cbsMapping over wbsScheduleMapping for breakdown contracts (consistent with utils/cbsSync.ts)
  const wbsRows =
    (project?.cbsMapping && project.cbsMapping.length > 0 ? project.cbsMapping : null) ||
    (project?.wbsScheduleMapping && project.wbsScheduleMapping.length > 0
      ? project.wbsScheduleMapping
      : null) ||
    [];
  if (wbsRows.length > 0) {
    const leafWbs = wbsRows.filter((row: any) => {
      const code = String(row.cbsCode || row.wbsCode || '').trim();
      if (!code) return false;
      return !wbsRows.some((other: any) => {
        const oCode = String(other.cbsCode || other.wbsCode || '').trim();
        return oCode !== code && oCode.startsWith(`${code}.`);
      });
    });
    const sourceWbs = leafWbs.length > 0 ? leafWbs : wbsRows;
    return sourceWbs
      .map((row: any, idx: number) =>
        buildPackageItem({
          id: row.id || `wbs_${idx}`,
          code: String(row.cbsCode || row.wbsCode || `${idx + 1}`),
          title: String(
            row.description || row.cbsTitle || row.wbsTitle || row.title || `ردیف ${idx + 1}`,
          ),
          unit: row.unit,
          quantity: row.quantity ?? row.estimatedQuantity,
          unitPrice: row.unitPrice,
          budget: row.directCostAmount ?? row.allocatedAmount ?? row.budget,
          weightPercent: row.financialWeightPercent ?? row.weightPercent,
          costPlusFeePercent: row.costPlusFeePercent,
          isFeeExempt: row.isFeeExempt,
          costCategory: row.costCategory,
          milestoneCondition: row.milestoneCondition,
          targetDate: row.targetDate || row.baselineEndDate,
          wbsCode: row.wbsCode,
        }),
      )
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  }

  const projEst = (Array.isArray(estimates) ? estimates : []).filter(
    (e) => String(e.projectId || '').trim() === String(projectId).trim() && !(e as any).isArchived,
  );
  return projEst
    .map((e) =>
      buildPackageItem({
        id: e.id,
        code: e.code,
        title: e.description,
        unit: e.unit,
        quantity: e.quantity,
        unitPrice: e.unitPrice,
        budget: Number(e.quantity || 1) * Number(e.unitPrice || 0) || 0,
        weightPercent: e.weightPercent,
      }),
    )
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
};

export const findMatchingBreakdownPackage = (
  packages: BreakdownWorkPackage[],
  codeOrId?: string,
  cbsNodeId?: string,
): BreakdownWorkPackage | undefined => {
  if (!Array.isArray(packages) || packages.length === 0) return undefined;
  const nodeIdStr = String(cbsNodeId || '').trim();
  if (nodeIdStr) {
    const byNode = packages.find((p) => String(p.id) === nodeIdStr);
    if (byNode) return byNode;
  }
  const rawCode = String(codeOrId || '').trim();
  if (!rawCode) return undefined;
  const normTarget = normalizeBoqCode(rawCode);
  return (
    packages.find((p) => p.code === rawCode || p.id === rawCode) ||
    packages.find((p) => normalizeBoqCode(p.code) === normTarget)
  );
};

export const isBreakdownRowPercentBasis = (
  row: Partial<MetreRow>,
  cbsPkg?: { isPercentBased?: boolean },
): boolean => {
  if (row.cbsEntryBasis === 'PERCENT') return true;
  if (row.cbsEntryBasis === 'QUANTITY') return false;
  const u = String(row.unit || '').trim();
  if (u === 'درصد' || u === '%' || u === '٪' || u === 'درصد پیشرفت') {
    return true;
  }
  return Boolean(cbsPkg?.isPercentBased);
};

/**
 * Unified, authoritative Riz Metreh quantity computation engine.
 * Used identically across:
 *  - Inline Minutes builder (activeTab === "minutes")
 *  - Standalone Metre entry form (activeTab === "metre" / MetreEntryForm)
 *
 * Rules:
 *  - If manual partialTotal mode (or CBS breakdown), uses `partialTotal` directly (sign enforced if `isDeduction`).
 *  - In dimensional mode (`count * length * width * height * multiplier`):
 *      * If ALL four dimensions (count, length, width, height) are blank/empty/zero -> returns 0.
 *      * Otherwise, any blank/empty dimension defaults to 1 (so area = L * W with blank H computes L * W, NOT 0!).
 *      * Multiplier defaults to 1; if `isDeduction` is true, sign is strictly negative (`-Math.abs(mult)`).
 *      * Rounded consistently to 3 decimal places.
 */
export const computeMetreRowQuantity = (
  row: Partial<MetreRow>,
  options?: { isBreakdownContract?: boolean },
): {
  count: number;
  length: number;
  width: number;
  height: number;
  multiplier: number;
  isDeduction: boolean;
  partialTotal: number;
} => {
  const isManualOrCbs = Boolean(
    row.isManualPartialTotal || options?.isBreakdownContract,
  );

  const parseOptionalDim = (v: unknown): { hasValue: boolean; num: number } => {
    if (v === undefined || v === null) return { hasValue: false, num: 0 };
    const s = normalizeMinuteDigits(v);
    if (s === '') return { hasValue: false, num: 0 };
    const n = parseFloat(s);
    if (!Number.isFinite(n)) return { hasValue: false, num: 0 };
    return { hasValue: true, num: n };
  };

  const dCount = parseOptionalDim(row.count);
  const dLength = parseOptionalDim(row.length);
  const dWidth = parseOptionalDim(row.width);
  const dHeight = parseOptionalDim(row.height);
  const dMult = parseOptionalDim(row.multiplier);

  const rawMult = dMult.hasValue && dMult.num !== 0 ? dMult.num : 1;
  const isDeduction =
    Boolean(row.isDeduction) ||
    rawMult < 0 ||
    (isManualOrCbs && parseOptionalDim(row.partialTotal).num < 0);

  const effectiveMult = isDeduction ? -Math.abs(rawMult) : Math.abs(rawMult);

  if (isManualOrCbs) {
    const rawPartial = parseOptionalDim(row.partialTotal).num;
    const signedPartial = isDeduction
      ? -Math.abs(rawPartial)
      : rawPartial;
    const rounded = Number(signedPartial.toFixed(3));
    return {
      count: options?.isBreakdownContract ? rounded : 0,
      length: 1,
      width: 1,
      height: 1,
      multiplier: isDeduction ? -1 : 1,
      isDeduction,
      partialTotal: rounded,
    };
  }

  const anyNonZeroDim =
    (dCount.hasValue && dCount.num !== 0) ||
    (dLength.hasValue && dLength.num !== 0) ||
    (dWidth.hasValue && dWidth.num !== 0) ||
    (dHeight.hasValue && dHeight.num !== 0);

  if (!anyNonZeroDim) {
    return {
      count: 0,
      length: 0,
      width: 0,
      height: 0,
      multiplier: effectiveMult,
      isDeduction,
      partialTotal: 0,
    };
  }

  const c = dCount.hasValue && dCount.num !== 0 ? dCount.num : 1;
  const l = dLength.hasValue && dLength.num !== 0 ? dLength.num : 1;
  const w = dWidth.hasValue && dWidth.num !== 0 ? dWidth.num : 1;
  const h = dHeight.hasValue && dHeight.num !== 0 ? dHeight.num : 1;
  const partialTotal = Number((c * l * w * h * effectiveMult).toFixed(3));

  return {
    count: c,
    length: l,
    width: w,
    height: h,
    multiplier: effectiveMult,
    isDeduction,
    partialTotal,
  };
};

/**
 * Multi-discipline aware Estimate lookup:
 * Prefers exact `priceListId` + normalized code match to prevent code collisions
 * across Abnieh / Mechanical / Electrical price lists in multi-discipline contracts.
 */
export const findMatchingEstimateForMetre = (
  estimates: EstimateItem[],
  projectId: string,
  itemCode?: string,
  priceListId?: string,
): EstimateItem | undefined => {
  const normCode = normalizeBoqCode(itemCode);
  if (!normCode) return undefined;

  const activeProjEsts = estimates.filter(
    (e) =>
      String(e.projectId) === String(projectId) &&
      !(e as any).isArchived &&
      (e.code === itemCode || normalizeBoqCode(e.code) === normCode),
  );
  if (activeProjEsts.length === 0) return undefined;

  const cleanPl = String(priceListId || '').trim();
  const hasExplicitPl =
    cleanPl !== '' && cleanPl !== 'all' && cleanPl !== 'default';

  if (hasExplicitPl) {
    const exactPlMatch = activeProjEsts.find(
      (e) => String(e.priceListId || '').trim() === cleanPl,
    );
    if (exactPlMatch) return exactPlMatch;
  }

  return activeProjEsts[0];
};

/**
 * Resolves the contract's policy for unbudgeted items that exist in the attached Base Price Lists.
 * Defaults to strict mode ('REQUIRE_VARIATION_APPROVAL') for full backward compatibility.
 */
export const resolveUnbudgetedBasePriceListPolicy = (
  project?: Project,
): UnbudgetedBasePriceListPolicy => {
  const raw = project?.unitPriceTerms?.unbudgetedBasePriceListPolicy;
  if (
    raw === 'ALLOW_AT_BASE_PRICE_LIST' ||
    raw === 'ALLOW_WITH_ARTICLE29_TRACKING' ||
    raw === 'REQUIRE_VARIATION_APPROVAL'
  ) {
    return raw;
  }
  return 'REQUIRE_VARIATION_APPROVAL';
};

export const isUnbudgetedBasePriceListAllowed = (project?: Project): boolean => {
  const policy = resolveUnbudgetedBasePriceListPolicy(project);
  return (
    policy === 'ALLOW_AT_BASE_PRICE_LIST' ||
    policy === 'ALLOW_WITH_ARTICLE29_TRACKING'
  );
};

export const getUnbudgetedBasePolicyLabel = (
  policy: UnbudgetedBasePriceListPolicy,
): string => {
  switch (policy) {
    case 'ALLOW_AT_BASE_PRICE_LIST':
      return 'مجاز با نرخ فهرست‌بهای پایه و ضرایب پیمان';
    case 'ALLOW_WITH_ARTICLE29_TRACKING':
      return 'مجاز با نرخ فهرست‌بهای پایه (با پایش سقف ۲۵٪ ماده ۲۹)';
    default:
      return 'الزام تصویب در تغییر مقادیر (حالت سخت‌گیرانه)';
  }
};

export interface MatchedBasePriceListResult {
  item: PriceListItem;
  priceList: PriceList;
  unitPrice: number;
}

/**
 * Looks up a BOQ item code across the contract's attached Base Price Lists (`project.priceLists`),
 * preferring an exact `priceListId` match when provided.
 */
export const findMatchingBasePriceListItem = (
  project?: Project,
  itemCode?: string,
  priceListId?: string,
): MatchedBasePriceListResult | undefined => {
  const normCode = normalizeBoqCode(itemCode);
  if (!normCode || !project?.priceLists || project.priceLists.length === 0) {
    return undefined;
  }

  const extractItemPrice = (it: any): number =>
    Number(it?.price ?? it?.unitPrice ?? it?.baha ?? it?.amount ?? 0) || 0;

  const cleanPl = String(priceListId || '').trim();
  const hasExplicitPl =
    cleanPl !== '' && cleanPl !== 'all' && cleanPl !== 'default';

  const orderedLists: PriceList[] = hasExplicitPl
    ? [
        ...project.priceLists.filter(
          (pl) => pl.id === cleanPl || pl.title === cleanPl,
        ),
        ...project.priceLists.filter(
          (pl) => pl.id !== cleanPl && pl.title !== cleanPl,
        ),
      ]
    : project.priceLists;

  for (const pl of orderedLists) {
    const items = Array.isArray(pl.items) ? pl.items : [];
    const found = items.find((it: any) => {
      const candidate = it?.code || it?.rowCode || '';
      return (
        candidate === itemCode || normalizeBoqCode(candidate) === normCode
      );
    });
    if (found) {
      return {
        item: found,
        priceList: pl,
        unitPrice: extractItemPrice(found),
      };
    }
  }

  return undefined;
};

export type MetreRowContractualStatus =
  | 'IN_ESTIMATE'
  | 'APPROVED_VARIATION'
  | 'ALLOWED_BASE_PRICE_LIST'
  | 'UNAPPROVED_NEW_PRICE';

export interface MetreEstimateCapAnalysis {
  matchedEstimate?: EstimateItem;
  matchedBasePriceListItem?: PriceListItem;
  matchedBasePriceListId?: string;
  matchedBasePriceListTitle?: string;
  matchedBasePriceListUnitPrice: number;
  originalContractQty: number;
  revisedEstimateQty: number;
  article29CapQty: number;
  prevExecutedQty: number;
  approvedPrevQty: number;
  inReviewPrevQty: number;
  thisFormQty: number;
  cumulativeQty: number;
  remainingQty: number;
  usagePct: number;
  over100: boolean;
  over125: boolean;
  isNewUnapprovedItem: boolean;
  hasApprovedNewPrice: boolean;
  isAllowedByBasePriceListClause: boolean;
  contractualStatus: MetreRowContractualStatus;
  unbudgetedBasePolicy: UnbudgetedBasePriceListPolicy;
}

const isMinuteRejected = (min?: ProjectMinute): boolean => {
  if (!min) return false;
  const st = String(min.status || '').trim().toUpperCase();
  return st === WorkflowStatus.REJECTED || st === 'REJECTED';
};

const isMinuteEmployerFinalApproved = (min?: ProjectMinute): boolean => {
  if (!min) return false;
  if (min.isSuperseded === true) return false;
  if (min.isFinalFrozen === true) return true;
  const st = String(min.status || '').trim().toUpperCase();
  return (
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    st === WorkflowStatus.APPROVED_FINAL ||
    st === 'APPROVED_BY_EMPLOYER' ||
    st === 'APPROVED_FINAL'
  );
};

const doesMetreMatchBoqKey = (
  m: Partial<MetreRow>,
  normCode: string,
  priceListId?: string,
): boolean => {
  if (normalizeBoqCode(m.itemCode) !== normCode) return false;
  const targetPl = String(priceListId || '').trim();
  const hasExplicitTargetPl =
    targetPl !== '' && targetPl !== 'all' && targetPl !== 'default';
  if (!hasExplicitTargetPl) return true;
  const rowPl = String(m.priceListId || '').trim();
  if (!rowPl || rowPl === 'all' || rowPl === 'default') return true;
  return rowPl === targetPl;
};

/**
 * Computes authoritative BOQ cap, Article 29 125% ceiling, prior execution (excluding REJECTED & archived minutes),
 * and new-price approval status for a single Riz Metreh row.
 */
export const computeEstimateCapAndConsumption = (params: {
  row: Partial<MetreRow>;
  formRows: Array<Partial<MetreRow>>;
  allMetres: MetreRow[];
  minutes: ProjectMinute[];
  estimates: EstimateItem[];
  variations?: VariationOrder[];
  project?: Project;
  projectId: string;
  editingMinuteId?: string | null;
  excludeRowIds?: Set<string>;
}): MetreEstimateCapAnalysis => {
  const {
    row,
    formRows,
    allMetres,
    minutes,
    estimates,
    variations = [],
    project,
    projectId,
    editingMinuteId,
    excludeRowIds,
  } = params;

  const normCode = normalizeBoqCode(row.itemCode);
  const effectivePlId =
    row.priceListId && row.priceListId !== 'all' && row.priceListId !== 'default'
      ? row.priceListId
      : undefined;

  const matchedEstimate = findMatchingEstimateForMetre(
    estimates,
    projectId,
    row.itemCode,
    effectivePlId,
  );
  const resolvedPlId = effectivePlId || matchedEstimate?.priceListId;

  const minuteMap = new Map<string, ProjectMinute>();
  for (const min of minutes) {
    if (String(min.projectId) === String(projectId)) {
      minuteMap.set(min.id, min);
    }
  }

  let approvedPrevQty = 0;
  let inReviewPrevQty = 0;

  if (normCode) {
    for (const m of allMetres) {
      if (String(m.projectId) !== String(projectId)) continue;
      if ((m as any).isArchived) continue;
      if (excludeRowIds && m.id && excludeRowIds.has(m.id)) continue;
      if (editingMinuteId && m.minuteId === editingMinuteId) continue;
      if (!doesMetreMatchBoqKey(m, normCode, resolvedPlId)) continue;

      const parentMin = m.minuteId ? minuteMap.get(m.minuteId) : undefined;
      if (
        parentMin &&
        ((parentMin as any).isArchived ||
          parentMin.isSuperseded === true ||
          isMinuteRejected(parentMin))
      ) {
        continue;
      }

      const qty = Number(m.partialTotal) || 0;
      if (isMinuteEmployerFinalApproved(parentMin)) {
        approvedPrevQty += qty;
      } else {
        inReviewPrevQty += qty;
      }
    }
  }

  const prevExecutedQty = Number((approvedPrevQty + inReviewPrevQty).toFixed(3));

  const thisFormQty = normCode
    ? Number(
        formRows
          .filter((r) => doesMetreMatchBoqKey(r, normCode, resolvedPlId))
          .reduce((sum, r) => sum + computeMetreRowQuantity(r).partialTotal, 0)
          .toFixed(3),
      )
    : 0;

  const revisedEstimateQty = matchedEstimate
    ? Number(matchedEstimate.quantity || 0)
    : 0;
  const originalContractQty = matchedEstimate
    ? Number(
        matchedEstimate.originalContractQty !== undefined
          ? matchedEstimate.originalContractQty
          : matchedEstimate.quantity || 0,
      )
    : 0;

  const baseForArticle29 =
    originalContractQty > 0 ? originalContractQty : revisedEstimateQty;
  const article29CapQty = Number((baseForArticle29 * 1.25).toFixed(3));

  const cumulativeQty = Number((prevExecutedQty + thisFormQty).toFixed(3));
  const capRef = revisedEstimateQty > 0 ? revisedEstimateQty : originalContractQty;
  const remainingQty = Number((capRef - cumulativeQty).toFixed(3));
  const usagePct = capRef > 0 ? (cumulativeQty / capRef) * 100 : 0;

  // Check if STARRED / INVOICE / unbudgeted row has an approved new price via Estimate or Approved Variation Order
  const itemType = String(row.itemType || matchedEstimate?.itemType || 'NORMAL').toUpperCase();
  const isStarredOrInvoice = itemType === 'STARRED' || itemType === 'INVOICE';

  const hasApprovedVariationForCode =
    normCode !== '' &&
    variations.some((v) => {
      if (String(v.projectId) !== String(projectId)) return false;
      const vStatus = String(v.status || '').toUpperCase();
      const vApproved =
        Boolean(v.isFinalFrozen) ||
        vStatus === WorkflowStatus.APPROVED_BY_EMPLOYER ||
        vStatus === WorkflowStatus.APPROVED_FINAL ||
        vStatus === 'APPROVED';
      if (!vApproved) return false;
      return (v.items || []).some(
        (vi) => normalizeBoqCode(vi.code) === normCode,
      );
    });

  const estIsApproved = Boolean(
    matchedEstimate &&
      (matchedEstimate.isFinalFrozen ||
        matchedEstimate.isContractBaseline ||
        String(matchedEstimate.status || '').toUpperCase() ===
          WorkflowStatus.APPROVED_BY_EMPLOYER ||
        String(matchedEstimate.status || '').toUpperCase() ===
          WorkflowStatus.APPROVED_FINAL ||
        Boolean(matchedEstimate.addedViaVariationId) ||
        Boolean(matchedEstimate.priceAnalysisRef)),
  );

  const unbudgetedBasePolicy = resolveUnbudgetedBasePriceListPolicy(project);
  const basePriceListMatch =
    !matchedEstimate && !isStarredOrInvoice && normCode
      ? findMatchingBasePriceListItem(project, row.itemCode, effectivePlId)
      : undefined;

  const isAllowedByBasePriceListClause = Boolean(
    basePriceListMatch &&
      (unbudgetedBasePolicy === 'ALLOW_AT_BASE_PRICE_LIST' ||
        unbudgetedBasePolicy === 'ALLOW_WITH_ARTICLE29_TRACKING'),
  );

  const hasApprovedNewPrice = estIsApproved || hasApprovedVariationForCode;
  const isNewUnapprovedItem =
    Boolean(normCode) &&
    ((isStarredOrInvoice && !hasApprovedNewPrice) ||
      (!matchedEstimate &&
        !hasApprovedVariationForCode &&
        !isAllowedByBasePriceListClause));

  const contractualStatus: MetreRowContractualStatus = matchedEstimate
    ? isStarredOrInvoice && !hasApprovedNewPrice
      ? 'UNAPPROVED_NEW_PRICE'
      : 'IN_ESTIMATE'
    : hasApprovedVariationForCode
      ? 'APPROVED_VARIATION'
      : isAllowedByBasePriceListClause
        ? 'ALLOWED_BASE_PRICE_LIST'
        : 'UNAPPROVED_NEW_PRICE';

  return {
    matchedEstimate,
    matchedBasePriceListItem: basePriceListMatch?.item,
    matchedBasePriceListId: basePriceListMatch?.priceList?.id,
    matchedBasePriceListTitle: basePriceListMatch?.priceList
      ? `${basePriceListMatch.priceList.title}${basePriceListMatch.priceList.year ? ` (${basePriceListMatch.priceList.year})` : ''}`
      : undefined,
    matchedBasePriceListUnitPrice: basePriceListMatch?.unitPrice ?? 0,
    originalContractQty,
    revisedEstimateQty,
    article29CapQty,
    prevExecutedQty,
    approvedPrevQty: Number(approvedPrevQty.toFixed(3)),
    inReviewPrevQty: Number(inReviewPrevQty.toFixed(3)),
    thisFormQty,
    cumulativeQty,
    remainingQty,
    usagePct,
    over100: capRef > 0 && cumulativeQty > capRef,
    over125:
      (article29CapQty > 0 && cumulativeQty > article29CapQty) ||
      (capRef > 0 && usagePct > 125),
    isNewUnapprovedItem,
    hasApprovedNewPrice,
    isAllowedByBasePriceListClause,
    contractualStatus,
    unbudgetedBasePolicy,
  };
};

/**
 * Returns whether unapproved new-price / unbudgeted items should be held back
 * from payable Statement totals until approved in a Variation Order (defaults to true).
 */
export const isBlockUnapprovedNewPricesInStatementsEnabled = (
  project?: Project,
): boolean => {
  return project?.unitPriceTerms?.blockUnapprovedNewPricesInStatements !== false;
};

/**
 * Lightweight, authoritative check whether a MetreRow lacks contractual price approval
 * (neither in approved BOQ estimate, nor approved Variation Order, nor allowed by Base Price List clause).
 */
export const isMetreRowUnapprovedNewPrice = (params: {
  row: Partial<MetreRow>;
  estimates: EstimateItem[];
  variations?: VariationOrder[];
  project?: Project;
  projectId: string;
}): boolean => {
  const { row, estimates, variations = [], project, projectId } = params;
  const normCode = normalizeBoqCode(row.itemCode);
  if (!normCode) return false;

  const effectivePlId =
    row.priceListId && row.priceListId !== 'all' && row.priceListId !== 'default'
      ? row.priceListId
      : undefined;

  const matchedEstimate = findMatchingEstimateForMetre(
    estimates,
    projectId,
    row.itemCode,
    effectivePlId,
  );
  const itemType = String(
    row.itemType || matchedEstimate?.itemType || 'NORMAL',
  ).toUpperCase();
  const isStarredOrInvoice = itemType === 'STARRED' || itemType === 'INVOICE';

  const hasApprovedVariationForCode = variations.some((v) => {
    if (!v || (v as any).isArchived === true) return false;
    if (String(v.projectId) !== String(projectId)) return false;
    const vStatus = String(v.status || '').trim().toUpperCase();
    const vApproved =
      Boolean(v.isFinalFrozen) ||
      vStatus === WorkflowStatus.APPROVED_FINAL ||
      vStatus === 'FINAL_APPROVED';
    if (!vApproved) return false;
    return (v.items || []).some((vi) => normalizeBoqCode(vi.code) === normCode);
  });

  const estIsApproved = Boolean(
    matchedEstimate &&
      (matchedEstimate.isFinalFrozen ||
        matchedEstimate.isContractBaseline ||
        String(matchedEstimate.status || '').toUpperCase() ===
          WorkflowStatus.APPROVED_BY_EMPLOYER ||
        String(matchedEstimate.status || '').toUpperCase() ===
          WorkflowStatus.APPROVED_FINAL ||
        Boolean(matchedEstimate.addedViaVariationId) ||
        Boolean(matchedEstimate.priceAnalysisRef)),
  );

  const hasApprovedNewPrice = estIsApproved || hasApprovedVariationForCode;

  if (isStarredOrInvoice) {
    return !hasApprovedNewPrice;
  }

  if (matchedEstimate || hasApprovedVariationForCode) {
    return false;
  }

  const isAllowedByBaseClause =
    isUnbudgetedBasePriceListAllowed(project) &&
    Boolean(findMatchingBasePriceListItem(project, row.itemCode, effectivePlId));

  return !isAllowedByBaseClause;
};

export interface QcDocumentOption {
  refCode: string;
  label: string;
  type: 'INSPECTION' | 'LAB_TEST';
  status: string;
  location?: string;
}

export interface MinuteQcAlertSummary {
  openNcrs: NonConformanceReport[];
  openHoldPoints: QCInspection[];
  failedLabTests: QCLabTest[];
  qcDocumentOptions: QcDocumentOption[];
  hasAlerts: boolean;
  hasCriticalHiddenWorkBlock: boolean;
}

const safeLoadArray = <T,>(key: string): T[] => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/**
 * Evaluates live Quality Control alerts (open NCRs, unapproved Hold Points, failed lab tests)
 * related to a minute's location, linked Work Permit, or BOQ item codes,
 * and returns selectable project QC reference documents for the Minutes modal.
 */
export const evaluateMinuteQcAlerts = (params: {
  projectId: string;
  minuteId?: string | null;
  minuteNumber?: string;
  minuteCategory?: string;
  location?: string;
  linkedPermitId?: string;
  boqCodes: string[];
}): MinuteQcAlertSummary => {
  const {
    projectId,
    minuteId,
    minuteNumber,
    minuteCategory,
    location,
    linkedPermitId,
    boqCodes,
  } = params;

  const inspections = safeLoadArray<QCInspection>('hamyar_qc_inspections').filter(
    (i) => i && String(i.projectId) === String(projectId),
  );
  const ncrs = safeLoadArray<NonConformanceReport>('hamyar_qc_ncrs').filter(
    (n) => n && String(n.projectId) === String(projectId),
  );
  const labTests = safeLoadArray<QCLabTest>('hamyar_qc_lab_tests').filter(
    (t) => t && String(t.projectId) === String(projectId),
  );

  const normCodes = new Set(boqCodes.map(normalizeBoqCode).filter(Boolean));
  const normLoc = String(location || '').trim().toLowerCase();
  const normMinNum = normalizeMinuteDigits(minuteNumber || '').toLowerCase();

  const matchesContext = (rec: {
    linkedMinuteId?: string;
    linkedMinuteNumber?: string;
    linkedPermitId?: string;
    linkedPermitNumber?: string;
    location?: string;
    sampleLocation?: string;
    boqItemCode?: string;
    relatedBoqCodes?: string[];
  }): boolean => {
    if (minuteId && rec.linkedMinuteId && rec.linkedMinuteId === minuteId) return true;
    if (
      normMinNum &&
      rec.linkedMinuteNumber &&
      normalizeMinuteDigits(rec.linkedMinuteNumber).toLowerCase() === normMinNum
    ) {
      return true;
    }
    if (linkedPermitId && rec.linkedPermitId && rec.linkedPermitId === linkedPermitId) return true;
    if (linkedPermitId && rec.linkedPermitNumber && rec.linkedPermitNumber === linkedPermitId) {
      return true;
    }
    if (rec.boqItemCode && normCodes.has(normalizeBoqCode(rec.boqItemCode))) return true;
    if (
      Array.isArray(rec.relatedBoqCodes) &&
      rec.relatedBoqCodes.some((c) => normCodes.has(normalizeBoqCode(c)))
    ) {
      return true;
    }
    const rLoc = String(rec.location || rec.sampleLocation || '').trim().toLowerCase();
    if (
      normLoc &&
      normLoc.length >= 3 &&
      rLoc &&
      (rLoc.includes(normLoc) || normLoc.includes(rLoc))
    ) {
      return true;
    }
    return false;
  };

  const openNcrs = ncrs.filter((n) => {
    const st = String(n.status || '').toUpperCase();
    const isClosed = st === 'CLOSED' || st === 'RESOLVED' || Boolean(n.closedDate);
    if (isClosed) return false;
    return matchesContext(n as any);
  });

  const openHoldPoints = inspections.filter((insp) => {
    const isHold =
      insp.itpPointType === 'HOLD' ||
      Boolean((insp as any).isHoldPoint) ||
      String((insp as any).inspectionPointType || '').toUpperCase() === 'HOLD_POINT';
    const st = String(insp.status || '').toUpperCase();
    const wf = String(insp.workflowStatus || '').toUpperCase();
    const isPassed =
      st === 'PASSED' ||
      st === 'APPROVED' ||
      Boolean(insp.isFinalFrozen) ||
      wf === WorkflowStatus.APPROVED_BY_EMPLOYER ||
      wf === WorkflowStatus.APPROVED_FINAL;
    if (!isHold || isPassed) return false;
    return matchesContext(insp as any);
  });

  const failedLabTests = labTests.filter((t) => {
    const comp = String(t.complianceStatus || '').toUpperCase();
    const isFailed =
      comp === 'NON_COMPLIANT' ||
      (comp === '' && t.isCompliant === false);
    if (!isFailed) return false;
    return matchesContext(t as any);
  });

  const qcDocumentOptions: QcDocumentOption[] = [
    ...inspections.map((insp) => {
      const refCode = String(insp.rfiNumber || (insp as any).number || insp.id);
      const title = String(insp.title || 'بازرسی فنی');
      return {
        refCode,
        label: `بازرسی ${refCode} — ${title}${insp.location ? ` (${insp.location})` : ''}`,
        type: 'INSPECTION' as const,
        status: String(insp.status || insp.workflowStatus || ''),
        location: insp.location,
      };
    }),
    ...labTests.map((t) => {
      const refCode = String(t.testNumber || (t as any).reportNumber || t.id);
      const title = String(t.testType || t.labName || 'آزمایشگاه');
      return {
        refCode,
        label: `آزمایش ${refCode} — ${title}${t.sampleLocation ? ` (${t.sampleLocation})` : ''}`,
        type: 'LAB_TEST' as const,
        status: String(t.complianceStatus || (t.isCompliant ? 'COMPLIANT' : 'NON_COMPLIANT')),
        location: t.sampleLocation,
      };
    }),
  ];

  const hasAlerts =
    openNcrs.length > 0 || openHoldPoints.length > 0 || failedLabTests.length > 0;
  const hasCriticalHiddenWorkBlock =
    minuteCategory === 'HIDDEN_WORK' && hasAlerts;

  return {
    openNcrs,
    openHoldPoints,
    failedLabTests,
    qcDocumentOptions,
    hasAlerts,
    hasCriticalHiddenWorkBlock,
  };
};

export interface ParsedRizMetrehExcelResult {
  rows: Array<Partial<MetreRow> & { id: string }>;
  skippedCount: number;
  unmatchedCodes: string[];
  basePriceListMatchedCodes: string[];
}

/**
 * Downloads a clean RTL Persian Excel template for importing Riz Metreh rows
 * directly into a Minute or standalone Metre form.
 */
export const downloadRizMetrehSampleExcel = (
  projectName?: string,
  isBreakdownContract?: boolean,
  contractType?: string,
): void => {
  const wb = XLSX.utils.book_new();
  const normContractType = String(contractType || '').toUpperCase();
  const isLumpSum = isBreakdownContract && normContractType === 'LUMP_SUM';
  const isCostPlus = isBreakdownContract && normContractType === 'COST_PLUS';

  const data = isLumpSum
    ? [
        [
          'کد مرحله پرداخت (CBS)',
          'شرح مرحله / مایلستون اجرایی',
          'واحد',
          'درصد پیشرفت / مقدار',
          'شماره صورت‌جلسه تحویل / موقعیت',
        ],
        ['1.1', 'تکمیل فونداسیون و تحویل گیت مرحله اول', 'درصد', 25, 'بلوک A - تایید آزمایش مقاومت بتن'],
        ['1.2', 'اجرای اسکلت طبقه همکف مطابق نقشه مصوب', 'درصد', 15, 'محور A تا D - تحویل مرحله‌ای'],
      ]
    : isCostPlus
      ? [
          [
            'کد سرفصل هزینه (CBS)',
            'شرح هزینه مستقیم قابل بازپرداخت',
            'واحد',
            'درصد هزینه / مقدار',
            'شماره فاکتور / سند مثبته و موقعیت',
          ],
          ['2.1', 'خرید مصالح مصرفی کارگاه طبق فاکتور مثبته', 'درصد', 10, 'فاکتور شماره ۱۴۰۴-۲۰۸ - انبار کارگاه'],
          ['2.2', 'دستمزد اکیپ اجرایی و پیمانکار جزء دوره', 'درصد', 15, 'صورت‌حساب شماره ۱۴۰۴-۳۱۲ - جبهه شمالی'],
        ]
      : isBreakdownContract
        ? [
            [
              'کد بسته کاری (CBS)',
              'شرح عملیات / توضیح موضعی',
              'واحد',
              'مقدار / درصد پیشرفت',
              'محل / جبهه کاری',
            ],
            ['1.1', 'تکمیل فونداسیون بلوک A', 'درصد', 15, 'بلوک A - تراز زیرزمین'],
            ['1.2', 'اجرای ستون‌های طبقه همکف', 'مترمکعب', 42.5, 'محور A تا D'],
          ]
        : [
            [
              'کد آیتم',
              'شرح آیتم / توضیح موضعی',
              'واحد',
              'تعداد',
              'طول',
              'عرض',
              'ارتفاع',
              'ضریب',
              'کسورات (بله/خیر)',
              'مقدار دستی',
              'بهای واحد (ریال)',
              'شرح جزئی / محل',
            ],
            [
              '010101',
              'گودبرداری در زمین‌های دج با ماشین‌آلات',
              'مترمکعب',
              1,
              25,
              12,
              2.4,
              1,
              'خیر',
              '',
              '',
              'ضلع شمالی محور 1-4',
            ],
            [
              '010101',
              'کسر رمپ ورودی از حجم گودبرداری',
              'مترمکعب',
              1,
              8,
              3.5,
              1.2,
              1,
              'بله',
              '',
              '',
              'رمپ ضلع شرقی',
            ],
            [
              '080102',
              'بتن‌ریزی فونداسیون با بتن آماده C25',
              'مترمکعب',
              4,
              6,
              2.5,
              0.6,
              1,
              'خیر',
              '',
              '',
              'شالوده محور B',
            ],
          ];

  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!views'] = [{ rightToLeft: true }];
  ws['!cols'] = isBreakdownContract
    ? [{ wch: 24 }, { wch: 40 }, { wch: 12 }, { wch: 22 }, { wch: 32 }]
    : [
        { wch: 14 },
        { wch: 38 },
        { wch: 12 },
        { wch: 10 },
        { wch: 10 },
        { wch: 10 },
        { wch: 10 },
        { wch: 10 },
        { wch: 16 },
        { wch: 14 },
        { wch: 18 },
        { wch: 26 },
      ];

  const sheetTitle = isLumpSum
    ? 'نمونه_مراحل_سرجمع'
    : isCostPlus
      ? 'نمونه_هزینه_مدیریت_پیمان'
      : isBreakdownContract
        ? 'نمونه_کارکرد_CBS'
        : 'نمونه_ریزمتره';

  XLSX.utils.book_append_sheet(wb, ws, sheetTitle);
  const safeProj = String(projectName || 'پروژه')
    .replace(/[\\/:*?"<>|]/g, '_')
    .slice(0, 32);
  XLSX.writeFile(wb, `${sheetTitle}_${safeProj}.xlsx`);
};

const normalizeHeaderCell = (val: unknown): string =>
  normalizeMinuteDigits(val)
    .toLowerCase()
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[\u200c\s_\-()/:.]+/g, '');

const parseNumericCell = (val: unknown): number | undefined => {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
  const cleaned = normalizeMinuteDigits(val)
    .replace(/[,،\s]/g, '')
    .replace(/٫/g, '.');
  if (!cleaned) return undefined;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : undefined;
};

const parseDeductionFlag = (val: unknown): boolean => {
  if (typeof val === 'boolean') return val;
  const norm = normalizeHeaderCell(val);
  return (
    norm === 'بله' ||
    norm === 'yes' ||
    norm === 'true' ||
    norm === '1' ||
    norm === '-' ||
    norm.includes('کسر') ||
    norm.includes('منفی')
  );
};

/**
 * Parses an uploaded Excel (.xlsx / .xls / .csv) Riz Metreh workbook into standardized
 * MetreRow drafts enriched against the project's Contract Estimates and computed via
 * the unified `computeMetreRowQuantity` engine.
 */
export const parseRizMetrehExcelFile = async (
  file: File,
  params: {
    estimates: EstimateItem[];
    projectId: string;
    project?: Project;
    isBreakdownContract?: boolean;
    cbsNodes?: any[];
  },
): Promise<ParsedRizMetrehExcelResult> => {
  const { estimates, projectId, project } = params;
  const isBreakdownContract = Boolean(params.isBreakdownContract || isBreakdownProjectType(project));
  let resolvedCbsNodes = params.cbsNodes;
  if (isBreakdownContract && !resolvedCbsNodes && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem('hamyar_cbs_nodes');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) resolvedCbsNodes = parsed;
      }
    } catch {
      resolvedCbsNodes = [];
    }
  }
  const breakdownPackages = isBreakdownContract
    ? buildBreakdownWorkPackages({
        project,
        projectId,
        cbsNodes: resolvedCbsNodes || [],
        estimates,
      })
    : [];
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { rows: [], skippedCount: 0, unmatchedCodes: [], basePriceListMatchedCodes: [] };
  }
  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length === 0) {
    return { rows: [], skippedCount: 0, unmatchedCodes: [], basePriceListMatchedCodes: [] };
  }

  // Locate header row within the first 8 rows
  type ColKey =
    | 'itemCode'
    | 'description'
    | 'unit'
    | 'count'
    | 'length'
    | 'width'
    | 'height'
    | 'multiplier'
    | 'isDeduction'
    | 'partialTotal'
    | 'unitPrice'
    | 'locationNote';

  const detectCol = (h: string): ColKey | null => {
    if (!h) return null;
    if (
      h.includes('کدآیتم') ||
      h.includes('کدردیف') ||
      h.includes('شمارهردیف') ||
      h.includes('کدفهرست') ||
      h.includes('کدبسته') ||
      h.includes('کدمرحله') ||
      h.includes('کدسرفصل') ||
      h === 'کد' ||
      h === 'code' ||
      h === 'itemcode' ||
      h === 'boqcode'
    ) {
      return 'itemCode';
    }
    if (
      h.includes('شرحجزئی') ||
      h.includes('توضیحموضعی') ||
      h.includes('محل') ||
      h.includes('موقعیت') ||
      h.includes('جبههکاری') ||
      h.includes('شمارهفاکتور') ||
      h.includes('سندمثبته') ||
      h.includes('شمارهصورتجلسهتحویل') ||
      h === 'location' ||
      h === 'locationnote'
    ) {
      return 'locationNote';
    }
    if (
      h.includes('شرح') ||
      h.includes('عنوان') ||
      h.includes('توضیح') ||
      h === 'description' ||
      h === 'title'
    ) {
      return 'description';
    }
    if (h.includes('واحد') || h === 'unit') return 'unit';
    if (h.includes('تعداد') || h === 'count' || h === 'qtycount' || h === 'n') {
      return 'count';
    }
    if (h.includes('طول') || h === 'length' || h === 'l') return 'length';
    if (h.includes('عرض') || h === 'width' || h === 'w') return 'width';
    if (h.includes('ارتفاع') || h.includes('ضخامت') || h === 'height' || h === 'h') {
      return 'height';
    }
    if (h.includes('ضریب') || h === 'multiplier' || h === 'factor') {
      return 'multiplier';
    }
    if (
      h.includes('کسورات') ||
      h.includes('کسرجزء') ||
      h.includes('منفی') ||
      h === 'deduction' ||
      h === 'isdeduction'
    ) {
      return 'isDeduction';
    }
    if (
      h.includes('بهایواحد') ||
      h.includes('قیمتواحد') ||
      h === 'فی' ||
      h === 'unitprice' ||
      h === 'price'
    ) {
      return 'unitPrice';
    }
    if (
      h.includes('مقداردستی') ||
      h.includes('جمعجزء') ||
      h.includes('مقدارکارکرد') ||
      h.includes('درصدپیشرفت') ||
      h.includes('درصدهزینه') ||
      h.includes('مبلغهزینه') ||
      h.includes('مقدار') ||
      h === 'partialtotal' ||
      h === 'total' ||
      h === 'quantity'
    ) {
      return 'partialTotal';
    }
    return null;
  };

  let headerRowIdx = -1;
  let colMap: Partial<Record<ColKey, number>> = {};

  for (let r = 0; r < Math.min(8, matrix.length); r++) {
    const candidate = matrix[r] || [];
    const found: Partial<Record<ColKey, number>> = {};
    candidate.forEach((cell, cIdx) => {
      const key = detectCol(normalizeHeaderCell(cell));
      if (key && found[key] === undefined) {
        found[key] = cIdx;
      }
    });
    if (
      found.itemCode !== undefined ||
      (found.description !== undefined &&
        (found.count !== undefined ||
          found.length !== undefined ||
          found.partialTotal !== undefined))
    ) {
      headerRowIdx = r;
      colMap = found;
      break;
    }
  }

  // Fallback positional mapping if no headers matched
  if (headerRowIdx === -1) {
    headerRowIdx = -1;
    colMap = isBreakdownContract
      ? { itemCode: 0, description: 1, unit: 2, partialTotal: 3, locationNote: 4 }
      : {
          itemCode: 0,
          description: 1,
          unit: 2,
          count: 3,
          length: 4,
          width: 5,
          height: 6,
          multiplier: 7,
          isDeduction: 8,
          partialTotal: 9,
          unitPrice: 10,
          locationNote: 11,
        };
  }

  const rows: Array<Partial<MetreRow> & { id: string }> = [];
  const unmatchedSet = new Set<string>();
  const basePriceListMatchedSet = new Set<string>();
  let skippedCount = 0;

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rawRow = matrix[r] || [];
    const getCell = (k: ColKey) =>
      colMap[k] !== undefined ? rawRow[colMap[k]!] : undefined;

    const itemCode = normalizeMinuteDigits(getCell('itemCode') ?? '').trim();
    const rawDesc = String(getCell('description') ?? '').trim();
    const rawUnit = String(getCell('unit') ?? '').trim();
    const locationNote = String(getCell('locationNote') ?? '').trim();

    if (!itemCode && !rawDesc) {
      skippedCount += 1;
      continue;
    }

    const matchedEst = !isBreakdownContract
      ? findMatchingEstimateForMetre(estimates, projectId, itemCode)
      : undefined;

    const matchedCbsPkg = isBreakdownContract
      ? findMatchingBreakdownPackage(breakdownPackages, itemCode)
      : undefined;

    const matchedBasePl =
      !isBreakdownContract && !matchedEst && itemCode
        ? findMatchingBasePriceListItem(project, itemCode)
        : undefined;

    if (itemCode) {
      if (isBreakdownContract) {
        if (!matchedCbsPkg) {
          unmatchedSet.add(itemCode);
        }
      } else if (!matchedEst) {
        if (matchedBasePl && isUnbudgetedBasePriceListAllowed(project)) {
          basePriceListMatchedSet.add(itemCode);
        } else {
          unmatchedSet.add(itemCode);
        }
      }
    }

    const numCount = parseNumericCell(getCell('count'));
    const numLength = parseNumericCell(getCell('length'));
    const numWidth = parseNumericCell(getCell('width'));
    const numHeight = parseNumericCell(getCell('height'));
    const numMult = parseNumericCell(getCell('multiplier'));
    const numManual = parseNumericCell(getCell('partialTotal'));
    const numUnitPrice = parseNumericCell(getCell('unitPrice'));

    const hasExplicitDim =
      (numCount !== undefined && numCount !== 0) ||
      (numLength !== undefined && numLength !== 0) ||
      (numWidth !== undefined && numWidth !== 0) ||
      (numHeight !== undefined && numHeight !== 0);

    const isManualPartialTotal = Boolean(
      isBreakdownContract || (numManual !== undefined && !hasExplicitDim),
    );
    const isDeductionFlag =
      parseDeductionFlag(getCell('isDeduction')) ||
      (numMult !== undefined && numMult < 0) ||
      (isManualPartialTotal && numManual !== undefined && numManual < 0);

    const rawUnitNorm = rawUnit.trim();
    const excelExplicitPercent =
      rawUnitNorm === 'درصد' ||
      rawUnitNorm === '%' ||
      rawUnitNorm === '٪' ||
      rawUnitNorm === 'درصد پیشرفت';
    const cbsEntryBasis: 'PERCENT' | 'QUANTITY' | undefined = isBreakdownContract
      ? excelExplicitPercent
        ? 'PERCENT'
        : rawUnitNorm && rawUnitNorm !== '---'
          ? 'QUANTITY'
          : matchedCbsPkg
            ? matchedCbsPkg.isPercentBased
              ? 'PERCENT'
              : 'QUANTITY'
            : 'PERCENT'
      : undefined;

    const cbsUnitPrice =
      isBreakdownContract && matchedCbsPkg
        ? cbsEntryBasis === 'PERCENT'
          ? matchedCbsPkg.pctUnitPrice
          : matchedCbsPkg.qtyUnitPrice
        : undefined;

    const draft: Partial<MetreRow> = {
      itemCode,
      cbsNodeId: matchedCbsPkg?.id,
      cbsEntryBasis,
      priceListId: matchedEst?.priceListId || matchedBasePl?.priceList?.id,
      description:
        rawDesc ||
        matchedCbsPkg?.description ||
        matchedEst?.description ||
        matchedBasePl?.item?.description ||
        '',
      unit:
        rawUnit ||
        (isBreakdownContract
          ? cbsEntryBasis === 'PERCENT'
            ? 'درصد'
            : matchedCbsPkg?.rawUnit || 'درصد'
          : matchedEst?.unit || matchedBasePl?.item?.unit || ''),
      locationNote: locationNote || undefined,
      count: numCount ?? (hasExplicitDim ? 1 : 0),
      length: numLength ?? (hasExplicitDim ? 1 : 0),
      width: numWidth ?? (hasExplicitDim ? 1 : 0),
      height: numHeight ?? (hasExplicitDim ? 1 : 0),
      multiplier: numMult ?? (isDeductionFlag ? -1 : 1),
      isDeduction: isDeductionFlag,
      isManualPartialTotal,
      partialTotal: isManualPartialTotal ? numManual ?? 0 : 0,
      unitPrice:
        numUnitPrice ??
        cbsUnitPrice ??
        matchedEst?.unitPrice ??
        matchedBasePl?.unitPrice ??
        0,
      itemType: matchedEst?.itemType || 'NORMAL',
      independentCoefficient: matchedEst?.independentCoefficient ?? 1,
    };

    const computed = computeMetreRowQuantity(draft, { isBreakdownContract });
    rows.push({
      ...draft,
      id: `xls_${Date.now().toString(36)}_${r}_${Math.random().toString(36).slice(2, 6)}`,
      count: isManualPartialTotal
        ? isBreakdownContract
          ? computed.partialTotal
          : 0
        : computed.count,
      length: isManualPartialTotal ? 1 : computed.length,
      width: isManualPartialTotal ? 1 : computed.width,
      height: isManualPartialTotal ? 1 : computed.height,
      multiplier: computed.multiplier,
      isDeduction: computed.isDeduction,
      partialTotal: computed.partialTotal,
      contractorTotal: isBreakdownContract ? computed.partialTotal : undefined,
    });
  }

  return {
    rows,
    skippedCount,
    unmatchedCodes: Array.from(unmatchedSet),
    basePriceListMatchedCodes: Array.from(basePriceListMatchedSet),
  };
};

export interface BreakdownPackageGovernanceSummary {
  packageId: string;
  code: string;
  description: string;
  approvedPrevRatio: number;
  inReviewPrevRatio: number;
  currentRatio: number;
  cumulativeRatio: number;
  cumulativePct: number;
  budget: number;
  currentAmount: number;
  cumulativeAmount: number;
  isOverCap: boolean;
}

export interface BreakdownMinuteGovernanceResult {
  packageSummaries: BreakdownPackageGovernanceSummary[];
  overCapPackages: BreakdownPackageGovernanceSummary[];
  unmatchedCodes: string[];
  hasOverCap: boolean;
  hasUnmatched: boolean;
  totalCurrentAmount: number;
  totalContractBudget: number;
}

export const evaluateBreakdownMinuteGovernance = (params: {
  formRows: Partial<MetreRow>[];
  allMetres: MetreRow[];
  minutes: ProjectMinute[];
  packages: BreakdownWorkPackage[];
  projectId: string;
  editingMinuteId?: string;
}): BreakdownMinuteGovernanceResult => {
  const { formRows, allMetres, minutes, packages, projectId, editingMinuteId } = params;
  const pkgList = Array.isArray(packages) ? packages : [];
  const pkgById = new Map<string, BreakdownWorkPackage>(pkgList.map((p) => [p.id, p]));

  const minMap = new Map<string, ProjectMinute>();
  (Array.isArray(minutes) ? minutes : []).forEach((m) => {
    if (m && m.projectId === projectId) minMap.set(m.id, m);
  });

  const rowToRatio = (row: Partial<MetreRow>, pkg: BreakdownWorkPackage): number => {
    const qty = Number(
      row.employerTotal ?? row.consultantTotal ?? row.contractorTotal ?? row.partialTotal ?? 0,
    );
    if (!Number.isFinite(qty) || qty === 0) return 0;
    const isPct = isBreakdownRowPercentBasis(row, pkg);
    return isPct ? qty / 100 : qty / Math.max(pkg.targetQty || 1, 1e-6);
  };

  const approvedPrevMap = new Map<string, number>();
  const inReviewPrevMap = new Map<string, number>();

  (Array.isArray(allMetres) ? allMetres : []).forEach((m) => {
    if (!m || m.projectId !== projectId || (m as any).isArchived) return;
    if (editingMinuteId && m.minuteId === editingMinuteId) return;
    const min = m.minuteId ? minMap.get(m.minuteId) : undefined;
    if (min) {
      if ((min as any).isArchived || min.isSuperseded) return;
      if (min.status === WorkflowStatus.REJECTED) return;
    }
    const pkg = findMatchingBreakdownPackage(pkgList, m.itemCode, m.cbsNodeId);
    if (!pkg) return;
    const r = rowToRatio(m, pkg);
    if (r === 0) return;

    const isApproved = Boolean(
      min &&
        (min.isFinalFrozen === true ||
          min.status === WorkflowStatus.APPROVED_FINAL ||
          min.status === WorkflowStatus.APPROVED_BY_EMPLOYER),
    );
    if (isApproved) {
      approvedPrevMap.set(pkg.id, (approvedPrevMap.get(pkg.id) || 0) + r);
    } else {
      inReviewPrevMap.set(pkg.id, (inReviewPrevMap.get(pkg.id) || 0) + r);
    }
  });

  const currentRatioMap = new Map<string, number>();
  const unmatchedSet = new Set<string>();
  const activePkgIds = new Set<string>();

  (Array.isArray(formRows) ? formRows : []).forEach((row) => {
    if (!row || (row as any).isArchived) return;
    const pkg = findMatchingBreakdownPackage(pkgList, row.itemCode, row.cbsNodeId);
    if (!pkg) {
      const code = String(row.itemCode || row.description || '').trim();
      if (code) unmatchedSet.add(code);
      return;
    }
    activePkgIds.add(pkg.id);
    const r = rowToRatio(row, pkg);
    currentRatioMap.set(pkg.id, (currentRatioMap.get(pkg.id) || 0) + r);
  });

  let totalCurrentAmount = 0;
  const packageSummaries: BreakdownPackageGovernanceSummary[] = [];

  activePkgIds.forEach((pkgId) => {
    const pkg = pkgById.get(pkgId);
    if (!pkg) return;
    const approvedPrevRatio = approvedPrevMap.get(pkgId) || 0;
    const inReviewPrevRatio = inReviewPrevMap.get(pkgId) || 0;
    const currentRatio = currentRatioMap.get(pkgId) || 0;
    const cumulativeRatio = approvedPrevRatio + inReviewPrevRatio + currentRatio;
    const cumulativePct = cumulativeRatio * 100;
    const budget = Number(pkg.budget || 0);
    const currentAmount = currentRatio * budget;
    const cumulativeAmount = cumulativeRatio * budget;
    const isOverCap = cumulativeRatio > 1.0001;
    totalCurrentAmount += currentAmount;

    packageSummaries.push({
      packageId: pkg.id,
      code: pkg.code,
      description: pkg.description,
      approvedPrevRatio,
      inReviewPrevRatio,
      currentRatio,
      cumulativeRatio,
      cumulativePct,
      budget,
      currentAmount,
      cumulativeAmount,
      isOverCap,
    });
  });

  const overCapPackages = packageSummaries
    .filter((s) => s.isOverCap)
    .sort((a, b) => b.cumulativeRatio - a.cumulativeRatio);

  const totalContractBudget = pkgList.reduce((acc, p) => acc + Number(p.budget || 0), 0);
  const unmatchedCodes = Array.from(unmatchedSet);

  return {
    packageSummaries,
    overCapPackages,
    unmatchedCodes,
    hasOverCap: overCapPackages.length > 0,
    hasUnmatched: unmatchedCodes.length > 0,
    totalCurrentAmount,
    totalContractBudget,
  };
};

