import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Printer,
  X,
  FileSpreadsheet,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { Project } from '../../../types';
import {
  OfficialPrintOrientation,
  triggerSynchronousPortalPrint,
} from '../../../services/officialReportTemplate';
import {
  CbsBaselineReportConfig,
  CbsBaselineReportKind,
  CbsReportNode,
  buildOfficialCbsBaselineReportParts,
  exportCbsBaselineReportXlsx,
} from '../../../services/cbsReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

interface CbsEstimateOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project | undefined;
  allNodes: CbsReportNode[];
  visibleNodes: CbsReportNode[];
  getRealizedPct: (nodeId: string) => number;
  currentVersion: string;
  hasActiveFilters: boolean;
  activeFiltersSummary?: string;
}

const BASELINE_TABS: {
  kind: CbsBaselineReportKind;
  label: string;
  shortLabel: string;
  description: string;
}[] = [
  {
    kind: 'FULL_TREE',
    label: 'برآورد کامل ساختار شکست هزینه مبنا (کلیه سطوح)',
    shortLabel: 'ساختار کامل درختی',
    description: 'نمایش سلسله‌مراتبی کلیه سرفصل‌ها، زیرفصل‌ها و بسته‌های اجرایی مبنا',
  },
  {
    kind: 'ROOT_CHAPTERS',
    label: 'خلاصه مدیریتی برآورد به تفکیک سرفصل‌های اصلی',
    shortLabel: 'خلاصه سرفصل‌های اصلی',
    description: 'مناسب تاییدیه مدیریت: تراز بودجه، سهم وزنی و درصد پیشرفت سرفصل‌های ریشه',
  },
  {
    kind: 'LEAF_SCHEDULE',
    label: 'فهرست اجرایی بسته‌های کاری / مراحل پرداخت (بدون سرفصل تجمیعی)',
    shortLabel: 'فهرست بسته‌های اجرایی',
    description: 'جدول ردیف‌های اجرایی مستقیم (برگ‌ها) و مانده تعهد هر بسته یا مرحله',
  },
];

