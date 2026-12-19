import React, { Component, ErrorInfo, ReactNode, useState, useEffect, useMemo, useCallback } from 'react';
import { appToast } from '../components/ui';
import {
  ShieldAlert,
  ShieldCheck,
  Flame,
  AlertTriangle,
  Trees,
  Calendar,
  Plus,
  Search,
  Filter,
  Printer,
  History,
  Edit3,
  Trash2,
  Building2,
  HardHat,
  Activity,
  ListChecks,
  CheckCircle2,
  Check,
  X,
  RefreshCw,
  Bell,
} from 'lucide-react';
import { Project, WorkflowStatus, WorkflowAction, SystemUser } from '../types';
import {
  WorkPermit,
  IncidentReport,
  EnvironmentalReport,
  WeeklyMonthlyHseReport,
  HsePlan,
  INCIDENT_TYPE_LABELS,
  ENVIRONMENTAL_ASPECT_LABELS,
  HseNcrAndSwoRecord,
  HseNcrCategory,
  HSE_NCR_CATEGORY_LABELS,
  HseEquipmentAndMedicalCert,
  HseCertType,
  HSE_CERT_TYPE_LABELS,
} from '../types/hse';
import { ModuleId } from '../systemAdminTypes';
import { ShamsiDatePicker } from '../components/ShamsiDatePicker';
import DeleteModal from '../components/DeleteModal';
import { HseService } from '../services/hseService';
import { WorkflowService } from '../services/workflowService';
import { SystemAdminService } from '../services/systemAdminService';
import { NotificationService } from '../services/notificationService';
import { PermitTypesManagerModal } from '../components/hse/PermitTypesManagerModal';
import { HseWorkflowModal } from '../components/hse/HseWorkflowModal';
import { HseHistoryModal } from '../components/hse/HseHistoryModal';
import HseOfficialPrintModal, {
  HsePrintModalInitialState,
} from '../src/components/hse/HseOfficialPrintModal';
import { HseReportKind, HseWorkspaceInput } from '../services/hseReportTemplate';
import { WorkPermitModal } from '../components/hse/WorkPermitModal';
import { IncidentModal } from '../components/hse/IncidentModal';
import { EnvironmentalModal } from '../components/hse/EnvironmentalModal';
import { PeriodicReportModal } from '../components/hse/PeriodicReportModal';
import { HsePlanModal } from '../components/hse/HsePlanModal';
import { getTodayShamsi, toEnglishDigits } from '../utils/dateUtils';
import { formatUserDisplayFormal } from '../src/utils/userFormatter';
import {
  WorkflowCustodyBadge,
  WorkflowPipelineStepper,
  WorkflowActionToolbar,
} from '../src/components/workflow/WorkflowCustodyBadge';

type HseTabKey = 'PERMITS' | 'INCIDENTS' | 'NCR_CERTS' | 'ENVIRONMENTAL' | 'PERIODIC' | 'PLAN';
type DeleteKind = 'PERMIT' | 'INCIDENT' | 'ENVIRONMENTAL' | 'PERIODIC' | 'PLAN' | 'NCR' | 'CERT';

const loadData = <T,>(key: string, defaultValue: T): T => {
  try {
    const saved = localStorage.getItem(key);
    return saved && saved !== 'undefined' ? JSON.parse(saved) : defaultValue;
  } catch {
    return defaultValue;
  }
};

const normalizeStr = (val: unknown): string =>
  toEnglishDigits(String(val ?? ''))
    .toLowerCase()
    .replace(/ك/g, 'ک')
    .replace(/ي/g, 'ی')
    .trim();

const formatFaNum = (val: unknown): string => {
  const n = Number(val);
  return Number.isFinite(n) ? n.toLocaleString('fa-IR') : '۰';
};

class HseErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'خطای غیرمنتظره در ماژول HSE' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('HSE Workspace ErrorBoundary caught an error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 rounded-3xl p-8 text-center space-y-4 font-['Vazirmatn']"
          dir="rtl"
        >
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 flex items-center justify-center">
            <AlertTriangle size={28} />
          </div>
          <h2 className="text-lg font-black text-stone-900 dark:text-white">
            خطا در بارگذاری ماژول ایمنی، بهداشت و محیط زیست (HSE)
          </h2>
          <p className="text-xs font-bold text-stone-500 dark:text-slate-400 max-w-md mx-auto">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              window.location.reload();
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black cursor-pointer"
          >
            <RefreshCw size={15} />
            بارگذاری مجدد صفحه
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const loadProjectsFromStorage = (): Project[] => {
  const loaded = loadData<any[]>('hamyar_projects', []);
  if (Array.isArray(loaded) && loaded.length > 0) {
    const cleaned = loaded.filter(
      (p: any) =>
        p &&
        p.id !== '2' &&
        !String(p.title || '').includes('تصفیه‌خانه مرکزی') &&
        !String(p.title || '').includes('تسویه خانه مرکزی') &&
        !String(p.title || '').includes('نیایش'),
    );
    if (cleaned.length > 0) return cleaned as Project[];
  }
  const sysProjects = SystemAdminService.getProjects();
  if (Array.isArray(sysProjects) && sysProjects.length > 0) {
    return sysProjects.map(
      (p) =>
        ({
          id: p.id,
          title: p.name,
          contractNumber: p.code,
          employerName: p.employerName,
          consultantName: p.consultantName,
          contractorName: p.contractorName,
          employerOrgId: (p as any).employerOrgId,
          consultantOrgId: (p as any).consultantOrgId,
          contractorOrgId: (p as any).contractorOrgId,
          status: p.status,
          startDate: (p as any).startDate || '',
          endDate: (p as any).endDate || '',
          siteDeliveryDate: (p as any).siteDeliveryDate || '',
          contractType: (p as any).contractType || 'فهرست بهایی',
          currency: 'ریال',
          initialBudget: Number((p as any).initialBudget || 0),
          priceLists: [],
          resources: [],
          coefficients: {
            regional: 1,
            overhead: 1.3,
            contractor: 1.15,
            equipment: 1,
            others: 1,
            generalCoefficients: [],
            chapterCoefficients: [],
          },
        } as Project),
    );
  }
  return [];
};

function HseContent() {
  const [currentUser, setCurrentUser] = useState<SystemUser | null>(() => SystemAdminService.getCurrentUser());
  const [projects, setProjects] = useState<Project[]>(() => loadProjectsFromStorage());

  const accessibleProjects = useMemo(() => {
    const targetUser = currentUser || SystemAdminService.getCurrentUser();
    if (!targetUser) return projects;
    const filtered = projects.filter((p) => SystemAdminService.canUserAccessProject(p.id, targetUser));
    return filtered.length > 0 ? filtered : projects;
  }, [projects, currentUser]);

  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    const saved = localStorage.getItem('hamyar_selected_project_id');
    const initialList = loadProjectsFromStorage();
    if (saved && initialList.some((item) => String(item.id) === String(saved))) {
      return String(saved);
    }
    if (initialList.length > 0) {
      return String(initialList[0].id);
    }
    return saved || '';
  });

  useEffect(() => {
    if (
      accessibleProjects.length > 0 &&
      !accessibleProjects.some((p) => String(p.id) === String(selectedProjectId))
    ) {
      const newId = String(accessibleProjects[0].id);
      setSelectedProjectId(newId);
      localStorage.setItem('hamyar_selected_project_id', newId);
    }
  }, [accessibleProjects, selectedProjectId]);

  const handleProjectChange = (newProjectId: string) => {
    setSelectedProjectId(newProjectId);
    localStorage.setItem('hamyar_selected_project_id', newProjectId);
    window.dispatchEvent(new Event('storage'));
    window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: newProjectId } }));
  };

  // Toast State
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    if (type === 'error') appToast.error(message);
    else appToast.success(message);
    setToast(null);
  }, []);

  // Navigation & Filters
  const [activeTab, setActiveTab] = useState<HseTabKey>('PERMITS');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Data States
  const [permits, setPermits] = useState<WorkPermit[]>([]);
  const [incidents, setIncidents] = useState<IncidentReport[]>([]);
  const [environmentalReports, setEnvironmentalReports] = useState<EnvironmentalReport[]>([]);
  const [periodicReports, setPeriodicReports] = useState<WeeklyMonthlyHseReport[]>([]);
  const [hsePlans, setHsePlans] = useState<HsePlan[]>([]);
  const [hseNcrs, setHseNcrs] = useState<HseNcrAndSwoRecord[]>([]);
  const [hseCertificates, setHseCertificates] = useState<HseEquipmentAndMedicalCert[]>([]);
  const [wbsActivities, setWbsActivities] = useState<any[]>([]);
  const [hrPersonnel, setHrPersonnel] = useState<any[]>([]);

  // Unread Notifications Tracking
  const [unreadRecordIds, setUnreadRecordIds] = useState<Set<string>>(() => {
    const u = SystemAdminService.getCurrentUser();
    return u ? NotificationService.getUnreadRecordIds(u.id || u.username) : new Set();
  });

  const refreshUnreadNotifications = useCallback(() => {
    const u = SystemAdminService.getCurrentUser();
    setUnreadRecordIds(u ? NotificationService.getUnreadRecordIds(u.id || u.username) : new Set());
  }, []);

  const markDocRead = useCallback(
    (recordId?: string) => {
      if (!recordId || !currentUser) return;
      const uid = currentUser.id || currentUser.username;
      if (unreadRecordIds.has(String(recordId))) {
        NotificationService.markRecordAsRead(String(recordId), uid);
        setUnreadRecordIds((prev) => {
          const next = new Set(prev);
          next.delete(String(recordId));
          return next;
        });
      }
    },
    [currentUser, unreadRecordIds],
  );

  const refreshData = useCallback(() => {
    setPermits(HseService.getWorkPermits(selectedProjectId));
    setIncidents(HseService.getIncidentReports(selectedProjectId));
    setEnvironmentalReports(HseService.getEnvironmentalReports(selectedProjectId));
    setPeriodicReports(HseService.getPeriodicReports(selectedProjectId));
    setHsePlans(HseService.getHsePlans(selectedProjectId));
    setHseNcrs(HseService.getHseNcrs(selectedProjectId));
    setHseCertificates(HseService.getHseCertificates(selectedProjectId));

    const allWbs = loadData<any[]>('hamyar_planning_activities', []);
    setWbsActivities(
      Array.isArray(allWbs)
        ? allWbs.filter((a) => !selectedProjectId || String(a?.projectId || '') === String(selectedProjectId))
        : [],
    );

    const allHr = loadData<any[]>('hamyar_hr_personnel', []);
    setHrPersonnel(
      Array.isArray(allHr)
        ? allHr.filter(
            (p) =>
              !p?.projectId ||
              !selectedProjectId ||
              String(p.projectId) === String(selectedProjectId),
          )
        : [],
    );
    refreshUnreadNotifications();
  }, [selectedProjectId, refreshUnreadNotifications]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Global & Cross-Module Event Listeners
  useEffect(() => {
    const syncWorkspace = () => {
      setProjects(loadProjectsFromStorage());
      const usr = SystemAdminService.getCurrentUser();
      setCurrentUser(usr);
      refreshData();
    };

    const handleProjectChanged = (e?: Event) => {
      const customEvent = e as CustomEvent<{ projectId: string }>;
      const newProjId = customEvent?.detail?.projectId || localStorage.getItem('hamyar_selected_project_id');
      if (newProjId && newProjId !== selectedProjectId) {
        setSelectedProjectId(newProjId);
      }
    };

    const events = [
      'hse-records-updated',
      'permits-updated',
      'daily-reports-updated',
      'planning-updated',
      'wbs-updated',
      'hr-updated',
      'hr-personnel-updated',
      'projects-updated',
      'user-changed',
      'notification-updated',
      'hamyar_database_restored',
      'hamyar_remote_sync_completed',
      'storage',
    ];
    events.forEach((ev) => window.addEventListener(ev, syncWorkspace));
    window.addEventListener('project-changed', handleProjectChanged);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, syncWorkspace));
      window.removeEventListener('project-changed', handleProjectChanged);
    };
  }, [selectedProjectId, refreshData]);

  const currentProject = useMemo(() => {
    return (
      accessibleProjects.find((p) => String(p.id) === String(selectedProjectId)) ||
      projects.find((p) => String(p.id) === String(selectedProjectId)) ||
      accessibleProjects[0] ||
      projects[0]
    );
  }, [accessibleProjects, projects, selectedProjectId]);

  const activeCurrency = currentProject?.currency || 'ریال';

  const [highlightedRecordId, setHighlightedRecordId] = useState<string | null>(null);

  // Notification Deep-Link & Click Redirect Listener
  useEffect(() => {
    const resolveTargetTab = (recId?: string, tabHint?: string, notifTitle?: string, notifDocCode?: string): HseTabKey => {
      const upperTab = String(tabHint || '').toUpperCase();
      if (upperTab === 'INCIDENTS') return 'INCIDENTS';
      if (upperTab === 'ENVIRONMENTAL') return 'ENVIRONMENTAL';
      if (upperTab === 'PERIODIC') return 'PERIODIC';
      if (upperTab === 'PLAN') return 'PLAN';
      if (upperTab === 'NCR_CERTS' || upperTab === 'NCRS' || upperTab === 'CERTS') return 'NCR_CERTS';
      if (upperTab === 'PERMITS') return 'PERMITS';

      if (recId) {
        if (permits.some((p) => String(p.id) === String(recId))) return 'PERMITS';
        if (incidents.some((i) => String(i.id) === String(recId))) return 'INCIDENTS';
        if (hseNcrs.some((n) => String(n.id) === String(recId))) return 'NCR_CERTS';
        if (hseCertificates.some((c) => String(c.id) === String(recId))) return 'NCR_CERTS';
        if (environmentalReports.some((e) => String(e.id) === String(recId))) return 'ENVIRONMENTAL';
        if (periodicReports.some((r) => String(r.id) === String(recId))) return 'PERIODIC';
        if (hsePlans.some((p) => String(p.id) === String(recId))) return 'PLAN';
      }

      const titleStr = String(notifTitle || '');
      const codeStr = String(notifDocCode || '');
      if (titleStr.includes('حادثه') || codeStr.startsWith('INC')) return 'INCIDENTS';
      if (titleStr.includes('اخطار') || titleStr.includes('ماده ۲۱') || codeStr.startsWith('HSE-NCR') || codeStr.startsWith('SWO')) return 'NCR_CERTS';
      if (titleStr.includes('گواهی') || codeStr.startsWith('CERT')) return 'NCR_CERTS';
      if (titleStr.includes('زیست') || codeStr.startsWith('ENV')) return 'ENVIRONMENTAL';
      if (titleStr.includes('دوره‌ای') || codeStr.startsWith('REP')) return 'PERIODIC';
      if (titleStr.includes('برنامه') || titleStr.includes('Plan')) return 'PLAN';
      return 'PERMITS';
    };

    const handleGlobalClick = (e: Event) => {
      const customEvent = e as CustomEvent<any>;
      if (customEvent.detail && String(customEvent.detail.module || '').toUpperCase() === 'HSE') {
        const recId = customEvent.detail.recordId;
        if (customEvent.detail.projectId) {
          setSelectedProjectId(String(customEvent.detail.projectId));
        }
        const targetTab = resolveTargetTab(
          recId,
          customEvent.detail.tab,
          customEvent.detail.documentTitle || customEvent.detail.message,
          customEvent.detail.documentCode,
        );
        setActiveTab(targetTab);
        if (recId) {
          markDocRead(recId);
          setHighlightedRecordId(recId);
          setTimeout(() => {
            const el = document.getElementById(`record-${recId}`);
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 220);
          setTimeout(() => setHighlightedRecordId(null), 3500);
        }
      }
    };
    window.addEventListener('hamyar-notification-clicked', handleGlobalClick);

    const params = new URLSearchParams(window.location.search);
    const recId = params.get('recordId') || undefined;
    const tab = params.get('tab') || undefined;
    const projId = params.get('projectId') || undefined;
    if (projId) setSelectedProjectId(projId);

    if (recId || tab) {
      const targetTab = resolveTargetTab(recId, tab);
      setActiveTab(targetTab);
      if (recId) {
        markDocRead(recId);
        setHighlightedRecordId(recId);
        setTimeout(() => {
          const el = document.getElementById(`record-${recId}`);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 220);
      }
      setTimeout(() => {
        setHighlightedRecordId(null);
        window.history.replaceState({}, '', window.location.pathname);
      }, 3500);
    }

    return () => {
      window.removeEventListener('hamyar-notification-clicked', handleGlobalClick);
    };
  }, [permits, incidents, hseNcrs, hseCertificates, environmentalReports, periodicReports, hsePlans, markDocRead]);

  // Overall HSE Statistics
  const stats = useMemo(() => HseService.calculateHseStatistics(selectedProjectId), [
    permits,
    incidents,
    periodicReports,
    environmentalReports,
    hseNcrs,
    hseCertificates,
    selectedProjectId,
  ]);

  // Unread Counts Per Tab
  const unreadCounts = useMemo(() => {
    const countIds = (ids: string[]) => ids.filter((id) => unreadRecordIds.has(String(id))).length;
    return {
      PERMITS: countIds(permits.map((p) => p.id)),
      INCIDENTS: countIds(incidents.map((i) => i.id)),
      NCR_CERTS: countIds([...hseNcrs.map((n) => n.id), ...hseCertificates.map((c) => c.id)]),
      ENVIRONMENTAL: countIds(environmentalReports.map((e) => e.id)),
      PERIODIC: countIds(periodicReports.map((r) => r.id)),
      PLAN: countIds(hsePlans.map((p) => p.id)),
    };
  }, [permits, incidents, hseNcrs, hseCertificates, environmentalReports, periodicReports, hsePlans, unreadRecordIds]);

  // Modal States
  const [isWorkflowModalOpen, setIsWorkflowModalOpen] = useState(false);
  const [workflowTarget, setWorkflowTarget] = useState<any>(null);
  const [workflowActionType, setWorkflowActionType] = useState<WorkflowAction | null>(null);
  const [workflowAssignee, setWorkflowAssignee] = useState('');
  const [workflowComment, setWorkflowComment] = useState('');
  const [attachWorkflowSignature, setAttachWorkflowSignature] = useState(true);

  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<any>(null);

  const [officialPrintState, setOfficialPrintState] = useState<HsePrintModalInitialState | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<{
    item: any;
    type: DeleteKind;
    label: string;
  } | null>(null);

  // Create/Edit Modals for Tabs 1-5
  const [isPermitModalOpen, setIsPermitModalOpen] = useState(false);
  const [editingPermit, setEditingPermit] = useState<WorkPermit | null>(null);
  const [isPermitTypesManagerOpen, setIsPermitTypesManagerOpen] = useState(false);

  const [isIncidentModalOpen, setIsIncidentModalOpen] = useState(false);
  const [editingIncident, setEditingIncident] = useState<IncidentReport | null>(null);

  const [isEnvironmentalModalOpen, setIsEnvironmentalModalOpen] = useState(false);
  const [editingEnvironmental, setEditingEnvironmental] = useState<EnvironmentalReport | null>(null);

  const [isPeriodicModalOpen, setIsPeriodicModalOpen] = useState(false);
  const [editingPeriodic, setEditingPeriodic] = useState<WeeklyMonthlyHseReport | null>(null);

  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<HsePlan | null>(null);

  // NCR / SWO Modal State (Create & Edit)
  const [isNcrModalOpen, setIsNcrModalOpen] = useState(false);
  const [editingNcrId, setEditingNcrId] = useState<string | null>(null);
  const [ncrTitle, setNcrTitle] = useState('');
  const [ncrCategory, setNcrCategory] = useState<HseNcrCategory>('SCAFFOLD_FALL_HAZARD');
  const [ncrSeverity, setNcrSeverity] = useState<'MINOR_WARNING' | 'MAJOR_ARTICLE_21' | 'STOP_WORK_ORDER'>('MAJOR_ARTICLE_21');
  const [ncrLocation, setNcrLocation] = useState('');
  const [ncrWbsCode, setNcrWbsCode] = useState('');
  const [ncrDescription, setNcrDescription] = useState('');
  const [ncrAction, setNcrAction] = useState('');
  const [ncrDeadline, setNcrDeadline] = useState(() => getTodayShamsi());
  const [ncrSwoIssued, setNcrSwoIssued] = useState(false);
  const [ncrStoppageHours, setNcrStoppageHours] = useState<number>(0);
  const [ncrPenalty, setNcrPenalty] = useState<number>(0);
  const [ncrFormError, setNcrFormError] = useState('');

  // Equipment & Medical Certificate Modal State (Create & Edit)
  const [isCertModalOpen, setIsCertModalOpen] = useState(false);
  const [editingCertId, setEditingCertId] = useState<string | null>(null);
  const [certType, setCertType] = useState<HseCertType>('CRANE_LIFTING_THIRD_PARTY');
  const [certPersonnelId, setCertPersonnelId] = useState('');
  const [certSubject, setCertSubject] = useState('');
  const [certIssuer, setCertIssuer] = useState('');
  const [certIssueDate, setCertIssueDate] = useState(() => getTodayShamsi());
  const [certExpiryDate, setCertExpiryDate] = useState(() => getTodayShamsi());
  const [certSpec, setCertSpec] = useState('');
  const [certRejected, setCertRejected] = useState(false);
  const [certNotes, setCertNotes] = useState('');
  const [certFormError, setCertFormError] = useState('');

  // Permissions & Organization Context
  const isSystemAdmin = currentUser?.role === 'SYSTEM_ADMIN';
  const userOrgType = useMemo(
    () => (currentUser?.orgId ? SystemAdminService.getOrganization(currentUser.orgId)?.type : undefined),
    [currentUser],
  );
  const canCreate =
    isSystemAdmin ||
    (currentUser ? SystemAdminService.checkPermission(currentUser.id, ModuleId.HSE, 'create') : false);
  const canApproveHse =
    isSystemAdmin ||
    (currentUser ? SystemAdminService.checkPermission(currentUser.id, ModuleId.HSE, 'approve') : false);

  // Filtered Lists (Null-Safe across all 6 tabs)
  const filteredPermits = useMemo(() => {
    const q = normalizeStr(searchQuery);
    return permits.filter((p) => {
      const matchSearch =
        !q ||
        normalizeStr(p.permitNumber).includes(q) ||
        normalizeStr(p.location).includes(q) ||
        normalizeStr(p.description).includes(q) ||
        normalizeStr(p.wbsCode).includes(q) ||
        normalizeStr(HseService.getPermitTypeLabel(p.permitType)).includes(q);
      const matchStatus = statusFilter === 'ALL' || p.workflowStatus === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [permits, searchQuery, statusFilter]);

  const filteredIncidents = useMemo(() => {
    const q = normalizeStr(searchQuery);
    return incidents.filter((i) => {
      const matchSearch =
        !q ||
        normalizeStr(i.incidentNumber).includes(q) ||
        normalizeStr(i.title).includes(q) ||
        normalizeStr(i.location || i.exactLocation).includes(q) ||
        normalizeStr(i.wbsCode).includes(q) ||
        normalizeStr(INCIDENT_TYPE_LABELS[i.incidentType] || i.incidentType).includes(q);
      const matchStatus = statusFilter === 'ALL' || i.workflowStatus === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [incidents, searchQuery, statusFilter]);

  const filteredEnvironmental = useMemo(() => {
    const q = normalizeStr(searchQuery);
    return environmentalReports.filter((e) => {
      const matchSearch =
        !q ||
        normalizeStr(e.reportNumber).includes(q) ||
        normalizeStr(e.title).includes(q) ||
        normalizeStr(e.location).includes(q) ||
        normalizeStr(ENVIRONMENTAL_ASPECT_LABELS[e.aspect] || e.aspect).includes(q);
      const matchStatus = statusFilter === 'ALL' || e.workflowStatus === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [environmentalReports, searchQuery, statusFilter]);

  const filteredPeriodic = useMemo(() => {
    const q = normalizeStr(searchQuery);
    return periodicReports.filter((r) => {
      const matchSearch =
        !q ||
        normalizeStr(r.reportNumber).includes(q) ||
        normalizeStr(r.periodName).includes(q) ||
        normalizeStr(r.summary).includes(q) ||
        normalizeStr(r.periodStart || r.startDate).includes(q) ||
        normalizeStr(r.periodEnd || r.endDate).includes(q);
      const matchStatus = statusFilter === 'ALL' || r.workflowStatus === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [periodicReports, searchQuery, statusFilter]);

  const filteredPlans = useMemo(() => {
    const q = normalizeStr(searchQuery);
    return hsePlans.filter((plan) => {
      const matchSearch =
        !q ||
        normalizeStr(plan.planNumber).includes(q) ||
        normalizeStr(plan.title).includes(q) ||
        normalizeStr(plan.policyStatement).includes(q);
      const matchStatus = statusFilter === 'ALL' || plan.workflowStatus === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [hsePlans, searchQuery, statusFilter]);

  const filteredHseNcrs = useMemo(() => {
    const q = normalizeStr(searchQuery);
    return hseNcrs.filter((n) => {
      const matchSearch =
        !q ||
        normalizeStr(n.ncrNumber).includes(q) ||
        normalizeStr(n.title).includes(q) ||
        normalizeStr(n.location).includes(q) ||
        normalizeStr(n.wbsCode).includes(q) ||
        normalizeStr(HSE_NCR_CATEGORY_LABELS[n.category] || n.category).includes(q);
      const matchStatus =
        statusFilter === 'ALL' || (n.workflowStatus || WorkflowStatus.DRAFT) === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [hseNcrs, searchQuery, statusFilter]);

  const filteredHseCertificates = useMemo(() => {
    const q = normalizeStr(searchQuery);
    return hseCertificates.filter((c) => {
      const matchSearch =
        !q ||
        normalizeStr(c.certNumber).includes(q) ||
        normalizeStr(c.subjectName).includes(q) ||
        normalizeStr(c.issuerOrganization).includes(q) ||
        normalizeStr(c.resistanceOhmOrCapacity).includes(q) ||
        normalizeStr(HSE_CERT_TYPE_LABELS[c.certType] || c.certType).includes(q);
      return matchSearch;
    });
  }, [hseCertificates, searchQuery]);

  // Workspace input bundle for Official HSE Print Engine
  const hseWorkspaceInput: HseWorkspaceInput = useMemo(
    () => ({
      allPermits: permits,
      filteredPermits,
      allIncidents: incidents,
      filteredIncidents,
      allEnvironmental: environmentalReports,
      filteredEnvironmental,
      allPeriodic: periodicReports,
      filteredPeriodic,
      allPlans: hsePlans,
      filteredPlans,
      allNcrs: hseNcrs,
      filteredNcrs: filteredHseNcrs,
      allCerts: hseCertificates,
      filteredCerts: filteredHseCertificates,
    }),
    [
      permits,
      filteredPermits,
      incidents,
      filteredIncidents,
      environmentalReports,
      filteredEnvironmental,
      periodicReports,
      filteredPeriodic,
      hsePlans,
      filteredPlans,
      hseNcrs,
      filteredHseNcrs,
      hseCertificates,
      filteredHseCertificates,
    ],
  );

  const hasActiveFilters = Boolean(searchQuery.trim() || statusFilter !== 'ALL');
  const activeFiltersSummary = [
    searchQuery.trim() ? `جستجو: «${searchQuery.trim()}»` : '',
    statusFilter !== 'ALL' ? `وضعیت: ${WorkflowService.getStatusLabel(statusFilter as WorkflowStatus)}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  // Workflow Handlers
  const handleOpenWorkflowModal = (item: any, action: WorkflowAction) => {
    markDocRead(item?.id);
    setWorkflowTarget(item);
    setWorkflowActionType(action);
    const resolution = WorkflowService.getEligibleRecipientsForAction(
      item,
      action,
      currentUser,
      selectedProjectId,
    );
    setWorkflowAssignee(resolution.defaultAssigneeId);
    setWorkflowComment('');
    setAttachWorkflowSignature(true);
    setIsWorkflowModalOpen(true);
  };

  const handleConfirmWorkflow = () => {
    if (!workflowTarget || !workflowActionType || !currentUser) {
      showToast('اطلاعات کاربر یا سند برای اجرای گردش کار کامل نیست.', 'error');
      return;
    }

    try {
      const resolvedTargetOrg = WorkflowService.resolveTargetOrgForAction(
        workflowTarget,
        workflowActionType,
        currentUser,
        selectedProjectId,
      );
      const targetOrgId = resolvedTargetOrg?.id;

      const updated = WorkflowService.performAction(workflowTarget, workflowActionType, currentUser, {
        comment: workflowComment,
        assigneeId: workflowAssignee || undefined,
        targetOrgId,
        attachSignature: attachWorkflowSignature,
      });

      if ('permitType' in workflowTarget) {
        HseService.saveWorkPermit(updated as WorkPermit);
      } else if ('incidentType' in workflowTarget) {
        HseService.saveIncidentReport(updated as IncidentReport);
      } else if ('aspect' in workflowTarget || 'environmentalAspect' in workflowTarget) {
        HseService.saveEnvironmentalReport(updated as EnvironmentalReport);
      } else if ('kpiStats' in workflowTarget) {
        HseService.savePeriodicReport(updated as WeeklyMonthlyHseReport);
      } else if ('policyStatement' in workflowTarget || 'hsePolicy' in workflowTarget) {
        HseService.saveHsePlan(updated as HsePlan);
      } else if ('ncrNumber' in workflowTarget) {
        const nextNcr = { ...(updated as HseNcrAndSwoRecord) };
        if (workflowActionType === 'FINAL_APPROVE') {
          nextNcr.status = 'CLOSED';
          nextNcr.stopWorkOrderIssued = false;
          nextNcr.closedBy = formatUserDisplayFormal(currentUser) || currentUser.fullName;
          nextNcr.closedDate = getTodayShamsi();
        } else if (workflowActionType === 'APPROVE' && nextNcr.status === 'OPEN') {
          nextNcr.status = 'RECTIFIED_PENDING_INSPECTION';
          nextNcr.rectifiedBy = formatUserDisplayFormal(currentUser) || currentUser.fullName;
          nextNcr.rectifiedDate = getTodayShamsi();
        } else if (workflowActionType === 'REJECT' || workflowActionType === 'RETURN_TO_CONTRACTOR') {
          nextNcr.status = 'OPEN';
        }
        HseService.saveHseNcr(nextNcr);
      }

      setIsWorkflowModalOpen(false);
      setWorkflowTarget(null);
      setWorkflowActionType(null);
      refreshData();
      showToast(
        `اقدام «${WorkflowService.getActionLabel(workflowActionType, userOrgType, currentUser.id)}» با موفقیت ثبت شد.`,
        'success',
      );
    } catch (e: any) {
      showToast(e?.message || 'خطا در اجرای گردش کار سند', 'error');
    }
  };

  const handleOpenHistory = (item: any) => {
    markDocRead(item?.id);
    setHistoryTarget(item);
    setIsHistoryModalOpen(true);
  };

  const handleOpenOfficialPrint = (kind: HseReportKind, targetId?: string, useActiveFilters = true) => {
    if (targetId) markDocRead(targetId);
    setOfficialPrintState({ kind, targetId, useActiveFilters });
  };

  const openActiveRegisterPrint = () => {
    const tabMap: Record<HseTabKey, HseReportKind> = {
      PERMITS: 'PERMIT_REGISTER',
      INCIDENTS: 'INCIDENT_REGISTER',
      NCR_CERTS: 'NCR_CERT_REGISTER',
      ENVIRONMENTAL: 'ENV_REGISTER',
      PERIODIC: 'EXECUTIVE_HSE_DOSSIER',
      PLAN: 'EXECUTIVE_HSE_DOSSIER',
    };
    setOfficialPrintState({ kind: tabMap[activeTab], useActiveFilters: true });
  };

  // Delete Handlers (Strict DeleteModal + Cascade Deletion)
  const requestDelete = (item: any, type: DeleteKind, label: string) => {
    setDeleteTarget({ item, type, label });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const { item, type, label } = deleteTarget;
    switch (type) {
      case 'PERMIT':
        HseService.deleteWorkPermit(item.id);
        break;
      case 'INCIDENT':
        HseService.deleteIncidentReport(item.id);
        break;
      case 'ENVIRONMENTAL':
        HseService.deleteEnvironmentalReport(item.id);
        break;
      case 'PERIODIC':
        HseService.deletePeriodicReport(item.id);
        break;
      case 'PLAN':
        HseService.deleteHsePlan(item.id);
        break;
      case 'NCR':
        HseService.deleteHseNcr(item.id);
        break;
      case 'CERT':
        HseService.deleteHseCertificate(item.id);
        break;
    }
    setDeleteTarget(null);
    refreshData();
    showToast(`سند «${label}» با موفقیت حذف و محاسبات مرتبط به‌روزرسانی شد.`, 'success');
  };

  // NCR Modal Open / Reset / Save
  const openNcrModal = (ncr?: HseNcrAndSwoRecord) => {
    setNcrFormError('');
    if (ncr) {
      markDocRead(ncr.id);
      setEditingNcrId(ncr.id);
      setNcrTitle(ncr.title || '');
      setNcrCategory(ncr.category || 'SCAFFOLD_FALL_HAZARD');
      setNcrSeverity(ncr.severity || 'MAJOR_ARTICLE_21');
      setNcrLocation(ncr.location || '');
      setNcrWbsCode(ncr.wbsCode || '');
      setNcrDescription(ncr.description || '');
      setNcrAction(ncr.correctiveActionRequired || '');
      setNcrDeadline(toEnglishDigits(ncr.deadlineDate || getTodayShamsi()));
      setNcrSwoIssued(Boolean(ncr.stopWorkOrderIssued));
      setNcrStoppageHours(Number(ncr.stoppageHours || 0));
      setNcrPenalty(Number(ncr.financialPenaltyAmount || 0));
    } else {
      setEditingNcrId(null);
      setNcrTitle('');
      setNcrCategory('SCAFFOLD_FALL_HAZARD');
      setNcrSeverity('MAJOR_ARTICLE_21');
      setNcrLocation('');
      setNcrWbsCode('');
      setNcrDescription('');
      setNcrAction('');
      setNcrDeadline(getTodayShamsi());
      setNcrSwoIssued(false);
      setNcrStoppageHours(0);
      setNcrPenalty(0);
    }
    setIsNcrModalOpen(true);
  };

  const handleSaveNcr = () => {
    if (!ncrTitle.trim()) {
      setNcrFormError('عنوان اخطاریه / عدم انطباق ایمنی الزامی است.');
      return;
    }
    if (!ncrLocation.trim()) {
      setNcrFormError('موقعیت / زون کارگاهی را وارد کنید.');
      return;
    }

    const existing = editingNcrId ? hseNcrs.find((n) => n.id === editingNcrId) : undefined;
    const matchedAct = wbsActivities.find((a) => String(a.code) === String(ncrWbsCode));
    const actorOrgId = currentUser?.orgId || currentProject?.contractorOrgId || 'org-contractor';
    const actorDisplay = currentUser ? formatUserDisplayFormal(currentUser) : 'افسر ارشد HSE';
    const nowTs = Date.now();
    const today = getTodayShamsi();

    const record: HseNcrAndSwoRecord = {
      ...(existing || {}),
      id: existing?.id || `hse_ncr_${nowTs}`,
      projectId: selectedProjectId,
      ncrNumber: existing?.ncrNumber || `HSE-NCR-${nowTs.toString().slice(-5)}`,
      date: existing?.date ? toEnglishDigits(existing.date) : today,
      category: ncrCategory,
      severity: ncrSwoIssued ? 'STOP_WORK_ORDER' : ncrSeverity,
      title: ncrTitle.trim(),
      location: ncrLocation.trim(),
      wbsCode: ncrWbsCode || undefined,
      wbsTitle: matchedAct?.title || existing?.wbsTitle,
      clauseRef: 'ماده ۲۱ شرایط عمومی پیمان و مبحث ۱۲ مقررات ملی ساختمان',
      description: ncrDescription.trim() || ncrTitle.trim(),
      correctiveActionRequired: ncrAction.trim() || 'رفع کامل نقص ایمنی و اخذ تاییدیه واحد HSE',
      deadlineDate: toEnglishDigits(ncrDeadline || today),
      stopWorkOrderIssued: ncrSwoIssued,
      stoppageHours: Number(ncrStoppageHours) || 0,
      financialPenaltyAmount: Number(ncrPenalty) || 0,
      status: existing?.status || 'OPEN',
      issuedBy: existing?.issuedBy || actorDisplay,
      workflowStatus: existing?.workflowStatus || WorkflowStatus.DRAFT,
      workflowHistory: [
        ...(Array.isArray(existing?.workflowHistory) ? existing.workflowHistory : []),
        {
          id: Math.random().toString(36).slice(2, 11),
          timestamp: nowTs,
          action: existing ? 'EDIT' : 'CREATE',
          toStatus: existing?.workflowStatus || WorkflowStatus.DRAFT,
          actorUserId: currentUser?.id || '',
          actorName: actorDisplay,
          actorOrgId,
          comment: existing ? 'ویرایش مشخصات اخطاریه ماده ۲۱' : 'صدور و ثبت اولیه اخطار ایمنی ماده ۲۱',
        },
      ],
      createdById: existing?.createdById || currentUser?.id,
      creatorName: existing?.creatorName || actorDisplay,
      ownerOrgId: existing?.ownerOrgId || actorOrgId,
      currentOrgId: existing?.currentOrgId || actorOrgId,
      module: 'hse',
    };

    HseService.saveHseNcr(record);
    setIsNcrModalOpen(false);
    refreshData();
    showToast(
      editingNcrId ? `اخطاریه ${record.ncrNumber} با موفقیت ویرایش شد.` : `اخطاریه ${record.ncrNumber} ثبت گردید.`,
      'success',
    );
  };

  const handleToggleNcrLifecycle = (ncr: HseNcrAndSwoRecord) => {
    markDocRead(ncr.id);
    const actorDisplay = currentUser ? formatUserDisplayFormal(currentUser) : 'افسر HSE';
    const today = getTodayShamsi();

    let updated: HseNcrAndSwoRecord;
    if (ncr.status === 'OPEN') {
      updated = {
        ...ncr,
        status: 'RECTIFIED_PENDING_INSPECTION',
        rectifiedBy: actorDisplay,
        rectifiedDate: today,
      };
      showToast(`رفع نقص اخطار ${ncr.ncrNumber} ثبت شد و در انتظار بازرسی و تایید نهایی است.`, 'success');
    } else if (ncr.status === 'RECTIFIED_PENDING_INSPECTION') {
      if (!canApproveHse && !isSystemAdmin) {
        showToast('تایید نهایی و بستن اخطاریه فقط توسط تاییدکننده مجاز HSE یا مدیر کل امکان‌پذیر است.', 'error');
        return;
      }
      updated = {
        ...ncr,
        status: 'CLOSED',
        stopWorkOrderIssued: false,
        closedBy: actorDisplay,
        closedDate: today,
      };
      showToast(`اخطار ${ncr.ncrNumber} پس از بازرسی بسته شد و مانع WBS آزاد گردید.`, 'success');
    } else {
      if (!canApproveHse && !isSystemAdmin) {
        showToast('بازگشایی پرونده بسته‌شده فقط توسط تاییدکننده مجاز امکان‌پذیر است.', 'error');
        return;
      }
      updated = {
        ...ncr,
        status: 'OPEN',
        closedBy: undefined,
        closedDate: undefined,
      };
      showToast(`پرونده اخطار ${ncr.ncrNumber} بازگشایی شد.`, 'success');
    }
    HseService.saveHseNcr(updated);
    refreshData();
  };

  // Certificate Modal Open / Reset / Save
  const openCertModal = (cert?: HseEquipmentAndMedicalCert) => {
    setCertFormError('');
    if (cert) {
      markDocRead(cert.id);
      setEditingCertId(cert.id);
      setCertType(cert.certType || 'CRANE_LIFTING_THIRD_PARTY');
      setCertPersonnelId(cert.personnelId || '');
      setCertSubject(cert.subjectName || '');
      setCertIssuer(cert.issuerOrganization || '');
      setCertIssueDate(toEnglishDigits(cert.issueDate || getTodayShamsi()));
      setCertExpiryDate(toEnglishDigits(cert.expiryDate || getTodayShamsi()));
      setCertSpec(cert.resistanceOhmOrCapacity || '');
      setCertRejected(cert.status === 'REJECTED');
      setCertNotes(cert.notes || '');
    } else {
      setEditingCertId(null);
      setCertType('CRANE_LIFTING_THIRD_PARTY');
      setCertPersonnelId('');
      setCertSubject('');
      setCertIssuer('');
      setCertIssueDate(getTodayShamsi());
      setCertExpiryDate(getTodayShamsi());
      setCertSpec('');
      setCertRejected(false);
      setCertNotes('');
    }
    setIsCertModalOpen(true);
  };

  const handleSaveCert = () => {
    if (!certSubject.trim()) {
      setCertFormError('نام تجهیز، اپراتور یا زون مورد بازرسی الزامی است.');
      return;
    }
    if (!certExpiryDate.trim()) {
      setCertFormError('تاریخ انقضای گواهینامه را مشخص کنید.');
      return;
    }

    const existing = editingCertId ? hseCertificates.find((c) => c.id === editingCertId) : undefined;
    const nowTs = Date.now();
    const record: HseEquipmentAndMedicalCert = {
      ...(existing || {}),
      id: existing?.id || `hse_cert_${nowTs}`,
      projectId: selectedProjectId,
      certNumber: existing?.certNumber || `CERT-${nowTs.toString().slice(-5)}`,
      certType,
      subjectName: certSubject.trim(),
      personnelId: certPersonnelId || undefined,
      issuerOrganization: certIssuer.trim() || 'مرجع ذی‌صلاح وزارت کار',
      issueDate: toEnglishDigits(certIssueDate || getTodayShamsi()),
      expiryDate: toEnglishDigits(certExpiryDate),
      resistanceOhmOrCapacity: certSpec.trim() || undefined,
      status: certRejected ? 'REJECTED' : 'VALID',
      notes: certNotes.trim() || undefined,
      createdById: existing?.createdById || currentUser?.id,
      ownerOrgId: existing?.ownerOrgId || currentUser?.orgId || currentProject?.contractorOrgId,
      module: 'hse',
    };

    HseService.saveHseCertificate(record);
    setIsCertModalOpen(false);
    refreshData();
    showToast(
      editingCertId ? `گواهینامه ${record.certNumber} به‌روزرسانی شد.` : `گواهینامه ${record.certNumber} ثبت گردید.`,
      'success',
    );
  };

  // Governance Narrative per Contract Type
  const contractNorm = normalizeStr(currentProject?.contractType).toUpperCase();
  const governanceNarrative = contractNorm.includes('مدیریت') || contractNorm.includes('COST_PLUS')
    ? 'در قرارداد پیمان مدیریت (Cost-Plus): هزینه‌های تجهیز ایمنی کارگاه، PPE و طب کار با تایید دستگاه نظارت جزء هزینه‌های قابل قبول پیمان است.'
    : contractNorm.includes('EPC') || contractNorm.includes('سرجمع') || contractNorm.includes('LUMP_SUM')
    ? 'در قرارداد EPC / سرجمع: پیمانکار مسئولیت کامل ایمنی طراحی (HAZOP)، تدارکات و اجرا را بر عهده دارد و صدور دستور توقف کار (SWO) پرداخت مرحله‌ای مرتبط را مسدود می‌نماید.'
    : 'طبق ماده ۲۱ شرایط عمومی پیمان (نشریه ۴۳۱۱): حفاظت از جان و مال کارگران و اشخاص ثالث بر عهده پیمانکار است و در صورت عدم رفع نواقص ایمنی، کارفرما راساً اقدام و هزینه را به اضافه ۱۵٪ از مطالبات کسر می‌نماید.';

  // Reusable Action Cell Helper (Workflow + History + Official Print + Edit + Delete)
  const renderDocActions = (doc: any, deleteKind: DeleteKind, docTitle: string, singleKind: HseReportKind, onEdit: () => void) => {
    const actions = currentUser ? WorkflowService.getAvailableActions(doc, currentUser, userOrgType) : [];
    const allowEdit = currentUser ? WorkflowService.canEdit(doc, currentUser) : false;
    const allowDelete = isSystemAdmin || (currentUser ? WorkflowService.canDelete(doc, currentUser) : false);

    return (
      <div className="flex flex-col items-center justify-center gap-1">
        <div className="flex items-center justify-center gap-1 flex-wrap">
          <WorkflowPipelineStepper item={doc} mode="mini" />
          <WorkflowCustodyBadge
            item={doc}
            currentUser={currentUser}
            userOrgType={userOrgType}
            showOnlyWhenLockedOrAssigned
            compact
          />
        </div>
        <div className="flex items-center justify-center gap-1.5 flex-wrap">
          <WorkflowActionToolbar
            item={doc}
            currentUser={currentUser}
            userOrgType={userOrgType}
            onAction={(target, act) => handleOpenWorkflowModal(target, act)}
          />

        <button
          type="button"
          onClick={() => handleOpenHistory(doc)}
          title="تاریخچه گردش کار و امضاها"
          className="p-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-600 dark:text-slate-300 rounded-lg transition-colors cursor-pointer"
        >
          <History size={14} />
        </button>

        <button
          type="button"
          onClick={() => handleOpenOfficialPrint(singleKind, doc.id, false)}
          title="چاپ رسمی و پیش‌نمایش سند (A4)"
          className="p-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-amber-100 hover:text-amber-800 dark:hover:bg-slate-700 text-stone-600 dark:text-slate-300 rounded-lg transition-colors cursor-pointer"
        >
          <Printer size={14} />
        </button>

        {allowEdit && (
          <button
            type="button"
            onClick={() => {
              markDocRead(doc.id);
              onEdit();
            }}
            title="ویرایش"
            className="p-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-slate-700 text-amber-600 rounded-lg transition-colors cursor-pointer"
          >
            <Edit3 size={14} />
          </button>
        )}

        {allowDelete && (
          <button
            type="button"
            onClick={() => requestDelete(doc, deleteKind, docTitle)}
            title="حذف سند"
            className="p-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-rose-100 text-rose-600 rounded-lg transition-colors cursor-pointer"
          >
            <Trash2 size={14} />
          </button>
        )}
        </div>
      </div>
    );
  };

  const renderUnreadMarker = (id: string) =>
    unreadRecordIds.has(String(id)) ? (
      <span
        className="inline-flex items-center gap-1 mr-1.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[9px] font-black border border-amber-300/70"
        title="اعلان جدید خوانده‌نشده"
      >
        <Bell size={9} />
        جدید
      </span>
    ) : null;

  const renderCertStatusBadge = (cert: HseEquipmentAndMedicalCert) => {
    const liveStatus = HseService.getCertificateValidityStatus(cert);
    if (liveStatus === 'REJECTED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-700 text-white text-[10px] font-black">
          <X size={11} />
          <span>مردود / ابطال</span>
        </span>
      );
    }
    if (liveStatus === 'EXPIRED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-300/70 text-[10px] font-black">
          <X size={11} />
          <span>منقضی‌شده</span>
        </span>
      );
    }
    if (liveStatus === 'EXPIRING_SOON') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300/70 text-[10px] font-black">
          <AlertTriangle size={11} />
          <span>نزدیک انقضا</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 text-[10px] font-black">
        <Check size={11} />
        <span>معتبر</span>
      </span>
    );
  };

  const validCertCount = useMemo(
    () => hseCertificates.filter((c) => HseService.getCertificateValidityStatus(c) === 'VALID').length,
    [hseCertificates],
  );
  const expiredOrWarningCertCount = useMemo(
    () =>
      hseCertificates.filter((c) => {
        const s = HseService.getCertificateValidityStatus(c);
        return s === 'EXPIRED' || s === 'EXPIRING_SOON';
      }).length,
    [hseCertificates],
  );

  return (
    <div className="space-y-6 animate-fadeIn font-['Vazirmatn'] text-right" dir="rtl">
      {/* Toast Notification Banner */}
      {toast && (
        <div className="fixed bottom-5 left-5 z-[250] max-w-md animate-fadeIn">
          <div
            className={`px-4 py-3 rounded-2xl shadow-xl border flex items-center gap-3 text-xs font-black ${
              toast.type === 'error'
                ? 'bg-rose-600 text-white border-rose-700'
                : 'bg-stone-900 dark:bg-emerald-700 text-white border-stone-700 dark:border-emerald-600'
            }`}
          >
            {toast.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
            <span className="flex-1 leading-relaxed">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 hover:bg-white/15 rounded-lg cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Top Banner Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white dark:bg-slate-900 p-6 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center font-black border border-amber-500/20 shadow-xs">
            <ShieldAlert size={30} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl md:text-2xl font-black text-stone-900 dark:text-white tracking-tight">
                مدیریت بهداشت، ایمنی و محیط زیست (HSE)
              </h1>
              <span className="px-2.5 py-0.5 bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 rounded-lg text-[11px] font-black">
                استاندارد ISO 45001 & 14001
              </span>
            </div>
            <p className="text-stone-500 dark:text-slate-400 text-xs md:text-sm font-bold mt-1.5 flex items-center gap-2">
              <ShieldCheck size={15} className="text-emerald-600 shrink-0" />
              صدور مجوزهای کار (PTW)، حوادث کارگاهی، اخطاریه ماده ۲۱، محیط زیست، گزارشات دوره‌ای و برنامه جامع HSE
            </p>
          </div>
        </div>

        {/* Actions & Project Selector */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleOpenOfficialPrint('EXECUTIVE_HSE_DOSSIER', undefined, true)}
            className="flex items-center gap-2 px-4 py-2.5 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-2xl text-xs font-black shadow-sm transition-all cursor-pointer"
            title="پیش‌نمایش، تنظیمات و چاپ رسمی کارنامه جامع HSE با امضاهای سه‌جانبه"
          >
            <Printer size={16} />
            <span>گزارش رسمی و کارنامه HSE</span>
          </button>

          <button
            type="button"
            onClick={openActiveRegisterPrint}
            className="flex items-center gap-1.5 px-3.5 py-2.5 bg-stone-100 hover:bg-stone-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 border border-stone-200 dark:border-slate-700 rounded-2xl text-xs font-black shadow-xs transition-all cursor-pointer"
            title="چاپ دفتر ثبت تب فعال"
          >
            <Printer size={15} className="text-amber-600" />
            <span>چاپ دفتر تب فعال</span>
          </button>

          {/* Project Selector */}
          <div className="flex items-center gap-2 bg-stone-50 dark:bg-slate-800 p-2.5 rounded-2xl border border-stone-200 dark:border-slate-700 shadow-xs">
            <Building2 size={18} className="text-amber-600 mr-1 shrink-0" />
            <span className="text-xs font-bold text-stone-500 dark:text-slate-400 shrink-0">پروژه:</span>
            <select
              value={selectedProjectId}
              onChange={(e) => handleProjectChange(e.target.value)}
              className="bg-transparent text-xs font-black text-stone-900 dark:text-white outline-none cursor-pointer pl-3 max-w-[220px] md:max-w-[320px] truncate"
            >
              {(accessibleProjects.length > 0 ? accessibleProjects : projects).length === 0 ? (
                <option value="" className="bg-white dark:bg-slate-900 text-stone-900 dark:text-white">
                  هیچ پروژه‌ای یافت نشد
                </option>
              ) : (
                (accessibleProjects.length > 0 ? accessibleProjects : projects).map((p) => (
                  <option key={p.id} value={p.id} className="bg-white dark:bg-slate-900 text-stone-900 dark:text-white font-bold">
                    {p.title} {p.contractNumber ? `(${p.contractNumber})` : ''}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      </div>

      {/* PMO & 4-Contract-Type HSE Governance Bar */}
      <div className="bg-gradient-to-r from-slate-900 via-stone-900 to-slate-900 text-white p-4 rounded-3xl border border-amber-500/30 shadow-md flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 text-xs">
        <div className="flex items-start sm:items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center shrink-0 font-black">
            <HardHat size={20} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-black text-amber-400">
                حاکمیت یکپارچه HSE و ماده ۲۱ شرایط عمومی پیمان ({currentProject?.contractType || 'فهرست بهایی'}):
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-mono">
                مبحث ۱۲ مقررات ملی + آیین‌نامه وزارت کار
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-1 font-bold leading-relaxed">{governanceNarrative}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/10 flex items-center gap-1.5">
            <Activity size={14} className="text-emerald-400" />
            <span className="text-[11px] font-bold">آموزش TBM:</span>
            <span className="font-mono font-black text-emerald-400 tabular-nums">
              {formatFaNum(stats.tbmSessionsCount)} جلسه ({formatFaNum(stats.tbmAttendeesCount)} نفر)
            </span>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('NCR_CERTS')}
            className={`px-3 py-1.5 rounded-xl border flex items-center gap-1.5 cursor-pointer transition-all ${
              stats.activeSwoCount > 0
                ? 'bg-rose-600/30 border-rose-500 text-rose-200'
                : 'bg-white/10 border-white/10 text-amber-300 hover:bg-white/15'
            }`}
          >
            <AlertTriangle size={14} />
            <span className="text-[11px] font-black tabular-nums">
              اخطار ماده ۲۱ / توقف کار: {formatFaNum(stats.openHseNcrCount)} باز ({formatFaNum(stats.activeSwoCount)} SWO)
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('NCR_CERTS')}
            className={`px-3 py-1.5 rounded-xl border flex items-center gap-1.5 cursor-pointer transition-all ${
              expiredOrWarningCertCount > 0
                ? 'bg-amber-600/30 border-amber-400 text-amber-200'
                : 'bg-white/10 hover:bg-white/15 border-white/10 text-sky-300'
            }`}
          >
            <ShieldCheck size={14} />
            <span className="text-[11px] font-black tabular-nums">
              گواهی تجهیزات و طب کار: {formatFaNum(validCertCount)} معتبر
              {expiredOrWarningCertCount > 0 ? ` (${formatFaNum(expiredOrWarningCertCount)} هشدار)` : ''}
            </span>
          </button>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-stone-400 dark:text-slate-500 text-xs font-black block">
              نفر-ساعت ایمن (از گزارشات روزانه)
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-mono font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatFaNum(stats.safeManHours)}
              </span>
              <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-md tabular-nums">
                {formatFaNum(stats.safeDaysCount)} روز ایمن
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-stone-500 font-mono font-bold tabular-nums">
              <span>LTIFR: {stats.ltifr}</span>
              <span>|</span>
              <span>LTISR: {stats.ltisr}</span>
              <span>|</span>
              <span>TRIR: {stats.trir}</span>
            </div>
          </div>
          <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 rounded-2xl flex items-center justify-center border border-emerald-100 dark:border-emerald-800 shrink-0">
            <ShieldCheck size={24} />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-stone-400 dark:text-slate-500 text-xs font-black block">مجوزهای کار ایمن (PTW)</span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-mono font-black text-amber-600 dark:text-amber-400 tabular-nums">
                {formatFaNum(stats.activePermitsCount)}
              </span>
              <span className="text-[10px] font-black text-stone-500 bg-stone-100 dark:bg-slate-800 px-2 py-0.5 rounded-md tabular-nums">
                از مجموع {formatFaNum(permits.length)}
              </span>
            </div>
            <span className="text-[11px] text-stone-500 font-bold block">
              همگام با دفتر فنی، اجرا و WBS
            </span>
          </div>
          <div className="w-12 h-12 bg-amber-50 dark:bg-amber-950/40 text-amber-600 rounded-2xl flex items-center justify-center border border-amber-100 dark:border-amber-800 shrink-0">
            <Flame size={24} />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-stone-400 dark:text-slate-500 text-xs font-black block">حوادث، شبه‌حوادث و توقف کار</span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-mono font-black text-stone-900 dark:text-white tabular-nums">
                {formatFaNum(incidents.length)}
              </span>
              <span className="text-[10px] font-black text-rose-600 bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 rounded-md tabular-nums">
                {formatFaNum(stats.openIncidentsCount)} باز | {formatFaNum(stats.lostWorkDays)} روز تلف‌شده
              </span>
            </div>
            <span className="text-[11px] text-stone-500 font-bold block tabular-nums">
              اخطار ماده ۲۱ باز: {formatFaNum(stats.openHseNcrCount)} مورد
            </span>
          </div>
          <div className="w-12 h-12 bg-rose-50 dark:bg-rose-950/40 text-rose-600 rounded-2xl flex items-center justify-center border border-rose-100 dark:border-rose-800 shrink-0">
            <AlertTriangle size={24} />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-stone-400 dark:text-slate-500 text-xs font-black block">پایش محیط زیست (ISO 14001)</span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-mono font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatFaNum(environmentalReports.length)}
              </span>
              <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-md tabular-nums">
                {formatFaNum(stats.environmentalComplianceRate)}٪ انطباق واقعی
              </span>
            </div>
            <span className="text-[11px] text-stone-500 font-bold block">
              کنترل پسماند، گرد و غبار، صدا و پساب
            </span>
          </div>
          <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 rounded-2xl flex items-center justify-center border border-emerald-100 dark:border-emerald-800 shrink-0">
            <Trees size={24} />
          </div>
        </div>
      </div>

      {/* Module Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-stone-200 dark:border-slate-800 pb-2 overflow-x-auto">
        {(
          [
            { key: 'PERMITS', label: 'مجوزهای کار ایمن (PTW)', count: permits.length, unread: unreadCounts.PERMITS, icon: Flame, activeClass: 'bg-amber-600 text-white shadow-md' },
            { key: 'INCIDENTS', label: 'حوادث و گزارش ۴۸ ساعته', count: incidents.length, unread: unreadCounts.INCIDENTS, icon: AlertTriangle, activeClass: 'bg-amber-600 text-white shadow-md' },
            { key: 'NCR_CERTS', label: 'اخطار ماده ۲۱ (NCR/SWO) و گواهی ماده ۹۲', count: hseNcrs.length + hseCertificates.length, unread: unreadCounts.NCR_CERTS, icon: HardHat, activeClass: 'bg-rose-600 text-white shadow-md' },
            { key: 'ENVIRONMENTAL', label: 'پایش محیط زیست (ISO 14001)', count: environmentalReports.length, unread: unreadCounts.ENVIRONMENTAL, icon: Trees, activeClass: 'bg-amber-600 text-white shadow-md' },
            { key: 'PERIODIC', label: 'گزارشات دوره‌ای (هفتگی/ماهانه)', count: periodicReports.length, unread: unreadCounts.PERIODIC, icon: Calendar, activeClass: 'bg-amber-600 text-white shadow-md' },
            { key: 'PLAN', label: 'برنامه جامع HSE Plan', count: hsePlans.length, unread: unreadCounts.PLAN, icon: ShieldCheck, activeClass: 'bg-amber-600 text-white shadow-md' },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-2 px-4 py-3 rounded-2xl font-black text-xs transition-all cursor-pointer shrink-0 ${
                isActive
                  ? tab.activeClass
                  : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-300 border border-stone-200/80 dark:border-slate-800 hover:bg-stone-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon size={16} />
              <span>{tab.label}</span>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-black tabular-nums ${
                  isActive
                    ? 'bg-white/20 text-white'
                    : 'bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300'
                }`}
              >
                {formatFaNum(tab.count)}
              </span>
              {tab.unread > 0 && (
                <span
                  className="px-1.5 py-0.5 rounded-md bg-rose-500 text-white text-[10px] font-mono font-black tabular-nums"
                  title="تعداد اسناد خوانده‌نشده در این بخش"
                >
                  {formatFaNum(tab.unread)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3 w-full md:w-auto flex-1">
          <div className="relative flex-1 max-w-md">
            <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              placeholder="جستجو در شماره، عنوان، موقعیت، کد WBS، مرجع یا شخص..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-3 pr-9 py-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <Filter size={15} className="text-stone-400" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white px-3 py-2 outline-none cursor-pointer"
            >
              <option value="ALL">همه وضعیت‌های گردش کار</option>
              <option value="DRAFT">پیش‌نویس</option>
              <option value="IN_REVIEW">در حال بررسی داخلی</option>
              <option value="APPROVED_INTERNAL">تایید داخلی پیمانکار</option>
              <option value="SENT_TO_CONSULTANT">ارسال شده به مشاور</option>
              <option value="SENT_TO_EMPLOYER">ارسال شده به کارفرما</option>
              <option value="APPROVED_FINAL">تایید نهایی و معتبر</option>
              <option value="REJECTED">رد شده</option>
            </select>
          </div>
        </div>

        {/* Create / Manage Action Buttons */}
        <div className="w-full md:w-auto flex flex-col sm:flex-row items-center justify-end gap-2">
          {activeTab === 'PERMITS' && (
            <>
              <button
                type="button"
                onClick={() => setIsPermitTypesManagerOpen(true)}
                className="w-full sm:w-auto px-3.5 py-2.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs"
              >
                <ListChecks size={16} className="text-amber-600" />
                مدیریت نوع پرمیت و چک‌لیست‌ها
              </button>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingPermit(null);
                    setIsPermitModalOpen(true);
                  }}
                  className="w-full sm:w-auto px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-md shadow-amber-600/20 transition-all cursor-pointer"
                >
                  <Plus size={16} />
                  صدور مجوز کار جدید (PTW)
                </button>
              )}
            </>
          )}

          {canCreate && activeTab === 'INCIDENTS' && (
            <button
              type="button"
              onClick={() => {
                setEditingIncident(null);
                setIsIncidentModalOpen(true);
              }}
              className="w-full md:w-auto px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-md shadow-rose-600/20 transition-all cursor-pointer"
            >
              <Plus size={16} />
              ثبت گزارش رویداد / حادثه
            </button>
          )}

          {canCreate && activeTab === 'NCR_CERTS' && (
            <>
              <button
                type="button"
                onClick={() => openCertModal()}
                className="w-full sm:w-auto px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer"
              >
                <Plus size={16} />
                ثبت گواهی فنی / طب کار (ماده ۹۲)
              </button>
              <button
                type="button"
                onClick={() => openNcrModal()}
                className="w-full sm:w-auto px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer"
              >
                <Plus size={16} />
                صدور اخطار ماده ۲۱ / توقف کار (SWO)
              </button>
            </>
          )}

          {canCreate && activeTab === 'ENVIRONMENTAL' && (
            <button
              type="button"
              onClick={() => {
                setEditingEnvironmental(null);
                setIsEnvironmentalModalOpen(true);
              }}
              className="w-full md:w-auto px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
            >
              <Plus size={16} />
              ثبت گزارش پایش محیط زیست
            </button>
          )}

          {canCreate && activeTab === 'PERIODIC' && (
            <button
              type="button"
              onClick={() => {
                setEditingPeriodic(null);
                setIsPeriodicModalOpen(true);
              }}
              className="w-full md:w-auto px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-md shadow-indigo-600/20 transition-all cursor-pointer"
            >
              <Plus size={16} />
              ثبت گزارش دوره‌ای HSE
            </button>
          )}

          {canCreate && activeTab === 'PLAN' && (
            <button
              type="button"
              onClick={() => {
                setEditingPlan(null);
                setIsPlanModalOpen(true);
              }}
              className="w-full md:w-auto px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-md shadow-amber-600/20 transition-all cursor-pointer"
            >
              <Plus size={16} />
              تدوین برنامه HSE جدید
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: WORK PERMITS TABLE */}
      {activeTab === 'PERMITS' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200 dark:border-slate-800 font-black text-stone-600 dark:text-slate-400">
                  <th className="p-3.5 w-12 text-center">ردیف</th>
                  <th className="p-3.5">شماره پرمیت</th>
                  <th className="p-3.5">نوع مجوز کار</th>
                  <th className="p-3.5">موقعیت و شرح فعالیت</th>
                  <th className="p-3.5">ساعت مجاز</th>
                  <th className="p-3.5">چک‌لیست‌ها</th>
                  <th className="p-3.5">وضعیت گردش کار</th>
                  <th className="p-3.5 text-center">عملیات و اقدامات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold">
                {filteredPermits.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-stone-400">
                      هیچ مجوز کاری مطابق فیلتر فعلی یافت نشد.
                    </td>
                  </tr>
                ) : (
                  filteredPermits.map((permit, idx) => {
                    const statusColor = WorkflowService.getStatusColor(permit.workflowStatus);
                    const isUnread = unreadRecordIds.has(String(permit.id));
                    return (
                      <tr
                        key={permit.id}
                        id={`record-${permit.id}`}
                        onClick={() => markDocRead(permit.id)}
                        className={`hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-all duration-300 ${
                          highlightedRecordId === permit.id
                            ? 'bg-amber-100/80 dark:bg-amber-950/40 ring-2 ring-amber-400'
                            : isUnread
                            ? 'bg-amber-50/50 dark:bg-amber-950/20 border-r-4 border-r-amber-500'
                            : ''
                        }`}
                      >
                        <td className="p-3.5 text-center text-stone-400 font-mono tabular-nums">{idx + 1}</td>
                        <td className="p-3.5 font-mono font-black text-stone-900 dark:text-white">
                          {permit.permitNumber}
                          {renderUnreadMarker(permit.id)}
                        </td>
                        <td className="p-3.5">
                          <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400 text-[11px] font-black">
                            {HseService.getPermitTypeLabel(permit.permitType)}
                          </span>
                        </td>
                        <td className="p-3.5 max-w-xs">
                          <div className="font-black text-stone-800 dark:text-slate-200 truncate">{permit.location}</div>
                          <div className="text-[11px] text-stone-500 dark:text-slate-400 truncate">{permit.description}</div>
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            {permit.wbsCode && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-mono text-[10px]">
                                WBS: {permit.wbsCode}
                              </span>
                            )}
                            {permit.linkedMachineName && (
                              <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 text-[10px]">
                                {permit.linkedMachineName}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3.5 font-mono text-[11px] text-stone-600 dark:text-slate-300 tabular-nums">
                          {permit.startTime} تا {permit.endTime}
                        </td>
                        <td className="p-3.5">
                          <span className="text-[11px] text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded font-black tabular-nums">
                            {permit.checklists?.filter((c) => c.status === 'YES').length || 0} / {permit.checklists?.length || 0} تایید
                          </span>
                        </td>
                        <td className="p-3.5">
                          <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black ${statusColor}`}>
                            {WorkflowService.getStatusLabel(permit.workflowStatus)}
                          </span>
                        </td>
                        <td className="p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                          {renderDocActions(
                            permit,
                            'PERMIT',
                            `مجوز کار ${permit.permitNumber}`,
                            'SINGLE_PERMIT',
                            () => {
                              setEditingPermit(permit);
                              setIsPermitModalOpen(true);
                            },
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: INCIDENT REPORTS TABLE */}
      {activeTab === 'INCIDENTS' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200 dark:border-slate-800 font-black text-stone-600 dark:text-slate-400">
                  <th className="p-3.5 w-12 text-center">ردیف</th>
                  <th className="p-3.5">شماره حادثه</th>
                  <th className="p-3.5">طبقه‌بندی رویداد</th>
                  <th className="p-3.5">عنوان و موقعیت</th>
                  <th className="p-3.5">تاریخ و ساعت</th>
                  <th className="p-3.5">شدت / روز تلف شده</th>
                  <th className="p-3.5">وضعیت گردش کار</th>
                  <th className="p-3.5 text-center">عملیات و اقدامات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold">
                {filteredIncidents.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-stone-400">
                      هیچ رویدادی مطابق فیلتر فعلی یافت نشد.
                    </td>
                  </tr>
                ) : (
                  filteredIncidents.map((inc, idx) => {
                    const statusColor = WorkflowService.getStatusColor(inc.workflowStatus);
                    const isUnread = unreadRecordIds.has(String(inc.id));
                    return (
                      <tr
                        key={inc.id}
                        id={`record-${inc.id}`}
                        onClick={() => markDocRead(inc.id)}
                        className={`hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-all duration-300 ${
                          highlightedRecordId === inc.id
                            ? 'bg-amber-100/80 dark:bg-amber-950/40 ring-2 ring-amber-400'
                            : isUnread
                            ? 'bg-amber-50/50 dark:bg-amber-950/20 border-r-4 border-r-amber-500'
                            : ''
                        }`}
                      >
                        <td className="p-3.5 text-center text-stone-400 font-mono tabular-nums">{idx + 1}</td>
                        <td className="p-3.5 font-mono font-black text-stone-900 dark:text-white">
                          {inc.incidentNumber}
                          {renderUnreadMarker(inc.id)}
                        </td>
                        <td className="p-3.5">
                          <span className="px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-700 dark:text-rose-400 text-[11px] font-black">
                            {INCIDENT_TYPE_LABELS[inc.incidentType] || inc.incidentType}
                          </span>
                        </td>
                        <td className="p-3.5 max-w-xs">
                          <div className="font-black text-stone-800 dark:text-slate-200 truncate">{inc.title}</div>
                          <div className="text-[11px] text-stone-500 dark:text-slate-400 truncate">
                            {inc.location || inc.exactLocation}
                          </div>
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            {inc.wbsCode && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-mono text-[10px]">
                                WBS: {inc.wbsCode}
                              </span>
                            )}
                            {inc.stopWorkOrderIssued && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 text-[10px] font-black">
                                توقف کار (SWO)
                              </span>
                            )}
                            {inc.socialSecurityReported48h && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 text-[10px]">
                                <Check size={10} />
                                <span>ماده ۶۵ تامین اجتماعی</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3.5 font-mono text-[11px] text-stone-600 dark:text-slate-300 tabular-nums">
                          {inc.incidentDate} - {inc.incidentTime}
                        </td>
                        <td className="p-3.5 tabular-nums">
                          <span className="text-[11px] font-black text-stone-800 dark:text-slate-200">
                            {inc.severity} | {formatFaNum(inc.lostWorkDays || 0)} روز
                          </span>
                          {Number(inc.stoppageHours) > 0 && (
                            <span className="block text-[10px] text-rose-600 font-mono">
                              توقف کارگاه: {formatFaNum(inc.stoppageHours)} ساعت
                            </span>
                          )}
                        </td>
                        <td className="p-3.5">
                          <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black ${statusColor}`}>
                            {WorkflowService.getStatusLabel(inc.workflowStatus)}
                          </span>
                        </td>
                        <td className="p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                          {renderDocActions(
                            inc,
                            'INCIDENT',
                            `گزارش حادثه ${inc.incidentNumber}`,
                            'SINGLE_INCIDENT',
                            () => {
                              setEditingIncident(inc);
                              setIsIncidentModalOpen(true);
                            },
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: ENVIRONMENTAL REPORTS TABLE */}
      {activeTab === 'ENVIRONMENTAL' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200 dark:border-slate-800 font-black text-stone-600 dark:text-slate-400">
                  <th className="p-3.5 w-12 text-center">ردیف</th>
                  <th className="p-3.5">شماره گزارش</th>
                  <th className="p-3.5">جنبه زیست‌محیطی</th>
                  <th className="p-3.5">عنوان و موقعیت</th>
                  <th className="p-3.5">تاریخ بازرسی</th>
                  <th className="p-3.5">وضعیت انطباق</th>
                  <th className="p-3.5">وضعیت گردش کار</th>
                  <th className="p-3.5 text-center">عملیات و اقدامات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold">
                {filteredEnvironmental.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-stone-400">
                      هیچ گزارش زیست‌محیطی مطابق فیلتر فعلی یافت نشد.
                    </td>
                  </tr>
                ) : (
                  filteredEnvironmental.map((env, idx) => {
                    const statusColor = WorkflowService.getStatusColor(env.workflowStatus);
                    const isUnread = unreadRecordIds.has(String(env.id));
                    return (
                      <tr
                        key={env.id}
                        id={`record-${env.id}`}
                        onClick={() => markDocRead(env.id)}
                        className={`hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-all duration-300 ${
                          highlightedRecordId === env.id
                            ? 'bg-amber-100/80 dark:bg-amber-950/40 ring-2 ring-amber-400'
                            : isUnread
                            ? 'bg-amber-50/50 dark:bg-amber-950/20 border-r-4 border-r-amber-500'
                            : ''
                        }`}
                      >
                        <td className="p-3.5 text-center text-stone-400 font-mono tabular-nums">{idx + 1}</td>
                        <td className="p-3.5 font-mono font-black text-stone-900 dark:text-white">
                          {env.reportNumber}
                          {renderUnreadMarker(env.id)}
                        </td>
                        <td className="p-3.5">
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[11px] font-black">
                            {ENVIRONMENTAL_ASPECT_LABELS[env.aspect] || env.aspect}
                          </span>
                        </td>
                        <td className="p-3.5 max-w-xs">
                          <div className="font-black text-stone-800 dark:text-slate-200 truncate">{env.title}</div>
                          <div className="text-[11px] text-stone-500 dark:text-slate-400 truncate">{env.location}</div>
                        </td>
                        <td className="p-3.5 font-mono text-[11px] text-stone-600 dark:text-slate-300 tabular-nums">
                          {env.reportDate}
                        </td>
                        <td className="p-3.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black ${
                              env.complianceStatus === 'COMPLIANT'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                                : env.complianceStatus === 'OBSERVATION'
                                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {env.complianceStatus === 'COMPLIANT' ? (
                              <>
                                <Check size={11} />
                                <span>منطبق و استاندارد</span>
                              </>
                            ) : env.complianceStatus === 'OBSERVATION' ? (
                              <>
                                <AlertTriangle size={11} />
                                <span>نیازمند پایش / بهبود</span>
                              </>
                            ) : (
                              <>
                                <X size={11} />
                                <span>عدم انطباق</span>
                              </>
                            )}
                          </span>
                        </td>
                        <td className="p-3.5">
                          <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black ${statusColor}`}>
                            {WorkflowService.getStatusLabel(env.workflowStatus)}
                          </span>
                        </td>
                        <td className="p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                          {renderDocActions(
                            env,
                            'ENVIRONMENTAL',
                            `گزارش زیست‌محیطی ${env.reportNumber}`,
                            'SINGLE_ENVIRONMENTAL',
                            () => {
                              setEditingEnvironmental(env);
                              setIsEnvironmentalModalOpen(true);
                            },
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: PERIODIC REPORTS TABLE */}
      {activeTab === 'PERIODIC' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200 dark:border-slate-800 font-black text-stone-600 dark:text-slate-400">
                  <th className="p-3.5 w-12 text-center">ردیف</th>
                  <th className="p-3.5">شماره گزارش</th>
                  <th className="p-3.5">نوع دوره</th>
                  <th className="p-3.5">بازه زمانی</th>
                  <th className="p-3.5">نفر-ساعت ایمن</th>
                  <th className="p-3.5">ضریب LTIFR</th>
                  <th className="p-3.5">وضعیت گردش کار</th>
                  <th className="p-3.5 text-center">عملیات و اقدامات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold">
                {filteredPeriodic.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-stone-400">
                      هیچ گزارش دوره‌ای مطابق فیلتر فعلی یافت نشد.
                    </td>
                  </tr>
                ) : (
                  filteredPeriodic.map((rep, idx) => {
                    const statusColor = WorkflowService.getStatusColor(rep.workflowStatus);
                    const isUnread = unreadRecordIds.has(String(rep.id));
                    return (
                      <tr
                        key={rep.id}
                        id={`record-${rep.id}`}
                        onClick={() => markDocRead(rep.id)}
                        className={`hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-all duration-300 ${
                          highlightedRecordId === rep.id
                            ? 'bg-amber-100/80 dark:bg-amber-950/40 ring-2 ring-amber-400'
                            : isUnread
                            ? 'bg-amber-50/50 dark:bg-amber-950/20 border-r-4 border-r-amber-500'
                            : ''
                        }`}
                      >
                        <td className="p-3.5 text-center text-stone-400 font-mono tabular-nums">{idx + 1}</td>
                        <td className="p-3.5 font-mono font-black text-stone-900 dark:text-white">
                          {rep.reportNumber}
                          {renderUnreadMarker(rep.id)}
                        </td>
                        <td className="p-3.5">
                          <span className="px-2.5 py-1 rounded-lg bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 text-[11px] font-black">
                            {rep.reportType === 'MONTHLY' ? 'ماهانه' : 'هفتگی'}
                          </span>
                        </td>
                        <td className="p-3.5 font-mono text-[11px] text-stone-700 dark:text-slate-300 tabular-nums">
                          {rep.periodStart || rep.startDate} تا {rep.periodEnd || rep.endDate}
                        </td>
                        <td className="p-3.5 font-mono font-black text-emerald-600 tabular-nums">
                          {formatFaNum(rep.kpiStats?.safeManHours ?? rep.safeManHoursPeriod ?? 0)}
                        </td>
                        <td className="p-3.5 font-mono font-black text-stone-900 dark:text-white tabular-nums">
                          {rep.kpiStats?.ltifr ?? 0}
                        </td>
                        <td className="p-3.5">
                          <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black ${statusColor}`}>
                            {WorkflowService.getStatusLabel(rep.workflowStatus)}
                          </span>
                        </td>
                        <td className="p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                          {renderDocActions(
                            rep,
                            'PERIODIC',
                            `گزارش دوره‌ای ${rep.reportNumber}`,
                            'SINGLE_PERIODIC',
                            () => {
                              setEditingPeriodic(rep);
                              setIsPeriodicModalOpen(true);
                            },
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: HSE PLAN VIEW */}
      {activeTab === 'PLAN' && (
        <div className="space-y-6">
          {filteredPlans.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 p-12 rounded-3xl border border-stone-200/80 dark:border-slate-800 text-center text-stone-400 text-xs font-bold">
              هیچ برنامه جامع HSE مطابق فیلتر فعلی یافت نشد.
            </div>
          ) : (
            filteredPlans.map((plan) => {
              const statusColor = WorkflowService.getStatusColor(plan.workflowStatus);
              const isUnread = unreadRecordIds.has(String(plan.id));
              const safeRiskMatrix = Array.isArray(plan.riskMatrix) ? plan.riskMatrix : [];
              return (
                <div
                  key={plan.id}
                  id={`record-${plan.id}`}
                  onClick={() => markDocRead(plan.id)}
                  className={`bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/80 dark:border-slate-800 p-6 md:p-8 space-y-6 shadow-sm transition-all duration-300 ${
                    highlightedRecordId === plan.id
                      ? 'ring-2 ring-amber-400 bg-amber-50/40 dark:bg-amber-950/20 shadow-md'
                      : isUnread
                      ? 'border-r-4 border-r-amber-500'
                      : ''
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-stone-200 dark:border-slate-800 pb-5">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-lg md:text-xl font-black text-stone-900 dark:text-white">{plan.title}</h2>
                        <span className="px-2.5 py-0.5 bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 rounded-lg text-xs font-mono font-bold">
                          ویرایش: {plan.revision}
                        </span>
                        {renderUnreadMarker(plan.id)}
                      </div>
                      <p className="text-xs text-stone-500 mt-1 font-bold font-mono">
                        شماره سند: {plan.planNumber} | تاریخ بازنگری: {plan.revisionDate}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap" onClick={(e) => e.stopPropagation()}>
                      <span className={`px-3 py-1 rounded-lg text-xs font-black ${statusColor}`}>
                        {WorkflowService.getStatusLabel(plan.workflowStatus)}
                      </span>
                      {renderDocActions(
                        plan,
                        'PLAN',
                        `طرح جامع ${plan.planNumber}`,
                        'SINGLE_PLAN',
                        () => {
                          setEditingPlan(plan);
                          setIsPlanModalOpen(true);
                        },
                      )}
                    </div>
                  </div>

                  {/* Policy Statement Box */}
                  <div className="p-4 bg-stone-50 dark:bg-slate-800/50 rounded-2xl border border-stone-200/80 dark:border-slate-800 space-y-1.5">
                    <span className="text-xs font-black text-stone-800 dark:text-white flex items-center gap-1.5">
                      <ShieldCheck size={16} className="text-amber-600" />
                      خط‌مشی و بیانیه رسمی بهداشت، ایمنی و محیط زیست (HSE Policy):
                    </span>
                    <p className="text-xs font-bold text-stone-600 dark:text-slate-300 leading-relaxed">
                      {plan.policyStatement}
                    </p>
                  </div>

                  {/* Risk Assessment Matrix */}
                  <div className="space-y-3">
                    <span className="text-xs font-black text-stone-800 dark:text-white block">
                      ماتریس شناسایی خطرات و اقدامات کنترلی ریسک (Risk Assessment Matrix):
                    </span>
                    <div className="border border-stone-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                      <table className="w-full text-xs text-right border-collapse">
                        <thead>
                          <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200 dark:border-slate-800 font-black text-stone-600 dark:text-slate-400">
                            <th className="p-3 w-10 text-center">ردیف</th>
                            <th className="p-3">فعالیت اجرایی</th>
                            <th className="p-3">خطرات شناسایی شده</th>
                            <th className="p-3 w-28 text-center">ریسک اولیه</th>
                            <th className="p-3">اقدامات کنترلی و پیشگیرانه</th>
                            <th className="p-3 w-28 text-center">ریسک باقیمانده</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold">
                          {safeRiskMatrix.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="p-4 text-center text-stone-400">
                                ردیفی در ماتریس ارزیابی ریسک ثبت نشده است.
                              </td>
                            </tr>
                          ) : (
                            safeRiskMatrix.map((rm, rIdx) => (
                              <tr key={rm.id || rIdx} className="hover:bg-stone-50/50 dark:hover:bg-slate-800/30">
                                <td className="p-3 text-center text-stone-400 font-mono">{rIdx + 1}</td>
                                <td className="p-3 font-black text-stone-900 dark:text-white">{rm.activity}</td>
                                <td className="p-3 text-stone-600 dark:text-slate-300">{rm.hazard}</td>
                                <td className="p-3 text-center text-rose-600 font-black">{rm.initialRisk}</td>
                                <td className="p-3 text-stone-700 dark:text-slate-200">{rm.controlMeasure}</td>
                                <td className="p-3 text-center text-emerald-600 font-black">{rm.residualRisk}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Emergency Scenarios & Contacts Strip */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-bold">
                    <div className="p-4 bg-stone-50 dark:bg-slate-800/50 rounded-2xl border border-stone-200/80 dark:border-slate-800">
                      <span className="text-stone-400 text-[10px] block">نقطه تجمع اضطراری:</span>
                      <span className="text-stone-800 dark:text-white font-black">{plan.emergencyAssemblyPoint}</span>
                    </div>
                    <div className="p-4 bg-stone-50 dark:bg-slate-800/50 rounded-2xl border border-stone-200/80 dark:border-slate-800">
                      <span className="text-stone-400 text-[10px] block">تلفن بحران و امداد کارگاه:</span>
                      <span className="text-stone-800 dark:text-white font-mono font-black">{plan.emergencyPhone}</span>
                    </div>
                    <div className="p-4 bg-stone-50 dark:bg-slate-800/50 rounded-2xl border border-stone-200/80 dark:border-slate-800">
                      <span className="text-stone-400 text-[10px] block">بیمارستان پشتیبان:</span>
                      <span className="text-stone-800 dark:text-white font-black">{plan.hospitalSupport}</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 6: ARTICLE 21 HSE NCR / SWO & EQUIPMENT / OCCUPATIONAL MEDICINE CERTIFICATES */}
      {activeTab === 'NCR_CERTS' && (
        <div className="space-y-6">
          {/* Section A: Article 21 HSE NCR & Stop Work Orders */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="p-4 bg-rose-50/60 dark:bg-rose-950/20 border-b border-stone-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-black text-sm text-stone-900 dark:text-white flex items-center gap-2">
                  <AlertTriangle size={18} className="text-rose-600" />
                  اخطاریه‌های ایمنی ماده ۲۱ شرایط عمومی پیمان، عدم انطباق‌های مبحث ۱۲ و دستور توقف کار (SWO)
                </h3>
                <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
                  متصل به گردش کار رسمی بین‌سازمانی، برنامه زمان‌بندی WBS، لایحه تاخیرات (TIA) و جدول کسورات صورت‌وضعیت
                </p>
              </div>
              {stats.totalPenaltyDeductions > 0 && (
                <div className="px-3 py-1.5 rounded-xl bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 font-mono text-xs font-black shrink-0 tabular-nums">
                  جمع کسورات ماده ۲۱: {formatFaNum(stats.totalPenaltyDeductions)} {activeCurrency}
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200 dark:border-slate-800 font-black text-stone-600 dark:text-slate-400">
                    <th className="p-3.5">شماره اخطار</th>
                    <th className="p-3.5">دسته‌بندی (مبحث ۱۲)</th>
                    <th className="p-3.5">عنوان، موقعیت و WBS</th>
                    <th className="p-3.5">شدت / توقف کار</th>
                    <th className="p-3.5">مهلت رفع</th>
                    <th className="p-3.5">جریمه ماده ۲۱ ({activeCurrency})</th>
                    <th className="p-3.5">وضعیت رفع نقص و گردش کار</th>
                    <th className="p-3.5 text-center">عملیات و اقدامات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold">
                  {filteredHseNcrs.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-stone-400">
                        هیچ اخطاریه ایمنی ماده ۲۱ یا دستور توقف کاری مطابق فیلتر فعلی یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    filteredHseNcrs.map((ncr) => {
                      const wfStatus = ncr.workflowStatus || WorkflowStatus.DRAFT;
                      const statusColor = WorkflowService.getStatusColor(wfStatus);
                      const isUnread = unreadRecordIds.has(String(ncr.id));
                      const canToggleStatus =
                        isSystemAdmin ||
                        canApproveHse ||
                        (currentUser ? WorkflowService.canEdit(ncr, currentUser) : false);
                      return (
                        <tr
                          key={ncr.id}
                          id={`record-${ncr.id}`}
                          onClick={() => markDocRead(ncr.id)}
                          className={`hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-all duration-300 ${
                            highlightedRecordId === ncr.id
                              ? 'bg-amber-100/80 dark:bg-amber-950/40 ring-2 ring-amber-400'
                              : isUnread
                              ? 'bg-amber-50/50 dark:bg-amber-950/20 border-r-4 border-r-amber-500'
                              : ''
                          }`}
                        >
                          <td className="p-3.5 font-mono font-black text-stone-900 dark:text-white">
                            {ncr.ncrNumber}
                            {renderUnreadMarker(ncr.id)}
                          </td>
                          <td className="p-3.5">
                            <span className="px-2 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400 text-[11px] font-black">
                              {HSE_NCR_CATEGORY_LABELS[ncr.category] || ncr.category}
                            </span>
                          </td>
                          <td className="p-3.5 max-w-xs">
                            <div className="font-black text-stone-900 dark:text-white truncate">{ncr.title}</div>
                            <div className="text-[11px] text-stone-500 dark:text-slate-400 truncate">{ncr.location}</div>
                            {ncr.wbsCode && (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-mono text-[10px]">
                                WBS: {ncr.wbsCode}
                              </span>
                            )}
                          </td>
                          <td className="p-3.5">
                            {ncr.stopWorkOrderIssued ? (
                              <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-black inline-block">
                                دستور توقف کار (SWO)
                              </span>
                            ) : ncr.severity === 'MINOR_WARNING' ? (
                              <span className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 text-[10px] font-black inline-block">
                                تذکر ایمنی جزئی
                              </span>
                            ) : (
                              <span className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[10px] font-black inline-block">
                                اخطار ماده ۲۱ پیمان
                              </span>
                            )}
                            {Number(ncr.stoppageHours) > 0 && (
                              <span className="block text-[10px] text-rose-600 font-mono mt-1 tabular-nums">
                                {formatFaNum(ncr.stoppageHours)} ساعت توقف
                              </span>
                            )}
                          </td>
                          <td className="p-3.5 font-mono text-[11px] tabular-nums">{ncr.deadlineDate}</td>
                          <td className="p-3.5 font-mono text-[11px] text-rose-600 tabular-nums">
                            {ncr.financialPenaltyAmount
                              ? `${formatFaNum(ncr.financialPenaltyAmount)} ${activeCurrency}`
                              : '—'}
                          </td>
                          <td className="p-3.5 space-y-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black ${
                                ncr.status === 'CLOSED'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400'
                                  : ncr.status === 'RECTIFIED_PENDING_INSPECTION'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-400'
                              }`}
                            >
                              {ncr.status === 'CLOSED' ? (
                                <>
                                  <Check size={11} />
                                  <span>بسته شد</span>
                                </>
                              ) : ncr.status === 'RECTIFIED_PENDING_INSPECTION' ? (
                                'رفع نقص شده / انتظار بازرسی'
                              ) : (
                                'باز (مانع WBS)'
                              )}
                            </span>
                            <div>
                              <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-black ${statusColor}`}>
                                {WorkflowService.getStatusLabel(wfStatus)}
                              </span>
                            </div>
                          </td>
                          <td className="p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                            <div className="flex flex-col items-center gap-1.5">
                              {renderDocActions(
                                ncr,
                                'NCR',
                                `اخطار ایمنی ${ncr.ncrNumber}`,
                                'SINGLE_NCR',
                                () => openNcrModal(ncr),
                              )}
                              {canToggleStatus && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleNcrLifecycle(ncr)}
                                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer transition-colors ${
                                    ncr.status === 'CLOSED'
                                      ? 'bg-stone-200 dark:bg-slate-700 text-stone-700 dark:text-slate-200 hover:bg-stone-300'
                                      : ncr.status === 'RECTIFIED_PENDING_INSPECTION'
                                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                      : 'bg-amber-600 hover:bg-amber-700 text-white'
                                  }`}
                                >
                                  {ncr.status === 'OPEN'
                                    ? 'ثبت رفع نقص'
                                    : ncr.status === 'RECTIFIED_PENDING_INSPECTION'
                                    ? 'تایید نهایی بستن و رفع مانع WBS'
                                    : 'بازگشایی پرونده'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section B: Third-Party Equipment & Occupational Medicine Certificates */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="p-4 bg-indigo-50/60 dark:bg-indigo-950/20 border-b border-stone-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-black text-sm text-stone-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck size={18} className="text-indigo-600" />
                  گواهینامه‌های سلامت فنی ماشین‌آلات (Third-Party)، تگ داربست، تست چاه ارت و معاینات طب کار (ماده ۹۲)
                </h3>
                <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
                  پایش برخط تاریخ انقضا و اتصال مستقیم گواهینامه‌های طب کار/اپراتوری به پرونده پرسنل منابع انسانی
                </p>
              </div>
              {expiredOrWarningCertCount > 0 && (
                <div className="px-3 py-1.5 rounded-xl bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 font-mono text-xs font-black shrink-0 tabular-nums">
                  {formatFaNum(expiredOrWarningCertCount)} گواهی منقضی یا نزدیک به انقضا
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200 dark:border-slate-800 font-black text-stone-600 dark:text-slate-400">
                    <th className="p-3.5">شماره گواهی</th>
                    <th className="p-3.5">نوع گواهینامه قانونی</th>
                    <th className="p-3.5">نام تجهیز / پرسنل / زون</th>
                    <th className="p-3.5">مرجع صادرکننده</th>
                    <th className="p-3.5">مشخصه فنی</th>
                    <th className="p-3.5">صدور / انقضا</th>
                    <th className="p-3.5">وضعیت اعتبار</th>
                    <th className="p-3.5 text-center">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold">
                  {filteredHseCertificates.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-stone-400">
                        هیچ گواهینامه فنی تجهیزات یا طب کاری مطابق فیلتر فعلی ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    filteredHseCertificates.map((cert) => {
                      const canEditCert =
                        isSystemAdmin ||
                        canCreate ||
                        (currentUser ? WorkflowService.canEdit(cert, currentUser) : false);
                      const canDeleteCert =
                        isSystemAdmin ||
                        (currentUser ? WorkflowService.canDelete(cert, currentUser) : false);
                      return (
                        <tr
                          key={cert.id}
                          id={`record-${cert.id}`}
                          onClick={() => markDocRead(cert.id)}
                          className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="p-3.5 font-mono font-black text-stone-900 dark:text-white">
                            {cert.certNumber}
                            {renderUnreadMarker(cert.id)}
                          </td>
                          <td className="p-3.5">
                            <span className="px-2 py-1 rounded-lg bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 text-[11px] font-black">
                              {HSE_CERT_TYPE_LABELS[cert.certType] || cert.certType}
                            </span>
                          </td>
                          <td className="p-3.5 font-black text-stone-900 dark:text-white">
                            <div>{cert.subjectName}</div>
                            {cert.personnelId && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">
                                <Check size={10} />
                                <span>متصل به پرونده پرسنلی HR</span>
                              </span>
                            )}
                          </td>
                          <td className="p-3.5 text-stone-600 dark:text-slate-300">{cert.issuerOrganization}</td>
                          <td className="p-3.5 font-mono text-[11px]">{cert.resistanceOhmOrCapacity || '—'}</td>
                          <td className="p-3.5 font-mono text-[11px] tabular-nums">
                            <div>صدور: {cert.issueDate || '—'}</div>
                            <div className="text-stone-500">انقضا: {cert.expiryDate}</div>
                          </td>
                          <td className="p-3.5">{renderCertStatusBadge(cert)}</td>
                          <td className="p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenOfficialPrint('SINGLE_CERT', cert.id, false)}
                                title="چاپ رسمی گواهینامه"
                                className="p-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-amber-100 hover:text-amber-800 text-stone-600 dark:text-slate-300 rounded-lg transition-colors cursor-pointer"
                              >
                                <Printer size={14} />
                              </button>
                              {canEditCert && (
                                <button
                                  type="button"
                                  onClick={() => openCertModal(cert)}
                                  title="ویرایش گواهینامه"
                                  className="p-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-amber-100 text-amber-600 rounded-lg transition-colors cursor-pointer"
                                >
                                  <Edit3 size={14} />
                                </button>
                              )}
                              {canDeleteCert && (
                                <button
                                  type="button"
                                  onClick={() => requestDelete(cert, 'CERT', `گواهینامه ${cert.certNumber}`)}
                                  title="حذف گواهینامه"
                                  className="p-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-rose-100 text-rose-600 rounded-lg transition-colors cursor-pointer"
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ALL MODALS */}

      {/* 1. Workflow Modal */}
      <HseWorkflowModal
        isOpen={isWorkflowModalOpen}
        onClose={() => {
          setIsWorkflowModalOpen(false);
          setWorkflowTarget(null);
          setWorkflowActionType(null);
        }}
        onConfirm={handleConfirmWorkflow}
        actionType={workflowActionType}
        item={workflowTarget}
        assignee={workflowAssignee}
        onAssigneeChange={setWorkflowAssignee}
        comment={workflowComment}
        onCommentChange={setWorkflowComment}
        currentUser={currentUser}
        attachWorkflowSignature={attachWorkflowSignature}
        setAttachWorkflowSignature={setAttachWorkflowSignature}
        currentProject={currentProject}
      />

      {/* 2. History Modal */}
      <HseHistoryModal
        isOpen={isHistoryModalOpen}
        onClose={() => {
          setIsHistoryModalOpen(false);
          setHistoryTarget(null);
        }}
        history={historyTarget?.workflowHistory || []}
        title={
          historyTarget?.permitNumber ||
          historyTarget?.incidentNumber ||
          historyTarget?.reportNumber ||
          historyTarget?.planNumber ||
          historyTarget?.ncrNumber ||
          ''
        }
      />

      {/* 3. Unified Official Print & Preview Modal */}
      {officialPrintState && (
        <HseOfficialPrintModal
          isOpen={true}
          onClose={() => setOfficialPrintState(null)}
          initialState={officialPrintState}
          project={currentProject}
          workspaceInput={hseWorkspaceInput}
          hasActiveFilters={hasActiveFilters}
          activeFiltersSummary={activeFiltersSummary}
        />
      )}

      {/* 4. Standard Delete Modal */}
      <DeleteModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="تایید حذف سند HSE"
        description={
          deleteTarget
            ? `آیا از حذف دائمی «${deleteTarget.label}» اطمینان دارید؟ تمام اعلان‌ها و ارجاعات وابسته به این سند نیز به‌روزرسانی یا پاک‌سازی خواهند شد.`
            : ''
        }
      />

      {/* 5. Work Permit Modal */}
      <WorkPermitModal
        isOpen={isPermitModalOpen}
        onClose={() => {
          setIsPermitModalOpen(false);
          setEditingPermit(null);
        }}
        onSave={(permit) => {
          HseService.saveWorkPermit(permit);
          setIsPermitModalOpen(false);
          setEditingPermit(null);
          refreshData();
          showToast(`مجوز کار ${permit.permitNumber} با موفقیت ذخیره شد.`, 'success');
        }}
        initialPermit={editingPermit}
        projectId={selectedProjectId}
        currentUser={currentUser}
      />

      {/* 6. Incident Modal */}
      <IncidentModal
        isOpen={isIncidentModalOpen}
        onClose={() => {
          setIsIncidentModalOpen(false);
          setEditingIncident(null);
        }}
        onSave={(incident) => {
          HseService.saveIncidentReport(incident);
          setIsIncidentModalOpen(false);
          setEditingIncident(null);
          refreshData();
          showToast(`گزارش حادثه ${incident.incidentNumber} با موفقیت ذخیره شد.`, 'success');
        }}
        initialIncident={editingIncident}
        projectId={selectedProjectId}
        currentUser={currentUser}
      />

      {/* 7. Environmental Modal */}
      <EnvironmentalModal
        isOpen={isEnvironmentalModalOpen}
        onClose={() => {
          setIsEnvironmentalModalOpen(false);
          setEditingEnvironmental(null);
        }}
        onSave={(report) => {
          HseService.saveEnvironmentalReport(report);
          setIsEnvironmentalModalOpen(false);
          setEditingEnvironmental(null);
          refreshData();
          showToast(`گزارش محیط زیست ${report.reportNumber} با موفقیت ذخیره شد.`, 'success');
        }}
        initialReport={editingEnvironmental}
        projectId={selectedProjectId}
        currentUser={currentUser}
      />

      {/* 8. Periodic Report Modal */}
      <PeriodicReportModal
        isOpen={isPeriodicModalOpen}
        onClose={() => {
          setIsPeriodicModalOpen(false);
          setEditingPeriodic(null);
        }}
        onSave={(report) => {
          HseService.savePeriodicReport(report);
          setIsPeriodicModalOpen(false);
          setEditingPeriodic(null);
          refreshData();
          showToast(`گزارش دوره‌ای ${report.reportNumber} با موفقیت ذخیره شد.`, 'success');
        }}
        initialReport={editingPeriodic}
        projectId={selectedProjectId}
        currentUser={currentUser}
      />

      {/* 9. HSE Plan Modal */}
      <HsePlanModal
        isOpen={isPlanModalOpen}
        onClose={() => {
          setIsPlanModalOpen(false);
          setEditingPlan(null);
        }}
        onSave={(plan) => {
          HseService.saveHsePlan(plan);
          setIsPlanModalOpen(false);
          setEditingPlan(null);
          refreshData();
          showToast(`طرح جامع HSE (${plan.planNumber}) با موفقیت ذخیره شد.`, 'success');
        }}
        initialPlan={editingPlan}
        projectId={selectedProjectId}
        currentUser={currentUser}
      />

      {/* 10. Create / Edit Article 21 HSE NCR / Stop Work Order */}
      {isNcrModalOpen && (
        <div className="fixed inset-0 z-[170] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200 dark:border-slate-800 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl text-xs font-bold">
            <div className="flex items-center justify-between border-b border-stone-200 dark:border-slate-800 pb-3">
              <h3 className="font-black text-base text-stone-900 dark:text-white flex items-center gap-2">
                <AlertTriangle size={20} className="text-rose-600" />
                {editingNcrId ? 'ویرایش اخطاریه ایمنی ماده ۲۱ / توقف کار' : 'صدور اخطار ایمنی ماده ۲۱ پیمان / دستور توقف کار (SWO)'}
              </h3>
              <button
                type="button"
                onClick={() => setIsNcrModalOpen(false)}
                className="p-1.5 text-stone-400 hover:text-stone-700 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {ncrFormError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertTriangle size={15} className="shrink-0" />
                <span>{ncrFormError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block mb-1">دسته‌بندی تخلف (مبحث ۱۲):</label>
                <select
                  value={ncrCategory}
                  onChange={(e) => setNcrCategory(e.target.value as HseNcrCategory)}
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl"
                >
                  {Object.entries(HSE_NCR_CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block mb-1">سطح شدت اخطار:</label>
                <select
                  value={ncrSwoIssued ? 'STOP_WORK_ORDER' : ncrSeverity}
                  disabled={ncrSwoIssued}
                  onChange={(e) => setNcrSeverity(e.target.value as any)}
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl disabled:opacity-60"
                >
                  <option value="MINOR_WARNING">تذکر ایمنی جزئی</option>
                  <option value="MAJOR_ARTICLE_21">اخطار جدی ماده ۲۱ پیمان</option>
                  <option value="STOP_WORK_ORDER">دستور توقف کار (SWO)</option>
                </select>
              </div>

              <div>
                <label className="block mb-1">فعالیت مرتبط در ساختار شکست (WBS):</label>
                <select
                  value={ncrWbsCode}
                  onChange={(e) => setNcrWbsCode(e.target.value)}
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl"
                >
                  <option value="">بدون اتصال مستقیم به فعالیت WBS</option>
                  {wbsActivities.map((act) => (
                    <option key={act.id || act.code} value={act.code}>
                      {act.code} — {act.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block mb-1">کد دستی WBS (در صورت نیاز):</label>
                <input
                  type="text"
                  value={ncrWbsCode}
                  onChange={(e) => setNcrWbsCode(e.target.value)}
                  placeholder="مثال: 1.2.1"
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-mono"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block mb-1">عنوان اخطاریه / عدم انطباق ایمنی: *</label>
                <input
                  type="text"
                  value={ncrTitle}
                  onChange={(e) => setNcrTitle(e.target.value)}
                  placeholder="مثال: فقدان گاردریل و مهاربندی داربست نمای شرقی"
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl"
                />
              </div>

              <div>
                <label className="block mb-1">موقعیت / زون کارگاهی: *</label>
                <input
                  type="text"
                  value={ncrLocation}
                  onChange={(e) => setNcrLocation(e.target.value)}
                  placeholder="مثال: طبقه سوم، بلوک B"
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl"
                />
              </div>

              <div>
                <label className="block mb-1">مهلت رفع نقص:</label>
                <ShamsiDatePicker
                  value={ncrDeadline}
                  onChange={setNcrDeadline}
                  inputClassName="!p-2.5 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-center"
                />
              </div>

              <div>
                <label className="block mb-1">مبلغ جریمه / کسر از مطالبات ماده ۲۱ ({activeCurrency}):</label>
                <input
                  type="number"
                  min={0}
                  value={ncrPenalty}
                  onChange={(e) => setNcrPenalty(Math.max(0, Number(e.target.value)))}
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-mono"
                />
              </div>

              <div>
                <label className="block mb-1">ساعات توقف جبهه کاری (جهت تحلیل تاخیرات TIA):</label>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={ncrStoppageHours}
                  onChange={(e) => setNcrStoppageHours(Math.max(0, Number(e.target.value)))}
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-mono"
                />
              </div>

              <div className="md:col-span-2 flex items-center pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ncrSwoIssued}
                    onChange={(e) => setNcrSwoIssued(e.target.checked)}
                    className="w-4 h-4 accent-rose-600"
                  />
                  <span className="font-black text-rose-600">
                    صدور دستور توقف کار فوری (Stop Work Order — مسدودسازی فعالیت در برنامه زمان‌بندی)
                  </span>
                </label>
              </div>

              <div className="md:col-span-2">
                <label className="block mb-1">شرح عدم انطباق و مستندات:</label>
                <textarea
                  rows={2}
                  value={ncrDescription}
                  onChange={(e) => setNcrDescription(e.target.value)}
                  placeholder="توضیح دقیق مغایرت ایمنی مشاهده‌شده و بندهای مبحث ۱۲..."
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block mb-1">اقدام اصلاحی الزامی جهت رفع توقف کار:</label>
                <textarea
                  rows={2}
                  value={ncrAction}
                  onChange={(e) => setNcrAction(e.target.value)}
                  placeholder="مثال: نصب کامل تخته زیرپایی، نرده حفاظتی و اخذ تایید مجدد افسر HSE"
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-stone-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsNcrModalOpen(false)}
                className="px-4 py-2 bg-stone-100 dark:bg-slate-800 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleSaveNcr}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-black cursor-pointer"
              >
                {editingNcrId ? 'ذخیره تغییرات اخطار' : 'ثبت و ابلاغ رسمی اخطار ایمنی'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 11. Create / Edit Equipment & Occupational Medicine Certificate */}
      {isCertModalOpen && (
        <div className="fixed inset-0 z-[170] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200 dark:border-slate-800 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl text-xs font-bold">
            <div className="flex items-center justify-between border-b border-stone-200 dark:border-slate-800 pb-3">
              <h3 className="font-black text-base text-stone-900 dark:text-white flex items-center gap-2">
                <ShieldCheck size={20} className="text-indigo-600" />
                {editingCertId
                  ? 'ویرایش گواهینامه بازرسی فنی / طب کار'
                  : 'ثبت گواهینامه بازرسی فنی تجهیزات / معاینات طب کار (ماده ۹۲)'}
              </h3>
              <button
                type="button"
                onClick={() => setIsCertModalOpen(false)}
                className="p-1.5 text-stone-400 hover:text-stone-700 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {certFormError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertTriangle size={15} className="shrink-0" />
                <span>{certFormError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="md:col-span-2">
                <label className="block mb-1">نوع گواهینامه قانونی:</label>
                <select
                  value={certType}
                  onChange={(e) => setCertType(e.target.value as HseCertType)}
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl"
                >
                  {Object.entries(HSE_CERT_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="block mb-1">اتصال به پرسنل / اپراتور در منابع انسانی (اختیاری - ثبت خودکار در پرونده HR):</label>
                <select
                  value={certPersonnelId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setCertPersonnelId(pid);
                    if (pid) {
                      const found = hrPersonnel.find((p) => String(p.id) === String(pid));
                      if (found && !certSubject.trim()) {
                        setCertSubject(`${found.fullName || found.name || ''}${found.role ? ` (${found.role})` : ''}`);
                      }
                    }
                  }}
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl"
                >
                  <option value="">مربوط به تجهیز/زون یا بدون اتصال به پرونده پرسنلی</option>
                  {hrPersonnel.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.fullName || person.name} {person.nationalId ? `(${person.nationalId})` : ''} {person.role ? `— ${person.role}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block mb-1">نام تجهیز / اپراتور / زون داربست: *</label>
                <input
                  type="text"
                  value={certSubject}
                  onChange={(e) => setCertSubject(e.target.value)}
                  placeholder="مثال: تاورکرین پتین ۱۲ تن / چاه ارت شماره ۱"
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl"
                />
              </div>

              <div>
                <label className="block mb-1">مرجع صادرکننده (شرکت بازرسی / مرکز طب کار):</label>
                <input
                  type="text"
                  value={certIssuer}
                  onChange={(e) => setCertIssuer(e.target.value)}
                  placeholder="مثال: شرکت بازرسی فنی مورد تایید وزارت کار"
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl"
                />
              </div>

              <div>
                <label className="block mb-1">تاریخ صدور گواهی:</label>
                <ShamsiDatePicker
                  value={certIssueDate}
                  onChange={setCertIssueDate}
                  inputClassName="!p-2.5 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-center"
                />
              </div>

              <div>
                <label className="block mb-1">تاریخ انقضای اعتبار: *</label>
                <ShamsiDatePicker
                  value={certExpiryDate}
                  onChange={setCertExpiryDate}
                  inputClassName="!p-2.5 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-center"
                />
              </div>

              <div>
                <label className="block mb-1">مشخصه فنی (مقاومت اهم ارت / ظرفیت باربرداری):</label>
                <input
                  type="text"
                  value={certSpec}
                  onChange={(e) => setCertSpec(e.target.value)}
                  placeholder="مثال: ۱.۴ اهم / SWL 12 Ton"
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-mono"
                />
              </div>

              <div className="flex items-center pt-5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={certRejected}
                    onChange={(e) => setCertRejected(e.target.checked)}
                    className="w-4 h-4 accent-rose-600"
                  />
                  <span className="font-black text-rose-600">گواهی مردود / ابطال‌شده (عدم صلاحیت کار)</span>
                </label>
              </div>

              <div className="md:col-span-2">
                <label className="block mb-1">توضیحات فنی و محدودیت‌های ایمنی:</label>
                <textarea
                  rows={2}
                  value={certNotes}
                  onChange={(e) => setCertNotes(e.target.value)}
                  placeholder="ملاحظات بازرس یا پزشک طب کار..."
                  className="w-full p-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-stone-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsCertModalOpen(false)}
                className="px-4 py-2 bg-stone-100 dark:bg-slate-800 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleSaveCert}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-black cursor-pointer"
              >
                {editingCertId ? 'ذخیره تغییرات گواهینامه' : 'ثبت گواهینامه'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 12. Permit Types & Specialized Checklists Manager Modal */}
      <PermitTypesManagerModal
        isOpen={isPermitTypesManagerOpen}
        onClose={() => {
          setIsPermitTypesManagerOpen(false);
          refreshData();
        }}
      />
    </div>
  );
}

export default function Hse() {
  return (
    <HseErrorBoundary>
      <HseContent />
    </HseErrorBoundary>
  );
}
