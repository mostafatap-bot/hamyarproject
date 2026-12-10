import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Project } from '../../../types';
import {
  OfficialPrintOrientation,
  areDocsLockedForSender,
  triggerOfficialReportPrint,
} from '../../../services/officialReportTemplate';
import {
  ExecutionReportConfig,
  ExecutionReportKind,
  ExecutionScopeMode,
  ExecutionWorkflowFilter,
  ExecutionWorkspaceInput,
  buildOfficialExecutionReportParts,
  computeExecutionWorkspace,
  exportExecutionReportCsv,
} from '../../../services/executionReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

export interface ExecutionPrintModalInitialState {
  kind: ExecutionReportKind;
  targetReportId?: string;
  useActiveFilters?: boolean;
}

interface ExecutionOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialState: ExecutionPrintModalInitialState;
  project: Project | undefined;
  workspaceInput: ExecutionWorkspaceInput;
  hasActiveFilters: boolean;
  activeFiltersSummary?: string;
}

const REPORT_TABS: { kind: ExecutionReportKind; label: string; shortLabel: string }[] = [
  {
    kind: 'SINGLE_REPORT',
    label: 'برگه رسمی گزارش روزانه عملیات کارگاهی (تکی)',
    shortLabel: 'گزارش روزانه (تکی)',
  },
  {
    kind: 'SUMMARY_PERIODIC',
    label: 'گزارش جامع دوره‌ای عملیات اجرایی و تجمیع کارکردها',
    shortLabel: 'گزارش کلی دوره‌ای',
  },
  {
    kind: 'MATERIALS_BALANCE',
    label: 'گزارش رسمی تراز و کاردکس مصالح کارگاهی (MRS / MIV / MRV)',
    shortLabel: 'تراز و کاردکس مصالح',
  },
  {
    kind: 'RESOURCES_FLEET',
    label: 'گزارش تحلیل منابع انسانی، پیمانکاران جزء و ناوگان ماشین‌آلات',
    shortLabel: 'منابع و ناوگان',
  },
  {
    kind: 'STOPPAGES_HSE',
    label: 'گزارش جامع توقفات، موانع اجرایی و انضباط ایمنی (HSE / TBT)',
    shortLabel: 'توقفات، موانع و HSE',
  },
  {
    kind: 'PROGRESS_CONTRACT',
    label: 'گزارش تحلیلی پیشرفت فیزیکی و پایش تخصصی قرارداد',
    shortLabel: 'پیشرفت و تحلیل پیمان',
  },
];

const WORKFLOW_FILTER_OPTIONS: { id: ExecutionWorkflowFilter; label: string }[] = [
  { id: 'ALL', label: 'همه وضعیت‌های گردش کار' },
  { id: 'APPROVED_ONLY', label: 'فقط گزارشات تاییدشده' },
  { id: 'IN_REVIEW_ONLY', label: 'فقط پرونده‌های در گردش بررسی' },
  { id: 'DRAFT_REJECTED', label: 'فقط پیش‌نویس و عودتی' },
];

