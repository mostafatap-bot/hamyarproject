import React, { useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  ReferenceLine
} from 'recharts';
import { SCurveDataPoint } from '../../types';
import { TrendingUp, DollarSign, Percent, BarChart3, Eye, FileSpreadsheet, Layers, Info } from 'lucide-react';

interface SCurveChartProps {
  data: SCurveDataPoint[];
  bac: number;
  projectTitle?: string;
}

export default function SCurveChart({ data, bac, projectTitle }: SCurveChartProps) {
  const [viewMode, setViewMode] = useState<'PERCENTAGE' | 'AMOUNT'>('PERCENTAGE');
  const [showTable, setShowTable] = useState(true);

  const safeData: SCurveDataPoint[] = (Array.isArray(data) ? data.filter(Boolean) : []).map((pt, i) => ({
    ...pt,
    date: String(pt.date || `---`),
    periodLabel: String(pt.periodLabel || `دوره ${i + 1}`),
    plannedPercent: Number.isFinite(Number(pt.plannedPercent)) ? Number(pt.plannedPercent) : 0,
    actualPercent: Number.isFinite(Number(pt.actualPercent)) ? Number(pt.actualPercent) : 0,
    actualCostPercent:
      pt.actualCostPercent !== undefined && Number.isFinite(Number(pt.actualCostPercent))
        ? Number(pt.actualCostPercent)
        : undefined,
    pvAmount: Number.isFinite(Number(pt.pvAmount)) ? Number(pt.pvAmount) : 0,
    evAmount: Number.isFinite(Number(pt.evAmount)) ? Number(pt.evAmount) : 0,
    acAmount:
      pt.acAmount !== undefined && Number.isFinite(Number(pt.acAmount)) ? Number(pt.acAmount) : undefined,
    spi: pt.spi !== undefined && Number.isFinite(Number(pt.spi)) ? Number(pt.spi) : undefined,
    cpi: pt.cpi !== undefined && Number.isFinite(Number(pt.cpi)) ? Number(pt.cpi) : undefined,
    sv: pt.sv !== undefined && Number.isFinite(Number(pt.sv)) ? Number(pt.sv) : undefined,
    cv: pt.cv !== undefined && Number.isFinite(Number(pt.cv)) ? Number(pt.cv) : undefined,
  }));

  // Format currency in Rials (ریال)
  const formatRial = (val: number) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return '۰ ریال';
    const inBillion = num / 1000000000;
    if (Math.abs(inBillion) >= 1) {
      return `${inBillion.toFixed(2)} میلیارد ریال`;
    }
    if (Math.abs(num) >= 1000000) {
      return `${(num / 1000000).toFixed(1)} میلیون ریال`;
    }
    return `${Math.round(num).toLocaleString('fa-IR')} ریال`;
  };

  // Custom tooltip for Persian display
  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const point = payload[0]?.payload as SCurveDataPoint;
      if (!point) return null;

      return (
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl shadow-xl border border-stone-200 dark:border-slate-800 text-xs space-y-2.5 font-['Vazirmatn'] min-w-[240px] z-50">
          <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-2">
            <span className="font-black text-stone-900 dark:text-white">{point.periodLabel}</span>
            <span className="text-[10px] text-stone-400 dir-ltr">{point.date}</span>
          </div>

          <div className="space-y-1.5 tabular-nums">
            {/* PV */}
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-bold">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                ارزش برنامه‌ای (PV):
              </span>
              <span className="font-black text-stone-800 dark:text-slate-200">
                {viewMode === 'PERCENTAGE' ? `${point.plannedPercent}٪` : formatRial(point.pvAmount)}
              </span>
            </div>

            {/* EV */}
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                ارزش حاصله (EV):
              </span>
              <span className="font-black text-stone-800 dark:text-slate-200">
                {viewMode === 'PERCENTAGE' ? `${point.actualPercent}٪` : formatRial(point.evAmount)}
              </span>
            </div>

            {/* AC */}
            {point.acAmount !== undefined && (
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-purple-600 dark:text-purple-400 font-bold">
                  <span className="w-2.5 h-2.5 rounded-full bg-purple-500" />
                  هزینه واقعی (AC):
                </span>
                <span className="font-black text-stone-800 dark:text-slate-200">
                  {viewMode === 'PERCENTAGE'
                    ? point.actualCostPercent !== undefined
                      ? `${point.actualCostPercent}٪`
                      : '-'
                    : formatRial(point.acAmount)}
                </span>
              </div>
            )}
          </div>

          {/* Indices in Tooltip */}
          {Number.isFinite(Number(point.spi)) && (
            <div className="pt-2 border-t border-stone-100 dark:border-slate-800 grid grid-cols-2 gap-2 text-[11px] tabular-nums">
              <div>
                <span className="text-stone-400 dark:text-slate-400 block text-[10px]">شاخص SPI:</span>
                <span className={`font-black ${Number(point.spi) >= 1 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                  {Number(point.spi).toFixed(2)}
                </span>
              </div>
              {Number.isFinite(Number(point.cpi)) && (
                <div>
                  <span className="text-stone-400 dark:text-slate-400 block text-[10px]">شاخص CPI:</span>
                  <span className={`font-black ${Number(point.cpi) >= 1 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {Number(point.cpi).toFixed(2)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      );
    }
    return null;
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 lg:p-8 border border-stone-200/80 dark:border-slate-800 shadow-sm space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-100 dark:border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-black text-stone-900 dark:text-white flex items-center gap-2">
              <TrendingUp size={22} className="text-amber-500" />
              نمودار منحنی پیشرفت تجمیعی (S-Curve)
            </h3>
            <span className="px-2.5 py-0.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[11px] font-black rounded-lg whitespace-nowrap shrink-0">
              Cumulative Data
            </span>
          </div>
          <p className="text-xs text-stone-500 dark:text-slate-400 mt-1">
            مقایسه داده‌های انباشته سه متغیر بنیادی PV (برنامه‌ای)، EV (ارزش کسب شده) و AC (هزینه واقعی از صورت‌وضعیت‌ها)
          </p>
        </div>

        {/* View Mode Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="bg-stone-100 dark:bg-slate-800 p-1 rounded-2xl flex items-center gap-1 border border-stone-200/60 dark:border-slate-700/60">
            <button
              onClick={() => setViewMode('PERCENTAGE')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'PERCENTAGE'
                  ? 'bg-amber-500 text-stone-950 shadow-sm'
                  : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              <Percent size={14} />
              درصد پیشرفت (٪)
            </button>
            <button
              onClick={() => setViewMode('AMOUNT')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'AMOUNT'
                  ? 'bg-amber-500 text-stone-950 shadow-sm'
                  : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              <DollarSign size={14} />
              مبالغ ریالی (ریال)
            </button>
          </div>

          <button
            onClick={() => setShowTable(!showTable)}
            className={`p-2 rounded-xl text-xs font-bold transition-all border ${
              showTable
                ? 'bg-stone-100 dark:bg-slate-800 text-stone-800 dark:text-white border-stone-300 dark:border-slate-700'
                : 'text-stone-400 hover:bg-stone-50 dark:hover:bg-slate-800 border-transparent'
            }`}
            title="نمایش / پنهان جدول داده‌ها"
          >
            <FileSpreadsheet size={18} />
          </button>
        </div>
      </div>

      {safeData.length === 0 ? (
        <div className="h-[260px] flex flex-col items-center justify-center text-center bg-stone-50 dark:bg-slate-800/40 rounded-2xl border border-dashed border-stone-300 dark:border-slate-700 p-6">
          <Info size={28} className="text-amber-500 mb-2" />
          <p className="text-sm font-black text-stone-700 dark:text-slate-200">
            داده‌ای برای ترسیم منحنی S-Curve وجود ندارد
          </p>
          <p className="text-xs text-stone-500 dark:text-slate-400 mt-1 max-w-md">
            برای محاسبه و نمایش خودکار منحنی تجمیعی، ابتدا فعالیت‌های WBS با تاریخ شروع/پایان معتبر یا گزارش‌های دوره‌ای پیشرفت را ثبت نمایید.
          </p>
        </div>
      ) : (
      <>
      {/* Chart Canvas */}
      <div className="h-[380px] w-full pt-2">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={safeData} margin={{ top: 10, right: 30, left: 20, bottom: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#88888820" />
            <XAxis
              dataKey="periodLabel"
              stroke="#88888880"
              fontSize={11}
              tickLine={false}
              axisLine={{ stroke: '#88888830' }}
            />
            <YAxis
              stroke="#88888880"
              fontSize={11}
              tickLine={false}
              axisLine={{ stroke: '#88888830' }}
              domain={viewMode === 'PERCENTAGE' ? [0, 100] : ['auto', 'auto']}
              tickFormatter={(v) => {
                const n = Number(v);
                if (!Number.isFinite(n)) return '0';
                return viewMode === 'PERCENTAGE' ? `${n}٪` : `${(n / 1000000000).toFixed(0)}B`;
              }}
            />
            <Tooltip content={<CustomTooltip />} />
            <Legend
              wrapperStyle={{ paddingTop: '16px', fontSize: '12px', fontWeight: 'bold' }}
              formatter={(value) => {
                if (value === 'plannedPercent' || value === 'pvAmount') return 'ارزش برنامه‌ای (PV)';
                if (value === 'actualPercent' || value === 'evAmount') return 'ارزش کسب شده (EV)';
                if (value === 'actualCostPercent' || value === 'acAmount') return 'هزینه واقعی (AC - صورت وضعیت‌ها)';
                return value;
              }}
            />

            {/* PV Line (Blue) */}
            <Line
              type="monotone"
              dataKey={viewMode === 'PERCENTAGE' ? 'plannedPercent' : 'pvAmount'}
              stroke="#3b82f6"
              strokeWidth={3.5}
              dot={{ r: 4, fill: '#3b82f6', strokeWidth: 2, stroke: '#fff' }}
              activeDot={{ r: 7, strokeWidth: 0 }}
              name={viewMode === 'PERCENTAGE' ? 'plannedPercent' : 'pvAmount'}
            />

            {/* EV Line (Emerald) */}
            <Line
              type="monotone"
              dataKey={viewMode === 'PERCENTAGE' ? 'actualPercent' : 'evAmount'}
              stroke="#10b981"
              strokeWidth={3.5}
              dot={{ r: 4, fill: '#10b981', strokeWidth: 2, stroke: '#fff' }}
              activeDot={{ r: 7, strokeWidth: 0 }}
              name={viewMode === 'PERCENTAGE' ? 'actualPercent' : 'evAmount'}
            />

            {/* AC Line (Purple) */}
            <Line
              type="monotone"
              dataKey={viewMode === 'PERCENTAGE' ? 'actualCostPercent' : 'acAmount'}
              stroke="#8b5cf6"
              strokeWidth={3}
              strokeDasharray="4 4"
              dot={{ r: 4, fill: '#8b5cf6', strokeWidth: 2, stroke: '#fff' }}
              activeDot={{ r: 7, strokeWidth: 0 }}
              name={viewMode === 'PERCENTAGE' ? 'actualCostPercent' : 'acAmount'}
              connectNulls={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* S-Curve Data Table */}
      {showTable && (
        <div className="mt-6 pt-4 border-t border-stone-100 dark:border-slate-800">
          <h4 className="text-xs font-black text-stone-700 dark:text-slate-300 mb-3 flex items-center gap-2">
            <BarChart3 size={15} className="text-amber-500" />
            جدول انباشتگی داده‌های ادواری (Cumulative Periodic Breakdown)
          </h4>
          <div className="overflow-x-auto rounded-2xl border border-stone-200/80 dark:border-slate-800">
            <table className="w-full text-right text-xs">
              <thead className="bg-stone-50 dark:bg-slate-800/60 text-stone-500 dark:text-slate-400 font-black border-b border-stone-200/80 dark:border-slate-800">
                <tr>
                  <th className="p-3.5">دوره زمانی</th>
                  <th className="p-3.5 text-center">تاریخ</th>
                  <th className="p-3.5 text-center text-blue-600 dark:text-blue-400">PV انباشته (%)</th>
                  <th className="p-3.5 text-center text-emerald-600 dark:text-emerald-400">EV انباشته (%)</th>
                  <th className="p-3.5 text-center text-purple-600 dark:text-purple-400">AC انباشته (%)</th>
                  <th className="p-3.5 text-center">شاخص SPI</th>
                  <th className="p-3.5 text-center">شاخص CPI</th>
                  <th className="p-3.5 text-center">انحراف SV (ریال)</th>
                  <th className="p-3.5 text-center">انحراف CV (ریال)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-slate-800 tabular-nums">
                {safeData.map((pt, idx) => (
                  <tr key={idx} className="hover:bg-stone-50/60 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="p-3.5 font-bold text-stone-800 dark:text-white">{pt.periodLabel}</td>
                    <td className="p-3.5 text-center text-stone-500 dark:text-slate-400 dir-ltr">{pt.date}</td>
                    <td className="p-3.5 text-center font-black text-blue-600 dark:text-blue-400">{pt.plannedPercent}٪</td>
                    <td className="p-3.5 text-center font-black text-emerald-600 dark:text-emerald-400">{pt.actualPercent}٪</td>
                    <td className="p-3.5 text-center font-black text-purple-600 dark:text-purple-400">
                      {pt.actualCostPercent !== undefined ? `${pt.actualCostPercent}٪` : '-'}
                    </td>
                    <td className="p-3.5 text-center font-bold">
                      {Number.isFinite(Number(pt.spi)) ? (
                        <span className={Number(pt.spi) >= 1 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                          {Number(pt.spi).toFixed(2)}
                        </span>
                      ) : (
                        <span className="text-stone-400 dark:text-slate-500">-</span>
                      )}
                    </td>
                    <td className="p-3.5 text-center font-bold">
                      {Number.isFinite(Number(pt.cpi)) ? (
                        <span className={Number(pt.cpi) >= 1 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                          {Number(pt.cpi).toFixed(2)}
                        </span>
                      ) : (
                        <span className="text-stone-400 dark:text-slate-500">-</span>
                      )}
                    </td>
                    <td className="p-3.5 text-center font-bold dir-ltr">
                      {pt.sv !== undefined ? (
                        <span className={pt.sv >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                          {formatRial(pt.sv)}
                        </span>
                      ) : (
                        <span className="text-stone-400 dark:text-slate-500">-</span>
                      )}
                    </td>
                    <td className="p-3.5 text-center font-bold dir-ltr">
                      {pt.cv !== undefined ? (
                        <span className={pt.cv >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                          {formatRial(pt.cv)}
                        </span>
                      ) : (
                        <span className="text-stone-400 dark:text-slate-500">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}
