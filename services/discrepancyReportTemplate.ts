import {
  EstimateItem,
  ItemType,
  MetreRow,
  Project,
  VariationOrder,
} from '../types';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  OfficialSignatoryBox,
  assembleOfficialReportParts,
  escapeHtml,
  formatFaCurrency,
  formatFaNumber,
  getPriceListDisplayTitle,
  resolveAggregatedSignatories,
} from './officialReportTemplate';
import { WorkflowService } from './workflowService';
import { numberToPersianWords } from './statementsReportTemplate';

export type DiscrepancyReportKind =
  | 'COMPREHENSIVE'
  | 'ARTICLE_29'
  | 'CHAPTER_SUMMARY'
  | 'VARIATION_RECONCILIATION';

export type DiscrepancyScopeMode = 'ALL_PROJECT' | 'ACTIVE_FILTERS';
export type DiscrepancySubFilter =
  | 'ALL'
  | 'DIFF_ONLY'
  | 'OVER_25_PCT'
  | 'STARRED_NEW'
  | 'DECREASED';

export interface DiscrepancyPrintItem {
  code: string;
  description: string;
  unit: string;
  price: number;
  itemType: ItemType | string;
  independentCoefficient?: number;
  estQty: number;
  execQty: number;
  diffQty: number;
  estRaw: number;
  execRaw: number;
  diffRaw: number;
  estAmnt: number;
  execAmnt: number;
  diffAmnt: number;
  coeff: number;
  isExtra?: boolean;
  usagePercent: number;
  diffPercent: number;
  isOver125Pct: boolean;
  priceListId?: string;
}

export interface DiscrepancyArticle29Metrics {
  contractCeiling: number;
  positiveIncreaseAmnt: number;
  negativeDecreaseAmnt: number;
  starredAndNewAmnt: number;
  totalPlusAndNewAmnt: number;
  increasePct: number;
  decreasePct: number;
  starredPct: number;
  over25Count: number;
  totalRowCount: number;
  diffRowCount: number;
}

export interface DiscrepancyWorkspaceInput {
  project: Project | undefined;
  allItems: DiscrepancyPrintItem[];
  filteredUiItems: DiscrepancyPrintItem[];
  article29: DiscrepancyArticle29Metrics;
  estimates: EstimateItem[];
  metres: MetreRow[];
  variations: VariationOrder[];
  extractChapterFromRowCode: (itemCode?: string) => string;
}

