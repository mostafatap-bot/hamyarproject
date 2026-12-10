import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Compass,
  Plus,
  Search,
  Printer,
  Edit3,
  Trash2,
  GitBranch,
  ScrollText,
  Paperclip,
  Upload,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Award,
  Layers,
  X,
  Save,
  Sparkles,
  FileCheck2,
  Ban,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { Project, WorkflowAction, WorkflowStatus } from '../../../types';
import {
  DCC_REVIEW_CODE_LABELS,
  DccAttachment,
  DccDocument,
  DccReviewCode,
  DrawingRecord,
} from '../../../types/dcc';
import { OrganizationType, SystemUser } from '../../../systemAdminTypes';
import { DccService, DCC_DOCTYPE_LABELS } from '../../../services/dccService';
import { WorkflowService } from '../../../services/workflowService';
import { SystemAdminService } from '../../../services/systemAdminService';
import { NotificationService } from '../../../services/notificationService';
import { getTodayShamsi, toEnglishDigits } from '../../../utils/dateUtils';
import DeleteModal from '../../../components/DeleteModal';
import { ShamsiDatePicker } from '../../../components/ShamsiDatePicker';
import { DccAttachmentsModal } from '../../../components/dcc/DccAttachmentsModal';
import DccOfficialPrintModal from '../dcc/DccOfficialPrintModal';
import {
  WorkflowCustodyBadge,
  WorkflowPipelineStepper,
  WorkflowActionToolbar,
} from '../workflow/WorkflowCustodyBadge';

interface DrawingsTabProps {
  selectedProjectId: string;
  currentProject: Project | undefined;
  cbsNodes?: any[];
  currentUser: SystemUser | null;
  openWorkflowModal: (item: any, action: WorkflowAction) => void;
  onOpenHistory: (item: any) => void;
  highlightedRecordId?: string | null;
  canCreate: boolean;
}

const DRAWING_TYPES: Array<{
  value: DrawingRecord['documentType'];
  label: string;
  code: string;
}> = [
  { value: 'SHOP_DRAWING', label: 'نقشه کارگاهی (Shop Drawing)', code: 'SHP' },
  { value: 'AS_BUILT', label: 'نقشه چون‌ساخت (As-Built)', code: 'ASB' },
  { value: 'SUBMITTAL', label: 'سابمیتال مصالح و تجهیزات (MAS)', code: 'SUB' },
  { value: 'SPECIFICATION', label: 'مشخصات فنی / دستورالعمل', code: 'SPC' },
  { value: 'OTHER', label: 'سایر مدارک مهندسی', code: 'ENG' },
];

const DISCIPLINES: Array<{ label: string; code: string }> = [
  { label: 'سازه و ابنیه', code: 'STR' },
  { label: 'معماری', code: 'ARC' },
  { label: 'تاسیسات مکانیکی', code: 'MEC' },
  { label: 'تاسیسات برقی', code: 'ELC' },
  { label: 'سیویل و محوطه‌سازی', code: 'CIV' },
  { label: 'ابزار دقیق و کنترل', code: 'INS' },
  { label: 'سایر و عمومی', code: 'GEN' },
];

const SHEET_SIZES = ['A0', 'A1', 'A2', 'A3', 'A4', 'Multi-Sheet', 'PDF/CAD Package'];

const MAX_ATTACHMENT_BYTES = 1.2 * 1024 * 1024; // 1.2 MB per file to protect localStorage & sync payload

