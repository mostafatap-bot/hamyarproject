import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  FileSpreadsheet,
  GitCompare,
  Lock,
  Printer,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Project, Statement } from '../../../types';
import {
  StatementArticle29Compliance,
  StatementReviewSlaStatus,
} from '../../../services/financialCalculationEngine';
import { StatementReportKind } from '../../../services/statementsReportTemplate';

export interface StatementChapterBreakdownItem {
  chapterCode: string;
  chapterTitle?: string;
  priceListId?: string;
  rawAmount: number;
  coeffAmount: number;
  periodRawAmount: number;
  periodCoeffAmount: number;
  rowCount: number;
}

export interface StatementAuditWorkbenchProps {
  statement: Statement;
  project?: Project | null;
  isBreakdownContract: boolean;
  currency: string;
  periodGross: number;
  cumulativeGross: number;
  contractor: { previous: number; current: number; cumulative: number };
  consultant: { previous: number; current: number; cumulative: number };
  employer: { previous: number; current: number; cumulative: number };
  chapters: StatementChapterBreakdownItem[];
  heldNewPriceCount?: number;
  heldNewPriceAmount?: number;
  article29?: StatementArticle29Compliance | null;
  reviewSla?: StatementReviewSlaStatus | null;
  isFromFinancialSnapshot: boolean;
  onOpenReport: (kind: StatementReportKind, stmt: Statement) => void;
  onOpenComparisonModal?: (stmtId: string) => void;
  canComparePeriods?: boolean;
}

const formatSignedDelta = (val: number): string => {
  const r = Math.round(val);
  if (r === 0) return '۰';
  return `${r > 0 ? '+' : '−'}${Math.abs(r).toLocaleString('fa-IR')}`;
};

