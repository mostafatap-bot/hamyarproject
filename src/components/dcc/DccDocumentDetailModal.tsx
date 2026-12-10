import React from 'react';
import {
  X,
  FileText,
  Printer,
  ScrollText,
  Paperclip,
  Download,
  Building2,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Lock,
  ExternalLink,
  GitBranch,
} from 'lucide-react';
import { DCC_REVIEW_CODE_LABELS, DccDocument } from '../../../types/dcc';
import { SystemAdminService } from '../../../services/systemAdminService';
import { DccService } from '../../../services/dccService';
import { downloadDccAttachment } from '../../../utils/dccAttachmentUtils';

interface DccDocumentDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: DccDocument | null;
  allVisibleDocuments?: DccDocument[];
  onSelectDocument?: (doc: DccDocument) => void;
  onNavigateToOrigin?: (doc: DccDocument) => void;
  onOpenHistory: (doc: DccDocument) => void;
  onOpenPrint: (doc: DccDocument) => void;
}

export const DccDocumentDetailModal: React.FC<DccDocumentDetailModalProps> = ({
  isOpen,
  onClose,
  document: doc,
  allVisibleDocuments = [],
  onSelectDocument,
  onNavigateToOrigin,
  onOpenHistory,
  onOpenPrint,
}) => {
  if (!isOpen || !doc) return null;

  const ownerOrgName = doc.ownerOrgId
    ? SystemAdminService.getOrganization(doc.ownerOrgId)?.name || doc.ownerOrgId
    : doc.contractorName || '---';
  const currentOrgName = doc.currentOrgId
    ? SystemAdminService.getOrganization(doc.currentOrgId)?.name || doc.currentOrgId
    : '---';

  const raw = doc.rawItem || {};
  const financialAmount =
    raw.totalAmount || raw.netPayable || raw.grossAmount || raw.amount || raw.totalCost || raw.totalClaimAmount;

  const originTarget = DccService.resolveOriginModuleTarget(doc);

  // Compute all revisions of the same documentNumber in this project (ISO 19650 Revision Tree)
  const revisionHistoryChain = allVisibleDocuments
    .filter(
      (d) =>
        String(d.projectId) === String(doc.projectId) &&
        String(d.documentNumber || '').trim().toUpperCase() ===
          String(doc.documentNumber || '').trim().toUpperCase(),
    )
    .sort((a, b) => (b.revision || '').localeCompare(a.revision || ''));

  return (
    <div
      className="fixed inset-0 z-[1200] bg-stone-950/65 backdrop-blur-xs flex items-center justify-center p-4"
      dir="rtl"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-3xl max-h-[90vh] rounded-2xl border border-stone-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden text-stone-800 dark:text-slate-100">
        {/* Header */}
        <div className="px-5 py-4 bg-stone-50 dark:bg-slate-800/80 border-b border-stone-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <FileText size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-black text-amber-700 dark:text-amber-400 tabular-nums">
                  {doc.documentNumber}
                </span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-stone-200/70 dark:bg-slate-700 text-stone-700 dark:text-slate-200">
                  {doc.revision || 'Rev 00'}
                </span>
                {doc.isIfcApproved && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    <CheckCircle2 size={11} />
                    معتبر جهت اجرا (IFC)
                  </span>
                )}
                {doc.isSuperseded && (
                  <span className="text-[10px] font-black px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                    منسوخ شده ({doc.supersededByRev})
                  </span>
                )}
              </div>
              <h3 className="text-sm sm:text-base font-black text-stone-900 dark:text-white mt-1 leading-snug">
                {doc.title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-stone-500 hover:bg-stone-200 dark:hover:bg-slate-700 cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {/* Read-only notice + Jump to origin module */}
          <div className="px-3.5 py-2.5 rounded-xl bg-stone-100 dark:bg-slate-800/70 border border-stone-200 dark:border-slate-700 text-stone-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
            <div className="flex items-center gap-2">
              <Lock size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                حالت فقط‌خواندنی مرکز اسناد (DCC): هرگونه ویرایش یا ارسال گردش کار صرفاً از ماژول منشأ («{doc.moduleLabel}») انجام می‌شود.
              </span>
            </div>
            {onNavigateToOrigin && (
              <button
                type="button"
                onClick={() => onNavigateToOrigin(doc)}
                className="px-2.5 py-1 rounded-lg bg-stone-900 dark:bg-amber-500 hover:bg-stone-800 dark:hover:bg-amber-400 text-white dark:text-stone-950 font-black text-[11px] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <ExternalLink size={12} />
                باز کردن در {originTarget.label}
              </button>
            )}
          </div>

          {/* SLA Alert if applicable */}
          {doc.isOverdueSla && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 flex items-center gap-2 font-bold">
              <AlertTriangle size={16} className="shrink-0" />
              <span>
                تاخیر قراردادی ماده ۲۰ پیمان: این سند{' '}
                <span className="font-black tabular-nums">
                  {(doc.elapsedReviewDays || 0).toLocaleString('fa-IR')} روز
                </span>{' '}
                در بررسی برون‌سازمانی توقف داشته است (سقف مجاز: {(doc.slaAllowedDays || 14).toLocaleString('fa-IR')} روز).
              </span>
            </div>
          )}

          {/* Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold text-stone-400">پروژه / پیمان</div>
              <div className="font-black text-stone-900 dark:text-white mt-0.5">{doc.projectName}</div>
            </div>
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold text-stone-400">بخش و نوع مدرک</div>
              <div className="font-black text-stone-900 dark:text-white mt-0.5">
                {doc.moduleLabel} · {doc.documentTypeLabel}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold text-stone-400">وضعیت فعلی گردش کار</div>
              <div className="mt-1">
                <span className={`inline-block px-2 py-0.5 rounded-lg border text-[10px] font-black ${doc.statusBadgeColor}`}>
                  {doc.statusLabel}
                </span>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold text-stone-400">دیسیپلین تخصصی</div>
              <div className="font-bold text-stone-800 dark:text-slate-200 mt-0.5">{doc.discipline}</div>
            </div>
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold text-stone-400">تاریخ سند / ثبت</div>
              <div className="font-mono font-bold text-stone-800 dark:text-slate-200 mt-0.5 tabular-nums">
                {doc.documentDate} (ثبت: {doc.registrationDate})
              </div>
            </div>
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold text-stone-400">صادرکننده / ثبت‌کننده</div>
              <div className="font-bold text-stone-800 dark:text-slate-200 mt-0.5">
                {doc.authorName}
                {doc.authorRole ? ` (${doc.authorRole})` : ''}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold text-stone-400 flex items-center gap-1">
                <Building2 size={11} />
                سازمان مالک / مستقر فعلی
              </div>
              <div className="font-bold text-stone-800 dark:text-slate-200 mt-0.5">
                مالک: {ownerOrgName}
                {doc.currentOrgId && doc.currentOrgId !== doc.ownerOrgId && (
                  <span className="block text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                    در اختیار: {currentOrgName}
                  </span>
                )}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold text-stone-400">کد بررسی مشاور / WBS / ترانسمیتال</div>
              <div className="font-bold text-stone-800 dark:text-slate-200 mt-0.5 space-y-0.5">
                <div>{doc.reviewCode ? DCC_REVIEW_CODE_LABELS[doc.reviewCode] : '---'}</div>
                <div className="font-mono text-[11px] text-stone-500 dark:text-slate-400">
                  WBS: {doc.wbsCode || '-'} · TRN: {doc.transmittalNumber || '-'}
                </div>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold text-stone-400 flex items-center gap-1">
                <Clock size={11} />
                زمان بررسی برون‌سازمانی
              </div>
              <div className="font-bold text-stone-800 dark:text-slate-200 mt-0.5 tabular-nums">
                {doc.elapsedReviewDays !== undefined
                  ? `${doc.elapsedReviewDays.toLocaleString('fa-IR')} روز از ${doc.slaAllowedDays || 14} روز`
                  : 'در گردش داخلی / تکمیل‌شده'}
              </div>
            </div>
          </div>

          {/* Domain Summary Details */}
          {(financialAmount || raw.requestedDays || raw.location || raw.subject || doc.description) && (
            <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200 dark:border-slate-800 space-y-2">
              <div className="font-black text-stone-800 dark:text-white">خلاصه فنی و محتوایی مدرک</div>
              {financialAmount !== undefined && Number(financialAmount) > 0 && (
                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  مبلغ ریالی / برآورد مرتبط: {Math.round(Number(financialAmount)).toLocaleString('fa-IR')} ریال
                </div>
              )}
              {raw.requestedDays && (
                <div className="text-xs font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                  مدت تاخیر / تمدید پیمان درخواستی: {Number(raw.requestedDays).toLocaleString('fa-IR')} روز
                </div>
              )}
              {raw.location && (
                <div className="text-xs font-bold text-stone-700 dark:text-slate-300">
                  موقعیت کارگاهی: {raw.location}
                </div>
              )}
              {doc.description && (
                <p className="text-xs text-stone-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  {doc.description}
                </p>
              )}
            </div>
          )}

          {/* ISO 19650 Revision History Tree (when multiple revisions exist for this documentNumber) */}
          {revisionHistoryChain.length > 1 && (
            <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200 dark:border-slate-800 space-y-2.5">
              <div className="font-black text-stone-800 dark:text-white flex items-center gap-1.5">
                <GitBranch size={14} className="text-amber-600 dark:text-amber-400" />
                زنجیره ویرایش‌های این مدرک (ISO 19650 Revision History —{' '}
                {revisionHistoryChain.length.toLocaleString('fa-IR')} ویرایش)
              </div>
              <div className="space-y-1.5">
                {revisionHistoryChain.map((revDoc) => {
                  const isCurrent = revDoc.id === doc.id;
                  return (
                    <div
                      key={revDoc.id}
                      onClick={() => onSelectDocument?.(revDoc)}
                      className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 transition-colors ${
                        isCurrent
                          ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
                          : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-black px-2 py-0.5 rounded bg-stone-200/80 dark:bg-slate-800 text-stone-900 dark:text-white text-[11px]">
                          {revDoc.revision || 'Rev 00'}
                        </span>
                        {revDoc.isIfcApproved && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-black text-[10px]">
                            معتبر IFC
                          </span>
                        )}
                        {revDoc.isSuperseded && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 font-bold text-[10px]">
                            منسوخ‌شده
                          </span>
                        )}
                        <span className="font-bold text-stone-700 dark:text-slate-300 truncate">
                          {revDoc.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="font-mono text-stone-500 dark:text-slate-400 tabular-nums">
                          {revDoc.documentDate}
                        </span>
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-black ${revDoc.statusBadgeColor}`}>
                          {revDoc.statusLabel}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Attachments Quick Panel */}
          <div className="space-y-2">
            <div className="font-black text-stone-800 dark:text-white flex items-center gap-1.5">
              <Paperclip size={14} />
              فایل‌ها و مدارک پیوست ({(doc.attachments || []).length.toLocaleString('fa-IR')})
            </div>
            {!doc.attachments || doc.attachments.length === 0 ? (
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/40 text-stone-400 text-[11px] font-bold">
                فایل ضمیمه‌ای برای این مدرک پیوست نشده است.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {doc.attachments.map((att, idx) => (
                  <div
                    key={att.id || idx}
                    className="p-2.5 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-stone-800 dark:text-slate-200 truncate">{att.name}</div>
                      <div className="text-[10px] text-stone-400 font-mono">
                        {att.size || 'ضمیمه'} · {att.uploadDate || doc.documentDate}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadDccAttachment(att, doc)}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 font-black text-[11px] flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Download size={12} />
                      دانلود
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-stone-50 dark:bg-slate-800/70 border-t border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenHistory(doc)}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <ScrollText size={14} />
              مشاهده تاریخچه گردش ({(doc.workflowHistory || []).length.toLocaleString('fa-IR')})
            </button>
            <button
              type="button"
              onClick={() => onOpenPrint(doc)}
              className="px-3.5 py-2 rounded-xl bg-stone-900 dark:bg-amber-500 hover:bg-stone-800 dark:hover:bg-amber-400 text-white dark:text-stone-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <Printer size={14} />
              چاپ رسمی شناسنامه مدرک
            </button>
            {onNavigateToOrigin && (
              <button
                type="button"
                onClick={() => onNavigateToOrigin(doc)}
                className="px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-300 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <ExternalLink size={14} />
                رفتن به بخش منشأ ({originTarget.label})
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-stone-200 dark:bg-slate-700 text-stone-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
          >
            بستن
          </button>
        </div>
      </div>
    </div>
  );
};
