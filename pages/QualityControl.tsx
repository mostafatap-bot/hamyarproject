import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { appToast } from '../components/ui';
import {
  ClipboardCheck,
  AlertTriangle,
  FlaskConical,
  CheckCircle2,
  XCircle,
  Clock,
  Plus,
  Search,
  Filter,
  Printer,
  FileText,
  Building2,
  ShieldAlert,
  Layers,
  ChevronLeft,
  X,
  Edit3,
  Trash2,
  CheckSquare,
  Square,
  AlertCircle,
  FileCheck,
  Sparkles,
  ChevronDown,
  User,
  Calendar,
  MapPin,
  HardHat,
  History,
  ScrollText,
  ArrowLeftCircle,
  Send,
  Share2,
  Package,
  BarChart3,
  Link2,
  Eye,
  ShieldCheck,
  Percent,
  Scale,
  PackageCheck
} from 'lucide-react';
import { MOCK_PROJECTS } from '../constants';
import {
  Project,
  WorkflowStatus,
  WorkflowEvent,
  type WorkflowAction,
  type Notification,
  MrsRecord,
  WorkPermit,
  ProjectMinute,
  EstimateItem
} from '../types';
import { formatShamsiDate } from '../utils/dateUtils';
import { ShamsiDatePicker } from '../components/ShamsiDatePicker';
import { WorkflowService } from '../services/workflowService';
import { HRService } from '../services/hrService';
import { SystemAdminService } from '../services/systemAdminService';
import { DocumentCascadeService } from '../services/documentCascadeService';
import { NotificationService } from '../services/notificationService';
import { QcService } from '../services/qcService';
import { DccService } from '../services/dccService';
import { ModuleId, OrganizationType } from '../systemAdminTypes';
import DeleteModal from '../components/DeleteModal';
import { formatUserDisplayFormal, resolveFullUserIdentity, formatSignatureDate } from '../src/utils/userFormatter';
import { WorkflowHistoryParticipants, SignaturePreviewCard } from '../src/components/common/WorkflowIdentityBadges';
import {
  QCInspection,
  QCInspectionStatus,
  QCDiscipline,
  NonConformanceReport,
  NCRSeverity,
  NCRStatus,
  QCLabTest,
  LabTestType,
  StandardQCChecklist,
  ITPPointType,
  NCRDisposition
} from '../src/types/qc';
import QcOfficialPrintModal, {
  QcPrintModalInitialState
} from '../src/components/qc/QcOfficialPrintModal';
import {
  QcReportKind,
  QcWorkspaceInput
} from '../services/qcReportTemplate';
import {
  WorkflowCustodyBadge,
  WorkflowApprovalModeSelector,
  WorkflowPipelineStepper,
  WorkflowActionToolbar,
  WorkflowDecisionHeader,
  WorkflowRecipientCards,
  WorkflowQuickCommentChips,
} from '../src/components/workflow/WorkflowCustodyBadge';

// Helper for local storage
const loadData = <T,>(key: string, defaultValue: T): T => {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : defaultValue;
  } catch {
    return defaultValue;
  }
};

const saveData = <T,>(key: string, value: T) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error('Failed to save to localStorage', e);
  }
};

export const STANDARD_LAB_TEST_OPTIONS = [
  { value: 'CONCRETE_COMPRESSIVE', label: 'آزمایش مقاومت فشاری بتن (۷ / ۲۸ / ۹۰ روزه)', defaultSpec: 'رده C30 (حداقل ۳۰ مگاپاسکال ۲۸ روزه)' },
  { value: 'CONCRETE_SLUMP', label: 'آزمایش اسلامپ، دما و هوای بتن تازه', defaultSpec: 'اسلامپ ۸ تا ۱۲ سانتی‌متر - دمای زیر ۳۰ درجه' },
  { value: 'STEEL_TENSILE', label: 'آزمایش کشش، خمش و تقویم میلگرد (آرماتور)', defaultSpec: 'میلگرد آجدار A3 (S400) طبق استاندارد ملی ۳۱۳۲' },
  { value: 'SOIL_PROCTOR', label: 'آزمایش دانسیته صحرایی و تراکم خاک (Sand Cone / Proctor)', defaultSpec: 'حداقل تراکم نسبی ۹۵٪ پروکتور اصلاح شده' },
  { value: 'AGGREGATE', label: 'آزمایش دانه‌بندی، ارزش ماسه‌ای (SE) و سایش مصالح سنگی', defaultSpec: 'منطبق با منحنی دانه‌بندی نشریه ۵۵ / ۱۰۱' },
  { value: 'WELD_NDT', label: 'تست‌های غیرمخرب جوش (VT / PT / MT / UT / RT)', defaultSpec: 'تایید ۱۰۰٪ UT اتصالات نفوذی طبق AWS D1.1 / مبحث ۱۰' },
  { value: 'ASPHALT_MARSHALL', label: 'آزمایش مارشال، درصد قیر و تراکم آسفالت', defaultSpec: 'حداقل تراکم ۹۷٪ آزمایشگاهی - استقامت مارشال مجاز' }
];

// Initial Mock Checklists
const DEFAULT_STANDARD_CHECKLISTS: StandardQCChecklist[] = [
  {
    id: 'std_1',
    discipline: 'CONCRETE',
    title: 'چک‌لیست بازرسی قبل از بتن‌ریزی',
    category: 'بتن و سازه',
    itpPointType: 'HOLD',
    referenceStandard: 'مبحث ۹ مقررات ملی و نشریه ۵۵',
    items: [
      'بررسی تمیزی کف قالب و زدودن گرد و خاک و نخاله‌ها',
      'بررسی روغن‌کاری مناسب سطح قالب‌ها',
      'کنترل اسلمپ بتن و دمای بتن در زمان تحویل',
      'حضور ویبراتور رزرو و سالم بودن دستگاه‌های ویبراتور',
      'بررسی پایه‌ها و جک‌های اطمینان زیر قالب',
      'آزمایش و اخذ نمونه‌های مکعبی/استوانه‌ای بتن'
    ]
  },
  {
    id: 'std_2',
    discipline: 'REBAR',
    title: 'چک‌لیست بازرسی آرماتوربندی و خاموت‌ها',
    category: 'آرماتوربندی',
    itpPointType: 'HOLD',
    referenceStandard: 'مبحث ۹ و آیین‌نامه آبا',
    items: [
      'انطباق قطر و رده میلگردها با نقشه‌های مصوب اجرای سازه',
      'کنترل فواصل میلگردهای اصلی و خاموت‌ها در نواحی بحرانی',
      'کنترل طول اورلب (هم‌پوشانی) و طول مهار میلگردها',
      'بررسی نصب و فاصله لقمه‌ها (اسپیسرها) جهت تامین کاور بتن',
      'اطمینان از تمیز بودن میلگردها و عدم وجود زنگ‌زدگی پوسته شده یا چربی'
    ]
  },
  {
    id: 'std_3',
    discipline: 'WELDING',
    title: 'چک‌لیست بازرسی اتصالات جوشی اسکلت فلزی',
    category: 'جوشکاری و اسکلت فلزی',
    itpPointType: 'HOLD',
    referenceStandard: 'مبحث ۱۰ مقررات ملی و AWS D1.1',
    items: [
      'تایید صلاحیت و گواهینامه جوشکاران (WQR)',
      'بررسی تمیزی و پپینه‌برداری درز جوش پیش از جوشکاری',
      'کنترل بعد جوش و طول جوش مطابق نقشه‌ها',
      'بازرسی چشمی (VT) جهت عدم وجود ترک، بریدگی کنار جوش (Undercut) و ذوب ناقص',
      'انجام آزمایش‌های غیرمخرب (UT / RT / MT) بر اساس درصد مصوب'
    ]
  },
  {
    id: 'std_4',
    discipline: 'EARTHWORK',
    title: 'چک‌لیست آماده‌سازی بستر و تراکم خاک',
    category: 'خاکبرداری و زیرسازی',
    itpPointType: 'WITNESS',
    referenceStandard: 'نشریه ۵۵ و نشریه ۱۰۱',
    items: [
      'بررسی تراز کف گود مطابق نقشه‌های اجرایی',
      'کنترل رطوبت بهینه خاک جهت کوبش',
      'بررسی ضخامت لایه‌های خاکریزی (حداکثر ۳۰ سانتی‌متر)',
      'اخذ نمونه و آزمایش دانسیته صحرایی (تراکم حداقل ۹۵٪)',
      'کنترل پایداری دیواره‌های گودبرداری و سازه نگهبان'
    ]
  }
];

// Initial Mock Inspections
const DEFAULT_INSPECTIONS: QCInspection[] = [];

// Initial Mock NCRs
const DEFAULT_NCRS: NonConformanceReport[] = [];

// Initial Mock Lab Tests
const DEFAULT_LAB_TESTS: QCLabTest[] = [];

function getDisciplineLabel(disc: QCDiscipline) {
  const d = (disc || '').trim().toUpperCase();
  switch (d) {
    case 'CONCRETE':
    case 'بتن و سازه':
      return 'بتن و سازه';
    case 'REBAR':
    case 'آرماتوربندی':
      return 'آرماتوربندی';
    case 'FORMWORK':
    case 'قالب‌بندی':
      return 'قالب‌بندی';
    case 'EARTHWORK':
    case 'خاکبرداری':
    case 'خاکبرداری و زیرسازی':
      return 'خاکبرداری و زیرسازی';
    case 'WELDING':
    case 'جوشکاری و اسکلت':
    case 'جوشکاری و اسکلت فلزی':
      return 'جوشکاری و اسکلت فلزی';
    case 'MEP':
    case 'تاسیسات مکانیکی/برقی':
      return 'تاسیسات مکانیکی/برقی';
    case 'FINISHING':
    case 'نازک‌کاری و معماری':
      return 'نازک‌کاری و معماری';
    default:
      return disc || 'عمومی';
  }
}

function getLabTestTypeLabel(type: string) {
  if (!type) return 'سایر آزمایش‌ها';
  const t = type.trim().toUpperCase();
  switch (t) {
    case 'CONCRETE_CUBE':
    case 'CONCRETE_COMPRESSIVE':
    case 'آزمایش مقاومت بتن':
      return 'آزمایش مقاومت فشاری بتن';
    case 'CONCRETE_SLUMP':
    case 'آزمایش اسلامپ و دمای بتن':
      return 'آزمایش اسلامپ و دمای بتن';
    case 'STEEL_TENSILE':
    case 'آزمایش کشش و خم آرماتور':
      return 'آزمایش کشش و خم آرماتور';
    case 'SOIL_PROCTOR':
    case 'آزمایش دانسیته و تراکم خاک':
      return 'آزمایش دانسیته و تراکم خاک';
    case 'WELD_NDT':
    case 'تست غیرمخرب جوش (NDT)':
      return 'تست غیرمخرب جوش (NDT)';
    case 'AGGREGATE':
    case 'آزمایش دانه بندی مصالح':
      return 'آزمایش دانه بندی مصالح';
    case 'ASPHALT_MARSHALL':
    case 'آزمایش مارشال و تراکم آسفالت':
      return 'آزمایش مارشال و تراکم آسفالت';
    default:
      return type;
  }
}

function getItpPointLabel(pointType?: ITPPointType) {
  switch (pointType) {
    case 'HOLD':
      return 'H - نقطه توقف الزامی (Hold Point)';
    case 'WITNESS':
      return 'W - نقطه مشاهده (Witness Point)';
    case 'REVIEW':
      return 'R - بررسی مدارک (Review)';
    case 'SURVEILLANCE':
      return 'S - پایش مستمر (Surveillance)';
    default:
      return 'H - نقطه توقف الزامی (Hold Point)';
  }
}

function getDispositionLabel(disp?: NCRDisposition) {
  switch (QcService.normalizeNcrDisposition(disp as any)) {
    case 'REPAIR':
      return 'اصلاح و تعمیر موضعی (Repair)';
    case 'REWORK':
      return 'تخریب و اجرای مجدد (Rework / Reject)';
    case 'USE_AS_IS_DEDUCTION':
      return 'پذیرش مشروط با کسر بها (Concession)';
    case 'RETURN_TO_VENDOR':
      return 'مرجوع به تامین‌کننده (Return to Vendor)';
    default:
      return 'در انتظار تعیین تکلیف فنی';
  }
}

