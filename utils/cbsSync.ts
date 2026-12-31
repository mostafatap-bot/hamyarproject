import { Project, CbsMappingItem, CbsRevision } from '../types';
import { getTodayShamsi, addDaysToShamsiDate, calculateShamsiDayDiff } from './dateUtils';

export interface CostPlusNodeFeeInfo {
  isFeeExempt: boolean;
  feePercent: number;
  costCategory?: string;
  directCost: number;
  feeAmount: number;
  totalWithFee: number;
}

export interface CostPlusBaselineSummary {
  directCostTotal: number;
  variableFeeTotal: number;
  fixedMonthlyFeeAmount: number;
  fixedMonthlyFeeMonths: number;
  fixedMonthlyFeeTotal: number;
  totalManagementFee: number;
  totalCommitmentWithFee: number;
  effectiveFeePercent: number;
  baseFeePercent: number;
  exemptNodesCount: number;
  feeModel: 'FIXED_PERCENT' | 'TIERED_BY_CATEGORY' | 'FIXED_FEE_PLUS_PERCENT';
  rawGmpCeiling: number;
  gmpCeiling: number;
  gmpHeadroom: number;
  gmpUtilizationPct: number;
  deductionsOnFeeOnly: boolean;
}

export const resolveCostPlusNodeFeeInfo = (
  node: any,
  project?: Project,
  mappingRow?: Partial<CbsMappingItem> | null,
  overrideDirectBudget?: number
): CostPlusNodeFeeInfo => {
  const directCost = Math.max(
    0,
    Math.round(
      overrideDirectBudget !== undefined
        ? Number(overrideDirectBudget || 0)
        : Number(node?.budget ?? node?.directCostAmount ?? mappingRow?.directCostAmount ?? mappingRow?.allocatedAmount ?? 0)
    )
  );
  const costCategory = node?.costCategory || mappingRow?.costCategory || undefined;
  const isFeeExempt = Boolean(node?.isFeeExempt || mappingRow?.isFeeExempt);
  const terms = (project as any)?.costPlusTerms || {};
  const baseFee = Math.max(
    0,
    Number(terms.baseManagementFeePercent ?? terms.managementFeePercent ?? 0)
  );

  let feePercent = 0;
  if (isFeeExempt) {
    feePercent = 0;
  } else if (
    node?.costPlusFeePercent !== undefined &&
    node?.costPlusFeePercent !== null &&
    Number.isFinite(Number(node.costPlusFeePercent))
  ) {
    feePercent = Math.max(0, Number(node.costPlusFeePercent));
  } else if (
    mappingRow?.costPlusFeePercent !== undefined &&
    mappingRow?.costPlusFeePercent !== null &&
    Number.isFinite(Number(mappingRow.costPlusFeePercent))
  ) {
    feePercent = Math.max(0, Number(mappingRow.costPlusFeePercent));
  } else if (terms.feeModel === 'TIERED_BY_CATEGORY') {
    const cat = String(costCategory || '');
    const catUpper = cat.toUpperCase();
    if (cat.includes('ماشین') || cat.includes('تجهیز کارگاه') || catUpper.includes('MACHINERY')) {
      feePercent = Math.max(0, Number(terms.machineryEquipmentFeePercent ?? baseFee));
    } else if (cat.includes('مصالح') || cat.includes('تجهیزات') || catUpper.includes('MATERIAL') || catUpper.includes('EQUIPMENT')) {
      feePercent = Math.max(0, Number(terms.materialsFeePercent ?? baseFee));
    } else {
      feePercent = Math.max(0, Number(terms.laborSubcontractorFeePercent ?? baseFee));
    }
  } else {
    feePercent = baseFee;
  }

  const feeAmount = isFeeExempt ? 0 : Math.round((directCost * feePercent) / 100);
  return {
    isFeeExempt,
    feePercent,
    costCategory,
    directCost,
    feeAmount,
    totalWithFee: directCost + feeAmount,
  };
};

export const isGmpCeilingAmendmentRevision = (rev: any): boolean => {
  if (!rev || typeof rev !== 'object' || rev.isArchived === true) return false;
  const st = String(rev.status || 'APPROVED').trim().toUpperCase();
  if (st !== 'APPROVED' && st !== 'APPROVED_BY_EMPLOYER' && st !== 'FINAL_APPROVED') return false;
  const rType = String(rev.type || '').trim().toUpperCase();
  if (rType === 'PRICE_ADJUSTMENT' || rType === 'TIME_EXTENSION') return false;
  if (
    rev.gmpCeilingDelta !== undefined &&
    rev.gmpCeilingDelta !== null &&
    Number.isFinite(Number(rev.gmpCeilingDelta))
  ) {
    return true;
  }
  const voType = String(rev.variationType || '').trim().toUpperCase();
  if (voType === 'CEILING_AMENDMENT') return true;
  if (String(rev.sourceOrigin || '').trim().toUpperCase() === 'TECHNICAL_OFFICE_VARIATION') {
    return false;
  }
  return rType === 'AMENDMENT';
};

export const computeApprovedGmpAmendmentDelta = (
  project?: Partial<Project> | null,
  revisionsOverride?: any[]
): number => {
  const revs = Array.isArray(revisionsOverride)
    ? revisionsOverride
    : Array.isArray((project as any)?.revisions)
      ? ((project as any).revisions as any[])
      : [];
  let sum = 0;
  for (const rev of revs) {
    if (!isGmpCeilingAmendmentRevision(rev)) continue;
    const rawDelta =
      rev.gmpCeilingDelta !== undefined &&
      rev.gmpCeilingDelta !== null &&
      Number.isFinite(Number(rev.gmpCeilingDelta))
        ? Number(rev.gmpCeilingDelta)
        : Number(rev.amountDifference || 0);
    if (Number.isFinite(rawDelta)) {
      sum += rawDelta;
    }
  }
  return Math.round(sum);
};

export const resolveEffectiveGmpCeiling = (
  project?: Partial<Project> | null,
  revisionsOverride?: any[]
): number => {
  const terms = (project as any)?.costPlusTerms || {};
  const rawGmpCeiling = Math.max(
    0,
    Math.round(Number(terms.gmpCeiling || terms.gmpAmount || terms.maxBudgetCeiling || 0))
  );
  if (rawGmpCeiling <= 0) return 0;
  const gmpDelta = computeApprovedGmpAmendmentDelta(project, revisionsOverride);
  return Math.max(0, Math.round(rawGmpCeiling + gmpDelta));
};

