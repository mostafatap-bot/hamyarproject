import React from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Lock, Sliders } from 'lucide-react';
import { AdjustmentRecord } from '../../types';
import {
  CbsStatementPeriodBreakdown,
  ResolvedCbsAdjustmentConfig,
} from '../../services/financialCalculationEngine';

export interface CbsPanelTreeNode {
  id: string;
  code: string;
  title: string;
  budget: number;
  parentId: string | null;
  disciplineKey?: 'ENG' | 'PROC' | 'CONST' | 'OTHER';
  isForeignCurrency?: boolean;
  children: CbsPanelTreeNode[];
}

interface CbsAdjustmentPanelProps {
  cbsCfg: ResolvedCbsAdjustmentConfig;
  cbsBd: CbsStatementPeriodBreakdown;
  tree: CbsPanelTreeNode[];
  selectedRootCodes: string[];
  expandedRoots: Record<string, boolean>;
  getAllChildCodes: (node: CbsPanelTreeNode) => string[];
  onToggleExpandRoot: (code: string) => void;
  onToggleRootTreeNode: (node: CbsPanelTreeNode) => void;
  onToggleSubTreeNode: (node: CbsPanelTreeNode, root: CbsPanelTreeNode) => void;
  onSelectAllRootCodes: () => void;
  onDeselectAllRootCodes: () => void;
  onSelectAllSubNodesOfRoot: (root: CbsPanelTreeNode) => void;
  onDeselectAllSubNodesOfRoot: (root: CbsPanelTreeNode) => void;
  onUpdateFormulaParam: (patch: Partial<NonNullable<AdjustmentRecord['cbsFormulaParams']>>) => void;
}

