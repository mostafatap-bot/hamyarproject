import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import { 
  FileText, Plus, Search, Filter, Trash2, Edit2, Calendar, FileCheck, AlertTriangle, 
  DollarSign, Landmark, ShieldCheck, ChevronRight, ChevronDown, CheckCircle2, History, MessageSquare, 
  Paperclip, ArrowRightLeft, BookOpen, Layers, Users, Download, Eye, ExternalLink, RefreshCw, Clock, FolderKanban,
  FileSpreadsheet, Upload, Printer, Scale, ShieldAlert, TrendingUp, Award, FolderOpen, Check, X
} from 'lucide-react';
import { MOCK_PROJECTS, INITIAL_CONTRACTS } from '../constants';
import { SystemAdminService } from '../services/systemAdminService';
import { DocumentCascadeService } from '../services/documentCascadeService';
import { 
  Project, 
  WorkflowStatus, 
  CbsContract, 
  ContractStatus, 
  ContractType, 
  CbsMappingItem, 
  ContractWarranty, 
  ContractRevision, 
  ContractAttachment, 
  ContractNote, 
  ContractAuditLog 
} from '../types';
import { ShamsiDatePicker } from '../components/ShamsiDatePicker';
import { getTodayShamsi, calculateActivityPlannedProgress, parseShamsiDate, jalaliToDayNumber, addDaysToShamsiDate } from '../utils/dateUtils';
import { ContractWizardModal } from '../components/contracts/ContractWizardModal';
import { PlanningV2Store } from '../src/planning/v2';
import { escapeHtml } from '../services/officialReportTemplate';
import { appToast } from '../components/ui';
import { computeContractLegalFinancials } from '../services/contractLegalMetricsService';

// Initial Mock Contracts Data is now imported from ../constants