const CbsEstimateOfficialPrintModal: React.FC<CbsEstimateOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  project,
  allNodes,
  visibleNodes,
  getRealizedPct,
  currentVersion,
  hasActiveFilters,
  activeFiltersSummary,
}) => {
  const [kind, setKind] = useState<CbsBaselineReportKind>('FULL_TREE');
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>('landscape');
  const [scopeMode, setScopeMode] = useState<'ALL_PROJECT' | 'ACTIVE_FILTERS'>(
    hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
  );
  const [includeUnitPriceCols, setIncludeUnitPriceCols] = useState<boolean>(true);
  const [includeProgressCols, setIncludeProgressCols] = useState<boolean>(true);
  const [includeContractTermsBox, setIncludeContractTermsBox] = useState<boolean>(true);
  const [includeDigitalSignatures, setIncludeDigitalSignatures] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(85);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setScopeMode(hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT');
  }, [isOpen, hasActiveFilters]);

  const config: CbsBaselineReportConfig = useMemo(
    () => ({
      kind,
      orientation,
      scopeMode: hasActiveFilters ? scopeMode : 'ALL_PROJECT',
      includeUnitPriceCols,
      includeProgressCols,
      includeContractTermsBox,
      includeDigitalSignatures,
      activeFiltersSummary:
        scopeMode === 'ACTIVE_FILTERS' ? activeFiltersSummary : undefined,
    }),
    [
      kind,
      orientation,
      hasActiveFilters,
      scopeMode,
      includeUnitPriceCols,
      includeProgressCols,
      includeContractTermsBox,
      includeDigitalSignatures,
      activeFiltersSummary,
    ],
  );

  const reportParts = useMemo(() => {
    if (!isOpen) return null;
    return buildOfficialCbsBaselineReportParts({
      project,
      nodes: allNodes,
      visibleNodes,
      getRealizedPct,
      currentVersion,
      config,
    });
  }, [isOpen, project, allNodes, visibleNodes, getRealizedPct, currentVersion, config]);

  if (!isOpen || !reportParts) return null;

  const activeSourceCount =
    config.scopeMode === 'ACTIVE_FILTERS' ? visibleNodes.length : allNodes.length;
  const isEmpty = activeSourceCount === 0 || allNodes.length === 0;

  const currentTab = BASELINE_TABS.find((t) => t.kind === kind) || BASELINE_TABS[0];

  const handlePrint = () => {
    triggerSynchronousPortalPrint(
      reportParts.portalCss,
      reportParts.bodyHtml,
      `برآورد ساختار شکست مبنا - ${project?.title || ''}`,
      reportParts.standaloneHtml,
      reportParts.docCode,
    );
  };

  const handleExportXlsx = () => {
    exportCbsBaselineReportXlsx({
      project,
      nodes: allNodes,
      visibleNodes,
      getRealizedPct,
      config,
    });
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-2 sm:p-4 bg-stone-950/75 backdrop-blur-sm animate-fadeIn"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cbs-estimate-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1440px] h-[94vh] flex flex-col overflow-hidden">
        {/* Top Action Bar */}
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="cbs-estimate-print-modal-title"
                className="text-sm sm:text-base font-extrabold text-stone-900 dark:text-white truncate"
              >
                {currentTab.label}
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
                {project?.title || 'پروژه'} · نسخه مبنا: {currentVersion} ·{' '}
                {allNodes.length.toLocaleString('fa-IR')} گره ثبت‌شده
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div className="hidden md:flex items-center gap-1 bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(60, z - 10))}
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
                onClick={handleExportXlsx}
                disabled={isEmpty}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-700 text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
              >
                <FileSpreadsheet size={15} />
                <span>خروجی اکسل</span>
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

          {/* 3-Mode Tab Bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {BASELINE_TABS.map((tab) => {
              const isActive = kind === tab.kind;
              return (
                <button
                  key={tab.kind}
                  type="button"
                  onClick={() => setKind(tab.kind)}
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
          {/* Configuration Sidebar */}
          <aside className="w-full lg:w-[310px] shrink-0 border-b lg:border-b-0 lg:border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center gap-2 text-xs font-extrabold text-stone-800 dark:text-slate-100 pb-2 border-b border-stone-200 dark:border-slate-800">
              <SlidersHorizontal size={15} />
              <span>تنظیمات ساختار گزارش</span>
            </div>

            <p className="text-[11px] text-stone-500 dark:text-slate-400 leading-relaxed bg-white dark:bg-slate-800/70 border border-stone-200 dark:border-slate-700 rounded-xl p-2.5">
              {currentTab.description}
            </p>

            {/* Orientation */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                جهت کاغذ (A4)
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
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
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                    orientation === 'portrait'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  عمودی (Portrait)
                </button>
              </div>
            </div>

            {/* Scope Mode */}
            {kind !== 'ROOT_CHAPTERS' && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  محدوده ردیف‌های چاپی
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setScopeMode('ALL_PROJECT')}
                    className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                      scopeMode === 'ALL_PROJECT'
                        ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                        : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                    }`}
                  >
                    کل ساختار پروژه
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeMode('ACTIVE_FILTERS')}
                    disabled={!hasActiveFilters}
                    className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      scopeMode === 'ACTIVE_FILTERS'
                        ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                        : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                    }`}
                  >
                    فیلترهای فعلی صفحه
                  </button>
                </div>
                {hasActiveFilters &&
                  scopeMode === 'ACTIVE_FILTERS' &&
                  activeFiltersSummary && (
                    <p className="text-[10.5px] text-stone-600 dark:text-slate-300">
                      فیلتر فعال: {activeFiltersSummary}
                    </p>
                  )}
              </div>
            )}

            {/* Content Column Toggles */}
            <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
              <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                ستون‌ها و اجزای فرم رسمی
              </span>

              <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                <span>ستون‌های واحد، مقدار و فی واحد</span>
                <input
                  type="checkbox"
                  checked={includeUnitPriceCols}
                  onChange={(e) => setIncludeUnitPriceCols(e.target.checked)}
                  className="w-4 h-4 accent-stone-900 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                <span>ستون‌های تحقق فیزیکی و مانده (ETC)</span>
                <input
                  type="checkbox"
                  checked={includeProgressCols}
                  onChange={(e) => setIncludeProgressCols(e.target.checked)}
                  className="w-4 h-4 accent-stone-900 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                <span>کادر مشخصات پیمان و طرفین قرارداد</span>
                <input
                  type="checkbox"
                  checked={includeContractTermsBox}
                  onChange={(e) => setIncludeContractTermsBox(e.target.checked)}
                  className="w-4 h-4 accent-stone-900 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                <span>درج جدول امضاهای سه‌جانبه</span>
                <input
                  type="checkbox"
                  checked={includeDigitalSignatures}
                  onChange={(e) => setIncludeDigitalSignatures(e.target.checked)}
                  className="w-4 h-4 accent-stone-900 cursor-pointer"
                />
              </label>
            </div>
          </aside>

          {/* Live A4 Paper Preview */}
          <main className="flex-1 min-w-0 bg-stone-200/80 dark:bg-slate-950 overflow-auto p-4 sm:p-6 flex justify-center items-start">
            {isEmpty ? (
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-8 max-w-md text-center my-auto space-y-4">
                <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
                  {allNodes.length === 0
                    ? 'ساختار شکست مبنا برای این قرارداد تعریف نشده است'
                    : 'ردیفی با فیلترهای فعلی یافت نشد'}
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  {allNodes.length === 0
                    ? 'ابتدا ساختار شکست هزینه و بسته‌های کاری مبنا را از مدیریت قرارداد همگام‌سازی کنید.'
                    : 'در حال حاضر گره‌ای متناسب با فیلتر انتخاب‌شده برای چاپ وجود ندارد.'}
                </p>
                {allNodes.length > 0 && scopeMode === 'ACTIVE_FILTERS' && (
                  <button
                    type="button"
                    onClick={() => setScopeMode('ALL_PROJECT')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    <span>نمایش کل ساختار پروژه</span>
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
                    title="پیش‌نمایش گزارش رسمی برآورد ساختار شکست مبنا"
                    sandbox="allow-same-origin"
                    srcDoc={reportParts.standaloneHtml}
                    style={{
                      width: '100%',
                      height: Math.max(paperMinHeightPx, 900),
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
        enabled={!isEmpty}
      />
    </div>
  );
};

export default CbsEstimateOfficialPrintModal;
