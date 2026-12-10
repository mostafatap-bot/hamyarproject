import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FolderArchive,
  Search,
  Printer,
  Download,
  RefreshCw,
  ScrollText,
  CheckCircle2,
  Clock,
  AlertTriangle,
  FileText,
  Building2,
  Layers,
  Paperclip,
  SlidersHorizontal,
  TableProperties,
  LayoutGrid,
  ShieldCheck,
  Send,
  Award,
  Eye,
  Lock,
  ArrowUpDown,
  FileCheck2,
  X,
  ExternalLink,
  Activity,
} from 'lucide-react';
import { Project } from '../types';
import {
  DCC_REVIEW_CODE_LABELS,
  DccDocument,
  DccDocumentType,
  DccKpis,
  DccModule,
  DccTransmittal,
} from '../types/dcc';
import { DccService, DCC_DOCTYPE_LABELS, DCC_MODULE_LABELS } from '../services/dccService';
import { SystemAdminService } from '../services/systemAdminService';
import { NotificationService } from '../services/notificationService';
import { DccReportKind } from '../services/dccReportTemplate';
import { DccWorkflowHistoryModal } from '../components/dcc/DccWorkflowHistoryModal';
import { DccAttachmentsModal } from '../components/dcc/DccAttachmentsModal';
import { DccDocumentDetailModal } from '../src/components/dcc/DccDocumentDetailModal';
import DccOfficialPrintModal from '../src/components/dcc/DccOfficialPrintModal';
import { ShamsiDatePicker } from '../components/ShamsiDatePicker';
import { compareShamsiDates, toEnglishDigits } from '../utils/dateUtils';

type DccSectionTab = 'MDR' | 'TRANSMITTALS' | 'GOVERNANCE';
type DccSortBy = 'DATE_DESC' | 'DATE_ASC' | 'DOC_NO' | 'SLA_DESC';

