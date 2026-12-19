import React, { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  KeyRound,
  Lock,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { Project } from '../../types';

export interface DependencyBreakdownItem {
  id: string;
  label: string;
  count: number;
}

export interface ContractDependencyInfo {
  totalRecords: number;
  hasExecutionRecords: boolean;
  breakdown: DependencyBreakdownItem[];
}

/**
 * Normalizes contract number / title confirmation tokens so Persian/Arabic digits,
 * directional/zero-width marks, Arabic/Persian letters, dash variants, and extra spaces
 * never block legitimate confirmation matching.
 */
export const normalizeContractVerificationToken = (raw: string): string => {
  return String(raw || '')
    .replace(/[۰-۹]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1776 + 48))
    .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1632 + 48))
    .replace(/[يیى]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/[\u200c\u200d\u200e\u200f\u202a-\u202e\ufeff]/g, '')
    .replace(/[‐‑‒–—―−ـ]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
};

interface ContractSafeDeleteModalProps {
  project: Project;
  depSummary: ContractDependencyInfo;
  isSystemAdmin: boolean;
  confirmInput: string;
  onConfirmInputChange: (val: string) => void;
  onClose: () => void;
  onArchiveInstead: () => void;
  onEditInstead: () => void;
  onConfirmDelete: () => void;
}