export const computeCostPlusBaselineSummary = (
  leafNodes: any[],
  project?: Project,
  gmpAmendmentDelta?: number,
  getDirectBudget?: (node: any) => number
): CostPlusBaselineSummary => {
  const terms = (project as any)?.costPlusTerms || {};
  const feeModel: 'FIXED_PERCENT' | 'TIERED_BY_CATEGORY' | 'FIXED_FEE_PLUS_PERCENT' =
    terms.feeModel === 'TIERED_BY_CATEGORY' || terms.feeModel === 'FIXED_FEE_PLUS_PERCENT'
      ? terms.feeModel
      : 'FIXED_PERCENT';
  const baseFeePercent = Math.max(
    0,
    Number(terms.baseManagementFeePercent ?? terms.managementFeePercent ?? 0)
  );
  const fixedMonthlyFeeAmount = Math.max(0, Number(terms.fixedMonthlyFeeAmount || 0));
  const rawDays =
    project?.startDate && project?.endDate
      ? calculateShamsiDayDiff(project.startDate, project.endDate)
      : 0;
  const fixedMonthlyFeeMonths =
    feeModel === 'FIXED_FEE_PLUS_PERCENT' && fixedMonthlyFeeAmount > 0
      ? Math.max(1, Math.round((rawDays > 0 ? rawDays : 365) / 30))
      : 0;
  const fixedMonthlyFeeTotal =
    feeModel === 'FIXED_FEE_PLUS_PERCENT' && fixedMonthlyFeeAmount > 0
      ? Math.round(fixedMonthlyFeeAmount * fixedMonthlyFeeMonths)
      : 0;

  const mappingByCode = new Map<string, CbsMappingItem>();
  (project?.cbsMapping || []).forEach((m) => {
    const k = normalizeCbsCode(m.cbsCode);
    if (k && !mappingByCode.has(k)) mappingByCode.set(k, m);
  });
  (project?.wbsScheduleMapping || []).forEach((m) => {
    const k = normalizeCbsCode(m.cbsCode);
    if (k && !mappingByCode.has(k)) mappingByCode.set(k, m);
  });

  let directCostTotal = 0;
  let variableFeeTotal = 0;
  let exemptNodesCount = 0;

  (Array.isArray(leafNodes) ? leafNodes : []).forEach((n) => {
    const normCode = normalizeCbsCode(n?.code);
    const mapRow = normCode ? mappingByCode.get(normCode) : undefined;
    const directOverride = getDirectBudget ? getDirectBudget(n) : undefined;
    const info = resolveCostPlusNodeFeeInfo(n, project, mapRow, directOverride);
    directCostTotal += info.directCost;
    variableFeeTotal += info.feeAmount;
    if (info.isFeeExempt) exemptNodesCount += 1;
  });

  const totalManagementFee = variableFeeTotal + fixedMonthlyFeeTotal;
  const totalCommitmentWithFee = directCostTotal + totalManagementFee;
  const effectiveFeePercent =
    directCostTotal > 0 ? Number(((totalManagementFee / directCostTotal) * 100).toFixed(2)) : baseFeePercent;

  const rawGmpCeiling = Math.max(
    0,
    Math.round(Number(terms.gmpCeiling || terms.gmpAmount || terms.maxBudgetCeiling || 0))
  );
  const resolvedGmpDelta =
    gmpAmendmentDelta !== undefined && Number.isFinite(Number(gmpAmendmentDelta))
      ? Math.round(Number(gmpAmendmentDelta))
      : computeApprovedGmpAmendmentDelta(project);
  const gmpCeiling =
    rawGmpCeiling > 0 ? Math.max(0, Math.round(rawGmpCeiling + resolvedGmpDelta)) : 0;
  const gmpHeadroom = gmpCeiling > 0 ? gmpCeiling - totalCommitmentWithFee : 0;
  const gmpUtilizationPct =
    gmpCeiling > 0 ? Number(((totalCommitmentWithFee / gmpCeiling) * 100).toFixed(1)) : 0;

  return {
    directCostTotal,
    variableFeeTotal,
    fixedMonthlyFeeAmount,
    fixedMonthlyFeeMonths,
    fixedMonthlyFeeTotal,
    totalManagementFee,
    totalCommitmentWithFee,
    effectiveFeePercent,
    baseFeePercent,
    exemptNodesCount,
    feeModel,
    rawGmpCeiling,
    gmpCeiling,
    gmpHeadroom,
    gmpUtilizationPct,
    deductionsOnFeeOnly: Boolean(terms.deductionsOnFeeOnly),
  };
};

export const normalizeDigits = (val: string): string =>
  String(val || '')
    .replace(/[۰-۹]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1776 + 48))
    .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1632 + 48));

export const normalizeCbsCode = (raw: any): string =>
  normalizeDigits(String(raw || ''))
    .trim()
    .replace(/\s+/g, '');

export const getCbsHierarchyDepth = (code: string): number => {
  const norm = normalizeCbsCode(code);
  if (!norm) return 0;
  const parts = norm.split('.');
  let depth = parts.length;
  const lastPart = parts[parts.length - 1];
  if (lastPart === '00' || lastPart === '0' || lastPart === '000') {
    depth = Math.max(1, depth - 1);
  }
  return depth;
};

export const findCbsParentId = (
  code: string,
  codeToIdMap: Record<string, string>
): string | null => {
  const cleanCode = normalizeCbsCode(code);
  if (!cleanCode) return null;
  const parts = cleanCode.split('.');
  if (parts.length <= 1) return null;

  const lastPart = parts[parts.length - 1];
  const isZeroHeader = lastPart === '00' || lastPart === '0' || lastPart === '000';

  if (isZeroHeader) {
    for (let i = parts.length - 2; i >= 1; i--) {
      const prefix = parts.slice(0, i).join('.');
      const candidates = [prefix, `${prefix}.00`, `${prefix}.0`];
      for (const cand of candidates) {
        if (codeToIdMap[cand] && cand !== cleanCode) return codeToIdMap[cand];
      }
    }
    return null;
  }

  // First check header format at the same level (e.g. 01.00 or 01.0 for 01.01)
  const sameLevelPrefix = parts.slice(0, -1).join('.');
  const sameLevelHeaders = [`${sameLevelPrefix}.00`, `${sameLevelPrefix}.0`, `${sameLevelPrefix}.000`];
  for (const h of sameLevelHeaders) {
    if (codeToIdMap[h] && h !== cleanCode) return codeToIdMap[h];
  }

  // Walk upward through dot segments (01.01.01 -> 01.01 -> 01)
  for (let i = parts.length - 1; i >= 1; i--) {
    const ancestorCode = parts.slice(0, i).join('.');
    const candidates = [ancestorCode, `${ancestorCode}.00`, `${ancestorCode}.0`];
    for (const cand of candidates) {
      if (codeToIdMap[cand] && cand !== cleanCode) return codeToIdMap[cand];
    }
  }

  return null;
};

export const buildDeterministicCbsNodeId = (
  projectId: string,
  code: string,
  usedIds: Set<string>
): string => {
  const safeProj = String(projectId || 'p').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeCode = normalizeCbsCode(code).replace(/[^a-zA-Z0-9_-]/g, '_') || 'node';
  const base = `cbs_${safeProj}_${safeCode}`;
  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }
  let counter = 2;
  while (usedIds.has(`${base}_${counter}`)) {
    counter++;
  }
  const unique = `${base}_${counter}`;
  usedIds.add(unique);
  return unique;
};