const ExecutionOfficialPrintModal: React.FC<ExecutionOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  initialState,
  project,
  workspaceInput,
  hasActiveFilters,
  activeFiltersSummary,
}) => {
  const [activeKind, setActiveKind] = useState<ExecutionReportKind>(initialState.kind);
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>(
    initialState.kind === 'SINGLE_REPORT' ? 'portrait' : 'landscape',
  );
  const [selectedReportId, setSelectedReportId] = useState<string>(
    initialState.targetReportId || workspaceInput.allProjectReports[0]?.id || '',
  );
  const [scopeMode, setScopeMode] = useState<ExecutionScopeMode>(
    hasActiveFilters && initialState.useActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
  );
  const [workflowFilter, setWorkflowFilter] = useState<ExecutionWorkflowFilter>('ALL');

  // Content toggles for Single Daily Report
  const [includeLabor, setIncludeLabor] = useState<boolean>(true);
  const [includeMachinery, setIncludeMachinery] = useState<boolean>(true);
  const [includeWorkItems, setIncludeWorkItems] = useState<boolean>(true);
  const [includeMaterials, setIncludeMaterials] = useState<boolean>(true);
  const [includeProblems, setIncludeProblems] = useState<boolean>(true);
  const [includePhotos, setIncludePhotos] = useState<boolean>(true);
  const [includeCostPlusFinancials, setIncludeCostPlusFinancials] = useState<boolean>(true);
  const [includeDigitalSignatures, setIncludeDigitalSignatures] = useState<boolean>(true);

  const [zoom, setZoom] = useState<number>(82);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const initKind = initialState.kind;
    setActiveKind(initKind);
    setOrientation(initKind === 'SINGLE_REPORT' ? 'portrait' : 'landscape');
    setSelectedReportId(
      initialState.targetReportId || workspaceInput.allProjectReports[0]?.id || '',
    );
    setScopeMode(
      hasActiveFilters && initialState.useActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
    );
    setWorkflowFilter('ALL');
  }, [isOpen, initialState, hasActiveFilters, workspaceInput.allProjectReports]);

  const isSenderSigLocked = useMemo(() => {
    if (!isOpen) return false;
    let activeRecords: any[] = [];
    if (activeKind === 'SINGLE_REPORT') {
      const target =
        workspaceInput.allProjectReports.find((r) => r.id === selectedReportId) ||
        workspaceInput.allProjectReports[0];
      activeRecords = target ? [target] : [];
    } else {
      activeRecords =
        scopeMode === 'ACTIVE_FILTERS'
          ? workspaceInput.filteredProjectReports
          : workspaceInput.allProjectReports;
    }
    return areDocsLockedForSender(activeRecords, project);
  }, [isOpen, activeKind, selectedReportId, scopeMode, workspaceInput, project]);

  const effectiveIncludeDigitalSignatures = isSenderSigLocked || includeDigitalSignatures;

  const reportConfig: ExecutionReportConfig = useMemo(
    () => ({
      kind: activeKind,
      orientation,
      selectedReportId,
      scopeMode,
      workflowFilter,
      includeLabor,
      includeMachinery,
      includeWorkItems,
      includeMaterials,
      includeProblems,
      includePhotos,
      includeCostPlusFinancials,
      includeDigitalSignatures: effectiveIncludeDigitalSignatures,
      activeFiltersSummary:
        scopeMode === 'ACTIVE_FILTERS' ? activeFiltersSummary : undefined,
    }),
    [
      activeKind,
      orientation,
      selectedReportId,
      scopeMode,
      workflowFilter,
      includeLabor,
      includeMachinery,
      includeWorkItems,
      includeMaterials,
      includeProblems,
      includePhotos,
      includeCostPlusFinancials,
      effectiveIncludeDigitalSignatures,
      activeFiltersSummary,
    ],
  );

  const computedWorkspace = useMemo(() => {
    if (!isOpen) return null;
    return computeExecutionWorkspace(workspaceInput, reportConfig, project);
  }, [isOpen, workspaceInput, reportConfig, project]);

  const reportParts = useMemo(() => {
    if (!computedWorkspace) return null;
    return buildOfficialExecutionReportParts(project, computedWorkspace, reportConfig);
  }, [project, computedWorkspace, reportConfig]);

  if (!isOpen || !computedWorkspace || !reportParts) return null;

  const isEmpty =
    (activeKind === 'SINGLE_REPORT' && !computedWorkspace.targetReport) ||
    (activeKind === 'SUMMARY_PERIODIC' && computedWorkspace.scopedReports.length === 0) ||
    (activeKind === 'MATERIALS_BALANCE' &&
      computedWorkspace.unifiedMaterials.length === 0 &&
      computedWorkspace.scopedMaterialLedger.length === 0) ||
    (activeKind === 'RESOURCES_FLEET' &&
      computedWorkspace.subcontractorSummary.length === 0 &&
      computedWorkspace.fleetSummary.length === 0) ||
    (activeKind === 'STOPPAGES_HSE' &&
      computedWorkspace.nonRejectedScopedReports.length === 0 &&
      computedWorkspace.problemsLog.length === 0) ||
    (activeKind === 'PROGRESS_CONTRACT' &&
      computedWorkspace.progressMetrics.length === 0 &&
      computedWorkspace.nonRejectedScopedReports.length === 0);

  const currentTabInfo = REPORT_TABS.find((t) => t.kind === activeKind) || REPORT_TABS[0];
  const headerSubtitle = `${project?.title || 'پروژه'} · ${workspaceInput.allProjectReports.length.toLocaleString('fa-IR')} گزارش روزانه کارگاه · ${computedWorkspace.contractBadge}`;

  const handlePrint = () => {
    triggerOfficialReportPrint(reportParts);
  };

  const handleExportCsv = () => {
    exportExecutionReportCsv(project, computedWorkspace, reportConfig);
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  return (
    <div
      className="fixed inset-0 z-[180] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="execution-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1480px] h-[94vh] flex flex-col overflow-hidden">
        {/* Header */}
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="execution-print-modal-title"
                className="text-sm sm:text-base font-extrabold text-stone-900 dark:text-white truncate"
              >
                {currentTabInfo.label}
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
                {headerSubtitle}
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div className="hidden md:flex items-center gap-1 bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(55, z - 10))}
                  className="p-1 text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white rounded cursor-pointer"
                  title="کوچک‌نمایی"
                >
                  <ZoomOut size={15} />
                </button>
                <span className="text-[11px] font-bold text-stone-700 dark:text-slate-200 px-1.5 tabular-nums min-w-[44px] text-center">
                  {zoom.toLocaleString('fa-IR')}٪
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(125, z + 10))}
                  className="p-1 text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white rounded cursor-pointer"
                  title="بزرگ‌نمایی"
                >
                  <ZoomIn size={15} />
                </button>
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={isEmpty}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-700 text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
              >
                <FileSpreadsheet size={15} />
                <span>خروجی اکسل (CSV)</span>
              </button>

              <OfficialPdfDownloadButton payload={reportParts} disabled={isEmpty} />

              <button
                type="button"
                onClick={handlePrint}
                disabled={isEmpty}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-100 text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
              >
                <Printer size={15} />
                <span>چاپ رسمی</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl text-stone-500 hover:text-stone-900 dark:text-slate-400 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                title="بستن"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* 6-Tab Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {REPORT_TABS.map((tab) => {
              const isActive = activeKind === tab.kind;
              return (
                <button
                  key={tab.kind}
                  type="button"
                  onClick={() => {
                    setActiveKind(tab.kind);
                    setOrientation(tab.kind === 'SINGLE_REPORT' ? 'portrait' : 'landscape');
                  }}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer border ${
                    isActive
                      ? 'bg-stone-900 text-white border-stone-900 dark:bg-[#ffc745] dark:text-stone-950 dark:border-[#ffc745]'
                      : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.shortLabel}
                </button>
              );
            })}
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          <aside className="w-full lg:w-[320px] shrink-0 border-b lg:border-b-0 lg:border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center gap-2 text-xs font-extrabold text-stone-800 dark:text-slate-100 pb-2 border-b border-stone-200 dark:border-slate-800">
              <SlidersHorizontal size={15} />
              <span>تنظیمات قالب و محتوای گزارش</span>
            </div>

            {/* Single Report Selector */}
            {activeKind === 'SINGLE_REPORT' && workspaceInput.allProjectReports.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  گزارش روزانه انتخاب‌شده
                </label>
                <select
                  value={computedWorkspace.targetReport?.id || ''}
                  onChange={(e) => setSelectedReportId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.allProjectReports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.reportNumber} — مورخ {r.date}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Scope & Workflow Filter for Summary / Analytic Tabs */}
            {activeKind !== 'SINGLE_REPORT' && (
              <>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    دامنه گزارشات پروژه
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setScopeMode('ALL_PROJECT')}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        scopeMode === 'ALL_PROJECT'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      کل پروژه
                    </button>
                    <button
                      type="button"
                      disabled={!hasActiveFilters}
                      onClick={() => setScopeMode('ACTIVE_FILTERS')}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all disabled:opacity-40 cursor-pointer ${
                        scopeMode === 'ACTIVE_FILTERS'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      مطابق فیلتر صفحه
                    </button>
                  </div>
                  {scopeMode === 'ACTIVE_FILTERS' && activeFiltersSummary && (
                    <p className="text-[10.5px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 rounded-lg px-2.5 py-1.5 leading-relaxed">
                      فیلتر فعال: {activeFiltersSummary}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    فیلتر وضعیت گردش کار
                  </label>
                  <select
                    value={workflowFilter}
                    onChange={(e) => setWorkflowFilter(e.target.value as ExecutionWorkflowFilter)}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  >
                    {WORKFLOW_FILTER_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {/* Orientation */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                جهت صفحه چاپ (A4)
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    orientation === 'landscape'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  افقی (Landscape)
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    orientation === 'portrait'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  عمودی (Portrait)
                </button>
              </div>
            </div>

            {/* Single Daily Report Section Toggles */}
            {activeKind === 'SINGLE_REPORT' && (
              <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>جدول نیروی انسانی و اکیپ‌ها</span>
                  <input
                    type="checkbox"
                    checked={includeLabor}
                    onChange={(e) => setIncludeLabor(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>جدول ماشین‌آلات و تجهیزات</span>
                  <input
                    type="checkbox"
                    checked={includeMachinery}
                    onChange={(e) => setIncludeMachinery(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>ریز کارکرد احجام و عملیات اجرایی</span>
                  <input
                    type="checkbox"
                    checked={includeWorkItems}
                    onChange={(e) => setIncludeWorkItems(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>گردش مصالح پای کار</span>
                  <input
                    type="checkbox"
                    checked={includeMaterials}
                    onChange={(e) => setIncludeMaterials(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>موانع، مشکلات و ساعات توقف</span>
                  <input
                    type="checkbox"
                    checked={includeProblems}
                    onChange={(e) => setIncludeProblems(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>مستندات تصویری کارگاه</span>
                  <input
                    type="checkbox"
                    checked={includePhotos}
                    onChange={(e) => setIncludePhotos(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                {workspaceInput.contractType === 'COST_PLUS' && (
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300 cursor-pointer">
                    <span>درج ستون‌های مالی مدیریت پیمان</span>
                    <input
                      type="checkbox"
                      checked={includeCostPlusFinancials}
                      onChange={(e) => setIncludeCostPlusFinancials(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                )}
              </div>
            )}

            {/* Digital Signatures */}
            <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
              <label
                className={`flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 ${
                  isSenderSigLocked ? 'opacity-80 cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <span>درج خودکار جدول امضاهای سه‌جانبه</span>
                <input
                  type="checkbox"
                  checked={effectiveIncludeDigitalSignatures}
                  disabled={isSenderSigLocked}
                  onChange={(e) => {
                    if (!isSenderSigLocked) {
                      setIncludeDigitalSignatures(e.target.checked);
                    }
                  }}
                  className="w-4 h-4 accent-stone-900 cursor-pointer disabled:cursor-not-allowed"
                />
              </label>
              {isSenderSigLocked && (
                <p className="text-[10.5px] font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 rounded-lg px-2.5 py-1.5 leading-relaxed">
                  سند توسط شما امضا و به گیرنده ارسال شده است؛ تا زمان ارجاع مجدد به شما، امکان حذف امضا وجود ندارد.
                </p>
              )}
            </div>
          </aside>

          {/* Live A4 Paper Preview Area */}
          <main className="flex-1 min-w-0 bg-stone-200/80 dark:bg-slate-950 overflow-auto p-4 sm:p-6 flex justify-center items-start">
            {isEmpty ? (
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-8 max-w-md text-center my-auto space-y-4">
                <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
                  رکوردی برای نمایش در این گزارش یافت نشد
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  در این بخش مطابق دامنه یا فیلتر انتخاب‌شده داده‌ای وجود ندارد. می‌توانید محدوده را به «کل پروژه» بازگردانید یا تب دیگری را انتخاب کنید.
                </p>
                {scopeMode === 'ACTIVE_FILTERS' && (
                  <button
                    type="button"
                    onClick={() => setScopeMode('ALL_PROJECT')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    <span>نمایش کل گزارشات پروژه</span>
                  </button>
                )}
              </div>
            ) : (
              <div
                style={{
                  width: Math.round((paperWidthPx * zoom) / 100),
                  minHeight: Math.round((paperMinHeightPx * zoom) / 100),
                }}
                className="shrink-0 transition-all duration-150"
              >
                <div
                  style={{
                    width: paperWidthPx,
                    minHeight: paperMinHeightPx,
                    transform: `scale(${zoom / 100})`,
                    transformOrigin: 'top right',
                  }}
                  className="bg-white shadow-xl border border-stone-300"
                >
                  <iframe
                    ref={iframeRef}
                    title="پیش‌نمایش گزارش رسمی بخش اجرا"
                    srcDoc={reportParts.standaloneHtml}
                    style={{
                      width: '100%',
                      height: Math.max(paperMinHeightPx, 950),
                      border: 0,
                      display: 'block',
                      backgroundColor: '#ffffff',
                    }}
                    onLoad={() => {
                      const doc = iframeRef.current?.contentDocument;
                      if (doc && doc.body) {
                        const contentH = Math.max(
                          paperMinHeightPx,
                          doc.documentElement.scrollHeight + 24,
                        );
                        if (iframeRef.current) {
                          iframeRef.current.style.height = `${contentH}px`;
                        }
                      }
                    }}
                  />
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      <OfficialPrintPortal
        portalCss={reportParts.portalCss}
        bodyHtml={reportParts.bodyHtml}
        title={reportParts.title}
        enabled={!isEmpty}
      />
    </div>
  );
};

export default ExecutionOfficialPrintModal;
