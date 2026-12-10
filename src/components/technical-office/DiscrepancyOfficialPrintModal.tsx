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
  DiscrepancyReportConfig,
  DiscrepancyReportKind,
  DiscrepancyScopeMode,
  DiscrepancySubFilter,
  DiscrepancyWorkspaceInput,
  buildOfficialDiscrepancyReportParts,
  computeDiscrepancyWorkspace,
  exportDiscrepancyReportCsv,
} from '../../../services/discrepancyReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

interface DiscrepancyOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project | undefined;
  workspaceInput: DiscrepancyWorkspaceInput;
  initialSubFilter?: DiscrepancySubFilter;
  hasActiveFilters: boolean;
  activeFiltersSummary?: string;
}

const REPORT_TABS: { kind: DiscrepancyReportKind; label: string; shortLabel: string }[] = [
  {
    kind: 'COMPREHENSIVE',
    label: 'گزارش جامع کنترل مغایرت مقادیر و احجام (برآورد در برابر اجرا)',
    shortLabel: 'گزارش جامع مغایرت‌ها',
  },
  {
    kind: 'ARTICLE_29',
    label: 'ممیزی قراردادی ماده ۲۹ شرایط عمومی پیمان، ردیف‌های بالای ۱۲۵٪ و اقلام جدید',
    shortLabel: 'ماده ۲۹ و سقف ۱۲۵٪',
  },
  {
    kind: 'CHAPTER_SUMMARY',
    label: 'خلاصه مدیریتی و آنالیز مغایرت به تفکیک فهارس بها و فصول',
    shortLabel: 'خلاصه فصول و فهارس',
  },
  {
    kind: 'VARIATION_RECONCILIATION',
    label: 'گزارش تطبیق مغایرت اجرایی با دستور تغییر مقادیر (VO)',
    shortLabel: 'تطبیق با دستور تغییر (VO)',
  },
];

const SUB_FILTER_OPTIONS: { id: DiscrepancySubFilter; label: string }[] = [
  { id: 'ALL', label: 'همه اقلام برآورد و اجرا' },
  { id: 'DIFF_ONLY', label: 'فقط اقلام دارای مغایرت' },
  { id: 'OVER_25_PCT', label: 'ردیف‌های عبورکرده از ۱۲۵٪ برآورد' },
  { id: 'STARRED_NEW', label: 'اقلام ستاره‌دار، فاکتوری و جدید' },
  { id: 'DECREASED', label: 'اقلام کاهشی / کم‌کارکرد' },
];

