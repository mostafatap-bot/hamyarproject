import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  TrendingUp, Plus, Trash2, Edit3, Save, X, Printer, Calculator,
  FileText, Calendar, Sigma, Percent, Info, ScrollText,
  Clock, CheckCircle, ChevronDown, ChevronUp, AlertTriangle, PlusCircle, MinusCircle,
  Sliders, Layers, Filter, FileSpreadsheet, Download, Upload, Check, FolderKanban,
  RefreshCw, ShieldAlert, ShieldCheck, ArrowLeftRight, Sparkles, Search, Eye, CheckCircle2,
  Receipt, Star, Scale
} from 'lucide-react';
import {
  AdjustmentRecord, AdjustmentPeriod, ChapterPeriodIndex,
  WorkflowStatus, WorkflowAction
} from '../types';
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

interface AdjustmentTabProps {
  selectedProjectId: string;
  statements: any[];
  minutes: any[];
  metres: any[];
  getRowEffectivePrice: (row: any) => number;
  getMultipliers: (code: string, type: any, independentCoef: number) => { total: number };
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
}

const toEngDigits = (str: string) =>
  String(str || "")
    .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d).toString())
    .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d).toString());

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

const shamsiDayOfYear = (m: number, d: number): number => {
  const prevMonthsDays = m <= 6 ? (m - 1) * 31 : 6 * 31 + (m - 7) * 30;
  return prevMonthsDays + d;
};

const calculateShamsiPeriodAndQuarters = (startDate?: string, endDate?: string) => {
  const s = parseShamsiParts(startDate);
  const e = parseShamsiParts(endDate);
  if (!s || !e) return { totalDays: 30, quarters: [] as { title: string; days: number }[] };

  const startAbs = s.y * 365 + shamsiDayOfYear(s.m, s.d);
  const endAbs = e.y * 365 + shamsiDayOfYear(e.m, e.d);
  const totalDays = Math.max(1, endAbs - startAbs + 1);

  const quarterNames = ["سه‌ماهه اول (بهار)", "سه‌ماهه دوم (تابستان)", "سه‌ماهه سوم (پاییز)", "سه‌ماهه چهارم (زمستان)"];
  const quarterMap = new Map<string, number>();

  if (endAbs >= startAbs && totalDays <= 1500) {
    let currY = s.y;
    let currM = s.m;
    let currD = s.d;
    for (let i = 0; i < totalDays; i++) {
      const qIdx = Math.min(3, Math.floor((currM - 1) / 3));
      const key = `${quarterNames[qIdx]} ${currY.toLocaleString("fa-IR", { useGrouping: false })}`;
      quarterMap.set(key, (quarterMap.get(key) || 0) + 1);

      const maxDaysInMonth = currM <= 6 ? 31 : currM <= 11 ? 30 : 29;
      currD++;
      if (currD > maxDaysInMonth) {
        currD = 1;
        currM++;
        if (currM > 12) {
          currM = 1;
          currY++;
        }
      }
    }
  }

  const quarters = Array.from(quarterMap.entries()).map(([title, days]) => ({ title, days }));
  return { totalDays, quarters };
};

