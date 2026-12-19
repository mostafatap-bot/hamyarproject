import * as XLSX from 'xlsx';
import {
  EstimateItem,
  ItemType,
  MetreRow,
  Project,
  ProjectMinute,
  VariationOrder,
  WorkflowStatus,
} from '../types';
import { WorkflowService } from './workflowService';
import { computeContractLegalFinancials } from './contractLegalMetricsService';

/**
 * Normalizes a Fehrest Baha / BOQ code by trimming, converting Persian/Arabic digits to English,
 * and stripping star indicators for consistent cross-module matching.
 */
export const normalizeEstimateCode = (raw?: string | null): string => {
  return String(raw || '')
    .replace(/[۰-۹]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1776 + 48))
    .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1632 + 48))
    .replace(/\*/g, '')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();
};

/**
 * Builds a composite lookup key scoped by priceListId (when present) + normalized item code
 * so multi-discipline contracts (e.g., Civil + Mechanical) never collide on identical item codes.
 */
export const buildEstimateCompositeKey = (
  code?: string | null,
  priceListId?: string | null,
): string => {
  const normCode = normalizeEstimateCode(code);
  const normPl = String(priceListId || '').trim().toLowerCase();
  return normPl ? `${normPl}::${normCode}` : normCode;
};

/**
 * Single authoritative detector for WBS/chapter summary parent rows so parent rows are NEVER
 * double-counted alongside their leaf Fehrest Baha items across KPIs, tables, discrepancy, and A4 print.
 */
export const isSummaryParentEstimate = (
  est: EstimateItem,
  allProjectEstimates: EstimateItem[],
): boolean => {
  if (!est) return false;
  if (est.isSummary === true) return true;
  const code = String(est.code || est.itemCode || '').trim();
  if (!code) return false;

  const hasDottedChild = allProjectEstimates.some((other) => {
    if (!other || other.id === est.id) return false;
    const oCode = String(other.code || other.itemCode || '').trim();
    return oCode.startsWith(`${code}.`) || oCode.startsWith(`${code}-`);
  });
  if (hasDottedChild) return true;

  const isShortChapterCode = /^\d{1,2}$/.test(code);
  if (
    isShortChapterCode &&
    (est.unit === 'فصل' || est.unit === 'بخش' || Number(est.quantity) === 1)
  ) {
    const padded = code.padStart(2, '0');
    const hasBoqChild = allProjectEstimates.some((other) => {
      if (!other || other.id === est.id) return false;
      const oCode = String(other.code || other.itemCode || '').replace(/\*/g, '').trim();
      return oCode.length >= 4 && oCode.startsWith(padded);
    });
    if (hasBoqChild) return true;
  }

  return false;
};

/**
 * Strict Employer Final Approval check for Estimate items.
 * Never mistakes Contractor internal approval or Consultant review for final Employer freeze/approval.
 */
export const isEstimateEmployerFinalApproved = (item: Partial<EstimateItem> | null | undefined): boolean => {
  if (!item) return false;
  if (item.isFinalFrozen === true) return true;
  const st = WorkflowService.getStatus(item as any);
  const rawUpper = String(item.status || '').trim().toUpperCase();
  return (
    st === WorkflowStatus.APPROVED_FINAL ||
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    rawUpper === 'APPROVED_FINAL' ||
    rawUpper === 'APPROVED_BY_EMPLOYER' ||
    rawUpper === 'FINAL_APPROVED'
  );
};

/**
 * Distinguishes execution-phase new/starred/invoice work (subject to Nashriyeh 4311 Article 29 Clause C 10%)
 * from initial signed contract baseline starred items (which were already part of the tender BOQ).
 */
export const isExecutionPhaseNewWorkItem = (
  item: EstimateItem,
  resolvedType: ItemType,
): boolean => {
  if (resolvedType !== 'STARRED' && resolvedType !== 'INVOICE') return false;
  // Explicitly added via a Variation Order during execution -> ALWAYS counts toward Clause C 10%
  if (item.addedViaVariationId || item.addedViaVariationNumber) return true;
  // Explicitly marked as part of the original signed contract BOQ -> does NOT count as post-award Clause C new work
  if (item.isContractBaseline === true) return false;
  // Legacy items without baseline flag: if originalContractQty === 0 or not frozen at contract creation, treat conservatively as execution-phase new work
  if (item.originalContractQty !== undefined && Number(item.originalContractQty) === 0) return true;
  return true;
};

export interface MetreConsumptionResult {
  approvedByComposite: Map<string, number>;
  approvedByCode: Map<string, number>;
  approvedUnscopedByCode: Map<string, number>;
  inProgressByComposite: Map<string, number>;
  inProgressByCode: Map<string, number>;
  inProgressUnscopedByCode: Map<string, number>;
}

/**
 * Checks whether a Workshop Minute is formally approved (Employer / Consultant / Frozen)
 * so Riz Metreh consumption bars clearly separate certified progress from unapproved drafts.
 */
export const isMinuteApprovedForConsumption = (minute?: ProjectMinute | null): boolean => {
  if (!minute) return false;
  if (minute.isFinalFrozen) return true;
  const st = WorkflowService.getStatus(minute as any);
  const raw = String(minute.status || '').trim().toUpperCase();
  return (
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    st === WorkflowStatus.APPROVED_FINAL ||
    st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
    raw === 'APPROVED' ||
    raw === 'APPROVED_BY_EMPLOYER' ||
    raw === 'APPROVED_BY_CONSULTANT' ||
    raw === 'FINAL_APPROVED'
  );
};

