import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CopyPlus,
  Database,
  FileUp,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ContractBackupService,
  ContractBackupValidationResult,
  ContractConflictMode,
} from '../../services/contractBackupService';

interface ContractBackupImportModalProps {
  onClose: () => void;
  onImported: (summary: { importedCount: number; totalModuleRecords: number }) => void;
}

export const ContractBackupImportModal: React.FC<ContractBackupImportModalProps> = ({
  onClose,
  onImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string>('');
  const [isValidating, setIsValidating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [validation, setValidation] = useState<ContractBackupValidationResult | null>(null);
  const [conflictMode, setConflictMode] = useState<ContractConflictMode>('CLONE_NEW');
  const [importError, setImportError] = useState<string | null>(null);

  const handleFileSelected = async (file?: File | null) => {
    if (!file) return;
    setFileName(file.name);
    setImportError(null);
    setValidation(null);
    setIsValidating(true);
    try {
      const text = await file.text();
      const res = await ContractBackupService.parseAndValidateContractBackup(text);
      setValidation(res);
    } catch (err: any) {
      setValidation({
        ok: false,
        error: err?.message || 'خطا در خواندن فایل پشتیبان.',
      });
    } finally {
      setIsValidating(false);
    }
  };

  const handleExecuteImport = async () => {
    if (!validation?.ok || !validation.pkg) return;
    setIsImporting(true);
    setImportError(null);
    try {
      const result = await ContractBackupService.importContractBackup(validation.pkg, conflictMode);
      onImported({
        importedCount: result.importedCount,
        totalModuleRecords: result.totalModuleRecords,
      });
    } catch (err: any) {
      setImportError(err?.message || 'خطا در بازیابی فایل پشتیبان.');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-stone-950/65 backdrop-blur-sm animate-fadeIn"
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
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Database size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-stone-900 dark:text-white truncate">
                وارد کردن و بازیابی پشتیبان قرارداد
              </h3>
              <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
                اختصاصی مدیر کل سیستم · همراه با بررسی یکپارچگی امضای SHA-256 و اسناد کل ماژول‌ها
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
          {/* File Drop / Picker */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              void handleFileSelected(f);
              e.target.value = '';
            }}
          />

          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-stone-300 dark:border-slate-700 hover:border-amber-500 dark:hover:border-amber-500 rounded-xl p-6 text-center cursor-pointer transition-colors bg-stone-50/70 dark:bg-slate-800/40"
          >
            {isValidating ? (
              <div className="flex flex-col items-center gap-2 text-amber-600 dark:text-amber-400">
                <Loader2 size={26} className="animate-spin" />
                <span className="text-xs font-black">در حال بررسی ساختار و امضای امنیتی فایل...</span>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                <FileUp size={26} className="text-amber-600 dark:text-amber-400" />
                <div className="text-xs font-black text-stone-800 dark:text-slate-100">
                  {fileName ? `فایل انتخاب‌شده: ${fileName}` : 'برای انتخاب فایل پشتیبان قرارداد (.json) کلیک کنید'}
                </div>
                <p className="text-[11px] font-bold text-stone-400 dark:text-slate-500">
                  پشتیبانی از فایل پشتیبان تکی (یک قرارداد) و فایل پشتیبان گروهی (همه قراردادها)
                </p>
              </div>
            )}
          </div>

          {/* Validation Error */}
          {validation && !validation.ok && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 flex items-start gap-2.5 text-xs font-bold text-rose-800 dark:text-rose-200">
              <AlertTriangle size={17} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>{validation.error}</span>
            </div>
          )}

          {/* Validated Preview */}
          {validation?.ok && validation.pkg && validation.items && (
            <div className="space-y-4">
              {/* Integrity Banner */}
              <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-black text-emerald-800 dark:text-emerald-300">
                  <ShieldCheck size={17} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>امضای یکپارچگی فایل (SHA-256) معتبر است</span>
                </div>
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  تاریخ پشتیبان: {validation.pkg.exportedShamsiDate} · توسط {validation.pkg.exportedBy}
                </div>
              </div>

              {/* Contract List Inside Backup */}
              <div className="space-y-2.5">
                <div className="text-[11px] font-black text-stone-500 dark:text-slate-400">
                  محتویات بسته پشتیبان ({validation.items.length.toLocaleString('fa-IR')} قرارداد):
                </div>
                {validation.items.map((item) => (
                  <div
                    key={item.projectId}
                    className="p-4 rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-800/40 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-black text-stone-900 dark:text-white">{item.title}</div>
                        <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400 flex items-center gap-2 mt-0.5 tabular-nums">
                          <span className="font-mono text-amber-700 dark:text-amber-400">{item.contractNumber}</span>
                          <span>·</span>
                          <span>{item.totalModuleRecords.toLocaleString('fa-IR')} سند وابسته در ماژول‌ها</span>
                          {item.hasPlanningV2 && (
                            <>
                              <span>·</span>
                              <span className="text-emerald-700 dark:text-emerald-400">شامل برنامه زمان‌بندی V2</span>
                            </>
                          )}
                        </div>
                      </div>
                      {item.conflictType !== 'NONE' && (
                        <span className="text-[11px] font-black text-amber-700 dark:text-amber-400 flex items-center gap-1">
                          <AlertTriangle size={13} />
                          <span>
                            {item.conflictType === 'SAME_ID'
                              ? 'در سیستم موجود است'
                              : 'شماره قرارداد مشابه موجود است'}
                          </span>
                        </span>
                      )}
                    </div>

                    {item.breakdown.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-stone-200/70 dark:border-slate-700/70">
                        {item.breakdown.map((b) => (
                          <div
                            key={b.id}
                            className="flex items-center justify-between text-[11px] font-bold text-stone-600 dark:text-slate-300 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900/70"
                          >
                            <span className="truncate">{b.label}</span>
                            <span className="font-mono font-black text-stone-900 dark:text-white tabular-nums mr-2 shrink-0">
                              {b.count.toLocaleString('fa-IR')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Conflict Resolution Strategy */}
              {validation.hasAnyConflict && (
                <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/60 space-y-3">
                  <div className="text-xs font-black text-amber-900 dark:text-amber-200">
                    نحوه برخورد با قراردادهای تکراری در سیستم را انتخاب کنید:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setConflictMode('CLONE_NEW')}
                      className={`p-3 rounded-xl border text-right transition-colors cursor-pointer space-y-1 ${
                        conflictMode === 'CLONE_NEW'
                          ? 'bg-white dark:bg-slate-900 border-amber-500 ring-1 ring-amber-500'
                          : 'bg-white/60 dark:bg-slate-900/40 border-stone-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900'
                      }`}
                    >
                      <div className="text-xs font-black text-stone-900 dark:text-white flex items-center gap-1.5">
                        <CopyPlus size={14} className="text-emerald-600 dark:text-emerald-400" />
                        <span>وارد کردن به‌عنوان نسخه مستقل (پیشنهادی)</span>
                      </div>
                      <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 leading-relaxed">
                        شناسه جدید ساخته می‌شود و تمام اسناد به آن متصل می‌شوند؛ قرارداد فعلی دست‌نخورده می‌ماند.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConflictMode('OVERWRITE')}
                      className={`p-3 rounded-xl border text-right transition-colors cursor-pointer space-y-1 ${
                        conflictMode === 'OVERWRITE'
                          ? 'bg-white dark:bg-slate-900 border-rose-500 ring-1 ring-rose-500'
                          : 'bg-white/60 dark:bg-slate-900/40 border-stone-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900'
                      }`}
                    >
                      <div className="text-xs font-black text-stone-900 dark:text-white flex items-center gap-1.5">
                        <RefreshCw size={14} className="text-rose-600 dark:text-rose-400" />
                        <span>جایگزینی و بازنویسی قرارداد موجود</span>
                      </div>
                      <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 leading-relaxed">
                        اطلاعات و اسناد فعلی فقط همین قرارداد با نسخه داخل فایل جایگزین می‌شود.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {importError && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300">
                  {importError}
                </div>
              )}
            </div>
          )}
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
            disabled={!validation?.ok || isImporting}
            onClick={handleExecuteImport}
            className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-stone-950 text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {isImporting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
            <span>تأیید و بازیابی در سامانه</span>
          </button>
        </div>
      </div>
    </div>
  );
};