const DISC_BADGE: Record<string, { label: string; cls: string }> = {
  ENG: { label: 'مهندسی (E)', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  PROC: { label: 'تدارکات (P)', cls: 'bg-violet-50 text-violet-800 border-violet-200' },
  CONST: { label: 'اجرا (C)', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  OTHER: { label: 'سایر', cls: 'bg-stone-100 text-stone-600 border-stone-200' },
};

export const CbsAdjustmentPanel: React.FC<CbsAdjustmentPanelProps> = ({
  cbsCfg,
  cbsBd,
  tree,
  selectedRootCodes,
  expandedRoots,
  getAllChildCodes,
  onToggleExpandRoot,
  onToggleRootTreeNode,
  onToggleSubTreeNode,
  onSelectAllRootCodes,
  onDeselectAllRootCodes,
  onSelectAllSubNodesOfRoot,
  onDeselectAllSubNodesOfRoot,
  onUpdateFormulaParam,
}) => {
  const selectedSet = new Set(selectedRootCodes);

  const renderCbsNode = (node: CbsPanelTreeNode, root: CbsPanelTreeNode, depth: number) => {
    const isRoot = depth === 0;
    const childCodes = getAllChildCodes(node);
    const isSelected = selectedSet.has(node.code);
    const selectedChildrenCount = childCodes.filter((c) => selectedSet.has(c)).length;
    const isPartial = !isSelected && selectedChildrenCount > 0 && selectedChildrenCount < childCodes.length;
    const isAllKidsSelected = childCodes.length > 0 && selectedChildrenCount === childCodes.length;
    const checked = isSelected || isAllKidsSelected;
    const isExpanded = expandedRoots[node.code] ?? depth === 0;
    const rawAmt = cbsBd.rawChapterMap.get(node.code) || 0;
    const eligibleAmt = cbsBd.chapterMap.get(node.code) || 0;
    const prevCumAmt = cbsBd.prevCumulativeMap?.get(node.code) || 0;
    const currCumAmt = cbsBd.currCumulativeMap?.get(node.code) || 0;
    const fxAmt = cbsBd.foreignMap.get(node.code) || 0;
    const voMeta = cbsBd.voMetaByCode.get(node.code);
    const discBadge = DISC_BADGE[node.disciplineKey || 'OTHER'] || DISC_BADGE.OTHER;
    const workTooltipParts = [
      `تجمعی قبلی (Mₙ₋₁): ${Math.round(prevCumAmt).toLocaleString('fa-IR')} ریال`,
      `تجمعی فعلی (Mₙ): ${Math.round(currCumAmt).toLocaleString('fa-IR')} ریال`,
    ];
    if (rawAmt !== eligibleAmt) {
      workTooltipParts.push(`کارکرد کل دوره (با ارزی): ${Math.round(rawAmt).toLocaleString('fa-IR')} ریال`);
    }
    const workTooltip = workTooltipParts.join(' | ');

    return (
      <div
        key={node.id}
        className={
          depth > 0
            ? 'mr-6 border-r-2 border-stone-200/80 pr-3 mt-1.5'
            : 'border border-[#e5ded0] rounded-2xl bg-[#faf8f4]/70 p-3'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {node.children.length > 0 ? (
              <button
                type="button"
                onClick={() => onToggleExpandRoot(node.code)}
                className="w-6 h-6 rounded-lg bg-white border border-[#e5ded0] flex items-center justify-center text-stone-600 hover:text-amber-700 hover:border-amber-300 transition-all shrink-0"
                title={isExpanded ? 'جمع کردن زیرشاخه‌ها' : 'باز کردن زیرشاخه‌ها'}
              >
                {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            ) : (
              <span className="w-6 h-6 inline-block shrink-0" />
            )}
            <input
              type="checkbox"
              checked={checked}
              ref={(el) => {
                if (el) el.indeterminate = isPartial;
              }}
              onChange={() => (isRoot ? onToggleRootTreeNode(node) : onToggleSubTreeNode(node, root))}
              className="w-4 h-4 accent-amber-600 rounded cursor-pointer shrink-0"
            />
            <span className="font-mono text-[11px] font-black text-amber-800 bg-amber-50 border border-amber-200/70 px-2 py-0.5 rounded-lg shrink-0">
              {node.code}
            </span>
            <span className="text-xs font-black text-stone-800 truncate">{node.title}</span>
            <span className={`text-[9px] font-black px-2 py-0.5 rounded-md border shrink-0 ${discBadge.cls}`}>
              {discBadge.label}
            </span>
            {voMeta?.isVoNewLeaf && (
              <span
                className="text-[9px] font-black px-2 py-0.5 rounded-md border bg-amber-50 text-amber-800 border-amber-300 shrink-0"
                title={
                  voMeta.isMixedWithBase
                    ? 'کارکرد بسته جدید VO به صورت تفکیکی با شاخص مبنای اختصاصی محاسبه می‌شود و روی کارکرد اصلی پیمان اثر نمی‌گذارد.'
                    : 'بسته جدید افزوده‌شده از طریق دستور تغییر'
                }
              >
                {voMeta.isMixedWithBase ? 'ترکیب پیمان + VO (مبنای تفکیکی)' : 'بسته جدید VO'}
                {voMeta.baseIndexPeriod ? ` — مبنا: ${voMeta.baseIndexPeriod}` : ''}
              </span>
            )}
            {node.isForeignCurrency && (
              <span className="text-[9px] font-black px-2 py-0.5 rounded-md border bg-rose-50 text-rose-700 border-rose-200 shrink-0">
                ارزی ({cbsCfg.foreignCurrencyCode})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-[10px] font-bold shrink-0">
            {isRoot && node.children.length > 0 && (
              <div className="hidden sm:flex items-center gap-1 ml-2">
                <button
                  type="button"
                  onClick={() => onSelectAllSubNodesOfRoot(node)}
                  className="px-2 py-0.5 bg-white text-emerald-700 rounded-md border border-emerald-200 hover:bg-emerald-50 font-black"
                >
                  همه
                </button>
                <button
                  type="button"
                  onClick={() => onDeselectAllSubNodesOfRoot(node)}
                  className="px-2 py-0.5 bg-white text-stone-500 rounded-md border border-stone-200 hover:bg-stone-100 font-black"
                >
                  هیچ
                </button>
              </div>
            )}
            {fxAmt > 0 && (
              <span className="bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-lg font-mono">
                حذف ارزی: {Math.round(fxAmt).toLocaleString('fa-IR')}
              </span>
            )}
            <span
              className={`px-2.5 py-0.5 rounded-lg font-mono border ${
                eligibleAmt > 0
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-stone-100 text-stone-500 border-stone-200'
              }`}
              title={workTooltip}
            >
              کارکرد مشمول دوره: {Math.round(eligibleAmt).toLocaleString('fa-IR')} ریال
            </span>
          </div>
        </div>
        {node.children.length > 0 && isExpanded && (
          <div className="mt-2 space-y-1">
            {node.children.map((child) => renderCbsNode(child, root, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bg-white p-5 rounded-3xl border border-[#e5ded0] shadow-2xs space-y-4">
      {/* Header + Regime Badge */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-stone-100 pb-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="font-black text-stone-800 text-xs flex items-center gap-2">
              <Sliders size={16} className="text-amber-600" />
              {cbsCfg.isLumpSumContract
                ? 'تنظیمات تعدیل قرارداد سرجمع و انتخاب مراحل/ریشه‌های ساختار شکست'
                : 'تنظیمات تعدیل CBS/EPC و انتخاب ریشه‌ها و زیرمجموعه‌های ساختار شکست'}
            </h4>
            <span
              className={`text-[10px] font-black px-2.5 py-0.5 rounded-lg border ${
                cbsCfg.mode === 'CBS_FORMULA_EPC'
                  ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                  : 'bg-sky-50 text-sky-800 border-sky-200'
              }`}
            >
              {cbsCfg.mode === 'CBS_FORMULA_EPC'
                ? cbsCfg.isLumpSumContract
                  ? 'رژیم قرارداد: تعدیل فرمولی سرجمع'
                  : 'رژیم قرارداد: تعدیل فرمولی EPC (نشریه ۵۴۹۰)'
                : cbsCfg.isLumpSumContract
                  ? 'رژیم قرارداد: تعدیل شاخصی سرجمع (CBS)'
                  : 'رژیم قرارداد: تعدیل شاخصی CBS'}
            </span>
          </div>
          {cbsCfg.formulaNotes && (
            <p className="text-[10px] font-bold text-stone-500 font-mono" dir="ltr">
              {cbsCfg.formulaNotes}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onSelectAllRootCodes}
            className="px-3 py-1.5 bg-emerald-50 text-emerald-700 text-[11px] font-black rounded-xl hover:bg-emerald-100 transition-all border border-emerald-200"
          >
            انتخاب همه ریشه‌ها
          </button>
          <button
            type="button"
            onClick={onDeselectAllRootCodes}
            className="px-3 py-1.5 bg-stone-100 text-stone-600 text-[11px] font-black rounded-xl hover:bg-stone-200 transition-all border border-stone-200"
          >
            لغو همه
          </button>
        </div>
      </div>

      {/* EPC / Lump-Sum Formula Weights & Foreign Currency Controls */}
      {(cbsCfg.mode === 'CBS_FORMULA_EPC' || cbsCfg.hasForeignCurrencyPortion) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {cbsCfg.mode === 'CBS_FORMULA_EPC' && (
            <div className="bg-indigo-50/60 border border-indigo-200/80 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-black text-indigo-900 flex items-center gap-1.5">
                  ضرایب فرمول تعدیل (ضریب ثابت a غیرمشمول تعدیل)
                  {cbsCfg.isFixedCoeffLockedByContract && (
                    <span className="inline-flex items-center gap-1 text-[9px] bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded-md border border-indigo-200">
                      <Lock size={10} /> قفل قرارداد
                    </span>
                  )}
                </span>
                <span className="text-[10px] font-mono font-black text-indigo-700 bg-white px-2 py-0.5 rounded-lg border border-indigo-200">
                  سهم مشمول: {(cbsCfg.adjustableFactor * 100).toFixed(0)}٪
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                <label className="space-y-1">
                  <span className="text-[9px] font-black text-indigo-800 block text-center">ثابت (a)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={1}
                    value={cbsCfg.fixedCoeff}
                    disabled={cbsCfg.isFixedCoeffLockedByContract}
                    onChange={(e) => {
                      if (cbsCfg.isFixedCoeffLockedByContract) return;
                      onUpdateFormulaParam({
                        fixedCoeff: Math.max(0, Math.min(1, Number(e.target.value) || 0)),
                      });
                    }}
                    className={`w-full p-1.5 border border-indigo-200 rounded-xl font-black font-mono text-xs text-center outline-none focus:border-indigo-500 ${
                      cbsCfg.isFixedCoeffLockedByContract
                        ? 'bg-indigo-100/70 text-indigo-900 cursor-not-allowed'
                        : 'bg-white'
                    }`}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[9px] font-black text-sky-800 block text-center">مهندسی (b)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={1}
                    value={cbsCfg.engWeight}
                    onChange={(e) =>
                      onUpdateFormulaParam({
                        engWeight: Math.max(0, Math.min(1, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full p-1.5 bg-white border border-sky-200 rounded-xl font-black font-mono text-xs text-center outline-none focus:border-sky-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[9px] font-black text-violet-800 block text-center">تدارکات (c)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={1}
                    value={cbsCfg.procWeight}
                    onChange={(e) =>
                      onUpdateFormulaParam({
                        procWeight: Math.max(0, Math.min(1, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full p-1.5 bg-white border border-violet-200 rounded-xl font-black font-mono text-xs text-center outline-none focus:border-violet-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[9px] font-black text-amber-800 block text-center">اجرا (d)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={1}
                    value={cbsCfg.constWeight}
                    onChange={(e) =>
                      onUpdateFormulaParam({
                        constWeight: Math.max(0, Math.min(1, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full p-1.5 bg-white border border-amber-200 rounded-xl font-black font-mono text-xs text-center outline-none focus:border-amber-500"
                  />
                </label>
              </div>
              <p className="text-[10px] font-bold text-indigo-800/80">
                ΔPᵢ = Wᵢ × (۱ − {cbsCfg.fixedCoeff.toFixed(2)}) × ((Iᵢ / I₀) − ۱) × ratio × coeff
              </p>
            </div>
          )}

          {cbsCfg.hasForeignCurrencyPortion && (
            <div className="bg-rose-50/50 border border-rose-200/80 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-black text-rose-900 flex items-center gap-1.5">
                  بخش ارزی قرارداد ({cbsCfg.foreignCurrencyCode})
                  {cbsCfg.baseExchangeRate
                    ? ` — نرخ مبنا: ${cbsCfg.baseExchangeRate.toLocaleString('fa-IR')} ریال`
                    : ''}
                  {cbsCfg.isForeignPortionLockedByContract && (
                    <span className="inline-flex items-center gap-1 text-[9px] bg-rose-100 text-rose-800 px-1.5 py-0.5 rounded-md border border-rose-200">
                      <Lock size={10} /> قفل قرارداد
                    </span>
                  )}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label
                  className={`flex items-center gap-2 text-[11px] font-black text-rose-900 ${
                    cbsCfg.isForeignPortionLockedByContract ? 'cursor-not-allowed opacity-85' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={cbsCfg.excludeForeignPortion}
                    disabled={cbsCfg.isForeignPortionLockedByContract}
                    onChange={(e) => {
                      if (cbsCfg.isForeignPortionLockedByContract) return;
                      onUpdateFormulaParam({ excludeForeignPortion: e.target.checked });
                    }}
                    className="w-4 h-4 accent-rose-600 rounded cursor-pointer disabled:cursor-not-allowed"
                  />
                  <span>خروج بخش ارزی از تعدیل ریالی</span>
                </label>
                {cbsCfg.excludeForeignPortion && (
                  <label className="flex items-center gap-1.5 text-[10px] font-black text-rose-800">
                    <span>درصد ارزی عمومی:</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="1"
                      value={cbsCfg.foreignCurrencyPortionPercent}
                      disabled={cbsCfg.isForeignPortionLockedByContract}
                      onChange={(e) => {
                        if (cbsCfg.isForeignPortionLockedByContract) return;
                        onUpdateFormulaParam({
                          foreignCurrencyPortionPercent: Math.max(
                            0,
                            Math.min(100, Number(e.target.value) || 0)
                          ),
                        });
                      }}
                      className={`w-16 p-1 border border-rose-200 rounded-lg font-mono text-xs text-center outline-none focus:border-rose-500 ${
                        cbsCfg.isForeignPortionLockedByContract
                          ? 'bg-rose-100/70 text-rose-900 cursor-not-allowed'
                          : 'bg-white'
                      }`}
                    />
                    <span>٪</span>
                  </label>
                )}
              </div>
              <div className="text-[10px] font-bold text-rose-800">
                جمع کارکرد دوره:{' '}
                <strong className="font-mono">
                  {Math.round(cbsBd.totalPeriodWork).toLocaleString('fa-IR')}
                </strong>{' '}
                ریال
                {cbsBd.totalExcludedForeignWork > 0 && (
                  <>
                    {' '}
                    | بخش ارزی خارج‌شده:{' '}
                    <strong className="font-mono">
                      {Math.round(cbsBd.totalExcludedForeignWork).toLocaleString('fa-IR')}
                    </strong>{' '}
                    ریال
                  </>
                )}{' '}
                | مشمول ریالی:{' '}
                <strong className="font-mono text-emerald-800">
                  {Math.round(cbsBd.totalEligibleRialWork).toLocaleString('fa-IR')}
                </strong>{' '}
                ریال
              </div>
            </div>
          )}
        </div>
      )}

      {/* VO New-Packages Summary Banner */}
      {cbsBd.totalVoEligibleRialWork > 0 && (
        <div className="bg-amber-50/70 border border-amber-200/90 text-amber-950 px-4 py-2.5 rounded-2xl text-[11px] font-bold flex flex-wrap items-center justify-between gap-2">
          <span>
            تفکیک کارکرد پیمان اولیه و بسته‌های جدید دستور تغییر (VO): کارکرد پیمان اصلی{' '}
            <strong className="font-mono text-stone-900">
              {Math.round(cbsBd.totalBaseEligibleRialWork).toLocaleString('fa-IR')}
            </strong>{' '}
            ریال | سهم بسته‌های جدید VO:{' '}
            <strong className="font-mono text-amber-800">
              {Math.round(cbsBd.totalVoEligibleRialWork).toLocaleString('fa-IR')}
            </strong>{' '}
            ریال
          </span>
          <span className="text-[10px] font-black bg-white text-amber-800 border border-amber-200 px-2 py-0.5 rounded-lg">
            مبنای مستقل I₀* برای بسته‌های جدید بدون اثر بر پیمان اولیه
          </span>
        </div>
      )}

      {/* Zero-Work Warning */}
      {cbsBd.totalEligibleRialWork <= 0 && (
        <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-3 rounded-2xl text-xs font-black flex items-center gap-2">
          <AlertTriangle size={16} className="text-amber-600 shrink-0" />
          {cbsBd.totalPeriodWork > 0 && cbsBd.totalExcludedForeignWork > 0
            ? 'کل کارکرد این دوره در بخش ارزی قرار گرفته و کارکرد ریالی مشمول تعدیل برابر صفر است.'
            : cbsCfg.isLumpSumContract
              ? 'این صورت‌وضعیت سرجمع دارای پیشرفت/کارکرد دوره‌ای مثبت در مراحل پرداخت نیست؛ طبق ضوابط، هیچ تعدیل صوری روی مبلغ کل پیمان محاسبه نمی‌شود.'
              : 'این صورت‌وضعیت CBS دارای پیشرفت/کارکرد دوره‌ای مثبت نیست؛ طبق ضوابط، هیچ تعدیل صوری روی بودجه کل پروژه محاسبه نمی‌شود.'}
        </div>
      )}

      {/* Hierarchical Checkbox Tree */}
      {tree.length === 0 ? (
        <div className="p-4 rounded-2xl border border-dashed border-stone-300 text-center text-xs font-bold text-stone-500">
          ساختار شکست هزینه (CBS) فعالی برای این پروژه یافت نشد.
        </div>
      ) : (
        <div className="space-y-2.5">{tree.map((root) => renderCbsNode(root, root, 0))}</div>
      )}
    </div>
  );
};
