import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModalPortal } from '../../../components/ui';
import {
  Printer,
  X,
  FileSpreadsheet,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  FileText,
  Ruler,
} from 'lucide-react';
import {
  EstimateItem,
  MetreRow,
  Project,
  ProjectMinute,
  Statement,
  VariationOrder,
  WorkPermit,
} from '../../../types';
import {
  areDocsLockedForSender,
  isBreakdownContractProject,
  triggerOfficialReportPrint,
} from '../../../services/officialReportTemplate';
import {
  CumulativeMetreReportConfig,
  MINUTE_CATEGORY_LABELS,
  MinutesSummaryReportConfig,
  MultiplierResolver,
  SingleMinuteReportConfig,
  buildOfficialCumulativeMetreReportParts,
  buildOfficialMinutesSummaryReportParts,
  buildOfficialSingleMinuteReportParts,
  computeCumulativeMetreReportData,
  computeMinutesSummaryReportData,
  computeSingleMinuteReportData,
  exportCumulativeMetreCsv,
  exportMinutesSummaryCsv,
  exportSingleMinuteCsv,
} from '../../../services/minutesReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

export type MinutesPrintTab = 'SUMMARY' | 'CUMULATIVE_METRE';

interface MinutesOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetMinute: ProjectMinute | null;
  initialReportTab?: MinutesPrintTab;
  project: Project | undefined;
  selectedProjectId: string;
  minutes: ProjectMinute[];
  metres: MetreRow[];
  statements: Statement[];
  estimates?: EstimateItem[];
  variations?: VariationOrder[];
  workPermits: WorkPermit[];
  cbsNodes?: any[];
  checkItemVisibility: (
    item: any,
    type: 'minute' | 'statement' | 'metre' | 'estimate',
  ) => boolean;
  getRowEffectivePrice: (row: any) => number;
  getMultipliers: MultiplierResolver;
  extractChapterFromRowCode: (itemCode?: string) => string;
  findPriceListItem?: (code: string, priceListId?: string) => any;
  activeFilters: {
    minStatusFilter: string;
    minWorkflowFilter?: string;
    minCategoryFilter?: string;
    minDisciplineFilter?: string;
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

const WORKFLOW_FILTER_LABELS: Record<string, string> = {
  APPROVED: 'تایید نهایی',
  IN_REVIEW: 'در جریان تایید',
  DRAFT: 'پیش‌نویس',
  REJECTED: 'عودت‌داده‌شده',
};

const MinutesOfficialPrintModal: React.FC<MinutesOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  targetMinute,
  initialReportTab = 'SUMMARY',
  project,
  selectedProjectId,
  minutes,
  metres,
  statements,
  estimates = [],
  variations = [],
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

  const [activeTab, setActiveTab] = useState<MinutesPrintTab>(initialReportTab);

  useEffect(() => {
    if (isOpen && !targetMinute) {
      setActiveTab(initialReportTab);
    }
  }, [isOpen, initialReportTab, targetMinute]);

  const hasActiveFilters = Boolean(
    activeFilters.minStatusFilter !== 'ALL' ||
      (activeFilters.minWorkflowFilter && activeFilters.minWorkflowFilter !== 'ALL') ||
      (activeFilters.minCategoryFilter && activeFilters.minCategoryFilter !== 'ALL') ||
      (activeFilters.minDisciplineFilter &&
        activeFilters.minDisciplineFilter !== 'ALL') ||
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
    if (activeFilters.minWorkflowFilter && activeFilters.minWorkflowFilter !== 'ALL') {
      parts.push(
        `وضعیت: ${WORKFLOW_FILTER_LABELS[activeFilters.minWorkflowFilter] || activeFilters.minWorkflowFilter}`,
      );
    }
    if (activeFilters.minCategoryFilter && activeFilters.minCategoryFilter !== 'ALL') {
      parts.push(
        `نوع: ${MINUTE_CATEGORY_LABELS[activeFilters.minCategoryFilter] || activeFilters.minCategoryFilter}`,
      );
    }
    if (
      activeFilters.minDisciplineFilter &&
      activeFilters.minDisciplineFilter !== 'ALL'
    ) {
      const plMatch = project?.priceLists?.find(
        (pl) => pl.id === activeFilters.minDisciplineFilter,
      );
      parts.push(`دفترچه: ${plMatch?.title || activeFilters.minDisciplineFilter}`);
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
  }, [activeFilters, isBreakdown, project?.priceLists]);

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
    workflowFilter: 'ALL_VALID',
    billingFilter: 'ALL',
    includeAuditColumns: true,
    includeChapterBreakdown: true,
    includeDigitalSignatures: true,
  });

  const [cumulativeConfig, setCumulativeConfig] = useState<CumulativeMetreReportConfig>({
    viewMode: 'AGGREGATED_ITEMS',
    orientation: 'landscape',
    scopeMode: hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
    workflowFilter: 'ALL_VALID',
    priceListFilter: 'ALL',
    includeEstimateComparison: !isBreakdown,
    includeChapterSummary: true,
    includeDimensions: !isBreakdown,
    includeAuditColumns: true,
    includeDigitalSignatures: true,
  });

  const orientation = isSingleMode
    ? singleConfig.orientation
    : activeTab === 'CUMULATIVE_METRE'
      ? cumulativeConfig.orientation
      : summaryConfig.orientation;

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  const [zoom, setZoom] = useState<number>(85);
  const [measuredDocHeight, setMeasuredDocHeight] = useState<number>(paperMinHeightPx);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const previewViewportRef = useRef<HTMLElement | null>(null);

  const fitZoomToViewport = useCallback(() => {
    const vp = previewViewportRef.current;
    if (!vp) return;
    const availableW = Math.max(320, vp.clientWidth - 48);
    const ideal = Math.floor((availableW / paperWidthPx) * 100);
    setZoom(Math.min(110, Math.max(45, ideal)));
  }, [paperWidthPx]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(fitZoomToViewport, 40);
    return () => window.clearTimeout(timer);
  }, [isOpen, orientation, activeTab, fitZoomToViewport]);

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

  const effectiveCumulativeConfig: CumulativeMetreReportConfig = useMemo(
    () => ({
      ...cumulativeConfig,
      activeFiltersSummary:
        cumulativeConfig.scopeMode === 'ACTIVE_FILTERS'
          ? activeFiltersSummary
          : undefined,
    }),
    [cumulativeConfig, activeFiltersSummary],
  );

  const singleData = useMemo(() => {
    if (!targetMinute) return null;
    return computeSingleMinuteReportData({
      minute: targetMinute,
      metres,
      statements,
      estimates,
      variations,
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
    estimates,
    variations,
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
    if (targetMinute || activeTab !== 'SUMMARY') return null;
    return computeMinutesSummaryReportData({
      minutes,
      metres,
      statements,
      estimates,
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
    activeTab,
    minutes,
    metres,
    statements,
    estimates,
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

  const cumulativeData = useMemo(() => {
    if (targetMinute || activeTab !== 'CUMULATIVE_METRE') return null;
    return computeCumulativeMetreReportData({
      minutes,
      metres,
      statements,
      estimates,
      variations,
      project,
      selectedProjectId,
      config: effectiveCumulativeConfig,
      cbsNodes,
      checkItemVisibility,
      getRowEffectivePrice,
      getMultipliers,
      extractChapterFromRowCode,
      findPriceListItem,
      activeFilters,
    });
  }, [
    targetMinute,
    activeTab,
    minutes,
    metres,
    statements,
    estimates,
    variations,
    project,
    selectedProjectId,
    effectiveCumulativeConfig,
    cbsNodes,
    checkItemVisibility,
    getRowEffectivePrice,
    getMultipliers,
    extractChapterFromRowCode,
    findPriceListItem,
    activeFilters,
  ]);

  const reportParts = useMemo(() => {
    if (isSingleMode && singleData) {
      return buildOfficialSingleMinuteReportParts(project, singleData, singleConfig);
    }
    if (!isSingleMode && activeTab === 'CUMULATIVE_METRE' && cumulativeData) {
      return buildOfficialCumulativeMetreReportParts(
        project,
        cumulativeData,
        effectiveCumulativeConfig,
      );
    }
    if (!isSingleMode && activeTab === 'SUMMARY' && summaryData) {
      return buildOfficialMinutesSummaryReportParts(
        project,
        summaryData,
        effectiveSummaryConfig,
      );
    }
    return null;
  }, [
    isSingleMode,
    activeTab,
    singleData,
    singleConfig,
    summaryData,
    effectiveSummaryConfig,
    cumulativeData,
    effectiveCumulativeConfig,
    project,
  ]);

  useEffect(() => {
    setMeasuredDocHeight(paperMinHeightPx);
  }, [paperMinHeightPx, reportParts?.standaloneHtml]);

  if (!isOpen || !reportParts) return null;

  const isCumulativeMode = !isSingleMode && activeTab === 'CUMULATIVE_METRE';
  const isEmpty = isSingleMode
    ? false
    : isCumulativeMode
      ? (cumulativeData?.totalRowCount || 0) === 0
      : (summaryData?.totalCount || 0) === 0;

  const csvDisabled = isSingleMode
    ? (singleData?.totalRowCount || 0) === 0
    : isCumulativeMode
      ? (cumulativeData?.totalRowCount || 0) === 0
      : (summaryData?.totalCount || 0) === 0;

  const currencyLabel = project?.currency || 'ریال';

  const headerTitle = isSingleMode
    ? isBreakdown
      ? `پیش‌نمایش و چاپ رسمی صورت‌جلسه پیشرفت و کارکرد شماره ${targetMinute?.number || ''}`
      : `پیش‌نمایش و چاپ رسمی صورت‌جلسه کارگاهی شماره ${targetMinute?.number || ''}`
    : isCumulativeMode
      ? isBreakdown
        ? 'گزارش تجمعی کارکرد کل پروژه (ساختار شکست پیمان)'
        : 'گزارش تجمعی ریزمتره کل پروژه (استاندارد چاپ رسمی)'
      : isBreakdown
        ? 'تنظیمات و پیش‌نمایش گزارش رسمی کل صورت‌جلسات ساختار شکست'
        : 'تنظیمات و پیش‌نمایش گزارش رسمی کل صورت‌جلسات کارگاهی';

  const headerSubtitle =
    isSingleMode && singleData
      ? isBreakdown
        ? `صورت‌جلسه شماره ${singleData.minute.number} · ${singleData.totalRowCount.toLocaleString('fa-IR')} ردیف کارکرد · مبلغ کل کارکرد: ${Math.round(singleData.totalWithCoeff).toLocaleString('fa-IR')} ${currencyLabel}`
        : `صورت‌جلسه شماره ${singleData.minute.number} · ${singleData.totalRowCount.toLocaleString('fa-IR')} ردیف ریزمتره · جمع با ضرایب: ${Math.round(singleData.totalWithCoeff).toLocaleString('fa-IR')} ${currencyLabel}`
      : isCumulativeMode && cumulativeData
        ? `${project?.title || 'پروژه'} · ${cumulativeData.includedMinuteCount.toLocaleString('fa-IR')} صورت‌جلسه · ${cumulativeData.uniqueItemCount.toLocaleString('fa-IR')} آیتم یکتا (${cumulativeData.totalRowCount.toLocaleString('fa-IR')} ردیف) · جمع با ضرایب: ${Math.round(cumulativeData.totalWithCoeff).toLocaleString('fa-IR')} ${currencyLabel}`
        : isBreakdown
          ? `${project?.title || 'پروژه'} · ${(summaryData?.validCount || 0).toLocaleString('fa-IR')} صورت‌جلسه معتبر (${(summaryData?.totalMetreRows || 0).toLocaleString('fa-IR')} ردیف کارکرد) · جمع کل: ${Math.round(summaryData?.totalWithCoeff || 0).toLocaleString('fa-IR')} ${currencyLabel}`
          : `${project?.title || 'پروژه'} · ${(summaryData?.validCount || 0).toLocaleString('fa-IR')} صورت‌جلسه معتبر (${(summaryData?.totalMetreRows || 0).toLocaleString('fa-IR')} ردیف ریزمتره) · جمع کل: ${Math.round(summaryData?.totalWithCoeff || 0).toLocaleString('fa-IR')} ${currencyLabel}`;

  const handlePrint = () => {
    triggerOfficialReportPrint(reportParts);
  };

  const handleExportCsv = () => {
    if (isSingleMode && singleData) {
      exportSingleMinuteCsv(project, singleData);
    } else if (isCumulativeMode && cumulativeData) {
      exportCumulativeMetreCsv(project, cumulativeData, effectiveCumulativeConfig);
    } else if (!isSingleMode && summaryData) {
      exportMinutesSummaryCsv(project, summaryData);
    }
  };

  const summaryDocsLocked = areDocsLockedForSender(
    (summaryData?.rows || []).map((r) => r.minute),
    project,
  );
  const cumulativeDocsLocked = areDocsLockedForSender(
    cumulativeData?.includedMinutes || [],
    project,
  );
  const singleDocsLocked = areDocsLockedForSender(
    targetMinute ? [targetMinute] : [],
    project,
  );

  const iframeKey = `${
    isSingleMode
      ? `s-${singleConfig.includeDigitalSignatures}-${singleConfig.orientation}`
      : isCumulativeMode
        ? `c-${cumulativeConfig.viewMode}-${cumulativeConfig.includeDigitalSignatures}-${cumulativeConfig.orientation}`
        : `m-${summaryConfig.mode}-${summaryConfig.includeDigitalSignatures}-${summaryConfig.orientation}`
  }-${reportParts.standaloneHtml.length}`;

  return (
    <ModalPortal adaptiveTheme>
      <div
        className="fixed inset-0 z-[130] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
        dir="rtl"
        role="dialog"
        aria-modal="true"
        data-modal="true"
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
              {headerTitle}
            </h2>
            <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
              {headerSubtitle}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-0.5 bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg px-1.5 py-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(45, z - 10))}
                className="p-1 text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white rounded cursor-pointer"
                title="کوچک‌نمایی"
              >
                <ZoomOut size={15} />
              </button>
              <span className="text-[11px] font-bold text-stone-700 dark:text-slate-200 px-1.5 tabular-nums min-w-[42px] text-center">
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
              <button
                type="button"
                onClick={fitZoomToViewport}
                className="mr-1 pr-1.5 border-r border-stone-300 dark:border-slate-600 text-[10.5px] font-bold text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="تناسب خودکار با عرض صفحه"
              >
                <Maximize2 size={12} />
                <span>تناسب</span>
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
          <aside className="w-full lg:w-[320px] shrink-0 border-b lg:border-b-0 lg:border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 p-4 space-y-5 overflow-y-auto">
            {!isSingleMode && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  نوع گزارش رسمی
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setActiveTab('SUMMARY')}
                    className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      activeTab === 'SUMMARY'
                        ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                        : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                    }`}
                  >
                    <FileText size={13} />
                    <span>جامع صورت‌جلسات</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('CUMULATIVE_METRE')}
                    className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      activeTab === 'CUMULATIVE_METRE'
                        ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                        : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                    }`}
                  >
                    <Ruler size={13} />
                    <span>تجمعی ریزمتره کل</span>
                  </button>
                </div>
              </div>
            )}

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
                      {isBreakdown ? 'کامل با ریز کارکرد' : 'کامل با ریزمتره'}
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
                      {isBreakdown ? 'روکش و سرفصل‌ها' : 'روکش و فصول'}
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
                          ? 'ستون‌های رسیدگی سه‌جانبه'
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
                        singleDocsLocked ? 'opacity-80 cursor-not-allowed' : 'cursor-pointer'
                      }`}
                    >
                      <span>درج خودکار جدول امضاهای سه‌جانبه</span>
                      <input
                        type="checkbox"
                        checked={
                          singleDocsLocked ? true : singleConfig.includeDigitalSignatures
                        }
                        disabled={singleDocsLocked}
                        onChange={(e) => {
                          if (singleDocsLocked) return;
                          setSingleConfig((prev) => ({
                            ...prev,
                            includeDigitalSignatures: e.target.checked,
                          }));
                        }}
                        className="w-4 h-4 accent-stone-900 disabled:cursor-not-allowed cursor-pointer"
                      />
                    </label>
                    {singleDocsLocked && (
                      <p className="text-[10.5px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 leading-relaxed">
                        سند توسط شما امضا و به گیرنده ارسال شده است؛ تا زمان ارجاع مجدد به شما، امکان حذف امضا وجود ندارد.
                      </p>
                    )}
                  </div>
                </div>
              </>
            ) : isCumulativeMode ? (
              <>
                {/* Cumulative Project Riz Metreh Sidebar Controls */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    نحوه چیدمان گزارش تجمعی
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setCumulativeConfig((prev) => ({
                          ...prev,
                          viewMode: 'AGGREGATED_ITEMS',
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        cumulativeConfig.viewMode === 'AGGREGATED_ITEMS'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      تجمعی کد به کد
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCumulativeConfig((prev) => ({
                          ...prev,
                          viewMode: 'DETAILED_ROWS',
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        cumulativeConfig.viewMode === 'DETAILED_ROWS'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      دفترچه ریز کامل
                    </button>
                  </div>
                  <p className="text-[10.5px] text-stone-500 dark:text-slate-400 leading-relaxed">
                    {cumulativeConfig.viewMode === 'AGGREGATED_ITEMS'
                      ? 'هر کد آیتم در هر دفترچه و فصل تجمیع شده و با مقدار برآورد پیمان مقایسه می‌شود.'
                      : 'تمامی ردیف‌های ریزمتره با ابعاد و شماره صورت‌جلسه به تفکیک دفترچه و فصل چاپ می‌شوند.'}
                  </p>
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
                        setCumulativeConfig((prev) => ({
                          ...prev,
                          orientation: 'landscape',
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        cumulativeConfig.orientation === 'landscape'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      افقی (Landscape)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCumulativeConfig((prev) => ({
                          ...prev,
                          orientation: 'portrait',
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        cumulativeConfig.orientation === 'portrait'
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
                    محدوده صورت‌جلسات مبنا
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setCumulativeConfig((prev) => ({
                          ...prev,
                          scopeMode: 'ALL_PROJECT',
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        cumulativeConfig.scopeMode === 'ALL_PROJECT'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      کل پروژه
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCumulativeConfig((prev) => ({
                          ...prev,
                          scopeMode: 'ACTIVE_FILTERS',
                        }))
                      }
                      disabled={!hasActiveFilters}
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        cumulativeConfig.scopeMode === 'ACTIVE_FILTERS'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      فیلترهای فعلی صفحه
                    </button>
                  </div>
                  {hasActiveFilters && cumulativeConfig.scopeMode === 'ACTIVE_FILTERS' && (
                    <p className="text-[10.5px] text-stone-600 dark:text-slate-300 leading-relaxed">
                      فیلتر فعال: {activeFiltersSummary}
                    </p>
                  )}
                </div>

                {/* Workflow Validity Filter */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    وضعیت تایید صورت‌جلسات مبنا
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setCumulativeConfig((prev) => ({
                          ...prev,
                          workflowFilter: 'ALL_VALID',
                        }))
                      }
                      className={`py-1.5 px-1 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        cumulativeConfig.workflowFilter === 'ALL_VALID'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      همه معتبر
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCumulativeConfig((prev) => ({
                          ...prev,
                          workflowFilter: 'IN_REVIEW_AND_APPROVED',
                        }))
                      }
                      className={`py-1.5 px-1 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        cumulativeConfig.workflowFilter === 'IN_REVIEW_AND_APPROVED'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      قطعی و جاری
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCumulativeConfig((prev) => ({
                          ...prev,
                          workflowFilter: 'APPROVED_ONLY',
                        }))
                      }
                      className={`py-1.5 px-1 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        cumulativeConfig.workflowFilter === 'APPROVED_ONLY'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      فقط قطعی
                    </button>
                  </div>
                </div>

                {/* PriceList Filter (when multiple books exist) */}
                {cumulativeData && cumulativeData.availablePriceLists.length > 1 && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="cum-pl-filter"
                      className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block"
                    >
                      {isBreakdown ? 'بخش کلان ساختار شکست' : 'تفکیک دفترچه / رشته'}
                    </label>
                    <select
                      id="cum-pl-filter"
                      value={cumulativeConfig.priceListFilter}
                      onChange={(e) =>
                        setCumulativeConfig((prev) => ({
                          ...prev,
                          priceListFilter: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-stone-500"
                    >
                      <option value="ALL">
                        همه دفترچه‌ها ({cumulativeData.availablePriceLists.length.toLocaleString('fa-IR')} مورد)
                      </option>
                      {cumulativeData.availablePriceLists.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.title} ({pl.rowCount.toLocaleString('fa-IR')} ردیف)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Cumulative Toggles */}
                <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    اجزای نمایش‌داده‌شده در گزارش
                  </span>

                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>
                      {isBreakdown
                        ? 'جدول خلاصه سرفصل‌ها'
                        : 'جدول خلاصه مالی دفترچه‌ها و فصول'}
                    </span>
                    <input
                      type="checkbox"
                      checked={cumulativeConfig.includeChapterSummary}
                      onChange={(e) =>
                        setCumulativeConfig((prev) => ({
                          ...prev,
                          includeChapterSummary: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>

                  {!isBreakdown && cumulativeConfig.viewMode === 'AGGREGATED_ITEMS' && (
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                      <span>مقایسه با برآورد پیمان و درصد جذب</span>
                      <input
                        type="checkbox"
                        checked={cumulativeConfig.includeEstimateComparison}
                        onChange={(e) =>
                          setCumulativeConfig((prev) => ({
                            ...prev,
                            includeEstimateComparison: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 accent-stone-900 cursor-pointer"
                      />
                    </label>
                  )}

                  {!isBreakdown && cumulativeConfig.viewMode === 'DETAILED_ROWS' && (
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                      <span>ستون‌های ابعاد متره (طول/عرض/ارتفاع)</span>
                      <input
                        type="checkbox"
                        checked={cumulativeConfig.includeDimensions}
                        onChange={(e) =>
                          setCumulativeConfig((prev) => ({
                            ...prev,
                            includeDimensions: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 accent-stone-900 cursor-pointer"
                      />
                    </label>
                  )}

                  {cumulativeData?.hasAudit &&
                    cumulativeConfig.viewMode === 'AGGREGATED_ITEMS' && (
                      <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                        <span>ستون مقدار پیشنهادی پیمانکار</span>
                        <input
                          type="checkbox"
                          checked={cumulativeConfig.includeAuditColumns}
                          onChange={(e) =>
                            setCumulativeConfig((prev) => ({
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
                        cumulativeDocsLocked
                          ? 'opacity-80 cursor-not-allowed'
                          : 'cursor-pointer'
                      }`}
                    >
                      <span>درج خودکار جدول امضاهای سه‌جانبه</span>
                      <input
                        type="checkbox"
                        checked={
                          cumulativeDocsLocked
                            ? true
                            : cumulativeConfig.includeDigitalSignatures
                        }
                        disabled={cumulativeDocsLocked}
                        onChange={(e) => {
                          if (cumulativeDocsLocked) return;
                          setCumulativeConfig((prev) => ({
                            ...prev,
                            includeDigitalSignatures: e.target.checked,
                          }));
                        }}
                        className="w-4 h-4 accent-stone-900 disabled:cursor-not-allowed cursor-pointer"
                      />
                    </label>
                    {cumulativeDocsLocked && (
                      <p className="text-[10.5px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 leading-relaxed">
                        سند توسط شما امضا و به گیرنده ارسال شده است؛ تا زمان ارجاع مجدد به شما، امکان حذف امضا وجود ندارد.
                      </p>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Aggregate Minutes Summary Mode */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    سطح جزئیات گزارش جامع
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
                      {isBreakdown ? 'خلاصه سرفصل‌ها' : 'خلاصه فصول'}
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
                  {hasActiveFilters && summaryConfig.scopeMode === 'ACTIVE_FILTERS' && (
                    <p className="text-[10.5px] text-stone-600 dark:text-slate-300 leading-relaxed">
                      فیلتر فعال: {activeFiltersSummary}
                    </p>
                  )}
                </div>

                {/* Workflow Filter */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    وضعیت تایید سازمانی
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        setSummaryConfig((prev) => ({
                          ...prev,
                          workflowFilter: 'ALL_VALID',
                        }))
                      }
                      className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        summaryConfig.workflowFilter === 'ALL_VALID'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      همه معتبر (بدون مردود)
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
                      قطعی و در جریان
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
                      فقط تایید نهایی
                    </button>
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
                      شامل عودت‌داده‌شده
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
                        summaryDocsLocked
                          ? 'opacity-80 cursor-not-allowed'
                          : 'cursor-pointer'
                      }`}
                    >
                      <span>درج خودکار جدول امضاهای سه‌جانبه</span>
                      <input
                        type="checkbox"
                        checked={
                          summaryDocsLocked
                            ? true
                            : summaryConfig.includeDigitalSignatures
                        }
                        disabled={summaryDocsLocked}
                        onChange={(e) => {
                          if (summaryDocsLocked) return;
                          setSummaryConfig((prev) => ({
                            ...prev,
                            includeDigitalSignatures: e.target.checked,
                          }));
                        }}
                        className="w-4 h-4 accent-stone-900 disabled:cursor-not-allowed cursor-pointer"
                      />
                    </label>
                    {summaryDocsLocked && (
                      <p className="text-[10.5px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 leading-relaxed">
                        سند توسط شما امضا و به گیرنده ارسال شده است؛ تا زمان ارجاع مجدد به شما، امکان حذف امضا وجود ندارد.
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}
          </aside>

          {/* Live A4 Preview Area — Exact Scaled Bounding Box (Zero Void, Zero RTL Clip) */}
          <main
            ref={previewViewportRef}
            className="flex-1 min-w-0 bg-stone-200/80 dark:bg-slate-950 overflow-auto p-4 sm:p-6 flex justify-center items-start"
          >
            {isEmpty ? (
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-8 max-w-md text-center my-auto space-y-4">
                <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
                  {isCumulativeMode
                    ? 'ردیف ریزمتره‌ای با فیلترهای انتخاب‌شده یافت نشد'
                    : 'صورت‌جلسه‌ای با فیلترهای انتخاب‌شده یافت نشد'}
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  {isCumulativeMode
                    ? 'در حال حاضر ردیف ریزمتره‌ای متناسب با محدوده، دفترچه یا وضعیت تایید انتخاب‌شده وجود ندارد.'
                    : 'در حال حاضر صورت‌جلسه‌ای متناسب با محدوده یا فیلتر وضعیت انتخاب‌شده برای چاپ وجود ندارد.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (isCumulativeMode) {
                      setCumulativeConfig((prev) => ({
                        ...prev,
                        scopeMode: 'ALL_PROJECT',
                        workflowFilter: 'ALL_VALID',
                        priceListFilter: 'ALL',
                      }));
                    } else {
                      setSummaryConfig((prev) => ({
                        ...prev,
                        scopeMode: 'ALL_PROJECT',
                        workflowFilter: 'ALL_VALID',
                        billingFilter: 'ALL',
                      }));
                    }
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                >
                  <RotateCcw size={14} />
                  <span>
                    {isCumulativeMode
                      ? 'نمایش کل ریزمتره‌های معتبر پروژه'
                      : 'نمایش کل صورت‌جلسات معتبر پروژه'}
                  </span>
                </button>
              </div>
            ) : (
              <div
                style={{
                  width: Math.round((paperWidthPx * zoom) / 100),
                  height: Math.round((measuredDocHeight * zoom) / 100),
                }}
                className="relative shrink-0 overflow-hidden bg-white shadow-xl border border-stone-300 dark:border-slate-700"
              >
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    right: 0,
                    width: paperWidthPx,
                    height: measuredDocHeight,
                    transform: `scale(${zoom / 100})`,
                    transformOrigin: 'top right',
                  }}
                >
                  <iframe
                    key={iframeKey}
                    ref={iframeRef}
                    title="پیش‌نمایش گزارش رسمی صورت‌جلسات و ریزمتره"
                    srcDoc={reportParts.standaloneHtml}
                    style={{
                      width: '100%',
                      height: measuredDocHeight,
                      border: 0,
                      display: 'block',
                      backgroundColor: '#ffffff',
                    }}
                    onLoad={() => {
                      const doc = iframeRef.current?.contentDocument;
                      if (doc && doc.documentElement) {
                        const contentH = Math.max(
                          paperMinHeightPx,
                          doc.documentElement.scrollHeight + 24,
                        );
                        setMeasuredDocHeight(contentH);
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
    </ModalPortal>
  );
};

export default MinutesOfficialPrintModal;