export const recalcCbsTreeRollups = (
  allNodes: any[],
  projectId: string,
  options?: { normalizeWeights?: boolean }
): any[] => {
  const targetPid = String(projectId).trim();
  const otherNodes = allNodes.filter((n) => String(n.projectId).trim() !== targetPid);
  const rawProjNodes = allNodes.filter((n) => String(n.projectId).trim() === targetPid);

  if (rawProjNodes.length === 0) return allNodes;

  const sorted = [...rawProjNodes].sort((a, b) =>
    normalizeCbsCode(a.code).localeCompare(normalizeCbsCode(b.code), undefined, {
      numeric: true,
      sensitivity: 'base',
    })
  );

  // Build code -> id map preserving existing IDs
  const codeToIdMap: Record<string, string> = {};
  sorted.forEach((n) => {
    const c = normalizeCbsCode(n.code);
    if (c && !codeToIdMap[c]) {
      codeToIdMap[c] = String(n.id);
    }
  });

  // Resolve parentId dynamically if hierarchical code indicates one
  const withParents = sorted.map((n) => {
    const normCode = normalizeCbsCode(n.code);
    const resolvedByCode = findCbsParentId(normCode, codeToIdMap);
    const existingParentValid =
      n.parentId && sorted.some((cand) => cand.id === n.parentId && cand.id !== n.id);
    const parentId = resolvedByCode ?? (existingParentValid ? n.parentId : null);
    return {
      ...n,
      code: normCode || n.code,
      parentId,
    };
  });

  // Compute hierarchy levels top-down
  const levelCache: Record<string, number> = {};
  const resolveLevel = (nodeId: string, visited = new Set<string>()): number => {
    if (levelCache[nodeId] !== undefined) return levelCache[nodeId];
    if (visited.has(nodeId)) return 0;
    visited.add(nodeId);
    const node = withParents.find((n) => n.id === nodeId);
    if (!node || !node.parentId) {
      levelCache[nodeId] = 0;
      return 0;
    }
    const lvl = resolveLevel(node.parentId, visited) + 1;
    levelCache[nodeId] = lvl;
    return lvl;
  };
  withParents.forEach((n) => {
    n.level = resolveLevel(n.id);
  });

  // Derive or re-normalize leaf weights so total leaf weights equal exactly 100.00%
  const parentIdSet = new Set(withParents.map((n) => n.parentId).filter(Boolean));
  const leafNodes = withParents.filter((n) => !parentIdSet.has(n.id));
  const totalLeafBudget = leafNodes.reduce((s, n) => s + Math.max(0, Number(n.budget) || 0), 0);
  const totalLeafWeight = leafNodes.reduce((s, n) => s + (Number(n.weightPercent) || 0), 0);

  if (totalLeafBudget > 0 && (options?.normalizeWeights || totalLeafWeight === 0)) {
    let runningWeight = 0;
    let largestLeaf: any = null;
    let largestBudget = -1;
    leafNodes.forEach((n) => {
      const b = Math.max(0, Number(n.budget) || 0);
      const w = Number(((b / totalLeafBudget) * 100).toFixed(2));
      n.weightPercent = w;
      runningWeight += w;
      if (b > largestBudget) {
        largestBudget = b;
        largestLeaf = n;
      }
    });
    if (largestLeaf && Math.abs(runningWeight - 100) > 0.001) {
      const remainder = Number((100 - runningWeight).toFixed(2));
      largestLeaf.weightPercent = Number(Math.max(0, largestLeaf.weightPercent + remainder).toFixed(2));
    }
  }

  // Bottom-up roll-up of budget and weightPercent
  const budgetCache: Record<string, number> = {};
  const weightCache: Record<string, number> = {};

  const computeBudget = (nodeId: string, visited = new Set<string>()): number => {
    if (budgetCache[nodeId] !== undefined) return budgetCache[nodeId];
    if (visited.has(nodeId)) return 0;
    visited.add(nodeId);
    const node = withParents.find((n) => n.id === nodeId);
    if (!node) return 0;
    const children = withParents.filter((c) => c.parentId === nodeId);
    if (children.length === 0) {
      const b = Number(node.budget || 0);
      budgetCache[nodeId] = b;
      return b;
    }
    const childrenSum = children.reduce(
      (s, ch) => s + computeBudget(ch.id, new Set(visited)),
      0
    );
    const eff = childrenSum;
    budgetCache[nodeId] = eff;
    return eff;
  };

  const computeWeight = (nodeId: string, visited = new Set<string>()): number => {
    if (weightCache[nodeId] !== undefined) return weightCache[nodeId];
    if (visited.has(nodeId)) return 0;
    visited.add(nodeId);
    const node = withParents.find((n) => n.id === nodeId);
    if (!node) return 0;
    const children = withParents.filter((c) => c.parentId === nodeId);
    if (children.length === 0) {
      const w = Number(node.weightPercent || 0);
      weightCache[nodeId] = w;
      return w;
    }
    const childrenSum = children.reduce(
      (s, ch) => s + computeWeight(ch.id, new Set(visited)),
      0
    );
    const eff = Number(childrenSum.toFixed(2));
    weightCache[nodeId] = eff;
    return eff;
  };

  const rolledUpProjNodes = withParents.map((n) => {
    const effBudget = computeBudget(n.id);
    const effWeight = computeWeight(n.id);
    const qty = Number(n.quantity || 1) || 1;
    const isLeaf = !parentIdSet.has(n.id);
    const derivedUnitPrice =
      isLeaf && n.unitPrice && Number(n.unitPrice) > 0 && Math.abs(Number(n.unitPrice) * qty - effBudget) <= Math.max(10, effBudget * 0.001)
        ? Number(n.unitPrice)
        : qty > 0
        ? Math.round(effBudget / qty)
        : effBudget;
    return {
      ...n,
      budget: effBudget,
      weightPercent: effWeight,
      unitPrice: derivedUnitPrice,
    };
  });

  return [...otherNodes, ...rolledUpProjNodes];
};

