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
import {
  AdjustmentRecord,
  EstimateItem,
  MetreRow,
  Project,
  ProjectMinute,
  Statement,
  VariationOrder,
} from '../../../types';
import {
  OfficialPrintOrientation,
  areDocsLockedForSender,
  isBreakdownContractProject,
  triggerOfficialReportPrint,
} from '../../../services/officialReportTemplate';
import { MultiplierResolver } from '../../../services/minutesReportTemplate';
import {
  ComparisonChangeFilter,
  StatementReportKind,
  StatementsAllScope,
  StatementsAllWorkflowFilter,
  StatementsReportConfig,
  TeksaPeriodScope,
  TeksaViewStyle,
  buildOfficialStatementReportParts,
  computeStatementWorkspace,
  exportStatementReportCsv,
} from '../../../services/statementsReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

interface StatementsOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialKind: StatementReportKind;
  targetStatement: Statement | null;
  project: Project | undefined;
  selectedProjectId: string;
  statements: Statement[];
  minutes: ProjectMinute[];
  metres: MetreRow[];
  estimates: EstimateItem[];
  variations?: VariationOrder[];
  adjustments: AdjustmentRecord[];
  cbsNodes?: any[];
  checkItemVisibility: (item: any, type: 'minute' | 'statement' | 'metre' | 'estimate') => boolean;
  getRowEffectivePrice: (row: any) => number;
  getMultipliers: MultiplierResolver;
  findPriceListItem?: (code: string, priceListId?: string) => any;
  activeFilters: {
    stmtStatusFilter: string;
    stmtAdjustmentFilter: string;
    searchTerm: string;
  };
}

const REPORT_TABS_UNIT_PRICE: { kind: StatementReportKind; label: string; shortLabel: string }[] = [
  { kind: 'SUMMARY_ALL', label: 'گزارش جامع کل صورت‌وضعیت‌ها', shortLabel: 'کل صورت‌وضعیت‌ها' },
  { kind: 'SINGLE_COVER', label: 'روکش مالی و صورت‌حساب رسمی', shortLabel: 'روکش رسمی' },
  { kind: 'TEKSA_1_METRE', label: 'گزارش ۱: ریزمتره تفصیلی صورت‌وضعیت', shortLabel: '۱. ریزمتره تفصیلی' },
  { kind: 'TEKSA_2_SUMMARY_METRE', label: 'گزارش ۲: خلاصه متره اقلام', shortLabel: '۲. خلاصه متره' },
  { kind: 'TEKSA_3_FINANCIAL_ITEMS', label: 'گزارش ۳: خلاصه مالی اقلام', shortLabel: '۳. مالی اقلام' },
  { kind: 'TEKSA_4_FINANCIAL_CHAPTERS', label: 'گزارش ۴: خلاصه مالی فصول', shortLabel: '۴. مالی فصول' },
  { kind: 'TEKSA_5_FINANCIAL_BOOKS', label: 'گزارش ۵: خلاصه مالی دفترچه‌ها', shortLabel: '۵. مالی دفترچه‌ها' },
  { kind: 'COMPARISON', label: 'مقایسه تفصیلی با صورت‌وضعیت مبنا', shortLabel: 'مقایسه' },
];

