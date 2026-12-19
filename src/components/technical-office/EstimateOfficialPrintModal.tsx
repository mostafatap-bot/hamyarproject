import React, { useMemo, useRef, useState } from 'react';
import {
  Printer,
  X,
  FileSpreadsheet,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { EstimateItem, ItemType, Project } from '../../../types';
import {
  EstimateReportConfig,
  areDocsLockedForSender,
  buildOfficialEstimateReportParts,
  computeEstimateReportData,
  exportEstimateReportCsv,
  triggerOfficialReportPrint,
} from '../../../services/officialReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

interface EstimateOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project | undefined;
  selectedProjectId: string;
  estimates: EstimateItem[];
  checkItemVisibility: (item: any, type: 'minute' | 'statement' | 'metre' | 'estimate') => boolean;
  getMultipliers: (
    itemCode: string,
    itemType?: ItemType,
    independentCoef?: number,
  ) => {
    total: number;
    base?: number;
    chapterCoeff?: number;
    chapterCode?: string;
    regional?: number;
    overhead?: number;
    contractor?: number;
    equipment?: number;
    others?: number;
  };
  extractChapterFromRowCode: (itemCode?: string) => string;
  findPriceListItem?: (code: string, priceListId?: string) => any;
  activeFilters: {
    discipline: string;
    chapter: string;
    itemType: string;
    workflowStatus?: string;
    searchTerm: string;
  };
}

const DISCIPLINE_LABELS: Record<string, string> = {
  ALL: 'کل رشته‌ها',
  CIVIL: 'ابنیه',
  MECHANICAL: 'مکانیک',
  ELECTRICAL: 'برق',
  ROAD: 'راه و باند',
};

const TYPE_LABELS: Record<string, string> = {
  ALL: 'همه اقلام',
  NORMAL: 'پایه فهرست',
  STARRED: 'ستاره‌دار',
  INVOICE: 'فاکتوری',
};

