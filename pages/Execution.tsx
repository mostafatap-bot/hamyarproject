import React, { useState, useEffect, useMemo, useCallback } from "react";
import { appToast } from "../components/ui";
import {
  HardHat,
  CloudSun,
  Calendar,
  Users,
  Hammer,
  Plus,
  Trash2,
  Edit3,
  Save,
  Eye,
  ClipboardCheck,
  Building2,
  ArrowLeftRight,
  BarChart3,
  TrendingUp,
  Info,
  Printer,
  X,
  PlusCircle,
  MinusCircle,
  CheckCircle,
  FileText,
  AlertTriangle,
  Layers,
  Sparkles,
  RefreshCw,
  Search,
  ScrollText,
  Bell,
  ArrowLeftCircle,
  User,
  Send,
  Check,
  RotateCcw,
  CornerUpLeft,
  Undo2,
  ShieldCheck,
  Clock,
  Activity,
  DollarSign,
  FileSignature,
  Truck,
  Target,
  Award,
  Package,
  Copy,
  ShieldAlert,
  Camera,
  Download,
  CheckSquare,
  Image as ImageIcon,
  Maximize2,
  Wrench
} from "lucide-react";
import { 
  Project, 
  EstimateItem, 
  ProjectMinute, 
  MetreRow,
  WorkflowStatus, 
  WorkflowEvent, 
  WorkflowAction,
  DailyReport,
  DailyReportLabor,
  DailyReportMachine,
  DailyReportMaterial,
  DailyReportWorkItem,
  DailyReportProblem,
  DailyReportPhoto,
  MivRecord,
  MivMaterialItem,
  MrsRecord,
  MrvRecord,
  WorkPermit,
  Notification
} from "../types";
import { MOCK_PROJECTS, MOCK_PRICE_LISTS, DEFAULT_CBS_NODES, CbsNode } from "../constants";
import { SystemAdminService } from "../services/systemAdminService";
import { DatabaseBackupService } from "../services/databaseBackupService";
import { DocumentCascadeService } from "../services/documentCascadeService";
import { WorkflowService } from "../services/workflowService";
import { HRService } from "../services/hrService";
import {
  buildBreakdownWorkPackages,
  findMatchingBreakdownPackage,
  isBreakdownProjectType,
} from "../services/minutesMetreService";
import { resolveCostPlusNodeFeeInfo } from "../utils/cbsSync";
import { getTodayShamsi } from "../utils/dateUtils";
import {
  computeExecutionMaterialQuotas,
  makeMaterialSkuKey,
  normalizeMaterialName,
  normalizeMaterialText,
  validateDailyReportMaterialsBeforeSave,
} from "../services/materialsInventoryEngine";
import { formatUserDisplayFormal, resolveFullUserIdentity } from "../src/utils/userFormatter";
import { WorkflowHistoryParticipants, SignaturePreviewCard } from "../src/components/common/WorkflowIdentityBadges";
import { ModuleId, OrganizationType, SystemUser } from "../systemAdminTypes";
import { NotificationService } from "../services/notificationService";
import { ShamsiDatePicker } from "../components/ShamsiDatePicker";
import ExecutionOfficialPrintModal, {
  ExecutionPrintModalInitialState,
} from "../src/components/execution/ExecutionOfficialPrintModal";
import {
  ExecutionReportKind,
  ExecutionWorkspaceInput,
} from "../services/executionReportTemplate";
import { computeEffectivePermitValidity } from "./WorkPermitsTab";

const getPermitExecutionStatus = (p: WorkPermit) => {
  const st = String((p as any).workflowStatus || p.status || "").trim().toUpperCase();
  const isIssued =
    Boolean(p.isFinalFrozen) ||
    st === "APPROVED_BY_CONSULTANT" ||
    st === "APPROVED_FINAL" ||
    st === "APPROVED_BY_EMPLOYER" ||
    st === "APPROVED" ||
    String(p.disciplineRoutingStage || "").trim().toUpperCase() === "ISSUED";
  const validity = computeEffectivePermitValidity(p);
  const isSwo = validity === "SUSPENDED";
  const tag = !isIssued
    ? " [صادر نشده]"
    : isSwo
      ? " [توقف SWO]"
      : validity === "CLOSED"
        ? " [بسته شده]"
        : validity === "EXPIRED"
          ? " [منقضی]"
          : validity === "NOT_STARTED"
            ? " [در انتظار شروع]"
            : " [معتبر ✓]";
  return { isIssued, validity, isSwo, tag };
};
import {
  WorkflowCustodyBadge,
  WorkflowActionToolbar,
  WorkflowPipelineStepper,
} from "../src/components/workflow/WorkflowCustodyBadge";
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  LineChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  Line,
  Area,
  AreaChart
} from "recharts";

// --- Helpers ---
const toEnglishDigits = (str: string) => {
  if (!str) return "";
  const persianDigits = "۰۱۲۳۴۵۶۷۸۹";
  const arabicDigits = "٠١٢٣٤٥٦٧٨٩";
  return String(str).replace(/[۰-۹٠-٩]/g, (d) => {
    const pIdx = persianDigits.indexOf(d);
    if (pIdx !== -1) return pIdx.toString();
    const aIdx = arabicDigits.indexOf(d);
    if (aIdx !== -1) return aIdx.toString();
    return d;
  });
};

const cleanCode = (s: any) => {
  if (!s) return "";
  // 1. Convert to string and English digits
  let cleaned = toEnglishDigits(String(s).trim());
  // 2. Remove all non-numeric characters (dots, slashes, spaces, etc.)
  cleaned = cleaned.replace(/[^0-9]/g, "");
  return cleaned;
};

type ExecutionContractKind = "FEHREST_BAHA" | "CBS" | "LUMP_SUM" | "COST_PLUS";

const resolveExecutionContractType = (contractType?: string): ExecutionContractKind => {
  const norm = String(contractType || "").trim().toUpperCase();
  if (norm === "LUMP_SUM" || norm.includes("سرجمع") || norm.includes("مقطوع")) return "LUMP_SUM";
  if (norm === "COST_PLUS" || norm.includes("مدیریت پیمان") || norm.includes("امانی")) return "COST_PLUS";
  if (norm === "CBS" || norm === "EPC" || norm === "WBS" || norm.includes("ساختار شکست")) return "CBS";
  return "FEHREST_BAHA";
};

const APPROVED_MATERIAL_STATUSES = new Set<string>([
  WorkflowStatus.APPROVED_INTERNAL,
  WorkflowStatus.APPROVED_BY_CONSULTANT,
  WorkflowStatus.APPROVED_BY_EMPLOYER,
  WorkflowStatus.APPROVED_FINAL,
  "APPROVED",
  "FINAL_APPROVED"
]);