const REPORT_TABS_BREAKDOWN: { kind: StatementReportKind; label: string; shortLabel: string }[] = [
  { kind: 'SUMMARY_ALL', label: 'گزارش جامع کل صورت‌وضعیت‌های پیمان', shortLabel: 'کل صورت‌وضعیت‌ها' },
  { kind: 'SINGLE_COVER', label: 'روکش مالی و صورت‌حساب رسمی دوره', shortLabel: 'روکش مالی رسمی' },
  { kind: 'TEKSA_1_METRE', label: 'گزارش ۱: ریز کارکرد ردیف‌ها (به تفکیک صورت‌جلسات)', shortLabel: '۱. ریز کارکرد ردیف‌ها' },
  { kind: 'TEKSA_2_SUMMARY_METRE', label: 'گزارش ۲: خلاصه پیشرفت فیزیکی و مقداری ردیف‌ها', shortLabel: '۲. خلاصه پیشرفت ردیف‌ها' },
  { kind: 'TEKSA_3_FINANCIAL_ITEMS', label: 'گزارش ۳: خلاصه مالی بسته‌های کاری (ردیف‌ها)', shortLabel: '۳. مالی بسته‌های کاری' },
  { kind: 'TEKSA_4_FINANCIAL_CHAPTERS', label: 'گزارش ۴: خلاصه مالی سرفصل‌های ساختار شکست', shortLabel: '۴. مالی سرفصل‌ها' },
  { kind: 'TEKSA_5_FINANCIAL_BOOKS', label: 'گزارش ۵: خلاصه مالی بخش‌های کلان (سطح ریشه)', shortLabel: '۵. مالی بخش‌های کلان' },
  { kind: 'COMPARISON', label: 'مقایسه و کنترل تغییرات دوره‌ای', shortLabel: 'مقایسه دوره‌ای' },
];

const getDefaultOrientationForKind = (kind: StatementReportKind): OfficialPrintOrientation =>
  kind === 'SINGLE_COVER' ? 'portrait' : 'landscape';

const STATUS_LABELS: Record<string, string> = {
  ALL: 'همه وضعیت‌ها',
  APPROVED: 'قطعی / تایید شده',
  IN_REVIEW: 'در جریان بررسی',
  DRAFT: 'پیش‌نویس',
};

const ADJ_LABELS: Record<string, string> = {
  ALL: 'همه',
  WITH_ADJ: 'دارای تعدیل',
  WITHOUT_ADJ: 'فاقد تعدیل',
};