/**
 * Computes separate Approved vs In-Progress (Draft) Riz Metreh consumption maps keyed by BOTH
 * composite (priceListId::code) and code-only fallback so multi-discipline items do not collide.
 */
export const computeMetreConsumptionMaps = (
  metres: MetreRow[],
  minutes: ProjectMinute[],
  selectedProjectId: string,
  checkVisibility?: (m: any) => boolean,
): MetreConsumptionResult => {
  const approvedByComposite = new Map<string, number>();
  const approvedByCode = new Map<string, number>();
  const approvedUnscopedByCode = new Map<string, number>();
  const inProgressByComposite = new Map<string, number>();
  const inProgressByCode = new Map<string, number>();
  const inProgressUnscopedByCode = new Map<string, number>();

  const minuteMap = new Map<string, ProjectMinute>();
  (minutes || []).forEach((min) => {
    if (min && String(min.projectId) === String(selectedProjectId) && !(min as any).isArchived) {
      minuteMap.set(String(min.id), min);
    }
  });

  (metres || []).forEach((m) => {
    if (!m || String(m.projectId) !== String(selectedProjectId) || (m as any).isArchived) return;
    if (checkVisibility && !checkVisibility(m)) return;

    const codeKey = normalizeEstimateCode(m.itemCode);
    if (!codeKey) return;
    const hasPriceList = Boolean(String(m.priceListId || '').trim());
    const compKey = buildEstimateCompositeKey(m.itemCode, m.priceListId);
    const qty = Number(m.partialTotal) || 0;
    if (qty === 0) return;

    const parentMin = m.minuteId ? minuteMap.get(String(m.minuteId)) : undefined;
    const isApproved = parentMin
      ? isMinuteApprovedForConsumption(parentMin)
      : isEstimateEmployerFinalApproved(m as any);

    if (isApproved) {
      approvedByCode.set(codeKey, (approvedByCode.get(codeKey) || 0) + qty);
      if (hasPriceList) {
        approvedByComposite.set(compKey, (approvedByComposite.get(compKey) || 0) + qty);
      } else {
        approvedUnscopedByCode.set(codeKey, (approvedUnscopedByCode.get(codeKey) || 0) + qty);
      }
    } else {
      inProgressByCode.set(codeKey, (inProgressByCode.get(codeKey) || 0) + qty);
      if (hasPriceList) {
        inProgressByComposite.set(compKey, (inProgressByComposite.get(compKey) || 0) + qty);
      } else {
        inProgressUnscopedByCode.set(codeKey, (inProgressUnscopedByCode.get(codeKey) || 0) + qty);
      }
    }
  });

  return {
    approvedByComposite,
    approvedByCode,
    approvedUnscopedByCode,
    inProgressByComposite,
    inProgressByCode,
    inProgressUnscopedByCode,
  };
};

/**
 * Looks up Approved & In-Progress Riz Metreh quantity for a specific Estimate row,
 * strictly isolating priceListId-scoped metres so multi-discipline identical codes never leak across,
 * while still honoring legacy unscoped metres without priceListId.
 */
export const getEstimateRowMetreConsumption = (
  row: Pick<EstimateItem, 'code' | 'itemCode' | 'priceListId'>,
  consumption: MetreConsumptionResult,
): { approvedQty: number; inProgressQty: number; totalQty: number } => {
  const code = row.code || row.itemCode || '';
  const codeKey = normalizeEstimateCode(code);
  const hasRowPriceList = Boolean(String(row.priceListId || '').trim());
  const compKey = buildEstimateCompositeKey(code, row.priceListId);

  const approvedQty = hasRowPriceList
    ? (consumption.approvedByComposite.get(compKey) || 0) +
      (consumption.approvedUnscopedByCode.get(codeKey) || 0)
    : consumption.approvedByCode.get(codeKey) || 0;

  const inProgressQty = hasRowPriceList
    ? (consumption.inProgressByComposite.get(compKey) || 0) +
      (consumption.inProgressUnscopedByCode.get(codeKey) || 0)
    : consumption.inProgressByCode.get(codeKey) || 0;

  return {
    approvedQty,
    inProgressQty,
    totalQty: approvedQty + inProgressQty,
  };
};

export interface ApplyVariationToEstimatesParams {
  existingEstimates: EstimateItem[];
  variation: VariationOrder;
  selectedProjectId: string;
  getMultiplierTotal: (
    code: string,
    itemType?: ItemType,
    independentCoef?: number,
    options?: { priceListId?: string; isUnbudgetedBasePriceListItem?: boolean },
  ) => number;
}

/**
 * Atomically applies an Employer final-frozen Variation Order (تغییر مقادیر مصوب و منجمد کارفرما)
 * onto the project's Estimate rows:
 * - Leaves completely unchanged baseline rows untouched (never stamps false variation provenance on them)
 * - Preserves `originalContractQty` and baseline `unitPrice` on modified baseline items
 * - Recalculates `total` accurately using priceListId & unbudgeted-base-list multipliers
 * - Matches by priceListId + normalized code first (preventing cross-discipline overwrite)
 * - Stamps `status: APPROVED_BY_EMPLOYER`, `isFinalFrozen: true`, `isContractBaseline: false`,
 *   and `addedViaVariationId/Number` on newly approved/modified items so Discrepancy & Clause C 10% work cleanly.
 */