export const ContractSafeDeleteModal: React.FC<ContractSafeDeleteModalProps> = ({
  project,
  depSummary,
  isSystemAdmin,
  confirmInput,
  onConfirmInputChange,
  onClose,
  onArchiveInstead,
  onEditInstead,
  onConfirmDelete,
}) => {
  const [copied, setCopied] = useState(false);

  const expectedToken = String(project.contractNumber || project.title || '').trim();
  const normalizedExpected = normalizeContractVerificationToken(expectedToken);
  const normalizedInput = normalizeContractVerificationToken(confirmInput);

  // Permanent deletion strictly requires SYSTEM_ADMIN role + System Admin login password verification
  const isLockedForRole = !isSystemAdmin;
  const isTokenMatched = !normalizedExpected || normalizedInput === normalizedExpected;
  const canConfirmDelete = !isLockedForRole && isTokenMatched;
  const isAlreadyArchived = project.status === 'ARCHIVED';
  const hasTypedSomething = confirmInput.trim().length > 0;

  const handleCopyToken = async () => {
    if (!expectedToken) return;
    try {
      await navigator.clipboard.writeText(expectedToken);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onConfirmInputChange(expectedToken);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-stone-950/65 backdrop-blur-sm animate-fadeIn"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-slate-800 max-w-lg w-full overflow-hidden text-right"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isLockedForRole
                  ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                  : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
              }`}
            >
              {isLockedForRole ? <Lock size={20} /> : <ShieldAlert size={20} />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-stone-900 dark:text-white truncate">
                {isLockedForRole ? 'حذف قطعی در انحصار مدیر کل سیستم است' : 'تأیید حذف قطعی قرارداد'}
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
          {depSummary.hasExecutionRecords ? (
            <div
              className={`p-4 rounded-xl border space-y-3 ${
                isLockedForRole
                  ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200/80 dark:border-amber-800/60'
                  : 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200/80 dark:border-rose-800/60'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  size={17}
                  className={`shrink-0 mt-0.5 ${
                    isLockedForRole
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                />
                <p
                  className={`text-xs font-bold leading-relaxed ${
                    isLockedForRole
                      ? 'text-amber-900 dark:text-amber-200'
                      : 'text-rose-900 dark:text-rose-200'
                  }`}
                >
                  {isLockedForRole ? (
                    <>
                      این قرارداد دارای{' '}
                      <strong className="font-mono tabular-nums">
                        {depSummary.totalRecords.toLocaleString('fa-IR')}
                      </strong>{' '}
                      سند اجرایی و مالی است و حذف قطعی قراردادها منحصراً با مجوز و رمز ورود <strong>مدیر کل سیستم</strong> امکان‌پذیر است. می‌توانید درخواست <strong>بایگانی</strong> یا <strong>ویرایش</strong> ثبت کنید.
                    </>
                  ) : (
                    <>
                      هشدار مدیر کل سیستم: این قرارداد دارای{' '}
                      <strong className="font-mono tabular-nums">
                        {depSummary.totalRecords.toLocaleString('fa-IR')}
                      </strong>{' '}
                      سند اجرایی در ماژول‌های زیر است. با حذف قطعی، تمام این اسناد به‌صورت آبشاری و غیرقابل بازگشت پاک می‌شوند.
                    </>
                  )}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-stone-200/60 dark:border-slate-700/60">
                {depSummary.breakdown.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between text-[11px] font-bold text-stone-700 dark:text-slate-300 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/60"
                  >
                    <span className="truncate">{item.label}</span>
                    <span className="font-mono font-black tabular-nums text-stone-900 dark:text-white shrink-0 mr-2">
                      {item.count.toLocaleString('fa-IR')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200/80 dark:border-slate-700 text-xs font-bold text-stone-600 dark:text-slate-300 leading-relaxed">
              {isLockedForRole ? (
                <>
                  حذف قطعی قراردادها منحصراً با مجوز و رمز ورود <strong>مدیر کل سیستم</strong> انجام می‌شود. برای اصلاح اطلاعات می‌توانید وارد{' '}
                  <button
                    type="button"
                    onClick={onEditInstead}
                    className="text-amber-700 dark:text-amber-400 underline underline-offset-2 font-black cursor-pointer"
                  >
                    ویرایش / درخواست ویرایش پیمان
                  </button>{' '}
                  شوید یا درخواست بایگانی ثبت کنید.
                </>
              ) : (
                <>
                  هیچ صورت‌وضعیت، گزارش روزانه یا سند اجرایی ثبت‌شده‌ای برای این قرارداد یافت نشد. جهت تکمیل حذف قطعی، پس از تطابق شماره پیمان، رمز ورود مدیر کل سیستم نیز دریافت خواهد شد.
                </>
              )}
            </div>
          )}

          {/* Safe Archive recommendation */}
          {!isAlreadyArchived && (
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/80 dark:border-slate-700/80">
              <div className="text-[11px] font-bold text-stone-600 dark:text-slate-300 leading-relaxed">
                <span className="font-black text-stone-900 dark:text-white block">
                  گزینه امن: {isSystemAdmin ? 'بایگانی کردن پیمان' : 'ارسال درخواست بایگانی به مدیر کل'}
                </span>
                قرارداد از فهرست فعال خارج می‌شود اما تمام سوابق مالی و فنی محفوظ می‌ماند.
              </div>
              <button
                type="button"
                onClick={onArchiveInstead}
                className="px-3.5 py-2 rounded-xl bg-stone-900 dark:bg-amber-500 hover:bg-stone-800 dark:hover:bg-amber-600 text-white dark:text-stone-950 text-[11px] font-black flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <Archive size={14} />
                <span>{isSystemAdmin ? 'بایگانی پیمان' : 'درخواست بایگانی'}</span>
              </button>
            </div>
          )}

          {/* Typed Confirmation Guard (SYSTEM_ADMIN only) */}
          {!isLockedForRole && expectedToken && (
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300">
                  برای ادامه،{' '}
                  {project.contractNumber ? 'شماره قرارداد' : 'عنوان قرارداد'}{' '}
                  <code
                    dir="ltr"
                    className="inline-block font-mono font-black text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 px-1.5 py-0.5 rounded select-all"
                  >
                    {expectedToken}
                  </code>{' '}
                  را وارد کنید:
                </label>
                <button
                  type="button"
                  onClick={handleCopyToken}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-black text-stone-600 dark:text-slate-300 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  title="کپی شماره قرارداد"
                >
                  {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                  <span>{copied ? 'کپی شد' : 'کپی'}</span>
                </button>
              </div>
              <input
                type="text"
                dir="ltr"
                value={confirmInput}
                onChange={(e) => onConfirmInputChange(e.target.value)}
                placeholder={expectedToken}
                autoFocus
                className={`w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border text-xs font-mono font-bold text-stone-900 dark:text-white outline-none transition-colors text-left ${
                  hasTypedSomething
                    ? isTokenMatched
                      ? 'border-emerald-500 focus:border-emerald-500'
                      : 'border-rose-400 focus:border-rose-500'
                    : 'border-stone-300 dark:border-slate-700 focus:border-rose-500'
                }`}
              />
              <div className="flex items-center justify-between text-[10px] font-bold">
                <span className="text-stone-400 dark:text-slate-500">
                  اعداد فارسی و انگلیسی هر دو به صورت خودکار پذیرفته می‌شوند.
                </span>
                {hasTypedSomething && (
                  <span
                    className={`flex items-center gap-1 font-black ${
                      isTokenMatched
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {isTokenMatched ? (
                      <>
                        <CheckCircle2 size={12} />
                        <span>تطابق برقرار شد</span>
                      </>
                    ) : (
                      <span>مطابق نیست</span>
                    )}
                  </span>
                )}
              </div>
            </div>
          )}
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

          <div className="flex items-center gap-2">
            {isLockedForRole ? (
              <button
                type="button"
                onClick={onEditInstead}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Edit3 size={14} />
                <span>ویرایش / درخواست تغییر</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!canConfirmDelete}
                onClick={onConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <KeyRound size={14} />
                <Trash2 size={14} />
                <span>
                  {depSummary.hasExecutionRecords
                    ? 'تأیید با رمز مدیر کل و حذف آبشاری'
                    : 'تأیید با رمز مدیر کل و حذف قطعی'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
