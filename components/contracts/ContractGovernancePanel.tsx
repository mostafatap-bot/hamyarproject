import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  FileDiff,
  FileSpreadsheet,
  FileText,
  History,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  ContractChangeAuditRecord,
  ContractChangeRequest,
  ContractFieldDiff,
  Project,
} from '../../types';
import {
  ContractGovernanceService,
  getAuditEventTypeLabel,
} from '../../services/contractGovernanceService';
import {
  OfficialPrintOrientation,
  triggerSynchronousPortalPrint,
} from '../../services/officialReportTemplate';
import {
  OfficialPdfDownloadButton,
  OfficialPrintPortal,
} from '../../src/components/common/OfficialPrintPortal';

interface ContractGovernancePanelProps {
  projects: Project[];
  pendingContracts: Project[];
  changeRequests: ContractChangeRequest[];
  auditRecords: ContractChangeAuditRecord[];
  getContractTypeLabel: (type?: string) => string;
  onApproveNewContract: (project: Project) => void;
  onRejectNewContract: (project: Project, reason: string) => void;
  onApproveChangeRequest: (request: ContractChangeRequest, note?: string) => void;
  onRejectChangeRequest: (request: ContractChangeRequest, note: string) => void;
  onPreviewProjectDatasheet: (project: Project) => void;
}

const groupDiffsBySection = (diffs: ContractFieldDiff[]): [string, ContractFieldDiff[]][] => {
  const map = new Map<string, ContractFieldDiff[]>();
  (diffs || []).forEach((d) => {
    const list = map.get(d.sectionLabel) || [];
    list.push(d);
    map.set(d.sectionLabel, list);
  });
  return Array.from(map.entries());
};