export interface DiscrepancyReportConfig {
  kind: DiscrepancyReportKind;
  orientation: OfficialPrintOrientation;
  scopeMode: DiscrepancyScopeMode;
  subFilter: DiscrepancySubFilter;
  includeArticle29Bar: boolean;
  includeTypeSummaryCards: boolean;
  includePriceAndCoeffCols: boolean;
  groupByPriceListAndType: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export interface EnrichedDiscrepancyPrintItem extends DiscrepancyPrintItem {
  resolvedType: 'NORMAL' | 'STARRED' | 'INVOICE';
  unifiedPriceListId: string;
  priceListTitle: string;
  chapterCode: string;
  approvedVoDeltaQty: number;
  pendingVoDeltaQty: number;
  voNumbers: string[];
  revisedEstQty: number;
  revisedEstAmnt: number;
  unapprovedDeltaQty: number;
  unapprovedDeltaAmnt: number;
  voCoverageStatus:
    | 'MATCHED'
    | 'COVERED_BY_APPROVED_VO'
    | 'IN_VO_PROCESS'
    | 'UNCOVERED_OVERRUN'
    | 'UNDER_RUN';
}

export interface DiscrepancyChapterStat {
  priceListId: string;
  priceListTitle: string;
  chapterCode: string;
  totalRows: number;
  diffRows: number;
  over125Rows: number;
  estAmnt: number;
  execAmnt: number;
  positiveAmnt: number;
  negativeAmnt: number;
  netDiffAmnt: number;
  diffPct: number;
}

export interface DiscrepancyPriceListStat {
  priceListId: string;
  priceListTitle: string;
  totalRows: number;
  diffRows: number;
  over125Rows: number;
  estAmnt: number;
  execAmnt: number;
  netDiffAmnt: number;
  diffPct: number;
}

export interface ComputedDiscrepancyWorkspace {
  input: DiscrepancyWorkspaceInput;
  scopedItems: EnrichedDiscrepancyPrintItem[];
  over125Items: EnrichedDiscrepancyPrintItem[];
  starredAndNewItems: EnrichedDiscrepancyPrintItem[];
  decreasedItems: EnrichedDiscrepancyPrintItem[];
  chapterStats: DiscrepancyChapterStat[];
  priceListStats: DiscrepancyPriceListStat[];
  typeStats: {
    NORMAL: { count: number; est: number; exec: number; diff: number };
    STARRED: { count: number; est: number; exec: number; diff: number };
    INVOICE: { count: number; est: number; exec: number; diff: number };
  };
  totals: {
    est: number;
    exec: number;
    diff: number;
    diffPct: number;
    revisedEst: number;
    coveredByApprovedVoAmnt: number;
    inVoProcessAmnt: number;
    uncoveredOverrunAmnt: number;
  };
  signatories: OfficialSignatoryBox[];
}

const cleanCodeStr = (c?: string): string =>
  String(c || '')
    .replace(/\*/g, '')
    .trim();

const resolvePrintItemType = (
  item: DiscrepancyPrintItem,
): 'NORMAL' | 'STARRED' | 'INVOICE' => {
  const expUpper = String(item.itemType || '').toUpperCase();
  if (expUpper === 'STARRED') return 'STARRED';
  if (expUpper === 'INVOICE' || expUpper === 'NEW') return 'INVOICE';
  if (item.code && item.code.includes('*')) return 'STARRED';
  const d = String(item.description || '').toLowerCase();
  if (d.includes('ستاره') || d.includes('starred') || d.includes('قیمت توافقی')) {
    return 'STARRED';
  }
  if (d.includes('فاکتور') || d.includes('invoice') || d.includes('قیمت جدید')) {
    return 'INVOICE';
  }
  if (item.independentCoefficient && item.independentCoefficient !== 1 && item.independentCoefficient > 0) {
    return 'STARRED';
  }
  return 'NORMAL';
};

const getUnifiedPriceListId = (plId: string | undefined, project: Project | undefined): string => {
  const raw = plId || 'default';
  if (raw === 'default' && project?.priceLists && project.priceLists.length === 1) {
    return project.priceLists[0].id;
  }
  return raw;
};

const isVoFinalApproved = (vo: VariationOrder): boolean => {
  const st = WorkflowService.getStatus(vo as any) as string;
  return (
    Boolean(vo.isFinalFrozen) ||
    st === 'APPROVED_FINAL' ||
    st === 'APPROVED_BY_EMPLOYER' ||
    st === 'APPROVED'
  );
};

export const computeDiscrepancyWorkspace = (
  input: DiscrepancyWorkspaceInput,
  config: DiscrepancyReportConfig,
): ComputedDiscrepancyWorkspace => {
  const baseRaw =
    config.scopeMode === 'ACTIVE_FILTERS'
      ? input.filteredUiItems
      : input.allItems;

  const afterSubFilter = baseRaw.filter((item) => {
    const rType = resolvePrintItemType(item);
    if (config.subFilter === 'DIFF_ONLY') return Math.abs(item.diffQty) > 0.0001;
    if (config.subFilter === 'OVER_25_PCT') return Boolean(item.isOver125Pct);
    if (config.subFilter === 'STARRED_NEW') {
      return Boolean(item.isExtra || rType === 'STARRED' || rType === 'INVOICE');
    }
    if (config.subFilter === 'DECREASED') return item.diffQty < -0.0001;
    return true;
  });

  // Build Variation Order lookup per code
  const voCodeMap = new Map<
    string,
    { approvedDelta: number; pendingDelta: number; numbers: Set<string> }
  >();
  (input.variations || []).forEach((vo) => {
    const isApproved = isVoFinalApproved(vo);
    const st = WorkflowService.getStatus(vo as any) as string;
    if (st === 'REJECTED') return;
    (vo.items || []).forEach((vi) => {
      const key = cleanCodeStr(vi.code || vi.itemCode);
      if (!key) return;
      const orig = Number(vi.originalQty || 0);
      const eff = Number(vi.employerQty ?? vi.consultantQty ?? vi.contractorQty ?? orig);
      const delta = eff - orig;
      if (Math.abs(delta) < 0.0001 && !isApproved) return;
      if (!voCodeMap.has(key)) {
        voCodeMap.set(key, { approvedDelta: 0, pendingDelta: 0, numbers: new Set() });
      }
      const entry = voCodeMap.get(key)!;
      if (isApproved) entry.approvedDelta += delta;
      else entry.pendingDelta += delta;
      if (vo.number) entry.numbers.add(vo.number);
    });
  });

  let estTotal = 0;
  let execTotal = 0;
  let revisedEstTotal = 0;
  let coveredByApprovedVoAmnt = 0;
  let inVoProcessAmnt = 0;
  let uncoveredOverrunAmnt = 0;

  const typeStats = {
    NORMAL: { count: 0, est: 0, exec: 0, diff: 0 },
    STARRED: { count: 0, est: 0, exec: 0, diff: 0 },
    INVOICE: { count: 0, est: 0, exec: 0, diff: 0 },
  };

  const plMap = new Map<string, DiscrepancyPriceListStat>();
  const chMap = new Map<string, DiscrepancyChapterStat>();

  const scopedItems: EnrichedDiscrepancyPrintItem[] = afterSubFilter.map((item) => {
    const resolvedType = resolvePrintItemType(item);
    const unifiedPlId = getUnifiedPriceListId(item.priceListId, input.project);
    const plTitle = getPriceListDisplayTitle(input.project, unifiedPlId);
    const chapterCode = input.extractChapterFromRowCode(item.code) || '00';

    const voInfo = voCodeMap.get(cleanCodeStr(item.code));
    const approvedVoDeltaQty = voInfo?.approvedDelta || 0;
    const pendingVoDeltaQty = voInfo?.pendingDelta || 0;
    const revisedEstQty = Math.max(0, item.estQty + approvedVoDeltaQty);
    const mult = (Number(item.price) || 0) * (Number(item.coeff) || 1);
    const revisedEstAmnt = revisedEstQty * mult;
    const unapprovedDeltaQty = item.execQty - revisedEstQty;
    const unapprovedDeltaAmnt = item.execAmnt - revisedEstAmnt;

    let voCoverageStatus: EnrichedDiscrepancyPrintItem['voCoverageStatus'] = 'MATCHED';
    if (Math.abs(item.diffQty) <= 0.0001) {
      voCoverageStatus = 'MATCHED';
    } else if (unapprovedDeltaQty > 0.0001) {
      if (pendingVoDeltaQty >= unapprovedDeltaQty - 0.0001 && pendingVoDeltaQty > 0) {
        voCoverageStatus = 'IN_VO_PROCESS';
        inVoProcessAmnt += unapprovedDeltaAmnt;
      } else {
        voCoverageStatus = 'UNCOVERED_OVERRUN';
        uncoveredOverrunAmnt += unapprovedDeltaAmnt;
      }
    } else if (item.diffQty > 0.0001 && Math.abs(unapprovedDeltaQty) <= 0.0001) {
      voCoverageStatus = 'COVERED_BY_APPROVED_VO';
    } else if (unapprovedDeltaQty < -0.0001) {
      voCoverageStatus = 'UNDER_RUN';
    }

    if (approvedVoDeltaQty !== 0) {
      coveredByApprovedVoAmnt += approvedVoDeltaQty * mult;
    }

    estTotal += item.estAmnt || 0;
    execTotal += item.execAmnt || 0;
    revisedEstTotal += revisedEstAmnt;

    typeStats[resolvedType].count += 1;
    typeStats[resolvedType].est += item.estAmnt || 0;
    typeStats[resolvedType].exec += item.execAmnt || 0;
    typeStats[resolvedType].diff += item.diffAmnt || 0;

    // PriceList aggregation
    if (!plMap.has(unifiedPlId)) {
      plMap.set(unifiedPlId, {
        priceListId: unifiedPlId,
        priceListTitle: plTitle,
        totalRows: 0,
        diffRows: 0,
        over125Rows: 0,
        estAmnt: 0,
        execAmnt: 0,
        netDiffAmnt: 0,
        diffPct: 0,
      });
    }
    const pStat = plMap.get(unifiedPlId)!;
    pStat.totalRows += 1;
    if (Math.abs(item.diffQty) > 0.0001) pStat.diffRows += 1;
    if (item.isOver125Pct) pStat.over125Rows += 1;
    pStat.estAmnt += item.estAmnt || 0;
    pStat.execAmnt += item.execAmnt || 0;
    pStat.netDiffAmnt += item.diffAmnt || 0;

    // Chapter aggregation
    const chKey = `${unifiedPlId}::${chapterCode}`;
    if (!chMap.has(chKey)) {
      chMap.set(chKey, {
        priceListId: unifiedPlId,
        priceListTitle: plTitle,
        chapterCode,
        totalRows: 0,
        diffRows: 0,
        over125Rows: 0,
        estAmnt: 0,
        execAmnt: 0,
        positiveAmnt: 0,
        negativeAmnt: 0,
        netDiffAmnt: 0,
        diffPct: 0,
      });
    }
    const cStat = chMap.get(chKey)!;
    cStat.totalRows += 1;
    if (Math.abs(item.diffQty) > 0.0001) cStat.diffRows += 1;
    if (item.isOver125Pct) cStat.over125Rows += 1;
    cStat.estAmnt += item.estAmnt || 0;
    cStat.execAmnt += item.execAmnt || 0;
    if (item.diffAmnt > 0) cStat.positiveAmnt += item.diffAmnt;
    if (item.diffAmnt < 0) cStat.negativeAmnt += Math.abs(item.diffAmnt);
    cStat.netDiffAmnt += item.diffAmnt || 0;

    return {
      ...item,
      resolvedType,
      unifiedPriceListId: unifiedPlId,
      priceListTitle: plTitle,
      chapterCode,
      approvedVoDeltaQty,
      pendingVoDeltaQty,
      voNumbers: voInfo ? Array.from(voInfo.numbers) : [],
      revisedEstQty,
      revisedEstAmnt,
      unapprovedDeltaQty,
      unapprovedDeltaAmnt,
      voCoverageStatus,
    };
  });

  const priceListStats = Array.from(plMap.values()).map((p) => ({
    ...p,
    diffPct: p.estAmnt > 0 ? (p.netDiffAmnt / p.estAmnt) * 100 : p.execAmnt > 0 ? 100 : 0,
  }));

  const chapterStats = Array.from(chMap.values())
    .map((c) => ({
      ...c,
      diffPct: c.estAmnt > 0 ? (c.netDiffAmnt / c.estAmnt) * 100 : c.execAmnt > 0 ? 100 : 0,
    }))
    .sort((a, b) => {
      if (a.priceListTitle !== b.priceListTitle) {
        return a.priceListTitle.localeCompare(b.priceListTitle);
      }
      return a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true });
    });

  const over125Items = scopedItems.filter((i) => i.isOver125Pct);
  const starredAndNewItems = scopedItems.filter(
    (i) => i.isExtra || i.resolvedType === 'STARRED' || i.resolvedType === 'INVOICE',
  );
  const decreasedItems = scopedItems.filter((i) => i.diffQty < -0.0001);

  const signatories = resolveAggregatedSignatories(
    [...(input.estimates || []), ...(input.variations || [])],
    input.project,
    config.includeDigitalSignatures,
  );

  return {
    input,
    scopedItems,
    over125Items,
    starredAndNewItems,
    decreasedItems,
    chapterStats,
    priceListStats,
    typeStats,
    totals: {
      est: estTotal,
      exec: execTotal,
      diff: execTotal - estTotal,
      diffPct: estTotal > 0 ? ((execTotal - estTotal) / estTotal) * 100 : execTotal > 0 ? 100 : 0,
      revisedEst: revisedEstTotal,
      coveredByApprovedVoAmnt,
      inVoProcessAmnt,
      uncoveredOverrunAmnt,
    },
    signatories,
  };
};