export const applyApprovedVariationToEstimates = ({
  existingEstimates,
  variation,
  selectedProjectId,
  getMultiplierTotal,
}: ApplyVariationToEstimatesParams): EstimateItem[] => {
  const nextEstimates = [...existingEstimates];
  const items = Array.isArray(variation.items) ? variation.items : [];
  if (items.length === 0) return nextEstimates;

  items.forEach((vItem, idx) => {
    const finalQty = Number(
      vItem.employerQty ?? vItem.consultantQty ?? vItem.contractorQty ?? vItem.originalQty ?? 0,
    );
    const finalWeight = Number(
      vItem.employerWeightFactor ??
        vItem.consultantWeightFactor ??
        vItem.contractorWeightFactor ??
        vItem.weightFactor ??
        0,
    );
    const vCodeNorm = normalizeEstimateCode(vItem.code);
    if (!vCodeNorm) return;
    const rawVPlId = String((vItem as any).priceListId || '').trim();
    const vPlId =
      rawVPlId && rawVPlId.toLowerCase() !== 'all' && rawVPlId.toLowerCase() !== 'default'
        ? rawVPlId.toLowerCase()
        : '';

    // 1. Try exact priceListId + normalized code match first
    let existingIdx = -1;
    if (vPlId) {
      existingIdx = nextEstimates.findIndex(
        (e) =>
          String(e.projectId) === String(selectedProjectId) &&
          !(e as any).isArchived &&
          String(e.priceListId || '').trim().toLowerCase() === vPlId &&
          normalizeEstimateCode(e.code || e.itemCode) === vCodeNorm,
      );
    }
    // 2. Fallback to normalized code match within the same project (preferring rows without conflicting priceListId)
    if (existingIdx === -1) {
      existingIdx = nextEstimates.findIndex(
        (e) =>
          String(e.projectId) === String(selectedProjectId) &&
          !(e as any).isArchived &&
          (!vPlId || !String(e.priceListId || '').trim()) &&
          normalizeEstimateCode(e.code || e.itemCode) === vCodeNorm,
      );
    }
    if (existingIdx === -1) {
      existingIdx = nextEstimates.findIndex(
        (e) =>
          String(e.projectId) === String(selectedProjectId) &&
          !(e as any).isArchived &&
          normalizeEstimateCode(e.code || e.itemCode) === vCodeNorm,
      );
    }

    if (existingIdx !== -1) {
      const existing = nextEstimates[existingIdx];
      const prevQty = Number(existing.quantity || 0);
      const prevWeight = Number(existing.weightPercent || 0);
      const qtyChanged = Math.abs(finalQty - prevQty) > 0.0001;
      const weightChanged = finalWeight > 0 && Math.abs(finalWeight - prevWeight) > 0.0001;

      // Never touch unchanged baseline rows or overwrite their provenance
      if (!qtyChanged && !weightChanged) {
        return;
      }

      const unitPrice =
        Number(existing.unitPrice || 0) > 0
          ? Number(existing.unitPrice)
          : Number(vItem.unitPrice || 0);
      const itemType = existing.itemType || vItem.itemType || 'NORMAL';
      const indCoef = existing.independentCoefficient ?? vItem.independentCoefficient ?? 1;
      const effectivePlId = existing.priceListId || (rawVPlId || undefined);
      const mult =
        getMultiplierTotal(existing.code || vItem.code, itemType, indCoef, {
          priceListId: effectivePlId,
        }) || 1;
      const recalculatedTotal = Math.round(finalQty * unitPrice * mult);

      nextEstimates[existingIdx] = {
        ...existing,
        originalContractQty:
          existing.originalContractQty !== undefined
            ? existing.originalContractQty
            : prevQty,
        quantity: finalQty,
        unitPrice,
        weightPercent: finalWeight || existing.weightPercent,
        total: recalculatedTotal,
        addedViaVariationId: variation.id,
        addedViaVariationNumber: variation.number,
        priceAnalysisRef: (vItem as any).priceAnalysisRef ?? existing.priceAnalysisRef,
        status: WorkflowStatus.APPROVED_BY_EMPLOYER,
        isFinalFrozen: true,
      };
    } else if (finalQty > 0) {
      const unitPrice = Number(vItem.unitPrice || 0);
      const itemType: ItemType =
        vItem.itemType ||
        (String(vItem.code || '').includes('*') ? 'STARRED' : 'NORMAL');
      const indCoef = vItem.independentCoefficient ?? 1;
      const effectivePlId = vPlId ? rawVPlId : undefined;
      const mult =
        getMultiplierTotal(vItem.code, itemType, indCoef, {
          priceListId: effectivePlId,
          isUnbudgetedBasePriceListItem: Boolean((vItem as any).isBasePriceListClauseItem),
        }) || 1;
      const recalculatedTotal = Math.round(finalQty * unitPrice * mult);

      nextEstimates.push({
        id: `est_var_${variation.id}_${idx}_${Date.now().toString(36)}`,
        projectId: selectedProjectId,
        priceListId: effectivePlId,
        code: vItem.code,
        itemCode: vItem.code,
        description: vItem.description,
        unit: vItem.unit,
        unitPrice,
        quantity: finalQty,
        originalContractQty: 0,
        isContractBaseline: false,
        addedViaVariationId: variation.id,
        addedViaVariationNumber: variation.number,
        priceAnalysisRef: (vItem as any).priceAnalysisRef,
        weightPercent: finalWeight,
        itemType,
        independentCoefficient: indCoef,
        total: recalculatedTotal,
        status: WorkflowStatus.APPROVED_BY_EMPLOYER,
        isFinalFrozen: true,
      });
    }
  });

  return nextEstimates;
};

/**
 * Computes the authoritative net financial difference (in contract currency, with multipliers)
 * of a Unit-Price Variation Order for recording its official Article 29 ContractRevision.
 */
