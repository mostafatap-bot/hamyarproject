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
import { Project, WorkflowStatus } from '../../../types';
import {
  OfficialPrintOrientation,
  areDocsLockedForSender,
  triggerSynchronousPortalPrint,
} from '../../../services/officialReportTemplate';
import {
  CbsReportNode,
  CbsReportStatement,
  CbsStatementReportKind,
  CbsStatementsReportConfig,
  buildOfficialCbsStatementReportParts,
  computeCbsStatementReportBreakdown,
  exportCbsStatementReportXlsx,
} from '../../../services/cbsReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

interface CbsStatementsOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialKind?: CbsStatementReportKind;
  targetStatement: CbsReportStatement | null;
  project: Project | undefined;
  statements: CbsReportStatement[];
  nodes: CbsReportNode[];
}

const REPORT_TABS: {
  kind: CbsStatementReportKind;
  label: string;
  shortLabel: string;
}[] = [
  {
    kind: 'SUMMARY_ALL',
    label: 'گزارش جامع کل صورت‌وضعیت‌های پیمان',
    shortLabel: 'کل صورت‌وضعیت‌ها',
  },
  {
    kind: 'COVER_SHEET',
    label: 'برگ روکش مالی و صورت‌حساب رسمی دوره',
    shortLabel: 'روکش مالی رسمی',
  },
  {
    kind: 'CHAPTERS_SUMMARY',
    label: 'خلاصه مالی به تفکیک سرفصل‌های اصلی (فصول)',
    shortLabel: 'خلاصه سرفصل‌ها',
  },
  {
    kind: 'DETAILED_BREAKDOWN',
    label: 'ریز تفصیلی کارکرد ساختار شکست / بسته‌های کاری',
    shortLabel: 'ریز کارکرد ردیف‌ها',
  },
  {
    kind: 'TRI_PARTY_AUDIT',
    label: 'گزارش ممیزی و مقایسه سه‌جانبه (پیمانکار / مشاور / کارفرما)',
    shortLabel: 'ممیزی سه‌جانبه',
  },
];

const getDefaultOrientationForKind = (
  kind: CbsStatementReportKind,
): OfficialPrintOrientation => (kind === 'COVER_SHEET' ? 'portrait' : 'landscape');

const normalizeNum = (n?: string) => {
  const s = String(n || '0')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\d.-]/g, '');
  const parsed = parseInt(s, 10);
  return Number.isFinite(parsed) ? parsed : 0;
};

