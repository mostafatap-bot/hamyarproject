import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Printer,
  FileSpreadsheet,
  ZoomIn,
  ZoomOut,
  FileText,
  Send,
  Clock,
  Award,
  Layers,
  Lock,
} from 'lucide-react';
import { Project } from '../../../types';
import { DccDocument, DccKpis, DccTransmittal } from '../../../types/dcc';
import { DccService } from '../../../services/dccService';
import {
  buildOfficialDccReportParts,
  DccPrintScopeMode,
  DccReportConfig,
  DccReportKind,
} from '../../../services/dccReportTemplate';
import { getDefaultOrientationForDccDoc } from '../../../services/dccOriginPrintDispatcher';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';
import {
  OfficialPrintOrientation,
  triggerSynchronousPortalPrint,
} from '../../../services/officialReportTemplate';

interface DccOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialKind: DccReportKind;
  initialDocId?: string;
  initialTransmittalId?: string;
  project: Project | undefined;
  allVisibleDocs: DccDocument[];
  filteredDocs: DccDocument[];
  transmittals: DccTransmittal[];
  hasActiveFilters: boolean;
  activeFiltersSummary?: string;
}

// General DCC register/analytics report kinds (single-document print is triggered exclusively from that document's print button)
const GENERAL_REPORT_KINDS: {
  id: DccReportKind;
  label: string;
  defaultOrientation: OfficialPrintOrientation;
  icon: React.ReactNode;
}[] = [
  {
    id: 'MDR_REGISTER',
    label: 'دفتر جامع مدارک (MDR)',
    defaultOrientation: 'landscape',
    icon: <Layers size={14} />,
  },
  {
    id: 'TRANSMITTAL_REGISTER',
    label: 'فهرست برگه‌های ارسال',
    defaultOrientation: 'landscape',
    icon: <Send size={14} />,
  },
  {
    id: 'SINGLE_TRANSMITTAL',
    label: 'برگه ارسال تکی (Transmittal)',
    defaultOrientation: 'portrait',
    icon: <Send size={14} />,
  },
  {
    id: 'SLA_DELAY_REPORT',
    label: 'گزارش تاخیرات ماده ۲۰ مشاور',
    defaultOrientation: 'landscape',
    icon: <Clock size={14} />,
  },
  {
    id: 'AS_BUILT_HANDOVER_REPORT',
    label: 'کارنامه تحویل موقت (ماده ۳۹)',
    defaultOrientation: 'landscape',
    icon: <Award size={14} />,
  },
];

