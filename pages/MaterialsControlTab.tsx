import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { WorkflowHistoryParticipants, SignaturePreviewCard } from '../src/components/common/WorkflowIdentityBadges';
import * as XLSX from 'xlsx';
import {
  Truck,
  Package,
  Plus,
  Search,
  Trash2,
  Edit3,
  X,
  Filter,
  Printer,
  CheckCircle,
  CheckCircle2,
  UserCheck,
  ShieldCheck,
  ShieldAlert,
  Save,
  ScrollText,
  AlertTriangle,
  AlertCircle,
  FileSpreadsheet,
  ArrowRightCircle,
  ArrowLeftRight,
  RotateCcw,
  ClipboardList,
  Sliders,
  Layers,
  Receipt,
  ChevronDown,
  ChevronUp,
  Eye,
  Check,
  Lock,
  DollarSign,
  Clock,
  Copy,
  Building2,
  Link2,
  PackageCheck,
  PackageX,
  Warehouse,
} from 'lucide-react';
import {
  Project,
  MrsRecord,
  MrsMaterialItem,
  MivRecord,
  MivMaterialItem,
  MrvRecord,
  StocktakingRecord,
  StocktakingItem,
  MaterialCatalogSetting,
  WorkPermit,
  EstimateItem,
  ApprovalDetail,
  WorkflowStatus,
  WorkflowAction,
} from '../types';
import { ModuleId, OrganizationType, SystemUser } from '../systemAdminTypes';
import { WorkflowService } from '../services/workflowService';
import { SystemAdminService } from '../services/systemAdminService';
import { HRService } from '../services/hrService';
import { DatabaseBackupService } from '../services/databaseBackupService';
import { DocumentCascadeService } from '../services/documentCascadeService';
import { MOCK_PROJECTS, MOCK_MRS, MOCK_MIVS } from '../constants';
import { ShamsiDatePicker } from '../components/ShamsiDatePicker';
import { formatUserDisplayFormal } from '../src/utils/userFormatter';
import MaterialsOfficialPrintModal, {
  MaterialsPrintModalInitialState,
} from '../src/components/technical-office/MaterialsOfficialPrintModal';
import { MaterialsWorkspaceInput } from '../services/materialsReportTemplate';
import {
  WorkflowCustodyBadge,
  WorkflowActionToolbar,
  WorkflowPipelineStepper,
} from '../src/components/workflow/WorkflowCustodyBadge';

const MATERIAL_TYPES_SUGGESTIONS = [
  'سیمان',
  'آرماتور',
  'شن و ماسه',
  'آجر/بلوک',
  'بتن آماده',
  'گچ',
  'سفال',
  'تیرآهن',
  'لوله و اتصالات',
  'قیر و ایزوگام',
  'کابل و تجهیزات برقی',
  'رنگ و مصالح تکمیلی',
  'سایر',
];

const UNIT_SUGGESTIONS = [
  'کیلوگرم',
  'تن',
  'مترمکعب',
  'مترمربع',
  'مترطول',
  'عدد',
  'کیسه',
  'شاخه',
  'لیتر',
  'دستگاه',
];

export const MATERIAL_QC_STATUS_CONFIG: Record<
  string,
  { label: string; shortLabel: string; bg: string; text: string; border: string }
> = {
  APPROVED: {
    label: 'تایید کیفی (آزمایشگاه)',
    shortLabel: 'تایید کیفی',
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    border: 'border-emerald-200',
  },
  CONDITIONAL: {
    label: 'تایید مشروط (تحت نظر)',
    shortLabel: 'مشروط',
    bg: 'bg-amber-50',
    text: 'text-amber-700',
    border: 'border-amber-200',
  },
  PENDING_LAB: {
    label: 'قرنطینه / در انتظار آزمایشگاه',
    shortLabel: 'قرنطینه QC',
    bg: 'bg-sky-50',
    text: 'text-sky-700',
    border: 'border-sky-200',
  },
  REJECTED: {
    label: 'مردود کیفی (غیرقابل مصرف)',
    shortLabel: 'مردود QC',
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    border: 'border-rose-200',
  },
};

export type MaterialSubTabType = 'MRS' | 'MIV' | 'MRV_STOCK' | 'BALANCE';

export interface KardexTransaction {
  id: string;
  date: string;
  docType: 'MRS' | 'MIV' | 'MRV' | 'STOCKTAKING';
  serialNumber: string;
  partyOrLocation: string;
  wbsCode?: string;
  qcStatus?: string;
  deltaQty: number;
  runningBalance: number;
  unit: string;
  unitPrice?: number;
  totalPrice?: number;
  statusLabel: string;
  remarks?: string;
}

export interface EnhancedMaterialBalanceRow {
  key: string;
  materialName: string;
  materialType: string;
  unit: string;
  approvedIn: number;
  quarantineIn: number;
  rejectedIn: number;
  totalOut: number;
  pendingMivOut: number;
  totalReturned: number;
  stocktakingNet: number;
  remaining: number; // Approved Free Usable Stock
  wastageQty: number;
  weightedAvgPrice: number;
  inventoryValue: number;
  onSiteValue: number;
  totalInValue: number;
  minStockLevel: number;
  wastageLimitPercent: number;
  estimatedBoqQty: number;
  onSiteEligible: boolean;
  healthStatus: 'OK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'QUARANTINE_ONLY';
  kardex: KardexTransaction[];
}

export interface MaterialsControlTabProps {
  selectedProjectId?: string;
  onProjectChange?: (projectId: string) => void;
  projects?: Project[];
  currentProject?: Project;
  mrsList?: MrsRecord[];
  setMrsList?: React.Dispatch<React.SetStateAction<MrsRecord[]>>;
  mivList?: MivRecord[];
  setMivList?: React.Dispatch<React.SetStateAction<MivRecord[]>>;
  estimates?: EstimateItem[];
  workPermits?: WorkPermit[];
  cbsNodes?: any[];
  currentUser?: SystemUser | null;
  openWorkflowModal?: (item: any, action: WorkflowAction) => void;
  handlePrintOfficial?: (type: string, data?: any) => void;
  onOpenHistory?: (item: any) => void;
  materialSubTab?: MaterialSubTabType;
  setMaterialSubTab?: (tab: MaterialSubTabType) => void;
  highlightedRecordId?: string | null;
  unreadRecordIds?: Set<string>;
  onRecordClick?: (recordId: string) => void;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  showProjectSelector?: boolean;
}

const loadSafeJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw && raw !== 'undefined' ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

const toEngDigits = (str: string) =>
  String(str || '')
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString())
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString());

const isDocApprovedForInventory = (item: any): boolean => {
  const st = WorkflowService.getStatus(item);
  return (
    st === WorkflowStatus.APPROVED_INTERNAL ||
    st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    (st as any) === 'APPROVED' ||
    !!item?.isFinalFrozen
  );
};

const isDocRejected = (item: any): boolean => {
  return WorkflowService.getStatus(item) === WorkflowStatus.REJECTED;
};

const getNextSerial = (list: { serialNumber?: string }[], prefix = ''): string => {
  if (!list || list.length === 0) return prefix ? `${prefix}-101` : '101';
  const nums = list.map((i) => {
    const cleaned = toEngDigits(String(i.serialNumber || '')).replace(/\D/g, '');
    return parseInt(cleaned, 10) || 0;
  });
  const max = Math.max(100, ...nums);
  const next = max + 1;
  return prefix ? `${prefix}-${next}` : String(next);
};

// Dynamic-width auto-sizing input using CSS inline-grid
const AutoWidthInput: React.FC<{
  value: string | number | undefined;
  onChange: (val: string) => void;
  type?: string;
  placeholder?: string;
  minWidthClass?: string;
  className?: string;
  readOnly?: boolean;
  disabled?: boolean;
  dir?: 'rtl' | 'ltr';
  list?: string;
  step?: string;
}> = ({
  value,
  onChange,
  type = 'text',
  placeholder = '',
  minWidthClass = 'min-w-[64px]',
  className = '',
  readOnly,
  disabled,
  dir,
  list,
  step,
}) => {
  const rawStr = value !== undefined && value !== null && String(value) !== '' ? String(value) : '';
  const measureStr = rawStr || placeholder || ' ';
  return (
    <div className={`inline-grid items-center max-w-full ${minWidthClass}`}>
      <span
        aria-hidden="true"
        className="col-start-1 row-start-1 invisible whitespace-pre px-2.5 py-1.5 text-[11px] font-bold pointer-events-none select-none"
      >
        {measureStr}
      </span>
      <input
        type={type}
        step={step}
        size={1}
        dir={dir}
        list={list}
        readOnly={readOnly}
        disabled={disabled}
        value={rawStr}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`col-start-1 row-start-1 w-full min-w-0 px-2 py-1.5 rounded-lg text-[11px] outline-none transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${className}`}
      />
    </div>
  );
};