const CbsStatementsOfficialPrintModal: React.FC<CbsStatementsOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  initialKind = 'COVER_SHEET',
  targetStatement,
  project,
  statements,
  nodes,
}) => {
  const sortedStatements = useMemo(
    () =>
      [...statements]
        .filter((s) => !(s as any).isArchived)
        .sort((a, b) => normalizeNum(a.number) - normalizeNum(b.number)),
    [statements],
  );

  const [activeKind, setActiveKind] = useState<CbsStatementReportKind>(initialKind);
  const [selectedStmtId, setSelectedStmtId] = useState<string>(targetStatement?.id || '');
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>(
    getDefaultOrientationForKind(initialKind),
  );
  const [allWorkflowFilter, setAllWorkflowFilter] = useState<
    'ALL' | 'APPROVED_ONLY' | 'NON_DRAFT'
  >('ALL');
  const [onlyActiveRows, setOnlyActiveRows] = useState<boolean>(false);
  const [includeContractTermsBox, setIncludeContractTermsBox] = useState<boolean>(true);
  const [includeDigitalSignatures, setIncludeDigitalSignatures] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(84);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const effectiveInitKind =
      sortedStatements.length === 0 ? 'SUMMARY_ALL' : initialKind;
    setActiveKind(effectiveInitKind);
    setOrientation(getDefaultOrientationForKind(effectiveInitKind));
    if (targetStatement?.id) {
      setSelectedStmtId(targetStatement.id);
    } else if (sortedStatements.length > 0) {
      setSelectedStmtId(sortedStatements[sortedStatements.length - 1].id);
    } else {
      setSelectedStmtId('');
    }
  }, [isOpen, initialKind, targetStatement?.id, sortedStatements]);

  const effectiveTargetStatement = useMemo(() => {
    if (selectedStmtId) {
      const found = sortedStatements.find((s) => s.id === selectedStmtId);
      if (found) return found;
    }
    return targetStatement || sortedStatements[sortedStatements.length - 1] || null;
  }, [selectedStmtId, sortedStatements, targetStatement]);

  const filteredSummaryStatements = useMemo(() => {
    return sortedStatements.filter((s) => {
      const st = String(s.status || '').toUpperCase();
      if (allWorkflowFilter === 'APPROVED_ONLY') {
        return Boolean(
          s.isFinalFrozen ||
            st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
            st === 'APPROVED_BY_EMPLOYER' ||
            st === 'APPROVED' ||
            st === 'PAID',
        );
      }
      if (allWorkflowFilter === 'NON_DRAFT') {
        return (
          st !== WorkflowStatus.DRAFT &&
          st !== 'DRAFT' &&
          st !== WorkflowStatus.REJECTED &&
          st !== 'REJECTED'
        );
      }
      return true;
    });
  }, [sortedStatements, allWorkflowFilter]);

  const isSenderSigLocked = useMemo(() => {
    const docs =
      activeKind === 'SUMMARY_ALL'
        ? filteredSummaryStatements
        : effectiveTargetStatement
          ? [effectiveTargetStatement]
          : [];
    return areDocsLockedForSender(docs as any, project);
  }, [activeKind, filteredSummaryStatements, effectiveTargetStatement, project]);

  const reportConfig: CbsStatementsReportConfig = useMemo(
    () => ({
      kind: activeKind,
      orientation,
      allWorkflowFilter,
      onlyActiveRows,
      includeContractTermsBox,
      includeDigitalSignatures: isSenderSigLocked || includeDigitalSignatures,
    }),
    [
      activeKind,
      orientation,
      allWorkflowFilter,
      onlyActiveRows,
      includeContractTermsBox,
      isSenderSigLocked,
      includeDigitalSignatures,
    ],
  );

  const activeBreakdown = useMemo(() => {
    if (!isOpen || !effectiveTargetStatement || activeKind === 'SUMMARY_ALL') return null;
    return computeCbsStatementReportBreakdown(
      effectiveTargetStatement,
      sortedStatements,
      nodes,
      project,
    );
  }, [isOpen, effectiveTargetStatement, activeKind, sortedStatements, nodes, project]);

  const reportParts = useMemo(() => {
    if (!isOpen) return null;
    return buildOfficialCbsStatementReportParts({
      project,
      targetStatement: effectiveTargetStatement,
      allProjectStatements: sortedStatements,
      nodes,
      config: reportConfig,
    });
  }, [isOpen, project, effectiveTargetStatement, sortedStatements, nodes, reportConfig]);

  if (!isOpen || !reportParts) return null;

  const isSummaryEmpty =
    activeKind === 'SUMMARY_ALL' && filteredSummaryStatements.length === 0;
  const isSingleEmpty =
    activeKind !== 'SUMMARY_ALL' && (!effectiveTargetStatement || sortedStatements.length === 0);
  const isEmpty = isSummaryEmpty || isSingleEmpty;

  const handleKindChange = (newKind: CbsStatementReportKind) => {
    setActiveKind(newKind);
    setOrientation(getDefaultOrientationForKind(newKind));
  };

  const handlePrint = () => {
    const docTitle =
      activeKind === 'SUMMARY_ALL'
        ? `گزارش جامع صورت‌وضعیت‌ها - ${project?.title || ''}`
        : `صورت‌وضعیت ${effectiveTargetStatement?.number || ''} - ${project?.title || ''}`;
    triggerSynchronousPortalPrint(
      reportParts.portalCss,
      reportParts.bodyHtml,
      docTitle,
      reportParts.standaloneHtml,
      reportParts.docCode,
    );
  };

  const handleExportXlsx = () => {
    exportCbsStatementReportXlsx({
      project,
      targetStatement: effectiveTargetStatement,
      allProjectStatements:
        activeKind === 'SUMMARY_ALL' ? filteredSummaryStatements : sortedStatements,
      nodes,
      config: reportConfig,
    });
  };

  const currentTabInfo = REPORT_TABS.find((t) => t.kind === activeKind) || REPORT_TABS[0];
  const currency = project?.currency || 'ریال';

  const headerSubtitle =
    activeKind === 'SUMMARY_ALL'
      ? `${project?.title || 'پروژه'} · ${filteredSummaryStatements.length.toLocaleString('fa-IR')} صورت‌وضعیت ثبت‌شده`
      : `صورت‌وضعیت شماره ${effectiveTargetStatement?.number || '---'} · کارکرد دوره: ${Math.round(
          activeBreakdown?.deductions.effectivePeriodGross || 0,
        ).toLocaleString('fa-IR')} ${currency} · خالص قابل پرداخت: ${Math.round(
          activeBreakdown?.deductions.netPayable || 0,
        ).toLocaleString('fa-IR')} ${currency}`;

  const availableTabs =
    sortedStatements.length > 0
      ? REPORT_TABS
      : REPORT_TABS.filter((t) => t.kind === 'SUMMARY_ALL');

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-2 sm:p-4 bg-stone-950/75 backdrop-blur-sm animate-fadeIn"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cbs-statements-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1480px] h-[94vh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="cbs-statements-print-modal-title"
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
                onClick={handleExportXlsx}
                disabled={isEmpty}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-700 text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
              >
                <FileSpreadsheet size={15} />
                <span>خروجی اکسل</span>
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

          {/* Report Kind Tabs */}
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

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* Sidebar */}
          <aside className="w-full lg:w-[320px] shrink-0 border-b lg:border-b-0 lg:border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center gap-2 text-xs font-extrabold text-stone-800 dark:text-slate-100 pb-2 border-b border-stone-200 dark:border-slate-800">
              <SlidersHorizontal size={15} />
              <span>تنظیمات قالب و محتوای گزارش</span>
            </div>

            {activeKind !== 'SUMMARY_ALL' && sortedStatements.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  صورت‌وضعیت انتخاب‌شده
                </label>
                <select
                  value={effectiveTargetStatement?.id || ''}
                  onChange={(e) => setSelectedStmtId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {sortedStatements.map((s) => (
                    <option key={s.id} value={s.id}>
                      شماره {s.number}
                      {s.description ? ` - ${s.description}` : ''} (
                      {s.endDate || s.startDate || s.date || 'بدون تاریخ'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Orientation */}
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

            {/* Workflow filter for SUMMARY_ALL */}
            {activeKind === 'SUMMARY_ALL' && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                  فیلتر وضعیت گردش‌کار دوره‌ها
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
                    onClick={() => setAllWorkflowFilter('NON_DRAFT')}
                    className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                      allWorkflowFilter === 'NON_DRAFT'
                        ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                        : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                    }`}
                  >
                    غیر پیش‌نویس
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
                    فقط مصوب
                  </button>
                </div>
              </div>
            )}

            {/* Shared & Context Toggles */}
            <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
              <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                اجزای نمایش‌داده‌شده در گزارش
              </span>

              {(activeKind === 'DETAILED_BREAKDOWN' ||
                activeKind === 'TRI_PARTY_AUDIT') && (
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>فقط ردیف‌های دارای کارکرد دوره یا قبلی</span>
                  <input
                    type="checkbox"
                    checked={onlyActiveRows}
                    onChange={(e) => setOnlyActiveRows(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
              )}

              <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                <span>درج مشخصات قرارداد و طرفین در بالای جدول</span>
                <input
                  type="checkbox"
                  checked={includeContractTermsBox}
                  onChange={(e) => setIncludeContractTermsBox(e.target.checked)}
                  className="w-4 h-4 accent-stone-900 cursor-pointer"
                />
              </label>

              <div className="space-y-1.5">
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
            </div>
          </aside>

          {/* Live A4 Paper Preview */}
          <main className="flex-1 min-w-0 bg-stone-200/80 dark:bg-slate-950 overflow-auto p-4 sm:p-6 flex justify-center items-start">
            {isEmpty ? (
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-8 max-w-md text-center my-auto space-y-4">
                <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
                  {sortedStatements.length === 0
                    ? 'هیچ صورت‌وضعیتی برای این قرارداد ثبت نشده است'
                    : 'صورت‌وضعیتی با فیلتر انتخاب‌شده یافت نشد'}
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  {sortedStatements.length === 0
                    ? 'ابتدا حداقل یک صورت‌وضعیت دوره ثبت نمایید تا گزارش‌های رسمی تولید شوند.'
                    : 'در حال حاضر صورت‌وضعیتی متناسب با فیلتر وضعیت انتخاب‌شده برای چاپ وجود ندارد.'}
                </p>
                {isSummaryEmpty && sortedStatements.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setAllWorkflowFilter('ALL')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    <span>نمایش کل صورت‌وضعیت‌های قرارداد</span>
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
        enabled={!isEmpty}
      />
    </div>
  );
};

export default CbsStatementsOfficialPrintModal;
