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
  triggerSynchronousPortalPrint,
} from '../../../services/officialReportTemplate';
import {
  HseReportConfig,
  HseReportKind,
  HseScopeMode,
  HseWorkflowFilter,
  HseWorkspaceInput,
  buildOfficialHseReportParts,
  computeHseWorkspace,
  exportHseReportCsv,
} from '../../../services/hseReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

export interface HsePrintModalInitialState {
  kind: HseReportKind;
  targetId?: string;
  useActiveFilters?: boolean;
}

interface HseOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialState: HsePrintModalInitialState;
  project: Project | undefined;
  workspaceInput: HseWorkspaceInput;
  hasActiveFilters: boolean;
  activeFiltersSummary?: string;
}

const REPORT_TABS: {
  kind: HseReportKind;
  label: string;
  shortLabel: string;
  defaultOrientation: OfficialPrintOrientation;
}[] = [
  {
    kind: 'SINGLE_PERMIT',
    label: 'برگه رسمی مجوز انجام کار ایمن (PTW)',
    shortLabel: 'مجوز PTW (تکی)',
    defaultOrientation: 'portrait',
  },
  {
    kind: 'SINGLE_INCIDENT',
    label: 'فرم رسمی گزارش و ریشه‌یابی حادثه (RCA / CAPA)',
    shortLabel: 'گزارش حادثه (تکی)',
    defaultOrientation: 'portrait',
  },
  {
    kind: 'SINGLE_ENVIRONMENTAL',
    label: 'برگه رسمی بازرسی و پایش زیست‌محیطی (ISO 14001)',
    shortLabel: 'محیط زیست (تکی)',
    defaultOrientation: 'portrait',
  },
  {
    kind: 'SINGLE_PERIODIC',
    label: 'گزارش ادواری عملکرد ایمنی و بهداشت',
    shortLabel: 'گزارش دوره‌ای (تکی)',
    defaultOrientation: 'portrait',
  },
  {
    kind: 'SINGLE_PLAN',
    label: 'سند رسمی برنامه جامع مدیریت HSE پروژه',
    shortLabel: 'طرح HSE Plan (تکی)',
    defaultOrientation: 'portrait',
  },
  {
    kind: 'SINGLE_NCR',
    label: 'برگه رسمی اخطار ایمنی و توقف کار (ماده ۲۱)',
    shortLabel: 'اخطار NCR/SWO (تکی)',
    defaultOrientation: 'portrait',
  },
  {
    kind: 'SINGLE_CERT',
    label: 'گواهینامه سلامت تجهیزات و معاینات طب کار (ماده ۹۲)',
    shortLabel: 'گواهینامه (تکی)',
    defaultOrientation: 'portrait',
  },
  {
    kind: 'PERMIT_REGISTER',
    label: 'دفتر ثبت جامع مجوزهای کار ایمن (PTW Register)',
    shortLabel: 'دفتر مجوزها',
    defaultOrientation: 'landscape',
  },
  {
    kind: 'INCIDENT_REGISTER',
    label: 'دفتر ثبت جامع حوادث، شبه‌حوادث و خسارات',
    shortLabel: 'دفتر حوادث',
    defaultOrientation: 'landscape',
  },
  {
    kind: 'ENV_REGISTER',
    label: 'دفتر ثبت پایش‌های زیست‌محیطی و پسماند',
    shortLabel: 'دفتر محیط زیست',
    defaultOrientation: 'landscape',
  },
  {
    kind: 'NCR_CERT_REGISTER',
    label: 'دفتر ثبت اخطارهای ماده ۲۱ و گواهینامه‌های ماده ۹۲',
    shortLabel: 'اخطارها و گواهی‌ها',
    defaultOrientation: 'landscape',
  },
  {
    kind: 'EXECUTIVE_HSE_DOSSIER',
    label: 'کارنامه جامع و مدیریتی عملکرد HSE پروژه',
    shortLabel: 'کارنامه مدیریتی HSE',
    defaultOrientation: 'landscape',
  },
];

const WORKFLOW_FILTER_OPTIONS: { id: HseWorkflowFilter; label: string }[] = [
  { id: 'ALL', label: 'همه وضعیت‌های پرونده' },
  { id: 'APPROVED_ONLY', label: 'فقط تاییدشده / فعال / منطبق / مختومه' },
  { id: 'OPEN_PENDING_ONLY', label: 'فقط باز / در انتظار بررسی' },
  { id: 'REJECTED_OR_SWO', label: 'فقط ردشده / توقف کار (SWO) / منقضی' },
];

const isSingleKind = (k: HseReportKind) => k.startsWith('SINGLE_');

