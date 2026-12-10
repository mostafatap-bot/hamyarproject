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
import { Personnel } from '../../../types';
import { Organization, SystemProject, SystemUser } from '../../../systemAdminTypes';
import {
  OfficialPrintOrientation,
  triggerSynchronousPortalPrint,
} from '../../../services/officialReportTemplate';
import {
  HrReportConfig,
  HrReportKind,
  HrScopeMode,
  buildHrOfficialReportParts,
  exportPersonnelCsv,
} from '../../../services/hrReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

export interface HrPrintModalInitialState {
  kind: HrReportKind;
  selectedPersonnelId?: string;
  useActiveFilters?: boolean;
}

interface HrOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialState: HrPrintModalInitialState;
  filteredPersonnel: Personnel[];
  allScopePersonnel: Personnel[];
  organizations: Organization[];
  projects: SystemProject[];
  systemUsers: SystemUser[];
  hasActiveFilters: boolean;
  activeFiltersSummary?: string;
  scopeLabel?: string;
}

const REPORT_TABS: { kind: HrReportKind; label: string; shortLabel: string }[] = [
  {
    kind: 'ROSTER',
    label: 'فهرست رسمی و شناسنامه جامع پرسنل (کارگزینی و تشکیلات)',
    shortLabel: 'فهرست رسمی پرسنل',
  },
  {
    kind: 'DOSSIER',
    label: 'پرونده رسمی و شناسنامه جامع انفرادی پرسنل',
    shortLabel: 'شناسنامه انفرادی',
  },
  {
    kind: 'ANALYTICS_SUMMARY',
    label: 'گزارش تحلیلی و آماری سرمایه انسانی و شاخص آمادگی سامانه',
    shortLabel: 'گزارش آماری و تحلیلی',
  },
  {
    kind: 'ID_CARDS',
    label: 'صدور و چاپ کارت‌های شناسایی کارگاهی پرسنل',
    shortLabel: 'کارت شناسایی کارگاهی',
  },
];

