import React, { useMemo, useRef } from 'react';
import { X, Printer } from 'lucide-react';
import { OfficialLetter, Project } from '../../../types';
import { SystemUser, Organization } from '../../../systemAdminTypes';
import { buildSecretariatLedgerReportParts } from './SecretariatLedgerPrint';
import { triggerSynchronousPortalPrint } from '../../../services/officialReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

interface SecretariatPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  filteredLetters: OfficialLetter[];
  activeProject: Project | null;
  currentOrg: Organization | null;
  currentUser: SystemUser | null;
  targetOrgId?: string;
  handlePrintWindow?: () => void;
}

export const SecretariatPrintModal: React.FC<SecretariatPrintModalProps> = ({
  isOpen,
  onClose,
  filteredLetters,
  activeProject,
  currentOrg,
  currentUser,
  targetOrgId,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const reportParts = useMemo(() => {
    if (!isOpen) return null;
    return buildSecretariatLedgerReportParts(
      filteredLetters,
      activeProject,
      currentOrg,
      currentUser,
      targetOrgId,
      'landscape',
    );
  }, [isOpen, filteredLetters, activeProject, currentOrg, currentUser, targetOrgId]);

  if (!isOpen || !reportParts) return null;

  const handleTriggerPrint = () => {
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
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-stone-950/80 backdrop-blur-md animate-fadeIn"
      dir="rtl"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-6xl rounded-3xl shadow-2xl border border-stone-200 dark:border-slate-800 flex flex-col max-h-[96vh] overflow-hidden">
        {/* Action Header Bar (Screen Only) */}
        <div className="px-5 py-3.5 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between bg-stone-50 dark:bg-slate-800/80 print:hidden shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-amber-500/10 text-amber-600 rounded-xl border border-amber-500/20">
              <Printer size={18} />
            </div>
            <div>
              <h3 className="font-black text-sm text-stone-900 dark:text-white flex items-center gap-2">
                پیش‌نمایش و چاپ رسمی دفتر اندیکاتور و بایگانی دبیرخانه
              </h3>
              <p className="text-[11px] text-stone-500 font-bold">
                قالب یکپارچه و استاندارد گزارشات رسمی با ماتریس ۹ امضای فیکس (A4 Landscape)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <OfficialPdfDownloadButton payload={reportParts} />
            <button
              type="button"
              onClick={handleTriggerPrint}
              className="flex items-center gap-2 px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-stone-950 font-black text-xs rounded-xl transition-all shadow-md active:scale-95 cursor-pointer shadow-amber-500/20"
            >
              <Printer size={16} />
              <span>چاپ رسمی (A4)</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-500 dark:text-slate-400 transition-colors cursor-pointer"
              title="بستن پنجره"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Scrollable Printable Report Paper Sheet (Rendered with Exact Standalone A4 CSS) */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-6 md:p-8 bg-stone-200/80 dark:bg-slate-950">
          <div className="bg-white rounded-2xl shadow-xl border border-stone-300 max-w-[297mm] mx-auto overflow-hidden">
            <iframe
              ref={iframeRef}
              title="پیش‌نمایش رسمی دفتر اندیکاتور"
              srcDoc={reportParts.standaloneHtml}
              style={{
                width: '100%',
                height: 820,
                border: 0,
                display: 'block',
                backgroundColor: '#ffffff',
              }}
              onLoad={() => {
                const doc = iframeRef.current?.contentDocument;
                if (doc && doc.body && iframeRef.current) {
                  iframeRef.current.style.height = `${Math.max(820, doc.documentElement.scrollHeight + 24)}px`;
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
