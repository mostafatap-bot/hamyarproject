import { Project, CbsMappingItem, CbsRevision } from '../types';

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
    const eff = childrenSum > 0 ? childrenSum : Number(node.budget || 0);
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
    const eff =
      childrenSum > 0
        ? Number(childrenSum.toFixed(2))
        : Number(node.weightPercent || 0);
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

  const effectiveMapping: CbsMappingItem[] =
    options?.overrideMapping && options.overrideMapping.length > 0
      ? options.overrideMapping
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

  const sourceItems =
    effectiveMapping.length > 0
      ? effectiveMapping.map((w) => ({
          code: normalizeCbsCode(w.cbsCode),
          description: w.description || `فعالیت ${w.cbsCode}`,
          unit: w.unit || 'پروژه',
          quantity: Number(w.quantity !== undefined ? w.quantity : 1) || 1,
          weightPercent: Number(w.weightPercent || 0),
          budget: Number(w.allocatedAmount || 0),
          unitPrice: Number(w.unitPrice || 0),
          milestoneCondition: w.milestoneCondition,
          costPlusFeePercent: w.costPlusFeePercent,
          costCategory: w.costCategory,
        }))
      : (cbsPl?.items || []).map((it: any) => ({
          code: normalizeCbsCode(it.code),
          description: it.description || `فعالیت ${it.code}`,
          unit: it.unit || 'پروژه',
          quantity: Number(it.quantity !== undefined ? it.quantity : 1) || 1,
          weightPercent: Number(it.weightPercent || 0),
          budget: Number(it.price || 0),
          unitPrice: Number(it.unitPrice || 0),
          milestoneCondition: it.milestoneCondition,
          costPlusFeePercent: it.costPlusFeePercent,
          costCategory: it.costCategory,
        }));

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

  const defaultFee = Number(
    (project as any)?.costPlusTerms?.baseManagementFeePercent ??
      (project as any)?.costPlusTerms?.managementFeePercent ??
      12
  );

  const builtNodes = sortedItems.map((item, index) => {
    const existing = matchedExisting[index];
    const id = itemIds[index];
    const parentId = findCbsParentId(item.code, codeToIdMap);
    const qty = item.quantity > 0 ? item.quantity : 1;
    const budget = item.budget || 0;
    const unitPrice = item.unitPrice > 0 ? item.unitPrice : qty > 0 ? Math.round(budget / qty) : budget;

    if (existing) {
      return {
        ...existing,
        id,
        projectId: projId,
        code: item.code,
        title: item.description || existing.title,
        description: item.description || existing.description || '',
        parentId,
        budget,
        weightPercent: item.weightPercent,
        unit: item.unit || existing.unit || 'پروژه',
        quantity: qty,
        unitPrice,
        milestoneCondition: item.milestoneCondition ?? existing.milestoneCondition,
        costPlusFeePercent:
          item.costPlusFeePercent !== undefined
            ? item.costPlusFeePercent
            : existing.costPlusFeePercent ?? defaultFee,
        costCategory: item.costCategory ?? existing.costCategory,
      };
    }

    return {
      id,
      projectId: projId,
      code: item.code,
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
      costPlusFeePercent:
        item.costPlusFeePercent !== undefined ? item.costPlusFeePercent : defaultFee,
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
          date: new Date().toLocaleDateString('fa-IR'),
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

    // Build mapping preserving any existing dates/predecessors on project
    const storedProjs = JSON.parse(localStorage.getItem('hamyar_projects') || '[]');
    let activeProjectObj: Project | undefined;
    if (Array.isArray(storedProjs)) {
      activeProjectObj = storedProjs.find((p: any) => String(p.id).trim() === projId);
      const existingWbsMap = new Map<string, CbsMappingItem>();
      (activeProjectObj?.wbsScheduleMapping || activeProjectObj?.cbsMapping || []).forEach(
        (m: CbsMappingItem) => {
          existingWbsMap.set(normalizeCbsCode(m.cbsCode), m);
        }
      );

      const newWbsMapping: CbsMappingItem[] = sourceNodes.map((n) => {
        const old = existingWbsMap.get(normalizeCbsCode(n.code));
        return {
          ...(old || {}),
          cbsCode: n.code,
          description: n.title,
          unit: n.unit || old?.unit || 'پروژه',
          quantity: Number(n.quantity !== undefined ? n.quantity : old?.quantity ?? 1),
          unitPrice: Number(n.unitPrice || n.budget || 0),
          allocatedAmount: Number(n.budget || 0),
          weightPercent: Number(n.weightPercent || 0),
          financialWeightPercent:
            totalContractBudget > 0
              ? Number((((Number(n.budget) || 0) / totalContractBudget) * 100).toFixed(2))
              : Number(n.weightPercent || 0),
          baselineStartDate: old?.baselineStartDate || activeProjectObj?.startDate || '1404/01/01',
          baselineEndDate: old?.baselineEndDate || activeProjectObj?.endDate || '1404/12/29',
          durationDays: old?.durationDays || 90,
          milestoneCondition: n.milestoneCondition ?? old?.milestoneCondition,
          costPlusFeePercent: n.costPlusFeePercent ?? old?.costPlusFeePercent,
          costCategory: n.costCategory ?? old?.costCategory,
        };
      });

      const buildSyncedRevisions = (existingRevs: any[] = []) => {
        const voSync = options?.variationOrderSync;
        if (!voSync) return existingRevs;
        const filtered = existingRevs.filter(
          (r: any) => r.sourceVariationId !== voSync.variationId && r.id !== `rev_vo_${voSync.variationId}`
        );
        if (voSync.remove) return filtered;

        const mappedType: 'AMENDMENT' | 'SCOPE_CHANGE' =
          voSync.variationType === 'CEILING_AMENDMENT' || voSync.variationType === 'QUANTITY_CHANGE'
            ? 'AMENDMENT'
            : 'SCOPE_CHANGE';

        const revEntry = {
          id: `rev_vo_${voSync.variationId}`,
          version: `تغییر مقادیر شماره ${voSync.variationNumber || '۱'}`,
          type: mappedType,
          date: voSync.variationDate || new Date().toLocaleDateString('fa-IR'),
          approvedDate: new Date().toLocaleDateString('fa-IR'),
          changesDescription:
            voSync.description || `ابلاغیه تغییر مقادیر پیمان شماره ${voSync.variationNumber || ''}`,
          amountDifference: Math.round(Number(voSync.netAmountDelta || 0)),
          durationDifference: 0,
          status: 'APPROVED' as const,
          orderNumber: voSync.directiveNumber || voSync.variationNumber || '',
          clauseRef: 'تغییر مقادیر پیمان (ساختار شکست)',
          sourceVariationId: voSync.variationId,
          sourceOrigin: 'TECHNICAL_OFFICE_VARIATION' as const,
        };
        return [...filtered, revEntry];
      };

      const updatedProjs = storedProjs.map((p: any) => {
        if (String(p.id).trim() === projId) {
          const nextRevisions = options?.variationOrderSync
            ? buildSyncedRevisions(p.revisions || [])
            : p.revisions;
          // CRITICAL: Never overwrite immutable initialBudget when syncing a Variation Order!
          const shouldUpdateInitialBudget =
            Boolean(options?.updateContractAmount) &&
            !options?.variationOrderSync &&
            totalContractBudget > 0;
          return {
            ...p,
            wbsScheduleMapping: newWbsMapping,
            cbsMapping: newWbsMapping,
            ...(nextRevisions !== undefined ? { revisions: nextRevisions } : {}),
            ...(shouldUpdateInitialBudget ? { initialBudget: totalContractBudget } : {}),
          };
        }
        return p;
      });
      localStorage.setItem('hamyar_projects', JSON.stringify(updatedProjs));

      // Update hamyar_cbs_contracts
      try {
        const storedContracts = JSON.parse(localStorage.getItem('hamyar_cbs_contracts') || '[]');
        if (Array.isArray(storedContracts)) {
          const updatedContracts = storedContracts.map((c: any) => {
            if (String(c.projectId).trim() === projId) {
              const nextRevisions = options?.variationOrderSync
                ? buildSyncedRevisions(c.revisions || [])
                : c.revisions;
              const shouldUpdateInitialAmount =
                Boolean(options?.updateContractAmount) &&
                !options?.variationOrderSync &&
                totalContractBudget > 0;
              return {
                ...c,
                cbsMapping: newWbsMapping,
                ...(nextRevisions !== undefined ? { revisions: nextRevisions } : {}),
                ...(shouldUpdateInitialAmount ? { initialAmount: totalContractBudget } : {}),
              };
            }
            return c;
          });
          localStorage.setItem('hamyar_cbs_contracts', JSON.stringify(updatedContracts));
        }
      } catch {}
    }

    // Update hamyar_planning_activities (preserving actualProgress & dates, adding new variation leaves)
    try {
      const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
      const prevProjActsMap = new Map<string, any>();
      if (Array.isArray(storedActs)) {
        storedActs
          .filter((a: any) => String(a.projectId || '').trim() === projId)
          .forEach((a: any) => {
            const k = normalizeCbsCode(a.code || a.cbsNodeId || '');
            if (k) prevProjActsMap.set(k, a);
          });
      }
      const otherActs = Array.isArray(storedActs)
        ? storedActs.filter((a: any) => String(a.projectId || '').trim() !== projId)
        : [];
      const syncedActs = sourceNodes.map((n, idx) => {
        const key = normalizeCbsCode(n.code);
        const prevAct = prevProjActsMap.get(key);
        return {
          ...(prevAct || {}),
          id: prevAct?.id || `act_${projId}_${key}_${idx}`,
          projectId: projId,
          code: n.code,
          title: n.title,
          cbsNodeId: n.code,
          weightPercent: Number(n.weightPercent || 0),
          financialWeightPercent:
            totalContractBudget > 0
              ? Number((((Number(n.budget) || 0) / totalContractBudget) * 100).toFixed(2))
              : Number(n.weightPercent || 0),
          baselineStartDate:
            prevAct?.baselineStartDate || activeProjectObj?.startDate || '1404/01/01',
          baselineEndDate:
            prevAct?.baselineEndDate || activeProjectObj?.endDate || '1404/12/29',
          durationDays: prevAct?.durationDays || 90,
          plannedProgress: prevAct?.plannedProgress || 0,
          actualProgress: prevAct?.actualProgress || 0,
          status: prevAct?.status || 'NOT_STARTED',
          unit: n.unit || 'پروژه',
          totalQuantity: Number(n.quantity || 1),
          unitPrice: Number(n.unitPrice || n.budget || 0),
          allocatedAmount: Number(n.budget || 0),
        };
      });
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
        const newRev: CbsRevision & { projectId?: string } = {
          id: `rev_${projId}_${Date.now()}`,
          projectId: projId,
          version: options.revisionVersion || `V1.${projRevsCount + 1}`,
          date: new Date().toLocaleDateString('fa-IR'),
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
