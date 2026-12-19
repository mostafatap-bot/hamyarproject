import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, GitCompare, X } from 'lucide-react';
import { ProjectMinute, Statement } from '../../../types';
import { StatementChapterBreakdownItem } from './StatementAuditWorkbench';

export interface ComparableStatementMetrics {
  previousGross: number;
  periodGross: number;
  cumulativeGross: number;
  materialsOnSiteCumulative: number;
  cumTotalDeductions: number;
  cumVat: number;
  cumNetPayable: number;
  periodNetPayable: number;
  paidAmount: number;
  remainingPayable: number;
  chapters: StatementChapterBreakdownItem[];
}

export interface StatementsComparisonModalProps {
  isOpen: boolean;
  onClose: () => void;
  statements: Statement[];
  initialBaseId?: string | null;
  initialTargetId?: string | null;
  currency: string;
  isBreakdownContract: boolean;
  minutes: ProjectMinute[];
  getMetrics: (stmt: Statement) => ComparableStatementMetrics;
}

const fmtSigned = (val: number): string => {
  const r = Math.round(val);
  if (r === 0) return '۰';
  return `${r > 0 ? '+' : '−'}${Math.abs(r).toLocaleString('fa-IR')}`;
};

const fmtPct = (diff: number, base: number): string => {
  if (!base || Math.abs(base) < 1) return diff === 0 ? '۰٪' : 'جدید';
  const pct = (diff / base) * 100;
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}٪`;
};

const stmtOptionLabel = (s: Statement): string => {
  const rev = (s.revisionNumber || 0) > 0 ? ` (Rev.${s.revisionNumber})` : '';
  const sup = s.isSuperseded ? ' [ابطال‌شده]' : '';
  return `شماره ${s.number}${rev}${sup} — ${s.endDate || 'بدون تاریخ'}`;
};

export const StatementsComparisonModal: React.FC<StatementsComparisonModalProps> = ({
  isOpen,
  onClose,
  statements,
  initialBaseId,
  initialTargetId,
  currency,
  isBreakdownContract,
  minutes,
  getMetrics,
}) => {
  const [baseId, setBaseId] = useState<string>('');
  const [targetId, setTargetId] = useState<string>('');
  const [onlyChangedChapters, setOnlyChangedChapters] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen || statements.length < 2) return;
    if (initialTargetId && statements.some((s) => s.id === initialTargetId)) {
      const targetIdx = statements.findIndex((s) => s.id === initialTargetId);
      const fallbackBase =
        initialBaseId && statements.some((s) => s.id === initialBaseId)
          ? initialBaseId
          : targetIdx > 0
            ? statements[targetIdx - 1].id
            : statements[1]?.id || statements[0].id;
      setBaseId(fallbackBase);
      setTargetId(initialTargetId);
    } else {
      setBaseId(statements[statements.length - 2].id);
      setTargetId(statements[statements.length - 1].id);
    }
  }, [isOpen, statements, initialBaseId, initialTargetId]);

  const baseStmt = useMemo(
    () => statements.find((s) => s.id === baseId) || statements[0],
    [statements, baseId],
  );
  const targetStmt = useMemo(
    () => statements.find((s) => s.id === targetId) || statements[statements.length - 1],
    [statements, targetId],
  );

  const baseMetrics = useMemo(
    () => (baseStmt ? getMetrics(baseStmt) : null),
    [baseStmt, getMetrics],
  );
  const targetMetrics = useMemo(
    () => (targetStmt ? getMetrics(targetStmt) : null),
    [targetStmt, getMetrics],
  );

  const chapterRows = useMemo(() => {
    if (!baseMetrics || !targetMetrics) return [];
    const map = new Map<
      string,
      {
        key: string;
        title: string;
        baseCum: number;
        targetCum: number;
        diff: number;
      }
    >();

    for (const ch of baseMetrics.chapters) {
      const key = `${ch.priceListId || 'default'}::${ch.chapterCode}`;
      map.set(key, {
        key,
        title:
          ch.chapterTitle ||
          (isBreakdownContract ? `سرفصل ${ch.chapterCode}` : `فصل ${ch.chapterCode}`),
        baseCum: Math.round(ch.coeffAmount),
        targetCum: 0,
        diff: -Math.round(ch.coeffAmount),
      });
    }
    for (const ch of targetMetrics.chapters) {
      const key = `${ch.priceListId || 'default'}::${ch.chapterCode}`;
      const prev = map.get(key);
      const tVal = Math.round(ch.coeffAmount);
      if (prev) {
        prev.targetCum = tVal;
        prev.diff = tVal - prev.baseCum;
        if (!prev.title && ch.chapterTitle) prev.title = ch.chapterTitle;
      } else {
        map.set(key, {
          key,
          title:
            ch.chapterTitle ||
            (isBreakdownContract ? `سرفصل ${ch.chapterCode}` : `فصل ${ch.chapterCode}`),
          baseCum: 0,
          targetCum: tVal,
          diff: tVal,
        });
      }
    }

    const list = Array.from(map.values()).sort((a, b) =>
      a.key.localeCompare(b.key, 'fa', { numeric: true }),
    );
    return onlyChangedChapters ? list.filter((r) => r.diff !== 0) : list;
  }, [baseMetrics, targetMetrics, isBreakdownContract, onlyChangedChapters]);

  const minuteDiffInfo = useMemo(() => {
    if (!baseStmt || !targetStmt) return { added: [] as ProjectMinute[], removed: [] as ProjectMinute[] };
    const baseSet = new Set(baseStmt.selectedMinuteIds || []);
    const targetSet = new Set(targetStmt.selectedMinuteIds || []);
    const added = (targetStmt.selectedMinuteIds || [])
      .filter((id) => !baseSet.has(id))
      .map((id) => minutes.find((m) => m.id === id))
      .filter(Boolean) as ProjectMinute[];
    const removed = (baseStmt.selectedMinuteIds || [])
      .filter((id) => !targetSet.has(id))
      .map((id) => minutes.find((m) => m.id === id))
      .filter(Boolean) as ProjectMinute[];
    return { added, removed };
  }, [baseStmt, targetStmt, minutes]);

  if (!isOpen || !baseStmt || !targetStmt || !baseMetrics || !targetMetrics) return null;

  const headlineRows = [
    {
      label: 'کارکرد ناخالص تجمعی (با ضریب)',
      a: baseMetrics.cumulativeGross,
      b: targetMetrics.cumulativeGross,
    },
    {
      label: 'کارکرد ناخالص دوره',
      a: baseMetrics.periodGross,
      b: targetMetrics.periodGross,
    },
    {
      label: 'مصالح پای‌کار تجمعی (ماده ۳۷)',
      a: baseMetrics.materialsOnSiteCumulative,
      b: targetMetrics.materialsOnSiteCumulative,
    },
    {
      label: 'جمع کسورات قانونی تجمعی',
      a: baseMetrics.cumTotalDeductions,
      b: targetMetrics.cumTotalDeductions,
    },
    {
      label: 'مالیات بر ارزش افزوده تجمعی',
      a: baseMetrics.cumVat,
      b: targetMetrics.cumVat,
    },
    {
      label: 'خالص قابل پرداخت تجمعی',
      a: baseMetrics.cumNetPayable,
      b: targetMetrics.cumNetPayable,
      emphasize: true,
    },
    {
      label: 'خالص قابل پرداخت دوره',
      a: baseMetrics.periodNetPayable,
      b: targetMetrics.periodNetPayable,
    },
    {
      label: 'پرداخت‌شده (وصولی ثبت‌شده)',
      a: baseMetrics.paidAmount,
      b: targetMetrics.paidAmount,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-stone-200 shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-stone-900 text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <GitCompare size={18} className="text-[#ffc745]" />
            <div>
              <h3 className="text-sm font-black">
                مقایسه تطبیقی دو دوره صورت‌وضعیت (ممیزی تغییرات مالی و فصول)
              </h3>
              <p className="text-[11px] text-stone-400 font-medium mt-0.5">
                بررسی اختلاف مبالغ ناخالص، کسورات قانونی، خالص پرداختی و تغییرات فصول بین دو دوره یا دو نسخه (Rev)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-stone-400 hover:text-white hover:bg-white/10 transition-colors"
            title="بستن"
          >
            <X size={18} />
          </button>
        </div>

        {/* Selector Bar */}
        <div className="px-6 py-3.5 bg-stone-50 border-b border-stone-200 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[210px]">
            <label className="block text-[10px] font-black text-stone-500 mb-1">
              صورت‌وضعیت مبنا (دوره الف)
            </label>
            <select
              value={baseStmt.id}
              onChange={(e) => setBaseId(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-stone-300 rounded-lg text-xs font-bold text-stone-900 focus:outline-none focus:border-amber-500"
            >
              {statements.map((s) => (
                <option key={s.id} value={s.id}>
                  {stmtOptionLabel(s)}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              const prevA = baseStmt.id;
              setBaseId(targetStmt.id);
              setTargetId(prevA);
            }}
            className="p-2.5 rounded-lg bg-white border border-stone-300 text-stone-700 hover:bg-stone-900 hover:text-[#ffc745] transition-colors shrink-0"
            title="جابه‌جایی مبنا و مقصد"
          >
            <ArrowLeftRight size={15} />
          </button>

          <div className="flex-1 min-w-[210px]">
            <label className="block text-[10px] font-black text-stone-500 mb-1">
              صورت‌وضعیت مقایسه (دوره ب)
            </label>
            <select
              value={targetStmt.id}
              onChange={(e) => setTargetId(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-stone-300 rounded-lg text-xs font-bold text-stone-900 focus:outline-none focus:border-amber-500"
            >
              {statements.map((s) => (
                <option key={s.id} value={s.id}>
                  {stmtOptionLabel(s)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Scrollable Comparison Body */}
        <div className="p-6 overflow-y-auto space-y-6 custom-scrollbar">
          {/* 1. Headline Financial Comparison */}
          <div className="border border-stone-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-stone-50 border-b border-stone-200 text-xs font-black text-stone-800">
              مقایسه سرفصل‌های کلان مالی ({currency})
            </div>
            <table className="w-full text-xs text-right border-collapse">
              <thead className="bg-stone-50/70 text-stone-500 font-bold border-b border-stone-200">
                <tr>
                  <th className="py-2.5 px-4">شاخص مالی</th>
                  <th className="py-2.5 px-3 text-left">
                    دوره مبنا (شماره {baseStmt.number})
                  </th>
                  <th className="py-2.5 px-3 text-left">
                    دوره مقایسه (شماره {targetStmt.number})
                  </th>
                  <th className="py-2.5 px-3 text-left">تغییر ریالی</th>
                  <th className="py-2.5 px-3 text-center w-24">درصد تغییر</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {headlineRows.map((r) => {
                  const diff = Math.round(r.b) - Math.round(r.a);
                  return (
                    <tr
                      key={r.label}
                      className={r.emphasize ? 'bg-emerald-50/50 font-black' : 'hover:bg-stone-50/70'}
                    >
                      <td className="py-2.5 px-4 font-bold text-stone-800">{r.label}</td>
                      <td className="py-2.5 px-3 text-left font-mono tabular-nums text-stone-600">
                        {Math.round(r.a).toLocaleString('fa-IR')}
                      </td>
                      <td className="py-2.5 px-3 text-left font-mono tabular-nums font-bold text-stone-900">
                        {Math.round(r.b).toLocaleString('fa-IR')}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-left font-mono tabular-nums font-black ${
                          diff > 0
                            ? 'text-emerald-700'
                            : diff < 0
                              ? 'text-rose-700'
                              : 'text-stone-400'
                        }`}
                      >
                        {fmtSigned(diff)}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono tabular-nums text-[11px] font-bold text-stone-600">
                        {fmtPct(diff, r.a)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 2. Chapter-by-Chapter Variance Matrix */}
          <div className="border border-stone-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-stone-50 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-black text-stone-800">
                تغییرات تجمعی به تفکیک{' '}
                {isBreakdownContract ? 'سرفصل‌های CBS' : 'فصول فهرست‌بها'} ({currency})
              </span>
              <div className="flex items-center gap-1 p-0.5 bg-stone-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => setOnlyChangedChapters(false)}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-black transition-colors ${
                    !onlyChangedChapters
                      ? 'bg-white text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  همه فصول
                </button>
                <button
                  type="button"
                  onClick={() => setOnlyChangedChapters(true)}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-black transition-colors ${
                    onlyChangedChapters
                      ? 'bg-white text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  فقط دارای تغییر
                </button>
              </div>
            </div>
            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-xs text-right border-collapse">
                <thead className="bg-stone-50/70 text-stone-500 font-bold border-b border-stone-200 sticky top-0">
                  <tr>
                    <th className="py-2 px-4">
                      {isBreakdownContract ? 'سرفصل ساختار شکست' : 'فصل و رشته'}
                    </th>
                    <th className="py-2 px-3 text-left">تجمعی مبنا (شماره {baseStmt.number})</th>
                    <th className="py-2 px-3 text-left">تجمعی مقایسه (شماره {targetStmt.number})</th>
                    <th className="py-2 px-3 text-left">رشد / اختلاف دوره</th>
                    <th className="py-2 px-3 text-center w-24">درصد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {chapterRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-stone-400 font-bold">
                        تغییری در فصول بین دو دوره انتخاب‌شده وجود ندارد.
                      </td>
                    </tr>
                  ) : (
                    chapterRows.map((ch) => (
                      <tr key={ch.key} className="hover:bg-stone-50/70">
                        <td className="py-2 px-4 font-bold text-stone-800">{ch.title}</td>
                        <td className="py-2 px-3 text-left font-mono tabular-nums text-stone-600">
                          {ch.baseCum.toLocaleString('fa-IR')}
                        </td>
                        <td className="py-2 px-3 text-left font-mono tabular-nums font-bold text-stone-900">
                          {ch.targetCum.toLocaleString('fa-IR')}
                        </td>
                        <td
                          className={`py-2 px-3 text-left font-mono tabular-nums font-black ${
                            ch.diff > 0
                              ? 'text-emerald-700'
                              : ch.diff < 0
                                ? 'text-rose-700'
                                : 'text-stone-400'
                          }`}
                        >
                          {fmtSigned(ch.diff)}
                        </td>
                        <td className="py-2 px-3 text-center font-mono tabular-nums text-[11px] font-bold text-stone-600">
                          {fmtPct(ch.diff, ch.baseCum)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3. Minutes Delta Summary */}
          {(minuteDiffInfo.added.length > 0 || minuteDiffInfo.removed.length > 0) && (
            <div className="border border-stone-200 rounded-xl p-4 bg-stone-50/60 space-y-2 text-xs">
              <div className="font-black text-stone-800">
                تغییرات صورت‌جلسات انتخاب‌شده در دوره مقایسه نسبت به مبنا
              </div>
              {minuteDiffInfo.added.length > 0 && (
                <div className="text-emerald-800 font-bold">
                  صورت‌جلسات دوره شماره {targetStmt.number}:{' '}
                  <span className="font-mono">
                    {minuteDiffInfo.added.map((m) => `ص.ج ${m.number}`).join('، ')}
                  </span>
                </div>
              )}
              {minuteDiffInfo.removed.length > 0 && (
                <div className="text-stone-600 font-bold">
                  صورت‌جلسات مختص دوره مبنا (شماره {baseStmt.number}):{' '}
                  <span className="font-mono">
                    {minuteDiffInfo.removed.map((m) => `ص.ج ${m.number}`).join('، ')}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-stone-50 border-t border-stone-200 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-stone-900 text-white hover:bg-stone-800 text-xs font-black transition-colors"
          >
            بستن پنجره مقایسه
          </button>
        </div>
      </div>
    </div>
  );
};
