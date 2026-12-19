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
  MaterialLedgerSubMode,
  MaterialReportKind,
  MaterialScopeMode,
  MaterialsReportConfig,
  MaterialsWorkspaceInput,
  buildOfficialMaterialsReportParts,
  computeMaterialsWorkspace,
  exportMaterialsReportCsv,
} from '../../../services/materialsReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

export interface MaterialsPrintModalInitialState {
  kind: MaterialReportKind;
  ledgerSubMode?: MaterialLedgerSubMode;
  targetMrsId?: string;
  targetMivId?: string;
  targetMrvId?: string;
  targetStocktakingId?: string;
  targetMaterialKey?: string;
  useActiveFilters?: boolean;
}

interface MaterialsOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialState: MaterialsPrintModalInitialState;
  project: Project | undefined;
  workspaceInput: MaterialsWorkspaceInput;
  hasActiveFilters: boolean;
  activeFiltersSummary?: string;
}

const REPORT_TABS: { kind: MaterialReportKind; label: string; shortLabel: string }[] = [
  {
    kind: 'MRS_SINGLE',
    label: 'قبض رسمی ورود و کنترل کیفی مصالح (MRS)',
    shortLabel: 'قبض رسمی ورود (MRS)',
  },
  {
    kind: 'MIV_SINGLE',
    label: 'حواله رسمی خروج و مصرف کارگاهی مصالح (MIV)',
    shortLabel: 'حواله رسمی خروج (MIV)',
  },
  {
    kind: 'BALANCE',
    label: 'گزارش جامع تراز انبار، کنترل کیفیت و ارزش‌گذاری ریالی',
    shortLabel: 'تراز انبار، QC و ارزش',
  },
  {
    kind: 'KARDEX',
    label: 'کاردکس تفصیلی گردش زمانی کالا (Stock Card)',
    shortLabel: 'کاردکس گردش کالا',
  },
  {
    kind: 'LEDGER_ALL',
    label: 'دفتر تجمعی اسناد، برگشت مصالح (MRV) و انبارگردانی',
    shortLabel: 'دفتر اسناد و برگشت/انبارگردانی',
  },
  {
    kind: 'WBS_ANALYTICS',
    label: 'گزارش تحلیلی مصرف (WBS)، کنترل پرت و مصالح پای‌کار',
    shortLabel: 'تحلیل WBS، پرت و پای‌کار',
  },
];

const LEDGER_MODES: { id: MaterialLedgerSubMode; label: string }[] = [
  { id: 'MRS_LIST', label: 'دفتر کل قبوض ورود (MRS)' },
  { id: 'MIV_LIST', label: 'دفتر کل حواله‌های خروج (MIV)' },
  { id: 'MRV_LIST', label: 'دفتر کل برگشت از کارگاه (MRV)' },
  { id: 'MRV_SINGLE', label: 'برگ رسمی برگشت مصالح (MRV)' },
  { id: 'STOCKTAKING_LIST', label: 'فهرست صورت‌جلسات انبارگردانی' },
  { id: 'STOCKTAKING_SINGLE', label: 'صورت‌جلسه رسمی انبارگردانی' },
];

