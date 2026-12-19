import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Lock,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { Project } from '../../types';
import { SystemAdminService } from '../../services/systemAdminService';
import { DocumentCascadeService } from '../../services/documentCascadeService';
import {
  getContractOperationalState,
  getSelectedContractFromStorage,
  loadStoredContracts,
  selectContractGlobally,
} from '../../services/contractAccessGuard';

interface ContractOperationalGuardProps {
  moduleLabel?: string;
  onNavigateToContracts: (subTab?: 'registry' | 'governance') => void;
  children: React.ReactNode;
}

const READ_ONLY_SAFE_KEYWORDS = [
  'چاپ',
  'پرینت',
  'pdf',
  'اکسل',
  'excel',
  'خروجی',
  'دانلود',
  'مشاهده',
  'نمایش',
  'جزئیات',
  'بستن',
  'انصراف',
  'بازگشت',
  'فیلتر',
  'جستجو',
  'قبلی',
  'بعدی',
  'تمام صفحه',
  'گزارش',
  'شناسنامه',
  'کپی',
  'تغییر پروژه',
];

const READ_ONLY_MUTATION_KEYWORDS = [
  'ثبت',
  'افزودن',
  'جدید',
  'ایجاد',
  'ذخیره',
  'ویرایش',
  'اصلاح',
  'حذف',
  'تایید',
  'تأیید',
  'ارسال',
  'رد ',
  'ردکردن',
  'به‌روزرسانی',
  'بروزرسانی',
  'آپلود',
  'بارگذاری',
  'وارد کردن',
  'اعمال',
  'لغو',
  'بازگشایی',
  'صدور',
  'امضا',
  'تغییر وضعیت',
  'پاک',
  'تخصیص',
  'ایجاد سند',
  'درج',
  'بایگانی',
  'قفل',
  'انتقال',
];

const isMutatingControl = (target: HTMLElement | null): boolean => {
  if (!target) return false;
  const actionEl = target.closest('button, [role="button"], input[type="submit"], input[type="file"]') as HTMLElement | null;
  if (!actionEl) return false;

  // Never block our own banner navigation controls
  if (actionEl.closest('[data-archive-banner-control="true"]')) return false;

  // Always allow ARIA tabs & disclosure/accordion triggers
  if (actionEl.getAttribute('role') === 'tab' || actionEl.hasAttribute('aria-expanded')) {
    return false;
  }

  if (actionEl instanceof HTMLInputElement && (actionEl.type === 'submit' || actionEl.type === 'file')) {
    return true;
  }

  if (actionEl instanceof HTMLButtonElement && actionEl.type === 'submit') {
    return true;
  }

  const combinedText = [
    actionEl.innerText || actionEl.textContent || '',
    actionEl.getAttribute('title') || '',
    actionEl.getAttribute('aria-label') || '',
  ]
    .join(' ')
    .trim()
    .toLowerCase();

  if (!combinedText) return false;

  // Explicitly allow print/view/filter/close controls even if they contain overlapping words
  if (READ_ONLY_SAFE_KEYWORDS.some((kw) => combinedText.includes(kw))) {
    // Unless it's explicitly "ثبت گزارش" or "حذف گزارش" or "ایجاد گزارش"
    if (
      combinedText.includes('ثبت ') ||
      combinedText.includes('حذف') ||
      combinedText.includes('ایجاد ') ||
      combinedText.includes('جدید') ||
      combinedText.includes('ویرایش') ||
      combinedText.includes('ذخیره')
    ) {
      return true;
    }
    return false;
  }

  return READ_ONLY_MUTATION_KEYWORDS.some((kw) => combinedText.includes(kw));
};

