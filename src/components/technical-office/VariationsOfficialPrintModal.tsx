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
import { EstimateItem, Project, VariationOrder } from '../../../types';
import {
  OfficialPrintOrientation,
  areDocsLockedForSender,
  triggerOfficialReportPrint,
} from '../../../services/officialReportTemplate';
import { MultiplierResolver } from '../../../services/minutesReportTemplate';
import {
  VariationEffectFilter,
  VariationPerspective,
  VariationReportKind,
  VariationScopeMode,
  VariationWorkflowFilter,
  VariationsReportConfig,
  buildOfficialVariationReportParts,
  computeVariationWorkspace,
  exportVariationReportCsv,
} from '../../../services/variationsReportTemplate';
import { parsePersianNum } from '../../../services/statementsReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

interface VariationsOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialKind: VariationReportKind;
  targetVariation: VariationOrder | null;
  project: Project | undefined;
  selectedProjectId: string;
  variations: VariationOrder[];
  estimates: EstimateItem[];
  cbsNodes?: any[];
  checkItemVisibility: (item: any, type: 'variation' | 'estimate') => boolean;
  getMultipliers: MultiplierResolver;
  extractChapterFromRowCode?: (code: string) => string;
  findPriceListItem?: (code: string, priceListId?: string) => any;
  activeFilters: {
    varStatusFilter: string;
    varEffectFilter: string;
    searchTerm: string;
  };
}

const getReportTabs = (
  isBreakdown: boolean,
): { kind: VariationReportKind; label: string; shortLabel: string }[] =>
  isBreakdown
    ? [
        {
          kind: 'SUMMARY_ALL',
          label: 'گزارش جامع تغییر مقادیر و تراز پیمان',
          shortLabel: 'گزارش جامع و تراز پیمان',
        },
        {
          kind: 'SINGLE_WORKSHEET',
          label: 'کاربرگ تفصیلی تغییر مقادیر و اوزان ساختار مبنا',
          shortLabel: 'کاربرگ مقادیر و اوزان',
        },
        {
          kind: 'THREE_PARTY_AUDIT',
          label: 'گزارش تطبیقی سه‌جانبه تغییر مقادیر (پیمانکار / مشاور / کارفرما)',
          shortLabel: 'مقایسه سه‌جانبه',
        },
        {
          kind: 'CHAPTERS_AND_BOOKS',
          label: 'خلاصه مالی تغییر مقادیر به تفکیک سرفصل‌های ساختار',
          shortLabel: 'خلاصه سرفصل‌های ساختار',
        },
      ]
    : [
        {
          kind: 'SUMMARY_ALL',
          label: 'گزارش جامع کل دستورکارها و تراز ماده ۲۹ پیمان',
          shortLabel: 'کل دستورکارها و ماده ۲۹',
        },
        {
          kind: 'SINGLE_WORKSHEET',
          label: 'کاربرگ رسمی جدول تغییر مقادیر دستورکار',
          shortLabel: 'کاربرگ تغییر مقادیر',
        },
        {
          kind: 'THREE_PARTY_AUDIT',
          label: 'گزارش تطبیقی سه‌جانبه (پیمانکار / مشاور / کارفرما)',
          shortLabel: 'مقایسه سه‌جانبه',
        },
        {
          kind: 'CHAPTERS_AND_BOOKS',
          label: 'خلاصه مالی تغییر مقادیر به تفکیک فصول و دفترچه‌ها',
          shortLabel: 'خلاصه فصول و دفترچه‌ها',
        },
        {
          kind: 'CLAUSE_C_NEW_PRICES',
          label: 'جدول کنترل اقلام قیمت جدید، ستاره‌دار و فاکتوری (بند ج ماده ۲۹)',
          shortLabel: 'اقلام جدید (بند ج ۱۰٪)',
        },
      ];

