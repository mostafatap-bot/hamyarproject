import React, { useMemo, useState } from 'react';
import { ArrowLeft, FileDiff, Send, ShieldCheck, X } from 'lucide-react';
import { ContractFieldDiff, Project } from '../../types';

interface ContractEditRequestModalProps {
  project: Project;
  diffs: ContractFieldDiff[];
  onClose: () => void;
  onSubmitRequest: (reason: string) => void;
}

export const ContractEditRequestModal: React.FC<ContractEditRequestModalProps> = ({
  project,
  diffs,
  onClose,
  onSubmitRequest,
}) => {
  const [reason, setReason] = useState('');

  const groupedDiffs = useMemo(() => {
    const map = new Map<string, ContractFieldDiff[]>();
    diffs.forEach((d) => {
      const list = map.get(d.sectionLabel) || [];
      list.push(d);
      map.set(d.sectionLabel, list);
    });
    return Array.from(map.entries());
  }, [diffs]);

  const canSubmit = reason.trim().length >= 3 && diffs.length > 0;

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center p-4 bg-stone-950/70 backdrop-blur-sm animate-fadeIn"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-slate-800 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden text-right"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <FileDiff size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-stone-900 dark:text-white truncate">
                ارسال درخواست ویرایش قرارداد جهت تأیید مدیر کل
              </h3>
              <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 truncate mt-0.5">
                {project.title} · شماره {project.contractNumber || `PRJ-${project.id}`} ·{' '}
                {diffs.length.toLocaleString('fa-IR')} مورد تغییر شناسایی‌شده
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
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          <div className="p-3.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800/60 text-xs font-bold text-sky-900 dark:text-sky-200 leading-relaxed flex items-start gap-2.5">
            <ShieldCheck size={17} className="text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <span>
              این قرارداد قبلاً تأیید و ابلاغ شده است. نسخه فعلی پیمان بدون تغییر محفوظ می‌ماند و فهرست دقیق تغییرات زیر جهت بررسی و صدور مجوز برای <strong>مدیر کل سیستم</strong> ارسال می‌شود.
            </span>
          </div>

          {/* Diff preview */}
          <div className="space-y-3">
            {groupedDiffs.map(([sectionLabel, items]) => (
              <div
                key={sectionLabel}
                className="rounded-xl border border-stone-200/90 dark:border-slate-800 overflow-hidden"
              >
                <div className="px-3.5 py-2 bg-stone-50 dark:bg-slate-800/70 border-b border-stone-200/80 dark:border-slate-800 text-[11px] font-black text-stone-700 dark:text-slate-200 flex items-center justify-between">
                  <span>{sectionLabel}</span>
                  <span className="text-[10px] font-bold text-stone-400 tabular-nums">
                    {items.length.toLocaleString('fa-IR')} تغییر
                  </span>
                </div>
                <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                  {items.map((d) => (
                    <div key={d.id} className="px-3.5 py-2.5 text-xs space-y-1">
                      <div className="font-black text-stone-800 dark:text-slate-100">{d.fieldLabel}</div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                        <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 line-through">
                          {d.oldValue}
                        </span>
                        <ArrowLeft size={13} className="text-stone-400 shrink-0" />
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-black">
                          {d.newValue}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Mandatory Reason */}
          <div className="space-y-1.5 pt-1">
            <label className="block text-[11px] font-black text-stone-700 dark:text-slate-300">
              علت درخواست ویرایش پیمان (الزامی برای مدیر کل):
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="توضیح دقیق دلیل اصلاح (مثلاً: اصلاح مبلغ برآورد مطابق ابلاغیه جدید، تکمیل شماره ضمانت‌نامه بانکی، اصلاح تاریخ تحویل کارگاه...)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-stone-300 dark:border-slate-700 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-sky-500 resize-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-stone-50/80 dark:bg-slate-800/40 border-t border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-stone-600 dark:text-slate-300 hover:bg-stone-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            انصراف
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => onSubmitRequest(reason.trim())}
            className="px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Send size={14} />
            <span>ثبت و ارسال درخواست به مدیر کل</span>
          </button>
        </div>
      </div>
    </div>
  );
};