const formatBytesLabel = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const DrawingsTab: React.FC<DrawingsTabProps> = ({
  selectedProjectId,
  currentProject,
  cbsNodes = [],
  currentUser,
  openWorkflowModal,
  onOpenHistory,
  highlightedRecordId,
  canCreate,
}) => {
  const [drawings, setDrawings] = useState<DrawingRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [disciplineFilter, setDisciplineFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [showSuperseded, setShowSuperseded] = useState(true);
  const [unreadIds, setUnreadIds] = useState<Set<string>>(new Set());

  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingDrawing, setEditingDrawing] = useState<DrawingRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DrawingRecord | null>(null);
  const [attachmentDoc, setAttachmentDoc] = useState<DccDocument | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [printDocId, setPrintDocId] = useState<string | undefined>(undefined);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  // Form State
  const [formState, setFormState] = useState<{
    drawingNumber: string;
    title: string;
    documentType: DrawingRecord['documentType'];
    discipline: string;
    revision: string;
    documentDate: string;
    sheetSize: string;
    scale: string;
    wbsCode: string;
    wbsTitle: string;
    reviewCode: DccReviewCode;
    consultantReviewNote: string;
    slaAllowedDays: number;
    description: string;
    attachments: DccAttachment[];
  }>({
    drawingNumber: '',
    title: '',
    documentType: 'SHOP_DRAWING',
    discipline: 'سازه و ابنیه',
    revision: 'Rev 00',
    documentDate: getTodayShamsi(),
    sheetSize: 'A1',
    scale: '1:50',
    wbsCode: '',
    wbsTitle: '',
    reviewCode: 'PENDING_REVIEW',
    consultantReviewNote: '',
    slaAllowedDays: 14,
    description: '',
    attachments: [],
  });

  const userOrgType = useMemo(() => {
    if (!currentUser?.orgId) return undefined;
    return SystemAdminService.getOrganization(currentUser.orgId)?.type;
  }, [currentUser]);

  const isConsultantOrEmployerOrAdmin = useMemo(
    () =>
      currentUser?.role === 'SYSTEM_ADMIN' ||
      userOrgType === OrganizationType.CONSULTANT ||
      userOrgType === OrganizationType.EMPLOYER,
    [currentUser, userOrgType],
  );

  const loadData = useCallback(() => {
    const rawDrawings = DccService.getDrawings(selectedProjectId);
    // Confidentiality: non-SYSTEM_ADMIN sees docs owned by/transferred to their org
    const visibleIds = new Set(
      DccService.getVisibleDocuments(selectedProjectId, currentUser).map((d) =>
        String(d.id).replace(/^dwg_/, ''),
      ),
    );
    const scoped =
      currentUser?.role === 'SYSTEM_ADMIN'
        ? rawDrawings
        : rawDrawings.filter(
            (drw) =>
              visibleIds.has(String(drw.id)) ||
              WorkflowService.isDocumentVisibleToUser(drw, currentUser, {
                projectId: String(selectedProjectId || drw.projectId || ''),
              }),
          );
    setDrawings(scoped);

    if (currentUser?.id) {
      setUnreadIds(NotificationService.getUnreadRecordIds(currentUser.id));
    }
  }, [selectedProjectId, currentUser]);

  useEffect(() => {
    loadData();
    const handleRefresh = () => loadData();
    window.addEventListener('drawings-updated', handleRefresh);
    window.addEventListener('dcc-documents-updated', handleRefresh);
    window.addEventListener('notification-updated', handleRefresh);
    window.addEventListener('storage', handleRefresh);
    return () => {
      window.removeEventListener('drawings-updated', handleRefresh);
      window.removeEventListener('dcc-documents-updated', handleRefresh);
      window.removeEventListener('notification-updated', handleRefresh);
      window.removeEventListener('storage', handleRefresh);
    };
  }, [loadData]);

  // Combined WBS choices from CBS Nodes and project wbsScheduleMapping
  const wbsOptions = useMemo(() => {
    const map = new Map<string, string>();
    if (Array.isArray(cbsNodes)) {
      cbsNodes.forEach((n: any) => {
        const code = String(n?.code || n?.wbsCode || '').trim();
        const title = String(n?.title || n?.name || n?.description || '').trim();
        if (code) map.set(code, title || code);
      });
    }
    if (Array.isArray(currentProject?.wbsScheduleMapping)) {
      currentProject!.wbsScheduleMapping.forEach((w: any) => {
        const code = String(w?.wbsCode || w?.cbsCode || '').trim();
        const title = String(w?.wbsTitle || w?.activityTitle || w?.cbsTitle || '').trim();
        if (code && !map.has(code)) map.set(code, title || code);
      });
    }
    return Array.from(map.entries()).map(([code, title]) => ({ code, title }));
  }, [cbsNodes, currentProject]);

  // Enrich each drawing with live DCC governance flags (IFC, Article 20 SLA, visible DccDocument equivalent)
  const enrichedDrawings = useMemo(() => {
    const allVisibleDcc = DccService.getVisibleDocuments(selectedProjectId, currentUser);
    const byId = new Map<string, DccDocument>();
    allVisibleDcc.forEach((d) => {
      if (d.sourceKey === 'hamyar_drawings' || d.sourceKey === 'hamyar_dcc_custom_docs') {
        byId.set(String(d.rawItem?.id || d.id.replace(/^dwg_/, '')), d);
      }
    });
    return drawings.map((drw) => {
      const dccMeta = byId.get(String(drw.id));
      return {
        drawing: drw,
        dccMeta,
        isIfc: dccMeta ? Boolean(dccMeta.isIfcApproved) : drw.reviewCode === 'CODE_A' && !drw.isSuperseded,
        isOverdueSla: Boolean(dccMeta?.isOverdueSla),
        elapsedReviewDays: dccMeta?.elapsedReviewDays,
        statusLabel: dccMeta?.statusLabel || WorkflowService.getStatusLabel((drw.workflowStatus || drw.status) as WorkflowStatus),
        statusBadgeColor:
          dccMeta?.statusBadgeColor ||
          'bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 border-stone-200 dark:border-slate-700',
      };
    });
  }, [drawings, selectedProjectId, currentUser]);

  const filteredRows = useMemo(() => {
    const q = toEnglishDigits(searchQuery.trim().toLowerCase());
    return enrichedDrawings.filter(({ drawing, isOverdueSla }) => {
      if (!showSuperseded && drawing.isSuperseded) return false;
      if (typeFilter !== 'ALL' && drawing.documentType !== typeFilter) return false;
      if (disciplineFilter !== 'ALL' && drawing.discipline !== disciplineFilter) return false;
      if (statusFilter === 'IFC' && !(drawing.reviewCode === 'CODE_A' && !drawing.isSuperseded)) return false;
      if (statusFilter === 'OVERDUE_SLA' && !isOverdueSla) return false;
      if (statusFilter === 'SUPERSEDED' && !drawing.isSuperseded) return false;
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'IFC' &&
        statusFilter !== 'OVERDUE_SLA' &&
        statusFilter !== 'SUPERSEDED'
      ) {
        const eff = String(drawing.workflowStatus || drawing.status || '').toUpperCase();
        if (statusFilter === 'APPROVED' && !eff.includes('APPROV')) return false;
        if (statusFilter === 'IN_REVIEW' && (eff.includes('APPROV') || eff.includes('DRAFT') || eff.includes('REJECT')))
          return false;
        if (statusFilter === 'DRAFT' && !eff.includes('DRAFT')) return false;
      }
      if (q) {
        const haystack = [
          drawing.drawingNumber,
          drawing.title,
          drawing.discipline,
          drawing.wbsCode,
          drawing.wbsTitle,
          drawing.transmittalNumber,
          drawing.authorName,
          drawing.description,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!toEnglishDigits(haystack).includes(q)) return false;
      }
      return true;
    });
  }, [enrichedDrawings, searchQuery, typeFilter, disciplineFilter, statusFilter, showSuperseded]);

  const kpis = useMemo(() => {
    const total = enrichedDrawings.length;
    const ifcCount = enrichedDrawings.filter((r) => r.isIfc).length;
    const externalCount = enrichedDrawings.filter((r) => {
      const s = String(r.drawing.workflowStatus || r.drawing.status || '').toUpperCase();
      return s === 'IN_CONSULTANT_REVIEW' || s === 'IN_EMPLOYER_REVIEW';
    }).length;
    const overdueCount = enrichedDrawings.filter((r) => r.isOverdueSla).length;
    const asBuiltCount = enrichedDrawings.filter((r) => r.drawing.documentType === 'AS_BUILT').length;
    return { total, ifcCount, externalCount, overdueCount, asBuiltCount };
  }, [enrichedDrawings]);

  const visibleDccDocsForPrint = useMemo(
    () =>
      enrichedDrawings
        .map((r) => r.dccMeta)
        .filter((d): d is DccDocument => Boolean(d)),
    [enrichedDrawings],
  );

  const visibleTransmittals = useMemo(
    () => DccService.getVisibleTransmittals(selectedProjectId, currentUser, visibleDccDocsForPrint),
    [selectedProjectId, currentUser, visibleDccDocsForPrint],
  );

  const generateIsoCode = (
    docType: DrawingRecord['documentType'],
    disciplineLabel: string,
  ): string => {
    const pCode = currentProject?.contractNumber
      ? toEnglishDigits(currentProject.contractNumber).replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase() || `P${selectedProjectId}`
      : `P${selectedProjectId}`;
    const typeObj = DRAWING_TYPES.find((t) => t.value === docType);
    const typeCode = typeObj?.code || 'ENG';
    const discObj = DISCIPLINES.find((d) => d.label === disciplineLabel);
    const discCode = discObj?.code || 'GEN';
    const existingCount = drawings.filter(
      (d) => d.documentType === docType && d.discipline === disciplineLabel,
    ).length;
    const seq = String(existingCount + 1).padStart(3, '0');
    return `${pCode}-${discCode}-${typeCode}-${seq}`;
  };

  const openCreateModal = () => {
    const defaultType: DrawingRecord['documentType'] = 'SHOP_DRAWING';
    const defaultDisc = 'سازه و ابنیه';
    setEditingDrawing(null);
    setFormState({
      drawingNumber: generateIsoCode(defaultType, defaultDisc),
      title: '',
      documentType: defaultType,
      discipline: defaultDisc,
      revision: 'Rev 00',
      documentDate: getTodayShamsi(),
      sheetSize: 'A1',
      scale: '1:50',
      wbsCode: wbsOptions[0]?.code || '',
      wbsTitle: wbsOptions[0]?.title || '',
      reviewCode: 'PENDING_REVIEW',
      consultantReviewNote: '',
      slaAllowedDays: 14,
      description: '',
      attachments: [],
    });
    setIsFormOpen(true);
  };

  const openEditModal = (drw: DrawingRecord) => {
    setEditingDrawing(drw);
    setFormState({
      drawingNumber: drw.drawingNumber,
      title: drw.title,
      documentType: drw.documentType,
      discipline: drw.discipline,
      revision: drw.revision || 'Rev 00',
      documentDate: drw.documentDate || getTodayShamsi(),
      sheetSize: drw.sheetSize || 'A1',
      scale: drw.scale || '1:50',
      wbsCode: drw.wbsCode || '',
      wbsTitle: drw.wbsTitle || '',
      reviewCode: drw.reviewCode || 'PENDING_REVIEW',
      consultantReviewNote: drw.consultantReviewNote || '',
      slaAllowedDays: drw.slaAllowedDays || 14,
      description: drw.description || '',
      attachments: drw.attachments ? [...drw.attachments] : [],
    });
    setIsFormOpen(true);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const fileArray = Array.from(files);

    fileArray.forEach((file) => {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setFeedbackBanner({
          type: 'error',
          text: `حجم فایل «${file.name}» (${formatBytesLabel(file.size)}) بیش از حد مجاز ۱.۲ مگابایت است. لطفاً نسخه فشرده‌تر بارگذاری کنید.`,
        });
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : undefined;
        const newAtt: DccAttachment = {
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          size: formatBytesLabel(file.size),
          fileType: file.type || 'application/octet-stream',
          uploadDate: getTodayShamsi(),
          uploadedBy: currentUser?.fullName || currentUser?.username || 'کارشناس دفتر فنی',
          dataUrl,
        };
        setFormState((prev) => ({
          ...prev,
          attachments: [...prev.attachments, newAtt],
        }));
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const handleSaveDrawing = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.drawingNumber.trim() || !formState.title.trim()) {
      setFeedbackBanner({
        type: 'error',
        text: 'کد نقشه/مدرک و عنوان مدرک الزامی است.',
      });
      return;
    }

    DccService.saveDrawing({
      id: editingDrawing?.id,
      projectId: selectedProjectId,
      drawingNumber: formState.drawingNumber.trim(),
      title: formState.title.trim(),
      documentType: formState.documentType,
      discipline: formState.discipline,
      revision: formState.revision.trim() || 'Rev 00',
      documentDate: formState.documentDate,
      sheetSize: formState.sheetSize,
      scale: formState.scale,
      wbsCode: formState.wbsCode || undefined,
      wbsTitle: formState.wbsTitle || undefined,
      reviewCode: formState.reviewCode,
      consultantReviewNote: formState.consultantReviewNote.trim() || undefined,
      slaAllowedDays: Number(formState.slaAllowedDays) || 14,
      description: formState.description.trim(),
      attachments: formState.attachments,
      tags: ['دفتر فنی', formState.discipline, formState.documentType],
    });

    setIsFormOpen(false);
    setEditingDrawing(null);
    setFeedbackBanner({
      type: 'success',
      text: editingDrawing
        ? `اطلاعات مدرک ${formState.drawingNumber} با موفقیت به‌روزرسانی شد.`
        : `مدرک جدید ${formState.drawingNumber} در دفتر فنی ثبت و در DCC نمایه شد.`,
    });
    loadData();
  };

  const handleCreateNextRevision = (drw: DrawingRecord) => {
    const created = DccService.createNextDrawingRevision(drw);
    setFeedbackBanner({
      type: 'success',
      text: `ویرایش جدید (${created.revision}) برای مدرک ${created.drawingNumber} صادر شد و ویرایش قبلی به‌صورت خودکار منسوخ (Superseded) گردید.`,
    });
    loadData();
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    DccService.deleteDrawing(deleteTarget.id);
    setDeleteTarget(null);
    setFeedbackBanner({
      type: 'warning',
      text: `مدرک ${deleteTarget.drawingNumber} (${deleteTarget.revision}) حذف و ارجاعات وابسته پاکسازی شد.`,
    });
    loadData();
  };

  const markReadIfUnread = (drwId: string) => {
    if (currentUser?.id && unreadIds.has(String(drwId))) {
      NotificationService.markRecordAsRead(drwId, currentUser.id);
      setUnreadIds((prev) => {
        const next = new Set(prev);
        next.delete(String(drwId));
        return next;
      });
    }
  };

  const renderReviewCodeBadge = (code?: DccReviewCode) => {
    switch (code) {
      case 'CODE_A':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-black">
            <CheckCircle2 size={11} />
            Code A (IFC)
          </span>
        );
      case 'CODE_B':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[10px] font-black">
            Code B (مشروط)
          </span>
        );
      case 'CODE_C':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10px] font-black">
            <Ban size={11} />
            Code C (مردود)
          </span>
        );
      case 'CODE_D':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 border border-stone-200 dark:border-slate-700 text-[10px] font-bold">
            Code D (اطلاع)
          </span>
        );
      default:
        return (
          <span className="text-[10px] font-bold text-stone-400 dark:text-slate-500">
            در انتظار نظر مشاور
          </span>
        );
    }
  };

  return (
    <div className="space-y-5" dir="rtl">
      {feedbackBanner && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : feedbackBanner.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
          }`}
        >
          <span>{feedbackBanner.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              کل نقشه‌ها و سابمیتال‌های مهندسی
            </span>
            <div className="w-8 h-8 rounded-xl bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 flex items-center justify-center">
              <Compass size={16} />
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-black text-stone-900 dark:text-white tabular-nums">
              {kpis.total.toLocaleString('fa-IR')}
            </span>
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">مدرک</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              معتبر جهت اجرا (IFC - Code A)
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <FileCheck2 size={16} />
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
              {kpis.ifcCount.toLocaleString('fa-IR')}
            </span>
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              قابل استناد در کارگاه
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              در دست بررسی مشاور / کارفرما (ماده ۲۰)
            </span>
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                kpis.overdueCount > 0
                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400'
              }`}
            >
              <Clock size={16} />
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="text-2xl font-black text-stone-900 dark:text-white tabular-nums">
              {kpis.externalCount.toLocaleString('fa-IR')}
            </span>
            {kpis.overdueCount > 0 && (
              <span className="text-[10px] font-black px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 tabular-nums">
                {kpis.overdueCount.toLocaleString('fa-IR')} مورد تاخیر &gt; ۱۴ روز
              </span>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              پرونده‌های چون‌ساخت (As-Built ماده ۳۹)
            </span>
            <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              <Award size={16} />
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-black text-sky-700 dark:text-sky-400 tabular-nums">
              {kpis.asBuiltCount.toLocaleString('fa-IR')}
            </span>
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              مدرک تحویل موقت
            </span>
          </div>
        </div>
      </div>

      {/* Action Bar & Filters */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-stone-900 dark:text-white flex items-center gap-2">
              <Layers size={18} className="text-amber-600 dark:text-amber-400" />
              مدیریت نقشه‌های کارگاهی، سابمیتال و ازبیلت (Shop / MAS / As-Built)
            </h2>
            <p className="text-[11px] font-medium text-stone-500 dark:text-slate-400 mt-0.5">
              ثبت ویرایش، ارسال رسمی بین‌سازمانی با تولید خودکار Transmittal و کنترل اعتبار IFC
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setPrintDocId(undefined);
                setPrintOpen(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer size={15} />
              چاپ رسمی فهرست نقشه‌ها
            </button>

            {canCreate && (
              <button
                type="button"
                onClick={openCreateModal}
                className="px-4 py-2 rounded-xl bg-stone-900 dark:bg-amber-500 hover:bg-stone-800 dark:hover:bg-amber-400 text-white dark:text-stone-950 text-xs font-black flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs cursor-pointer"
              >
                <Plus size={15} />
                ثبت نقشه / مدرک جدید
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-stone-100 dark:border-slate-800">
          <div className="relative lg:col-span-2">
            <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو بر اساس کد نقشه، عنوان، WBS یا شماره ارسال..."
              className="w-full pr-9 pl-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none"
          >
            <option value="ALL">همه انواع مدرک</option>
            {DRAWING_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <select
            value={disciplineFilter}
            onChange={(e) => setDisciplineFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none"
          >
            <option value="ALL">همه دیسیپلین‌ها</option>
            {DISCIPLINES.map((d) => (
              <option key={d.code} value={d.label}>
                {d.label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none"
          >
            <option value="ALL">همه وضعیت‌ها</option>
            <option value="IFC">فقط معتبر اجرا (IFC - Code A)</option>
            <option value="OVERDUE_SLA">فقط دارای تاخیر ماده ۲۰</option>
            <option value="IN_REVIEW">در گردش بررسی</option>
            <option value="APPROVED">تصویب‌شده</option>
            <option value="DRAFT">پیش‌نویس</option>
            <option value="SUPERSEDED">ویرایش‌های منسوخ</option>
          </select>
        </div>

        <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-slate-400">
          <label className="inline-flex items-center gap-2 cursor-pointer font-bold">
            <input
              type="checkbox"
              checked={showSuperseded}
              onChange={(e) => setShowSuperseded(e.target.checked)}
              className="accent-amber-500 w-3.5 h-3.5"
            />
            <span>نمایش ویرایش‌های منسوخ‌شده (Superseded) در جدول</span>
          </label>
          <span className="tabular-nums font-bold">
            نمایش {filteredRows.length.toLocaleString('fa-IR')} از{' '}
            {enrichedDrawings.length.toLocaleString('fa-IR')} مدرک
          </span>
        </div>
      </div>

      {/* Drawings Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-stone-100 dark:bg-slate-800 text-stone-400 mx-auto flex items-center justify-center">
              <Compass size={24} />
            </div>
            <div className="text-sm font-black text-stone-700 dark:text-slate-200">
              هنوز نقشه یا مدرک مهندسی مطابق فیلتر فعلی ثبت نشده است
            </div>
            <p className="text-xs text-stone-500 dark:text-slate-400 max-w-md mx-auto">
              نقشه‌های کارگاهی (Shop Drawing)، سابمیتال‌های مصالح و مدارک چون‌ساخت (As-Built) را از این بخش ثبت کرده و در گردش کار بین‌پیمانکاری ارسال کنید.
            </p>
            {canCreate && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 text-xs font-black cursor-pointer"
              >
                <Plus size={14} />
                ثبت اولین نقشه / مدرک
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs border-collapse">
              <thead>
                <tr className="bg-stone-50 dark:bg-slate-800/80 border-b border-stone-200 dark:border-slate-800 text-[11px] font-black text-stone-600 dark:text-slate-300">
                  <th className="py-3 px-3 whitespace-nowrap">کد مدرک و ویرایش</th>
                  <th className="py-3 px-3">عنوان و مشخصات</th>
                  <th className="py-3 px-3 whitespace-nowrap">نوع و دیسیپلین</th>
                  <th className="py-3 px-3 whitespace-nowrap">WBS / ترانسمیتال</th>
                  <th className="py-3 px-3 whitespace-nowrap">کد بررسی (A/B/C)</th>
                  <th className="py-3 px-3 whitespace-nowrap">وضعیت و ماده ۲۰</th>
                  <th className="py-3 px-3 text-center whitespace-nowrap">عملیات و گردش</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                {filteredRows.map(({ drawing, dccMeta, isIfc, isOverdueSla, elapsedReviewDays, statusLabel, statusBadgeColor }) => {
                  const isHighlighted =
                    highlightedRecordId && String(highlightedRecordId) === String(drawing.id);
                  const isUnread = unreadIds.has(String(drawing.id));
                  const availableActions = WorkflowService.getAvailableActions(
                    drawing,
                    currentUser,
                    userOrgType,
                  );
                  const editable = WorkflowService.canEdit(drawing, currentUser);
                  const deletable = WorkflowService.canDelete(drawing, currentUser);
                  const docForModals: DccDocument =
                    dccMeta ||
                    ({
                      id: `dwg_${drawing.id}`,
                      projectId: drawing.projectId,
                      projectName: drawing.projectName || currentProject?.title || '',
                      documentNumber: drawing.drawingNumber,
                      title: drawing.title,
                      module: 'TECHNICAL_OFFICE',
                      moduleLabel: 'دفتر فنی و مهندسی',
                      documentType: drawing.documentType,
                      documentTypeLabel: DCC_DOCTYPE_LABELS[drawing.documentType] || drawing.documentType,
                      discipline: drawing.discipline,
                      revision: drawing.revision,
                      documentDate: drawing.documentDate,
                      registrationDate: drawing.registrationDate || drawing.documentDate,
                      authorName: drawing.authorName || 'مهندس دفتر فنی',
                      status: drawing.workflowStatus || drawing.status,
                      statusLabel,
                      statusBadgeColor,
                      workflowHistory: drawing.workflowHistory || [],
                      attachments: drawing.attachments || [],
                      tags: drawing.tags || [],
                      sourceKey: 'hamyar_drawings',
                      rawItem: drawing,
                    } as DccDocument);

                  return (
                    <tr
                      key={drawing.id}
                      id={`record-${drawing.id}`}
                      onClick={() => markReadIfUnread(drawing.id)}
                      className={`transition-colors ${
                        drawing.isSuperseded
                          ? 'bg-stone-50/70 dark:bg-slate-900/40 opacity-75'
                          : isHighlighted
                          ? 'bg-amber-50/90 dark:bg-amber-950/30 ring-1 ring-amber-400'
                          : 'hover:bg-stone-50/80 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {isUnread && (
                            <span
                              className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                              title="اعلان خوانده‌نشده"
                            />
                          )}
                          <span className="font-mono font-black text-stone-900 dark:text-white tabular-nums">
                            {drawing.drawingNumber}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[10px] font-bold">
                          <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 font-mono">
                            {drawing.revision}
                          </span>
                          {drawing.isSuperseded && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400">
                              منسوخ ({drawing.supersededByRev})
                            </span>
                          )}
                          {isIfc && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-black">
                              IFC
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top max-w-xs">
                        <div className="font-black text-stone-900 dark:text-slate-100 leading-snug">
                          {drawing.title}
                        </div>
                        <div className="mt-1 text-[10px] text-stone-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="tabular-nums">{drawing.documentDate}</span>
                          {drawing.sheetSize && <span>· {drawing.sheetSize}</span>}
                          {drawing.scale && <span>· مقیاس {drawing.scale}</span>}
                          {drawing.authorName && <span>· {drawing.authorName}</span>}
                        </div>
                        {drawing.consultantReviewNote && (
                          <div className="mt-1 text-[10px] text-sky-700 dark:text-sky-300 bg-sky-50/70 dark:bg-sky-950/30 px-2 py-1 rounded-lg border border-sky-200/70 dark:border-sky-900/60 line-clamp-2">
                            کامنت مشاور: {drawing.consultantReviewNote}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div className="font-bold text-stone-800 dark:text-slate-200">
                          {DCC_DOCTYPE_LABELS[drawing.documentType] || drawing.documentType}
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                          {drawing.discipline}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        {drawing.wbsCode ? (
                          <div className="font-mono text-[11px] font-bold text-stone-700 dark:text-slate-300">
                            WBS: {drawing.wbsCode}
                          </div>
                        ) : (
                          <span className="text-[10px] text-stone-400">بدون اتصال WBS</span>
                        )}
                        {drawing.transmittalNumber && (
                          <div className="mt-1 font-mono text-[10px] text-amber-700 dark:text-amber-400 font-bold">
                            {drawing.transmittalNumber}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        {renderReviewCodeBadge(drawing.reviewCode)}
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-lg border text-[10px] font-bold ${statusBadgeColor}`}
                          >
                            {statusLabel}
                          </span>
                          <WorkflowPipelineStepper item={drawing} mode="mini" />
                          <WorkflowCustodyBadge
                            item={drawing}
                            currentUser={currentUser}
                            userOrgType={userOrgType}
                          />
                        </div>
                        {elapsedReviewDays !== undefined && (
                          <div
                            className={`mt-1 text-[10px] font-bold tabular-nums flex items-center gap-1 ${
                              isOverdueSla
                                ? 'text-rose-600 dark:text-rose-400 font-black'
                                : 'text-stone-500 dark:text-slate-400'
                            }`}
                          >
                            {isOverdueSla && <AlertTriangle size={11} />}
                            <span>
                              {elapsedReviewDays.toLocaleString('fa-IR')} روز نزد ناظر/کارفرما
                            </span>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              markReadIfUnread(drawing.id);
                              setAttachmentDoc(docForModals);
                            }}
                            className="p-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-300 relative cursor-pointer"
                            title="مشاهده پیوست‌ها"
                          >
                            <Paperclip size={13} />
                            {(drawing.attachments?.length || 0) > 0 && (
                              <span className="text-[9px] font-black mr-0.5 tabular-nums">
                                {drawing.attachments!.length}
                              </span>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              markReadIfUnread(drawing.id);
                              onOpenHistory(drawing);
                            }}
                            className="p-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-300 cursor-pointer"
                            title="تاریخچه گردش کار"
                          >
                            <ScrollText size={13} />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              markReadIfUnread(drawing.id);
                              setPrintDocId(`dwg_${drawing.id}`);
                              setPrintOpen(true);
                            }}
                            className="p-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-300 cursor-pointer"
                            title="چاپ شناسنامه مدرک"
                          >
                            <Printer size={13} />
                          </button>

                          {canCreate && !drawing.isSuperseded && (
                            <button
                              type="button"
                              onClick={() => handleCreateNextRevision(drawing)}
                              className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-black flex items-center gap-1 cursor-pointer"
                              title="صدور ویرایش جدید (Rev+1)"
                            >
                              <GitBranch size={11} />
                              Rev+1
                            </button>
                          )}

                          {editable && !drawing.isSuperseded && (
                            <button
                              type="button"
                              onClick={() => openEditModal(drawing)}
                              className="p-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 text-sky-700 dark:text-sky-300 cursor-pointer"
                              title="ویرایش مشخصات نقشه"
                            >
                              <Edit3 size={13} />
                            </button>
                          )}

                          {deletable && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(drawing)}
                              className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 cursor-pointer"
                              title="حذف مدرک"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}

                          <WorkflowActionToolbar
                            item={drawing}
                            currentUser={currentUser}
                            userOrgType={userOrgType}
                            onAction={(targetItem, act) => {
                              markReadIfUnread(drawing.id);
                              openWorkflowModal(targetItem, act);
                            }}
                          />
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

      {/* Create / Edit Drawing Modal */}
      {isFormOpen && (
        <div
          className="fixed inset-0 z-[1200] bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          dir="rtl"
        >
          <div className="bg-white dark:bg-slate-900 w-full max-w-3xl max-h-[90vh] rounded-2xl border border-stone-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-stone-50 dark:bg-slate-800/80 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Compass size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-stone-900 dark:text-white">
                    {editingDrawing ? 'ویرایش نقشه / مدرک مهندسی' : 'ثبت نقشه کارگاهی / سابمیتال / ازبیلت جدید'}
                  </h3>
                  <p className="text-[11px] text-stone-500 dark:text-slate-400">
                    مطابق استاندارد کدگذاری ISO-19650 با نمایه هم‌زمان در کنترل مدارک (DCC)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-2 rounded-xl text-stone-500 hover:bg-stone-200 dark:hover:bg-slate-700"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveDrawing} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-black text-stone-700 dark:text-slate-300 mb-1">
                    کد استاندارد مدرک (Drawing / Doc No) *
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      value={formState.drawingNumber}
                      onChange={(e) =>
                        setFormState((p) => ({ ...p, drawingNumber: e.target.value }))
                      }
                      className="flex-1 px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-mono font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setFormState((p) => ({
                          ...p,
                          drawingNumber: generateIsoCode(p.documentType, p.discipline),
                        }))
                      }
                      className="px-2.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-black flex items-center gap-1 shrink-0 cursor-pointer"
                      title="تولید خودکار کد ISO-19650"
                    >
                      <Sparkles size={13} />
                      کد ISO
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-black text-stone-700 dark:text-slate-300 mb-1">
                    عنوان کامل نقشه / مدرک *
                  </label>
                  <input
                    type="text"
                    required
                    value={formState.title}
                    onChange={(e) => setFormState((p) => ({ ...p, title: e.target.value }))}
                    placeholder="مثلاً: نقشه شاپ اجرایی آرماتوربندی فونداسیون زون B"
                    className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block font-black text-stone-700 dark:text-slate-300 mb-1">
                    نوع مدرک مهندسی
                  </label>
                  <select
                    value={formState.documentType}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        documentType: e.target.value as DrawingRecord['documentType'],
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-bold text-stone-900 dark:text-white outline-none"
                  >
                    {DRAWING_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-black text-stone-700 dark:text-slate-300 mb-1">
                    دیسیپلین تخصصی
                  </label>
                  <select
                    value={formState.discipline}
                    onChange={(e) => setFormState((p) => ({ ...p, discipline: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-bold text-stone-900 dark:text-white outline-none"
                  >
                    {DISCIPLINES.map((d) => (
                      <option key={d.code} value={d.label}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block font-black text-stone-700 dark:text-slate-300 mb-1">
                      ویرایش
                    </label>
                    <input
                      type="text"
                      value={formState.revision}
                      onChange={(e) => setFormState((p) => ({ ...p, revision: e.target.value }))}
                      className="w-full px-2.5 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-mono font-bold text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-black text-stone-700 dark:text-slate-300 mb-1">
                      ابعاد شیت
                    </label>
                    <select
                      value={formState.sheetSize}
                      onChange={(e) => setFormState((p) => ({ ...p, sheetSize: e.target.value }))}
                      className="w-full px-2 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-bold text-stone-900 dark:text-white outline-none"
                    >
                      {SHEET_SIZES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-black text-stone-700 dark:text-slate-300 mb-1">
                      مقیاس
                    </label>
                    <input
                      type="text"
                      value={formState.scale}
                      onChange={(e) => setFormState((p) => ({ ...p, scale: e.target.value }))}
                      placeholder="1:50"
                      className="w-full px-2.5 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-mono font-bold text-stone-900 dark:text-white outline-none"
                    />
                  </div>
                </div>

                <div>
                  <ShamsiDatePicker
                    label="تاریخ صدور مدرک"
                    value={formState.documentDate}
                    onChange={(date) => setFormState((p) => ({ ...p, documentDate: date }))}
                  />
                </div>

                <div>
                  <label className="block font-black text-stone-700 dark:text-slate-300 mb-1">
                    اتصال به فعالیت WBS / گره CBS
                  </label>
                  <select
                    value={formState.wbsCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      const found = wbsOptions.find((w) => w.code === code);
                      setFormState((p) => ({
                        ...p,
                        wbsCode: code,
                        wbsTitle: found?.title || '',
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-bold text-stone-900 dark:text-white outline-none"
                  >
                    <option value="">-- بدون اتصال به WBS --</option>
                    {wbsOptions.map((w) => (
                      <option key={w.code} value={w.code}>
                        {w.code} — {w.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-black text-stone-700 dark:text-slate-300 mb-1">
                    مهلت قراردادی بررسی مشاور (ماده ۲۰ - روز)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={formState.slaAllowedDays}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        slaAllowedDays: Number(e.target.value) || 14,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-mono font-bold text-stone-900 dark:text-white outline-none"
                  />
                </div>

                {isConsultantOrEmployerOrAdmin && (
                  <>
                    <div>
                      <label className="block font-black text-sky-700 dark:text-sky-300 mb-1 flex items-center gap-1">
                        <ShieldCheck size={13} />
                        کد بررسی مهندسی (Review Code)
                      </label>
                      <select
                        value={formState.reviewCode}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            reviewCode: e.target.value as DccReviewCode,
                          }))
                        }
                        className="w-full px-3 py-2 rounded-xl bg-sky-50/50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 font-bold text-stone-900 dark:text-white outline-none"
                      >
                        {(Object.keys(DCC_REVIEW_CODE_LABELS) as DccReviewCode[]).map((rk) => (
                          <option key={rk} value={rk}>
                            {DCC_REVIEW_CODE_LABELS[rk]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-black text-sky-700 dark:text-sky-300 mb-1">
                        کامنت فنی مشاور / دستگاه نظارت
                      </label>
                      <input
                        type="text"
                        value={formState.consultantReviewNote}
                        onChange={(e) =>
                          setFormState((p) => ({ ...p, consultantReviewNote: e.target.value }))
                        }
                        placeholder="توضیح یا شرط فنی تایید..."
                        className="w-full px-3 py-2 rounded-xl bg-sky-50/50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 font-bold text-stone-900 dark:text-white outline-none"
                      />
                    </div>
                  </>
                )}
              </div>

              <div>
                <label className="block font-black text-stone-700 dark:text-slate-300 mb-1">
                  شرح فنی و یادداشت‌های مهندسی
                </label>
                <textarea
                  rows={2}
                  value={formState.description}
                  onChange={(e) => setFormState((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 font-medium text-stone-900 dark:text-white outline-none focus:border-amber-500"
                />
              </div>

              {/* Attachments Uploader */}
              <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-black text-stone-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Paperclip size={14} />
                    فایل‌های نقشه و پیوست (PDF / DWG / تصویر - حداکثر ۱.۲ MB)
                  </span>
                  <label className="px-3 py-1.5 rounded-xl bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 font-black flex items-center gap-1.5 cursor-pointer">
                    <Upload size={13} />
                    بارگذاری فایل
                    <input type="file" multiple onChange={handleFileUpload} className="hidden" />
                  </label>
                </div>

                {formState.attachments.length > 0 && (
                  <div className="space-y-1.5">
                    {formState.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700"
                      >
                        <div className="truncate">
                          <span className="font-bold text-stone-800 dark:text-slate-100">
                            {att.name}
                          </span>
                          <span className="text-[10px] text-stone-400 mr-2 font-mono">
                            {att.size}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setFormState((p) => ({
                              ...p,
                              attachments: p.attachments.filter((a) => a.id !== att.id),
                            }))
                          }
                          className="text-rose-500 hover:text-rose-700 p-1"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 rounded-xl bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 font-bold cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Save size={14} />
                  {editingDrawing ? 'ذخیره تغییرات' : 'ثبت مدرک مهندسی'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DeleteModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="حذف نقشه / مدرک مهندسی"
        description={
          deleteTarget
            ? `آیا از حذف مدرک ${deleteTarget.drawingNumber} (${deleteTarget.revision}) اطمینان دارید؟ ارجاعات احتمالی در مجوزهای اجرایی و بازرسی‌های QC نیز به‌صورت خودکار پاکسازی می‌شوند.`
            : ''
        }
      />

      <DccAttachmentsModal
        isOpen={!!attachmentDoc}
        onClose={() => setAttachmentDoc(null)}
        document={attachmentDoc}
      />

      <DccOfficialPrintModal
        isOpen={printOpen}
        onClose={() => setPrintOpen(false)}
        initialKind={printDocId ? 'SINGLE_DOCUMENT' : 'MDR_REGISTER'}
        initialDocId={printDocId}
        project={currentProject}
        allVisibleDocs={visibleDccDocsForPrint}
        filteredDocs={filteredRows.map((r) => r.dccMeta).filter((d): d is DccDocument => Boolean(d))}
        transmittals={visibleTransmittals}
        hasActiveFilters={Boolean(
          searchQuery || typeFilter !== 'ALL' || disciplineFilter !== 'ALL' || statusFilter !== 'ALL',
        )}
      />
    </div>
  );
};

export default DrawingsTab;