// --- Shared Render Utilities ---
const renderInlineTag = (label: string, style?: string): string => `
  <span class="type-tag" style="${style || ''}">${escapeHtml(label)}</span>
`;

const getTypeBadgeHtml = (item: EnrichedDiscrepancyPrintItem): string => {
  if (item.resolvedType === 'STARRED') {
    return renderInlineTag('ستاره‌دار', 'background:#fefce8;border-color:#ca8a04;color:#713f12;');
  }
  if (item.resolvedType === 'INVOICE') {
    return renderInlineTag('فاکتوری / جدید', 'background:#eef2ff;border-color:#6366f1;color:#312e81;');
  }
  return renderInlineTag('پایه فهرست‌بها', 'background:#eff6ff;border-color:#60a5fa;color:#1e3a8a;');
};

const renderArticle29KpiStrip = (
  ws: ComputedDiscrepancyWorkspace,
  currency: string,
): string => {
  const a29 = ws.input.article29;
  const incStyle =
    a29.increasePct > 25
      ? 'background:#fef2f2;border-color:#dc2626;color:#991b1b;'
      : a29.increasePct > 20
        ? 'background:#fffbeb;border-color:#f59e0b;color:#92400e;'
        : 'background:#ecfdf5;border-color:#10b981;color:#065f46;';
  const decStyle =
    a29.decreasePct > 25
      ? 'background:#fef2f2;border-color:#dc2626;color:#991b1b;'
      : 'background:#f8fafc;border-color:#64748b;color:#334155;';

  return `
    <table class="formal-table compact-table" style="margin-bottom:10px;">
      <tr>
        <td style="text-align:center;padding:7px 8px;">
          <div style="font-size:7.3pt;color:#475569;font-weight:700;margin-bottom:2px;">مجموع برآورد دامنه (${escapeHtml(currency)})</div>
          <div style="font-size:10pt;font-weight:800;color:#0f172a;font-variant-numeric:tabular-nums;">${formatFaCurrency(ws.totals.est)}</div>
          <div style="font-size:6.8pt;color:#64748b;margin-top:2px;">${formatFaNumber(ws.scopedItems.length)} ردیف در گزارش</div>
        </td>
        <td style="text-align:center;padding:7px 8px;">
          <div style="font-size:7.3pt;color:#475569;font-weight:700;margin-bottom:2px;">مجموع کارکرد اجرا‌شده (${escapeHtml(currency)})</div>
          <div style="font-size:10pt;font-weight:800;color:#0f172a;font-variant-numeric:tabular-nums;">${formatFaCurrency(ws.totals.exec)}</div>
          <div style="font-size:6.8pt;color:#64748b;margin-top:2px;">تحقق مالی: <span class="num-inline">${(ws.totals.est > 0 ? (ws.totals.exec / ws.totals.est) * 100 : 100).toFixed(1)}%</span></div>
        </td>
        <td style="text-align:center;padding:7px 8px;background:#f1f5f9;">
          <div style="font-size:7.3pt;color:#334155;font-weight:700;margin-bottom:2px;">خالص مغایرت دامنه (${escapeHtml(currency)})</div>
          <div style="font-size:10pt;font-weight:800;color:${ws.totals.diff > 0 ? '#065f46' : ws.totals.diff < 0 ? '#991b1b' : '#0f172a'};font-variant-numeric:tabular-nums;direction:ltr;">
            ${ws.totals.diff > 0 ? '+' : ''}${formatFaCurrency(ws.totals.diff)}
          </div>
          <div style="font-size:6.8pt;color:#475569;margin-top:2px;">نوسان: <span class="num-inline">${ws.totals.diffPct > 0 ? '+' : ''}${ws.totals.diffPct.toFixed(1)}%</span></div>
        </td>
        <td style="text-align:center;padding:7px 8px;">
          <div style="font-size:7.3pt;color:#475569;font-weight:700;margin-bottom:2px;">سقف افزایش ماده ۲۹ (+۲۵٪)</div>
          <div>${renderInlineTag(`${a29.increasePct.toFixed(1)}% از سقف ۲۵٪`, incStyle)}</div>
          <div style="font-size:6.8pt;color:#64748b;margin-top:2px;">${formatFaCurrency(a29.totalPlusAndNewAmnt)} ${escapeHtml(currency)}</div>
        </td>
        <td style="text-align:center;padding:7px 8px;">
          <div style="font-size:7.3pt;color:#475569;font-weight:700;margin-bottom:2px;">سقف کاهش ماده ۲۹ (-۲۵٪)</div>
          <div>${renderInlineTag(`${a29.decreasePct.toFixed(1)}% از سقف ۲۵٪`, decStyle)}</div>
          <div style="font-size:6.8pt;color:#64748b;margin-top:2px;">کاهش: ${formatFaCurrency(a29.negativeDecreaseAmnt)} | بالای ۱۲۵٪: ${formatFaNumber(a29.over25Count)}</div>
        </td>
      </tr>
    </table>
  `;
};

