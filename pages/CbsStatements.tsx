
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { appToast } from '../components/ui';
import * as XLSX from 'xlsx';
import { 
  FileSignature, 
  Search, 
  Plus, 
  ChevronDown, 
  ChevronUp, 
  Calculator, 
  CheckCircle2, 
  CheckCircle,
  Clock, 
  FileText, 
  FileSpreadsheet,
  BarChart3, 
  TrendingUp, 
  DollarSign, 
  Info,
  Trash2,
  Edit3,
  Save,
  Download,
  AlertTriangle,
  Coins,
  ScrollText,
  Printer,
  Activity,
  X,
  ArrowLeftCircle,
  Scale,
  Layers,
  RefreshCw,
  PenTool,
  ShieldCheck,
  Eye,
  FileCheck,
  Building2,
  Copy,
  Lock,
  CheckSquare,
  ChevronLeft,
  FolderKanban,
  Sparkles,
  Package
} from 'lucide-react';
import { Project, WorkflowStatus, WorkflowAction, WorkflowEvent, Statement, DailyReport } from '../types';
import { MOCK_PROJECTS } from '../constants';
import { WorkflowService } from '../services/workflowService';
import { SystemAdminService } from '../services/systemAdminService';
import { DatabaseBackupService } from '../services/databaseBackupService';
import { DocumentCascadeService } from '../services/documentCascadeService';
import { NotificationService } from '../services/notificationService';
import { HRService } from '../services/hrService';
import { HseService } from '../services/hseService';
import { ModuleId, OrganizationType, SystemUser } from '../systemAdminTypes';
import { formatUserDisplayFormal, resolveFullUserIdentity, formatSignatureDate } from '../src/utils/userFormatter';
import { WorkflowHistoryParticipants, SignaturePreviewCard } from '../src/components/common/WorkflowIdentityBadges';
import { ShamsiDatePicker } from '../components/ShamsiDatePicker';
import { areDocsLockedForSender, escapeHtml } from '../services/officialReportTemplate';
import {
  extractCostPlusReimbursableMrsForStatement,
  isMaterialDocApproved,
  isMaterialDocRejected,
  normalizeInvoiceRef,
} from '../services/materialsInventoryEngine';
import {
  normalizeCbsCode,
  resolveCostPlusNodeFeeInfo,
  resolveEffectiveGmpCeiling,
  syncProjectMappingToCbsNodes,
} from '../utils/cbsSync';
import { calculateShamsiDayDiff } from '../utils/dateUtils';
import { normalizeShamsiDateForCompare } from '../services/financialCalculationEngine';
import CbsStatementsOfficialPrintModal from '../src/components/technical-office/CbsStatementsOfficialPrintModal';
import type { CbsStatementReportKind } from '../services/cbsReportTemplate';
import { WorkflowCustodyBadge, WorkflowActionToolbar } from '../src/components/workflow/WorkflowCustodyBadge';

const toEnglishDigits = (str?: string): string =>
  String(str || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

const parsePersianInt = (str?: string): number => {
  const normalized = toEnglishDigits(str).replace(/[^\d-]/g, '');
  const parsed = parseInt(normalized, 10);
  return Number.isFinite(parsed) ? parsed : 0;
};

// --- Local Types ---
interface CbsNode {
  id: string;
  projectId?: string;
  code: string;
  title: string;
  parentId: string | null;
  unit: string;
  weightPercent: number;
  budget: number;
  quantity: number;
  unitPrice?: number;
  milestoneCondition?: string;
  costPlusFeePercent?: number;
}

interface CbsStatementValue {
  cbsId: string;
  currentProgressPercent: number;
  currentQuantity: number;
  consultantQuantity?: number;
  employerQuantity?: number;
  approvedQuantity?: number;
  previousProgressPercent: number;
  contractorProgressPercent?: number;
  contractorQuantity?: number;
  consultantProgressPercent?: number;
  employerProgressPercent?: number;
  invoiceReference?: string;
  milestoneNote?: string;
}

interface CbsStatement {
  id: string;
  projectId: string;
  number: string;
  statementType?: 'INTERIM' | 'PRE_FINAL' | 'FINAL';
  date: string;
  startDate?: string;
  endDate?: string;
  description?: string;
  status: WorkflowStatus;
  assigneeName?: string;
  assigneeId?: string;
  values: CbsStatementValue[];
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
  isFinalFrozen?: boolean;
  previousAmount?: number;
  grossAmount?: number;
  cumulativeAmount?: number;
  managementFeeAmount?: number;
  prevManagementFeeAmount?: number;
  cumulativeManagementFeeAmount?: number;
  effectivePeriodGrossAmount?: number;
  cumulativeEffectiveGrossAmount?: number;
  totalDeductions?: number;
  vatAmount?: number;
  netAmount?: number;
  periodProgressPercent?: number;
  cumulativeProgressPercent?: number;
  applyStatutoryDeductions?: boolean;
  applyVat?: boolean;
  selectedMinuteIds?: string[];
  updatedAt?: number;
}

interface CbsStatementsProps {
  selectedProjectIdProp?: string;
  hideProjectSelector?: boolean;
}

export default function CbsStatements({ selectedProjectIdProp, hideProjectSelector = false }: CbsStatementsProps) {
  // --- Data Loading ---
  const loadData = (key: string, defaultValue: any) => {
    try {
      const saved = localStorage.getItem(key);
      return saved && saved !== 'undefined' ? JSON.parse(saved) : defaultValue;
    } catch (e) {
      return defaultValue;
    }
  };

  // --- States ---
  const [projects, setProjects] = useState<Project[]>(() => {
    const loaded = loadData('hamyar_projects', MOCK_PROJECTS);
    return Array.isArray(loaded) ? loaded : MOCK_PROJECTS;
  });
  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    if (selectedProjectIdProp) return selectedProjectIdProp;
    const saved = localStorage.getItem("hamyar_selected_project_id");
    if (saved) return saved;
    const cbsProjects = projects.filter(p => p.contractType === 'CBS' || p.contractType === 'LUMP_SUM' || p.contractType === 'COST_PLUS');
    if (cbsProjects.length > 0) return cbsProjects[0].id;
    return projects[0]?.id || '';
  });

  useEffect(() => {
    if (selectedProjectIdProp) {
      setSelectedProjectId(selectedProjectIdProp);
    }
  }, [selectedProjectIdProp]);

  useEffect(() => {
    if (selectedProjectId && !hideProjectSelector) {
      localStorage.setItem("hamyar_selected_project_id", selectedProjectId);
    }
  }, [selectedProjectId, hideProjectSelector]);

  const [currentUser, setCurrentUser] = useState<SystemUser | null>(() => SystemAdminService.getCurrentUser());
  const canCreateStatement = useMemo(
    () => (currentUser ? SystemAdminService.checkPermission(currentUser.id, ModuleId.CBS_STATEMENTS, 'create') : false),
    [currentUser]
  );
  const [orgUsers, setOrgUsers] = useState<SystemUser[]>(() => SystemAdminService.getUsers().filter(u => u.isActive));

  useEffect(() => {
    const updateUser = () => {
      const user = SystemAdminService.getCurrentUser();
      setCurrentUser(prev => JSON.stringify(prev) === JSON.stringify(user) ? prev : user);
      const nextUsers = SystemAdminService.getUsers().filter(u => u.isActive);
      setOrgUsers(prev => JSON.stringify(prev) === JSON.stringify(nextUsers) ? prev : nextUsers);
    };
    updateUser();
    window.addEventListener('storage', updateUser);
    window.addEventListener('focus', updateUser);
    return () => {
      window.removeEventListener('storage', updateUser);
      window.removeEventListener('focus', updateUser);
    };
  }, []);

  const [allStatements, setAllStatements] = useState<CbsStatement[]>(() => {
    const raw = loadData('hamyar_cbs_statements', []);
    let migrated = false;
    const orgs = SystemAdminService.getOrganizations();
    const defaultContractorOrgId = orgs.find(o => o.type === OrganizationType.CONTRACTOR)?.id || '';
    const activeU = SystemAdminService.getCurrentUser();

    const clean = (Array.isArray(raw) ? raw : []).map((s: any) => {
      let changed = false;
      if (!s.startDate) { s.startDate = s.date || new Date().toLocaleDateString('fa-IR'); changed = true; }
      if (!s.endDate) { s.endDate = s.date || new Date().toLocaleDateString('fa-IR'); changed = true; }
      if (!s.description) { s.description = `صورت وضعیت شکست کار شماره ${s.number}`; changed = true; }
      if (!s.ownerOrgId && defaultContractorOrgId) { s.ownerOrgId = defaultContractorOrgId; changed = true; }
      if (!s.currentOrgId && s.ownerOrgId) { s.currentOrgId = s.ownerOrgId; changed = true; }
      if (!s.createdById && activeU?.id) { s.createdById = activeU.id; changed = true; }
      if (!s.workflowHistory) { s.workflowHistory = []; changed = true; }

      if (s.status === 'DRAFT' || !s.status) {
        s.status = WorkflowStatus.DRAFT;
        if (!s.assigneeId && (s.createdById || activeU?.id)) {
          s.assigneeId = s.createdById || activeU?.id;
          s.assigneeName = s.assigneeName || 'کارشناس دفتر فنی (پیمانکار)';
        }
        changed = true;
      } else if ((s.status as any) === 'APPROVED') {
        s.status = WorkflowStatus.APPROVED_BY_EMPLOYER;
        s.isFinalFrozen = true;
        changed = true;
      }

      if (changed) migrated = true;
      return s;
    });

    if (migrated) {
      localStorage.setItem('hamyar_cbs_statements', JSON.stringify(clean));
    }
    return clean;
  });

  // Workflow Modal States
  const [workflowModalOpen, setWorkflowModalOpen] = useState(false);
  const [workflowItem, setWorkflowItem] = useState<CbsStatement | null>(null);
  const [workflowActionType, setWorkflowActionType] = useState<WorkflowAction | null>(null);
  const [workflowAssignee, setWorkflowAssignee] = useState<string>('');
  const [workflowComment, setWorkflowComment] = useState<string>('');
  
  // History Modal State
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyItem, setHistoryItem] = useState<CbsStatement | null>(null);

  const [activeStatementId, setActiveStatementId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'history' | 'details'>('history');
  const [isCreating, setIsCreating] = useState(false);
  const [draftNewStatement, setDraftNewStatement] = useState<CbsStatement | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [formNumber, setFormNumber] = useState('');
  const [formStatementType, setFormStatementType] = useState<'INTERIM' | 'PRE_FINAL' | 'FINAL'>('INTERIM');
  const [formDate, setFormDate] = useState('');
  const [formStartDate, setFormStartDate] = useState('');
  const [formEndDate, setFormEndDate] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [showOnlyActiveNodes, setShowOnlyActiveNodes] = useState(false);
  const [showComparisonMode, setShowComparisonMode] = useState(false);
  const [detailsSubTab, setDetailsSubTab] = useState<'entry' | 'comparison' | 'settlement'>('entry');
  const [showOnlyDiscrepantNodes, setShowOnlyDiscrepantNodes] = useState(false);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [stmtShowDeductions, setStmtShowDeductions] = useState<boolean>(true);
  const [expandedStatementId, setExpandedStatementId] = useState<string | null>(null);
  const [listSearchTerm, setListSearchTerm] = useState<string>('');
  const [listTypeFilter, setListTypeFilter] = useState<'ALL' | 'INTERIM' | 'PRE_FINAL' | 'FINAL'>('ALL');
  const [listStatusFilter, setListStatusFilter] = useState<'ALL' | 'APPROVED' | 'IN_REVIEW' | 'DRAFT' | 'REJECTED'>('ALL');
  const [formApplyStatutoryDeductions, setFormApplyStatutoryDeductions] = useState<boolean>(true);
  const [formApplyVat, setFormApplyVat] = useState<boolean>(true);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  useEffect(() => {
    if (!toast) return;
    if (toast.type === 'success') appToast.success(toast.message);
    else if (toast.type === 'error') appToast.error(toast.message);
    else appToast.info(toast.message);
    setToast(null);
  }, [toast]);

  // Delete Modal State
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Edit Statement Info Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingStatement, setEditingStatement] = useState<CbsStatement | null>(null);
  const [editNumber, setEditNumber] = useState('');
  const [editStatementType, setEditStatementType] = useState<'INTERIM' | 'PRE_FINAL' | 'FINAL'>('INTERIM');
  const [editDate, setEditDate] = useState('');
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editStatus, setEditStatus] = useState<WorkflowStatus>(WorkflowStatus.DRAFT);
  const [editIsFinalFrozen, setEditIsFinalFrozen] = useState<boolean>(false);
  const [editAssigneeId, setEditAssigneeId] = useState<string>('');

  const getStatementTypeLabel = (t?: string) =>
    t === 'PRE_FINAL' ? 'ماقبل قطعی' : t === 'FINAL' ? 'قطعی' : 'موقت';

  // Save Confirmation Modal State
  const [isSaveConfirmModalOpen, setIsSaveConfirmModalOpen] = useState(false);

  // Generic In-App Confirm Dialog State (replaces window.confirm)
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    isDanger?: boolean;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    confirmLabel: 'تایید',
    isDanger: false,
    onConfirm: () => {},
  });

  // Official Report Preview Modal State
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [reportModalStatement, setReportModalStatement] = useState<CbsStatement | null>(null);
  const [reportModalKind, setReportModalKind] = useState<CbsStatementReportKind>('COVER_SHEET');

  // Digital Signature Toggle State
  const [attachWorkflowSignature, setAttachWorkflowSignature] = useState(true);
  const [includeCbsReportSignatures, setIncludeCbsReportSignatures] = useState(true);

  // Import from Daily Reports State
  const [isImportDailyReportsModalOpen, setIsImportDailyReportsModalOpen] = useState(false);
  const [importApplyType, setImportApplyType] = useState<'percent' | 'quantity'>('percent');

  const [sentTransfers, setSentTransfers] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem("hamyar_cbs_sent_transfers");
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });

  // Live Cross-Module Data: QC Inspections & NCRs (Lump-Sum Milestone Gate) + MRS Vouchers (Cost-Plus) + HSE Article 21
  const [qcInspections, setQcInspections] = useState<any[]>(() => loadData('hamyar_qc_inspections', []));
  const [qcNcrs, setQcNcrs] = useState<any[]>(() => loadData('hamyar_qc_ncrs', []));
  const [mrsRecords, setMrsRecords] = useState<any[]>(() => loadData('hamyar_mrs', []));
  const [hseTick, setHseTick] = useState(0);

  useEffect(() => {
    const syncCrossRefs = () => {
      setQcInspections(loadData('hamyar_qc_inspections', []));
      setQcNcrs(loadData('hamyar_qc_ncrs', []));
      setMrsRecords(loadData('hamyar_mrs', []));
      setHseTick((t) => t + 1);
    };
    syncCrossRefs();
    window.addEventListener('storage', syncCrossRefs);
    window.addEventListener('focus', syncCrossRefs);
    window.addEventListener('hamyar-materials-extra-updated', syncCrossRefs);
    window.addEventListener('mrs-updated', syncCrossRefs);
    window.addEventListener('materials-updated', syncCrossRefs);
    window.addEventListener('qc-updated', syncCrossRefs);
    window.addEventListener('hse-records-updated', syncCrossRefs);
    return () => {
      window.removeEventListener('storage', syncCrossRefs);
      window.removeEventListener('focus', syncCrossRefs);
      window.removeEventListener('hamyar-materials-extra-updated', syncCrossRefs);
      window.removeEventListener('mrs-updated', syncCrossRefs);
      window.removeEventListener('materials-updated', syncCrossRefs);
      window.removeEventListener('qc-updated', syncCrossRefs);
      window.removeEventListener('hse-records-updated', syncCrossRefs);
    };
  }, [selectedProjectId]);

  const hseArticle21Summary = useMemo(
    () => HseService.getHseArticle21Deductions(selectedProjectId),
    [selectedProjectId, hseTick],
  );

  useEffect(() => {
    try {
      const saved = localStorage.getItem("hamyar_cbs_sent_transfers");
      if (saved) {
        setSentTransfers(JSON.parse(saved));
      }
    } catch (e) {
      console.error(e);
    }
  }, [selectedProjectId, isImportDailyReportsModalOpen]);

  const [highlightedRecordId, setHighlightedRecordId] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  useEffect(() => {
    setHasUnsavedChanges(false);
  }, [activeStatementId, selectedProjectId]);

  // Listen for project change event
  useEffect(() => {
    const handleProjectChanged = (e?: Event) => {
      const customEvent = e as CustomEvent<{ projectId: string }>;
      const newProjId = customEvent?.detail?.projectId || localStorage.getItem("hamyar_selected_project_id");
      if (newProjId) {
        setSelectedProjectId(newProjId);
      }
    };
    window.addEventListener("project-changed", handleProjectChanged);
    return () => window.removeEventListener("project-changed", handleProjectChanged);
  }, []);

  // Deep-link & notification redirect to specific statement (highlights row in list without forcing into detail edit modal)
  useEffect(() => {
    const handleGlobalClick = (e: Event) => {
      const customEvent = e as CustomEvent<any>;
      if (customEvent.detail && (customEvent.detail.module === "STATEMENTS" || customEvent.detail.module === "cbs-statements")) {
        const recordId = customEvent.detail.recordId;
        if (customEvent.detail.projectId) {
          setSelectedProjectId(customEvent.detail.projectId);
        }
        if (recordId) {
          setActiveTab('history');
          setHighlightedRecordId(recordId);
          setTimeout(() => {
            const el = document.getElementById(`record-${recordId}`);
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 200);
          setTimeout(() => setHighlightedRecordId(null), 3500);
        }
      }
    };
    window.addEventListener("hamyar-notification-clicked", handleGlobalClick);

    // Check URL query parameters
    const params = new URLSearchParams(window.location.search);
    const urlRecordId = params.get('recordId');
    const projId = params.get('projectId');
    if (projId) {
      setSelectedProjectId(projId);
    }
    if (urlRecordId) {
      setActiveTab('history');
      setHighlightedRecordId(urlRecordId);
      setTimeout(() => {
        const el = document.getElementById(`record-${urlRecordId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 200);
      setTimeout(() => {
        setHighlightedRecordId(null);
        window.history.replaceState({}, "", window.location.pathname);
      }, 3500);
    }

    return () => {
      window.removeEventListener("hamyar-notification-clicked", handleGlobalClick);
    };
  }, [allStatements]);

  const [unreadRecordIds, setUnreadRecordIds] = useState<Set<string>>(() => {
    return currentUser ? NotificationService.getUnreadRecordIds(currentUser.id) : new Set();
  });

  useEffect(() => {
    const updateUnread = () => {
      if (currentUser) {
        setUnreadRecordIds(NotificationService.getUnreadRecordIds(currentUser.id));
      }
    };
    window.addEventListener('notification-updated', updateUnread);
    return () => window.removeEventListener('notification-updated', updateUnread);
  }, [currentUser]);

  const handleStatementRowClick = (statementId: string) => {
    if (currentUser && unreadRecordIds.has(String(statementId))) {
      NotificationService.markRecordAsRead(String(statementId), currentUser.id);
      setUnreadRecordIds((prev) => {
        const next = new Set(prev);
        next.delete(String(statementId));
        return next;
      });
    }
  };

  const isCbsRecipient = useMemo(() => {
    if (!currentUser) return false;
    const projectTransfers = sentTransfers.filter((t: any) => 
      String(t.projectId) === String(selectedProjectId) && 
      t.recipientId === currentUser.id && 
      t.status === 'SENT'
    );
    return projectTransfers.length > 0;
  }, [selectedProjectId, currentUser, sentTransfers]);

  // CBS Nodes for the project (kept in live sync with Contract Management & CbsManagement)
  const [nodes, setNodes] = useState<CbsNode[]>(() => {
    const raw = loadData('hamyar_cbs_nodes', []);
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    return raw.map((n: any, idx: number) => {
      const rawId = String(n?.id || `node_auto_${n?.projectId || 'proj'}_${n?.code || idx}_${idx}`);
      if (seen.has(rawId)) {
        const uniqueId = `${rawId}_dup${idx}`;
        seen.add(uniqueId);
        return { ...n, id: uniqueId };
      }
      seen.add(rawId);
      return { ...n, id: rawId };
    });
  });

  // --- Derived Data ---
  const currentProject = projects.find(p => p.id === selectedProjectId);
  const activeCurrency = currentProject?.currency || 'تومان';

  // Listen to external CBS & Project updates from Contract Management (Projects.tsx) and CbsManagement
  useEffect(() => {
    const handleSyncNodesAndProjects = () => {
      const latestNodes = loadData('hamyar_cbs_nodes', []);
      if (Array.isArray(latestNodes)) {
        const seen = new Set<string>();
        const sanitized = latestNodes.map((n: any, idx: number) => {
          const rawId = String(n?.id || `node_auto_${n?.projectId || 'proj'}_${n?.code || idx}_${idx}`);
          if (seen.has(rawId)) {
            const uniqueId = `${rawId}_dup${idx}`;
            seen.add(uniqueId);
            return { ...n, id: uniqueId };
          }
          seen.add(rawId);
          return { ...n, id: rawId };
        });
        setNodes(prev => JSON.stringify(prev) === JSON.stringify(sanitized) ? prev : sanitized);
      }
      const latestProjs = loadData('hamyar_projects', MOCK_PROJECTS);
      if (Array.isArray(latestProjs)) {
        setProjects(prev => JSON.stringify(prev) === JSON.stringify(latestProjs) ? prev : latestProjs);
      }
      const latestStmts = loadData('hamyar_cbs_statements', []);
      if (Array.isArray(latestStmts)) {
        setAllStatements(prev => JSON.stringify(prev) === JSON.stringify(latestStmts) ? prev : latestStmts);
      }
    };
    window.addEventListener('cbs-nodes-updated', handleSyncNodesAndProjects);
    window.addEventListener('wbs-updated', handleSyncNodesAndProjects);
    window.addEventListener('projects-updated', handleSyncNodesAndProjects);
    window.addEventListener('cbs-contracts-updated', handleSyncNodesAndProjects);
    window.addEventListener('hamyar_database_restored', handleSyncNodesAndProjects);
    window.addEventListener('storage', handleSyncNodesAndProjects);
    return () => {
      window.removeEventListener('cbs-nodes-updated', handleSyncNodesAndProjects);
      window.removeEventListener('wbs-updated', handleSyncNodesAndProjects);
      window.removeEventListener('projects-updated', handleSyncNodesAndProjects);
      window.removeEventListener('cbs-contracts-updated', handleSyncNodesAndProjects);
      window.removeEventListener('hamyar_database_restored', handleSyncNodesAndProjects);
      window.removeEventListener('storage', handleSyncNodesAndProjects);
    };
  }, []);

  // Auto-hydrate CBS nodes using unified sync engine if missing
  useEffect(() => {
    if (!currentProject || !selectedProjectId) return;
    const existingForProj = nodes.filter(n => String(n.projectId) === String(selectedProjectId));
    if (existingForProj.length > 0) return;

    const merged = syncProjectMappingToCbsNodes(currentProject, {
      dispatchEvents: false,
      actorName: currentUser?.fullName || currentUser?.username || 'سیستم',
    });
    if (Array.isArray(merged) && merged.length > 0) {
      setNodes(prev => JSON.stringify(prev) === JSON.stringify(merged) ? prev : merged);
    }
  }, [selectedProjectId, currentProject]);
  
  const projectNodes = useMemo<CbsNode[]>(() => {
    const mappingByCode = new Map<string, any>();
    ((currentProject as any)?.cbsMapping || []).forEach((m: any) => {
      const k = normalizeCbsCode(m?.cbsCode || m?.wbsCode);
      if (k && !mappingByCode.has(k)) mappingByCode.set(k, m);
    });
    (currentProject?.wbsScheduleMapping || []).forEach((w: any) => {
      const k = normalizeCbsCode(w?.cbsCode || w?.wbsCode);
      if (k && !mappingByCode.has(k)) mappingByCode.set(k, w);
    });
    const isCostPlusContract = currentProject?.contractType === 'COST_PLUS';

    return nodes
      .filter(n => String(n.projectId) === String(selectedProjectId))
      .map(n => {
        const mapRow = mappingByCode.get(normalizeCbsCode(n.code));
        const isFeeExempt = Boolean((n as any).isFeeExempt || mapRow?.isFeeExempt);
        const costCategory = (n as any).costCategory || mapRow?.costCategory;
        const resolvedFeePct = isCostPlusContract
          ? resolveCostPlusNodeFeeInfo(
              { ...n, isFeeExempt, costCategory },
              currentProject,
              mapRow,
            ).feePercent
          : 0;
        return {
          ...n,
          isFeeExempt,
          costCategory,
          milestoneCondition: n.milestoneCondition || mapRow?.milestoneCondition || (currentProject?.contractType === 'LUMP_SUM' ? 'تحویل و تایید صورت‌جلسه انجام مرحله' : ''),
          costPlusFeePercent: resolvedFeePct,
        };
      })
      .sort((a, b) => (a.code || '').localeCompare(b.code || '', undefined, { numeric: true, sensitivity: 'base' }));
  }, [nodes, selectedProjectId, currentProject]);
  
  const projectStatements = useMemo(() => 
    allStatements.filter(s => String(s.projectId) === String(selectedProjectId)),
  [allStatements, selectedProjectId]);

  const currentUserOrg = useMemo(() => 
    currentUser ? SystemAdminService.getOrganization(currentUser.orgId) : null,
  [currentUser]);

  const activeStatement = useMemo(() => {
    if (activeStatementId === 'TEMP_DRAFT') return draftNewStatement;
    return allStatements.find(s => s.id === activeStatementId);
  }, [allStatements, activeStatementId, draftNewStatement]);

  const dailyReportAggregatedCbsData = useMemo(() => {
    if (!selectedProjectId || !currentUser) return [];
    try {
      // Filter sent transfers to this user with status 'SENT'
      const userTransfers = sentTransfers.filter((t: any) => 
        String(t.projectId) === String(selectedProjectId) && 
        t.recipientId === currentUser.id && 
        t.status === 'SENT'
      );

      const nodeMap: Record<string, {
        cbsNodeId?: string;
        itemCode?: string;
        totalQty: number;
        totalNodeProgressPercent: number;
        totalWeightPercent: number;
        totalActualCost: number;
        feePercents: number[];
        costCategories: string[];
        milestoneStatuses: string[];
        invoiceRefs: string[];
        milestoneNotes: string[];
        count: number;
      }> = {};

      userTransfers.forEach((t: any) => {
        (t.items || []).forEach((wi: any) => {
          let key = wi.cbsNodeId;
          if (!key && wi.itemCode) {
            const matched = projectNodes.find(n => String(n.code || '').trim() === String(wi.itemCode || '').trim());
            if (matched) key = matched.id;
          }
          if (!key) return;

          if (!nodeMap[key]) {
            nodeMap[key] = {
              cbsNodeId: key,
              itemCode: wi.itemCode,
              totalQty: 0,
              totalNodeProgressPercent: 0,
              totalWeightPercent: 0,
              totalActualCost: 0,
              feePercents: [],
              costCategories: [],
              milestoneStatuses: [],
              invoiceRefs: [],
              milestoneNotes: [],
              count: 0
            };
          }
          nodeMap[key].totalQty += Number(wi.quantity || 0);
          nodeMap[key].totalNodeProgressPercent += Number(wi.nodeProgressPercent || 0);
          nodeMap[key].totalWeightPercent += Number(wi.weightPercent || 0);
          nodeMap[key].totalActualCost += Number(wi.actualCost || 0);
          if (wi.costPlusFeePercent !== undefined && wi.costPlusFeePercent !== null && !nodeMap[key].feePercents.includes(Number(wi.costPlusFeePercent))) {
            nodeMap[key].feePercents.push(Number(wi.costPlusFeePercent));
          }
          if (wi.costCategory && !nodeMap[key].costCategories.includes(wi.costCategory)) {
            nodeMap[key].costCategories.push(wi.costCategory);
          }
          if (wi.milestoneStatus && !nodeMap[key].milestoneStatuses.includes(wi.milestoneStatus)) {
            nodeMap[key].milestoneStatuses.push(wi.milestoneStatus);
          }
          if (wi.invoiceRef && !nodeMap[key].invoiceRefs.includes(wi.invoiceRef)) {
            nodeMap[key].invoiceRefs.push(wi.invoiceRef);
          }
          if (wi.milestoneCondition && !nodeMap[key].milestoneNotes.includes(wi.milestoneCondition)) {
            nodeMap[key].milestoneNotes.push(wi.milestoneCondition);
          }
          nodeMap[key].count += 1;
        });
      });

      return Object.entries(nodeMap).map(([cbsId, data]) => {
        const node = projectNodes.find(n => n.id === cbsId);
        const effBudget = (node && cbsCalculatedValues[node.id]?.budget) || node?.budget || 0;
        const effWeight = (node && cbsCalculatedValues[node.id]?.weightPercent) || node?.weightPercent || 0;
        const effQty = (node && cbsCalculatedValues[node.id]?.quantity) || node?.quantity || 0;

        // Compute true node-level progress % (0-100% of this specific node, NEVER raw project weight %)
        let effectiveNodePct = 0;
        if (currentProject?.contractType === 'COST_PLUS' && data.totalActualCost > 0 && effBudget > 0) {
          // For COST_PLUS, actualCost always takes strict precedence over any weight% estimate
          effectiveNodePct = Number(((data.totalActualCost / effBudget) * 100).toFixed(2));
        } else if (data.totalNodeProgressPercent > 0) {
          effectiveNodePct = Number(data.totalNodeProgressPercent.toFixed(2));
        } else if (data.totalWeightPercent > 0 && effWeight > 0) {
          // Backward compatibility for older daily reports that only stored project-level weightPercent
          effectiveNodePct = Number(((data.totalWeightPercent / effWeight) * 100).toFixed(2));
        } else if (data.totalQty > 0 && effQty > 0) {
          effectiveNodePct = Number(((data.totalQty / effQty) * 100).toFixed(2));
        }

        const effectiveProjectWeightPct = effWeight > 0
          ? Number(((effectiveNodePct / 100) * effWeight).toFixed(3))
          : data.totalWeightPercent;

        return {
          cbsId,
          node,
          ...data,
          totalNodeProgressPercent: Math.min(100, effectiveNodePct),
          totalWeightPercent: effectiveProjectWeightPct
        };
      }).filter((item): item is {
        cbsId: string;
        node: CbsNode;
        cbsNodeId?: string;
        itemCode?: string;
        totalQty: number;
        totalNodeProgressPercent: number;
        totalWeightPercent: number;
        totalActualCost: number;
        feePercents: number[];
        costCategories: string[];
        milestoneStatuses: string[];
        invoiceRefs: string[];
        milestoneNotes: string[];
        count: number;
      } => Boolean(item.node));
    } catch (e) {
      return [];
    }
  }, [selectedProjectId, projectNodes, currentUser, sentTransfers, currentProject]);

  // Auto-expand all nodes when loaded
  useEffect(() => {
    if (projectNodes.length > 0) {
      setExpandedNodes(new Set(projectNodes.map(n => n.id)));
    }
  }, [projectNodes]);

  // Pre-calculated roll-up values (quantity, unit price, budget, weightPercent) for all nodes
  const cbsCalculatedValues = useMemo(() => {
    const calcMap: Record<string, { quantity: number; unitPrice: number; budget: number; weightPercent: number }> = {};

    const calculateValues = (nodeId: string, visited = new Set<string>()): { quantity: number; unitPrice: number; budget: number; weightPercent: number } => {
      if (calcMap[nodeId]) return calcMap[nodeId];
      if (visited.has(nodeId)) return { quantity: 0, unitPrice: 0, budget: 0, weightPercent: 0 };
      visited.add(nodeId);

      const node = projectNodes.find(n => n.id === nodeId);
      if (!node) return { quantity: 0, unitPrice: 0, budget: 0, weightPercent: 0 };

      const children = projectNodes.filter(n => n.parentId === nodeId);
      if (children.length === 0) {
        // Leaf node
        const budget = Number(node.budget || 0);
        const weightPercent = Number(node.weightPercent || 0);
        let qty = Number(node.quantity ?? 0);
        let uPrice = Number(node.unitPrice ?? 0);

        if (qty === 0 && budget > 0 && uPrice > 0) {
          qty = budget / uPrice;
        } else if (uPrice === 0 && qty > 0 && budget > 0) {
          uPrice = budget / qty;
        } else if (qty === 0 && uPrice === 0 && budget > 0) {
          qty = 1;
          uPrice = budget;
        } else if (uPrice === 0 && qty === 0 && budget === 0) {
          qty = 0;
          uPrice = 0;
        } else if (uPrice === 0 && qty > 0) {
          uPrice = budget / qty;
        }
        
        const res = { quantity: qty, unitPrice: uPrice, budget, weightPercent };
        calcMap[nodeId] = res;
        return res;
      } else {
        // Parent node: roll up from children if children have positive budget/weight
        let totalBudget = 0;
        let totalUnitPrice = 0;
        let totalQuantity = 0;
        let totalWeight = 0;

        children.forEach(child => {
          const vals = calculateValues(child.id, new Set(visited));
          totalBudget += vals.budget;
          totalUnitPrice += vals.unitPrice;
          totalQuantity += vals.quantity;
          totalWeight += vals.weightPercent;
        });

        const finalBudget = totalBudget > 0 ? totalBudget : Number(node.budget || 0);
        const finalWeight = totalWeight > 0 ? Number(totalWeight.toFixed(2)) : Number(node.weightPercent || 0);

        const res = {
          quantity: totalQuantity > 0 ? totalQuantity : Number(node.quantity || 1),
          unitPrice: totalUnitPrice > 0 ? totalUnitPrice : finalBudget,
          budget: finalBudget,
          weightPercent: finalWeight
        };
        calcMap[nodeId] = res;
        return res;
      }
    };

    projectNodes.forEach(node => {
      calculateValues(node.id);
    });

    // If any leaf node has weightPercent === 0 while total leaf budget > 0, derive financial weight % from budget
    const leafNodes = projectNodes.filter(n => !projectNodes.some(ch => ch.parentId === n.id));
    const totalLeafBudget = leafNodes.reduce((s, n) => s + (calcMap[n.id]?.budget || Number(n.budget || 0)), 0);
    const totalLeafWeight = leafNodes.reduce((s, n) => s + (calcMap[n.id]?.weightPercent || Number(n.weightPercent || 0)), 0);
    if (totalLeafBudget > 0 && totalLeafWeight === 0) {
      leafNodes.forEach(n => {
        if (calcMap[n.id]) {
          calcMap[n.id].weightPercent = Number((((calcMap[n.id].budget || 0) / totalLeafBudget) * 100).toFixed(2));
        }
      });
      projectNodes.filter(n => projectNodes.some(ch => ch.parentId === n.id)).forEach(parent => {
        if (calcMap[parent.id]) {
          calcMap[parent.id].weightPercent = Number(((calcMap[parent.id].budget / totalLeafBudget) * 100).toFixed(2));
        }
      });
    }

    return calcMap;
  }, [projectNodes]);

  // C5: Contract-aware cumulative ceiling per leaf (Cost-Plus allows overruns up to 500% bounded by GMP on total; Lump-Sum/CBS allows +25% variations)
  const maxCumPctPerNode = currentProject?.contractType === 'COST_PLUS' ? 500 : 125;

  // C3: Single authoritative direct-cost budget map (normalizing Cost-Plus FEE_INCLUSIVE / directCostAmount / legacy fee-inclusive trees)
  const effectiveDirectBudgets = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    if (projectNodes.length === 0) return map;

    const isCostPlusProj = currentProject?.contractType === 'COST_PLUS';
    const leafNodesOnly = projectNodes.filter(n => !projectNodes.some(c => c.parentId === n.id));
    const rawLeafBudgetSum = leafNodesOnly.reduce(
      (s, n) => s + (cbsCalculatedValues[n.id]?.budget ?? Number(n.budget || 0)),
      0
    );
    const isLegacyFeeInclusiveNodes = Boolean(
      isCostPlusProj &&
      leafNodesOnly.length > 0 &&
      leafNodesOnly.every((n: any) => !n.costPlusBudgetMode && n.directCostAmount === undefined) &&
      Number(currentProject?.baseBudget || 0) > 0 &&
      Number(currentProject?.initialBudget || 0) > Number(currentProject?.baseBudget || 0) &&
      Math.abs(rawLeafBudgetSum - Number(currentProject?.initialBudget || 0)) <=
        Math.max(1000, Number(currentProject?.initialBudget || 0) * 0.005)
    );

    const resolveNodeDirect = (nodeId: string, visited = new Set<string>()): number => {
      if (map[nodeId] !== undefined) return map[nodeId];
      if (visited.has(nodeId)) return 0;
      visited.add(nodeId);

      const node = projectNodes.find(n => n.id === nodeId);
      if (!node) return 0;

      const children = projectNodes.filter(c => c.parentId === nodeId);
      if (children.length === 0) {
        const rawEffBgt = cbsCalculatedValues[node.id]?.budget ?? Number(node.budget || 0);
        if (!isCostPlusProj) {
          map[nodeId] = rawEffBgt;
          return rawEffBgt;
        }
        const nodeFeePct = resolveCostPlusNodeFeeInfo(node, currentProject).feePercent;
        const directBgt =
          (node as any).directCostAmount !== undefined && Number.isFinite(Number((node as any).directCostAmount))
            ? Math.max(0, Number((node as any).directCostAmount))
            : ((node as any).costPlusBudgetMode === 'FEE_INCLUSIVE' || isLegacyFeeInclusiveNodes) && nodeFeePct > 0
              ? Math.round(rawEffBgt / (1 + nodeFeePct / 100))
              : rawEffBgt;
        map[nodeId] = directBgt;
        return directBgt;
      }

      const childSum = children.reduce((sum, ch) => sum + resolveNodeDirect(ch.id, new Set(visited)), 0);
      const fallback = cbsCalculatedValues[node.id]?.budget ?? Number(node.budget || 0);
      const val = childSum > 0 ? childSum : fallback;
      map[nodeId] = val;
      return val;
    };

    projectNodes.forEach(n => resolveNodeDirect(n.id));
    return map;
  }, [projectNodes, cbsCalculatedValues, currentProject]);

  // C3: Single authoritative FIXED_FEE_PLUS_PERCENT pro-rata monthly fee calculator (supports startDate/endDate & periodStartDate/periodEndDate)
  const computeFixedMonthlyFeeForStmt = useCallback((st: any, hasActivity: boolean): number => {
    if (currentProject?.contractType !== 'COST_PLUS') return 0;
    const cpTerms: any = (currentProject as any)?.costPlusTerms || {};
    if (cpTerms.feeModel !== 'FIXED_FEE_PLUS_PERCENT') return 0;
    const monthlyFee = Math.max(0, Number(cpTerms.fixedMonthlyFeeAmount || 0));
    if (monthlyFee <= 0) return 0;

    const sStart = String(st?.startDate || st?.periodStartDate || st?.periodStart || '').trim();
    const sEnd = String(st?.endDate || st?.periodEndDate || st?.periodEnd || '').trim();
    if (sStart && sEnd) {
      const days = calculateShamsiDayDiff(sStart, sEnd);
      if (Number.isFinite(days) && days > 0) {
        const months = Math.min(60, days / 30);
        return Math.round(monthlyFee * months);
      }
    }
    return hasActivity ? Math.round(monthlyFee) : 0;
  }, [currentProject]);

  // Comprehensive Metrics Calculation (Real-time and Historical) using rolled-up direct budgets
  const nodeMetrics = useMemo(() => {
    if (!activeStatement || projectNodes.length === 0) return {};

    const metrics: Record<string, {
      prevCumulativePercent: number;
      lastPeriodPercent: number;
      currentPeriodPercent: number;
      totalCumulativePercent: number;
      prevCumulativeValue: number;
      cumulativeFinancialValue: number;
      currentPeriodValue: number;
      remainingBudgetValue: number;
      currentPeriodQuantity: number;
      prevCumulativeQuantity: number;
      totalCumulativeQuantity: number;
      contractorPercent: number;
      contractorCumulativePercent: number;
      contractorQuantity: number;
      consultantPercent: number;
      consultantCumulativePercent: number;
      consultantQuantity: number;
      employerPercent: number;
      employerCumulativePercent: number;
      employerQuantity: number;
      contractorValue: number;
      consultantValue: number;
      employerValue: number;
    }> = {};

    const isCertifiedStatement = (s: CbsStatement): boolean => {
      const status = String(s.status || '').toUpperCase();
      if (status === WorkflowStatus.REJECTED || status === 'REJECTED' || status === WorkflowStatus.DRAFT || status === 'DRAFT') {
        return false;
      }
      return Boolean(
        s.isFinalFrozen ||
          status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          status === 'APPROVED_BY_EMPLOYER' ||
          status === 'FINAL_APPROVED' ||
          status === 'APPROVED' ||
          status === 'PAID'
      );
    };

    const isPreviousCountableStatement = (s: CbsStatement): boolean => {
      if (!s || s.id === 'TEMP_DRAFT') return false;
      const status = String(s.status || '').toUpperCase();
      if (status === WorkflowStatus.REJECTED || status === 'REJECTED' || status === WorkflowStatus.DRAFT || status === 'DRAFT') {
        return false;
      }
      return true;
    };

    const currentNum = parsePersianInt(activeStatement.number) || 1;
    // Include ONLY submitted / non-rejected, non-draft previous statements in sequence
    const prevStatements = projectStatements
      .filter(s => s.id !== activeStatement.id && parsePersianInt(s.number) < currentNum && isPreviousCountableStatement(s))
      .sort((a, b) => parsePersianInt(a.number) - parsePersianInt(b.number));

    const lastStatement = prevStatements[prevStatements.length - 1];

    const calculate = (nodeId: string) => {
      const node = projectNodes.find(n => n.id === nodeId);
      if (!node) return { 
        prev: 0, 
        last: 0, 
        curr: 0, 
        prevQty: 0, 
        currQty: 0,
        contP: 0,
        contQ: 0,
        consP: 0,
        consQ: 0,
        empP: 0,
        empQ: 0
      };

      const effNodeBudget = effectiveDirectBudgets[node.id] ?? cbsCalculatedValues[node.id]?.budget ?? Number(node.budget || 0);
      const children = projectNodes.filter(n => n.parentId === nodeId);
      let prev = 0;
      let last = 0;
      let curr = 0;
      let prevQty = 0;
      let currQty = 0;
      let contP = 0;
      let contQ = 0;
      let consP = 0;
      let consQ = 0;
      let empP = 0;
      let empQ = 0;

      if (children.length === 0) {
        // Leaf Node: Accumulate percentages from all previous periods
        prevStatements.forEach(s => {
          const v = s.values.find(val => val.cbsId === nodeId);
          if (v) {
            prev += v.currentProgressPercent || 0;
            prevQty += (v.currentQuantity || 0);
          }
        });
        prev = Math.min(maxCumPctPerNode, Math.max(0, prev));
        
        // Value from immediately preceding statement (for Last Period column)
        if (lastStatement) {
          const v = lastStatement.values.find(val => val.cbsId === nodeId);
          if (v) last = v.currentProgressPercent || 0;
        }
        
        // Current period values from the active statement
        const v = activeStatement.values.find(val => val.cbsId === nodeId);
        if (v) {
          curr = v.currentProgressPercent || 0;
          currQty = v.currentQuantity || 0;
          contP = v.contractorProgressPercent !== undefined ? v.contractorProgressPercent : curr;
          contQ = v.contractorQuantity !== undefined ? v.contractorQuantity : currQty;
          consP = v.consultantProgressPercent !== undefined ? v.consultantProgressPercent : contP;
          consQ = v.consultantQuantity !== undefined ? v.consultantQuantity : contQ;
          empP = v.employerProgressPercent !== undefined ? v.employerProgressPercent : consP;
          empQ = v.employerQuantity !== undefined ? v.employerQuantity : consQ;
        }
      } else {
        // Parent Node: Aggregate child financial values using rolled-up child budgets
        let totalPrevVal = 0;
        let totalLastVal = 0;
        let totalCurrVal = 0;
        let totalContVal = 0;
        let totalConsVal = 0;
        let totalEmpVal = 0;
        let nodePrevQty = 0;
        let nodeCurrQty = 0;

        children.forEach(child => {
          const res = calculate(child.id);
          const childBgt = effectiveDirectBudgets[child.id] ?? cbsCalculatedValues[child.id]?.budget ?? Number(child.budget || 0);
          totalPrevVal += (res.prev / 100) * childBgt;
          totalLastVal += (res.last / 100) * childBgt;
          totalCurrVal += (res.curr / 100) * childBgt;
          totalContVal += (res.contP / 100) * childBgt;
          totalConsVal += (res.consP / 100) * childBgt;
          totalEmpVal += (res.empP / 100) * childBgt;
          nodePrevQty += res.prevQty;
          nodeCurrQty += res.currQty;
        });

        if (effNodeBudget > 0) {
          prev = (totalPrevVal / effNodeBudget) * 100;
          last = (totalLastVal / effNodeBudget) * 100;
          curr = (totalCurrVal / effNodeBudget) * 100;
          contP = (totalContVal / effNodeBudget) * 100;
          consP = (totalConsVal / effNodeBudget) * 100;
          empP = (totalEmpVal / effNodeBudget) * 100;
        } else {
          // Fallback to weight-based roll-up if budget is 0
          const childWeightSum = children.reduce((s, ch) => s + (cbsCalculatedValues[ch.id]?.weightPercent ?? Number(ch.weightPercent || 0)), 0);
          if (childWeightSum > 0) {
            children.forEach(child => {
              const m = metrics[child.id];
              const w = cbsCalculatedValues[child.id]?.weightPercent ?? Number(child.weightPercent || 0);
              if (m) {
                prev += (m.prevCumulativePercent * w) / childWeightSum;
                last += (m.lastPeriodPercent * w) / childWeightSum;
                curr += (m.currentPeriodPercent * w) / childWeightSum;
                contP += (m.contractorPercent * w) / childWeightSum;
                consP += (m.consultantPercent * w) / childWeightSum;
                empP += (m.employerPercent * w) / childWeightSum;
              }
            });
          }
        }
        prevQty = nodePrevQty;
        currQty = nodeCurrQty;
      }

      const totalCum = Math.min(maxCumPctPerNode, Math.max(0, prev + curr));
      const prevVal = Math.round((prev / 100) * effNodeBudget);
      const currVal = Math.round((curr / 100) * effNodeBudget);
      const cumVal = Math.round((totalCum / 100) * effNodeBudget);

      metrics[nodeId] = {
        prevCumulativePercent: prev,
        lastPeriodPercent: last,
        currentPeriodPercent: curr,
        totalCumulativePercent: totalCum,
        prevCumulativeValue: prevVal,
        cumulativeFinancialValue: cumVal,
        currentPeriodValue: currVal,
        remainingBudgetValue: Math.max(0, effNodeBudget - cumVal),
        currentPeriodQuantity: currQty,
        prevCumulativeQuantity: prevQty,
        totalCumulativeQuantity: prevQty + currQty,
        contractorPercent: contP,
        contractorCumulativePercent: Math.min(maxCumPctPerNode, Math.max(0, prev + contP)),
        contractorQuantity: contQ,
        consultantPercent: consP,
        consultantCumulativePercent: Math.min(maxCumPctPerNode, Math.max(0, prev + consP)),
        consultantQuantity: consQ,
        employerPercent: empP,
        employerCumulativePercent: Math.min(maxCumPctPerNode, Math.max(0, prev + empP)),
        employerQuantity: empQ,
        contractorValue: Math.round((contP / 100) * effNodeBudget),
        consultantValue: Math.round((consP / 100) * effNodeBudget),
        employerValue: Math.round((empP / 100) * effNodeBudget)
      };

      return { 
        prev, 
        last, 
        curr, 
        prevQty, 
        currQty,
        contP,
        contQ,
        consP,
        consQ,
        empP,
        empQ
      };
    };

    const rootNodes = projectNodes.filter(n => !n.parentId);
    rootNodes.forEach(rn => calculate(rn.id));

    return metrics;
  }, [activeStatement, projectStatements, projectNodes, cbsCalculatedValues, effectiveDirectBudgets, maxCumPctPerNode]);

  // Helper to calculate statutory deductions for any gross amount based on currentProject financial settings
  const computeContractDeductions = useCallback((
    periodGross: number,
    prevGross: number = 0,
    customPeriodFee?: number,
    customPrevFee?: number,
    options?: { applyDeductions?: boolean; applyVat?: boolean }
  ) => {
    const applyDedFlag = options?.applyDeductions !== false;
    const applyVatFlag = options?.applyVat !== false;

    const isCostPlus = currentProject?.contractType === 'COST_PLUS';
    const managementFeePercent = isCostPlus
      ? Math.max(
          0,
          Number(
            (currentProject as any)?.costPlusTerms?.baseManagementFeePercent ??
            (currentProject as any)?.costPlusTerms?.managementFeePercent ??
            0
          )
        )
      : 0;

    const managementFeeAmount = isCostPlus
      ? (customPeriodFee !== undefined ? Math.round(customPeriodFee) : Math.round((periodGross * managementFeePercent) / 100))
      : 0;
    const prevManagementFeeAmount = isCostPlus
      ? (customPrevFee !== undefined ? Math.round(customPrevFee) : Math.round((prevGross * managementFeePercent) / 100))
      : 0;
    const cumManagementFeeAmount = prevManagementFeeAmount + managementFeeAmount;

    const effectivePeriodGross = periodGross + managementFeeAmount;
    const effectivePrevGross = prevGross + prevManagementFeeAmount;
    const cumulativeGross = effectivePrevGross + effectivePeriodGross;

    const deductionsOnFeeOnly = Boolean(isCostPlus && (currentProject as any)?.costPlusTerms?.deductionsOnFeeOnly);
    const dedBasisPeriod = deductionsOnFeeOnly ? managementFeeAmount : effectivePeriodGross;
    const dedBasisPrev = deductionsOnFeeOnly ? prevManagementFeeAmount : effectivePrevGross;
    const dedBasisCum = dedBasisPrev + dedBasisPeriod;

    const retentionPct = currentProject?.goodPerformanceRetentionPercent !== undefined
      ? Number(currentProject.goodPerformanceRetentionPercent)
      : (currentProject?.performanceBondPercent !== undefined ? Number(currentProject.performanceBondPercent) : 10);
    const insurancePct = currentProject?.insurancePercent !== undefined ? Number(currentProject.insurancePercent) : 5;
    const taxPct = currentProject?.isTaxExempt ? 0 : (currentProject?.taxPercent !== undefined ? Number(currentProject.taxPercent) : 3);
    const advanceDedPct = (currentProject as any)?.advancePaymentDeductionPercent !== undefined
      ? Number((currentProject as any).advancePaymentDeductionPercent)
      : (currentProject?.advancePaymentPercent !== undefined ? Number(currentProject.advancePaymentPercent) : 0);
    const vatPct = (currentProject as any)?.includeVat === false ? 0 : ((currentProject as any)?.vatPercent !== undefined ? Number((currentProject as any).vatPercent) : 10);

    // Advance payment recovery capped at total advance paid on contract
    const totalAdvanceGranted = Number(
      currentProject?.advancePaymentAmount ??
      Math.round(((currentProject?.initialBudget || 0) * Number(currentProject?.advancePaymentPercent || 0)) / 100)
    );

    const rawPrevAdvance = applyDedFlag ? Math.round((dedBasisPrev * advanceDedPct) / 100) : 0;
    const rawCumAdvance = applyDedFlag ? Math.round((dedBasisCum * advanceDedPct) / 100) : 0;
    const cappedPrevAdvance = totalAdvanceGranted > 0 ? Math.min(totalAdvanceGranted, rawPrevAdvance) : rawPrevAdvance;
    const cumAdvanceAmortization = totalAdvanceGranted > 0 ? Math.min(totalAdvanceGranted, rawCumAdvance) : rawCumAdvance;
    const advanceDedAmount = applyDedFlag ? Math.max(0, cumAdvanceAmortization - cappedPrevAdvance) : 0;

    const retentionAmount = applyDedFlag ? Math.round((dedBasisPeriod * retentionPct) / 100) : 0;
    const insuranceAmount = applyDedFlag ? Math.round((dedBasisPeriod * insurancePct) / 100) : 0;
    const taxAmount = applyDedFlag ? Math.round((dedBasisPeriod * taxPct) / 100) : 0;
    const totalDeductions = retentionAmount + insuranceAmount + taxAmount + advanceDedAmount;
    const vatAmount = applyVatFlag ? Math.round((dedBasisPeriod * vatPct) / 100) : 0;
    const netPayable = Math.round(effectivePeriodGross - totalDeductions + vatAmount);

    const cumPerformanceBond = applyDedFlag ? Math.round((dedBasisCum * retentionPct) / 100) : 0;
    const cumInsurance = applyDedFlag ? Math.round((dedBasisCum * insurancePct) / 100) : 0;
    const cumWithholdingTax = applyDedFlag ? Math.round((dedBasisCum * taxPct) / 100) : 0;
    const cumTotalDeductions = cumPerformanceBond + cumInsurance + cumWithholdingTax + cumAdvanceAmortization;
    const cumVatAmount = applyVatFlag ? Math.round((dedBasisCum * vatPct) / 100) : 0;
    const cumNetPayable = Math.round(cumulativeGross - cumTotalDeductions + cumVatAmount);

    const totalAdvanceGrantedVal = Number(totalAdvanceGranted || 0);
    const remainingAdvanceBalance = totalAdvanceGrantedVal > 0
      ? Math.max(0, totalAdvanceGrantedVal - cumAdvanceAmortization)
      : 0;
    const totalDedPct = retentionPct + insurancePct + taxPct + advanceDedPct;

    return {
      applyDed: applyDedFlag,
      applyVat: applyVatFlag,
      totalDedPct,
      isCostPlus,
      managementFeePercent,
      managementFeeAmount,
      prevManagementFeeAmount,
      cumManagementFeeAmount,
      effectivePeriodGross: Math.round(effectivePeriodGross),
      effectivePrevGross: Math.round(effectivePrevGross),
      retentionPct,
      insurancePct,
      taxPct,
      advanceDedPct,
      vatPct,
      performanceBondPercent: retentionPct,
      insurancePercent: insurancePct,
      withholdingTaxPercent: taxPct,
      advancePercent: advanceDedPct,
      vatPercent: vatPct,
      totalAdvanceGranted: totalAdvanceGrantedVal,
      remainingAdvanceBalance,
      previousGross: Math.round(prevGross),
      periodGross: Math.round(periodGross),
      cumulativeGross: Math.round(cumulativeGross),
      retentionAmount,
      insuranceAmount,
      taxAmount,
      advanceDedAmount,
      performanceBond: retentionAmount,
      insurance: insuranceAmount,
      withholdingTax: taxAmount,
      advanceAmortization: advanceDedAmount,
      totalDeductions,
      vatAmount,
      netPayable,
      cumPerformanceBond,
      cumInsurance,
      cumWithholdingTax,
      cumAdvanceAmortization,
      cumTotalDeductions,
      cumVatAmount,
      cumNetPayable
    };
  }, [currentProject]);

  // Helper to calculate totals & Cost-Plus fee for a specific statement (History & Sync)
  const getStatementStats = useCallback((statement: CbsStatement) => {
    let currentTotal = 0;
    let weightedProgress = 0;
    let periodFeeSum = 0;
    const isCostPlusProj = currentProject?.contractType === 'COST_PLUS';

    statement.values.forEach(v => {
      const node = projectNodes.find(n => n.id === v.cbsId);
      if (node) {
        const isLeaf = !projectNodes.some(child => child.parentId === node.id);
        if (isLeaf) {
          const effBgt = effectiveDirectBudgets[node.id] ?? cbsCalculatedValues[node.id]?.budget ?? Number(node.budget || 0);
          const effW = cbsCalculatedValues[node.id]?.weightPercent ?? Number(node.weightPercent || 0);
          const val = ((v.currentProgressPercent || 0) / 100) * effBgt;
          const nodeFeePct = isCostPlusProj
            ? resolveCostPlusNodeFeeInfo(node, currentProject).feePercent
            : 0;
          currentTotal += val;
          if (isCostPlusProj) {
            periodFeeSum += (val * nodeFeePct) / 100;
          }
          weightedProgress += ((v.currentProgressPercent || 0) * effW) / 100;
        }
      }
    });

    if (isCostPlusProj) {
      periodFeeSum += computeFixedMonthlyFeeForStmt(statement, currentTotal !== 0);
    }

    return { currentTotal: Math.round(currentTotal), weightedProgress, periodFeeSum };
  }, [projectNodes, cbsCalculatedValues, effectiveDirectBudgets, currentProject, computeFixedMonthlyFeeForStmt]);

  // Stats for the active statement (Details Tab) including previous, cumulative, and statutory deductions
  const stats = useMemo(() => {
    if (!activeStatement || Object.keys(nodeMetrics).length === 0) return {
      previousTotal: 0,
      previousProgress: 0,
      currentTotal: 0,
      totalProgress: 0,
      cumulativeTotal: 0,
      cumulativeProgress: 0,
      contractorTotal: 0,
      contractorProgress: 0,
      consultantTotal: 0,
      consultantProgress: 0,
      employerTotal: 0,
      employerProgress: 0,
      completedMilestonesCount: 0,
      totalLeafCount: 0,
      deductions: computeContractDeductions(0, 0, 0, 0)
    };
    
    let previousTotal = 0;
    let previousWeightedProgress = 0;
    let currentTotal = 0;
    let totalWeightedProgress = 0;
    let contractorTotal = 0;
    let contractorProgress = 0;
    let consultantTotal = 0;
    let consultantProgress = 0;
    let employerTotal = 0;
    let employerProgress = 0;
    let periodFeeSum = 0;
    let prevFeeSum = 0;
    let completedMilestonesCount = 0;
    let totalLeafCount = 0;

    const isCostPlusProj = currentProject?.contractType === 'COST_PLUS';

    projectNodes.forEach(node => {
      const isLeaf = !projectNodes.some(n => n.parentId === node.id);
      if (isLeaf) {
        totalLeafCount += 1;
        const m = nodeMetrics[node.id];
        const effW = cbsCalculatedValues[node.id]?.weightPercent ?? Number(node.weightPercent || 0);
        const nodeFeePct = isCostPlusProj
          ? resolveCostPlusNodeFeeInfo(node, currentProject).feePercent
          : 0;
        if (m) {
          previousTotal += m.prevCumulativeValue || 0;
          previousWeightedProgress += ((m.prevCumulativePercent || 0) * effW) / 100;
          currentTotal += m.currentPeriodValue || 0;
          totalWeightedProgress += ((m.currentPeriodPercent || 0) * effW) / 100;
          contractorTotal += m.contractorValue || 0;
          contractorProgress += ((m.contractorPercent || 0) * effW) / 100;
          consultantTotal += m.consultantValue || 0;
          consultantProgress += ((m.consultantPercent || 0) * effW) / 100;
          employerTotal += m.employerValue || 0;
          employerProgress += ((m.employerPercent || 0) * effW) / 100;

          if (isCostPlusProj) {
            periodFeeSum += ((m.currentPeriodValue || 0) * nodeFeePct) / 100;
            prevFeeSum += ((m.prevCumulativeValue || 0) * nodeFeePct) / 100;
          }
          if ((m.totalCumulativePercent || 0) >= 99.9) {
            completedMilestonesCount += 1;
          }
        }
      }
    });

    if (isCostPlusProj) {
      periodFeeSum += computeFixedMonthlyFeeForStmt(activeStatement, currentTotal !== 0);
      const activeNum = parsePersianInt(activeStatement.number) || 1;
      projectStatements.forEach(ps => {
        const stUp = String(ps.status || '').toUpperCase();
        if (
          ps.id !== activeStatement.id &&
          parsePersianInt(ps.number) < activeNum &&
          stUp !== WorkflowStatus.DRAFT &&
          stUp !== 'DRAFT' &&
          stUp !== WorkflowStatus.REJECTED &&
          stUp !== 'REJECTED'
        ) {
          const psHasAct = (ps.values || []).some(v => Number(v.currentProgressPercent || 0) !== 0);
          prevFeeSum += computeFixedMonthlyFeeForStmt(ps, psHasAct);
        }
      });
    }

    const cumulativeTotal = previousTotal + currentTotal;
    const cumulativeProgress = Math.max(0, previousWeightedProgress + totalWeightedProgress);

    return {
      previousTotal: Math.round(previousTotal),
      previousProgress: previousWeightedProgress,
      currentTotal: Math.round(currentTotal),
      totalProgress: totalWeightedProgress,
      cumulativeTotal: Math.round(cumulativeTotal),
      cumulativeProgress,
      contractorTotal: Math.round(contractorTotal),
      contractorProgress,
      consultantTotal: Math.round(consultantTotal),
      consultantProgress,
      employerTotal: Math.round(employerTotal),
      employerProgress,
      completedMilestonesCount,
      totalLeafCount,
      deductions: computeContractDeductions(currentTotal, previousTotal, periodFeeSum, prevFeeSum, {
        applyDeductions: stmtShowDeductions && activeStatement.applyStatutoryDeductions !== false,
        applyVat: activeStatement.applyVat !== false,
      })
    };
  }, [nodeMetrics, projectNodes, projectStatements, activeStatement, cbsCalculatedValues, computeContractDeductions, computeFixedMonthlyFeeForStmt, currentProject, stmtShowDeductions]);

  // Rich Financial Cover Sheet, Multi-Party Totals, Root Section Breakdown & Active Leaf Items per Statement
  const getCbsStmtFinancialBreakdown = useCallback((statement: CbsStatement, respectGlobalToggle = true) => {
    const targetNum = parsePersianInt(statement.number) || 1;
    const prevStmts = projectStatements.filter(s => {
      const st = String(s.status || '').toUpperCase();
      return (
        s.id !== statement.id &&
        parsePersianInt(s.number) < targetNum &&
        st !== WorkflowStatus.DRAFT &&
        st !== 'DRAFT' &&
        st !== WorkflowStatus.REJECTED &&
        st !== 'REJECTED'
      );
    });

    let prevGross = 0;
    let periodGross = 0;
    let prevFeeSum = 0;
    let periodFeeSum = 0;
    let periodWeightedProg = 0;
    let prevWeightedProg = 0;
    let contractorPeriodGross = 0;
    let consultantPeriodGross = 0;
    let employerPeriodGross = 0;

    const leafPerNodeStats = new Map<string, {
      prevPct: number;
      currPct: number;
      cumPct: number;
      prevVal: number;
      currVal: number;
      cumVal: number;
      budget: number;
      invoiceReference?: string;
      milestoneNote?: string;
    }>();

    const isCostPlusProj = currentProject?.contractType === 'COST_PLUS';
    const resolveLeafFeePct = (node: any): number => {
      if (!isCostPlusProj) return 0;
      return resolveCostPlusNodeFeeInfo(node, currentProject).feePercent;
    };

    projectNodes.forEach(node => {
      const isLeaf = !projectNodes.some(c => c.parentId === node.id);
      if (!isLeaf) return;

      const effBgt = effectiveDirectBudgets[node.id] ?? cbsCalculatedValues[node.id]?.budget ?? Number(node.budget || 0);
      const effW = cbsCalculatedValues[node.id]?.weightPercent ?? Number(node.weightPercent || 0);
      const nodeFeePct = resolveLeafFeePct(node);

      let nPrevPct = 0;
      prevStmts.forEach(ps => {
        const pv = ps.values.find(v => v.cbsId === node.id);
        if (pv) nPrevPct += Number(pv.currentProgressPercent || 0);
      });
      nPrevPct = Math.min(maxCumPctPerNode, Math.max(0, nPrevPct));

      const sv = statement.values.find(v => v.cbsId === node.id);
      const nCurrPct = sv ? Number(sv.currentProgressPercent || 0) : 0;
      const nCumPct = Math.min(maxCumPctPerNode, Math.max(0, nPrevPct + nCurrPct));

      const nContPct = sv?.contractorProgressPercent !== undefined ? Number(sv.contractorProgressPercent) : nCurrPct;
      const nConsPct = sv?.consultantProgressPercent !== undefined ? Number(sv.consultantProgressPercent) : nContPct;
      const nEmpPct = sv?.employerProgressPercent !== undefined ? Number(sv.employerProgressPercent) : nConsPct;

      const nPrevVal = (nPrevPct / 100) * effBgt;
      const nCurrVal = (nCurrPct / 100) * effBgt;
      const nCumVal = (nCumPct / 100) * effBgt;

      prevGross += nPrevVal;
      periodGross += nCurrVal;
      if (isCostPlusProj) {
        prevFeeSum += (nPrevVal * nodeFeePct) / 100;
        periodFeeSum += (nCurrVal * nodeFeePct) / 100;
      }
      prevWeightedProg += (nPrevPct * effW) / 100;
      periodWeightedProg += (nCurrPct * effW) / 100;

      contractorPeriodGross += (nContPct / 100) * effBgt;
      consultantPeriodGross += (nConsPct / 100) * effBgt;
      employerPeriodGross += (nEmpPct / 100) * effBgt;

      leafPerNodeStats.set(node.id, {
        prevPct: nPrevPct,
        currPct: nCurrPct,
        cumPct: nCumPct,
        prevVal: nPrevVal,
        currVal: nCurrVal,
        cumVal: nCumVal,
        budget: effBgt,
        invoiceReference: sv?.invoiceReference,
        milestoneNote: sv?.milestoneNote,
      });
    });

    if (isCostPlusProj) {
      periodFeeSum += computeFixedMonthlyFeeForStmt(statement, periodGross !== 0);
      prevStmts.forEach((ps) => {
        const psHasAct = (ps.values || []).some((v) => Number(v.currentProgressPercent || 0) !== 0);
        prevFeeSum += computeFixedMonthlyFeeForStmt(ps, psHasAct);
      });
    }

    const applyDed = (respectGlobalToggle ? stmtShowDeductions : true) && statement.applyStatutoryDeductions !== false;
    const applyVat = statement.applyVat !== false;

    const baseDeductions = computeContractDeductions(periodGross, prevGross, periodFeeSum, prevFeeSum, {
      applyDeductions: applyDed,
      applyVat,
    });

    const snap = statement.isFinalFrozen ? (statement as any).financialSnapshot : undefined;
    const hasValidSnap = Boolean(
      snap &&
      Number.isFinite(Number(snap.periodGrossAmount)) &&
      Number.isFinite(Number(snap.periodNetPayable))
    );

    const outPrevGross =
      hasValidSnap && Number.isFinite(Number(snap.previousGrossAmount))
        ? Math.round(Number(snap.previousGrossAmount))
        : Math.round(prevGross);
    const outPeriodGross = hasValidSnap
      ? Math.round(Number(snap.periodGrossAmount))
      : Math.round(periodGross);
    const outCumulativeGross =
      hasValidSnap && Number.isFinite(Number(snap.cumulativeGrossAmount))
        ? Math.round(Number(snap.cumulativeGrossAmount))
        : Math.round(prevGross + periodGross);
    const outPeriodProgPct =
      hasValidSnap && Number.isFinite(Number(snap.periodProgressPercent))
        ? Number(snap.periodProgressPercent)
        : periodWeightedProg;
    const outCumProgPct =
      hasValidSnap && Number.isFinite(Number(snap.cumulativeProgressPercent))
        ? Number(snap.cumulativeProgressPercent)
        : Math.max(0, prevWeightedProg + periodWeightedProg);

    const deductions = hasValidSnap
      ? (() => {
          const snapMgmtFee = Number.isFinite(Number(snap.managementFeeAmount))
            ? Math.round(Number(snap.managementFeeAmount))
            : baseDeductions.managementFeeAmount;
          const snapEffPeriodGross = outPeriodGross + (baseDeductions.isCostPlus ? snapMgmtFee : 0);
          const rawPerf = snap.periodRetention ?? snap.performanceBondAmount;
          const rawIns = snap.periodInsurance ?? snap.insuranceAmount;
          const rawTax = snap.periodTax ?? snap.withholdingTaxAmount;
          const rawAdv = snap.periodAdvanceRecovery ?? snap.advanceAmortizationAmount;
          const rawTotDed = snap.periodTotalDeductions ?? snap.totalDeductions;
          const rawVat = snap.periodVat ?? snap.vatAmount;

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
          const snapNet = Math.round(Number(snap.periodNetPayable));

          const prevPerf = Math.max(0, baseDeductions.cumPerformanceBond - baseDeductions.performanceBond);
          const prevIns = Math.max(0, baseDeductions.cumInsurance - baseDeductions.insurance);
          const prevTax = Math.max(0, baseDeductions.cumWithholdingTax - baseDeductions.withholdingTax);
          const prevAdv = Math.max(0, baseDeductions.cumAdvanceAmortization - baseDeductions.advanceAmortization);
          const prevVat = Math.max(0, baseDeductions.cumVatAmount - baseDeductions.vatAmount);
          const prevNet = baseDeductions.cumNetPayable - baseDeductions.netPayable;

          const rPerf = snap.rates?.performanceBondPercent ?? baseDeductions.performanceBondPercent;
          const rIns = snap.rates?.insurancePercent ?? baseDeductions.insurancePercent;
          const rTax = snap.rates?.withholdingTaxPercent ?? baseDeductions.withholdingTaxPercent;
          const rAdv = snap.rates?.advancePercent ?? baseDeductions.advancePercent;
          const rVat = snap.rates?.vatPercent ?? baseDeductions.vatPercent;
          const rMgmt = snap.rates?.managementFeePercent ?? baseDeductions.managementFeePercent;

          const snapPrevMgmtFee = Number.isFinite(Number(snap.prevManagementFeeAmount))
            ? Math.round(Number(snap.prevManagementFeeAmount))
            : baseDeductions.prevManagementFeeAmount;
          const snapCumMgmtFee = Number.isFinite(Number(snap.cumulativeManagementFeeAmount))
            ? Math.round(Number(snap.cumulativeManagementFeeAmount))
            : snapPrevMgmtFee + snapMgmtFee;
          const snapCumEffGross = Number.isFinite(Number(snap.cumulativeEffectiveGrossAmount))
            ? Math.round(Number(snap.cumulativeEffectiveGrossAmount))
            : baseDeductions.effectivePrevGross + snapEffPeriodGross;

          return {
            ...baseDeductions,
            applyDed: snap.applyStatutoryDeductions !== undefined ? Boolean(snap.applyStatutoryDeductions) : baseDeductions.applyDed,
            applyVat: snap.applyVat !== undefined ? Boolean(snap.applyVat) : baseDeductions.applyVat,
            totalDedPct: rPerf + rIns + rTax + rAdv,
            managementFeePercent: rMgmt,
            managementFeeAmount: snapMgmtFee,
            prevManagementFeeAmount: snapPrevMgmtFee,
            cumManagementFeeAmount: snapCumMgmtFee,
            effectivePeriodGross: snapEffPeriodGross,
            previousGross: outPrevGross,
            periodGross: outPeriodGross,
            cumulativeGross: snapCumEffGross,
            retentionPct: rPerf,
            insurancePct: rIns,
            taxPct: rTax,
            advanceDedPct: rAdv,
            vatPct: rVat,
            performanceBondPercent: rPerf,
            insurancePercent: rIns,
            withholdingTaxPercent: rTax,
            advancePercent: rAdv,
            vatPercent: rVat,
            retentionAmount: snapPerf,
            insuranceAmount: snapIns,
            taxAmount: snapTax,
            advanceDedAmount: snapAdv,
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
            remainingAdvanceBalance:
              baseDeductions.totalAdvanceGranted > 0
                ? Math.max(0, baseDeductions.totalAdvanceGranted - (prevAdv + snapAdv))
                : 0,
          };
        })()
      : baseDeductions;

    // Build Root Chapters / Level-0 Sections Summary
    const collectLeafIds = (pid: string): string[] => {
      const ch = projectNodes.filter(c => c.parentId === pid);
      if (ch.length === 0) return [pid];
      return ch.flatMap(c => collectLeafIds(c.id));
    };

    const rootChapters = projectNodes
      .filter(n => !n.parentId)
      .map(root => {
        const effRootBudget = effectiveDirectBudgets[root.id] ?? cbsCalculatedValues[root.id]?.budget ?? Number(root.budget || 0);
        const effRootWeight = cbsCalculatedValues[root.id]?.weightPercent ?? Number(root.weightPercent || 0);
        const leafIds = collectLeafIds(root.id);
        let rootPrev = 0;
        let rootCurr = 0;
        let activeLeafCount = 0;
        leafIds.forEach(lid => {
          const st = leafPerNodeStats.get(lid);
          if (st) {
            rootPrev += st.prevVal;
            rootCurr += st.currVal;
            if (st.currPct !== 0) activeLeafCount += 1;
          }
        });
        const rootCum = rootPrev + rootCurr;
        return {
          id: root.id,
          code: root.code,
          title: root.title,
          budget: Math.round(effRootBudget),
          weightPercent: Number(effRootWeight.toFixed(2)),
          totalLeafCount: leafIds.length,
          activeLeafCount,
          prevAmount: Math.round(rootPrev),
          periodAmount: Math.round(rootCurr),
          cumulativeAmount: Math.round(rootCum),
          periodPct: effRootBudget > 0 ? (rootCurr / effRootBudget) * 100 : 0,
          cumulativePct: effRootBudget > 0 ? Math.max(0, (rootCum / effRootBudget) * 100) : 0,
        };
      });

    // Active Leaf Items in this Period (including negative rectification items)
    const activeLeafItems = projectNodes
      .filter(node => !projectNodes.some(c => c.parentId === node.id))
      .map(node => {
        const st = leafPerNodeStats.get(node.id);
        if (!st || st.currPct === 0) return null;
        return {
          id: node.id,
          code: node.code,
          title: node.title,
          unit: node.unit || 'واحد',
          budget: Math.round(st.budget),
          prevPercent: st.prevPct,
          periodPercent: st.currPct,
          cumulativePercent: st.cumPct,
          periodAmount: Math.round(st.currVal),
          milestoneCondition: node.milestoneCondition,
          invoiceReference: st.invoiceReference,
          milestoneNote: st.milestoneNote,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    return {
      previousGross: outPrevGross,
      periodGross: outPeriodGross,
      cumulativeGross: outCumulativeGross,
      effectivePrevGross: deductions.effectivePrevGross,
      effectivePeriodGross: deductions.effectivePeriodGross,
      effectiveCumulativeGross: deductions.cumulativeGross,
      contractorPeriodGross: Math.round(contractorPeriodGross),
      consultantPeriodGross: Math.round(consultantPeriodGross),
      employerPeriodGross: Math.round(employerPeriodGross),
      periodProgressPct: outPeriodProgPct,
      cumulativeProgressPct: outCumProgPct,
      applyDed: deductions.applyDed,
      applyVat: deductions.applyVat,
      deductions,
      rootChapters,
      activeLeafItems,
    };
  }, [projectStatements, currentProject, projectNodes, cbsCalculatedValues, effectiveDirectBudgets, maxCumPctPerNode, computeFixedMonthlyFeeForStmt, computeContractDeductions, stmtShowDeductions]);

  // Real-time summary statistics for the history section (strictly excluding DRAFT & REJECTED; certified preferred)
  const historyStats = useMemo(() => {
    const rootNodes = projectNodes.filter(n => !n.parentId);
    const calculatedBudget = rootNodes.reduce((sum, n) => sum + (cbsCalculatedValues[n.id]?.budget ?? Number(n.budget || 0)), 0);
    const totalContract = calculatedBudget > 0 ? calculatedBudget : (currentProject?.initialBudget || 0);

    const countableStatements = projectStatements.filter(s => {
      const st = String(s.status || '').toUpperCase();
      return st !== WorkflowStatus.DRAFT && st !== 'DRAFT' && st !== WorkflowStatus.REJECTED && st !== 'REJECTED';
    });
    const certifiedOnly = countableStatements.filter(s =>
      Boolean(
        s.isFinalFrozen ||
          s.status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          (s.status as any) === 'APPROVED_BY_EMPLOYER' ||
          (s.status as any) === 'APPROVED' ||
          (s.status as any) === 'PAID'
      )
    );
    const effectiveList = certifiedOnly.length > 0 ? certifiedOnly : countableStatements;

    let cumulativeAmount = 0;
    let totalManagementFee = 0;
    effectiveList.forEach(s => {
      const snap = s.isFinalFrozen ? (s as any).financialSnapshot : null;
      if (snap && Number.isFinite(Number(snap.periodGrossAmount))) {
        cumulativeAmount += Number(snap.periodGrossAmount);
        totalManagementFee += Number(snap.managementFeeAmount || 0);
      } else {
        const { currentTotal, periodFeeSum } = getStatementStats(s);
        cumulativeAmount += currentTotal;
        totalManagementFee += periodFeeSum;
      }
    });

    const overallProgress = totalContract > 0 ? Math.min(100, (cumulativeAmount / totalContract) * 100) : 0;
    const remainingAmount = Math.max(0, totalContract - cumulativeAmount);

    const sortedAll = [...projectStatements].sort((a, b) => parsePersianInt(b.number) - parsePersianInt(a.number));
    const sortedCountable = [...countableStatements].sort((a, b) => parsePersianInt(b.number) - parsePersianInt(a.number));
    const latestStmt = sortedCountable[0] || sortedAll[0] || null;
    const latestBreakdown = latestStmt ? getCbsStmtFinancialBreakdown(latestStmt, true) : null;

    const byWorkflow = {
      APPROVED: projectStatements.filter(s =>
        Boolean(s.isFinalFrozen || s.status === WorkflowStatus.APPROVED_BY_EMPLOYER || (s.status as any) === 'APPROVED' || (s.status as any) === 'PAID')
      ).length,
      IN_REVIEW: projectStatements.filter(s => {
        const st = String(s.status || '').toUpperCase();
        return !s.isFinalFrozen && st !== 'DRAFT' && st !== 'REJECTED' && st !== 'APPROVED_BY_EMPLOYER' && st !== 'APPROVED' && st !== 'PAID';
      }).length,
      DRAFT: projectStatements.filter(s => {
        const st = String(s.status || '').toUpperCase();
        return !st || st === 'DRAFT' || st === 'REJECTED';
      }).length,
    };

    // Pending daily-report/field transfers for this project
    const pendingDailyTransfers = sentTransfers.filter(
      (t: any) => String(t.projectId) === String(selectedProjectId) && t.status === 'SENT'
    );
    const pendingTransfersCount = pendingDailyTransfers.length;

    // Completed milestones / leaf items across countable statements
    const leafNodesList = projectNodes.filter(n => !projectNodes.some(c => c.parentId === n.id));
    let completedLeavesCount = 0;
    leafNodesList.forEach(ln => {
      let sumPct = 0;
      countableStatements.forEach(cs => {
        const v = cs.values.find(x => x.cbsId === ln.id);
        if (v) sumPct += Number(v.currentProgressPercent || 0);
      });
      if (sumPct >= 99.9) completedLeavesCount += 1;
    });

    return {
      totalContract,
      cumulativeAmount,
      totalManagementFee: Math.round(totalManagementFee),
      overallProgress,
      remainingAmount,
      latestStmt,
      latestBreakdown,
      byWorkflow,
      totalCount: projectStatements.length,
      pendingTransfersCount,
      completedLeavesCount,
      totalLeavesCount: leafNodesList.length,
    };
  }, [projectNodes, currentProject, projectStatements, cbsCalculatedValues, getStatementStats, getCbsStmtFinancialBreakdown, sentTransfers, selectedProjectId]);

  const filteredProjectStatements = useMemo(() => {
    const q = listSearchTerm.trim().toLowerCase();
    return [...projectStatements]
      .filter(s => {
        if (listTypeFilter !== 'ALL' && (s.statementType || 'INTERIM') !== listTypeFilter) return false;
        if (listStatusFilter !== 'ALL') {
          const st = String(WorkflowService.getStatus(s as any) || s.status || '').toUpperCase();
          const isApp = Boolean(s.isFinalFrozen || st === 'APPROVED_BY_EMPLOYER' || st === 'APPROVED' || st === 'PAID');
          const isRej = st === 'REJECTED';
          const isDrf = st === 'DRAFT' || !st;
          if (listStatusFilter === 'APPROVED' && !isApp) return false;
          if (listStatusFilter === 'DRAFT' && !isDrf) return false;
          if (listStatusFilter === 'REJECTED' && !isRej) return false;
          if (listStatusFilter === 'IN_REVIEW' && (isApp || isDrf || isRej)) return false;
        }
        if (q) {
          const hay = `${s.number} ${s.description || ''} ${s.startDate || ''} ${s.endDate || ''} ${s.date || ''} ${s.assigneeName || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => parsePersianInt(b.number) - parsePersianInt(a.number));
  }, [projectStatements, listSearchTerm, listTypeFilter, listStatusFilter]);

  const summaryStats = useMemo(() => ({
    contractTotal: historyStats.totalContract,
    prevGrossValue: stats.previousTotal,
    grossValueThisPeriod: stats.currentTotal,
    cumulativeGrossValue: stats.cumulativeTotal,
    weightedProgressThisPeriod: stats.totalProgress,
    cumulativeWeightedProgress: stats.cumulativeProgress,
    contractorGrossValue: stats.contractorTotal,
    consultantGrossValue: stats.consultantTotal,
    employerGrossValue: stats.employerTotal,
    completedMilestonesCount: stats.completedMilestonesCount,
    totalLeafCount: stats.totalLeafCount,
    deductions: stats.deductions
  }), [historyStats, stats]);

  // QC Readiness Map per CBS/Milestone/Cost-Center node (CBS, Lump-Sum Milestone Gate & Cost-Plus Non-Reimbursable Rework)
  const qcGateMap = useMemo(() => {
    const map: Record<string, { approvedRfis: number; pendingRfis: number; pendingHoldPoints: number; openNcrs: number; nonReimbursableRework: number }> = {};
    const pInsps = qcInspections.filter((i: any) => String(i.projectId) === String(selectedProjectId));
    const pNcrs = qcNcrs.filter((n: any) => String(n.projectId) === String(selectedProjectId));
    const norm = (v?: string) => String(v || '').trim().toLowerCase();

    projectNodes.forEach((node) => {
      const nCode = norm(node.code);
      const nId = norm(node.id);
      const nTitle = norm(node.title);

      const matchesNode = (rec: any) => {
        const keys = [rec.wbsCode, rec.cbsCode, rec.cbsId, rec.cbsNodeId, rec.itemCode, rec.activityCode].map(norm).filter(Boolean);
        if (keys.some((k) => (nCode && k === nCode) || (nId && k === nId))) return true;
        const locOrTitle = norm(`${rec.title || ''} ${rec.location || ''} ${rec.subject || ''}`);
        return Boolean(nCode && nCode.length >= 2 && locOrTitle.includes(nCode)) || Boolean(nTitle && nTitle.length >= 4 && locOrTitle.includes(nTitle));
      };

      const matchingInsps = pInsps.filter(matchesNode);
      const matchingNcrs = pNcrs.filter(matchesNode);

      const isApprovedInsp = (i: any) => {
        const st = String(i.status || '').toUpperCase();
        return st === 'APPROVED' || st === 'PASSED' || st === 'APPROVED_BY_CONSULTANT' || st === 'APPROVED_BY_EMPLOYER' || Boolean(i.isFinalFrozen);
      };

      const approvedRfis = matchingInsps.filter(isApprovedInsp).length;
      const pendingRfis = matchingInsps.length - approvedRfis;
      const pendingHoldPoints = matchingInsps.filter(
        (i: any) => (i.itpPointType === 'HOLD' || i.inspectionPointType === 'HOLD_POINT') && !isApprovedInsp(i)
      ).length;
      const openNcrs = matchingNcrs.filter((n: any) => {
        const st = String(n.status || '').toUpperCase();
        return st !== 'CLOSED' && st !== 'RESOLVED' && st !== 'VERIFIED' && st !== 'APPROVED_BY_EMPLOYER' && !n.isFinalFrozen;
      }).length;
      const nonReimbursableRework = matchingNcrs
        .filter((n: any) => !n.isReimbursableInCostPlus)
        .reduce((sum: number, n: any) => sum + Number(n.financialImpactAmount || 0), 0);

      map[node.id] = { approvedRfis, pendingRfis, pendingHoldPoints, openNcrs, nonReimbursableRework };
    });

    return map;
  }, [projectNodes, qcInspections, qcNcrs, selectedProjectId]);

  const projectNonReimbursableReworkTotal = useMemo(() => {
    return qcNcrs
      .filter((n: any) => String(n.projectId) === String(selectedProjectId) && !n.isReimbursableInCostPlus)
      .reduce((sum: number, n: any) => sum + Number(n.financialImpactAmount || 0), 0);
  }, [qcNcrs, selectedProjectId]);

  const activeClaimedQcSummary = useMemo(() => {
    let claimedWithOpenNcr = 0;
    let totalOpenNcrsOnClaimed = 0;
    let totalPendingHoldPointsOnClaimed = 0;
    let claimedReadyRfi = 0;

    if (!activeStatement) return { claimedWithOpenNcr, totalOpenNcrsOnClaimed, totalPendingHoldPointsOnClaimed, claimedReadyRfi };
    activeStatement.values.forEach((v) => {
      if ((v.currentProgressPercent || 0) > 0) {
        const g = qcGateMap[v.cbsId];
        if (g) {
          if (g.openNcrs > 0) {
            claimedWithOpenNcr += 1;
            totalOpenNcrsOnClaimed += g.openNcrs;
          }
          totalPendingHoldPointsOnClaimed += g.pendingHoldPoints;
          if (g.approvedRfis > 0) {
            claimedReadyRfi += 1;
          }
        }
      }
    });
    return { claimedWithOpenNcr, totalOpenNcrsOnClaimed, totalPendingHoldPointsOnClaimed, claimedReadyRfi };
  }, [activeStatement, qcGateMap]);

  // Cost-Plus MRS Invoiced Vouchers & Ceiling / Revolving Fund metrics
  const costPlusClaimedInvoiceMap = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    if (currentProject?.contractType !== 'COST_PLUS') return map;
    const activeId = String(activeStatement?.id || '').trim();
    projectStatements.forEach((st) => {
      if (!st || (st as any).isArchived) return;
      if (activeId && String(st.id).trim() === activeId) return;
      const statusUpper = String(st.status || '').trim().toUpperCase();
      if (statusUpper === WorkflowStatus.REJECTED || statusUpper === 'REJECTED') return;
      (st.values || []).forEach((v) => {
        if (Math.abs(Number(v.currentProgressPercent || 0)) <= 0.0001) return;
        const rawRef = String(v.invoiceReference || '').trim();
        if (!rawRef) return;
        rawRef
          .split(/[,،;|\n]+/)
          .map((tok) => normalizeInvoiceRef(tok))
          .filter(Boolean)
          .forEach((normTok) => {
            if (!map[normTok]) {
              map[normTok] = String(st.number || st.id);
            }
          });
      });
    });
    return map;
  }, [currentProject?.contractType, projectStatements, activeStatement?.id]);

  const costPlusVouchers = useMemo(() => {
    const activeId = String(activeStatement?.id || '').trim();
    return mrsRecords
      .filter((m: any) => m && !m.isArchived && String(m.projectId) === String(selectedProjectId))
      .filter((m: any) => isMaterialDocApproved(m) && !isMaterialDocRejected(m))
      .filter((m: any) => m.supplySource !== 'EMPLOYER_FREE_ISSUE')
      .filter((m: any) => {
        const qc = String(m.qcStatus || '').toUpperCase();
        return qc !== 'REJECTED' && qc !== 'PENDING_LAB';
      })
      .filter((m: any) => m.hasInvoiceVoucher || m.invoiceNumber)
      .filter((m: any) => {
        const linked = String(m.linkedStatementId || '').trim();
        if (linked && (!activeId || linked !== activeId)) return false;
        const normRef = normalizeInvoiceRef(m.invoiceNumber || m.serialNumber || m.id);
        if (normRef && costPlusClaimedInvoiceMap[normRef]) return false;
        return true;
      })
      .map((m: any) => {
        const ref = m.invoiceNumber || m.serialNumber || m.id;
        const vendor = m.supplierName ? ` — ${m.supplierName}` : '';
        const amt = m.invoiceAmount ? ` (${Number(m.invoiceAmount).toLocaleString('fa-IR')} ${activeCurrency})` : '';
        return {
          code: String(ref),
          label: `${ref}${vendor}${amt}`,
        };
      });
  }, [mrsRecords, selectedProjectId, activeCurrency, activeStatement?.id, costPlusClaimedInvoiceMap]);

  const costPlusUnbilledMrsSummary = useMemo(() => {
    if (currentProject?.contractType !== 'COST_PLUS' || !selectedProjectId) return null;
    const realActiveId =
      activeStatement?.id && activeStatement.id !== 'TEMP_DRAFT' ? activeStatement.id : undefined;
    return extractCostPlusReimbursableMrsForStatement({
      projectId: selectedProjectId,
      project: currentProject,
      mrsList: mrsRecords,
      cbsNodes: projectNodes,
      alreadyClaimedInvoiceRefs: new Set(Object.keys(costPlusClaimedInvoiceMap)),
      statementId: realActiveId,
    });
  }, [currentProject?.contractType, selectedProjectId, mrsRecords, projectNodes, costPlusClaimedInvoiceMap, activeStatement?.id]);

  const costPlusCeilingMetrics = useMemo(() => {
    const terms: any = (currentProject as any)?.costPlusTerms || {};
    const revolvingFund = Number(terms.revolvingFundAmount || 0);
    const revolvingFundReplenishPercent = Number(terms.revolvingFundReplenishPercent ?? 70);
    const effectiveGmp = resolveEffectiveGmpCeiling(currentProject);
    const ceilingBudget =
      effectiveGmp > 0
        ? effectiveGmp
        : Number(terms.estimatedCeiling || terms.maxCostCeiling || currentProject?.initialBudget || historyStats.totalContract || 0);
    const cumWithFee = summaryStats.deductions.cumulativeGross || 0;
    const consumedPct = ceilingBudget > 0 ? (cumWithFee / ceilingBudget) * 100 : 0;
    const periodDirectCost = Math.max(0, Number(summaryStats.grossValueThisPeriod || 0));
    const unbilledRevolvingMrsCost = Math.max(0, Number(costPlusUnbilledMrsSummary?.revolvingFundDirectCost || 0));
    const unbilledEligibleMrsCount = Number(costPlusUnbilledMrsSummary?.eligibleCount || 0);
    const effectiveRevolvingUsageCost = Math.max(periodDirectCost, unbilledRevolvingMrsCost);
    const revolvingUsagePct = revolvingFund > 0 ? (effectiveRevolvingUsageCost / revolvingFund) * 100 : 0;
    const needsRevolvingReplenishment =
      revolvingFund > 0 && revolvingUsagePct >= revolvingFundReplenishPercent;
    return {
      revolvingFund,
      revolvingFundReplenishPercent,
      revolvingUsagePct,
      unbilledRevolvingMrsCost,
      unbilledEligibleMrsCount,
      needsRevolvingReplenishment,
      deductionsOnFeeOnly: Boolean(terms.deductionsOnFeeOnly),
      ceilingBudget,
      hasGmpCeiling: effectiveGmp > 0,
      cumWithFee,
      consumedPct,
      isWarning90: consumedPct >= 90 && consumedPct <= 100,
      isOverCeiling: consumedPct > 100,
    };
  }, [currentProject, historyStats.totalContract, summaryStats.deductions.cumulativeGross, summaryStats.grossValueThisPeriod, costPlusUnbilledMrsSummary]);

  const costPlusMissingVoucherCount = useMemo(() => {
    if (currentProject?.contractType !== 'COST_PLUS' || !activeStatement) return 0;
    const parentIds = new Set(projectNodes.map((n) => n.parentId).filter(Boolean));
    let missing = 0;
    (activeStatement.values || []).forEach((v) => {
      if (parentIds.has(v.cbsId)) return;
      if ((v.currentProgressPercent || 0) > 0 && !String(v.invoiceReference || '').trim()) {
        missing += 1;
      }
    });
    return missing;
  }, [currentProject?.contractType, activeStatement, projectNodes]);

  const isCbsStmtCertified = useCallback((s?: CbsStatement | null): boolean => {
    if (!s) return false;
    const st = String(s.status || '').trim().toUpperCase();
    return Boolean(
      s.isFinalFrozen ||
        st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
        st === 'APPROVED_BY_EMPLOYER' ||
        st === 'APPROVED' ||
        st === 'PAID'
    );
  }, []);

  const findPriorUnapprovedCbsStatement = useCallback(
    (targetNum: number, excludeId?: string): CbsStatement | undefined => {
      return projectStatements.find((s) => {
        if (!s || (s as any).isArchived) return false;
        if (excludeId && s.id === excludeId) return false;
        const st = String(s.status || WorkflowStatus.DRAFT).trim().toUpperCase();
        if (st === WorkflowStatus.REJECTED || st === 'REJECTED') return false;
        const num = parsePersianInt(s.number);
        if (num > 0 && targetNum > 0 && num < targetNum) {
          return !isCbsStmtCertified(s);
        }
        return false;
      });
    },
    [projectStatements, isCbsStmtCertified]
  );

  const canToggleFinancialFlags = useCallback(
    (stmt?: CbsStatement | null): boolean => {
      if (!stmt || !currentUser) return false;
      if (stmt.isFinalFrozen) return false;
      const st = String(stmt.status || WorkflowStatus.DRAFT).trim().toUpperCase();
      if (st === WorkflowStatus.APPROVED_BY_EMPLOYER || st === 'APPROVED_BY_EMPLOYER' || st === 'PAID') {
        return false;
      }
      if (currentUser.role === 'SYSTEM_ADMIN') return true;
      const userOrgType = currentUser.orgId ? SystemAdminService.getOrganization(currentUser.orgId)?.type : undefined;
      if (userOrgType === OrganizationType.EMPLOYER) {
        return st === WorkflowStatus.SENT_TO_EMPLOYER || st === WorkflowStatus.IN_EMPLOYER_REVIEW || st === WorkflowStatus.APPROVED_BY_CONSULTANT;
      }
      if (st === WorkflowStatus.DRAFT || st === 'DRAFT' || st === WorkflowStatus.REJECTED || st === 'REJECTED') {
        return userOrgType === OrganizationType.CONTRACTOR || stmt.createdById === currentUser.id;
      }
      return false;
    },
    [currentUser]
  );

  const isEditable = useMemo(() => {
    if (!activeStatement || !currentUser) return false;
    if (activeStatement.isFinalFrozen) return false;
    const st = String(activeStatement.status || WorkflowStatus.DRAFT).toUpperCase();
    if (st === WorkflowStatus.APPROVED_BY_EMPLOYER || st === 'APPROVED_BY_EMPLOYER' || st === 'PAID') return false;

    if (currentUser.role === 'SYSTEM_ADMIN') return true;

    const userOrg = currentUser.orgId ? SystemAdminService.getOrganization(currentUser.orgId) : null;
    const userOrgType = userOrg?.type;

    // Verify user belongs to one of this contract's assigned organizations when orgIds are bound
    const resolvedOrgs = currentProject
      ? SystemAdminService.resolveProjectParticipatingOrgs(currentProject)
      : null;
    const assignedOrgIds = [
      currentProject?.contractorOrgId,
      currentProject?.consultantOrgId,
      currentProject?.employerOrgId,
      resolvedOrgs?.contractorOrg?.id,
      resolvedOrgs?.consultantOrg?.id,
      resolvedOrgs?.employerOrg?.id,
    ].filter(Boolean) as string[];
    if (assignedOrgIds.length > 0 && currentUser.orgId && !assignedOrgIds.includes(currentUser.orgId)) {
      return false;
    }

    if (activeStatementId === 'TEMP_DRAFT') {
      return userOrgType === OrganizationType.CONTRACTOR || activeStatement.createdById === currentUser.id;
    }

    // Strict workflow stage matching per organization role
    const isContractorStage =
      st === WorkflowStatus.DRAFT ||
      st === 'DRAFT' ||
      st === WorkflowStatus.IN_REVIEW ||
      st === 'IN_REVIEW' ||
      st === WorkflowStatus.APPROVED_INTERNAL ||
      st === 'APPROVED_INTERNAL' ||
      (st as string) === 'RETURNED' ||
      st === WorkflowStatus.REJECTED ||
      st === 'REJECTED';

    const isConsultantStage =
      st === WorkflowStatus.SENT_TO_CONSULTANT ||
      st === 'SENT_TO_CONSULTANT' ||
      st === WorkflowStatus.IN_CONSULTANT_REVIEW ||
      st === 'IN_CONSULTANT_REVIEW';

    const isEmployerStage =
      st === WorkflowStatus.SENT_TO_EMPLOYER ||
      st === 'SENT_TO_EMPLOYER' ||
      st === WorkflowStatus.IN_EMPLOYER_REVIEW ||
      st === 'IN_EMPLOYER_REVIEW' ||
      st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
      st === 'APPROVED_BY_CONSULTANT';

    if (isContractorStage) {
      return userOrgType === OrganizationType.CONTRACTOR || activeStatement.assigneeId === currentUser.id;
    }
    if (isConsultantStage) {
      return userOrgType === OrganizationType.CONSULTANT;
    }
    if (isEmployerStage) {
      return userOrgType === OrganizationType.EMPLOYER;
    }

    return activeStatement.assigneeId === currentUser.id;
  }, [activeStatement, currentUser, activeStatementId, currentProject]);

  // Determine role key from user title and organization (authoritative via HR dossier)
  const getRoleKeyForUser = useCallback((user: any): string => {
    if (!user) return 'contractor_tech';
    return HRService.getUserHRProfile(user).roleKey;
  }, []);

  const filterWorkflowUsers = useCallback((users: SystemUser[], targetUser?: SystemUser | null) => {
    const userToEvaluate = targetUser !== undefined ? targetUser : currentUser;
    if (!userToEvaluate) return users;
    
    const isCurrentUser = (u: SystemUser) =>
      u.id === userToEvaluate.id ||
      (userToEvaluate.username && u.username === userToEvaluate.username);

    const isSystemAdmin = userToEvaluate.role === 'SYSTEM_ADMIN';
    if (isSystemAdmin) {
      return users.filter(u => u.id !== 'admin' && !isCurrentUser(u));
    }

    const ut = (userToEvaluate.jobTitle || "").trim();
    const ul = (userToEvaluate.jobLevel || "").trim();
    
    const isCurrentUserPM = userToEvaluate.role === 'ORG_ADMIN' || ut.includes('مدیر پروژه') || ul.includes('مدیر پروژه') || userToEvaluate.username === 'e-pm' || userToEvaluate.id === 'e-pm';
    const isCurrentUserWorkshopManager = ut.includes('سرپرست کارگاه') || ul.includes('سرپرست کارگاه');
    
    const isExpertOrUnitSupervisor = (
      ut.includes("کارشناس") || ul.includes("کارشناس") ||
      ut.includes("سرپرست واحد") || ul.includes("سرپرست واحد")
    );

    return users.filter(u => {
      if (u.id === 'admin') return false;
      if (isCurrentUser(u)) return false;
      
      const isSameOrg = u.orgId === userToEvaluate.orgId;
      const isTargetPM = u.role === 'ORG_ADMIN' || (u.jobTitle || '').includes('مدیر پروژه') || (u.jobLevel || '').includes('مدیر پروژه') || u.username === 'e-pm' || u.id === 'e-pm';
      const isTargetWorkshopManager = (u.jobTitle || '').includes('سرپرست کارگاه') || (u.jobLevel || '').includes('سرپرست کارگاه');

      // Rule: In all organizations, except for the Workshop Manager, no other users should see the Project Manager in the recipient section.
      // Exception: Project Managers sending to another organization must see the other organization's Project Manager.
      if (isTargetPM && !isCurrentUserWorkshopManager && !(isCurrentUserPM && !isSameOrg)) {
        return false;
      }

      if (isSameOrg) {
        if (isExpertOrUnitSupervisor) {
          // Experts and Unit Supervisors see all users of their organization except the Project Manager
          return !isTargetPM;
        }
        if (isCurrentUserPM || isCurrentUserWorkshopManager) {
          // Workshop Managers and Project Managers see all users of their organization
          return true;
        }
        // Fallback for same-organization
        return !isTargetPM;
      } else {
        // Cross-organization visibility (only for Project Managers and Workshop Managers)
        if (isCurrentUserPM || isCurrentUserWorkshopManager) {
          // They can see PMs and Workshop Managers of other organizations to route workflows
          return isTargetPM || isTargetWorkshopManager;
        }
        return false;
      }
    });
  }, [currentUser]);

  const eligibleUsers = useMemo(() => {
    if (!workflowActionType || !currentUser) return [];

    const allSystemUsers = SystemAdminService.getUsers().filter(u => u.isActive);
    const orgs = SystemAdminService.getOrganizations();
    const resolvedOrgs = currentProject
      ? SystemAdminService.resolveProjectParticipatingOrgs(currentProject)
      : null;
    const isSystemAdmin = currentUser.role === 'SYSTEM_ADMIN';

    if (
      workflowActionType === "SUBMIT" ||
      workflowActionType === "REASSIGN" ||
      workflowActionType === "APPROVE" ||
      workflowActionType === "REJECT" ||
      workflowActionType === "FINAL_APPROVE" ||
      workflowActionType === "UNFREEZE_BY_VARIATION"
    ) {
      let users = allSystemUsers;
      if (!isSystemAdmin) {
        users = users.filter(u => u.orgId === currentUser.orgId);
      }
      return filterWorkflowUsers(users, currentUser);
    } else if (
      workflowActionType === "SEND_TO_CONSULTANT" ||
      workflowActionType === "RETURN_TO_CONSULTANT"
    ) {
      if (isSystemAdmin) {
        return filterWorkflowUsers(allSystemUsers, currentUser);
      } else {
        const consultantOrg =
          resolvedOrgs?.consultantOrg ||
          (currentProject?.consultantOrgId ? orgs.find(o => o.id === currentProject.consultantOrgId) : undefined) ||
          orgs.find(o => o.type === OrganizationType.CONSULTANT);
        if (consultantOrg) {
          const users = allSystemUsers.filter(u => u.orgId === consultantOrg.id);
          return filterWorkflowUsers(users, currentUser);
        }
      }
    } else if (workflowActionType === "SEND_TO_EMPLOYER") {
      if (isSystemAdmin) {
        return filterWorkflowUsers(allSystemUsers, currentUser);
      } else {
        const employerOrg =
          resolvedOrgs?.employerOrg ||
          (currentProject?.employerOrgId ? orgs.find(o => o.id === currentProject.employerOrgId) : undefined) ||
          orgs.find(o => o.type === OrganizationType.EMPLOYER);
        if (employerOrg) {
          const users = allSystemUsers.filter(u => u.orgId === employerOrg.id);
          return filterWorkflowUsers(users, currentUser);
        }
      }
    } else if (workflowActionType === "RETURN_TO_CONTRACTOR") {
      if (isSystemAdmin) {
        return filterWorkflowUsers(allSystemUsers, currentUser);
      } else {
        const targetOrgId = workflowItem?.ownerOrgId;
        const contractorOrg =
          (targetOrgId ? orgs.find(o => o.id === targetOrgId) : undefined) ||
          resolvedOrgs?.contractorOrg ||
          (currentProject?.contractorOrgId ? orgs.find(o => o.id === currentProject.contractorOrgId) : undefined) ||
          orgs.find(o => o.type === OrganizationType.CONTRACTOR);
        if (contractorOrg) {
          const users = allSystemUsers.filter(u => u.orgId === contractorOrg.id);
          return filterWorkflowUsers(users, currentUser);
        }
      }
    }

    return [];
  }, [workflowActionType, workflowItem, currentUser, currentProject, filterWorkflowUsers]);



  // Central helper: Enrich statements with financial summaries & sync progress to Contract Management (Projects.tsx) and EVM
  const persistAndSyncStatements = useCallback((rawList: CbsStatement[]) => {
    const projStmtsSorted = rawList
      .filter(s => String(s.projectId) === String(selectedProjectId))
      .sort((a, b) => parsePersianInt(a.number) - parsePersianInt(b.number));

    let runningGross = 0;
    let runningProg = 0;
    let runningFeeSum = 0;
    const summaryMap = new Map<string, Partial<CbsStatement>>();

    projStmtsSorted.forEach(st => {
      const statusUpper = String(st.status || '').toUpperCase();
      const isCountable =
        statusUpper !== WorkflowStatus.DRAFT &&
        statusUpper !== 'DRAFT' &&
        statusUpper !== WorkflowStatus.REJECTED &&
        statusUpper !== 'REJECTED';

      const snap = st.isFinalFrozen ? (st as any).financialSnapshot : null;
      const hasFrozenSnap = Boolean(
        snap &&
        Number.isFinite(Number(snap.periodGrossAmount)) &&
        Number.isFinite(Number(snap.periodNetPayable))
      );

      const isCostPlusProj = currentProject?.contractType === 'COST_PLUS';

      if (hasFrozenSnap) {
        const snapGross = Math.round(Number(snap.periodGrossAmount));
        const snapPrev = Number.isFinite(Number(snap.previousGrossAmount))
          ? Math.round(Number(snap.previousGrossAmount))
          : Math.round(runningGross);
        const snapCum = Number.isFinite(Number(snap.cumulativeGrossAmount))
          ? Math.round(Number(snap.cumulativeGrossAmount))
          : Math.round(snapPrev + snapGross);
        const snapDed = Math.round(Number(snap.periodTotalDeductions ?? snap.totalDeductions ?? st.totalDeductions ?? 0));
        const snapVat = Math.round(Number(snap.periodVat ?? snap.vatAmount ?? st.vatAmount ?? 0));
        const snapNet = Math.round(Number(snap.periodNetPayable));
        const snapFee = isCostPlusProj ? Math.round(Number(snap.managementFeeAmount ?? 0)) : 0;
        const snapPrevFee = isCostPlusProj
          ? Number.isFinite(Number(snap.prevManagementFeeAmount))
            ? Math.round(Number(snap.prevManagementFeeAmount))
            : Math.round(runningFeeSum)
          : 0;
        const snapCumFee = isCostPlusProj
          ? Number.isFinite(Number(snap.cumulativeManagementFeeAmount))
            ? Math.round(Number(snap.cumulativeManagementFeeAmount))
            : snapPrevFee + snapFee
          : 0;
        const snapEffPeriodGross = Number.isFinite(Number(snap.effectivePeriodGrossAmount))
          ? Math.round(Number(snap.effectivePeriodGrossAmount))
          : snapGross + snapFee;
        const snapCumEffGross = Number.isFinite(Number(snap.cumulativeEffectiveGrossAmount))
          ? Math.round(Number(snap.cumulativeEffectiveGrossAmount))
          : snapCum + snapCumFee;
        const snapPeriodProg = Number.isFinite(Number(snap.periodProgressPercent))
          ? Number(snap.periodProgressPercent)
          : Number(st.periodProgressPercent || 0);
        const snapCumProg = Number.isFinite(Number(snap.cumulativeProgressPercent))
          ? Number(snap.cumulativeProgressPercent)
          : Number(Math.max(0, runningProg + snapPeriodProg).toFixed(2));

        if (isCountable) {
          runningGross += snapGross;
          runningProg = Math.max(0, runningProg + snapPeriodProg);
          runningFeeSum += snapFee;
        }

        summaryMap.set(st.id, {
          previousAmount: snapPrev,
          grossAmount: snapGross,
          cumulativeAmount: snapCum,
          managementFeeAmount: snapFee,
          prevManagementFeeAmount: snapPrevFee,
          cumulativeManagementFeeAmount: snapCumFee,
          effectivePeriodGrossAmount: snapEffPeriodGross,
          cumulativeEffectiveGrossAmount: snapCumEffGross,
          totalDeductions: snapDed,
          vatAmount: snapVat,
          netAmount: snapNet,
          netPayableAmount: snapNet,
          periodProgressPercent: Number(snapPeriodProg.toFixed(2)),
          cumulativeProgressPercent: Number(snapCumProg.toFixed(2)),
        } as any);
        return;
      }

      const { currentTotal, weightedProgress, periodFeeSum } = getStatementStats(st);
      const prevAmt = runningGross;
      const prevFeeAmt = runningFeeSum;
      const deds = computeContractDeductions(currentTotal, runningGross, periodFeeSum, runningFeeSum, {
        applyDeductions: st.applyStatutoryDeductions !== false,
        applyVat: st.applyVat !== false,
      });

      if (isCountable) {
        runningGross += currentTotal;
        runningProg = Math.max(0, runningProg + weightedProgress);
        runningFeeSum += periodFeeSum;
      }

      const directCum = Math.round(isCountable ? runningGross : prevAmt + currentTotal);
      const cumFeeAmt = isCostPlusProj
        ? Math.round(isCountable ? runningFeeSum : prevFeeAmt + deds.managementFeeAmount)
        : 0;

      summaryMap.set(st.id, {
        previousAmount: Math.round(prevAmt),
        grossAmount: Math.round(currentTotal),
        cumulativeAmount: directCum,
        managementFeeAmount: isCostPlusProj ? deds.managementFeeAmount : 0,
        prevManagementFeeAmount: isCostPlusProj ? Math.round(prevFeeAmt) : 0,
        cumulativeManagementFeeAmount: cumFeeAmt,
        effectivePeriodGrossAmount: deds.effectivePeriodGross,
        cumulativeEffectiveGrossAmount: Math.round(directCum + cumFeeAmt),
        totalDeductions: deds.totalDeductions,
        vatAmount: deds.vatAmount,
        netAmount: deds.netPayable,
        netPayableAmount: deds.netPayable,
        periodProgressPercent: Number(weightedProgress.toFixed(2)),
        cumulativeProgressPercent: Number((isCountable ? runningProg : Math.max(0, runningProg + weightedProgress)).toFixed(2))
      } as any);
    });

    const enrichedAll = rawList.map(s => {
      const sum = summaryMap.get(s.id);
      return sum ? { ...s, ...sum } : s;
    });

    setAllStatements(enrichedAll);
    localStorage.setItem('hamyar_cbs_statements', JSON.stringify(enrichedAll));

    // H3: Bidirectional mirror sync from hamyar_cbs_statements back to any matching record in hamyar_statements
    // so TechnicalOffice, Adjustments, Payments, and Dashboard never hold stale workflow status or totals.
    try {
      const regRaw = localStorage.getItem('hamyar_statements');
      const regList: any[] = regRaw ? JSON.parse(regRaw) : [];
      if (Array.isArray(regList) && regList.length > 0 && selectedProjectId) {
        const projEnriched = enrichedAll.filter(
          (s) => String(s.projectId) === String(selectedProjectId),
        );
        let regChanged = false;
        const nextReg = regList.map((reg: any) => {
          if (!reg || String(reg.projectId) !== String(selectedProjectId)) return reg;
          const regNum = parsePersianInt(reg.number);
          const matchedCbs = projEnriched.find(
            (cs) =>
              String(cs.id) === String(reg.id) ||
              (regNum > 0 && parsePersianInt(cs.number) === regNum),
          );
          if (!matchedCbs) return reg;
          const isCostPlusMirror = currentProject?.contractType === 'COST_PLUS';
          const cbsSnap: any = (matchedCbs as any).financialSnapshot;
          const mirrorPeriodAmt =
            cbsSnap && Number.isFinite(Number(cbsSnap.effectivePeriodGrossAmount))
              ? Math.round(Number(cbsSnap.effectivePeriodGrossAmount))
              : cbsSnap && Number.isFinite(Number(cbsSnap.periodGrossAmount))
                ? Math.round(Number(cbsSnap.periodGrossAmount) + (isCostPlusMirror ? Number(cbsSnap.managementFeeAmount || 0) : 0))
                : Math.round(Number((matchedCbs as any).effectivePeriodGrossAmount ?? (Number((matchedCbs as any).grossAmount ?? 0) + (isCostPlusMirror ? Number((matchedCbs as any).managementFeeAmount || 0) : 0))));
          const mirrorCumAmt =
            isCostPlusMirror && Number.isFinite(Number((matchedCbs as any).cumulativeEffectiveGrossAmount))
              ? Math.round(Number((matchedCbs as any).cumulativeEffectiveGrossAmount))
              : cbsSnap && Number.isFinite(Number(cbsSnap.cumulativeEffectiveGrossAmount))
                ? Math.round(Number(cbsSnap.cumulativeEffectiveGrossAmount))
                : cbsSnap && Number.isFinite(Number(cbsSnap.cumulativeGrossAmount))
                  ? Math.round(
                      Number(cbsSnap.cumulativeGrossAmount) +
                        (isCostPlusMirror
                          ? Number(cbsSnap.cumulativeManagementFeeAmount ?? (matchedCbs as any).cumulativeManagementFeeAmount ?? 0)
                          : 0),
                    )
                  : Math.round(
                      Number((matchedCbs as any).cumulativeAmount ?? reg.cumulativeAmount ?? 0) +
                        (isCostPlusMirror ? Number((matchedCbs as any).cumulativeManagementFeeAmount ?? 0) : 0),
                    );
          const mirrorNetAmt =
            cbsSnap && Number.isFinite(Number(cbsSnap.periodNetPayable))
              ? Math.round(Number(cbsSnap.periodNetPayable))
              : Math.round(Number((matchedCbs as any).netPayableAmount ?? (matchedCbs as any).netAmount ?? reg.netPayableAmount ?? 0));

          const nextRec = {
            ...reg,
            status: matchedCbs.status,
            isFinalFrozen: Boolean(matchedCbs.isFinalFrozen),
            frozenAt: (matchedCbs as any).frozenAt ?? reg.frozenAt,
            frozenBy: (matchedCbs as any).frozenBy ?? reg.frozenBy,
            currentOrgId: matchedCbs.currentOrgId ?? reg.currentOrgId,
            assigneeId: matchedCbs.assigneeId ?? reg.assigneeId,
            assigneeName: matchedCbs.assigneeName ?? reg.assigneeName,
            workflowHistory: Array.isArray(matchedCbs.workflowHistory) && matchedCbs.workflowHistory.length >= (Array.isArray(reg.workflowHistory) ? reg.workflowHistory.length : 0)
              ? matchedCbs.workflowHistory
              : reg.workflowHistory,
            selectedMinuteIds:
              Array.isArray(matchedCbs.selectedMinuteIds) && matchedCbs.selectedMinuteIds.length > 0
                ? matchedCbs.selectedMinuteIds
                : reg.selectedMinuteIds,
            applyStatutoryDeductions: matchedCbs.applyStatutoryDeductions,
            applyVat: matchedCbs.applyVat,
            periodAmount: mirrorPeriodAmt,
            cumulativeAmount: mirrorCumAmt,
            managementFeeAmount: isCostPlusMirror ? Number((matchedCbs as any).managementFeeAmount ?? cbsSnap?.managementFeeAmount ?? 0) : 0,
            cumulativeManagementFeeAmount: isCostPlusMirror ? Number((matchedCbs as any).cumulativeManagementFeeAmount ?? cbsSnap?.cumulativeManagementFeeAmount ?? 0) : 0,
            effectivePeriodGrossAmount: mirrorPeriodAmt,
            cumulativeEffectiveGrossAmount: mirrorCumAmt,
            netPayableAmount: mirrorNetAmt,
            updatedAt: Math.max(Number(matchedCbs.updatedAt || 0), Number(reg.updatedAt || 0), Date.now()),
          };
          if (JSON.stringify(nextRec) !== JSON.stringify(reg)) {
            regChanged = true;
          }
          return nextRec;
        });
        if (regChanged) {
          localStorage.setItem('hamyar_statements', JSON.stringify(nextReg));
          window.dispatchEvent(new Event('statements-updated'));
        }
      }
    } catch {}

    // Sync cumulative actualProgress per CBS code to hamyar_planning_activities (strictly from approved/frozen statements)
    try {
      const cumByNodeId: Record<string, number> = {};
      projStmtsSorted.forEach(st => {
        const statusUpper = String(st.status || '').toUpperCase();
        const isCertified =
          st.isFinalFrozen ||
          statusUpper === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          statusUpper === 'APPROVED_BY_EMPLOYER' ||
          statusUpper === 'APPROVED' ||
          statusUpper === 'PAID';
        if (!isCertified || statusUpper === WorkflowStatus.REJECTED || statusUpper === 'REJECTED') return;
        (st.values || []).forEach(v => {
          cumByNodeId[v.cbsId] = Math.min(100, Math.max(0, (cumByNodeId[v.cbsId] || 0) + Number(v.currentProgressPercent || 0)));
        });
      });

      const cumByCode: Record<string, number> = {};
      projectNodes.forEach(n => {
        if (cumByNodeId[n.id] !== undefined) {
          cumByCode[String(n.code).trim()] = cumByNodeId[n.id];
        }
      });

      const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
      if (Array.isArray(storedActs) && storedActs.length > 0) {
        const updatedActs = storedActs.map((act: any) => {
          if (String(act.projectId || '').trim() === String(selectedProjectId).trim()) {
            const candidateKeys = [
              String(act.linkedContractCode || '').trim(),
              String(act.code || '').trim(),
              String(act.cbsNodeId || '').trim(),
            ].filter(Boolean);
            const matchedKey = candidateKeys.find((k) => cumByCode[k] !== undefined);
            if (matchedKey !== undefined) {
              const actualProgress = Number(cumByCode[matchedKey].toFixed(1));
              return {
                ...act,
                actualProgress,
                status: actualProgress >= 100 ? 'COMPLETED' : actualProgress > 0 ? 'IN_PROGRESS' : act.status
              };
            }
          }
          return act;
        });
        localStorage.setItem('hamyar_planning_activities', JSON.stringify(updatedActs));
      }
    } catch {}

    // Sync approved cumulative financial progress & billed amount back to hamyar_projects
    try {
      const countableStmts = projStmtsSorted.filter(st => {
        const stUp = String(st.status || '').toUpperCase();
        return stUp !== WorkflowStatus.DRAFT && stUp !== 'DRAFT' && stUp !== WorkflowStatus.REJECTED && stUp !== 'REJECTED';
      });
      const certifiedStmts = countableStmts.filter(st => {
        const stUp = String(st.status || '').toUpperCase();
        return Boolean(
          st.isFinalFrozen ||
          stUp === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          stUp === 'APPROVED_BY_EMPLOYER' ||
          stUp === 'APPROVED' ||
          stUp === 'PAID'
        );
      });
      const effectiveStmts = certifiedStmts;
      let cumSyncedAmount = 0;
      effectiveStmts.forEach(st => {
        const snapGross =
          st.isFinalFrozen &&
          (st as any).financialSnapshot &&
          Number.isFinite(Number((st as any).financialSnapshot.periodGrossAmount))
            ? Number((st as any).financialSnapshot.periodGrossAmount)
            : null;
        cumSyncedAmount += snapGross !== null ? snapGross : getStatementStats(st).currentTotal;
      });

      const rootNodes = projectNodes.filter(n => !n.parentId);
      const calcTotalBudget = rootNodes.reduce(
        (sum, n) => sum + (effectiveDirectBudgets[n.id] ?? cbsCalculatedValues[n.id]?.budget ?? Number(n.budget || 0)),
        0
      );

      const storedProjsRaw = localStorage.getItem('hamyar_projects');
      if (storedProjsRaw) {
        const storedProjs: Project[] = JSON.parse(storedProjsRaw);
        const pIdx = storedProjs.findIndex(p => String(p.id) === String(selectedProjectId));
        if (pIdx !== -1) {
          const baseBudget = calcTotalBudget > 0 ? calcTotalBudget : Number(storedProjs[pIdx].initialBudget || 0);
          const finProg = baseBudget > 0 ? Number(Math.max(0, (cumSyncedAmount / baseBudget) * 100).toFixed(2)) : 0;
          storedProjs[pIdx] = {
            ...storedProjs[pIdx],
            approvedCumulativeAmount: Math.round(cumSyncedAmount),
            financialProgress: finProg,
          };
          localStorage.setItem('hamyar_projects', JSON.stringify(storedProjs));
          setProjects(storedProjs);
        }
      }
    } catch {}

    setHasUnsavedChanges(false);

    window.dispatchEvent(new Event('storage'));
    window.dispatchEvent(new CustomEvent('cbs-statements-updated', { detail: { projectId: selectedProjectId } }));
    window.dispatchEvent(new CustomEvent('cbs-contracts-updated', { detail: { projectId: selectedProjectId } }));
    window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: selectedProjectId } }));
    window.dispatchEvent(new CustomEvent('planning-activities-updated', { detail: { projectId: selectedProjectId } }));
    void DatabaseBackupService.flushPendingSync([
      'hamyar_cbs_statements',
      'hamyar_statements',
      'hamyar_deleted_statement_ids',
      'hamyar_projects',
      'hamyar_planning_activities',
      'hamyar_notifications',
    ]);
  }, [selectedProjectId, currentProject, getStatementStats, computeContractDeductions, projectNodes, cbsCalculatedValues, effectiveDirectBudgets]);

  // --- Handlers ---
  const handleDelete = () => {
    if (!deleteId) return;

    const targetStmt = allStatements.find(s => s.id === deleteId);
    if (targetStmt && currentUser?.role !== 'SYSTEM_ADMIN') {
      if (isCbsStmtCertified(targetStmt)) {
        showToast('صورت‌وضعیت تصویب‌شده و قفل‌شده قابل حذف نیست.', 'error');
        setIsDeleteModalOpen(false);
        setDeleteId(null);
        return;
      }
      const paidAmt = Number((targetStmt as any).paidAmount || 0);
      const paySt = String((targetStmt as any).paymentStatus || '').toUpperCase();
      if (paidAmt > 0 || paySt === 'PAID' || paySt === 'PARTIAL') {
        showToast('برای این صورت‌وضعیت پرداخت مالی ثبت شده و امکان حذف آن وجود ندارد.', 'error');
        setIsDeleteModalOpen(false);
        setDeleteId(null);
        return;
      }
      const targetNum = parsePersianInt(targetStmt.number);
      const newerActive = projectStatements.find((s) => {
        if (!s || s.id === targetStmt.id || (s as any).isArchived) return false;
        const st = String(s.status || '').toUpperCase();
        if (st === WorkflowStatus.REJECTED || st === 'REJECTED') return false;
        return parsePersianInt(s.number) > targetNum;
      });
      if (newerActive) {
        showToast(`به دلیل وجود صورت‌وضعیت بعدی (شماره ${newerActive.number})، ابتدا باید دوره‌های بعدی حذف شوند.`, 'error');
        setIsDeleteModalOpen(false);
        setDeleteId(null);
        return;
      }
      try {
        const finJournals = JSON.parse(localStorage.getItem('hamyar_finance_journals') || '[]');
        const legacyJournals = JSON.parse(localStorage.getItem('hamyar_accounting_journals') || '[]');
        const journals = [
          ...(Array.isArray(finJournals) ? finJournals : []),
          ...(Array.isArray(legacyJournals) ? legacyJournals : []),
        ];
        const stmtRefKey = `STMT:${targetStmt.id}`;
        if (
          journals.some(
            (j: any) =>
              j &&
              String(j.status || '').toUpperCase() === 'POSTED' &&
              (String(j.sourceRefKey || '') === stmtRefKey ||
                String(j.sourceRecordId || '') === String(targetStmt.id) ||
                String(j.referenceId || '') === String(targetStmt.id))
          )
        ) {
          showToast('برای این صورت‌وضعیت سند حسابداری قطعی (Posted) ثبت شده و قابل حذف نیست.', 'error');
          setIsDeleteModalOpen(false);
          setDeleteId(null);
          return;
        }
        const adjs = JSON.parse(localStorage.getItem('hamyar_adjustments') || '[]');
        if (
          Array.isArray(adjs) &&
          adjs.some(
            (a: any) =>
              a &&
              !a.isArchived &&
              String(a.status || '').toUpperCase() !== 'REJECTED' &&
              String(a.statementId || '') === String(targetStmt.id)
          )
        ) {
          showToast('به این صورت‌وضعیت سند تعدیل فعال متصل است؛ ابتدا سند تعدیل مرتبط را تعیین تکلیف نمایید.', 'error');
          setIsDeleteModalOpen(false);
          setDeleteId(null);
          return;
        }
      } catch {}
    }

    const updated = allStatements.filter(s => s.id !== deleteId);
    const idsToDelete = new Set<string>([String(deleteId)]);

    try {
      const stRaw = localStorage.getItem('hamyar_statements');
      if (stRaw) {
        const stList = JSON.parse(stRaw);
        if (Array.isArray(stList)) {
          const targetNum = targetStmt ? parsePersianInt(targetStmt.number) : 0;
          const nextStList = stList.filter((s: any) => {
            const matchId = String(s?.id) === String(deleteId);
            const matchProjAndNum =
              Boolean(targetStmt) &&
              targetNum > 0 &&
              String(s?.projectId) === String(targetStmt?.projectId) &&
              parsePersianInt(s?.number) === targetNum;
            if (matchId || matchProjAndNum) {
              if (s?.id) idsToDelete.add(String(s.id));
              return false;
            }
            return true;
          });
          localStorage.setItem('hamyar_statements', JSON.stringify(nextStList));
        }
      }
      const delRaw = localStorage.getItem('hamyar_deleted_statement_ids');
      const delArr: string[] = delRaw ? JSON.parse(delRaw) : [];
      const nextDel = Array.from(new Set([...(Array.isArray(delArr) ? delArr.map(String) : []), ...Array.from(idsToDelete)]));
      localStorage.setItem('hamyar_deleted_statement_ids', JSON.stringify(nextDel));
    } catch {}

    persistAndSyncStatements(updated);

    // Clean any linked adjustments referencing deleted statement
    const adjAffected: string[] = [];
    try {
      const adjRaw = localStorage.getItem('hamyar_adjustments');
      if (adjRaw) {
        const adjList = JSON.parse(adjRaw);
        if (Array.isArray(adjList)) {
          const nextAdj = adjList.filter((a: any) => !idsToDelete.has(String(a?.statementId || '')));
          if (nextAdj.length !== adjList.length) {
            localStorage.setItem('hamyar_adjustments', JSON.stringify(nextAdj));
            adjAffected.push('hamyar_adjustments');
          }
        }
      }
    } catch {}

    // Release any MRS linkedStatementId stamped by this deleted draft statement
    const mrsAffected = releaseLinkedStatementOnMrs(Array.from(idsToDelete), { deferFlush: true })
      ? ['hamyar_mrs']
      : [];

    const targetProjId = String(targetStmt?.projectId || selectedProjectId || '');
    DocumentCascadeService.afterDocumentDeleted({
      projectId: targetProjId || undefined,
      recordId: String(deleteId),
      relatedIds: Array.from(idsToDelete),
      affectedKeys: [
        'hamyar_cbs_statements',
        'hamyar_statements',
        'hamyar_deleted_statement_ids',
        'hamyar_projects',
        ...adjAffected,
        ...mrsAffected,
      ],
      eventsToDispatch: [
        'cbs-statements-updated',
        'statements-updated',
        'adjustments-updated',
        'projects-updated',
      ],
      resyncPlanning: Boolean(targetProjId),
    });

    if (activeStatementId === deleteId) {
      setActiveStatementId(null);
      setActiveTab('history');
    }
    
    setIsDeleteModalOpen(false);
    setDeleteId(null);
    showToast('صورت‌وضعیت مورد نظر با موفقیت حذف و شاخص‌های مالی پیمان بروزرسانی گردید.', 'success');
  };

  const handleToggleStmtDeductions = (stmtId: string) => {
    const target = allStatements.find(s => s.id === stmtId);
    if (!target) return;
    if (!canToggleFinancialFlags(target)) {
      showToast('تغییر وضعیت کسورات قانونی پس از ارسال یا تصویب نهایی صورت‌وضعیت قفل است.', 'error');
      return;
    }
    const nextVal = target.applyStatutoryDeductions === false;
    const updated = allStatements.map(s =>
      s.id === stmtId ? { ...s, applyStatutoryDeductions: nextVal } : s
    );
    persistAndSyncStatements(updated);
    showToast(
      nextVal
        ? `محاسبه کسورات قانونی برای صورت‌وضعیت شماره ${target.number} فعال شد.`
        : `کسورات قانونی برای صورت‌وضعیت شماره ${target.number} غیرفعال شد (محاسبه ناخالص).`,
      'info'
    );
  };

  const handleToggleStmtVat = (stmtId: string) => {
    const target = allStatements.find(s => s.id === stmtId);
    if (!target) return;
    if (!canToggleFinancialFlags(target)) {
      showToast('تغییر وضعیت مالیات ارزش افزوده (VAT) پس از ارسال یا تصویب نهایی صورت‌وضعیت قفل است.', 'error');
      return;
    }
    if (currentProject && (currentProject as any).includeVat === false && target.applyVat === false) {
      showToast('در شرایط این پیمان، مالیات بر ارزش افزوده غیرفعال تنظیم شده است.', 'error');
      return;
    }
    const nextVal = target.applyVat === false;
    const updated = allStatements.map(s =>
      s.id === stmtId ? { ...s, applyVat: nextVal } : s
    );
    persistAndSyncStatements(updated);
    showToast(
      nextVal
        ? `مالیات بر ارزش افزوده (VAT) برای صورت‌وضعیت شماره ${target.number} لحاظ شد.`
        : `مالیات بر ارزش افزوده (VAT) برای صورت‌وضعیت شماره ${target.number} حذف شد.`,
      'info'
    );
  };

  const handleDuplicateCbsStatement = (source: CbsStatement) => {
    const existingOpenDraft = projectStatements.find(s => {
      const st = String(s.status || WorkflowStatus.DRAFT).toUpperCase();
      return !s.isFinalFrozen && (st === WorkflowStatus.DRAFT || st === 'DRAFT' || st === 'RETURNED');
    });
    if (existingOpenDraft) {
      showToast(`ابتدا صورت‌وضعیت باز شماره ${existingOpenDraft.number} را تکمیل یا حذف نمایید تا تداخل دوره‌ای ایجاد نشود.`, 'error');
      return;
    }

    const maxNum = projectStatements.reduce((max, s) => Math.max(max, parsePersianInt(s.number)), 0);
    const nextNumInt = maxNum + 1;
    const priorUnapproved = findPriorUnapprovedCbsStatement(nextNumInt);
    if (priorUnapproved) {
      showToast(`طبق ضوابط پیمان، پیش از تصویب نهایی صورت‌وضعیت شماره ${priorUnapproved.number} توسط کارفرما امکان ایجاد دوره جدید وجود ندارد.`, 'error');
      return;
    }
    const nextNum = nextNumInt.toString();
    const countablePrev = projectStatements.filter(s => {
      const st = String(s.status || '').toUpperCase();
      return st !== WorkflowStatus.DRAFT && st !== 'DRAFT' && st !== WorkflowStatus.REJECTED && st !== 'REJECTED';
    });
    const cumPrevMap: Record<string, number> = {};
    countablePrev.forEach(s => {
      s.values.forEach(v => {
        cumPrevMap[v.cbsId] = Math.min(maxCumPctPerNode, Math.max(0, (cumPrevMap[v.cbsId] || 0) + (v.currentProgressPercent || 0)));
      });
    });

    const orgs = SystemAdminService.getOrganizations();
    const contractorOrg = orgs.find(o => o.id === currentProject?.contractorOrgId) || orgs.find(o => o.type === OrganizationType.CONTRACTOR);
    const activeUser = currentUser || SystemAdminService.getCurrentUser();
    const userOrg = activeUser?.orgId ? SystemAdminService.getOrganization(activeUser.orgId) : undefined;
    const initialOrgId = (userOrg?.type === OrganizationType.CONTRACTOR ? activeUser!.orgId : contractorOrg?.id) || activeUser?.orgId || '';

    const duplicated: CbsStatement = {
      id: `cbs_stmt_${Date.now()}`,
      projectId: selectedProjectId,
      number: nextNum,
      statementType: 'INTERIM',
      date: new Date().toLocaleDateString('fa-IR'),
      startDate: source.endDate || new Date().toLocaleDateString('fa-IR'),
      endDate: new Date().toLocaleDateString('fa-IR'),
      description: `صورت‌وضعیت شماره ${nextNum} (بر پایه دوره ${source.number})`,
      status: WorkflowStatus.DRAFT,
      applyStatutoryDeductions: source.applyStatutoryDeductions !== false,
      applyVat: source.applyVat !== false,
      values: projectNodes.map(n => ({
        cbsId: n.id,
        currentProgressPercent: 0,
        currentQuantity: 0,
        previousProgressPercent: cumPrevMap[n.id] || 0,
        contractorProgressPercent: 0,
        contractorQuantity: 0,
        consultantProgressPercent: undefined,
        consultantQuantity: undefined,
        employerProgressPercent: undefined,
        employerQuantity: undefined,
      })),
      ownerOrgId: initialOrgId,
      currentOrgId: initialOrgId,
      createdById: activeUser?.id || '',
      assigneeId: activeUser?.id || '',
      assigneeName: activeUser ? formatUserDisplayFormal(activeUser, userOrg) : 'کارشناس دفتر فنی',
      workflowHistory: [],
      isFinalFrozen: false,
    };

    persistAndSyncStatements([...allStatements, duplicated]);
    setExpandedStatementId(duplicated.id);
    showToast(`پیش‌نویس صورت‌وضعیت شماره ${nextNum} با تجمعی دوره قبل ایجاد شد.`, 'success');
  };

  const handleExportAllCbsSummaryExcel = () => {
    if (filteredProjectStatements.length === 0) {
      showToast('هیچ صورت‌وضعیتی برای خروجی اکسل یافت نشد.', 'error');
      return;
    }
    const rows = filteredProjectStatements.map((s, i) => {
      const bd = getCbsStmtFinancialBreakdown(s, true);
      return {
        'ردیف': i + 1,
        'شماره صورت‌وضعیت': s.number,
        'نوع': getStatementTypeLabel(s.statementType),
        'شروع دوره': s.startDate || '---',
        'پایان دوره': s.endDate || '---',
        'تاریخ تنظیم': s.date || '---',
        'شرح دوره': s.description || '',
        [`تجمعی تا دوره قبل (${activeCurrency})`]: bd.effectivePrevGross,
        [`کارکرد ناخالص دوره (${activeCurrency})`]: bd.periodGross,
        ...(currentProject?.contractType === 'COST_PLUS' ? { [`حق‌الزحمه مدیریت دوره (${activeCurrency})`]: bd.deductions.managementFeeAmount } : {}),
        [`جمع ناخالص قابل محاسبه (${activeCurrency})`]: bd.effectivePeriodGross,
        [`کارکرد تجمعی کل (${activeCurrency})`]: bd.effectiveCumulativeGross,
        [`کسورات قانونی (${activeCurrency})`]: bd.deductions.totalDeductions,
        [`ارزش افزوده (${activeCurrency})`]: bd.deductions.vatAmount,
        [`خالص قابل پرداخت دوره (${activeCurrency})`]: bd.deductions.netPayable,
        'پیشرفت وزنی دوره (٪)': Number(bd.periodProgressPct.toFixed(2)),
        'پیشرفت وزنی تجمعی (٪)': Number(bd.cumulativeProgressPct.toFixed(2)),
        'وضعیت گردش‌کار': s.isFinalFrozen ? 'تصویب نهایی (قفل)' : WorkflowService.getStatusLabel(WorkflowService.getStatus(s as any)),
      };
    });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 7 }, { wch: 15 }, { wch: 14 }, { wch: 13 }, { wch: 13 }, { wch: 13 }, { wch: 32 },
      { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 16 }, { wch: 22 }, { wch: 16 }, { wch: 16 }, { wch: 22 }
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'لیست صورت وضعیت ها');
    const safeProj = String(currentProject?.contractNumber || selectedProjectId).replace(/[^a-zA-Z0-9_-]/g, '_');
    XLSX.writeFile(wb, `Statements_Summary_CBS_${safeProj}.xlsx`);
    showToast('گزارش اکسل کلی صورت‌وضعیت‌ها با موفقیت صادر شد.', 'success');
  };

  const openEditModal = (statement: CbsStatement) => {
    setEditingStatement(statement);
    setEditNumber(statement.number || '');
    setEditStatementType(statement.statementType || 'INTERIM');
    setEditDate(statement.date || '');
    setEditStartDate(statement.startDate || statement.date || '');
    setEditEndDate(statement.endDate || statement.date || '');
    setEditDescription(statement.description || '');
    setEditStatus(statement.status || WorkflowStatus.DRAFT);
    setEditIsFinalFrozen(!!statement.isFinalFrozen);
    setEditAssigneeId(statement.assigneeId || '');
    setIsEditModalOpen(true);
  };

  const handleConfirmEdit = () => {
    if (!editingStatement) return;
    if (!editNumber.trim()) {
      showToast('لطفاً شماره صورت‌وضعیت را وارد کنید.', 'error');
      return;
    }

    const nextNumInt = parsePersianInt(editNumber);
    const duplicateNumStmt = projectStatements.find((s) => {
      if (!s || s.id === editingStatement.id || (s as any).isArchived) return false;
      const st = String(s.status || '').toUpperCase();
      if (st === WorkflowStatus.REJECTED || st === 'REJECTED') return false;
      return nextNumInt > 0 && parsePersianInt(s.number) === nextNumInt;
    });
    if (duplicateNumStmt) {
      showToast(`صورت‌وضعیت شماره ${duplicateNumStmt.number} قبلاً برای این پیمان ثبت شده است.`, 'error');
      return;
    }

    if (editStatementType === 'FINAL') {
      const existingFinal = projectStatements.find((s) => {
        if (!s || s.id === editingStatement.id || (s as any).isArchived) return false;
        const st = String(s.status || '').toUpperCase();
        if (st === WorkflowStatus.REJECTED || st === 'REJECTED') return false;
        return s.statementType === 'FINAL';
      });
      if (existingFinal) {
        showToast(`برای این پیمان قبلاً صورت‌وضعیت قطعی (شماره ${existingFinal.number}) ثبت شده است.`, 'error');
        return;
      }
    }

    const normEditStart = normalizeShamsiDateForCompare(editStartDate);
    const normEditEnd = normalizeShamsiDateForCompare(editEndDate);
    if (normEditStart && normEditEnd && normEditStart > normEditEnd) {
      showToast('تاریخ پایان دوره نمی‌تواند پیش از تاریخ شروع دوره باشد.', 'error');
      return;
    }

    const assigneeUser = orgUsers.find(u => u.id === editAssigneeId);
    const assigneeOrg = assigneeUser?.orgId ? SystemAdminService.getOrganization(assigneeUser.orgId) : undefined;
    const assigneeNameWithTitle = assigneeUser ? formatUserDisplayFormal(assigneeUser, assigneeOrg) : undefined;

    const updated = allStatements.map(s => {
      if (s.id === editingStatement.id) {
        return {
          ...s,
          number: editNumber,
          statementType: editStatementType,
          date: editDate,
          startDate: editStartDate,
          endDate: editEndDate,
          description: editDescription,
          updatedAt: Date.now(),
          status: currentUser?.role === 'SYSTEM_ADMIN' ? editStatus : s.status,
          isFinalFrozen: currentUser?.role === 'SYSTEM_ADMIN' ? editIsFinalFrozen : s.isFinalFrozen,
          assigneeId: currentUser?.role === 'SYSTEM_ADMIN' ? (editAssigneeId || undefined) : s.assigneeId,
          assigneeName: currentUser?.role === 'SYSTEM_ADMIN' ? (assigneeNameWithTitle || (editAssigneeId ? s.assigneeName : undefined)) : s.assigneeName,
        };
      }
      return s;
    });
    persistAndSyncStatements(updated);

    if (draftNewStatement && editingStatement.id === 'TEMP_DRAFT') {
      setDraftNewStatement(prev => prev ? {
        ...prev,
        number: editNumber,
        statementType: editStatementType,
        date: editDate,
        startDate: editStartDate,
        endDate: editEndDate,
        description: editDescription,
      } : null);
    }

    setIsEditModalOpen(false);
    setEditingStatement(null);
    showToast('مشخصات صورت‌وضعیت با موفقیت ویرایش گردید.', 'success');
  };

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    if (type === 'success') appToast.success(message);
    else if (type === 'error') appToast.error(message);
    else appToast.info(message);
    setToast(null);
  };

  const handleToggleExpand = (id: string) => {
    const next = new Set(expandedNodes);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpandedNodes(next);
  };

  const expandAllNodes = () => {
    const parentIds = projectNodes
      .filter(n => projectNodes.some(c => c.parentId === n.id))
      .map(n => n.id);
    setExpandedNodes(new Set(parentIds));
  };

  const collapseAllNodes = () => {
    setExpandedNodes(new Set());
  };

  const handleDateInput = (value: string, setter: (val: string) => void) => {
    let clean = value.replace(/[^0-9/]/g, '');
    const digits = clean.replace(/\//g, '');
    let formatted = '';
    if (digits.length > 0) {
      formatted += digits.slice(0, 4);
    }
    if (digits.length > 4) {
      formatted += '/' + digits.slice(4, 6);
    }
    if (digits.length > 6) {
      formatted += '/' + digits.slice(6, 8);
    }
    setter(formatted);
  };

  const createNewStatement = () => {
    const sortedPrior = [...projectStatements]
      .filter((s) => !(s as any).isArchived)
      .sort((a, b) => parsePersianInt(a.number) - parsePersianInt(b.number));
    const maxNum = sortedPrior.reduce((max, s) => Math.max(max, parsePersianInt(s.number)), 0);
    const nextNum = maxNum + 1;
    const priorUnapproved = findPriorUnapprovedCbsStatement(nextNum);
    if (priorUnapproved) {
      showToast(
        `ابتدا باید صورت‌وضعیت قبلی (شماره ${priorUnapproved.number}) به تصویب نهایی کارفرما برسد تا امکان ایجاد دوره جدید فراهم شود.`,
        'error'
      );
      return;
    }
    const lastPrior = sortedPrior.length > 0 ? sortedPrior[sortedPrior.length - 1] : null;
    const todayStr = new Date().toLocaleDateString('fa-IR');
    const suggestedStart = lastPrior?.endDate || currentProject?.startDate || todayStr;

    setFormNumber(nextNum.toString());
    setFormStatementType('INTERIM');
    setFormDate(todayStr);
    setFormStartDate(suggestedStart);
    setFormEndDate(todayStr);
    const contractTitle =
      currentProject?.contractType === 'LUMP_SUM'
        ? `صورت‌وضعیت مراحل پرداخت (سرجمع) شماره ${nextNum}`
        : currentProject?.contractType === 'COST_PLUS'
          ? `صورت‌وضعیت هزینه‌ها و حق‌الزحمه مدیریت پیمان شماره ${nextNum}`
          : `صورت‌وضعیت موقت کارکرد شماره ${nextNum}`;
    setFormDescription(contractTitle);
    setFormApplyStatutoryDeductions(true);
    setFormApplyVat((currentProject as any)?.includeVat !== false);
    setIsCreateModalOpen(true);
  };

  const updateRowMetadata = (cbsId: string, field: 'invoiceReference' | 'milestoneNote', value: string) => {
    if (!activeStatement) return;
    if (activeStatementId === 'TEMP_DRAFT' && draftNewStatement) {
      setDraftNewStatement(prev => {
        if (!prev) return prev;
        const exists = prev.values.some(v => v.cbsId === cbsId);
        const newValues = exists
          ? prev.values.map(v => v.cbsId === cbsId ? { ...v, [field]: value } : v)
          : [...prev.values, {
              cbsId,
              currentProgressPercent: 0,
              currentQuantity: 0,
              previousProgressPercent: 0,
              [field]: value
            }];
        return { ...prev, values: newValues };
      });
      return;
    }
    setAllStatements(prev => prev.map(s => {
      if (s.id !== activeStatementId) return s;
      const exists = s.values.some(v => v.cbsId === cbsId);
      const newValues = exists
        ? s.values.map(v => v.cbsId === cbsId ? { ...v, [field]: value } : v)
        : [...s.values, {
            cbsId,
            currentProgressPercent: 0,
            currentQuantity: 0,
            previousProgressPercent: 0,
            [field]: value
          }];
      return { ...s, values: newValues };
    }));
    setHasUnsavedChanges(true);
  };

  const handleGenerateDefaultStructure = () => {
    if (!currentProject || !selectedProjectId) return;
    const baseBudget = currentProject.initialBudget && currentProject.initialBudget > 0 ? currentProject.initialBudget : 10000000000;
    const defaultFee = Number(
      (currentProject as any)?.costPlusTerms?.baseManagementFeePercent ??
      (currentProject as any)?.costPlusTerms?.managementFeePercent ??
      0
    );
    const defaultItems = currentProject.contractType === 'LUMP_SUM'
      ? [
          { code: '01', title: 'مرحله اول: تجهیز کارگاه، مهندسی و آماده‌سازی بستر', weightPercent: 15, budget: Math.round(baseBudget * 0.15), milestoneCondition: 'تایید صورت‌جلسه تجهیز کارگاه و نقشه‌های اجرایی' },
          { code: '02', title: 'مرحله دوم: اجرای عملیات فونداسیون و سازه اصلی', weightPercent: 35, budget: Math.round(baseBudget * 0.35), milestoneCondition: 'تایید آزمایش‌های مقاومت بتن و صورت‌جلسه اتمام اسکلت' },
          { code: '03', title: 'مرحله سوم: سفت‌کاری، دیوارچینی و تاسیسات مکانیکی و برقی', weightPercent: 30, budget: Math.round(baseBudget * 0.30), milestoneCondition: 'تست فشار لوله‌کشی و تایید شبکه برق و مکانیک' },
          { code: '04', title: 'مرحله چهارم: نازک‌کاری، راه‌اندازی و تحویل موقت', weightPercent: 20, budget: Math.round(baseBudget * 0.20), milestoneCondition: 'صدور گواهی تحویل موقت بدون نقص' },
        ]
      : currentProject.contractType === 'COST_PLUS'
        ? [
            { code: '01', title: 'بسته هزینه ۱: تامین مصالح، متریال و تجهیزات مصرفی پروژه', weightPercent: 45, budget: Math.round(baseBudget * 0.45), costPlusFeePercent: Number((currentProject as any)?.costPlusTerms?.materialsFeePercent ?? defaultFee) },
            { code: '02', title: 'بسته هزینه ۲: دستمزد نیروی انسانی و پیمانکاران جزء اجرایی', weightPercent: 30, budget: Math.round(baseBudget * 0.30), costPlusFeePercent: Number((currentProject as any)?.costPlusTerms?.laborSubcontractorFeePercent ?? defaultFee) },
            { code: '03', title: 'بسته هزینه ۳: کرایه ماشین‌آلات، جرثقیل و تجهیزات کارگاهی', weightPercent: 15, budget: Math.round(baseBudget * 0.15), costPlusFeePercent: Number((currentProject as any)?.costPlusTerms?.machineryEquipmentFeePercent ?? defaultFee) },
            { code: '04', title: 'بسته هزینه ۴: خدمات آزمایشگاهی، مهندسی و هزینه‌های عمومی کارگاه', weightPercent: 10, budget: Math.round(baseBudget * 0.10), costPlusFeePercent: defaultFee },
          ]
        : [
            { code: '01', title: 'فصل اول: عملیات تجهیز و آماده‌سازی ساختگاه', weightPercent: 20, budget: Math.round(baseBudget * 0.20) },
            { code: '02', title: 'فصل دوم: عملیات ابنیه و سازه بتنی/فلزی', weightPercent: 50, budget: Math.round(baseBudget * 0.50) },
            { code: '03', title: 'فصل سوم: عملیات تاسیسات و تکمیل پروژه', weightPercent: 30, budget: Math.round(baseBudget * 0.30) },
          ];

    const createdNodes: CbsNode[] = defaultItems.map((it, idx) => ({
      id: `node_gen_${selectedProjectId}_${idx + 1}`,
      projectId: selectedProjectId,
      code: it.code,
      title: it.title,
      parentId: null,
      unit: currentProject.contractType === 'LUMP_SUM' ? 'مرحله (Milestone)' : currentProject.contractType === 'COST_PLUS' ? 'بسته هزینه' : 'پروژه',
      weightPercent: it.weightPercent,
      budget: it.budget,
      quantity: 1,
      unitPrice: it.budget,
      milestoneCondition: (it as any).milestoneCondition || '',
      costPlusFeePercent: (it as any).costPlusFeePercent ?? defaultFee
    }));

    setNodes(prev => {
      const others = prev.filter(n => String(n.projectId) !== String(selectedProjectId));
      const merged = [...others, ...createdNodes];
      localStorage.setItem('hamyar_cbs_nodes', JSON.stringify(merged));
      return merged;
    });
    showToast('ساختار شکست استاندارد پروژه با موفقیت ایجاد و آماده ثبت صورت‌وضعیت شد.', 'success');
  };

  const handleConfirmCreate = () => {
    if (!formNumber.trim()) {
      showToast('لطفاً شماره صورت‌وضعیت را وارد کنید.', 'error');
      return;
    }

    const targetNum = parsePersianInt(formNumber) || (projectStatements.length + 1);
    const duplicateNumStmt = projectStatements.find((s) => {
      if (!s || (s as any).isArchived) return false;
      const st = String(s.status || '').toUpperCase();
      if (st === WorkflowStatus.REJECTED || st === 'REJECTED') return false;
      return targetNum > 0 && parsePersianInt(s.number) === targetNum;
    });
    if (duplicateNumStmt) {
      showToast(`صورت‌وضعیت شماره ${duplicateNumStmt.number} قبلاً در این پیمان ثبت شده است.`, 'error');
      return;
    }

    const priorUnapproved = findPriorUnapprovedCbsStatement(targetNum);
    if (priorUnapproved) {
      showToast(
        `ابتدا صورت‌وضعیت قبلی (شماره ${priorUnapproved.number}) باید به تصویب نهایی کارفرما برسد.`,
        'error'
      );
      return;
    }

    if (formStatementType === 'FINAL') {
      const existingFinal = projectStatements.find((s) => {
        if (!s || (s as any).isArchived) return false;
        const st = String(s.status || '').toUpperCase();
        if (st === WorkflowStatus.REJECTED || st === 'REJECTED') return false;
        return s.statementType === 'FINAL';
      });
      if (existingFinal) {
        showToast(`برای این پیمان قبلاً صورت‌وضعیت قطعی (شماره ${existingFinal.number}) ثبت شده است.`, 'error');
        return;
      }
    }

    const normFormStart = normalizeShamsiDateForCompare(formStartDate);
    const normFormEnd = normalizeShamsiDateForCompare(formEndDate);
    if (normFormStart && normFormEnd && normFormStart > normFormEnd) {
      showToast('تاریخ پایان دوره نمی‌تواند پیش از تاریخ شروع دوره باشد.', 'error');
      return;
    }
    const prevStatements = projectStatements.filter(s => {
      const st = String(s.status || '').toUpperCase();
      return (
        parsePersianInt(s.number) < targetNum &&
        st !== WorkflowStatus.DRAFT &&
        st !== 'DRAFT' &&
        st !== WorkflowStatus.REJECTED &&
        st !== 'REJECTED'
      );
    });
    const cumulativeTotals: Record<string, number> = {};
    prevStatements.forEach(s => {
      s.values.forEach(v => {
        cumulativeTotals[v.cbsId] = Math.min(maxCumPctPerNode, Math.max(0, (cumulativeTotals[v.cbsId] || 0) + (v.currentProgressPercent || 0)));
      });
    });

    const approvedSummary = computeApprovedCbsMinutesSummary(cumulativeTotals);
    const autoLinkedMinuteIds =
      approvedSummary.unbilledMinuteIds.length > 0
        ? approvedSummary.unbilledMinuteIds
        : approvedSummary.updatedNodeCount > 0
          ? approvedSummary.approvedMinuteIds
          : [];

    const orgs = SystemAdminService.getOrganizations();
    const resolvedOrgs = currentProject
      ? SystemAdminService.resolveProjectParticipatingOrgs(currentProject)
      : null;
    const contractorOrg =
      resolvedOrgs?.contractorOrg ||
      (currentProject?.contractorOrgId ? orgs.find(o => o.id === currentProject.contractorOrgId) : undefined) ||
      orgs.find(o => o.type === OrganizationType.CONTRACTOR);
    const activeUser = currentUser || SystemAdminService.getCurrentUser();
    const userOrg = activeUser?.orgId ? SystemAdminService.getOrganization(activeUser.orgId) : undefined;
    const isContractorUser = userOrg?.type === OrganizationType.CONTRACTOR;
    const initialOrgId = (isContractorUser ? activeUser!.orgId : contractorOrg?.id) || activeUser?.orgId || '';
    const realId = `cbs_stmt_${Date.now()}`;
    const nowTs = Date.now();

    const newStatement: CbsStatement = {
      id: realId,
      projectId: selectedProjectId,
      number: formNumber.trim(),
      statementType: formStatementType,
      date: formDate,
      startDate: formStartDate,
      endDate: formEndDate,
      description: formDescription.trim() || `صورت‌وضعیت شماره ${formNumber.trim()}`,
      status: WorkflowStatus.DRAFT,
      applyStatutoryDeductions: formApplyStatutoryDeductions,
      applyVat: formApplyVat,
      selectedMinuteIds: autoLinkedMinuteIds.length > 0 ? autoLinkedMinuteIds : undefined,
      values: projectNodes.map(n => {
        const autoVal = approvedSummary.periodByNodeId[n.id];
        const initPct = autoVal ? autoVal.periodPercent : 0;
        const initQty = autoVal ? autoVal.periodQuantity : 0;
        return {
          cbsId: n.id,
          currentProgressPercent: initPct,
          currentQuantity: initQty,
          previousProgressPercent: cumulativeTotals[n.id] || 0,
          contractorProgressPercent: initPct,
          contractorQuantity: initQty,
          consultantProgressPercent: undefined,
          consultantQuantity: undefined,
          employerProgressPercent: undefined,
          employerQuantity: undefined
        };
      }),
      ownerOrgId: initialOrgId,
      currentOrgId: initialOrgId,
      createdById: activeUser?.id || '',
      assigneeId: activeUser?.id || '',
      assigneeName: activeUser ? formatUserDisplayFormal(activeUser, userOrg) : 'کارشناس دفتر فنی',
      workflowHistory: [],
      isFinalFrozen: false,
      updatedAt: nowTs,
    };

    const updatedStatements = [...allStatements, newStatement];
    persistAndSyncStatements(updatedStatements);
    setDraftNewStatement(null);
    setActiveStatementId(realId);
    setActiveTab('details');
    setIsCreateModalOpen(false);
    if (autoLinkedMinuteIds.length > 0 && approvedSummary.updatedNodeCount > 0) {
      showToast(
        `پیش‌نویس صورت‌وضعیت شماره ${newStatement.number} ایجاد و کارکرد ${approvedSummary.updatedNodeCount} بسته کاری از ${autoLinkedMinuteIds.length} صورت‌جلسه مصوب کارفرما به‌صورت خودکار بارگذاری شد.`,
        'success'
      );
    } else {
      showToast(`پیش‌نویس صورت‌وضعیت شماره ${newStatement.number} ایجاد و آماده ثبت کارکرد و ارسال شد.`, 'success');
    }
  };

  // Aggregate Employer-approved CBS minutes + metres from localStorage for the active project
  function computeApprovedCbsMinutesSummary(
    prevCumulativeByCbsId: Record<string, number>,
    excludeStatementId?: string
  ) {
    const emptyResult = {
      approvedMinuteIds: [] as string[],
      unbilledMinuteIds: [] as string[],
      approvedMinuteCount: 0,
      unbilledMinuteCount: 0,
      updatedNodeCount: 0,
      periodByNodeId: {} as Record<string, { periodPercent: number; periodQuantity: number; cumulativePercent: number }>,
    };
    if (!selectedProjectId) return emptyResult;

    try {
      const rawMinutes = JSON.parse(localStorage.getItem('hamyar_minutes') || '[]');
      const rawMetres = JSON.parse(localStorage.getItem('hamyar_metres') || '[]');
      if (!Array.isArray(rawMinutes) || !Array.isArray(rawMetres)) return emptyResult;

      const approvedMinutes = rawMinutes.filter((m: any) => {
        if (!m || String(m.projectId || '').trim() !== String(selectedProjectId).trim()) return false;
        if (m.isArchived || m.isSuperseded === true) return false;
        const st = String(m.status || '').trim().toUpperCase();
        return (
          Boolean(m.isFinalFrozen) ||
          st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          st === 'APPROVED_BY_EMPLOYER' ||
          st === 'APPROVED_FINAL' ||
          st === 'FINAL_APPROVED' ||
          st === 'APPROVED' ||
          st === 'تایید نهایی کارفرما' ||
          st === 'تایید نهایی' ||
          st === 'مصوب'
        );
      });

      if (approvedMinutes.length === 0) return emptyResult;

      const approvedMinuteIdSet = new Set<string>(approvedMinutes.map((m: any) => String(m.id)));
      const usedMinuteIdSet = new Set<string>();
      projectStatements.forEach((s) => {
        if (excludeStatementId && s.id === excludeStatementId) return;
        const st = String(s.status || '').trim().toUpperCase();
        if (st === WorkflowStatus.REJECTED || st === 'REJECTED') return;
        (s.selectedMinuteIds || []).forEach((id) => usedMinuteIdSet.add(String(id)));
      });

      const approvedMinuteIds = Array.from(approvedMinuteIdSet);
      const unbilledMinuteIds = approvedMinuteIds.filter((id) => !usedMinuteIdSet.has(id));

      const nodeById = new Map<string, CbsNode>();
      const nodeByCode = new Map<string, CbsNode>();
      const parentIdSet = new Set<string>();
      projectNodes.forEach((n) => {
        nodeById.set(String(n.id), n);
        const normCode = toEnglishDigits(String(n.code || '')).trim().toLowerCase();
        if (normCode) nodeByCode.set(normCode, n);
        if (n.parentId) parentIdSet.add(String(n.parentId));
      });

      const cumPctByNodeId: Record<string, number> = {};
      rawMetres.forEach((row: any) => {
        if (!row || row.isArchived) return;
        if (String(row.projectId || '').trim() !== String(selectedProjectId).trim()) return;
        if (!row.minuteId || !approvedMinuteIdSet.has(String(row.minuteId))) return;

        const normCode = toEnglishDigits(String(row.itemCode || '')).trim().toLowerCase();
        const node =
          (row.cbsNodeId ? nodeById.get(String(row.cbsNodeId)) : undefined) ||
          (normCode ? nodeByCode.get(normCode) : undefined);
        if (!node || parentIdSet.has(String(node.id))) return;

        const cQty = row.contractorTotal !== undefined ? row.contractorTotal : row.partialTotal;
        const consQty = row.consultantTotal !== undefined ? row.consultantTotal : cQty;
        const empQty = row.employerTotal !== undefined ? row.employerTotal : consQty;
        const finalQty = Number(empQty ?? row.partialTotal ?? 0);
        if (!Number.isFinite(finalQty) || finalQty === 0) return;

        const unitStr = String(row.unit || '').trim();
        const unitLower = unitStr.toLowerCase();
        const isPctBasis =
          row.cbsEntryBasis === 'PERCENT' ||
          unitStr === 'درصد' ||
          unitStr === '%' ||
          unitStr === '٪';
        const isRialUnit =
          unitStr === 'ریال' ||
          unitStr === 'تومان' ||
          unitLower === 'rial' ||
          unitLower === 'irr' ||
          unitLower === 'toman';

        const calcVals = cbsCalculatedValues[node.id] || { quantity: 1, unitPrice: 0, budget: 0, weightPercent: 0 };
        const nodeTotalQty = node.quantity && node.quantity > 0 ? node.quantity : (calcVals.quantity || 1);
        const leafDirectBudget =
          effectiveDirectBudgets[node.id] ??
          cbsCalculatedValues[node.id]?.budget ??
          Number(node.budget || 0);
        const rowUnitPrice = Math.max(0, Number(row.unitPrice ?? row.approvedUnitPrice ?? 0));

        let rowPct = 0;
        if (isPctBasis) {
          rowPct = finalQty;
        } else if (isRialUnit && leafDirectBudget > 0) {
          const monetaryVal = rowUnitPrice > 1 ? finalQty * rowUnitPrice : finalQty;
          rowPct = (monetaryVal / leafDirectBudget) * 100;
        } else if (nodeTotalQty <= 1 && rowUnitPrice > 0 && leafDirectBudget > 1) {
          rowPct = ((finalQty * rowUnitPrice) / leafDirectBudget) * 100;
        } else if (nodeTotalQty > 0) {
          rowPct = (finalQty / nodeTotalQty) * 100;
        }

        cumPctByNodeId[node.id] = (cumPctByNodeId[node.id] || 0) + rowPct;
      });

      const periodByNodeId: Record<string, { periodPercent: number; periodQuantity: number; cumulativePercent: number }> = {};
      let updatedNodeCount = 0;

      projectNodes.forEach((n) => {
        if (parentIdSet.has(String(n.id))) return;
        const rawCum = cumPctByNodeId[n.id];
        if (rawCum === undefined) return;
        const clampedCum = Math.min(maxCumPctPerNode, Math.max(0, Number(rawCum.toFixed(4))));
        const prevPct = Math.min(maxCumPctPerNode, Math.max(0, Number(prevCumulativeByCbsId[n.id] || 0)));
        // C5: Allow negative periodPercent for rectification/credit minutes as long as cumulative >= 0
        const periodPercent = Number((clampedCum - prevPct).toFixed(2));
        const calcVals = cbsCalculatedValues[n.id] || { quantity: 1, unitPrice: 0, budget: 0, weightPercent: 0 };
        const nodeTotalQty = n.quantity && n.quantity > 0 ? n.quantity : (calcVals.quantity || 1);
        const periodQuantity = nodeTotalQty > 0 ? Number(((periodPercent / 100) * nodeTotalQty).toFixed(3)) : 0;

        periodByNodeId[n.id] = {
          periodPercent,
          periodQuantity,
          cumulativePercent: clampedCum,
        };
        if (periodPercent !== 0) updatedNodeCount += 1;
      });

      return {
        approvedMinuteIds,
        unbilledMinuteIds,
        approvedMinuteCount: approvedMinuteIds.length,
        unbilledMinuteCount: unbilledMinuteIds.length,
        updatedNodeCount,
        periodByNodeId,
      };
    } catch {
      return emptyResult;
    }
  };

  const approvedCbsMinutesInfo = useMemo(() => {
    if (!selectedProjectId) return { totalApproved: 0, unbilledCount: 0 };
    try {
      const rawMinutes = JSON.parse(localStorage.getItem('hamyar_minutes') || '[]');
      if (!Array.isArray(rawMinutes)) return { totalApproved: 0, unbilledCount: 0 };
      const approved = rawMinutes.filter((m: any) => {
        if (!m || String(m.projectId || '').trim() !== String(selectedProjectId).trim()) return false;
        if (m.isArchived || m.isSuperseded === true) return false;
        const st = String(m.status || '').trim().toUpperCase();
        return (
          Boolean(m.isFinalFrozen) ||
          st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          st === 'APPROVED_BY_EMPLOYER' ||
          st === 'APPROVED_FINAL' ||
          st === 'FINAL_APPROVED' ||
          st === 'APPROVED' ||
          st === 'تایید نهایی کارفرما' ||
          st === 'تایید نهایی' ||
          st === 'مصوب'
        );
      });
      const alreadyLinkedIds = new Set<string>();
      allStatements.forEach((s) => {
        if (s.projectId !== selectedProjectId || s.id === activeStatementId) return;
        const st = String(s.status || '').toUpperCase();
        if (st === WorkflowStatus.REJECTED || st === 'REJECTED') return;
        (s.selectedMinuteIds || []).forEach((id) => alreadyLinkedIds.add(String(id)));
      });
      const unbilledCount = approved.filter((m: any) => !alreadyLinkedIds.has(String(m.id))).length;
      return { totalApproved: approved.length, unbilledCount };
    } catch {
      return { totalApproved: 0, unbilledCount: 0 };
    }
  }, [selectedProjectId, allStatements, activeStatementId]);
  const approvedCbsMinutesCount = approvedCbsMinutesInfo.totalApproved;
  const unbilledApprovedCbsMinutesCount = approvedCbsMinutesInfo.unbilledCount;

  const handleImportFromApprovedCbsMinutes = () => {
    if (!activeStatement) return;
    const currentNum = parsePersianInt(activeStatement.number) || 1;
    const prevStatements = projectStatements.filter((s) => {
      const st = String(s.status || '').toUpperCase();
      return (
        s.id !== activeStatement.id &&
        parsePersianInt(s.number) < currentNum &&
        st !== WorkflowStatus.DRAFT &&
        st !== 'DRAFT' &&
        st !== WorkflowStatus.REJECTED &&
        st !== 'REJECTED'
      );
    });
    const prevCumulative: Record<string, number> = {};
    prevStatements.forEach((s) => {
      (s.values || []).forEach((v) => {
        prevCumulative[v.cbsId] = Math.min(maxCumPctPerNode, Math.max(0, (prevCumulative[v.cbsId] || 0) + (v.currentProgressPercent || 0)));
      });
    });

    const summary = computeApprovedCbsMinutesSummary(prevCumulative, activeStatement.id);
    if (summary.approvedMinuteCount === 0) {
      showToast('هیچ صورت‌جلسه مصوب کارفرما برای این پروژه ثبت نشده است.', 'error');
      return;
    }

    const defaultUserOrgType = (currentUser ? SystemAdminService.getOrganization(currentUser.orgId)?.type : 'CONTRACTOR') as
      | 'CONTRACTOR'
      | 'CONSULTANT'
      | 'EMPLOYER';

    const linkedMinuteIds = Array.from(
      new Set([
        ...(activeStatement.selectedMinuteIds || []),
        ...(summary.unbilledMinuteIds.length > 0 ? summary.unbilledMinuteIds : summary.approvedMinuteIds),
      ])
    );

    const buildUpdatedValues = (existingValues: CbsStatementValue[]): CbsStatementValue[] => {
      const existingMap = new Map(existingValues.map((v) => [v.cbsId, v]));
      return projectNodes.map((n) => {
        const base: CbsStatementValue = existingMap.get(n.id) || {
          cbsId: n.id,
          currentProgressPercent: 0,
          currentQuantity: 0,
          previousProgressPercent: prevCumulative[n.id] || 0,
          contractorProgressPercent: 0,
          contractorQuantity: 0,
          consultantProgressPercent: undefined,
          consultantQuantity: undefined,
          employerProgressPercent: undefined,
          employerQuantity: undefined,
        };
        const hit = summary.periodByNodeId[n.id];
        if (!hit) return { ...base, previousProgressPercent: prevCumulative[n.id] || 0 };

        const updated: CbsStatementValue = {
          ...base,
          previousProgressPercent: prevCumulative[n.id] || 0,
          currentProgressPercent: hit.periodPercent,
          currentQuantity: hit.periodQuantity,
        };
        if (defaultUserOrgType === 'CONSULTANT') {
          updated.consultantProgressPercent = hit.periodPercent;
          updated.consultantQuantity = hit.periodQuantity;
        } else if (defaultUserOrgType === 'EMPLOYER') {
          updated.employerProgressPercent = hit.periodPercent;
          updated.employerQuantity = hit.periodQuantity;
        } else {
          updated.contractorProgressPercent = hit.periodPercent;
          updated.contractorQuantity = hit.periodQuantity;
        }
        return updated;
      });
    };

    if (activeStatementId === 'TEMP_DRAFT' && draftNewStatement) {
      setDraftNewStatement((prev) =>
        prev
          ? {
              ...prev,
              selectedMinuteIds: linkedMinuteIds,
              values: buildUpdatedValues(prev.values || []),
            }
          : prev
      );
    } else {
      const updatedAll = allStatements.map((s) =>
        s.id === activeStatement.id
          ? {
              ...s,
              selectedMinuteIds: linkedMinuteIds,
              values: buildUpdatedValues(s.values || []),
              updatedAt: Date.now(),
            }
          : s
      );
      persistAndSyncStatements(updatedAll);
    }

    showToast(
      `کارکرد ${summary.updatedNodeCount} بسته کاری از ${linkedMinuteIds.length} صورت‌جلسه مصوب کارفرما فراخوانی و به صورت‌وضعیت متصل شد.`,
      'success'
    );
  };

  const stampLinkedStatementOnMrs = useCallback((mrsIds: string[], statementId: string) => {
    if (!statementId || statementId === 'TEMP_DRAFT' || mrsIds.length === 0) return;
    const idSet = new Set(mrsIds.map(String));
    try {
      const storedRaw = localStorage.getItem('hamyar_mrs');
      const currentList: any[] = storedRaw ? JSON.parse(storedRaw) : mrsRecords;
      if (!Array.isArray(currentList)) return;
      const nowTs = Date.now();
      let changed = false;
      const nextList = currentList.map((m: any) => {
        if (m && idSet.has(String(m.id)) && m.supplySource !== 'EMPLOYER_FREE_ISSUE') {
          if (String(m.linkedStatementId || '') !== String(statementId)) {
            changed = true;
            return { ...m, linkedStatementId: statementId, updatedAt: nowTs };
          }
        }
        return m;
      });
      if (changed) {
        localStorage.setItem('hamyar_mrs', JSON.stringify(nextList));
        setMrsRecords(nextList);
        window.dispatchEvent(new Event('mrs-updated'));
        window.dispatchEvent(new Event('materials-updated'));
        window.dispatchEvent(new Event('hamyar-materials-extra-updated'));
        // Flush CBS statements and MRS together so server validates link against latest invoiceReference
        void DatabaseBackupService.flushPendingSync(['hamyar_cbs_statements', 'hamyar_mrs']);
      }
    } catch {}
  }, [mrsRecords]);

  const releaseLinkedStatementOnMrs = useCallback(
    (statementIds: string[], opts?: { deferFlush?: boolean }): boolean => {
      const idSet = new Set((statementIds || []).map((id) => String(id || '').trim()).filter(Boolean));
      if (idSet.size === 0) return false;
      try {
        const storedRaw = localStorage.getItem('hamyar_mrs');
        const currentList: any[] = storedRaw ? JSON.parse(storedRaw) : mrsRecords;
        if (!Array.isArray(currentList)) return false;
        const nowTs = Date.now();
        let released = false;
        const nextList = currentList.map((m: any) => {
          if (m && m.linkedStatementId && idSet.has(String(m.linkedStatementId).trim())) {
            released = true;
            const copy = { ...m, updatedAt: nowTs };
            delete copy.linkedStatementId;
            return copy;
          }
          return m;
        });
        if (released) {
          localStorage.setItem('hamyar_mrs', JSON.stringify(nextList));
          setMrsRecords(nextList);
          window.dispatchEvent(new Event('mrs-updated'));
          window.dispatchEvent(new Event('materials-updated'));
          window.dispatchEvent(new Event('hamyar-materials-extra-updated'));
          if (!opts?.deferFlush) {
            // Flush CBS statements and MRS together so server observes REJECTED/deleted status first
            void DatabaseBackupService.flushPendingSync(['hamyar_cbs_statements', 'hamyar_mrs']);
          }
        }
        return released;
      } catch {
        return false;
      }
    },
    [mrsRecords]
  );

  const handleImportFromApprovedCostPlusMrs = () => {
    if (!activeStatement || currentProject?.contractType !== 'COST_PLUS') return;

    const realActiveId =
      activeStatement.id && activeStatement.id !== 'TEMP_DRAFT' ? activeStatement.id : undefined;

    const extracted = extractCostPlusReimbursableMrsForStatement({
      projectId: selectedProjectId,
      project: currentProject,
      mrsList: mrsRecords,
      cbsNodes: projectNodes,
      alreadyClaimedInvoiceRefs: new Set(Object.keys(costPlusClaimedInvoiceMap)),
      statementId: realActiveId,
    });

    if (extracted.eligibleCount === 0) {
      showToast(
        'هیچ رسید مصالح (MRS) تاییدشده، فاکتوردار، تایید QC و تسویه‌نشده‌ای برای فراخوانی در این پروژه یافت نشد.',
        'info'
      );
      return;
    }

    const matchedNodeIds = Object.keys(extracted.byNodeId);
    if (matchedNodeIds.length === 0) {
      showToast(
        'هیچ بسته کاری (CBS) متناظری برای فاکتورهای مصالح تاییدشده یافت نشد. لطفاً ساختار CBS پروژه یا کد WBS رسیدهای مصالح را بررسی نمایید.',
        'error'
      );
      return;
    }

    const currentNum = parsePersianInt(activeStatement.number) || 1;
    const prevStatements = projectStatements.filter((s) => {
      const st = String(s.status || '').toUpperCase();
      return (
        s.id !== activeStatement.id &&
        parsePersianInt(s.number) < currentNum &&
        st !== WorkflowStatus.DRAFT &&
        st !== 'DRAFT' &&
        st !== WorkflowStatus.REJECTED &&
        st !== 'REJECTED'
      );
    });
    const prevCumulative: Record<string, number> = {};
    prevStatements.forEach((s) => {
      (s.values || []).forEach((v) => {
        prevCumulative[v.cbsId] = Math.min(
          maxCumPctPerNode,
          Math.max(0, (prevCumulative[v.cbsId] || 0) + (v.currentProgressPercent || 0))
        );
      });
    });

    const defaultUserOrgType = (currentUser ? SystemAdminService.getOrganization(currentUser.orgId)?.type : 'CONTRACTOR') as
      | 'CONTRACTOR'
      | 'CONSULTANT'
      | 'EMPLOYER';

    let importedNodeCount = 0;
    const importedMrsIds = new Set<string>();

    const buildUpdatedValues = (existingValues: CbsStatementValue[]): CbsStatementValue[] => {
      const existingMap = new Map(existingValues.map((v) => [v.cbsId, v]));
      return projectNodes.map((n) => {
        const prevCum = prevCumulative[n.id] || 0;
        const base: CbsStatementValue = existingMap.get(n.id) || {
          cbsId: n.id,
          currentProgressPercent: 0,
          currentQuantity: 0,
          previousProgressPercent: prevCum,
          contractorProgressPercent: 0,
          contractorQuantity: 0,
          consultantProgressPercent: undefined,
          consultantQuantity: undefined,
          employerProgressPercent: undefined,
          employerQuantity: undefined,
        };
        const hit = extracted.byNodeId[n.id];
        if (!hit || hit.directCostAmount <= 0) {
          return { ...base, previousProgressPercent: prevCum };
        }
        const nodeDirectBudget =
          effectiveDirectBudgets[n.id] ?? (cbsCalculatedValues[n.id]?.budget || Number(n.budget || 0));
        if (nodeDirectBudget <= 0) {
          return { ...base, previousProgressPercent: prevCum };
        }

        // Deduplicate against invoice refs already present on this row
        const existingTokens = String(base.invoiceReference || '')
          .split(/[,،;|\n]+/)
          .map((t) => t.trim())
          .filter(Boolean);
        const existingNormSet = new Set(existingTokens.map((t) => normalizeInvoiceRef(t)).filter(Boolean));
        const newRefs = hit.invoiceRefs.filter((r) => {
          const norm = normalizeInvoiceRef(r);
          return norm && !existingNormSet.has(norm);
        });
        if (newRefs.length === 0 && existingNormSet.size > 0) {
          return { ...base, previousProgressPercent: prevCum };
        }

        const addedPct = Number(((hit.directCostAmount / nodeDirectBudget) * 100).toFixed(4));
        const maxPeriodAllowed = Math.max(0, maxCumPctPerNode - prevCum);
        const nextPeriodPct = Number(
          Math.min(maxPeriodAllowed, Math.max(0, Number(base.currentProgressPercent || 0) + addedPct)).toFixed(4)
        );
        const mergedInvoiceRef = [...existingTokens, ...newRefs].join('، ');

        importedNodeCount += 1;
        hit.mrsIds.forEach((id) => importedMrsIds.add(id));

        const updated: CbsStatementValue = {
          ...base,
          previousProgressPercent: prevCum,
          currentProgressPercent: nextPeriodPct,
          invoiceReference: mergedInvoiceRef,
        };
        if (defaultUserOrgType === 'CONSULTANT') {
          updated.consultantProgressPercent = nextPeriodPct;
        } else if (defaultUserOrgType === 'EMPLOYER') {
          updated.employerProgressPercent = nextPeriodPct;
        } else {
          updated.contractorProgressPercent = nextPeriodPct;
        }
        return updated;
      });
    };

    if (activeStatementId === 'TEMP_DRAFT' && draftNewStatement) {
      const nextValues = buildUpdatedValues(draftNewStatement.values || []);
      if (importedNodeCount === 0) {
        showToast('فاکتورهای مصالح واجد شرایط قبلاً در این پیش‌نویس درج شده‌اند یا بودجه مستقیم بسته CBS صفر است.', 'info');
        return;
      }
      const existingPending = Array.isArray((draftNewStatement as any)._pendingLinkedMrsIds)
        ? ((draftNewStatement as any)._pendingLinkedMrsIds as string[])
        : [];
      setDraftNewStatement((prev) =>
        prev
          ? ({
              ...prev,
              values: nextValues,
              _pendingLinkedMrsIds: Array.from(new Set([...existingPending, ...Array.from(importedMrsIds)])),
            } as any)
          : prev
      );
      setHasUnsavedChanges(true);
    } else {
      const nextValues = buildUpdatedValues(activeStatement.values || []);
      if (importedNodeCount === 0) {
        showToast('فاکتورهای مصالح واجد شرایط قبلاً در این صورت‌وضعیت درج شده‌اند یا بودجه مستقیم بسته CBS صفر است.', 'info');
        return;
      }
      const updatedAll = allStatements.map((s) =>
        s.id === activeStatement.id
          ? {
              ...s,
              values: nextValues,
              updatedAt: Date.now(),
            }
          : s
      );
      persistAndSyncStatements(updatedAll);
      stampLinkedStatementOnMrs(Array.from(importedMrsIds), activeStatement.id);
    }

    const fallbackNote =
      extracted.unmappedFallbackCount > 0
        ? ` (${extracted.unmappedFallbackCount.toLocaleString('fa-IR')} فقره بدون کد WBS روی ردیف اصلی مصالح تخصیص یافت)`
        : '';
    showToast(
      `هزینه ${importedMrsIds.size.toLocaleString('fa-IR')} فاکتور مصالح تاییدشده به مبلغ ${Math.round(extracted.totalDirectCost).toLocaleString('fa-IR')} ${activeCurrency} در ${importedNodeCount.toLocaleString('fa-IR')} ردیف CBS فراخوانی و ثبت شد.${fallbackNote}`,
      'success'
    );
  };

  const updateProgress = (cbsId: string, value: number, type: 'percent' | 'cumulative_percent' | 'quantity', targetRole?: 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER') => {
    if (!activeStatement) return;

    const currentNum = parsePersianInt(activeStatement.number) || 1;
    const prevStatements = projectStatements.filter(s => {
      const st = String(s.status || '').toUpperCase();
      return (
        s.id !== activeStatement.id &&
        parsePersianInt(s.number) < currentNum &&
        st !== WorkflowStatus.DRAFT &&
        st !== 'DRAFT' &&
        st !== WorkflowStatus.REJECTED &&
        st !== 'REJECTED'
      );
    });

    let prevPercent = 0;
    prevStatements.forEach(s => {
      const v = s.values.find(val => val.cbsId === cbsId);
      if (v) {
        prevPercent += v.currentProgressPercent || 0;
      }
    });
    prevPercent = Math.min(maxCumPctPerNode, Math.max(0, prevPercent));

    const node = projectNodes.find(n => n.id === cbsId);
    if (!node) return;

    const calcVals = cbsCalculatedValues[node.id] || { quantity: 1, unitPrice: 0, budget: 0, weightPercent: 0 };
    const nodeTotalQty = (node.quantity && node.quantity > 0) ? node.quantity : (calcVals.quantity || 1);

    const maxAllowedPercent = Number((maxCumPctPerNode - prevPercent).toFixed(4));
    const minAllowedPercent = Number((-prevPercent).toFixed(4));

    let finalPercent = 0;
    let finalQuantity = 0;

    if (type === 'cumulative_percent') {
      // User entered total cumulative progress % up to this statement -> convert to current period % (allows negative rectification down to 0% cumulative)
      const targetCum = Math.min(maxCumPctPerNode, Math.max(0, value));
      if (value > maxCumPctPerNode) {
        showToast(`سقف پیشرفت تجمعی هر بسته کاری در این نوع پیمان ${maxCumPctPerNode}٪ است.`, 'error');
      } else if (value < 0) {
        showToast('درصد پیشرفت تجمعی نمی‌تواند منفی باشد.', 'error');
      }
      finalPercent = Number((targetCum - prevPercent).toFixed(2));
      finalQuantity = nodeTotalQty > 0 ? Number(((finalPercent / 100) * nodeTotalQty).toFixed(2)) : 0;
    } else if (type === 'percent') {
      if (value > maxAllowedPercent) {
        showToast(`سقف پیشرفت تجمعی ${maxCumPctPerNode}٪ است. حداکثر درصد مجاز برای این دوره: ${maxAllowedPercent.toFixed(1)}٪`, 'error');
        finalPercent = Number(maxAllowedPercent.toFixed(2));
      } else if (value < minAllowedPercent) {
        showToast(`درصد تجمعی نمی‌تواند منفی شود. حداقل مقدار اصلاحی مجاز: ${minAllowedPercent.toFixed(1)}٪`, 'error');
        finalPercent = Number(minAllowedPercent.toFixed(2));
      } else {
        finalPercent = value;
      }
      finalQuantity = nodeTotalQty > 0 ? Number(((finalPercent / 100) * nodeTotalQty).toFixed(2)) : 0;
    } else {
      const maxAllowedQuantity = nodeTotalQty > 0 ? (maxAllowedPercent / 100) * nodeTotalQty : 0;
      const minAllowedQuantity = nodeTotalQty > 0 ? (minAllowedPercent / 100) * nodeTotalQty : 0;
      if (maxAllowedQuantity > 0 && value > maxAllowedQuantity) {
        finalQuantity = maxAllowedQuantity;
        finalPercent = Number(maxAllowedPercent.toFixed(2));
      } else if (value < minAllowedQuantity) {
        finalQuantity = minAllowedQuantity;
        finalPercent = Number(minAllowedPercent.toFixed(2));
      } else {
        finalQuantity = value;
        finalPercent = nodeTotalQty > 0 ? Number(((value / nodeTotalQty) * 100).toFixed(2)) : 0;
        if (finalPercent > maxAllowedPercent) {
          finalPercent = Number(maxAllowedPercent.toFixed(2));
          finalQuantity = (maxAllowedPercent / 100) * nodeTotalQty;
        } else if (finalPercent < minAllowedPercent) {
          finalPercent = Number(minAllowedPercent.toFixed(2));
          finalQuantity = (minAllowedPercent / 100) * nodeTotalQty;
        }
      }
    }

    const defaultUserOrgType = (currentUser ? SystemAdminService.getOrganization(currentUser.orgId)?.type : 'CONTRACTOR') as 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER';
    const effectiveRole = targetRole || defaultUserOrgType || 'CONTRACTOR';
    if (
      targetRole &&
      currentUser &&
      currentUser.role !== 'SYSTEM_ADMIN' &&
      defaultUserOrgType &&
      targetRole !== defaultUserOrgType
    ) {
      showToast('شما مجاز به تغییر ستون سایر سازمان‌های طرف پیمان نیستید.', 'error');
      return;
    }

    if (activeStatementId === 'TEMP_DRAFT' && draftNewStatement) {
      setDraftNewStatement(prev => {
        if (!prev) return prev;
        const exists = prev.values.some(v => v.cbsId === cbsId);
        let newValues: CbsStatementValue[];
        if (exists) {
          newValues = prev.values.map(v => {
            if (v.cbsId === cbsId) {
              let updated = { ...v };
              if (effectiveRole === 'CONTRACTOR') {
                updated.contractorProgressPercent = finalPercent;
                updated.contractorQuantity = finalQuantity;
                updated.currentProgressPercent = finalPercent;
                updated.currentQuantity = finalQuantity;
              } else if (effectiveRole === 'CONSULTANT') {
                updated.consultantProgressPercent = finalPercent;
                updated.consultantQuantity = finalQuantity;
                updated.currentProgressPercent = finalPercent;
                updated.currentQuantity = finalQuantity;
              } else if (effectiveRole === 'EMPLOYER') {
                updated.employerProgressPercent = finalPercent;
                updated.employerQuantity = finalQuantity;
                updated.currentProgressPercent = finalPercent;
                updated.currentQuantity = finalQuantity;
              }
              return updated;
            }
            return v;
          });
        } else {
          const newItem: CbsStatementValue = {
            cbsId,
            currentProgressPercent: finalPercent,
            currentQuantity: finalQuantity,
            previousProgressPercent: prevPercent,
            contractorProgressPercent: effectiveRole === 'CONTRACTOR' ? finalPercent : 0,
            contractorQuantity: effectiveRole === 'CONTRACTOR' ? finalQuantity : 0,
            consultantProgressPercent: effectiveRole === 'CONSULTANT' ? finalPercent : undefined,
            consultantQuantity: effectiveRole === 'CONSULTANT' ? finalQuantity : undefined,
            employerProgressPercent: effectiveRole === 'EMPLOYER' ? finalPercent : undefined,
            employerQuantity: effectiveRole === 'EMPLOYER' ? finalQuantity : undefined,
          };
          newValues = [...prev.values, newItem];
        }
        return { ...prev, values: newValues };
      });
      return;
    }

    setAllStatements(prev => prev.map(s => {
      if (s.id === activeStatementId) {
        const exists = s.values.some(v => v.cbsId === cbsId);
        let newValues: CbsStatementValue[];
        if (exists) {
          newValues = s.values.map(v => {
            if (v.cbsId === cbsId) {
              let updated = { ...v };
              if (effectiveRole === 'CONTRACTOR') {
                updated.contractorProgressPercent = finalPercent;
                updated.contractorQuantity = finalQuantity;
                if (!s.status || s.status === WorkflowStatus.DRAFT || s.status === WorkflowStatus.IN_REVIEW || s.status === WorkflowStatus.APPROVED_INTERNAL) {
                  updated.currentProgressPercent = finalPercent;
                  updated.currentQuantity = finalQuantity;
                }
              } else if (effectiveRole === 'CONSULTANT') {
                updated.consultantProgressPercent = finalPercent;
                updated.consultantQuantity = finalQuantity;
                if (s.status === WorkflowStatus.SENT_TO_CONSULTANT || s.status === WorkflowStatus.IN_CONSULTANT_REVIEW || s.status === WorkflowStatus.APPROVED_BY_CONSULTANT) {
                  updated.currentProgressPercent = finalPercent;
                  updated.currentQuantity = finalQuantity;
                }
              } else if (effectiveRole === 'EMPLOYER') {
                updated.employerProgressPercent = finalPercent;
                updated.employerQuantity = finalQuantity;
                updated.currentProgressPercent = finalPercent;
                updated.currentQuantity = finalQuantity;
              }
              return updated;
            }
            return v;
          });
        } else {
          const newItem: CbsStatementValue = {
            cbsId,
            currentProgressPercent: finalPercent,
            currentQuantity: finalQuantity,
            previousProgressPercent: prevPercent,
            contractorProgressPercent: effectiveRole === 'CONTRACTOR' ? finalPercent : 0,
            contractorQuantity: effectiveRole === 'CONTRACTOR' ? finalQuantity : 0,
            consultantProgressPercent: effectiveRole === 'CONSULTANT' ? finalPercent : undefined,
            consultantQuantity: effectiveRole === 'CONSULTANT' ? finalQuantity : undefined,
            employerProgressPercent: effectiveRole === 'EMPLOYER' ? finalPercent : undefined,
            employerQuantity: effectiveRole === 'EMPLOYER' ? finalQuantity : undefined,
          };
          newValues = [...s.values, newItem];
        }
        return { ...s, values: newValues };
      }
      return s;
    }));
    setHasUnsavedChanges(true);
  };

  const handleSyncAllContractorToConsultant = () => {
    if (!activeStatement) return;
    setConfirmModal({
      isOpen: true,
      title: 'کپی مقادیر ادعایی پیمانکار به تایید مشاور',
      message: 'آیا مایلید کلیه مقادیر و درصدهای ادعایی پیمانکار عیناً به عنوان تایید مشاور ثبت شود؟',
      confirmLabel: 'بله، اعمال شود',
      onConfirm: () => {
        const updater = (values: CbsStatementValue[]) =>
          values.map(v => ({
            ...v,
            consultantProgressPercent: v.contractorProgressPercent !== undefined ? v.contractorProgressPercent : v.currentProgressPercent,
            consultantQuantity: v.contractorQuantity !== undefined ? v.contractorQuantity : v.currentQuantity,
            currentProgressPercent: v.contractorProgressPercent !== undefined ? v.contractorProgressPercent : v.currentProgressPercent,
            currentQuantity: v.contractorQuantity !== undefined ? v.contractorQuantity : v.currentQuantity
          }));

        if (activeStatementId === 'TEMP_DRAFT' && draftNewStatement) {
          setDraftNewStatement(prev => prev ? { ...prev, values: updater(prev.values) } : prev);
        } else {
          const updatedAll = allStatements.map(s => s.id === activeStatementId ? { ...s, values: updater(s.values), updatedAt: Date.now() } : s);
          persistAndSyncStatements(updatedAll);
        }
        setConfirmModal(prev => ({ ...prev, isOpen: false }));
        showToast('کلیه مقادیر ادعایی پیمانکار به بخش تایید مشاور کپی و ذخیره شد.', 'success');
      }
    });
  };

  const handleSyncAllConsultantToEmployer = () => {
    if (!activeStatement) return;
    setConfirmModal({
      isOpen: true,
      title: 'کپی مقادیر تایید مشاور به مصوب کارفرما',
      message: 'آیا مایلید کلیه مقادیر و درصدهای تایید مشاور عیناً به عنوان تایید کارفرما ثبت شود؟',
      confirmLabel: 'بله، اعمال شود',
      onConfirm: () => {
        const updater = (values: CbsStatementValue[]) =>
          values.map(v => {
            const p = v.consultantProgressPercent !== undefined ? v.consultantProgressPercent : (v.contractorProgressPercent !== undefined ? v.contractorProgressPercent : v.currentProgressPercent);
            const q = v.consultantQuantity !== undefined ? v.consultantQuantity : (v.contractorQuantity !== undefined ? v.contractorQuantity : v.currentQuantity);
            return {
              ...v,
              employerProgressPercent: p,
              employerQuantity: q,
              currentProgressPercent: p,
              currentQuantity: q
            };
          });

        if (activeStatementId === 'TEMP_DRAFT' && draftNewStatement) {
          setDraftNewStatement(prev => prev ? { ...prev, values: updater(prev.values) } : prev);
        } else {
          const updatedAll = allStatements.map(s => s.id === activeStatementId ? { ...s, values: updater(s.values), updatedAt: Date.now() } : s);
          persistAndSyncStatements(updatedAll);
        }
        setConfirmModal(prev => ({ ...prev, isOpen: false }));
        showToast('کلیه مقادیر تایید مشاور به بخش مصوب کارفرما کپی و ذخیره شد.', 'success');
      }
    });
  };

  const saveStatements = () => {
    const activeUser = currentUser || SystemAdminService.getCurrentUser();
    const activeUserOrg = activeUser?.orgId ? SystemAdminService.getOrganization(activeUser.orgId) : undefined;
    const formalName = activeUser ? formatUserDisplayFormal(activeUser, activeUserOrg) : 'کارشناس دفتر فنی';
    const nowTs = Date.now();

    if (activeStatementId === 'TEMP_DRAFT' && draftNewStatement) {
      const realId = `cbs_stmt_${nowTs}`;
      const pendingMrsIds: string[] = Array.isArray((draftNewStatement as any)._pendingLinkedMrsIds)
        ? ((draftNewStatement as any)._pendingLinkedMrsIds as string[])
        : [];
      const cleanDraft: any = { ...draftNewStatement };
      delete cleanDraft._pendingLinkedMrsIds;
      const savedStatement: CbsStatement = {
        ...cleanDraft,
        id: realId,
        createdById: activeUser?.id || draftNewStatement.createdById || '',
        assigneeId: activeUser?.id || draftNewStatement.assigneeId,
        assigneeName: formalName,
        status: WorkflowStatus.DRAFT,
        updatedAt: nowTs,
      };
      const updatedStatements = [...allStatements, savedStatement];
      persistAndSyncStatements(updatedStatements);
      if (pendingMrsIds.length > 0) {
        stampLinkedStatementOnMrs(pendingMrsIds, realId);
      }
      setDraftNewStatement(null);
      setActiveStatementId(realId);

      showToast('صورت‌وضعیت با موفقیت ثبت شد. اکنون می‌توانید از دکمه‌های گردش کار جهت بررسی یا ارسال اقدام نمایید.', 'success');
    } else {
      const updated = allStatements.map(s => {
        if (s.id === activeStatementId) {
          const isDraft = (s.status === WorkflowStatus.DRAFT || !s.status);
          return {
            ...s,
            assigneeId: s.assigneeId || (isDraft ? activeUser?.id : s.assigneeId),
            assigneeName: s.assigneeName || (isDraft ? formalName : s.assigneeName),
            createdById: s.createdById || activeUser?.id,
            updatedAt: nowTs,
          };
        }
        return s;
      });
      persistAndSyncStatements(updated);
      showToast('تغییرات صورت‌وضعیت با موفقیت ذخیره و در کارپوشه همگام‌سازی شد.', 'success');
    }
  };

  const openWorkflowModal = (item: CbsStatement, action: WorkflowAction) => {
    const freshestItem = allStatements.find((s) => s.id === item.id) || item;
    const isAdvancingAction =
      action === 'SUBMIT' ||
      action === 'SEND_TO_CONSULTANT' ||
      action === 'SEND_TO_EMPLOYER' ||
      action === 'FINAL_APPROVE';

    if (isAdvancingAction) {
      const stmtNum = parsePersianInt(freshestItem.number);
      const priorUnapproved = findPriorUnapprovedCbsStatement(stmtNum, freshestItem.id);
      if (priorUnapproved) {
        showToast(
          `پیش از تصویب نهایی صورت‌وضعیت قبلی (شماره ${priorUnapproved.number}) توسط کارفرما، ارسال یا تصویب دوره ${freshestItem.number} مجاز نیست.`,
          'error'
        );
        return;
      }

      if (
        (action === 'SUBMIT' || action === 'SEND_TO_CONSULTANT') &&
        freshestItem.statementType !== 'FINAL'
      ) {
        const { currentTotal } = getStatementStats(freshestItem);
        const hasAnyNonZeroProgress = (freshestItem.values || []).some(
          (v) => Math.abs(Number(v.currentProgressPercent || 0)) > 0.0001
        );
        // H2: Allow negative rectification statements (currentTotal < 0), only block completely zero-activity drafts
        if (currentTotal === 0 && !hasAnyNonZeroProgress) {
          showToast(
            'مبلغ کارکرد این دوره صفر است. پیش از ارسال برای بررسی، حداقل برای یک بسته کاری درصد پیشرفت یا اصلاحیه ثبت نمایید.',
            'error'
          );
          return;
        }
      }

      // H2: Client parity with C4 server rule — require linked approved minutes when project has approved minutes
      if (
        approvedCbsMinutesCount > 0 &&
        (!Array.isArray(freshestItem.selectedMinuteIds) || freshestItem.selectedMinuteIds.length === 0) &&
        freshestItem.statementType !== 'FINAL'
      ) {
        showToast(
          'برای این پروژه صورت‌جلسه مصوب کارفرما ثبت شده است. لطفاً پیش از ارسال یا تصویب صورت‌وضعیت، از دکمه «فراخوانی از صورت‌جلسات مصوب» برای اتصال مستندات کارکرد استفاده نمایید.',
          'error'
        );
        return;
      }

      // H2: Hard GMP Ceiling Gate for Cost-Plus contracts (aligned with server.ts)
      if (currentProject?.contractType === 'COST_PLUS' && costPlusCeilingMetrics.hasGmpCeiling) {
        const targetBd = getCbsStmtFinancialBreakdown(freshestItem, false);
        if (targetBd.effectiveCumulativeGross > costPlusCeilingMetrics.ceilingBudget + 1) {
          showToast(
            `جمع کارکرد تجمعی و حق‌الزحمه مدیریت پیمان (${Math.round(targetBd.effectiveCumulativeGross).toLocaleString('fa-IR')} ${activeCurrency}) از سقف قطعی GMP قرارداد (${Math.round(costPlusCeilingMetrics.ceilingBudget).toLocaleString('fa-IR')} ${activeCurrency}) فراتر رفته است. پیش از تصویب الحاقیه افزایش سقف، ارسال یا تصویب مجاز نیست.`,
            'error'
          );
          return;
        }
      }

      // High-Priority Anti-Double-Reimbursement Gate for Cost-Plus invoices across statements
      if (currentProject?.contractType === 'COST_PLUS') {
        const parentIds = new Set(projectNodes.map((n) => n.parentId).filter(Boolean));
        const seenInThisStmt = new Set<string>();
        for (const v of freshestItem.values || []) {
          if (parentIds.has(v.cbsId)) continue;
          if (Math.abs(Number(v.currentProgressPercent || 0)) <= 0.0001) continue;
          const tokens = String(v.invoiceReference || '')
            .split(/[,،;|\n]+/)
            .map((t) => t.trim())
            .filter(Boolean);
          for (const rawTok of tokens) {
            const normTok = normalizeInvoiceRef(rawTok);
            if (!normTok) continue;
            const prevStmtNum = costPlusClaimedInvoiceMap[normTok];
            if (prevStmtNum) {
              showToast(
                `شماره فاکتور/سند مثبته «${rawTok}» قبلاً در صورت‌وضعیت شماره ${prevStmtNum} این پروژه لحاظ شده است و امکان ادعای مجدد آن در قرارداد مدیریت پیمان وجود ندارد.`,
                'error'
              );
              return;
            }
            if (seenInThisStmt.has(normTok)) {
              showToast(
                `شماره فاکتور/سند مثبته «${rawTok}» در بیش از یک ردیف از همین صورت‌وضعیت تکرار شده است. لطفاً پیش از ارسال اصلاح نمایید.`,
                'error'
              );
              return;
            }
            seenInThisStmt.add(normTok);
          }
        }
      }
    }

    // H7: Protect CBS/Lump-Sum statements linked to active adjustments from rejection or unfreezing
    if (action === 'REJECT' || action === 'UNFREEZE_BY_VARIATION') {
      try {
        const adjs = JSON.parse(localStorage.getItem('hamyar_adjustments') || '[]');
        const hasActiveAdj =
          Array.isArray(adjs) &&
          adjs.some(
            (a: any) =>
              a &&
              !a.isArchived &&
              String(a.status || '').trim().toUpperCase() !== 'REJECTED' &&
              String(a.statementId || '').trim() === String(freshestItem.id).trim()
          );
        if (hasActiveAdj) {
          showToast(
            'برای این صورت‌وضعیت سند تعدیل فعال ثبت شده است؛ پیش از رد یا بازگشایی صورت‌وضعیت، ابتدا سند تعدیل مرتبط را تعیین تکلیف نمایید.',
            'error'
          );
          return;
        }
      } catch {}
    }

    setWorkflowItem(freshestItem);
    setWorkflowActionType(action);
    setWorkflowComment("");
    setWorkflowAssignee("");
    const isNoSigAction = action === 'REASSIGN' || action === 'REJECT' || action === 'RETURN_TO_CONTRACTOR' || action === 'RETURN_TO_CONSULTANT';
    const hrSig = HRService.getUserSignature(currentUser) || currentUser?.signature;
    setAttachWorkflowSignature(!isNoSigAction && !!hrSig);
    setWorkflowModalOpen(true);

    const isSystemAdmin = currentUser?.role === "SYSTEM_ADMIN";
    const orgs = SystemAdminService.getOrganizations();
    const resolvedOrgs = currentProject
      ? SystemAdminService.resolveProjectParticipatingOrgs(currentProject)
      : null;

    if (
      action === "SUBMIT" ||
      action === "REASSIGN" ||
      action === "APPROVE" ||
      action === "REJECT" ||
      action === "FINAL_APPROVE"
    ) {
      if (currentUser) {
        let users = SystemAdminService.getUsers().filter((u) => u.isActive);
        if (!isSystemAdmin) {
          users = users.filter((u) => u.orgId === currentUser.orgId);
        }
        setOrgUsers(filterWorkflowUsers(users, currentUser));
      }
    } else if (
      action === "SEND_TO_CONSULTANT" ||
      action === "RETURN_TO_CONSULTANT"
    ) {
      if (isSystemAdmin) {
        const users = SystemAdminService.getUsers().filter((u) => u.isActive);
        setOrgUsers(filterWorkflowUsers(users, currentUser));
      } else {
        const consultantOrg =
          resolvedOrgs?.consultantOrg ||
          (currentProject?.consultantOrgId ? orgs.find((o) => o.id === currentProject.consultantOrgId) : undefined) ||
          orgs.find((o) => o.type === OrganizationType.CONSULTANT);
        if (consultantOrg) {
          const users = SystemAdminService.getUsers().filter(
            (u) => u.orgId === consultantOrg.id && u.isActive,
          );
          setOrgUsers(filterWorkflowUsers(users, currentUser));
        } else {
          setOrgUsers([]);
          if (action !== "RETURN_TO_CONSULTANT") {
            showToast("سازمان مشاور برای این قرارداد تعریف نشده است.", 'error');
          }
        }
      }
    } else if (action === "SEND_TO_EMPLOYER") {
      if (isSystemAdmin) {
        const users = SystemAdminService.getUsers().filter((u) => u.isActive);
        setOrgUsers(filterWorkflowUsers(users, currentUser));
      } else {
        const employerOrg =
          resolvedOrgs?.employerOrg ||
          (currentProject?.employerOrgId ? orgs.find((o) => o.id === currentProject.employerOrgId) : undefined) ||
          orgs.find((o) => o.type === OrganizationType.EMPLOYER);
        if (employerOrg) {
          const users = SystemAdminService.getUsers().filter(
            (u) => u.orgId === employerOrg.id && u.isActive,
          );
          setOrgUsers(filterWorkflowUsers(users, currentUser));
        } else {
          setOrgUsers([]);
          showToast("سازمان کارفرما برای این قرارداد تعریف نشده است.", 'error');
        }
      }
    } else if (action === "RETURN_TO_CONTRACTOR") {
      if (isSystemAdmin) {
        const users = SystemAdminService.getUsers().filter((u) => u.isActive);
        setOrgUsers(filterWorkflowUsers(users, currentUser));
      } else {
        const targetOrgId = item.ownerOrgId;
        const contractorOrg =
          (targetOrgId ? orgs.find((o) => o.id === targetOrgId) : undefined) ||
          resolvedOrgs?.contractorOrg ||
          (currentProject?.contractorOrgId ? orgs.find((o) => o.id === currentProject.contractorOrgId) : undefined) ||
          orgs.find((o) => o.type === OrganizationType.CONTRACTOR);
        if (contractorOrg) {
          const users = SystemAdminService.getUsers().filter(
            (u) => u.orgId === contractorOrg.id && u.isActive,
          );
          setOrgUsers(filterWorkflowUsers(users, currentUser));
        } else {
          setOrgUsers([]);
        }
      }
    }
  };

  const getRoleSignatory = useCallback((roleKey: string, customStatement?: any) => {
    const proj = projects.find(p => String(p.id) === String(selectedProjectId)) || currentProject || {};
    const targetObj = customStatement || activeStatement || {};
    const history = (targetObj?.workflowHistory || []) as any[];

    const findEventForRole = (targetRoleKey: string): any => {
      return [...history].reverse().find(e => e && e.signature && HRService.matchWorkflowEventToRole(e, targetRoleKey, proj));
    };

    // 1. Committed signature recorded in document workflowHistory (always preserved)
    const matchedEv = findEventForRole(roleKey);
    if (matchedEv) {
      const hrProfile = HRService.getUserHRProfile({
        id: matchedEv.actorUserId,
        username: matchedEv.actorName,
        fullName: matchedEv.actorName,
        actorName: matchedEv.actorName,
        actorTitle: matchedEv.actorTitle,
        actorOrgId: matchedEv.actorOrgId,
        actorOrgType: matchedEv.actorOrgType,
        roleKey: matchedEv.roleKey
      }, proj);
      const sig = matchedEv.signature || hrProfile.signature || HRService.getUserSignature({ id: matchedEv.actorUserId, fullName: matchedEv.actorName });
      const evIdentity = resolveFullUserIdentity(matchedEv.actorUserId || undefined, {
        name: hrProfile.fullName || matchedEv.actorName,
        title: hrProfile.jobTitle || matchedEv.actorTitle || hrProfile.jobLevel,
        orgId: hrProfile.orgId || matchedEv.actorOrgId,
        orgName: hrProfile.organization?.name || matchedEv.actorOrgName,
        orgType: hrProfile.orgType || matchedEv.actorOrgType,
      });
      return {
        name: evIdentity.fullName || hrProfile.fullName || matchedEv.actorName || 'امضاء کننده گزارش',
        title: evIdentity.jobTitle || hrProfile.jobTitle || matchedEv.actorTitle || hrProfile.jobLevel || 'امضاء الکترونیکی',
        orgName: evIdentity.orgName || hrProfile.organization?.name || matchedEv.actorOrgName || '',
        signature: sig,
        date: formatSignatureDate(matchedEv.signatureDate || matchedEv.timestamp)
      };
    }

    // 2. Preview current logged-in user's signature in their own role box if toggle or sender lock is active
    const isLocked = areDocsLockedForSender(targetObj?.id ? [targetObj] : [], proj as any);
    const effectiveInclude = isLocked || includeCbsReportSignatures;
    if (effectiveInclude && currentUser) {
      const curProfile = HRService.getUserHRProfile(currentUser, proj);
      if (curProfile && curProfile.roleKey === roleKey) {
        const curSig =
          curProfile.signature ||
          HRService.getUserSignature(currentUser) ||
          currentUser.signature ||
          HRService.generateDefaultSignature(currentUser);
        const curIdentity = resolveFullUserIdentity(currentUser);
        return {
          name: curIdentity.fullName || curProfile.fullName || currentUser.fullName || currentUser.username || '',
          title: curIdentity.jobTitle || curProfile.jobTitle || curProfile.jobLevel || currentUser.jobTitle || '',
          orgName: curIdentity.orgName || curProfile.organization?.name || '',
          signature: curSig,
          date: formatSignatureDate()
        };
      }
    }

    if (roleKey === 'contractor_tech') {
      return { name: 'کارشناس / سرپرست دفتر فنی', title: 'بخش مهندسی و دفتر فنی پیمانکار', signature: undefined, date: undefined };
    }
    if (roleKey === 'contractor_head') {
      return { name: 'سرپرست واحد فنی', title: 'سرپرست واحد فنی پیمانکار', signature: undefined, date: undefined };
    }
    if (roleKey === 'contractor_site') {
      return { name: 'سرپرست کارگاه / مدیر پروژه', title: 'سرپرست کارگاه پیمانکار', signature: undefined, date: undefined };
    }
    if (roleKey === 'consultant_tech') {
      return { name: 'کارشناس / ناظر مقیم', title: 'دستگاه نظارت و مشاور', signature: undefined, date: undefined };
    }
    if (roleKey === 'consultant_head') {
      return { name: 'سرپرست واحد نظارت', title: 'دستگاه نظارت و مشاور', signature: undefined, date: undefined };
    }
    if (roleKey === 'consultant') {
      return { name: 'سرپرست نظارت / مدیر پروژه مشاور', title: 'دستگاه نظارت و مشاور', signature: undefined, date: undefined };
    }
    if (roleKey === 'employer_tech') {
      return { name: 'کارشناس / بررسی‌کننده', title: 'دستگاه اجرایی و کارفرما', signature: undefined, date: undefined };
    }
    if (roleKey === 'employer_head') {
      return { name: 'سرپرست واحد / مدیر گروه', title: 'دستگاه اجرایی و کارفرما', signature: undefined, date: undefined };
    }
    if (roleKey === 'employer') {
      return { name: 'مدیر طرح / نماینده کارفرما', title: 'دستگاه اجرایی و کارفرما', signature: undefined, date: undefined };
    }

    return null;
  }, [selectedProjectId, projects, currentProject, activeStatement, includeCbsReportSignatures, currentUser]);

  const renderSigCard = (label: string, data: { name?: string; title?: string; signature?: string; date?: string } | null) => (
    <div 
      className="sig-card border border-stone-200 rounded-md p-1 bg-white flex flex-col justify-between min-h-[105px] text-right overflow-hidden shadow-2xs"
      style={{ minHeight: '100px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', border: '1px solid #cbd5e1', borderRadius: '5px', padding: '4px', background: '#ffffff', boxSizing: 'border-box' }}
    >
      <div>
        <div className="font-black text-stone-900 text-[8.5px] leading-tight truncate text-center" title={label}>{label}</div>
        {data?.name && (
          <div className="text-[8px] text-stone-700 font-bold mt-0.5 bg-stone-100 px-0.5 py-0.5 rounded text-center truncate" title={data.name}>
            {data.name}
          </div>
        )}
      </div>

      {data?.signature ? (
        <div className="my-0.5 flex flex-col items-center justify-center">
          <img src={data.signature} alt={label} className="max-h-7 max-w-[75px] object-contain filter contrast-125" style={{ maxHeight: '28px', maxWidth: '75px', objectFit: 'contain' }} />
          <div className="text-[7px] text-emerald-700 font-bold flex items-center gap-0.5 mt-0.5">
            <CheckCircle2 size={8} />
            <span className="truncate">امضاء معتبر</span>
          </div>
        </div>
      ) : (
        <div className="my-1 text-center">
          <div className="text-stone-400 text-[8px] italic">مهر / امضاء</div>
        </div>
      )}

      <div className="border-t border-stone-200 pt-0.5 text-[7.5px] text-stone-500 text-center font-mono truncate" style={{ borderTop: '1px solid #e2e8f0', paddingTop: '2px', fontSize: '7.5px' }}>
        {data?.date ? data.date : 'نام و امضاء'}
      </div>
    </div>
  );

  const handleOpenReportModal = (
    statement: CbsStatement | null,
    kind?: CbsStatementReportKind,
  ) => {
    setReportModalStatement(statement);
    setReportModalKind(
      kind || (detailsSubTab === 'comparison' ? 'TRI_PARTY_AUDIT' : 'COVER_SHEET'),
    );
    setIsReportModalOpen(true);
  };

  const handleWorkflowSubmit = () => {
    if (!workflowItem || !workflowActionType || !currentUser) return;

    const isRejectAction = workflowActionType === "REJECT";
    const hrSig = !isRejectAction
      ? HRService.getUserSignature(currentUser) ||
        currentUser?.signature ||
        HRService.generateDefaultSignature(currentUser)
      : undefined;

    try {
      let targetOrgId: string | undefined;
      const orgs = SystemAdminService.getOrganizations();
      const resolvedOrgs = currentProject
        ? SystemAdminService.resolveProjectParticipatingOrgs(currentProject)
        : null;

      if (
        workflowActionType === "SEND_TO_CONSULTANT" ||
        workflowActionType === "RETURN_TO_CONSULTANT"
      ) {
        const consultantOrg =
          resolvedOrgs?.consultantOrg ||
          (currentProject?.consultantOrgId ? orgs.find((o) => o.id === currentProject.consultantOrgId) : undefined) ||
          orgs.find((o) => o.type === OrganizationType.CONSULTANT);
        if (consultantOrg) targetOrgId = consultantOrg.id;
      } else if (workflowActionType === "SEND_TO_EMPLOYER") {
        const employerOrg =
          resolvedOrgs?.employerOrg ||
          (currentProject?.employerOrgId ? orgs.find((o) => o.id === currentProject.employerOrgId) : undefined) ||
          orgs.find((o) => o.type === OrganizationType.EMPLOYER);
        if (employerOrg) targetOrgId = employerOrg.id;
      } else if (workflowActionType === "RETURN_TO_CONTRACTOR") {
        const contractOrgId = workflowItem.ownerOrgId;
        const contractorOrg =
          (contractOrgId ? orgs.find((o) => o.id === contractOrgId) : undefined) ||
          resolvedOrgs?.contractorOrg ||
          (currentProject?.contractorOrgId ? orgs.find((o) => o.id === currentProject.contractorOrgId) : undefined) ||
          orgs.find((o) => o.type === OrganizationType.CONTRACTOR);
        if (contractorOrg) targetOrgId = contractorOrg.id;
      }

      let assigneeNameWithTitle: string | undefined;
      if (workflowAssignee && workflowAssignee.includes(",")) {
        const ids = workflowAssignee.split(",").map(id => id.trim());
        const allUsers = SystemAdminService.getUsers();
        const names = ids.map(id => {
          const u = allUsers.find(user => user.id === id);
          if (u) {
            const o = u.orgId ? SystemAdminService.getOrganization(u.orgId) : undefined;
            return formatUserDisplayFormal(u, o);
          }
          return "";
        }).filter(n => n !== "");
        assigneeNameWithTitle = names.join("، ");
      } else {
        const assigneeUser = eligibleUsers.find((u) => u.id === workflowAssignee) || orgUsers.find((u) => u.id === workflowAssignee) || SystemAdminService.getUsers().find((u) => u.id === workflowAssignee);
        const assigneeOrg = assigneeUser?.orgId ? SystemAdminService.getOrganization(assigneeUser.orgId) : undefined;
        assigneeNameWithTitle = assigneeUser
          ? formatUserDisplayFormal(assigneeUser, assigneeOrg)
          : undefined;
      }

      const sigToAttach = attachWorkflowSignature && !isRejectAction && hrSig ? hrSig : undefined;

      const payload = {
        assigneeId: workflowAssignee,
        assigneeName: assigneeNameWithTitle,
        comment: workflowComment,
        targetOrgId: targetOrgId,
        attachSignature: isRejectAction ? false : !!attachWorkflowSignature,
        signature: sigToAttach,
        roleKey: getRoleKeyForUser(currentUser),
      };

      // Always operate on the freshest statement record so any recent unsaved progress edits are preserved
      const liveWorkflowTarget = allStatements.find((s) => s.id === workflowItem.id) || workflowItem;

      // H7: Re-verify linked-adjustment lock before committing REJECT or UNFREEZE_BY_VARIATION
      if (workflowActionType === 'REJECT' || workflowActionType === 'UNFREEZE_BY_VARIATION') {
        try {
          const adjs = JSON.parse(localStorage.getItem('hamyar_adjustments') || '[]');
          const hasActiveAdj =
            Array.isArray(adjs) &&
            adjs.some(
              (a: any) =>
                a &&
                !a.isArchived &&
                String(a.status || '').trim().toUpperCase() !== 'REJECTED' &&
                String(a.statementId || '').trim() === String(liveWorkflowTarget.id).trim()
            );
          if (hasActiveAdj) {
            showToast(
              'برای این صورت‌وضعیت سند تعدیل فعال ثبت شده است؛ امکان رد یا بازگشایی صورت‌وضعیت وجود ندارد.',
              'error'
            );
            return;
          }
        } catch {}
      }

      // H2: Re-verify contractual gates against freshest record before committing workflow transition
      const isAdvancingWorkflow =
        workflowActionType === 'SUBMIT' ||
        workflowActionType === 'SEND_TO_CONSULTANT' ||
        workflowActionType === 'SEND_TO_EMPLOYER' ||
        workflowActionType === 'FINAL_APPROVE';
      if (isAdvancingWorkflow) {
        if (currentProject?.contractType === 'COST_PLUS' && costPlusCeilingMetrics.hasGmpCeiling) {
          const liveBd = getCbsStmtFinancialBreakdown(liveWorkflowTarget, false);
          if (liveBd.effectiveCumulativeGross > costPlusCeilingMetrics.ceilingBudget + 1) {
            showToast(
              `کارکرد تجمعی و حق‌الزحمه (${Math.round(liveBd.effectiveCumulativeGross).toLocaleString('fa-IR')} ${activeCurrency}) از سقف GMP قرارداد (${Math.round(costPlusCeilingMetrics.ceilingBudget).toLocaleString('fa-IR')} ${activeCurrency}) فراتر رفته و قابل ارسال یا تصویب نیست.`,
              'error'
            );
            return;
          }
        }

        if (currentProject?.contractType === 'COST_PLUS') {
          const parentIds = new Set(projectNodes.map((n) => n.parentId).filter(Boolean));
          const missingVouchersLive = (liveWorkflowTarget.values || []).filter(
            (v) => !parentIds.has(v.cbsId) && Number(v.currentProgressPercent || 0) > 0 && !String(v.invoiceReference || '').trim()
          ).length;
          if (missingVouchersLive > 0 && String(workflowComment || '').trim().length < 5) {
            showToast(
              `برای ${missingVouchersLive.toLocaleString('fa-IR')} ردیف دارای کارکرد در این قرارداد مدیریت پیمان شماره فاکتور/سند مثبته ثبت نشده است. لطفاً اسناد مثبته را تکمیل کنید یا توجیه مستند (حداقل ۵ کاراکتر) در کادر توضیحات وارد نمایید.`,
              'error'
            );
            return;
          }
        }

        if (
          (workflowActionType === 'SEND_TO_EMPLOYER' || workflowActionType === 'FINAL_APPROVE') &&
          (activeClaimedQcSummary.totalOpenNcrsOnClaimed > 0 || activeClaimedQcSummary.totalPendingHoldPointsOnClaimed > 0) &&
          String(workflowComment || '').trim().length < 5
        ) {
          showToast(
            'روی ردیف‌های دارای کارکرد این صورت‌وضعیت، عدم انطباق باز (NCR) یا نقطه توقف بازرسی (Hold Point) تاییدنشده وجود دارد. برای ارسال به کارفرما یا تصویب نهایی، ثبت توجیه مهندسی در توضیحات الزامی است.',
            'error'
          );
          return;
        }
      }

      // Perform the action via central WorkflowService
      const updatedItem = WorkflowService.performAction(
        liveWorkflowTarget as any,
        workflowActionType,
        currentUser,
        payload,
      ) as any;

      // Auto-stamp untouched Employer approval columns when Employer performs FINAL_APPROVE (matching server freeze)
      const actorOrgType = currentUser.orgId
        ? SystemAdminService.getOrganization(currentUser.orgId)?.type
        : undefined;
      const isEmployerFinalizing =
        actorOrgType === OrganizationType.EMPLOYER &&
        (workflowActionType === 'FINAL_APPROVE' ||
          updatedItem.isFinalFrozen ||
          String(updatedItem.status || '').toUpperCase() === WorkflowStatus.APPROVED_BY_EMPLOYER);

      const finalValues = isEmployerFinalizing
        ? (updatedItem.values || []).map((v: CbsStatementValue) => {
            const resolvedPct =
              v.employerProgressPercent !== undefined
                ? v.employerProgressPercent
                : v.consultantProgressPercent !== undefined
                  ? v.consultantProgressPercent
                  : v.contractorProgressPercent !== undefined
                    ? v.contractorProgressPercent
                    : v.currentProgressPercent || 0;
            const resolvedQty =
              v.employerQuantity !== undefined
                ? v.employerQuantity
                : v.consultantQuantity !== undefined
                  ? v.consultantQuantity
                  : v.contractorQuantity !== undefined
                    ? v.contractorQuantity
                    : v.currentQuantity || 0;
            return {
              ...v,
              employerProgressPercent: resolvedPct,
              employerQuantity: resolvedQty,
              currentProgressPercent: resolvedPct,
              currentQuantity: resolvedQty,
            };
          })
        : updatedItem.values;

      // Update state & localStorage with full financial summary, immutable Employer snapshot & EVM sync
      const stampedDraft: CbsStatement = {
        ...(updatedItem as CbsStatement),
        values: finalValues,
        updatedAt: Date.now(),
      };

      let stampedItem: CbsStatement = stampedDraft;
      if (isEmployerFinalizing && !(stampedDraft as any).financialSnapshot) {
        const freezeBreakdown = getCbsStmtFinancialBreakdown(stampedDraft, false);
        const nowIso = new Date().toISOString();
        const frozenByLabel = currentUser?.fullName || currentUser?.username || 'کارفرما';
        const d = freezeBreakdown.deductions;
        stampedItem = {
          ...stampedDraft,
          isFinalFrozen: true,
          frozenAt: nowIso,
          frozenBy: frozenByLabel,
          previousAmount: freezeBreakdown.previousGross,
          grossAmount: freezeBreakdown.periodGross,
          cumulativeAmount: freezeBreakdown.cumulativeGross,
          managementFeeAmount: d.managementFeeAmount,
          prevManagementFeeAmount: d.prevManagementFeeAmount,
          cumulativeManagementFeeAmount: d.cumManagementFeeAmount,
          effectivePeriodGrossAmount: d.effectivePeriodGross,
          cumulativeEffectiveGrossAmount: d.cumulativeGross,
          totalDeductions: d.totalDeductions,
          vatAmount: d.vatAmount,
          netAmount: d.netPayable,
          netPayableAmount: d.netPayable,
          periodProgressPercent: Number(freezeBreakdown.periodProgressPct.toFixed(2)),
          cumulativeProgressPercent: Number(freezeBreakdown.cumulativeProgressPct.toFixed(2)),
          financialSnapshot: {
            previousGrossAmount: freezeBreakdown.previousGross,
            periodGrossAmount: freezeBreakdown.periodGross,
            cumulativeGrossAmount: freezeBreakdown.cumulativeGross,
            managementFeeAmount: d.managementFeeAmount,
            ...(d.isCostPlus
              ? {
                  prevManagementFeeAmount: d.prevManagementFeeAmount,
                  cumulativeManagementFeeAmount: d.cumManagementFeeAmount,
                }
              : {}),
            effectivePeriodGrossAmount: d.effectivePeriodGross,
            cumulativeEffectiveGrossAmount: d.cumulativeGross,
            periodRetention: d.performanceBond,
            periodInsurance: d.insurance,
            periodTax: d.withholdingTax,
            periodAdvanceRecovery: d.advanceAmortization,
            periodTotalDeductions: d.totalDeductions,
            periodVat: d.vatAmount,
            periodNetPayable: d.netPayable,
            periodProgressPercent: Number(freezeBreakdown.periodProgressPct.toFixed(2)),
            cumulativeProgressPercent: Number(freezeBreakdown.cumulativeProgressPct.toFixed(2)),
            applyStatutoryDeductions: d.applyDed,
            applyVat: d.applyVat,
            rates: {
              performanceBondPercent: d.performanceBondPercent,
              insurancePercent: d.insurancePercent,
              withholdingTaxPercent: d.withholdingTaxPercent,
              advancePercent: d.advancePercent,
              vatPercent: d.vatPercent,
              managementFeePercent: d.managementFeePercent,
            },
            frozenAt: nowIso,
            frozenBy: frozenByLabel,
          },
        } as any;
      }

      const updatedStatements = allStatements.map((s) =>
        s.id === stampedItem.id ? stampedItem : s,
      );
      persistAndSyncStatements(updatedStatements);

      if (isRejectAction) {
        releaseLinkedStatementOnMrs([String(stampedItem.id)]);
      }

      // Close modal
      setWorkflowModalOpen(false);
      
      // Update activeStatement if currently selected
      if (activeStatementId === updatedItem.id) {
        setActiveStatementId(updatedItem.id);
      }
      
      const successMsg = `عملیات گردش کار (${WorkflowService.getActionLabel(workflowActionType, SystemAdminService.getOrganization(currentUser.orgId)?.type)}) با موفقیت انجام شد.`;
      showToast(successMsg, 'success');
    } catch (error: any) {
      showToast("خطا در انجام عملیات: " + error.message, 'error');
    }
  };

  const handleExportCbsExcel = (targetStmt?: CbsStatement) => {
    const stmt = targetStmt || activeStatement;
    if (!stmt || projectNodes.length === 0) {
      showToast('صورت‌وضعیت یا ساختار شکست معتبری برای خروجی اکسل یافت نشد.', 'error');
      return;
    }

    const currentNum = parsePersianInt(stmt.number) || 1;
    const prevStmts = projectStatements
      .filter(s => {
        const st = String(s.status || '').toUpperCase();
        return (
          s.id !== stmt.id &&
          parsePersianInt(s.number) < currentNum &&
          st !== WorkflowStatus.DRAFT &&
          st !== 'DRAFT' &&
          st !== WorkflowStatus.REJECTED &&
          st !== 'REJECTED'
        );
      })
      .sort((a, b) => parsePersianInt(a.number) - parsePersianInt(b.number));

    const getEffBudget = (id: string, fallback = 0) =>
      effectiveDirectBudgets[id] !== undefined && effectiveDirectBudgets[id] > 0
        ? effectiveDirectBudgets[id]
        : cbsCalculatedValues[id]?.budget !== undefined && cbsCalculatedValues[id].budget > 0
          ? cbsCalculatedValues[id].budget
          : fallback;

    const getEffWeight = (id: string, fallback = 0) =>
      cbsCalculatedValues[id]?.weightPercent !== undefined && cbsCalculatedValues[id].weightPercent > 0
        ? cbsCalculatedValues[id].weightPercent
        : fallback;

    const metrics: Record<string, {
      prevPct: number;
      currPct: number;
      cumPct: number;
      contPct: number;
      consPct: number;
      empPct: number;
      prevVal: number;
      currVal: number;
      cumVal: number;
    }> = {};

    const calcMetrics = (nodeId: string): { prev: number; curr: number; cont: number; cons: number; emp: number } => {
      const node = projectNodes.find(n => n.id === nodeId);
      if (!node) return { prev: 0, curr: 0, cont: 0, cons: 0, emp: 0 };

      const effBud = getEffBudget(node.id, node.budget);
      const children = projectNodes.filter(n => n.parentId === nodeId);
      let prev = 0;
      let curr = 0;
      let cont = 0;
      let cons = 0;
      let emp = 0;

      if (children.length === 0) {
        prevStmts.forEach(ps => {
          const pv = ps.values.find(v => v.cbsId === nodeId);
          if (pv) prev += Number(pv.currentProgressPercent || 0);
        });
        prev = Math.min(maxCumPctPerNode, Math.max(0, prev));

        const sv = stmt.values.find(v => v.cbsId === nodeId);
        if (sv) {
          curr = Number(sv.currentProgressPercent || 0);
          cont = sv.contractorProgressPercent !== undefined ? Number(sv.contractorProgressPercent) : curr;
          cons = sv.consultantProgressPercent !== undefined ? Number(sv.consultantProgressPercent) : cont;
          emp = sv.employerProgressPercent !== undefined ? Number(sv.employerProgressPercent) : cons;
        }
      } else {
        let sumPrev = 0;
        let sumCurr = 0;
        let sumCont = 0;
        let sumCons = 0;
        let sumEmp = 0;
        children.forEach(ch => {
          const res = calcMetrics(ch.id);
          const chBud = getEffBudget(ch.id, ch.budget);
          sumPrev += (res.prev / 100) * chBud;
          sumCurr += (res.curr / 100) * chBud;
          sumCont += (res.cont / 100) * chBud;
          sumCons += (res.cons / 100) * chBud;
          sumEmp += (res.emp / 100) * chBud;
        });
        if (effBud > 0) {
          prev = (sumPrev / effBud) * 100;
          curr = (sumCurr / effBud) * 100;
          cont = (sumCont / effBud) * 100;
          cons = (sumCons / effBud) * 100;
          emp = (sumEmp / effBud) * 100;
        }
      }

      const cumPct = Math.min(maxCumPctPerNode, Math.max(0, prev + curr));
      metrics[nodeId] = {
        prevPct: prev,
        currPct: curr,
        cumPct,
        contPct: cont,
        consPct: cons,
        empPct: emp,
        prevVal: (prev / 100) * effBud,
        currVal: (curr / 100) * effBud,
        cumVal: (cumPct / 100) * effBud,
      };
      return { prev, curr, cont, cons, emp };
    };

    projectNodes.filter(n => !n.parentId).forEach(rn => calcMetrics(rn.id));

    const orderedNodes: { node: CbsNode; depth: number; hasChildren: boolean }[] = [];
    const walkTree = (parentId: string | null, depth = 0) => {
      projectNodes
        .filter(n => n.parentId === parentId)
        .sort((a, b) => (a.code || '').localeCompare(b.code || '', undefined, { numeric: true, sensitivity: 'base' }))
        .forEach(n => {
          const hasChildren = projectNodes.some(c => c.parentId === n.id);
          orderedNodes.push({ node: n, depth, hasChildren });
          walkTree(n.id, depth + 1);
        });
    };
    walkTree(null);

    const isCostPlus = currentProject?.contractType === 'COST_PLUS';
    const isLumpSum = currentProject?.contractType === 'LUMP_SUM';

    const breakdownRows = orderedNodes.map(({ node, depth, hasChildren }, idx) => {
      const m = metrics[node.id] || {
        prevPct: 0, currPct: 0, cumPct: 0, contPct: 0, consPct: 0, empPct: 0,
        prevVal: 0, currVal: 0, cumVal: 0,
      };
      const effBud = getEffBudget(node.id, node.budget);
      const effW = getEffWeight(node.id, node.weightPercent);
      const sv = stmt.values.find(v => v.cbsId === node.id);
      const nodeFeePct = isCostPlus ? resolveCostPlusNodeFeeInfo(node, currentProject).feePercent : 0;

      return {
        'ردیف': idx + 1,
        'کد ساختار': node.code,
        'نوع گره': hasChildren ? 'سرفصل تجمیعی' : 'ردیف مبنای پرداخت',
        'شرح بسته کاری / فعالیت': `${'   '.repeat(Math.min(4, depth))}${node.title}`,
        'واحد': node.unit || '-',
        [`بودجه ردیف BAC (${activeCurrency})`]: Math.round(effBud),
        'وزن (٪)': Number(effW.toFixed(3)),
        'تجمعی قبلی (٪)': Number(m.prevPct.toFixed(2)),
        'ادعای پیمانکار (٪)': Number(m.contPct.toFixed(2)),
        'تایید مشاور (٪)': Number(m.consPct.toFixed(2)),
        'تصویب کارفرما (٪)': Number(m.empPct.toFixed(2)),
        'پیشرفت این دوره (٪)': Number(m.currPct.toFixed(2)),
        'تجمعی کل (٪)': Number(m.cumPct.toFixed(2)),
        [`کارکرد قبلی (${activeCurrency})`]: Math.round(m.prevVal),
        [`کارکرد این دوره (${activeCurrency})`]: Math.round(m.currVal),
        [`کارکرد تجمعی (${activeCurrency})`]: Math.round(m.cumVal),
        ...(isLumpSum ? { 'شرط آزادسازی مرحله': node.milestoneCondition || '-' } : {}),
        ...(isCostPlus ? { 'حق‌الزحمه مدیریت (٪)': nodeFeePct, 'شماره سند مثبته': sv?.invoiceReference || '-' } : {}),
        'یادداشت / مستندات': sv?.milestoneNote || '-',
      };
    });

    // C3: Use unified authoritative breakdown (honors frozen financialSnapshot, isFeeExempt, TIERED_BY_CATEGORY, FIXED_FEE_PLUS_PERCENT, and FEE_INCLUSIVE)
    const excelBreakdown = getCbsStmtFinancialBreakdown(stmt, false);
    const deds = excelBreakdown.deductions;
    const prevGross = excelBreakdown.previousGross;
    const periodGross = excelBreakdown.periodGross;
    const periodProgW = excelBreakdown.periodProgressPct;
    const cumProgW = excelBreakdown.cumulativeProgressPct;
    const contractLabel =
      isLumpSum ? 'قرارداد سرجمع (Lump Sum)' : isCostPlus ? 'قرارداد مدیریت پیمان (Cost Plus)' : 'ساختار شکست هزینه (CBS)';

    const summaryRows = [
      { 'شرح سرفصل': 'عنوان پروژه / پیمان', 'مقدار / توضیح': currentProject?.title || '---' },
      { 'شرح سرفصل': 'شماره پیمان', 'مقدار / توضیح': currentProject?.contractNumber || '---' },
      { 'شرح سرفصل': 'نوع قرارداد', 'مقدار / توضیح': contractLabel },
      { 'شرح سرفصل': 'شماره صورت‌وضعیت', 'مقدار / توضیح': `صورت‌وضعیت شماره ${stmt.number}` },
      { 'شرح سرفصل': 'نوع صورت‌وضعیت', 'مقدار / توضیح': getStatementTypeLabel(stmt.statementType) },
      { 'شرح سرفصل': 'دوره کارکرد', 'مقدار / توضیح': `${stmt.startDate || stmt.date || '---'} تا ${stmt.endDate || stmt.date || '---'}` },
      { 'شرح سرفصل': 'وضعیت گردش‌کار', 'مقدار / توضیح': stmt.isFinalFrozen ? 'تصویب نهایی و قفل‌شده' : WorkflowService.getStatusLabel(stmt.status as any) },
      { 'شرح سرفصل': `کارکرد ناخالص قبلی (${activeCurrency})`, 'مقدار / توضیح': Math.round(prevGross) },
      { 'شرح سرفصل': `کارکرد ناخالص این دوره (${activeCurrency})`, 'مقدار / توضیح': Math.round(periodGross) },
      ...(isCostPlus ? [{ 'شرح سرفصل': `حق‌الزحمه مدیریت پیمان دوره (${deds.managementFeePercent}٪)`, 'مقدار / توضیح': deds.managementFeeAmount }] : []),
      { 'شرح سرفصل': `جمع ناخالص قابل‌محاسبه دوره (${activeCurrency})`, 'مقدار / توضیح': deds.effectivePeriodGross },
      { 'شرح سرفصل': `کارکرد تجمعی تا پایان این دوره (${activeCurrency})`, 'مقدار / توضیح': deds.cumulativeGross },
      { 'شرح سرفصل': 'پیشرفت وزنی دوره (٪)', 'مقدار / توضیح': Number(periodProgW.toFixed(2)) },
      { 'شرح سرفصل': 'پیشرفت وزنی تجمعی (٪)', 'مقدار / توضیح': Number(cumProgW.toFixed(2)) },
      { 'شرح سرفصل': `کسر سپرده حسن انجام کار (${deds.retentionPct}٪)`, 'مقدار / توضیح': deds.retentionAmount },
      { 'شرح سرفصل': `کسر سپرده بیمه تامین اجتماعی (${deds.insurancePct}٪)`, 'مقدار / توضیح': deds.insuranceAmount },
      { 'شرح سرفصل': `کسر مالیات تکلیفی (${deds.taxPct}٪)`, 'مقدار / توضیح': deds.taxAmount },
      { 'شرح سرفصل': `استهلاک پیش‌پرداخت دوره (${deds.advanceDedPct}٪)`, 'مقدار / توضیح': deds.advanceDedAmount },
      { 'شرح سرفصل': `مانده پیش‌پرداخت مستهلک‌نشده (${activeCurrency})`, 'مقدار / توضیح': deds.remainingAdvanceBalance },
      { 'شرح سرفصل': `جمع کسورات قانونی این دوره (${activeCurrency})`, 'مقدار / توضیح': deds.totalDeductions },
      { 'شرح سرفصل': `مالیات بر ارزش افزوده (${deds.vatPct}٪)`, 'مقدار / توضیح': deds.vatAmount },
      { 'شرح سرفصل': `خالص مبلغ قابل پرداخت این دوره (${activeCurrency})`, 'مقدار / توضیح': deds.netPayable },
    ];

    const wb = XLSX.utils.book_new();
    const wsBreakdown = XLSX.utils.json_to_sheet(breakdownRows);
    wsBreakdown['!cols'] = [
      { wch: 7 }, { wch: 14 }, { wch: 18 }, { wch: 40 }, { wch: 12 },
      { wch: 18 }, { wch: 10 }, { wch: 14 }, { wch: 15 }, { wch: 15 },
      { wch: 15 }, { wch: 15 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 28 }, { wch: 26 }
    ];
    XLSX.utils.book_append_sheet(wb, wsBreakdown, 'ریز ساختار شکست');

    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    wsSummary['!cols'] = [{ wch: 42 }, { wch: 28 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'خلاصه مالی و کسورات');

    const safeProj = String(currentProject?.contractNumber || selectedProjectId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeStmt = String(stmt.number || '1').replace(/[^a-zA-Z0-9_-]/g, '_');
    XLSX.writeFile(wb, `Statement_CBS_${safeProj}_No_${safeStmt}.xlsx`);
    showToast(`فایل اکسل صورت‌وضعیت شماره ${stmt.number} با موفقیت صادر شد.`, 'success');
  };

  const handlePrintCbsStatement = (statement: CbsStatement) => {
    const title = `گزارش تایید کارکرد صورت‌وضعیت شکست کار (CBS) شماره ${statement.number}`;
    
    // 1. Gather project details
    const projectTitle = currentProject?.title || "---";
    const projectEmployer = currentProject?.employerName || "---";
    const projectConsultant = currentProject?.consultantName || "---";
    const projectContractor = currentProject?.contractorName || "---";
    const projectBudget = currentProject?.initialBudget
      ? currentProject.initialBudget.toLocaleString("fa-IR") + " " + activeCurrency
      : "---";
    const projectTimeline =
      (currentProject?.startDate || "---") +
      " الی " +
      (currentProject?.endDate || "---");

    const statementPeriodStr = (statement.startDate && statement.endDate)
      ? `از ${statement.startDate} تا ${statement.endDate}`
      : (statement.startDate || statement.endDate || statement.date || "---");

    // 2. Compute statement metrics specifically for 'statement'
    const metrics: Record<string, {
      prevCumulativePercent: number;
      lastPeriodPercent: number;
      currentPeriodPercent: number;
      totalCumulativePercent: number;
      cumulativeFinancialValue: number;
      currentPeriodValue: number;
      currentPeriodQuantity: number;
      contractorPercent: number;
      contractorQuantity: number;
      consultantPercent: number;
      consultantQuantity: number;
      employerPercent: number;
      employerQuantity: number;
      contractorValue: number;
      consultantValue: number;
      employerValue: number;
    }> = {};

    const currentNum = parsePersianInt(statement.number) || 1;
    const prevStatements = projectStatements
      .filter(s => {
        const st = String(s.status || '').toUpperCase();
        return (
          s.id !== statement.id &&
          parsePersianInt(s.number) < currentNum &&
          st !== WorkflowStatus.DRAFT &&
          st !== 'DRAFT' &&
          st !== WorkflowStatus.REJECTED &&
          st !== 'REJECTED'
        );
      })
      .sort((a, b) => parsePersianInt(a.number) - parsePersianInt(b.number));
    
    const lastStatement = prevStatements[prevStatements.length - 1];

    const getEffBudget = (id: string, fallback = 0) =>
      effectiveDirectBudgets[id] !== undefined && effectiveDirectBudgets[id] > 0
        ? effectiveDirectBudgets[id]
        : cbsCalculatedValues[id]?.budget !== undefined && cbsCalculatedValues[id].budget > 0
          ? cbsCalculatedValues[id].budget
          : fallback;

    const getEffWeight = (id: string, fallback = 0) =>
      cbsCalculatedValues[id]?.weightPercent !== undefined && cbsCalculatedValues[id].weightPercent > 0
        ? cbsCalculatedValues[id].weightPercent
        : fallback;

    const calculateNodeMetrics = (nodeId: string) => {
      const node = projectNodes.find(n => n.id === nodeId);
      if (!node) return { 
        prev: 0, 
        last: 0, 
        curr: 0,
        contP: 0,
        contQ: 0,
        consP: 0,
        consQ: 0,
        empP: 0,
        empQ: 0
      };

      const effNodeBudget = getEffBudget(node.id, node.budget);
      const children = projectNodes.filter(n => n.parentId === nodeId);
      let prev = 0;
      let last = 0;
      let curr = 0;
      let currQty = 0;
      let contP = 0;
      let contQ = 0;
      let consP = 0;
      let consQ = 0;
      let empP = 0;
      let empQ = 0;

      if (children.length === 0) {
        prevStatements.forEach(s => {
          const v = s.values.find(val => val.cbsId === nodeId);
          if (v) {
            prev += v.currentProgressPercent || 0;
          }
        });
        prev = Math.min(maxCumPctPerNode, Math.max(0, prev));
        
        if (lastStatement) {
          const v = lastStatement.values.find(val => val.cbsId === nodeId);
          if (v) last = v.currentProgressPercent || 0;
        }
        
        const v = statement.values.find(val => val.cbsId === nodeId);
        if (v) {
          curr = v.currentProgressPercent || 0;
          currQty = v.currentQuantity || 0;
          contP = v.contractorProgressPercent !== undefined ? v.contractorProgressPercent : curr;
          contQ = v.contractorQuantity !== undefined ? v.contractorQuantity : currQty;
          consP = v.consultantProgressPercent !== undefined ? v.consultantProgressPercent : contP;
          consQ = v.consultantQuantity !== undefined ? v.consultantQuantity : contQ;
          empP = v.employerProgressPercent !== undefined ? v.employerProgressPercent : consP;
          empQ = v.employerQuantity !== undefined ? v.employerQuantity : consQ;
        }
      } else {
        let totalPrevVal = 0;
        let totalLastVal = 0;
        let totalCurrVal = 0;
        let totalContVal = 0;
        let totalConsVal = 0;
        let totalEmpVal = 0;

        children.forEach(child => {
          const res = calculateNodeMetrics(child.id);
          const childBud = getEffBudget(child.id, child.budget);
          totalPrevVal += (res.prev / 100) * childBud;
          totalLastVal += (res.last / 100) * childBud;
          totalCurrVal += (res.curr / 100) * childBud;
          totalContVal += (res.contP / 100) * childBud;
          totalConsVal += (res.consP / 100) * childBud;
          totalEmpVal += (res.empP / 100) * childBud;
        });

        if (effNodeBudget > 0) {
          prev = (totalPrevVal / effNodeBudget) * 100;
          last = (totalLastVal / effNodeBudget) * 100;
          curr = (totalCurrVal / effNodeBudget) * 100;
          contP = (totalContVal / effNodeBudget) * 100;
          consP = (totalConsVal / effNodeBudget) * 100;
          empP = (totalEmpVal / effNodeBudget) * 100;
        }
      }

      const totalCum = Math.min(maxCumPctPerNode, Math.max(0, prev + curr));
      metrics[nodeId] = {
        prevCumulativePercent: prev,
        lastPeriodPercent: last,
        currentPeriodPercent: curr,
        totalCumulativePercent: totalCum,
        cumulativeFinancialValue: (totalCum / 100) * effNodeBudget,
        currentPeriodValue: (curr / 100) * effNodeBudget,
        currentPeriodQuantity: currQty,
        contractorPercent: contP,
        contractorQuantity: contQ,
        consultantPercent: consP,
        consultantQuantity: consQ,
        employerPercent: empP,
        employerQuantity: empQ,
        contractorValue: (contP / 100) * effNodeBudget,
        consultantValue: (consP / 100) * effNodeBudget,
        employerValue: (empP / 100) * effNodeBudget
      };

      return { 
        prev, 
        last, 
        curr, 
        contP, 
        contQ, 
        consP, 
        consQ, 
        empP, 
        empQ 
      };
    };

    const rootNodes = projectNodes.filter(n => !n.parentId);
    rootNodes.forEach(rn => calculateNodeMetrics(rn.id));

    // C3: Use unified authoritative breakdown for Print (honors frozen financialSnapshot, isFeeExempt, TIERED_BY_CATEGORY, FIXED_FEE_PLUS_PERCENT, and FEE_INCLUSIVE)
    const printBreakdown = getCbsStmtFinancialBreakdown(statement, false);
    const prevGrossTotal = printBreakdown.previousGross;
    const grossValueThisPeriod = printBreakdown.periodGross;
    const cumulativeGrossTotal = printBreakdown.cumulativeGross;
    const weightedProgressThisPeriod = printBreakdown.periodProgressPct;
    const cumulativeWeightedProgress = printBreakdown.cumulativeProgressPct;
    const printDeductions = printBreakdown.deductions;

    // 3. Build HTML output
    const buildTreeHtmlRows = (parentId: string | null, depth = 0): string => {
      const children = projectNodes.filter(n => n.parentId === parentId);
      if (children.length === 0) return "";

      return children.map(node => {
        const hasChildren = projectNodes.some(n => n.parentId === node.id);
        const m = metrics[node.id] || {
          prevCumulativePercent: 0,
          lastPeriodPercent: 0,
          currentPeriodPercent: 0,
          totalCumulativePercent: 0,
          cumulativeFinancialValue: 0,
          currentPeriodValue: 0,
          currentPeriodQuantity: 0,
          contractorPercent: 0,
          contractorQuantity: 0,
          consultantPercent: 0,
          consultantQuantity: 0,
          employerPercent: 0,
          employerQuantity: 0
        };

        const effBud = getEffBudget(node.id, node.budget);
        const effW = getEffWeight(node.id, node.weightPercent);
        const prevVal = (m.prevCumulativePercent / 100) * effBud;
        const indentStyle = `padding-right: ${depth * 14}px;`;

        return `
          <tr style="border-bottom: 1px solid #e2e8f0; font-size: 10px; ${hasChildren ? 'background-color: #f8fafc; font-weight: bold;' : ''}">
            <td style="padding: 6px 8px; text-align: right; ${indentStyle}">
              <span style="font-size: 9px; font-family: monospace; background: #e2e8f0; padding: 1px 4px; border-radius: 4px; margin-left: 4px;">${escapeHtml(node.code)}</span>
              ${escapeHtml(node.title)}
            </td>
            <td style="padding: 6px 4px; text-align: center; font-family: monospace; font-weight: bold;">${Math.round(effBud).toLocaleString('fa-IR')}</td>
            <td style="padding: 6px 4px; text-align: center; color: #475569;">${effW.toFixed(2)}٪</td>
            <td style="padding: 6px 4px; text-align: center; color: #64748b;">
              <div>${m.prevCumulativePercent.toFixed(1)}٪</div>
              <div style="font-size: 8px; color: #94a3b8; font-family: monospace;">${Math.round(prevVal).toLocaleString('fa-IR')}</div>
            </td>
            
            <!-- ادعایی پیمانکار -->
            <td style="padding: 6px 4px; text-align: center; background-color: #eff6ff; color: #1d4ed8;">
              <div>${m.contractorPercent.toFixed(1)}٪</div>
            </td>

            <!-- تایید مشاور -->
            <td style="padding: 6px 4px; text-align: center; background-color: #fefce8; color: #a16207;">
              <div>${m.consultantPercent.toFixed(1)}٪</div>
            </td>

            <!-- تایید کارفرما -->
            <td style="padding: 6px 4px; text-align: center; background-color: #faf5ff; color: #7e22ce;">
              <div>${m.employerPercent.toFixed(1)}٪</div>
            </td>

            <!-- مصوب این دوره -->
            <td style="padding: 6px 4px; text-align: center; font-weight: bold; background-color: #ecfdf5; color: #047857;">
              <div>${m.currentPeriodPercent.toFixed(1)}٪</div>
            </td>

            <!-- کل تجمعی -->
            <td style="padding: 6px 4px; text-align: center; font-weight: bold;">${m.totalCumulativePercent.toFixed(1)}٪</td>
            
            <!-- ارزش ناخالص مالی این دوره -->
            <td style="padding: 6px 6px; text-align: left; font-weight: bold; font-family: monospace; color: #047857;">${Math.round(m.currentPeriodValue).toLocaleString('fa-IR')}</td>

            <!-- ارزش ناخالص تجمعی کل -->
            <td style="padding: 6px 6px; text-align: left; font-weight: bold; font-family: monospace; color: #1e293b;">${Math.round(m.cumulativeFinancialValue).toLocaleString('fa-IR')}</td>
          </tr>
          ${buildTreeHtmlRows(node.id, depth + 1)}
        `;
      }).join("");
    };

    const tableRowsHtml = buildTreeHtmlRows(null);

    // 4. Resolve digital signatures for all 9 boxes
    const sigContractorTech = getRoleSignatory('contractor_tech', statement);
    const sigContractorHead = getRoleSignatory('contractor_head', statement);
    const sigContractorSite = getRoleSignatory('contractor_site', statement);

    const sigConsultantTech = getRoleSignatory('consultant_tech', statement);
    const sigConsultantHead = getRoleSignatory('consultant_head', statement);
    const sigConsultant = getRoleSignatory('consultant', statement);

    const sigEmployerTech = getRoleSignatory('employer_tech', statement);
    const sigEmployerHead = getRoleSignatory('employer_head', statement);
    const sigEmployer = getRoleSignatory('employer', statement);

    const safePrintImgSrc = (src?: string): string => {
      const s = String(src || '').trim();
      if (!s) return '';
      if (/^(?:data:image\/(?:png|jpeg|jpg|webp|gif);base64,|https:\/\/|\/[^/])/i.test(s)) {
        return escapeHtml(s);
      }
      if (/^data:image\/svg\+xml;(?:utf8|charset=utf-8|base64),/i.test(s)) {
        let decoded = s;
        try { decoded = decodeURIComponent(s); } catch {}
        if (!/<script|on\w+\s*=|javascript:/i.test(decoded)) {
          return escapeHtml(s);
        }
      }
      return '';
    };

    const renderPrintSigItem = (roleHeader: string, signatory: any) => {
      const safeSigImg = signatory?.signature ? safePrintImgSrc(signatory.signature) : '';
      const isSigned = !!(signatory && signatory.signature);
      const safeRoleHeader = escapeHtml(roleHeader);
      const safeName = escapeHtml(signatory?.name || '');
      const safeTitle = escapeHtml(signatory?.title || '');
      const safeOrgName = escapeHtml(signatory?.orgName || '');
      const safeDate = escapeHtml(signatory?.date || formatSignatureDate());
      if (isSigned) {
        return `
          <div class="sig-box" style="flex: 1 1 0%; min-width: 0; text-align: center; background: #ffffff; border: 1px solid #10b981; border-radius: 4px; padding: 4px 3px; box-sizing: border-box; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; min-height: 88px;">
            <p style="font-weight: bold; font-size: 8px; margin: 0 0 1px 0; color: #047857; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${safeRoleHeader}">${safeRoleHeader}</p>
            <div style="font-size: 7.5px; font-weight: bold; color: #1e293b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${safeName}">${safeName}</div>
            ${signatory.title ? `<div style="font-size: 6.5px; color: #475569; font-weight: bold; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${safeTitle}">${safeTitle}</div>` : ''}
            ${signatory.orgName ? `<div style="font-size: 6px; color: #64748b; font-weight: bold; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${safeOrgName}">${safeOrgName}</div>` : ''}
            <div style="height: 28px; display: flex; align-items: center; justify-content: center;">
              ${safeSigImg ? `<img src="${safeSigImg}" style="max-height: 26px; max-width: 65px; object-fit: contain;" alt="امضا" />` : '<span style="font-size: 7px; color: #059669;">امضای تاییدشده</span>'}
            </div>
            <div style="font-size: 6.5px; color: #059669; font-weight: bold;">تاریخ امضا: ${safeDate}</div>
          </div>
        `;
      }
      
      const personName = signatory?.name ? `<div style="font-size: 7.5px; font-weight: bold; color: #334155; margin-bottom: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${safeName}">${safeName}</div>` : '';

      return `
        <div class="sig-box" style="flex: 1 1 0%; min-width: 0; text-align: center; background: #ffffff; border: 1px dashed #cbd5e1; border-radius: 4px; padding: 4px 3px; box-sizing: border-box; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; min-height: 88px;">
          <p style="font-weight: bold; font-size: 8px; margin: 0 0 1px 0; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${safeRoleHeader}">${safeRoleHeader}</p>
          ${personName}
          <div style="height: 28px; display: flex; align-items: center; justify-content: center; font-size: 7px; color: #94a3b8; font-style: italic;">مهر / امضاء</div>
          <div class="sig-line" style="border-top: 1px dashed #cbd5e1; padding-top: 1px; font-size: 7px; color: #64748b;">نام / سمت / شرکت / امضاء</div>
        </div>
      `;
    };

    // Hidden iframe print execution (iframe-safe)
    const cbsLogos = SystemAdminService.getProjectOrgLogos(currentProject);
    const empLogoSafe = safePrintImgSrc(cbsLogos.employerLogo);
    const conLogoSafe = safePrintImgSrc(cbsLogos.consultantLogo);
    const ctrLogoSafe = safePrintImgSrc(cbsLogos.contractorLogo);
    const cbsLogoHtml = [
      empLogoSafe ? `<img src="${empLogoSafe}" style="height: 40px; max-width: 90px; object-fit: contain;" alt="کارفرما" />` : '',
      conLogoSafe ? `<img src="${conLogoSafe}" style="height: 40px; max-width: 90px; object-fit: contain;" alt="مشاور" />` : '',
      ctrLogoSafe ? `<img src="${ctrLogoSafe}" style="height: 40px; max-width: 90px; object-fit: contain;" alt="پیمانکار" />` : ''
    ].filter(Boolean).join('');

    const contractSubtitle =
      currentProject?.contractType === 'LUMP_SUM'
        ? `دفتر فنی پروژه - دوره صورت‌وضعیت شماره ${statement.number} (قرارداد سرجمع - مراحل پرداخت)`
        : currentProject?.contractType === 'COST_PLUS'
          ? `دفتر فنی پروژه - دوره صورت‌وضعیت شماره ${statement.number} (مدیریت پیمان - اسناد مثبته + حق‌الزحمه)`
          : `دفتر فنی پروژه - دوره صورت‌وضعیت شماره ${statement.number} (ساختار شکست هزینه CBS)`;

    const safeActiveCurrency = escapeHtml(activeCurrency);
    const safeStmtNumber = escapeHtml(statement.number);
    const safeStmtTypeLabel = escapeHtml(getStatementTypeLabel(statement.statementType));
    const safeEmployer = escapeHtml(projectEmployer);
    const safeConsultant = escapeHtml(projectConsultant);
    const safeContractor = escapeHtml(projectContractor);

    const printHtml = `
      <!DOCTYPE html>
      <html dir="rtl" lang="fa">
        <head>
          <meta charset="utf-8" />
          <title>${escapeHtml(title)}</title>
          <style>
            @font-face { font-family: 'Vazir'; src: url('https://cdn.jsdelivr.net/gh/rastikerdar/vazir-font@v30.1.0/dist/Vazir.woff2'); }
            * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; box-sizing: border-box; font-variant-numeric: tabular-nums; }
            body { font-family: 'Vazir', Tahoma, sans-serif; padding: 15px; color: #1e293b; line-height: 1.4; background: #fff; width: 100%; margin: 0; }
            .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #1e40af; padding-bottom: 10px; margin-bottom: 15px; }
            .logo-section { display: flex; align-items: center; gap: 10px; }
            .logo-box { width: 36px; height: 36px; background: #1e40af; border-radius: 6px; }
            .content { min-height: 450px; }
            .footer { margin-top: 20px; border-top: 2px solid #64748b; padding-top: 10px; width: 100%; page-break-inside: avoid; break-inside: avoid; }
            .sig-box { text-align: center; }
            table { page-break-inside: auto; }
            tr { page-break-inside: avoid; break-inside: avoid; }
            @media print { 
              .no-print { display: none; } 
              body { padding: 6mm 7mm; margin: 0; width: 100%; box-sizing: border-box; } 
              @page { size: A4 landscape; margin: 10mm 10mm 12mm 10mm; }
            }
          </style>
        </head>
        <body>
          <!-- Standard Official Header -->
          <div class="header">
            <div class="logo-section">
              ${cbsLogoHtml || '<div class="logo-box"></div>'}
              <h1 style="margin: 0; color: #1e40af; font-size: 20px;">گزارش رسمی دفتر فنی پروژه</h1>
            </div>
            <div style="text-align: left; font-size: 11px;">
              <p style="margin: 0;">تاریخ چاپ: ${escapeHtml(new Date().toLocaleDateString("fa-IR"))}</p>
              <p style="margin: 0;">صورت‌وضعیت شماره ${safeStmtNumber}</p>
            </div>
          </div>

          <div class="content">
            <!-- Project Header Banner -->
            <div style="border-bottom: 2px solid #1e40af; padding-bottom: 15px; margin-bottom: 15px;">
              <h2 style="margin: 0; color: #1e40af; text-align: center; font-size: 18px;">صورت‌وضعیت ${safeStmtTypeLabel} کارکرد ساختار شکست هزینه (CBS)</h2>
              <div style="text-align: center; margin-top: 6px;">
                <span style="display: inline-block; background: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; padding: 2px 12px; border-radius: 12px; font-size: 10px; font-weight: bold;">
                  ${escapeHtml(contractSubtitle)} — نوع: ${safeStmtTypeLabel}
                </span>
                ${statement.isFinalFrozen ? '<span style="display: inline-block; background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; padding: 2px 10px; border-radius: 12px; font-size: 10px; font-weight: bold; margin-right: 6px;">مصوب قطعی و قفل‌شده</span>' : ''}
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; font-size: 11.5px; background: #f8fafc; padding: 10px; border-radius: 8px; border: 1px solid #e2e8f0;">
                <div><strong>پروژه:</strong> ${escapeHtml(projectTitle)}</div>
                <div><strong>شماره پیمان:</strong> ${escapeHtml(currentProject?.contractNumber || "---")}</div>
                <div><strong>کارفرما:</strong> ${safeEmployer}</div>
                <div><strong>مشاور:</strong> ${safeConsultant}</div>
                <div><strong>پیمانکار:</strong> ${safeContractor}</div>
                <div><strong>مبلغ کل قرارداد (BAC):</strong> ${escapeHtml(projectBudget)}</div>
                <div><strong>مدت پیمان:</strong> ${escapeHtml(projectTimeline)}</div>
                <div><strong>دوره کارکرد:</strong> ${escapeHtml(statementPeriodStr)}</div>
              </div>
            </div>

            <!-- CBS Items Breakdown Table -->
            <div style="margin-top: 15px;">
              <h3 style="border-bottom: 2px solid #1e40af; padding-bottom: 5px; color: #1e40af; font-size: 12.5px; font-weight: bold;">
                ۱. جدول درصد پیشرفت و کارکرد بسته‌های کاری ساختار شکست هزینه (CBS)
              </h3>
              <table style="width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9.5px; text-align: center;">
                <thead>
                  <tr style="background: #f1f5f9;">
                    <th style="padding: 6px; border: 1px solid #ddd; text-align: right;">کد و شرح بسته کاری (CBS)</th>
                    <th style="padding: 6px; border: 1px solid #ddd; width: 95px;">مبلغ مصوب ردیف (${safeActiveCurrency})</th>
                    <th style="padding: 6px; border: 1px solid #ddd; width: 50px;">وزن ٪</th>
                    <th style="padding: 6px; border: 1px solid #ddd; width: 70px;">تجمعی قبل</th>
                    <th style="padding: 6px; border: 1px solid #ddd; width: 65px; background-color: #dbeafe; color: #1e40af;">ادعای پیمانکار</th>
                    <th style="padding: 6px; border: 1px solid #ddd; width: 65px; background-color: #fef9c3; color: #854d0e;">تایید مشاور</th>
                    <th style="padding: 6px; border: 1px solid #ddd; width: 65px; background-color: #f3e8ff; color: #6b21a8;">تصویب کارفرما</th>
                    <th style="padding: 6px; border: 1px solid #ddd; width: 65px; background-color: #d1fae5; color: #065f46;">٪ این دوره</th>
                    <th style="padding: 6px; border: 1px solid #ddd; width: 60px;">٪ تجمعی کل</th>
                    <th style="padding: 6px; border: 1px solid #ddd; width: 95px;">کارکرد این دوره (${safeActiveCurrency})</th>
                    <th style="padding: 6px; border: 1px solid #ddd; width: 95px;">کارکرد تجمعی (${safeActiveCurrency})</th>
                  </tr>
                </thead>
                <tbody>
                  ${tableRowsHtml}
                  <tr style="background: #f8fafc; font-weight: bold; font-size: 10.5px; page-break-inside: avoid; break-inside: avoid;">
                    <td colspan="7" style="padding: 8px; border: 1px solid #ddd; text-align: left;">جمع کل کارکرد و پیشرفت موزون پروژه:</td>
                    <td style="padding: 8px; border: 1px solid #ddd; color: #047857;">${weightedProgressThisPeriod.toFixed(2)}٪</td>
                    <td style="padding: 8px; border: 1px solid #ddd; color: #1e40af;">${cumulativeWeightedProgress.toFixed(2)}٪</td>
                    <td style="padding: 8px; border: 1px solid #ddd; color: #047857; font-family: monospace;">${Math.round(grossValueThisPeriod).toLocaleString('fa-IR')}</td>
                    <td style="padding: 8px; border: 1px solid #ddd; color: #1e293b; font-family: monospace;">${Math.round(cumulativeGrossTotal).toLocaleString('fa-IR')}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- Statutory Contract Deductions & Net Payable Table -->
            <div style="margin-top: 18px; page-break-inside: avoid; break-inside: avoid;">
              <h3 style="border-bottom: 2px solid #047857; padding-bottom: 5px; color: #047857; font-size: 12.5px; font-weight: bold;">
                ۲. خلاصه مالی صورت‌وضعیت و کسورات قانونی پیمان (مقادیر به ${safeActiveCurrency})
              </h3>
              <table style="width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 10px;">
                <thead>
                  <tr style="background: #f1f5f9;">
                    <th style="padding: 6px; border: 1px solid #cbd5e1; text-align: right;">شرح ردیف مالی / کسورات قانونی پیمان</th>
                    <th style="padding: 6px; border: 1px solid #cbd5e1; text-align: center;">نرخ / ضریب پیمان</th>
                    <th style="padding: 6px; border: 1px solid #cbd5e1; text-align: center;">مبلغ تا دوره قبل</th>
                    <th style="padding: 6px; border: 1px solid #cbd5e1; text-align: center; background: #ecfdf5; color: #065f46;">مبلغ این دوره</th>
                    <th style="padding: 6px; border: 1px solid #cbd5e1; text-align: center;">مبلغ تجمعی تا این دوره</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style="font-weight: bold; background: #f8fafc;">
                    <td style="padding: 6px; border: 1px solid #cbd5e1;">۱. مبلغ ناخالص کارکرد تایید شده (Gross Certified Work)</td>
                    <td style="padding: 6px; border: 1px solid #cbd5e1; text-align: center;">پیشرفت دوره: ${weightedProgressThisPeriod.toFixed(2)}٪</td>
                    <td style="padding: 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">${Math.round(prevGrossTotal).toLocaleString('fa-IR')}</td>
                    <td style="padding: 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; color: #047857;">${Math.round(grossValueThisPeriod).toLocaleString('fa-IR')}</td>
                    <td style="padding: 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">${Math.round(cumulativeGrossTotal).toLocaleString('fa-IR')}</td>
                  </tr>
                  ${printDeductions.isCostPlus ? `
                  <tr style="background: #fffbeb; font-weight: bold; color: #92400e;">
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1;">اضافه می‌شود: حق‌الزحمه مدیریت پیمان (Management Fee)</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center;">+${printDeductions.managementFeePercent}٪</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">+${printDeductions.prevManagementFeeAmount.toLocaleString('fa-IR')}</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">+${printDeductions.managementFeeAmount.toLocaleString('fa-IR')}</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">+${printDeductions.cumManagementFeeAmount.toLocaleString('fa-IR')}</td>
                  </tr>` : ''}
                  <tr>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; color: #b91c1c;">کسر می‌شود: سپرده حسن انجام کار</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center;">${printDeductions.performanceBondPercent}٪</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">(${(printDeductions.cumPerformanceBond - printDeductions.performanceBond).toLocaleString('fa-IR')})</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; color: #b91c1c;">(${printDeductions.performanceBond.toLocaleString('fa-IR')})</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">(${printDeductions.cumPerformanceBond.toLocaleString('fa-IR')})</td>
                  </tr>
                  <tr>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; color: #b91c1c;">کسر می‌شود: سپرده حق بیمه تامین اجتماعی</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center;">${printDeductions.insurancePercent}٪</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">(${(printDeductions.cumInsurance - printDeductions.insurance).toLocaleString('fa-IR')})</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; color: #b91c1c;">(${printDeductions.insurance.toLocaleString('fa-IR')})</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">(${printDeductions.cumInsurance.toLocaleString('fa-IR')})</td>
                  </tr>
                  <tr>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; color: #b91c1c;">کسر می‌شود: مالیات تکلیفی پیمان</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center;">${printDeductions.withholdingTaxPercent}٪</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">(${(printDeductions.cumWithholdingTax - printDeductions.withholdingTax).toLocaleString('fa-IR')})</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; color: #b91c1c;">(${printDeductions.withholdingTax.toLocaleString('fa-IR')})</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">(${printDeductions.cumWithholdingTax.toLocaleString('fa-IR')})</td>
                  </tr>
                  <tr>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; color: #b91c1c;">
                      کسر می‌شود: استرداد اقساط پیش‌پرداخت
                      ${printDeductions.totalAdvanceGranted > 0 ? `<div style="font-size: 8px; color: #64748b;">مانده تعهد پیش‌پرداخت نزد پیمانکار: ${printDeductions.remainingAdvanceBalance.toLocaleString('fa-IR')} ${safeActiveCurrency}</div>` : ''}
                    </td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center;">${printDeductions.advancePercent}٪</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">(${(printDeductions.cumAdvanceAmortization - printDeductions.advanceAmortization).toLocaleString('fa-IR')})</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; color: #b91c1c;">(${printDeductions.advanceAmortization.toLocaleString('fa-IR')})</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">(${printDeductions.cumAdvanceAmortization.toLocaleString('fa-IR')})</td>
                  </tr>
                  <tr style="background: #fef2f2; font-weight: bold; color: #991b1b;">
                    <td style="padding: 6px; border: 1px solid #cbd5e1;" colspan="2">جمع کل کسورات قانونی پیمان</td>
                    <td style="padding: 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">(${(printDeductions.cumTotalDeductions - printDeductions.totalDeductions).toLocaleString('fa-IR')})</td>
                    <td style="padding: 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">(${printDeductions.totalDeductions.toLocaleString('fa-IR')})</td>
                    <td style="padding: 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">(${printDeductions.cumTotalDeductions.toLocaleString('fa-IR')})</td>
                  </tr>
                  ${(hseArticle21Summary.totalPenaltyRial > 0 || hseArticle21Summary.openSwoCount > 0) ? `
                  <tr style="background: #fffbeb; color: #92400e;">
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1;" colspan="2">
                      <strong>اطلاعیه کسورات و هشدارهای ایمنی ماده ۲۱ (منبع: HSE):</strong>
                      ${hseArticle21Summary.openSwoCount > 0 ? `${hseArticle21Summary.openSwoCount.toLocaleString('fa-IR')} دستور توقف کار (SWO) باز` : `${hseArticle21Summary.openNcrCount.toLocaleString('fa-IR')} اخطار ماده ۲۱ باز`}
                    </td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;" colspan="2">جرایم باز: ${hseArticle21Summary.openPenaltyRial.toLocaleString('fa-IR')} ${safeActiveCurrency}</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; font-weight: bold;">(${hseArticle21Summary.totalPenaltyRial.toLocaleString('fa-IR')}) ${safeActiveCurrency}</td>
                  </tr>` : ''}
                  ${printDeductions.vatPercent > 0 ? `
                  <tr style="background: #f0fdf4; color: #166534;">
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1;">اضافه می‌شود: مالیات و عوارض ارزش افزوده (VAT)</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center;">+${printDeductions.vatPercent}٪</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">+${(printDeductions.cumVatAmount - printDeductions.vatAmount).toLocaleString('fa-IR')}</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">+${printDeductions.vatAmount.toLocaleString('fa-IR')}</td>
                    <td style="padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">+${printDeductions.cumVatAmount.toLocaleString('fa-IR')}</td>
                  </tr>` : ''}
                  <tr style="background: #ecfdf5; font-weight: 900; font-size: 11px; color: #065f46;">
                    <td style="padding: 8px 6px; border: 2px solid #10b981;" colspan="2">خالص قابل پرداخت به پیمانکار (Net Payable Amount)</td>
                    <td style="padding: 8px 6px; border: 2px solid #10b981; text-align: center; font-family: monospace;">${(printDeductions.cumNetPayable - printDeductions.netPayable).toLocaleString('fa-IR')}</td>
                    <td style="padding: 8px 6px; border: 2px solid #10b981; text-align: center; font-family: monospace; font-size: 12px;">${printDeductions.netPayable.toLocaleString('fa-IR')} ${safeActiveCurrency}</td>
                    <td style="padding: 8px 6px; border: 2px solid #10b981; text-align: center; font-family: monospace;">${printDeductions.cumNetPayable.toLocaleString('fa-IR')} ${safeActiveCurrency}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Footer / Official 9-Box Tripartite Signatures Area -->
          <div class="footer">
            <div style="font-size: 10px; font-weight: bold; color: #334155; margin-bottom: 8px; text-align: center;">
              این صورت‌وضعیت بر اساس ساختار شکست کار (CBS) و اسناد پیمان تهیه، بررسی و به تایید رسمی ارکان ذیربط پروژه رسیده است.
            </div>
            <div style="display: flex; flex-direction: row; justify-content: space-between; gap: 6px; width: 100%; box-sizing: border-box;">
              <div style="flex: 1 1 0%; min-width: 0; border: 1px solid #93c5fd; background: #eff6ff; border-radius: 6px; padding: 4px; box-sizing: border-box;">
                <div style="font-weight: bold; font-size: 9px; color: #1e40af; text-align: center; border-bottom: 1px solid #bfdbfe; padding-bottom: 2px; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                  پیمانکار: ${safeContractor}
                </div>
                <div style="display: flex; flex-direction: row; gap: 3px; width: 100%;">
                  ${renderPrintSigItem('کارشناس / تنظیم‌کننده', sigContractorTech)}
                  ${renderPrintSigItem('سرپرست واحد فنی', sigContractorHead)}
                  ${renderPrintSigItem('سرپرست کارگاه / مدیر پروژه', sigContractorSite)}
                </div>
              </div>

              <div style="flex: 1 1 0%; min-width: 0; border: 1px solid #6ee7b7; background: #ecfdf5; border-radius: 6px; padding: 4px; box-sizing: border-box;">
                <div style="font-weight: bold; font-size: 9px; color: #065f46; text-align: center; border-bottom: 1px solid #a7f3d0; padding-bottom: 2px; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                  مشاور: ${safeConsultant}
                </div>
                <div style="display: flex; flex-direction: row; gap: 3px; width: 100%;">
                  ${renderPrintSigItem('کارشناس / ناظر مقیم', sigConsultantTech)}
                  ${renderPrintSigItem('سرپرست واحد نظارت', sigConsultantHead)}
                  ${renderPrintSigItem('سرپرست نظارت / مدیر پروژه', sigConsultant)}
                </div>
              </div>

              <div style="flex: 1 1 0%; min-width: 0; border: 1px solid #d8b4fe; background: #faf5ff; border-radius: 6px; padding: 4px; box-sizing: border-box;">
                <div style="font-weight: bold; font-size: 9px; color: #6b21a8; text-align: center; border-bottom: 1px solid #e9d5ff; padding-bottom: 2px; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                  کارفرما: ${safeEmployer}
                </div>
                <div style="display: flex; flex-direction: row; gap: 3px; width: 100%;">
                  ${renderPrintSigItem('کارشناس / بررسی‌کننده', sigEmployerTech)}
                  ${renderPrintSigItem('سرپرست واحد / مدیر گروه', sigEmployerHead)}
                  ${renderPrintSigItem('مدیر طرح / نماینده کارفرما', sigEmployer)}
                </div>
              </div>
            </div>
          </div>
        </body>
      </html>
    `;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '0';
    iframe.style.width = '1200px';
    iframe.style.height = '850px';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(printHtml);
      doc.close();
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch (err) {
          showToast('خطا در آماده‌سازی پیش‌نمایش چاپ.', 'error');
        } finally {
          setTimeout(() => {
            if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
          }, 1500);
        }
      }, 350);
    } else {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }
  };

  // Recursive calculation for aggregated values (Roll-up)
  // nodeMetrics handles this now

  // Tree Rendering Logic
  const renderTreeRows = (parentId: string | null, depth = 0) => {
    const children = projectNodes.filter(n => n.parentId === parentId);
    if (children.length === 0) return null;

    const isSysAdmin = currentUser?.role === 'SYSTEM_ADMIN';
    const userOrg = currentUser ? SystemAdminService.getOrganization(currentUser.orgId) : null;
    const userOrgType = userOrg?.type || 'CONTRACTOR';

    const canEditContractor = isEditable && (isSysAdmin || userOrgType === OrganizationType.CONTRACTOR);
    const canEditConsultant = isEditable && (isSysAdmin || userOrgType === OrganizationType.CONSULTANT);
    const canEditEmployer = isEditable && (isSysAdmin || userOrgType === OrganizationType.EMPLOYER);

    const nodeMatchesFilters = (nodeId: string): boolean => {
      const target = projectNodes.find(n => n.id === nodeId);
      if (!target) return false;
      const m = nodeMetrics[target.id];
      const q = searchTerm.trim().toLowerCase();
      const queryOk = !q || target.title.toLowerCase().includes(q) || target.code.toLowerCase().includes(q);
      const activeOk = !showOnlyActiveNodes || ((m?.currentPeriodPercent || 0) > 0 || (m?.prevCumulativePercent || 0) > 0);
      const isChildFree = !projectNodes.some(n => n.parentId === nodeId);
      const discrepantOk =
        !(showComparisonMode && showOnlyDiscrepantNodes) ||
        !isChildFree ||
        Math.abs((m?.consultantPercent || 0) - (m?.contractorPercent || 0)) >= 0.05 ||
        Math.abs((m?.employerPercent || 0) - (m?.consultantPercent || 0)) >= 0.05 ||
        Math.abs((m?.employerPercent || 0) - (m?.contractorPercent || 0)) >= 0.05;

      if (queryOk && activeOk && (!showComparisonMode || !showOnlyDiscrepantNodes || (isChildFree && discrepantOk))) {
        return true;
      }
      const childNodes = projectNodes.filter(n => n.parentId === nodeId);
      return childNodes.some(c => nodeMatchesFilters(c.id));
    };

    const hasFilterActive = searchTerm.trim() !== '' || showOnlyActiveNodes || (showComparisonMode && showOnlyDiscrepantNodes);

    return children.map(node => {
      if (!nodeMatchesFilters(node.id)) return null;

      const isExpanded = hasFilterActive ? true : expandedNodes.has(node.id);
      const hasChildren = projectNodes.some(n => n.parentId === node.id);
      const val = activeStatement?.values.find(v => v.cbsId === node.id);

      const metrics = nodeMetrics[node.id] || {
        prevCumulativePercent: 0,
        lastPeriodPercent: 0,
        currentPeriodPercent: 0,
        totalCumulativePercent: 0,
        cumulativeFinancialValue: 0,
        currentPeriodValue: 0,
        currentPeriodQuantity: 0,
        prevCumulativeQuantity: 0,
        totalCumulativeQuantity: 0,
        contractorPercent: 0,
        contractorQuantity: 0,
        contractorValue: 0,
        consultantPercent: 0,
        consultantQuantity: 0,
        consultantValue: 0,
        employerPercent: 0,
        employerQuantity: 0,
        employerValue: 0
      };

      const calcVals = cbsCalculatedValues[node.id] || { quantity: 0, unitPrice: 0, budget: node.budget || 0, weightPercent: node.weightPercent || 0 };
      const displayBudget =
        effectiveDirectBudgets[node.id] !== undefined && effectiveDirectBudgets[node.id] > 0
          ? effectiveDirectBudgets[node.id]
          : calcVals.budget > 0
            ? calcVals.budget
            : (node.budget || 0);
      const displayWeight = calcVals.weightPercent !== undefined && calcVals.weightPercent > 0 ? calcVals.weightPercent : (node.weightPercent || 0);
      const prevFinancialVal = (metrics.prevCumulativePercent / 100) * displayBudget;
      const remainingBudget = Math.max(0, displayBudget - metrics.cumulativeFinancialValue);
      const isLumpSum = currentProject?.contractType === 'LUMP_SUM';
      const isCostPlus = currentProject?.contractType === 'COST_PLUS';
      const rowFeeInfo = isCostPlus
        ? resolveCostPlusNodeFeeInfo(node, currentProject)
        : { feePercent: 0, isFeeExempt: false };
      const rowFeePct = rowFeeInfo.feePercent;
      const rowPeriodFeeAmount = isCostPlus ? Math.round((metrics.currentPeriodValue * rowFeePct) / 100) : 0;
      const rowPeriodTotalWithFee = Math.round(metrics.currentPeriodValue) + rowPeriodFeeAmount;
      const maxAllowedPeriodPct = Number((maxCumPctPerNode - metrics.prevCumulativePercent).toFixed(2));
      const remainingTo100Pct = Math.max(0, Number((100 - metrics.prevCumulativePercent).toFixed(2)));
      const minAllowedPeriodPct = Number((-metrics.prevCumulativePercent).toFixed(2));
      const hasMeasurableQty = !hasChildren && Number(node.quantity || 0) > 0 && Boolean(node.unit);
      const periodEquivQty = hasMeasurableQty ? (metrics.currentPeriodPercent / 100) * Number(node.quantity || 0) : 0;
      const consVsContDelta = Number((metrics.consultantPercent - metrics.contractorPercent).toFixed(1));
      const empVsConsDelta = Number((metrics.employerPercent - metrics.consultantPercent).toFixed(1));

      return (
        <React.Fragment key={node.id}>
          <tr
            className={`border-b border-stone-100 dark:border-slate-800 transition-colors ${
              hasChildren
                ? 'bg-stone-100/70 dark:bg-slate-800/70 font-black'
                : !isEditable
                  ? 'bg-stone-50/40 dark:bg-slate-900/60'
                  : 'bg-white dark:bg-slate-900 hover:bg-stone-50/80 dark:hover:bg-slate-800/40'
            }`}
          >
            {/* CBS Code and Title */}
            <td className="p-3">
              <div className="flex items-center gap-2" style={{ paddingRight: `${depth * 18}px` }}>
                {hasChildren ? (
                  <button
                    type="button"
                    onClick={() => handleToggleExpand(node.id)}
                    className="p-1 hover:bg-stone-200/70 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
                  >
                    {isExpanded ? (
                      <ChevronDown size={14} className="text-stone-500 dark:text-slate-400" />
                    ) : (
                      <ChevronUp size={14} className="text-stone-500 dark:text-slate-400" />
                    )}
                  </button>
                ) : (
                  <div className="w-5 shrink-0" />
                )}
                <span
                  className={`text-[10px] font-mono tabular-nums font-black px-2 py-0.5 rounded-md shrink-0 ${
                    hasChildren
                      ? 'text-stone-800 dark:text-amber-300 bg-stone-200/80 dark:bg-slate-700'
                      : 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800/60'
                  }`}
                >
                  {node.code}
                </span>
                <div className="flex flex-col min-w-0">
                  <span className={`text-xs leading-snug ${hasChildren ? 'font-black text-stone-900 dark:text-white' : 'font-bold text-stone-800 dark:text-slate-100'}`}>
                    {node.title}
                  </span>
                  {hasChildren ? (
                    <span className="text-[10px] font-bold text-stone-400 dark:text-slate-400">
                      سرفصل تجمیعی
                    </span>
                  ) : hasMeasurableQty ? (
                    <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                      برآورد: {Number(node.quantity).toLocaleString('fa-IR')} {node.unit}
                      {periodEquivQty > 0 ? ` · کارکرد دوره: ${periodEquivQty.toLocaleString('fa-IR', { maximumFractionDigits: 2 })} ${node.unit}` : ''}
                    </span>
                  ) : null}
                </div>
              </div>
            </td>

            {/* Approved Budget (BAC) */}
            <td className="p-3 text-center">
              <div className={`text-xs font-mono tabular-nums ${hasChildren ? 'font-black text-stone-900 dark:text-white' : 'font-bold text-stone-700 dark:text-slate-200'}`}>
                {displayBudget > 0 ? Math.round(displayBudget).toLocaleString('fa-IR') : '۰'}
              </div>
              <div className="text-[9px] font-bold text-stone-400 dark:text-slate-500">{activeCurrency}</div>
            </td>

            {/* Weight % */}
            <td className="p-3 text-center">
              <span className={`text-xs font-mono tabular-nums font-black ${hasChildren ? 'text-stone-900 dark:text-slate-100' : 'text-stone-600 dark:text-slate-300'}`}>
                {displayWeight.toFixed(2)}٪
              </span>
            </td>

            {/* Dedicated Contract-Type Column in Entry Mode (Lump-Sum Milestone Gate or Cost-Plus Vouchers) */}
            {!showComparisonMode && isLumpSum && (
              <td className="p-2.5 bg-indigo-50/20 dark:bg-indigo-950/15 border-x border-indigo-100/60 dark:border-indigo-900/40">
                {hasChildren ? (
                  <div className="text-center text-[10px] font-black text-indigo-700 dark:text-indigo-300">
                    سرفصل مراحل پرداخت
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                      <span className="text-indigo-900 dark:text-indigo-200 truncate max-w-[155px]" title={node.milestoneCondition || 'تحویل و تایید صورت‌جلسه مرحله'}>
                        {node.milestoneCondition || 'تحویل و تایید صورت‌جلسه مرحله'}
                      </span>
                      <span
                        className={`font-mono tabular-nums font-black shrink-0 ${
                          metrics.totalCumulativePercent >= 99.9
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : metrics.totalCumulativePercent > 0
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-stone-400 dark:text-slate-500'
                        }`}
                      >
                        {metrics.totalCumulativePercent >= 99.9
                          ? 'تکمیل ۱۰۰٪'
                          : metrics.totalCumulativePercent > 0
                            ? `${metrics.totalCumulativePercent.toFixed(0)}٪`
                            : 'آغاز نشده'}
                      </span>
                    </div>
                    {(() => {
                      const gate = qcGateMap[node.id];
                      if (!gate) return null;
                      return (
                        <div className="text-[9px] font-bold">
                          <span className={gate.openNcrs > 0 ? 'text-rose-600 dark:text-rose-400 font-black' : gate.approvedRfis > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-stone-400 dark:text-slate-500'}>
                            {gate.openNcrs > 0
                              ? `هشدار: ${gate.openNcrs} عدم انطباق باز (NCR)`
                              : gate.approvedRfis > 0
                                ? `تاییدیه کنترل کیفیت: ${gate.approvedRfis} RFI`
                                : gate.pendingRfis > 0
                                  ? `در انتظار تایید: ${gate.pendingRfis} RFI`
                                  : 'بدون سابقه QC متصل'}
                          </span>
                        </div>
                      );
                    })()}
                    {isEditable && (
                      <div className="flex items-center gap-1 flex-wrap">
                        <button
                          type="button"
                          onClick={() => updateProgress(node.id, remainingTo100Pct, 'percent')}
                          disabled={remainingTo100Pct <= 0}
                          className="px-2 py-0.5 rounded text-[9px] font-black bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 transition-all cursor-pointer"
                          title="آزادسازی کامل سقف ۱۰۰٪ مرحله"
                        >
                          تکمیل ۱۰۰٪
                        </button>
                        <button
                          type="button"
                          onClick={() => updateProgress(node.id, Math.min(remainingTo100Pct, 50), 'percent')}
                          disabled={remainingTo100Pct <= 0}
                          className="px-1.5 py-0.5 rounded text-[9px] font-black bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-200 disabled:opacity-40 transition-all cursor-pointer"
                        >
                          +۵۰٪
                        </button>
                        <button
                          type="button"
                          onClick={() => updateProgress(node.id, Math.min(remainingTo100Pct, 25), 'percent')}
                          disabled={remainingTo100Pct <= 0}
                          className="px-1.5 py-0.5 rounded text-[9px] font-black bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 disabled:opacity-40 transition-all cursor-pointer"
                        >
                          +۲۵٪
                        </button>
                        <button
                          type="button"
                          onClick={() => updateProgress(node.id, 0, 'percent')}
                          className="px-1.5 py-0.5 rounded text-[9px] font-black bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 hover:bg-stone-200 transition-all cursor-pointer"
                        >
                          ۰٪
                        </button>
                      </div>
                    )}
                    <input
                      type="text"
                      disabled={!isEditable}
                      value={val?.milestoneNote || ''}
                      onChange={(e) => updateRowMetadata(node.id, 'milestoneNote', e.target.value)}
                      placeholder="شماره صورت‌جلسه / مستند تحقق مرحله..."
                      className="w-full bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800/70 rounded-lg px-2 py-1 text-[10px] font-bold text-stone-700 dark:text-slate-200 focus:border-indigo-500 outline-none disabled:bg-transparent disabled:border-transparent"
                    />
                  </div>
                )}
              </td>
            )}

            {!showComparisonMode && isCostPlus && (
              <td className="p-2.5 bg-amber-50/20 dark:bg-amber-950/15 border-x border-amber-100/60 dark:border-amber-900/40">
                {hasChildren ? (
                  <div className="text-center text-[10px] font-black text-amber-800 dark:text-amber-300">
                    ضریب پایه: +{rowFeePct}٪
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-1 text-[10px] font-bold">
                      <span className={`font-mono tabular-nums font-black ${rowFeeInfo.isFeeExempt ? 'text-sky-700 dark:text-sky-300' : 'text-amber-800 dark:text-amber-300'}`}>
                        {rowFeeInfo.isFeeExempt ? 'معاف از کارمزد (۰٪)' : `حق‌الزحمه: +${rowFeePct}٪`}
                      </span>
                      {val?.invoiceReference && (
                        <span className="text-[9px] font-black text-emerald-700 dark:text-emerald-400">
                          سند ثبت شد
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      list="cbs-costplus-mrs-vouchers"
                      disabled={!isEditable}
                      value={val?.invoiceReference || ''}
                      onChange={(e) => updateRowMetadata(node.id, 'invoiceReference', e.target.value)}
                      placeholder="شماره فاکتور / سند مثبته / MRS..."
                      className="w-full bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-800/70 rounded-lg px-2 py-1 text-[10px] font-bold text-stone-800 dark:text-slate-100 focus:border-amber-500 outline-none disabled:bg-transparent disabled:border-transparent"
                    />
                  </div>
                )}
              </td>
            )}

            {/* Prev Cumulative (% and Amount) */}
            <td className="p-3 text-center">
              <div className="text-xs font-mono tabular-nums font-black text-stone-600 dark:text-slate-300">
                {metrics.prevCumulativePercent.toFixed(1)}٪
              </div>
              <div className="text-[10px] font-mono tabular-nums font-bold text-stone-400 dark:text-slate-500 mt-0.5">
                {Math.round(prevFinancialVal).toLocaleString('fa-IR')}
              </div>
            </td>

            {/* Tri-Party Comparison Mode OR Standard Entry Mode */}
            {showComparisonMode ? (
              <>
                {/* Contractor Claim */}
                <td className="p-3 bg-blue-50/20 dark:bg-blue-950/15 border-x border-blue-100/50 dark:border-blue-900/40">
                  {hasChildren ? (
                    <div className="flex flex-col items-center text-center">
                      <span className="text-xs font-mono tabular-nums font-black text-blue-700 dark:text-blue-300">
                        {metrics.contractorPercent.toFixed(1)}٪
                      </span>
                      <span className="text-[10px] font-mono tabular-nums font-bold text-blue-600/80 dark:text-blue-400/80 mt-0.5">
                        {Math.round(metrics.contractorValue).toLocaleString('fa-IR')}
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1 justify-center">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.1"
                          min={minAllowedPeriodPct}
                          max={maxAllowedPeriodPct}
                          disabled={!canEditContractor}
                          value={val?.contractorProgressPercent !== undefined && val?.contractorProgressPercent !== null ? val.contractorProgressPercent : (val?.currentProgressPercent ?? 0)}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const num = raw === '' ? 0 : parseFloat(raw);
                            updateProgress(node.id, isNaN(num) ? 0 : num, 'percent', 'CONTRACTOR');
                          }}
                          className="w-16 bg-white dark:bg-slate-800 border border-blue-200 dark:border-blue-800 rounded-lg px-1.5 py-1 text-center text-xs font-mono tabular-nums font-black text-blue-900 dark:text-blue-200 focus:border-blue-500 outline-none disabled:bg-transparent disabled:border-transparent"
                          title="درصد پیشرفت ادعای پیمانکار"
                        />
                        <span className="text-[10px] font-bold text-blue-500">٪</span>
                      </div>
                      <span className="text-[10px] font-mono tabular-nums font-bold text-blue-700 dark:text-blue-300">
                        {Math.round(metrics.contractorValue).toLocaleString('fa-IR')}
                      </span>
                    </div>
                  )}
                </td>

                {/* Consultant Approval / Adjustment */}
                <td className="p-3 bg-amber-50/20 dark:bg-amber-950/15 border-x border-amber-100/50 dark:border-amber-900/40">
                  {hasChildren ? (
                    <div className="flex flex-col items-center text-center">
                      <span className="text-xs font-mono tabular-nums font-black text-amber-700 dark:text-amber-300">
                        {metrics.consultantPercent.toFixed(1)}٪
                      </span>
                      <span className="text-[10px] font-mono tabular-nums font-bold text-amber-600/80 dark:text-amber-400/80 mt-0.5">
                        {Math.round(metrics.consultantValue).toLocaleString('fa-IR')}
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1 justify-center">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.1"
                          min={minAllowedPeriodPct}
                          max={maxAllowedPeriodPct}
                          disabled={!canEditConsultant}
                          value={val?.consultantProgressPercent !== undefined && val?.consultantProgressPercent !== null ? val.consultantProgressPercent : (val?.currentProgressPercent ?? 0)}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const num = raw === '' ? 0 : parseFloat(raw);
                            updateProgress(node.id, isNaN(num) ? 0 : num, 'percent', 'CONSULTANT');
                          }}
                          className="w-16 bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-800 rounded-lg px-1.5 py-1 text-center text-xs font-mono tabular-nums font-black text-amber-900 dark:text-amber-200 focus:border-amber-500 outline-none disabled:bg-transparent disabled:border-transparent"
                          title="درصد تایید/اصلاح مشاور"
                        />
                        <span className="text-[10px] font-bold text-amber-500">٪</span>
                      </div>
                      <span className="text-[10px] font-mono tabular-nums font-bold text-amber-700 dark:text-amber-300">
                        {Math.round(metrics.consultantValue).toLocaleString('fa-IR')}
                      </span>
                      {val?.consultantProgressPercent === undefined || val?.consultantProgressPercent === null ? (
                        <span className="text-[9px] font-bold text-stone-400 dark:text-slate-500">
                          در انتظار بررسی مشاور
                        </span>
                      ) : Math.abs(consVsContDelta) >= 0.1 ? (
                        <span className={`text-[9px] font-mono tabular-nums font-black ${consVsContDelta > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          اختلاف: {consVsContDelta > 0 ? '+' : ''}{consVsContDelta}٪
                        </span>
                      ) : null}
                    </div>
                  )}
                </td>

                {/* Employer Approval */}
                <td className="p-3 bg-purple-50/20 dark:bg-purple-950/15 border-x border-purple-100/50 dark:border-purple-900/40">
                  {hasChildren ? (
                    <div className="flex flex-col items-center text-center">
                      <span className="text-xs font-mono tabular-nums font-black text-purple-700 dark:text-purple-300">
                        {metrics.employerPercent.toFixed(1)}٪
                      </span>
                      <span className="text-[10px] font-mono tabular-nums font-bold text-purple-600/80 dark:text-purple-400/80 mt-0.5">
                        {Math.round(metrics.employerValue).toLocaleString('fa-IR')}
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1 justify-center">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.1"
                          min={minAllowedPeriodPct}
                          max={maxAllowedPeriodPct}
                          disabled={!canEditEmployer}
                          value={val?.employerProgressPercent !== undefined && val?.employerProgressPercent !== null ? val.employerProgressPercent : (val?.consultantProgressPercent ?? val?.currentProgressPercent ?? 0)}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const num = raw === '' ? 0 : parseFloat(raw);
                            updateProgress(node.id, isNaN(num) ? 0 : num, 'percent', 'EMPLOYER');
                          }}
                          className="w-16 bg-white dark:bg-slate-800 border border-purple-300 dark:border-purple-800 rounded-lg px-1.5 py-1 text-center text-xs font-mono tabular-nums font-black text-purple-900 dark:text-purple-200 focus:border-purple-500 outline-none disabled:bg-transparent disabled:border-transparent"
                          title="درصد تصویب کارفرما"
                        />
                        <span className="text-[10px] font-bold text-purple-500">٪</span>
                      </div>
                      <span className="text-[10px] font-mono tabular-nums font-bold text-purple-700 dark:text-purple-300">
                        {Math.round(metrics.employerValue).toLocaleString('fa-IR')}
                      </span>
                      {val?.employerProgressPercent === undefined || val?.employerProgressPercent === null ? (
                        <span className="text-[9px] font-bold text-stone-400 dark:text-slate-500">
                          در انتظار تصویب کارفرما
                        </span>
                      ) : Math.abs(empVsConsDelta) >= 0.1 ? (
                        <span className={`text-[9px] font-mono tabular-nums font-black ${empVsConsDelta > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          اختلاف: {empVsConsDelta > 0 ? '+' : ''}{empVsConsDelta}٪
                        </span>
                      ) : null}
                    </div>
                  )}
                </td>

                {/* Final Approved Period */}
                <td className="p-3 bg-emerald-50/25 dark:bg-emerald-950/20 text-center border-x border-emerald-100/50 dark:border-emerald-900/40">
                  <div className="flex flex-col items-center justify-center">
                    <span className="text-xs font-mono tabular-nums font-black text-emerald-800 dark:text-emerald-300">
                      {metrics.currentPeriodPercent.toFixed(1)}٪
                    </span>
                    <span className="text-[10px] font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {Math.round(metrics.currentPeriodValue).toLocaleString('fa-IR')}
                    </span>
                  </div>
                </td>
              </>
            ) : (
              <>
                {/* Period Progress % Input */}
                <td className="p-3 bg-emerald-50/20 dark:bg-emerald-950/15 border-x border-emerald-100/50 dark:border-emerald-900/40">
                  {hasChildren ? (
                    <div className="text-center text-xs font-mono tabular-nums font-black text-emerald-800 dark:text-emerald-300">
                      {metrics.currentPeriodPercent.toFixed(1)}٪
                    </div>
                  ) : (
                    <div className="flex items-center justify-center gap-1">
                      <input
                        type="number"
                        step="0.1"
                        min={minAllowedPeriodPct}
                        max={maxAllowedPeriodPct}
                        disabled={!isEditable}
                        value={val?.currentProgressPercent !== undefined && val?.currentProgressPercent !== null ? val.currentProgressPercent : 0}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const num = raw === '' ? 0 : parseFloat(raw);
                          updateProgress(node.id, isNaN(num) ? 0 : num, 'percent');
                        }}
                        className="w-16 bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-800 rounded-lg px-2 py-1 text-center text-xs font-mono tabular-nums font-black text-emerald-900 dark:text-emerald-200 focus:border-emerald-600 outline-none transition-all disabled:bg-stone-50 dark:disabled:bg-slate-800/40 disabled:border-stone-200 dark:disabled:border-slate-700 disabled:text-stone-500"
                        title={isCostPlus ? 'درصد جذب بودجه هدف در این دوره' : isLumpSum ? 'درصد تحقق مرحله در این دوره' : 'ثبت درصد پیشرفت این دوره'}
                      />
                      <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400">٪</span>
                    </div>
                  )}
                </td>

                {/* Cumulative Progress % (Auto-calculated Lock) */}
                <td className="p-3 bg-blue-50/15 dark:bg-blue-950/10 border-l border-blue-100/50 dark:border-blue-900/40 text-center">
                  <span
                    className="text-xs font-mono tabular-nums font-black text-blue-800 dark:text-blue-300 inline-flex items-center gap-1 select-none"
                    title="محاسبه خودکار: تجمعی تا دوره قبل + پیشرفت این دوره"
                  >
                    <Lock size={10} className="text-blue-500 dark:text-blue-400 shrink-0" />
                    <span>{metrics.totalCumulativePercent.toFixed(1)}٪</span>
                  </span>
                </td>

                {/* Period Financial Work Value */}
                <td className="p-3 text-center bg-emerald-50/10 dark:bg-emerald-950/10">
                  {!hasChildren && isEditable && (isCostPlus || isLumpSum) && displayBudget > 0 ? (
                    <div className="flex flex-col items-center gap-0.5">
                      <input
                        type="number"
                        min={-Math.round(prevFinancialVal)}
                        max={Math.round((maxCumPctPerNode / 100) * displayBudget - prevFinancialVal)}
                        value={Math.round(metrics.currentPeriodValue)}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => {
                          const rawAmt = parseFloat(e.target.value) || 0;
                          const minAllowedAmt = -prevFinancialVal;
                          const maxAllowedAmt = (maxCumPctPerNode / 100) * displayBudget - prevFinancialVal;
                          const clampedAmt = Math.min(Math.max(minAllowedAmt, rawAmt), maxAllowedAmt);
                          const pct = displayBudget > 0 ? Number(((clampedAmt / displayBudget) * 100).toFixed(2)) : 0;
                          updateProgress(node.id, pct, 'percent');
                        }}
                        className="w-28 bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-800 rounded-lg px-2 py-1 text-center text-xs font-mono tabular-nums font-black text-emerald-900 dark:text-emerald-200 focus:border-emerald-600 outline-none"
                        title={isCostPlus ? 'ورود مستقیم مبلغ هزینه مستقیم این دوره طبق اسناد مثبته' : 'ورود مبلغ آزادسازی مرحله در این دوره'}
                      />
                      <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-400">
                        {isCostPlus ? 'اسناد مثبته' : 'مبلغ مرحله'}
                      </span>
                    </div>
                  ) : (
                    <div className={`text-xs font-mono tabular-nums font-black ${hasChildren ? 'text-emerald-900 dark:text-emerald-200' : 'text-emerald-700 dark:text-emerald-400'}`}>
                      {Math.round(metrics.currentPeriodValue).toLocaleString('fa-IR')}
                    </div>
                  )}
                </td>

                {/* Dedicated COST_PLUS Fee & Row Total Column */}
                {isCostPlus && (
                  <td className="p-3 text-center bg-amber-50/20 dark:bg-amber-950/15 border-x border-amber-200/50 dark:border-amber-900/40">
                    <div className="text-[11px] font-mono tabular-nums font-black text-amber-800 dark:text-amber-300" title="حق‌الزحمه مدیریت پیمان این دوره">
                      +{rowPeriodFeeAmount.toLocaleString('fa-IR')}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums font-bold text-stone-700 dark:text-slate-300 mt-0.5" title="جمع هزینه مستقیم + حق‌الزحمه">
                      کل: {rowPeriodTotalWithFee.toLocaleString('fa-IR')}
                    </div>
                  </td>
                )}
              </>
            )}

            {/* Total Cumulative Progress & Financial Value */}
            <td className="p-3 text-center">
              <div className={`text-xs font-mono tabular-nums font-black ${hasChildren ? 'text-stone-900 dark:text-white' : 'text-stone-800 dark:text-slate-100'}`}>
                {Math.round(metrics.cumulativeFinancialValue).toLocaleString('fa-IR')}
              </div>
              <div className="text-[10px] font-mono tabular-nums font-bold text-stone-400 dark:text-slate-400 mt-0.5">
                {metrics.totalCumulativePercent.toFixed(1)}٪
              </div>
            </td>

            {/* Remaining Budget (ETC) */}
            <td className="p-3 text-center">
              <div className="text-xs font-mono tabular-nums font-bold text-stone-600 dark:text-slate-300">
                {Math.round(remainingBudget).toLocaleString('fa-IR')}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-stone-400 dark:text-slate-500 mt-0.5">
                مانده: {Math.max(0, 100 - metrics.totalCumulativePercent).toFixed(1)}٪
              </div>
            </td>
          </tr>
          {isExpanded && renderTreeRows(node.id, depth + 1)}
        </React.Fragment>
      );
    });
  };

  const getOrgTypeLabel = (type?: string) => {
    switch (type) {
      case 'CONTRACTOR': return 'پیمانکار';
      case 'CONSULTANT': return 'مشاور';
      case 'EMPLOYER': return 'کارفرما';
      default: return 'سایر';
    }
  };

  const WorkflowProgressStage = ({
    status,
    isFinalFrozen,
  }: {
    status: WorkflowStatus;
  assigneeName?: string;
  assigneeId?: string;
    isFinalFrozen?: boolean;
  }) => {
    const stages = [
      { id: WorkflowStatus.DRAFT, label: "پیش‌نویس", color: "slate" },
      {
        id: WorkflowStatus.IN_REVIEW,
        label: "بررسی داخلی (پیمانکار)",
        color: "blue",
      },
      {
        id: WorkflowStatus.APPROVED_INTERNAL,
        label: "تایید داخلی / آماده ارسال",
        color: "emerald",
      },
      {
        id: WorkflowStatus.SENT_TO_CONSULTANT,
        label: "ارسال به مشاور",
        color: "indigo",
      },
      {
        id: WorkflowStatus.IN_CONSULTANT_REVIEW,
        label: "در بررسی مشاور",
        color: "indigo",
      },
      {
        id: WorkflowStatus.APPROVED_BY_CONSULTANT,
        label: "تایید مشاور / آماده ارسال به کارفرما",
        color: "emerald",
      },
      {
        id: WorkflowStatus.SENT_TO_EMPLOYER,
        label: "ارسال به کارفرما",
        color: "purple",
      },
      {
        id: WorkflowStatus.IN_EMPLOYER_REVIEW,
        label: "در بررسی کارفرما / تایید نهایی",
        color: "purple",
      },
      { id: "FINALIZED", label: "تایید نهایی و قطعی (فریز)", color: "emerald" },
    ];

    let currentIdx = stages.findIndex((s) => s.id === status);
    if (status === WorkflowStatus.REJECTED) currentIdx = 0; // Show rejected at start
    if (isFinalFrozen) currentIdx = 8; // Index of FINALIZED stage

    return (
      <div className="flex flex-col items-center gap-1.5 w-full">
        <div className="flex items-center justify-between w-full max-w-[140px] gap-0.5 px-1">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
            <div
              key={s}
              className={`h-1 flex-1 rounded-full transition-all duration-500 ${
                isFinalFrozen
                  ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]"
                  : s <= currentIdx
                    ? status === WorkflowStatus.REJECTED
                      ? "bg-red-500"
                      : "bg-amber-500"
                    : "bg-stone-200"
              }`}
            />
          ))}
        </div>
        <span
          className={`px-2 py-0.5 rounded-lg font-black text-[9px] border transition-all ${
            isFinalFrozen
              ? "bg-emerald-100 text-emerald-800 border-emerald-200"
              : status === WorkflowStatus.REJECTED
                ? "bg-red-50 text-red-600 border-red-100"
                : status === WorkflowStatus.DRAFT
                  ? "bg-[#faf8f4] text-stone-500 border-[#ece5d8]"
                  : "bg-stone-50 text-stone-900 border-blue-100"
          }`}
        >
          {isFinalFrozen
            ? "تایید نهایی / قطعی (Frozen)"
            : status === WorkflowStatus.REJECTED
              ? "عودت داده شده (نیاز به بازنگری)"
              : WorkflowService.getStatusLabel(status)}
        </span>
      </div>
    );
  };

  const isLumpSumContract = currentProject?.contractType === 'LUMP_SUM';
  const isCostPlusContract = currentProject?.contractType === 'COST_PLUS';
  const latestBd = historyStats.latestBreakdown;
  const ceilingRatioPct = historyStats.totalContract > 0
    ? ((latestBd ? latestBd.effectiveCumulativeGross : historyStats.cumulativeAmount) / historyStats.totalContract) * 100
    : 0;
  const lumpSumMaxVariationPct = 100 + Number(currentProject?.lumpSumTerms?.maxVariationCeilingPercent ?? 10);

  const runWithUnsavedGuard = (
    onProceed: () => void,
    options?: { title?: string; message?: string; confirmLabel?: string; discardDraft?: boolean }
  ) => {
    const isDirtyDraft = activeStatementId === 'TEMP_DRAFT';
    const hasPendingEdits = activeTab === 'details' && (isDirtyDraft || hasUnsavedChanges);
    if (!hasPendingEdits) {
      onProceed();
      return;
    }
    setConfirmModal({
      isOpen: true,
      title: options?.title || (isDirtyDraft ? 'لغو صورت‌وضعیت جدید ذخیره‌نشده' : 'تغییرات ذخیره‌نشده در صورت‌وضعیت'),
      message:
        options?.message ||
        (isDirtyDraft
          ? 'صورت‌وضعیت جدید هنوز ذخیره نشده است. با خروج از این صفحه، پیش‌نویس ایجادشده حذف خواهد شد. آیا مطمئن هستید؟'
          : 'تغییرات واردشده در جدول کارکرد هنوز ذخیره نهایی نشده‌اند. آیا بدون ذخیره تغییرات از این صفحه خارج می‌شوید؟'),
      confirmLabel: options?.confirmLabel || 'خروج بدون ذخیره',
      isDanger: true,
      onConfirm: () => {
        setHasUnsavedChanges(false);
        if (options?.discardDraft || isDirtyDraft) {
          setDraftNewStatement(null);
          if (isDirtyDraft) setActiveStatementId(null);
        }
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        onProceed();
      },
    });
  };

  return (
    <div className="space-y-6 pb-12 text-right" dir="rtl">
      {/* Standalone Route Project Selector Bar (Hidden inside Technical Office) */}
      {!hideProjectSelector && (
        <div className="bg-white dark:bg-slate-900 px-6 py-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-stone-900 dark:bg-slate-800 rounded-xl flex items-center justify-center text-[#ffc745] shrink-0">
              <FileSignature size={20} />
            </div>
            <div>
              <h2 className="text-base font-black text-stone-900 dark:text-white tracking-tight">
                {isLumpSumContract
                  ? 'صورت‌وضعیت مراحل پرداخت (سرجمع)'
                  : isCostPlusContract
                    ? 'صورت‌وضعیت هزینه‌ها و حق‌الزحمه (مدیریت پیمان)'
                    : 'صورت‌وضعیت‌های ساختار شکست هزینه (CBS)'}
              </h2>
              <p className="text-[11px] font-medium text-stone-500 dark:text-slate-400">
                مدیریت کارکرد دوره‌ای، کسورات قانونی و روکش مالی پیمان
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400 whitespace-nowrap shrink-0">پروژه فعال:</span>
            <select
              value={selectedProjectId}
              onChange={(e) => {
                const nextId = e.target.value;
                runWithUnsavedGuard(
                  () => setSelectedProjectId(nextId),
                  {
                    title: 'تغییر پروژه با تغییرات ذخیره‌نشده',
                    message: 'تغییرات فعلی صورت‌وضعیت ذخیره نشده است. آیا مایل به تغییر پروژه بدون ذخیره تغییرات هستید؟',
                    confirmLabel: 'بله، پروژه تغییر یابد',
                    discardDraft: true,
                  }
                );
              }}
              className="flex-1 sm:w-64 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500 transition-colors"
            >
              {projects.filter(p => p.contractType === 'CBS' || p.contractType === 'LUMP_SUM' || p.contractType === 'COST_PLUS').map(p => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Sub-view Switcher & Primary CTA Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex bg-stone-100/90 dark:bg-slate-800/90 p-1.5 rounded-2xl gap-1 border border-stone-200/70 dark:border-slate-700 w-fit">
          <button
            type="button"
            onClick={() => runWithUnsavedGuard(() => setActiveTab('history'))}
            className={`flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'history'
                ? 'bg-stone-900 dark:bg-slate-950 text-white shadow-xs'
                : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <Clock size={16} />
            لیست صورت‌وضعیت‌ها و روکش مالی
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeStatementId) {
                setActiveTab('details');
              } else if (projectStatements.length > 0) {
                const latest = [...projectStatements].sort((a, b) => parsePersianInt(b.number) - parsePersianInt(a.number))[0];
                setActiveStatementId(latest.id);
                setActiveTab('details');
              } else if (canCreateStatement) {
                createNewStatement();
              }
            }}
            className={`flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'details'
                ? 'bg-stone-900 dark:bg-slate-950 text-white shadow-xs'
                : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <FileText size={16} />
            {isLumpSumContract
              ? 'ثبت و بررسی پیشرفت مراحل (Milestones)'
              : isCostPlusContract
                ? 'ثبت اسناد مثبته و حق‌الزحمه دوره'
                : 'کاربرگ ثبت و کنترل ریز دوره'}
          </button>
        </div>

        {canCreateStatement && (
          <button
            type="button"
            onClick={createNewStatement}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black transition-all shadow-xs hover:bg-amber-400 active:scale-95 cursor-pointer bg-amber-500 text-stone-950 whitespace-nowrap shrink-0"
          >
            <Plus size={16} />
            {isLumpSumContract
              ? 'صدور صورت‌وضعیت جدید (سرجمع)'
              : isCostPlusContract
                ? 'صدور صورت‌وضعیت جدید (مدیریت پیمان)'
                : 'صدور صورت‌وضعیت جدید'}
          </button>
        )}
      </div>

      {activeTab === 'history' ? (
        <div className="space-y-5 animate-fadeIn">
          {/* 4-Card Statements KPI Strip (Aligned with Unit-Price Technical Office) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* KPI 1: Cumulative Certified/Latest Billed vs Contract Ceiling */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between hover:border-amber-500/40 transition-all">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-black text-stone-500 dark:text-slate-400">
                    {isCostPlusContract ? 'جمع کارکرد تجمعی (با حق‌الزحمه)' : 'کارکرد تجمعی آخرین صورت‌وضعیت'}
                  </p>
                  <h3 className="text-xl font-black text-stone-900 dark:text-white tracking-tight mt-1 font-mono tabular-nums">
                    {Math.round(latestBd ? latestBd.effectiveCumulativeGross : historyStats.cumulativeAmount).toLocaleString('fa-IR')}
                    <span className="text-[10px] font-bold text-stone-400 mr-1 font-sans">
                      {activeCurrency}
                    </span>
                  </h3>
                </div>
                <div className="w-10 h-10 bg-stone-900 dark:bg-slate-800 text-[#ffc745] rounded-2xl flex items-center justify-center shrink-0">
                  <FileCheck size={20} />
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-stone-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-stone-500 dark:text-slate-400 font-medium">
                    {isCostPlusContract ? 'سقف بودجه هدف پیمان:' : 'مبلغ کل برآورد ساختار شکست:'}
                  </span>
                  <span className="font-mono font-bold text-stone-700 dark:text-slate-300 tabular-nums">
                    {Math.round(historyStats.totalContract).toLocaleString('fa-IR')}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      ceilingRatioPct > (isLumpSumContract ? lumpSumMaxVariationPct : 100)
                        ? 'bg-rose-500'
                        : ceilingRatioPct > 90
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.min(100, ceilingRatioPct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-bold">
                  <span className="text-stone-500 dark:text-slate-400">
                    پیشرفت مالی:{' '}
                    <strong className="text-stone-800 dark:text-slate-200 font-mono tabular-nums">
                      {historyStats.overallProgress.toFixed(1)}٪
                    </strong>
                  </span>
                  <span
                    className={`font-black ${
                      ceilingRatioPct > (isLumpSumContract ? lumpSumMaxVariationPct : 100)
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {isLumpSumContract
                      ? ceilingRatioPct > lumpSumMaxVariationPct
                        ? `عبور از سقف ${lumpSumMaxVariationPct}٪`
                        : `در سقف مجاز (${lumpSumMaxVariationPct}٪)`
                      : ceilingRatioPct > 100
                        ? 'عبور از سقف بودجه'
                        : 'در سقف مصوب پیمان'}
                  </span>
                </div>
              </div>
            </div>

            {/* KPI 2: Cumulative Net Payable & Statutory Deductions Toggle */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between hover:border-amber-500/40 transition-all">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-[11px] font-black text-stone-500 dark:text-slate-400">
                      خالص قابل پرداخت تجمعی
                    </p>
                    <button
                      type="button"
                      onClick={() => setStmtShowDeductions(prev => !prev)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-black transition-all cursor-pointer border whitespace-nowrap ${
                        stmtShowDeductions
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 border-stone-200 dark:border-slate-700'
                      }`}
                      title="کلیک برای فعال یا غیرفعال کردن نمایش کسورات قانونی در جدول صورت‌وضعیت‌ها"
                    >
                      {stmtShowDeductions ? 'با کسورات قانونی' : 'بدون کسورات (ناخالص)'}
                    </button>
                  </div>
                  <h3 className="text-xl font-black text-emerald-700 dark:text-emerald-400 tracking-tight mt-1 font-mono tabular-nums">
                    {Math.round(latestBd ? latestBd.deductions.cumNetPayable : 0).toLocaleString('fa-IR')}
                    <span className="text-[10px] font-bold text-stone-400 mr-1 font-sans">
                      {activeCurrency}
                    </span>
                  </h3>
                </div>
                <div className="w-10 h-10 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center shrink-0 border border-emerald-200/60 dark:border-emerald-800/60">
                  <Calculator size={20} />
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-stone-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-rose-600 dark:text-rose-400 font-bold">جمع کسورات قانونی تجمعی:</span>
                  <span className="font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                    {latestBd && latestBd.deductions.cumTotalDeductions > 0
                      ? `${Math.round(latestBd.deductions.cumTotalDeductions).toLocaleString('fa-IR')}-`
                      : '۰ (بدون کسور)'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] text-stone-500 dark:text-slate-400 font-bold">
                  <span>مالیات بر ارزش افزوده (م.ا.ا):</span>
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                    {latestBd && latestBd.deductions.cumVatAmount > 0
                      ? `${Math.round(latestBd.deductions.cumVatAmount).toLocaleString('fa-IR')}+`
                      : '۰'}
                  </span>
                </div>
              </div>
            </div>

            {/* KPI 3: Remaining Budget & Incoming Field Transfers */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between hover:border-amber-500/40 transition-all">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-black text-stone-500 dark:text-slate-400">
                    مانده اعتبار ساختار شکست پیمان
                  </p>
                  <h3 className="text-xl font-black text-amber-600 dark:text-amber-400 tracking-tight mt-1 font-mono tabular-nums">
                    {Math.round(historyStats.remainingAmount).toLocaleString('fa-IR')}
                    <span className="text-[10px] font-bold text-stone-400 mr-1 font-sans">
                      {activeCurrency}
                    </span>
                  </h3>
                </div>
                <div className="w-10 h-10 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center shrink-0 border border-amber-200/60 dark:border-amber-800/60">
                  <Coins size={20} />
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-stone-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-stone-500 dark:text-slate-400 font-medium">انتقال کارکرد کارگاهی منتظر:</span>
                  <span className="font-mono font-black text-amber-700 dark:text-amber-300 tabular-nums">
                    {historyStats.pendingTransfersCount.toLocaleString('fa-IR')} سند
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] text-stone-500 dark:text-slate-400 font-bold">
                  <span>آخرین صورت‌وضعیت ثبت‌شده:</span>
                  <span className="text-stone-700 dark:text-slate-300 font-bold tabular-nums">
                    {historyStats.latestStmt
                      ? `شماره ${historyStats.latestStmt.number} (${historyStats.latestStmt.endDate || historyStats.latestStmt.date || '---'})`
                      : 'ثبت نشده'}
                  </span>
                </div>
              </div>
            </div>

            {/* KPI 4: Workflow Overview & Contract Specific Counter */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between hover:border-amber-500/40 transition-all">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-black text-stone-500 dark:text-slate-400">
                    وضعیت گردش‌کار صورت‌وضعیت‌ها
                  </p>
                  <h3 className="text-xl font-black text-stone-900 dark:text-white tracking-tight mt-1 font-mono tabular-nums">
                    {historyStats.totalCount.toLocaleString('fa-IR')}
                    <span className="text-xs font-bold text-stone-400 mr-1.5 font-sans">
                      دوره صورت‌وضعیت
                    </span>
                  </h3>
                </div>
                <div className="w-10 h-10 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-2xl flex items-center justify-center shrink-0 border border-indigo-200/60 dark:border-indigo-800/60">
                  <TrendingUp size={20} />
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-stone-100 dark:border-slate-800 space-y-1.5">
                <div className="grid grid-cols-3 gap-1.5 text-center text-[10px] font-bold tabular-nums">
                  <div className="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 py-1 rounded-lg border border-emerald-200/60 dark:border-emerald-800/60">
                    مصوب: {historyStats.byWorkflow.APPROVED.toLocaleString('fa-IR')}
                  </div>
                  <div className="bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 py-1 rounded-lg border border-blue-200/60 dark:border-blue-800/60">
                    در گردش: {historyStats.byWorkflow.IN_REVIEW.toLocaleString('fa-IR')}
                  </div>
                  <div className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 py-1 rounded-lg border border-stone-200 dark:border-slate-700">
                    پیش‌نویس: {historyStats.byWorkflow.DRAFT.toLocaleString('fa-IR')}
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10px] text-stone-500 dark:text-slate-400 font-bold pt-0.5 tabular-nums">
                  {isCostPlusContract ? (
                    <>
                      <span>جمع حق‌الزحمه مدیریت پیمان:</span>
                      <span className="font-mono text-amber-700 dark:text-amber-400 font-black">
                        {historyStats.totalManagementFee.toLocaleString('fa-IR')} {activeCurrency}
                      </span>
                    </>
                  ) : (
                    <>
                      <span>{isLumpSumContract ? 'مراحل تکمیل‌شده ۱۰۰٪:' : 'بسته‌های کاری تکمیل‌شده:'}</span>
                      <span className="font-mono text-indigo-700 dark:text-indigo-400 font-black">
                        {historyStats.completedLeavesCount.toLocaleString('fa-IR')} از {historyStats.totalLeavesCount.toLocaleString('fa-IR')}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Main Statements Table Workspace */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/90 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col">
            {/* Toolbar & Filters */}
            <div className="p-5 border-b border-stone-200/80 dark:border-slate-800 flex flex-col xl:flex-row justify-between items-stretch xl:items-center gap-4 bg-[#faf8f4]/40 dark:bg-slate-900/60">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative w-full sm:w-64">
                  <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
                  <input
                    type="text"
                    placeholder="جستجو شماره، شرح، بازه یا مسئول..."
                    value={listSearchTerm}
                    onChange={(e) => setListSearchTerm(e.target.value)}
                    className="w-full bg-white dark:bg-slate-800 pr-10 pl-3 py-2 rounded-xl text-xs font-bold text-stone-900 dark:text-white outline-none border border-stone-200 dark:border-slate-700 focus:border-amber-500 transition-colors"
                  />
                </div>

                {/* Type Filter Segmented Control */}
                <div className="flex items-center gap-1 bg-stone-100/90 dark:bg-slate-800 p-1 rounded-xl border border-stone-200/70 dark:border-slate-700">
                  {[
                    { id: 'ALL', label: 'همه' },
                    { id: 'INTERIM', label: 'موقت' },
                    { id: 'PRE_FINAL', label: 'ماقبل قطعی' },
                    { id: 'FINAL', label: 'قطعی' },
                  ].map(tp => (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() => setListTypeFilter(tp.id as any)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                        listTypeFilter === tp.id
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-2xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                      }`}
                    >
                      {tp.label}
                    </button>
                  ))}
                </div>

                {/* Workflow Status Select */}
                <select
                  value={listStatusFilter}
                  onChange={(e) => setListStatusFilter(e.target.value as any)}
                  className="bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl px-3 py-2 text-[11px] font-bold text-stone-700 dark:text-slate-200 outline-none focus:border-amber-500 cursor-pointer"
                >
                  <option value="ALL">همه وضعیت‌های گردش‌کار</option>
                  <option value="APPROVED">تصویب نهایی / قطعی</option>
                  <option value="IN_REVIEW">در گردش بررسی</option>
                  <option value="DRAFT">پیش‌نویس</option>
                  <option value="REJECTED">عودت / نیاز به اصلاح</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleOpenReportModal(
                      projectStatements[projectStatements.length - 1] || null,
                      'SUMMARY_ALL',
                    )
                  }
                  className="flex items-center gap-1.5 bg-stone-900 dark:bg-white text-white dark:text-stone-900 px-3.5 py-2 rounded-xl text-xs font-black hover:bg-stone-800 dark:hover:bg-stone-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
                >
                  <Printer size={15} />
                  چاپ گزارش جامع دوره‌ها
                </button>

                <button
                  type="button"
                  onClick={handleExportAllCbsSummaryExcel}
                  className="flex items-center gap-1.5 bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 px-3.5 py-2 rounded-xl text-xs font-bold hover:bg-stone-200 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet size={15} />
                  خروجی اکسل کل دوره‌ها
                </button>

                {canCreateStatement && (
                  <button
                    type="button"
                    onClick={createNewStatement}
                    className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-stone-950 px-4 py-2 rounded-xl text-xs font-black transition-all shadow-xs cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus size={16} />
                    {isLumpSumContract
                      ? 'ثبت صورت‌وضعیت جدید'
                      : isCostPlusContract
                        ? 'ثبت صورت‌وضعیت هزینه جدید'
                        : 'ثبت مورد جدید'}
                  </button>
                )}
              </div>
            </div>

            {/* 9-Column Table (Mirrors Unit-Price Statements Structure) */}
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead className="sticky top-0 z-20 bg-stone-100/95 dark:bg-slate-800/95 backdrop-blur-xs border-b-2 border-stone-200 dark:border-slate-700 text-stone-600 dark:text-slate-300 font-black">
                  <tr>
                    <th className="py-3.5 px-3 w-12 text-center border-l border-stone-200/60 dark:border-slate-700/60">
                      ردیف
                    </th>
                    <th className="py-3.5 px-4 w-40 text-center border-l border-stone-200/60 dark:border-slate-700/60">
                      شماره و بازه دوره
                    </th>
                    <th className="py-3.5 px-4 min-w-[220px] border-l border-stone-200/60 dark:border-slate-700/60">
                      شرح دوره، ردیف‌های فعال و خلاصه
                    </th>
                    <th className="py-3.5 px-3 w-36 text-center border-l border-stone-200/60 dark:border-slate-700/60">
                      تجمعی تا دوره قبل
                    </th>
                    <th className="py-3.5 px-3 w-40 text-center border-l border-stone-200/60 dark:border-slate-700/60 bg-amber-50/40 dark:bg-amber-950/20 text-stone-900 dark:text-amber-200">
                      کارکرد ناخالص این دوره
                    </th>
                    <th className="py-3.5 px-3 w-40 text-center border-l border-stone-200/60 dark:border-slate-700/60">
                      کارکرد تجمعی کل
                    </th>
                    <th className="py-3.5 px-4 w-52 text-center border-l border-stone-200/60 dark:border-slate-700/60 bg-emerald-50/30 dark:bg-emerald-950/20 text-emerald-950 dark:text-emerald-200">
                      کسورات قانونی و خالص پرداختی دوره
                    </th>
                    <th className="py-3.5 px-3 w-36 text-center border-l border-stone-200/60 dark:border-slate-700/60">
                      گردش‌کار
                    </th>
                    <th className="py-3.5 px-4 w-64 text-center">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200/70 dark:divide-slate-800">
                  {filteredProjectStatements.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-16 text-center">
                        <div className="flex flex-col items-center justify-center gap-3 text-stone-400 dark:text-slate-500">
                          <FileCheck size={38} className="opacity-30" />
                          <p className="text-sm font-black text-stone-500 dark:text-slate-300">
                            {projectStatements.length === 0
                              ? 'هنوز هیچ صورت‌وضعیتی برای این پروژه ثبت نشده است'
                              : 'هیچ صورت‌وضعیتی با فیلترهای انتخابی یافت نشد'}
                          </p>
                          <p className="text-[11px] font-medium text-stone-400 dark:text-slate-500">
                            {projectStatements.length === 0
                              ? 'برای صدور اولین صورت‌وضعیت کارکرد، روی دکمه «ثبت مورد جدید» کلیک کنید.'
                              : 'فیلترهای جستجو یا وضعیت را تغییر دهید تا موارد نمایش داده شوند.'}
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredProjectStatements.map((row, idx) => {
                      const bd = getCbsStmtFinancialBreakdown(row, true);
                      const isExpanded = expandedStatementId === row.id;
                      const isUnread = unreadRecordIds.has(String(row.id));
                      const isRecordDedEnabled = row.applyStatutoryDeductions !== false;
                      const canToggleRowFinFlags = canToggleFinancialFlags(row);
                      const stmtTypeLabel =
                        row.statementType === 'FINAL'
                          ? 'قطعی'
                          : row.statementType === 'PRE_FINAL'
                            ? 'ماقبل قطعی'
                            : 'موقت کارکرد';
                      const cumPct = historyStats.totalContract > 0
                        ? (bd.effectiveCumulativeGross / historyStats.totalContract) * 100
                        : 0;
                      const maxCeilingPct = isLumpSumContract ? lumpSumMaxVariationPct : 100;

                      return (
                        <React.Fragment key={row.id}>
                          <tr
                            id={`record-${row.id}`}
                            onClick={() => handleStatementRowClick(row.id)}
                            className={`transition-colors group cursor-pointer ${
                              highlightedRecordId === row.id
                                ? 'bg-yellow-100/80 dark:bg-yellow-950/40 ring-2 ring-amber-400'
                                : isUnread
                                  ? 'bg-amber-50/70 dark:bg-amber-950/25 hover:bg-amber-100/60 dark:hover:bg-amber-950/35'
                                  : isExpanded
                                    ? 'bg-amber-50/30 dark:bg-slate-800/70'
                                    : idx % 2 === 0
                                      ? 'bg-white dark:bg-slate-900 hover:bg-stone-50/80 dark:hover:bg-slate-800/40'
                                      : 'bg-[#faf8f4]/50 dark:bg-slate-900/60 hover:bg-stone-50/80 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            {/* 1. Index & Drawer Expand Button */}
                            <td className="py-3.5 px-2 text-center border-l border-stone-100 dark:border-slate-800 font-mono text-stone-500 dark:text-slate-400 font-bold tabular-nums">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedStatementId(isExpanded ? null : row.id);
                                  }}
                                  className={`p-1 rounded-lg transition-all cursor-pointer ${
                                    isExpanded
                                      ? 'bg-amber-500 text-stone-950'
                                      : 'hover:bg-stone-200/70 dark:hover:bg-slate-700 text-stone-500 dark:text-slate-400'
                                  }`}
                                  title="مشاهده برگ روکش مالی، کسورات قانونی و خلاصه سرفصل‌ها"
                                >
                                  {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                </button>
                                <span>{(idx + 1).toLocaleString('fa-IR')}</span>
                              </div>
                            </td>

                            {/* 2. Number, Type & Period Range */}
                            <td className="py-3.5 px-3 text-center border-l border-stone-100 dark:border-slate-800">
                              <div className="flex flex-col items-center gap-1">
                                <div className="flex items-center gap-1.5 flex-wrap justify-center">
                                  <span className="px-2.5 py-0.5 rounded-lg bg-stone-900 dark:bg-slate-800 text-[#ffc745] font-mono font-black text-xs tabular-nums">
                                    شماره {row.number}
                                  </span>
                                  <span className={`text-[10px] font-black ${
                                    row.statementType === 'FINAL'
                                      ? 'text-rose-700 dark:text-rose-400'
                                      : row.statementType === 'PRE_FINAL'
                                        ? 'text-purple-700 dark:text-purple-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                  }`}>
                                    {stmtTypeLabel}
                                  </span>
                                </div>
                                <span className="text-[10px] font-mono font-bold text-stone-500 dark:text-slate-400 tabular-nums">
                                  {row.startDate || row.date || '---'} الی {row.endDate || row.date || '---'}
                                </span>
                                {isUnread && (
                                  <span className="text-[9px] font-black text-amber-700 dark:text-amber-400">
                                    پیام / ارجاع جدید
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* 3. Description, Active Leaf Items & Chapter Count (Zero-Pill Clean Text) */}
                            <td className="py-3.5 px-4 border-l border-stone-100 dark:border-slate-800">
                              <div className="space-y-1">
                                <div className="font-bold text-stone-800 dark:text-slate-100 text-xs leading-relaxed">
                                  {row.description || `صورت‌وضعیت ساختار شکست شماره ${row.number}`}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
                                  <span>
                                    {bd.activeLeafItems.length.toLocaleString('fa-IR')}{' '}
                                    {isLumpSumContract ? 'مرحله فعال' : isCostPlusContract ? 'بسته هزینه فعال' : 'ردیف فعال'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {bd.rootChapters.filter(c => c.periodAmount > 0).length.toLocaleString('fa-IR')} سرفصل اصلی
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-700 dark:text-amber-400 font-mono">
                                    پیشرفت دوره: {bd.periodProgressPct.toFixed(2)}٪
                                  </span>
                                  {isCostPlusContract && bd.deductions.managementFeeAmount > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-indigo-600 dark:text-indigo-400">
                                        حق‌الزحمه: {bd.deductions.managementFeeAmount.toLocaleString('fa-IR')}+
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </td>

                            {/* 4. Previous Cumulative */}
                            <td className="py-3.5 px-3 text-center border-l border-stone-100 dark:border-slate-800 font-mono tabular-nums">
                              <span className="font-bold text-stone-500 dark:text-slate-400 text-xs">
                                {bd.effectivePrevGross.toLocaleString('fa-IR')}
                              </span>
                            </td>

                            {/* 5. Current Period Gross (plus multi-party comparison sub-line if different) */}
                            <td className="py-3.5 px-3 text-center border-l border-stone-100 dark:border-slate-800 bg-amber-50/20 dark:bg-amber-950/10 font-mono tabular-nums">
                              <div className="flex flex-col items-center">
                                <span className="font-black text-stone-900 dark:text-white text-xs">
                                  {bd.effectivePeriodGross.toLocaleString('fa-IR')}
                                </span>
                                {isCostPlusContract && bd.deductions.managementFeeAmount > 0 && (
                                  <span className="text-[9px] font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                                    اصل: {bd.periodGross.toLocaleString('fa-IR')} + حق‌الزحمه
                                  </span>
                                )}
                                {(bd.contractorPeriodGross !== bd.periodGross || bd.consultantPeriodGross !== bd.periodGross) && (
                                  <span className="text-[9px] font-bold text-stone-400 dark:text-slate-500 mt-0.5">
                                    ادعای پیمانکار: {bd.contractorPeriodGross.toLocaleString('fa-IR')}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* 6. Cumulative Gross & Progress % */}
                            <td className="py-3.5 px-3 text-center border-l border-stone-100 dark:border-slate-800 font-mono tabular-nums">
                              <div className="flex flex-col items-center gap-0.5">
                                <span className="font-black text-stone-800 dark:text-slate-100 text-xs">
                                  {bd.effectiveCumulativeGross.toLocaleString('fa-IR')}
                                </span>
                                {historyStats.totalContract > 0 && (
                                  <span
                                    className={`text-[10px] font-black ${
                                      cumPct > maxCeilingPct
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-stone-500 dark:text-slate-400'
                                    }`}
                                  >
                                    {cumPct.toFixed(1)}٪ از پیمان
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* 7. Statutory Deductions & Period Net Payable (with quick per-row toggle) */}
                            <td
                              className="py-3.5 px-3 text-center border-l border-stone-100 dark:border-slate-800 bg-emerald-50/15 dark:bg-emerald-950/10 font-mono tabular-nums"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex flex-col items-center gap-1">
                                <span className="font-black text-emerald-700 dark:text-emerald-400 text-sm">
                                  {bd.deductions.netPayable.toLocaleString('fa-IR')}
                                </span>
                                <div className="flex items-center justify-center flex-wrap gap-1 text-[9px] font-sans font-bold">
                                  {bd.applyDed ? (
                                    <span className="text-rose-600 dark:text-rose-400 font-mono tabular-nums">
                                      کسور ({bd.deductions.totalDedPct}٪): {bd.deductions.totalDeductions.toLocaleString('fa-IR')}-
                                    </span>
                                  ) : (
                                    <span className="text-amber-700 dark:text-amber-400 font-bold">
                                      بدون کسر کسورات قانونی
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    disabled={!canToggleRowFinFlags}
                                    onClick={() => handleToggleStmtDeductions(row.id)}
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-black transition-all border inline-flex items-center gap-0.5 ${
                                      !canToggleRowFinFlags
                                        ? 'bg-stone-100 dark:bg-slate-800/60 text-stone-400 dark:text-slate-500 border-stone-200 dark:border-slate-700 cursor-not-allowed opacity-75'
                                        : isRecordDedEnabled
                                          ? 'bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 border-stone-200 dark:border-slate-700 hover:bg-rose-50 hover:text-rose-700 dark:hover:text-rose-400 cursor-pointer'
                                          : 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700 cursor-pointer'
                                    }`}
                                    title={
                                      canToggleRowFinFlags
                                        ? 'تغییر وضعیت اعمال یا عدم اعمال کسورات قانونی برای این صورت‌وضعیت'
                                        : 'وضعیت کسورات قانونی پس از ارسال یا تصویب نهایی قفل است'
                                    }
                                  >
                                    {!canToggleRowFinFlags && <Lock size={9} />}
                                    <span>{isRecordDedEnabled ? 'حذف کسور' : 'اعمال کسور'}</span>
                                  </button>
                                </div>
                              </div>
                            </td>

                            {/* 8. Workflow Status */}
                            <td className="py-3.5 px-3 text-center border-l border-stone-100 dark:border-slate-800 align-middle">
                              <div className="flex flex-col items-center gap-1">
                                <WorkflowProgressStage
                                  status={WorkflowService.getStatus(row as any)}
                                  isFinalFrozen={row.isFinalFrozen}
                                />
                                <WorkflowCustodyBadge
                                  item={row as any}
                                  currentUser={currentUser}
                                  showOnlyWhenLockedOrAssigned
                                  compact
                                />
                              </div>
                            </td>

                            {/* 9. Actions */}
                            <td
                              className="py-3.5 px-3 text-center align-middle"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex flex-col items-center justify-center gap-1.5">
                                <div className="flex flex-wrap items-center justify-center gap-1.5">
                                  <WorkflowActionToolbar
                                    item={row as any}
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
                                    onClick={() => {
                                      if (activeStatementId === 'TEMP_DRAFT') {
                                        setConfirmModal({
                                          isOpen: true,
                                          title: 'ترک صورت‌وضعیت ذخیره‌نشده',
                                          message: 'تغییرات صورت‌وضعیت جدید ذخیره نشده است. آیا مایل به ترک و لغو آن هستید؟',
                                          confirmLabel: 'بله، ترک شود',
                                          isDanger: true,
                                          onConfirm: () => {
                                            setDraftNewStatement(null);
                                            setActiveStatementId(row.id);
                                            setActiveTab('details');
                                            setConfirmModal(prev => ({ ...prev, isOpen: false }));
                                          }
                                        });
                                        return;
                                      }
                                      setActiveStatementId(row.id);
                                      setActiveTab('details');
                                    }}
                                    className="px-2.5 py-1.5 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-500 hover:text-stone-950 border border-amber-200 dark:border-amber-800 rounded-xl text-[10px] font-black transition-all flex items-center gap-1 cursor-pointer"
                                    title="ورود به کاربرگ ثبت و بررسی کارکرد ردیف‌های این دوره"
                                  >
                                    <FileText size={13} />
                                    <span>ریز دوره</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleOpenReportModal(row, 'COVER_SHEET')}
                                    className="px-2.5 py-1.5 bg-stone-900 dark:bg-slate-800 text-white hover:bg-stone-800 dark:hover:bg-slate-700 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1 shadow-2xs cursor-pointer"
                                    title="پیش‌نمایش و چاپ گزارش رسمی روکش مالی و امضاهای سه‌جانبه"
                                  >
                                    <Printer size={13} />
                                    <span>چاپ رسمی</span>
                                  </button>
                                </div>

                                <div className="flex items-center justify-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleExportCbsExcel(row)}
                                    className="p-1.5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg transition-all cursor-pointer"
                                    title="خروجی اکسل ریز محاسبات دوره"
                                  >
                                    <FileSpreadsheet size={14} />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setHistoryItem(row);
                                      setHistoryModalOpen(true);
                                    }}
                                    className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-800 rounded-lg transition-all cursor-pointer"
                                    title="تاریخچه گردش‌کار"
                                  >
                                    <ScrollText size={14} />
                                  </button>

                                  {(() => {
                                    const isDraft = WorkflowService.getStatus(row as any) === WorkflowStatus.DRAFT;
                                    const canCopy = (isDraft || row.isFinalFrozen) && canCreateStatement;
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => { if (canCopy) handleDuplicateCbsStatement(row); }}
                                        disabled={!canCopy}
                                        className={`p-1.5 rounded-lg transition-all ${
                                          canCopy
                                            ? 'text-stone-400 hover:text-stone-900 dark:hover:text-white hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer'
                                            : 'text-stone-200 dark:text-slate-700 cursor-not-allowed'
                                        }`}
                                        title="ایجاد دوره جدید بر پایه تجمعی تا این دوره"
                                      >
                                        <Copy size={14} />
                                      </button>
                                    );
                                  })()}

                                  {(() => {
                                    const canEditRow =
                                      currentUser?.role === 'SYSTEM_ADMIN' ||
                                      (currentUser ? WorkflowService.canEdit(row as any, currentUser) : false);
                                    const canDeleteRow =
                                      currentUser?.role === 'SYSTEM_ADMIN' ||
                                      (currentUser ? WorkflowService.canDelete(row as any, currentUser) : false);
                                    return (
                                      <>
                                        {canEditRow && (
                                          <button
                                            type="button"
                                            onClick={() => openEditModal(row)}
                                            className="p-1.5 text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-800 rounded-lg transition-all cursor-pointer"
                                            title="ویرایش مشخصات صورت‌وضعیت"
                                          >
                                            <Edit3 size={14} />
                                          </button>
                                        )}

                                        {canDeleteRow && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setDeleteId(row.id);
                                              setIsDeleteModalOpen(true);
                                            }}
                                            className="p-1.5 text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-all cursor-pointer"
                                            title="حذف صورت‌وضعیت"
                                          >
                                            <Trash2 size={14} />
                                          </button>
                                        )}
                                      </>
                                    );
                                  })()}
                                </div>
                              </div>
                            </td>
                          </tr>

                          {/* Expandable Financial Cover Sheet, Statutory Deductions & Root Chapters Drawer */}
                          {isExpanded && (
                            <tr className="bg-[#faf8f4] dark:bg-slate-950/60 border-b border-stone-200 dark:border-slate-800">
                              <td colSpan={9} className="p-5">
                                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-stone-200 dark:border-slate-800 shadow-xs space-y-5 text-right" dir="rtl">
                                  {/* Drawer Top Header + Statutory/VAT Quick Toggles */}
                                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-stone-100 dark:border-slate-800">
                                    <div className="flex items-center gap-2.5">
                                      <div className="w-9 h-9 rounded-xl bg-stone-900 dark:bg-slate-800 text-[#ffc745] flex items-center justify-center shrink-0">
                                        <Calculator size={18} />
                                      </div>
                                      <div>
                                        <h5 className="text-xs font-black text-stone-900 dark:text-white">
                                          شناسنامه مالی، کسورات قانونی و خلاصه سرفصل‌های صورت‌وضعیت شماره {row.number} ({stmtTypeLabel})
                                        </h5>
                                        <p className="text-[10px] font-bold text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                          بازه کارکرد: {row.startDate || row.date || '---'} الی {row.endDate || row.date || '---'} · {bd.activeLeafItems.length.toLocaleString('fa-IR')} ردیف دارای کارکرد در دوره · پیشرفت دوره: {bd.periodProgressPct.toFixed(2)}٪
                                        </p>
                                      </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={!canToggleRowFinFlags}
                                        onClick={() => handleToggleStmtDeductions(row.id)}
                                        className={`px-3 py-1.5 rounded-xl text-[10px] font-black transition-all flex items-center gap-1.5 border ${
                                          !canToggleRowFinFlags
                                            ? 'bg-stone-100 dark:bg-slate-800/70 text-stone-400 dark:text-slate-500 border-stone-200 dark:border-slate-700 cursor-not-allowed'
                                            : isRecordDedEnabled
                                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 cursor-pointer'
                                              : 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-800 cursor-pointer'
                                        }`}
                                        title={canToggleRowFinFlags ? 'تغییر وضعیت کسورات قانونی' : 'پس از ارسال یا تصویب نهایی قفل است'}
                                      >
                                        {canToggleRowFinFlags ? <CheckSquare size={13} /> : <Lock size={12} />}
                                        <span>
                                          وضعیت کسورات قانونی: {isRecordDedEnabled ? 'فعال (محاسبه می‌شود)' : 'غیرفعال (ناخالص)'}
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        disabled={!canToggleRowFinFlags}
                                        onClick={() => handleToggleStmtVat(row.id)}
                                        className={`px-3 py-1.5 rounded-xl text-[10px] font-black transition-all border inline-flex items-center gap-1.5 ${
                                          !canToggleRowFinFlags
                                            ? 'bg-stone-100 dark:bg-slate-800/70 text-stone-400 dark:text-slate-500 border-stone-200 dark:border-slate-700 cursor-not-allowed'
                                            : row.applyVat !== false
                                              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800 cursor-pointer'
                                              : 'bg-stone-100 dark:bg-slate-800 text-stone-500 dark:text-slate-400 border-stone-200 dark:border-slate-700 cursor-pointer'
                                        }`}
                                        title={canToggleRowFinFlags ? 'تغییر وضعیت مالیات ارزش افزوده' : 'پس از ارسال یا تصویب نهایی قفل است'}
                                      >
                                        {!canToggleRowFinFlags && <Lock size={12} />}
                                        <span>
                                          مالیات ارزش افزوده (VAT): {row.applyVat !== false ? `لحاظ شده (${bd.deductions.vatPct}٪+)` : 'لحاظ نشده (۰٪)'}
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveStatementId(row.id);
                                          setActiveTab('details');
                                        }}
                                        className="px-3 py-1.5 rounded-xl text-[10px] font-black bg-stone-900 dark:bg-slate-800 text-[#ffc745] hover:bg-stone-800 transition-all flex items-center gap-1 cursor-pointer"
                                      >
                                        <span>باز کردن کاربرگ دوره</span>
                                        <ChevronLeft size={13} />
                                      </button>
                                    </div>
                                  </div>

                                  {/* 7-Cell Horizontal Financial Cover Strip */}
                                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-center tabular-nums">
                                    <div className="p-3 rounded-2xl bg-stone-50 dark:bg-slate-800/70 border border-stone-200/80 dark:border-slate-700">
                                      <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400">
                                        {isCostPlusContract ? 'ناخالص دوره (با حق‌الزحمه)' : 'ناخالص این دوره'}
                                      </div>
                                      <div className="text-xs font-black font-mono text-stone-900 dark:text-white mt-1">
                                        {bd.effectivePeriodGross.toLocaleString('fa-IR')}
                                      </div>
                                      {isCostPlusContract && bd.deductions.managementFeeAmount > 0 && (
                                        <div className="text-[9px] font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                                          شامل +{bd.deductions.managementFeeAmount.toLocaleString('fa-IR')} حق‌الزحمه
                                        </div>
                                      )}
                                    </div>

                                    <div className="p-3 rounded-2xl bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/60">
                                      <div className="text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                        سپرده بیمه ({bd.deductions.insurancePct}٪)
                                      </div>
                                      <div className="text-xs font-black font-mono text-rose-700 dark:text-rose-300 mt-1">
                                        {bd.deductions.insuranceAmount.toLocaleString('fa-IR')}-
                                      </div>
                                    </div>

                                    <div className="p-3 rounded-2xl bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/60">
                                      <div className="text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                        حسن انجام کار ({bd.deductions.retentionPct}٪)
                                      </div>
                                      <div className="text-xs font-black font-mono text-rose-700 dark:text-rose-300 mt-1">
                                        {bd.deductions.retentionAmount.toLocaleString('fa-IR')}-
                                      </div>
                                    </div>

                                    <div className="p-3 rounded-2xl bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/60">
                                      <div className="text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                        مالیات تکلیفی ({bd.deductions.taxPct}٪)
                                      </div>
                                      <div className="text-xs font-black font-mono text-rose-700 dark:text-rose-300 mt-1">
                                        {bd.deductions.taxAmount.toLocaleString('fa-IR')}-
                                      </div>
                                    </div>

                                    <div className="p-3 rounded-2xl bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/60">
                                      <div className="text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                        استهلاک پیش‌پرداخت ({bd.deductions.advanceDedPct}٪)
                                      </div>
                                      <div className="text-xs font-black font-mono text-rose-700 dark:text-rose-300 mt-1">
                                        {bd.deductions.advanceDedAmount.toLocaleString('fa-IR')}-
                                      </div>
                                    </div>

                                    <div className="p-3 rounded-2xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/60">
                                      <div className="text-[10px] font-bold text-blue-700 dark:text-blue-300">
                                        ارزش افزوده ({bd.deductions.vatPct}٪+)
                                      </div>
                                      <div className="text-xs font-black font-mono text-blue-700 dark:text-blue-300 mt-1">
                                        {bd.deductions.vatAmount.toLocaleString('fa-IR')}+
                                      </div>
                                    </div>

                                    <div className="p-3 rounded-2xl bg-emerald-600 text-white shadow-xs">
                                      <div className="text-[10px] font-bold text-emerald-100">
                                        خالص قابل پرداخت دوره
                                      </div>
                                      <div className="text-sm font-black font-mono mt-1">
                                        {bd.deductions.netPayable.toLocaleString('fa-IR')}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Two-Column Breakdown: Root Chapters Summary & Active Period Items */}
                                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                    {/* Root Chapters Summary */}
                                    <div className="border border-stone-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                                      <div className="bg-stone-100 dark:bg-slate-800 px-4 py-2.5 text-[11px] font-black text-stone-700 dark:text-slate-200 flex items-center justify-between">
                                        <span>خلاصه مالی به تفکیک سرفصل‌های اصلی ساختار شکست</span>
                                        <span className="text-[10px] font-mono text-stone-500 dark:text-slate-400 tabular-nums">
                                          {bd.rootChapters.length.toLocaleString('fa-IR')} سرفصل
                                        </span>
                                      </div>
                                      {bd.rootChapters.length === 0 ? (
                                        <div className="p-6 text-center text-[11px] text-stone-400 font-bold">
                                          ساختار شکست برای این پروژه تعریف نشده است.
                                        </div>
                                      ) : (
                                        <div className="overflow-x-auto">
                                          <table className="w-full text-[11px] text-right">
                                            <thead className="bg-stone-50 dark:bg-slate-800/60 text-stone-500 dark:text-slate-400 font-bold border-b border-stone-200 dark:border-slate-700">
                                              <tr>
                                                <th className="py-2 px-3">کد و سرفصل</th>
                                                <th className="py-2 px-2 text-center">وزن٪</th>
                                                <th className="py-2 px-3 text-center">کارکرد این دوره</th>
                                                <th className="py-2 px-3 text-center">کارکرد تجمعی</th>
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-mono tabular-nums">
                                              {bd.rootChapters.map((ch) => (
                                                <tr key={ch.id} className="hover:bg-stone-50 dark:hover:bg-slate-800/40">
                                                  <td className="py-2 px-3 font-sans font-bold text-stone-800 dark:text-slate-200">
                                                    <span className="font-mono text-[10px] text-amber-700 dark:text-amber-400 ml-1.5">{ch.code}</span>
                                                    {ch.title}
                                                  </td>
                                                  <td className="py-2 px-2 text-center text-stone-500 dark:text-slate-400">
                                                    {ch.weightPercent.toFixed(1)}٪
                                                  </td>
                                                  <td className="py-2 px-3 text-center font-bold text-amber-700 dark:text-amber-400">
                                                    {ch.periodAmount.toLocaleString('fa-IR')}
                                                    <span className="block text-[9px] text-stone-400">{ch.periodPct.toFixed(1)}٪</span>
                                                  </td>
                                                  <td className="py-2 px-3 text-center font-black text-stone-900 dark:text-white">
                                                    {ch.cumulativeAmount.toLocaleString('fa-IR')}
                                                    <span className="block text-[9px] text-emerald-600 dark:text-emerald-400">{ch.cumulativePct.toFixed(1)}٪</span>
                                                  </td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      )}
                                    </div>

                                    {/* Active Leaf Items in This Period */}
                                    <div className="border border-stone-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
                                      <div className="bg-stone-100 dark:bg-slate-800 px-4 py-2.5 text-[11px] font-black text-stone-700 dark:text-slate-200 flex items-center justify-between">
                                        <span>
                                          {isLumpSumContract
                                            ? 'مراحل پرداخت کارکرددار در این دوره'
                                            : isCostPlusContract
                                              ? 'بسته‌های هزینه و اسناد مثبته ثبت‌شده در دوره'
                                              : 'ردیف‌های اجرایی دارای کارکرد در این دوره'}
                                        </span>
                                        <span className="text-[10px] font-mono text-stone-500 dark:text-slate-400 tabular-nums">
                                          {bd.activeLeafItems.length.toLocaleString('fa-IR')} ردیف
                                        </span>
                                      </div>
                                      {bd.activeLeafItems.length === 0 ? (
                                        <div className="p-6 text-center text-[11px] text-stone-400 font-bold my-auto">
                                          هنوز کارکردی در این دوره ثبت نشده است. از دکمه «باز کردن کاربرگ دوره» مقادیر را ثبت کنید.
                                        </div>
                                      ) : (
                                        <div className="overflow-x-auto max-h-64 overflow-y-auto">
                                          <table className="w-full text-[11px] text-right">
                                            <thead className="bg-stone-50 dark:bg-slate-800/60 text-stone-500 dark:text-slate-400 font-bold border-b border-stone-200 dark:border-slate-700 sticky top-0">
                                              <tr>
                                                <th className="py-2 px-3">کد و شرح ردیف</th>
                                                <th className="py-2 px-2 text-center">٪ دوره</th>
                                                <th className="py-2 px-2 text-center">٪ تجمعی</th>
                                                <th className="py-2 px-3 text-center">مبلغ دوره</th>
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-mono tabular-nums">
                                              {bd.activeLeafItems.map((it) => (
                                                <tr key={it.id} className="hover:bg-stone-50 dark:hover:bg-slate-800/40">
                                                  <td className="py-2 px-3 font-sans">
                                                    <div className="font-bold text-stone-800 dark:text-slate-200">
                                                      <span className="font-mono text-[10px] text-stone-500 dark:text-slate-400 ml-1.5">{it.code}</span>
                                                      {it.title}
                                                    </div>
                                                    {(it.invoiceReference || it.milestoneNote) && (
                                                      <div className="text-[9px] text-stone-500 dark:text-slate-400 mt-0.5">
                                                        {it.invoiceReference ? `سند: ${it.invoiceReference}` : ''}
                                                        {it.invoiceReference && it.milestoneNote ? ' · ' : ''}
                                                        {it.milestoneNote || ''}
                                                      </div>
                                                    )}
                                                  </td>
                                                  <td className="py-2 px-2 text-center font-bold text-amber-700 dark:text-amber-400">
                                                    {it.periodPercent.toFixed(1)}٪
                                                  </td>
                                                  <td className="py-2 px-2 text-center font-bold text-emerald-700 dark:text-emerald-400">
                                                    {it.cumulativePercent.toFixed(1)}٪
                                                  </td>
                                                  <td className="py-2 px-3 text-center font-black text-stone-900 dark:text-white">
                                                    {it.periodAmount.toLocaleString('fa-IR')}
                                                  </td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-5 animate-fadeIn">
          {activeStatement ? (
            (() => {
              const activeBd = getCbsStmtFinancialBreakdown(activeStatement, true);
              const consVsContTotalDiff = stats.consultantTotal - stats.contractorTotal;
              const empVsConsTotalDiff = stats.employerTotal - stats.consultantTotal;
              const finalVsContTotalDiff = stats.currentTotal - stats.contractorTotal;
              const userOrgType = currentUser ? SystemAdminService.getOrganization(currentUser.orgId)?.type : undefined;

              const switchDetailsSubTab = (tab: 'entry' | 'comparison' | 'settlement') => {
                setDetailsSubTab(tab);
                setShowComparisonMode(tab === 'comparison');
              };

              return (
                <div className="space-y-5">
                  {/* Period Workspace Header & Action Bar */}
                  <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-xs flex flex-col xl:flex-row gap-4 justify-between items-start xl:items-center">
                    <div className="flex items-start sm:items-center gap-3">
                      <button
                        type="button"
                        onClick={() => runWithUnsavedGuard(() => setActiveTab('history'))}
                        className="px-3 py-2 rounded-xl bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 hover:bg-stone-200 dark:hover:bg-slate-700 text-xs font-black transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <ArrowLeftCircle size={15} />
                        بازگشت
                      </button>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-lg bg-stone-900 dark:bg-slate-800 text-[#ffc745] font-mono font-black text-xs tabular-nums">
                            شماره {activeStatement.number}
                          </span>
                          <h3 className="text-sm sm:text-base font-black text-stone-900 dark:text-white">
                            {activeStatement.description || `صورت‌وضعیت ${getStatementTypeLabel(activeStatement.statementType)}`}
                          </h3>
                          <span
                            className={`text-[11px] font-black ${
                              activeStatement.isFinalFrozen
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : activeStatement.status === 'REJECTED'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            ·{' '}
                            {activeStatement.isFinalFrozen
                              ? 'تایید نهایی و قطعی'
                              : WorkflowService.getStatusLabel(activeStatement.status as any)}
                          </span>
                        </div>
                        <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                          نوع: {getStatementTypeLabel(activeStatement.statementType)} · بازه:{' '}
                          {activeStatement.startDate || activeStatement.date || '---'} الی{' '}
                          {activeStatement.endDate || activeStatement.date || '---'}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeStatementId !== 'TEMP_DRAFT' && currentUser && (
                        <div className="flex flex-wrap items-center gap-2 pl-2 border-l border-stone-200 dark:border-slate-700">
                          <WorkflowCustodyBadge
                            item={activeStatement as any}
                            currentUser={currentUser}
                            userOrgType={userOrgType}
                            showOnlyWhenLockedOrAssigned
                            compact
                          />
                          <WorkflowActionToolbar
                            item={activeStatement as any}
                            currentUser={currentUser}
                            userOrgType={userOrgType}
                            onAction={(targetItem, action) => openWorkflowModal(targetItem, action)}
                          />
                        </div>
                      )}

                      {(activeStatement.selectedMinuteIds?.length || 0) > 0 && (
                        <span
                          title="این صورت‌وضعیت به صورت‌جلسات مصوب کارفرما متصل است"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[10px] font-black bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap shrink-0"
                        >
                          <FileCheck size={13} />
                          متصل به {(activeStatement.selectedMinuteIds?.length || 0).toLocaleString('fa-IR')} صورت‌جلسه مصوب
                        </span>
                      )}

                      {isEditable && (
                        <>
                          <button
                            type="button"
                            onClick={handleImportFromApprovedCbsMinutes}
                            disabled={approvedCbsMinutesCount === 0}
                            title={
                              approvedCbsMinutesCount > 0
                                ? `فراخوانی کارکرد تاییدشده از ${approvedCbsMinutesCount} صورت‌جلسه مصوب کارفرما (${unbilledApprovedCbsMinutesCount} مورد جدید در انتظار درج در صورت‌وضعیت)`
                                : 'هیچ صورت‌جلسه مصوب کارفرما برای این پروژه ثبت نشده است'
                            }
                            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-black transition-all border whitespace-nowrap shrink-0 ${
                              approvedCbsMinutesCount > 0
                                ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 cursor-pointer'
                                : 'bg-stone-100 dark:bg-slate-800 text-stone-400 dark:text-slate-500 border-stone-200 dark:border-slate-700 cursor-not-allowed opacity-60'
                            }`}
                          >
                            <FileCheck size={13} />
                            فراخوانی از صورت‌جلسات مصوب
                            {approvedCbsMinutesCount > 0 && (
                              <span className={`px-1.5 py-0.5 rounded-md text-white text-[10px] font-mono ${unbilledApprovedCbsMinutesCount > 0 ? 'bg-indigo-600' : 'bg-stone-500'}`}>
                                {unbilledApprovedCbsMinutesCount > 0
                                  ? `${unbilledApprovedCbsMinutesCount.toLocaleString('fa-IR')} جدید`
                                  : approvedCbsMinutesCount.toLocaleString('fa-IR')}
                              </span>
                            )}
                          </button>
                          {isCostPlusContract && (
                            <button
                              type="button"
                              onClick={handleImportFromApprovedCostPlusMrs}
                              disabled={(costPlusUnbilledMrsSummary?.eligibleCount || 0) === 0}
                              title={
                                (costPlusUnbilledMrsSummary?.eligibleCount || 0) > 0
                                  ? `فراخوانی خودکار ${costPlusUnbilledMrsSummary?.eligibleCount} فاکتور مصالح تاییدشده (MRS) به مبلغ ${Math.round(costPlusUnbilledMrsSummary?.totalDirectCost || 0).toLocaleString('fa-IR')} ${activeCurrency}`
                                  : 'هیچ رسید مصالح فاکتوردار تاییدشده و تسویه‌نشده‌ای برای فراخوانی وجود ندارد'
                              }
                              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-black transition-all border whitespace-nowrap shrink-0 ${
                                (costPlusUnbilledMrsSummary?.eligibleCount || 0) > 0
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 cursor-pointer'
                                  : 'bg-stone-100 dark:bg-slate-800 text-stone-400 dark:text-slate-500 border-stone-200 dark:border-slate-700 cursor-not-allowed opacity-60'
                              }`}
                            >
                              <Package size={13} />
                              فراخوانی فاکتور مصالح (MRS)
                              {(costPlusUnbilledMrsSummary?.eligibleCount || 0) > 0 && (
                                <span className="px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-mono">
                                  {(costPlusUnbilledMrsSummary?.eligibleCount || 0).toLocaleString('fa-IR')} فاکتور
                                </span>
                              )}
                            </button>
                          )}
                          {isCostPlusContract && (activeStatement as any)?.duplicateInvoiceBlocked && (
                            <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-black bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border border-rose-300 dark:border-rose-800 whitespace-nowrap shrink-0">
                              <AlertTriangle size={13} className="text-rose-600 shrink-0" />
                              <span>
                                مسدودسازی سرور: فاکتور تکراری
                                {Array.isArray((activeStatement as any)?.duplicateInvoiceRefs) &&
                                (activeStatement as any).duplicateInvoiceRefs.length > 0
                                  ? ` (${(activeStatement as any).duplicateInvoiceRefs.join('، ')})`
                                  : ''}
                              </span>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (!isCbsRecipient) {
                                showToast(
                                  'شما کاربر گیرنده کارکردهای ارسالی از بخش اجرا نیستید یا کارکرد ارسالی در انتظار دریافت وجود ندارد.',
                                  'error'
                                );
                                return;
                              }
                              setIsImportDailyReportsModalOpen(true);
                            }}
                            disabled={!isCbsRecipient}
                            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-black transition-all border whitespace-nowrap shrink-0 ${
                              isCbsRecipient
                                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100 cursor-pointer'
                                : 'bg-stone-100 dark:bg-slate-800 text-stone-400 dark:text-slate-500 border-stone-200 dark:border-slate-700 cursor-not-allowed opacity-60'
                            }`}
                          >
                            <RefreshCw size={13} />
                            فراخوانی از اجرا
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsSaveConfirmModalOpen(true)}
                            className={`relative flex items-center gap-1.5 px-4 py-2 rounded-xl text-[11px] font-black transition-all shadow-xs cursor-pointer whitespace-nowrap shrink-0 ${
                              hasUnsavedChanges
                                ? 'bg-amber-500 text-stone-950 hover:bg-amber-400 ring-2 ring-amber-400/60'
                                : 'bg-amber-500 text-stone-950 hover:bg-amber-400'
                            }`}
                          >
                            <Save size={14} />
                            <span>{hasUnsavedChanges ? 'ذخیره تغییرات*' : 'ذخیره تغییرات'}</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => handleExportCbsExcel(activeStatement)}
                        className="flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 px-3 py-2 rounded-xl text-[11px] font-black hover:bg-emerald-600 hover:text-white transition-all border border-emerald-200 dark:border-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <FileSpreadsheet size={14} />
                        اکسل
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenReportModal(activeStatement)}
                        className="flex items-center gap-1.5 bg-stone-900 dark:bg-slate-800 text-white px-3 py-2 rounded-xl text-[11px] font-black hover:bg-stone-800 dark:hover:bg-slate-700 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Printer size={14} />
                        پیش‌نمایش رسمی
                      </button>

                      {(currentUser?.role === 'SYSTEM_ADMIN' || isEditable) && (
                        <button
                          type="button"
                          onClick={() => openEditModal(activeStatement)}
                          className="flex items-center gap-1.5 bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 px-3 py-2 rounded-xl text-[11px] font-black hover:bg-stone-50 dark:hover:bg-slate-700 transition-all border border-stone-200 dark:border-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Edit3 size={14} />
                          مشخصات
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Compact Contract Governance Strip */}
                  {isLumpSumContract ? (
                    <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-900/60 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[11px]">
                      <div className="flex items-center gap-2.5 text-indigo-950 dark:text-indigo-100 font-bold">
                        <CheckCircle2 size={16} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span>
                          <strong className="font-black">ضابطه سرجمع (بخشنامه ۱۰۰/۶۴۰۵):</strong> پرداخت بر اساس تحقق مراحل بدون ریزمتره با کنترل کیفیت (RFI/NCR)
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 font-bold tabular-nums">
                        <span className="text-indigo-800 dark:text-indigo-200">
                          مراحل تکمیل‌شده: <strong className="font-mono">{summaryStats.completedMilestonesCount} / {summaryStats.totalLeafCount}</strong>
                        </span>
                        <span className="text-indigo-800 dark:text-indigo-200">
                          سقف تغییرات: <strong className="font-mono">±{currentProject?.lumpSumTerms?.variationPlusMinusPercent ?? 25}٪ (سقف +{currentProject?.lumpSumTerms?.maxVariationCeilingPercent ?? 10}٪)</strong>
                        </span>
                        <span className={(activeClaimedQcSummary.claimedWithOpenNcr > 0 || activeClaimedQcSummary.totalPendingHoldPointsOnClaimed > 0) ? 'text-rose-700 dark:text-rose-400 font-black' : 'text-emerald-700 dark:text-emerald-400 font-black'}>
                          {activeClaimedQcSummary.claimedWithOpenNcr > 0
                            ? `هشدار QC: ${activeClaimedQcSummary.totalOpenNcrsOnClaimed} NCR باز${activeClaimedQcSummary.totalPendingHoldPointsOnClaimed > 0 ? ` • ${activeClaimedQcSummary.totalPendingHoldPointsOnClaimed} Hold Point` : ''}`
                            : activeClaimedQcSummary.totalPendingHoldPointsOnClaimed > 0
                              ? `هشدار QC: ${activeClaimedQcSummary.totalPendingHoldPointsOnClaimed} نقطه توقف (Hold Point) منتظر تایید`
                              : activeClaimedQcSummary.claimedReadyRfi > 0
                                ? `${activeClaimedQcSummary.claimedReadyRfi} مرحله دارای RFI تاییدشده`
                                : 'بدون عدم انطباق باز'}
                        </span>
                      </div>
                    </div>
                  ) : isCostPlusContract ? (
                    <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[11px]">
                      <div className="flex items-center gap-2.5 text-amber-950 dark:text-amber-100 font-bold">
                        <Coins size={16} className="text-amber-700 dark:text-amber-400 shrink-0" />
                        <span>
                          <strong className="font-black">ضابطه مدیریت پیمان (Cost-Plus):</strong> هزینه‌های مستقیم طبق اسناد مثبته/MRS + ضریب حق‌الزحمه مدیریت
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 font-bold tabular-nums">
                        <span className="text-amber-900 dark:text-amber-200">
                          نرخ پایه: <strong className="font-mono">+{summaryStats.deductions.managementFeePercent}٪</strong>
                        </span>
                        <span className="text-amber-900 dark:text-amber-200">
                          حق‌الزحمه دوره: <strong className="font-mono">+{summaryStats.deductions.managementFeeAmount.toLocaleString('fa-IR')} {activeCurrency}</strong>
                        </span>
                        {projectNonReimbursableReworkTotal > 0 && (
                          <span className="text-rose-700 dark:text-rose-400 font-black">
                            دوباره‌کاری غیرقابل استرداد QC: <strong className="font-mono">{projectNonReimbursableReworkTotal.toLocaleString('fa-IR')}</strong> ریال
                          </span>
                        )}
                        {costPlusCeilingMetrics.deductionsOnFeeOnly && (
                          <span className="text-sky-800 dark:text-sky-300 font-black">
                            مبنای کسور و ارزش افزوده: صرفاً حق‌الزحمه
                          </span>
                        )}
                        {costPlusCeilingMetrics.revolvingFund > 0 && (
                          <span className={costPlusCeilingMetrics.needsRevolvingReplenishment ? 'text-rose-700 dark:text-rose-400 font-black' : 'text-stone-700 dark:text-slate-300'}>
                            تنخواه گردان: <strong className="font-mono">{costPlusCeilingMetrics.revolvingFund.toLocaleString('fa-IR')}</strong>
                            {costPlusCeilingMetrics.needsRevolvingReplenishment
                              ? ` (نیاز به شارژ — ${costPlusCeilingMetrics.revolvingUsagePct.toFixed(0)}٪ مصرف)`
                              : costPlusCeilingMetrics.revolvingUsagePct > 0
                                ? ` (${costPlusCeilingMetrics.revolvingUsagePct.toFixed(0)}٪ مصرف)`
                                : ''}
                          </span>
                        )}
                        {costPlusCeilingMetrics.unbilledEligibleMrsCount > 0 && (
                          <span className="text-emerald-800 dark:text-emerald-300 font-black">
                            فاکتور مصالح آماده فراخوانی: <strong className="font-mono">{costPlusCeilingMetrics.unbilledEligibleMrsCount.toLocaleString('fa-IR')}</strong> فقره
                          </span>
                        )}
                        {costPlusCeilingMetrics.ceilingBudget > 0 && (
                          <span className={`font-black font-mono ${costPlusCeilingMetrics.isOverCeiling ? 'text-rose-700 dark:text-rose-400' : costPlusCeilingMetrics.isWarning90 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-400'}`}>
                            جذب سقف پیمان: {costPlusCeilingMetrics.consumedPct.toFixed(1)}٪
                          </span>
                        )}
                        {costPlusMissingVoucherCount > 0 && (
                          <span className="text-rose-700 dark:text-rose-400 font-black">
                            نقص مستندات: {costPlusMissingVoucherCount.toLocaleString('fa-IR')} ردیف بدون شماره سند مثبته
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="bg-stone-50 dark:bg-slate-900/80 border border-stone-200/80 dark:border-slate-800 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[11px]">
                      <div className="flex items-center gap-2.5 text-stone-800 dark:text-slate-200 font-bold">
                        <Layers size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>
                          <strong className="font-black">استاندارد ساختار شکست هزینه (CBS):</strong> کنترل درصد پیشرفت دوره‌ای، سقف ۱۰۰٪ بسته‌ها و تراز کسورات قانونی
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 font-bold tabular-nums text-stone-700 dark:text-slate-300">
                        <span>مبلغ کل پیمان: <strong className="font-mono">{Math.round(summaryStats.contractTotal).toLocaleString('fa-IR')} {activeCurrency}</strong></span>
                        <span>پیشرفت تجمعی تا پایان دوره: <strong className="font-mono text-emerald-700 dark:text-emerald-400">{summaryStats.cumulativeWeightedProgress.toFixed(2)}٪</strong></span>
                      </div>
                    </div>
                  )}

                  {/* 4-Card Period Financial Summary Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-stone-900 dark:bg-slate-950 rounded-3xl p-4 sm:p-5 text-white border border-stone-800 dark:border-slate-800 shadow-xs flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-black text-emerald-400">مصوب نهایی این دوره</span>
                        <div className="w-8 h-8 bg-emerald-500/20 rounded-xl flex items-center justify-center text-emerald-400">
                          <Calculator size={16} />
                        </div>
                      </div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-xl font-black font-mono tabular-nums text-emerald-400">
                          {summaryStats.deductions.effectivePeriodGross.toLocaleString('fa-IR')}
                        </span>
                        <span className="text-[10px] font-bold text-stone-400">{activeCurrency}</span>
                      </div>
                      <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-stone-800 text-[10px] text-stone-300 font-bold tabular-nums">
                        <span>پیشرفت وزنی دوره:</span>
                        <span className="font-mono font-black text-emerald-400">{stats.totalProgress.toFixed(2)}٪</span>
                      </div>
                    </div>

                    <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-5 border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-black text-blue-700 dark:text-blue-400">ادعایی پیمانکار</span>
                        <div className="w-8 h-8 bg-blue-50 dark:bg-blue-950/50 rounded-xl flex items-center justify-center text-blue-600 dark:text-blue-400">
                          <TrendingUp size={16} />
                        </div>
                      </div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-xl font-black font-mono tabular-nums text-stone-900 dark:text-white">
                          {stats.contractorTotal.toLocaleString('fa-IR')}
                        </span>
                        <span className="text-[10px] font-bold text-stone-400">{activeCurrency}</span>
                      </div>
                      <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-stone-100 dark:border-slate-800 text-[10px] text-stone-500 dark:text-slate-400 font-bold tabular-nums">
                        <span>پیشرفت وزنی ادعایی:</span>
                        <span className="font-mono font-black text-blue-700 dark:text-blue-400">{stats.contractorProgress.toFixed(2)}٪</span>
                      </div>
                    </div>

                    <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-5 border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-black text-amber-700 dark:text-amber-400">تایید / اصلاح مشاور</span>
                        <div className="w-8 h-8 bg-amber-50 dark:bg-amber-950/50 rounded-xl flex items-center justify-center text-amber-600 dark:text-amber-400">
                          <FileCheck size={16} />
                        </div>
                      </div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-xl font-black font-mono tabular-nums text-stone-900 dark:text-white">
                          {stats.consultantTotal.toLocaleString('fa-IR')}
                        </span>
                        <span className="text-[10px] font-bold text-stone-400">{activeCurrency}</span>
                      </div>
                      <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-stone-100 dark:border-slate-800 text-[10px] font-bold tabular-nums">
                        <span className="text-stone-500 dark:text-slate-400">اختلاف با پیمانکار:</span>
                        <span className={`font-mono font-black ${consVsContTotalDiff < 0 ? 'text-rose-600 dark:text-rose-400' : consVsContTotalDiff > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-stone-500 dark:text-slate-400'}`}>
                          {consVsContTotalDiff === 0 ? 'منطبق' : `${consVsContTotalDiff > 0 ? '+' : ''}${consVsContTotalDiff.toLocaleString('fa-IR')}`}
                        </span>
                      </div>
                    </div>

                    <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-5 border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-black text-purple-700 dark:text-purple-400">تصویب کارفرما و خالص</span>
                        <div className="w-8 h-8 bg-purple-50 dark:bg-purple-950/50 rounded-xl flex items-center justify-center text-purple-600 dark:text-purple-400">
                          <Building2 size={16} />
                        </div>
                      </div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-xl font-black font-mono tabular-nums text-stone-900 dark:text-white">
                          {stats.employerTotal.toLocaleString('fa-IR')}
                        </span>
                        <span className="text-[10px] font-bold text-stone-400">{activeCurrency}</span>
                      </div>
                      <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-stone-100 dark:border-slate-800 text-[10px] font-bold tabular-nums">
                        <span className="text-stone-500 dark:text-slate-400">خالص قابل پرداخت:</span>
                        <span className="font-mono font-black text-emerald-700 dark:text-emerald-400">
                          {summaryStats.deductions.netPayable.toLocaleString('fa-IR')}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 3-SubTab Workspace Switcher */}
                  <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
                    <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-stone-200/80 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/50 flex flex-col lg:flex-row gap-3 justify-between items-start lg:items-center">
                      <div className="flex flex-wrap bg-stone-200/70 dark:bg-slate-800 p-1 rounded-2xl gap-1">
                        <button
                          type="button"
                          onClick={() => switchDetailsSubTab('entry')}
                          className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                            detailsSubTab === 'entry'
                              ? 'bg-stone-900 dark:bg-slate-950 text-white shadow-2xs'
                              : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                          }`}
                        >
                          <PenTool size={14} />
                          ثبت پیشرفت و کارکرد دوره
                        </button>
                        <button
                          type="button"
                          onClick={() => switchDetailsSubTab('comparison')}
                          className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                            detailsSubTab === 'comparison'
                              ? 'bg-stone-900 dark:bg-slate-950 text-white shadow-2xs'
                              : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                          }`}
                        >
                          <Scale size={14} />
                          مقایسه سه‌جانبه پیمانکار / مشاور / کارفرما
                        </button>
                        <button
                          type="button"
                          onClick={() => switchDetailsSubTab('settlement')}
                          className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                            detailsSubTab === 'settlement'
                              ? 'bg-stone-900 dark:bg-slate-950 text-white shadow-2xs'
                              : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                          }`}
                        >
                          <DollarSign size={14} />
                          برگ روکش مالی و کسورات دوره
                        </button>
                      </div>

                      {detailsSubTab !== 'settlement' && (
                        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                          <div className="relative flex-1 sm:flex-none sm:w-48">
                            <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400" />
                            <input
                              placeholder="جستجوی کد یا شرح..."
                              value={searchTerm}
                              onChange={(e) => setSearchTerm(e.target.value)}
                              className="w-full bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl py-2 pr-8 pl-2.5 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500 transition-colors"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={expandAllNodes}
                            className="px-2.5 py-2 rounded-xl text-[11px] font-black bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            باز کردن همه
                          </button>
                          <button
                            type="button"
                            onClick={collapseAllNodes}
                            className="px-2.5 py-2 rounded-xl text-[11px] font-black bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            بستن همه
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowOnlyActiveNodes(!showOnlyActiveNodes)}
                            className={`px-3 py-2 rounded-xl text-[11px] font-black transition-all border whitespace-nowrap shrink-0 cursor-pointer ${
                              showOnlyActiveNodes
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-700'
                            }`}
                          >
                            فقط دارای کارکرد
                          </button>

                          {detailsSubTab === 'comparison' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setShowOnlyDiscrepantNodes(!showOnlyDiscrepantNodes)}
                                className={`px-3 py-2 rounded-xl text-[11px] font-black transition-all border whitespace-nowrap shrink-0 cursor-pointer ${
                                  showOnlyDiscrepantNodes
                                    ? 'bg-amber-500 text-stone-950 border-amber-500'
                                    : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-700'
                                }`}
                              >
                                فقط دارای اختلاف
                              </button>
                              {isEditable && (currentUser?.role === 'SYSTEM_ADMIN' || userOrgType === OrganizationType.CONSULTANT) && (
                                <button
                                  type="button"
                                  onClick={handleSyncAllContractorToConsultant}
                                  className="px-3 py-2 rounded-xl text-[11px] font-black bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <Copy size={13} />
                                  کپی پیمانکار به مشاور
                                </button>
                              )}
                              {isEditable && (currentUser?.role === 'SYSTEM_ADMIN' || userOrgType === OrganizationType.EMPLOYER) && (
                                <button
                                  type="button"
                                  onClick={handleSyncAllConsultantToEmployer}
                                  className="px-3 py-2 rounded-xl text-[11px] font-black bg-purple-50 dark:bg-purple-950/50 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-800 hover:bg-purple-100 transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <Copy size={13} />
                                  کپی مشاور به کارفرما
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Sub-Tab 1 & 2: Entry Grid OR Tri-Party Comparison Grid */}
                    {detailsSubTab !== 'settlement' ? (
                      <>
                        {detailsSubTab === 'comparison' && (
                          <div className="px-5 py-3 bg-stone-50/80 dark:bg-slate-900/90 border-b border-stone-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-[11px] font-bold tabular-nums">
                            <span className="text-stone-600 dark:text-slate-300 font-black">
                              تراز اختلاف ممیزی سه‌جانبه دوره:
                            </span>
                            <div className="flex flex-wrap items-center gap-5">
                              <span>
                                تعدیل مشاور نسبت به پیمانکار:{' '}
                                <strong className={`font-mono ${consVsContTotalDiff < 0 ? 'text-rose-600 dark:text-rose-400' : consVsContTotalDiff > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-stone-700 dark:text-slate-300'}`}>
                                  {consVsContTotalDiff > 0 ? '+' : ''}{consVsContTotalDiff.toLocaleString('fa-IR')} {activeCurrency}
                                </strong>
                              </span>
                              <span>
                                تعدیل کارفرما نسبت به مشاور:{' '}
                                <strong className={`font-mono ${empVsConsTotalDiff < 0 ? 'text-rose-600 dark:text-rose-400' : empVsConsTotalDiff > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-stone-700 dark:text-slate-300'}`}>
                                  {empVsConsTotalDiff > 0 ? '+' : ''}{empVsConsTotalDiff.toLocaleString('fa-IR')} {activeCurrency}
                                </strong>
                              </span>
                              <span>
                                اختلاف کل مصوب با ادعای پیمانکار:{' '}
                                <strong className={`font-mono ${finalVsContTotalDiff < 0 ? 'text-rose-600 dark:text-rose-400' : finalVsContTotalDiff > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-stone-700 dark:text-slate-300'}`}>
                                  {finalVsContTotalDiff > 0 ? '+' : ''}{finalVsContTotalDiff.toLocaleString('fa-IR')} {activeCurrency}
                                </strong>
                              </span>
                            </div>
                          </div>
                        )}

                        <div className="overflow-x-auto">
                          <table className="w-full text-right border-collapse table-fixed min-w-[1220px]">
                            <thead>
                              <tr className="bg-stone-50 dark:bg-slate-950/80 border-b border-stone-200 dark:border-slate-800 sticky top-0 z-10 text-[10px] font-black text-stone-600 dark:text-slate-300">
                                <th className="p-3 w-[250px]">
                                  {isLumpSumContract
                                    ? 'کد و شرح مرحله پرداخت (Milestone)'
                                    : isCostPlusContract
                                      ? 'کد و شرح بسته هزینه‌ای (Cost Center)'
                                      : 'کد و شرح بسته کاری (CBS)'}
                                </th>
                                <th className="p-3 text-center w-32">
                                  {isLumpSumContract
                                    ? 'مبلغ مقطوع مرحله'
                                    : isCostPlusContract
                                      ? 'سقف بودجه هدف'
                                      : 'مبلغ مصوب ردیف (BAC)'}
                                </th>
                                <th className="p-3 text-center w-20">وزن ٪</th>
                                {!showComparisonMode && isLumpSumContract && (
                                  <th className="p-3 text-center w-64 bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-900 dark:text-indigo-200 border-x border-indigo-200/60 dark:border-indigo-900/40">
                                    شرط آزادسازی مرحله و کنترل QC
                                  </th>
                                )}
                                {!showComparisonMode && isCostPlusContract && (
                                  <th className="p-3 text-center w-60 bg-amber-50/60 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 border-x border-amber-200/60 dark:border-amber-900/40">
                                    اسناد مثبته دوره و ضریب حق‌الزحمه
                                  </th>
                                )}
                                <th className="p-3 text-center w-28">تجمعی قبل</th>

                                {showComparisonMode ? (
                                  <>
                                    <th className="p-3 text-center w-32 bg-blue-50/70 dark:bg-blue-950/30 text-blue-900 dark:text-blue-200 border-x border-blue-200/70 dark:border-blue-900/40">
                                      ادعای پیمانکار
                                    </th>
                                    <th className="p-3 text-center w-32 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 border-x border-amber-200/70 dark:border-amber-900/40">
                                      تایید مشاور
                                    </th>
                                    <th className="p-3 text-center w-32 bg-purple-50/70 dark:bg-purple-950/30 text-purple-900 dark:text-purple-200 border-x border-purple-200/70 dark:border-purple-900/40">
                                      تصویب کارفرما
                                    </th>
                                    <th className="p-3 text-center w-32 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 border-x border-emerald-200/70 dark:border-emerald-900/40">
                                      مصوب نهایی دوره
                                    </th>
                                  </>
                                ) : (
                                  <>
                                    <th className="p-3 text-center w-28 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 border-x border-emerald-200/60 dark:border-emerald-900/40">
                                      {isLumpSumContract ? '٪ تحقق مرحله' : isCostPlusContract ? '٪ جذب بودجه' : '٪ پیشرفت دوره'}
                                    </th>
                                    <th className="p-3 text-center w-28 bg-blue-50/60 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200 border-l border-blue-200/60 dark:border-blue-900/40">
                                      <span className="inline-flex items-center justify-center gap-1">
                                        <Lock size={10} />
                                        ٪ تجمعی کل
                                      </span>
                                    </th>
                                    <th className="p-3 text-center w-36 bg-emerald-50/30 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-200">
                                      {isLumpSumContract
                                        ? 'مبلغ آزادسازی مرحله'
                                        : isCostPlusContract
                                          ? 'هزینه مستقیم (اسناد مثبته)'
                                          : 'مبلغ کارکرد دوره'}
                                    </th>
                                    {isCostPlusContract && (
                                      <th className="p-3 text-center w-36 bg-amber-50/60 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 border-x border-amber-200/60 dark:border-amber-900/40">
                                        حق‌الزحمه و جمع ردیف
                                      </th>
                                    )}
                                  </>
                                )}

                                <th className="p-3 text-center w-32">ارزش تجمعی کل</th>
                                <th className="p-3 text-center w-28">مانده (ETC)</th>
                              </tr>
                            </thead>
                            <tbody>
                              {projectNodes.length > 0 ? (
                                renderTreeRows(null)
                              ) : (
                                <tr>
                                  <td colSpan={12} className="p-16 text-center">
                                    <div className="flex flex-col items-center justify-center text-stone-400 dark:text-slate-500 space-y-4">
                                      <AlertTriangle size={44} className="text-amber-500 opacity-70" />
                                      <div>
                                        <p className="font-black text-sm text-stone-700 dark:text-slate-200">
                                          هیچ ردیف ساختار شکستی برای این قرارداد یافت نشد.
                                        </p>
                                        <p className="text-xs font-bold text-stone-400 dark:text-slate-400 mt-1">
                                          برای ثبت صورت‌وضعیت می‌توانید ساختار استاندارد مراحل / بسته‌های هزینه را ایجاد نمایید.
                                        </p>
                                      </div>
                                      {canCreateStatement && (
                                        <button
                                          type="button"
                                          onClick={handleGenerateDefaultStructure}
                                          className="px-5 py-2.5 rounded-xl bg-amber-500 text-stone-950 text-xs font-black hover:bg-amber-400 transition-all shadow-xs cursor-pointer flex items-center gap-2"
                                        >
                                          <Plus size={16} />
                                          ایجاد خودکار ساختار استاندارد
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </tbody>
                            {projectNodes.length > 0 && (
                              <tfoot>
                                <tr className="bg-stone-900 dark:bg-slate-950 text-white font-black text-xs border-t-2 border-stone-800 dark:border-slate-700 tabular-nums">
                                  <td className="p-3.5 text-right">
                                    {isLumpSumContract
                                      ? 'جمع کل مراحل پرداخت قرارداد سرجمع:'
                                      : isCostPlusContract
                                        ? 'جمع کل بسته‌های هزینه‌ای مدیریت پیمان:'
                                        : 'جمع کل ساختار شکست پیمان (CBS):'}
                                  </td>
                                  <td className="p-3.5 text-center font-mono text-[#ffc745]">
                                    {Math.round(summaryStats.contractTotal).toLocaleString('fa-IR')}
                                  </td>
                                  <td className="p-3.5 text-center font-mono">۱۰۰.۰۰٪</td>
                                  {!showComparisonMode && isLumpSumContract && (
                                    <td className="p-3.5 text-center font-mono text-indigo-300 text-[11px]">
                                      تکمیل شده: {summaryStats.completedMilestonesCount} از {summaryStats.totalLeafCount}
                                    </td>
                                  )}
                                  {!showComparisonMode && isCostPlusContract && (
                                    <td className="p-3.5 text-center font-mono text-amber-300 text-[11px]">
                                      نرخ پایه: +{summaryStats.deductions.managementFeePercent}٪
                                    </td>
                                  )}
                                  <td className="p-3.5 text-center font-mono text-stone-300">
                                    <div>{Math.max(0, summaryStats.cumulativeWeightedProgress - summaryStats.weightedProgressThisPeriod).toFixed(2)}٪</div>
                                    <div className="text-[10px] text-stone-400">{Math.round(summaryStats.prevGrossValue).toLocaleString('fa-IR')}</div>
                                  </td>
                                  {showComparisonMode ? (
                                    <>
                                      <td className="p-3.5 text-center font-mono text-blue-300">{Math.round(summaryStats.contractorGrossValue).toLocaleString('fa-IR')}</td>
                                      <td className="p-3.5 text-center font-mono text-amber-300">{Math.round(summaryStats.consultantGrossValue).toLocaleString('fa-IR')}</td>
                                      <td className="p-3.5 text-center font-mono text-purple-300">{Math.round(summaryStats.employerGrossValue).toLocaleString('fa-IR')}</td>
                                      <td className="p-3.5 text-center font-mono text-emerald-300">
                                        <div>{summaryStats.weightedProgressThisPeriod.toFixed(2)}٪</div>
                                        <div>{Math.round(summaryStats.grossValueThisPeriod).toLocaleString('fa-IR')}</div>
                                      </td>
                                    </>
                                  ) : (
                                    <>
                                      <td className="p-3.5 text-center font-mono text-emerald-400">{summaryStats.weightedProgressThisPeriod.toFixed(2)}٪</td>
                                      <td className="p-3.5 text-center font-mono text-blue-300">{summaryStats.cumulativeWeightedProgress.toFixed(2)}٪</td>
                                      <td className="p-3.5 text-center font-mono text-emerald-400">{Math.round(summaryStats.grossValueThisPeriod).toLocaleString('fa-IR')}</td>
                                      {isCostPlusContract && (
                                        <td className="p-3.5 text-center font-mono text-amber-300">
                                          <div>+{summaryStats.deductions.managementFeeAmount.toLocaleString('fa-IR')}</div>
                                          <div className="text-[10px] text-white">کل: {summaryStats.deductions.effectivePeriodGross.toLocaleString('fa-IR')}</div>
                                        </td>
                                      )}
                                    </>
                                  )}
                                  <td className="p-3.5 text-center font-mono text-[#ffc745]">
                                    {Math.round(summaryStats.cumulativeGrossValue).toLocaleString('fa-IR')}
                                  </td>
                                  <td className="p-3.5 text-center font-mono text-stone-300">
                                    {Math.round(Math.max(0, summaryStats.contractTotal - summaryStats.cumulativeGrossValue)).toLocaleString('fa-IR')}
                                  </td>
                                </tr>
                              </tfoot>
                            )}
                          </table>
                        </div>
                      </>
                    ) : (
                      /* Sub-Tab 3: Formal Financial Cover Sheet, Statutory Deductions & Root Chapters Summary */
                      <div className="p-5 sm:p-6 space-y-6">
                        {/* Per-Statement Deductions & VAT Quick Controls */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-stone-200/80 dark:border-slate-800">
                          <div>
                            <h4 className="text-sm font-black text-stone-900 dark:text-white flex items-center gap-2">
                              <DollarSign size={17} className="text-amber-600 dark:text-amber-400" />
                              برگ روکش مالی و کسورات قانونی صورت‌وضعیت شماره {activeStatement.number} ({activeCurrency})
                            </h4>
                            <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
                              محاسبه تراز دوره‌ای و تجمعی خالص قابل پرداخت بر اساس شرایط مالی پیمان
                            </p>
                          </div>

                          {activeStatementId !== 'TEMP_DRAFT' && (() => {
                            const canToggleActiveFinFlags = canToggleFinancialFlags(activeStatement);
                            return (
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={!canToggleActiveFinFlags}
                                  title={
                                    canToggleActiveFinFlags
                                      ? 'تغییر وضعیت اعمال کسورات قانونی برای این صورت‌وضعیت'
                                      : 'قفل مالی: پس از ارسال سند یا تصویب نهایی، تغییر کسورات فقط توسط کارفرما قبل از فریز مجاز است'
                                  }
                                  onClick={() => handleToggleStmtDeductions(activeStatement.id)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-black border transition-all ${
                                    !canToggleActiveFinFlags
                                      ? 'opacity-65 cursor-not-allowed bg-stone-100 dark:bg-slate-800 text-stone-500 dark:text-slate-400 border-stone-200 dark:border-slate-700'
                                      : activeStatement.applyStatutoryDeductions !== false
                                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 cursor-pointer'
                                        : 'bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-400 border-stone-200 dark:border-slate-700 cursor-pointer'
                                  }`}
                                >
                                  {!canToggleActiveFinFlags && <Lock size={12} />}
                                  کسورات قانونی: {activeStatement.applyStatutoryDeductions !== false ? 'فعال' : 'غیرفعال'}
                                </button>
                                <button
                                  type="button"
                                  disabled={!canToggleActiveFinFlags}
                                  title={
                                    canToggleActiveFinFlags
                                      ? 'تغییر وضعیت لحاظ مالیات بر ارزش افزوده (VAT) برای این صورت‌وضعیت'
                                      : 'قفل مالی: پس از ارسال سند یا تصویب نهایی، تغییر VAT فقط توسط کارفرما قبل از فریز مجاز است'
                                  }
                                  onClick={() => handleToggleStmtVat(activeStatement.id)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-black border transition-all ${
                                    !canToggleActiveFinFlags
                                      ? 'opacity-65 cursor-not-allowed bg-stone-100 dark:bg-slate-800 text-stone-500 dark:text-slate-400 border-stone-200 dark:border-slate-700'
                                      : activeStatement.applyVat !== false
                                        ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800 cursor-pointer'
                                        : 'bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-400 border-stone-200 dark:border-slate-700 cursor-pointer'
                                  }`}
                                >
                                  {!canToggleActiveFinFlags && <Lock size={12} />}
                                  ارزش افزوده (VAT): {activeStatement.applyVat !== false ? `لحاظ (${summaryStats.deductions.vatPct}٪+)` : '۰٪'}
                                </button>
                              </div>
                            );
                          })()}
                        </div>

                        {activeStatement.isFinalFrozen && (activeStatement as any).financialSnapshot && (
                          <div className="bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-emerald-900 dark:text-emerald-200">
                            <div className="flex items-center gap-2">
                              <Lock size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span>
                                <strong className="font-black">تصویر مالی قطعی (Frozen Snapshot):</strong> ارقام این صورت‌وضعیت در لحظه تصویب نهایی کارفرما تثبیت و غیرقابل تغییر شده‌اند و تغییر نرخ‌های آینده قرارداد اثری روی این سند نخواهد داشت.
                              </span>
                            </div>
                            <div className="flex items-center gap-3 text-[10px] font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                              {(activeStatement as any).financialSnapshot?.frozenBy && (
                                <span>تصویب‌کننده: {(activeStatement as any).financialSnapshot.frozenBy}</span>
                              )}
                              {(activeStatement as any).financialSnapshot?.frozenAt && (
                                <span>
                                  تاریخ فریز: {new Date((activeStatement as any).financialSnapshot.frozenAt).toLocaleDateString('fa-IR')}
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Statutory Deductions & Net Settlement Ledger */}
                        <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 overflow-hidden">
                          <div className="overflow-x-auto">
                            <table className="w-full text-right text-xs border-collapse min-w-[780px] tabular-nums">
                              <thead>
                                <tr className="bg-stone-900 dark:bg-slate-950 text-white font-black text-[11px]">
                                  <th className="p-3.5 text-right">شرح ردیف مالی / کسورات و اضافات پیمان</th>
                                  <th className="p-3.5 text-center w-36">نرخ / ضریب</th>
                                  <th className="p-3.5 text-center w-40">تجمعی تا دوره قبل</th>
                                  <th className="p-3.5 text-center w-44 bg-emerald-950/60 text-emerald-300">مبلغ این دوره</th>
                                  <th className="p-3.5 text-center w-44">تجمعی تا پایان دوره</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold">
                                <tr className="bg-stone-50/70 dark:bg-slate-800/40 font-black text-stone-900 dark:text-white">
                                  <td className="p-3.5">
                                    {summaryStats.deductions.isCostPlus
                                      ? '۱. جمع هزینه‌های مستقیم تاییدشده طبق اسناد مثبته'
                                      : '۱. مبلغ ناخالص کارکرد تاییدشده (Gross Work Certified)'}
                                  </td>
                                  <td className="p-3.5 text-center font-mono text-blue-700 dark:text-blue-400">
                                    پیشرفت: {summaryStats.weightedProgressThisPeriod.toFixed(2)}٪
                                  </td>
                                  <td className="p-3.5 text-center font-mono text-stone-700 dark:text-slate-300">
                                    {Math.round(summaryStats.prevGrossValue).toLocaleString('fa-IR')}
                                  </td>
                                  <td className="p-3.5 text-center font-mono text-emerald-700 dark:text-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20">
                                    {Math.round(summaryStats.grossValueThisPeriod).toLocaleString('fa-IR')}
                                  </td>
                                  <td className="p-3.5 text-center font-mono text-stone-900 dark:text-white">
                                    {Math.round(summaryStats.cumulativeGrossValue).toLocaleString('fa-IR')}
                                  </td>
                                </tr>

                                {summaryStats.deductions.isCostPlus && (
                                  <>
                                    <tr className="bg-amber-50/50 dark:bg-amber-950/20 font-black text-amber-900 dark:text-amber-300">
                                      <td className="p-3 pr-5">اضافه می‌شود: حق‌الزحمه مدیریت پیمان (Management Fee)</td>
                                      <td className="p-3 text-center font-mono">+{summaryStats.deductions.managementFeePercent}٪</td>
                                      <td className="p-3 text-center font-mono">+{summaryStats.deductions.prevManagementFeeAmount.toLocaleString('fa-IR')}</td>
                                      <td className="p-3 text-center font-mono bg-amber-100/50 dark:bg-amber-950/40">+{summaryStats.deductions.managementFeeAmount.toLocaleString('fa-IR')}</td>
                                      <td className="p-3 text-center font-mono">+{summaryStats.deductions.cumManagementFeeAmount.toLocaleString('fa-IR')}</td>
                                    </tr>
                                    <tr className="bg-stone-100/80 dark:bg-slate-800/70 font-black text-stone-900 dark:text-white">
                                      <td className="p-3.5" colSpan={2}>جمع کل هزینه مستقیم و حق‌الزحمه (مبنای کسورات قانونی)</td>
                                      <td className="p-3.5 text-center font-mono">{summaryStats.deductions.effectivePrevGross.toLocaleString('fa-IR')}</td>
                                      <td className="p-3.5 text-center font-mono text-emerald-800 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/25">{summaryStats.deductions.effectivePeriodGross.toLocaleString('fa-IR')}</td>
                                      <td className="p-3.5 text-center font-mono">{summaryStats.deductions.cumulativeGross.toLocaleString('fa-IR')}</td>
                                    </tr>
                                  </>
                                )}

                                <tr className="text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900">
                                  <td className="p-3 pr-5">کسر می‌شود: سپرده حسن انجام کار</td>
                                  <td className="p-3 text-center font-mono">{summaryStats.deductions.performanceBondPercent}٪</td>
                                  <td className="p-3 text-center font-mono">({(summaryStats.deductions.cumPerformanceBond - summaryStats.deductions.performanceBond).toLocaleString('fa-IR')})</td>
                                  <td className="p-3 text-center font-mono bg-rose-50/30 dark:bg-rose-950/15">({summaryStats.deductions.performanceBond.toLocaleString('fa-IR')})</td>
                                  <td className="p-3 text-center font-mono">({summaryStats.deductions.cumPerformanceBond.toLocaleString('fa-IR')})</td>
                                </tr>
                                <tr className="text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900">
                                  <td className="p-3 pr-5">کسر می‌شود: سپرده حق بیمه تامین اجتماعی</td>
                                  <td className="p-3 text-center font-mono">{summaryStats.deductions.insurancePercent}٪</td>
                                  <td className="p-3 text-center font-mono">({(summaryStats.deductions.cumInsurance - summaryStats.deductions.insurance).toLocaleString('fa-IR')})</td>
                                  <td className="p-3 text-center font-mono bg-rose-50/30 dark:bg-rose-950/15">({summaryStats.deductions.insurance.toLocaleString('fa-IR')})</td>
                                  <td className="p-3 text-center font-mono">({summaryStats.deductions.cumInsurance.toLocaleString('fa-IR')})</td>
                                </tr>
                                <tr className="text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900">
                                  <td className="p-3 pr-5">کسر می‌شود: مالیات تکلیفی پیمان</td>
                                  <td className="p-3 text-center font-mono">{summaryStats.deductions.withholdingTaxPercent}٪</td>
                                  <td className="p-3 text-center font-mono">({(summaryStats.deductions.cumWithholdingTax - summaryStats.deductions.withholdingTax).toLocaleString('fa-IR')})</td>
                                  <td className="p-3 text-center font-mono bg-rose-50/30 dark:bg-rose-950/15">({summaryStats.deductions.withholdingTax.toLocaleString('fa-IR')})</td>
                                  <td className="p-3 text-center font-mono">({summaryStats.deductions.cumWithholdingTax.toLocaleString('fa-IR')})</td>
                                </tr>
                                <tr className="text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900">
                                  <td className="p-3 pr-5">
                                    <div>کسر می‌شود: استرداد اقساط پیش‌پرداخت</div>
                                    {summaryStats.deductions.totalAdvanceGranted > 0 && (
                                      <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400 font-mono mt-0.5">
                                        مانده تعهد پیش‌پرداخت: {summaryStats.deductions.remainingAdvanceBalance.toLocaleString('fa-IR')} {activeCurrency} (از {summaryStats.deductions.totalAdvanceGranted.toLocaleString('fa-IR')})
                                      </div>
                                    )}
                                  </td>
                                  <td className="p-3 text-center font-mono">{summaryStats.deductions.advancePercent}٪</td>
                                  <td className="p-3 text-center font-mono">({(summaryStats.deductions.cumAdvanceAmortization - summaryStats.deductions.advanceAmortization).toLocaleString('fa-IR')})</td>
                                  <td className="p-3 text-center font-mono bg-rose-50/30 dark:bg-rose-950/15">({summaryStats.deductions.advanceAmortization.toLocaleString('fa-IR')})</td>
                                  <td className="p-3 text-center font-mono">({summaryStats.deductions.cumAdvanceAmortization.toLocaleString('fa-IR')})</td>
                                </tr>

                                <tr className="bg-rose-50/60 dark:bg-rose-950/30 font-black text-rose-900 dark:text-rose-300">
                                  <td className="p-3.5" colSpan={2}>جمع کل کسورات قانونی پیمان</td>
                                  <td className="p-3.5 text-center font-mono">({(summaryStats.deductions.cumTotalDeductions - summaryStats.deductions.totalDeductions).toLocaleString('fa-IR')})</td>
                                  <td className="p-3.5 text-center font-mono">({summaryStats.deductions.totalDeductions.toLocaleString('fa-IR')})</td>
                                  <td className="p-3.5 text-center font-mono">({summaryStats.deductions.cumTotalDeductions.toLocaleString('fa-IR')})</td>
                                </tr>

                                {(hseArticle21Summary.totalPenaltyRial > 0 || hseArticle21Summary.openSwoCount > 0) && (
                                  <tr className="bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300 border-t border-amber-200 dark:border-amber-800">
                                    <td className="p-3 pr-5 font-black" colSpan={2}>
                                      هشدار کسورات ایمنی و بهداشت ماده ۲۱ (منبع: واحد HSE)
                                      <span className="block text-[10px] font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                                        {hseArticle21Summary.openSwoCount > 0
                                          ? `${hseArticle21Summary.openSwoCount.toLocaleString('fa-IR')} دستور توقف کار (SWO) باز فعال است`
                                          : `${hseArticle21Summary.openNcrCount.toLocaleString('fa-IR')} اخطار ماده ۲۱ باز`}
                                      </span>
                                    </td>
                                    <td className="p-3 text-center font-mono text-[11px]" colSpan={2}>
                                      جرایم باز: {hseArticle21Summary.openPenaltyRial.toLocaleString('fa-IR')} {activeCurrency}
                                    </td>
                                    <td className="p-3 text-center font-mono font-black">
                                      ({hseArticle21Summary.totalPenaltyRial.toLocaleString('fa-IR')}) {activeCurrency}
                                    </td>
                                  </tr>
                                )}

                                {summaryStats.deductions.vatPercent > 0 && (
                                  <tr className="bg-blue-50/40 dark:bg-blue-950/25 font-black text-blue-900 dark:text-blue-300">
                                    <td className="p-3 pr-5">اضافه می‌شود: مالیات و عوارض ارزش افزوده (VAT)</td>
                                    <td className="p-3 text-center font-mono">+{summaryStats.deductions.vatPercent}٪</td>
                                    <td className="p-3 text-center font-mono">+{(summaryStats.deductions.cumVatAmount - summaryStats.deductions.vatAmount).toLocaleString('fa-IR')}</td>
                                    <td className="p-3 text-center font-mono">+{summaryStats.deductions.vatAmount.toLocaleString('fa-IR')}</td>
                                    <td className="p-3 text-center font-mono">+{summaryStats.deductions.cumVatAmount.toLocaleString('fa-IR')}</td>
                                  </tr>
                                )}

                                <tr className="bg-emerald-600 dark:bg-emerald-700 text-white font-black text-sm">
                                  <td className="p-4" colSpan={2}>خالص قابل پرداخت به پیمانکار (Net Payable Amount)</td>
                                  <td className="p-4 text-center font-mono">{(summaryStats.deductions.cumNetPayable - summaryStats.deductions.netPayable).toLocaleString('fa-IR')}</td>
                                  <td className="p-4 text-center font-mono text-base bg-emerald-700 dark:bg-emerald-800">{summaryStats.deductions.netPayable.toLocaleString('fa-IR')} {activeCurrency}</td>
                                  <td className="p-4 text-center font-mono">{summaryStats.deductions.cumNetPayable.toLocaleString('fa-IR')} {activeCurrency}</td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Root Chapters / Level-0 Financial Breakdown */}
                        {activeBd.rootChapters.length > 0 && (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <h5 className="text-xs font-black text-stone-800 dark:text-slate-100 flex items-center gap-2">
                                <Layers size={15} className="text-amber-600 dark:text-amber-400" />
                                خلاصه کارکرد دوره به تفکیک سرفصل‌های اصلی (فصول CBS)
                              </h5>
                              <span className="text-[11px] font-bold text-stone-400 dark:text-slate-500">
                                {activeBd.rootChapters.length.toLocaleString('fa-IR')} سرفصل اصلی
                              </span>
                            </div>

                            <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 overflow-hidden">
                              <div className="overflow-x-auto">
                                <table className="w-full text-right text-xs border-collapse min-w-[760px] tabular-nums">
                                  <thead>
                                    <tr className="bg-stone-50 dark:bg-slate-950/70 border-b border-stone-200 dark:border-slate-800 text-[10px] font-black text-stone-600 dark:text-slate-300">
                                      <th className="p-3 w-24">کد</th>
                                      <th className="p-3">عنوان سرفصل اصلی</th>
                                      <th className="p-3 text-center w-20">وزن ٪</th>
                                      <th className="p-3 text-center w-36">مبلغ پیمان سرفصل</th>
                                      <th className="p-3 text-center w-32">تجمعی قبل</th>
                                      <th className="p-3 text-center w-32 text-emerald-700 dark:text-emerald-300">کارکرد این دوره</th>
                                      <th className="p-3 text-center w-36">تجمعی کل (٪)</th>
                                      <th className="p-3 text-center w-32">مانده</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                    {activeBd.rootChapters.map((rc) => (
                                      <tr key={rc.id} className="bg-white dark:bg-slate-900 hover:bg-stone-50/70 dark:hover:bg-slate-800/40">
                                        <td className="p-3 font-mono font-black text-amber-800 dark:text-amber-400">{rc.code}</td>
                                        <td className="p-3 font-bold text-stone-800 dark:text-slate-100">{rc.title}</td>
                                        <td className="p-3 text-center font-mono text-stone-600 dark:text-slate-300">{rc.weightPercent.toFixed(2)}٪</td>
                                        <td className="p-3 text-center font-mono font-bold text-stone-800 dark:text-slate-200">{rc.budget.toLocaleString('fa-IR')}</td>
                                        <td className="p-3 text-center font-mono text-stone-500 dark:text-slate-400">{rc.prevAmount.toLocaleString('fa-IR')}</td>
                                        <td className="p-3 text-center font-mono font-black text-emerald-700 dark:text-emerald-400">{rc.periodAmount.toLocaleString('fa-IR')}</td>
                                        <td className="p-3 text-center font-mono font-bold text-stone-900 dark:text-white">
                                          {rc.cumulativeAmount.toLocaleString('fa-IR')}{' '}
                                          <span className="text-[10px] text-stone-500 dark:text-slate-400">({rc.cumulativePct.toFixed(1)}٪)</span>
                                        </td>
                                        <td className="p-3 text-center font-mono text-stone-500 dark:text-slate-400">
                                          {Math.max(0, rc.budget - rc.cumulativeAmount).toLocaleString('fa-IR')}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-dashed border-stone-300 dark:border-slate-700 min-h-[420px] flex flex-col items-center justify-center p-12 text-center">
              <div className="w-20 h-20 bg-stone-100 dark:bg-slate-800 rounded-2xl flex items-center justify-center mb-5 text-stone-400 dark:text-slate-500">
                <FileSignature size={36} />
              </div>
              <h3 className="text-lg font-black text-stone-800 dark:text-white">منتظر انتخاب صورت‌وضعیت</h3>
              <p className="text-stone-500 dark:text-slate-400 text-xs mt-2 max-w-sm font-bold leading-relaxed">
                لطفاً از تب «لیست صورت‌وضعیت‌ها و روکش مالی» یکی از دوره‌ها را انتخاب کنید تا کاربرگ ریز دوره نمایش داده شود.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className="mt-6 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 px-6 py-2.5 rounded-xl text-xs font-black cursor-pointer"
              >
                بازگشت به لیست دوره‌ها
              </button>
            </div>
          )}
        </div>
      )}
      {isDeleteModalOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn">
          <div className="bg-white rounded-3xl shadow-2xl p-8 max-w-sm text-center">
            <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full mx-auto flex items-center justify-center mb-4">
              <AlertTriangle size={32} />
            </div>
            <h3 className="text-lg font-black text-stone-800 font-sans">حذف آیتم</h3>
            <p className="text-sm text-stone-500 mt-2 font-sans">
              آیا از حذف این مورد اطمینان دارید؟ عملیات غیرقابل بازگشت است.
            </p>
            <div className="flex gap-4 mt-6 font-sans">
              <button
                onClick={() => {
                  setIsDeleteModalOpen(false);
                  setDeleteId(null);
                }}
                className="flex-1 py-3 rounded-xl bg-stone-100 text-stone-700 font-bold"
              >
                انصراف
              </button>
              <button
                onClick={handleDelete}
                className="flex-1 py-3 rounded-xl bg-red-600 text-white font-bold"
              >
                تایید و حذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Save Confirmation Modal */}
      {isSaveConfirmModalOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn" dir="rtl">
          <div className="bg-white rounded-3xl shadow-2xl p-8 max-w-sm text-center border border-[#ece5d8]">
            <div className="w-16 h-16 bg-amber-50 text-amber-600 rounded-full mx-auto flex items-center justify-center mb-4">
              <Save size={32} />
            </div>
            <h3 className="text-lg font-black text-stone-800 font-sans">ذخیره تغییرات صورت‌وضعیت</h3>
            <p className="text-sm text-stone-500 mt-2 font-sans">
              آیا از ذخیره تغییرات صورت‌وضعیت اطمینان دارید؟
            </p>
            <div className="flex gap-4 mt-6 font-sans">
              <button
                onClick={() => setIsSaveConfirmModalOpen(false)}
                className="flex-1 py-3 rounded-xl bg-stone-100 text-stone-700 font-bold hover:bg-stone-200 transition-colors"
              >
                انصراف
              </button>
              <button
                onClick={() => {
                  setIsSaveConfirmModalOpen(false);
                  saveStatements();
                }}
                className="flex-1 py-3 rounded-xl bg-amber-500 text-stone-950 font-bold hover:bg-amber-400 transition-colors shadow-lg shadow-amber-500/20"
              >
                تایید و ذخیره
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Daily Reports Modal */}
      {isImportDailyReportsModalOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn" dir="rtl">
          <div className="bg-white rounded-3xl border border-[#ece5d8] shadow-2xl max-w-2xl w-full overflow-hidden animate-slideUp text-right">
            {/* Modal Header */}
            <div className="bg-[#faf8f4] border-b border-[#ece5d8] p-6 flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-amber-100 text-amber-800 rounded-xl flex items-center justify-center">
                  <RefreshCw size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-stone-800">فراخوانی از گزارشات روزانه اجرا</h3>
                  <p className="text-xs text-stone-500 font-bold mt-0.5">انتقال اختیاری مقادیر و درصدهای کارکرد احجام عملیاتی به صورت‌وضعیت CBS</p>
                </div>
              </div>
              <button 
                onClick={() => setIsImportDailyReportsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-stone-200/50 hover:bg-stone-200 text-stone-600 flex items-center justify-center transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto custom-scrollbar">
              <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-4 text-xs font-bold text-amber-900 space-y-2">
                <div className="flex items-center gap-2 font-black text-amber-800">
                  <Info size={16} /> راهنمای همگام‌سازی:
                </div>
                <p className="leading-relaxed">
                  احجام کارکرد فیزیکی و درصد‌های وزنی ثبت‌شده در گزارشات روزانه بخش اجرا بر اساس ساختار شکست مصوب (CBS) جمع‌آوری شده‌اند. مبنای اعمال در این صورت‌وضعیت را انتخاب کنید:
                </p>
              </div>

              {/* Mode Selection */}
              <div className="flex items-center gap-6 bg-[#faf8f4] p-4 rounded-2xl border border-[#ece5d8]">
                <span className="text-xs font-black text-stone-700">مبنای بروزرسانی:</span>
                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-stone-800">
                  <input
                    type="radio"
                    name="importApplyType"
                    checked={importApplyType === 'percent'}
                    onChange={() => setImportApplyType('percent')}
                    className="accent-amber-600"
                  />
                  درصد پیشرفت وزنی (%)
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-stone-800">
                  <input
                    type="radio"
                    name="importApplyType"
                    checked={importApplyType === 'quantity'}
                    onChange={() => setImportApplyType('quantity')}
                    className="accent-amber-600"
                  />
                  مقدار فیزیکی کارکرد (حجم)
                </label>
              </div>

              {/* Aggregated CBS Items List */}
              <div className="space-y-2">
                <h4 className="text-xs font-black text-stone-700 flex justify-between items-center">
                  <span>لیست آیتم‌های CBS دارای کارکرد در گزارشات روزانه ({dailyReportAggregatedCbsData.length} مورد)</span>
                </h4>
                {dailyReportAggregatedCbsData.length === 0 ? (
                  <div className="p-8 text-center bg-[#faf8f4] rounded-2xl border border-dashed border-[#ece5d8] text-xs font-bold text-stone-400">
                    هیچ کارکردی بر اساس ساختار شکست مصوب (CBS) در گزارشات روزانه این پروژه ثبت نشده است.
                  </div>
                ) : (
                  <div className="border border-[#ece5d8] rounded-2xl overflow-hidden">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-[#faf8f4] text-stone-500 font-bold border-b border-[#ece5d8]">
                        <tr>
                          <th className="p-3">کد و عنوان سرفصل</th>
                          <th className="p-3 text-center">تعداد گزارشات</th>
                          <th className="p-3 text-center">
                            {currentProject?.contractType === 'COST_PLUS' ? 'مجموع هزینه واقعی (ریال)' : 'مجموع مقدار اجرا'}
                          </th>
                          <th className="p-3 text-center">درصد پیشرفت گره (۰-۱۰۰٪)</th>
                          <th className="p-3 text-center">سهم وزنی پروژه</th>
                          <th className="p-3 text-center">وضعیت اعمال</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 text-stone-800 font-bold">
                        {dailyReportAggregatedCbsData.map((item) => (
                          <tr key={item.cbsId} className="hover:bg-stone-50/80">
                            <td className="p-3">
                              <span className="font-mono text-stone-500 text-[11px] block">{item.node.code}</span>
                              <span className="text-stone-900 font-bold">{item.node.title}</span>
                              {currentProject?.contractType === 'COST_PLUS' && item.invoiceRefs.length > 0 && (
                                <span className="block text-[10px] text-emerald-700 font-mono mt-0.5">اسناد: {item.invoiceRefs.join('، ')}</span>
                              )}
                              {currentProject?.contractType === 'LUMP_SUM' && item.milestoneStatuses.length > 0 && (
                                <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[9px] font-black">
                                  {item.milestoneStatuses.includes('VERIFIED') ? 'گیت تایید شده (Verified)' : item.milestoneStatuses.includes('ACHIEVED') ? 'تکمیل کارگاهی (Achieved)' : 'در حال پیشرفت'}
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-center text-stone-500 font-mono">{item.count} روز</td>
                            <td className="p-3 text-center text-stone-900 font-black font-mono">
                              {currentProject?.contractType === 'COST_PLUS' && item.totalActualCost > 0
                                ? `${item.totalActualCost.toLocaleString("fa-IR")} ریال`
                                : `${item.totalQty.toLocaleString("fa-IR")} ${item.node.unit}`}
                            </td>
                            <td className="p-3 text-center text-emerald-700 font-black font-mono">
                              {item.totalNodeProgressPercent.toFixed(2)}%
                            </td>
                            <td className="p-3 text-center text-amber-700 font-black font-mono">
                              {item.totalWeightPercent ? item.totalWeightPercent.toFixed(3) : 0}%
                            </td>
                            <td className="p-3 text-center text-emerald-600 text-[10px]">
                              آماده جایگزینی
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="bg-[#faf8f4] border-t border-[#ece5d8] p-4 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsImportDailyReportsModalOpen(false)}
                className="px-5 py-2.5 rounded-xl bg-stone-100 text-stone-700 text-xs font-bold hover:bg-stone-200 transition-colors"
              >
                انصراف
              </button>
              {dailyReportAggregatedCbsData.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    dailyReportAggregatedCbsData.forEach(item => {
                      const isCostPlusWithCost = currentProject?.contractType === 'COST_PLUS' && item.totalActualCost > 0;
                      const effectiveType = isCostPlusWithCost ? 'percent' : importApplyType;
                      const valToApply = effectiveType === 'percent' ? item.totalNodeProgressPercent : item.totalQty;
                      if (valToApply > 0) {
                        updateProgress(item.cbsId, valToApply, effectiveType);
                      }
                      if (currentProject?.contractType === 'COST_PLUS') {
                        const invoiceSummaryParts: string[] = [];
                        if (item.invoiceRefs.length > 0) invoiceSummaryParts.push(`اسناد: ${item.invoiceRefs.join(' ، ')}`);
                        if (item.totalActualCost > 0) invoiceSummaryParts.push(`هزینه مستقیم: ${item.totalActualCost.toLocaleString('fa-IR')} ریال`);
                        if (item.feePercents.length > 0) invoiceSummaryParts.push(`کارمزد: ${item.feePercents.join('/')}%`);
                        if (invoiceSummaryParts.length > 0) {
                          updateRowMetadata(item.cbsId, 'invoiceReference', invoiceSummaryParts.join(' | '));
                        }
                      }
                      if (currentProject?.contractType === 'LUMP_SUM') {
                        const gateTag = item.milestoneStatuses.includes('VERIFIED')
                          ? '[تایید نهایی گیت]'
                          : item.milestoneStatuses.includes('ACHIEVED')
                            ? '[تکمیل کارگاهی]'
                            : '';
                        const noteParts = [gateTag, ...item.milestoneNotes].filter(Boolean);
                        if (noteParts.length > 0) {
                          updateRowMetadata(item.cbsId, 'milestoneNote', noteParts.join(' - '));
                        }
                      }
                    });

                    // Mark the user's active transfers as 'USED'
                    try {
                      const savedTransfers = localStorage.getItem("hamyar_cbs_sent_transfers");
                      const transfers = savedTransfers ? JSON.parse(savedTransfers) : [];
                      const updatedTransfers = transfers.map((t: any) => {
                        if (String(t.projectId) === String(selectedProjectId) && 
                            t.recipientId === currentUser?.id && 
                            t.status === 'SENT') {
                          return { ...t, status: 'USED' };
                        }
                        return t;
                      });
                      localStorage.setItem("hamyar_cbs_sent_transfers", JSON.stringify(updatedTransfers));
                      setSentTransfers(updatedTransfers);
                      void DatabaseBackupService.flushPendingSync(['hamyar_cbs_sent_transfers']);
                    } catch (e) {
                      console.error("Error updating transfer status", e);
                    }

                    setIsImportDailyReportsModalOpen(false);
                    setToast({ message: "مقادیر گزارشات روزانه با موفقیت به صورت‌وضعیت متصل و اعمال گردید.", type: 'success' });
                  }}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 text-stone-950 text-xs font-black hover:bg-amber-400 transition-colors shadow-lg shadow-amber-500/20 flex items-center gap-1.5"
                >
                  <RefreshCw size={14} />
                  تایید و اعمال در صورت‌وضعیت
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Statement Info Modal (Aligned with TechnicalOffice Unit-Price UX) */}
      {isCreateModalOpen && (() => {
        const sortedPrior = [...projectStatements]
          .filter((s) => !(s as any).isArchived)
          .sort((a, b) => parsePersianInt(a.number) - parsePersianInt(b.number));
        const lastPrior = sortedPrior.length > 0 ? sortedPrior[sortedPrior.length - 1] : null;
        const suggestedNextNum = String(
          sortedPrior.reduce((mx, s) => Math.max(mx, parsePersianInt(s.number)), 0) + 1
        );
        const suggestedStart = lastPrior?.endDate || currentProject?.startDate || new Date().toLocaleDateString('fa-IR');
        const isDuplicateNumber =
          Boolean(formNumber.trim()) &&
          sortedPrior.some((s) => toEnglishDigits(s.number.trim()) === toEnglishDigits(formNumber.trim()));
        const normStart = normalizeShamsiDateForCompare(formStartDate);
        const normEnd = normalizeShamsiDateForCompare(formEndDate);
        const normProjStart = normalizeShamsiDateForCompare(currentProject?.startDate);
        const normProjEnd = normalizeShamsiDateForCompare(currentProject?.endDate);
        const normPriorEnd = normalizeShamsiDateForCompare(lastPrior?.endDate);
        const isDateOrderInvalid = Boolean(normStart && normEnd && normStart > normEnd);
        const hasPeriodOverlapWithPrior = Boolean(normStart && normPriorEnd && normStart < normPriorEnd);
        const isOutOfContractDates = Boolean(
          normProjStart &&
          normProjEnd &&
          ((normStart && normStart < normProjStart) ||
            (normEnd && normEnd > normProjEnd))
        );

        return (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn">
            <div className="bg-white rounded-3xl border border-[#ece5d8] shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-slideUp text-right" dir="rtl">
              {/* Modal Header */}
              <div className="bg-[#faf8f4] border-b border-[#ece5d8] p-6 flex justify-between items-center shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-stone-900 text-[#ffc745] rounded-2xl flex items-center justify-center">
                    <FileCheck size={20} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-stone-900">صدور صورت‌وضعیت جدید</h3>
                    <p className="text-[11px] text-stone-500 font-bold mt-0.5">
                      شماره، نوع صورت‌وضعیت، بازه دوره و تنظیمات کسورات قانونی پیمان را مشخص کنید
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="p-2 hover:bg-stone-200 rounded-xl transition-colors text-stone-500 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-5 overflow-y-auto flex-1 bg-[#faf8f4]/40">
                {/* Section 1 */}
                <div className="bg-white p-5 rounded-3xl border border-[#e5ded0] shadow-2xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-stone-100">
                    <div>
                      <h4 className="text-sm font-black text-stone-900 flex items-center gap-2">
                        <FileCheck size={17} className="text-amber-600" />
                        شناسنامه دوره و نوع صورت‌وضعیت کارکرد
                      </h4>
                      <p className="text-[11px] font-bold text-stone-400 mt-0.5">
                        مشخصات پایه دوره جهت ایجاد پیش‌نویس و ادامه گردش‌کار تا کارفرما
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const targetNum = formNumber.trim() || suggestedNextNum;
                        setFormNumber(targetNum);
                        setFormStartDate(formStartDate || suggestedStart);
                        setFormDescription(
                          formDescription.trim() ||
                            (isLumpSumContract
                              ? `صورت‌وضعیت مراحل پرداخت (سرجمع) شماره ${targetNum}`
                              : isCostPlusContract
                                ? `صورت‌وضعیت هزینه‌ها و حق‌الزحمه مدیریت پیمان شماره ${targetNum}`
                                : `صورت‌وضعیت موقت کارکرد شماره ${targetNum}`)
                        );
                      }}
                      className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-500 text-amber-900 hover:text-stone-950 border border-amber-200 text-[11px] font-black transition-all flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
                    >
                      <Sparkles size={14} />
                      <span>تکمیل پیشنهادی دوره (شماره {suggestedNextNum})</span>
                    </button>
                  </div>

                  {/* Statement Type Selector */}
                  <div className="space-y-2">
                    <label className="text-[11px] font-black text-stone-500 mr-1 block">
                      نوع صورت‌وضعیت پیمان:
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {[
                        {
                          id: 'INTERIM',
                          title: 'صورت‌وضعیت موقت کارکرد',
                          desc: 'کارکرد دوره‌ای در حین اجرای پیمان',
                        },
                        {
                          id: 'PRE_FINAL',
                          title: 'صورت‌وضعیت ماقبل قطعی',
                          desc: 'پس از تحویل موقت و پیش از رسیدگی قطعی',
                        },
                        {
                          id: 'FINAL',
                          title: 'صورت‌وضعیت قطعی پیمان',
                          desc: 'تسویه نهایی کارکرد و تراز کامل قرارداد',
                        },
                      ].map((t) => {
                        const isActive = formStatementType === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setFormStatementType(t.id as any)}
                            className={`p-3 rounded-2xl border text-right transition-all cursor-pointer ${
                              isActive
                                ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                                : 'bg-[#faf8f4] text-stone-700 border-stone-200 hover:border-amber-400'
                            }`}
                          >
                            <div className="text-xs font-black flex items-center justify-between">
                              <span>{t.title}</span>
                              {isActive && <CheckCircle size={14} className="text-[#ffc745]" />}
                            </div>
                            <div className={`text-[10px] font-bold mt-1 ${isActive ? 'text-stone-300' : 'text-stone-400'}`}>
                              {t.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-black text-stone-500 mr-1 block">شماره صورت‌وضعیت *</label>
                      <input
                        type="text"
                        value={formNumber}
                        onChange={(e) => setFormNumber(e.target.value)}
                        className={`w-full px-3.5 py-2.5 bg-[#faf8f4] border rounded-2xl text-sm font-black text-center font-mono outline-none transition-all ${
                          isDuplicateNumber
                            ? 'border-rose-400 bg-rose-50 text-rose-800'
                            : 'border-[#e5ded0] focus:border-stone-700 focus:bg-white'
                        }`}
                        placeholder={suggestedNextNum}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-black text-stone-500 mr-1 block">تاریخ ثبت</label>
                      <ShamsiDatePicker
                        value={formDate}
                        onChange={setFormDate}
                        inputClassName="!bg-[#faf8f4] !border-[#e5ded0] !rounded-2xl !px-3.5 !py-2.5 !text-xs !font-bold outline-none focus:!border-stone-700 focus:!bg-white transition-all !text-center"
                        placeholder="۱۴۰۳/۰۲/۳۱"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-black text-stone-500 mr-1 block">از تاریخ (شروع دوره)</label>
                      <ShamsiDatePicker
                        value={formStartDate}
                        onChange={setFormStartDate}
                        inputClassName="!bg-[#faf8f4] !border-[#e5ded0] !rounded-2xl !px-3.5 !py-2.5 !text-xs !font-bold outline-none focus:!border-stone-700 focus:!bg-white transition-all !text-center"
                        placeholder={suggestedStart}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-black text-stone-500 mr-1 block">تا تاریخ (پایان دوره)</label>
                      <ShamsiDatePicker
                        value={formEndDate}
                        onChange={setFormEndDate}
                        inputClassName="!bg-[#faf8f4] !border-[#e5ded0] !rounded-2xl !px-3.5 !py-2.5 !text-xs !font-bold outline-none focus:!border-stone-700 focus:!bg-white transition-all !text-center"
                        placeholder="۱۴۰۳/۰۲/۳۱"
                      />
                    </div>
                  </div>

                  {isDuplicateNumber && (
                    <p className="text-[11px] font-black text-rose-600 flex items-center gap-1.5 bg-rose-50 px-3 py-2 rounded-xl border border-rose-200">
                      <AlertTriangle size={14} className="shrink-0" />
                      <span>هشدار: این شماره صورت‌وضعیت قبلاً در این قرارداد ثبت شده است.</span>
                    </p>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-black text-stone-500 mr-1 block">شرح و موضوع دوره کارکرد</label>
                    <input
                      type="text"
                      value={formDescription}
                      onChange={(e) => setFormDescription(e.target.value)}
                      className="w-full px-4 py-2.5 bg-[#faf8f4] border border-[#e5ded0] rounded-2xl text-xs font-bold outline-none focus:border-stone-700 focus:bg-white transition-all"
                      placeholder={`مثال: صورت‌وضعیت موقت کارکرد شماره ${suggestedNextNum}`}
                    />
                  </div>
                </div>

                {isDateOrderInvalid && (
                  <div className="bg-rose-50 border border-rose-300 text-rose-900 p-4 rounded-2xl text-xs font-bold flex items-center gap-3">
                    <AlertTriangle size={18} className="text-rose-600 shrink-0" />
                    <span>
                      خطای بازه زمانی: تاریخ پایان دوره ({formEndDate || '---'}) نمی‌تواند پیش از تاریخ شروع دوره ({formStartDate || '---'}) باشد.
                    </span>
                  </div>
                )}

                {hasPeriodOverlapWithPrior && !isDateOrderInvalid && (
                  <div className="bg-amber-50 border border-amber-300 text-amber-900 p-4 rounded-2xl text-xs font-bold flex items-center gap-3">
                    <AlertTriangle size={18} className="text-amber-600 shrink-0" />
                    <span>
                      هشدار تداخل بازه: تاریخ شروع دوره ({formStartDate || '---'}) پیش از پایان صورت‌وضعیت قبلی ({lastPrior?.endDate || '---'}) است.
                    </span>
                  </div>
                )}

                {isOutOfContractDates && (
                  <div className="bg-amber-50 border border-amber-300 text-amber-900 p-4 rounded-2xl text-xs font-bold flex items-center gap-3">
                    <AlertTriangle size={18} className="text-amber-600 shrink-0" />
                    <span>
                      هشدار کنترلی پیمان: بازه زمانی این صورت‌وضعیت ({formStartDate || '---'} الی {formEndDate || '---'}) خارج از بازه زمانی مصوب پیمان ({currentProject?.startDate} الی {currentProject?.endDate}) است.
                    </span>
                  </div>
                )}

                {/* Section 2: Statutory Deductions & VAT Settings */}
                <div className="bg-white p-5 rounded-3xl border border-[#e5ded0] shadow-2xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-stone-100">
                    <div>
                      <h4 className="text-sm font-black text-stone-900 flex items-center gap-2">
                        <Calculator size={17} className="text-emerald-600" />
                        تنظیمات محاسبه کسورات قانونی و مالیات بر ارزش افزوده
                      </h4>
                      <p className="text-[11px] font-bold text-stone-400 mt-0.5">
                        نحوه کسر کسورات پیمان و لحاظ مالیات ارزش افزوده را در این دوره مشخص کنید
                      </p>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-xl text-[11px] font-black self-start sm:self-auto ${
                        formApplyStatutoryDeductions
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          : 'bg-amber-100 text-amber-900 border border-amber-300'
                      }`}
                    >
                      {formApplyStatutoryDeductions ? 'کسورات قانونی محاسبه می‌شود' : 'بدون کسورات (ناخالص)'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setFormApplyStatutoryDeductions(true)}
                      className={`p-4 rounded-2xl border text-right transition-all flex items-start gap-3 cursor-pointer ${
                        formApplyStatutoryDeductions
                          ? 'bg-emerald-50/70 border-emerald-500 ring-2 ring-emerald-500/20'
                          : 'bg-[#faf8f4] border-stone-200 hover:border-stone-300'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-lg flex items-center justify-center mt-0.5 shrink-0 ${
                          formApplyStatutoryDeductions
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white border border-stone-300 text-transparent'
                        }`}
                      >
                        <CheckCircle size={14} />
                      </div>
                      <div>
                        <div className="text-xs font-black text-stone-900">
                          محاسبه و اعمال کسورات قانونی پیمان (پیشنهادی)
                        </div>
                        <div className="text-[10px] font-bold text-stone-500 mt-1 leading-relaxed">
                          کسر سپرده بیمه ({currentProject?.insurancePercent ?? 5}٪)، حسن انجام کار ({currentProject?.goodPerformanceRetentionPercent ?? currentProject?.performanceBondPercent ?? 10}٪)، مالیات تکلیفی ({currentProject?.isTaxExempt ? 0 : (currentProject?.taxPercent ?? 3)}٪) و پیش‌پرداخت
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormApplyStatutoryDeductions(false)}
                      className={`p-4 rounded-2xl border text-right transition-all flex items-start gap-3 cursor-pointer ${
                        !formApplyStatutoryDeductions
                          ? 'bg-amber-50/80 border-amber-500 ring-2 ring-amber-500/20'
                          : 'bg-[#faf8f4] border-stone-200 hover:border-stone-300'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-lg flex items-center justify-center mt-0.5 shrink-0 ${
                          !formApplyStatutoryDeductions
                            ? 'bg-amber-500 text-stone-950'
                            : 'bg-white border border-stone-300 text-transparent'
                        }`}
                      >
                        <CheckCircle size={14} />
                      </div>
                      <div>
                        <div className="text-xs font-black text-stone-900">
                          عدم اعمال کسورات قانونی (پرداخت ناخالص)
                        </div>
                        <div className="text-[10px] font-bold text-stone-500 mt-1 leading-relaxed">
                          خالص قابل پرداخت بدون کسر بیمه، حسن انجام کار و مالیات محاسبه می‌شود
                        </div>
                      </div>
                    </button>
                  </div>

                  {formApplyStatutoryDeductions && (
                    <div className="pt-2 flex flex-wrap items-center justify-between gap-2 bg-[#faf8f4] px-4 py-3 rounded-2xl border border-stone-200/80">
                      <div className="text-xs font-bold text-stone-700">
                        محاسبه مالیات و عوارض ارزش افزوده (VAT):
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setFormApplyVat(true)}
                          className={`px-3 py-1 rounded-xl text-[11px] font-black transition-all cursor-pointer ${
                            formApplyVat ? 'bg-blue-600 text-white' : 'bg-white text-stone-500 border border-stone-200'
                          }`}
                        >
                          لحاظ شود ({(currentProject as any)?.vatPercent ?? 10}٪+)
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormApplyVat(false)}
                          className={`px-3 py-1 rounded-xl text-[11px] font-black transition-all cursor-pointer ${
                            !formApplyVat ? 'bg-stone-800 text-white' : 'bg-white text-stone-500 border border-stone-200'
                          }`}
                        >
                          لحاظ نشود (۰٪)
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="bg-[#faf8f4] border-t border-[#ece5d8] p-5 flex justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl text-xs font-black text-stone-600 hover:bg-stone-200 transition-all cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  onClick={handleConfirmCreate}
                  className="px-6 py-2.5 rounded-xl text-xs font-black bg-stone-900 text-[#ffc745] hover:bg-stone-800 transition-all shadow-md cursor-pointer flex items-center gap-2"
                >
                  <CheckCircle2 size={16} />
                  ثبت پیش‌نویس و ورود به کاربرگ دوره
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Edit Statement Info Modal */}
      {isEditModalOpen && editingStatement && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn" dir="rtl">
          <div className="bg-white rounded-3xl border border-[#ece5d8] shadow-2xl max-w-lg w-full overflow-hidden animate-slideUp text-right">
            {/* Modal Header */}
            <div className="bg-[#faf8f4] border-b border-[#ece5d8] p-6 flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-amber-100 text-amber-700 rounded-xl flex items-center justify-center">
                  <Edit3 size={20} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-stone-800">ویرایش مشخصات صورت‌وضعیت شماره {editingStatement.number}</h3>
                  <p className="text-[10px] text-stone-400 font-bold mt-0.5">
                    {currentUser?.role === 'SYSTEM_ADMIN' 
                      ? 'مدیریت و ویرایش کامل مشخصات، وضعیت و ارجاع توسط مدیر کل سیستم' 
                      : 'ویرایش مشخصات و بازه زمانی دوره صورت‌وضعیت'}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => {
                  setIsEditModalOpen(false);
                  setEditingStatement(null);
                }}
                className="p-2 hover:bg-stone-100 rounded-lg transition-colors text-stone-400 hover:text-stone-600"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto custom-scrollbar">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-stone-500 mb-1.5">شماره صورت‌وضعیت</label>
                  <input
                    type="text"
                    value={editNumber}
                    onChange={(e) => setEditNumber(e.target.value)}
                    className="w-full bg-[#faf8f4] border border-[#e5ded0] rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-amber-500 transition-all text-center"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-stone-500 mb-1.5">تاریخ ثبت</label>
                  <ShamsiDatePicker
                    value={editDate}
                    onChange={(val) => handleDateInput(val, setEditDate)}
                    inputClassName="!bg-[#faf8f4] !border-[#e5ded0] !rounded-xl !px-4 !py-2.5 !text-xs !font-bold outline-none focus:!border-amber-500 transition-all !text-center"
                    placeholder="۱۴۰۲/۰۶/۳۱"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-stone-500 mb-1.5">تاریخ شروع دوره</label>
                  <ShamsiDatePicker
                    value={editStartDate}
                    onChange={(val) => handleDateInput(val, setEditStartDate)}
                    inputClassName="!bg-[#faf8f4] !border-[#e5ded0] !rounded-xl !px-4 !py-2.5 !text-xs !font-bold outline-none focus:!border-amber-500 transition-all !text-center"
                    placeholder="۱۴۰۲/۰۶/۰۱"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-stone-500 mb-1.5">تاریخ پایان دوره</label>
                  <ShamsiDatePicker
                    value={editEndDate}
                    onChange={(val) => handleDateInput(val, setEditEndDate)}
                    inputClassName="!bg-[#faf8f4] !border-[#e5ded0] !rounded-xl !px-4 !py-2.5 !text-xs !font-bold outline-none focus:!border-amber-500 transition-all !text-center"
                    placeholder="۱۴۰۲/۰۶/۳۱"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-stone-500 mb-1.5">نوع صورت‌وضعیت</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'INTERIM', label: 'موقت' },
                    { id: 'PRE_FINAL', label: 'ماقبل قطعی' },
                    { id: 'FINAL', label: 'قطعی' },
                  ].map(tp => (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() => setEditStatementType(tp.id as any)}
                      className={`py-2 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                        editStatementType === tp.id
                          ? 'bg-stone-900 text-[#ffc745] border-stone-900 shadow-xs'
                          : 'bg-[#faf8f4] text-stone-600 border-[#e5ded0] hover:bg-stone-100'
                      }`}
                    >
                      {tp.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-stone-500 mb-1.5">توضیحات صورت‌وضعیت</label>
                <input
                  type="text"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full bg-[#faf8f4] border border-[#e5ded0] rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-amber-500 transition-all"
                  placeholder="توضیحات دوره صورت وضعیت..."
                />
              </div>

              {/* System Admin Specific Controls */}
              {currentUser?.role === 'SYSTEM_ADMIN' && (
                <div className="border-t border-[#ece5d8] pt-4 mt-2 space-y-4">
                  <div className="bg-amber-50/70 p-3 rounded-2xl border border-amber-200/60 text-[11px] font-black text-amber-800 flex items-center gap-2">
                    <Info size={16} className="shrink-0" />
                    تنظیمات اختصاصی مدیر کل سیستم (تغییر وضعیت گردش‌کار و ارجاع در هر شرایط):
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-black text-stone-500 mb-1.5">وضعیت گردش کار</label>
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value as WorkflowStatus)}
                        className="w-full bg-[#faf8f4] border border-[#e5ded0] rounded-xl px-3 py-2.5 text-xs font-bold outline-none focus:border-amber-500 transition-all"
                      >
                        <option value={WorkflowStatus.DRAFT}>پیش‌نویس (DRAFT)</option>
                        <option value={WorkflowStatus.IN_REVIEW}>در حال بررسی داخلی (IN_REVIEW)</option>
                        <option value={WorkflowStatus.APPROVED_INTERNAL}>تایید داخلی پیمانکار (APPROVED_INTERNAL)</option>
                        <option value={WorkflowStatus.SENT_TO_CONSULTANT}>ارسال شده به مشاور (SENT_TO_CONSULTANT)</option>
                        <option value={WorkflowStatus.IN_CONSULTANT_REVIEW}>در حال بررسی مشاور (IN_CONSULTANT_REVIEW)</option>
                        <option value={WorkflowStatus.APPROVED_BY_CONSULTANT}>تایید شده توسط مشاور (APPROVED_BY_CONSULTANT)</option>
                        <option value={WorkflowStatus.SENT_TO_EMPLOYER}>ارسال شده به کارفرما (SENT_TO_EMPLOYER)</option>
                        <option value={WorkflowStatus.IN_EMPLOYER_REVIEW}>در حال بررسی کارفرما (IN_EMPLOYER_REVIEW)</option>
                        <option value={WorkflowStatus.APPROVED_BY_EMPLOYER}>تایید نهایی کارفرما (APPROVED_BY_EMPLOYER)</option>
                        <option value={WorkflowStatus.REJECTED}>رد شده (REJECTED)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black text-stone-500 mb-1.5">کاربر مسئول (ارجاع فعلی)</label>
                      <select
                        value={editAssigneeId}
                        onChange={(e) => setEditAssigneeId(e.target.value)}
                        className="w-full bg-[#faf8f4] border border-[#e5ded0] rounded-xl px-3 py-2.5 text-xs font-bold outline-none focus:border-amber-500 transition-all"
                      >
                        <option value="">بدون ارجاع مستقیم (پیش‌فرض)</option>
                        {orgUsers.filter(u => u.isActive).map((u) => {
                          const uOrg = SystemAdminService.getOrganization(u.orgId);
                          return (
                            <option key={u.id} value={u.id}>
                              {formatUserDisplayFormal(u, uOrg)}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 bg-[#faf8f4] p-3.5 rounded-2xl border border-[#ece5d8]">
                    <input
                      type="checkbox"
                      id="editIsFinalFrozen"
                      checked={editIsFinalFrozen}
                      onChange={(e) => setEditIsFinalFrozen(e.target.checked)}
                      className="w-4 h-4 rounded accent-amber-600 cursor-pointer"
                    />
                    <label htmlFor="editIsFinalFrozen" className="text-xs font-bold text-stone-700 cursor-pointer">
                      سند قفل و نهایی شده است (Final Frozen)
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="bg-[#faf8f4] border-t border-[#ece5d8] p-6 flex justify-end gap-2">
              <button
                onClick={() => {
                  setIsEditModalOpen(false);
                  setEditingStatement(null);
                }}
                className="px-5 py-2.5 rounded-xl text-[10px] font-black text-stone-500 hover:bg-stone-100 transition-all"
              >
                انصراف
              </button>
              <button
                onClick={handleConfirmEdit}
                className="px-6 py-2.5 rounded-xl text-[10px] font-black bg-amber-500 text-stone-950 hover:bg-amber-400 transition-all shadow-md shadow-amber-500/20"
              >
                ذخیره مشخصات
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Workflow Modal */}
      {workflowModalOpen && workflowActionType && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[200] flex items-center justify-center p-4 animate-fadeIn" dir="rtl">
          <div className="bg-white rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="p-6 border-b border-[#ece5d8] flex justify-between items-center bg-[#faf8f4]">
              <h3 className="font-black text-stone-800 flex items-center gap-2">
                <Activity size={20} className="text-stone-900" />
                {workflowActionType === "SUBMIT" && "ارسال جهت بررسی"}
                {workflowActionType === "REASSIGN" && "ارجاع به کارشناس دیگر"}
                {workflowActionType === "APPROVE" &&
                  (currentUser &&
                  (SystemAdminService.getOrganization(currentUser.orgId)?.type === OrganizationType.CONSULTANT ||
                   SystemAdminService.getOrganization(currentUser.orgId)?.type === OrganizationType.EMPLOYER)
                    ? "تایید"
                    : "تایید و ارجاع")}
                {workflowActionType === "FINAL_APPROVE" &&
                  (currentUser && SystemAdminService.getOrganization(currentUser.orgId)?.type === OrganizationType.EMPLOYER
                    ? "تایید و ثبت نهایی"
                    : "تایید نهایی")}
                {workflowActionType === "REJECT" && "رد و بازگشت برای اصلاح"}
                {workflowActionType === "SEND_TO_CONSULTANT" && "ارسال به مشاور"}
                {workflowActionType === "SEND_TO_EMPLOYER" &&
                  (currentUser && SystemAdminService.getOrganization(currentUser.orgId)?.type === OrganizationType.CONSULTANT
                    ? "تایید و ارسال به کارفرما"
                    : "ارسال به کارفرما")}
                {workflowActionType === "RETURN_TO_CONTRACTOR" && "عودت به پیمانکار"}
                {workflowActionType === "RETURN_TO_CONSULTANT" && "عودت به مشاور"}
                {workflowActionType === "UNFREEZE_BY_VARIATION" && "رفع قفل و بازگشایی (Unfreeze)"}
              </h3>
              <button
                onClick={() => {
                  setWorkflowModalOpen(false);
                  setWorkflowActionType(null);
                  setWorkflowComment('');
                }}
                className="p-2 hover:bg-stone-200 rounded-full transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {(currentProject?.contractType === 'LUMP_SUM' || currentProject?.contractType === 'CBS') &&
                (activeClaimedQcSummary.claimedWithOpenNcr > 0 || activeClaimedQcSummary.totalPendingHoldPointsOnClaimed > 0) && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2.5 text-xs font-bold leading-relaxed">
                  <AlertTriangle size={18} className="text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <span>هشدار کنترل کیفیت ({currentProject?.contractType === 'LUMP_SUM' ? 'سرجمع' : 'ساختار شکست CBS'}): روی گره‌ها/مراحل دارای کارکرد در این صورت‌وضعیت، </span>
                    {activeClaimedQcSummary.totalOpenNcrsOnClaimed > 0 && (
                      <span>
                        <span className="font-black font-mono tabular-nums">{activeClaimedQcSummary.totalOpenNcrsOnClaimed}</span> گزارش عدم انطباق (NCR) باز
                      </span>
                    )}
                    {activeClaimedQcSummary.totalOpenNcrsOnClaimed > 0 && activeClaimedQcSummary.totalPendingHoldPointsOnClaimed > 0 && <span> و </span>}
                    {activeClaimedQcSummary.totalPendingHoldPointsOnClaimed > 0 && (
                      <span>
                        <span className="font-black font-mono tabular-nums">{activeClaimedQcSummary.totalPendingHoldPointsOnClaimed}</span> نقطه توقف بازرسی (Hold Point) تاییدنشده
                      </span>
                    )}
                    <span> ثبت شده است. پیش از تصویب نهایی، رفع نقص و تکمیل تاییدات کیفی توصیه می‌شود.</span>
                  </div>
                </div>
              )}
              {currentProject?.contractType === 'COST_PLUS' && projectNonReimbursableReworkTotal > 0 && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2.5 text-xs font-bold leading-relaxed">
                  <AlertTriangle size={18} className="text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <span>هشدار مدیریت پیمان (QC): مبلغ </span>
                    <span className="font-black font-mono tabular-nums">{projectNonReimbursableReworkTotal.toLocaleString('fa-IR')}</span>
                    <span> ریال هزینه دوباره‌کاری غیرقابل استرداد در گزارش‌های NCR ثبت شده است که نباید در پایه محاسبه حق‌الزحمه مدیریت پیمان لحاظ گردد.</span>
                  </div>
                </div>
              )}
              {currentProject?.contractType === 'COST_PLUS' && costPlusCeilingMetrics.isOverCeiling && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 flex items-start gap-2.5 text-xs font-bold leading-relaxed">
                  <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span>هشدار سقف بودجه مدیریت پیمان: جمع هزینه‌های تجمعی و حق‌الزحمه از سقف برآوردی قرارداد فراتر رفته است ({costPlusCeilingMetrics.consumedPct.toFixed(1)}٪).</span>
                  </div>
                </div>
              )}
              {currentProject?.contractType === 'COST_PLUS' && costPlusMissingVoucherCount > 0 && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 flex items-start gap-2.5 text-xs font-bold leading-relaxed">
                  <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span>هشدار اسناد مثبته (Cost-Plus): برای </span>
                    <span className="font-black font-mono tabular-nums">{costPlusMissingVoucherCount.toLocaleString('fa-IR')}</span>
                    <span> ردیف دارای کارکرد در این صورت‌وضعیت هنوز شماره فاکتور / سند مثبته (MRS) ثبت نشده است.</span>
                  </div>
                </div>
              )}
              {(hseArticle21Summary.openSwoCount > 0 || hseArticle21Summary.openPenaltyRial > 0) && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2.5 text-xs font-bold leading-relaxed">
                  <AlertTriangle size={18} className="text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <span>هشدار ایمنی و بهداشت ماده ۲۱ (HSE): </span>
                    {hseArticle21Summary.openSwoCount > 0 && (
                      <span>
                        <span className="font-black font-mono tabular-nums">{hseArticle21Summary.openSwoCount.toLocaleString('fa-IR')}</span> دستور توقف کار (SWO) باز
                      </span>
                    )}
                    {hseArticle21Summary.openSwoCount > 0 && hseArticle21Summary.openPenaltyRial > 0 && <span> و </span>}
                    {hseArticle21Summary.openPenaltyRial > 0 && (
                      <span>
                        مبلغ <span className="font-black font-mono tabular-nums">{hseArticle21Summary.openPenaltyRial.toLocaleString('fa-IR')}</span> {activeCurrency} جریمه باز ماده ۲۱
                      </span>
                    )}
                    <span> ثبت شده است. پیش از تایید یا پرداخت، هماهنگی با واحد HSE توصیه می‌شود.</span>
                  </div>
                </div>
              )}
              {/* Assignee selection */}
              {(() => {
                const ut = (currentUser?.jobTitle || "").trim();
                const ul = (currentUser?.jobLevel || "").trim();
                const isPMOrWorkshopManager =
                  currentUser?.role === "SYSTEM_ADMIN" ||
                  ut.includes("مدیر پروژه") ||
                  ut.includes("سرپرست کارگاه") ||
                  ul.includes("مدیر پروژه") ||
                  ul.includes("سرپرست کارگاه");

                const showAssigneeDropdown =
                  workflowActionType === "SUBMIT" ||
                  workflowActionType === "REASSIGN" ||
                  workflowActionType === "SEND_TO_CONSULTANT" ||
                  workflowActionType === "SEND_TO_EMPLOYER" ||
                  workflowActionType === "APPROVE" ||
                  workflowActionType === "RETURN_TO_CONTRACTOR" ||
                  workflowActionType === "RETURN_TO_CONSULTANT" ||
                  workflowActionType === "REJECT" ||
                  (workflowActionType === "FINAL_APPROVE" && isPMOrWorkshopManager);

                if (showAssigneeDropdown) {
                  return (
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-stone-500 block">
                        {workflowActionType === "SEND_TO_CONSULTANT"
                          ? "انتخاب گیرنده (در مشاور)"
                          : workflowActionType === "SEND_TO_EMPLOYER"
                            ? "انتخاب گیرنده (در کارفرما)"
                            : workflowActionType === "RETURN_TO_CONTRACTOR"
                              ? "انتخاب گیرنده (در پیمانکار)"
                              : workflowActionType === "RETURN_TO_CONSULTANT"
                                ? "انتخاب گیرنده (در مشاور)"
                                : workflowActionType === "APPROVE"
                                  ? "انتخاب گیرنده بعدی (جهت ارجاع)"
                                  : workflowActionType === "REJECT"
                                    ? "انتخاب دریافت‌کننده سند رد شده"
                                    : "انتخاب گیرنده (داخل سازمان)"}
                      </label>
                      <select
                        value={workflowAssignee}
                        onChange={(e) => setWorkflowAssignee(e.target.value)}
                        className="w-full p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-sm font-bold outline-none focus:border-stone-500 transition-all font-sans"
                      >
                        <option value="">انتخاب کنید...</option>
                        {eligibleUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {formatUserDisplayFormal(u, SystemAdminService.getOrganization(u.orgId))}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                }

                return null;
              })()}

              {/* Comments textarea */}
              {(workflowActionType === "REJECT" ||
                workflowActionType === "APPROVE" ||
                workflowActionType === "FINAL_APPROVE" ||
                workflowActionType === "RETURN_TO_CONTRACTOR" ||
                workflowActionType === "RETURN_TO_CONSULTANT" ||
                workflowActionType === "UNFREEZE_BY_VARIATION" ||
                workflowActionType === "SUBMIT" ||
                workflowActionType === "SEND_TO_CONSULTANT" ||
                workflowActionType === "SEND_TO_EMPLOYER" ||
                workflowActionType === "REASSIGN") && (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-stone-500 block">
                    {workflowActionType === "REJECT" ||
                    workflowActionType === "RETURN_TO_CONTRACTOR" ||
                    workflowActionType === "RETURN_TO_CONSULTANT" ||
                    workflowActionType === "UNFREEZE_BY_VARIATION"
                      ? "علت رد/عودت/بازگشایی (اجباری)"
                      : "توضیحات (اختیاری)"}
                  </label>
                  <textarea
                    value={workflowComment}
                    onChange={(e) => setWorkflowComment(e.target.value)}
                    className="w-full p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-sm font-bold outline-none focus:border-stone-500 transition-all min-h-[100px]"
                    placeholder="توضیحات خود را بنویسید..."
                  />
                </div>
              )}

              {/* Electronic Signature Toggle & Status Card (Identical to Technical Office) */}
              {(() => {
                const isNoSignatureAction =
                  workflowActionType === "REJECT" ||
                  workflowActionType === "RETURN_TO_CONTRACTOR" ||
                  workflowActionType === "RETURN_TO_CONSULTANT";

                if (isNoSignatureAction) return null;

                const hrSig = HRService.getUserSignature(currentUser) || currentUser?.signature;
                const isInterOrg =
                  workflowActionType === "SEND_TO_CONSULTANT" ||
                  workflowActionType === "SEND_TO_EMPLOYER" ||
                  workflowActionType === "FINAL_APPROVE";

                return (
                  <div className="space-y-2 border-t border-[#e5ded0] pt-4 mt-2" dir="rtl">
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={attachWorkflowSignature}
                          onChange={(e) => setAttachWorkflowSignature(e.target.checked)}
                          className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer accent-amber-600"
                        />
                        <span className="text-xs font-bold text-stone-800">
                          درج امضای الکترونیکی در گزارشات و سند
                        </span>
                      </label>
                      {isInterOrg ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                          الزامی (بین‌سازمانی)
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-200">
                          اختیاری (درون‌سازمانی)
                        </span>
                      )}
                    </div>

                    {attachWorkflowSignature && (
                      <div className="p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-xl">
                        <SignaturePreviewCard user={currentUser} signature={hrSig} />
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex gap-3 pt-4">
                <button
                  onClick={() => {
                    setWorkflowModalOpen(false);
                    setWorkflowActionType(null);
                    setWorkflowComment('');
                  }}
                  className="flex-1 py-3 rounded-xl bg-stone-100 text-stone-600 font-bold hover:bg-stone-200 transition-all text-sm"
                >
                  انصراف
                </button>
                <button
                  onClick={() => handleWorkflowSubmit()}
                  disabled={(() => {
                    const ut = (currentUser?.jobTitle || "").trim();
                    const ul = (currentUser?.jobLevel || "").trim();
                    const isPMOrWorkshopManager =
                      currentUser?.role === "SYSTEM_ADMIN" ||
                      ut.includes("مدیر پروژه") ||
                      ul.includes("مدیر پروژه") ||
                      ut.includes("سرپرست کارگاه") ||
                      ul.includes("سرپرست کارگاه");
                    
                    if (workflowActionType === "REJECT" && (!workflowComment.trim() || !workflowAssignee)) {
                      return true;
                    }
                    
                    const actionsRequiringAssignee = [
                      "SUBMIT",
                      "RESUBMIT",
                      "REASSIGN",
                      "SEND_TO_CONSULTANT",
                      "SEND_TO_EMPLOYER",
                      "SEND_TO_CONTRACTOR",
                      "RETURN_TO_CONTRACTOR",
                      "RETURN_TO_CONSULTANT"
                    ];
                    
                    // For non-senior roles, APPROVE still requires an assignee (internal referral)
                    if (workflowActionType === "APPROVE" && !isPMOrWorkshopManager && !workflowAssignee) {
                      return true;
                    }

                    if (actionsRequiringAssignee.includes(workflowActionType as string) && !workflowAssignee) {
                      return true;
                    }

                    if ((workflowActionType === "RETURN_TO_CONTRACTOR" ||
                         workflowActionType === "RETURN_TO_CONSULTANT" ||
                         workflowActionType === "UNFREEZE_BY_VARIATION") &&
                        !workflowComment.trim()) {
                      return true;
                    }

                    return false;
                  })()}
                  className={`flex-1 py-3 rounded-xl text-white font-bold shadow-lg transition-all text-sm ${
                    workflowActionType === "REJECT" ||
                    workflowActionType === "RETURN_TO_CONTRACTOR" ||
                    workflowActionType === "RETURN_TO_CONSULTANT"
                      ? "bg-red-500 hover:bg-red-600 shadow-red-500/30"
                      : workflowActionType === "UNFREEZE_BY_VARIATION"
                        ? "bg-amber-500 hover:bg-amber-600 shadow-amber-500/30"
                        : workflowActionType === "APPROVE" ||
                            workflowActionType === "FINAL_APPROVE"
                          ? "bg-emerald-500 hover:bg-emerald-600 shadow-emerald-500/30"
                          : "bg-amber-600 hover:bg-amber-700 shadow-amber-600/30"
                  }`}
                >
                  تایید و انجام
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* History Timeline Modal */}
      {historyModalOpen && historyItem && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[200] flex items-center justify-center p-4 animate-fadeIn" dir="rtl">
          <div className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl max-h-[80vh] flex flex-col text-stone-700">
            <div className="p-6 border-b border-[#ece5d8] flex justify-between items-center bg-[#faf8f4]">
              <h3 className="font-black text-stone-800 flex items-center gap-2 text-sm md:text-base">
                <ScrollText size={20} className="text-stone-600" />
                تاریخچه گردش کار صورت‌وضعیت شماره {historyItem.number}
              </h3>
              <button
                onClick={() => {
                  setHistoryModalOpen(false);
                  setHistoryItem(null);
                }}
                className="p-2 hover:bg-stone-200 rounded-full transition-colors text-stone-500"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-4 text-right" dir="rtl">
              {(!historyItem.workflowHistory || historyItem.workflowHistory.length === 0) ? (
                <div className="text-center text-stone-400 py-8 text-sm font-bold">
                  هیچ رویدادی برای این صورت‌وضعیت ثبت نشده است. (پیش‌نویس اولیه)
                </div>
              ) : (
                [...historyItem.workflowHistory]
                  .sort((a, b) => b.timestamp - a.timestamp)
                  .map((event: any, idx: number) => (
                    <div key={event.id || idx} className="flex gap-4 relative">
                      <div className="flex flex-col items-center">
                        <div
                          className={`w-3 h-3 rounded-full z-10 ${
                            event.action === "APPROVE"
                              ? "bg-emerald-500"
                              : event.action === "REJECT"
                                ? "bg-red-500"
                                : "bg-amber-500"
                          }`}
                        />
                        {idx < (historyItem.workflowHistory?.length || 0) - 1 && (
                          <div className="w-0.5 flex-1 bg-stone-200 my-1" />
                        )}
                      </div>
                      <div className="flex-1 pb-6 text-right" dir="rtl">
                        <div className="flex justify-between items-start mb-1">
                          <span className="font-black text-stone-800 text-xs">
                            {WorkflowService.getActionLabel(event.action, undefined, event.actorUserId)}
                          </span>
                          <span className="text-[10px] text-stone-400 font-bold dir-ltr">
                            {event.timestamp ? new Date(event.timestamp).toLocaleString("fa-IR") : event.date}
                          </span>
                        </div>
                        <WorkflowHistoryParticipants event={event} />
                        {(event.comment || event.comments) && (
                          <div className="text-[10px] text-stone-600 bg-[#faf8f4] p-2.5 rounded-xl border border-[#ece5d8] italic">
                            <span className="block">"{event.comment || event.comments}"</span>
                          </div>
                        )}
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[9px] px-2 py-0.5 rounded bg-stone-100 text-stone-500">
                            {WorkflowService.getStatusLabel(event.fromStatus)}
                          </span>
                          <ArrowLeftCircle
                            size={10}
                            className="text-stone-300"
                          />
                          <span className="text-[9px] px-2 py-0.5 rounded bg-stone-100 text-stone-500">
                            {WorkflowService.getStatusLabel(event.toStatus)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Official 5-Template A4 Print Studio Modal */}
      <CbsStatementsOfficialPrintModal
        isOpen={isReportModalOpen}
        onClose={() => {
          setIsReportModalOpen(false);
          setReportModalStatement(null);
        }}
        initialKind={reportModalKind}
        targetStatement={reportModalStatement as any}
        project={currentProject}
        statements={projectStatements as any}
        nodes={projectNodes as any}
      />

      {/* Generic In-App Confirm Modal */}
      {confirmModal.isOpen && (
        <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs" dir="rtl">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-stone-200 space-y-4 animate-slideUp">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${confirmModal.isDanger ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'}`}>
                <AlertTriangle size={20} />
              </div>
              <h3 className="text-sm font-black text-stone-900">{confirmModal.title}</h3>
            </div>
            <p className="text-xs font-bold text-stone-600 leading-relaxed">{confirmModal.message}</p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
                className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-black transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={confirmModal.onConfirm}
                className={`px-4 py-2 rounded-xl text-white text-xs font-black transition-colors cursor-pointer ${confirmModal.isDanger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-stone-900 hover:bg-stone-800'}`}
              >
                {confirmModal.confirmLabel || 'تایید'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Toast Notification System */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-[200] flex items-center gap-3 bg-stone-900 text-white px-5 py-3.5 rounded-2xl shadow-xl shadow-stone-900/25 border border-stone-850 animate-slideUp" dir="rtl">
          {toast.type === 'success' ? (
            <div className="w-6 h-6 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 size={16} />
            </div>
          ) : toast.type === 'error' ? (
            <div className="w-6 h-6 rounded-lg bg-red-500/20 text-red-400 flex items-center justify-center shrink-0">
              <AlertTriangle size={16} />
            </div>
          ) : (
            <div className="w-6 h-6 rounded-lg bg-amber-500/20 text-blue-400 flex items-center justify-center shrink-0">
              <Info size={16} />
            </div>
          )}
          <p className="text-[11px] font-black font-sans leading-none">{toast.message}</p>
        </div>
      )}

      {/* Cost-Plus Invoiced MRS Vouchers Datalist */}
      <datalist id="cbs-costplus-mrs-vouchers">
        {costPlusVouchers.map((v, i) => (
          <option key={`${v.code}-${i}`} value={v.code}>
            {v.label}
          </option>
        ))}
      </datalist>
    </div>
  );
}