export const ContractOperationalGuard: React.FC<ContractOperationalGuardProps> = ({
  moduleLabel,
  onNavigateToContracts,
  children,
}) => {
  const [tick, setTick] = useState(0);
  const [readOnlyToast, setReadOnlyToast] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => setTick((t) => t + 1);
    window.addEventListener('project-changed', refresh);
    window.addEventListener('projects-updated', refresh);
    window.addEventListener('contract-governance-updated', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('project-changed', refresh);
      window.removeEventListener('projects-updated', refresh);
      window.removeEventListener('contract-governance-updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const { selectedProject, activeApprovedContracts, isSystemAdmin } = useMemo(() => {
    void tick;
    const all = loadStoredContracts();
    const curUser = SystemAdminService.getCurrentUser();
    const isAdmin = DocumentCascadeService.isSystemAdminUser(curUser);
    const accessible = all.filter((p) => {
      if (!curUser || isAdmin) return true;
      return SystemAdminService.canUserAccessProject(String(p.id), curUser);
    });
    const selected = getSelectedContractFromStorage();
    const activeApproved = accessible.filter((p) => {
      const st = getContractOperationalState(p);
      return !st.isBlockedForOperations && !st.isArchived;
    });
    return {
      selectedProject: selected,
      activeApprovedContracts: activeApproved,
      isSystemAdmin: isAdmin,
    };
  }, [tick]);

  const opState = useMemo(() => getContractOperationalState(selectedProject), [selectedProject]);

  const triggerReadOnlyNotice = () => {
    setReadOnlyToast(
      `قرارداد «${selectedProject?.title || ''}» در وضعیت بایگانی (فقط‌خواندنی) است؛ ثبت، ویرایش یا حذف اسناد جدید مسدود می‌باشد.`
    );
    window.setTimeout(() => {
      setReadOnlyToast((prev) => (prev ? null : prev));
    }, 3800);
  };

  // CASE 1: PENDING_APPROVAL or REJECTED -> Full operational lock screen (module does NOT mount)
  if (selectedProject && opState.isBlockedForOperations) {
    const isRejected = opState.isRejected;
    return (
      <div className="w-full min-h-[72vh] flex items-center justify-center p-4 sm:p-8" dir="rtl">
        <div className="max-w-2xl w-full bg-card border border-border rounded-2xl shadow-lg overflow-hidden">
          <div
            className={`px-6 py-5 border-b flex items-center gap-3.5 ${
              isRejected
                ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-900/50'
                : 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-900/50'
            }`}
          >
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                isRejected
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}
            >
              {isRejected ? <XCircle size={24} /> : <Lock size={24} />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-[11px] font-black px-2.5 py-0.5 rounded-md ${
                    isRejected
                      ? 'bg-rose-600 text-white'
                      : 'bg-amber-600 text-white'
                  }`}
                >
                  {opState.badgeLabel}
                </span>
                {moduleLabel && (
                  <span className="text-[11px] font-bold text-muted-foreground">
                    ماژول: {moduleLabel}
                  </span>
                )}
              </div>
              <h2 className="text-base font-black text-foreground mt-1.5">
                {opState.headline}
              </h2>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div className="p-4 rounded-xl bg-muted/50 border border-border flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="text-[11px] font-bold text-muted-foreground">قرارداد انتخاب‌شده</div>
                <div className="text-sm font-black text-foreground mt-0.5">
                  {selectedProject.title}
                </div>
              </div>
              {selectedProject.contractNumber && (
                <div className="text-left">
                  <div className="text-[11px] font-bold text-muted-foreground">شماره پیمان</div>
                  <div className="font-mono font-bold text-foreground mt-0.5">
                    {selectedProject.contractNumber}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
              {isRejected ? (
                <ShieldAlert size={18} className="text-rose-500 shrink-0 mt-0.5" />
              ) : (
                <Clock size={18} className="text-amber-500 shrink-0 mt-0.5" />
              )}
              <p className="font-medium text-foreground/90">{opState.description}</p>
            </div>

            {activeApprovedContracts.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="text-xs font-black text-foreground">
                  تغییر سریع به یکی از قراردادهای تأییدشده و فعال:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-0.5">
                  {activeApprovedContracts.slice(0, 8).map((proj: Project) => (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => selectContractGlobally(proj.id)}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl border border-border bg-background hover:border-emerald-500/60 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 transition-colors text-right cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-foreground truncate">{proj.title}</div>
                        <div className="text-[10.5px] font-mono text-muted-foreground truncate">
                          {proj.contractNumber || `PRJ-${proj.id}`}
                        </div>
                      </div>
                      <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-border flex flex-wrap items-center justify-end gap-2.5">
              {isSystemAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigateToContracts('governance')}
                  className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <ShieldAlert size={15} />
                  <span>بررسی و تأیید در کارتابل حاکمیت</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigateToContracts('registry')}
                className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground hover:opacity-90 text-xs font-black flex items-center gap-2 transition-opacity cursor-pointer"
              >
                <span>بازگشت به مدیریت قراردادها</span>
                <ArrowLeft size={15} />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // CASE 2: ARCHIVED -> Mount module in Read-Only Archive Mode with sticky banner & mutation interceptor
  if (selectedProject && opState.isArchived) {
    return (
      <div
        className="w-full min-h-full relative"
        onClickCapture={(e) => {
          if (isMutatingControl(e.target as HTMLElement | null)) {
            e.preventDefault();
            e.stopPropagation();
            triggerReadOnlyNotice();
          }
        }}
        onSubmitCapture={(e) => {
          e.preventDefault();
          e.stopPropagation();
          triggerReadOnlyNotice();
        }}
      >
        {/* Sticky Archive Read-Only Governance Banner */}
        <div
          dir="rtl"
          data-archive-banner-control="true"
          className="sticky top-0 z-20 mx-3 sm:mx-4 mt-3 mb-2 px-4 py-3 rounded-xl bg-amber-50/95 dark:bg-amber-950/85 border border-amber-300 dark:border-amber-700/80 shadow-sm backdrop-blur flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Archive size={17} />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black text-amber-950 dark:text-amber-100 flex flex-wrap items-center gap-2">
                <span>حالت آرشیو و فقط‌خواندنی (Read-Only)</span>
                <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                  — قرارداد «{selectedProject.title}»
                </span>
              </div>
              <p className="text-[11px] font-medium text-amber-900/90 dark:text-amber-200/90 mt-0.5">
                مشاهده سوابق، گزارش‌ها و چاپ اسناد آزاد است، اما ثبت، ویرایش، حذف یا تأیید اسناد جدید تا زمان بازگردانی از بایگانی مسدود می‌باشد.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeApprovedContracts.length > 0 && (
              <button
                type="button"
                onClick={() => selectContractGlobally(activeApprovedContracts[0].id)}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 text-[11px] font-bold cursor-pointer transition-colors"
              >
                انتقال به قرارداد فعال
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateToContracts('registry')}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black cursor-pointer transition-colors"
            >
              مدیریت قراردادها
            </button>
          </div>
        </div>

        {readOnlyToast && (
          <div
            dir="rtl"
            className="fixed bottom-5 left-5 z-[100005] max-w-md px-4 py-3 rounded-xl bg-stone-900 text-white border border-amber-500/60 shadow-2xl flex items-center gap-2.5 text-xs font-bold animate-fadeIn"
          >
            <Lock size={16} className="text-amber-400 shrink-0" />
            <span>{readOnlyToast}</span>
          </div>
        )}

        {children}
      </div>
    );
  }

  return <>{children}</>;
};
