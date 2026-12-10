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
  QcReportConfig,
  QcReportKind,
  QcScopeMode,
  QcWorkflowFilter,
  QcWorkspaceInput,
  buildOfficialQcReportParts,
  computeQcWorkspace,
  exportQcReportCsv,
} from '../../../services/qcReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

export interface QcPrintModalInitialState {
  kind: QcReportKind;
  targetId?: string;
  useActiveFilters?: boolean;
}

interface QcOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialState: QcPrintModalInitialState;
  project: Project | undefined;
  workspaceInput: QcWorkspaceInput;
  hasActiveFilters: boolean;
  activeFiltersSummary?: string;
}

const REPORT_TABS: { kind: QcReportKind; label: string; shortLabel: string; defaultOrientation: OfficialPrintOrientation }[] = [
  {
    kind: 'SINGLE_RFI',
    label: 'برگه رسمی درخواست بازرسی کیفی (RFI / ITP)',
    shortLabel: 'فرم RFI (تکی)',
    defaultOrientation: 'portrait',
  },
  {
    kind: 'SINGLE_NCR',
    label: 'برگه رسمی گزارش عدم انطباق و اقدام اصلاحی (NCR / CAPA)',
    shortLabel: 'فرم NCR (تکی)',
    defaultOrientation: 'portrait',
  },
  {
    kind: 'SINGLE_LAB',
    label: 'شیت رسمی نتایج آزمایشگاه و کنترل کیفیت مصالح',
    shortLabel: 'شیت آزمایشگاه (تکی)',
    defaultOrientation: 'portrait',
  },
  {
    kind: 'RFI_REGISTER',
    label: 'دفتر ثبت جامع بازرسی‌ها و نقاط توقف (RFI / ITP Register)',
    shortLabel: 'دفتر ثبت RFI',
    defaultOrientation: 'landscape',
  },
  {
    kind: 'NCR_REGISTER',
    label: 'دفتر ثبت جامع عدم انطباق‌ها، تأخیرات و اثرات مالی (NCR Register)',
    shortLabel: 'دفتر ثبت NCR',
    defaultOrientation: 'landscape',
  },
  {
    kind: 'LAB_MRS_SUMMARY',
    label: 'گزارش جامع آزمایشگاه، انطباق فنی و قرنطینه مصالح ورودی (Lab / MRS)',
    shortLabel: 'آزمایشگاه و MRS',
    defaultOrientation: 'landscape',
  },
  {
    kind: 'EXECUTIVE_CONTRACTUAL',
    label: 'گزارش جامع مدیریتی و قراردادی کنترل کیفیت (۴ تیپ قرارداد)',
    shortLabel: 'گزارش مدیریتی پیمان',
    defaultOrientation: 'landscape',
  },
];

const WORKFLOW_FILTER_OPTIONS: { id: QcWorkflowFilter; label: string }[] = [
  { id: 'ALL', label: 'همه وضعیت‌های پرونده' },
  { id: 'APPROVED_ONLY', label: 'فقط تاییدشده / منطبق / مختومه' },
  { id: 'OPEN_PENDING_ONLY', label: 'فقط باز / در انتظار بررسی' },
  { id: 'REJECTED_NONCOMPLIANT', label: 'فقط مردود / مشروط / بحرانی' },
];

const isSingleKind = (k: QcReportKind) =>
  k === 'SINGLE_RFI' || k === 'SINGLE_NCR' || k === 'SINGLE_LAB';

