import React from "react";
import { Statement } from "../../../../types";
import {
  extractNormalizedChapterCode,
  resolveContractItemMultipliers,
  resolveDisciplineChapterTitle,
} from "../../../../services/financialCalculationEngine";

interface Props {
  statement: Statement;
  currentProject: any;
  getStatementItems: (statement: Statement) => any[];
  renderStatementReportHeader: (title: string, stmt: Statement) => React.ReactNode;
  cbsNodes?: any[];
}

const resolveRowItemType = (
  code: string,
  explicitType?: string,
  desc?: string,
  indepCoef?: number,
): "NORMAL" | "STARRED" | "INVOICE" => {
  const exp = String(explicitType || "").toUpperCase();
  if (exp === "STARRED") return "STARRED";
  if (exp === "INVOICE" || exp === "NEW") return "INVOICE";
  if (code && code.includes("*")) return "STARRED";
  const d = String(desc || "").toLowerCase();
  if (d.includes("ستاره") || d.includes("starred") || d.includes("قیمت توافقی")) return "STARRED";
  if (d.includes("فاکتور") || d.includes("invoice") || d.includes("قیمت جدید")) return "INVOICE";
  if (indepCoef && indepCoef !== 1 && indepCoef > 0) return "STARRED";
  return "NORMAL";
};