const MaterialsOfficialPrintModal: React.FC<MaterialsOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  initialState,
  project,
  workspaceInput,
  hasActiveFilters,
  activeFiltersSummary,
}) => {
  const [activeKind, setActiveKind] = useState<MaterialReportKind>(initialState.kind);
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>('landscape');

  const [selectedMrsId, setSelectedMrsId] = useState<string>(initialState.targetMrsId || '');
  const [selectedMivId, setSelectedMivId] = useState<string>(initialState.targetMivId || '');
  const [selectedMaterialKey, setSelectedMaterialKey] = useState<string>(
    initialState.targetMaterialKey || '',
  );
  const [ledgerSubMode, setLedgerSubMode] = useState<MaterialLedgerSubMode>(
    initialState.ledgerSubMode || 'MRS_LIST',
  );
  const [selectedMrvId, setSelectedMrvId] = useState<string>(initialState.targetMrvId || '');
  const [selectedStocktakingId, setSelectedStocktakingId] = useState<string>(
    initialState.targetStocktakingId || '',
  );
  const [balanceScopeMode, setBalanceScopeMode] = useState<MaterialScopeMode>(
    hasActiveFilters && initialState.useActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
  );

  // Content toggles
  const [includeQcDetails, setIncludeQcDetails] = useState<boolean>(true);
  const [includeFinancialColumns, setIncludeFinancialColumns] = useState<boolean>(true);
  const [includeOnSiteSection, setIncludeOnSiteSection] = useState<boolean>(true);
  const [includeWbsAndPtw, setIncludeWbsAndPtw] = useState<boolean>(true);
  const [includeAnalyticBoqTable, setIncludeAnalyticBoqTable] = useState<boolean>(true);
  const [includeAnalyticWbsTable, setIncludeAnalyticWbsTable] = useState<boolean>(true);
  const [includeAnalyticOnSiteTable, setIncludeAnalyticOnSiteTable] = useState<boolean>(true);
  const [includeDigitalSignatures, setIncludeDigitalSignatures] = useState<boolean>(true);

  const [zoom, setZoom] = useState<number>(82);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const initKind = initialState.kind;
    const initLedger = initialState.ledgerSubMode || 'MRS_LIST';
    setActiveKind(initKind);
    setLedgerSubMode(initLedger);

    const isSingleTicket =
      initKind === 'MRS_SINGLE' ||
      initKind === 'MIV_SINGLE' ||
      (initKind === 'LEDGER_ALL' &&
        (initLedger === 'MRV_SINGLE' || initLedger === 'STOCKTAKING_SINGLE'));
    setOrientation(isSingleTicket ? 'portrait' : 'landscape');

    setSelectedMrsId(
      initialState.targetMrsId || workspaceInput.projectMrs[0]?.id || '',
    );
    setSelectedMivId(
      initialState.targetMivId || workspaceInput.projectMiv[0]?.id || '',
    );
    setSelectedMrvId(
      initialState.targetMrvId || workspaceInput.projectMrv[0]?.id || '',
    );
    setSelectedStocktakingId(
      initialState.targetStocktakingId || workspaceInput.projectStocktaking[0]?.id || '',
    );
    setSelectedMaterialKey(
      initialState.targetMaterialKey || workspaceInput.balanceRows[0]?.key || '',
    );
    setBalanceScopeMode(
      hasActiveFilters && initialState.useActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
    );
  }, [
    isOpen,
    initialState,
    hasActiveFilters,
    workspaceInput.projectMrs,
    workspaceInput.projectMiv,
    workspaceInput.projectMrv,
    workspaceInput.projectStocktaking,
    workspaceInput.balanceRows,
  ]);

  const isSenderSigLocked = useMemo(() => {
    if (!isOpen) return false;
    let activeRecords: any[] = [];
    if (activeKind === 'MRS_SINGLE') {
      const mrs =
        workspaceInput.projectMrs.find((m) => m.id === selectedMrsId) ||
        workspaceInput.projectMrs[0];
      activeRecords = mrs ? [mrs] : [];
    } else if (activeKind === 'MIV_SINGLE') {
      const miv =
        workspaceInput.projectMiv.find((m) => m.id === selectedMivId) ||
        workspaceInput.projectMiv[0];
      activeRecords = miv ? [miv] : [];
    } else if (activeKind === 'LEDGER_ALL') {
      if (ledgerSubMode === 'MRS_LIST') {
        activeRecords =
          balanceScopeMode === 'ACTIVE_FILTERS'
            ? workspaceInput.filteredMrs
            : workspaceInput.projectMrs;
      } else if (ledgerSubMode === 'MIV_LIST') {
        activeRecords =
          balanceScopeMode === 'ACTIVE_FILTERS'
            ? workspaceInput.filteredMiv
            : workspaceInput.projectMiv;
      } else if (ledgerSubMode === 'MRV_SINGLE') {
        const mrv =
          workspaceInput.projectMrv.find((m) => m.id === selectedMrvId) ||
          workspaceInput.projectMrv[0];
        activeRecords = mrv ? [mrv] : [];
      } else if (ledgerSubMode === 'MRV_LIST') {
        activeRecords =
          balanceScopeMode === 'ACTIVE_FILTERS' && workspaceInput.filteredMrv
            ? workspaceInput.filteredMrv
            : workspaceInput.projectMrv;
      } else if (ledgerSubMode === 'STOCKTAKING_SINGLE') {
        const stk =
          workspaceInput.projectStocktaking.find((s) => s.id === selectedStocktakingId) ||
          workspaceInput.projectStocktaking[0];
        activeRecords = stk ? [stk] : [];
      } else if (ledgerSubMode === 'STOCKTAKING_LIST') {
        activeRecords =
          balanceScopeMode === 'ACTIVE_FILTERS' && workspaceInput.filteredStocktaking
            ? workspaceInput.filteredStocktaking
            : workspaceInput.projectStocktaking;
      }
    } else {
      activeRecords = [
        ...workspaceInput.projectMrs,
        ...workspaceInput.projectMiv,
        ...workspaceInput.projectMrv,
        ...workspaceInput.projectStocktaking,
      ];
    }
    return areDocsLockedForSender(activeRecords, project);
  }, [
    isOpen,
    activeKind,
    ledgerSubMode,
    balanceScopeMode,
    selectedMrsId,
    selectedMivId,
    selectedMrvId,
    selectedStocktakingId,
    workspaceInput,
    project,
  ]);

  const effectiveIncludeDigitalSignatures = isSenderSigLocked || includeDigitalSignatures;

  const reportConfig: MaterialsReportConfig = useMemo(
    () => ({
      kind: activeKind,
      orientation,
      selectedMrsId,
      selectedMivId,
      selectedMaterialKey,
      ledgerSubMode,
      selectedMrvId,
      selectedStocktakingId,
      balanceScopeMode,
      includeQcDetails,
      includeFinancialColumns,
      includeOnSiteSection,
      includeWbsAndPtw,
      includeAnalyticBoqTable,
      includeAnalyticWbsTable,
      includeAnalyticOnSiteTable,
      includeDigitalSignatures: effectiveIncludeDigitalSignatures,
      activeFiltersSummary:
        balanceScopeMode === 'ACTIVE_FILTERS' ? activeFiltersSummary : undefined,
    }),
    [
      activeKind,
      orientation,
      selectedMrsId,
      selectedMivId,
      selectedMaterialKey,
      ledgerSubMode,
      selectedMrvId,
      selectedStocktakingId,
      balanceScopeMode,
      includeQcDetails,
      includeFinancialColumns,
      includeOnSiteSection,
      includeWbsAndPtw,
      includeAnalyticBoqTable,
      includeAnalyticWbsTable,
      includeAnalyticOnSiteTable,
      effectiveIncludeDigitalSignatures,
      activeFiltersSummary,
    ],
  );

  const computedWorkspace = useMemo(() => {
    if (!isOpen) return null;
    return computeMaterialsWorkspace(workspaceInput, reportConfig);
  }, [isOpen, workspaceInput, reportConfig]);

  const reportParts = useMemo(() => {
    if (!computedWorkspace) return null;
    return buildOfficialMaterialsReportParts(project, computedWorkspace, reportConfig);
  }, [project, computedWorkspace, reportConfig]);

  if (!isOpen || !computedWorkspace || !reportParts) return null;

  const isEmpty =
    (activeKind === 'MRS_SINGLE' && !computedWorkspace.targetMrs) ||
    (activeKind === 'MIV_SINGLE' && !computedWorkspace.targetMiv) ||
    (activeKind === 'KARDEX' && !computedWorkspace.targetBalanceItem) ||
    (activeKind === 'BALANCE' && computedWorkspace.effectiveBalanceRows.length === 0) ||
    (activeKind === 'LEDGER_ALL' &&
      ledgerSubMode === 'MRS_LIST' &&
      computedWorkspace.effectiveMrsRows.length === 0) ||
    (activeKind === 'LEDGER_ALL' &&
      ledgerSubMode === 'MIV_LIST' &&
      computedWorkspace.effectiveMivRows.length === 0) ||
    (activeKind === 'LEDGER_ALL' &&
      ledgerSubMode === 'MRV_LIST' &&
      workspaceInput.projectMrv.length === 0) ||
    (activeKind === 'LEDGER_ALL' &&
      ledgerSubMode === 'MRV_SINGLE' &&
      !computedWorkspace.targetMrv) ||
    (activeKind === 'LEDGER_ALL' &&
      ledgerSubMode === 'STOCKTAKING_LIST' &&
      workspaceInput.projectStocktaking.length === 0) ||
    (activeKind === 'LEDGER_ALL' &&
      ledgerSubMode === 'STOCKTAKING_SINGLE' &&
      !computedWorkspace.targetStocktaking);

  const currentTabInfo = REPORT_TABS.find((t) => t.kind === activeKind) || REPORT_TABS[0];
  const currency = project?.currency || 'ریال';

  const headerSubtitle = `${project?.title || 'پروژه'} · ${workspaceInput.balanceRows.length.toLocaleString('fa-IR')} قلم مصالح · ارزش موجودی: ${Math.round(
    workspaceInput.financialStats.totalInventoryValue,
  ).toLocaleString('fa-IR')} ${currency}`;

  const handlePrint = () => {
    triggerOfficialReportPrint(reportParts);
  };

  const handleExportCsv = () => {
    exportMaterialsReportCsv(project, computedWorkspace, reportConfig);
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  return (
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="materials-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1480px] h-[94vh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="materials-print-modal-title"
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
                    if (tab.kind === 'MRS_SINGLE' || tab.kind === 'MIV_SINGLE') {
                      setOrientation('portrait');
                    } else if (
                      tab.kind === 'LEDGER_ALL' &&
                      (ledgerSubMode === 'MRV_SINGLE' || ledgerSubMode === 'STOCKTAKING_SINGLE')
                    ) {
                      setOrientation('portrait');
                    } else {
                      setOrientation('landscape');
                    }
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

            {/* MRS Selector */}
            {activeKind === 'MRS_SINGLE' && workspaceInput.projectMrs.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  قبض ورود انتخاب‌شده (MRS)
                </label>
                <select
                  value={computedWorkspace.targetMrs?.id || ''}
                  onChange={(e) => setSelectedMrsId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.projectMrs.map((rec) => (
                    <option key={rec.id} value={rec.id}>
                      قبض {rec.serialNumber} — {rec.entryDate} ({rec.supplierName || 'انبار'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* MIV Selector */}
            {activeKind === 'MIV_SINGLE' && workspaceInput.projectMiv.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  حواله خروج انتخاب‌شده (MIV)
                </label>
                <select
                  value={computedWorkspace.targetMiv?.id || ''}
                  onChange={(e) => setSelectedMivId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.projectMiv.map((rec) => (
                    <option key={rec.id} value={rec.id}>
                      حواله {rec.serialNumber} — {rec.date} ({rec.requestedBy})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Kardex Material Selector */}
            {activeKind === 'KARDEX' && workspaceInput.balanceRows.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  کالای انتخاب‌شده برای کاردکس
                </label>
                <select
                  value={computedWorkspace.targetBalanceItem?.key || ''}
                  onChange={(e) => setSelectedMaterialKey(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.balanceRows.map((row) => (
                    <option key={row.key} value={row.key}>
                      {row.materialName} ({row.unit}) — مانده:{' '}
                      {row.remaining.toLocaleString('fa-IR')}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Ledger Sub-Mode + MRV/Stocktaking Selector */}
            {activeKind === 'LEDGER_ALL' && (
              <>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    نوع دفتر یا سند قابل چاپ
                  </label>
                  <select
                    value={ledgerSubMode}
                    onChange={(e) => {
                      const next = e.target.value as MaterialLedgerSubMode;
                      setLedgerSubMode(next);
                      if (next === 'MRV_SINGLE' || next === 'STOCKTAKING_SINGLE') {
                        setOrientation('portrait');
                      } else {
                        setOrientation('landscape');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  >
                    {LEDGER_MODES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                {ledgerSubMode === 'MRV_SINGLE' && workspaceInput.projectMrv.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                      برگ برگشت مصالح (MRV)
                    </label>
                    <select
                      value={computedWorkspace.targetMrv?.id || ''}
                      onChange={(e) => setSelectedMrvId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                    >
                      {workspaceInput.projectMrv.map((rec) => (
                        <option key={rec.id} value={rec.id}>
                          برگشت {rec.serialNumber} — {rec.date} ({rec.returnedBy})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {ledgerSubMode === 'STOCKTAKING_SINGLE' &&
                  workspaceInput.projectStocktaking.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                        صورت‌جلسه انبارگردانی
                      </label>
                      <select
                        value={computedWorkspace.targetStocktaking?.id || ''}
                        onChange={(e) => setSelectedStocktakingId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                      >
                        {workspaceInput.projectStocktaking.map((rec) => (
                          <option key={rec.id} value={rec.id}>
                            انبارگردانی {rec.serialNumber} — {rec.date} ({rec.countManager})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
              </>
            )}

            {/* Scope Filter for List Reports */}
            {(activeKind === 'BALANCE' ||
              (activeKind === 'LEDGER_ALL' &&
                (ledgerSubMode === 'MRS_LIST' || ledgerSubMode === 'MIV_LIST'))) && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  دامنه ردیف‌های گزارش
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setBalanceScopeMode('ALL_PROJECT')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      balanceScopeMode === 'ALL_PROJECT'
                        ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                        : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                    }`}
                  >
                    کل پروژه
                  </button>
                  <button
                    type="button"
                    disabled={!hasActiveFilters}
                    onClick={() => setBalanceScopeMode('ACTIVE_FILTERS')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all disabled:opacity-40 cursor-pointer ${
                      balanceScopeMode === 'ACTIVE_FILTERS'
                        ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                        : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                    }`}
                  >
                    مطابق فیلتر صفحه
                  </button>
                </div>
                {balanceScopeMode === 'ACTIVE_FILTERS' && activeFiltersSummary && (
                  <p className="text-[10.5px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 rounded-lg px-2.5 py-1.5 leading-relaxed">
                    فیلتر فعال: {activeFiltersSummary}
                  </p>
                )}
              </div>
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

            {/* Per-Tab Content Checkboxes */}
            <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
              {(activeKind === 'MRS_SINGLE' ||
                activeKind === 'BALANCE' ||
                (activeKind === 'LEDGER_ALL' && ledgerSubMode === 'MRS_LIST')) && (
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>ستون‌های کنترل کیفیت (QC، بچ و شیت آزمایش)</span>
                  <input
                    type="checkbox"
                    checked={includeQcDetails}
                    onChange={(e) => setIncludeQcDetails(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
              )}

              {(activeKind === 'MRS_SINGLE' || activeKind === 'BALANCE') && (
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>نشان و وضعیت مصالح پای‌کار صورت‌وضعیت</span>
                  <input
                    type="checkbox"
                    checked={includeOnSiteSection}
                    onChange={(e) => setIncludeOnSiteSection(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
              )}

              {(activeKind === 'MIV_SINGLE' ||
                activeKind === 'KARDEX' ||
                (activeKind === 'LEDGER_ALL' && ledgerSubMode === 'MIV_LIST')) && (
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>ستون‌های کد WBS، PTW و نسبت پرت</span>
                  <input
                    type="checkbox"
                    checked={includeWbsAndPtw}
                    onChange={(e) => setIncludeWbsAndPtw(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
              )}

              {activeKind !== 'WBS_ANALYTICS' && (
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>ستون‌های بهای واحد و ارزش‌گذاری ریالی</span>
                  <input
                    type="checkbox"
                    checked={includeFinancialColumns}
                    onChange={(e) => setIncludeFinancialColumns(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
              )}

              {activeKind === 'WBS_ANALYTICS' && (
                <>
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>جدول مقایسه با برآورد (BOQ) و پرت مجاز</span>
                    <input
                      type="checkbox"
                      checked={includeAnalyticBoqTable}
                      onChange={(e) => setIncludeAnalyticBoqTable(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>جدول تفکیک هزینه بر اساس کدهای WBS</span>
                    <input
                      type="checkbox"
                      checked={includeAnalyticWbsTable}
                      onChange={(e) => setIncludeAnalyticWbsTable(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>فهرست مصالح پای‌کار قابل درج در صورت‌وضعیت</span>
                    <input
                      type="checkbox"
                      checked={includeAnalyticOnSiteTable}
                      onChange={(e) => setIncludeAnalyticOnSiteTable(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                </>
              )}
            </div>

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
                  سندی برای نمایش در این گزارش یافت نشد
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  در این بخش مطابق دامنه یا فیلتر انتخاب‌شده رکوردی ثبت نشده است. می‌توانید محدوده را به «کل پروژه» بازگردانید یا برگه دیگری را از نوار بالا انتخاب کنید.
                </p>
                {balanceScopeMode === 'ACTIVE_FILTERS' && (
                  <button
                    type="button"
                    onClick={() => setBalanceScopeMode('ALL_PROJECT')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    <span>نمایش کل اقلام پروژه</span>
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
                    title="پیش‌نمایش گزارش رسمی کنترل مصالح"
                    sandbox="allow-same-origin allow-modals"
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

export default MaterialsOfficialPrintModal;