export const computeUnitPriceVariationNetDelta = ({
  existingEstimates,
  variation,
  selectedProjectId,
  getMultiplierTotal,
}: ApplyVariationToEstimatesParams): number => {
  const items = Array.isArray(variation?.items) ? variation.items : [];
  if (items.length === 0) return 0;

  let netDelta = 0;
  items.forEach((vItem) => {
    const vCodeNorm = normalizeEstimateCode(vItem.code);
    if (!vCodeNorm) return;
    const rawVPlId = String((vItem as any).priceListId || '').trim();
    const vPlId =
      rawVPlId && rawVPlId.toLowerCase() !== 'all' && rawVPlId.toLowerCase() !== 'default'
        ? rawVPlId.toLowerCase()
        : '';

    const matchedEst =
      (vPlId
        ? existingEstimates.find(
            (e) =>
              String(e.projectId) === String(selectedProjectId) &&
              !(e as any).isArchived &&
              String(e.priceListId || '').trim().toLowerCase() === vPlId &&
              normalizeEstimateCode(e.code || e.itemCode) === vCodeNorm,
          )
        : undefined) ||
      existingEstimates.find(
        (e) =>
          String(e.projectId) === String(selectedProjectId) &&
          !(e as any).isArchived &&
          normalizeEstimateCode(e.code || e.itemCode) === vCodeNorm,
      );

    const origQty = Number(vItem.originalQty ?? (matchedEst ? matchedEst.quantity : 0) ?? 0);
    const finalQty = Number(
      vItem.employerQty ?? vItem.consultantQty ?? vItem.contractorQty ?? origQty,
    );
    const diffQty = finalQty - origQty;
    if (!Number.isFinite(diffQty) || Math.abs(diffQty) <= 0.0001) return;

    const unitPrice =
      matchedEst && Number(matchedEst.unitPrice || 0) > 0
        ? Number(matchedEst.unitPrice)
        : Number(vItem.unitPrice || 0);
    const itemType: ItemType =
      matchedEst?.itemType ||
      vItem.itemType ||
      (String(vItem.code || '').includes('*') ? 'STARRED' : 'NORMAL');
    const indCoef = matchedEst?.independentCoefficient ?? vItem.independentCoefficient ?? 1;
    const effectivePlId = matchedEst?.priceListId || (vPlId ? rawVPlId : undefined);
    const mult =
      getMultiplierTotal(matchedEst?.code || vItem.code, itemType, indCoef, {
        priceListId: effectivePlId,
        isUnbudgetedBasePriceListItem:
          !matchedEst && Boolean((vItem as any).isBasePriceListClauseItem),
      }) || 1;
    netDelta += diffQty * unitPrice * mult;
  });

  return Math.round(netDelta);
};

/**
 * Upserts an official Article 29 ContractRevision into `hamyar_projects` when a Unit-Price
 * Variation Order reaches Employer Final Freeze (`isFinalFrozen: true`), keeping Contracts Management
 * and `DocumentCascadeService.cascadeOnVariationDeleted` 100% synchronized without ever overwriting `initialBudget`.
 */
export const upsertUnitPriceVariationContractRevision = (params: {
  projectId: string;
  variation: VariationOrder;
  netAmountDelta: number;
}): Project[] | null => {
  const { projectId, variation, netAmountDelta } = params;
  const pid = String(projectId || '').trim();
  if (!pid || !variation?.id) return null;

  try {
    const raw = localStorage.getItem('hamyar_projects');
    const storedProjs = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(storedProjs)) return null;

    let changed = false;
    const revId = `rev_vo_${variation.id}`;
    const hasNewItems = Array.isArray(variation.items)
      ? variation.items.some(
          (it) =>
            Number(it.originalQty || 0) === 0 &&
            Number(it.employerQty ?? it.consultantQty ?? it.contractorQty ?? 0) > 0,
        )
      : false;
    const mappedType: 'AMENDMENT' | 'SCOPE_CHANGE' =
      variation.variationType === 'NEW_WORK_PACKAGE' ||
      variation.variationType === 'SCOPE_OMISSION' ||
      hasNewItems
        ? 'SCOPE_CHANGE'
        : 'AMENDMENT';

    const revEntry = {
      id: revId,
      version: `ابلاغیه تغییر مقادیر شماره ${variation.number || '۱'}`,
      type: mappedType,
      date: variation.date || new Date().toLocaleDateString('fa-IR'),
      approvedDate: new Date().toLocaleDateString('fa-IR'),
      changesDescription:
        variation.description ||
        `تصویب نهایی ابلاغیه تغییر مقادیر ماده ۲۹ (شماره ${variation.number || ''})`,
      amountDifference: Math.round(Number(netAmountDelta) || 0),
      durationDifference: 0,
      status: 'APPROVED' as const,
      orderNumber: variation.directiveNumber || variation.number || '',
      clauseRef: 'ماده ۲۹ شرایط عمومی پیمان (نشریه ۴۳۱۱)',
      sourceVariationId: variation.id,
      sourceOrigin: 'TECHNICAL_OFFICE_VARIATION' as const,
    };

    const nextProjs = storedProjs.map((p: any) => {
      if (String(p?.id || '').trim() !== pid) return p;
      changed = true;
      const existingRevs = Array.isArray(p.revisions) ? p.revisions : [];
      const filtered = existingRevs.filter(
        (r: any) => r?.sourceVariationId !== variation.id && r?.id !== revId,
      );
      return {
        ...p,
        revisions: [...filtered, revEntry],
        updatedAt: Date.now(),
      };
    });

    if (!changed) return null;
    localStorage.setItem('hamyar_projects', JSON.stringify(nextProjs));
    window.dispatchEvent(new Event('projects-updated'));
    return nextProjs as Project[];
  } catch (err) {
    console.error('Failed to upsert Unit-Price Article 29 revision on project:', err);
    return null;
  }
};

