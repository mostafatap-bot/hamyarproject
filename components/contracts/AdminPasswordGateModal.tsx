import React, { useState } from 'react';
import { AlertTriangle, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, X } from 'lucide-react';
import { DatabaseBackupService } from '../../services/databaseBackupService';
import { SystemAdminService } from '../../services/systemAdminService';

export interface AdminPasswordGateModalProps {
  title: string;
  description: string;
  actionLabel?: string;
  actionContext: string;
  tone?: 'danger' | 'warning' | 'primary';
  onClose: () => void;
  onVerified: () => void | Promise<void>;
}

export const AdminPasswordGateModal: React.FC<AdminPasswordGateModalProps> = ({
  title,
  description,
  actionLabel = 'تأیید رمز و ادامه',
  actionContext,
  tone = 'warning',
  onClose,
  onVerified,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setErrorMsg('لطفاً رمز ورود مدیر کل سیستم را وارد کنید.');
      return;
    }

    setIsVerifying(true);
    setErrorMsg(null);
    try {
      const res = await DatabaseBackupService.verifyAdminPasswordOnServer(password, actionContext);
      if (!res.success) {
        SystemAdminService.addAuditLog({
          action: 'ADMIN_PASSWORD_CHECK_FAILED',
          details: `تلاش ناموفق تأیید رمز مدیر کل برای عملیات: ${actionContext}`,
          source: 'مدیریت قراردادها (امنیت)',
        });
        setErrorMsg(res.error || 'رمز ورود مدیر کل سیستم نادرست است.');
        setIsVerifying(false);
        return;
      }

      SystemAdminService.addAuditLog({
        action: 'ADMIN_PASSWORD_VERIFIED',
        details: `تأیید موفق رمز مدیر کل سیستم برای عملیات: ${actionContext}`,
        source: 'مدیریت قراردادها (امنیت)',
      });
      await onVerified();
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در بررسی رمز ورود مدیر کل سیستم.');
    } finally {
      setIsVerifying(false);
    }
  };

  const iconToneClass =
    tone === 'danger'
      ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
      : tone === 'primary'
        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
        : 'bg-amber-500/10 text-amber-600 dark:text-amber-400';

  const submitBtnClass =
    tone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 text-white'
      : 'bg-amber-500 hover:bg-amber-600 text-stone-950';

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-stone-950/70 backdrop-blur-sm animate-fadeIn"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-slate-800 max-w-md w-full overflow-hidden text-right"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconToneClass}`}>
              <KeyRound size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-stone-900 dark:text-white truncate">{title}</h3>
              <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
                احراز هویت مجدد مدیر کل سیستم (سمت سرور)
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

        <form onSubmit={handleSubmit}>
          <div className="p-6 space-y-4">
            <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200/80 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 leading-relaxed flex items-start gap-2.5">
              <ShieldCheck size={17} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>{description}</span>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-black text-stone-700 dark:text-slate-300">
                رمز ورود مدیر کل سیستم:
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  autoFocus
                  autoComplete="current-password"
                  placeholder="رمز ورود حساب مدیر کل را وارد کنید..."
                  className="w-full pr-3.5 pl-10 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-stone-300 dark:border-slate-700 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
                  aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300">
                <AlertTriangle size={15} className="shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          <div className="px-6 py-4 bg-stone-50/80 dark:bg-slate-800/40 border-t border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isVerifying}
              className="px-4 py-2 rounded-xl text-xs font-bold text-stone-600 dark:text-slate-300 hover:bg-stone-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={isVerifying || !password.trim()}
              className={`px-5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${submitBtnClass}`}
            >
              {isVerifying ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
              <span>{isVerifying ? 'در حال بررسی...' : actionLabel}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