const EstimateOfficialPrintModal: React.FC<EstimateOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  project,
  selectedProjectId,
  estimates,
  checkItemVisibility,
  getMultipliers,
  extractChapterFromRowCode,
  findPriceListItem,
  activeFilters,
}) => {
  const hasActiveFilters = Boolean(
    activeFilters.discipline !== 'ALL' ||
      activeFilters.chapter !== 'ALL' ||
      activeFilters.itemType !== 'ALL' ||
      (activeFilters.workflowStatus && activeFilters.workflowStatus !== 'ALL') ||
      activeFilters.searchTerm.trim() !== '',
  );

  const activeFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (activeFilters.discipline !== 'ALL') {
      parts.push(`رشته: ${DISCIPLINE_LABELS[activeFilters.discipline] || activeFilters.discipline}`);
    }
    if (activeFilters.chapter !== 'ALL') {
      parts.push(`فصل ${activeFilters.chapter}`);
    }
    if (activeFilters.itemType !== 'ALL') {
      parts.push(`نوع: ${TYPE_LABELS[activeFilters.itemType] || activeFilters.itemType}`);
    }
    if (activeFilters.workflowStatus && activeFilters.workflowStatus !== 'ALL') {
      const wfLabels: Record<string, string> = {
        APPROVED: 'تایید نهایی کارفرما',
        IN_REVIEW: 'در جریان بررسی',
        DRAFT: 'پیش‌نویس / عودت‌شده',
      };
      parts.push(`وضعیت: ${wfLabels[activeFilters.workflowStatus] || activeFilters.workflowStatus}`);
    }
    if (activeFilters.searchTerm.trim() !== '') {
      parts.push(`جستجو: «${activeFilters.searchTerm.trim()}»`);
    }
    return parts.join(' / ');
  }, [activeFilters]);

  const [config, setConfig] = useState<EstimateReportConfig>({
    mode: 'FULL',
    orientation: 'landscape',
    scopeMode: hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
    workflowFilter: 'ALL',
    includeWorkflowColumn: false,
    includeCoefficientsTable: true,
    includeDigitalSignatures: true,
  });

  const [zoom, setZoom] = useState<number>(85);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const effectiveConfig: EstimateReportConfig = useMemo(
    () => ({
      ...config,
      activeFiltersSummary:
        config.scopeMode === 'ACTIVE_FILTERS' ? activeFiltersSummary : undefined,
    }),
    [config, activeFiltersSummary],
  );

  const reportData = useMemo(
    () =>
      computeEstimateReportData({
        estimates,
        project,
        selectedProjectId,
        config: effectiveConfig,
        checkItemVisibility,
        getMultipliers,
        extractChapterFromRowCode,
        findPriceListItem,
        activeFilters,
      }),
    [
      estimates,
      project,
      selectedProjectId,
      effectiveConfig,
      checkItemVisibility,
      getMultipliers,
      extractChapterFromRowCode,
      findPriceListItem,
      activeFilters,
    ],
  );

  const reportParts = useMemo(
    () => buildOfficialEstimateReportParts(project, reportData, effectiveConfig),
    [project, reportData, effectiveConfig],
  );

  if (!isOpen) return null;

  const handlePrint = () => {
    triggerOfficialReportPrint(reportParts);
  };

  const handleExportCsv = () => {
    exportEstimateReportCsv(project, reportData);
  };

  const paperWidthPx = config.orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = config.orientation === 'landscape' ? 794 : 1122;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="estimate-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1440px] h-[94vh] flex flex-col overflow-hidden">
        {/* Top Action Bar */}
        <header className="px-5 py-3.5 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="estimate-print-modal-title"
              className="text-sm sm:text-base font-extrabold text-stone-900 dark:text-white truncate"
            >
              تنظیمات و پیش‌نمایش گزارش رسمی برآورد پیمان
            </h2>
            <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
              {project?.title || 'پروژه'} · {reportData.totalRowCount.toLocaleString('fa-IR')} ردیف · جمع با ضرایب:{' '}
              {Math.round(reportData.totalWithCoeff).toLocaleString('fa-IR')} {project?.currency || 'ریال'}
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Zoom Controls */}
            <div className="hidden md:flex items-center gap-1 bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg px-1.5 py-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(60, z - 10))}
                className="p-1 text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white rounded"
                title="کوچک‌نمایی"
              >
                <ZoomOut size={15} />
              </button>
              <span className="text-[11px] font-bold text-stone-700 dark:text-slate-200 px-1.5 tabular-nums min-w-[44px] text-center">
                {zoom.toLocaleString('fa-IR')}٪
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(120, z + 10))}
                className="p-1 text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white rounded"
                title="بزرگ‌نمایی"
              >
                <ZoomIn size={15} />
              </button>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={reportData.totalRowCount === 0}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-700 text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
            >
              <FileSpreadsheet size={15} />
              <span>خروجی اکسل (CSV)</span>
            </button>

            <OfficialPdfDownloadButton payload={reportParts} disabled={reportData.totalRowCount === 0} />

            <button
              type="button"
              onClick={handlePrint}
              disabled={reportData.totalRowCount === 0}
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
        </header>

        {/* Body: Right Configuration Panel + Left Live A4 Paper Preview */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* Configuration Sidebar */}
          <aside className="w-full lg:w-[310px] shrink-0 border-b lg:border-b-0 lg:border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center gap-2 text-xs font-extrabold text-stone-800 dark:text-slate-100 pb-2 border-b border-stone-200 dark:border-slate-800">
              <SlidersHorizontal size={15} />
              <span>تنظیمات ساختار گزارش</span>
            </div>

            {/* 1. Report Mode */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                سطح جزئیات گزارش
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, mode: 'FULL' }))}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                    config.mode === 'FULL'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  گزارش جامع کامل
                </button>
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, mode: 'SUMMARY' }))}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                    config.mode === 'SUMMARY'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  روکش و خلاصه فصول
                </button>
              </div>
              <p className="text-[10.5px] text-stone-500 dark:text-slate-400 leading-relaxed">
                {config.mode === 'FULL'
                  ? 'شامل روکش مالی، خلاصه فصول و جداول کامل ریز اقلام با جمع فصل‌به‌فصل'
                  : 'مناسب تاییدیه مدیریت: شامل ضرایب پیمان، تراز مالی و خلاصه فصول بدون ریز ردیف‌ها'}
              </p>
            </div>

            {/* 2. Page Orientation */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                جهت کاغذ (A4)
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, orientation: 'landscape' }))}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                    config.orientation === 'landscape'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  افقی (Landscape)
                </button>
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, orientation: 'portrait' }))}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                    config.orientation === 'portrait'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  عمودی (Portrait)
                </button>
              </div>
            </div>

            {/* 3. Scope */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                محدوده اقلام چاپی
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, scopeMode: 'ALL_PROJECT' }))}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                    config.scopeMode === 'ALL_PROJECT'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  کل اقلام پروژه
                </button>
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, scopeMode: 'ACTIVE_FILTERS' }))}
                  disabled={!hasActiveFilters}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    config.scopeMode === 'ACTIVE_FILTERS'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  فیلترهای فعلی صفحه
                </button>
              </div>
              {hasActiveFilters && config.scopeMode === 'ACTIVE_FILTERS' && (
                <p className="text-[10.5px] text-stone-600 dark:text-slate-300">
                  فیلتر فعال: {activeFiltersSummary}
                </p>
              )}
            </div>

            {/* 4. Workflow Approval Filter */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                فیلتر وضعیت تایید اقلام
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, workflowFilter: 'ALL' }))}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                    config.workflowFilter === 'ALL'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  تمامی اقلام ثبت‌شده
                </button>
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, workflowFilter: 'APPROVED_ONLY' }))}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                    config.workflowFilter === 'APPROVED_ONLY'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  فقط تایید نهایی
                </button>
              </div>
            </div>

            {/* 5. Content Toggles */}
            <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
              <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                اجزای نمایش‌داده‌شده در فرم
              </span>

              <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                <span>جدول شکست ضرایب پیمان</span>
                <input
                  type="checkbox"
                  checked={config.includeCoefficientsTable}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, includeCoefficientsTable: e.target.checked }))
                  }
                  className="w-4 h-4 accent-stone-900 cursor-pointer"
                />
              </label>

              {config.mode === 'FULL' && (
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>ستون وضعیت گردش کار در جدول</span>
                  <input
                    type="checkbox"
                    checked={config.includeWorkflowColumn}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, includeWorkflowColumn: e.target.checked }))
                    }
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
              )}

              <div className="space-y-1.5">
                <label
                  className={`flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 ${
                    areDocsLockedForSender(
                      reportData.rows.map((r) => r.item),
                      project,
                    )
                      ? 'opacity-80 cursor-not-allowed'
                      : 'cursor-pointer'
                  }`}
                >
                  <span>درج خودکار امضاهای الکترونیکی</span>
                  <input
                    type="checkbox"
                    checked={
                      areDocsLockedForSender(
                        reportData.rows.map((r) => r.item),
                        project,
                      )
                        ? true
                        : config.includeDigitalSignatures
                    }
                    disabled={areDocsLockedForSender(
                      reportData.rows.map((r) => r.item),
                      project,
                    )}
                    onChange={(e) => {
                      if (
                        areDocsLockedForSender(
                          reportData.rows.map((r) => r.item),
                          project,
                        )
                      )
                        return;
                      setConfig((prev) => ({
                        ...prev,
                        includeDigitalSignatures: e.target.checked,
                      }));
                    }}
                    className="w-4 h-4 accent-stone-900 disabled:cursor-not-allowed cursor-pointer"
                  />
                </label>
                {areDocsLockedForSender(
                  reportData.rows.map((r) => r.item),
                  project,
                ) && (
                  <p className="text-[10.5px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 leading-relaxed">
                    سند توسط شما امضا و به گیرنده ارسال شده است؛ تا زمان ارجاع مجدد به شما، امکان حذف امضا وجود ندارد.
                  </p>
                )}
              </div>
            </div>
          </aside>

          {/* Live A4 Preview Area */}
          <main className="flex-1 min-w-0 bg-stone-200/80 dark:bg-slate-950 overflow-auto p-4 sm:p-6 flex justify-center items-start">
            {reportData.totalRowCount === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-8 max-w-md text-center my-auto space-y-4">
                <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
                  موردی با فیلترهای انتخاب‌شده یافت نشد
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  در حال حاضر ردیفی متناسب با محدوده یا وضعیت تایید انتخاب‌شده برای چاپ وجود ندارد.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({
                      ...prev,
                      scopeMode: 'ALL_PROJECT',
                      workflowFilter: 'ALL',
                    }))
                  }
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
                    ref={iframeRef}
                    title="پیش‌نمایش گزارش رسمی برآورد پیمان"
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
        title={reportParts.title}
        enabled={reportData.totalRowCount > 0}
      />
    </div>
  );
};

export default EstimateOfficialPrintModal;
