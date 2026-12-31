import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  TrendingUp, Plus, Trash2, Edit3, Save, X, Printer, Calculator,
  FileText, Calendar, Sigma, Percent, Info, ScrollText,
  Clock, CheckCircle, ChevronDown, ChevronUp, AlertTriangle, PlusCircle, MinusCircle,
  Sliders, Layers, Filter, FileSpreadsheet, Download, Upload, Check, FolderKanban,
  RefreshCw, ShieldAlert, ShieldCheck, ArrowLeftRight, Sparkles, Search, Eye, CheckCircle2,
  Receipt, Star, Scale, Copy
} from 'lucide-react';
import {
  AdjustmentRecord, AdjustmentPeriod, ChapterPeriodIndex,
  AdjustmentFinancialSnapshot, AdjustmentSnapshotChapterLine,
  WorkflowStatus, WorkflowAction
} from '../types';
import { ModuleId, OrganizationType } from '../systemAdminTypes';
import { WorkflowService } from '../services/workflowService';
import { SystemAdminService } from '../services/systemAdminService';
import { DocumentCascadeService } from '../services/documentCascadeService';
import { formatShamsiDate } from '../utils/dateUtils';
import { ShamsiDatePicker } from '../components/ShamsiDatePicker';
import { formatUserDisplayFormal } from '../src/utils/userFormatter';
import {
  KNOWN_DISCIPLINES,
  detectDiscipline,
  getMultiDisciplineChapterTitle,
  exportAdjustmentTemplateToExcel,
  parseAdjustmentIndicesFromExcel,
  ParsedIndexRow,
} from '../src/utils/adjustmentDisciplineHelpers';
import {
  WorkflowCustodyBadge,
  WorkflowActionToolbar,
  WorkflowPipelineStepper,
} from '../src/components/workflow/WorkflowCustodyBadge';
import {
  calculateShamsiPeriodAndQuarters,
  classifyCbsNodeDiscipline,
  compareStatementsSequence,
  computeAdjustmentChapterValue,
  computeAdjustmentStatutoryEstimate,
  computeCbsStatementPeriodBreakdown,
  evaluateMetreRowFinancials,
  evaluateStatementDelayStatus,
  isAdjustmentRecordApproved,
  isDocumentArchived,
  isMinuteAllowedInStatementStatus,
  isProjectAdjustmentDisabled,
  isStatementActiveInChain,
  isStatementEmployerApproved,
  normalizeCbsCodeClean,
  resolveCbsAdjustmentConfig,
  resolveCbsRootEffectiveAmountFromBreakdown,
} from '../services/financialCalculationEngine';
import { CbsAdjustmentPanel } from '../components/adjustments/CbsAdjustmentPanel';

interface AdjustmentTabProps {
  selectedProjectId: string;
  currentProject?: any;
  estimates?: any[];
  variations?: any[];
  statements: any[];
  minutes: any[];
  metres: any[];
  getRowEffectivePrice: (row: any) => number;
  getMultipliers: (
    code: string,
    type: any,
    independentCoef: number,
    options?: { isUnbudgetedBasePriceListItem?: boolean; priceListId?: string },
  ) => { total: number };
  currentUser: any;
  orgUsers: any[];
  openWorkflowModal: (item: any, action: any) => void;
  adjustments: AdjustmentRecord[];
  setAdjustments: (adjustments: AdjustmentRecord[]) => void;
  handlePrintOfficial: (type: string, data?: any, filterContext?: any) => void;
  onOpenHistory: (item: any) => void;
  initialStatementId?: string | null;
  onClearInitialStatementId?: () => void;
  unreadRecordIds?: Set<string>;
  highlightedRecordId?: string | null;
  onRecordClick?: (recordId: string) => void;
  canCreate?: boolean;
}

const toEngDigits = (str: string) =>
  String(str || "")
    .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d).toString())
    .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d).toString());