/**
 * Computes the effective current contract ceiling (Initial Budget + Approved Article 29 Revisions)
 * using the unified Contract Legal Metrics engine so Estimate budget matching never fires false alarms
 * after approved addenda.
 */
export const getContractBudgetComparisonTarget = (
  project?: Project | null,
): {
  initialBudget: number;
  currentCeiling: number;
  hasApprovedRevisions: boolean;
  revisionsDelta: number;
} => {
  if (!project) {
    return { initialBudget: 0, currentCeiling: 0, hasApprovedRevisions: false, revisionsDelta: 0 };
  }
  const legal = computeContractLegalFinancials(project);
  return {
    initialBudget: legal.initialBudget,
    currentCeiling: legal.currentCeiling,
    hasApprovedRevisions: legal.approvedRevisionsCount > 0 && Math.abs(legal.revisionsDelta) > 0,
    revisionsDelta: legal.revisionsDelta,
  };
};

/**
 * Checks whether an active non-summary Estimate row with the same normalized code
 * (and compatible priceListId scope) already exists in the project to prevent silent BOQ duplicates.
 */
export const findDuplicateEstimateItem = (
  estimates: EstimateItem[],
  projectId: string,
  code?: string | null,
  priceListId?: string | null,
  excludeId?: string | null,
): EstimateItem | undefined => {
  const normCode = normalizeEstimateCode(code);
  if (!normCode || !projectId) return undefined;
  const normPl = String(priceListId || '').trim().toLowerCase();

  const projEsts = (estimates || []).filter(
    (e) =>
      e &&
      String(e.projectId) === String(projectId) &&
      !(e as any).isArchived &&
      (!excludeId || String(e.id) !== String(excludeId)),
  );

  return projEsts.find((e) => {
    if (isSummaryParentEstimate(e, projEsts)) return false;
    if (normalizeEstimateCode(e.code || e.itemCode) !== normCode) return false;
    const ePl = String(e.priceListId || '').trim().toLowerCase();
    // If both rows specify different price lists (e.g., Civil vs Mechanical), they are NOT duplicates
    if (normPl && ePl && normPl !== ePl) return false;
    return true;
  });
};

export interface EstimateExcelExportParams {
  project?: Project | null;
  rows: EstimateItem[];
  metreConsumption: MetreConsumptionResult;
  getEffectivePrice: (row: EstimateItem) => number;
  getMultipliers: (
    code: string,
    itemType?: ItemType,
    independentCoef?: number,
  ) => { total: number; chapterCoeff?: number; chapterCode?: string };
  resolveType: (row: EstimateItem) => ItemType;
  extractChapter: (code?: string) => string;
  analytics: {
    totalRaw: number;
    totalWithCoeff: number;
    avgMultiplier: number;
    contractInitialBudget: number;
    contractCurrentCeiling: number;
    budgetDiff: number;
    budgetMatchPct: number;
    executionNewWorkCoeff: number;
    executionNewWorkPct: number;
    chapters: Array<{
      chapterCode: string;
      chapterCoeff: number;
      count: number;
      rawSum: number;
      coeffSum: number;
    }>;
  };
}

const getWorkflowLabelFa = (row: EstimateItem): string => {
  if (isEstimateEmployerFinalApproved(row)) return 'تایید نهایی کارفرما (مصوب)';
  const st = WorkflowService.getStatus(row as any);
  switch (st) {
    case WorkflowStatus.DRAFT:
      return 'پیش‌نویس';
    case WorkflowStatus.REJECTED:
      return 'عودت‌شده جهت اصلاح';
    case WorkflowStatus.APPROVED_INTERNAL:
      return 'تایید داخلی پیمانکار';
    case WorkflowStatus.APPROVED_BY_CONSULTANT:
      return 'تایید مشاور / نظارت';
    default:
      return 'در جریان بررسی';
  }
};

const getItemTypeLabelFa = (t: ItemType): string => {
  if (t === 'STARRED') return 'ستاره‌دار (توافقی)';
  if (t === 'INVOICE') return 'فاکتوری / قیمت جدید';
  return 'پایه فهرست‌بها';
};

/**
 * Pure builder for the two Persian Excel sheets (Detail BOQ + Chapter & Financial Summary)
 * so output structure and math can be unit-tested cleanly.
 */