export default function AdjustmentTab({
  selectedProjectId,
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
}: AdjustmentTabProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Partial<AdjustmentRecord>>({});
  const [customRootInput, setCustomRootInput] = useState('');
  const [expandedRoots, setExpandedRoots] = useState<Record<string, boolean>>({});
  const [bulkBaseIndex, setBulkBaseIndex] = useState<string>('');
  const [bulkPerfIndex, setBulkPerfIndex] = useState<string>('');
  const [bulkCapIndex, setBulkCapIndex] = useState<string>('');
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
  const [excelError, setExcelError] = useState<string | null>(null);
  const [excelSuccessMsg, setExcelSuccessMsg] = useState<string | null>(null);
  const [isProcessingExcel, setIsProcessingExcel] = useState(false);
  const excelFileInputRef = useRef<HTMLInputElement>(null);

  const [cbsSyncVer, setCbsSyncVer] = useState(0);

  useEffect(() => {
    const bump = () => setCbsSyncVer(v => v + 1);
    window.addEventListener('storage', bump);
    window.addEventListener('cbs-statements-updated', bump);
    window.addEventListener('cbs-nodes-updated', bump);
    return () => {
      window.removeEventListener('storage', bump);
      window.removeEventListener('cbs-statements-updated', bump);
      window.removeEventListener('cbs-nodes-updated', bump);
    };
  }, []);

  // Combine statements prop with CBS statements from localStorage
  const allCombinedStatements = useMemo(() => {
    const list = [...statements];
    try {
      const cbsRaw = localStorage.getItem('hamyar_cbs_statements');
      if (cbsRaw) {
        const cbsList = JSON.parse(cbsRaw);
        if (Array.isArray(cbsList)) {
          cbsList.forEach((cs: any) => {
            if (!list.some(s => s.id === cs.id)) {
              list.push(cs);
            }
          });
        }
      }
    } catch (e) {
      console.error('Error loading hamyar_cbs_statements in AdjustmentTab', e);
    }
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
        if (!s || String(s.projectId) !== String(selectedProjectId) || (s as any).isArchived) return false;
        return WorkflowService.isDocumentVisibleToUser(s, currentUser, {
          projectId: String(selectedProjectId || ''),
        });
      })
      .sort((a, b) => parseStmtNumber(a.number) - parseStmtNumber(b.number));
  }, [allCombinedStatements, selectedProjectId, currentUser]);

  const currentProject = useMemo(() => {
    const pData = localStorage.getItem('hamyar_projects');
    if (pData) {
      const projects = JSON.parse(pData);
      return projects.find((p: any) => p.id === selectedProjectId);
    }
    return null;
  }, [selectedProjectId]);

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

  const selectedStatement = useMemo(() => {
    if (!formData.statementId) return null;
    return allCombinedStatements.find(s => s.id === formData.statementId);
  }, [formData.statementId, allCombinedStatements]);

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
      const currentNum = parseStmtNumber(stmt.number);
      const projWbsStmts = allCombinedStatements.filter(s =>
        s.projectId === stmt.projectId &&
        !(s as any).isArchived &&
        s.selectedMinuteIds &&
        s.selectedMinuteIds.length > 0
      );

      const currentMinuteIds = new Set<string>();
      const prevMinuteIds = new Set<string>();

      projWbsStmts.forEach(s => {
        const num = parseStmtNumber(s.number);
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
      const chapterDisciplineMap = new Map<string, string>();
      const compositeSet = new Set<string>();

      const currentChapterMap = new Map<string, number>();
      const prevChapterMap = new Map<string, number>();
      const starredCurrMap = new Map<string, number>();
      const starredPrevMap = new Map<string, number>();

      currentMinuteIds.forEach((minId: string) => {
        const associatedMetres = metres.filter(m => m.minuteId === minId && !(m as any).isArchived);
        associatedMetres.forEach(m => {
          const itemType = String(m.itemType || 'NORMAL').toUpperCase();
          const price = getRowEffectivePrice(m);
          const multipliers = getMultipliers(m.itemCode, m.itemType || 'NORMAL', m.independentCoefficient || 1);
          const amount = m.partialTotal * price * multipliers.total;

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
        const associatedMetres = metres.filter(m => m.minuteId === minId && !(m as any).isArchived);
        associatedMetres.forEach(m => {
          const itemType = String(m.itemType || 'NORMAL').toUpperCase();
          if (excludeInvoice && itemType === 'INVOICE') return;

          const chapter = cleanChapterCode(m.itemCode);
          const disc = detectDiscipline(m.priceListId || (m as any).discipline, m.itemCode, m.description);
          const compKey = makeCompositeChapterKey(disc.key, chapter);

          compositeSet.add(compKey);
          chapterDisciplineMap.set(compKey, disc.key);
          if (!chapterDisciplineMap.has(chapter)) {
            chapterDisciplineMap.set(chapter, disc.key);
          }

          const price = getRowEffectivePrice(m);
          const multipliers = getMultipliers(m.itemCode, m.itemType || 'NORMAL', m.independentCoefficient || 1);
          const amount = m.partialTotal * price * multipliers.total;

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
        starredNetMap.set(key, Math.max(0, sCurr - sPrev));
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

  const getChapterAmounts = (statementId: string, excludeInvoice = formData.excludeInvoiceItems !== false) => {
    const stmt = allCombinedStatements.find(s => s.id === statementId);
    if (!stmt) return new Map<string, number>();

    if (stmt.selectedMinuteIds && stmt.selectedMinuteIds.length > 0) {
      return getStatementChapterBreakdown(statementId, excludeInvoice).netMap;
    }

    const chapterMap = new Map<string, number>();

    // CASE 2: CBS Statement (with values & cbs nodes)
    if (stmt.values && Array.isArray(stmt.values)) {
      let projNodes: any[] = [];
      try {
        const rawNodes = localStorage.getItem('hamyar_cbs_nodes');
        if (rawNodes) {
          const allNodes = JSON.parse(rawNodes);
          projNodes = allNodes.filter((n: any) => n.projectId === selectedProjectId);
        }
      } catch (e) {
        console.error("Error reading hamyar_cbs_nodes", e);
      }

      if (projNodes.length === 0 && selectedProjectId === '2') {
        projNodes = [
          { id: '1', projectId: '2', code: '01', title: 'عملیات خاکی و تسطیح', parentId: null, budget: 1500000000 },
          { id: '1.1', projectId: '2', code: '01.01', title: 'خاکبرداری زمین‌های نرم', parentId: '1', budget: 900000000 },
          { id: '1.2', projectId: '2', code: '01.02', title: 'تسطیح و رگلاژ نهایی', parentId: '1', budget: 600000000 },
          { id: '2', projectId: '2', code: '02', title: 'سازه و بتن‌ریزی', parentId: null, budget: 3500000000 },
          { id: '2.1', projectId: '2', code: '02.01', title: 'آرماتوربندی و قالب‌بندی', parentId: '2', budget: 2000000000 },
          { id: '2.2', projectId: '2', code: '02.02', title: 'بتن‌ریزی فونداسیون و سقف', parentId: '2', budget: 1500000000 },
          { id: '3', projectId: '2', code: '03', title: 'تاسیسات مکانیکی و برقی', parentId: null, budget: 2000000000 },
          { id: '3.1', projectId: '2', code: '03.01', title: 'لوله‌کشی و کانال‌کشی', parentId: '3', budget: 1200000000 },
          { id: '3.2', projectId: '2', code: '03.02', title: 'کابل‌کشی و تابلو برق', parentId: '3', budget: 800000000 }
        ];
      }

      const nodeMap = new Map<string, any>();
      projNodes.forEach(n => nodeMap.set(n.id, n));

      stmt.values.forEach((v: any) => {
        const node = nodeMap.get(v.cbsId);
        if (!node) return;

        const hasChildValues = projNodes.some(child => child.parentId === node.id && stmt.values.some((sv: any) => sv.cbsId === child.id));
        if (hasChildValues) {
          return;
        }

        const currProgress = Number(v.currentProgressPercent) || 0;
        const prevProgress = Number(v.previousProgressPercent) || 0;
        const periodProgressPercent = Math.max(0, currProgress - prevProgress);

        let nodeBudget = Number(node.budget) || 0;
        if (nodeBudget === 0 && node.quantity && node.unitPrice) {
          nodeBudget = node.quantity * node.unitPrice;
        }

        let periodAmount = 0;
        if (periodProgressPercent > 0 && nodeBudget > 0) {
          periodAmount = (periodProgressPercent / 100) * nodeBudget;
        } else if (v.currentQuantity && v.currentQuantity > 0 && node.unitPrice) {
          periodAmount = v.currentQuantity * node.unitPrice;
        } else if (currProgress > 0 && nodeBudget > 0 && prevProgress === 0) {
          periodAmount = (currProgress / 100) * nodeBudget;
        }

        if (periodAmount > 0) {
          let currNode: any = node;
          const visitedNodes = new Set<string>();
          while (currNode && !visitedNodes.has(currNode.id)) {
            visitedNodes.add(currNode.id);
            let cCode = currNode.code ? String(currNode.code).trim() : '';
            if (cCode.length === 1 && !isNaN(Number(cCode))) cCode = '0' + cCode;
            if (cCode) {
              chapterMap.set(cCode, (chapterMap.get(cCode) || 0) + periodAmount);
            }
            if (currNode.parentId && nodeMap.has(currNode.parentId)) {
              currNode = nodeMap.get(currNode.parentId);
            } else if (currNode.code && currNode.code.includes('.')) {
              const pCode = currNode.code.split('.').slice(0, -1).join('.');
              const pNode = projNodes.find((pn: any) => pn.code === pCode);
              currNode = pNode || null;
            } else {
              currNode = null;
            }
          }
        }
      });

      if (chapterMap.size === 0 && projNodes.length > 0) {
        projNodes.forEach(n => {
          let code = n.code ? String(n.code).trim() : '01';
          if (code.length === 1 && !isNaN(Number(code))) code = '0' + code;
          let b = Number(n.budget) || (n.quantity && n.unitPrice ? n.quantity * n.unitPrice : 100000000);
          chapterMap.set(code, b);
        });
      }

      return chapterMap;
    }

    return chapterMap;
  };

  interface CbsItemNode {
    id: string;
    code: string;
    title: string;
    budget: number;
    parentId: string | null;
    children: CbsItemNode[];
  }

  const getProjectCbsTree = (): CbsItemNode[] => {
    let projNodes: any[] = [];
    try {
      const rawNodes = localStorage.getItem('hamyar_cbs_nodes');
      if (rawNodes) {
        const allNodes = JSON.parse(rawNodes);
        projNodes = allNodes.filter((n: any) => n.projectId === selectedProjectId);
      }
    } catch (e) {
      console.error("Error reading hamyar_cbs_nodes", e);
    }

    if (projNodes.length === 0 && selectedProjectId === '2') {
      projNodes = [
        { id: '1', projectId: '2', code: '01', title: 'عملیات خاکی و تسطیح', parentId: null, budget: 1500000000 },
        { id: '1.1', projectId: '2', code: '01.01', title: 'خاکبرداری زمین‌های نرم', parentId: '1', budget: 900000000 },
        { id: '1.2', projectId: '2', code: '01.02', title: 'تسطیح و رگلاژ نهایی', parentId: '1', budget: 600000000 },
        { id: '2', projectId: '2', code: '02', title: 'سازه و بتن‌ریزی', parentId: null, budget: 3500000000 },
        { id: '2.1', projectId: '2', code: '02.01', title: 'آرماتوربندی و قالب‌بندی', parentId: '2', budget: 2000000000 },
        { id: '2.2', projectId: '2', code: '02.02', title: 'بتن‌ریزی فونداسیون و سقف', parentId: '2', budget: 1500000000 },
        { id: '3', projectId: '2', code: '03', title: 'تاسیسات مکانیکی و برقی', parentId: null, budget: 2000000000 },
        { id: '3.1', projectId: '2', code: '03.01', title: 'لوله‌کشی و کانال‌کشی', parentId: '3', budget: 1200000000 },
        { id: '3.2', projectId: '2', code: '03.02', title: 'کابل‌کشی و تابلو برق', parentId: '3', budget: 800000000 }
      ];
    }

    const itemMap = new Map<string, CbsItemNode>();
    const codeMap = new Map<string, CbsItemNode>();

    projNodes.forEach(n => {
      let code = n.code ? String(n.code).trim() : '01';
      if (code.length === 1 && !isNaN(Number(code))) code = '0' + code;
      let b = Number(n.budget) || 0;
      if (b === 0 && n.quantity && n.unitPrice) b = n.quantity * n.unitPrice;

      const node: CbsItemNode = {
        id: String(n.id),
        code,
        title: n.title || `آیتم ${code}`,
        budget: b,
        parentId: n.parentId ? String(n.parentId) : null,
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
    excludeInvoice = true
  ): number => {
    const chapterMap = getChapterAmounts(statementId, excludeInvoice);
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

    const tree = getProjectCbsTree();
    const paddedRoot = rootCode.length === 1 && !isNaN(Number(rootCode)) ? '0' + rootCode : rootCode;
    const rootNode = tree.find(r => r.code === rootCode || r.code === paddedRoot);

    if (!rootNode) {
      return chapterMap.get(rootCode) || chapterMap.get(paddedRoot) || 0;
    }

    const childCodes = getAllChildCodes(rootNode);
    if (childCodes.length === 0) {
      return chapterMap.get(rootNode.code) || chapterMap.get(rootCode) || 0;
    }

    if (!selectedCodes || selectedCodes.length === 0) {
      return chapterMap.get(rootNode.code) || 0;
    }

    const selectedSet = new Set(selectedCodes);
    const selectedChildrenCount = childCodes.filter(c => selectedSet.has(c)).length;
    const isRootFullySelected = (selectedSet.has(rootNode.code) && (childCodes.length === 0 || selectedChildrenCount === childCodes.length)) ||
      (childCodes.length > 0 && selectedChildrenCount === childCodes.length);

    if (isRootFullySelected) {
      return chapterMap.get(rootNode.code) || 0;
    }

    const subSum = getTopSelectedSubNodesSum(rootNode, selectedSet, chapterMap);
    if (subSum > 0 || selectedChildrenCount > 0) {
      return subSum;
    }

    if (selectedSet.has(rootNode.code)) {
      return chapterMap.get(rootNode.code) || 0;
    }

    return 0;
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
    starredBaseIndexOverride?: number
  ) => {
    if (!baseIdx || baseIdx <= 0) return 0;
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
      const starredAdj = clampedStarred * (effectivePerfIdx / starredBaseIndexOverride - 1) * ratio * coeff;
      return normalAdj + starredAdj;
    }

    return amount * (effectivePerfIdx / baseIdx - 1) * ratio * coeff;
  };

  /**
   * Calculate gross adjustment, provisional deduction, and net payable adjustment for a record
   */
  const calculateRecordDetailedFinancials = (record: Partial<AdjustmentRecord>) => {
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

    const coeff = record.coefficient || 0.95;
    const excludeInvoice = record.excludeInvoiceItems !== false;
    const breakdown = !isCbsMode ? getStatementChapterBreakdown(record.statementId, excludeInvoice) : null;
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
          excludeInvoice
        );
        const compKey = idx.chapterCode.includes('_')
          ? idx.chapterCode
          : makeCompositeChapterKey(idx.discipline || 'CIVIL', idx.chapterCode);
        const starredPortion = breakdown?.starredNetMap.get(compKey) ?? breakdown?.starredNetMap.get(idx.chapterCode) ?? 0;

        const rowAdj = calculateChapterAdjustmentValue(
          amount,
          idx.baseIndex,
          idx.performanceIndex,
          ratio,
          coeff,
          record.delayType,
          idx.capIndex,
          starredPortion,
          record.starredBaseIndexOverride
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
    const weightedAverageK = totalWeightedWork > 0 ? grossTotal / totalWeightedWork : 0;
    const weightedIndexGrowthPercent = totalWeightedWork > 0 ? (weightedRawGrowthSum / totalWeightedWork) * 100 : 0;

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
    let totalWeightedWorkAll = 0;
    let totalGrossAdjustmentAll = 0;
    let totalWeightedGrowthAll = 0;

    projectAdjustments.forEach(adj => {
      const details = calculateRecordDetailedFinancials(adj);
      const status = WorkflowService.getStatus(adj);
      const isApproved =
        status === WorkflowStatus.APPROVED_INTERNAL ||
        status === WorkflowStatus.APPROVED_BY_CONSULTANT ||
        status === ("APPROVED" as any) ||
        (adj as any)?.isFinalFrozen;

      if (isApproved) {
        approved += details.netPayableAdjustment;
      } else {
        pending += details.netPayableAdjustment;
      }

      if (adj.adjustmentType === 'PROVISIONAL') provisionalCount++;
      else finalCount++;

      if (details.totalBaseWorkAmount > 0) {
        totalWeightedWorkAll += details.totalBaseWorkAmount;
        totalGrossAdjustmentAll += details.netPayableAdjustment;
        totalWeightedGrowthAll += details.totalBaseWorkAmount * (details.weightedIndexGrowthPercent / 100);
      }
    });

    const avgProjectK = totalWeightedWorkAll > 0 ? totalGrossAdjustmentAll / totalWeightedWorkAll : 0;
    const avgProjectGrowthPercent = totalWeightedWorkAll > 0 ? (totalWeightedGrowthAll / totalWeightedWorkAll) * 100 : 0;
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
      if (idx !== -1 && projects[idx].approvedAdjustmentAmount !== analytics.totalApprovedAdjustment) {
        projects[idx] = {
          ...projects[idx],
          approvedAdjustmentAmount: analytics.totalApprovedAdjustment,
        };
        localStorage.setItem('hamyar_projects', JSON.stringify(projects));
      }
    } catch (e) {}
  }, [selectedProjectId, analytics.totalApprovedAdjustment]);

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

  const handleOpenModal = (
    record?: AdjustmentRecord,
    preselectStatementId?: string,
    presetType?: 'PROVISIONAL' | 'FINAL' | 'DIFFERENTIAL'
  ) => {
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
        id: Math.random().toString(36).substr(2, 9),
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

    // Check if there is an existing provisional adjustment for this statement
    const existingProvisional = projectAdjustments.find(
      a => a.statementId === stmtId && a.adjustmentType === 'PROVISIONAL' && a.id !== editingId
    );
    const existingProvAmount = existingProvisional ? calculateRecordDetailedFinancials(existingProvisional).grossAdjustment : 0;
    const effectiveAdjType = adjTypeOverride || formData.adjustmentType || (existingProvisional ? 'FINAL' : 'FINAL');

    const chapterMap = getChapterAmounts(stmtId, excludeInvoice);
    const inheritedBaseMap = getInheritedBaseIndexMap();

    const { totalDays: calcDays, quarters } = calculateShamsiPeriodAndQuarters(stmt?.startDate, stmt?.endDate);
    const isMultiQuarter = quarters.length > 1;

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

      setFormData(prev => {
        const basePeriods = isMultiQuarter
          ? quarters.map((q, idx) => ({ id: `q_${idx + 1}`, title: q.title, days: q.days, indices: [] }))
          : [{ id: 'p1', title: quarters[0]?.title || 'دوره کارکرد', days: calcDays, indices: [] }];
        const newPeriods = basePeriods.map(p => ({
          ...p,
          indices: activeMainRootCodes.map(code => {
            const bIdx = inheritedBaseMap.get(code) || 100;
            return { chapterCode: code, baseIndex: bIdx, performanceIndex: bIdx, capIndex: bIdx };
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
          linkedProvisionalAdjustmentId: existingProvisional?.id,
          deductedProvisionalAmount: (effectiveAdjType === 'FINAL' || effectiveAdjType === 'DIFFERENTIAL') ? existingProvAmount : 0,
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
    const excludeInvoice = adj.excludeInvoiceItems !== false;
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
          discipline: disciplineKey,
          disciplineTitle: discInfo.title,
          chapterTitle: oldIdx?.chapterTitle || getChapterTitle(chapterCode, disciplineKey),
        };
      });

      return { ...p, indices: syncedIndices };
    });

    const updatedRecord: AdjustmentRecord = {
      ...adj,
      selectedRootCodes: activeCompositeKeys,
      periods: updatedPeriods,
      recordedStatementNetAmount: Math.round(breakdown.totalNetPeriod),
    };

    setAdjustments(adjustments.map(a => a.id === adj.id ? updatedRecord : a));
  };

  const applyBulkIndex = (targetField: 'baseIndex' | 'performanceIndex' | 'capIndex', rawValue: string) => {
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
      id: Math.random().toString(36).substr(2, 9),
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

    const period = formData.periods?.[0];
    if (!period || !period.indices || period.indices.length === 0) {
      return;
    }

    const discGroups = new Map<string, {
      disciplineKey: string;
      disciplineTitle: string;
      items: { chapterCode: string; chapterTitle: string; currentWorkAmount: number; baseIndex?: number; perfIndex?: number }[];
    }>();

    period.indices.forEach((idx) => {
      const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
      const discTitle = idx.disciplineTitle || (KNOWN_DISCIPLINES.find(d => d.key === disciplineKey)?.title || 'عمومی');
      if (!discGroups.has(disciplineKey)) {
        discGroups.set(disciplineKey, {
          disciplineKey,
          disciplineTitle: discTitle,
          items: [],
        });
      }
      const amount = getRootEffectiveAmount(idx.chapterCode, formData.statementId!, formData.selectedRootCodes, disciplineKey);
      discGroups.get(disciplineKey)!.items.push({
        chapterCode,
        chapterTitle: idx.chapterTitle || getChapterTitle(chapterCode, disciplineKey),
        currentWorkAmount: amount,
        baseIndex: idx.baseIndex,
        perfIndex: idx.performanceIndex,
      });
    });

    exportAdjustmentTemplateToExcel(projTitle, stmtNum, Array.from(discGroups.values()));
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

    setFormData(prev => {
      const newPeriods = (prev.periods || []).map(p => {
        const newIndices = p.indices.map(idx => {
          const { disciplineKey, chapterCode } = parseCompositeChapterKey(idx.chapterCode, idx.discipline);
          const matched = excelPreviewRows.find(
            r => cleanChapterCode(r.chapterCode) === chapterCode && (!r.disciplineKey || r.disciplineKey === disciplineKey)
          ) || excelPreviewRows.find(r => cleanChapterCode(r.chapterCode) === chapterCode);

          if (matched) {
            return {
              ...idx,
              baseIndex: matched.baseIndex !== undefined ? matched.baseIndex : idx.baseIndex,
              performanceIndex: matched.performanceIndex !== undefined ? matched.performanceIndex : idx.performanceIndex,
              capIndex: matched.performanceIndex !== undefined ? (idx.capIndex || matched.performanceIndex) : idx.capIndex,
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
    if (!formData.statementId) return;
    const breakdown = !isCbsMode ? getStatementChapterBreakdown(formData.statementId, formData.excludeInvoiceItems !== false) : null;
    const record: AdjustmentRecord = {
      ...(formData as AdjustmentRecord),
      recordedStatementNetAmount: breakdown ? Math.round(breakdown.totalNetPeriod) : formData.recordedStatementNetAmount,
    };

    if (editingId) {
      const oldRecord = adjustments.find(a => a.id === editingId);
      if (oldRecord) {
        const changes = getDifferenceMessage(oldRecord, record);
        if (changes) {
          const authorOrg = SystemAdminService.getOrganization(currentUser.orgId);
          const editEvent = {
            id: Math.random().toString(36).substr(2, 9),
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
      setAdjustments(adjustments.map(a => a.id === editingId ? record : a));
    } else {
      setAdjustments([record, ...adjustments]);
    }
    setIsModalOpen(false);
  };

  const handleDelete = () => {
    if (itemToDelete) {
      const targetAdj = adjustments.find(a => a.id === itemToDelete);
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
    }
  };

  const toggleMultiPeriod = () => {
    setFormData(prev => {
      const isNowMulti = !prev.isMultiPeriod;
      let newPeriods = [...(prev.periods || [])];

      if (isNowMulti && newPeriods.length < 2) {
        const firstIndices = newPeriods[0]?.indices || [];
        newPeriods.push({
          id: Math.random().toString(36).substr(2, 9),
          title: 'سه‌ماهه / دوره دوم',
          days: 0,
          indices: firstIndices.map(idx => ({ ...idx }))
        });
      } else if (!isNowMulti && newPeriods.length > 0) {
        newPeriods = [newPeriods[0]];
        newPeriods[0].days = prev.totalDays || 30;
      }

      return { ...prev, isMultiPeriod: isNowMulti, periods: newPeriods };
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
        const isApp = st === WorkflowStatus.APPROVED_INTERNAL || st === WorkflowStatus.APPROVED_BY_CONSULTANT || (adj as any)?.isFinalFrozen;
        const isDraft = st === WorkflowStatus.DRAFT;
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

    return {
      bd,
      fin,
      priorCumulativeAdj,
      newCumulativeAdj,
      initialBudget,
      cumulativeRatioToContract: initialBudget > 0 ? (newCumulativeAdj / initialBudget) * 100 : 0,
    };
  }, [formData, isCbsMode, allCombinedStatements, projectAdjustments, editingId, currentProject, metres]);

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
              <h3 className="text-xl font-black text-stone-900">تعدیل آحاد بها (بخشنامه ۱۷۳۰۷۳/۱۰۱ سازمان برنامه و بودجه)</h3>
              <span className="text-[11px] font-black bg-[#faf8f4] text-amber-800 px-3 py-1 rounded-xl border border-[#e5ded0]">
                دوره شاخص مبنای پیمان (I₀): {contractBaseIndexPeriod}
              </span>
              <span className="text-[11px] font-black bg-emerald-50 text-emerald-800 px-3 py-1 rounded-xl border border-emerald-200">
                فرمول ضریب تعدیل: K = ضریب × ((I / I₀) - ۱)
              </span>
            </div>
            <p className="text-xs text-stone-500 font-bold mt-1.5">
              محاسبه زنجیره‌ای کارکرد فصول به تفکیک رشته‌های فهرست‌بها، تسهیم سه‌ماهه‌های کارکرد، اعمال سقف شاخص تاخیر غیرمجاز و صدور تعدیل علی‌الحساب و قطعی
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
          <button
            onClick={() => handleOpenModal()}
            className="flex items-center gap-2 bg-amber-600 text-white px-6 py-3 rounded-2xl text-xs font-black hover:bg-stone-900 transition-all shadow-md shadow-amber-500/20 active:scale-95"
          >
            <Plus size={18} /> ثبت صورت‌وضعیت تعدیل جدید
          </button>
        </div>
      </div>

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
              const bd = !isCbsContract ? getStatementChapterBreakdown(stmt.id, true) : null;
              const stmtNetWork = bd ? Math.round(bd.totalNetPeriod) : 0;
              const linkedAdjs = projectAdjustments.filter(a => a.statementId === stmt.id);
              const finalAdj = linkedAdjs.find(a => (a.adjustmentType || 'FINAL') === 'FINAL' || a.adjustmentType === 'DIFFERENTIAL');
              const provAdj = linkedAdjs.find(a => a.adjustmentType === 'PROVISIONAL');
              const primaryAdj = finalAdj || provAdj;

              const isOutOfSync =
                primaryAdj &&
                !isCbsContract &&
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
                    {isOutOfSync && primaryAdj && (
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
                        <button
                          type="button"
                          onClick={() => handleOpenModal(undefined, stmt.id, 'FINAL')}
                          className="px-3 py-1.5 bg-amber-600 hover:bg-stone-900 text-white rounded-xl text-[11px] font-black transition-all flex items-center gap-1 shadow-xs"
                        >
                          <Plus size={13} /> صدور تعدیل
                        </button>
                      ) : (
                        <>
                          {provAdj && !finalAdj && (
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
                            مشاهده / ویرایش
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
              می‌توانید از نوار زنجیره صورت‌وضعیت‌ها در بالا یا دکمه «ثبت صورت‌وضعیت تعدیل جدید» اقدام نمایید.
            </p>
          </div>
        ) : (
          filteredAdjustments.map(adj => {
            const linkedStmt = allCombinedStatements.find(s => s.id === adj.statementId);
            const details = calculateRecordDetailedFinancials(adj);
            const chainInfo = cumulativeAdjustmentMap.get(adj.id) || { prevCumulativeAdj: 0, currCumulativeAdj: details.netPayableAdjustment };
            const isDrawerOpen = !!expandedAdjustmentIds[adj.id];
            const adjType = adj.adjustmentType || 'FINAL';
            const breakdown = !isCbsMode && adj.statementId ? getStatementChapterBreakdown(adj.statementId, adj.excludeInvoiceItems !== false) : null;
            const liveNetWork = breakdown ? Math.round(breakdown.totalNetPeriod) : details.totalBaseWorkAmount;
            const isOutOfSync =
              !isCbsContract &&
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
                        {isOutOfSync && (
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
                    {WorkflowService.canEdit(adj, currentUser) && (
                      <button
                        onClick={() => handleOpenModal(adj)}
                        className="p-2.5 text-stone-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-xl transition-all"
                        title="ویرایش محاسبات"
                      >
                        <Edit3 size={18} />
                      </button>
                    )}
                    {(currentUser?.role === 'SYSTEM_ADMIN' || WorkflowService.canDelete(adj, currentUser)) && (
                      <button
                        onClick={() => { setItemToDelete(adj.id); setIsDeleteModalOpen(true); }}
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
                                  const amount = getRootEffectiveAmount(idx.chapterCode, adj.statementId, adj.selectedRootCodes, disciplineKey, adj.excludeInvoiceItems !== false);
                                  const compKey = makeCompositeChapterKey(disciplineKey, chapterCode);
                                  const currCum = breakdown?.currMap.get(compKey) ?? breakdown?.currMap.get(chapterCode) ?? amount;
                                  const prevCum = breakdown?.prevMap.get(compKey) ?? breakdown?.prevMap.get(chapterCode) ?? 0;
                                  const effPerf = adj.delayType === 'UNAUTHORIZED_DELAY' && idx.capIndex && idx.capIndex > 0
                                    ? Math.min(idx.performanceIndex, idx.capIndex)
                                    : idx.performanceIndex;
                                  const kFactor = idx.baseIndex > 0 ? (effPerf / idx.baseIndex - 1) * (adj.coefficient || 0.95) : 0;
                                  const starredPortion = breakdown?.starredNetMap.get(compKey) ?? breakdown?.starredNetMap.get(chapterCode) ?? 0;
                                  const val = calculateChapterAdjustmentValue(
                                    amount,
                                    idx.baseIndex,
                                    idx.performanceIndex,
                                    ratio,
                                    adj.coefficient || 0.95,
                                    adj.delayType,
                                    idx.capIndex,
                                    starredPortion,
                                    adj.starredBaseIndexOverride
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
                                      <td className="py-2.5 px-3 text-center font-mono text-stone-700">{idx.baseIndex}</td>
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
                      {editingId ? 'ویرایش صورت‌وضعیت تعدیل آحاد بها' : 'ثبت و محاسبه صورت‌وضعیت تعدیل جدید (بخشنامه ۱۷۳۰۷۳/۱۰۱)'}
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
                      const isFinal = s.isFinalFrozen || s.status === 'APPROVED_BY_CONSULTANT' || s.status === 'APPROVED_INTERNAL' || s.status === 'APPROVED';
                      return (
                        <option key={s.id} value={s.id}>
                          صورت‌وضعیت شماره {s.number} {(s.values || s.type === 'CBS') ? '(CBS)' : '(فهرست‌بهایی)'} — از {s.startDate || '---'} تا {s.endDate || '---'} {isFinal ? '✓ (مصوب)' : '⏳ (در گردش)'}
                        </option>
                      );
                    })}
                  </select>
                  {selectedStatement && !selectedStatement.isFinalFrozen && (
                    <p className="text-[10px] text-amber-700 font-bold flex items-center gap-1 pt-0.5">
                      <AlertTriangle size={12} />
                      این صورت‌وضعیت کارکرد در حال حاضر پیش‌نویس/در گردش است؛ مقادیر کارکرد به‌صورت زنده همگام می‌شوند.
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
                      const existingProv = projectAdjustments.find(
                        a => a.statementId === formData.statementId && a.adjustmentType === 'PROVISIONAL' && a.id !== editingId
                      );
                      const provVal = existingProv ? calculateRecordDetailedFinancials(existingProv).grossAdjustment : 0;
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
                    ضوابط قانونی بخشنامه ۱۷۳۰۷۳/۱۰۱ (وضعیت مجاز زمانی، ضریب ۰.۹۵، اقلام فاکتوری و ستاره‌دار)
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
                        const suggestedCoeff = dt === 'AUTHORIZED_DELAY' ? 0.975 : 0.95;
                        setFormData(prev => ({ ...prev, delayType: dt, coefficient: suggestedCoeff }));
                      }}
                      className="w-full p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-2xl text-xs font-black text-stone-800 outline-none focus:border-amber-500"
                    >
                      <option value="ON_TIME">در مدت اولیه پیمان (ضریب ۰.۹۵)</option>
                      <option value="AUTHORIZED_DELAY">در مدت تاخیر مجاز (ضریب ۰.۹۷۵ / ۰.۹۵)</option>
                      <option value="UNAUTHORIZED_DELAY">در مدت تاخیر غیرمجاز (اعمال شاخص سقف مجاز)</option>
                    </select>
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

                  {/* Invoice Items Exclusion */}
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
                </div>

                {/* Conditional Row: Provisional Deduction & Starred Items Custom Base Index */}
                {((formData.adjustmentType === 'FINAL' || formData.adjustmentType === 'DIFFERENTIAL') ||
                  (modalLiveFinancials?.bd && (modalLiveFinancials.bd.excludedInvoiceAmount > 0 || modalLiveFinancials.bd.starredAmount > 0))) && (
                  <div className="pt-3 border-t border-stone-100 grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                    {(formData.adjustmentType === 'FINAL' || formData.adjustmentType === 'DIFFERENTIAL') && (
                      <div className="flex items-center justify-between gap-3 bg-amber-50/60 p-3 rounded-2xl border border-amber-200/80">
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

              {/* CBS Manual Roots Selection - ONLY for CBS / WBS contracts */}
              {isCbsMode && formData.statementId && (
                <div className="bg-white p-5 rounded-3xl border border-[#e5ded0] shadow-2xs space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-stone-100 pb-3">
                    <div>
                      <h4 className="font-black text-stone-800 text-xs flex items-center gap-2">
                        <Sliders size={16} className="text-amber-600" />
                        انتخاب ریشه‌های اصلی و زیرمجموعه‌های ساختار شکست (CBS) مشمول تعدیل
                      </h4>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={selectAllRootCodes}
                        className="px-3 py-1.5 bg-emerald-50 text-emerald-700 text-[11px] font-black rounded-xl hover:bg-emerald-100 transition-all border border-emerald-200"
                      >
                        انتخاب همه ریشه‌ها
                      </button>
                      <button
                        type="button"
                        onClick={deselectAllRootCodes}
                        className="px-3 py-1.5 bg-stone-100 text-stone-600 text-[11px] font-black rounded-xl hover:bg-stone-200 transition-all border border-stone-200"
                      >
                        لغو همه
                      </button>
                    </div>
                  </div>
                </div>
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
                      const ratio = period.days / (formData.totalDays || 1);
                      const coeff = formData.coefficient || 0.95;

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
                        const amount = getRootEffectiveAmount(idx.chapterCode, formData.statementId!, formData.selectedRootCodes, disciplineKey, formData.excludeInvoiceItems !== false);
                        const currCum = breakdown?.currMap.get(compKey) ?? breakdown?.currMap.get(chapterCode) ?? amount;
                        const prevCum = breakdown?.prevMap.get(compKey) ?? breakdown?.prevMap.get(chapterCode) ?? 0;
                        const starredPortion = breakdown?.starredNetMap.get(compKey) ?? breakdown?.starredNetMap.get(chapterCode) ?? 0;
                        const adjVal = calculateChapterAdjustmentValue(
                          amount,
                          idx.baseIndex,
                          idx.performanceIndex,
                          ratio,
                          coeff,
                          formData.delayType,
                          idx.capIndex,
                          starredPortion,
                          formData.starredBaseIndexOverride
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
                                    formData.excludeInvoiceItems !== false
                                  );
                                  const currCumAmount = breakdown?.currMap.get(compKey) ?? breakdown?.currMap.get(chapterCode) ?? amount;
                                  const prevCumAmount = breakdown?.prevMap.get(compKey) ?? breakdown?.prevMap.get(chapterCode) ?? 0;
                                  const starredPortion = breakdown?.starredNetMap.get(compKey) ?? breakdown?.starredNetMap.get(chapterCode) ?? 0;

                                  const effectivePerfIdx =
                                    formData.delayType === 'UNAUTHORIZED_DELAY' && idx.capIndex && idx.capIndex > 0
                                      ? Math.min(idx.performanceIndex, idx.capIndex)
                                      : idx.performanceIndex;
                                  const isCapEnforced =
                                    formData.delayType === 'UNAUTHORIZED_DELAY' &&
                                    idx.capIndex !== undefined &&
                                    idx.capIndex > 0 &&
                                    idx.performanceIndex > idx.capIndex;

                                  const adjFactor = idx.baseIndex > 0 ? (effectivePerfIdx / idx.baseIndex - 1) * coeff : 0;
                                  const adjVal = calculateChapterAdjustmentValue(
                                    amount,
                                    idx.baseIndex,
                                    idx.performanceIndex,
                                    ratio,
                                    coeff,
                                    formData.delayType,
                                    idx.capIndex,
                                    starredPortion,
                                    formData.starredBaseIndexOverride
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
                                        {starredPortion > 0 && (
                                          <div className="text-[9px] text-amber-700 font-bold mt-0.5">
                                            شامل {Math.round(starredPortion).toLocaleString('fa-IR')} ریال ردیف ستاره‌دار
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
                            منطبق با بخشنامه ۱۷۳۰۷۳/۱۰۱ سازمان برنامه و بودجه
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
                            {Math.round(modalLiveFinancials.bd?.totalCurrCumulative ?? modalLiveFinancials.fin.totalBaseWorkAmount).toLocaleString('fa-IR')}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>کارکرد تجمعی قبلی (Mₙ₋₁):</span>
                          <span className="font-mono text-stone-500">
                            ({Math.round(modalLiveFinancials.bd?.totalPrevCumulative ?? 0).toLocaleString('fa-IR')})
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
                </div>
              )}
            </div>

            {/* LIGHT ENGINEERING MODAL FOOTER */}
            <div className="px-8 py-4 bg-[#faf8f4] border-t border-[#e5ded0] flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="text-xs font-bold text-stone-500 flex items-center gap-2">
                <Info size={16} className="text-amber-600 shrink-0" />
                <span>
                  پس از ذخیره، مبلغ تعدیل مصوب به‌طور خودکار در برگ روکش مالی پیمان و داشبورد مدیریت قراردادها لحاظ می‌شود.
                </span>
              </div>
              <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="px-6 py-3 text-xs text-stone-600 font-black rounded-2xl border border-[#e5ded0] bg-white hover:bg-stone-100 transition-all"
                >
                  انصراف
                </button>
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
            <div className="flex gap-4 mt-8">
              <button onClick={() => setIsDeleteModalOpen(false)} className="flex-1 py-4 rounded-2xl bg-stone-100 text-stone-700 font-black hover:bg-stone-200 transition-all">انصراف</button>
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
                ۳. ستون‌های ضروری: <strong>کد فصل</strong> | <strong>شاخص مبنا (I₀)</strong> | <strong>شاخص دوره (I)</strong>
              </p>
            </div>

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

            {excelPreviewRows.length > 0 && (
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
                        <th className="p-2.5 text-center">کد فصل</th>
                        <th className="p-2.5 text-center">شاخص مبنا (I₀)</th>
                        <th className="p-2.5 text-center">شاخص دوره (I)</th>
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
                            <td className="p-2.5 text-center font-mono font-black text-stone-800">{r.chapterCode}</td>
                            <td className="p-2.5 text-center font-mono text-stone-700">{r.baseIndex ?? '---'}</td>
                            <td className="p-2.5 text-center font-mono text-amber-700 font-black">{r.performanceIndex ?? '---'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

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
