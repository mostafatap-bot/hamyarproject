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
  triggerOfficialReportPrint,
} from '../../../services/officialReportTemplate';
import { MultiplierResolver } from '../../../services/minutesReportTemplate';
import {
  AdjustmentComparisonChangeFilter,
  AdjustmentReportKind,
  AdjustmentScopeMode,
  AdjustmentWorkflowFilter,
  AdjustmentsReportConfig,
  buildOfficialAdjustmentReportParts,
  computeAdjustmentWorkspace,
  exportAdjustmentReportCsv,
} from '../../../services/adjustmentsReportTemplate';
import { parsePersianNum } from '../../../services/statementsReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

interface AdjustmentsOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialKind: AdjustmentReportKind;
  targetAdjustment: AdjustmentRecord | null;
  project: Project | undefined;
  selectedProjectId: string;
  adjustments: AdjustmentRecord[];
  statements: Statement[];
  minutes: ProjectMinute[];
  metres: MetreRow[];
  estimates?: EstimateItem[];
  variations?: VariationOrder[];
  cbsNodes?: any[];
  getRowEffectivePrice: (row: any) => number;
  getMultipliers: MultiplierResolver;
  activeFilters: {
    searchQuery: string;
    statusFilter: string;
    typeFilter: string;
  };
}

const REPORT_TABS: { kind: AdjustmentReportKind; label: string; shortLabel: string }[] = [
  {
    kind: 'SUMMARY_ALL',
    label: 'گزارش جامع و تراز تجمعی تعدیل‌های پروژه',
    shortLabel: 'کل تعدیل‌های پروژه',
  },
  {
    kind: 'SINGLE_CALCULATION',
    label: 'برگه رسمی محاسبات تعدیل آحاد بها (بخشنامه ۱۷۳۰۷۳/۱۰۱)',
    shortLabel: 'برگه محاسبات تعدیل',
  },
  {
    kind: 'DISCIPLINE_CHAPTER_SUMMARY',
    label: 'خلاصه مالی تعدیل به تفکیک رشته‌ها و فصول',
    shortLabel: 'خلاصه رشته‌ها و فصول',
  },
  {
    kind: 'COMPARISON',
    label: 'گزارش مقایسه و مابه‌التفاوت تعدیل (علی‌الحساب / قطعی)',
    shortLabel: 'مقایسه و مابه‌التفاوت',
  },
];

const STATUS_LABELS: Record<string, string> = {
  ALL: 'همه وضعیت‌ها',
  APPROVED: 'تایید نهایی',
  PENDING: 'در جریان بررسی',
  DRAFT: 'پیش‌نویس',
};

const TYPE_LABELS: Record<string, string> = {
  ALL: 'همه انواع تعدیل',
  FINAL: 'تعدیل قطعی',
  PROVISIONAL: 'علی‌الحساب (موقت)',
  DIFFERENTIAL: 'مابه‌التفاوت',
};