export const buildEstimateExcelSheetsData = (params: EstimateExcelExportParams) => {
  const {
    project,
    rows,
    metreConsumption,
    getEffectivePrice,
    getMultipliers,
    resolveType,
    extractChapter,
    analytics,
  } = params;
  const currency = project?.currency || 'ریال';

  const detailRows = rows.map((row, idx) => {
    const iType = resolveType(row);
    const mult = getMultipliers(row.code, iType, row.independentCoefficient);
    const uPrice = getEffectivePrice(row);
    const qty = Number(row.quantity) || 0;
    const origQty =
      row.originalContractQty !== undefined ? Number(row.originalContractQty) : qty;
    const rawTotal = Math.round(qty * uPrice);
    const coeffTotal = Math.round(rawTotal * mult.total);
    const cons = getEstimateRowMetreConsumption(row, metreConsumption);
    const usagePct =
      qty > 0 ? Number(((cons.approvedQty / qty) * 100).toFixed(1)) : cons.approvedQty > 0 ? 100 : 0;

    return {
      'ردیف': idx + 1,
      'کد ردیف': row.code || row.itemCode || '',
      'فصل': mult.chapterCode || extractChapter(row.code) || '00',
      'نوع قلم': getItemTypeLabelFa(iType),
      'شرح ردیف': row.description || '',
      'واحد': row.unit || '',
      'مقدار اولیه پیمان': origQty,
      'مقدار مصوب فعلی': qty,
      'ریزمتره مصوب': Number(cons.approvedQty.toFixed(3)),
      'ریزمتره در جریان': Number(cons.inProgressQty.toFixed(3)),
      'درصد مصرف مصوب (%)': usagePct,
      [`بهای واحد پایه (${currency})`]: Math.round(uPrice),
      'ضریب موثر': Number(mult.total.toFixed(4)),
      [`مبلغ کل خام (${currency})`]: rawTotal,
      [`مبلغ نهایی با ضرایب (${currency})`]: coeffTotal,
      'وضعیت گردش کار': getWorkflowLabelFa(row),
      'مرجع آنالیز / ابلاغیه': [
        row.priceAnalysisRef ? `آنالیز: ${row.priceAnalysisRef}` : '',
        row.addedViaVariationNumber ? `تغییر مقادیر #${row.addedViaVariationNumber}` : '',
      ]
        .filter(Boolean)
        .join(' | '),
    };
  });

  const summaryRows: Array<Record<string, string | number>> = analytics.chapters.map((ch) => ({
    'شرح سرفصل / شاخص': `فصل ${ch.chapterCode} فهرست‌بها`,
    'تعداد ردیف': ch.count,
    'ضریب فصل': Number(ch.chapterCoeff.toFixed(4)),
    [`مبلغ خام (${currency})`]: Math.round(ch.rawSum),
    [`مبلغ با ضرایب (${currency})`]: Math.round(ch.coeffSum),
    'سهم از کل (%)':
      analytics.totalWithCoeff > 0
        ? Number(((ch.coeffSum / analytics.totalWithCoeff) * 100).toFixed(2))
        : 0,
  }));

  summaryRows.push(
    {
      'شرح سرفصل / شاخص': 'جمع کل برآورد پیمان',
      'تعداد ردیف': rows.length,
      'ضریب فصل': Number(analytics.avgMultiplier.toFixed(4)),
      [`مبلغ خام (${currency})`]: Math.round(analytics.totalRaw),
      [`مبلغ با ضرایب (${currency})`]: Math.round(analytics.totalWithCoeff),
      'سهم از کل (%)': 100,
    },
    {
      'شرح سرفصل / شاخص': 'مبلغ اولیه قرارداد',
      'تعداد ردیف': '',
      'ضریب فصل': '',
      [`مبلغ خام (${currency})`]: '',
      [`مبلغ با ضرایب (${currency})`]: Math.round(analytics.contractInitialBudget),
      'سهم از کل (%)': '',
    },
    {
      'شرح سرفصل / شاخص': 'سقف فعلی قرارداد (با ابلاغیه‌های مصوب)',
      'تعداد ردیف': '',
      'ضریب فصل': '',
      [`مبلغ خام (${currency})`]: '',
      [`مبلغ با ضرایب (${currency})`]: Math.round(
        analytics.contractCurrentCeiling || analytics.contractInitialBudget,
      ),
      'سهم از کل (%)': Number(analytics.budgetMatchPct.toFixed(2)),
    },
    {
      'شرح سرفصل / شاخص': 'اختلاف برآورد با سقف پیمان',
      'تعداد ردیف': '',
      'ضریب فصل': '',
      [`مبلغ خام (${currency})`]: '',
      [`مبلغ با ضرایب (${currency})`]: Math.round(analytics.budgetDiff),
      'سهم از کل (%)': '',
    },
    {
      'شرح سرفصل / شاخص': 'سهم کارهای جدید حین اجرا (بند ج ماده ۲۹ - سقف ۱۰٪)',
      'تعداد ردیف': '',
      'ضریب فصل': '',
      [`مبلغ خام (${currency})`]: '',
      [`مبلغ با ضرایب (${currency})`]: Math.round(analytics.executionNewWorkCoeff),
      'سهم از کل (%)': Number(analytics.executionNewWorkPct.toFixed(2)),
    },
  );

  return { detailRows, summaryRows };
};

/**
 * Generates and downloads a formatted 2-sheet RTL Excel workbook (.xlsx) for Contract Estimate.
 */
export const exportEstimatesToExcelWorkbook = (params: EstimateExcelExportParams): void => {
  const { detailRows, summaryRows } = buildEstimateExcelSheetsData(params);
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  const wsDetail = XLSX.utils.json_to_sheet(detailRows);
  wsDetail['!cols'] = [
    { wch: 7 },
    { wch: 14 },
    { wch: 8 },
    { wch: 18 },
    { wch: 46 },
    { wch: 10 },
    { wch: 16 },
    { wch: 16 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 18 },
    { wch: 12 },
    { wch: 20 },
    { wch: 22 },
    { wch: 22 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'ریز برآورد پیمان');

  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 38 },
    { wch: 12 },
    { wch: 12 },
    { wch: 22 },
    { wch: 24 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'خلاصه فصول و تراز');

  const safeTitle = String(params.project?.contractNumber || params.project?.title || 'estimate')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .slice(0, 40);
  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `برآورد_پیمان_${safeTitle}_${dateStamp}.xlsx`);
};

export const parsePersianNumeric = (val: unknown): number => {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '')
    .replace(/[۰-۹]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1776 + 48))
    .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1632 + 48))
    .replace(/[,،٬\u066C\u060C\sریالتومان%٪]/g, '')
    .replace(/[٫\u066B]/g, '.')
    .trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
};

export interface ParsedEstimateImportRow {
  rowIndex: number;
  code: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  itemType: ItemType;
  independentCoefficient: number;
  priceListId?: string;
  priceAnalysisRef?: string;
  rawTotal: number;
  coeffTotal: number;
}