export const syncProjectMappingToCbsNodes = (
  project: Project,
  options?: {
    overrideMapping?: CbsMappingItem[];
    dispatchEvents?: boolean;
    actorName?: string;
  }
): any[] => {
  const projId = String(project.id).trim();
  let existingAll: any[] = [];
  try {
    const raw = localStorage.getItem('hamyar_cbs_nodes');
    existingAll = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(existingAll)) existingAll = [];
  } catch {
    existingAll = [];
  }

  const projectExisting = existingAll.filter((n) => String(n.projectId).trim() === projId);
  const otherNodes = existingAll.filter((n) => String(n.projectId).trim() !== projId);

  const normType = String(project.contractType || '').trim().toUpperCase();
  const isBreakdownContract =
    normType === 'CBS' || normType === 'LUMP_SUM' || normType === 'COST_PLUS';
  const isCostPlusContract = normType === 'COST_PLUS';
  const effectiveMapping: CbsMappingItem[] =
    options?.overrideMapping && options.overrideMapping.length > 0
      ? options.overrideMapping
      : isBreakdownContract && project.cbsMapping && project.cbsMapping.length > 0
      ? project.cbsMapping
      : project.wbsScheduleMapping && project.wbsScheduleMapping.length > 0
      ? project.wbsScheduleMapping
      : project.cbsMapping && project.cbsMapping.length > 0
      ? project.cbsMapping
      : [];

  const cbsPl = project.priceLists?.find(
    (pl) =>
      pl.type === 'CBS' ||
      pl.title?.includes('CBS') ||
      pl.title?.includes('ساختار شکست') ||
      pl.title?.includes('ساختار')
  );

  const resolveCostPlusDirectBudget = (w: any, feePct: number): number => {
    if (!isCostPlusContract) return Number(w.allocatedAmount ?? w.price ?? 0);
    if (w.directCostAmount !== undefined && Number.isFinite(Number(w.directCostAmount))) {
      return Math.max(0, Math.round(Number(w.directCostAmount)));
    }
    if (w.estimatedCeiling !== undefined && Number.isFinite(Number(w.estimatedCeiling))) {
      return Math.max(0, Math.round(Number(w.estimatedCeiling)));
    }
    if (w.costPlusBudgetMode === 'DIRECT_COST') {
      return Math.max(0, Math.round(Number(w.allocatedAmount ?? w.price ?? 0)));
    }
    const rawAmt = Math.max(0, Number(w.allocatedAmount ?? w.price ?? 0));
    if (w.costPlusBudgetMode === 'FEE_INCLUSIVE' && feePct > 0 && rawAmt > 0) {
      return Math.round(rawAmt / (1 + feePct / 100));
    }
    return Math.round(rawAmt);
  };

  const defaultFee = Number(
    (project as any)?.costPlusTerms?.baseManagementFeePercent ??
      (project as any)?.costPlusTerms?.managementFeePercent ??
      0
  );

  const resolveItemFeePct = (w: any): number => {
    if (w.isFeeExempt) return 0;
    if (w.costPlusFeePercent !== undefined && Number.isFinite(Number(w.costPlusFeePercent))) {
      return Math.max(0, Number(w.costPlusFeePercent));
    }
    const terms = (project as any)?.costPlusTerms;
    if (isCostPlusContract && terms?.feeModel === 'TIERED_BY_CATEGORY') {
      const cat = String(w.costCategory || '');
      if (cat.includes('ماشین') || cat.includes('تجهیز کارگاه')) {
        return Math.max(0, Number(terms.machineryEquipmentFeePercent ?? 0));
      }
      if (cat.includes('مصالح') || cat.includes('تجهیزات')) {
        return Math.max(0, Number(terms.materialsFeePercent ?? 0));
      }
      return Math.max(0, Number(terms.laborSubcontractorFeePercent ?? 0));
    }
    return Math.max(0, defaultFee);
  };

  const sourceItems =
    effectiveMapping.length > 0
      ? effectiveMapping.map((w) => {
          const isExempt = Boolean(w.isFeeExempt);
          const feePct = isCostPlusContract ? resolveItemFeePct(w) : w.costPlusFeePercent;
          const directBudget = resolveCostPlusDirectBudget(w, Number(feePct || 0));
          return {
            code: normalizeCbsCode(w.cbsCode),
            wbsCode: w.wbsCode ? String(w.wbsCode).trim() : undefined,
            targetDate: w.targetDate || w.baselineEndDate,
            description: w.description || (w as any).title || `فعالیت ${w.cbsCode}`,
            unit: w.unit || 'پروژه',
            quantity: Number(w.quantity !== undefined ? w.quantity : 1) || 1,
            weightPercent: Number(w.financialWeightPercent ?? w.weightPercent ?? 0),
            budget: directBudget,
            unitPrice: isCostPlusContract ? directBudget : Number(w.unitPrice || 0),
            milestoneCondition: w.milestoneCondition,
            costPlusFeePercent: feePct,
            isFeeExempt: isExempt,
            directCostAmount: isCostPlusContract ? directBudget : undefined,
            costPlusBudgetMode: isCostPlusContract ? ('DIRECT_COST' as const) : undefined,
            costCategory: w.costCategory,
          };
        })
      : (cbsPl?.items || []).map((it: any) => {
          const isExempt = Boolean(it.isFeeExempt);
          const feePct = isCostPlusContract ? resolveItemFeePct(it) : it.costPlusFeePercent;
          const directBudget = resolveCostPlusDirectBudget(it, Number(feePct || 0));
          return {
            code: normalizeCbsCode(it.code),
            wbsCode: it.wbsCode ? String(it.wbsCode).trim() : undefined,
            targetDate: it.targetDate,
            description: it.description || it.title || `فعالیت ${it.code}`,
            unit: it.unit || 'پروژه',
            quantity: Number(it.quantity !== undefined ? it.quantity : 1) || 1,
            weightPercent: Number(it.weightPercent || 0),
            budget: directBudget,
            unitPrice: isCostPlusContract ? directBudget : Number(it.unitPrice || 0),
            milestoneCondition: it.milestoneCondition,
            costPlusFeePercent: feePct,
            isFeeExempt: isExempt,
            directCostAmount: isCostPlusContract ? directBudget : undefined,
            costPlusBudgetMode: isCostPlusContract ? ('DIRECT_COST' as const) : undefined,
            costCategory: it.costCategory,
          };
        });

  if (sourceItems.length === 0) {
    return existingAll;
  }

  const sortedItems = [...sourceItems].sort((a, b) =>
    a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' })
  );

  const usedIds = new Set<string>();
  const existingByCode = new Map<string, any>();
  projectExisting.forEach((n) => {
    const nc = normalizeCbsCode(n.code);
    if (nc && !existingByCode.has(nc)) {
      existingByCode.set(nc, n);
    }
  });

  const codeToIdMap: Record<string, string> = {};
  const matchedExisting: (any | null)[] = [];
  const itemIds: string[] = [];

  sortedItems.forEach((item, index) => {
    const existing = existingByCode.get(item.code);
    if (existing && existing.id && !usedIds.has(String(existing.id))) {
      const id = String(existing.id);
      usedIds.add(id);
      matchedExisting[index] = existing;
      itemIds[index] = id;
      codeToIdMap[item.code] = id;
    } else {
      matchedExisting[index] = null;
      const id = buildDeterministicCbsNodeId(projId, item.code, usedIds);
      itemIds[index] = id;
      if (!codeToIdMap[item.code]) {
        codeToIdMap[item.code] = id;
      }
    }
  });

  const builtNodes = sortedItems.map((item, index) => {
    const existing = matchedExisting[index];
    const id = itemIds[index];
    const parentId = findCbsParentId(item.code, codeToIdMap);
    const qty = item.quantity > 0 ? item.quantity : 1;
    const budget = item.budget || 0;
    const unitPrice = item.unitPrice > 0 ? item.unitPrice : qty > 0 ? Math.round(budget / qty) : budget;
    const resolvedFeePct = item.isFeeExempt
      ? 0
      : item.costPlusFeePercent !== undefined
        ? item.costPlusFeePercent
        : existing?.costPlusFeePercent ?? defaultFee;

    if (existing) {
      return {
        ...existing,
        id,
        projectId: projId,
        code: item.code,
        wbsCode: item.wbsCode ?? existing.wbsCode,
        targetDate: item.targetDate ?? existing.targetDate,
        title: item.description || existing.title,
        description: item.description || existing.description || '',
        parentId,
        budget,
        weightPercent: item.weightPercent,
        unit: item.unit || existing.unit || 'پروژه',
        quantity: qty,
        unitPrice,
        milestoneCondition: item.milestoneCondition ?? existing.milestoneCondition,
        isFeeExempt: item.isFeeExempt,
        costPlusFeePercent: resolvedFeePct,
        directCostAmount: item.directCostAmount ?? existing.directCostAmount,
        costPlusBudgetMode: item.costPlusBudgetMode ?? existing.costPlusBudgetMode,
        costCategory: item.costCategory ?? existing.costCategory,
      };
    }

    return {
      id,
      projectId: projId,
      code: item.code,
      wbsCode: item.wbsCode,
      targetDate: item.targetDate,
      title: item.description || `فعالیت ${item.code}`,
      description: item.description || '',
      parentId,
      level: 0,
      sortOrder: (index + 1) * 10,
      isActive: true,
      status: 'ACTIVE',
      weightPercent: item.weightPercent,
      budget,
      unit: item.unit || 'پروژه',
      quantity: qty,
      unitPrice,
      milestoneCondition: item.milestoneCondition,
      isFeeExempt: item.isFeeExempt,
      costPlusFeePercent: resolvedFeePct,
      directCostAmount: item.directCostAmount,
      costPlusBudgetMode: item.costPlusBudgetMode,
      costCategory: item.costCategory,
      responsibleUser: options?.actorName || 'مدیر پروژه',
      notes: [],
      attachments: [],
      auditLogs: [
        {
          id: `log_sync_${Date.now()}_${index}`,
          user: options?.actorName || 'سیستم',
          action: 'SYNC_FROM_CONTRACT',
          details: 'همگام‌سازی خودکار از مشخصات قرارداد و ساختار شکست',
          date: getTodayShamsi(),
        },
      ],
    };
  });

  const merged = recalcCbsTreeRollups([...otherNodes, ...builtNodes], projId);
  localStorage.setItem('hamyar_cbs_nodes', JSON.stringify(merged));

  if (options?.dispatchEvents !== false) {
    setTimeout(() => {
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new CustomEvent('cbs-nodes-updated', { detail: { projectId: projId } }));
      window.dispatchEvent(new CustomEvent('estimates-updated', { detail: { projectId: projId } }));
      window.dispatchEvent(new CustomEvent('cbs-contracts-updated', { detail: { projectId: projId } }));
      window.dispatchEvent(new CustomEvent('wbs-updated', { detail: { projectId: projId } }));
    }, 0);
  }

  return merged;
};