const renderTypeSummaryStrip = (
  ws: ComputedDiscrepancyWorkspace,
  currency: string,
): string => {
  const cards = [
    { key: 'NORMAL' as const, title: 'ردیف‌های پایه فهرست بها', style: 'background:#eff6ff;border-color:#93c5fd;color:#1e3a8a;' },
    { key: 'STARRED' as const, title: 'ردیف‌های ستاره‌دار', style: 'background:#fefce8;border-color:#eab308;color:#713f12;' },
    { key: 'INVOICE' as const, title: 'اقلام فاکتوری و قیمت جدید', style: 'background:#eef2ff;border-color:#818cf8;color:#312e81;' },
  ];

  return `
    <table class="formal-table compact-table" style="margin-bottom:10px;">
      <thead>
        <tr>
          <th style="width:26%;">گروه ماهیت اقلام پیمان</th>
          <th style="width:10%;">تعداد ردیف</th>
          <th style="width:21%;">مبلغ کل برآورد (${escapeHtml(currency)})</th>
          <th style="width:21%;">مبلغ کل اجرا (${escapeHtml(currency)})</th>
          <th style="width:22%;">خالص اختلاف (${escapeHtml(currency)})</th>
        </tr>
      </thead>
      <tbody>
        ${cards
          .map((c) => {
            const st = ws.typeStats[c.key];
            return `
              <tr>
                <td class="desc-cell strong">${renderInlineTag(c.title, c.style)}</td>
                <td class="center-cell strong">${formatFaNumber(st.count)}</td>
                <td class="num-cell">${formatFaCurrency(st.est)}</td>
                <td class="num-cell strong">${formatFaCurrency(st.exec)}</td>
                <td class="num-cell strong" style="color:${st.diff > 0 ? '#065f46' : st.diff < 0 ? '#991b1b' : '#334155'};">
                  ${st.diff > 0 ? '+' : ''}${formatFaCurrency(st.diff)}
                </td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
  `;
};

const renderRowsTable = (
  items: EnrichedDiscrepancyPrintItem[],
  cfg: DiscrepancyReportConfig,
  currency: string,
  footerLabel: string,
  isCbsContract: boolean,
): string => {
  const showPrice = cfg.includePriceAndCoeffCols;
  const sumEst = items.reduce((s, r) => s + (r.estAmnt || 0), 0);
  const sumExec = items.reduce((s, r) => s + (r.execAmnt || 0), 0);
  const sumDiff = sumExec - sumEst;

  const colSpanForTotal = showPrice ? 10 : 8;

  const bodyRows = items
    .map((item, idx) => {
      const diffQtyStr = `${item.diffQty > 0 ? '+' : ''}${formatFaNumber(item.diffQty)}`;
      const diffAmntStr = `${item.diffAmnt > 0 ? '+' : ''}${formatFaCurrency(item.diffAmnt)}`;
      const qtyColor = item.diffQty > 0 ? '#065f46' : item.diffQty < 0 ? '#991b1b' : '#475569';
      const amntColor = item.diffAmnt > 0 ? '#065f46' : item.diffAmnt < 0 ? '#991b1b' : '#475569';

      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell">
            <div class="mono-code">${escapeHtml(item.code)}</div>
            <div style="margin-top:2px;">${getTypeBadgeHtml(item)}</div>
          </td>
          <td class="desc-cell">
            <div class="strong">${escapeHtml(item.description)}</div>
            <div class="row-subnote">
              ${item.isExtra ? renderInlineTag(isCbsContract ? 'فعالیت جدید CBS' : 'آیتم جدید خارج از برآورد', 'background:#fef2f2;border-color:#dc2626;color:#991b1b;') : ''}
              ${item.independentCoefficient && item.independentCoefficient !== 1 ? ` ضریب اختصاصی: ${item.independentCoefficient}` : ''}
            </div>
          </td>
          <td class="center-cell">${escapeHtml(item.unit || '---')}</td>
          ${
            showPrice
              ? `
                <td class="num-cell">${formatFaCurrency(item.price)}</td>
                <td class="num-cell">${Number(item.coeff || 1).toFixed(3)}</td>
              `
              : ''
          }
          <td class="num-cell">${formatFaNumber(item.estQty)}</td>
          <td class="num-cell strong">${formatFaNumber(item.execQty)}</td>
          <td class="num-cell strong" style="color:${qtyColor};">${diffQtyStr}</td>
          <td class="center-cell">
            <div class="num-inline strong">${Number(item.usagePercent || 0).toFixed(1)}%</div>
            ${item.isOver125Pct ? '<div style="font-size:6.8pt;color:#991b1b;font-weight:800;">عبور از ۱۲۵٪ ⚠</div>' : ''}
          </td>
          <td class="num-cell">${formatFaCurrency(item.estAmnt)}</td>
          <td class="num-cell strong">${formatFaCurrency(item.execAmnt)}</td>
          <td class="num-cell strong highlight-col" style="color:${amntColor};">${diffAmntStr}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <table class="formal-table compact-table">
      <thead>
        <tr>
          <th style="width:3.5%;">ردیف</th>
          <th style="width:10%;">${isCbsContract ? 'کد CBS و نوع' : 'کد ردیف و نوع'}</th>
          <th>شرح عملیات و مشخصات</th>
          <th style="width:5%;">واحد</th>
          ${
            showPrice
              ? `
                <th style="width:7.5%;">بهای واحد</th>
                <th style="width:5%;">ضریب</th>
              `
              : ''
          }
          <th style="width:6.5%;">مقدار برآورد</th>
          <th style="width:6.5%;">مقدار اجرا</th>
          <th style="width:6.5%;">اختلاف مقدار</th>
          <th style="width:6.5%;">٪ تحقق</th>
          <th style="width:8.5%;">مبلغ برآورد (${escapeHtml(currency)})</th>
          <th style="width:8.5%;">مبلغ اجرا (${escapeHtml(currency)})</th>
          <th style="width:9%;">مبلغ اختلاف (${escapeHtml(currency)})</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || `<tr><td colspan="${colSpanForTotal + 3}" class="empty-cell">ردیفی در این گروه یافت نشد.</td></tr>`}
        <tr class="grand-row">
          <td colspan="${colSpanForTotal}" style="text-align:left;">${escapeHtml(footerLabel)}:</td>
          <td class="num-cell">${formatFaCurrency(sumEst)}</td>
          <td class="num-cell">${formatFaCurrency(sumExec)}</td>
          <td class="num-cell strong" style="color:${sumDiff > 0 ? '#065f46' : sumDiff < 0 ? '#991b1b' : '#0f172a'};">
            ${sumDiff > 0 ? '+' : ''}${formatFaCurrency(sumDiff)}
          </td>
        </tr>
      </tbody>
    </table>
  `;
};

// --- Report 1: Comprehensive Discrepancy Report ---
const renderComprehensiveReport = (
  ws: ComputedDiscrepancyWorkspace,
  cfg: DiscrepancyReportConfig,
  currency: string,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const isCbs = ws.input.project?.contractType === 'CBS';
  const sections: string[] = [];

  if (cfg.includeArticle29Bar) {
    sections.push(renderArticle29KpiStrip(ws, currency));
  }
  if (cfg.includeTypeSummaryCards) {
    sections.push(renderTypeSummaryStrip(ws, currency));
  }

  if (ws.scopedItems.length === 0) {
    sections.push('<div class="empty-box">هیچ آیتمی مطابق دامنه و فیلترهای انتخاب‌شده یافت نشد.</div>');
  } else if (cfg.groupByPriceListAndType) {
    // Group by PriceList -> NORMAL / STARRED / INVOICE
    const plMap = new Map<
      string,
      {
        title: string;
        NORMAL: EnrichedDiscrepancyPrintItem[];
        STARRED: EnrichedDiscrepancyPrintItem[];
        INVOICE: EnrichedDiscrepancyPrintItem[];
      }
    >();

    ws.scopedItems.forEach((it) => {
      if (!plMap.has(it.unifiedPriceListId)) {
        plMap.set(it.unifiedPriceListId, {
          title: it.priceListTitle,
          NORMAL: [],
          STARRED: [],
          INVOICE: [],
        });
      }
      plMap.get(it.unifiedPriceListId)![it.resolvedType].push(it);
    });

    const typeMeta: { key: 'NORMAL' | 'STARRED' | 'INVOICE'; title: string }[] = [
      { key: 'NORMAL', title: 'ردیف‌های پایه فهرست بها' },
      { key: 'STARRED', title: 'ردیف‌های ستاره‌دار (دارای ضریب / توافقی)' },
      { key: 'INVOICE', title: 'اقلام فاکتوری و قیمت جدید' },
    ];

    let plIdx = 1;
    plMap.forEach((group) => {
      const allPlItems = [...group.NORMAL, ...group.STARRED, ...group.INVOICE];
      const plEst = allPlItems.reduce((s, r) => s + r.estAmnt, 0);
      const plExec = allPlItems.reduce((s, r) => s + r.execAmnt, 0);
      const plDiff = plExec - plEst;

      const subBlocks = typeMeta
        .map((tm) => {
          const list = group[tm.key];
          if (list.length === 0) return '';
          return `
            <div style="margin-top:8px;">
              <div class="pricelist-banner">
                <span>${escapeHtml(tm.title)}</span>
                <span>${formatFaNumber(list.length)} ردیف</span>
              </div>
              ${renderRowsTable(list, cfg, currency, `جمع بخش ${tm.title}`, isCbs)}
            </div>
          `;
        })
        .filter(Boolean)
        .join('');

      sections.push(`
        <section class="block-gap">
          <div class="section-bar">${formatFaNumber(plIdx++)}. فهرست بها: ${escapeHtml(group.title)} — خالص مغایرت: ${plDiff > 0 ? '+' : ''}${formatFaCurrency(plDiff)} ${escapeHtml(currency)}</div>
          ${subBlocks}
        </section>
      `);
    });
  } else {
    sections.push(`
      <section class="block-gap">
        <div class="section-bar">جدول جامع کنترل مغایرت مقادیر و احجام (برآورد در برابر کارکرد اجرا)</div>
        ${renderRowsTable(ws.scopedItems, cfg, currency, 'جمع کل پیمان', isCbs)}
      </section>
    `);
  }

  // Grand Totals Words Banner
  sections.push(`
    <div class="sub-note-bar block-gap keep-together" style="border:1px solid #0f172a;background:#f8fafc;padding:7px 10px;">
      <strong>جمع‌بندی کل پیمان:</strong>
      برآورد: <strong>${formatFaCurrency(ws.totals.est)} ${escapeHtml(currency)}</strong> |
      اجرا: <strong>${formatFaCurrency(ws.totals.exec)} ${escapeHtml(currency)}</strong> |
      خالص مغایرت: <strong style="color:${ws.totals.diff >= 0 ? '#065f46' : '#991b1b'};">${ws.totals.diff > 0 ? '+' : ''}${formatFaCurrency(ws.totals.diff)} ${escapeHtml(currency)}</strong>
      ${ws.totals.diff !== 0 ? ` (${escapeHtml(numberToPersianWords(Math.abs(ws.totals.diff)))} ${escapeHtml(currency)} ${ws.totals.diff > 0 ? 'افزایش' : 'کاهش'})` : ''}
    </div>
  `);

  const scopeLabel =
    cfg.scopeMode === 'ACTIVE_FILTERS'
      ? `مطابق فیلتر صفحه${cfg.activeFiltersSummary ? ` (${cfg.activeFiltersSummary})` : ''}`
      : 'کل اقلام برآورد و اجرا';

  return {
    title: 'گزارش رسمی و جامع کنترل مغایرت مقادیر، احجام و مبالغ پیمان (برآورد در برابر اجرا)',
    subTitle: `تعداد اقلام: ${formatFaNumber(ws.scopedItems.length)} ردیف | خالص مغایرت کل: ${ws.totals.diff > 0 ? '+' : ''}${formatFaCurrency(ws.totals.diff)} ${currency} (${ws.totals.diffPct > 0 ? '+' : ''}${ws.totals.diffPct.toFixed(1)}%)`,
    docCode: `PMIS-DSC-ALL-${(ws.input.project?.contractNumber || ws.input.project?.id || '001').replace(/\s+/g, '-')}`,
    scopeText: scopeLabel,
    html: sections.join(''),
  };
};