const formatPct = (delta: number, base: number): string => {
  if (!base || Math.abs(base) < 1) return '—';
  const pct = (delta / base) * 100;
  if (Math.abs(pct) < 0.05) return '۰٪';
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}٪`;
};

export const StatementAuditWorkbench: React.FC<StatementAuditWorkbenchProps> = ({
  statement,
  project,
  isBreakdownContract,
  currency,
  periodGross,
  cumulativeGross,
  contractor,
  consultant,
  employer,
  chapters,
  heldNewPriceCount = 0,
  heldNewPriceAmount = 0,
  article29,
  reviewSla,
  isFromFinancialSnapshot,
  onOpenReport,
  onOpenComparisonModal,
  canComparePeriods = false,
}) => {
  const [chapterQuery, setChapterQuery] = useState('');
  const [triPartyScope, setTriPartyScope] = useState<'PERIOD' | 'CUMULATIVE'>('PERIOD');

  const filteredChapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase();
    if (!q) return chapters;
    return chapters.filter((ch) => {
      const code = String(ch.chapterCode || '').toLowerCase();
      const title = String(ch.chapterTitle || '').toLowerCase();
      return code.includes(q) || title.includes(q);
    });
  }, [chapters, chapterQuery]);

  const totalChapterCum = useMemo(
    () => chapters.reduce((acc, ch) => acc + Math.max(0, ch.coeffAmount), 0),
    [chapters],
  );

  const contVal = triPartyScope === 'PERIOD' ? contractor.current : contractor.cumulative;
  const consVal = triPartyScope === 'PERIOD' ? consultant.current : consultant.cumulative;
  const empVal = triPartyScope === 'PERIOD' ? employer.current : employer.cumulative;
  const consVsContDelta = consVal - contVal;
  const empVsConsDelta = empVal - consVal;
  const empVsContDelta = empVal - contVal;

  const isFinalStatement =
    String(statement.statementType || '').trim().toUpperCase() === 'FINAL';

  const reportShortcuts: { kind: StatementReportKind; label: string }[] = isBreakdownContract
    ? [
        { kind: 'SINGLE_COVER', label: 'روکش مالی' },
        { kind: 'TEKSA_3_FINANCIAL_ITEMS', label: 'ریز کارکرد CBS' },
        { kind: 'TEKSA_4_FINANCIAL_CHAPTERS', label: 'خلاصه سرفصل‌ها' },
        { kind: 'COMPARISON', label: 'مقایسه دوره‌ای' },
      ]
    : [
        { kind: 'SINGLE_COVER', label: 'روکش مالی' },
        { kind: 'TEKSA_1_METRE', label: 'ریزمتره (فرم ۱)' },
        { kind: 'TEKSA_2_SUMMARY_METRE', label: 'خلاصه متره (فرم ۲)' },
        { kind: 'TEKSA_3_FINANCIAL_ITEMS', label: 'مالی اقلام (فرم ۳)' },
        { kind: 'TEKSA_4_FINANCIAL_CHAPTERS', label: 'خلاصه فصول (فرم ۴)' },
        { kind: 'TEKSA_5_FINANCIAL_BOOKS', label: 'خلاصه دفترچه‌ها (فرم ۵)' },
        { kind: 'COMPARISON', label: 'گزارش مقایسه' },
      ];

  return (
    <div className="space-y-4">
      {/* 1. Legal Governance & SLA Strip (Unboxed clean hairline summary) */}
      <div className="border border-stone-200 rounded-xl bg-stone-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[11px]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-stone-700">
          {!isBreakdownContract && article29 && article29.initialBudget > 0 && (
            <div className="flex items-center gap-1.5">
              {article29.hasHardCeilingBreach ? (
                <ShieldAlert size={14} className="text-rose-600 shrink-0" />
              ) : (
                <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
              )}
              <span className="font-bold text-stone-500">سقف ماده ۲۹:</span>
              <span
                className={`font-mono tabular-nums font-black ${
                  article29.exceedsArticle29Ceiling25Pct
                    ? 'text-rose-700'
                    : article29.exceedsRevisedBudget
                      ? 'text-amber-700'
                      : 'text-stone-900'
                }`}
              >
                {article29.percentOfInitialBudget.toFixed(1)}٪ از پیمان اولیه
              </span>
              {article29.starredCumulativeGross > 0 && (
                <>
                  <span className="text-stone-300">·</span>
                  <span
                    className={`font-mono tabular-nums font-bold ${
                      article29.exceedsClauseCNewPrice10Pct ? 'text-rose-700' : 'text-stone-600'
                    }`}
                  >
                    قیمت جدید: {article29.starredPercentOfInitialBudget.toFixed(1)}٪ (سقف ۱۰٪)
                  </span>
                </>
              )}
            </div>
          )}

          {reviewSla?.isInReview && (
            <div className="flex items-center gap-1.5">
              <Clock
                size={14}
                className={
                  reviewSla.isOverdue
                    ? 'text-rose-600 shrink-0'
                    : reviewSla.isNearDue
                      ? 'text-amber-600 shrink-0'
                      : 'text-sky-600 shrink-0'
                }
              />
              <span className="font-bold text-stone-500">
                مهلت {reviewSla.articleRef} ({reviewSla.stageLabel}):
              </span>
              <span
                className={`font-mono tabular-nums font-black ${
                  reviewSla.isOverdue
                    ? 'text-rose-700'
                    : reviewSla.isNearDue
                      ? 'text-amber-800'
                      : 'text-stone-900'
                }`}
              >
                {reviewSla.isOverdue
                  ? `تاخیر ${reviewSla.overdueDays.toLocaleString('fa-IR')} روز از ${reviewSla.statutoryLimitDays.toLocaleString('fa-IR')} روز`
                  : `${reviewSla.elapsedDays.toLocaleString('fa-IR')} از ${reviewSla.statutoryLimitDays.toLocaleString('fa-IR')} روز`}
              </span>
            </div>
          )}

          {isFromFinancialSnapshot && (
            <div className="flex items-center gap-1.5 text-emerald-800">
              <Lock size={13} className="shrink-0" />
              <span className="font-bold">
                مبالغ تایید و منجمدشده
                {statement.financialSnapshot?.frozenBy
                  ? ` · ${statement.financialSnapshot.frozenBy}`
                  : ''}
              </span>
            </div>
          )}

          {!isBreakdownContract && project?.unitPriceTerms && (
            <div className="flex items-center gap-1.5 text-stone-500">
              <span>مصالح پای‌کار:</span>
              <span className="font-bold text-stone-700">
                {project.unitPriceTerms.applyStatutoryToMaterialsOnSite === false
                  ? 'معاف از کسورات'
                  : 'مشمول کسورات'}
                {' · '}
                {project.unitPriceTerms.applyVatToMaterialsOnSite === false
                  ? 'معاف از VAT'
                  : 'مشمول VAT'}
              </span>
            </div>
          )}

          {isFinalStatement && (
            <div className="text-stone-600 font-bold">
              تسویه قطعی ماده ۴۰ · استهلاک ۱۰۰٪ مانده پیش‌پرداخت
            </div>
          )}
        </div>

        {canComparePeriods && onOpenComparisonModal && (
          <button
            type="button"
            onClick={() => onOpenComparisonModal(statement.id)}
            className="px-3 py-1.5 rounded-lg bg-white border border-stone-300 text-stone-800 hover:bg-stone-900 hover:text-[#ffc745] hover:border-stone-900 text-[11px] font-black transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <GitCompare size={13} />
            <span>مقایسه با سایر دوره‌ها</span>
          </button>
        )}
      </div>

      {/* Held Unapproved New-Price Transparency Alert */}
      {!isBreakdownContract && heldNewPriceCount > 0 && heldNewPriceAmount > 0 && (
        <div className="border border-amber-300 rounded-xl bg-amber-50/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-950">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle size={14} className="text-amber-600 shrink-0" />
            <span>
              تعداد{' '}
              <strong className="font-mono tabular-nums">
                {heldNewPriceCount.toLocaleString('fa-IR')}
              </strong>{' '}
              ردیف فاقد مصوبه قیمت جدید / تغییر مقادیر تا زمان تصویب نهایی در مبلغ قابل پرداخت این صورت‌وضعیت معلق نگه داشته شده است.
            </span>
          </div>
          <span className="font-mono tabular-nums font-black text-amber-900 whitespace-nowrap">
            مبلغ معلق: {Math.round(heldNewPriceAmount).toLocaleString('fa-IR')} {currency}
          </span>
        </div>
      )}

      {/* 2. Tri-Party Reconciliation Bar (Contractor vs Consultant vs Employer) */}
      <div className="border border-stone-200 rounded-xl overflow-hidden bg-white">
        <div className="px-4 py-2.5 bg-stone-50 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale size={14} className="text-stone-700" />
            <span className="text-[11px] font-black text-stone-800">
              ممیزی سه‌جانبه کارکرد (ادعای پیمانکار در برابر رسیدگی مشاور و تصویب کارفرما)
            </span>
          </div>
          <div className="flex items-center gap-1 p-0.5 bg-stone-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setTriPartyScope('PERIOD')}
              className={`px-2.5 py-1 rounded-md text-[10px] font-black transition-colors whitespace-nowrap ${
                triPartyScope === 'PERIOD'
                  ? 'bg-white text-stone-900 shadow-2xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              کارکرد این دوره
            </button>
            <button
              type="button"
              onClick={() => setTriPartyScope('CUMULATIVE')}
              className={`px-2.5 py-1 rounded-md text-[10px] font-black transition-colors whitespace-nowrap ${
                triPartyScope === 'CUMULATIVE'
                  ? 'bg-white text-stone-900 shadow-2xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              تجمعی کل
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-stone-200">
          <div className="p-3.5">
            <div className="text-[10px] font-bold text-stone-500">ادعای پیمانکار</div>
            <div className="text-sm font-black font-mono tabular-nums text-stone-900 mt-1">
              {Math.round(contVal).toLocaleString('fa-IR')}{' '}
              <span className="text-[10px] font-sans font-bold text-stone-400">{currency}</span>
            </div>
            <div className="text-[10px] text-stone-400 font-bold mt-1">
              مبنای تسلیم صورت‌جلسات دوره
            </div>
          </div>

          <div className="p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold text-stone-500">رسیدگی مهندس مشاور</span>
              <span
                className={`text-[10px] font-mono tabular-nums font-bold ${
                  consVsContDelta < 0
                    ? 'text-rose-700'
                    : consVsContDelta > 0
                      ? 'text-emerald-700'
                      : 'text-stone-400'
                }`}
              >
                {formatPct(consVsContDelta, contVal)}
              </span>
            </div>
            <div className="text-sm font-black font-mono tabular-nums text-stone-900 mt-1">
              {Math.round(consVal).toLocaleString('fa-IR')}{' '}
              <span className="text-[10px] font-sans font-bold text-stone-400">{currency}</span>
            </div>
            <div className="text-[10px] font-mono tabular-nums text-stone-500 mt-1">
              اختلاف با پیمانکار: {formatSignedDelta(consVsContDelta)}
            </div>
          </div>

          <div className="p-3.5 bg-stone-50/40">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold text-stone-600">تصویب نهایی کارفرما</span>
              <span
                className={`text-[10px] font-mono tabular-nums font-bold ${
                  empVsContDelta < 0
                    ? 'text-rose-700'
                    : empVsContDelta > 0
                      ? 'text-emerald-700'
                      : 'text-emerald-700'
                }`}
              >
                {formatPct(empVsContDelta, contVal)}
              </span>
            </div>
            <div className="text-sm font-black font-mono tabular-nums text-stone-950 mt-1">
              {Math.round(empVal).toLocaleString('fa-IR')}{' '}
              <span className="text-[10px] font-sans font-bold text-stone-400">{currency}</span>
            </div>
            <div className="text-[10px] font-mono tabular-nums text-stone-500 mt-1">
              اختلاف با مشاور: {formatSignedDelta(empVsConsDelta)} · با پیمانکار:{' '}
              {formatSignedDelta(empVsContDelta)}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Official Report Package 1-Click Bar */}
      <div className="border border-stone-200 rounded-xl px-4 py-3 bg-white flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-[11px] font-black text-stone-700">
          <Printer size={14} className="text-stone-500" />
          <span>دسترسی مستقیم به برگ‌های رسمی صورت‌وضعیت:</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {reportShortcuts.map((rep) => (
            <button
              key={rep.kind}
              type="button"
              onClick={() => onOpenReport(rep.kind, statement)}
              className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-900 hover:text-[#ffc745] hover:border-stone-900 text-stone-700 text-[10px] font-black transition-colors whitespace-nowrap shrink-0"
            >
              {rep.label}
            </button>
          ))}
        </div>
      </div>

      {/* 4. Enhanced Chapter / Discipline Summary with Search & Share % */}
      {chapters.length > 0 && (
        <div className="border border-stone-200 rounded-xl overflow-hidden bg-white">
          <div className="bg-stone-50 px-4 py-2.5 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] font-black text-stone-800">
              <FileSpreadsheet size={14} className="text-stone-600" />
              <span>
                {isBreakdownContract
                  ? 'خلاصه مالی به تفکیک سرفصل‌های ساختار شکست (CBS)'
                  : 'خلاصه مالی به تفکیک فصول و رشته‌های فهرست‌بها'}
              </span>
              <span className="text-[10px] font-mono tabular-nums font-bold text-stone-500">
                ({filteredChapters.length.toLocaleString('fa-IR')} از{' '}
                {chapters.length.toLocaleString('fa-IR')})
              </span>
            </div>
            {chapters.length >= 4 && (
              <div className="relative">
                <Search
                  size={12}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                />
                <input
                  type="text"
                  value={chapterQuery}
                  onChange={(e) => setChapterQuery(e.target.value)}
                  placeholder="جستجوی کد یا عنوان فصل..."
                  className="pr-7 pl-2.5 py-1 bg-white border border-stone-200 rounded-lg text-[11px] font-medium text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-amber-500 w-48"
                />
              </div>
            )}
          </div>
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-[11px] text-right border-collapse">
              <thead className="bg-stone-50/80 text-stone-500 font-bold border-b border-stone-200 sticky top-0">
                <tr>
                  <th className="py-2 px-3">
                    {isBreakdownContract ? 'سرفصل ساختار شکست' : 'کد و عنوان فصل'}
                  </th>
                  <th className="py-2 px-2 text-center w-20">تعداد ردیف</th>
                  <th className="py-2 px-3 text-left w-36">کارکرد این دوره</th>
                  <th className="py-2 px-3 text-left w-36">کارکرد تجمعی</th>
                  <th className="py-2 px-3 text-center w-28">سهم از کل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredChapters.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-stone-400 font-bold">
                      فصلی با عبارت جستجو شده یافت نشد.
                    </td>
                  </tr>
                ) : (
                  filteredChapters.map((ch) => {
                    const sharePct =
                      totalChapterCum > 0 ? (Math.max(0, ch.coeffAmount) / totalChapterCum) * 100 : 0;
                    return (
                      <tr
                        key={`${ch.priceListId || 'default'}-${ch.chapterCode}`}
                        className="hover:bg-stone-50/80 transition-colors"
                      >
                        <td className="py-2 px-3 font-bold text-stone-800">
                          {(() => {
                            const rawCode = String(ch.chapterCode || '').trim();
                            const normCode =
                              !isBreakdownContract && /^\d{1,2}$/.test(rawCode)
                                ? rawCode.padStart(2, '0')
                                : rawCode;
                            const codeLabel = isBreakdownContract
                              ? normCode
                                ? `سرفصل ${normCode}`
                                : 'سرفصل'
                              : normCode
                                ? `فصل ${normCode}`
                                : 'فصل';
                            const titleText = String(ch.chapterTitle || '').trim();
                            const hasCodeInTitle =
                              Boolean(normCode) &&
                              (titleText.startsWith(`فصل ${normCode}`) ||
                                titleText.startsWith(`سرفصل ${normCode}`) ||
                                titleText.startsWith(`${normCode} `));
                            if (!titleText) {
                              return <span className="font-mono tabular-nums">{codeLabel}</span>;
                            }
                            if (hasCodeInTitle) {
                              return <span>{titleText}</span>;
                            }
                            return (
                              <span className="inline-flex items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-stone-100 border border-stone-200 font-mono tabular-nums text-[10px] font-black text-stone-700 shrink-0">
                                  {codeLabel}
                                </span>
                                <span>{titleText}</span>
                              </span>
                            );
                          })()}
                        </td>
                        <td className="py-2 px-2 text-center font-mono tabular-nums text-stone-500">
                          {ch.rowCount.toLocaleString('fa-IR')}
                        </td>
                        <td className="py-2 px-3 text-left font-mono tabular-nums font-bold text-amber-800">
                          {Math.round(ch.periodCoeffAmount).toLocaleString('fa-IR')}
                        </td>
                        <td className="py-2 px-3 text-left font-mono tabular-nums font-black text-stone-900">
                          {Math.round(ch.coeffAmount).toLocaleString('fa-IR')}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <div className="flex items-center gap-1.5">
                            <div className="flex-1 h-1.5 bg-stone-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-stone-700 rounded-full"
                                style={{ width: `${Math.min(100, sharePct)}%` }}
                              />
                            </div>
                            <span className="font-mono tabular-nums text-[10px] font-bold text-stone-600 w-10 text-left">
                              {sharePct.toFixed(1)}٪
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="bg-stone-50 border-t border-stone-200 font-black text-stone-900">
                <tr>
                  <td className="py-2 px-3">جمع کل کارکرد قابل پرداخت (با ضریب)</td>
                  <td className="py-2 px-2 text-center font-mono tabular-nums">
                    {chapters.reduce((s, c) => s + c.rowCount, 0).toLocaleString('fa-IR')}
                  </td>
                  <td className="py-2 px-3 text-left font-mono tabular-nums text-amber-800">
                    {Math.round(periodGross).toLocaleString('fa-IR')}
                  </td>
                  <td className="py-2 px-3 text-left font-mono tabular-nums">
                    {Math.round(cumulativeGross).toLocaleString('fa-IR')}
                  </td>
                  <td className="py-2 px-3 text-center font-mono tabular-nums text-stone-600">
                    ۱۰۰٪
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
