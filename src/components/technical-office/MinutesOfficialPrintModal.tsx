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
import {
  MetreRow,
  Project,
  ProjectMinute,
  Statement,
  WorkPermit,
} from '../../../types';
import {
  areDocsLockedForSender,
  isBreakdownContractProject,
  triggerOfficialReportPrint,
} from '../../../services/officialReportTemplate';
import {
  MinutesSummaryReportConfig,
  MultiplierResolver,
  SingleMinuteReportConfig,
  buildOfficialMinutesSummaryReportParts,
  buildOfficialSingleMinuteReportParts,
  computeMinutesSummaryReportData,
  computeSingleMinuteReportData,
  exportMinutesSummaryCsv,
  exportSingleMinuteCsv,
} from '../../../services/minutesReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

interface MinutesOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetMinute: ProjectMinute | null;
  project: Project | undefined;
  selectedProjectId: string;
  minutes: ProjectMinute[];
  metres: MetreRow[];
  statements: Statement[];
  workPermits: WorkPermit[];
  cbsNodes?: any[];
  checkItemVisibility: (item: any, type: 'minute' | 'statement' | 'metre' | 'estimate') => boolean;
  getRowEffectivePrice: (row: any) => number;
  getMultipliers: MultiplierResolver;
  extractChapterFromRowCode: (itemCode?: string) => string;
  findPriceListItem?: (code: string, priceListId?: string) => any;
  activeFilters: {
    minStatusFilter: string;
    minChapterFilter: string;
    minLocationFilter: string;
    searchTerm: string;
  };
}

const getStatusFilterLabels = (isBreakdown: boolean): Record<string, string> => ({
  ALL: 'همه صورت‌جلسات',
  BILLED: 'منظور در صورت‌وضعیت',
  UNBILLED: 'آماده صورت‌وضعیت',
  EMPTY_METRE: isBreakdown ? 'فاقد ردیف کارکرد' : 'فاقد ریزمتره',
});