export interface EstimateImportValidationResult {
  validItems: ParsedEstimateImportRow[];
  duplicateRows: Array<{ rowIndex: number; code: string; description: string; reason: string }>;
  invalidRows: Array<{ rowIndex: number; code: string; description: string; reason: string }>;
  totals: {
    validCount: number;
    duplicateCount: number;
    invalidCount: number;
    rawSum: number;
    coeffSum: number;
  };
}

const pickExcelField = (row: Record<string, unknown>, candidates: string[]): unknown => {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const cNorm = cand.trim().toLowerCase();
    const exact = keys.find((k) => k.trim().toLowerCase() === cNorm);
    if (exact !== undefined && row[exact] !== undefined && String(row[exact]).trim() !== '') {
      return row[exact];
    }
  }
  for (const cand of candidates) {
    const cNorm = cand.trim().toLowerCase();
    const partial = keys.find((k) => k.trim().toLowerCase().includes(cNorm));
    if (partial !== undefined && row[partial] !== undefined && String(row[partial]).trim() !== '') {
      return row[partial];
    }
  }
  return undefined;
};

/**
 * Pure parser and validator for imported BOQ rows from Excel/CSV.
 * Auto-maps Persian/English column headers, enriches missing price/description from project price lists,
 * skips summary parent rows, and separates valid, duplicate, and invalid rows cleanly.
 */
export const parseEstimatesFromExcelRows = (params: {
  rawRows: Array<Record<string, unknown>>;
  project?: Project | null;
  projectId: string;
  existingEstimates: EstimateItem[];
  defaultPriceListId?: string;
  getMultiplierTotal: (code: string, itemType?: ItemType, independentCoef?: number) => number;
}): EstimateImportValidationResult => {
  const { rawRows, project, projectId, existingEstimates, defaultPriceListId, getMultiplierTotal } =
    params;

  const validItems: ParsedEstimateImportRow[] = [];
  const duplicateRows: Array<{ rowIndex: number; code: string; description: string; reason: string }> =
    [];
  const invalidRows: Array<{ rowIndex: number; code: string; description: string; reason: string }> =
    [];

  const seenInFile = new Set<string>();
  const priceLists = Array.isArray(project?.priceLists) ? project.priceLists : [];

  const lookupInPriceLists = (code: string, preferredPlId?: string) => {
    const norm = normalizeEstimateCode(code);
    if (!norm) return null;
    if (preferredPlId && preferredPlId !== 'all') {
      const pl = priceLists.find((p) => p.id === preferredPlId);
      const hit = pl?.items?.find((it) => normalizeEstimateCode(it.code) === norm);
      if (hit) return { item: hit, priceListId: pl!.id };
    }
    for (const pl of priceLists) {
      const hit = pl.items?.find((it) => normalizeEstimateCode(it.code) === norm);
      if (hit) return { item: hit, priceListId: pl.id };
    }
    return null;
  };

  rawRows.forEach((raw, idx) => {
    const rowIndex = idx + 2; // Excel 1-based row number including header
    const rawCode = pickExcelField(raw, [
      'کد ردیف',
      'کد فهرست‌بها',
      'کد فهرست بها',
      'شماره ردیف',
      'کد',
      'itemcode',
      'code',
    ]);
    const code = String(rawCode ?? '')
      .replace(/[۰-۹]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1776 + 48))
      .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1632 + 48))
      .trim();

    const rawDesc = pickExcelField(raw, [
      'شرح ردیف',
      'شرح عملیات',
      'شرح',
      'عنوان',
      'description',
      'title',
    ]);
    const rawUnit = pickExcelField(raw, ['واحد', 'unit']);
    const rawQty = pickExcelField(raw, [
      'مقدار مصوب فعلی',
      'مقدار برآورد',
      'مقدار',
      'quantity',
      'qty',
    ]);
    const rawPrice = pickExcelField(raw, [
      'بهای واحد پایه',
      'بهای واحد',
      'قیمت واحد',
      'فی',
      'unitprice',
      'price',
    ]);
    const rawType = pickExcelField(raw, ['نوع قلم', 'نوع آیتم', 'نوع', 'itemtype', 'type']);
    const rawIndCoef = pickExcelField(raw, [
      'ضریب اختصاصی',
      'ضریب مستقل',
      'independentcoefficient',
    ]);
    const rawAnalysisRef = pickExcelField(raw, [
      'شماره آنالیز بها',
      'مرجع آنالیز',
      'شماره آنالیز',
      'priceanalysisref',
    ]);

    if (!code) {
      invalidRows.push({
        rowIndex,
        code: '---',
        description: String(rawDesc ?? ''),
        reason: 'کد ردیف خالی است',
      });
      return;
    }

    // Skip obvious chapter summary rows (2-digit codes with unit 'فصل'/'بخش')
    const unitStrInitial = String(rawUnit ?? '').trim();
    if (/^\d{1,2}$/.test(code) && (unitStrInitial === 'فصل' || unitStrInitial === 'بخش')) {
      invalidRows.push({
        rowIndex,
        code,
        description: String(rawDesc ?? ''),
        reason: 'ردیف سرفصل/جمع فصل است و جهت جلوگیری از جمع مضاعف نادیده گرفته شد',
      });
      return;
    }

    const preferredPl =
      defaultPriceListId && defaultPriceListId !== 'all' ? defaultPriceListId : undefined;
    const plMatch = lookupInPriceLists(code, preferredPl);
    const resolvedPlId = preferredPl || plMatch?.priceListId;

    const description = String(rawDesc ?? plMatch?.item.description ?? '').trim();
    const unit = String(rawUnit ?? plMatch?.item.unit ?? 'واحد').trim() || 'واحد';
    const quantity = parsePersianNumeric(rawQty);
    const parsedPrice = parsePersianNumeric(rawPrice);
    const unitPrice = parsedPrice > 0 ? parsedPrice : Number(plMatch?.item.price || 0);

    if (!description) {
      invalidRows.push({
        rowIndex,
        code,
        description: '',
        reason: 'شرح ردیف مشخص نیست و در فهرست‌بهای پروژه یافت نشد',
      });
      return;
    }
    if (quantity <= 0) {
      invalidRows.push({
        rowIndex,
        code,
        description,
        reason: 'مقدار باید عددی بزرگ‌تر از صفر باشد',
      });
      return;
    }
    if (unitPrice <= 0) {
      invalidRows.push({
        rowIndex,
        code,
        description,
        reason: 'بهای واحد باید بزرگ‌تر از صفر باشد',
      });
      return;
    }

    const typeStr = String(rawType ?? '').trim().toLowerCase();
    let itemType: ItemType = 'NORMAL';
    if (
      typeStr.includes('ستاره') ||
      typeStr.includes('starred') ||
      code.includes('*')
    ) {
      itemType = 'STARRED';
    } else if (
      typeStr.includes('فاکتور') ||
      typeStr.includes('invoice') ||
      typeStr.includes('جدید')
    ) {
      itemType = 'INVOICE';
    }

    const parsedCoef = parsePersianNumeric(rawIndCoef);
    const independentCoefficient = parsedCoef > 0 ? parsedCoef : 1;

    const compKey = buildEstimateCompositeKey(code, resolvedPlId);
    if (seenInFile.has(compKey)) {
      duplicateRows.push({
        rowIndex,
        code,
        description,
        reason: 'کد ردیف در همین فایل اکسل تکرار شده است',
      });
      return;
    }

    const existingDup = findDuplicateEstimateItem(
      existingEstimates,
      projectId,
      code,
      resolvedPlId,
    );
    if (existingDup) {
      duplicateRows.push({
        rowIndex,
        code,
        description,
        reason: `ردیف با کد «${existingDup.code}» قبلاً در برآورد پروژه موجود است`,
      });
      return;
    }

    seenInFile.add(compKey);
    const mult = getMultiplierTotal(code, itemType, independentCoefficient) || 1;
    const rawTotal = Math.round(quantity * unitPrice);
    const coeffTotal = Math.round(rawTotal * mult);

    validItems.push({
      rowIndex,
      code,
      description,
      unit,
      quantity,
      unitPrice,
      itemType,
      independentCoefficient,
      priceListId: resolvedPlId,
      priceAnalysisRef: rawAnalysisRef ? String(rawAnalysisRef).trim() : undefined,
      rawTotal,
      coeffTotal,
    });
  });

  const rawSum = validItems.reduce((s, r) => s + r.rawTotal, 0);
  const coeffSum = validItems.reduce((s, r) => s + r.coeffTotal, 0);

  return {
    validItems,
    duplicateRows,
    invalidRows,
    totals: {
      validCount: validItems.length,
      duplicateCount: duplicateRows.length,
      invalidCount: invalidRows.length,
      rawSum,
      coeffSum,
    },
  };
};