const DccOfficialPrintModal: React.FC<DccOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  initialKind,
  initialDocId,
  initialTransmittalId,
  project,
  allVisibleDocs,
  filteredDocs,
  transmittals,
  hasActiveFilters,
  activeFiltersSummary,
}) => {
  // When opened via "چاپ شناسنامه مدرک" on a specific document, lock the modal strictly to that single document
  const isSingleDocLockedMode = initialKind === 'SINGLE_DOCUMENT';

  const [kind, setKind] = useState<DccReportKind>(initialKind);
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>('landscape');
  const [scopeMode, setScopeMode] = useState<DccPrintScopeMode>('ALL_VISIBLE');
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [selectedTransmittalId, setSelectedTransmittalId] = useState<string>('');
  const [includeWorkflowHistory, setIncludeWorkflowHistory] = useState(true);
  const [includeAttachmentsList, setIncludeAttachmentsList] = useState(true);
  const [zoom, setZoom] = useState(84);
  const [previewHeight, setPreviewHeight] = useState<number>(1120);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setKind(initialKind);
    const resolvedDocId = initialDocId || allVisibleDocs[0]?.id || '';
    setSelectedDocId(resolvedDocId);
    setSelectedTransmittalId(initialTransmittalId || transmittals[0]?.id || '');
    setScopeMode(hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_VISIBLE');
    if (initialKind === 'SINGLE_DOCUMENT') {
      const targetDoc = allVisibleDocs.find((d) => d.id === resolvedDocId) || allVisibleDocs[0];
      setOrientation(getDefaultOrientationForDccDoc(targetDoc));
    } else {
      const preset = GENERAL_REPORT_KINDS.find((k) => k.id === initialKind);
      setOrientation(preset?.defaultOrientation || 'landscape');
    }
  }, [isOpen, initialKind, initialDocId, initialTransmittalId, allVisibleDocs, transmittals, hasActiveFilters]);

  const scopedDocs = useMemo(
    () => (scopeMode === 'ACTIVE_FILTERS' ? filteredDocs : allVisibleDocs),
    [scopeMode, filteredDocs, allVisibleDocs],
  );

  const selectedDoc = useMemo(
    () => allVisibleDocs.find((d) => d.id === (initialDocId || selectedDocId)) || allVisibleDocs[0],
    [allVisibleDocs, initialDocId, selectedDocId],
  );

  const effectiveProject = useMemo(() => {
    if (kind === 'SINGLE_DOCUMENT' && selectedDoc?.projectId) {
      const found = DccService.getProjects().find(
        (p) => String(p.id) === String(selectedDoc.projectId),
      );
      if (found) return found;
    }
    return project;
  }, [kind, selectedDoc, project]);

  const kpis: DccKpis = useMemo(
    () => DccService.getKpis(scopedDocs, effectiveProject?.id, transmittals),
    [scopedDocs, effectiveProject?.id, transmittals],
  );

  // Signing capability is strictly disabled in DCC Archive (includeDigitalSignatures: false).
  // Only signatures already committed in the document's workflowHistory from its origin module are displayed.
  const config: DccReportConfig = useMemo(
    () => ({
      kind: isSingleDocLockedMode ? 'SINGLE_DOCUMENT' : kind,
      orientation,
      scopeMode,
      selectedDocId: isSingleDocLockedMode ? initialDocId || selectedDoc?.id : selectedDocId,
      selectedTransmittalId,
      includeWorkflowHistory: true,
      includeAttachmentsList: true,
      includeDigitalSignatures: false,
      activeFiltersSummary: scopeMode === 'ACTIVE_FILTERS' ? activeFiltersSummary : undefined,
    }),
    [
      isSingleDocLockedMode,
      kind,
      orientation,
      scopeMode,
      initialDocId,
      selectedDoc?.id,
      selectedDocId,
      selectedTransmittalId,
      activeFiltersSummary,
    ],
  );

  const reportParts = useMemo(
    () =>
      buildOfficialDccReportParts({
        project: effectiveProject,
        docs: isSingleDocLockedMode
          ? selectedDoc
            ? [selectedDoc]
            : allVisibleDocs
          : kind === 'SINGLE_DOCUMENT'
            ? allVisibleDocs
            : scopedDocs,
        transmittals,
        kpis,
        config,
      }),
    [effectiveProject, isSingleDocLockedMode, selectedDoc, kind, allVisibleDocs, scopedDocs, transmittals, kpis, config],
  );

  useEffect(() => {
    setPreviewHeight(orientation === 'landscape' ? 860 : 1120);
  }, [reportParts.standaloneHtml, orientation]);

  if (!isOpen) return null;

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
    DccService.exportMdrCsv(scopedDocs, project?.title || 'DCC_Project');
  };

  return (
    <div
      className="fixed inset-0 z-[1300] bg-stone-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      dir="rtl"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-[96vw] h-[94vh] rounded-2xl border border-stone-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 bg-stone-900 dark:bg-slate-950 text-white flex flex-wrap items-center justify-between gap-4 shrink-0 border-b border-stone-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400/15 text-amber-400 flex items-center justify-center shrink-0">
              {isSingleDocLockedMode ? <FileText size={18} /> : <Printer size={18} />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-black truncate">
                  {isSingleDocLockedMode && selectedDoc
                    ? `پیش‌نمایش و چاپ شناسنامه مدرک: ${selectedDoc.title}`
                    : 'پیش‌نمایش و چاپ رسمی گزارش‌های مرکز کنترل مدارک (DCC)'}
                </h3>
                {isSingleDocLockedMode && selectedDoc && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-800 border border-stone-700 text-[11px] font-bold text-amber-300">
                    <Lock size={11} />
                    قالب رسمی بخش {selectedDoc.moduleLabel} (فقط‌خواندنی · بدون قابلیت امضا)
                  </span>
                )}
              </div>
              <p className="text-[11px] text-stone-400 truncate mt-0.5">
                {effectiveProject?.title || project?.title || 'پروژه'} · شماره مدرک:{' '}
                <span className="font-mono text-stone-200">
                  {isSingleDocLockedMode && selectedDoc ? selectedDoc.documentNumber : reportParts.docCode}
                </span>
                {isSingleDocLockedMode && selectedDoc?.revision ? ` (${selectedDoc.revision})` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {/* In locked single-document mode, provide compact orientation & zoom controls directly in the top bar */}
            {isSingleDocLockedMode && (
              <>
                <div className="inline-flex items-center bg-stone-800 rounded-lg p-0.5 border border-stone-700">
                  <button
                    type="button"
                    onClick={() => setOrientation('portrait')}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                      orientation === 'portrait'
                        ? 'bg-amber-400 text-stone-950 font-black'
                        : 'text-stone-300 hover:text-white'
                    }`}
                  >
                    عمودی (A4)
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrientation('landscape')}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                      orientation === 'landscape'
                        ? 'bg-amber-400 text-stone-950 font-black'
                        : 'text-stone-300 hover:text-white'
                    }`}
                  >
                    افقی (Landscape)
                  </button>
                </div>

                <div className="inline-flex items-center gap-1 bg-stone-800 rounded-lg px-2 py-1 border border-stone-700">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(55, z - 10))}
                    className="p-1 rounded hover:bg-stone-700 text-stone-300 cursor-pointer"
                    title="کوچک‌نمایی"
                  >
                    <ZoomOut size={13} />
                  </button>
                  <span className="text-[11px] font-mono font-bold w-9 text-center tabular-nums text-stone-200">
                    {zoom}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(120, z + 10))}
                    className="p-1 rounded hover:bg-stone-700 text-stone-300 cursor-pointer"
                    title="بزرگ‌نمایی"
                  >
                    <ZoomIn size={13} />
                  </button>
                </div>
              </>
            )}

            {!isSingleDocLockedMode && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-3 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <FileSpreadsheet size={15} className="text-emerald-400" />
                خروجی اکسل MDR
              </button>
            )}

            <OfficialPdfDownloadButton
              payload={reportParts}
              className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 whitespace-nowrap shadow-xs transition-colors cursor-pointer disabled:opacity-40"
            />
            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-black flex items-center gap-1.5 whitespace-nowrap shadow-xs transition-colors cursor-pointer"
            >
              <Printer size={15} />
              چاپ رسمی (پرینتر)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800 transition-colors cursor-pointer"
              aria-label="بستن"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          {/* Sidebar Controls — ONLY shown for general DCC register reports, NEVER when printing a single document */}
          {!isSingleDocLockedMode && (
            <aside className="w-full lg:w-72 bg-stone-50 dark:bg-slate-900/80 border-b lg:border-b-0 lg:border-l border-stone-200 dark:border-slate-800 p-4 space-y-4 overflow-y-auto shrink-0">
              <div>
                <label className="block text-[11px] font-black text-stone-600 dark:text-slate-300 mb-2">
                  نوع گزارش رسمی مرکز کنترل مدارک
                </label>
                <div className="space-y-1.5">
                  {GENERAL_REPORT_KINDS.map((rk) => (
                    <button
                      key={rk.id}
                      type="button"
                      onClick={() => {
                        setKind(rk.id);
                        setOrientation(rk.defaultOrientation);
                      }}
                      className={`w-full px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2 text-right transition-colors whitespace-nowrap ${
                        kind === rk.id
                          ? 'bg-stone-900 text-amber-300 dark:bg-amber-500/20 dark:text-amber-300 border border-stone-900 dark:border-amber-500/40'
                          : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-300 border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {rk.icon}
                      <span className="truncate">{rk.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {kind === 'SINGLE_TRANSMITTAL' && (
                <div>
                  <label className="block text-[11px] font-black text-stone-600 dark:text-slate-300 mb-1.5">
                    انتخاب برگه ارسال (Transmittal)
                  </label>
                  <select
                    value={selectedTransmittalId}
                    onChange={(e) => setSelectedTransmittalId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none"
                  >
                    {transmittals.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.transmittalNumber} — {t.issueDate}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-colors ${
                    orientation === 'portrait'
                      ? 'bg-stone-900 text-white border-stone-900 dark:bg-slate-700'
                      : 'bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 border-stone-200 dark:border-slate-700'
                  }`}
                >
                  عمودی (A4)
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-colors ${
                    orientation === 'landscape'
                      ? 'bg-stone-900 text-white border-stone-900 dark:bg-slate-700'
                      : 'bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 border-stone-200 dark:border-slate-700'
                  }`}
                >
                  افقی (Landscape)
                </button>
              </div>

              {hasActiveFilters && kind !== 'SINGLE_TRANSMITTAL' && (
                <div>
                  <label className="block text-[11px] font-black text-stone-600 dark:text-slate-300 mb-1.5">
                    محدوده داده‌های چاپی
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setScopeMode('ACTIVE_FILTERS')}
                      className={`py-2 px-2 rounded-xl text-[11px] font-bold border ${
                        scopeMode === 'ACTIVE_FILTERS'
                          ? 'bg-amber-500 text-stone-950 border-amber-500 font-black'
                          : 'bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 border-stone-200 dark:border-slate-700'
                      }`}
                    >
                      فیلتر فعلی ({filteredDocs.length.toLocaleString('fa-IR')})
                    </button>
                    <button
                      type="button"
                      onClick={() => setScopeMode('ALL_VISIBLE')}
                      className={`py-2 px-2 rounded-xl text-[11px] font-bold border ${
                        scopeMode === 'ALL_VISIBLE'
                          ? 'bg-amber-500 text-stone-950 border-amber-500 font-black'
                          : 'bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 border-stone-200 dark:border-slate-700'
                      }`}
                    >
                      کل مجاز ({allVisibleDocs.length.toLocaleString('fa-IR')})
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-2 border-t border-stone-200 dark:border-slate-800">
                <label className="flex items-center justify-between text-xs font-bold text-stone-700 dark:text-slate-300 cursor-pointer">
                  <span>درج تاریخچه گردش کار</span>
                  <input
                    type="checkbox"
                    checked={includeWorkflowHistory}
                    onChange={(e) => setIncludeWorkflowHistory(e.target.checked)}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between text-xs font-bold text-stone-700 dark:text-slate-300 cursor-pointer">
                  <span>درج فهرست پیوست‌ها</span>
                  <input
                    type="checkbox"
                    checked={includeAttachmentsList}
                    onChange={(e) => setIncludeAttachmentsList(e.target.checked)}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>
              </div>

              <div className="pt-2 border-t border-stone-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">بزرگنمایی پیش‌نمایش</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(55, z - 10))}
                    className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200"
                  >
                    <ZoomOut size={13} />
                  </button>
                  <span className="text-[11px] font-mono font-bold w-10 text-center tabular-nums text-stone-700 dark:text-slate-200">
                    {zoom}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(120, z + 10))}
                    className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200"
                  >
                    <ZoomIn size={13} />
                  </button>
                </div>
              </div>
            </aside>
          )}

          {/* Preview Iframe */}
          <div className="flex-1 bg-stone-200 dark:bg-slate-950 p-4 sm:p-6 overflow-auto flex justify-center items-start">
            <div
              style={{
                transform: `scale(${zoom / 100})`,
                transformOrigin: 'top center',
                width: orientation === 'landscape' ? '297mm' : '210mm',
                minHeight: orientation === 'landscape' ? '210mm' : '297mm',
              }}
              className="bg-white shadow-2xl rounded-sm overflow-hidden transition-transform shrink-0"
            >
              <iframe
                ref={iframeRef}
                title="DCC Official Print Preview"
                srcDoc={reportParts.standaloneHtml}
                style={{ height: `${previewHeight}px` }}
                onLoad={() => {
                  const iframeDoc = iframeRef.current?.contentDocument;
                  if (iframeDoc && iframeDoc.documentElement) {
                    const nextH = Math.max(
                      orientation === 'landscape' ? 860 : 1120,
                      iframeDoc.documentElement.scrollHeight + 36,
                    );
                    setPreviewHeight(nextH);
                  }
                }}
                className="w-full border-0 bg-white block"
              />
            </div>
          </div>
        </div>
      </div>
      <OfficialPrintPortal portalCss={reportParts.portalCss} bodyHtml={reportParts.bodyHtml} />
    </div>
  );
};

export default DccOfficialPrintModal;