// --- Report 2: Article 29 Contractual Compliance Report ---
const renderArticle29Report = (
  ws: ComputedDiscrepancyWorkspace,
  currency: string,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const a29 = ws.input.article29;
  const max25PlusAmnt = a29.contractCeiling * 0.25;
  const max25MinusAmnt = a29.contractCeiling * 0.25;
  const max10StarredAmnt = a29.contractCeiling * 0.1;

  const plusMargin = max25PlusAmnt - a29.totalPlusAndNewAmnt;
  const minusMargin = max25MinusAmnt - a29.negativeDecreaseAmnt;
  const starredMargin = max10StarredAmnt - a29.starredAndNewAmnt;

  const pillarsTable = `
    <section class="keep-together">
      <div class="section-bar">۱. کارنامه کنترل سقف‌های قانونی ماده ۲۹ شرایط عمومی پیمان (مبلغ مبنا: ${formatFaCurrency(a29.contractCeiling)} ${escapeHtml(currency)})</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th>شاخص کنترل ماده ۲۹</th>
            <th style="width:14%;">حد مجاز قانونی</th>
            <th style="width:16%;">مبلغ واقعی فعلی (${escapeHtml(currency)})</th>
            <th style="width:11%;">درصد واقعی</th>
            <th style="width:16%;">باقیمانده ظرفیت / تجاوز</th>
            <th style="width:16%;">وضعیت تطبیق</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="desc-cell strong">جمع افزایش مقادیر ردیف‌های پایه + اقلام جدید/ستاره‌دار</td>
            <td class="center-cell strong">+۲۵٪ (${formatFaCurrency(max25PlusAmnt)})</td>
            <td class="num-cell strong">${formatFaCurrency(a29.totalPlusAndNewAmnt)}</td>
            <td class="num-cell strong">${a29.increasePct.toFixed(2)}%</td>
            <td class="num-cell" style="color:${plusMargin >= 0 ? '#065f46' : '#991b1b'};">${plusMargin >= 0 ? `ظرفیت: ${formatFaCurrency(plusMargin)}` : `تجاوز: ${formatFaCurrency(Math.abs(plusMargin))}`}</td>
            <td class="center-cell">${renderInlineTag(a29.increasePct > 25 ? 'تجاوز از سقف ۲۵٪ ⚠' : a29.increasePct > 20 ? 'نزدیک به سقف هشدار' : 'در محدوده مجاز ✓', a29.increasePct > 25 ? 'background:#fef2f2;border-color:#dc2626;color:#991b1b;' : a29.increasePct > 20 ? 'background:#fffbeb;border-color:#f59e0b;color:#92400e;' : 'background:#ecfdf5;border-color:#10b981;color:#065f46;')}</td>
          </tr>
          <tr>
            <td class="desc-cell strong">مجموع کاهش مقادیر و ردیف‌های حذف/کاهشی پیمان</td>
            <td class="center-cell strong">-۲۵٪ (${formatFaCurrency(max25MinusAmnt)})</td>
            <td class="num-cell strong">${formatFaCurrency(a29.negativeDecreaseAmnt)}</td>
            <td class="num-cell strong">${a29.decreasePct.toFixed(2)}%</td>
            <td class="num-cell" style="color:${minusMargin >= 0 ? '#065f46' : '#991b1b'};">${minusMargin >= 0 ? `ظرفیت: ${formatFaCurrency(minusMargin)}` : `تجاوز: ${formatFaCurrency(Math.abs(minusMargin))}`}</td>
            <td class="center-cell">${renderInlineTag(a29.decreasePct > 25 ? 'تجاوز از سقف کاهش ⚠' : 'در محدوده مجاز ✓', a29.decreasePct > 25 ? 'background:#fef2f2;border-color:#dc2626;color:#991b1b;' : 'background:#ecfdf5;border-color:#10b981;color:#065f46;')}</td>
          </tr>
          <tr>
            <td class="desc-cell strong">سهم کل اقلام ستاره‌دار، فاکتوری و قیمت‌های جدید پیمان</td>
            <td class="center-cell strong">۱۰٪ (${formatFaCurrency(max10StarredAmnt)})</td>
            <td class="num-cell strong">${formatFaCurrency(a29.starredAndNewAmnt)}</td>
            <td class="num-cell strong">${a29.starredPct.toFixed(2)}%</td>
            <td class="num-cell" style="color:${starredMargin >= 0 ? '#065f46' : '#991b1b'};">${starredMargin >= 0 ? `ظرفیت: ${formatFaCurrency(starredMargin)}` : `تجاوز: ${formatFaCurrency(Math.abs(starredMargin))}`}</td>
            <td class="center-cell">${renderInlineTag(a29.starredPct > 10 ? 'عبور از نصاب ۱۰٪ ⚠' : 'در نصاب مجاز ✓', a29.starredPct > 10 ? 'background:#fffbeb;border-color:#f59e0b;color:#92400e;' : 'background:#ecfdf5;border-color:#10b981;color:#065f46;')}</td>
          </tr>
          <tr>
            <td class="desc-cell strong">تعداد ردیف‌های متجاوز از ۱۲۵٪ مقدار برآورد اولیه</td>
            <td class="center-cell strong">سقف ۱۲۵٪ هر ردیف</td>
            <td class="center-cell strong">${formatFaNumber(a29.over25Count)} ردیف</td>
            <td class="num-cell">${a29.totalRowCount > 0 ? ((a29.over25Count / a29.totalRowCount) * 100).toFixed(1) : '0.0'}%</td>
            <td class="center-cell">از کل ${formatFaNumber(a29.totalRowCount)} ردیف</td>
            <td class="center-cell">${renderInlineTag(a29.over25Count > 0 ? 'نیازمند ابلاغ / تاییدیه' : 'بدون تجاوز ۱۲۵٪ ✓', a29.over25Count > 0 ? 'background:#fef2f2;border-color:#dc2626;color:#991b1b;' : 'background:#ecfdf5;border-color:#10b981;color:#065f46;')}</td>
          </tr>
        </tbody>
      </table>
    </section>
  `;

  const over125Rows = ws.over125Items
    .map((it, idx) => {
      const cap125 = it.estQty * 1.25;
      const excessOver125 = Math.max(0, it.execQty - cap125);
      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell mono-code">${escapeHtml(it.code)}</td>
          <td class="desc-cell">${escapeHtml(it.description)}</td>
          <td class="center-cell">${escapeHtml(it.unit || '---')}</td>
          <td class="num-cell">${formatFaNumber(it.estQty)}</td>
          <td class="num-cell">${formatFaNumber(cap125)}</td>
          <td class="num-cell strong">${formatFaNumber(it.execQty)}</td>
          <td class="num-cell strong" style="color:#991b1b;">+${formatFaNumber(excessOver125)}</td>
          <td class="center-cell strong">${it.usagePercent.toFixed(1)}%</td>
          <td class="num-cell strong highlight-col" style="color:#991b1b;">+${formatFaCurrency(it.diffAmnt)}</td>
        </tr>
      `;
    })
    .join('');

  const starredRows = ws.starredAndNewItems
    .map((it, idx) => `
      <tr>
        <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
        <td class="center-cell">${getTypeBadgeHtml(it)}<div class="mono-code" style="margin-top:2px;">${escapeHtml(it.code)}</div></td>
        <td class="desc-cell">${escapeHtml(it.description)}${it.isExtra ? '<div class="row-subnote">خارج از برآورد اولیه</div>' : ''}</td>
        <td class="center-cell">${escapeHtml(it.unit || '---')}</td>
        <td class="num-cell">${formatFaNumber(it.estQty)}</td>
        <td class="num-cell strong">${formatFaNumber(it.execQty)}</td>
        <td class="num-cell">${formatFaCurrency(it.estAmnt)}</td>
        <td class="num-cell strong highlight-col">${formatFaCurrency(it.execAmnt)}</td>
      </tr>
    `)
    .join('');

  return {
    title: 'گزارش قانونی کنترل سقف ماده ۲۹ شرایط عمومی پیمان، ردیف‌های بالای ۱۲۵٪ و اقلام جدید',
    subTitle: `افزایش: ${a29.increasePct.toFixed(1)}% از +۲۵٪ | کاهش: ${a29.decreasePct.toFixed(1)}% از -۲۵٪ | سهم جدید/ستاره‌دار: ${a29.starredPct.toFixed(1)}%`,
    docCode: `PMIS-DSC-A29-${(ws.input.project?.contractNumber || ws.input.project?.id || '001').replace(/\s+/g, '-')}`,
    scopeText: 'ممیزی قراردادی ماده ۲۹ و سقف ۱۲۵٪',
    html: `
      ${pillarsTable}
      <section class="block-gap">
        <div class="section-bar">۲. فهرست ردیف‌های عبورکرده از ۱۲۵٪ مقدار برآورد اولیه (${formatFaNumber(ws.over125Items.length)} ردیف)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:4%;">ردیف</th>
              <th style="width:9%;">کد</th>
              <th>شرح عملیات</th>
              <th style="width:6%;">واحد</th>
              <th style="width:8%;">برآورد پایه</th>
              <th style="width:8%;">سقف ۱۲۵٪</th>
              <th style="width:8%;">مقدار اجرا</th>
              <th style="width:9%;">مازاد بر ۱۲۵٪</th>
              <th style="width:7%;">٪ تحقق</th>
              <th style="width:12%;">اثر مالی مغایرت (${escapeHtml(currency)})</th>
            </tr>
          </thead>
          <tbody>
            ${over125Rows || '<tr><td colspan="10" class="empty-cell">هیچ ردیفی از سقف ۱۲۵٪ مقدار برآورد عبور نکرده است.</td></tr>'}
          </tbody>
        </table>
      </section>

      <section class="block-gap">
        <div class="section-bar">۳. فهرست اقلام ستاره‌دار، فاکتوری و ردیف‌های جدید خارج از برآورد (${formatFaNumber(ws.starredAndNewItems.length)} ردیف)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:4%;">ردیف</th>
              <th style="width:12%;">کد و ماهیت</th>
              <th>شرح آیتم</th>
              <th style="width:6%;">واحد</th>
              <th style="width:9%;">مقدار برآورد</th>
              <th style="width:9%;">مقدار اجرا</th>
              <th style="width:13%;">مبلغ برآورد (${escapeHtml(currency)})</th>
              <th style="width:14%;">مبلغ اجرا (${escapeHtml(currency)})</th>
            </tr>
          </thead>
          <tbody>
            ${starredRows || '<tr><td colspan="8" class="empty-cell">قلم ستاره‌دار، فاکتوری یا جدیدی ثبت نشده است.</td></tr>'}
          </tbody>
        </table>
      </section>
    `,
  };
};

// --- Report 3: Price List & Chapter Variance Breakdown ---
const renderChapterSummaryReport = (
  ws: ComputedDiscrepancyWorkspace,
  currency: string,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const plRows = ws.priceListStats
    .map(
      (p, idx) => `
      <tr>
        <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
        <td class="desc-cell strong">${escapeHtml(p.priceListTitle)}</td>
        <td class="center-cell">${formatFaNumber(p.totalRows)}</td>
        <td class="center-cell">${formatFaNumber(p.diffRows)}</td>
        <td class="center-cell strong" style="color:${p.over125Rows > 0 ? '#991b1b' : '#334155'};">${formatFaNumber(p.over125Rows)}</td>
        <td class="num-cell">${formatFaCurrency(p.estAmnt)}</td>
        <td class="num-cell strong">${formatFaCurrency(p.execAmnt)}</td>
        <td class="num-cell strong highlight-col" style="color:${p.netDiffAmnt >= 0 ? '#065f46' : '#991b1b'};">
          ${p.netDiffAmnt > 0 ? '+' : ''}${formatFaCurrency(p.netDiffAmnt)}
        </td>
        <td class="num-cell">${p.diffPct > 0 ? '+' : ''}${p.diffPct.toFixed(1)}%</td>
      </tr>
    `,
    )
    .join('');

  const chRows = ws.chapterStats
    .map(
      (c, idx) => `
      <tr>
        <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
        <td class="desc-cell">${escapeHtml(c.priceListTitle)}</td>
        <td class="center-cell mono-code">فصل ${escapeHtml(c.chapterCode)}</td>
        <td class="center-cell">${formatFaNumber(c.totalRows)}</td>
        <td class="center-cell">${formatFaNumber(c.diffRows)}</td>
        <td class="center-cell">${formatFaNumber(c.over125Rows)}</td>
        <td class="num-cell">${formatFaCurrency(c.estAmnt)}</td>
        <td class="num-cell strong">${formatFaCurrency(c.execAmnt)}</td>
        <td class="num-cell" style="color:#065f46;">+${formatFaCurrency(c.positiveAmnt)}</td>
        <td class="num-cell" style="color:#991b1b;">-${formatFaCurrency(c.negativeAmnt)}</td>
        <td class="num-cell strong highlight-col" style="color:${c.netDiffAmnt >= 0 ? '#065f46' : '#991b1b'};">
          ${c.netDiffAmnt > 0 ? '+' : ''}${formatFaCurrency(c.netDiffAmnt)}
        </td>
        <td class="num-cell">${c.diffPct > 0 ? '+' : ''}${c.diffPct.toFixed(1)}%</td>
      </tr>
    `,
    )
    .join('');

  return {
    title: 'خلاصه مدیریتی و آنالیز مغایرت مقادیر به تفکیک فهارس بها و فصول',
    subTitle: `${formatFaNumber(ws.priceListStats.length)} فهرست بها و ${formatFaNumber(ws.chapterStats.length)} فصل اجرایی | خالص مغایرت: ${ws.totals.diff > 0 ? '+' : ''}${formatFaCurrency(ws.totals.diff)} ${currency}`,
    docCode: `PMIS-DSC-CHP-${(ws.input.project?.contractNumber || ws.input.project?.id || '001').replace(/\s+/g, '-')}`,
    scopeText: 'تحلیل تجمیعی فصول و فهارس بها',
    html: `
      <section class="keep-together">
        <div class="section-bar">۱. خلاصه مغایرت کل به تفکیک فهرست‌های بهای پیمان</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:4%;">ردیف</th>
              <th>عنوان فهرست بها</th>
              <th style="width:8%;">تعداد ردیف</th>
              <th style="width:9%;">مغایرت‌دار</th>
              <th style="width:8%;">بالای ۱۲۵٪</th>
              <th style="width:13%;">جمع برآورد (${escapeHtml(currency)})</th>
              <th style="width:13%;">جمع اجرا (${escapeHtml(currency)})</th>
              <th style="width:14%;">خالص مغایرت (${escapeHtml(currency)})</th>
              <th style="width:8%;">٪ نوسان</th>
            </tr>
          </thead>
          <tbody>
            ${plRows || '<tr><td colspan="9" class="empty-cell">داده‌ای یافت نشد.</td></tr>'}
            <tr class="grand-row">
              <td colspan="5" style="text-align:left;">جمع کل فهارس بها:</td>
              <td class="num-cell">${formatFaCurrency(ws.totals.est)}</td>
              <td class="num-cell">${formatFaCurrency(ws.totals.exec)}</td>
              <td class="num-cell strong">${ws.totals.diff > 0 ? '+' : ''}${formatFaCurrency(ws.totals.diff)}</td>
              <td class="num-cell">${ws.totals.diffPct > 0 ? '+' : ''}${ws.totals.diffPct.toFixed(1)}%</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="block-gap">
        <div class="section-bar">۲. جدول تفصیلی افزایش (+)، کاهش (-) و خالص مغایرت بر اساس فصول</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:3.5%;">ردیف</th>
              <th style="width:16%;">فهرست بها</th>
              <th style="width:7%;">فصل</th>
              <th style="width:5.5%;">ردیف</th>
              <th style="width:6%;">مغایرت</th>
              <th style="width:6%;">>۱۲۵٪</th>
              <th style="width:10.5%;">برآورد (${escapeHtml(currency)})</th>
              <th style="width:10.5%;">اجرا (${escapeHtml(currency)})</th>
              <th style="width:10%;">افزایش‌ها (+)</th>
              <th style="width:10%;">کاهش‌ها (-)</th>
              <th style="width:11%;">خالص مغایرت</th>
              <th style="width:6%;">٪ انحراف</th>
            </tr>
          </thead>
          <tbody>
            ${chRows || '<tr><td colspan="12" class="empty-cell">فصلی یافت نشد.</td></tr>'}
          </tbody>
        </table>
      </section>
    `,
  };
};

// --- Report 4: Discrepancy vs Approved Variation Orders Reconciliation ---
const renderVariationReconciliationReport = (
  ws: ComputedDiscrepancyWorkspace,
  currency: string,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const statusMeta: Record<EnrichedDiscrepancyPrintItem['voCoverageStatus'], { label: string; style: string }> = {
    MATCHED: { label: 'منطبق با برآورد', style: 'background:#f8fafc;border-color:#94a3b8;color:#334155;' },
    COVERED_BY_APPROVED_VO: { label: 'پوشش با VO مصوب ✓', style: 'background:#ecfdf5;border-color:#10b981;color:#065f46;' },
    IN_VO_PROCESS: { label: 'در جریان تایید VO', style: 'background:#f0f9ff;border-color:#0284c7;color:#075985;' },
    UNCOVERED_OVERRUN: { label: 'فاقد VO — مازاد ابلاغ‌نشده ⚠', style: 'background:#fef2f2;border-color:#dc2626;color:#991b1b;' },
    UNDER_RUN: { label: 'کم‌کارکرد نسبت به برآورد اصلاحی', style: 'background:#fffbeb;border-color:#f59e0b;color:#92400e;' },
  };

  const kpiHtml = `
    <table class="formal-table compact-table" style="margin-bottom:10px;">
      <tr>
        <td style="text-align:center;padding:7px 8px;">
          <div style="font-size:7.3pt;color:#475569;font-weight:700;">برآورد اولیه پیمان (${escapeHtml(currency)})</div>
          <div style="font-size:10pt;font-weight:800;">${formatFaCurrency(ws.totals.est)}</div>
        </td>
        <td style="text-align:center;padding:7px 8px;">
          <div style="font-size:7.3pt;color:#475569;font-weight:700;">اثر دستور تغییرهای مصوب (VO)</div>
          <div style="font-size:10pt;font-weight:800;color:#075985;">${ws.totals.coveredByApprovedVoAmnt > 0 ? '+' : ''}${formatFaCurrency(ws.totals.coveredByApprovedVoAmnt)}</div>
        </td>
        <td style="text-align:center;padding:7px 8px;">
          <div style="font-size:7.3pt;color:#475569;font-weight:700;">برآورد اصلاح‌شده پیمان (${escapeHtml(currency)})</div>
          <div style="font-size:10pt;font-weight:800;">${formatFaCurrency(ws.totals.revisedEst)}</div>
        </td>
        <td style="text-align:center;padding:7px 8px;background:#fef2f2;">
          <div style="font-size:7.3pt;color:#991b1b;font-weight:700;">مازاد اجرای بدون VO مصوب</div>
          <div style="font-size:10pt;font-weight:800;color:#991b1b;">+${formatFaCurrency(ws.totals.uncoveredOverrunAmnt)}</div>
        </td>
      </tr>
    </table>
  `;

  const rowsToShow = ws.scopedItems.filter(
    (it) =>
      Math.abs(it.diffQty) > 0.0001 ||
      Math.abs(it.approvedVoDeltaQty) > 0.0001 ||
      Math.abs(it.pendingVoDeltaQty) > 0.0001,
  );

  const tableRows = rowsToShow
    .map((it, idx) => {
      const st = statusMeta[it.voCoverageStatus];
      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell mono-code">${escapeHtml(it.code)}</td>
          <td class="desc-cell">
            <div class="strong">${escapeHtml(it.description)}</div>
            ${it.voNumbers.length > 0 ? `<div class="row-subnote">دستور تغییر(ها): ${escapeHtml(it.voNumbers.join('، '))}</div>` : ''}
          </td>
          <td class="center-cell">${escapeHtml(it.unit || '---')}</td>
          <td class="num-cell">${formatFaNumber(it.estQty)}</td>
          <td class="num-cell" style="color:${it.approvedVoDeltaQty >= 0 ? '#075985' : '#991b1b'};">
            ${it.approvedVoDeltaQty > 0 ? '+' : ''}${formatFaNumber(it.approvedVoDeltaQty)}
          </td>
          <td class="num-cell strong">${formatFaNumber(it.revisedEstQty)}</td>
          <td class="num-cell strong">${formatFaNumber(it.execQty)}</td>
          <td class="num-cell strong" style="color:${it.unapprovedDeltaQty > 0.0001 ? '#991b1b' : '#065f46'};">
            ${it.unapprovedDeltaQty > 0 ? '+' : ''}${formatFaNumber(it.unapprovedDeltaQty)}
          </td>
          <td class="num-cell strong highlight-col" style="color:${it.unapprovedDeltaAmnt > 0 ? '#991b1b' : '#334155'};">
            ${it.unapprovedDeltaAmnt > 0 ? '+' : ''}${formatFaCurrency(it.unapprovedDeltaAmnt)}
          </td>
          <td class="center-cell">${renderInlineTag(st.label, st.style)}</td>
        </tr>
      `;
    })
    .join('');

  return {
    title: 'گزارش تطبیق مغایرت کارکرد اجرایی با دستور تغییر مقادیر (Variation Orders)',
    subTitle: `کنترل پوشش مجوزهای تغییر مقادیر | مازاد بدون دستور تغییر: +${formatFaCurrency(ws.totals.uncoveredOverrunAmnt)} ${currency}`,
    docCode: `PMIS-DSC-VOR-${(ws.input.project?.contractNumber || ws.input.project?.id || '001').replace(/\s+/g, '-')}`,
    scopeText: 'تطبیق مغایرت و دستور تغییر (VO)',
    html: `
      ${kpiHtml}
      <section class="block-gap">
        <div class="section-bar">جدول مقایسه برآورد اولیه، برآورد اصلاح‌شده (با VO مصوب) و کارکرد واقعی اجرا</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:3.5%;">ردیف</th>
              <th style="width:8.5%;">کد ردیف</th>
              <th>شرح آیتم و شماره دستور تغییر</th>
              <th style="width:5%;">واحد</th>
              <th style="width:7%;">برآورد اولیه</th>
              <th style="width:7.5%;">تغییر مصوب VO</th>
              <th style="width:7.5%;">برآورد اصلاحی</th>
              <th style="width:7.5%;">مقدار اجرا</th>
              <th style="width:8%;">مغایرت ابلاغ‌نشده</th>
              <th style="width:10.5%;">مبلغ ابلاغ‌نشده (${escapeHtml(currency)})</th>
              <th style="width:14%;">وضعیت پوشش VO</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows || '<tr><td colspan="11" class="empty-cell">مغایرت یا دستور تغییری برای تطبیق یافت نشد.</td></tr>'}
          </tbody>
        </table>
      </section>
    `,
  };
};