export const StatementFinancialChaptersReport: React.FC<Props> = ({
  statement,
  currentProject,
  getStatementItems,
  renderStatementReportHeader,
  cbsNodes,
}) => {
  const items = getStatementItems(statement);

  const getUnifiedPlId = (plId: string | undefined) => {
    const rawId = plId || "default";
    if (
      rawId === "default" &&
      currentProject?.priceLists &&
      currentProject.priceLists.length === 1
    ) {
      return currentProject.priceLists[0].id;
    }
    return rawId;
  };

  const groupedItems: { [plId: string]: typeof items } = {};
  items.forEach((row) => {
    const plId = getUnifiedPlId(row.priceListId);
    if (!groupedItems[plId]) {
      groupedItems[plId] = [];
    }
    groupedItems[plId].push(row);
  });

  const plKeys = Object.keys(groupedItems);

  const getPlTitle = (plId: string) => {
    if (plId && plId !== "default") {
      const found = currentProject?.priceLists?.find((pl: any) => pl.id === plId);
      if (found) return `${found.title} (${found.year || ""})`;
    }
    if (currentProject?.priceLists && currentProject.priceLists.length > 0) {
      return currentProject.priceLists
        .map((pl: any) => `${pl.title} (${pl.year || ""})`)
        .join(" و ");
    }
    return "فهرست بهای عمومی / پیش‌فرض";
  };

  let grandTotalContractorRaw = 0;
  let grandTotalContractorCoeff = 0;
  let grandTotalConsultantRaw = 0;
  let grandTotalConsultantCoeff = 0;
  let grandTotalEmployerRaw = 0;
  let grandTotalEmployerCoeff = 0;
  let grandTotalEffectiveRaw = 0;
  let grandTotalEffectiveCoeff = 0;

  return (
    <div className="space-y-8 p-1 text-right" dir="rtl">
      {renderStatementReportHeader(
        "گزارش خلاصه مالی فصول صورت‌وضعیت (تفکیک ارکان و ضرایب)",
        statement,
      )}

      {plKeys.map((plKey) => {
        const groupItems = groupedItems[plKey];
        const plTitle = getPlTitle(plKey);

        const chapterMap = new Map<
          string,
          {
            raw: number;
            coeff: number;
            contractorRaw: number;
            contractorCoeff: number;
            consultantRaw: number;
            consultantCoeff: number;
            employerRaw: number;
            employerCoeff: number;
            sampleDescriptions: string[];
          }
        >();

        groupItems.forEach((it) => {
          const chapter = extractNormalizedChapterCode(it.code) || "00";
          const isHeld = Boolean(it.isHeldForUnapprovedNewPrice);
          const resolvedType = resolveRowItemType(
            it.code,
            it.itemType,
            it.desc,
            it.independentCoefficient,
          );
          const fallbackMult = resolveContractItemMultipliers(
            currentProject,
            it.code,
            resolvedType,
            Number(it.independentCoefficient || 1),
            {
              isUnbudgetedBasePriceListItem: Boolean(it.isUnbudgetedBaseItem),
              priceListId: plKey,
              cbsNodeId: (it as any).cbsNodeId,
              cbsNodes,
            },
          ).total;

          const raw = isHeld ? 0 : Number(it.rawAmnt || 0);
          const coeff = isHeld
            ? 0
            : it.coeffAmnt !== undefined
              ? Number(it.coeffAmnt)
              : raw * fallbackMult;

          const cRaw = isHeld
            ? 0
            : it.contractorRawAmnt !== undefined
              ? Number(it.contractorRawAmnt)
              : raw;
          const cCoeff = isHeld
            ? 0
            : it.contractorCoeffAmnt !== undefined
              ? Number(it.contractorCoeffAmnt)
              : cRaw * fallbackMult;

          const consRaw = isHeld
            ? 0
            : it.consultantRawAmnt !== undefined
              ? Number(it.consultantRawAmnt)
              : raw;
          const consCoeff = isHeld
            ? 0
            : it.consultantCoeffAmnt !== undefined
              ? Number(it.consultantCoeffAmnt)
              : consRaw * fallbackMult;

          const empRaw = isHeld
            ? 0
            : it.employerRawAmnt !== undefined
              ? Number(it.employerRawAmnt)
              : raw;
          const empCoeff = isHeld
            ? 0
            : it.employerCoeffAmnt !== undefined
              ? Number(it.employerCoeffAmnt)
              : empRaw * fallbackMult;

          if (!chapterMap.has(chapter)) {
            chapterMap.set(chapter, {
              raw: 0,
              coeff: 0,
              contractorRaw: 0,
              contractorCoeff: 0,
              consultantRaw: 0,
              consultantCoeff: 0,
              employerRaw: 0,
              employerCoeff: 0,
              sampleDescriptions: [],
            });
          }
          const acc = chapterMap.get(chapter)!;
          acc.raw += raw;
          acc.coeff += coeff;
          acc.contractorRaw += cRaw;
          acc.contractorCoeff += cCoeff;
          acc.consultantRaw += consRaw;
          acc.consultantCoeff += consCoeff;
          acc.employerRaw += empRaw;
          acc.employerCoeff += empCoeff;
          if (it.desc) acc.sampleDescriptions.push(String(it.desc));
        });

        const sortedChapters = Array.from(chapterMap.entries()).sort((a, b) =>
          a[0].localeCompare(b[0]),
        );

        const totalRaw = sortedChapters.reduce((sum, [, t]) => sum + t.raw, 0);
        const totalCoeff = sortedChapters.reduce((sum, [, t]) => sum + t.coeff, 0);
        const totalContractorRaw = sortedChapters.reduce((sum, [, t]) => sum + t.contractorRaw, 0);
        const totalContractorCoeff = sortedChapters.reduce((sum, [, t]) => sum + t.contractorCoeff, 0);
        const totalConsultantRaw = sortedChapters.reduce((sum, [, t]) => sum + t.consultantRaw, 0);
        const totalConsultantCoeff = sortedChapters.reduce((sum, [, t]) => sum + t.consultantCoeff, 0);
        const totalEmployerRaw = sortedChapters.reduce((sum, [, t]) => sum + t.employerRaw, 0);
        const totalEmployerCoeff = sortedChapters.reduce((sum, [, t]) => sum + t.employerCoeff, 0);

        grandTotalEffectiveRaw += totalRaw;
        grandTotalEffectiveCoeff += totalCoeff;
        grandTotalContractorRaw += totalContractorRaw;
        grandTotalContractorCoeff += totalContractorCoeff;
        grandTotalConsultantRaw += totalConsultantRaw;
        grandTotalConsultantCoeff += totalConsultantCoeff;
        grandTotalEmployerRaw += totalEmployerRaw;
        grandTotalEmployerCoeff += totalEmployerCoeff;

        return (
          <div key={plKey} className="space-y-10">
            <div className="border border-stone-300 rounded-2xl overflow-hidden shadow-sm bg-white">
              <div className="bg-stone-100 p-3.5 font-black text-xs text-stone-800 border-b border-stone-300 flex justify-between items-center">
                <span>📋 خلاصه مالی فصول فهرست بها: {plTitle} (جدول تجمیعی فصول ۳ جانبه)</span>
                <span className="text-stone-500 font-bold">
                  تعداد فصول: {sortedChapters.length.toLocaleString("fa-IR")}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs text-stone-900">
                  <thead>
                    <tr className="bg-stone-200/90 text-stone-800 font-bold border-b border-stone-300 text-[11px]">
                      <th className="p-2.5 w-12 text-center border-l border-stone-300" rowSpan={2}>فصل</th>
                      <th className="p-2.5 text-right border-l border-stone-300" rowSpan={2}>شرح فصل فهرست‌بها</th>
                      <th className="p-2 text-center border-l border-stone-300 bg-amber-50" colSpan={2}>ادعای پیمانکار (ریال)</th>
                      <th className="p-2 text-center border-l border-stone-300 bg-blue-50" colSpan={2}>رسیدگی مشاور (ریال)</th>
                      <th className="p-2 text-center border-l border-stone-300 bg-purple-50" colSpan={2}>ابلاغ کارفرما (ریال)</th>
                      <th className="p-2.5 w-36 text-center bg-emerald-50 text-emerald-900 font-black" rowSpan={2}>مبلغ ملاک عمل نهایی</th>
                    </tr>
                    <tr className="bg-stone-100 text-[10px] font-bold text-stone-600 border-b border-stone-300">
                      <th className="p-1.5 text-center border-l border-stone-300 bg-amber-50/60">مبلغ خام</th>
                      <th className="p-1.5 text-center border-l border-stone-300 bg-amber-50/60">مبلغ با ضرایب</th>
                      <th className="p-1.5 text-center border-l border-stone-300 bg-blue-50/60">مبلغ خام</th>
                      <th className="p-1.5 text-center border-l border-stone-300 bg-blue-50/60">مبلغ با ضرایب</th>
                      <th className="p-1.5 text-center border-l border-stone-300 bg-purple-50/60">مبلغ خام</th>
                      <th className="p-1.5 text-center border-l border-stone-300 bg-purple-50/60">مبلغ با ضرایب</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200">
                    {sortedChapters.map(([chapter, totals]) => (
                      <tr key={chapter} className="hover:bg-[#faf8f4]/60 transition-colors">
                        <td className="p-2.5 text-center border-l border-stone-200 font-black font-mono">
                          {chapter}
                        </td>
                        <td className="p-2.5 text-right border-l border-stone-200 font-bold text-stone-800">
                          {resolveDisciplineChapterTitle(chapter, {
                            priceListId: plKey,
                            priceListTitle: plTitle,
                            project: currentProject,
                            sampleDescriptions: totals.sampleDescriptions,
                          })}
                        </td>
                        <td className="p-2 text-center border-l border-stone-200 font-mono text-[11px] bg-amber-50/20">
                          {Math.round(totals.contractorRaw).toLocaleString("fa-IR")}
                        </td>
                        <td className="p-2 text-center border-l border-stone-200 font-mono font-bold text-[11px] text-amber-900 bg-amber-50/30">
                          {Math.round(totals.contractorCoeff).toLocaleString("fa-IR")}
                        </td>
                        <td className="p-2 text-center border-l border-stone-200 font-mono text-[11px] bg-blue-50/20">
                          {Math.round(totals.consultantRaw).toLocaleString("fa-IR")}
                        </td>
                        <td className="p-2 text-center border-l border-stone-200 font-mono font-bold text-[11px] text-blue-900 bg-blue-50/30">
                          {Math.round(totals.consultantCoeff).toLocaleString("fa-IR")}
                        </td>
                        <td className="p-2 text-center border-l border-stone-200 font-mono text-[11px] bg-purple-50/20">
                          {Math.round(totals.employerRaw).toLocaleString("fa-IR")}
                        </td>
                        <td className="p-2 text-center border-l border-stone-200 font-mono font-bold text-[11px] text-purple-900 bg-purple-50/30">
                          {Math.round(totals.employerCoeff).toLocaleString("fa-IR")}
                        </td>
                        <td className="p-2 text-center font-mono font-black text-[11px] text-emerald-700 bg-emerald-50/40">
                          {Math.round(totals.coeff).toLocaleString("fa-IR")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-stone-100 font-black text-stone-900 border-t-2 border-stone-400">
                      <td colSpan={2} className="p-3 border-l border-stone-300 text-left">
                        جمع کل فصول این فهرست بها:
                      </td>
                      <td className="p-3 text-center border-l border-stone-300 font-mono text-[11px] bg-amber-50/60">
                        {Math.round(totalContractorRaw).toLocaleString("fa-IR")}
                      </td>
                      <td className="p-3 text-center border-l border-stone-300 font-mono text-[11px] text-amber-900 bg-amber-100/70">
                        {Math.round(totalContractorCoeff).toLocaleString("fa-IR")}
                      </td>
                      <td className="p-3 text-center border-l border-stone-300 font-mono text-[11px] bg-blue-50/60">
                        {Math.round(totalConsultantRaw).toLocaleString("fa-IR")}
                      </td>
                      <td className="p-3 text-center border-l border-stone-300 font-mono text-[11px] text-blue-900 bg-blue-100/70">
                        {Math.round(totalConsultantCoeff).toLocaleString("fa-IR")}
                      </td>
                      <td className="p-3 text-center border-l border-stone-300 font-mono text-[11px] bg-purple-50/60">
                        {Math.round(totalEmployerRaw).toLocaleString("fa-IR")}
                      </td>
                      <td className="p-3 text-center border-l border-stone-300 font-mono text-[11px] text-purple-900 bg-purple-100/70">
                        {Math.round(totalEmployerCoeff).toLocaleString("fa-IR")}
                      </td>
                      <td className="p-3 text-center font-mono font-black text-emerald-700 bg-emerald-100/80">
                        {Math.round(totalCoeff).toLocaleString("fa-IR")}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        );
      })}

      {/* Grand Total Multi-party Comparison Summary Panel */}
      <div className="border border-stone-400 bg-stone-900 text-white rounded-2xl overflow-hidden p-6 shadow-md text-xs font-black leading-relaxed mt-8">
        <h4 className="text-sm border-b border-stone-800 pb-2 mb-4 text-emerald-400 font-black flex items-center gap-2">
          <span>📊</span>
          <span>خلاصه کل نهایی کارکرد مالی فصول صورت‌وضعیت به تفکیک ارکان پیمان</span>
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-stone-800/90 p-4 rounded-xl border border-amber-500/40">
            <div className="text-amber-400 font-black text-xs mb-2">ادعای کل پیمانکار</div>
            <div className="text-stone-300 text-[11px] mb-1">
              مجموع خام: <span className="font-mono text-white">{Math.round(grandTotalContractorRaw).toLocaleString("fa-IR")}</span> ریال
            </div>
            <div className="text-stone-300 text-[11px]">
              مجموع با ضرایب: <span className="font-mono text-amber-400 text-sm font-black">{Math.round(grandTotalContractorCoeff).toLocaleString("fa-IR")}</span> ریال
            </div>
          </div>

          <div className="bg-stone-800/90 p-4 rounded-xl border border-blue-500/40">
            <div className="text-blue-400 font-black text-xs mb-2">رسیدگی کل مشاور</div>
            <div className="text-stone-300 text-[11px] mb-1">
              مجموع خام: <span className="font-mono text-white">{Math.round(grandTotalConsultantRaw).toLocaleString("fa-IR")}</span> ریال
            </div>
            <div className="text-stone-300 text-[11px]">
              مجموع با ضرایب: <span className="font-mono text-blue-400 text-sm font-black">{Math.round(grandTotalConsultantCoeff).toLocaleString("fa-IR")}</span> ریال
            </div>
          </div>

          <div className="bg-stone-800/90 p-4 rounded-xl border border-purple-500/40">
            <div className="text-purple-400 font-black text-xs mb-2">تایید و ابلاغ کل کارفرما</div>
            <div className="text-stone-300 text-[11px] mb-1">
              مجموع خام: <span className="font-mono text-white">{Math.round(grandTotalEmployerRaw).toLocaleString("fa-IR")}</span> ریال
            </div>
            <div className="text-stone-300 text-[11px]">
              مجموع با ضرایب: <span className="font-mono text-purple-400 text-sm font-black">{Math.round(grandTotalEmployerCoeff).toLocaleString("fa-IR")}</span> ریال
            </div>
          </div>

          <div className="bg-stone-800/90 p-4 rounded-xl border border-emerald-500/50">
            <div className="text-emerald-400 font-black text-xs mb-2">ملاک عمل نهایی</div>
            <div className="text-stone-300 text-[11px] mb-1">
              مجموع خام: <span className="font-mono text-white">{Math.round(grandTotalEffectiveRaw).toLocaleString("fa-IR")}</span> ریال
            </div>
            <div className="text-stone-300 text-[11px]">
              مجموع با ضرایب: <span className="font-mono text-emerald-400 text-sm font-black">{Math.round(grandTotalEffectiveCoeff).toLocaleString("fa-IR")}</span> ریال
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