const DiscrepancyOfficialPrintModal: React.FC<DiscrepancyOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  project,
  workspaceInput,
  initialSubFilter = 'ALL',
  hasActiveFilters,
  activeFiltersSummary,
}) => {
  const [activeKind, setActiveKind] = useState<DiscrepancyReportKind>('COMPREHENSIVE');
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>('landscape');
  const [scopeMode, setScopeMode] = useState<DiscrepancyScopeMode>(
    hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
  );
  const [subFilter, setSubFilter] = useState<DiscrepancySubFilter>(initialSubFilter);

  const [includeArticle29Bar, setIncludeArticle29Bar] = useState<boolean>(true);
  const [includeTypeSummaryCards, setIncludeTypeSummaryCards] = useState<boolean>(true);
  const [includePriceAndCoeffCols, setIncludePriceAndCoeffCols] = useState<boolean>(true);
  const [groupByPriceListAndType, setGroupByPriceListAndType] = useState<boolean>(true);
  const [includeDigitalSignatures, setIncludeDigitalSignatures] = useState<boolean>(true);

  const [zoom, setZoom] = useState<number>(82);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveKind('COMPREHENSIVE');
    setOrientation('landscape');
    setScopeMode(hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT');
    setSubFilter(hasActiveFilters ? 'ALL' : initialSubFilter);
  }, [isOpen, hasActiveFilters, initialSubFilter]);

  const isSenderSigLocked = useMemo(() => {
    if (!isOpen) return false;
    const docs = [
      ...(workspaceInput.estimates || []),
      ...(workspaceInput.variations || []),
    ];
    return areDocsLockedForSender(docs, project);
  }, [isOpen, workspaceInput.estimates, workspaceInput.variations, project]);

  const effectiveIncludeDigitalSignatures = isSenderSigLocked || includeDigitalSignatures;

  const reportConfig: DiscrepancyReportConfig = useMemo(
    () => ({
      kind: activeKind,
      orientation,
      scopeMode,
      subFilter,
      includeArticle29Bar,
      includeTypeSummaryCards,
      includePriceAndCoeffCols,
      groupByPriceListAndType,
      includeDigitalSignatures: effectiveIncludeDigitalSignatures,
      activeFiltersSummary:
        scopeMode === 'ACTIVE_FILTERS' ? activeFiltersSummary : undefined,
    }),
    [
      activeKind,
      orientation,
      scopeMode,
      subFilter,
      includeArticle29Bar,
      includeTypeSummaryCards,
      includePriceAndCoeffCols,
      groupByPriceListAndType,
      effectiveIncludeDigitalSignatures,
      activeFiltersSummary,
    ],
  );

  const computedWorkspace = useMemo(() => {
    if (!isOpen) return null;
    return computeDiscrepancyWorkspace(workspaceInput, reportConfig);
  }, [isOpen, workspaceInput, reportConfig]);

  const reportParts = useMemo(() => {
    if (!computedWorkspace) return null;
    return buildOfficialDiscrepancyReportParts(project, computedWorkspace, reportConfig);
  }, [project, computedWorkspace, reportConfig]);

  if (!isOpen || !computedWorkspace || !reportParts) return null;

  const isEmpty = computedWorkspace.scopedItems.length === 0;
  const currentTabInfo = REPORT_TABS.find((t) => t.kind === activeKind) || REPORT_TABS[0];
  const currency = project?.currency || 'ریال';
  const a29 = workspaceInput.article29;

  const headerSubtitle = `${project?.title || 'پروژه'} · ${a29.totalRowCount.toLocaleString('fa-IR')} ردیف برآورد و اجرا (${a29.diffRowCount.toLocaleString('fa-IR')} مغایرت) · خالص اختلاف: ${
    computedWorkspace.totals.diff > 0 ? '+' : ''
  }${Math.round(computedWorkspace.totals.diff).toLocaleString('fa-IR')} ${currency}`;

  const handlePrint = () => {
    triggerOfficialReportPrint(reportParts);
  };

  const handleExportCsv = () => {
    exportDiscrepancyReportCsv(project, computedWorkspace, reportConfig);
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="discrepancy-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1480px] h-[94vh] flex flex-col overflow-hidden">
        {/* Header */}
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="discrepancy-print-modal-title"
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

          {/* 4-Tab Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {REPORT_TABS.map((tab) => {
              const isActive = activeKind === tab.kind;
              return (
                <button
                  key={tab.kind}
                  type="button"
                  onClick={() => {
                    setActiveKind(tab.kind);
                    setOrientation('landscape');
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
              <span>تنظیمات قالب و دامنه گزارش</span>
            </div>

            {/* Scope Toggle */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                دامنه ردیف‌های گزارش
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
                  کل اقلام پروژه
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

            {/* Subgroup Filter */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                فیلتر نوع مغایرت اقلام
              </label>
              <select
                value={subFilter}
                onChange={(e) => setSubFilter(e.target.value as DiscrepancySubFilter)}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
              >
                {SUB_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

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

            {/* Per-Tab Content Toggles */}
            {activeKind === 'COMPREHENSIVE' && (
              <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>نوار خلاصه و شاخص‌های ماده ۲۹</span>
                  <input
                    type="checkbox"
                    checked={includeArticle29Bar}
                    onChange={(e) => setIncludeArticle29Bar(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>جدول خلاصه پایه / ستاره‌دار / فاکتوری</span>
                  <input
                    type="checkbox"
                    checked={includeTypeSummaryCards}
                    onChange={(e) => setIncludeTypeSummaryCards(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>تفکیک جداول بر اساس فهرست‌بها و نوع ردیف</span>
                  <input
                    type="checkbox"
                    checked={groupByPriceListAndType}
                    onChange={(e) => setGroupByPriceListAndType(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>ستون‌های بهای واحد و ضریب کل</span>
                  <input
                    type="checkbox"
                    checked={includePriceAndCoeffCols}
                    onChange={(e) => setIncludePriceAndCoeffCols(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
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

          {/* Live A4 Paper Preview */}
          <main className="flex-1 min-w-0 bg-stone-200/80 dark:bg-slate-950 overflow-auto p-4 sm:p-6 flex justify-center items-start">
            {isEmpty ? (
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-8 max-w-md text-center my-auto space-y-4">
                <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
                  ردیفی برای نمایش در این گزارش یافت نشد
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  در دامنه یا فیلتر انتخاب‌شده ردیفی وجود ندارد. می‌توانید فیلتر نوع مغایرت را روی «همه اقلام» یا دامنه را به «کل اقلام پروژه» بازگردانید.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setScopeMode('ALL_PROJECT');
                    setSubFilter('ALL');
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                >
                  <RotateCcw size={14} />
                  <span>نمایش کل اقلام پروژه</span>
                </button>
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
                    key={`disc-${reportParts.standaloneHtml.length}`}
                    ref={iframeRef}
                    title="پیش‌نمایش گزارش رسمی کنترل مغایرت"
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

export default DiscrepancyOfficialPrintModal;