// --- Master Assembler ---
export const buildOfficialDiscrepancyReportParts = (
  project: Project | undefined,
  ws: ComputedDiscrepancyWorkspace,
  config: DiscrepancyReportConfig,
): OfficialEstimateReportParts => {
  const currency = project?.currency || 'ریال';

  let rendered: { title: string; subTitle: string; docCode: string; scopeText: string; html: string };
  if (config.kind === 'ARTICLE_29') {
    rendered = renderArticle29Report(ws, currency);
  } else if (config.kind === 'CHAPTER_SUMMARY') {
    rendered = renderChapterSummaryReport(ws, currency);
  } else if (config.kind === 'VARIATION_RECONCILIATION') {
    rendered = renderVariationReconciliationReport(ws, currency);
  } else {
    rendered = renderComprehensiveReport(ws, config, currency);
  }

  return assembleOfficialReportParts({
    project,
    reportTitle: rendered.title,
    subTitle: rendered.subTitle,
    docCode: rendered.docCode,
    scopeText: rendered.scopeText,
    orientation: config.orientation,
    innerSectionsHtml: rendered.html,
    signatories: ws.signatories,
  });
};

// --- Tailored CSV Exporter ---
export const exportDiscrepancyReportCsv = (
  project: Project | undefined,
  ws: ComputedDiscrepancyWorkspace,
  config: DiscrepancyReportConfig,
): void => {
  const escapeCsvCell = (val: unknown) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  let headers: string[] = [];
  const rows: (string | number)[][] = [];
  let filePrefix = 'Discrepancy_Report';

  if (config.kind === 'CHAPTER_SUMMARY') {
    filePrefix = 'Discrepancy_Chapter_Summary';
    headers = ['ردیف', 'فهرست بها', 'فصل', 'کل ردیف', 'مغایرت‌دار', 'بالای ۱۲۵٪', 'مبلغ برآورد', 'مبلغ اجرا', 'افزایش (+)', 'کاهش (-)', 'خالص مغایرت', 'درصد نوسان'];
    ws.chapterStats.forEach((c, idx) => {
      rows.push([
        idx + 1,
        c.priceListTitle,
        `فصل ${c.chapterCode}`,
        c.totalRows,
        c.diffRows,
        c.over125Rows,
        Math.round(c.estAmnt),
        Math.round(c.execAmnt),
        Math.round(c.positiveAmnt),
        Math.round(c.negativeAmnt),
        Math.round(c.netDiffAmnt),
        Number(c.diffPct.toFixed(2)),
      ]);
    });
  } else if (config.kind === 'VARIATION_RECONCILIATION') {
    filePrefix = 'Discrepancy_vs_VO';
    headers = ['ردیف', 'کد ردیف', 'شرح آیتم', 'واحد', 'برآورد اولیه', 'تغییر مصوب VO', 'برآورد اصلاحی', 'مقدار اجرا', 'مغایرت ابلاغ‌نشده', 'مبلغ ابلاغ‌نشده', 'شماره VO'];
    ws.scopedItems.forEach((it, idx) => {
      rows.push([
        idx + 1,
        it.code,
        it.description,
        it.unit,
        it.estQty,
        it.approvedVoDeltaQty,
        it.revisedEstQty,
        it.execQty,
        it.unapprovedDeltaQty,
        Math.round(it.unapprovedDeltaAmnt),
        it.voNumbers.join(' | '),
      ]);
    });
  } else if (config.kind === 'ARTICLE_29') {
    filePrefix = 'Discrepancy_Article29_Over125';
    headers = ['ردیف', 'کد ردیف', 'نوع آیتم', 'شرح آیتم', 'واحد', 'مقدار برآورد', 'سقف ۱۲۵٪', 'مقدار اجرا', 'درصد تحقق', 'مبلغ برآورد', 'مبلغ اجرا', 'مبلغ اختلاف'];
    const targetList = ws.over125Items.length > 0 ? ws.over125Items : ws.starredAndNewItems;
    targetList.forEach((it, idx) => {
      rows.push([
        idx + 1,
        it.code,
        it.resolvedType,
        it.description,
        it.unit,
        it.estQty,
        Number((it.estQty * 1.25).toFixed(2)),
        it.execQty,
        Number(it.usagePercent.toFixed(2)),
        Math.round(it.estAmnt),
        Math.round(it.execAmnt),
        Math.round(it.diffAmnt),
      ]);
    });
  } else {
    filePrefix = 'Discrepancy_Comprehensive';
    headers = ['ردیف', 'فهرست بها', 'کد ردیف', 'نوع آیتم', 'شرح عملیات', 'واحد', 'بهای واحد', 'ضریب', 'مقدار برآورد', 'مقدار اجرا', 'اختلاف مقدار', 'درصد تحقق', 'بالای ۱۲۵٪', 'مبلغ برآورد', 'مبلغ اجرا', 'مبلغ اختلاف'];
    ws.scopedItems.forEach((it, idx) => {
      rows.push([
        idx + 1,
        it.priceListTitle,
        it.code,
        it.resolvedType,
        it.description,
        it.unit,
        it.price,
        Number(it.coeff.toFixed(3)),
        it.estQty,
        it.execQty,
        it.diffQty,
        Number(it.usagePercent.toFixed(2)),
        it.isOver125Pct ? 'بله' : 'خیر',
        Math.round(it.estAmnt),
        Math.round(it.execAmnt),
        Math.round(it.diffAmnt),
      ]);
    });
  }

  const lines = [headers.map(escapeCsvCell).join(',')];
  rows.forEach((r) => lines.push(r.map(escapeCsvCell).join(',')));

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeProj = (project?.title || 'project').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  link.href = url;
  link.download = `${filePrefix}_${safeProj}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
