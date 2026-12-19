import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Filter,
  FolderKanban,
  Layers,
  Printer,
  Scale,
  ScrollText,
  Search,
  TrendingUp,
} from 'lucide-react';
import { Project, VariationOrder, WorkflowStatus } from '../../../types';
import { normalizeCbsCode } from '../../../utils/cbsSync';
import CbsDiscrepancyOfficialPrintModal from './CbsDiscrepancyOfficialPrintModal';

interface CbsNodeLite {
  id: string;
  projectId?: string;
  code: string;
  title: string;
  parentId: string | null;
  unit?: string;
  weightPercent?: number;
  budget?: number;
  quantity?: number;
  unitPrice?: number;
  costPlusFeePercent?: number;
  milestoneCondition?: string;
}

interface CbsStmtValLite {
  cbsId: string;
  currentProgressPercent?: number;
  contractorProgressPercent?: number;
  consultantProgressPercent?: number;
  employerProgressPercent?: number;
}

interface CbsStmtLite {
  id: string;
  projectId: string;
  number: string;
  status: WorkflowStatus | string;
  isFinalFrozen?: boolean;
  values?: CbsStmtValLite[];
}

interface CbsDiscrepancyTabProps {
  selectedProjectId: string;
  currentProject: Project | undefined;
  cbsNodes: CbsNodeLite[];
  variations: VariationOrder[];
  onNavigateTab?: (tab: string) => void;
}

type DiscrepancyFilterMode =
  | 'ALL'
  | 'TRI_PARTY_DIFF'
  | 'VARIED'
  | 'OVER_CEILING'
  | 'COMPLETED'
  | 'UNBILLED';

interface ComputedDiscrepancyRow {
  id: string;
  code: string;
  title: string;
  unit: string;
  rootId: string;
  rootCode: string;
  rootTitle: string;
  initialBudget: number;
  approvedVariationDelta: number;
  pendingVariationDelta: number;
  isNewFromVariation: boolean;
  revisedBudget: number;
  weightPercent: number;
  contractorPct: number;
  contractorAmount: number;
  consultantPct: number;
  consultantAmount: number;
  certifiedPct: number;
  certifiedAmount: number;
  triPartyDiffAmount: number;
  triPartyDiffPct: number;
  budgetVarianceAmount: number;
  remainingEtc: number;
  utilizationPct: number;
  feePercent: number;
  certifiedWithFee: number;
  hasTriPartyDiff: boolean;
  hasVariation: boolean;
  isOverCeiling: boolean;
  isCompleted: boolean;
}

