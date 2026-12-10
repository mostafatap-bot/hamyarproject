import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Project, VariationOrder } from '../../../types';
import {
  OfficialPrintOrientation,
  areDocsLockedForSender,
  assembleOfficialReportParts,
  escapeHtml,
  formatFaNumber,
  getBreakdownContractTypeLabel,
  resolveAggregatedSignatories,
  triggerOfficialReportPrint,
} from '../../../services/officialReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../common/OfficialPrintPortal';

export interface CbsDiscrepancyPrintRow {
  id: string;
  code: string;
  title: string;
  unit: string;
  rootId: string;
  rootCode: string;
  rootTitle: string;
  initialBudget: number;
  approvedVariationDelta: number;
  pendingVariationDelta: number;
  isNewFromVariation: boolean;
  revisedBudget: number;
  weightPercent: number;
  contractorPct: number;
  contractorAmount: number;
  consultantPct: number;
  consultantAmount: number;
  certifiedPct: number;
  certifiedAmount: number;
  triPartyDiffAmount: number;
  triPartyDiffPct: number;
  budgetVarianceAmount: number;
  remainingEtc: number;
  utilizationPct: number;
  feePercent: number;
  certifiedWithFee: number;
  hasTriPartyDiff: boolean;
  hasVariation: boolean;
  isOverCeiling: boolean;
  isCompleted: boolean;
}

export interface CbsDiscrepancyPrintSummary {
  totalInitialBudget: number;
  totalRevisedBudget: number;
  totalPositiveIncreases: number;
  increasePctOfContract: number;
  totalContractorAmount: number;
  totalConsultantAmount: number;
  totalCertifiedAmount: number;
  totalTriPartyDiff: number;
  totalRemainingEtc: number;
  overallProgressPct: number;
  ceilingLabel: string;
}

type CbsReportKind = 'COMPREHENSIVE' | 'CHAPTER_SUMMARY' | 'EXCEPTIONS';
type CbsScopeMode = 'ALL_PROJECT' | 'ACTIVE_FILTERS';

interface CbsDiscrepancyOfficialPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project | undefined;
  allRows: CbsDiscrepancyPrintRow[];
  filteredRows: CbsDiscrepancyPrintRow[];
  summary: CbsDiscrepancyPrintSummary;
  variations: VariationOrder[];
  cbsStatements: any[];
  hasActiveFilters: boolean;
  activeFiltersSummary?: string;
  onExportExcel?: () => void;
}

const REPORT_TABS: { kind: CbsReportKind; label: string; shortLabel: string }[] = [
  {
    kind: 'COMPREHENSIVE',
    label: 'گزارش جامع کنترل مقادیر، انحرافات بودجه و تطبیق سه‌جانبه ساختار شکست',
    shortLabel: 'گزارش جامع کنترل مقادیر',
  },
  {
    kind: 'CHAPTER_SUMMARY',
    label: 'خلاصه مدیریتی کنترل مقادیر و بودجه به تفکیک سرفصل‌های اصلی',
    shortLabel: 'خلاصه سرفصل‌ها',
  },
  {
    kind: 'EXCEPTIONS',
    label: 'گزارش ممیزی اقلام دارای اختلاف سه‌جانبه، الحاقیه تغییر مقادیر یا عبور از سقف',
    shortLabel: 'ممیزی مغایرت‌ها و سقف',
  },
];