export const ContractGovernancePanel: React.FC<ContractGovernancePanelProps> = ({
  projects,
  pendingContracts,
  changeRequests,
  auditRecords,
  getContractTypeLabel,
  onApproveNewContract,
  onRejectNewContract,
  onApproveChangeRequest,
  onRejectChangeRequest,
  onPreviewProjectDatasheet,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'queue' | 'reports'>(
    pendingContracts.length > 0 || changeRequests.some((r) => r.status === 'PENDING')
      ? 'queue'
      : 'reports',
  );

  // Inline reject/note states
  const [rejectingProjectId, setRejectingProjectId] = useState<string | null>(null);
  const [projectRejectReason, setProjectRejectReason] = useState('');

  const [reviewingRequestId, setReviewingRequestId] = useState<string | null>(null);
  const [reviewActionMode, setReviewActionMode] = useState<'APPROVE' | 'REJECT'>('REJECT');
  const [requestReviewNote, setRequestReviewNote] = useState('');

  // Audit Report filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterProjectId, setFilterProjectId] = useState('ALL');
  const [filterCategory, setFilterCategory] = useState<'ALL' | 'APPROVALS' | 'EDITS' | 'ARCHIVE' | 'SECURITY'>('ALL');
  const [expandedAuditIds, setExpandedAuditIds] = useState<Record<string, boolean>>({});

  // Official Print Preview state for System-Admin Change Audit Report
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [printOrientation, setPrintOrientation] = useState<OfficialPrintOrientation>('landscape');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const pendingRequests = useMemo(
    () => changeRequests.filter((r) => r.status === 'PENDING'),
    [changeRequests],
  );

  const filteredAudits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auditRecords.filter((rec) => {
      if (filterProjectId !== 'ALL' && String(rec.projectId) !== String(filterProjectId)) {
        return false;
      }
      if (filterCategory === 'APPROVALS') {
        if (
          rec.eventType !== 'CONTRACT_CREATED_PENDING' &&
          rec.eventType !== 'CONTRACT_APPROVED' &&
          rec.eventType !== 'CONTRACT_REJECTED'
        ) {
          return false;
        }
      } else if (filterCategory === 'EDITS') {
        if (
          rec.eventType !== 'DIRECT_EDIT' &&
          rec.eventType !== 'EDIT_REQUEST_SUBMITTED' &&
          rec.eventType !== 'EDIT_REQUEST_APPROVED' &&
          rec.eventType !== 'EDIT_REQUEST_REJECTED'
        ) {
          return false;
        }
      } else if (filterCategory === 'ARCHIVE') {
        if (
          rec.eventType !== 'DIRECT_ARCHIVE' &&
          rec.eventType !== 'DIRECT_RESTORE' &&
          rec.eventType !== 'ARCHIVE_REQUEST_APPROVED' &&
          rec.eventType !== 'ARCHIVE_REQUEST_REJECTED' &&
          rec.eventType !== 'RESTORE_REQUEST_APPROVED' &&
          rec.eventType !== 'RESTORE_REQUEST_REJECTED'
        ) {
          return false;
        }
      } else if (filterCategory === 'SECURITY') {
        if (
          rec.eventType !== 'HARD_DELETE' &&
          rec.eventType !== 'BACKUP_EXPORT' &&
          rec.eventType !== 'BACKUP_IMPORT'
        ) {
          return false;
        }
      }

      if (!q) return true;
      const haystack = [
        rec.projectTitle,
        rec.contractNumber,
        rec.actorName,
        rec.reviewedByName,
        rec.summary,
        rec.reason,
        rec.reviewNote,
        getAuditEventTypeLabel(rec.eventType),
        ...(rec.diffs || []).map((d) => `${d.sectionLabel} ${d.fieldLabel} ${d.oldValue} ${d.newValue}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [auditRecords, searchQuery, filterProjectId, filterCategory]);

  const filterSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (filterProjectId !== 'ALL') {
      const p = projects.find((x) => String(x.id) === String(filterProjectId));
      parts.push(`قرارداد: ${p ? `${p.title} (${p.contractNumber})` : filterProjectId}`);
    } else {
      parts.push('کل قراردادهای سامانه');
    }
    if (filterCategory !== 'ALL') {
      const catMap: Record<string, string> = {
        APPROVALS: 'تأییدیه‌های شروع قرارداد',
        EDITS: 'ویرایش‌ها و درخواست‌های تغییر',
        ARCHIVE: 'بایگانی و بازگردانی',
        SECURITY: 'حذف قطعی و پشتیبان‌گیری',
      };
      parts.push(`دسته: ${catMap[filterCategory]}`);
    }
    if (searchQuery.trim()) parts.push(`جستجو: «${searchQuery.trim()}»`);
    return parts.join(' | ');
  }, [filterProjectId, filterCategory, searchQuery, projects]);

  const auditReportParts = useMemo(() => {
    if (!isPrintModalOpen) return null;
    const refProj =
      filterProjectId !== 'ALL'
        ? projects.find((p) => String(p.id) === String(filterProjectId))
        : undefined;
    return ContractGovernanceService.buildContractChangeAuditReportParts(
      filteredAudits,
      filterSummaryText,
      printOrientation,
      refProj,
    );
  }, [isPrintModalOpen, filteredAudits, filterSummaryText, printOrientation, filterProjectId, projects]);

  const toggleExpandAudit = (id: string) => {
    setExpandedAuditIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const totalPendingCount = pendingContracts.length + pendingRequests.length;

  return (
    <div className="space-y-4">
      {/* Header & Sub-tab bar */}
      <div className="bg-white dark:bg-slate-900/90 rounded-2xl border border-stone-200/90 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <ShieldCheck size={20} />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-black text-stone-900 dark:text-white">
              مرکز کنترل، تأییدیه‌ها و گزارش دقیق تغییرات قراردادها (اختصاصی مدیر کل سیستم)
            </h2>
            <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
              بررسی و صدور مجوز شروع قراردادهای جدید، مقایسه دقیق فیلد به فیلد درخواست‌های ویرایش/بایگانی و گزارش‌گیری رسمی حسابرسی
            </p>
          </div>
        </div>

        <div className="inline-flex items-center rounded-xl bg-stone-100 dark:bg-slate-800/80 p-1 border border-stone-200/80 dark:border-slate-700 text-xs font-black">
          <button
            type="button"
            onClick={() => setActiveSubTab('queue')}
            className={`px-3.5 py-1.5 rounded-lg flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeSubTab === 'queue'
                ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-sm'
                : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
            }`}
          >
            <UserCheck size={14} />
            <span>کارتابل در انتظار تأیید</span>
            {totalPendingCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-mono tabular-nums">
                {totalPendingCount.toLocaleString('fa-IR')}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('reports')}
            className={`px-3.5 py-1.5 rounded-lg flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeSubTab === 'reports'
                ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-sm'
                : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
            }`}
          >
            <History size={14} />
            <span>گزارش رسمی تغییرات ({auditRecords.length.toLocaleString('fa-IR')})</span>
          </button>
        </div>
      </div>

      {/* TAB 1: PENDING APPROVALS & CHANGE REQUESTS QUEUE */}
      {activeSubTab === 'queue' && (
        <div className="space-y-5">
          {totalPendingCount === 0 ? (
            <div className="bg-white dark:bg-slate-900/90 rounded-2xl border border-stone-200/90 dark:border-slate-800 p-10 text-center space-y-2">
              <CheckCircle2 size={32} className="text-emerald-600 dark:text-emerald-400 mx-auto" />
              <div className="text-sm font-black text-stone-900 dark:text-white">
                هیچ قرارداد یا درخواست تغییری در انتظار بررسی نیست
              </div>
              <p className="text-xs font-bold text-stone-500 dark:text-slate-400">
                تمام قراردادهای ثبت‌شده و درخواست‌های ویرایش/بایگانی تعیین تکلیف شده‌اند. برای مشاهده سابقه کامل به تب «گزارش رسمی تغییرات» مراجعه کنید.
              </p>
            </div>
          ) : (
            <>
              {/* Section A: New Contracts Awaiting Initial Approval */}
              {pendingContracts.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2 text-xs font-black text-amber-800 dark:text-amber-300">
                      <Clock size={16} />
                      <span>
                        قراردادهای جدید در انتظار تأیید نهایی و ابلاغ شروع ({pendingContracts.length.toLocaleString('fa-IR')} مورد)
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {pendingContracts.map((proj) => {
                      const isRejecting = rejectingProjectId === proj.id;
                      const wbsCount = (proj.wbsScheduleMapping || proj.cbsMapping || []).length;
                      return (
                        <div
                          key={proj.id}
                          className="bg-white dark:bg-slate-900/90 rounded-2xl border border-amber-200/90 dark:border-amber-800/60 overflow-hidden shadow-sm"
                        >
                          <div className="p-4 sm:p-5 flex flex-wrap items-start justify-between gap-4">
                            <div className="space-y-2 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[10px] font-black">
                                  ثبت جدید · منتظر ابلاغ شروع
                                </span>
                                <span className="font-mono text-xs font-black text-stone-600 dark:text-slate-300">
                                  {proj.contractNumber || `PRJ-${proj.id}`}
                                </span>
                                <span className="text-[11px] font-bold text-stone-400">·</span>
                                <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
                                  ثبت‌کننده: <strong className="text-stone-800 dark:text-slate-200">{proj.submittedForApprovalBy || proj.createdByUsername || 'مدیر پروژه'}</strong>
                                </span>
                              </div>

                              <h3 className="text-sm font-black text-stone-900 dark:text-white">
                                {proj.title}
                              </h3>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px] font-bold text-stone-600 dark:text-slate-300">
                                <div className="p-2.5 rounded-xl bg-stone-50 dark:bg-slate-800/50">
                                  <span className="text-stone-400 block text-[10px]">الگوی پیمان و مبلغ اولیه</span>
                                  <span className="text-stone-900 dark:text-white font-black tabular-nums">
                                    {getContractTypeLabel(proj.contractType)} · {Number(proj.initialBudget || 0).toLocaleString('fa-IR')} {proj.currency || 'ریال'}
                                  </span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-stone-50 dark:bg-slate-800/50">
                                  <span className="text-stone-400 block text-[10px]">ارکان پیمان</span>
                                  <span className="text-stone-900 dark:text-white font-bold truncate block">
                                    کارفرما: {proj.employerName || '—'} · پیمانکار: {proj.contractorName || '—'}
                                  </span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-stone-50 dark:bg-slate-800/50">
                                  <span className="text-stone-400 block text-[10px]">بازه اجرا و ساختار شکست</span>
                                  <span className="text-stone-900 dark:text-white font-bold tabular-nums">
                                    {proj.startDate || '—'} تا {proj.endDate || '—'} ({wbsCount.toLocaleString('fa-IR')} ردیف WBS)
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => onPreviewProjectDatasheet(proj)}
                                className="px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 text-stone-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <FileText size={14} />
                                <span>مشاهده شناسنامه</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectingProjectId(isRejecting ? null : proj.id);
                                  setProjectRejectReason('');
                                }}
                                className="px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <XCircle size={14} />
                                <span>رد و برگشت</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onApproveNewContract(proj)}
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                              >
                                <CheckCircle2 size={14} />
                                <span>تأیید نهایی و ابلاغ شروع</span>
                              </button>
                            </div>
                          </div>

                          {isRejecting && (
                            <div className="px-5 py-3.5 bg-rose-50/60 dark:bg-rose-950/20 border-t border-rose-200/80 dark:border-rose-800/50 flex flex-wrap items-center gap-2.5">
                              <input
                                type="text"
                                value={projectRejectReason}
                                onChange={(e) => setProjectRejectReason(e.target.value)}
                                placeholder="علت رد و موارد نیازمند اصلاح توسط ثبت‌کننده را بنویسید..."
                                className="flex-1 min-w-[220px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-rose-500"
                              />
                              <button
                                type="button"
                                disabled={projectRejectReason.trim().length < 3}
                                onClick={() => {
                                  onRejectNewContract(proj, projectRejectReason.trim());
                                  setRejectingProjectId(null);
                                  setProjectRejectReason('');
                                }}
                                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-black cursor-pointer"
                              >
                                ثبت رد و برگشت جهت اصلاح
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Section B: Pending Edit & Archive/Restore Requests with Exact Field-Level Diffs */}
              {pendingRequests.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 px-1 text-xs font-black text-sky-800 dark:text-sky-300">
                    <FileDiff size={16} />
                    <span>
                      درخواست‌های ویرایش و بایگانی در انتظار مجوز مدیر کل ({pendingRequests.length.toLocaleString('fa-IR')} مورد)
                    </span>
                  </div>

                  <div className="space-y-4">
                    {pendingRequests.map((req) => {
                      const grouped = groupDiffsBySection(req.diffs);
                      const isReviewing = reviewingRequestId === req.id;
                      const badgeMeta =
                        req.requestType === 'EDIT'
                          ? {
                              label: `درخواست ویرایش (${req.diffs.length.toLocaleString('fa-IR')} تغییر)`,
                              cls: 'bg-sky-500/15 text-sky-800 dark:text-sky-300',
                              icon: <Edit3 size={13} />,
                            }
                          : req.requestType === 'ARCHIVE'
                            ? {
                                label: 'درخواست بایگانی پیمان',
                                cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
                                icon: <Archive size={13} />,
                              }
                            : {
                                label: 'درخواست بازگردانی از بایگانی',
                                cls: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300',
                                icon: <RotateCcw size={13} />,
                              };

                      return (
                        <div
                          key={req.id}
                          className="bg-white dark:bg-slate-900/90 rounded-2xl border border-stone-200/90 dark:border-slate-800 overflow-hidden shadow-sm"
                        >
                          {/* Request Header */}
                          <div className="p-4 sm:p-5 border-b border-stone-100 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1.5 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black ${badgeMeta.cls}`}
                                >
                                  {badgeMeta.icon}
                                  <span>{badgeMeta.label}</span>
                                </span>
                                <span className="font-mono text-xs font-black text-amber-700 dark:text-amber-400">
                                  {req.contractNumber}
                                </span>
                                <span className="text-[11px] font-bold text-stone-400">·</span>
                                <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
                                  درخواست‌کننده: <strong className="text-stone-800 dark:text-slate-200">{req.requestedByName}</strong>
                                  {req.requestedByRole ? ` (${req.requestedByRole})` : ''}
                                </span>
                                <span className="text-[11px] font-bold text-stone-400 tabular-nums">
                                  · {req.requestedShamsiDate}
                                </span>
                              </div>
                              <h3 className="text-sm font-black text-stone-900 dark:text-white">
                                {req.projectTitle}
                              </h3>
                              <div className="text-xs font-bold text-stone-600 dark:text-slate-300 bg-stone-50 dark:bg-slate-800/60 px-3 py-2 rounded-xl border border-stone-200/60 dark:border-slate-700/60">
                                <span className="text-stone-400 ml-1">علت درخواست:</span>
                                <span>{req.reason}</span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewingRequestId(isReviewing && reviewActionMode === 'REJECT' ? null : req.id);
                                  setReviewActionMode('REJECT');
                                  setRequestReviewNote('');
                                }}
                                className="px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <XCircle size={14} />
                                <span>رد درخواست</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onApproveChangeRequest(req)}
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                              >
                                <CheckCircle2 size={14} />
                                <span>تأیید و اعمال تغییر</span>
                              </button>
                            </div>
                          </div>

                          {/* Exact Field-Level Diff Display */}
                          {grouped.length > 0 && (
                            <div className="p-4 sm:p-5 bg-stone-50/50 dark:bg-slate-950/40 space-y-3">
                              <div className="text-[11px] font-black text-stone-500 dark:text-slate-400">
                                گزارش دقیق بخش‌ها و فیلدهای تغییریافته (مقدار فعلی ← مقدار پیشنهادی):
                              </div>
                              <div className="space-y-2.5">
                                {grouped.map(([sectionLabel, items]) => (
                                  <div
                                    key={sectionLabel}
                                    className="rounded-xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                                  >
                                    <div className="px-3.5 py-2 bg-stone-100/70 dark:bg-slate-800/70 border-b border-stone-200/70 dark:border-slate-800 text-[11px] font-black text-stone-700 dark:text-slate-200 flex items-center justify-between">
                                      <span>{sectionLabel}</span>
                                      <span className="text-[10px] font-bold text-stone-500 tabular-nums">
                                        {items.length.toLocaleString('fa-IR')} مورد
                                      </span>
                                    </div>
                                    <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                                      {items.map((d) => (
                                        <div
                                          key={d.id}
                                          className="px-3.5 py-2.5 grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-xs"
                                        >
                                          <div className="md:col-span-4 font-black text-stone-800 dark:text-slate-100">
                                            {d.fieldLabel}
                                          </div>
                                          <div className="md:col-span-8 flex flex-wrap items-center gap-2 text-[11px] font-bold">
                                            <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 line-through">
                                              {d.oldValue}
                                            </span>
                                            <ArrowLeft size={13} className="text-stone-400 shrink-0" />
                                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-black">
                                              {d.newValue}
                                            </span>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Inline Reject Reason Box */}
                          {isReviewing && reviewActionMode === 'REJECT' && (
                            <div className="px-5 py-3.5 bg-rose-50/70 dark:bg-rose-950/25 border-t border-rose-200/80 dark:border-rose-800/60 flex flex-wrap items-center gap-2.5">
                              <input
                                type="text"
                                value={requestReviewNote}
                                onChange={(e) => setRequestReviewNote(e.target.value)}
                                placeholder="علت رد درخواست تغییر را بنویسید (به درخواست‌کننده اعلام می‌شود)..."
                                className="flex-1 min-w-[220px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-rose-500"
                              />
                              <button
                                type="button"
                                disabled={requestReviewNote.trim().length < 3}
                                onClick={() => {
                                  onRejectChangeRequest(req, requestReviewNote.trim());
                                  setReviewingRequestId(null);
                                  setRequestReviewNote('');
                                }}
                                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-black cursor-pointer"
                              >
                                ثبت رد درخواست
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: SYSTEM-ADMIN-ONLY CHANGE AUDIT REPORT */}
      {activeSubTab === 'reports' && (
        <div className="space-y-4">
          {/* Filter & Export Bar */}
          <div className="bg-white dark:bg-slate-900/90 rounded-2xl border border-stone-200/90 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجو در نام قرارداد، کاربر، فیلد یا مقدار تغییریافته..."
                  className="w-full pr-9 pl-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800/70 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500"
                />
              </div>

              <select
                value={filterProjectId}
                onChange={(e) => setFilterProjectId(e.target.value)}
                className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800/70 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500 max-w-[220px]"
              >
                <option value="ALL">همه قراردادها</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.contractNumber || p.id})
                  </option>
                ))}
              </select>

              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value as any)}
                className="px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800/70 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
              >
                <option value="ALL">همه رخدادهای حاکمیتی</option>
                <option value="APPROVALS">تأییدیه‌های شروع قرارداد</option>
                <option value="EDITS">ویرایش‌ها و درخواست‌های تغییر</option>
                <option value="ARCHIVE">بایگانی و بازگردانی</option>
                <option value="SECURITY">حذف قطعی و پشتیبان‌گیری</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={filteredAudits.length === 0}
                onClick={() => ContractGovernanceService.exportContractChangeAuditExcel(filteredAudits)}
                className="px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 disabled:opacity-40 text-emerald-800 dark:text-emerald-300 text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileSpreadsheet size={15} />
                <span>خروجی اکسل تغییرات</span>
              </button>
              <button
                type="button"
                disabled={filteredAudits.length === 0}
                onClick={() => setIsPrintModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-stone-950 text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
              >
                <Printer size={15} />
                <span>چاپ / PDF رسمی گزارش</span>
              </button>
            </div>
          </div>

          {/* Audit Records Timeline */}
          {filteredAudits.length === 0 ? (
            <div className="bg-white dark:bg-slate-900/90 rounded-2xl border border-stone-200/90 dark:border-slate-800 p-10 text-center space-y-2">
              <History size={28} className="text-stone-400 mx-auto" />
              <div className="text-sm font-black text-stone-800 dark:text-slate-100">
                رخداد تغییری مطابق فیلتر انتخاب‌شده یافت نشد
              </div>
              <p className="text-xs font-bold text-stone-500 dark:text-slate-400">
                از این پس تمام ثبت‌های جدید، تأیید/ردها، ویرایش‌های مستقیم یا درخواستی، بایگانی‌ها، حذف‌ها و پشتیبان‌گیری‌ها با ریز تفاوت‌ها در این گزارش ثبت می‌شوند.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredAudits.map((rec) => {
                const hasDiffs = (rec.diffs?.length || 0) > 0;
                const isExpanded = expandedAuditIds[rec.id] ?? (hasDiffs && rec.diffs.length <= 6);
                const grouped = groupDiffsBySection(rec.diffs || []);
                const isWarningTone =
                  rec.eventType.includes('REJECTED') || rec.eventType === 'HARD_DELETE';
                const isSuccessTone =
                  rec.eventType.includes('APPROVED') || rec.eventType === 'DIRECT_RESTORE';

                return (
                  <div
                    key={rec.id}
                    className="bg-white dark:bg-slate-900/90 rounded-2xl border border-stone-200/90 dark:border-slate-800 overflow-hidden"
                  >
                    <div
                      onClick={() => hasDiffs && toggleExpandAudit(rec.id)}
                      className={`p-4 flex flex-wrap items-start justify-between gap-3 ${
                        hasDiffs ? 'cursor-pointer hover:bg-stone-50/70 dark:hover:bg-slate-800/40' : ''
                      }`}
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                              isWarningTone
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : isSuccessTone
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {getAuditEventTypeLabel(rec.eventType)}
                          </span>
                          <span className="font-mono text-[11px] font-black text-amber-700 dark:text-amber-400">
                            {rec.contractNumber}
                          </span>
                          <span className="text-xs font-black text-stone-900 dark:text-white">
                            {rec.projectTitle}
                          </span>
                        </div>

                        <p className="text-xs font-bold text-stone-600 dark:text-slate-300">
                          {rec.summary}
                        </p>

                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-stone-400 tabular-nums">
                          <span>
                            اقدام‌کننده: <strong className="text-stone-700 dark:text-slate-200">{rec.actorName}</strong>
                          </span>
                          {rec.reviewedByName && (
                            <span>
                              بررسی مدیر کل: <strong className="text-emerald-700 dark:text-emerald-400">{rec.reviewedByName}</strong>
                            </span>
                          )}
                          <span>
                            {rec.shamsiDate} {rec.timeText ? `· ${rec.timeText}` : ''}
                          </span>
                          {rec.reason && (
                            <span className="text-stone-500 dark:text-slate-400">
                              علت: {rec.reason}
                            </span>
                          )}
                          {rec.reviewNote && (
                            <span className="text-amber-700 dark:text-amber-400">
                              یادداشت مدیر کل: {rec.reviewNote}
                            </span>
                          )}
                        </div>
                      </div>

                      {hasDiffs && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpandAudit(rec.id);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 text-[11px] font-black text-stone-700 dark:text-slate-200 flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <span>{rec.diffs.length.toLocaleString('fa-IR')} تغییر دقیق</span>
                          {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                      )}
                    </div>

                    {hasDiffs && isExpanded && (
                      <div className="px-4 pb-4 pt-1 border-t border-stone-100 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-950/30 space-y-2">
                        {grouped.map(([sectionLabel, items]) => (
                          <div key={sectionLabel} className="space-y-1">
                            <div className="text-[10px] font-black text-stone-500 dark:text-slate-400 pt-1">
                              {sectionLabel}
                            </div>
                            <div className="rounded-xl border border-stone-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-stone-100 dark:divide-slate-800/70">
                              {items.map((d) => (
                                <div
                                  key={d.id}
                                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                >
                                  <span className="font-black text-stone-800 dark:text-slate-100">
                                    {d.fieldLabel}
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1.5 font-bold">
                                    <span className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 line-through">
                                      {d.oldValue}
                                    </span>
                                    <ArrowLeft size={12} className="text-stone-400" />
                                    <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-black">
                                      {d.newValue}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Standardized Official A4 Print Preview Modal for Change Audit Report */}
      {isPrintModalOpen && auditReportParts && (
        <div
          className="fixed inset-0 z-[125] flex items-center justify-center p-3 md:p-6 bg-black/70 backdrop-blur-md animate-fadeIn"
          dir="rtl"
          onClick={() => setIsPrintModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-6xl rounded-3xl shadow-2xl border border-stone-200 dark:border-slate-800 flex flex-col max-h-[95vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-stone-50 dark:bg-slate-800/60 print:hidden shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldAlert size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="font-black text-sm text-stone-900 dark:text-white truncate">
                  پیش‌نمایش چاپ گزارش رسمی حسابرسی تغییرات قراردادها (مدیر کل سیستم)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-xl bg-stone-200/70 dark:bg-slate-900 p-0.5 border border-stone-300/70 dark:border-slate-700 text-[11px] font-black">
                  <button
                    type="button"
                    onClick={() => setPrintOrientation('portrait')}
                    className={`px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                      printOrientation === 'portrait'
                        ? 'bg-white dark:bg-slate-800 text-stone-900 dark:text-white shadow-sm'
                        : 'text-stone-500 dark:text-slate-400'
                    }`}
                  >
                    عمودی A4
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintOrientation('landscape')}
                    className={`px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                      printOrientation === 'landscape'
                        ? 'bg-white dark:bg-slate-800 text-stone-900 dark:text-white shadow-sm'
                        : 'text-stone-500 dark:text-slate-400'
                    }`}
                  >
                    افقی A4
                  </button>
                </div>

                <OfficialPdfDownloadButton payload={auditReportParts} />

                <button
                  type="button"
                  onClick={() =>
                    triggerSynchronousPortalPrint(
                      auditReportParts.portalCss,
                      auditReportParts.bodyHtml,
                      auditReportParts.title,
                      auditReportParts.standaloneHtml,
                      auditReportParts.docCode,
                    )
                  }
                  className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-black text-xs rounded-xl transition-all shadow-md shadow-amber-500/20 cursor-pointer"
                >
                  <Printer size={16} />
                  <span>چاپ رسمی</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsPrintModalOpen(false)}
                  className="p-2 rounded-xl hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-500 dark:text-slate-400 transition-colors cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 md:p-8 bg-stone-200/80 dark:bg-slate-950">
              <div
                className={`bg-white rounded-2xl shadow-xl border border-stone-300 mx-auto overflow-hidden ${
                  printOrientation === 'landscape' ? 'max-w-[297mm]' : 'max-w-[210mm]'
                }`}
              >
                <iframe
                  key={`audit_print_${printOrientation}_${filteredAudits.length}`}
                  ref={iframeRef}
                  title={auditReportParts.title}
                  srcDoc={auditReportParts.standaloneHtml}
                  style={{
                    width: '100%',
                    height: printOrientation === 'landscape' ? 860 : 1120,
                    border: 0,
                    display: 'block',
                    backgroundColor: '#ffffff',
                  }}
                  onLoad={() => {
                    const iframeDoc = iframeRef.current?.contentDocument;
                    if (iframeDoc && iframeDoc.body && iframeRef.current) {
                      iframeRef.current.style.height = `${Math.max(
                        printOrientation === 'landscape' ? 860 : 1120,
                        iframeDoc.documentElement.scrollHeight + 24,
                      )}px`;
                    }
                  }}
                />
              </div>
            </div>
          </div>

          <OfficialPrintPortal
            portalCss={auditReportParts.portalCss}
            bodyHtml={auditReportParts.bodyHtml}
            title={auditReportParts.title}
          />
        </div>
      )}
    </div>
  );
};
