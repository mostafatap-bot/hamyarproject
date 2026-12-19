import React, { useState } from 'react';
import { Archive, CheckCircle2, Info, RotateCcw, Send, X } from 'lucide-react';
import { Project } from '../../types';

interface ContractArchiveModalProps {
  project: Project;
  previousStatusLabel: string;
  isRequestMode?: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => void;
}

export const ContractArchiveModal: React.FC<ContractArchiveModalProps> = ({
  project,
  previousStatusLabel,
  isRequestMode = false,
  onClose,
  onConfirm,
}) => {
  const isArchived = project.status === 'ARCHIVED';
  const [reason, setReason] = useState('');
  const canSubmit = !isRequestMode || reason.trim().length >= 3;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-stone-950/65 backdrop-blur-sm animate-fadeIn"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-slate-800 max-w-md w-full overflow-hidden text-right"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isArchived
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
              }`}
            >
              {isArchived ? <RotateCcw size={20} /> : <Archive size={20} />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-stone-900 dark:text-white truncate">
                {isRequestMode
                  ? isArchived
                    ? 'درخواست بازگردانی قرارداد از بایگانی'
                    : 'درخواست بایگانی کردن قرارداد'
                  : isArchived
                    ? 'بازگردانی قرارداد از بایگانی'
                    : 'تأیید بایگانی کردن قرارداد'}
              </h3>
              <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 truncate mt-0.5">
                {project.title}
                {project.contractNumber ? ` · شماره ${project.contractNumber}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="بستن"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {isRequestMode && (
            <div className="p-3.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800/60 text-xs font-bold text-sky-900 dark:text-sky-200 leading-relaxed flex items-start gap-2">
              <Send size={15} className="text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
              <span>
                بایگانی یا بازگردانی قراردادهای تأییدشده نیازمند <strong>مجوز مدیر کل سیستم</strong> است. پس از ثبت، درخواست شما در کارتابل مدیر کل قرار می‌گیرد و تا زمان تأیید، وضعیت فعلی قرارداد تغییر نمی‌کند.
              </span>
            </div>
          )}

          {isArchived ? (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/60 text-xs font-bold text-emerald-900 dark:text-emerald-200 leading-relaxed flex items-start gap-2.5">
                <CheckCircle2 size={17} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  با بازگردانی، این قرارداد مجدداً به فهرست <strong>پیمان‌های جاری</strong> منتقل می‌شود و وضعیت آن به{' '}
                  <strong>«{previousStatusLabel}»</strong> بازمی‌گردد.
                </div>
              </div>
              {project.archiveReason && (
                <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200/70 dark:border-slate-700 text-[11px] font-bold text-stone-600 dark:text-slate-300">
                  <span className="text-stone-400 dark:text-slate-500 block mb-0.5">علت ثبت‌شده هنگام بایگانی:</span>
                  <span>{project.archiveReason}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/60 space-y-2 text-xs font-bold text-amber-900 dark:text-amber-200 leading-relaxed">
              <div className="flex items-start gap-2">
                <Info size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>پیش از بایگانی به این موارد توجه کنید:</span>
              </div>
              <ul className="list-disc pr-6 space-y-1 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                <li>قرارداد به بخش «بایگانی‌شده» منتقل شده و از فهرست پیمان‌های جاری جدا می‌شود.</li>
                <li>ثبت گزارش روزانه جدید روی این پیمان در بخش اجرا متوقف خواهد شد.</li>
                <li>تمامی صورت‌وضعیت‌ها، نامه‌ها، تضامین و اسناد سایر بخش‌ها بدون تغییر محفوظ می‌مانند.</li>
                <li>در هر زمان می‌توانید از بخش «بایگانی‌شده» آن را به وضعیت قبلی بازگردانید.</li>
              </ul>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300">
              {isRequestMode
                ? `علت درخواست ${isArchived ? 'بازگردانی' : 'بایگانی'} (الزامی برای بررسی مدیر کل):`
                : `علت ${isArchived ? 'بازگردانی' : 'بایگانی'} (اختیاری — ثبت در تاریخچه تغییرات):`}
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                isArchived
                  ? 'مثلاً: نیاز به ثبت صورت‌وضعیت قطعی یا الحاقیه جدید...'
                  : 'مثلاً: اتمام عملیات و تحویل قطعی، توقف موقت پروژه...'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-stone-300 dark:border-slate-700 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-stone-50/80 dark:bg-slate-800/40 border-t border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-stone-600 dark:text-slate-300 hover:bg-stone-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            انصراف
          </button>

          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => onConfirm(reason.trim() || undefined)}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${
              isRequestMode
                ? 'bg-sky-600 hover:bg-sky-700 text-white'
                : isArchived
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-amber-500 hover:bg-amber-600 text-stone-950'
            }`}
          >
            {isRequestMode ? (
              <Send size={14} />
            ) : isArchived ? (
              <RotateCcw size={14} />
            ) : (
              <Archive size={14} />
            )}
            <span>
              {isRequestMode
                ? isArchived
                  ? 'ارسال درخواست بازگردانی به مدیر کل'
                  : 'ارسال درخواست بایگانی به مدیر کل'
                : isArchived
                  ? 'تأیید و بازگردانی به سیستم'
                  : 'تأیید و بایگانی قرارداد'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