export const HrOfficialPrintModal: React.FC<HrOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  initialState,
  filteredPersonnel,
  allScopePersonnel,
  organizations,
  projects,
  systemUsers,
  hasActiveFilters,
  activeFiltersSummary,
  scopeLabel,
}) => {
  const [activeKind, setActiveKind] = useState<HrReportKind>(initialState.kind);
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>(
    initialState.kind === 'ROSTER' ? 'landscape' : 'portrait',
  );
  const [scopeMode, setScopeMode] = useState<HrScopeMode>(
    hasActiveFilters && initialState.useActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_SCOPE',
  );
  const [selectedPersonnelId, setSelectedPersonnelId] = useState<string>(
    initialState.selectedPersonnelId || allScopePersonnel[0]?.id || '',
  );

  const [includeContactAndNational, setIncludeContactAndNational] = useState<boolean>(true);
  const [includeEducationAndProjects, setIncludeEducationAndProjects] = useState<boolean>(true);
  const [includeExperienceAndSkills, setIncludeExperienceAndSkills] = useState<boolean>(true);
  const [includeAccountAndSignature, setIncludeAccountAndSignature] = useState<boolean>(true);

  const [zoom, setZoom] = useState<number>(82);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveKind(initialState.kind);
    setOrientation(initialState.kind === 'ROSTER' ? 'landscape' : 'portrait');
    setScopeMode(
      hasActiveFilters && initialState.useActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_SCOPE',
    );
    setSelectedPersonnelId(
      initialState.selectedPersonnelId ||
        filteredPersonnel[0]?.id ||
        allScopePersonnel[0]?.id ||
        '',
    );
  }, [isOpen, initialState, hasActiveFilters, filteredPersonnel, allScopePersonnel]);

  const reportConfig: HrReportConfig = useMemo(
    () => ({
      kind: activeKind,
      orientation,
      scopeMode,
      selectedPersonnelId,
      includeContactAndNational,
      includeEducationAndProjects,
      includeExperienceAndSkills,
      includeAccountAndSignature,
      activeFiltersSummary: scopeMode === 'ACTIVE_FILTERS' ? activeFiltersSummary : undefined,
      scopeLabel,
    }),
    [
      activeKind,
      orientation,
      scopeMode,
      selectedPersonnelId,
      includeContactAndNational,
      includeEducationAndProjects,
      includeExperienceAndSkills,
      includeAccountAndSignature,
      activeFiltersSummary,
      scopeLabel,
    ],
  );

  const reportParts = useMemo(() => {
    if (!isOpen) return null;
    return buildHrOfficialReportParts({
      scopedList: filteredPersonnel,
      allScopeList: allScopePersonnel,
      organizations,
      projects,
      systemUsers,
      config: reportConfig,
    });
  }, [
    isOpen,
    filteredPersonnel,
    allScopePersonnel,
    organizations,
    projects,
    systemUsers,
    reportConfig,
  ]);

  if (!isOpen || !reportParts) return null;

  const activeList = scopeMode === 'ALL_SCOPE' ? allScopePersonnel : filteredPersonnel;
  const isEmpty =
    activeKind === 'DOSSIER' ? allScopePersonnel.length === 0 : activeList.length === 0;

  const currentTabInfo = REPORT_TABS.find((t) => t.kind === activeKind) || REPORT_TABS[0];
  const headerSubtitle = `${scopeLabel || 'محدوده مجاز'} · ${activeList.length.toLocaleString('fa-IR')} پرونده پرسنلی`;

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
    exportPersonnelCsv(activeList, organizations, projects, systemUsers, scopeLabel || 'HR');
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  return (
    <div
      className="fixed inset-0 z-[180] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hr-official-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1480px] h-[94vh] flex flex-col overflow-hidden">
        {/* Header */}
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="hr-official-print-modal-title"
                className="text-sm sm:text-base font-extrabold text-stone-900 dark:text-white truncate"
              >
                {currentTabInfo.label}
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
                {headerSubtitle}
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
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

          {/* 4-Tab Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {REPORT_TABS.map((tab) => {
              const isActive = activeKind === tab.kind;
              return (
                <button
                  key={tab.kind}
                  type="button"
                  onClick={() => {
                    setActiveKind(tab.kind);
                    setOrientation(tab.kind === 'ROSTER' ? 'landscape' : 'portrait');
                  }}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer border ${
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

            {activeKind === 'DOSSIER' && allScopePersonnel.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  پرسنل انتخاب‌شده برای پرونده
                </label>
                <select
                  value={selectedPersonnelId}
                  onChange={(e) => setSelectedPersonnelId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {allScopePersonnel.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.personnelCode} — {p.fullName} ({p.jobLevel})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeKind !== 'DOSSIER' && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  دامنه پرونده‌های گزارش
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setScopeMode('ALL_SCOPE')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                      scopeMode === 'ALL_SCOPE'
                        ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                        : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                    }`}
                  >
                    کل محدوده مجاز
                  </button>
                  <button
                    type="button"
                    disabled={!hasActiveFilters}
                    onClick={() => setScopeMode('ACTIVE_FILTERS')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all disabled:opacity-40 cursor-pointer whitespace-nowrap ${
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
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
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
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                    orientation === 'portrait'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  عمودی (Portrait)
                </button>
              </div>
            </div>

            {(activeKind === 'DOSSIER' || activeKind === 'ROSTER') && (
              <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  ستون‌ها و بخش‌های قابل نمایش
                </span>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>اطلاعات هویتی، کد ملی و تماس</span>
                  <input
                    type="checkbox"
                    checked={includeContactAndNational}
                    onChange={(e) => setIncludeContactAndNational(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>سوابق تحصیلی و پروژه‌های تخصیصی</span>
                  <input
                    type="checkbox"
                    checked={includeEducationAndProjects}
                    onChange={(e) => setIncludeEducationAndProjects(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
                {activeKind === 'DOSSIER' && (
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                    <span>جدول سوابق کاری و مهارت‌ها</span>
                    <input
                      type="checkbox"
                      checked={includeExperienceAndSkills}
                      onChange={(e) => setIncludeExperienceAndSkills(e.target.checked)}
                      className="w-4 h-4 accent-stone-900 cursor-pointer"
                    />
                  </label>
                )}
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>وضعیت حساب کاربری و امضای دیجیتال</span>
                  <input
                    type="checkbox"
                    checked={includeAccountAndSignature}
                    onChange={(e) => setIncludeAccountAndSignature(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
              </div>
            )}
          </aside>

          {/* Live A4 Paper Preview Area */}
          <main className="flex-1 min-w-0 bg-stone-200/80 dark:bg-slate-950 overflow-auto p-4 sm:p-6 flex justify-center items-start">
            {isEmpty ? (
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-8 max-w-md text-center my-auto space-y-4">
                <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
                  پرونده‌ای برای نمایش در این گزارش یافت نشد
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  در این محدوده مطابق فیلتر انتخاب‌شده رکوردی وجود ندارد. می‌توانید دامنه را به «کل محدوده مجاز» بازگردانید.
                </p>
                {scopeMode === 'ACTIVE_FILTERS' && (
                  <button
                    type="button"
                    onClick={() => setScopeMode('ALL_SCOPE')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    <span>نمایش کل پرسنل مجاز</span>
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
                    title="پیش‌نمایش گزارش رسمی منابع انسانی"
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
        enabled={!isEmpty}
      />
    </div>
  );
};

export default HrOfficialPrintModal;
