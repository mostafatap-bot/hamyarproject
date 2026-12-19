import React, { useMemo, useRef, useState } from 'react';
import { FileText, Printer, X } from 'lucide-react';
import { Project } from '../../types';
import {
  OfficialPrintOrientation,
  triggerSynchronousPortalPrint,
} from '../../services/officialReportTemplate';
import { buildContractDatasheetReportParts } from '../../services/dccOriginPrintDispatcher';
import {
  OfficialPdfDownloadButton,
  OfficialPrintPortal,
} from '../../src/components/common/OfficialPrintPortal';

interface ContractDatasheetPrintModalProps {
  project: Project;
  onClose: () => void;
}

export const ContractDatasheetPrintModal: React.FC<ContractDatasheetPrintModalProps> = ({
  project,
  onClose,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>('portrait');

  const reportParts = useMemo(
    () => buildContractDatasheetReportParts(project, orientation, true),
    [project, orientation],
  );

  const handlePrint = () => {
    triggerSynchronousPortalPrint(
      reportParts.portalCss,
      reportParts.bodyHtml,
      reportParts.title,
      reportParts.standaloneHtml,
      reportParts.docCode,
    );
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-3 md:p-6 bg-black/70 backdrop-blur-md animate-fadeIn"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 w-full max-w-5xl rounded-3xl shadow-2xl border border-stone-200 dark:border-slate-800 flex flex-col max-h-[95vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Standardized Action Bar matching DccPrintModal & app-wide print modals */}
        <div className="p-4 border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-stone-50 dark:bg-slate-800/60 print:hidden shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileText size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="font-black text-sm text-stone-900 dark:text-white truncate">
              پیش‌نمایش و چاپ شناسنامه رسمی پیمان
            </span>
            <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-lg border border-amber-500/20 shrink-0">
              {project.contractNumber || `PRJ-${project.id}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Standard A4 Portrait / Landscape Switcher */}
            <div className="inline-flex items-center rounded-xl bg-stone-200/70 dark:bg-slate-900 p-0.5 border border-stone-300/70 dark:border-slate-700 text-[11px] font-black">
              <button
                type="button"
                onClick={() => setOrientation('portrait')}
                className={`px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  orientation === 'portrait'
                    ? 'bg-white dark:bg-slate-800 text-stone-900 dark:text-white shadow-sm'
                    : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                }`}
              >
                عمودی A4
              </button>
              <button
                type="button"
                onClick={() => setOrientation('landscape')}
                className={`px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  orientation === 'landscape'
                    ? 'bg-white dark:bg-slate-800 text-stone-900 dark:text-white shadow-sm'
                    : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                }`}
              >
                افقی A4
              </button>
            </div>

            <OfficialPdfDownloadButton payload={reportParts} />

            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-black text-xs rounded-xl transition-all shadow-md shadow-amber-500/20 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer size={16} />
              <span>چاپ رسمی</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-500 dark:text-slate-400 transition-colors cursor-pointer"
              aria-label="بستن"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Printable Sheet Preview (Exact Standalone A4 HTML) */}
        <div className="flex-1 overflow-y-auto p-4 md:p-8 bg-stone-200/80 dark:bg-slate-950">
          <div
            className={`bg-white rounded-2xl shadow-xl border border-stone-300 mx-auto overflow-hidden ${
              orientation === 'landscape' ? 'max-w-[297mm]' : 'max-w-[210mm]'
            }`}
          >
            <iframe
              key={`${project.id}_${orientation}`}
              ref={iframeRef}
              title={reportParts.title}
              srcDoc={reportParts.standaloneHtml}
              style={{
                width: '100%',
                height: orientation === 'landscape' ? 860 : 1120,
                border: 0,
                display: 'block',
                backgroundColor: '#ffffff',
              }}
              onLoad={() => {
                const iframeDoc = iframeRef.current?.contentDocument;
                if (iframeDoc && iframeDoc.body && iframeRef.current) {
                  iframeRef.current.style.height = `${Math.max(
                    orientation === 'landscape' ? 860 : 1120,
                    iframeDoc.documentElement.scrollHeight + 24,
                  )}px`;
                }
              }}
            />
          </div>
        </div>
      </div>

      <OfficialPrintPortal
        portalCss={reportParts.portalCss}
        bodyHtml={reportParts.bodyHtml}
        title={reportParts.title}
      />
    </div>
  );
};