export default function QualityControl() {
  // Persistence & Live Active User
  const [currentUser, setCurrentUser] = useState(() => SystemAdminService.getCurrentUser());
  const canCreateQC = useMemo(
    () => (currentUser ? SystemAdminService.checkPermission(currentUser.id, ModuleId.QUALITY_CONTROL, 'create') : false),
    [currentUser]
  );

  // In-app Toast Notification (replaces native browser alert)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'warning' | 'info' } | null>(null);
  const showToast = useCallback((message: string, type: 'success' | 'error' | 'warning' | 'info' = 'info') => {
    if (type === 'success') appToast.success(message);
    else if (type === 'error') appToast.error(message);
    else if (type === 'warning') appToast.warning(message);
    else appToast.info(message);
    setToast(null);
  }, []);

  const [projects, setProjects] = useState<Project[]>(() => {
    const loaded = loadData('hamyar_projects', MOCK_PROJECTS);
    return Array.isArray(loaded) ? loaded : [];
  });

  const accessibleProjects = useMemo(() => {
    return projects.filter(p => SystemAdminService.canUserAccessProject(p.id, currentUser));
  }, [projects, currentUser]);

  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    const saved = localStorage.getItem('hamyar_selected_project_id');
    if (saved && saved !== 'undefined' && saved !== 'null') return saved;
    return '1';
  });

  useEffect(() => {
    if (accessibleProjects.length > 0 && !accessibleProjects.some(p => String(p.id) === String(selectedProjectId))) {
      setSelectedProjectId(String(accessibleProjects[0].id));
    }
  }, [accessibleProjects, selectedProjectId]);

  useEffect(() => {
    if (selectedProjectId) {
      localStorage.setItem('hamyar_selected_project_id', selectedProjectId);
    }
  }, [selectedProjectId]);

  const [inspections, setInspections] = useState<QCInspection[]>(() =>
    loadData('hamyar_qc_inspections', DEFAULT_INSPECTIONS)
  );

  const [ncrs, setNcrs] = useState<NonConformanceReport[]>(() =>
    QcService.sanitizeNcrs(loadData('hamyar_qc_ncrs', DEFAULT_NCRS))
  );
  const [labTests, setLabTests] = useState<QCLabTest[]>(() =>
    QcService.sanitizeLabTests(loadData('hamyar_qc_lab_tests', DEFAULT_LAB_TESTS))
  );
  const [standardChecklists, setStandardChecklists] = useState<StandardQCChecklist[]>(() =>
    loadData('hamyar_qc_checklists', DEFAULT_STANDARD_CHECKLISTS)
  );

  // Cross-Module Data (MRS, Permits, Minutes, Estimates, CBS, DCC Drawings) — live-refreshed, never clobbered on mount
  const [mrsRecords, setMrsRecords] = useState<MrsRecord[]>(() => QcService.loadFreshMrsRecords());
  const [workPermits, setWorkPermits] = useState<WorkPermit[]>(() => loadData('hamyar_permits', []));
  const [projectMinutes, setProjectMinutes] = useState<ProjectMinute[]>(() => loadData('hamyar_minutes', []));
  const [allEstimates, setAllEstimates] = useState<EstimateItem[]>(() => loadData('hamyar_estimates', []));
  const [allCbsNodes, setAllCbsNodes] = useState<any[]>(() => loadData('hamyar_cbs_nodes', []));
  const [dccDocuments, setDccDocuments] = useState<any[]>(() => DccService.getApprovedOrLatestDrawings(selectedProjectId));

  // Sync cross-module reference collections when updated in Technical Office, Execution, Contracts, DCC, or System Admin
  useEffect(() => {
    const syncExternalData = () => {
      setCurrentUser(SystemAdminService.getCurrentUser());
      const loadedProjects = loadData('hamyar_projects', MOCK_PROJECTS);
      if (Array.isArray(loadedProjects)) setProjects(loadedProjects);
      setMrsRecords(QcService.loadFreshMrsRecords());
      setWorkPermits(loadData('hamyar_permits', []));
      setProjectMinutes(loadData('hamyar_minutes', []));
      setAllEstimates(loadData('hamyar_estimates', []));
      setAllCbsNodes(loadData('hamyar_cbs_nodes', []));
      setDccDocuments(DccService.getApprovedOrLatestDrawings(selectedProjectId));
    };
    syncExternalData();
    const evs = [
      'storage',
      'focus',
      'user-changed',
      'projects-updated',
      'permits-updated',
      'minutes-updated',
      'metres-updated',
      'cbs-nodes-updated',
      'materials-updated',
      'hamyar-materials-extra-updated',
      'drawings-updated',
      'dcc-documents-updated',
    ];
    evs.forEach((ev) => window.addEventListener(ev, syncExternalData));
    return () => {
      evs.forEach((ev) => window.removeEventListener(ev, syncExternalData));
    };
  }, [selectedProjectId]);

  // Guarded persistence helpers (skip no-op writes on initial mount, flush backup sync & broadcast qc-updated)
  const isMountedRef = React.useRef({ inspections: false, ncrs: false, labTests: false, checklists: false });
  useEffect(() => {
    if (!isMountedRef.current.inspections) {
      isMountedRef.current.inspections = true;
      return;
    }
    QcService.saveInspections(inspections);
  }, [inspections]);

  useEffect(() => {
    if (!isMountedRef.current.ncrs) {
      isMountedRef.current.ncrs = true;
      return;
    }
    QcService.saveNcrs(ncrs);
  }, [ncrs]);

  useEffect(() => {
    if (!isMountedRef.current.labTests) {
      isMountedRef.current.labTests = true;
      return;
    }
    QcService.saveLabTests(labTests);
  }, [labTests]);

  useEffect(() => {
    if (!isMountedRef.current.checklists) {
      isMountedRef.current.checklists = true;
      return;
    }
    QcService.saveStandardChecklists(standardChecklists);
  }, [standardChecklists]);

  // Current User & Org Context for Workflow
  const userOrgType = useMemo(() => {
    return currentUser ? SystemAdminService.getOrganization(currentUser.orgId)?.type : undefined;
  }, [currentUser]);

  const [highlightedRecordId, setHighlightedRecordId] = useState<string | null>(null);

  // Listen for project change event
  useEffect(() => {
    const handleProjectChanged = (e?: Event) => {
      const customEvent = e as CustomEvent<{ projectId: string }>;
      const newProjId = customEvent?.detail?.projectId || localStorage.getItem('hamyar_selected_project_id');
      if (newProjId) {
        setSelectedProjectId(newProjId);
      }
    };
    window.addEventListener('project-changed', handleProjectChanged);
    return () => window.removeEventListener('project-changed', handleProjectChanged);
  }, []);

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

  const handleNcrRowClick = (ncrId: string) => {
    if (currentUser && unreadRecordIds.has(String(ncrId))) {
      NotificationService.markRecordAsRead(String(ncrId), currentUser.id);
      setUnreadRecordIds((prev) => {
        const next = new Set(prev);
        next.delete(String(ncrId));
        return next;
      });
    }
  };

  // Notification redirect listener for QC
  useEffect(() => {
    const handleGlobalClick = (e: Event) => {
      const customEvent = e as CustomEvent<Notification>;
      if (customEvent.detail && (customEvent.detail.module === "QC" || customEvent.detail.module === "quality-control")) {
        const recId = customEvent.detail.recordId;
        if (customEvent.detail.projectId) {
          setSelectedProjectId(customEvent.detail.projectId);
        }

        const notifDocCode = customEvent.detail.documentCode || '';
        const notifTitle = customEvent.detail.documentTitle || customEvent.detail.message || '';

        const isRfi = inspections.some(i => String(i.id) === String(recId) || (i.rfiNumber && i.rfiNumber === notifDocCode));
        const isLab = labTests.some(l => String(l.id) === String(recId) || (l.testNumber && l.testNumber === notifDocCode));
        const isNcr = ncrs.some(n => String(n.id) === String(recId) || (n.ncrNumber && n.ncrNumber === notifDocCode));

        let targetTab: 'inspections' | 'ncrs' | 'lab_tests' = 'ncrs';
        if (isRfi) targetTab = 'inspections';
        else if (isLab) targetTab = 'lab_tests';
        else if (isNcr) targetTab = 'ncrs';
        else if (notifTitle.includes('RFI') || notifTitle.includes('بازرسی') || notifDocCode.startsWith('RFI')) targetTab = 'inspections';
        else if (notifTitle.includes('آزمایش') || notifDocCode.startsWith('LAB')) targetTab = 'lab_tests';

        setActiveTab(targetTab);
        if (recId) {
          handleNcrRowClick(recId);
          setHighlightedRecordId(recId);
          setTimeout(() => {
            const el = document.getElementById(`record-${recId}`);
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 200);
          setTimeout(() => setHighlightedRecordId(null), 3500);
        }
      }
    };
    window.addEventListener("hamyar-notification-clicked", handleGlobalClick);

    // Also check URL parameters
    const params = new URLSearchParams(window.location.search);
    const recId = params.get('recordId');
    const tab = params.get('tab');
    const projId = params.get('projectId');
    if (projId) {
      setSelectedProjectId(projId);
    }
    if (recId) {
      let targetTab: 'inspections' | 'ncrs' | 'lab_tests' = 'ncrs';
      if (tab === 'inspections' || tab === 'rfi') targetTab = 'inspections';
      else if (tab === 'lab' || tab === 'lab_tests' || tab === 'tests') targetTab = 'lab_tests';
      else if (tab === 'ncrs' || tab === 'ncr') targetTab = 'ncrs';
      else {
        if (inspections.some(i => String(i.id) === String(recId))) targetTab = 'inspections';
        else if (labTests.some(l => String(l.id) === String(recId))) targetTab = 'lab_tests';
      }
      setActiveTab(targetTab);
      handleNcrRowClick(recId);
      setHighlightedRecordId(recId);
      setTimeout(() => {
        const el = document.getElementById(`record-${recId}`);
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
  }, [inspections, ncrs, labTests]);

  // Workflow Modal States
  const [isWorkflowModalOpen, setIsWorkflowModalOpen] = useState(false);
  const [workflowTarget, setWorkflowTarget] = useState<any | null>(null);
  const [workflowActionType, setWorkflowActionType] = useState<WorkflowAction | null>(null);
  const [workflowAssignee, setWorkflowAssignee] = useState<string>('');
  const [workflowComment, setWorkflowComment] = useState<string>('');

  // NCR Handoff Modal States
  const [isNcrHandoffModalOpen, setIsNcrHandoffModalOpen] = useState(false);
  const [ncrHandoffTarget, setNcrHandoffTarget] = useState<NonConformanceReport | null>(null);
  const [ncrHandoffType, setNcrHandoffType] = useState<'TO_CONSULTANT' | 'TO_CONTRACTOR' | 'TO_EMPLOYER' | null>(null);
  const [ncrHandoffAssignee, setNcrHandoffAssignee] = useState<string>('');
  const [ncrHandoffComment, setNcrHandoffComment] = useState<string>('');

  // Workflow History Modal State
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<any | null>(null);

  // Delete Target Confirmation State
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string; type: 'rfi' | 'ncr' | 'lab' | 'standard' } | null>(null);

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;

    const isSysAdmin = DocumentCascadeService.isSystemAdminUser(currentUser);
    const depCheck = QcService.checkDeletionDependencies({
      type: deleteTarget.type,
      id: deleteTarget.id,
      inspections,
      ncrs,
      labTests,
      permits: workPermits,
      isSystemAdmin: isSysAdmin,
    });

    if (!depCheck.allowed) {
      showToast(depCheck.reason || 'این سند دارای وابستگی فعال است و قابل حذف نیست.', 'error');
      setDeleteTarget(null);
      return;
    }

    if (deleteTarget.type === 'rfi') {
      const targetRfi = inspections.find((i) => i.id === deleteTarget.id);
      const nextInspections = inspections.filter((i) => i.id !== deleteTarget.id);
      setInspections(nextInspections);
      QcService.saveInspections(nextInspections);
      if (targetRfi) {
        DocumentCascadeService.cascadeOnQcRfiDeleted(selectedProjectId, targetRfi);
        setNcrs(QcService.sanitizeNcrs(loadData('hamyar_qc_ncrs', DEFAULT_NCRS)));
        setLabTests(QcService.sanitizeLabTests(loadData('hamyar_qc_lab_tests', DEFAULT_LAB_TESTS)));
      } else {
        DocumentCascadeService.afterDocumentDeleted({
          projectId: selectedProjectId,
          recordId: deleteTarget.id,
          affectedKeys: ['hamyar_qc_inspections'],
          eventsToDispatch: ['qc-updated'],
        });
      }
      QcService.logAudit(currentUser?.id, 'DELETE_QC_RFI', `حذف درخواست بازرسی کیفی: ${deleteTarget.title}`);
    } else if (deleteTarget.type === 'ncr') {
      const targetNcr = ncrs.find((n) => n.id === deleteTarget.id);
      const nextNcrs = ncrs.filter((n) => n.id !== deleteTarget.id);
      setNcrs(nextNcrs);
      QcService.saveNcrs(nextNcrs);
      DocumentCascadeService.afterDocumentDeleted({
        projectId: targetNcr?.projectId || selectedProjectId,
        recordId: deleteTarget.id,
        relatedIds: targetNcr?.ncrNumber ? [targetNcr.ncrNumber] : [],
        affectedKeys: ['hamyar_qc_ncrs'],
        eventsToDispatch: ['qc-updated'],
      });
      QcService.logAudit(currentUser?.id, 'DELETE_QC_NCR', `حذف گزارش عدم انطباق: ${deleteTarget.title}`);
    } else if (deleteTarget.type === 'lab') {
      const targetLab = labTests.find((l) => l.id === deleteTarget.id);
      const nextLabs = labTests.filter((l) => l.id !== deleteTarget.id);
      setLabTests(nextLabs);
      QcService.saveLabTests(nextLabs);
      if (targetLab) {
        DocumentCascadeService.cascadeOnQcLabTestDeleted(selectedProjectId, targetLab);
        setNcrs(QcService.sanitizeNcrs(loadData('hamyar_qc_ncrs', DEFAULT_NCRS)));
        setMrsRecords(QcService.loadFreshMrsRecords());
      } else {
        DocumentCascadeService.afterDocumentDeleted({
          projectId: selectedProjectId,
          recordId: deleteTarget.id,
          affectedKeys: ['hamyar_qc_lab_tests'],
          eventsToDispatch: ['qc-updated'],
        });
      }
      QcService.logAudit(currentUser?.id, 'DELETE_QC_LAB_TEST', `حذف شیت آزمایشگاه: ${deleteTarget.title}`);
    } else if (deleteTarget.type === 'standard') {
      const nextStandards = standardChecklists.filter((chk) => chk.id !== deleteTarget.id);
      setStandardChecklists(nextStandards);
      QcService.saveStandardChecklists(nextStandards);
      DocumentCascadeService.afterDocumentDeleted({
        projectId: selectedProjectId,
        recordId: deleteTarget.id,
        affectedKeys: ['hamyar_qc_checklists'],
        eventsToDispatch: ['qc-updated'],
      });
      QcService.logAudit(currentUser?.id, 'DELETE_QC_CHECKLIST', `حذف الگوی چک‌لیست مرجع: ${deleteTarget.title}`);
    }

    showToast(`«${deleteTarget.title}» با موفقیت حذف شد.`, 'success');
    setDeleteTarget(null);
  };

  // Form Controlled Dates for Auto-Slash formatting
  const [rfiRequestDate, setRfiRequestDate] = useState('');
  const [rfiInspectionDate, setRfiInspectionDate] = useState('');

  const [ncrIssueDate, setNcrIssueDate] = useState('');
  const [ncrDeadlineDate, setNcrDeadlineDate] = useState('');

  const [labSamplingDate, setLabSamplingDate] = useState('');
  const [labTestDate, setLabTestDate] = useState('');
  const [labSelectedMrsSerial, setLabSelectedMrsSerial] = useState('');
  const [labSelectedMrsItemId, setLabSelectedMrsItemId] = useState('');

  // Helper openers
  const openInspectionModal = (insp?: QCInspection | null) => {
    setEditingInspection(insp || null);
    setRfiRequestDate(insp?.requestDate || QcService.getTodayShamsiDate());
    setRfiInspectionDate(insp?.inspectionDate || '');
    setIsInspectionModalOpen(true);
  };

  const openNcrModal = (ncr?: NonConformanceReport | null, draft?: Partial<NonConformanceReport> | null) => {
    setEditingNcr(ncr || null);
    setPrefilledNcrDraft(draft || null);
    setNcrIssueDate(ncr?.issueDate || draft?.issueDate || QcService.getTodayShamsiDate());
    setNcrDeadlineDate(ncr?.deadlineDate || draft?.deadlineDate || '');
    setIsNcrModalOpen(true);
  };

  const [prefilledLabDraft, setPrefilledLabDraft] = useState<Partial<QCLabTest> | null>(null);

  const openLabTestModal = (lab?: QCLabTest | null, draft?: Partial<QCLabTest> | null) => {
    setEditingLabTest(lab || null);
    setPrefilledLabDraft(draft || null);
    setLabSamplingDate(lab?.samplingDate || draft?.samplingDate || QcService.getTodayShamsiDate());
    setLabTestDate(lab?.testDate || QcService.getTodayShamsiDate());
    setLabSelectedMrsSerial(lab?.linkedMrsSerial || draft?.linkedMrsSerial || '');
    setLabSelectedMrsItemId(lab?.linkedMrsItemId || draft?.linkedMrsItemId || '');
    setIsLabTestModalOpen(true);
  };

  const openWorkflowModal = (item: any, action: WorkflowAction) => {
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
    setIsWorkflowModalOpen(true);
  };

  const handleConfirmWorkflow = () => {
    if (!workflowTarget || !workflowActionType || !currentUser) return;
    try {
      const assigneeUser = workflowAssignee
        ? SystemAdminService.getUsers().find((u) => u.id === workflowAssignee)
        : undefined;

      const resolvedTargetOrg = WorkflowService.resolveTargetOrgForAction(
        workflowTarget,
        workflowActionType,
        currentUser,
        selectedProjectId,
      );
      const targetOrgId = resolvedTargetOrg?.id;

      const assigneeOrg = assigneeUser?.orgId
        ? SystemAdminService.getOrganization(assigneeUser.orgId)
        : undefined;
      const assigneeNameWithTitle = assigneeUser
        ? formatUserDisplayFormal(assigneeUser, assigneeOrg)
        : undefined;

      const shouldAttachSignature = ![
        'REJECT',
        'RETURN_TO_CONTRACTOR',
        'RETURN_TO_CONSULTANT',
      ].includes(workflowActionType);

      const updated = WorkflowService.performAction(
        workflowTarget,
        workflowActionType,
        currentUser,
        {
          assigneeId: workflowAssignee || undefined,
          assigneeName: assigneeNameWithTitle,
          comment: workflowComment.trim() || undefined,
          targetOrgId: targetOrgId,
          attachSignature: shouldAttachSignature,
        }
      );

      const docCode = workflowTarget.rfiNumber || workflowTarget.ncrNumber || workflowTarget.testNumber || '';

      if ('rfiNumber' in workflowTarget) {
        setInspections((prev) => prev.map((i) => (i.id === updated.id ? (updated as unknown as QCInspection) : i)));
      } else if ('ncrNumber' in workflowTarget) {
        setNcrs((prev) => prev.map((n) => (n.id === updated.id ? (updated as unknown as NonConformanceReport) : n)));
      } else if ('testNumber' in workflowTarget) {
        setLabTests((prev) => prev.map((l) => (l.id === updated.id ? (updated as unknown as QCLabTest) : l)));
      }

      QcService.logAudit(
        currentUser.id,
        `QC_WORKFLOW_${workflowActionType}`,
        `اجرای اقدام چرخه کار (${WorkflowService.getActionLabel(workflowActionType, userOrgType, currentUser.id)}) روی سند ${docCode}${assigneeNameWithTitle ? ` به ${assigneeNameWithTitle}` : ''}`
      );
      showToast(`عملیات گردش کار روی سند ${docCode} با موفقیت ثبت شد.`, 'success');

      setIsWorkflowModalOpen(false);
      setWorkflowTarget(null);
      setWorkflowActionType(null);
      setWorkflowAssignee('');
      setWorkflowComment('');
    } catch (err: any) {
      showToast(err.message || 'خطا در انجام تغییر چرخه کار', 'error');
    }
  };

  const handleConfirmNcrHandoff = () => {
    if (!ncrHandoffTarget || !ncrHandoffType || !currentUser) return;
    if (!ncrHandoffAssignee) {
      showToast('لطفاً کاربر مسئول دریافت‌کننده را انتخاب کنید.', 'warning');
      return;
    }
    try {
      const assigneeUser = SystemAdminService.getUsers().find((u) => u.id === ncrHandoffAssignee);
      if (!assigneeUser) return;

      const assigneeOrg = SystemAdminService.getOrganization(assigneeUser.orgId);
      const assigneeNameWithTitle = formatUserDisplayFormal(assigneeUser, assigneeOrg);

      const actorOrg = SystemAdminService.getOrganization(currentUser.orgId);
      const actorNameWithTitle = formatUserDisplayFormal(currentUser, actorOrg);
      const actorSignature = HRService.getUserSignature(currentUser) || (currentUser as any)?.signature;
      const actorProfile = HRService.getUserHRProfile(currentUser);

      const currentWorkflowStatus = ncrHandoffTarget.workflowStatus || WorkflowStatus.DRAFT;
      let nextStatus: WorkflowStatus = WorkflowStatus.SENT_TO_CONSULTANT;
      let action: WorkflowAction = 'SEND_TO_CONSULTANT';

      if (ncrHandoffType === 'TO_CONSULTANT') {
        nextStatus = WorkflowStatus.SENT_TO_CONSULTANT;
        action = 'SEND_TO_CONSULTANT';
      } else if (ncrHandoffType === 'TO_EMPLOYER') {
        nextStatus = WorkflowStatus.SENT_TO_EMPLOYER;
        action = 'SEND_TO_EMPLOYER';
      } else {
        nextStatus = WorkflowStatus.IN_REVIEW;
        action = 'SEND_TO_CONTRACTOR';
      }

      const nextOrgId = assigneeUser.orgId;

      const event: WorkflowEvent = {
        id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : 'ev-' + Math.random().toString(36).substr(2, 9),
        timestamp: Date.now(),
        action: action as WorkflowAction,
        fromStatus: currentWorkflowStatus as WorkflowStatus,
        toStatus: nextStatus,
        actorUserId: currentUser.id,
        actorName: actorNameWithTitle,
        actorTitle: actorProfile?.jobTitle || currentUser.jobTitle,
        actorOrgId: currentUser.orgId,
        actorOrgName: actorOrg?.name,
        actorOrgType: actorOrg?.type,
        assigneeUserId: assigneeUser.id,
        assigneeName: assigneeNameWithTitle,
        comment: ncrHandoffComment.trim() || undefined,
        signature: actorSignature,
        signatureDate: formatSignatureDate(),
      } as WorkflowEvent;

      const updatedNcr: NonConformanceReport = {
        ...ncrHandoffTarget,
        status: ncrHandoffTarget.status || 'OPEN',
        workflowStatus: nextStatus,
        currentOrgId: nextOrgId,
        assigneeId: assigneeUser.id,
        assigneeName: assigneeNameWithTitle,
        workflowHistory: [...(ncrHandoffTarget.workflowHistory || []), event]
      };

      setNcrs((prev) => prev.map((n) => (n.id === updatedNcr.id ? updatedNcr : n)));

      QcService.logAudit(
        currentUser.id,
        `NCR_HANDOFF_${ncrHandoffType}`,
        `ارجاع گزارش عدم انطباق ${updatedNcr.ncrNumber} به ${assigneeNameWithTitle}`
      );

      // Trigger Notification
      try {
        const docCode = updatedNcr.ncrNumber;
        const itemTitle = `گزارش عدم انطباق NCR شماره ${docCode}`;
        NotificationService.createNotification(
          'WORKFLOW',
          action as any,
          'QC',
          updatedNcr as any,
          currentUser,
          assigneeUser.id,
          nextOrgId,
          `${itemTitle} به شما ارجاع شد.`
        );
      } catch (err) {
        console.error('Notification failed', err);
      }

      showToast(`گزارش عدم انطباق ${updatedNcr.ncrNumber} با موفقیت ارجاع شد.`, 'success');

      setIsNcrHandoffModalOpen(false);
      setNcrHandoffTarget(null);
      setNcrHandoffType(null);
      setNcrHandoffAssignee('');
      setNcrHandoffComment('');
    } catch (err: any) {
      showToast(err.message || 'خطا در ارجاع عدم انطباق', 'error');
    }
  };

  // Helper for Visibility Logic (Unified Project & Organization Visibility)
  const checkItemVisibility = useCallback(
    (item: any) => {
      if (!currentUser || !item) return false;
      return WorkflowService.isDocumentVisibleToUser(item, currentUser, {
        projectId: String(item.projectId || selectedProjectId || ''),
      });
    },
    [currentUser, selectedProjectId],
  );

  const filterWorkflowUsers = (users: any[], currentUser: any) => {
    if (!currentUser) return users;
    
    const isCurrentUser = (u: any) =>
      u.id === currentUser.id ||
      (currentUser.username && u.username === currentUser.username);

    const isSystemAdmin = currentUser.role === 'SYSTEM_ADMIN';
    if (isSystemAdmin) {
       return users.filter(u => !isCurrentUser(u));
    }

    const ut = (currentUser.jobTitle || "").trim();
    const ul = (currentUser.jobLevel || "").trim();
    
    const isCurrentUserPM = currentUser.role === 'ORG_ADMIN' || ut.includes('مدیر پروژه') || ul.includes('مدیر پروژه') || currentUser.username === 'e-pm' || currentUser.id === 'e-pm';
    const isCurrentUserWorkshopManager = ut.includes('سرپرست کارگاه') || ul.includes('سرپرست کارگاه');
    
    const isExpertOrUnitSupervisor = (
      ut.includes("کارشناس") || ul.includes("کارشناس") ||
      ut.includes("سرپرست واحد") || ul.includes("سرپرست واحد")
    );

    return users.filter(u => {
      if (isCurrentUser(u)) return false;

      const isSameOrg = u.orgId === currentUser.orgId;
      const isTargetPM = u.role === 'ORG_ADMIN' || (u.jobTitle || '').includes('مدیر پروژه') || (u.jobLevel || '').includes('مدیر پروژه') || u.username === 'e-pm' || u.id === 'e-pm';
      const isTargetWorkshopManager = (u.jobTitle || '').includes('سرپرست کارگاه') || (u.jobLevel || '').includes('سرپرست کارگاه');

      if (isTargetPM && !isCurrentUserWorkshopManager && !(isCurrentUserPM && !isSameOrg)) {
        return false;
      }

      if (isSameOrg) {
        if (isExpertOrUnitSupervisor) {
          return !isTargetPM;
        }
        if (isCurrentUserPM || isCurrentUserWorkshopManager) {
          return true;
        }
        return !isTargetPM;
      } else {
        if (isCurrentUserPM || isCurrentUserWorkshopManager) {
          return isTargetPM || isTargetWorkshopManager;
        }
        return false;
      }
    });
  };

  const getWorkflowTargetUsers = (action: WorkflowAction, target: any, currentUser: any) => {
    if (!currentUser) return [];
    const isSystemAdmin = currentUser.role === 'SYSTEM_ADMIN';
    let users = SystemAdminService.getUsers().filter((u) => u.isActive);

    if (action === "SEND_TO_CONSULTANT" || action === "RETURN_TO_CONSULTANT") {
      if (!isSystemAdmin) {
        const orgs = SystemAdminService.getOrganizations();
        const consultantOrg = orgs.find((o) => o.type === OrganizationType.CONSULTANT);
        if (consultantOrg) {
          users = users.filter((u) => u.orgId === consultantOrg.id);
        } else {
          users = [];
        }
      }
    } else if (action === "SEND_TO_EMPLOYER") {
      if (!isSystemAdmin) {
        const orgs = SystemAdminService.getOrganizations();
        const employerOrg = orgs.find((o) => o.type === OrganizationType.EMPLOYER);
        if (employerOrg) {
          users = users.filter((u) => u.orgId === employerOrg.id);
        } else {
          users = [];
        }
      }
    } else if (action === "RETURN_TO_CONTRACTOR") {
      if (!isSystemAdmin) {
        const orgs = SystemAdminService.getOrganizations();
        const targetOrgId = target?.ownerOrgId;
        const contractorOrg = targetOrgId
          ? orgs.find((o) => o.id === targetOrgId)
          : orgs.find((o) => o.type === OrganizationType.CONTRACTOR);
        if (contractorOrg) {
          users = users.filter((u) => u.orgId === contractorOrg.id);
        } else {
          users = [];
        }
      }
    } else {
      // SUBMIT, RESUBMIT, APPROVE, REASSIGN, REJECT
      if (!isSystemAdmin) {
        users = users.filter((u) => u.orgId === currentUser.orgId);
      }
    }

    return filterWorkflowUsers(users, currentUser);
  };

  const isReassignSender = useCallback(
    (item: any) => {
      if (!currentUser || !item) return false;
      return QcService.isQcDocLockedForSender(item, currentUser);
    },
    [currentUser]
  );

  const getNcrCreatorOrgType = (ncr: NonConformanceReport) => {
    if (!ncr.ownerOrgId) return null;
    const org = SystemAdminService.getOrganizations().find(o => o.id === ncr.ownerOrgId);
    return org ? org.type : null;
  };

  const canSendNcrToConsultant = (ncr: NonConformanceReport) => {
    if (!currentUser) return false;
    const ut = (currentUser.jobTitle || "").trim();
    const ul = (currentUser.jobLevel || "").trim();
    const isPMOrWM = ut.includes('مدیر پروژه') || ul.includes('مدیر پروژه') || ut.includes('سرپرست کارگاه') || ul.includes('سرپرست کارگاه') || currentUser.role === 'SYSTEM_ADMIN';
    if (!isPMOrWM) return false;
    
    const currentOrgId = ncr.currentOrgId || ncr.ownerOrgId;
    if (currentOrgId !== currentUser.orgId && currentUser.role !== 'SYSTEM_ADMIN') return false;
    
    const creatorOrgType = getNcrCreatorOrgType(ncr);
    // When contractor creates NCR: "ارسال به مشاور" button is NOT shown
    if (creatorOrgType === 'CONTRACTOR') return false;
    // When employer creates NCR: Employer can send to consultant
    if (creatorOrgType === 'EMPLOYER') {
      return userOrgType === 'EMPLOYER' || currentUser.role === 'SYSTEM_ADMIN';
    }
    return false;
  };

  const canSendNcrToContractor = (ncr: NonConformanceReport) => {
    if (!currentUser) return false;
    const ut = (currentUser.jobTitle || "").trim();
    const ul = (currentUser.jobLevel || "").trim();
    const isPMOrWM = ut.includes('مدیر پروژه') || ul.includes('مدیر پروژه') || ut.includes('سرپرست کارگاه') || ul.includes('سرپرست کارگاه') || currentUser.role === 'SYSTEM_ADMIN';
    if (!isPMOrWM) return false;
    
    const creatorOrgType = getNcrCreatorOrgType(ncr);
    // When contractor creates NCR: "ارسال به پیمانکار" button is NOT shown
    if (creatorOrgType === 'CONTRACTOR') return false;

    // Check if NCR has ALREADY been sent to contractor (hide button after sending)
    const alreadySentToContractor = ncr.workflowHistory?.some(
      e => e.action === 'RETURN_TO_CONTRACTOR' || e.action === 'SEND_TO_CONTRACTOR'
    ) || false;
    if (alreadySentToContractor) return false;

    const currentOrgId = ncr.currentOrgId || ncr.ownerOrgId;

    // When consultant creates NCR: Consultant (owner/current) or Employer (if sent to employer) can send to contractor
    if (creatorOrgType === 'CONSULTANT') {
      if (currentUser.role === 'SYSTEM_ADMIN') return true;
      if (userOrgType === 'CONSULTANT' && (ncr.ownerOrgId === currentUser.orgId || currentOrgId === currentUser.orgId)) {
        return true;
      }
      if (userOrgType === 'EMPLOYER' && currentOrgId === currentUser.orgId) {
        return true;
      }
      return false;
    }

    // When employer creates NCR: Employer/Consultant can send to contractor
    if (creatorOrgType === 'EMPLOYER') {
      if (currentOrgId !== currentUser.orgId && currentUser.role !== 'SYSTEM_ADMIN') return false;
      return userOrgType === 'EMPLOYER' || userOrgType === 'CONSULTANT' || currentUser.role === 'SYSTEM_ADMIN';
    }

    return false;
  };

  const canSendNcrToEmployer = (ncr: NonConformanceReport) => {
    if (!currentUser) return false;
    const ut = (currentUser.jobTitle || "").trim();
    const ul = (currentUser.jobLevel || "").trim();
    const isPMOrWM = ut.includes('مدیر پروژه') || ul.includes('مدیر پروژه') || ut.includes('سرپرست کارگاه') || ul.includes('سرپرست کارگاه') || currentUser.role === 'SYSTEM_ADMIN';
    if (!isPMOrWM) return false;
    
    const creatorOrgType = getNcrCreatorOrgType(ncr);
    // When consultant creates NCR: Consultant can send to employer if not already sent
    if (creatorOrgType === 'CONSULTANT') {
      const alreadySentToEmployer = ncr.workflowHistory?.some(e => e.action === 'SEND_TO_EMPLOYER') || false;
      if (alreadySentToEmployer) return false;

      const currentOrgId = ncr.currentOrgId || ncr.ownerOrgId;
      if (currentUser.role === 'SYSTEM_ADMIN') return true;
      if (userOrgType === 'CONSULTANT' && (ncr.ownerOrgId === currentUser.orgId || currentOrgId === currentUser.orgId)) {
        return true;
      }
      return false;
    }
    return false;
  };

  // Main UI Tabs
  const [activeTab, setActiveTab] = useState<'inspections' | 'ncrs' | 'lab_tests' | 'standards' | 'analytics_mrs'>('inspections');

  // Filters & Search
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [disciplineFilter, setDisciplineFilter] = useState<string>('ALL');
  const [labStatusFilter, setLabStatusFilter] = useState<string>('ALL');
  const [labTypeFilter, setLabTypeFilter] = useState<string>('ALL');

  // Reset shared statusFilter when switching tabs so RFI/NCR filters never collide
  useEffect(() => {
    setStatusFilter('ALL');
  }, [activeTab]);

  // Modal Controls
  const [isInspectionModalOpen, setIsInspectionModalOpen] = useState(false);
  const [editingInspection, setEditingInspection] = useState<QCInspection | null>(null);
  
  const [isChecklistEvalModalOpen, setIsChecklistEvalModalOpen] = useState(false);
  const [activeInspectionForEval, setActiveInspectionForEval] = useState<QCInspection | null>(null);

  const [isNcrModalOpen, setIsNcrModalOpen] = useState(false);
  const [editingNcr, setEditingNcr] = useState<NonConformanceReport | null>(null);
  const [prefilledNcrDraft, setPrefilledNcrDraft] = useState<Partial<NonConformanceReport> | null>(null);

  const isNcrRestricted = useMemo(() => {
    if (!editingNcr || !currentUser) return false;
    if (currentUser.role === 'SYSTEM_ADMIN') return false;
    return editingNcr.ownerOrgId ? editingNcr.ownerOrgId !== currentUser.orgId : false;
  }, [editingNcr, currentUser]);

  const isContractorRestricted = isNcrRestricted;

  const isStatusDisabled = useMemo(() => {
    if (currentUser?.role === 'SYSTEM_ADMIN' || userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER') {
      return false;
    }
    return true;
  }, [currentUser, userOrgType]);

  const isDeadlineDisabled = useMemo(() => {
    if (currentUser?.role === 'SYSTEM_ADMIN') return false;
    if (userOrgType === 'CONTRACTOR') return true;
    return false;
  }, [currentUser, userOrgType]);

  const [isLabTestModalOpen, setIsLabTestModalOpen] = useState(false);
  const [editingLabTest, setEditingLabTest] = useState<QCLabTest | null>(null);

  const [officialPrintState, setOfficialPrintState] = useState<QcPrintModalInitialState | null>(null);

  // Reference Checklist Bank States
  const [isStdChecklistModalOpen, setIsStdChecklistModalOpen] = useState(false);
  const [editingStdChecklist, setEditingStdChecklist] = useState<StandardQCChecklist | null>(null);
  const [stdChecklistItems, setStdChecklistItems] = useState<string[]>([]);

  const handleOpenAddStdChecklist = () => {
    setEditingStdChecklist(null);
    setStdChecklistItems(['']);
    setIsStdChecklistModalOpen(true);
  };

  const handleOpenEditStdChecklist = (chk: StandardQCChecklist) => {
    setEditingStdChecklist(chk);
    setStdChecklistItems(chk.items && chk.items.length > 0 ? [...chk.items] : ['']);
    setIsStdChecklistModalOpen(true);
  };

  const handleAddStdChecklistItemField = () => {
    setStdChecklistItems(prev => [...prev, '']);
  };

  const handleRemoveStdChecklistItemField = (index: number) => {
    setStdChecklistItems(prev => prev.filter((_, i) => i !== index));
  };

  const handleStdChecklistItemFieldChange = (index: number, value: string) => {
    setStdChecklistItems(prev => {
      const updated = [...prev];
      updated[index] = value;
      return updated;
    });
  };

  const handleSaveStdChecklist = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const title = formData.get('title') as string;
    const category = formData.get('category') as string;
    const discipline = formData.get('discipline') as string;
    const itpPointType = ((formData.get('itpPointType') as string) || 'HOLD') as ITPPointType;
    const referenceStandard = (formData.get('referenceStandard') as string) || '';

    const filteredItems = stdChecklistItems.map(item => item.trim()).filter(item => item !== '');

    if (!title?.trim() || !category?.trim() || filteredItems.length === 0) {
      showToast('لطفاً عنوان، دسته‌بندی و حداقل یک بند کنترلی معتبر وارد کنید.', 'warning');
      return;
    }

    if (editingStdChecklist) {
      setStandardChecklists(prev =>
        prev.map(chk =>
          chk.id === editingStdChecklist.id
            ? { ...chk, title, category, discipline, itpPointType, referenceStandard, items: filteredItems }
            : chk
        )
      );
      QcService.logAudit(currentUser?.id, 'EDIT_QC_CHECKLIST', `ویرایش چک‌لیست مرجع: ${title}`);
      showToast(`چک‌لیست مرجع «${title}» با موفقیت به‌روزرسانی شد.`, 'success');
    } else {
      const newChecklist: StandardQCChecklist = {
        id: `std_${Date.now()}`,
        discipline,
        title,
        category,
        itpPointType,
        referenceStandard,
        items: filteredItems,
      };
      setStandardChecklists(prev => [...prev, newChecklist]);
      QcService.logAudit(currentUser?.id, 'CREATE_QC_CHECKLIST', `ایجاد چک‌لیست مرجع جدید: ${title}`);
      showToast(`چک‌لیست مرجع «${title}» با موفقیت ثبت شد.`, 'success');
    }

    setIsStdChecklistModalOpen(false);
    setEditingStdChecklist(null);
  };

  // Current Project & 4 Contract Types Normalization
  const currentProject = useMemo(() => {
    return projects.find((p) => String(p.id) === String(selectedProjectId)) || projects[0] || ({} as Project);
  }, [projects, selectedProjectId]);

  const normalizedContractType = useMemo(() => {
    return QcService.normalizeContractType(currentProject?.contractType);
  }, [currentProject]);

  const contractProfile = useMemo(() => {
    return QcService.getContractProfile(normalizedContractType);
  }, [normalizedContractType]);

  const contractTypeLabel = contractProfile.label;

  // Project-scoped WBS/CBS/Milestone items, BOQ items, Permits, Minutes, DCC Drawings, and MRS records
  const projectWbsOptions = useMemo(() => {
    const cbsMap = currentProject?.wbsScheduleMapping || currentProject?.cbsMapping || [];
    if (cbsMap.length > 0) {
      return cbsMap.map(item => ({
        code: item.cbsCode,
        title: item.description || item.cbsCode,
        weightPercent: item.weightPercent,
        milestoneCondition: item.milestoneCondition,
        allocatedAmount: item.allocatedAmount
      }));
    }
    const projNodes = allCbsNodes.filter((n: any) => String(n.projectId) === String(selectedProjectId));
    return projNodes.map((n: any) => ({
      code: n.code || n.wbsCode || n.id,
      title: n.title || n.description || n.name || n.code,
      weightPercent: n.weightPercent || 0,
      milestoneCondition: n.milestoneCondition || '',
      allocatedAmount: n.allocatedAmount || 0
    }));
  }, [currentProject, allCbsNodes, selectedProjectId]);

  const projectBoqOptions = useMemo(() => {
    const boqFromProj = currentProject?.boqEstimateItems || [];
    const boqFromStorage = allEstimates.filter(e => String(e.projectId) === String(selectedProjectId));
    const combined = [...boqFromProj, ...boqFromStorage];
    const seen = new Set<string>();
    return combined.filter(item => {
      const k = item.itemCode || item.code || item.id;
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [currentProject, allEstimates, selectedProjectId]);

  const projectPermits = useMemo(() => {
    return workPermits.filter(p => String(p.projectId) === String(selectedProjectId));
  }, [workPermits, selectedProjectId]);

  const projectMinutesList = useMemo(() => {
    return projectMinutes.filter(m => String(m.projectId) === String(selectedProjectId));
  }, [projectMinutes, selectedProjectId]);

  const projectMrsList = useMemo(() => {
    return mrsRecords.filter(m => String(m.projectId) === String(selectedProjectId));
  }, [mrsRecords, selectedProjectId]);

  const projectDccDrawings = useMemo(() => {
    return dccDocuments.filter((d: any) => {
      const sameProj = !d.projectId || String(d.projectId) === String(selectedProjectId);
      return sameProj && !d.isSuperseded && (d.documentNumber || d.documentCode || d.docNumber || d.code || d.title);
    });
  }, [dccDocuments, selectedProjectId]);

  // Direct handler to update MRS Material Item QC Status & Test Sheet No from QC Module (reads fresh MRS first, flushes sync & emits materials-updated)
  const handleUpdateMrsItemQcStatus = (
    mrsId: string,
    itemId: string,
    newQcStatus: 'APPROVED' | 'CONDITIONAL' | 'REJECTED' | 'PENDING_LAB',
    testSheetNo?: string
  ) => {
    const updatedMrs = QcService.updateMrsItemQcStatus(mrsId, itemId, newQcStatus, testSheetNo);
    setMrsRecords(updatedMrs);
    const targetMrs = updatedMrs.find((m) => m.id === mrsId);
    const targetItem = targetMrs?.items?.find((it) => it.id === itemId);
    QcService.logAudit(
      currentUser?.id,
      'UPDATE_MRS_QC_STATUS',
      `تغییر وضعیت کنترل کیفیت قلم «${targetItem?.materialName || itemId}» در محموله ${targetMrs?.serialNumber || mrsId} به ${newQcStatus}`
    );
    showToast(`وضعیت کیفی مصالح در محموله ${targetMrs?.serialNumber || ''} به‌روزرسانی و همگام‌سازی شد.`, 'success');
  };

  // One-click NCR Creation from a Rejected/Conditional RFI
  const handleCreateNcrFromRfi = (insp: QCInspection) => {
    const failedItemsText = insp.checklists
      .filter(c => c.status === 'FAILED' || c.status === 'REJECTED' || c.status === 'CONDITIONAL')
      .map(c => `- ${c.title}${c.remarks ? ` (${c.remarks})` : ''}`)
      .join('\n');

    setEditingNcr(null);
    setPrefilledNcrDraft({
      title: `عدم انطباق ناشی از بازرسی ${insp.rfiNumber}: ${insp.title}`,
      location: insp.location,
      discipline: insp.discipline,
      severity: insp.itpPointType === 'HOLD' ? 'CRITICAL' : 'HIGH',
      issuedBy: insp.inspector || currentUser?.fullName || 'دستگاه نظارت مقیم',
      responsibleParty: insp.contractor || currentProject?.contractorName || 'پیمانکار پروژه',
      sourceRfiNumber: insp.rfiNumber,
      wbsCode: insp.wbsCode,
      wbsTitle: insp.wbsTitle,
      boqItemCode: insp.boqItemCode,
      linkedMrsSerial: insp.linkedMrsSerial,
      disposition: 'REWORK',
      blocksMilestonePayment: contractProfile.defaultBlocksPaymentOnNcr,
      isReimbursableInCostPlus: false,
      description: `پیرو درخواست بازرسی شماره ${insp.rfiNumber} در موقعیت ${insp.location}، موارد عدم انطباق زیر مشاهده گردید:\n${failedItemsText || insp.inspectorComments || insp.description || 'عدم انطباق با مشخصات فنی و نقشه‌های اجرایی'}`
    });
    setNcrIssueDate(QcService.getTodayShamsiDate());
    setNcrDeadlineDate('');
    setIsNcrModalOpen(true);
  };

  // One-click NCR Creation from a Non-Compliant Lab Test
  const handleCreateNcrFromLab = (lab: QCLabTest) => {
    setEditingNcr(null);
    setPrefilledNcrDraft({
      title: `عدم انطباق نتیجه آزمایش ${lab.testNumber}: ${getLabTestTypeLabel(lab.testType)}`,
      location: lab.sampleLocation,
      discipline: lab.testType.includes('STEEL') ? 'REBAR' : lab.testType.includes('WELD') ? 'WELDING' : lab.testType.includes('SOIL') ? 'EARTHWORK' : 'CONCRETE',
      severity: 'CRITICAL',
      issuedBy: currentUser?.fullName || 'دستگاه نظارت مقیم',
      responsibleParty: currentProject?.contractorName || 'پیمانکار پروژه',
      sourceLabTestNumber: lab.testNumber,
      sourceRfiNumber: lab.linkedRfiNumber,
      linkedMrsSerial: lab.linkedMrsSerial,
      wbsCode: lab.wbsCode,
      boqItemCode: lab.boqItemCode,
      disposition: lab.linkedMrsSerial ? 'RETURN_TO_VENDOR' : 'REWORK',
      blocksMilestonePayment: contractProfile.defaultBlocksPaymentOnNcr,
      isReimbursableInCostPlus: false,
      description: `پیرو شیت آزمایش شماره ${lab.testNumber} (${getLabTestTypeLabel(lab.testType)}) در آزمایشگاه ${lab.labName}، نتیجه حاصل‌شده (${lab.resultValue}) با معیار طرح (${lab.designSpecification}) مطابقت ندارد.`
    });
    setNcrIssueDate(QcService.getTodayShamsiDate());
    setNcrDeadlineDate('');
    setIsNcrModalOpen(true);
  };

  // Unique Disciplines from standardChecklists
  const uniqueDisciplines = useMemo(() => {
    const list = standardChecklists
      .map((chk) => chk.discipline?.trim())
      .filter((disc): disc is string => !!disc);
    if (editingInspection?.discipline) {
      list.push(editingInspection.discipline.trim());
    }
    
    const seenLabels = new Set<string>();
    const result: string[] = [];
    
    for (const disc of list) {
      const label = getDisciplineLabel(disc);
      if (!seenLabels.has(label)) {
        seenLabels.add(label);
        result.push(disc);
      }
    }
    return result;
  }, [standardChecklists, editingInspection]);

  // Unique Disciplines from registered inspections (RFIs)
  const uniqueInspectionDisciplines = useMemo(() => {
    const list = inspections
      .filter((item) => !selectedProjectId || String(item.projectId) === String(selectedProjectId))
      .map((item) => item.discipline?.trim())
      .filter((disc): disc is string => !!disc);
    
    const seenLabels = new Set<string>();
    const uniqueList: { value: string; label: string }[] = [];
    
    for (const disc of list) {
      const label = getDisciplineLabel(disc);
      if (!seenLabels.has(label)) {
        seenLabels.add(label);
        uniqueList.push({ value: disc, label });
      }
    }
    return uniqueList;
  }, [inspections, selectedProjectId]);

  // Unique Lab Test Types from registered lab tests
  const uniqueLabTestTypes = useMemo(() => {
    const list = labTests
      .filter((item) => !selectedProjectId || String(item.projectId) === String(selectedProjectId))
      .map((item) => item.testType?.trim())
      .filter((type): type is string => !!type);

    const seenLabels = new Set<string>();
    const uniqueList: { value: string; label: string }[] = [];

    for (const type of list) {
      const label = getLabTestTypeLabel(type);
      if (!seenLabels.has(label)) {
        seenLabels.add(label);
        uniqueList.push({ value: type, label });
      }
    }
    return uniqueList;
  }, [labTests, selectedProjectId]);

  // Helper to calculate effective RFI inspection status
  const getEffectiveInspectionStatus = useCallback((insp: QCInspection): 'APPROVED' | 'CONDITIONAL' | 'REJECTED' | 'PENDING' => {
    if (insp.status === 'APPROVED' || insp.status === 'PASSED') return 'APPROVED';
    if (insp.status === 'CONDITIONAL') return 'CONDITIONAL';
    if (insp.status === 'REJECTED' || insp.status === 'FAILED') return 'REJECTED';
    
    if (
      insp.workflowStatus === WorkflowStatus.APPROVED_BY_EMPLOYER ||
      insp.workflowStatus === WorkflowStatus.APPROVED_BY_CONSULTANT ||
      insp.workflowStatus === WorkflowStatus.APPROVED_INTERNAL
    ) {
      return 'APPROVED';
    }
    if (insp.workflowStatus === WorkflowStatus.REJECTED) {
      return 'REJECTED';
    }

    if (insp.checklists && insp.checklists.length > 0) {
      const hasFailed = insp.checklists.some((c) => c.status === 'FAILED' || c.status === 'REJECTED');
      const hasConditional = insp.checklists.some((c) => c.status === 'CONDITIONAL');
      const applicableItems = insp.checklists.filter((c) => c.status !== 'NOT_APPLICABLE');
      const allPassed = applicableItems.length > 0 && applicableItems.every((c) => c.status === 'PASSED' || c.status === 'APPROVED');
      if (hasFailed) return 'REJECTED';
      if (hasConditional) return 'CONDITIONAL';
      if (allPassed) return 'APPROVED';
    }

    return 'PENDING';
  }, []);

  // Filtered Inspections
  const filteredInspections = useMemo(() => {
    return inspections.filter((item) => {
      const matchProject = !selectedProjectId || String(item.projectId) === String(selectedProjectId);
      const matchSearch =
        item.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.rfiNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.location.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.wbsCode || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.boqItemCode || '').toLowerCase().includes(searchTerm.toLowerCase());
      const effStatus = getEffectiveInspectionStatus(item);
      const matchStatus =
        statusFilter === 'ALL' ||
        effStatus === statusFilter ||
        (statusFilter === 'APPROVED' && (effStatus === 'APPROVED' || item.status === 'PASSED')) ||
        (statusFilter === 'REJECTED' && (effStatus === 'REJECTED' || item.status === 'FAILED'));
      const matchDiscipline =
        disciplineFilter === 'ALL' ||
        item.discipline === disciplineFilter ||
        getDisciplineLabel(item.discipline) === getDisciplineLabel(disciplineFilter);
      return matchProject && matchSearch && matchStatus && matchDiscipline && checkItemVisibility(item);
    });
  }, [inspections, selectedProjectId, searchTerm, statusFilter, disciplineFilter, checkItemVisibility, getEffectiveInspectionStatus]);

  // Filtered NCRs
  const filteredNcrs = useMemo(() => {
    return ncrs.filter((item) => {
      const matchProject = !selectedProjectId || String(item.projectId) === String(selectedProjectId);
      const matchSearch =
        item.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.ncrNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.location.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.wbsCode || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.sourceRfiNumber || '').toLowerCase().includes(searchTerm.toLowerCase());
      const matchStatus = statusFilter === 'ALL' || item.status === statusFilter;
      return matchProject && matchSearch && matchStatus && checkItemVisibility(item);
    });
  }, [ncrs, selectedProjectId, searchTerm, statusFilter, checkItemVisibility]);

  // Filtered Lab Tests
  const filteredLabTests = useMemo(() => {
    return labTests.filter((item) => {
      const matchProject = !selectedProjectId || String(item.projectId) === String(selectedProjectId);
      const matchSearch =
        item.testNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.sampleLocation.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.labName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.linkedMrsSerial || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.linkedRfiNumber || '').toLowerCase().includes(searchTerm.toLowerCase());

      const effectiveStatus = 
        (item.employerComplianceStatus && item.employerComplianceStatus !== 'PENDING') ? item.employerComplianceStatus :
        (item.consultantComplianceStatus && item.consultantComplianceStatus !== 'PENDING') ? item.consultantComplianceStatus :
        (item.complianceStatus && item.complianceStatus !== 'PENDING') ? item.complianceStatus : 'PENDING';

      const matchStatus = labStatusFilter === 'ALL' || effectiveStatus === labStatusFilter;
      const matchType =
        labTypeFilter === 'ALL' ||
        item.testType === labTypeFilter ||
        getLabTestTypeLabel(item.testType) === getLabTestTypeLabel(labTypeFilter);

      return matchProject && matchSearch && matchStatus && matchType && checkItemVisibility(item);
    });
  }, [labTests, selectedProjectId, searchTerm, labStatusFilter, labTypeFilter, checkItemVisibility]);

  // Stats Calculations
  const projectInspections = useMemo(() => {
    return inspections.filter((i) => (!selectedProjectId || String(i.projectId) === String(selectedProjectId)) && checkItemVisibility(i));
  }, [inspections, selectedProjectId, checkItemVisibility]);

  const approvedCount = useMemo(() => projectInspections.filter((i) => getEffectiveInspectionStatus(i) === 'APPROVED').length, [projectInspections, getEffectiveInspectionStatus]);
  const conditionalCount = useMemo(() => projectInspections.filter((i) => getEffectiveInspectionStatus(i) === 'CONDITIONAL').length, [projectInspections, getEffectiveInspectionStatus]);
  const rejectedCount = useMemo(() => projectInspections.filter((i) => getEffectiveInspectionStatus(i) === 'REJECTED').length, [projectInspections, getEffectiveInspectionStatus]);
  const pendingCount = useMemo(() => projectInspections.filter((i) => getEffectiveInspectionStatus(i) === 'PENDING').length, [projectInspections, getEffectiveInspectionStatus]);

  const projectNcrs = useMemo(() => {
    return ncrs.filter((n) => (!selectedProjectId || String(n.projectId) === String(selectedProjectId)) && checkItemVisibility(n));
  }, [ncrs, selectedProjectId, checkItemVisibility]);

  const openNcrsCount = useMemo(() => projectNcrs.filter((n) => n.status !== 'CLOSED').length, [projectNcrs]);
  const criticalOpenNcrsCount = useMemo(() => projectNcrs.filter((n) => n.status !== 'CLOSED' && (n.severity === 'CRITICAL' || n.severity === 'HIGH')).length, [projectNcrs]);

  const projectLabTests = useMemo(() => {
    return labTests.filter((l) => (!selectedProjectId || String(l.projectId) === String(selectedProjectId)) && checkItemVisibility(l));
  }, [labTests, selectedProjectId, checkItemVisibility]);

  const labComplianceStats = useMemo(
    () => QcService.calculateLabComplianceStats(projectLabTests),
    [projectLabTests]
  );
  const labPassRate = labComplianceStats.passRate;

  const contractualAnalytics = useMemo(
    () =>
      QcService.computeContractualQcAnalytics({
        contractType: normalizedContractType,
        inspections: projectInspections,
        ncrs: projectNcrs,
        labTests: projectLabTests,
        mrsRecords: projectMrsList,
        wbsOptions: projectWbsOptions,
      }),
    [normalizedContractType, projectInspections, projectNcrs, projectLabTests, projectMrsList, projectWbsOptions]
  );

  // Official QC Reporting Workspace & Active Filters Summary
  const hasActiveQcFilters = useMemo(() => {
    return (
      searchTerm.trim() !== '' ||
      statusFilter !== 'ALL' ||
      disciplineFilter !== 'ALL' ||
      labStatusFilter !== 'ALL' ||
      labTypeFilter !== 'ALL'
    );
  }, [searchTerm, statusFilter, disciplineFilter, labStatusFilter, labTypeFilter]);

  const activeQcFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (searchTerm.trim()) parts.push(`جستجو: «${searchTerm.trim()}»`);
    if (disciplineFilter !== 'ALL') parts.push(`رشته: ${disciplineFilter}`);
    if (statusFilter !== 'ALL') parts.push(`وضعیت: ${statusFilter}`);
    if (labStatusFilter !== 'ALL') parts.push(`انطباق آزمایشگاه: ${labStatusFilter}`);
    if (labTypeFilter !== 'ALL') parts.push(`نوع آزمایش: ${labTypeFilter}`);
    return parts.length > 0 ? parts.join(' | ') : undefined;
  }, [searchTerm, statusFilter, disciplineFilter, labStatusFilter, labTypeFilter]);

  const qcWorkspaceInput: QcWorkspaceInput = useMemo(
    () => ({
      contractType: normalizedContractType,
      allInspections: projectInspections,
      filteredInspections,
      allNcrs: projectNcrs,
      filteredNcrs,
      allLabTests: projectLabTests,
      filteredLabTests,
      mrsRecords: projectMrsList,
      wbsOptions: projectWbsOptions,
    }),
    [
      normalizedContractType,
      projectInspections,
      filteredInspections,
      projectNcrs,
      filteredNcrs,
      projectLabTests,
      filteredLabTests,
      projectMrsList,
      projectWbsOptions,
    ]
  );

  const openOfficialPrintModal = useCallback(
    (kind: QcReportKind, targetId?: string, useActiveFilters?: boolean) => {
      setOfficialPrintState({
        kind,
        targetId,
        useActiveFilters: Boolean(useActiveFilters),
      });
    },
    []
  );

  // Handle Inspection Submit
  const handleSaveInspection = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const formData = new FormData(form);

    const rfiNumber = ((formData.get('rfiNumber') as string) || '').trim() || QcService.generateNextRfiNumber(selectedProjectId, inspections);
    const title = (formData.get('title') as string) || '';
    const rawDiscipline = (formData.get('discipline') as string) || 'CONCRETE';
    const discipline = (rawDiscipline as QCDiscipline) || 'CONCRETE';
    const location = (formData.get('location') as string) || '';
    const contractor = (formData.get('contractor') as string) || currentProject?.contractorName || 'شرکت پیمانکار پروژه';
    const inspector = (formData.get('inspector') as string) || currentProject?.consultantName || 'دستگاه نظارت مقیم';
    const requestDate = rfiRequestDate || (formData.get('requestDate') as string) || QcService.getTodayShamsiDate();
    const inspectionDate = rfiInspectionDate || (formData.get('inspectionDate') as string) || '';
    const status = editingInspection ? editingInspection.status : 'PENDING';
    const description = (formData.get('description') as string) || '';

    // Engineering & Contractual Fields
    const itpPointType = ((formData.get('itpPointType') as string) || 'HOLD') as ITPPointType;
    const drawingNumber = (formData.get('drawingNumber') as string) || '';
    const drawingRevision = (formData.get('drawingRevision') as string) || '';
    const inspectedQuantity = Number(formData.get('inspectedQuantity')) || undefined;
    const inspectedUnit = (formData.get('inspectedUnit') as string) || '';
    const wbsCode = (formData.get('wbsCode') as string) || '';
    const matchedWbs = projectWbsOptions.find(w => w.code === wbsCode);
    const wbsTitle = matchedWbs?.title || (formData.get('wbsTitle') as string) || '';
    const boqItemCode = (formData.get('boqItemCode') as string) || '';
    const matchedBoq = projectBoqOptions.find(b => (b.itemCode || b.code) === boqItemCode);
    const boqItemDescription = matchedBoq?.description || '';
    const linkedPermitNumber = (formData.get('linkedPermitNumber') as string) || '';
    const linkedMinuteNumber = (formData.get('linkedMinuteNumber') as string) || '';
    const linkedMrsSerial = (formData.get('linkedMrsSerial') as string) || '';
    const milestoneCondition = (formData.get('milestoneCondition') as string) || matchedWbs?.milestoneCondition || '';
    const deductionPercent = Number(formData.get('deductionPercent')) || undefined;

    const activeUser = SystemAdminService.getCurrentUser() || currentUser;

    if (editingInspection) {
      setInspections((prev) =>
        prev.map((item) =>
          item.id === editingInspection.id
            ? {
                ...item,
                rfiNumber,
                title,
                discipline,
                location,
                contractor,
                inspector,
                requestDate,
                inspectionDate,
                status,
                description,
                createdById: item.createdById || activeUser?.id || 'u-contractor-1',
                ownerOrgId: item.ownerOrgId || activeUser?.orgId || 'org-contractor',
                currentOrgId: item.currentOrgId || item.ownerOrgId || activeUser?.orgId || 'org-contractor',
                updatedAt: Date.now(),
                itpPointType,
                drawingNumber,
                drawingRevision,
                inspectedQuantity,
                inspectedUnit,
                wbsCode,
                wbsTitle,
                boqItemCode,
                boqItemDescription,
                linkedPermitNumber,
                linkedMinuteNumber,
                linkedMrsSerial,
                milestoneCondition,
                deductionPercent
              }
            : item
        )
      );
      QcService.logAudit(activeUser?.id, 'EDIT_QC_RFI', `ویرایش درخواست بازرسی کیفی ${rfiNumber} - ${title}`);
      showToast(`درخواست بازرسی ${rfiNumber} با موفقیت به‌روزرسانی شد.`, 'success');
    } else {
      // Pick standard checklist items if available
      const stdChecklist = standardChecklists.find(
        (c) => c.discipline === discipline || getDisciplineLabel(c.discipline) === getDisciplineLabel(discipline)
      );
      const defaultChecklistItems = stdChecklist
        ? stdChecklist.items.map((it, idx) => ({
            id: `c_${Date.now()}_${idx}`,
            title: it,
            isMandatory: true,
            status: 'PENDING' as const
          }))
        : [
            { id: `c_default_${Date.now()}_1`, title: 'انطباق ابعادی و مشخصات نقشه اجرایی مصوب', isMandatory: true, status: 'PENDING' as const },
            { id: `c_default_${Date.now()}_2`, title: 'تمیزی، ایمنی و آمادگی بستر اجرای کار', isMandatory: true, status: 'PENDING' as const }
          ];

      const newInspection: QCInspection = {
        id: `insp_${Date.now()}`,
        rfiNumber,
        projectId: selectedProjectId,
        title,
        discipline,
        location,
        contractor,
        inspector,
        requestDate: requestDate || QcService.getTodayShamsiDate(),
        inspectionDate: inspectionDate || '',
        status: status || 'PENDING',
        checklists: defaultChecklistItems,
        description,
        createdAt: QcService.getTodayShamsiDate(),
        updatedAt: Date.now(),
        workflowStatus: WorkflowStatus.DRAFT,
        createdById: activeUser?.id || 'u-contractor-1',
        ownerOrgId: activeUser?.orgId || 'org-contractor',
        currentOrgId: activeUser?.orgId || 'org-contractor',
        workflowHistory: [],
        itpPointType,
        drawingNumber,
        drawingRevision,
        inspectedQuantity,
        inspectedUnit,
        wbsCode,
        wbsTitle,
        boqItemCode,
        boqItemDescription,
        linkedPermitNumber,
        linkedMinuteNumber,
        linkedMrsSerial,
        milestoneCondition,
        deductionPercent
      };
      setInspections((prev) => [newInspection, ...prev]);
      QcService.logAudit(activeUser?.id, 'CREATE_QC_RFI', `ثبت درخواست بازرسی کیفی جدید ${rfiNumber} - ${title}`);
      showToast(`درخواست بازرسی جدید ${rfiNumber} با موفقیت ثبت شد.`, 'success');
    }

    setIsInspectionModalOpen(false);
    setEditingInspection(null);
    setRfiRequestDate('');
    setRfiInspectionDate('');
  };

  // Handle Inspection Status Update Directly
  const handleUpdateInspectionStatus = (inspectionId: string, newStatus: QCInspectionStatus) => {
    setInspections((prev) =>
      prev.map((insp) => (insp.id === inspectionId ? { ...insp, status: newStatus, updatedAt: Date.now() } : insp))
    );
    if (activeInspectionForEval && activeInspectionForEval.id === inspectionId) {
      setActiveInspectionForEval((prev) => (prev ? { ...prev, status: newStatus, updatedAt: Date.now() } : null));
    }
  };

  const handleUpdateInspectorComments = (inspectionId: string, inspectorComments: string, deductionPercent?: number) => {
    setInspections((prev) =>
      prev.map((insp) =>
        insp.id === inspectionId
          ? { ...insp, inspectorComments, updatedAt: Date.now(), ...(deductionPercent !== undefined ? { deductionPercent } : {}) }
          : insp
      )
    );
    if (activeInspectionForEval && activeInspectionForEval.id === inspectionId) {
      setActiveInspectionForEval((prev) =>
        prev ? { ...prev, inspectorComments, updatedAt: Date.now(), ...(deductionPercent !== undefined ? { deductionPercent } : {}) } : null
      );
    }
  };

  const handleUpdateChecklistItemRemark = (inspectionId: string, itemId: string, remarks: string) => {
    setInspections((prev) =>
      prev.map((insp) => {
        if (insp.id !== inspectionId) return insp;
        return {
          ...insp,
          updatedAt: Date.now(),
          checklists: insp.checklists.map((c) => (c.id === itemId ? { ...c, remarks } : c))
        };
      })
    );
    if (activeInspectionForEval && activeInspectionForEval.id === inspectionId) {
      setActiveInspectionForEval((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          updatedAt: Date.now(),
          checklists: prev.checklists.map((c) => (c.id === itemId ? { ...c, remarks } : c))
        };
      });
    }
  };

  // Handle Checklist Items Status Update
  const toggleChecklistItem = (
    inspectionId: string,
    itemId: string,
    nextStatus: 'PASSED' | 'FAILED' | 'NOT_APPLICABLE' | 'PENDING' | 'CONDITIONAL' | 'APPROVED' | 'REJECTED'
  ) => {
    setInspections((prev) =>
      prev.map((insp) => {
        if (insp.id !== inspectionId) return insp;
        const updatedChecklists = insp.checklists.map((chk) =>
          chk.id === itemId ? { ...chk, status: nextStatus as any } : chk
        );

        let newOverallStatus: QCInspectionStatus = insp.status;
        const hasFailed = updatedChecklists.some((c) => c.status === 'FAILED' || c.status === 'REJECTED');
        const hasConditional = updatedChecklists.some((c) => c.status === 'CONDITIONAL');
        const applicable = updatedChecklists.filter((c) => c.status !== 'NOT_APPLICABLE');
        const allPassed = applicable.length > 0 && applicable.every((c) => c.status === 'PASSED' || c.status === 'APPROVED');
        const allPending = updatedChecklists.every((c) => c.status === 'PENDING');

        if (hasFailed) {
          newOverallStatus = 'REJECTED';
        } else if (hasConditional) {
          newOverallStatus = 'CONDITIONAL';
        } else if (allPassed) {
          newOverallStatus = 'APPROVED';
        } else if (allPending) {
          newOverallStatus = 'PENDING';
        }

        return { ...insp, checklists: updatedChecklists, status: newOverallStatus, updatedAt: Date.now() };
      })
    );
    if (activeInspectionForEval && activeInspectionForEval.id === inspectionId) {
      setActiveInspectionForEval((prev) => {
        if (!prev) return null;
        const updatedChecklists = prev.checklists.map((chk) =>
          chk.id === itemId ? { ...chk, status: nextStatus as any } : chk
        );

        let newOverallStatus: QCInspectionStatus = prev.status;
        const hasFailed = updatedChecklists.some((c) => c.status === 'FAILED' || c.status === 'REJECTED');
        const hasConditional = updatedChecklists.some((c) => c.status === 'CONDITIONAL');
        const applicable = updatedChecklists.filter((c) => c.status !== 'NOT_APPLICABLE');
        const allPassed = applicable.length > 0 && applicable.every((c) => c.status === 'PASSED' || c.status === 'APPROVED');
        const allPending = updatedChecklists.every((c) => c.status === 'PENDING');

        if (hasFailed) {
          newOverallStatus = 'REJECTED';
        } else if (hasConditional) {
          newOverallStatus = 'CONDITIONAL';
        } else if (allPassed) {
          newOverallStatus = 'APPROVED';
        } else if (allPending) {
          newOverallStatus = 'PENDING';
        }

        return {
          ...prev,
          checklists: updatedChecklists,
          status: newOverallStatus,
          updatedAt: Date.now()
        };
      });
    }
  };

  // Handle Save NCR
  const handleSaveNcr = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const formData = new FormData(form);
    const activeUser = SystemAdminService.getCurrentUser() || currentUser;

    const isContractorUser = userOrgType === 'CONTRACTOR' || activeUser?.role === 'SYSTEM_ADMIN';
    const isConsultantUser = userOrgType === 'CONSULTANT' || activeUser?.role === 'SYSTEM_ADMIN';
    const isEmployerUser = userOrgType === 'EMPLOYER' || activeUser?.role === 'SYSTEM_ADMIN';

    const ncrNumber = (isContractorRestricted && editingNcr)
      ? editingNcr.ncrNumber
      : (((formData.get('ncrNumber') as string) || '').trim() || QcService.generateNextNcrNumber(selectedProjectId, ncrs));
    const title = (isContractorRestricted && editingNcr) ? editingNcr.title : ((formData.get('title') as string) || '');
    const location = (isContractorRestricted && editingNcr) ? editingNcr.location : ((formData.get('location') as string) || '');
    const discipline = (isContractorRestricted && editingNcr) ? editingNcr.discipline : ((formData.get('discipline') as QCDiscipline) || 'CONCRETE');
    const severity = (isContractorRestricted && editingNcr) ? editingNcr.severity : ((formData.get('severity') as NCRSeverity) || 'HIGH');
    const issueDate = (isNcrRestricted && editingNcr) ? editingNcr.issueDate : (ncrIssueDate || (formData.get('issueDate') as string) || QcService.getTodayShamsiDate());
    const deadlineDate = (isDeadlineDisabled && editingNcr) ? editingNcr.deadlineDate : (ncrDeadlineDate || (formData.get('deadlineDate') as string) || '');
    const issuedBy = (isNcrRestricted && editingNcr) ? editingNcr.issuedBy : ((formData.get('issuedBy') as string) || currentProject?.consultantName || 'دستگاه نظارت مقیم');
    const responsibleParty = (isNcrRestricted && editingNcr) ? editingNcr.responsibleParty : ((formData.get('responsibleParty') as string) || currentProject?.contractorName || 'پیمانکار عمومی');
    const description = (isNcrRestricted && editingNcr) ? editingNcr.description : ((formData.get('description') as string) || '');
    const rootCause = (formData.get('rootCause') as string) ?? editingNcr?.rootCause ?? '';
    const preventiveAction = (formData.get('preventiveAction') as string) ?? editingNcr?.preventiveAction ?? '';
    const rawStatus = (isStatusDisabled && editingNcr) ? editingNcr.status : ((formData.get('status') as NCRStatus) || 'OPEN');
    const validStatuses: NCRStatus[] = ['OPEN', 'CORRECTIVE_ACTION', 'VERIFICATION', 'CLOSED', 'REJECTED' as NCRStatus];
    const status = validStatuses.includes(rawStatus) ? rawStatus : 'OPEN';

    // New Technical Disposition & Contractual Impact Fields (normalized + checkbox bug fixed)
    const disposition = QcService.normalizeNcrDisposition((formData.get('disposition') as string) || editingNcr?.disposition || 'PENDING');
    const sourceRfiNumber = (formData.get('sourceRfiNumber') as string) ?? editingNcr?.sourceRfiNumber ?? '';
    const sourceLabTestNumber = (formData.get('sourceLabTestNumber') as string) ?? editingNcr?.sourceLabTestNumber ?? '';
    const linkedMrsSerial = (formData.get('linkedMrsSerial') as string) ?? editingNcr?.linkedMrsSerial ?? '';
    const wbsCode = (formData.get('wbsCode') as string) ?? editingNcr?.wbsCode ?? '';
    const matchedWbs = projectWbsOptions.find(w => w.code === wbsCode);
    const wbsTitle = matchedWbs?.title || editingNcr?.wbsTitle || '';
    const boqItemCode = (formData.get('boqItemCode') as string) ?? editingNcr?.boqItemCode ?? '';
    const financialImpactAmount = Number(formData.get('financialImpactAmount')) || undefined;
    const deductionPercent = Number(formData.get('deductionPercent')) || undefined;
    const stoppageHours = Number(formData.get('stoppageHours')) || undefined;
    const isReimbursableInCostPlus = formData.get('isReimbursableInCostPlus') === 'on' || formData.get('isReimbursableInCostPlus') === 'true';
    const blocksMilestonePayment = formData.get('blocksMilestonePayment') === 'on' || formData.get('blocksMilestonePayment') === 'true';

    const correctiveActionContractor = isContractorUser
      ? (formData.get('correctiveActionContractor') as string || '')
      : (editingNcr?.correctiveActionContractor || '');

    const correctiveActionConsultant = isConsultantUser
      ? (formData.get('correctiveActionConsultant') as string || '')
      : (editingNcr?.correctiveActionConsultant || '');

    const correctiveActionEmployer = isEmployerUser
      ? (formData.get('correctiveActionEmployer') as string || '')
      : (editingNcr?.correctiveActionEmployer || '');

    const correctiveAction = correctiveActionContractor || correctiveActionConsultant || correctiveActionEmployer || '';

    if (editingNcr) {
      setNcrs((prev) =>
        prev.map((item) =>
          item.id === editingNcr.id
            ? {
                ...item,
                ncrNumber,
                title,
                location,
                discipline,
                severity,
                issueDate,
                deadlineDate,
                issuedBy,
                responsibleParty,
                description,
                rootCause,
                preventiveAction,
                correctiveAction,
                correctiveActionContractor,
                correctiveActionConsultant,
                correctiveActionEmployer,
                status,
                closedDate: status === 'CLOSED' ? (item.closedDate || QcService.getTodayShamsiDate()) : undefined,
                createdById: item.createdById || activeUser?.id || 'u-contractor-1',
                ownerOrgId: item.ownerOrgId || activeUser?.orgId || 'org-contractor',
                currentOrgId: item.currentOrgId || item.ownerOrgId || activeUser?.orgId || 'org-contractor',
                updatedAt: Date.now(),
                disposition,
                sourceRfiNumber,
                sourceLabTestNumber,
                linkedMrsSerial,
                wbsCode,
                wbsTitle,
                boqItemCode,
                financialImpactAmount,
                deductionPercent,
                stoppageHours,
                isReimbursableInCostPlus,
                blocksMilestonePayment
              }
            : item
        )
      );
      QcService.logAudit(activeUser?.id, 'EDIT_QC_NCR', `ویرایش گزارش عدم انطباق ${ncrNumber} - ${title}`);
      showToast(`گزارش عدم انطباق ${ncrNumber} با موفقیت به‌روزرسانی شد.`, 'success');
    } else {
      const newNcr: NonConformanceReport = {
        id: `ncr_${Date.now()}`,
        ncrNumber,
        projectId: selectedProjectId,
        title,
        location,
        discipline,
        severity,
        issueDate: issueDate || QcService.getTodayShamsiDate(),
        deadlineDate: deadlineDate || '',
        issuedBy,
        responsibleParty,
        description,
        rootCause,
        preventiveAction,
        correctiveAction,
        correctiveActionContractor,
        correctiveActionConsultant,
        correctiveActionEmployer,
        status: status || 'OPEN',
        workflowStatus: WorkflowStatus.DRAFT,
        createdById: activeUser?.id || 'u-contractor-1',
        ownerOrgId: activeUser?.orgId || 'org-contractor',
        currentOrgId: activeUser?.orgId || 'org-contractor',
        updatedAt: Date.now(),
        workflowHistory: [],
        disposition,
        sourceRfiNumber,
        sourceLabTestNumber,
        linkedMrsSerial,
        wbsCode,
        wbsTitle,
        boqItemCode,
        financialImpactAmount,
        deductionPercent,
        stoppageHours,
        isReimbursableInCostPlus,
        blocksMilestonePayment
      };
      setNcrs((prev) => [newNcr, ...prev]);
      QcService.logAudit(activeUser?.id, 'CREATE_QC_NCR', `صدور گزارش عدم انطباق جدید ${ncrNumber} - ${title}`);
      showToast(`گزارش عدم انطباق جدید ${ncrNumber} با موفقیت صادر شد.`, 'success');
    }

    setIsNcrModalOpen(false);
    setEditingNcr(null);
    setPrefilledNcrDraft(null);
    setNcrIssueDate('');
    setNcrDeadlineDate('');
  };

  // Handle Save Lab Test
  const handleSaveLabTest = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const formData = new FormData(form);
    const activeUser = SystemAdminService.getCurrentUser() || currentUser;

    const testType = QcService.normalizeLabTestType((formData.get('testType') as string) || 'CONCRETE_COMPRESSIVE');
    const testNumber = ((formData.get('testNumber') as string) || '').trim() || QcService.generateNextLabTestNumber(selectedProjectId, labTests, testType);
    const sampleLocation = (formData.get('sampleLocation') as string) || '';
    const samplingDate = labSamplingDate || (formData.get('samplingDate') as string) || QcService.getTodayShamsiDate();
    const testDate = labTestDate || (formData.get('testDate') as string) || QcService.getTodayShamsiDate();
    const designSpecification = (formData.get('designSpecification') as string) || '';
    const resultValue = (formData.get('resultValue') as string) || '';

    // Specialized Lab & Supply Chain Fields
    const specimenAgeDays = Number(formData.get('specimenAgeDays')) || undefined;
    const batchOrLotNumber = (formData.get('batchOrLotNumber') as string) || '';
    const slumpOrTemp = (formData.get('slumpOrTemp') as string) || '';
    const linkedRfiNumber = (formData.get('linkedRfiNumber') as string) || '';
    const linkedMrsSerial = labSelectedMrsSerial || (formData.get('linkedMrsSerial') as string) || '';
    const linkedMrsItemId = linkedMrsSerial ? (labSelectedMrsItemId || (formData.get('linkedMrsItemId') as string) || '') : '';
    const matchedMrs = projectMrsList.find((m) => m.serialNumber === linkedMrsSerial);
    const matchedMrsItem = matchedMrs?.items?.find((it) => it.id === linkedMrsItemId);
    const linkedMrsItemName = linkedMrsItemId === '__ALL__'
      ? 'تمامی اقلام محموله'
      : (matchedMrsItem?.materialName || editingLabTest?.linkedMrsItemName || '');
    const wbsCode = (formData.get('wbsCode') as string) || '';
    const boqItemCode = (formData.get('boqItemCode') as string) || '';
    const labCostAmount = Number(formData.get('labCostAmount')) || undefined;
    const notes = (formData.get('notes') as string) || '';

    let consultantComplianceStatus: 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING' = editingLabTest?.consultantComplianceStatus || 'PENDING';
    let employerComplianceStatus: 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING' = editingLabTest?.employerComplianceStatus || 'PENDING';

    const rawConsultant = formData.get('consultantComplianceStatus') as string;
    if (rawConsultant && (rawConsultant === 'COMPLIANT' || rawConsultant === 'NON_COMPLIANT' || rawConsultant === 'CONDITIONAL' || rawConsultant === 'PENDING')) {
      consultantComplianceStatus = rawConsultant as any;
    }

    const rawEmployer = formData.get('employerComplianceStatus') as string;
    if (rawEmployer && (rawEmployer === 'COMPLIANT' || rawEmployer === 'NON_COMPLIANT' || rawEmployer === 'CONDITIONAL' || rawEmployer === 'PENDING')) {
      employerComplianceStatus = rawEmployer as any;
    }

    const rawComp = formData.get('complianceStatus') as string;
    if (rawComp && (rawComp === 'COMPLIANT' || rawComp === 'NON_COMPLIANT' || rawComp === 'CONDITIONAL' || rawComp === 'PENDING')) {
      if (userOrgType === 'CONSULTANT') consultantComplianceStatus = rawComp as any;
      if (userOrgType === 'EMPLOYER') employerComplianceStatus = rawComp as any;
    }

    // Employer's opinion is the primary criterion for final compliance; strictly COMPLIANT counts as passed
    const complianceStatus = employerComplianceStatus !== 'PENDING' ? employerComplianceStatus : consultantComplianceStatus;
    const isCompliant = complianceStatus === 'COMPLIANT';
    const labName = (formData.get('labName') as string) || 'آزمایشگاه مکانیک خاک و بتن کارگاه';
    const approvedBy = (formData.get('approvedBy') as string) || 'سرپرست آزمایشگاه مقیم';

    if (editingLabTest) {
      setLabTests((prev) =>
        prev.map((item) =>
          item.id === editingLabTest.id
            ? {
                ...item,
                testNumber,
                testType,
                sampleLocation,
                samplingDate,
                testDate,
                designSpecification,
                resultValue,
                isCompliant,
                consultantComplianceStatus,
                employerComplianceStatus,
                complianceStatus,
                labName,
                approvedBy,
                notes,
                createdById: item.createdById || activeUser?.id || 'u-contractor-1',
                ownerOrgId: item.ownerOrgId || activeUser?.orgId || 'org-contractor',
                currentOrgId: item.currentOrgId || item.ownerOrgId || activeUser?.orgId || 'org-contractor',
                updatedAt: Date.now(),
                specimenAgeDays,
                batchOrLotNumber,
                slumpOrTemp,
                linkedRfiNumber,
                linkedMrsSerial,
                linkedMrsItemId: linkedMrsItemId || undefined,
                linkedMrsItemName: linkedMrsItemName || undefined,
                wbsCode,
                boqItemCode,
                labCostAmount
              }
            : item
        )
      );
      QcService.logAudit(activeUser?.id, 'EDIT_QC_LAB_TEST', `ویرایش شیت آزمایشگاه ${testNumber} - ${sampleLocation}`);
      showToast(`شیت آزمایشگاه ${testNumber} با موفقیت به‌روزرسانی شد.`, 'success');
    } else {
      const newLabTest: QCLabTest = {
        id: `lab_${Date.now()}`,
        testNumber,
        projectId: selectedProjectId,
        testType,
        sampleLocation,
        samplingDate,
        testDate,
        designSpecification,
        resultValue,
        isCompliant,
        consultantComplianceStatus,
        employerComplianceStatus,
        complianceStatus,
        labName,
        approvedBy,
        notes,
        workflowStatus: WorkflowStatus.DRAFT,
        createdById: activeUser?.id || 'u-contractor-1',
        ownerOrgId: activeUser?.orgId || 'org-contractor',
        currentOrgId: activeUser?.orgId || 'org-contractor',
        updatedAt: Date.now(),
        workflowHistory: [],
        specimenAgeDays,
        batchOrLotNumber,
        slumpOrTemp,
        linkedRfiNumber,
        linkedMrsSerial,
        linkedMrsItemId: linkedMrsItemId || undefined,
        linkedMrsItemName: linkedMrsItemName || undefined,
        wbsCode,
        boqItemCode,
        labCostAmount
      };
      setLabTests((prev) => [newLabTest, ...prev]);
      QcService.logAudit(activeUser?.id, 'CREATE_QC_LAB_TEST', `ثبت شیت آزمایشگاه جدید ${testNumber} - ${sampleLocation}`);
      showToast(`شیت آزمایشگاه جدید ${testNumber} با موفقیت ثبت شد.`, 'success');
    }

    // Safely sync targeted MRS item (reads fresh MRS storage first, flushes sync & broadcasts materials-updated)
    if (linkedMrsSerial) {
      const syncedMrs = QcService.syncLabTestToMrs({
        projectId: selectedProjectId,
        mrsSerial: linkedMrsSerial,
        mrsItemId: linkedMrsItemId || undefined,
        complianceStatus,
        testNumber,
      });
      if (syncedMrs) setMrsRecords(syncedMrs);
    }

    setIsLabTestModalOpen(false);
    setEditingLabTest(null);
    setPrefilledLabDraft(null);
    setLabSamplingDate('');
    setLabTestDate('');
    setLabSelectedMrsSerial('');
    setLabSelectedMrsItemId('');
  };

  // Status Badge Renderers
  const getInspectionStatusBadge = (statusOrInsp: QCInspectionStatus | QCInspection) => {
    const effStatus = typeof statusOrInsp === 'object' ? getEffectiveInspectionStatus(statusOrInsp) : statusOrInsp;
    switch (effStatus) {
      case 'APPROVED':
      case 'PASSED':
      case WorkflowStatus.APPROVED_BY_EMPLOYER:
      case WorkflowStatus.APPROVED_BY_CONSULTANT:
      case WorkflowStatus.APPROVED_INTERNAL:
        return <span className="px-3 py-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 rounded-full text-[11px] font-black flex items-center gap-1.5"><CheckCircle2 size={13} /> تایید شده</span>;
      case 'CONDITIONAL':
        return <span className="px-3 py-1 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-full text-[11px] font-black flex items-center gap-1.5"><AlertCircle size={13} /> تایید مشروط</span>;
      case 'REJECTED':
      case 'FAILED':
      case WorkflowStatus.REJECTED:
        return <span className="px-3 py-1 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800 rounded-full text-[11px] font-black flex items-center gap-1.5"><XCircle size={13} /> عدم تایید / رد</span>;
      case 'PENDING':
        return <span className="px-3 py-1 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-full text-[11px] font-black flex items-center gap-1.5"><Clock size={13} /> در انتظار بازرسی</span>;
      default:
        return <span className="px-3 py-1 bg-stone-100 text-stone-700 rounded-full text-[11px] font-black">در حال اقدام</span>;
    }
  };

  const getNcrSeverityBadge = (severity: NCRSeverity) => {
    switch (severity) {
      case 'CRITICAL':
        return <span className="px-2.5 py-0.5 bg-rose-600 text-white rounded-md text-[10px] font-black shadow-xs">بحرانی</span>;
      case 'HIGH':
        return <span className="px-2.5 py-0.5 bg-amber-600 text-white rounded-md text-[10px] font-black shadow-xs">شدید</span>;
      case 'MEDIUM':
        return <span className="px-2.5 py-0.5 bg-amber-500 text-stone-950 rounded-md text-[10px] font-black shadow-xs">متوسط</span>;
      case 'LOW':
        return <span className="px-2.5 py-0.5 bg-blue-500 text-white rounded-md text-[10px] font-black shadow-xs">جزیی</span>;
    }
  };

  const getNcrStatusLabel = (status: NCRStatus) => {
    switch (status) {
      case 'OPEN':
        return 'صادر شده (مفتوح)';
      case 'CORRECTIVE_ACTION':
        return 'در حال اقدام اصلاحی';
      case 'VERIFICATION':
        return 'در حال ارزیابی مجدد';
      case 'CLOSED':
        return 'بسته شده (مختوم)';
      case 'REJECTED':
        return 'رد شده';
      default:
        return 'صادر شده (مفتوح)';
    }
  };

  const getNcrStatusBadge = (status: NCRStatus) => {
    switch (status) {
      case 'OPEN':
        return <span className="px-3 py-1 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 rounded-full text-[11px] font-black">صادر شده (مفتوح)</span>;
      case 'CORRECTIVE_ACTION':
        return <span className="px-3 py-1 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 rounded-full text-[11px] font-black">در حال اقدام اصلاحی</span>;
      case 'VERIFICATION':
        return <span className="px-3 py-1 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-400 border border-indigo-200 rounded-full text-[11px] font-black">در حال ارزیابی مجدد</span>;
      case 'CLOSED':
        return <span className="px-3 py-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 rounded-full text-[11px] font-black">بسته شده (مختوم)</span>;
      case 'REJECTED':
        return <span className="px-3 py-1 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 border border-red-200 rounded-full text-[11px] font-black">رد شده</span>;
      default:
        return <span className="px-3 py-1 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 rounded-full text-[11px] font-black">صادر شده (مفتوح)</span>;
    }
  };

  const getComplianceStatusText = (
    status?: 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING' | boolean,
    isEmployerField?: boolean | 'final'
  ) => {
    if (status === 'COMPLIANT' || status === true) return 'منطبق بر مشخصات فنی (مورد تایید)';
    if (status === 'NON_COMPLIANT' || status === false) return 'عدم انطباق با مشخصات فنی (مردود)';
    if (status === 'CONDITIONAL') return 'تایید مشروط (با ملاحظات)';
    if (status === 'PENDING') {
      if (isEmployerField === 'final') return 'در انتظار بررسی (در دست اقدام)';
      return isEmployerField ? 'در انتظار نظر کارفرما' : 'در انتظار بررسی مشاور';
    }
    if (isEmployerField === 'final') return 'در انتظار بررسی (در دست اقدام)';
    return isEmployerField ? 'ثبت نشده (در انتظار نظر کارفرما)' : 'ثبت نشده (در انتظار بررسی مشاور)';
  };

  const getEffectiveComplianceStatus = (lab: QCLabTest): 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING' => {
    if (lab.employerComplianceStatus && lab.employerComplianceStatus !== 'PENDING') {
      return lab.employerComplianceStatus;
    }
    if (lab.consultantComplianceStatus && lab.consultantComplianceStatus !== 'PENDING') {
      return lab.consultantComplianceStatus;
    }
    if (lab.complianceStatus && lab.complianceStatus !== 'PENDING') {
      return lab.complianceStatus;
    }
    // If employer and consultant statuses are explicitly set to PENDING or undefined, the effective status is PENDING
    if (
      (!lab.employerComplianceStatus || lab.employerComplianceStatus === 'PENDING') &&
      (!lab.consultantComplianceStatus || lab.consultantComplianceStatus === 'PENDING') &&
      (!lab.complianceStatus || lab.complianceStatus === 'PENDING')
    ) {
      return 'PENDING';
    }
    if (lab.isCompliant === true) return 'COMPLIANT';
    if (lab.isCompliant === false) return 'NON_COMPLIANT';
    return 'PENDING';
  };

  const renderComplianceBadge = (status?: 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING', labelPrefix?: string) => {
    if (status === 'COMPLIANT') {
      return (
        <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 rounded-full text-[10px] font-black inline-flex items-center gap-1">
          <CheckCircle2 size={11} /> {labelPrefix ? `${labelPrefix}: ` : ''}منطبق
        </span>
      );
    }
    if (status === 'NON_COMPLIANT') {
      return (
        <span className="px-2 py-0.5 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800 rounded-full text-[10px] font-black inline-flex items-center gap-1">
          <XCircle size={11} /> {labelPrefix ? `${labelPrefix}: ` : ''}عدم انطباق
        </span>
      );
    }
    if (status === 'CONDITIONAL') {
      return (
        <span className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-full text-[10px] font-black inline-flex items-center gap-1">
          <AlertCircle size={11} /> {labelPrefix ? `${labelPrefix}: ` : ''}تایید مشروط
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 bg-stone-100 dark:bg-slate-800 text-stone-500 border border-stone-200 dark:border-slate-700 rounded-full text-[10px] font-bold inline-flex items-center gap-1">
        <Clock size={11} /> {labelPrefix ? `${labelPrefix}: ` : ''}در انتظار بررسی
      </span>
    );
  };

  const handleUpdateLabCompliance = (
    labId: string,
    targetOrg: 'CONSULTANT' | 'EMPLOYER',
    newStatus: 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING'
  ) => {
    const targetLab = labTests.find((l) => l.id === labId);
    if (!targetLab) return;
    if (currentUser && isReassignSender(targetLab)) {
      showToast('این سند ارسال شده و تا زمان بازگشت قابل تغییر نیست.', 'warning');
      return;
    }

    const actorOrg = currentUser ? SystemAdminService.getOrganization(currentUser.orgId) : undefined;
    const actorName = currentUser ? formatUserDisplayFormal(currentUser, actorOrg) : 'کاربر سامانه';
    const actorSignature = currentUser ? (HRService.getUserSignature(currentUser) || (currentUser as any)?.signature) : undefined;
    const prevStatus = targetOrg === 'CONSULTANT'
      ? (targetLab.consultantComplianceStatus || 'PENDING')
      : (targetLab.employerComplianceStatus || 'PENDING');

    const consultantStatus = targetOrg === 'CONSULTANT'
      ? newStatus
      : (targetLab.consultantComplianceStatus || (targetLab.employerComplianceStatus ? 'PENDING' : targetLab.complianceStatus || 'PENDING'));
    const employerStatus = targetOrg === 'EMPLOYER'
      ? newStatus
      : (targetLab.employerComplianceStatus || 'PENDING');

    const finalCompliance = employerStatus !== 'PENDING' ? employerStatus : consultantStatus;
    const isCompliant = finalCompliance === 'COMPLIANT';

    const complianceEvent: WorkflowEvent = {
      id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `ev-${Date.now()}`,
      timestamp: Date.now(),
      action: 'LAB_COMPLIANCE_UPDATE' as WorkflowAction,
      fromStatus: (targetLab.workflowStatus || WorkflowStatus.DRAFT) as WorkflowStatus,
      toStatus: (targetLab.workflowStatus || WorkflowStatus.DRAFT) as WorkflowStatus,
      actorUserId: currentUser?.id,
      actorName,
      actorOrgId: currentUser?.orgId,
      actorOrgName: actorOrg?.name,
      actorOrgType: actorOrg?.type,
      comment: `ثبت نظر انطباق فنی (${targetOrg === 'EMPLOYER' ? 'کارفرما' : 'مشاور'}): از «${getComplianceStatusText(prevStatus, targetOrg === 'EMPLOYER')}» به «${getComplianceStatusText(newStatus, targetOrg === 'EMPLOYER')}»`,
      signature: actorSignature,
      signatureDate: formatSignatureDate(),
    } as WorkflowEvent;

    setLabTests((prev) =>
      prev.map((item) => {
        if (item.id !== labId) return item;
        return {
          ...item,
          consultantComplianceStatus: consultantStatus,
          employerComplianceStatus: employerStatus,
          complianceStatus: finalCompliance,
          isCompliant,
          workflowHistory: [...(item.workflowHistory || []), complianceEvent],
        };
      })
    );

    if (targetLab.linkedMrsSerial) {
      const syncedMrs = QcService.syncLabTestToMrs({
        projectId: String(targetLab.projectId || selectedProjectId),
        mrsSerial: targetLab.linkedMrsSerial,
        mrsItemId: targetLab.linkedMrsItemId,
        complianceStatus: finalCompliance,
        testNumber: targetLab.testNumber,
      });
      if (syncedMrs) setMrsRecords(syncedMrs);
    }

    QcService.logAudit(
      currentUser?.id,
      'LAB_COMPLIANCE_UPDATE',
      `ثبت نظر انطباق فنی شیت آزمایش ${targetLab.testNumber} (${targetOrg === 'EMPLOYER' ? 'کارفرما' : 'مشاور'}): ${getComplianceStatusText(newStatus, targetOrg === 'EMPLOYER')}`
    );
    showToast(`نظر انطباق فنی شیت ${targetLab.testNumber} ثبت و در تاریخچه سند درج شد.`, 'success');
  };

  // Official QC reporting, 9-signature matrix & A4 printing are unified in QcOfficialPrintModal & qcReportTemplate.ts

  return (
    <div className="space-y-8 animate-fadeIn text-right pb-16" dir="rtl">
      {/* In-App Toast Notification Banner */}
      {toast && (
        <div
          className={`fixed bottom-6 left-6 z-[300] max-w-md px-5 py-3.5 rounded-2xl shadow-2xl border flex items-center gap-3 animate-scaleIn text-xs font-black ${
            toast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-400/50'
              : toast.type === 'error'
              ? 'bg-rose-600 text-white border-rose-400/50'
              : toast.type === 'warning'
              ? 'bg-amber-500 text-stone-950 border-amber-300/60'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
          role="status"
          aria-live="polite"
        >
          {toast.type === 'success' ? (
            <CheckCircle2 size={18} className="shrink-0" />
          ) : toast.type === 'error' || toast.type === 'warning' ? (
            <AlertTriangle size={18} className="shrink-0" />
          ) : (
            <ShieldAlert size={18} className="shrink-0" />
          )}
          <span className="leading-relaxed">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded-lg hover:bg-black/15 transition-colors shrink-0 mr-1 cursor-pointer"
            aria-label="بستن اعلان"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Top Header & Project Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 bg-white dark:bg-slate-900 p-6 md:p-8 rounded-[2.5rem] border border-stone-200/80 dark:border-slate-800 shadow-sm relative overflow-hidden">
        <div className="flex items-center gap-5 relative z-10">
          <div className="w-16 h-16 bg-gradient-to-br from-amber-500 to-amber-600 text-stone-950 rounded-[1.5rem] flex items-center justify-center shadow-lg shadow-amber-500/20 border border-amber-300/40 shrink-0">
            <ClipboardCheck size={32} strokeWidth={2.3} />
          </div>
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-2xl md:text-3xl font-black text-stone-900 dark:text-white tracking-tight">
                مدیریت و کنترل کیفیت پروژه (QC / QA)
              </h2>
              <span className="px-3 py-1 bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 rounded-full text-xs font-black">
                ماژول کارگاهی
              </span>
              <span className="px-3 py-1 bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20 rounded-full text-xs font-black flex items-center gap-1.5">
                <Scale size={13} />
                تیپ پیمان: {contractTypeLabel}
              </span>
            </div>
            <p className="text-stone-500 dark:text-slate-400 text-xs md:text-sm font-bold mt-1.5 flex items-center gap-2">
              <ShieldAlert size={15} className="text-amber-600" />
              مدیریت یکپارچه بازرسی‌های کیفی (RFI/ITP)، عدم انطباق‌ها (NCR)، آزمایشگاه، کنترل مصالح ورودی (MRS) و چک‌لیست‌ها
            </p>
          </div>
        </div>

        {/* Project Selector & Official Reports Center */}
        <div className="flex flex-wrap items-center gap-3 relative z-10">
          <button
            type="button"
            onClick={() => openOfficialPrintModal('EXECUTIVE_CONTRACTUAL', undefined, hasActiveQcFilters)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-stone-900 hover:bg-stone-800 dark:bg-white dark:hover:bg-stone-100 text-white dark:text-stone-900 rounded-2xl text-xs font-black shadow-sm transition-all cursor-pointer active:scale-95"
            title="مرکز گزارش‌گیری رسمی، چاپ فرم‌های A4 با جدول ۹ امضا و خروجی اکسل کنترل کیفیت"
          >
            <Printer size={16} />
            <span>گزارش‌گیری و چاپ رسمی QC</span>
          </button>

          <div className="flex items-center gap-2 bg-white dark:bg-slate-800 text-stone-900 dark:text-white p-2.5 rounded-2xl border border-stone-300 dark:border-slate-700 shadow-sm">
            <Building2 size={18} className="text-amber-600 dark:text-amber-400 mr-2" />
            <select
              value={selectedProjectId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedProjectId(val);
                localStorage.setItem('hamyar_selected_project_id', val);
                window.dispatchEvent(new Event('storage'));
                window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: val } }));
              }}
              className="bg-white dark:bg-slate-800 text-xs font-black text-stone-900 dark:text-white outline-none cursor-pointer pl-4"
            >
              {accessibleProjects.length === 0 ? (
                <option value="" className="bg-white dark:bg-slate-800 text-stone-900 dark:text-white">هیچ پروژه مجازی یافت نشد</option>
              ) : (
                accessibleProjects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-white dark:bg-slate-800 text-stone-900 dark:text-white font-bold">
                    {p.title} ({p.contractNumber || 'پروژه'})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
        {/* Stat 1 */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-stone-400 dark:text-slate-500 text-xs font-black block">بازرسی‌های ثبت شده (RFI)</span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-stone-900 dark:text-white">{projectInspections.length}</span>
              <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-md">
                {projectInspections.length > 0 ? `${Math.round((approvedCount / projectInspections.length) * 100)}٪ تایید` : '0٪'}
              </span>
            </div>
            <span className="text-[11px] text-stone-500 font-bold block">
              {approvedCount} تایید شده | {conditionalCount} مشروط | {rejectedCount} رد | {pendingCount} در انتظار
            </span>
          </div>
          <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center border border-emerald-100 dark:border-emerald-800">
            <CheckCircle2 size={24} />
          </div>
        </div>

        {/* Stat 2 */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-stone-400 dark:text-slate-500 text-xs font-black block">عدم انطباق‌های فعال (NCR)</span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-rose-600 dark:text-rose-400">{openNcrsCount}</span>
              <span className="text-[10px] font-black text-stone-500 bg-stone-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                از کل {projectNcrs.length} NCR
              </span>
            </div>
            <span className="text-[11px] text-stone-500 font-bold block">
              نیازمند اقدام اصلاحی و بازرسی مجدد
            </span>
          </div>
          <div className="w-12 h-12 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center border border-rose-100 dark:border-rose-800">
            <AlertTriangle size={24} />
          </div>
        </div>

        {/* Stat 3 */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-stone-400 dark:text-slate-500 text-xs font-black block">نرخ انطباق آزمایش‌ها</span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-amber-600 dark:text-amber-400">{labPassRate}٪</span>
              <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-md">
                {projectLabTests.length} شیت آزمایش
              </span>
            </div>
            <span className="text-[11px] text-stone-500 font-bold block">
              {labComplianceStats.passed} منطبق | {labComplianceStats.conditional} مشروط | {labComplianceStats.failed} مردود | {labComplianceStats.pending} منتظر
            </span>
          </div>
          <div className="w-12 h-12 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center border border-amber-100 dark:border-amber-800">
            <FlaskConical size={24} />
          </div>
        </div>

        {/* Stat 4 */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-stone-400 dark:text-slate-500 text-xs font-black block">کنترل کیفیت مصالح (MRS)</span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-blue-600 dark:text-blue-400">
                {projectMrsList.reduce((acc, m) => acc + m.items.filter(i => !i.qcStatus || i.qcStatus === 'PENDING_LAB').length, 0)}
              </span>
              <span className="text-[10px] font-black text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-2 py-0.5 rounded-md">
                در انتظار بازرسی QC
              </span>
            </div>
            <span className="text-[11px] text-stone-500 font-bold block">
              از کل {projectMrsList.length} محموله ورودی کارگاه
            </span>
          </div>
          <div className="w-12 h-12 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 rounded-2xl flex items-center justify-center border border-blue-100 dark:border-blue-800">
            <PackageCheck size={24} />
          </div>
        </div>
      </div>

      {/* Navigation Tabs Bar */}
      <div className="flex items-center justify-between border-b border-stone-200 dark:border-slate-800 pb-2 overflow-x-auto gap-4">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setActiveTab('inspections')}
            className={`px-5 py-3 rounded-2xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'inspections'
                ? 'bg-amber-500 text-stone-950 shadow-md shadow-amber-500/20'
                : 'bg-stone-100 dark:bg-slate-800/80 text-stone-600 dark:text-slate-300 hover:bg-stone-200 dark:hover:bg-slate-700'
            }`}
          >
            <CheckSquare size={16} />
            درخواست‌ها و بازرسی‌های کیفی (RFI)
            <span className="px-2 py-0.5 bg-black/10 rounded-full text-[10px]">
              {filteredInspections.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('ncrs')}
            className={`px-5 py-3 rounded-2xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'ncrs'
                ? 'bg-amber-500 text-stone-950 shadow-md shadow-amber-500/20'
                : 'bg-stone-100 dark:bg-slate-800/80 text-stone-600 dark:text-slate-300 hover:bg-stone-200 dark:hover:bg-slate-700'
            }`}
          >
            <AlertTriangle size={16} />
            گزارش‌های عدم انطباق (NCR)
            <span className="px-2 py-0.5 bg-black/10 rounded-full text-[10px]">
              {filteredNcrs.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('lab_tests')}
            className={`px-5 py-3 rounded-2xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'lab_tests'
                ? 'bg-amber-500 text-stone-950 shadow-md shadow-amber-500/20'
                : 'bg-stone-100 dark:bg-slate-800/80 text-stone-600 dark:text-slate-300 hover:bg-stone-200 dark:hover:bg-slate-700'
            }`}
          >
            <FlaskConical size={16} />
            نتایج آزمایشگاه و کنترل مواد
            <span className="px-2 py-0.5 bg-black/10 rounded-full text-[10px]">
              {filteredLabTests.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('standards')}
            className={`px-5 py-3 rounded-2xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'standards'
                ? 'bg-amber-500 text-stone-950 shadow-md shadow-amber-500/20'
                : 'bg-stone-100 dark:bg-slate-800/80 text-stone-600 dark:text-slate-300 hover:bg-stone-200 dark:hover:bg-slate-700'
            }`}
          >
            <FileCheck size={16} />
            بانک چک‌لیست‌های مرجع (ITP)
          </button>

          <button
            onClick={() => setActiveTab('analytics_mrs')}
            className={`px-5 py-3 rounded-2xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'analytics_mrs'
                ? 'bg-amber-500 text-stone-950 shadow-md shadow-amber-500/20'
                : 'bg-stone-100 dark:bg-slate-800/80 text-stone-600 dark:text-slate-300 hover:bg-stone-200 dark:hover:bg-slate-700'
            }`}
          >
            <BarChart3 size={16} />
            داشبورد تحلیلی کیفیت و کنترل مصالح ورودی (MRS)
            {projectMrsList.some(m => m.items.some(i => !i.qcStatus || i.qcStatus === 'PENDING_LAB')) && (
              <span className="px-2 py-0.5 bg-rose-500 text-white rounded-full text-[10px]">
                {projectMrsList.reduce((acc, m) => acc + m.items.filter(i => !i.qcStatus || i.qcStatus === 'PENDING_LAB').length, 0)}
              </span>
            )}
          </button>
        </div>

        {/* Contextual Report & Create Actions inside tab bar */}
        <div className="flex items-center gap-2 shrink-0">
          {activeTab === 'inspections' && (
            <button
              type="button"
              onClick={() => openOfficialPrintModal('RFI_REGISTER', undefined, hasActiveQcFilters)}
              className="px-3.5 py-2.5 bg-white dark:bg-slate-800 hover:bg-stone-50 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-100 border border-stone-300 dark:border-slate-700 rounded-xl text-xs font-black shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
              title="چاپ و خروجی اکسل دفتر ثبت بازرسی‌ها (RFI / ITP)"
            >
              <Printer size={14} />
              چاپ دفتر RFI
            </button>
          )}
          {activeTab === 'ncrs' && (
            <button
              type="button"
              onClick={() => openOfficialPrintModal('NCR_REGISTER', undefined, hasActiveQcFilters)}
              className="px-3.5 py-2.5 bg-white dark:bg-slate-800 hover:bg-stone-50 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-100 border border-stone-300 dark:border-slate-700 rounded-xl text-xs font-black shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
              title="چاپ و خروجی اکسل دفتر ثبت عدم انطباق‌ها (NCR)"
            >
              <Printer size={14} />
              چاپ دفتر NCR
            </button>
          )}
          {activeTab === 'lab_tests' && (
            <button
              type="button"
              onClick={() => openOfficialPrintModal('LAB_MRS_SUMMARY', undefined, hasActiveQcFilters)}
              className="px-3.5 py-2.5 bg-white dark:bg-slate-800 hover:bg-stone-50 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-100 border border-stone-300 dark:border-slate-700 rounded-xl text-xs font-black shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
              title="چاپ و خروجی اکسل گزارش آزمایشگاه و قرنطینه مصالح (MRS)"
            >
              <Printer size={14} />
              چاپ گزارش آزمایشگاه و MRS
            </button>
          )}
          {activeTab === 'analytics_mrs' && (
            <button
              type="button"
              onClick={() => openOfficialPrintModal('EXECUTIVE_CONTRACTUAL', undefined, hasActiveQcFilters)}
              className="px-3.5 py-2.5 bg-stone-900 dark:bg-white hover:bg-stone-800 text-white dark:text-stone-900 rounded-xl text-xs font-black shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
              title="چاپ کارنامه جامع مدیریتی و قراردادی کنترل کیفیت"
            >
              <Printer size={14} />
              چاپ گزارش جامع مدیریتی QC
            </button>
          )}

          {canCreateQC && activeTab === 'inspections' && (
            <button
              onClick={() => openInspectionModal(null)}
              className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black shadow-sm transition-all flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95"
            >
              <Plus size={15} strokeWidth={2.5} />
              ثبت درخواست جدید بازرسی (RFI)
            </button>
          )}

          {canCreateQC && activeTab === 'ncrs' && (
            <button
              onClick={() => openNcrModal(null)}
              className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-sm transition-all flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Plus size={15} />
              صدور عدم انطباق (NCR)
            </button>
          )}

          {canCreateQC && activeTab === 'lab_tests' && (
            <button
              onClick={() => openLabTestModal(null)}
              className="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black shadow-sm transition-all flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Plus size={15} />
              ثبت نتیجه آزمایش
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="relative w-full md:w-80">
          <Search size={17} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            placeholder="جستجو بر اساس شماره، عنوان یا موقعیت..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pr-10 pl-4 py-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          {activeTab === 'inspections' && (
            <>
              <div className="flex items-center gap-1.5 text-xs font-bold text-stone-500">
                <Filter size={14} /> وضعیت:
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white outline-none"
              >
                <option value="ALL">همه وضعیت‌ها</option>
                <option value="APPROVED">تایید شده</option>
                <option value="CONDITIONAL">تایید مشروط</option>
                <option value="REJECTED">عدم تایید / رد</option>
                <option value="PENDING">در انتظار بازرسی</option>
              </select>

              <div className="flex items-center gap-1.5 text-xs font-bold text-stone-500 mr-2">
                دسته:
              </div>
              <select
                value={disciplineFilter}
                onChange={(e) => setDisciplineFilter(e.target.value)}
                className="px-3 py-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white outline-none"
              >
                <option value="ALL">تمامی رده‌های کاری</option>
                {uniqueInspectionDisciplines.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </>
          )}

          {activeTab === 'ncrs' && (
            <>
              <div className="flex items-center gap-1.5 text-xs font-bold text-stone-500">
                <Filter size={14} /> وضعیت NCR:
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white outline-none"
              >
                <option value="ALL">همه وضعیت‌ها</option>
                <option value="OPEN">صادر شده (مفتوح)</option>
                <option value="CORRECTIVE_ACTION">در حال اقدام اصلاحی</option>
                <option value="VERIFICATION">در حال ارزیابی مجدد</option>
                <option value="CLOSED">بسته شده (مختوم)</option>
              </select>
            </>
          )}

          {activeTab === 'lab_tests' && (
            <>
              <div className="flex items-center gap-1.5 text-xs font-bold text-stone-500">
                <Filter size={14} /> انطباق فنی:
              </div>
              <select
                value={labStatusFilter}
                onChange={(e) => setLabStatusFilter(e.target.value)}
                className="px-3 py-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white outline-none"
              >
                <option value="ALL">همه وضعیت‌ها</option>
                <option value="COMPLIANT">منطبق بر مشخصات</option>
                <option value="NON_COMPLIANT">عدم انطباق (مردود)</option>
                <option value="CONDITIONAL">تایید مشروط (با ملاحظات)</option>
                <option value="PENDING">در انتظار بررسی</option>
              </select>

              <div className="flex items-center gap-1.5 text-xs font-bold text-stone-500 mr-2">
                نوع آزمایش:
              </div>
              <select
                value={labTypeFilter}
                onChange={(e) => setLabTypeFilter(e.target.value)}
                className="px-3 py-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white outline-none"
              >
                <option value="ALL">تمامی آزمایش‌ها</option>
                {uniqueLabTestTypes.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      </div>

      {/* TAB 1: INSPECTIONS & RFI LIST */}
      {activeTab === 'inspections' && (
        <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-stone-100 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="font-black text-base text-stone-900 dark:text-white">
                درخواست‌های بازرسی کیفی (RFI - Request For Inspection)
              </h3>
              <p className="text-xs text-stone-500 dark:text-slate-400 font-bold mt-1">
                لیست فرم‌های ثبت شده توسط پیمانکار و ارزیابی شده توسط دستگاه نظارت مقیم (متصل به WBS، مجوز کار و نقشه‌های شاپ)
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200/80 dark:border-slate-800 text-stone-500 dark:text-slate-400 font-black">
                  <th className="p-4">کد RFI / نقطه ITP</th>
                  <th className="p-4">عنوان فعالیت و ارتباط پیمانی</th>
                  <th className="p-4">موقعیت و نقشه شاپ</th>
                  <th className="p-4">رده کاری</th>
                  <th className="p-4">تاریخ درخواست/بازرسی</th>
                  <th className="p-4">بازرس و پیمانکار</th>
                  <th className="p-4 text-center">چک‌لیست</th>
                  <th className="p-4 text-center">وضعیت</th>
                  <th className="p-4 text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                {filteredInspections.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-12 text-center text-stone-400 dark:text-slate-500 font-bold">
                      هیچ درخواست بازرسی کیفی مطابق فیلتر یافت نشد.
                    </td>
                  </tr>
                ) : (
                  filteredInspections.map((insp) => {
                    const passedChecklists = insp.checklists.filter((c) => c.status === 'PASSED' || c.status === 'APPROVED').length;
                    const totalChecklists = insp.checklists.length;
                    const isUnread = unreadRecordIds.has(String(insp.id));

                    return (
                      <tr
                        key={insp.id}
                        id={`record-${insp.id}`}
                        onClick={() => handleNcrRowClick(insp.id)}
                        className={`hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-all duration-500 cursor-pointer ${
                          isUnread ? 'bg-amber-100/50 dark:bg-amber-950/30 border-r-4 border-r-amber-500 shadow-xs ring-1 ring-amber-400/30' : ''
                        } ${
                          highlightedRecordId === insp.id
                            ? 'bg-yellow-100/80 dark:bg-yellow-950/50 scale-[1.005] shadow-md z-10 relative ring-2 ring-amber-400'
                            : ''
                        }`}
                      >
                        <td className="p-4 font-black text-amber-600 dark:text-amber-400 dir-ltr text-right">
                          <div>{insp.rfiNumber}</div>
                          {insp.itpPointType && (
                            <span className={`inline-block mt-1 px-2 py-0.5 rounded-md text-[10px] font-black ${
                              insp.itpPointType === 'HOLD'
                                ? 'bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400'
                                : insp.itpPointType === 'WITNESS'
                                ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400'
                                : 'bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-400'
                            }`}>
                              {getItpPointLabel(insp.itpPointType)}
                            </span>
                          )}
                        </td>
                        <td className="p-4">
                          <div className="font-black text-stone-900 dark:text-white">{insp.title}</div>
                          {insp.description && (
                            <div className="text-[11px] text-stone-500 truncate max-w-xs mt-0.5">
                              {insp.description}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            {insp.wbsCode && (
                              <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800 rounded text-[10px] font-bold">
                                WBS: {insp.wbsCode}
                              </span>
                            )}
                            {insp.boqItemCode && (
                              <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800 rounded text-[10px] font-bold">
                                آیتم فهرست: {insp.boqItemCode}
                              </span>
                            )}
                            {insp.linkedPermitNumber && (
                              <span className="px-2 py-0.5 bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200/60 dark:border-purple-800 rounded text-[10px] font-bold">
                                مجوز: {insp.linkedPermitNumber}
                              </span>
                            )}
                            {insp.linkedMrsSerial && (
                              <span className="px-2 py-0.5 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 border border-cyan-200/60 dark:border-cyan-800 rounded text-[10px] font-bold">
                                MRS: {insp.linkedMrsSerial}
                              </span>
                            )}
                            {insp.inspectedQuantity ? (
                              <span className="px-2 py-0.5 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 rounded text-[10px] font-bold">
                                مقدار: {insp.inspectedQuantity.toLocaleString('fa-IR')} {insp.inspectedUnit || ''}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="p-4 font-bold text-stone-700 dark:text-slate-300">
                          <div className="flex items-center gap-1">
                            <MapPin size={13} className="text-stone-400 shrink-0" />
                            <span>{insp.location}</span>
                          </div>
                          {insp.drawingNumber && (
                            <div className="text-[10px] text-stone-500 mt-1 dir-ltr text-right">
                              DWG: {insp.drawingNumber} {insp.drawingRevision ? `(Rev.${insp.drawingRevision})` : ''}
                            </div>
                          )}
                        </td>
                        <td className="p-4 font-bold text-stone-600 dark:text-slate-300">
                          <span className="px-2.5 py-1 bg-stone-100 dark:bg-slate-800 rounded-lg text-[11px]">
                            {getDisciplineLabel(insp.discipline)}
                          </span>
                        </td>
                        <td className="p-4 font-bold text-stone-600 dark:text-slate-300">
                          <div>بازرسی: {insp.inspectionDate}</div>
                          <div className="text-[10px] text-stone-400">درخواست: {insp.requestDate}</div>
                        </td>
                        <td className="p-4 font-bold text-stone-700 dark:text-slate-300">
                          <div>{insp.inspector}</div>
                          <div className="text-[10px] text-stone-400">{insp.contractor}</div>
                        </td>
                        <td className="p-4 text-center">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveInspectionForEval(insp);
                              setIsChecklistEvalModalOpen(true);
                            }}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-black border transition-all cursor-pointer ${
                              (userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') && !isReassignSender(insp)
                                ? "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800 hover:bg-amber-100"
                                : "bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 border-stone-200 dark:border-slate-700 hover:bg-stone-200"
                            }`}
                            title={
                              (userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') && !isReassignSender(insp)
                                ? "مشاهده و ارزیابی بندهای چک‌لیست"
                                : "مشاهده بندهای چک‌لیست و نظرات بازرس"
                            }
                          >
                            <CheckSquare size={13} />
                            {passedChecklists} از {totalChecklists}
                          </button>
                        </td>
                        <td className="p-4 text-center">
                          <div className="flex flex-col items-center gap-1">
                            {getInspectionStatusBadge(insp)}
                            {insp.deductionPercent ? (
                              <span className="text-[10px] font-black text-amber-700 bg-amber-100 px-2 py-0.5 rounded-md">
                                کسر بهای مشروط: {insp.deductionPercent}٪
                              </span>
                            ) : null}
                            {insp.workflowStatus && (
                              <span className="text-[10px] font-bold text-stone-500 bg-stone-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                                چرخه: {WorkflowService.getStatusLabel(insp)}
                              </span>
                            )}
                            <WorkflowPipelineStepper item={insp} mode="mini" />
                            <WorkflowCustodyBadge
                              item={insp}
                              currentUser={currentUser}
                              userOrgType={userOrgType}
                              showOnlyWhenLockedOrAssigned
                              compact
                            />
                          </div>
                        </td>
                        <td className="p-4 text-center">
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            {/* One-click Create NCR from Rejected/Conditional RFI */}
                            {!isReassignSender(insp) &&
                              (insp.status === 'REJECTED' || insp.status === 'FAILED' || insp.status === 'CONDITIONAL' || insp.checklists.some(c => c.status === 'FAILED')) &&
                              (userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleCreateNcrFromRfi(insp);
                                  }}
                                  className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[10px] font-black flex items-center gap-1 transition-all cursor-pointer"
                                  title="صدور خودکار گزارش عدم انطباق (NCR) از این RFI"
                                >
                                  <AlertTriangle size={11} />
                                  صدور NCR
                                </button>
                              )}

                            {/* Workflow Actions */}
                            <WorkflowActionToolbar
                              item={insp}
                              currentUser={currentUser}
                              userOrgType={userOrgType}
                              onAction={(target, act) => openWorkflowModal(target, act)}
                            />

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setHistoryTarget(insp);
                                setIsHistoryModalOpen(true);
                              }}
                              className="p-2 text-stone-400 hover:text-stone-600 hover:bg-stone-100 rounded-lg transition-all"
                              title="تاریخچه"
                            >
                              <ScrollText size={16} />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openOfficialPrintModal('SINGLE_RFI', insp.id);
                              }}
                              className="p-2 text-stone-600 hover:text-amber-600 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                              title="پیش‌نمایش و چاپ فرم رسمی RFI با جدول ۹ امضا"
                            >
                              <Printer size={15} />
                            </button>
                            {currentUser && !isReassignSender(insp) && WorkflowService.canEdit(insp, currentUser) && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openInspectionModal(insp);
                                }}
                                className="p-2 text-stone-600 hover:text-amber-600 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                                title="ویرایش RFI"
                              >
                                <Edit3 size={15} />
                              </button>
                            )}
                            {currentUser && (currentUser.role === 'SYSTEM_ADMIN' || (!isReassignSender(insp) && WorkflowService.canDelete(insp, currentUser))) && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeleteTarget({ id: insp.id, title: `${insp.rfiNumber} - ${insp.title}`, type: 'rfi' });
                                }}
                                className="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-all cursor-pointer"
                                title="حذف RFI"
                              >
                                <Trash2 size={15} />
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
      )}

      {/* TAB 2: NON-CONFORMANCE REPORTS (NCR) */}
      {activeTab === 'ncrs' && (
        <div className="space-y-6">
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-3xl p-5 text-right text-stone-800 dark:text-slate-200 text-xs font-bold flex items-start gap-3">
            <ShieldAlert size={20} className="text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-black text-sm text-amber-800 dark:text-amber-400 mb-1">
                دستورالعمل مدیریت عدم انطباق‌ها (NCR Procedure - نشریه ۵۵ و استاندارد ISO 9001)
              </h4>
              <p className="leading-relaxed">
                گزارش‌های عدم انطباق (NCR) در مواردی که کارهای اجرایی یا مصالح ورودی با نقشه‌های مصوب و مشخصات فنی مطابقت ندارند صادر می‌گردد. تعیین تکلیف فنی (Disposition) اعم از «تخریب و اجرای مجدد»، «تعمیر و اصلاح»، «پذیرش مشروط با کسر بها در صورت‌وضعیت» یا «مرجوع کردن محموله از کارگاه» در این بخش ثبت و در محاسبات مالی ۴ تیپ قرارداد اعمال می‌شود.
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200/80 dark:border-slate-800 text-stone-500 dark:text-slate-400 font-black">
                    <th className="p-4">شماره NCR / منشأ</th>
                    <th className="p-4">عنوان، شرح عیب و تعیین تکلیف</th>
                    <th className="p-4">موقعیت و ارتباط پیمانی</th>
                    <th className="p-4">رده کاری</th>
                    <th className="p-4">صادرکننده / مسئول</th>
                    <th className="p-4">تاریخ‌ها</th>
                    <th className="p-4">اقدامات اصلاحی پیشنهادی</th>
                    <th className="p-4 text-center">وضعیت و چرخه</th>
                    <th className="p-4 text-center">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                  {filteredNcrs.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-12 text-center text-stone-400 dark:text-slate-500 font-bold">
                        هیچ عدم انطباقی با این مشخصات ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    filteredNcrs.map((ncr) => {
                      const isUnread = unreadRecordIds.has(String(ncr.id));
                      return (
                        <tr 
                          key={ncr.id} 
                          id={`record-${ncr.id}`}
                          onClick={() => handleNcrRowClick(ncr.id)}
                          className={`hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-all duration-500 cursor-pointer ${
                            isUnread ? 'bg-amber-100/50 dark:bg-amber-950/30 border-r-4 border-r-amber-500 shadow-xs ring-1 ring-amber-400/30' : ''
                          } ${
                            highlightedRecordId === ncr.id
                              ? 'bg-yellow-100/80 dark:bg-yellow-950/50 scale-[1.005] shadow-md z-10 relative ring-2 ring-amber-400'
                              : ''
                          }`}
                        >
                          <td className="p-4 font-black text-rose-600 dark:text-rose-400 dir-ltr text-right whitespace-nowrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span>{ncr.ncrNumber}</span>
                              {isUnread && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                                  دیده نشده
                                </span>
                              )}
                            </div>
                            <div className="flex flex-col gap-1 mt-1 text-[10px]">
                              {ncr.sourceRfiNumber && (
                                <span className="text-amber-600 font-bold">RFI: {ncr.sourceRfiNumber}</span>
                              )}
                              {ncr.sourceLabTestNumber && (
                                <span className="text-blue-600 font-bold">LAB: {ncr.sourceLabTestNumber}</span>
                              )}
                              {ncr.linkedMrsSerial && (
                                <span className="text-cyan-600 font-bold">MRS: {ncr.linkedMrsSerial}</span>
                              )}
                            </div>
                          </td>
                        <td className="p-4">
                          <div className="font-black text-stone-900 dark:text-white mb-1 max-w-xs leading-relaxed">{ncr.title}</div>
                          {ncr.description && (
                            <div className="text-[11px] text-stone-500 dark:text-slate-400 max-w-xs whitespace-pre-wrap leading-relaxed">
                              <strong>شرح عیب:</strong> {ncr.description}
                            </div>
                          )}
                          {ncr.rootCause && (
                            <div className="text-[10px] text-stone-500 mt-1 max-w-xs">
                              <strong>علت ریشه‌ای:</strong> {ncr.rootCause}
                            </div>
                          )}
                          {ncr.disposition && (
                            <div className="mt-1.5">
                              <span className="px-2 py-0.5 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded text-[10px] font-black">
                                رای فنی: {getDispositionLabel(ncr.disposition)}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="p-4 font-bold text-stone-700 dark:text-slate-300">
                          <div className="flex items-center gap-1.5 whitespace-nowrap">
                            <MapPin size={13} className="text-stone-400 shrink-0" />
                            <span>{ncr.location}</span>
                          </div>
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {ncr.wbsCode && (
                              <span className="px-1.5 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded text-[10px]">
                                WBS: {ncr.wbsCode}
                              </span>
                            )}
                            {ncr.boqItemCode && (
                              <span className="px-1.5 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 rounded text-[10px]">
                                آیتم: {ncr.boqItemCode}
                              </span>
                            )}
                            {ncr.financialImpactAmount ? (
                              <span className="px-1.5 py-0.5 bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 rounded text-[10px] font-black">
                                اثر مالی: {ncr.financialImpactAmount.toLocaleString('fa-IR')} ریال
                              </span>
                            ) : null}
                            {ncr.deductionPercent ? (
                              <span className="px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded text-[10px] font-black">
                                جریمه/کسر: {ncr.deductionPercent}٪
                              </span>
                            ) : null}
                            {ncr.blocksMilestonePayment && (
                              <span className="px-1.5 py-0.5 bg-red-600 text-white rounded text-[9px] font-black">
                                {normalizedContractType === 'LUMP_SUM' ? 'مسدودکننده مایلستون' : 'مسدودکننده صورت‌وضعیت'}
                              </span>
                            )}
                            {normalizedContractType === 'COST_PLUS' && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                  ncr.isReimbursableInCostPlus
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-900 text-amber-100'
                                }`}
                              >
                                {ncr.isReimbursableInCostPlus ? 'قابل استرداد (دستور تغییر)' : 'غیرقابل استرداد (قصور)'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-4 font-bold text-stone-600 dark:text-slate-300">
                          <span className="px-2.5 py-1 bg-stone-100 dark:bg-slate-800 rounded-lg text-[11px] whitespace-nowrap">
                            {getDisciplineLabel(ncr.discipline)}
                          </span>
                        </td>
                        <td className="p-4 text-stone-700 dark:text-slate-300 font-bold whitespace-nowrap space-y-1">
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-stone-400">صادرکننده:</span>
                            <span>{ncr.issuedBy}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-stone-400">مسئول:</span>
                            <span>{ncr.responsibleParty}</span>
                          </div>
                        </td>
                        <td className="p-4 font-bold text-stone-600 dark:text-slate-300 whitespace-nowrap space-y-1">
                          <div>صدور: {ncr.issueDate}</div>
                          <div className={`text-[10px] ${QcService.isNcrOverdue(ncr) ? 'text-rose-600 font-black' : 'text-stone-400'}`}>
                            مهلت: {ncr.deadlineDate || '---'}
                          </div>
                          {QcService.isNcrOverdue(ncr) && (
                            <span className="inline-block px-1.5 py-0.5 bg-rose-100 text-rose-700 border border-rose-200 rounded text-[9px] font-black">
                              تأخیر در مهلت رفع نقص
                            </span>
                          )}
                          {ncr.stoppageHours ? (
                            <div className="text-[10px] text-rose-600 font-black">توقف کار: {ncr.stoppageHours} ساعت</div>
                          ) : null}
                        </td>
                        <td className="p-4">
                          <div className="space-y-1.5 max-w-[240px] text-[11px] font-bold">
                            {ncr.correctiveActionContractor && (
                              <div className="p-1.5 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300 rounded-lg border border-emerald-200/20">
                                <span className="font-black text-[9px] block mb-0.5 text-emerald-600 dark:text-emerald-400">پیشنهاد پیمانکار:</span>
                                <div className="leading-relaxed">{ncr.correctiveActionContractor}</div>
                              </div>
                            )}
                            {ncr.correctiveActionConsultant && (
                              <div className="p-1.5 bg-blue-50 dark:bg-blue-950/20 text-blue-800 dark:text-blue-300 rounded-lg border border-blue-200/20">
                                <span className="font-black text-[9px] block mb-0.5 text-blue-600 dark:text-blue-400">پیشنهاد مشاور:</span>
                                <div className="leading-relaxed">{ncr.correctiveActionConsultant}</div>
                              </div>
                            )}
                            {ncr.correctiveActionEmployer && (
                              <div className="p-1.5 bg-amber-50 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300 rounded-lg border border-amber-200/20">
                                <span className="font-black text-[9px] block mb-0.5 text-amber-600 dark:text-amber-400">پیشنهاد کارفرما:</span>
                                <div className="leading-relaxed">{ncr.correctiveActionEmployer}</div>
                              </div>
                            )}
                            {!ncr.correctiveActionContractor && !ncr.correctiveActionConsultant && !ncr.correctiveActionEmployer && ncr.correctiveAction && (
                              <div className="p-1.5 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 rounded-lg border border-stone-200/20">
                                <span className="font-black text-[9px] block mb-0.5 text-stone-500">اقدام اصلاحی:</span>
                                <div className="leading-relaxed">{ncr.correctiveAction}</div>
                              </div>
                            )}
                            {!ncr.correctiveActionContractor && !ncr.correctiveActionConsultant && !ncr.correctiveActionEmployer && !ncr.correctiveAction && (
                              <span className="text-stone-400">ثبت نشده</span>
                            )}
                          </div>
                        </td>
                        <td className="p-4 text-center whitespace-nowrap">
                          <div className="flex flex-col items-center gap-1.5">
                            {getNcrStatusBadge(ncr.status)}
                            {getNcrSeverityBadge(ncr.severity)}
                            {ncr.workflowStatus && (
                              <span className="text-[10px] font-bold text-stone-500 bg-stone-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                                چرخه: {WorkflowService.getStatusLabel(ncr)}
                              </span>
                            )}
                            <WorkflowPipelineStepper item={ncr} mode="mini" />
                            <WorkflowCustodyBadge
                              item={ncr}
                              currentUser={currentUser}
                              userOrgType={userOrgType}
                              showOnlyWhenLockedOrAssigned
                              compact
                            />
                          </div>
                        </td>
                        <td className="p-4 text-center">
                          <div className="flex items-center justify-center gap-1.5 flex-wrap min-w-[120px]">
                            {/* Workflow Actions (hidden once current user has sent the NCR until it returns) */}
                            {currentUser && !isReassignSender(ncr) && (
                              <>
                                {canSendNcrToConsultant(ncr) && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setNcrHandoffTarget(ncr);
                                      setNcrHandoffType('TO_CONSULTANT');
                                      setNcrHandoffAssignee('');
                                      setNcrHandoffComment('');
                                      setIsNcrHandoffModalOpen(true);
                                    }}
                                    className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[10px] font-black transition-all cursor-pointer flex items-center gap-1 shadow-xs"
                                  >
                                    <Send size={11} />
                                    ارسال به مشاور
                                  </button>
                                )}

                                {canSendNcrToEmployer(ncr) && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setNcrHandoffTarget(ncr);
                                      setNcrHandoffType('TO_EMPLOYER');
                                      setNcrHandoffAssignee('');
                                      setNcrHandoffComment('');
                                      setIsNcrHandoffModalOpen(true);
                                    }}
                                    className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[10px] font-black transition-all cursor-pointer flex items-center gap-1 shadow-xs"
                                  >
                                    <Send size={11} />
                                    ارسال به کارفرما
                                  </button>
                                )}

                                {canSendNcrToContractor(ncr) && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setNcrHandoffTarget(ncr);
                                      setNcrHandoffType('TO_CONTRACTOR');
                                      setNcrHandoffAssignee('');
                                      setNcrHandoffComment('');
                                      setIsNcrHandoffModalOpen(true);
                                    }}
                                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-black transition-all cursor-pointer flex items-center gap-1 shadow-xs"
                                  >
                                    <Send size={11} />
                                    ارسال به پیمانکار
                                  </button>
                                )}

                                <WorkflowActionToolbar
                                  item={ncr}
                                  currentUser={currentUser}
                                  userOrgType={userOrgType}
                                  onAction={(target, act) => openWorkflowModal(target, act)}
                                />
                              </>
                            )}

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openOfficialPrintModal('SINGLE_NCR', ncr.id);
                              }}
                              className="p-2 text-stone-600 hover:text-amber-600 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                              title="پیش‌نمایش و چاپ فرم رسمی NCR با جدول ۹ امضا"
                            >
                              <Printer size={15} />
                            </button>

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setHistoryTarget(ncr);
                                setIsHistoryModalOpen(true);
                              }}
                              className="p-1.5 text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-lg transition-all"
                              title="تاریخچه"
                            >
                              <ScrollText size={14} />
                            </button>

                            {currentUser && !isReassignSender(ncr) && WorkflowService.canEdit(ncr, currentUser) && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openNcrModal(ncr);
                                }}
                                className="p-1.5 text-amber-500 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-lg transition-all"
                                title="ویرایش"
                              >
                                <Edit3 size={14} />
                              </button>
                            )}

                            {currentUser && (currentUser.role === 'SYSTEM_ADMIN' || (!isReassignSender(ncr) && WorkflowService.canDelete(ncr, currentUser))) && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeleteTarget({ id: ncr.id, title: `${ncr.ncrNumber} - ${ncr.title}`, type: 'ncr' });
                                }}
                                className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-all cursor-pointer"
                                title="حذف NCR"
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

      {/* TAB 3: LAB TESTS & MATERIALS QUALITY */}
      {activeTab === 'lab_tests' && (
        <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-stone-100 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="font-black text-base text-stone-900 dark:text-white">
                ثبت و ردیابی آزمایش‌های کارگاهی و کنترل کیفیت مصالح
              </h3>
              <p className="text-xs text-stone-500 dark:text-slate-400 font-bold mt-1">
                نتایج آزمایشگاه‌های مرجع بتن، خاک، کشش آرماتور و تست‌های غیرمخرب جوش (متصل به MRS و RFI)
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200/80 dark:border-slate-800 text-stone-500 dark:text-slate-400 font-black">
                  <th className="p-4">شماره شیت / ارتباط</th>
                  <th className="p-4">نوع آزمایش و مشخصات نمونه</th>
                  <th className="p-4">محل و پارت نمونه‌گیری</th>
                  <th className="p-4">تاریخ نمونه‌گیری / آزمایش</th>
                  <th className="p-4">مشخصه طراحی (معیار)</th>
                  <th className="p-4">نتیجه حاصله</th>
                  <th className="p-4">آزمایشگاه مرجع</th>
                  <th className="p-4 text-center">انطباق فنی</th>
                  <th className="p-4 text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                {filteredLabTests.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-12 text-center text-stone-400 font-bold">
                      هیچ آزمایشگاهی ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  filteredLabTests.map((lab) => {
                    const isUnread = unreadRecordIds.has(String(lab.id));
                    return (
                      <tr
                        key={lab.id}
                        id={`record-${lab.id}`}
                        onClick={() => handleNcrRowClick(lab.id)}
                        className={`hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-all duration-500 cursor-pointer ${
                          isUnread ? 'bg-amber-100/50 dark:bg-amber-950/30 border-r-4 border-r-amber-500 shadow-xs ring-1 ring-amber-400/30' : ''
                        } ${
                          highlightedRecordId === lab.id
                            ? 'bg-yellow-100/80 dark:bg-yellow-950/50 scale-[1.005] shadow-md z-10 relative ring-2 ring-amber-400'
                            : ''
                        }`}
                      >
                      <td className="p-4 font-black text-amber-600 dark:text-amber-400 dir-ltr text-right">
                        <div>{lab.testNumber}</div>
                        <div className="flex flex-col gap-0.5 mt-1 text-[10px]">
                          {lab.linkedMrsSerial && (
                            <span className="text-cyan-600 font-bold">
                              MRS: {lab.linkedMrsSerial}
                              {lab.linkedMrsItemName ? ` (${lab.linkedMrsItemName})` : ''}
                            </span>
                          )}
                          {lab.linkedRfiNumber && (
                            <span className="text-amber-700 font-bold">RFI: {lab.linkedRfiNumber}</span>
                          )}
                          {lab.wbsCode && (
                            <span className="text-indigo-600 font-bold">WBS: {lab.wbsCode}</span>
                          )}
                        </div>
                      </td>
                      <td className="p-4">
                        <div className="font-black text-stone-900 dark:text-white">
                          {getLabTestTypeLabel(lab.testType)}
                        </div>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {lab.specimenAgeDays ? (
                            <span className="px-1.5 py-0.5 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 rounded text-[10px] font-bold">
                              سن نمونه: {lab.specimenAgeDays} روزه
                            </span>
                          ) : null}
                          {lab.batchOrLotNumber && (
                            <span className="px-1.5 py-0.5 bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 rounded text-[10px] font-bold">
                              بچ/ذوب: {lab.batchOrLotNumber}
                            </span>
                          )}
                          {lab.slumpOrTemp && (
                            <span className="px-1.5 py-0.5 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 rounded text-[10px] font-bold">
                              اسلامپ/دما: {lab.slumpOrTemp}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4 font-bold text-stone-700 dark:text-slate-300">{lab.sampleLocation}</td>
                      <td className="p-4 font-bold text-stone-600 dark:text-slate-400">
                        <div>آزمایش: {lab.testDate}</div>
                        <div className="text-[10px] text-stone-400">نمونه‌گیری: {lab.samplingDate}</div>
                      </td>
                      <td className="p-4 font-bold text-stone-600 dark:text-slate-300">{lab.designSpecification}</td>
                      <td className="p-4 font-black text-stone-900 dark:text-white">{lab.resultValue}</td>
                      <td className="p-4 font-bold text-stone-600 dark:text-slate-300">
                        <div>{lab.labName}</div>
                        {lab.approvedBy && (
                          <div className="text-[10px] text-stone-400">تایید: {lab.approvedBy}</div>
                        )}
                      </td>
                      <td className="p-4 text-center min-w-[210px]">
                        <div className="flex flex-col items-center gap-1.5">
                          {/* Consultant Opinion */}
                          <div className="flex items-center gap-1 text-[11px]">
                            <span className="text-stone-400 font-bold">مشاور:</span>
                            {(userOrgType === 'CONSULTANT' || currentUser?.role === 'SYSTEM_ADMIN') &&
                            !isReassignSender(lab) &&
                            (!lab.assigneeId || lab.assigneeId === currentUser?.id) &&
                            !lab.isFinalFrozen &&
                            lab.workflowStatus !== WorkflowStatus.APPROVED_BY_EMPLOYER &&
                            (!lab.consultantComplianceStatus || lab.consultantComplianceStatus === 'PENDING') ? (
                              <select
                                value={lab.consultantComplianceStatus || (userOrgType === 'CONSULTANT' ? lab.complianceStatus : 'PENDING')}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  const newStatus = e.target.value as 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING';
                                  handleUpdateLabCompliance(lab.id, 'CONSULTANT', newStatus);
                                }}
                                className="px-2 py-0.5 rounded-lg text-[10px] font-bold border outline-none cursor-pointer bg-white dark:bg-slate-900 border-stone-300 dark:border-slate-700 text-stone-800 dark:text-slate-200"
                              >
                                <option value="PENDING">در انتظار بررسی</option>
                                <option value="COMPLIANT">منطبق</option>
                                <option value="NON_COMPLIANT">عدم انطباق</option>
                                <option value="CONDITIONAL">تایید مشروط</option>
                              </select>
                            ) : (
                              renderComplianceBadge(lab.consultantComplianceStatus || (lab.employerComplianceStatus ? undefined : lab.complianceStatus))
                            )}
                          </div>

                          {/* Employer Opinion (Final Criterion) */}
                          <div className="flex items-center gap-1 text-[11px]">
                            <span className="text-stone-400 font-bold">کارفرما (نهایی):</span>
                            {(userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') &&
                            !isReassignSender(lab) &&
                            (!lab.assigneeId || lab.assigneeId === currentUser?.id) &&
                            !lab.isFinalFrozen &&
                            lab.workflowStatus !== WorkflowStatus.APPROVED_BY_EMPLOYER &&
                            (!lab.employerComplianceStatus || lab.employerComplianceStatus === 'PENDING') ? (
                              <select
                                value={lab.employerComplianceStatus || (userOrgType === 'EMPLOYER' ? lab.complianceStatus : 'PENDING')}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  const newStatus = e.target.value as 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING';
                                  handleUpdateLabCompliance(lab.id, 'EMPLOYER', newStatus);
                                }}
                                className="px-2 py-0.5 rounded-lg text-[10px] font-bold border outline-none cursor-pointer bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-300"
                              >
                                <option value="PENDING">در انتظار نظر کارفرما</option>
                                <option value="COMPLIANT">منطبق (تایید نهایی)</option>
                                <option value="NON_COMPLIANT">عدم انطباق (رد نهایی)</option>
                                <option value="CONDITIONAL">تایید مشروط</option>
                              </select>
                            ) : (
                              renderComplianceBadge(lab.employerComplianceStatus)
                            )}
                          </div>

                          {/* Effective Result Badge */}
                          <div className="pt-1 border-t border-stone-200 dark:border-slate-800 w-full flex justify-center">
                            <span className="text-[10px] font-black text-stone-600 dark:text-slate-300">
                              نتیجه نهایی: {getComplianceStatusText(getEffectiveComplianceStatus(lab), 'final')}
                            </span>
                          </div>

                          {lab.workflowStatus && (
                            <span className="text-[10px] font-bold text-stone-500 bg-stone-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                              چرخه: {WorkflowService.getStatusLabel(lab)}
                            </span>
                          )}
                          <WorkflowPipelineStepper item={lab} mode="mini" />
                          <WorkflowCustodyBadge
                            item={lab}
                            currentUser={currentUser}
                            userOrgType={userOrgType}
                            showOnlyWhenLockedOrAssigned
                            compact
                          />
                        </div>
                      </td>
                      <td className="p-4 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          {/* One-click Create NCR from Failed Lab Test */}
                          {currentUser &&
                            !isReassignSender(lab) &&
                            getEffectiveComplianceStatus(lab) === 'NON_COMPLIANT' &&
                            (userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER' || currentUser.role === 'SYSTEM_ADMIN') && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCreateNcrFromLab(lab);
                                }}
                                className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[10px] font-black flex items-center gap-1 transition-all cursor-pointer"
                                title="صدور خودکار گزارش عدم انطباق (NCR) از این آزمایش مردود"
                              >
                                <AlertTriangle size={11} />
                                صدور NCR
                              </button>
                            )}

                          {/* Workflow Actions */}
                          <WorkflowActionToolbar
                            item={lab}
                            currentUser={currentUser}
                            userOrgType={userOrgType}
                            onAction={(target, act) => openWorkflowModal(target, act)}
                          />

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              openOfficialPrintModal('SINGLE_LAB', lab.id);
                            }}
                            className="p-2 text-stone-600 hover:text-amber-600 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                            title="پیش‌نمایش و چاپ فرم رسمی آزمایشگاه با جدول ۹ امضا"
                          >
                            <Printer size={15} />
                          </button>

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setHistoryTarget(lab);
                              setIsHistoryModalOpen(true);
                            }}
                            className="p-2 text-stone-400 hover:text-stone-600 hover:bg-stone-100 rounded-lg transition-all"
                            title="تاریخچه"
                          >
                            <ScrollText size={16} />
                          </button>
                          {currentUser && !lab.isFinalFrozen && lab.workflowStatus !== WorkflowStatus.APPROVED_BY_EMPLOYER && !isReassignSender(lab) && (WorkflowService.canEdit(lab, currentUser) || ((userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER' || currentUser.role === 'SYSTEM_ADMIN') && (!lab.assigneeId || lab.assigneeId === currentUser.id))) && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openLabTestModal(lab);
                              }}
                              className="p-2 text-stone-600 hover:text-amber-600 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                              title="ویرایش شیت آزمایشگاه"
                            >
                              <Edit3 size={15} />
                            </button>
                          )}
                          {currentUser && (currentUser.role === 'SYSTEM_ADMIN' || (!isReassignSender(lab) && WorkflowService.canDelete(lab, currentUser))) && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget({ id: lab.id, title: `${lab.testNumber} - ${lab.sampleLocation}`, type: 'lab' });
                              }}
                              className="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-all cursor-pointer"
                              title="حذف شیت آزمایشگاه"
                            >
                              <Trash2 size={15} />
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
      )}

      {/* TAB 4: STANDARD CHECKLISTS LIBRARY */}
      {activeTab === 'standards' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-black text-lg text-stone-900 dark:text-white">بانک چک‌لیست‌های مرجع کارگاهی و برنامه بازرسی و تست (ITP)</h3>
              <p className="text-xs text-stone-500 dark:text-slate-400 font-bold mt-1">
                {userOrgType === 'CONTRACTOR'
                  ? 'نمایش الگوهای تعریف‌شده توسط مشاور و کارفرما منطبق بر نشریه ۵۵ و مباحث مقررات ملی'
                  : 'مدیریت و افزودن الگوهای چک‌لیست کیفی و نقاط کنترلی ITP برای استفاده در درخواست‌های بازرسی کارگاه'}
              </p>
            </div>
            {canCreateQC && (userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') && (
              <button
                onClick={handleOpenAddStdChecklist}
                className="flex items-center gap-2 bg-amber-600 hover:bg-amber-700 text-white px-5 py-2.5 rounded-2xl font-bold text-xs shadow-sm shadow-amber-600/10 transition-all duration-200 cursor-pointer"
              >
                <Plus size={16} />
                <span>افزودن چک‌لیست مرجع جدید</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {standardChecklists.map((chk) => (
              <div
                key={chk.id}
                className="bg-white dark:bg-slate-900 p-6 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 shadow-sm space-y-4"
              >
                <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-black text-amber-600 uppercase tracking-widest">
                        {chk.category} {chk.discipline ? `(${getDisciplineLabel(chk.discipline)})` : ''}
                      </span>
                      {chk.itpPointType && (
                        <span className="px-2 py-0.5 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 rounded text-[10px] font-black">
                          {getItpPointLabel(chk.itpPointType)}
                        </span>
                      )}
                      {chk.referenceStandard && (
                        <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded text-[10px] font-bold">
                          مرجع: {chk.referenceStandard}
                        </span>
                      )}
                    </div>
                    <h4 className="font-black text-base text-stone-900 dark:text-white mt-1">{chk.title}</h4>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2.5 py-1 bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 rounded-lg text-xs font-bold">
                      {chk.items.length} بند
                    </span>
                    {(userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') && (
                      <div className="flex items-center gap-1.5 border-r border-stone-200 dark:border-slate-800 pr-2 mr-2">
                        <button
                          onClick={() => handleOpenEditStdChecklist(chk)}
                          title="ویرایش چک‌لیست"
                          className="p-1.5 bg-stone-50 hover:bg-amber-50 hover:text-amber-700 text-stone-500 rounded-lg transition-colors border border-stone-100 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400"
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          onClick={() => setDeleteTarget({ id: chk.id, title: chk.title, type: 'standard' })}
                          title="حذف چک‌لیست"
                          className="p-1.5 bg-stone-50 hover:bg-rose-50 hover:text-rose-700 text-stone-500 rounded-lg transition-colors border border-stone-100 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <ul className="space-y-2.5">
                  {chk.items.map((item, idx) => (
                    <li key={idx} className="text-xs font-bold text-stone-700 dark:text-slate-300 flex items-start gap-2.5">
                      <span className="w-5 h-5 bg-amber-500/10 text-amber-700 dark:text-amber-400 rounded-md flex items-center justify-center shrink-0 font-black text-[10px] mt-0.5">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: QC ANALYTICS, 4-CONTRACT-TYPE BLOCKERS & INBOUND MATERIAL QC QUEUE (MRS) */}
      {activeTab === 'analytics_mrs' && (
        <div className="space-y-6">
          {/* 4-Contract-Type QC Financial & Contractual Impact Banner */}
          <div className="bg-gradient-to-l from-indigo-950 via-slate-900 to-stone-900 text-white p-6 md:p-8 rounded-[2.5rem] border border-indigo-500/30 shadow-lg space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <Scale className="text-amber-400" size={22} />
                  <h3 className="text-lg md:text-xl font-black">
                    تحلیل اثرات قراردادی و مالی کنترل کیفیت ({contractTypeLabel})
                  </h3>
                  <span className="px-2.5 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-400/30 rounded-lg text-[10px] font-black">
                    {contractProfile.legalReference}
                  </span>
                </div>
                <p className="text-xs text-slate-300 font-bold leading-relaxed max-w-3xl">
                  {contractProfile.ncrGuidance}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
                {normalizedContractType === 'COST_PLUS' ? (
                  <>
                    <div className="bg-rose-500/15 backdrop-blur-xs p-3.5 rounded-2xl border border-rose-400/30 text-center">
                      <span className="text-[10px] text-rose-200 font-bold block">دوباره‌کاری غیرقابل استرداد</span>
                      <span className="text-sm font-black text-rose-300 mt-1 block">
                        {contractualAnalytics.nonReimbursableReworkTotal.toLocaleString('fa-IR')} ریال
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">هزینه آزمایشگاه (قابل استرداد)</span>
                      <span className="text-sm font-black text-emerald-400 mt-1 block">
                        {contractualAnalytics.totalLabCost.toLocaleString('fa-IR')} ریال
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">توقف جبهه کاری (NCR)</span>
                      <span className="text-sm font-black text-amber-400 mt-1 block">
                        {contractualAnalytics.totalStoppageHours.toLocaleString('fa-IR')} ساعت
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">نرخ پذیرش بار اول (FTR)</span>
                      <span className="text-sm font-black text-cyan-400 mt-1 block">
                        {contractualAnalytics.ftrRate}٪
                      </span>
                    </div>
                  </>
                ) : normalizedContractType === 'LUMP_SUM' ? (
                  <>
                    <div className="bg-rose-500/15 backdrop-blur-xs p-3.5 rounded-2xl border border-rose-400/30 text-center">
                      <span className="text-[10px] text-rose-200 font-bold block">مایلستون‌های مسدودشده</span>
                      <span className="text-sm font-black text-rose-300 mt-1 block">
                        {contractualAnalytics.impactedWbsNodes.filter((n) => n.isBlocked).length.toLocaleString('fa-IR')} مرحله
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">Hold Point منتظر تایید</span>
                      <span className="text-sm font-black text-amber-400 mt-1 block">
                        {contractualAnalytics.openHoldPoints.length.toLocaleString('fa-IR')} مورد
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">NCR مسدودکننده پرداخت</span>
                      <span className="text-sm font-black text-rose-400 mt-1 block">
                        {contractualAnalytics.blockingNcrs.length.toLocaleString('fa-IR')} فقره
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">نرخ پذیرش بار اول (FTR)</span>
                      <span className="text-sm font-black text-cyan-400 mt-1 block">
                        {contractualAnalytics.ftrRate}٪
                      </span>
                    </div>
                  </>
                ) : normalizedContractType === 'CBS' ? (
                  <>
                    <div className="bg-rose-500/15 backdrop-blur-xs p-3.5 rounded-2xl border border-rose-400/30 text-center">
                      <span className="text-[10px] text-rose-200 font-bold block">گره‌های CBS دارای مانع کیفی</span>
                      <span className="text-sm font-black text-rose-300 mt-1 block">
                        {contractualAnalytics.impactedWbsNodes.length.toLocaleString('fa-IR')} گره
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">Hold Point منتظر تایید</span>
                      <span className="text-sm font-black text-amber-400 mt-1 block">
                        {contractualAnalytics.openHoldPoints.length.toLocaleString('fa-IR')} مورد
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">کل اثر مالی NCRها</span>
                      <span className="text-sm font-black text-emerald-400 mt-1 block">
                        {contractualAnalytics.totalFinancialImpact.toLocaleString('fa-IR')} ریال
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">نرخ پذیرش بار اول (FTR)</span>
                      <span className="text-sm font-black text-cyan-400 mt-1 block">
                        {contractualAnalytics.ftrRate}٪
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="bg-rose-500/15 backdrop-blur-xs p-3.5 rounded-2xl border border-rose-400/30 text-center">
                      <span className="text-[10px] text-rose-200 font-bold block">برآورد کسر بها و خسارت</span>
                      <span className="text-sm font-black text-rose-300 mt-1 block">
                        {contractualAnalytics.totalFinancialImpact.toLocaleString('fa-IR')} ریال
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">ردیف‌های BOQ متأثر</span>
                      <span className="text-sm font-black text-amber-400 mt-1 block">
                        {contractualAnalytics.boqAffectedCodes.length.toLocaleString('fa-IR')} ردیف
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">NCR دارای تأخیر مهلت</span>
                      <span className="text-sm font-black text-rose-400 mt-1 block">
                        {contractualAnalytics.overdueNcrs.length.toLocaleString('fa-IR')} فقره
                      </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/10 text-center">
                      <span className="text-[10px] text-slate-300 font-bold block">نرخ پذیرش بار اول (FTR)</span>
                      <span className="text-sm font-black text-cyan-400 mt-1 block">
                        {contractualAnalytics.ftrRate}٪
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Cross-Module Live Blockers Matrix (Execution, Technical Office Statements, Project Control) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Hold Points Awaiting Clearance */}
            <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-2.5">
                <span className="font-black text-xs text-stone-900 dark:text-white flex items-center gap-2">
                  <ShieldAlert size={16} className="text-rose-600" />
                  نقاط توقف اجباری (Hold Point) باز
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 text-[10px] font-black">
                  {contractualAnalytics.openHoldPoints.length} مورد
                </span>
              </div>
              {contractualAnalytics.openHoldPoints.length === 0 ? (
                <p className="text-[11px] font-bold text-emerald-700 bg-emerald-50/70 rounded-xl p-3">
                  همه نقاط توقف بازرسی پروژه تایید و ترخیص شده‌اند.
                </p>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto pl-1">
                  {contractualAnalytics.openHoldPoints.slice(0, 8).map((hp) => (
                    <div key={hp.id} className="p-2.5 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200/70 dark:border-slate-700 text-[11px] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-amber-700 dark:text-amber-400 dir-ltr">{hp.rfiNumber}</span>
                        <span className="text-[10px] font-bold text-stone-500">{hp.wbsCode || hp.boqItemCode || 'عمومی'}</span>
                      </div>
                      <div className="font-bold text-stone-800 dark:text-slate-200 truncate">{hp.title}</div>
                      <div className="text-[10px] text-stone-500">{hp.location} {hp.linkedPermitNumber ? `| مجوز: ${hp.linkedPermitNumber}` : ''}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* WBS / CBS / Milestone / Cost Center Impact */}
            <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-2.5">
                <span className="font-black text-xs text-stone-900 dark:text-white flex items-center gap-2">
                  <Layers size={16} className="text-indigo-600" />
                  موانع کیفی روی {normalizedContractType === 'LUMP_SUM' ? 'مایلستون‌ها' : normalizedContractType === 'COST_PLUS' ? 'مراکز هزینه' : 'ساختار شکست (WBS/CBS)'}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 text-[10px] font-black">
                  {contractualAnalytics.impactedWbsNodes.length} گره
                </span>
              </div>
              {contractualAnalytics.impactedWbsNodes.length === 0 ? (
                <p className="text-[11px] font-bold text-emerald-700 bg-emerald-50/70 rounded-xl p-3">
                  هیچ گره WBS/CBS یا مایلستونی دارای مانع کیفی باز نیست.
                </p>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto pl-1">
                  {contractualAnalytics.impactedWbsNodes.slice(0, 8).map((node) => (
                    <div key={node.code} className="p-2.5 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200/70 dark:border-slate-700 text-[11px] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-indigo-700 dark:text-indigo-400 dir-ltr">{node.code}</span>
                        {node.weightPercent > 0 && (
                          <span className="text-[10px] font-bold text-stone-500">وزن: {node.weightPercent}٪</span>
                        )}
                      </div>
                      <div className="font-bold text-stone-800 dark:text-slate-200 truncate">{node.title}</div>
                      <div className="flex flex-wrap gap-1.5 text-[10px] font-black">
                        {node.openNcrs > 0 && <span className="text-rose-600">{node.openNcrs} NCR باز</span>}
                        {node.pendingHoldPoints > 0 && <span className="text-amber-700">{node.pendingHoldPoints} Hold Point</span>}
                        {node.financialImpact > 0 && <span className="text-stone-600">{node.financialImpact.toLocaleString('fa-IR')} ریال</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Overdue NCRs & Cost/BOQ Impact */}
            <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-2.5">
                <span className="font-black text-xs text-stone-900 dark:text-white flex items-center gap-2">
                  <AlertTriangle size={16} className="text-amber-600" />
                  عدم انطباق‌های با تأخیر / مؤثر بر صورت‌وضعیت
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 text-[10px] font-black">
                  {contractualAnalytics.overdueNcrs.length} با تأخیر
                </span>
              </div>
              {contractualAnalytics.openNcrs.length === 0 ? (
                <p className="text-[11px] font-bold text-emerald-700 bg-emerald-50/70 rounded-xl p-3">
                  عدم انطباق باز یا دارای اثر مالی/تأخیر در این پروژه وجود ندارد.
                </p>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto pl-1">
                  {contractualAnalytics.openNcrs.slice(0, 8).map((n) => {
                    const overdue = QcService.isNcrOverdue(n);
                    return (
                      <div key={n.id} className={`p-2.5 rounded-xl border text-[11px] space-y-1 ${overdue ? 'bg-rose-50/70 border-rose-200' : 'bg-stone-50 dark:bg-slate-800/60 border-stone-200/70 dark:border-slate-700'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-black text-rose-700 dir-ltr">{n.ncrNumber}</span>
                          {overdue ? (
                            <span className="text-[9px] font-black text-white bg-rose-600 px-1.5 py-0.5 rounded">تأخیر از {n.deadlineDate}</span>
                          ) : (
                            <span className="text-[10px] font-bold text-stone-500">مهلت: {n.deadlineDate || '---'}</span>
                          )}
                        </div>
                        <div className="font-bold text-stone-800 dark:text-slate-200 truncate">{n.title}</div>
                        <div className="flex flex-wrap gap-1.5 text-[10px] font-bold text-stone-600">
                          {n.boqItemCode && <span>BOQ: {n.boqItemCode}</span>}
                          {n.deductionPercent ? <span className="text-amber-700">کسر بها: {n.deductionPercent}٪</span> : null}
                          {n.financialImpactAmount ? <span className="text-rose-700">{n.financialImpactAmount.toLocaleString('fa-IR')} ریال</span> : null}
                          {n.stoppageHours ? <span className="text-indigo-700">توقف: {n.stoppageHours} س</span> : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Inbound Material QC Queue (Synced with MRS Module) */}
          <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-stone-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-stone-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="font-black text-base text-stone-900 dark:text-white flex items-center gap-2">
                  <PackageCheck className="text-amber-600" size={20} />
                  صف کنترل کیفیت مصالح و تجهیزات ورودی کارگاه (متصل به ماژول کنترل مصالح MRS)
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 font-bold mt-1">
                  هرگونه تغییر وضعیت کیفی یا ثبت شیت آزمایش در این جدول مستقیماً در شناسنامه محموله‌های ورودی (MRS) همگام‌سازی می‌شود.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-200/80 dark:border-slate-800 text-stone-500 dark:text-slate-400 font-black">
                    <th className="p-4">سریال MRS / تاریخ ورود</th>
                    <th className="p-4">نام مصالح / تجهیز</th>
                    <th className="p-4">تامین‌کننده و شماره بچ/پارت</th>
                    <th className="p-4">مقدار وارده</th>
                    <th className="p-4">شماره شیت آزمایش</th>
                    <th className="p-4 text-center">وضعیت QC مصالح</th>
                    <th className="p-4 text-center">اقدامات سریع کنترل کیفیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                  {projectMrsList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-10 text-center text-stone-400 font-bold">
                        هیچ محموله مصالح ورودی (MRS) برای این پروژه ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    projectMrsList.flatMap((mrs) =>
                      mrs.items.map((item) => (
                        <tr key={`${mrs.id}-${item.id}`} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="p-4 font-black text-cyan-700 dark:text-cyan-400 dir-ltr text-right">
                            <div>{mrs.serialNumber}</div>
                            <div className="text-[10px] text-stone-400 font-bold">{mrs.entryDate}</div>
                          </td>
                          <td className="p-4">
                            <div className="font-black text-stone-900 dark:text-white">{item.materialName}</div>
                            <div className="text-[10px] text-stone-500">{item.materialType} {(mrs.targetWbsCode || item.wbsCode) ? `| WBS: ${mrs.targetWbsCode || item.wbsCode}` : ''}</div>
                          </td>
                          <td className="p-4 font-bold text-stone-600 dark:text-slate-300">
                            <div>{mrs.supplierName || item.supplier}</div>
                            {(item as any).batchNumber && <div className="text-[10px] text-stone-400">بچ/ذوب: {(item as any).batchNumber}</div>}
                          </td>
                          <td className="p-4 font-black text-stone-800 dark:text-slate-200">
                            {(item.quantity || 0).toLocaleString('fa-IR')} {item.unit}
                            <div className="text-[10px] text-emerald-600 font-bold">
                              {item.qcStatus === 'REJECTED' ? 'مردود / قرنطینه' : 'تحویل کارگاه'}
                            </div>
                          </td>
                          <td className="p-4 font-bold text-amber-600 dir-ltr text-right">
                            {item.testSheetNo || '---'}
                          </td>
                          <td className="p-4 text-center">
                            {(userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') ? (
                              <select
                                value={item.qcStatus || 'PENDING_LAB'}
                                onChange={(e) => handleUpdateMrsItemQcStatus(mrs.id, item.id, e.target.value as any, item.testSheetNo)}
                                className={`px-2.5 py-1 rounded-xl text-[11px] font-black border outline-none cursor-pointer ${
                                  item.qcStatus === 'APPROVED'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : item.qcStatus === 'REJECTED'
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : item.qcStatus === 'CONDITIONAL'
                                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                                    : 'bg-stone-100 text-stone-700 border-stone-300'
                                }`}
                              >
                                <option value="PENDING_LAB">در انتظار بازرسی QC</option>
                                <option value="APPROVED">تایید کیفی (آزادسازی مصرف)</option>
                                <option value="CONDITIONAL">تایید مشروط</option>
                                <option value="REJECTED">مردود (قرنطینه / مرجوع)</option>
                              </select>
                            ) : (
                              <span className={`px-2.5 py-1 rounded-xl text-[11px] font-black border ${
                                item.qcStatus === 'APPROVED'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : item.qcStatus === 'REJECTED'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : item.qcStatus === 'CONDITIONAL'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-stone-100 text-stone-600 border-stone-200'
                              }`}>
                                {item.qcStatus === 'APPROVED' ? 'تایید کیفی' : item.qcStatus === 'REJECTED' ? 'مردود' : item.qcStatus === 'CONDITIONAL' ? 'تایید مشروط' : 'در انتظار QC'}
                              </span>
                            )}
                          </td>
                          <td className="p-4 text-center">
                            <div className="flex items-center justify-center gap-1.5 flex-wrap">
                              <button
                                onClick={() =>
                                  openLabTestModal(null, {
                                    sampleLocation: `محموله ورودی ${item.materialName} (${mrs.serialNumber})`,
                                    linkedMrsSerial: mrs.serialNumber,
                                    linkedMrsItemId: item.id,
                                    linkedMrsItemName: item.materialName,
                                    batchOrLotNumber: (item as any).batchNumber || '',
                                    wbsCode: mrs.targetWbsCode || item.wbsCode || '',
                                    boqItemCode: (mrs as any).boqItemCode || '',
                                  })
                                }
                                className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[10px] font-black flex items-center gap-1 cursor-pointer"
                              >
                                <FlaskConical size={12} />
                                ثبت آزمایش
                              </button>
                              <button
                                onClick={() =>
                                  openNcrModal(null, {
                                    title: `عدم انطباق محموله ورودی: ${item.materialName} (${mrs.serialNumber})`,
                                    location: mrs.storageLocation || 'انبار / قرنطینه کارگاه',
                                    discipline: item.materialType || 'مصالح ورودی',
                                    linkedMrsSerial: mrs.serialNumber,
                                    wbsCode: mrs.targetWbsCode || item.wbsCode || '',
                                    boqItemCode: (mrs as any).boqItemCode || '',
                                    disposition: 'RETURN_TO_VENDOR',
                                    description: `محموله ${item.materialName} از تامین‌کننده ${mrs.supplierName || item.supplier} به مقدار ${item.quantity} ${item.unit} با مشخصات فنی مغایرت دارد.`,
                                  })
                                }
                                className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[10px] font-black flex items-center gap-1 cursor-pointer"
                              >
                                <AlertTriangle size={12} />
                                صدور NCR مصالح
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: ADD / EDIT INSPECTION (RFI) */}
      {isInspectionModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-stone-200 dark:border-slate-800 w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 md:p-8 space-y-6 animate-scaleIn text-right">
            <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-4">
              <h3 className="font-black text-lg text-stone-900 dark:text-white flex items-center gap-2">
                <ClipboardCheck className="text-amber-600" />
                {editingInspection ? 'ویرایش درخواست بازرسی کیفی (RFI)' : 'ثبت درخواست جدید بازرسی کیفی (RFI / ITP)'}
              </h3>
              <button
                onClick={() => {
                  setIsInspectionModalOpen(false);
                  setEditingInspection(null);
                }}
                className="p-2 text-stone-400 hover:text-stone-600 dark:hover:text-white rounded-full transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveInspection} className="space-y-4 text-xs font-bold">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">شماره RFI:</label>
                  <input
                    type="text"
                    name="rfiNumber"
                    defaultValue={editingInspection?.rfiNumber || QcService.generateNextRfiNumber(selectedProjectId, inspections)}
                    placeholder={`مثال: RFI-${QcService.getCurrentShamsiYear()}-001`}
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                    required
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">رده کاری / Discipline:</label>
                  <select
                    name="discipline"
                    defaultValue={editingInspection?.discipline || (uniqueDisciplines[0] || 'CONCRETE')}
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                    required
                  >
                    {uniqueDisciplines.map((disc) => (
                      <option key={disc} value={disc}>
                        {getDisciplineLabel(disc)}
                      </option>
                    ))}
                    {uniqueDisciplines.length === 0 && (
                      <option value="CONCRETE">بتن و سازه (بدون الگوی تعریف شده)</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">سطح توقف بازرسی (ITP Point):</label>
                  <select
                    name="itpPointType"
                    defaultValue={editingInspection?.itpPointType || 'HOLD'}
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                  >
                    <option value="HOLD">نقطه توقف اجباری (Hold Point - H)</option>
                    <option value="WITNESS">نقطه شاهد بازرسی (Witness Point - W)</option>
                    <option value="REVIEW">بررسی مدارک (Review - R)</option>
                    <option value="SURVEILLANCE">نظارت مستمر (Surveillance - S)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-stone-700 dark:text-slate-300 mb-1">عنوان فعالیت و موضوع بازرسی:</label>
                <input
                  type="text"
                  name="title"
                  defaultValue={editingInspection?.title || ''}
                  placeholder="مثال: بازرسی آرماتوربندی و قالب‌بندی ستون‌های محور B"
                  autoComplete="off"
                  data-lpignore="true"
                  className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                  required
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">موقعیت دقیق اجرایی:</label>
                  <input
                    type="text"
                    name="location"
                    defaultValue={editingInspection?.location || ''}
                    placeholder="مثال: محور A1 تا C4 - تراز -3.50"
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                    required
                  />
                </div>
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">شماره نقشه شاپ / IFC (متصل به DCC):</label>
                  <input
                    type="text"
                    name="drawingNumber"
                    list="qc-dcc-drawings"
                    defaultValue={editingInspection?.drawingNumber || ''}
                    placeholder="انتخاب از آرشیو DCC یا تایپ (مثال: STR-SHP-104)"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none dir-ltr text-right"
                  />
                  <datalist id="qc-dcc-drawings">
                    {projectDccDrawings.map((doc: any) => {
                      const code = doc.documentNumber || doc.documentCode || doc.docNumber || doc.code || '';
                      if (!code) return null;
                      return (
                        <option key={doc.id || code} value={code}>
                          {doc.title || code} {doc.revision ? `(${doc.revision})` : ''} {doc.isIfcApproved ? '[IFC]' : ''}
                        </option>
                      );
                    })}
                  </datalist>
                </div>
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">ویرایش نقشه (Rev):</label>
                  <input
                    type="text"
                    name="drawingRevision"
                    defaultValue={editingInspection?.drawingRevision || ''}
                    placeholder="مثال: 02"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none dir-ltr text-right"
                  />
                </div>
              </div>

              {/* Contractual & Cross-Module Integration Fields */}
              <div className="p-4 bg-stone-50 dark:bg-slate-800/50 rounded-2xl border border-stone-200/80 dark:border-slate-700 space-y-3">
                <div className="flex flex-col gap-1">
                  <div className="text-[11px] font-black text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                    <Link2 size={14} />
                    ارتباط با ساختار شکست، دفتر فنی و ضابطه پیمان ({contractTypeLabel})
                  </div>
                  <p className="text-[10px] font-bold text-stone-500 dark:text-slate-400 leading-relaxed">
                    {contractProfile.rfiGuidance}
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">{contractProfile.wbsAnchorLabel}</label>
                    <input
                      type="text"
                      name="wbsCode"
                      list="qc-wbs-options"
                      defaultValue={editingInspection?.wbsCode || ''}
                      placeholder={contractProfile.wbsAnchorPlaceholder}
                      className={`w-full p-2.5 bg-white dark:bg-slate-900 border rounded-xl text-stone-900 dark:text-white outline-none ${
                        normalizedContractType === 'CBS' || normalizedContractType === 'LUMP_SUM' || normalizedContractType === 'COST_PLUS'
                          ? 'border-amber-300 dark:border-amber-700'
                          : 'border-stone-200 dark:border-slate-700'
                      }`}
                    />
                    <datalist id="qc-wbs-options">
                      {projectWbsOptions.map((w) => (
                        <option key={w.code} value={w.code}>{w.title}</option>
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">
                      ردیف فهرست‌بها (BOQ Item):
                      {normalizedContractType === 'FEHREST_BAHA' && <span className="text-amber-600 mr-1">(شاخص اصلی)</span>}
                    </label>
                    <input
                      type="text"
                      name="boqItemCode"
                      list="qc-boq-options"
                      defaultValue={editingInspection?.boqItemCode || ''}
                      placeholder="مثال: 070102"
                      className={`w-full p-2.5 bg-white dark:bg-slate-900 border rounded-xl text-stone-900 dark:text-white outline-none ${
                        normalizedContractType === 'FEHREST_BAHA'
                          ? 'border-amber-300 dark:border-amber-700'
                          : 'border-stone-200 dark:border-slate-700'
                      }`}
                    />
                    <datalist id="qc-boq-options">
                      {projectBoqOptions.map((b) => (
                        <option key={b.code} value={b.code}>{b.description} ({b.unit})</option>
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">
                      {normalizedContractType === 'LUMP_SUM' ? 'شرط تحقق مایلستون (پیمان سرجمع):' : 'شرط / ضابطه تحویل مرحله:'}
                    </label>
                    <input
                      type="text"
                      name="milestoneCondition"
                      defaultValue={editingInspection?.milestoneCondition || ''}
                      placeholder="مثال: پیش‌نیاز آزادسازی مایلستون اسکلت"
                      className={`w-full p-2.5 bg-white dark:bg-slate-900 border rounded-xl text-stone-900 dark:text-white outline-none ${
                        normalizedContractType === 'LUMP_SUM'
                          ? 'border-amber-300 dark:border-amber-700'
                          : 'border-stone-200 dark:border-slate-700'
                      }`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">مقدار/حجم مورد بازرسی:</label>
                    <input
                      type="number"
                      step="any"
                      name="inspectedQuantity"
                      defaultValue={editingInspection?.inspectedQuantity || ''}
                      placeholder="مثال: 45"
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">واحد سنجش:</label>
                    <input
                      type="text"
                      name="inspectedUnit"
                      defaultValue={editingInspection?.inspectedUnit || ''}
                      placeholder="مترمکعب / تن / مترمربع"
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">درصد کسر بها در تایید مشروط (٪):</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      max="100"
                      name="deductionPercent"
                      defaultValue={editingInspection?.deductionPercent ?? ''}
                      placeholder="در صورت تایید مشروط (مثال: 5)"
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">مجوز کار مرتبط (Work Permit):</label>
                    <select
                      name="linkedPermitNumber"
                      defaultValue={editingInspection?.linkedPermitNumber || ''}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    >
                      <option value="">بدون ارتباط با مجوز کار</option>
                      {projectPermits.map((ptw) => (
                        <option key={ptw.id} value={ptw.number}>
                          {ptw.number} - {ptw.location}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">صورتجلسه کارکرد مرتبط (دفتر فنی):</label>
                    <select
                      name="linkedMinuteNumber"
                      defaultValue={editingInspection?.linkedMinuteNumber || ''}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    >
                      <option value="">بدون ارتباط با صورتجلسه</option>
                      {projectMinutesList.map((min: any) => {
                        const num = min.number || min.minuteNumber || min.id;
                        return (
                          <option key={min.id} value={num}>
                            {num} - {min.subject || min.title || min.date || ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">محموله مصالح (MRS):</label>
                    <select
                      name="linkedMrsSerial"
                      defaultValue={editingInspection?.linkedMrsSerial || ''}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    >
                      <option value="">بدون ارتباط با MRS</option>
                      {projectMrsList.map((m) => (
                        <option key={m.id} value={m.serialNumber}>
                          {m.serialNumber} - {m.supplierName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">نام بازرس / ناظر مقیم:</label>
                  <input
                    type="text"
                    name="inspector"
                    defaultValue={editingInspection?.inspector || ''}
                    placeholder="مثال: مهندس رضایی (ناظر مقیم سازه)"
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">نام شرکت پیمانکار:</label>
                  <input
                    type="text"
                    name="contractor"
                    defaultValue={editingInspection?.contractor || currentProject?.contractorName || ''}
                    placeholder="مثال: شرکت پارس سازه (پیمانکار عمومی)"
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">تاریخ درخواست:</label>
                  <ShamsiDatePicker
                    value={rfiRequestDate}
                    onChange={setRfiRequestDate}
                    placeholder={QcService.getTodayShamsiDate()}
                    inputClassName="!p-3 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-xl !font-bold !text-stone-900 dark:!text-white !text-center"
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">تاریخ بازرسی:</label>
                  <ShamsiDatePicker
                    value={rfiInspectionDate}
                    onChange={setRfiInspectionDate}
                    placeholder={QcService.getTodayShamsiDate()}
                    inputClassName="!p-3 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-xl !font-bold !text-stone-900 dark:!text-white !text-center"
                  />
                </div>
              </div>

              <div>
                <label className="block text-stone-700 dark:text-slate-300 mb-1">توضیحات:</label>
                <textarea
                  name="description"
                  rows={2}
                  defaultValue={editingInspection?.description || ''}
                  placeholder="مثال: توضیحات، الزامات، نکات ایمنی و دستورکار ناظر جهت کنترل..."
                  autoComplete="off"
                  data-lpignore="true"
                  className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              <div className="pt-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsInspectionModalOpen(false)}
                  className="px-5 py-2.5 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 rounded-xl font-bold hover:bg-stone-200 transition-colors"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-amber-500 hover:bg-amber-600 text-stone-950 font-black rounded-xl shadow-md transition-all"
                >
                  ذخیره RFI
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: CHECKLIST EVALUATION MODAL */}
      {isChecklistEvalModalOpen && activeInspectionForEval && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-stone-200 dark:border-slate-800 w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 md:p-8 space-y-6 animate-scaleIn text-right">
            <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-4">
              <div>
                <span className="text-xs font-black text-amber-600 dir-ltr block">
                  {activeInspectionForEval.rfiNumber}
                </span>
                <h3 className="font-black text-base text-stone-900 dark:text-white mt-0.5">
                  ارزیابی چک‌لیست: {activeInspectionForEval.title}
                </h3>
              </div>
              <button
                onClick={() => setIsChecklistEvalModalOpen(false)}
                className="p-2 text-stone-400 hover:text-stone-600 rounded-full"
              >
                <X size={20} />
              </button>
            </div>

            {(() => {
              const canEvaluateChecklist =
                (userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') &&
                !isReassignSender(activeInspectionForEval) &&
                !activeInspectionForEval.isFinalFrozen;

              return (
                <div className="space-y-4">
                  {!canEvaluateChecklist && (
                    <div className="p-3 bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 rounded-xl text-xs font-bold">
                      حالت مشاهده (Read-Only): ارزیابی و تغییر وضعیت بندهای چک‌لیست در اختیار دستگاه نظارت (مشاور) و کارفرما می‌باشد.
                    </div>
                  )}

                  <div className="p-3.5 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-black text-amber-900 dark:text-amber-300">
                      وضعیت کلی بازرسی RFI:
                    </span>
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300">کسر بهای مشروط (٪):</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          disabled={!canEvaluateChecklist}
                          value={activeInspectionForEval.deductionPercent ?? ''}
                          onChange={(e) =>
                            handleUpdateInspectorComments(
                              activeInspectionForEval.id,
                              activeInspectionForEval.inspectorComments || '',
                              e.target.value ? Number(e.target.value) : undefined
                            )
                          }
                          placeholder="0"
                          className="w-16 px-2 py-1 bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 rounded-lg text-xs font-black text-center"
                        />
                      </div>
                      <select
                        disabled={!canEvaluateChecklist}
                        value={
                          activeInspectionForEval.status === 'PASSED'
                            ? 'APPROVED'
                            : activeInspectionForEval.status === 'FAILED'
                            ? 'REJECTED'
                            : activeInspectionForEval.status || 'PENDING'
                        }
                        onChange={(e) => handleUpdateInspectionStatus(activeInspectionForEval.id, e.target.value as QCInspectionStatus)}
                        className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 rounded-xl text-xs font-black text-stone-900 dark:text-white outline-none cursor-pointer shadow-2xs"
                      >
                        <option value="APPROVED">تایید شده</option>
                        <option value="CONDITIONAL">تایید مشروط</option>
                        <option value="REJECTED">عدم تایید / رد</option>
                        <option value="PENDING">در انتظار بازرسی</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {activeInspectionForEval.checklists.map((item, idx) => (
                      <div
                        key={item.id}
                        className="p-4 bg-stone-50 dark:bg-slate-800/60 rounded-2xl border border-stone-200/60 dark:border-slate-700 space-y-2.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <span className="w-6 h-6 bg-amber-500/10 text-amber-600 font-black rounded-lg flex items-center justify-center text-xs shrink-0 mt-0.5">
                              {idx + 1}
                            </span>
                            <span className="text-xs font-black text-stone-900 dark:text-white leading-relaxed">
                              {item.title}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                            <button
                              type="button"
                              disabled={!canEvaluateChecklist}
                              onClick={() =>
                                toggleChecklistItem(
                                  activeInspectionForEval.id,
                                  item.id,
                                  item.status === 'PASSED' || item.status === 'APPROVED' ? 'PENDING' : 'PASSED'
                                )
                              }
                              className={`px-3 py-1.5 rounded-xl text-[11px] font-black transition-all flex items-center gap-1 border cursor-pointer ${
                                item.status === 'PASSED' || item.status === 'APPROVED'
                                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                  : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-slate-700 hover:bg-emerald-50'
                              }`}
                            >
                              <CheckCircle2 size={13} />
                              تایید
                            </button>
                            <button
                              type="button"
                              disabled={!canEvaluateChecklist}
                              onClick={() =>
                                toggleChecklistItem(
                                  activeInspectionForEval.id,
                                  item.id,
                                  item.status === 'CONDITIONAL' ? 'PENDING' : 'CONDITIONAL'
                                )
                              }
                              className={`px-3 py-1.5 rounded-xl text-[11px] font-black transition-all flex items-center gap-1 border cursor-pointer ${
                                item.status === 'CONDITIONAL'
                                  ? 'bg-amber-500 text-stone-950 border-amber-500 shadow-sm'
                                  : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-slate-700 hover:bg-amber-50'
                              }`}
                            >
                              مشروط
                            </button>
                            <button
                              type="button"
                              disabled={!canEvaluateChecklist}
                              onClick={() =>
                                toggleChecklistItem(
                                  activeInspectionForEval.id,
                                  item.id,
                                  item.status === 'FAILED' || item.status === 'REJECTED' ? 'PENDING' : 'FAILED'
                                )
                              }
                              className={`px-3 py-1.5 rounded-xl text-[11px] font-black transition-all flex items-center gap-1 border cursor-pointer ${
                                item.status === 'FAILED' || item.status === 'REJECTED'
                                  ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                  : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-slate-700 hover:bg-rose-50'
                              }`}
                            >
                              <XCircle size={13} />
                              مردود
                            </button>
                            <button
                              type="button"
                              disabled={!canEvaluateChecklist}
                              onClick={() =>
                                toggleChecklistItem(
                                  activeInspectionForEval.id,
                                  item.id,
                                  item.status === 'NOT_APPLICABLE' ? 'PENDING' : 'NOT_APPLICABLE'
                                )
                              }
                              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black transition-all border cursor-pointer ${
                                item.status === 'NOT_APPLICABLE'
                                  ? 'bg-stone-600 text-white border-stone-600 shadow-sm'
                                  : 'bg-white dark:bg-slate-800 text-stone-500 border-stone-200 dark:border-slate-700'
                              }`}
                            >
                              N/A
                            </button>
                          </div>
                        </div>

                        <input
                          type="text"
                          disabled={!canEvaluateChecklist}
                          value={item.remarks || ''}
                          onChange={(e) =>
                            handleUpdateChecklistItemRemark(activeInspectionForEval.id, item.id, e.target.value)
                          }
                          placeholder="ملاحظات فنی بازرس برای این بند (مثال: کاور بتن در ضلع شمالی نیاز به اسپیسر تکمیلی دارد)..."
                          className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-[11px] font-bold text-stone-800 dark:text-slate-200 outline-none"
                        />
                      </div>
                    ))}
                  </div>

                  <div>
                    <label className="block text-xs font-black text-stone-700 dark:text-slate-300 mb-1.5">
                      نظرات و دستورکار نهایی دستگاه نظارت / مشاور (Inspector Comments):
                    </label>
                    <textarea
                      rows={2}
                      disabled={!canEvaluateChecklist}
                      value={activeInspectionForEval.inspectorComments || ''}
                      onChange={(e) =>
                        handleUpdateInspectorComments(
                          activeInspectionForEval.id,
                          e.target.value,
                          activeInspectionForEval.deductionPercent
                        )
                      }
                      placeholder="نتیجه نهایی بازرسی و شروط اجازه بتن‌ریزی یا ادامه کار را وارد نمایید..."
                      className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                </div>
              );
            })()}

            <div className="pt-4 border-t border-stone-100 dark:border-slate-800 flex items-center justify-between">
              {(activeInspectionForEval.status === 'REJECTED' ||
                activeInspectionForEval.status === 'CONDITIONAL' ||
                activeInspectionForEval.checklists.some((c) => c.status === 'FAILED')) &&
              (userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsChecklistEvalModalOpen(false);
                    handleCreateNcrFromRfi(activeInspectionForEval);
                  }}
                  className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <AlertTriangle size={15} />
                  صدور خودکار NCR برای بندهای مردود
                </button>
              ) : (
                <div />
              )}
              <button
                onClick={() => setIsChecklistEvalModalOpen(false)}
                className="px-6 py-2.5 bg-amber-500 text-stone-950 font-black rounded-xl text-xs cursor-pointer"
              >
                تایید و بستن
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: NCR FORM MODAL */}
      {isNcrModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-stone-200 dark:border-slate-800 w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 md:p-8 space-y-6 animate-scaleIn text-right">
            <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-4">
              <h3 className="font-black text-lg text-stone-900 dark:text-white flex items-center gap-2">
                <AlertTriangle className="text-rose-600" />
                {editingNcr ? 'ویرایش و تغییر وضعیت عدم انطباق (NCR)' : 'صدور گزارش جدید عدم انطباق (NCR)'}
              </h3>
              <button onClick={() => setIsNcrModalOpen(false)} className="p-2 text-stone-400">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveNcr} className="space-y-4 text-xs font-bold">
              {isNcrRestricted && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300 border border-amber-200/40 rounded-xl font-bold text-xs">
                  توجه: این گزارش عدم انطباق (NCR) توسط سازمان دیگری صادر شده است. شما تنها مجاز به تکمیل/ویرایش بخش «اقدام اصلاحی پیشنهادی» مربوط به سازمان خود هستید{userOrgType === 'CONSULTANT' ? ' (و امکان تغییر وضعیت گزارش را دارید)' : ''}.
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">شماره NCR:</label>
                  <input
                    type="text"
                    name="ncrNumber"
                    defaultValue={editingNcr?.ncrNumber || prefilledNcrDraft?.ncrNumber || QcService.generateNextNcrNumber(selectedProjectId, ncrs)}
                    disabled={isContractorRestricted}
                    autoComplete="off"
                    data-lpignore="true"
                    className={`w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none ${
                      isContractorRestricted ? 'opacity-70 cursor-not-allowed bg-stone-100/50 dark:bg-slate-800/50' : ''
                    }`}
                    required
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">شدت عدم انطباق (Severity):</label>
                  <select
                    name="severity"
                    defaultValue={editingNcr?.severity || prefilledNcrDraft?.severity || 'HIGH'}
                    disabled={isContractorRestricted}
                    className={`w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none ${
                      isContractorRestricted ? 'opacity-70 cursor-not-allowed bg-stone-100/50 dark:bg-slate-800/50' : ''
                    }`}
                  >
                    <option value="CRITICAL">بحرانی (توقف کار)</option>
                    <option value="HIGH">شدید</option>
                    <option value="MEDIUM">متوسط</option>
                    <option value="LOW">جزیی</option>
                  </select>
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">تعیین تکلیف فنی (Disposition):</label>
                  <select
                    name="disposition"
                    defaultValue={QcService.normalizeNcrDisposition(editingNcr?.disposition || prefilledNcrDraft?.disposition || 'REPAIR')}
                    disabled={isContractorRestricted}
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  >
                    <option value="REPAIR">تعمیر و اصلاح مهندسی (Repair)</option>
                    <option value="REWORK">تخریب و اجرای مجدد (Rework)</option>
                    <option value="USE_AS_IS_DEDUCTION">پذیرش مشروط با کسر بها در صورت‌وضعیت</option>
                    <option value="RETURN_TO_VENDOR">مردود و خروج محموله از کارگاه (Reject)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-stone-700 dark:text-slate-300 mb-1">عنوان و موضوع عدم انطباق:</label>
                <input
                  type="text"
                  name="title"
                  defaultValue={editingNcr?.title || prefilledNcrDraft?.title || ''}
                  disabled={isContractorRestricted}
                  placeholder="مثال: کرمو شدن بتن در پایه دیوار برشی محور D"
                  autoComplete="off"
                  data-lpignore="true"
                  className={`w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none ${
                    isContractorRestricted ? 'opacity-70 cursor-not-allowed bg-stone-100/50 dark:bg-slate-800/50' : ''
                  }`}
                  required
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">موقعیت دقیق عیب:</label>
                  <input
                    type="text"
                    name="location"
                    defaultValue={editingNcr?.location || prefilledNcrDraft?.location || ''}
                    disabled={isContractorRestricted}
                    placeholder="مثال: سقف اول محور 4"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">رده کاری:</label>
                  <input
                    type="text"
                    name="discipline"
                    defaultValue={editingNcr?.discipline || prefilledNcrDraft?.discipline || ''}
                    disabled={isContractorRestricted}
                    placeholder="مثال: بتن و سازه"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">صادرکننده گزارش:</label>
                  <input
                    type="text"
                    name="issuedBy"
                    defaultValue={editingNcr?.issuedBy || prefilledNcrDraft?.issuedBy || currentUser?.fullName || 'مهندس مشاور (نظارت مقیم)'}
                    disabled={isContractorRestricted}
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">طرف مسئول پیگیری:</label>
                  <input
                    type="text"
                    name="responsibleParty"
                    defaultValue={editingNcr?.responsibleParty || prefilledNcrDraft?.responsibleParty || currentProject?.contractorName || 'پیمانکار اصلی'}
                    disabled={isContractorRestricted}
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              {/* Traceability & Contractual Financial Impact */}
              <div className="p-4 bg-rose-50/40 dark:bg-rose-950/20 rounded-2xl border border-rose-200/60 dark:border-rose-900/50 space-y-3">
                <div className="space-y-1">
                  <div className="text-[11px] font-black text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                    <Scale size={14} />
                    ردیابی منشأ و اثرات مالی/قراردادی NCR ({contractTypeLabel})
                  </div>
                  <p className="text-[10px] font-bold text-rose-700/80 dark:text-rose-300/80 leading-relaxed">
                    {contractProfile.ncrGuidance}
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">کد RFI منشأ:</label>
                    <input
                      type="text"
                      name="sourceRfiNumber"
                      defaultValue={editingNcr?.sourceRfiNumber || prefilledNcrDraft?.sourceRfiNumber || ''}
                      placeholder={`مثال: RFI-${QcService.getCurrentShamsiYear()}-001`}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">شماره شیت آزمایش منشأ:</label>
                    <input
                      type="text"
                      name="sourceLabTestNumber"
                      defaultValue={editingNcr?.sourceLabTestNumber || prefilledNcrDraft?.sourceLabTestNumber || ''}
                      placeholder={`مثال: LAB-C-${QcService.getCurrentShamsiYear()}-001`}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">سریال محموله مصالح (MRS):</label>
                    <input
                      type="text"
                      name="linkedMrsSerial"
                      defaultValue={editingNcr?.linkedMrsSerial || prefilledNcrDraft?.linkedMrsSerial || ''}
                      placeholder={`مثال: MRS-${QcService.getCurrentShamsiYear()}-001`}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">{contractProfile.wbsAnchorLabel}</label>
                    <input
                      type="text"
                      name="wbsCode"
                      list="qc-ncr-wbs-options"
                      defaultValue={editingNcr?.wbsCode || prefilledNcrDraft?.wbsCode || ''}
                      placeholder={contractProfile.wbsAnchorPlaceholder}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                    <datalist id="qc-ncr-wbs-options">
                      {projectWbsOptions.map((w) => (
                        <option key={w.code} value={w.code}>{w.title}</option>
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">ردیف فهرست‌بها (BOQ):</label>
                    <input
                      type="text"
                      name="boqItemCode"
                      list="qc-ncr-boq-options"
                      defaultValue={editingNcr?.boqItemCode || prefilledNcrDraft?.boqItemCode || ''}
                      placeholder="مثال: 070102"
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                    <datalist id="qc-ncr-boq-options">
                      {projectBoqOptions.map((b) => (
                        <option key={b.code} value={b.code}>{b.description} ({b.unit})</option>
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">
                      {normalizedContractType === 'COST_PLUS' ? 'برآورد هزینه دوباره‌کاری (ریال):' : 'برآورد خسارت / کسر بها (ریال):'}
                    </label>
                    <input
                      type="number"
                      name="financialImpactAmount"
                      defaultValue={editingNcr?.financialImpactAmount ?? ''}
                      placeholder="مثال: 150000000"
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">درصد کسر بهای ردیف (٪):</label>
                    <input
                      type="number"
                      step="any"
                      name="deductionPercent"
                      defaultValue={editingNcr?.deductionPercent ?? ''}
                      placeholder="مثال: 10"
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">مدت توقف کار (ساعت):</label>
                    <input
                      type="number"
                      name="stoppageHours"
                      defaultValue={editingNcr?.stoppageHours ?? ''}
                      placeholder="مثال: 24"
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                  <div className="space-y-1.5 pt-2">
                    <label className="flex items-center gap-2 cursor-pointer text-[11px]">
                      <input
                        type="checkbox"
                        name="blocksMilestonePayment"
                        defaultChecked={
                          editingNcr?.blocksMilestonePayment ??
                          prefilledNcrDraft?.blocksMilestonePayment ??
                          contractProfile.defaultBlocksPaymentOnNcr
                        }
                        className="rounded text-rose-600"
                      />
                      <span>
                        {normalizedContractType === 'LUMP_SUM'
                          ? 'مسدودسازی پرداخت مایلستون (الزامی در سرجمع)'
                          : 'مسدودسازی پذیرش صورت‌وضعیت تا رفع نقص'}
                      </span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-[11px]">
                      <input
                        type="checkbox"
                        name="isReimbursableInCostPlus"
                        defaultChecked={editingNcr?.isReimbursableInCostPlus ?? prefilledNcrDraft?.isReimbursableInCostPlus ?? false}
                        className="rounded text-amber-600"
                      />
                      <span>
                        {normalizedContractType === 'COST_PLUS'
                          ? 'قابل استرداد (ناشی از دستور تغییر کارفرما؛ در غیر این‌صورت به عهده پیمانکار)'
                          : 'قابل استرداد در مدیریت پیمان'}
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">تاریخ صدور:</label>
                  <ShamsiDatePicker
                    value={ncrIssueDate}
                    onChange={setNcrIssueDate}
                    disabled={isContractorRestricted}
                    inputClassName={`!p-3 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 !rounded-xl !font-bold !text-center !text-stone-900 dark:!text-white ${
                      isContractorRestricted ? 'opacity-70 cursor-not-allowed bg-stone-100/50 dark:bg-slate-800/50' : ''
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">
                    مهلت رفع نقص:
                    {userOrgType === 'CONTRACTOR' && currentUser?.role !== 'SYSTEM_ADMIN' && (
                      <span className="text-[10px] text-stone-400 mr-1">(تعیین توسط مشاور/کارفرما)</span>
                    )}
                  </label>
                  <ShamsiDatePicker
                    value={ncrDeadlineDate}
                    onChange={setNcrDeadlineDate}
                    disabled={isDeadlineDisabled}
                    placeholder={userOrgType === 'CONTRACTOR' ? 'تعیین شده توسط مشاور/کارفرما' : `${QcService.getCurrentShamsiYear()}/--/--`}
                    inputClassName={`!p-3 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 !rounded-xl !font-bold !text-center !text-stone-900 dark:!text-white ${
                      isDeadlineDisabled ? 'opacity-70 cursor-not-allowed bg-stone-100/50 dark:bg-slate-800/50' : ''
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">
                    وضعیت گزارش:
                    {isStatusDisabled && (
                      <span className="text-[10px] text-stone-400 mr-1">(غیر قابل تغییر)</span>
                    )}
                  </label>
                  <select
                    name="status"
                    defaultValue={editingNcr?.status || 'OPEN'}
                    disabled={isStatusDisabled}
                    className={`w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none ${
                      isStatusDisabled ? 'opacity-70 cursor-not-allowed bg-stone-100/50 dark:bg-slate-800/50' : ''
                    }`}
                  >
                    <option value="OPEN">صادر شده (مفتوح)</option>
                    <option value="CORRECTIVE_ACTION">در حال اقدام اصلاحی</option>
                    <option value="VERIFICATION">در حال ارزیابی مجدد</option>
                    {((userOrgType === 'CONSULTANT' || userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') || editingNcr?.status === 'CLOSED') && (
                      <option value="CLOSED">بسته شده (مختوم)</option>
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">شرح عدم انطباق و عیب مشاهده شده:</label>
                  <textarea
                    name="description"
                    rows={2}
                    defaultValue={editingNcr?.description || prefilledNcrDraft?.description || ''}
                    disabled={isContractorRestricted}
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">تحلیل علت ریشه‌ای بروز عیب (Root Cause Analysis):</label>
                  <textarea
                    name="rootCause"
                    rows={2}
                    defaultValue={editingNcr?.rootCause || prefilledNcrDraft?.rootCause || ''}
                    placeholder="مثال: عدم ویبره مناسب بتن در ناحیه تراکم میلگردها / استفاده از اسپیسر نامناسب..."
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              <div className="space-y-4 pt-3 border-t border-stone-100 dark:border-slate-800">
                <h4 className="font-black text-stone-800 dark:text-stone-200">اقدامات اصلاحی و پیشگیرانه پیشنهادی:</h4>
                
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">
                    اقدام اصلاحی پیشنهادی پیمانکار:
                    {!(userOrgType === 'CONTRACTOR' || currentUser?.role === 'SYSTEM_ADMIN') && (
                      <span className="text-[10px] text-stone-400 mr-2">(غیر قابل ویرایش توسط سازمان شما)</span>
                    )}
                  </label>
                  <textarea
                    name="correctiveActionContractor"
                    rows={2}
                    defaultValue={editingNcr?.correctiveActionContractor || ''}
                    disabled={!(userOrgType === 'CONTRACTOR' || currentUser?.role === 'SYSTEM_ADMIN')}
                    placeholder={(userOrgType === 'CONTRACTOR' || currentUser?.role === 'SYSTEM_ADMIN') ? "اقدام اصلاحی پیشنهادی از سوی پیمانکار را بنویسید..." : "موردی ثبت نشده است"}
                    className={`w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none ${
                      !(userOrgType === 'CONTRACTOR' || currentUser?.role === 'SYSTEM_ADMIN') ? 'opacity-70 cursor-not-allowed bg-stone-100/50 dark:bg-slate-800/50' : ''
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">
                    اقدام اصلاحی پیشنهادی مشاور:
                    {!(userOrgType === 'CONSULTANT' || currentUser?.role === 'SYSTEM_ADMIN') && (
                      <span className="text-[10px] text-stone-400 mr-2">(غیر قابل ویرایش توسط سازمان شما)</span>
                    )}
                  </label>
                  <textarea
                    name="correctiveActionConsultant"
                    rows={2}
                    defaultValue={editingNcr?.correctiveActionConsultant || ''}
                    disabled={!(userOrgType === 'CONSULTANT' || currentUser?.role === 'SYSTEM_ADMIN')}
                    placeholder={(userOrgType === 'CONSULTANT' || currentUser?.role === 'SYSTEM_ADMIN') ? "اقدام اصلاحی پیشنهادی از سوی مشاور را بنویسید..." : "موردی ثبت نشده است"}
                    className={`w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none ${
                      !(userOrgType === 'CONSULTANT' || currentUser?.role === 'SYSTEM_ADMIN') ? 'opacity-70 cursor-not-allowed bg-stone-100/50 dark:bg-slate-800/50' : ''
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">
                    اقدام اصلاحی پیشنهادی کارفرما:
                    {!(userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') && (
                      <span className="text-[10px] text-stone-400 mr-2">{"(غیر قابل ویرایش توسط سازمان شما)"}</span>
                    )}
                  </label>
                  <textarea
                    name="correctiveActionEmployer"
                    rows={2}
                    defaultValue={editingNcr?.correctiveActionEmployer || ''}
                    disabled={!(userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN')}
                    placeholder={(userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') ? "اقدام اصلاحی پیشنهادی از سوی کارفرما را بنویسید..." : "موردی ثبت نشده است"}
                    className={`w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none ${
                      !(userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') ? 'opacity-70 cursor-not-allowed bg-stone-100/50 dark:bg-slate-800/50' : ''
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">
                    اقدام پیشگیرانه جهت جلوگیری از تکرار عیب (CAPA / Preventive Action):
                  </label>
                  <textarea
                    name="preventiveAction"
                    rows={2}
                    defaultValue={editingNcr?.preventiveAction || prefilledNcrDraft?.preventiveAction || ''}
                    placeholder="مثال: آموزش مجدد اکیپ بتن‌ریزی، الزام به حضور ویبراتور رزرو و بازنگری چک‌لیست پیش از بتن‌ریزی..."
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              <div className="pt-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsNcrModalOpen(false)}
                  className="px-5 py-2.5 bg-stone-100 dark:bg-slate-800 rounded-xl font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-rose-600 text-white font-black rounded-xl shadow-md"
                >
                  ثبت NCR
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: LAB TEST MODAL */}
      {isLabTestModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-stone-200 dark:border-slate-800 w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 md:p-8 space-y-6 animate-scaleIn text-right">
            <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-4">
              <h3 className="font-black text-lg text-stone-900 dark:text-white flex items-center gap-2">
                <FlaskConical className="text-amber-600" />
                {editingLabTest ? 'ویرایش شیت آزمایشگاهی' : 'ثبت شیت آزمایشگاهی جدید و همگام‌سازی با MRS'}
              </h3>
              <button onClick={() => setIsLabTestModalOpen(false)} className="p-2 text-stone-400">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveLabTest} className="space-y-4 text-xs font-bold">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">شماره شیت آزمایش:</label>
                  <input
                    type="text"
                    name="testNumber"
                    defaultValue={editingLabTest?.testNumber || prefilledLabDraft?.testNumber || QcService.generateNextLabTestNumber(selectedProjectId, labTests, editingLabTest?.testType || prefilledLabDraft?.testType)}
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">نوع آزمایش استاندارد:</label>
                  <input
                    type="text"
                    name="testType"
                    list="standard-lab-test-types"
                    defaultValue={editingLabTest?.testType ? getLabTestTypeLabel(editingLabTest.testType) : (prefilledLabDraft?.testType || '')}
                    placeholder="انتخاب یا تایپ نوع آزمایش (مقاومت فشاری بتن، کشش میلگرد...)"
                    autoComplete="off"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                    required
                  />
                  <datalist id="standard-lab-test-types">
                    {STANDARD_LAB_TEST_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.label} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">محل و پارت نمونه‌گیری:</label>
                  <input
                    type="text"
                    name="sampleLocation"
                    defaultValue={editingLabTest?.sampleLocation || prefilledLabDraft?.sampleLocation || ''}
                    placeholder="مثال: بتن‌ریزی فونداسیون - پارت دوم"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">سن نمونه (روز):</label>
                  <input
                    type="number"
                    name="specimenAgeDays"
                    defaultValue={editingLabTest?.specimenAgeDays ?? ''}
                    placeholder="مثال: 7 یا 28"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">اسلامپ / دمای نمونه:</label>
                  <input
                    type="text"
                    name="slumpOrTemp"
                    defaultValue={editingLabTest?.slumpOrTemp || ''}
                    placeholder="مثال: اسلامپ 9cm - دما 22°C"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              {/* Cross-Module Links (MRS, Targeted MRS Item, RFI, WBS/BOQ, Batch, Cost) */}
              <div className="p-4 bg-amber-50/50 dark:bg-amber-950/20 rounded-2xl border border-amber-200/60 dark:border-amber-800/50 space-y-3">
                <p className="text-[10px] font-bold text-amber-900/80 dark:text-amber-300/80 leading-relaxed">
                  {contractProfile.labGuidance}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">سریال محموله مصالح (MRS):</label>
                    <select
                      name="linkedMrsSerial"
                      value={labSelectedMrsSerial}
                      onChange={(e) => {
                        const serial = e.target.value;
                        setLabSelectedMrsSerial(serial);
                        const chosenMrs = projectMrsList.find((m) => m.serialNumber === serial);
                        if (chosenMrs && chosenMrs.items && chosenMrs.items.length === 1) {
                          setLabSelectedMrsItemId(chosenMrs.items[0].id);
                        } else {
                          setLabSelectedMrsItemId('');
                        }
                      }}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    >
                      <option value="">بدون ارتباط با MRS</option>
                      {projectMrsList.map((m) => (
                        <option key={m.id} value={m.serialNumber}>
                          {m.serialNumber} - {m.supplierName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">کد RFI مرتبط:</label>
                    <select
                      name="linkedRfiNumber"
                      defaultValue={editingLabTest?.linkedRfiNumber || prefilledLabDraft?.linkedRfiNumber || ''}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    >
                      <option value="">بدون ارتباط با RFI</option>
                      {projectInspections.map((rfi) => (
                        <option key={rfi.id} value={rfi.rfiNumber}>
                          {rfi.rfiNumber} - {rfi.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">شماره بچ / ذوب (Batch No):</label>
                    <input
                      type="text"
                      name="batchOrLotNumber"
                      defaultValue={editingLabTest?.batchOrLotNumber || prefilledLabDraft?.batchOrLotNumber || ''}
                      placeholder={`مثال: B-${QcService.getCurrentShamsiYear()}-88`}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">
                      هزینه آزمایشگاه (ریال):
                      {normalizedContractType === 'COST_PLUS' && <span className="text-amber-700 mr-1">(هزینه مستقیم)</span>}
                    </label>
                    <input
                      type="number"
                      name="labCostAmount"
                      defaultValue={editingLabTest?.labCostAmount ?? ''}
                      placeholder="جهت پیمان مدیریت پیمان"
                      className={`w-full p-2.5 bg-white dark:bg-slate-900 border rounded-xl text-stone-900 dark:text-white outline-none ${
                        normalizedContractType === 'COST_PLUS' ? 'border-amber-400 dark:border-amber-700' : 'border-stone-200 dark:border-slate-700'
                      }`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">{contractProfile.wbsAnchorLabel}</label>
                    <input
                      type="text"
                      name="wbsCode"
                      list="qc-lab-wbs-options"
                      defaultValue={editingLabTest?.wbsCode || prefilledLabDraft?.wbsCode || ''}
                      placeholder={contractProfile.wbsAnchorPlaceholder}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                    <datalist id="qc-lab-wbs-options">
                      {projectWbsOptions.map((w) => (
                        <option key={w.code} value={w.code}>{w.title}</option>
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-stone-600 dark:text-slate-400 mb-1">ردیف فهرست‌بها مرتبط (BOQ):</label>
                    <input
                      type="text"
                      name="boqItemCode"
                      list="qc-lab-boq-options"
                      defaultValue={editingLabTest?.boqItemCode || prefilledLabDraft?.boqItemCode || ''}
                      placeholder="مثال: 070102"
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-stone-900 dark:text-white outline-none"
                    />
                    <datalist id="qc-lab-boq-options">
                      {projectBoqOptions.map((b) => (
                        <option key={b.code} value={b.code}>{b.description} ({b.unit})</option>
                      ))}
                    </datalist>
                  </div>
                </div>

                {labSelectedMrsSerial && (() => {
                  const selectedMrsObj = projectMrsList.find((m) => m.serialNumber === labSelectedMrsSerial);
                  const mrsItems = selectedMrsObj?.items || [];
                  return (
                    <div className="pt-2 border-t border-amber-200/60 dark:border-amber-800/40">
                      <label className="block text-amber-900 dark:text-amber-300 mb-1 font-black">
                        قلم مصالح هدف در محموله {labSelectedMrsSerial} (جلوگیری از بازنویسی سایر اقلام محموله):
                      </label>
                      <select
                        name="linkedMrsItemId"
                        value={labSelectedMrsItemId}
                        onChange={(e) => setLabSelectedMrsItemId(e.target.value)}
                        className="w-full p-2.5 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-xl text-stone-900 dark:text-white outline-none font-bold"
                      >
                        <option value="">-- انتخاب قلم مصالح مورد آزمایش --</option>
                        {mrsItems.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.materialName} ({it.quantity} {it.unit})
                          </option>
                        ))}
                        {mrsItems.length > 1 && (
                          <option value="__ALL__">اعمال نتیجه آزمایش بر تمامی اقلام این محموله ({mrsItems.length} قلم)</option>
                        )}
                      </select>
                    </div>
                  );
                })()}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">تاریخ نمونه‌برداری:</label>
                  <ShamsiDatePicker
                    value={labSamplingDate}
                    onChange={setLabSamplingDate}
                    placeholder={QcService.getTodayShamsiDate()}
                    required
                    inputClassName="!p-3 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-xl !font-bold !text-stone-900 dark:!text-white outline-none !text-center"
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">تاریخ انجام آزمایش / پاسخ:</label>
                  <ShamsiDatePicker
                    value={labTestDate}
                    onChange={setLabTestDate}
                    placeholder={QcService.getTodayShamsiDate()}
                    required
                    inputClassName="!p-3 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-xl !font-bold !text-stone-900 dark:!text-white outline-none !text-center"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">مشخصه طراحی (معیار پذیرش):</label>
                  <input
                    type="text"
                    name="designSpecification"
                    defaultValue={editingLabTest?.designSpecification || ''}
                    placeholder="مثال: رده C30 (مقاومت ۲۸ روزه ۳۰ MPa)"
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">نتیجه بدست آمده:</label>
                  <input
                    type="text"
                    name="resultValue"
                    defaultValue={editingLabTest?.resultValue || ''}
                    placeholder="مثال: ۳۴.۸ مگاپاسکال"
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">نام آزمایشگاه مرجع:</label>
                  <input
                    type="text"
                    name="labName"
                    defaultValue={editingLabTest?.labName || 'آزمایشگاه مکانیک خاک و بتن کارگاه'}
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">تاییدکننده / مسئول آزمایشگاه:</label>
                  <input
                    type="text"
                    name="approvedBy"
                    defaultValue={editingLabTest?.approvedBy || ''}
                    placeholder="مثال: مهندس کریمی (مدیر فنی آزمایشگاه)"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>

                {(userOrgType !== 'CONTRACTOR' || currentUser?.role === 'SYSTEM_ADMIN') && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 col-span-2">
                    {/* Consultant Compliance Selection */}
                    {(userOrgType === 'CONSULTANT' || currentUser?.role === 'SYSTEM_ADMIN') && (
                      <div className={currentUser?.role === 'SYSTEM_ADMIN' ? "" : "col-span-2"}>
                        <label className="block text-stone-700 dark:text-slate-300 mb-1 font-bold">
                          نظر دستگاه نظارت (مشاور):
                        </label>
                        <select
                          name="consultantComplianceStatus"
                          defaultValue={
                            editingLabTest?.consultantComplianceStatus ||
                            (editingLabTest?.complianceStatus !== 'PENDING' ? editingLabTest?.complianceStatus : 'PENDING')
                          }
                          className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                        >
                          <option value="PENDING">در انتظار بررسی مشاور</option>
                          <option value="COMPLIANT">منطبق بر مشخصات فنی</option>
                          <option value="NON_COMPLIANT">عدم انطباق با مشخصات فنی</option>
                          <option value="CONDITIONAL">تایید مشروط (با ملاحظات)</option>
                        </select>
                      </div>
                    )}

                    {/* Employer Compliance Selection */}
                    {(userOrgType === 'EMPLOYER' || currentUser?.role === 'SYSTEM_ADMIN') && (
                      <div className={currentUser?.role === 'SYSTEM_ADMIN' ? "" : "col-span-2"}>
                        <label className="block text-amber-800 dark:text-amber-400 mb-1 font-bold">
                          نظر کارفرما (مدیریت پروژه):
                        </label>
                        <select
                          name="employerComplianceStatus"
                          defaultValue={
                            editingLabTest?.employerComplianceStatus || 'PENDING'
                          }
                          className="w-full p-3 bg-amber-50/50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                        >
                          <option value="PENDING">در انتظار نظر کارفرما</option>
                          <option value="COMPLIANT">منطبق بر مشخصات فنی</option>
                          <option value="NON_COMPLIANT">عدم انطباق</option>
                          <option value="CONDITIONAL">تایید مشروط (با ملاحظات)</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-stone-700 dark:text-slate-300 mb-1">ملاحظات فنی و توضیحات آزمایشگاه:</label>
                <textarea
                  name="notes"
                  rows={2}
                  defaultValue={editingLabTest?.notes || ''}
                  placeholder="توضیحات تکمیلی در خصوص نحوه عمل‌آوری نمونه، استاندارد آزمون (ASTM / ISIRI) و..."
                  className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                />
              </div>

              <div className="pt-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsLabTestModalOpen(false)}
                  className="px-5 py-2.5 bg-stone-100 dark:bg-slate-800 rounded-xl font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-amber-500 text-stone-950 font-black rounded-xl shadow-md"
                >
                  ثبت شیت آزمایش
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* UNIFIED OFFICIAL QC PRINT & REPORTS MODAL (7 Modes, 4 Contract Types, 9-Signature Matrix & Excel Export) */}
      {officialPrintState && (
        <QcOfficialPrintModal
          isOpen={true}
          onClose={() => setOfficialPrintState(null)}
          initialState={officialPrintState}
          project={currentProject}
          workspaceInput={qcWorkspaceInput}
          hasActiveFilters={hasActiveQcFilters}
          activeFiltersSummary={activeQcFiltersSummary}
        />
      )}

      {/* MODAL 6: WORKFLOW ACTION MODAL */}
      {isWorkflowModalOpen && workflowTarget && workflowActionType && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-stone-200 dark:border-slate-800 w-full max-w-md p-6 md:p-8 space-y-5 animate-scaleIn text-right">
            <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-3">
              <h3 className="font-black text-base text-stone-900 dark:text-white flex items-center gap-2">
                <Send className="text-amber-600" size={20} />
                تغییر وضعیت چرخه کار: {WorkflowService.getActionLabel(workflowActionType, userOrgType, currentUser?.id)}
              </h3>
              <button onClick={() => setIsWorkflowModalOpen(false)} className="p-1 text-stone-400 hover:text-stone-600">
                <X size={18} />
              </button>
            </div>

            <div className="text-xs space-y-3.5 font-bold max-h-[75vh] overflow-y-auto pr-1">
              <div className="p-3 bg-stone-50 dark:bg-slate-800/80 rounded-2xl border border-stone-200/80 dark:border-slate-700">
                <div className="text-stone-500 mb-1">سند انتخاب شده:</div>
                <div className="text-stone-900 dark:text-white font-black text-sm">
                  {workflowTarget.testNumber ? (
                    `شماره شیت: ${workflowTarget.testNumber} - ${getLabTestTypeLabel(workflowTarget.testType) || 'شیت آزمایشگاه'}${workflowTarget.sampleLocation ? ` (${workflowTarget.sampleLocation})` : ''}`
                  ) : (
                    `${workflowTarget.rfiNumber || workflowTarget.ncrNumber || ''} - ${workflowTarget.title || 'سند بدون عنوان'}`
                  )}
                </div>
              </div>

              <WorkflowDecisionHeader
                item={workflowTarget}
                action={workflowActionType}
              />

              {/* Assignee Selection for forwarding/submitting */}
              {([
                'SUBMIT',
                'SEND_TO_CONSULTANT',
                'SEND_TO_EMPLOYER',
                'REASSIGN',
                'APPROVE',
                'REJECT',
                'RETURN_TO_CONTRACTOR',
                'RETURN_TO_CONSULTANT'
              ] as WorkflowAction[]).includes(workflowActionType) && (() => {
                const { isPM, isWorkshopManager } =
                  WorkflowService.getUserRoleFlags(currentUser);
                const isPMOrWorkshopManager =
                  isPM ||
                  isWorkshopManager ||
                  currentUser?.role === 'SYSTEM_ADMIN';
                const eligibleUsers = WorkflowService.getEligibleRecipientsForAction(
                  workflowTarget,
                  workflowActionType,
                  currentUser,
                  selectedProjectId,
                ).users;

                return (
                  <div className="space-y-3">
                    <WorkflowApprovalModeSelector
                      action={workflowActionType}
                      currentUser={currentUser}
                      userOrgType={userOrgType}
                      hasAssigneeSelected={Boolean(workflowAssignee)}
                      onSelectFinalInternalApproval={() => setWorkflowAssignee('')}
                      onSelectStepReferral={() => {
                        if (!workflowAssignee && eligibleUsers.length > 0) {
                          setWorkflowAssignee(eligibleUsers[0].id);
                        }
                      }}
                    />

                    {!(
                      workflowActionType === 'APPROVE' &&
                      isPMOrWorkshopManager &&
                      !workflowAssignee
                    ) && (
                      <WorkflowRecipientCards
                        users={eligibleUsers}
                        selectedUserId={workflowAssignee}
                        onSelect={(id) => setWorkflowAssignee(id)}
                        action={workflowActionType}
                      />
                    )}
                  </div>
                );
              })()}

              <div className="space-y-2">
                <WorkflowQuickCommentChips
                  action={workflowActionType}
                  currentComment={workflowComment}
                  onSelectChip={(next) => setWorkflowComment(next)}
                />
                <label className="block text-stone-700 dark:text-slate-300 mb-1">توضیحات و هامش (دستورکار / نظر):</label>
                <textarea
                  value={workflowComment}
                  onChange={(e) => setWorkflowComment(e.target.value)}
                  rows={3}
                  placeholder="توضیحات یا ملاحظات مربوط به این اقدام..."
                  autoComplete="off"
                  data-lpignore="true"
                  spellCheck={false}
                  className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                />
              </div>

              {currentUser && workflowActionType && !['REJECT', 'RETURN_TO_CONTRACTOR', 'RETURN_TO_CONSULTANT'].includes(workflowActionType) && (
                <SignaturePreviewCard
                  user={currentUser}
                  signature={HRService.getUserSignature(currentUser) || (currentUser as any)?.signature}
                />
              )}
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                onClick={() => setIsWorkflowModalOpen(false)}
                className="px-4 py-2 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 rounded-xl font-bold text-xs"
              >
                انصراف
              </button>
              <button
                onClick={handleConfirmWorkflow}
                disabled={(() => {
                  const ut = (currentUser?.jobTitle || "").trim();
                  const ul = (currentUser?.jobLevel || "").trim();
                  const isPMOrWorkshopManager =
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
                className={`px-6 py-2.5 text-xs font-black rounded-xl text-white shadow-lg transition-all ${
                  (() => {
                    const ut = (currentUser?.jobTitle || "").trim();
                    const ul = (currentUser?.jobLevel || "").trim();
                    const isPMOrWorkshopManager =
                      ut.includes("مدیر پروژه") ||
                      ul.includes("مدیر پروژه") ||
                      ut.includes("سرپرست کارگاه") ||
                      ul.includes("سرپرست کارگاه");
                    
                    let isDisabled = false;
                    if (workflowActionType === "REJECT" && (!workflowComment.trim() || !workflowAssignee)) isDisabled = true;
                    const actionsRequiringAssignee = ["SUBMIT", "REASSIGN", "SEND_TO_CONSULTANT", "SEND_TO_EMPLOYER", "RETURN_TO_CONTRACTOR", "RETURN_TO_CONSULTANT"];
                    if (workflowActionType === "APPROVE" && !isPMOrWorkshopManager && !workflowAssignee) isDisabled = true;
                    if (actionsRequiringAssignee.includes(workflowActionType as string) && !workflowAssignee) isDisabled = true;
                    if ((workflowActionType === "RETURN_TO_CONTRACTOR" || workflowActionType === "RETURN_TO_CONSULTANT") && !workflowComment.trim()) isDisabled = true;

                    if (isDisabled) {
                      return 'bg-stone-300 dark:bg-slate-700 text-stone-500 cursor-not-allowed shadow-none opacity-60';
                    }
                    if (workflowActionType === "REJECT" || workflowActionType === "RETURN_TO_CONTRACTOR" || workflowActionType === "RETURN_TO_CONSULTANT") {
                      return 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/30 cursor-pointer scale-105';
                    }
                    if (workflowActionType === "APPROVE" || workflowActionType === "FINAL_APPROVE") {
                      return 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/30 cursor-pointer scale-105';
                    }
                    return 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/30 cursor-pointer scale-105';
                  })()
                }`}
              >
                تایید و ثبت در چرخه کار
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CUSTOM NCR HANDOFF MODAL */}
      {isNcrHandoffModalOpen && ncrHandoffTarget && ncrHandoffType && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-stone-200 dark:border-slate-800 w-full max-w-md p-6 md:p-8 space-y-5 animate-scaleIn text-right">
            <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-3">
              <h3 className="font-black text-base text-stone-900 dark:text-white flex items-center gap-2">
                <Send className="text-amber-600" size={20} />
                {ncrHandoffType === 'TO_CONSULTANT'
                  ? 'ارسال گزارش عدم انطباق به مشاور'
                  : ncrHandoffType === 'TO_EMPLOYER'
                  ? 'ارسال گزارش عدم انطباق به کارفرما'
                  : 'ارسال گزارش عدم انطباق به پیمانکار'}
              </h3>
              <button onClick={() => setIsNcrHandoffModalOpen(false)} className="p-1 text-stone-400 hover:text-stone-600">
                <X size={18} />
              </button>
            </div>

            <div className="text-xs space-y-3 font-bold">
              <div className="p-3 bg-stone-50 dark:bg-slate-800/80 rounded-2xl border border-stone-200/80 dark:border-slate-700">
                <div className="text-stone-500 mb-1">سند انتخاب شده:</div>
                <div className="text-stone-900 dark:text-white font-black text-sm">
                  {ncrHandoffTarget.ncrNumber} - {ncrHandoffTarget.title}
                </div>
              </div>

              <div>
                <label className="block text-stone-700 dark:text-slate-300 mb-1">
                  {ncrHandoffType === 'TO_CONSULTANT'
                    ? 'انتخاب گیرنده (در مشاور):'
                    : ncrHandoffType === 'TO_EMPLOYER'
                    ? 'انتخاب گیرنده (در کارفرما):'
                    : 'انتخاب گیرنده (در پیمانکار):'}
                </label>
                <select
                  value={ncrHandoffAssignee}
                  onChange={(e) => setNcrHandoffAssignee(e.target.value)}
                  className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                >
                  <option value="">انتخاب کاربر مسئول...</option>
                  {(() => {
                    const orgs = SystemAdminService.getOrganizations();
                    const targetOrgType =
                      ncrHandoffType === 'TO_CONSULTANT'
                        ? 'CONSULTANT'
                        : ncrHandoffType === 'TO_EMPLOYER'
                        ? 'EMPLOYER'
                        : 'CONTRACTOR';
                    const targetOrgs = orgs.filter(o => o.type === targetOrgType);
                    return SystemAdminService.getUsers().filter(u => {
                      if (!u.isActive) return false;
                      if (u.id === currentUser?.id || (currentUser?.username && u.username === currentUser.username)) return false;
                      const isTargetOrg = targetOrgs.some(o => o.id === u.orgId);
                      if (!isTargetOrg) return false;
                      const ut = (u.jobTitle || "").trim();
                      const ul = (u.jobLevel || "").trim();
                      return ut.includes('مدیر پروژه') || ul.includes('مدیر پروژه') || ut.includes('سرپرست کارگاه') || ul.includes('سرپرست کارگاه');
                    });
                  })().map((u) => (
                    <option key={u.id} value={u.id}>
                      {formatUserDisplayFormal(u, SystemAdminService.getOrganization(u.orgId))}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-stone-700 dark:text-slate-300 mb-1">توضیحات و هامش (دستورکار / نظر):</label>
                <textarea
                  value={ncrHandoffComment}
                  onChange={(e) => setNcrHandoffComment(e.target.value)}
                  rows={3}
                  placeholder="توضیحات یا ملاحظات مربوط به این اقدام..."
                  autoComplete="off"
                  data-lpignore="true"
                  spellCheck={false}
                  className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                />
              </div>

              {currentUser && (
                <SignaturePreviewCard
                  user={currentUser}
                  signature={HRService.getUserSignature(currentUser) || (currentUser as any)?.signature}
                />
              )}
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                onClick={() => setIsNcrHandoffModalOpen(false)}
                className="px-4 py-2 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 rounded-xl font-bold text-xs"
              >
                انصراف
              </button>
              <button
                onClick={handleConfirmNcrHandoff}
                disabled={!ncrHandoffAssignee}
                className={`px-6 py-2.5 text-xs font-black rounded-xl text-white shadow-lg transition-all ${
                  !ncrHandoffAssignee
                    ? 'bg-stone-300 dark:bg-slate-700 text-stone-500 cursor-not-allowed shadow-none opacity-60'
                    : 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/30 cursor-pointer scale-105'
                }`}
              >
                تایید و ثبت ارجاع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 7: WORKFLOW HISTORY MODAL */}
      {isHistoryModalOpen && historyTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[200] flex items-center justify-center p-4 animate-fadeIn" dir="rtl">
          <div className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl max-h-[80vh] flex flex-col text-stone-700">
            <div className="p-6 border-b border-[#ece5d8] flex justify-between items-center bg-[#faf8f4]">
              <h3 className="font-black text-stone-800 flex items-center gap-2 text-sm md:text-base">
                <ScrollText size={20} className="text-stone-600" />
                تاریخچه تغییرات ({historyTarget.rfiNumber || historyTarget.ncrNumber || historyTarget.testNumber})
              </h3>
              <button
                onClick={() => setIsHistoryModalOpen(false)}
                className="p-2 hover:bg-stone-200 rounded-full transition-colors text-stone-500"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-4 text-right" dir="rtl">
              {!historyTarget.workflowHistory ||
              historyTarget.workflowHistory.length === 0 ? (
                <div className="text-center text-stone-400 py-8 text-sm font-bold">
                  هیچ سابقه‌ای ثبت نشده است.
                </div>
              ) : (
                [...historyTarget.workflowHistory]
                  .sort((a, b) => b.timestamp - a.timestamp)
                  .map((event, idx) => (
                    <div key={event.id || idx} className="flex gap-4 relative">
                      <div className="flex flex-col items-center">
                        <div
                          className={`w-3 h-3 rounded-full z-10 ${
                            event.action === "APPROVE" || event.action === "FINAL_APPROVE"
                              ? "bg-emerald-500"
                              : event.action === "REJECT"
                                ? "bg-red-500"
                                : "bg-amber-500"
                          }`}
                        />
                        {idx <
                          (historyTarget.workflowHistory?.length || 0) - 1 && (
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
                            {event.action === "EDIT" ? (
                              <div className="space-y-1 not-italic text-right" dir="rtl">
                                <span className="font-extrabold text-stone-900 block text-[9px] mb-1">اقلام تغییر یافته:</span>
                                {event.comment.split(" | ").map((changeStr: string, cIdx: number) => {
                                  const parts = changeStr.split(": ");
                                  if (parts.length === 2) {
                                    return (
                                      <div key={cIdx} className="bg-white p-2 rounded-lg border border-[#ece5d8] flex items-start gap-1 font-bold">
                                        <span className="text-stone-500 font-black shrink-0">{parts[0]}:</span>
                                        <span className="text-stone-700">{parts[1]}</span>
                                      </div>
                                    );
                                  }
                                  return (
                                    <div key={cIdx} className="bg-white p-2 rounded-lg border border-[#ece5d8] text-stone-700 font-bold">
                                      {changeStr}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="block">"{event.comment}"</span>
                            )}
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

      {/* MODAL 8: ADD / EDIT STANDARD CHECKLIST */}
      {isStdChecklistModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-stone-200 dark:border-slate-800 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 md:p-8 space-y-6 animate-scaleIn text-right" dir="rtl">
            <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-4">
              <h3 className="font-black text-lg text-stone-900 dark:text-white flex items-center gap-2">
                <ClipboardCheck className="text-amber-600" />
                {editingStdChecklist ? 'ویرایش چک‌لیست مرجع کارگاهی' : 'تعریف چک‌لیست مرجع کارگاهی جدید'}
              </h3>
              <button
                onClick={() => {
                  setIsStdChecklistModalOpen(false);
                  setEditingStdChecklist(null);
                }}
                className="p-2 text-stone-400 hover:text-stone-600 dark:hover:text-white rounded-full transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveStdChecklist} className="space-y-4 text-xs font-bold">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">عنوان چک‌لیست:</label>
                  <input
                    type="text"
                    name="title"
                    defaultValue={editingStdChecklist?.title || ''}
                    placeholder="مثال: چک‌لیست اجرای تاسیسات الکتریکی"
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                    required
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">دسته‌بندی (دپارتمان):</label>
                  <input
                    type="text"
                    name="category"
                    defaultValue={editingStdChecklist?.category || ''}
                    placeholder="مثال: تاسیسات برقی"
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                    required
                  />
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">رده کاری فنی (Discipline):</label>
                  <input
                    type="text"
                    name="discipline"
                    defaultValue={editingStdChecklist?.discipline || ''}
                    placeholder="مثال: بتن و سازه، آرماتوربندی، تاسیسات برقی"
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">سطح توقف پیش‌فرض در ITP:</label>
                  <select
                    name="itpPointType"
                    defaultValue={editingStdChecklist?.itpPointType || 'HOLD'}
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  >
                    <option value="HOLD">نقطه توقف اجباری (Hold Point - H)</option>
                    <option value="WITNESS">نقطه شاهد بازرسی (Witness Point - W)</option>
                    <option value="REVIEW">بررسی مدارک (Review - R)</option>
                    <option value="SURVEILLANCE">نظارت مستمر (Surveillance - S)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-stone-700 dark:text-slate-300 mb-1">استاندارد / نشریه مرجع:</label>
                  <input
                    type="text"
                    name="referenceStandard"
                    defaultValue={editingStdChecklist?.referenceStandard || ''}
                    placeholder="مثال: نشریه ۵۵ و مبحث ۹ مقررات ملی ساختمان"
                    className="w-full p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-2">
                  <span className="text-stone-700 dark:text-slate-300">بندهای کنترلی چک‌لیست:</span>
                  <button
                    type="button"
                    onClick={handleAddStdChecklistItemField}
                    className="flex items-center gap-1 text-amber-600 hover:text-amber-700 font-black text-xs cursor-pointer"
                  >
                    <Plus size={14} />
                    افزودن بند کنترلی جدید
                  </button>
                </div>

                <div className="space-y-2 max-h-[350px] overflow-y-auto pr-1">
                  {stdChecklistItems.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span className="w-6 h-6 shrink-0 bg-stone-100 dark:bg-slate-800 rounded-lg flex items-center justify-center font-bold text-stone-500 dark:text-slate-400 text-[11px]">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={item}
                        onChange={(e) => handleStdChecklistItemFieldChange(idx, e.target.value)}
                        placeholder={`بند کنترلی شماره ${idx + 1} را بنویسید...`}
                        autoComplete="off"
                        data-lpignore="true"
                        className="flex-1 p-3 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-stone-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/30"
                        required
                      />
                      {stdChecklistItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveStdChecklistItemField(idx)}
                          className="p-3 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl transition-colors shrink-0 cursor-pointer"
                          title="حذف این بند"
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-stone-100 dark:border-slate-800 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setIsStdChecklistModalOpen(false);
                    setEditingStdChecklist(null);
                  }}
                  className="px-5 py-2.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-300 rounded-2xl transition-colors cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-2xl transition-all font-black flex items-center gap-2 shadow-md shadow-amber-600/15 cursor-pointer scale-102 hover:scale-105 active:scale-95"
                >
                  <FileCheck size={16} />
                  {editingStdChecklist ? 'ثبت تغییرات الگو' : 'ایجاد الگوی جدید'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      <DeleteModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="تایید حذف آیتم"
        description={`آیا از حذف "${deleteTarget?.title || ''}" اطمینان دارید؟ این عملیات قابل بازگشت نیست.`}
      />
    </div>
  );
}