export default function DccArchive() {
  const [currentUser, setCurrentUser] = useState(() => SystemAdminService.getCurrentUser());
  const isSystemAdmin = currentUser?.role === 'SYSTEM_ADMIN';

  const currentOrgName = useMemo(() => {
    if (!currentUser?.orgId) return 'مدیریت کل سامانه';
    return SystemAdminService.getOrganization(currentUser.orgId)?.name || 'سازمان کاربر';
  }, [currentUser]);

  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    return localStorage.getItem('hamyar_selected_project_id') || 'ALL';
  });
  const [visibleDocuments, setVisibleDocuments] = useState<DccDocument[]>([]);
  const [visibleTransmittals, setVisibleTransmittals] = useState<DccTransmittal[]>([]);
  const [unreadRecordIds, setUnreadRecordIds] = useState<Set<string>>(new Set());
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(() =>
    new Date().toLocaleTimeString('fa-IR'),
  );

  const [activeSection, setActiveSection] = useState<DccSectionTab>('MDR');
  const [viewMode, setViewMode] = useState<'TABLE' | 'GRID'>('TABLE');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  // Filters & Sorting
  const [moduleFilter, setModuleFilter] = useState<DccModule | 'ALL'>('ALL');
  const [docTypeFilter, setDocTypeFilter] = useState<DccDocumentType | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [disciplineFilter, setDisciplineFilter] = useState<string>('ALL');
  const [startDateFilter, setStartDateFilter] = useState<string>('');
  const [endDateFilter, setEndDateFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [transmittalSearch, setTransmittalSearch] = useState<string>('');
  const [hasAttachmentOnly, setHasAttachmentOnly] = useState<boolean>(false);
  const [onlyIfcApproved, setOnlyIfcApproved] = useState<boolean>(false);
  const [onlyOverdueSla, setOnlyOverdueSla] = useState<boolean>(false);
  const [hideSuperseded, setHideSuperseded] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<DccSortBy>('DATE_DESC');
  const [isFiltersExpanded, setIsFiltersExpanded] = useState<boolean>(false);

  // Read-only Inspection & Print Modals
  const [detailDoc, setDetailDoc] = useState<DccDocument | null>(null);
  const [historyDoc, setHistoryDoc] = useState<DccDocument | null>(null);
  const [attachmentDoc, setAttachmentDoc] = useState<DccDocument | null>(null);
  const [printState, setPrintState] = useState<{
    isOpen: boolean;
    kind: DccReportKind;
    docId?: string;
    trnId?: string;
  }>({
    isOpen: false,
    kind: 'MDR_REGISTER',
  });

  const accessibleProjects = useMemo(
    () => projects.filter((p) => SystemAdminService.canUserAccessProject(p.id, currentUser)),
    [projects, currentUser],
  );

  const selectedProjectObj = useMemo(() => {
    if (selectedProjectId === 'ALL') return accessibleProjects[0];
    return accessibleProjects.find((p) => String(p.id) === String(selectedProjectId));
  }, [accessibleProjects, selectedProjectId]);

  const loadData = useCallback(() => {
    setIsRefreshing(true);
    try {
      const projList = DccService.getProjects();
      setProjects(projList);

      const user = SystemAdminService.getCurrentUser();
      setCurrentUser((prev) =>
        prev?.id === user?.id && prev?.orgId === user?.orgId && prev?.role === user?.role
          ? prev
          : user,
      );
      const userAccessibleList = projList.filter((p) =>
        SystemAdminService.canUserAccessProject(p.id, user),
      );

      let effectiveProjectId = selectedProjectId;
      if (
        effectiveProjectId !== 'ALL' &&
        !userAccessibleList.some((p) => String(p.id) === String(effectiveProjectId))
      ) {
        effectiveProjectId = 'ALL';
        setSelectedProjectId('ALL');
      }

      // Strict Organization Confidentiality Wall enforced by DccService
      const docs = DccService.getVisibleDocuments(effectiveProjectId, user);
      const trns = DccService.getVisibleTransmittals(effectiveProjectId, user, docs);

      setVisibleDocuments(docs);
      setVisibleTransmittals(trns);
      setLastSyncedAt(new Date().toLocaleTimeString('fa-IR'));

      if (user?.id) {
        setUnreadRecordIds(NotificationService.getUnreadRecordIds(user.id));
      }
    } catch (err) {
      console.error('[DccArchive] Error loading visible DCC data:', err);
    } finally {
      setTimeout(() => setIsRefreshing(false), 200);
    }
  }, [selectedProjectId]);

  // Synchronize selectedProjectId when another module switches active project
  useEffect(() => {
    const handleProjectChanged = (e: Event) => {
      const customEv = e as CustomEvent<{ projectId?: string }>;
      const nextProjId =
        customEv?.detail?.projectId || localStorage.getItem('hamyar_selected_project_id');
      if (!nextProjId) return;
      const user = SystemAdminService.getCurrentUser();
      const projList = DccService.getProjects();
      const canAccess = projList.some(
        (p) =>
          String(p.id) === String(nextProjId) &&
          SystemAdminService.canUserAccessProject(p.id, user),
      );
      if (canAccess) {
        setSelectedProjectId(String(nextProjId));
      }
    };
    window.addEventListener('project-changed', handleProjectChanged);
    return () => window.removeEventListener('project-changed', handleProjectChanged);
  }, []);

  useEffect(() => {
    loadData();
    const handleUpdate = () => loadData();
    const events = [
      'dcc-documents-updated',
      'drawings-updated',
      'storage',
      'notification-updated',
      'project-changed',
      'hamyar_remote_sync_completed',
      'statements-updated',
      'cbs-statements-updated',
      'qc-updated',
      'hse-records-updated',
      'permits-updated',
      'planning-reports-updated',
      'delay-claims-updated',
      'loss-claims-updated',
      'letters-updated',
      'meetings-updated',
      'daily-reports-updated',
      'materials-updated',
      'hamyar-materials-extra-updated',
      'minutes-updated',
      'estimates-updated',
      'variations-updated',
      'adjustments-updated',
      'user-changed',
      'users-updated',
      'organizations-updated',
      'projects-updated',
      'access-updated',
      'focus',
    ];
    events.forEach((ev) => window.addEventListener(ev, handleUpdate));
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, handleUpdate));
    };
  }, [loadData]);

  // Keep open inspection modals reactive to live edits or deletions in visibleDocuments
  useEffect(() => {
    setDetailDoc((prev) => {
      if (!prev) return null;
      return visibleDocuments.find((d) => d.id === prev.id) || null;
    });
    setHistoryDoc((prev) => {
      if (!prev) return null;
      return visibleDocuments.find((d) => d.id === prev.id) || null;
    });
    setAttachmentDoc((prev) => {
      if (!prev) return null;
      return visibleDocuments.find((d) => d.id === prev.id) || null;
    });
  }, [visibleDocuments]);

  // Direct jump to origin module for editing/workflow actions
  const handleNavigateToOrigin = useCallback((doc: DccDocument) => {
    const target = DccService.resolveOriginModuleTarget(doc);
    if (doc.projectId) {
      localStorage.setItem('hamyar_selected_project_id', String(doc.projectId));
      window.dispatchEvent(
        new CustomEvent('project-changed', { detail: { projectId: String(doc.projectId) } }),
      );
    }
    const newUrl = `${window.location.pathname}?tab=${target.subTab}&recordId=${target.recordId}&projectId=${doc.projectId || ''}`;
    window.history.pushState({}, '', newUrl);
    window.dispatchEvent(new CustomEvent('hamyar_navigate', { detail: target.mainTab }));
    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('hamyar-focus-record', {
          detail: { recordId: target.recordId, module: doc.module },
        }),
      );
    }, 150);
  }, []);

  // URL deep-link support (?tab=transmittals|governance&recordId=...&projectId=...)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tabParam = (params.get('tab') || '').toLowerCase();
      const projParam = params.get('projectId');
      const recParam = params.get('recordId');

      if (projParam && accessibleProjects.some((p) => String(p.id) === String(projParam))) {
        setSelectedProjectId(projParam);
      }
      if (tabParam === 'transmittals') setActiveSection('TRANSMITTALS');
      else if (tabParam === 'governance' || tabParam === 'sla') setActiveSection('GOVERNANCE');

      if (recParam && visibleDocuments.length > 0) {
        const found = visibleDocuments.find(
          (d) =>
            String(d.id) === String(recParam) ||
            String(d.rawItem?.id || '') === String(recParam) ||
            String(d.documentNumber) === String(recParam),
        );
        if (found) {
          setDetailDoc(found);
          if (currentUser?.id) {
            NotificationService.markRecordAsRead(recParam, currentUser.id);
          }
        }
      }
    } catch {
      // ignore invalid URL params
    }
  }, [visibleDocuments, accessibleProjects, currentUser]);

  const markDocRead = (doc: DccDocument) => {
    if (!currentUser?.id) return;
    const rawId = String(doc.rawItem?.id || '').trim();
    const candidates = [String(doc.id), rawId, String(doc.documentNumber)].filter(Boolean);
    let touched = false;
    candidates.forEach((cid) => {
      if (unreadRecordIds.has(cid)) {
        NotificationService.markRecordAsRead(cid, currentUser.id);
        touched = true;
      }
    });
    if (touched) {
      setUnreadRecordIds((prev) => {
        const next = new Set(prev);
        candidates.forEach((cid) => next.delete(cid));
        return next;
      });
    }
  };

  const isDocUnread = (doc: DccDocument): boolean => {
    const rawId = String(doc.rawItem?.id || '').trim();
    return (
      unreadRecordIds.has(String(doc.id)) ||
      (rawId ? unreadRecordIds.has(rawId) : false) ||
      unreadRecordIds.has(String(doc.documentNumber))
    );
  };

  const availableDisciplines = useMemo(() => {
    const set = new Set<string>();
    visibleDocuments.forEach((d) => {
      if (d.discipline) set.add(d.discipline);
    });
    return Array.from(set);
  }, [visibleDocuments]);

  const filteredDocuments = useMemo(() => {
    const q = toEnglishDigits(searchQuery.trim().toLowerCase());
    const result = visibleDocuments.filter((doc) => {
      if (moduleFilter !== 'ALL' && doc.module !== moduleFilter) return false;
      if (docTypeFilter !== 'ALL' && doc.documentType !== docTypeFilter) return false;
      if (disciplineFilter !== 'ALL' && doc.discipline !== disciplineFilter) return false;

      if (statusFilter !== 'ALL') {
        const st = String(doc.status).toUpperCase();
        if (
          statusFilter === 'APPROVED' &&
          !(st.includes('APPROV') || st === 'PASS' || st === 'VALID' || st === 'VERIFIED' || st === 'CLOSED')
        ) {
          return false;
        }
        if (
          statusFilter === 'IN_REVIEW' &&
          !(
            st.includes('REVIEW') ||
            st.includes('PENDING') ||
            st.includes('SENT') ||
            st === 'RECTIFIED_PENDING_INSPECTION' ||
            st === 'EXPIRING_SOON'
          )
        ) {
          return false;
        }
        if (
          statusFilter === 'REJECTED' &&
          !(st.includes('REJECT') || st === 'FAIL' || st === 'OPEN' || st === 'EXPIRED')
        ) {
          return false;
        }
        if (statusFilter === 'DRAFT' && !st.includes('DRAFT')) return false;
        if (statusFilter === 'SUPERSEDED' && !doc.isSuperseded) return false;
      }

      if (hasAttachmentOnly && (!doc.attachments || doc.attachments.length === 0)) return false;
      if (onlyIfcApproved && !doc.isIfcApproved) return false;
      if (onlyOverdueSla && !doc.isOverdueSla) return false;
      if (hideSuperseded && doc.isSuperseded) return false;

      if (startDateFilter && doc.documentDate && compareShamsiDates(doc.documentDate, startDateFilter) < 0) {
        return false;
      }
      if (endDateFilter && doc.documentDate && compareShamsiDates(doc.documentDate, endDateFilter) > 0) {
        return false;
      }

      if (q) {
        const haystack = [
          doc.documentNumber,
          doc.title,
          doc.authorName,
          doc.contractorName,
          doc.consultantName,
          doc.employerName,
          doc.discipline,
          doc.wbsCode,
          doc.wbsTitle,
          doc.transmittalNumber,
          doc.description,
          ...(doc.tags || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!toEnglishDigits(haystack).includes(q)) return false;
      }
      return true;
    });

    return result.sort((a, b) => {
      if (sortBy === 'DATE_ASC') return compareShamsiDates(a.documentDate || '', b.documentDate || '');
      if (sortBy === 'DOC_NO') return (a.documentNumber || '').localeCompare(b.documentNumber || '');
      if (sortBy === 'SLA_DESC') return (b.elapsedReviewDays ?? -1) - (a.elapsedReviewDays ?? -1);
      return compareShamsiDates(b.documentDate || '', a.documentDate || '');
    });
  }, [
    visibleDocuments,
    moduleFilter,
    docTypeFilter,
    disciplineFilter,
    statusFilter,
    hasAttachmentOnly,
    onlyIfcApproved,
    onlyOverdueSla,
    hideSuperseded,
    startDateFilter,
    endDateFilter,
    searchQuery,
    sortBy,
  ]);

  const filteredTransmittals = useMemo(() => {
    const q = toEnglishDigits(transmittalSearch.trim().toLowerCase());
    if (!q) return visibleTransmittals;
    return visibleTransmittals.filter((tr) => {
      const hay = [
        tr.transmittalNumber,
        tr.title,
        tr.senderOrg,
        tr.receiverOrg,
        tr.wbsCode,
        ...(tr.documentNumbers || []),
        tr.consultantComment,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return toEnglishDigits(hay).includes(q);
    });
  }, [visibleTransmittals, transmittalSearch]);

  const kpis: DccKpis = useMemo(
    () => DccService.getKpis(visibleDocuments, selectedProjectId, visibleTransmittals),
    [visibleDocuments, selectedProjectId, visibleTransmittals],
  );

  const overdueSlaDocs = useMemo(
    () =>
      visibleDocuments
        .filter((d) => d.isOverdueSla)
        .sort((a, b) => (b.elapsedReviewDays || 0) - (a.elapsedReviewDays || 0)),
    [visibleDocuments],
  );

  const asBuiltDocs = useMemo(
    () => visibleDocuments.filter((d) => d.documentType === 'AS_BUILT' || d.documentType === 'SHOP_DRAWING'),
    [visibleDocuments],
  );

  // WBS Document Coverage Matrix for Article 39 Handover Readiness
  const wbsCoverageRows = useMemo(() => {
    const map = new Map<
      string,
      {
        wbsCode: string;
        wbsTitle: string;
        totalDocs: number;
        shopDrawings: number;
        asBuiltDrawings: number;
        labTests: number;
        rfis: number;
        openNcrs: number;
        closedNcrs: number;
      }
    >();

    visibleDocuments.forEach((doc) => {
      if (doc.isSuperseded) return;
      const code = (doc.wbsCode || '').trim() || 'GENERAL';
      const title =
        (doc.wbsTitle || '').trim() ||
        (code === 'GENERAL' ? 'اسناد عمومی و کل پروژه' : `فعالیت ${code}`);
      const existing = map.get(code) || {
        wbsCode: code,
        wbsTitle: title,
        totalDocs: 0,
        shopDrawings: 0,
        asBuiltDrawings: 0,
        labTests: 0,
        rfis: 0,
        openNcrs: 0,
        closedNcrs: 0,
      };

      existing.totalDocs += 1;
      if (doc.documentType === 'SHOP_DRAWING') existing.shopDrawings += 1;
      if (doc.documentType === 'AS_BUILT') existing.asBuiltDrawings += 1;
      if (doc.documentType === 'LAB_TEST') existing.labTests += 1;
      if (doc.documentType === 'RFI') existing.rfis += 1;
      if (doc.documentType === 'NCR' || doc.documentType === 'HSE_NCR_SWO') {
        const isClosed = ['APPROV', 'CLOSED', 'VERIFIED'].some((x) =>
          String(doc.status).toUpperCase().includes(x),
        );
        if (isClosed) existing.closedNcrs += 1;
        else existing.openNcrs += 1;
      }

      map.set(code, existing);
    });

    return Array.from(map.values()).sort((a, b) => {
      if (a.wbsCode === 'GENERAL') return 1;
      if (b.wbsCode === 'GENERAL') return -1;
      return a.wbsCode.localeCompare(b.wbsCode);
    });
  }, [visibleDocuments]);

  const hasActiveFilters = Boolean(
    moduleFilter !== 'ALL' ||
      docTypeFilter !== 'ALL' ||
      statusFilter !== 'ALL' ||
      disciplineFilter !== 'ALL' ||
      startDateFilter ||
      endDateFilter ||
      searchQuery.trim() ||
      hasAttachmentOnly ||
      onlyIfcApproved ||
      onlyOverdueSla ||
      hideSuperseded,
  );

  const activeFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (moduleFilter !== 'ALL') parts.push(`بخش: ${DCC_MODULE_LABELS[moduleFilter]}`);
    if (docTypeFilter !== 'ALL') parts.push(`نوع: ${DCC_DOCTYPE_LABELS[docTypeFilter]}`);
    if (disciplineFilter !== 'ALL') parts.push(`دیسیپلین: ${disciplineFilter}`);
    if (statusFilter !== 'ALL') parts.push(`وضعیت: ${statusFilter}`);
    if (onlyIfcApproved) parts.push('فقط IFC');
    if (onlyOverdueSla) parts.push('تاخیر ماده ۲۰');
    if (startDateFilter || endDateFilter) parts.push(`بازه: ${startDateFilter || '...'} تا ${endDateFilter || '...'}`);
    if (searchQuery.trim()) parts.push(`جستجو: «${searchQuery.trim()}»`);
    return parts.join(' | ');
  }, [
    moduleFilter,
    docTypeFilter,
    disciplineFilter,
    statusFilter,
    onlyIfcApproved,
    onlyOverdueSla,
    startDateFilter,
    endDateFilter,
    searchQuery,
  ]);

  const resetAllFilters = () => {
    setModuleFilter('ALL');
    setDocTypeFilter('ALL');
    setStatusFilter('ALL');
    setDisciplineFilter('ALL');
    setStartDateFilter('');
    setEndDateFilter('');
    setSearchQuery('');
    setHasAttachmentOnly(false);
    setOnlyIfcApproved(false);
    setOnlyOverdueSla(false);
    setHideSuperseded(false);
  };

  return (
    <div className="space-y-5 animate-fadeIn pb-10" dir="rtl">
      {/* Header Banner */}
      <header className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-stone-900 dark:bg-amber-500 text-amber-400 dark:text-stone-950 flex items-center justify-center shrink-0 shadow-xs">
              <FolderArchive size={24} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-lg sm:text-xl font-black text-stone-900 dark:text-white tracking-tight">
                  مرکز کنترل مدارک و بایگانی مهندسی (DCC)
                </h1>
                <span className="inline-flex items-center gap-1 text-[11px] font-black px-2.5 py-0.5 rounded-lg bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-amber-300 border border-stone-200 dark:border-slate-700">
                  <Lock size={12} />
                  فقط‌خواندنی (Read-Only EDMS)
                </span>
                <span
                  className="inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 tabular-nums"
                  title="پایش لحظه‌ای تغییرات تمام ماژول‌ها"
                >
                  <Activity size={12} className="animate-pulse" />
                  همگام‌سازی خودکار: {lastSyncedAt}
                </span>
              </div>
              <p className="text-xs text-stone-500 dark:text-slate-400 font-medium mt-1">
                دسترسی مجاز سازمانی:{' '}
                <strong className="text-stone-800 dark:text-slate-200">{currentOrgName}</strong>
                {isSystemAdmin
                  ? ' (مشاهده جامع مدیرکل سامانه)'
                  : ' · اسناد داخلی و پیش‌نویس سایر سازمان‌ها تا پیش از ارسال رسمی محرمانه می‌مانند'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={selectedProjectId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedProjectId(val);
                if (val !== 'ALL') {
                  localStorage.setItem('hamyar_selected_project_id', val);
                  window.dispatchEvent(
                    new CustomEvent('project-changed', { detail: { projectId: val } }),
                  );
                }
              }}
              className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-black text-stone-900 dark:text-white outline-none focus:border-amber-500"
            >
              <option value="ALL">همه پروژه‌های مجاز ({accessibleProjects.length.toLocaleString('fa-IR')})</option>
              {accessibleProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={loadData}
              className="px-3 py-2 rounded-xl bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              title="به‌روزرسانی لحظه‌ای"
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
              بروزرسانی
            </button>

            <button
              type="button"
              onClick={() =>
                DccService.exportMdrCsv(
                  hasActiveFilters ? filteredDocuments : visibleDocuments,
                  selectedProjectObj?.title || 'All_Projects',
                )
              }
              className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-black flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download size={14} />
              خروجی اکسل MDR
            </button>

            <button
              type="button"
              onClick={() =>
                setPrintState({
                  isOpen: true,
                  kind:
                    activeSection === 'TRANSMITTALS'
                      ? 'TRANSMITTAL_REGISTER'
                      : activeSection === 'GOVERNANCE'
                      ? 'SLA_DELAY_REPORT'
                      : 'MDR_REGISTER',
                })
              }
              className="px-3.5 py-2 rounded-xl bg-stone-900 dark:bg-amber-500 hover:bg-stone-800 dark:hover:bg-amber-400 text-white dark:text-stone-950 text-xs font-black flex items-center gap-1.5 whitespace-nowrap shadow-xs cursor-pointer"
            >
              <Printer size={14} />
              چاپ گزارش رسمی DCC
            </button>
          </div>
        </div>

        {/* Strict Read-Only Policy Strip */}
        <div className="px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200/80 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600 dark:text-slate-300 font-bold">
          <div className="flex items-center gap-2">
            <ShieldCheck size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              ثبت، ویرایش، حذف و ارسال اسناد صرفاً از طریق ماژول‌های تخصصی (دفتر فنی، QC، HSE، برنامه‌ریزی، مکاتبات و قراردادها) انجام می‌شود و هر تغییر یا گردش بین‌سازمانی به‌صورت آنی در اینجا منعکس می‌گردد.
            </span>
          </div>
          <span className="tabular-nums text-stone-500 dark:text-slate-400 font-black">
            نزد پیمانکار: {(kpis.contractorCourtCount || 0).toLocaleString('fa-IR')} · نزد مشاور:{' '}
            {(kpis.consultantCourtCount || 0).toLocaleString('fa-IR')} · نزد کارفرما:{' '}
            {(kpis.employerCourtCount || 0).toLocaleString('fa-IR')}
          </span>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-stone-100 dark:border-slate-800">
          {[
            {
              id: 'MDR' as DccSectionTab,
              label: `دفتر جامع اسناد (MDR) — ${visibleDocuments.length.toLocaleString('fa-IR')}`,
              icon: <Layers size={15} />,
            },
            {
              id: 'TRANSMITTALS' as DccSectionTab,
              label: `برگه‌های ارسال بین‌سازمانی (Transmittals) — ${visibleTransmittals.length.toLocaleString('fa-IR')}`,
              icon: <Send size={15} />,
            },
            {
              id: 'GOVERNANCE' as DccSectionTab,
              label: `پایش ماده ۲۰ (تاخیرات مشاور) و ماده ۳۹ (تحویل موقت)`,
              icon: <Award size={15} />,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id)}
              className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeSection === tab.id
                  ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 shadow-xs'
                  : 'bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 hover:bg-stone-200 dark:hover:bg-slate-700'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {/* Top KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-slate-400">
            <span>اسناد قابل رویت سازمان</span>
            <FileText size={16} className="text-stone-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-stone-900 dark:text-white tabular-nums">
              {kpis.totalCount.toLocaleString('fa-IR')}
            </span>
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
              {kpis.attachmentsCount.toLocaleString('fa-IR')} فایل پیوست
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-slate-400">
            <span>معتبر جهت اجرا (IFC / مصوب)</span>
            <FileCheck2 size={16} className="text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
              {kpis.ifcCount.toLocaleString('fa-IR')}
            </span>
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
              {kpis.supersededCount.toLocaleString('fa-IR')} ویرایش منسوخ
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-slate-400">
            <span>در گردش بررسی و تاخیر ماده ۲۰</span>
            <Clock
              size={16}
              className={
                kpis.overdueSlaCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
              }
            />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-stone-900 dark:text-white tabular-nums">
              {kpis.pendingCount.toLocaleString('fa-IR')}
            </span>
            <span
              className={`text-[11px] font-black tabular-nums ${
                kpis.overdueSlaCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {kpis.overdueSlaCount > 0
                ? `${kpis.overdueSlaCount.toLocaleString('fa-IR')} مورد تاخیر > ۱۴ روز`
                : 'بدون تاخیر ماده ۲۰'}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-slate-400">
            <span>آمادگی تحویل موقت (ماده ۳۹)</span>
            <Award size={16} className="text-sky-600 dark:text-sky-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-sky-700 dark:text-sky-400 tabular-nums">
              {kpis.asBuiltReadinessPercent.toLocaleString('fa-IR')}٪
            </span>
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
              {kpis.transmittalsCount.toLocaleString('fa-IR')} برگه ارسال
            </span>
          </div>
        </div>
      </section>

      {/* SECTION 1: MASTER DOCUMENT REGISTER */}
      {activeSection === 'MDR' && (
        <div className="space-y-4">
          {/* Search & Filter Panel */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[240px]">
                <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجو در شماره سند، عنوان، WBS، شماره Transmittal، پیمانکار یا توضیحات..."
                  className="w-full pr-9 pl-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500"
                />
              </div>

              <select
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value as DccModule | 'ALL')}
                className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none"
              >
                {(Object.keys(DCC_MODULE_LABELS) as DccModule[]).map((mKey) => (
                  <option key={mKey} value={mKey}>
                    {DCC_MODULE_LABELS[mKey]}
                    {mKey !== 'ALL' && kpis.moduleDistribution[mKey]
                      ? ` (${kpis.moduleDistribution[mKey]!.toLocaleString('fa-IR')})`
                      : ''}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none"
              >
                <option value="ALL">همه وضعیت‌های گردش کار</option>
                <option value="APPROVED">تصویب / تاییدشده</option>
                <option value="IN_REVIEW">در گردش بررسی</option>
                <option value="DRAFT">پیش‌نویس</option>
                <option value="REJECTED">رد / نیازمند اصلاح / باز</option>
                <option value="SUPERSEDED">ویرایش‌های منسوخ</option>
              </select>

              <div className="flex items-center gap-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5">
                <ArrowUpDown size={13} className="text-stone-400" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as DccSortBy)}
                  className="bg-transparent text-xs font-bold text-stone-800 dark:text-slate-100 outline-none"
                >
                  <option value="DATE_DESC">جدیدترین تاریخ</option>
                  <option value="DATE_ASC">قدیمی‌ترین تاریخ</option>
                  <option value="DOC_NO">شماره سند</option>
                  <option value="SLA_DESC">طولانی‌ترین توقف ماده ۲۰</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => setIsFiltersExpanded((v) => !v)}
                className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  isFiltersExpanded || hasActiveFilters
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                    : 'bg-stone-50 dark:bg-slate-800 border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200'
                }`}
              >
                <SlidersHorizontal size={14} />
                فیلتر پیشرفته
              </button>

              <div className="flex items-center rounded-xl border border-stone-200 dark:border-slate-700 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setViewMode('TABLE')}
                  className={`p-2 cursor-pointer ${
                    viewMode === 'TABLE'
                      ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950'
                      : 'bg-white dark:bg-slate-800 text-stone-500 dark:text-slate-400'
                  }`}
                  title="نمای جدولی"
                >
                  <TableProperties size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('GRID')}
                  className={`p-2 cursor-pointer ${
                    viewMode === 'GRID'
                      ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950'
                      : 'bg-white dark:bg-slate-800 text-stone-500 dark:text-slate-400'
                  }`}
                  title="نمای کارتی"
                >
                  <LayoutGrid size={15} />
                </button>
              </div>
            </div>

            {isFiltersExpanded && (
              <div className="pt-3 border-t border-stone-100 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-bold text-stone-500 dark:text-slate-400 mb-1">
                      نوع مدرک
                    </label>
                    <select
                      value={docTypeFilter}
                      onChange={(e) => setDocTypeFilter(e.target.value as DccDocumentType | 'ALL')}
                      className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-bold text-stone-900 dark:text-white outline-none"
                    >
                      <option value="ALL">همه انواع مدرک</option>
                      {(Object.keys(DCC_DOCTYPE_LABELS) as DccDocumentType[]).map((dt) => (
                        <option key={dt} value={dt}>
                          {DCC_DOCTYPE_LABELS[dt]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-stone-500 dark:text-slate-400 mb-1">
                      دیسیپلین تخصصی
                    </label>
                    <select
                      value={disciplineFilter}
                      onChange={(e) => setDisciplineFilter(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-bold text-stone-900 dark:text-white outline-none"
                    >
                      <option value="ALL">همه دیسیپلین‌ها</option>
                      {availableDisciplines.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <ShamsiDatePicker
                      label="از تاریخ (شمسی)"
                      value={startDateFilter}
                      onChange={setStartDateFilter}
                    />
                  </div>
                  <div>
                    <ShamsiDatePicker
                      label="تا تاریخ (شمسی)"
                      value={endDateFilter}
                      onChange={setEndDateFilter}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-1.5 font-bold text-stone-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hasAttachmentOnly}
                        onChange={(e) => setHasAttachmentOnly(e.target.checked)}
                        className="accent-amber-500 w-3.5 h-3.5"
                      />
                      فقط دارای فایل پیوست
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlyIfcApproved}
                        onChange={(e) => setOnlyIfcApproved(e.target.checked)}
                        className="accent-emerald-600 w-3.5 h-3.5"
                      />
                      فقط معتبر جهت اجرا (IFC)
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-bold text-rose-700 dark:text-rose-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlyOverdueSla}
                        onChange={(e) => setOnlyOverdueSla(e.target.checked)}
                        className="accent-rose-600 w-3.5 h-3.5"
                      />
                      فقط دارای تاخیر ماده ۲۰
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-bold text-stone-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hideSuperseded}
                        onChange={(e) => setHideSuperseded(e.target.checked)}
                        className="accent-amber-500 w-3.5 h-3.5"
                      />
                      عدم نمایش ویرایش‌های منسوخ
                    </label>
                  </div>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="text-rose-600 dark:text-rose-400 font-black text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <X size={13} />
                      پاک کردن فیلترها
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-slate-400">
              <span className="tabular-nums">
                نمایش {filteredDocuments.length.toLocaleString('fa-IR')} سند از مجموع{' '}
                {visibleDocuments.length.toLocaleString('fa-IR')} سند مجاز سازمان
              </span>
              {activeFiltersSummary && (
                <span className="truncate max-w-xl text-amber-700 dark:text-amber-400">
                  {activeFiltersSummary}
                </span>
              )}
            </div>
          </div>

          {/* Documents List (TABLE or GRID) */}
          {filteredDocuments.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 py-16 px-4 text-center space-y-2.5">
              <FolderArchive size={32} className="mx-auto text-stone-300 dark:text-slate-600" />
              <div className="text-sm font-black text-stone-700 dark:text-slate-200">
                مدرکی با شرایط جستجو یا سطح دسترسی سازمان شما یافت نشد
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="px-4 py-1.5 rounded-xl bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 text-xs font-black cursor-pointer"
                >
                  بازنشانی فیلترها
                </button>
              )}
            </div>
          ) : viewMode === 'TABLE' ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-stone-50 dark:bg-slate-800/80 border-b border-stone-200 dark:border-slate-800 text-[11px] font-black text-stone-600 dark:text-slate-300">
                      <th className="py-3 px-3 whitespace-nowrap">شماره سند و ویرایش</th>
                      <th className="py-3 px-3">عنوان و مشخصات مدرک</th>
                      <th className="py-3 px-3 whitespace-nowrap">پروژه / بخش</th>
                      <th className="py-3 px-3 whitespace-nowrap">دیسیپلین / WBS</th>
                      <th className="py-3 px-3 whitespace-nowrap">تاریخ و ثبت‌کننده</th>
                      <th className="py-3 px-3 whitespace-nowrap">وضعیت و پایش ماده ۲۰</th>
                      <th className="py-3 px-3 text-center whitespace-nowrap">مشاهده، چاپ و منشأ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                    {filteredDocuments.map((doc) => {
                      const unread = isDocUnread(doc);
                      return (
                        <tr
                          key={doc.id}
                          className={`transition-colors ${
                            doc.isSuperseded
                              ? 'bg-stone-50/70 dark:bg-slate-900/40 opacity-75'
                              : 'hover:bg-stone-50/90 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {unread && (
                                <span
                                  className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                                  title="سند جدید یا خوانده‌نشده"
                                />
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  markDocRead(doc);
                                  setDetailDoc(doc);
                                }}
                                className="font-mono font-black text-stone-900 dark:text-white hover:text-amber-600 dark:hover:text-amber-400 tabular-nums cursor-pointer"
                              >
                                {doc.documentNumber}
                              </button>
                            </div>
                            <div className="mt-1 flex items-center gap-1 text-[10px] font-bold">
                              <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 font-mono">
                                {doc.revision || 'Rev 00'}
                              </span>
                              {doc.isIfcApproved && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-black">
                                  IFC
                                </span>
                              )}
                              {doc.isSuperseded && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400">
                                  منسوخ
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-3 align-top max-w-xs">
                            <button
                              type="button"
                              onClick={() => {
                                markDocRead(doc);
                                setDetailDoc(doc);
                              }}
                              className="text-right font-black text-stone-900 dark:text-slate-100 hover:text-amber-700 dark:hover:text-amber-400 leading-snug cursor-pointer"
                            >
                              {doc.title}
                            </button>
                            <div className="mt-0.5 text-[11px] text-stone-500 dark:text-slate-400">
                              {doc.documentTypeLabel}
                              {doc.transmittalNumber && (
                                <span className="font-mono text-amber-700 dark:text-amber-400 mr-2">
                                  · {doc.transmittalNumber}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <div className="font-bold text-stone-800 dark:text-slate-200">
                              {doc.projectName}
                            </div>
                            <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                              {doc.moduleLabel}
                            </div>
                          </td>

                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <div className="font-bold text-stone-700 dark:text-slate-300">{doc.discipline}</div>
                            {doc.wbsCode && (
                              <div className="font-mono text-[10px] text-stone-500 dark:text-slate-400 mt-0.5">
                                WBS: {doc.wbsCode}
                              </div>
                            )}
                            {doc.reviewCode && doc.reviewCode !== 'PENDING_REVIEW' && (
                              <div className="text-[10px] font-black text-emerald-700 dark:text-emerald-400 mt-0.5">
                                {DCC_REVIEW_CODE_LABELS[doc.reviewCode]}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <div className="font-mono font-bold text-stone-800 dark:text-slate-200 tabular-nums">
                              {doc.documentDate}
                            </div>
                            <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 truncate max-w-[150px]">
                              {doc.authorName}
                            </div>
                          </td>

                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-lg border text-[10px] font-black ${doc.statusBadgeColor}`}
                            >
                              {doc.statusLabel}
                            </span>
                            {doc.elapsedReviewDays !== undefined && (
                              <div
                                className={`mt-1 text-[10px] font-bold tabular-nums flex items-center gap-1 ${
                                  doc.isOverdueSla
                                    ? 'text-rose-600 dark:text-rose-400 font-black'
                                    : 'text-stone-500 dark:text-slate-400'
                                }`}
                              >
                                {doc.isOverdueSla && <AlertTriangle size={11} />}
                                {doc.elapsedReviewDays.toLocaleString('fa-IR')} روز نزد ناظر/کارفرما
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  markDocRead(doc);
                                  setDetailDoc(doc);
                                }}
                                className="p-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 cursor-pointer"
                                title="مشاهده شناسنامه کامل"
                              >
                                <Eye size={14} />
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  markDocRead(doc);
                                  setAttachmentDoc(doc);
                                }}
                                className="px-2 py-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                                title="پیوست‌ها"
                              >
                                <Paperclip size={13} />
                                {(doc.attachments?.length || 0) > 0 && (
                                  <span className="text-[10px] font-black tabular-nums">
                                    {doc.attachments.length}
                                  </span>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  markDocRead(doc);
                                  setHistoryDoc(doc);
                                }}
                                className="p-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 cursor-pointer"
                                title="تاریخچه گردش کار"
                              >
                                <ScrollText size={14} />
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  markDocRead(doc);
                                  handleNavigateToOrigin(doc);
                                }}
                                className="p-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 cursor-pointer"
                                title="باز کردن در بخش منشأ جهت اقدام یا ویرایش"
                              >
                                <ExternalLink size={14} />
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  markDocRead(doc);
                                  setPrintState({
                                    isOpen: true,
                                    kind: 'SINGLE_DOCUMENT',
                                    docId: doc.id,
                                  });
                                }}
                                className="p-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 cursor-pointer"
                                title="چاپ شناسنامه مدرک"
                              >
                                <Printer size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredDocuments.map((doc) => {
                const unread = isDocUnread(doc);
                return (
                  <div
                    key={doc.id}
                    className={`bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 p-4 shadow-xs flex flex-col justify-between gap-3 ${
                      doc.isSuperseded ? 'opacity-75' : ''
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-mono text-xs font-black text-amber-700 dark:text-amber-400">
                          {unread && <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />}
                          {doc.documentNumber}
                        </div>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300">
                          {doc.revision}
                        </span>
                      </div>
                      <h3 className="text-sm font-black text-stone-900 dark:text-white leading-snug line-clamp-2">
                        {doc.title}
                      </h3>
                      <div className="text-[11px] text-stone-500 dark:text-slate-400 flex flex-wrap gap-x-2 gap-y-0.5">
                        <span>{doc.moduleLabel}</span>
                        <span>·</span>
                        <span>{doc.documentTypeLabel}</span>
                        <span>·</span>
                        <span className="tabular-nums">{doc.documentDate}</span>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-stone-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-lg border text-[10px] font-black ${doc.statusBadgeColor}`}
                      >
                        {doc.statusLabel}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            markDocRead(doc);
                            setDetailDoc(doc);
                          }}
                          className="p-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 cursor-pointer"
                          title="مشاهده جزئیات"
                        >
                          <Eye size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            markDocRead(doc);
                            setHistoryDoc(doc);
                          }}
                          className="p-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 cursor-pointer"
                          title="گردش کار"
                        >
                          <ScrollText size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            markDocRead(doc);
                            handleNavigateToOrigin(doc);
                          }}
                          className="p-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 cursor-pointer"
                          title="باز کردن در بخش منشأ"
                        >
                          <ExternalLink size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            markDocRead(doc);
                            setPrintState({ isOpen: true, kind: 'SINGLE_DOCUMENT', docId: doc.id });
                          }}
                          className="p-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 cursor-pointer"
                          title="چاپ"
                        >
                          <Printer size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: AUTO-GENERATED INTER-ORGANIZATIONAL TRANSMITTALS */}
      {activeSection === 'TRANSMITTALS' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={transmittalSearch}
                onChange={(e) => setTransmittalSearch(e.target.value)}
                placeholder="جستجو بر اساس شماره ترانسمیتال، سازمان فرستنده/گیرنده یا شماره سند منضم..."
                className="w-full pr-9 pl-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500"
              />
            </div>
            <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              برگه‌های ارسال به‌طور خودکار هنگام ارسال اسناد بین پیمانکار، مشاور و کارفرما صادر می‌شوند (مهلت ماده ۲۰: ۱۴ روز)
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
            {filteredTransmittals.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-2">
                <Send size={30} className="mx-auto text-stone-300 dark:text-slate-600" />
                <div className="text-sm font-black text-stone-700 dark:text-slate-200">
                  هنوز برگه ارسال بین‌سازمانی برای اسناد مجاز ثبت نشده است
                </div>
                <p className="text-xs text-stone-500 dark:text-slate-400">
                  به محض ارسال هر نقشه، صورت‌وضعیت، RFI یا لایحه از پیمانکار به مشاور/کارفرما در ماژول‌های منشأ، برگه ارسال رسمی آن به‌طور خودکار در اینجا درج می‌شود.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-stone-50 dark:bg-slate-800/80 border-b border-stone-200 dark:border-slate-800 text-[11px] font-black text-stone-600 dark:text-slate-300">
                      <th className="py-3 px-3 whitespace-nowrap">شماره Transmittal</th>
                      <th className="py-3 px-3">موضوع و هدف ارسال</th>
                      <th className="py-3 px-3 whitespace-nowrap">فرستنده ← گیرنده</th>
                      <th className="py-3 px-3">اسناد منضم (کلیک جهت مشاهده)</th>
                      <th className="py-3 px-3 whitespace-nowrap">تاریخ صدور / مهلت ماده ۲۰</th>
                      <th className="py-3 px-3 whitespace-nowrap">وضعیت پاسخ</th>
                      <th className="py-3 px-3 text-center whitespace-nowrap">چاپ برگه ارسال</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                    {filteredTransmittals.map((tr) => {
                      const st = tr.replyStatus || tr.status || 'PENDING_REPLY';
                      return (
                        <tr key={tr.id} className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <div className="font-mono font-black text-stone-900 dark:text-white tabular-nums">
                              {tr.transmittalNumber}
                            </div>
                            {tr.isAutoGenerated && (
                              <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400">
                                تولید خودکار گردش کار
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 align-top max-w-xs">
                            <div className="font-black text-stone-900 dark:text-slate-100">
                              {tr.title || 'برگه ارسال مدارک پروژه'}
                            </div>
                            <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                              {tr.purposeLabel || tr.purpose}
                            </div>
                            {tr.consultantComment && (
                              <div className="text-[10px] text-sky-700 dark:text-sky-300 mt-1">
                                پاسخ/شرح: {tr.consultantComment}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <div className="flex items-center gap-1 font-bold text-stone-800 dark:text-slate-200">
                              <Building2 size={12} className="text-stone-400" />
                              {tr.senderOrg}
                            </div>
                            <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                              ← {tr.receiverOrg}
                            </div>
                          </td>
                          <td className="py-3 px-3 align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(tr.documentNumbers || []).length === 0 ? (
                                <span className="text-stone-400">---</span>
                              ) : (
                                (tr.documentNumbers || []).map((docNo, idx) => {
                                  const docIdCandidate = (tr.documentIds || [])[idx];
                                  const matchedDoc = visibleDocuments.find(
                                    (d) =>
                                      (docIdCandidate && String(d.id) === String(docIdCandidate)) ||
                                      String(d.documentNumber) === String(docNo),
                                  );
                                  return matchedDoc ? (
                                    <button
                                      key={`${docNo}-${idx}`}
                                      type="button"
                                      onClick={() => {
                                        markDocRead(matchedDoc);
                                        setDetailDoc(matchedDoc);
                                      }}
                                      className="px-2 py-0.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-stone-800 dark:text-slate-200 hover:text-amber-700 dark:hover:text-amber-300 border border-stone-200 dark:border-slate-700 font-mono text-[11px] font-black cursor-pointer transition-colors"
                                      title={`مشاهده شناسنامه ${matchedDoc.title}`}
                                    >
                                      {matchedDoc.documentNumber}
                                    </button>
                                  ) : (
                                    <span
                                      key={`${docNo}-${idx}`}
                                      className="px-2 py-0.5 rounded-lg bg-stone-50 dark:bg-slate-800/50 text-stone-600 dark:text-slate-400 font-mono text-[11px] font-bold"
                                    >
                                      {docNo}
                                    </span>
                                  );
                                })
                              )}
                            </div>
                            {tr.wbsCode && (
                              <div className="text-[10px] font-mono text-stone-400 mt-1">
                                WBS: {tr.wbsCode}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 align-top whitespace-nowrap tabular-nums">
                            <div className="font-mono font-bold text-stone-800 dark:text-slate-200">
                              صدور: {tr.issueDate}
                            </div>
                            <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                              مهلت: {tr.slaDeadlineDate || '---'} (سپری‌شده:{' '}
                              {(tr.elapsedDays || 0).toLocaleString('fa-IR')} روز)
                            </div>
                          </td>
                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-lg border text-[10px] font-black ${
                                st === 'OVERDUE_SLA'
                                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                  : st === 'REPLIED_APPROVED'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                  : st === 'REPLIED_WITH_COMMENTS'
                                  ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              }`}
                            >
                              {st === 'OVERDUE_SLA'
                                ? 'تاخیر پاسخ ماده ۲۰'
                                : st === 'REPLIED_APPROVED'
                                ? 'پاسخ داده شده (تایید)'
                                : st === 'REPLIED_WITH_COMMENTS'
                                ? 'بازگشت با کامنت'
                                : 'در انتظار پاسخ'}
                            </span>
                          </td>
                          <td className="py-3 px-3 align-top text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                setPrintState({
                                  isOpen: true,
                                  kind: 'SINGLE_TRANSMITTAL',
                                  trnId: tr.id,
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-stone-900 dark:bg-amber-500 hover:bg-stone-800 dark:hover:bg-amber-400 text-white dark:text-stone-950 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer size={13} />
                              چاپ برگه ارسال
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: ARTICLE 20 & ARTICLE 39 GOVERNANCE DASHBOARD */}
      {activeSection === 'GOVERNANCE' && (
        <div className="space-y-5">
          {/* Article 20 SLA Panel */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-stone-900 dark:text-white flex items-center gap-2">
                  <AlertTriangle size={18} className="text-rose-600 dark:text-rose-400" />
                  پایش تاخیرات بررسی مشاور و کارفرما (ماده ۲۰ شرایط عمومی پیمان - سقف ۱۴ روز)
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                  اسناد ارسال‌شده برون‌سازمانی که بیش از مهلت قراردادی نزد مشاور یا کارفرما متوقف مانده‌اند و قابلیت طرح در لایحه تاخیرات مجاز (۵۰۹۰) دارند.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrintState({ isOpen: true, kind: 'SLA_DELAY_REPORT' })}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Printer size={14} />
                چاپ گزارش حقوقی تاخیرات ماده ۲۰
              </button>
            </div>

            {overdueSlaDocs.length === 0 ? (
              <div className="p-6 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 size={18} />
                در حال حاضر هیچ سند برون‌سازمانی در وضعیت تاخیر بیش از ۱۴ روز قرار ندارد.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-rose-50/60 dark:bg-rose-950/30 border-b border-rose-200 dark:border-rose-900 text-[11px] font-black text-rose-900 dark:text-rose-200">
                      <th className="py-2.5 px-3">شماره سند</th>
                      <th className="py-2.5 px-3">عنوان مدرک</th>
                      <th className="py-2.5 px-3">بخش</th>
                      <th className="py-2.5 px-3">WBS مرتبط</th>
                      <th className="py-2.5 px-3">توقف کل</th>
                      <th className="py-2.5 px-3">مازاد مجاز (تاخیر)</th>
                      <th className="py-2.5 px-3 text-center">مشاهده و منشأ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                    {overdueSlaDocs.map((doc) => {
                      const excess = Math.max(0, (doc.elapsedReviewDays || 0) - (doc.slaAllowedDays || 14));
                      return (
                        <tr key={doc.id} className="hover:bg-stone-50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-3 font-mono font-black text-stone-900 dark:text-white">
                            {doc.documentNumber}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-stone-800 dark:text-slate-200">{doc.title}</td>
                          <td className="py-2.5 px-3 text-stone-600 dark:text-slate-300">{doc.moduleLabel}</td>
                          <td className="py-2.5 px-3 font-mono text-stone-600 dark:text-slate-300">
                            {doc.wbsCode || '---'}
                          </td>
                          <td className="py-2.5 px-3 font-black tabular-nums text-stone-900 dark:text-white">
                            {(doc.elapsedReviewDays || 0).toLocaleString('fa-IR')} روز
                          </td>
                          <td className="py-2.5 px-3 font-black tabular-nums text-rose-600 dark:text-rose-400">
                            +{excess.toLocaleString('fa-IR')} روز
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => setDetailDoc(doc)}
                                className="p-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 cursor-pointer"
                                title="مشاهده شناسنامه"
                              >
                                <Eye size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleNavigateToOrigin(doc)}
                                className="p-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 cursor-pointer"
                                title="باز کردن در بخش منشأ"
                              >
                                <ExternalLink size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Article 39 As-Built Readiness Panel */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-stone-900 dark:text-white flex items-center gap-2">
                  <Award size={18} className="text-sky-600 dark:text-sky-400" />
                  کارنامه آمادگی تحویل موقت و مدارک چون‌ساخت (ماده ۳۹ شرایط عمومی پیمان)
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                  محاسبه ترکیبی بر اساس نسبت نقشه‌های As-Built مصوب به Shop Drawingها (۵۰٪)، آزمایش‌های تاییدشده QC (۲۵٪) و بسته‌شدن NCRهای کیفی و ایمنی (۲۵٪).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrintState({ isOpen: true, kind: 'AS_BUILT_HANDOVER_REPORT' })}
                className="px-3.5 py-2 rounded-xl bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Printer size={14} />
                چاپ کارنامه تحویل موقت
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200 dark:border-slate-700">
                <div className="text-xs font-bold text-stone-500 dark:text-slate-400">شاخص کل آمادگی تحویل موقت</div>
                <div className="text-3xl font-black text-sky-700 dark:text-sky-400 mt-1 tabular-nums">
                  {kpis.asBuiltReadinessPercent.toLocaleString('fa-IR')}٪
                </div>
                <div className="w-full h-2 rounded-full bg-stone-200 dark:bg-slate-700 mt-3 overflow-hidden">
                  <div
                    className="h-full bg-sky-600 dark:bg-amber-500 transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, kpis.asBuiltReadinessPercent))}%` }}
                  />
                </div>
              </div>

              <div className="p-4 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200 dark:border-slate-700">
                <div className="text-xs font-bold text-stone-500 dark:text-slate-400">نقشه‌های کارگاهی و ازبیلت قابل رویت</div>
                <div className="text-2xl font-black text-stone-900 dark:text-white mt-1 tabular-nums">
                  {asBuiltDocs.length.toLocaleString('fa-IR')} مدرک
                </div>
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                  {asBuiltDocs.filter((d) => d.documentType === 'AS_BUILT').length.toLocaleString('fa-IR')} پرونده As-Built ثبت‌شده
                </div>
              </div>

              <div className="p-4 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200 dark:border-slate-700">
                <div className="text-xs font-bold text-stone-500 dark:text-slate-400">عدم انطباق‌های باز (NCR / SWO)</div>
                <div className="text-2xl font-black text-stone-900 dark:text-white mt-1 tabular-nums">
                  {visibleDocuments
                    .filter(
                      (d) =>
                        (d.documentType === 'NCR' || d.documentType === 'HSE_NCR_SWO') &&
                        !['APPROV', 'CLOSED', 'VERIFIED'].some((x) => String(d.status).toUpperCase().includes(x)),
                    )
                    .length.toLocaleString('fa-IR')}{' '}
                  مورد باز
                </div>
                <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-1">
                  بستن تمام عدم انطباق‌ها پیش‌نیاز صدور صورت‌جلسه تحویل موقت است
                </div>
              </div>
            </div>

            {/* WBS Document Coverage Matrix (Upgrade 5) */}
            {wbsCoverageRows.length > 0 && (
              <div className="pt-3 border-t border-stone-200/70 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black text-stone-800 dark:text-slate-200">
                    ماتریس پوشش مستندات تحویل موقت به تفکیک ساختار شکست کار (WBS Coverage Matrix)
                  </h3>
                  <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
                    {wbsCoverageRows.length.toLocaleString('fa-IR')} سرفصل WBS دارای مدرک
                  </span>
                </div>
                <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-800">
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="bg-stone-50 dark:bg-slate-800/70 border-b border-stone-200 dark:border-slate-800 text-[11px] font-black text-stone-600 dark:text-slate-300">
                        <th className="py-2.5 px-3">کد و عنوان WBS</th>
                        <th className="py-2.5 px-3 text-center">کل اسناد</th>
                        <th className="py-2.5 px-3 text-center">Shop Drawing</th>
                        <th className="py-2.5 px-3 text-center">As-Built</th>
                        <th className="py-2.5 px-3 text-center">آزمایش QC</th>
                        <th className="py-2.5 px-3 text-center">RFI</th>
                        <th className="py-2.5 px-3 text-center">NCR (باز / بسته)</th>
                        <th className="py-2.5 px-3 text-center">وضعیت تحویل ماده ۳۹</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                      {wbsCoverageRows.map((row) => {
                        const hasOpenNcr = row.openNcrs > 0;
                        const missingAsBuilt = row.shopDrawings > 0 && row.asBuiltDrawings === 0;
                        const isReady = !hasOpenNcr && !missingAsBuilt;
                        return (
                          <tr
                            key={row.wbsCode}
                            className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40"
                          >
                            <td className="py-2.5 px-3">
                              <span className="font-mono font-black text-stone-900 dark:text-white ml-2">
                                {row.wbsCode === 'GENERAL' ? 'عمومی' : row.wbsCode}
                              </span>
                              <span className="text-[11px] text-stone-500 dark:text-slate-400">
                                {row.wbsTitle}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-center font-black tabular-nums text-stone-800 dark:text-slate-200">
                              {row.totalDocs.toLocaleString('fa-IR')}
                            </td>
                            <td className="py-2.5 px-3 text-center font-bold tabular-nums text-stone-700 dark:text-slate-300">
                              {row.shopDrawings.toLocaleString('fa-IR')}
                            </td>
                            <td className="py-2.5 px-3 text-center font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                              {row.asBuiltDrawings.toLocaleString('fa-IR')}
                            </td>
                            <td className="py-2.5 px-3 text-center font-bold tabular-nums text-stone-700 dark:text-slate-300">
                              {row.labTests.toLocaleString('fa-IR')}
                            </td>
                            <td className="py-2.5 px-3 text-center font-bold tabular-nums text-stone-700 dark:text-slate-300">
                              {row.rfis.toLocaleString('fa-IR')}
                            </td>
                            <td className="py-2.5 px-3 text-center font-bold tabular-nums">
                              <span
                                className={
                                  row.openNcrs > 0
                                    ? 'text-rose-600 dark:text-rose-400 font-black'
                                    : 'text-stone-500 dark:text-slate-400'
                                }
                              >
                                {row.openNcrs.toLocaleString('fa-IR')} باز
                              </span>{' '}
                              / {row.closedNcrs.toLocaleString('fa-IR')} بسته
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {hasOpenNcr ? (
                                <span className="px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10px] font-black">
                                  دارای NCR باز
                                </span>
                              ) : missingAsBuilt ? (
                                <span className="px-2 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-black">
                                  نیازمند نقشه As-Built
                                </span>
                              ) : isReady ? (
                                <span className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-black">
                                  آماده تحویل
                                </span>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Read-Only Modals */}
      <DccDocumentDetailModal
        isOpen={!!detailDoc}
        onClose={() => setDetailDoc(null)}
        document={detailDoc}
        allVisibleDocuments={visibleDocuments}
        onSelectDocument={(d) => {
          markDocRead(d);
          setDetailDoc(d);
        }}
        onNavigateToOrigin={(d) => {
          setDetailDoc(null);
          handleNavigateToOrigin(d);
        }}
        onOpenHistory={(d) => {
          setDetailDoc(null);
          setHistoryDoc(d);
        }}
        onOpenPrint={(d) => {
          setDetailDoc(null);
          setPrintState({ isOpen: true, kind: 'SINGLE_DOCUMENT', docId: d.id });
        }}
      />

      <DccAttachmentsModal
        isOpen={!!attachmentDoc}
        onClose={() => setAttachmentDoc(null)}
        document={attachmentDoc}
      />

      <DccWorkflowHistoryModal
        isOpen={!!historyDoc}
        onClose={() => setHistoryDoc(null)}
        document={historyDoc}
      />

      <DccOfficialPrintModal
        isOpen={printState.isOpen}
        onClose={() => setPrintState((p) => ({ ...p, isOpen: false }))}
        initialKind={printState.kind}
        initialDocId={printState.docId}
        initialTransmittalId={printState.trnId}
        project={selectedProjectObj}
        allVisibleDocs={visibleDocuments}
        filteredDocs={filteredDocuments}
        transmittals={visibleTransmittals}
        hasActiveFilters={hasActiveFilters}
        activeFiltersSummary={activeFiltersSummary}
      />
    </div>
  );
}