const QcOfficialPrintModal: React.FC<QcOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  initialState,
  project,
  workspaceInput,
  hasActiveFilters,
  activeFiltersSummary,
}) => {
  const [activeKind, setActiveKind] = useState<QcReportKind>(initialState.kind);
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>(
    isSingleKind(initialState.kind) ? 'portrait' : 'landscape',
  );
  const [selectedRfiId, setSelectedRfiId] = useState<string>(
    initialState.kind === 'SINGLE_RFI' && initialState.targetId
      ? initialState.targetId
      : workspaceInput.allInspections[0]?.id || '',
  );
  const [selectedNcrId, setSelectedNcrId] = useState<string>(
    initialState.kind === 'SINGLE_NCR' && initialState.targetId
      ? initialState.targetId
      : workspaceInput.allNcrs[0]?.id || '',
  );
  const [selectedLabId, setSelectedLabId] = useState<string>(
    initialState.kind === 'SINGLE_LAB' && initialState.targetId
      ? initialState.targetId
      : workspaceInput.allLabTests[0]?.id || '',
  );
  const [scopeMode, setScopeMode] = useState<QcScopeMode>(
    hasActiveFilters && initialState.useActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
  );
  const [workflowFilter, setWorkflowFilter] = useState<QcWorkflowFilter>('ALL');

  const [includeChecklists, setIncludeChecklists] = useState<boolean>(true);
  const [includeContractualImpact, setIncludeContractualImpact] = useState<boolean>(true);
  const [includeWorkflowHistory, setIncludeWorkflowHistory] = useState<boolean>(false);
  const [includeDigitalSignatures, setIncludeDigitalSignatures] = useState<boolean>(true);

  const [zoom, setZoom] = useState<number>(82);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const initKind = initialState.kind;
    setActiveKind(initKind);
    setOrientation(isSingleKind(initKind) ? 'portrait' : 'landscape');
    if (initKind === 'SINGLE_RFI' && initialState.targetId) {
      setSelectedRfiId(initialState.targetId);
    } else if (!selectedRfiId && workspaceInput.allInspections[0]?.id) {
      setSelectedRfiId(workspaceInput.allInspections[0].id);
    }
    if (initKind === 'SINGLE_NCR' && initialState.targetId) {
      setSelectedNcrId(initialState.targetId);
    } else if (!selectedNcrId && workspaceInput.allNcrs[0]?.id) {
      setSelectedNcrId(workspaceInput.allNcrs[0].id);
    }
    if (initKind === 'SINGLE_LAB' && initialState.targetId) {
      setSelectedLabId(initialState.targetId);
    } else if (!selectedLabId && workspaceInput.allLabTests[0]?.id) {
      setSelectedLabId(workspaceInput.allLabTests[0].id);
    }
    setScopeMode(
      hasActiveFilters && initialState.useActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
    );
    setWorkflowFilter('ALL');
  }, [
    isOpen,
    initialState,
    hasActiveFilters,
    workspaceInput.allInspections,
    workspaceInput.allNcrs,
    workspaceInput.allLabTests,
  ]);

  const isSenderSigLocked = useMemo(() => {
    if (!isOpen) return false;
    let activeRecords: any[] = [];
    if (activeKind === 'SINGLE_RFI') {
      const target =
        workspaceInput.allInspections.find((r) => r.id === selectedRfiId) ||
        workspaceInput.allInspections[0];
      activeRecords = target ? [target] : [];
    } else if (activeKind === 'SINGLE_NCR') {
      const target =
        workspaceInput.allNcrs.find((n) => n.id === selectedNcrId) ||
        workspaceInput.allNcrs[0];
      activeRecords = target ? [target] : [];
    } else if (activeKind === 'SINGLE_LAB') {
      const target =
        workspaceInput.allLabTests.find((l) => l.id === selectedLabId) ||
        workspaceInput.allLabTests[0];
      activeRecords = target ? [target] : [];
    } else if (activeKind === 'RFI_REGISTER') {
      activeRecords =
        scopeMode === 'ACTIVE_FILTERS'
          ? workspaceInput.filteredInspections
          : workspaceInput.allInspections;
    } else if (activeKind === 'NCR_REGISTER') {
      activeRecords =
        scopeMode === 'ACTIVE_FILTERS'
          ? workspaceInput.filteredNcrs
          : workspaceInput.allNcrs;
    } else if (activeKind === 'LAB_MRS_SUMMARY') {
      activeRecords =
        scopeMode === 'ACTIVE_FILTERS'
          ? workspaceInput.filteredLabTests
          : workspaceInput.allLabTests;
    } else {
      activeRecords = [
        ...(scopeMode === 'ACTIVE_FILTERS'
          ? workspaceInput.filteredInspections
          : workspaceInput.allInspections),
        ...(scopeMode === 'ACTIVE_FILTERS'
          ? workspaceInput.filteredNcrs
          : workspaceInput.allNcrs),
        ...(scopeMode === 'ACTIVE_FILTERS'
          ? workspaceInput.filteredLabTests
          : workspaceInput.allLabTests),
      ];
    }
    return areDocsLockedForSender(activeRecords, project);
  }, [
    isOpen,
    activeKind,
    selectedRfiId,
    selectedNcrId,
    selectedLabId,
    scopeMode,
    workspaceInput,
    project,
  ]);

  const effectiveIncludeDigitalSignatures = isSenderSigLocked || includeDigitalSignatures;

  const reportConfig: QcReportConfig = useMemo(
    () => ({
      kind: activeKind,
      orientation,
      scopeMode,
      workflowFilter,
      selectedRfiId,
      selectedNcrId,
      selectedLabId,
      includeChecklists,
      includeContractualImpact,
      includeWorkflowHistory,
      includeDigitalSignatures: effectiveIncludeDigitalSignatures,
      activeFiltersSummary:
        scopeMode === 'ACTIVE_FILTERS' ? activeFiltersSummary : undefined,
    }),
    [
      activeKind,
      orientation,
      scopeMode,
      workflowFilter,
      selectedRfiId,
      selectedNcrId,
      selectedLabId,
      includeChecklists,
      includeContractualImpact,
      includeWorkflowHistory,
      effectiveIncludeDigitalSignatures,
      activeFiltersSummary,
    ],
  );

  const computedWorkspace = useMemo(() => {
    if (!isOpen) return null;
    return computeQcWorkspace(workspaceInput, reportConfig, project);
  }, [isOpen, workspaceInput, reportConfig, project]);

  const reportParts = useMemo(() => {
    if (!computedWorkspace) return null;
    return buildOfficialQcReportParts(project, computedWorkspace, reportConfig);
  }, [project, computedWorkspace, reportConfig]);

  if (!isOpen || !computedWorkspace || !reportParts) return null;

  const isEmpty =
    (activeKind === 'SINGLE_RFI' && !computedWorkspace.targetRfi) ||
    (activeKind === 'SINGLE_NCR' && !computedWorkspace.targetNcr) ||
    (activeKind === 'SINGLE_LAB' && !computedWorkspace.targetLab) ||
    (activeKind === 'RFI_REGISTER' && computedWorkspace.scopedInspections.length === 0) ||
    (activeKind === 'NCR_REGISTER' && computedWorkspace.scopedNcrs.length === 0) ||
    (activeKind === 'LAB_MRS_SUMMARY' &&
      computedWorkspace.scopedLabTests.length === 0 &&
      computedWorkspace.mrsRecords.length === 0);

  const currentTabInfo = REPORT_TABS.find((t) => t.kind === activeKind) || REPORT_TABS[0];
  const headerSubtitle = `${project?.title || 'پروژه'} · ${workspaceInput.allInspections.length.toLocaleString('fa-IR')} RFI · ${workspaceInput.allNcrs.length.toLocaleString('fa-IR')} NCR · ${workspaceInput.allLabTests.length.toLocaleString('fa-IR')} آزمایش · ${computedWorkspace.contractBadge}`;

  const handlePrint = () => {
    triggerOfficialReportPrint(reportParts);
  };

  const handleExportCsv = () => {
    exportQcReportCsv(project, computedWorkspace, reportConfig);
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  return (
    <div
      className="fixed inset-0 z-[180] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qc-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1480px] h-[94vh] flex flex-col overflow-hidden">
        {/* Header */}
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="qc-print-modal-title"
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

          {/* 7-Tab Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {REPORT_TABS.map((tab) => {
              const isActive = activeKind === tab.kind;
              return (
                <button
                  key={tab.kind}
                  type="button"
                  onClick={() => {
                    setActiveKind(tab.kind);
                    setOrientation(tab.defaultOrientation);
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

            {/* Single Document Selectors */}
            {activeKind === 'SINGLE_RFI' && workspaceInput.allInspections.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  درخواست بازرسی (RFI) انتخاب‌شده
                </label>
                <select
                  value={computedWorkspace.targetRfi?.id || ''}
                  onChange={(e) => setSelectedRfiId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.allInspections.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.rfiNumber} — {r.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeKind === 'SINGLE_NCR' && workspaceInput.allNcrs.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  گزارش عدم انطباق (NCR) انتخاب‌شده
                </label>
                <select
                  value={computedWorkspace.targetNcr?.id || ''}
                  onChange={(e) => setSelectedNcrId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.allNcrs.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.ncrNumber} — {n.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeKind === 'SINGLE_LAB' && workspaceInput.allLabTests.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  شیت آزمایشگاهی انتخاب‌شده
                </label>
                <select
                  value={computedWorkspace.targetLab?.id || ''}
                  onChange={(e) => setSelectedLabId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.allLabTests.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.testNumber} — {l.sampleLocation || l.testType}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Scope & Workflow Filters for Register / Executive Tabs */}
            {!isSingleKind(activeKind) && (
              <>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    دامنه پرونده‌های کنترل کیفیت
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
                    فیلتر وضعیت کیفی / گردش کار
                  </label>
                  <select
                    value={workflowFilter}
                    onChange={(e) => setWorkflowFilter(e.target.value as QcWorkflowFilter)}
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

            {/* Single Document Section Toggles */}
            {isSingleKind(activeKind) && (
              <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                {activeKind === 'SINGLE_RFI' && (
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>درج جدول بندهای چک‌لیست کنترلی</span>
                    <input
                      type="checkbox"
                      checked={includeChecklists}
                      onChange={(e) => setIncludeChecklists(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                )}
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>درج بخش پیوند قراردادی و اثرات مالی</span>
                  <input
                    type="checkbox"
                    checked={includeContractualImpact}
                    onChange={(e) => setIncludeContractualImpact(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>درج جدول سوابق و تاریخچه گردش کار</span>
                  <input
                    type="checkbox"
                    checked={includeWorkflowHistory}
                    onChange={(e) => setIncludeWorkflowHistory(e.target.checked)}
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
                <span>درج خودکار جدول ۹ امضای سه‌جانبه</span>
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
                  در این بخش مطابق دامنه یا فیلتر انتخاب‌شده پرونده‌ای وجود ندارد. می‌توانید محدوده را به «کل پروژه» بازگردانید یا تب دیگری را انتخاب کنید.
                </p>
                {(scopeMode === 'ACTIVE_FILTERS' || workflowFilter !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setScopeMode('ALL_PROJECT');
                      setWorkflowFilter('ALL');
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    <span>بازنشانی فیلتر و نمایش کل پروژه</span>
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
                    title="پیش‌نمایش گزارش رسمی کنترل کیفیت"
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

export default QcOfficialPrintModal;