const CbsDiscrepancyOfficialPrintModal: React.FC<CbsDiscrepancyOfficialPrintModalProps> = ({
  isOpen,
  onClose,
  project,
  allRows,
  filteredRows,
  summary,
  variations,
  cbsStatements,
  hasActiveFilters,
  activeFiltersSummary,
  onExportExcel,
}) => {
  const [activeKind, setActiveKind] = useState<CbsReportKind>('COMPREHENSIVE');
  const [orientation, setOrientation] = useState<OfficialPrintOrientation>('landscape');
  const [scopeMode, setScopeMode] = useState<CbsScopeMode>(
    hasActiveFilters ? 'ACTIVE_FILTERS' : 'ALL_PROJECT',
  );
  const [includeKpiSummary, setIncludeKpiSummary] = useState<boolean>(true);
  const [groupByChapter, setGroupByChapter] = useState<boolean>(true);
  const [includeDigitalSignatures, setIncludeDigitalSignatures] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(82);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveKind('COMPREHENSIVE');
    setOrientation('landscape');
    setScopeMode(hasActiveFilters && filteredRows.length > 0 ? 'ACTIVE_FILTERS' : 'ALL_PROJECT');
  }, [isOpen, hasActiveFilters, filteredRows.length]);

  const isSenderSigLocked = useMemo(() => {
    if (!isOpen) return false;
    const docs = [...(variations || []), ...(cbsStatements || [])];
    return areDocsLockedForSender(docs, project);
  }, [isOpen, variations, cbsStatements, project]);

  const effectiveIncludeDigitalSignatures = isSenderSigLocked || includeDigitalSignatures;

  const scopedRows = useMemo(() => {
    const base = scopeMode === 'ACTIVE_FILTERS' && hasActiveFilters ? filteredRows : allRows;
    if (activeKind === 'EXCEPTIONS') {
      return base.filter((r) => r.hasTriPartyDiff || r.hasVariation || r.isOverCeiling);
    }
    return base;
  }, [scopeMode, hasActiveFilters, filteredRows, allRows, activeKind]);

  const currency = project?.currency || 'ریال';
  const contractTypeLabel = getBreakdownContractTypeLabel(project);

  const chapterGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        rootId: string;
        rootCode: string;
        rootTitle: string;
        rows: CbsDiscrepancyPrintRow[];
        initialBudget: number;
        variationDelta: number;
        revisedBudget: number;
        weightPercent: number;
        contractorAmount: number;
        certifiedAmount: number;
        triPartyDiffAmount: number;
        remainingEtc: number;
      }
    >();

    scopedRows.forEach((r) => {
      const key = r.rootId || r.rootCode || 'ROOT';
      const existing = map.get(key) || {
        rootId: key,
        rootCode: r.rootCode || '—',
        rootTitle: r.rootTitle || 'سرفصل اصلی',
        rows: [],
        initialBudget: 0,
        variationDelta: 0,
        revisedBudget: 0,
        weightPercent: 0,
        contractorAmount: 0,
        certifiedAmount: 0,
        triPartyDiffAmount: 0,
        remainingEtc: 0,
      };
      existing.rows.push(r);
      existing.initialBudget += r.initialBudget;
      existing.variationDelta += r.revisedBudget - r.initialBudget;
      existing.revisedBudget += r.revisedBudget;
      existing.weightPercent += r.weightPercent;
      existing.contractorAmount += r.contractorAmount;
      existing.certifiedAmount += r.certifiedAmount;
      existing.triPartyDiffAmount += r.triPartyDiffAmount;
      existing.remainingEtc += r.remainingEtc;
      map.set(key, existing);
    });

    return Array.from(map.values());
  }, [scopedRows]);

  const totals = useMemo(() => {
    const initialBudget = scopedRows.reduce((s, r) => s + r.initialBudget, 0);
    const revisedBudget = scopedRows.reduce((s, r) => s + r.revisedBudget, 0);
    const variationDelta = revisedBudget - initialBudget;
    const weightPercent = scopedRows.reduce((s, r) => s + r.weightPercent, 0);
    const contractorAmount = scopedRows.reduce((s, r) => s + r.contractorAmount, 0);
    const certifiedAmount = scopedRows.reduce((s, r) => s + r.certifiedAmount, 0);
    const triPartyDiffAmount = scopedRows.reduce((s, r) => s + r.triPartyDiffAmount, 0);
    const remainingEtc = scopedRows.reduce((s, r) => s + r.remainingEtc, 0);
    const utilizationPct = revisedBudget > 0 ? (certifiedAmount / revisedBudget) * 100 : 0;
    return {
      initialBudget,
      revisedBudget,
      variationDelta,
      weightPercent,
      contractorAmount,
      certifiedAmount,
      triPartyDiffAmount,
      remainingEtc,
      utilizationPct,
    };
  }, [scopedRows]);

  const reportParts = useMemo(() => {
    if (!isOpen) return null;

    const currentTab = REPORT_TABS.find((t) => t.kind === activeKind) || REPORT_TABS[0];
    const scopeText =
      scopeMode === 'ACTIVE_FILTERS' && activeFiltersSummary
        ? `فیلتر فعال (${activeFiltersSummary})`
        : `کل اقلام ساختار شکست (${allRows.length.toLocaleString('fa-IR')} ردیف)`;

    const fmtAmt = (n: number) => Math.round(n).toLocaleString('fa-IR');
    const fmtSignedAmt = (n: number) => {
      const r = Math.round(n);
      if (r > 0) return `+${r.toLocaleString('fa-IR')}`;
      return r.toLocaleString('fa-IR');
    };
    const fmtPct = (n: number, dec = 1) => `${formatFaNumber(n, dec)}٪`;

    const kpiHtml = includeKpiSummary
      ? `
        <table class="kpi-summary-table" style="width:100%; border-collapse:separate; border-spacing:6px; margin:8px 0 10px 0;">
          <tr>
            <td style="width:25%; border:1px solid #cbd5e1; border-radius:6px; padding:7px 9px; background:#f8fafc; vertical-align:top;">
              <div style="font-size:8.5px; color:#475569; font-weight:700;">مبلغ مبنا و سقف اصلاحی پیمان</div>
              <div style="font-size:11.5px; font-weight:800; color:#0f172a; margin-top:3px;">${fmtAmt(summary.totalRevisedBudget)} <span style="font-size:8.5px; font-weight:600; color:#64748b;">${escapeHtml(currency)}</span></div>
              <div style="font-size:8px; color:#64748b; margin-top:2px;">مبنا: ${fmtAmt(summary.totalInitialBudget)} | تغییر: ${fmtSignedAmt(summary.totalRevisedBudget - summary.totalInitialBudget)}</div>
            </td>
            <td style="width:25%; border:1px solid #cbd5e1; border-radius:6px; padding:7px 9px; background:#f8fafc; vertical-align:top;">
              <div style="font-size:8.5px; color:#475569; font-weight:700;">تغییرات افزایشی و سقف قراردادی</div>
              <div style="font-size:11.5px; font-weight:800; color:${summary.increasePctOfContract > 25 ? '#b91c1c' : '#0f172a'}; margin-top:3px;">${fmtAmt(summary.totalPositiveIncreases)} <span style="font-size:8.5px; font-weight:600;">(${fmtPct(summary.increasePctOfContract, 1)})</span></div>
              <div style="font-size:8px; color:#64748b; margin-top:2px;">${escapeHtml(summary.ceilingLabel)}</div>
            </td>
            <td style="width:25%; border:1px solid #cbd5e1; border-radius:6px; padding:7px 9px; background:#f8fafc; vertical-align:top;">
              <div style="font-size:8.5px; color:#475569; font-weight:700;">کارکرد تجمعی (پیمانکار / مصوب)</div>
              <div style="font-size:11.5px; font-weight:800; color:#047857; margin-top:3px;">${fmtAmt(summary.totalCertifiedAmount)} <span style="font-size:8.5px; font-weight:600;">(${fmtPct(summary.overallProgressPct, 1)})</span></div>
              <div style="font-size:8px; color:#64748b; margin-top:2px;">ادعای پیمانکار: ${fmtAmt(summary.totalContractorAmount)}</div>
            </td>
            <td style="width:25%; border:1px solid #cbd5e1; border-radius:6px; padding:7px 9px; background:#f8fafc; vertical-align:top;">
              <div style="font-size:8.5px; color:#475569; font-weight:700;">اختلاف سه‌جانبه و مانده بودجه</div>
              <div style="font-size:11.5px; font-weight:800; color:${summary.totalTriPartyDiff < 0 ? '#b91c1c' : '#047857'}; margin-top:3px;">${fmtSignedAmt(summary.totalTriPartyDiff)} <span style="font-size:8.5px; font-weight:600;">${escapeHtml(currency)}</span></div>
              <div style="font-size:8px; color:#64748b; margin-top:2px;">مانده بودجه (ETC): ${fmtAmt(summary.totalRemainingEtc)}</div>
            </td>
          </tr>
        </table>
      `
      : '';

    let tableHtml = '';

    if (activeKind === 'CHAPTER_SUMMARY') {
      tableHtml = `
        <div class="section-title" style="margin-top:10px; margin-bottom:6px; font-size:10.5px; font-weight:800; color:#0f172a; border-right:3px solid #0f172a; padding-right:8px;">
          خلاصه کنترل مقادیر و بودجه به تفکیک سرفصل‌های اصلی (${chapterGroups.length.toLocaleString('fa-IR')} سرفصل)
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:32px;">ردیف</th>
              <th style="width:68px;">کد سرفصل</th>
              <th>عنوان سرفصل اصلی</th>
              <th style="width:45px;">تعداد ردیف</th>
              <th style="width:52px;">وزن ٪</th>
              <th>برآورد مبنا (${escapeHtml(currency)})</th>
              <th>تغییرات مصوب</th>
              <th>سقف اصلاحی</th>
              <th>ادعای پیمانکار</th>
              <th>مصوب تجمعی</th>
              <th>اختلاف سه‌جانبه</th>
              <th>مانده بودجه</th>
              <th style="width:50px;">٪ جذب</th>
            </tr>
          </thead>
          <tbody>
            ${chapterGroups
              .map((g, idx) => {
                const util = g.revisedBudget > 0 ? (g.certifiedAmount / g.revisedBudget) * 100 : 0;
                return `
                  <tr>
                    <td class="num">${(idx + 1).toLocaleString('fa-IR')}</td>
                    <td class="code" dir="ltr">${escapeHtml(g.rootCode)}</td>
                    <td class="desc" style="font-weight:700;">${escapeHtml(g.rootTitle)}</td>
                    <td class="num">${g.rows.length.toLocaleString('fa-IR')}</td>
                    <td class="num">${fmtPct(g.weightPercent, 2)}</td>
                    <td class="num">${fmtAmt(g.initialBudget)}</td>
                    <td class="num" style="color:${g.variationDelta > 0 ? '#b45309' : g.variationDelta < 0 ? '#047857' : '#334155'};">${fmtSignedAmt(g.variationDelta)}</td>
                    <td class="num" style="font-weight:700;">${fmtAmt(g.revisedBudget)}</td>
                    <td class="num">${fmtAmt(g.contractorAmount)}</td>
                    <td class="num" style="color:#047857; font-weight:700;">${fmtAmt(g.certifiedAmount)}</td>
                    <td class="num" style="color:${g.triPartyDiffAmount < 0 ? '#b91c1c' : g.triPartyDiffAmount > 0 ? '#047857' : '#334155'}; font-weight:700;">${fmtSignedAmt(g.triPartyDiffAmount)}</td>
                    <td class="num">${fmtAmt(g.remainingEtc)}</td>
                    <td class="num" style="font-weight:700;">${fmtPct(util, 1)}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
          <tfoot>
            <tr class="grand-total-row">
              <td colspan="3" style="text-align:right; font-weight:800;">جمع کل سرفصل‌ها</td>
              <td class="num">${scopedRows.length.toLocaleString('fa-IR')}</td>
              <td class="num">${fmtPct(totals.weightPercent, 2)}</td>
              <td class="num">${fmtAmt(totals.initialBudget)}</td>
              <td class="num">${fmtSignedAmt(totals.variationDelta)}</td>
              <td class="num">${fmtAmt(totals.revisedBudget)}</td>
              <td class="num">${fmtAmt(totals.contractorAmount)}</td>
              <td class="num">${fmtAmt(totals.certifiedAmount)}</td>
              <td class="num">${fmtSignedAmt(totals.triPartyDiffAmount)}</td>
              <td class="num">${fmtAmt(totals.remainingEtc)}</td>
              <td class="num">${fmtPct(totals.utilizationPct, 1)}</td>
            </tr>
          </tfoot>
        </table>
      `;
    } else {
      const renderDataRow = (r: CbsDiscrepancyPrintRow, rowIndex: number) => {
        const varDelta = r.revisedBudget - r.initialBudget;
        const statusBadges: string[] = [];
        if (r.isOverCeiling) statusBadges.push('عبور از سقف');
        if (r.isNewFromVariation) statusBadges.push('ردیف جدید');
        else if (r.hasVariation) statusBadges.push('الحاقیه');
        if (r.hasTriPartyDiff) statusBadges.push('اختلاف سه‌جانبه');
        if (r.isCompleted) statusBadges.push('تکمیل ۱۰۰٪');

        return `
          <tr>
            <td class="num">${(rowIndex + 1).toLocaleString('fa-IR')}</td>
            <td class="code" dir="ltr">${escapeHtml(r.code)}</td>
            <td class="desc">
              <div style="font-weight:700; color:#0f172a;">${escapeHtml(r.title)}</div>
              ${
                statusBadges.length > 0
                  ? `<div style="font-size:7.5px; color:#64748b; margin-top:1px;">${escapeHtml(statusBadges.join(' · '))}</div>`
                  : ''
              }
            </td>
            <td class="num">${fmtPct(r.weightPercent, 2)}</td>
            <td class="num">${fmtAmt(r.initialBudget)}</td>
            <td class="num" style="color:${varDelta > 0 ? '#b45309' : varDelta < 0 ? '#047857' : '#334155'};">${fmtSignedAmt(varDelta)}</td>
            <td class="num" style="font-weight:700;">${fmtAmt(r.revisedBudget)}</td>
            <td class="num">${fmtAmt(r.contractorAmount)}<div style="font-size:7.5px; color:#64748b;">(${fmtPct(r.contractorPct, 1)})</div></td>
            <td class="num" style="color:#047857; font-weight:700;">${fmtAmt(r.certifiedAmount)}<div style="font-size:7.5px; color:#047857;">(${fmtPct(r.certifiedPct, 1)})</div></td>
            <td class="num" style="color:${r.triPartyDiffAmount < 0 ? '#b91c1c' : r.triPartyDiffAmount > 0 ? '#047857' : '#334155'}; font-weight:700;">${fmtSignedAmt(r.triPartyDiffAmount)}</td>
            <td class="num">${fmtAmt(r.remainingEtc)}</td>
            <td class="num" style="font-weight:700; color:${r.utilizationPct > 100 ? '#b91c1c' : '#0f172a'};">${fmtPct(r.utilizationPct, 1)}</td>
          </tr>
        `;
      };

      let runningIdx = 0;
      const tbodyHtml = groupByChapter
        ? chapterGroups
            .map((g) => {
              const gUtil = g.revisedBudget > 0 ? (g.certifiedAmount / g.revisedBudget) * 100 : 0;
              const rowsHtml = g.rows.map((r) => renderDataRow(r, runningIdx++)).join('');
              return `
                <tr class="chapter-header-row" style="background:#f1f5f9;">
                  <td colspan="3" style="text-align:right; font-weight:800; color:#0f172a;">
                    سرفصل ${escapeHtml(g.rootCode)} — ${escapeHtml(g.rootTitle)} (${g.rows.length.toLocaleString('fa-IR')} ردیف)
                  </td>
                  <td class="num" style="font-weight:800;">${fmtPct(g.weightPercent, 2)}</td>
                  <td class="num" style="font-weight:800;">${fmtAmt(g.initialBudget)}</td>
                  <td class="num" style="font-weight:800;">${fmtSignedAmt(g.variationDelta)}</td>
                  <td class="num" style="font-weight:800;">${fmtAmt(g.revisedBudget)}</td>
                  <td class="num" style="font-weight:800;">${fmtAmt(g.contractorAmount)}</td>
                  <td class="num" style="font-weight:800; color:#047857;">${fmtAmt(g.certifiedAmount)}</td>
                  <td class="num" style="font-weight:800; color:${g.triPartyDiffAmount < 0 ? '#b91c1c' : '#047857'};">${fmtSignedAmt(g.triPartyDiffAmount)}</td>
                  <td class="num" style="font-weight:800;">${fmtAmt(g.remainingEtc)}</td>
                  <td class="num" style="font-weight:800;">${fmtPct(gUtil, 1)}</td>
                </tr>
                ${rowsHtml}
              `;
            })
            .join('')
        : scopedRows.map((r, i) => renderDataRow(r, i)).join('');

      tableHtml = `
        <div class="section-title" style="margin-top:10px; margin-bottom:6px; font-size:10.5px; font-weight:800; color:#0f172a; border-right:3px solid #0f172a; padding-right:8px;">
          ${
            activeKind === 'EXCEPTIONS'
              ? `فهرست اقلام دارای اختلاف سه‌جانبه، الحاقیه تغییر مقادیر یا عبور از سقف (${scopedRows.length.toLocaleString('fa-IR')} ردیف)`
              : `جدول تفصیلی کنترل مقادیر و انحرافات بودجه ساختار شکست (${scopedRows.length.toLocaleString('fa-IR')} ردیف)`
          }
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:28px;">ردیف</th>
              <th style="width:62px;">کد</th>
              <th>شرح بسته / فعالیت</th>
              <th style="width:46px;">وزن ٪</th>
              <th>برآورد مبنا (${escapeHtml(currency)})</th>
              <th>تغییرات مصوب</th>
              <th>سقف اصلاحی</th>
              <th>ادعای پیمانکار</th>
              <th>مصوب تجمعی</th>
              <th>اختلاف سه‌جانبه</th>
              <th>مانده بودجه (ETC)</th>
              <th style="width:46px;">٪ جذب</th>
            </tr>
          </thead>
          <tbody>
            ${tbodyHtml}
          </tbody>
          <tfoot>
            <tr class="grand-total-row">
              <td colspan="3" style="text-align:right; font-weight:800;">جمع کل (${scopedRows.length.toLocaleString('fa-IR')} ردیف)</td>
              <td class="num">${fmtPct(totals.weightPercent, 2)}</td>
              <td class="num">${fmtAmt(totals.initialBudget)}</td>
              <td class="num">${fmtSignedAmt(totals.variationDelta)}</td>
              <td class="num">${fmtAmt(totals.revisedBudget)}</td>
              <td class="num">${fmtAmt(totals.contractorAmount)}</td>
              <td class="num">${fmtAmt(totals.certifiedAmount)}</td>
              <td class="num">${fmtSignedAmt(totals.triPartyDiffAmount)}</td>
              <td class="num">${fmtAmt(totals.remainingEtc)}</td>
              <td class="num">${fmtPct(totals.utilizationPct, 1)}</td>
            </tr>
          </tfoot>
        </table>
      `;
    }

    const signatories = resolveAggregatedSignatories(
      [...(variations || []), ...(cbsStatements || [])],
      project,
      effectiveIncludeDigitalSignatures,
    );

    const docCode =
      activeKind === 'CHAPTER_SUMMARY'
        ? 'TO-CBS-DISC-SUM'
        : activeKind === 'EXCEPTIONS'
          ? 'TO-CBS-DISC-AUD'
          : 'TO-CBS-DISC-01';

    return assembleOfficialReportParts({
      project,
      reportTitle: currentTab.label,
      subTitle: `قرارداد ${contractTypeLabel} · ${summary.ceilingLabel} · واحد مالی: ${currency}`,
      docCode,
      scopeText,
      orientation,
      innerSectionsHtml: `${kpiHtml}${tableHtml}`,
      signatories,
    });
  }, [
    isOpen,
    activeKind,
    scopeMode,
    activeFiltersSummary,
    allRows.length,
    includeKpiSummary,
    groupByChapter,
    chapterGroups,
    scopedRows,
    totals,
    summary,
    currency,
    contractTypeLabel,
    variations,
    cbsStatements,
    project,
    effectiveIncludeDigitalSignatures,
    orientation,
  ]);

  if (!isOpen || !reportParts) return null;

  const isEmpty = scopedRows.length === 0;
  const currentTabInfo = REPORT_TABS.find((t) => t.kind === activeKind) || REPORT_TABS[0];

  const headerSubtitle = `${project?.title || 'پروژه'} · ${scopedRows.length.toLocaleString('fa-IR')} ردیف · سقف اصلاحی: ${Math.round(totals.revisedBudget).toLocaleString('fa-IR')} ${currency} · اختلاف سه‌جانبه: ${
    totals.triPartyDiffAmount > 0 ? '+' : ''
  }${Math.round(totals.triPartyDiffAmount).toLocaleString('fa-IR')} ${currency}`;

  const handlePrint = () => {
    triggerOfficialReportPrint(reportParts);
  };

  const paperWidthPx = orientation === 'landscape' ? 1122 : 794;
  const paperMinHeightPx = orientation === 'landscape' ? 794 : 1122;

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-2 sm:p-4 bg-stone-950/70 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cbs-discrepancy-print-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-[1480px] h-[94vh] flex flex-col overflow-hidden">
        {/* Header */}
        <header className="px-5 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="cbs-discrepancy-print-modal-title"
                className="text-sm sm:text-base font-extrabold text-stone-900 dark:text-white truncate"
              >
                {currentTabInfo.label}
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
                {headerSubtitle}
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div className="hidden md:flex items-center gap-1 bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(55, z - 10))}
                  className="p-1 text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white rounded cursor-pointer"
                  title="کوچک‌نمایی"
                >
                  <ZoomOut size={15} />
                </button>
                <span className="text-[11px] font-bold text-stone-700 dark:text-slate-200 px-1.5 tabular-nums min-w-[44px] text-center">
                  {zoom.toLocaleString('fa-IR')}٪
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(125, z + 10))}
                  className="p-1 text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white rounded cursor-pointer"
                  title="بزرگ‌نمایی"
                >
                  <ZoomIn size={15} />
                </button>
              </div>

              {onExportExcel && (
                <button
                  type="button"
                  onClick={onExportExcel}
                  disabled={isEmpty}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-700 text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
                >
                  <FileSpreadsheet size={15} />
                  <span>خروجی اکسل</span>
                </button>
              )}

              <OfficialPdfDownloadButton payload={reportParts} disabled={isEmpty} />

              <button
                type="button"
                onClick={handlePrint}
                disabled={isEmpty}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-100 text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
              >
                <Printer size={15} />
                <span>چاپ رسمی</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl text-stone-500 hover:text-stone-900 dark:text-slate-400 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                title="بستن"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* 3-Tab Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {REPORT_TABS.map((tab) => {
              const isActive = activeKind === tab.kind;
              return (
                <button
                  key={tab.kind}
                  type="button"
                  onClick={() => setActiveKind(tab.kind)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer border ${
                    isActive
                      ? 'bg-stone-900 text-white border-stone-900 dark:bg-[#ffc745] dark:text-stone-950 dark:border-[#ffc745]'
                      : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.shortLabel}
                </button>
              );
            })}
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          <aside className="w-full lg:w-[310px] shrink-0 border-b lg:border-b-0 lg:border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center gap-2 text-xs font-extrabold text-stone-800 dark:text-slate-100 pb-2 border-b border-stone-200 dark:border-slate-800">
              <SlidersHorizontal size={15} />
              <span>تنظیمات قالب و دامنه گزارش</span>
            </div>

            {/* Scope Toggle */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                دامنه ردیف‌های گزارش
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setScopeMode('ALL_PROJECT')}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    scopeMode === 'ALL_PROJECT'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  کل اقلام پروژه
                </button>
                <button
                  type="button"
                  disabled={!hasActiveFilters}
                  onClick={() => setScopeMode('ACTIVE_FILTERS')}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all disabled:opacity-40 cursor-pointer ${
                    scopeMode === 'ACTIVE_FILTERS'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  مطابق فیلتر صفحه
                </button>
              </div>
              {scopeMode === 'ACTIVE_FILTERS' && activeFiltersSummary && (
                <p className="text-[10.5px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 rounded-lg px-2.5 py-1.5 leading-relaxed">
                  فیلتر فعال: {activeFiltersSummary}
                </p>
              )}
            </div>

            {/* Orientation */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                جهت صفحه چاپ (A4)
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    orientation === 'landscape'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  افقی (Landscape)
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    orientation === 'portrait'
                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                  }`}
                >
                  عمودی (Portrait)
                </button>
              </div>
            </div>

            {/* Content Toggles */}
            <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
              <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                <span>نوار شاخص‌های کلیدی (KPI)</span>
                <input
                  type="checkbox"
                  checked={includeKpiSummary}
                  onChange={(e) => setIncludeKpiSummary(e.target.checked)}
                  className="w-4 h-4 accent-stone-900 cursor-pointer"
                />
              </label>
              {activeKind !== 'CHAPTER_SUMMARY' && (
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 cursor-pointer">
                  <span>گروه‌بندی جدول بر اساس سرفصل اصلی</span>
                  <input
                    type="checkbox"
                    checked={groupByChapter}
                    onChange={(e) => setGroupByChapter(e.target.checked)}
                    className="w-4 h-4 accent-stone-900 cursor-pointer"
                  />
                </label>
              )}
            </div>

            {/* Digital Signatures */}
            <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
              <label
                className={`flex items-center justify-between gap-2 text-xs font-medium text-stone-700 dark:text-slate-200 ${
                  isSenderSigLocked ? 'opacity-80 cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <span>درج خودکار جدول امضاهای سه‌جانبه</span>
                <input
                  type="checkbox"
                  checked={effectiveIncludeDigitalSignatures}
                  disabled={isSenderSigLocked}
                  onChange={(e) => {
                    if (!isSenderSigLocked) {
                      setIncludeDigitalSignatures(e.target.checked);
                    }
                  }}
                  className="w-4 h-4 accent-stone-900 cursor-pointer disabled:cursor-not-allowed"
                />
              </label>
              {isSenderSigLocked && (
                <p className="text-[10.5px] font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 rounded-lg px-2.5 py-1.5 leading-relaxed">
                  سند توسط شما امضا و ارسال شده است؛ تا زمان ارجاع مجدد به شما، امکان حذف امضا وجود ندارد.
                </p>
              )}
            </div>
          </aside>

          {/* Live A4 Paper Preview */}
          <main className="flex-1 min-w-0 bg-stone-200/80 dark:bg-slate-950 overflow-auto p-4 sm:p-6 flex justify-center items-start">
            {isEmpty ? (
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-8 max-w-md text-center my-auto space-y-4">
                <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
                  ردیفی برای نمایش در این گزارش یافت نشد
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  در دامنه یا فیلتر انتخاب‌شده ردیفی وجود ندارد. می‌توانید دامنه گزارش را روی «کل اقلام پروژه» یا نوع گزارش را روی «گزارش جامع» قرار دهید.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setScopeMode('ALL_PROJECT');
                    setActiveKind('COMPREHENSIVE');
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-bold cursor-pointer"
                >
                  <RotateCcw size={14} />
                  <span>نمایش کل اقلام ساختار شکست</span>
                </button>
              </div>
            ) : (
              <div
                style={{
                  width: Math.round((paperWidthPx * zoom) / 100),
                  minHeight: Math.round((paperMinHeightPx * zoom) / 100),
                }}
                className="shrink-0 transition-all duration-150"
              >
                <div
                  style={{
                    width: paperWidthPx,
                    minHeight: paperMinHeightPx,
                    transform: `scale(${zoom / 100})`,
                    transformOrigin: 'top right',
                  }}
                  className="bg-white shadow-xl border border-stone-300"
                >
                  <iframe
                    key={`cbs-disc-${activeKind}-${orientation}-${scopeMode}-${groupByChapter}-${includeKpiSummary}-${effectiveIncludeDigitalSignatures}-${scopedRows.length}`}
                    ref={iframeRef}
                    title="پیش‌نمایش گزارش رسمی کنترل مقادیر ساختار شکست"
                    srcDoc={reportParts.standaloneHtml}
                    style={{
                      width: '100%',
                      height: Math.max(paperMinHeightPx, 950),
                      border: 0,
                      display: 'block',
                      backgroundColor: '#ffffff',
                    }}
                    onLoad={() => {
                      const doc = iframeRef.current?.contentDocument;
                      if (doc && doc.body) {
                        const contentH = Math.max(
                          paperMinHeightPx,
                          doc.documentElement.scrollHeight + 24,
                        );
                        if (iframeRef.current) {
                          iframeRef.current.style.height = `${contentH}px`;
                        }
                      }
                    }}
                  />
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      <OfficialPrintPortal
        portalCss={reportParts.portalCss}
        bodyHtml={reportParts.bodyHtml}
        title={reportParts.title}
        enabled={!isEmpty}
      />
    </div>
  );
};

export default CbsDiscrepancyOfficialPrintModal;
