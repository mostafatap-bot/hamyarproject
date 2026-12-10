import React, { useMemo, useRef } from 'react';
import { X, Printer, Download, Paperclip } from 'lucide-react';
import { DccDocument } from '../../types/dcc';
import { SystemAdminService } from '../../services/systemAdminService';
import { downloadDccAttachment } from '../../utils/dccAttachmentUtils';
import {
  triggerSynchronousPortalPrint,
} from '../../services/officialReportTemplate';
import {
  buildOfficialDccReportParts,
  DccReportConfig,
} from '../../services/dccReportTemplate';
import { getDefaultOrientationForDccDoc } from '../../services/dccOriginPrintDispatcher';
import { DccService } from '../../services/dccService';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../../src/components/common/OfficialPrintPortal';

interface DccPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: DccDocument | null;
}

export const DccPrintModal: React.FC<DccPrintModalProps> = ({
  isOpen,
  onClose,
  document: doc,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const reportParts = useMemo(() => {
    if (!isOpen || !doc) return null;

    const allProjects = SystemAdminService.getProjects();
    const matchedProject = allProjects.find(
      (p) => String(p.id) === String(doc.projectId),
    ) as any;

    const projectContext = matchedProject || {
      id: doc.projectId,
      title: doc.projectName || 'پروژه',
      employerName: doc.employerName || 'کارفرما',
      consultantName: doc.consultantName || 'مهندسین مشاور',
      contractorName: doc.authorName || 'پیمانکار',
    };

    const config: DccReportConfig = {
      kind: 'SINGLE_DOCUMENT',
      orientation: getDefaultOrientationForDccDoc(doc),
      scopeMode: 'ALL_VISIBLE',
      selectedDocId: doc.id,
      includeWorkflowHistory: true,
      includeAttachmentsList: true,
      includeDigitalSignatures: false,
    };

    return buildOfficialDccReportParts({
      project: projectContext,
      docs: [doc],
      transmittals: [],
      kpis: DccService.getKpis([doc], projectContext.id, []),
      config,
    });
  }, [isOpen, doc]);

  if (!isOpen || !doc || !reportParts) return null;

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
      className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-black/70 backdrop-blur-md animate-fadeIn"
      dir="rtl"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl rounded-3xl shadow-2xl border border-stone-200 dark:border-slate-800 flex flex-col max-h-[95vh] overflow-hidden">
        {/* Action Bar (Screen Only) */}
        <div className="p-4 border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-stone-50 dark:bg-slate-800/60 print:hidden shrink-0">
          <div className="flex items-center gap-2">
            <span className="font-black text-sm text-stone-900 dark:text-white">
              پیش‌نمایش و چاپ شناسنامه رسمی سند (DCC Sheet)
            </span>
            <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-lg border border-amber-500/20">
              {doc.documentNumber}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <OfficialPdfDownloadButton payload={reportParts} />
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-black text-xs rounded-xl transition-all shadow-md shadow-amber-500/20 cursor-pointer"
            >
              <Printer size={16} />
              چاپ سند رسمی (A4)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-500 dark:text-slate-400 transition-colors cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Optional Quick Attachment Downloads Strip */}
        {doc.attachments && doc.attachments.length > 0 && (
          <div className="px-4 py-2 bg-amber-50/70 dark:bg-slate-800/40 border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs print:hidden shrink-0">
            <span className="font-bold text-stone-600 dark:text-slate-300 flex items-center gap-1">
              <Paperclip size={13} className="text-amber-600" />
              دانلود سریع پیوست‌ها:
            </span>
            {doc.attachments.map((att, idx) => (
              <button
                key={att.id || idx}
                type="button"
                onClick={() => downloadDccAttachment(att, doc)}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-100 rounded-lg text-[11px] font-bold border border-stone-200 dark:border-slate-700 cursor-pointer transition-colors"
              >
                <Download size={12} className="text-amber-600" />
                <span>{att.name}</span>
              </button>
            ))}
          </div>
        )}

        {/* Printable Sheet Preview (Exact Standalone A4 HTML) */}
        <div className="flex-1 overflow-y-auto p-4 md:p-8 bg-stone-200/80 dark:bg-slate-950">
          <div className="bg-white rounded-2xl shadow-xl border border-stone-300 max-w-[210mm] mx-auto overflow-hidden">
            <iframe
              ref={iframeRef}
              title="پیش‌نمایش شناسنامه رسمی سند DCC"
              srcDoc={reportParts.standaloneHtml}
              style={{
                width: '100%',
                height: 1120,
                border: 0,
                display: 'block',
                backgroundColor: '#ffffff',
              }}
              onLoad={() => {
                const iframeDoc = iframeRef.current?.contentDocument;
                if (iframeDoc && iframeDoc.body && iframeRef.current) {
                  iframeRef.current.style.height = `${Math.max(1120, iframeDoc.documentElement.scrollHeight + 24)}px`;
                }
              }}
            />
          </div>
        </div>
      </div>
      <OfficialPrintPortal portalCss={reportParts.portalCss} bodyHtml={reportParts.bodyHtml} />
    </div>
  );
};
