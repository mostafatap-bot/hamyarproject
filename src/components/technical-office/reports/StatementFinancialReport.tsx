import React from "react";
import { Statement } from "../../../../types";
import {
  computeStatementCustomLines,
  computeStatementMaterialsOnSiteAmount,
  computeStatementStatutoryBreakdown,
  extractNormalizedChapterCode,
  normalizeChapterRef,
  resolveContractItemMultipliers,
  resolveDisciplineChapterTitle,
} from "../../../../services/financialCalculationEngine";

interface Props {
  statement: Statement;
  currentProject: any;
  getStatementItems: (statement: Statement) => any[];
  getStmtFinancialBreakdown?: (stmt: Statement) => any;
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

export const StatementFinancialReport: React.FC<Props> = ({
  statement,
  currentProject,
  getStatementItems,
  getStmtFinancialBreakdown,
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
  let totalHeldNewPriceCount = 0;
  let totalHeldNewPriceCoeff = 0;

  return (
    <div className="space-y-8 p-1 text-right" dir="rtl">
      {renderStatementReportHeader(
        "گزارش خلاصه مالی صورت‌وضعیت (ریز محاسبات اقلام و ضرایب به تفکیک فصول)",
        statement,
      )}

      {plKeys.map((plKey) => {
        const groupItems = groupedItems[plKey];
        const plTitle = getPlTitle(plKey);

        type AggregatedChapterRow = {
          code: string;
          desc: string;
          unit: string;
          unitPrice: number;
          qty: number;
          contractorQty: number;
          consultantQty: number;
          employerQty: number;
          rawAmnt: number;
          coeffAmnt: number;
          contractorRawAmnt: number;
          contractorCoeffAmnt: number;
          consultantRawAmnt: number;
          consultantCoeffAmnt: number;
          employerRawAmnt: number;
          employerCoeffAmnt: number;
          itemType: "NORMAL" | "STARRED" | "INVOICE";
          independentCoefficient: number;
          isUnbudgetedBaseItem: boolean;
          isHeldForUnapprovedNewPrice: boolean;
          heldCoeffAmnt: number;
        };

        const chapterItemsByCode = new Map<string, Map<string, AggregatedChapterRow>>();

        groupItems.forEach((it) => {
          const chapter = extractNormalizedChapterCode(it.code) || "00";
          if (!chapterItemsByCode.has(chapter)) {
            chapterItemsByCode.set(chapter, new Map());
          }
          const codeMap = chapterItemsByCode.get(chapter)!;

          const cQty = it.contractorQty !== undefined ? Number(it.contractorQty) : Number(it.qty || 0);
          const consQty = it.consultantQty !== undefined ? Number(it.consultantQty) : cQty;
          const empQty = it.employerQty !== undefined ? Number(it.employerQty) : consQty;
          const effQty = it.qty !== undefined ? Number(it.qty) : empQty;
          const isHeld = Boolean(it.isHeldForUnapprovedNewPrice);
          const heldCoeff = Number(it.heldCoeffAmnt || 0);
          const up =
            Number(it.unitPrice || 0) ||
            (effQty > 0 && it.rawAmnt ? Math.round(Number(it.rawAmnt) / effQty) : 0);
          const resolvedType = resolveRowItemType(
            it.code,
            it.itemType,
            it.desc,
            it.independentCoefficient,
          );
          const indepCoef = Number(it.independentCoefficient || 1);
          const isUnbudgeted = Boolean(it.isUnbudgetedBaseItem);

          const fallbackMult = resolveContractItemMultipliers(
            currentProject,
            it.code,
            resolvedType,
            indepCoef,
            {
              isUnbudgetedBasePriceListItem: isUnbudgeted,
              priceListId: plKey,
              cbsNodeId: (it as any).cbsNodeId,
              cbsNodes,
            },
          ).total;

          const rawAmnt = isHeld
            ? 0
            : it.rawAmnt !== undefined
              ? Number(it.rawAmnt)
              : effQty * up;
          const coeffAmnt = isHeld
            ? 0
            : it.coeffAmnt !== undefined
              ? Number(it.coeffAmnt)
              : rawAmnt * fallbackMult;

          const cRaw = isHeld
            ? 0
            : it.contractorRawAmnt !== undefined
              ? Number(it.contractorRawAmnt)
              : cQty * up;
          const cCoeff = isHeld
            ? 0
            : it.contractorCoeffAmnt !== undefined
              ? Number(it.contractorCoeffAmnt)
              : cRaw * fallbackMult;

          const consRaw = isHeld
            ? 0
            : it.consultantRawAmnt !== undefined
              ? Number(it.consultantRawAmnt)
              : consQty * up;
          const consCoeff = isHeld
            ? 0
            : it.consultantCoeffAmnt !== undefined
              ? Number(it.consultantCoeffAmnt)
              : consRaw * fallbackMult;

          const empRaw = isHeld
            ? 0
            : it.employerRawAmnt !== undefined
              ? Number(it.employerRawAmnt)
              : empQty * up;
          const empCoeff = isHeld
            ? 0
            : it.employerCoeffAmnt !== undefined
              ? Number(it.employerCoeffAmnt)
              : empRaw * fallbackMult;

          if (codeMap.has(it.code)) {
            const exist = codeMap.get(it.code)!;
            exist.qty += effQty;
            exist.contractorQty += cQty;
            exist.consultantQty += consQty;
            exist.employerQty += empQty;
            exist.rawAmnt += rawAmnt;
            exist.coeffAmnt += coeffAmnt;
            exist.contractorRawAmnt += cRaw;
            exist.contractorCoeffAmnt += cCoeff;
            exist.consultantRawAmnt += consRaw;
            exist.consultantCoeffAmnt += consCoeff;
            exist.employerRawAmnt += empRaw;
            exist.employerCoeffAmnt += empCoeff;
            exist.heldCoeffAmnt += heldCoeff;
            if (isHeld) exist.isHeldForUnapprovedNewPrice = true;
            if (!exist.unitPrice && up > 0) exist.unitPrice = up;
            if (exist.itemType === "NORMAL" && resolvedType !== "NORMAL") {
              exist.itemType = resolvedType;
            }
          } else {
            codeMap.set(it.code, {
              code: it.code,
              desc: it.desc,
              unit: it.unit || "",
              unitPrice: up,
              qty: effQty,
              contractorQty: cQty,
              consultantQty: consQty,
              employerQty: empQty,
              rawAmnt,
              coeffAmnt,
              contractorRawAmnt: cRaw,
              contractorCoeffAmnt: cCoeff,
              consultantRawAmnt: consRaw,
              consultantCoeffAmnt: consCoeff,
              employerRawAmnt: empRaw,
              employerCoeffAmnt: empCoeff,
              itemType: resolvedType,
              independentCoefficient: indepCoef,
              isUnbudgetedBaseItem: isUnbudgeted,
              isHeldForUnapprovedNewPrice: isHeld,
              heldCoeffAmnt: heldCoeff,
            });
          }
        });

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
            items: AggregatedChapterRow[];
          }
        >();

        chapterItemsByCode.forEach((codeMap, chapter) => {
          let chapterRaw = 0;
          let chapterCoeffSum = 0;
          let chapterContractorRaw = 0;
          let chapterContractorCoeff = 0;
          let chapterConsultantRaw = 0;
          let chapterConsultantCoeff = 0;
          let chapterEmployerRaw = 0;
          let chapterEmployerCoeff = 0;

          const aggregatedItems = Array.from(codeMap.values()).map((row) => {
            chapterRaw += row.rawAmnt;
            chapterCoeffSum += row.coeffAmnt;
            chapterContractorRaw += row.contractorRawAmnt;
            chapterContractorCoeff += row.contractorCoeffAmnt;
            chapterConsultantRaw += row.consultantRawAmnt;
            chapterConsultantCoeff += row.consultantCoeffAmnt;
            chapterEmployerRaw += row.employerRawAmnt;
            chapterEmployerCoeff += row.employerCoeffAmnt;
            if (row.isHeldForUnapprovedNewPrice) {
              totalHeldNewPriceCount += 1;
              totalHeldNewPriceCoeff += row.heldCoeffAmnt;
            }
            return row;
          });

          chapterMap.set(chapter, {
            raw: chapterRaw,
            coeff: chapterCoeffSum,
            contractorRaw: chapterContractorRaw,
            contractorCoeff: chapterContractorCoeff,
            consultantRaw: chapterConsultantRaw,
            consultantCoeff: chapterConsultantCoeff,
            employerRaw: chapterEmployerRaw,
            employerCoeff: chapterEmployerCoeff,
            items: aggregatedItems,
          });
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
            <div className="bg-stone-100 p-3.5 rounded-2xl font-black text-xs text-stone-800 border border-stone-300 flex justify-between items-center">
              <span>📋 فهرست بهای مبنا: {plTitle}</span>
              <span className="text-stone-500 font-bold">
                تعداد فصول دارای کارکرد: {sortedChapters.length.toLocaleString("fa-IR")}
              </span>
            </div>

            <div className="space-y-8">
              {sortedChapters.map(([chapter, totals]) => {
                const chapterTitle = resolveDisciplineChapterTitle(chapter, {
                  priceListId: plKey,
                  priceListTitle: plTitle,
                  project: currentProject,
                  sampleDescriptions: totals.items.map((it) => it.desc),
                });

                const sampleCode = `${chapter}0101`;
                const multInfo = resolveContractItemMultipliers(
                  currentProject,
                  sampleCode,
                  "NORMAL",
                  undefined,
                  { priceListId: plKey, cbsNodes },
                );

                const c: any = currentProject?.coefficients || {};
                const regional = Number(c.regional || 1);
                const overhead = Number(c.overhead || 1);
                const contractor = Number(c.contractor || 1);
                const equipment = Number(c.equipment || 1);
                const others = Number(c.others || 1);
                const chapterCoeff = multInfo.chapter;
                const totalCoeffMultiplier = multInfo.total;

                const activeCoeffs: { name: string; value: number }[] = [];
                if (regional && regional !== 1) activeCoeffs.push({ name: "منطقه", value: regional });
                if (overhead && overhead !== 1) activeCoeffs.push({ name: "بالاسری", value: overhead });
                if (contractor && contractor !== 1) activeCoeffs.push({ name: "پیشنهادی پیمانکار", value: contractor });
                if (equipment && equipment !== 1) activeCoeffs.push({ name: "تجهیز کارگاه", value: equipment });
                if (others && others !== 1) activeCoeffs.push({ name: "سایر", value: others });

                c.generalCoefficients?.forEach((gc: any) => {
                  const val = Number(gc?.value);
                  if (Number.isFinite(val) && val > 0 && val !== 1) {
                    activeCoeffs.push({ name: gc.name || "ضریب عمومی", value: val });
                  }
                });

                if (chapterCoeff && chapterCoeff !== 1) {
                  activeCoeffs.push({
                    name: `ضریب فصل ${normalizeChapterRef(chapter) || chapter}`,
                    value: chapterCoeff,
                  });
                }

                return (
                  <div
                    key={chapter}
                    className="border border-stone-300 rounded-2xl overflow-hidden shadow-sm bg-white"
                  >
                    <div className="bg-stone-800 text-white p-3 font-bold text-xs flex justify-between items-center">
                      <span>📋 فصل {chapter}: {chapterTitle}</span>
                      <span className="font-mono text-[10px] bg-stone-700 px-3 py-1 rounded-md">
                        تعداد ردیف‌ها: {totals.items.length.toLocaleString("fa-IR")}
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-xs text-stone-900">
                        <thead>
                          <tr className="bg-stone-100 text-stone-800 font-bold border-b border-stone-300 text-[11px]">
                            <th className="p-2 w-8 text-center border-l border-stone-300">ردیف</th>
                            <th className="p-2 w-24 text-center border-l border-stone-300">کد آیتم</th>
                            <th className="p-2 text-right border-l border-stone-300">شرح عملیات کارهای انجام شده</th>
                            <th className="p-2 w-14 text-center border-l border-stone-300">واحد</th>
                            <th className="p-2 w-24 text-center border-l border-stone-300">بهای واحد (ریال)</th>
                            <th className="p-2 w-28 text-center border-l border-stone-300 bg-amber-50 text-amber-900">مقدار ادعایی پیمانکار</th>
                            <th className="p-2 w-28 text-center border-l border-stone-300 bg-blue-50 text-blue-900">مقدار رسیدگی مشاور</th>
                            <th className="p-2 w-28 text-center border-l border-stone-300 bg-purple-50 text-purple-900">مقدار تایید کارفرما</th>
                            <th className="p-2 w-28 text-center bg-emerald-50 text-emerald-900 font-black">مقدار ملاک عمل</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200">
                          {totals.items.map((row, idx) => (
                            <tr
                              key={idx}
                              className={`transition-colors ${
                                row.isHeldForUnapprovedNewPrice
                                  ? "bg-rose-50/40 text-stone-500"
                                  : "hover:bg-[#faf8f4]/60"
                              }`}
                            >
                              <td className="p-2 text-center border-l border-stone-200 font-mono text-[10px]">
                                {(idx + 1).toLocaleString("fa-IR")}
                              </td>
                              <td className="p-2 text-center font-mono font-bold text-stone-900 border-l border-stone-200">
                                <div>{row.code}</div>
                                {row.itemType === "STARRED" && (
                                  <span className="inline-block mt-0.5 text-[8.5px] bg-amber-100 text-amber-900 px-1 py-0.2 rounded font-sans font-black border border-amber-300">
                                    ستاره‌دار
                                  </span>
                                )}
                                {row.itemType === "INVOICE" && (
                                  <span className="inline-block mt-0.5 text-[8.5px] bg-purple-100 text-purple-900 px-1 py-0.2 rounded font-sans font-black border border-purple-300">
                                    فاکتوری
                                  </span>
                                )}
                                {row.isHeldForUnapprovedNewPrice && (
                                  <span className="inline-block mt-0.5 text-[8.5px] bg-rose-100 text-rose-800 px-1 py-0.2 rounded font-sans font-black border border-rose-300">
                                    تعلیق قیمت جدید
                                  </span>
                                )}
                              </td>
                              <td className="p-2 text-right border-l border-stone-200 font-medium">
                                {row.desc}
                              </td>
                              <td className="p-2 text-center border-l border-stone-200 text-stone-600">
                                {row.unit || "---"}
                              </td>
                              <td className="p-2 text-center border-l border-stone-200 font-mono text-stone-800 font-bold">
                                {Math.round(row.unitPrice).toLocaleString("fa-IR")}
                              </td>
                              <td className="p-2 text-center border-l border-stone-200 font-mono text-[11px] font-bold text-amber-900 bg-amber-50/20">
                                {row.contractorQty.toLocaleString("fa-IR")}
                              </td>
                              <td className="p-2 text-center border-l border-stone-200 font-mono text-[11px] font-bold text-blue-900 bg-blue-50/20">
                                {row.consultantQty.toLocaleString("fa-IR")}
                              </td>
                              <td className="p-2 text-center border-l border-stone-200 font-mono text-[11px] font-bold text-purple-900 bg-purple-50/20">
                                {row.employerQty.toLocaleString("fa-IR")}
                              </td>
                              <td className="p-2 text-center font-mono text-[11px] font-black text-emerald-900 bg-emerald-50/40">
                                {row.qty.toLocaleString("fa-IR")}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-stone-50 font-bold text-stone-800 border-t-2 border-stone-300 text-[11px]">
                            <td colSpan={5} className="p-2.5 border-l border-stone-300 text-left font-black">
                              مجموع بهای ناخالص قابل پرداخت (مبلغ خام فصل {chapter}):
                            </td>
                            <td className="p-2 text-center border-l border-stone-300 font-mono text-[11px] font-bold text-amber-900 bg-amber-100/50">
                              {Math.round(totals.contractorRaw).toLocaleString("fa-IR")} <span className="text-[9px] font-normal opacity-70">ریال</span>
                            </td>
                            <td className="p-2 text-center border-l border-stone-300 font-mono text-[11px] font-bold text-blue-900 bg-blue-100/50">
                              {Math.round(totals.consultantRaw).toLocaleString("fa-IR")} <span className="text-[9px] font-normal opacity-70">ریال</span>
                            </td>
                            <td className="p-2 text-center border-l border-stone-300 font-mono text-[11px] font-bold text-purple-900 bg-purple-100/50">
                              {Math.round(totals.employerRaw).toLocaleString("fa-IR")} <span className="text-[9px] font-normal opacity-70">ریال</span>
                            </td>
                            <td className="p-2 text-center font-mono text-[11px] font-black text-emerald-900 bg-emerald-100/60">
                              {Math.round(totals.raw).toLocaleString("fa-IR")} <span className="text-[9px] font-normal opacity-70">ریال</span>
                            </td>
                          </tr>

                          <tr className="bg-stone-100 font-black text-stone-900 border-t border-stone-300 text-[11px]">
                            <td colSpan={5} className="p-2.5 border-l border-stone-300 text-left">
                              مجموع مبالغ نهایی قابل پرداخت با ضرایب فصل {chapter}:
                            </td>
                            <td className="p-2 text-center border-l border-stone-300 font-mono text-[11px] font-black text-amber-950 bg-amber-100/80">
                              {Math.round(totals.contractorCoeff).toLocaleString("fa-IR")} <span className="text-[9px] font-normal opacity-70">ریال</span>
                            </td>
                            <td className="p-2 text-center border-l border-stone-300 font-mono text-[11px] font-black text-blue-950 bg-blue-100/80">
                              {Math.round(totals.consultantCoeff).toLocaleString("fa-IR")} <span className="text-[9px] font-normal opacity-70">ریال</span>
                            </td>
                            <td className="p-2 text-center border-l border-stone-300 font-mono text-[11px] font-black text-purple-950 bg-purple-100/80">
                              {Math.round(totals.employerCoeff).toLocaleString("fa-IR")} <span className="text-[9px] font-normal opacity-70">ریال</span>
                            </td>
                            <td className="p-2 text-center font-mono font-black text-emerald-800 bg-emerald-100/90">
                              {Math.round(totals.coeff).toLocaleString("fa-IR")} <span className="text-[9px] font-normal opacity-70">ریال</span>
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    <div className="p-4 bg-[#faf8f4]/50 border-t border-stone-200 text-xs">
                      <div className="flex flex-col md:flex-row md:justify-between md:items-center gap-3">
                        <div className="space-y-1">
                          <span className="font-bold text-stone-800">
                            ضرایب اعمال‌شده روی اقلام پایه فصل {chapter} ({chapterTitle}):
                          </span>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-stone-600 font-medium mt-1">
                            {activeCoeffs.map((ac, i) => (
                              <span key={i} className="bg-white px-2 py-0.5 rounded border border-stone-200 shadow-xs">
                                {ac.name}: <span className="font-bold text-stone-900 font-mono">{ac.value}</span>
                              </span>
                            ))}
                            {activeCoeffs.length === 0 && (
                              <span className="text-stone-400">هیچ ضریبی اعمال نشده است (ضریب ۱.۰۰)</span>
                            )}
                          </div>
                        </div>
                        <div
                          className="bg-[#faf8f4] border border-blue-200 rounded-lg px-4 py-2 text-left font-mono text-sm font-black text-stone-950 self-start md:self-center"
                          style={{ direction: "ltr" }}
                        >
                          {activeCoeffs.length > 0 ? (
                            <span>
                              {activeCoeffs.map((ac) => ac.value).join(" * ")} ={" "}
                              {totalCoeffMultiplier.toLocaleString("en-US", {
                                minimumFractionDigits: 4,
                                maximumFractionDigits: 4,
                              })}
                            </span>
                          ) : (
                            <span>1.0000</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {totalHeldNewPriceCount > 0 && (
        <div className="p-3.5 rounded-2xl border border-rose-200 bg-rose-50 text-rose-900 text-xs font-bold flex flex-wrap justify-between items-center gap-2">
          <span>
            توجه: تعداد {totalHeldNewPriceCount.toLocaleString("fa-IR")} ردیف قیمت جدید مصوب‌نشده به مبلغ{" "}
            {Math.round(totalHeldNewPriceCoeff).toLocaleString("fa-IR")} ریال طبق ضوابط پیمان تا زمان ابلاغ قیمت جدید از مبالغ قابل پرداخت معلق شده است.
          </span>
        </div>
      )}

      {/* Grand Total Multi-party Comparison Summary Panel */}
      {(() => {
        const snap = statement.financialSnapshot;
        const hasSnap = Boolean(snap && Number.isFinite(snap.cumulativeGross));

        const effGrossRaw = Math.round(grandTotalEffectiveRaw);
        const effGrossCoeff = hasSnap ? Math.round(snap!.cumulativeGross) : Math.round(grandTotalEffectiveCoeff);
        const contGrossCoeff = hasSnap && snap?.contractor ? Math.round(snap.contractor.cumulative) : Math.round(grandTotalContractorCoeff);
        const consGrossCoeff = hasSnap && snap?.consultant ? Math.round(snap.consultant.cumulative) : Math.round(grandTotalConsultantCoeff);
        const empGrossCoeff = hasSnap && snap?.employer ? Math.round(snap.employer.cumulative) : Math.round(grandTotalEmployerCoeff);

        const canonicalBreakdown = getStmtFinancialBreakdown ? getStmtFinancialBreakdown(statement) : null;
        const matOnSiteCum = canonicalBreakdown
          ? Number(canonicalBreakdown.materialsOnSiteCumulative || 0)
          : hasSnap
            ? Number(snap!.materialsOnSiteCumulative || 0)
            : computeStatementMaterialsOnSiteAmount(statement, currentProject?.materialsOnSitePercent ?? 70);
        const currCustom = computeStatementCustomLines(statement);
        const customDedCum = canonicalBreakdown
          ? Number(canonicalBreakdown.customDeductionsCumulative || 0)
          : hasSnap
            ? Number(snap!.customDeductionsCumulative || 0)
            : currCustom.deductions;
        const customAddCum = canonicalBreakdown
          ? Number(canonicalBreakdown.customAdditionsCumulative || 0)
          : hasSnap
            ? Number(snap!.customAdditionsCumulative || 0)
            : currCustom.additions;

        const applyDed = canonicalBreakdown
          ? Boolean(canonicalBreakdown.applyDed)
          : hasSnap
            ? Boolean(snap!.applyDed)
            : statement.applyStatutoryDeductions !== false;
        const applyVat = canonicalBreakdown
          ? Boolean(canonicalBreakdown.applyVat)
          : hasSnap
            ? Boolean(snap!.applyVat)
            : statement.applyVat !== false;

        const buildTierStatutory = (grossCoeff: number) =>
          computeStatementStatutoryBreakdown({
            project: currentProject,
            previousGross: 0,
            cumulativeGross: grossCoeff,
            statementType: statement.statementType,
            applyStatutoryDeductions: applyDed,
            applyVat,
            previousMaterialsOnSite: 0,
            cumulativeMaterialsOnSite: matOnSiteCum,
            previousCustomDeductions: 0,
            previousCustomAdditions: 0,
            periodCustomDeductions: customDedCum,
            periodCustomAdditions: customAddCum,
          });

        const contNet = buildTierStatutory(contGrossCoeff);
        const consNet = buildTierStatutory(consGrossCoeff);
        const empNet = buildTierStatutory(empGrossCoeff);
        const effComputed = buildTierStatutory(effGrossCoeff);

        const eff = canonicalBreakdown
          ? {
              insPct: canonicalBreakdown.insPct,
              perfPct: canonicalBreakdown.perfPct,
              taxPct: canonicalBreakdown.taxPct,
              advPct: canonicalBreakdown.advPct,
              vatPct: canonicalBreakdown.vatPct,
              advanceCap: canonicalBreakdown.advanceCap,
              remainingAdvanceBalance: canonicalBreakdown.remainingAdvanceBalance,
              cumPerformance: canonicalBreakdown.cumPerformance,
              cumInsurance: canonicalBreakdown.cumInsurance,
              cumTax: canonicalBreakdown.cumTax,
              cumAdvance: canonicalBreakdown.cumAdvance,
              cumVat: canonicalBreakdown.cumVat,
              cumNetPayable: canonicalBreakdown.cumNetPayable,
              applyDed: canonicalBreakdown.applyDed,
              applyVat: canonicalBreakdown.applyVat,
            }
          : effComputed;

        return (
          <>
            <div className="border border-stone-400 bg-stone-900 text-white rounded-2xl overflow-hidden p-6 shadow-md text-xs font-black leading-relaxed mt-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-2 mb-4">
                <h4 className="text-sm text-emerald-400 font-black flex items-center gap-2">
                  <span>📊</span>
                  <span>خلاصه کل نهایی کارکرد مالی اقلام صورت‌وضعیت به تفکیک ارکان پیمان</span>
                </h4>
                {hasSnap && (
                  <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2.5 py-1 rounded-lg">
                    منطبق بر تصویر منجمد مصوب کارفرما (Snapshot)
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="bg-stone-800/90 p-4 rounded-xl border border-amber-500/40">
                  <div className="text-amber-400 font-black text-xs mb-2">ادعای کل پیمانکار</div>
                  <div className="text-stone-300 text-[11px] mb-1">
                    مجموع خام: <span className="font-mono text-white">{Math.round(grandTotalContractorRaw).toLocaleString("fa-IR")}</span> ریال
                  </div>
                  <div className="text-stone-300 text-[11px]">
                    مجموع با ضرایب: <span className="font-mono text-amber-400 text-sm font-black">{contGrossCoeff.toLocaleString("fa-IR")}</span> ریال
                  </div>
                </div>

                <div className="bg-stone-800/90 p-4 rounded-xl border border-blue-500/40">
                  <div className="text-blue-400 font-black text-xs mb-2">رسیدگی کل مشاور</div>
                  <div className="text-stone-300 text-[11px] mb-1">
                    مجموع خام: <span className="font-mono text-white">{Math.round(grandTotalConsultantRaw).toLocaleString("fa-IR")}</span> ریال
                  </div>
                  <div className="text-stone-300 text-[11px]">
                    مجموع با ضرایب: <span className="font-mono text-blue-400 text-sm font-black">{consGrossCoeff.toLocaleString("fa-IR")}</span> ریال
                  </div>
                </div>

                <div className="bg-stone-800/90 p-4 rounded-xl border border-purple-500/40">
                  <div className="text-purple-400 font-black text-xs mb-2">تایید و ابلاغ کل کارفرما</div>
                  <div className="text-stone-300 text-[11px] mb-1">
                    مجموع خام: <span className="font-mono text-white">{Math.round(grandTotalEmployerRaw).toLocaleString("fa-IR")}</span> ریال
                  </div>
                  <div className="text-stone-300 text-[11px]">
                    مجموع با ضرایب: <span className="font-mono text-purple-400 text-sm font-black">{empGrossCoeff.toLocaleString("fa-IR")}</span> ریال
                  </div>
                </div>

                <div className="bg-stone-800/90 p-4 rounded-xl border border-emerald-500/50">
                  <div className="text-emerald-400 font-black text-xs mb-2">ملاک عمل نهایی</div>
                  <div className="text-stone-300 text-[11px] mb-1">
                    مجموع خام: <span className="font-mono text-white">{effGrossRaw.toLocaleString("fa-IR")}</span> ریال
                  </div>
                  <div className="text-stone-300 text-[11px]">
                    مجموع با ضرایب: <span className="font-mono text-emerald-400 text-sm font-black">{effGrossCoeff.toLocaleString("fa-IR")}</span> ریال
                  </div>
                </div>
              </div>
            </div>

            {/* Unified Statutory Deductions & Net Payable Table */}
            <div className="border-2 border-stone-300 bg-white rounded-2xl overflow-hidden shadow-sm text-xs mt-6 print:border-black">
              <div className="bg-stone-800 text-white p-3.5 font-black text-xs flex flex-wrap justify-between items-center gap-2 print:bg-stone-200 print:text-black">
                <span>
                  جدول محاسبه کسورات قانونی پیمان، ارزش افزوده و خالص قابل پرداخت (موتور محاسبات مرکزی)
                </span>
                <span className="text-[10px] font-mono bg-stone-700 text-amber-300 px-2.5 py-1 rounded print:bg-white print:text-black print:border print:border-black">
                  {eff.applyDed
                    ? `حسن انجام کار: ${eff.perfPct}٪ | بیمه: ${eff.insPct}٪ | مالیات تکلیفی: ${eff.taxPct}٪ | پیش‌پرداخت: ${eff.advPct}٪ | ارزش افزوده: ${eff.applyVat ? `${eff.vatPct}٪+` : "غیرفعال/معاف"}`
                    : "ثبت‌شده بدون کسورات قانونی و ارزش افزوده"}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs text-stone-900">
                  <thead>
                    <tr className="bg-stone-100 border-b border-stone-300 font-black text-[11px]">
                      <th className="p-2.5 text-right border-l border-stone-300">شرح ردیف مالی و کسورات قانونی پیمان</th>
                      <th className="p-2.5 w-20 text-center border-l border-stone-300">نرخ ملاک</th>
                      <th className="p-2.5 w-36 text-center border-l border-stone-300 bg-amber-50/60 text-amber-950">ادعای پیمانکار (ریال)</th>
                      <th className="p-2.5 w-36 text-center border-l border-stone-300 bg-blue-50/60 text-blue-950">رسیدگی مشاور (ریال)</th>
                      <th className="p-2.5 w-36 text-center border-l border-stone-300 bg-purple-50/60 text-purple-950">تایید کارفرما (ریال)</th>
                      <th className="p-2.5 w-40 text-center bg-emerald-50/80 text-emerald-950">ملاک عمل نهایی (ریال)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200 font-mono text-[11px]">
                    <tr className="bg-stone-50/60 font-bold">
                      <td className="p-2.5 font-sans font-black text-stone-900 border-l border-stone-200">
                        ۱. مبلغ ناخالص کارکرد تجمعی (با اعمال ضرایب پیمان)
                      </td>
                      <td className="p-2.5 text-center border-l border-stone-200 font-sans">۱۰۰٪</td>
                      <td className="p-2.5 text-center border-l border-stone-200">{contGrossCoeff.toLocaleString("fa-IR")}</td>
                      <td className="p-2.5 text-center border-l border-stone-200">{consGrossCoeff.toLocaleString("fa-IR")}</td>
                      <td className="p-2.5 text-center border-l border-stone-200">{empGrossCoeff.toLocaleString("fa-IR")}</td>
                      <td className="p-2.5 text-center font-black text-stone-950 bg-emerald-50/30">{effGrossCoeff.toLocaleString("fa-IR")}</td>
                    </tr>

                    {matOnSiteCum > 0 && (
                      <tr className="text-indigo-800 bg-indigo-50/20">
                        <td className="p-2 font-sans font-bold border-l border-stone-200">
                          اضافه می‌شود: مصالح پای‌کار تجمعی (ماده ۳۷ شرایط عمومی پیمان)
                        </td>
                        <td className="p-2 text-center border-l border-stone-200 font-sans">ماده ۳۷</td>
                        <td className="p-2 text-center border-l border-stone-200">{matOnSiteCum.toLocaleString("fa-IR")}+</td>
                        <td className="p-2 text-center border-l border-stone-200">{matOnSiteCum.toLocaleString("fa-IR")}+</td>
                        <td className="p-2 text-center border-l border-stone-200">{matOnSiteCum.toLocaleString("fa-IR")}+</td>
                        <td className="p-2 text-center font-bold bg-indigo-50/40">{matOnSiteCum.toLocaleString("fa-IR")}+</td>
                      </tr>
                    )}

                    <tr className="text-rose-700">
                      <td className="p-2 font-sans font-bold border-l border-stone-200">
                        ۲. کسر می‌شود: سپرده حسن انجام کار (ماده ۳۵ شرایط عمومی پیمان)
                      </td>
                      <td className="p-2 text-center border-l border-stone-200">{eff.perfPct}٪-</td>
                      <td className="p-2 text-center border-l border-stone-200">({contNet.cumPerformance.toLocaleString("fa-IR")})</td>
                      <td className="p-2 text-center border-l border-stone-200">({consNet.cumPerformance.toLocaleString("fa-IR")})</td>
                      <td className="p-2 text-center border-l border-stone-200">({empNet.cumPerformance.toLocaleString("fa-IR")})</td>
                      <td className="p-2 text-center font-bold bg-rose-50/20">({eff.cumPerformance.toLocaleString("fa-IR")})</td>
                    </tr>

                    <tr className="text-rose-700">
                      <td className="p-2 font-sans font-bold border-l border-stone-200">
                        ۳. کسر می‌شود: حق بیمه تامین اجتماعی پیمان (ماده ۳۸)
                      </td>
                      <td className="p-2 text-center border-l border-stone-200">{eff.insPct}٪-</td>
                      <td className="p-2 text-center border-l border-stone-200">({contNet.cumInsurance.toLocaleString("fa-IR")})</td>
                      <td className="p-2 text-center border-l border-stone-200">({consNet.cumInsurance.toLocaleString("fa-IR")})</td>
                      <td className="p-2 text-center border-l border-stone-200">({empNet.cumInsurance.toLocaleString("fa-IR")})</td>
                      <td className="p-2 text-center font-bold bg-rose-50/20">({eff.cumInsurance.toLocaleString("fa-IR")})</td>
                    </tr>

                    <tr className="text-rose-700">
                      <td className="p-2 font-sans font-bold border-l border-stone-200">
                        ۴. کسر می‌شود: مالیات تکلیفی پیمانکاری
                      </td>
                      <td className="p-2 text-center border-l border-stone-200 font-sans">
                        {eff.taxPct > 0 ? `${eff.taxPct}٪-` : "معاف / ۰٪"}
                      </td>
                      <td className="p-2 text-center border-l border-stone-200">({contNet.cumTax.toLocaleString("fa-IR")})</td>
                      <td className="p-2 text-center border-l border-stone-200">({consNet.cumTax.toLocaleString("fa-IR")})</td>
                      <td className="p-2 text-center border-l border-stone-200">({empNet.cumTax.toLocaleString("fa-IR")})</td>
                      <td className="p-2 text-center font-bold bg-rose-50/20">({eff.cumTax.toLocaleString("fa-IR")})</td>
                    </tr>

                    {(eff.advPct > 0 || eff.cumAdvance > 0) && (
                      <tr className="text-rose-700">
                        <td className="p-2 font-sans font-bold border-l border-stone-200">
                          ۵. کسر می‌شود: استهلاک پیش‌پرداخت (ماده ۳۶)
                          {eff.advanceCap > 0 && (
                            <span className="text-[10px] font-normal text-stone-500 mr-2">
                              (سقف کل: {eff.advanceCap.toLocaleString("fa-IR")} ریال | مانده: {eff.remainingAdvanceBalance.toLocaleString("fa-IR")} ریال)
                            </span>
                          )}
                        </td>
                        <td className="p-2 text-center border-l border-stone-200">{eff.advPct}٪-</td>
                        <td className="p-2 text-center border-l border-stone-200">({contNet.cumAdvance.toLocaleString("fa-IR")})</td>
                        <td className="p-2 text-center border-l border-stone-200">({consNet.cumAdvance.toLocaleString("fa-IR")})</td>
                        <td className="p-2 text-center border-l border-stone-200">({empNet.cumAdvance.toLocaleString("fa-IR")})</td>
                        <td className="p-2 text-center font-bold bg-rose-50/20">({eff.cumAdvance.toLocaleString("fa-IR")})</td>
                      </tr>
                    )}

                    <tr className="text-blue-800 bg-blue-50/20">
                      <td className="p-2 font-sans font-bold border-l border-stone-200">
                        ۶. اضافه می‌شود: مالیات و عوارض بر ارزش افزوده (VAT)
                      </td>
                      <td className="p-2 text-center border-l border-stone-200 font-sans">
                        {eff.applyVat && eff.vatPct > 0 ? `${eff.vatPct}٪+` : "غیرفعال / معاف"}
                      </td>
                      <td className="p-2 text-center border-l border-stone-200">{contNet.cumVat.toLocaleString("fa-IR")}+</td>
                      <td className="p-2 text-center border-l border-stone-200">{consNet.cumVat.toLocaleString("fa-IR")}+</td>
                      <td className="p-2 text-center border-l border-stone-200">{empNet.cumVat.toLocaleString("fa-IR")}+</td>
                      <td className="p-2 text-center font-bold bg-blue-50/40">{eff.cumVat.toLocaleString("fa-IR")}+</td>
                    </tr>

                    {customAddCum > 0 && (
                      <tr className="text-emerald-800 bg-emerald-50/20">
                        <td className="p-2 font-sans font-bold border-l border-stone-200">
                          اضافات موردی و قراردادی تجمعی
                        </td>
                        <td className="p-2 text-center border-l border-stone-200 font-sans">موردی</td>
                        <td className="p-2 text-center border-l border-stone-200">{customAddCum.toLocaleString("fa-IR")}+</td>
                        <td className="p-2 text-center border-l border-stone-200">{customAddCum.toLocaleString("fa-IR")}+</td>
                        <td className="p-2 text-center border-l border-stone-200">{customAddCum.toLocaleString("fa-IR")}+</td>
                        <td className="p-2 text-center font-bold bg-emerald-50/40">{customAddCum.toLocaleString("fa-IR")}+</td>
                      </tr>
                    )}

                    {customDedCum > 0 && (
                      <tr className="text-rose-800 bg-rose-50/20">
                        <td className="p-2 font-sans font-bold border-l border-stone-200">
                          کسورات موردی / جرایم قراردادی تجمعی (ماده ۵۰ / QC / HSE)
                        </td>
                        <td className="p-2 text-center border-l border-stone-200 font-sans">موردی</td>
                        <td className="p-2 text-center border-l border-stone-200">({customDedCum.toLocaleString("fa-IR")})</td>
                        <td className="p-2 text-center border-l border-stone-200">({customDedCum.toLocaleString("fa-IR")})</td>
                        <td className="p-2 text-center border-l border-stone-200">({customDedCum.toLocaleString("fa-IR")})</td>
                        <td className="p-2 text-center font-bold bg-rose-50/40">({customDedCum.toLocaleString("fa-IR")})</td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-emerald-900 text-white font-black text-xs border-t-2 border-stone-800 print:bg-stone-200 print:text-black">
                      <td colSpan={2} className="p-3 border-l border-emerald-700 font-sans">
                        خالص قابل پرداخت تجمعی پس از کسر کسورات قانونی و احتساب ارزش افزوده:
                      </td>
                      <td className="p-3 text-center border-l border-emerald-700 font-mono text-amber-300 print:text-black">
                        {contNet.cumNetPayable.toLocaleString("fa-IR")}
                      </td>
                      <td className="p-3 text-center border-l border-emerald-700 font-mono text-blue-200 print:text-black">
                        {consNet.cumNetPayable.toLocaleString("fa-IR")}
                      </td>
                      <td className="p-3 text-center border-l border-emerald-700 font-mono text-purple-200 print:text-black">
                        {empNet.cumNetPayable.toLocaleString("fa-IR")}
                      </td>
                      <td className="p-3 text-center font-mono text-sm text-emerald-300 bg-emerald-950 print:bg-stone-300 print:text-black">
                        {eff.cumNetPayable.toLocaleString("fa-IR")} ریال
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </>
        );
      })()}
    </div>
  );
};