const createSafeId = (): string => {
  if (typeof globalThis !== 'undefined' && typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `adj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
};

const parseStmtNumber = (val: any): number => {
  const cleaned = toEngDigits(String(val || "")).replace(/[^0-9]/g, "");
  return parseInt(cleaned, 10) || 0;
};

const cleanChapterCode = (rawCode?: string): string => {
  const cleaned = toEngDigits(String(rawCode || ""))
    .replace(/^[*#\s-]+/, "")
    .trim();
  if (!cleaned) return "01";
  const digitsOnly = cleaned.replace(/\D/g, "");
  if (!digitsOnly) return "01";
  if (digitsOnly.length === 5) return digitsOnly.padStart(6, "0").substring(0, 2);
  const ch = digitsOnly.substring(0, 2);
  if (ch.length === 1 && !isNaN(Number(ch))) return "0" + ch;
  return ch;
};

const parseCompositeChapterKey = (rawKey: string, fallbackDiscipline?: string): { disciplineKey: string; chapterCode: string } => {
  const str = String(rawKey || "").trim();
  if (str.includes("_")) {
    const [disc, ch] = str.split("_");
    return {
      disciplineKey: disc || fallbackDiscipline || "CIVIL",
      chapterCode: cleanChapterCode(ch),
    };
  }
  return {
    disciplineKey: fallbackDiscipline || "CIVIL",
    chapterCode: cleanChapterCode(str),
  };
};

const makeCompositeChapterKey = (disciplineKey: string, chapterCode: string): string => {
  const cleanCh = cleanChapterCode(chapterCode);
  return `${disciplineKey || "CIVIL"}_${cleanCh}`;
};

const parseShamsiParts = (dateStr?: string): { y: number; m: number; d: number } | null => {
  if (!dateStr) return null;
  const eng = toEngDigits(dateStr).trim();
  const parts = eng.split(/[\/\-]/).map((p) => parseInt(p, 10));
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  return { y: parts[0], m: parts[1], d: parts[2] };
};

// Canonical leap-year Shamsi calendar & quarter splitter is imported from services/financialCalculationEngine.ts

export default function AdjustmentTab({
  selectedProjectId,
  currentProject: propCurrentProject,
  estimates: propEstimates,
  variations: propVariations,
  statements,
  minutes,
  metres,
  getRowEffectivePrice,
  getMultipliers,
  currentUser,
  orgUsers,
  openWorkflowModal,
  adjustments,
  setAdjustments,
  handlePrintOfficial,
  onOpenHistory,
  initialStatementId,
  onClearInitialStatementId,
  unreadRecordIds,
  highlightedRecordId,
  onRecordClick,
  canCreate: propCanCreate,
}: AdjustmentTabProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<string | null>(null);
  const [modalValidationError, setModalValidationError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Partial<AdjustmentRecord>>({});

  const isRecordLockedForEdit = (adj?: AdjustmentRecord | null): boolean => {
    if (!adj) return false;
    return Boolean(
      adj.isFinalFrozen ||
      isAdjustmentRecordApproved(adj) ||
      !WorkflowService.canEdit(adj, currentUser)
    );
  };

  const isEditingLocked = useMemo(() => {
    if (!editingId) return false;
    const existing = adjustments.find(a => a.id === editingId);
    return isRecordLockedForEdit(existing);
  }, [editingId, adjustments, currentUser]);
  const [customRootInput, setCustomRootInput] = useState('');
  const [expandedRoots, setExpandedRoots] = useState<Record<string, boolean>>({});
  const [bulkBaseIndex, setBulkBaseIndex] = useState<string>('');
  const [bulkPerfIndex, setBulkPerfIndex] = useState<string>('');
  const [bulkCapIndex, setBulkCapIndex] = useState<string>('');
  const [bulkStarredBaseIndex, setBulkStarredBaseIndex] = useState<string>('');
  const [smartIndexNotice, setSmartIndexNotice] = useState<string | null>(null);
  const [activeDisciplineFilter, setActiveDisciplineFilter] = useState<string>('ALL');

  // Main Page Filtering & Expandable Drawer States
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'APPROVED' | 'PENDING' | 'DRAFT'>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'FINAL' | 'PROVISIONAL' | 'DIFFERENTIAL'>('ALL');
  const [expandedAdjustmentIds, setExpandedAdjustmentIds] = useState<Record<string, boolean>>({});
  const [showCoverageTracker, setShowCoverageTracker] = useState(true);

  // Excel Import / Export States
  const [isExcelModalOpen, setIsExcelModalOpen] = useState(false);
  const [excelPreviewRows, setExcelPreviewRows] = useState<ParsedIndexRow[]>([]);
  const [excelDetectedSheets, setExcelDetectedSheets] = useState<string[]>([]);
  const [excelTargetPeriodId, setExcelTargetPeriodId] = useState<string>('ALL');
  const [excelError, setExcelError] = useState<string | null>(null);
  const [excelSuccessMsg, setExcelSuccessMsg] = useState<string | null>(null);
  const [isProcessingExcel, setIsProcessingExcel] = useState(false);
  const excelFileInputRef = useRef<HTMLInputElement>(null);

  const [cbsSyncVer, setCbsSyncVer] = useState(0);

  useEffect(() => {
    const bump = () => setCbsSyncVer(v => v + 1);
    window.addEventListener('storage', bump);
    window.addEventListener('statements-updated', bump);
    window.addEventListener('cbs-statements-updated', bump);
    window.addEventListener('cbs-nodes-updated', bump);
    return () => {
      window.removeEventListener('storage', bump);
      window.removeEventListener('statements-updated', bump);
      window.removeEventListener('cbs-statements-updated', bump);
      window.removeEventListener('cbs-nodes-updated', bump);
    };
  }, []);

  // Combine statements prop with CBS statements from localStorage (deduplicated by id AND projectId+number)
  const allCombinedStatements = useMemo(() => {
    const normalizeStmtNumKey = (projId: any, num: any): string => {
      const parsed = parseStmtNumber(num);
      return `${String(projId || '').trim()}::${parsed > 0 ? String(parsed) : String(num || '').trim()}`;
    };

    const cbsList: any[] = [];
    try {
      const cbsRaw = localStorage.getItem('hamyar_cbs_statements');
      if (cbsRaw) {
        const parsed = JSON.parse(cbsRaw);
        if (Array.isArray(parsed)) {
          parsed.forEach((cs: any) => {
            if (cs && cs.id) cbsList.push(cs);
          });
        }
      }
    } catch (e) {
      console.error('Error loading hamyar_cbs_statements in AdjustmentTab', e);
    }

    const cbsIds = new Set<string>(cbsList.map((cs) => String(cs.id)));
    const cbsProjectNumKeys = new Set<string>(
      cbsList
        .filter((cs) => cs && !cs.isArchived && String(cs.status || '').toUpperCase() !== 'REJECTED')
        .map((cs) => normalizeStmtNumKey(cs.projectId, cs.number))
    );

    const list: any[] = [];
    statements.forEach((s: any) => {
      if (!s) return;
      if (s.id && cbsIds.has(String(s.id))) return;
      if (
        !s.isArchived &&
        String(s.status || '').toUpperCase() !== 'REJECTED' &&
        cbsProjectNumKeys.has(normalizeStmtNumKey(s.projectId, s.number))
      ) {
        return;
      }
      list.push(s);
    });
    cbsList.forEach((cs) => list.push(cs));
    return list;
  }, [statements, cbsSyncVer]);

  const projectAdjustments = useMemo(() => {
    return (adjustments || [])
      .filter(a => {
        if (!a || String(a.projectId) !== String(selectedProjectId)) return false;
        return WorkflowService.isDocumentVisibleToUser(a, currentUser, {
          projectId: String(selectedProjectId || ''),
        });
      })
      .sort((a, b) => parseStmtNumber(a.number) - parseStmtNumber(b.number));
  }, [adjustments, selectedProjectId, currentUser]);

  const projectStatements = useMemo(() => {
    return (allCombinedStatements || [])
      .filter(s => {
        if (!s || String(s.projectId) !== String(selectedProjectId) || !isStatementActiveInChain(s)) return false;
        return WorkflowService.isDocumentVisibleToUser(s, currentUser, {
          projectId: String(selectedProjectId || ''),
        });
      })
      .sort(compareStatementsSequence);
  }, [allCombinedStatements, selectedProjectId, currentUser]);

  const currentProject = useMemo(() => {
    if (propCurrentProject) return propCurrentProject;
    try {
      const pData = localStorage.getItem('hamyar_projects');
      if (pData) {
        const projects = JSON.parse(pData);
        return projects.find((p: any) => p.id === selectedProjectId);
      }
    } catch {}
    return null;
  }, [propCurrentProject, selectedProjectId]);

  const effectiveEstimates = useMemo(() => {
    if (Array.isArray(propEstimates)) return propEstimates;
    try {
      const raw = localStorage.getItem('hamyar_estimates');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }, [propEstimates, selectedProjectId]);

  const effectiveVariations = useMemo(() => {
    if (Array.isArray(propVariations)) return propVariations;
    try {
      const raw = localStorage.getItem('hamyar_variations');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }, [propVariations, selectedProjectId]);

  const effectiveDelayClaims = useMemo(() => {
    const merged: any[] = [];
    const seen = new Set<string>();
    const pushList = (key: string) => {
      try {
        const raw = localStorage.getItem(key);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          parsed.forEach((c: any) => {
            if (!c) return;
            const cid = String(c.id || '').trim();
            if (cid && seen.has(cid)) return;
            if (cid) seen.add(cid);
            merged.push(c);
          });
        }
      } catch {}
    };
    pushList('hamyar_delay_claims');
    pushList('delay_claims_list');
    return merged;
  }, [selectedProjectId, cbsSyncVer]);

  const isCbsContract = useMemo(() => {
    if (!currentProject) return false;
    const cType = String(currentProject.contractType || '').trim().toUpperCase();
    return (
      cType === 'CBS' ||
      cType === 'LUMP_SUM' ||
      cType === 'COST_PLUS' ||
      cType === 'ساختار شکست' ||
      cType === 'سرجمع' ||
      cType === 'WBS'
    );
  }, [currentProject]);

  const isContractAdjustmentDisabled = useMemo(
    () => isProjectAdjustmentDisabled(currentProject),
    [currentProject]
  );

  const selectedStatement = useMemo(() => {
    if (!formData.statementId) return null;
    return allCombinedStatements.find(s => s.id === formData.statementId);
  }, [formData.statementId, allCombinedStatements]);

  const modalDelayEval = useMemo(
    () =>
      evaluateStatementDelayStatus(currentProject, selectedStatement, {
        variations: effectiveVariations,
        delayClaims: effectiveDelayClaims,
      }),
    [currentProject, selectedStatement, effectiveVariations, effectiveDelayClaims]
  );

  const isCbsMode = useMemo(() => {
    if (!isCbsContract) {
      return false;
    }
    if (selectedStatement) {
      if (selectedStatement.type === 'CBS' || (selectedStatement.values && Array.isArray(selectedStatement.values))) {
        return true;
      }
      if (selectedStatement.selectedMinuteIds && selectedStatement.selectedMinuteIds.length > 0) {
        return false;
      }
    }
    return isCbsContract;
  }, [isCbsContract, selectedStatement]);

  /**
   * Breakdown of statement work by BOTH composite key (`${discKey}_${chapterCode}`)
   * and legacy chapter key (`${chapterCode}`) for full backward compatibility.
   */
  const getStatementChapterBreakdown = (statementId: string, excludeInvoice = true) => {
    const stmt = allCombinedStatements.find(s => s.id === statementId);
    const emptyRes = {
      netMap: new Map<string, number>(),
      currMap: new Map<string, number>(),
      prevMap: new Map<string, number>(),
      starredNetMap: new Map<string, number>(),
      chapterDisciplineMap: new Map<string, string>(),
      compositeKeys: [] as string[],
      excludedInvoiceAmount: 0,
      starredAmount: 0,
      totalCurrCumulative: 0,
      totalPrevCumulative: 0,
      totalNetPeriod: 0,
    };
    if (!stmt) return emptyRes;

    // CASE 1: Standard WBS / Unit-Price Statement (with selectedMinuteIds & metres)
    if (stmt.selectedMinuteIds && stmt.selectedMinuteIds.length > 0) {
      const projWbsStmts = allCombinedStatements
        .filter(s =>
          s &&
          s.projectId === stmt.projectId &&
          isStatementActiveInChain(s) &&
          s.selectedMinuteIds &&
          s.selectedMinuteIds.length > 0
        )
        .sort(compareStatementsSequence);

      const allowedMinuteIds = new Set<string>(
        (minutes || [])
          .filter(
            (min: any) =>
              min &&
              String(min.projectId || '') === String(stmt.projectId || '') &&
              isMinuteAllowedInStatementStatus(min, isCbsContract),
          )
          .map((min: any) => String(min.id)),
      );
      const isMinuteEligible = (mid: string) =>
        allowedMinuteIds.size === 0 || allowedMinuteIds.has(String(mid));

      const currentMinuteIds = new Set<string>();
      const prevMinuteIds = new Set<string>();

      projWbsStmts.forEach(s => {
        const cmp = compareStatementsSequence(s, stmt);
        if (s.id === stmt.id || cmp <= 0) {
          s.selectedMinuteIds?.forEach((id: string) => {
            if (isMinuteEligible(id)) currentMinuteIds.add(id);
          });
        }
        if (s.id !== stmt.id && cmp < 0) {
          s.selectedMinuteIds?.forEach((id: string) => {
            if (isMinuteEligible(id)) prevMinuteIds.add(id);
          });
        }
      });

      if (currentMinuteIds.size === 0) {
        stmt.selectedMinuteIds.forEach((id: string) => {
          if (isMinuteEligible(id)) currentMinuteIds.add(id);
        });
      }

      let excludedInvoiceAmount = 0;
      let starredAmount = 0;
      const chapterDisciplineMap = new Map<string, string>();
      const compositeSet = new Set<string>();

      const currentChapterMap = new Map<string, number>();
      const prevChapterMap = new Map<string, number>();
      const starredCurrMap = new Map<string, number>();
      const starredPrevMap = new Map<string, number>();

      const evalCtx = {
        project: currentProject,
        projectId: String(stmt.projectId || selectedProjectId || ''),
        estimates: effectiveEstimates,
        variations: effectiveVariations,
      };

      const computeRowAdjustmentAmount = (m: any): { amount: number; held: boolean } => {
        const evaluated = evaluateMetreRowFinancials(m, evalCtx, {
          quantityMode: 'ACTIVE',
          overrideUnitPrice: getRowEffectivePrice(m),
        });
        if (evaluated.isHeldForUnapprovedNewPrice) {
          return { amount: 0, held: true };
        }
        const multipliers = getMultipliers(
          m.itemCode,
          m.itemType || 'NORMAL',
          m.independentCoefficient || 1,
          {
            isUnbudgetedBasePriceListItem: evaluated.isUnbudgetedBaseItem,
            priceListId: m.priceListId,
          },
        );
        return {
          amount: m.partialTotal * evaluated.unitPrice * multipliers.total,
          held: false,
        };
      };

      currentMinuteIds.forEach((minId: string) => {
        const associatedMetres = metres.filter(m => m.minuteId === minId && !isDocumentArchived(m));
        associatedMetres.forEach(m => {
          const itemType = String(m.itemType || 'NORMAL').toUpperCase();
          const { amount, held } = computeRowAdjustmentAmount(m);
          if (held) return;

          if (!prevMinuteIds.has(minId)) {
            if (itemType === 'INVOICE') excludedInvoiceAmount += amount;
            if (itemType === 'STARRED') starredAmount += amount;
          }
          if (excludeInvoice && itemType === 'INVOICE') return;

          const chapter = cleanChapterCode(m.itemCode);
          const disc = detectDiscipline(m.priceListId || (m as any).discipline, m.itemCode, m.description);
          const compKey = makeCompositeChapterKey(disc.key, chapter);

          compositeSet.add(compKey);
          chapterDisciplineMap.set(compKey, disc.key);
          if (!chapterDisciplineMap.has(chapter)) {
            chapterDisciplineMap.set(chapter, disc.key);
          }

          // Store by composite key AND by bare chapter code (for legacy compatibility)
          currentChapterMap.set(compKey, (currentChapterMap.get(compKey) || 0) + amount);
          currentChapterMap.set(chapter, (currentChapterMap.get(chapter) || 0) + amount);

          if (itemType === 'STARRED') {
            starredCurrMap.set(compKey, (starredCurrMap.get(compKey) || 0) + amount);
            starredCurrMap.set(chapter, (starredCurrMap.get(chapter) || 0) + amount);
          }
        });
      });

      prevMinuteIds.forEach((minId: string) => {
        const associatedMetres = metres.filter(m => m.minuteId === minId && !isDocumentArchived(m));
        associatedMetres.forEach(m => {
          const itemType = String(m.itemType || 'NORMAL').toUpperCase();
          if (excludeInvoice && itemType === 'INVOICE') return;

          const { amount, held } = computeRowAdjustmentAmount(m);
          if (held) return;

          const chapter = cleanChapterCode(m.itemCode);
          const disc = detectDiscipline(m.priceListId || (m as any).discipline, m.itemCode, m.description);
          const compKey = makeCompositeChapterKey(disc.key, chapter);

          compositeSet.add(compKey);
          chapterDisciplineMap.set(compKey, disc.key);
          if (!chapterDisciplineMap.has(chapter)) {
            chapterDisciplineMap.set(chapter, disc.key);
          }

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
        const currAmount = currentChapterMap.get(key) || 0;
        const prevAmount = prevChapterMap.get(key) || 0;
        netMap.set(key, currAmount - prevAmount);

        const sCurr = starredCurrMap.get(key) || 0;
        const sPrev = starredPrevMap.get(key) || 0;
        starredNetMap.set(key, sCurr - sPrev);
      });

      const sortedCompositeKeys = Array.from(compositeSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      let totalCurrCumulative = 0;
      let totalPrevCumulative = 0;
      sortedCompositeKeys.forEach(k => {
        totalCurrCumulative += (currentChapterMap.get(k) || 0);
        totalPrevCumulative += (prevChapterMap.get(k) || 0);
      });

      return {
        netMap,
        currMap: currentChapterMap,
        prevMap: prevChapterMap,
        starredNetMap,
        chapterDisciplineMap,
        compositeKeys: sortedCompositeKeys,
        excludedInvoiceAmount,
        starredAmount,
        totalCurrCumulative,
        totalPrevCumulative,
        totalNetPeriod: totalCurrCumulative - totalPrevCumulative,
      };
    }

    return emptyRes;
  };

  const getProjectCbsNodesList = (): any[] => {
    try {
      const rawNodes = localStorage.getItem('hamyar_cbs_nodes');
      if (rawNodes) {
        const allNodes = JSON.parse(rawNodes);
        if (Array.isArray(allNodes)) {
          return allNodes.filter(
            (n: any) => n && !n.isArchived && String(n.projectId || '') === String(selectedProjectId || '')
          );
        }
      }
    } catch (e) {
      console.error("Error reading hamyar_cbs_nodes", e);
    }
    return [];
  };

  const getCbsPeriodBreakdown = (
    statementId: string,
    recordOverride?: Partial<AdjustmentRecord>
  ) => {
    const stmt = allCombinedStatements.find(s => s.id === statementId);
    const empty = {
      chapterMap: new Map<string, number>(),
      prevCumulativeMap: new Map<string, number>(),
      currCumulativeMap: new Map<string, number>(),
      rawChapterMap: new Map<string, number>(),
      foreignMap: new Map<string, number>(),
      baseChapterMap: new Map<string, number>(),
      voChapterMap: new Map<string, number>(),
      voWeightedBaseIndexMap: new Map<string, number>(),
      voMetaByCode: new Map<string, { isVoNewLeaf: boolean; variationId?: string; baseIndexPeriod?: string; baseIndexOverride?: number; isMixedWithBase?: boolean }>(),
      totalPeriodWork: 0,
      totalEligibleRialWork: 0,
      totalExcludedForeignWork: 0,
      totalBaseEligibleRialWork: 0,
      totalVoEligibleRialWork: 0,
      leafCount: 0,
    };
    if (!stmt || !Array.isArray(stmt.values)) return empty;
    const cfg = resolveCbsAdjustmentConfig(currentProject, recordOverride ?? formData, { enforceContractTerms: true });
    return computeCbsStatementPeriodBreakdown({
      projectId: String(stmt.projectId || selectedProjectId || ''),
      statement: stmt,
      cbsNodes: getProjectCbsNodesList(),
      excludeForeignPortion: cfg.excludeForeignPortion,
      foreignCurrencyPortionPercent: cfg.foreignCurrencyPortionPercent,
      projectCurrency: currentProject?.currency || 'ریال',
    });
  };

  const getChapterAmounts = (
    statementId: string,
    excludeInvoice = formData.excludeInvoiceItems !== false,
    recordOverride?: Partial<AdjustmentRecord>
  ) => {
    const stmt = allCombinedStatements.find(s => s.id === statementId);
    if (!stmt) return new Map<string, number>();

    if (stmt.selectedMinuteIds && stmt.selectedMinuteIds.length > 0) {
      return getStatementChapterBreakdown(statementId, excludeInvoice).netMap;
    }

    // CASE 2: CBS Statement — uses authoritative period progress directly (never curr-prev, never full-budget fallback)
    if (stmt.values && Array.isArray(stmt.values)) {
      return getCbsPeriodBreakdown(statementId, recordOverride).chapterMap;
    }

    return new Map<string, number>();
  };

  interface CbsItemNode {
    id: string;
    code: string;
    title: string;
    budget: number;
    parentId: string | null;
    disciplineKey?: 'ENG' | 'PROC' | 'CONST' | 'OTHER';
    isForeignCurrency?: boolean;
    children: CbsItemNode[];
  }

  const getProjectCbsTree = (): CbsItemNode[] => {
    const projNodes = getProjectCbsNodesList();
    const itemMap = new Map<string, CbsItemNode>();
    const codeMap = new Map<string, CbsItemNode>();
    const normProjCurr = String(currentProject?.currency || 'ریال').trim().toUpperCase();

    projNodes.forEach(n => {
      const code = normalizeCbsCodeClean(n.code) || '01';
      let b = Number(n.budget ?? n.totalPrice) || 0;
      if (b === 0 && n.quantity && n.unitPrice) b = n.quantity * n.unitPrice;
      const nodeCurr = String(n.currency || '').trim().toUpperCase();
      const isFx =
        n.isForeignCurrency === true ||
        Boolean(
          nodeCurr &&
            nodeCurr !== 'ریال' &&
            nodeCurr !== 'IRR' &&
            nodeCurr !== 'RIAL' &&
            nodeCurr !== normProjCurr
        );

      const node: CbsItemNode = {
        id: String(n.id),
        code,
        title: n.title || `آیتم ${code}`,
        budget: b,
        parentId: n.parentId ? String(n.parentId) : null,
        disciplineKey: classifyCbsNodeDiscipline(n),
        isForeignCurrency: isFx,
        children: []
      };
      itemMap.set(node.id, node);
      codeMap.set(node.code, node);
    });

    const roots: CbsItemNode[] = [];

    itemMap.forEach(node => {
      if (node.parentId && itemMap.has(node.parentId)) {
        itemMap.get(node.parentId)!.children.push(node);
      } else {
        if (node.code.includes('.')) {
          const pCode = node.code.split('.').slice(0, -1).join('.');
          if (codeMap.has(pCode)) {
            codeMap.get(pCode)!.children.push(node);
            return;
          }
        }
        roots.push(node);
      }
    });

    if (formData.statementId) {
      const stmtMap = getChapterAmounts(formData.statementId);
      stmtMap.forEach((_, code) => {
        if (!code.includes('_') && !codeMap.has(code) && !roots.some(r => r.code === code)) {
          const extraNode: CbsItemNode = {
            id: 'extra_' + code,
            code,
            title: getChapterTitle(code),
            budget: 0,
            parentId: null,
            children: []
          };
          roots.push(extraNode);
        }
      });
    }

    const sortNodes = (nodes: CbsItemNode[]) => {
      nodes.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
      nodes.forEach(n => sortNodes(n.children));
    };
    sortNodes(roots);

    return roots;
  };

  const getAllChildCodes = (node: CbsItemNode): string[] => {
    let list: string[] = [];
    node.children.forEach(c => {
      list.push(c.code);
      list.push(...getAllChildCodes(c));
    });
    return list;
  };

  const getActiveMainRootCodes = (selectedCodes: string[]): string[] => {
    if (!isCbsMode) {
      return Array.from(new Set(selectedCodes)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    }
    const tree = getProjectCbsTree();
    const activeRoots = new Set<string>();

    tree.forEach(root => {
      const childCodes = getAllChildCodes(root);
      const isSelected = selectedCodes.includes(root.code) || childCodes.some(c => selectedCodes.includes(c));
      if (isSelected) {
        activeRoots.add(root.code);
      }
    });

    selectedCodes.forEach(code => {
      if (!code.includes('.')) {
        let padded = code.length === 1 && !isNaN(Number(code)) ? '0' + code : code;
        activeRoots.add(padded);
      } else {
        const r = code.split('.')[0];
        let padded = r.length === 1 && !isNaN(Number(r)) ? '0' + r : r;
        activeRoots.add(padded);
      }
    });

    return Array.from(activeRoots).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  };

  const getTopSelectedSubNodesSum = (
    node: CbsItemNode,
    selectedSet: Set<string>,
    chapterMap: Map<string, number>
  ): number => {
    let sum = 0;
    for (const child of node.children) {
      if (selectedSet.has(child.code)) {
        sum += (chapterMap.get(child.code) || 0);
      } else {
        sum += getTopSelectedSubNodesSum(child, selectedSet, chapterMap);
      }
    }
    return sum;
  };

  const getRootEffectiveAmount = (
    rootCode: string,
    statementId: string,
    selectedCodes?: string[],
    disciplineKey?: string,
    excludeInvoice = true,
    recordOverride?: Partial<AdjustmentRecord>
  ): number => {
    const chapterMap = getChapterAmounts(statementId, excludeInvoice, recordOverride);
    if (!isCbsMode) {
      if (rootCode.includes('_')) {
        return chapterMap.get(rootCode) ?? chapterMap.get(parseCompositeChapterKey(rootCode).chapterCode) ?? 0;
      }
      if (disciplineKey) {
        const comp = makeCompositeChapterKey(disciplineKey, rootCode);
        if (chapterMap.has(comp)) return chapterMap.get(comp) || 0;
      }
      return chapterMap.get(rootCode) || 0;
    }

    return resolveCbsRootEffectiveAmountFromBreakdown({
      rootCode,
      cbsNodes: getProjectCbsNodesList(),
      projectId: String(selectedProjectId || ''),
      amountMap: chapterMap,
      selectedCodes,
    });
  };

  const updateSelectedRootCodes = (newCodes: string[]) => {
    const sortedCodes = Array.from(new Set(newCodes)).sort();
    const activeMainRootCodes = isCbsMode ? getActiveMainRootCodes(sortedCodes) : sortedCodes;

    setFormData(prev => {
      const newPeriods = (prev.periods || []).map(p => {
        const existingMap = new Map((p.indices || []).map(i => [i.chapterCode, i]));
        const updatedIndices = activeMainRootCodes.map(code => {
          return existingMap.get(code) || { chapterCode: code, baseIndex: 100, performanceIndex: 100, capIndex: 100 };
        });
        return { ...p, indices: updatedIndices };
      });
      return { ...prev, selectedRootCodes: sortedCodes, periods: newPeriods };
    });
  };

  const toggleRootTreeNode = (root: CbsItemNode) => {
    const selected = formData.selectedRootCodes || [];
    const childCodes = getAllChildCodes(root);

    const isRootSelected = selected.includes(root.code);
    const selectedChildrenCount = childCodes.filter(c => selected.includes(c)).length;
    const isFullySelected = isRootSelected || (childCodes.length > 0 && selectedChildrenCount === childCodes.length);

    let nextCodes: string[];
    if (isFullySelected || selectedChildrenCount > 0) {
      nextCodes = selected.filter(c => c !== root.code && !childCodes.includes(c));
    } else {
      if (childCodes.length > 0) {
        nextCodes = Array.from(new Set([...selected, root.code, ...childCodes]));
      } else {
        nextCodes = Array.from(new Set([...selected, root.code]));
      }
    }
    updateSelectedRootCodes(nextCodes);
  };

  const toggleSubTreeNode = (sub: CbsItemNode, root: CbsItemNode) => {
    const selected = formData.selectedRootCodes || [];
    const childCodes = getAllChildCodes(root);
    const subChildCodes = getAllChildCodes(sub);
    const allSubBranchCodes = [sub.code, ...subChildCodes];
    const isSubSelected = selected.includes(sub.code);

    let nextCodes = [...selected];

    if (isSubSelected) {
      nextCodes = nextCodes.filter(c => !allSubBranchCodes.includes(c));
      nextCodes = nextCodes.filter(c => c !== root.code);
    } else {
      nextCodes = Array.from(new Set([...nextCodes, ...allSubBranchCodes]));
      const allSelected = childCodes.every(c => nextCodes.includes(c));
      if (allSelected) {
        nextCodes.push(root.code);
      }
    }
    updateSelectedRootCodes(nextCodes);
  };

  const selectAllSubNodesOfRoot = (root: CbsItemNode) => {
    const selected = (formData.selectedRootCodes || []);
    const childCodes = getAllChildCodes(root);
    const nextCodes = Array.from(new Set([...selected, root.code, ...childCodes]));
    updateSelectedRootCodes(nextCodes);
  };

  const deselectAllSubNodesOfRoot = (root: CbsItemNode) => {
    const childCodes = getAllChildCodes(root);
    const nextCodes = (formData.selectedRootCodes || []).filter(c => c !== root.code && !childCodes.includes(c));
    updateSelectedRootCodes(nextCodes);
  };

  const selectAllRootCodes = () => {
    const tree = getProjectCbsTree();
    const allCodes: string[] = [];
    tree.forEach(r => {
      allCodes.push(r.code);
      allCodes.push(...getAllChildCodes(r));
    });
    updateSelectedRootCodes(allCodes);
  };

  const selectAllNodesAndSubNodes = () => {
    const tree = getProjectCbsTree();
    const allCodes: string[] = [];
    tree.forEach(r => {
      allCodes.push(r.code);
      allCodes.push(...getAllChildCodes(r));
    });
    updateSelectedRootCodes(allCodes);
  };

  const deselectAllRootCodes = () => {
    updateSelectedRootCodes([]);
  };

  const toggleExpandRoot = (rootCode: string) => {
    setExpandedRoots(prev => ({ ...prev, [rootCode]: !prev[rootCode] }));
  };

  const handleAddCustomRootCode = () => {
    if (!customRootInput.trim()) return;
    let code = customRootInput.trim();
    if (code.length === 1 && !isNaN(Number(code))) code = '0' + code;
    const currentCodes = formData.selectedRootCodes || [];
    if (!currentCodes.includes(code)) {
      updateSelectedRootCodes([...currentCodes, code]);
    }
    setCustomRootInput('');
  };

  const getChapterTitle = (codeOrComposite: string, disciplineKey?: string) => {
    const { disciplineKey: parsedDisc, chapterCode } = parseCompositeChapterKey(codeOrComposite, disciplineKey);
    const effectiveDisc = disciplineKey || parsedDisc || 'CIVIL';

    try {
      const rawNodes = localStorage.getItem('hamyar_cbs_nodes');
      if (rawNodes && isCbsContract) {
        const allNodes = JSON.parse(rawNodes);
        const matched = allNodes.find((n: any) =>
          n.projectId === selectedProjectId &&
          (n.code === chapterCode || n.code.startsWith(chapterCode + '.') || String(n.code).split('.')[0] === chapterCode)
        );
        if (matched) return matched.title;
      }
    } catch (e) {}

    const padded = cleanChapterCode(chapterCode);

    if (effectiveDisc === 'CIVIL') {
      try {
        const rawEstimates = localStorage.getItem('hamyar_estimates');
        let items: any[] = [];
        if (rawEstimates) {
          const ests = JSON.parse(rawEstimates);
          items = items.concat(ests.filter((e: any) => e.projectId === selectedProjectId && e.code && cleanChapterCode(e.code) === padded));
        }
        if (items.length > 0) {
          const combinedDesc = items
            .map((it) => (it.desc || it.description || it.title || "").toLowerCase())
            .join(" ");

          const hasConcrete =
            combinedDesc.includes("بتن") ||
            combinedDesc.includes("درجا") ||
            combinedDesc.includes("بتن ریزی") ||
            combinedDesc.includes("بتن‌ریزی") ||
            combinedDesc.includes("عیار") ||
            combinedDesc.includes("مگر");

          const hasPrecastOrBlock =
            combinedDesc.includes("پیش ساخته") ||
            combinedDesc.includes("پیش‌ساخته") ||
            combinedDesc.includes("بلوک") ||
            combinedDesc.includes("بلوک‌چینی") ||
            combinedDesc.includes("بلوک چینی");

          if (padded === "08" || padded === "07" || padded === "12" || padded === "10") {
            if (hasConcrete && !hasPrecastOrBlock) {
              return "کارهای بتنی درجا";
            }
            if (hasPrecastOrBlock) {
              return "بتن پیش‌ساخته و بلوک‌چینی";
            }
          }
        }
      } catch (e) {}
    }

    return getMultiDisciplineChapterTitle(effectiveDisc, padded);
  };

  /**
   * Circular 101/173073 Formula for a single chapter row:
   * - Supports Unauthorized Delay cap index: min(I, I_cap)
   * - Supports Starred items custom base index override if specified
   */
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
    adjustableFactor = 1
  ) => {
    return computeAdjustmentChapterValue({
      amount,
      baseIdx,
      perfIdx,
      ratio,
      coeff,
      delayType,
      capIdx,
      starredPortionAmount,
      starredBaseIndexOverride,
      adjustableFactor,
    }).val;
  };

  /**
   * Build an immutable financial snapshot of chapter & period adjustment lines.
   * Locked permanently once Employer approves / freezes the adjustment record.
   */
  const buildAdjustmentFinancialSnapshot = (
    record: Partial<AdjustmentRecord>,
    isFrozenSnapshot = false
  ): AdjustmentFinancialSnapshot | undefined => {
    if (!record.statementId) return undefined;
    const cbsCfg = isCbsMode
      ? resolveCbsAdjustmentConfig(currentProject, record, { enforceContractTerms: true })
      : null;
    const adjustableFactor = cbsCfg ? cbsCfg.adjustableFactor : 1;
    const coeff = record.coefficient ?? (cbsCfg ? cbsCfg.suggestedDefaultCoeff : 0.95);
    const excludeInvoice = record.excludeInvoiceItems !== false;
    const breakdown = !isCbsMode ? getStatementChapterBreakdown(record.statementId, excludeInvoice) : null;
    const cbsBreakdown = isCbsMode ? getCbsPeriodBreakdown(record.statementId, record) : null;
    const totalDays = record.totalDays || 1;
    const selectedCodes = record.selectedRootCodes;
    const chapterLines: AdjustmentSnapshotChapterLine[] = [];

    let grossTotal = 0;
    let totalWeightedWork = 0;
    let weightedRawGrowthSum = 0;
    let totalExcludedForeign = 0;

    record.periods?.forEach(period => {
      const ratio = period.days / totalDays;
      period.indices.forEach(idx => {
        if (selectedCodes && selectedCodes.length > 0 && !selectedCodes.includes(idx.chapterCode)) {
          if (isCbsMode) {
            const tree = getProjectCbsTree();
            const rNode = tree.find(r => r.code === idx.chapterCode);
            if (rNode) {
              const childCodes = getAllChildCodes(rNode);
              const hasSelectedChild = childCodes.some(c => selectedCodes.includes(c));
              if (!hasSelectedChild) return;
            } else {
              return;
            }
          }
        }
        const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
        const compKey = makeCompositeChapterKey(disciplineKey, chapterCode);
        const amount = getRootEffectiveAmount(
          idx.chapterCode,
          record.statementId!,
          selectedCodes,
          disciplineKey,
          excludeInvoice,
          record
        );
        const excludedForeignLine =
          isCbsMode && cbsBreakdown
            ? resolveCbsRootEffectiveAmountFromBreakdown({
                rootCode: idx.chapterCode,
                cbsNodes: getProjectCbsNodesList(),
                projectId: String(selectedProjectId || ''),
                amountMap: cbsBreakdown.foreignMap,
                selectedCodes,
              })
            : 0;
        const prevCum =
          isCbsMode && cbsBreakdown
            ? resolveCbsRootEffectiveAmountFromBreakdown({
                rootCode: idx.chapterCode,
                cbsNodes: getProjectCbsNodesList(),
                projectId: String(selectedProjectId || ''),
                amountMap: cbsBreakdown.prevCumulativeMap,
                selectedCodes,
              })
            : (breakdown?.prevMap.get(compKey) ?? breakdown?.prevMap.get(chapterCode) ?? 0);
        const currCum =
          isCbsMode && cbsBreakdown
            ? resolveCbsRootEffectiveAmountFromBreakdown({
                rootCode: idx.chapterCode,
                cbsNodes: getProjectCbsNodesList(),
                projectId: String(selectedProjectId || ''),
                amountMap: cbsBreakdown.currCumulativeMap,
                selectedCodes,
              })
            : (breakdown?.currMap.get(compKey) ?? breakdown?.currMap.get(chapterCode) ?? amount);
        const normCbsCode = normalizeCbsCodeClean(idx.chapterCode);
        const voPortion =
          isCbsMode && cbsBreakdown
            ? resolveCbsRootEffectiveAmountFromBreakdown({
                rootCode: idx.chapterCode,
                cbsNodes: getProjectCbsNodesList(),
                projectId: String(selectedProjectId || ''),
                amountMap: cbsBreakdown.voChapterMap,
                selectedCodes,
              })
            : 0;
        const starredPortion = isCbsMode
          ? voPortion
          : (breakdown?.starredNetMap.get(compKey) ?? breakdown?.starredNetMap.get(chapterCode) ?? 0);
        const effectiveStarredBase =
          idx.starredBaseIndex && idx.starredBaseIndex > 0
            ? idx.starredBaseIndex
            : isCbsMode && cbsBreakdown
              ? (cbsBreakdown.voWeightedBaseIndexMap.get(normCbsCode) ?? record.starredBaseIndexOverride)
              : record.starredBaseIndexOverride;

        const computed = computeAdjustmentChapterValue({
          amount,
          baseIdx: idx.baseIndex,
          perfIdx: idx.performanceIndex,
          ratio,
          coeff,
          delayType: record.delayType,
          capIdx: idx.capIndex,
          starredPortionAmount: starredPortion,
          starredBaseIndexOverride: effectiveStarredBase,
          adjustableFactor,
        });
        grossTotal += computed.val;
        totalExcludedForeign += excludedForeignLine * ratio;

        const periodShareWork = amount * ratio;
        totalWeightedWork += periodShareWork;
        if (idx.baseIndex > 0) {
          weightedRawGrowthSum += periodShareWork * (computed.effectivePerfIdx / idx.baseIndex - 1);
        }

        chapterLines.push({
          periodId: period.id,
          chapterCode: idx.chapterCode,
          disciplineKey,
          prevCumulativeWork: Math.round(prevCum),
          currCumulativeWork: Math.round(currCum),
          periodWorkAmount: Math.round(amount),
          ...(isCbsMode ? { excludedForeignAmount: Math.round(excludedForeignLine) } : {}),
          starredPortionAmount: Math.round(starredPortion),
          baseIndex: idx.baseIndex,
          performanceIndex: idx.performanceIndex,
          capIndex: idx.capIndex,
          starredBaseIndex: effectiveStarredBase,
          effectivePerfIndex: computed.effectivePerfIdx,
          ...(isCbsMode ? { adjustableFactor } : {}),
          adjustmentAmount: Math.round(computed.val),
        });
      });
    });

    const grossAdjustment = Math.round(grossTotal);
    const deductedProvisional =
      record.adjustmentType === 'FINAL' || record.adjustmentType === 'DIFFERENTIAL'
        ? Math.round(Number(record.deductedProvisionalAmount) || 0)
        : 0;
    const netPayableAdjustment = grossAdjustment - deductedProvisional;
    const weightedAverageK = totalWeightedWork !== 0 ? grossTotal / totalWeightedWork : 0;
    const weightedIndexGrowthPercent =
      totalWeightedWork !== 0 ? (weightedRawGrowthSum / totalWeightedWork) * 100 : 0;
    const nowIso = new Date().toISOString();

    return {
      grossAdjustment,
      deductedProvisional,
      netPayableAdjustment,
      totalBaseWorkAmount: Math.round(totalWeightedWork),
      excludedInvoiceAmount: Math.round(breakdown?.excludedInvoiceAmount || 0),
      ...(isCbsMode ? { excludedForeignTotalAmount: Math.round(totalExcludedForeign) } : {}),
      starredTotalAmount: Math.round(
        isCbsMode && cbsBreakdown
          ? cbsBreakdown.totalVoEligibleRialWork
          : (breakdown?.starredAmount || 0)
      ),
      weightedAverageK,
      weightedIndexGrowthPercent,
      adjustmentMode: cbsCfg ? cbsCfg.mode : 'UNIT_PRICE_INDEX',
      ...(cbsCfg && cbsCfg.mode === 'CBS_FORMULA_EPC' ? { formulaFixedCoeff: cbsCfg.fixedCoeff } : {}),
      chapterLines,
      capturedAt: nowIso,
      ...(isFrozenSnapshot ? { frozenAt: record.frozenAt || nowIso, frozenBy: record.frozenBy } : {}),
      isFrozenSnapshot,
    };
  };

  /**
   * Calculate gross adjustment, provisional deduction, and net payable adjustment for a record
   */
  const calculateRecordDetailedFinancials = (record: Partial<AdjustmentRecord>) => {
    if (record.isFinalFrozen && record.financialSnapshot?.isFrozenSnapshot) {
      const snap = record.financialSnapshot;
      return {
        grossAdjustment: snap.grossAdjustment,
        deductedProvisional: snap.deductedProvisional,
        netPayableAdjustment: snap.netPayableAdjustment,
        totalBaseWorkAmount: snap.totalBaseWorkAmount,
        weightedAverageK: snap.weightedAverageK,
        weightedIndexGrowthPercent: snap.weightedIndexGrowthPercent,
      };
    }

    if (!record.statementId) {
      return {
        grossAdjustment: 0,
        deductedProvisional: 0,
        netPayableAdjustment: 0,
        totalBaseWorkAmount: 0,
        weightedAverageK: 0,
        weightedIndexGrowthPercent: 0,
      };
    }

    const cbsCfg = isCbsMode
      ? resolveCbsAdjustmentConfig(currentProject, record, { enforceContractTerms: true })
      : null;
    const adjustableFactor = cbsCfg ? cbsCfg.adjustableFactor : 1;
    const coeff = record.coefficient ?? (cbsCfg ? cbsCfg.suggestedDefaultCoeff : 0.95);
    const excludeInvoice = record.excludeInvoiceItems !== false;
    const breakdown = !isCbsMode ? getStatementChapterBreakdown(record.statementId, excludeInvoice) : null;
    const cbsBreakdown = isCbsMode ? getCbsPeriodBreakdown(record.statementId, record) : null;
    let grossTotal = 0;
    let totalWeightedWork = 0;
    let weightedRawGrowthSum = 0;

    const totalDays = record.totalDays || 1;
    const selectedCodes = record.selectedRootCodes;

    record.periods?.forEach(period => {
      const ratio = period.days / totalDays;
      period.indices.forEach(idx => {
        if (selectedCodes && selectedCodes.length > 0 && !selectedCodes.includes(idx.chapterCode)) {
          if (isCbsMode) {
            const tree = getProjectCbsTree();
            const rNode = tree.find(r => r.code === idx.chapterCode);
            if (rNode) {
              const childCodes = getAllChildCodes(rNode);
              const hasSelectedChild = childCodes.some(c => selectedCodes.includes(c));
              if (!hasSelectedChild) return;
            } else {
              return;
            }
          }
        }
        const amount = getRootEffectiveAmount(
          idx.chapterCode,
          record.statementId!,
          selectedCodes,
          idx.discipline,
          excludeInvoice,
          record
        );
        const compKey = idx.chapterCode.includes('_')
          ? idx.chapterCode
          : makeCompositeChapterKey(idx.discipline || 'CIVIL', idx.chapterCode);
        const normCbsCode = normalizeCbsCodeClean(idx.chapterCode);
        const voPortion =
          isCbsMode && cbsBreakdown
            ? resolveCbsRootEffectiveAmountFromBreakdown({
                rootCode: idx.chapterCode,
                cbsNodes: getProjectCbsNodesList(),
                projectId: String(selectedProjectId || ''),
                amountMap: cbsBreakdown.voChapterMap,
                selectedCodes,
              })
            : 0;
        const starredPortion = isCbsMode
          ? voPortion
          : (breakdown?.starredNetMap.get(compKey) ?? breakdown?.starredNetMap.get(idx.chapterCode) ?? 0);
        const effectiveStarredBase =
          idx.starredBaseIndex && idx.starredBaseIndex > 0
            ? idx.starredBaseIndex
            : isCbsMode && cbsBreakdown
              ? (cbsBreakdown.voWeightedBaseIndexMap.get(normCbsCode) ?? record.starredBaseIndexOverride)
              : record.starredBaseIndexOverride;

        const rowAdj = calculateChapterAdjustmentValue(
          amount,
          idx.baseIndex,
          idx.performanceIndex,
          ratio,
          coeff,
          record.delayType,
          idx.capIndex,
          starredPortion,
          effectiveStarredBase,
          adjustableFactor
        );
        grossTotal += rowAdj;

        const periodShareWork = amount * ratio;
        totalWeightedWork += periodShareWork;
        if (idx.baseIndex > 0) {
          const effPerf =
            record.delayType === 'UNAUTHORIZED_DELAY' && idx.capIndex && idx.capIndex > 0
              ? Math.min(idx.performanceIndex, idx.capIndex)
              : idx.performanceIndex;
          weightedRawGrowthSum += periodShareWork * (effPerf / idx.baseIndex - 1);
        }
      });
    });

    const grossAdjustment = Math.round(grossTotal);
    const deductedProvisional =
      record.adjustmentType === 'FINAL' || record.adjustmentType === 'DIFFERENTIAL'
        ? Math.round(Number(record.deductedProvisionalAmount) || 0)
        : 0;
    const netPayableAdjustment = grossAdjustment - deductedProvisional;
    const weightedAverageK = totalWeightedWork !== 0 ? grossTotal / totalWeightedWork : 0;
    const weightedIndexGrowthPercent = totalWeightedWork !== 0 ? (weightedRawGrowthSum / totalWeightedWork) * 100 : 0;

    return {
      grossAdjustment,
      deductedProvisional,
      netPayableAdjustment,
      totalBaseWorkAmount: Math.round(totalWeightedWork),
      weightedAverageK,
      weightedIndexGrowthPercent,
    };
  };

  const calculateRecordTotal = (record: Partial<AdjustmentRecord>) => {
    return calculateRecordDetailedFinancials(record).netPayableAdjustment;
  };

  /**
   * Analytics across all project adjustments & statements
   */
  const analytics = useMemo(() => {
    let approved = 0;
    let pending = 0;
    let finalCount = 0;
    let provisionalCount = 0;
    let totalGrossAdjustmentAll = 0;

    // Deduplicate base work & weighted index growth per statementId (prefer FINAL/DIFFERENTIAL over PROVISIONAL)
    const stmtPrimaryWorkMap = new Map<
      string,
      { baseWork: number; weightedGrowth: number; priority: number }
    >();

    projectAdjustments.forEach(adj => {
      const details = calculateRecordDetailedFinancials(adj);
      const isApproved = isAdjustmentRecordApproved(adj);

      if (isApproved) {
        approved += details.netPayableAdjustment;
      } else {
        pending += details.netPayableAdjustment;
      }

      if (adj.adjustmentType === 'PROVISIONAL') provisionalCount++;
      else finalCount++;

      totalGrossAdjustmentAll += details.netPayableAdjustment;

      if (details.totalBaseWorkAmount !== 0) {
        const stmtKey = String(adj.statementId || adj.id);
        const priority = adj.adjustmentType === 'PROVISIONAL' ? 1 : 2;
        const existing = stmtPrimaryWorkMap.get(stmtKey);
        if (!existing || priority >= existing.priority) {
          stmtPrimaryWorkMap.set(stmtKey, {
            baseWork: details.totalBaseWorkAmount,
            weightedGrowth: details.totalBaseWorkAmount * (details.weightedIndexGrowthPercent / 100),
            priority,
          });
        }
      }
    });

    let totalWeightedWorkAll = 0;
    let totalWeightedGrowthAll = 0;
    stmtPrimaryWorkMap.forEach((entry) => {
      totalWeightedWorkAll += entry.baseWork;
      totalWeightedGrowthAll += entry.weightedGrowth;
    });

    const avgProjectK = totalWeightedWorkAll !== 0 ? totalGrossAdjustmentAll / totalWeightedWorkAll : 0;
    const avgProjectGrowthPercent = totalWeightedWorkAll !== 0 ? (totalWeightedGrowthAll / totalWeightedWorkAll) * 100 : 0;
    const initialBudget = Number(currentProject?.initialBudget || currentProject?.baseBudget || 0);
    const ratioToContractPercent = initialBudget > 0 ? (approved / initialBudget) * 100 : 0;

    // Statement coverage analysis
    const coveredStmtIds = new Set(projectAdjustments.map(a => a.statementId));
    const coveredStatementsCount = projectStatements.filter(s => coveredStmtIds.has(s.id)).length;

    return {
      totalApprovedAdjustment: approved,
      totalPendingAdjustment: pending,
      finalCount,
      provisionalCount,
      avgProjectK,
      avgProjectGrowthPercent,
      initialBudget,
      ratioToContractPercent,
      coveredStatementsCount,
      totalStatementsCount: projectStatements.length,
    };
  }, [projectAdjustments, projectStatements, allCombinedStatements, metres, currentProject]);

  // Cumulative adjustment chain map (up to each adjustment record)
  const cumulativeAdjustmentMap = useMemo(() => {
    const map = new Map<string, { prevCumulativeAdj: number; currCumulativeAdj: number }>();
    const sorted = [...projectAdjustments].sort((a, b) => {
      const stmtA = allCombinedStatements.find(s => s.id === a.statementId);
      const stmtB = allCombinedStatements.find(s => s.id === b.statementId);
      const numA = stmtA ? parseStmtNumber(stmtA.number) : parseStmtNumber(a.number);
      const numB = stmtB ? parseStmtNumber(stmtB.number) : parseStmtNumber(b.number);
      if (numA !== numB) return numA - numB;
      return parseStmtNumber(a.number) - parseStmtNumber(b.number);
    });

    let runningTotal = 0;
    sorted.forEach(adj => {
      const netVal = calculateRecordTotal(adj);
      const prev = runningTotal;
      const curr = prev + netVal;
      map.set(adj.id, { prevCumulativeAdj: prev, currCumulativeAdj: curr });
      runningTotal = curr;
    });
    return map;
  }, [projectAdjustments, allCombinedStatements, metres]);

  // Sync approved adjustment total to hamyar_projects for Contract Management integration
  useEffect(() => {
    if (!selectedProjectId) return;
    try {
      const pData = localStorage.getItem('hamyar_projects');
      if (!pData) return;
      const projects = JSON.parse(pData);
      const idx = projects.findIndex((p: any) => p.id === selectedProjectId);
      if (idx === -1) return;
      const prevApproved = Number(projects[idx].approvedAdjustmentAmount || 0);
      if (isContractAdjustmentDisabled && analytics.totalApprovedAdjustment === 0 && prevApproved === 0) {
        return;
      }
      if (prevApproved !== analytics.totalApprovedAdjustment) {
        projects[idx] = {
          ...projects[idx],
          approvedAdjustmentAmount: analytics.totalApprovedAdjustment,
        };
        localStorage.setItem('hamyar_projects', JSON.stringify(projects));
        window.dispatchEvent(new Event('projects-updated'));
      }
    } catch (e) {}
  }, [selectedProjectId, analytics.totalApprovedAdjustment, isContractAdjustmentDisabled]);

  // Helper to get inherited baseIndex map from previous adjustments of the same project
  const getInheritedBaseIndexMap = (): Map<string, number> => {
    const map = new Map<string, number>();
    const priorAdjs = [...projectAdjustments].sort(
      (a, b) => parseStmtNumber(a.number) - parseStmtNumber(b.number)
    );
    priorAdjs.forEach((adj) => {
      adj.periods?.forEach((p) => {
        p.indices?.forEach((idx) => {
          const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
          const compKey = makeCompositeChapterKey(disciplineKey, chapterCode);
          if (idx.baseIndex && idx.baseIndex !== 100) {
            map.set(idx.chapterCode, idx.baseIndex);
            map.set(compKey, idx.baseIndex);
            map.set(chapterCode, idx.baseIndex);
          } else if (!map.has(compKey) && idx.baseIndex) {
            map.set(idx.chapterCode, idx.baseIndex);
            map.set(compKey, idx.baseIndex);
            map.set(chapterCode, idx.baseIndex);
          }
        });
      });
    });
    return map;
  };

  const contractBaseIndexPeriod = useMemo(() => {
    if (currentProject?.adjustmentPeriod) return currentProject.adjustmentPeriod;
    const refDate = currentProject?.issueDate || currentProject?.startDate;
    const parsed = parseShamsiParts(refDate);
    if (parsed) {
      const qNames = ['سه‌ماهه اول (بهار)', 'سه‌ماهه دوم (تابستان)', 'سه‌ماهه سوم (پاییز)', 'سه‌ماهه چهارم (زمستان)'];
      const qIdx = Math.min(3, Math.floor((parsed.m - 1) / 3));
      return `${qNames[qIdx]} ${parsed.y.toLocaleString('fa-IR', { useGrouping: false })}`;
    }
    return 'سه‌ماهه اول ۱۴۰۳';
  }, [currentProject]);

  const canCreateAdjustment = useMemo(() => {
    if (propCanCreate === false) return false;
    if (!currentUser) return false;
    const hasBasePermission = SystemAdminService.checkPermission(
      currentUser.id,
      ModuleId.TECHNICAL_OFFICE,
      'create'
    );
    if (!hasBasePermission) return false;
    if (currentUser.role === 'SYSTEM_ADMIN') return true;
    const userOrg = SystemAdminService.getOrganization(currentUser.orgId);
    if (userOrg?.type === OrganizationType.CONTRACTOR) return true;
    return Boolean(currentProject?.allowConsultantEmployerCreation);
  }, [propCanCreate, currentUser, currentProject]);

  const handleOpenModal = (
    record?: AdjustmentRecord,
    preselectStatementId?: string,
    presetType?: 'PROVISIONAL' | 'FINAL' | 'DIFFERENTIAL'
  ) => {
    if (!record && (isContractAdjustmentDisabled || !canCreateAdjustment)) return;
    setModalValidationError(null);
    if (record) {
      setEditingId(record.id);
      let rootCodes = record.selectedRootCodes;
      if (!rootCodes || rootCodes.length === 0) {
        rootCodes = record.periods[0]?.indices.map(i => i.chapterCode) || [];
      }

      let periods = record.periods;
      if (isCbsMode && periods) {
        const activeMainRoots = getActiveMainRootCodes(rootCodes);
        periods = periods.map(p => {
          const existingMap = new Map((p.indices || []).map(i => [i.chapterCode, i]));
          const updatedIndices = activeMainRoots.map(code => {
            return existingMap.get(code) || { chapterCode: code, baseIndex: 100, performanceIndex: 100, capIndex: 100 };
          });
          return { ...p, indices: updatedIndices };
        });
      } else if (periods) {
        periods = periods.map(p => ({
          ...p,
          indices: (p.indices || []).map(idx => ({
            ...idx,
            capIndex: idx.capIndex ?? idx.performanceIndex ?? 100,
          })),
        }));
      }

      setFormData({
        excludeInvoiceItems: record.excludeInvoiceItems ?? true,
        delayType: record.delayType || 'ON_TIME',
        adjustmentType: record.adjustmentType || 'FINAL',
        baseIndexPeriod: record.baseIndexPeriod || contractBaseIndexPeriod,
        ...record,
        selectedRootCodes: rootCodes,
        periods,
      });
    } else {
      setEditingId(null);
      const initialForm: Partial<AdjustmentRecord> = {
        id: createSafeId(),
        projectId: selectedProjectId,
        date: new Date().toLocaleDateString('fa-IR'),
        number: (projectAdjustments.length + 1).toString().padStart(2, '0'),
        coefficient: 0.95,
        isMultiPeriod: false,
        totalDays: 30,
        periods: [{ id: 'p1', title: 'دوره اول', days: 30, indices: [] }],
        selectedRootCodes: [],
        excludeInvoiceItems: true,
        delayType: 'ON_TIME',
        adjustmentType: presetType || 'FINAL',
        deductedProvisionalAmount: 0,
        baseIndexPeriod: contractBaseIndexPeriod,
        status: WorkflowStatus.DRAFT,
        workflowHistory: [],
        createdById: currentUser?.id,
        ownerOrgId: currentUser?.orgId,
        currentOrgId: currentUser?.orgId
      };
      setFormData(initialForm);
      if (preselectStatementId) {
        setTimeout(() => handleStatementChange(preselectStatementId, true, presetType), 0);
      }
    }
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (initialStatementId) {
      const existingAdj = projectAdjustments.find(a => a.statementId === initialStatementId);
      if (existingAdj) {
        handleOpenModal(existingAdj);
      } else {
        handleOpenModal(undefined, initialStatementId);
      }
      if (onClearInitialStatementId) onClearInitialStatementId();
    }
  }, [initialStatementId]);

  const handleStatementChange = (
    stmtId: string,
    excludeInvoiceOverride?: boolean,
    adjTypeOverride?: 'PROVISIONAL' | 'FINAL' | 'DIFFERENTIAL'
  ) => {
    const stmt = allCombinedStatements.find(s => s.id === stmtId);
    const stmtIsCbs = isCbsContract || stmt?.type === 'CBS' || !!(stmt?.values && Array.isArray(stmt.values));
    const excludeInvoice = excludeInvoiceOverride !== undefined ? excludeInvoiceOverride : (formData.excludeInvoiceItems !== false);

    // Deduct ONLY employer-approved provisional adjustments for this statement (sum all approved provisionals)
    const approvedProvisionals = projectAdjustments.filter(
      a =>
        a.statementId === stmtId &&
        a.adjustmentType === 'PROVISIONAL' &&
        a.id !== editingId &&
        !isDocumentArchived(a) &&
        isAdjustmentRecordApproved(a)
    );
    const existingProvisional = approvedProvisionals[0];
    const existingProvAmount = approvedProvisionals.reduce(
      (sum, prov) => sum + calculateRecordDetailedFinancials(prov).netPayableAdjustment,
      0
    );
    const effectiveAdjType = adjTypeOverride || formData.adjustmentType || 'FINAL';

    const chapterMap = getChapterAmounts(stmtId, excludeInvoice);
    const inheritedBaseMap = getInheritedBaseIndexMap();

    const { totalDays: calcDays, quarters } = calculateShamsiPeriodAndQuarters(stmt?.startDate, stmt?.endDate);
    const isMultiQuarter = quarters.length > 1;
    const delayEval = evaluateStatementDelayStatus(currentProject, stmt, {
      variations: effectiveVariations,
      delayClaims: effectiveDelayClaims,
    });

    if (stmtIsCbs) {
      let detectedCodes = Array.from(chapterMap.keys()).filter(k => !k.includes('_')).sort();
      const tree = getProjectCbsTree();
      const allSelectedCodes: string[] = [];
      tree.forEach(r => {
        allSelectedCodes.push(r.code);
        allSelectedCodes.push(...getAllChildCodes(r));
      });
      if (allSelectedCodes.length === 0) {
        allSelectedCodes.push(...detectedCodes);
      }
      const activeMainRootCodes = getActiveMainRootCodes(allSelectedCodes);

      const cbsCfg = resolveCbsAdjustmentConfig(currentProject, formData, { enforceContractTerms: true });
      const cbsBd = getCbsPeriodBreakdown(stmtId, formData);
      setFormData(prev => {
        const basePeriods = isMultiQuarter
          ? quarters.map((q, idx) => ({ id: `q_${idx + 1}`, title: q.title, days: q.days, indices: [] }))
          : [{ id: 'p1', title: quarters[0]?.title || 'دوره کارکرد', days: calcDays, indices: [] }];
        const newPeriods = basePeriods.map(p => ({
          ...p,
          indices: activeMainRootCodes.map(code => {
            const voMeta = cbsBd.voMetaByCode.get(code);
            // C3: If root contains BOTH original baseline work and new VO work, keep original contract baseIndex
            // and place VO baseIndexOverride in starredBaseIndex so VO portion is calculated separately.
            const isMixedVo = Boolean(voMeta?.isVoNewLeaf && voMeta.isMixedWithBase);
            const bIdx = isMixedVo
              ? (inheritedBaseMap.get(code) ?? 100)
              : (voMeta?.baseIndexOverride ?? inheritedBaseMap.get(code) ?? 100);
            const voBaseIdx = isMixedVo
              ? (voMeta?.baseIndexOverride ?? cbsBd.voWeightedBaseIndexMap.get(code))
              : undefined;
            return {
              chapterCode: code,
              baseIndex: bIdx,
              performanceIndex: bIdx,
              capIndex: bIdx,
              ...(voBaseIdx !== undefined && voBaseIdx > 0 ? { starredBaseIndex: voBaseIdx } : {}),
              ...(voMeta?.isVoNewLeaf
                ? {
                    isStarredCustomBase: true,
                    ...(voMeta.baseIndexPeriod ? { customBasePeriodTitle: voMeta.baseIndexPeriod } : {}),
                  }
                : {}),
            };
          })
        }));
        return {
          ...prev,
          statementId: stmtId,
          totalDays: calcDays,
          isMultiPeriod: isMultiQuarter,
          selectedRootCodes: allSelectedCodes,
          periods: newPeriods,
          adjustmentType: effectiveAdjType,
          ...(!editingId
            ? {
                delayType: delayEval.suggestedDelayType,
                coefficient:
                  cbsCfg.mode === 'CBS_FORMULA_EPC'
                    ? Math.min(1, cbsCfg.suggestedDefaultCoeff)
                    : Math.min(1, delayEval.suggestedCoefficient),
              }
            : {}),
          linkedProvisionalAdjustmentId: existingProvisional?.id,
          deductedProvisionalAmount: (effectiveAdjType === 'FINAL' || effectiveAdjType === 'DIFFERENTIAL') ? existingProvAmount : 0,
          recordedStatementNetAmount: Math.round(cbsBd.totalEligibleRialWork),
        };
      });
    } else {
      // Unit Price List contract (قراردادهای فهرست‌بهایی):
      const breakdown = getStatementChapterBreakdown(stmtId, excludeInvoice);
      let activeCompositeKeys = breakdown.compositeKeys;

      if (activeCompositeKeys.length === 0) {
        try {
          const rawEstimates = localStorage.getItem('hamyar_estimates');
          if (rawEstimates) {
            const ests = JSON.parse(rawEstimates).filter((e: any) => e.projectId === selectedProjectId);
            const estCompositeSet = new Set<string>();
            ests.forEach((e: any) => {
              if (e.code) {
                const ch = cleanChapterCode(e.code);
                const disc = detectDiscipline(e.priceListId || e.discipline, e.code, e.description);
                estCompositeSet.add(makeCompositeChapterKey(disc.key, ch));
              }
            });
            activeCompositeKeys = Array.from(estCompositeSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
          }
        } catch (e) {}
      }

      if (activeCompositeKeys.length === 0) {
        activeCompositeKeys = ['CIVIL_01', 'CIVIL_02', 'CIVIL_03', 'CIVIL_07'];
      }

      setFormData(prev => {
        const basePeriods = isMultiQuarter
          ? quarters.map((q, idx) => ({ id: `q_${idx + 1}`, title: q.title, days: q.days, indices: [] }))
          : [{ id: 'p1', title: quarters[0]?.title || 'دوره کارکرد', days: calcDays, indices: [] }];
        const newPeriods = basePeriods.map(p => ({
          ...p,
          indices: activeCompositeKeys.map(compKey => {
            const { disciplineKey, chapterCode } = parseCompositeChapterKey(compKey);
            const bIdx = inheritedBaseMap.get(compKey) || inheritedBaseMap.get(chapterCode) || 100;
            // Inherit indices from existing provisional adjustment if converting to Final
            const provIdx = existingProvisional?.periods?.[0]?.indices?.find(
              pi => pi.chapterCode === compKey || pi.chapterCode === chapterCode
            );
            const initBase = provIdx?.baseIndex || bIdx;
            const initPerf = provIdx?.performanceIndex || initBase;
            const discInfo = KNOWN_DISCIPLINES.find(d => d.key === disciplineKey) || KNOWN_DISCIPLINES[0];
            const chTitle = getChapterTitle(chapterCode, disciplineKey);
            return {
              chapterCode: compKey,
              baseIndex: initBase,
              performanceIndex: initPerf,
              capIndex: provIdx?.capIndex || initPerf,
              starredBaseIndex: provIdx?.starredBaseIndex,
              discipline: disciplineKey,
              disciplineTitle: discInfo.title,
              chapterTitle: chTitle,
            };
          })
        }));
        return {
          ...prev,
          statementId: stmtId,
          totalDays: calcDays,
          isMultiPeriod: isMultiQuarter,
          selectedRootCodes: activeCompositeKeys,
          periods: newPeriods,
          adjustmentType: effectiveAdjType,
          ...(!editingId
            ? {
                delayType: delayEval.suggestedDelayType,
                coefficient: delayEval.suggestedCoefficient,
              }
            : {}),
          linkedProvisionalAdjustmentId: existingProvisional?.id,
          deductedProvisionalAmount: (effectiveAdjType === 'FINAL' || effectiveAdjType === 'DIFFERENTIAL') ? existingProvAmount : 0,
          recordedStatementNetAmount: Math.round(breakdown.totalNetPeriod),
        };
      });
    }
  };

  /**
   * Re-sync existing saved adjustment with updated statement metre rows while preserving entered indices
   */
  const handleSyncRecordWithStatement = (adj: AdjustmentRecord) => {
    if (isRecordLockedForEdit(adj)) return;

    const excludeInvoice = adj.excludeInvoiceItems !== false;
    const stmt = allCombinedStatements.find(s => s.id === adj.statementId);
    const stmtIsCbs = Boolean(stmt && Array.isArray(stmt.values));

    if (stmtIsCbs) {
      const cbsBd = getCbsPeriodBreakdown(adj.statementId, adj);
      const activeRoots = getActiveMainRootCodes(adj.selectedRootCodes || Array.from(cbsBd.chapterMap.keys()));
      const updatedPeriods = (adj.periods || []).map(p => {
        const existingMap = new Map<string, ChapterPeriodIndex>();
        (p.indices || []).forEach(idx => existingMap.set(normalizeCbsCodeClean(idx.chapterCode), idx));
        const syncedIndices = activeRoots.map(code => {
          const norm = normalizeCbsCodeClean(code);
          const oldIdx = existingMap.get(norm);
          const voMeta = cbsBd.voMetaByCode.get(norm);
          const isMixedVo = Boolean(voMeta?.isVoNewLeaf && voMeta.isMixedWithBase);
          const baseIdx = isMixedVo
            ? (oldIdx?.baseIndex ?? 100)
            : (oldIdx?.baseIndex ?? voMeta?.baseIndexOverride ?? 100);
          const syncedStarredBase =
            oldIdx?.starredBaseIndex ??
            (isMixedVo ? (voMeta?.baseIndexOverride ?? cbsBd.voWeightedBaseIndexMap.get(norm)) : undefined);
          return {
            chapterCode: norm,
            baseIndex: baseIdx,
            performanceIndex: oldIdx?.performanceIndex ?? baseIdx,
            capIndex: oldIdx?.capIndex ?? oldIdx?.performanceIndex ?? baseIdx,
            ...(syncedStarredBase !== undefined && syncedStarredBase > 0
              ? { starredBaseIndex: syncedStarredBase }
              : {}),
            ...(voMeta?.isVoNewLeaf
              ? {
                  isStarredCustomBase: true,
                  ...(voMeta.baseIndexPeriod ? { customBasePeriodTitle: voMeta.baseIndexPeriod } : {}),
                }
              : {}),
            chapterTitle: oldIdx?.chapterTitle || getChapterTitle(norm),
          };
        });
        return { ...p, indices: syncedIndices };
      });
      const draftRecord: AdjustmentRecord = {
        ...adj,
        periods: updatedPeriods,
        recordedStatementNetAmount: Math.round(cbsBd.totalEligibleRialWork),
      };
      const recomputed = calculateRecordDetailedFinancials(draftRecord);
      const snapshot = buildAdjustmentFinancialSnapshot(draftRecord, false);
      const authorOrg = currentUser ? SystemAdminService.getOrganization(currentUser.orgId) : undefined;
      const syncEvent = {
        id: createSafeId(),
        timestamp: Date.now(),
        action: 'EDIT' as WorkflowAction,
        fromStatus: adj.status || WorkflowStatus.DRAFT,
        toStatus: adj.status || WorkflowStatus.DRAFT,
        actorUserId: currentUser?.id || '',
        actorName: currentUser ? formatUserDisplayFormal(currentUser, authorOrg) : 'کاربر',
        comment: `همگام‌سازی خودکار با صورت‌وضعیت CBS (کارکرد مشمول جدید: ${Math.round(cbsBd.totalEligibleRialWork).toLocaleString('fa-IR')} ریال | خالص تعدیل: ${recomputed.netPayableAdjustment.toLocaleString('fa-IR')} ریال)`,
      };
      const updatedRecord: AdjustmentRecord = {
        ...draftRecord,
        netPayableAmount: recomputed.netPayableAdjustment,
        financialSnapshot: snapshot,
        workflowHistory: [...(adj.workflowHistory || []), syncEvent],
      };
      const nextAdj = adjustments.map(a => a.id === adj.id ? updatedRecord : a);
      setAdjustments(nextAdj);
      try {
        localStorage.setItem('hamyar_adjustments', JSON.stringify(nextAdj));
        window.dispatchEvent(new Event('adjustments-updated'));
      } catch {}
      return;
    }

    const breakdown = getStatementChapterBreakdown(adj.statementId, excludeInvoice);
    const activeCompositeKeys = breakdown.compositeKeys.length > 0 ? breakdown.compositeKeys : (adj.selectedRootCodes || []);

    const updatedPeriods = (adj.periods || []).map(p => {
      const existingMap = new Map<string, ChapterPeriodIndex>();
      (p.indices || []).forEach(idx => {
        existingMap.set(idx.chapterCode, idx);
        const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
        existingMap.set(makeCompositeChapterKey(disciplineKey, chapterCode), idx);
        existingMap.set(chapterCode, idx);
      });

      const syncedIndices = activeCompositeKeys.map(compKey => {
        const { disciplineKey, chapterCode } = parseCompositeChapterKey(compKey);
        const oldIdx = existingMap.get(compKey) || existingMap.get(chapterCode);
        const discInfo = KNOWN_DISCIPLINES.find(d => d.key === disciplineKey) || KNOWN_DISCIPLINES[0];
        return {
          chapterCode: compKey,
          baseIndex: oldIdx?.baseIndex ?? 100,
          performanceIndex: oldIdx?.performanceIndex ?? 100,
          capIndex: oldIdx?.capIndex ?? oldIdx?.performanceIndex ?? 100,
          starredBaseIndex: oldIdx?.starredBaseIndex,
          discipline: disciplineKey,
          disciplineTitle: discInfo.title,
          chapterTitle: oldIdx?.chapterTitle || getChapterTitle(chapterCode, disciplineKey),
        };
      });

      return { ...p, indices: syncedIndices };
    });

    const draftRecord: AdjustmentRecord = {
      ...adj,
      selectedRootCodes: activeCompositeKeys,
      periods: updatedPeriods,
      recordedStatementNetAmount: Math.round(breakdown.totalNetPeriod),
    };
    const recomputed = calculateRecordDetailedFinancials(draftRecord);
    const snapshot = buildAdjustmentFinancialSnapshot(draftRecord, false);
    const authorOrg = currentUser ? SystemAdminService.getOrganization(currentUser.orgId) : undefined;
    const syncEvent = {
      id: createSafeId(),
      timestamp: Date.now(),
      action: 'EDIT' as WorkflowAction,
      fromStatus: adj.status || WorkflowStatus.DRAFT,
      toStatus: adj.status || WorkflowStatus.DRAFT,
      actorUserId: currentUser?.id || '',
      actorName: currentUser ? formatUserDisplayFormal(currentUser, authorOrg) : 'کاربر',
      comment: `همگام‌سازی خودکار با صورت‌وضعیت مرجع (خالص کارکرد جدید: ${Math.round(breakdown.totalNetPeriod).toLocaleString('fa-IR')} ریال | خالص تعدیل: ${recomputed.netPayableAdjustment.toLocaleString('fa-IR')} ریال)`,
    };

    const updatedRecord: AdjustmentRecord = {
      ...draftRecord,
      netPayableAmount: recomputed.netPayableAdjustment,
      financialSnapshot: snapshot,
      workflowHistory: [...(adj.workflowHistory || []), syncEvent],
    };

    const nextAdj = adjustments.map(a => a.id === adj.id ? updatedRecord : a);
    setAdjustments(nextAdj);
    try {
      localStorage.setItem('hamyar_adjustments', JSON.stringify(nextAdj));
      window.dispatchEvent(new Event('adjustments-updated'));
    } catch {}
  };

  const showSmartNotice = (msg: string) => {
    setSmartIndexNotice(msg);
    setTimeout(() => {
      setSmartIndexNotice((curr) => (curr === msg ? null : curr));
    }, 3600);
  };

  const applyBulkIndex = (
    targetField: 'baseIndex' | 'performanceIndex' | 'capIndex' | 'starredBaseIndex',
    rawValue: string
  ) => {
    const num = parseFloat(toEngDigits(rawValue));
    if (isNaN(num) || num <= 0) return;
    setFormData(prev => ({
      ...prev,
      periods: (prev.periods || []).map(p => ({
        ...p,
        indices: (p.indices || []).map(idx => {
          if (activeDisciplineFilter !== 'ALL' && (idx.discipline || 'CIVIL') !== activeDisciplineFilter) {
            return idx;
          }
          return {
            ...idx,
            [targetField]: num,
          };
        }),
      })),
    }));
  };

  const handleCopyIndicesFromPreviousAdjustment = () => {
    const candidates = projectAdjustments
      .filter(a => a.id !== editingId && !isDocumentArchived(a) && Array.isArray(a.periods) && a.periods.length > 0)
      .sort((a, b) => {
        const stA = allCombinedStatements.find(s => s.id === a.statementId);
        const stB = allCombinedStatements.find(s => s.id === b.statementId);
        const numA = stA ? parseStmtNumber(stA.number) : parseStmtNumber(a.number);
        const numB = stB ? parseStmtNumber(stB.number) : parseStmtNumber(b.number);
        if (numB !== numA) return numB - numA;
        return String(b.date || '').localeCompare(String(a.date || ''));
      });

    if (candidates.length === 0) {
      showSmartNotice('سند تعدیل قبلی معتبری برای کپی شاخص‌ها در این پروژه یافت نشد.');
      return;
    }

    const currentStmt = allCombinedStatements.find(s => s.id === formData.statementId);
    const currentStmtNum = currentStmt ? parseStmtNumber(currentStmt.number) : 999999;
    const priorBeforeCurrent = candidates.find(a => {
      const st = allCombinedStatements.find(s => s.id === a.statementId);
      const stNum = st ? parseStmtNumber(st.number) : parseStmtNumber(a.number);
      return stNum <= currentStmtNum;
    });
    const sourceAdj = priorBeforeCurrent || candidates[0];
    const sourcePeriod = sourceAdj.periods[sourceAdj.periods.length - 1];
    const sourceMapByComposite = new Map<string, ChapterPeriodIndex>();
    const sourceMapByChapter = new Map<string, ChapterPeriodIndex>();

    (sourcePeriod?.indices || []).forEach(idx => {
      const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
      sourceMapByComposite.set(makeCompositeChapterKey(disciplineKey, chapterCode), idx);
      if (!sourceMapByChapter.has(chapterCode)) {
        sourceMapByChapter.set(chapterCode, idx);
      }
    });

    let updatedCount = 0;
    setFormData(prev => ({
      ...prev,
      starredBaseIndexOverride: prev.starredBaseIndexOverride ?? sourceAdj.starredBaseIndexOverride,
      periods: (prev.periods || []).map(p => ({
        ...p,
        indices: (p.indices || []).map(idx => {
          const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
          if (activeDisciplineFilter !== 'ALL' && disciplineKey !== activeDisciplineFilter) {
            return idx;
          }
          const matched =
            sourceMapByComposite.get(makeCompositeChapterKey(disciplineKey, chapterCode)) ||
            sourceMapByChapter.get(chapterCode);
          if (!matched) return idx;
          updatedCount += 1;
          return {
            ...idx,
            baseIndex: matched.baseIndex > 0 ? matched.baseIndex : idx.baseIndex,
            performanceIndex: matched.performanceIndex > 0 ? matched.performanceIndex : idx.performanceIndex,
            capIndex: matched.capIndex && matched.capIndex > 0 ? matched.capIndex : idx.capIndex,
            starredBaseIndex: matched.starredBaseIndex ?? idx.starredBaseIndex,
          };
        }),
      })),
    }));

    showSmartNotice(
      updatedCount > 0
        ? `شاخص‌های ${updatedCount.toLocaleString('fa-IR')} ردیف از تعدیل شماره ${sourceAdj.number || 'قبلی'} کپی شد.`
        : 'فصل مشترکی با تعدیل قبلی برای کپی شاخص‌ها یافت نشد.'
    );
  };

  const handleSyncBaseIndicesAcrossPeriods = () => {
    const periods = formData.periods || [];
    if (periods.length < 2) return;
    const firstIndices = periods[0]?.indices || [];
    const baseMap = new Map<string, { baseIndex: number; starredBaseIndex?: number }>();
    firstIndices.forEach(idx => {
      const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
      baseMap.set(makeCompositeChapterKey(disciplineKey, chapterCode), {
        baseIndex: idx.baseIndex,
        starredBaseIndex: idx.starredBaseIndex,
      });
    });

    setFormData(prev => ({
      ...prev,
      periods: (prev.periods || []).map((p, pIdx) => {
        if (pIdx === 0) return p;
        return {
          ...p,
          indices: (p.indices || []).map(idx => {
            const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
            const ref = baseMap.get(makeCompositeChapterKey(disciplineKey, chapterCode));
            if (!ref) return idx;
            return {
              ...idx,
              baseIndex: ref.baseIndex,
              starredBaseIndex: ref.starredBaseIndex,
            };
          }),
        };
      }),
    }));
    showSmartNotice('شاخص‌های مبنا (I₀ و I₀*) سه‌ماهه اول به تمام سه‌ماهه‌های دیگر همسان‌سازی شد.');
  };

  const addPeriod = () => {
    let activeCodes: string[] = [];
    if (isCbsMode) {
      activeCodes = getActiveMainRootCodes(formData.selectedRootCodes || []);
      if (activeCodes.length === 0) {
        const tree = getProjectCbsTree();
        activeCodes = tree.map(r => r.code);
      }
    } else {
      activeCodes = formData.selectedRootCodes && formData.selectedRootCodes.length > 0
        ? formData.selectedRootCodes
        : (formData.statementId ? getStatementChapterBreakdown(formData.statementId).compositeKeys : []);
    }

    const firstPeriodIndices = formData.periods?.[0]?.indices || [];
    const newPeriod: AdjustmentPeriod = {
      id: createSafeId(),
      title: `سه‌ماهه / دوره جدید`,
      days: 0,
      indices: activeCodes.map(code => {
        const existing = firstPeriodIndices.find(i => i.chapterCode === code);
        const { disciplineKey, chapterCode } = parseCompositeChapterKey(code, existing?.discipline);
        const discInfo = KNOWN_DISCIPLINES.find(d => d.key === disciplineKey) || KNOWN_DISCIPLINES[0];
        return {
          chapterCode: code,
          baseIndex: existing?.baseIndex || 100,
          performanceIndex: existing?.performanceIndex || 100,
          capIndex: existing?.capIndex || existing?.performanceIndex || 100,
          starredBaseIndex: existing?.starredBaseIndex,
          discipline: disciplineKey,
          disciplineTitle: discInfo.title,
          chapterTitle: existing?.chapterTitle || getChapterTitle(chapterCode, disciplineKey),
        };
      })
    };
    setFormData(prev => ({ ...prev, periods: [...(prev.periods || []), newPeriod] }));
  };

  const removePeriod = (id: string) => {
    setFormData(prev => ({ ...prev, periods: prev.periods?.filter(p => p.id !== id) }));
  };

  const handleExportExcelTemplate = () => {
    if (!formData.statementId) return;
    const stmt = allCombinedStatements.find(s => s.id === formData.statementId);
    const stmtNum = stmt?.number || '01';
    const projTitle = currentProject?.title || 'پروژه جاری';

    const periods = formData.periods || [];
    if (periods.length === 0 || !periods.some(p => (p.indices || []).length > 0)) {
      return;
    }

    const discGroups = new Map<string, {
      disciplineKey: string;
      disciplineTitle: string;
      items: {
        chapterCode: string;
        chapterTitle: string;
        currentWorkAmount: number;
        baseIndex?: number;
        perfIndex?: number;
        capIndex?: number;
        starredBaseIndex?: number;
        periodTitle?: string;
      }[];
    }>();

    const includePeriodTitle = periods.length > 1;
    const isLumpSum = String(currentProject?.contractType || '').trim().toUpperCase() === 'LUMP_SUM';
    periods.forEach((period) => {
      (period.indices || []).forEach((idx) => {
        const parsedKey = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
        const disciplineKey = isCbsMode ? (idx.discipline || 'CBS') : parsedKey.disciplineKey;
        const chapterCode = isCbsMode ? String(idx.chapterCode || '').trim() : parsedKey.chapterCode;
        const discTitle =
          idx.disciplineTitle ||
          (isCbsMode
            ? (isLumpSum ? 'مراحل پرداخت سرجمع' : 'ساختار شکست هزینه (CBS)')
            : (KNOWN_DISCIPLINES.find(d => d.key === disciplineKey)?.title || 'عمومی'));
        if (!discGroups.has(disciplineKey)) {
          discGroups.set(disciplineKey, {
            disciplineKey,
            disciplineTitle: discTitle,
            items: [],
          });
        }
        const amount = getRootEffectiveAmount(
          idx.chapterCode,
          formData.statementId!,
          formData.selectedRootCodes,
          disciplineKey,
          formData.excludeInvoiceItems !== false,
          formData
        );
        discGroups.get(disciplineKey)!.items.push({
          chapterCode,
          chapterTitle: idx.chapterTitle || getChapterTitle(chapterCode, disciplineKey),
          currentWorkAmount: amount,
          baseIndex: idx.baseIndex,
          perfIndex: idx.performanceIndex,
          capIndex: idx.capIndex,
          starredBaseIndex: idx.starredBaseIndex,
          periodTitle: includePeriodTitle ? period.title : undefined,
        });
      });
    });

    exportAdjustmentTemplateToExcel(projTitle, stmtNum, Array.from(discGroups.values()), {
      isCbsMode,
      isLumpSum,
    });
  };

  const handleExcelFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessingExcel(true);
    setExcelError(null);
    setExcelSuccessMsg(null);

    try {
      const result = await parseAdjustmentIndicesFromExcel(file);
      if (result.errors && result.errors.length > 0) {
        setExcelError(result.errors.join(' | '));
      } else if (result.rows.length === 0) {
        setExcelError('هیچ ردیف معتبری در فایل اکسل شناسایی نشد.');
      } else {
        setExcelPreviewRows(result.rows);
        setExcelDetectedSheets(result.detectedSheets);
      }
    } catch (err: any) {
      setExcelError(err?.message || 'خطا در بارگذاری فایل اکسل');
    } finally {
      setIsProcessingExcel(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleApplyExcelIndices = () => {
    if (excelPreviewRows.length === 0) return;

    const normPeriod = (s?: string) => toEngDigits(String(s || '')).replace(/\s+/g, ' ').trim();
    const hasExplicitPeriodCol = excelPreviewRows.some(r => Boolean(r.periodTitle && r.periodTitle.trim()));

    setFormData(prev => {
      const newPeriods = (prev.periods || []).map(p => {
        if (!hasExplicitPeriodCol && excelTargetPeriodId !== 'ALL' && p.id !== excelTargetPeriodId) {
          return p;
        }
        const candidateRows = hasExplicitPeriodCol
          ? (() => {
              const periodMatched = excelPreviewRows.filter(
                r => r.periodTitle && normPeriod(r.periodTitle) === normPeriod(p.title)
              );
              if (periodMatched.length > 0) return periodMatched;
              return excelPreviewRows.filter(r => !r.periodTitle);
            })()
          : excelPreviewRows;

        if (candidateRows.length === 0) return p;

        const newIndices = p.indices.map(idx => {
          const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
          const normIdxCode = normalizeCbsCodeClean(idx.chapterCode);
          const matched = isCbsMode
            ? (
                candidateRows.find(
                  r => normalizeCbsCodeClean(r.rawChapterCode || r.chapterCode) === normIdxCode
                ) ||
                candidateRows.find(
                  r => cleanChapterCode(r.chapterCode) === chapterCode
                )
              )
            : (
                candidateRows.find(
                  r => cleanChapterCode(r.chapterCode) === chapterCode && (!r.disciplineKey || r.disciplineKey === disciplineKey)
                ) || candidateRows.find(r => cleanChapterCode(r.chapterCode) === chapterCode)
              );

          if (matched) {
            return {
              ...idx,
              baseIndex: matched.baseIndex !== undefined ? matched.baseIndex : idx.baseIndex,
              performanceIndex: matched.performanceIndex !== undefined ? matched.performanceIndex : idx.performanceIndex,
              capIndex:
                matched.capIndex !== undefined
                  ? matched.capIndex
                  : (matched.performanceIndex !== undefined ? (idx.capIndex || matched.performanceIndex) : idx.capIndex),
              starredBaseIndex:
                matched.starredBaseIndex !== undefined ? matched.starredBaseIndex : idx.starredBaseIndex,
            };
          }
          return idx;
        });
        return { ...p, indices: newIndices };
      });

      return { ...prev, periods: newPeriods };
    });

    setExcelSuccessMsg(`شاخص‌های ${excelPreviewRows.length.toLocaleString('fa-IR')} ردیف اکسل با موفقیت به جدول فصول اعمال شدند.`);
    setTimeout(() => {
      setIsExcelModalOpen(false);
      setExcelPreviewRows([]);
      setExcelSuccessMsg(null);
    }, 1200);
  };

  const updatePeriodField = (pId: string, field: keyof AdjustmentPeriod, value: any) => {
    setFormData(prev => ({
      ...prev,
      periods: prev.periods?.map(p => p.id === pId ? { ...p, [field]: value } : p)
    }));
  };

  const updateIndexField = (pId: string, chapterCode: string, field: keyof ChapterPeriodIndex, value: any) => {
    setFormData(prev => ({
      ...prev,
      periods: prev.periods?.map(p => {
        if (p.id === pId) {
          return {
            ...p,
            indices: p.indices.map(idx => idx.chapterCode === chapterCode ? { ...idx, [field]: value } : idx)
          };
        }
        return p;
      })
    }));
  };

  const getDifferenceMessage = (oldVal: any, newVal: any): string => {
    const changes: string[] = [];
    if (oldVal.number !== newVal.number) {
      changes.push(`شماره: از "${oldVal.number || 'خالی'}" به "${newVal.number || 'خالی'}"`);
    }
    if (oldVal.date !== newVal.date) {
      changes.push(`تاریخ: از "${oldVal.date || 'خالی'}" به "${newVal.date || 'خالی'}"`);
    }
    if (oldVal.adjustmentType !== newVal.adjustmentType) {
      changes.push(`نوع تعدیل: از "${oldVal.adjustmentType || 'FINAL'}" به "${newVal.adjustmentType || 'FINAL'}"`);
    }
    if (Number(oldVal.coefficient) !== Number(newVal.coefficient)) {
      changes.push(`ضریب تعدیل: از ${oldVal.coefficient || 0} به ${newVal.coefficient || 0}`);
    }
    return changes.length > 0 ? changes.join(" | ") : "";
  };

  const handleSave = () => {
    setModalValidationError(null);
    if (!editingId && isContractAdjustmentDisabled) {
      setModalValidationError('این قرارداد طبق شرایط پیمان «فاقد تعدیل» ثبت شده است و امکان صدور صورت‌وضعیت تعدیل جدید وجود ندارد.');
      return;
    }
    if (!editingId && !canCreateAdjustment) {
      setModalValidationError('شما مجوز ثبت صورت‌وضعیت تعدیل جدید را ندارید. صدور سند جدید فقط برای کاربران مجاز سازمان پیمانکار امکان‌پذیر است.');
      return;
    }
    if (!formData.statementId) {
      setModalValidationError('لطفاً صورت‌وضعیت کارکرد مرجع را انتخاب کنید.');
      return;
    }

    const oldRecord = editingId ? adjustments.find(a => a.id === editingId) : undefined;
    if (oldRecord && isRecordLockedForEdit(oldRecord)) {
      setModalValidationError('این صورت‌وضعیت تعدیل نهایی/قفل شده است یا شما مجوز ویرایش آن را ندارید.');
      return;
    }

    const totalDaysVal = Number(formData.totalDays || 0);
    if (!Number.isFinite(totalDaysVal) || totalDaysVal <= 0) {
      setModalValidationError('تعداد کل روزهای دوره کارکرد باید بزرگ‌تر از صفر باشد.');
      return;
    }

    const saveCbsCfg = isCbsMode
      ? resolveCbsAdjustmentConfig(currentProject, formData, { enforceContractTerms: true })
      : null;
    const coeffVal = Number(formData.coefficient ?? (saveCbsCfg ? saveCbsCfg.suggestedDefaultCoeff : 0.95));
    if (!Number.isFinite(coeffVal) || coeffVal <= 0 || coeffVal > 1) {
      setModalValidationError('ضریب تعدیل باید بزرگ‌تر از صفر و حداکثر ۱٫۰۰ باشد.');
      return;
    }

    if (
      modalDelayEval.status === 'UNAUTHORIZED_DELAY' &&
      formData.delayType !== 'UNAUTHORIZED_DELAY'
    ) {
      setModalValidationError(
        'طبق تاریخ پایان کارکرد صورت‌وضعیت و مهلت مجاز پیمان (شامل تمدیدها و تغییرات مجاز)، این دوره در تاخیر غیرمجاز قرار دارد و انتخاب وضعیت «در مدت تاخیر غیرمجاز (اعمال سقف شاخص)» الزامی است.'
      );
      return;
    }

    if (
      formData.delayType === 'UNAUTHORIZED_DELAY' &&
      (!saveCbsCfg || saveCbsCfg.mode !== 'CBS_FORMULA_EPC') &&
      coeffVal > 0.95
    ) {
      setModalValidationError('در وضعیت تاخیر غیرمجاز (تعدیل شاخصی)، ضریب تعدیل نمی‌تواند بیشتر از ۰٫۹۵ باشد.');
      return;
    }

    const periodsList = formData.periods || [];
    if (periodsList.length === 0) {
      setModalValidationError('حداقل یک دوره شاخص باید در جدول محاسبات تعریف شده باشد.');
      return;
    }

    if (formData.isMultiPeriod) {
      const sumPeriodDays = periodsList.reduce((acc, p) => acc + (Number(p.days) || 0), 0);
      if (sumPeriodDays !== totalDaysVal) {
        setModalValidationError(
          `مجموع روزهای سه‌ماهه‌ها (${sumPeriodDays.toLocaleString('fa-IR')} روز) با کل روزهای دوره کارکرد (${totalDaysVal.toLocaleString('fa-IR')} روز) برابر نیست. لطفاً تسهیم روزها را اصلاح کنید.`
        );
        return;
      }
    }

    for (const p of periodsList) {
      for (const idx of (p.indices || [])) {
        if (!Number.isFinite(Number(idx.baseIndex)) || Number(idx.baseIndex) <= 0) {
          setModalValidationError(
            `شاخص مبنا (I₀) برای فصل ${idx.chapterCode} در دوره «${p.title}» نامعتبر است و باید بزرگ‌تر از صفر باشد.`
          );
          return;
        }
        if (!Number.isFinite(Number(idx.performanceIndex)) || Number(idx.performanceIndex) <= 0) {
          setModalValidationError(
            `شاخص دوره کارکرد (I) برای فصل ${idx.chapterCode} در دوره «${p.title}» نامعتبر است و باید بزرگ‌تر از صفر باشد.`
          );
          return;
        }
        if (
          formData.delayType === 'UNAUTHORIZED_DELAY' &&
          (idx.capIndex === undefined || !Number.isFinite(Number(idx.capIndex)) || Number(idx.capIndex) <= 0)
        ) {
          setModalValidationError(
            `در وضعیت تاخیر غیرمجاز (بند ۱-۸)، ثبت شاخص سقف مجاز (I_cap) بزرگ‌تر از صفر برای فصل ${idx.chapterCode} در دوره «${p.title}» الزامی است.`
          );
          return;
        }
        if (
          idx.starredBaseIndex !== undefined &&
          idx.starredBaseIndex !== null &&
          String(idx.starredBaseIndex) !== '' &&
          (!Number.isFinite(Number(idx.starredBaseIndex)) || Number(idx.starredBaseIndex) <= 0)
        ) {
          setModalValidationError(
            `شاخص مبنای اختصاصی ستاره‌دار (I₀*) برای فصل ${idx.chapterCode} در دوره «${p.title}» نامعتبر است و باید بزرگ‌تر از صفر باشد.`
          );
          return;
        }
      }
    }

    const effectiveAdjType = formData.adjustmentType || 'FINAL';
    if (effectiveAdjType === 'FINAL') {
      const duplicateFinal = projectAdjustments.find(
        a =>
          a.statementId === formData.statementId &&
          (a.adjustmentType || 'FINAL') === 'FINAL' &&
          a.id !== editingId &&
          !isDocumentArchived(a)
      );
      if (duplicateFinal) {
        setModalValidationError(
          `برای این صورت‌وضعیت کارکرد پیش‌تر تعدیل قطعی شماره ${duplicateFinal.number} ثبت شده است. در صورت نیاز به صدور اصلاحیه، نوع تعدیل را روی «مابه‌التفاوت» قرار دهید یا سند قبلی را ویرایش کنید.`
        );
        return;
      }
    }

    const breakdown = !isCbsMode ? getStatementChapterBreakdown(formData.statementId, formData.excludeInvoiceItems !== false) : null;
    const cbsBreakdown = isCbsMode ? getCbsPeriodBreakdown(formData.statementId, formData) : null;
    const computedDetails = calculateRecordDetailedFinancials(formData);
    if (isCbsMode && cbsBreakdown && cbsBreakdown.totalEligibleRialWork <= 0) {
      setModalValidationError(
        cbsBreakdown.totalPeriodWork > 0 && cbsBreakdown.totalExcludedForeignWork > 0
          ? 'تمام کارکرد این دوره در بخش ارزی قرار گرفته و کارکرد ریالی مشمول تعدیل برابر صفر است.'
          : 'برای صورت‌وضعیت CBS انتخاب‌شده هیچ کارکرد دوره‌ای مثبتی ثبت نشده است؛ امکان صدور تعدیل روی صورت‌وضعیت با کارکرد صفر وجود ندارد.'
      );
      return;
    }
    const snapshot = buildAdjustmentFinancialSnapshot(formData, Boolean(formData.isFinalFrozen));
    const record: AdjustmentRecord = {
      ...(formData as AdjustmentRecord),
      recordedStatementNetAmount: breakdown
        ? Math.round(breakdown.totalNetPeriod)
        : cbsBreakdown
          ? Math.round(cbsBreakdown.totalEligibleRialWork)
          : formData.recordedStatementNetAmount,
      netPayableAmount: computedDetails.netPayableAdjustment,
      financialSnapshot: snapshot,
    };

    let nextAdj: AdjustmentRecord[];
    if (editingId) {
      if (oldRecord) {
        const changes = getDifferenceMessage(oldRecord, record);
        if (changes) {
          const authorOrg = SystemAdminService.getOrganization(currentUser.orgId);
          const editEvent = {
            id: createSafeId(),
            timestamp: Date.now(),
            action: 'EDIT' as WorkflowAction,
            fromStatus: oldRecord.status || WorkflowStatus.DRAFT,
            toStatus: record.status || WorkflowStatus.DRAFT,
            actorUserId: currentUser?.id || "",
            actorName: currentUser
              ? formatUserDisplayFormal(currentUser, authorOrg)
              : "کاربر",
            comment: changes,
          };
          record.workflowHistory = [
            ...(oldRecord.workflowHistory || []),
            editEvent
          ];
        }
      }
      nextAdj = adjustments.map(a => a.id === editingId ? record : a);
    } else {
      nextAdj = [record, ...adjustments];
    }

    setAdjustments(nextAdj);
    try {
      localStorage.setItem('hamyar_adjustments', JSON.stringify(nextAdj));
      window.dispatchEvent(new Event('adjustments-updated'));
    } catch {}
    setModalValidationError(null);
    setIsModalOpen(false);
  };

  const handleDelete = () => {
    setDeleteError(null);
    if (!itemToDelete) return;
    const targetAdj = adjustments.find(a => a.id === itemToDelete);
    if (!targetAdj) return;

    const hasDeletePerm =
      currentUser?.role === 'SYSTEM_ADMIN' ||
      WorkflowService.canDelete(targetAdj, currentUser);
    if (!hasDeletePerm) {
      setDeleteError('شما مجوز حذف این صورت‌وضعیت تعدیل را ندارید.');
      return;
    }

    if (targetAdj.isFinalFrozen || isAdjustmentRecordApproved(targetAdj)) {
      setDeleteError('امکان حذف صورت‌وضعیت تعدیل تایید نهایی / قفل‌شده وجود ندارد.');
      return;
    }

    const payments = Array.isArray((targetAdj as any).paymentRecords) ? (targetAdj as any).paymentRecords : [];
    if (payments.length > 0) {
      setDeleteError('این صورت‌وضعیت تعدیل دارای سابقه پرداخت مالی ثبت‌شده است و امکان حذف آن وجود ندارد.');
      return;
    }

    const referencingAdj = adjustments.find(
      a => a.id !== targetAdj.id && !isDocumentArchived(a) && a.linkedProvisionalAdjustmentId === targetAdj.id
    );
    if (referencingAdj) {
      setDeleteError(`این تعدیل علی‌الحساب به عنوان مرجع کسر در صورت‌وضعیت تعدیل شماره ${referencingAdj.number} استفاده شده است؛ ابتدا ارجاع آن را برطرف کنید.`);
      return;
    }

    const nextAdj = adjustments.filter(a => a.id !== itemToDelete);
    setAdjustments(nextAdj);
    try {
      localStorage.setItem('hamyar_adjustments', JSON.stringify(nextAdj));
    } catch {}
    DocumentCascadeService.afterDocumentDeleted({
      projectId: targetAdj?.projectId || selectedProjectId || undefined,
      recordId: String(itemToDelete),
      relatedIds: targetAdj?.number ? [String(targetAdj.number)] : [],
      affectedKeys: ['hamyar_adjustments'],
      eventsToDispatch: ['adjustments-updated'],
    });
    setIsDeleteModalOpen(false);
    setItemToDelete(null);
    setDeleteError(null);
  };

  const toggleMultiPeriod = () => {
    setFormData(prev => {
      const isNowMulti = !prev.isMultiPeriod;
      let newPeriods = [...(prev.periods || [])];
      let nextTotalDays = Number(prev.totalDays || 30);

      if (isNowMulti && newPeriods.length < 2) {
        const firstIndices = newPeriods[0]?.indices || [];
        const stmt = allCombinedStatements.find(s => s.id === prev.statementId);
        const qInfo =
          stmt?.startDate && stmt?.endDate
            ? calculateShamsiPeriodAndQuarters(stmt.startDate, stmt.endDate)
            : null;

        if (qInfo && qInfo.quarters.length >= 2) {
          nextTotalDays = qInfo.totalDays;
          newPeriods = qInfo.quarters.map((q, qIdx) => ({
            id: qIdx === 0 && newPeriods[0]?.id ? newPeriods[0].id : createSafeId(),
            title: q.title,
            days: q.days,
            indices: firstIndices.map(idx => ({ ...idx })),
          }));
        } else {
          const totalD = Math.max(2, nextTotalDays);
          const firstHalf = Math.max(1, Math.floor(totalD / 2));
          const secondHalf = Math.max(1, totalD - firstHalf);
          nextTotalDays = firstHalf + secondHalf;
          if (newPeriods[0]) {
            newPeriods[0] = { ...newPeriods[0], days: firstHalf };
          }
          newPeriods.push({
            id: createSafeId(),
            title: 'سه‌ماهه / دوره دوم',
            days: secondHalf,
            indices: firstIndices.map(idx => ({ ...idx })),
          });
        }
      } else if (!isNowMulti && newPeriods.length > 0) {
        newPeriods = [{ ...newPeriods[0], days: nextTotalDays }];
      }

      return { ...prev, isMultiPeriod: isNowMulti, totalDays: nextTotalDays, periods: newPeriods };
    });
  };

  const filteredAdjustments = useMemo(() => {
    return projectAdjustments.filter(adj => {
      const linkedStmt = allCombinedStatements.find(s => s.id === adj.statementId);
      const q = searchQuery.trim().toLowerCase();
      if (q) {
        const matchNum = String(adj.number || '').toLowerCase().includes(q);
        const matchStmt = String(linkedStmt?.number || '').toLowerCase().includes(q);
        const matchDesc = String(adj.description || '').toLowerCase().includes(q);
        if (!matchNum && !matchStmt && !matchDesc) return false;
      }

      if (statusFilter !== 'ALL') {
        const st = WorkflowService.getStatus(adj);
        const isApp = isAdjustmentRecordApproved(adj);
        const isDraft = st === WorkflowStatus.DRAFT || st === WorkflowStatus.REJECTED;
        if (statusFilter === 'APPROVED' && !isApp) return false;
        if (statusFilter === 'DRAFT' && !isDraft) return false;
        if (statusFilter === 'PENDING' && (isApp || isDraft)) return false;
      }

      if (typeFilter !== 'ALL') {
        const aType = adj.adjustmentType || 'FINAL';
        if (aType !== typeFilter) return false;
      }

      return true;
    });
  }, [projectAdjustments, allCombinedStatements, searchQuery, statusFilter, typeFilter]);

  // Modal live financials for the Cover Sheet preview
  const modalLiveFinancials = useMemo(() => {
    if (!formData.statementId) return null;
    const excludeInv = formData.excludeInvoiceItems !== false;
    const bd = !isCbsMode ? getStatementChapterBreakdown(formData.statementId, excludeInv) : null;
    const fin = calculateRecordDetailedFinancials(formData);

    // Compute cumulative adjustments prior to this statement
    const currentStmt = allCombinedStatements.find(s => s.id === formData.statementId);
    const currentStmtNum = currentStmt ? parseStmtNumber(currentStmt.number) : 999999;

    let priorCumulativeAdj = 0;
    projectAdjustments.forEach(a => {
      if (a.id === editingId) return;
      if (a.statementId === formData.statementId) return;
      const st = allCombinedStatements.find(s => s.id === a.statementId);
      const stNum = st ? parseStmtNumber(st.number) : parseStmtNumber(a.number);
      if (stNum < currentStmtNum) {
        priorCumulativeAdj += calculateRecordTotal(a);
      }
    });

    const newCumulativeAdj = priorCumulativeAdj + fin.netPayableAdjustment;
    const initialBudget = Number(currentProject?.initialBudget || currentProject?.baseBudget || 0);

    const expectedApprovedProvisionalSum = projectAdjustments
      .filter(
        a =>
          a.id !== editingId &&
          !isDocumentArchived(a) &&
          a.statementId === formData.statementId &&
          a.adjustmentType === 'PROVISIONAL' &&
          isAdjustmentRecordApproved(a)
      )
      .reduce((acc, a) => acc + calculateRecordDetailedFinancials(a).netPayableAdjustment, 0);

    const cbsNodesForStatutory = isCbsMode ? getProjectCbsNodesList() : undefined;
    const cbsBdForLive = isCbsMode && formData.statementId
      ? getCbsPeriodBreakdown(formData.statementId, formData)
      : null;

    let cbsPrevCumTotal = 0;
    let cbsCurrCumTotal = 0;
    const cbsStatutoryLines = isCbsMode && cbsBdForLive && cbsNodesForStatutory
      ? (() => {
          const parentIds = new Set(cbsNodesForStatutory.map((n: any) => String(n?.parentId || '')).filter(Boolean));
          const leafCodes = new Set(
            cbsNodesForStatutory
              .filter((n: any) => n && !parentIds.has(String(n.id || '')))
              .map((n: any) => normalizeCbsCodeClean(n.code))
              .filter(Boolean)
          );
          const lines: Array<{ chapterCode: string; periodWorkAmount: number }> = [];
          cbsBdForLive.chapterMap.forEach((periodWorkAmount, chapterCode) => {
            if (leafCodes.size === 0 || leafCodes.has(normalizeCbsCodeClean(chapterCode))) {
              lines.push({ chapterCode, periodWorkAmount });
            }
          });
          cbsBdForLive.prevCumulativeMap.forEach((val, code) => {
            if (leafCodes.size === 0 || leafCodes.has(normalizeCbsCodeClean(code))) {
              cbsPrevCumTotal += val;
            }
          });
          cbsBdForLive.currCumulativeMap.forEach((val, code) => {
            if (leafCodes.size === 0 || leafCodes.has(normalizeCbsCodeClean(code))) {
              cbsCurrCumTotal += val;
            }
          });
          return lines;
        })()
      : undefined;

    if (isCbsMode && cbsBdForLive && cbsCurrCumTotal === 0 && cbsPrevCumTotal === 0) {
      const roots = getProjectCbsTree();
      roots.forEach(r => {
        cbsPrevCumTotal += cbsBdForLive.prevCumulativeMap.get(r.code) || 0;
        cbsCurrCumTotal += cbsBdForLive.currCumulativeMap.get(r.code) || 0;
      });
    }

    const cbsExcludedForeignTotal = cbsBdForLive ? cbsBdForLive.totalExcludedForeignWork : 0;
    const cbsVoTotal = cbsBdForLive ? cbsBdForLive.totalVoEligibleRialWork : 0;

    const statutoryEstimate = computeAdjustmentStatutoryEstimate(
      fin.netPayableAdjustment,
      currentProject,
      isCbsMode ? { chapterLines: cbsStatutoryLines, cbsNodes: cbsNodesForStatutory } : undefined
    );

    const liveCbsCfg = isCbsMode
      ? resolveCbsAdjustmentConfig(currentProject, formData, { enforceContractTerms: true })
      : null;
    const liveCoeff = Number(formData.coefficient ?? (liveCbsCfg ? liveCbsCfg.suggestedDefaultCoeff : 0.95));
    const periodsList = formData.periods || [];
    const totalDaysVal = Number(formData.totalDays || 0);
    const sumPeriodDays = periodsList.reduce((acc, p) => acc + (Number(p.days) || 0), 0);
    const periodDaysOk = !formData.isMultiPeriod || (totalDaysVal > 0 && sumPeriodDays === totalDaysVal);
    const delayMatchOk =
      modalDelayEval.status !== 'UNAUTHORIZED_DELAY' || formData.delayType === 'UNAUTHORIZED_DELAY';
    const capIndicesOk =
      formData.delayType !== 'UNAUTHORIZED_DELAY' ||
      periodsList.every(p =>
        (p.indices || []).every(idx => Number.isFinite(Number(idx.capIndex)) && Number(idx.capIndex) > 0)
      );
    const coeffOk =
      Number.isFinite(liveCoeff) &&
      liveCoeff > 0 &&
      liveCoeff <= 1 &&
      !(
        formData.delayType === 'UNAUTHORIZED_DELAY' &&
        (!liveCbsCfg || liveCbsCfg.mode !== 'CBS_FORMULA_EPC') &&
        liveCoeff > 0.95
      );
    const statementActiveOk = Boolean(
      currentStmt &&
      isStatementActiveInChain(currentStmt) &&
      !currentStmt.isArchived &&
      currentStmt.isSuperseded !== true
    );
    const roundedExpectedProv = Math.round(expectedApprovedProvisionalSum);
    const provisionalSyncOk =
      (formData.adjustmentType || 'FINAL') !== 'FINAL' ||
      roundedExpectedProv <= 0 ||
      Math.abs(Math.round(Number(formData.deductedProvisionalAmount) || 0) - roundedExpectedProv) <= 1;

    const readinessChecks: Array<{ id: string; label: string; ok: boolean; detail: string }> = [
      {
        id: 'stmt',
        label: 'اعتبار صورت‌وضعیت مرجع',
        ok: statementActiveOk,
        detail: statementActiveOk ? 'فعال در زنجیره' : 'بایگانی/نامعتبر',
      },
      {
        id: 'work',
        label: 'کارکرد مشمول مثبت',
        ok: fin.totalBaseWorkAmount > 0,
        detail: fin.totalBaseWorkAmount > 0 ? 'تاییدشده' : 'کارکرد صفر',
      },
      {
        id: 'delay',
        label: 'زمان‌بندی، تسهیم و سقف شاخص',
        ok: delayMatchOk && capIndicesOk && periodDaysOk,
        detail: !delayMatchOk
          ? 'نیاز به تاخیر غیرمجاز'
          : !periodDaysOk
            ? 'عدم تطابق روزها'
            : !capIndicesOk
              ? 'نقص شاخص سقف'
              : 'منطبق',
      },
      {
        id: 'coeff',
        label: 'سقف قانونی ضریب تعدیل',
        ok: coeffOk,
        detail: coeffOk ? `ضریب ${liveCoeff}` : 'خارج از حد مجاز',
      },
      {
        id: 'prov',
        label: 'تطبیق کسر علی‌الحساب مصوب',
        ok: provisionalSyncOk,
        detail: provisionalSyncOk ? 'هم‌تراز' : 'اختلاف با مصوب',
      },
    ];

    return {
      bd,
      fin,
      priorCumulativeAdj,
      newCumulativeAdj,
      initialBudget,
      cumulativeRatioToContract: initialBudget > 0 ? (newCumulativeAdj / initialBudget) * 100 : 0,
      expectedApprovedProvisionalSum: roundedExpectedProv,
      statutoryEstimate,
      cbsPrevCumTotal: Math.round(cbsPrevCumTotal),
      cbsCurrCumTotal: Math.round(cbsCurrCumTotal),
      cbsExcludedForeignTotal: Math.round(cbsExcludedForeignTotal),
      cbsVoTotal: Math.round(cbsVoTotal),
      readinessChecks,
    };
  }, [formData, isCbsMode, allCombinedStatements, projectAdjustments, editingId, currentProject, metres, modalDelayEval]);

  return (
    <div className="space-y-6 animate-fadeIn text-right" dir="rtl">
      {/* HEADER BAR */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-white p-6 rounded-3xl border border-[#e5ded0] shadow-xs">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 bg-amber-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-amber-500/20 shrink-0">
            <TrendingUp size={28} />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="text-xl font-black text-stone-900">
                {String(currentProject?.contractType || '').trim().toUpperCase() === 'COST_PLUS'
                  ? 'بخش تعدیل قرارداد مدیریت پیمان (Cost-Plus)'
                  : String(currentProject?.contractType || '').trim().toUpperCase() === 'LUMP_SUM'
                    ? 'تعدیل قرارداد سرجمع (بخشنامه ۶۴۰۵ / ساختار پرداخت)'
                    : isCbsMode
                      ? 'تعدیل قراردادهای ساختار شکست هزینه / EPC (نشریه ۵۴۹۰)'
                      : 'تعدیل آحاد بها (بخشنامه ۱۷۳۰۷۳/۱۰۱ سازمان برنامه و بودجه)'}
              </h3>
              <span className="text-[11px] font-black bg-[#faf8f4] text-amber-800 px-3 py-1 rounded-xl border border-[#e5ded0]">
                دوره شاخص مبنای پیمان (I₀): {contractBaseIndexPeriod}
              </span>
              <span className="text-[11px] font-black bg-emerald-50 text-emerald-800 px-3 py-1 rounded-xl border border-emerald-200">
                {isCbsMode
                  ? 'فرمول تعدیل: ΔP = W × (۱ − a) × ((I / I₀) − ۱) × coeff'
                  : 'فرمول ضریب تعدیل: K = ضریب × ((I / I₀) - ۱)'}
              </span>
            </div>
            <p className="text-xs text-stone-500 font-bold mt-1.5">
              {String(currentProject?.contractType || '').trim().toUpperCase() === 'LUMP_SUM'
                ? 'محاسبه تعدیل ریالی قرارداد سرجمع بر مبنای پیشرفت دوره‌ای مراحل پرداخت (CBS)، کسر بخش ارزی، ضریب ثابت غیرمشمول و بسته‌های جدید VO'
                : isCbsMode
                  ? 'محاسبه تعدیل ریالی مبتنی بر پیشرفت دوره‌ای ساختار شکست هزینه (E/P/C)، کسر بخش ارزی، ضریب ثابت غیرمشمول و پیگیری بسته‌های جدید VO'
                  : 'محاسبه زنجیره‌ای کارکرد فصول به تفکیک رشته‌های فهرست‌بها، تسهیم سه‌ماهه‌های کارکرد، اعمال سقف شاخص تاخیر غیرمجاز و صدور تعدیل علی‌الحساب و قطعی'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 self-end lg:self-auto">
          <button
            onClick={() => handlePrintOfficial('adjustment', null, { searchQuery, statusFilter, typeFilter })}
            className="flex items-center gap-2 bg-[#faf8f4] text-stone-700 border border-[#e5ded0] px-5 py-3 rounded-2xl text-xs font-black hover:bg-stone-100 transition-all"
            title="چاپ رسمی کل محاسبات تعدیل فعال"
          >
            <Printer size={17} /> چاپ رسمی کل
          </button>
          {!isContractAdjustmentDisabled && canCreateAdjustment && (
            <button
              onClick={() => handleOpenModal()}
              className="flex items-center gap-2 bg-amber-600 text-white px-6 py-3 rounded-2xl text-xs font-black hover:bg-stone-900 transition-all shadow-md shadow-amber-500/20 active:scale-95"
            >
              <Plus size={18} /> ثبت صورت‌وضعیت تعدیل جدید
            </button>
          )}
        </div>
      </div>

      {isContractAdjustmentDisabled && (
        <div className="bg-amber-50 border border-amber-300 text-amber-950 p-4 rounded-2xl flex items-center gap-3 text-xs font-black shadow-2xs">
          <ShieldAlert size={20} className="text-amber-700 shrink-0" />
          <span>
            {String(currentProject?.contractType || '').trim().toUpperCase() === 'COST_PLUS'
              ? 'قراردادهای مدیریت پیمان (Cost-Plus) بر مبنای هزینه واقعی قابل بازپرداخت به همراه حق‌الزحمه تسویه می‌شوند و مشمول تعدیل آحاد بها نیستند؛ امکان صدور سند تعدیل برای این نوع قرارداد غیرفعال است.'
              : String(currentProject?.contractType || '').trim().toUpperCase() === 'LUMP_SUM'
                ? 'این قرارداد سرجمع طبق شرایط پیمان به صورت مقطوع بدون تعدیل (FIXED_NO_ADJUSTMENT) تنظیم شده است؛ امکان صدور سند تعدیل جدید غیرفعال بوده و سوابق قبلی صرفاً قابل مشاهده هستند.'
                : 'این قرارداد طبق شرایط پیمان «فاقد تعدیل» ثبت شده است؛ امکان ثبت صورت‌وضعیت تعدیل جدید غیرفعال بوده و سوابق قبلی صرفاً قابل مشاهده هستند.'}
          </span>
        </div>
      )}

      {/* 4-CARD ANALYTICAL DASHBOARD */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Approved Adjustments */}
        <div className="bg-white p-5 rounded-3xl border border-[#e5ded0] shadow-xs flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-stone-600 flex items-center gap-1.5">
              <CheckCircle2 size={16} className="text-emerald-600" />
              جمع کل تعدیل‌های مصوب
            </span>
            <span className="text-[10px] font-black bg-emerald-50 text-emerald-700 px-2.5 py-0.5 rounded-lg border border-emerald-200 font-mono">
              {analytics.ratioToContractPercent.toFixed(1)}٪ مبلغ اولیه پیمان
            </span>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-stone-900 font-mono tracking-tight flex items-baseline gap-1.5">
              <span>{analytics.totalApprovedAdjustment.toLocaleString('fa-IR')}</span>
              <span className="text-[11px] font-sans font-bold text-stone-400">ریال</span>
            </div>
            <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-stone-100 text-[11px] font-bold text-stone-500">
              <span>قطعی: {analytics.finalCount.toLocaleString('fa-IR')} مورد</span>
              <span>علی‌الحساب: {analytics.provisionalCount.toLocaleString('fa-IR')} مورد</span>
            </div>
          </div>
        </div>

        {/* Card 2: In-Review & Draft Adjustments */}
        <div className="bg-white p-5 rounded-3xl border border-[#e5ded0] shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-stone-600 flex items-center gap-1.5">
              <Clock size={16} className="text-amber-600" />
              تعدیل در دست بررسی / پیش‌نویس
            </span>
            <span className="text-[10px] font-black bg-amber-50 text-amber-800 px-2.5 py-0.5 rounded-lg border border-amber-200">
              گردش کار دفتر فنی
            </span>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-amber-900 font-mono tracking-tight flex items-baseline gap-1.5">
              <span>{analytics.totalPendingAdjustment.toLocaleString('fa-IR')}</span>
              <span className="text-[11px] font-sans font-bold text-stone-400">ریال</span>
            </div>
            <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-stone-100 text-[11px] font-bold text-stone-500">
              <span>جمع کل (مصوب + در جریان):</span>
              <span className="font-mono text-stone-800 font-black">
                {(analytics.totalApprovedAdjustment + analytics.totalPendingAdjustment).toLocaleString('fa-IR')} ریال
              </span>
            </div>
          </div>
        </div>

        {/* Card 3: Weighted Average Adjustment Factor (K_avg) */}
        <div className="bg-white p-5 rounded-3xl border border-[#e5ded0] shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-stone-600 flex items-center gap-1.5">
              <Scale size={16} className="text-indigo-600" />
              میانگین وزنی ضریب تعدیل (K_avg)
            </span>
            <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-lg border font-mono ${
              analytics.avgProjectGrowthPercent >= 0
                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}>
              رشد شاخص: {analytics.avgProjectGrowthPercent >= 0 ? '+' : ''}{analytics.avgProjectGrowthPercent.toFixed(2)}٪
            </span>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-stone-900 font-mono tracking-tight flex items-baseline gap-2">
              <span>{analytics.avgProjectK >= 0 ? '+' : ''}{(analytics.avgProjectK * 100).toFixed(2)}٪</span>
              <span className="text-xs font-mono font-bold text-stone-500 bg-[#faf8f4] px-2 py-0.5 rounded-lg border border-[#e5ded0]">
                ضریب معادل: {(1 + analytics.avgProjectK).toFixed(4)}
              </span>
            </div>
            <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-stone-100 text-[11px] font-bold text-stone-500">
              <span>مبنای شاخص (I₀):</span>
              <span className="text-stone-800 font-black">{contractBaseIndexPeriod}</span>
            </div>
          </div>
        </div>

        {/* Card 4: Statement Adjustment Coverage */}
        <div className="bg-white p-5 rounded-3xl border border-[#e5ded0] shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-stone-600 flex items-center gap-1.5">
              <Receipt size={16} className="text-amber-600" />
              پوشش تعدیل صورت‌وضعیت‌ها
            </span>
            <button
              type="button"
              onClick={() => setShowCoverageTracker(prev => !prev)}
              className="text-[10px] font-black text-amber-700 hover:text-amber-900 bg-amber-50 px-2.5 py-0.5 rounded-lg border border-amber-200 transition-all"
            >
              {showCoverageTracker ? 'پنهان کردن زنجیره' : 'نمایش زنجیره'}
            </button>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline justify-between">
              <div className="text-2xl font-black text-stone-900 font-mono">
                {analytics.coveredStatementsCount.toLocaleString('fa-IR')}{' '}
                <span className="text-sm text-stone-400 font-sans">از</span>{' '}
                {analytics.totalStatementsCount.toLocaleString('fa-IR')}{' '}
                <span className="text-xs font-sans font-bold text-stone-500">صورت‌وضعیت</span>
              </div>
              <span className="text-xs font-black font-mono text-emerald-700">
                {analytics.totalStatementsCount > 0
                  ? Math.round((analytics.coveredStatementsCount / analytics.totalStatementsCount) * 100).toLocaleString('fa-IR')
                  : '۰'}٪
              </span>
            </div>
            <div className="w-full h-2 bg-stone-100 rounded-full overflow-hidden mt-2.5">
              <div
                className="h-full bg-amber-500 rounded-full transition-all duration-500"
                style={{
                  width: `${analytics.totalStatementsCount > 0 ? Math.min(100, (analytics.coveredStatementsCount / analytics.totalStatementsCount) * 100) : 0}%`,
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* STATEMENT-TO-ADJUSTMENT CHAIN COVERAGE TRACKER */}
      {showCoverageTracker && projectStatements.length > 0 && (
        <div className="bg-white p-5 rounded-3xl border border-[#e5ded0] shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-amber-700 flex items-center justify-center">
                <ArrowLeftRight size={16} />
              </div>
              <div>
                <h4 className="text-xs font-black text-stone-900">
                  زنجیره ارتباطی صورت‌وضعیت‌های کارکرد و صورت‌وضعیت‌های تعدیل (کنترل پیوستگی دوره‌ها)
                </h4>
                <p className="text-[11px] font-bold text-stone-500">
                  وضعیت محاسبه تعدیل علی‌الحساب و قطعی به ازای هر صورت‌وضعیت کارکرد ثبت‌شده در پروژه
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-bold">
              <span className="flex items-center gap-1 text-emerald-700">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span> تعدیل قطعی
              </span>
              <span className="flex items-center gap-1 text-amber-700">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"></span> تعدیل علی‌الحساب
              </span>
              <span className="flex items-center gap-1 text-stone-500">
                <span className="w-2.5 h-2.5 rounded-full bg-stone-300 inline-block"></span> در انتظار صدور تعدیل
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {projectStatements.map((stmt) => {
              const linkedAdjs = projectAdjustments.filter(a => a.statementId === stmt.id);
              const finalAdj = linkedAdjs.find(a => (a.adjustmentType || 'FINAL') === 'FINAL' || a.adjustmentType === 'DIFFERENTIAL');
              const provAdj = linkedAdjs.find(a => a.adjustmentType === 'PROVISIONAL');
              const primaryAdj = finalAdj || provAdj;
              const stmtIsCbs = isCbsContract && Array.isArray((stmt as any).values);
              const bd = !stmtIsCbs ? getStatementChapterBreakdown(stmt.id, primaryAdj ? primaryAdj.excludeInvoiceItems !== false : true) : null;
              const stmtNetWork = stmtIsCbs
                ? Math.round(getCbsPeriodBreakdown(stmt.id, primaryAdj).totalEligibleRialWork)
                : (bd ? Math.round(bd.totalNetPeriod) : 0);

              const isOutOfSync =
                primaryAdj &&
                !(primaryAdj.isFinalFrozen && primaryAdj.financialSnapshot?.isFrozenSnapshot) &&
                primaryAdj.recordedStatementNetAmount !== undefined &&
                Math.abs(primaryAdj.recordedStatementNetAmount - stmtNetWork) > 10;

              return (
                <div
                  key={stmt.id}
                  className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
                    finalAdj
                      ? 'bg-emerald-50/30 border-emerald-200/80'
                      : provAdj
                      ? 'bg-amber-50/40 border-amber-200/80'
                      : 'bg-[#faf8f4] border-[#e5ded0]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black text-stone-900">
                          صورت‌وضعیت شماره {stmt.number}
                        </span>
                        {finalAdj ? (
                          <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md border border-emerald-200">
                            ✓ تعدیل قطعی (شماره {finalAdj.number})
                          </span>
                        ) : provAdj ? (
                          <span className="text-[10px] font-black bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md border border-amber-200">
                            ⏳ علی‌الحساب (شماره {provAdj.number})
                          </span>
                        ) : (
                          <span className="text-[10px] font-black bg-stone-200/80 text-stone-600 px-2 py-0.5 rounded-md">
                            فاقد تعدیل
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-bold text-stone-500 mt-1">
                        دوره کارکرد: {stmt.startDate || '---'} الی {stmt.endDate || '---'}
                      </div>
                    </div>
                    {isOutOfSync && primaryAdj && !isRecordLockedForEdit(primaryAdj) && (
                      <button
                        type="button"
                        onClick={() => handleSyncRecordWithStatement(primaryAdj)}
                        className="text-[10px] font-black bg-orange-100 text-orange-800 hover:bg-orange-200 px-2 py-1 rounded-lg border border-orange-300 flex items-center gap-1 shrink-0 transition-all"
                        title="مبلغ کارکرد صورت‌وضعیت تغییر کرده است؛ کلیک برای همگام‌سازی خودکار"
                      >
                        <RefreshCw size={11} /> همگام‌سازی
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-stone-200/60 text-[11px]">
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-bold text-stone-400 block">خالص کارکرد دوره (ΔM):</span>
                      <span className="font-mono font-black text-stone-800">
                        {stmtNetWork.toLocaleString('fa-IR')} ریال
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {!primaryAdj ? (
                        !isContractAdjustmentDisabled && canCreateAdjustment && (
                          <button
                            type="button"
                            onClick={() => handleOpenModal(undefined, stmt.id, 'FINAL')}
                            className="px-3 py-1.5 bg-amber-600 hover:bg-stone-900 text-white rounded-xl text-[11px] font-black transition-all flex items-center gap-1 shadow-xs"
                          >
                            <Plus size={13} /> صدور تعدیل
                          </button>
                        )
                      ) : (
                        <>
                          {provAdj && !finalAdj && !isContractAdjustmentDisabled && canCreateAdjustment && (
                            <button
                              type="button"
                              onClick={() => handleOpenModal(undefined, stmt.id, 'FINAL')}
                              className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-black transition-all flex items-center gap-1"
                              title="صدور صورت‌وضعیت تعدیل قطعی و کسر خودکار علی‌الحساب"
                            >
                              <Sparkles size={12} /> تبدیل به قطعی
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenModal(primaryAdj)}
                            className="px-2.5 py-1.5 bg-white hover:bg-stone-100 text-stone-700 border border-[#e5ded0] rounded-xl text-[10px] font-black transition-all"
                          >
                            {isRecordLockedForEdit(primaryAdj) ? 'مشاهده' : 'مشاهده / ویرایش'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SMART FILTER & SEARCH BAR */}
      <div className="bg-white p-4 rounded-2xl border border-[#e5ded0] shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو بر اساس شماره تعدیل، شماره صورت‌وضعیت مرجع یا توضیحات..."
            className="w-full pr-10 pl-4 py-2.5 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-xs font-bold text-stone-800 outline-none focus:border-amber-500 focus:bg-white transition-all"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-[#faf8f4] p-1 rounded-xl border border-[#e5ded0]">
            {[
              { id: 'ALL', label: 'همه انواع' },
              { id: 'FINAL', label: 'تعدیل قطعی' },
              { id: 'PROVISIONAL', label: 'علی‌الحساب (موقت)' },
              { id: 'DIFFERENTIAL', label: 'مابه‌التفاوت' },
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id as any)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all ${
                  typeFilter === tab.id
                    ? 'bg-stone-900 text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center bg-[#faf8f4] p-1 rounded-xl border border-[#e5ded0]">
            {[
              { id: 'ALL', label: 'همه وضعیت‌ها' },
              { id: 'APPROVED', label: 'تایید نهایی' },
              { id: 'PENDING', label: 'در جریان' },
              { id: 'DRAFT', label: 'پیش‌نویس' },
            ].map(st => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id as any)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all ${
                  statusFilter === st.id
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* MAIN LIST OF ADJUSTMENT RECORDS WITH EXPANDABLE DRAWER */}
      <div className="space-y-4">
        {filteredAdjustments.length === 0 ? (
          <div className="bg-white p-16 rounded-3xl border-2 border-dashed border-[#e5ded0] text-center text-stone-400">
            <Calculator size={52} className="mx-auto mb-4 opacity-25" />
            <p className="font-black text-base text-stone-600">هیچ صورت‌وضعیت تعدیلی با این مشخصات یافت نشد</p>
            <p className="text-xs font-bold text-stone-400 mt-1">
              {canCreateAdjustment && !isContractAdjustmentDisabled
                ? 'می‌توانید از نوار زنجیره صورت‌وضعیت‌ها در بالا یا دکمه «ثبت صورت‌وضعیت تعدیل جدید» اقدام نمایید.'
                : 'هنوز صورت‌وضعیت تعدیلی برای این پروژه در گردش کار ثبت نشده است.'}
            </p>
          </div>
        ) : (
          filteredAdjustments.map(adj => {
            const linkedStmt = allCombinedStatements.find(s => s.id === adj.statementId);
            const details = calculateRecordDetailedFinancials(adj);
            const chainInfo = cumulativeAdjustmentMap.get(adj.id) || { prevCumulativeAdj: 0, currCumulativeAdj: details.netPayableAdjustment };
            const isDrawerOpen = !!expandedAdjustmentIds[adj.id];
            const adjType = adj.adjustmentType || 'FINAL';
            const adjIsCbs = isCbsMode && Boolean(linkedStmt && Array.isArray((linkedStmt as any).values));
            const breakdown = !adjIsCbs && adj.statementId ? getStatementChapterBreakdown(adj.statementId, adj.excludeInvoiceItems !== false) : null;
            const liveNetWork = adjIsCbs && adj.statementId
              ? Math.round(getCbsPeriodBreakdown(adj.statementId, adj).totalEligibleRialWork)
              : (breakdown ? Math.round(breakdown.totalNetPeriod) : details.totalBaseWorkAmount);
            const hasFrozenSnapshot = Boolean(adj.isFinalFrozen && adj.financialSnapshot?.isFrozenSnapshot);
            const isOutOfSync =
              !hasFrozenSnapshot &&
              adj.recordedStatementNetAmount !== undefined &&
              Math.abs(adj.recordedStatementNetAmount - liveNetWork) > 10;

            const isUnread = Boolean(unreadRecordIds?.has(String(adj.id)));
            const isHighlighted = highlightedRecordId === adj.id;

            return (
              <div
                key={adj.id}
                id={`record-${adj.id}`}
                onClick={() => onRecordClick?.(adj.id)}
                className={`rounded-3xl border shadow-xs hover:shadow-md transition-all overflow-hidden cursor-pointer ${
                  isHighlighted
                    ? 'bg-amber-100/60 border-amber-400 ring-2 ring-amber-400'
                    : isUnread
                      ? 'bg-amber-50/70 border-amber-300'
                      : 'bg-white border-[#e5ded0]'
                }`}
              >
                {/* Main Row Content */}
                <div className="p-6 flex flex-col xl:flex-row justify-between items-start xl:items-center gap-6">
                  <div className="flex items-start sm:items-center gap-4 flex-1 min-w-0">
                    <div className="w-14 h-14 bg-[#faf8f4] border border-[#e5ded0] text-stone-800 rounded-2xl flex flex-col items-center justify-center font-black shrink-0 relative">
                      {isUnread && (
                        <span
                          className="w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white absolute -top-1 -right-1"
                          title="اعلان خوانده‌نشده"
                        />
                      )}
                      <span className="text-[9px] text-stone-400">شماره</span>
                      <span className="text-lg font-mono leading-none mt-0.5">{adj.number}</span>
                    </div>
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h4 className="font-black text-base text-stone-900">
                          صورت‌وضعیت تعدیل شماره {adj.number} (مربوط به صورت‌وضعیت کارکرد شماره {linkedStmt?.number || 'نامشخص'})
                        </h4>
                        <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-lg border ${
                          adjType === 'PROVISIONAL'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : adjType === 'DIFFERENTIAL'
                            ? 'bg-purple-50 text-purple-800 border-purple-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}>
                          {adjType === 'PROVISIONAL' ? 'علی‌الحساب (موقت)' : adjType === 'DIFFERENTIAL' ? 'مابه‌التفاوت قطعی و موقت' : 'تعدیل قطعی'}
                        </span>
                        <WorkflowPipelineStepper item={adj as any} mode="mini" />
                        <WorkflowCustodyBadge
                          item={adj as any}
                          currentUser={currentUser}
                          showOnlyWhenLockedOrAssigned
                          compact
                        />
                        {hasFrozenSnapshot && (
                          <span className="text-[10px] font-black bg-emerald-50 text-emerald-800 px-2.5 py-0.5 rounded-lg border border-emerald-300 flex items-center gap-1">
                            <ShieldCheck size={11} /> اسنپ‌شات قفل‌شده
                          </span>
                        )}
                        {isOutOfSync && !isRecordLockedForEdit(adj) && (
                          <button
                            type="button"
                            onClick={() => handleSyncRecordWithStatement(adj)}
                            className="text-[10px] font-black bg-orange-50 text-orange-800 hover:bg-orange-100 px-2.5 py-0.5 rounded-lg border border-orange-300 flex items-center gap-1 transition-all"
                          >
                            <RefreshCw size={11} /> تغییر در کارکرد صورت‌وضعیت مرجع (کلیک جهت بروزرسانی)
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-stone-500">
                        <span className="flex items-center gap-1 bg-[#faf8f4] px-2.5 py-1 rounded-lg border border-[#e5ded0]">
                          <Calendar size={13} className="text-amber-600" /> تاریخ ثبت: {adj.date}
                        </span>
                        {linkedStmt?.startDate && (
                          <span className="bg-[#faf8f4] px-2.5 py-1 rounded-lg border border-[#e5ded0]">
                            بازه کارکرد: {linkedStmt.startDate} تا {linkedStmt.endDate || '---'} ({adj.totalDays?.toLocaleString('fa-IR')} روز)
                          </span>
                        )}
                        <span className="bg-[#faf8f4] text-stone-700 px-2.5 py-1 rounded-lg border border-[#e5ded0]">
                          ضریب بخشنامه: <strong className="font-mono">{adj.coefficient}</strong>
                        </span>
                        <span className="bg-[#faf8f4] text-stone-700 px-2.5 py-1 rounded-lg border border-[#e5ded0]">
                          {adj.isMultiPeriod ? `چنددوره‌ای (${adj.periods.length} سه‌ماهه)` : `تک‌دوره‌ای (${adj.periods?.[0]?.title || 'دوره کارکرد'})`}
                        </span>
                        <span className={`px-2.5 py-1 rounded-lg border ${
                          adj.delayType === 'UNAUTHORIZED_DELAY'
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : adj.delayType === 'AUTHORIZED_DELAY'
                            ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                            : 'bg-stone-50 text-stone-600 border-stone-200'
                        }`}>
                          {adj.delayType === 'AUTHORIZED_DELAY'
                            ? 'در مدت تاخیر مجاز'
                            : adj.delayType === 'UNAUTHORIZED_DELAY'
                            ? 'در مدت تاخیر غیرمجاز (اعمال سقف شاخص)'
                            : 'در مدت اولیه پیمان'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Financial Chain Metrics Box */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 w-full xl:w-auto bg-[#faf8f4] p-3.5 rounded-2xl border border-[#e5ded0]">
                    <div className="text-right border-l border-[#e5ded0] pl-3">
                      <span className="text-[10px] font-bold text-stone-400 block">خالص کارکرد دوره (ΔM)</span>
                      <span className="text-xs font-black text-stone-800 font-mono mt-0.5 block">
                        {details.totalBaseWorkAmount.toLocaleString('fa-IR')} <span className="text-[9px] font-sans text-stone-400">ریال</span>
                      </span>
                    </div>
                    <div className="text-right border-l border-[#e5ded0] pl-3">
                      <span className="text-[10px] font-bold text-stone-400 block">متوسط ضریب تعدیل (K)</span>
                      <span className={`text-xs font-black font-mono mt-0.5 block ${details.weightedAverageK >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {details.weightedAverageK >= 0 ? '+' : ''}{(details.weightedAverageK * 100).toFixed(2)}٪ ({details.weightedAverageK.toFixed(4)})
                      </span>
                    </div>
                    <div className="text-right border-l border-[#e5ded0] pl-3">
                      <span className="text-[10px] font-bold text-stone-400 block">
                        {details.deductedProvisional > 0 ? 'خالص تعدیل (پس از کسر موقت)' : 'خالص تعدیل این دوره'}
                      </span>
                      <span className="text-sm font-black text-amber-700 font-mono mt-0.5 block">
                        {details.netPayableAdjustment.toLocaleString('fa-IR')} <span className="text-[9px] font-sans text-stone-500">ریال</span>
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] font-bold text-stone-400 block">تعدیل تجمعی تا این دوره</span>
                      <span className="text-xs font-black text-stone-900 font-mono mt-0.5 block">
                        {chainInfo.currCumulativeAdj.toLocaleString('fa-IR')} <span className="text-[9px] font-sans text-stone-400">ریال</span>
                      </span>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center gap-1.5 self-end xl:self-center shrink-0">
                    <WorkflowActionToolbar
                      item={adj as any}
                      currentUser={currentUser}
                      userOrgType={
                        currentUser
                          ? SystemAdminService.getOrganization(currentUser.orgId)?.type
                          : undefined
                      }
                      onAction={(targetItem, action) => openWorkflowModal(targetItem, action)}
                    />
                    <button
                      type="button"
                      onClick={() => setExpandedAdjustmentIds(prev => ({ ...prev, [adj.id]: !prev[adj.id] }))}
                      className={`px-3 py-2 rounded-xl text-xs font-black border flex items-center gap-1.5 transition-all ${
                        isDrawerOpen
                          ? 'bg-stone-900 text-white border-stone-900'
                          : 'bg-[#faf8f4] text-stone-700 border-[#e5ded0] hover:bg-stone-100'
                      }`}
                      title="مشاهده ریز محاسبات فصول و سه‌ماهه‌ها"
                    >
                      <Eye size={15} />
                      <span className="hidden sm:inline">ریز فصول</span>
                      {isDrawerOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                    <button
                      onClick={() => handlePrintOfficial('adjustment', adj, { searchQuery, statusFilter, typeFilter })}
                      className="p-2.5 text-stone-500 hover:text-amber-700 hover:bg-amber-50 rounded-xl border border-transparent hover:border-amber-200 transition-all"
                      title="چاپ برگ رسمی محاسبات تعدیل"
                    >
                      <Printer size={18} />
                    </button>
                    <button
                      onClick={() => onOpenHistory(adj)}
                      className="p-2.5 text-stone-500 hover:text-stone-800 hover:bg-stone-100 rounded-xl transition-all"
                      title="تاریخچه گردش کار"
                    >
                      <ScrollText size={17} />
                    </button>
                    {!isRecordLockedForEdit(adj) && (
                      <button
                        onClick={() => handleOpenModal(adj)}
                        className="p-2.5 text-stone-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-xl transition-all"
                        title="ویرایش محاسبات"
                      >
                        <Edit3 size={18} />
                      </button>
                    )}
                    {!adj.isFinalFrozen && !isAdjustmentRecordApproved(adj) && (currentUser?.role === 'SYSTEM_ADMIN' || WorkflowService.canDelete(adj, currentUser)) && (
                      <button
                        onClick={() => { setDeleteError(null); setItemToDelete(adj.id); setIsDeleteModalOpen(true); }}
                        className="p-2.5 text-stone-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"
                        title="حذف تعدیل"
                      >
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                </div>

                {/* EXPANDABLE ROW DRAWER: CHAPTER-BY-CHAPTER & QUARTER BREAKDOWN */}
                {isDrawerOpen && (
                  <div className="bg-[#faf8f4] border-t border-[#e5ded0] p-6 space-y-4 animate-fadeIn">
                    {adj.periods?.map((period, pIdx) => {
                      const ratio = period.days / (adj.totalDays || 1);
                      return (
                        <div key={period.id} className="bg-white rounded-2xl border border-[#e5ded0] overflow-hidden shadow-2xs">
                          <div className="px-4 py-3 bg-stone-50 border-b border-[#e5ded0] flex items-center justify-between">
                            <span className="text-xs font-black text-stone-800 flex items-center gap-2">
                              <span className="w-6 h-6 rounded-lg bg-amber-600 text-white flex items-center justify-center text-[11px] font-mono">
                                {pIdx + 1}
                              </span>
                              دوره شاخص: {period.title}
                            </span>
                            <span className="text-[11px] font-bold text-stone-500">
                              سهم زمانی دوره: <strong className="text-stone-800 font-mono">{period.days}</strong> از <strong className="text-stone-800 font-mono">{adj.totalDays}</strong> روز ({(ratio * 100).toFixed(1)}٪)
                            </span>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-right text-xs border-collapse">
                              <thead className="bg-[#faf8f4] text-stone-600 font-black border-b border-[#e5ded0] text-[11px]">
                                <tr>
                                  <th className="py-2.5 px-3 text-center w-10">#</th>
                                  <th className="py-2.5 px-3">رشته فهرست‌بها</th>
                                  <th className="py-2.5 px-3">کد و عنوان فصل</th>
                                  <th className="py-2.5 px-3 text-center">کارکرد تجمعی قبلی</th>
                                  <th className="py-2.5 px-3 text-center">کارکرد تجمعی فعلی</th>
                                  <th className="py-2.5 px-3 text-center">خالص کارکرد دوره (ΔM)</th>
                                  <th className="py-2.5 px-3 text-center">شاخص مبنا (I₀)</th>
                                  <th className="py-2.5 px-3 text-center">شاخص دوره (I)</th>
                                  {adj.delayType === 'UNAUTHORIZED_DELAY' && (
                                    <th className="py-2.5 px-3 text-center">شاخص سقف مجاز</th>
                                  )}
                                  <th className="py-2.5 px-3 text-center">ضریب تعدیل (K_f)</th>
                                  <th className="py-2.5 px-3 text-left">مبلغ تعدیل فصل (ریال)</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-stone-100 font-bold">
                                {period.indices.map((idx, iIdx) => {
                                  const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
                                  const discInfo = KNOWN_DISCIPLINES.find(d => d.key === disciplineKey) || KNOWN_DISCIPLINES[0];
                                  const compKey = makeCompositeChapterKey(disciplineKey, chapterCode);
                                  const snapLine = hasFrozenSnapshot
                                    ? adj.financialSnapshot?.chapterLines?.find(
                                        l => l.periodId === period.id && (l.chapterCode === idx.chapterCode || l.chapterCode === compKey)
                                      )
                                    : undefined;

                                  const adjCbsCfg = adjIsCbs
                                    ? resolveCbsAdjustmentConfig(currentProject, adj, { enforceContractTerms: true })
                                    : null;
                                  const adjCbsBd = adjIsCbs && adj.statementId
                                    ? getCbsPeriodBreakdown(adj.statementId, adj)
                                    : null;
                                  const amount = snapLine
                                    ? snapLine.periodWorkAmount
                                    : getRootEffectiveAmount(idx.chapterCode, adj.statementId, adj.selectedRootCodes, disciplineKey, adj.excludeInvoiceItems !== false, adj);
                                  const prevCum = snapLine
                                    ? snapLine.prevCumulativeWork
                                    : adjIsCbs && adjCbsBd
                                      ? resolveCbsRootEffectiveAmountFromBreakdown({
                                          rootCode: idx.chapterCode,
                                          cbsNodes: getProjectCbsNodesList(),
                                          projectId: String(selectedProjectId || ''),
                                          amountMap: adjCbsBd.prevCumulativeMap,
                                          selectedCodes: adj.selectedRootCodes,
                                        })
                                      : (breakdown?.prevMap.get(compKey) ?? breakdown?.prevMap.get(chapterCode) ?? 0);
                                  const currCum = snapLine
                                    ? snapLine.currCumulativeWork
                                    : adjIsCbs && adjCbsBd
                                      ? resolveCbsRootEffectiveAmountFromBreakdown({
                                          rootCode: idx.chapterCode,
                                          cbsNodes: getProjectCbsNodesList(),
                                          projectId: String(selectedProjectId || ''),
                                          amountMap: adjCbsBd.currCumulativeMap,
                                          selectedCodes: adj.selectedRootCodes,
                                        })
                                      : (breakdown?.currMap.get(compKey) ?? breakdown?.currMap.get(chapterCode) ?? amount);
                                  const normCbsCode = normalizeCbsCodeClean(idx.chapterCode);
                                  const voPortion =
                                    adjIsCbs && adjCbsBd
                                      ? resolveCbsRootEffectiveAmountFromBreakdown({
                                          rootCode: idx.chapterCode,
                                          cbsNodes: getProjectCbsNodesList(),
                                          projectId: String(selectedProjectId || ''),
                                          amountMap: adjCbsBd.voChapterMap,
                                          selectedCodes: adj.selectedRootCodes,
                                        })
                                      : 0;
                                  const starredPortion = snapLine
                                    ? snapLine.starredPortionAmount
                                    : adjIsCbs
                                      ? voPortion
                                      : (breakdown?.starredNetMap.get(compKey) ?? breakdown?.starredNetMap.get(chapterCode) ?? 0);
                                  const effectiveStarredBase =
                                    snapLine?.starredBaseIndex ??
                                    (idx.starredBaseIndex && idx.starredBaseIndex > 0
                                      ? idx.starredBaseIndex
                                      : adjIsCbs && adjCbsBd
                                        ? (adjCbsBd.voWeightedBaseIndexMap.get(normCbsCode) ?? adj.starredBaseIndexOverride)
                                        : adj.starredBaseIndexOverride);
                                  const effPerf = snapLine
                                    ? snapLine.effectivePerfIndex
                                    : (adj.delayType === 'UNAUTHORIZED_DELAY' && idx.capIndex && idx.capIndex > 0
                                      ? Math.min(idx.performanceIndex, idx.capIndex)
                                      : idx.performanceIndex);
                                  const adjFactor = snapLine?.adjustableFactor ?? (adjCbsCfg ? adjCbsCfg.adjustableFactor : 1);
                                  const effCoeff = adj.coefficient ?? (adjCbsCfg ? adjCbsCfg.suggestedDefaultCoeff : 0.95);
                                  const kFactor = idx.baseIndex > 0 ? (effPerf / idx.baseIndex - 1) * effCoeff * adjFactor : 0;
                                  const val = snapLine
                                    ? snapLine.adjustmentAmount
                                    : calculateChapterAdjustmentValue(
                                        amount,
                                        idx.baseIndex,
                                        idx.performanceIndex,
                                        ratio,
                                        effCoeff,
                                        adj.delayType,
                                        idx.capIndex,
                                        starredPortion,
                                        effectiveStarredBase,
                                        adjFactor
                                      );

                                  return (
                                    <tr key={`${period.id}_${idx.chapterCode}`} className="hover:bg-amber-50/30">
                                      <td className="py-2.5 px-3 text-center font-mono text-stone-400">{iIdx + 1}</td>
                                      <td className="py-2.5 px-3">
                                        <span className={`text-[10px] px-2 py-0.5 rounded-md border font-black ${discInfo.badgeColor}`}>
                                          {discInfo.title}
                                        </span>
                                      </td>
                                      <td className="py-2.5 px-3 font-black text-stone-800">
                                        فصل {chapterCode} — {idx.chapterTitle || getChapterTitle(chapterCode, disciplineKey)}
                                      </td>
                                      <td className="py-2.5 px-3 text-center font-mono text-stone-500">{Math.round(prevCum).toLocaleString('fa-IR')}</td>
                                      <td className="py-2.5 px-3 text-center font-mono text-stone-700">{Math.round(currCum).toLocaleString('fa-IR')}</td>
                                      <td className="py-2.5 px-3 text-center font-mono font-black text-stone-900">{Math.round(amount).toLocaleString('fa-IR')}</td>
                                      <td className="py-2.5 px-3 text-center font-mono text-stone-700">
                                        <div>{idx.baseIndex}</div>
                                        {effectiveStarredBase && effectiveStarredBase > 0 && Math.abs(starredPortion) > 0 && (
                                          <div className="text-[9px] text-amber-700 font-black">I₀*: {effectiveStarredBase}</div>
                                        )}
                                      </td>
                                      <td className="py-2.5 px-3 text-center font-mono text-amber-800 font-black">{idx.performanceIndex}</td>
                                      {adj.delayType === 'UNAUTHORIZED_DELAY' && (
                                        <td className="py-2.5 px-3 text-center font-mono text-rose-700 font-black">
                                          {idx.capIndex ?? idx.performanceIndex}
                                        </td>
                                      )}
                                      <td className="py-2.5 px-3 text-center font-mono">
                                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-black ${kFactor >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                                          {kFactor >= 0 ? '+' : ''}{(kFactor * 100).toFixed(2)}٪ ({kFactor.toFixed(4)})
                                        </span>
                                      </td>
                                      <td className={`py-2.5 px-3 text-left font-mono font-black ${val >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                        {val >= 0 ? '+' : ''}{Math.round(val).toLocaleString('fa-IR')}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* ========================================================================================= */}
      {/* PROFESSIONAL LIGHT-THEME MODAL WITH DYNAMIC-WIDTH TABLE & LIVE FINANCIAL COVER SHEET     */}
      {/* ========================================================================================= */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-3 sm:p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn">
          <div className="bg-white w-full max-w-7xl rounded-[2.5rem] shadow-2xl flex flex-col max-h-[95vh] border border-[#e5ded0] overflow-hidden">
            {/* LIGHT ENGINEERING MODAL HEADER */}
            <div className="px-8 py-5 border-b border-[#e5ded0] flex justify-between items-center bg-gradient-to-l from-[#faf8f4] via-white to-[#f5efe6] text-stone-900">
              <div className="flex items-center gap-4 text-right">
                <div className="w-13 h-13 bg-amber-600 text-white rounded-2xl flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
                  <Calculator size={26} />
                </div>
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-lg font-black text-stone-900">
                      {editingId
                        ? (isEditingLocked ? 'مشاهده صورت‌وضعیت تعدیل (قفل‌شده / فقط‌خواندنی)' : 'ویرایش صورت‌وضعیت تعدیل آحاد بها')
                        : 'ثبت و محاسبه صورت‌وضعیت تعدیل جدید (بخشنامه ۱۷۳۰۷۳/۱۰۱)'}
                    </h3>
                    <span className="text-[11px] font-black bg-amber-50 text-amber-800 px-2.5 py-0.5 rounded-lg border border-amber-200">
                      مبنای پیمان (I₀): {formData.baseIndexPeriod || contractBaseIndexPeriod}
                    </span>
                  </div>
                  <p className="text-xs text-stone-500 font-bold mt-1">
                    پروژه: {currentProject?.title || '---'} | استخراج خودکار کارکرد فصول از صورت‌وضعیت‌های ثبت‌شده
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-2.5 text-stone-400 hover:text-stone-800 hover:bg-stone-100 rounded-xl transition-all"
              >
                <X size={24} />
              </button>
            </div>

            {/* MODAL SCROLLABLE BODY */}
            <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6 custom-scrollbar bg-[#faf8f4]/60">
              {isEditingLocked && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 flex items-center gap-3 text-xs font-black">
                  <ShieldAlert size={18} className="text-amber-700 shrink-0" />
                  <span>
                    این صورت‌وضعیت تعدیل به تایید نهایی / قفل قانونی رسیده یا در کارتابل سازمان دیگر است؛ فرم در حالت فقط‌خواندنی (Read-Only) باز شده و امکان ذخیره تغییرات وجود ندارد.
                  </span>
                </div>
              )}
              {modalValidationError && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-800 flex items-center gap-3 text-xs font-black">
                  <AlertTriangle size={18} className="text-rose-600 shrink-0" />
                  <span>{modalValidationError}</span>
                </div>
              )}
              <fieldset disabled={isEditingLocked} className="space-y-6">
              {/* SECTION 1: REFERENCE STATEMENT, ADJUSTMENT NUMBER, TYPE & DATE */}
              <div className="bg-white p-5 rounded-3xl border border-[#e5ded0] shadow-2xs grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="space-y-1.5 md:col-span-5">
                  <label className="text-[11px] font-black text-stone-600 block">
                    انتخاب صورت‌وضعیت کارکرد مرجع <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formData.statementId || ''}
                    onChange={e => handleStatementChange(e.target.value)}
                    className="w-full p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-2xl font-black text-xs text-stone-900 outline-none focus:border-amber-500 focus:bg-white transition-all"
                  >
                    <option value="">
                      {projectStatements.length === 0 ? 'هیچ صورت‌وضعیتی در این پروژه ثبت نشده است' : 'انتخاب صورت‌وضعیت کارکرد...'}
                    </option>
                    {projectStatements.map(s => {
                      const isFinal = isStatementEmployerApproved(s);
                      const projTypeUp = String(currentProject?.contractType || '').trim().toUpperCase();
                      const stmtBadge =
                        s.values || s.type === 'CBS'
                          ? projTypeUp === 'LUMP_SUM'
                            ? '(سرجمع)'
                            : projTypeUp === 'COST_PLUS'
                              ? '(مدیریت پیمان)'
                              : '(CBS)'
                          : '(فهرست‌بهایی)';
                      return (
                        <option key={s.id} value={s.id}>
                          صورت‌وضعیت شماره {s.number} {stmtBadge} — از {s.startDate || '---'} تا {s.endDate || '---'} {isFinal ? '✓ (تایید نهایی کارفرما)' : '⏳ (در گردش)'}
                        </option>
                      );
                    })}
                  </select>
                  {selectedStatement && !isStatementEmployerApproved(selectedStatement) && (
                    <p className="text-[10px] text-amber-700 font-bold flex items-center gap-1 pt-0.5">
                      <AlertTriangle size={12} />
                      این صورت‌وضعیت کارکرد هنوز به تایید نهایی کارفرما نرسیده است؛ مقادیر کارکرد به‌صورت زنده همگام می‌شوند.
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 md:col-span-3">
                  <label className="text-[11px] font-black text-stone-600 block">
                    نوع صورت‌وضعیت تعدیل (بخشنامه)
                  </label>
                  <select
                    value={formData.adjustmentType || 'FINAL'}
                    onChange={e => {
                      const newType = e.target.value as 'PROVISIONAL' | 'FINAL' | 'DIFFERENTIAL';
                      const approvedProvs = projectAdjustments.filter(
                        a =>
                          a.statementId === formData.statementId &&
                          a.adjustmentType === 'PROVISIONAL' &&
                          a.id !== editingId &&
                          !isDocumentArchived(a) &&
                          isAdjustmentRecordApproved(a)
                      );
                      const existingProv = approvedProvs[0];
                      const provVal = approvedProvs.reduce(
                        (sum, p) => sum + calculateRecordDetailedFinancials(p).netPayableAdjustment,
                        0
                      );
                      setFormData(prev => ({
                        ...prev,
                        adjustmentType: newType,
                        linkedProvisionalAdjustmentId: existingProv?.id,
                        deductedProvisionalAmount: (newType === 'FINAL' || newType === 'DIFFERENTIAL') ? (prev.deductedProvisionalAmount || provVal) : 0,
                      }));
                    }}
                    className="w-full p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-2xl font-black text-xs text-stone-900 outline-none focus:border-amber-500 focus:bg-white"
                  >
                    <option value="FINAL">تعدیل قطعی (شاخص ابلاغی سه‌ماهه)</option>
                    <option value="PROVISIONAL">تعدیل علی‌الحساب (موقت - آخرین شاخص)</option>
                    <option value="DIFFERENTIAL">مابه‌التفاوت تعدیل قطعی و علی‌الحساب</option>
                  </select>
                </div>

                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-[11px] font-black text-stone-600 block">شماره تعدیل</label>
                  <input
                    type="text"
                    value={formData.number || ''}
                    onChange={e => setFormData({ ...formData, number: e.target.value })}
                    className="w-full p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-2xl font-black font-mono text-xs text-center text-stone-900 outline-none focus:border-amber-500 focus:bg-white"
                  />
                </div>

                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-[11px] font-black text-stone-600 block">تاریخ تنظیم</label>
                  <ShamsiDatePicker
                    value={formData.date || ''}
                    onChange={val => setFormData({ ...formData, date: val })}
                    placeholder="1403/--/--"
                    inputClassName="!p-3 !bg-[#faf8f4] !border-[#e5ded0] !rounded-2xl !font-black !text-xs !text-center"
                  />
                </div>
              </div>

              {/* SECTION 2: CIRCULAR 173073/101 RULES (DELAY STATUS, COEFFICIENT, INVOICE EXCLUSION, PROVISIONAL DEDUCTION, STARRED BASE) */}
              <div className="bg-white p-5 rounded-3xl border border-[#e5ded0] shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-3">
                  <h4 className="text-xs font-black text-stone-900 flex items-center gap-2">
                    <ShieldCheck size={17} className="text-amber-600" />
                    {String(currentProject?.contractType || '').trim().toUpperCase() === 'LUMP_SUM'
                      ? 'ضوابط تعدیل قرارداد سرجمع (وضعیت مجاز زمانی، ضریب فرمول/شاخص، سقف تاخیر و کسر علی‌الحساب)'
                      : isCbsMode
                        ? 'ضوابط تعدیل قرارداد EPC/CBS (وضعیت مجاز زمانی، ضریب فرمول، سقف تاخیر و کسر علی‌الحساب)'
                        : 'ضوابط قانونی بخشنامه ۱۷۳۰۷۳/۱۰۱ (وضعیت مجاز زمانی، ضریب ۰.۹۵، اقلام فاکتوری و ستاره‌دار)'}
                  </h4>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-stone-500">دوره شاخص مبنا (I₀):</span>
                    <input
                      type="text"
                      value={formData.baseIndexPeriod || contractBaseIndexPeriod}
                      onChange={e => setFormData({ ...formData, baseIndexPeriod: e.target.value })}
                      className="px-3 py-1 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-[11px] font-black text-amber-800 outline-none focus:border-amber-500 w-44 text-center"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start">
                  {/* Delay Status */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-black text-stone-500 block">
                      وضعیت زمانی کارکرد (بند ۱-۸ بخشنامه)
                    </label>
                    <select
                      value={formData.delayType || 'ON_TIME'}
                      onChange={e => {
                        const dt = e.target.value as 'ON_TIME' | 'AUTHORIZED_DELAY' | 'UNAUTHORIZED_DELAY';
                        const activeCbsCfg = isCbsMode
                          ? resolveCbsAdjustmentConfig(currentProject, formData, { enforceContractTerms: true })
                          : null;
                        const suggestedCoeff =
                          activeCbsCfg?.mode === 'CBS_FORMULA_EPC'
                            ? Math.min(1, activeCbsCfg.suggestedDefaultCoeff)
                            : dt === 'AUTHORIZED_DELAY'
                              ? 0.975
                              : 0.95;
                        setFormData(prev => ({ ...prev, delayType: dt, coefficient: suggestedCoeff }));
                      }}
                      className="w-full p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-2xl text-xs font-black text-stone-800 outline-none focus:border-amber-500"
                    >
                      <option value="ON_TIME">در مدت اولیه پیمان (ضریب ۰.۹۵)</option>
                      <option value="AUTHORIZED_DELAY">در مدت تاخیر مجاز (ضریب ۰.۹۷۵ / ۰.۹۵)</option>
                      <option value="UNAUTHORIZED_DELAY">در مدت تاخیر غیرمجاز (اعمال شاخص سقف مجاز)</option>
                    </select>
                    {modalDelayEval.summaryText && (
                      <div
                        className={`text-[10px] font-bold px-2.5 py-1.5 rounded-xl border leading-relaxed space-y-1.5 ${
                          modalDelayEval.status === 'UNAUTHORIZED_DELAY' ||
                          (modalDelayEval.status !== 'UNKNOWN' &&
                            (formData.delayType || 'ON_TIME') !== modalDelayEval.suggestedDelayType)
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : modalDelayEval.status === 'AUTHORIZED_DELAY'
                            ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        <div>{modalDelayEval.summaryText}</div>
                        {modalDelayEval.isStraddling && !formData.isMultiPeriod && (formData.periods?.length || 0) === 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const basePeriod = formData.periods?.[0];
                              if (!basePeriod) return;
                              const totalD = Math.max(2, Number(formData.totalDays || basePeriod.days || 30));
                              const postRaw =
                                modalDelayEval.status === 'UNAUTHORIZED_DELAY'
                                  ? modalDelayEval.overrunDays
                                  : modalDelayEval.authorizedDelayDays;
                              const postDays = Math.max(1, Math.min(totalD - 1, postRaw || Math.floor(totalD / 2)));
                              const preDays = Math.max(1, totalD - postDays);
                              const boundaryDate =
                                modalDelayEval.status === 'UNAUTHORIZED_DELAY'
                                  ? modalDelayEval.extendedEndDate || 'مرز اتمام قانونی'
                                  : modalDelayEval.initialEndDate || 'مرز اتمام اولیه';
                              const postLabel =
                                modalDelayEval.status === 'UNAUTHORIZED_DELAY'
                                  ? 'بازه پس از مرز (تاخیر غیرمجاز)'
                                  : 'بازه پس از مرز (تمدید مجاز)';
                              setFormData(prev => ({
                                ...prev,
                                isMultiPeriod: true,
                                totalDays: totalD,
                                periods: [
                                  {
                                    ...basePeriod,
                                    id: `${basePeriod.id}_pre`,
                                    title: `بازه قبل از تاریخ مرز (${boundaryDate})`,
                                    days: preDays,
                                    indices: basePeriod.indices.map(ix => ({ ...ix })),
                                  },
                                  {
                                    ...basePeriod,
                                    id: `${basePeriod.id}_post`,
                                    title: postLabel,
                                    days: postDays,
                                    indices: basePeriod.indices.map(ix => ({ ...ix })),
                                  },
                                ],
                              }));
                            }}
                            className="w-full py-1.5 px-2 bg-white/90 hover:bg-stone-900 hover:text-white text-stone-800 border border-current/25 rounded-lg text-[10px] font-black transition-all"
                          >
                            تفکیک خودکار به دو بازه (قبل و بعد از تاریخ مرز)
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Coefficient (0.95 / 0.975 / 1.00) */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-black text-stone-500 block">
                      ضریب ثابت فرمول تعدیل
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.005"
                        value={formData.coefficient || ''}
                        onChange={e => setFormData({ ...formData, coefficient: Number(e.target.value) })}
                        className="w-full p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-2xl font-black font-mono text-xs text-center outline-none focus:border-amber-500"
                      />
                      {[0.95, 0.975, 1].map(cVal => (
                        <button
                          key={cVal}
                          type="button"
                          onClick={() => setFormData(prev => ({ ...prev, coefficient: cVal }))}
                          className={`px-2.5 py-2.5 rounded-xl text-[10px] font-black font-mono border shrink-0 transition-all ${
                            formData.coefficient === cVal
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-white text-stone-600 border-[#e5ded0] hover:bg-stone-50'
                          }`}
                        >
                          {cVal}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Total Days & Multi-period Switch */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-black text-stone-500 block">
                      کل روزهای دوره کارکرد و تسهیم سه‌ماهه
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={formData.totalDays || ''}
                        onChange={e => setFormData({ ...formData, totalDays: Number(e.target.value) })}
                        className="w-24 p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-2xl font-black font-mono text-xs text-center outline-none focus:border-amber-500"
                        title="کل روزهای دوره صورت‌وضعیت"
                      />
                      <button
                        type="button"
                        onClick={toggleMultiPeriod}
                        className={`flex-1 py-3 px-3 rounded-2xl text-[11px] font-black border transition-all flex items-center justify-center gap-1.5 ${
                          formData.isMultiPeriod
                            ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                            : 'bg-[#faf8f4] text-stone-600 border-[#e5ded0] hover:bg-stone-100'
                        }`}
                      >
                        <Clock size={14} />
                        <span>{formData.isMultiPeriod ? 'تسهیم چند سه‌ماهه (فعال)' : 'تک‌دوره‌ای (یک سه‌ماهه)'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Invoice Items Exclusion (Unit-Price only) */}
                  {!isCbsMode && (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-black text-stone-500 block">
                        حکم ردیف‌های فاکتوری (نرخ روز)
                      </label>
                      <label className="flex items-center gap-2.5 p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-2xl cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={formData.excludeInvoiceItems !== false}
                          onChange={e => {
                            const checked = e.target.checked;
                            setFormData(prev => ({ ...prev, excludeInvoiceItems: checked }));
                            if (formData.statementId) {
                              handleStatementChange(formData.statementId, checked);
                            }
                          }}
                          className="w-4 h-4 accent-amber-600 rounded cursor-pointer"
                        />
                        <span className="text-[11px] font-black text-stone-700">
                          کسر خودکار اقلام فاکتوری از تعدیل
                        </span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Conditional Row: Provisional Deduction & Starred Items Custom Base Index */}
                {((formData.adjustmentType === 'FINAL' || formData.adjustmentType === 'DIFFERENTIAL') ||
                  (modalLiveFinancials?.bd && (modalLiveFinancials.bd.excludedInvoiceAmount > 0 || modalLiveFinancials.bd.starredAmount > 0))) && (
                  <div className="pt-3 border-t border-stone-100 grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                    {(formData.adjustmentType === 'FINAL' || formData.adjustmentType === 'DIFFERENTIAL') && (
                      <div className="space-y-2 bg-amber-50/60 p-3 rounded-2xl border border-amber-200/80">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <span className="text-[11px] font-black text-amber-900 block">
                              کسر مبلغ تعدیل علی‌الحساب (موقت) قبلی همین صورت‌وضعیت:
                            </span>
                            <span className="text-[10px] font-bold text-amber-700">
                              مبلغ علی‌الحساب قبلی از جمع تعدیل قطعی این دوره کسر می‌گردد
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              value={formData.deductedProvisionalAmount ?? 0}
                              onChange={e => setFormData({ ...formData, deductedProvisionalAmount: Number(e.target.value) })}
                              className="w-36 p-2 bg-white border border-amber-300 rounded-xl font-black font-mono text-xs text-center text-amber-900 outline-none focus:border-amber-600"
                            />
                            <span className="text-[10px] font-bold text-amber-800">ریال</span>
                          </div>
                        </div>
                        {modalLiveFinancials &&
                          Math.abs(
                            (Number(formData.deductedProvisionalAmount) || 0) -
                              modalLiveFinancials.expectedApprovedProvisionalSum
                          ) > 10 &&
                          (modalLiveFinancials.expectedApprovedProvisionalSum > 0 ||
                            (Number(formData.deductedProvisionalAmount) || 0) > 0) && (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-amber-200/70 text-[10px] font-black">
                              <span className="text-rose-700 flex items-center gap-1.5">
                                <AlertTriangle size={13} className="shrink-0" />
                                مغایرت با جمع علی‌الحساب مصوب همین صورت‌وضعیت (
                                <span className="font-mono">
                                  {modalLiveFinancials.expectedApprovedProvisionalSum.toLocaleString('fa-IR')}
                                </span>{' '}
                                ریال)
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setFormData(prev => ({
                                    ...prev,
                                    deductedProvisionalAmount: modalLiveFinancials.expectedApprovedProvisionalSum,
                                  }))
                                }
                                className="px-2.5 py-1 bg-amber-600 text-white rounded-lg hover:bg-stone-900 transition-all"
                              >
                                همگام‌سازی با علی‌الحساب مصوب
                              </button>
                            </div>
                          )}
                      </div>
                    )}

                    {modalLiveFinancials?.bd && (modalLiveFinancials.bd.excludedInvoiceAmount > 0 || modalLiveFinancials.bd.starredAmount > 0) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#faf8f4] p-3 rounded-2xl border border-[#e5ded0]">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                          {modalLiveFinancials.bd.excludedInvoiceAmount > 0 && (
                            <span className="bg-purple-50 text-purple-800 px-2.5 py-1 rounded-xl border border-purple-200">
                              🧾 اقلام فاکتوری دوره: <strong className="font-mono">{Math.round(modalLiveFinancials.bd.excludedInvoiceAmount).toLocaleString('fa-IR')}</strong> ریال ({formData.excludeInvoiceItems !== false ? 'حذف‌شده' : 'لحاظ‌شده'})
                            </span>
                          )}
                          {modalLiveFinancials.bd.starredAmount > 0 && (
                            <span className="bg-amber-50 text-amber-900 px-2.5 py-1 rounded-xl border border-amber-200">
                              ⭐ اقلام ستاره‌دار دوره: <strong className="font-mono">{Math.round(modalLiveFinancials.bd.starredAmount).toLocaleString('fa-IR')}</strong> ریال
                            </span>
                          )}
                        </div>
                        {modalLiveFinancials.bd.starredAmount > 0 && (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-black text-stone-600">شاخص مبنای اختصاصی ستاره‌دار (I₀*):</span>
                            <input
                              type="number"
                              step="0.1"
                              placeholder="همسان با پیمان"
                              value={formData.starredBaseIndexOverride || ''}
                              onChange={e => setFormData({ ...formData, starredBaseIndexOverride: e.target.value ? Number(e.target.value) : undefined })}
                              className="w-24 p-1.5 bg-white border border-[#e5ded0] rounded-xl font-black font-mono text-xs text-center outline-none focus:border-amber-500"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* CBS Regime, EPC Formula, FX Exclusion & Hierarchical Tree Selection - ONLY for CBS / WBS contracts */}
              {isCbsMode && formData.statementId && (
                <CbsAdjustmentPanel
                  cbsCfg={resolveCbsAdjustmentConfig(currentProject, formData, { enforceContractTerms: true })}
                  cbsBd={getCbsPeriodBreakdown(formData.statementId!, formData)}
                  tree={getProjectCbsTree()}
                  selectedRootCodes={formData.selectedRootCodes || []}
                  expandedRoots={expandedRoots}
                  getAllChildCodes={getAllChildCodes as any}
                  onToggleExpandRoot={toggleExpandRoot}
                  onToggleRootTreeNode={toggleRootTreeNode as any}
                  onToggleSubTreeNode={toggleSubTreeNode as any}
                  onSelectAllRootCodes={selectAllRootCodes}
                  onDeselectAllRootCodes={deselectAllRootCodes}
                  onSelectAllSubNodesOfRoot={selectAllSubNodesOfRoot as any}
                  onDeselectAllSubNodesOfRoot={deselectAllSubNodesOfRoot as any}
                  onUpdateFormulaParam={patch =>
                    setFormData(prev => ({
                      ...prev,
                      cbsFormulaParams: {
                        ...(prev.cbsFormulaParams || {}),
                        ...patch,
                      },
                    }))
                  }
                />
              )}

              {/* SECTION 3: CHAPTER INDICES WORKSHEET TABLE WITH DYNAMIC COLUMN SIZING ("در یک نگاه") */}
              {formData.statementId && (
                <div className="space-y-5">
                  {/* Toolbar: Excel Export/Import + Bulk Index Setter + Discipline Tabs */}
                  <div className="bg-white p-4 rounded-3xl border border-[#e5ded0] shadow-2xs flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h4 className="font-black text-xs text-stone-900 flex items-center gap-2 ml-2">
                        <Sigma size={18} className="text-amber-600" />
                        جدول مهندسی محاسبه شاخص‌ها و تعدیل فصول (در یک نگاه)
                      </h4>

                      {/* Discipline Filter Pills */}
                      {(() => {
                        const firstPeriod = formData.periods?.[0];
                        if (!firstPeriod || !firstPeriod.indices) return null;
                        const availableDiscs = new Set<string>();
                        firstPeriod.indices.forEach(idx => {
                          const { disciplineKey } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
                          if (disciplineKey) availableDiscs.add(disciplineKey);
                        });
                        if (availableDiscs.size <= 1) return null;

                        return (
                          <div className="flex items-center gap-1.5 bg-[#faf8f4] p-1 rounded-xl border border-[#e5ded0]">
                            <button
                              type="button"
                              onClick={() => setActiveDisciplineFilter('ALL')}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition-all ${
                                activeDisciplineFilter === 'ALL'
                                  ? 'bg-stone-900 text-white'
                                  : 'text-stone-600 hover:text-stone-900'
                              }`}
                            >
                              همه رشته‌ها ({firstPeriod.indices.length})
                            </button>
                            {Array.from(availableDiscs).map(discKey => {
                              const discInfo = KNOWN_DISCIPLINES.find(d => d.key === discKey) || { key: discKey, title: discKey };
                              const count = firstPeriod.indices.filter(i => parseCompositeChapterKey(i.chapterCode, i.discipline).disciplineKey === discKey).length;
                              return (
                                <button
                                  key={discKey}
                                  type="button"
                                  onClick={() => setActiveDisciplineFilter(discKey)}
                                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition-all ${
                                    activeDisciplineFilter === discKey
                                      ? 'bg-amber-600 text-white'
                                      : 'text-stone-600 hover:text-stone-900'
                                  }`}
                                >
                                  {discInfo.title} ({count})
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Quick Bulk Index Bar & Excel Actions */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyIndicesFromPreviousAdjustment}
                        disabled={!projectAdjustments.some(a => a.id !== editingId && !isDocumentArchived(a) && (a.periods?.length || 0) > 0)}
                        className="flex items-center gap-1.5 bg-amber-50 text-amber-900 hover:bg-amber-600 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed border border-amber-200 px-3 py-1.5 rounded-xl text-[11px] font-black transition-all"
                        title="کپی شاخص‌های مبنا، دوره، سقف و ستاره‌دار از آخرین تعدیل ثبت‌شده پروژه"
                      >
                        <Copy size={13} />
                        <span>کپی از تعدیل قبلی</span>
                      </button>

                      {formData.isMultiPeriod && (formData.periods?.length || 0) > 1 && (
                        <button
                          type="button"
                          onClick={handleSyncBaseIndicesAcrossPeriods}
                          className="flex items-center gap-1.5 bg-sky-50 text-sky-900 hover:bg-sky-600 hover:text-white border border-sky-200 px-3 py-1.5 rounded-xl text-[11px] font-black transition-all"
                          title="کپی شاخص مبنای سه‌ماهه اول (I₀ و I₀*) به تمام سه‌ماهه‌های دیگر"
                        >
                          <RefreshCw size={13} />
                          <span>همسان‌سازی I₀ بین سه‌ماهه‌ها</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleExportExcelTemplate}
                        className="flex items-center gap-1.5 bg-emerald-50 text-emerald-800 hover:bg-emerald-600 hover:text-white border border-emerald-200 px-3 py-1.5 rounded-xl text-[11px] font-black transition-all"
                      >
                        <Download size={13} />
                        <span>قالب اکسل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExcelError(null);
                          setExcelPreviewRows([]);
                          setExcelSuccessMsg(null);
                          setExcelTargetPeriodId('ALL');
                          setIsExcelModalOpen(true);
                        }}
                        className="flex items-center gap-1.5 bg-indigo-50 text-indigo-800 hover:bg-indigo-600 hover:text-white border border-indigo-200 px-3 py-1.5 rounded-xl text-[11px] font-black transition-all"
                      >
                        <FileSpreadsheet size={13} />
                        <span>ورود از اکسل</span>
                      </button>

                      <div className="h-4 w-px bg-stone-200 mx-1" />

                      <span className="text-[10px] font-black text-stone-500">اعمال سریع:</span>
                      <input
                        type="number"
                        step="0.1"
                        placeholder="شاخص مبنا I₀"
                        value={bulkBaseIndex}
                        onChange={e => setBulkBaseIndex(e.target.value)}
                        className="w-22 px-2 py-1.5 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-[11px] font-black font-mono text-center outline-none focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={() => applyBulkIndex('baseIndex', bulkBaseIndex)}
                        className="px-2.5 py-1.5 bg-stone-800 text-white rounded-xl text-[10px] font-black hover:bg-amber-600 transition-all"
                      >
                        ثبت I₀
                      </button>

                      <input
                        type="number"
                        step="0.1"
                        placeholder="شاخص دوره I"
                        value={bulkPerfIndex}
                        onChange={e => setBulkPerfIndex(e.target.value)}
                        className="w-22 px-2 py-1.5 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-[11px] font-black font-mono text-center outline-none focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={() => applyBulkIndex('performanceIndex', bulkPerfIndex)}
                        className="px-2.5 py-1.5 bg-amber-600 text-white rounded-xl text-[10px] font-black hover:bg-stone-900 transition-all"
                      >
                        ثبت I
                      </button>

                      {Math.abs(modalLiveFinancials?.bd?.starredAmount || 0) > 0 && (
                        <>
                          <input
                            type="number"
                            step="0.1"
                            placeholder="مبنا ستاره‌دار I₀*"
                            value={bulkStarredBaseIndex}
                            onChange={e => setBulkStarredBaseIndex(e.target.value)}
                            className="w-24 px-2 py-1.5 bg-amber-50/70 border border-amber-300 rounded-xl text-[11px] font-black font-mono text-center outline-none focus:border-amber-600"
                          />
                          <button
                            type="button"
                            onClick={() => applyBulkIndex('starredBaseIndex', bulkStarredBaseIndex)}
                            className="px-2.5 py-1.5 bg-amber-700 text-white rounded-xl text-[10px] font-black hover:bg-stone-900 transition-all"
                          >
                            ثبت I₀*
                          </button>
                        </>
                      )}

                      {formData.delayType === 'UNAUTHORIZED_DELAY' && (
                        <>
                          <input
                            type="number"
                            step="0.1"
                            placeholder="شاخص سقف I_cap"
                            value={bulkCapIndex}
                            onChange={e => setBulkCapIndex(e.target.value)}
                            className="w-24 px-2 py-1.5 bg-rose-50/60 border border-rose-200 rounded-xl text-[11px] font-black font-mono text-center outline-none focus:border-rose-500"
                          />
                          <button
                            type="button"
                            onClick={() => applyBulkIndex('capIndex', bulkCapIndex)}
                            className="px-2.5 py-1.5 bg-rose-600 text-white rounded-xl text-[10px] font-black hover:bg-rose-800 transition-all"
                          >
                            ثبت سقف
                          </button>
                        </>
                      )}

                      {formData.isMultiPeriod && (
                        <button
                          type="button"
                          onClick={addPeriod}
                          className="flex items-center gap-1 bg-stone-900 text-white px-3 py-1.5 rounded-xl text-[10px] font-black hover:bg-black transition-all"
                        >
                          <PlusCircle size={13} /> افزودن سه‌ماهه
                        </button>
                      )}
                    </div>
                  </div>

                  {smartIndexNotice && (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-2.5 rounded-2xl text-xs font-black flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                        {smartIndexNotice}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSmartIndexNotice(null)}
                        className="text-emerald-700 hover:text-emerald-950 p-0.5"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  {/* Multi-Period Days Validation Banner */}
                  {formData.isMultiPeriod && (() => {
                    const sumDays = (formData.periods || []).reduce((acc, p) => acc + (Number(p.days) || 0), 0);
                    const totalD = Number(formData.totalDays || 0);
                    if (sumDays !== totalD) {
                      return (
                        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 text-xs font-black text-rose-800 flex items-center justify-between">
                          <span className="flex items-center gap-2">
                            <AlertTriangle size={16} className="text-rose-600" />
                            توجه: جمع روزهای سه‌ماهه‌ها ({sumDays.toLocaleString('fa-IR')} روز) با کل روزهای دوره صورت‌وضعیت ({totalD.toLocaleString('fa-IR')} روز) برابر نیست!
                          </span>
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, totalDays: sumDays }))}
                            className="px-3 py-1 bg-rose-600 text-white rounded-xl text-[10px] font-black hover:bg-rose-700"
                          >
                            اصلاح کل روزها به {sumDays.toLocaleString('fa-IR')} روز
                          </button>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  {/* PERIOD TABLES */}
                  <div className="space-y-6">
                    {formData.periods?.map((period, pIdx) => {
                      const breakdown = !isCbsMode && formData.statementId
                        ? getStatementChapterBreakdown(formData.statementId, formData.excludeInvoiceItems !== false)
                        : null;
                      const modalCbsBd = isCbsMode && formData.statementId
                        ? getCbsPeriodBreakdown(formData.statementId, formData)
                        : null;
                      const ratio = period.days / (formData.totalDays || 1);
                      const modalCbsCfg = isCbsMode
                        ? resolveCbsAdjustmentConfig(currentProject, formData, { enforceContractTerms: true })
                        : null;
                      const modalAdjustableFactor = modalCbsCfg ? modalCbsCfg.adjustableFactor : 1;
                      const coeff = formData.coefficient ?? (modalCbsCfg ? modalCbsCfg.suggestedDefaultCoeff : 0.95);

                      const visibleIndices = period.indices.filter(idx => {
                        if (activeDisciplineFilter === 'ALL') return true;
                        const { disciplineKey } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
                        return disciplineKey === activeDisciplineFilter;
                      });

                      // Period totals for sticky footer
                      let sumPrevCum = 0;
                      let sumCurrCum = 0;
                      let sumNetPeriod = 0;
                      let sumQuarterShare = 0;
                      let sumAdjVal = 0;
                      let sumWeightedBase = 0;
                      let sumWeightedPerf = 0;

                      visibleIndices.forEach(idx => {
                        const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
                        const compKey = makeCompositeChapterKey(disciplineKey, chapterCode);
                        const amount = getRootEffectiveAmount(idx.chapterCode, formData.statementId!, formData.selectedRootCodes, disciplineKey, formData.excludeInvoiceItems !== false, formData);
                        const prevCum =
                          isCbsMode && modalCbsBd
                            ? resolveCbsRootEffectiveAmountFromBreakdown({
                                rootCode: idx.chapterCode,
                                cbsNodes: getProjectCbsNodesList(),
                                projectId: String(selectedProjectId || ''),
                                amountMap: modalCbsBd.prevCumulativeMap,
                                selectedCodes: formData.selectedRootCodes,
                              })
                            : (breakdown?.prevMap.get(compKey) ?? breakdown?.prevMap.get(chapterCode) ?? 0);
                        const currCum =
                          isCbsMode && modalCbsBd
                            ? resolveCbsRootEffectiveAmountFromBreakdown({
                                rootCode: idx.chapterCode,
                                cbsNodes: getProjectCbsNodesList(),
                                projectId: String(selectedProjectId || ''),
                                amountMap: modalCbsBd.currCumulativeMap,
                                selectedCodes: formData.selectedRootCodes,
                              })
                            : (breakdown?.currMap.get(compKey) ?? breakdown?.currMap.get(chapterCode) ?? amount);
                        const normCbsCode = normalizeCbsCodeClean(idx.chapterCode);
                        const voPortion =
                          isCbsMode && modalCbsBd
                            ? resolveCbsRootEffectiveAmountFromBreakdown({
                                rootCode: idx.chapterCode,
                                cbsNodes: getProjectCbsNodesList(),
                                projectId: String(selectedProjectId || ''),
                                amountMap: modalCbsBd.voChapterMap,
                                selectedCodes: formData.selectedRootCodes,
                              })
                            : 0;
                        const starredPortion = isCbsMode
                          ? voPortion
                          : (breakdown?.starredNetMap.get(compKey) ?? breakdown?.starredNetMap.get(chapterCode) ?? 0);
                        const effectiveStarredBase =
                          idx.starredBaseIndex && idx.starredBaseIndex > 0
                            ? idx.starredBaseIndex
                            : isCbsMode && modalCbsBd
                              ? (modalCbsBd.voWeightedBaseIndexMap.get(normCbsCode) ?? formData.starredBaseIndexOverride)
                              : formData.starredBaseIndexOverride;
                        const adjVal = calculateChapterAdjustmentValue(
                          amount,
                          idx.baseIndex,
                          idx.performanceIndex,
                          ratio,
                          coeff,
                          formData.delayType,
                          idx.capIndex,
                          starredPortion,
                          effectiveStarredBase,
                          modalAdjustableFactor
                        );
                        sumPrevCum += prevCum;
                        sumCurrCum += currCum;
                        sumNetPeriod += amount;
                        sumQuarterShare += amount * ratio;
                        sumAdjVal += adjVal;
                        sumWeightedBase += amount * (idx.baseIndex || 0);
                        const effP = formData.delayType === 'UNAUTHORIZED_DELAY' && idx.capIndex && idx.capIndex > 0
                          ? Math.min(idx.performanceIndex, idx.capIndex)
                          : idx.performanceIndex;
                        sumWeightedPerf += amount * (effP || 0);
                      });

                      const avgBaseIdx = sumNetPeriod > 0 ? sumWeightedBase / sumNetPeriod : 100;
                      const avgPerfIdx = sumNetPeriod > 0 ? sumWeightedPerf / sumNetPeriod : 100;
                      const avgPeriodK = sumQuarterShare > 0 ? sumAdjVal / sumQuarterShare : 0;

                      return (
                        <div
                          key={period.id}
                          className="bg-white rounded-3xl border border-[#e5ded0] shadow-xs overflow-hidden"
                        >
                          {/* Period Sub-header */}
                          <div className="px-5 py-3.5 bg-gradient-to-l from-[#faf8f4] to-white border-b border-[#e5ded0] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                            <div className="flex items-center gap-3 flex-1">
                              <div className="w-8 h-8 bg-amber-600 text-white rounded-xl flex items-center justify-center font-black font-mono text-xs shrink-0">
                                {pIdx + 1}
                              </div>
                              <input
                                value={period.title}
                                onChange={e => updatePeriodField(period.id, 'title', e.target.value)}
                                className="text-sm font-black text-stone-900 bg-white border border-[#e5ded0] focus:border-amber-500 rounded-xl px-3 py-1.5 outline-none w-full max-w-xs"
                                placeholder="نام دوره شاخص (مثلاً سه‌ماهه اول ۱۴۰۳)"
                              />
                            </div>
                            <div className="flex items-center gap-3 self-end sm:self-auto">
                              <div className="flex items-center gap-2 bg-[#faf8f4] px-3 py-1.5 rounded-xl border border-[#e5ded0]">
                                <span className="text-[11px] font-black text-stone-500">روزهای این سه‌ماهه:</span>
                                <div className="inline-grid items-center justify-items-center">
                                  <span className="col-start-1 row-start-1 invisible whitespace-pre px-2 py-0.5 text-xs font-black font-mono pointer-events-none">
                                    {String(period.days ?? '') || '30'}
                                  </span>
                                  <input
                                    type="number"
                                    size={1}
                                    value={period.days}
                                    onChange={e => updatePeriodField(period.id, 'days', Number(e.target.value))}
                                    className="col-start-1 row-start-1 w-full min-w-0 px-1.5 py-0.5 bg-white border border-[#e5ded0] rounded-lg text-center font-black font-mono text-xs outline-none focus:border-amber-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                  />
                                </div>
                                <span className="text-[11px] font-bold text-stone-500">
                                  از {formData.totalDays} روز (<strong className="text-amber-800 font-mono">{(ratio * 100).toFixed(1)}٪</strong>)
                                </span>
                              </div>
                              {formData.isMultiPeriod && (formData.periods?.length || 0) > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removePeriod(period.id)}
                                  className="p-2 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"
                                  title="حذف این دوره"
                                >
                                  <Trash2 size={16} />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* SINGLE-GLANCE DYNAMIC-WIDTH ENGINEERING TABLE */}
                          <div className="overflow-x-auto">
                            <table className="w-full text-right border-collapse">
                              <thead className="bg-[#faf8f4] text-stone-600 font-black text-[11px] border-b border-[#e5ded0]">
                                <tr>
                                  <th className="py-2.5 px-2 text-center w-9 border-l border-[#e5ded0]/60">#</th>
                                  {!isCbsMode && (
                                    <th className="py-2.5 px-2.5 text-center border-l border-[#e5ded0]/60 whitespace-nowrap">رشته / دفترچه</th>
                                  )}
                                  <th className="py-2.5 px-3 border-l border-[#e5ded0]/60 min-w-[140px]">
                                    {isCbsMode
                                      ? (String(currentProject?.contractType || '').toUpperCase() === 'LUMP_SUM'
                                          ? 'کد و عنوان مرحله سرجمع'
                                          : 'کد و عنوان ریشه CBS')
                                      : 'کد و شرح فصل فهرست‌بها'}
                                  </th>
                                  {!isCbsMode && (
                                    <>
                                      <th className="py-2.5 px-2.5 text-center border-l border-[#e5ded0]/60 whitespace-nowrap">
                                        <div>کارکرد تجمعی قبلی</div>
                                        <div className="text-[9px] text-stone-400 font-normal">(Mₙ₋₁ - ریال)</div>
                                      </th>
                                      <th className="py-2.5 px-2.5 text-center border-l border-[#e5ded0]/60 whitespace-nowrap">
                                        <div>کارکرد تجمعی فعلی</div>
                                        <div className="text-[9px] text-stone-400 font-normal">(Mₙ - ریال)</div>
                                      </th>
                                    </>
                                  )}
                                  <th className="py-2.5 px-2.5 text-center border-l border-[#e5ded0]/60 bg-amber-50/40 whitespace-nowrap">
                                    <div>
                                      {isCbsMode
                                        ? (String(currentProject?.contractType || '').toUpperCase() === 'LUMP_SUM'
                                            ? 'کارکرد مرحله در دوره'
                                            : 'کارکرد ریشه در دوره')
                                        : 'خالص کارکرد دوره'}
                                    </div>
                                    <div className="text-[9px] text-amber-700 font-normal">
                                      {formData.isMultiPeriod ? `(ΔM و سهم ${(ratio * 100).toFixed(0)}٪ سه‌ماهه)` : '(ΔM = Mₙ - Mₙ₋₁)'}
                                    </div>
                                  </th>
                                  <th className="py-2.5 px-2 text-center border-l border-[#e5ded0]/60 whitespace-nowrap">
                                    <div>شاخص مبنا</div>
                                    <div className="text-[9px] text-stone-400 font-mono">(I₀)</div>
                                  </th>
                                  <th className="py-2.5 px-2 text-center border-l border-[#e5ded0]/60 whitespace-nowrap">
                                    <div>شاخص دوره کارکرد</div>
                                    <div className="text-[9px] text-amber-700 font-mono">(I)</div>
                                  </th>
                                  {formData.delayType === 'UNAUTHORIZED_DELAY' && (
                                    <th className="py-2.5 px-2 text-center border-l border-[#e5ded0]/60 bg-rose-50/50 whitespace-nowrap">
                                      <div className="text-rose-800">شاخص سقف مجاز</div>
                                      <div className="text-[9px] text-rose-600 font-mono">(I_cap - بند ۱-۸)</div>
                                    </th>
                                  )}
                                  <th className="py-2.5 px-2.5 text-center border-l border-[#e5ded0]/60 whitespace-nowrap">
                                    <div>ضریب تعدیل فصل</div>
                                    <div className="text-[9px] text-stone-400 font-mono">(K_f و % رشد)</div>
                                  </th>
                                  <th className="py-2.5 px-3 text-left bg-emerald-50/30 whitespace-nowrap">
                                    <div>مبلغ تعدیل فصل</div>
                                    <div className="text-[9px] text-emerald-700 font-normal">(ریال)</div>
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-stone-200/70 text-xs font-bold">
                                {visibleIndices.map((idx, rowIdx) => {
                                  const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
                                  const compKey = makeCompositeChapterKey(disciplineKey, chapterCode);
                                  const discInfo = KNOWN_DISCIPLINES.find(d => d.key === disciplineKey) || KNOWN_DISCIPLINES[0];

                                  const amount = getRootEffectiveAmount(
                                    idx.chapterCode,
                                    formData.statementId!,
                                    formData.selectedRootCodes,
                                    disciplineKey,
                                    formData.excludeInvoiceItems !== false,
                                    formData
                                  );
                                  const prevCumAmount =
                                    isCbsMode && modalCbsBd
                                      ? resolveCbsRootEffectiveAmountFromBreakdown({
                                          rootCode: idx.chapterCode,
                                          cbsNodes: getProjectCbsNodesList(),
                                          projectId: String(selectedProjectId || ''),
                                          amountMap: modalCbsBd.prevCumulativeMap,
                                          selectedCodes: formData.selectedRootCodes,
                                        })
                                      : (breakdown?.prevMap.get(compKey) ?? breakdown?.prevMap.get(chapterCode) ?? 0);
                                  const currCumAmount =
                                    isCbsMode && modalCbsBd
                                      ? resolveCbsRootEffectiveAmountFromBreakdown({
                                          rootCode: idx.chapterCode,
                                          cbsNodes: getProjectCbsNodesList(),
                                          projectId: String(selectedProjectId || ''),
                                          amountMap: modalCbsBd.currCumulativeMap,
                                          selectedCodes: formData.selectedRootCodes,
                                        })
                                      : (breakdown?.currMap.get(compKey) ?? breakdown?.currMap.get(chapterCode) ?? amount);
                                  const normCbsCode = normalizeCbsCodeClean(idx.chapterCode);
                                  const voPortion =
                                    isCbsMode && modalCbsBd
                                      ? resolveCbsRootEffectiveAmountFromBreakdown({
                                          rootCode: idx.chapterCode,
                                          cbsNodes: getProjectCbsNodesList(),
                                          projectId: String(selectedProjectId || ''),
                                          amountMap: modalCbsBd.voChapterMap,
                                          selectedCodes: formData.selectedRootCodes,
                                        })
                                      : 0;
                                  const starredPortion = isCbsMode
                                    ? voPortion
                                    : (breakdown?.starredNetMap.get(compKey) ?? breakdown?.starredNetMap.get(chapterCode) ?? 0);

                                  const effectivePerfIdx =
                                    formData.delayType === 'UNAUTHORIZED_DELAY' && idx.capIndex && idx.capIndex > 0
                                      ? Math.min(idx.performanceIndex, idx.capIndex)
                                      : idx.performanceIndex;
                                  const isCapEnforced =
                                    formData.delayType === 'UNAUTHORIZED_DELAY' &&
                                    idx.capIndex !== undefined &&
                                    idx.capIndex > 0 &&
                                    idx.performanceIndex > idx.capIndex;

                                  const effectiveStarredBase =
                                    idx.starredBaseIndex && idx.starredBaseIndex > 0
                                      ? idx.starredBaseIndex
                                      : isCbsMode && modalCbsBd
                                        ? (modalCbsBd.voWeightedBaseIndexMap.get(normCbsCode) ?? formData.starredBaseIndexOverride)
                                        : formData.starredBaseIndexOverride;
                                  const adjFactor = idx.baseIndex > 0 ? (effectivePerfIdx / idx.baseIndex - 1) * coeff * modalAdjustableFactor : 0;
                                  const adjVal = calculateChapterAdjustmentValue(
                                    amount,
                                    idx.baseIndex,
                                    idx.performanceIndex,
                                    ratio,
                                    coeff,
                                    formData.delayType,
                                    idx.capIndex,
                                    starredPortion,
                                    effectiveStarredBase,
                                    modalAdjustableFactor
                                  );

                                  return (
                                    <tr
                                      key={`${period.id}_${idx.chapterCode}`}
                                      className="hover:bg-amber-50/30 transition-colors"
                                    >
                                      {/* 1. Row # */}
                                      <td className="py-2 px-2 text-center font-mono text-[11px] text-stone-400 border-l border-stone-100">
                                        {rowIdx + 1}
                                      </td>

                                      {/* 2. Discipline Badge */}
                                      {!isCbsMode && (
                                        <td className="py-2 px-2.5 text-center border-l border-stone-100 whitespace-nowrap">
                                          <span className={`text-[10px] px-2 py-0.5 rounded-md font-black border ${discInfo.badgeColor}`}>
                                            {discInfo.title}
                                          </span>
                                        </td>
                                      )}

                                      {/* 3. Chapter Code & Title */}
                                      <td className="py-2 px-3 border-l border-stone-100">
                                        <div className="flex items-center gap-1.5">
                                          <span className="font-mono font-black text-[11px] bg-stone-100 text-stone-800 px-1.5 py-0.5 rounded border border-stone-200 shrink-0">
                                            {isCbsMode ? `ریشه ${chapterCode}` : `فصل ${chapterCode}`}
                                          </span>
                                          <span className="font-black text-stone-800 text-xs truncate" title={idx.chapterTitle || getChapterTitle(chapterCode, disciplineKey)}>
                                            {idx.chapterTitle || getChapterTitle(chapterCode, disciplineKey)}
                                          </span>
                                        </div>
                                        {Math.abs(starredPortion) > 0 && (
                                          <div className="flex flex-wrap items-center gap-2 mt-1">
                                            <span className="text-[9px] text-amber-700 font-bold">
                                              شامل {Math.round(starredPortion).toLocaleString('fa-IR')} ریال {isCbsMode ? 'بسته جدید VO' : 'ردیف ستاره‌دار'}
                                            </span>
                                            <label className="inline-flex items-center gap-1 text-[9px] font-black text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-1.5 py-0.5">
                                              <span>I₀*:</span>
                                              <input
                                                type="number"
                                                step="0.1"
                                                placeholder={formData.starredBaseIndexOverride ? String(formData.starredBaseIndexOverride) : 'مبنا'}
                                                value={idx.starredBaseIndex ?? ''}
                                                onChange={e =>
                                                  updateIndexField(
                                                    period.id,
                                                    idx.chapterCode,
                                                    'starredBaseIndex',
                                                    e.target.value ? Number(e.target.value) : undefined
                                                  )
                                                }
                                                className="w-16 bg-white border border-amber-300 rounded px-1 py-0.5 text-center font-mono text-[10px] font-black text-amber-950 outline-none focus:border-amber-600 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                title={
                                                  isCbsMode
                                                    ? 'شاخص مبنای اختصاصی بسته جدید دستور تغییر (I₀*)'
                                                    : 'شاخص مبنای اختصاصی اقلام ستاره‌دار همین فصل (I₀*)'
                                                }
                                              />
                                            </label>
                                          </div>
                                        )}
                                      </td>

                                      {/* 4 & 5. Previous & Current Cumulative Work */}
                                      {!isCbsMode && (
                                        <>
                                          <td className="py-2 px-2.5 text-center font-mono text-[11px] text-stone-500 border-l border-stone-100 whitespace-nowrap">
                                            {Math.round(prevCumAmount).toLocaleString('fa-IR')}
                                          </td>
                                          <td className="py-2 px-2.5 text-center font-mono text-[11px] text-stone-700 border-l border-stone-100 whitespace-nowrap">
                                            {Math.round(currCumAmount).toLocaleString('fa-IR')}
                                          </td>
                                        </>
                                      )}

                                      {/* 6. Net Period Work (ΔM) */}
                                      <td className="py-2 px-2.5 text-center font-mono border-l border-stone-100 bg-amber-50/20 whitespace-nowrap">
                                        <div className="font-black text-stone-900 text-xs">
                                          {Math.round(amount).toLocaleString('fa-IR')}
                                        </div>
                                        {formData.isMultiPeriod && (
                                          <div className="text-[9px] text-amber-800 font-bold">
                                            سهم سه‌ماهه: {Math.round(amount * ratio).toLocaleString('fa-IR')}
                                          </div>
                                        )}
                                      </td>

                                      {/* 7. Base Index (I₀) - Dynamic Width Auto-Sizer Input */}
                                      <td className="py-2 px-2 text-center border-l border-stone-100">
                                        <div className="inline-grid items-center justify-items-center min-w-[64px]">
                                          <span className="col-start-1 row-start-1 invisible whitespace-pre px-2.5 py-1.5 text-xs font-black font-mono pointer-events-none">
                                            {String(idx.baseIndex ?? '') || '100'}
                                          </span>
                                          <input
                                            type="number"
                                            step="0.1"
                                            size={1}
                                            value={idx.baseIndex}
                                            onChange={e => updateIndexField(period.id, idx.chapterCode, 'baseIndex', Number(e.target.value))}
                                            className="col-start-1 row-start-1 w-full min-w-0 px-2 py-1.5 bg-[#faf8f4] focus:bg-white border border-[#e5ded0] rounded-xl text-center font-black font-mono text-xs text-stone-800 outline-none focus:border-amber-500 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                          />
                                        </div>
                                      </td>

                                      {/* 8. Performance Index (I) - Dynamic Width Auto-Sizer Input */}
                                      <td className="py-2 px-2 text-center border-l border-stone-100">
                                        <div className="inline-grid items-center justify-items-center min-w-[64px]">
                                          <span className="col-start-1 row-start-1 invisible whitespace-pre px-2.5 py-1.5 text-xs font-black font-mono pointer-events-none">
                                            {String(idx.performanceIndex ?? '') || '100'}
                                          </span>
                                          <input
                                            type="number"
                                            step="0.1"
                                            size={1}
                                            value={idx.performanceIndex}
                                            onChange={e => updateIndexField(period.id, idx.chapterCode, 'performanceIndex', Number(e.target.value))}
                                            className="col-start-1 row-start-1 w-full min-w-0 px-2 py-1.5 bg-amber-50/50 focus:bg-white border border-amber-300 rounded-xl text-center font-black font-mono text-xs text-amber-950 outline-none focus:border-amber-600 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                          />
                                        </div>
                                      </td>

                                      {/* 9. Cap Index (I_cap) in Unauthorized Delay mode - Dynamic Width Auto-Sizer Input */}
                                      {formData.delayType === 'UNAUTHORIZED_DELAY' && (
                                        <td className="py-2 px-2 text-center border-l border-stone-100 bg-rose-50/20">
                                          <div className="inline-grid items-center justify-items-center min-w-[64px]">
                                            <span className="col-start-1 row-start-1 invisible whitespace-pre px-2.5 py-1.5 text-xs font-black font-mono pointer-events-none">
                                              {String(idx.capIndex ?? idx.performanceIndex ?? '') || '100'}
                                            </span>
                                            <input
                                              type="number"
                                              step="0.1"
                                              size={1}
                                              value={idx.capIndex ?? idx.performanceIndex}
                                              onChange={e => updateIndexField(period.id, idx.chapterCode, 'capIndex', Number(e.target.value))}
                                              className="col-start-1 row-start-1 w-full min-w-0 px-2 py-1.5 bg-white border border-rose-300 rounded-xl text-center font-black font-mono text-xs text-rose-900 outline-none focus:border-rose-600 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                            />
                                          </div>
                                          {isCapEnforced && (
                                            <div className="text-[9px] font-black text-rose-700 mt-0.5">
                                              اعمال سقف ({idx.capIndex})
                                            </div>
                                          )}
                                        </td>
                                      )}

                                      {/* 10. Chapter Adjustment Factor (K_f) */}
                                      <td className="py-2 px-2.5 text-center border-l border-stone-100 whitespace-nowrap">
                                        <span className={`inline-block text-[11px] font-black px-2 py-0.5 rounded-lg font-mono border ${
                                          adjFactor >= 0
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-rose-50 text-rose-700 border-rose-200'
                                        }`}>
                                          {adjFactor >= 0 ? '+' : ''}{(adjFactor * 100).toFixed(2)}٪
                                        </span>
                                        <div className="text-[9px] text-stone-400 font-mono mt-0.5">
                                          K = {adjFactor.toFixed(4)}
                                        </div>
                                      </td>

                                      {/* 11. Chapter Adjustment Amount (Rials) */}
                                      <td className="py-2 px-3 text-left font-mono whitespace-nowrap bg-emerald-50/10">
                                        <span className={`text-xs font-black ${adjVal >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                          {adjVal >= 0 ? '+' : ''}{Math.round(adjVal).toLocaleString('fa-IR')}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>

                              {/* STICKY SUMMARY FOOTER FOR PERIOD */}
                              <tfoot className="bg-[#faf8f4] border-t-2 border-[#e5ded0] text-xs font-black text-stone-900">
                                <tr>
                                  <td colSpan={isCbsMode ? 2 : 3} className="py-3 px-3 text-right border-l border-[#e5ded0]">
                                    جمع کل و میانگین موزون این دوره ({visibleIndices.length.toLocaleString('fa-IR')} ردیف فصل):
                                  </td>
                                  {!isCbsMode && (
                                    <>
                                      <td className="py-3 px-2.5 text-center font-mono text-stone-600 border-l border-[#e5ded0]">
                                        {Math.round(sumPrevCum).toLocaleString('fa-IR')}
                                      </td>
                                      <td className="py-3 px-2.5 text-center font-mono text-stone-800 border-l border-[#e5ded0]">
                                        {Math.round(sumCurrCum).toLocaleString('fa-IR')}
                                      </td>
                                    </>
                                  )}
                                  <td className="py-3 px-2.5 text-center font-mono text-amber-900 bg-amber-50/50 border-l border-[#e5ded0]">
                                    <div>{Math.round(sumNetPeriod).toLocaleString('fa-IR')}</div>
                                    {formData.isMultiPeriod && (
                                      <div className="text-[9px] text-amber-700">
                                        سهم دوره: {Math.round(sumQuarterShare).toLocaleString('fa-IR')}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-3 px-2 text-center font-mono text-stone-600 border-l border-[#e5ded0]">
                                    {avgBaseIdx.toFixed(1)}
                                  </td>
                                  <td className="py-3 px-2 text-center font-mono text-amber-800 border-l border-[#e5ded0]">
                                    {avgPerfIdx.toFixed(1)}
                                  </td>
                                  {formData.delayType === 'UNAUTHORIZED_DELAY' && (
                                    <td className="py-3 px-2 text-center font-mono text-rose-700 border-l border-[#e5ded0]">
                                      ---
                                    </td>
                                  )}
                                  <td className="py-3 px-2.5 text-center font-mono border-l border-[#e5ded0]">
                                    <span className="text-emerald-800">
                                      {avgPeriodK >= 0 ? '+' : ''}{(avgPeriodK * 100).toFixed(2)}٪ ({avgPeriodK.toFixed(4)})
                                    </span>
                                  </td>
                                  <td className="py-3 px-3 text-left font-mono text-sm text-emerald-800 bg-emerald-50/40">
                                    {sumAdjVal >= 0 ? '+' : ''}{Math.round(sumAdjVal).toLocaleString('fa-IR')} ریال
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ========================================================================================= */}
              {/* SECTION 4: LIVE ADJUSTMENT FINANCIAL COVER SHEET (پیش‌نمایش زنده برگ روکش مالی تعدیل)   */}
              {/* ========================================================================================= */}
              {formData.statementId && modalLiveFinancials && (
                <div className="bg-gradient-to-br from-[#faf8f4] via-white to-[#f5efe6] p-6 sm:p-7 rounded-3xl border-2 border-[#e5ded0] shadow-md space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#e5ded0] pb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-amber-600 text-white flex items-center justify-center shadow-sm">
                        <FileText size={22} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-black text-stone-900">
                            پیش‌نمایش زنده برگ روکش مالی صورت‌وضعیت تعدیل شماره {formData.number || 'جدید'}
                          </h4>
                          <span className="text-[10px] font-black bg-emerald-50 text-emerald-800 px-2.5 py-0.5 rounded-lg border border-emerald-200">
                            {String(currentProject?.contractType || '').trim().toUpperCase() === 'LUMP_SUM'
                              ? 'منطبق با بخشنامه ۶۴۰۵ سرجمع'
                              : isCbsMode
                                ? 'منطبق با نشریه ۵۴۹۰ (EPC/CBS)'
                                : 'منطبق با بخشنامه ۱۷۳۰۷۳/۱۰۱ سازمان برنامه و بودجه'}
                          </span>
                        </div>
                        <p className="text-[11px] font-bold text-stone-500 mt-0.5">
                          خلاصه زنجیره‌ای کارکرد صورت‌وضعیت مرجع، ضریب تعدیل موزون، کسر علی‌الحساب و خالص تعدیل قابل پرداخت
                        </p>
                      </div>
                    </div>
                    <div className="text-left">
                      <span className="text-[10px] font-black text-stone-400 block">خالص تعدیل قابل پرداخت این دوره:</span>
                      <div className="text-2xl font-black font-mono text-emerald-700 tracking-tight">
                        {modalLiveFinancials.fin.netPayableAdjustment >= 0 ? '+' : ''}
                        {modalLiveFinancials.fin.netPayableAdjustment.toLocaleString('fa-IR')}{' '}
                        <span className="text-xs font-sans font-bold text-stone-500">ریال</span>
                      </div>
                    </div>
                  </div>

                  {/* 4-Column Engineering Cover Sheet Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                    {/* Column 1: Statement Work Breakdown */}
                    <div className="bg-white p-4 rounded-2xl border border-[#e5ded0] space-y-2.5">
                      <div className="text-[11px] font-black text-stone-800 border-b border-stone-100 pb-2 flex items-center justify-between">
                        <span>۱. کارکرد صورت‌وضعیت مرجع</span>
                        <span className="text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md">
                          شماره {selectedStatement?.number || '---'}
                        </span>
                      </div>
                      <div className="space-y-1.5 text-[11px] font-bold text-stone-600">
                        <div className="flex justify-between">
                          <span>کارکرد تجمعی فعلی (Mₙ):</span>
                          <span className="font-mono text-stone-800">
                            {Math.round(
                              modalLiveFinancials.bd?.totalCurrCumulative ??
                                (isCbsMode ? modalLiveFinancials.cbsCurrCumTotal : modalLiveFinancials.fin.totalBaseWorkAmount)
                            ).toLocaleString('fa-IR')}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>کارکرد تجمعی قبلی (Mₙ₋₁):</span>
                          <span className="font-mono text-stone-500">
                            ({Math.round(
                              modalLiveFinancials.bd?.totalPrevCumulative ??
                                (isCbsMode ? modalLiveFinancials.cbsPrevCumTotal : 0)
                            ).toLocaleString('fa-IR')})
                          </span>
                        </div>
                        {modalLiveFinancials.bd && modalLiveFinancials.bd.excludedInvoiceAmount > 0 && (
                          <div className="flex justify-between text-purple-700">
                            <span>کسر اقلام فاکتوری دوره:</span>
                            <span className="font-mono">
                              ({Math.round(modalLiveFinancials.bd.excludedInvoiceAmount).toLocaleString('fa-IR')})
                            </span>
                          </div>
                        )}
                        {isCbsMode && modalLiveFinancials.cbsExcludedForeignTotal > 0 && (
                          <div className="flex justify-between text-rose-700">
                            <span>کسر بخش ارزی دوره:</span>
                            <span className="font-mono">
                              ({modalLiveFinancials.cbsExcludedForeignTotal.toLocaleString('fa-IR')})
                            </span>
                          </div>
                        )}
                        {isCbsMode && modalLiveFinancials.cbsVoTotal > 0 && (
                          <div className="flex justify-between text-amber-800">
                            <span>سهم بسته‌های جدید VO (I₀*):</span>
                            <span className="font-mono">
                              {modalLiveFinancials.cbsVoTotal.toLocaleString('fa-IR')}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between pt-2 border-t border-stone-100 font-black text-stone-900">
                          <span>خالص کارکرد مشمول تعدیل (ΔM):</span>
                          <span className="font-mono text-amber-800">
                            {modalLiveFinancials.fin.totalBaseWorkAmount.toLocaleString('fa-IR')} ریال
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Column 2: Index & Circular Multipliers */}
                    <div className="bg-white p-4 rounded-2xl border border-[#e5ded0] space-y-2.5">
                      <div className="text-[11px] font-black text-stone-800 border-b border-stone-100 pb-2 flex items-center justify-between">
                        <span>۲. شاخص‌ها و ضرایب بخشنامه</span>
                        <span className="text-[10px] font-mono text-stone-600 bg-stone-100 px-2 py-0.5 rounded-md">
                          ضریب {formData.coefficient || 0.95}
                        </span>
                      </div>
                      <div className="space-y-1.5 text-[11px] font-bold text-stone-600">
                        <div className="flex justify-between">
                          <span>دوره شاخص مبنای پیمان (I₀):</span>
                          <span className="text-stone-800 font-black">{formData.baseIndexPeriod || contractBaseIndexPeriod}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>متوسط رشد خام شاخص‌ها:</span>
                          <span className="font-mono text-stone-800">
                            {modalLiveFinancials.fin.weightedIndexGrowthPercent >= 0 ? '+' : ''}
                            {modalLiveFinancials.fin.weightedIndexGrowthPercent.toFixed(2)}٪
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>وضعیت مجاز زمانی:</span>
                          <span className="text-stone-800">
                            {formData.delayType === 'UNAUTHORIZED_DELAY'
                              ? 'تاخیر غیرمجاز (اعمال سقف)'
                              : formData.delayType === 'AUTHORIZED_DELAY'
                              ? 'تاخیر مجاز'
                              : 'در مدت اولیه پیمان'}
                          </span>
                        </div>
                        <div className="flex justify-between pt-2 border-t border-stone-100 font-black text-stone-900">
                          <span>میانگین وزنی ضریب تعدیل (K):</span>
                          <span className="font-mono text-emerald-700">
                            {modalLiveFinancials.fin.weightedAverageK >= 0 ? '+' : ''}
                            {(modalLiveFinancials.fin.weightedAverageK * 100).toFixed(2)}٪ ({modalLiveFinancials.fin.weightedAverageK.toFixed(4)})
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Column 3: Period Net Adjustment */}
                    <div className="bg-white p-4 rounded-2xl border border-[#e5ded0] space-y-2.5">
                      <div className="text-[11px] font-black text-stone-800 border-b border-stone-100 pb-2 flex items-center justify-between">
                        <span>۳. محاسبه تعدیل این دوره</span>
                        <span className="text-[10px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                          {formData.adjustmentType === 'PROVISIONAL' ? 'علی‌الحساب' : formData.adjustmentType === 'DIFFERENTIAL' ? 'مابه‌التفاوت' : 'قطعی'}
                        </span>
                      </div>
                      <div className="space-y-1.5 text-[11px] font-bold text-stone-600">
                        <div className="flex justify-between">
                          <span>جمع تعدیل ناخالص فصول دوره:</span>
                          <span className="font-mono text-stone-800">
                            {modalLiveFinancials.fin.grossAdjustment.toLocaleString('fa-IR')}
                          </span>
                        </div>
                        <div className="flex justify-between text-amber-800">
                          <span>کسر تعدیل علی‌الحساب قبلی:</span>
                          <span className="font-mono">
                            ({modalLiveFinancials.fin.deductedProvisional.toLocaleString('fa-IR')})
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>تعداد سه‌ماهه‌های تسهیم‌شده:</span>
                          <span className="font-mono text-stone-800">
                            {(formData.periods?.length || 1).toLocaleString('fa-IR')} دوره ({formData.totalDays || 30} روز)
                          </span>
                        </div>
                        <div className="flex justify-between pt-2 border-t border-stone-100 font-black text-emerald-800">
                          <span>خالص تعدیل قابل پرداخت دوره:</span>
                          <span className="font-mono">
                            {modalLiveFinancials.fin.netPayableAdjustment.toLocaleString('fa-IR')} ریال
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Column 4: Cumulative Contract Adjustment Status */}
                    <div className="bg-white p-4 rounded-2xl border border-[#e5ded0] space-y-2.5">
                      <div className="text-[11px] font-black text-stone-800 border-b border-stone-100 pb-2 flex items-center justify-between">
                        <span>۴. وضعیت تجمعی تعدیل پیمان</span>
                        <span className="text-[10px] font-mono text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                          {modalLiveFinancials.cumulativeRatioToContract.toFixed(1)}٪ پیمان
                        </span>
                      </div>
                      <div className="space-y-1.5 text-[11px] font-bold text-stone-600">
                        <div className="flex justify-between">
                          <span>جمع تعدیل تجمعی دوره‌های قبل:</span>
                          <span className="font-mono text-stone-700">
                            {modalLiveFinancials.priorCumulativeAdj.toLocaleString('fa-IR')}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>خالص تعدیل این صورت‌وضعیت:</span>
                          <span className="font-mono text-emerald-700">
                            +{modalLiveFinancials.fin.netPayableAdjustment.toLocaleString('fa-IR')}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>جمع کارکرد + تعدیل این دوره:</span>
                          <span className="font-mono text-stone-800">
                            {(modalLiveFinancials.fin.totalBaseWorkAmount + modalLiveFinancials.fin.netPayableAdjustment).toLocaleString('fa-IR')}
                          </span>
                        </div>
                        <div className="flex justify-between pt-2 border-t border-stone-100 font-black text-stone-900">
                          <span>جمع کل تعدیل تجمعی تا این دوره:</span>
                          <span className="font-mono text-indigo-900">
                            {modalLiveFinancials.newCumulativeAdj.toLocaleString('fa-IR')} ریال
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Statutory Deductions & Net Cash Payable Estimate Strip (Article 37 & Circular 173073/101) */}
                  {modalLiveFinancials.statutoryEstimate && modalLiveFinancials.fin.netPayableAdjustment !== 0 && (
                    <div className="bg-white p-4 rounded-2xl border border-[#e5ded0] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2">
                        <div className="text-[11px] font-black text-stone-800 flex items-center gap-2">
                          <Scale size={14} className="text-amber-600" />
                          <span>برآورد کسور قانونی و خالص نقدی پرداختنی تعدیل (ماده ۳۷ شرایط عمومی پیمان)</span>
                        </div>
                        <span className="text-[10px] font-black bg-emerald-50 text-emerald-800 px-2.5 py-0.5 rounded-lg border border-emerald-200">
                          استهلاک پیش‌پرداخت: ۰ ریال (طبق بخشنامه ۱۷۳۰۷۳/۱۰۱ از تعدیل کسر نمی‌شود)
                        </span>
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-[11px]">
                        <div className="bg-[#faf8f4] p-2.5 rounded-xl border border-[#e5ded0]">
                          <span className="text-[10px] font-bold text-stone-500 block">
                            سپرده حسن انجام کار ({modalLiveFinancials.statutoryEstimate.goodPerformancePct.toLocaleString('fa-IR')}٪)
                          </span>
                          <span className="font-mono font-black text-rose-700 mt-0.5 block">
                            {modalLiveFinancials.statutoryEstimate.goodPerformanceDeduction > 0 ? '-' : ''}
                            {modalLiveFinancials.statutoryEstimate.goodPerformanceDeduction.toLocaleString('fa-IR')} ریال
                          </span>
                        </div>
                        <div className="bg-[#faf8f4] p-2.5 rounded-xl border border-[#e5ded0]">
                          <span className="text-[10px] font-bold text-stone-500 block">
                            بیمه تأمین اجتماعی ({modalLiveFinancials.statutoryEstimate.insurancePct.toLocaleString('fa-IR')}٪)
                          </span>
                          <span className="font-mono font-black text-rose-700 mt-0.5 block">
                            {modalLiveFinancials.statutoryEstimate.insuranceDeduction > 0 ? '-' : ''}
                            {modalLiveFinancials.statutoryEstimate.insuranceDeduction.toLocaleString('fa-IR')} ریال
                          </span>
                        </div>
                        <div className="bg-[#faf8f4] p-2.5 rounded-xl border border-[#e5ded0]">
                          <span className="text-[10px] font-bold text-stone-500 block">
                            مالیات علی‌الحساب ({modalLiveFinancials.statutoryEstimate.taxPct.toLocaleString('fa-IR')}٪)
                          </span>
                          <span className="font-mono font-black text-stone-700 mt-0.5 block">
                            {modalLiveFinancials.statutoryEstimate.taxDeduction > 0 ? '-' : ''}
                            {modalLiveFinancials.statutoryEstimate.taxDeduction.toLocaleString('fa-IR')} ریال
                          </span>
                        </div>
                        <div className="bg-[#faf8f4] p-2.5 rounded-xl border border-[#e5ded0]">
                          <span className="text-[10px] font-bold text-stone-500 block">
                            ارزش افزوده ({modalLiveFinancials.statutoryEstimate.vatPct.toLocaleString('fa-IR')}٪)
                          </span>
                          <span className="font-mono font-black text-sky-800 mt-0.5 block">
                            {modalLiveFinancials.statutoryEstimate.vatAmount > 0 ? '+' : ''}
                            {modalLiveFinancials.statutoryEstimate.vatAmount.toLocaleString('fa-IR')} ریال
                          </span>
                        </div>
                        <div className="bg-emerald-50 p-2.5 rounded-xl border border-emerald-200">
                          <span className="text-[10px] font-black text-emerald-800 block">
                            خالص نقدی برآوردی قابل پرداخت
                          </span>
                          <span className="font-mono font-black text-emerald-950 text-xs mt-0.5 block">
                            {modalLiveFinancials.statutoryEstimate.estimatedNetCashPayable.toLocaleString('fa-IR')} ریال
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Pre-Submission Readiness Strip */}
                  {modalLiveFinancials.readinessChecks && modalLiveFinancials.readinessChecks.length > 0 && (
                    <div className="bg-white p-3.5 rounded-2xl border border-[#e5ded0] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-stone-800">
                          چک‌لیست کنترل آمادگی پیش از ثبت و ارسال سند
                        </span>
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded-lg border ${
                            modalLiveFinancials.readinessChecks.every(c => c.ok)
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {modalLiveFinancials.readinessChecks.filter(c => c.ok).length.toLocaleString('fa-IR')} از{' '}
                          {modalLiveFinancials.readinessChecks.length.toLocaleString('fa-IR')} کنترل تاییدشده
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                        {modalLiveFinancials.readinessChecks.map(chk => (
                          <div
                            key={chk.id}
                            className={`px-2.5 py-2 rounded-xl border text-[10px] flex items-center justify-between gap-1.5 ${
                              chk.ok
                                ? 'bg-emerald-50/50 border-emerald-200/80 text-emerald-900'
                                : 'bg-rose-50/70 border-rose-200 text-rose-800'
                            }`}
                          >
                            <span className="font-black truncate" title={chk.label}>
                              {chk.label}
                            </span>
                            <span className="font-bold shrink-0">{chk.detail}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
              </fieldset>
            </div>

            {/* LIGHT ENGINEERING MODAL FOOTER */}
            <div className="px-8 py-4 bg-[#faf8f4] border-t border-[#e5ded0] flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="text-xs font-bold text-stone-500 flex items-center gap-2">
                {modalValidationError ? (
                  <>
                    <AlertTriangle size={16} className="text-rose-600 shrink-0" />
                    <span className="text-rose-700 font-black">{modalValidationError}</span>
                  </>
                ) : (
                  <>
                    <Info size={16} className="text-amber-600 shrink-0" />
                    <span>
                      پس از تایید نهایی کارفرما، مبلغ تعدیل مصوب به‌طور خودکار در برگ روکش مالی پیمان و داشبورد مدیریت قراردادها لحاظ می‌شود.
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="px-6 py-3 text-xs text-stone-600 font-black rounded-2xl border border-[#e5ded0] bg-white hover:bg-stone-100 transition-all"
                >
                  {isEditingLocked ? 'بستن' : 'انصراف'}
                </button>
                {!isEditingLocked && (
                  <button
                    onClick={handleSave}
                    disabled={!formData.statementId}
                    className={`px-8 py-3 rounded-2xl text-xs font-black shadow-md transition-all flex items-center gap-2 ${
                      formData.statementId
                        ? 'bg-amber-600 text-white hover:bg-stone-900 shadow-amber-600/20 active:scale-95'
                        : 'bg-stone-200 text-stone-400 cursor-not-allowed'
                    }`}
                  >
                    <Save size={18} />
                    <span>{editingId ? 'بروزرسانی و ذخیره صورت‌وضعیت تعدیل' : 'ثبت و ذخیره صورت‌وضعیت تعدیل'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {isDeleteModalOpen && (
        <div className="fixed inset-0 z-[170] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn">
          <div className="bg-white rounded-3xl shadow-2xl p-8 max-w-sm text-center border border-[#ece5d8]">
            <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full mx-auto flex items-center justify-center mb-4 shadow-inner">
              <AlertTriangle size={32} />
            </div>
            <h3 className="text-lg font-black text-stone-800">حذف محاسبات تعدیل</h3>
            <p className="text-sm text-stone-500 mt-2">آیا از حذف این سابقه محاسباتی اطمینان دارید؟ این عملیات غیرقابل بازگشت است.</p>
            {deleteError && (
              <div className="mt-4 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-black text-rose-700 text-right">
                {deleteError}
              </div>
            )}
            <div className="flex gap-4 mt-8">
              <button onClick={() => { setIsDeleteModalOpen(false); setDeleteError(null); }} className="flex-1 py-4 rounded-2xl bg-stone-100 text-stone-700 font-black hover:bg-stone-200 transition-all">انصراف</button>
              <button onClick={handleDelete} className="flex-1 py-4 rounded-2xl bg-red-600 text-white font-black hover:bg-red-700 shadow-xl shadow-red-500/20 active:scale-95 transition-all">تایید و حذف</button>
            </div>
          </div>
        </div>
      )}

      {/* EXCEL IMPORT / VALIDATION MODAL */}
      {isExcelModalOpen && (
        <div className="fixed inset-0 z-[180] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn">
          <div className="bg-white rounded-[2.5rem] shadow-2xl p-8 max-w-2xl w-full border border-stone-200 space-y-6 text-right max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-stone-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-indigo-50 text-indigo-700 rounded-2xl border border-indigo-200">
                  <FileSpreadsheet size={24} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-stone-800">ورود دسته‌جمعی شاخص‌های تعدیل از فایل اکسل</h3>
                  <p className="text-xs text-stone-500 font-bold mt-0.5">
                    پشتیبانی از فایل‌های چندشیت (ابنیه، مکانیک، برق) و تک‌شیت استاندارد سازمان برنامه
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsExcelModalOpen(false)}
                className="p-2 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-xl transition-all"
              >
                <X size={20} />
              </button>
            </div>

            <div className="bg-stone-50 p-4 rounded-2xl border border-stone-200 space-y-2 text-xs text-stone-600 font-bold leading-relaxed">
              <div className="flex items-center gap-2 text-amber-800 font-black">
                <Info size={16} /> راهنمای بارگذاری فایل اکسل شاخص‌ها:
              </div>
              <p>
                ۱. می‌توانید ابتدا روی دکمه <strong>«دانلود قالب اکسل»</strong> کلیک کنید تا فایل آماده با فصول و رشته‌های فعال همین صورت‌وضعیت دانلود شود.
              </p>
              <p>
                ۲. اگر فایل اکسل دارای شیت‌های مجزا مانند «ابنیه»، «تاسیسات مکانیکی» و «تاسیسات برقی» باشد، نرم‌افزار به‌صورت خودکار شاخص هر رشته را به همان رشته اختصاص می‌دهد.
              </p>
              <p>
                ۳. ستون‌های ضروری: <strong>کد فصل</strong> | <strong>شاخص مبنا (I₀)</strong> | <strong>شاخص دوره (I)</strong> — ستون‌های اختیاری پشتیبانی‌شده: <strong>عنوان دوره / سه‌ماهه</strong>، <strong>شاخص سقف (I_cap)</strong> و <strong>شاخص مبنای ستاره‌دار (I₀*)</strong>
              </p>
            </div>

            {formData.isMultiPeriod && (formData.periods?.length || 0) > 1 && (
              <div className="bg-indigo-50/50 p-3.5 rounded-2xl border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-black text-indigo-950 block">دوره / سه‌ماهه مقصد اعمال شاخص‌ها:</span>
                  <span className="text-[10px] font-bold text-indigo-700">
                    در صورت وجود ستون «عنوان دوره / سه‌ماهه» در اکسل، هر ردیف خودکار به سه‌ماهه هم‌نام اعمال می‌شود.
                  </span>
                </div>
                <select
                  value={excelTargetPeriodId}
                  onChange={e => setExcelTargetPeriodId(e.target.value)}
                  className="bg-white border border-indigo-300 rounded-xl px-3 py-2 text-xs font-black text-stone-800 outline-none focus:border-indigo-600"
                >
                  <option value="ALL">اعمال به همه سه‌ماهه‌ها ({(formData.periods || []).length.toLocaleString('fa-IR')} دوره)</option>
                  {(formData.periods || []).map((p, idx) => (
                    <option key={p.id} value={p.id}>
                      سه‌ماهه {(idx + 1).toLocaleString('fa-IR')}: {p.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div
              onClick={() => excelFileInputRef.current?.click()}
              className="border-2 border-dashed border-indigo-300 hover:border-indigo-600 bg-indigo-50/30 hover:bg-indigo-50/60 rounded-3xl p-8 text-center cursor-pointer transition-all space-y-3 group"
            >
              <input
                ref={excelFileInputRef}
                type="file"
                accept=".xlsx, .xls, .csv"
                onChange={handleExcelFileUpload}
                className="hidden"
              />
              <div className="w-14 h-14 bg-white text-indigo-600 rounded-2xl mx-auto flex items-center justify-center shadow-sm group-hover:scale-110 transition-transform">
                <Upload size={28} />
              </div>
              <div>
                <p className="font-black text-stone-800 text-sm">
                  {isProcessingExcel ? 'در حال خواندن و اعتبارسنجی فایل اکسل...' : 'کلیک کنید یا فایل اکسل شاخص‌ها را اینجا رها کنید'}
                </p>
                <p className="text-[11px] text-stone-400 font-bold mt-1">فرمت‌های مجاز: XLSX, XLS, CSV</p>
              </div>
            </div>

            {excelError && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-black text-rose-700 flex items-center gap-2">
                <AlertTriangle size={18} />
                <span>{excelError}</span>
              </div>
            )}

            {excelSuccessMsg && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs font-black text-emerald-700 flex items-center gap-2">
                <CheckCircle size={18} />
                <span>{excelSuccessMsg}</span>
              </div>
            )}

            {excelPreviewRows.length > 0 && (() => {
              const hasPeriodPreview = excelPreviewRows.some(r => Boolean(r.periodTitle));
              const hasCapPreview = excelPreviewRows.some(r => r.capIndex !== undefined);
              const hasStarredPreview = excelPreviewRows.some(r => r.starredBaseIndex !== undefined);
              return (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-stone-700 flex items-center gap-1.5">
                      <Check size={16} className="text-emerald-600" />
                      پیش‌نمایش {excelPreviewRows.length.toLocaleString('fa-IR')} ردیف شاخص شناسایی‌شده:
                    </span>
                    {excelDetectedSheets.length > 0 && (
                      <span className="text-[10px] font-bold text-stone-500 bg-stone-100 px-2 py-0.5 rounded-lg">
                        شیت‌های شناسایی‌شده: {excelDetectedSheets.join('، ')}
                      </span>
                    )}
                  </div>

                  <div className="border border-stone-200 rounded-2xl overflow-hidden max-h-56 overflow-y-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-stone-50 text-stone-600 font-black border-b border-stone-200 sticky top-0">
                        <tr>
                          <th className="p-2.5">رشته / دفترچه</th>
                          {hasPeriodPreview && <th className="p-2.5">دوره / سه‌ماهه</th>}
                          <th className="p-2.5 text-center">کد فصل</th>
                          <th className="p-2.5 text-center">شاخص مبنا (I₀)</th>
                          <th className="p-2.5 text-center">شاخص دوره (I)</th>
                          {hasCapPreview && <th className="p-2.5 text-center">سقف (I_cap)</th>}
                          {hasStarredPreview && <th className="p-2.5 text-center">ستاره‌دار (I₀*)</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 font-bold">
                        {excelPreviewRows.map((r, i) => {
                          const disc = KNOWN_DISCIPLINES.find(d => d.key === (r.disciplineKey || 'CIVIL')) || KNOWN_DISCIPLINES[0];
                          return (
                            <tr key={i} className="hover:bg-amber-50/40">
                              <td className="p-2.5">
                                <span className={`text-[10px] px-2 py-0.5 rounded-md border font-black ${disc.badgeColor}`}>
                                  {disc.title}
                                </span>
                              </td>
                              {hasPeriodPreview && (
                                <td className="p-2.5 text-[11px] font-black text-indigo-800">{r.periodTitle || 'همه دوره‌ها'}</td>
                              )}
                              <td className="p-2.5 text-center font-mono font-black text-stone-800">{r.chapterCode}</td>
                              <td className="p-2.5 text-center font-mono text-stone-700">{r.baseIndex ?? '---'}</td>
                              <td className="p-2.5 text-center font-mono text-amber-700 font-black">{r.performanceIndex ?? '---'}</td>
                              {hasCapPreview && (
                                <td className="p-2.5 text-center font-mono text-rose-700">{r.capIndex ?? '---'}</td>
                              )}
                              {hasStarredPreview && (
                                <td className="p-2.5 text-center font-mono text-amber-900">{r.starredBaseIndex ?? '---'}</td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            <div className="flex items-center justify-between pt-4 border-t border-stone-100">
              <button
                type="button"
                onClick={handleExportExcelTemplate}
                className="flex items-center gap-1.5 text-xs font-black text-stone-600 hover:text-stone-900 px-3 py-2 rounded-xl hover:bg-stone-100 transition-all"
              >
                <Download size={14} /> دانلود نمونه خام
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsExcelModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl text-xs font-black text-stone-600 hover:bg-stone-100 transition-all"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  disabled={excelPreviewRows.length === 0}
                  onClick={handleApplyExcelIndices}
                  className={`px-6 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all shadow-md ${
                    excelPreviewRows.length > 0
                      ? 'bg-indigo-600 text-white hover:bg-indigo-700 active:scale-95'
                      : 'bg-stone-200 text-stone-400 cursor-not-allowed'
                  }`}
                >
                  <Check size={16} />
                  <span>اعمال شاخص‌ها به جدول تعدیل</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