export default function CbsContracts() {
  const currentUser = useMemo(() => SystemAdminService.getCurrentUser(), []);
  const isSystemAdminUser = useMemo(() => DocumentCascadeService.isSystemAdminUser(currentUser), [currentUser]);
  const [projects, setProjects] = useState<Project[]>(() => {
    try {
      const saved = localStorage.getItem('hamyar_projects');
      if (saved) {
        const loaded = JSON.parse(saved);
        if (Array.isArray(loaded)) {
          return loaded.filter((p: any) => p.id !== '2' && !String(p.title || '').includes('تصفیه‌خانه مرکزی') && !String(p.title || '').includes('تسویه خانه مرکزی') && !String(p.title || '').includes('نیایش'));
        }
      }
    } catch (e) {}
    return MOCK_PROJECTS;
  });

  const isEmployerPmorWS = useMemo(() => {
    if (!currentUser) return false;
    if (isSystemAdminUser) return true;
    const userOrg = SystemAdminService.getOrganization(currentUser.orgId);
    const isEmployer = Boolean(userOrg && userOrg.type === 'EMPLOYER');
    if (!isEmployer) return false;
    const jobLevel = (currentUser.jobLevel || '').trim();
    const jobTitle = (currentUser.jobTitle || '').trim();
    const role = currentUser.role;

    const isPM = role === 'ORG_ADMIN' || jobLevel.includes('مدیر پروژه') || jobLevel.includes('مدیر ارشد سازمان') || jobTitle.includes('مدیر پروژه') || jobTitle.includes('مدیر ارشد سازمان');
    const isWS = role === 'ORG_MANAGER' || jobLevel.includes('سرپرست کارگاه') || jobTitle.includes('سرپرست کارگاه');

    return isPM || isWS;
  }, [currentUser, isSystemAdminUser]);

  const assertCanMutateContract = (contractOrProjectId?: string | null, requireSystemAdmin = false): boolean => {
    if (isSystemAdminUser) return true;
    if (requireSystemAdmin) {
      appToast.error('این عملیات حساس فقط توسط مدیر کل سیستم مجاز است.');
      return false;
    }
    const targetProj = projects.find(
      (p) => String(p.id).trim() === String(contractOrProjectId || '').trim()
    );
    if (!isEmployerPmorWS) {
      appToast.error('شما مجوز ویرایش یا تغییر در اطلاعات این قرارداد CBS را ندارید.');
      return false;
    }
    if (targetProj && targetProj.status === 'ARCHIVED') {
      appToast.error('قرارداد بایگانی‌شده است و امکان تغییر آن وجود ندارد.');
      return false;
    }
    const isPendingDraft =
      targetProj &&
      (targetProj.approvalStatus === 'PENDING_APPROVAL' || targetProj.approvalStatus === 'REJECTED');
    if (!isPendingDraft) {
      appToast.error(
        'تغییر ساختار، الحاقیه‌ها یا مشخصات پایه قرارداد ابلاغ‌شده فقط از طریق مدیر کل سیستم یا درخواست ویرایش پیمان امکان‌پذیر است.'
      );
      return false;
    }
    const isOwnDraft =
      String(targetProj.employerOrgId || '').trim() === String(currentUser?.orgId || '').trim() ||
      String(targetProj.createdByOrgId || '').trim() === String(currentUser?.orgId || '').trim() ||
      String(targetProj.createdByUsername || '').trim().toLowerCase() ===
        String(currentUser?.username || '').trim().toLowerCase();
    if (!isOwnDraft) {
      appToast.error('شما فقط مجاز به ویرایش پیش‌نویس قراردادهای ثبت‌شده توسط سازمان کارفرمای خود هستید.');
      return false;
    }
    return true;
  };

  const isProjectAllocatedByAdmin = (project: Project | undefined | null): boolean => {
    if (!project) return false;
    if (project.status === 'REGISTERED') {
      const accessList = SystemAdminService.getAccess();
      const hasActiveAccess = accessList.some(a => String(a.projectId).trim() === String(project.id).trim() && a.isActive);
      if (!hasActiveAccess) {
        return false; // Not allocated yet by System Admin
      }
    }
    return true; // Allocated
  };

  const isOwnUnallocatedEmployerProject = (project: Project | undefined | null): boolean => {
    if (!project || !isEmployerPmorWS || !currentUser) return false;
    const userOrgId = String(currentUser.orgId || '').trim();
    const userId = String(currentUser.id || '').trim();
    const username = String(currentUser.username || '').trim().toLowerCase();
    return Boolean(
      (userOrgId &&
        (String(project.employerOrgId || '').trim() === userOrgId ||
          String(project.createdByOrgId || '').trim() === userOrgId)) ||
        (userId && String(project.createdByUserId || '').trim() === userId) ||
        (username && String(project.createdByUsername || '').trim().toLowerCase() === username)
    );
  };

  const accessibleProjects = useMemo(() => {
    return projects.filter(p => {
      if (currentUser?.role === 'SYSTEM_ADMIN') return true;
      const isAllocated = isProjectAllocatedByAdmin(p);
      
      // Before project allocation by System Admin: ONLY the owning Employer organization's PM / Site Supervisor can view it
      if (!isAllocated) {
        return isOwnUnallocatedEmployerProject(p);
      }
      
      // After project allocation by System Admin:
      return SystemAdminService.canUserAccessProject(p.id, currentUser);
    });
  }, [projects, currentUser, isEmployerPmorWS]);

  const [contracts, setContracts] = useState<CbsContract[]>(() => {
    const saved = localStorage.getItem('hamyar_cbs_contracts');
    if (saved && saved !== '[]') {
      try {
        const loaded = JSON.parse(saved);
        if (Array.isArray(loaded)) {
          const cleaned = loaded.filter((c: any) => c.projectId !== '2' && c.id !== 'con-cbs-main' && !String(c.title || '').includes('تصفیه‌خانه مرکزی') && !String(c.title || '').includes('تسویه خانه مرکزی'));
          return cleaned;
        }
      } catch (e) {
        console.error("Error parsing hamyar_cbs_contracts", e);
      }
    }
    return INITIAL_CONTRACTS;
  });

  useEffect(() => {
    const syncExternal = () => {
      const saved = localStorage.getItem('hamyar_projects');
      if (saved) {
        try {
          const loaded = JSON.parse(saved);
          if (Array.isArray(loaded)) {
            const cleaned = loaded.filter((p: any) => p.id !== '2' && !String(p.title || '').includes('تصفیه‌خانه مرکزی') && !String(p.title || '').includes('تسویه خانه مرکزی') && !String(p.title || '').includes('نیایش'));
            setProjects((prev) => JSON.stringify(prev) === JSON.stringify(cleaned) ? prev : cleaned);
          }
        } catch {}
      }
      const savedContracts = localStorage.getItem('hamyar_cbs_contracts');
      if (savedContracts) {
        try {
          const loadedC = JSON.parse(savedContracts);
          if (Array.isArray(loadedC)) {
            const cleanedC = loadedC.filter((c: any) => c.projectId !== '2' && c.id !== 'con-cbs-main' && !String(c.title || '').includes('تصفیه‌خانه مرکزی') && !String(c.title || '').includes('تسویه خانه مرکزی'));
            setContracts((prev) => JSON.stringify(prev) === JSON.stringify(cleanedC) ? prev : cleanedC);
          }
        } catch {}
      }
    };
    const evs = ['storage', 'projects-updated', 'cbs-contracts-updated', 'cbs-nodes-updated', 'hamyar_remote_sync_completed', 'hamyar_database_restored'];
    evs.forEach((ev) => window.addEventListener(ev, syncExternal));
    return () => {
      evs.forEach((ev) => window.removeEventListener(ev, syncExternal));
    };
  }, []);

  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    const active = localStorage.getItem('hamyar_selected_project_id') || localStorage.getItem('hamyar_active_project_id');
    return (active && active !== '2') ? active : (accessibleProjects[0]?.id || '1');
  });

  useEffect(() => {
    if (accessibleProjects.length > 0 && !accessibleProjects.some(p => String(p.id) === String(selectedProjectId))) {
      setSelectedProjectId(String(accessibleProjects[0].id));
    }
  }, [accessibleProjects, selectedProjectId]);

  useEffect(() => {
    if (selectedProjectId) {
      localStorage.setItem('hamyar_selected_project_id', selectedProjectId);
      localStorage.setItem('hamyar_active_project_id', selectedProjectId);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    const handleProjectChanged = (e?: Event) => {
      const customEvent = e as CustomEvent<{ projectId: string }>;
      const newProjId = customEvent?.detail?.projectId || localStorage.getItem("hamyar_selected_project_id");
      if (newProjId && newProjId !== selectedProjectId) {
        setSelectedProjectId(newProjId);
      }
    };
    window.addEventListener("project-changed", handleProjectChanged);
    window.addEventListener("storage", handleProjectChanged);
    return () => {
      window.removeEventListener("project-changed", handleProjectChanged);
      window.removeEventListener("storage", handleProjectChanged);
    };
  }, [selectedProjectId]);

  const activeProject = useMemo(() => {
    return accessibleProjects.find(p => String(p.id) === String(selectedProjectId)) || projects.find(p => String(p.id) === String(selectedProjectId));
  }, [accessibleProjects, projects, selectedProjectId]);

  const activeCurrency = useMemo(() => {
    return activeProject?.currency || 'ریال';
  }, [activeProject]);

  const cbsNodes = useMemo(() => {
    const saved = localStorage.getItem('hamyar_cbs_nodes');
    if (!saved) return [];
    try {
      return JSON.parse(saved).filter((n: any) => String(n.projectId).trim() === String(selectedProjectId).trim());
    } catch (e) {
      console.error("Error parsing hamyar_cbs_nodes", e);
      return [];
    }
  }, [selectedProjectId]);
  const [activeTab, setActiveTab] = useState<'registry' | 'dashboard' | 'project-list'>('project-list');
  const [selectedContractId, setSelectedContractId] = useState<string | null>(null);
  const [detailSubTab, setDetailSubTab] = useState<'info' | 'wbs' | 'revisions' | 'warranties' | 'cbs' | 'workflow' | 'docs' | 'notes' | 'audit'>('info');
  
  // Search and Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [wbsSearchQuery, setWbsSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

  // Modal / Form States
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createModalTab, setCreateModalTab] = useState<'general' | 'wbs'>('general');
  const [modalImportedMapping, setModalImportedMapping] = useState<CbsMappingItem[] | null>(null);

  const handleAddModalWbsRow = () => {
    const current = modalImportedMapping || [];
    const nextNum = current.length + 1;
    const newRow: CbsMappingItem = {
      cbsCode: `WBS-1.${nextNum}`,
      description: `فعالیت ${nextNum}`,
      unit: 'مقطوع',
      quantity: 1,
      unitPrice: 0,
      allocatedAmount: 0,
      weightPercent: 0,
      baselineStartDate: newContractForm.startDate || '1405/01/01',
      baselineEndDate: newContractForm.initialEndDate || '1405/12/29',
      durationDays: 30
    };
    setModalImportedMapping([...current, newRow]);
  };

  const handleUpdateModalWbsRow = (index: number, field: keyof CbsMappingItem, value: any) => {
    if (!modalImportedMapping) return;
    const updated = [...modalImportedMapping];
    updated[index] = { ...updated[index], [field]: value };
    
    if (field === 'quantity' || field === 'unitPrice') {
      const q = Number(updated[index].quantity || 0);
      const p = Number(updated[index].unitPrice || 0);
      updated[index].allocatedAmount = q * p;
    }

    setModalImportedMapping(updated);

    const newTotal = updated.reduce((sum, item) => sum + (item.allocatedAmount || 0), 0);
    if (newTotal > 0) {
      setNewContractForm(prev => ({
        ...prev,
        initialAmount: newTotal,
        baseBudgetAmount: newTotal
      }));
    }
  };

  const handleDeleteModalWbsRow = (index: number) => {
    if (!modalImportedMapping) return;
    const updated = modalImportedMapping.filter((_, i) => i !== index);
    setModalImportedMapping(updated.length > 0 ? updated : null);
  };
  const [newContractForm, setNewContractForm] = useState<Partial<CbsContract>>({
    number: '',
    title: '',
    type: 'EPC',
    status: 'REGISTERED',
    employer: 'شرکت مهندسی آب و فاضلاب استان تهران',
    contractor: '',
    consultant: 'مهندسین مشاور آب‌سازه پایتخت',
    issueDate: '',
    startDate: '',
    duration: 365,
    initialAmount: 0,
    baseBudgetAmount: 0,
    currency: 'ریال',
    exchangeRate: 1,
    paymentTerms: '',
    billingPeriod: 'ماهانه',
    adjustmentPeriod: 'فاقد تعدیل',
    advancePaymentPercent: 10,
    goodPerformanceRetentionPercent: 10,
    insurancePercent: 5,
    taxPercent: 3,
    isTaxExempt: false,
    specialConditions: '',
  });

  // Revisions & Guarantees Forms States inside Details
  const [isAddRevisionOpen, setIsAddRevisionOpen] = useState(false);
  const [newRevisionForm, setNewRevisionForm] = useState<Partial<ContractRevision>>({
    version: '',
    type: 'AMENDMENT',
    changesDescription: '',
    amountDifference: 0,
    durationDifference: 0,
    status: 'APPROVED'
  });

  const [isAddWarrantyOpen, setIsAddWarrantyOpen] = useState(false);
  const [newWarrantyForm, setNewWarrantyForm] = useState<Partial<ContractWarranty>>({
    type: 'PERFORMANCE_BOND',
    issuerBank: '',
    referenceNumber: '',
    amount: 0,
    issueDate: '',
    expiryDate: '',
    status: 'ACTIVE',
    description: ''
  });

  // Notes Form State
  const [noteText, setNoteText] = useState('');

  // Editing states for Warranty, Revision, Contract, Inline WBS, and Document Control
  const [editingWarranty, setEditingWarranty] = useState<ContractWarranty | null>(null);
  const [editingRevision, setEditingRevision] = useState<ContractRevision | null>(null);
  const [editingContract, setEditingContract] = useState<CbsContract | null>(null);
  const [editingWbsRowIdx, setEditingWbsRowIdx] = useState<number | null>(null);
  const [editingWbsRowDraft, setEditingWbsRowDraft] = useState<CbsMappingItem | null>(null);
  const [collapsedWbsCodes, setCollapsedWbsCodes] = useState<Record<string, boolean>>({});
  const [docUploadCategory, setDocUploadCategory] = useState<NonNullable<ContractAttachment['category']>>('AGREEMENT');
  const [docFilterCategory, setDocFilterCategory] = useState<string>('ALL');

  // File Upload Ref
  const docFileInputRef = React.useRef<HTMLInputElement>(null);
  const wbsFileInputRef = React.useRef<HTMLInputElement>(null);

  // Excel Template Export for WBS & Schedule
  const handleDownloadWbsExcelTemplate = () => {
    const unitPriceCol = `قیمت واحد (${activeCurrency})`;
    const totalAmountCol = `مبلغ کل (${activeCurrency})`;
    const templateData = [
      {
        "کد WBS/CBS": "1.1",
        "عنوان فعالیت": "تجهیز کارگاه و کارهای مقدماتی",
        "واحد سنجش": "مقطوع",
        "حجم کل کار": 1,
        [unitPriceCol]: 2000000000,
        [totalAmountCol]: 2000000000,
        "وزن فیزیکی (٪)": 5,
        "تاریخ شروع اولیه": "1405/01/05",
        "تاریخ پایان اولیه": "1405/02/05",
        "مدت (روز)": 30,
        "کد پیش‌نیاز": ""
      },
      {
        "کد WBS/CBS": "1.2",
        "عنوان فعالیت": "خاکبرداری و گودبرداری",
        "واحد سنجش": "متر مکعب",
        "حجم کل کار": 12000,
        [unitPriceCol]: 250000,
        [totalAmountCol]: 3000000000,
        "وزن فیزیکی (٪)": 15,
        "تاریخ شروع اولیه": "1405/02/01",
        "تاریخ پایان اولیه": "1405/03/15",
        "مدت (روز)": 45,
        "کد پیش‌نیاز": "1.1"
      },
      {
        "کد WBS/CBS": "1.3",
        "عنوان فعالیت": "بتن‌ریزی فونداسیون و آرماتوربندی",
        "واحد سنجش": "متر مکعب",
        "حجم کل کار": 4500,
        [unitPriceCol]: 1800000,
        [totalAmountCol]: 8100000000,
        "وزن فیزیکی (٪)": 25,
        "تاریخ شروع اولیه": "1405/03/10",
        "تاریخ پایان اولیه": "1405/05/20",
        "مدت (روز)": 70,
        "کد پیش‌نیاز": "1.2"
      },
      {
        "کد WBS/CBS": "2.1",
        "عنوان فعالیت": "اجرای اسکلت اصلی سازه",
        "واحد سنجش": "تن",
        "حجم کل کار": 850,
        [unitPriceCol]: 15000000,
        [totalAmountCol]: 12750000000,
        "وزن فیزیکی (٪)": 35,
        "تاریخ شروع اولیه": "1405/05/01",
        "تاریخ پایان اولیه": "1405/09/30",
        "مدت (روز)": 150,
        "کد پیش‌نیاز": "1.3"
      },
      {
        "کد WBS/CBS": "2.2",
        "عنوان فعالیت": "سفت‌کاری و دیوارهای محوطه",
        "واحد سنجش": "متر مربع",
        "حجم کل کار": 15000,
        [unitPriceCol]: 800000,
        [totalAmountCol]: 12000000000,
        "وزن فیزیکی (٪)": 20,
        "تاریخ شروع اولیه": "1405/08/01",
        "تاریخ پایان اولیه": "1405/12/29",
        "مدت (روز)": 150,
        "کد پیش‌نیاز": "2.1"
      }
    ];

    const worksheet = XLSX.utils.json_to_sheet(templateData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "WBS_Schedule");
    XLSX.writeFile(workbook, "WBS_Schedule_Standard_Template.xlsx");
  };

  // Excel Import for WBS & Baseline Schedule
  const handleImportWbsExcel = (e: React.ChangeEvent<HTMLInputElement>, contractId: string) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = new Uint8Array(event.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const rawRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });

        if (!rawRows || rawRows.length === 0) {
          appToast.error('فایل اکسل انتخاب شده خالی است یا فرمت آن صحیح نمی‌باشد.');
          return;
        }

        // Find Header Row dynamically
        let headerIndex = -1;
        for (let i = 0; i < Math.min(rawRows.length, 50); i++) {
          const rowStr = (rawRows[i] || []).map((c: any) => String(c || '').trim().toLowerCase());
          if (rowStr.some((c: string) => c.includes('شرح') || c.includes('description') || c.includes('عنوان') || c.includes('activity') || c.includes('کد') || c.includes('wbs') || c.includes('cbs'))) {
            headerIndex = i;
            break;
          }
        }

        if (headerIndex === -1) {
          if (rawRows[0] && rawRows[0].length >= 2) headerIndex = 0;
          else throw new Error("سطر عنوان یافت نشد. لطفا از قالب نمونه استاندارد استفاده نمایید.");
        }

        const headerRow = (rawRows[headerIndex] || []).map((c: any) => String(c || '').trim().toLowerCase());
        
        // Map Columns with robust cleaning
        const cleanStr = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]/g, '');
        const getColIdx = (keywords: string[], excludeKeywords?: string[]) => {
          const cleanKeywords = keywords.map(cleanStr).filter(Boolean);
          const cleanExcludes = excludeKeywords ? excludeKeywords.map(cleanStr).filter(Boolean) : [];
          return headerRow.findIndex((h: string) => {
            const cleanH = cleanStr(h);
            if (!cleanH) return false;
            if (cleanExcludes.some(k => cleanH.includes(k) || k.includes(cleanH))) return false;
            return cleanKeywords.some(k => {
              if (k === cleanH) return true;
              if (k.length > 1 && cleanH.length > 1) {
                return cleanH.includes(k) || k.includes(cleanH);
              }
              return false;
            });
          });
        };

        const codeIdx = getColIdx(['کد', 'code', 'wbs', 'cbs', 'شماره', 'ردیف', 'item'], ['شرح', 'description', 'عنوان']);
        const descIdx = getColIdx(['شرح', 'description', 'عنوان', 'موضوع', 'activity', 'نام'], ['کد', 'code']);
        const unitIdx = getColIdx(['واحد', 'unit']);
        const qtyIdx = getColIdx(['حجم', 'مقدار', 'تعداد', 'quantity', 'qty', 'count', 'q', 'q.t.y', 'qnty', 'qnt', 'qt']);
        const priceIdx = getColIdx(['قیمت واحد', 'بهای واحد', 'نرخ', 'unit price', 'rate', 'unitprice']);
        const amountIdx = getColIdx(['مبلغ کل', 'قیمت کل', 'مبلغ تخصیص', 'بودجه', 'جمع کل', 'مبلغ', 'allocated amount', 'total price', 'amount', 'budget', 'allocatedamount'], ['قیمت واحد', 'بهای واحد', 'نرخ', 'unit price', 'rate']);
        const weightIdx = getColIdx(['وزن', 'weight', 'percent', 'درصد', 'سهم']);
        const startIdx = getColIdx(['شروع', 'start']);
        const endIdx = getColIdx(['پایان', 'end', 'خاتمه']);
        const durationIdx = getColIdx(['مدت', 'duration', 'days', 'روز']);
        const predecessorIdx = getColIdx(['پیش‌نیاز', 'پیشنیاز', 'predecessor', 'predecessors', 'dependency']);

        const importedMapping: CbsMappingItem[] = [];
        const newPlanningActivities: any[] = [];

        let totalContractVal = 0;

        const toEnglishDigits = (str: string): string => {
          return str
            .replace(/[۰-۹]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1776 + 48))
            .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1632 + 48));
        };

        const parseNum = (val: any, defaultVal: number): number => {
          if (val === undefined || val === null || val === '') return defaultVal;
          if (typeof val === 'number') return val;
          const cleaned = toEnglishDigits(String(val)).replace(/[^0-9.]/g, '');
          const parsed = parseFloat(cleaned);
          return isNaN(parsed) ? defaultVal : parsed;
        };

        for (let i = headerIndex + 1; i < rawRows.length; i++) {
          const row = rawRows[i];
          if (!row || row.length === 0) continue;

          // Skip if empty row
          const hasData = row.some((c: any) => c !== undefined && c !== null && String(c).trim() !== '');
          if (!hasData) continue;

          const cbsCode = codeIdx !== -1 ? String(row[codeIdx] || '').trim() : `WBS-${i - headerIndex}`;
          const title = descIdx !== -1 ? String(row[descIdx] || '').trim() : `فعالیت ${cbsCode}`;
          
          if (!title && !cbsCode) continue;

          const unit = unitIdx !== -1 ? String(row[unitIdx] || '').trim() : 'عدد';
          const quantity = qtyIdx !== -1 ? parseNum(row[qtyIdx], 1) : 1;
          const unitPrice = priceIdx !== -1 ? parseNum(row[priceIdx], 0) : 0;
          
          let allocatedAmount = amountIdx !== -1 ? parseNum(row[amountIdx], 0) : 0;
          if (!allocatedAmount && quantity && unitPrice) {
            allocatedAmount = quantity * unitPrice;
          } else if (allocatedAmount && quantity > 0 && !unitPrice) {
            // unitPrice = allocatedAmount / quantity
          }
          const finalUnitPrice = unitPrice || (quantity > 0 ? Math.round(allocatedAmount / quantity) : allocatedAmount);

          totalContractVal += allocatedAmount;

          const weightPercent = weightIdx !== -1 ? parseNum(row[weightIdx], 0) : 0;
          const baselineStartDate = startIdx !== -1 ? String(row[startIdx] || '').trim() || '1405/01/01' : '1405/01/01';
          const baselineEndDate = endIdx !== -1 ? String(row[endIdx] || '').trim() || '1405/12/29' : '1405/12/29';
          const durationDays = durationIdx !== -1 ? parseNum(row[durationIdx], 30) : 30;
          const predecessorCodes = predecessorIdx !== -1 ? String(row[predecessorIdx] || '').trim() : '';

          importedMapping.push({
            cbsCode,
            description: title,
            unit,
            quantity,
            unitPrice: finalUnitPrice,
            allocatedAmount,
            weightPercent,
            baselineStartDate,
            baselineEndDate,
            durationDays
          });

          const todayShamsi = getTodayShamsi();
          const autoPlan = calculateActivityPlannedProgress(baselineStartDate, baselineEndDate, todayShamsi);
          const plannedProgress = autoPlan.plannedProgress;
          const status = plannedProgress >= 100 ? 'COMPLETED' : plannedProgress > 0 ? 'IN_PROGRESS' : 'NOT_STARTED';

          newPlanningActivities.push({
            id: `act_imp_${Date.now()}_${i}`,
            projectId: String(selectedProjectId),
            code: cbsCode,
            title: title,
            cbsNodeId: cbsCode,
            weightPercent: weightPercent,
            baselineStartDate: baselineStartDate,
            baselineEndDate: baselineEndDate,
            durationDays: durationDays,
            plannedProgress: plannedProgress,
            actualProgress: 0,
            isCriticalPath: false,
            status: status,
            predecessorCodes: predecessorCodes,
            unit: unit,
            totalQuantity: quantity,
            unitPrice: finalUnitPrice,
            allocatedAmount: allocatedAmount
          });
        }

        if (importedMapping.length === 0) {
          throw new Error("هیچ ردیف معتبری در فایل اکسل یافت نشد.");
        }

        // Recalculate weights if all weights are 0
        const totalWeightSum = importedMapping.reduce((s, i) => s + i.weightPercent, 0);
        if (totalWeightSum === 0 && totalContractVal > 0) {
          importedMapping.forEach(m => {
            m.weightPercent = Number(((m.allocatedAmount / totalContractVal) * 100).toFixed(2));
          });
          newPlanningActivities.forEach(a => {
            a.weightPercent = Number((((a.allocatedAmount || 0) / totalContractVal) * 100).toFixed(2));
          });
        }

        // Update Contract mapping
        setContracts(prev => prev.map(c => {
          if (c.id === contractId) {
            const newAudit = [
              {
                id: `log-${Date.now()}`,
                user: currentUser?.username || 'system',
                action: 'واردسازی WBS و زمان‌بندی از اکسل',
                details: `تعداد ${importedMapping.length} ردیف WBS و برنامه زمان‌بندی اولیه از فایل اکسل وارد گردید. همخوانی ۱به۱ CBS و WBS برقرار شد.`,
                date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
              },
              ...c.auditLogs
            ];
            return {
              ...c,
              initialAmount: totalContractVal || c.initialAmount,
              cbsMapping: importedMapping,
              auditLogs: newAudit
            };
          }
          return c;
        }));

        // Update Planning Activities in localStorage (merging safely with other projects)
        let allExistingActs: any[] = [];
        try {
          const stored = localStorage.getItem('hamyar_planning_activities');
          if (stored) allExistingActs = JSON.parse(stored);
        } catch (e) {}

        const otherProjectActs = Array.isArray(allExistingActs)
          ? allExistingActs.filter((a: any) => String(a.projectId).trim() !== String(selectedProjectId).trim())
          : [];

        const finalPlanningActivities = [...otherProjectActs, ...newPlanningActivities];
        localStorage.setItem('hamyar_planning_activities', JSON.stringify(finalPlanningActivities));

        // Also update project's initial budget and WBS in hamyar_projects
        try {
          const storedProjectsStr = localStorage.getItem('hamyar_projects');
          if (storedProjectsStr) {
            const projs = JSON.parse(storedProjectsStr);
            const updatedProjs = projs.map((p: any) => {
              if (String(p.id).trim() === String(selectedProjectId).trim()) {
                return {
                  ...p,
                  initialBudget: totalContractVal || p.initialBudget,
                  wbsScheduleMapping: importedMapping,
                  cbsMapping: importedMapping
                };
              }
              return p;
            });
            localStorage.setItem('hamyar_projects', JSON.stringify(updatedProjs));
          }
        } catch (e) {}

        // Also auto update CBS Nodes in hamyar_cbs_nodes so CBS Management matches WBS exactly 1-to-1
        const currentCbsNodesStr = localStorage.getItem('hamyar_cbs_nodes');
        let currentCbsNodes: any[] = [];
        try {
          if (currentCbsNodesStr) currentCbsNodes = JSON.parse(currentCbsNodesStr);
        } catch (e) {
          console.error("Error reading hamyar_cbs_nodes", e);
        }

        const otherProjectNodes = currentCbsNodes.filter((n: any) => String(n.projectId).trim() !== String(selectedProjectId).trim());
        const newCbsNodes = importedMapping.map((item, index) => ({
          id: `node_imp_${Date.now()}_${index}`,
          projectId: String(selectedProjectId),
          code: item.cbsCode,
          title: item.description || `گره ${item.cbsCode}`,
          budget: item.allocatedAmount,
          weightPercent: item.weightPercent,
          unit: item.unit,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          level: item.cbsCode.includes('.') ? item.cbsCode.split('.').length : 1
        }));

        localStorage.setItem('hamyar_cbs_nodes', JSON.stringify([...otherProjectNodes, ...newCbsNodes]));

        // Broadcast events to update Planning module and all active components immediately
        window.dispatchEvent(new Event('storage'));
        window.dispatchEvent(new CustomEvent('planning-activities-updated', {
          detail: { projectId: selectedProjectId, activities: newPlanningActivities }
        }));
        window.dispatchEvent(new CustomEvent('wbs-updated', {
          detail: { projectId: selectedProjectId, mapping: importedMapping }
        }));
        window.dispatchEvent(new CustomEvent('project-changed', {
          detail: { projectId: selectedProjectId }
        }));

        setConfirmDialog({
          isOpen: true,
          title: 'بارگذاری موفقیت‌آمیز WBS و به‌روزرسانی کنترل پروژه',
          message: `اطلاعات ساختار شکست (WBS) و برنامه زمان‌بندی با موفقیت از فایل اکسل وارد گردید!\n• تعداد ردیف‌های ثبت شده: ${importedMapping.length} فعالیت\n• مبلغ کل پیمان: ${totalContractVal.toLocaleString('fa-IR')} ${activeCurrency}\n• کلیه بخش‌های کنترل و برنامه‌ریزی (WBS، نمودار گانت، شاخص‌های EVM و منحنی S) به صورت اتوماتیک به‌روزرسانی شدند.`,
          confirmText: 'متوجه شدم',
          cancelText: '',
          isDanger: false,
          onConfirm: () => setConfirmDialog(prev => ({ ...prev, isOpen: false }))
        });

      } catch (err: any) {
        console.error("Error reading Excel file:", err);
        setConfirmDialog({
          isOpen: true,
          title: 'خطا در بارگذاری فایل اکسل',
          message: `خطا در پردازش فایل اکسل: ${err.message || 'لطفاً مطمئن شوید ساختار فایل مطابق قالب استاندارد است.'}`,
          confirmText: 'تلاش مجدد',
          cancelText: '',
          isDanger: true,
          onConfirm: () => setConfirmDialog(prev => ({ ...prev, isOpen: false }))
        });
      }
    };
    reader.readAsArrayBuffer(file);
    if (e.target) e.target.value = '';
  };

  // Clear WBS data from contract and Planning module
  const handleClearWbsData = (contractId: string) => {
    const targetContract = contracts.find(c => c.id === contractId);
    const targetProjId = targetContract?.projectId || selectedProjectId;

    // 1. Clear cbsMapping in contract
    const updatedContracts = contracts.map(c => {
      if (c.id === contractId) {
        return {
          ...c,
          cbsMapping: []
        };
      }
      return c;
    });
    setContracts(updatedContracts);
    localStorage.setItem('hamyar_cbs_contracts', JSON.stringify(updatedContracts));

    // 2. Clear activities in hamyar_planning_activities for this project
    try {
      const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
      if (Array.isArray(storedActs)) {
        const remainingActs = storedActs.filter((a: any) => 
          String(a.projectId).trim() !== String(targetProjId).trim() &&
          String(a.projectId).trim() !== String(selectedProjectId).trim()
        );
        localStorage.setItem('hamyar_planning_activities', JSON.stringify(remainingActs));
      }
    } catch (err) {
      console.error(err);
    }

    // 3. Clear wbsScheduleMapping in hamyar_projects for this project
    try {
      const storedProjs = JSON.parse(localStorage.getItem('hamyar_projects') || '[]');
      if (Array.isArray(storedProjs)) {
        const updatedProjs = storedProjs.map((p: any) => {
          if (String(p.id).trim() === String(targetProjId).trim() || String(p.id).trim() === String(selectedProjectId).trim()) {
            return { ...p, wbsScheduleMapping: [], cbsMapping: [] };
          }
          return p;
        });
        localStorage.setItem('hamyar_projects', JSON.stringify(updatedProjs));
      }
    } catch (err) {
      console.error(err);
    }

    // 3.1. Clear cbsNodes in hamyar_cbs_nodes for this project so Technical Office (دفتر فنی) & CBS modules are synced
    try {
      const storedNodes = JSON.parse(localStorage.getItem('hamyar_cbs_nodes') || '[]');
      if (Array.isArray(storedNodes)) {
        const remainingNodes = storedNodes.filter((n: any) => 
          String(n.projectId).trim() !== String(targetProjId).trim() &&
          String(n.projectId).trim() !== String(selectedProjectId).trim()
        );
        localStorage.setItem('hamyar_cbs_nodes', JSON.stringify(remainingNodes));
      }
    } catch (err) {
      console.error(err);
    }

    // 3.2. Clear estimates in hamyar_estimates for this project so Technical Office CBS Engineering is 100% cleared
    try {
      const storedEst = JSON.parse(localStorage.getItem('hamyar_estimates') || '[]');
      if (Array.isArray(storedEst)) {
        const remainingEst = storedEst.filter((e: any) => 
          String(e.projectId).trim() !== String(targetProjId).trim() &&
          String(e.projectId).trim() !== String(selectedProjectId).trim()
        );
        localStorage.setItem('hamyar_estimates', JSON.stringify(remainingEst));
      }
    } catch (err) {
      console.error(err);
    }

    // 4. Reset file input ref
    if (wbsFileInputRef.current) wbsFileInputRef.current.value = '';

    // 5. Broadcast events to notify Planning, Technical Office & all modules
    window.dispatchEvent(new Event('storage'));
    window.dispatchEvent(new CustomEvent('cbs-nodes-updated', {
      detail: { projectId: targetProjId, nodes: [] }
    }));
    window.dispatchEvent(new CustomEvent('cbs-contracts-updated', {
      detail: { projectId: targetProjId }
    }));
    window.dispatchEvent(new CustomEvent('estimates-updated', {
      detail: { projectId: targetProjId }
    }));
    window.dispatchEvent(new CustomEvent('planning-activities-updated', {
      detail: { projectId: targetProjId, activities: [] }
    }));
    window.dispatchEvent(new CustomEvent('wbs-updated', {
      detail: { projectId: targetProjId, mapping: [] }
    }));
    window.dispatchEvent(new CustomEvent('project-changed', {
      detail: { projectId: targetProjId }
    }));

    setConfirmDialog(prev => ({ ...prev, isOpen: false }));
  };

  // Audit Filter States
  const [auditSearchQuery, setAuditSearchQuery] = useState('');
  const [auditUserFilter, setAuditUserFilter] = useState('ALL');

  // Custom Confirmation Dialog (matching CBS page design)
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmText: string;
    cancelText: string;
    isDanger: boolean;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    confirmText: '',
    cancelText: '',
    isDanger: false,
    onConfirm: () => {}
  });

  useEffect(() => {
    localStorage.setItem('hamyar_cbs_contracts', JSON.stringify(contracts));
  }, [contracts]);

  const activeProjectObj = projects.find(p => String(p.id).trim() === String(selectedProjectId).trim());
  const isCbsProject = activeProjectObj?.contractType === 'CBS';
  const isProjectAllocated = isProjectAllocatedByAdmin(activeProjectObj);

  const rawProjectContracts = contracts.filter(c => String(c.projectId).trim() === String(selectedProjectId).trim());
  const projectContracts = useMemo(() => {
    return rawProjectContracts.filter(c => {
      // If project is not allocated yet by System Admin:
      if (!isProjectAllocated) {
        // ONLY System Admin or owning Employer PM / Site Supervisor can view unallocated drafts
        if (currentUser?.role === 'SYSTEM_ADMIN') return true;
        return isOwnUnallocatedEmployerProject(activeProjectObj);
      }
      return true;
    });
  }, [rawProjectContracts, isProjectAllocated, isEmployerPmorWS, currentUser, activeProjectObj]);

  // Filtered Contracts
  const filteredContracts = projectContracts.filter(c => {
    const matchesSearch = c.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          c.number.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          c.contractor.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || c.status === statusFilter;
    const matchesType =
      typeFilter === 'ALL' ||
      (typeFilter === 'CBS_EPC' ? c.type === 'CBS' || c.type === 'EPC' : c.type === typeFilter);
    return matchesSearch && matchesStatus && matchesType;
  });

  // Selected Contract Calculations
  const selectedContract = contracts.find(c => c.id === selectedContractId);

  const calculateContractAmounts = (contract: CbsContract) => {
    const approvedRevisions = contract.revisions.filter(r => r.status === 'APPROVED');
    const amountDifferenceSum = approvedRevisions.reduce((sum, r) => sum + r.amountDifference, 0);
    const durationDifferenceSum = approvedRevisions.reduce((sum, r) => sum + r.durationDifference, 0);
    
    const currentAmount = contract.initialAmount + amountDifferenceSum;
    const currentDuration = contract.duration + durationDifferenceSum;
    
    return {
      currentAmount,
      currentDuration,
      amountDifferenceSum,
      durationDifferenceSum
    };
  };

  // Signed Shamsi Days Difference (toDate - fromDate)
  const getSignedShamsiDaysDiff = (fromDateStr?: string, toDateStr?: string): number => {
    if (!fromDateStr || !toDateStr) return 0;
    const f = parseShamsiDate(fromDateStr);
    const t = parseShamsiDate(toDateStr);
    if (!f || !t) return 0;
    return jalaliToDayNumber(t.year, t.month, t.day) - jalaliToDayNumber(f.year, f.month, f.day);
  };

  // Time Elapsed & Schedule Metrics for a Contract
  const getContractTimeMetrics = (contract: CbsContract) => {
    const today = getTodayShamsi();
    const { currentDuration } = calculateContractAmounts(contract);
    const totalDuration = Math.max(1, currentDuration || contract.duration || 365);
    const startStr = contract.startDate || contract.issueDate || today;
    const endStr = contract.currentEndDate || contract.initialEndDate || addDaysToShamsiDate(startStr, totalDuration);
    const elapsedRaw = getSignedShamsiDaysDiff(startStr, today);
    const elapsedDays = Math.max(0, elapsedRaw);
    const remainingDays = getSignedShamsiDaysDiff(today, endStr);
    const elapsedPercent = Math.min(100, Math.max(0, Number(((elapsedDays / totalDuration) * 100).toFixed(1))));
    const isOverdue = remainingDays < 0 && contract.status !== 'COMPLETED' && contract.status !== 'CLOSED';
    return {
      elapsedDays,
      totalDuration,
      elapsedPercent,
      timeElapsedPct: elapsedPercent,
      remainingDays,
      isOverdue,
      startStr,
      endStr
    };
  };

  // Legal Variation Ceiling Metrics (ماده ۲۲ نشریه ۵۴۹۰ برای CBS/EPC و ماده ۲۹ نشریه ۴۳۱۱ برای فهرست‌بهایی)
  const getContractLegal25Metrics = (contract: CbsContract) => {
    const linkedProj = projects.find((p) => String(p.id).trim() === String(contract.projectId).trim());
    const effectiveTerms = contract.cbsTerms || linkedProj?.cbsTerms;
    const isCbsType = contract.type === 'CBS' || contract.type === 'EPC' || linkedProj?.contractType === 'CBS';
    const maxCeilingPct = isCbsType
      ? Number(effectiveTerms?.maxVariationCeilingPercent ?? 20)
      : contract.type === 'LUMP_SUM'
        ? Number(linkedProj?.lumpSumTerms?.maxVariationCeilingPercent ?? 10)
        : 25;
    const warnThresholdPct = Number((maxCeilingPct * 0.8).toFixed(1));

    const base = Math.max(1, contract.initialAmount || 1);
    const approvedRevs = contract.revisions.filter(r => r.status === 'APPROVED' && r.type !== 'PRICE_ADJUSTMENT');
    const positiveSum = approvedRevs.filter(r => r.amountDifference > 0).reduce((s, r) => s + r.amountDifference, 0);
    const negativeSum = approvedRevs.filter(r => r.amountDifference < 0).reduce((s, r) => s + Math.abs(r.amountDifference), 0);
    const netSum = approvedRevs.reduce((s, r) => s + r.amountDifference, 0);
    const positivePercent = contract.initialAmount > 0 ? Number(((positiveSum / base) * 100).toFixed(1)) : 0;
    const negativePercent = contract.initialAmount > 0 ? Number(((negativeSum / base) * 100).toFixed(1)) : 0;
    const variationPct = contract.initialAmount > 0 ? Number(((netSum / base) * 100).toFixed(1)) : 0;
    const maxIncreaseCeiling = Math.round(((contract.initialAmount || 0) * maxCeilingPct) / 100);
    const remainingIncreaseAllowance = Math.max(0, maxIncreaseCeiling - positiveSum);
    const isWarning = positivePercent >= warnThresholdPct || negativePercent >= warnThresholdPct;
    const isExceeded = positivePercent > maxCeilingPct || negativePercent > maxCeilingPct;
    return {
      isCbsType,
      maxCeilingPct,
      warnThresholdPct,
      positiveSum,
      negativeSum,
      positivePercent,
      negativePercent,
      variationPct,
      maxIncreaseCeiling,
      max25Allowance: maxIncreaseCeiling,
      remainingIncreaseAllowance,
      remaining25Capacity: remainingIncreaseAllowance,
      isWarning,
      isNear25: isWarning && !isExceeded,
      isExceeded,
      isOver25: isExceeded
    };
  };

  // Live Financial & Physical Execution Ledger for a Contract
  const getContractExecutionLedger = (contract: CbsContract) => {
    const { currentAmount } = calculateContractAmounts(contract);
    const today = getTodayShamsi();
    let plannedProgress = 0;
    let actualProgress = 0;

    try {
      const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
      const projActs = Array.isArray(storedActs)
        ? storedActs.filter((a: any) => String(a.projectId).trim() === String(contract.projectId).trim())
        : [];

      if (projActs.length > 0) {
        const totalWeight = projActs.reduce((s: number, a: any) => s + (Number(a.weightPercent) || 0), 0) || 100;
        plannedProgress = projActs.reduce((s: number, a: any) => {
          const w = Number(a.weightPercent) || 0;
          const p = a.plannedProgress !== undefined
            ? Number(a.plannedProgress)
            : calculateActivityPlannedProgress(a.baselineStartDate, a.baselineEndDate, today).plannedProgress;
          return s + (p * w) / totalWeight;
        }, 0);
        actualProgress = projActs.reduce((s: number, a: any) => {
          const w = Number(a.weightPercent) || 0;
          return s + ((Number(a.actualProgress) || 0) * w) / totalWeight;
        }, 0);
      } else if (contract.cbsMapping && contract.cbsMapping.length > 0) {
        const totalW = contract.cbsMapping.reduce((s, m) => s + (Number(m.weightPercent) || 0), 0) || 100;
        plannedProgress = contract.cbsMapping.reduce((s, m) => {
          const w = Number(m.weightPercent) || 0;
          const p = calculateActivityPlannedProgress(
            m.baselineStartDate || contract.startDate,
            m.baselineEndDate || contract.currentEndDate,
            today
          ).plannedProgress;
          return s + (p * w) / totalW;
        }, 0);
      }
    } catch {}

    plannedProgress = Number(Math.min(100, Math.max(0, plannedProgress)).toFixed(1));
    actualProgress = Number(Math.min(100, Math.max(0, actualProgress)).toFixed(1));
    const spi = plannedProgress > 0 ? Number((actualProgress / plannedProgress).toFixed(2)) : 1.0;

    // Certified work amount from CBS statements or actual progress
    let certifiedGrossAmount = Math.round((currentAmount * actualProgress) / 100);
    try {
      const cbsStmts = JSON.parse(localStorage.getItem('hamyar_cbs_statements') || '[]');
      if (Array.isArray(cbsStmts)) {
        const projStmts = cbsStmts.filter((s: any) => String(s.projectId).trim() === String(contract.projectId).trim());
        if (projStmts.length > 0) {
          const maxCumulative = Math.max(...projStmts.map((s: any) => Number(s.cumulativeAmount || s.grossAmount || 0)), 0);
          if (maxCumulative > 0) certifiedGrossAmount = maxCumulative;
        }
      }
    } catch {}

    const remainingBacklogAmount = Math.max(0, currentAmount - certifiedGrossAmount);
    const amortizedAdvanceAmount = Math.min(
      contract.advancePaymentAmount || 0,
      Math.round((certifiedGrossAmount * (contract.advanceRetentionPercent || 0)) / 100)
    );
    const retainedPerformanceAmount = Math.round((certifiedGrossAmount * (contract.goodPerformanceRetentionPercent || 10)) / 100);
    const insuranceAndTaxDeduction = Math.round(
      (certifiedGrossAmount * ((contract.insurancePercent || 0) + (contract.isTaxExempt ? 0 : (contract.taxPercent || 0)))) / 100
    );

    const insuranceDeducted = Math.round((certifiedGrossAmount * (contract.insurancePercent || 0)) / 100);
    const taxAdded = contract.isTaxExempt ? 0 : Math.round((certifiedGrossAmount * (contract.taxPercent || 0)) / 100);
    const netPayableFromEarned = Math.max(
      0,
      certifiedGrossAmount - retainedPerformanceAmount - insuranceDeducted - amortizedAdvanceAmount + taxAdded
    );

    return {
      plannedProgress,
      actualProgress,
      physicalProgressPct: actualProgress,
      spi,
      certifiedGrossAmount,
      earnedValueAmount: certifiedGrossAmount,
      remainingBacklogAmount,
      remainingContractCeiling: remainingBacklogAmount,
      amortizedAdvanceAmount,
      advanceAmortized: amortizedAdvanceAmount,
      retainedPerformanceAmount,
      performanceRetentionDeducted: retainedPerformanceAmount,
      insuranceDeducted,
      taxAdded,
      netPayableFromEarned,
      insuranceAndTaxDeduction
    };
  };

  // Warranty Expiry Status Helper
  const getWarrantyExpiryStatus = (w: ContractWarranty) => {
    const today = getTodayShamsi();
    const daysLeft = getSignedShamsiDaysDiff(today, w.expiryDate);
    if (w.status === 'RELEASED') {
      return { label: 'آزاد شده / مسترد', daysLeft, tone: 'released' as const, urgency: 'NORMAL' as const };
    }
    if (w.status === 'EXPIRED' || daysLeft < 0) {
      return { label: `منقضی شده (${Math.abs(daysLeft).toLocaleString('fa-IR')} روز پیش)`, daysLeft, tone: 'expired' as const, urgency: 'EXPIRED' as const };
    }
    if (daysLeft <= 15) {
      return { label: `${daysLeft.toLocaleString('fa-IR')} روز تا سررسید (فوری)`, daysLeft, tone: 'warning' as const, urgency: 'CRITICAL' as const };
    }
    if (daysLeft <= 30) {
      return { label: `${daysLeft.toLocaleString('fa-IR')} روز تا سررسید (نیاز به تمدید)`, daysLeft, tone: 'warning' as const, urgency: 'WARNING' as const };
    }
    return { label: `${daysLeft.toLocaleString('fa-IR')} روز معتبر`, daysLeft, tone: 'valid' as const, urgency: 'NORMAL' as const };
  };

  // Auto-normalize WBS/CBS weights to 100% based on allocatedAmount
  const handleNormalizeContractWeights = (contractId: string) => {
    const target = contracts.find(c => c.id === contractId);
    if (!target || !target.cbsMapping || target.cbsMapping.length === 0) return;

    const totalBudget = target.cbsMapping.reduce((s, item) => s + (Number(item.allocatedAmount) || 0), 0);
    const count = target.cbsMapping.length;

    let runningWeight = 0;
    const normalizedMapping = target.cbsMapping.map((item, idx) => {
      if (idx === count - 1) {
        const lastW = Number(Math.max(0, 100 - runningWeight).toFixed(2));
        return { ...item, weightPercent: lastW };
      }
      const w = totalBudget > 0
        ? Number((((Number(item.allocatedAmount) || 0) / totalBudget) * 100).toFixed(2))
        : Number((100 / count).toFixed(2));
      runningWeight += w;
      return { ...item, weightPercent: w };
    });

    syncContractMappingEverywhere(contractId, normalizedMapping, 'نرمال‌سازی خودکار اوزان به ۱۰۰٪');
  };

  // Sync updated contract cbsMapping to contract, planning activities, and CBS nodes
  const syncContractMappingEverywhere = (contractId: string, updatedMapping: CbsMappingItem[], auditAction: string) => {
    const target = contracts.find(c => c.id === contractId);
    const targetProjId = target?.projectId || selectedProjectId;
    const totalMappedAmount = updatedMapping.reduce((s, m) => s + (Number(m.allocatedAmount) || 0), 0);

    setContracts(prev => prev.map(c => {
      if (c.id === contractId) {
        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: auditAction,
          details: `جدول ساختار شکست (${updatedMapping.length} ردیف) با مجموع بودجه ${totalMappedAmount.toLocaleString('fa-IR')} ${c.currency || activeCurrency} بروزرسانی و همگام‌سازی شد.`,
          date: getTodayShamsi()
        };
        return {
          ...c,
          initialAmount: totalMappedAmount > 0 ? totalMappedAmount : c.initialAmount,
          cbsMapping: updatedMapping,
          auditLogs: [log, ...c.auditLogs]
        };
      }
      return c;
    }));

    // Sync with hamyar_planning_activities
    try {
      const todayShamsi = getTodayShamsi();
      const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
      const currentProjActs = Array.isArray(storedActs)
        ? storedActs.filter((a: any) => String(a.projectId).trim() === String(targetProjId).trim())
        : [];
      const otherProjActs = Array.isArray(storedActs)
        ? storedActs.filter((a: any) => String(a.projectId).trim() !== String(targetProjId).trim())
        : [];

      const syncedActs = updatedMapping.map((item, idx) => {
        const existing = currentProjActs.find((a: any) => String(a.code).trim() === String(item.cbsCode).trim());
        const start = item.baselineStartDate || existing?.baselineStartDate || target?.startDate || '1405/01/01';
        const end = item.baselineEndDate || existing?.baselineEndDate || target?.initialEndDate || '1405/12/29';
        const auto = calculateActivityPlannedProgress(start, end, todayShamsi);
        return {
          ...(existing || {}),
          id: existing?.id || `act_sync_${Date.now()}_${idx}`,
          projectId: String(targetProjId),
          code: item.cbsCode,
          title: item.description || existing?.title || `فعالیت ${item.cbsCode}`,
          cbsNodeId: item.cbsCode,
          weightPercent: item.weightPercent || 0,
          baselineStartDate: start,
          baselineEndDate: end,
          durationDays: item.durationDays || auto.totalDays || 30,
          plannedProgress: auto.plannedProgress,
          actualProgress: existing?.actualProgress || 0,
          isCriticalPath: existing?.isCriticalPath || false,
          status: existing?.status || (auto.plannedProgress >= 100 ? 'COMPLETED' : auto.plannedProgress > 0 ? 'IN_PROGRESS' : 'NOT_STARTED'),
          unit: item.unit || existing?.unit || 'مقطوع',
          totalQuantity: item.quantity !== undefined ? item.quantity : (existing?.totalQuantity || 1),
          unitPrice: item.unitPrice !== undefined ? item.unitPrice : (existing?.unitPrice || item.allocatedAmount || 0),
          allocatedAmount: item.allocatedAmount || 0
        };
      });

      localStorage.setItem('hamyar_planning_activities', JSON.stringify([...otherProjActs, ...syncedActs]));
      window.dispatchEvent(new CustomEvent('planning-activities-updated', {
        detail: { projectId: targetProjId, activities: syncedActs }
      }));
    } catch {}

    // Sync with hamyar_cbs_nodes
    try {
      const storedNodes = JSON.parse(localStorage.getItem('hamyar_cbs_nodes') || '[]');
      const otherNodes = Array.isArray(storedNodes)
        ? storedNodes.filter((n: any) => String(n.projectId).trim() !== String(targetProjId).trim())
        : [];
      const newNodes = updatedMapping.map((item, idx) => ({
        id: `node_sync_${Date.now()}_${idx}`,
        projectId: String(targetProjId),
        code: item.cbsCode,
        title: item.description || `گره ${item.cbsCode}`,
        budget: item.allocatedAmount || 0,
        weightPercent: item.weightPercent || 0,
        unit: item.unit || 'مقطوع',
        quantity: item.quantity || 1,
        unitPrice: item.unitPrice || item.allocatedAmount || 0,
        level: item.cbsCode.includes('.') ? item.cbsCode.split('.').length - 1 : 0
      }));
      localStorage.setItem('hamyar_cbs_nodes', JSON.stringify([...otherNodes, ...newNodes]));
      window.dispatchEvent(new CustomEvent('cbs-nodes-updated', { detail: { projectId: targetProjId } }));
    } catch {}

    // Sync with hamyar_projects & PlanningV2Store so Contract Management and Project Control always match
    try {
      const projsRaw = localStorage.getItem('hamyar_projects');
      if (projsRaw) {
        const projs = JSON.parse(projsRaw);
        if (Array.isArray(projs)) {
          let updatedProj: Project | undefined;
          const nextProjs = projs.map((p: any) => {
            if (String(p.id).trim() === String(targetProjId).trim()) {
              updatedProj = {
                ...p,
                initialBudget: totalMappedAmount > 0 ? totalMappedAmount : p.initialBudget,
                wbsScheduleMapping: updatedMapping,
                cbsMapping: updatedMapping,
                updatedAt: Date.now(),
              };
              return updatedProj;
            }
            return p;
          });
          if (updatedProj) {
            localStorage.setItem('hamyar_projects', JSON.stringify(nextProjs));
            PlanningV2Store.syncProjectWithContractAndExecution(
              String(targetProjId),
              getTodayShamsi(),
              updatedProj,
              { forceContractWbs: true }
            );
          }
        }
      }
    } catch {}

    window.dispatchEvent(new Event('projects-updated'));
    window.dispatchEvent(new CustomEvent('cbs-contracts-updated', { detail: { projectId: targetProjId } }));
    window.dispatchEvent(new CustomEvent('wbs-updated', { detail: { projectId: targetProjId } }));
    window.dispatchEvent(new Event('storage'));
  };

  // Add a new WBS row directly to an existing contract
  const handleAddDirectWbsRow = (contractId: string) => {
    const target = contracts.find(c => c.id === contractId);
    if (!target) return;
    if (!assertCanMutateContract(target.projectId, false)) return;
    const current = target.cbsMapping || [];
    const nextIdx = current.length + 1;
    const newRow: CbsMappingItem = {
      cbsCode: `1.${nextIdx}`,
      description: `فعالیت اجرایی جدید ${nextIdx}`,
      unit: 'مقطوع',
      quantity: 1,
      unitPrice: 0,
      allocatedAmount: 0,
      weightPercent: 0,
      baselineStartDate: target.startDate || '1405/01/01',
      baselineEndDate: target.currentEndDate || '1405/12/29',
      durationDays: 30
    };
    const updated = [...current, newRow];
    syncContractMappingEverywhere(contractId, updated, 'افزودن ردیف WBS/CBS جدید');
    setEditingWbsRowIdx(updated.length - 1);
    setEditingWbsRowDraft(newRow);
  };

  // Save inline edited WBS row
  const handleSaveInlineWbsRow = (contractId: string) => {
    if (editingWbsRowIdx === null || !editingWbsRowDraft) return;
    const target = contracts.find(c => c.id === contractId);
    if (!target) return;
    if (!assertCanMutateContract(target.projectId, false)) return;
    const updated = [...(target.cbsMapping || [])];
    const qty = Number(editingWbsRowDraft.quantity || 1);
    const uPrice = Number(editingWbsRowDraft.unitPrice || 0);
    const allocated = uPrice > 0 ? qty * uPrice : Number(editingWbsRowDraft.allocatedAmount || 0);
    const dur = getSignedShamsiDaysDiff(editingWbsRowDraft.baselineStartDate, editingWbsRowDraft.baselineEndDate);

    updated[editingWbsRowIdx] = {
      ...editingWbsRowDraft,
      quantity: qty,
      unitPrice: uPrice || (qty > 0 ? Math.round(allocated / qty) : allocated),
      allocatedAmount: allocated,
      durationDays: dur > 0 ? dur : (editingWbsRowDraft.durationDays || 30)
    };

    syncContractMappingEverywhere(contractId, updated, `ویرایش ردیف ساختار شکست (${editingWbsRowDraft.cbsCode})`);
    setEditingWbsRowIdx(null);
    setEditingWbsRowDraft(null);
  };

  // Save Edited Contract General Specifications & Milestones
  const handleSaveEditedContract = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingContract) return;
    if (!assertCanMutateContract(editingContract.projectId, false)) {
      setEditingContract(null);
      return;
    }

    const calculatedAdvance = Math.round(((editingContract.initialAmount || 0) * (editingContract.advancePaymentPercent || 0)) / 100);
    setContracts(prev => prev.map(c => {
      if (c.id === editingContract.id) {
        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'ویرایش شناسنامه قرارداد',
          details: `مشخصات عمومی، مالی و نقاط عطف زمانی قرارداد "${editingContract.number}" بروزرسانی شد.`,
          date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
        };
        return {
          ...editingContract,
          advancePaymentAmount: calculatedAdvance,
          auditLogs: [log, ...c.auditLogs]
        };
      }
      return c;
    }));
    setEditingContract(null);
  };

  // Export Contracts Registry to Excel
  const handleExportRegistryExcel = () => {
    if (filteredContracts.length === 0) {
      appToast.info('هیچ قراردادی برای خروجی اکسل وجود ندارد.');
      return;
    }
    const rows = filteredContracts.map((c, idx) => {
      const { currentAmount, currentDuration, amountDifferenceSum } = calculateContractAmounts(c);
      const timeMetrics = getContractTimeMetrics(c);
      const ledger = getContractExecutionLedger(c);
      return {
        "ردیف": idx + 1,
        "شماره قرارداد": c.number,
        "عنوان پیمان": c.title,
        "الگوی قرارداد": getContractTypeLabel(c.type),
        "کارفرما": c.employer,
        "پیمانکار": c.contractor,
        "مشاور": c.consultant,
        "مبلغ اولیه": c.initialAmount,
        "تغییرات الحاقیه‌ها": amountDifferenceSum,
        "مبلغ جاری پیمان": currentAmount,
        "واحد پول": c.currency,
        "تاریخ ابلاغ": c.issueDate,
        "تاریخ شروع": c.startDate,
        "تاریخ پایان جاری": c.currentEndDate,
        "مدت کل (روز)": currentDuration,
        "درصد زمان سپری‌شده": `${timeMetrics.elapsedPercent}%`,
        "پیشرفت فیزیکی واقعی": `${ledger.actualProgress}%`,
        "شاخص زمان‌بندی (SPI)": ledger.spi,
        "وضعیت": c.status
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Contracts_Registry");
    XLSX.writeFile(wb, `Contracts_Registry_${selectedProjectId}.xlsx`);
  };

  // KPI Calculations for active project
  const totalProjectBudgetBaseline = activeProjectObj?.initialBudget || 0;
  const totalContractedAmount = projectContracts.reduce((sum, c) => {
    const { currentAmount } = calculateContractAmounts(c);
    return sum + currentAmount;
  }, 0);
  const remainingBudgetPercent = totalProjectBudgetBaseline > 0
    ? ((totalProjectBudgetBaseline - totalContractedAmount) / totalProjectBudgetBaseline) * 100
    : 0;

  const totalWarrantiesValue = projectContracts.reduce((sum, c) => {
    return sum + c.warranties.filter(w => w.status === 'ACTIVE').reduce((wSum, w) => wSum + w.amount, 0);
  }, 0);

  // Handlers
  const handleCreateContract = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContractForm.number || !newContractForm.title || !newContractForm.contractor) {
      appToast.error('لطفاً اطلاعات ستاره‌دار و ضروری را تکمیل کنید.');
      return;
    }

    let initialCbsMapping: CbsMappingItem[] = [];
    let overrideInitialAmount = Number(newContractForm.initialAmount || 0);
    let overrideBaseBudgetAmount = Number(newContractForm.baseBudgetAmount || 0);

    if (modalImportedMapping && modalImportedMapping.length > 0) {
      initialCbsMapping = modalImportedMapping;
      const importedTotal = modalImportedMapping.reduce((sum, item) => sum + (item.allocatedAmount || 0), 0);
      if (importedTotal > 0) {
        overrideInitialAmount = importedTotal;
        overrideBaseBudgetAmount = importedTotal;
      }

      // Sync to planning activities
      const todayShamsi = getTodayShamsi();
      const newPlanningActivities = modalImportedMapping.map((item, idx) => {
        const start = item.baselineStartDate || newContractForm.startDate || '1405/01/01';
        const end = item.baselineEndDate || newContractForm.initialEndDate || '1405/12/29';
        const auto = calculateActivityPlannedProgress(start, end, todayShamsi);
        return {
          id: `act_imp_${Date.now()}_${idx}`,
          projectId: String(selectedProjectId),
          code: item.cbsCode,
          title: item.description || `فعالیت ${item.cbsCode}`,
          cbsNodeId: item.cbsCode,
          weightPercent: item.weightPercent || 0,
          baselineStartDate: start,
          baselineEndDate: end,
          durationDays: item.durationDays || auto.totalDays || 30,
          plannedProgress: auto.plannedProgress,
          actualProgress: 0,
          isCriticalPath: false,
          status: (auto.plannedProgress >= 100 ? 'COMPLETED' : auto.plannedProgress > 0 ? 'IN_PROGRESS' : 'NOT_STARTED') as any,
          unit: item.unit || 'عدد',
          totalQuantity: item.quantity || 1,
          unitPrice: item.unitPrice || 0,
          allocatedAmount: item.allocatedAmount || 0
        };
      });

      let allExistingActs: any[] = [];
      try {
        const stored = localStorage.getItem('hamyar_planning_activities');
        if (stored) allExistingActs = JSON.parse(stored);
      } catch (e) {}

      const otherProjectActs = Array.isArray(allExistingActs)
        ? allExistingActs.filter((a: any) => String(a.projectId).trim() !== String(selectedProjectId).trim())
        : [];

      localStorage.setItem('hamyar_planning_activities', JSON.stringify([...otherProjectActs, ...newPlanningActivities]));

      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new CustomEvent('planning-activities-updated', {
        detail: { projectId: selectedProjectId, activities: newPlanningActivities }
      }));
      window.dispatchEvent(new CustomEvent('wbs-updated', {
        detail: { projectId: selectedProjectId, mapping: modalImportedMapping }
      }));
      window.dispatchEvent(new CustomEvent('project-changed', {
        detail: { projectId: selectedProjectId }
      }));

      // Sync to CBS nodes
      const newCbsNodes = modalImportedMapping.map((item, idx) => ({
        id: `node_imp_${Date.now()}_${idx}`,
        projectId: String(selectedProjectId),
        code: item.cbsCode,
        title: item.description || `گره ${item.cbsCode}`,
        budget: item.allocatedAmount,
        weightPercent: item.weightPercent,
        unit: item.unit,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        level: item.cbsCode.includes('.') ? item.cbsCode.split('.').length : 1
      }));
      const currentCbsNodesStr = localStorage.getItem('hamyar_cbs_nodes');
      let currentCbsNodes: any[] = [];
      try {
        if (currentCbsNodesStr) currentCbsNodes = JSON.parse(currentCbsNodesStr);
      } catch (e) {}
      const otherProjectNodes = currentCbsNodes.filter((n: any) => String(n.projectId).trim() !== String(selectedProjectId).trim());
      localStorage.setItem('hamyar_cbs_nodes', JSON.stringify([...otherProjectNodes, ...newCbsNodes]));
    } else if (newContractForm.type === 'CBS' || isCbsProject) {
      const savedNodes = localStorage.getItem('hamyar_cbs_nodes');
      if (savedNodes) {
        try {
          const allNodes = JSON.parse(savedNodes);
          const projectNodes = allNodes.filter((n: any) => String(n.projectId).trim() === String(selectedProjectId).trim());
          if (projectNodes.length > 0) {
            initialCbsMapping = projectNodes.map((node: any) => ({
              cbsCode: node.code,
              allocatedAmount: node.budget || 0,
              weightPercent: node.weightPercent || 0
            }));
            
            // Sum of root node budgets
            const rootNodes = projectNodes.filter((n: any) => !n.parentId);
            const totalCbsBudget = rootNodes.reduce((sum: number, n: any) => sum + (n.budget || 0), 0);
            if (overrideInitialAmount === 0 && totalCbsBudget > 0) {
              overrideInitialAmount = totalCbsBudget;
              overrideBaseBudgetAmount = totalCbsBudget;
            }
          }
        } catch (err) {
          console.error("Error populating initial CBS mapping", err);
        }
      }
    }

    const calculatedAdvanceAmount = (overrideInitialAmount * Number(newContractForm.advancePaymentPercent || 0)) / 100;

    const newContract: CbsContract = {
      id: `con-${Date.now()}`,
      projectId: selectedProjectId,
      number: newContractForm.number || '',
      title: newContractForm.title || '',
      type: (newContractForm.type as ContractType) || (isCbsProject ? 'CBS' : 'EPC'),
      status: (newContractForm.status as ContractStatus) || 'REGISTERED',
      employer: newContractForm.employer || 'کارفرما تایید شده',
      contractor: newContractForm.contractor || '',
      consultant: newContractForm.consultant || 'مشاور تایید شده',
      issueDate: newContractForm.issueDate || '1405/01/01',
      startDate: newContractForm.startDate || '1405/01/01',
      duration: Number(newContractForm.duration || 365),
      initialEndDate: newContractForm.initialEndDate || '1406/01/01',
      currentEndDate: newContractForm.initialEndDate || '1406/01/01',
      initialAmount: overrideInitialAmount,
      baseBudgetAmount: overrideBaseBudgetAmount,
      currency: newContractForm.currency || activeCurrency || 'ریال',
      exchangeRate: Number(newContractForm.exchangeRate || 1),
      paymentTerms: newContractForm.paymentTerms || '',
      billingPeriod: newContractForm.billingPeriod || 'ماهانه',
      adjustmentPeriod: newContractForm.adjustmentPeriod || 'فاقد تعدیل',
      advancePaymentPercent: Number(newContractForm.advancePaymentPercent || 10),
      advancePaymentAmount: calculatedAdvanceAmount,
      advanceRetentionPercent: Number(newContractForm.advanceRetentionPercent || 10),
      goodPerformanceRetentionPercent: Number(newContractForm.goodPerformanceRetentionPercent || 10),
      insurancePercent: Number(newContractForm.insurancePercent ?? 5),
      taxPercent: Number(newContractForm.taxPercent ?? 3),
      isTaxExempt: !!newContractForm.isTaxExempt,
      otherDeductions:
        newContractForm.otherDeductions ||
        (newContractForm.type === 'CBS' || newContractForm.type === 'EPC'
          ? 'طبق شرایط عمومی پیمان EPC (نشریه ۵۴۹۰)'
          : 'طبق مفاد قرارداد'),
      specialConditions: newContractForm.specialConditions || '',
      cbsMapping: initialCbsMapping,
      warranties: [],
      revisions: [],
      attachments: [],
      notes: [],
      createdByUserId: currentUser?.id,
      createdByUsername: currentUser?.username,
      createdByOrgId: currentUser?.orgId,
      createdByRole: currentUser?.role,
      createdByJobLevel: currentUser?.jobLevel || currentUser?.jobTitle,
      auditLogs: [
        {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'ایجاد قرارداد',
          details: `پیمان جدید با شماره ${newContractForm.number} به ثبت اولیه رسید.`,
          date: getTodayShamsi()
        }
      ]
    };

    setContracts(prev => [newContract, ...prev]);
    setIsCreateModalOpen(false);
    setCreateModalTab('general');
    setModalImportedMapping(null);
    
    // reset form
    setNewContractForm({
      number: '',
      title: '',
      type: 'EPC',
      status: 'REGISTERED',
      employer: 'شرکت مهندسی آب و فاضلاب استان تهران',
      contractor: '',
      consultant: 'مهندسین مشاور آب‌سازه پایتخت',
      issueDate: '',
      startDate: '',
      duration: 365,
      initialAmount: 0,
      baseBudgetAmount: 0,
      currency: activeCurrency || 'ریال',
      exchangeRate: 1,
      paymentTerms: '',
      billingPeriod: 'ماهانه',
      adjustmentPeriod: 'فاقد تعدیل',
      advancePaymentPercent: 10,
      goodPerformanceRetentionPercent: 10,
      insurancePercent: 5,
      taxPercent: 3,
      isTaxExempt: false,
      specialConditions: '',
    });
  };

  // Handler for 4-Step Smart Contract Wizard completion
  const handleCompleteWizardContract = (
    newContract: CbsContract,
    syncedMapping: CbsMappingItem[],
    estimateItemsForTechOffice: any[],
    planningActivitiesForSchedule: any[]
  ) => {
    // 1. Add contract to state & select it
    setContracts(prev => [newContract, ...prev]);
    setSelectedContractId(newContract.id);
    setDetailSubTab('info');

    // 2. Sync Baseline Schedule Activities to hamyar_planning_activities
    try {
      let allExistingActs: any[] = [];
      const storedActs = localStorage.getItem('hamyar_planning_activities');
      if (storedActs) allExistingActs = JSON.parse(storedActs);
      const otherProjectActs = Array.isArray(allExistingActs)
        ? allExistingActs.filter((a: any) => String(a.projectId).trim() !== String(selectedProjectId).trim())
        : [];
      localStorage.setItem('hamyar_planning_activities', JSON.stringify([...otherProjectActs, ...planningActivitiesForSchedule]));
      window.dispatchEvent(new CustomEvent('planning-activities-updated', {
        detail: { projectId: selectedProjectId, activities: planningActivitiesForSchedule }
      }));
    } catch (err) {
      console.error('Error syncing planning activities from wizard:', err);
    }

    // 3. Sync CBS / WBS Mapping to hamyar_cbs_nodes
    try {
      if (syncedMapping && syncedMapping.length > 0) {
        const newCbsNodes = syncedMapping.map((item, idx) => ({
          id: `node_wiz_${Date.now()}_${idx}`,
          projectId: String(selectedProjectId),
          code: item.cbsCode,
          title: item.description || `گره ${item.cbsCode}`,
          budget: item.allocatedAmount || 0,
          weightPercent: item.weightPercent || 0,
          unit: item.unit || 'مقطوع',
          quantity: item.quantity || 1,
          unitPrice: item.unitPrice || item.allocatedAmount || 0,
          level: item.cbsCode.includes('.') ? item.cbsCode.split('.').length : 1
        }));
        const currentCbsNodesStr = localStorage.getItem('hamyar_cbs_nodes');
        let currentCbsNodes: any[] = [];
        if (currentCbsNodesStr) currentCbsNodes = JSON.parse(currentCbsNodesStr);
        const otherProjectNodes = Array.isArray(currentCbsNodes)
          ? currentCbsNodes.filter((n: any) => String(n.projectId).trim() !== String(selectedProjectId).trim())
          : [];
        localStorage.setItem('hamyar_cbs_nodes', JSON.stringify([...otherProjectNodes, ...newCbsNodes]));
        window.dispatchEvent(new CustomEvent('cbs-nodes-updated', { detail: { projectId: selectedProjectId } }));
        window.dispatchEvent(new CustomEvent('wbs-updated', {
          detail: { projectId: selectedProjectId, mapping: syncedMapping }
        }));
      }
    } catch (err) {
      console.error('Error syncing CBS nodes from wizard:', err);
    }

    // 4. Sync Financial Estimate Items to Technical Office (hamyar_estimates)
    try {
      if (estimateItemsForTechOffice && estimateItemsForTechOffice.length > 0) {
        const storedEst = localStorage.getItem('hamyar_estimates');
        let allEst: any[] = [];
        if (storedEst) allEst = JSON.parse(storedEst);
        const otherEst = Array.isArray(allEst)
          ? allEst.filter((e: any) => String(e.projectId).trim() !== String(selectedProjectId).trim())
          : [];
        localStorage.setItem('hamyar_estimates', JSON.stringify([...otherEst, ...estimateItemsForTechOffice]));
        window.dispatchEvent(new CustomEvent('estimates-updated', { detail: { projectId: selectedProjectId } }));
      }
    } catch (err) {
      console.error('Error syncing estimates from wizard:', err);
    }

    window.dispatchEvent(new Event('storage'));
    setIsCreateModalOpen(false);
  };

  // Print Contract Summary Report (with iframe print fallback for popup blockers)
  const handlePrintContractSummary = (contract: CbsContract) => {
    const { currentAmount, currentDuration, amountDifferenceSum, durationDifferenceSum } = calculateContractAmounts(contract);
    const ledger = getContractExecutionLedger(contract);
    const legal25 = getContractLegal25Metrics(contract);
    const timeMetrics = getContractTimeMetrics(contract);

    const safeCur = escapeHtml(contract.currency || 'ریال');
    const safeContractNum = escapeHtml(contract.number);
    const htmlContent = `
      <!DOCTYPE html>
      <html lang="fa" dir="rtl">
      <head>
        <meta charset="UTF-8">
        <title>شناسنامه و گزارش جامع مدیریتی قرارداد - ${safeContractNum}</title>
        <style>
          @font-face { font-family: 'Vazir'; src: url('https://cdn.jsdelivr.net/gh/rastikerdar/vazir-font@v30.1.0/dist/Vazir.woff2') format('woff2'); }
          body { font-family: 'Vazir', Tahoma, sans-serif; padding: 32px; color: #0f172a; line-height: 1.6; background: #fff; }
          .header { border-bottom: 3px solid #d97706; padding-bottom: 16px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; }
          .title { font-size: 20px; font-weight: 900; color: #1c1917; }
          .subtitle { font-size: 12px; color: #57534e; font-weight: bold; margin-top: 4px; }
          .section { margin-bottom: 20px; border: 1px solid #e7e5e4; border-radius: 12px; padding: 16px; page-break-inside: avoid; }
          .section-title { font-weight: 900; font-size: 13px; color: #b45309; margin-bottom: 12px; border-bottom: 1px solid #f5f5f4; padding-bottom: 6px; }
          .grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px; }
          .label { font-size: 11px; color: #78716c; font-weight: bold; display: block; }
          .value { font-size: 12px; font-weight: 900; color: #1c1917; }
          table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px; }
          th { background: #fafaf9; padding: 8px; text-align: right; border-bottom: 2px solid #e7e5e4; font-weight: 900; }
          td { padding: 8px; border-bottom: 1px solid #f5f5f4; font-weight: bold; }
          .footer { margin-top: 32px; font-size: 10px; color: #78716c; text-align: center; border-top: 1px solid #e7e5e4; padding-top: 12px; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="title">شناسنامه رسمی و خلاصه مدیریتی پیمان</div>
            <div class="subtitle">پروژه: ${escapeHtml(activeProjectObj?.title || '-')} | الگوی پیمان: ${escapeHtml(getContractTypeLabel(contract.type))}</div>
          </div>
          <div style="text-align: left; font-size: 11px; font-weight: bold;">
            شماره قرارداد: <strong>${safeContractNum}</strong><br>
            تاریخ گزارش: ${escapeHtml(new Date().toLocaleDateString('fa-IR'))}
          </div>
        </div>

        <div class="section">
          <div class="section-title">۱. مشخصات پایه، ارکان و نقاط عطف زمانی پیمان</div>
          <div class="grid">
            <div><span class="label">موضوع پیمان:</span> <span class="value">${escapeHtml(contract.title)}</span></div>
            <div><span class="label">کارفرما:</span> <span class="value">${escapeHtml(contract.employer)}</span></div>
            <div><span class="label">پیمانکار اجرایی:</span> <span class="value">${escapeHtml(contract.contractor)}</span></div>
            <div><span class="label">مشاور نظارت:</span> <span class="value">${escapeHtml(contract.consultant)}</span></div>
            <div><span class="label">تاریخ ابلاغ / تحویل کارگاه:</span> <span class="value">${escapeHtml(contract.issueDate)} / ${escapeHtml(contract.siteDeliveryDate || contract.startDate)}</span></div>
            <div><span class="label">تاریخ شروع / پایان جاری:</span> <span class="value">${escapeHtml(contract.startDate)} الی ${escapeHtml(contract.currentEndDate)}</span></div>
            <div><span class="label">مدت اولیه / مدت با تمدید:</span> <span class="value">${Number(contract.duration || 0)} روز / ${currentDuration} روز (+${durationDifferenceSum} روز)</span></div>
            <div><span class="label">درصد زمان سپری‌شده:</span> <span class="value">${timeMetrics.elapsedPercent}٪ (${timeMetrics.elapsedDays} روز)</span></div>
            <div><span class="label">پیشرفت فیزیکی (برنامه‌ای / واقعی):</span> <span class="value">برنامه: ${ledger.plannedProgress}٪ | واقعی: ${ledger.actualProgress}٪ (SPI: ${ledger.spi})</span></div>
          </div>
        </div>

        <div class="section">
          <div class="section-title">۲. تراز مالی زنده، کارکرد و کنترل سقف قانونی ۲۵٪ (ماده ۲۹)</div>
          <div class="grid">
            <div><span class="label">مبلغ اولیه پیمان:</span> <span class="value">${contract.initialAmount.toLocaleString('fa-IR')} ${safeCur}</span></div>
            <div><span class="label">خالص تغییرات الحاقیه‌ها:</span> <span class="value">${amountDifferenceSum.toLocaleString('fa-IR')} ${safeCur} (افزایش: ${legal25.positivePercent}٪ | کاهش: ${legal25.negativePercent}٪)</span></div>
            <div><span class="label">سقف مبلغ جاری پیمان:</span> <span class="value">${currentAmount.toLocaleString('fa-IR')} ${safeCur}</span></div>
            <div><span class="label">کارکرد ناخالص تاییدشده:</span> <span class="value">${ledger.certifiedGrossAmount.toLocaleString('fa-IR')} ${safeCur}</span></div>
            <div><span class="label">مانده تعهدات پیمانکار (Backlog):</span> <span class="value">${ledger.remainingBacklogAmount.toLocaleString('fa-IR')} ${safeCur}</span></div>
            <div><span class="label">سپرده حسن انجام کار (${Number(contract.goodPerformanceRetentionPercent || 0)}٪):</span> <span class="value">${ledger.retainedPerformanceAmount.toLocaleString('fa-IR')} ${safeCur}</span></div>
          </div>
        </div>

        <div class="section">
          <div class="section-title">۳. سوابق الحاقیه‌ها، دستورکارها و تمدید مدت پیمان</div>
          <table>
            <thead>
              <tr><th>عنوان سند</th><th>شماره ابلاغیه / مستند</th><th>نوع تغییر</th><th>تاثیر مالی (${safeCur})</th><th>تمدید مدت</th><th>تاریخ ابلاغ</th></tr>
            </thead>
            <tbody>
              ${contract.revisions.map(r => `
                <tr>
                  <td>${escapeHtml(r.version)}</td>
                  <td>${escapeHtml(r.orderNumber || '-')} ${r.clauseRef ? `(${escapeHtml(r.clauseRef)})` : ''}</td>
                  <td>${r.type === 'AMENDMENT' ? 'تغییر مقادیر/مبلغ' : r.type === 'TIME_EXTENSION' ? 'تمدید مدت' : r.type === 'PRICE_ADJUSTMENT' ? 'تعدیل' : 'تغییر مشخصات'}</td>
                  <td>${Number(r.amountDifference || 0).toLocaleString('fa-IR')}</td>
                  <td>${Number(r.durationDifference || 0)} روز</td>
                  <td>${escapeHtml(r.approvedDate)}</td>
                </tr>
              `).join('')}
              ${contract.revisions.length === 0 ? '<tr><td colspan="6" style="text-align:center">فاقد الحاقیه ثبت‌شده</td></tr>' : ''}
            </tbody>
          </table>
        </div>

        <div class="section">
          <div class="section-title">۴. فهرست تضامین بانکی و بیمه‌نامه‌های پیمان</div>
          <table>
            <thead>
              <tr><th>نوع تضمین / بیمه‌نامه</th><th>بانک / بیمه‌گر</th><th>شماره سند</th><th>مبلغ (${safeCur})</th><th>تاریخ صدور</th><th>تاریخ انقضا</th></tr>
            </thead>
            <tbody>
              ${contract.warranties.map(w => `
                <tr>
                  <td>${escapeHtml(w.type === 'PERFORMANCE_BOND' ? 'حسن انجام تعهدات' : w.type === 'ADVANCE_PAYMENT' ? 'پیش‌پرداخت' : w.type === 'INSURANCE_CAR' ? 'بیمه تمام‌خطر (CAR)' : w.type === 'THIRD_PARTY_INSURANCE' ? 'بیمه مسئولیت مدنی' : w.type)}</td>
                  <td>${escapeHtml(w.issuerBank)}</td>
                  <td>${escapeHtml(w.referenceNumber)}</td>
                  <td>${Number(w.amount || 0).toLocaleString('fa-IR')}</td>
                  <td>${escapeHtml(w.issueDate)}</td>
                  <td>${escapeHtml(w.expiryDate)}</td>
                </tr>
              `).join('')}
              ${contract.warranties.length === 0 ? '<tr><td colspan="6" style="text-align:center">فاقد تضمین یا بیمه‌نامه ثبت‌شده</td></tr>' : ''}
            </tbody>
          </table>
        </div>

        <div class="footer">سامانه جامع مدیریت و کنترل پروژه همیار — گزارش رسمی مدیریت پیمان و امور قراردادها</div>
      </body>
      </html>
    `;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(htmlContent);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => document.body.removeChild(iframe), 2000);
      }, 350);
    }
  };

  const handleDeleteContract = (id: string, name: string) => {
    if (!assertCanMutateContract(null, true)) return;
    setConfirmDialog({
      isOpen: true,
      title: 'تأیید حذف پیمان',
      message: `آیا از حذف کامل قرارداد "${name}" اطمینان دارید؟ تمامی اسناد، الحاقیه‌ها، ضمانت‌نامه‌ها و سوابق آن به طور کامل پاک خواهند شد.`,
      confirmText: 'بله، حذف شود',
      cancelText: 'انصراف',
      isDanger: true,
      onConfirm: () => {
        const targetContract = contracts.find(c => c.id === id);
        const targetProjId = targetContract?.projectId || selectedProjectId;
        const updated = contracts.filter(c => c.id !== id);
        setContracts(updated);
        localStorage.setItem('hamyar_cbs_contracts', JSON.stringify(updated));

        // Clear cbsNodes for this project if contract was CBS
        try {
          const storedNodes = JSON.parse(localStorage.getItem('hamyar_cbs_nodes') || '[]');
          if (Array.isArray(storedNodes)) {
            const remainingNodes = storedNodes.filter((n: any) => 
              String(n.projectId).trim() !== String(targetProjId).trim()
            );
            localStorage.setItem('hamyar_cbs_nodes', JSON.stringify(remainingNodes));
          }
        } catch (e) {}

        if (selectedContractId === id) setSelectedContractId(null);
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));

        DocumentCascadeService.afterDocumentDeleted({
          projectId: targetProjId ? String(targetProjId) : undefined,
          recordId: String(id),
          relatedIds: targetContract?.number ? [String(targetContract.number)] : [],
          affectedKeys: ['hamyar_cbs_contracts', 'hamyar_cbs_nodes', 'hamyar_projects'],
          eventsToDispatch: ['cbs-nodes-updated', 'cbs-contracts-updated', 'projects-updated', 'wbs-updated', 'project-changed'],
          resyncPlanning: Boolean(targetProjId),
          forceContractWbs: Boolean(targetProjId),
        });
      }
    });
  };

  // Add Revision
  const handleAddRevision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContractId || !newRevisionForm.version) return;
    if (!assertCanMutateContract(selectedContract?.projectId, false)) return;

    const defaultClauseRef =
      selectedContract?.type === 'CBS' || selectedContract?.type === 'EPC'
        ? 'ماده ۲۲ شرایط عمومی پیمان EPC (نشریه ۵۴۹۰)'
        : 'ماده ۲۹ شرایط عمومی پیمان';
    const todayStr = getTodayShamsi();
    const revision: ContractRevision = {
      id: `rev-${Date.now()}`,
      version: newRevisionForm.version,
      type: newRevisionForm.type as any || 'AMENDMENT',
      date: todayStr,
      approvedDate: newRevisionForm.approvedDate || todayStr,
      changesDescription: newRevisionForm.changesDescription || '',
      amountDifference: Number(newRevisionForm.amountDifference || 0),
      durationDifference: Number(newRevisionForm.durationDifference || 0),
      status: 'APPROVED',
      orderNumber: newRevisionForm.orderNumber || '',
      clauseRef: newRevisionForm.clauseRef || defaultClauseRef
    };

    setContracts(prev => prev.map(c => {
      if (c.id === selectedContractId) {
        const updatedRevisions = [...c.revisions, revision];
        const extendDays = revision.durationDifference;
        let newEndDate = c.currentEndDate;
        if (extendDays !== 0 && c.currentEndDate) {
          newEndDate = addDaysToShamsiDate(c.currentEndDate, extendDays);
        }

        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'افزودن الحاقیه / ابلاغیه تغییر',
          details: `سند "${revision.version}" (${revision.clauseRef || defaultClauseRef}) با تاثیر مبلغ ${revision.amountDifference.toLocaleString('fa-IR')} ${c.currency || activeCurrency} و ${revision.durationDifference} روز ثبت شد.`,
          date: todayStr
        };

        return {
          ...c,
          revisions: updatedRevisions,
          currentEndDate: newEndDate,
          auditLogs: [log, ...c.auditLogs]
        };
      }
      return c;
    }));

    setIsAddRevisionOpen(false);
    setNewRevisionForm({
      version: '',
      type: 'AMENDMENT',
      changesDescription: '',
      amountDifference: 0,
      durationDifference: 0,
      status: 'APPROVED',
      orderNumber: '',
      clauseRef: defaultClauseRef
    });
  };

  // Add Warranty
  const handleAddWarranty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContractId || !newWarrantyForm.issuerBank || !newWarrantyForm.referenceNumber) return;
    if (!assertCanMutateContract(selectedContract?.projectId, false)) return;

    const warranty: ContractWarranty = {
      id: `w-${Date.now()}`,
      type: newWarrantyForm.type as any || 'PERFORMANCE_BOND',
      issuerBank: newWarrantyForm.issuerBank,
      referenceNumber: newWarrantyForm.referenceNumber,
      amount: Number(newWarrantyForm.amount || 0),
      issueDate: newWarrantyForm.issueDate || getTodayShamsi(),
      expiryDate: newWarrantyForm.expiryDate || addDaysToShamsiDate(getTodayShamsi(), 365),
      status: 'ACTIVE',
      description: newWarrantyForm.description || ''
    };

    setContracts(prev => prev.map(c => {
      if (c.id === selectedContractId) {
        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'افزودن تضمین / بیمه‌نامه',
          details: `سند تضمین/بیمه شماره ${warranty.referenceNumber} (${warranty.issuerBank}) به مبلغ ${warranty.amount.toLocaleString('fa-IR')} ثبت شد.`,
          date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
        };
        return {
          ...c,
          warranties: [...c.warranties, warranty],
          auditLogs: [log, ...c.auditLogs]
        };
      }
      return c;
    }));

    setIsAddWarrantyOpen(false);
    setNewWarrantyForm({
      type: 'PERFORMANCE_BOND',
      issuerBank: '',
      referenceNumber: '',
      amount: 0,
      issueDate: '',
      expiryDate: '',
      status: 'ACTIVE',
      description: ''
    });
  };

  // Release/Expire Warranty
  const handleToggleWarrantyStatus = (warrantyId: string, newStatus: 'ACTIVE' | 'RELEASED' | 'EXPIRED') => {
    if (!selectedContractId) return;
    setContracts(prev => prev.map(c => {
      if (c.id === selectedContractId) {
        const updated = c.warranties.map(w => w.id === warrantyId ? { ...w, status: newStatus } : w);
        const target = c.warranties.find(w => w.id === warrantyId);
        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'ویرایش وضعیت ضمانت',
          details: `وضعیت ضمانت‌نامه ${target?.referenceNumber} به ${newStatus === 'RELEASED' ? 'آزاد شده' : newStatus === 'EXPIRED' ? 'سررسید شده' : 'فعال'} تغییر یافت.`,
          date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
        };
        return {
          ...c,
          warranties: updated,
          auditLogs: [log, ...c.auditLogs]
        };
      }
      return c;
    }));
  };

  // Delete Revision
  const handleDeleteRevision = (revisionId: string) => {
    if (!selectedContractId) return;
    if (!assertCanMutateContract(selectedContract?.projectId, false)) return;
    const rev = selectedContract?.revisions.find(r => r.id === revisionId);
    const targetProjId = selectedContract?.projectId || selectedProjectId;
    const removedDays = Number(rev?.durationDifference) || 0;
    const nextContracts = contracts.map(c => {
      if (c.id === selectedContractId) {
        const updatedRevisions = c.revisions.filter(r => r.id !== revisionId);
        const nextEndDate =
          removedDays !== 0 && c.currentEndDate
            ? addDaysToShamsiDate(String(c.currentEndDate), -removedDays)
            : c.currentEndDate;
        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'حذف الحاقیه',
          details: `الحاقیه/دستورکار شماره ${rev?.version || revisionId} حذف شد.`,
          date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
        };
        return {
          ...c,
          currentEndDate: nextEndDate,
          revisions: updatedRevisions,
          auditLogs: [log, ...(c.auditLogs || [])]
        };
      }
      return c;
    });
    setContracts(nextContracts);
    localStorage.setItem('hamyar_cbs_contracts', JSON.stringify(nextContracts));
    try {
      const storedProjs = JSON.parse(localStorage.getItem('hamyar_projects') || '[]');
      if (Array.isArray(storedProjs) && targetProjId) {
        let pChanged = false;
        const nextProjs = storedProjs.map((p: any) => {
          if (String(p?.id) !== String(targetProjId)) return p;
          const prevRevs = Array.isArray(p.revisions) ? p.revisions : [];
          const nextRevs = prevRevs.filter((r: any) => r?.id !== revisionId && (!rev?.sourceVariationId || r?.sourceVariationId !== rev.sourceVariationId));
          if (nextRevs.length !== prevRevs.length) {
            pChanged = true;
            const nextProjEnd = removedDays !== 0 && p.endDate ? addDaysToShamsiDate(String(p.endDate), -removedDays) : p.endDate;
            return { ...p, revisions: nextRevs, endDate: nextProjEnd };
          }
          return p;
        });
        if (pChanged) {
          localStorage.setItem('hamyar_projects', JSON.stringify(nextProjs));
        }
      }
    } catch {}
    DocumentCascadeService.afterDocumentDeleted({
      projectId: targetProjId ? String(targetProjId) : undefined,
      recordId: String(revisionId),
      affectedKeys: ['hamyar_cbs_contracts', 'hamyar_projects'],
      eventsToDispatch: ['cbs-contracts-updated', 'projects-updated', 'wbs-updated'],
      resyncPlanning: Boolean(targetProjId),
      forceContractWbs: Boolean(targetProjId),
    });
  };

  // Save Edit Revision
  const handleSaveEditRevision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContractId || !editingRevision) return;
    if (!assertCanMutateContract(selectedContract?.projectId, false)) {
      setEditingRevision(null);
      return;
    }

    setContracts(prev => prev.map(c => {
      if (c.id === selectedContractId) {
        const updatedRevisions = c.revisions.map(r => r.id === editingRevision.id ? editingRevision : r);
        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'ویرایش الحاقیه',
          details: `اطلاعات الحاقیه/تغییر شماره ${editingRevision.version} ویرایش و به‌روزرسانی شد.`,
          date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
        };
        return {
          ...c,
          revisions: updatedRevisions,
          auditLogs: [log, ...c.auditLogs]
        };
      }
      return c;
    }));
    setEditingRevision(null);
  };

  // Delete Warranty
  const handleDeleteWarranty = (warrantyId: string) => {
    if (!selectedContractId) return;
    if (!assertCanMutateContract(selectedContract?.projectId, false)) return;
    const w = selectedContract?.warranties.find(item => item.id === warrantyId);
    setContracts(prev => prev.map(c => {
      if (c.id === selectedContractId) {
        const updated = c.warranties.filter(item => item.id !== warrantyId);
        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'حذف ضمانت‌نامه',
          details: `ضمانت‌نامه شماره ${w?.referenceNumber || warrantyId} حذف گردید.`,
          date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
        };
        return {
          ...c,
          warranties: updated,
          auditLogs: [log, ...c.auditLogs]
        };
      }
      return c;
    }));
  };

  // Save Edit Warranty
  const handleSaveEditWarranty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContractId || !editingWarranty) return;
    if (!assertCanMutateContract(selectedContract?.projectId, false)) {
      setEditingWarranty(null);
      return;
    }

    setContracts(prev => prev.map(c => {
      if (c.id === selectedContractId) {
        const updated = c.warranties.map(w => w.id === editingWarranty.id ? editingWarranty : w);
        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'ویرایش ضمانت‌نامه',
          details: `اطلاعات ضمانت‌نامه شماره ${editingWarranty.referenceNumber} ویرایش شد.`,
          date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
        };
        return {
          ...c,
          warranties: updated,
          auditLogs: [log, ...c.auditLogs]
        };
      }
      return c;
    }));
    setEditingWarranty(null);
  };

  // Real File Upload with Document Category
  const handleDocFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !selectedContractId) return;

    const newAttachments: ContractAttachment[] = Array.from(files).map((f, idx) => ({
      id: `att-${Date.now()}-${idx}`,
      name: f.name,
      size: (f.size / (1024 * 1024)).toFixed(2) + ' MB',
      type: f.name.split('.').pop()?.toUpperCase() || 'DOCUMENT',
      url: URL.createObjectURL(f),
      date: new Date().toLocaleDateString('fa-IR'),
      category: docUploadCategory
    }));

    setContracts(prev => prev.map(c => {
      if (c.id === selectedContractId) {
        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'بارگذاری پیوست فنی',
          details: `${newAttachments.length} فایل جدید به اسناد قرارداد پیوست شد: (${newAttachments.map(a => a.name).join(', ')})`,
          date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
        };
        return {
          ...c,
          attachments: [...newAttachments, ...(c.attachments || [])],
          auditLogs: [log, ...c.auditLogs]
        };
      }
      return c;
    }));
  };

  // Delete Attachment
  const handleDeleteAttachment = (attId: string) => {
    if (!selectedContractId) return;
    setContracts(prev => prev.map(c => {
      if (c.id === selectedContractId) {
        const att = c.attachments.find(a => a.id === attId);
        const updated = c.attachments.filter(a => a.id !== attId);
        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'حذف پیوست',
          details: `فایل پیوست ${att?.name || attId} حذف گردید.`,
          date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
        };
        return {
          ...c,
          attachments: updated,
          auditLogs: [log, ...c.auditLogs]
        };
      }
      return c;
    }));
  };

  // Transition Workflow
  const handleWorkflowTransition = (targetStatus: ContractStatus, stepName: string) => {
    if (!selectedContractId || !selectedContract) return;

    setConfirmDialog({
      isOpen: true,
      title: 'انتقال گام گردش کار قرارداد',
      message: `آیا تایید می‌کنید که این قرارداد به وضعیت "${targetStatus === 'ACTIVE' ? 'فعال و ابلاغ شده' : targetStatus === 'UNDER_REVIEW' ? 'تحت بررسی کارفرما' : targetStatus}" منتقل شود؟`,
      confirmText: 'تایید انتقال',
      cancelText: 'انصراف',
      isDanger: false,
      onConfirm: () => {
        setContracts(prev => prev.map(c => {
          if (c.id === selectedContractId) {
            const log: ContractAuditLog = {
              id: `l-${Date.now()}`,
              user: currentUser?.username || 'system',
              action: 'گردش کار',
              details: `تغییر وضعیت قرارداد از ${c.status} به ${targetStatus} (${stepName}).`,
              date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
            };
            return {
              ...c,
              status: targetStatus,
              auditLogs: [log, ...c.auditLogs]
            };
          }
          return c;
        }));
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  // Add Note
  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContractId || !noteText.trim()) return;

    const note: ContractNote = {
      id: `n-${Date.now()}`,
      author: currentUser?.username || 'system',
      text: noteText,
      date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
    };

    setContracts(prev => prev.map(c => {
      if (c.id === selectedContractId) {
        return {
          ...c,
          notes: [...c.notes, note]
        };
      }
      return c;
    }));
    setNoteText('');
  };

  // Sync CBS Nodes from Project CBS Definition to Contract Mapping
  const handleSyncCbsNodes = (contractId: string) => {
    const targetContract = contracts.find((c) => c.id === contractId);
    if (!assertCanMutateContract(targetContract?.projectId || selectedProjectId, false)) return;
    const savedNodes = localStorage.getItem('hamyar_cbs_nodes');
    if (!savedNodes) {
      appToast.error('هیچ ساختار شکستی (CBS) برای این پروژه تعریف نشده است. لطفاً ابتدا در بخش مدیریت قراردادها ساختار شکست را تعریف کنید.');
      return;
    }
    
    try {
      const allNodes = JSON.parse(savedNodes);
      const projectNodes = allNodes.filter((n: any) => String(n.projectId).trim() === String(selectedProjectId).trim());
      
      if (projectNodes.length === 0) {
        appToast.error('هیچ گره ساختار شکستی (CBS) فعال در این پروژه یافت نشد.');
        return;
      }
      
      // Filter root nodes (nodes without parent)
      const rootNodes = projectNodes.filter((n: any) => !n.parentId);
      
      // Calculate total budget from all root nodes or leaf nodes. Sum of budgets of root nodes is standard.
      const totalCbsBudget = rootNodes.reduce((sum: number, n: any) => sum + (n.budget || 0), 0);

      const newMapping: CbsMappingItem[] = projectNodes.map((node: any) => ({
        cbsCode: node.code,
        allocatedAmount: node.budget || 0,
        weightPercent: node.weightPercent || 0
      }));

      setContracts(prev => prev.map(c => {
        if (c.id === contractId) {
          const curLabel = c.currency || 'ریال';
          const updatedAudit = [
            {
              id: `l-${Date.now()}`,
              user: currentUser?.username || 'system',
              action: 'همگام‌سازی ساختار شکست CBS',
              details: `تعداد ${projectNodes.length} گره ساختار شکست با مبالغ مصوب با پیمان همگام‌سازی شد. مبلغ جدید پیمان: ${totalCbsBudget.toLocaleString('fa-IR')} ${curLabel}`,
              date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5)
            },
            ...c.auditLogs
          ];
          return {
            ...c,
            initialAmount: totalCbsBudget || c.initialAmount,
            baseBudgetAmount: totalCbsBudget || c.baseBudgetAmount,
            cbsMapping: newMapping,
            auditLogs: updatedAudit
          };
        }
        return c;
      }));

      appToast.success(
        `همگام‌سازی انجام شد (${projectNodes.length.toLocaleString('fa-IR')} گره · مبلغ کل: ${totalCbsBudget.toLocaleString('fa-IR')} ${targetContract?.currency || 'ریال'})`
      );
    } catch (e) {
      console.error("Error syncing CBS nodes", e);
      appToast.error('خطا در خواندن یا پردازش اطلاعات ساختار شکست.');
    }
  };

  // Add Mapping Item
  const [mappingForm, setMappingForm] = useState({ cbsCode: '', allocatedAmount: 0 });
  const handleAddMapping = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContractId || !selectedContract || !mappingForm.cbsCode) return;
    if (!assertCanMutateContract(selectedContract.projectId, false)) return;

    const totalAllocated = selectedContract.cbsMapping.reduce((sum, item) => sum + item.allocatedAmount, 0);
    const { currentAmount } = calculateContractAmounts(selectedContract);
    
    // We should subtract the existing mapping amount if we are overwriting it
    const existingMapping = selectedContract.cbsMapping.find(item => item.cbsCode.trim() === mappingForm.cbsCode.trim());
    const existingAmount = existingMapping ? existingMapping.allocatedAmount : 0;

    const contractCurrency = selectedContract.currency || activeCurrency;
    if (totalAllocated - existingAmount + Number(mappingForm.allocatedAmount) > currentAmount) {
      appToast.error('مجموع توزیع بودجه در ساختار شکست نمی‌تواند بیشتر از مبلغ کل قرارداد باشد!');
      return;
    }

    // --- CONTROLLING ALLOCATION CEILING BASED ON BASELINE BUDGET ---
    const targetCbsNode = cbsNodes.find((n: any) => String(n.code).trim() === String(mappingForm.cbsCode).trim());
    if (targetCbsNode) {
      // Find all allocations for this CBS code in OTHER contracts of this project
      const totalAllocatedInOtherContracts = contracts
        .filter(c => String(c.projectId).trim() === String(selectedProjectId).trim() && c.id !== selectedContractId)
        .reduce((sum, c) => {
          const mapping = c.cbsMapping?.find((m: any) => String(m.cbsCode).trim() === String(targetCbsNode.code).trim());
          return sum + (mapping?.allocatedAmount || 0);
        }, 0);
      
      const baselineCeiling = targetCbsNode.budget || 0;
      const requestedAmount = Number(mappingForm.allocatedAmount);

      if (totalAllocatedInOtherContracts + requestedAmount > baselineCeiling) {
        const overflow = (totalAllocatedInOtherContracts + requestedAmount) - baselineCeiling;
        appToast.error(
          `خطای سقف بودجه مبنا در کد ${targetCbsNode.code}: سقف مجاز ${baselineCeiling.toLocaleString('fa-IR')} ${contractCurrency} | سرریز مازاد ${overflow.toLocaleString('fa-IR')} ${contractCurrency}.`
        );
        return;
      }
    } else if (cbsNodes.length > 0) {
      appToast.error('کد ساختار شکست وارد شده در تعاریف ساختار شکست (CBS) پروژه یافت نشد! لطفاً از لیست کدهای معتبر انتخاب کنید.');
      return;
    }

    const calculatedWeightPercent = currentAmount > 0 ? (Number(mappingForm.allocatedAmount) / currentAmount) * 100 : 0;

    const newItem: CbsMappingItem = {
      cbsCode: mappingForm.cbsCode.trim(),
      allocatedAmount: Number(mappingForm.allocatedAmount),
      weightPercent: Number(calculatedWeightPercent.toFixed(2))
    };

    setContracts(prev => prev.map(c => {
      if (c.id === selectedContractId) {
        const existingIndex = c.cbsMapping.findIndex(item => item.cbsCode === mappingForm.cbsCode.trim());
        let updatedMapping = [...c.cbsMapping];
        if (existingIndex > -1) {
          updatedMapping[existingIndex] = newItem;
        } else {
          updatedMapping.push(newItem);
        }

        // recalculate weights of all mapped items dynamically
        updatedMapping = updatedMapping.map(m => ({
          ...m,
          weightPercent: currentAmount > 0 ? Number(((m.allocatedAmount / currentAmount) * 100).toFixed(2)) : 0
        }));

        const log: ContractAuditLog = {
          id: `l-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'تخصیص CBS',
          details: `مبلغ ${Number(mappingForm.allocatedAmount).toLocaleString('fa-IR')} ${contractCurrency} به کد CBS ${mappingForm.cbsCode} تخصیص یافت. (کنترل سقف بودجه مبنا انجام شد)`,
          date: getTodayShamsi()
        };

        return {
          ...c,
          cbsMapping: updatedMapping,
          auditLogs: [log, ...c.auditLogs]
        };
      }
      return c;
    }));

    setMappingForm({ cbsCode: '', allocatedAmount: 0 });
  };

  const handleRemoveMapping = (code: string) => {
    if (!selectedContractId) return;
    const targetContract = contracts.find(c => c.id === selectedContractId);
    const targetProjId = targetContract?.projectId || selectedProjectId;

    const updatedContracts = contracts.map(c => {
      if (c.id === selectedContractId) {
        const updated = c.cbsMapping.filter(item => item.cbsCode !== code);
        return {
          ...c,
          cbsMapping: updated
        };
      }
      return c;
    });
    setContracts(updatedContracts);
    localStorage.setItem('hamyar_cbs_contracts', JSON.stringify(updatedContracts));

    // Also remove from hamyar_cbs_nodes for this project if present
    try {
      const storedNodes = JSON.parse(localStorage.getItem('hamyar_cbs_nodes') || '[]');
      if (Array.isArray(storedNodes)) {
        const remainingNodes = storedNodes.filter((n: any) => 
          !( (String(n.projectId).trim() === String(targetProjId).trim() || String(n.projectId).trim() === String(selectedProjectId).trim()) && String(n.code).trim() === String(code).trim() )
        );
        localStorage.setItem('hamyar_cbs_nodes', JSON.stringify(remainingNodes));
      }
    } catch (err) {}

    // Also remove from hamyar_estimates (Technical Office CBS Engineering)
    try {
      const storedEst = JSON.parse(localStorage.getItem('hamyar_estimates') || '[]');
      if (Array.isArray(storedEst)) {
        const remainingEst = storedEst.filter((e: any) => {
          const estProjId = String(e.projectId || '').trim();
          if (estProjId === String(targetProjId).trim() || estProjId === String(selectedProjectId).trim()) {
            const itemCode = String(e.code || e.itemCode || e.cbsCode || '').trim().toLowerCase();
            return itemCode !== String(code).trim().toLowerCase();
          }
          return true;
        });
        localStorage.setItem('hamyar_estimates', JSON.stringify(remainingEst));
      }
    } catch (err) {}

    window.dispatchEvent(new Event('storage'));
    window.dispatchEvent(new CustomEvent('cbs-nodes-updated', { detail: { projectId: targetProjId } }));
    window.dispatchEvent(new CustomEvent('cbs-contracts-updated', { detail: { projectId: targetProjId } }));
    window.dispatchEvent(new CustomEvent('estimates-updated', { detail: { projectId: targetProjId } }));
  };

  // Status Badge UI helper
  const getStatusBadge = (status: ContractStatus) => {
    switch (status) {
      case 'REGISTERED': return <span className="px-3 py-1 bg-blue-50 text-blue-700 text-[10px] font-black rounded-full border border-blue-200">ثبت شده</span>;
      case 'DRAFT': return <span className="px-3 py-1 bg-stone-100 text-stone-700 text-[10px] font-black rounded-full border border-[#e5ded0]">پیش‌نویس</span>;
      case 'UNDER_REVIEW': return <span className="px-3 py-1 bg-amber-50 text-amber-700 text-[10px] font-black rounded-full border border-amber-200">در حال بررسی</span>;
      case 'APPROVED': return <span className="px-3 py-1 bg-stone-50 text-stone-900 text-[10px] font-black rounded-full border border-blue-200">تصویب‌شده</span>;
      case 'ACTIVE': return <span className="px-3 py-1 bg-emerald-50 text-emerald-700 text-[10px] font-black rounded-full border border-emerald-200/60 shadow-sm shadow-emerald-500/10">ابلاغ‌شده و فعال</span>;
      case 'SUSPENDED': return <span className="px-3 py-1 bg-rose-50 text-rose-700 text-[10px] font-black rounded-full border border-rose-200">تعلیق‌شده</span>;
      case 'COMPLETED': return <span className="px-3 py-1 bg-teal-50 text-teal-700 text-[10px] font-black rounded-full border border-teal-200">خاتمه‌یافته</span>;
      case 'CLOSED': return <span className="px-3 py-1 bg-purple-50 text-purple-700 text-[10px] font-black rounded-full border border-purple-200">مختومه</span>;
      default: return <span className="px-3 py-1 bg-stone-100 text-stone-600 text-[10px] font-black rounded-full">{status}</span>;
    }
  };

  const getContractTypeLabel = (type: ContractType) => {
    switch (type) {
      case 'CBS': return 'ساختار شکست یکپارچه (CBS)';
      case 'EPC': return 'طراحی، خرید و ساخت (EPC)';
      case 'UNIT_PRICE': return 'فهرست‌بهایی / آحادبها';
      case 'LUMP_SUM': return 'مقطوع (Lump Sum)';
      case 'COST_PLUS': return 'مدیریت پیمان (Cost Plus)';
      default: return type;
    }
  };

  return (
    <div className="theme-adaptive-module space-y-6 pb-12 text-right text-stone-900 dark:text-slate-100" dir="rtl">
      {/* Top Title and Actions */}
      <div className="bg-white dark:bg-slate-900 p-8 rounded-[2.5rem] border border-stone-200/80 dark:border-slate-800 shadow-sm flex flex-col xl:flex-row justify-between items-center gap-8">
        <div className="flex items-center gap-6">
          <div className="w-16 h-16 bg-stone-900 dark:bg-slate-800 rounded-[1.5rem] flex items-center justify-center text-amber-500 shadow-2xl shadow-stone-500/20 border border-transparent dark:border-slate-700">
            <FolderKanban size={32} />
          </div>
          <div>
            <h2 className="text-2xl font-black text-stone-900 dark:text-white tracking-tight">
              مدیریت پیمان‌های پروژه‌محور
            </h2>
            <p className="text-stone-500 dark:text-slate-400 text-xs font-bold mt-1">
              یکپارچه‌سازی قراردادها با ساختار شکست هزینه (CBS) و کنترل مالی هوشمند
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-black text-stone-400 dark:text-slate-400 uppercase tracking-widest">پروژه فعال:</span>
            <select 
              value={selectedProjectId}
              onChange={(e) => {
                setSelectedProjectId(e.target.value);
                setSelectedContractId(null);
              }}
              className="text-xs font-black text-stone-900 dark:text-white outline-none bg-transparent border-b border-stone-200 dark:border-slate-700 pb-0.5 focus:border-amber-500 transition-colors"
            >
              {accessibleProjects.length === 0 ? (
                <option value="">هیچ پروژه مجازی یافت نشد</option>
              ) : (
                accessibleProjects.map(p => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))
              )}
            </select>
          </div>

          <button
            onClick={() => {
              if (!isEmployerPmorWS && currentUser?.role !== 'SYSTEM_ADMIN') {
                appToast.error('ثبت قرارداد جدید صرفاً توسط مدیر پروژه کارفرما، سرپرست کارگاه کارفرما و مدیر کل سیستم امکان‌پذیر است.');
                return;
              }
              setNewContractForm(prev => ({
                ...prev,
                type: isCbsProject ? 'CBS' : 'EPC'
              }));
              setIsCreateModalOpen(true);
            }}
            className="flex items-center gap-2 px-6 py-2.5 bg-amber-500 text-stone-950 font-black rounded-xl text-xs font-black shadow-lg shadow-amber-500/20 transition-all hover:scale-105 active:scale-95 cursor-pointer"
          >
            <Plus size={18} />
            <span>ثبت قرارداد جدید</span>
          </button>
        </div>
      </div>

      {/* Unallocated Project Warning Banner */}
      {!isProjectAllocated && activeProjectObj && (
        <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center gap-3 text-amber-950 text-xs font-bold leading-relaxed shadow-sm animate-fadeIn">
          <AlertTriangle size={20} className="text-amber-600 shrink-0" />
          <div>
            <span className="font-black text-amber-950 block">پروژه در وضعیت ثبت اولیه (قبل از تخصیص مدیر کل سیستم)</span>
            این پروژه هنوز توسط مدیر کل سیستم تخصیص داده نشده است. قراردادهای ثبت‌شده صرفاً توسط مدیر پروژه کارفرما، سرپرست کارگاه کارفرما و مدیر کل سیستم قابل مشاهده و مدیریت می‌باشند.
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex bg-stone-100/80 dark:bg-slate-800/80 p-1.5 rounded-[1.5rem] gap-1.5 border border-stone-200/50 dark:border-slate-700 w-fit">
        <button
          onClick={() => { setActiveTab('project-list'); setSelectedContractId(null); }}
          className={`px-6 py-2.5 text-xs font-black rounded-2xl transition-all flex items-center gap-3 ${
            activeTab === 'project-list' && !selectedContractId
              ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 shadow-lg shadow-stone-900/20'
              : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
          }`}
        >
          <FolderKanban size={18} />
          <span>لیست پروژه‌ها ({projects.length})</span>
        </button>
        <button
          onClick={() => { setActiveTab('dashboard'); setSelectedContractId(null); }}
          className={`px-6 py-2.5 text-xs font-black rounded-2xl transition-all flex items-center gap-3 ${
            activeTab === 'dashboard' && !selectedContractId
              ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 shadow-lg shadow-stone-900/20'
              : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-white'
          }`}
        >
          <Layers size={18} />
          <span>داشبورد و تحلیل مبالغ</span>
        </button>
        <button
          onClick={() => { setActiveTab('registry'); setSelectedContractId(null); }}
          className={`px-6 py-2.5 text-xs font-black rounded-2xl transition-all flex items-center gap-3 ${
            activeTab === 'registry' && !selectedContractId
              ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 shadow-lg shadow-stone-900/20'
              : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-white'
          }`}
        >
          <BookOpen size={18} />
          <span>دفتر ثبت قراردادها ({projectContracts.length})</span>
        </button>

        {selectedContractId && selectedContract && (
          <div className="flex items-center gap-1 bg-stone-50/50 dark:bg-slate-800 px-3 py-1 rounded-t-2xl border-b-2 border-amber-600 text-amber-600 dark:text-amber-400">
            <FileText size={14} className="animate-pulse" />
            <span className="text-xs font-black truncate max-w-[200px]">
              جزئیات: {selectedContract.number}
            </span>
            <button 
              onClick={() => setSelectedContractId(null)} 
              className="p-1 hover:bg-blue-100 rounded-full text-amber-600 mr-2"
              title="بستن پنل جزئیات"
            >
              ×
            </button>
          </div>
        )}
      </div>

      {/* RENDER CONTENT */}

      {/* 1. DASHBOARD VIEW */}
      {activeTab === 'dashboard' && !selectedContractId && (
        <div className="space-y-6 animate-fadeIn">
          {/* Smart Alerts Row: Expiring Warranties & Legal 25% Ceiling */}
          {(() => {
            const expiringWarranties = projectContracts.flatMap(c =>
              c.warranties
                .filter(w => w.status === 'ACTIVE')
                .map(w => ({ contract: c, warranty: w, info: getWarrantyExpiryStatus(w) }))
                .filter(x => x.info.tone === 'warning' || x.info.tone === 'expired')
            );
            const highVariationContracts = projectContracts
              .map(c => ({ contract: c, legal: getContractLegal25Metrics(c) }))
              .filter(x => x.legal.isWarning || x.legal.isExceeded);

            return (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className={`p-4 rounded-3xl border flex items-center gap-3 text-xs font-bold leading-relaxed shadow-sm ${
                  expiringWarranties.length > 0
                    ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/50 text-rose-900 dark:text-rose-200'
                    : 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-800/40 text-emerald-900 dark:text-emerald-200'
                }`}>
                  <span className={`p-2.5 rounded-2xl flex items-center justify-center shrink-0 ${
                    expiringWarranties.length > 0 ? 'bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300' : 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-300'
                  }`}>
                    <Landmark size={18} />
                  </span>
                  <div>
                    <span className="font-black text-stone-900 dark:text-white block">
                      رادار پایش هوشمند تضامین بانکی و بیمه‌نامه‌های پیمان
                    </span>
                    {expiringWarranties.length > 0 ? (
                      <span>
                        تعداد <strong>{expiringWarranties.length.toLocaleString('fa-IR')} فقره</strong> ضمانت‌نامه/بیمه‌نامه در آستانه سررسید (کمتر از ۳۰ روز) یا منقضی‌شده قرار دارد و نیازمند اخطار تمدید فوری است.
                      </span>
                    ) : (
                      <span>
                        کلیه تضامین بانکی و بیمه‌نامه‌های ثبت‌شده دارای اعتبار زمانی کافی هستند (هشدار خودکار ۳۰ روز قبل از سررسید فعال است).
                      </span>
                    )}
                  </div>
                </div>

                <div className={`p-4 rounded-3xl border flex items-center gap-3 text-xs font-bold leading-relaxed shadow-sm ${
                  highVariationContracts.length > 0
                    ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/50 text-amber-900 dark:text-amber-200'
                    : 'bg-stone-50 dark:bg-slate-900 border-stone-200/80 dark:border-slate-800 text-stone-700 dark:text-slate-300'
                }`}>
                  <span className={`p-2.5 rounded-2xl flex items-center justify-center shrink-0 ${
                    highVariationContracts.length > 0 ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-300' : 'bg-stone-200/70 dark:bg-slate-800 text-amber-600 dark:text-amber-400'
                  }`}>
                    <Scale size={18} />
                  </span>
                  <div>
                    <span className="font-black text-stone-900 dark:text-white block">
                      {isCbsProject
                        ? `کنترل سقف قانونی ماده ۲۲ نشریه ۵۴۹۰ (±${Number(activeProjectObj?.cbsTerms?.maxVariationCeilingPercent ?? 20).toLocaleString('fa-IR')}٪ تغییرات محدوده EPC)`
                        : 'کنترل سقف قانونی ۲۵٪ تغییرات مقادیر (ماده ۲۹ شرایط عمومی پیمان)'}
                    </span>
                    {highVariationContracts.length > 0 ? (
                      <span>
                        در <strong>{highVariationContracts.length.toLocaleString('fa-IR')} قرارداد</strong> میزان الحاقیه‌ها به آستانه هشدار سقف قانونی رسیده یا از آن عبور کرده است.
                      </span>
                    ) : (
                      <span>
                        {isCbsProject
                          ? `تغییرات محدوده و مبالغ پیمان EPC در سقف مجاز ماده ۲۲ (±${Number(activeProjectObj?.cbsTerms?.maxVariationCeilingPercent ?? 20).toLocaleString('fa-IR')}٪ مبلغ اولیه) قرار دارد.`
                          : 'تغییرات مقادیر و مبالغ تمامی پیمان‌ها در محدوده مجاز قانونی (حداکثر ۲۵٪ افزایش یا کاهش مبلغ اولیه پیمان) قرار دارد.'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Circular 5490 EPC / CBS Legal & Financial Terms Summary Bar */}
          {isCbsProject && activeProjectObj && (() => {
            const cbsNodesForProj = (() => {
              try {
                const raw = JSON.parse(localStorage.getItem('hamyar_cbs_nodes') || '[]');
                return Array.isArray(raw)
                  ? raw.filter((n: any) => String(n.projectId).trim() === String(activeProjectObj.id).trim())
                  : [];
              } catch {
                return [];
              }
            })();
            const legalFin = computeContractLegalFinancials(activeProjectObj, { cbsNodes: cbsNodesForProj });
            const terms = activeProjectObj.cbsTerms;
            return (
              <div className="bg-white dark:bg-slate-900 p-4 rounded-3xl border border-amber-200/80 dark:border-amber-800/40 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="p-2 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
                      <ShieldCheck size={16} />
                    </span>
                    <span className="text-xs font-black text-stone-900 dark:text-white">
                      خلاصه ضوابط اختصاصی پیمان EPC / CBS (نشریه ۵۴۹۰)
                    </span>
                  </div>
                  <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                    {legalFin.legalFrameworkLabel}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/80 border border-[#ece5d8] dark:border-slate-700">
                    <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400 block">سقف تغییر محدوده / جریمه تأخیر</span>
                    <span className="font-black text-stone-900 dark:text-white mt-1 block">
                      ماده ۲۲: ±{legalFin.maxVariationCeilingPct.toLocaleString('fa-IR')}٪ | جریمه: {Number(terms?.liquidatedDamagesCapPercent ?? 10).toLocaleString('fa-IR')}٪
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/80 border border-[#ece5d8] dark:border-slate-700">
                    <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400 block">نرخ تفکیکی بیمه E / P / C</span>
                    <span className="font-black text-stone-900 dark:text-white mt-1 block">
                      E: {terms?.engineeringInsurancePercent ?? legalFin.flatInsurancePct ?? legalFin.insurancePct}٪ | P: {terms?.procurementInsurancePercent ?? legalFin.flatInsurancePct ?? legalFin.insurancePct}٪ | C: {terms?.constructionInsurancePercent ?? legalFin.flatInsurancePct ?? legalFin.insurancePct}٪
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/80 border border-[#ece5d8] dark:border-slate-700">
                    <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400 block">
                      {legalFin.isWeightedEpcInsurance ? 'بیمه مؤثر وزن‌دار E/P/C (ماده ۳۸)' : 'برآورد بیمه ماده ۳۸'}
                    </span>
                    <span className="font-black text-amber-700 dark:text-amber-300 mt-1 block">
                      {legalFin.insurancePct.toLocaleString('fa-IR')}٪ — {(legalFin.insuranceAmount / 1000000000).toLocaleString('fa-IR', { maximumFractionDigits: 2 })} میلیارد {activeCurrency}
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/80 border border-[#ece5d8] dark:border-slate-700">
                    <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400 block">بخش ارزی و نرخ مبنا</span>
                    <span className="font-black text-stone-900 dark:text-white mt-1 block">
                      {terms?.hasForeignCurrencyPortion
                        ? `${terms.foreignCurrencyCode || 'EUR'} — نرخ مبنا ${Number(terms.baseExchangeRate || 0).toLocaleString('fa-IR')} ${activeCurrency}`
                        : 'تمام‌ریالی (فاقد بخش ارزی)'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* KPI Executive Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 p-5 rounded-[2rem] border border-[#ece5d8] dark:border-slate-800 shadow-sm flex flex-col justify-between">
              <span className="text-stone-400 dark:text-slate-400 font-bold text-[11px] block">۱. بودجه مصوب مبنای پروژه (BAC)</span>
              <div className="flex items-baseline gap-1.5 mt-2">
                <span className="text-2xl font-black text-stone-900 dark:text-white font-mono">
                  {(totalProjectBudgetBaseline / 1000000000).toLocaleString('fa-IR', { maximumFractionDigits: 2 })}
                </span>
                <span className="text-[11px] text-stone-500 dark:text-slate-400 font-bold">میلیارد {activeCurrency}</span>
              </div>
              <div className="text-[10px] text-stone-500 dark:text-slate-400 font-bold mt-2">
                معادل {totalProjectBudgetBaseline.toLocaleString('fa-IR')} {activeCurrency}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 rounded-[2rem] border border-[#ece5d8] dark:border-slate-800 shadow-sm flex flex-col justify-between">
              <span className="text-stone-400 dark:text-slate-400 font-bold text-[11px] block">۲. مجموع تعهدات قراردادهای ابلاغی</span>
              <div className="flex items-baseline gap-1.5 mt-2">
                <span className="text-2xl font-black text-amber-600 dark:text-amber-400 font-mono">
                  {(totalContractedAmount / 1000000000).toLocaleString('fa-IR', { maximumFractionDigits: 2 })}
                </span>
                <span className="text-[11px] text-amber-600 dark:text-amber-400 font-bold">میلیارد {activeCurrency}</span>
              </div>
              <div className="text-[10px] text-amber-600 dark:text-amber-400 font-bold mt-2">
                {totalProjectBudgetBaseline > 0 ? ((totalContractedAmount / totalProjectBudgetBaseline) * 100).toFixed(1) : '0.0'}٪ از بودجه کل پروژه تعهد شده است
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 rounded-[2rem] border border-[#ece5d8] dark:border-slate-800 shadow-sm flex flex-col justify-between">
              <span className="text-stone-400 dark:text-slate-400 font-bold text-[11px] block">۳. بودجه آزاد تخصیص‌نیافته</span>
              <div className="flex items-baseline gap-1.5 mt-2">
                <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
                  {(Math.max(0, totalProjectBudgetBaseline - totalContractedAmount) / 1000000000).toLocaleString('fa-IR', { maximumFractionDigits: 2 })}
                </span>
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">میلیارد {activeCurrency}</span>
              </div>
              <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold mt-2">
                {Math.max(0, remainingBudgetPercent).toFixed(1)}٪ ظرفیت آزاد جهت تعریف پیمان‌های آتی
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 rounded-[2rem] border border-[#ece5d8] dark:border-slate-800 shadow-sm flex flex-col justify-between">
              <span className="text-stone-400 dark:text-slate-400 font-bold text-[11px] block">۴. ارزش تضامین و بیمه‌نامه‌های فعال</span>
              <div className="flex items-baseline gap-1.5 mt-2">
                <span className="text-2xl font-black text-purple-600 dark:text-purple-400 font-mono">
                  {(totalWarrantiesValue / 1000000000).toLocaleString('fa-IR', { maximumFractionDigits: 2 })}
                </span>
                <span className="text-[11px] text-purple-600 dark:text-purple-400 font-bold">میلیارد {activeCurrency}</span>
              </div>
              <div className="text-[10px] text-purple-600 dark:text-purple-400 font-bold mt-2">
                اسناد تضمین حسن انجام تعهدات، پیش‌پرداخت و بیمه
              </div>
            </div>
          </div>

          {/* Executive Analytical Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-3xl border border-[#ece5d8] dark:border-slate-800 shadow-sm space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="font-black text-stone-800 dark:text-white text-sm flex items-center gap-2">
                  <TrendingUp size={18} className="text-amber-600 dark:text-amber-400" />
                  ماتریس عملکرد مالی، زمانی و پیشرفت فیزیکی پیمان‌های پروژه
                </h3>
                <button
                  onClick={() => setActiveTab('registry')}
                  className="text-xs font-black text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  ورود به دفتر ثبت قراردادها ←
                </button>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                <div className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/60 border border-[#ece5d8] dark:border-slate-700/70">
                  <div className="flex justify-between text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">
                    <span>درصد جذب و تعهد بودجه در پیمان‌ها</span>
                    <span className="font-black text-amber-600 dark:text-amber-400">
                      {totalProjectBudgetBaseline > 0 ? ((totalContractedAmount / totalProjectBudgetBaseline) * 100).toFixed(1) : '0.0'}٪
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-stone-200 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-full transition-all"
                      style={{ width: `${totalProjectBudgetBaseline > 0 ? Math.min((totalContractedAmount / totalProjectBudgetBaseline) * 100, 100) : 0}%` }}
                    />
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/60 border border-[#ece5d8] dark:border-slate-700/70">
                  <div className="flex justify-between text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">
                    <span>ظرفیت بودجه آزاد (بدون پیمان)</span>
                    <span className="font-black text-emerald-600 dark:text-emerald-400">
                      {Math.max(0, remainingBudgetPercent).toFixed(1)}٪
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-stone-200 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all"
                      style={{ width: `${Math.max(0, Math.min(remainingBudgetPercent, 100))}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Detailed Table of Contracts in Dashboard */}
              <div className="overflow-x-auto rounded-2xl border border-[#ece5d8] dark:border-slate-800">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="bg-[#faf8f4] dark:bg-slate-800/80 border-b border-[#ece5d8] dark:border-slate-700 text-[11px] font-black text-stone-500 dark:text-slate-400">
                      <th className="p-3">شماره و عنوان پیمان</th>
                      <th className="p-3">مبلغ جاری ({activeCurrency})</th>
                      <th className="p-3 text-center">تغییرات (ماده ۲۹)</th>
                      <th className="p-3 text-center">زمان سپری‌شده</th>
                      <th className="p-3 text-center">پیشرفت واقعی (EV)</th>
                      <th className="p-3 text-center">پرونده</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800 text-xs">
                    {projectContracts.map(c => {
                      const { currentAmount } = calculateContractAmounts(c);
                      const timeMetrics = getContractTimeMetrics(c);
                      const ledger = getContractExecutionLedger(c);
                      const legal25 = getContractLegal25Metrics(c);
                      return (
                        <tr key={c.id} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/50 transition-all">
                          <td className="p-3">
                            <span className="font-black text-xs text-stone-800 dark:text-slate-100 block">{c.title}</span>
                            <span className="text-[10px] text-stone-400 dark:text-slate-400 font-bold block mt-0.5">
                              {c.number} · پیمانکار: {c.contractor}
                            </span>
                          </td>
                          <td className="p-3 font-mono font-black text-stone-800 dark:text-slate-200">
                            {currentAmount.toLocaleString('fa-IR')}
                          </td>
                          <td className="p-3 text-center">
                            <span className={`font-mono font-black text-[11px] ${
                              legal25.isExceeded ? 'text-rose-600 dark:text-rose-400' : legal25.isWarning ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                            }`}>
                              +{legal25.positivePercent}٪ / -{legal25.negativePercent}٪
                            </span>
                          </td>
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-2">
                              <div className="w-16 h-1.5 bg-stone-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                <div className={`h-full ${timeMetrics.isOverdue ? 'bg-rose-500' : 'bg-blue-500'}`} style={{ width: `${timeMetrics.elapsedPercent}%` }} />
                              </div>
                              <span className="text-[10px] font-mono font-bold text-stone-600 dark:text-slate-300">{timeMetrics.elapsedPercent}٪</span>
                            </div>
                          </td>
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-2">
                              <div className="w-16 h-1.5 bg-stone-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                <div className="h-full bg-emerald-500" style={{ width: `${ledger.actualProgress}%` }} />
                              </div>
                              <span className="text-[10px] font-mono font-black text-emerald-600 dark:text-emerald-400">{ledger.actualProgress}٪</span>
                            </div>
                          </td>
                          <td className="p-3 text-center">
                            <button
                              onClick={() => { setSelectedContractId(c.id); setDetailSubTab('info'); }}
                              className="px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500 text-amber-700 dark:text-amber-300 hover:text-stone-950 rounded-xl text-[10px] font-black transition-all cursor-pointer"
                            >
                              مدیریت پیمان
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {projectContracts.length === 0 && (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-xs text-stone-400 dark:text-slate-500 font-bold">
                          هیچ قراردادی برای این پروژه ثبت نشده است. از دکمه «ثبت قرارداد جدید» در بالای صفحه استفاده نمایید.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Governance & Standards Widget */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-[#ece5d8] dark:border-slate-800 shadow-sm space-y-5 flex flex-col justify-between">
              <div className="space-y-4">
                <h3 className="font-black text-stone-800 dark:text-white text-sm flex items-center gap-2">
                  <ShieldCheck size={18} className="text-emerald-600 dark:text-emerald-400" />
                  استانداردها و ضوابط کنترلی پیمان (PMO)
                </h3>
                <ul className="text-[11px] text-stone-600 dark:text-slate-300 font-bold space-y-3 list-disc pr-4 leading-relaxed">
                  <li>
                    <strong>انطباق ۱به۱ WBS و CBS:</strong> تمامی ردیف‌های ساختار شکست کار و هزینه به صورت یکپارچه با ماژول برنامه‌ریزی و دفتر فنی همگام‌سازی می‌شوند.
                  </li>
                  <li>
                    <strong>کنترل سقف ماده ۲۹:</strong> مجموع افزایش یا کاهش مقادیر از طریق الحاقیه‌ها و دستورکارها به صورت مستمر نسبت به سقف ۲۵٪ مبلغ اولیه پیمان پایش می‌شود.
                  </li>
                  <li>
                    <strong>استهلاک پیش‌پرداخت و سپرده حسن انجام کار:</strong> متناسب با پیشرفت کارکرد تاییدشده، کسورات قانونی و استهلاک پیش‌پرداخت در تراز مالی پیمان محاسبه می‌گردد.
                  </li>
                  <li>
                    <strong>کنترل اعتبار تضامین:</strong> وضعیت اعتبار ضمانت‌نامه‌های بانکی و بیمه‌نامه‌های CAR به صورت روزشمار رصد می‌شود.
                  </li>
                </ul>
              </div>

              <div className="p-4 bg-[#faf8f4] dark:bg-slate-800/70 border border-[#ece5d8] dark:border-slate-700 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[10px] text-stone-400 dark:text-slate-400 block font-bold">تعداد کل پیمان‌های پروژه</span>
                    <span className="text-lg font-black text-stone-800 dark:text-white">{projectContracts.length.toLocaleString('fa-IR')} قرارداد</span>
                  </div>
                  <button 
                    onClick={() => setActiveTab('registry')}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black transition-all cursor-pointer"
                  >
                    مشاهده دفتر قراردادها
                  </button>
                </div>
                {projectContracts.length > 0 && (
                  <button
                    onClick={handleExportRegistryExcel}
                    className="w-full py-2.5 bg-white dark:bg-slate-900 hover:bg-stone-100 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 border border-[#ece5d8] dark:border-slate-700 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    <FileSpreadsheet size={15} className="text-emerald-600" />
                    <span>خروجی اکسل جامع پیمان‌ها</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. REGISTRY VIEW */}
      {activeTab === 'registry' && !selectedContractId && (
        <div className="space-y-4 animate-fadeIn">
          {/* Filters & Actions Bar */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded-3xl border border-[#ece5d8] dark:border-slate-800 shadow-sm flex flex-col lg:flex-row gap-3 items-center justify-between">
            <div className="relative w-full lg:w-96">
              <Search className="absolute right-4 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
              <input
                type="text"
                placeholder="جستجو در عنوان، شماره قرارداد یا نام پیمانکار..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pr-11 pl-4 py-2.5 bg-[#faf8f4] dark:bg-slate-800 border border-[#ece5d8] dark:border-slate-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/30 transition-all"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-end">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3.5 py-2.5 bg-[#faf8f4] dark:bg-slate-800 border border-[#ece5d8] dark:border-slate-700 rounded-2xl text-xs font-bold text-stone-700 dark:text-slate-200 focus:outline-none"
              >
                <option value="ALL">همه وضعیت‌ها</option>
                <option value="REGISTERED">ثبت شده</option>
                <option value="DRAFT">پیش‌نویس</option>
                <option value="UNDER_REVIEW">در حال بررسی</option>
                <option value="ACTIVE">ابلاغ‌شده و فعال</option>
                <option value="SUSPENDED">تعلیق‌شده</option>
                <option value="COMPLETED">تحویل موقت / خاتمه‌یافته</option>
                <option value="CLOSED">تحویل قطعی / مختومه</option>
              </select>

              <button
                type="button"
                onClick={() => setTypeFilter((prev) => (prev === 'CBS_EPC' ? 'ALL' : 'CBS_EPC'))}
                className={`px-3.5 py-2.5 rounded-2xl text-xs font-black border transition-all cursor-pointer ${
                  typeFilter === 'CBS_EPC'
                    ? 'bg-amber-500 text-stone-950 border-amber-500 shadow-sm'
                    : 'bg-[#faf8f4] dark:bg-slate-800 text-stone-700 dark:text-slate-200 border-[#ece5d8] dark:border-slate-700 hover:border-amber-400'
                }`}
              >
                فقط قراردادهای CBS / EPC
              </button>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-3.5 py-2.5 bg-[#faf8f4] dark:bg-slate-800 border border-[#ece5d8] dark:border-slate-700 rounded-2xl text-xs font-bold text-stone-700 dark:text-slate-200 focus:outline-none"
              >
                <option value="ALL">همه الگوهای پیمان</option>
                <option value="CBS_EPC">فقط CBS و EPC (نشریه ۵۴۹۰)</option>
                <option value="CBS">CBS (ساختار شکست یکپارچه)</option>
                <option value="EPC">EPC (طراحی، خرید و ساخت)</option>
                <option value="UNIT_PRICE">فهرست‌بهایی / آحادبها</option>
                <option value="LUMP_SUM">مقطوع (Lump Sum)</option>
                <option value="COST_PLUS">مدیریت پیمان (Cost Plus)</option>
              </select>

              <button
                onClick={handleExportRegistryExcel}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs font-black shadow-sm flex items-center gap-2 cursor-pointer transition-all"
                title="دریافت فایل اکسل از لیست قراردادها"
              >
                <FileSpreadsheet size={15} />
                <span>خروجی اکسل</span>
              </button>
            </div>
          </div>

          {/* Contracts Table */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-[#ece5d8] dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-[#faf8f4] dark:bg-slate-800/90 border-b border-[#ece5d8] dark:border-slate-700">
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">شماره و عنوان قرارداد</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">ارکان پیمان</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">الگوی قرارداد</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">مبلغ اولیه / جاری</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">وضعیت زمانی و فیزیکی</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">وضعیت</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400 text-center">عملیات مدیریت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                  {filteredContracts.map(c => {
                    const { currentAmount, amountDifferenceSum } = calculateContractAmounts(c);
                    const timeMetrics = getContractTimeMetrics(c);
                    const ledger = getContractExecutionLedger(c);
                    const legal25 = getContractLegal25Metrics(c);
                    return (
                      <tr key={c.id} className="hover:bg-[#faf8f4]/60 dark:hover:bg-slate-800/50 transition-colors">
                        <td className="p-4">
                          <span className="font-mono font-black text-xs text-amber-600 dark:text-amber-400 block">{c.number}</span>
                          <span className="text-xs text-stone-800 dark:text-slate-100 font-black block mt-1 max-w-[260px] truncate" title={c.title}>
                            {c.title}
                          </span>
                          <span className="text-[10px] text-stone-400 dark:text-slate-400 font-bold block mt-0.5">
                            {c.cbsMapping?.length || 0} ردیف WBS/CBS · {c.warranties?.length || 0} سند تضمین
                          </span>
                        </td>
                        <td className="p-4">
                          <span className="text-[11px] text-stone-800 dark:text-slate-200 font-black block">پیمانکار: {c.contractor}</span>
                          <span className="text-[10px] text-stone-500 dark:text-slate-400 font-bold block mt-0.5">کارفرما: {c.employer}</span>
                          <span className="text-[10px] text-stone-400 dark:text-slate-500 font-bold block">مشاور: {c.consultant}</span>
                        </td>
                        <td className="p-4">
                          <span className="text-[11px] font-bold text-stone-700 dark:text-slate-300">
                            {getContractTypeLabel(c.type)}
                          </span>
                        </td>
                        <td className="p-4">
                          <div className="text-xs font-black text-amber-600 dark:text-amber-400 font-mono">
                            {currentAmount.toLocaleString('fa-IR')} <span className="text-[10px] font-sans">{c.currency}</span>
                          </div>
                          <div className="text-[10px] text-stone-400 dark:text-slate-400 font-bold mt-0.5">
                            اولیه: {c.initialAmount.toLocaleString('fa-IR')}
                          </div>
                          {amountDifferenceSum !== 0 && (
                            <span className={`text-[10px] font-bold block mt-0.5 ${legal25.isExceeded ? 'text-rose-600' : 'text-emerald-600'}`}>
                              تغییرات: {amountDifferenceSum > 0 ? '+' : ''}{legal25.positivePercent > 0 ? `${legal25.positivePercent}٪` : `-${legal25.negativePercent}٪`}
                            </span>
                          )}
                        </td>
                        <td className="p-4 min-w-[190px]">
                          <div className="space-y-2">
                            <div>
                              <div className="flex justify-between text-[10px] font-bold text-stone-500 dark:text-slate-400 mb-0.5">
                                <span>زمان سپری‌شده ({c.startDate} تا {c.currentEndDate})</span>
                                <span className="font-mono font-black">{timeMetrics.elapsedPercent}٪</span>
                              </div>
                              <div className="w-full h-1.5 bg-stone-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                <div className={`h-full ${timeMetrics.isOverdue ? 'bg-rose-500' : 'bg-blue-500'}`} style={{ width: `${timeMetrics.elapsedPercent}%` }} />
                              </div>
                            </div>
                            <div>
                              <div className="flex justify-between text-[10px] font-bold text-stone-500 dark:text-slate-400 mb-0.5">
                                <span>پیشرفت فیزیکی واقعی (SPI: {ledger.spi})</span>
                                <span className="font-mono font-black text-emerald-600 dark:text-emerald-400">{ledger.actualProgress}٪</span>
                              </div>
                              <div className="w-full h-1.5 bg-stone-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                <div className="h-full bg-emerald-500" style={{ width: `${ledger.actualProgress}%` }} />
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="p-4">
                          {getStatusBadge(c.status)}
                        </td>
                        <td className="p-4">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => { setSelectedContractId(c.id); setDetailSubTab('info'); }}
                              className="px-3 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-[11px] font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                              title="ورود به پرونده جامع مدیریت قرارداد"
                            >
                              <ExternalLink size={13} />
                              <span>پرونده پیمان</span>
                            </button>
                            <button
                              onClick={() => setEditingContract(c)}
                              className="p-2 bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 hover:text-amber-600 rounded-xl transition-all cursor-pointer"
                              title="ویرایش مشخصات و نقاط عطف قرارداد"
                            >
                              <Edit2 size={14} />
                            </button>
                            <button
                              onClick={() => handlePrintContractSummary(c)}
                              className="p-2 bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 hover:text-blue-600 rounded-xl transition-all cursor-pointer"
                              title="چاپ شناسنامه رسمی پیمان (A4)"
                            >
                              <Printer size={14} />
                            </button>
                            <button
                              onClick={() => handleDeleteContract(c.id, c.title)}
                              className="p-2 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 rounded-xl transition-all cursor-pointer"
                              title="حذف قرارداد"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredContracts.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-10 text-center text-xs text-stone-400 dark:text-slate-500 font-bold">
                        هیچ قراردادی با مشخصات جستجو شده یافت نشد.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. PROJECT LIST VIEW */}
      {activeTab === 'project-list' && !selectedContractId && (
        <div className="space-y-4 animate-fadeIn">
          {/* Summary Banner for Projects */}
          <div className="p-4 bg-white dark:bg-slate-900 border border-[#ece5d8] dark:border-slate-800 rounded-3xl flex items-center gap-3 text-stone-800 dark:text-slate-200 text-xs font-bold leading-relaxed shadow-sm">
            <span className="p-2.5 bg-amber-500/10 rounded-2xl text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <FolderKanban size={18} />
            </span>
            <div>
              <span className="font-black text-stone-900 dark:text-white block">پرتفوی پروژه‌ها و وضعیت پیمان‌های سازمانی</span>
              پروژه مورد نظر خود را جهت مشاهده داشبورد مالی، دفتر ثبت قراردادها، ساختار شکست WBS/CBS و تضامین انتخاب نمایید.
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-[#ece5d8] dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-[#faf8f4] dark:bg-slate-800/90 border-b border-[#ece5d8] dark:border-slate-700">
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">کد و عنوان پروژه</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">کارفرما / مشاور</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">الگوی پیمان</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">برآورد اولیه پروژه</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400 text-center">تعداد پیمان‌ها</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">بازه زمانی</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400">وضعیت</th>
                    <th className="p-4 text-xs font-black text-stone-500 dark:text-slate-400 text-center">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                  {accessibleProjects.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-stone-400 dark:text-slate-500 font-bold">
                        شما به هیچ پروژه‌ای دسترسی ندارید.
                      </td>
                    </tr>
                  ) : (
                    accessibleProjects.map(p => {
                      const projContractsCount = contracts.filter(c => String(c.projectId).trim() === String(p.id).trim()).length;
                      const isSelected = String(p.id).trim() === String(selectedProjectId).trim();
                      return (
                        <tr key={p.id} className={`hover:bg-[#faf8f4]/60 dark:hover:bg-slate-800/50 transition-colors ${isSelected ? 'bg-amber-50/30 dark:bg-amber-950/10' : ''}`}>
                          <td className="p-4">
                            <span className="font-mono font-black text-xs text-amber-600 dark:text-amber-400 block">{p.contractNumber || `PRJ-${p.id}`}</span>
                            <span className="text-xs text-stone-800 dark:text-slate-100 font-black block mt-1 max-w-[300px] truncate" title={p.title}>
                              {p.title}
                            </span>
                          </td>
                          <td className="p-4">
                            <span className="text-[11px] text-stone-800 dark:text-slate-200 font-bold block">کارفرما: {p.employerName}</span>
                            <span className="text-[10px] text-stone-400 dark:text-slate-400 font-bold block mt-0.5">مشاور: {p.consultantName}</span>
                          </td>
                          <td className="p-4">
                            <span className="text-xs font-bold text-stone-700 dark:text-slate-300">
                              {p.contractType}
                            </span>
                          </td>
                          <td className="p-4 text-xs font-mono font-black text-stone-800 dark:text-slate-200">
                            {(p.initialBudget || 0).toLocaleString('fa-IR')} {p.currency || 'ریال'}
                          </td>
                          <td className="p-4 text-center">
                            <span className="text-xs font-black text-amber-600 dark:text-amber-400">
                              {projContractsCount.toLocaleString('fa-IR')} قرارداد
                            </span>
                          </td>
                          <td className="p-4">
                            <span className="text-[11px] text-stone-700 dark:text-slate-300 font-bold block">شروع: {p.startDate}</span>
                            <span className="text-[10px] text-stone-400 dark:text-slate-400 font-bold block mt-0.5">پایان: {p.endDate}</span>
                          </td>
                          <td className="p-4">
                            <span className={`text-[11px] font-black ${
                              p.status === 'ACTIVE' 
                                ? 'text-emerald-600 dark:text-emerald-400' 
                                : 'text-stone-500 dark:text-slate-400'
                            }`}>
                              {p.status === 'ACTIVE' ? 'فعال' : 'ثبت اولیه'}
                            </span>
                          </td>
                          <td className="p-4 text-center">
                            <button
                              onClick={() => { setSelectedProjectId(p.id); setActiveTab('registry'); }}
                              className="flex items-center gap-1.5 mx-auto px-4 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-[11px] font-black shadow-sm transition-all active:scale-95 cursor-pointer"
                            >
                              <Eye size={13} />
                              <span>مدیریت پیمان‌های پروژه</span>
                            </button>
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

      {/* 3. DETAILED VIEW / WORKSPACE FOR SELECTED CONTRACT */}
      {selectedContractId && selectedContract && (() => {
        const selFin = calculateContractAmounts(selectedContract);
        const selTime = getContractTimeMetrics(selectedContract);
        const selLegal = getContractLegal25Metrics(selectedContract);
        const selLedger = getContractExecutionLedger(selectedContract);
        const totalWbsWeight = Number((selectedContract.cbsMapping || []).reduce((s, m) => s + (Number(m.weightPercent) || 0), 0).toFixed(2));
        const totalCbsAllocated = (selectedContract.cbsMapping || []).reduce((s, m) => s + (Number(m.allocatedAmount) || 0), 0);
        const budgetCoveragePct = selFin.currentAmount > 0 ? Math.min(100, Math.round((totalCbsAllocated / selFin.currentAmount) * 100)) : 0;

        const lifecycleSteps: { id: CbsContract['status']; label: string; desc: string }[] = [
          { id: 'DRAFT', label: '۱. پیش‌نویس و برآورد', desc: 'تنظیم اسناد پیمان' },
          { id: 'UNDER_REVIEW', label: '۲. بررسی مشاور و کارفرما', desc: 'کنترل فنی و حقوقی' },
          { id: 'ACTIVE', label: '۳. ابلاغ و در حال اجرا', desc: 'عملیات اجرایی کارگاه' },
          { id: 'COMPLETED', label: '۴. تحویل موقت و دوره تضمین', desc: 'رفع نواقص و بهره‌برداری' },
          { id: 'CLOSED', label: '۵. تحویل قطعی و تسویه نهایی', desc: 'آزادسازی تضامین و اختتام' },
        ];
        const currentStepIdx = lifecycleSteps.findIndex(s => s.id === selectedContract.status);

        return (
          <div className="space-y-5 animate-fadeIn">
            {/* EXECUTIVE STICKY COMMAND RIBBON & INTERACTIVE LIFECYCLE STEPPER */}
            <div className="bg-white dark:bg-stone-900 rounded-3xl border border-[#ece5d8] dark:border-stone-800 shadow-sm p-5 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#ece5d8] dark:border-stone-800">
                <div className="flex items-start gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0 font-black text-sm">
                    <FileCheck size={22} />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-mono font-black bg-stone-100 dark:bg-stone-800 text-amber-700 dark:text-amber-400 px-2.5 py-0.5 rounded-lg border border-stone-200 dark:border-stone-700">
                        {selectedContract.number}
                      </span>
                      {getStatusBadge(selectedContract.status)}
                      <span className="text-[10px] font-black bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 px-2.5 py-0.5 rounded-lg border border-blue-200 dark:border-blue-900/50">
                        {getContractTypeLabel(selectedContract.type)}
                      </span>
                    </div>
                    <h2 className="text-base md:text-lg font-black text-stone-900 dark:text-stone-100 mt-1.5">
                      {selectedContract.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold text-stone-500 dark:text-stone-400 mt-1">
                      <span>پیمانکار: <strong className="text-stone-800 dark:text-stone-200">{selectedContract.contractor}</strong></span>
                      <span>•</span>
                      <span>مشاور: <strong className="text-stone-800 dark:text-stone-200">{selectedContract.consultant || '—'}</strong></span>
                      <span>•</span>
                      <span>مبلغ جاری پیمان: <strong className="text-amber-600 dark:text-amber-400 font-mono">{selFin.currentAmount.toLocaleString('fa-IR')} {selectedContract.currency}</strong></span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingContract({ ...selectedContract })}
                    className="px-3.5 py-2 bg-stone-100 dark:bg-stone-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-stone-700 dark:text-stone-200 hover:text-amber-700 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Edit2 size={14} />
                    <span>ویرایش مشخصات و نقاط عطف</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrintContractSummary(selectedContract)}
                    className="px-3.5 py-2 bg-stone-900 dark:bg-amber-600 hover:bg-amber-600 dark:hover:bg-amber-500 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                  >
                    <Printer size={14} />
                    <span>چاپ شناسنامه رسمی پیمان (A4)</span>
                  </button>
                </div>
              </div>

              {/* Interactive Lifecycle Stepper */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
                {lifecycleSteps.map((step, idx) => {
                  const isPassed = idx < currentStepIdx;
                  const isCurrent = idx === currentStepIdx;
                  return (
                    <div
                      key={step.id}
                      onClick={() => {
                        if (idx !== currentStepIdx) {
                          handleWorkflowTransition(step.id, `تغییر گام چرخه حیات پیمان به: ${step.label}`);
                        }
                      }}
                      className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center gap-2.5 ${
                        isCurrent
                          ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-400 dark:border-amber-600 shadow-sm'
                          : isPassed
                          ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-200 dark:border-emerald-900/40'
                          : 'bg-[#faf8f4] dark:bg-stone-800/40 border-[#ece5d8] dark:border-stone-800 opacity-75 hover:opacity-100'
                      }`}
                      title="برای تغییر وضعیت پیمان به این گام کلیک کنید"
                    >
                      <div className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-black shrink-0 ${
                        isCurrent
                          ? 'bg-amber-600 text-white'
                          : isPassed
                          ? 'bg-emerald-600 text-white'
                          : 'bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-400'
                      }`}>
                        {isPassed ? <Check size={14} /> : idx + 1}
                      </div>
                      <div className="min-w-0">
                        <div className={`text-[11px] font-black truncate ${
                          isCurrent ? 'text-amber-900 dark:text-amber-300' : isPassed ? 'text-emerald-800 dark:text-emerald-400' : 'text-stone-700 dark:text-stone-300'
                        }`}>
                          {step.label}
                        </div>
                        <div className="text-[9px] font-bold text-stone-400 truncate">{step.desc}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
              {/* Selected Contract Left Panel (Financial, Time & Legal Radar Summary) */}
              <div className="bg-white dark:bg-stone-900 rounded-3xl border border-[#ece5d8] dark:border-stone-800 shadow-sm overflow-hidden p-5 space-y-5">
                <div className="space-y-3">
                  <h4 className="text-xs font-black text-stone-800 dark:text-stone-100 flex items-center gap-1.5 border-b border-[#ece5d8] dark:border-stone-800 pb-2.5">
                    <DollarSign size={15} className="text-amber-600" />
                    خلاصه وضعیت مالی و کارکرد پیمان
                  </h4>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-stone-500 dark:text-stone-400 font-bold">مبلغ اولیه پیمان:</span>
                    <span className="text-stone-800 dark:text-stone-200 font-mono font-black">{selectedContract.initialAmount.toLocaleString('fa-IR')}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-stone-500 dark:text-stone-400 font-bold">بودجه مبنا (CBS):</span>
                    <span className="text-stone-700 dark:text-stone-300 font-mono font-black">{(selectedContract.baseBudgetAmount || 0).toLocaleString('fa-IR')}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-stone-500 dark:text-stone-400 font-bold">تغییرات الحاقیه‌ها:</span>
                    <span className={`font-mono font-black ${selFin.amountDifferenceSum >= 0 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600'}`}>
                      {selFin.amountDifferenceSum >= 0 ? '+' : ''}{selFin.amountDifferenceSum.toLocaleString('fa-IR')}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-xs border-t border-[#ece5d8] dark:border-stone-800 pt-2.5">
                    <span className="text-stone-700 dark:text-stone-200 font-black">مبلغ کل جاری:</span>
                    <span className="text-amber-600 dark:text-amber-400 font-mono font-black text-sm">
                      {selFin.currentAmount.toLocaleString('fa-IR')} {selectedContract.currency}
                    </span>
                  </div>
                </div>

                {/* Time & Physical Progress Gauges */}
                <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-800 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-black text-stone-700 dark:text-stone-200">کنترل زمان و پیشرفت (EVM)</span>
                    <span className={`px-2 py-0.5 rounded-md font-mono font-black text-[10px] ${
                      selLedger.spi >= 0.95 ? 'bg-emerald-100 text-emerald-800' : selLedger.spi >= 0.8 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                    }`}>
                      SPI: {selLedger.spi}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] font-bold">
                      <span className="text-stone-500">پیشرفت زمانی ({selTime.elapsedDays} از {selTime.totalDuration} روز)</span>
                      <span className="font-mono font-black text-stone-700 dark:text-stone-300">{selTime.timeElapsedPct}٪</span>
                    </div>
                    <div className="w-full h-2 bg-stone-200 dark:bg-stone-700 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${selTime.isOverdue ? 'bg-rose-500' : 'bg-blue-500'}`} style={{ width: `${Math.min(100, selTime.timeElapsedPct)}%` }} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] font-bold">
                      <span className="text-stone-500">پیشرفت فیزیکی محقق شده (EV)</span>
                      <span className="font-mono font-black text-emerald-600 dark:text-emerald-400">{selLedger.physicalProgressPct}٪</span>
                    </div>
                    <div className="w-full h-2 bg-stone-200 dark:bg-stone-700 rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(100, selLedger.physicalProgressPct)}%` }} />
                    </div>
                  </div>
                  <div className="pt-1 flex justify-between items-center text-[10px] font-bold text-stone-500">
                    <span>زمان باقیمانده پیمان:</span>
                    <span className={`font-black ${selTime.isOverdue ? 'text-rose-600' : 'text-stone-800 dark:text-stone-200'}`}>
                      {selTime.isOverdue ? `${Math.abs(selTime.remainingDays).toLocaleString('fa-IR')} روز تاخیر از برنامه` : `${selTime.remainingDays.toLocaleString('fa-IR')} روز تقویمی`}
                    </span>
                  </div>
                </div>

                {/* 25% Legal Ceiling Mini-Monitor */}
                <div className={`p-4 rounded-2xl border space-y-2 ${
                  selLegal.isOver25 ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/50' :
                  selLegal.isNear25 ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50' :
                  'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-200 dark:border-emerald-900/40'
                }`}>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black text-stone-800 dark:text-stone-100 flex items-center gap-1">
                      <Scale size={13} className="text-amber-600" />
                      سقف قانونی ماده ۲۹ (۲۵٪)
                    </span>
                    <span className={`font-mono text-xs font-black ${
                      selLegal.isOver25 ? 'text-rose-600' : selLegal.isNear25 ? 'text-amber-600' : 'text-emerald-600'
                    }`}>
                      {selLegal.variationPct > 0 ? '+' : ''}{selLegal.variationPct}٪
                    </span>
                  </div>
                  <p className="text-[10px] font-bold text-stone-500 dark:text-stone-400 leading-relaxed">
                    سقف مجاز باقیمانده تا ۲۵٪: <strong className="font-mono text-stone-800 dark:text-stone-200">{selLegal.remaining25Capacity.toLocaleString('fa-IR')}</strong> {selectedContract.currency}
                  </p>
                </div>

                {/* Workflow Action Center */}
                <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-800 space-y-3">
                  <h4 className="text-xs font-black text-stone-800 dark:text-stone-100 flex items-center gap-1.5">
                    <Clock size={14} className="text-amber-500" />
                    کنترل گام و تاییدات قرارداد
                  </h4>
                  <p className="text-[10px] text-stone-500 dark:text-stone-400 font-bold leading-relaxed">
                    این بخش به صورت‌جلسات، WBS و درخت برآوردی برای مدیریت پیشرفت فیزیکی هوشمند متصل است.
                  </p>
                  
                  {selectedContract.status === 'DRAFT' && (
                    <button
                      onClick={() => handleWorkflowTransition('UNDER_REVIEW', 'ارسال برای بررسی کارشناسان کارفرما')}
                      className="w-full py-2.5 bg-amber-600 hover:bg-stone-900 text-white rounded-xl text-xs font-black shadow-md transition-all cursor-pointer"
                    >
                      ارسال برای بررسی و تایید مشاور
                    </button>
                  )}

                  {selectedContract.status === 'UNDER_REVIEW' && (
                    <div className="space-y-2">
                      <button
                        onClick={() => handleWorkflowTransition('ACTIVE', 'ابلاغ نهایی پیمان')}
                        className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-md transition-all cursor-pointer"
                      >
                        ابلاغ و فعال‌سازی قرارداد
                      </button>
                      <button
                        onClick={() => handleWorkflowTransition('DRAFT', 'بازگرداندن به پیش‌نویس جهت اصلاح')}
                        className="w-full py-2 bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 text-stone-700 dark:text-stone-200 rounded-xl text-[10px] font-black transition-all cursor-pointer"
                      >
                        برگشت برای ویرایش
                      </button>
                    </div>
                  )}

                  {selectedContract.status === 'ACTIVE' && (
                    <button
                      onClick={() => handleWorkflowTransition('COMPLETED', 'پایان موضوع قرارداد و تحویل موقت')}
                      className="w-full py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black transition-all cursor-pointer"
                    >
                      اعلام خاتمه کار و تحویل موقت
                    </button>
                  )}

                  {selectedContract.status === 'COMPLETED' && (
                    <button
                      onClick={() => handleWorkflowTransition('CLOSED', 'تحویل قطعی و مختومه نمودن رسمی پرونده')}
                      className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black transition-all cursor-pointer"
                    >
                      تحویل قطعی و مختومه کردن قرارداد
                    </button>
                  )}
                </div>
              </div>

              {/* Detailed workspace central panel */}
              <div className="lg:col-span-3 bg-white dark:bg-stone-900 rounded-3xl border border-[#ece5d8] dark:border-stone-800 shadow-sm overflow-hidden p-6 space-y-6">
                {/* Detail Navigation Tabs */}
                <div className="flex border-b border-[#e5ded0]/60 dark:border-stone-800 overflow-x-auto pb-px gap-1">
                  {[
                    { id: 'info', label: 'مشخصات، نقاط عطف و تراز مالی', icon: <FileText size={14} /> },
                    { id: 'wbs', label: `ساختار شکست کار (WBS) (${selectedContract.cbsMapping?.length || 0})`, icon: <FolderKanban size={14} /> },
                    { id: 'cbs', label: 'تخصیص ساختار شکست هزینه (CBS)', icon: <Layers size={14} /> },
                    { id: 'revisions', label: `الحاقیه‌ها و سقف ۲۵٪ (${selectedContract.revisions?.length || 0})`, icon: <History size={14} /> },
                    { id: 'warranties', label: `تضامین و بیمه‌نامه‌ها (${selectedContract.warranties?.length || 0})`, icon: <Landmark size={14} /> },
                    { id: 'docs', label: `پرونده فنی و اسناد (${selectedContract.attachments?.length || 0})`, icon: <Paperclip size={14} /> },
                    { id: 'notes', label: 'یادداشت‌های مدیریتی', icon: <MessageSquare size={14} /> },
                    { id: 'audit', label: 'لاگ بازرسی (Audit)', icon: <Clock size={14} /> },
                  ].map(subTab => (
                    <button
                      key={subTab.id}
                      onClick={() => setDetailSubTab(subTab.id as any)}
                      className={`px-3.5 py-2.5 text-xs font-bold rounded-xl transition-all duration-200 flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                        detailSubTab === subTab.id
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 font-black border border-amber-200/60 dark:border-amber-800/50'
                          : 'text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 hover:bg-[#faf8f4] dark:hover:bg-stone-800'
                      }`}
                    >
                      {subTab.icon}
                      <span>{subTab.label}</span>
                    </button>
                  ))}
                </div>

                {/* TAB CONTENT */}

                {/* 3.1. GENERAL SPECIFICATIONS, MILESTONES TIMELINE & FINANCIAL LEDGER */}
                {detailSubTab === 'info' && (
                  <div className="space-y-6 animate-fadeIn">
                    {/* Contract Legal Milestones Timeline */}
                    <div className="p-5 bg-[#faf8f4] dark:bg-stone-800/40 rounded-3xl border border-[#ece5d8] dark:border-stone-800 space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-black text-stone-800 dark:text-stone-100 flex items-center gap-2">
                          <Calendar size={16} className="text-amber-600" />
                          <span>تایم‌لاین نقاط عطف حقوقی و زمانی پیمان (Contract Milestones)</span>
                        </h3>
                        <button
                          type="button"
                          onClick={() => setEditingContract({ ...selectedContract })}
                          className="text-[11px] font-black text-amber-600 hover:text-amber-700 flex items-center gap-1 cursor-pointer"
                        >
                          <Edit2 size={12} />
                          <span>بروزرسانی تاریخ‌های کلیدی</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                        {[
                          { label: '۱. ابلاغ قرارداد', date: selectedContract.issueDate || '—', active: !!selectedContract.issueDate },
                          { label: '۲. تحویل کارگاه', date: selectedContract.siteDeliveryDate || selectedContract.startDate || '—', active: !!(selectedContract.siteDeliveryDate || selectedContract.startDate) },
                          { label: '۳. شروع به کار', date: selectedContract.startDate || '—', active: !!selectedContract.startDate },
                          { label: '۴. پایان اولیه', date: selectedContract.initialEndDate || '—', active: !!selectedContract.initialEndDate },
                          { label: '۵. پایان با تمدید', date: selectedContract.currentEndDate || '—', active: !!selectedContract.currentEndDate, highlight: true },
                          { label: '۶. تحویل موقت', date: selectedContract.tempDeliveryDate || 'ثبت نشده', active: !!selectedContract.tempDeliveryDate },
                          { label: '۷. تحویل قطعی', date: selectedContract.finalDeliveryDate || 'ثبت نشده', active: !!selectedContract.finalDeliveryDate },
                        ].map((ms, idx) => (
                          <div
                            key={idx}
                            className={`p-3 rounded-2xl border text-center space-y-1 ${
                              ms.highlight
                                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700'
                                : ms.active
                                ? 'bg-white dark:bg-stone-900 border-[#ece5d8] dark:border-stone-700'
                                : 'bg-stone-100/60 dark:bg-stone-800/30 border-dashed border-stone-300 dark:border-stone-700 opacity-70'
                            }`}
                          >
                            <span className="text-[10px] font-bold text-stone-500 dark:text-stone-400 block">{ms.label}</span>
                            <span className={`text-xs font-mono font-black block ${ms.highlight ? 'text-amber-700 dark:text-amber-400' : 'text-stone-800 dark:text-stone-200'}`}>
                              {ms.date}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Live Financial & Work Execution Ledger (تراز مالی زنده و کسورات قانونی کارکرد) */}
                    <div className="p-5 bg-white dark:bg-stone-900 rounded-3xl border border-[#ece5d8] dark:border-stone-800 shadow-sm space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#ece5d8] dark:border-stone-800 pb-3">
                        <h3 className="text-xs font-black text-stone-800 dark:text-stone-100 flex items-center gap-2">
                          <TrendingUp size={16} className="text-emerald-600" />
                          <span>تراز مالی زنده، کارکرد تجمعی (EV) و کسورات قانونی پیمان</span>
                        </h3>
                        <span className="text-[10px] font-bold text-stone-400">
                          محاسبه خودکار بر اساس پیشرفت فیزیکی تاییدشده فعالیت‌ها ({selLedger.physicalProgressPct}٪)
                        </span>
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
                        <div className="p-3.5 bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 rounded-2xl">
                          <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 block">کارکرد ناخالص تجمعی (EV)</span>
                          <span className="text-sm font-mono font-black text-emerald-900 dark:text-emerald-300 block mt-1">
                            {selLedger.earnedValueAmount.toLocaleString('fa-IR')} <small className="text-[10px]">{selectedContract.currency}</small>
                          </span>
                        </div>
                        <div className="p-3.5 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/40 rounded-2xl">
                          <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 block">کسورات قانونی کارکرد (حسن‌کار/بیمه/استهلاک)</span>
                          <span className="text-sm font-mono font-black text-amber-900 dark:text-amber-300 block mt-1">
                            {(selLedger.performanceRetentionDeducted + selLedger.insuranceDeducted + selLedger.advanceAmortized).toLocaleString('fa-IR')} <small className="text-[10px]">{selectedContract.currency}</small>
                          </span>
                        </div>
                        <div className="p-3.5 bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900/40 rounded-2xl">
                          <span className="text-[10px] font-bold text-blue-700 dark:text-blue-400 block">خالص قابل پرداخت کارکرد (با احتساب مالیات)</span>
                          <span className="text-sm font-mono font-black text-blue-900 dark:text-blue-300 block mt-1">
                            {selLedger.netPayableFromEarned.toLocaleString('fa-IR')} <small className="text-[10px]">{selectedContract.currency}</small>
                          </span>
                        </div>
                        <div className="p-3.5 bg-[#faf8f4] dark:bg-stone-800 border border-[#ece5d8] dark:border-stone-700 rounded-2xl">
                          <span className="text-[10px] font-bold text-stone-500 dark:text-stone-400 block">سقف تعهد باقیمانده پیمان</span>
                          <span className="text-sm font-mono font-black text-stone-800 dark:text-stone-100 block mt-1">
                            {selLedger.remainingContractCeiling.toLocaleString('fa-IR')} <small className="text-[10px]">{selectedContract.currency}</small>
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-1 text-[11px] font-bold text-stone-600 dark:text-stone-400">
                        <div className="flex justify-between p-2.5 bg-[#faf8f4] dark:bg-stone-800/50 rounded-xl">
                          <span>سپرده حسن انجام کار ({selectedContract.goodPerformanceRetentionPercent}٪):</span>
                          <span className="font-mono font-black text-stone-800 dark:text-stone-200">{selLedger.performanceRetentionDeducted.toLocaleString('fa-IR')}</span>
                        </div>
                        <div className="flex justify-between p-2.5 bg-[#faf8f4] dark:bg-stone-800/50 rounded-xl">
                          <span>کسر بیمه پیمان ({selectedContract.insurancePercent}٪):</span>
                          <span className="font-mono font-black text-stone-800 dark:text-stone-200">{selLedger.insuranceDeducted.toLocaleString('fa-IR')}</span>
                        </div>
                        <div className="flex justify-between p-2.5 bg-[#faf8f4] dark:bg-stone-800/50 rounded-xl">
                          <span>استهلاک پیش‌پرداخت ({selectedContract.advanceRetentionPercent}٪):</span>
                          <span className="font-mono font-black text-stone-800 dark:text-stone-200">{selLedger.advanceAmortized.toLocaleString('fa-IR')}</span>
                        </div>
                        <div className="flex justify-between p-2.5 bg-[#faf8f4] dark:bg-stone-800/50 rounded-xl">
                          <span>مالیات و عوارض ({selectedContract.isTaxExempt ? 'معاف' : `${selectedContract.taxPercent}٪`}):</span>
                          <span className="font-mono font-black text-emerald-700 dark:text-emerald-400">+{selLedger.taxAdded.toLocaleString('fa-IR')}</span>
                        </div>
                      </div>
                    </div>

                    {/* Contract General Specs Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-800">
                        <span className="text-[10px] text-stone-400 font-bold block">شماره شناسایی قرارداد</span>
                        <span className="text-xs font-mono font-black text-stone-800 dark:text-stone-100 block mt-1">{selectedContract.number}</span>
                      </div>
                      <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-800">
                        <span className="text-[10px] text-stone-400 font-bold block">نوع الگوی پیمان</span>
                        <span className="text-xs font-black text-stone-800 dark:text-stone-100 block mt-1">
                          {getContractTypeLabel(selectedContract.type)}
                        </span>
                      </div>
                      <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-800">
                        <span className="text-[10px] text-stone-400 font-bold block">دوره تضمین (تحویل موقت تا قطعی)</span>
                        <span className="text-xs font-black text-stone-800 dark:text-stone-100 block mt-1">{selectedContract.guaranteePeriodMonths || 12} ماه شمسی</span>
                      </div>

                      <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-800">
                        <span className="text-[10px] text-stone-400 font-bold block">کارفرمای پیمان (Employer)</span>
                        <span className="text-xs font-black text-stone-800 dark:text-stone-100 block mt-1">{selectedContract.employer}</span>
                      </div>
                      <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-800">
                        <span className="text-[10px] text-stone-400 font-bold block">پیمانکار اجرایی (Contractor)</span>
                        <span className="text-xs font-black text-stone-800 dark:text-stone-100 block mt-1">{selectedContract.contractor}</span>
                      </div>
                      <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-800">
                        <span className="text-[10px] text-stone-400 font-bold block">مشاور نظارت (Consultant)</span>
                        <span className="text-xs font-black text-stone-800 dark:text-stone-100 block mt-1">{selectedContract.consultant}</span>
                      </div>

                      <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-800">
                        <span className="text-[10px] text-stone-400 font-bold block">مدت اولیه زمان قرارداد</span>
                        <span className="text-xs font-mono font-black text-stone-800 dark:text-stone-100 block mt-1">{selectedContract.duration} روز تقویمی (جاری: {selFin.currentDuration} روز)</span>
                      </div>
                      <div className="p-4 bg-amber-50/40 dark:bg-amber-950/20 rounded-2xl border border-amber-200/60 dark:border-amber-900/40">
                        <span className="text-[10px] text-amber-700 dark:text-amber-400 font-bold block">مبلغ اولیه کل پیمان</span>
                        <span className="text-xs font-mono font-black text-stone-800 dark:text-stone-100 block mt-1">{selectedContract.initialAmount.toLocaleString('fa-IR')} {selectedContract.currency}</span>
                      </div>
                      <div className="p-4 bg-emerald-50/40 dark:bg-emerald-950/20 rounded-2xl border border-emerald-200/60 dark:border-emerald-900/40">
                        <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold block">بودجه مبنای قرارداد</span>
                        <span className="text-xs font-mono font-black text-stone-800 dark:text-stone-100 block mt-1">{(selectedContract.baseBudgetAmount || 0).toLocaleString('fa-IR')} {selectedContract.currency}</span>
                      </div>
                    </div>

                    {/* Additional Text Blocks */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-4 border border-[#ece5d8] dark:border-stone-800 rounded-2xl space-y-1">
                        <span className="text-[10px] text-stone-400 font-bold block">نحوه پرداخت و دوره‌های تسویه کارکرد</span>
                        <p className="text-xs font-bold text-stone-700 dark:text-stone-300 leading-relaxed">{selectedContract.paymentTerms || 'ماهانه بر اساس گواهی پیشرفت فیزیکی CBS'}</p>
                      </div>
                      <div className="p-4 border border-[#ece5d8] dark:border-stone-800 rounded-2xl space-y-1">
                        <span className="text-[10px] text-stone-400 font-bold block">شروط و موارد ویژه تعهدی پیمان</span>
                        <p className="text-xs font-bold text-stone-700 dark:text-stone-300 leading-relaxed">{selectedContract.specialConditions || 'فاقد شرط ویژه'}</p>
                      </div>
                    </div>

                    {/* Contract Specific Wizard Metadata (Coefficients, Management Fee, Calendar Settings) */}
                    {((selectedContract.contractCoefficients && selectedContract.contractCoefficients.length > 0) ||
                      selectedContract.managementFeePercent !== undefined ||
                      selectedContract.calendarConfig) && (
                      <div className="p-5 bg-[#faf8f4] dark:bg-stone-800/40 rounded-3xl border border-[#ece5d8] dark:border-stone-800 space-y-4">
                        <h4 className="text-xs font-black text-stone-800 dark:text-stone-100 flex items-center gap-2">
                          <Layers size={15} className="text-amber-600" />
                          <span>پارامترهای تخصصی برآورد و تقویم کارگاهی پیمان</span>
                        </h4>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {selectedContract.contractCoefficients && selectedContract.contractCoefficients.length > 0 && (
                            <div className="p-4 bg-white dark:bg-stone-900 rounded-2xl border border-[#ece5d8] dark:border-stone-800 space-y-2.5">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-black text-stone-700 dark:text-stone-200">ضرایب پیمان فهرست‌بهایی</span>
                                <span className="text-[11px] font-mono font-black text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-0.5 rounded-lg">
                                  ضریب ترکیبی: {selectedContract.contractCoefficients.reduce((acc, c) => acc * (Number(c.factor) || 1), 1).toFixed(4)}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {selectedContract.contractCoefficients.map((coef) => (
                                  <span key={coef.id} className="px-2.5 py-1 bg-[#faf8f4] dark:bg-stone-800 border border-[#ece5d8] dark:border-stone-700 rounded-xl text-[11px] font-bold text-stone-700 dark:text-stone-300">
                                    {coef.title}: <strong className="font-mono text-amber-700 dark:text-amber-400">{coef.factor}</strong>
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {selectedContract.managementFeePercent !== undefined && (
                            <div className="p-4 bg-white dark:bg-stone-900 rounded-2xl border border-[#ece5d8] dark:border-stone-800 flex items-center justify-between">
                              <div>
                                <span className="text-[11px] font-black text-stone-700 dark:text-stone-200 block">حق‌الزحمه مدیریت پیمان (Cost-Plus / MC)</span>
                                <span className="text-[10px] font-bold text-stone-400">درصد مصوب علاوه بر هزینه‌های اجرایی</span>
                              </div>
                              <span className="text-base font-mono font-black text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-3 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800/40">
                                {selectedContract.managementFeePercent}٪
                              </span>
                            </div>
                          )}

                          {selectedContract.calendarConfig && (
                            <div className="p-4 bg-white dark:bg-stone-900 rounded-2xl border border-[#ece5d8] dark:border-stone-800 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-black text-stone-700 dark:text-stone-200">تقویم کاری برنامه زمان‌بندی مبنا</span>
                                <span className="text-[11px] font-mono font-black text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 rounded-lg">
                                  روزانه {selectedContract.calendarConfig.dailyWorkHours} ساعت کاری
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {selectedContract.calendarConfig.workingDays.map((day, idx) => (
                                  <span key={idx} className="px-2 py-0.5 bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 rounded-lg text-[10px] font-bold">
                                    {day}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 3.1.5. WBS & BASELINE SCHEDULE (WITH TREE INDENTATION, 100% WEIGHT HEALTH BAR & INLINE EDIT) */}
                {detailSubTab === 'wbs' && (
                  <div className="space-y-5 animate-fadeIn">
                    {/* WBS Banner & Actions */}
                    <div className="p-5 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent border border-amber-200 dark:border-amber-800/40 rounded-3xl space-y-4">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="flex items-start gap-3">
                          <div className="p-3 bg-amber-500 text-white rounded-2xl shadow-md flex-shrink-0">
                            <FolderKanban size={22} />
                          </div>
                          <div>
                            <h4 className="text-sm font-black text-stone-800 dark:text-stone-100">
                              ساختار شکست کار درختی (WBS) و برنامه زمان‌بندی خط مبنا (Baseline)
                            </h4>
                            <p className="text-xs text-stone-600 dark:text-stone-400 font-medium mt-0.5 leading-relaxed">
                              ردیف‌های WBS به صورت ۱به۱ با کدهای CBS مالی و ماژول برنامه‌ریزی و کنترل پروژه (گانت، EVM و منحنی S) همگام هستند. می‌توانید مستقیماً ردیف اضافه یا ویرایش کنید یا اوزان را بر اساس مبالغ به ۱۰۰٪ نرمال‌سازی نمایید.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleAddDirectWbsRow(selectedContract.id)}
                            className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs font-black shadow-sm flex items-center gap-1.5 cursor-pointer transition-all"
                          >
                            <Plus size={15} />
                            <span>افزودن ردیف جدید</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleNormalizeContractWeights(selectedContract.id)}
                            className="px-3.5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-black shadow-sm flex items-center gap-1.5 cursor-pointer transition-all"
                            title="تنظیم خودکار مجموع اوزان فیزیکی دقیقاً روی ۱۰۰٪ بر مبنای مبالغ ردیف‌ها"
                          >
                            <Scale size={15} />
                            <span>نرمال‌سازی خودکار اوزان به ۱۰۰٪</span>
                          </button>

                          <button
                            onClick={handleDownloadWbsExcelTemplate}
                            className="px-3.5 py-2.5 bg-white dark:bg-stone-800 border border-stone-300 dark:border-stone-700 hover:bg-stone-50 text-stone-700 dark:text-stone-200 rounded-2xl text-xs font-black shadow-sm flex items-center gap-1.5 cursor-pointer transition-all"
                          >
                            <Download size={15} className="text-amber-600" />
                            <span>قالب اکسل WBS</span>
                          </button>

                          <label className="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-2xl text-xs font-black shadow-md flex items-center gap-1.5 cursor-pointer transition-all">
                            <Upload size={15} />
                            <span>بارگذاری اکسل WBS</span>
                            <input
                              type="file"
                              ref={wbsFileInputRef}
                              onChange={(e) => handleImportWbsExcel(e, selectedContract.id)}
                              accept=".xlsx, .xls"
                              className="hidden"
                            />
                          </label>

                          {selectedContract.cbsMapping && selectedContract.cbsMapping.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDialog({
                                  isOpen: true,
                                  title: 'تأیید حذف و پاکسازی اطلاعات جدول WBS',
                                  message: `آیا از حذف کامل اطلاعات جدول ساختار شکست WBS و زمان‌بندی اولیه قرارداد "${selectedContract.title}" اطمینان دارید؟ تمامی ردیف‌ها از جدول قرارداد و تمامی بخش‌های کنترل و برنامه‌ریزی (WBS، نمودار گانت، شاخص‌های EVM و منحنی S) به صورت اتوماتیک پاکسازی خواهند شد.`,
                                  confirmText: 'بله، حذف اطلاعات جدول',
                                  cancelText: 'انصراف',
                                  isDanger: true,
                                  onConfirm: () => handleClearWbsData(selectedContract.id)
                                });
                              }}
                              className="px-3.5 py-2.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-2xl text-xs font-black shadow-sm flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
                            >
                              <Trash2 size={15} />
                              <span>پاکسازی جدول</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* 100% Weight & Budget Health Progress Bar */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-amber-200/60 dark:border-amber-800/40">
                        <div className="bg-white/80 dark:bg-stone-900/80 p-3 rounded-2xl border border-[#ece5d8] dark:border-stone-800 space-y-1.5">
                          <div className="flex justify-between items-center text-xs font-black">
                            <span className="text-stone-700 dark:text-stone-300">کنترل سلامت مجموع وزن فیزیکی (استاندارد ۱۰۰٪):</span>
                            <span className={`font-mono ${Math.abs(totalWbsWeight - 100) <= 0.1 ? 'text-emerald-600' : 'text-amber-600'}`}>
                              {totalWbsWeight}٪ از ۱۰۰٪
                            </span>
                          </div>
                          <div className="w-full h-2 bg-stone-200 dark:bg-stone-700 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${Math.abs(totalWbsWeight - 100) <= 0.1 ? 'bg-emerald-500' : totalWbsWeight > 100 ? 'bg-rose-500' : 'bg-amber-500'}`}
                              style={{ width: `${Math.min(100, totalWbsWeight)}%` }}
                            />
                          </div>
                        </div>

                        <div className="bg-white/80 dark:bg-stone-900/80 p-3 rounded-2xl border border-[#ece5d8] dark:border-stone-800 space-y-1.5">
                          <div className="flex justify-between items-center text-xs font-black">
                            <span className="text-stone-700 dark:text-stone-300">پوشش بودجه تخصیص‌یافته CBS نسبت به مبلغ جاری پیمان:</span>
                            <span className="font-mono text-amber-600">
                              {totalCbsAllocated.toLocaleString('fa-IR')} ({budgetCoveragePct}٪)
                            </span>
                          </div>
                          <div className="w-full h-2 bg-stone-200 dark:bg-stone-700 rounded-full overflow-hidden">
                            <div className="h-full bg-amber-500 rounded-full transition-all" style={{ width: `${budgetCoveragePct}%` }} />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Search & Sync Status */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="relative flex-1 max-w-xs">
                        <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
                        <input
                          type="text"
                          placeholder="جستجو در کد یا شرح ردیف‌های WBS..."
                          value={wbsSearchQuery}
                          onChange={e => setWbsSearchQuery(e.target.value)}
                          className="w-full pr-9 pl-4 py-2 bg-[#faf8f4] dark:bg-stone-800 border border-[#ece5d8] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                        />
                      </div>

                      <div className="text-xs font-bold text-stone-500 dark:text-stone-400 flex items-center gap-2">
                        <CheckCircle2 size={16} className="text-emerald-600" />
                        <span>انطباق ۱به۱ ردیف‌های WBS با CBS و ماژول برنامه‌ریزی و کنترل پروژه برقرار است</span>
                      </div>
                    </div>

                    {/* WBS Hierarchical Table with Inline Editing */}
                    <div className="border border-[#ece5d8] dark:border-stone-800 rounded-2xl overflow-hidden shadow-sm">
                      <div className="overflow-x-auto">
                        <table className="w-full text-right text-xs">
                          <thead>
                            <tr className="bg-[#faf8f4] dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-bold border-b border-[#ece5d8] dark:border-stone-700">
                              <th className="p-3 text-center w-12">ردیف</th>
                              <th className="p-3">کد درختی WBS/CBS</th>
                              <th className="p-3 min-w-[200px]">عنوان فعالیت ساختار شکست</th>
                              <th className="p-3 text-center">واحد</th>
                              <th className="p-3 text-center">حجم کل</th>
                              <th className="p-3 text-center">مبلغ تخصیصی ({selectedContract.currency})</th>
                              <th className="p-3 text-center">وزن (٪)</th>
                              <th className="p-3 text-center">شروع پایه</th>
                              <th className="p-3 text-center">پایان پایه</th>
                              <th className="p-3 text-center">مدت</th>
                              <th className="p-3 text-center w-24">عملیات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#ece5d8] dark:divide-stone-800 font-medium">
                            {selectedContract.cbsMapping
                              .map((item, originalIdx) => ({ item, originalIdx }))
                              .filter(({ item }) => {
                                if (wbsSearchQuery) {
                                  return item.cbsCode.includes(wbsSearchQuery) || (item.description && item.description.includes(wbsSearchQuery));
                                }
                                // Check if any ancestor is collapsed
                                const parts = String(item.cbsCode).split(/[.-]/);
                                for (let i = 1; i < parts.length; i++) {
                                  const ancestor = parts.slice(0, i).join('.');
                                  if (collapsedWbsCodes[ancestor]) return false;
                                }
                                return true;
                              })
                              .map(({ item, originalIdx }) => {
                                const level = Math.max(0, String(item.cbsCode).split(/[.-]/).length - 1);
                                const hasChildren = selectedContract.cbsMapping.some(
                                  other => other.cbsCode !== item.cbsCode && (String(other.cbsCode).startsWith(`${item.cbsCode}.`) || String(other.cbsCode).startsWith(`${item.cbsCode}-`))
                                );
                                const isCollapsed = !!collapsedWbsCodes[item.cbsCode];
                                const isEditing = editingWbsRowIdx === originalIdx && editingWbsRowDraft;

                                if (isEditing && editingWbsRowDraft) {
                                  return (
                                    <tr key={originalIdx} className="bg-amber-50/60 dark:bg-amber-950/30">
                                      <td className="p-2 text-center font-mono font-bold text-amber-600">{originalIdx + 1}</td>
                                      <td className="p-2">
                                        <input
                                          type="text"
                                          value={editingWbsRowDraft.cbsCode}
                                          onChange={e => setEditingWbsRowDraft({ ...editingWbsRowDraft, cbsCode: e.target.value })}
                                          className="w-24 px-2 py-1 bg-white dark:bg-stone-800 border border-amber-300 rounded-lg text-xs font-mono font-black"
                                        />
                                      </td>
                                      <td className="p-2">
                                        <input
                                          type="text"
                                          value={editingWbsRowDraft.description || ''}
                                          onChange={e => setEditingWbsRowDraft({ ...editingWbsRowDraft, description: e.target.value })}
                                          className="w-full px-2 py-1 bg-white dark:bg-stone-800 border border-amber-300 rounded-lg text-xs font-bold"
                                        />
                                      </td>
                                      <td className="p-2">
                                        <input
                                          type="text"
                                          value={editingWbsRowDraft.unit || ''}
                                          onChange={e => setEditingWbsRowDraft({ ...editingWbsRowDraft, unit: e.target.value })}
                                          className="w-16 px-2 py-1 bg-white dark:bg-stone-800 border border-amber-300 rounded-lg text-xs text-center"
                                        />
                                      </td>
                                      <td className="p-2">
                                        <input
                                          type="number"
                                          value={editingWbsRowDraft.quantity || 1}
                                          onChange={e => setEditingWbsRowDraft({ ...editingWbsRowDraft, quantity: Number(e.target.value) })}
                                          className="w-20 px-2 py-1 bg-white dark:bg-stone-800 border border-amber-300 rounded-lg text-xs text-center font-mono"
                                        />
                                      </td>
                                      <td className="p-2">
                                        <input
                                          type="number"
                                          value={editingWbsRowDraft.allocatedAmount || 0}
                                          onChange={e => setEditingWbsRowDraft({ ...editingWbsRowDraft, allocatedAmount: Number(e.target.value) })}
                                          className="w-28 px-2 py-1 bg-white dark:bg-stone-800 border border-amber-300 rounded-lg text-xs text-center font-mono"
                                        />
                                      </td>
                                      <td className="p-2">
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={editingWbsRowDraft.weightPercent || 0}
                                          onChange={e => setEditingWbsRowDraft({ ...editingWbsRowDraft, weightPercent: Number(e.target.value) })}
                                          className="w-16 px-2 py-1 bg-white dark:bg-stone-800 border border-amber-300 rounded-lg text-xs text-center font-mono"
                                        />
                                      </td>
                                      <td className="p-2 min-w-[130px]">
                                        <ShamsiDatePicker
                                          value={editingWbsRowDraft.baselineStartDate || ''}
                                          onChange={val => setEditingWbsRowDraft({ ...editingWbsRowDraft, baselineStartDate: val })}
                                          showClearButton={false}
                                          inputClassName="!px-2 !py-1 !pr-7 !pl-2 !bg-white dark:!bg-stone-800 !border !border-amber-300 !rounded-lg !text-xs text-center font-mono"
                                        />
                                      </td>
                                      <td className="p-2 min-w-[130px]">
                                        <ShamsiDatePicker
                                          value={editingWbsRowDraft.baselineEndDate || ''}
                                          onChange={val => setEditingWbsRowDraft({ ...editingWbsRowDraft, baselineEndDate: val })}
                                          showClearButton={false}
                                          inputClassName="!px-2 !py-1 !pr-7 !pl-2 !bg-white dark:!bg-stone-800 !border !border-amber-300 !rounded-lg !text-xs text-center font-mono"
                                        />
                                      </td>
                                      <td className="p-2">
                                        <input
                                          type="number"
                                          value={editingWbsRowDraft.durationDays || 30}
                                          onChange={e => setEditingWbsRowDraft({ ...editingWbsRowDraft, durationDays: Number(e.target.value) })}
                                          className="w-16 px-2 py-1 bg-white dark:bg-stone-800 border border-amber-300 rounded-lg text-xs text-center font-mono"
                                        />
                                      </td>
                                      <td className="p-2 text-center">
                                        <div className="flex items-center justify-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() => handleSaveInlineWbsRow(selectedContract.id)}
                                            className="p-1.5 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 cursor-pointer"
                                            title="ذخیره تغییرات ردیف"
                                          >
                                            <Check size={13} />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditingWbsRowIdx(null);
                                              setEditingWbsRowDraft(null);
                                            }}
                                            className="p-1.5 bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-200 rounded-lg cursor-pointer inline-flex items-center justify-center"
                                            title="انصراف"
                                          >
                                            <X size={13} />
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                }

                                return (
                                  <tr key={originalIdx} className={`hover:bg-amber-50/30 dark:hover:bg-stone-800/50 transition-colors ${hasChildren ? 'bg-[#faf8f4]/60 dark:bg-stone-800/30 font-black' : ''}`}>
                                    <td className="p-3 text-center font-mono font-bold text-stone-400">{originalIdx + 1}</td>
                                    <td className="p-3 font-mono font-black text-amber-600 dark:text-amber-400 whitespace-nowrap">
                                      <div className="flex items-center gap-1" style={{ paddingRight: `${level * 14}px` }}>
                                        {hasChildren && (
                                          <button
                                            type="button"
                                            onClick={() => setCollapsedWbsCodes(prev => ({ ...prev, [item.cbsCode]: !prev[item.cbsCode] }))}
                                            className="p-0.5 rounded hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-500 cursor-pointer"
                                          >
                                            <ChevronDown size={13} className={`transition-transform ${isCollapsed ? 'rotate-90' : ''}`} />
                                          </button>
                                        )}
                                        <span>{item.cbsCode}</span>
                                      </div>
                                    </td>
                                    <td className="p-3 font-bold text-stone-800 dark:text-stone-100">
                                      {item.description || `فعالیت ساختاری ${item.cbsCode}`}
                                    </td>
                                    <td className="p-3 text-center text-stone-600 dark:text-stone-400">{item.unit || 'مقطوع'}</td>
                                    <td className="p-3 text-center font-mono font-bold text-stone-800 dark:text-stone-200">
                                      {item.quantity ? item.quantity.toLocaleString('fa-IR') : '۱'}
                                    </td>
                                    <td className="p-3 text-center font-mono font-bold text-stone-700 dark:text-stone-300">
                                      {(item.allocatedAmount || 0).toLocaleString('fa-IR')}
                                    </td>
                                    <td className="p-3 text-center font-mono font-black text-emerald-600 dark:text-emerald-400">
                                      {item.weightPercent ? `${item.weightPercent}٪` : '۰٪'}
                                    </td>
                                    <td className="p-3 text-center font-mono text-stone-600 dark:text-stone-400">
                                      {item.baselineStartDate || selectedContract.startDate || '1405/01/01'}
                                    </td>
                                    <td className="p-3 text-center font-mono text-stone-600 dark:text-stone-400">
                                      {item.baselineEndDate || selectedContract.initialEndDate || '1405/12/29'}
                                    </td>
                                    <td className="p-3 text-center font-mono font-bold text-stone-800 dark:text-stone-200">
                                      {item.durationDays ? item.durationDays.toLocaleString('fa-IR') : '۳۰'}
                                    </td>
                                    <td className="p-3 text-center">
                                      <div className="flex items-center justify-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingWbsRowIdx(originalIdx);
                                            setEditingWbsRowDraft({ ...item });
                                          }}
                                          className="p-1.5 text-stone-500 hover:text-amber-600 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg transition-colors cursor-pointer"
                                          title="ویرایش سریع ردیف WBS/CBS"
                                        >
                                          <Edit2 size={14} />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveMapping(item.cbsCode)}
                                          className="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                          title="حذف ردیف"
                                        >
                                          <Trash2 size={14} />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            {(!selectedContract.cbsMapping || selectedContract.cbsMapping.length === 0) && (
                              <tr>
                                <td colSpan={11} className="p-8 text-center text-xs font-bold text-stone-400">
                                  اطلاعات جدول WBS و زمان‌بندی خالی است. از دکمه «افزودن ردیف جدید» یا «بارگذاری اکسل WBS» استفاده فرمایید.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* 3.2. CBS MAPPING */}
                {detailSubTab === 'cbs' && (
                  <div className="space-y-6 animate-fadeIn">
                    <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-800 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-stone-700 dark:text-stone-200">
                      <span>تخصیص بودجه کلان پیمان به کدهای درختی ساختار شکست هزینه (CBS)</span>
                      <div className="flex items-center gap-3">
                        <span className="text-amber-600 dark:text-amber-400 font-mono font-black">
                          مجموع تخصیص یافته: {totalCbsAllocated.toLocaleString('fa-IR')} از {selFin.currentAmount.toLocaleString('fa-IR')} {selectedContract.currency} ({budgetCoveragePct}٪)
                        </span>
                        <button
                          type="button"
                          onClick={() => handleNormalizeContractWeights(selectedContract.id)}
                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-black cursor-pointer"
                        >
                          نرمال‌سازی اوزان به ۱۰۰٪
                        </button>
                      </div>
                    </div>

                    {isCbsProject ? (
                      <div className="space-y-4">
                        <div className="p-5 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-3xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                          <div className="flex items-start gap-3">
                            <CheckCircle2 size={18} className="text-emerald-600 flex-shrink-0 mt-0.5" />
                            <div className="space-y-1">
                              <p className="font-extrabold text-stone-800 dark:text-stone-100 text-sm">پروژه ساختار شکست یکپارچه (تک‌پیمان CBS)</p>
                              <p className="leading-relaxed text-stone-600 dark:text-stone-400 font-medium">
                                این پروژه از نوع ساختار شکست (CBS) و مبتنی بر تک‌پیمان یکپارچه است. تخصیص مبالغ و گره‌ها مستقیماً با تعریف گره‌های CBS در بخش <strong>«مدیریت CBS»</strong> همگام‌سازی شده است.
                              </p>
                            </div>
                          </div>
                          
                          <button
                            onClick={() => handleSyncCbsNodes(selectedContract.id)}
                            className="flex items-center gap-2 px-5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs font-black shadow-lg shadow-emerald-600/10 transition-all duration-200 cursor-pointer self-stretch md:self-auto text-center justify-center whitespace-nowrap"
                          >
                            <RefreshCw size={16} />
                            <span>همگام‌سازی با ساختار شکست پروژه</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* Allocator Form */
                      <div className="space-y-3">
                        <form onSubmit={handleAddMapping} className="p-4 border border-[#e5ded0]/60 dark:border-stone-800 rounded-3xl grid grid-cols-1 md:grid-cols-3 gap-3 items-end bg-[#faf8f4]/40 dark:bg-stone-800/30">
                          <div className="space-y-1">
                            <label className="text-[10px] text-stone-500 font-bold pr-2">کد درختی ساختار شکست CBS *</label>
                            {cbsNodes && cbsNodes.length > 0 ? (
                              <select
                                value={mappingForm.cbsCode}
                                onChange={(e) => setMappingForm({ ...mappingForm, cbsCode: e.target.value })}
                                className="w-full px-4 py-2.5 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                                required
                              >
                                <option value="">-- انتخاب کد از ساختار شکست پروژه --</option>
                                {cbsNodes.map((node: any) => {
                                  const totalAllocatedInOthers = contracts
                                    .filter(c => String(c.projectId).trim() === String(selectedProjectId).trim() && c.id !== selectedContractId)
                                    .reduce((sum, c) => {
                                      const mapping = c.cbsMapping?.find((m: any) => String(m.cbsCode).trim() === String(node.code).trim());
                                      return sum + (mapping?.allocatedAmount || 0);
                                    }, 0);
                                  const available = (node.budget || 0) - totalAllocatedInOthers;
                                  return (
                                    <option key={node.id} value={node.code}>
                                      {node.code} - {node.title} (سقف مبنا: {(node.budget || 0).toLocaleString('fa-IR')} | آزاد: {available.toLocaleString('fa-IR')} {selectedContract.currency || activeCurrency})
                                    </option>
                                  );
                                })}
                              </select>
                            ) : (
                              <input
                                type="text"
                                placeholder="مثال: 01, 01.01, 02"
                                value={mappingForm.cbsCode}
                                onChange={(e) => setMappingForm({ ...mappingForm, cbsCode: e.target.value })}
                                className="w-full px-4 py-2.5 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-stone-100"
                                required
                              />
                            )}
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] text-stone-500 font-bold pr-2">مبلغ تخصیصی ({activeCurrency}) *</label>
                            <input
                              type="text"
                              placeholder="مبلغ تخصیص یافته..."
                              value={mappingForm.allocatedAmount ? new Intl.NumberFormat('en-US').format(mappingForm.allocatedAmount) : ''}
                              onChange={(e) => {
                                const clean = e.target.value.replace(/,/g, '');
                                const val = clean === '' ? 0 : Number(clean);
                                if (!isNaN(val)) {
                                  setMappingForm({ ...mappingForm, allocatedAmount: val });
                                }
                              }}
                              className="w-full px-4 py-2.5 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-stone-100 ltr text-left"
                              required
                            />
                          </div>

                          <button
                            type="submit"
                            className="py-3 bg-amber-600 hover:bg-stone-900 text-white rounded-2xl text-xs font-black shadow-md transition-all cursor-pointer"
                          >
                            ثبت تخصیص بودجه CBS
                          </button>
                        </form>
                      </div>
                    )}

                    {/* Mapping Items list */}
                    <div className="border border-[#ece5d8] dark:border-stone-800 rounded-3xl overflow-hidden shadow-sm">
                      <table className="w-full text-right border-collapse">
                        <thead>
                          <tr className="bg-[#faf8f4] dark:bg-stone-800 border-b border-[#ece5d8] dark:border-stone-700">
                            <th className="p-3 text-xs font-black text-stone-500">کد CBS</th>
                            <th className="p-3 text-xs font-black text-stone-500">شرح بسته کاری / فعالیت</th>
                            <th className="p-3 text-xs font-black text-stone-500">مبلغ تخصیص یافته ({activeCurrency})</th>
                            <th className="p-3 text-xs font-black text-stone-500">سهم وزنی از کل پیمان (٪)</th>
                            <th className="p-3 text-xs font-black text-stone-500 text-center">حذف</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                          {selectedContract.cbsMapping.map(item => (
                            <tr key={item.cbsCode} className="hover:bg-[#faf8f4]/50 dark:hover:bg-stone-800/40 transition-all text-xs font-bold">
                              <td className="p-3 font-mono font-black text-amber-600 dark:text-amber-400">{item.cbsCode}</td>
                              <td className="p-3 text-stone-800 dark:text-stone-200">{item.description || `بسته کاری ${item.cbsCode}`}</td>
                              <td className="p-3 font-mono text-stone-700 dark:text-stone-300">{item.allocatedAmount.toLocaleString('fa-IR')} {selectedContract.currency || activeCurrency}</td>
                              <td className="p-3 font-mono text-emerald-600 dark:text-emerald-400">{item.weightPercent}٪</td>
                              <td className="p-3 text-center">
                                <button
                                  onClick={() => {
                                    setConfirmDialog({
                                      isOpen: true,
                                      title: 'تأیید حذف ردیف CBS',
                                      message: `آیا از حذف تخصیص کد ${item.cbsCode} از قرارداد اطمینان دارید؟ بخش دفتر فنی نیز به‌روزرسانی خواهد شد.`,
                                      confirmText: 'بله، حذف',
                                      cancelText: 'انصراف',
                                      isDanger: true,
                                      onConfirm: () => {
                                        handleRemoveMapping(item.cbsCode);
                                        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
                                      }
                                    });
                                  }}
                                  className="text-rose-600 hover:text-rose-800 p-1 cursor-pointer transition-colors"
                                  title="حذف ردیف ساختار شکست هزینه"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </td>
                            </tr>
                          ))}
                          {selectedContract.cbsMapping.length === 0 && (
                            <tr>
                              <td colSpan={5} className="p-6 text-center text-xs text-stone-400">
                                هنوز هیچ مبلغی به کدهای ساختار شکست CBS تخصیص نیافته است.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 3.3. AMENDMENTS & REVISIONS (WITH 25% LEGAL CEILING RADAR) */}
                {detailSubTab === 'revisions' && (
                  <div className="space-y-5 animate-fadeIn">
                    {/* 25% Legal Variation Ceiling Radar Banner (ماده ۲۹ شرایط عمومی پیمان) */}
                    <div className={`p-5 rounded-3xl border space-y-3 ${
                      selLegal.isOver25
                        ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/50'
                        : selLegal.isNear25
                        ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50'
                        : 'bg-[#faf8f4] dark:bg-stone-800/50 border-[#ece5d8] dark:border-stone-800'
                    }`}>
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className={`p-2.5 rounded-2xl text-white shrink-0 ${
                            selLegal.isOver25 ? 'bg-rose-600' : selLegal.isNear25 ? 'bg-amber-600' : 'bg-emerald-600'
                          }`}>
                            <Scale size={18} />
                          </div>
                          <div>
                            <h4 className="text-xs font-black text-stone-800 dark:text-stone-100">
                              کنترل سقف قانونی ۲۵٪ تغییرات مقادیر و مبالغ (ماده ۲۹ شرایط عمومی پیمان)
                            </h4>
                            <p className="text-[11px] font-bold text-stone-500 dark:text-stone-400 mt-0.5">
                              سقف مجاز افزایش ۲۵٪ نسبت به مبلغ اولیه پیمان: <strong className="font-mono text-stone-800 dark:text-stone-200">{selLegal.max25Allowance.toLocaleString('fa-IR')} {selectedContract.currency}</strong> | ظرفیت آزاد باقیمانده تا سقف ۲۵٪: <strong className="font-mono text-emerald-600 dark:text-emerald-400">{selLegal.remaining25Capacity.toLocaleString('fa-IR')} {selectedContract.currency}</strong>
                            </p>
                          </div>
                        </div>
                        <span className={`px-3 py-1.5 rounded-xl text-xs font-mono font-black shrink-0 ${
                          selLegal.isOver25
                            ? 'bg-rose-100 text-rose-800 border border-rose-200'
                            : selLegal.isNear25
                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                            : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        }`}>
                          تغییرات تجمعی: {selLegal.variationPct > 0 ? '+' : ''}{selLegal.variationPct}٪
                        </span>
                      </div>

                      <div className="w-full h-2.5 bg-stone-200 dark:bg-stone-700 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            selLegal.isOver25 ? 'bg-rose-600' : selLegal.isNear25 ? 'bg-amber-500' : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.min(100, Math.round((Math.abs(selLegal.variationPct) / 25) * 100))}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex justify-between items-center">
                      <h3 className="text-xs font-black text-stone-800 dark:text-stone-100">تاریخچه ابلاغ الحاقیه‌ها، دستورکارها، تمدید مدت و تغییر احجام</h3>
                      <button
                        onClick={() => setIsAddRevisionOpen(!isAddRevisionOpen)}
                        className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black transition-all cursor-pointer shadow-sm"
                      >
                        <Plus size={14} />
                        <span>ثبت سند الحاقیه / ابلاغیه جدید</span>
                      </button>
                    </div>

                    {isAddRevisionOpen && (
                      <form data-modal="true" onSubmit={handleAddRevision} className="p-5 border border-[#e5ded0]/60 dark:border-stone-800 rounded-[2rem] bg-[#faf8f4]/40 dark:bg-stone-800/30 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">عنوان الحاقیه / سند اصلاحی *</label>
                          <input
                            type="text"
                            placeholder="مثال: الحاقیه شماره ۲"
                            value={newRevisionForm.version}
                            onChange={(e) => setNewRevisionForm({ ...newRevisionForm, version: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                            required
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">نوع سند *</label>
                          <select
                            value={newRevisionForm.type}
                            onChange={(e) => setNewRevisionForm({ ...newRevisionForm, type: e.target.value as any })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                          >
                            <option value="AMENDMENT">الحاقیه تغییر احجام و مبالغ</option>
                            <option value="TIME_EXTENSION">تمدید مجاز مدت پیمان (ماده ۳۰)</option>
                            <option value="PRICE_ADJUSTMENT">تعدیل آحاد بها / مابه‌التفاوت</option>
                            <option value="SCOPE_CHANGE">ابلاغ قیمت جدید / تغییر نقشه (ماده ۲۹)</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">تاریخ ابلاغ کارفرما</label>
                          <ShamsiDatePicker
                            placeholder="مثال: 1403/12/20"
                            value={newRevisionForm.approvedDate}
                            onChange={(val) => setNewRevisionForm({ ...newRevisionForm, approvedDate: val })}
                            inputClassName="!px-3 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-bold !text-stone-800 dark:!text-stone-100"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">شماره نامه ابلاغیه / دستورکار</label>
                          <input
                            type="text"
                            placeholder="مثال: 1404/110/الف"
                            value={(newRevisionForm as any).orderNumber || ''}
                            onChange={(e) => setNewRevisionForm({ ...newRevisionForm, orderNumber: e.target.value } as any)}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">مستند قانونی شرایط عمومی پیمان</label>
                          <input
                            type="text"
                            placeholder="مثال: ماده ۲۹ و ۳۰ شرایط عمومی پیمان"
                            value={(newRevisionForm as any).clauseRef || ''}
                            onChange={(e) => setNewRevisionForm({ ...newRevisionForm, clauseRef: e.target.value } as any)}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">تغییرات مبلغ پیمان ({activeCurrency} - منفی/مثبت) *</label>
                          <input
                            type="text"
                            placeholder="مثال: ۱,۲۰۰,۰۰۰,۰۰۰"
                            value={newRevisionForm.amountDifference ? new Intl.NumberFormat('en-US').format(newRevisionForm.amountDifference) : ''}
                            onChange={(e) => {
                              const clean = e.target.value.replace(/,/g, '');
                              const isNegative = clean.startsWith('-');
                              const digitsOnly = clean.replace(/-/g, '');
                              const val = digitsOnly === '' ? 0 : Number(digitsOnly);
                              if (!isNaN(val)) {
                                setNewRevisionForm({ ...newRevisionForm, amountDifference: isNegative ? -val : val });
                              }
                            }}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100 ltr text-left"
                            required
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">تمدید زمان تعهد (روز تقویمی) *</label>
                          <input
                            type="number"
                            placeholder="مثال: 45"
                            value={newRevisionForm.durationDifference || ''}
                            onChange={(e) => setNewRevisionForm({ ...newRevisionForm, durationDifference: Number(e.target.value) })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100"
                            required
                          />
                        </div>

                        <div className="md:col-span-2 space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">شرح تفصیلی تغییرات موضوع ابلاغ</label>
                          <textarea
                            rows={2}
                            placeholder="علل ابلاغ الحاقیه و اصلاحات مربوطه..."
                            value={newRevisionForm.changesDescription}
                            onChange={(e) => setNewRevisionForm({ ...newRevisionForm, changesDescription: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100 focus:outline-none resize-none"
                          />
                        </div>

                        <div className="md:col-span-3 flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setIsAddRevisionOpen(false)}
                            className="px-4 py-2 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 rounded-xl text-xs font-bold cursor-pointer"
                          >
                            انصراف
                          </button>
                          <button
                            type="submit"
                            className="px-5 py-2 bg-amber-600 hover:bg-stone-900 text-white rounded-xl text-xs font-black shadow-md cursor-pointer"
                          >
                            ثبت و اعمال الحاقیه
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Editing Revision Form */}
                    {editingRevision && (
                      <form data-modal="true" onSubmit={handleSaveEditRevision} className="p-5 border border-amber-200 dark:border-amber-800 rounded-[2rem] bg-amber-50/30 dark:bg-amber-950/20 grid grid-cols-1 md:grid-cols-3 gap-4 items-end mb-4 animate-fadeIn">
                        <div className="md:col-span-3 text-xs font-black text-amber-800 dark:text-amber-300 border-b border-amber-200/60 pb-2 mb-1 flex justify-between items-center">
                          <span className="inline-flex items-center gap-1.5">
                            <Edit2 size={14} />
                            <span>ویرایش اطلاعات الحاقیه / ابلاغیه</span>
                          </span>
                          <button type="button" onClick={() => setEditingRevision(null)} className="p-1 rounded-md text-stone-400 hover:text-stone-700 cursor-pointer" title="بستن">
                            <X size={15} />
                          </button>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">عنوان الحاقیه / سند اصلاحی *</label>
                          <input
                            type="text"
                            value={editingRevision.version}
                            onChange={(e) => setEditingRevision({ ...editingRevision, version: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">نوع سند *</label>
                          <select
                            value={editingRevision.type}
                            onChange={(e) => setEditingRevision({ ...editingRevision, type: e.target.value as any })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                          >
                            <option value="AMENDMENT">الحاقیه تغییر احجام و مبالغ</option>
                            <option value="TIME_EXTENSION">تمدید مدت پیمان</option>
                            <option value="PRICE_ADJUSTMENT">تعدیل آحاد بها</option>
                            <option value="SCOPE_CHANGE">تغییر اسکوپ و نقشه</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">تاریخ ابلاغ کارفرما</label>
                          <ShamsiDatePicker
                            value={editingRevision.approvedDate || ''}
                            onChange={(val) => setEditingRevision({ ...editingRevision, approvedDate: val })}
                            inputClassName="!px-3 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-bold !text-stone-800 dark:!text-stone-100"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">شماره ابلاغیه / دستورکار</label>
                          <input
                            type="text"
                            value={editingRevision.orderNumber || ''}
                            onChange={(e) => setEditingRevision({ ...editingRevision, orderNumber: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">مستند قانونی</label>
                          <input
                            type="text"
                            value={editingRevision.clauseRef || ''}
                            onChange={(e) => setEditingRevision({ ...editingRevision, clauseRef: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">تغییرات مبلغ پیمان ({activeCurrency}) *</label>
                          <input
                            type="text"
                            value={editingRevision.amountDifference ? new Intl.NumberFormat('en-US').format(editingRevision.amountDifference) : ''}
                            onChange={(e) => {
                              const clean = e.target.value.replace(/,/g, '');
                              const isNegative = clean.startsWith('-');
                              const digitsOnly = clean.replace(/-/g, '');
                              const val = digitsOnly === '' ? 0 : Number(digitsOnly);
                              if (!isNaN(val)) {
                                setEditingRevision({ ...editingRevision, amountDifference: isNegative ? -val : val });
                              }
                            }}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100 ltr text-left"
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">تمدید زمان تعهد (روز) *</label>
                          <input
                            type="number"
                            value={editingRevision.durationDifference || 0}
                            onChange={(e) => setEditingRevision({ ...editingRevision, durationDifference: Number(e.target.value) })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100"
                            required
                          />
                        </div>
                        <div className="md:col-span-2 space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">شرح تفصیلی تغییرات موضوع ابلاغ</label>
                          <textarea
                            rows={2}
                            value={editingRevision.changesDescription || ''}
                            onChange={(e) => setEditingRevision({ ...editingRevision, changesDescription: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100 focus:outline-none resize-none"
                          />
                        </div>
                        <div className="md:col-span-3 flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingRevision(null)}
                            className="px-4 py-2 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 rounded-xl text-xs font-bold"
                          >
                            انصراف
                          </button>
                          <button
                            type="submit"
                            className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black shadow-md cursor-pointer"
                          >
                            ذخیره تغییرات الحاقیه
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Revisions timeline list */}
                    <div className="space-y-3">
                      {selectedContract.revisions.map(rev => (
                        <div key={rev.id} className="p-4 border border-[#ece5d8] dark:border-stone-800 rounded-2xl bg-white dark:bg-stone-900 shadow-sm hover:border-amber-200 transition-all flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                          <div className="space-y-1.5 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="w-2.5 h-2.5 rounded-full bg-amber-600"></span>
                              <span className="font-black text-xs text-stone-800 dark:text-stone-100">{rev.version}</span>
                              <span className="px-2 py-0.5 bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 text-[9px] font-black rounded-full">
                                {rev.type === 'AMENDMENT' ? 'تغییر احجام و مبلغ' : rev.type === 'TIME_EXTENSION' ? 'تمدید زمان' : rev.type === 'PRICE_ADJUSTMENT' ? 'تعدیل آحاد بها' : 'تغییر مشخصات'}
                              </span>
                              {rev.orderNumber && (
                                <span className="px-2 py-0.5 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-[9px] font-mono font-black rounded-full">
                                  نامه: {rev.orderNumber}
                                </span>
                              )}
                              {rev.clauseRef && (
                                <span className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[9px] font-black rounded-full">
                                  {rev.clauseRef}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-stone-600 dark:text-stone-300 font-bold leading-relaxed">{rev.changesDescription}</p>
                            <span className="text-[10px] text-stone-400 font-bold block">تاریخ ابلاغ رسمی: {rev.approvedDate || 'ثبت شده'}</span>
                          </div>
                          <div className="flex items-center gap-6">
                            <div className="flex gap-4 text-left font-black text-xs">
                              <div>
                                <span className="text-[10px] text-stone-400 font-bold block">تاثیر مالی:</span>
                                <span className={`font-mono ${rev.amountDifference >= 0 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600'}`}>
                                  {rev.amountDifference > 0 ? '+' : ''}{rev.amountDifference.toLocaleString('fa-IR')} {selectedContract.currency || activeCurrency}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] text-stone-400 font-bold block">تمدید زمان:</span>
                                <span className="font-mono text-amber-600 dark:text-amber-400">{rev.durationDifference} روز</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 border-r border-stone-200 dark:border-stone-700 pr-3 mr-2">
                              <button
                                type="button"
                                onClick={() => setEditingRevision(rev)}
                                className="p-2 text-stone-500 hover:text-amber-600 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-all cursor-pointer"
                                title="ویرایش الحاقیه"
                              >
                                <Edit2 size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRevision(rev.id)}
                                className="p-2 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all cursor-pointer"
                                title="حذف الحاقیه"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}

                      {selectedContract.revisions.length === 0 && (
                        <div className="p-8 text-center text-xs text-stone-400 font-bold">
                          تاکنون هیچ الحاقیه یا سند تمدید رسمی برای این پیمان ابلاغ نشده است.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 3.4. WARRANTIES, BONDS & INSURANCE RADAR */}
                {detailSubTab === 'warranties' && (
                  <div className="space-y-5 animate-fadeIn">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="text-xs font-black text-stone-800 dark:text-stone-100">
                          مدیریت تضامین بانکی و بیمه‌نامه‌های پیمان (با رادار سررسید و تمدید)
                        </h3>
                        <p className="text-[10px] text-stone-500 dark:text-stone-400 font-bold mt-0.5">
                          پایش لحظه‌ای ضمانت‌نامه‌های حسن انجام تعهدات، پیش‌پرداخت، استرداد کسورات و بیمه‌نامه‌های تمام‌خطر پیمانکاران (CAR)
                        </p>
                      </div>
                      <button
                        onClick={() => setIsAddWarrantyOpen(!isAddWarrantyOpen)}
                        className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-600 text-white hover:bg-amber-700 rounded-xl text-xs font-black transition-all shadow-sm cursor-pointer"
                      >
                        <Plus size={14} />
                        <span>ثبت ضمانت‌نامه یا بیمه‌نامه جدید</span>
                      </button>
                    </div>

                    {isAddWarrantyOpen && (
                      <form data-modal="true" onSubmit={handleAddWarranty} className="p-5 border border-[#e5ded0]/60 dark:border-stone-800 rounded-[2rem] bg-[#faf8f4]/40 dark:bg-stone-800/30 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">نوع تضمین یا بیمه‌نامه *</label>
                          <select
                            value={newWarrantyForm.type}
                            onChange={(e) => setNewWarrantyForm({ ...newWarrantyForm, type: e.target.value as any })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                          >
                            <option value="PERFORMANCE_BOND">ضمانت‌نامه حسن انجام تعهدات بانکی</option>
                            <option value="ADVANCE_PAYMENT">ضمانت‌نامه پیش‌پرداخت</option>
                            <option value="RETAINAGE">ضمانت‌نامه استرداد کسورات حسن انجام کار</option>
                            <option value="BID_BOND">تضمین شرکت در مناقصه</option>
                            <option value="INSURANCE_CAR">بیمه‌نامه تمام‌خطر پیمانکاران (CAR)</option>
                            <option value="THIRD_PARTY_INSURANCE">بیمه‌نامه مسئولیت مدنی کارفرما در قبال کارکنان</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">بانک یا شرکت بیمه صادرکننده *</label>
                          <input
                            type="text"
                            placeholder="مثال: بانک ملت / بیمه ایران"
                            value={newWarrantyForm.issuerBank}
                            onChange={(e) => setNewWarrantyForm({ ...newWarrantyForm, issuerBank: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                            required
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">شماره سپام / شماره بیمه‌نامه *</label>
                          <input
                            type="text"
                            placeholder="مثال: BG-1404-998"
                            value={newWarrantyForm.referenceNumber}
                            onChange={(e) => setNewWarrantyForm({ ...newWarrantyForm, referenceNumber: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100"
                            required
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">مبلغ تعهد ({activeCurrency}) *</label>
                          <input
                            type="text"
                            placeholder="مثال: ۵۰۰,۰۰۰,۰۰۰"
                            value={newWarrantyForm.amount ? new Intl.NumberFormat('en-US').format(newWarrantyForm.amount) : ''}
                            onChange={(e) => {
                              const clean = e.target.value.replace(/,/g, '');
                              const val = clean === '' ? 0 : Number(clean);
                              if (!isNaN(val)) {
                                setNewWarrantyForm({ ...newWarrantyForm, amount: val });
                              }
                            }}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100 ltr text-left"
                            required
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">تاریخ صدور</label>
                          <ShamsiDatePicker
                            placeholder="مثال: 1403/01/15"
                            value={newWarrantyForm.issueDate}
                            onChange={(val) => setNewWarrantyForm({ ...newWarrantyForm, issueDate: val })}
                            inputClassName="!px-3 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-bold !text-stone-800 dark:!text-stone-100"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">تاریخ سررسید / انقضا</label>
                          <ShamsiDatePicker
                            placeholder="مثال: 1404/10/15"
                            value={newWarrantyForm.expiryDate}
                            onChange={(val) => setNewWarrantyForm({ ...newWarrantyForm, expiryDate: val })}
                            inputClassName="!px-3 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-bold !text-stone-800 dark:!text-stone-100"
                          />
                        </div>

                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">توضیحات و شرایط آزادسازی</label>
                          <textarea
                            rows={2}
                            placeholder="توضیحات ضمانت‌نامه یا شرایط تسویه و ابطال..."
                            value={newWarrantyForm.description}
                            onChange={(e) => setNewWarrantyForm({ ...newWarrantyForm, description: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100 focus:outline-none resize-none"
                          />
                        </div>

                        <div className="md:col-span-3 flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setIsAddWarrantyOpen(false)}
                            className="px-4 py-2 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 rounded-xl text-xs font-bold"
                          >
                            انصراف
                          </button>
                          <button
                            type="submit"
                            className="px-5 py-2 bg-amber-600 hover:bg-stone-900 text-white rounded-xl text-xs font-black shadow-md cursor-pointer"
                          >
                            ثبت تضمین / بیمه‌نامه
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Editing Warranty Form */}
                    {editingWarranty && (
                      <form data-modal="true" onSubmit={handleSaveEditWarranty} className="p-5 border border-amber-200 dark:border-amber-800 rounded-[2rem] bg-amber-50/30 dark:bg-amber-950/20 grid grid-cols-1 md:grid-cols-3 gap-4 items-end mb-4 animate-fadeIn">
                        <div className="md:col-span-3 text-xs font-black text-amber-800 dark:text-amber-300 border-b border-amber-200/60 pb-2 mb-1 flex justify-between items-center">
                          <span className="inline-flex items-center gap-1.5">
                            <Edit2 size={14} />
                            <span>ویرایش اطلاعات ضمانت‌نامه / بیمه‌نامه</span>
                          </span>
                          <button type="button" onClick={() => setEditingWarranty(null)} className="p-1 rounded-md text-stone-400 hover:text-stone-700 cursor-pointer" title="بستن">
                            <X size={15} />
                          </button>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">نوع سند *</label>
                          <select
                            value={editingWarranty.type}
                            onChange={(e) => setEditingWarranty({ ...editingWarranty, type: e.target.value as any })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                          >
                            <option value="PERFORMANCE_BOND">حسن انجام تعهدات</option>
                            <option value="ADVANCE_PAYMENT">پیش‌پرداخت</option>
                            <option value="BID_BOND">شرکت در مناقصه</option>
                            <option value="RETAINAGE">کسورات وجه‌الضمان</option>
                            <option value="INSURANCE_CAR">بیمه تمام‌خطر پیمانکاران (CAR)</option>
                            <option value="THIRD_PARTY_INSURANCE">بیمه مسئولیت مدنی</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">صادرکننده *</label>
                          <input
                            type="text"
                            value={editingWarranty.issuerBank}
                            onChange={(e) => setEditingWarranty({ ...editingWarranty, issuerBank: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">شماره سند *</label>
                          <input
                            type="text"
                            value={editingWarranty.referenceNumber}
                            onChange={(e) => setEditingWarranty({ ...editingWarranty, referenceNumber: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100"
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">مبلغ ({activeCurrency}) *</label>
                          <input
                            type="text"
                            value={editingWarranty.amount ? new Intl.NumberFormat('en-US').format(editingWarranty.amount) : ''}
                            onChange={(e) => {
                              const clean = e.target.value.replace(/,/g, '');
                              const val = clean === '' ? 0 : Number(clean);
                              if (!isNaN(val)) {
                                setEditingWarranty({ ...editingWarranty, amount: val });
                              }
                            }}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100 ltr text-left"
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">تاریخ صدور</label>
                          <ShamsiDatePicker
                            value={editingWarranty.issueDate}
                            onChange={(val) => setEditingWarranty({ ...editingWarranty, issueDate: val })}
                            inputClassName="!px-3 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-bold !text-stone-800 dark:!text-stone-100"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">تاریخ انقضا</label>
                          <ShamsiDatePicker
                            value={editingWarranty.expiryDate}
                            onChange={(val) => setEditingWarranty({ ...editingWarranty, expiryDate: val })}
                            inputClassName="!px-3 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-bold !text-stone-800 dark:!text-stone-100"
                          />
                        </div>
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[10px] text-stone-500 font-bold pr-2">توضیحات</label>
                          <textarea
                            rows={2}
                            value={editingWarranty.description || ''}
                            onChange={(e) => setEditingWarranty({ ...editingWarranty, description: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100 focus:outline-none resize-none"
                          />
                        </div>
                        <div className="md:col-span-3 flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingWarranty(null)}
                            className="px-4 py-2 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 rounded-xl text-xs font-bold"
                          >
                            انصراف
                          </button>
                          <button
                            type="submit"
                            className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black shadow-md cursor-pointer"
                          >
                            ذخیره تغییرات ضمانت‌نامه
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Warranties Full Comprehensive Table with Countdown Radar */}
                    <div className="bg-white dark:bg-stone-900 border border-[#ece5d8] dark:border-stone-800 rounded-3xl overflow-hidden shadow-sm">
                      <div className="overflow-x-auto">
                        <table className="w-full text-right text-xs">
                          <thead className="bg-[#faf8f4] dark:bg-stone-800 border-b border-[#ece5d8] dark:border-stone-700 text-stone-600 dark:text-stone-300 font-black text-[11px]">
                            <tr>
                              <th className="p-3">نوع تضمین / بیمه‌نامه</th>
                              <th className="p-3">شماره مرجع / سپام</th>
                              <th className="p-3">بانک / موسسه صادرکننده</th>
                              <th className="p-3">مبلغ تعهد</th>
                              <th className="p-3 text-center">تاریخ سررسید</th>
                              <th className="p-3 text-center">رادار اعتبار زمانی</th>
                              <th className="p-3 text-center">وضعیت</th>
                              <th className="p-3 text-center w-28">عملیات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#f2ebd9] dark:divide-stone-800 font-bold">
                            {selectedContract.warranties.map(w => {
                              const expStatus = getWarrantyExpiryStatus(w);
                              return (
                                <tr key={w.id} className="hover:bg-[#faf8f4]/60 dark:hover:bg-stone-800/50 transition-colors">
                                  <td className="p-3 text-stone-900 dark:text-stone-100 font-black">
                                    {w.type === 'PERFORMANCE_BOND' ? 'ضمانت حسن انجام تعهدات' :
                                     w.type === 'ADVANCE_PAYMENT' ? 'ضمانت پیش‌پرداخت' :
                                     w.type === 'BID_BOND' ? 'تضمین شرکت در مناقصه' :
                                     w.type === 'RETAINAGE' ? 'ضمانت استرداد کسورات' :
                                     w.type === 'INSURANCE_CAR' ? 'بیمه تمام‌خطر پیمانکاران (CAR)' :
                                     w.type === 'THIRD_PARTY_INSURANCE' ? 'بیمه مسئولیت مدنی' : w.type}
                                  </td>
                                  <td className="p-3 font-mono text-stone-700 dark:text-stone-300">{w.referenceNumber}</td>
                                  <td className="p-3 text-stone-600 dark:text-stone-400">{w.issuerBank}</td>
                                  <td className="p-3 text-amber-600 dark:text-amber-400 font-mono font-black whitespace-nowrap">
                                    {w.amount.toLocaleString('fa-IR')} {selectedContract.currency || activeCurrency}
                                  </td>
                                  <td className="p-3 text-center text-stone-600 dark:text-stone-300 font-mono text-[11px]">{w.expiryDate}</td>
                                  <td className="p-3 text-center whitespace-nowrap">
                                    <span className={`inline-block px-2.5 py-0.5 rounded-lg text-[10px] font-black border ${
                                      expStatus.urgency === 'EXPIRED' ? 'bg-rose-100 text-rose-800 border-rose-200' :
                                      expStatus.urgency === 'CRITICAL' ? 'bg-amber-100 text-amber-800 border-amber-200' :
                                      expStatus.urgency === 'WARNING' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                                      'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700'
                                    }`}>
                                      {expStatus.label}
                                    </span>
                                  </td>
                                  <td className="p-3 text-center whitespace-nowrap">
                                    <span className={`inline-block px-2.5 py-0.5 rounded-full text-[9px] font-black ${
                                      w.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' : 'bg-stone-100 text-stone-500'
                                    }`}>
                                      {w.status === 'ACTIVE' ? 'معتبر و فعال' : 'آزاد شده / ابطال'}
                                    </span>
                                  </td>
                                  <td className="p-3 text-center">
                                    <div className="flex items-center justify-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => setEditingWarranty(w)}
                                        className="p-1.5 text-stone-500 hover:text-amber-600 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg transition-colors cursor-pointer"
                                        title="ویرایش ضمانت‌نامه"
                                      >
                                        <Edit2 size={14} />
                                      </button>
                                      {w.status === 'ACTIVE' && (
                                        <button
                                          type="button"
                                          onClick={() => handleToggleWarrantyStatus(w.id, 'RELEASED')}
                                          className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                          title="آزادسازی / ابطال سند"
                                        >
                                          <FileCheck size={14} />
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteWarranty(w.id)}
                                        className="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                        title="حذف ضمانت‌نامه"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                            {selectedContract.warranties.length === 0 && (
                              <tr>
                                <td colSpan={8} className="p-8 text-center text-stone-400 italic font-bold">
                                  هیچ سند ضمانتی یا بیمه‌نامه‌ای برای این قرارداد ثبت نشده است.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* 3.5. ATTACHMENTS & CATEGORIZED DOCUMENT CONTROL (DMS) */}
                {detailSubTab === 'docs' && (
                  <div className="space-y-6 animate-fadeIn">
                    <input
                      type="file"
                      ref={docFileInputRef}
                      onChange={handleDocFileUpload}
                      multiple
                      className="hidden"
                    />

                    {/* Document Upload Category Selector & Dropzone */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
                      <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-3xl border border-[#ece5d8] dark:border-stone-800 flex flex-col justify-between space-y-3">
                        <div>
                          <label className="text-xs font-black text-stone-800 dark:text-stone-100 flex items-center gap-1.5 mb-2">
                            <FolderOpen size={15} className="text-amber-600" />
                            <span>انتخاب پوشه زونکن اسناد قبل از بارگذاری:</span>
                          </label>
                          <select
                            value={docUploadCategory}
                            onChange={e => setDocUploadCategory(e.target.value as any)}
                            className="w-full px-3.5 py-2.5 bg-white dark:bg-stone-800 border border-[#ece5d8] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-100"
                          >
                            <option value="AGREEMENT">۱. موافقت‌نامه، شرایط عمومی و خصوصی پیمان</option>
                            <option value="PRICE_LIST">۲. فهرست بها، برآورد و تجزیه بها</option>
                            <option value="WARRANTY_INSURANCE">۳. تصاویر ضمانت‌نامه‌ها و بیمه‌نامه‌ها</option>
                            <option value="DRAWINGS">۴. نقشه‌های ابلاغی و مشخصات فنی</option>
                            <option value="AMENDMENT_MINUTES">۵. الحاقیه‌ها، دستورکارها و صورتجلسات</option>
                            <option value="OTHER">۶. سایر مکاتبات و مستندات پیمان</option>
                          </select>
                        </div>
                        <p className="text-[10px] text-stone-500 dark:text-stone-400 font-bold leading-relaxed">
                          فایل‌های انتخابی شما مستقیماً در پوشه تخصصی انتخاب‌شده بالا طبقه‌بندی و بایگانی می‌شوند.
                        </p>
                      </div>

                      <div
                        onClick={() => docFileInputRef.current?.click()}
                        className="md:col-span-2 p-6 border-2 border-dashed border-[#e5ded0] dark:border-stone-700 hover:border-amber-500 rounded-3xl bg-[#faf8f4]/50 dark:bg-stone-800/30 flex flex-col items-center justify-center text-center cursor-pointer group transition-all"
                      >
                        <div className="w-12 h-12 bg-white dark:bg-stone-800 rounded-2xl border border-[#ece5d8] dark:border-stone-700 shadow-sm flex items-center justify-center text-amber-600 group-hover:scale-110 transition-transform mb-2.5">
                          <Paperclip size={22} />
                        </div>
                        <span className="text-xs font-black text-stone-800 dark:text-stone-100">افزودن فایل به زونکن دیجیتال پیمان (PDF, Word, Excel, CAD, Image)</span>
                        <span className="text-[10px] text-stone-500 dark:text-stone-400 font-bold mt-1">جهت انتخاب و پیوست فایل‌های قرارداد کلیک کنید</span>
                      </div>
                    </div>

                    {/* Folder Filter Tabs */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { id: 'ALL', label: 'همه پوشه‌ها' },
                        { id: 'AGREEMENT', label: 'موافقت‌نامه و شرایط پیمان' },
                        { id: 'PRICE_LIST', label: 'فهرست بها و برآورد' },
                        { id: 'WARRANTY_INSURANCE', label: 'ضمانت‌نامه‌ها و بیمه' },
                        { id: 'DRAWINGS', label: 'نقشه‌های ابلاغی' },
                        { id: 'AMENDMENT_MINUTES', label: 'الحاقیه‌ها و صورتجلسات' },
                        { id: 'OTHER', label: 'سایر مستندات' },
                      ].map(cat => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setDocFilterCategory(cat.id)}
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                            docFilterCategory === cat.id
                              ? 'bg-stone-900 dark:bg-amber-600 text-white font-black'
                              : 'bg-[#faf8f4] dark:bg-stone-800 text-stone-600 dark:text-stone-300 border border-[#ece5d8] dark:border-stone-700 hover:bg-stone-100'
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2">
                      <div className="space-y-2">
                        {selectedContract.attachments
                          .filter(att => docFilterCategory === 'ALL' || (att.category || 'OTHER') === docFilterCategory)
                          .map(att => {
                            const catLabel =
                              att.category === 'AGREEMENT' ? 'موافقت‌نامه و شرایط پیمان' :
                              att.category === 'PRICE_LIST' ? 'فهرست بها و برآورد' :
                              att.category === 'WARRANTY_INSURANCE' ? 'ضمانت‌نامه و بیمه' :
                              att.category === 'DRAWINGS' ? 'نقشه‌های ابلاغی' :
                              att.category === 'AMENDMENT_MINUTES' ? 'الحاقیه و صورتجلسات' : 'سایر مستندات';
                            return (
                              <div key={att.id} className="p-3.5 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-800 hover:border-amber-300 transition-all flex justify-between items-center text-xs font-bold">
                                <div className="flex items-center gap-3">
                                  <span className="p-2.5 bg-white dark:bg-stone-800 text-amber-600 rounded-xl border border-[#ece5d8] dark:border-stone-700 flex items-center justify-center">
                                    <FileText size={16} />
                                  </span>
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span className="text-stone-800 dark:text-stone-100 font-black">{att.name}</span>
                                      <span className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 rounded-md text-[9px] font-black border border-amber-200/60 dark:border-amber-800/40">
                                        {catLabel}
                                      </span>
                                    </div>
                                    <span className="text-[10px] text-stone-400 font-bold block mt-0.5">فرمت: {att.type} | تاریخ بایگانی: {att.date}</span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] text-stone-400 font-mono font-bold">{att.size}</span>
                                  {att.url && (
                                    <a
                                      href={att.url}
                                      download={att.name}
                                      className="p-2 text-amber-600 hover:bg-amber-50 dark:hover:bg-stone-700 rounded-lg transition-colors"
                                      title="دانلود فایل"
                                    >
                                      <Download size={14} />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteAttachment(att.id)}
                                    className="p-2 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                    title="حذف پیوست"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        {selectedContract.attachments.length === 0 && (
                          <p className="text-center text-xs text-stone-400 italic py-6">هیچ فایلی در این پوشه ضمیمه نشده است.</p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* 3.6. INTERNAL NOTES */}
                {detailSubTab === 'notes' && (
                  <div className="space-y-6 animate-fadeIn">
                    <form onSubmit={handleAddNote} className="space-y-3">
                      <textarea
                        rows={3}
                        placeholder="ثبت توضیحات، مکاتبات داخلی، ادعاهای پیمانکار (Claims) و یادداشت‌های مدیریتی قرارداد..."
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                        className="w-full p-4 bg-[#faf8f4] dark:bg-stone-800 border border-[#ece5d8] dark:border-stone-700 rounded-3xl text-xs font-bold text-stone-800 dark:text-stone-100 focus:outline-none focus:ring-4 focus:ring-amber-500/10 resize-none transition-all"
                        required
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          className="px-5 py-2 bg-amber-600 hover:bg-stone-900 text-white rounded-2xl text-xs font-black shadow-md cursor-pointer"
                        >
                          ثبت یادداشت مدیریتی
                        </button>
                      </div>
                    </form>

                    <div className="space-y-3">
                      {selectedContract.notes.map(note => (
                        <div key={note.id} className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 border border-[#ece5d8] dark:border-stone-800 rounded-2xl space-y-2 text-xs">
                          <div className="flex justify-between items-center text-[10px] text-stone-400 font-bold">
                            <span>نویسنده: {note.author}</span>
                            <span className="font-mono">{note.date}</span>
                          </div>
                          <p className="text-stone-700 dark:text-stone-200 font-bold leading-relaxed">{note.text}</p>
                        </div>
                      ))}
                      {selectedContract.notes.length === 0 && (
                        <p className="text-center text-xs text-stone-400 font-bold py-6">هیچ یادداشت یا توضیح داخلی برای این قرارداد ثبت نشده است.</p>
                      )}
                    </div>
                  </div>
                )}

                {/* 3.7. AUDIT TRAIL / LOGS */}
                {detailSubTab === 'audit' && (
                  <div className="space-y-4 animate-fadeIn">
                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 bg-[#faf8f4] dark:bg-stone-800/50 p-4 rounded-2xl border border-[#ece5d8] dark:border-stone-800">
                      <h3 className="text-xs font-black text-stone-800 dark:text-stone-100">تاریخچه تغییرات سیستمی (Audit Trail)</h3>
                      
                      <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                        <div className="relative">
                          <select
                            value={auditUserFilter}
                            onChange={e => setAuditUserFilter(e.target.value)}
                            className="p-2 pr-3 bg-white dark:bg-stone-800 border border-[#ece5d8] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-700 dark:text-stone-200"
                          >
                            <option value="ALL">همه کاربران</option>
                            {Array.from(new Set(selectedContract.auditLogs.map(l => l.user))).map(usr => (
                              <option key={usr} value={usr}>{usr}</option>
                            ))}
                          </select>
                        </div>

                        <div className="relative flex-1 md:w-64">
                          <input
                            type="text"
                            placeholder="جستجوی نام کاربر یا عنوان رویداد..."
                            value={auditSearchQuery}
                            onChange={e => setAuditSearchQuery(e.target.value)}
                            className="w-full p-2 pr-8 bg-white dark:bg-stone-800 border border-[#ece5d8] dark:border-stone-700 rounded-xl text-xs font-bold text-stone-700 dark:text-stone-200"
                          />
                          <Search size={14} className="absolute right-2.5 top-2.5 text-stone-400" />
                        </div>
                      </div>
                    </div>

                    <div className="border border-[#ece5d8] dark:border-stone-800 rounded-3xl overflow-hidden shadow-sm">
                      <div className="overflow-x-auto">
                        <table className="w-full text-right border-collapse text-xs font-bold">
                          <thead>
                            <tr className="bg-[#faf8f4] dark:bg-stone-800 border-b border-[#ece5d8] dark:border-stone-700 text-[10px] text-stone-400">
                              <th className="p-3">کاربر انجام دهنده</th>
                              <th className="p-3">نوع تغییر / رویداد</th>
                              <th className="p-3">جزئیات تغییرات و عملیات</th>
                              <th className="p-3">تاریخ و زمان دقیق</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-stone-800 text-stone-700 dark:text-stone-300">
                            {selectedContract.auditLogs
                              .filter(log => {
                                const matchesUser = auditUserFilter === 'ALL' || log.user === auditUserFilter;
                                const matchesSearch = auditSearchQuery === '' || 
                                  log.user.toLowerCase().includes(auditSearchQuery.toLowerCase()) ||
                                  log.action.toLowerCase().includes(auditSearchQuery.toLowerCase()) ||
                                  log.details.toLowerCase().includes(auditSearchQuery.toLowerCase());
                                return matchesUser && matchesSearch;
                              })
                              .map(log => (
                                <tr key={log.id} className="hover:bg-[#faf8f4]/50 dark:hover:bg-stone-800/40">
                                  <td className="p-3 font-black text-amber-700 dark:text-amber-400">{log.user}</td>
                                  <td className="p-3">
                                    <span className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-100 dark:border-amber-800/50 rounded-md text-[9px] font-black">
                                      {log.action}
                                    </span>
                                  </td>
                                  <td className="p-3 text-[11px] font-bold text-stone-600 dark:text-stone-300">{log.details}</td>
                                  <td className="p-3 text-stone-400 text-[10px] font-mono">{log.date}</td>
                                </tr>
                              ))}
                            {selectedContract.auditLogs.length === 0 && (
                              <tr>
                                <td colSpan={4} className="p-6 text-center text-stone-400 italic">هیچ لاگی ثبت نشده است.</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ===================== MODALS ===================== */}

      {/* EDIT EXISTING CONTRACT MODAL */}
      {editingContract && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-900/60 backdrop-blur-sm" onClick={() => setEditingContract(null)}></div>
          <div className="relative w-full max-w-4xl bg-white dark:bg-stone-900 rounded-3xl shadow-2xl overflow-hidden animate-scaleIn border border-[#ece5d8] dark:border-stone-800 flex flex-col max-h-[90vh]">
            <div className="p-5 bg-[#faf8f4] dark:bg-stone-800 border-b border-[#ece5d8] dark:border-stone-700 flex items-center justify-between">
              <div>
                <h3 className="font-black text-stone-800 dark:text-stone-100 text-sm flex items-center gap-2">
                  <Edit2 className="text-amber-600" size={18} />
                  ویرایش جامع مشخصات، کسورات قانونی و نقاط عطف زمانی پیمان
                </h3>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 font-medium mt-0.5 pr-6">
                  تغییرات در پرونده پیمان ثبت و با شاخص‌های زمانی و مالی پروژه همگام‌سازی می‌گردد.
                </p>
              </div>
              <button onClick={() => setEditingContract(null)} className="p-2 text-stone-400 hover:text-stone-700 font-bold text-xl cursor-pointer">×</button>
            </div>

            <form onSubmit={handleSaveEditedContract} className="p-6 overflow-y-auto flex-1 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold pr-2">شماره قرارداد *</label>
                  <input
                    type="text"
                    value={editingContract.number}
                    onChange={e => setEditingContract({ ...editingContract, number: e.target.value })}
                    className="w-full px-4 py-2.5 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-2xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100"
                    required
                  />
                </div>
                <div className="space-y-1 md:col-span-2">
                  <label className="text-[10px] text-stone-500 font-bold pr-2">عنوان رسمی قرارداد *</label>
                  <input
                    type="text"
                    value={editingContract.title}
                    onChange={e => setEditingContract({ ...editingContract, title: e.target.value })}
                    className="w-full px-4 py-2.5 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-stone-100"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold pr-2">پیمانکار اجرایی *</label>
                  <input
                    type="text"
                    value={editingContract.contractor}
                    onChange={e => setEditingContract({ ...editingContract, contractor: e.target.value })}
                    className="w-full px-4 py-2.5 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-stone-100"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold pr-2">کارفرما</label>
                  <input
                    type="text"
                    value={editingContract.employer}
                    onChange={e => setEditingContract({ ...editingContract, employer: e.target.value })}
                    className="w-full px-4 py-2.5 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-stone-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold pr-2">مشاور نظارت</label>
                  <input
                    type="text"
                    value={editingContract.consultant}
                    onChange={e => setEditingContract({ ...editingContract, consultant: e.target.value })}
                    className="w-full px-4 py-2.5 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-stone-100"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold pr-2">مبلغ اولیه پیمان ({editingContract.currency}) *</label>
                  <input
                    type="text"
                    value={editingContract.initialAmount ? new Intl.NumberFormat('en-US').format(editingContract.initialAmount) : ''}
                    onChange={e => {
                      const val = Number(e.target.value.replace(/,/g, '')) || 0;
                      setEditingContract({ ...editingContract, initialAmount: val });
                    }}
                    className="w-full px-4 py-2.5 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-2xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100 ltr text-left"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold pr-2">بودجه مبنای قرارداد ({editingContract.currency})</label>
                  <input
                    type="text"
                    value={editingContract.baseBudgetAmount ? new Intl.NumberFormat('en-US').format(editingContract.baseBudgetAmount) : ''}
                    onChange={e => {
                      const val = Number(e.target.value.replace(/,/g, '')) || 0;
                      setEditingContract({ ...editingContract, baseBudgetAmount: val });
                    }}
                    className="w-full px-4 py-2.5 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-2xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100 ltr text-left"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold pr-2">مدت اولیه پیمان (روز تقویمی)</label>
                  <input
                    type="number"
                    value={editingContract.duration}
                    onChange={e => setEditingContract({ ...editingContract, duration: Number(e.target.value) })}
                    className="w-full px-4 py-2.5 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-2xl text-xs font-mono font-bold text-stone-800 dark:text-stone-100"
                  />
                </div>
              </div>

              {/* Milestones Dates */}
              <div className="p-4 bg-[#faf8f4] dark:bg-stone-800/50 rounded-2xl border border-[#ece5d8] dark:border-stone-700 space-y-3">
                <h4 className="text-xs font-black text-stone-800 dark:text-stone-100">نقاط عطف زمانی و حقوقی پیمان (Milestones)</h4>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] text-stone-500 font-bold">تاریخ ابلاغ</label>
                    <ShamsiDatePicker
                      value={editingContract.issueDate || ''}
                      onChange={val => setEditingContract({ ...editingContract, issueDate: val })}
                      inputClassName="!px-2.5 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-mono !font-bold"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-stone-500 font-bold">تحویل کارگاه</label>
                    <ShamsiDatePicker
                      value={editingContract.siteDeliveryDate || ''}
                      onChange={val => setEditingContract({ ...editingContract, siteDeliveryDate: val })}
                      inputClassName="!px-2.5 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-mono !font-bold"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-stone-500 font-bold">شروع به کار</label>
                    <ShamsiDatePicker
                      value={editingContract.startDate || ''}
                      onChange={val => setEditingContract({ ...editingContract, startDate: val })}
                      inputClassName="!px-2.5 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-mono !font-bold"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-stone-500 font-bold">پایان اولیه</label>
                    <ShamsiDatePicker
                      value={editingContract.initialEndDate || ''}
                      onChange={val => setEditingContract({ ...editingContract, initialEndDate: val })}
                      inputClassName="!px-2.5 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-mono !font-bold"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-stone-500 font-bold">تحویل موقت</label>
                    <ShamsiDatePicker
                      value={editingContract.tempDeliveryDate || ''}
                      onChange={val => setEditingContract({ ...editingContract, tempDeliveryDate: val })}
                      inputClassName="!px-2.5 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-mono !font-bold"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-stone-500 font-bold">تحویل قطعی</label>
                    <ShamsiDatePicker
                      value={editingContract.finalDeliveryDate || ''}
                      onChange={val => setEditingContract({ ...editingContract, finalDeliveryDate: val })}
                      inputClassName="!px-2.5 !py-2 !bg-white dark:!bg-stone-800 !border-[#e5ded0] dark:!border-stone-700 !rounded-xl !text-xs !font-mono !font-bold"
                    />
                  </div>
                </div>
              </div>

              {/* Financial Retentions */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold">پیش‌پرداخت (٪)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editingContract.advancePaymentPercent}
                    onChange={e => setEditingContract({ ...editingContract, advancePaymentPercent: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold">استهلاک پیش‌پرداخت (٪)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editingContract.advanceRetentionPercent}
                    onChange={e => setEditingContract({ ...editingContract, advanceRetentionPercent: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold">حسن انجام کار (٪)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editingContract.goodPerformanceRetentionPercent}
                    onChange={e => setEditingContract({ ...editingContract, goodPerformanceRetentionPercent: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold">کسر بیمه پیمان (٪)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editingContract.insurancePercent}
                    onChange={e => setEditingContract({ ...editingContract, insurancePercent: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-stone-500 font-bold">مالیات و ارزش افزوده (٪)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editingContract.taxPercent}
                    onChange={e => setEditingContract({ ...editingContract, taxPercent: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-[#faf8f4] dark:bg-stone-800 border border-[#e5ded0] dark:border-stone-700 rounded-xl text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#ece5d8] dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setEditingContract(null)}
                  className="px-5 py-2.5 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 rounded-xl text-xs font-bold cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black shadow-md cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 size={16} />
                  <span>ذخیره تغییرات قرارداد</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== MODALS ===================== */}

      {/* CREATE NEW CONTRACT 4-STEP WIZARD MODAL */}
      <ContractWizardModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        selectedProjectId={selectedProjectId}
        activeProject={activeProjectObj}
        activeCurrency={activeCurrency}
        currentUser={currentUser}
        onCompleteContract={handleCompleteWizardContract}
      />

      {/* CUSTOM CONFIRMATION DIALOG MODAL */}
      {confirmDialog.isOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-900/60 backdrop-blur-sm" onClick={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}></div>
          <div className="relative w-full max-w-md bg-white rounded-[2rem] shadow-2xl overflow-hidden border border-[#ece5d8]">
            <div className="p-5 bg-[#faf8f4] border-b border-[#ece5d8] flex items-center gap-3">
              <span className={`p-2 rounded-xl flex items-center justify-center ${confirmDialog.isDanger ? 'bg-rose-50 text-rose-600' : 'bg-stone-50 text-amber-600'}`}>
                <AlertTriangle size={18} />
              </span>
              <h3 className="font-black text-stone-800 text-sm">
                {confirmDialog.title}
              </h3>
            </div>

            <div className="p-6">
              <p className="text-xs text-stone-600 font-bold leading-relaxed text-right">
                {confirmDialog.message}
              </p>
            </div>

            <div className="p-4 bg-[#faf8f4] border-t border-[#ece5d8] flex justify-end gap-2">
              <button
                onClick={confirmDialog.onConfirm}
                className={`px-5 py-2.5 text-white font-black text-xs rounded-xl shadow-md cursor-pointer transition-all ${
                  confirmDialog.isDanger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-stone-900'
                }`}
              >
                {confirmDialog.confirmText}
              </button>
              <button
                onClick={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
                className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-xs rounded-xl"
              >
                {confirmDialog.cancelText}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * ENTERPRISE CONTRACT MANAGEMENT API SPECIFICATION (V1)
 * ---------------------------------------------------
 * This module is designed to integrate with the following enterprise services:
 * 
 * 1. GET /api/contracts/:id/cbs-allocation
 *    Returns the mapping of contract amounts to CBS nodes for progress measurement.
 * 
 * 2. POST /api/contracts/:id/revisions
 *    Registers a new Amendment (الحاقیه) or Time Extension (تمدید).
 *    Integrates with: Budget Management (to update project baseline).
 * 
 * 3. GET /api/contracts/:id/warranties
 *    Retrieves bank guarantees status. 
 *    Integrates with: Finance/Accounting (for tracking performance bonds).
 * 
 * 4. GET /api/contracts/kpi/summary
 *    Returns project-wide financial metrics (Total Contracted vs. Budget).
 * 
 * 5. POST /api/contracts/:id/workflow/transition
 *    Moves the contract through enterprise approval steps (Draft -> Under Review -> Active).
 */