const getStatusBadgeClasses = (item: any) => {
  const st = WorkflowService.getStatus(item);
  if (item?.isFinalFrozen || st === WorkflowStatus.APPROVED_BY_EMPLOYER || (st as any) === 'APPROVED') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (st === WorkflowStatus.APPROVED_INTERNAL || st === WorkflowStatus.APPROVED_BY_CONSULTANT) {
    return 'bg-teal-50 text-teal-700 border-teal-200';
  }
  if (st === WorkflowStatus.REJECTED) {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  if (st === WorkflowStatus.SENT_TO_CONSULTANT || st === WorkflowStatus.IN_CONSULTANT_REVIEW) {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  if (st === WorkflowStatus.SENT_TO_EMPLOYER || st === WorkflowStatus.IN_EMPLOYER_REVIEW) {
    return 'bg-purple-50 text-purple-700 border-purple-200';
  }
  if (st === WorkflowStatus.IN_REVIEW) {
    return 'bg-sky-50 text-sky-700 border-sky-200';
  }
  return 'bg-stone-100 text-stone-600 border-stone-200';
};

export const MaterialsControlTab: React.FC<MaterialsControlTabProps> = ({
  selectedProjectId: propProjectId,
  onProjectChange,
  projects: propProjects,
  currentProject: propCurrentProject,
  mrsList: propMrsList,
  setMrsList: propSetMrsList,
  mivList: propMivList,
  setMivList: propSetMivList,
  estimates: propEstimates,
  workPermits: propWorkPermits,
  cbsNodes: propCbsNodes,
  currentUser: propCurrentUser,
  openWorkflowModal: propOpenWorkflowModal,
  handlePrintOfficial: propHandlePrintOfficial,
  onOpenHistory: propOnOpenHistory,
  materialSubTab: propSubTab,
  setMaterialSubTab: propSetSubTab,
  highlightedRecordId = null,
  unreadRecordIds,
  onRecordClick,
  canCreate: propCanCreate,
  canEdit: propCanEdit,
  canDelete: propCanDelete,
  showProjectSelector = false,
}) => {
  // Resolve user & projects in standalone mode
  const [internalUser] = useState<SystemUser | null>(() => SystemAdminService.getCurrentUser());
  const currentUser = propCurrentUser !== undefined ? propCurrentUser : internalUser;

  const [internalProjects] = useState<Project[]>(() => {
    const loaded = loadSafeJson<Project[]>('hamyar_projects', MOCK_PROJECTS);
    return Array.isArray(loaded)
      ? loaded.filter(
          (p: any) =>
            p.id !== '2' &&
            !String(p.title || '').includes('تصفیه‌خانه مرکزی') &&
            !String(p.title || '').includes('نیایش'),
        )
      : MOCK_PROJECTS;
  });
  const projects = propProjects && propProjects.length > 0 ? propProjects : internalProjects;

  const [internalProjectId, setInternalProjectId] = useState<string>(() => {
    return localStorage.getItem('hamyar_selected_project_id') || projects[0]?.id || '1';
  });

  useEffect(() => {
    const handleProjectChanged = (e?: Event) => {
      const customEvent = e as CustomEvent<{ projectId: string }>;
      const newProjId = customEvent?.detail?.projectId || localStorage.getItem('hamyar_selected_project_id');
      if (newProjId && newProjId !== internalProjectId) {
        setInternalProjectId(newProjId);
      }
    };
    window.addEventListener('project-changed', handleProjectChanged);
    return () => window.removeEventListener('project-changed', handleProjectChanged);
  }, [internalProjectId]);

  const selectedProjectId = propProjectId || internalProjectId;
  const setSelectedProjectId = (id: string) => {
    if (onProjectChange) onProjectChange(id);
    else {
      setInternalProjectId(id);
      localStorage.setItem('hamyar_selected_project_id', id);
      window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: id } }));
    }
  };

  const currentProject =
    propCurrentProject || projects.find((p) => p.id === selectedProjectId) || projects[0];

  // Shared primary MRS/MIV stores (prop-controlled inside TechnicalOffice, local state inside Materials.tsx)
  const materialsSeedDone =
    localStorage.getItem('system_admin_seed_initialized_v7') === 'true' ||
    localStorage.getItem('hamyar_purge_non_hr_data_v1') === 'true';
  const [internalMrsList, setInternalMrsList] = useState<MrsRecord[]>(() =>
    loadSafeJson<MrsRecord[]>('hamyar_mrs', materialsSeedDone ? [] : MOCK_MRS).filter((i) => i.id !== 'mrs1' && i.id !== 'mrs2'),
  );
  const [internalMivList, setInternalMivList] = useState<MivRecord[]>(() =>
    loadSafeJson<MivRecord[]>('hamyar_mivs', materialsSeedDone ? [] : MOCK_MIVS).filter((i) => i.id !== 'miv1' && i.id !== 'miv2'),
  );

  const mrsList = propMrsList !== undefined ? propMrsList : internalMrsList;
  const setMrsList = propSetMrsList || setInternalMrsList;
  const mivList = propMivList !== undefined ? propMivList : internalMivList;
  const setMivList = propSetMivList || setInternalMivList;

  // Extended stores: MRV, Stocktaking, Catalog Threshold Settings
  const [mrvList, setMrvList] = useState<MrvRecord[]>(() => loadSafeJson<MrvRecord[]>('hamyar_mrvs', []));
  const [stocktakingList, setStocktakingList] = useState<StocktakingRecord[]>(() =>
    loadSafeJson<StocktakingRecord[]>('hamyar_stocktaking', []),
  );
  const [catalogSettings, setCatalogSettings] = useState<MaterialCatalogSetting[]>(() =>
    loadSafeJson<MaterialCatalogSetting[]>('hamyar_material_catalog', []),
  );

  // Sync extra docs when external workflow saves happen
  useEffect(() => {
    const syncExtra = () => {
      setMrvList(loadSafeJson<MrvRecord[]>('hamyar_mrvs', []));
      setStocktakingList(loadSafeJson<StocktakingRecord[]>('hamyar_stocktaking', []));
      setCatalogSettings(loadSafeJson<MaterialCatalogSetting[]>('hamyar_material_catalog', []));
    };
    window.addEventListener('hamyar-materials-extra-updated', syncExtra);
    return () => window.removeEventListener('hamyar-materials-extra-updated', syncExtra);
  }, []);

  const persistMrs = useCallback(
    (next: MrsRecord[] | ((prev: MrsRecord[]) => MrsRecord[])) => {
      setMrsList((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        localStorage.setItem('hamyar_mrs', JSON.stringify(resolved));
        return resolved;
      });
    },
    [setMrsList],
  );

  const persistMiv = useCallback(
    (next: MivRecord[] | ((prev: MivRecord[]) => MivRecord[])) => {
      setMivList((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        localStorage.setItem('hamyar_mivs', JSON.stringify(resolved));
        return resolved;
      });
    },
    [setMivList],
  );

  const persistMrv = useCallback((next: MrvRecord[] | ((prev: MrvRecord[]) => MrvRecord[])) => {
    setMrvList((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      localStorage.setItem('hamyar_mrvs', JSON.stringify(resolved));
      return resolved;
    });
  }, []);

  const persistStocktaking = useCallback(
    (next: StocktakingRecord[] | ((prev: StocktakingRecord[]) => StocktakingRecord[])) => {
      setStocktakingList((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        localStorage.setItem('hamyar_stocktaking', JSON.stringify(resolved));
        return resolved;
      });
    },
    [],
  );

  const persistCatalog = useCallback(
    (next: MaterialCatalogSetting[] | ((prev: MaterialCatalogSetting[]) => MaterialCatalogSetting[])) => {
      setCatalogSettings((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        localStorage.setItem('hamyar_material_catalog', JSON.stringify(resolved));
        return resolved;
      });
    },
    [],
  );

  // Supporting domain references
  const [internalEstimates, setInternalEstimates] = useState<EstimateItem[]>(() => loadSafeJson<EstimateItem[]>('hamyar_estimates', []));
  const [internalPermits, setInternalPermits] = useState<WorkPermit[]>(() => loadSafeJson<WorkPermit[]>('hamyar_permits', []));
  const [internalCbsNodes, setInternalCbsNodes] = useState<any[]>(() => loadSafeJson<any[]>('hamyar_cbs_nodes', []));

  useEffect(() => {
    const syncRefs = () => {
      setInternalCbsNodes(loadSafeJson<any[]>('hamyar_cbs_nodes', []));
      setInternalEstimates(loadSafeJson<EstimateItem[]>('hamyar_estimates', []));
      setInternalPermits(loadSafeJson<WorkPermit[]>('hamyar_permits', []));
    };
    window.addEventListener('storage', syncRefs);
    window.addEventListener('cbs-nodes-updated', syncRefs);
    window.addEventListener('permits-updated', syncRefs);
    return () => {
      window.removeEventListener('storage', syncRefs);
      window.removeEventListener('cbs-nodes-updated', syncRefs);
      window.removeEventListener('permits-updated', syncRefs);
    };
  }, []);

  const estimates = propEstimates !== undefined ? propEstimates : internalEstimates;
  const workPermits = propWorkPermits !== undefined ? propWorkPermits : internalPermits;
  const cbsNodes = propCbsNodes !== undefined ? propCbsNodes : internalCbsNodes;

  // Permissions & Authoritative HR Profile check
  const userHrProfile = useMemo(
    () => (currentUser ? HRService.getUserHRProfile(currentUser) : null),
    [currentUser],
  );
  const userOrgType =
    userHrProfile?.orgType ||
    (currentUser?.orgId ? SystemAdminService.getOrganization(currentUser.orgId)?.type : undefined);
  const isContractorOrAdmin =
    !currentUser ||
    currentUser.role === 'SYSTEM_ADMIN' ||
    userOrgType === OrganizationType.CONTRACTOR;
  const canCreate = propCanCreate !== undefined ? propCanCreate : isContractorOrAdmin;
  const canEdit = propCanEdit !== undefined ? propCanEdit : true;
  const canDelete = propCanDelete !== undefined ? propCanDelete : isContractorOrAdmin;

  // Active sub-tab
  const [internalSubTab, setInternalSubTab] = useState<MaterialSubTabType>('MRS');
  const activeSubTab = (propSubTab as MaterialSubTabType) || internalSubTab;
  const setActiveSubTab = (tab: MaterialSubTabType) => {
    if (propSetSubTab) propSetSubTab(tab);
    else setInternalSubTab(tab);
  };

  // Sub-view for MRV_STOCK tab
  const [extraDocMode, setExtraDocMode] = useState<'MRV' | 'STOCKTAKING'>('MRV');

  // Auto-switch sub-tab & MRV/Stocktaking mode when navigating via notification deep-link
  useEffect(() => {
    if (!highlightedRecordId) return;
    const targetId = String(highlightedRecordId);
    if (mrsList.some((m) => String(m.id) === targetId)) {
      setActiveSubTab('MRS');
    } else if (mivList.some((m) => String(m.id) === targetId)) {
      setActiveSubTab('MIV');
    } else if (mrvList.some((m) => String(m.id) === targetId)) {
      setActiveSubTab('MRV_STOCK');
      setExtraDocMode('MRV');
    } else if (stocktakingList.some((s) => String(s.id) === targetId)) {
      setActiveSubTab('MRV_STOCK');
      setExtraDocMode('STOCKTAKING');
    }
  }, [highlightedRecordId, mrsList, mivList, mrvList, stocktakingList]);

  // Search and filters
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMaterialType, setFilterMaterialType] = useState<string>('ALL');
  const [filterQcStatus, setFilterQcStatus] = useState<string>('ALL');
  const [filterWorkflowStatus, setFilterWorkflowStatus] = useState<string>('ALL');
  const [filterInvoiceMode, setFilterInvoiceMode] = useState<'ALL' | 'INVOICED' | 'NO_INVOICE'>('ALL');
  const [balanceHealthFilter, setBalanceHealthFilter] = useState<'ALL' | 'LOW_STOCK' | 'QUARANTINE' | 'ON_SITE'>('ALL');

  // Kardex expandable rows
  const [expandedKardexKey, setExpandedKardexKey] = useState<string | null>(null);

  // Toast / Inline Notification Banner
  const [bannerNotice, setBannerNotice] = useState<{ message: string; type: 'success' | 'error' | 'warning' } | null>(
    null,
  );
  const showBanner = (message: string, type: 'success' | 'error' | 'warning' = 'success') => {
    setBannerNotice({ message, type });
    setTimeout(() => {
      setBannerNotice((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  };

  // In-app Delete Confirmation Modal state (replaces immediate silent delete)
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{
    docTypeLabel: string;
    serialNumber: string;
    onConfirm: () => void;
  } | null>(null);

  // --- Role-based Approval Helper (Aligned strictly with HR OrgType + 3-Tier Hierarchy) ---
  const userApprovalTier = useMemo<'EXPERT' | 'UNIT_HEAD' | 'TOP_MANAGER'>(() => {
    if (!currentUser) return 'EXPERT';
    const normStr = (s?: string) => (s || '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim().toLowerCase();
    const level = normStr(userHrProfile?.personnel?.jobLevel || currentUser.jobLevel || userHrProfile?.jobLevel);
    const title = normStr(userHrProfile?.personnel?.jobTitle || currentUser.jobTitle || userHrProfile?.jobTitle);
    const roleUpper = (currentUser.role || '').toUpperCase();

    const isTopTitle =
      title.includes('مدیر پروژه') ||
      title.includes('مدیر طرح') ||
      title.includes('مجری طرح') ||
      title.includes('نماینده مجری') ||
      title.includes('سرپرست کارگاه') ||
      title.includes('رئیس کارگاه') ||
      title.includes('مدیر کارگاه') ||
      title.includes('رئیس دستگاه نظارت') ||
      title.includes('سرپرست نظارت') ||
      title.includes('مدیر نظارت') ||
      title.includes('مدیر ارشد') ||
      title.includes('مدیر عامل');
    if (isTopTitle) return 'TOP_MANAGER';

    const isUnitHeadTitle =
      title.includes('سرپرست واحد') ||
      title.includes('رئیس واحد') ||
      title.includes('مدیر واحد') ||
      title.includes('رئیس دفتر فنی') ||
      title.includes('سرپرست دفتر فنی') ||
      title.includes('مسئول دفتر فنی') ||
      title.includes('مدیر گروه') ||
      title.includes('سرپرست گروه') ||
      title.includes('رئیس گروه') ||
      title.includes('رئیس اداره');
    if (isUnitHeadTitle) return 'UNIT_HEAD';

    if (
      level.includes('مدیر پروژه') ||
      level.includes('مدیر ارشد') ||
      level.includes('سرپرست کارگاه') ||
      level.includes('مدیر طرح') ||
      level.includes('رئیس دستگاه') ||
      level.includes('مدیر عامل')
    ) {
      return 'TOP_MANAGER';
    }
    if (
      level.includes('سرپرست واحد') ||
      level.includes('رئیس واحد') ||
      level.includes('مدیر گروه') ||
      level.includes('سرپرست گروه')
    ) {
      return 'UNIT_HEAD';
    }
    if (level.includes('کارشناس') || level.includes('تکنسین')) {
      return 'EXPERT';
    }
    if (
      title.includes('کارشناس') ||
      title.includes('تکنسین') ||
      title.includes('مهندس') ||
      title.includes('ناظر مقیم') ||
      title.includes('انباردار')
    ) {
      return 'EXPERT';
    }
    if (roleUpper === 'ORG_ADMIN' || roleUpper === 'ORG_MANAGER') {
      return 'TOP_MANAGER';
    }
    return 'EXPERT';
  }, [currentUser, userHrProfile]);

  const canUserApproveMaterialRole = useCallback(
    (roleId: string): boolean => {
      if (!currentUser) return false;
      if (currentUser.role === 'SYSTEM_ADMIN') return true;

      if (
        (roleId === 'techOffice' ||
          roleId === 'siteManager' ||
          roleId === 'warehouseManager' ||
          roleId.startsWith('contractor')) &&
        userOrgType !== OrganizationType.CONTRACTOR
      )
        return false;
      if ((roleId === 'supervisor' || roleId.startsWith('consultant')) && userOrgType !== OrganizationType.CONSULTANT)
        return false;
      if (roleId.startsWith('employer') && userOrgType !== OrganizationType.EMPLOYER) return false;

      if (roleId.endsWith('Expert') || roleId === 'techOffice' || roleId === 'warehouseManager') {
        return userApprovalTier === 'EXPERT';
      }
      if (roleId.endsWith('UnitHead') || roleId === 'supervisor') {
        return userApprovalTier === 'UNIT_HEAD';
      }
      if (roleId.endsWith('SiteManager') || roleId === 'siteManager') {
        return userApprovalTier === 'TOP_MANAGER';
      }
      return false;
    },
    [currentUser, userOrgType, userApprovalTier],
  );

  // --- Core QC-Gated Warehouse Balance & Kardex Engine ---
  const {
    balanceRows,
    financialStats,
    qcStats,
    healthStats,
    wbsCodeOptions,
    wbsCodeRichOptions,
    projectPermits,
    projectMrs,
    projectMiv,
    projectMrv,
    projectStocktaking,
    projectCatalog,
  } = useMemo(() => {
    const pMrs = mrsList.filter((m) => m.projectId === selectedProjectId);
    const pMiv = mivList.filter((m) => m.projectId === selectedProjectId);
    const pMrv = mrvList.filter((m) => m.projectId === selectedProjectId);
    const pStock = stocktakingList.filter((s) => s.projectId === selectedProjectId);
    const pCat = catalogSettings.filter((c) => c.projectId === selectedProjectId);
    const pPermits = workPermits.filter((w) => w.projectId === selectedProjectId);

    const wbsMap = new Map<string, string>();
    cbsNodes
      .filter((n) => String(n.projectId) === String(selectedProjectId))
      .forEach((n) => {
        if (n.code) {
          const code = String(n.code);
          const title = n.title || n.name || '';
          wbsMap.set(code, title ? `${code} — ${title}` : code);
        }
      });
    estimates
      .filter((e) => e.projectId === selectedProjectId)
      .forEach((e) => {
        if (e.code) {
          const code = String(e.code);
          if (!wbsMap.has(code)) {
            wbsMap.set(code, e.description ? `${code} — ${e.description}` : code);
          }
        }
      });
    const wbsSet = new Set<string>(wbsMap.keys());

    const catByKey = new Map<string, MaterialCatalogSetting>();
    pCat.forEach((c) => {
      catByKey.set(c.materialName.trim().toLowerCase(), c);
    });

    interface Acc {
      materialName: string;
      materialType: string;
      unit: string;
      approvedIn: number;
      quarantineIn: number;
      rejectedIn: number;
      totalOut: number;
      pendingMivOut: number;
      totalReturned: number;
      stocktakingNet: number;
      wastageQty: number;
      pricedQtySum: number;
      pricedAmountSum: number;
      totalInValue: number;
      onSiteInQty: number;
      onSiteValueSum: number;
      minStockFromMrs: number;
      wastageLimitFromMrs: number;
      kardex: Omit<KardexTransaction, 'runningBalance'>[];
    }

    const map = new Map<string, Acc>();
    const getOrCreate = (name: string, type: string, unit: string): Acc => {
      const cleanName = (name || 'کالای بدون نام').trim();
      const k = cleanName.toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          materialName: cleanName,
          materialType: type || 'سایر',
          unit: unit || 'واحد',
          approvedIn: 0,
          quarantineIn: 0,
          rejectedIn: 0,
          totalOut: 0,
          pendingMivOut: 0,
          totalReturned: 0,
          stocktakingNet: 0,
          wastageQty: 0,
          pricedQtySum: 0,
          pricedAmountSum: 0,
          totalInValue: 0,
          onSiteInQty: 0,
          onSiteValueSum: 0,
          minStockFromMrs: 0,
          wastageLimitFromMrs: 0,
          kardex: [],
        });
      }
      const acc = map.get(k)!;
      if (type && (!acc.materialType || acc.materialType === 'سایر')) acc.materialType = type;
      if (unit && (!acc.unit || acc.unit === 'واحد')) acc.unit = unit;
      return acc;
    };

    let totalInboundValue = 0;
    let invoicedInboundValue = 0;
    let nonInvoicedInboundValue = 0;
    let approvedQcCount = 0;
    let conditionalQcCount = 0;
    let pendingLabQcCount = 0;
    let rejectedQcCount = 0;

    // 1. Process MRS (any non-rejected MRS with QC APPROVED/CONDITIONAL enters usable stock; PENDING_LAB & REJECTED remain gated)
    pMrs.forEach((rec) => {
      const docRejected = isDocRejected(rec);

      (rec.items || []).forEach((it) => {
        const qty = Number(it.quantity) || 0;
        const unitPrice = Number(it.unitPrice) || 0;
        const linePrice = Number(it.totalPrice) || qty * unitPrice;
        const qc = it.qcStatus || 'APPROVED';

        if (!docRejected) {
          if (qc === 'APPROVED') approvedQcCount++;
          else if (qc === 'CONDITIONAL') conditionalQcCount++;
          else if (qc === 'PENDING_LAB') pendingLabQcCount++;
          else if (qc === 'REJECTED') rejectedQcCount++;
        }

        const acc = getOrCreate(it.materialName, it.materialType, it.unit);
        if (it.minStockLevel && it.minStockLevel > acc.minStockFromMrs) {
          acc.minStockFromMrs = it.minStockLevel;
        }
        if (it.wastagePercent && it.wastagePercent > acc.wastageLimitFromMrs) {
          acc.wastageLimitFromMrs = it.wastagePercent;
        }

        if (qc === 'REJECTED') {
          if (!docRejected) acc.rejectedIn += qty;
          acc.kardex.push({
            id: `mrs-${rec.id}-${it.id}`,
            date: rec.entryDate,
            docType: 'MRS',
            serialNumber: rec.serialNumber,
            partyOrLocation: it.supplier || rec.supplierName || rec.storageLocation || 'انبار',
            wbsCode: it.wbsCode || rec.targetWbsCode,
            qcStatus: qc,
            deltaQty: 0,
            unit: it.unit || acc.unit,
            unitPrice,
            totalPrice: linePrice,
            statusLabel: 'مردود کیفی (بدون ورود به موجودی آزاد)',
            remarks: it.testSheetNo ? `شیت: ${it.testSheetNo}` : undefined,
          });
          return;
        }

        if (qc === 'PENDING_LAB') {
          if (!docRejected) acc.quarantineIn += qty;
          acc.kardex.push({
            id: `mrs-${rec.id}-${it.id}`,
            date: rec.entryDate,
            docType: 'MRS',
            serialNumber: rec.serialNumber,
            partyOrLocation: it.supplier || rec.supplierName || rec.storageLocation || 'انبار قرنطینه',
            wbsCode: it.wbsCode || rec.targetWbsCode,
            qcStatus: qc,
            deltaQty: 0,
            unit: it.unit || acc.unit,
            unitPrice,
            totalPrice: linePrice,
            statusLabel: 'قرنطینه QC (در انتظار تایید آزمایشگاه)',
            remarks: it.testSheetNo ? `شیت: ${it.testSheetNo}` : undefined,
          });
          return;
        }

        // APPROVED or CONDITIONAL on any non-rejected MRS enters available stock
        if (!docRejected) {
          acc.approvedIn += qty;
          acc.totalInValue += linePrice;
          totalInboundValue += linePrice;
          if (rec.hasInvoiceVoucher || rec.invoiceNumber) invoicedInboundValue += linePrice;
          else nonInvoicedInboundValue += linePrice;

          if (unitPrice > 0 && qty > 0) {
            acc.pricedQtySum += qty;
            acc.pricedAmountSum += qty * unitPrice;
          }
          if (rec.isOnSitePayable || it.onSiteEligible) {
            acc.onSiteInQty += qty;
            acc.onSiteValueSum += linePrice;
          }
          acc.kardex.push({
            id: `mrs-${rec.id}-${it.id}`,
            date: rec.entryDate,
            docType: 'MRS',
            serialNumber: rec.serialNumber,
            partyOrLocation: it.supplier || rec.supplierName || rec.storageLocation || 'انبار مرکزی',
            wbsCode: it.wbsCode || rec.targetWbsCode,
            qcStatus: qc,
            deltaQty: qty,
            unit: it.unit || acc.unit,
            unitPrice,
            totalPrice: linePrice,
            statusLabel: WorkflowService.getStatusLabel(rec),
            remarks: it.testSheetNo ? `شیت: ${it.testSheetNo}` : undefined,
          });
        }
      });
    });

    // 2. Process MIV
    pMiv.forEach((rec) => {
      const docApproved = isDocApprovedForInventory(rec);
      const docRejected = isDocRejected(rec);

      (rec.items || []).forEach((it) => {
        const qty = Number(it.quantity) || 0;
        const waste = Number(it.wastageQty) || 0;
        const acc = getOrCreate(it.materialName, it.materialType || '', it.unit);

        if (docApproved) {
          acc.totalOut += qty;
          acc.wastageQty += waste;
          acc.kardex.push({
            id: `miv-${rec.id}-${it.id}`,
            date: rec.date,
            docType: 'MIV',
            serialNumber: rec.serialNumber,
            partyOrLocation: `${rec.requestedBy || ''} ← ${rec.location || 'کارگاه'}`,
            wbsCode: it.wbsCode || rec.targetWbsCode,
            deltaQty: -qty,
            unit: it.unit || acc.unit,
            unitPrice: it.unitPrice,
            totalPrice: it.unitPrice ? qty * it.unitPrice : undefined,
            statusLabel: WorkflowService.getStatusLabel(rec),
            remarks: [rec.linkedPermitNumber ? `PTW: ${rec.linkedPermitNumber}` : '', it.remarks || '']
              .filter(Boolean)
              .join(' | '),
          });
        } else if (!docRejected) {
          acc.pendingMivOut += qty;
        }
      });
    });

    // 3. Process MRV (Returns to Warehouse)
    pMrv.forEach((rec) => {
      if (!isDocApprovedForInventory(rec)) return;
      (rec.items || []).forEach((it) => {
        const qty = Number(it.quantity) || 0;
        const acc = getOrCreate(it.materialName, it.materialType || '', it.unit);
        acc.totalReturned += qty;
        acc.kardex.push({
          id: `mrv-${rec.id}-${it.id}`,
          date: rec.date,
          docType: 'MRV',
          serialNumber: rec.serialNumber,
          partyOrLocation: `برگشت از ${rec.sourceLocation || 'کارگاه'} → ${rec.storageLocation || 'انبار'}`,
          wbsCode: it.wbsCode || rec.targetWbsCode,
          deltaQty: qty,
          unit: it.unit || acc.unit,
          statusLabel: WorkflowService.getStatusLabel(rec),
          remarks: rec.reason || it.remarks,
        });
      });
    });

    // 4. Process Stocktaking Adjustments
    pStock.forEach((rec) => {
      if (!isDocApprovedForInventory(rec)) return;
      (rec.items || []).forEach((it) => {
        const diff = Number(it.diffQty) || 0;
        const acc = getOrCreate(it.materialName, it.materialType || '', it.unit);
        acc.stocktakingNet += diff;
        acc.kardex.push({
          id: `stk-${rec.id}-${it.id}`,
          date: rec.date,
          docType: 'STOCKTAKING',
          serialNumber: rec.serialNumber,
          partyOrLocation: `انبارگردانی: ${rec.storageLocation || 'انبار مرکزی'}`,
          deltaQty: diff,
          unit: it.unit || acc.unit,
          statusLabel: WorkflowService.getStatusLabel(rec),
          remarks: it.reason || `دفتری ${it.bookQty} ← شمارش ${it.countedQty}`,
        });
      });
    });

    // Include catalog items even if zero movements yet
    pCat.forEach((cat) => {
      getOrCreate(cat.materialName, cat.materialType, cat.unit);
    });

    let totalInventoryValue = 0;
    let totalOnSiteRemainingValue = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;

    const rows: EnhancedMaterialBalanceRow[] = Array.from(map.entries()).map(([k, acc]) => {
      const cat = catByKey.get(k);
      const remaining = Math.round((acc.approvedIn + acc.totalReturned + acc.stocktakingNet - acc.totalOut) * 1000) / 1000;
      const weightedAvgPrice =
        acc.pricedQtySum > 0
          ? Math.round(acc.pricedAmountSum / acc.pricedQtySum)
          : cat?.standardUnitPrice || 0;
      const inventoryValue = Math.max(0, remaining) * weightedAvgPrice;
      totalInventoryValue += inventoryValue;

      const onSiteEligible = cat ? cat.onSiteEligible : acc.onSiteInQty > 0;
      const onSiteValue = onSiteEligible ? inventoryValue : 0;
      totalOnSiteRemainingValue += onSiteValue;

      const minStockLevel = cat?.minStockLevel ?? acc.minStockFromMrs ?? 0;
      const wastageLimitPercent = cat?.wastageLimitPercent ?? acc.wastageLimitFromMrs ?? 5;
      const estimatedBoqQty = cat?.estimatedBoqQty ?? 0;

      let healthStatus: EnhancedMaterialBalanceRow['healthStatus'] = 'OK';
      if (remaining <= 0 && acc.quarantineIn > 0) {
        healthStatus = 'QUARANTINE_ONLY';
      } else if (remaining <= 0 && (acc.approvedIn > 0 || acc.totalOut > 0 || minStockLevel > 0)) {
        healthStatus = 'OUT_OF_STOCK';
        outOfStockCount++;
      } else if (minStockLevel > 0 && remaining <= minStockLevel) {
        healthStatus = 'LOW_STOCK';
        lowStockCount++;
      }

      // Chronological sort of Kardex & calculate running balance
      const sortedKardexRaw = [...acc.kardex].sort((a, b) => a.date.localeCompare(b.date));
      let running = 0;
      const kardex: KardexTransaction[] = sortedKardexRaw.map((entry) => {
        running = Math.round((running + entry.deltaQty) * 1000) / 1000;
        return { ...entry, runningBalance: running };
      });

      return {
        key: k,
        materialName: acc.materialName,
        materialType: acc.materialType,
        unit: acc.unit,
        approvedIn: acc.approvedIn,
        quarantineIn: acc.quarantineIn,
        rejectedIn: acc.rejectedIn,
        totalOut: acc.totalOut,
        pendingMivOut: acc.pendingMivOut,
        totalReturned: acc.totalReturned,
        stocktakingNet: acc.stocktakingNet,
        remaining,
        wastageQty: acc.wastageQty,
        weightedAvgPrice,
        inventoryValue,
        onSiteValue,
        totalInValue: acc.totalInValue,
        minStockLevel,
        wastageLimitPercent,
        estimatedBoqQty,
        onSiteEligible,
        healthStatus,
        kardex,
      };
    });

    return {
      balanceRows: rows,
      financialStats: {
        totalInboundValue,
        invoicedInboundValue,
        nonInvoicedInboundValue,
        totalInventoryValue,
        totalOnSiteRemainingValue,
      },
      qcStats: {
        approvedQcCount,
        conditionalQcCount,
        pendingLabQcCount,
        rejectedQcCount,
      },
      healthStats: {
        totalItemsCount: rows.length,
        lowStockCount,
        outOfStockCount,
        mrvCount: pMrv.length,
        stocktakingCount: pStock.length,
      },
      wbsCodeOptions: Array.from(wbsSet),
      wbsCodeRichOptions: Array.from(wbsMap.entries()).map(([code, label]) => ({ code, label })),
      projectPermits: pPermits,
      projectMrs: pMrs,
      projectMiv: pMiv,
      projectMrv: pMrv,
      projectStocktaking: pStock,
      projectCatalog: pCat,
    };
  }, [mrsList, mivList, mrvList, stocktakingList, catalogSettings, selectedProjectId, cbsNodes, estimates, workPermits]);

  const balanceByName = useMemo(() => {
    const m = new Map<string, EnhancedMaterialBalanceRow>();
    balanceRows.forEach((r) => m.set(r.materialName.trim().toLowerCase(), r));
    return m;
  }, [balanceRows]);

  const knownMaterialNames = useMemo(() => {
    const s = new Set<string>();
    balanceRows.forEach((r) => s.add(r.materialName));
    return Array.from(s);
  }, [balanceRows]);

  // --- Filtered Lists ---
  const filteredMrs = useMemo(() => {
    return projectMrs.filter((rec) => {
      const q = searchTerm.trim().toLowerCase();
      const matchSearch =
        !q ||
        (rec.serialNumber || '').toLowerCase().includes(q) ||
        (rec.supplierName || '').toLowerCase().includes(q) ||
        (rec.driverName || '').toLowerCase().includes(q) ||
        (rec.invoiceNumber || '').toLowerCase().includes(q) ||
        (rec.targetWbsCode || '').toLowerCase().includes(q) ||
        (rec.items || []).some(
          (i) =>
            (i.materialName || '').toLowerCase().includes(q) ||
            (i.materialType || '').toLowerCase().includes(q),
        );
      const matchType =
        filterMaterialType === 'ALL' ||
        (rec.items || []).some((i) => i.materialType === filterMaterialType);
      const matchQc =
        filterQcStatus === 'ALL' ||
        (rec.items || []).some((i) => (i.qcStatus || 'APPROVED') === filterQcStatus);
      const matchInvoice =
        filterInvoiceMode === 'ALL' ||
        (filterInvoiceMode === 'INVOICED' && (rec.hasInvoiceVoucher || !!rec.invoiceNumber)) ||
        (filterInvoiceMode === 'NO_INVOICE' && !rec.hasInvoiceVoucher && !rec.invoiceNumber);
      const matchWf =
        filterWorkflowStatus === 'ALL' ||
        WorkflowService.getStatus(rec) === filterWorkflowStatus;
      return matchSearch && matchType && matchQc && matchInvoice && matchWf;
    });
  }, [projectMrs, searchTerm, filterMaterialType, filterQcStatus, filterInvoiceMode, filterWorkflowStatus]);

  const filteredMiv = useMemo(() => {
    return projectMiv.filter((rec) => {
      const q = searchTerm.trim().toLowerCase();
      const matchSearch =
        !q ||
        (rec.serialNumber || '').toLowerCase().includes(q) ||
        (rec.requestedBy || '').toLowerCase().includes(q) ||
        (rec.location || '').toLowerCase().includes(q) ||
        (rec.linkedPermitNumber || '').toLowerCase().includes(q) ||
        (rec.targetWbsCode || '').toLowerCase().includes(q) ||
        (rec.items || []).some((i) => (i.materialName || '').toLowerCase().includes(q));
      const matchType =
        filterMaterialType === 'ALL' ||
        (rec.items || []).some((i) => i.materialType === filterMaterialType);
      const matchWf =
        filterWorkflowStatus === 'ALL' ||
        WorkflowService.getStatus(rec) === filterWorkflowStatus;
      return matchSearch && matchType && matchWf;
    });
  }, [projectMiv, searchTerm, filterMaterialType, filterWorkflowStatus]);

  const filteredBalance = useMemo(() => {
    return balanceRows.filter((row) => {
      const q = searchTerm.trim().toLowerCase();
      const matchSearch =
        !q ||
        row.materialName.toLowerCase().includes(q) ||
        row.materialType.toLowerCase().includes(q);
      const matchType = filterMaterialType === 'ALL' || row.materialType === filterMaterialType;
      const matchHealth =
        balanceHealthFilter === 'ALL' ||
        (balanceHealthFilter === 'LOW_STOCK' &&
          (row.healthStatus === 'LOW_STOCK' || row.healthStatus === 'OUT_OF_STOCK')) ||
        (balanceHealthFilter === 'QUARANTINE' && row.quarantineIn > 0) ||
        (balanceHealthFilter === 'ON_SITE' && row.onSiteEligible);
      return matchSearch && matchType && matchHealth;
    });
  }, [balanceRows, searchTerm, filterMaterialType, balanceHealthFilter]);

  // --- Standalone Fallback Modals for Workflow, History, and Print ---
  const [standaloneHistoryItem, setStandaloneHistoryItem] = useState<any | null>(null);
  const [standaloneWfOpen, setStandaloneWfOpen] = useState(false);
  const [standaloneWfItem, setStandaloneWfItem] = useState<any | null>(null);
  const [standaloneWfAction, setStandaloneWfAction] = useState<WorkflowAction | null>(null);
  const [standaloneWfComment, setStandaloneWfComment] = useState('');
  const [standaloneWfAssignee, setStandaloneWfAssignee] = useState('');
  const [standaloneWfOrgUsers, setStandaloneWfOrgUsers] = useState<SystemUser[]>([]);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printModalInitial, setPrintModalInitial] = useState<MaterialsPrintModalInitialState>({
    kind: 'BALANCE',
  });

  const triggerWorkflowAction = (item: any, action: WorkflowAction) => {
    if (propOpenWorkflowModal) {
      propOpenWorkflowModal(item, action);
      return;
    }
    setStandaloneWfItem(item);
    setStandaloneWfAction(action);
    setStandaloneWfComment('');
    setStandaloneWfAssignee('');
    const users = SystemAdminService.getUsers().filter((u) => u.isActive);
    const orgs = SystemAdminService.getOrganizations();
    if (action === 'SEND_TO_CONSULTANT' || action === 'RETURN_TO_CONSULTANT') {
      const cons = orgs.find((o) => o.type === OrganizationType.CONSULTANT);
      setStandaloneWfOrgUsers(cons ? users.filter((u) => u.orgId === cons.id) : users);
    } else if (action === 'SEND_TO_EMPLOYER') {
      const emp = orgs.find((o) => o.type === OrganizationType.EMPLOYER);
      setStandaloneWfOrgUsers(emp ? users.filter((u) => u.orgId === emp.id) : users);
    } else if (action === 'RETURN_TO_CONTRACTOR') {
      const cont = orgs.find((o) => o.type === OrganizationType.CONTRACTOR);
      setStandaloneWfOrgUsers(cont ? users.filter((u) => u.orgId === cont.id) : users);
    } else {
      setStandaloneWfOrgUsers(
        currentUser ? users.filter((u) => u.orgId === currentUser.orgId) : users,
      );
    }
    setStandaloneWfOpen(true);
  };

  const confirmStandaloneWorkflow = () => {
    if (!standaloneWfItem || !standaloneWfAction || !currentUser) return;
    try {
      const assigneeUser = standaloneWfOrgUsers.find((u) => u.id === standaloneWfAssignee);
      const assigneeOrg = assigneeUser?.orgId
        ? SystemAdminService.getOrganization(assigneeUser.orgId)
        : undefined;
      const orgs = SystemAdminService.getOrganizations();
      let targetOrgId: string | undefined;
      if (standaloneWfAction === 'SEND_TO_CONSULTANT' || standaloneWfAction === 'RETURN_TO_CONSULTANT') {
        targetOrgId = orgs.find((o) => o.type === OrganizationType.CONSULTANT)?.id;
      } else if (standaloneWfAction === 'SEND_TO_EMPLOYER') {
        targetOrgId = orgs.find((o) => o.type === OrganizationType.EMPLOYER)?.id;
      } else if (standaloneWfAction === 'RETURN_TO_CONTRACTOR') {
        targetOrgId = orgs.find((o) => o.type === OrganizationType.CONTRACTOR)?.id;
      }
      const isRejectAction = standaloneWfAction === 'REJECT';
      const hrSig = !isRejectAction
        ? HRService.getUserSignature(currentUser) ||
          (currentUser as any)?.signature ||
          HRService.generateDefaultSignature(currentUser)
        : undefined;
      const updated = WorkflowService.performAction(standaloneWfItem, standaloneWfAction, currentUser, {
        assigneeId: standaloneWfAssignee || undefined,
        assigneeName: assigneeUser ? formatUserDisplayFormal(assigneeUser, assigneeOrg) : undefined,
        comment: standaloneWfComment,
        targetOrgId,
        signature: hrSig,
        attachSignature: !isRejectAction,
      });

      if ('entryDate' in updated) {
        persistMrs((prev) => prev.map((m) => (m.id === updated.id ? (updated as MrsRecord) : m)));
      } else if ('requestedBy' in updated) {
        persistMiv((prev) => prev.map((m) => (m.id === updated.id ? (updated as MivRecord) : m)));
      } else if ('returnedBy' in updated) {
        persistMrv((prev) => prev.map((m) => (m.id === updated.id ? (updated as MrvRecord) : m)));
      } else if ('countManager' in updated) {
        persistStocktaking((prev) =>
          prev.map((m) => (m.id === updated.id ? (updated as StocktakingRecord) : m)),
        );
      }

      setStandaloneWfOpen(false);
      showBanner('عملیات گردش کار با موفقیت ثبت شد.', 'success');
    } catch (err: any) {
      showBanner(err?.message || 'خطا در اجرای گردش کار', 'error');
    }
  };

  const triggerHistory = (item: any) => {
    if (propOnOpenHistory) propOnOpenHistory(item);
    else setStandaloneHistoryItem(item);
  };

  const hasActivePrintFilters = Boolean(
    searchTerm.trim() !== '' ||
      filterMaterialType !== 'ALL' ||
      filterQcStatus !== 'ALL' ||
      filterWorkflowStatus !== 'ALL' ||
      filterInvoiceMode !== 'ALL' ||
      balanceHealthFilter !== 'ALL',
  );

  const activePrintFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (filterMaterialType !== 'ALL') parts.push(`نوع: ${filterMaterialType}`);
    if (filterQcStatus !== 'ALL') {
      parts.push(`QC: ${MATERIAL_QC_STATUS_CONFIG[filterQcStatus]?.shortLabel || filterQcStatus}`);
    }
    if (filterWorkflowStatus !== 'ALL') parts.push(`وضعیت: ${filterWorkflowStatus}`);
    if (filterInvoiceMode !== 'ALL') {
      parts.push(filterInvoiceMode === 'INVOICED' ? 'دارای فاکتور' : 'بدون فاکتور');
    }
    if (balanceHealthFilter !== 'ALL') {
      const hMap: Record<string, string> = {
        LOW_STOCK: 'کمبود موجودی',
        QUARANTINE: 'در قرنطینه',
        ON_SITE: 'مصالح پای‌کار',
      };
      parts.push(hMap[balanceHealthFilter] || balanceHealthFilter);
    }
    if (searchTerm.trim() !== '') parts.push(`جستجو: «${searchTerm.trim()}»`);
    return parts.join(' / ');
  }, [
    searchTerm,
    filterMaterialType,
    filterQcStatus,
    filterWorkflowStatus,
    filterInvoiceMode,
    balanceHealthFilter,
  ]);

  const materialsWorkspaceInput: MaterialsWorkspaceInput = useMemo(
    () => ({
      project: currentProject,
      balanceRows,
      filteredBalanceRows: filteredBalance,
      projectMrs,
      filteredMrs,
      projectMiv,
      filteredMiv,
      projectMrv,
      projectStocktaking,
      projectCatalog,
      workPermits: projectPermits,
      cbsNodes,
      financialStats,
      qcStats,
      healthStats,
    }),
    [
      currentProject,
      balanceRows,
      filteredBalance,
      projectMrs,
      filteredMrs,
      projectMiv,
      filteredMiv,
      projectMrv,
      projectStocktaking,
      projectCatalog,
      projectPermits,
      cbsNodes,
      financialStats,
      qcStats,
      healthStats,
    ],
  );

  const triggerPrint = (type: string, data?: any) => {
    let nextState: MaterialsPrintModalInitialState;
    switch (type) {
      case 'materials_mrs_single':
        nextState = { kind: 'MRS_SINGLE', targetMrsId: data?.id };
        break;
      case 'materials_miv_single':
        nextState = { kind: 'MIV_SINGLE', targetMivId: data?.id };
        break;
      case 'materials_kardex':
        nextState = { kind: 'KARDEX', targetMaterialKey: data?.key };
        break;
      case 'materials_mrv_single':
        nextState = {
          kind: 'LEDGER_ALL',
          ledgerSubMode: 'MRV_SINGLE',
          targetMrvId: data?.id,
        };
        break;
      case 'materials_stocktaking_single':
        nextState = {
          kind: 'LEDGER_ALL',
          ledgerSubMode: 'STOCKTAKING_SINGLE',
          targetStocktakingId: data?.id,
        };
        break;
      case 'materials_mrs':
        nextState = {
          kind: 'LEDGER_ALL',
          ledgerSubMode: 'MRS_LIST',
          useActiveFilters: true,
        };
        break;
      case 'materials_miv':
        nextState = {
          kind: 'LEDGER_ALL',
          ledgerSubMode: 'MIV_LIST',
          useActiveFilters: true,
        };
        break;
      case 'materials_mrv_list':
        nextState = {
          kind: 'LEDGER_ALL',
          ledgerSubMode: 'MRV_LIST',
        };
        break;
      case 'materials_stocktaking_list':
        nextState = {
          kind: 'LEDGER_ALL',
          ledgerSubMode: 'STOCKTAKING_LIST',
        };
        break;
      case 'materials_wbs_analytics':
        nextState = { kind: 'WBS_ANALYTICS' };
        break;
      case 'materials_balance':
      default:
        nextState = { kind: 'BALANCE', useActiveFilters: true };
        break;
    }
    setPrintModalInitial(nextState);
    setPrintModalOpen(true);
  };

  // --- Form Modal States ---
  const [formModalType, setFormModalType] = useState<'MRS' | 'MIV' | 'MRV' | 'STOCKTAKING' | 'CATALOG' | null>(
    null,
  );
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [formValidationError, setFormValidationError] = useState<string | null>(null);
  const [approvalOrgTab, setApprovalOrgTab] = useState<'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER'>('CONTRACTOR');

  // MRS Form
  const [mrsForm, setMrsForm] = useState<Partial<MrsRecord>>({});
  // MIV Form
  const [mivForm, setMivForm] = useState<Partial<MivRecord>>({});
  // MRV Form
  const [mrvForm, setMrvForm] = useState<Partial<MrvRecord>>({});
  // Stocktaking Form
  const [stockForm, setStockForm] = useState<Partial<StocktakingRecord>>({});
  // Catalog Modal Draft
  const [catalogDraft, setCatalogDraft] = useState<MaterialCatalogSetting[]>([]);

  // --- Open Form Initializers ---
  const openMrsForm = (record?: MrsRecord) => {
    setFormValidationError(null);
    setApprovalOrgTab(
      userOrgType === OrganizationType.CONSULTANT
        ? 'CONSULTANT'
        : userOrgType === OrganizationType.EMPLOYER
          ? 'EMPLOYER'
          : 'CONTRACTOR',
    );
    if (record) {
      setEditingDocId(record.id);
      setMrsForm(JSON.parse(JSON.stringify(record)));
    } else {
      setEditingDocId(null);
      setMrsForm({
        serialNumber: getNextSerial(mrsList, 'MRS'),
        entryDate: new Date().toLocaleDateString('fa-IR'),
        entryTime: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
        storageLocation: 'انبار مرکزی کارگاه',
        supplierName: '',
        driverName: '',
        plateNumber: '',
        vehicleType: '',
        waybillNumber: '',
        weighbridgeNumber: '',
        attachmentNote: '',
        invoiceNumber: '',
        invoiceAmount: 0,
        hasInvoiceVoucher: false,
        isOnSitePayable: false,
        targetWbsCode: '',
        items: [
          {
            id: Math.random().toString(36).slice(2, 11),
            materialType: 'سیمان',
            materialName: '',
            quantity: 0,
            unit: 'کیسه',
            supplier: '',
            qcStatus: 'APPROVED',
            testSheetNo: '',
            batchOrHeatNo: '',
            unitPrice: 0,
            totalPrice: 0,
            wbsCode: '',
          },
        ],
        status: WorkflowStatus.DRAFT,
        contractorExpertApproval: { isApproved: false, comment: '' },
        contractorUnitHeadApproval: { isApproved: false, comment: '' },
        contractorSiteManagerApproval: { isApproved: false, comment: '' },
        consultantExpertApproval: { isApproved: false, comment: '' },
        consultantUnitHeadApproval: { isApproved: false, comment: '' },
        consultantSiteManagerApproval: { isApproved: false, comment: '' },
        employerExpertApproval: { isApproved: false, comment: '' },
        employerUnitHeadApproval: { isApproved: false, comment: '' },
        employerSiteManagerApproval: { isApproved: false, comment: '' },
      });
    }
    setFormModalType('MRS');
  };

  const openMivForm = (record?: MivRecord) => {
    setFormValidationError(null);
    setApprovalOrgTab(
      userOrgType === OrganizationType.CONSULTANT
        ? 'CONSULTANT'
        : userOrgType === OrganizationType.EMPLOYER
          ? 'EMPLOYER'
          : 'CONTRACTOR',
    );
    if (record) {
      setEditingDocId(record.id);
      setMivForm(JSON.parse(JSON.stringify(record)));
    } else {
      setEditingDocId(null);
      const currOrg = currentUser?.orgId ? SystemAdminService.getOrganization(currentUser.orgId) : undefined;
      const reqName = currentUser ? formatUserDisplayFormal(currentUser, currOrg) : '';
      setMivForm({
        serialNumber: getNextSerial(mivList, 'MIV'),
        date: new Date().toLocaleDateString('fa-IR'),
        requestedBy: reqName,
        location: '',
        description: '',
        targetWbsCode: '',
        linkedPermitNumber: '',
        linkedMinuteNumber: '',
        items: [
          {
            id: Math.random().toString(36).slice(2, 11),
            materialName: '',
            materialType: '',
            quantity: 0,
            unit: '',
            wbsCode: '',
            wastageQty: 0,
            remarks: '',
          },
        ],
        status: WorkflowStatus.DRAFT,
        warehouseManagerApproval: { isApproved: false, comment: '' },
        siteManagerApproval: { isApproved: false, comment: '' },
        contractorExpertApproval: { isApproved: false, comment: '' },
        contractorUnitHeadApproval: { isApproved: false, comment: '' },
        contractorSiteManagerApproval: { isApproved: false, comment: '' },
        consultantExpertApproval: { isApproved: false, comment: '' },
        consultantUnitHeadApproval: { isApproved: false, comment: '' },
        consultantSiteManagerApproval: { isApproved: false, comment: '' },
        employerExpertApproval: { isApproved: false, comment: '' },
        employerUnitHeadApproval: { isApproved: false, comment: '' },
        employerSiteManagerApproval: { isApproved: false, comment: '' },
      });
    }
    setFormModalType('MIV');
  };

  const openMrvForm = (record?: MrvRecord) => {
    setFormValidationError(null);
    if (record) {
      setEditingDocId(record.id);
      setMrvForm(JSON.parse(JSON.stringify(record)));
    } else {
      setEditingDocId(null);
      const currOrg = currentUser?.orgId ? SystemAdminService.getOrganization(currentUser.orgId) : undefined;
      setMrvForm({
        serialNumber: getNextSerial(mrvList, 'MRV'),
        date: new Date().toLocaleDateString('fa-IR'),
        returnedBy: currentUser ? formatUserDisplayFormal(currentUser, currOrg) : '',
        sourceLocation: '',
        storageLocation: 'انبار مرکزی کارگاه',
        targetWbsCode: '',
        linkedMivSerial: '',
        reason: '',
        items: [
          {
            id: Math.random().toString(36).slice(2, 11),
            materialName: '',
            materialType: '',
            quantity: 0,
            unit: '',
            wbsCode: '',
            remarks: '',
          },
        ],
        status: WorkflowStatus.DRAFT,
      });
    }
    setFormModalType('MRV');
  };

  const openStocktakingForm = (record?: StocktakingRecord) => {
    setFormValidationError(null);
    if (record) {
      setEditingDocId(record.id);
      setStockForm(JSON.parse(JSON.stringify(record)));
    } else {
      setEditingDocId(null);
      const currOrg = currentUser?.orgId ? SystemAdminService.getOrganization(currentUser.orgId) : undefined;
      const defaultItems: StocktakingItem[] =
        balanceRows.length > 0
          ? balanceRows.map((b) => ({
              id: Math.random().toString(36).slice(2, 11),
              materialType: b.materialType,
              materialName: b.materialName,
              unit: b.unit,
              bookQty: b.remaining,
              countedQty: b.remaining,
              diffQty: 0,
              reason: '',
            }))
          : [
              {
                id: Math.random().toString(36).slice(2, 11),
                materialType: 'سیمان',
                materialName: '',
                unit: 'کیسه',
                bookQty: 0,
                countedQty: 0,
                diffQty: 0,
                reason: '',
              },
            ];
      setStockForm({
        serialNumber: getNextSerial(stocktakingList, 'STK'),
        date: new Date().toLocaleDateString('fa-IR'),
        countManager: currentUser ? formatUserDisplayFormal(currentUser, currOrg) : '',
        storageLocation: 'انبار مرکزی کارگاه',
        description: '',
        items: defaultItems,
        status: WorkflowStatus.DRAFT,
      });
    }
    setFormModalType('STOCKTAKING');
  };

  const openCatalogModal = () => {
    const existingKeys = new Set(projectCatalog.map((c) => c.materialName.trim().toLowerCase()));
    const merged: MaterialCatalogSetting[] = [...projectCatalog];
    balanceRows.forEach((b) => {
      if (!existingKeys.has(b.key)) {
        merged.push({
          id: Math.random().toString(36).slice(2, 11),
          projectId: selectedProjectId,
          materialName: b.materialName,
          materialType: b.materialType,
          unit: b.unit,
          minStockLevel: b.minStockLevel || 0,
          wastageLimitPercent: b.wastageLimitPercent || 5,
          estimatedBoqQty: b.estimatedBoqQty || 0,
          standardUnitPrice: b.weightedAvgPrice || 0,
          onSiteEligible: b.onSiteEligible,
        });
      }
    });
    setCatalogDraft(merged);
    setFormModalType('CATALOG');
  };

  // --- Save Handlers ---
  const handleSaveMrs = (e: React.FormEvent) => {
    e.preventDefault();
    setFormValidationError(null);
    const items = mrsForm.items || [];
    if (items.length === 0 || items.every((i) => !i.materialName?.trim())) {
      setFormValidationError('حداقل یک ردیف مصالح با شرح کامل کالا باید وارد شود.');
      return;
    }
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      if (!it.materialName?.trim() || Number(it.quantity) <= 0 || !it.unit?.trim()) {
        setFormValidationError(`در ردیف ${(idx + 1).toLocaleString('fa-IR')}، شرح کالا، مقدار معتبر (>0) و واحد الزامی است.`);
        return;
      }
    }

    const currUserOrgId = currentUser?.orgId || 'org-contractor';
    const currUserName = currentUser
      ? formatUserDisplayFormal(currentUser, SystemAdminService.getOrganization(currUserOrgId))
      : 'کاربر سیستم';

    if (editingDocId) {
      persistMrs((prev) =>
        prev.map((m) => (m.id === editingDocId ? ({ ...m, ...mrsForm, projectId: selectedProjectId } as MrsRecord) : m)),
      );
      showBanner('قبض ورود مصالح (MRS) با موفقیت ویرایش شد.', 'success');
    } else {
      const newRec: MrsRecord = {
        id: Date.now().toString(),
        projectId: selectedProjectId,
        serialNumber: mrsForm.serialNumber || getNextSerial(mrsList, 'MRS'),
        entryDate: mrsForm.entryDate || new Date().toLocaleDateString('fa-IR'),
        entryTime: mrsForm.entryTime || '',
        storageLocation: mrsForm.storageLocation || 'انبار مرکزی کارگاه',
        driverName: mrsForm.driverName || '',
        plateNumber: mrsForm.plateNumber || '',
        vehicleType: mrsForm.vehicleType || '',
        waybillNumber: mrsForm.waybillNumber,
        weighbridgeNumber: mrsForm.weighbridgeNumber,
        attachmentNote: mrsForm.attachmentNote,
        supplierName: mrsForm.supplierName,
        invoiceNumber: mrsForm.invoiceNumber,
        invoiceAmount: Number(mrsForm.invoiceAmount) || 0,
        hasInvoiceVoucher: !!mrsForm.hasInvoiceVoucher,
        isOnSitePayable: !!mrsForm.isOnSitePayable,
        targetWbsCode: mrsForm.targetWbsCode,
        items: items.map((it) => ({
          ...it,
          quantity: Number(it.quantity) || 0,
          unitPrice: Number(it.unitPrice) || 0,
          totalPrice: Number(it.totalPrice) || (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0),
        })),
        status: WorkflowStatus.DRAFT,
        createdById: currentUser?.id || 'admin',
        ownerOrgId: currUserOrgId,
        currentOrgId: currUserOrgId,
        workflowHistory: [
          {
            id: Math.random().toString(36).slice(2, 11),
            timestamp: Date.now(),
            action: 'CREATE',
            toStatus: WorkflowStatus.DRAFT,
            actorUserId: currentUser?.id || 'admin',
            actorName: currUserName,
            comment: 'ایجاد پیش‌نویس قبض ورود مصالح و نمونه QC',
          },
        ],
        contractorExpertApproval: mrsForm.contractorExpertApproval,
        contractorUnitHeadApproval: mrsForm.contractorUnitHeadApproval,
        contractorSiteManagerApproval: mrsForm.contractorSiteManagerApproval,
        consultantExpertApproval: mrsForm.consultantExpertApproval,
        consultantUnitHeadApproval: mrsForm.consultantUnitHeadApproval,
        consultantSiteManagerApproval: mrsForm.consultantSiteManagerApproval,
        employerExpertApproval: mrsForm.employerExpertApproval,
        employerUnitHeadApproval: mrsForm.employerUnitHeadApproval,
        employerSiteManagerApproval: mrsForm.employerSiteManagerApproval,
      };
      persistMrs((prev) => [newRec, ...prev]);
      showBanner(`قبض ورود مصالح ${newRec.serialNumber} ثبت شد.`, 'success');
    }
    setFormModalType(null);
  };

  const handleSaveMiv = (e: React.FormEvent) => {
    e.preventDefault();
    setFormValidationError(null);
    const items = mivForm.items || [];
    if (items.length === 0 || items.every((i) => !i.materialName?.trim())) {
      setFormValidationError('حداقل یک ردیف کالای مصرفی باید انتخاب شود.');
      return;
    }

    // Strict QC-Gate & Approved Stock validation
    const requestedTotalsByMat = new Map<string, number>();
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      if (!it.materialName?.trim() || Number(it.quantity) <= 0) {
        setFormValidationError(`در ردیف ${(idx + 1).toLocaleString('fa-IR')}، انتخاب کالا و مقدار خروجی (>0) الزامی است.`);
        return;
      }
      const key = it.materialName.trim().toLowerCase();
      requestedTotalsByMat.set(key, (requestedTotalsByMat.get(key) || 0) + (Number(it.quantity) || 0));
    }

    // Check against QC-approved free stock (subtracting pending MIV drafts, adding back this MIV's previous qty if editing)
    const oldNonRejectedMiv =
      editingDocId ? projectMiv.find((m) => m.id === editingDocId && !isDocRejected(m)) : undefined;

    for (const [key, reqQty] of requestedTotalsByMat.entries()) {
      const stockRow = balanceByName.get(key);
      const oldQtyInThisDoc =
        oldNonRejectedMiv?.items
          ?.filter((x) => x.materialName.trim().toLowerCase() === key)
          .reduce((s, x) => s + (Number(x.quantity) || 0), 0) || 0;
      const availableApproved = Math.max(
        0,
        (stockRow?.remaining || 0) - (stockRow?.pendingMivOut || 0) + oldQtyInThisDoc,
      );
      if (reqQty > availableApproved) {
        const qInfo =
          stockRow && stockRow.quarantineIn > 0
            ? ` (توجه: ${stockRow.quarantineIn.toLocaleString('fa-IR')} ${stockRow.unit} در قرنطینه آزمایشگاه است و تا تایید QC قابل خروج نیست)`
            : '';
        setFormValidationError(
          `خطای قفل QC و موجودی انبار: مقدار درخواستی برای «${stockRow?.materialName || key}» (${reqQty.toLocaleString('fa-IR')}) بیشتر از موجودی آزاد قابل برداشت (${availableApproved.toLocaleString('fa-IR')} ${stockRow?.unit || ''}) است.${qInfo}`,
        );
        return;
      }
    }

    const currUserOrgId = currentUser?.orgId || 'org-contractor';
    const currUserName = currentUser
      ? formatUserDisplayFormal(currentUser, SystemAdminService.getOrganization(currUserOrgId))
      : 'کاربر سیستم';

    const enrichedItems = items.map((it) => {
      const stock = balanceByName.get((it.materialName || '').trim().toLowerCase());
      return {
        ...it,
        quantity: Number(it.quantity) || 0,
        wastageQty: Number(it.wastageQty) || 0,
        unitPrice: stock?.weightedAvgPrice || it.unitPrice || 0,
      };
    });

    if (editingDocId) {
      persistMiv((prev) =>
        prev.map((m) =>
          m.id === editingDocId ? ({ ...m, ...mivForm, items: enrichedItems, projectId: selectedProjectId } as MivRecord) : m,
        ),
      );
      showBanner('حواله خروج مصالح (MIV) با موفقیت ویرایش شد.', 'success');
    } else {
      const newRec: MivRecord = {
        id: Date.now().toString(),
        projectId: selectedProjectId,
        serialNumber: mivForm.serialNumber || getNextSerial(mivList, 'MIV'),
        date: mivForm.date || new Date().toLocaleDateString('fa-IR'),
        requestedBy: mivForm.requestedBy || currUserName,
        location: mivForm.location || 'کارگاه',
        description: mivForm.description || '',
        targetWbsCode: mivForm.targetWbsCode,
        linkedPermitNumber: mivForm.linkedPermitNumber,
        linkedMinuteNumber: mivForm.linkedMinuteNumber,
        items: enrichedItems,
        warehouseManagerApproval: mivForm.warehouseManagerApproval || { isApproved: false, comment: '' },
        siteManagerApproval: mivForm.siteManagerApproval || { isApproved: false, comment: '' },
        contractorExpertApproval: mivForm.contractorExpertApproval,
        contractorUnitHeadApproval: mivForm.contractorUnitHeadApproval,
        contractorSiteManagerApproval: mivForm.contractorSiteManagerApproval,
        consultantExpertApproval: mivForm.consultantExpertApproval,
        consultantUnitHeadApproval: mivForm.consultantUnitHeadApproval,
        consultantSiteManagerApproval: mivForm.consultantSiteManagerApproval,
        employerExpertApproval: mivForm.employerExpertApproval,
        employerUnitHeadApproval: mivForm.employerUnitHeadApproval,
        employerSiteManagerApproval: mivForm.employerSiteManagerApproval,
        status: WorkflowStatus.DRAFT,
        createdById: currentUser?.id || 'admin',
        ownerOrgId: currUserOrgId,
        currentOrgId: currUserOrgId,
        workflowHistory: [
          {
            id: Math.random().toString(36).slice(2, 11),
            timestamp: Date.now(),
            action: 'CREATE',
            toStatus: WorkflowStatus.DRAFT,
            actorUserId: currentUser?.id || 'admin',
            actorName: currUserName,
            comment: 'ایجاد پیش‌نویس حواله خروج مصالح',
          },
        ],
      };
      persistMiv((prev) => [newRec, ...prev]);
      showBanner(`حواله خروج مصالح ${newRec.serialNumber} ثبت شد.`, 'success');
    }
    setFormModalType(null);
  };

  const handleSaveMrv = (e: React.FormEvent) => {
    e.preventDefault();
    setFormValidationError(null);
    const items = mrvForm.items || [];
    if (items.length === 0 || items.some((i) => !i.materialName?.trim() || Number(i.quantity) <= 0)) {
      setFormValidationError('تمامی ردیف‌های برگشتی باید دارای کالا و مقدار معتبر (>0) باشند.');
      return;
    }
    const currUserOrgId = currentUser?.orgId || 'org-contractor';
    const currUserName = currentUser
      ? formatUserDisplayFormal(currentUser, SystemAdminService.getOrganization(currUserOrgId))
      : 'کاربر سیستم';

    if (editingDocId) {
      persistMrv((prev) =>
        prev.map((m) => (m.id === editingDocId ? ({ ...m, ...mrvForm, projectId: selectedProjectId } as MrvRecord) : m)),
      );
      showBanner('برگ برگشت از مصرف (MRV) ویرایش شد.', 'success');
    } else {
      const newRec: MrvRecord = {
        id: Date.now().toString(),
        projectId: selectedProjectId,
        serialNumber: mrvForm.serialNumber || getNextSerial(mrvList, 'MRV'),
        date: mrvForm.date || new Date().toLocaleDateString('fa-IR'),
        returnedBy: mrvForm.returnedBy || currUserName,
        sourceLocation: mrvForm.sourceLocation || '',
        storageLocation: mrvForm.storageLocation || 'انبار مرکزی کارگاه',
        targetWbsCode: mrvForm.targetWbsCode,
        linkedMivSerial: mrvForm.linkedMivSerial,
        reason: mrvForm.reason,
        items,
        status: WorkflowStatus.DRAFT,
        createdById: currentUser?.id || 'admin',
        ownerOrgId: currUserOrgId,
        currentOrgId: currUserOrgId,
        workflowHistory: [
          {
            id: Math.random().toString(36).slice(2, 11),
            timestamp: Date.now(),
            action: 'CREATE',
            toStatus: WorkflowStatus.DRAFT,
            actorUserId: currentUser?.id || 'admin',
            actorName: currUserName,
            comment: 'ایجاد برگ برگشت مصالح مازاد به انبار (MRV)',
          },
        ],
      };
      persistMrv((prev) => [newRec, ...prev]);
      showBanner(`برگ برگشت مصالح ${newRec.serialNumber} ثبت شد.`, 'success');
    }
    setFormModalType(null);
  };

  const handleSaveStocktaking = (e: React.FormEvent) => {
    e.preventDefault();
    setFormValidationError(null);
    const items = (stockForm.items || []).filter((i) => i.materialName?.trim());
    if (items.length === 0) {
      setFormValidationError('حداقل یک قلم برای انبارگردانی ثبت کنید.');
      return;
    }
    const normalizedItems = items.map((it) => {
      const book = Number(it.bookQty) || 0;
      const counted = Number(it.countedQty) || 0;
      return {
        ...it,
        bookQty: book,
        countedQty: counted,
        diffQty: Math.round((counted - book) * 1000) / 1000,
      };
    });

    const currUserOrgId = currentUser?.orgId || 'org-contractor';
    const currUserName = currentUser
      ? formatUserDisplayFormal(currentUser, SystemAdminService.getOrganization(currUserOrgId))
      : 'کاربر سیستم';

    if (editingDocId) {
      persistStocktaking((prev) =>
        prev.map((s) =>
          s.id === editingDocId
            ? ({ ...s, ...stockForm, items: normalizedItems, projectId: selectedProjectId } as StocktakingRecord)
            : s,
        ),
      );
      showBanner('صورت‌جلسه انبارگردانی ویرایش شد.', 'success');
    } else {
      const newRec: StocktakingRecord = {
        id: Date.now().toString(),
        projectId: selectedProjectId,
        serialNumber: stockForm.serialNumber || getNextSerial(stocktakingList, 'STK'),
        date: stockForm.date || new Date().toLocaleDateString('fa-IR'),
        countManager: stockForm.countManager || currUserName,
        storageLocation: stockForm.storageLocation || 'انبار مرکزی کارگاه',
        description: stockForm.description,
        items: normalizedItems,
        status: WorkflowStatus.DRAFT,
        createdById: currentUser?.id || 'admin',
        ownerOrgId: currUserOrgId,
        currentOrgId: currUserOrgId,
        workflowHistory: [
          {
            id: Math.random().toString(36).slice(2, 11),
            timestamp: Date.now(),
            action: 'CREATE',
            toStatus: WorkflowStatus.DRAFT,
            actorUserId: currentUser?.id || 'admin',
            actorName: currUserName,
            comment: 'ثبت صورت‌جلسه شمارش فیزیکی و تعدیل انبار',
          },
        ],
      };
      persistStocktaking((prev) => [newRec, ...prev]);
      showBanner(`سند انبارگردانی ${newRec.serialNumber} ثبت شد.`, 'success');
    }
    setFormModalType(null);
  };

  const handleSaveCatalog = () => {
    const clean = catalogDraft.filter((c) => c.materialName?.trim());
    const others = catalogSettings.filter((c) => c.projectId !== selectedProjectId);
    persistCatalog([...others, ...clean.map((c) => ({ ...c, projectId: selectedProjectId }))]);
    setFormModalType(null);
    showBanner('تنظیمات آستانه هشدار، پرت مجاز و برآورد مصالح ذخیره شد.', 'success');
  };

  // --- Excel Export ---
  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const balanceSheetData = balanceRows.map((r, i) => ({
      'ردیف': i + 1,
      'نوع مصالح': r.materialType,
      'نام کالا / مصالح': r.materialName,
      'واحد': r.unit,
      'وارده تاییدشده QC': r.approvedIn,
      'در انتظار آزمایشگاه (قرنطینه)': r.quarantineIn,
      'مردود کیفی': r.rejectedIn,
      'صادره مصرفی (MIV)': r.totalOut,
      'برگشت از مصرف (MRV)': r.totalReturned,
      'تعدیل انبارگردانی': r.stocktakingNet,
      'موجودی آزاد قابل برداشت': r.remaining,
      'نقطه سفارش (Min Stock)': r.minStockLevel,
      'پرت مصرف‌شده': r.wastageQty,
      'بهای میانگین موزون (ریال)': r.weightedAvgPrice,
      'ارزش ریالی موجودی فعلی': r.inventoryValue,
      'وضعیت سلامت': r.healthStatus,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(balanceSheetData), 'تراز و ارزش انبار');

    const mrsSheetData: any[] = [];
    projectMrs.forEach((rec) => {
      (rec.items || []).forEach((it) => {
        mrsSheetData.push({
          'سریال قبض': rec.serialNumber,
          'تاریخ ورود': rec.entryDate,
          'فروشنده/تامین': it.supplier || rec.supplierName || '',
          'شماره بارنامه': rec.waybillNumber || '',
          'شماره فاکتور': rec.invoiceNumber || '',
          'نوع مصالح': it.materialType,
          'شرح کالا': it.materialName,
          'مقدار': it.quantity,
          'واحد': it.unit,
          'وضعیت QC': MATERIAL_QC_STATUS_CONFIG[it.qcStatus || 'APPROVED']?.shortLabel || '',
          'شیت آزمایش': it.testSheetNo || '',
          'بهای واحد': it.unitPrice || 0,
          'مبلغ کل': it.totalPrice || 0,
          'کد WBS': it.wbsCode || rec.targetWbsCode || '',
          'وضعیت گردش کار': WorkflowService.getStatusLabel(rec),
        });
      });
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mrsSheetData), 'قبوض ورود MRS');

    const mivSheetData: any[] = [];
    projectMiv.forEach((rec) => {
      (rec.items || []).forEach((it) => {
        mivSheetData.push({
          'شماره حواله': rec.serialNumber,
          'تاریخ': rec.date,
          'تحویل‌گیرنده': rec.requestedBy,
          'محل مصرف': rec.location,
          'مجوز کار PTW': rec.linkedPermitNumber || '',
          'شرح کالا': it.materialName,
          'مقدار خروج': it.quantity,
          'واحد': it.unit,
          'پرت': it.wastageQty || 0,
          'کد WBS': it.wbsCode || rec.targetWbsCode || '',
          'وضعیت گردش کار': WorkflowService.getStatusLabel(rec),
        });
      });
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mivSheetData), 'حواله‌های خروج MIV');

    const kardexSheetData: any[] = [];
    balanceRows.forEach((b) => {
      b.kardex.forEach((k) => {
        kardexSheetData.push({
          'کالا': b.materialName,
          'تاریخ': k.date,
          'نوع سند': k.docType,
          'شماره سند': k.serialNumber,
          'طرف حساب / محل': k.partyOrLocation,
          'کد WBS': k.wbsCode || '',
          'تغییر (+/-)': k.deltaQty,
          'مانده لحظه‌ای': k.runningBalance,
          'واحد': k.unit,
          'وضعیت': k.statusLabel,
        });
      });
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kardexSheetData), 'کاردکس گردش کامل');

    XLSX.writeFile(wb, `Materials_Control_${currentProject?.title || 'Project'}.xlsx`);
    showBanner('فایل اکسل جامع کنترل مصالح و کاردکس دانلود شد.', 'success');
  };

  // --- Workflow Action Button Helper on Cards/Rows ---
  const renderWorkflowControls = (
    item: any,
    onEditClick: () => void,
    onDeleteClick: () => void,
    onPrintClick?: () => void,
    printTitle?: string,
  ) => {
    const st = WorkflowService.getStatus(item);
    const isFrozen = !!item?.isFinalFrozen;

    // Comprehensive per-document delete eligibility:
    // - SYSTEM_ADMIN can always delete any document
    // - WorkflowService.canDelete handles org authorities, assignees & module permissions
    // - Any creator / same-org user / user with Technical Office delete permission can delete DRAFT or REJECTED documents
    const isSysAdmin = currentUser?.role === 'SYSTEM_ADMIN';
    const wfCanDelete = currentUser ? WorkflowService.canDelete(item, currentUser) : true;
    const isCreator =
      !currentUser ||
      !item?.createdById ||
      item.createdById === currentUser.id;
    const isSameOrg =
      !currentUser?.orgId ||
      !item?.ownerOrgId ||
      item.ownerOrgId === currentUser.orgId ||
      item.currentOrgId === currentUser.orgId;
    const hasModuleDeletePerm = currentUser
      ? SystemAdminService.checkPermission(currentUser.id, ModuleId.TECHNICAL_OFFICE, 'delete')
      : true;
    const isEditableStage = st === WorkflowStatus.DRAFT || st === WorkflowStatus.REJECTED;
    const canDeleteDoc =
      propCanDelete === false && !isSysAdmin
        ? false
        : isSysAdmin ||
          wfCanDelete ||
          (!isFrozen && isEditableStage && (isCreator || isSameOrg || canDelete || hasModuleDeletePerm));

    return (
      <div className="flex flex-col items-end justify-center gap-1.5" onClick={(e) => e.stopPropagation()}>
        <WorkflowActionToolbar
          item={item}
          currentUser={currentUser}
          userOrgType={userOrgType}
          onAction={(targetItem, act) => triggerWorkflowAction(targetItem, act)}
        />
        <div className="flex items-center justify-end gap-1">
          {onPrintClick && (
            <button
              type="button"
              onClick={onPrintClick}
              className="p-1.5 rounded-lg bg-stone-900 text-[#ffc745] hover:bg-stone-800 transition-colors cursor-pointer"
              title={printTitle || 'چاپ رسمی سند'}
            >
              <Printer size={14} />
            </button>
          )}
          <button
            type="button"
            onClick={() => triggerHistory(item)}
            className="p-1.5 rounded-lg bg-stone-50 hover:bg-stone-100 border border-stone-200 text-stone-600 transition-colors cursor-pointer"
            title="تاریخچه گردش کار"
          >
            <ScrollText size={14} />
          </button>
          {canEdit && !isFrozen && isEditableStage && (
            <button
              type="button"
              onClick={onEditClick}
              className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-700 transition-colors cursor-pointer"
              title="ویرایش سند"
            >
              <Edit3 size={14} />
            </button>
          )}
          {canDeleteDoc && (
            <button
              type="button"
              onClick={onDeleteClick}
              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-600 hover:text-white border border-rose-200 text-rose-600 transition-colors cursor-pointer"
              title="حذف سند"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>
    );
  };

  // --- Approval Panel Renderer (Compact Organization Tabbed View) ---
  const renderOrgApprovalPanel = (
    docForm: any,
    onUpdateRole: (roleId: string, field: 'isApproved' | 'comment', value: any) => void,
  ) => {
    const orgGroups = [
      {
        key: 'CONTRACTOR' as const,
        orgName: 'سازمان پیمانکار',
        accent: 'border-amber-200 bg-amber-50/50 text-amber-900',
        roles: [
          { id: 'contractorExpert', label: 'کارشناس دفتر فنی / انبار', desc: 'انطباق مشخصات کالا با صورت بارنامه' },
          { id: 'contractorUnitHead', label: 'سرپرست واحد / رئیس دفتر فنی', desc: 'کنترل رسته فنی و تایید موجودی' },
          { id: 'contractorSiteManager', label: 'سرپرست کارگاه / مدیر پروژه پیمانکار', desc: 'تایید نهایی لجستیک و استقرار در کارگاه' },
        ],
      },
      {
        key: 'CONSULTANT' as const,
        orgName: 'دستگاه نظارت / مشاور',
        accent: 'border-emerald-200 bg-emerald-50/50 text-emerald-900',
        roles: [
          { id: 'consultantExpert', label: 'کارشناس / مهندس ناظر مقیم', desc: 'بررسی گواهی آزمایشگاه و کنترل کیفی' },
          { id: 'consultantUnitHead', label: 'سرپرست واحد / گروه نظارت', desc: 'صحت‌سنجی فنی آزمون‌ها و مقادیر' },
          { id: 'consultantSiteManager', label: 'رئیس دستگاه نظارت / مدیر پروژه مشاور', desc: 'تایید مجاز بودن مصرف در پروژه' },
        ],
      },
      {
        key: 'EMPLOYER' as const,
        orgName: 'کارفرما / مجری طرح',
        accent: 'border-purple-200 bg-purple-50/50 text-purple-900',
        roles: [
          { id: 'employerExpert', label: 'کارشناس فنی / مالی کارفرما', desc: 'کنترل فاکتورها و مستندات خرید' },
          { id: 'employerUnitHead', label: 'سرپرست واحد / مدیر گروه کارفرما', desc: 'تطبیق با سقف بودجه مصوب' },
          { id: 'employerSiteManager', label: 'مدیر پروژه کارفرما / نماینده مجری طرح', desc: 'ابلاغ قطعی پذیرش سند' },
        ],
      },
    ];

    const activeGroup = orgGroups.find((g) => g.key === approvalOrgTab) || orgGroups[0];

    return (
      <div className="bg-[#faf8f4] border border-[#e5ded0] rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5ded0] pb-2.5">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-amber-600" />
            <span className="text-xs font-black text-stone-800">پنل تاییدات سازمانی (۹ رده سه‌گانه)</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {orgGroups.map((g) => {
              const countApproved = g.roles.filter(
                (r) => !!(docForm?.[`${r.id}Approval`] as ApprovalDetail | undefined)?.isApproved,
              ).length;
              return (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => setApprovalOrgTab(g.key)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black border transition-all flex items-center gap-1.5 ${
                    approvalOrgTab === g.key
                      ? 'bg-stone-900 text-[#ffc745] border-stone-900 shadow-xs'
                      : 'bg-white text-stone-600 border-[#e5ded0] hover:bg-stone-50'
                  }`}
                >
                  <span>{g.orgName}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] ${
                      countApproved > 0 ? 'bg-emerald-500 text-white' : 'bg-stone-200 text-stone-700'
                    }`}
                  >
                    {countApproved.toLocaleString('fa-IR')}/۳
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {activeGroup.roles.map((role) => {
            const key = `${role.id}Approval`;
            const data: ApprovalDetail = docForm?.[key] || { isApproved: false, comment: '' };
            const isAllowed = canUserApproveMaterialRole(role.id);
            const showYourRoleTag = isAllowed && currentUser?.role !== 'SYSTEM_ADMIN';
            return (
              <div
                key={role.id}
                className={`p-3 rounded-xl border transition-all ${
                  data.isApproved
                    ? 'bg-emerald-50/70 border-emerald-200'
                    : showYourRoleTag
                      ? 'bg-white border-amber-300 ring-1 ring-amber-300/60'
                      : 'bg-white border-[#e5ded0]'
                } ${!isAllowed ? 'opacity-65' : ''}`}
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-black text-stone-800">{role.label}</span>
                      {showYourRoleTag && (
                        <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[9px] font-black">
                          نقش شما
                        </span>
                      )}
                    </div>
                    <div className="text-[9px] text-stone-400 font-bold mt-0.5">{role.desc}</div>
                  </div>
                  <label
                    className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border border-[#e5ded0] text-[10px] font-black select-none shrink-0 ${
                      !isAllowed ? 'cursor-not-allowed bg-stone-100 text-stone-400' : 'cursor-pointer bg-[#faf8f4] text-stone-800'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!isAllowed}
                      checked={!!data.isApproved}
                      onChange={(e) => onUpdateRole(role.id, 'isApproved', e.target.checked)}
                      className="w-3.5 h-3.5 accent-emerald-600"
                    />
                    تایید
                  </label>
                </div>
                <input
                  type="text"
                  disabled={!isAllowed}
                  value={data.comment || ''}
                  onChange={(e) => onUpdateRole(role.id, 'comment', e.target.value)}
                  placeholder="دیدگاه یا شرط فنی..."
                  className="w-full px-2.5 py-1.5 text-[10px] font-bold bg-[#faf8f4] border border-[#e5ded0] rounded-lg outline-none focus:border-amber-500 disabled:bg-stone-100"
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 text-right" dir="rtl">
      {/* Top Integrated Header */}
      <div className="bg-white rounded-[2rem] border border-[#e5ded0] p-6 shadow-xs flex flex-col xl:flex-row items-start xl:items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-stone-900 text-[#ffc745] flex items-center justify-center shadow-lg shrink-0">
            <Warehouse size={28} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-black text-stone-900 tracking-tight">
                سامانه یکپارچه کنترل مصالح، کیفیت و کاردکس انبار
              </h2>
              <span className="px-2.5 py-0.5 rounded-lg bg-[#faf8f4] border border-[#e5ded0] text-[10px] font-black text-amber-700">
                QC-Gated Inventory
              </span>
            </div>
            <p className="text-xs font-bold text-stone-500 mt-1">
              {currentProject?.title || 'پروژه فعال'} — کنترل ورود (MRS)، قفل آزمایشگاه، حواله مصرف (MIV)، برگشتی (MRV) و انبارگردانی
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full xl:w-auto justify-end">
          {showProjectSelector && projects.length > 0 && (
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="px-3 py-2.5 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-black text-stone-800 outline-none focus:border-amber-500"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={openCatalogModal}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#faf8f4] hover:bg-stone-100 border border-[#e5ded0] text-stone-700 text-xs font-black transition-all"
            title="تعریف نقطه سفارش، پرت مجاز و بهای معیار مصالح"
          >
            <Sliders size={15} className="text-amber-600" />
            <span>آستانه و کاتالوگ مصالح</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-black transition-all"
          >
            <FileSpreadsheet size={15} />
            <span>خروجی اکسل جامع</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeSubTab === 'MRS') triggerPrint('materials_mrs', filteredMrs);
              else if (activeSubTab === 'MIV') triggerPrint('materials_miv', filteredMiv);
              else if (activeSubTab === 'MRV_STOCK') {
                triggerPrint(extraDocMode === 'MRV' ? 'materials_mrv_list' : 'materials_stocktaking_list');
              } else triggerPrint('materials_balance', filteredBalance);
            }}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 border border-stone-200 text-stone-800 text-xs font-black transition-all"
          >
            <Printer size={15} />
            <span>چاپ رسمی و گزارشات</span>
          </button>
          {canCreate && activeSubTab !== 'BALANCE' && (
            <button
              type="button"
              onClick={() => {
                if (activeSubTab === 'MRS') openMrsForm();
                else if (activeSubTab === 'MIV') openMivForm();
                else if (extraDocMode === 'MRV') openMrvForm();
                else openStocktakingForm();
              }}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#ffc745] hover:bg-amber-400 text-stone-950 text-xs font-black shadow-xs transition-all active:scale-95"
            >
              <Plus size={16} />
              <span>
                {activeSubTab === 'MRS'
                  ? 'ثبت قبض ورود (MRS)'
                  : activeSubTab === 'MIV'
                    ? 'صدور حواله خروج (MIV)'
                    : extraDocMode === 'MRV'
                      ? 'ثبت برگشت مصالح (MRV)'
                      : 'ثبت انبارگردانی جدید'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {bannerNotice && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-black animate-fadeIn ${
            bannerNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : bannerNotice.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {bannerNotice.type === 'success' ? (
              <CheckCircle2 size={16} />
            ) : (
              <AlertTriangle size={16} />
            )}
            <span>{bannerNotice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerNotice(null)}
            className="p-1 hover:bg-black/5 rounded-lg"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* 4-Card Analytical KPI Dashboard (Homogeneous & Financial Metrics) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1: Financial Value & Invoice Split */}
        <div className="bg-white rounded-2xl border border-[#e5ded0] p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-stone-500">ارزش کل مصالح وارده و موجودی فعلی</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center">
              <DollarSign size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-lg font-black text-stone-900 tabular-nums">
              {Math.round(financialStats.totalInventoryValue).toLocaleString('fa-IR')}{' '}
              <span className="text-[10px] font-bold text-stone-400">ریال ارزش موجودی انبار</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px] font-bold text-stone-500">
              <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-100">
                با فاکتور: {Math.round(financialStats.invoicedInboundValue).toLocaleString('fa-IR')}
              </span>
              <span className="text-stone-600 bg-stone-100 px-2 py-0.5 rounded-md">
                پای‌کار: {Math.round(financialStats.totalOnSiteRemainingValue).toLocaleString('fa-IR')}
              </span>
            </div>
          </div>
        </div>

        {/* KPI 2: Quality Control Gate */}
        <div className="bg-white rounded-2xl border border-[#e5ded0] p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-stone-500">وضعیت کنترل کیفیت (QC Gate)</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center">
              <ShieldCheck size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-lg font-black text-emerald-700 tabular-nums">
              {(qcStats.approvedQcCount + qcStats.conditionalQcCount).toLocaleString('fa-IR')}{' '}
              <span className="text-[11px] font-bold text-stone-500">پارت مجاز به مصرف</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px] font-bold">
              <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200">
                قرنطینه آزمایشگاه: {qcStats.pendingLabQcCount.toLocaleString('fa-IR')}
              </span>
              {qcStats.rejectedQcCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                  مردود: {qcStats.rejectedQcCount.toLocaleString('fa-IR')}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* KPI 3: Stock Health & Reorder Alerts */}
        <div className="bg-white rounded-2xl border border-[#e5ded0] p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-stone-500">سلامت انبار و نقطه سفارش</span>
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center ${
                healthStats.lowStockCount + healthStats.outOfStockCount > 0
                  ? 'bg-rose-50 text-rose-600 border-rose-200'
                  : 'bg-stone-100 text-stone-700 border-stone-200'
              }`}
            >
              <PackageCheck size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-lg font-black text-stone-900 tabular-nums">
              {healthStats.totalItemsCount.toLocaleString('fa-IR')}{' '}
              <span className="text-[11px] font-bold text-stone-500">قلم تعریف‌شده در انبار</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px] font-bold">
              <span
                className={`px-2 py-0.5 rounded-md border ${
                  healthStats.lowStockCount > 0
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-stone-50 text-stone-500 border-stone-200'
                }`}
              >
                زیر نقطه سفارش: {healthStats.lowStockCount.toLocaleString('fa-IR')}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md border ${
                  healthStats.outOfStockCount > 0
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-stone-50 text-stone-500 border-stone-200'
                }`}
              >
                اتمام موجودی: {healthStats.outOfStockCount.toLocaleString('fa-IR')}
              </span>
            </div>
          </div>
        </div>

        {/* KPI 4: Operations & Return/Audit Activity */}
        <div className="bg-white rounded-2xl border border-[#e5ded0] p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-stone-500">تراکنش‌های کارگاه و انبارگردانی</span>
            <div className="w-9 h-9 rounded-xl bg-stone-900 text-[#ffc745] flex items-center justify-center">
              <ClipboardList size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-lg font-black text-stone-900 tabular-nums">
              {(projectMrs.length + projectMiv.length).toLocaleString('fa-IR')}{' '}
              <span className="text-[11px] font-bold text-stone-500">سند ورود و خروج فعال</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px] font-bold text-stone-600">
              <span className="px-2 py-0.5 rounded-md bg-[#faf8f4] border border-[#e5ded0]">
                برگشت MRV: {healthStats.mrvCount.toLocaleString('fa-IR')}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#faf8f4] border border-[#e5ded0]">
                انبارگردانی: {healthStats.stocktakingCount.toLocaleString('fa-IR')}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Subtabs & Smart Filter Strip */}
      <div className="bg-white rounded-[2rem] border border-[#e5ded0] p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#ece5d8] pb-4">
          <div className="flex flex-wrap bg-[#faf8f4] p-1.5 rounded-2xl border border-[#e5ded0] gap-1.5">
            {[
              { id: 'MRS' as const, label: 'قبوض ورود (MRS) و کنترل کیفیت', count: projectMrs.length, icon: <Truck size={15} /> },
              { id: 'MIV' as const, label: 'حواله‌های خروج و مصرف (MIV)', count: projectMiv.length, icon: <ArrowLeftRight size={15} /> },
              {
                id: 'MRV_STOCK' as const,
                label: 'برگشتی از مصرف (MRV) و انبارگردانی',
                count: projectMrv.length + projectStocktaking.length,
                icon: <RotateCcw size={15} />,
              },
              { id: 'BALANCE' as const, label: 'تراز انبار، ارزش و کاردکس', count: balanceRows.length, icon: <Layers size={15} /> },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all ${
                  activeSubTab === tab.id
                    ? 'bg-stone-900 text-[#ffc745] shadow-sm'
                    : 'text-stone-600 hover:bg-white hover:text-stone-900'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] ${
                    activeSubTab === tab.id ? 'bg-white/15 text-white' : 'bg-stone-200 text-stone-700'
                  }`}
                >
                  {tab.count.toLocaleString('fa-IR')}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px]">
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="جستجو سریال، مصالح، تامین‌کننده، WBS..."
                className="w-full pr-9 pl-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
              />
            </div>

            <select
              value={filterMaterialType}
              onChange={(e) => setFilterMaterialType(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold text-stone-700 outline-none"
            >
              <option value="ALL">همه انواع مصالح</option>
              {MATERIAL_TYPES_SUGGESTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            {activeSubTab === 'MRS' && (
              <>
                <select
                  value={filterQcStatus}
                  onChange={(e) => setFilterQcStatus(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold text-stone-700 outline-none"
                >
                  <option value="ALL">همه وضعیت‌های QC</option>
                  <option value="APPROVED">تایید کیفی</option>
                  <option value="CONDITIONAL">تایید مشروط</option>
                  <option value="PENDING_LAB">قرنطینه آزمایشگاه</option>
                  <option value="REJECTED">مردود کیفی</option>
                </select>
                <select
                  value={filterInvoiceMode}
                  onChange={(e) => setFilterInvoiceMode(e.target.value as any)}
                  className="px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold text-stone-700 outline-none"
                >
                  <option value="ALL">همه اسناد مالی</option>
                  <option value="INVOICED">دارای فاکتور رسمی</option>
                  <option value="NO_INVOICE">بدون ضمیمه فاکتور</option>
                </select>
              </>
            )}

            {(activeSubTab === 'MRS' || activeSubTab === 'MIV') && (
              <select
                value={filterWorkflowStatus}
                onChange={(e) => setFilterWorkflowStatus(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold text-stone-700 outline-none"
              >
                <option value="ALL">همه وضعیت‌های گردش کار</option>
                <option value={WorkflowStatus.DRAFT}>پیش‌نویس</option>
                <option value={WorkflowStatus.IN_REVIEW}>در بررسی پیمانکار</option>
                <option value={WorkflowStatus.APPROVED_INTERNAL}>تایید داخلی</option>
                <option value={WorkflowStatus.SENT_TO_CONSULTANT}>ارسال به مشاور</option>
                <option value={WorkflowStatus.APPROVED_BY_CONSULTANT}>تایید مشاور</option>
                <option value={WorkflowStatus.APPROVED_BY_EMPLOYER}>تایید نهایی</option>
                <option value={WorkflowStatus.REJECTED}>عودت / رد</option>
              </select>
            )}

            {activeSubTab === 'BALANCE' && (
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'ALL' as const, label: 'همه اقلام' },
                  { id: 'LOW_STOCK' as const, label: 'کمبود / زیر نقطه سفارش' },
                  { id: 'QUARANTINE' as const, label: 'دارای محموله قرنطینه' },
                  { id: 'ON_SITE' as const, label: 'مصالح پای‌کار' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setBalanceHealthFilter(f.id)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-black border transition-all ${
                      balanceHealthFilter === f.id
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-[#faf8f4] text-stone-600 border-[#e5ded0] hover:bg-stone-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* --- SUBTAB 1: MRS LIST --- */}
        {activeSubTab === 'MRS' && (
          <div className="space-y-3">
            {filteredMrs.length === 0 ? (
              <div className="py-16 text-center text-stone-400">
                <Truck size={44} className="mx-auto mb-3 opacity-25" />
                <p className="text-sm font-black">هیچ قبض ورود مصالحی (MRS) با فیلتر فعلی یافت نشد</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[#e5ded0]">
                <table className="w-full text-right border-collapse">
                  <thead className="bg-[#faf8f4] text-stone-600 text-[11px] font-black border-b border-[#e5ded0]">
                    <tr>
                      <th className="p-3.5 text-center w-12">ردیف</th>
                      <th className="p-3.5">سریال و تاریخ</th>
                      <th className="p-3.5">اقلام و وضعیت QC</th>
                      <th className="p-3.5">حمل، بارنامه و تامین‌کننده</th>
                      <th className="p-3.5 text-center">مبلغ و مدارک مالی</th>
                      <th className="p-3.5 text-center">وضعیت سند</th>
                      <th className="p-3.5 text-left">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ece5d8] text-xs">
                    {filteredMrs.map((rec, idx) => {
                      const docTotalValue = (rec.items || []).reduce(
                        (s, it) => s + (Number(it.totalPrice) || (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0)),
                        0,
                      );
                      const isHighlighted = highlightedRecordId === rec.id;
                      const isUnread = Boolean(unreadRecordIds?.has(String(rec.id)));
                      return (
                        <tr
                          key={rec.id}
                          id={`record-${rec.id}`}
                          onClick={() => onRecordClick?.(rec.id)}
                          className={`transition-colors cursor-pointer ${
                            isHighlighted
                              ? 'bg-amber-100/70 ring-2 ring-amber-400'
                              : isUnread
                                ? 'bg-amber-50/70 hover:bg-amber-100/50'
                                : 'hover:bg-[#faf8f4]/70'
                          }`}
                        >
                          <td className="p-3.5 text-center font-bold text-stone-400">
                            {(idx + 1).toLocaleString('fa-IR')}
                          </td>
                          <td className="p-3.5 align-top">
                            <div className="font-mono font-black text-stone-900 flex items-center gap-1.5">
                              {isUnread && (
                                <span
                                  className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                                  title="اعلان خوانده‌نشده"
                                />
                              )}
                              <span>{rec.serialNumber}</span>
                            </div>
                            <div className="text-[10px] font-bold text-stone-500 mt-1">
                              {rec.entryDate} {rec.entryTime ? `— ${rec.entryTime}` : ''}
                            </div>
                            <div className="text-[10px] font-bold text-amber-700 mt-1">
                              دپو: {rec.storageLocation || 'انبار مرکزی'}
                            </div>
                            {rec.isOnSitePayable && (
                              <span className="mt-1 inline-block px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-black">
                                مشمول پای‌کار
                              </span>
                            )}
                          </td>
                          <td className="p-3.5 align-top">
                            <div className="space-y-1.5">
                              {(rec.items || []).map((it) => {
                                const qcCfg = MATERIAL_QC_STATUS_CONFIG[it.qcStatus || 'APPROVED'];
                                return (
                                  <div
                                    key={it.id}
                                    className="p-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0]/80 flex flex-wrap items-center justify-between gap-2"
                                  >
                                    <div>
                                      <span className="font-black text-stone-900">{it.materialName}</span>
                                      <span className="text-[10px] text-stone-500 font-bold mr-1.5">
                                        ({it.materialType})
                                      </span>
                                      <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] text-stone-500 font-bold">
                                        <span className="text-stone-900 font-black">
                                          {(Number(it.quantity) || 0).toLocaleString('fa-IR')} {it.unit}
                                        </span>
                                        {it.testSheetNo && <span>| شیت آزمایش: {it.testSheetNo}</span>}
                                        {(it.wbsCode || rec.targetWbsCode) && (
                                          <span className="font-mono bg-stone-200/70 px-1.5 py-0.2 rounded">
                                            WBS: {it.wbsCode || rec.targetWbsCode}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <span
                                      className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${qcCfg.bg} ${qcCfg.text} ${qcCfg.border}`}
                                    >
                                      {qcCfg.shortLabel}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                          <td className="p-3.5 align-top">
                            <div className="space-y-1 text-[11px] font-bold">
                              {rec.supplierName && (
                                <div className="text-amber-800 font-black">تامین: {rec.supplierName}</div>
                              )}
                              <div className="text-stone-700">
                                راننده: {rec.driverName || '---'} {rec.vehicleType ? `(${rec.vehicleType})` : ''}
                              </div>
                              {rec.plateNumber && (
                                <div className="text-[10px] font-mono text-stone-500">پلاک: {rec.plateNumber}</div>
                              )}
                              {(rec.waybillNumber || rec.weighbridgeNumber) && (
                                <div className="text-[10px] text-stone-500">
                                  {rec.waybillNumber ? `بارنامه: ${rec.waybillNumber}` : ''}{' '}
                                  {rec.weighbridgeNumber ? `| باسکول: ${rec.weighbridgeNumber}` : ''}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="p-3.5 text-center align-top">
                            <div className="font-black text-stone-900 tabular-nums">
                              {Math.round(docTotalValue || rec.invoiceAmount || 0).toLocaleString('fa-IR')}{' '}
                              <span className="text-[10px] text-stone-400">ریال</span>
                            </div>
                            <div className="mt-1">
                              {rec.hasInvoiceVoucher || rec.invoiceNumber ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-black">
                                  <Receipt size={11} />
                                  فاکتور: {rec.invoiceNumber || 'دارد'}
                                </span>
                              ) : (
                                <span className="inline-block px-2 py-0.5 rounded-lg bg-stone-100 text-stone-500 text-[10px] font-bold">
                                  بدون ضمیمه فاکتور
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3.5 text-center align-middle">
                            <div className="flex flex-col items-center gap-1">
                              <WorkflowPipelineStepper item={rec as any} mode="mini" />
                              <WorkflowCustodyBadge
                                item={rec as any}
                                currentUser={currentUser}
                                userOrgType={userOrgType}
                                showOnlyWhenLockedOrAssigned
                                compact
                              />
                            </div>
                          </td>
                          <td className="p-3.5 align-middle">
                            {renderWorkflowControls(
                              rec,
                              () => openMrsForm(rec),
                              () => {
                                setDeleteConfirmTarget({
                                  docTypeLabel: 'قبض ورود مصالح (MRS)',
                                  serialNumber: rec.serialNumber || rec.id,
                                  onConfirm: () => {
                                    persistMrs((prev) => prev.filter((x) => x.id !== rec.id));
                                    DocumentCascadeService.cascadeOnMrsDeleted(
                                      rec.projectId || selectedProjectId || '',
                                      rec,
                                    );
                                    showBanner(`قبض ${rec.serialNumber} حذف شد.`, 'warning');
                                  },
                                });
                              },
                              () => triggerPrint('materials_mrs_single', rec),
                              'چاپ قبض رسمی ورود مصالح (MRS)',
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* --- SUBTAB 2: MIV LIST --- */}
        {activeSubTab === 'MIV' && (
          <div className="space-y-3">
            {filteredMiv.length === 0 ? (
              <div className="py-16 text-center text-stone-400">
                <ArrowLeftRight size={44} className="mx-auto mb-3 opacity-25" />
                <p className="text-sm font-black">هیچ حواله خروج مصالحی (MIV) یافت نشد</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[#e5ded0]">
                <table className="w-full text-right border-collapse">
                  <thead className="bg-[#faf8f4] text-stone-600 text-[11px] font-black border-b border-[#e5ded0]">
                    <tr>
                      <th className="p-3.5 text-center w-12">ردیف</th>
                      <th className="p-3.5">شماره و تاریخ</th>
                      <th className="p-3.5">تحویل‌گیرنده و جبهه کاری</th>
                      <th className="p-3.5">اقلام مصرفی و پرت</th>
                      <th className="p-3.5 text-center">پیوند مهندسی (PTW / WBS)</th>
                      <th className="p-3.5 text-center">وضعیت سند</th>
                      <th className="p-3.5 text-left">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ece5d8] text-xs">
                    {filteredMiv.map((rec, idx) => {
                      const isHighlighted = highlightedRecordId === rec.id;
                      const isUnread = Boolean(unreadRecordIds?.has(String(rec.id)));
                      return (
                      <tr
                        key={rec.id}
                        id={`record-${rec.id}`}
                        onClick={() => onRecordClick?.(rec.id)}
                        className={`transition-colors cursor-pointer ${
                          isHighlighted
                            ? 'bg-amber-100/70 ring-2 ring-amber-400'
                            : isUnread
                              ? 'bg-amber-50/70 hover:bg-amber-100/50'
                              : 'hover:bg-[#faf8f4]/70'
                        }`}
                      >
                        <td className="p-3.5 text-center font-bold text-stone-400">
                          {(idx + 1).toLocaleString('fa-IR')}
                        </td>
                        <td className="p-3.5 align-top">
                          <div className="font-mono font-black text-stone-900 flex items-center gap-1.5">
                            {isUnread && (
                              <span
                                className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                                title="اعلان خوانده‌نشده"
                              />
                            )}
                            <span>{rec.serialNumber}</span>
                          </div>
                          <div className="text-[10px] font-bold text-stone-500 mt-1">{rec.date}</div>
                        </td>
                        <td className="p-3.5 align-top">
                          <div className="font-black text-stone-900">{rec.requestedBy}</div>
                          <div className="text-[11px] font-bold text-amber-700 mt-1">محل مصرف: {rec.location || '---'}</div>
                          {rec.description && (
                            <div className="text-[10px] text-stone-500 mt-0.5">{rec.description}</div>
                          )}
                        </td>
                        <td className="p-3.5 align-top">
                          <div className="space-y-1.5">
                            {(rec.items || []).map((it) => (
                              <div
                                key={it.id}
                                className="p-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0]/80 flex flex-wrap items-center justify-between gap-2"
                              >
                                <div>
                                  <span className="font-black text-stone-900">{it.materialName}</span>
                                  {it.remarks && (
                                    <div className="text-[10px] text-stone-500">{it.remarks}</div>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 text-[11px]">
                                  <span className="font-black text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg">
                                    {(Number(it.quantity) || 0).toLocaleString('fa-IR')} {it.unit}
                                  </span>
                                  {it.wastageQty ? (
                                    <span className="text-[10px] font-bold text-rose-600">
                                      پرت: {it.wastageQty.toLocaleString('fa-IR')}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="p-3.5 text-center align-top space-y-1">
                          {rec.linkedPermitNumber ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-[10px] font-black">
                              <Link2 size={11} />
                              PTW: {rec.linkedPermitNumber}
                            </span>
                          ) : (
                            <span className="text-[10px] text-stone-400 block">بدون PTW</span>
                          )}
                          {rec.targetWbsCode && (
                            <span className="inline-block font-mono bg-stone-100 text-stone-700 px-2 py-0.5 rounded-md text-[10px] font-bold">
                              WBS: {rec.targetWbsCode}
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 text-center align-middle">
                          <div className="flex flex-col items-center gap-1">
                            <WorkflowPipelineStepper item={rec as any} mode="mini" />
                            <WorkflowCustodyBadge
                              item={rec as any}
                              currentUser={currentUser}
                              userOrgType={userOrgType}
                              showOnlyWhenLockedOrAssigned
                              compact
                            />
                          </div>
                        </td>
                        <td className="p-3.5 align-middle">
                          {renderWorkflowControls(
                            rec,
                            () => openMivForm(rec),
                            () => {
                              setDeleteConfirmTarget({
                                docTypeLabel: 'حواله خروج مصالح (MIV)',
                                serialNumber: rec.serialNumber || rec.id,
                                onConfirm: () => {
                                  persistMiv((prev) => prev.filter((x) => x.id !== rec.id));
                                  DocumentCascadeService.afterDocumentDeleted({
                                    projectId: rec.projectId || selectedProjectId || undefined,
                                    recordId: rec.id,
                                    relatedIds: rec.serialNumber ? [String(rec.serialNumber)] : [],
                                    affectedKeys: ['hamyar_mivs'],
                                    eventsToDispatch: ['miv-updated', 'materials-updated', 'hamyar-materials-extra-updated'],
                                  });
                                  showBanner(`حواله ${rec.serialNumber} حذف شد.`, 'warning');
                                },
                              });
                            },
                            () => triggerPrint('materials_miv_single', rec),
                            'چاپ حواله رسمی خروج مصالح (MIV)',
                          )}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* --- SUBTAB 3: MRV & STOCKTAKING --- */}
        {activeSubTab === 'MRV_STOCK' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#faf8f4] p-3 rounded-2xl border border-[#e5ded0]">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setExtraDocMode('MRV')}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 ${
                    extraDocMode === 'MRV'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'bg-white text-stone-600 border border-[#e5ded0]'
                  }`}
                >
                  <RotateCcw size={14} />
                  <span>برگ برگشت از مصرف به انبار (MRV) — {projectMrv.length.toLocaleString('fa-IR')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExtraDocMode('STOCKTAKING')}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 ${
                    extraDocMode === 'STOCKTAKING'
                      ? 'bg-stone-900 text-[#ffc745] shadow-xs'
                      : 'bg-white text-stone-600 border border-[#e5ded0]'
                  }`}
                >
                  <ClipboardList size={14} />
                  <span>صورت‌جلسات انبارگردانی و تعدیل موجودی — {projectStocktaking.length.toLocaleString('fa-IR')}</span>
                </button>
              </div>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => (extraDocMode === 'MRV' ? openMrvForm() : openStocktakingForm())}
                  className="px-4 py-2 rounded-xl bg-[#ffc745] text-stone-950 font-black text-xs flex items-center gap-1.5 hover:bg-amber-400 transition-colors"
                >
                  <Plus size={15} />
                  <span>{extraDocMode === 'MRV' ? 'ثبت برگشت از مصرف' : 'شروع انبارگردانی جدید'}</span>
                </button>
              )}
            </div>

            {extraDocMode === 'MRV' ? (
              projectMrv.length === 0 ? (
                <div className="py-14 text-center text-stone-400 text-sm font-black">
                  هیچ برگ برگشت از مصرفی (MRV) ثبت نشده است. مصالح مازاد جبهه‌های کاری از این بخش به موجودی آزاد انبار برمی‌گردند.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-[#e5ded0]">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead className="bg-[#faf8f4] text-stone-600 font-black border-b border-[#e5ded0]">
                      <tr>
                        <th className="p-3.5 text-center w-12">ردیف</th>
                        <th className="p-3.5">سریال و تاریخ</th>
                        <th className="p-3.5">برگشت‌دهنده / مبدا و مقصد</th>
                        <th className="p-3.5">اقلام برگشتی</th>
                        <th className="p-3.5 text-center">وضعیت</th>
                        <th className="p-3.5 text-left">مدیریت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ece5d8]">
                      {projectMrv.map((rec, i) => {
                        const isHighlighted = highlightedRecordId === rec.id;
                        const isUnread = Boolean(unreadRecordIds?.has(String(rec.id)));
                        return (
                        <tr
                          key={rec.id}
                          id={`record-${rec.id}`}
                          onClick={() => onRecordClick?.(rec.id)}
                          className={`transition-colors cursor-pointer ${
                            isHighlighted
                              ? 'bg-amber-100/70 ring-2 ring-amber-400'
                              : isUnread
                                ? 'bg-amber-50/70 hover:bg-amber-100/50'
                                : 'hover:bg-[#faf8f4]/70'
                          }`}
                        >
                          <td className="p-3.5 text-center font-bold text-stone-400">
                            {(i + 1).toLocaleString('fa-IR')}
                          </td>
                          <td className="p-3.5">
                            <div className="font-mono font-black text-stone-900 flex items-center gap-1.5">
                              {isUnread && (
                                <span
                                  className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                                  title="اعلان خوانده‌نشده"
                                />
                              )}
                              <span>{rec.serialNumber}</span>
                            </div>
                            <div className="text-[10px] text-stone-500 font-bold mt-0.5">{rec.date}</div>
                            {rec.linkedMivSerial && (
                              <div className="text-[10px] text-amber-700 font-bold mt-0.5">
                                عطف به MIV: {rec.linkedMivSerial}
                              </div>
                            )}
                          </td>
                          <td className="p-3.5 font-bold">
                            <div className="text-stone-900">{rec.returnedBy}</div>
                            <div className="text-[10px] text-stone-500 mt-0.5">
                              از {rec.sourceLocation || 'کارگاه'} ← {rec.storageLocation}
                            </div>
                          </td>
                          <td className="p-3.5">
                            {(rec.items || []).map((it) => (
                              <div key={it.id} className="text-[11px] font-bold text-emerald-800">
                                + {(Number(it.quantity) || 0).toLocaleString('fa-IR')} {it.unit} {it.materialName}
                              </div>
                            ))}
                          </td>
                          <td className="p-3.5 text-center align-middle">
                            <div className="flex flex-col items-center gap-1">
                              <WorkflowPipelineStepper item={rec as any} mode="mini" />
                              <WorkflowCustodyBadge
                                item={rec as any}
                                currentUser={currentUser}
                                userOrgType={userOrgType}
                                showOnlyWhenLockedOrAssigned
                                compact
                              />
                            </div>
                          </td>
                          <td className="p-3.5 align-middle">
                            {renderWorkflowControls(
                              rec,
                              () => openMrvForm(rec),
                              () => {
                                setDeleteConfirmTarget({
                                  docTypeLabel: 'برگ برگشت مصالح (MRV)',
                                  serialNumber: rec.serialNumber || rec.id,
                                  onConfirm: () => {
                                    persistMrv((prev) => prev.filter((x) => x.id !== rec.id));
                                    DocumentCascadeService.afterDocumentDeleted({
                                      projectId: rec.projectId || selectedProjectId || undefined,
                                      recordId: rec.id,
                                      relatedIds: rec.serialNumber ? [String(rec.serialNumber)] : [],
                                      affectedKeys: ['hamyar_mrvs'],
                                      eventsToDispatch: ['hamyar-materials-extra-updated', 'materials-updated'],
                                    });
                                    showBanner(`برگ برگشت مصالح ${rec.serialNumber} حذف شد.`, 'warning');
                                  },
                                });
                              },
                              () => triggerPrint('materials_mrv_single', rec),
                              'چاپ برگ رسمی برگشت مصالح (MRV)',
                            )}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : projectStocktaking.length === 0 ? (
              <div className="py-14 text-center text-stone-400 text-sm font-black">
                هیچ سند انبارگردانی ثبت نشده است. با ثبت انبارگردانی، اختلاف شمارش فیزیکی و مانده دفتری پس از تایید، تراز انبار را به‌روز می‌کند.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[#e5ded0]">
                <table className="w-full text-right border-collapse text-xs">
                  <thead className="bg-[#faf8f4] text-stone-600 font-black border-b border-[#e5ded0]">
                    <tr>
                      <th className="p-3.5 text-center w-12">ردیف</th>
                      <th className="p-3.5">سریال و تاریخ</th>
                      <th className="p-3.5">مسئول شمارش / انبار</th>
                      <th className="p-3.5">خلاصه مغایرت‌های شمارش</th>
                      <th className="p-3.5 text-center">وضعیت</th>
                      <th className="p-3.5 text-left">مدیریت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ece5d8]">
                    {projectStocktaking.map((rec, i) => {
                      const isHighlighted = highlightedRecordId === rec.id;
                      const isUnread = Boolean(unreadRecordIds?.has(String(rec.id)));
                      return (
                      <tr
                        key={rec.id}
                        id={`record-${rec.id}`}
                        onClick={() => onRecordClick?.(rec.id)}
                        className={`transition-colors cursor-pointer ${
                          isHighlighted
                            ? 'bg-amber-100/70 ring-2 ring-amber-400'
                            : isUnread
                              ? 'bg-amber-50/70 hover:bg-amber-100/50'
                              : 'hover:bg-[#faf8f4]/70'
                        }`}
                      >
                        <td className="p-3.5 text-center font-bold text-stone-400">
                          {(i + 1).toLocaleString('fa-IR')}
                        </td>
                        <td className="p-3.5">
                          <div className="font-mono font-black text-stone-900 flex items-center gap-1.5">
                            {isUnread && (
                              <span
                                className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                                title="اعلان خوانده‌نشده"
                              />
                            )}
                            <span>{rec.serialNumber}</span>
                          </div>
                          <div className="text-[10px] text-stone-500 font-bold mt-0.5">{rec.date}</div>
                        </td>
                        <td className="p-3.5 font-bold">
                          <div className="text-stone-900">{rec.countManager}</div>
                          <div className="text-[10px] text-stone-500 mt-0.5">{rec.storageLocation}</div>
                        </td>
                        <td className="p-3.5">
                          <div className="space-y-1">
                            {(rec.items || []).map((it) => (
                              <div key={it.id} className="text-[11px] font-bold flex items-center gap-2">
                                <span className="text-stone-800">{it.materialName}:</span>
                                <span className="text-stone-500">
                                  دفتری {it.bookQty.toLocaleString('fa-IR')} ← شمارش {it.countedQty.toLocaleString('fa-IR')}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                                    it.diffQty > 0
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : it.diffQty < 0
                                        ? 'bg-rose-50 text-rose-700'
                                        : 'bg-stone-100 text-stone-500'
                                  }`}
                                >
                                  {it.diffQty > 0 ? `+${it.diffQty}` : it.diffQty} {it.unit}
                                </span>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="p-3.5 text-center align-middle">
                          <div className="flex flex-col items-center gap-1">
                            <WorkflowPipelineStepper item={rec as any} mode="mini" />
                            <WorkflowCustodyBadge
                              item={rec as any}
                              currentUser={currentUser}
                              userOrgType={userOrgType}
                              showOnlyWhenLockedOrAssigned
                              compact
                            />
                          </div>
                        </td>
                        <td className="p-3.5 align-middle">
                          {renderWorkflowControls(
                            rec,
                            () => openStocktakingForm(rec),
                            () => {
                              setDeleteConfirmTarget({
                                docTypeLabel: 'صورت‌جلسه انبارگردانی',
                                serialNumber: rec.serialNumber || rec.id,
                                onConfirm: () => {
                                  persistStocktaking((prev) => prev.filter((x) => x.id !== rec.id));
                                  DocumentCascadeService.afterDocumentDeleted({
                                    projectId: rec.projectId || selectedProjectId || undefined,
                                    recordId: rec.id,
                                    relatedIds: rec.serialNumber ? [String(rec.serialNumber)] : [],
                                    affectedKeys: ['hamyar_stocktaking'],
                                    eventsToDispatch: ['hamyar-materials-extra-updated', 'materials-updated'],
                                  });
                                  showBanner(`سند انبارگردانی ${rec.serialNumber} حذف شد.`, 'warning');
                                },
                              });
                            },
                            () => triggerPrint('materials_stocktaking_single', rec),
                            'چاپ صورت‌جلسه رسمی انبارگردانی',
                          )}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* --- SUBTAB 4: WAREHOUSE BALANCE + EXPANDABLE KARDEX DRAWER --- */}
        {activeSubTab === 'BALANCE' && (
          <div className="space-y-3">
            {filteredBalance.length === 0 ? (
              <div className="py-16 text-center text-stone-400">
                <Package size={44} className="mx-auto mb-3 opacity-25" />
                <p className="text-sm font-black">هیچ موجودی مصالحی برای نمایش با این فیلتر وجود ندارد</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[#e5ded0]">
                <table className="w-full text-right border-collapse text-xs">
                  <thead className="bg-[#faf8f4] text-stone-600 text-[11px] font-black border-b border-[#e5ded0]">
                    <tr>
                      <th className="p-3 text-center w-10">ردیف</th>
                      <th className="p-3">نوع و شرح مصالح</th>
                      <th className="p-3 text-center">وارده تاییدشده QC</th>
                      <th className="p-3 text-center">قرنطینه / مردود</th>
                      <th className="p-3 text-center">صادره (MIV)</th>
                      <th className="p-3 text-center">برگشت / انبارگردانی</th>
                      <th className="p-3 text-center">موجودی آزاد کارگاه</th>
                      <th className="p-3 text-center">بهای واحد / ارزش انبار</th>
                      <th className="p-3 text-center">وضعیت آستانه</th>
                      <th className="p-3 text-center">کاردکس</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ece5d8]">
                    {filteredBalance.map((row, idx) => {
                      const isExpanded = expandedKardexKey === row.key;
                      const bomPct =
                        row.estimatedBoqQty > 0 ? Math.round((row.totalOut / row.estimatedBoqQty) * 100) : null;
                      return (
                        <React.Fragment key={row.key}>
                          <tr className={`transition-colors ${isExpanded ? 'bg-amber-50/50' : 'hover:bg-[#faf8f4]'}`}>
                            <td className="p-3 text-center font-bold text-stone-400">
                              {(idx + 1).toLocaleString('fa-IR')}
                            </td>
                            <td className="p-3">
                              <div className="flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-600 text-[10px] font-black">
                                  {row.materialType}
                                </span>
                                <span className="font-black text-stone-900">{row.materialName}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] font-bold text-stone-500">
                                <span>واحد: {row.unit}</span>
                                {row.minStockLevel > 0 && (
                                  <span>| نقطه سفارش: {row.minStockLevel.toLocaleString('fa-IR')}</span>
                                )}
                                {bomPct !== null && (
                                  <span className={bomPct > 100 ? 'text-rose-600 font-black' : 'text-sky-700'}>
                                    | مصرف به برآورد: {bomPct.toLocaleString('fa-IR')}٪
                                  </span>
                                )}
                                {row.onSiteEligible && (
                                  <span className="text-emerald-700 bg-emerald-50 px-1.5 rounded border border-emerald-200">
                                    پای‌کار
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-3 text-center font-black text-emerald-700 tabular-nums">
                              {row.approvedIn.toLocaleString('fa-IR')}{' '}
                              <span className="text-[10px] text-stone-400">{row.unit}</span>
                            </td>
                            <td className="p-3 text-center tabular-nums">
                              <div className="flex flex-col items-center gap-0.5 text-[10px] font-bold">
                                {row.quarantineIn > 0 ? (
                                  <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200">
                                    قرنطینه: {row.quarantineIn.toLocaleString('fa-IR')}
                                  </span>
                                ) : (
                                  <span className="text-stone-300">---</span>
                                )}
                                {row.rejectedIn > 0 && (
                                  <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                                    مردود: {row.rejectedIn.toLocaleString('fa-IR')}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-3 text-center font-black text-amber-700 tabular-nums">
                              {row.totalOut.toLocaleString('fa-IR')}{' '}
                              <span className="text-[10px] text-stone-400">{row.unit}</span>
                              {row.pendingMivOut > 0 && (
                                <div className="text-[9px] text-stone-500 mt-0.5">
                                  رزرو در جریان: {row.pendingMivOut.toLocaleString('fa-IR')}
                                </div>
                              )}
                            </td>
                            <td className="p-3 text-center tabular-nums text-[10px] font-bold text-stone-600">
                              <div>برگشت: +{row.totalReturned.toLocaleString('fa-IR')}</div>
                              <div>
                                انبارگردانی: {row.stocktakingNet >= 0 ? `+${row.stocktakingNet}` : row.stocktakingNet}
                              </div>
                            </td>
                            <td className="p-3 text-center">
                              <span
                                className={`inline-block px-3 py-1 rounded-xl font-black text-xs tabular-nums border ${
                                  row.remaining > 0
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-rose-50 text-rose-700 border-rose-200'
                                }`}
                              >
                                {row.remaining.toLocaleString('fa-IR')} {row.unit}
                              </span>
                            </td>
                            <td className="p-3 text-center tabular-nums">
                              <div className="font-black text-stone-900">
                                {Math.round(row.inventoryValue).toLocaleString('fa-IR')}{' '}
                                <span className="text-[9px] text-stone-400">ریال</span>
                              </div>
                              {row.weightedAvgPrice > 0 && (
                                <div className="text-[10px] text-stone-500">
                                  میانگین واحد: {Math.round(row.weightedAvgPrice).toLocaleString('fa-IR')}
                                </div>
                              )}
                            </td>
                            <td className="p-3 text-center">
                              {row.healthStatus === 'OK' && (
                                <span className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black">
                                  نرمال
                                </span>
                              )}
                              {row.healthStatus === 'LOW_STOCK' && (
                                <span className="px-2 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-black">
                                  زیر نقطه سفارش
                                </span>
                              )}
                              {row.healthStatus === 'OUT_OF_STOCK' && (
                                <span className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-black">
                                  اتمام موجودی
                                </span>
                              )}
                              {row.healthStatus === 'QUARANTINE_ONLY' && (
                                <span className="px-2 py-1 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-black">
                                  قفل در قرنطینه
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-center">
                              <button
                                type="button"
                                onClick={() => setExpandedKardexKey(isExpanded ? null : row.key)}
                                className={`px-2.5 py-1.5 rounded-xl text-[10px] font-black flex items-center gap-1 mx-auto border transition-all ${
                                  isExpanded
                                    ? 'bg-stone-900 text-[#ffc745] border-stone-900'
                                    : 'bg-white text-stone-700 border-[#e5ded0] hover:bg-stone-100'
                                }`}
                              >
                                {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                <span>کاردکس ({row.kardex.length.toLocaleString('fa-IR')})</span>
                              </button>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr className="bg-[#faf8f4]">
                              <td colSpan={10} className="p-4 border-b border-[#e5ded0]">
                                <div className="bg-white rounded-2xl border border-[#e5ded0] p-4 space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ece5d8] pb-2">
                                    <div className="flex items-center gap-2">
                                      <ScrollText size={15} className="text-amber-600" />
                                      <span className="text-xs font-black text-stone-900">
                                        کاردکس گردش زمانی: {row.materialName} ({row.unit})
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => triggerPrint('materials_kardex', row)}
                                      className="px-3 py-1 rounded-lg bg-stone-900 text-[#ffc745] text-[10px] font-black flex items-center gap-1"
                                    >
                                      <Printer size={12} /> چاپ کاردکس این کالا
                                    </button>
                                  </div>
                                  {row.kardex.length === 0 ? (
                                    <p className="text-xs text-stone-400 font-bold text-center py-4">
                                      تراکنش تاییدشده‌ای برای این کالا ثبت نشده است.
                                    </p>
                                  ) : (
                                    <div className="overflow-x-auto">
                                      <table className="w-full text-right border-collapse text-[11px]">
                                        <thead className="bg-[#faf8f4] text-stone-600 font-black border-b border-[#e5ded0]">
                                          <tr>
                                            <th className="p-2">تاریخ</th>
                                            <th className="p-2">نوع سند</th>
                                            <th className="p-2">شماره سند</th>
                                            <th className="p-2">تامین‌کننده / مصرف‌کننده / محل</th>
                                            <th className="p-2 text-center">WBS</th>
                                            <th className="p-2 text-center">وارده / صادره</th>
                                            <th className="p-2 text-center">مانده لحظه‌ای</th>
                                            <th className="p-2">وضعیت / ملاحظات</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[#ece5d8]">
                                          {row.kardex.map((k) => (
                                            <tr key={k.id} className="hover:bg-[#faf8f4]/60">
                                              <td className="p-2 font-bold text-stone-600">{k.date}</td>
                                              <td className="p-2">
                                                <span
                                                  className={`px-2 py-0.5 rounded text-[10px] font-black ${
                                                    k.docType === 'MRS'
                                                      ? 'bg-emerald-50 text-emerald-700'
                                                      : k.docType === 'MIV'
                                                        ? 'bg-amber-50 text-amber-800'
                                                        : k.docType === 'MRV'
                                                          ? 'bg-sky-50 text-sky-700'
                                                          : 'bg-purple-50 text-purple-700'
                                                  }`}
                                                >
                                                  {k.docType}
                                                </span>
                                              </td>
                                              <td className="p-2 font-mono font-black">{k.serialNumber}</td>
                                              <td className="p-2 font-bold text-stone-800">{k.partyOrLocation}</td>
                                              <td className="p-2 text-center font-mono text-stone-500">
                                                {k.wbsCode || '---'}
                                              </td>
                                              <td
                                                className={`p-2 text-center font-black tabular-nums ${
                                                  k.deltaQty > 0
                                                    ? 'text-emerald-700'
                                                    : k.deltaQty < 0
                                                      ? 'text-amber-700'
                                                      : 'text-sky-600'
                                                }`}
                                              >
                                                {k.deltaQty > 0 ? `+${k.deltaQty}` : k.deltaQty} {k.unit}
                                              </td>
                                              <td className="p-2 text-center font-black text-stone-900 tabular-nums">
                                                {k.runningBalance.toLocaleString('fa-IR')} {k.unit}
                                              </td>
                                              <td className="p-2 text-stone-500 font-bold">
                                                {k.statusLabel}
                                                {k.remarks ? ` (${k.remarks})` : ''}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* UPGRADED FORM MODALS (Light Warm Theme + Dynamic Single-Glance Tables) */}
      {/* ===================================================================== */}

      {/* 1. MRS FORM MODAL */}
      {formModalType === 'MRS' && (
        <div className="fixed inset-0 z-[150] bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 md:p-6 overflow-y-auto" dir="rtl">
          <form
            onSubmit={handleSaveMrs}
            className="bg-white rounded-[2rem] border border-[#e5ded0] w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden my-auto"
          >
            {/* Light Warm Modal Header */}
            <div className="px-6 py-4 bg-[#faf8f4] border-b border-[#e5ded0] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-stone-900 text-[#ffc745] flex items-center justify-center">
                  <Truck size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-stone-900">
                    {editingDocId ? 'ویرایش قبض ورود و کنترل کیفی مصالح (MRS)' : 'ثبت قبض ورود مصالح و نمونه کنترل کیفیت (MRS)'}
                  </h3>
                  <p className="text-[11px] font-bold text-stone-500">
                    اقلام دارای وضعیت «قرنطینه آزمایشگاه» یا «مردود» تا پیش از تایید نهایی آزمایشگاه در موجودی آزاد MIV لحاظ نمی‌شوند
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFormModalType(null)}
                className="p-2 rounded-xl hover:bg-stone-200 text-stone-500 transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {formValidationError && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-black flex items-center gap-2">
                  <AlertTriangle size={16} className="shrink-0" />
                  <span>{formValidationError}</span>
                </div>
              )}

              {/* Header Fields */}
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3 bg-[#faf8f4] p-4 rounded-2xl border border-[#e5ded0]">
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">سریال قبض *</label>
                  <input
                    required
                    value={mrsForm.serialNumber || ''}
                    onChange={(e) => setMrsForm((p) => ({ ...p, serialNumber: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black font-mono text-stone-900 outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">تاریخ ورود *</label>
                  <ShamsiDatePicker
                    value={mrsForm.entryDate || ''}
                    onChange={(val) => setMrsForm((p) => ({ ...p, entryDate: val }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black text-stone-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">ساعت ورود</label>
                  <input
                    value={mrsForm.entryTime || ''}
                    onChange={(e) => setMrsForm((p) => ({ ...p, entryTime: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-800 outline-none"
                    placeholder="۰۸:۳۰"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">محل تخلیه / انبار</label>
                  <input
                    value={mrsForm.storageLocation || ''}
                    onChange={(e) => setMrsForm((p) => ({ ...p, storageLocation: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-800 outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">تامین‌کننده / کارخانه</label>
                  <input
                    value={mrsForm.supplierName || ''}
                    onChange={(e) => setMrsForm((p) => ({ ...p, supplierName: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-800 outline-none"
                    placeholder="نام فروشنده یا معدن"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">کد WBS / بسته هزینه</label>
                  <input
                    list="materials-wbs-datalist"
                    value={mrsForm.targetWbsCode || ''}
                    onChange={(e) => setMrsForm((p) => ({ ...p, targetWbsCode: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-bold text-stone-800 outline-none"
                    placeholder="کد فعالیت..."
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">نام راننده</label>
                  <input
                    value={mrsForm.driverName || ''}
                    onChange={(e) => setMrsForm((p) => ({ ...p, driverName: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-800 outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">پلاک خودرو</label>
                  <input
                    value={mrsForm.plateNumber || ''}
                    onChange={(e) => setMrsForm((p) => ({ ...p, plateNumber: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-bold text-stone-800 outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">شماره بارنامه</label>
                  <input
                    value={mrsForm.waybillNumber || ''}
                    onChange={(e) => setMrsForm((p) => ({ ...p, waybillNumber: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-bold text-stone-800 outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">قبض باسکول</label>
                  <input
                    value={mrsForm.weighbridgeNumber || ''}
                    onChange={(e) => setMrsForm((p) => ({ ...p, weighbridgeNumber: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-bold text-stone-800 outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">شماره فاکتور خرید</label>
                  <input
                    value={mrsForm.invoiceNumber || ''}
                    onChange={(e) => setMrsForm((p) => ({ ...p, invoiceNumber: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-bold text-stone-800 outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">مبلغ کل فاکتور (ریال)</label>
                  <input
                    type="number"
                    value={mrsForm.invoiceAmount || ''}
                    onChange={(e) => setMrsForm((p) => ({ ...p, invoiceAmount: Number(e.target.value) }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-black text-stone-900 outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 px-2">
                <label className="flex items-center gap-2 text-xs font-black text-stone-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!mrsForm.hasInvoiceVoucher}
                    onChange={(e) => setMrsForm((p) => ({ ...p, hasInvoiceVoucher: e.target.checked }))}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span>دارای فاکتور رسمی و اسناد مثبته مالی</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-black text-stone-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!mrsForm.isOnSitePayable}
                    onChange={(e) => setMrsForm((p) => ({ ...p, isOnSitePayable: e.target.checked }))}
                    className="w-4 h-4 accent-amber-600"
                  />
                  <span>مشمول «مصالح پای‌کار» قابل درج در صورت‌وضعیت</span>
                </label>
              </div>

              {/* Single-Glance Dynamic-Width MRS Items Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-stone-900 flex items-center gap-2">
                    <Layers size={15} className="text-amber-600" />
                    <span>جدول اقلام وارده و وضعیت کنترل کیفی (عرض خودکار ستون‌ها)</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      setMrsForm((p) => ({
                        ...p,
                        items: [
                          ...(p.items || []),
                          {
                            id: Math.random().toString(36).slice(2, 11),
                            materialType: 'سیمان',
                            materialName: '',
                            quantity: 0,
                            unit: 'کیسه',
                            supplier: mrsForm.supplierName || '',
                            qcStatus: 'APPROVED',
                            testSheetNo: '',
                            batchOrHeatNo: '',
                            unitPrice: 0,
                            totalPrice: 0,
                            wbsCode: mrsForm.targetWbsCode || '',
                          },
                        ],
                      }))
                    }
                    className="px-3 py-1.5 rounded-xl bg-stone-900 text-[#ffc745] text-[11px] font-black flex items-center gap-1 hover:bg-stone-800"
                  >
                    <Plus size={14} /> افزودن قلم جدید
                  </button>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-[#e5ded0]">
                  <table className="w-max min-w-full border-collapse text-right text-[11px]">
                    <thead className="bg-[#faf8f4] text-stone-600 font-black border-b border-[#e5ded0]">
                      <tr>
                        <th className="p-2.5 text-center">#</th>
                        <th className="p-2.5">نوع مصالح</th>
                        <th className="p-2.5">شرح دقیق کالا *</th>
                        <th className="p-2.5">بچ / پارت</th>
                        <th className="p-2.5 text-center">مقدار *</th>
                        <th className="p-2.5 text-center">واحد *</th>
                        <th className="p-2.5 text-center">کنترل کیفی (QC)</th>
                        <th className="p-2.5 text-center">شماره شیت آزمایش</th>
                        <th className="p-2.5 text-center">بهای واحد (ریال)</th>
                        <th className="p-2.5 text-center">مبلغ کل (ریال)</th>
                        <th className="p-2.5 text-center">کد WBS</th>
                        <th className="p-2.5 text-center">حذف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ece5d8]">
                      {(mrsForm.items || []).map((row, idx) => {
                        const updateRow = (patch: Partial<MrsMaterialItem>) => {
                          setMrsForm((prev) => ({
                            ...prev,
                            items: (prev.items || []).map((x) => {
                              if (x.id !== row.id) return x;
                              const next = { ...x, ...patch };
                              next.totalPrice = (Number(next.quantity) || 0) * (Number(next.unitPrice) || 0);
                              return next;
                            }),
                          }));
                        };
                        return (
                          <tr key={row.id} className="hover:bg-[#faf8f4]/70">
                            <td className="p-2 text-center font-bold text-stone-400">
                              {(idx + 1).toLocaleString('fa-IR')}
                            </td>
                            <td className="p-1.5">
                              <AutoWidthInput
                                value={row.materialType}
                                list="materials-types-datalist"
                                placeholder="نوع..."
                                minWidthClass="min-w-[85px]"
                                className="bg-[#faf8f4] border border-[#e5ded0] font-bold text-stone-800 focus:border-amber-500"
                                onChange={(val) => updateRow({ materialType: val })}
                              />
                            </td>
                            <td className="p-1.5">
                              <AutoWidthInput
                                value={row.materialName}
                                list="materials-names-datalist"
                                placeholder="نام دقیق کالا..."
                                minWidthClass="min-w-[140px]"
                                className="bg-white border border-[#e5ded0] font-black text-stone-900 focus:border-amber-500"
                                onChange={(val) => {
                                  const existing = balanceByName.get(val.trim().toLowerCase());
                                  if (existing) {
                                    updateRow({
                                      materialName: val,
                                      materialType: existing.materialType,
                                      unit: existing.unit,
                                      unitPrice: row.unitPrice || existing.weightedAvgPrice,
                                    });
                                  } else {
                                    updateRow({ materialName: val });
                                  }
                                }}
                              />
                            </td>
                            <td className="p-1.5">
                              <AutoWidthInput
                                value={row.batchOrHeatNo}
                                placeholder="شماره بچ..."
                                minWidthClass="min-w-[75px]"
                                className="bg-[#faf8f4] border border-[#e5ded0] font-mono text-stone-700 focus:border-amber-500"
                                onChange={(val) => updateRow({ batchOrHeatNo: val })}
                              />
                            </td>
                            <td className="p-1.5 text-center">
                              <AutoWidthInput
                                type="number"
                                step="any"
                                value={row.quantity || ''}
                                placeholder="0"
                                minWidthClass="min-w-[68px]"
                                className="bg-white border border-[#e5ded0] font-black text-center text-stone-900 focus:border-amber-500"
                                onChange={(val) => updateRow({ quantity: Number(val) })}
                              />
                            </td>
                            <td className="p-1.5 text-center">
                              <AutoWidthInput
                                value={row.unit}
                                list="materials-units-datalist"
                                placeholder="واحد"
                                minWidthClass="min-w-[64px]"
                                className="bg-[#faf8f4] border border-[#e5ded0] font-bold text-center text-stone-700 focus:border-amber-500"
                                onChange={(val) => updateRow({ unit: val })}
                              />
                            </td>
                            <td className="p-1.5 text-center">
                              <select
                                value={row.qcStatus || 'APPROVED'}
                                onChange={(e) => updateRow({ qcStatus: e.target.value as any })}
                                className={`px-2 py-1.5 rounded-lg border text-[10px] font-black outline-none ${
                                  MATERIAL_QC_STATUS_CONFIG[row.qcStatus || 'APPROVED']?.bg
                                } ${MATERIAL_QC_STATUS_CONFIG[row.qcStatus || 'APPROVED']?.text} ${
                                  MATERIAL_QC_STATUS_CONFIG[row.qcStatus || 'APPROVED']?.border
                                }`}
                              >
                                <option value="APPROVED">تایید کیفی</option>
                                <option value="CONDITIONAL">تایید مشروط</option>
                                <option value="PENDING_LAB">قرنطینه (آزمایشگاه)</option>
                                <option value="REJECTED">مردود کیفی</option>
                              </select>
                            </td>
                            <td className="p-1.5 text-center">
                              <AutoWidthInput
                                value={row.testSheetNo}
                                placeholder="شیت آزمایش"
                                minWidthClass="min-w-[80px]"
                                className="bg-[#faf8f4] border border-[#e5ded0] font-mono text-center text-stone-700 focus:border-amber-500"
                                onChange={(val) => updateRow({ testSheetNo: val })}
                              />
                            </td>
                            <td className="p-1.5 text-center">
                              <AutoWidthInput
                                type="number"
                                step="any"
                                value={row.unitPrice || ''}
                                placeholder="0"
                                minWidthClass="min-w-[85px]"
                                className="bg-white border border-[#e5ded0] font-mono font-bold text-center text-stone-900 focus:border-amber-500"
                                onChange={(val) => updateRow({ unitPrice: Number(val) })}
                              />
                            </td>
                            <td className="p-2 text-center font-mono font-black text-emerald-800 whitespace-nowrap">
                              {Math.round(
                                Number(row.totalPrice) || (Number(row.quantity) || 0) * (Number(row.unitPrice) || 0),
                              ).toLocaleString('fa-IR')}
                            </td>
                            <td className="p-1.5 text-center">
                              <AutoWidthInput
                                value={row.wbsCode}
                                list="materials-wbs-datalist"
                                placeholder="WBS"
                                minWidthClass="min-w-[70px]"
                                className="bg-[#faf8f4] border border-[#e5ded0] font-mono text-center text-stone-700 focus:border-amber-500"
                                onChange={(val) => updateRow({ wbsCode: val })}
                              />
                            </td>
                            <td className="p-1.5 text-center">
                              <button
                                type="button"
                                disabled={(mrsForm.items || []).length <= 1}
                                onClick={() =>
                                  setMrsForm((prev) => ({
                                    ...prev,
                                    items: (prev.items || []).filter((x) => x.id !== row.id),
                                  }))
                                }
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-30"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-[#faf8f4] border-t-2 border-[#e5ded0] font-black text-stone-800">
                      <tr>
                        <td colSpan={9} className="p-2.5 text-left text-xs">
                          جمع کل بهای اقلام قبض (ریال):
                        </td>
                        <td className="p-2.5 text-center font-mono text-emerald-800 text-xs">
                          {Math.round(
                            (mrsForm.items || []).reduce(
                              (s, it) => s + (Number(it.totalPrice) || (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0)),
                              0,
                            ),
                          ).toLocaleString('fa-IR')}
                        </td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Compact 9-Role Org Panel */}
              {renderOrgApprovalPanel(mrsForm, (roleId, field, value) => {
                const key = `${roleId}Approval`;
                setMrsForm((prev: any) => ({
                  ...prev,
                  [key]: { ...(prev[key] || {}), [field]: value },
                }));
              })}
            </div>

            <div className="px-6 py-4 bg-[#faf8f4] border-t border-[#e5ded0] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setFormModalType(null)}
                className="px-5 py-2.5 rounded-xl bg-white border border-[#e5ded0] text-stone-700 text-xs font-black hover:bg-stone-100"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-6 py-2.5 rounded-xl bg-stone-900 text-[#ffc745] text-xs font-black flex items-center gap-2 hover:bg-stone-800 shadow-sm"
              >
                <Save size={15} />
                <span>ثبت نهایی قبض ورود</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 2. MIV FORM MODAL */}
      {formModalType === 'MIV' && (
        <div className="fixed inset-0 z-[150] bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 md:p-6 overflow-y-auto" dir="rtl">
          <form
            onSubmit={handleSaveMiv}
            className="bg-white rounded-[2rem] border border-[#e5ded0] w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden my-auto"
          >
            <div className="px-6 py-4 bg-[#faf8f4] border-b border-[#e5ded0] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-stone-900 text-[#ffc745] flex items-center justify-center">
                  <ArrowLeftRight size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-stone-900">
                    {editingDocId ? 'ویرایش حواله خروج مصرفی (MIV)' : 'صدور حواله خروج و مصرف کارگاهی مصالح (MIV)'}
                  </h3>
                  <p className="text-[11px] font-bold text-stone-500">
                    قفل کنترل کیفیت فعال است: تنها موجودی آزاد دارای تاییدیه QC قابل برداشت در حواله خروج است
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFormModalType(null)}
                className="p-2 rounded-xl hover:bg-stone-200 text-stone-500 transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {formValidationError && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-black flex items-center gap-2">
                  <ShieldAlert size={17} className="shrink-0" />
                  <span>{formValidationError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-[#faf8f4] p-4 rounded-2xl border border-[#e5ded0]">
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">شماره حواله *</label>
                  <input
                    required
                    value={mivForm.serialNumber || ''}
                    onChange={(e) => setMivForm((p) => ({ ...p, serialNumber: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black font-mono text-stone-900 outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">تاریخ صدور *</label>
                  <ShamsiDatePicker
                    value={mivForm.date || ''}
                    onChange={(val) => setMivForm((p) => ({ ...p, date: val }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black text-stone-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">درخواست‌کننده / تحویل‌گیرنده *</label>
                  <input
                    required
                    value={mivForm.requestedBy || ''}
                    onChange={(e) => setMivForm((p) => ({ ...p, requestedBy: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-800 outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">محل مصرف / جبهه کاری *</label>
                  <input
                    required
                    value={mivForm.location || ''}
                    onChange={(e) => setMivForm((p) => ({ ...p, location: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-800 outline-none"
                    placeholder="مثلاً فونداسیون زون ۲"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">پیوند به مجوز کار (PTW)</label>
                  <select
                    value={mivForm.linkedPermitNumber || ''}
                    onChange={(e) => setMivForm((p) => ({ ...p, linkedPermitNumber: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-800 outline-none"
                  >
                    <option value="">بدون اتصال به PTW</option>
                    {projectPermits.map((wp) => (
                      <option key={wp.id} value={wp.number}>
                        مجوز {wp.number} — {wp.location || wp.description}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">کد WBS / بسته کاری</label>
                  <input
                    list="materials-wbs-datalist"
                    value={mivForm.targetWbsCode || ''}
                    onChange={(e) => setMivForm((p) => ({ ...p, targetWbsCode: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-bold text-stone-800 outline-none"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="text-[10px] font-black text-stone-500 block mb-1">شرح عملیات مصرفی</label>
                  <input
                    value={mivForm.description || ''}
                    onChange={(e) => setMivForm((p) => ({ ...p, description: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-800 outline-none"
                    placeholder="توضیحات فنی مصرف مصالح..."
                  />
                </div>
              </div>

              {/* Dynamic-Width MIV Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-stone-900 flex items-center gap-2">
                    <Package size={15} className="text-amber-600" />
                    <span>اقلام حواله خروج و کنترل موجودی لحظه‌ای</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      setMivForm((p) => ({
                        ...p,
                        items: [
                          ...(p.items || []),
                          {
                            id: Math.random().toString(36).slice(2, 11),
                            materialName: '',
                            materialType: '',
                            quantity: 0,
                            unit: '',
                            wbsCode: mivForm.targetWbsCode || '',
                            wastageQty: 0,
                            remarks: '',
                          },
                        ],
                      }))
                    }
                    className="px-3 py-1.5 rounded-xl bg-stone-900 text-[#ffc745] text-[11px] font-black flex items-center gap-1 hover:bg-stone-800"
                  >
                    <Plus size={14} /> افزودن کالا به حواله
                  </button>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-[#e5ded0]">
                  <table className="w-max min-w-full border-collapse text-right text-[11px]">
                    <thead className="bg-[#faf8f4] text-stone-600 font-black border-b border-[#e5ded0]">
                      <tr>
                        <th className="p-2.5 text-center">#</th>
                        <th className="p-2.5">انتخاب کالا (فقط دارای تاییدیه QC) *</th>
                        <th className="p-2.5 text-center">موجود آزاد QC</th>
                        <th className="p-2.5 text-center">مقدار خروج *</th>
                        <th className="p-2.5 text-center">واحد</th>
                        <th className="p-2.5 text-center">پرت مجاز / افت</th>
                        <th className="p-2.5 text-center">مانده پس از صدور</th>
                        <th className="p-2.5 text-center">کد WBS</th>
                        <th className="p-2.5">ملاحظات</th>
                        <th className="p-2.5 text-center">حذف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ece5d8]">
                      {(mivForm.items || []).map((row, idx) => {
                        const rowMatKey = (row.materialName || '').trim().toLowerCase();
                        const stock = balanceByName.get(rowMatKey);
                        const prevEditedRec =
                          editingDocId ? projectMiv.find((m) => m.id === editingDocId && !isDocRejected(m)) : undefined;
                        const ownPriorQty =
                          prevEditedRec?.items
                            ?.filter((x) => (x.materialName || '').trim().toLowerCase() === rowMatKey)
                            .reduce((s, x) => s + (Number(x.quantity) || 0), 0) || 0;
                        const maxFree = stock
                          ? Math.max(0, stock.remaining - stock.pendingMivOut + ownPriorQty)
                          : 0;
                        const postRemaining = maxFree - (Number(row.quantity) || 0);
                        const overLimit = row.materialName && Number(row.quantity) > maxFree;

                        const updateRow = (patch: Partial<MivMaterialItem>) => {
                          setMivForm((prev) => ({
                            ...prev,
                            items: (prev.items || []).map((x) => (x.id === row.id ? { ...x, ...patch } : x)),
                          }));
                        };

                        return (
                          <tr key={row.id} className="hover:bg-[#faf8f4]/70">
                            <td className="p-2 text-center font-bold text-stone-400">
                              {(idx + 1).toLocaleString('fa-IR')}
                            </td>
                            <td className="p-1.5">
                              <select
                                required
                                value={row.materialName || ''}
                                onChange={(e) => {
                                  const name = e.target.value;
                                  const found = balanceByName.get(name.trim().toLowerCase());
                                  updateRow({
                                    materialName: name,
                                    unit: found?.unit || '',
                                    materialType: found?.materialType || '',
                                  });
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-white border border-[#e5ded0] text-[11px] font-black text-stone-900 outline-none focus:border-amber-500 min-w-[200px]"
                              >
                                <option value="">انتخاب مصالح تاییدشده...</option>
                                {balanceRows.map((b) => {
                                  const bOwnPrior =
                                    prevEditedRec?.items
                                      ?.filter((x) => (x.materialName || '').trim().toLowerCase() === b.key)
                                      .reduce((s, x) => s + (Number(x.quantity) || 0), 0) || 0;
                                  const bAvail = Math.max(0, b.remaining - b.pendingMivOut + bOwnPrior);
                                  return (
                                    <option key={b.key} value={b.materialName}>
                                      {b.materialName} — آزاد: {bAvail.toLocaleString('fa-IR')} {b.unit}
                                      {b.quarantineIn > 0 ? ` (قرنطینه: ${b.quarantineIn})` : ''}
                                    </option>
                                  );
                                })}
                              </select>
                            </td>
                            <td className="p-2 text-center font-black tabular-nums whitespace-nowrap">
                              <span className="text-emerald-700">{maxFree.toLocaleString('fa-IR')}</span>
                              {stock && stock.pendingMivOut - ownPriorQty > 0 && (
                                <span className="block text-[9px] text-amber-600">
                                  رزرو در جریان: {(stock.pendingMivOut - ownPriorQty).toLocaleString('fa-IR')}
                                </span>
                              )}
                              {stock && stock.quarantineIn > 0 && (
                                <span className="block text-[9px] text-sky-600">
                                  قرنطینه: {stock.quarantineIn.toLocaleString('fa-IR')}
                                </span>
                              )}
                            </td>
                            <td className="p-1.5 text-center">
                              <AutoWidthInput
                                type="number"
                                step="any"
                                value={row.quantity || ''}
                                placeholder="0"
                                minWidthClass="min-w-[75px]"
                                className={`border font-black text-center ${
                                  overLimit
                                    ? 'bg-rose-50 border-rose-500 text-rose-700'
                                    : 'bg-white border-[#e5ded0] text-stone-900 focus:border-amber-500'
                                }`}
                                onChange={(val) => updateRow({ quantity: Number(val) })}
                              />
                            </td>
                            <td className="p-2 text-center font-bold text-stone-500 whitespace-nowrap">
                              {row.unit || '---'}
                            </td>
                            <td className="p-1.5 text-center">
                              <AutoWidthInput
                                type="number"
                                step="any"
                                value={row.wastageQty || ''}
                                placeholder="0"
                                minWidthClass="min-w-[60px]"
                                className="bg-[#faf8f4] border border-[#e5ded0] text-center font-bold text-stone-700"
                                onChange={(val) => updateRow({ wastageQty: Number(val) })}
                              />
                            </td>
                            <td className="p-2 text-center font-black tabular-nums whitespace-nowrap">
                              <span className={postRemaining < 0 ? 'text-rose-600' : 'text-stone-800'}>
                                {row.materialName ? postRemaining.toLocaleString('fa-IR') : '---'}
                              </span>
                            </td>
                            <td className="p-1.5 text-center">
                              <AutoWidthInput
                                value={row.wbsCode}
                                list="materials-wbs-datalist"
                                placeholder="WBS"
                                minWidthClass="min-w-[70px]"
                                className="bg-[#faf8f4] border border-[#e5ded0] font-mono text-center text-stone-700"
                                onChange={(val) => updateRow({ wbsCode: val })}
                              />
                            </td>
                            <td className="p-1.5">
                              <AutoWidthInput
                                value={row.remarks}
                                placeholder="توضیح مصرف..."
                                minWidthClass="min-w-[110px]"
                                className="bg-[#faf8f4] border border-[#e5ded0] text-stone-700"
                                onChange={(val) => updateRow({ remarks: val })}
                              />
                            </td>
                            <td className="p-1.5 text-center">
                              <button
                                type="button"
                                disabled={(mivForm.items || []).length <= 1}
                                onClick={() =>
                                  setMivForm((prev) => ({
                                    ...prev,
                                    items: (prev.items || []).filter((x) => x.id !== row.id),
                                  }))
                                }
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-30"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {renderOrgApprovalPanel(mivForm, (roleId, field, value) => {
                const key = `${roleId}Approval`;
                setMivForm((prev: any) => ({
                  ...prev,
                  [key]: { ...(prev[key] || {}), [field]: value },
                }));
              })}
            </div>

            <div className="px-6 py-4 bg-[#faf8f4] border-t border-[#e5ded0] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setFormModalType(null)}
                className="px-5 py-2.5 rounded-xl bg-white border border-[#e5ded0] text-stone-700 text-xs font-black hover:bg-stone-100"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-6 py-2.5 rounded-xl bg-stone-900 text-[#ffc745] text-xs font-black flex items-center gap-2 hover:bg-stone-800 shadow-sm"
              >
                <Save size={15} />
                <span>ثبت حواله خروج</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 3. MRV FORM MODAL */}
      {formModalType === 'MRV' && (
        <div className="fixed inset-0 z-[150] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto" dir="rtl">
          <form
            onSubmit={handleSaveMrv}
            className="bg-white rounded-[2rem] border border-[#e5ded0] w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden my-auto"
          >
            <div className="px-6 py-4 bg-[#faf8f4] border-b border-[#e5ded0] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center">
                  <RotateCcw size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-stone-900">ثبت برگ برگشت مصالح مازاد به انبار (MRV)</h3>
                  <p className="text-[11px] font-bold text-stone-500">
                    پس از تایید گردش کار، مقادیر برگشتی مجدداً به موجودی آزاد انبار اضافه می‌شوند
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setFormModalType(null)} className="p-2 rounded-xl hover:bg-stone-200 text-stone-500">
                <X size={20} />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              {formValidationError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-black">
                  {formValidationError}
                </div>
              )}
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 bg-[#faf8f4] p-4 rounded-2xl border border-[#e5ded0]">
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">سریال برگشتی</label>
                  <input
                    required
                    value={mrvForm.serialNumber || ''}
                    onChange={(e) => setMrvForm((p) => ({ ...p, serialNumber: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-black"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">تاریخ</label>
                  <ShamsiDatePicker
                    value={mrvForm.date || ''}
                    onChange={(val) => setMrvForm((p) => ({ ...p, date: val }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">شماره حواله عطف (MIV)</label>
                  <input
                    value={mrvForm.linkedMivSerial || ''}
                    onChange={(e) => setMrvForm((p) => ({ ...p, linkedMivSerial: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">برگشت‌دهنده</label>
                  <input
                    required
                    value={mrvForm.returnedBy || ''}
                    onChange={(e) => setMrvForm((p) => ({ ...p, returnedBy: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">محل جبهه کاری مبدا</label>
                  <input
                    value={mrvForm.sourceLocation || ''}
                    onChange={(e) => setMrvForm((p) => ({ ...p, sourceLocation: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">انبار مقصد</label>
                  <input
                    value={mrvForm.storageLocation || ''}
                    onChange={(e) => setMrvForm((p) => ({ ...p, storageLocation: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold"
                  />
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-[#e5ded0]">
                <table className="w-full border-collapse text-right text-xs">
                  <thead className="bg-[#faf8f4] text-stone-600 font-black border-b border-[#e5ded0]">
                    <tr>
                      <th className="p-2.5">انتخاب مصالح</th>
                      <th className="p-2.5 text-center">مقدار برگشتی</th>
                      <th className="p-2.5 text-center">واحد</th>
                      <th className="p-2.5">علت / توضیحات</th>
                      <th className="p-2.5 text-center">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ece5d8]">
                    {(mrvForm.items || []).map((row) => (
                      <tr key={row.id}>
                        <td className="p-2">
                          <select
                            required
                            value={row.materialName || ''}
                            onChange={(e) => {
                              const found = balanceByName.get(e.target.value.trim().toLowerCase());
                              setMrvForm((p) => ({
                                ...p,
                                items: (p.items || []).map((x) =>
                                  x.id === row.id
                                    ? {
                                        ...x,
                                        materialName: e.target.value,
                                        unit: found?.unit || '',
                                        materialType: found?.materialType || '',
                                      }
                                    : x,
                                ),
                              }));
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#e5ded0] font-black text-xs"
                          >
                            <option value="">انتخاب کالا...</option>
                            {balanceRows.map((b) => (
                              <option key={b.key} value={b.materialName}>
                                {b.materialName} ({b.unit})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2 text-center">
                          <AutoWidthInput
                            type="number"
                            step="any"
                            value={row.quantity || ''}
                            placeholder="0"
                            minWidthClass="min-w-[75px]"
                            className="bg-white border border-[#e5ded0] text-center font-black"
                            onChange={(val) =>
                              setMrvForm((p) => ({
                                ...p,
                                items: (p.items || []).map((x) =>
                                  x.id === row.id ? { ...x, quantity: Number(val) } : x,
                                ),
                              }))
                            }
                          />
                        </td>
                        <td className="p-2 text-center font-bold text-stone-500">{row.unit || '---'}</td>
                        <td className="p-2">
                          <input
                            value={row.remarks || ''}
                            onChange={(e) =>
                              setMrvForm((p) => ({
                                ...p,
                                items: (p.items || []).map((x) =>
                                  x.id === row.id ? { ...x, remarks: e.target.value } : x,
                                ),
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#e5ded0] text-xs"
                            placeholder="مازاد بتن‌ریزی، سالم و قابل مصرف مجدد..."
                          />
                        </td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            disabled={(mrvForm.items || []).length <= 1}
                            onClick={() =>
                              setMrvForm((p) => ({
                                ...p,
                                items: (p.items || []).filter((x) => x.id !== row.id),
                              }))
                            }
                            className="p-1 text-rose-500 disabled:opacity-30"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                onClick={() =>
                  setMrvForm((p) => ({
                    ...p,
                    items: [
                      ...(p.items || []),
                      { id: Math.random().toString(36).slice(2, 11), materialName: '', quantity: 0, unit: '' },
                    ],
                  }))
                }
                className="px-3 py-1.5 rounded-xl bg-stone-100 text-stone-800 text-xs font-black"
              >
                + افزودن ردیف
              </button>
            </div>
            <div className="px-6 py-4 bg-[#faf8f4] border-t border-[#e5ded0] flex justify-end gap-3">
              <button type="button" onClick={() => setFormModalType(null)} className="px-4 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black">
                انصراف
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-black">
                ثبت برگ برگشت
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 4. STOCKTAKING FORM MODAL */}
      {formModalType === 'STOCKTAKING' && (
        <div className="fixed inset-0 z-[150] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto" dir="rtl">
          <form
            onSubmit={handleSaveStocktaking}
            className="bg-white rounded-[2rem] border border-[#e5ded0] w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden my-auto"
          >
            <div className="px-6 py-4 bg-[#faf8f4] border-b border-[#e5ded0] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-stone-900 text-[#ffc745] flex items-center justify-center">
                  <ClipboardList size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-stone-900">صورت‌جلسه انبارگردانی و تعدیل موجودی فیزیکی</h3>
                  <p className="text-[11px] font-bold text-stone-500">
                    اختلاف شمارش فیزیکی با موجودی دفتری پس از تایید، مانده انبار را هم‌تراز می‌کند
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setFormModalType(null)} className="p-2 rounded-xl hover:bg-stone-200 text-stone-500">
                <X size={20} />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-[#faf8f4] p-4 rounded-2xl border border-[#e5ded0]">
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">شماره صورت‌جلسه</label>
                  <input
                    required
                    value={stockForm.serialNumber || ''}
                    onChange={(e) => setStockForm((p) => ({ ...p, serialNumber: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-black"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">تاریخ شمارش</label>
                  <ShamsiDatePicker
                    value={stockForm.date || ''}
                    onChange={(val) => setStockForm((p) => ({ ...p, date: val }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">مسئول انبارگردانی</label>
                  <input
                    required
                    value={stockForm.countManager || ''}
                    onChange={(e) => setStockForm((p) => ({ ...p, countManager: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-500 block mb-1">محل انبار</label>
                  <input
                    value={stockForm.storageLocation || ''}
                    onChange={(e) => setStockForm((p) => ({ ...p, storageLocation: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold"
                  />
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-[#e5ded0]">
                <table className="w-full border-collapse text-right text-xs">
                  <thead className="bg-[#faf8f4] text-stone-600 font-black border-b border-[#e5ded0]">
                    <tr>
                      <th className="p-2.5">نام کالا</th>
                      <th className="p-2.5 text-center">واحد</th>
                      <th className="p-2.5 text-center">مانده دفتری</th>
                      <th className="p-2.5 text-center">شمارش واقعی</th>
                      <th className="p-2.5 text-center">اختلاف (تعدیل)</th>
                      <th className="p-2.5">توضیح مغایرت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ece5d8]">
                    {(stockForm.items || []).map((row) => {
                      const diff = Math.round(((Number(row.countedQty) || 0) - (Number(row.bookQty) || 0)) * 1000) / 1000;
                      return (
                        <tr key={row.id}>
                          <td className="p-2.5 font-black text-stone-900">{row.materialName || '---'}</td>
                          <td className="p-2.5 text-center font-bold text-stone-500">{row.unit}</td>
                          <td className="p-2.5 text-center font-mono font-bold text-stone-700">
                            {row.bookQty.toLocaleString('fa-IR')}
                          </td>
                          <td className="p-2 text-center">
                            <AutoWidthInput
                              type="number"
                              step="any"
                              value={row.countedQty}
                              minWidthClass="min-w-[80px]"
                              className="bg-white border border-[#e5ded0] text-center font-black"
                              onChange={(val) =>
                                setStockForm((p) => ({
                                  ...p,
                                  items: (p.items || []).map((x) =>
                                    x.id === row.id ? { ...x, countedQty: Number(val) } : x,
                                  ),
                                }))
                              }
                            />
                          </td>
                          <td className="p-2.5 text-center font-mono font-black">
                            <span
                              className={`px-2 py-0.5 rounded-lg ${
                                diff > 0
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : diff < 0
                                    ? 'bg-rose-50 text-rose-700'
                                    : 'bg-stone-100 text-stone-500'
                              }`}
                            >
                              {diff > 0 ? `+${diff}` : diff}
                            </span>
                          </td>
                          <td className="p-2">
                            <input
                              value={row.reason || ''}
                              onChange={(e) =>
                                setStockForm((p) => ({
                                  ...p,
                                  items: (p.items || []).map((x) =>
                                    x.id === row.id ? { ...x, reason: e.target.value } : x,
                                  ),
                                }))
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-[#e5ded0] text-xs"
                              placeholder="علت کسری یا اضافی انبار..."
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="px-6 py-4 bg-[#faf8f4] border-t border-[#e5ded0] flex justify-end gap-3">
              <button type="button" onClick={() => setFormModalType(null)} className="px-4 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black">
                انصراف
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-stone-900 text-[#ffc745] text-xs font-black">
                ثبت صورت‌جلسه انبارگردانی
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 5. CATALOG THRESHOLDS & BOM ESTIMATE MODAL */}
      {formModalType === 'CATALOG' && (
        <div className="fixed inset-0 z-[150] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto" dir="rtl">
          <div className="bg-white rounded-[2rem] border border-[#e5ded0] w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden my-auto">
            <div className="px-6 py-4 bg-[#faf8f4] border-b border-[#e5ded0] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-stone-900 text-[#ffc745] flex items-center justify-center">
                  <Sliders size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-stone-900">تنظیمات کاتالوگ مصالح، نقطه سفارش و برآورد BOM</h3>
                  <p className="text-[11px] font-bold text-stone-500">
                    تعریف حداقل موجودی ایمنی (Min Stock)، سقف برآورد پیمان، درصد پرت مجاز و شمول مصالح پای‌کار
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setFormModalType(null)} className="p-2 rounded-xl hover:bg-stone-200 text-stone-500">
                <X size={20} />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    setCatalogDraft((p) => [
                      ...p,
                      {
                        id: Math.random().toString(36).slice(2, 11),
                        projectId: selectedProjectId,
                        materialName: '',
                        materialType: 'سیمان',
                        unit: 'کیسه',
                        minStockLevel: 50,
                        wastageLimitPercent: 5,
                        estimatedBoqQty: 0,
                        standardUnitPrice: 0,
                        onSiteEligible: false,
                      },
                    ])
                  }
                  className="px-3.5 py-2 rounded-xl bg-stone-900 text-[#ffc745] text-xs font-black flex items-center gap-1"
                >
                  <Plus size={14} /> تعریف کالای جدید در کاتالوگ
                </button>
              </div>
              <div className="overflow-x-auto rounded-2xl border border-[#e5ded0]">
                <table className="w-full border-collapse text-right text-xs">
                  <thead className="bg-[#faf8f4] text-stone-600 font-black border-b border-[#e5ded0]">
                    <tr>
                      <th className="p-2.5">نوع مصالح</th>
                      <th className="p-2.5">نام کالا</th>
                      <th className="p-2.5 text-center">واحد</th>
                      <th className="p-2.5 text-center">نقطه سفارش (Min)</th>
                      <th className="p-2.5 text-center">برآورد کل پیمان (BOM)</th>
                      <th className="p-2.5 text-center">پرت مجاز ٪</th>
                      <th className="p-2.5 text-center">بهای معیار (ریال)</th>
                      <th className="p-2.5 text-center">پای‌کار</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ece5d8]">
                    {catalogDraft.map((row) => {
                      const upd = (patch: Partial<MaterialCatalogSetting>) =>
                        setCatalogDraft((p) => p.map((x) => (x.id === row.id ? { ...x, ...patch } : x)));
                      return (
                        <tr key={row.id}>
                          <td className="p-2">
                            <input
                              list="materials-types-datalist"
                              value={row.materialType}
                              onChange={(e) => upd({ materialType: e.target.value })}
                              className="w-28 px-2 py-1.5 rounded-lg border border-[#e5ded0] text-xs font-bold"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              value={row.materialName}
                              onChange={(e) => upd({ materialName: e.target.value })}
                              className="w-44 px-2 py-1.5 rounded-lg border border-[#e5ded0] text-xs font-black"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <input
                              list="materials-units-datalist"
                              value={row.unit}
                              onChange={(e) => upd({ unit: e.target.value })}
                              className="w-20 px-2 py-1.5 rounded-lg border border-[#e5ded0] text-xs text-center font-bold"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <input
                              type="number"
                              value={row.minStockLevel || ''}
                              onChange={(e) => upd({ minStockLevel: Number(e.target.value) })}
                              className="w-20 px-2 py-1.5 rounded-lg border border-[#e5ded0] text-xs text-center font-black"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <input
                              type="number"
                              value={row.estimatedBoqQty || ''}
                              onChange={(e) => upd({ estimatedBoqQty: Number(e.target.value) })}
                              className="w-24 px-2 py-1.5 rounded-lg border border-[#e5ded0] text-xs text-center font-black"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <input
                              type="number"
                              value={row.wastageLimitPercent || ''}
                              onChange={(e) => upd({ wastageLimitPercent: Number(e.target.value) })}
                              className="w-16 px-2 py-1.5 rounded-lg border border-[#e5ded0] text-xs text-center font-bold"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <input
                              type="number"
                              value={row.standardUnitPrice || ''}
                              onChange={(e) => upd({ standardUnitPrice: Number(e.target.value) })}
                              className="w-28 px-2 py-1.5 rounded-lg border border-[#e5ded0] text-xs text-center font-mono font-bold"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <input
                              type="checkbox"
                              checked={!!row.onSiteEligible}
                              onChange={(e) => upd({ onSiteEligible: e.target.checked })}
                              className="w-4 h-4 accent-emerald-600"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="px-6 py-4 bg-[#faf8f4] border-t border-[#e5ded0] flex justify-end gap-3">
              <button type="button" onClick={() => setFormModalType(null)} className="px-4 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black">
                انصراف
              </button>
              <button type="button" onClick={handleSaveCatalog} className="px-6 py-2 rounded-xl bg-stone-900 text-[#ffc745] text-xs font-black">
                ذخیره تنظیمات کاتالوگ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Standalone Workflow Modal (used when mounted outside TechnicalOffice) */}
      {standaloneWfOpen && standaloneWfItem && standaloneWfAction && (
        <div className="fixed inset-0 z-[200] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl w-full max-w-md border border-[#e5ded0] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#faf8f4] border-b border-[#e5ded0] flex justify-between items-center">
              <h3 className="text-sm font-black text-stone-900">
                اقدام گردش کار: {WorkflowService.getActionLabel(standaloneWfAction, userOrgType, currentUser?.id)}
              </h3>
              <button type="button" onClick={() => setStandaloneWfOpen(false)} className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-500">
                <X size={18} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-[11px] font-black text-stone-600 block mb-1.5">گیرنده / ارجاع به</label>
                <select
                  value={standaloneWfAssignee}
                  onChange={(e) => setStandaloneWfAssignee(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold outline-none"
                >
                  <option value="">انتخاب کاربر مسئول (اختیاری در تایید نهایی)...</option>
                  {standaloneWfOrgUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {formatUserDisplayFormal(u)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-black text-stone-600 block mb-1.5">توضیحات / دستور کارشناسی</label>
                <textarea
                  rows={3}
                  value={standaloneWfComment}
                  onChange={(e) => setStandaloneWfComment(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold outline-none"
                  placeholder="شرح اقدام یا ملاحظات..."
                />
              </div>
              {currentUser && standaloneWfAction && standaloneWfAction !== 'REJECT' && (
                <SignaturePreviewCard
                  user={currentUser}
                  signature={
                    HRService.getUserSignature(currentUser) ||
                    (currentUser as any)?.signature ||
                    HRService.generateDefaultSignature(currentUser)
                  }
                />
              )}
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setStandaloneWfOpen(false)} className="flex-1 py-2.5 rounded-xl bg-stone-100 text-stone-700 text-xs font-black">
                  انصراف
                </button>
                <button type="button" onClick={confirmStandaloneWorkflow} className="flex-1 py-2.5 rounded-xl bg-stone-900 text-[#ffc745] text-xs font-black">
                  تایید و ثبت اقدام
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Standalone History Modal */}
      {standaloneHistoryItem && (
        <div className="fixed inset-0 z-[200] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl w-full max-w-lg max-h-[80vh] flex flex-col border border-[#e5ded0] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#faf8f4] border-b border-[#e5ded0] flex justify-between items-center">
              <h3 className="text-sm font-black text-stone-900 flex items-center gap-2">
                <ScrollText size={18} className="text-amber-600" />
                <span>تاریخچه گردش کار سند {standaloneHistoryItem.serialNumber}</span>
              </h3>
              <button type="button" onClick={() => setStandaloneHistoryItem(null)} className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-500">
                <X size={18} />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-3">
              {(!standaloneHistoryItem.workflowHistory || standaloneHistoryItem.workflowHistory.length === 0) ? (
                <p className="text-center text-xs font-bold text-stone-400 py-8">سابقه‌ای ثبت نشده است.</p>
              ) : (
                [...standaloneHistoryItem.workflowHistory]
                  .sort((a, b) => b.timestamp - a.timestamp)
                  .map((ev: any) => (
                    <div key={ev.id} className="p-3 rounded-2xl bg-[#faf8f4] border border-[#e5ded0] text-xs space-y-1.5">
                      <div className="flex justify-between font-black text-stone-900">
                        <span>{WorkflowService.getActionLabel(ev.action, undefined, ev.actorUserId)}</span>
                        <span className="text-[10px] text-stone-400">{new Date(ev.timestamp).toLocaleString('fa-IR')}</span>
                      </div>
                      <WorkflowHistoryParticipants event={ev} />
                      {ev.comment && <div className="text-[11px] text-stone-500 italic">«{ev.comment}»</div>}
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* In-app Delete Confirmation Modal */}
      {deleteConfirmTarget && (
        <div className="fixed inset-0 z-[220] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl w-full max-w-md border border-[#e5ded0] shadow-2xl overflow-hidden animate-fadeIn">
            <div className="px-6 py-4 bg-rose-50 border-b border-rose-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-rose-700 font-black text-sm">
                <div className="w-9 h-9 rounded-2xl bg-rose-100 flex items-center justify-center">
                  <Trash2 size={18} className="text-rose-600" />
                </div>
                <span>تایید حذف سند کنترل مصالح</span>
              </div>
              <button
                type="button"
                onClick={() => setDeleteConfirmTarget(null)}
                className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-500 transition-colors"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs font-bold text-stone-700 leading-relaxed">
                آیا از حذف <span className="font-black text-stone-950">{deleteConfirmTarget.docTypeLabel}</span> به شماره{' '}
                <span className="font-mono font-black text-rose-700 bg-rose-50 px-2 py-0.5 rounded-lg border border-rose-200">
                  {deleteConfirmTarget.serialNumber}
                </span>{' '}
                اطمینان دارید؟
              </p>
              <p className="text-[11px] font-bold text-stone-500 bg-[#faf8f4] border border-[#e5ded0] rounded-2xl p-3">
                با تایید حذف، این سند به صورت کامل از فهرست اسناد و محاسبات موجودی انبار حذف خواهد شد و قابل بازگشت نیست.
              </p>
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmTarget(null)}
                  className="flex-1 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-black transition-colors cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const confirmFn = deleteConfirmTarget.onConfirm;
                    setDeleteConfirmTarget(null);
                    confirmFn();
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Trash2 size={14} />
                  <span>بله، حذف شود</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unified 6-Report Official A4 Print & Preview Modal */}
      <MaterialsOfficialPrintModal
        isOpen={printModalOpen}
        onClose={() => setPrintModalOpen(false)}
        initialState={printModalInitial}
        project={currentProject}
        workspaceInput={materialsWorkspaceInput}
        hasActiveFilters={hasActivePrintFilters}
        activeFiltersSummary={activePrintFiltersSummary}
      />

      {/* Shared Datalists */}
      <datalist id="materials-types-datalist">
        {MATERIAL_TYPES_SUGGESTIONS.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <datalist id="materials-units-datalist">
        {UNIT_SUGGESTIONS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <datalist id="materials-names-datalist">
        {knownMaterialNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <datalist id="materials-wbs-datalist">
        {wbsCodeRichOptions.map((o) => (
          <option key={o.code} value={o.code}>
            {o.label}
          </option>
        ))}
      </datalist>
    </div>
  );
};

export default MaterialsControlTab;