export const CbsDiscrepancyTab: React.FC<CbsDiscrepancyTabProps> = ({
  selectedProjectId,
  currentProject,
  cbsNodes,
  variations,
  onNavigateTab,
}) => {
  const [cbsStatements, setCbsStatements] = useState<CbsStmtLite[]>(() => {
    try {
      const raw = localStorage.getItem('hamyar_cbs_statements');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [cbsRevisions, setCbsRevisions] = useState<any[]>(() => {
    try {
      const raw = localStorage.getItem('hamyar_cbs_revisions');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRootId, setSelectedRootId] = useState<string>('ALL');
  const [filterMode, setFilterMode] = useState<DiscrepancyFilterMode>('ALL');
  const [groupByRoot, setGroupByRoot] = useState<boolean>(true);
  const [collapsedRoots, setCollapsedRoots] = useState<Set<string>>(new Set());
  const [isPrintModalOpen, setIsPrintModalOpen] = useState<boolean>(false);

  useEffect(() => {
    const syncData = () => {
      try {
        const rawStmts = localStorage.getItem('hamyar_cbs_statements');
        if (rawStmts) {
          const parsed = JSON.parse(rawStmts);
          if (Array.isArray(parsed)) setCbsStatements(parsed);
        }
      } catch {
        // ignore parse errors
      }
      try {
        const rawRevs = localStorage.getItem('hamyar_cbs_revisions');
        if (rawRevs) {
          const parsed = JSON.parse(rawRevs);
          if (Array.isArray(parsed)) setCbsRevisions(parsed);
        }
      } catch {
        // ignore parse errors
      }
    };

    window.addEventListener('cbs-statements-updated', syncData);
    window.addEventListener('cbs-nodes-updated', syncData);
    window.addEventListener('storage', syncData);
    return () => {
      window.removeEventListener('cbs-statements-updated', syncData);
      window.removeEventListener('cbs-nodes-updated', syncData);
      window.removeEventListener('storage', syncData);
    };
  }, []);

  const contractType = currentProject?.contractType || 'CBS';
  const isLumpSum = contractType === 'LUMP_SUM';
  const isCostPlus = contractType === 'COST_PLUS';
  const activeCurrency = currentProject?.currency || 'ریال';

  const defaultFeePct = Number(
    (currentProject as any)?.costPlusTerms?.baseManagementFeePercent ??
      (currentProject as any)?.costPlusTerms?.managementFeePercent ??
      12
  );

  // Allowed ceiling config by contract type
  const variationCeilingInfo = useMemo(() => {
    if (isLumpSum) {
      const plusMinus = Number(currentProject?.lumpSumTerms?.variationPlusMinusPercent ?? 25);
      const maxCeil = Number(currentProject?.lumpSumTerms?.maxVariationCeilingPercent ?? 10);
      return {
        label: `سقف تغییرات سرجمع (±${plusMinus}٪ / سقف تجمعی +${maxCeil}٪)`,
        maxIncreasePct: plusMinus,
        maxDecreasePct: plusMinus,
        netCeilingPct: maxCeil,
      };
    }
    if (isCostPlus) {
      return {
        label: 'سقف برآوردی بودجه هدف پیمان مدیریت (Target Ceiling)',
        maxIncreasePct: 25,
        maxDecreasePct: 25,
        netCeilingPct: 15,
      };
    }
    const cbsCeiling = Number(currentProject?.cbsTerms?.maxVariationCeilingPercent ?? 20);
    return {
      label: `حدود مجاز تغییرات ساختار شکست (±${cbsCeiling.toLocaleString('fa-IR')}٪ ماده ۲۲ نشریه ۵۴۹۰)`,
      maxIncreasePct: cbsCeiling,
      maxDecreasePct: cbsCeiling,
      netCeilingPct: cbsCeiling,
    };
  }, [isLumpSum, isCostPlus, currentProject]);

  const projectNodes = useMemo(() => {
    return (cbsNodes || []).filter(
      (n) => String(n.projectId || '').trim() === String(selectedProjectId).trim()
    );
  }, [cbsNodes, selectedProjectId]);

  const projectStatements = useMemo(() => {
    return cbsStatements.filter((s) => {
      if (String(s.projectId || '').trim() !== String(selectedProjectId).trim()) return false;
      const st = String(s.status || '').toUpperCase();
      return st !== WorkflowStatus.DRAFT && st !== 'DRAFT' && st !== WorkflowStatus.REJECTED && st !== 'REJECTED';
    });
  }, [cbsStatements, selectedProjectId]);

  const projectVariations = useMemo(() => {
    return (variations || []).filter(
      (v) => String(v.projectId || '').trim() === String(selectedProjectId).trim()
    );
  }, [variations, selectedProjectId]);

  // Build earliest explicit baseline (V1.0) revision map if available
  const baselineRevisionNodeMap = useMemo(() => {
    const map = new Map<string, number>();
    const projRevs = cbsRevisions
      .filter((r: any) => {
        if (String(r.projectId || '').trim() !== String(selectedProjectId).trim()) return false;
        const ver = String(r.version || '').trim().toUpperCase();
        return ver === 'V1.0' || Boolean(r.isBaseline);
      })
      .sort((a: any, b: any) => Number(a.createdAt || 0) - Number(b.createdAt || 0));

    if (projRevs.length > 0) {
      const snapNodes = Array.isArray(projRevs[0].nodes)
        ? projRevs[0].nodes
        : Array.isArray(projRevs[0].nodesSnapshot)
          ? projRevs[0].nodesSnapshot
          : [];
      snapNodes.forEach((rn: any) => {
        const nc = normalizeCbsCode(rn.code || '');
        if (nc) map.set(nc, Number(rn.budget || 0));
      });
    }
    return map;
  }, [cbsRevisions, selectedProjectId]);

  // Compute comprehensive discrepancy dataset
  const computed = useMemo(() => {
    const nodeById = new Map<string, CbsNodeLite>();
    const childrenMap = new Map<string, CbsNodeLite[]>();
    projectNodes.forEach((n) => {
      nodeById.set(n.id, n);
      if (n.parentId) {
        const list = childrenMap.get(n.parentId) || [];
        list.push(n);
        childrenMap.set(n.parentId, list);
      }
    });

    const getEffectiveNodeBudget = (node: CbsNodeLite): number => {
      const bgt = Number(node.budget || 0);
      if (bgt > 0) return bgt;
      const q = Number(node.quantity || 0);
      const up = Number(node.unitPrice || 0);
      return q > 0 && up > 0 ? Math.round(q * up) : 0;
    };

    const getRootAncestor = (node: CbsNodeLite): CbsNodeLite => {
      let curr: CbsNodeLite | undefined = node;
      const visited = new Set<string>();
      while (curr?.parentId && nodeById.has(curr.parentId) && !visited.has(curr.id)) {
        visited.add(curr.id);
        curr = nodeById.get(curr.parentId);
      }
      return curr || node;
    };

    const isDirectVarChild = (parentCode: string, childCode: string): boolean => {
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

    const isVarDescendant = (ancestorCode: string, candidateCode: string): boolean => {
      if (!ancestorCode || !candidateCode || ancestorCode === candidateCode) return false;
      if (candidateCode.startsWith(ancestorCode + '.')) return true;
      return isDirectVarChild(ancestorCode, candidateCode);
    };

    // Map Variation Orders by normalized code (leaf-only + lump-sum support)
    const approvedVarByCode = new Map<string, { delta: number; isNew: boolean }>();
    const pendingVarByCode = new Map<string, number>();

    projectVariations.forEach((vo) => {
      const st = String(vo.status || '').toUpperCase();
      if (st === WorkflowStatus.REJECTED || st === 'REJECTED') return;
      const isApproved = Boolean(
        vo.isFinalFrozen ||
          st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          st === 'APPROVED_BY_EMPLOYER' ||
          st === 'APPROVED' ||
          st === 'FINAL_APPROVED'
      );

      const voItems = vo.items || [];
      const varParentCodes = new Set<string>();
      voItems.forEach((p: any) => {
        const pCode = String(p.code || p.itemCode || '').trim();
        if (pCode && voItems.some((c: any) => isVarDescendant(pCode, String(c.code || c.itemCode || '').trim()))) {
          varParentCodes.add(pCode);
        }
      });

      voItems.forEach((item: any) => {
        const rawCode = String(item.code || item.itemCode || '').trim();
        if (!rawCode || varParentCodes.has(rawCode)) return;
        const code = normalizeCbsCode(rawCode);
        if (!code) return;

        const unitPrice = Number(item.unitPrice || 0);
        const origQty = Number(item.originalQty || 0);
        const newQty = Number(
          item.employerQty ?? item.consultantQty ?? item.contractorQty ?? origQty
        );
        const isLump = Boolean(item.isLumpSumRow) || unitPrice <= 0;
        const origAmt = Number(item.originalAmount ?? (unitPrice > 0 ? Math.round(origQty * unitPrice) : 0));
        const effAmt = Number(
          item.employerAmount ??
            item.consultantAmount ??
            item.contractorAmount ??
            (isLump ? origAmt : Math.round(newQty * unitPrice))
        );
        const delta = isLump
          ? Math.round(effAmt - origAmt)
          : Math.round((newQty - origQty) * unitPrice);
        const isNew = Boolean(item.isNewItem) || (isLump ? origAmt === 0 && effAmt > 0 : origQty === 0 && newQty > 0);

        if (isApproved) {
          const prev = approvedVarByCode.get(code) || { delta: 0, isNew: false };
          approvedVarByCode.set(code, {
            delta: prev.delta + delta,
            isNew: prev.isNew || isNew,
          });
        } else if (st !== WorkflowStatus.DRAFT && st !== 'DRAFT') {
          pendingVarByCode.set(code, (pendingVarByCode.get(code) || 0) + delta);
        }
      });
    });

    const leafNodes = projectNodes.filter((n) => !(childrenMap.get(n.id)?.length));
    const totalRevisedLeafBudget = leafNodes.reduce((s, n) => s + getEffectiveNodeBudget(n), 0);

    const rows: ComputedDiscrepancyRow[] = leafNodes.map((node) => {
      const root = getRootAncestor(node);
      const revisedBudget = getEffectiveNodeBudget(node);
      const normCode = normalizeCbsCode(node.code);
      const appVar = approvedVarByCode.get(normCode) || { delta: 0, isNew: false };
      const pendVarDelta = pendingVarByCode.get(normCode) || 0;

      const revBaseline = baselineRevisionNodeMap.get(normCode);
      const initialBudget =
        revBaseline !== undefined
          ? revBaseline
          : appVar.isNew
            ? 0
            : Math.max(0, revisedBudget - appVar.delta);

      // Sum statements cumulative per actor
      let contPctSum = 0;
      let consPctSum = 0;
      let certPctSum = 0;

      projectStatements.forEach((stmt) => {
        const val = (stmt.values || []).find(
          (v) => v.cbsId === node.id || (v as any).cbsNodeId === node.id
        );
        if (!val) return;
        const cPct = Number(val.currentProgressPercent || 0);
        const contP =
          val.contractorProgressPercent !== undefined && val.contractorProgressPercent !== null
            ? Number(val.contractorProgressPercent)
            : cPct;
        const consP =
          val.consultantProgressPercent !== undefined && val.consultantProgressPercent !== null
            ? Number(val.consultantProgressPercent)
            : contP;
        const empP =
          val.employerProgressPercent !== undefined && val.employerProgressPercent !== null
            ? Number(val.employerProgressPercent)
            : cPct;

        contPctSum += contP;
        consPctSum += consP;
        certPctSum += empP;
      });

      const contractorPct = Math.max(0, contPctSum);
      const consultantPct = Math.max(0, consPctSum);
      const certifiedPct = Math.max(0, certPctSum);

      const contractorAmount = Math.round((contractorPct / 100) * revisedBudget);
      const consultantAmount = Math.round((consultantPct / 100) * revisedBudget);
      const certifiedAmount = Math.round((certifiedPct / 100) * revisedBudget);

      const feePercent =
        node.costPlusFeePercent !== undefined ? Number(node.costPlusFeePercent) : defaultFeePct;
      const certifiedWithFee = isCostPlus
        ? Math.round(certifiedAmount * (1 + feePercent / 100))
        : certifiedAmount;

      const triPartyDiffAmount = certifiedAmount - contractorAmount;
      const triPartyDiffPct = Number((certifiedPct - contractorPct).toFixed(2));
      const budgetVarianceAmount = certifiedAmount - revisedBudget;
      const remainingEtc = Math.max(0, revisedBudget - certifiedAmount);
      const utilizationPct =
        revisedBudget > 0 ? Number(((certifiedAmount / revisedBudget) * 100).toFixed(2)) : 0;

      const hasTriPartyDiff =
        Math.abs(triPartyDiffAmount) >= 100 ||
        Math.abs(triPartyDiffPct) >= 0.05 ||
        Math.abs(consultantAmount - contractorAmount) >= 100;
      const hasVariation = Math.abs(appVar.delta) > 0 || Math.abs(pendVarDelta) > 0 || appVar.isNew;
      const isOverCeiling =
        utilizationPct > 100.05 ||
        (initialBudget > 0 && revisedBudget > initialBudget * (1 + variationCeilingInfo.maxIncreasePct / 100));
      const isCompleted = certifiedPct >= 99.9;

      const weightPercent =
        totalRevisedLeafBudget > 0
          ? Number(((revisedBudget / totalRevisedLeafBudget) * 100).toFixed(2))
          : Number(node.weightPercent || 0);

      return {
        id: node.id,
        code: node.code,
        title: node.title,
        unit: node.unit || (isLumpSum ? 'مرحله' : 'بسته'),
        rootId: root.id,
        rootCode: root.code,
        rootTitle: root.title,
        initialBudget,
        approvedVariationDelta: appVar.delta,
        pendingVariationDelta: pendVarDelta,
        isNewFromVariation: appVar.isNew,
        revisedBudget,
        weightPercent,
        contractorPct,
        contractorAmount,
        consultantPct,
        consultantAmount,
        certifiedPct,
        certifiedAmount,
        triPartyDiffAmount,
        triPartyDiffPct,
        budgetVarianceAmount,
        remainingEtc,
        utilizationPct,
        feePercent,
        certifiedWithFee,
        hasTriPartyDiff,
        hasVariation,
        isOverCeiling,
        isCompleted,
      };
    });

    const totalInitialBudget = rows.reduce((s, r) => s + r.initialBudget, 0);
    const totalRevisedBudget = rows.reduce((s, r) => s + r.revisedBudget, 0);
    const totalApprovedVariationNet = totalRevisedBudget - totalInitialBudget;
    const totalPositiveIncreases = rows.reduce(
      (s, r) =>
        s +
        (r.revisedBudget > r.initialBudget ? r.revisedBudget - r.initialBudget : 0),
      0
    );
    const totalDecreases = rows.reduce(
      (s, r) =>
        s +
        (r.initialBudget > r.revisedBudget ? r.initialBudget - r.revisedBudget : 0),
      0
    );
    const totalNewPackagesAmount = rows.reduce(
      (s, r) => s + (r.isNewFromVariation ? r.revisedBudget : 0),
      0
    );
    const totalContractorAmount = rows.reduce((s, r) => s + r.contractorAmount, 0);
    const totalConsultantAmount = rows.reduce((s, r) => s + r.consultantAmount, 0);
    const totalCertifiedAmount = rows.reduce((s, r) => s + r.certifiedAmount, 0);
    const totalCertifiedWithFee = rows.reduce((s, r) => s + r.certifiedWithFee, 0);
    const totalRemainingEtc = rows.reduce((s, r) => s + r.remainingEtc, 0);
    const totalTriPartyDiff = totalCertifiedAmount - totalContractorAmount;

    const increasePctOfContract =
      totalInitialBudget > 0 ? (totalPositiveIncreases / totalInitialBudget) * 100 : 0;
    const decreasePctOfContract =
      totalInitialBudget > 0 ? (totalDecreases / totalInitialBudget) * 100 : 0;
    const netVariationPct =
      totalInitialBudget > 0 ? (totalApprovedVariationNet / totalInitialBudget) * 100 : 0;

    const costPlusCeiling = isCostPlus
      ? Number(
          (currentProject as any)?.costPlusTerms?.estimatedCeiling ||
            (currentProject as any)?.costPlusTerms?.maxCostCeiling ||
            currentProject?.initialBudget ||
            totalRevisedBudget
        )
      : totalRevisedBudget;

    const ceilingConsumedPct =
      costPlusCeiling > 0
        ? ((isCostPlus ? totalCertifiedWithFee : totalCertifiedAmount) / costPlusCeiling) * 100
        : 0;

    const rootChapters = projectNodes
      .filter((n) => !n.parentId)
      .map((root) => {
        const chRows = rows.filter((r) => r.rootId === root.id);
        return {
          id: root.id,
          code: root.code,
          title: root.title,
          count: chRows.length,
          initialBudget: chRows.reduce((s, r) => s + r.initialBudget, 0),
          revisedBudget: chRows.reduce((s, r) => s + r.revisedBudget, 0),
          contractorAmount: chRows.reduce((s, r) => s + r.contractorAmount, 0),
          certifiedAmount: chRows.reduce((s, r) => s + r.certifiedAmount, 0),
          remainingEtc: chRows.reduce((s, r) => s + r.remainingEtc, 0),
        };
      })
      .filter((rc) => rc.count > 0);

    return {
      rows,
      rootChapters,
      totalInitialBudget,
      totalRevisedBudget,
      totalApprovedVariationNet,
      totalPositiveIncreases,
      totalDecreases,
      totalNewPackagesAmount,
      totalContractorAmount,
      totalConsultantAmount,
      totalCertifiedAmount,
      totalCertifiedWithFee,
      totalRemainingEtc,
      totalTriPartyDiff,
      increasePctOfContract,
      decreasePctOfContract,
      netVariationPct,
      costPlusCeiling,
      ceilingConsumedPct,
      triPartyDiffCount: rows.filter((r) => r.hasTriPartyDiff).length,
      overCeilingCount: rows.filter((r) => r.isOverCeiling).length,
      variedCount: rows.filter((r) => r.hasVariation).length,
      completedCount: rows.filter((r) => r.isCompleted).length,
    };
  }, [
    projectNodes,
    projectVariations,
    projectStatements,
    baselineRevisionNodeMap,
    defaultFeePct,
    isCostPlus,
    isLumpSum,
    currentProject,
    variationCeilingInfo.maxIncreasePct,
  ]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return computed.rows.filter((r) => {
      if (selectedRootId !== 'ALL' && r.rootId !== selectedRootId) return false;
      if (q) {
        const hay = `${r.code} ${r.title} ${r.rootTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filterMode === 'TRI_PARTY_DIFF' && !r.hasTriPartyDiff) return false;
      if (filterMode === 'VARIED' && !r.hasVariation) return false;
      if (filterMode === 'OVER_CEILING' && !r.isOverCeiling) return false;
      if (filterMode === 'COMPLETED' && !r.isCompleted) return false;
      if (filterMode === 'UNBILLED' && r.certifiedAmount > 0) return false;
      return true;
    });
  }, [computed.rows, searchTerm, selectedRootId, filterMode]);

  const groupedSections = useMemo(() => {
    const groups = new Map<
      string,
      { rootId: string; rootCode: string; rootTitle: string; rows: ComputedDiscrepancyRow[] }
    >();
    filteredRows.forEach((r) => {
      const existing = groups.get(r.rootId);
      if (existing) {
        existing.rows.push(r);
      } else {
        groups.set(r.rootId, {
          rootId: r.rootId,
          rootCode: r.rootCode,
          rootTitle: r.rootTitle,
          rows: [r],
        });
      }
    });
    return Array.from(groups.values());
  }, [filteredRows]);

  const toggleRootCollapse = (rootId: string) => {
    setCollapsedRoots((prev) => {
      const next = new Set(prev);
      if (next.has(rootId)) next.delete(rootId);
      else next.add(rootId);
      return next;
    });
  };

  const handleExportExcel = () => {
    const excelRows = filteredRows.map((r, idx) => ({
      'ردیف': idx + 1,
      'کد': r.code,
      'سرفصل اصلی': `${r.rootCode} - ${r.rootTitle}`,
      'شرح بسته / مرحله': r.title,
      'واحد': r.unit,
      'ضریب وزنی (%)': r.weightPercent,
      'برآورد اولیه (BAC)': r.initialBudget,
      'تغییرات / الحاقیه': r.revisedBudget - r.initialBudget,
      'سقف اصلاحی مصوب': r.revisedBudget,
      'درصد ادعای پیمانکار': Number(r.contractorPct.toFixed(2)),
      'مبلغ ادعای پیمانکار': r.contractorAmount,
      'مبلغ تایید مشاور': r.consultantAmount,
      'درصد مصوب تجمعی': Number(r.certifiedPct.toFixed(2)),
      'مبلغ مصوب تجمعی': r.certifiedAmount,
      'اختلاف سه‌جانبه (مصوب - ادعا)': r.triPartyDiffAmount,
      'مانده بودجه (ETC)': r.remainingEtc,
      'درصد جذب بودجه': r.utilizationPct,
    }));

    const ws = XLSX.utils.json_to_sheet(excelRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'کنترل مغایرت CBS');
    XLSX.writeFile(
      wb,
      `CBS_Discrepancy_${currentProject?.contractNumber || selectedProjectId}.xlsx`
    );
  };

  const hasActiveFilters = Boolean(
    searchTerm.trim() || selectedRootId !== 'ALL' || filterMode !== 'ALL'
  );

  const activeFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (selectedRootId !== 'ALL') {
      const ch = computed.rootChapters.find((c) => c.id === selectedRootId);
      if (ch) parts.push(`سرفصل: ${ch.code} - ${ch.title}`);
    }
    const modeLabels: Record<DiscrepancyFilterMode, string> = {
      ALL: '',
      TRI_PARTY_DIFF: 'اقلام دارای اختلاف سه‌جانبه',
      VARIED: 'اقلام دارای الحاقیه تغییر مقادیر',
      OVER_CEILING: 'اقلام عبور از سقف',
      COMPLETED: 'اقلام تکمیل ۱۰۰٪',
      UNBILLED: 'اقلام بدون کارکرد',
    };
    if (filterMode !== 'ALL' && modeLabels[filterMode]) {
      parts.push(`وضعیت: ${modeLabels[filterMode]}`);
    }
    if (searchTerm.trim()) {
      parts.push(`جستجو: «${searchTerm.trim()}»`);
    }
    return parts.join(' | ');
  }, [selectedRootId, computed.rootChapters, filterMode, searchTerm]);

  const handlePrintOfficialDiscrepancy = () => {
    setIsPrintModalOpen(true);
  };

  return (
    <div className="space-y-5 animate-fadeIn text-right" dir="rtl">
      {/* 4 KPI Summary Cards (Matching Unit-Price Technical Office Pattern) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Baseline vs Revised Ceiling */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-black text-stone-500 dark:text-slate-400">
                {isLumpSum
                  ? 'مبلغ اصلاحی سرجمع در برابر مبنا'
                  : isCostPlus
                    ? 'سقف بودجه هدف (Target Cost)'
                    : 'تراز برآورد مبنا (BAC) و سقف اصلاحی'}
              </p>
              <h3 className="text-xl font-black text-stone-900 dark:text-white tracking-tight mt-1 font-mono tabular-nums">
                {Math.round(computed.totalRevisedBudget).toLocaleString('fa-IR')}
                <span className="text-[10px] font-bold text-stone-400 mr-1 font-sans">
                  {activeCurrency}
                </span>
              </h3>
            </div>
            <div className="w-10 h-10 bg-stone-900 dark:bg-slate-800 text-[#ffc745] rounded-2xl flex items-center justify-center shrink-0">
              <Scale size={20} />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-stone-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-bold tabular-nums">
            <span className="text-stone-500 dark:text-slate-400">
              مبنای اولیه: {Math.round(computed.totalInitialBudget).toLocaleString('fa-IR')}
            </span>
            <span
              className={`font-mono font-black ${
                computed.netVariationPct > variationCeilingInfo.netCeilingPct
                  ? 'text-rose-600 dark:text-rose-400'
                  : computed.totalApprovedVariationNet > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              تغییر خالص: {computed.netVariationPct >= 0 ? '+' : ''}
              {computed.netVariationPct.toFixed(1)}٪
            </span>
          </div>
        </div>

        {/* Card 2: Positive Increases & New Packages vs Ceiling */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-black text-stone-500 dark:text-slate-400">
                افزایش بودجه و بسته‌های/مراحل جدید
              </p>
              <h3 className="text-xl font-black text-stone-900 dark:text-white tracking-tight mt-1 font-mono tabular-nums">
                {Math.round(computed.totalPositiveIncreases).toLocaleString('fa-IR')}
                <span className="text-[10px] font-bold text-stone-400 mr-1 font-sans">
                  {activeCurrency}
                </span>
              </h3>
            </div>
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                computed.increasePctOfContract > variationCeilingInfo.maxIncreasePct
                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400'
              }`}
            >
              <TrendingUp size={20} />
            </div>
          </div>
          <div className="mt-3 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold tabular-nums">
              <span className="text-stone-500 dark:text-slate-400">
                اقلام کاهشی: {Math.round(computed.totalDecreases).toLocaleString('fa-IR')}
              </span>
              <span
                className={`font-mono font-black ${
                  computed.increasePctOfContract > variationCeilingInfo.maxIncreasePct
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {computed.increasePctOfContract.toFixed(1)}٪ از سقف {variationCeilingInfo.maxIncreasePct}٪
              </span>
            </div>
            <div className="w-full h-1.5 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  computed.increasePctOfContract > variationCeilingInfo.maxIncreasePct
                    ? 'bg-rose-600'
                    : computed.increasePctOfContract > variationCeilingInfo.maxIncreasePct * 0.8
                      ? 'bg-amber-500'
                      : 'bg-emerald-600'
                }`}
                style={{
                  width: `${Math.min(
                    100,
                    (computed.increasePctOfContract / Math.max(1, variationCeilingInfo.maxIncreasePct)) * 100
                  )}%`,
                }}
              />
            </div>
          </div>
        </div>

        {/* Card 3: Tri-Party Claimed vs Approved Gap */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-black text-stone-500 dark:text-slate-400">
                مغایرت تجمعی ادعای پیمانکار با مصوب
              </p>
              <h3
                className={`text-xl font-black tracking-tight mt-1 font-mono tabular-nums ${
                  computed.totalTriPartyDiff < -1000
                    ? 'text-rose-700 dark:text-rose-400'
                    : computed.totalTriPartyDiff > 1000
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-stone-900 dark:text-white'
                }`}
              >
                {computed.totalTriPartyDiff > 0 ? '+' : ''}
                {Math.round(computed.totalTriPartyDiff).toLocaleString('fa-IR')}
                <span className="text-[10px] font-bold text-stone-400 mr-1 font-sans">
                  {activeCurrency}
                </span>
              </h3>
            </div>
            <div className="w-10 h-10 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-400 rounded-2xl flex items-center justify-center shrink-0">
              <ArrowLeftRight size={20} />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-stone-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-bold tabular-nums">
            <span className="text-stone-500 dark:text-slate-400">
              ادعا: {Math.round(computed.totalContractorAmount).toLocaleString('fa-IR')}
            </span>
            <span className="text-emerald-700 dark:text-emerald-400 font-mono font-black">
              مصوب: {Math.round(computed.totalCertifiedAmount).toLocaleString('fa-IR')}
            </span>
          </div>
        </div>

        {/* Card 4: Variance & Budget Absorption Audit Status */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-black text-stone-500 dark:text-slate-400">
                پایش ردیف‌های با مغایرت و جذب بودجه
              </p>
              <h3 className="text-xl font-black text-stone-900 dark:text-white tracking-tight mt-1 font-mono tabular-nums">
                {computed.ceilingConsumedPct.toFixed(1)}٪
                <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mr-2 font-sans">
                  جذب کل بودجه
                </span>
              </h3>
            </div>
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                computed.overCeilingCount > 0
                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
              }`}
            >
              <AlertTriangle size={20} />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-stone-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-bold tabular-nums">
            <span className="text-stone-500 dark:text-slate-400">
              {computed.triPartyDiffCount.toLocaleString('fa-IR')} اختلاف سه‌جانبه ·{' '}
              {computed.variedCount.toLocaleString('fa-IR')} الحاقیه
            </span>
            <span
              className={`font-black ${
                computed.overCeilingCount > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {computed.overCeilingCount > 0
                ? `${computed.overCeilingCount.toLocaleString('fa-IR')} عبور از سقف`
                : 'بدون تخطی از سقف'}
            </span>
          </div>
        </div>
      </div>

      {/* Main Control Surface */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
        {/* Toolbar & Quick Cross-Navigation */}
        <div className="p-5 border-b border-stone-200/80 dark:border-slate-800 bg-stone-50/60 dark:bg-slate-950/40 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-black text-stone-900 dark:text-white flex items-center gap-2">
                <ArrowLeftRight size={17} className="text-amber-600 dark:text-amber-400" />
                جدول تطبیقی کنترل مغایرت برآورد مبنا (CBS)، تغییرات و صورت‌وضعیت‌ها
              </h3>
              <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
                {variationCeilingInfo.label} · نمایش تجمعی صورت‌وضعیت‌های ارسال‌شده و مصوب
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onNavigateTab && (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('estimate')}
                    className="px-3 py-2 rounded-xl text-[11px] font-black bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-700 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <FolderKanban size={14} />
                    ساختار شکست مبنا
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('statements')}
                    className="px-3 py-2 rounded-xl text-[11px] font-black bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-700 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ScrollText size={14} />
                    صورت‌وضعیت‌ها
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={filteredRows.length === 0}
                className="px-3.5 py-2 rounded-xl text-[11px] font-black bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-600 hover:text-white transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet size={14} />
                خروجی اکسل
              </button>
              <button
                type="button"
                onClick={handlePrintOfficialDiscrepancy}
                disabled={computed.rows.length === 0}
                className="px-3.5 py-2 rounded-xl text-[11px] font-black bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 hover:bg-stone-800 dark:hover:bg-amber-400 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Printer size={14} />
                چاپ گزارش رسمی
              </button>
            </div>
          </div>

          {/* Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-56">
                <Search
                  size={14}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400"
                />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="جستجوی کد یا شرح..."
                  className="w-full bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl py-2 pr-8 pl-3 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500 transition-colors"
                />
              </div>

              <select
                value={selectedRootId}
                onChange={(e) => setSelectedRootId(e.target.value)}
                className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
              >
                <option value="ALL">همه سرفصل‌های اصلی ({computed.rootChapters.length})</option>
                {computed.rootChapters.map((rc) => (
                  <option key={rc.id} value={rc.id}>
                    {rc.code} — {rc.title}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setGroupByRoot((v) => !v)}
                className={`px-3 py-2 rounded-xl text-[11px] font-black border transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                  groupByRoot
                    ? 'bg-stone-900 dark:bg-slate-800 text-white border-stone-900 dark:border-slate-700'
                    : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-300 border-stone-200 dark:border-slate-700'
                }`}
              >
                <Layers size={14} />
                گروه‌بندی فصلی
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Filter size={13} className="text-stone-400 ml-1" />
              {[
                { id: 'ALL', label: `همه (${computed.rows.length})` },
                { id: 'TRI_PARTY_DIFF', label: `اختلاف سه‌جانبه (${computed.triPartyDiffCount})` },
                { id: 'VARIED', label: `دارای الحاقیه (${computed.variedCount})` },
                { id: 'OVER_CEILING', label: `عبور از سقف (${computed.overCeilingCount})` },
                { id: 'COMPLETED', label: `تکمیل ۱۰۰٪ (${computed.completedCount})` },
                { id: 'UNBILLED', label: 'بدون کارکرد' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilterMode(opt.id as DiscrepancyFilterMode)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    filterMode === opt.id
                      ? 'bg-amber-500 text-stone-950 shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 border border-stone-200/80 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse text-xs min-w-[1180px]">
            <thead>
              <tr className="bg-stone-50 dark:bg-slate-950/70 border-b border-stone-200 dark:border-slate-800 text-[10px] font-black text-stone-600 dark:text-slate-300">
                <th className="py-3 px-3 text-center w-12">#</th>
                <th className="py-3 px-3 w-24">کد</th>
                <th className="py-3 px-3 min-w-[210px]">
                  {isLumpSum ? 'شرح مرحله پرداخت' : isCostPlus ? 'شرح بسته هزینه' : 'شرح بسته کاری (CBS)'}
                </th>
                <th className="py-3 px-3 text-center w-20">وزن ٪</th>
                <th className="py-3 px-3 text-center w-32">برآورد مبنا (BAC)</th>
                <th className="py-3 px-3 text-center w-28">تغییرات مصوب</th>
                <th className="py-3 px-3 text-center w-32 bg-amber-50/40 dark:bg-amber-950/20">
                  سقف اصلاحی
                </th>
                <th className="py-3 px-3 text-center w-32 bg-blue-50/40 dark:bg-blue-950/20 text-blue-900 dark:text-blue-300">
                  ادعای پیمانکار
                </th>
                <th className="py-3 px-3 text-center w-32 bg-emerald-50/40 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-300">
                  مصوب تجمعی
                </th>
                <th className="py-3 px-3 text-center w-28">اختلاف سه‌جانبه</th>
                <th className="py-3 px-3 text-center w-32">مانده (ETC)</th>
                <th className="py-3 px-3 text-center w-24">وضعیت / ٪</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-16 text-center text-stone-400 dark:text-slate-500">
                    <div className="flex flex-col items-center gap-2">
                      <ArrowLeftRight size={36} className="opacity-30" />
                      <p className="text-sm font-black text-stone-600 dark:text-slate-300">
                        {projectNodes.length === 0
                          ? 'ساختار شکست (CBS) برای این پروژه تعریف نشده است.'
                          : 'هیچ ردیفی با فیلترهای انتخابی مطابقت ندارد.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : groupByRoot ? (
                groupedSections.map((group) => {
                  const isCollapsed = collapsedRoots.has(group.rootId);
                  const gInit = group.rows.reduce((s, r) => s + r.initialBudget, 0);
                  const gRev = group.rows.reduce((s, r) => s + r.revisedBudget, 0);
                  const gVar = gRev - gInit;
                  const gCont = group.rows.reduce((s, r) => s + r.contractorAmount, 0);
                  const gCert = group.rows.reduce((s, r) => s + r.certifiedAmount, 0);
                  const gDiff = gCert - gCont;
                  const gEtc = group.rows.reduce((s, r) => s + r.remainingEtc, 0);
                  const gPct = gRev > 0 ? (gCert / gRev) * 100 : 0;

                  return (
                    <React.Fragment key={group.rootId}>
                      <tr
                        onClick={() => toggleRootCollapse(group.rootId)}
                        className="bg-stone-100/75 dark:bg-slate-800/70 hover:bg-stone-100 dark:hover:bg-slate-800 cursor-pointer font-black text-stone-900 dark:text-white transition-colors"
                      >
                        <td className="py-2.5 px-3 text-center">
                          {isCollapsed ? (
                            <ChevronDown size={15} className="mx-auto text-stone-500" />
                          ) : (
                            <ChevronUp size={15} className="mx-auto text-stone-500" />
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-stone-700 dark:text-amber-400">
                          {group.rootCode}
                        </td>
                        <td className="py-2.5 px-3" colSpan={2}>
                          <span>{group.rootTitle}</span>
                          <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400 mr-2 tabular-nums">
                            ({group.rows.length.toLocaleString('fa-IR')} ردیف)
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                          {Math.round(gInit).toLocaleString('fa-IR')}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-center font-mono tabular-nums ${
                            gVar > 0
                              ? 'text-amber-700 dark:text-amber-400'
                              : gVar < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-stone-400 dark:text-slate-500'
                          }`}
                        >
                          {gVar !== 0 ? `${gVar > 0 ? '+' : ''}${Math.round(gVar).toLocaleString('fa-IR')}` : '۰'}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums bg-amber-50/30 dark:bg-amber-950/15">
                          {Math.round(gRev).toLocaleString('fa-IR')}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums text-blue-800 dark:text-blue-300">
                          {Math.round(gCont).toLocaleString('fa-IR')}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                          {Math.round(gCert).toLocaleString('fa-IR')}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-center font-mono tabular-nums ${
                            gDiff < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : gDiff > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-stone-400 dark:text-slate-500'
                          }`}
                        >
                          {gDiff !== 0 ? `${gDiff > 0 ? '+' : ''}${Math.round(gDiff).toLocaleString('fa-IR')}` : '۰'}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                          {Math.round(gEtc).toLocaleString('fa-IR')}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                          {gPct.toFixed(1)}٪
                        </td>
                      </tr>
                      {!isCollapsed &&
                        group.rows.map((r, idx) => (
                          <DiscrepancyLeafRow key={r.id} row={r} index={idx + 1} />
                        ))}
                    </React.Fragment>
                  );
                })
              ) : (
                filteredRows.map((r, idx) => (
                  <DiscrepancyLeafRow key={r.id} row={r} index={idx + 1} />
                ))
              )}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot>
                <tr className="bg-stone-900 dark:bg-slate-950 text-white font-black text-xs border-t-2 border-stone-800 dark:border-slate-700 tabular-nums">
                  <td colSpan={4} className="py-3.5 px-4 text-right">
                    جمع کل ردیف‌های فیلترشده ({filteredRows.length.toLocaleString('fa-IR')} ردیف)
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono">
                    {Math.round(
                      filteredRows.reduce((s, r) => s + r.initialBudget, 0)
                    ).toLocaleString('fa-IR')}
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono text-amber-300">
                    {(() => {
                      const d = filteredRows.reduce(
                        (s, r) => s + (r.revisedBudget - r.initialBudget),
                        0
                      );
                      return `${d > 0 ? '+' : ''}${Math.round(d).toLocaleString('fa-IR')}`;
                    })()}
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono text-[#ffc745]">
                    {Math.round(
                      filteredRows.reduce((s, r) => s + r.revisedBudget, 0)
                    ).toLocaleString('fa-IR')}
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono text-blue-300">
                    {Math.round(
                      filteredRows.reduce((s, r) => s + r.contractorAmount, 0)
                    ).toLocaleString('fa-IR')}
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono text-emerald-300">
                    {Math.round(
                      filteredRows.reduce((s, r) => s + r.certifiedAmount, 0)
                    ).toLocaleString('fa-IR')}
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono text-rose-300">
                    {(() => {
                      const diff = filteredRows.reduce((s, r) => s + r.triPartyDiffAmount, 0);
                      return `${diff > 0 ? '+' : ''}${Math.round(diff).toLocaleString('fa-IR')}`;
                    })()}
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono text-stone-300">
                    {Math.round(
                      filteredRows.reduce((s, r) => s + r.remainingEtc, 0)
                    ).toLocaleString('fa-IR')}
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono">
                    {(() => {
                      const totRev = filteredRows.reduce((s, r) => s + r.revisedBudget, 0);
                      const totCert = filteredRows.reduce((s, r) => s + r.certifiedAmount, 0);
                      return `${totRev > 0 ? ((totCert / totRev) * 100).toFixed(1) : '0.0'}٪`;
                    })()}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Official Print Preview Studio Modal for CBS / Lump-Sum / Cost-Plus Discrepancy */}
      <CbsDiscrepancyOfficialPrintModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        project={currentProject}
        allRows={computed.rows}
        filteredRows={filteredRows}
        summary={{
          totalInitialBudget: computed.totalInitialBudget,
          totalRevisedBudget: computed.totalRevisedBudget,
          totalPositiveIncreases: computed.totalPositiveIncreases,
          increasePctOfContract: computed.increasePctOfContract,
          totalContractorAmount: computed.totalContractorAmount,
          totalConsultantAmount: computed.totalConsultantAmount,
          totalCertifiedAmount: computed.totalCertifiedAmount,
          totalTriPartyDiff: computed.totalTriPartyDiff,
          totalRemainingEtc: computed.totalRemainingEtc,
          overallProgressPct:
            computed.totalRevisedBudget > 0
              ? (computed.totalCertifiedAmount / computed.totalRevisedBudget) * 100
              : 0,
          ceilingLabel: variationCeilingInfo.label,
        }}
        variations={projectVariations}
        cbsStatements={projectStatements}
        hasActiveFilters={hasActiveFilters}
        activeFiltersSummary={activeFiltersSummary}
        onExportExcel={handleExportExcel}
      />
    </div>
  );
};

const DiscrepancyLeafRow: React.FC<{ row: ComputedDiscrepancyRow; index: number }> = ({
  row,
  index,
}) => {
  const varDelta = row.revisedBudget - row.initialBudget;
  return (
    <tr className="bg-white dark:bg-slate-900 hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-colors">
      <td className="py-3 px-3 text-center font-mono tabular-nums text-stone-400 dark:text-slate-500">
        {index.toLocaleString('fa-IR')}
      </td>
      <td className="py-3 px-3 font-mono tabular-nums font-bold text-stone-700 dark:text-slate-300">
        {row.code}
      </td>
      <td className="py-3 px-3">
        <div className="font-bold text-stone-800 dark:text-slate-100 leading-snug">
          {row.title}
        </div>
        <div className="text-[10px] font-medium text-stone-400 dark:text-slate-500 mt-0.5">
          {row.rootTitle}
          {row.isNewFromVariation ? ' · بسته جدید الحاقیه' : ''}
        </div>
      </td>
      <td className="py-3 px-3 text-center font-mono tabular-nums font-bold text-stone-600 dark:text-slate-300">
        {row.weightPercent.toFixed(2)}٪
      </td>
      <td className="py-3 px-3 text-center font-mono tabular-nums text-stone-700 dark:text-slate-300">
        {Math.round(row.initialBudget).toLocaleString('fa-IR')}
      </td>
      <td
        className={`py-3 px-3 text-center font-mono tabular-nums font-bold ${
          varDelta > 0
            ? 'text-amber-700 dark:text-amber-400'
            : varDelta < 0
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-stone-400 dark:text-slate-500'
        }`}
      >
        {varDelta !== 0 ? `${varDelta > 0 ? '+' : ''}${Math.round(varDelta).toLocaleString('fa-IR')}` : '—'}
        {row.pendingVariationDelta !== 0 && (
          <div className="text-[9px] text-stone-400 dark:text-slate-500 mt-0.5">
            در جریان: {row.pendingVariationDelta > 0 ? '+' : ''}
            {Math.round(row.pendingVariationDelta).toLocaleString('fa-IR')}
          </div>
        )}
      </td>
      <td className="py-3 px-3 text-center font-mono tabular-nums font-black text-stone-900 dark:text-white bg-amber-50/20 dark:bg-amber-950/10">
        {Math.round(row.revisedBudget).toLocaleString('fa-IR')}
      </td>
      <td className="py-3 px-3 text-center font-mono tabular-nums bg-blue-50/20 dark:bg-blue-950/10">
        <div className="font-bold text-blue-800 dark:text-blue-300">
          {Math.round(row.contractorAmount).toLocaleString('fa-IR')}
        </div>
        <div className="text-[10px] text-blue-600/80 dark:text-blue-400/80">
          {row.contractorPct.toFixed(1)}٪
        </div>
      </td>
      <td className="py-3 px-3 text-center font-mono tabular-nums bg-emerald-50/20 dark:bg-emerald-950/10">
        <div className="font-black text-emerald-800 dark:text-emerald-300">
          {Math.round(row.certifiedAmount).toLocaleString('fa-IR')}
        </div>
        <div className="text-[10px] text-emerald-600/80 dark:text-emerald-400/80">
          {row.certifiedPct.toFixed(1)}٪
        </div>
      </td>
      <td
        className={`py-3 px-3 text-center font-mono tabular-nums font-black ${
          row.triPartyDiffAmount < -100
            ? 'text-rose-600 dark:text-rose-400'
            : row.triPartyDiffAmount > 100
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-stone-400 dark:text-slate-500'
        }`}
      >
        {Math.abs(row.triPartyDiffAmount) >= 100 ? (
          <>
            <div>
              {row.triPartyDiffAmount > 0 ? '+' : ''}
              {Math.round(row.triPartyDiffAmount).toLocaleString('fa-IR')}
            </div>
            <div className="text-[9px]">
              ({row.triPartyDiffPct > 0 ? '+' : ''}
              {row.triPartyDiffPct.toFixed(1)}٪)
            </div>
          </>
        ) : (
          'منطبق'
        )}
      </td>
      <td className="py-3 px-3 text-center font-mono tabular-nums text-stone-600 dark:text-slate-300">
        {Math.round(row.remainingEtc).toLocaleString('fa-IR')}
      </td>
      <td className="py-3 px-3 text-center font-mono tabular-nums">
        <div
          className={`font-black ${
            row.isOverCeiling
              ? 'text-rose-600 dark:text-rose-400'
              : row.isCompleted
                ? 'text-emerald-700 dark:text-emerald-400'
                : row.certifiedAmount > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-stone-400 dark:text-slate-500'
          }`}
        >
          {row.utilizationPct.toFixed(1)}٪
        </div>
        <div className="text-[9px] font-sans font-bold text-stone-500 dark:text-slate-400 mt-0.5">
          {row.isOverCeiling
            ? 'عبور از سقف'
            : row.isCompleted
              ? 'تکمیل شده'
              : row.certifiedAmount > 0
                ? 'در جریان'
                : 'آغاز نشده'}
        </div>
      </td>
    </tr>
  );
};
export default CbsDiscrepancyTab;