const STATUS_LABELS: Record<string, string> = {
  ALL: 'همه وضعیت‌ها',
  APPROVED: 'قطعی / مصوب',
  IN_REVIEW: 'در جریان بررسی',
  DRAFT: 'پیش‌نویس / عودتی',
};

const getEffectActiveLabels = (isBreakdown: boolean): Record<string, string> => ({
  ALL: 'همه آثار مالی',
  INCREASE: 'افزایش مبلغ پیمان (+)',
  DECREASE: 'کاهش مبلغ پیمان (−)',
  WITH_STARRED: isBreakdown
    ? 'دارای ردیف‌ها و فعالیت‌های جدید'
    : 'دارای اقلام ستاره‌دار / جدید',
});

const VariationsOfficialPrintModal: React.FC<VariationsOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  initialKind,
  targetVariation,
  project,
  selectedProjectId,
  variations,
  estimates,
  cbsNodes = [],
  checkItemVisibility,
  getMultipliers,
  extractChapterFromRowCode,
  findPriceListItem,
  activeFilters,
}) => {
  const projectVariations = useMemo(() => {
    return variations
      .filter(
        (v) =>
          String(v.projectId) === String(selectedProjectId) &&
          !(v as any).isArchived &&
          checkItemVisibility(v, 'variation'),
      )
      .sort((a, b) => parsePersianNum(a.number) - parsePersianNum(b.number));
  }, [variations, selectedProjectId, checkItemVisibility]);

  const hasActiveFilters = Boolean(
    activeFilters.varStatusFilter !== 'ALL' ||
      activeFilters.varEffectFilter !== 'ALL' ||
      activeFilters.searchTerm.trim() !== '',
  );

  const isBreakdownContract = ['CBS', 'LUMP_SUM', 'COST_PLUS', 'ساختار شکست', 'WBS'].includes(
    String(project?.contractType || '').trim().toUpperCase(),
  );
  const reportTabs = useMemo(
    () => getReportTabs(isBreakdownContract),
    [isBreakdownContract],
  );
  const effectActiveLabels = useMemo(
    () => getEffectActiveLabels(isBreakdownContract),
    [isBreakdownContract],
  );

  const activeFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (activeFilters.varStatusFilter !== 'ALL') {
      parts.push(
        STATUS_LABELS[activeFilters.varStatusFilter] ||
          activeFilters.varStatusFilter,
      );
    }
    if (activeFilters.varEffectFilter !== 'ALL') {
      parts.push(
        effectActiveLabels[activeFilters.varEffectFilter] ||
          activeFilters.varEffectFilter,
      );
    }
    if (activeFilters.searchTerm.trim() !== '') {
      parts.push(`جستجو: «${activeFilters.searchTerm.trim()}»`);
    }
    return parts.join(' / ');
  }, [activeFilters, effectActiveLabels]);

  const [activeKind, setActiveKind] = useState<VariationReportKind>(initialKind);
  const [selectedVoId, setSelectedVoId] = useState<string>(
    targetVariation?.id || '',
  );
  const [orientation, setOrientation] =
    useState<OfficialPrintOrientation>('landscape');

  // SUMMARY_ALL states
  const [allScopeMode, setAllScopeMode] = useState<VariationScopeMode>(
    hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
  );
  const [allWorkflowFilter, setAllWorkflowFilter] =
    useState<VariationWorkflowFilter>('ALL');
  const [includeArticle29Box, setIncludeArticle29Box] = useState<boolean>(true);
  const [includePartyComparisonColumns, setIncludePartyComparisonColumns] =
    useState<boolean>(true);

  // Single variation states
  const [perspective, setPerspective] =
    useState<VariationPerspective>('EFFECTIVE');
  const [itemsEffectFilter, setItemsEffectFilter] =
    useState<VariationEffectFilter>('ALL');
  const [includeChapterSummaryInWorksheet, setIncludeChapterSummaryInWorksheet] =
    useState<boolean>(true);
  const [includeCbsWeights, setIncludeCbsWeights] = useState<boolean>(true);
  const [includeDigitalSignatures, setIncludeDigitalSignatures] =
    useState<boolean>(true);
  const [clauseCScope, setClauseCScope] = useState<'ALL_PROJECT' | 'SINGLE_VO'>(
    'ALL_PROJECT',
  );

  const [zoom, setZoom] = useState<number>(82);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveKind(initialKind);
    setOrientation('landscape');
    if (targetVariation?.id) {
      setSelectedVoId(targetVariation.id);
    } else if (projectVariations.length > 0) {
      setSelectedVoId(projectVariations[projectVariations.length - 1].id);
    } else {
      setSelectedVoId('');
    }
    setAllScopeMode(hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT');
    setItemsEffectFilter('ALL');
  }, [isOpen, initialKind, targetVariation?.id, hasActiveFilters, projectVariations]);

  const effectiveTargetVariation = useMemo(() => {
    if (selectedVoId) {
      const found = projectVariations.find((v) => v.id === selectedVoId);
      if (found) return found;
    }
    return (
      targetVariation ||
      projectVariations[projectVariations.length - 1] ||
      null
    );
  }, [selectedVoId, projectVariations, targetVariation]);

  const reportConfig: VariationsReportConfig = useMemo(
    () => ({
      kind: activeKind,
      orientation,
      allScopeMode,
      allWorkflowFilter,
      includeArticle29Box,
      includePartyComparisonColumns,
      perspective,
      itemsEffectFilter,
      includeChapterSummaryInWorksheet,
      includeCbsWeights,
      includeDigitalSignatures,
      clauseCScope,
      activeFiltersSummary:
        allScopeMode === 'ACTIVE_FILTERS' ? activeFiltersSummary : undefined,
    }),
    [
      activeKind,
      orientation,
      allScopeMode,
      allWorkflowFilter,
      includeArticle29Box,
      includePartyComparisonColumns,
      perspective,
      itemsEffectFilter,
      includeChapterSummaryInWorksheet,
      includeCbsWeights,
      includeDigitalSignatures,
      clauseCScope,
      activeFiltersSummary,
    ],
  );

  const workspace = useMemo(() => {
    if (!isOpen) return null;
    return computeVariationWorkspace({
      targetVariation: effectiveTargetVariation,
      project,
      selectedProjectId,
      variations,
      estimates,
      cbsNodes,
      config: reportConfig,
      checkItemVisibility,
      getMultipliers,
      extractChapterFromRowCode,
      findPriceListItem,
      activeFilters,
    });
  }, [
    isOpen,
    effectiveTargetVariation,
    project,
    selectedProjectId,
    variations,
    estimates,
    cbsNodes,
    reportConfig,
    checkItemVisibility,
    getMultipliers,
    extractChapterFromRowCode,
    findPriceListItem,
    activeFilters,
  ]);

  const reportParts = useMemo(() => {
    if (!workspace) return null;
    return buildOfficialVariationReportParts(project, workspace, reportConfig);
  }, [project, workspace, reportConfig]);

  if (!isOpen || !workspace || !reportParts) return null;

  const isSummaryEmpty =
    activeKind === 'SUMMARY_ALL' && workspace.allBreakdowns.length === 0;
  const isClauseCEmpty =
    activeKind === 'CLAUSE_C_NEW_PRICES' && workspace.clauseCRows.length === 0;
  const isNoProjectVars =
    activeKind !== 'SUMMARY_ALL' &&
    activeKind !== 'CLAUSE_C_NEW_PRICES' &&
    projectVariations.length === 0;
  const isSingleRowsEmpty =
    activeKind !== 'SUMMARY_ALL' &&
    activeKind !== 'CLAUSE_C_NEW_PRICES' &&
    projectVariations.length > 0 &&
    ((activeKind === 'THREE_PARTY_AUDIT' && workspace.auditRows.length === 0) ||
      (activeKind !== 'THREE_PARTY_AUDIT' &&
        workspace.filteredItems.length === 0));
  const isEmpty = isSummaryEmpty || isClauseCEmpty || isNoProjectVars || isSingleRowsEmpty;

  const currentTabInfo =
    reportTabs.find((t) => t.kind === activeKind) || reportTabs[0];
  const currency = project?.currency || 'ریال';

  const headerSubtitle =
    activeKind === 'SUMMARY_ALL'
      ? `${project?.title || 'پروژه'} · ${workspace.allBreakdowns.length.toLocaleString('fa-IR')} ${isBreakdownContract ? 'ابلاغیه تغییر مقادیر' : 'دستورکار'} · خالص تجمعی: ${Math.round(
          workspace.cumulativeNetDiff,
        ).toLocaleString('fa-IR')} ${currency} (${workspace.cumulativeNetPct.toLocaleString('fa-IR', { maximumFractionDigits: 2 })}٪)`
      : activeKind === 'CLAUSE_C_NEW_PRICES'
        ? `${project?.title || 'پروژه'} · ${workspace.clauseCRows.length.toLocaleString('fa-IR')} ردیف قیمت جدید (بند ج ماده ۲۹) · مجموع: ${Math.round(
            workspace.clauseCRows.reduce((s, r) => s + (r.diffWithCoeff > 0 ? r.diffWithCoeff : r.effWithCoeff), 0),
          ).toLocaleString('fa-IR')} ${currency}`
        : `${isBreakdownContract ? 'تغییر مقادیر' : 'دستورکار'} شماره ${workspace.targetVariation?.number || '---'} · مبلغ اولیه: ${Math.round(
            workspace.targetBreakdown?.totalOrigWithCoeff || 0,
          ).toLocaleString('fa-IR')} · خالص تغییر: ${Math.round(
            workspace.targetBreakdown?.netDiffWithCoeff || 0,
          ).toLocaleString('fa-IR')} ${currency}`;

  const handlePrint = () => {
    triggerOfficialReportPrint(reportParts);
  };

  const handleExportCsv = () => {
    exportVariationReportCsv(project, workspace, reportConfig);
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  const availableTabs =
    projectVariations.length > 0
      ? reportTabs
      : reportTabs.filter((t) => t.kind === 'SUMMARY_ALL');

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="variations-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1480px] h-[94vh] flex flex-col overflow-hidden">
        {/* Top Action Bar */}
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="variations-print-modal-title"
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

          {/* Quick-Switch Strip between the 4 Variation Report Modes */}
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

        {/* Body: Configuration Sidebar + Live A4 Preview */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          <aside className="w-full lg:w-[320px] shrink-0 border-b lg:border-b-0 lg:border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center gap-2 text-xs font-extrabold text-stone-800 dark:text-slate-100 pb-2 border-b border-stone-200 dark:border-slate-800">
              <SlidersHorizontal size={15} />
              <span>تنظیمات قالب و محتوای گزارش</span>
            </div>

            {/* Target Variation Order selector for single-document modes */}
            {((activeKind !== 'SUMMARY_ALL' && activeKind !== 'CLAUSE_C_NEW_PRICES') ||
              (activeKind === 'CLAUSE_C_NEW_PRICES' && clauseCScope === 'SINGLE_VO')) &&
              projectVariations.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  دستورکار / ابلاغیه انتخاب‌شده
                </label>
                <select
                  value={effectiveTargetVariation?.id || ''}
                  onChange={(e) => setSelectedVoId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {projectVariations.map((vo) => (
                    <option key={vo.id} value={vo.id}>
                      ابلاغیه شماره {vo.number || '---'} ({vo.date || '---'}) —{' '}
                      {(vo.description || 'بدون شرح').slice(0, 36)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* CLAUSE_C_NEW_PRICES Controls */}
            {activeKind === 'CLAUSE_C_NEW_PRICES' && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    دامنه جدول اقلام جدید (بند ج ماده ۲۹)
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setClauseCScope('ALL_PROJECT')}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        clauseCScope === 'ALL_PROJECT'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      تجمعی کل پروژه
                    </button>
                    <button
                      type="button"
                      disabled={projectVariations.length === 0}
                      onClick={() => setClauseCScope('SINGLE_VO')}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all disabled:opacity-40 cursor-pointer ${
                        clauseCScope === 'SINGLE_VO'
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      فقط دستورکار انتخابی
                    </button>
                  </div>
                </div>
                {clauseCScope === 'ALL_PROJECT' && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                      فیلتر وضعیت گردش کار
                    </label>
                    <select
                      value={allWorkflowFilter}
                      onChange={(e) =>
                        setAllWorkflowFilter(e.target.value as VariationWorkflowFilter)
                      }
                      className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                    >
                      <option value="ALL">تمامی دستورکارها (شامل پیش‌نویس)</option>
                      <option value="IN_REVIEW_AND_APPROVED">
                        تایید نهایی + در جریان بررسی
                      </option>
                      <option value="APPROVED_ONLY">فقط دستورکارهای مصوب / قطعی</option>
                    </select>
                  </div>
                )}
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
                    دامنه دستورکارهای گزارش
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
                      setAllWorkflowFilter(e.target.value as VariationWorkflowFilter)
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  >
                    <option value="ALL">تمامی دستورکارها (شامل پیش‌نویس)</option>
                    <option value="IN_REVIEW_AND_APPROVED">
                      تایید نهایی + در جریان بررسی
                    </option>
                    <option value="APPROVED_ONLY">فقط دستورکارهای مصوب / قطعی</option>
                  </select>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>
                      {isBreakdownContract
                        ? 'نمودار و کنترل سقف تغییرات پیمان'
                        : 'نمودار و کنترل سقف ۲۵٪ ماده ۲۹'}
                    </span>
                    <input
                      type="checkbox"
                      checked={includeArticle29Box}
                      onChange={(e) => setIncludeArticle29Box(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>ستون‌های مقایسه خالص پیمانکار و مشاور</span>
                    <input
                      type="checkbox"
                      checked={includePartyComparisonColumns}
                      onChange={(e) =>
                        setIncludePartyComparisonColumns(e.target.checked)
                      }
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                </div>
              </>
            )}

            {/* Perspective selector for Worksheet and Chapters/Books */}
            {(activeKind === 'SINGLE_WORKSHEET' ||
              activeKind === 'CHAPTERS_AND_BOOKS') && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  دیدگاه / مبنای مقادیر گزارش
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                  {[
                    { id: 'EFFECTIVE', label: 'مبنای مؤثر نهایی' },
                    { id: 'EMPLOYER', label: 'ابلاغی کارفرما' },
                    { id: 'CONSULTANT', label: 'تاییدیه مشاور' },
                    { id: 'CONTRACTOR', label: 'پیشنهادی پیمانکار' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setPerspective(opt.id as VariationPerspective)
                      }
                      className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                        perspective === opt.id
                          ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Items Effect Filter for Worksheet & Three-Party Audit */}
            {(activeKind === 'SINGLE_WORKSHEET' ||
              activeKind === 'THREE_PARTY_AUDIT') && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  {isBreakdownContract ? 'فیلتر ردیف‌های ساختار مبنا' : 'فیلتر ردیف‌های دستورکار'}
                </label>
                <select
                  value={itemsEffectFilter}
                  onChange={(e) =>
                    setItemsEffectFilter(e.target.value as VariationEffectFilter)
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  <option value="ALL">
                    {isBreakdownContract ? 'تمامی ردیف‌های ساختار' : 'تمامی ردیف‌های دستورکار'}
                  </option>
                  <option value="MODIFIED_ONLY">
                    فقط ردیف‌های دارای تغییر مقدار / اختلاف
                  </option>
                  <option value="INCREASE_ONLY">
                    {isBreakdownContract ? 'فقط ردیف‌های افزایشی (+)' : 'فقط ردیف‌های اضافه‌کار (+)'}
                  </option>
                  <option value="DECREASE_ONLY">
                    {isBreakdownContract ? 'فقط ردیف‌های کاهشی (−)' : 'فقط ردیف‌های کسرکار (−)'}
                  </option>
                  <option value="STARRED_AND_NEW">
                    {isBreakdownContract
                      ? 'فقط ردیف‌ها و فعالیت‌های جدید ابلاغی'
                      : 'فقط اقلام ستاره‌دار، فاکتوری و جدید'}
                  </option>
                </select>
              </div>
            )}

            {/* Worksheet Extra Sections */}
            {activeKind === 'SINGLE_WORKSHEET' && (
              <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>
                    {isBreakdownContract
                      ? 'نوار کنترل سقف تغییرات پیمان'
                      : 'نوار کنترل سقف ۲۵٪ ماده ۲۹'}
                  </span>
                  <input
                    type="checkbox"
                    checked={includeArticle29Box}
                    onChange={(e) => setIncludeArticle29Box(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>
                    {isBreakdownContract
                      ? 'درج جدول خلاصه تغییرات سرفصل‌های ساختار'
                      : 'درج جدول خلاصه تغییرات فصول'}
                  </span>
                  <input
                    type="checkbox"
                    checked={includeChapterSummaryInWorksheet}
                    onChange={(e) =>
                      setIncludeChapterSummaryInWorksheet(e.target.checked)
                    }
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                {workspace.isCBS && (
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>ستون‌های درصد وزنی ساختار</span>
                    <input
                      type="checkbox"
                      checked={includeCbsWeights}
                      onChange={(e) => setIncludeCbsWeights(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                )}
              </div>
            )}

            {/* Digital Signatures */}
            {(() => {
              const isSenderSigLocked = areDocsLockedForSender(
                activeKind === 'SUMMARY_ALL' ||
                (activeKind === 'CLAUSE_C_NEW_PRICES' && clauseCScope === 'ALL_PROJECT')
                  ? workspace.allBreakdowns.map((b) => b.variation)
                  : workspace.targetVariation
                    ? [workspace.targetVariation]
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
                  {isNoProjectVars
                    ? 'هیچ دستورکار تغییر مقادیری در این پروژه ثبت نشده است'
                    : isClauseCEmpty
                      ? 'هیچ ردیف ستاره‌دار یا قیمت جدید مشمول بند ج ماده ۲۹ یافت نشد'
                      : 'داده‌ای مطابق فیلترهای انتخاب‌شده یافت نشد'}
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  {isNoProjectVars
                    ? 'ابتدا حداقل یک دستورکار تغییر مقادیر در پروژه ثبت نمایید تا گزارش‌های رسمی تولید شوند.'
                    : isClauseCEmpty
                      ? 'در محدوده انتخاب‌شده ردیف ستاره‌دار، فاکتوری یا قیمت جدید ثبت نشده است. می‌توانید دامنه را به «تجمعی کل پروژه» تغییر دهید.'
                      : 'برای نمایش و چاپ گزارش، فیلتر وضعیت یا ردیف‌های انتخاب‌شده را بازنشانی کنید.'}
                </p>
                {(isSummaryEmpty || isSingleRowsEmpty || isClauseCEmpty) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (activeKind === 'SUMMARY_ALL') {
                        setAllScopeMode('ALL_PROJECT');
                        setAllWorkflowFilter('ALL');
                      } else if (activeKind === 'CLAUSE_C_NEW_PRICES') {
                        setClauseCScope('ALL_PROJECT');
                        setAllWorkflowFilter('ALL');
                      } else {
                        setItemsEffectFilter('ALL');
                      }
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    <span>نمایش تمامی ردیف‌ها و دستورکارها</span>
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
                    title="پیش‌نمایش گزارش رسمی تغییر مقادیر"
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

export default VariationsOfficialPrintModal;
