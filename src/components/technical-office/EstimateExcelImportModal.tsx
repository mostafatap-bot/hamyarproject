import React, { useRef, useState } from 'react';
import {
  Upload,
  X,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import { EstimateItem, ItemType, Project } from '../../../types';
import {
  EstimateImportValidationResult,
  ParsedEstimateImportRow,
  downloadEstimateExcelTemplate,
  parseEstimatesFromExcelBuffer,
} from '../../../services/contractEstimateService';

interface EstimateExcelImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  project?: Project | null;
  projectId: string;
  existingEstimates: EstimateItem[];
  getMultiplierTotal: (code: string, itemType?: ItemType, independentCoef?: number) => number;
  onConfirmImport: (items: ParsedEstimateImportRow[], fileName: string) => void;
}

const EstimateExcelImportModal: React.FC<EstimateExcelImportModalProps> = ({
  isOpen,
  onClose,
  project,
  projectId,
  existingEstimates,
  getMultiplierTotal,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedPlId, setSelectedPlId] = useState<string>('all');
  const [fileName, setFileName] = useState<string>('');
  const [parseResult, setParseResult] = useState<EstimateImportValidationResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [activePreviewTab, setActivePreviewTab] = useState<'valid' | 'duplicate' | 'invalid'>(
    'valid',
  );

  if (!isOpen) return null;

  const currency = project?.currency || 'ریال';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError(null);
    setFileName(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const result = parseEstimatesFromExcelBuffer({
        buffer,
        project,
        projectId,
        existingEstimates,
        defaultPriceListId: selectedPlId,
        getMultiplierTotal,
      });
      setParseResult(result);
      if (result.totals.validCount > 0) {
        setActivePreviewTab('valid');
      } else if (result.totals.duplicateCount > 0) {
        setActivePreviewTab('duplicate');
      } else {
        setActivePreviewTab('invalid');
      }
    } catch (err: any) {
      setParseResult(null);
      setParseError(
        'خطا در خواندن فایل اکسل: لطفاً از فرمت معتبر .xlsx، .xls یا .csv استفاده نمایید.',
      );
      console.error('Estimate Excel import error:', err);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleReset = () => {
    setFileName('');
    setParseResult(null);
    setParseError(null);
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-5 bg-stone-950/65 backdrop-blur-xs"
      dir="rtl"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-3xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between gap-4 bg-[#faf8f4] dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
              <FileSpreadsheet size={20} />
            </div>
            <div>
              <h3 className="text-sm font-black text-stone-900 dark:text-white">
                ورود دسته‌ای اقلام برآورد پیمان از فایل اکسل (.xlsx / .csv)
              </h3>
              <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
                تشخیص خودکار ستون‌های فارسی، کنترل کد تکراری، حذف سرفصل‌های والد و تکمیل خودکار از فهرست‌بهای پروژه
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-stone-500 hover:text-stone-900 hover:bg-stone-200/70 transition-colors"
            title="بستن"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Controls & Upload Row */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end bg-stone-50/80 dark:bg-slate-800/40 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800">
            <div className="md:col-span-5 space-y-1.5">
              <label className="text-[11px] font-black text-stone-600 dark:text-slate-300 block">
                دفترچه فهرست‌بهای مرجع (جهت تطبیق خودکار قیمت و رشته):
              </label>
              <select
                value={selectedPlId}
                onChange={(e) => setSelectedPlId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold outline-none"
              >
                <option value="all">تشخیص خودکار از کل دفترچه‌های پروژه</option>
                {project?.priceLists?.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.title} {pl.year ? `(${pl.year})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-7 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => downloadEstimateExcelTemplate(project)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-stone-300 dark:border-slate-700 text-stone-700 dark:text-slate-200 text-xs font-bold hover:bg-stone-100 transition-colors"
              >
                <Download size={15} />
                <span>دانلود فایل نمونه اکسل</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-stone-900 dark:bg-white text-[#ffc745] dark:text-stone-900 text-xs font-black hover:bg-stone-800 transition-colors shadow-xs"
              >
                <Upload size={15} />
                <span>{fileName ? 'انتخاب فایل دیگر' : 'انتخاب فایل اکسل برآورد'}</span>
              </button>
            </div>
          </div>

          {parseError && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2.5">
              <XCircle size={18} className="shrink-0 text-rose-600" />
              <span>{parseError}</span>
            </div>
          )}

          {!parseResult && !parseError && (
            <div className="p-10 rounded-2xl border-2 border-dashed border-stone-200 dark:border-slate-700 text-center space-y-2.5">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-stone-100 dark:bg-slate-800 text-stone-400 flex items-center justify-center">
                <Upload size={26} />
              </div>
              <p className="text-sm font-black text-stone-700 dark:text-slate-200">
                فایل اکسل برآورد پیمان را انتخاب کنید
              </p>
              <p className="text-[11px] font-bold text-stone-400 max-w-lg mx-auto leading-relaxed">
                ستون‌های پشتیبانی‌شده: کد ردیف، شرح ردیف، واحد، مقدار، بهای واحد، نوع قلم (پایه / ستاره‌دار / فاکتوری)، ضریب اختصاصی و شماره آنالیز بها.
                در صورت ثبت کد موجود در دفترچه فهرست‌بهای پروژه، شرح و بهای واحد به‌صورت خودکار تکمیل می‌شوند.
              </p>
            </div>
          )}

          {parseResult && (
            <div className="space-y-4">
              {/* Summary KPI Strip */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-emerald-50/80 border border-emerald-200">
                  <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700">
                    <span>ردیف‌های معتبر آماده درج</span>
                    <CheckCircle2 size={15} />
                  </div>
                  <p className="text-lg font-black text-emerald-900 tabular-nums mt-1">
                    {parseResult.totals.validCount.toLocaleString('fa-IR')} ردیف
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-amber-50/80 border border-amber-200">
                  <div className="flex items-center justify-between text-[11px] font-bold text-amber-700">
                    <span>تکراری (نادیده‌گرفته‌شده)</span>
                    <AlertTriangle size={15} />
                  </div>
                  <p className="text-lg font-black text-amber-900 tabular-nums mt-1">
                    {parseResult.totals.duplicateCount.toLocaleString('fa-IR')} ردیف
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-rose-50/80 border border-rose-200">
                  <div className="flex items-center justify-between text-[11px] font-bold text-rose-700">
                    <span>دارای خطا / سرفصل</span>
                    <XCircle size={15} />
                  </div>
                  <p className="text-lg font-black text-rose-900 tabular-nums mt-1">
                    {parseResult.totals.invalidCount.toLocaleString('fa-IR')} ردیف
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-stone-900 text-white">
                  <div className="text-[10px] font-bold text-stone-300">
                    جمع مبلغ معتبر با ضرایب ({currency})
                  </div>
                  <p className="text-sm font-black text-[#ffc745] tabular-nums mt-1.5">
                    {Math.round(parseResult.totals.coeffSum).toLocaleString('fa-IR')}
                  </p>
                </div>
              </div>

              {/* Preview Tabs */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-1.5 bg-stone-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setActivePreviewTab('valid')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all ${
                      activePreviewTab === 'valid'
                        ? 'bg-white text-emerald-700 shadow-2xs'
                        : 'text-stone-600'
                    }`}
                  >
                    معتبر ({parseResult.totals.validCount.toLocaleString('fa-IR')})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePreviewTab('duplicate')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all ${
                      activePreviewTab === 'duplicate'
                        ? 'bg-white text-amber-700 shadow-2xs'
                        : 'text-stone-600'
                    }`}
                  >
                    تکراری ({parseResult.totals.duplicateCount.toLocaleString('fa-IR')})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePreviewTab('invalid')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all ${
                      activePreviewTab === 'invalid'
                        ? 'bg-white text-rose-700 shadow-2xs'
                        : 'text-stone-600'
                    }`}
                  >
                    خطا / سرفصل ({parseResult.totals.invalidCount.toLocaleString('fa-IR')})
                  </button>
                </div>

                <span className="text-[11px] font-bold text-stone-500">
                  فایل انتخاب‌شده: <strong className="text-stone-800">{fileName}</strong>
                </span>
              </div>

              {/* Preview Table */}
              <div className="border border-stone-200 dark:border-slate-800 rounded-2xl overflow-hidden max-h-[300px] overflow-y-auto">
                {activePreviewTab === 'valid' ? (
                  <table className="w-full text-right text-xs border-collapse">
                    <thead className="bg-stone-50 sticky top-0 text-[10px] font-black text-stone-500 border-b border-stone-200">
                      <tr>
                        <th className="py-2.5 px-3">سطر اکسل</th>
                        <th className="py-2.5 px-3">کد ردیف</th>
                        <th className="py-2.5 px-3">نوع</th>
                        <th className="py-2.5 px-3">شرح ردیف</th>
                        <th className="py-2.5 px-3 text-center">واحد</th>
                        <th className="py-2.5 px-3 text-left">مقدار</th>
                        <th className="py-2.5 px-3 text-left">بهای واحد</th>
                        <th className="py-2.5 px-3 text-left">مبلغ با ضرایب</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {parseResult.validItems.slice(0, 100).map((r) => (
                        <tr key={`${r.rowIndex}-${r.code}`} className="hover:bg-stone-50/80">
                          <td className="py-2 px-3 font-mono text-stone-400">
                            {r.rowIndex.toLocaleString('fa-IR')}
                          </td>
                          <td className="py-2 px-3 font-mono font-black text-stone-900">{r.code}</td>
                          <td className="py-2 px-3">
                            <span
                              className={`text-[9px] font-black px-1.5 py-0.5 rounded border ${
                                r.itemType === 'STARRED'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : r.itemType === 'INVOICE'
                                    ? 'bg-purple-50 text-purple-800 border-purple-200'
                                    : 'bg-stone-100 text-stone-600 border-stone-200'
                              }`}
                            >
                              {r.itemType === 'STARRED'
                                ? 'ستاره‌دار'
                                : r.itemType === 'INVOICE'
                                  ? 'فاکتوری'
                                  : 'پایه'}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-bold text-stone-700 max-w-xs truncate">
                            {r.description}
                          </td>
                          <td className="py-2 px-3 text-center text-stone-500">{r.unit}</td>
                          <td className="py-2 px-3 text-left font-mono font-bold tabular-nums">
                            {r.quantity.toLocaleString('fa-IR')}
                          </td>
                          <td className="py-2 px-3 text-left font-mono tabular-nums">
                            {Math.round(r.unitPrice).toLocaleString('fa-IR')}
                          </td>
                          <td className="py-2 px-3 text-left font-mono font-black text-stone-900 tabular-nums">
                            {Math.round(r.coeffTotal).toLocaleString('fa-IR')}
                          </td>
                        </tr>
                      ))}
                      {parseResult.validItems.length === 0 && (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-stone-400 font-bold">
                            ردیف معتبری برای درج یافت نشد.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-right text-xs border-collapse">
                    <thead className="bg-stone-50 sticky top-0 text-[10px] font-black text-stone-500 border-b border-stone-200">
                      <tr>
                        <th className="py-2.5 px-3 w-20">سطر اکسل</th>
                        <th className="py-2.5 px-3 w-32">کد ردیف</th>
                        <th className="py-2.5 px-3">شرح</th>
                        <th className="py-2.5 px-3">علت عدم درج</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {(activePreviewTab === 'duplicate'
                        ? parseResult.duplicateRows
                        : parseResult.invalidRows
                      ).map((r, i) => (
                        <tr key={`${r.rowIndex}-${i}`}>
                          <td className="py-2 px-3 font-mono text-stone-400">
                            {r.rowIndex.toLocaleString('fa-IR')}
                          </td>
                          <td className="py-2 px-3 font-mono font-black text-stone-800">{r.code}</td>
                          <td className="py-2 px-3 text-stone-600 max-w-xs truncate">
                            {r.description || '---'}
                          </td>
                          <td className="py-2 px-3 font-bold text-rose-700">{r.reason}</td>
                        </tr>
                      ))}
                      {(activePreviewTab === 'duplicate'
                        ? parseResult.duplicateRows
                        : parseResult.invalidRows
                      ).length === 0 && (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-stone-400 font-bold">
                            موردی در این بخش وجود ندارد.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900 flex items-center justify-between gap-3">
          <div className="text-[11px] font-bold text-stone-500">
            ردیف‌های واردشده به‌صورت پیش‌نویس (Draft) ثبت شده و آماده ارسال در گردش کار تایید خواهند بود.
          </div>
          <div className="flex items-center gap-2.5">
            {parseResult && (
              <button
                type="button"
                onClick={handleReset}
                className="px-4 py-2 rounded-xl border border-stone-300 text-stone-600 text-xs font-bold hover:bg-stone-100 transition-colors"
              >
                پاکسازی
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-stone-300 text-stone-700 text-xs font-bold hover:bg-stone-100 transition-colors"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={!parseResult || parseResult.totals.validCount === 0}
              onClick={() => {
                if (parseResult && parseResult.validItems.length > 0) {
                  onConfirmImport(parseResult.validItems, fileName);
                }
              }}
              className="px-5 py-2.5 rounded-xl bg-[#ffc745] text-stone-950 font-black text-xs hover:bg-amber-400 transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
            >
              تایید و درج{' '}
              {parseResult ? parseResult.totals.validCount.toLocaleString('fa-IR') : '۰'} ردیف معتبر
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default EstimateExcelImportModal;