export default function Execution() {
  // --- Standard LocalStorage Loader ---
  const loadData = (key: string, defaultValue: any) => {
    try {
      const saved = localStorage.getItem(key);
      return saved && saved !== "undefined" ? JSON.parse(saved) : defaultValue;
    } catch (e) {
      return defaultValue;
    }
  };

  const getStatusBadgeClass = (status: WorkflowStatus) => {
    switch (status) {
      case WorkflowStatus.DRAFT:
        return "bg-stone-100 text-stone-700";
      case WorkflowStatus.IN_REVIEW:
      case WorkflowStatus.IN_CONSULTANT_REVIEW:
      case WorkflowStatus.IN_EMPLOYER_REVIEW:
      case WorkflowStatus.SENT_TO_CONSULTANT:
      case WorkflowStatus.SENT_TO_EMPLOYER:
        return "bg-amber-150 text-amber-800 bg-amber-50";
      case WorkflowStatus.REJECTED:
        return "bg-rose-50 text-rose-700";
      case WorkflowStatus.APPROVED_BY_CONSULTANT:
      case WorkflowStatus.APPROVED_INTERNAL:
        return "bg-emerald-50 text-emerald-700 font-black";
      default:
        return "bg-stone-100 text-stone-700";
    }
  };

  // --- Loaded users & active session context ---
  const [currentUser, setCurrentUser] = useState<SystemUser | null>(() => SystemAdminService.getCurrentUser());

  const canCreateExecution = useMemo(
    () => (currentUser ? SystemAdminService.checkPermission(currentUser.id, ModuleId.EXECUTION, 'create') : false),
    [currentUser]
  );

  useEffect(() => {
    const handleUserChange = () => {
      setCurrentUser(SystemAdminService.getCurrentUser());
    };
    window.addEventListener("storage", handleUserChange);
    window.addEventListener("user-changed", handleUserChange);
    return () => {
      window.removeEventListener("storage", handleUserChange);
      window.removeEventListener("user-changed", handleUserChange);
    };
  }, []);

  const [projects, setProjects] = useState<Project[]>(() => {
    const loaded = loadData("hamyar_projects", MOCK_PROJECTS);
    return Array.isArray(loaded) ? loaded : [];
  });

  const [syncTick, setSyncTick] = useState<number>(0);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" | "warning" | "info" } | null>(null);
  const showToast = useCallback((message: string, type: "success" | "error" | "warning" | "info" = "info") => {
    if (type === "success") appToast.success(message);
    else if (type === "error") appToast.error(message);
    else if (type === "warning") appToast.warning(message);
    else appToast.info(message);
    setToast(null);
  }, []);

  const accessibleProjects = useMemo(() => {
    return projects.filter((p: any) => SystemAdminService.canUserAccessProject(p.id, currentUser));
  }, [projects, currentUser]);

  // --- Core States ---
  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    const saved = localStorage.getItem("hamyar_selected_project_id");
    if (saved && saved !== "undefined" && saved !== "null") return saved;
    return "1";
  });

  useEffect(() => {
    if (accessibleProjects.length > 0 && !accessibleProjects.some(p => String(p.id) === String(selectedProjectId))) {
      setSelectedProjectId(String(accessibleProjects[0].id));
    }
  }, [accessibleProjects, selectedProjectId]);

  useEffect(() => {
    localStorage.setItem("hamyar_selected_project_id", selectedProjectId);
  }, [selectedProjectId]);

  const [activeTab, setActiveTab] = useState<"reports" | "materials" | "tech_office" | "analytics">("reports");
  const [reports, setReports] = useState<DailyReport[]>(() => loadData("hamyar_daily_reports", []));
  const [reportStatusFilter, setReportStatusFilter] = useState<"ALL" | "APPROVED" | "IN_REVIEW" | "DRAFT">("ALL");
  const [reportDateFrom, setReportDateFrom] = useState<string>("");
  const [reportDateTo, setReportDateTo] = useState<string>("");
  const [techOfficeOnlyApproved, setTechOfficeOnlyApproved] = useState<boolean>(false);
  
  // Reload estimates whenever project changes, tab switches, or external modules update
  const [allEstimates, setAllEstimates] = useState<EstimateItem[]>(() => loadData("hamyar_estimates", []));
  useEffect(() => {
    setAllEstimates(loadData("hamyar_estimates", []));
  }, [selectedProjectId, activeTab, syncTick]);

  const estimates = useMemo(() => {
    return allEstimates.filter((e: any) => String(e.projectId) === String(selectedProjectId));
  }, [allEstimates, selectedProjectId]);

  const cbsNodes = useMemo<(CbsNode & { milestoneCondition?: string; costPlusFeePercent?: number; isFeeExempt?: boolean })[]>(() => {
    try {
      const saved = localStorage.getItem("hamyar_cbs_nodes");
      const allNodes: CbsNode[] = saved ? JSON.parse(saved) : DEFAULT_CBS_NODES;
      const proj = projects.find((p: any) => String(p.id) === String(selectedProjectId));
      const contractKind = resolveExecutionContractType(proj?.contractType);
      const wbsMap = new Map<string, any>();
      (proj?.wbsScheduleMapping || proj?.cbsMapping || []).forEach((w: any) => {
        if (w.cbsCode) wbsMap.set(String(w.cbsCode).trim(), w);
      });

      const existing = allNodes.filter(n => (!selectedProjectId || String(n.projectId) === String(selectedProjectId)) && n.isActive !== false);
      if (existing.length > 0) {
        const seenIds = new Set<string>();
        return existing.map((n, idx) => {
          const rawId = String(n.id || `node_auto_${selectedProjectId || 'proj'}_${n.code || idx}_${idx}`);
          const uniqueId = seenIds.has(rawId) ? `${rawId}_dup${idx}` : rawId;
          seenIds.add(uniqueId);
          const wbs = wbsMap.get(String(n.code || '').trim());
          const feeInfo =
            contractKind === 'COST_PLUS'
              ? resolveCostPlusNodeFeeInfo(n, proj, wbs, Number(n.budget || 0))
              : { feePercent: 0, isFeeExempt: false };
          return {
            ...n,
            id: uniqueId,
            milestoneCondition: (n as any).milestoneCondition || wbs?.milestoneCondition || (contractKind === 'LUMP_SUM' ? 'تحویل و تایید صورت‌جلسه انجام مرحله' : ''),
            isFeeExempt: contractKind === 'COST_PLUS' ? feeInfo.isFeeExempt : Boolean((n as any).isFeeExempt),
            costPlusFeePercent:
              contractKind === 'COST_PLUS'
                ? feeInfo.feePercent
                : (n as any).costPlusFeePercent !== undefined
                  ? Number((n as any).costPlusFeePercent)
                  : (wbs?.costPlusFeePercent !== undefined ? Number(wbs.costPlusFeePercent) : 0),
          };
        });
      }

      // Auto-hydrate from project WBS/CBS mapping if not yet in hamyar_cbs_nodes
      const wbsSource = (proj?.wbsScheduleMapping && proj.wbsScheduleMapping.length > 0)
        ? proj.wbsScheduleMapping
        : (proj?.cbsMapping || []);
      if (wbsSource.length > 0) {
        return wbsSource.map((w: any, idx: number) => {
          const feeInfo =
            contractKind === 'COST_PLUS'
              ? resolveCostPlusNodeFeeInfo(w, proj, w, Number(w.allocatedAmount || 0))
              : { feePercent: 0, isFeeExempt: false };
          return {
            id: `node_auto_${selectedProjectId}_${String(w.cbsCode || idx).replace(/\./g, '_')}_${idx}`,
            projectId: selectedProjectId,
            code: String(w.cbsCode || '').trim(),
            title: w.description || `فعالیت ${w.cbsCode}`,
            parentId: null,
            level: 1,
            sortOrder: idx + 1,
            status: 'APPROVED' as any,
            unit: w.unit || (contractKind === 'LUMP_SUM' ? 'مرحله' : contractKind === 'COST_PLUS' ? 'بسته هزینه' : 'پروژه'),
            weightPercent: Number(w.weightPercent || 0),
            budget: Number(w.allocatedAmount || 0),
            quantity: Number(w.quantity || 1),
            unitPrice: Number(w.unitPrice || w.allocatedAmount || 0),
            isActive: true,
            milestoneCondition: w.milestoneCondition || (contractKind === 'LUMP_SUM' ? 'تحویل و تایید صورت‌جلسه انجام مرحله' : ''),
            isFeeExempt: contractKind === 'COST_PLUS' ? feeInfo.isFeeExempt : Boolean(w.isFeeExempt),
            costPlusFeePercent: contractKind === 'COST_PLUS' ? feeInfo.feePercent : (w.costPlusFeePercent !== undefined ? Number(w.costPlusFeePercent) : 0),
          };
        });
      }

      return DEFAULT_CBS_NODES;
    } catch (e) {
      return DEFAULT_CBS_NODES;
    }
  }, [selectedProjectId, projects, syncTick]);

  // Identify parent (summary) CBS nodes so Execution work items only record progress against Leaf work packages
  const parentCbsNodeIds = useMemo(() => {
    const parents = new Set<string>();
    cbsNodes.forEach((n) => {
      if (n.parentId) parents.add(String(n.parentId));
    });
    return parents;
  }, [cbsNodes]);

  const leafCbsNodes = useMemo(() => {
    const leaves = cbsNodes.filter((n) => !parentCbsNodeIds.has(String(n.id)));
    return leaves.length > 0 ? leaves : cbsNodes;
  }, [cbsNodes, parentCbsNodeIds]);

  const [mivList, setMivList] = useState<MivRecord[]>(() => loadData("hamyar_mivs", []));
  const [mrsList, setMrsList] = useState<MrsRecord[]>(() => loadData("hamyar_mrs", []));
  const [mrvList, setMrvList] = useState<MrvRecord[]>(() => loadData("hamyar_mrvs", []));
  const [permitsList, setPermitsList] = useState<WorkPermit[]>(() => loadData("hamyar_permits", []));
  const [reportsSearchTerm, setReportsSearchTerm] = useState("");

  useEffect(() => {
    setMivList(loadData("hamyar_mivs", []));
    setMrsList(loadData("hamyar_mrs", []));
    setMrvList(loadData("hamyar_mrvs", []));
    setPermitsList(loadData("hamyar_permits", []));
  }, [selectedProjectId, activeTab, syncTick]);

  useEffect(() => {
    const syncCrossModuleData = () => {
      const loadedProjects = loadData("hamyar_projects", MOCK_PROJECTS);
      if (Array.isArray(loadedProjects)) setProjects(loadedProjects);
      setReports(loadData("hamyar_daily_reports", []));
      setAllEstimates(loadData("hamyar_estimates", []));
      setMivList(loadData("hamyar_mivs", []));
      setMrsList(loadData("hamyar_mrs", []));
      setMrvList(loadData("hamyar_mrvs", []));
      setPermitsList(loadData("hamyar_permits", []));
      setSyncTick((t) => t + 1);
    };
    const events = [
      "permits-updated",
      "hse-records-updated",
      "planning-updated",
      "qc-updated",
      "storage",
      "projects-updated",
      "cbs-nodes-updated",
      "cbs-contracts-updated",
      "materials-updated",
      "hamyar-materials-extra-updated",
      "hamyar_remote_sync_completed",
      "hamyar_database_restored"
    ];
    events.forEach((ev) => window.addEventListener(ev, syncCrossModuleData));
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, syncCrossModuleData));
    };
  }, []);
  
  // Modal controllers
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingReport, setEditingReport] = useState<DailyReport | null>(null);
  const [viewingReport, setViewingReport] = useState<DailyReport | null>(null);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyItem, setHistoryItem] = useState<DailyReport | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [reportToDeleteId, setReportToDeleteId] = useState<string | null>(null);
  const [officialPrintState, setOfficialPrintState] = useState<ExecutionPrintModalInitialState | null>(null);

  // Execution-specific Notifications State
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [highlightedRecordId, setHighlightedRecordId] = useState<string | null>(null);
  const unreadCount = useMemo(
    () => notifications.filter((n) => n.status === "UNREAD").length,
    [notifications]
  );

  // Load user execution-specific notifications
  useEffect(() => {
    if (currentUser) {
      setNotifications(
        NotificationService.getUserNotifications(currentUser.id).filter(
          (n) => n.module === "EXECUTION"
        ),
      );
    }
  }, [currentUser]);

  // Listen for notification updates
  useEffect(() => {
    const handleNotificationUpdate = () => {
      if (currentUser) {
        setNotifications(
          NotificationService.getUserNotifications(currentUser.id).filter(
            (n) => n.module === "EXECUTION"
          ),
        );
        setUnreadRecordIds(NotificationService.getUnreadRecordIds(currentUser.id));
      }
    };
    window.addEventListener("notification-updated", handleNotificationUpdate);
    return () =>
      window.removeEventListener(
        "notification-updated",
        handleNotificationUpdate,
      );
  }, [currentUser]);

  const [unreadRecordIds, setUnreadRecordIds] = useState<Set<string>>(() => {
    return currentUser ? NotificationService.getUnreadRecordIds(currentUser.id) : new Set();
  });

  const handleReportRowClick = (reportId: string) => {
    if (currentUser && unreadRecordIds.has(String(reportId))) {
      NotificationService.markRecordAsRead(String(reportId), currentUser.id);
      setUnreadRecordIds((prev) => {
        const next = new Set(prev);
        next.delete(String(reportId));
        return next;
      });
    }
  };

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

  // Listen for global notification clicks and load/deep link on mount
  useEffect(() => {
    const handleGlobalClick = (e: Event) => {
      const customEvent = e as CustomEvent<Notification>;
      if (customEvent.detail && customEvent.detail.module === "EXECUTION") {
        handleNotificationClick(customEvent.detail);
      }
    };
    window.addEventListener("hamyar-notification-clicked", handleGlobalClick);
    return () => {
      window.removeEventListener("hamyar-notification-clicked", handleGlobalClick);
    };
  }, [reports, currentUser]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const recordId = params.get("recordId");
    const projectId = params.get("projectId");
    const tab = params.get("tab");
    if (recordId && (tab === "reports" || !tab)) {
      if (projectId) {
        setSelectedProjectId(projectId);
      }
      const report = reports.find((r) => r.id === recordId);
      if (report) {
        setActiveTab("reports");
        setHighlightedRecordId(recordId);
        setTimeout(() => {
          const el = document.getElementById(`record-${recordId}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 200);
        setTimeout(() => {
          setHighlightedRecordId(null);
          window.history.replaceState({}, "", window.location.pathname);
        }, 3500);
      }
    }
  }, [reports]);

  const handleNotificationClick = (notification: Notification) => {
    if (currentUser) {
      if (
        notification.projectId &&
        currentUser.projectIds &&
        !currentUser.projectIds.includes(notification.projectId)
      ) {
        NotificationService.markAsRead(notification.id);
        showToast("دسترسی به این پروژه برای شما مجاز نیست.", "error");
        return;
      }
    }

    // Check if report exists
    const report = reports.find((r) => r.id === notification.recordId);
    if (!report) {
      NotificationService.markAsRead(notification.id);
      showToast("این گزارش روزانه دیگر در دسترس نیست یا حذف شده است.", "warning");
      return;
    }

    // Mark as read
    NotificationService.markAsRead(notification.id);
    if (notification.recordId && currentUser) {
      NotificationService.markRecordAsRead(notification.recordId, currentUser.id);
      setUnreadRecordIds((prev) => {
        const next = new Set(prev);
        next.delete(String(notification.recordId));
        return next;
      });
    }
    setShowNotifications(false);

    // Set project ID and tab
    if (notification.projectId) {
      setSelectedProjectId(notification.projectId);
    }
    setActiveTab('reports');
    setHighlightedRecordId(notification.recordId);

    // Scroll to the row in the table
    setTimeout(() => {
      const el = document.getElementById(`record-${notification.recordId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 200);

    // Remove highlight after 3.5 seconds
    setTimeout(() => {
      setHighlightedRecordId(null);
    }, 3500);
  };

  const handleMarkAllRead = () => {
    if (currentUser) {
      notifications.forEach((n) => {
        if (n.status === "UNREAD") {
          NotificationService.markAsRead(n.id);
        }
      });
    }
  };

  // Workflow Action Modal
  const [isWorkflowModalOpen, setIsWorkflowModalOpen] = useState(false);
  const [workflowTarget, setWorkflowTarget] = useState<DailyReport | null>(null);
  const [workflowActionType, setWorkflowActionType] = useState<WorkflowAction | null>(null);
  const [workflowComment, setWorkflowComment] = useState("");
  const [workflowAssignee, setWorkflowAssignee] = useState("");
  const [orgUsers, setOrgUsers] = useState<any[]>([]);
  const [attachWorkflowSignature, setAttachWorkflowSignature] = useState(true);

  // Integration states
  const [isMinuteGenerationOpen, setIsMinuteGenerationOpen] = useState(false);
  const [selectedWorkItemIds, setSelectedWorkItemIds] = useState<string[]>([]);
  const [minuteNumber, setMinuteNumber] = useState("");
  const [minuteDate, setMinuteDate] = useState("");
  const [minuteDesc, setMinuteDesc] = useState("");
  const [minuteLoc, setMinuteLoc] = useState("");
  const [minuteRecipient, setMinuteRecipient] = useState("");

  const currentProject = useMemo(() => {
    return projects.find((proj: any) => proj.id === selectedProjectId) || projects[0] || ({} as Project);
  }, [projects, selectedProjectId]);

  // Helper to extract role key from user title and organization
  const getRoleKeyForUser = useCallback((user: any): string => {
    if (!user) return 'contractor_tech';
    return HRService.getUserHRProfile(user).roleKey;
  }, []);


  // Unified normalized composite-SKU quotas (MIV - MRV - prior Daily Reports)
  const executionMaterialQuotas = useMemo(
    () =>
      computeExecutionMaterialQuotas({
        projectId: selectedProjectId,
        mrsList,
        mivList,
        mrvList,
        reports,
      }),
    [selectedProjectId, mrsList, mivList, mrvList, reports],
  );

  const mivConsumptionSummary = executionMaterialQuotas.mivQuotas;
  const approvedMrsMaterials = executionMaterialQuotas.mrsMaterials;

  // Exclude editingReport's own previously saved consumption when validating remaining MIV balance inside the form modal
  const getMivValidationSummary = useCallback(
    (materialName: string, unit?: string) => {
      const cleanName = normalizeMaterialText(materialName);
      if (!cleanName) return null;
      const cleanUnit = normalizeMaterialText(unit);
      const exactKey = cleanUnit ? makeMaterialSkuKey(cleanName, cleanUnit) : '';
      let base = exactKey ? executionMaterialQuotas.quotaBySku.get(exactKey) : undefined;
      if (!base) {
        const sameName = mivConsumptionSummary.filter(
          (s) => normalizeMaterialName(s.materialName) === normalizeMaterialName(cleanName),
        );
        if (!cleanUnit && sameName.length === 1) base = sameName[0];
        else if (!cleanUnit && sameName.length > 0) base = sameName[0];
      }
      if (!base) return null;
      if (!editingReport) return base;
      const prevSavedInThisReport = (editingReport.materials || [])
        .filter((m) => {
          if (normalizeMaterialName(m.materialName) !== normalizeMaterialName(base!.materialName)) {
            return false;
          }
          const mUnit = normalizeMaterialText(m.unit);
          return !mUnit || mUnit === normalizeMaterialText(base!.unit);
        })
        .reduce((sum, m) => sum + Number(m.consumedQty || 0), 0);
      const otherReportsConsumed = Math.max(0, base.consumedQty - prevSavedInThisReport);
      const availableForThisReport = Math.max(0, base.netIssuedQuota - otherReportsConsumed);
      return {
        ...base,
        consumedQty: otherReportsConsumed,
        remainingQty: availableForThisReport,
      };
    },
    [executionMaterialQuotas, mivConsumptionSummary, editingReport],
  );

  // Active/Approved Work Permits for the project
  const projectPermits = useMemo(() => {
    return permitsList.filter((p) => String(p.projectId) === String(selectedProjectId));
  }, [permitsList, selectedProjectId]);

  // Executive KPI Summary for the active project
  const executionKpis = useMemo(() => {
    const projReports = reports.filter((r) => String(r.projectId) === String(selectedProjectId));
    const approvedCount = projReports.filter((r) =>
      [
        WorkflowStatus.APPROVED_BY_CONSULTANT,
        WorkflowStatus.APPROVED_INTERNAL,
        WorkflowStatus.APPROVED_BY_EMPLOYER,
        WorkflowStatus.APPROVED_FINAL,
        WorkflowStatus.SENT_TO_EMPLOYER
      ].includes(r.status as any)
    ).length;

    let totalLaborManDays = 0;
    let totalLaborManHours = 0;
    let totalMachineActiveHours = 0;
    let totalMachineStandbyHours = 0;
    let totalStoppageHours = 0;
    let safeDaysCount = 0;
    let activeProblemsCount = 0;

    projReports.forEach((r) => {
      (r.labor || []).forEach((l) => {
        totalLaborManDays += Number(l.count || 0);
        totalLaborManHours += Number(l.count || 0) * Number(l.workHours || 0);
      });
      (r.machinery || []).forEach((m) => {
        totalMachineActiveHours += Number(m.activeHours || 0);
        totalMachineStandbyHours += Number(m.standbyHours || 0);
      });
      totalStoppageHours += Number(r.stoppageHours || 0);
      if (!r.hseStatus || r.hseStatus === "SAFE") safeDaysCount++;
      (r.problems || []).forEach((p) => {
        if (!p.resolved) activeProblemsCount++;
        totalStoppageHours += Number(p.stoppageHours || 0);
      });
    });

    return {
      totalReports: projReports.length,
      approvedCount,
      totalLaborManDays,
      totalLaborManHours,
      totalMachineActiveHours,
      totalMachineStandbyHours,
      totalStoppageHours,
      safeDaysCount,
      activeProblemsCount,
      activePermitsCount: projectPermits.length
    };
  }, [reports, selectedProjectId, projectPermits]);

  const resolvedContractType = useMemo<ExecutionContractKind>(() => {
    return resolveExecutionContractType(currentProject?.contractType);
  }, [currentProject]);

  // Cross-Module Live Site Blockers (QC Open NCRs, QC Pending Hold Points, HSE Open NCRs/SWO, Suspended/Expired Work Permits)
  const siteBlockers = useMemo(() => {
    const qcNcrs = (loadData("hamyar_qc_ncrs", []) as any[]).filter(
      (n) =>
        String(n.projectId || "") === String(selectedProjectId) &&
        n.status !== "CLOSED" &&
        n.status !== "VERIFIED" &&
        n.workflowStatus !== WorkflowStatus.APPROVED_BY_EMPLOYER &&
        n.workflowStatus !== WorkflowStatus.APPROVED_FINAL
    );
    const qcHoldPointRfis = (loadData("hamyar_qc_inspections", []) as any[]).filter(
      (i) =>
        String(i.projectId || "") === String(selectedProjectId) &&
        (i.itpPointType === "HOLD" || i.inspectionPointType === "HOLD_POINT") &&
        i.status !== "APPROVED" &&
        i.status !== "PASSED" &&
        i.workflowStatus !== WorkflowStatus.APPROVED_BY_EMPLOYER &&
        !i.isFinalFrozen
    );
    const hseNcrs = (loadData("hamyar_hse_ncrs", []) as any[]).filter(
      (n) => String(n.projectId || "") === String(selectedProjectId) && n.status !== "CLOSED"
    );
    const suspendedOrExpiredPermits = projectPermits.filter(
      (p) =>
        p.validityStatus === "SUSPENDED" ||
        p.validityStatus === "EXPIRED" ||
        Boolean(p.suspensionReason)
    );
    const qcStoppageHours = qcNcrs.reduce((sum, n) => sum + Number(n.stoppageHours || 0), 0);
    return {
      openQcNcrCount: qcNcrs.length,
      pendingHoldPointRfiCount: qcHoldPointRfis.length,
      qcStoppageHours,
      openHseNcrCount: hseNcrs.length,
      flaggedPermitCount: suspendedOrExpiredPermits.length,
      total: qcNcrs.length + qcHoldPointRfis.length + hseNcrs.length + suspendedOrExpiredPermits.length
    };
  }, [selectedProjectId, projectPermits, syncTick]);

  // Contract-Aware Executive Analytics Summary (Cost-Plus Financial Burn, Lump-Sum Gates, Stoppage Breakdown)
  const contractAnalyticsSummary = useMemo(() => {
    const activeReports = reports.filter(
      (r) => String(r.projectId) === String(selectedProjectId) && r.status !== WorkflowStatus.REJECTED
    );

    const costByCategory: Record<string, number> = {
      LABOR_SUBCONTRACTOR: 0,
      MATERIAL: 0,
      MACHINERY: 0,
      OVERHEAD_PETTY_CASH: 0
    };
    let totalActualCost = 0;
    let totalEstimatedFee = 0;
    let totalResourceDirectCost = 0;

    let milestoneVerified = 0;
    let milestoneAchieved = 0;
    let milestoneInProgress = 0;
    let totalAchievedWeight = 0;
    let totalCbsWeightLogged = 0;

    const stoppageByCause: Record<string, number> = {
      WEATHER: 0,
      EMPLOYER_DELAY: 0,
      MATERIAL: 0,
      MACHINERY: 0,
      HSE: 0,
      TECHNICAL: 0,
      ADMINISTRATIVE: 0,
      GENERAL_STOPPAGE: 0
    };

    const defaultFeePct = Number(
      (currentProject as any)?.costPlusTerms?.baseManagementFeePercent ??
      (currentProject as any)?.costPlusTerms?.managementFeePercent ??
      0
    );

    activeReports.forEach((r) => {
      if (Number(r.stoppageHours || 0) > 0) {
        stoppageByCause.GENERAL_STOPPAGE += Number(r.stoppageHours || 0);
      }
      (r.problems || []).forEach((p) => {
        const hrs = Number(p.stoppageHours || 0);
        if (hrs > 0) {
          const cat = p.category || "TECHNICAL";
          stoppageByCause[cat] = (stoppageByCause[cat] || 0) + hrs;
        }
      });

      (r.labor || []).forEach((l) => {
        totalResourceDirectCost += Number(l.dailyWageCost || 0);
      });
      (r.machinery || []).forEach((m) => {
        totalResourceDirectCost += Number(m.dailyRentalCost || 0);
      });
      (r.materials || []).forEach((m) => {
        totalResourceDirectCost += Number(m.directCost || 0);
      });

      (r.workItems || []).forEach((wi) => {
        totalCbsWeightLogged += Number(wi.weightPercent || 0);
        if (resolvedContractType === "COST_PLUS") {
          const cost = Number(wi.actualCost || 0);
          const matchedNode = cbsNodes.find(
            (n) =>
              (wi.cbsNodeId && String(n.id) === String(wi.cbsNodeId)) ||
              (wi.itemCode && String(n.code || "").trim() === String(wi.itemCode || "").trim())
          );
          const feeInfo = resolveCostPlusNodeFeeInfo(
            matchedNode || { costCategory: wi.costCategory },
            currentProject,
            undefined,
            cost
          );
          const feePct = feeInfo.isFeeExempt
            ? 0
            : wi.costPlusFeePercent !== undefined
              ? Number(wi.costPlusFeePercent)
              : feeInfo.feePercent ?? defaultFeePct;
          totalActualCost += cost;
          totalEstimatedFee += (cost * feePct) / 100;
          const cat = wi.costCategory || "LABOR_SUBCONTRACTOR";
          costByCategory[cat] = (costByCategory[cat] || 0) + cost;
        } else if (resolvedContractType === "LUMP_SUM") {
          if (wi.milestoneStatus === "VERIFIED") {
            milestoneVerified++;
            totalAchievedWeight += Number(wi.weightPercent || 0);
          } else if (wi.milestoneStatus === "ACHIEVED") {
            milestoneAchieved++;
            totalAchievedWeight += Number(wi.weightPercent || 0);
          } else {
            milestoneInProgress++;
          }
        }
      });
    });

    const contractBudget = Number(currentProject?.initialBudget || 0);
    const reimbursableTotal = totalActualCost + totalEstimatedFee;
    const budgetBurnPercent = contractBudget > 0 ? Number(((reimbursableTotal / contractBudget) * 100).toFixed(1)) : 0;
    const totalStoppageAll = Object.values(stoppageByCause).reduce((s, v) => s + v, 0);

    return {
      costByCategory,
      totalActualCost,
      totalEstimatedFee,
      reimbursableTotal,
      totalResourceDirectCost,
      contractBudget,
      budgetBurnPercent,
      milestoneVerified,
      milestoneAchieved,
      milestoneInProgress,
      totalAchievedWeight: Number(Math.min(100, totalAchievedWeight).toFixed(2)),
      totalCbsWeightLogged: Number(Math.min(100, totalCbsWeightLogged).toFixed(2)),
      stoppageByCause,
      totalStoppageAll
    };
  }, [reports, selectedProjectId, resolvedContractType, currentProject]);

  // Open Site Issues & Action Tracker across non-rejected reports
  const openSiteIssues = useMemo(() => {
    const issues: {
      reportId: string;
      reportNumber: string;
      reportDate: string;
      reportStatus: WorkflowStatus;
      isFinalFrozen?: boolean;
      problem: DailyReportProblem;
    }[] = [];

    reports
      .filter((r) => String(r.projectId) === String(selectedProjectId) && r.status !== WorkflowStatus.REJECTED)
      .sort((a, b) => toEnglishDigits(b.date || "").localeCompare(toEnglishDigits(a.date || "")))
      .forEach((r) => {
        (r.problems || []).forEach((p) => {
          if (!p.resolved) {
            issues.push({
              reportId: r.id,
              reportNumber: r.reportNumber,
              reportDate: r.date,
              reportStatus: r.status,
              isFinalFrozen: r.isFinalFrozen,
              problem: p
            });
          }
        });
      });

    return issues;
  }, [reports, selectedProjectId]);

  // Subcontractor / Organization Workforce & Machinery Fleet Utilization Analytics
  const resourceProductivityAnalytics = useMemo(() => {
    const activeReports = reports.filter(
      (r) => String(r.projectId) === String(selectedProjectId) && r.status !== WorkflowStatus.REJECTED
    );

    const orgMap: Record<
      string,
      { orgName: string; manDays: number; manHours: number; wageCost: number; roles: Set<string>; activeDays: number }
    > = {};
    const fleetMap: Record<
      string,
      { machineType: string; peakCount: number; activeHours: number; standbyHours: number; breakdownCount: number; rentalCost: number }
    > = {};

    activeReports.forEach((r) => {
      const orgsSeenToday = new Set<string>();
      (r.labor || []).forEach((l) => {
        const org = (l.organization || "پیمانکار اصلی").trim() || "پیمانکار اصلی";
        if (!orgMap[org]) {
          orgMap[org] = { orgName: org, manDays: 0, manHours: 0, wageCost: 0, roles: new Set<string>(), activeDays: 0 };
        }
        const cnt = Number(l.count || 0);
        const hrs = Number(l.workHours || 0);
        orgMap[org].manDays += cnt;
        orgMap[org].manHours += cnt * hrs;
        orgMap[org].wageCost += Number(l.dailyWageCost || 0);
        if (l.role) orgMap[org].roles.add(l.role.trim());
        orgsSeenToday.add(org);
      });
      orgsSeenToday.forEach((org) => {
        if (orgMap[org]) orgMap[org].activeDays += 1;
      });

      (r.machinery || []).forEach((m) => {
        const mType = (m.machineType || "ماشین‌آلات عمومی").trim() || "ماشین‌آلات عمومی";
        if (!fleetMap[mType]) {
          fleetMap[mType] = { machineType: mType, peakCount: 0, activeHours: 0, standbyHours: 0, breakdownCount: 0, rentalCost: 0 };
        }
        fleetMap[mType].peakCount = Math.max(fleetMap[mType].peakCount, Number(m.count || 0));
        fleetMap[mType].activeHours += Number(m.activeHours || 0);
        fleetMap[mType].standbyHours += Number(m.standbyHours || 0);
        if (m.status === "BREAKDOWN" || m.status === "REPAIR") {
          fleetMap[mType].breakdownCount += 1;
        }
        fleetMap[mType].rentalCost += Number(m.dailyRentalCost || 0);
      });
    });

    const subcontractorSummary = Object.values(orgMap)
      .map((item) => ({
        ...item,
        rolesList: Array.from(item.roles).slice(0, 4)
      }))
      .sort((a, b) => b.manHours - a.manHours);

    const fleetUtilizationSummary = Object.values(fleetMap)
      .map((item) => {
        const totalHrs = item.activeHours + item.standbyHours;
        const utilizationPct = totalHrs > 0 ? Number(((item.activeHours / totalHrs) * 100).toFixed(1)) : 0;
        return {
          ...item,
          totalHrs,
          utilizationPct
        };
      })
      .sort((a, b) => b.totalHrs - a.totalHrs);

    return {
      subcontractorSummary,
      fleetUtilizationSummary
    };
  }, [reports, selectedProjectId]);

  const contractTypeMeta = useMemo(() => {
    const ct = resolvedContractType;
    if (ct === "CBS") {
      return {
        code: "CBS" as ExecutionContractKind,
        badge: "پیمان ساختار شکست کار و هزینه (CBS / EPC)",
        workItemsTitle: "کارکرد احجام و درصد پیشرفت ساختار شکست (CBS)",
        techOfficeBtn: "ارسال کارکردهای CBS به صورت‌وضعیت",
        color: "bg-amber-100 text-amber-900 border-amber-300"
      };
    }
    if (ct === "LUMP_SUM") {
      return {
        code: "LUMP_SUM" as ExecutionContractKind,
        badge: "پیمان سرجمع / مقطوع (مبتنی بر مایلستون و مراحل پرداخت)",
        workItemsTitle: "پیشرفت مراحل پرداخت و تحقق مایلستون‌ها (سرجمع)",
        techOfficeBtn: "ارسال پیشرفت مایلستون‌ها به صورت‌وضعیت سرجمع",
        color: "bg-indigo-100 text-indigo-900 border-indigo-300"
      };
    }
    if (ct === "COST_PLUS") {
      return {
        code: "COST_PLUS" as ExecutionContractKind,
        badge: "پیمان مدیریت پیمان / امانی (هزینه واقعی + حق‌الزحمه)",
        workItemsTitle: "هزینه‌های مستقیم اجرایی و اسناد مثبته (مدیریت پیمان)",
        techOfficeBtn: "ارسال اسناد هزینه به صورت‌وضعیت مدیریت پیمان",
        color: "bg-emerald-100 text-emerald-900 border-emerald-300"
      };
    }
    return {
      code: "FEHREST_BAHA" as ExecutionContractKind,
      badge: "پیمان فهرست‌بهایی (متره و برآورد احجام)",
      workItemsTitle: "کارکرد احجام عملیاتی (فهرست بها / برآورد)",
      techOfficeBtn: "تجمیع و صدور پیش‌نویس صورت‌جلسه کارگاهی",
      color: "bg-blue-100 text-blue-900 border-blue-300"
    };
  }, [resolvedContractType]);

  // General Material Report aggregation across non-rejected reports (even non-MIV)
  const materialsGeneralReport = useMemo(() => {
    const reportMap: { [name: string]: { name: string; unit: string; totalReceived: number; totalConsumed: number } } = {};
    
    reports
      .filter((r) => String(r.projectId) === String(selectedProjectId) && r.status !== WorkflowStatus.REJECTED)
      .forEach((r) => {
        (r.materials || []).forEach((m) => {
          if (!m.materialName) return;
          const key = m.materialName.trim();
          if (!reportMap[key]) {
            reportMap[key] = {
              name: key,
              unit: m.unit || "واحد",
              totalReceived: 0,
              totalConsumed: 0
            };
          }
          reportMap[key].totalReceived += Number(m.receivedQty || 0);
          reportMap[key].totalConsumed += Number(m.consumedQty || 0);
        });
      });

    return Object.values(reportMap);
  }, [reports, selectedProjectId]);

  // Chronological material ledger with true cumulative running balance per material
  const materialLedgerRows = useMemo(() => {
    const sortedReports = [...reports]
      .filter((r) => String(r.projectId) === String(selectedProjectId) && r.status !== WorkflowStatus.REJECTED)
      .sort((a, b) => toEnglishDigits(a.date || "").localeCompare(toEnglishDigits(b.date || "")));

    const runningBalance: Record<string, number> = {};
    const rows: Array<DailyReportMaterial & { date: string; reportNumber: string; dayDelta: number; cumulativeBalance: number }> = [];

    sortedReports.forEach((r) => {
      (r.materials || []).forEach((m) => {
        const key = (m.materialName || "").trim();
        const rec = Number(m.receivedQty || 0);
        const cons = Number(m.consumedQty || 0);
        const dayDelta = rec - cons;
        runningBalance[key] = (runningBalance[key] || 0) + dayDelta;
        rows.push({
          ...m,
          date: r.date,
          reportNumber: r.reportNumber,
          dayDelta,
          cumulativeBalance: runningBalance[key],
        });
      });
    });

    return rows;
  }, [reports, selectedProjectId]);


  const userOrgType = useMemo(() => {
    if (!currentUser) return null;
    return SystemAdminService.getOrganization(currentUser.orgId)?.type;
  }, [currentUser]);

  // Candidates in own organization (following organization visibility rules)
  const techOfficeRecipientCandidates = useMemo(() => {
    if (!currentUser) return [];
    
    const isUserPm = (currentUser.jobTitle || "").includes("مدیر پروژه") || 
                     (currentUser.jobLevel || "").includes("مدیر پروژه") || 
                     (currentUser.role as string) === "PROJECT_MANAGER" || 
                     (currentUser.username || "").toLowerCase().includes("pm");
                     
    const isUserSuperintendent = (currentUser.jobTitle || "").includes("سرپرست کارگاه") || 
                                 (currentUser.jobLevel || "").includes("سرپرست کارگاه") || 
                                 (currentUser.username || "").toLowerCase().includes("superintendent");

    return SystemAdminService.getUsers().filter(u => {
      if (!u.isActive) return false;
      
      // Rule 1: "فقط کاربرهای سازمان خودش رو ببینه" (only see users of their own organization)
      if (u.orgId !== currentUser.orgId) return false;
      
      const isTargetPm = (u.jobTitle || "").includes("مدیر پروژه") || 
                         (u.jobLevel || "").includes("مدیر پروژه") || 
                         (u.role as string) === "PROJECT_MANAGER" || 
                         (u.username || "").toLowerCase().includes("pm");
                         
      // Rule 2: "مدیر پروژه سازمان کاربرهای خودش رو ببینه" (PM can see everyone in their org)
      // Rule 3: "سرپرست کارگاه هم همه کاربر ها رو ببینه در سازمان" (Superintendent can see everyone in their org)
      // Rule 4: "بقیه کاربرها مدیر پروژه سازمان رو نبینند" (Others can NOT see PM)
      if (!isUserPm && !isUserSuperintendent) {
        if (isTargetPm) return false;
      }
      
      return true;
    });
  }, [currentUser]);

  const saveReports = (newReports: DailyReport[]) => {
    setReports(newReports);
    localStorage.setItem("hamyar_daily_reports", JSON.stringify(newReports));
    window.dispatchEvent(new Event("daily-reports-updated"));
    window.dispatchEvent(new Event("storage"));
    void DatabaseBackupService.flushPendingSync(["hamyar_daily_reports"]);
  };

  // --- Dynamic Form Handler States ---
  const [formNumber, setFormNumber] = useState("");
  const [formDate, setFormDate] = useState("");
  const [formWeather, setFormWeather] = useState("آفتابی");
  const [formMinTemp, setFormMinTemp] = useState<number>(20);
  const [formMaxTemp, setFormMaxTemp] = useState<number>(30);
  const [formShift, setFormShift] = useState<"DAY" | "NIGHT" | "BOTH">("DAY");
  const [formEffectiveHours, setFormEffectiveHours] = useState<number>(8);
  const [formStoppageHours, setFormStoppageHours] = useState<number>(0);
  const [formStoppageReason, setFormStoppageReason] = useState<string>("");
  const [formHseStatus, setFormHseStatus] = useState<"SAFE" | "NEAR_MISS" | "MINOR_INCIDENT" | "MAJOR_INCIDENT">("SAFE");
  const [formToolboxTalkCount, setFormToolboxTalkCount] = useState<number>(0);
  const [formVisitorsLog, setFormVisitorsLog] = useState<string>("");
  const [formDescriptionRows, setFormDescriptionRows] = useState<{ id: string; text: string }[]>([]);

  const [formLabor, setFormLabor] = useState<DailyReportLabor[]>([]);
  const [formMachinery, setFormMachinery] = useState<DailyReportMachine[]>([]);
  const [formMaterials, setFormMaterials] = useState<DailyReportMaterial[]>([]);
  const [formWorkItems, setFormWorkItems] = useState<DailyReportWorkItem[]>([]);
  const [formProblems, setFormProblems] = useState<DailyReportProblem[]>([]);
  const [formPhotos, setFormPhotos] = useState<DailyReportPhoto[]>([]);
  const [lightboxPhoto, setLightboxPhoto] = useState<DailyReportPhoto | null>(null);

  const photoCategoryLabel = (cat?: string) => {
    if (cat === "QUALITY") return "کنترل کیفیت (QC)";
    if (cat === "HSE") return "ایمنی و بهداشت (HSE)";
    if (cat === "OBSTACLE") return "موانع و معارضین";
    if (cat === "MATERIAL") return "مصالح و انبار";
    return "پیشرفت عملیات";
  };

  // Client-side image compression for compact site photo evidence
  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remainingSlots = Math.max(0, 8 - formPhotos.length);
    if (remainingSlots <= 0) {
      showToast("حداکثر ۸ تصویر مستند برای هر گزارش روزانه قابل پیوست است.", "warning");
      return;
    }

    const filesToProcess = Array.from(files).slice(0, remainingSlots);
    const compressedList: DailyReportPhoto[] = [];

    for (let i = 0; i < filesToProcess.length; i++) {
      const file = filesToProcess[i];
      if (!file.type.startsWith("image/")) continue;
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const img = new Image();
            img.onload = () => {
              const maxWidth = 960;
              const scale = img.width > maxWidth ? maxWidth / img.width : 1;
              const canvas = document.createElement("canvas");
              canvas.width = Math.round(img.width * scale);
              canvas.height = Math.round(img.height * scale);
              const ctx = canvas.getContext("2d");
              if (!ctx) {
                resolve(String(reader.result || ""));
                return;
              }
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL("image/jpeg", 0.72));
            };
            img.onerror = () => reject(new Error("image load failed"));
            img.src = String(reader.result || "");
          };
          reader.onerror = () => reject(new Error("file read failed"));
          reader.readAsDataURL(file);
        });

        compressedList.push({
          id: `ph-${Date.now()}-${i}`,
          caption: file.name.replace(/\.[^/.]+$/, ""),
          location: "",
          category: "PROGRESS",
          dataUrl,
          takenDate: formDate || getTodayShamsi()
        });
      } catch {
        // Ignore unreadable image file
      }
    }

    if (compressedList.length > 0) {
      setFormPhotos((prev) => [...prev, ...compressedList]);
      showToast(`${compressedList.length.toLocaleString("fa-IR")} تصویر به مستندات گزارش روزانه اضافه شد.`, "success");
    }
  };

  const removePhotoItem = (id: string) => {
    setFormPhotos((prev) => prev.filter((p) => p.id !== id));
  };

  // One-click resolve open site issue directly from the Open Issues Tracker
  const handleQuickResolveProblem = (reportId: string, problemId: string) => {
    const targetReport = reports.find((r) => r.id === reportId);
    if (!targetReport) return;
    if (targetReport.isFinalFrozen) {
      showToast("این گزارش قفل نهایی (Frozen) شده است و امکان تغییر وضعیت موانع آن وجود ندارد.", "warning");
      return;
    }
    const updatedReports = reports.map((r) => {
      if (r.id !== reportId) return r;
      return {
        ...r,
        problems: (r.problems || []).map((p) => (p.id === problemId ? { ...p, resolved: true } : p))
      };
    });
    saveReports(updatedReports);
    showToast(`مانع کارگاهی در گزارش ${targetReport.reportNumber} به عنوان «برطرف‌شده» ثبت گردید.`, "success");
  };

  // UTF-8 BOM CSV/Excel Download Utility
  const downloadPersianCsv = (filename: string, headers: string[], rows: (string | number)[][]) => {
    const escapeCell = (val: string | number) => {
      const str = String(val ?? "").replace(/"/g, '""');
      return `"${str}"`;
    };
    const csvLines = [headers.map(escapeCell).join(","), ...rows.map((r) => r.map(escapeCell).join(","))];
    const bom = "\uFEFF";
    const blob = new Blob([bom + csvLines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportReportsCsv = () => {
    const fromBound = toEnglishDigits(reportDateFrom.trim());
    const toBound = toEnglishDigits(reportDateTo.trim());
    const targetReports = reports
      .filter((r) => String(r.projectId) === String(selectedProjectId))
      .filter((r) => {
        const d = toEnglishDigits((r.date || "").trim());
        if (fromBound && d && d < fromBound) return false;
        if (toBound && d && d > toBound) return false;
        return true;
      })
      .sort((a, b) => toEnglishDigits(a.date || "").localeCompare(toEnglishDigits(b.date || "")));

    if (targetReports.length === 0) {
      showToast("گزارشی برای خروجی اکسل در این بازه یافت نشد.", "warning");
      return;
    }

    const headers = [
      "شماره گزارش",
      "تاریخ",
      "نوع قرارداد",
      "وضعیت جوی",
      "شیفت",
      "ساعت کار مفید",
      "ساعت توقف",
      "علت توقف",
      "وضعیت HSE",
      "نفرات TBT",
      "جمع نفرات",
      "جمع نفر-ساعت",
      "ساعت فعال ماشین‌آلات",
      "ساعت بخواب ماشین‌آلات",
      "تعداد ردیف کارکرد",
      "تعداد موانع باز",
      "تعداد تصاویر",
      "وضعیت تایید",
      "تنظیم‌کننده"
    ];
    const rows = targetReports.map((r) => {
      const workers = (r.labor || []).reduce((s, l) => s + Number(l.count || 0), 0);
      const manHrs = (r.labor || []).reduce((s, l) => s + Number(l.count || 0) * Number(l.workHours || 0), 0);
      const activeM = (r.machinery || []).reduce((s, m) => s + Number(m.activeHours || 0), 0);
      const standbyM = (r.machinery || []).reduce((s, m) => s + Number(m.standbyHours || 0), 0);
      const openProbs = (r.problems || []).filter((p) => !p.resolved).length;
      return [
        r.reportNumber,
        r.date,
        contractTypeMeta.badge,
        r.weather || "",
        r.dayShift === "DAY" ? "روزکار" : r.dayShift === "NIGHT" ? "شب‌کار" : "دو شیفت",
        r.effectiveWorkHours ?? 8,
        r.stoppageHours || 0,
        r.stoppageReason || "",
        r.hseStatus || "SAFE",
        r.toolboxTalkCount || 0,
        workers,
        manHrs,
        activeM,
        standbyM,
        (r.workItems || []).length,
        openProbs,
        (r.photos || []).length,
        WorkflowService.getStatusLabel(r.status),
        r.preparedBy || ""
      ];
    });
    downloadPersianCsv(`DailyReports_${currentProject?.contractNumber || selectedProjectId}.csv`, headers, rows);
    showToast("فایل اکسل (CSV) گزارشات روزانه با موفقیت دانلود شد.", "success");
  };

  const handleExportMaterialsCsv = () => {
    const mivMap = new Map(mivConsumptionSummary.map((m) => [m.materialName.trim(), m]));
    const allNames = Array.from(
      new Set([
        ...materialsGeneralReport.map((m) => m.name.trim()),
        ...mivConsumptionSummary.map((m) => m.materialName.trim())
      ])
    );
    if (allNames.length === 0) {
      showToast("داده مصالحی برای خروجی اکسل ثبت نشده است.", "warning");
      return;
    }
    const headers = [
      "نام مصالح",
      "واحد",
      "حواله مصوب MIV",
      "برگشتی MRV",
      "سهمیه خالص MIV",
      "وارده پای کار",
      "مصرف تجمعی کارگاه",
      "مانده سهمیه / تراز"
    ];
    const rows = allNames.map((name) => {
      const gen = materialsGeneralReport.find((m) => m.name.trim() === name);
      const miv = mivMap.get(name);
      const received = gen?.totalReceived || 0;
      const consumed = gen?.totalConsumed || miv?.consumedQty || 0;
      const balance = miv ? miv.remainingQty : received - consumed;
      return [
        name,
        gen?.unit || miv?.unit || "",
        miv ? miv.approvedQty : 0,
        miv ? miv.returnedQty : 0,
        miv ? miv.netIssuedQuota : 0,
        received,
        consumed,
        balance
      ];
    });
    downloadPersianCsv(`MaterialsBalance_${currentProject?.contractNumber || selectedProjectId}.csv`, headers, rows);
    showToast("فایل اکسل (CSV) تراز مصالح کارگاه با موفقیت دانلود شد.", "success");
  };

  const handleExportAnalyticsCsv = () => {
    if (progressMetrics.length === 0 && resourceProductivityAnalytics.fleetUtilizationSummary.length === 0) {
      showToast("داده‌ای برای خروجی اکسل داشبورد تحلیلی ثبت نشده است.", "warning");
      return;
    }
    const headers = ["بخش", "کد / عنوان", "شرح", "واحد", "برآورد / فعال", "کارکرد / بخواب", "درصد پیشرفت / راندمان"];
    const rows: (string | number)[][] = [
      ...progressMetrics.map((pm) => [
        "پیشرفت فیزیکی",
        pm.code,
        pm.description,
        pm.unit,
        pm.estimateQty,
        pm.executedQty,
        `${pm.percent}%`
      ]),
      ...resourceProductivityAnalytics.fleetUtilizationSummary.map((fl) => [
        "راندمان ماشین‌آلات",
        fl.machineType,
        `حداکثر ${fl.peakCount} دستگاه | خرابی: ${fl.breakdownCount} روز`,
        "ساعت",
        fl.activeHours,
        fl.standbyHours,
        `${fl.utilizationPct}%`
      ]),
      ...resourceProductivityAnalytics.subcontractorSummary.map((sub) => [
        "نیروی انسانی / پیمانکار جزء",
        sub.orgName,
        sub.rolesList.join("، "),
        "نفر-ساعت",
        sub.manDays,
        sub.manHours,
        `${sub.activeDays} روز حضور`
      ])
    ];
    downloadPersianCsv(`ExecutionAnalytics_${currentProject?.contractNumber || selectedProjectId}.csv`, headers, rows);
    showToast("فایل اکسل (CSV) تحلیل پیشرفت و بهره‌وری کارگاه دانلود شد.", "success");
  };

  // Search states for physical work items
  const [workItemSearchStates, setWorkItemSearchStates] = useState<{
    [rowId: string]: {
      isSearching: boolean;
      results: EstimateItem[];
    }
  }>({});

  // Helpers to add dynamic rows in form
  const addDescriptionRow = () => {
    setFormDescriptionRows([...formDescriptionRows, { id: "desc-" + Date.now(), text: "" }]);
  };
  const removeDescriptionRow = (id: string) => {
    setFormDescriptionRows(formDescriptionRows.filter(r => r.id !== id));
  };

  const addLaborRow = () => {
    setFormLabor([...formLabor, { id: "l-" + Date.now(), role: "", count: 1, workHours: 8, organization: "", location: "", dailyWageCost: 0, voucherRef: "" }]);
  };
  const removeLaborRow = (id: string) => setFormLabor(formLabor.filter(r => r.id !== id));

  const addMachineryRow = () => {
    setFormMachinery([...formMachinery, { id: "m-" + Date.now(), machineType: "", count: 1, activeHours: 8, standbyHours: 0, status: "ACTIVE", location: "", dailyRentalCost: 0, voucherRef: "" }]);
  };
  const removeMachineryRow = (id: string) => setFormMachinery(formMachinery.filter(r => r.id !== id));

  const addMaterialRow = () => {
    setFormMaterials([...formMaterials, { id: "mat-" + Date.now(), materialName: "", receivedQty: 0, consumedQty: 0, unit: "", location: "", directCost: 0, invoiceRef: "" }]);
  };
  const removeMaterialRow = (id: string) => setFormMaterials(formMaterials.filter(r => r.id !== id));

  const addWorkItemRow = () => {
    const defaultFee = Number(
      (currentProject as any)?.costPlusTerms?.baseManagementFeePercent ??
      (currentProject as any)?.costPlusTerms?.managementFeePercent ??
      0
    );
    setFormWorkItems([
      ...formWorkItems,
      {
        id: "wi-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
        itemCode: "",
        description: "",
        unit: resolvedContractType === "LUMP_SUM" ? "مرحله" : resolvedContractType === "COST_PLUS" ? "بسته هزینه" : "",
        quantity: 0,
        location: "",
        cbsNodeId: "",
        nodeProgressPercent: 0,
        weightPercent: 0,
        permitNumber: "",
        milestoneCondition: "",
        milestoneStatus: "IN_PROGRESS",
        costCategory: "LABOR_SUBCONTRACTOR",
        actualCost: 0,
        costPlusFeePercent: defaultFee,
        invoiceRef: ""
      }
    ]);
  };
  const removeWorkItemRow = (id: string) => {
    const rowId = id;
    setFormWorkItems(formWorkItems.filter(r => r.id !== id));
    setWorkItemSearchStates(prev => {
      const copy = { ...prev };
      delete copy[rowId];
      return copy;
    });
  };

  const addProblemRow = () => {
    setFormProblems([...formProblems, { id: "pr-" + Date.now(), description: "", category: "TECHNICAL", impact: "LOW", resolved: false, stoppageHours: 0 }]);
  };
  const removeProblemRow = (id: string) => setFormProblems(formProblems.filter(r => r.id !== id));

  const handleWorkItemSearch = (rowId: string, idx: number, query: string, priceListId?: string) => {
    const updated = [...formWorkItems];
    updated[idx].itemCode = query;
    if (priceListId !== undefined) {
      updated[idx].priceListId = priceListId;
    }
    setFormWorkItems(updated);

    if (query.trim().length >= 1) {
      const qLower = query.toLowerCase();
      const qClean = cleanCode(query);
      
      const targetPlId = priceListId || updated[idx].priceListId || "all";

      // Get all estimates for current project with safe ID comparisons
      let projEstimates = estimates.filter(est => String(est.projectId) === String(selectedProjectId));
      if (targetPlId !== "all") {
        projEstimates = projEstimates.filter(est => est.priceListId === targetPlId);
      }
      
      // Get all price list items for current project as well as system-wide standard price lists
      const priceListItems: EstimateItem[] = [];
      const rawPriceLists = [
        ...(currentProject?.priceLists || []),
        ...MOCK_PRICE_LISTS
      ];

      const combinedPriceLists = targetPlId !== "all"
        ? rawPriceLists.filter(pl => pl.id === targetPlId || pl.title === targetPlId)
        : rawPriceLists;

      combinedPriceLists.forEach((pl: any) => {
        if (Array.isArray(pl?.items)) {
          pl.items.forEach((item: any) => {
            priceListItems.push({
              id: `pl-item-${item.code}`,
              projectId: selectedProjectId,
              code: item.code,
              description: item.description,
              unit: item.unit,
              quantity: 0,
              unitPrice: item.price || 0
            });
          });
        }
      });

      // Merge them, prioritizing project estimates to get real estimated quantities if available
      const mergedMap = new Map<string, EstimateItem>();
      priceListItems.forEach(item => {
        mergedMap.set(cleanCode(item.code), item);
      });
      projEstimates.forEach(est => {
        mergedMap.set(cleanCode(est.code), est);
      });

      const allSearchable = Array.from(mergedMap.values());

      const filtered = allSearchable.filter(est => 
        (est.code && cleanCode(est.code).includes(qClean)) || 
        (est.description && est.description.toLowerCase().includes(qLower))
      ).slice(0, 15);
      
      setWorkItemSearchStates(prev => ({
        ...prev,
        [rowId]: { isSearching: true, results: filtered }
      }));
    } else {
      setWorkItemSearchStates(prev => ({
        ...prev,
        [rowId]: { isSearching: false, results: [] }
      }));
    }
  };

  const selectWorkItemEstimate = (rowId: string, idx: number, est: EstimateItem) => {
    const updated = [...formWorkItems];
    updated[idx].itemCode = est.code;
    updated[idx].description = est.description;
    updated[idx].unit = est.unit;
    setFormWorkItems(updated);

    setWorkItemSearchStates(prev => ({
      ...prev,
      [rowId]: { isSearching: false, results: [] }
    }));
  };

  // --- Modal Openers ---
  const openCreateModal = () => {
    setMivList(loadData("hamyar_mivs", []));
    setMrsList(loadData("hamyar_mrs", []));
    setMrvList(loadData("hamyar_mrvs", []));
    setPermitsList(loadData("hamyar_permits", []));
    setEditingReport(null);
    const todayShamsi = getTodayShamsi();
    const projReports = reports.filter(r => String(r.projectId) === String(selectedProjectId));
    const nextSeq = projReports.length + 1;
    setFormNumber(`DR-${toEnglishDigits(todayShamsi).replace(/\//g, '-')}-${String(nextSeq).padStart(3, '0')}`);
    setFormDate(todayShamsi);
    setFormWeather("آفتابی");
    setFormMinTemp(22);
    setFormMaxTemp(33);
    setFormShift("DAY");
    setFormEffectiveHours(8);
    setFormStoppageHours(0);
    setFormStoppageReason("");
    setFormHseStatus("SAFE");
    setFormToolboxTalkCount(0);
    setFormVisitorsLog("");
    setFormDescriptionRows([{ id: "desc-seed-1", text: "" }]);
    
    // All sections start empty by default for a new daily report
    setFormLabor([]);
    setFormMachinery([]);
    setFormMaterials([]);
    setFormWorkItems([]);
    setFormProblems([]);
    setFormPhotos([]);
    
    setIsFormOpen(true);
  };

  const openCopyFromLastReport = () => {
    const projReports = reports
      .filter((r) => String(r.projectId) === String(selectedProjectId) && r.status !== WorkflowStatus.REJECTED)
      .sort((a, b) => toEnglishDigits(b.date || "").localeCompare(toEnglishDigits(a.date || "")));

    if (projReports.length === 0) {
      openCreateModal();
      return;
    }

    const latest = projReports[0];
    setMivList(loadData("hamyar_mivs", []));
    setMrsList(loadData("hamyar_mrs", []));
    setMrvList(loadData("hamyar_mrvs", []));
    setPermitsList(loadData("hamyar_permits", []));
    setEditingReport(null);

    const todayShamsi = getTodayShamsi();
    const allProjReports = reports.filter((r) => String(r.projectId) === String(selectedProjectId));
    const nextSeq = allProjReports.length + 1;

    setFormNumber(`DR-${toEnglishDigits(todayShamsi).replace(/\//g, "-")}-${String(nextSeq).padStart(3, "0")}`);
    setFormDate(todayShamsi);
    setFormWeather(latest.weather || "آفتابی");
    setFormMinTemp(latest.minTemp ?? 20);
    setFormMaxTemp(latest.maxTemp ?? 30);
    setFormShift((latest.dayShift as any) === "TWO_SHIFT" ? "BOTH" : latest.dayShift || "DAY");
    setFormEffectiveHours(latest.effectiveWorkHours ?? 8);
    setFormStoppageHours(0);
    setFormStoppageReason("");
    setFormHseStatus("SAFE");
    setFormToolboxTalkCount(latest.toolboxTalkCount || 0);
    setFormVisitorsLog("");
    setFormDescriptionRows([{ id: "desc-copy-" + Date.now(), text: "" }]);

    const nowTs = Date.now();
    setFormLabor(
      (latest.labor || []).map((l, i) => ({
        ...l,
        id: `l-copy-${nowTs}-${i}`
      }))
    );
    setFormMachinery(
      (latest.machinery || []).map((m, i) => ({
        ...m,
        id: `m-copy-${nowTs}-${i}`
      }))
    );
    // Keep materials & workItems empty to prevent accidental double-counting of daily quantities
    setFormMaterials([]);
    setFormWorkItems([]);
    // Carry over ONLY unresolved problems so open site blockers stay tracked
    setFormProblems(
      (latest.problems || [])
        .filter((p) => !p.resolved)
        .map((p, i) => ({
          ...p,
          id: `pr-copy-${nowTs}-${i}`,
          stoppageHours: 0
        }))
    );
    setFormPhotos([]);

    setIsFormOpen(true);
    showToast(
      `اکیپ‌های نیروی انسانی، ماشین‌آلات و موانع باز از گزارش ${latest.reportNumber} (${latest.date}) کپی شد. لطفاً کارکرد و مصالح امروز را تکمیل کنید.`,
      "info"
    );
  };

  const openEditModal = (report: DailyReport) => {
    setMivList(loadData("hamyar_mivs", []));
    setMrsList(loadData("hamyar_mrs", []));
    setMrvList(loadData("hamyar_mrvs", []));
    setPermitsList(loadData("hamyar_permits", []));
    setEditingReport(report);
    setFormNumber(report.reportNumber);
    setFormDate(report.date);
    setFormWeather(report.weather);
    setFormMinTemp(report.minTemp ?? 20);
    setFormMaxTemp(report.maxTemp ?? 30);
    setFormShift((report.dayShift as any) === "TWO_SHIFT" ? "BOTH" : (report.dayShift || "DAY"));
    setFormEffectiveHours(report.effectiveWorkHours ?? 8);
    setFormStoppageHours(report.stoppageHours ?? 0);
    setFormStoppageReason(report.stoppageReason || "");
    setFormHseStatus(report.hseStatus || "SAFE");
    setFormToolboxTalkCount(report.toolboxTalkCount || 0);
    setFormVisitorsLog(report.visitorsLog || "");
    if (report.description) {
      setFormDescriptionRows(report.description.split("\n").map((text, idx) => ({ id: `desc-${idx}-${Date.now()}`, text })));
    } else {
      setFormDescriptionRows([{ id: "desc-seed-1", text: "" }]);
    }
    setFormLabor(report.labor || []);
    setFormMachinery(report.machinery || []);
    setFormMaterials(report.materials || []);
    setFormWorkItems(
      (report.workItems || []).map((wi) => {
        if (wi.nodeProgressPercent !== undefined) return wi;
        const matchedNode = cbsNodes.find((n) => n.id === wi.cbsNodeId || (wi.itemCode && n.code === wi.itemCode));
        const derivedNodePct = matchedNode
          ? (wi.weightPercent && matchedNode.weightPercent > 0
              ? Number(((wi.weightPercent / matchedNode.weightPercent) * 100).toFixed(2))
              : matchedNode.quantity > 0 && wi.quantity > 0
                ? Number(((wi.quantity / matchedNode.quantity) * 100).toFixed(2))
                : 0)
          : 0;
        return { ...wi, nodeProgressPercent: derivedNodePct };
      })
    );
    setFormProblems(report.problems || []);
    setFormPhotos(report.photos || []);
    
    setIsFormOpen(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    const projStatus = String(currentProject?.status || "").toUpperCase();
    if (!editingReport && (projStatus === "TERMINATED" || projStatus === "CLOSED" || projStatus === "ARCHIVED")) {
      showToast("این قرارداد در وضعیت خاتمه‌یافته/بسته‌شده است و امکان ثبت گزارش روزانه جدید وجود ندارد.", "error");
      return;
    }

    const normalizedDate = toEnglishDigits(formDate.trim());
    const normalizedNumber = toEnglishDigits(formNumber.trim()).toLowerCase();

    const projReports = reports.filter(
      (r) => String(r.projectId) === String(selectedProjectId) && r.id !== editingReport?.id
    );
    if (normalizedDate && projReports.some((r) => toEnglishDigits((r.date || "").trim()) === normalizedDate)) {
      showToast(`برای تاریخ ${formDate} قبلاً گزارش روزانه در این پروژه ثبت شده است. لطفاً گزارش همان روز را ویرایش کنید یا تاریخ دیگری انتخاب نمایید.`, "error");
      return;
    }
    if (normalizedNumber && projReports.some((r) => toEnglishDigits((r.reportNumber || "").trim()).toLowerCase() === normalizedNumber)) {
      showToast(`شماره گزارش «${formNumber}» تکراری است. لطفاً شماره یکتایی وارد نمایید.`, "error");
      return;
    }

    // Hard-stop validation against live approved MIV - MRV warehouse quotas
    const liveMrs = loadData("hamyar_mrs", mrsList) as MrsRecord[];
    const liveMivs = loadData("hamyar_mivs", mivList) as MivRecord[];
    const liveMrvs = loadData("hamyar_mrvs", mrvList) as MrvRecord[];
    const matHardStop = validateDailyReportMaterialsBeforeSave({
      formMaterials,
      projectId: selectedProjectId,
      mrsList: liveMrs,
      mivList: liveMivs,
      mrvList: liveMrvs,
      reports,
      editingReportId: editingReport?.id,
      contractType: resolvedContractType,
    });
    if (!matHardStop.ok) {
      showToast(matHardStop.error || "خطا در کنترل سهمیه حواله خروج مصالح (MIV).", "error");
      return;
    }

    // Hard-stop governance check: block daily execution against Unissued or Suspended (SWO) Work Permits
    const livePermits = loadData("hamyar_permits", permitsList) as WorkPermit[];
    for (const wi of formWorkItems) {
      const pNum = String(wi.permitNumber || "").trim();
      if (!pNum) continue;
      const matchedP = livePermits.find(
        (p) => String(p.projectId) === String(selectedProjectId) && String(p.number).trim() === pNum
      );
      if (!matchedP) continue;
      const pStat = getPermitExecutionStatus(matchedP);
      if (!pStat.isIssued) {
        showToast(
          `خطای حاکمیتی مجوز کار (${matchedP.number}): این مجوز هنوز توسط مهندس مشاور تایید نهایی و صادر نشده است. ثبت کارکرد روزانه با مجوز صادرنشده مجاز نیست.`,
          "error"
        );
        return;
      }
      if (pStat.isSwo) {
        showToast(
          `خطای حاکمیتی مجوز کار (${matchedP.number}): این مجوز در وضعیت توقف (SWO/Hold) قرار دارد${matchedP.suspensionReason ? ` — علت: ${matchedP.suspensionReason}` : ""}. تا رفع توقف، ثبت کارکرد روزانه مجاز نیست.`,
          "error"
        );
        return;
      }
      if (pStat.validity === "EXPIRED") {
        showToast(
          `خطای حاکمیتی مجوز کار (${matchedP.number}): اعتبار این مجوز منقضی شده است. تا تمدید رسمی توسط مهندس مشاور، ثبت کارکرد روزانه مجاز نیست.`,
          "error"
        );
        return;
      }
      if (pStat.validity === "CLOSED") {
        showToast(
          `خطای حاکمیتی مجوز کار (${matchedP.number}): این مجوز اختتام‌یافته (بسته‌شده) است و ثبت کارکرد جدید با آن مجاز نیست.`,
          "error"
        );
        return;
      }
      if (pStat.validity === "NOT_STARTED") {
        showToast(
          `خطای حاکمیتی مجوز کار (${matchedP.number}): تاریخ شروع اعتبار این مجوز هنوز فرا نرسیده است. ثبت کارکرد روزانه پیش از شروع اعتبار مجاز نیست.`,
          "error"
        );
        return;
      }
    }

    const joinedDesc = formDescriptionRows.map(r => r.text).filter(t => t.trim() !== "").join("\n");

    const normalizedWorkItems: DailyReportWorkItem[] = formWorkItems.map((wi) => {
      if (resolvedContractType === "CBS" || resolvedContractType === "LUMP_SUM" || resolvedContractType === "COST_PLUS") {
        const node = cbsNodes.find((n) => n.id === wi.cbsNodeId || (wi.itemCode && n.code === wi.itemCode));
        if (node) {
          let nodePct = Number(wi.nodeProgressPercent || 0);
          if (nodePct <= 0 && resolvedContractType === "COST_PLUS" && Number(wi.actualCost || 0) > 0 && node.budget > 0) {
            nodePct = Number(((Number(wi.actualCost) / node.budget) * 100).toFixed(2));
          } else if (nodePct <= 0 && Number(wi.quantity || 0) > 0 && node.quantity > 0) {
            nodePct = Number(((Number(wi.quantity) / node.quantity) * 100).toFixed(2));
          }
          const projWeightPct = node.weightPercent > 0
            ? Number(((nodePct / 100) * node.weightPercent).toFixed(3))
            : Number(wi.weightPercent || 0);
          return {
            ...wi,
            cbsNodeId: node.id,
            nodeProgressPercent: Math.min(100, Math.max(0, nodePct)),
            weightPercent: projWeightPct
          };
        }
      }
      return wi;
    });

    const reportData: DailyReport = {
      id: editingReport ? editingReport.id : "rep-" + Date.now(),
      projectId: selectedProjectId,
      reportNumber: formNumber.trim(),
      date: formDate.trim(),
      weather: formWeather,
      minTemp: formMinTemp,
      maxTemp: formMaxTemp,
      dayShift: (formShift as any) === "TWO_SHIFT" ? "BOTH" : formShift,
      effectiveWorkHours: formEffectiveHours,
      stoppageHours: formStoppageHours,
      stoppageReason: formStoppageReason.trim() || undefined,
      hseStatus: formHseStatus,
      toolboxTalkCount: formToolboxTalkCount,
      visitorsLog: formVisitorsLog.trim() || undefined,
      preparedBy: editingReport ? editingReport.preparedBy : currentUser.fullName,
      description: joinedDesc,
      labor: formLabor,
      machinery: formMachinery,
      materials: formMaterials,
      workItems: normalizedWorkItems,
      problems: formProblems,
      photos: formPhotos,
      status: editingReport ? editingReport.status : WorkflowStatus.DRAFT,
      assigneeId: editingReport ? editingReport.assigneeId : undefined,
      createdById: editingReport ? editingReport.createdById : currentUser.id,
      ownerOrgId: editingReport ? editingReport.ownerOrgId : currentUser.orgId,
      currentOrgId: editingReport ? editingReport.currentOrgId : currentUser.orgId,
      workflowHistory: editingReport ? editingReport.workflowHistory : []
    };

    if (editingReport) {
      saveReports(reports.map(r => r.id === editingReport.id ? reportData : r));
      SystemAdminService.addAuditLog({
        user: currentUser?.id || 'admin',
        action: 'EDIT_DAILY_REPORT',
        details: `ویرایش گزارش روزانه شماره ${reportData.reportNumber || ''} مورخ ${reportData.date || ''}`,
        source: 'مدیریت اجرا (گزارش روزانه)',
        sourceType: 'EXECUTION'
      });
      showToast(`گزارش روزانه شماره ${reportData.reportNumber} با موفقیت به‌روزرسانی شد.`, "success");
    } else {
      saveReports([...reports, reportData]);
      SystemAdminService.addAuditLog({
        user: currentUser?.id || 'admin',
        action: 'CREATE_DAILY_REPORT',
        details: `ثبت گزارش روزانه جدید شماره ${reportData.reportNumber || ''} مورخ ${reportData.date || ''}`,
        source: 'مدیریت اجرا (گزارش روزانه)',
        sourceType: 'EXECUTION'
      });
      showToast(`گزارش روزانه جدید شماره ${reportData.reportNumber} با موفقیت در وضعیت «پیش‌نویس» ثبت شد.`, "success");
    }
    setIsFormOpen(false);
  };

  // --- Deletion Handler ---
  const confirmDelete = (id: string) => {
    setReportToDeleteId(id);
    setIsDeleteModalOpen(true);
  };

  const executeDelete = () => {
    if (reportToDeleteId) {
      const targetReport = reports.find(r => r.id === reportToDeleteId);
      const deletedId = reportToDeleteId;
      saveReports(reports.filter(r => r.id !== deletedId));
      if (targetReport) {
        SystemAdminService.addAuditLog({
          user: currentUser?.id || 'admin',
          action: 'DELETE_DAILY_REPORT',
          details: `حذف گزارش روزانه شماره ${targetReport.reportNumber || ''} مورخ ${targetReport.date || ''}`,
          source: 'مدیریت اجرا (گزارش روزانه)',
          sourceType: 'EXECUTION'
        });
      }
      DocumentCascadeService.afterDocumentDeleted({
        projectId: targetReport?.projectId || selectedProjectId || undefined,
        recordId: deletedId,
        relatedIds: targetReport?.reportNumber ? [String(targetReport.reportNumber)] : [],
        affectedKeys: ['hamyar_daily_reports'],
        eventsToDispatch: ['daily-reports-updated', 'hse-records-updated'],
        resyncPlanning: true,
      });
      setIsDeleteModalOpen(false);
      setReportToDeleteId(null);
    }
  };


  // --- Workflow Handlers ---
  const handleWorkflowClick = (item: DailyReport, action: WorkflowAction) => {
    setWorkflowTarget(item);
    setWorkflowActionType(action);
    setWorkflowComment("");
    
    const userHrSig = currentUser ? (HRService.getUserSignature(currentUser) || currentUser?.signature) : undefined;
    setAttachWorkflowSignature(!!userHrSig);
    
    // Resolve candidates with organization and role-based visibility filters
    let users = SystemAdminService.getUsers().filter(u => u.isActive);
    
    if (currentUser) {
      users = users.filter(u => u.id !== currentUser.id && u.username !== currentUser.username);

      const isPmOrSuperintendent = (u: any) => {
        const title = (u.jobTitle || "").trim();
        const level = (u.jobLevel || "").trim();
        const role = (u.role as string) || "";
        return title.includes("مدیر پروژه") || 
               level.includes("مدیر پروژه") || 
               role === "PROJECT_MANAGER" ||
               title.includes("سرپرست کارگاه") || 
               level.includes("سرپرست کارگاه") ||
               (u.username || "").toLowerCase().includes("pm") ||
               (u.username || "").toLowerCase().includes("superintendent");
      };

      const isInterOrgAction = 
        action === "SEND_TO_CONSULTANT" || 
        action === "SEND_TO_EMPLOYER" || 
        action === "RETURN_TO_CONTRACTOR" || 
        action === "RETURN_TO_CONSULTANT";

      if (isInterOrgAction) {
        // Resolve the EXACT participating organization of the active project (multi-project safe)
        const orgs = SystemAdminService.getOrganizations();
        const projectOrgs = currentProject ? SystemAdminService.resolveProjectParticipatingOrgs(currentProject) : null;
        let targetOrgId: string | undefined;

        if (action === "SEND_TO_CONSULTANT" || action === "RETURN_TO_CONSULTANT") {
          targetOrgId =
            projectOrgs?.consultantOrg?.id ||
            currentProject?.consultantOrgId ||
            orgs.find(o => o.type === OrganizationType.CONSULTANT)?.id;
        } else if (action === "SEND_TO_EMPLOYER") {
          targetOrgId =
            projectOrgs?.employerOrg?.id ||
            currentProject?.employerOrgId ||
            orgs.find(o => o.type === OrganizationType.EMPLOYER)?.id;
        } else if (action === "RETURN_TO_CONTRACTOR") {
          targetOrgId =
            projectOrgs?.contractorOrg?.id ||
            currentProject?.contractorOrgId ||
            orgs.find(o => o.type === OrganizationType.CONTRACTOR)?.id;
        }

        if (targetOrgId) {
          const orgManagers = users.filter(u => u.orgId === targetOrgId && isPmOrSuperintendent(u));
          const projectScopedManagers = orgManagers.filter(u => SystemAdminService.canUserAccessProject(selectedProjectId, u));
          users = projectScopedManagers.length > 0 ? projectScopedManagers : orgManagers;
        } else {
          users = [];
        }
      } else {
        // Intra-organizational actions: Submit, Reassign, Resubmit, Approve, Reject, etc.
        users = users.filter(u => u.orgId === currentUser.orgId);

        const isUserPm = (currentUser.jobTitle || "").includes("مدیر پروژه") || 
                         (currentUser.jobLevel || "").includes("مدیر پروژه") || 
                         (currentUser.role as string) === "PROJECT_MANAGER" || 
                         (currentUser.username || "").toLowerCase().includes("pm");
                         
        const isUserSuperintendent = (currentUser.jobTitle || "").includes("سرپرست کارگاه") || 
                                     (currentUser.jobLevel || "").includes("سرپرست کارگاه") || 
                                     (currentUser.username || "").toLowerCase().includes("superintendent");

        users = users.filter(u => {
          const isTargetPm = (u.jobTitle || "").includes("مدیر پروژه") || 
                             (u.jobLevel || "").includes("مدیر پروژه") || 
                             (u.role as string) === "PROJECT_MANAGER" || 
                             (u.username || "").toLowerCase().includes("pm");
                             
          if (!isUserPm && !isUserSuperintendent) {
            if (isTargetPm) return false;
          }
          return true;
        });

        const projectScoped = users.filter(u => SystemAdminService.canUserAccessProject(selectedProjectId, u));
        if (projectScoped.length > 0) users = projectScoped;
      }
    }
    
    setOrgUsers(users);
    setWorkflowAssignee(""); // Always start as empty so they have to choose if required
    setIsWorkflowModalOpen(true);
  };

  const submitWorkflowTransition = () => {
    if (!workflowTarget || !workflowActionType || !currentUser) return;

    try {
      let targetOrgId: string | undefined;
      const orgs = SystemAdminService.getOrganizations();
      const projectOrgs = currentProject ? SystemAdminService.resolveProjectParticipatingOrgs(currentProject) : null;
      if (workflowActionType === "SEND_TO_CONSULTANT" || workflowActionType === "RETURN_TO_CONSULTANT") {
        targetOrgId =
          projectOrgs?.consultantOrg?.id ||
          currentProject?.consultantOrgId ||
          orgs.find(o => o.type === OrganizationType.CONSULTANT)?.id;
      } else if (workflowActionType === "SEND_TO_EMPLOYER") {
        targetOrgId =
          projectOrgs?.employerOrg?.id ||
          currentProject?.employerOrgId ||
          orgs.find(o => o.type === OrganizationType.EMPLOYER)?.id;
      } else if (workflowActionType === "RETURN_TO_CONTRACTOR") {
        targetOrgId =
          projectOrgs?.contractorOrg?.id ||
          currentProject?.contractorOrgId ||
          orgs.find(o => o.type === OrganizationType.CONTRACTOR)?.id;
      } else {
        targetOrgId = currentUser.orgId;
      }

      const assigneeUser = SystemAdminService.getUsers().find(u => u.id === workflowAssignee) || orgUsers.find(u => u.id === workflowAssignee);
      const assigneeOrg = assigneeUser?.orgId ? SystemAdminService.getOrganization(assigneeUser.orgId) : undefined;
      const assigneeName = assigneeUser ? formatUserDisplayFormal(assigneeUser, assigneeOrg) : undefined;
      if (assigneeUser?.orgId && (workflowActionType === "SEND_TO_CONSULTANT" || workflowActionType === "SEND_TO_EMPLOYER" || workflowActionType === "RETURN_TO_CONTRACTOR" || workflowActionType === "RETURN_TO_CONSULTANT")) {
        targetOrgId = assigneeUser.orgId;
      }

      const hrSig = HRService.getUserSignature(currentUser) || currentUser?.signature;
      const selectedSignature = attachWorkflowSignature && hrSig ? hrSig : undefined;

      const payload = {
        assigneeId: workflowAssignee,
        assigneeName,
        comment: workflowComment,
        targetOrgId,
        signature: selectedSignature,
        attachSignature: !!attachWorkflowSignature,
        roleKey: getRoleKeyForUser(currentUser)
      };

      const updated = WorkflowService.performAction(
        workflowTarget,
        workflowActionType,
        currentUser,
        payload
      );

      saveReports(reports.map(r => r.id === workflowTarget.id ? (updated as DailyReport) : r));

      SystemAdminService.addAuditLog({
        user: currentUser?.id || 'admin',
        action: workflowActionType,
        details: `تغییر وضعیت گردش کار به [${workflowActionType}] برای گزارش روزانه شماره ${workflowTarget.reportNumber || ''} مورخ ${workflowTarget.date || ''}${workflowAssignee ? ` - ارجاع به: ${assigneeName || workflowAssignee}` : ''}`,
        source: 'مدیریت اجرا (گزارش روزانه)',
        sourceType: 'EXECUTION'
      });

      setIsWorkflowModalOpen(false);
      setWorkflowTarget(null);
      setWorkflowActionType(null);
      showToast("اقدام گردش کار با موفقیت ثبت و ارسال گردید.", "success");
    } catch (err: any) {
      showToast("خطا در انجام عملیات گردش کار: " + err.message, "error");
    }
  };

  // --- Integration with Technical Office (Strict Current-Project Lookup — NO cross-project leak!) ---
  const findPriceListItem = (code: string, preferredPriceListId?: string) => {
    if (!code) return null;
    
    const normalizedCode = cleanCode(code);
    if (!normalizedCode) return null;

    const stripZeros = (s: string) => s.replace(/^0+/, "");
    const strippedCode = stripZeros(normalizedCode);

    // 1. Search in current project estimates first (prioritizing matching priceListId if provided)
    const scopedEstimates = preferredPriceListId && preferredPriceListId !== "all"
      ? estimates.filter((e) => e.priceListId === preferredPriceListId)
      : estimates;
    const est = (scopedEstimates.length > 0 ? scopedEstimates : estimates).find((e) => {
      const ec = cleanCode(e.code);
      return ec === normalizedCode || (ec && stripZeros(ec) === strippedCode);
    });
    if (est)
      return {
        description: est.description,
        unit: est.unit,
        price: est.unitPrice,
        priceListId: est.priceListId,
        discipline: est.discipline,
        disciplineTitle: est.disciplineTitle,
        wbsCode: est.wbsCode
      };

    // 2. Search in current project's price lists
    if (currentProject?.priceLists) {
      const orderedLists = preferredPriceListId && preferredPriceListId !== "all"
        ? [
            ...currentProject.priceLists.filter((pl) => pl.id === preferredPriceListId),
            ...currentProject.priceLists.filter((pl) => pl.id !== preferredPriceListId)
          ]
        : currentProject.priceLists;
      for (const pl of orderedLists) {
        if (!pl.items) continue;
        const item = pl.items.find((i) => {
          const ic = cleanCode(i.code);
          return ic === normalizedCode || (ic && stripZeros(ic) === strippedCode);
        });
        if (item)
          return {
            description: item.description,
            unit: item.unit,
            price: item.price,
            priceListId: pl.id,
            discipline: pl.discipline,
            disciplineTitle: pl.disciplineTitle
          };
      }
    }

    // 3. Search in standard system price lists (exact normalized code match only)
    for (const pl of MOCK_PRICE_LISTS) {
      if (!pl.items) continue;
      const item = pl.items.find((i) => {
        const ic = cleanCode(i.code);
        return ic === normalizedCode || (ic && stripZeros(ic) === strippedCode);
      });
      if (item)
        return {
          description: item.description,
          unit: item.unit,
          price: item.price,
          priceListId: pl.id,
          discipline: pl.discipline,
          disciplineTitle: pl.disciplineTitle
        };
    }

    return null;
  };

  // Approved/Registered Work Items that can be turned into a Minute (صورت‌جلسه) or transferred to CBS/Lump-Sum/Cost-Plus Statement
  const availableIntegratedItems = useMemo(() => {
    const isApprovedStatus = (status: WorkflowStatus | undefined) => {
      if (!status) return false;
      return [
        WorkflowStatus.APPROVED_BY_CONSULTANT,
        WorkflowStatus.SENT_TO_EMPLOYER,
        WorkflowStatus.IN_EMPLOYER_REVIEW,
        WorkflowStatus.APPROVED_INTERNAL,
        WorkflowStatus.APPROVED_BY_EMPLOYER,
        WorkflowStatus.APPROVED_FINAL
      ].includes(status as any);
    };

    const projectReports = reports.filter(r => {
      if (String(r.projectId) !== String(selectedProjectId)) return false;
      if (r.status === WorkflowStatus.REJECTED) return false;
      if (techOfficeOnlyApproved) return isApprovedStatus(r.status);
      return true;
    });

    const itemsList: {
      id: string;
      reportId: string;
      reportNumber: string;
      reportDate: string;
      reportStatus: WorkflowStatus;
      itemCode: string;
      description: string;
      unit: string;
      quantity: number;
      location: string;
      isImported: boolean;
      importedMinuteId?: string;
      unitPrice?: number;
      officialDescription?: string;
      priceListId?: string;
      discipline?: string;
      disciplineTitle?: string;
      wbsCode?: string;
      cbsNodeId?: string;
      nodeProgressPercent?: number;
      weightPercent?: number;
      permitNumber?: string;
      milestoneCondition?: string;
      milestoneStatus?: string;
      isMilestoneBlocked?: boolean;
      costCategory?: string;
      actualCost?: number;
      costPlusFeePercent?: number;
      invoiceRef?: string;
    }[] = [];

    // Reconcile orphan import locks against existing minutes & transfers so deleted minutes never trap items forever
    const importedLogs = loadData("hamyar_execution_imported_items", {}) as Record<string, string>;
    const existingMinuteIds = new Set<string>(
      (loadData("hamyar_minutes", []) as ProjectMinute[]).map((m) => String(m.id))
    );
    const existingTransferIds = new Set<string>(
      (loadData("hamyar_cbs_sent_transfers", []) as any[]).map((t) => String(t.id))
    );

    projectReports.forEach(rep => {
      (rep.workItems || []).forEach(wi => {
        const itemInfo = findPriceListItem(wi.itemCode, wi.priceListId);
        const matchedNode = cbsNodes.find(n => n.id === wi.cbsNodeId || (wi.itemCode && String(n.code || '').trim() === String(wi.itemCode || '').trim()));
        const loggedTargetId = importedLogs[wi.id];
        const targetStillExists = Boolean(
          loggedTargetId &&
          (existingMinuteIds.has(String(loggedTargetId)) || existingTransferIds.has(String(loggedTargetId)))
        );

        let computedNodePct = Number(wi.nodeProgressPercent || 0);
        if (computedNodePct <= 0 && matchedNode) {
          if (resolvedContractType === "COST_PLUS" && Number(wi.actualCost || 0) > 0 && matchedNode.budget > 0) {
            computedNodePct = Number(((Number(wi.actualCost) / matchedNode.budget) * 100).toFixed(2));
          } else if (Number(wi.weightPercent || 0) > 0 && matchedNode.weightPercent > 0) {
            computedNodePct = Number(((Number(wi.weightPercent) / matchedNode.weightPercent) * 100).toFixed(2));
          } else if (Number(wi.quantity || 0) > 0 && matchedNode.quantity > 0) {
            computedNodePct = Number(((Number(wi.quantity) / matchedNode.quantity) * 100).toFixed(2));
          }
        }

        const isMilestoneBlocked =
          resolvedContractType === "LUMP_SUM" &&
          wi.milestoneStatus !== "ACHIEVED" &&
          wi.milestoneStatus !== "VERIFIED";

        itemsList.push({
          id: wi.id,
          reportId: rep.id,
          reportNumber: rep.reportNumber,
          reportDate: rep.date,
          reportStatus: rep.status,
          itemCode: wi.itemCode || matchedNode?.code || "",
          description: wi.description || matchedNode?.title || "",
          unit: itemInfo ? itemInfo.unit : (wi.unit || matchedNode?.unit || ""),
          quantity: wi.quantity || 0,
          location: wi.location || "",
          isImported: targetStillExists,
          importedMinuteId: targetStillExists ? loggedTargetId : undefined,
          unitPrice: itemInfo ? itemInfo.price : (matchedNode?.unitPrice || 0),
          officialDescription: itemInfo ? itemInfo.description : (matchedNode?.title || ""),
          priceListId: wi.priceListId && wi.priceListId !== "all" ? wi.priceListId : itemInfo?.priceListId,
          discipline: itemInfo?.discipline,
          disciplineTitle: itemInfo?.disciplineTitle,
          wbsCode: itemInfo?.wbsCode,
          cbsNodeId: wi.cbsNodeId || matchedNode?.id,
          nodeProgressPercent: computedNodePct,
          weightPercent: wi.weightPercent || 0,
          permitNumber: wi.permitNumber,
          milestoneCondition: wi.milestoneCondition || matchedNode?.milestoneCondition,
          milestoneStatus: wi.milestoneStatus || "IN_PROGRESS",
          isMilestoneBlocked,
          costCategory: wi.costCategory,
          actualCost: wi.actualCost || 0,
          costPlusFeePercent: wi.costPlusFeePercent ?? matchedNode?.costPlusFeePercent,
          invoiceRef: wi.invoiceRef
        });
      });
    });

    return itemsList;
  }, [reports, selectedProjectId, estimates, cbsNodes, techOfficeOnlyApproved, resolvedContractType, syncTick]);

  // Open generation window
  const openMinuteGeneration = () => {
    if (selectedWorkItemIds.length === 0) {
      showToast("لطفاً حداقل یک ردیف کارکرد برای تجمیع و ارسال به دفتر فنی انتخاب کنید.", "warning");
      return;
    }
    const selectedItems = availableIntegratedItems.filter(i => selectedWorkItemIds.includes(i.id));
    if (resolvedContractType === "LUMP_SUM" && selectedItems.some(i => i.isMilestoneBlocked)) {
      showToast("در قرارداد سرجمع، صرفاً مایلستون‌های با وضعیت «تکمیل کارگاهی (Achieved)» یا «تایید گیت (Verified)» مجاز به ارسال به صورت‌وضعیت هستند.", "error");
      return;
    }
    const sampleItem = selectedItems[0];
    
    const existingMinutes: ProjectMinute[] = loadData("hamyar_minutes", []);
    const projectMinutes = existingMinutes.filter(m => String(m.projectId) === String(selectedProjectId));
    
    let nextNum = "01";
    if (projectMinutes.length > 0) {
      const max = projectMinutes.reduce((acc, curr) => {
        const valStr = toEnglishDigits(String(curr.number || ""));
        const num = parseInt(valStr.replace(/[^0-9]/g, ""), 10) || 0;
        return Math.max(acc, num);
      }, 0);
      nextNum = (max + 1).toString().padStart(2, "0");
    }
    
    setMinuteNumber(nextNum);
    setMinuteDate(sampleItem ? sampleItem.reportDate : getTodayShamsi());
    setMinuteDesc(
      resolvedContractType === "LUMP_SUM"
        ? "انتقال پیشرفت مراحل پرداخت (مایلستون‌ها) از گزارشات روزانه کارگاه"
        : resolvedContractType === "COST_PLUS"
          ? "انتقال اسناد مثبته و هزینه‌های واقعی روزانه جهت صورت‌وضعیت مدیریت پیمان"
          : resolvedContractType === "CBS"
            ? "انتقال کارکردهای ساختار شکست (CBS) از گزارشات روزانه کارگاه"
            : "تجمیع کارکرد روزانه گزارشات کارگاهی جهت صدور صورت‌جلسه و ریزمتره"
    );
    setMinuteLoc(sampleItem ? sampleItem.location : "کارگاه مرکزی");
    setMinuteRecipient("");
    setIsMinuteGenerationOpen(true);
  };

  // Generate the Technical Office Project Minute or Statement Transfer Package (for CBS / LUMP_SUM / COST_PLUS)!
  const executeMinuteGeneration = () => {
    if (!minuteNumber.trim() || !currentUser) return;
    if (!minuteRecipient) {
      showToast("لطفاً گیرنده را برای ارسال در سازمان انتخاب کنید.", "warning");
      return;
    }

    const ct = resolvedContractType;
    if (ct === 'CBS' || ct === 'LUMP_SUM' || ct === 'COST_PLUS') {
      try {
        const transferId = `${ct.toLowerCase()}-tr-${Date.now()}`;
        const recipientUser = SystemAdminService.getUsers().find(u => u.id === minuteRecipient);
        const recipientOrg = recipientUser?.orgId ? SystemAdminService.getOrganization(recipientUser.orgId) : undefined;
        const recipientName = recipientUser ? formatUserDisplayFormal(recipientUser, recipientOrg) : "";

        // Collect selected items with all contract-specific fields including nodeProgressPercent
        const selectedItems = availableIntegratedItems
          .filter(wi => selectedWorkItemIds.includes(wi.id))
          .map(wi => ({
            id: wi.id,
            reportId: wi.reportId,
            reportNumber: wi.reportNumber,
            reportDate: wi.reportDate,
            itemCode: wi.itemCode,
            cbsNodeId: wi.cbsNodeId,
            description: wi.description,
            unit: wi.unit,
            quantity: wi.quantity,
            location: wi.location,
            nodeProgressPercent: wi.nodeProgressPercent || 0,
            weightPercent: wi.weightPercent || 0,
            permitNumber: wi.permitNumber,
            milestoneCondition: wi.milestoneCondition,
            milestoneStatus: wi.milestoneStatus,
            costCategory: wi.costCategory,
            actualCost: wi.actualCost || 0,
            costPlusFeePercent: wi.costPlusFeePercent,
            invoiceRef: wi.invoiceRef
          }));

        if (ct === 'LUMP_SUM' && selectedItems.some(it => it.milestoneStatus !== 'ACHIEVED' && it.milestoneStatus !== 'VERIFIED')) {
          showToast("ارسال مایلستون‌های تکمیل‌نشده در قرارداد سرجمع مجاز نیست.", "error");
          return;
        }

        const existingTransfers = loadData("hamyar_cbs_sent_transfers", []);
        const newTransfer = {
          id: transferId,
          projectId: selectedProjectId,
          contractType: ct,
          transferNumber: minuteNumber.trim(),
          sentBy: currentUser.id,
          sentByName: formatUserDisplayFormal(currentUser, SystemAdminService.getOrganization(currentUser.orgId)),
          recipientId: minuteRecipient,
          recipientName: recipientName,
          date: minuteDate,
          description: minuteDesc,
          status: 'SENT',
          workItemIds: selectedWorkItemIds,
          items: selectedItems
        };

        localStorage.setItem("hamyar_cbs_sent_transfers", JSON.stringify([...existingTransfers, newTransfer]));

        const importedLogs = loadData("hamyar_execution_imported_items", {});
        selectedWorkItemIds.forEach(id => {
          importedLogs[id] = transferId;
        });
        localStorage.setItem("hamyar_execution_imported_items", JSON.stringify(importedLogs));
        window.dispatchEvent(new Event("storage"));
        void DatabaseBackupService.flushPendingSync(["hamyar_cbs_sent_transfers", "hamyar_execution_imported_items"]);

        if (minuteRecipient && minuteRecipient !== currentUser.id) {
          const recUser = SystemAdminService.getUsers().find(u => u.id === minuteRecipient);
          const typeTitle = ct === 'LUMP_SUM' ? 'پیشرفت مایلستون‌های سرجمع' : ct === 'COST_PLUS' ? 'اسناد هزینه مدیریت پیمان' : 'کارکردهای ساختار شکست CBS';
          NotificationService.createNotification(
            'WORKFLOW',
            'SUBMIT',
            'STATEMENTS',
            {
              id: transferId,
              projectId: selectedProjectId,
              title: `${typeTitle} (${selectedItems.length} ردیف)`,
              number: minuteNumber.trim() || transferId,
              date: minuteDate
            },
            currentUser,
            minuteRecipient,
            recUser?.orgId || currentUser.orgId,
            `${typeTitle} (${selectedItems.length} آیتم) مورخ ${minuteDate} توسط ${currentUser.fullName} جهت اعمال در صورت‌وضعیت به شما ارسال گردید.`
          );
        }

        showToast(`بسته کارکردهای انتخابی (${selectedItems.length} ردیف) با موفقیت به کارتابل صورت‌وضعیت دفتر فنی برای ${recipientName} ارسال گردید.`, "success");

        setSelectedWorkItemIds([]);
        setIsMinuteGenerationOpen(false);
        setSyncTick((t) => t + 1);
        return;
      } catch (err: any) {
        showToast("خطا در ارسال کارکردها: " + err.message, "error");
        return;
      }
    }

    try {
      const senderIdentity = resolveFullUserIdentity(currentUser.id, {
        name: currentUser.fullName,
        title: currentUser.jobTitle || currentUser.jobLevel,
        orgId: currentUser.orgId
      });
      const recipientUser = SystemAdminService.getUsers().find(u => u.id === minuteRecipient);
      const recipientOrg = recipientUser?.orgId ? SystemAdminService.getOrganization(recipientUser.orgId) : undefined;
      const recipientIdentity = recipientUser
        ? resolveFullUserIdentity(recipientUser.id, {
            name: recipientUser.fullName,
            title: recipientUser.jobTitle || recipientUser.jobLevel,
            orgId: recipientUser.orgId,
            orgName: recipientOrg?.name
          })
        : null;
      const recipientName = recipientUser ? formatUserDisplayFormal(recipientUser, recipientOrg) : "";

      const chosenItems = availableIntegratedItems.filter(wi => selectedWorkItemIds.includes(wi.id));
      const uniqueDisciplines = Array.from(new Set(chosenItems.map(i => i.discipline).filter(Boolean))) as string[];
      const resolvedDiscipline = uniqueDisciplines.length === 1 ? uniqueDisciplines[0] : (uniqueDisciplines.length > 1 ? "ALL" : undefined);
      const resolvedDisciplineTitle = uniqueDisciplines.length === 1
        ? chosenItems.find(i => i.discipline === uniqueDisciplines[0])?.disciplineTitle
        : (uniqueDisciplines.length > 1 ? "چندرشته‌ای (تجمیعی)" : undefined);
      const firstPermitNumber = chosenItems.find(i => i.permitNumber)?.permitNumber;
      const linkedPermitObj = firstPermitNumber ? projectPermits.find(p => p.number === firstPermitNumber) : undefined;

      const existingMinutes = loadData("hamyar_minutes", []);
      const normMinNo = (v: unknown) =>
        String(v ?? "")
          .trim()
          .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
          .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
      const targetNumNorm = normMinNo(minuteNumber);
      if (!targetNumNorm) {
        showToast("شماره صورت‌جلسه نمی‌تواند خالی باشد.", "error");
        return;
      }
      const hasDupMin = existingMinutes.some(
        (m: any) =>
          String(m?.projectId) === String(selectedProjectId) &&
          !m?.isArchived &&
          normMinNo(m?.number) === targetNumNorm,
      );
      if (hasDupMin) {
        showToast(`صورت‌جلسه شماره «${minuteNumber.trim()}» قبلاً در این پروژه ثبت شده است. لطفاً شماره یکتا وارد نمایید.`, "error");
        return;
      }

      const isBreakdown =
        isBreakdownProjectType(currentProject) ||
        ["CBS", "LUMP_SUM", "COST_PLUS"].includes(resolvedContractType);
      const breakdownPackages = isBreakdown
        ? buildBreakdownWorkPackages({
            project: currentProject,
            projectId: selectedProjectId,
            cbsNodes,
            estimates,
          })
        : [];

      const newMinuteId = "min-gen-" + Date.now();
      const existingMetres = loadData("hamyar_metres", []);
      let pctRowCount = 0;
      let qtyRowCount = 0;

      const newMetres: MetreRow[] = chosenItems.map((wi, idx) => {
        if (isBreakdown) {
          const matchedPkg = findMatchingBreakdownPackage(
            breakdownPackages,
            wi.itemCode,
            wi.cbsNodeId,
          );
          const wiUnit = String(wi.unit || "").trim();
          const isWiPctUnit =
            wiUnit === "درصد" ||
            wiUnit === "%" ||
            wiUnit === "٪" ||
            wiUnit === "درصد پیشرفت";
          const rawQty = Number(wi.quantity) || 0;
          const nodePct = Number(wi.nodeProgressPercent) || 0;
          const actualCost = Number(wi.actualCost) || 0;

          let rowBasis: "PERCENT" | "QUANTITY" = "QUANTITY";
          let val = rawQty;

          if (rawQty > 0 && !isWiPctUnit && !(matchedPkg?.isPercentBased && nodePct > 0)) {
            rowBasis = "QUANTITY";
            val = rawQty;
          } else if (nodePct > 0) {
            rowBasis = "PERCENT";
            val = nodePct;
          } else if (resolvedContractType === "COST_PLUS" && actualCost > 0) {
            if (matchedPkg?.isPercentBased && matchedPkg.budget > 0) {
              rowBasis = "PERCENT";
              val = Number(((actualCost / matchedPkg.budget) * 100).toFixed(4));
            } else if (matchedPkg && matchedPkg.qtyUnitPrice > 0) {
              rowBasis = "QUANTITY";
              val = Number((actualCost / matchedPkg.qtyUnitPrice).toFixed(4));
            } else {
              rowBasis = "QUANTITY";
              val = actualCost;
            }
          } else {
            rowBasis = isWiPctUnit || matchedPkg?.isPercentBased ? "PERCENT" : "QUANTITY";
            val = rawQty;
          }

          if (rowBasis === "PERCENT") pctRowCount += 1;
          else qtyRowCount += 1;

          const resolvedUnit =
            rowBasis === "PERCENT"
              ? "درصد"
              : matchedPkg?.rawUnit || (wiUnit && wiUnit !== "---" ? wiUnit : "واحد");
          const resolvedUnitPrice = matchedPkg
            ? rowBasis === "PERCENT"
              ? matchedPkg.pctUnitPrice
              : matchedPkg.qtyUnitPrice
            : Number(wi.unitPrice) ||
              (resolvedContractType === "COST_PLUS" && actualCost > 0 && val === actualCost ? 1 : 0);
          const safeVal = Number(val.toFixed(4));

          return {
            id: `metre-gen-${wi.id}-${idx}`,
            projectId: selectedProjectId,
            minuteId: newMinuteId,
            priceListId: wi.priceListId,
            discipline: wi.discipline,
            disciplineTitle: wi.disciplineTitle,
            wbsCode: wi.wbsCode,
            cbsNodeId: matchedPkg?.id || wi.cbsNodeId,
            cbsEntryBasis: rowBasis,
            itemCode: toEnglishDigits(matchedPkg?.code || wi.itemCode),
            itemType: "NORMAL" as any,
            independentCoefficient: 1,
            description:
              matchedPkg?.description ||
              wi.officialDescription ||
              wi.description ||
              `کارکرد روزانه گزارش ${wi.reportNumber}`,
            locationNote: `گزارش روزانه ${wi.reportNumber} (${wi.reportDate}) - ${wi.location || minuteLoc}${wi.permitNumber ? ` | مجوز: ${wi.permitNumber}` : ""}`,
            unit: resolvedUnit,
            unitPrice: resolvedUnitPrice,
            count: safeVal,
            length: 1,
            width: 1,
            height: 1,
            multiplier: safeVal < 0 ? -1 : 1,
            isDeduction: safeVal < 0,
            partialTotal: safeVal,
            contractorCount: safeVal,
            contractorLength: 1,
            contractorWidth: 1,
            contractorHeight: 1,
            contractorMultiplier: 1,
            contractorTotal: safeVal,
            isManualPartialTotal: true,
          };
        }

        const itemInfo = findPriceListItem(wi.itemCode, wi.priceListId);
        const qtyVal = Number(wi.quantity) || 0;
        return {
          id: `metre-gen-${wi.id}-${idx}`,
          projectId: selectedProjectId,
          minuteId: newMinuteId,
          priceListId: wi.priceListId || itemInfo?.priceListId,
          discipline: wi.discipline || itemInfo?.discipline,
          disciplineTitle: wi.disciplineTitle || itemInfo?.disciplineTitle,
          wbsCode: wi.wbsCode || itemInfo?.wbsCode,
          itemCode: toEnglishDigits(wi.itemCode),
          itemType: ((itemInfo as any)?.itemType || "NORMAL") as any,
          independentCoefficient: 1,
          description: itemInfo ? itemInfo.description : (wi.description || `کارکرد روزانه گزارش ${wi.reportNumber}`),
          locationNote: `گزارش روزانه ${wi.reportNumber} (${wi.reportDate}) - ${wi.location || minuteLoc}${wi.permitNumber ? ` | مجوز: ${wi.permitNumber}` : ''}`,
          unit: itemInfo ? itemInfo.unit : wi.unit,
          unitPrice: itemInfo ? itemInfo.price : 0,
          count: 0,
          length: 1,
          width: 1,
          height: 1,
          multiplier: qtyVal < 0 ? -1 : 1,
          isDeduction: qtyVal < 0,
          partialTotal: Number(qtyVal.toFixed(3)),
          contractorCount: 0,
          contractorLength: 0,
          contractorWidth: 0,
          contractorHeight: 0,
          contractorMultiplier: 0,
          contractorTotal: Number(qtyVal.toFixed(3)),
          isManualPartialTotal: true
        };
      });

      const newMinute: ProjectMinute = {
        id: newMinuteId,
        projectId: selectedProjectId,
        number: minuteNumber.trim(),
        date: minuteDate,
        description: minuteDesc,
        location: minuteLoc,
        discipline: resolvedDiscipline,
        disciplineTitle: resolvedDisciplineTitle,
        minuteCategory:
          resolvedContractType === "LUMP_SUM"
            ? "MILESTONE_DELIVERY"
            : resolvedContractType === "COST_PLUS"
              ? "COST_PLUS_EXPENSE"
              : resolvedContractType === "CBS"
                ? "PROGRESS_CBS"
                : "WORK_VOLUME",
        linkedPermitId: linkedPermitObj?.id,
        cbsBasisMode: isBreakdown ? (pctRowCount >= qtyRowCount ? "PERCENT" : "QUANTITY") : undefined,
        status: WorkflowStatus.IN_REVIEW,
        assigneeId: minuteRecipient,
        assigneeName: recipientName,
        createdById: currentUser.id,
        ownerOrgId: currentUser.orgId,
        currentOrgId: currentUser.orgId,
        workflowHistory: [
          {
            id: "ev-" + Date.now(),
            timestamp: Date.now(),
            action: "SUBMIT",
            fromStatus: WorkflowStatus.DRAFT,
            toStatus: WorkflowStatus.IN_REVIEW,
            actorUserId: currentUser.id,
            actorName: senderIdentity.fullName || currentUser.fullName,
            actorTitle: senderIdentity.jobTitle || currentUser.jobTitle || currentUser.jobLevel,
            actorOrgId: currentUser.orgId,
            actorOrgName: senderIdentity.orgName,
            actorOrgType: SystemAdminService.getOrganization(currentUser.orgId)?.type,
            assigneeUserId: recipientUser?.id || minuteRecipient,
            assigneeName: recipientIdentity?.fullName || recipientUser?.fullName || recipientName,
            assigneeTitle: recipientIdentity?.jobTitle || recipientUser?.jobTitle || recipientUser?.jobLevel,
            assigneeOrgId: recipientUser?.orgId,
            assigneeOrgName: recipientIdentity?.orgName || recipientOrg?.name,
            comment: "صدور و ارسال خودکار از کارکردهای بخش اجرا"
          }
        ]
      };

      localStorage.setItem("hamyar_minutes", JSON.stringify([...existingMinutes, newMinute]));
      localStorage.setItem("hamyar_metres", JSON.stringify([...existingMetres, ...newMetres]));

      const importedLogs = loadData("hamyar_execution_imported_items", {});
      selectedWorkItemIds.forEach(id => {
        importedLogs[id] = newMinuteId;
      });
      localStorage.setItem("hamyar_execution_imported_items", JSON.stringify(importedLogs));
      window.dispatchEvent(new Event("minutes-updated"));
      window.dispatchEvent(new Event("metres-updated"));
      window.dispatchEvent(new Event("storage"));
      void DatabaseBackupService.flushPendingSync(["hamyar_minutes", "hamyar_metres", "hamyar_execution_imported_items"]);

      if (minuteRecipient && minuteRecipient !== currentUser.id) {
        const recUser = SystemAdminService.getUsers().find(u => u.id === minuteRecipient);
        NotificationService.createNotification(
          'WORKFLOW',
          'SUBMIT',
          'MINUTES',
          newMinute,
          currentUser,
          minuteRecipient,
          recUser?.orgId || currentUser.orgId,
          `صورت‌جلسه کارگاهی جدید شماره «${newMinute.number}» با تجمیع کارکردهای بخش اجرا توسط ${currentUser.fullName} صادر و به شما ارجاع گردید.`
        );
      }

      showToast(`صورت‌جلسه کارگاهی با شماره ${minuteNumber} به همراه ${newMetres.length} ردیف ریزمتره در بخش دفتر فنی ایجاد و ارسال شد.`, "success");
      
      setSelectedWorkItemIds([]);
      setIsMinuteGenerationOpen(false);
      setSyncTick((t) => t + 1);
    } catch (err: any) {
      showToast("خطا در صدور صورت‌جلسه: " + err.message, "error");
    }
  };

  // Toggle selection
  const toggleWorkItemSelection = (id: string) => {
    if (selectedWorkItemIds.includes(id)) {
      setSelectedWorkItemIds(selectedWorkItemIds.filter(x => x !== id));
    } else {
      setSelectedWorkItemIds([...selectedWorkItemIds, id]);
    }
  };

  // --- Integration with Planning & Control (Accurate Node-Level Progress for All 4 Contract Types) ---
  const progressMetrics = useMemo(() => {
    const ct = resolvedContractType;
    if (ct === 'CBS' || ct === 'LUMP_SUM' || ct === 'COST_PLUS') {
      if (leafCbsNodes.length === 0) return [];
      const totalsByNode: Record<string, { qty: number; nodePct: number; weightPct: number; cost: number }> = {};
      reports
        .filter(r => String(r.projectId) === String(selectedProjectId) && r.status !== WorkflowStatus.REJECTED)
        .forEach(r => {
          (r.workItems || []).forEach(wi => {
            const key = wi.cbsNodeId || wi.itemCode;
            if (!key) return;
            if (!totalsByNode[key]) totalsByNode[key] = { qty: 0, nodePct: 0, weightPct: 0, cost: 0 };
            totalsByNode[key].qty += Number(wi.quantity || 0);
            totalsByNode[key].nodePct += Number(wi.nodeProgressPercent || 0);
            totalsByNode[key].weightPct += Number(wi.weightPercent || 0);
            totalsByNode[key].cost += Number(wi.actualCost || 0);
          });
        });

      return leafCbsNodes.map(n => {
        const byId = totalsByNode[n.id];
        const byCode = totalsByNode[n.code];
        const executedQty = (byId?.qty || 0) + (byCode && n.id !== n.code ? byCode.qty : 0);
        const executedNodePct = (byId?.nodePct || 0) + (byCode && n.id !== n.code ? byCode.nodePct : 0);
        const executedWeightPct = (byId?.weightPct || 0) + (byCode && n.id !== n.code ? byCode.weightPct : 0);
        const executedCost = (byId?.cost || 0) + (byCode && n.id !== n.code ? byCode.cost : 0);
        const estQty = n.quantity || 1;

        let pct = 0;
        if (ct === 'COST_PLUS' && n.budget > 0 && executedCost > 0) {
          pct = (executedCost / n.budget) * 100;
        } else if (executedNodePct > 0) {
          pct = executedNodePct;
        } else if (executedWeightPct > 0 && n.weightPercent > 0) {
          pct = (executedWeightPct / n.weightPercent) * 100;
        } else if (estQty > 0) {
          pct = (executedQty / estQty) * 100;
        }

        return {
          code: n.code,
          description: n.title,
          unit: ct === 'COST_PLUS' ? 'ریال' : (n.unit || 'واحد'),
          estimateQty: ct === 'COST_PLUS' ? (n.budget || 0) : estQty,
          executedQty: ct === 'COST_PLUS' ? executedCost : executedQty,
          percent: parseFloat(Math.min(100, pct).toFixed(1)),
          isExceeded: pct > 100
        };
      });
    }

    if (estimates.length === 0) return [];

    const minutes: ProjectMinute[] = loadData("hamyar_minutes", []);
    const allMetres: MetreRow[] = loadData("hamyar_metres", []);
    const importedLogs = loadData("hamyar_execution_imported_items", {});

    const minuteStatusMap: { [id: string]: ProjectMinute } = {};
    minutes.forEach(m => { minuteStatusMap[m.id] = m; });

    const totalsByNormalizedCode: { [normCode: string]: number } = {};

    reports
      .filter(r => String(r.projectId) === String(selectedProjectId) && r.status !== WorkflowStatus.REJECTED)
      .forEach(r => {
        (r.workItems || []).forEach(wi => {
          const normCode = cleanCode(wi.itemCode);
          if (!normCode) return;
          const minuteId = importedLogs[wi.id];
          const minute = minuteId ? minuteStatusMap[minuteId] : null;
          if (minute) {
            const linkedMetre = allMetres.find(m => m.minuteId === minuteId && cleanCode(m.itemCode) === normCode && m.id.includes(wi.id));
            if (linkedMetre) {
              const formalQty = linkedMetre.employerTotal ?? linkedMetre.consultantTotal ?? linkedMetre.partialTotal ?? wi.quantity;
              totalsByNormalizedCode[normCode] = (totalsByNormalizedCode[normCode] || 0) + Number(formalQty || 0);
              return;
            }
          }
          totalsByNormalizedCode[normCode] = (totalsByNormalizedCode[normCode] || 0) + Number(wi.quantity || 0);
        });
      });

    return estimates.map(e => {
      const executed = totalsByNormalizedCode[cleanCode(e.code)] || 0;
      const progressPercent = e.quantity > 0 ? (executed / e.quantity) * 100 : 0;
      return {
        code: e.code,
        description: e.description,
        unit: e.unit,
        estimateQty: e.quantity,
        executedQty: executed,
        percent: parseFloat(progressPercent.toFixed(1)),
        isExceeded: executed > e.quantity
      };
    });
  }, [reports, estimates, leafCbsNodes, resolvedContractType, selectedProjectId, syncTick]);

  // --- Charts Data Aggregations ---
  const laborChartData = useMemo(() => {
    const sortedReports = [...reports]
      .filter(r => r.projectId === selectedProjectId)
      .sort((a, b) => a.date.localeCompare(b.date));

    return sortedReports.map(r => {
      const totalWorkers = (r.labor || []).reduce((sum, l) => sum + Number(l.count || 0), 0);
      const totalHours = (r.labor || []).reduce((sum, l) => sum + (Number(l.count || 0) * Number(l.workHours || 0)), 0);
      return {
        date: r.date,
        'نفرات (تعداد)': totalWorkers,
        'نفر-ساعت کارکرد': totalHours
      };
    });
  }, [reports, selectedProjectId]);

  const machineryChartData = useMemo(() => {
    const sortedReports = [...reports]
      .filter(r => r.projectId === selectedProjectId)
      .sort((a, b) => a.date.localeCompare(b.date));

    return sortedReports.map(r => {
      const totalActive = (r.machinery || []).reduce((sum, m) => sum + Number(m.activeHours || 0), 0);
      const totalStandby = (r.machinery || []).reduce((sum, m) => sum + Number(m.standbyHours || 0), 0);
      return {
        date: r.date,
        'ساعت فعال': totalActive,
        'ساعت آماده‌به‌کار': totalStandby
      };
    });
  }, [reports, selectedProjectId]);

  // --- Unified Official Print Modal Workspace ---
  const allProjectReportsForPrint = useMemo(() => {
    return reports
      .filter((r) => String(r.projectId) === String(selectedProjectId))
      .sort((a, b) => toEnglishDigits(b.date || "").localeCompare(toEnglishDigits(a.date || "")));
  }, [reports, selectedProjectId]);

  const hasActiveExecutionFilters = Boolean(
    reportsSearchTerm.trim() ||
    reportDateFrom.trim() ||
    reportDateTo.trim() ||
    reportStatusFilter !== "ALL"
  );

  const activeExecutionFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (reportDateFrom.trim() || reportDateTo.trim()) {
      parts.push(`بازه ${reportDateFrom.trim() || "ابتدا"} الی ${reportDateTo.trim() || "انتها"}`);
    }
    if (reportStatusFilter !== "ALL") {
      const stLbl =
        reportStatusFilter === "APPROVED"
          ? "تاییدشده"
          : reportStatusFilter === "IN_REVIEW"
            ? "در گردش بررسی"
            : "پیش‌نویس/عودتی";
      parts.push(`وضعیت: ${stLbl}`);
    }
    if (reportsSearchTerm.trim()) {
      parts.push(`جستجو: «${reportsSearchTerm.trim()}»`);
    }
    return parts.join(" · ");
  }, [reportDateFrom, reportDateTo, reportStatusFilter, reportsSearchTerm]);

  const filteredProjectReportsForPrint = useMemo(() => {
    const fromBound = toEnglishDigits(reportDateFrom.trim());
    const toBound = toEnglishDigits(reportDateTo.trim());
    return allProjectReportsForPrint
      .filter((r) => {
        const d = toEnglishDigits((r.date || "").trim());
        if (fromBound && d && d < fromBound) return false;
        if (toBound && d && d > toBound) return false;
        return true;
      })
      .filter((r) => {
        if (reportStatusFilter === "APPROVED") {
          return (
            r.status === WorkflowStatus.APPROVED_FINAL ||
            r.status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
            r.status === WorkflowStatus.APPROVED_BY_CONSULTANT
          );
        }
        if (reportStatusFilter === "IN_REVIEW") {
          return (
            r.status === WorkflowStatus.IN_REVIEW ||
            r.status === WorkflowStatus.IN_CONSULTANT_REVIEW ||
            r.status === WorkflowStatus.IN_EMPLOYER_REVIEW ||
            r.status === WorkflowStatus.SENT_TO_CONSULTANT ||
            r.status === WorkflowStatus.SENT_TO_EMPLOYER ||
            r.status === WorkflowStatus.APPROVED_INTERNAL
          );
        }
        if (reportStatusFilter === "DRAFT") {
          return r.status === WorkflowStatus.DRAFT || r.status === WorkflowStatus.REJECTED;
        }
        return true;
      })
      .filter((r) => {
        if (!reportsSearchTerm.trim()) return true;
        const q = reportsSearchTerm.toLowerCase();
        return (
          r.reportNumber.toLowerCase().includes(q) ||
          r.date.includes(q) ||
          (r.weather || "").toLowerCase().includes(q) ||
          (r.description || "").toLowerCase().includes(q) ||
          (r.preparedBy || "").toLowerCase().includes(q) ||
          r.labor.some((l) => l.role.toLowerCase().includes(q) || (l.organization || "").toLowerCase().includes(q)) ||
          r.workItems.some(
            (w) =>
              w.description.toLowerCase().includes(q) ||
              (w.itemCode || "").toLowerCase().includes(q) ||
              (w.location || "").toLowerCase().includes(q)
          )
        );
      });
  }, [allProjectReportsForPrint, reportDateFrom, reportDateTo, reportStatusFilter, reportsSearchTerm]);

  const officialPrintWorkspaceInput = useMemo<ExecutionWorkspaceInput>(
    () => ({
      allProjectReports: allProjectReportsForPrint,
      filteredProjectReports: filteredProjectReportsForPrint,
      contractType: resolvedContractType,
      mivConsumptionSummary,
      approvedMrsMaterials,
      materialsGeneralReport,
      materialLedgerRows,
      progressMetrics,
      cbsNodes,
      estimates,
      projectPermits,
      siteBlockers,
    }),
    [
      allProjectReportsForPrint,
      filteredProjectReportsForPrint,
      resolvedContractType,
      mivConsumptionSummary,
      approvedMrsMaterials,
      materialsGeneralReport,
      materialLedgerRows,
      progressMetrics,
      cbsNodes,
      estimates,
      projectPermits,
      siteBlockers,
    ]
  );

  const openOfficialPrintModal = useCallback(
    (kind: ExecutionReportKind, targetReportId?: string, useActiveFilters = false) => {
      setOfficialPrintState({
        kind,
        targetReportId,
        useActiveFilters,
      });
    },
    []
  );

  return (
    <div className="theme-adaptive-module space-y-6 pb-12 text-right text-stone-900 dark:text-slate-100" dir="rtl">
      {/* IN-APP TOAST NOTIFICATION */}
      {toast && (
        <div className="fixed bottom-6 left-6 z-[300] max-w-md animate-fadeIn">
          <div
            className={`flex items-start gap-3 px-4 py-3.5 rounded-2xl shadow-2xl border text-xs font-bold ${
              toast.type === "success"
                ? "bg-emerald-600 text-white border-emerald-500"
                : toast.type === "error"
                  ? "bg-rose-600 text-white border-rose-500"
                  : toast.type === "warning"
                    ? "bg-amber-500 text-stone-950 border-amber-400"
                    : "bg-stone-900 text-white border-stone-700"
            }`}
          >
            {toast.type === "success" ? (
              <CheckCircle size={18} className="shrink-0 mt-0.5" />
            ) : toast.type === "error" || toast.type === "warning" ? (
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            ) : (
              <Info size={18} className="shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-relaxed">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-0.5 opacity-80 hover:opacity-100 shrink-0"
              aria-label="بستن اعلان"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* HEADER BAR */}
      <div className="bg-white dark:bg-slate-900 p-8 rounded-[2.5rem] border border-stone-200/80 dark:border-slate-800 shadow-sm flex flex-col xl:flex-row justify-between items-center gap-8">
        <div className="flex items-center gap-6">
          <div className="w-16 h-16 bg-stone-900 dark:bg-slate-800 rounded-[1.5rem] flex items-center justify-center text-amber-500 shadow-2xl shadow-stone-500/20 border border-transparent dark:border-slate-700">
            <HardHat size={32} />
          </div>
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-2xl font-black text-stone-900 dark:text-white tracking-tight">
                میز عملیات اجرایی هوشمند کارگاه
              </h2>
              <span className={`px-3 py-1 rounded-xl text-[10px] font-black border ${contractTypeMeta.color}`}>
                {contractTypeMeta.badge}
              </span>
            </div>
            <p className="text-stone-500 dark:text-slate-400 text-xs font-bold mt-1">
              گزارشات روزانه، کنترل نیروی انسانی، ماشین‌آلات، مصالح پای کار، ایمنی (HSE) و انطباق مستقیم با دفتر فنی
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-white dark:bg-slate-800 text-stone-900 dark:text-white p-2.5 rounded-2xl border border-stone-300 dark:border-slate-700 shadow-sm">
            <Building2 size={18} className="text-amber-600 mr-2" />
            <select
              value={selectedProjectId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedProjectId(val);
                localStorage.setItem("hamyar_selected_project_id", val);
                window.dispatchEvent(new Event('storage'));
                window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: val } }));
              }}
              className="bg-transparent text-xs font-black text-stone-900 dark:text-white outline-none cursor-pointer pl-4"
            >
              {accessibleProjects.length === 0 ? (
                <option value="">هیچ پروژه مجازی یافت نشد</option>
              ) : (
                accessibleProjects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-white dark:bg-slate-900 text-stone-900 dark:text-white font-bold">
                    {p.title} ({p.contractNumber || 'پروژه'})
                  </option>
                ))
              )}
            </select>
          </div>

          <button
            onClick={() => openOfficialPrintModal('SUMMARY_PERIODIC', undefined, hasActiveExecutionFilters)}
            className="flex items-center gap-2 bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 px-4 py-2.5 rounded-xl text-xs font-black hover:bg-stone-200 dark:hover:bg-slate-700 transition-all shadow-sm cursor-pointer"
          >
            <Printer size={18} /> چاپ رسمی گزارشات اجرا
          </button>
        </div>
      </div>

      {/* EXECUTIVE KPI SUMMARY RIBBON */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <FileText size={22} />
          </div>
          <div>
            <span className="text-[10px] font-black text-stone-400 block">گزارشات روزانه ثبت‌شده</span>
            <div className="text-lg font-black text-stone-900 dark:text-white mt-0.5">
              {executionKpis.totalReports.toLocaleString("fa-IR")} <span className="text-xs font-bold text-emerald-600">({executionKpis.approvedCount.toLocaleString("fa-IR")} مصوب)</span>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
            <Users size={22} />
          </div>
          <div>
            <span className="text-[10px] font-black text-stone-400 block">کارکرد نیروی انسانی</span>
            <div className="text-lg font-black text-stone-900 dark:text-white mt-0.5">
              {executionKpis.totalLaborManDays.toLocaleString("fa-IR")} <span className="text-[11px] font-bold text-stone-500">نفر-روز ({executionKpis.totalLaborManHours.toLocaleString("fa-IR")} ساعت)</span>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
            <Hammer size={22} />
          </div>
          <div>
            <span className="text-[10px] font-black text-stone-400 block">کارکرد ماشین‌آلات و توقفات</span>
            <div className="text-lg font-black text-stone-900 dark:text-white mt-0.5">
              {executionKpis.totalMachineActiveHours.toLocaleString("fa-IR")} <span className="text-[11px] font-bold text-stone-500">ساعت فعال</span>
              {executionKpis.totalStoppageHours > 0 && (
                <span className="text-[10px] font-black text-rose-600 mr-1">({executionKpis.totalStoppageHours.toLocaleString("fa-IR")}h توقف)</span>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <ShieldCheck size={22} />
          </div>
          <div>
            <span className="text-[10px] font-black text-stone-400 block">ایمنی (HSE) و مجوز کار</span>
            <div className="text-sm font-black text-stone-900 dark:text-white mt-0.5">
              {executionKpis.safeDaysCount.toLocaleString("fa-IR")} روز ایمن | {executionKpis.activePermitsCount.toLocaleString("fa-IR")} مجوز کار
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <ArrowLeftRight size={22} />
          </div>
          <div>
            <span className="text-[10px] font-black text-stone-400 block">انطباق با دفتر فنی</span>
            <div className="text-sm font-black text-stone-900 dark:text-white mt-0.5">
              {availableIntegratedItems.filter(i => !i.isImported).length.toLocaleString("fa-IR")} آماده | {availableIntegratedItems.filter(i => i.isImported).length.toLocaleString("fa-IR")} صادرشده
            </div>
          </div>
        </div>
      </div>

      {/* NAVIGATION TABS */}
      <div className="flex flex-wrap gap-1.5 p-1.5 bg-stone-100/80 dark:bg-slate-800/80 rounded-[1.8rem] border border-stone-200/50 dark:border-slate-700/60">
        <button
          onClick={() => setActiveTab("reports")}
          className={`flex items-center gap-2 px-6 py-3 rounded-2xl text-xs font-black transition-all cursor-pointer ${
            activeTab === "reports"
              ? "bg-stone-900 text-white shadow-sm scale-105"
              : "text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white"
          }`}
        >
          <FileText size={16} /> گزارشات روزانه کارگاهی
        </button>
        <button
          onClick={() => setActiveTab("materials")}
          className={`flex items-center gap-2 px-6 py-3 rounded-2xl text-xs font-black transition-all cursor-pointer ${
            activeTab === "materials"
              ? "bg-stone-900 text-white shadow-sm scale-105"
              : "text-stone-600 hover:text-stone-900"
          }`}
        >
          <Layers size={16} /> کنترل مصالح مصرفی (MRS / MIV)
        </button>
        <button
          onClick={() => setActiveTab("tech_office")}
          className={`flex items-center gap-2 px-6 py-3 rounded-2xl text-xs font-black transition-all relative cursor-pointer ${
            activeTab === "tech_office"
              ? "bg-stone-900 text-white shadow-sm scale-105"
              : "text-stone-600 hover:text-stone-900"
          }`}
        >
          <ArrowLeftRight size={16} /> انطباق با دفتر فنی ({contractTypeMeta.code === 'FEHREST_BAHA' ? 'صورت‌جلسه' : contractTypeMeta.code === 'LUMP_SUM' ? 'مایلستون سرجمع' : contractTypeMeta.code === 'COST_PLUS' ? 'مدیریت پیمان' : 'CBS'})
          <span className="absolute -top-1 -left-1 px-1.5 py-0.5 bg-rose-500 text-white text-[8px] font-black rounded-full animate-bounce">
            استاندارد ۴ پیمان
          </span>
        </button>
        <button
          onClick={() => setActiveTab("analytics")}
          className={`flex items-center gap-2 px-6 py-3 rounded-2xl text-xs font-black transition-all cursor-pointer ${
            activeTab === "analytics"
              ? "bg-stone-900 text-white shadow-sm scale-105"
              : "text-stone-600 hover:text-stone-900"
          }`}
        >
          <BarChart3 size={16} /> داشبورد تحلیلی و پیشرفت کارگاه
        </button>
      </div>

      {/* --- CONTENT AREA --- */}
      <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#ece5d8] shadow-sm min-h-[500px]">
        {/* TAB 1: REPORTS */}
        {activeTab === "reports" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-[#ece5d8] pb-4">
              <h3 className="font-black text-stone-800 text-lg flex items-center gap-2">
                <FileText size={20} className="text-stone-500" /> لیست گزارشات روزانه کارگاه
              </h3>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs bg-stone-100 px-3 py-1.5 rounded-full font-bold text-stone-500 hidden sm:inline-block">
                  پروژه فعال: {currentProject?.title}
                </span>
                <button
                  onClick={handleExportReportsCsv}
                  className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2 rounded-xl text-xs font-black hover:bg-emerald-100 transition-all shadow-sm cursor-pointer"
                  title="خروجی اکسل (CSV) گزارشات روزانه مطابق با فیلتر بازه زمانی"
                >
                  <Download size={15} /> خروجی اکسل
                </button>
                <button
                  onClick={() => openOfficialPrintModal('SUMMARY_PERIODIC', undefined, hasActiveExecutionFilters)}
                  className="flex items-center gap-2 bg-stone-100 border border-[#e5ded0] text-stone-700 px-4 py-2 rounded-xl text-xs font-black hover:bg-stone-200 transition-all shadow-sm cursor-pointer"
                >
                  <Printer size={16} /> {reportDateFrom || reportDateTo ? "چاپ رسمی گزارش بازه انتخابی" : "چاپ رسمی گزارش کلی"}
                </button>
                {canCreateExecution && reports.some((r) => String(r.projectId) === String(selectedProjectId) && r.status !== WorkflowStatus.REJECTED) && (
                  <button
                    onClick={openCopyFromLastReport}
                    className="flex items-center gap-2 px-3.5 py-2 bg-stone-900 text-white font-black rounded-xl text-xs shadow-sm hover:bg-stone-800 transition-all cursor-pointer"
                    title="کپی اکیپ‌های نیروی انسانی، ماشین‌آلات و موانع باز از آخرین گزارش روزانه به امروز"
                  >
                    <Copy size={15} /> کپی از آخرین گزارش
                  </button>
                )}
                {canCreateExecution && (
                  <button
                    onClick={openCreateModal}
                    className="flex items-center gap-2 px-4 py-2 bg-amber-500 text-stone-950 font-black rounded-xl text-xs shadow-md shadow-amber-500/20 hover:bg-amber-600 transition-all cursor-pointer"
                  >
                    <Plus size={16} /> ثبت گزارش جدید
                  </button>
                )}
              </div>
            </div>

            {/* Cross-Module Live Site Blockers Alert Strip (QC NCRs / HSE SWO / Suspended Permits) */}
            {siteBlockers.total > 0 && (
              <div className="bg-rose-50/80 border border-rose-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 text-rose-800 font-black">
                  <ShieldAlert size={18} className="text-rose-600 shrink-0" />
                  <span>هشدارهای فعال کارگاه (اتصال زنده به QC، ایمنی HSE و مجوزهای کار):</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 font-bold">
                  {siteBlockers.openQcNcrCount > 0 && (
                    <span className="px-2.5 py-1 rounded-xl bg-white border border-rose-200 text-rose-700 text-[11px]">
                      {siteBlockers.openQcNcrCount.toLocaleString("fa-IR")} عدم انطباق باز (QC NCR)
                      {siteBlockers.qcStoppageHours > 0 ? ` • توقف: ${siteBlockers.qcStoppageHours.toLocaleString("fa-IR")} س` : ""}
                    </span>
                  )}
                  {siteBlockers.pendingHoldPointRfiCount > 0 && (
                    <span className="px-2.5 py-1 rounded-xl bg-white border border-amber-300 text-amber-800 text-[11px]">
                      {siteBlockers.pendingHoldPointRfiCount.toLocaleString("fa-IR")} نقطه توقف بازرسی منتظر تایید (Hold Point)
                    </span>
                  )}
                  {siteBlockers.openHseNcrCount > 0 && (
                    <span className="px-2.5 py-1 rounded-xl bg-white border border-amber-200 text-amber-800 text-[11px]">
                      {siteBlockers.openHseNcrCount.toLocaleString("fa-IR")} اخطار/توقف ایمنی باز (HSE NCR / SWO)
                    </span>
                  )}
                  {siteBlockers.flaggedPermitCount > 0 && (
                    <span className="px-2.5 py-1 rounded-xl bg-white border border-indigo-200 text-indigo-800 text-[11px]">
                      {siteBlockers.flaggedPermitCount.toLocaleString("fa-IR")} مجوز کار متوقف یا منقضی
                    </span>
                  )}
                </div>
              </div>
            )}

            {reports.filter(r => r.projectId === selectedProjectId).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-stone-400 border border-dashed border-[#e5ded0] rounded-3xl">
                <CloudSun size={54} className="mb-4 text-stone-300 stroke-[1.5]" />
                <p className="font-bold">هیچ گزارش روزانه‌ای برای این پروژه ثبت نشده است.</p>
                <p className="text-xs mt-2">با زدن دکمه ثبت گزارش جدید در بالا، اولین گزارش کارگاهی را صادر کنید.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Search Bar, Date Range Filter & Status Filter */}
                <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3 bg-[#faf8f4]/50 p-4 rounded-[2rem] border border-[#ece5d8]">
                  <div className="relative flex-1 min-w-[220px] group/search">
                    <Search
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-stone-400 group-focus-within:text-stone-500 transition-colors"
                      size={18}
                    />
                    <input
                      type="text"
                      placeholder="جستجوی سریع در شماره، تاریخ، شرح، جبهه کاری، تخصص و..."
                      value={reportsSearchTerm}
                      onChange={(e) => setReportsSearchTerm(e.target.value)}
                      className="w-full bg-white pr-11 pl-4 py-2.5 rounded-2xl text-xs font-bold outline-none border border-[#e5ded0] focus:border-stone-500 focus:ring-4 focus:ring-stone-50 transition-all shadow-sm"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-36">
                      <ShamsiDatePicker
                        value={reportDateFrom}
                        onChange={setReportDateFrom}
                        placeholder="از تاریخ..."
                        inputClassName="!px-3 !py-2 !bg-white !border-[#e5ded0] !rounded-xl !text-xs !font-bold !text-center"
                      />
                    </div>
                    <div className="w-36">
                      <ShamsiDatePicker
                        value={reportDateTo}
                        onChange={setReportDateTo}
                        placeholder="تا تاریخ..."
                        inputClassName="!px-3 !py-2 !bg-white !border-[#e5ded0] !rounded-xl !text-xs !font-bold !text-center"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-[#ece5d8]">
                    {[
                      { id: "ALL", label: "همه وضعیت‌ها" },
                      { id: "APPROVED", label: "تایید شده" },
                      { id: "IN_REVIEW", label: "در گردش بررسی" },
                      { id: "DRAFT", label: "پیش‌نویس / عودتی" },
                    ].map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setReportStatusFilter(st.id as any)}
                        className={`px-3 py-1.5 rounded-xl text-[10px] font-black transition-all cursor-pointer ${
                          reportStatusFilter === st.id
                            ? "bg-stone-900 text-white shadow-xs"
                            : "text-stone-500 hover:bg-stone-100"
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                  {(reportsSearchTerm || reportDateFrom || reportDateTo) && (
                    <button
                      onClick={() => {
                        setReportsSearchTerm("");
                        setReportDateFrom("");
                        setReportDateTo("");
                      }}
                      className="text-xs text-rose-500 hover:text-rose-700 font-bold transition-colors text-right shrink-0"
                    >
                      پاک کردن فیلترها ×
                    </button>
                  )}
                </div>

                <div className="bg-white rounded-3xl border border-[#ece5d8] shadow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="text-stone-400 font-black border-b bg-[#faf8f4]/50 uppercase tracking-widest">
                          <th className="p-4 w-12 text-center">ردیف</th>
                          <th className="p-4 w-28">شماره گزارش</th>
                          <th className="p-4 w-28 text-center">تاریخ صدور</th>
                          <th className="p-4 w-32 text-center">جوی / دما / شیفت</th>
                          <th className="p-4 w-36 text-center">ساعت کار / HSE</th>
                          <th className="p-4">شرح کلی کارها و مشاهدات</th>
                          <th className="p-4 w-44 text-center">آمار کارگاهی</th>
                          <th className="p-4 w-32 text-center">وضعیت تایید</th>
                          <th className="p-4 w-56 text-center">عملیات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(() => {
                          const fromBound = toEnglishDigits(reportDateFrom.trim());
                          const toBound = toEnglishDigits(reportDateTo.trim());
                          const filtered = reports
                            .filter(r => r.projectId === selectedProjectId)
                            .filter(r => {
                              const d = toEnglishDigits((r.date || "").trim());
                              if (fromBound && d && d < fromBound) return false;
                              if (toBound && d && d > toBound) return false;
                              return true;
                            })
                            .filter(r => {
                              if (reportStatusFilter === "APPROVED") {
                                return (
                                  r.status === WorkflowStatus.APPROVED_FINAL ||
                                  r.status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
                                  r.status === WorkflowStatus.APPROVED_BY_CONSULTANT
                                );
                              }
                              if (reportStatusFilter === "IN_REVIEW") {
                                return (
                                  r.status === WorkflowStatus.IN_REVIEW ||
                                  r.status === WorkflowStatus.IN_CONSULTANT_REVIEW ||
                                  r.status === WorkflowStatus.IN_EMPLOYER_REVIEW ||
                                  r.status === WorkflowStatus.SENT_TO_CONSULTANT ||
                                  r.status === WorkflowStatus.SENT_TO_EMPLOYER ||
                                  r.status === WorkflowStatus.APPROVED_INTERNAL
                                );
                              }
                              if (reportStatusFilter === "DRAFT") {
                                return r.status === WorkflowStatus.DRAFT || r.status === WorkflowStatus.REJECTED;
                              }
                              return true;
                            })
                            .filter(r => {
                              if (!reportsSearchTerm.trim()) return true;
                              const q = reportsSearchTerm.toLowerCase();
                              return (
                                r.reportNumber.toLowerCase().includes(q) ||
                                r.date.includes(q) ||
                                (r.weather || "").toLowerCase().includes(q) ||
                                (r.description || "").toLowerCase().includes(q) ||
                                (r.preparedBy || "").toLowerCase().includes(q) ||
                                r.labor.some(l => l.role.toLowerCase().includes(q) || (l.organization || "").toLowerCase().includes(q)) ||
                                r.workItems.some(w => w.description.toLowerCase().includes(q) || (w.itemCode || "").toLowerCase().includes(q) || (w.location || "").toLowerCase().includes(q))
                              );
                            });

                          if (filtered.length === 0) {
                            return (
                              <tr>
                                <td colSpan={9} className="p-12 text-center text-stone-400 font-bold">
                                  هیچ گزارش روزانه‌ای مطابق با فیلتر انتخابی یافت نشد.
                                </td>
                              </tr>
                            );
                          }

                          return filtered.map((report, idx) => {
                            const statusLabel = WorkflowService.getStatusLabel(report.status);
                            const statusColor = getStatusBadgeClass(report.status);
                            const actions = currentUser ? WorkflowService.getAvailableActions(report, currentUser, userOrgType || undefined) : [];
                            const isUnread = unreadRecordIds.has(String(report.id));
                            const workersCount = (report.labor || []).reduce((s, l) => s + Number(l.count || 0), 0);
                            const machinesCount = (report.machinery || []).reduce((s, m) => s + Number(m.count || 0), 0);

                            return (
                              <tr
                                key={report.id}
                                id={`record-${report.id}`}
                                onClick={() => handleReportRowClick(report.id)}
                                className={`border-b last:border-0 transition-all duration-500 cursor-pointer group ${
                                  isUnread ? 'bg-amber-100/50 dark:bg-amber-950/30 border-r-4 border-r-amber-500 shadow-xs ring-1 ring-amber-400/30' : ''
                                } ${
                                  highlightedRecordId === report.id
                                    ? 'bg-yellow-100/80 dark:bg-yellow-950/50 scale-[1.005] shadow-md z-10 relative ring-2 ring-amber-400'
                                    : 'hover:bg-[#faf8f4]'
                                }`}
                              >
                                <td className="p-4 text-center font-bold text-stone-300">
                                  {(idx + 1).toLocaleString("fa-IR")}
                                </td>
                                <td className="p-4 font-black text-stone-800">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span>{report.reportNumber}</span>
                                    {isUnread && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                                        دیده نشده
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="p-4 text-center">
                                  <div className="inline-flex items-center gap-1 bg-stone-100 px-2.5 py-1 rounded-full font-bold text-stone-600">
                                    <Calendar size={12} className="text-stone-500" />
                                    {report.date}
                                  </div>
                                </td>
                                <td className="p-4 text-center">
                                  <div className="font-bold text-stone-700">{report.weather} ({report.minTemp}°~{report.maxTemp}°)</div>
                                  <div className="text-[10px] text-stone-400 mt-0.5">
                                    {report.dayShift === "DAY" ? "روزکار" : report.dayShift === "NIGHT" ? "شب‌کار" : "دو شیفت"}
                                  </div>
                                </td>
                                <td className="p-4 text-center">
                                  <div className="flex flex-col items-center gap-1">
                                    <span className="text-[10px] font-bold text-stone-700">
                                      مفید: {(report.effectiveWorkHours ?? 8).toLocaleString("fa-IR")} س
                                      {Number(report.stoppageHours || 0) > 0 && (
                                        <span className="text-rose-600 mr-1">
                                          (توقف: {Number(report.stoppageHours).toLocaleString("fa-IR")} س)
                                        </span>
                                      )}
                                    </span>
                                    <span className={`px-2 py-0.5 rounded-full text-[9px] font-black ${
                                      report.hseStatus === "MINOR_INCIDENT" || report.hseStatus === "MAJOR_INCIDENT"
                                        ? "bg-rose-100 text-rose-700"
                                        : report.hseStatus === "NEAR_MISS"
                                          ? "bg-amber-100 text-amber-700"
                                          : "bg-emerald-50 text-emerald-700"
                                    }`}>
                                      {report.hseStatus === "MINOR_INCIDENT" || report.hseStatus === "MAJOR_INCIDENT" ? "حادثه HSE" : report.hseStatus === "NEAR_MISS" ? "شبه حادثه" : "ایمن (Safe)"}
                                    </span>
                                  </div>
                                </td>
                                <td className="p-4">
                                  <p className="text-stone-500 line-clamp-1 max-w-xs leading-relaxed" title={report.description || ""}>
                                    {report.description || "---"}
                                  </p>
                                </td>
                                <td className="p-4 text-center text-stone-600 font-bold">
                                  <div className="flex flex-wrap justify-center gap-1 text-[10px]">
                                    <span className="bg-stone-100 px-2 py-0.5 rounded-md">{(report.workItems || []).length.toLocaleString("fa-IR")} کارکرد</span>
                                    <span className="bg-teal-50 text-teal-700 px-2 py-0.5 rounded-md">{workersCount.toLocaleString("fa-IR")} نفر</span>
                                    {machinesCount > 0 && (
                                      <span className="bg-orange-50 text-orange-700 px-2 py-0.5 rounded-md">{machinesCount.toLocaleString("fa-IR")} دستگاه</span>
                                    )}
                                  </div>
                                </td>
                                <td className="p-4 text-center align-middle">
                                  <div className="flex flex-col items-center gap-1">
                                    <WorkflowPipelineStepper item={report as any} mode="mini" />
                                    <WorkflowCustodyBadge
                                      item={report as any}
                                      currentUser={currentUser}
                                      userOrgType={userOrgType || undefined}
                                      showOnlyWhenLockedOrAssigned
                                      compact
                                    />
                                  </div>
                                </td>
                                <td className="p-4 text-center align-middle" onClick={(e) => e.stopPropagation()}>
                                  <div className="flex flex-col items-center justify-center gap-1.5">
                                    <WorkflowActionToolbar
                                      item={report as any}
                                      currentUser={currentUser}
                                      userOrgType={userOrgType || undefined}
                                      onAction={(targetItem, act) => handleWorkflowClick(targetItem, act)}
                                    />
                                    <div className="flex items-center justify-center gap-1">
                                      <button
                                        onClick={() => setViewingReport(report)}
                                        className="p-1.5 bg-stone-100 hover:bg-stone-200 text-stone-600 rounded-lg transition-colors cursor-pointer"
                                        title="مشاهده جزئیات کامل"
                                      >
                                        <Eye size={14} />
                                      </button>
                                      <button
                                        onClick={() => openOfficialPrintModal('SINGLE_REPORT', report.id)}
                                        className="p-1.5 text-stone-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-all cursor-pointer"
                                        title="چاپ رسمی گزارش روزانه"
                                      >
                                        <Printer size={14} />
                                      </button>
                                      <button
                                        onClick={() => {
                                          setHistoryItem(report);
                                          setHistoryModalOpen(true);
                                        }}
                                        className="p-1.5 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-lg transition-all cursor-pointer"
                                        title="تاریخچه گردش‌کار"
                                      >
                                        <ScrollText size={14} />
                                      </button>
                                      {currentUser && WorkflowService.canEdit(report, currentUser) && (
                                        <button
                                          onClick={() => openEditModal(report)}
                                          className="p-1.5 text-stone-500 hover:text-stone-900 hover:bg-stone-100 rounded-lg transition-colors cursor-pointer"
                                          title="ویرایش گزارش"
                                        >
                                          <Edit3 size={14} />
                                        </button>
                                      )}
                                      {currentUser && WorkflowService.canDelete(report, currentUser) && (
                                        <button
                                          onClick={() => confirmDelete(report.id)}
                                          className="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                          title="حذف گزارش"
                                        >
                                          <Trash2 size={14} />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: MATERIALS CONSUMPTION (MRS & MIV) */}
        {activeTab === "materials" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#ece5d8] pb-4">
              <div>
                <h3 className="font-black text-stone-800 text-lg flex items-center gap-2">
                  <Layers size={20} className="text-stone-500" /> کنترل زنجیره تامین و مصرف مصالح کارگاه (MRS / MIV)
                </h3>
                <p className="text-stone-400 text-xs mt-1">تطبیق قبوض ورود انبار (MRS)، سهمیه حواله خروج (MIV) و مصرف واقعی ثبت شده در گزارشات روزانه</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleExportMaterialsCsv}
                  className="flex items-center gap-2 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-black shadow-sm transition-all cursor-pointer"
                >
                  <Download size={15} /> خروجی اکسل تراز
                </button>
                <button
                  onClick={() => openOfficialPrintModal('MATERIALS_BALANCE', undefined, hasActiveExecutionFilters)}
                  className="flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black shadow-sm transition-all active:scale-95 cursor-pointer"
                >
                  <Printer size={16} /> چاپ رسمی تراز مصالح
                </button>
              </div>
            </div>

            {/* MRS INBOUND SUMMARY + MIV ALLOCATION SUMMARY */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* MRS Card */}
              <div className="bg-[#faf8f4] p-5 rounded-[2rem] border border-[#ece5d8] space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                      <Package size={18} className="text-teal-600" /> موجودی ورودی انبار کارگاه (قبوض MRS مصوب)
                    </h4>
                    <p className="text-stone-400 text-[11px] mt-0.5 font-bold">مصالح وارد شده به انبار کارگاه که تایید QC و گردش کار را دریافت کرده‌اند</p>
                  </div>
                  <span className="text-[10px] bg-teal-50 text-teal-700 border border-teal-200 px-2.5 py-1 rounded-xl font-black">
                    {approvedMrsMaterials.length.toLocaleString("fa-IR")} قلم مصالح
                  </span>
                </div>
                {approvedMrsMaterials.length === 0 ? (
                  <div className="bg-white p-5 rounded-2xl border border-[#ece5d8] text-center text-xs text-stone-400 font-bold">
                    هیچ قبض ورود انبار (MRS) تایید شده‌ای در دفتر فنی ثبت نشده است.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-64 overflow-y-auto pr-1">
                    {approvedMrsMaterials.map((item, idx) => (
                      <div key={idx} className="bg-white p-3.5 rounded-2xl border border-[#ece5d8] flex justify-between items-center shadow-xs">
                        <div>
                          <div className="text-xs font-black text-stone-800">{item.materialName}</div>
                          <div className="text-[10px] text-stone-400 font-bold mt-0.5">واحد: {item.unit}</div>
                        </div>
                        <div className="text-left">
                          <span className="text-[10px] text-stone-400 block">ورودی مصوب</span>
                          <span className="text-sm font-black text-teal-700 font-mono">{item.inboundQty.toLocaleString("fa-IR")}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* MIV Card */}
              <div className="bg-[#faf8f4] p-5 rounded-[2rem] border border-[#ece5d8] space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                      <Layers size={18} className="text-amber-600" /> سهمیه‌های مصوب خروج به پای کار (حواله MIV)
                    </h4>
                    <p className="text-stone-400 text-[11px] mt-0.5 font-bold">مقایسه سقف حواله خروج انبار با مصرف تجمعی در گزارش‌های روزانه</p>
                  </div>
                  <span className="text-[10px] bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-1 rounded-xl font-black">
                    {mivConsumptionSummary.length.toLocaleString("fa-IR")} سهمیه فعال
                  </span>
                </div>
                {mivConsumptionSummary.length === 0 ? (
                  <div className="bg-white p-5 rounded-2xl border border-[#ece5d8] text-center text-xs text-stone-400 font-bold">
                    هیچ حواله خروج مصالح (MIV) تایید شده‌ای یافت نشد. برای ثبت مصرف مصالح در گزارش روزانه، ابتدا باید حواله خروج (MIV) صادر و تایید شود.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-64 overflow-y-auto pr-1">
                    {mivConsumptionSummary.map((item, idx) => {
                      const pct = item.netIssuedQuota > 0 ? Math.min(100, (item.consumedQty / item.netIssuedQuota) * 100) : (item.consumedQty > 0 ? 100 : 0);
                      return (
                        <div key={idx} className="bg-white p-3.5 rounded-2xl border border-[#ece5d8] space-y-2 shadow-xs">
                          <div className="flex justify-between items-center gap-2">
                            <span className="text-xs font-black text-stone-800">{item.materialName}</span>
                            <div className="flex items-center gap-1.5">
                              {item.returnedQty > 0 && (
                                <span className="text-[9px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded-md" title="مقدار برگشتی به انبار با برگه MRV مصوب">
                                  برگشت MRV: {item.returnedQty.toLocaleString("fa-IR")}
                                </span>
                              )}
                              <span className="text-[10px] text-stone-400 font-bold">{item.unit}</span>
                            </div>
                          </div>
                          <div className="grid grid-cols-3 gap-1 text-center text-[10px] bg-[#faf8f4] p-1.5 rounded-xl">
                            <div>
                              <span className="block text-stone-400">سهمیه خالص</span>
                              <span className="font-black text-stone-700" title={`حواله MIV: ${item.approvedQty.toLocaleString("fa-IR")} | برگشتی MRV: ${item.returnedQty.toLocaleString("fa-IR")}`}>
                                {item.netIssuedQuota.toLocaleString("fa-IR")}
                              </span>
                            </div>
                            <div>
                              <span className="block text-stone-400">مصرف</span>
                              <span className="font-black text-amber-700">{item.consumedQty.toLocaleString("fa-IR")}</span>
                            </div>
                            <div>
                              <span className="block text-stone-400">مانده</span>
                              <span className={`font-black ${item.remainingQty <= 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                {item.remainingQty.toLocaleString("fa-IR")}
                              </span>
                            </div>
                          </div>
                          <div className="w-full h-1.5 bg-stone-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${pct >= 100 ? 'bg-rose-500' : pct > 80 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="overflow-x-auto rounded-[1.8rem] border border-[#ece5d8]">
              <table className="w-full text-right text-sm">
                <thead className="bg-[#faf8f4] text-stone-500 font-black">
                  <tr>
                    <th className="p-4">تاریخ / شماره گزارش</th>
                    <th className="p-4">عنوان و شرح مصالح</th>
                    <th className="p-4">مقدار وارده روزانه</th>
                    <th className="p-4">مقدار مصرفی روزانه</th>
                    <th className="p-4">واحد سنجش</th>
                    <th className="p-4">خالص روزانه</th>
                    <th className="p-4">تراز خالص انباشته</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-stone-700">
                  {materialLedgerRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-10 text-center text-xs text-stone-400 font-bold">
                        هنوز هیچ تراکنش دریافت یا مصرف مصالحی در گزارش‌های تاییدشده/جاری ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    materialLedgerRows.map((m, idx) => (
                      <tr key={`${m.id || idx}-${m.reportNumber}`} className="hover:bg-[#faf8f4]/50 transition-colors">
                        <td className="p-4">
                          <div className="font-mono text-xs font-bold text-stone-800">{m.date}</div>
                          <div className="text-[10px] text-stone-400 font-mono">{m.reportNumber}</div>
                        </td>
                        <td className="p-4 font-bold">{m.materialName}</td>
                        <td className="p-4 text-emerald-600 font-bold font-mono">{m.receivedQty > 0 ? `+${m.receivedQty.toLocaleString("fa-IR")}` : "۰"}</td>
                        <td className="p-4 text-rose-500 font-bold font-mono">{m.consumedQty > 0 ? `-${m.consumedQty.toLocaleString("fa-IR")}` : "۰"}</td>
                        <td className="p-4 text-xs text-stone-500">{m.unit}</td>
                        <td className={`p-4 font-bold font-mono text-xs ${m.dayDelta >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                          {m.dayDelta > 0 ? `+${m.dayDelta.toLocaleString("fa-IR")}` : m.dayDelta === 0 ? "۰" : m.dayDelta.toLocaleString("fa-IR")}
                        </td>
                        <td className={`p-4 font-black font-mono ${m.cumulativeBalance >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                          {m.cumulativeBalance > 0 ? `+${m.cumulativeBalance.toLocaleString("fa-IR")}` : m.cumulativeBalance === 0 ? "۰" : m.cumulativeBalance.toLocaleString("fa-IR")} {m.unit}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: INTEGRATION WITH TECHNICAL OFFICE (4 CONTRACT TYPES) */}
        {activeTab === "tech_office" && (
          <div className="space-y-6">
            <div className="bg-amber-600 p-6 rounded-3xl text-white flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border border-amber-700/20 shadow-sm">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="p-1.5 bg-white/20 rounded-lg text-white">
                    <Sparkles size={18} className="animate-bounce" />
                  </span>
                  <h4 className="font-black text-lg">
                    {resolvedContractType === 'CBS'
                      ? "موتور انتقال کارکردهای ساختار شکست (CBS / EPC) به صورت‌وضعیت"
                      : resolvedContractType === 'LUMP_SUM'
                        ? "موتور انتقال پیشرفت مایلستون‌های سرجمع (Lump-Sum) به صورت‌وضعیت"
                        : resolvedContractType === 'COST_PLUS'
                          ? "موتور انتقال هزینه‌های واقعی و کارمزد مدیریت پیمان (Cost-Plus) به صورت‌وضعیت"
                          : "موتور صدور هوشمند صورت‌جلسات کارگاهی و ریزمتره (فهرست بها)"}
                  </h4>
                </div>
                <p className="text-white/85 text-xs">
                  {resolvedContractType === 'CBS'
                    ? "ردیف‌های کارکرد ثبت شده بر اساس ساختار شکست (CBS) را انتخاب کنید تا مستقیماً به کارتابل صورت‌وضعیت CBS در دفتر فنی ارسال شوند."
                    : resolvedContractType === 'LUMP_SUM'
                      ? "فقط مایلستون‌هایی که به وضعیت «تکمیل کارگاهی» یا «تایید نهایی گیت» رسیده‌اند مجاز به ارسال برای آزادسازی پرداخت سرجمع هستند."
                      : resolvedContractType === 'COST_PLUS'
                        ? "ردیف‌های هزینه‌کرد واقعی و اسناد مثبته کارگاهی را انتخاب کنید تا جهت محاسبه هزینه + کارمزد (Fee) به صورت‌وضعیت مدیریت پیمان ارسال گردند."
                        : "ردیف‌های کارکرد در گزارشات روزانه را انتخاب و به پیش‌نویس صورت‌جلسه کارگاهی (همراه با ردیف‌های ریزمتره) در دفتر فنی تبدیل نمایید."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {(() => {
                  const eligibleIds = availableIntegratedItems
                    .filter((it) => !it.isImported && !it.isMilestoneBlocked)
                    .map((it) => it.id);
                  const allSelected = eligibleIds.length > 0 && eligibleIds.every((id) => selectedWorkItemIds.includes(id));
                  return eligibleIds.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setSelectedWorkItemIds(allSelected ? [] : eligibleIds)}
                      className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl text-xs font-black border bg-white/15 hover:bg-white/25 text-white border-white/35 transition-all cursor-pointer"
                    >
                      <CheckSquare size={14} />
                      {allSelected ? "لغو انتخاب همه" : `انتخاب همه آماده (${eligibleIds.length.toLocaleString("fa-IR")})`}
                    </button>
                  ) : null;
                })()}
                <button
                  type="button"
                  onClick={() => setTechOfficeOnlyApproved(!techOfficeOnlyApproved)}
                  className={`px-3.5 py-2.5 rounded-2xl text-xs font-black border transition-all cursor-pointer ${
                    techOfficeOnlyApproved
                      ? "bg-amber-800/40 text-white border-white/30"
                      : "bg-white/20 text-white border-white/40"
                  }`}
                >
                  {techOfficeOnlyApproved ? "فقط گزارشات تاییدشده" : "نمایش همه گزارشات (شامل پیش‌نویس)"}
                </button>
                <button
                  onClick={openMinuteGeneration}
                  disabled={selectedWorkItemIds.length === 0}
                  className="px-5 py-3 bg-white hover:bg-[#faf8f4] text-stone-900 rounded-2xl text-xs font-black shadow-md transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  {resolvedContractType !== 'FEHREST_BAHA'
                    ? `ارسال کارکردها به دفتر فنی (${selectedWorkItemIds.length.toLocaleString("fa-IR")} ردیف)`
                    : `صدور پیش‌نویس صورت‌جلسه (${selectedWorkItemIds.length.toLocaleString("fa-IR")} ردیف)`}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-[1.8rem] border border-[#ece5d8]">
              <table className="w-full text-right text-sm">
                <thead className="bg-[#faf8f4] text-stone-500 font-black text-xs">
                  <tr>
                    <th className="p-4 w-12 text-center">انتخاب</th>
                    <th className="p-4">منشا (گزارش روزانه)</th>
                    <th className="p-4">
                      {resolvedContractType === 'LUMP_SUM'
                        ? "کد مایلستون"
                        : resolvedContractType === 'COST_PLUS'
                          ? "کد سرفصل هزینه"
                          : resolvedContractType === 'CBS'
                            ? "کد CBS"
                            : "آیتم فهرست بها"}
                    </th>
                    <th className="p-4">شرح فعالیت / کارکرد</th>
                    <th className="p-4 text-center">مقدار / پیشرفت</th>
                    <th className="p-4 text-center">
                      {resolvedContractType === 'COST_PLUS'
                        ? "هزینه واقعی و سند مثبته"
                        : resolvedContractType === 'LUMP_SUM'
                          ? "وضعیت گیت / شرط پرداخت"
                          : resolvedContractType === 'CBS'
                            ? "پیشرفت گره / سهم وزنی"
                            : "بهای واحد (ریال)"}
                    </th>
                    <th className="p-4">موقعیت / مجوز کار</th>
                    <th className="p-4 text-center">وضعیت انتقال</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-stone-700">
                  {availableIntegratedItems.map((item) => (
                    <tr key={item.id} className={`hover:bg-[#faf8f4]/50 transition-colors ${item.isMilestoneBlocked ? "bg-amber-50/20" : ""}`}>
                      <td className="p-4 text-center">
                        <input
                          type="checkbox"
                          checked={selectedWorkItemIds.includes(item.id)}
                          onChange={() => toggleWorkItemSelection(item.id)}
                          disabled={item.isImported || item.isMilestoneBlocked}
                          title={item.isMilestoneBlocked ? "در قرارداد سرجمع، ابتدا وضعیت گیت مایلستون باید به «تکمیل کارگاهی» یا «تایید نهایی گیت» تغییر یابد." : ""}
                          className="w-4 h-4 text-stone-900 rounded focus:ring-stone-500 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                        />
                      </td>
                      <td className="p-4">
                        <div className="font-bold text-stone-800 text-xs">گزارش {item.reportNumber}</div>
                        <div className="text-[10px] text-stone-400 font-mono">{item.reportDate}</div>
                        <span className={`mt-1 inline-block px-2 py-0.5 rounded-full text-[9px] font-black ${getStatusBadgeClass(item.reportStatus)}`}>
                          {WorkflowService.getStatusLabel(item.reportStatus)}
                        </span>
                      </td>
                      <td className="p-4">
                        <span className="px-2.5 py-1 bg-stone-100 font-mono text-[10px] rounded-lg font-black text-stone-700">
                          {item.itemCode || "آیتم آزاد"}
                        </span>
                      </td>
                      <td className="p-4 text-xs font-bold text-stone-700 max-w-xs">
                        {item.officialDescription ? (
                          <div className="flex flex-col gap-1">
                            <span className="text-amber-700">{item.officialDescription}</span>
                            {item.description &&
                             item.description.trim() !== item.officialDescription.trim() &&
                             !item.officialDescription.includes(item.description.trim()) && (
                              <span className="text-stone-400 text-[10px] italic border-r-2 border-[#e5ded0] pr-2">
                                {item.description}
                              </span>
                            )}
                          </div>
                        ) : (
                          item.description
                        )}
                      </td>
                      <td className="p-4 text-center">
                        <div className="font-black text-stone-800">{item.quantity.toLocaleString("fa-IR")}</div>
                        <div className="text-[10px] text-stone-400 font-bold">{item.unit}</div>
                      </td>
                      <td className="p-4 text-center">
                        {resolvedContractType === 'COST_PLUS' ? (
                          <div className="space-y-0.5">
                            <div className="font-mono text-xs font-black text-emerald-700">
                              {(item.actualCost || 0).toLocaleString("fa-IR")} ریال
                            </div>
                            <div className="text-[10px] text-stone-400 font-bold">
                              کارمزد: {item.costPlusFeePercent ?? 12}% {item.invoiceRef ? `| سند: ${item.invoiceRef}` : ""}
                            </div>
                          </div>
                        ) : resolvedContractType === 'LUMP_SUM' ? (
                          <div className="space-y-0.5">
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                              item.milestoneStatus === 'VERIFIED'
                                ? 'bg-emerald-50 text-emerald-700'
                                : item.milestoneStatus === 'ACHIEVED'
                                  ? 'bg-sky-50 text-sky-700'
                                  : 'bg-amber-50 text-amber-700'
                            }`}>
                              {item.milestoneStatus === 'VERIFIED' ? 'تایید نهایی گیت' : item.milestoneStatus === 'ACHIEVED' ? 'تکمیل کارگاهی' : 'در حال پیشرفت'}
                            </span>
                            {item.nodeProgressPercent ? (
                              <div className="text-[10px] font-mono font-bold text-indigo-700">
                                پیشرفت گیت: {item.nodeProgressPercent.toLocaleString("fa-IR")}%
                              </div>
                            ) : null}
                            {item.milestoneCondition && (
                              <div className="text-[10px] text-stone-400 truncate max-w-[160px] mx-auto" title={item.milestoneCondition}>
                                {item.milestoneCondition}
                              </div>
                            )}
                          </div>
                        ) : resolvedContractType === 'CBS' ? (
                          <div className="space-y-0.5">
                            <div className="font-mono text-xs font-black text-amber-700">
                              {item.nodeProgressPercent ? `گره: ${item.nodeProgressPercent.toLocaleString("fa-IR")}%` : "---"}
                            </div>
                            {item.weightPercent ? (
                              <div className="font-mono text-[10px] text-stone-500 font-bold">
                                سهم پروژه: {item.weightPercent.toLocaleString("fa-IR")}%
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="font-mono text-xs text-emerald-600 font-bold">
                            {item.unitPrice ? item.unitPrice.toLocaleString("fa-IR") : "---"}
                          </span>
                        )}
                      </td>
                      <td className="p-4 text-xs text-stone-600">
                        <div className="font-bold">{item.location || "---"}</div>
                        {item.permitNumber && (
                          <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[9px] font-black">
                            <ShieldCheck size={10} /> مجوز: {item.permitNumber}
                          </span>
                        )}
                      </td>
                      <td className="p-4 text-center">
                        {item.isImported ? (
                          <span className="px-2.5 py-1 bg-emerald-50 text-emerald-600 border border-emerald-100 rounded-lg text-[10px] font-black inline-flex items-center gap-1">
                            <CheckCircle size={10} /> منتقل شده به دفتر فنی
                          </span>
                        ) : item.isMilestoneBlocked ? (
                          <span className="px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-[10px] font-black inline-flex items-center gap-1" title="گیت مایلستون در وضعیت در حال پیشرفت است و تا تکمیل کارگاهی مجاز به انتقال پرداخت نیست">
                            <AlertTriangle size={10} /> نیازمند تکمیل گیت مایلستون
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 bg-amber-50 text-stone-900 border border-amber-100 rounded-lg text-[10px] font-black inline-flex items-center gap-1">
                            <RefreshCw size={10} /> آماده ارسال
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {availableIntegratedItems.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-12 text-center text-stone-400">
                        <Info size={36} className="mx-auto mb-2 text-stone-300" />
                        <p className="font-bold">هیچ ردیف کارکردی مطابق با فیلتر فعلی یافت نشد.</p>
                        <p className="text-xs mt-1 text-stone-400">
                          می‌توانید از دکمه بالا وضعیت «نمایش همه گزارشات» را فعال کنید یا ابتدا گزارش روزانه را تایید نمایید.
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: ANALYTICS & PHYSICAL PROGRESS DASHBOARD */}
        {activeTab === "analytics" && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#ece5d8] pb-4">
              <div>
                <h3 className="font-black text-stone-800 text-lg flex items-center gap-2">
                  <BarChart3 size={20} className="text-amber-600" /> داشبورد تحلیلی کارگاه و پایش پیشرفت فیزیکی ({contractTypeMeta.badge})
                </h3>
                <p className="text-stone-400 text-xs mt-1">
                  روند حضور نیروی انسانی، کارکرد ماشین‌آلات، تحلیل توقفات، راندمان پیمانکاران جزء و مقایسه تخصصی بر اساس نوع قرارداد
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  onClick={handleExportAnalyticsCsv}
                  className="flex items-center gap-2 px-4 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-black shadow-sm transition-all cursor-pointer shrink-0"
                >
                  <Download size={15} /> خروجی اکسل تحلیل کارگاه
                </button>
                <button
                  onClick={() => openOfficialPrintModal('PROGRESS_CONTRACT', undefined, hasActiveExecutionFilters)}
                  className="flex items-center gap-2 px-4 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-black shadow-sm transition-all cursor-pointer shrink-0"
                >
                  <Printer size={15} /> چاپ رسمی گزارش تحلیلی
                </button>
              </div>
            </div>

            {/* Contract-Specific Executive Intelligence Panel */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {resolvedContractType === "COST_PLUS" ? (
                <div className="bg-emerald-50/70 p-5 rounded-[2rem] border border-emerald-200 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-black text-emerald-900 text-sm flex items-center gap-2">
                      <DollarSign size={17} className="text-emerald-600" /> پایش مالی هزینه‌های مستقیم و کارمزد (مدیریت پیمان)
                    </h4>
                    <span className="text-[11px] font-black px-2.5 py-1 rounded-xl bg-white border border-emerald-200 text-emerald-700 font-mono">
                      مصرف بودجه: {contractAnalyticsSummary.budgetBurnPercent.toLocaleString("fa-IR")}%
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5 text-center">
                    <div className="bg-white p-3 rounded-2xl border border-emerald-100">
                      <span className="text-[10px] font-bold text-stone-400 block">هزینه واقعی سرفصل‌ها</span>
                      <span className="text-xs font-black font-mono text-stone-800">{contractAnalyticsSummary.totalActualCost.toLocaleString("fa-IR")}</span>
                    </div>
                    <div className="bg-white p-3 rounded-2xl border border-emerald-100">
                      <span className="text-[10px] font-bold text-stone-400 block">کارمزد تخمینی (Fee)</span>
                      <span className="text-xs font-black font-mono text-emerald-700">{Math.round(contractAnalyticsSummary.totalEstimatedFee).toLocaleString("fa-IR")}</span>
                    </div>
                    <div className="bg-white p-3 rounded-2xl border border-emerald-100">
                      <span className="text-[10px] font-bold text-stone-400 block">جمع قابل بازپرداخت</span>
                      <span className="text-xs font-black font-mono text-indigo-700">{Math.round(contractAnalyticsSummary.reimbursableTotal).toLocaleString("fa-IR")}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] font-bold">
                    <div className="bg-white/80 px-2.5 py-1.5 rounded-xl border border-emerald-100">
                      دستمزد/پیمانکار جزء: <strong className="font-mono block text-stone-800">{(contractAnalyticsSummary.costByCategory.LABOR_SUBCONTRACTOR || 0).toLocaleString("fa-IR")}</strong>
                    </div>
                    <div className="bg-white/80 px-2.5 py-1.5 rounded-xl border border-emerald-100">
                      مصالح و متریال: <strong className="font-mono block text-stone-800">{(contractAnalyticsSummary.costByCategory.MATERIAL || 0).toLocaleString("fa-IR")}</strong>
                    </div>
                    <div className="bg-white/80 px-2.5 py-1.5 rounded-xl border border-emerald-100">
                      ماشین‌آلات: <strong className="font-mono block text-stone-800">{(contractAnalyticsSummary.costByCategory.MACHINERY || 0).toLocaleString("fa-IR")}</strong>
                    </div>
                    <div className="bg-white/80 px-2.5 py-1.5 rounded-xl border border-emerald-100">
                      سربار/تنخواه: <strong className="font-mono block text-stone-800">{(contractAnalyticsSummary.costByCategory.OVERHEAD_PETTY_CASH || 0).toLocaleString("fa-IR")}</strong>
                    </div>
                  </div>
                </div>
              ) : resolvedContractType === "LUMP_SUM" ? (
                <div className="bg-indigo-50/70 p-5 rounded-[2rem] border border-indigo-200 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-black text-indigo-900 text-sm flex items-center gap-2">
                      <Target size={17} className="text-indigo-600" /> وضعیت تحقق گیت‌های پرداخت قرارداد سرجمع
                    </h4>
                    <span className="text-[11px] font-black px-2.5 py-1 rounded-xl bg-white border border-indigo-200 text-indigo-700 font-mono">
                      وزن محقق‌شده: {contractAnalyticsSummary.totalAchievedWeight.toLocaleString("fa-IR")}%
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="bg-white p-3 rounded-2xl border border-emerald-200">
                      <span className="text-[10px] font-bold text-stone-400 block">تایید نهایی گیت</span>
                      <span className="text-lg font-black text-emerald-700">{contractAnalyticsSummary.milestoneVerified.toLocaleString("fa-IR")}</span>
                    </div>
                    <div className="bg-white p-3 rounded-2xl border border-sky-200">
                      <span className="text-[10px] font-bold text-stone-400 block">تکمیل کارگاهی</span>
                      <span className="text-lg font-black text-sky-700">{contractAnalyticsSummary.milestoneAchieved.toLocaleString("fa-IR")}</span>
                    </div>
                    <div className="bg-white p-3 rounded-2xl border border-amber-200">
                      <span className="text-[10px] font-bold text-stone-400 block">در حال پیشرفت (قفل)</span>
                      <span className="text-lg font-black text-amber-700">{contractAnalyticsSummary.milestoneInProgress.toLocaleString("fa-IR")}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-50/60 p-5 rounded-[2rem] border border-amber-200 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-black text-amber-900 text-sm flex items-center gap-2">
                      <Layers size={17} className="text-amber-600" /> خلاصه انطباق اجرایی {resolvedContractType === "CBS" ? "ساختار شکست (CBS)" : "برآورد فهرست بها"}
                    </h4>
                    <span className="text-[11px] font-black px-2.5 py-1 rounded-xl bg-white border border-amber-200 text-amber-800">
                      {progressMetrics.filter((p) => p.isExceeded).length.toLocaleString("fa-IR")} ردیف دارای افزایش مقدار
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="bg-white p-3 rounded-2xl border border-amber-100">
                      <span className="text-[10px] font-bold text-stone-400 block">کل اقلام پایش‌شده</span>
                      <span className="text-lg font-black text-stone-800">{progressMetrics.length.toLocaleString("fa-IR")}</span>
                    </div>
                    <div className="bg-white p-3 rounded-2xl border border-emerald-100">
                      <span className="text-[10px] font-bold text-stone-400 block">اقلام بالای ۸۰٪</span>
                      <span className="text-lg font-black text-emerald-700">{progressMetrics.filter((p) => p.percent >= 80).length.toLocaleString("fa-IR")}</span>
                    </div>
                    <div className="bg-white p-3 rounded-2xl border border-indigo-100">
                      <span className="text-[10px] font-bold text-stone-400 block">{resolvedContractType === "CBS" ? "جمع وزن ثبت‌شده" : "میانگین پیشرفت"}</span>
                      <span className="text-lg font-black text-indigo-700 font-mono">
                        {resolvedContractType === "CBS"
                          ? `${contractAnalyticsSummary.totalCbsWeightLogged.toLocaleString("fa-IR")}%`
                          : `${(progressMetrics.length > 0 ? Number((progressMetrics.reduce((s, p) => s + p.percent, 0) / progressMetrics.length).toFixed(1)) : 0).toLocaleString("fa-IR")}%`}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Stoppage Hours Breakdown by Cause (Claim & EOT Evidence) */}
              <div className="bg-rose-50/50 p-5 rounded-[2rem] border border-rose-200/80 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-black text-rose-900 text-sm flex items-center gap-2">
                    <Clock size={17} className="text-rose-600" /> تحلیل ساعات توقف کارگاه به تفکیک علت (مبنای لایحه تاخیرات)
                  </h4>
                  <span className="text-[11px] font-black px-2.5 py-1 rounded-xl bg-white border border-rose-200 text-rose-700 font-mono">
                    کل توقف: {contractAnalyticsSummary.totalStoppageAll.toLocaleString("fa-IR")} ساعت
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] font-bold">
                  {[
                    { key: "GENERAL_STOPPAGE", label: "توقف جوی/قهری روز" },
                    { key: "EMPLOYER_DELAY", label: "تاخیر کارفرما" },
                    { key: "WEATHER", label: "موانع جوی" },
                    { key: "MATERIAL", label: "کمبود مصالح" },
                    { key: "MACHINERY", label: "خرابی ماشین‌آلات" },
                    { key: "TECHNICAL", label: "موانع فنی" },
                    { key: "ADMINISTRATIVE", label: "مجوزها و اداری" },
                    { key: "HSE", label: "توقف ایمنی HSE" }
                  ].map((item) => (
                    <div key={item.key} className="bg-white/90 px-2.5 py-2 rounded-xl border border-rose-100 flex items-center justify-between">
                      <span className="text-stone-500">{item.label}</span>
                      <span className={`font-mono font-black ${(contractAnalyticsSummary.stoppageByCause[item.key] || 0) > 0 ? "text-rose-700" : "text-stone-400"}`}>
                        {(contractAnalyticsSummary.stoppageByCause[item.key] || 0).toLocaleString("fa-IR")} س
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Charts Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Labor Trend Chart */}
              <div className="bg-[#faf8f4] p-5 rounded-[2rem] border border-[#ece5d8] space-y-4">
                <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                  <Users size={16} className="text-teal-600" /> نمودار روند نیروی انسانی و نفر-ساعت کارکرد
                </h4>
                {laborChartData.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-xs text-stone-400 font-bold">
                    داده‌ای برای نمایش نمودار نیروی انسانی ثبت نشده است.
                  </div>
                ) : (
                  <div className="h-64 w-full" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={laborChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5ded0" />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: "11px" }} />
                        <Bar dataKey="نفرات (تعداد)" fill="#0d9488" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="نفر-ساعت کارکرد" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Machinery Trend Chart */}
              <div className="bg-[#faf8f4] p-5 rounded-[2rem] border border-[#ece5d8] space-y-4">
                <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                  <Hammer size={16} className="text-orange-600" /> نمودار ساعت کارکرد فعال و آماده‌به‌کار ماشین‌آلات
                </h4>
                {machineryChartData.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-xs text-stone-400 font-bold">
                    داده‌ای برای نمایش نمودار ماشین‌آلات ثبت نشده است.
                  </div>
                ) : (
                  <div className="h-64 w-full" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={machineryChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5ded0" />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: "11px" }} />
                        <Line type="monotone" dataKey="ساعت فعال" stroke="#ea580c" strokeWidth={3} dot={{ r: 4 }} />
                        <Line type="monotone" dataKey="ساعت آماده‌به‌کار" stroke="#64748b" strokeWidth={2} strokeDasharray="4 4" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {/* Open Site Issues & Action Tracker */}
            <div className="bg-white rounded-[2rem] border border-rose-200/80 p-5 space-y-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-100 pb-3">
                <div>
                  <h4 className="font-black text-rose-900 text-sm flex items-center gap-2">
                    <AlertTriangle size={17} className="text-rose-600" /> تابلوی پیگیری موانع باز و معارضین کارگاهی (Action Tracker)
                  </h4>
                  <p className="text-[11px] text-stone-500 font-bold mt-0.5">
                    تمامی موانع رفع‌نشده گزارش‌های روزانه جهت پیگیری، مستندسازی لایحه تاخیرات و بستن آنی
                  </p>
                </div>
                <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black ${openSiteIssues.length > 0 ? "bg-rose-100 text-rose-800" : "bg-emerald-50 text-emerald-700"}`}>
                  {openSiteIssues.length > 0 ? (
                    `${openSiteIssues.length.toLocaleString("fa-IR")} مانع فعال در انتظار رفع`
                  ) : (
                    <>
                      <Check size={13} />
                      <span>هیچ مانع بازی ثبت نشده است</span>
                    </>
                  )}
                </span>
              </div>

              {openSiteIssues.length > 0 && (
                <div className="overflow-x-auto rounded-2xl border border-rose-100">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-rose-50/70 text-rose-900 font-black">
                      <tr>
                        <th className="p-3">گزارش / تاریخ</th>
                        <th className="p-3">شرح مانع یا معارض کارگاهی</th>
                        <th className="p-3 text-center">طبقه‌بندی</th>
                        <th className="p-3 text-center">شدت اثر</th>
                        <th className="p-3 text-center">ساعت توقف</th>
                        <th className="p-3 text-center">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rose-100/70">
                      {openSiteIssues.map((issue) => (
                        <tr key={`${issue.reportId}-${issue.problem.id}`} className="hover:bg-rose-50/30 transition-colors">
                          <td className="p-3 whitespace-nowrap">
                            <div className="font-mono font-black text-stone-800">{issue.reportNumber}</div>
                            <div className="text-[10px] text-stone-400 font-mono">{issue.reportDate}</div>
                          </td>
                          <td className="p-3 font-bold text-stone-800 max-w-md">{issue.problem.description}</td>
                          <td className="p-3 text-center font-bold text-stone-600">
                            {issue.problem.category === "EMPLOYER_DELAY"
                              ? "تاخیر کارفرما"
                              : issue.problem.category === "WEATHER"
                                ? "جوی"
                                : issue.problem.category === "MATERIAL"
                                  ? "مصالح"
                                  : issue.problem.category === "MACHINERY"
                                    ? "ماشین‌آلات"
                                    : issue.problem.category === "HSE"
                                      ? "ایمنی HSE"
                                      : issue.problem.category === "ADMINISTRATIVE"
                                        ? "اداری/مجوز"
                                        : "فنی"}
                          </td>
                          <td className="p-3 text-center">
                            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                              issue.problem.impact === "HIGH"
                                ? "bg-rose-100 text-rose-700"
                                : issue.problem.impact === "MEDIUM"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-stone-100 text-stone-600"
                            }`}>
                              {issue.problem.impact === "HIGH" ? "شدید" : issue.problem.impact === "MEDIUM" ? "متوسط" : "کم"}
                            </span>
                          </td>
                          <td className="p-3 text-center font-mono font-black text-rose-700">
                            {issue.problem.stoppageHours ? `${issue.problem.stoppageHours.toLocaleString("fa-IR")} س` : "-"}
                          </td>
                          <td className="p-3 text-center">
                            <button
                              type="button"
                              disabled={Boolean(issue.isFinalFrozen)}
                              onClick={() => handleQuickResolveProblem(issue.reportId, issue.problem.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-black transition-all disabled:opacity-40 cursor-pointer"
                              title={issue.isFinalFrozen ? "گزارش قفل نهایی شده است" : "ثبت رفع اثر این مانع"}
                            >
                              <Check size={12} />
                              <span>رفع اثر شد</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Subcontractor Workforce & Fleet Utilization Analytics */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Subcontractor / Organization Workforce Breakdown */}
              <div className="bg-[#faf8f4] p-5 rounded-[2rem] border border-[#ece5d8] space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                    <Building2 size={16} className="text-teal-600" /> تجمیع کارکرد اکیپ‌ها و پیمانکاران جزء
                  </h4>
                  <span className="text-[10px] font-black bg-white border border-[#e5ded0] px-2.5 py-1 rounded-xl text-stone-600">
                    {resourceProductivityAnalytics.subcontractorSummary.length.toLocaleString("fa-IR")} سازمان/اکیپ
                  </span>
                </div>
                {resourceProductivityAnalytics.subcontractorSummary.length === 0 ? (
                  <div className="bg-white p-6 rounded-2xl border border-[#ece5d8] text-center text-xs text-stone-400 font-bold">
                    داده‌ای از حضور اکیپ‌ها در گزارش‌های روزانه ثبت نشده است.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {resourceProductivityAnalytics.subcontractorSummary.map((sub, idx) => (
                      <div key={idx} className="bg-white p-3.5 rounded-2xl border border-[#ece5d8] flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="text-xs font-black text-stone-800">{sub.orgName}</div>
                          <div className="text-[10px] text-stone-400 font-bold">
                            {sub.activeDays.toLocaleString("fa-IR")} روز حضور{sub.rolesList.length > 0 ? ` | تخصص‌ها: ${sub.rolesList.join("، ")}` : ""}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 text-left">
                          <div>
                            <span className="text-[9px] text-stone-400 block">نفر-روز</span>
                            <span className="text-xs font-black font-mono text-teal-700">{sub.manDays.toLocaleString("fa-IR")}</span>
                          </div>
                          <div>
                            <span className="text-[9px] text-stone-400 block">نفر-ساعت</span>
                            <span className="text-xs font-black font-mono text-stone-800">{sub.manHours.toLocaleString("fa-IR")}</span>
                          </div>
                          {resolvedContractType === "COST_PLUS" && sub.wageCost > 0 && (
                            <div>
                              <span className="text-[9px] text-emerald-600 block">دستمزد (ریال)</span>
                              <span className="text-xs font-black font-mono text-emerald-700">{sub.wageCost.toLocaleString("fa-IR")}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Fleet Utilization & Breakdown Summary */}
              <div className="bg-[#faf8f4] p-5 rounded-[2rem] border border-[#ece5d8] space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                    <Wrench size={16} className="text-orange-600" /> پایش راندمان ناوگان ماشین‌آلات (Utilization %)
                  </h4>
                  <span className="text-[10px] font-black bg-white border border-[#e5ded0] px-2.5 py-1 rounded-xl text-stone-600">
                    {resourceProductivityAnalytics.fleetUtilizationSummary.length.toLocaleString("fa-IR")} نوع دستگاه
                  </span>
                </div>
                {resourceProductivityAnalytics.fleetUtilizationSummary.length === 0 ? (
                  <div className="bg-white p-6 rounded-2xl border border-[#ece5d8] text-center text-xs text-stone-400 font-bold">
                    داده‌ای از ناوگان ماشین‌آلات در گزارش‌های روزانه ثبت نشده است.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {resourceProductivityAnalytics.fleetUtilizationSummary.map((fl, idx) => (
                      <div key={idx} className="bg-white p-3.5 rounded-2xl border border-[#ece5d8] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-black text-stone-800">{fl.machineType}</span>
                            <span className="text-[10px] text-stone-400 font-bold mr-2">
                              (اوج استقرار: {fl.peakCount.toLocaleString("fa-IR")} دستگاه)
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {fl.breakdownCount > 0 && (
                              <span className="text-[9px] font-black px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                                {fl.breakdownCount.toLocaleString("fa-IR")} روز خرابی
                              </span>
                            )}
                            <span className={`text-xs font-black font-mono ${fl.utilizationPct >= 75 ? "text-emerald-700" : fl.utilizationPct >= 50 ? "text-amber-700" : "text-rose-700"}`}>
                              {fl.utilizationPct.toLocaleString("fa-IR")}% راندمان
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-[10px] font-bold text-stone-500">
                          <span>فعال: <strong className="font-mono text-stone-800">{fl.activeHours.toLocaleString("fa-IR")} س</strong></span>
                          <span>آماده‌به‌کار / بخواب: <strong className="font-mono text-rose-700">{fl.standbyHours.toLocaleString("fa-IR")} س</strong></span>
                          {resolvedContractType === "COST_PLUS" && fl.rentalCost > 0 && (
                            <span className="text-emerald-700 font-mono">اجاره: {fl.rentalCost.toLocaleString("fa-IR")} ریال</span>
                          )}
                        </div>
                        <div className="w-full h-1.5 bg-stone-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${fl.utilizationPct >= 75 ? "bg-emerald-500" : fl.utilizationPct >= 50 ? "bg-amber-500" : "bg-rose-500"}`}
                            style={{ width: `${Math.min(100, fl.utilizationPct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Physical Progress Comparison Table */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                  <TrendingUp size={18} className="text-emerald-600" /> جدول تطبیق پیشرفت فیزیکی اقلام پیمان با برآورد مصوب
                </h4>
                <span className="text-xs text-stone-400 font-bold">
                  تعداد اقلام پایش شده: {progressMetrics.length.toLocaleString("fa-IR")} ردیف
                </span>
              </div>

              <div className="overflow-x-auto rounded-[1.8rem] border border-[#ece5d8]">
                <table className="w-full text-right text-xs">
                  <thead className="bg-[#faf8f4] text-stone-500 font-black">
                    <tr>
                      <th className="p-4">کد آیتم / سرفصل</th>
                      <th className="p-4">شرح آیتم پیمان</th>
                      <th className="p-4 text-center">واحد</th>
                      <th className="p-4 text-center">مقدار / بودجه برآوردی</th>
                      <th className="p-4 text-center">کارکرد تجمعی اجرا</th>
                      <th className="p-4 w-56 text-center">درصد پیشرفت فیزیکی</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-stone-700">
                    {progressMetrics.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-10 text-center text-stone-400 font-bold">
                          هیچ ردیف برآوردی یا ساختار شکست (CBS/WBS) برای مقایسه پیشرفت فیزیکی یافت نشد.
                        </td>
                      </tr>
                    ) : (
                      progressMetrics.map((pm, idx) => (
                        <tr key={idx} className="hover:bg-[#faf8f4]/50 transition-colors">
                          <td className="p-4 font-mono font-black text-stone-700">{pm.code}</td>
                          <td className="p-4 font-bold">{pm.description}</td>
                          <td className="p-4 text-center text-stone-500">{pm.unit}</td>
                          <td className="p-4 text-center font-mono font-bold">{pm.estimateQty.toLocaleString("fa-IR")}</td>
                          <td className="p-4 text-center font-mono font-black text-stone-900">{pm.executedQty.toLocaleString("fa-IR")}</td>
                          <td className="p-4">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 bg-stone-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${pm.isExceeded ? "bg-rose-500" : pm.percent >= 80 ? "bg-emerald-500" : "bg-amber-500"}`}
                                  style={{ width: `${Math.min(100, pm.percent)}%` }}
                                />
                              </div>
                              <span className={`font-mono font-black w-12 text-left ${pm.isExceeded ? "text-rose-600" : "text-stone-700"}`}>
                                {pm.percent.toLocaleString("fa-IR")}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* --- FORM MODAL FOR CREATING/EDITING REPORTS --- */}
      {isFormOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white w-full max-w-6xl max-h-[92vh] rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-scaleIn text-stone-700">
            {/* Header */}
            <div className="p-6 bg-[#faf8f4] border-b border-[#ece5d8] flex justify-between items-center">
              <div>
                <h3 className="font-black text-lg text-stone-800 flex items-center gap-2">
                  <HardHat size={20} className="text-stone-500" />
                  {editingReport ? "ویرایش گزارش روزانه کارگاهی" : "ثبت گزارش روزانه کارگاهی جدید"}
                </h3>
                <p className="text-stone-500 text-xs mt-1 font-bold">
                  گزارش پس از ثبت در وضعیت «پیش‌نویس» قرار گرفته و به هیچ کاربری ارسال یا ارجاع خودکار نخواهد شد.
                </p>
              </div>
              <button
                onClick={() => setIsFormOpen(false)}
                className="p-2 hover:bg-stone-200 rounded-full transition-colors text-stone-400 hover:text-stone-700"
              >
                <X size={20} />
              </button>
            </div>

            {/* Form Fields body */}
            <form onSubmit={handleFormSubmit} className="flex-1 overflow-y-auto p-6 md:p-8 space-y-8">
              {/* Contract Status & Date-Range Governance Warning */}
              {(() => {
                const projStatus = String((currentProject as any)?.status || "").toUpperCase();
                const isBlockedStatus = ["SUSPENDED", "COMPLETED", "CLOSED", "TERMINATED"].includes(projStatus);
                const startBound = toEnglishDigits((currentProject as any)?.siteDeliveryDate || currentProject?.startDate || "");
                const endBound = toEnglishDigits(currentProject?.endDate || "");
                const currFormDate = toEnglishDigits(formDate || "");
                const isBeforeStart = Boolean(startBound && currFormDate && currFormDate < startBound);
                const isAfterEnd = Boolean(endBound && currFormDate && currFormDate > endBound);

                if (!isBlockedStatus && !isBeforeStart && !isAfterEnd) return null;
                return (
                  <div
                    className={`p-4 rounded-2xl border text-xs font-bold flex items-start gap-3 ${
                      isBlockedStatus
                        ? "bg-rose-50 border-rose-200 text-rose-800"
                        : "bg-amber-50 border-amber-200 text-amber-900"
                    }`}
                  >
                    <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      {isBlockedStatus && (
                        <div>
                          وضعیت قرارداد این پروژه «{projStatus}» (تعلیق / خاتمه‌یافته) است و ثبت گزارش جدید مجاز نمی‌باشد.
                        </div>
                      )}
                      {isBeforeStart && (
                        <div>
                          هشدار بازه پیمان: تاریخ گزارش ({formDate}) پیش از تاریخ تحویل زمین / شروع پیمان ({startBound}) است.
                        </div>
                      )}
                      {isAfterEnd && (
                        <div>
                          هشدار بازه پیمان: تاریخ گزارش ({formDate}) پس از تاریخ خاتمه اولیه پیمان ({endBound}) است (در صورت وجود تمدید مدت، در لایحه تاخیرات لحاظ گردد).
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* General details group */}
              <div className="bg-[#faf8f4] p-6 rounded-[2rem] border border-[#ece5d8] space-y-5">
                <div className="grid gap-4 md:grid-cols-5">
                  <div>
                    <label className="block text-xs font-black text-stone-500 mb-2">شماره گزارش</label>
                    <input
                      type="text"
                      required
                      value={formNumber}
                      onChange={(e) => setFormNumber(e.target.value)}
                      className="w-full px-4 py-2.5 bg-white border border-[#e5ded0] rounded-xl text-sm font-bold focus:ring-2 focus:ring-stone-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-stone-500 mb-2">تاریخ روزنامه کارگاهی</label>
                    <ShamsiDatePicker
                      required
                      value={formDate}
                      onChange={setFormDate}
                      inputClassName="!px-4 !py-2.5 !bg-white !border-[#e5ded0] !rounded-xl !text-sm !font-bold focus:!ring-2 focus:!ring-stone-500 !text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-stone-500 mb-2">شیفت کاری</label>
                    <select
                      value={formShift}
                      onChange={(e) => setFormShift(e.target.value as any)}
                      className="w-full px-4 py-2.5 bg-white border border-[#e5ded0] rounded-xl text-sm font-bold focus:ring-2 focus:ring-stone-500"
                    >
                      <option value="DAY">روزکار (Day Shift)</option>
                      <option value="NIGHT">شب‌کار (Night Shift)</option>
                      <option value="BOTH">دو شیفت (Two Shifts)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-black text-stone-500 mb-2">وضعیت هوا</label>
                    <select
                      value={formWeather}
                      onChange={(e) => setFormWeather(e.target.value)}
                      className="w-full px-4 py-2.5 bg-white border border-[#e5ded0] rounded-xl text-sm font-bold focus:ring-2 focus:ring-stone-500"
                    >
                      <option value="آفتابی">آفتابی</option>
                      <option value="ابری">ابری</option>
                      <option value="بارانی">بارانی</option>
                      <option value="برفی">برفی</option>
                      <option value="غبارآلود">غبارآلود</option>
                      <option value="طوفانی / یخبندان">طوفانی / یخبندان</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-black text-stone-500 mb-2">حداقل دما (C)</label>
                      <input
                        type="number"
                        value={formMinTemp}
                        onChange={(e) => setFormMinTemp(parseInt(e.target.value) || 0)}
                        className="w-full px-3 py-2.5 bg-white border border-[#e5ded0] rounded-xl text-sm font-bold focus:ring-2 focus:ring-stone-500 text-center"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-stone-500 mb-2">حداکثر دما (C)</label>
                      <input
                        type="number"
                        value={formMaxTemp}
                        onChange={(e) => setFormMaxTemp(parseInt(e.target.value) || 0)}
                        className="w-full px-3 py-2.5 bg-white border border-[#e5ded0] rounded-xl text-sm font-bold focus:ring-2 focus:ring-stone-500 text-center"
                      />
                    </div>
                  </div>
                </div>

                {/* Operational Governance: Effective Hours, Stoppage (Time Extension basis), HSE & TBT */}
                <div className="grid gap-4 md:grid-cols-6 pt-4 border-t border-[#e5ded0]">
                  <div>
                    <label className="block text-[11px] font-black text-stone-500 mb-1.5">ساعت کار مفید کارگاه</label>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      step="0.5"
                      value={formEffectiveHours}
                      onChange={(e) => setFormEffectiveHours(parseFloat(e.target.value) || 0)}
                      className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center text-emerald-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-black text-stone-500 mb-1.5">ساعت توقف جوی/قهری</label>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      step="0.5"
                      value={formStoppageHours}
                      onChange={(e) => setFormStoppageHours(parseFloat(e.target.value) || 0)}
                      className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center text-rose-600"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[11px] font-black text-stone-500 mb-1.5">علت توقف کارگاه (مستند لایحه تاخیرات)</label>
                    <input
                      type="text"
                      placeholder="مثلاً بارندگی شدید، قطع برق سراسری، عدم تحویل جبهه کاری..."
                      value={formStoppageReason}
                      onChange={(e) => setFormStoppageReason(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-black text-stone-500 mb-1.5">وضعیت ایمنی (HSE)</label>
                    <select
                      value={formHseStatus}
                      onChange={(e) => setFormHseStatus(e.target.value as any)}
                      className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                    >
                      <option value="SAFE">روز ایمن (Safe)</option>
                      <option value="NEAR_MISS">شبه حادثه (Near Miss)</option>
                      <option value="MINOR_INCIDENT">حادثه جزئی کارگاهی (Minor Incident)</option>
                      <option value="MAJOR_INCIDENT">حادثه شدید کارگاهی (Major Incident)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-black text-stone-500 mb-1.5">نفرات آموزش ایمنی (TBT)</label>
                    <input
                      type="number"
                      min={0}
                      value={formToolboxTalkCount}
                      onChange={(e) => setFormToolboxTalkCount(parseInt(e.target.value) || 0)}
                      className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-black text-stone-500 mb-1.5">بازدیدکنندگان کارگاه و دستورات کارگاهی (مشاور / کارفرما / بازرسان)</label>
                  <input
                    type="text"
                    placeholder="نام بازدیدکنندگان، سمت و خلاصه دستورات ابلاغی در بازدید امروز..."
                    value={formVisitorsLog}
                    onChange={(e) => setFormVisitorsLog(e.target.value)}
                    className="w-full px-4 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                  />
                </div>
              </div>

              {/* Description box (Dynamic Rows) */}
              <div className="space-y-4">
                <div className="flex justify-between items-center border-b border-[#ece5d8] pb-2">
                  <label className="block text-xs font-black text-stone-500">شرح کلی کارها و مشاهدات اصلی روزانه (ردیف به ردیف)</label>
                  <button
                    type="button"
                    onClick={addDescriptionRow}
                    className="text-xs bg-stone-50 text-amber-600 px-3 py-1.5 rounded-lg font-bold flex items-center gap-1 hover:bg-stone-100"
                  >
                    <Plus size={14} /> افزودن ردیف شرح کار
                  </button>
                </div>
                
                <div className="space-y-2">
                  {formDescriptionRows.map((row, idx) => (
                    <div key={row.id} className="flex items-center gap-3 bg-[#faf8f4] p-3 rounded-2xl border border-[#ece5d8]">
                      <span className="shrink-0 bg-stone-200 text-stone-600 w-6 h-6 rounded-full flex items-center justify-center text-xs font-black">
                        {(idx + 1).toLocaleString("fa-IR")}
                      </span>
                      <div className="flex-1">
                        <input
                          type="text"
                          required
                          placeholder="مثلاً بتن‌ریزی فونداسیون زون A، خاکبرداری کانال تأسیسات شرقی..."
                          value={row.text}
                          onChange={(e) => {
                            const updated = [...formDescriptionRows];
                            updated[idx].text = e.target.value;
                            setFormDescriptionRows(updated);
                          }}
                          className="w-full px-4 py-2.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold focus:ring-2 focus:ring-stone-500"
                        />
                      </div>
                      {formDescriptionRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeDescriptionRow(row.id)}
                          className="text-rose-500 hover:bg-rose-50 p-2 rounded-xl transition-colors"
                          title="حذف ردیف"
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* DYNAMIC FIELDSET 1: LABOR */}
              <div className="space-y-4">
                <div className="flex justify-between items-center border-b border-[#ece5d8] pb-2">
                  <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                    <Users size={16} className="text-teal-600" /> آمار و اکیپ‌های نیروی انسانی (نفرات)
                  </h4>
                  <button
                    type="button"
                    onClick={addLaborRow}
                    className="text-xs bg-teal-50 text-teal-600 px-3 py-1.5 rounded-lg font-bold flex items-center gap-1 hover:bg-teal-100"
                  >
                    <Plus size={14} /> افزودن ردیف نیروی انسانی
                  </button>
                </div>

                <div className="space-y-2">
                  {formLabor.length === 0 ? (
                    <div className="bg-[#faf8f4] p-4 rounded-2xl border border-dashed border-[#ece5d8] text-center text-xs text-stone-400 font-bold">
                      هیچ ردیفی برای آمار نیروی انسانی ثبت نشده است. برای ثبت، روی دکمه «افزودن ردیف نیروی انسانی» کلیک کنید.
                    </div>
                  ) : (
                    formLabor.map((row, idx) => (
                    <div key={row.id} className="bg-[#faf8f4] p-4 rounded-2xl border border-[#ece5d8] space-y-2.5">
                      <div className="flex flex-wrap md:flex-nowrap items-center gap-3">
                        <div className="flex-1 min-w-[150px]">
                          <input
                            type="text"
                            required
                            placeholder="نقش / تخصص (مثلاً آرماتوربند)"
                            value={row.role}
                            onChange={(e) => {
                              const updated = [...formLabor];
                              updated[idx].role = e.target.value;
                              setFormLabor(updated);
                            }}
                            className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div className="w-24">
                          <input
                            type="number"
                            required
                            min={1}
                            placeholder="تعداد"
                            value={row.count || ""}
                            onChange={(e) => {
                              const updated = [...formLabor];
                              updated[idx].count = parseInt(toEnglishDigits(e.target.value)) || 0;
                              setFormLabor(updated);
                            }}
                            className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center"
                          />
                        </div>
                        <div className="w-28">
                          <input
                            type="number"
                            required
                            min={0.5}
                            step="0.5"
                            placeholder="ساعت کار"
                            value={row.workHours || ""}
                            onChange={(e) => {
                              const updated = [...formLabor];
                              updated[idx].workHours = parseFloat(toEnglishDigits(e.target.value)) || 0;
                              setFormLabor(updated);
                            }}
                            className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center"
                          />
                        </div>
                        <div className="flex-1 min-w-[150px]">
                          <input
                            type="text"
                            placeholder="سازمان / پیمانکار فرعی"
                            value={row.organization}
                            onChange={(e) => {
                              const updated = [...formLabor];
                              updated[idx].organization = e.target.value;
                              setFormLabor(updated);
                            }}
                            className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => removeLaborRow(row.id)}
                          className="text-rose-500 hover:bg-rose-50 p-2 rounded-xl transition-colors"
                          title="حذف ردیف"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                      {resolvedContractType === 'COST_PLUS' && (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-emerald-200/60">
                          <div>
                            <label className="block text-[10px] font-black text-emerald-800 mb-1">هزینه دستمزد روزانه اکیپ (ریال)</label>
                            <input
                              type="number"
                              min={0}
                              placeholder="جمع دستمزد روزانه (ریال)"
                              value={row.dailyWageCost || ""}
                              onChange={(e) => {
                                const updated = [...formLabor];
                                updated[idx].dailyWageCost = parseFloat(toEnglishDigits(e.target.value)) || 0;
                                setFormLabor(updated);
                              }}
                              className="w-full px-3 py-1.5 bg-white border border-emerald-200 rounded-xl text-xs font-black font-mono text-emerald-700"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-black text-stone-500 mb-1">جبهه کاری / زون</label>
                            <input
                              type="text"
                              placeholder="محل استقرار اکیپ"
                              value={row.location || ""}
                              onChange={(e) => {
                                const updated = [...formLabor];
                                updated[idx].location = e.target.value;
                                setFormLabor(updated);
                              }}
                              className="w-full px-3 py-1.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-black text-stone-500 mb-1">شماره لیست / سند مثبته دستمزد</label>
                            <input
                              type="text"
                              placeholder="مثلاً PAY-1404-12"
                              value={row.voucherRef || ""}
                              onChange={(e) => {
                                const updated = [...formLabor];
                                updated[idx].voucherRef = e.target.value;
                                setFormLabor(updated);
                              }}
                              className="w-full px-3 py-1.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-mono font-bold"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                  )}
                </div>
              </div>

              {/* DYNAMIC FIELDSET 2: MACHINERY */}
              <div className="space-y-4">
                <div className="flex justify-between items-center border-b border-[#ece5d8] pb-2">
                  <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                    <Hammer size={16} className="text-orange-600" /> وضعیت و ساعت کار ماشین‌آلات کارگاهی
                  </h4>
                  <button
                    type="button"
                    onClick={addMachineryRow}
                    className="text-xs bg-orange-50 text-orange-600 px-3 py-1.5 rounded-lg font-bold flex items-center gap-1 hover:bg-orange-100"
                  >
                    <Plus size={14} /> افزودن ردیف ماشین‌آلات
                  </button>
                </div>

                <div className="space-y-2">
                  {formMachinery.length === 0 ? (
                    <div className="bg-[#faf8f4] p-4 rounded-2xl border border-dashed border-[#ece5d8] text-center text-xs text-stone-400 font-bold">
                      هیچ ردیفی برای وضعیت و ساعت کار ماشین‌آلات ثبت نشده است. برای ثبت، روی دکمه «افزودن ردیف ماشین‌آلات» کلیک کنید.
                    </div>
                  ) : (
                    formMachinery.map((row, idx) => (
                    <div key={row.id} className="bg-[#faf8f4] p-4 rounded-2xl border border-[#ece5d8] space-y-2.5">
                      <div className="flex flex-wrap md:flex-nowrap items-center gap-3">
                        <div className="flex-1 min-w-[150px]">
                          <input
                            type="text"
                            required
                            placeholder="نام دستگاه (مثلاً بیل مکانیکی)"
                            value={row.machineType}
                            onChange={(e) => {
                              const updated = [...formMachinery];
                              updated[idx].machineType = e.target.value;
                              setFormMachinery(updated);
                            }}
                            className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div className="w-20">
                          <input
                            type="number"
                            required
                            min={1}
                            placeholder="تعداد"
                            value={row.count || ""}
                            onChange={(e) => {
                              const updated = [...formMachinery];
                              updated[idx].count = parseInt(toEnglishDigits(e.target.value)) || 0;
                              setFormMachinery(updated);
                            }}
                            className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center"
                          />
                        </div>
                        <div className="w-24">
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            placeholder="ساعت کار"
                            value={row.activeHours ?? 0}
                            onChange={(e) => {
                              const updated = [...formMachinery];
                              updated[idx].activeHours = parseFloat(toEnglishDigits(e.target.value)) || 0;
                              setFormMachinery(updated);
                            }}
                            className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center"
                          />
                        </div>
                        <div className="w-24">
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            placeholder="آماده‌بکار"
                            value={row.standbyHours ?? 0}
                            onChange={(e) => {
                              const updated = [...formMachinery];
                              updated[idx].standbyHours = parseFloat(toEnglishDigits(e.target.value)) || 0;
                              setFormMachinery(updated);
                            }}
                            className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center"
                          />
                        </div>
                        <div className="w-36">
                          <select
                            value={row.status}
                            onChange={(e) => {
                              const updated = [...formMachinery];
                              updated[idx].status = e.target.value as any;
                              setFormMachinery(updated);
                            }}
                            className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-[10px] font-bold"
                          >
                            <option value="ACTIVE">فعال و آماده بخدمت</option>
                            <option value="STANDBY">آماده‌به‌کار پای رینگ</option>
                            <option value="REPAIR">خراب / نیاز به تعمیر</option>
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeMachineryRow(row.id)}
                          className="text-rose-500 hover:bg-rose-50 p-2 rounded-xl transition-colors"
                          title="حذف ردیف"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                      {resolvedContractType === 'COST_PLUS' && (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-emerald-200/60">
                          <div>
                            <label className="block text-[10px] font-black text-emerald-800 mb-1">هزینه اجاره/کارکرد روزانه (ریال)</label>
                            <input
                              type="number"
                              min={0}
                              placeholder="هزینه روزانه دستگاه (ریال)"
                              value={row.dailyRentalCost || ""}
                              onChange={(e) => {
                                const updated = [...formMachinery];
                                updated[idx].dailyRentalCost = parseFloat(toEnglishDigits(e.target.value)) || 0;
                                setFormMachinery(updated);
                              }}
                              className="w-full px-3 py-1.5 bg-white border border-emerald-200 rounded-xl text-xs font-black font-mono text-emerald-700"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-black text-stone-500 mb-1">جبهه کاری دستگاه</label>
                            <input
                              type="text"
                              placeholder="محل عملیات دستگاه"
                              value={row.location || ""}
                              onChange={(e) => {
                                const updated = [...formMachinery];
                                updated[idx].location = e.target.value;
                                setFormMachinery(updated);
                              }}
                              className="w-full px-3 py-1.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-black text-stone-500 mb-1">شماره فاکتور / سند مثبته اجاره</label>
                            <input
                              type="text"
                              placeholder="مثلاً EQ-1404-08"
                              value={row.voucherRef || ""}
                              onChange={(e) => {
                                const updated = [...formMachinery];
                                updated[idx].voucherRef = e.target.value;
                                setFormMachinery(updated);
                              }}
                              className="w-full px-3 py-1.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-mono font-bold"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                  )}
                </div>
              </div>

              {/* DYNAMIC FIELDSET 3: WORK ITEMS (STANDARDIZED FOR ALL 4 CONTRACT TYPES) */}
              <div className="space-y-4">
                <div className="flex justify-between items-center border-b border-[#ece5d8] pb-2">
                  <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                    {resolvedContractType === 'CBS' ? (
                      <><Layers size={16} className="text-amber-600" /> کارکرد احجام عملیاتی ساختار شکست (CBS / EPC)</>
                    ) : resolvedContractType === 'LUMP_SUM' ? (
                      <><Target size={16} className="text-indigo-600" /> پیشرفت مایلستون‌ها و گیت‌های تحویل قرارداد سرجمع (Lump-Sum)</>
                    ) : resolvedContractType === 'COST_PLUS' ? (
                      <><DollarSign size={16} className="text-emerald-600" /> کارکرد و هزینه‌کرد واقعی قرارداد مدیریت پیمان (Cost-Plus)</>
                    ) : (
                      <><CheckCircle size={16} className="text-stone-500" /> کارکرد احجام عملیاتی (فهرست بها / برآورد)</>
                    )}
                  </h4>
                  <button
                    type="button"
                    onClick={addWorkItemRow}
                    className="text-xs bg-[#faf8f4] text-stone-900 px-3 py-1.5 rounded-lg font-bold flex items-center gap-1 hover:bg-stone-100 border border-[#ece5d8] cursor-pointer"
                  >
                    <Plus size={14} />
                    {resolvedContractType === 'CBS'
                      ? "افزودن ردیف کارکرد CBS"
                      : resolvedContractType === 'LUMP_SUM'
                        ? "افزودن مایلستون / گیت سرجمع"
                        : resolvedContractType === 'COST_PLUS'
                          ? "افزودن سرفصل هزینه مدیریت پیمان"
                          : "افزودن ردیف کارکرد فهرست بها"}
                  </button>
                </div>

                {/* Live Cost-Plus Direct Cost Reconciliation Bar */}
                {resolvedContractType === 'COST_PLUS' && (() => {
                  const laborDirectSum = formLabor.reduce((s, r) => s + Number(r.dailyWageCost || 0), 0);
                  const machDirectSum = formMachinery.reduce((s, r) => s + Number(r.dailyRentalCost || 0), 0);
                  const matDirectSum = formMaterials.reduce((s, r) => s + Number(r.directCost || 0), 0);
                  const resourcesGrandTotal = laborDirectSum + machDirectSum + matDirectSum;
                  const workItemsCostTotal = formWorkItems.reduce((s, r) => s + Number(r.actualCost || 0), 0);
                  const diff = resourcesGrandTotal - workItemsCostTotal;

                  return (
                    <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-3.5 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-black text-emerald-900">
                        <span className="flex items-center gap-1.5">
                          <DollarSign size={15} className="text-emerald-600" /> تراز زنده هزینه‌های مستقیم امروز (مدیریت پیمان)
                        </span>
                        <span className="font-mono text-[11px] bg-white px-2.5 py-1 rounded-lg border border-emerald-200">
                          جمع منابع امروز: {resourcesGrandTotal.toLocaleString("fa-IR")} ریال | جمع سرفصل‌های هزینه: {workItemsCostTotal.toLocaleString("fa-IR")} ریال
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-bold">
                        <div className="bg-white/90 px-2.5 py-1.5 rounded-xl border border-emerald-100">
                          دستمزد نیروها: <span className="font-mono font-black text-stone-800">{laborDirectSum.toLocaleString("fa-IR")}</span>
                        </div>
                        <div className="bg-white/90 px-2.5 py-1.5 rounded-xl border border-emerald-100">
                          اجاره ماشین‌آلات: <span className="font-mono font-black text-stone-800">{machDirectSum.toLocaleString("fa-IR")}</span>
                        </div>
                        <div className="bg-white/90 px-2.5 py-1.5 rounded-xl border border-emerald-100">
                          خرید مستقیم مصالح: <span className="font-mono font-black text-stone-800">{matDirectSum.toLocaleString("fa-IR")}</span>
                        </div>
                        <div className={`px-2.5 py-1.5 rounded-xl border ${diff === 0 ? "bg-emerald-100/70 border-emerald-300 text-emerald-800" : "bg-amber-50 border-amber-200 text-amber-900"}`}>
                          اختلاف تطبیق: <span className="font-mono font-black">{Math.abs(diff).toLocaleString("fa-IR")} ریال</span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-3">
                  {formWorkItems.length === 0 ? (
                    <div className="bg-[#faf8f4] p-4 rounded-2xl border border-dashed border-[#ece5d8] text-center text-xs text-stone-400 font-bold">
                      هیچ ردیفی برای کارکرد عملیاتی امروز ثبت نشده است.
                    </div>
                  ) : (
                    formWorkItems.map((row, idx) => (
                    <div key={row.id} className="bg-[#faf8f4] p-4 rounded-2xl border border-[#ece5d8] relative space-y-3">
                      {resolvedContractType !== 'FEHREST_BAHA' ? (
                        <>
                          {/* Node / Milestone / Cost-Center Selection Row */}
                          <div className="flex flex-wrap md:flex-nowrap items-center gap-2 bg-amber-50/70 p-2.5 rounded-xl border border-amber-200/80">
                            <span className="text-xs font-black text-amber-900 shrink-0 flex items-center gap-1">
                              <Layers size={14} className="text-amber-600" />
                              {resolvedContractType === 'LUMP_SUM'
                                ? "انتخاب مایلستون / گیت سرجمع:"
                                : resolvedContractType === 'COST_PLUS'
                                  ? "انتخاب سرفصل هزینه مصوب:"
                                  : "انتخاب آیتم برگ (Leaf) ساختار شکست:"}
                            </span>
                            <select
                              value={row.cbsNodeId || ''}
                              onChange={(e) => {
                                const selectedId = e.target.value;
                                if (parentCbsNodeIds.has(String(selectedId))) return;
                                const node = cbsNodes.find(n => n.id === selectedId);
                                const updated = [...formWorkItems];
                                if (node) {
                                  updated[idx].cbsNodeId = node.id;
                                  updated[idx].itemCode = node.code;
                                  updated[idx].description = node.title;
                                  updated[idx].unit = node.unit || updated[idx].unit || (resolvedContractType === 'LUMP_SUM' ? '%' : 'واحد');
                                  if (node.milestoneCondition) updated[idx].milestoneCondition = node.milestoneCondition;
                                  if (node.costPlusFeePercent !== undefined) updated[idx].costPlusFeePercent = node.costPlusFeePercent;
                                  if (node.quantity > 0 && updated[idx].quantity > 0) {
                                    const nodePct = Number(((updated[idx].quantity / node.quantity) * 100).toFixed(2));
                                    updated[idx].nodeProgressPercent = nodePct;
                                    if (node.weightPercent > 0) {
                                      updated[idx].weightPercent = Number(((nodePct / 100) * node.weightPercent).toFixed(3));
                                    }
                                  } else if (updated[idx].nodeProgressPercent && node.weightPercent > 0) {
                                    updated[idx].weightPercent = Number(((Number(updated[idx].nodeProgressPercent) / 100) * node.weightPercent).toFixed(3));
                                  }
                                } else {
                                  updated[idx].cbsNodeId = '';
                                }
                                setFormWorkItems(updated);
                              }}
                              className="flex-1 px-3 py-1.5 bg-white border border-[#e5ded0] rounded-lg text-xs font-bold text-stone-800 outline-none focus:border-stone-500 shadow-sm"
                            >
                              <option value="">-- انتخاب از گره‌های اجرایی مصوب پیمان --</option>
                              {cbsNodes.map(node => {
                                const isParent = parentCbsNodeIds.has(String(node.id));
                                return (
                                  <option key={node.id} value={node.id} disabled={isParent}>
                                    {isParent ? "📁 [سرفصل والد - تجمیعی] " : ""}[{node.code}] {node.title} {node.unit ? `(واحد: ${node.unit})` : ''} | وزن: {node.weightPercent}% {node.budget ? `| بودجه: ${node.budget.toLocaleString('fa-IR')} ریال` : ''}
                                  </option>
                                );
                              })}
                            </select>

                            {/* Work Permit Selector */}
                            <select
                              value={row.permitNumber || ''}
                              onChange={(e) => {
                                const updated = [...formWorkItems];
                                updated[idx].permitNumber = e.target.value;
                                setFormWorkItems(updated);
                              }}
                              className="w-48 px-2.5 py-1.5 bg-white border border-[#e5ded0] rounded-lg text-[11px] font-bold text-indigo-800 outline-none"
                              title="ارتباط با مجوز کار (Permit to Work)"
                            >
                              <option value="">🔗 بدون مجوز کار (اختیاری)</option>
                              {projectPermits.map(p => {
                                const pStat = getPermitExecutionStatus(p);
                                return (
                                  <option key={p.id} value={p.number}>
                                    مجوز {p.number}{pStat.tag} - {p.operationTypeCustom || p.description || p.category}
                                  </option>
                                );
                              })}
                            </select>
                          </div>

                          {/* Item Details Row for CBS / Lump-Sum / Cost-Plus */}
                          <div className="flex flex-wrap lg:flex-nowrap items-end gap-2.5">
                            <div className="w-24">
                              <label className="block text-[9px] font-black text-stone-400 mb-1">کد سرفصل</label>
                              <input
                                type="text"
                                placeholder="کد..."
                                value={row.itemCode}
                                onChange={(e) => {
                                  const updated = [...formWorkItems];
                                  updated[idx].itemCode = e.target.value;
                                  setFormWorkItems(updated);
                                }}
                                className="w-full px-2.5 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black font-mono"
                              />
                            </div>
                            <div className="flex-1 min-w-[160px]">
                              <label className="block text-[9px] font-black text-stone-400 mb-1">شرح کارکرد / مایلستون / هزینه</label>
                              <input
                                type="text"
                                placeholder="شرح کارکرد / مایلستون / هزینه..."
                                value={row.description}
                                onChange={(e) => {
                                  const updated = [...formWorkItems];
                                  updated[idx].description = e.target.value;
                                  setFormWorkItems(updated);
                                }}
                                className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                              />
                            </div>
                            <div className="w-16">
                              <label className="block text-[9px] font-black text-stone-400 mb-1 text-center">واحد</label>
                              <input
                                type="text"
                                placeholder="واحد"
                                value={row.unit}
                                onChange={(e) => {
                                  const updated = [...formWorkItems];
                                  updated[idx].unit = e.target.value;
                                  setFormWorkItems(updated);
                                }}
                                className="w-full px-2 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold text-center"
                              />
                            </div>
                            <div className="w-24">
                              <label className="block text-[9px] font-black text-stone-400 mb-1 text-center">
                                {resolvedContractType === 'LUMP_SUM' ? "مقدار / کارکرد" : "مقدار روز"}
                              </label>
                              <input
                                type="number"
                                step="any"
                                min={0}
                                placeholder="مقدار"
                                value={row.quantity || ""}
                                onChange={(e) => {
                                  const newQty = parseFloat(toEnglishDigits(e.target.value)) || 0;
                                  const updated = [...formWorkItems];
                                  updated[idx].quantity = newQty;
                                  if (row.cbsNodeId) {
                                    const node = cbsNodes.find(n => n.id === row.cbsNodeId);
                                    if (node && node.quantity > 0) {
                                      const nodePct = Number(((newQty / node.quantity) * 100).toFixed(2));
                                      updated[idx].nodeProgressPercent = nodePct;
                                      if (node.weightPercent > 0) {
                                        updated[idx].weightPercent = Number(((nodePct / 100) * node.weightPercent).toFixed(3));
                                      }
                                    }
                                  }
                                  setFormWorkItems(updated);
                                }}
                                className="w-full px-2.5 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center"
                              />
                            </div>
                            <div className="w-28 relative">
                              <label className="block text-[9px] font-black text-indigo-700 mb-1 text-center">پیشرفت گره (%)</label>
                              <input
                                type="number"
                                step="any"
                                min={0}
                                max={100}
                                placeholder="۰ تا ۱۰۰"
                                value={row.nodeProgressPercent !== undefined && row.nodeProgressPercent !== null && row.nodeProgressPercent !== 0 ? row.nodeProgressPercent : ""}
                                onChange={(e) => {
                                  const newNodePct = parseFloat(toEnglishDigits(e.target.value)) || 0;
                                  const updated = [...formWorkItems];
                                  updated[idx].nodeProgressPercent = newNodePct;
                                  if (row.cbsNodeId) {
                                    const node = cbsNodes.find(n => n.id === row.cbsNodeId);
                                    if (node) {
                                      if (node.weightPercent > 0) {
                                        updated[idx].weightPercent = Number(((newNodePct / 100) * node.weightPercent).toFixed(3));
                                      }
                                      if (node.quantity > 0) {
                                        updated[idx].quantity = Number(((newNodePct / 100) * node.quantity).toFixed(2));
                                      }
                                    }
                                  }
                                  setFormWorkItems(updated);
                                }}
                                className="w-full pl-5 pr-2 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-black text-center text-indigo-700"
                              />
                              <span className="absolute left-2 bottom-2.5 text-[10px] font-black text-indigo-500 pointer-events-none">%</span>
                            </div>
                            <div className="w-28 relative">
                              <label className="block text-[9px] font-black text-amber-700 mb-1 text-center">سهم وزنی پروژه (%)</label>
                              <input
                                type="number"
                                step="any"
                                min={0}
                                max={100}
                                placeholder="وزنی"
                                value={row.weightPercent !== undefined && row.weightPercent !== null && row.weightPercent !== 0 ? row.weightPercent : ""}
                                onChange={(e) => {
                                  const newWeight = parseFloat(toEnglishDigits(e.target.value)) || 0;
                                  const updated = [...formWorkItems];
                                  updated[idx].weightPercent = newWeight;
                                  if (row.cbsNodeId) {
                                    const node = cbsNodes.find(n => n.id === row.cbsNodeId);
                                    if (node && node.weightPercent > 0) {
                                      const nodePct = Number(((newWeight / node.weightPercent) * 100).toFixed(2));
                                      updated[idx].nodeProgressPercent = nodePct;
                                      if (node.quantity > 0) {
                                        updated[idx].quantity = Number(((nodePct / 100) * node.quantity).toFixed(2));
                                      }
                                    }
                                  }
                                  setFormWorkItems(updated);
                                }}
                                className="w-full pl-5 pr-2 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center text-amber-700"
                              />
                              <span className="absolute left-2 bottom-2.5 text-[10px] font-black text-amber-600 pointer-events-none">%</span>
                            </div>
                            <div className="w-32">
                              <label className="block text-[9px] font-black text-stone-400 mb-1">موقعیت / زون</label>
                              <input
                                type="text"
                                placeholder="سازه/طبقه"
                                value={row.location}
                                onChange={(e) => {
                                  const updated = [...formWorkItems];
                                  updated[idx].location = e.target.value;
                                  setFormWorkItems(updated);
                                }}
                                className="w-full px-2.5 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => removeWorkItemRow(row.id)}
                              className="text-rose-500 hover:bg-rose-50 p-2 rounded-xl transition-colors shrink-0"
                              title="حذف ردیف"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>

                          {/* Extra Contract-Specific Fields for LUMP_SUM and COST_PLUS */}
                          {resolvedContractType === 'LUMP_SUM' && (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-stone-200/60">
                              <div>
                                <label className="block text-[10px] font-black text-stone-500 mb-1">وضعیت تحقق گیت پرداخت (Milestone Gate)</label>
                                <select
                                  value={row.milestoneStatus || 'IN_PROGRESS'}
                                  onChange={(e) => {
                                    const updated = [...formWorkItems];
                                    updated[idx].milestoneStatus = e.target.value as any;
                                    setFormWorkItems(updated);
                                  }}
                                  className="w-full px-3 py-1.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                                >
                                  <option value="IN_PROGRESS">در حال پیشرفت (قفل انتقال پرداخت)</option>
                                  <option value="ACHIEVED">تکمیل فیزیکی در کارگاه (مجاز به انتقال)</option>
                                  <option value="VERIFIED">تایید گیت و آماده آزادسازی پرداخت (Verified)</option>
                                </select>
                              </div>
                              <div className="md:col-span-2">
                                <label className="block text-[10px] font-black text-stone-500 mb-1">شرط تحقق مایلستون / مستند تحویل مرحله‌ای</label>
                                <input
                                  type="text"
                                  placeholder="مثلاً تایید آزمایش مقاومت بتن و تکمیل قالب‌بندی سقف..."
                                  value={row.milestoneCondition || ''}
                                  onChange={(e) => {
                                    const updated = [...formWorkItems];
                                    updated[idx].milestoneCondition = e.target.value;
                                    setFormWorkItems(updated);
                                  }}
                                  className="w-full px-3 py-1.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                                />
                              </div>
                            </div>
                          )}

                          {resolvedContractType === 'COST_PLUS' && (
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2 border-t border-stone-200/60">
                              <div>
                                <label className="block text-[10px] font-black text-stone-500 mb-1">طبقه‌بندی هزینه پیمان</label>
                                <select
                                  value={row.costCategory || 'LABOR_SUBCONTRACTOR'}
                                  onChange={(e) => {
                                    const updated = [...formWorkItems];
                                    updated[idx].costCategory = e.target.value as any;
                                    setFormWorkItems(updated);
                                  }}
                                  className="w-full px-3 py-1.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                                >
                                  <option value="LABOR_SUBCONTRACTOR">دستمزد و پیمانکار جزء</option>
                                  <option value="MATERIAL">خرید مصالح و متریال</option>
                                  <option value="MACHINERY">اجاره ماشین‌آلات و تجهیزات</option>
                                  <option value="OVERHEAD_PETTY_CASH">سربار و تنخواه کارگاهی</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] font-black text-stone-500 mb-1">هزینه واقعی روزانه (ریال)</label>
                                <input
                                  type="number"
                                  min={0}
                                  placeholder="مبلغ فاکتور / هزینه..."
                                  value={row.actualCost || ''}
                                  onChange={(e) => {
                                    const newCost = parseFloat(toEnglishDigits(e.target.value)) || 0;
                                    const updated = [...formWorkItems];
                                    updated[idx].actualCost = newCost;
                                    if (row.cbsNodeId) {
                                      const node = cbsNodes.find(n => n.id === row.cbsNodeId);
                                      if (node && node.budget > 0) {
                                        const nodePct = Number(((newCost / node.budget) * 100).toFixed(2));
                                        updated[idx].nodeProgressPercent = nodePct;
                                        if (node.weightPercent > 0) {
                                          updated[idx].weightPercent = Number(((nodePct / 100) * node.weightPercent).toFixed(3));
                                        }
                                      }
                                    }
                                    setFormWorkItems(updated);
                                  }}
                                  className="w-full px-3 py-1.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-black font-mono text-emerald-700"
                                />
                              </div>
                              <div>
                                {(() => {
                                  const matchedFeeNode = row.cbsNodeId
                                    ? cbsNodes.find((n) => String(n.id) === String(row.cbsNodeId))
                                    : undefined;
                                  const resolvedNodeFee = resolveCostPlusNodeFeeInfo(
                                    matchedFeeNode || { costCategory: row.costCategory },
                                    currentProject,
                                    undefined,
                                    Number(row.actualCost || 0)
                                  );
                                  const effectiveFeeVal = resolvedNodeFee.isFeeExempt
                                    ? 0
                                    : row.costPlusFeePercent !== undefined
                                      ? row.costPlusFeePercent
                                      : resolvedNodeFee.feePercent;
                                  return (
                                    <>
                                      <label className="block text-[10px] font-black text-stone-500 mb-1">
                                        ضریب کارمزد مدیریت پیمان (%)
                                        {resolvedNodeFee.isFeeExempt && (
                                          <span className="mr-1.5 text-[9px] text-teal-700 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded">
                                            معاف از حق‌الزحمه (۰٪)
                                          </span>
                                        )}
                                      </label>
                                      <input
                                        type="number"
                                        step="0.5"
                                        min={0}
                                        disabled={resolvedNodeFee.isFeeExempt}
                                        value={effectiveFeeVal}
                                        onChange={(e) => {
                                          const updated = [...formWorkItems];
                                          updated[idx].costPlusFeePercent = parseFloat(toEnglishDigits(e.target.value)) || 0;
                                          setFormWorkItems(updated);
                                        }}
                                        className={`w-full px-3 py-1.5 border border-[#e5ded0] rounded-xl text-xs font-black text-center ${
                                          resolvedNodeFee.isFeeExempt ? "bg-teal-50/50 text-teal-800 cursor-not-allowed" : "bg-white"
                                        }`}
                                      />
                                    </>
                                  );
                                })()}
                              </div>
                              <div>
                                <label className="block text-[10px] font-black text-stone-500 mb-1">شماره فاکتور / سند مثبته مالی</label>
                                <input
                                  type="text"
                                  placeholder="مثلاً INV-1404-208"
                                  value={row.invoiceRef || ''}
                                  onChange={(e) => {
                                    const updated = [...formWorkItems];
                                    updated[idx].invoiceRef = e.target.value;
                                    setFormWorkItems(updated);
                                  }}
                                  className="w-full px-3 py-1.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold font-mono"
                                />
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          {/* Item Details Row for Price List (FEHREST_BAHA) */}
                          <div className="flex flex-wrap md:flex-nowrap items-center gap-3">
                            <div className="w-36 shrink-0">
                              <select
                                value={row.priceListId || 'all'}
                                onChange={(e) => {
                                  const updated = [...formWorkItems];
                                  updated[idx].priceListId = e.target.value;
                                  setFormWorkItems(updated);
                                  if (row.itemCode) {
                                    handleWorkItemSearch(row.id, idx, row.itemCode, e.target.value);
                                  }
                                }}
                                className="w-full px-2 py-2 bg-white border border-[#e5ded0] rounded-xl text-[10px] font-black outline-none focus:border-stone-500 text-right cursor-pointer shadow-sm"
                              >
                                <option value="all">🔍 تمامی فهارس</option>
                                {currentProject?.priceLists?.map((pl: any) => (
                                  <option key={pl.id} value={pl.id}>
                                    {pl.title}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="w-44 relative">
                              <div className="relative group/input">
                                <input
                                  type="text"
                                  placeholder="کد آیتم فهرست بها..."
                                  value={row.itemCode}
                                  onChange={(e) => handleWorkItemSearch(row.id, idx, e.target.value)}
                                  onFocus={() => {
                                    if (row.itemCode.trim().length >= 1) {
                                      handleWorkItemSearch(row.id, idx, row.itemCode);
                                    }
                                  }}
                                  className="w-full pl-8 pr-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black font-mono focus:border-stone-500 focus:ring-2 focus:ring-stone-100"
                                />
                                <Search size={14} className="absolute left-2.5 top-3 text-stone-400 pointer-events-none" />
                                
                                {workItemSearchStates[row.id]?.isSearching && (
                                  <div className="absolute top-full right-0 w-[min(90vw,480px)] mt-2 bg-white border border-[#e5ded0] rounded-2xl shadow-2xl z-[150] overflow-hidden">
                                    <div className="p-2 bg-[#faf8f4] text-[9px] font-black text-stone-400 uppercase pr-4 border-b border-[#ece5d8] flex justify-between items-center">
                                      <span>آیتم‌های برآورد و فهرست بها ({workItemSearchStates[row.id].results.length} مورد)</span>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setWorkItemSearchStates(prev => ({
                                            ...prev,
                                            [row.id]: { isSearching: false, results: [] }
                                          }));
                                        }}
                                        className="text-[9px] text-rose-500 hover:underline font-bold"
                                      >
                                        بستن لیست
                                      </button>
                                    </div>
                                    <div className="max-h-52 overflow-y-auto custom-scrollbar">
                                      {workItemSearchStates[row.id].results.length > 0 ? (
                                        workItemSearchStates[row.id].results.map((est) => (
                                          <div
                                            key={est.id}
                                            onClick={() => selectWorkItemEstimate(row.id, idx, est)}
                                            className="p-3 hover:bg-[#faf8f4] cursor-pointer border-b last:border-0 flex items-start gap-3 transition-colors text-right"
                                          >
                                            <span className="shrink-0 bg-[#faf8f4] text-stone-900 px-2 py-1 rounded-lg font-black text-[9px] border border-stone-100 text-center min-w-[70px]">
                                              {est.code}
                                            </span>
                                            <div className="flex-1">
                                              <span className="text-[11px] font-bold text-stone-700 block leading-relaxed">{est.description}</span>
                                              <span className="text-[9px] text-stone-400 mt-0.5 block">واحد: {est.unit} | برآورد: {est.quantity.toLocaleString("fa-IR")}</span>
                                            </div>
                                          </div>
                                        ))
                                      ) : (
                                        <div className="p-4 text-center text-xs text-stone-400 font-bold">موردی منطبق یافت نشد</div>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="flex-1 min-w-[160px]">
                              <input
                                type="text"
                                placeholder="شرح و تفصیل کار صورت گرفته"
                                value={row.description}
                                onChange={(e) => {
                                  const updated = [...formWorkItems];
                                  updated[idx].description = e.target.value;
                                  setFormWorkItems(updated);
                                }}
                                className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                              />
                            </div>
                            <div className="w-20">
                              <input
                                type="text"
                                placeholder="واحد"
                                value={row.unit}
                                onChange={(e) => {
                                  const updated = [...formWorkItems];
                                  updated[idx].unit = e.target.value;
                                  setFormWorkItems(updated);
                                }}
                                className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold text-center"
                              />
                            </div>
                            <div className="w-24">
                              <input
                                type="number"
                                step="any"
                                min={0}
                                placeholder="مقدار/حجم"
                                value={row.quantity || ""}
                                onChange={(e) => {
                                  const newQty = parseFloat(toEnglishDigits(e.target.value)) || 0;
                                  const updated = [...formWorkItems];
                                  updated[idx].quantity = newQty;
                                  setFormWorkItems(updated);
                                }}
                                className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center"
                              />
                            </div>
                            <div className="w-32">
                              <input
                                type="text"
                                placeholder="موقعیت (سازه/طبقه)"
                                value={row.location}
                                onChange={(e) => {
                                  const updated = [...formWorkItems];
                                  updated[idx].location = e.target.value;
                                  setFormWorkItems(updated);
                                }}
                                className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                              />
                            </div>
                            <div className="w-36">
                              <select
                                value={row.permitNumber || ''}
                                onChange={(e) => {
                                  const pickedNum = e.target.value;
                                  const matchedP = projectPermits.find((p) => p.number === pickedNum);
                                  const updated = [...formWorkItems];
                                  updated[idx].permitNumber = pickedNum;
                                  if (matchedP) {
                                    if (!updated[idx].location && matchedP.location) {
                                      updated[idx].location = matchedP.location;
                                    }
                                    if (!updated[idx].itemCode && matchedP.estimateItemCode) {
                                      updated[idx].itemCode = matchedP.estimateItemCode;
                                    }
                                  }
                                  setFormWorkItems(updated);
                                }}
                                className="w-full px-2 py-2 bg-white border border-[#e5ded0] rounded-xl text-[10px] font-bold text-indigo-800 outline-none"
                                title="ارتباط با مجوز کار (Permit to Work)"
                              >
                                <option value="">🔗 مجوز کار (اختیاری)</option>
                                {projectPermits.map(p => {
                                  const pStat = getPermitExecutionStatus(p);
                                  return (
                                    <option key={p.id} value={p.number}>
                                      {p.number}{pStat.tag} ({p.operationTypeCustom || p.description || p.category})
                                    </option>
                                  );
                                })}
                              </select>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeWorkItemRow(row.id)}
                              className="text-rose-500 hover:bg-rose-50 p-2 rounded-xl transition-colors shrink-0"
                              title="حذف ردیف"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </>
                      )}

                      {/* Inline Unissued / SWO / Suspended / Expired / Not-Started Work Permit Governance Warning */}
                      {row.permitNumber && (() => {
                        const matchedPermit = projectPermits.find((p) => p.number === row.permitNumber);
                        if (!matchedPermit) return null;
                        const pStat = getPermitExecutionStatus(matchedPermit);
                        const isExpired = pStat.validity === "EXPIRED";
                        const isClosed = pStat.validity === "CLOSED";
                        const isNotStarted = pStat.validity === "NOT_STARTED";
                        const isBlocking = !pStat.isIssued || pStat.isSwo || isExpired || isClosed || isNotStarted;
                        if (!isBlocking) return null;
                        const statusLabel = !pStat.isIssued
                          ? "صادر نشده (در انتظار تایید نهایی مشاور)"
                          : pStat.isSwo
                            ? "متوقف‌شده (SWO / Hold)"
                            : isExpired
                              ? "منقضی‌شده"
                              : isNotStarted
                                ? "در انتظار شروع تاریخ اعتبار"
                                : "اختتام‌یافته (بسته‌شده)";
                        return (
                          <div className="p-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-2 bg-rose-50 border-rose-300 text-rose-900">
                            <ShieldAlert size={15} className="text-rose-600 shrink-0" />
                            <span>
                              هشدار حاکمیتی مجوز کار ({matchedPermit.number}): این مجوز در وضعیت «{statusLabel}» قرار دارد
                              {matchedPermit.suspensionReason ? ` — علت: ${matchedPermit.suspensionReason}` : ""}.
                              {" "}ذخیره گزارش روزانه با این مجوز مسدود است.
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  ))
                  )}
                </div>
              </div>

              {/* DYNAMIC FIELDSET 4: MATERIALS (SUPPORTS MIV, MRS, AND FREE ENTRY) */}
              <div className="space-y-4">
                <div className="flex justify-between items-center border-b border-[#ece5d8] pb-2">
                  <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                    <Layers size={16} className="text-stone-500" /> دریافت و مصرف مصالح ساختمانی پای کار (مرتبط با MRS / MIV)
                  </h4>
                  <button
                    type="button"
                    onClick={addMaterialRow}
                    className="text-xs bg-stone-50 text-amber-600 px-3 py-1.5 rounded-lg font-bold flex items-center gap-1 hover:bg-stone-100 cursor-pointer"
                  >
                    <Plus size={14} /> افزودن ردیف مصالح
                  </button>
                </div>

                <div className="space-y-3">
                  {formMaterials.length === 0 ? (
                    <div className="bg-[#faf8f4] p-4 rounded-2xl border border-dashed border-[#ece5d8] text-center text-xs text-stone-400 font-bold">
                      هیچ ردیفی برای دریافت و مصرف مصالح پای کار ثبت نشده است. برای ثبت، روی دکمه «افزودن ردیف مصالح» کلیک کنید.
                    </div>
                  ) : (
                    formMaterials.map((row, idx) => {
                      const selectedSummary = getMivValidationSummary(row.materialName, row.unit);
                      const isOverLimit = Boolean(selectedSummary && row.consumedQty > selectedSummary.remainingQty);
                      const isMissingMiv = Boolean(
                        row.consumedQty > 0 &&
                        row.materialName?.trim() &&
                        !selectedSummary &&
                        !(resolvedContractType === "COST_PLUS" && Number(row.directCost || 0) > 0 && Boolean((row.invoiceRef || "").trim()))
                      );
                      const currentRowSku = row.materialName?.trim()
                        ? makeMaterialSkuKey(row.materialName, row.unit || selectedSummary?.unit || "واحد")
                        : "";
                      const selectedDropdownValue =
                        mivConsumptionSummary.some((m) => m.key === currentRowSku)
                          ? currentRowSku
                          : approvedMrsMaterials.some((m) => m.key === currentRowSku)
                            ? currentRowSku
                            : "";

                      return (
                        <div key={row.id} className="bg-[#faf8f4] p-4 rounded-2xl border border-[#ece5d8] space-y-3">
                          <div className="flex flex-wrap md:flex-nowrap items-center gap-3">
                            <div className="w-56">
                              <label className="block text-[10px] text-stone-500 font-black mb-1">انتخاب سریع از انبار (MIV / MRS)</label>
                              <select
                                value={selectedDropdownValue}
                                onChange={(e) => {
                                  const selectedSku = e.target.value;
                                  if (!selectedSku) return;
                                  const foundMiv = mivConsumptionSummary.find((m) => m.key === selectedSku);
                                  const foundMrs = approvedMrsMaterials.find((m) => m.key === selectedSku);
                                  const updated = [...formMaterials];
                                  if (foundMiv) {
                                    updated[idx].materialName = foundMiv.materialName;
                                    updated[idx].unit = foundMiv.unit;
                                  } else if (foundMrs) {
                                    updated[idx].materialName = foundMrs.materialName;
                                    updated[idx].unit = foundMrs.unit;
                                  }
                                  setFormMaterials(updated);
                                }}
                                className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold focus:border-stone-500 outline-none"
                              >
                                <option value="">-- انتخاب حواله MIV مجاز --</option>
                                {mivConsumptionSummary.map((m) => (
                                  <option key={`miv-${m.key}`} value={m.key}>
                                    [MIV مجاز] {m.materialName} ({m.unit}) - مانده: {m.remainingQty.toLocaleString("fa-IR")}
                                  </option>
                                ))}
                                {approvedMrsMaterials
                                  .filter((mrs) => !mivConsumptionSummary.some((miv) => miv.key === mrs.key))
                                  .map((mrs) => (
                                    <option key={`mrs-${mrs.key}`} value={mrs.key}>
                                      [MRS بدون MIV] {mrs.materialName} ({mrs.unit}) - ورودی: {mrs.inboundQty.toLocaleString("fa-IR")}
                                    </option>
                                  ))}
                              </select>
                            </div>
                            <div className="flex-1 min-w-[160px]">
                              <label className="block text-[10px] text-stone-500 font-black mb-1">نام و مشخصات مصالح</label>
                              <input
                                type="text"
                                required
                                placeholder="نام مصالح (مثلاً سیمان تیپ ۲، میلگرد ۱۶...)"
                                value={row.materialName}
                                onChange={(e) => {
                                  const updated = [...formMaterials];
                                  updated[idx].materialName = e.target.value;
                                  setFormMaterials(updated);
                                }}
                                className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                              />
                            </div>
                            <div className="w-24">
                              <label className="block text-[10px] text-stone-500 font-black mb-1 text-center">ورود امروز</label>
                              <input
                                type="number"
                                required
                                min={0}
                                step="any"
                                placeholder="وارده"
                                value={row.receivedQty}
                                onChange={(e) => {
                                  const updated = [...formMaterials];
                                  updated[idx].receivedQty = Math.max(0, parseFloat(toEnglishDigits(e.target.value)) || 0);
                                  setFormMaterials(updated);
                                }}
                                className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold text-center"
                              />
                            </div>
                            <div className="w-24">
                              <label className="block text-[10px] text-stone-500 font-black mb-1 text-center">مصرف امروز</label>
                              <input
                                type="number"
                                required
                                min={0}
                                step="any"
                                placeholder="مصرفی"
                                value={row.consumedQty}
                                onChange={(e) => {
                                  const updated = [...formMaterials];
                                  updated[idx].consumedQty = Math.max(0, parseFloat(toEnglishDigits(e.target.value)) || 0);
                                  setFormMaterials(updated);
                                }}
                                className={`w-full px-3 py-2 bg-white border rounded-xl text-xs font-bold text-center ${
                                  isOverLimit || isMissingMiv ? 'border-rose-400 text-rose-700' : 'border-[#e5ded0]'
                                }`}
                              />
                            </div>
                            <div className="w-24">
                              <label className="block text-[10px] text-stone-500 font-black mb-1 text-center">واحد</label>
                              <input
                                type="text"
                                required
                                placeholder="تن / کیسه / m3"
                                value={row.unit}
                                onChange={(e) => {
                                  const updated = [...formMaterials];
                                  updated[idx].unit = e.target.value;
                                  setFormMaterials(updated);
                                }}
                                className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold text-center text-stone-700"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => removeMaterialRow(row.id)}
                              className="text-rose-500 hover:bg-rose-50 p-2 rounded-xl transition-colors mt-4 md:mt-0"
                              title="حذف ردیف"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>

                          {resolvedContractType === 'COST_PLUS' && (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-emerald-200/60">
                              <div>
                                <label className="block text-[10px] font-black text-emerald-800 mb-1">هزینه مستقیم خرید مصالح (ریال)</label>
                                <input
                                  type="number"
                                  min={0}
                                  placeholder="مبلغ فاکتور مصالح (ریال)"
                                  value={row.directCost || ""}
                                  onChange={(e) => {
                                    const updated = [...formMaterials];
                                    updated[idx].directCost = Math.max(0, parseFloat(toEnglishDigits(e.target.value)) || 0);
                                    setFormMaterials(updated);
                                  }}
                                  className="w-full px-3 py-1.5 bg-white border border-emerald-200 rounded-xl text-xs font-black font-mono text-emerald-700"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-black text-stone-500 mb-1">شماره فاکتور خرید</label>
                                <input
                                  type="text"
                                  placeholder="مثلاً MAT-1404-55"
                                  value={row.invoiceRef || ""}
                                  onChange={(e) => {
                                    const updated = [...formMaterials];
                                    updated[idx].invoiceRef = e.target.value;
                                    setFormMaterials(updated);
                                  }}
                                  className="w-full px-3 py-1.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-mono font-bold"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-black text-stone-500 mb-1">محل مصرف در کارگاه</label>
                                <input
                                  type="text"
                                  placeholder="سازه / جبهه مصرف"
                                  value={row.location || ""}
                                  onChange={(e) => {
                                    const updated = [...formMaterials];
                                    updated[idx].location = e.target.value;
                                    setFormMaterials(updated);
                                  }}
                                  className="w-full px-3 py-1.5 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                                />
                              </div>
                            </div>
                          )}

                          {/* Real-time MIV balance & hard-stop validation display */}
                          {row.materialName && selectedSummary && (
                            <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${isOverLimit ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-stone-50/70 text-indigo-800'}`}>
                              <Layers size={14} className="shrink-0 text-stone-500" />
                              <div className="flex-1 flex flex-wrap gap-x-4 gap-y-1">
                                <span>سهمیه خالص (MIV{selectedSummary.returnedQty > 0 ? " - MRV" : ""}): <strong className="font-mono">{selectedSummary.netIssuedQuota.toLocaleString("fa-IR")}</strong> {selectedSummary.unit}</span>
                                {selectedSummary.returnedQty > 0 && (
                                  <span className="text-indigo-700">برگشتی MRV: <strong className="font-mono">{selectedSummary.returnedQty.toLocaleString("fa-IR")}</strong></span>
                                )}
                                <span>مصرف سایر گزارش‌ها: <strong className="font-mono">{selectedSummary.consumedQty.toLocaleString("fa-IR")}</strong> {selectedSummary.unit}</span>
                                <span>سقف مجاز این گزارش: <strong className="font-mono">{selectedSummary.remainingQty.toLocaleString("fa-IR")}</strong> {selectedSummary.unit}</span>
                              </div>
                              {isOverLimit && (
                                <span className="text-rose-600 font-black flex items-center gap-1 shrink-0">
                                  <AlertTriangle size={14} />
                                  قفل ثبت: مقدار مصرف بیش از سهمیه باقیمانده MIV است!
                                </span>
                              )}
                            </div>
                          )}
                          {isMissingMiv && (
                            <div className="p-3 rounded-xl text-xs font-black bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-2">
                              <AlertTriangle size={14} className="shrink-0" />
                              <span>قفل حواله خروج: برای ثبت مصرف این کالا در گزارش روزانه، ابتدا باید حواله خروج مصالح (MIV) تاییدشده صادر شود.</span>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* DYNAMIC FIELDSET 5: PROBLEMS & OBSTACLES */}
              <div className="space-y-4">
                <div className="flex justify-between items-center border-b border-[#ece5d8] pb-2">
                  <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                    <AlertTriangle size={16} className="text-rose-500" /> موانع، مشکلات اجرایی و حوادث کارگاه
                  </h4>
                  <button
                    type="button"
                    onClick={addProblemRow}
                    className="text-xs bg-rose-50 text-rose-600 px-3 py-1.5 rounded-lg font-bold flex items-center gap-1 hover:bg-rose-100"
                  >
                    <Plus size={14} /> افزودن رویداد/مشکل جدید
                  </button>
                </div>

                <div className="space-y-2">
                  {formProblems.map((row, idx) => (
                    <div key={row.id} className="flex flex-wrap md:flex-nowrap items-center gap-2.5 bg-[#faf8f4] p-3 rounded-2xl border border-[#ece5d8]">
                      <div className="flex-1 min-w-[180px]">
                        <input
                          type="text"
                          required
                          placeholder="شرح کامل حادثه یا مشکل، مثلاً کمبود متریال جوشکاری"
                          value={row.description}
                          onChange={(e) => {
                            const updated = [...formProblems];
                            updated[idx].description = e.target.value;
                            setFormProblems(updated);
                          }}
                          className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                        />
                      </div>
                      <div className="w-40">
                        <select
                          value={row.category}
                          onChange={(e) => {
                            const updated = [...formProblems];
                            updated[idx].category = e.target.value as any;
                            setFormProblems(updated);
                          }}
                          className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                        >
                          <option value="TECHNICAL">فنی (Technical)</option>
                          <option value="MATERIAL">تامین مصالح</option>
                          <option value="MACHINERY">خرابی ماشین‌آلات</option>
                          <option value="WEATHER">وضعیت جوی</option>
                          <option value="ADMINISTRATIVE">اداری و مجوزها</option>
                          <option value="HSE">ایمنی و بهداشت کار (HSE)</option>
                          <option value="EMPLOYER_DELAY">تاخیر ناشی از کارفرما</option>
                        </select>
                      </div>
                      <div className="w-28">
                        <select
                          value={row.impact}
                          onChange={(e) => {
                            const updated = [...formProblems];
                            updated[idx].impact = e.target.value as any;
                            setFormProblems(updated);
                          }}
                          className="w-full px-3 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-bold"
                        >
                          <option value="LOW">کم (Low)</option>
                          <option value="MEDIUM">متوسط</option>
                          <option value="HIGH">زیاد (High)</option>
                        </select>
                      </div>
                      <div className="w-24">
                        <input
                          type="number"
                          min={0}
                          max={24}
                          step="0.5"
                          placeholder="توقف (س)"
                          title="ساعات توقف تحمیلی ناشی از این مانع (مبنای لایحه تاخیرات)"
                          value={row.stoppageHours ?? ""}
                          onChange={(e) => {
                            const updated = [...formProblems];
                            updated[idx].stoppageHours = parseFloat(toEnglishDigits(e.target.value)) || 0;
                            setFormProblems(updated);
                          }}
                          className="w-full px-2.5 py-2 bg-white border border-[#e5ded0] rounded-xl text-xs font-black text-center text-rose-600"
                        />
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="checkbox"
                          checked={row.resolved}
                          onChange={(e) => {
                            const updated = [...formProblems];
                            updated[idx].resolved = e.target.checked;
                            setFormProblems(updated);
                          }}
                          className="w-4 h-4 text-stone-900 rounded"
                        />
                        <span className="text-xs text-stone-500 font-bold">برطرف شد</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeProblemRow(row.id)}
                        className="text-rose-500 hover:bg-rose-50 p-2 rounded-xl"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* DYNAMIC FIELDSET 6: SITE PHOTO DOCUMENTATION */}
              <div className="space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-2 border-b border-[#ece5d8] pb-2">
                  <div>
                    <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                      <Camera size={16} className="text-indigo-600" /> گزارش تصویری و مستندات مصور کارگاه (حداکثر ۸ تصویر)
                    </h4>
                    <p className="text-[10px] text-stone-400 font-bold mt-0.5">
                      تصاویر به‌صورت خودکار فشرده‌سازی می‌شوند و در پیش‌نمایش و چاپ رسمی گزارش روزانه درج می‌گردند
                    </p>
                  </div>
                  <label className="text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-3.5 py-1.5 rounded-xl font-black flex items-center gap-1.5 cursor-pointer transition-colors">
                    <ImageIcon size={14} /> افزودن تصویر کارگاه
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        void handlePhotoUpload(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>

                {formPhotos.length === 0 ? (
                  <div className="bg-[#faf8f4] p-4 rounded-2xl border border-dashed border-[#ece5d8] text-center text-xs text-stone-400 font-bold">
                    هنوز تصویر مستندی برای این روز پیوست نشده است. می‌توانید تصاویر پیشرفت عملیات، کنترل کیفیت، ایمنی یا موانع را اضافه کنید.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {formPhotos.map((ph, idx) => (
                      <div key={ph.id} className="bg-[#faf8f4] p-3 rounded-2xl border border-[#ece5d8] flex gap-3 items-start">
                        <div className="w-24 h-24 rounded-xl overflow-hidden bg-stone-200 shrink-0 border border-[#e5ded0]">
                          <img src={ph.dataUrl} alt={ph.caption || "تصویر کارگاه"} className="w-full h-full object-cover" />
                        </div>
                        <div className="flex-1 space-y-2 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <select
                              value={ph.category}
                              onChange={(e) => {
                                const updated = [...formPhotos];
                                updated[idx].category = e.target.value as any;
                                setFormPhotos(updated);
                              }}
                              className="px-2.5 py-1 bg-white border border-[#e5ded0] rounded-lg text-[10px] font-black text-indigo-800"
                            >
                              <option value="PROGRESS">پیشرفت عملیات</option>
                              <option value="QUALITY">کنترل کیفیت (QC)</option>
                              <option value="HSE">ایمنی و بهداشت (HSE)</option>
                              <option value="OBSTACLE">موانع و معارضین</option>
                              <option value="MATERIAL">مصالح و انبار</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => removePhotoItem(ph.id)}
                              className="text-rose-500 hover:bg-rose-50 p-1 rounded-lg transition-colors"
                              title="حذف تصویر"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                          <input
                            type="text"
                            placeholder="عنوان / شرح تصویر..."
                            value={ph.caption}
                            onChange={(e) => {
                              const updated = [...formPhotos];
                              updated[idx].caption = e.target.value;
                              setFormPhotos(updated);
                            }}
                            className="w-full px-2.5 py-1.5 bg-white border border-[#e5ded0] rounded-lg text-xs font-bold"
                          />
                          <input
                            type="text"
                            placeholder="موقعیت / جبهه کاری (اختیاری)"
                            value={ph.location || ""}
                            onChange={(e) => {
                              const updated = [...formPhotos];
                              updated[idx].location = e.target.value;
                              setFormPhotos(updated);
                            }}
                            className="w-full px-2.5 py-1 bg-white border border-[#e5ded0] rounded-lg text-[11px] font-bold text-stone-600"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Bottom save actions */}
              <div className="flex items-center gap-4 border-t border-[#ece5d8] pt-6">
                <button
                  type="submit"
                  className="flex-1 py-3 bg-[#ffc745] text-stone-950 font-black rounded-2xl shadow-md shadow-stone-500/20 flex items-center justify-center gap-2 hover:bg-[#f5be38] transition-colors"
                >
                  <Save size={18} /> ذخیره به عنوان پیش‌نویس (بدون ارسال خودکار)
                </button>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-8 py-3 bg-stone-100 hover:bg-stone-200 text-stone-700 font-black rounded-2xl"
                >
                  انصراف
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- DETAIL PREVIEW MODAL --- */}
      {viewingReport && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white w-full max-w-5xl max-h-[95vh] rounded-3xl shadow-2xl flex flex-col overflow-hidden text-stone-700">
            {/* Header */}
            <div className="p-6 bg-[#faf8f4] border-b border-[#ece5d8] flex justify-between items-center">
              <h3 className="font-black text-stone-800 text-lg flex items-center gap-2">
                <FileText size={20} className="text-stone-500" /> پیش‌نمایش کامل شناسنامه گزارش روزانه کارگاه
              </h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => viewingReport && openOfficialPrintModal('SINGLE_REPORT', viewingReport.id)}
                  className="p-3 text-stone-400 hover:text-stone-900 hover:bg-[#faf8f4] rounded-2xl transition-all shadow-sm hover:shadow-md cursor-pointer"
                  title="چاپ رسمی گزارش روزانه"
                >
                  <Printer size={18} />
                </button>
                <button
                  onClick={() => setViewingReport(null)}
                  className="p-2 hover:bg-stone-200 rounded-full transition-colors text-stone-400 hover:text-stone-700"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Document sheet body */}
            <div className="flex-1 overflow-y-auto p-8 bg-stone-100/50">
              <div id="daily-report-sheet" className="bg-white p-8 md:p-12 rounded-[2rem] border border-[#ece5d8] shadow-sm max-w-4xl mx-auto space-y-8">
                {/* Visual Header */}
                <div className="border-b-4 border-double border-stone-300 pb-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                  <div className="space-y-1">
                    <h1 className="font-black text-xl text-stone-800">گزارش روزانه عملیات کارگاهی</h1>
                    <p className="text-xs text-stone-400">پروژه: <span className="font-bold text-stone-600">{currentProject?.title}</span></p>
                  </div>
                  <div className="text-right space-y-1 font-bold text-xs text-stone-500">
                    <div>شماره گزارش: <span className="font-mono text-stone-800 font-black">{viewingReport.reportNumber}</span></div>
                    <div>تاریخ صدور: <span className="text-stone-800 font-black">{viewingReport.date}</span></div>
                    <div>صادر کننده: <span className="text-stone-800 font-black">{viewingReport.preparedBy}</span></div>
                  </div>
                </div>

                {/* Weather & Operational Governance details */}
                <div className="bg-[#faf8f4] p-4 rounded-2xl border border-[#ece5d8] space-y-4 text-xs">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div>
                      <span className="text-stone-400 block mb-1">وضعیت جوی</span>
                      <span className="font-black text-stone-700">{viewingReport.weather}</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block mb-1">دمای هوای کارگاه</span>
                      <span className="font-black text-stone-700">{viewingReport.minTemp}°C الی {viewingReport.maxTemp}°C</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block mb-1">شیفت فعالیت</span>
                      <span className="font-black text-stone-700">
                        {viewingReport.dayShift === "DAY" ? "روزکار" : viewingReport.dayShift === "NIGHT" ? "شب‌کار" : "دو شیفت روز و شب"}
                      </span>
                    </div>
                    <div>
                      <span className="text-stone-400 block mb-1">وضعیت تایید سند</span>
                      <span className="font-black text-stone-900">{WorkflowService.getStatusLabel(viewingReport.status)}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-3 border-t border-[#e5ded0]">
                    <div>
                      <span className="text-stone-400 block mb-1">ساعت کار مفید</span>
                      <span className="font-black text-emerald-700">{(viewingReport.effectiveWorkHours ?? 8).toLocaleString("fa-IR")} ساعت</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block mb-1">ساعت توقف کارگاه</span>
                      <span className="font-black text-rose-600">
                        {(viewingReport.stoppageHours || 0).toLocaleString("fa-IR")} ساعت
                        {viewingReport.stoppageReason ? ` (${viewingReport.stoppageReason})` : ""}
                      </span>
                    </div>
                    <div>
                      <span className="text-stone-400 block mb-1">وضعیت ایمنی (HSE)</span>
                      <span className="font-black text-stone-800">
                        {viewingReport.hseStatus === "MINOR_INCIDENT" || viewingReport.hseStatus === "MAJOR_INCIDENT" ? "حادثه کارگاهی" : viewingReport.hseStatus === "NEAR_MISS" ? "شبه حادثه" : "روز ایمن (Safe)"}
                      </span>
                    </div>
                    <div>
                      <span className="text-stone-400 block mb-1">نفرات جلسه ایمنی (TBT)</span>
                      <span className="font-black text-stone-800">{(viewingReport.toolboxTalkCount || 0).toLocaleString("fa-IR")} نفر</span>
                    </div>
                  </div>
                  {viewingReport.visitorsLog && (
                    <div className="pt-3 border-t border-[#e5ded0]">
                      <span className="text-stone-400 block mb-1">بازدیدکنندگان و دستورات کارگاهی:</span>
                      <p className="font-bold text-stone-700">{viewingReport.visitorsLog}</p>
                    </div>
                  )}
                </div>

                {/* Description (Work Log Summary) */}
                <div className="space-y-3 bg-[#faf8f4] p-5 rounded-2xl border border-[#ece5d8]">
                  <h4 className="font-black text-stone-800 text-xs flex items-center gap-2 border-b border-[#e5ded0]/60 pb-2">
                    <FileText size={15} className="text-stone-500" /> شرح کلی کارها و مشاهدات مکتوب روزانه
                  </h4>
                  <div className="space-y-2 text-xs font-medium text-stone-600 leading-relaxed pr-2">
                    {viewingReport.description ? (
                      viewingReport.description.split("\n").map((line, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <span className="text-stone-400 mt-0.5 font-bold shrink-0">{(idx + 1).toLocaleString("fa-IR")}.</span>
                          <p className="flex-1">{line}</p>
                        </div>
                      ))
                    ) : (
                      <p className="text-stone-400 italic">شرح مکتوبی برای این روز ثبت نشده است.</p>
                    )}
                  </div>
                </div>

                {/* Sub-table 1: Labor */}
                {(() => {
                  const repProj = projects.find(p => String(p.id) === String(viewingReport.projectId)) || currentProject;
                  const isCostPlusView = resolveExecutionContractType(repProj?.contractType) === "COST_PLUS";
                  const totalDailyLaborWage = (viewingReport.labor || []).reduce((s, l) => s + Number(l.dailyWageCost || 0), 0);
                  const totalDailyMachRental = (viewingReport.machinery || []).reduce((s, m) => s + Number(m.dailyRentalCost || 0), 0);
                  const totalDailyMatCost = (viewingReport.materials || []).reduce((s, m) => s + Number(m.directCost || 0), 0);
                  const totalDailyWorkCost = (viewingReport.workItems || []).reduce((s, w) => s + Number(w.actualCost || 0), 0);
                  return (
                    <>
                      {isCostPlusView && (totalDailyWorkCost > 0 || totalDailyLaborWage > 0 || totalDailyMachRental > 0 || totalDailyMatCost > 0) && (
                        <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-center text-xs">
                          <div>
                            <span className="text-[10px] font-bold text-emerald-700 block">هزینه سرفصل‌های کارکرد</span>
                            <span className="font-mono font-black text-emerald-900">{totalDailyWorkCost.toLocaleString("fa-IR")} ریال</span>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold text-emerald-700 block">دستمزد مستقیم اکیپ‌ها</span>
                            <span className="font-mono font-black text-emerald-900">{totalDailyLaborWage.toLocaleString("fa-IR")} ریال</span>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold text-emerald-700 block">اجاره مستقیم ماشین‌آلات</span>
                            <span className="font-mono font-black text-emerald-900">{totalDailyMachRental.toLocaleString("fa-IR")} ریال</span>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold text-emerald-700 block">خرید مستقیم مصالح</span>
                            <span className="font-mono font-black text-emerald-900">{totalDailyMatCost.toLocaleString("fa-IR")} ریال</span>
                          </div>
                        </div>
                      )}

                      <div className="space-y-3">
                        <h4 className="font-black text-stone-800 text-sm flex items-center gap-2 border-b border-[#ece5d8] pb-2">
                          <Users size={16} className="text-teal-600" /> آمار و اکیپ‌های نیروی انسانی
                        </h4>
                        <table className="w-full text-right text-xs">
                          <thead className="bg-[#faf8f4] text-stone-500 font-bold">
                            <tr>
                              <th className="p-3 w-12 text-center">ردیف</th>
                              <th className="p-3">نقش / تخصص</th>
                              <th className="p-3 text-center">تعداد (نفر)</th>
                              <th className="p-3 text-center">ساعت کارکرد روزانه</th>
                              <th className="p-3">سازمان / جبهه کاری</th>
                              {isCostPlusView && <th className="p-3 text-center">دستمزد روزانه / سند</th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 text-stone-700">
                            {(viewingReport.labor || []).map((row, idx) => (
                              <tr key={row.id}>
                                <td className="p-3 text-center text-stone-400 font-bold">{idx + 1}</td>
                                <td className="p-3 font-bold">{row.role}</td>
                                <td className="p-3 text-center font-black">{row.count}</td>
                                <td className="p-3 text-center font-black">{row.workHours} ساعت</td>
                                <td className="p-3 text-stone-500">
                                  <div>{row.organization || "پیمانکار اصلی"}</div>
                                  {row.location && <div className="text-[10px] text-stone-400">جبهه: {row.location}</div>}
                                </td>
                                {isCostPlusView && (
                                  <td className="p-3 text-center font-mono text-emerald-700 font-bold">
                                    <div>{row.dailyWageCost ? `${row.dailyWageCost.toLocaleString("fa-IR")} ریال` : "-"}</div>
                                    {row.voucherRef && <div className="text-[10px] text-stone-400">سند: {row.voucherRef}</div>}
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Sub-table 2: Machinery */}
                      <div className="space-y-3">
                        <h4 className="font-black text-stone-800 text-sm flex items-center gap-2 border-b border-[#ece5d8] pb-2">
                          <Hammer size={16} className="text-orange-600" /> وضعیت و ساعت کار ماشین‌آلات کارگاهی
                        </h4>
                        <table className="w-full text-right text-xs">
                          <thead className="bg-[#faf8f4] text-stone-500 font-bold">
                            <tr>
                              <th className="p-3 w-12 text-center">ردیف</th>
                              <th className="p-3">دستگاه / خودرو</th>
                              <th className="p-3 text-center">تعداد</th>
                              <th className="p-3 text-center">ساعت کارکرد</th>
                              <th className="p-3 text-center">ساعت آماده‌به‌کار</th>
                              <th className="p-3">وضعیت فنی و فیلد</th>
                              {isCostPlusView && <th className="p-3 text-center">اجاره روزانه / سند</th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 text-stone-700">
                            {(viewingReport.machinery || []).map((row, idx) => (
                              <tr key={row.id}>
                                <td className="p-3 text-center text-stone-400 font-bold">{idx + 1}</td>
                                <td className="p-3 font-bold">
                                  <div>{row.machineType}</div>
                                  {row.location && <div className="text-[10px] text-stone-400 font-normal">جبهه: {row.location}</div>}
                                </td>
                                <td className="p-3 text-center font-black">{row.count}</td>
                                <td className="p-3 text-center font-black">{row.activeHours} ساعت</td>
                                <td className="p-3 text-center font-black">{row.standbyHours} ساعت</td>
                                <td className="p-3 font-bold">
                                  {row.status === "ACTIVE" ? (
                                    <span className="text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-lg">فعال و آماده به خدمت</span>
                                  ) : row.status === "STANDBY" ? (
                                    <span className="text-stone-500 bg-[#faf8f4] px-2 py-0.5 rounded-lg">آماده‌به‌کار پای رینگ</span>
                                  ) : (
                                    <span className="text-rose-600 bg-rose-50 px-2 py-0.5 rounded-lg">خراب / نیاز به تعمیرات</span>
                                  )}
                                </td>
                                {isCostPlusView && (
                                  <td className="p-3 text-center font-mono text-emerald-700 font-bold">
                                    <div>{row.dailyRentalCost ? `${row.dailyRentalCost.toLocaleString("fa-IR")} ریال` : "-"}</div>
                                    {row.voucherRef && <div className="text-[10px] text-stone-400">سند: {row.voucherRef}</div>}
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}

                {/* Sub-table 3: Work Items (4 Contract Types) */}
                {(() => {
                  const repProj = projects.find(p => String(p.id) === String(viewingReport.projectId)) || currentProject;
                  const ct = resolveExecutionContractType(repProj?.contractType);
                  const isCbsFamily = ct !== 'FEHREST_BAHA';
                  return (
                    <div className="space-y-3">
                      <h4 className="font-black text-stone-800 text-sm flex items-center gap-2 border-b border-[#ece5d8] pb-2">
                        {isCbsFamily ? <Layers size={16} className="text-amber-600" /> : <CheckCircle size={16} className="text-stone-900" />}
                        {ct === 'CBS'
                          ? "احجام عملیات و کارکرد فیزیکی روزانه ساختار شکست (CBS / EPC)"
                          : ct === 'LUMP_SUM'
                            ? "پیشرفت مایلستون‌ها و گیت‌های تحویل قرارداد سرجمع (Lump-Sum)"
                            : ct === 'COST_PLUS'
                              ? "کارکرد و هزینه‌های واقعی روزانه قرارداد مدیریت پیمان (Cost-Plus)"
                              : "احجام عملیات و کارکرد فیزیکی روزانه (فهرست بها)"}
                      </h4>
                      <table className="w-full text-right text-xs">
                        <thead className="bg-[#faf8f4] text-stone-500 font-bold">
                          <tr>
                            <th className="p-3 w-12 text-center">ردیف</th>
                            <th className="p-3">{isCbsFamily ? "کد سرفصل / CBS" : "کد آیتم فهرست بها"}</th>
                            <th className="p-3">شرح کارکرد / فعالیت اجرایی</th>
                            <th className="p-3 text-center">مقدار / پیشرفت</th>
                            {isCbsFamily && <th className="p-3 text-center">پیشرفت گره / سهم وزنی</th>}
                            {ct === 'LUMP_SUM' && <th className="p-3 text-center">وضعیت گیت / شرط تحویل</th>}
                            {ct === 'COST_PLUS' && <th className="p-3 text-center">هزینه واقعی و سند مثبته</th>}
                            <th className="p-3 text-center">واحد</th>
                            <th className="p-3">موقعیت / مجوز کار</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 text-stone-700">
                          {(viewingReport.workItems || []).map((row, idx) => (
                            <tr key={row.id}>
                              <td className="p-3 text-center text-stone-400 font-bold">{idx + 1}</td>
                              <td className="p-3 font-mono text-stone-500 font-black">{row.itemCode || "آیتم آزاد"}</td>
                              <td className="p-3 font-bold">{row.description}</td>
                              <td className="p-3 text-center font-black text-stone-800">{row.quantity ? row.quantity.toLocaleString("fa-IR") : "-"}</td>
                              {isCbsFamily && (
                                <td className="p-3 text-center">
                                  <div className="font-black text-indigo-700 font-mono">
                                    {row.nodeProgressPercent ? `گره: ${row.nodeProgressPercent.toLocaleString("fa-IR")}%` : "-"}
                                  </div>
                                  {row.weightPercent ? (
                                    <div className="text-[10px] font-bold text-amber-700 font-mono">
                                      پروژه: {row.weightPercent.toLocaleString("fa-IR")}%
                                    </div>
                                  ) : null}
                                </td>
                              )}
                              {ct === 'LUMP_SUM' && (
                                <td className="p-3 text-center text-[11px] font-bold">
                                  <div>{row.milestoneStatus === 'VERIFIED' ? 'تایید گیت' : row.milestoneStatus === 'ACHIEVED' ? 'تکمیل کارگاهی' : 'در حال پیشرفت'}</div>
                                  {row.milestoneCondition && <div className="text-[10px] text-stone-400">{row.milestoneCondition}</div>}
                                </td>
                              )}
                              {ct === 'COST_PLUS' && (
                                <td className="p-3 text-center font-mono text-[11px] font-bold text-emerald-700">
                                  <div>{(row.actualCost || 0).toLocaleString("fa-IR")} ریال</div>
                                  {row.invoiceRef && <div className="text-[10px] text-stone-400">سند: {row.invoiceRef}</div>}
                                </td>
                              )}
                              <td className="p-3 text-center text-stone-500">{row.unit}</td>
                              <td className="p-3 text-stone-500">
                                <div>{row.location}</div>
                                {row.permitNumber && <div className="text-[10px] text-indigo-700 font-bold">مجوز: {row.permitNumber}</div>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}

                {/* Sub-table 4: Materials (Received and Consumed) */}
                <div className="space-y-3">
                  <h4 className="font-black text-stone-800 text-sm flex items-center gap-2 border-b border-[#ece5d8] pb-2">
                    <Layers size={16} className="text-amber-600" /> دریافت و مصرف مصالح ساختمانی پای کار
                  </h4>
                  {(!viewingReport.materials || viewingReport.materials.length === 0) ? (
                    <p className="text-xs text-stone-400 italic font-bold">هیچ موردی برای دریافت یا مصرف مصالح در این روز ثبت نشده است.</p>
                  ) : (
                    <table className="w-full text-right text-xs">
                      <thead className="bg-[#faf8f4] text-stone-500 font-bold">
                        <tr>
                          <th className="p-3 w-12 text-center">ردیف</th>
                          <th className="p-3">عنوان و شرح مصالح</th>
                          <th className="p-3 text-center">مقدار وارده امروز</th>
                          <th className="p-3 text-center">مقدار مصرفی امروز</th>
                          <th className="p-3 text-center">واحد سنجش</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 text-stone-700">
                        {viewingReport.materials.map((row, idx) => (
                          <tr key={row.id || idx}>
                            <td className="p-3 text-center text-stone-400 font-bold">{idx + 1}</td>
                            <td className="p-3 font-bold">{row.materialName}</td>
                            <td className="p-3 text-center font-black text-emerald-600 font-mono">
                              {row.receivedQty > 0 ? row.receivedQty.toLocaleString("fa-IR") : "-"}
                            </td>
                            <td className="p-3 text-center font-black text-stone-900 font-mono">
                              {row.consumedQty > 0 ? row.consumedQty.toLocaleString("fa-IR") : "-"}
                            </td>
                            <td className="p-3 text-center text-stone-500 font-bold">{row.unit}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                {/* Problems and issues */}
                {viewingReport.problems && viewingReport.problems.length > 0 && (
                  <div className="space-y-3 bg-rose-50/50 p-5 rounded-3xl border border-rose-100/50">
                    <h4 className="font-black text-rose-800 text-sm flex items-center gap-2 border-b border-rose-200/50 pb-2">
                      <AlertTriangle size={16} /> موانع، مشکلات اجرایی و تاخیرات روزانه
                    </h4>
                    <table className="w-full text-right text-xs">
                      <thead className="text-stone-500 font-bold">
                        <tr>
                          <th className="p-2 w-12 text-center">ردیف</th>
                          <th className="p-2">رویداد / شرح مکتوب مانع</th>
                          <th className="p-2 text-center">طبقه‌بندی</th>
                          <th className="p-2 text-center">شدت اثر</th>
                          <th className="p-2 text-center">ساعت توقف</th>
                          <th className="p-2 text-center">رفع اثر شد؟</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-rose-100/30 text-stone-700">
                        {viewingReport.problems.map((row, idx) => (
                          <tr key={row.id}>
                            <td className="p-2 text-center text-rose-400 font-bold">{idx + 1}</td>
                            <td className="p-2 font-bold text-rose-900">{row.description}</td>
                            <td className="p-2 text-center font-bold">
                              {row.category === "TECHNICAL"
                                ? "فنی"
                                : row.category === "MATERIAL"
                                  ? "تامین مصالح"
                                  : row.category === "MACHINERY"
                                    ? "خرابی ماشین‌آلات"
                                    : row.category === "WEATHER"
                                      ? "وضعیت جوی"
                                      : row.category === "ADMINISTRATIVE"
                                        ? "اداری و مجوزها"
                                        : row.category === "HSE"
                                          ? "ایمنی (HSE)"
                                          : row.category === "EMPLOYER_DELAY"
                                            ? "تاخیر کارفرما"
                                            : "سایر"}
                            </td>
                            <td className="p-2 text-center font-bold">
                              {row.impact === "HIGH" ? (
                                <span className="text-rose-700">بسیار شدید</span>
                              ) : row.impact === "MEDIUM" ? (
                                <span className="text-amber-700">متوسط</span>
                              ) : (
                                <span className="text-stone-600">کم‌اثر</span>
                              )}
                            </td>
                            <td className="p-2 text-center font-mono font-black text-rose-600">
                              {row.stoppageHours ? `${row.stoppageHours.toLocaleString("fa-IR")} س` : "-"}
                            </td>
                            <td className="p-2 text-center">
                              {row.resolved ? (
                                <span className="text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">بله برطرف شد</span>
                              ) : (
                                <span className="text-rose-600 bg-rose-50 px-2 py-0.5 rounded font-black animate-pulse">خیر - کماکان فعال</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Site Photo Documentation Gallery */}
                {viewingReport.photos && viewingReport.photos.length > 0 && (
                  <div className="space-y-3 bg-[#faf8f4] p-5 rounded-3xl border border-[#ece5d8]">
                    <h4 className="font-black text-stone-800 text-sm flex items-center gap-2 border-b border-[#e5ded0] pb-2">
                      <Camera size={16} className="text-indigo-600" /> گزارش تصویری و مستندات مصور کارگاه ({viewingReport.photos.length.toLocaleString("fa-IR")} تصویر)
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                      {viewingReport.photos.map((ph) => (
                        <div
                          key={ph.id}
                          onClick={() => setLightboxPhoto(ph)}
                          className="bg-white rounded-2xl border border-[#ece5d8] overflow-hidden shadow-xs hover:shadow-md transition-all cursor-pointer group"
                        >
                          <div className="relative h-40 bg-stone-100 overflow-hidden">
                            <img src={ph.dataUrl} alt={ph.caption || "تصویر کارگاه"} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                            <div className="absolute top-2 right-2 px-2 py-0.5 rounded-lg bg-stone-900/75 text-white text-[9px] font-black">
                              {photoCategoryLabel(ph.category)}
                            </div>
                            <div className="absolute bottom-2 left-2 p-1.5 rounded-lg bg-white/90 text-stone-700 opacity-0 group-hover:opacity-100 transition-opacity">
                              <Maximize2 size={12} />
                            </div>
                          </div>
                          <div className="p-3 space-y-1">
                            <div className="text-xs font-black text-stone-800 line-clamp-1">{ph.caption || "مستند تصویری کارگاه"}</div>
                            <div className="text-[10px] text-stone-400 font-bold flex justify-between">
                              <span>{ph.location || "کارگاه"}</span>
                              <span className="font-mono">{ph.takenDate || viewingReport.date}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Workflow History Timeline */}
                <div className="space-y-4 pt-6 border-t border-[#e5ded0] no-print">
                  <h4 className="font-black text-stone-800 text-sm flex items-center gap-2">
                    <RefreshCw size={16} className="text-amber-600 animate-spin-slow" /> تاریخچه گردش کار و امضاهای مکتوب سند
                  </h4>
                  <div className="bg-[#faf8f4] p-6 rounded-3xl border border-[#ece5d8] space-y-4">
                    {!viewingReport.workflowHistory || viewingReport.workflowHistory.length === 0 ? (
                      <div className="text-center text-stone-400 py-4 text-xs font-bold">
                        هیچ سابقه‌ای برای این گزارش ثبت نشده است (در وضعیت پیش‌نویس اولیه).
                      </div>
                    ) : (
                      <div className="space-y-4 relative pr-4">
                        {/* Vertical Line */}
                        <div className="absolute right-1.5 top-2 bottom-2 w-0.5 bg-stone-200" />
                        
                        {[...viewingReport.workflowHistory]
                          .sort((a, b) => b.timestamp - a.timestamp)
                          .map((event, idx) => (
                            <div key={event.id} className="flex gap-4 relative">
                              <div className="flex flex-col items-center">
                                <div
                                  className={`w-3.5 h-3.5 rounded-full z-10 border-2 border-white ring-2 ${
                                    event.action === ("APPROVE" as any) || event.action === ("APPROVE_BY_CONSULTANT" as any) || event.action === ("APPROVE_INTERNAL" as any)
                                      ? "ring-emerald-500 bg-emerald-500"
                                      : event.action === "REJECT" || event.action === "RETURN_TO_CONTRACTOR" || event.action === "RETURN_TO_CONSULTANT"
                                        ? "ring-rose-500 bg-rose-500"
                                        : "ring-stone-500 bg-[#faf8f4]0"
                                  }`}
                                />
                              </div>
                              <div className="flex-1 pb-2 text-right">
                                <div className="flex flex-wrap justify-between items-start gap-1">
                                  <span className="font-black text-stone-800 text-xs">
                                    {WorkflowService.getActionLabel(event.action, undefined, event.actorUserId)}
                                  </span>
                                  <span className="text-[10px] text-stone-400 font-bold font-mono">
                                    {new Date(event.timestamp).toLocaleString("fa-IR")}
                                  </span>
                                </div>
                                <div className="mt-1">
                                  <WorkflowHistoryParticipants event={event} />
                                </div>
                                {event.comment && (
                                  <div className="mt-1.5 p-2 bg-white rounded-lg border border-[#ece5d8]/80 text-[10px] text-stone-600 font-medium italic">
                                    توضیحات: {event.comment}
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- CONFIRM WORKFLOW ACTION MODAL --- */}
      {isWorkflowModalOpen && workflowTarget && workflowActionType && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/80 backdrop-blur-sm animate-fadeIn text-stone-700">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden p-6 space-y-6">
            <h3 className="font-black text-lg text-stone-800 border-b border-[#ece5d8] pb-3 flex items-center gap-2">
              <ClipboardCheck className="text-stone-500" />
              {workflowActionType === "SUBMIT" && "ارسال جهت بررسی"}
              {workflowActionType === "REASSIGN" && "ارجاع به کارشناس دیگر"}
              {workflowActionType === "APPROVE" &&
                (userOrgType === OrganizationType.CONSULTANT || userOrgType === OrganizationType.EMPLOYER
                  ? "تایید"
                  : "تایید و ارجاع")}
              {workflowActionType === "FINAL_APPROVE" &&
                (userOrgType === OrganizationType.EMPLOYER
                  ? "تایید و ثبت نهایی"
                  : "تایید نهایی")}
              {workflowActionType === "REJECT" && "رد و بازگشت برای اصلاح"}
              {workflowActionType === "SEND_TO_CONSULTANT" && "ارسال به مشاور"}
              {workflowActionType === "SEND_TO_EMPLOYER" &&
                (userOrgType === OrganizationType.CONSULTANT
                  ? "تایید و ارسال به کارفرما"
                  : "ارسال به کارفرما")}
              {workflowActionType === "RETURN_TO_CONTRACTOR" && "عودت به پیمانکار"}
              {workflowActionType === "RETURN_TO_CONSULTANT" && "عودت به مشاور"}
              {workflowActionType === "UNFREEZE_BY_VARIATION" && "رفع قفل و بازگشایی (Unfreeze)"}
            </h3>

            <div className="space-y-4">
              <div>
                <span className="text-stone-400 text-xs font-bold block mb-1">اقدام انتخابی شما:</span>
                <span className={`px-3 py-1.5 rounded-xl text-xs font-black inline-block ${WorkflowService.getActionStyle(workflowActionType)}`}>
                  {WorkflowService.getActionLabel(workflowActionType, userOrgType || undefined)}
                </span>
              </div>

              {(() => {
                const showAssigneeDropdown = 
                  workflowActionType === "SUBMIT" ||
                  workflowActionType === "REASSIGN" ||
                  workflowActionType === "SEND_TO_CONSULTANT" ||
                  workflowActionType === "SEND_TO_EMPLOYER" ||
                  workflowActionType === "APPROVE" ||
                  workflowActionType === "RETURN_TO_CONTRACTOR" ||
                  workflowActionType === "RETURN_TO_CONSULTANT" ||
                  workflowActionType === "REJECT";

                if (!showAssigneeDropdown) return null;

                return (
                  <div>
                    <label className="block text-xs font-black text-stone-500 mb-2">
                      {workflowActionType === "SEND_TO_CONSULTANT"
                        ? "انتخاب گیرنده (در مشاور)"
                        : workflowActionType === "SEND_TO_EMPLOYER"
                          ? "انتخاب گیرنده (در کارفرما)"
                          : workflowActionType === "RETURN_TO_CONTRACTOR"
                            ? "انتخاب گیرنده (در پیمانکار)"
                            : workflowActionType === "RETURN_TO_CONSULTANT"
                              ? "انتخاب گیرنده (در مشاور)"
                              : workflowActionType === "APPROVE"
                                ? "انتخاب گیرنده بعدی (جهت ارجاع - اختیاری برای مدیر پروژه و سرپرست کارگاه)"
                                : workflowActionType === "REJECT"
                                  ? "انتخاب دریافت‌کننده سند رد شده"
                                  : "گیرنده سند در گردش کار"}
                    </label>
                    <select
                      value={workflowAssignee}
                      onChange={(e) => setWorkflowAssignee(e.target.value)}
                      className="w-full px-4 py-2.5 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-stone-700 text-sm font-bold focus:ring-2 focus:ring-stone-500"
                    >
                      <option value="">انتخاب کنید...</option>
                      {orgUsers.map((u) => {
                        const org = SystemAdminService.getOrganization(u.orgId);
                        return (
                          <option key={u.id} value={u.id}>
                            {formatUserDisplayFormal(u, org)}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                );
              })()}

              <div>
                <label className="block text-xs font-black text-stone-500 mb-2">
                  {workflowActionType === "REJECT" ||
                  workflowActionType === "RETURN_TO_CONTRACTOR" ||
                  workflowActionType === "RETURN_TO_CONSULTANT"
                    ? "علت رد/عودت (اجباری)"
                    : "توضیحات و هامش اداری (Comment - اختیاری)"}
                </label>
                <textarea
                  rows={3}
                  value={workflowComment}
                  onChange={(e) => setWorkflowComment(e.target.value)}
                  placeholder="هامش اداری، یادداشت‌های فنی یا دلایل تایید/عودت سند را اینجا بنویسید..."
                  className="w-full px-4 py-3 border border-[#e5ded0] rounded-2xl text-sm font-bold focus:ring-2 focus:ring-stone-500 focus:outline-none"
                />
              </div>

              {/* Electronic Signature Toggle & Status Card */}
              {(() => {
                const isNoSignatureAction =
                  workflowActionType === "REJECT" ||
                  workflowActionType === "REASSIGN" ||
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
            </div>

            {(() => {
              const ut = (currentUser?.jobTitle || "").trim();
              const ul = (currentUser?.jobLevel || "").trim();
              const isPMOrWorkshopManager =
                ut.includes("مدیر پروژه") ||
                ul.includes("مدیر پروژه") ||
                (currentUser?.role as string) === "PROJECT_MANAGER" ||
                ut.includes("سرپرست کارگاه") ||
                ul.includes("سرپرست کارگاه") ||
                (currentUser?.username || "").toLowerCase().includes("pm") ||
                (currentUser?.username || "").toLowerCase().includes("superintendent");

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

              const isRejectAction = workflowActionType === "REJECT";
              
              // For non-senior roles, APPROVE still requires an assignee (internal referral)
              const isApproveMissingAssignee = workflowActionType === "APPROVE" && !isPMOrWorkshopManager && !workflowAssignee;
              const isActionMissingAssignee = actionsRequiringAssignee.includes(workflowActionType as string) && !workflowAssignee;
              const isRejectMissingCommentOrAssignee = isRejectAction && (!workflowComment.trim() || !workflowAssignee);
              
              const isReturnMissingComment = (workflowActionType === "RETURN_TO_CONTRACTOR" ||
                                              workflowActionType === "RETURN_TO_CONSULTANT") &&
                                             !workflowComment.trim();

              const isDisabled = isApproveMissingAssignee || 
                                 isActionMissingAssignee || 
                                 isRejectMissingCommentOrAssignee || 
                                 isReturnMissingComment;

              return (
                <div className="flex gap-3 pt-4 border-t border-[#ece5d8]">
                  <button
                    onClick={submitWorkflowTransition}
                    disabled={isDisabled}
                    className={`flex-1 py-3 font-black rounded-2xl shadow-md transition-all active:scale-[0.98] text-white ${
                      isDisabled
                        ? "bg-stone-300 cursor-not-allowed shadow-none"
                        : workflowActionType === "REJECT" ||
                          workflowActionType === "RETURN_TO_CONTRACTOR" ||
                          workflowActionType === "RETURN_TO_CONSULTANT"
                          ? "bg-red-500 hover:bg-red-600 shadow-red-500/20"
                          : workflowActionType === "UNFREEZE_BY_VARIATION"
                            ? "bg-amber-500 hover:bg-amber-600 shadow-amber-500/30"
                            : workflowActionType === "APPROVE" ||
                              workflowActionType === "FINAL_APPROVE"
                              ? "bg-emerald-500 hover:bg-emerald-600 shadow-emerald-500/30"
                              : "bg-amber-600 hover:bg-amber-700"
                    }`}
                  >
                    {workflowActionType === "SEND_TO_CONSULTANT"
                      ? "تایید و ارسال به مشاور"
                      : workflowActionType === "SEND_TO_EMPLOYER"
                        ? "تایید و ارسال به کارفرما"
                        : workflowActionType === "RETURN_TO_CONTRACTOR"
                          ? "تایید و عودت به پیمانکار"
                          : workflowActionType === "RETURN_TO_CONSULTANT"
                            ? "تایید و عودت به مشاور"
                            : workflowActionType === "APPROVE"
                              ? "تایید و ارجاع پرونده"
                              : workflowActionType === "REJECT"
                                ? "تایید و عودت جهت اصلاح"
                                : workflowActionType === "FINAL_APPROVE"
                                  ? "تایید و ثبت نهایی"
                                  : workflowActionType === "UNFREEZE_BY_VARIATION"
                                    ? "تایید و بازگشایی سند"
                                    : "تایید و ثبت اقدام"}
                  </button>
                  <button
                    onClick={() => setIsWorkflowModalOpen(false)}
                    className="px-6 py-3 bg-stone-100 hover:bg-stone-200 text-stone-700 font-black rounded-2xl"
                  >
                    انصراف
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* --- CONFIRM GENERAL DELETE MODAL --- */}
      {isDeleteModalOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl p-6 text-center space-y-6">
            <div className="w-16 h-16 bg-rose-50 text-rose-500 rounded-full flex items-center justify-center mx-auto">
              <Trash2 size={28} />
            </div>
            <div>
              <h3 className="font-black text-stone-800 text-lg">آیا از حذف این گزارش مطمئنید؟</h3>
              <p className="text-stone-400 text-xs mt-2">کلیه آمار نیروی انسانی، ماشین‌آلات و احجام کارکرد ذیل این گزارش روزانه به صورت دائمی پاک خواهند شد.</p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={executeDelete}
                className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-2xl"
              >
                بله، حذف کن
              </button>
              <button
                onClick={() => setIsDeleteModalOpen(false)}
                className="flex-1 py-3 bg-stone-100 text-stone-700 font-black rounded-2xl"
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- CONFIRM MINUTE GENERATION MODAL --- */}
      {isMinuteGenerationOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/80 backdrop-blur-sm animate-fadeIn text-stone-700">
          <div className="bg-white w-full max-w-xl rounded-3xl shadow-2xl overflow-hidden p-6 space-y-6">
            <h3 className="font-black text-lg text-stone-800 border-b border-[#ece5d8] pb-3 flex items-center gap-2">
              <Sparkles className="text-amber-500 animate-pulse" />
              {resolvedContractType !== 'FEHREST_BAHA'
                ? `ارسال بسته کارکرد به دفتر فنی (${contractTypeMeta.badge})`
                : "صدور مستقیم صورت‌جلسه و ریزمتره به دفتر فنی"}
            </h3>

            <div className="space-y-4">
              <div className="p-4 bg-[#faf8f4] text-stone-950 text-xs rounded-2xl leading-relaxed">
                {resolvedContractType !== 'FEHREST_BAHA'
                  ? "شما در حال ارسال کارکردهای انتخابی به بخش دفتر فنی هستید. این کارکردها بسته‌بندی شده و مستقیماً به کارتابل صورت‌وضعیت پیمان (CBS / سرجمع / مدیریت پیمان) جهت اعمال در دوره جاری ارسال می‌شوند."
                  : "شما در حال صدور هوشمند صورت‌جلسه کارگاهی در قالب پیش‌نویس (Draft) هستید. کلیه کارکردهای انتخابی به تفکیک آیتم برآورد تجمیع شده و مستقیماً وارد کارتابل دفتر فنی خواهند شد."}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-stone-500 mb-2">
                    {resolvedContractType !== 'FEHREST_BAHA'
                      ? "شماره بسته ارسالی"
                      : "شماره صورت‌جلسه"}
                  </label>
                  <input
                    type="text"
                    required
                    value={minuteNumber}
                    onChange={(e) => setMinuteNumber(e.target.value)}
                    className="w-full px-4 py-2.5 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-stone-700 text-sm font-bold focus:ring-2 focus:ring-stone-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-stone-500 mb-2">
                    {resolvedContractType !== 'FEHREST_BAHA'
                      ? "تاریخ ارسال کارکرد"
                      : "تاریخ ثبت صورت‌جلسه"}
                  </label>
                  <ShamsiDatePicker
                    required
                    value={minuteDate}
                    onChange={setMinuteDate}
                    inputClassName="!px-4 !py-2.5 !bg-[#faf8f4] !border-[#e5ded0] !rounded-xl !text-stone-700 !text-sm !font-bold focus:!ring-2 focus:!ring-stone-500 !text-center"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-black text-stone-500 mb-2">
                  موقعیت پروژه / جبهه کاری
                </label>
                <input
                  type="text"
                  value={minuteLoc}
                  onChange={(e) => setMinuteLoc(e.target.value)}
                  className="w-full px-4 py-2.5 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-stone-700 text-sm font-bold focus:ring-2 focus:ring-stone-500"
                />
              </div>

              <div>
                <label className="block text-xs font-black text-stone-500 mb-2">انتخاب گیرنده در سازمان (دفتر فنی)</label>
                <select
                  required
                  value={minuteRecipient}
                  onChange={(e) => setMinuteRecipient(e.target.value)}
                  className="w-full px-4 py-2.5 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-stone-700 text-sm font-bold focus:ring-2 focus:ring-stone-500"
                >
                  <option value="">-- انتخاب گیرنده --</option>
                  {techOfficeRecipientCandidates.map((u) => {
                    const org = SystemAdminService.getOrganization(u.orgId);
                    return (
                      <option key={u.id} value={u.id}>
                        {formatUserDisplayFormal(u, org)}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-black text-stone-500 mb-2">
                  شرح و جزئیات ارسالی
                </label>
                <textarea
                  rows={2}
                  value={minuteDesc}
                  onChange={(e) => setMinuteDesc(e.target.value)}
                  className="w-full px-4 py-3 border border-[#e5ded0] rounded-2xl text-sm font-bold focus:ring-2 focus:ring-stone-500"
                />
              </div>
            </div>

            <div className="flex gap-3 pt-4 border-t border-[#ece5d8]">
              <button
                onClick={executeMinuteGeneration}
                className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-2xl shadow-md transition-all active:scale-[0.98]"
              >
                {resolvedContractType !== 'FEHREST_BAHA'
                  ? "تایید و ارسال کارکردها به دفتر فنی"
                  : "تایید و صدور قطعی به دفتر فنی"}
              </button>
              <button
                onClick={() => setIsMinuteGenerationOpen(false)}
                className="px-6 py-3 bg-stone-100 hover:bg-stone-200 text-stone-700 font-black rounded-2xl"
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* History Modal */}
      {historyModalOpen && historyItem && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[200] flex items-center justify-center p-4 animate-fadeIn" dir="rtl">
          <div className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl max-h-[80vh] flex flex-col text-stone-700">
            <div className="p-6 border-b border-[#ece5d8] flex justify-between items-center bg-[#faf8f4]">
              <h3 className="font-black text-stone-800 flex items-center gap-2 text-sm md:text-base">
                <ScrollText size={20} className="text-stone-600" />
                تاریخچه تغییرات گزارش شماره {historyItem.reportNumber}
              </h3>
              <button
                onClick={() => setHistoryModalOpen(false)}
                className="p-2 hover:bg-stone-200 rounded-full transition-colors text-stone-500"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-4 text-right" dir="rtl">
              {!historyItem.workflowHistory || historyItem.workflowHistory.length === 0 ? (
                <div className="text-center text-stone-400 py-8 text-sm font-bold">
                  هیچ سابقه‌ای برای این گزارش ثبت نشده است.
                </div>
              ) : (
                [...historyItem.workflowHistory]
                  .sort((a, b) => b.timestamp - a.timestamp)
                  .map((event, idx) => (
                    <div key={event.id} className="flex gap-4 relative">
                      <div className="flex flex-col items-center">
                        <div
                          className={`w-3 h-3 rounded-full z-10 ${
                            event.action === "APPROVE" || event.action === "FINAL_APPROVE"
                              ? "bg-emerald-500"
                              : event.action === "REJECT" || event.action === "RETURN_TO_CONTRACTOR" || event.action === "RETURN_TO_CONSULTANT"
                                ? "bg-red-500"
                                : "bg-[#faf8f4]0"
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
                            {new Date(event.timestamp).toLocaleString("fa-IR")}
                          </span>
                        </div>
                        <WorkflowHistoryParticipants event={event} />
                        {event.comment && (
                          <div className="text-[10px] text-stone-600 bg-[#faf8f4] p-2.5 rounded-xl border border-[#ece5d8] italic">
                            <span className="block">"{event.comment}"</span>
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

      {/* --- FULL-SCREEN PHOTO LIGHTBOX MODAL --- */}
      {lightboxPhoto && (
        <div
          onClick={() => setLightboxPhoto(null)}
          className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-stone-950/90 backdrop-blur-md animate-fadeIn"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl overflow-hidden max-w-4xl w-full shadow-2xl border border-stone-200"
          >
            <div className="p-4 bg-[#faf8f4] border-b border-[#ece5d8] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-800 text-[10px] font-black">
                  {photoCategoryLabel(lightboxPhoto.category)}
                </span>
                <h4 className="font-black text-stone-800 text-sm">{lightboxPhoto.caption || "مستند تصویری کارگاه"}</h4>
              </div>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="p-1.5 hover:bg-stone-200 rounded-full text-stone-500"
              >
                <X size={18} />
              </button>
            </div>
            <div className="bg-stone-900 flex items-center justify-center max-h-[72vh] overflow-hidden">
              <img src={lightboxPhoto.dataUrl} alt={lightboxPhoto.caption || "تصویر کارگاه"} className="max-h-[72vh] max-w-full object-contain" />
            </div>
            <div className="p-3.5 bg-white flex items-center justify-between text-xs font-bold text-stone-500">
              <span>موقعیت: <strong className="text-stone-800">{lightboxPhoto.location || "کارگاه"}</strong></span>
              <span className="font-mono">تاریخ ثبت: {lightboxPhoto.takenDate || "---"}</span>
            </div>
          </div>
        </div>
      )}

      {/* --- UNIFIED OFFICIAL EXECUTION REPORT & PRINT MODAL --- */}
      {officialPrintState && (
        <ExecutionOfficialPrintModal
          isOpen={Boolean(officialPrintState)}
          onClose={() => setOfficialPrintState(null)}
          initialState={officialPrintState}
          project={currentProject}
          workspaceInput={officialPrintWorkspaceInput}
          hasActiveFilters={hasActiveExecutionFilters}
          activeFiltersSummary={activeExecutionFiltersSummary}
        />
      )}
    </div>
  );
}