const MinutesOfficialPrintModal: React.FC<MinutesOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  targetMinute,
  project,
  selectedProjectId,
  minutes,
  metres,
  statements,
  workPermits,
  cbsNodes,
  checkItemVisibility,
  getRowEffectivePrice,
  getMultipliers,
  extractChapterFromRowCode,
  findPriceListItem,
  activeFilters,
}) => {
  const isSingleMode = Boolean(targetMinute);
  const isBreakdown = isBreakdownContractProject(project);

  const hasActiveFilters = Boolean(
    activeFilters.minStatusFilter !== 'ALL' ||
      activeFilters.minChapterFilter !== 'ALL' ||
      activeFilters.minLocationFilter !== 'ALL' ||
      activeFilters.searchTerm.trim() !== '',
  );

  const activeFiltersSummary = useMemo(() => {
    const statusLabels = getStatusFilterLabels(isBreakdown);
    const parts: string[] = [];
    if (activeFilters.minStatusFilter !== 'ALL') {
      parts.push(
        statusLabels[activeFilters.minStatusFilter] ||
          activeFilters.minStatusFilter,
      );
    }
    if (activeFilters.minChapterFilter !== 'ALL') {
      parts.push(
        `${isBreakdown ? 'سرفصل' : 'فصل'} ${activeFilters.minChapterFilter}`,
      );
    }
    if (activeFilters.minLocationFilter !== 'ALL') {
      parts.push(`جبهه کاری: ${activeFilters.minLocationFilter}`);
    }
    if (activeFilters.searchTerm.trim() !== '') {
      parts.push(`جستجو: «${activeFilters.searchTerm.trim()}»`);
    }
    return parts.join(' / ');
  }, [activeFilters, isBreakdown]);

  const [singleConfig, setSingleConfig] = useState<SingleMinuteReportConfig>({
    mode: 'FULL',
    orientation: 'landscape',
    includeDimensions: !isBreakdown,
    includeAuditComparison: true,
    includeCoefficientsTable: !isBreakdown,
    includeDigitalSignatures: true,
  });

  const [summaryConfig, setSummaryConfig] = useState<MinutesSummaryReportConfig>({
    mode: 'FULL',
    orientation: 'landscape',
    scopeMode: hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
    workflowFilter: 'ALL',
    billingFilter: 'ALL',
    includeAuditColumns: true,
    includeChapterBreakdown: true,
    includeDigitalSignatures: true,
  });

  const [zoom, setZoom] = useState<number>(85);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const effectiveSummaryConfig: MinutesSummaryReportConfig = useMemo(
    () => ({
      ...summaryConfig,
      activeFiltersSummary:
        summaryConfig.scopeMode === 'ACTIVE_FILTERS'
          ? activeFiltersSummary
          : undefined,
    }),
    [summaryConfig, activeFiltersSummary],
  );

  const singleData = useMemo(() => {
    if (!targetMinute) return null;
    return computeSingleMinuteReportData({
      minute: targetMinute,
      metres,
      statements,
      workPermits,
      project,
      selectedProjectId,
      config: singleConfig,
      cbsNodes,
      getRowEffectivePrice,
      getMultipliers,
      extractChapterFromRowCode,
      findPriceListItem,
    });
  }, [
    targetMinute,
    metres,
    statements,
    workPermits,
    project,
    selectedProjectId,
    singleConfig,
    cbsNodes,
    getRowEffectivePrice,
    getMultipliers,
    extractChapterFromRowCode,
    findPriceListItem,
  ]);

  const summaryData = useMemo(() => {
    if (targetMinute) return null;
    return computeMinutesSummaryReportData({
      minutes,
      metres,
      statements,
      project,
      selectedProjectId,
      config: effectiveSummaryConfig,
      cbsNodes,
      checkItemVisibility,
      getRowEffectivePrice,
      getMultipliers,
      extractChapterFromRowCode,
      activeFilters,
    });
  }, [
    targetMinute,
    minutes,
    metres,
    statements,
    project,
    selectedProjectId,
    effectiveSummaryConfig,
    cbsNodes,
    checkItemVisibility,
    getRowEffectivePrice,
    getMultipliers,
    extractChapterFromRowCode,
    activeFilters,
  ]);

  const reportParts = useMemo(() => {
    if (isSingleMode && singleData) {
      return buildOfficialSingleMinuteReportParts(project, singleData, singleConfig);
    }
    if (!isSingleMode && summaryData) {
      return buildOfficialMinutesSummaryReportParts(
        project,
        summaryData,
        effectiveSummaryConfig,
      );
    }
    return null;
  }, [
    isSingleMode,
    singleData,
    singleConfig,
    summaryData,
    effectiveSummaryConfig,
    project,
  ]);

  if (!isOpen || !reportParts) return null;

  const orientation = isSingleMode
    ? singleConfig.orientation
    : summaryConfig.orientation;

  const isEmpty = isSingleMode ? false : (summaryData?.totalCount || 0) === 0;
  const csvDisabled = isSingleMode
    ? (singleData?.totalRowCount || 0) === 0
    : (summaryData?.totalCount || 0) === 0;

  const headerSubtitle = isSingleMode && singleData
    ? isBreakdown
      ? `صورت‌جلسه شماره ${singleData.minute.number} · ${singleData.totalRowCount.toLocaleString('fa-IR')} ردیف کارکرد · مبلغ کل کارکرد: ${Math.round(singleData.totalWithCoeff).toLocaleString('fa-IR')} ${project?.currency || 'ریال'}`
      : `صورت‌جلسه شماره ${singleData.minute.number} · ${singleData.totalRowCount.toLocaleString('fa-IR')} ردیف ریزمتره · جمع با ضرایب: ${Math.round(singleData.totalWithCoeff).toLocaleString('fa-IR')} ${project?.currency || 'ریال'}`
    : isBreakdown
      ? `${project?.title || 'پروژه'} · ${(summaryData?.totalCount || 0).toLocaleString('fa-IR')} صورت‌جلسه (${(summaryData?.totalMetreRows || 0).toLocaleString('fa-IR')} ردیف کارکرد) · جمع کل: ${Math.round(summaryData?.totalWithCoeff || 0).toLocaleString('fa-IR')} ${project?.currency || 'ریال'}`
      : `${project?.title || 'پروژه'} · ${(summaryData?.totalCount || 0).toLocaleString('fa-IR')} صورت‌جلسه (${(summaryData?.totalMetreRows || 0).toLocaleString('fa-IR')} ردیف ریزمتره) · جمع کل: ${Math.round(summaryData?.totalWithCoeff || 0).toLocaleString('fa-IR')} ${project?.currency || 'ریال'}`;

  const handlePrint = () => {
    triggerOfficialReportPrint(reportParts);
  };

  const handleExportCsv = () => {
    if (isSingleMode && singleData) {
      exportSingleMinuteCsv(project, singleData);
    } else if (!isSingleMode && summaryData) {
      exportMinutesSummaryCsv(project, summaryData);
    }
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="minutes-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1440px] h-[94vh] flex flex-col overflow-hidden">
        {/* Top Action Bar */}
        <header className="px-5 py-3.5 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="minutes-print-modal-title"
              className="text-sm sm:text-base font-extrabold text-stone-900 dark:text-white truncate"
            >
              {isSingleMode
                ? isBreakdown
                  ? `پیش‌نمایش و چاپ رسمی صورت‌جلسه پیشرفت و کارکرد شماره ${targetMinute?.number || ''}`
                  : `پیش‌نمایش و چاپ رسمی صورت‌جلسه کارگاهی شماره ${targetMinute?.number || ''}`
                : isBreakdown
                  ? 'تنظیمات و پیش‌نمایش گزارش رسمی کل صورت‌جلسات ساختار شکست'
                  : 'تنظیمات و پیش‌نمایش گزارش رسمی کل صورت‌جلسات کارگاهی'}
            </h2>
            <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
              {headerSubtitle}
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
                onClick={() => setZoom((z) => Math.min(120, z + 10))}
                className="p-1 text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white rounded cursor-pointer"
                title="بزرگ‌نمایی"
              >
                <ZoomIn size={15} />
              </button>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={csvDisabled}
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
        </header>

        {/* Body: Right Configuration Sidebar + Left Live A4 Paper Preview */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          <aside className="w-full lg:w-[310px] shrink-0 border-b lg:border-b-0 lg:border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center gap-2 text-xs font-extrabold text-stone-800 dark:text-slate-100 pb-2 border-b border-stone-200 dark:border-slate-800">
              <SlidersHorizontal size={15} />
              <span>تنظیمات ساختار گزارش</span>
            </div>

            {isSingleMode ? (
              <>
                {/* Single Minute Mode */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    سطح جزئیات برگه صورت‌جلسه
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setSingleConfig((prev) => ({ ...prev, mode: 'FULL' }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        singleConfig.mode === 'FULL'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      {isBreakdown ? 'کامل با جدول ریز کارکرد' : 'کامل با جدول ریزمتره'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSingleConfig((prev) => ({ ...prev, mode: 'SUMMARY' }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        singleConfig.mode === 'SUMMARY'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      {isBreakdown ? 'روکش و خلاصه سرفصل‌ها' : 'روکش و خلاصه فصول'}
                    </button>
                  </div>
                </div>

                {/* Orientation */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    جهت کاغذ (A4)
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setSingleConfig((prev) => ({
                          ...prev,
                          orientation: 'landscape',
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        singleConfig.orientation === 'landscape'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      افقی (Landscape)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSingleConfig((prev) => ({
                          ...prev,
                          orientation: 'portrait',
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        singleConfig.orientation === 'portrait'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      عمودی (Portrait)
                    </button>
                  </div>
                </div>

                {/* Single Minute Toggles */}
                <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    اجزای نمایش‌داده‌شده در صورت‌جلسه
                  </span>

                  {!isBreakdown && singleConfig.mode === 'FULL' && (
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                      <span>ستون‌های ابعاد متره (طول/عرض/ارتفاع)</span>
                      <input
                        type="checkbox"
                        checked={singleConfig.includeDimensions}
                        onChange={(e) =>
                          setSingleConfig((prev) => ({
                            ...prev,
                            includeDimensions: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 accent-stone-900 cursor-pointer"
                      />
                    </label>
                  )}

                  {singleData?.hasAudit && singleConfig.mode === 'FULL' && (
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                      <span>
                        {isBreakdown
                          ? 'ستون‌های رسیدگی سه‌جانبه (پیمانکار / مشاور / کارفرما)'
                          : 'مقایسه حسابرسی (پیمانکار در برابر تایید)'}
                      </span>
                      <input
                        type="checkbox"
                        checked={singleConfig.includeAuditComparison}
                        onChange={(e) =>
                          setSingleConfig((prev) => ({
                            ...prev,
                            includeAuditComparison: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 accent-stone-900 cursor-pointer"
                      />
                    </label>
                  )}

                  {!isBreakdown && !singleData?.isCbs && (
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                      <span>جدول شکست ضرایب پیمان</span>
                      <input
                        type="checkbox"
                        checked={singleConfig.includeCoefficientsTable}
                        onChange={(e) =>
                          setSingleConfig((prev) => ({
                            ...prev,
                            includeCoefficientsTable: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 accent-stone-900 cursor-pointer"
                      />
                    </label>
                  )}

                  <div className="space-y-1.5">
                    <label
                      className={`flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 ${
                        areDocsLockedForSender(targetMinute ? [targetMinute] : [], project)
                          ? 'opacity-80 cursor-not-allowed'
                          : 'cursor-pointer'
                      }`}
                    >
                      <span>درج خودکار جدول امضاهای سه‌جانبه</span>
                      <input
                        type="checkbox"
                        checked={
                          areDocsLockedForSender(targetMinute ? [targetMinute] : [], project)
                            ? true
                            : singleConfig.includeDigitalSignatures
                        }
                        disabled={areDocsLockedForSender(targetMinute ? [targetMinute] : [], project)}
                        onChange={(e) => {
                          if (areDocsLockedForSender(targetMinute ? [targetMinute] : [], project))
                            return;
                          setSingleConfig((prev) => ({
                            ...prev,
                            includeDigitalSignatures: e.target.checked,
                          }));
                        }}
                        className="w-4 h-4 accent-stone-900 disabled:cursor-not-allowed cursor-pointer"
                      />
                    </label>
                    {areDocsLockedForSender(targetMinute ? [targetMinute] : [], project) && (
                      <p className="text-[10.5px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 leading-relaxed">
                        سند توسط شما امضا و به گیرنده ارسال شده است؛ تا زمان ارجاع مجدد به شما، امکان حذف امضا وجود ندارد.
                      </p>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Aggregate Minutes Mode */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    سطح جزئیات گزارش تجمعی
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({ ...prev, mode: 'FULL' }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.mode === 'FULL'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      گزارش جامع کامل
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          mode: 'SUMMARY',
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.mode === 'SUMMARY'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      {isBreakdown ? 'خلاصه مدیریتی و سرفصل‌ها' : 'خلاصه مدیریتی و فصول'}
                    </button>
                  </div>
                </div>

                {/* Orientation */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    جهت کاغذ (A4)
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          orientation: 'landscape',
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.orientation === 'landscape'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      افقی (Landscape)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          orientation: 'portrait',
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.orientation === 'portrait'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      عمودی (Portrait)
                    </button>
                  </div>
                </div>

                {/* Scope */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    محدوده صورت‌جلسات چاپی
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          scopeMode: 'ALL_PROJECT',
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.scopeMode === 'ALL_PROJECT'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      کل پروژه
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          scopeMode: 'ACTIVE_FILTERS',
                        }))
                      }
                      disabled={!hasActiveFilters}
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        summaryConfig.scopeMode === 'ACTIVE_FILTERS'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      فیلترهای فعلی صفحه
                    </button>
                  </div>
                  {hasActiveFilters &&
                    summaryConfig.scopeMode === 'ACTIVE_FILTERS' && (
                      <p className="text-[10.5px] text-stone-600 dark:text-slate-300">
                        فیلتر فعال: {activeFiltersSummary}
                      </p>
                    )}
                </div>

                {/* Workflow Filter */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    وضعیت تایید سازمانی
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          workflowFilter: 'ALL',
                        }))
                      }
                      className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.workflowFilter === 'ALL'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      همه
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          workflowFilter: 'IN_REVIEW_AND_APPROVED',
                        }))
                      }
                      className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.workflowFilter === 'IN_REVIEW_AND_APPROVED'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      قطعی و جاری
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          workflowFilter: 'APPROVED_ONLY',
                        }))
                      }
                      className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.workflowFilter === 'APPROVED_ONLY'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      فقط قطعی
                    </button>
                  </div>
                </div>

                {/* Billing Filter */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    وضعیت صورت‌وضعیت شدن
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          billingFilter: 'ALL',
                        }))
                      }
                      className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.billingFilter === 'ALL'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      همه
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          billingFilter: 'BILLED',
                        }))
                      }
                      className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.billingFilter === 'BILLED'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      منظور شده
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          billingFilter: 'UNBILLED',
                        }))
                      }
                      className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.billingFilter === 'UNBILLED'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      آماده ص.و
                    </button>
                  </div>
                </div>

                {/* Summary Toggles */}
                <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    اجزای نمایش‌داده‌شده در گزارش
                  </span>

                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>
                      {isBreakdown
                        ? 'خلاصه سرفصل‌ها و جبهه‌های کاری'
                        : 'خلاصه فصول و جبهه‌های کاری'}
                    </span>
                    <input
                      type="checkbox"
                      checked={summaryConfig.includeChapterBreakdown}
                      onChange={(e) =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          includeChapterBreakdown: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>

                  {summaryConfig.mode === 'FULL' && (
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                      <span>ستون‌های اختلاف حسابرسی</span>
                      <input
                        type="checkbox"
                        checked={summaryConfig.includeAuditColumns}
                        onChange={(e) =>
                          setSummaryConfig((prev) => ({
                            ...prev,
                            includeAuditColumns: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 accent-stone-900 cursor-pointer"
                      />
                    </label>
                  )}

                  <div className="space-y-1.5">
                    <label
                      className={`flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 ${
                        areDocsLockedForSender(
                          (summaryData?.rows || []).map((r) => r.minute),
                          project,
                        )
                          ? 'opacity-80 cursor-not-allowed'
                          : 'cursor-pointer'
                      }`}
                    >
                      <span>درج خودکار جدول امضاهای سه‌جانبه</span>
                      <input
                        type="checkbox"
                        checked={
                          areDocsLockedForSender(
                            (summaryData?.rows || []).map((r) => r.minute),
                            project,
                          )
                            ? true
                            : summaryConfig.includeDigitalSignatures
                        }
                        disabled={areDocsLockedForSender(
                          (summaryData?.rows || []).map((r) => r.minute),
                          project,
                        )}
                        onChange={(e) => {
                          if (
                            areDocsLockedForSender(
                              (summaryData?.rows || []).map((r) => r.minute),
                              project,
                            )
                          )
                            return;
                          setSummaryConfig((prev) => ({
                            ...prev,
                            includeDigitalSignatures: e.target.checked,
                          }));
                        }}
                        className="w-4 h-4 accent-stone-900 disabled:cursor-not-allowed cursor-pointer"
                      />
                    </label>
                    {areDocsLockedForSender(
                      (summaryData?.rows || []).map((r) => r.minute),
                      project,
                    ) && (
                      <p className="text-[10.5px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 leading-relaxed">
                        سند توسط شما امضا و به گیرنده ارسال شده است؛ تا زمان ارجاع مجدد به شما، امکان حذف امضا وجود ندارد.
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}
          </aside>

          {/* Live A4 Preview Area */}
          <main className="flex-1 min-w-0 bg-stone-200/80 dark:bg-slate-950 overflow-auto p-4 sm:p-6 flex justify-center items-start">
            {isEmpty ? (
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-8 max-w-md text-center my-auto space-y-4">
                <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
                  صورت‌جلسه‌ای با فیلترهای انتخاب‌شده یافت نشد
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  در حال حاضر صورت‌جلسه‌ای متناسب با محدوده یا فیلتر وضعیت انتخاب‌شده برای چاپ وجود ندارد.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setSummaryConfig((prev) => ({
                      ...prev,
                      scopeMode: 'ALL_PROJECT',
                      workflowFilter: 'ALL',
                      billingFilter: 'ALL',
                    }))
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                >
                  <RotateCcw size={14} />
                  <span>نمایش کل صورت‌جلسات پروژه</span>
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
                    key={`${isSingleMode ? singleConfig.includeDigitalSignatures : summaryConfig.includeDigitalSignatures}-${reportParts.standaloneHtml.length}`}
                    ref={iframeRef}
                    title="پیش‌نمایش گزارش رسمی صورت‌جلسات"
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
        enabled={!isEmpty}
      />
    </div>
  );
};

export default MinutesOfficialPrintModal;