export const syncCbsNodesToProjectAndPlanning = (
  targetProjId: string,
  updatedAllNodes: any[],
  options?: {
    updateContractAmount?: boolean;
    normalizeWeights?: boolean;
    recordRevision?: boolean;
    revisionVersion?: string;
    revisionAuthor?: string;
    revisionTitle?: string;
    revisionChanges?: string;
    variationOrderSync?: {
      variationId: string;
      variationNumber: string;
      variationDate: string;
      variationType?: string;
      directiveNumber?: string;
      description: string;
      netAmountDelta: number;
      gmpCeilingDelta?: number;
      durationDifference?: number;
      remove?: boolean;
    };
  }
) => {
  try {
    const projId = String(targetProjId).trim();
    const rolledUpAll = recalcCbsTreeRollups(updatedAllNodes, projId, {
      normalizeWeights: Boolean(options?.normalizeWeights),
    });
    const projNodes = rolledUpAll
      .filter((n) => String(n.projectId).trim() === projId)
      .sort((a, b) =>
        normalizeCbsCode(a.code).localeCompare(normalizeCbsCode(b.code), undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      );

    if (projNodes.length === 0) return rolledUpAll;

    const parentIdSet = new Set(projNodes.map((n) => n.parentId).filter(Boolean));
    const leafNodes = projNodes.filter((n) => !parentIdSet.has(n.id));
    const sourceNodes = leafNodes.length > 0 ? leafNodes : projNodes;

    const rootNodes = projNodes.filter((n) => !n.parentId);
    const totalContractBudget = rootNodes.reduce((s, n) => s + (Number(n.budget) || 0), 0);

    // Build financial CBS mapping preserving any existing metadata on project
    const todayShamsi = getTodayShamsi();
    const storedProjs = JSON.parse(localStorage.getItem('hamyar_projects') || '[]');
    let activeProjectObj: Project | undefined;
    let hasPreservedCustomSchedule = false;
    if (Array.isArray(storedProjs)) {
      activeProjectObj = storedProjs.find((p: any) => String(p.id).trim() === projId);
    }
    const isCostPlusProj = String(activeProjectObj?.contractType || '').trim().toUpperCase() === 'COST_PLUS';
    const costPlusSummary = isCostPlusProj
      ? computeCostPlusBaselineSummary(sourceNodes, activeProjectObj)
      : null;
    const effectiveContractTotalForBudget =
      isCostPlusProj && costPlusSummary && costPlusSummary.totalCommitmentWithFee > 0
        ? costPlusSummary.totalCommitmentWithFee
        : totalContractBudget;
    const budgetByNormCode = new Map<string, number>();
    const scheduleBudgetByNormCode = new Map<string, number>();
    let scheduleTotalBudget = 0;
    sourceNodes.forEach((n) => {
      const nc = normalizeCbsCode(n.code);
      const directBgt = Number(n.budget || 0);
      const feeInfo = isCostPlusProj
        ? resolveCostPlusNodeFeeInfo(n, activeProjectObj, undefined, directBgt)
        : null;
      const schedBgt = isCostPlusProj && feeInfo ? feeInfo.totalWithFee : directBgt;
      scheduleTotalBudget += schedBgt;
      if (nc) {
        budgetByNormCode.set(nc, directBgt);
        scheduleBudgetByNormCode.set(nc, schedBgt);
      }
    });
    if (!isCostPlusProj || scheduleTotalBudget <= 0) {
      scheduleTotalBudget = totalContractBudget;
    }

    const proRateScheduleItemsByCbs = <T extends { allocatedAmount?: number; durationDays?: number; isSummary?: boolean; isSummaryTask?: boolean; activityType?: string }>(
      items: T[],
      getCbsKey: (item: T) => string
    ): T[] => {
      const groupedIndices = new Map<string, number[]>();
      items.forEach((item, idx) => {
        if (item.isSummary || item.isSummaryTask || item.activityType === 'MILESTONE') return;
        const k = normalizeCbsCode(getCbsKey(item));
        if (!k || !scheduleBudgetByNormCode.has(k)) return;
        const arr = groupedIndices.get(k) || [];
        arr.push(idx);
        groupedIndices.set(k, arr);
      });

      const next = items.map((item) => ({ ...item }));
      groupedIndices.forEach((indices, cbsKey) => {
        const targetBudget = scheduleBudgetByNormCode.get(cbsKey) || 0;
        if (indices.length === 1) {
          next[indices[0]] = { ...next[indices[0]], allocatedAmount: targetBudget };
          return;
        }
        const totalDur = indices.reduce((s, i) => s + Math.max(1, Number(next[i].durationDays || 1)), 0);
        let allocatedSoFar = 0;
        indices.forEach((itemIdx, pos) => {
          const share =
            pos === indices.length - 1
              ? Math.max(0, targetBudget - allocatedSoFar)
              : Math.round((targetBudget * Math.max(1, Number(next[itemIdx].durationDays || 1))) / totalDur);
          allocatedSoFar += share;
          next[itemIdx] = { ...next[itemIdx], allocatedAmount: share };
        });
      });
      return next;
    };

    if (Array.isArray(storedProjs)) {
      const existingCbsMap = new Map<string, CbsMappingItem>();
      (activeProjectObj?.cbsMapping || activeProjectObj?.wbsScheduleMapping || []).forEach(
        (m: CbsMappingItem) => {
          existingCbsMap.set(normalizeCbsCode(m.cbsCode), m);
        }
      );

      const newCbsMapping: CbsMappingItem[] = sourceNodes.map((n) => {
        const old = existingCbsMap.get(normalizeCbsCode(n.code));
        const directBgt = Number(n.budget || 0);
        const isExempt = Boolean(n.isFeeExempt ?? old?.isFeeExempt);
        const feePct = isExempt
          ? 0
          : n.costPlusFeePercent !== undefined
            ? Number(n.costPlusFeePercent)
            : old?.costPlusFeePercent;
        const amtWithFee = isCostPlusProj
          ? Math.round(directBgt * (1 + Math.max(0, Number(feePct || 0)) / 100))
          : old?.allocatedAmountWithFee;
        return {
          ...(old || {}),
          cbsCode: n.code,
          wbsCode: n.wbsCode ?? old?.wbsCode,
          targetDate: n.targetDate ?? old?.targetDate,
          description: n.title,
          unit: n.unit || old?.unit || 'پروژه',
          quantity: Number(n.quantity !== undefined ? n.quantity : old?.quantity ?? 1),
          unitPrice: Number(n.unitPrice || directBgt || 0),
          allocatedAmount: directBgt,
          ...(isCostPlusProj
            ? {
                directCostAmount: directBgt,
                estimatedCeiling: directBgt,
                allocatedAmountWithFee: amtWithFee,
                costPlusBudgetMode: 'DIRECT_COST' as const,
                isFeeExempt: isExempt,
              }
            : {}),
          weightPercent: Number(n.weightPercent || 0),
          financialWeightPercent:
            totalContractBudget > 0
              ? Number(((directBgt / totalContractBudget) * 100).toFixed(2))
              : Number(n.weightPercent || 0),
          baselineStartDate: old?.baselineStartDate || activeProjectObj?.startDate || '1404/01/01',
          baselineEndDate: old?.baselineEndDate || n.targetDate || activeProjectObj?.endDate || '1404/12/29',
          durationDays: old?.durationDays || 90,
          milestoneCondition: n.milestoneCondition ?? old?.milestoneCondition,
          costPlusFeePercent: feePct,
          costCategory: n.costCategory ?? old?.costCategory,
        };
      });

      const existingSchedule = Array.isArray(activeProjectObj?.wbsScheduleMapping)
        ? activeProjectObj!.wbsScheduleMapping!
        : [];
      const isBreakdownType =
        activeProjectObj?.contractType === 'CBS' ||
        activeProjectObj?.contractType === 'LUMP_SUM' ||
        activeProjectObj?.contractType === 'COST_PLUS';
      hasPreservedCustomSchedule =
        existingSchedule.length > 0 &&
        (existingSchedule.some(
          (row) =>
            row.activityType === 'MILESTONE' ||
            Boolean(row.isSummary) ||
            Boolean(row.predecessorCodes && String(row.predecessorCodes).trim()) ||
            (row.wbsCode && normalizeCbsCode(row.wbsCode) !== normalizeCbsCode(row.cbsCode))
        ) ||
          (isBreakdownType && existingSchedule.length !== newCbsMapping.length));

      const nextScheduleMapping: CbsMappingItem[] = hasPreservedCustomSchedule
        ? proRateScheduleItemsByCbs(existingSchedule, (row) => row.cbsCode || row.linkedContractCode || '').map(
            (row) => ({
              ...row,
              financialWeightPercent:
                scheduleTotalBudget > 0 && Number(row.allocatedAmount || 0) > 0
                  ? Number((((Number(row.allocatedAmount) || 0) / scheduleTotalBudget) * 100).toFixed(2))
                  : row.financialWeightPercent,
            })
          )
        : newCbsMapping;

      const computeVoRevisionSync = (existingRevs: any[] = []) => {
        const voSync = options?.variationOrderSync;
        if (!voSync) return { nextRevisions: existingRevs, daysDelta: 0 };
        const existingRev = existingRevs.find(
          (r: any) => r.sourceVariationId === voSync.variationId || r.id === `rev_vo_${voSync.variationId}`
        );
        const prevDays = Math.max(-3650, Math.min(3650, Math.round(Number(existingRev?.durationDifference || 0)) || 0));
        const filtered = existingRevs.filter(
          (r: any) => r.sourceVariationId !== voSync.variationId && r.id !== `rev_vo_${voSync.variationId}`
        );
        if (voSync.remove) return { nextRevisions: filtered, daysDelta: -prevDays };

        const nextDays = Math.max(-3650, Math.min(3650, Math.round(Number(voSync.durationDifference || 0)) || 0));
        const mappedType: 'AMENDMENT' | 'SCOPE_CHANGE' =
          voSync.variationType === 'CEILING_AMENDMENT' || voSync.variationType === 'QUANTITY_CHANGE'
            ? 'AMENDMENT'
            : 'SCOPE_CHANGE';

        const isCeilingAmendment = voSync.variationType === 'CEILING_AMENDMENT';
        const resolvedGmpDelta =
          isCeilingAmendment
            ? Math.round(Number((voSync as any).gmpCeilingDelta ?? voSync.netAmountDelta ?? 0))
            : undefined;
        const revEntry = {
          id: `rev_vo_${voSync.variationId}`,
          version: `تغییر مقادیر شماره ${voSync.variationNumber || '۱'}`,
          type: mappedType,
          date: voSync.variationDate || todayShamsi,
          approvedDate: todayShamsi,
          changesDescription:
            voSync.description || `ابلاغیه تغییر مقادیر پیمان شماره ${voSync.variationNumber || ''}`,
          amountDifference: Math.round(Number(voSync.netAmountDelta || 0)),
          durationDifference: nextDays,
          status: 'APPROVED' as const,
          orderNumber: voSync.directiveNumber || voSync.variationNumber || '',
          clauseRef:
            activeProjectObj?.contractType === 'CBS'
              ? 'تغییر محدوده و مقادیر پیمان EPC (ماده ۲۲ نشریه ۵۴۹۰)'
              : activeProjectObj?.contractType === 'LUMP_SUM'
                ? 'تغییر کار و مقادیر پیمان سرجمع (بخشنامه ۶۴۰۵)'
                : activeProjectObj?.contractType === 'COST_PLUS'
                  ? isCeilingAmendment
                    ? 'الحاقیه اصلاح سقف تضمین‌شده (GMP) مدیریت پیمان'
                    : 'تغییر بودجه مراکز هزینه مدیریت پیمان (در چارچوب سقف GMP)'
                  : 'تغییر مقادیر پیمان (ساختار شکست)',
          sourceVariationId: voSync.variationId,
          sourceOrigin: 'TECHNICAL_OFFICE_VARIATION' as const,
          variationType: voSync.variationType || 'QUANTITY_CHANGE',
          ...(resolvedGmpDelta !== undefined ? { gmpCeilingDelta: resolvedGmpDelta } : {}),
        };
        return { nextRevisions: [...filtered, revEntry], daysDelta: nextDays - prevDays };
      };

      const updatedProjs = storedProjs.map((p: any) => {
        if (String(p.id).trim() === projId) {
          const revResult = options?.variationOrderSync
            ? computeVoRevisionSync(p.revisions || [])
            : { nextRevisions: p.revisions, daysDelta: 0 };
          const nextEndDate =
            options?.variationOrderSync && revResult.daysDelta !== 0 && p.endDate
              ? addDaysToShamsiDate(p.endDate, revResult.daysDelta)
              : undefined;
          // CRITICAL: Never overwrite immutable initialBudget when syncing a Variation Order!
          const shouldUpdateInitialBudget =
            Boolean(options?.updateContractAmount) &&
            !options?.variationOrderSync &&
            effectiveContractTotalForBudget > 0;
          return {
            ...p,
            wbsScheduleMapping: nextScheduleMapping,
            cbsMapping: newCbsMapping,
            ...(revResult.nextRevisions !== undefined ? { revisions: revResult.nextRevisions } : {}),
            ...(nextEndDate ? { endDate: nextEndDate } : {}),
            ...(shouldUpdateInitialBudget ? { initialBudget: effectiveContractTotalForBudget } : {}),
          };
        }
        return p;
      });
      localStorage.setItem('hamyar_projects', JSON.stringify(updatedProjs));

      // Update hamyar_cbs_contracts (always keep financial CBS tree)
      try {
        const storedContracts = JSON.parse(localStorage.getItem('hamyar_cbs_contracts') || '[]');
        if (Array.isArray(storedContracts)) {
          const updatedContracts = storedContracts.map((c: any) => {
            if (String(c.projectId).trim() === projId) {
              const revResult = options?.variationOrderSync
                ? computeVoRevisionSync(c.revisions || [])
                : { nextRevisions: c.revisions, daysDelta: 0 };
              const nextCurrentEndDate =
                options?.variationOrderSync && revResult.daysDelta !== 0 && c.currentEndDate
                  ? addDaysToShamsiDate(c.currentEndDate, revResult.daysDelta)
                  : undefined;
              const shouldUpdateInitialAmount =
                Boolean(options?.updateContractAmount) &&
                !options?.variationOrderSync &&
                effectiveContractTotalForBudget > 0;
              return {
                ...c,
                cbsMapping: newCbsMapping,
                ...(revResult.nextRevisions !== undefined ? { revisions: revResult.nextRevisions } : {}),
                ...(nextCurrentEndDate ? { currentEndDate: nextCurrentEndDate } : {}),
                ...(shouldUpdateInitialAmount ? { initialAmount: effectiveContractTotalForBudget } : {}),
              };
            }
            return c;
          });
          localStorage.setItem('hamyar_cbs_contracts', JSON.stringify(updatedContracts));
        }
      } catch {}
    }

    // Update hamyar_planning_activities (NEVER flatten/wipe an existing custom WBS schedule with milestones/predecessors)
    try {
      const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
      const existingProjActs = Array.isArray(storedActs)
        ? storedActs.filter((a: any) => String(a.projectId || '').trim() === projId)
        : [];
      const otherActs = Array.isArray(storedActs)
        ? storedActs.filter((a: any) => String(a.projectId || '').trim() !== projId)
        : [];

      const hasRichExistingPlanning =
        hasPreservedCustomSchedule ||
        (existingProjActs.length > 0 &&
          existingProjActs.some(
            (a: any) =>
              a.activityType === 'MILESTONE' ||
              Boolean(a.isSummaryTask) ||
              Boolean(a.predecessorCodes && String(a.predecessorCodes).trim()) ||
              (a.code && a.cbsNodeId && normalizeCbsCode(a.code) !== normalizeCbsCode(a.cbsNodeId))
          ));

      const rescaleActualProgress = (
        prevActualPct: number,
        prevAllocated: number,
        nextAllocated: number,
      ): number => {
        const pct = Number(prevActualPct || 0);
        if (!Number.isFinite(pct) || pct <= 0) return 0;
        if (prevAllocated > 0 && nextAllocated > 0 && Math.abs(nextAllocated - prevAllocated) > 1) {
          const earnedWork = (pct / 100) * prevAllocated;
          return Math.min(100, Math.max(0, Number(((earnedWork / nextAllocated) * 100).toFixed(2))));
        }
        return pct;
      };

      let syncedActs: any[];
      if (hasRichExistingPlanning) {
        const nodeCodeById = new Map<string, string>();
        sourceNodes.forEach((n: any) => {
          if (n?.id && n?.code) nodeCodeById.set(String(n.id).trim(), normalizeCbsCode(n.code));
        });
        const resolveActCbsCode = (a: any): string => {
          if (Array.isArray(a.mappedBoqCodes) && a.mappedBoqCodes.length > 0 && a.mappedBoqCodes[0]) {
            return normalizeCbsCode(a.mappedBoqCodes[0]);
          }
          if (a.linkedContractCode) return normalizeCbsCode(a.linkedContractCode);
          const nid = String(a.cbsNodeId || '').trim();
          if (nid && nodeCodeById.has(nid)) return nodeCodeById.get(nid)!;
          return normalizeCbsCode(a.cbsNodeId || a.code || '');
        };

        const prevAllocByIdx = existingProjActs.map((a: any) => Number(a.allocatedAmount || 0));
        // Compute previous budget per CBS code directly from existing planning activities (only exact 1-to-1 ratio per node)
        const prevGroupBudgetByCode = new Map<string, number>();
        existingProjActs.forEach((a: any, idx: number) => {
          if (a.isSummary || a.isSummaryTask || a.activityType === 'MILESTONE') return;
          const ck = resolveActCbsCode(a);
          if (!ck) return;
          prevGroupBudgetByCode.set(ck, (prevGroupBudgetByCode.get(ck) || 0) + (prevAllocByIdx[idx] || 0));
        });

        // Pro-rate each CBS group proportionally by its existing allocatedAmount weights (preserving split ratios like 14%/10%)
        const nextActs = existingProjActs.map((a: any) => ({ ...a }));
        const indicesByCode = new Map<string, number[]>();
        nextActs.forEach((a: any, idx: number) => {
          if (a.isSummary || a.isSummaryTask || a.activityType === 'MILESTONE') return;
          const ck = resolveActCbsCode(a);
          if (!ck || !scheduleBudgetByNormCode.has(ck)) return;
          const list = indicesByCode.get(ck) || [];
          list.push(idx);
          indicesByCode.set(ck, list);
        });

        indicesByCode.forEach((indices, ck) => {
          const targetBudget = scheduleBudgetByNormCode.get(ck) || 0;
          const prevGroupSum = prevGroupBudgetByCode.get(ck) || 0;
          if (indices.length === 1) {
            nextActs[indices[0]].allocatedAmount = targetBudget;
            return;
          }
          const basisTotal =
            prevGroupSum > 0
              ? prevGroupSum
              : indices.reduce((s, i) => s + Math.max(1, Number(nextActs[i].durationDays || 1)), 0);
          let allocatedSoFar = 0;
          indices.forEach((itemIdx, pos) => {
            const shareWeight =
              prevGroupSum > 0
                ? prevAllocByIdx[itemIdx] || 0
                : Math.max(1, Number(nextActs[itemIdx].durationDays || 1));
            const share =
              pos === indices.length - 1
                ? Math.max(0, targetBudget - allocatedSoFar)
                : Math.round((targetBudget * shareWeight) / basisTotal);
            allocatedSoFar += share;
            nextActs[itemIdx].allocatedAmount = share;
          });
        });

        syncedActs = nextActs.map((a: any, i: number) => {
          const nextAlloc = Number(a.allocatedAmount || 0);
          const scaledActual = options?.variationOrderSync
            ? rescaleActualProgress(Number(a.actualProgress || 0), prevAllocByIdx[i] || 0, nextAlloc)
            : Number(a.actualProgress || 0);
          const nextWt =
            scheduleTotalBudget > 0 && nextAlloc > 0
              ? Number(((nextAlloc / scheduleTotalBudget) * 100).toFixed(2))
              : Number(a.weightPercent ?? a.financialWeightPercent ?? 0);
          return {
            ...a,
            actualProgress: scaledActual,
            weightPercent: nextWt,
            financialWeightPercent: nextWt,
          };
        });

        // Append newly added VO leaf CBS work packages missing from the rich schedule
        if (options?.variationOrderSync && !options.variationOrderSync.remove) {
          const coveredCodes = new Set<string>(indicesByCode.keys());
          const leafNodesForPlan = sourceNodes.filter((n: any) => !parentIdSet.has(n.id));
          leafNodesForPlan.forEach((n: any, idx: number) => {
            const ck = normalizeCbsCode(n.code);
            if (!ck || coveredCodes.has(ck)) return;
            const alloc = isCostPlusProj
              ? (scheduleBudgetByNormCode.get(ck) ?? Number(n.budget || 0))
              : Number(n.budget || 0);
            const wtDenom = isCostPlusProj ? scheduleTotalBudget : totalContractBudget;
            const wt =
              wtDenom > 0 && alloc > 0
                ? Number(((alloc / wtDenom) * 100).toFixed(2))
                : Number(n.weightPercent || 0);
            syncedActs.push({
              id: `act_${projId}_vo_${ck}_${idx}`,
              projectId: projId,
              code: n.code,
              title: n.title,
              cbsNodeId: n.id,
              mappedBoqCodes: [n.code],
              weightPercent: wt,
              financialWeightPercent: wt,
              baselineStartDate: activeProjectObj?.startDate || todayShamsi,
              baselineEndDate: n.targetDate || activeProjectObj?.endDate || todayShamsi,
              durationDays: 90,
              plannedProgress: 0,
              actualProgress: 0,
              isCriticalPath: false,
              isSummaryTask: false,
              level: 2,
              status: 'NOT_STARTED',
              unit: n.unit || 'بسته',
              totalQuantity: Number(n.quantity || 1),
              unitPrice: Number(n.unitPrice || alloc),
              allocatedAmount: alloc,
              sourceVariationId: options.variationOrderSync!.variationId,
            });
          });
        }
      } else {
        const prevProjActsMap = new Map<string, any>();
        existingProjActs.forEach((a: any) => {
          const k = normalizeCbsCode(a.code || a.cbsNodeId || '');
          if (k) prevProjActsMap.set(k, a);
        });
        syncedActs = sourceNodes.map((n, idx) => {
          const key = normalizeCbsCode(n.code);
          const prevAct = prevProjActsMap.get(key);
          const nextAlloc = isCostPlusProj
            ? (scheduleBudgetByNormCode.get(key) ?? Number(n.budget || 0))
            : Number(n.budget || 0);
          const wtDenom = isCostPlusProj ? scheduleTotalBudget : totalContractBudget;
          const prevAlloc = Number(prevAct?.allocatedAmount || 0);
          const scaledActual = options?.variationOrderSync
            ? rescaleActualProgress(Number(prevAct?.actualProgress || 0), prevAlloc, nextAlloc)
            : prevAct?.actualProgress || 0;
          return {
            ...(prevAct || {}),
            id: prevAct?.id || `act_${projId}_${key}_${idx}`,
            projectId: projId,
            code: n.code,
            title: n.title,
            cbsNodeId: n.code,
            weightPercent: Number(n.weightPercent || 0),
            financialWeightPercent:
              wtDenom > 0
                ? Number(((nextAlloc / wtDenom) * 100).toFixed(2))
                : Number(n.weightPercent || 0),
            baselineStartDate:
              prevAct?.baselineStartDate || activeProjectObj?.startDate || '1404/01/01',
            baselineEndDate:
              prevAct?.baselineEndDate || n.targetDate || activeProjectObj?.endDate || '1404/12/29',
            durationDays: prevAct?.durationDays || 90,
            plannedProgress: prevAct?.plannedProgress || 0,
            actualProgress: scaledActual,
            status: prevAct?.status || 'NOT_STARTED',
            unit: n.unit || 'پروژه',
            totalQuantity: Number(n.quantity || 1),
            unitPrice: Number(n.unitPrice || n.budget || 0),
            allocatedAmount: nextAlloc,
          };
        });
      }
      localStorage.setItem(
        'hamyar_planning_activities',
        JSON.stringify([...otherActs, ...syncedActs])
      );
    } catch {}

    // Record CBS revision if requested
    if (options?.recordRevision) {
      try {
        const storedRevs = JSON.parse(localStorage.getItem('hamyar_cbs_revisions') || '[]');
        const allRevs: (CbsRevision & { projectId?: string })[] = Array.isArray(storedRevs)
          ? storedRevs
          : [];
        const projRevsCount = allRevs.filter(
          (r) => String(r.projectId || '').trim() === projId
        ).length;
        const newRev: CbsRevision & { projectId?: string; sourceVariationId?: string } = {
          id: `rev_${projId}_${Date.now()}`,
          projectId: projId,
          ...(options?.variationOrderSync?.variationId
            ? { sourceVariationId: options.variationOrderSync.variationId }
            : {}),
          version: options.revisionVersion || `V1.${projRevsCount + 1}`,
          date: todayShamsi,
          author: options.revisionAuthor || 'سیستم',
          changes:
            options.revisionChanges ||
            options.revisionTitle ||
            'به‌روزرسانی ساختار مبنا و تغییر مقادیر پیمان',
          nodeCount: projNodes.length,
          totalBudget: totalContractBudget,
          nodesSnapshot: JSON.parse(JSON.stringify(projNodes)),
        };
        localStorage.setItem(
          'hamyar_cbs_revisions',
          JSON.stringify([newRev, ...allRevs])
        );
      } catch {}
    }

    localStorage.setItem('hamyar_cbs_nodes', JSON.stringify(rolledUpAll));

    setTimeout(() => {
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new Event('projects-updated'));
      window.dispatchEvent(new CustomEvent('cbs-nodes-updated', { detail: { projectId: projId } }));
      window.dispatchEvent(new CustomEvent('cbs-contracts-updated', { detail: { projectId: projId } }));
      window.dispatchEvent(new CustomEvent('wbs-updated', { detail: { projectId: projId } }));
      window.dispatchEvent(new CustomEvent('planning-activities-updated', { detail: { projectId: projId } }));
    }, 0);

    return rolledUpAll;
  } catch (err) {
    console.error('syncCbsNodesToProjectAndPlanning error:', err);
    return updatedAllNodes;
  }
};