const AdjustmentsOfficialPrintModal: React.FC<AdjustmentsOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  initialKind,
  targetAdjustment,
  project,
  selectedProjectId,
  adjustments,
  statements,
  minutes,
  metres,
  estimates = [],
  variations = [],
  cbsNodes = [],
  getRowEffectivePrice,
  getMultipliers,
  activeFilters,
}) => {
  const projectAdjustments = useMemo(() => {
    return (adjustments || [])
      .filter(
        (a) =>
          a &&
          String(a.projectId) === String(selectedProjectId) &&
          !(a as any).isArchived,
      )
      .sort((a, b) => parsePersianNum(a.number) - parsePersianNum(b.number));
  }, [adjustments, selectedProjectId]);

  const hasActiveFilters = Boolean(
    activeFilters.statusFilter !== 'ALL' ||
      activeFilters.typeFilter !== 'ALL' ||
      activeFilters.searchQuery.trim() !== '',
  );

  const activeFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (activeFilters.typeFilter !== 'ALL') {
      parts.push(TYPE_LABELS[activeFilters.typeFilter] || activeFilters.typeFilter);
    }
    if (activeFilters.statusFilter !== 'ALL') {
      parts.push(STATUS_LABELS[activeFilters.statusFilter] || activeFilters.statusFilter);
    }
    if (activeFilters.searchQuery.trim() !== '') {
      parts.push(`جستجو: «${activeFilters.searchQuery.trim()}»`);
    }
    return parts.join(' / ');
  }, [activeFilters]);

  const [activeKind, setActiveKind] = useState<AdjustmentReportKind>(initialKind);
  const [selectedAdjId, setSelectedAdjId] = useState<string>(
    targetAdjustment?.id || '',
  );
  const [orientation, setOrientation] =
    useState<OfficialPrintOrientation>('landscape');

  // SUMMARY_ALL controls
  const [allScopeMode, setAllScopeMode] = useState<AdjustmentScopeMode>(
    hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
  );
  const [allWorkflowFilter, setAllWorkflowFilter] =
    useState<AdjustmentWorkflowFilter>('ALL');
  const [includeCoverageMatrix, setIncludeCoverageMatrix] = useState<boolean>(true);

  // SINGLE_CALCULATION controls
  const [includeDelayAndCapInfo, setIncludeDelayAndCapInfo] = useState<boolean>(true);
  const [includeCumulativeChainCols, setIncludeCumulativeChainCols] =
    useState<boolean>(true);
  const [includeStarredBreakdown, setIncludeStarredBreakdown] = useState<boolean>(true);

  // COMPARISON controls
  const [compareBaseAdjustmentId, setCompareBaseAdjustmentId] =
    useState<string>('AUTO_PREV_OR_PROV');
  const [comparisonChangeFilter, setComparisonChangeFilter] =
    useState<AdjustmentComparisonChangeFilter>('ALL');

  // Shared controls
  const [includeDigitalSignatures, setIncludeDigitalSignatures] =
    useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(82);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveKind(initialKind);
    setOrientation('landscape');
    if (targetAdjustment?.id) {
      setSelectedAdjId(targetAdjustment.id);
    } else if (projectAdjustments.length > 0) {
      setSelectedAdjId(projectAdjustments[projectAdjustments.length - 1].id);
    } else {
      setSelectedAdjId('');
    }
    setAllScopeMode(hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT');
    setCompareBaseAdjustmentId('AUTO_PREV_OR_PROV');
    setComparisonChangeFilter('ALL');
  }, [
    isOpen,
    initialKind,
    targetAdjustment?.id,
    hasActiveFilters,
    projectAdjustments,
  ]);

  const effectiveTargetAdjustment = useMemo(() => {
    if (selectedAdjId) {
      const found = projectAdjustments.find((a) => a.id === selectedAdjId);
      if (found) return found;
    }
    return (
      targetAdjustment ||
      projectAdjustments[projectAdjustments.length - 1] ||
      null
    );
  }, [selectedAdjId, projectAdjustments, targetAdjustment]);

  const isSenderSigLocked = useMemo(() => {
    if (!isOpen) return false;
    const docs =
      activeKind === 'SUMMARY_ALL'
        ? projectAdjustments
        : effectiveTargetAdjustment
          ? [effectiveTargetAdjustment]
          : [];
    return areDocsLockedForSender(docs, project);
  }, [isOpen, activeKind, projectAdjustments, effectiveTargetAdjustment, project]);

  const effectiveIncludeDigitalSignatures = isSenderSigLocked || includeDigitalSignatures;

  const reportConfig: AdjustmentsReportConfig = useMemo(
    () => ({
      kind: activeKind,
      orientation,
      allScopeMode,
      allWorkflowFilter,
      includeCoverageMatrix,
      includeDelayAndCapInfo,
      includeCumulativeChainCols,
      includeStarredBreakdown,
      compareBaseAdjustmentId,
      comparisonChangeFilter,
      includeDigitalSignatures: effectiveIncludeDigitalSignatures,
      activeFiltersSummary:
        allScopeMode === 'ACTIVE_FILTERS' ? activeFiltersSummary : undefined,
    }),
    [
      activeKind,
      orientation,
      allScopeMode,
      allWorkflowFilter,
      includeCoverageMatrix,
      includeDelayAndCapInfo,
      includeCumulativeChainCols,
      includeStarredBreakdown,
      compareBaseAdjustmentId,
      comparisonChangeFilter,
      effectiveIncludeDigitalSignatures,
      activeFiltersSummary,
    ],
  );

  const workspace = useMemo(() => {
    if (!isOpen) return null;
    return computeAdjustmentWorkspace({
      targetAdjustment: effectiveTargetAdjustment,
      project,
      selectedProjectId,
      adjustments,
      statements,
      minutes,
      metres,
      estimates,
      variations,
      cbsNodes,
      config: reportConfig,
      getRowEffectivePrice,
      getMultipliers,
      activeFilters,
    });
  }, [
    isOpen,
    effectiveTargetAdjustment,
    project,
    selectedProjectId,
    adjustments,
    statements,
    minutes,
    metres,
    estimates,
    variations,
    cbsNodes,
    reportConfig,
    getRowEffectivePrice,
    getMultipliers,
    activeFilters,
  ]);

  const reportParts = useMemo(() => {
    if (!workspace) return null;
    return buildOfficialAdjustmentReportParts(project, workspace, reportConfig);
  }, [project, workspace, reportConfig]);

  if (!isOpen || !workspace || !reportParts) return null;

  const isSummaryEmpty =
    activeKind === 'SUMMARY_ALL' && workspace.allBreakdowns.length === 0;
  const isNoProjectAdjs =
    activeKind !== 'SUMMARY_ALL' && projectAdjustments.length === 0;
  const isCompareEmpty =
    activeKind === 'COMPARISON' &&
    projectAdjustments.length > 0 &&
    workspace.comparison.rows.length === 0;
  const isEmpty = isSummaryEmpty || isNoProjectAdjs || isCompareEmpty;

  const currentTabInfo =
    REPORT_TABS.find((t) => t.kind === activeKind) || REPORT_TABS[0];
  const currency = project?.currency || 'ریال';

  const headerSubtitle =
    activeKind === 'SUMMARY_ALL'
      ? `${project?.title || 'پروژه'} · ${workspace.allBreakdowns.length.toLocaleString('fa-IR')} برگه تعدیل · تعدیل مصوب: ${Math.round(
          workspace.approvedAdjustmentTotal,
        ).toLocaleString('fa-IR')} ${currency}`
      : `تعدیل شماره ${workspace.targetBreakdown?.record.number || '---'} · صورت‌وضعیت مرجع: ${workspace.targetBreakdown?.linkedStatement?.number || '---'} · خالص قابل پرداخت: ${Math.round(
          workspace.targetBreakdown?.netPayableAdjustment || 0,
        ).toLocaleString('fa-IR')} ${currency}`;

  const handlePrint = () => {
    triggerOfficialReportPrint(reportParts);
  };

  const handleExportCsv = () => {
    exportAdjustmentReportCsv(project, workspace, reportConfig);
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  const availableTabs =
    projectAdjustments.length > 0
      ? REPORT_TABS
      : REPORT_TABS.filter((t) => t.kind === 'SUMMARY_ALL');

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adjustments-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1480px] h-[94vh] flex flex-col overflow-hidden">
        {/* Top Action Bar */}
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="adjustments-print-modal-title"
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

          {/* Quick-Switch Strip between the 4 Adjustment Report Modes */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {availableTabs.map((tab) => {
              const isActive = activeKind === tab.kind;
              return (
                <button
                  key={tab.kind}
                  type="button"
                  onClick={() => setActiveKind(tab.kind)}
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

            {/* Active Adjustment Selector */}
            {activeKind !== 'SUMMARY_ALL' && projectAdjustments.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  برگه تعدیل انتخاب‌شده
                </label>
                <select
                  value={effectiveTargetAdjustment?.id || ''}
                  onChange={(e) => {
                    setSelectedAdjId(e.target.value);
                    setCompareBaseAdjustmentId('AUTO_PREV_OR_PROV');
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {projectAdjustments.map((adj) => {
                    const st = statements.find((s) => s.id === adj.statementId);
                    const typeLbl =
                      adj.adjustmentType === 'PROVISIONAL'
                        ? 'علی‌الحساب'
                        : adj.adjustmentType === 'DIFFERENTIAL'
                          ? 'مابه‌التفاوت'
                          : 'قطعی';
                    return (
                      <option key={adj.id} value={adj.id}>
                        تعدیل شماره {adj.number || '---'} ({typeLbl}) — صورت‌وضعیت {st?.number || '---'}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {/* Page Orientation */}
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
                  افقی (پیشنهادی)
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

            {/* SUMMARY_ALL Controls */}
            {activeKind === 'SUMMARY_ALL' && (
              <>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    دامنه برگه‌های گزارش
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setAllScopeMode('ALL_PROJECT')}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        allScopeMode === 'ALL_PROJECT'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      کل پروژه
                    </button>
                    <button
                      type="button"
                      disabled={!hasActiveFilters}
                      onClick={() => setAllScopeMode('ACTIVE_FILTERS')}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all disabled:opacity-40 cursor-pointer ${
                        allScopeMode === 'ACTIVE_FILTERS'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      مطابق فیلتر صفحه
                    </button>
                  </div>
                  {allScopeMode === 'ACTIVE_FILTERS' && activeFiltersSummary && (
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
                    value={allWorkflowFilter}
                    onChange={(e) =>
                      setAllWorkflowFilter(e.target.value as AdjustmentWorkflowFilter)
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  >
                    <option value="ALL">تمامی برگه‌ها (شامل پیش‌نویس)</option>
                    <option value="IN_REVIEW_AND_APPROVED">
                      تایید نهایی + در جریان بررسی
                    </option>
                    <option value="APPROVED_ONLY">فقط تعدیل‌های تایید نهایی</option>
                  </select>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>جدول پوشش تعدیل صورت‌وضعیت‌ها</span>
                    <input
                      type="checkbox"
                      checked={includeCoverageMatrix}
                      onChange={(e) => setIncludeCoverageMatrix(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                </div>
              </>
            )}

            {/* SINGLE_CALCULATION Controls */}
            {activeKind === 'SINGLE_CALCULATION' && (
              <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>ستون‌های کارکرد تجمعی قبلی و فعلی</span>
                  <input
                    type="checkbox"
                    checked={includeCumulativeChainCols}
                    onChange={(e) =>
                      setIncludeCumulativeChainCols(e.target.checked)
                    }
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>ستون سقف شاخص تاخیر غیرمجاز</span>
                  <input
                    type="checkbox"
                    checked={includeDelayAndCapInfo}
                    onChange={(e) => setIncludeDelayAndCapInfo(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>ستون سهم اقلام ستاره‌دار (در صورت وجود)</span>
                  <input
                    type="checkbox"
                    checked={includeStarredBreakdown}
                    onChange={(e) => setIncludeStarredBreakdown(e.target.checked)}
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
                    value={compareBaseAdjustmentId}
                    onChange={(e) => setCompareBaseAdjustmentId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  >
                    <option value="AUTO_PREV_OR_PROV">
                      خودکار (علی‌الحساب مرتبط یا تعدیل قبلی)
                    </option>
                    {projectAdjustments
                      .filter((a) => a.id !== effectiveTargetAdjustment?.id)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          تعدیل شماره {a.number} ({a.date || '---'})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    فیلتر فصول نمایشی
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    {[
                      { id: 'ALL', label: 'همه فصول' },
                      { id: 'CHANGED_ONLY', label: 'فقط دارای اختلاف' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setComparisonChangeFilter(
                            opt.id as AdjustmentComparisonChangeFilter,
                          )
                        }
                        className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold transition-all cursor-pointer ${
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
                  {isNoProjectAdjs
                    ? 'هیچ برگه تعدیلی در این پروژه ثبت نشده است'
                    : 'داده‌ای مطابق فیلترهای انتخاب‌شده یافت نشد'}
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  {isNoProjectAdjs
                    ? 'ابتدا حداقل یک صورت‌وضعیت تعدیل آحاد بها ثبت نمایید تا گزارش‌های رسمی تولید شوند.'
                    : 'برای مشاهده گزارش، فیلتر وضعیت گردش کار یا محدوده مقایسه را بازنشانی کنید.'}
                </p>
                {(isSummaryEmpty || isCompareEmpty) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (activeKind === 'SUMMARY_ALL') {
                        setAllScopeMode('ALL_PROJECT');
                        setAllWorkflowFilter('ALL');
                      } else {
                        setComparisonChangeFilter('ALL');
                      }
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    <span>نمایش همه موارد</span>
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
                    title="پیش‌نمایش گزارش رسمی تعدیل آحاد بها"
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

export default AdjustmentsOfficialPrintModal;