const HseOfficialPrintModal: React.FC<HseOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  initialState,
  project,
  workspaceInput,
  hasActiveFilters,
  activeFiltersSummary,
}) => {
  const [activeKind, setActiveKind] = useState<HseReportKind>(initialState.kind);
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>(
    isSingleKind(initialState.kind) ? 'portrait' : 'landscape',
  );

  const [selectedPermitId, setSelectedPermitId] = useState<string>('');
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>('');
  const [selectedEnvId, setSelectedEnvId] = useState<string>('');
  const [selectedPeriodicId, setSelectedPeriodicId] = useState<string>('');
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [selectedNcrId, setSelectedNcrId] = useState<string>('');
  const [selectedCertId, setSelectedCertId] = useState<string>('');

  const [scopeMode, setScopeMode] = useState<HseScopeMode>('ALL_PROJECT');
  const [workflowFilter, setWorkflowFilter] = useState<HseWorkflowFilter>('ALL');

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

    setSelectedPermitId(
      initKind === 'SINGLE_PERMIT' && initialState.targetId
        ? initialState.targetId
        : workspaceInput.allPermits[0]?.id || '',
    );
    setSelectedIncidentId(
      initKind === 'SINGLE_INCIDENT' && initialState.targetId
        ? initialState.targetId
        : workspaceInput.allIncidents[0]?.id || '',
    );
    setSelectedEnvId(
      initKind === 'SINGLE_ENVIRONMENTAL' && initialState.targetId
        ? initialState.targetId
        : workspaceInput.allEnvironmental[0]?.id || '',
    );
    setSelectedPeriodicId(
      initKind === 'SINGLE_PERIODIC' && initialState.targetId
        ? initialState.targetId
        : workspaceInput.allPeriodic[0]?.id || '',
    );
    setSelectedPlanId(
      initKind === 'SINGLE_PLAN' && initialState.targetId
        ? initialState.targetId
        : workspaceInput.allPlans[0]?.id || '',
    );
    setSelectedNcrId(
      initKind === 'SINGLE_NCR' && initialState.targetId
        ? initialState.targetId
        : workspaceInput.allNcrs[0]?.id || '',
    );
    setSelectedCertId(
      initKind === 'SINGLE_CERT' && initialState.targetId
        ? initialState.targetId
        : workspaceInput.allCerts[0]?.id || '',
    );

    setScopeMode(
      hasActiveFilters && initialState.useActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
    );
    setWorkflowFilter('ALL');
  }, [isOpen, initialState, hasActiveFilters, workspaceInput]);

  const isSenderSigLocked = useMemo(() => {
    if (!isOpen) return false;
    let activeRecords: any[] = [];
    const pick = <T,>(all: T[], filtered: T[]) =>
      scopeMode === 'ACTIVE_FILTERS' ? filtered : all;

    switch (activeKind) {
      case 'SINGLE_PERMIT': {
        const t = workspaceInput.allPermits.find((x) => x.id === selectedPermitId) || workspaceInput.allPermits[0];
        activeRecords = t ? [t] : [];
        break;
      }
      case 'SINGLE_INCIDENT': {
        const t = workspaceInput.allIncidents.find((x) => x.id === selectedIncidentId) || workspaceInput.allIncidents[0];
        activeRecords = t ? [t] : [];
        break;
      }
      case 'SINGLE_ENVIRONMENTAL': {
        const t = workspaceInput.allEnvironmental.find((x) => x.id === selectedEnvId) || workspaceInput.allEnvironmental[0];
        activeRecords = t ? [t] : [];
        break;
      }
      case 'SINGLE_PERIODIC': {
        const t = workspaceInput.allPeriodic.find((x) => x.id === selectedPeriodicId) || workspaceInput.allPeriodic[0];
        activeRecords = t ? [t] : [];
        break;
      }
      case 'SINGLE_PLAN': {
        const t = workspaceInput.allPlans.find((x) => x.id === selectedPlanId) || workspaceInput.allPlans[0];
        activeRecords = t ? [t] : [];
        break;
      }
      case 'SINGLE_NCR': {
        const t = workspaceInput.allNcrs.find((x) => x.id === selectedNcrId) || workspaceInput.allNcrs[0];
        activeRecords = t ? [t] : [];
        break;
      }
      case 'SINGLE_CERT': {
        const t = workspaceInput.allCerts.find((x) => x.id === selectedCertId) || workspaceInput.allCerts[0];
        activeRecords = t ? [t] : [];
        break;
      }
      case 'PERMIT_REGISTER':
        activeRecords = pick(workspaceInput.allPermits, workspaceInput.filteredPermits);
        break;
      case 'INCIDENT_REGISTER':
        activeRecords = pick(workspaceInput.allIncidents, workspaceInput.filteredIncidents);
        break;
      case 'ENV_REGISTER':
        activeRecords = pick(workspaceInput.allEnvironmental, workspaceInput.filteredEnvironmental);
        break;
      case 'NCR_CERT_REGISTER':
        activeRecords = [
          ...pick(workspaceInput.allNcrs, workspaceInput.filteredNcrs),
          ...pick(workspaceInput.allCerts, workspaceInput.filteredCerts),
        ];
        break;
      default:
        activeRecords = [
          ...pick(workspaceInput.allPermits, workspaceInput.filteredPermits),
          ...pick(workspaceInput.allIncidents, workspaceInput.filteredIncidents),
          ...pick(workspaceInput.allEnvironmental, workspaceInput.filteredEnvironmental),
          ...pick(workspaceInput.allNcrs, workspaceInput.filteredNcrs),
        ];
        break;
    }
    return areDocsLockedForSender(activeRecords, project);
  }, [
    isOpen,
    activeKind,
    selectedPermitId,
    selectedIncidentId,
    selectedEnvId,
    selectedPeriodicId,
    selectedPlanId,
    selectedNcrId,
    selectedCertId,
    scopeMode,
    workspaceInput,
    project,
  ]);

  const effectiveIncludeDigitalSignatures = isSenderSigLocked || includeDigitalSignatures;

  const reportConfig: HseReportConfig = useMemo(
    () => ({
      kind: activeKind,
      orientation,
      scopeMode,
      workflowFilter,
      selectedPermitId,
      selectedIncidentId,
      selectedEnvId,
      selectedPeriodicId,
      selectedPlanId,
      selectedNcrId,
      selectedCertId,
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
      selectedPermitId,
      selectedIncidentId,
      selectedEnvId,
      selectedPeriodicId,
      selectedPlanId,
      selectedNcrId,
      selectedCertId,
      includeChecklists,
      includeContractualImpact,
      includeWorkflowHistory,
      effectiveIncludeDigitalSignatures,
      activeFiltersSummary,
    ],
  );

  const computedWorkspace = useMemo(() => {
    if (!isOpen) return null;
    return computeHseWorkspace(workspaceInput, reportConfig, project);
  }, [isOpen, workspaceInput, reportConfig, project]);

  const reportParts = useMemo(() => {
    if (!computedWorkspace) return null;
    return buildOfficialHseReportParts(project, computedWorkspace, reportConfig);
  }, [project, computedWorkspace, reportConfig]);

  if (!isOpen || !computedWorkspace || !reportParts) return null;

  const isEmpty =
    (activeKind === 'SINGLE_PERMIT' && !computedWorkspace.targetPermit) ||
    (activeKind === 'SINGLE_INCIDENT' && !computedWorkspace.targetIncident) ||
    (activeKind === 'SINGLE_ENVIRONMENTAL' && !computedWorkspace.targetEnv) ||
    (activeKind === 'SINGLE_PERIODIC' && !computedWorkspace.targetPeriodic) ||
    (activeKind === 'SINGLE_PLAN' && !computedWorkspace.targetPlan) ||
    (activeKind === 'SINGLE_NCR' && !computedWorkspace.targetNcr) ||
    (activeKind === 'SINGLE_CERT' && !computedWorkspace.targetCert) ||
    (activeKind === 'PERMIT_REGISTER' && computedWorkspace.scopedPermits.length === 0) ||
    (activeKind === 'INCIDENT_REGISTER' && computedWorkspace.scopedIncidents.length === 0) ||
    (activeKind === 'ENV_REGISTER' && computedWorkspace.scopedEnvironmental.length === 0) ||
    (activeKind === 'NCR_CERT_REGISTER' &&
      computedWorkspace.scopedNcrs.length === 0 &&
      computedWorkspace.scopedCerts.length === 0);

  const currentTabInfo = REPORT_TABS.find((t) => t.kind === activeKind) || REPORT_TABS[0];
  const headerSubtitle = `${project?.title || 'پروژه'} · ${workspaceInput.allPermits.length.toLocaleString('fa-IR')} پرمیت · ${workspaceInput.allIncidents.length.toLocaleString('fa-IR')} حادثه · ${workspaceInput.allNcrs.length.toLocaleString('fa-IR')} اخطار · ${workspaceInput.allCerts.length.toLocaleString('fa-IR')} گواهی`;

  const handlePrint = () => {
    triggerSynchronousPortalPrint(
      reportParts.portalCss,
      reportParts.bodyHtml,
      reportParts.title,
      reportParts.standaloneHtml,
      reportParts.docCode,
    );
  };

  const handleExportCsv = () => {
    exportHseReportCsv(project, computedWorkspace, reportConfig);
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  return (
    <div
      className="fixed inset-0 z-[180] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hse-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1480px] h-[94vh] flex flex-col overflow-hidden">
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="hse-print-modal-title"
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

        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          <aside className="w-full lg:w-[320px] shrink-0 border-b lg:border-b-0 lg:border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center gap-2 text-xs font-extrabold text-stone-800 dark:text-slate-100 pb-2 border-b border-stone-200 dark:border-slate-800">
              <SlidersHorizontal size={15} />
              <span>تنظیمات قالب و محتوای گزارش</span>
            </div>

            {activeKind === 'SINGLE_PERMIT' && workspaceInput.allPermits.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  مجوز کار (PTW) انتخاب‌شده
                </label>
                <select
                  value={computedWorkspace.targetPermit?.id || ''}
                  onChange={(e) => setSelectedPermitId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.allPermits.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.permitNumber} — {p.title || p.description}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeKind === 'SINGLE_INCIDENT' && workspaceInput.allIncidents.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  حادثه / رویداد انتخاب‌شده
                </label>
                <select
                  value={computedWorkspace.targetIncident?.id || ''}
                  onChange={(e) => setSelectedIncidentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.allIncidents.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.incidentNumber} — {i.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeKind === 'SINGLE_ENVIRONMENTAL' && workspaceInput.allEnvironmental.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  گزارش زیست‌محیطی انتخاب‌شده
                </label>
                <select
                  value={computedWorkspace.targetEnv?.id || ''}
                  onChange={(e) => setSelectedEnvId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.allEnvironmental.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.reportNumber} — {e.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeKind === 'SINGLE_PERIODIC' && workspaceInput.allPeriodic.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  گزارش ادواری انتخاب‌شده
                </label>
                <select
                  value={computedWorkspace.targetPeriodic?.id || ''}
                  onChange={(e) => setSelectedPeriodicId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.allPeriodic.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.reportNumber} — {r.periodName || (r.reportType === 'MONTHLY' ? 'گزارش ماهانه' : 'گزارش هفتگی')}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeKind === 'SINGLE_PLAN' && workspaceInput.allPlans.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  طرح HSE Plan انتخاب‌شده
                </label>
                <select
                  value={computedWorkspace.targetPlan?.id || ''}
                  onChange={(e) => setSelectedPlanId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.allPlans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.planNumber} — {p.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeKind === 'SINGLE_NCR' && workspaceInput.allNcrs.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  اخطار ایمنی / SWO انتخاب‌شده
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

            {activeKind === 'SINGLE_CERT' && workspaceInput.allCerts.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  گواهینامه سلامت انتخاب‌شده
                </label>
                <select
                  value={computedWorkspace.targetCert?.id || ''}
                  onChange={(e) => setSelectedCertId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {workspaceInput.allCerts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.certNumber} — {c.subjectName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!isSingleKind(activeKind) && (
              <>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                    دامنه پرونده‌های HSE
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
                    فیلتر وضعیت اسناد
                  </label>
                  <select
                    value={workflowFilter}
                    onChange={(e) => setWorkflowFilter(e.target.value as HseWorkflowFilter)}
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

            {isSingleKind(activeKind) && (
              <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                {activeKind === 'SINGLE_PERMIT' && (
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>درج جدول بندهای چک‌لیست ایمنی</span>
                    <input
                      type="checkbox"
                      checked={includeChecklists}
                      onChange={(e) => setIncludeChecklists(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                )}
                {(activeKind === 'SINGLE_PERMIT' || activeKind === 'SINGLE_INCIDENT') && (
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>درج بخش پیوند قراردادی و WBS</span>
                    <input
                      type="checkbox"
                      checked={includeContractualImpact}
                      onChange={(e) => setIncludeContractualImpact(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                )}
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>درج جدول سوابق گردش کار</span>
                  <input
                    type="checkbox"
                    checked={includeWorkflowHistory}
                    onChange={(e) => setIncludeWorkflowHistory(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
              </div>
            )}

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

          <main className="flex-1 min-w-0 bg-stone-200/80 dark:bg-slate-950 overflow-auto p-4 sm:p-6 flex justify-center items-start">
            {isEmpty ? (
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-8 max-w-md text-center my-auto space-y-4">
                <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
                  رکوردی برای نمایش در این گزارش یافت نشد
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  در این بخش مطابق دامنه یا فیلتر انتخاب‌شده پرونده‌ای وجود ندارد.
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
                    title="پیش‌نمایش گزارش رسمی HSE"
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

export default HseOfficialPrintModal;