export const parseEstimatesFromExcelBuffer = (params: {
  buffer: ArrayBuffer;
  project?: Project | null;
  projectId: string;
  existingEstimates: EstimateItem[];
  defaultPriceListId?: string;
  getMultiplierTotal: (code: string, itemType?: ItemType, independentCoef?: number) => number;
}): EstimateImportValidationResult => {
  const workbook = XLSX.read(params.buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return {
      validItems: [],
      duplicateRows: [],
      invalidRows: [{ rowIndex: 1, code: '---', description: '', reason: 'فایل اکسل فاقد شیت معتبر است' }],
      totals: { validCount: 0, duplicateCount: 0, invalidCount: 1, rawSum: 0, coeffSum: 0 },
    };
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  return parseEstimatesFromExcelRows({
    rawRows,
    project: params.project,
    projectId: params.projectId,
    existingEstimates: params.existingEstimates,
    defaultPriceListId: params.defaultPriceListId,
    getMultiplierTotal: params.getMultiplierTotal,
  });
};

export const downloadEstimateExcelTemplate = (project?: Project | null): void => {
  const sampleRows = [
    {
      'کد ردیف': '010101',
      'شرح ردیف': 'خاکبرداری در زمین‌های نرم با ماشین‌آلات',
      'واحد': 'مترمکعب',
      'مقدار': 150,
      'بهای واحد': 125000,
      'نوع قلم': 'پایه فهرست‌بها',
      'ضریب اختصاصی': 1,
      'شماره آنالیز بها': '',
    },
    {
      'کد ردیف': '090101*',
      'شرح ردیف': 'تهیه و نصب عایق رطوبتی ویژه (ستاره‌دار)',
      'واحد': 'مترمربع',
      'مقدار': 80,
      'بهای واحد': 450000,
      'نوع قلم': 'ستاره‌دار',
      'ضریب اختصاصی': 1.15,
      'شماره آنالیز بها': 'آنالیز-۰۱',
    },
  ];
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 44 },
    { wch: 12 },
    { wch: 12 },
    { wch: 16 },
    { wch: 18 },
    { wch: 14 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'نمونه ورود برآورد');
  const safeCode = String(project?.contractNumber || 'template').replace(/[\\/:*?"<>|]+/g, '_');
  XLSX.writeFile(wb, `نمونه_ورود_برآورد_${safeCode}.xlsx`);
};