const StatementsOfficialPrintModal: React.FC<StatementsOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  initialKind,
  targetStatement,
  project,
  selectedProjectId,
  statements,
  minutes,
  metres,
  estimates,
  variations = [],
  adjustments,
  cbsNodes,
  checkItemVisibility,
  getRowEffectivePrice,
  getMultipliers,
  findPriceListItem,
  activeFilters,
}) => {
  const isBreakdown = isBreakdownContractProject(project);
  const REPORT_TABS = isBreakdown ? REPORT_TABS_BREAKDOWN : REPORT_TABS_UNIT_PRICE;
  const projectStatements = useMemo(() => {
    const normalizeNum = (n?: string) => {
      const s = String(n || '0')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[^\d.-]/g, '');
      const parsed = parseInt(s, 10);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    return statements
      .filter(
        (s) =>
          String(s.projectId) === String(selectedProjectId) &&
          !(s as any).isArchived &&
          checkItemVisibility(s, 'statement'),
      )
      .sort((a, b) => normalizeNum(a.number) - normalizeNum(b.number));
  }, [statements, selectedProjectId, checkItemVisibility]);

  const hasActiveFilters = Boolean(
    activeFilters.stmtStatusFilter !== 'ALL' ||
      activeFilters.stmtAdjustmentFilter !== 'ALL' ||
      activeFilters.searchTerm.trim() !== '',
  );

  const activeFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (activeFilters.stmtStatusFilter !== 'ALL') {
      parts.push(STATUS_LABELS[activeFilters.stmtStatusFilter] || activeFilters.stmtStatusFilter);
    }
    if (activeFilters.stmtAdjustmentFilter !== 'ALL') {
      parts.push(ADJ_LABELS[activeFilters.stmtAdjustmentFilter] || activeFilters.stmtAdjustmentFilter);
    }
    if (activeFilters.searchTerm.trim() !== '') {
      parts.push(`جستجو: «${activeFilters.searchTerm.trim()}»`);
    }
    return parts.join(' / ');
  }, [activeFilters]);

  const [activeKind, setActiveKind] = useState<StatementReportKind>(initialKind);
  const [selectedStmtId, setSelectedStmtId] = useState<string>(targetStatement?.id || '');
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>(
    getDefaultOrientationForKind(initialKind),
  );

  // Summary All states
  const [allScopeMode, setAllScopeMode] = useState<StatementsAllScope>(
    hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
  );
  const [allWorkflowFilter, setAllWorkflowFilter] = useState<StatementsAllWorkflowFilter>('ALL');
  const [includeDeductionsColumns, setIncludeDeductionsColumns] = useState<boolean>(true);
  const [includeAdjustmentColumns, setIncludeAdjustmentColumns] = useState<boolean>(!isBreakdown);

  // Teksa & Cover states
  const [teksaViewStyle, setTeksaViewStyle] = useState<TeksaViewStyle>('TEKSA_STANDARD');
  const [teksaPeriodScope, setTeksaPeriodScope] = useState<TeksaPeriodScope>('CUMULATIVE');
  const [includeEstimateComparison, setIncludeEstimateComparison] = useState<boolean>(true);
  const [includeItemSubtotals, setIncludeItemSubtotals] = useState<boolean>(true);
  const [includeCoefficientsTable, setIncludeCoefficientsTable] = useState<boolean>(!isBreakdown);
  const [includeMinutesList, setIncludeMinutesList] = useState<boolean>(true);
  const [includeStatutorySettlement, setIncludeStatutorySettlement] = useState<boolean>(true);

  // Comparison states
  const [compareBaseStatementId, setCompareBaseStatementId] = useState<string>('AUTO_PREV');
  const [comparisonChangeFilter, setComparisonChangeFilter] =
    useState<ComparisonChangeFilter>('ALL');

  // Shared states
  const [includeDigitalSignatures, setIncludeDigitalSignatures] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(82);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveKind(initialKind);
    setOrientation(getDefaultOrientationForKind(initialKind));
    if (targetStatement?.id) {
      setSelectedStmtId(targetStatement.id);
    } else if (projectStatements.length > 0) {
      setSelectedStmtId(projectStatements[projectStatements.length - 1].id);
    } else {
      setSelectedStmtId('');
    }
    setAllScopeMode(hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT');
    setCompareBaseStatementId('AUTO_PREV');
    setComparisonChangeFilter('ALL');
  }, [isOpen, initialKind, targetStatement?.id, hasActiveFilters, projectStatements]);

  const effectiveTargetStatement = useMemo(() => {
    if (selectedStmtId) {
      const found = projectStatements.find((s) => s.id === selectedStmtId);
      if (found) return found;
    }
    return targetStatement || projectStatements[projectStatements.length - 1] || null;
  }, [selectedStmtId, projectStatements, targetStatement]);

  const handleKindChange = (newKind: StatementReportKind) => {
    setActiveKind(newKind);
    setOrientation(getDefaultOrientationForKind(newKind));
  };

  const reportConfig: StatementsReportConfig = useMemo(
    () => ({
      kind: activeKind,
      orientation,
      allScopeMode,
      allWorkflowFilter,
      includeDeductionsColumns,
      includeAdjustmentColumns,
      teksaViewStyle,
      teksaPeriodScope,
      includeEstimateComparison,
      includeItemSubtotals,
      includeCoefficientsTable: isBreakdown ? false : includeCoefficientsTable,
      includeMinutesList,
      includeStatutorySettlement,
      compareBaseStatementId,
      comparisonChangeFilter,
      includeDigitalSignatures,
      activeFiltersSummary:
        allScopeMode === 'ACTIVE_FILTERS' ? activeFiltersSummary : undefined,
    }),
    [
      activeKind,
      orientation,
      allScopeMode,
      allWorkflowFilter,
      includeDeductionsColumns,
      includeAdjustmentColumns,
      teksaViewStyle,
      teksaPeriodScope,
      includeEstimateComparison,
      includeItemSubtotals,
      includeCoefficientsTable,
      isBreakdown,
      includeMinutesList,
      includeStatutorySettlement,
      compareBaseStatementId,
      comparisonChangeFilter,
      includeDigitalSignatures,
      activeFiltersSummary,
    ],
  );

  const workspace = useMemo(() => {
    if (!isOpen) return null;
    return computeStatementWorkspace({
      targetStatement: effectiveTargetStatement,
      project,
      selectedProjectId,
      statements,
      minutes,
      metres,
      estimates,
      variations,
      adjustments,
      cbsNodes,
      config: reportConfig,
      checkItemVisibility,
      getRowEffectivePrice,
      getMultipliers,
      findPriceListItem,
      activeFilters,
    });
  }, [
    isOpen,
    effectiveTargetStatement,
    project,
    selectedProjectId,
    statements,
    minutes,
    metres,
    estimates,
    variations,
    adjustments,
    cbsNodes,
    reportConfig,
    checkItemVisibility,
    getRowEffectivePrice,
    getMultipliers,
    findPriceListItem,
    activeFilters,
  ]);

  const reportParts = useMemo(() => {
    if (!workspace) return null;
    return buildOfficialStatementReportParts(project, workspace, reportConfig);
  }, [project, workspace, reportConfig]);

  if (!isOpen || !workspace || !reportParts) return null;

  const isSummaryEmpty =
    activeKind === 'SUMMARY_ALL' && workspace.allBreakdowns.length === 0;
  const isNoProjectStmts =
    activeKind !== 'SUMMARY_ALL' && projectStatements.length === 0;
  const isEmpty = isSummaryEmpty || isNoProjectStmts;

  const currentTabInfo = REPORT_TABS.find((t) => t.kind === activeKind) || REPORT_TABS[0];
  const currency = project?.currency || 'ریال';

  const headerSubtitle =
    activeKind === 'SUMMARY_ALL'
      ? `${project?.title || 'پروژه'} · ${workspace.allBreakdowns.length.toLocaleString('fa-IR')} صورت‌وضعیت · تجمعی نهایی: ${Math.round(
          workspace.allBreakdowns[workspace.allBreakdowns.length - 1]?.cumulativeCoeff || 0,
        ).toLocaleString('fa-IR')} ${currency}`
      : `صورت‌وضعیت شماره ${workspace.targetStatement.number || '---'} · تجمعی کل: ${Math.round(
          workspace.breakdown.cumulativeCoeff,
        ).toLocaleString('fa-IR')} ${currency} · کارکرد این دوره: ${Math.round(
          workspace.breakdown.periodCoeff,
        ).toLocaleString('fa-IR')} ${currency}`;

  const handlePrint = () => {
    triggerOfficialReportPrint(reportParts);
  };

  const handleExportCsv = () => {
    exportStatementReportCsv(project, workspace, reportConfig);
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  const availableTabs =
    projectStatements.length > 0
      ? REPORT_TABS
      : REPORT_TABS.filter((t) => t.kind === 'SUMMARY_ALL');

  const isTeksaReport = activeKind.startsWith('TEKSA_');
  const isSingleContext = activeKind !== 'SUMMARY_ALL';

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="statements-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1480px] h-[94vh] flex flex-col overflow-hidden">
        {/* Top Action Bar */}
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="statements-print-modal-title"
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

          {/* Quick-Switch Strip between Summary, Cover, Teksa 1..5, and Comparison */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {availableTabs.map((tab) => {
              const isActive = activeKind === tab.kind;
              return (
                <button
                  key={tab.kind}
                  type="button"
                  onClick={() => handleKindChange(tab.kind)}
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

        {/* Body: Right Configuration Sidebar + Left Live A4 Preview */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          <aside className="w-full lg:w-[320px] shrink-0 border-b lg:border-b-0 lg:border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center gap-2 text-xs font-extrabold text-stone-800 dark:text-slate-100 pb-2 border-b border-stone-200 dark:border-slate-800">
              <SlidersHorizontal size={15} />
              <span>تنظیمات قالب و محتوای گزارش</span>
            </div>

            {/* Active Statement Selector for statement-level modes */}
            {isSingleContext && projectStatements.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  صورت‌وضعیت انتخاب‌شده
                </label>
                <select
                  value={effectiveTargetStatement?.id || ''}
                  onChange={(e) => {
                    setSelectedStmtId(e.target.value);
                    setCompareBaseStatementId('AUTO_PREV');
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {projectStatements.map((s) => (
                    <option key={s.id} value={s.id}>
                      شماره {s.number} {s.description ? `- ${s.description}` : ''} ({s.endDate || s.startDate || 'بدون تاریخ'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Paper Orientation */}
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

            {/* SUMMARY_ALL Controls */}
            {activeKind === 'SUMMARY_ALL' && (
              <>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    محدوده صورت‌وضعیت‌های چاپی
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setAllScopeMode('ALL_PROJECT')}
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        allScopeMode === 'ALL_PROJECT'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      کل پروژه
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllScopeMode('ACTIVE_FILTERS')}
                      disabled={!hasActiveFilters}
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        allScopeMode === 'ACTIVE_FILTERS'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      فیلترهای فعلی صفحه
                    </button>
                  </div>
                  {hasActiveFilters && allScopeMode === 'ACTIVE_FILTERS' && (
                    <p className="text-[10.5px] text-stone-600 dark:text-slate-300">
                      فیلتر فعال: {activeFiltersSummary}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    وضعیت تایید سازمانی
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setAllWorkflowFilter('ALL')}
                      className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        allWorkflowFilter === 'ALL'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      همه
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllWorkflowFilter('IN_REVIEW_AND_APPROVED')}
                      className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        allWorkflowFilter === 'IN_REVIEW_AND_APPROVED'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      قطعی و جاری
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllWorkflowFilter('APPROVED_ONLY')}
                      className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        allWorkflowFilter === 'APPROVED_ONLY'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      فقط قطعی
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    ستون‌های تکمیلی گزارش کل
                  </span>
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>ستون‌های کسورات قانونی و خالص پرداختی</span>
                    <input
                      type="checkbox"
                      checked={includeDeductionsColumns}
                      onChange={(e) => setIncludeDeductionsColumns(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>ستون صورت‌وضعیت‌های تعدیل متصل</span>
                    <input
                      type="checkbox"
                      checked={includeAdjustmentColumns}
                      onChange={(e) => setIncludeAdjustmentColumns(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                </div>
              </>
            )}

            {/* TEKSA 1..5 Controls */}
            {isTeksaReport && (
              <>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    قالب و ستون‌بندی گزارش
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setTeksaViewStyle('TEKSA_STANDARD')}
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        teksaViewStyle === 'TEKSA_STANDARD'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      قالب رسمی استاندارد
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeksaViewStyle('THREE_PARTY_AUDIT')}
                      className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        teksaViewStyle === 'THREE_PARTY_AUDIT'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      تطبیقی سه‌جانبه
                    </button>
                  </div>
                </div>

                {activeKind === 'TEKSA_1_METRE' && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                      {isBreakdown ? 'دامنه ردیف‌های کارکرد' : 'دامنه ردیف‌های ریزمتره'}
                    </label>
                    <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setTeksaPeriodScope('CUMULATIVE')}
                        className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                          teksaPeriodScope === 'CUMULATIVE'
                            ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                            : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                        }`}
                      >
                        تجمعی کل
                      </button>
                      <button
                        type="button"
                        onClick={() => setTeksaPeriodScope('CURRENT_PERIOD')}
                        className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                          teksaPeriodScope === 'CURRENT_PERIOD'
                            ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                            : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                        }`}
                      >
                        فقط دوره جاری
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    اجزای تخصصی گزارش
                  </span>

                  {activeKind === 'TEKSA_1_METRE' && (
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                      <span>
                        {isBreakdown
                          ? 'سطر جمع کل به تفکیک هر بسته کاری'
                          : 'سطر جمع کل به تفکیک هر کد آیتم'}
                      </span>
                      <input
                        type="checkbox"
                        checked={includeItemSubtotals}
                        onChange={(e) => setIncludeItemSubtotals(e.target.checked)}
                        className="w-4 h-4 accent-stone-900 cursor-pointer"
                      />
                    </label>
                  )}

                  {(activeKind === 'TEKSA_2_SUMMARY_METRE' ||
                    activeKind === 'TEKSA_4_FINANCIAL_CHAPTERS' ||
                    activeKind === 'TEKSA_5_FINANCIAL_BOOKS') && (
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                      <span>
                        {isBreakdown
                          ? 'مقایسه با مبلغ مصوب ساختار شکست و درصد تحقق'
                          : 'مقایسه با برآورد منضم به پیمان و درصد تحقق'}
                      </span>
                      <input
                        type="checkbox"
                        checked={includeEstimateComparison}
                        onChange={(e) => setIncludeEstimateComparison(e.target.checked)}
                        className="w-4 h-4 accent-stone-900 cursor-pointer"
                      />
                    </label>
                  )}

                  {!isBreakdown &&
                    (activeKind === 'TEKSA_3_FINANCIAL_ITEMS' ||
                      activeKind === 'TEKSA_4_FINANCIAL_CHAPTERS') && (
                      <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                        <span>جدول آبشار ضرایب پیمان و تفکیک ستاره‌دار</span>
                        <input
                          type="checkbox"
                          checked={includeCoefficientsTable}
                          onChange={(e) => setIncludeCoefficientsTable(e.target.checked)}
                          className="w-4 h-4 accent-stone-900 cursor-pointer"
                        />
                      </label>
                    )}

                  {(activeKind === 'TEKSA_3_FINANCIAL_ITEMS' ||
                    activeKind === 'TEKSA_5_FINANCIAL_BOOKS') && (
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                      <span>جدول تسویه نهایی، کسورات قانونی و خالص پرداختی</span>
                      <input
                        type="checkbox"
                        checked={includeStatutorySettlement}
                        onChange={(e) => setIncludeStatutorySettlement(e.target.checked)}
                        className="w-4 h-4 accent-stone-900 cursor-pointer"
                      />
                    </label>
                  )}
                </div>
              </>
            )}

            {/* SINGLE_COVER Controls */}
            {activeKind === 'SINGLE_COVER' && (
              <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  بخش‌های روکش رسمی صورت‌وضعیت
                </span>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>جدول کسورات قانونی، ارزش افزوده و مبلغ به حروف</span>
                  <input
                    type="checkbox"
                    checked={includeStatutorySettlement}
                    onChange={(e) => setIncludeStatutorySettlement(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                {!isBreakdown && (
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>جدول آبشار ضرایب پیمان و ستاره‌دار</span>
                    <input
                      type="checkbox"
                      checked={includeCoefficientsTable}
                      onChange={(e) => setIncludeCoefficientsTable(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                )}
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>
                    {isBreakdown
                      ? 'فهرست صورت‌جلسات پیشرفت و کارکرد پیوست'
                      : 'فهرست صورت‌جلسات کارگاهی پیوست'}
                  </span>
                  <input
                    type="checkbox"
                    checked={includeMinutesList}
                    onChange={(e) => setIncludeMinutesList(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
              </div>
            )}

            {/* COMPARISON Controls */}
            {activeKind === 'COMPARISON' && (
              <>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    سند مبنای مقایسه
                  </label>
                  <select
                    value={compareBaseStatementId}
                    onChange={(e) => setCompareBaseStatementId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  >
                    <option value="AUTO_PREV">صورت‌وضعیت بلافاصله قبلی (خودکار)</option>
                    {projectStatements
                      .filter((s) => s.id !== effectiveTargetStatement?.id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          صورت‌وضعیت شماره {s.number} ({s.endDate || s.startDate || '---'})
                        </option>
                      ))}
                    <option value="ESTIMATE">
                      {isBreakdown
                        ? 'مبلغ اولیه ساختار شکست پیمان'
                        : 'برآورد اولیه منضم به پیمان (BOQ)'}
                    </option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    فیلتر نوع تغییرات اقلام
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    {[
                      { id: 'ALL', label: 'همه تغییرات' },
                      { id: 'NEW_ONLY', label: 'ردیف‌های جدید' },
                      { id: 'INCREASE_ONLY', label: 'افزایش کارکرد' },
                      { id: 'DECREASE_ONLY', label: 'کاهش / حذف' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setComparisonChangeFilter(opt.id as ComparisonChangeFilter)
                        }
                        className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                          comparisonChangeFilter === opt.id
                            ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                            : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* Shared Digital Signatures Toggle */}
            {(() => {
              const isSenderSigLocked = areDocsLockedForSender(
                activeKind === 'SUMMARY_ALL'
                  ? workspace.allBreakdowns.map((b) => b.statement)
                  : workspace.targetStatement
                    ? [workspace.targetStatement]
                    : [],
                project,
              );
              return (
                <div className="space-y-2 pt-2 border-t border-stone-200 dark:border-slate-800">
                  <label
                    className={`flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 ${
                      isSenderSigLocked ? 'opacity-80 cursor-not-allowed' : 'cursor-pointer'
                    }`}
                  >
                    <span>درج خودکار جدول امضاهای سه‌جانبه</span>
                    <input
                      type="checkbox"
                      checked={isSenderSigLocked ? true : includeDigitalSignatures}
                      disabled={isSenderSigLocked}
                      onChange={(e) => {
                        if (isSenderSigLocked) return;
                        setIncludeDigitalSignatures(e.target.checked);
                      }}
                      className="w-4 h-4 accent-stone-900 disabled:cursor-not-allowed cursor-pointer"
                    />
                  </label>
                  {isSenderSigLocked && (
                    <p className="text-[10.5px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 leading-relaxed">
                      سند توسط شما امضا و به گیرنده ارسال شده است؛ تا زمان ارجاع مجدد به شما، امکان حذف امضا وجود ندارد.
                    </p>
                  )}
                </div>
              );
            })()}
          </aside>

          {/* Live A4 Paper Preview Area */}
          <main className="flex-1 min-w-0 bg-stone-200/80 dark:bg-slate-950 overflow-auto p-4 sm:p-6 flex justify-center items-start">
            {isEmpty ? (
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-8 max-w-md text-center my-auto space-y-4">
                <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
                  {isNoProjectStmts
                    ? 'هیچ صورت‌وضعیتی در این پروژه ثبت نشده است'
                    : 'صورت‌وضعیتی با فیلترهای انتخاب‌شده یافت نشد'}
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  {isNoProjectStmts
                    ? 'ابتدا حداقل یک صورت‌وضعیت در پروژه ثبت نمایید تا گزارش‌های رسمی تولید شوند.'
                    : 'در حال حاضر صورت‌وضعیتی متناسب با محدوده یا فیلتر وضعیت انتخاب‌شده برای چاپ وجود ندارد.'}
                </p>
                {isSummaryEmpty && (
                  <button
                    type="button"
                    onClick={() => {
                      setAllScopeMode('ALL_PROJECT');
                      setAllWorkflowFilter('ALL');
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    <span>نمایش کل صورت‌وضعیت‌های پروژه</span>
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
                    title="پیش‌نمایش گزارش رسمی صورت‌وضعیت"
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

export default StatementsOfficialPrintModal;
