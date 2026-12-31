import {
  MaterialCatalogSetting,
  MivRecord,
  MrsRecord,
  MrvRecord,
  Project,
  StocktakingRecord,
  WorkPermit,
} from '../types';
import { WorkflowService } from './workflowService';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  OfficialSignatoryBox,
  assembleOfficialReportParts,
  escapeHtml,
  formatFaCurrency,
  formatFaNumber,
  resolveAggregatedSignatories,
} from './officialReportTemplate';
import { numberToPersianWords } from './statementsReportTemplate';
import {
  clampPercent,
  isMaterialDocApproved,
  makeMaterialSkuKey,
  normalizeMaterialName,
  resolveMaterialsOnSiteGovernance,
} from './materialsInventoryEngine';

const findBalanceForItem = <T extends { key: string; materialName: string; unit: string }>(
  rows: T[],
  materialName?: string,
  unit?: string,
): T | undefined => {
  const exactKey = makeMaterialSkuKey(materialName, unit);
  const exact = rows.find((r) => r.key === exactKey);
  if (exact) return exact;
  if (!unit || !unit.trim()) {
    const targetName = normalizeMaterialName(materialName);
    const matches = rows.filter((r) => normalizeMaterialName(r.materialName) === targetName);
    if (matches.length === 1) return matches[0];
  }
  return undefined;
};

export type MaterialReportKind =
  | 'MRS_SINGLE'
  | 'MIV_SINGLE'
  | 'BALANCE'
  | 'KARDEX'
  | 'LEDGER_ALL'
  | 'WBS_ANALYTICS';

export type MaterialLedgerSubMode =
  | 'MRS_LIST'
  | 'MIV_LIST'
  | 'MRV_LIST'
  | 'MRV_SINGLE'
  | 'STOCKTAKING_LIST'
  | 'STOCKTAKING_SINGLE';

export type MaterialScopeMode = 'ALL_PROJECT' | 'ACTIVE_FILTERS';

export interface MaterialsPrintKardexItem {
  id: string;
  date: string;
  docType: 'MRS' | 'MIV' | 'MRV' | 'STOCKTAKING';
  serialNumber: string;
  partyOrLocation: string;
  wbsCode?: string;
  qcStatus?: string;
  deltaQty: number;
  runningBalance: number;
  unit: string;
  unitPrice?: number;
  totalPrice?: number;
  statusLabel: string;
  remarks?: string;
}

export interface MaterialsPrintBalanceRow {
  key: string;
  materialName: string;
  materialType: string;
  unit: string;
  approvedIn: number;
  pendingMrsIn?: number;
  employerFreeIssueIn?: number;
  quarantineIn: number;
  rejectedIn: number;
  totalOut: number;
  pendingMivOut: number;
  totalReturned: number;
  stocktakingNet: number;
  remaining: number;
  wastageQty: number;
  weightedAvgPrice: number;
  inventoryValue: number;
  onSiteValue: number;
  totalInValue: number;
  minStockLevel: number;
  wastageLimitPercent: number;
  estimatedBoqQty: number;
  onSiteEligible: boolean;
  healthStatus: 'OK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'QUARANTINE_ONLY';
  kardex: MaterialsPrintKardexItem[];
}

export interface MaterialsReportConfig {
  kind: MaterialReportKind;
  orientation: OfficialPrintOrientation;
  selectedMrsId: string;
  selectedMivId: string;
  selectedMaterialKey: string;
  ledgerSubMode: MaterialLedgerSubMode;
  selectedMrvId: string;
  selectedStocktakingId: string;
  balanceScopeMode: MaterialScopeMode;
  includeQcDetails: boolean;
  includeFinancialColumns: boolean;
  includeOnSiteSection: boolean;
  includeWbsAndPtw: boolean;
  includeAnalyticBoqTable: boolean;
  includeAnalyticWbsTable: boolean;
  includeAnalyticOnSiteTable: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export interface MaterialsWorkspaceInput {
  project: Project | undefined;
  balanceRows: MaterialsPrintBalanceRow[];
  filteredBalanceRows: MaterialsPrintBalanceRow[];
  projectMrs: MrsRecord[];
  filteredMrs: MrsRecord[];
  projectMiv: MivRecord[];
  filteredMiv: MivRecord[];
  projectMrv: MrvRecord[];
  filteredMrv?: MrvRecord[];
  projectStocktaking: StocktakingRecord[];
  filteredStocktaking?: StocktakingRecord[];
  projectCatalog: MaterialCatalogSetting[];
  workPermits: WorkPermit[];
  cbsNodes: any[];
  financialStats: {
    totalInboundValue: number;
    invoicedInboundValue: number;
    nonInvoicedInboundValue: number;
    totalInventoryValue: number;
    totalOnSiteRemainingValue: number;
  };
  qcStats: {
    approvedQcCount: number;
    conditionalQcCount: number;
    pendingLabQcCount: number;
    rejectedQcCount: number;
  };
  healthStats: {
    totalItemsCount: number;
    lowStockCount: number;
    outOfStockCount: number;
    mrvCount: number;
    stocktakingCount: number;
  };
}

export interface ComputedWbsMaterialRow {
  wbsCode: string;
  wbsTitle: string;
  voucherCount: number;
  itemsCount: number;
  materialsSummary: string;
  totalWastage: number;
  estimatedCost: number;
}

export interface ComputedBoqWastageRow {
  key: string;
  materialName: string;
  materialType: string;
  unit: string;
  estimatedBoqQty: number;
  totalOut: number;
  boqVarianceQty: number;
  boqUsagePercent: number | null;
  wastageQty: number;
  actualWastagePercent: number;
  wastageLimitPercent: number;
  isWastageExceeded: boolean;
  isBoqExceeded: boolean;
  weightedAvgPrice: number;
  consumedValue: number;
}

export interface ComputedOnSiteMaterialRow {
  key: string;
  materialName: string;
  materialType: string;
  unit: string;
  approvedIn: number;
  totalOut: number;
  remaining: number;
  weightedAvgPrice: number;
  onSiteValue: number;
  mrsSerials: string;
}

export interface ComputedMaterialsWorkspace {
  input: MaterialsWorkspaceInput;
  targetMrs: MrsRecord | null;
  targetMiv: MivRecord | null;
  targetMrv: MrvRecord | null;
  targetStocktaking: StocktakingRecord | null;
  targetBalanceItem: MaterialsPrintBalanceRow | null;
  effectiveBalanceRows: MaterialsPrintBalanceRow[];
  effectiveMrsRows: MrsRecord[];
  effectiveMivRows: MivRecord[];
  effectiveMrvRows: MrvRecord[];
  effectiveStocktakingRows: StocktakingRecord[];
  wbsRows: ComputedWbsMaterialRow[];
  totalWbsCost: number;
  boqWastageRows: ComputedBoqWastageRow[];
  totalConsumedCost: number;
  wastageExceededCount: number;
  boqExceededCount: number;
  onSiteRows: ComputedOnSiteMaterialRow[];
  totalOnSiteValue: number;
  signatories: OfficialSignatoryBox[];
}

const QC_LABELS: Record<string, { label: string; tagClass: string }> = {
  APPROVED: { label: 'تایید کیفی (QC)', tagClass: 'background:#ecfdf5;border-color:#10b981;color:#065f46;' },
  CONDITIONAL: { label: 'تایید مشروط', tagClass: 'background:#fffbeb;border-color:#f59e0b;color:#92400e;' },
  PENDING_LAB: { label: 'قرنطینه آزمایشگاه', tagClass: 'background:#f0f9ff;border-color:#0284c7;color:#075985;' },
  REJECTED: { label: 'مردود کیفی', tagClass: 'background:#fef2f2;border-color:#dc2626;color:#991b1b;' },
};

const HEALTH_LABELS: Record<string, { label: string; style: string }> = {
  OK: { label: 'نرمال', style: 'background:#ecfdf5;border-color:#10b981;color:#065f46;' },
  LOW_STOCK: { label: 'زیر نقطه سفارش', style: 'background:#fffbeb;border-color:#f59e0b;color:#92400e;' },
  OUT_OF_STOCK: { label: 'اتمام موجودی', style: 'background:#fef2f2;border-color:#dc2626;color:#991b1b;' },
  QUARANTINE_ONLY: { label: 'قفل در قرنطینه', style: 'background:#f0f9ff;border-color:#0284c7;color:#075985;' },
};

const DOC_TYPE_LABELS: Record<string, string> = {
  MRS: 'قبض ورود (MRS)',
  MIV: 'حواله خروج (MIV)',
  MRV: 'برگشت از کارگاه (MRV)',
  STOCKTAKING: 'انبارگردانی',
};

const isApprovedForLedger = (item: any): boolean => isMaterialDocApproved(item);

const resolveMaterialSignatories = (
  docs: any[],
  project: Project | undefined,
  includeDigitalSignatures: boolean,
): OfficialSignatoryBox[] => {
  const base = resolveAggregatedSignatories(docs, project, includeDigitalSignatures);
  if (docs.length !== 1) return base;

  const single = docs[0];
  if (!single) return base;

  const patchSlot = (slotRoleKey: string, approval: any) => {
    if (!approval?.isApproved && !approval?.approved) return;
    const target = base.find((b) => b.roleKey === slotRoleKey);
    if (!target || (target.name && target.name !== '---')) return;
    target.name = approval.userName || approval.approverName || 'تایید شده';
    target.date = approval.date
      ? approval.date
      : approval.timestamp
        ? new Date(approval.timestamp).toLocaleDateString('fa-IR')
        : '';
    target.signature = approval.signature;
  };

  patchSlot('contractor_tech', single.contractorExpertApproval || single.techOfficeApproval || single.warehouseManagerApproval);
  patchSlot('contractor_head', single.contractorUnitHeadApproval);
  patchSlot('contractor_site', single.contractorSiteManagerApproval || single.siteManagerApproval);
  patchSlot('consultant_tech', single.consultantExpertApproval);
  patchSlot('consultant_head', single.consultantUnitHeadApproval || single.supervisorApproval);
  patchSlot('consultant', single.consultantSiteManagerApproval);
  patchSlot('employer_tech', single.employerExpertApproval);
  patchSlot('employer_head', single.employerUnitHeadApproval);
  patchSlot('employer', single.employerSiteManagerApproval);

  return base;
};

export const computeMaterialsWorkspace = (
  input: MaterialsWorkspaceInput,
  config: MaterialsReportConfig,
): ComputedMaterialsWorkspace => {
  const targetMrs =
    input.projectMrs.find((m) => m.id === config.selectedMrsId) ||
    input.projectMrs[0] ||
    null;

  const targetMiv =
    input.projectMiv.find((m) => m.id === config.selectedMivId) ||
    input.projectMiv[0] ||
    null;

  const targetMrv =
    input.projectMrv.find((m) => m.id === config.selectedMrvId) ||
    input.projectMrv[0] ||
    null;

  const targetStocktaking =
    input.projectStocktaking.find((m) => m.id === config.selectedStocktakingId) ||
    input.projectStocktaking[0] ||
    null;

  const targetBalanceItem =
    input.balanceRows.find((r) => r.key === config.selectedMaterialKey) ||
    input.balanceRows[0] ||
    null;

  const useFiltered = config.balanceScopeMode === 'ACTIVE_FILTERS';
  const effectiveBalanceRows = useFiltered ? input.filteredBalanceRows : input.balanceRows;
  const effectiveMrsRows = useFiltered ? input.filteredMrs : input.projectMrs;
  const effectiveMivRows = useFiltered ? input.filteredMiv : input.projectMiv;
  const effectiveMrvRows = useFiltered && input.filteredMrv ? input.filteredMrv : input.projectMrv;
  const effectiveStocktakingRows =
    useFiltered && input.filteredStocktaking ? input.filteredStocktaking : input.projectStocktaking;

  const avgPriceMap = new Map<string, number>();
  const avgPriceByNameFallback = new Map<string, number>();
  input.balanceRows.forEach((b) => {
    avgPriceMap.set(b.key, b.weightedAvgPrice || 0);
    const normName = normalizeMaterialName(b.materialName);
    if (!avgPriceByNameFallback.has(normName)) {
      avgPriceByNameFallback.set(normName, b.weightedAvgPrice || 0);
    }
  });

  const cbsTitleMap = new Map<string, string>();
  (input.cbsNodes || [])
    .filter((n) => String(n?.projectId || '') === String(input.project?.id || ''))
    .forEach((n) => {
      if (n?.code) cbsTitleMap.set(String(n.code).trim(), String(n.title || n.name || ''));
    });

  // 1. WBS Analytics across non-rejected (prefer approved, or include all approved MIVs for accurate cost ledger)
  const wbsAccMap = new Map<
    string,
    {
      wbsCode: string;
      voucherIds: Set<string>;
      itemsCount: number;
      materialQtyMap: Map<string, { qty: number; unit: string }>;
      totalWastage: number;
      estimatedCost: number;
    }
  >();

  input.projectMiv
    .filter((rec) => WorkflowService.getStatus(rec) !== 'REJECTED')
    .forEach((rec) => {
      const approved = isApprovedForLedger(rec);
      (rec.items || []).forEach((it) => {
        const wbsCode = (it.wbsCode || rec.targetWbsCode || 'بدون کد WBS (عمومی)').trim();
        if (!wbsAccMap.has(wbsCode)) {
          wbsAccMap.set(wbsCode, {
            wbsCode,
            voucherIds: new Set(),
            itemsCount: 0,
            materialQtyMap: new Map(),
            totalWastage: 0,
            estimatedCost: 0,
          });
        }
        const acc = wbsAccMap.get(wbsCode)!;
        acc.voucherIds.add(rec.id);
        acc.itemsCount += 1;

        const qty = Number(it.quantity) || 0;
        const waste = Number(it.wastageQty) || 0;
        const itemSkuKey = makeMaterialSkuKey(it.materialName, it.unit);
        const unitPrice =
          Number(it.unitPrice) ||
          avgPriceMap.get(itemSkuKey) ||
          (!it.unit?.trim() ? avgPriceByNameFallback.get(normalizeMaterialName(it.materialName)) : undefined) ||
          0;

        if (approved) {
          const matKey = `${it.materialName}__${it.unit}`;
          const prevMat = acc.materialQtyMap.get(matKey) || { qty: 0, unit: it.unit || '' };
          prevMat.qty += qty;
          acc.materialQtyMap.set(matKey, prevMat);
          acc.totalWastage += waste;
          acc.estimatedCost += qty * unitPrice;
        }
      });
    });

  // Subtract approved MRV returns from WBS buckets so WBS analytics reflects net consumption (MIV - MRV)
  (input.projectMrv || [])
    .filter((rec) => isApprovedForLedger(rec) && WorkflowService.getStatus(rec) !== 'REJECTED')
    .forEach((rec) => {
      (rec.items || []).forEach((it) => {
        const wbsCode = (it.wbsCode || rec.targetWbsCode || 'بدون کد WBS (عمومی)').trim();
        if (!wbsAccMap.has(wbsCode)) return;
        const acc = wbsAccMap.get(wbsCode)!;
        const qty = Number(it.quantity) || 0;
        if (qty <= 0) return;
        const itemSkuKey = makeMaterialSkuKey(it.materialName, it.unit);
        const unitPrice =
          Number((it as any).unitPrice) ||
          avgPriceMap.get(itemSkuKey) ||
          (!it.unit?.trim() ? avgPriceByNameFallback.get(normalizeMaterialName(it.materialName)) : undefined) ||
          0;
        const matKey = `${it.materialName}__${it.unit}`;
        const prevMat = acc.materialQtyMap.get(matKey);
        if (prevMat) {
          prevMat.qty = Math.max(0, prevMat.qty - qty);
          acc.materialQtyMap.set(matKey, prevMat);
        }
        acc.estimatedCost = Math.max(0, acc.estimatedCost - qty * unitPrice);
      });
    });

  const wbsRows: ComputedWbsMaterialRow[] = Array.from(wbsAccMap.values())
    .map((acc) => {
      const topMaterials = Array.from(acc.materialQtyMap.entries())
        .filter(([, v]) => v.qty > 0)
        .slice(0, 4)
        .map(([k, v]) => {
          const name = k.split('__')[0];
          return `${name} (${formatFaNumber(v.qty)} ${v.unit})`;
        })
        .join('، ');
      return {
        wbsCode: acc.wbsCode,
        wbsTitle: cbsTitleMap.get(acc.wbsCode) || (acc.wbsCode.includes('بدون کد') ? 'هزینه‌های عمومی کارگاه' : 'فعالیت ساختار شکست'),
        voucherCount: acc.voucherIds.size,
        itemsCount: acc.itemsCount,
        materialsSummary: topMaterials || 'در انتظار تایید حواله / برگشت‌شده',
        totalWastage: acc.totalWastage,
        estimatedCost: acc.estimatedCost,
      };
    })
    .sort((a, b) => b.estimatedCost - a.estimatedCost);

  const totalWbsCost = wbsRows.reduce((s, r) => s + r.estimatedCost, 0);

  // 2. BOQ & Wastage Analysis (strictly based on net consumption = MIV - MRV)
  let totalConsumedCost = 0;
  let wastageExceededCount = 0;
  let boqExceededCount = 0;

  const boqWastageRows: ComputedBoqWastageRow[] = input.balanceRows.map((row) => {
    const netOut = Math.max(0, (Number(row.totalOut) || 0) - (Number(row.totalReturned) || 0));
    const boqQty = row.estimatedBoqQty || 0;
    const boqVarianceQty = boqQty > 0 ? netOut - boqQty : 0;
    const boqUsagePercent = boqQty > 0 ? Math.round((netOut / boqQty) * 1000) / 10 : null;
    const isBoqExceeded = boqQty > 0 && netOut > boqQty;
    if (isBoqExceeded) boqExceededCount += 1;

    const actualWastagePercent =
      netOut > 0 ? Math.round((row.wastageQty / netOut) * 10000) / 100 : row.wastageQty > 0 ? 100 : 0;
    const wastageLimitPercent = row.wastageLimitPercent ?? 5;
    const isWastageExceeded = row.wastageQty > 0 && actualWastagePercent > wastageLimitPercent;
    if (isWastageExceeded) wastageExceededCount += 1;

    const consumedValue = netOut * (row.weightedAvgPrice || 0);
    totalConsumedCost += consumedValue;

    return {
      key: row.key,
      materialName: row.materialName,
      materialType: row.materialType,
      unit: row.unit,
      estimatedBoqQty: boqQty,
      totalOut: netOut,
      boqVarianceQty,
      boqUsagePercent,
      wastageQty: row.wastageQty,
      actualWastagePercent,
      wastageLimitPercent,
      isWastageExceeded,
      isBoqExceeded,
      weightedAvgPrice: row.weightedAvgPrice || 0,
      consumedValue,
    };
  });

  // 3. On-Site Materials (مصالح پای‌کار قابل درج در صورت‌وضعیت — مشروط به مجاز بودن ماده ۳۷ در نوع قرارداد)
  const onSiteGov = resolveMaterialsOnSiteGovernance(input.project);
  const mrsSerialsByMat = new Map<string, Set<string>>();
  if (onSiteGov.isAllowed) {
    input.projectMrs.forEach((rec) => {
      if (!isMaterialDocApproved(rec) || WorkflowService.getStatus(rec) === 'REJECTED') return;
      if (rec.supplySource === 'EMPLOYER_FREE_ISSUE') return;
      (rec.items || []).forEach((it) => {
        const qc = it.qcStatus || 'APPROVED';
        if (qc === 'PENDING_LAB' || qc === 'REJECTED') return;
        if (rec.isOnSitePayable || it.onSiteEligible) {
          const k = makeMaterialSkuKey(it.materialName, it.unit);
          if (!mrsSerialsByMat.has(k)) mrsSerialsByMat.set(k, new Set());
          mrsSerialsByMat.get(k)!.add(rec.serialNumber);
        }
      });
    });
  }

  const onSiteRows: ComputedOnSiteMaterialRow[] = onSiteGov.isAllowed
    ? input.balanceRows
        .filter((r) => r.onSiteEligible || mrsSerialsByMat.has(r.key))
        .map((r) => {
          const remQty =
            typeof (r as any).onSiteRemainingQty === 'number'
              ? Math.max(0, (r as any).onSiteRemainingQty)
              : Math.max(0, r.remaining);
          return {
            key: r.key,
            materialName: r.materialName,
            materialType: r.materialType,
            unit: r.unit,
            approvedIn: r.approvedIn,
            totalOut: r.totalOut,
            remaining: remQty,
            weightedAvgPrice: r.weightedAvgPrice,
            onSiteValue: r.onSiteValue,
            mrsSerials: Array.from(mrsSerialsByMat.get(r.key) || []).join('، ') || 'کاتالوگ پای‌کار',
          };
        })
    : [];

  const totalOnSiteValue = onSiteRows.reduce((s, r) => s + r.onSiteValue, 0);

  // Determine active signatories context
  let signatoryDocs: any[] = [
    ...input.projectMrs,
    ...input.projectMiv,
    ...input.projectMrv,
    ...input.projectStocktaking,
  ];
  if (config.kind === 'MRS_SINGLE' && targetMrs) signatoryDocs = [targetMrs];
  else if (config.kind === 'MIV_SINGLE' && targetMiv) signatoryDocs = [targetMiv];
  else if (config.kind === 'LEDGER_ALL') {
    if (config.ledgerSubMode === 'MRV_SINGLE' && targetMrv) signatoryDocs = [targetMrv];
    else if (config.ledgerSubMode === 'STOCKTAKING_SINGLE' && targetStocktaking) signatoryDocs = [targetStocktaking];
  }

  const signatories = resolveMaterialSignatories(
    signatoryDocs,
    input.project,
    config.includeDigitalSignatures,
  );

  return {
    input,
    targetMrs,
    targetMiv,
    targetMrv,
    targetStocktaking,
    targetBalanceItem,
    effectiveBalanceRows,
    effectiveMrsRows,
    effectiveMivRows,
    effectiveMrvRows,
    effectiveStocktakingRows,
    wbsRows,
    totalWbsCost,
    boqWastageRows,
    totalConsumedCost,
    wastageExceededCount,
    boqExceededCount,
    onSiteRows,
    totalOnSiteValue,
    signatories,
  };
};

// --- Helper Renders ---

const renderAmountWordsBar = (amount: number, currency: string, label: string): string => `
  <div class="resolution-box keep-together" style="margin-top:6px;border-top:1px solid #334155;background:#f8fafc;display:flex;justify-content:space-between;align-items:center;gap:12px;">
    <span><strong>${escapeHtml(label)} به حروف:</strong> ${escapeHtml(numberToPersianWords(Math.round(amount)))} ${escapeHtml(currency)}</span>
    <span class="mono-code num-inline" style="font-size:8.5pt;">${formatFaCurrency(amount)} ${escapeHtml(currency)}</span>
  </div>
`;

const renderCustodySignStrip = (boxes: { title: string; subtitle: string; actor?: string }[]): string => `
  <div class="keep-together block-gap">
    <div class="section-bar" style="background:#1e293b;border-color:#1e293b;">تاییدیه‌های اجرایی انبار و تحویل فیزیکی در کارگاه</div>
    <div style="display:grid;grid-template-columns:repeat(${boxes.length},1fr);gap:6px;border:1px solid #334155;border-top:none;padding:6px;background:#fff;">
      ${boxes
        .map(
          (b) => `
        <div style="border:1px dashed #94a3b8;padding:6px 4px;text-align:center;min-height:66px;display:flex;flex-direction:column;justify-content:space-between;">
          <div style="font-size:7.6pt;font-weight:800;color:#0f172a;border-bottom:1px solid #e2e8f0;padding-bottom:2px;">${escapeHtml(b.title)}</div>
          <div style="font-size:7.3pt;font-weight:700;color:#334155;margin:4px 0;">${escapeHtml(b.actor || '---')}</div>
          <div style="font-size:6.5pt;color:#64748b;border-top:1px dashed #cbd5e1;padding-top:2px;">${escapeHtml(b.subtitle)}</div>
        </div>
      `,
        )
        .join('')}
    </div>
  </div>
`;

// --- Report 1: Single MRS Ticket ---
const renderMrsSingleReport = (
  ws: ComputedMaterialsWorkspace,
  cfg: MaterialsReportConfig,
  currency: string,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const rec = ws.targetMrs;
  if (!rec) {
    return {
      title: 'قبض رسمی ورود و کنترل کیفی مصالح (MRS)',
      subTitle: 'سندی یافت نشد',
      docCode: 'PMIS-MAT-MRS-000',
      scopeText: 'بدون سند',
      html: `<div class="empty-box">هیچ قبض ورود مصالحی در این پروژه ثبت نشده است.</div>`,
    };
  }

  const wfLabel = WorkflowService.getStatusLabel(rec);
  const items = rec.items || [];
  let itemsSum = 0;
  let onSiteQtySum = 0;

  const avgMap = new Map<string, number>();
  ws.input.balanceRows.forEach((b) => avgMap.set(b.key, b.weightedAvgPrice));

  const itemRowsHtml = items
    .map((it, idx) => {
      const qty = Number(it.quantity) || 0;
      const uPrice = Number(it.unitPrice) || 0;
      const lineTotal = Number(it.totalPrice) || qty * uPrice;
      itemsSum += lineTotal;
      const qcKey = it.qcStatus || 'APPROVED';
      const qcInfo = QC_LABELS[qcKey] || QC_LABELS.APPROVED;
      const isOnSite = Boolean(rec.isOnSitePayable || it.onSiteEligible);
      if (isOnSite && qcKey !== 'REJECTED' && qcKey !== 'PENDING_LAB') {
        onSiteQtySum += qty;
      }

      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell">${escapeHtml(it.materialType || '---')}</td>
          <td class="desc-cell">
            <div class="strong">${escapeHtml(it.materialName)}</div>
            ${it.supplier ? `<div class="row-subnote">تامین‌کننده قلم: ${escapeHtml(it.supplier)}</div>` : ''}
          </td>
          ${cfg.includeQcDetails ? `<td class="center-cell mono-code">${escapeHtml(it.batchOrHeatNo || '---')}</td>` : ''}
          <td class="num-cell strong">${formatFaNumber(qty)}</td>
          <td class="center-cell">${escapeHtml(it.unit)}</td>
          <td class="center-cell">
            <span class="type-tag" style="${qcInfo.tagClass}">${escapeHtml(qcInfo.label)}</span>
          </td>
          ${cfg.includeQcDetails ? `<td class="center-cell mono-code">${escapeHtml(it.testSheetNo || '---')}</td>` : ''}
          ${cfg.includeOnSiteSection ? `<td class="center-cell">${isOnSite ? '<span class="type-tag" style="background:#ecfdf5;border-color:#10b981;color:#065f46;">پای‌کار</span>' : 'مصرف عادی'}</td>` : ''}
          ${cfg.includeFinancialColumns ? `<td class="num-cell">${uPrice > 0 ? formatFaCurrency(uPrice) : '---'}</td><td class="num-cell strong highlight-col">${lineTotal > 0 ? formatFaCurrency(lineTotal) : '---'}</td>` : ''}
        </tr>
      `;
    })
    .join('');

  const finalAmount = Number(rec.invoiceAmount) > 0 && itemsSum === 0 ? Number(rec.invoiceAmount) : itemsSum;
  const colCount =
    5 +
    (cfg.includeQcDetails ? 2 : 0) +
    (cfg.includeOnSiteSection ? 1 : 0) +
    (cfg.includeFinancialColumns ? 2 : 0);

  const html = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. مشخصات هویتی قبض ورود، حمل‌ونقل و اسناد مثبته خرید (MRS)</div>
      <table class="project-spec-table" style="margin-bottom:0;">
        <tr>
          <td class="spec-lbl">شماره سریال قبض</td>
          <td class="spec-val mono-code">${escapeHtml(rec.serialNumber)}</td>
          <td class="spec-lbl">تاریخ و ساعت ورود</td>
          <td class="spec-val">${escapeHtml(rec.entryDate)} ${rec.entryTime ? `| ساعت ${escapeHtml(rec.entryTime)}` : ''}</td>
        </tr>
        <tr>
          <td class="spec-lbl">تامین‌کننده / کارخانه</td>
          <td class="spec-val strong">${escapeHtml(rec.supplierName || '---')}</td>
          <td class="spec-lbl">محل تخلیه و دپو</td>
          <td class="spec-val">${escapeHtml(rec.storageLocation || 'انبار مرکزی کارگاه')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">راننده و خودرو</td>
          <td class="spec-val">${escapeHtml(rec.driverName || '---')} ${rec.vehicleType ? `(${escapeHtml(rec.vehicleType)})` : ''} ${rec.plateNumber ? `| پلاک: ${escapeHtml(rec.plateNumber)}` : ''}</td>
          <td class="spec-lbl">بارنامه و قبض باسکول</td>
          <td class="spec-val">بارنامه: ${escapeHtml(rec.waybillNumber || '---')} | باسکول: ${escapeHtml(rec.weighbridgeNumber || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">فاکتور / سند خرید</td>
          <td class="spec-val">${rec.invoiceNumber ? `شماره: ${escapeHtml(rec.invoiceNumber)}` : 'ثبت نشده'}${rec.invoiceAmount ? ` | مبلغ فاکتور: ${formatFaCurrency(rec.invoiceAmount)} ${escapeHtml(currency)}` : ''}</td>
          <td class="spec-lbl">کد WBS و وضعیت سند</td>
          <td class="spec-val">WBS: ${escapeHtml(rec.targetWbsCode || '---')} | <strong>${escapeHtml(wfLabel)}</strong></td>
        </tr>
        ${
          cfg.includeOnSiteSection
            ? `<tr>
                <td class="spec-lbl">مصالح پای‌کار صورت‌وضعیت</td>
                <td class="spec-val" colspan="3">${
                  rec.isOnSitePayable || onSiteQtySum > 0
                    ? `بله — مشمول محاسبه مصالح پای‌کار کارگاه${rec.linkedStatementId ? ` (مرتبط با صورت‌وضعیت شناسه ${escapeHtml(rec.linkedStatementId)})` : ''}`
                    : 'خیر (ورودی عادی انبار)'
                }</td>
              </tr>`
            : ''
        }
      </table>
    </section>

    <section class="block-gap">
      <div class="section-bar">۲. جدول ریز اقلام وارده و نتایج آزمون کنترل کیفیت (QC Gate)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width:4%;">ردیف</th>
            <th style="width:10%;">نوع مصالح</th>
            <th>شرح کامل مصالح و مشخصات فنی</th>
            ${cfg.includeQcDetails ? '<th style="width:10%;">شماره بچ / پارت</th>' : ''}
            <th style="width:9%;">مقدار وارده</th>
            <th style="width:7%;">واحد</th>
            <th style="width:13%;">وضعیت QC</th>
            ${cfg.includeQcDetails ? '<th style="width:10%;">شیت آزمایش</th>' : ''}
            ${cfg.includeOnSiteSection ? '<th style="width:9%;">نوع تخصیص</th>' : ''}
            ${cfg.includeFinancialColumns ? `<th style="width:10%;">بهای واحد (${escapeHtml(currency)})</th><th style="width:12%;">مبلغ کل (${escapeHtml(currency)})</th>` : ''}
          </tr>
        </thead>
        <tbody>
          ${itemRowsHtml || `<tr><td colspan="${colCount}" class="empty-cell">قلمی ثبت نشده است.</td></tr>`}
          ${
            cfg.includeFinancialColumns
              ? `<tr class="grand-row">
                  <td colspan="${colCount - 1}" style="text-align:left;">جمع کل ارزش اقلام وارده در این قبض (${escapeHtml(currency)}):</td>
                  <td class="num-cell strong">${formatFaCurrency(finalAmount)}</td>
                </tr>`
              : ''
          }
        </tbody>
      </table>
      ${cfg.includeFinancialColumns && finalAmount > 0 ? renderAmountWordsBar(finalAmount, currency, 'جمع کل ریالی قبض ورود') : ''}
      ${rec.attachmentNote ? `<div class="resolution-box keep-together" style="margin-top:6px;border-top:1px solid #334155;"><strong>توضیحات و فهرست پیوست‌ها (گواهی استاندارد، تست‌شیت و فاکتور):</strong>\n${escapeHtml(rec.attachmentNote)}</div>` : ''}
    </section>

    ${renderCustodySignStrip([
      { title: 'تحویل‌دهنده / راننده', subtitle: 'تایید تحویل محموله در باسکول', actor: rec.driverName || rec.supplierName },
      { title: 'انباردار کارگاه', subtitle: 'تایید شمارش فیزیکی و دپو', actor: rec.contractorExpertApproval?.userName || rec.techOfficeApproval?.userName },
      { title: 'مسئول کنترل کیفیت (QC)', subtitle: 'تایید تطابق فنی و شیت آزمایش' },
      { title: 'امور مالی و خرید کارگاه', subtitle: 'تطبیق فاکتور و اسناد مثبته' },
    ])}
  `;

  return {
    title: `قبض رسمی ورود و کنترل کیفی مصالح — سریال ${rec.serialNumber}`,
    subTitle: `انبار: ${rec.storageLocation || 'مرکزی'} | تاریخ ورود: ${rec.entryDate} | وضعیت: ${wfLabel}`,
    docCode: `PMIS-MAT-MRS-${String(rec.serialNumber || rec.id).replace(/\s+/g, '-')}`,
    scopeText: `قبض ورود ${rec.serialNumber}`,
    html,
  };
};

// --- Report 2: Single MIV Ticket ---
const renderMivSingleReport = (
  ws: ComputedMaterialsWorkspace,
  cfg: MaterialsReportConfig,
  currency: string,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const rec = ws.targetMiv;
  if (!rec) {
    return {
      title: 'حواله رسمی خروج و مصرف کارگاهی مصالح (MIV)',
      subTitle: 'حواله‌ای یافت نشد',
      docCode: 'PMIS-MAT-MIV-000',
      scopeText: 'بدون سند',
      html: `<div class="empty-box">هیچ حواله خروج مصالحی در این پروژه ثبت نشده است.</div>`,
    };
  }

  const wfLabel = WorkflowService.getStatusLabel(rec);

  let totalValue = 0;
  let totalWastage = 0;

  const itemRowsHtml = (rec.items || [])
    .map((it, idx) => {
      const qty = Number(it.quantity) || 0;
      const waste = Number(it.wastageQty) || 0;
      totalWastage += waste;
      const bal = findBalanceForItem(ws.input.balanceRows, it.materialName, it.unit);
      const unitPrice = Number(it.unitPrice) || bal?.weightedAvgPrice || 0;
      const lineValue = qty * unitPrice;
      totalValue += lineValue;
      const wastePct = qty > 0 ? Math.round((waste / qty) * 10000) / 100 : 0;
      const limitPct = bal?.wastageLimitPercent ?? 5;
      const exceeded = waste > 0 && wastePct > limitPct;

      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell">${escapeHtml(it.materialType || bal?.materialType || '---')}</td>
          <td class="desc-cell">
            <div class="strong">${escapeHtml(it.materialName)}</div>
            ${it.remarks ? `<div class="row-subnote">${escapeHtml(it.remarks)}</div>` : ''}
          </td>
          ${cfg.includeWbsAndPtw ? `<td class="center-cell mono-code">${escapeHtml(it.wbsCode || rec.targetWbsCode || '---')}</td>` : ''}
          <td class="num-cell strong highlight-col">${formatFaNumber(qty)}</td>
          <td class="center-cell">${escapeHtml(it.unit)}</td>
          <td class="num-cell">${formatFaNumber(waste)}</td>
          ${cfg.includeWbsAndPtw ? `<td class="num-cell" style="${exceeded ? 'color:#991b1b;font-weight:800;' : ''}">${formatFaNumber(wastePct, 2)}٪ <span style="font-size:7pt;color:#64748b;">(سقف ${formatFaNumber(limitPct)}٪)</span></td>` : ''}
          ${cfg.includeFinancialColumns ? `<td class="num-cell">${unitPrice > 0 ? formatFaCurrency(unitPrice) : '---'}</td><td class="num-cell strong">${lineValue > 0 ? formatFaCurrency(lineValue) : '---'}</td>` : ''}
        </tr>
      `;
    })
    .join('');

  const colCount = 5 + (cfg.includeWbsAndPtw ? 2 : 0) + (cfg.includeFinancialColumns ? 2 : 0);

  const html = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. مشخصات حواله خروج و مجوز مصرف در جبهه کاری (MIV)</div>
      <table class="project-spec-table" style="margin-bottom:0;">
        <tr>
          <td class="spec-lbl">شماره سریال حواله</td>
          <td class="spec-val mono-code">${escapeHtml(rec.serialNumber)}</td>
          <td class="spec-lbl">تاریخ صدور حواله</td>
          <td class="spec-val">${escapeHtml(rec.date)}</td>
        </tr>
        <tr>
          <td class="spec-lbl">تحویل‌گیرنده / سرپرست اجرا</td>
          <td class="spec-val strong">${escapeHtml(rec.requestedBy || '---')}</td>
          <td class="spec-lbl">محل مصرف / جبهه کاری</td>
          <td class="spec-val">${escapeHtml(rec.location || 'کارگاه')}</td>
        </tr>
        ${
          cfg.includeWbsAndPtw
            ? `<tr>
                <td class="spec-lbl">مجوز کار (PTW) / WBS</td>
                <td class="spec-val">PTW: <span class="mono-code">${escapeHtml(rec.linkedPermitNumber || '---')}</span> | WBS: <span class="mono-code">${escapeHtml(rec.targetWbsCode || '---')}</span></td>
                <td class="spec-lbl">صورت‌جلسه مرتبط / وضعیت</td>
                <td class="spec-val">صورت‌جلسه: ${escapeHtml(rec.linkedMinuteNumber || '---')} | <strong>${escapeHtml(wfLabel)}</strong></td>
              </tr>`
            : `<tr>
                <td class="spec-lbl">وضعیت گردش کار</td>
                <td class="spec-val" colspan="3"><strong>${escapeHtml(wfLabel)}</strong></td>
              </tr>`
        }
        ${
          rec.description
            ? `<tr>
                <td class="spec-lbl">شرح عملیات مصرفی</td>
                <td class="spec-val" colspan="3">${escapeHtml(rec.description)}</td>
              </tr>`
            : ''
        }
      </table>
    </section>

    <section class="block-gap">
      <div class="section-bar">۲. ریز مصالح تحویلی، پرت اجرایی و ارزش‌گذاری بر اساس میانگین موزون انبار</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width:4%;">ردیف</th>
            <th style="width:10%;">نوع مصالح</th>
            <th>شرح مصالح مصرفی</th>
            ${cfg.includeWbsAndPtw ? '<th style="width:10%;">کد WBS</th>' : ''}
            <th style="width:9%;">مقدار حواله</th>
            <th style="width:7%;">واحد</th>
            <th style="width:8%;">پرت / افت</th>
            ${cfg.includeWbsAndPtw ? '<th style="width:12%;">درصد پرت (به سقف مجاز)</th>' : ''}
            ${cfg.includeFinancialColumns ? `<th style="width:11%;">بهای میانگین (${escapeHtml(currency)})</th><th style="width:12%;">ارزش مصرف (${escapeHtml(currency)})</th>` : ''}
          </tr>
        </thead>
        <tbody>
          ${itemRowsHtml || `<tr><td colspan="${colCount}" class="empty-cell">آیتمی ثبت نشده است.</td></tr>`}
          <tr class="grand-row">
            <td colspan="${cfg.includeFinancialColumns ? colCount - 1 : colCount}" style="text-align:left;">
              جمع پرت کل ثبت‌شده: ${formatFaNumber(totalWastage)} ${cfg.includeFinancialColumns ? `| جمع کل ارزش ریالی مصالح خروجی (${escapeHtml(currency)}):` : ''}
            </td>
            ${cfg.includeFinancialColumns ? `<td class="num-cell strong">${formatFaCurrency(totalValue)}</td>` : ''}
          </tr>
        </tbody>
      </table>
      ${cfg.includeFinancialColumns && totalValue > 0 ? renderAmountWordsBar(totalValue, currency, 'ارزش برآوردی مصالح خروجی') : ''}
    </section>

    ${renderCustodySignStrip([
      { title: 'درخواست‌کننده / سرپرست اجرا', subtitle: 'تعهد مصرف در جبهه کاری مشخص‌شده', actor: rec.requestedBy },
      { title: 'انباردار تحویل‌دهنده', subtitle: 'تایید کسر از موجودی آزاد انبار', actor: rec.warehouseManagerApproval?.userName || rec.contractorExpertApproval?.userName },
      { title: 'تحویل‌گیرنده نهایی در کارگاه', subtitle: 'مهر و امضاء دریافت مصالح در محل', actor: rec.location },
    ])}
  `;

  return {
    title: `حواله رسمی خروج و مصرف کارگاهی مصالح — شماره ${rec.serialNumber}`,
    subTitle: `تحویل‌گیرنده: ${rec.requestedBy || '---'} | محل مصرف: ${rec.location || '---'} | وضعیت: ${wfLabel}`,
    docCode: `PMIS-MAT-MIV-${String(rec.serialNumber || rec.id).replace(/\s+/g, '-')}`,
    scopeText: `حواله ${rec.serialNumber}`,
    html,
  };
};

// --- Report 3: Comprehensive Balance & Valuation ---
const renderBalanceReport = (
  ws: ComputedMaterialsWorkspace,
  cfg: MaterialsReportConfig,
  currency: string,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const rows = ws.effectiveBalanceRows;
  const stats = ws.input.financialStats;
  const qc = ws.input.qcStats;
  const health = ws.input.healthStats;

  const totalInventoryVal = rows.reduce((s, r) => s + (r.inventoryValue || 0), 0);
  const totalOnSiteVal = rows.reduce((s, r) => s + (r.onSiteValue || 0), 0);
  const totalInVal = rows.reduce((s, r) => s + (r.totalInValue || 0), 0);

  const tableRowsHtml = rows
    .map((row, idx) => {
      const healthCfg = HEALTH_LABELS[row.healthStatus] || HEALTH_LABELS.OK;
      const netOut = Math.max(0, (Number(row.totalOut) || 0) - (Number(row.totalReturned) || 0));
      const bomPct =
        row.estimatedBoqQty > 0 ? Math.round((netOut / row.estimatedBoqQty) * 100) : null;
      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell">${escapeHtml(row.materialType)}</td>
          <td class="desc-cell">
            <span class="strong">${escapeHtml(row.materialName)}</span>
            ${cfg.includeOnSiteSection && row.onSiteEligible ? ' <span class="type-tag" style="background:#ecfdf5;border-color:#10b981;color:#065f46;">پای‌کار</span>' : ''}
            ${row.minStockLevel > 0 ? `<div class="row-subnote">نقطه سفارش: ${formatFaNumber(row.minStockLevel)} ${escapeHtml(row.unit)}</div>` : ''}
          </td>
          <td class="center-cell">${escapeHtml(row.unit)}</td>
          <td class="num-cell strong" style="color:#065f46;background:#f0fdf4;">
            ${formatFaNumber(row.approvedIn)}
            ${(row.pendingMrsIn || 0) > 0 ? `<div class="row-subnote" style="color:#b45309;">در انتظار: ${formatFaNumber(row.pendingMrsIn || 0)}</div>` : ''}
            ${(row.employerFreeIssueIn || 0) > 0 ? `<div class="row-subnote" style="color:#6d28d9;">امانی: ${formatFaNumber(row.employerFreeIssueIn || 0)}</div>` : ''}
          </td>
          ${cfg.includeQcDetails ? `<td class="num-cell">${row.quarantineIn > 0 ? formatFaNumber(row.quarantineIn) : '---'}</td><td class="num-cell" style="color:#991b1b;">${row.rejectedIn > 0 ? formatFaNumber(row.rejectedIn) : '---'}</td>` : ''}
          <td class="num-cell strong" style="color:#92400e;">${formatFaNumber(row.totalOut)}</td>
          <td class="num-cell">${formatFaNumber(row.totalReturned)}</td>
          <td class="num-cell">${row.stocktakingNet >= 0 ? `+${formatFaNumber(row.stocktakingNet)}` : formatFaNumber(row.stocktakingNet)}</td>
          <td class="num-cell strong highlight-col" style="color:${row.remaining > 0 ? '#065f46' : '#991b1b'};">${formatFaNumber(row.remaining)}</td>
          <td class="center-cell"><span class="type-tag" style="${healthCfg.style}">${escapeHtml(healthCfg.label)}</span></td>
          <td class="num-cell">${bomPct !== null ? `${formatFaNumber(bomPct)}٪` : '---'}</td>
          ${cfg.includeFinancialColumns ? `<td class="num-cell">${row.weightedAvgPrice > 0 ? formatFaCurrency(row.weightedAvgPrice) : '---'}</td><td class="num-cell strong">${formatFaCurrency(row.inventoryValue)}</td>` : ''}
        </tr>
      `;
    })
    .join('');

  const colCount =
    10 + (cfg.includeQcDetails ? 2 : 0) + (cfg.includeFinancialColumns ? 2 : 0);

  const html = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. داشبورد خلاصه ارزش‌گذاری، کنترل کیفیت (QC) و سلامت انبار کارگاه</div>
      <table class="project-spec-table" style="margin-bottom:0;">
        <tr>
          <td class="spec-lbl">ارزش موجودی آزاد فعلی</td>
          <td class="spec-val mono-code strong">${formatFaCurrency(totalInventoryVal)} ${escapeHtml(currency)}</td>
          <td class="spec-lbl">ارزش کل ورودی تاییدشده</td>
          <td class="spec-val mono-code">${formatFaCurrency(cfg.balanceScopeMode === 'ALL_PROJECT' ? stats.totalInboundValue : totalInVal)} ${escapeHtml(currency)}</td>
        </tr>
        <tr>
          <td class="spec-lbl">ارزش مصالح پای‌کار</td>
          <td class="spec-val mono-code">${formatFaCurrency(totalOnSiteVal)} ${escapeHtml(currency)}</td>
          <td class="spec-lbl">وضعیت کیفی پارت‌ها</td>
          <td class="spec-val">تایید: ${formatFaNumber(qc.approvedQcCount + qc.conditionalQcCount)} | قرنطینه: ${formatFaNumber(qc.pendingLabQcCount)} | مردود: ${formatFaNumber(qc.rejectedQcCount)}</td>
        </tr>
        <tr>
          <td class="spec-lbl">تعداد اقلام انبار</td>
          <td class="spec-val">${formatFaNumber(rows.length)} قلم کالا</td>
          <td class="spec-lbl">وضعیت هشدار نقطه سفارش</td>
          <td class="spec-val">زیر نقطه سفارش: ${formatFaNumber(health.lowStockCount)} قلم | اتمام موجودی: ${formatFaNumber(health.outOfStockCount)} قلم</td>
        </tr>
      </table>
    </section>

    <section class="block-gap">
      <div class="section-bar">۲. جدول جامع تراز کمی، گردش کیفی و ارزش‌گذاری ریالی مصالح</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width:3.5%;">ردیف</th>
            <th style="width:8%;">نوع</th>
            <th>شرح کامل کالا</th>
            <th style="width:5.5%;">واحد</th>
            <th style="width:7.5%;">وارده QC</th>
            ${cfg.includeQcDetails ? '<th style="width:6.5%;">قرنطینه</th><th style="width:6%;">مردود</th>' : ''}
            <th style="width:7.5%;">صادره (MIV)</th>
            <th style="width:6%;">برگشت (MRV)</th>
            <th style="width:6.5%;">انبارگردانی</th>
            <th style="width:8%;">مانده آزاد</th>
            <th style="width:8.5%;">وضعیت آستانه</th>
            <th style="width:6%;">مصرف/BOQ</th>
            ${cfg.includeFinancialColumns ? `<th style="width:9%;">بهای میانگین (${escapeHtml(currency)})</th><th style="width:10.5%;">ارزش کل (${escapeHtml(currency)})</th>` : ''}
          </tr>
        </thead>
        <tbody>
          ${tableRowsHtml || `<tr><td colspan="${colCount}" class="empty-cell">کالایی مطابق فیلتر انتخاب‌شده یافت نشد.</td></tr>`}
          ${
            cfg.includeFinancialColumns
              ? `<tr class="grand-row">
                  <td colspan="${colCount - 1}" style="text-align:left;">جمع کل ارزش موجودی فعلی انبار (${escapeHtml(currency)}):</td>
                  <td class="num-cell strong">${formatFaCurrency(totalInventoryVal)}</td>
                </tr>`
              : ''
          }
        </tbody>
      </table>
      ${cfg.includeFinancialColumns && totalInventoryVal > 0 ? renderAmountWordsBar(totalInventoryVal, currency, 'ارزش کل موجودی آزاد انبار') : ''}
    </section>
  `;

  return {
    title: 'گزارش جامع تراز انبار، کنترل کیفیت (QC) و ارزش‌گذاری مصالح',
    subTitle: `${formatFaNumber(rows.length)} قلم مصالح · موجودی آزاد: ${formatFaCurrency(totalInventoryVal)} ${currency}`,
    docCode: `PMIS-MAT-BAL-${(ws.input.project?.contractNumber || ws.input.project?.id || '001').replace(/\s+/g, '-')}`,
    scopeText:
      cfg.balanceScopeMode === 'ACTIVE_FILTERS' && cfg.activeFiltersSummary
        ? cfg.activeFiltersSummary
        : 'تمامی اقلام انبار پروژه',
    html,
  };
};

// --- Report 4: Kardex Stock Card ---
const renderKardexReport = (
  ws: ComputedMaterialsWorkspace,
  cfg: MaterialsReportConfig,
  currency: string,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const item = ws.targetBalanceItem;
  if (!item) {
    return {
      title: 'کاردکس تفصیلی گردش زمانی کالا (Stock Card)',
      subTitle: 'کالایی یافت نشد',
      docCode: 'PMIS-MAT-KDX-000',
      scopeText: 'بدون کالا',
      html: `<div class="empty-box">هیچ کالایی در تراز انبار این پروژه یافت نشد.</div>`,
    };
  }

  const healthCfg = HEALTH_LABELS[item.healthStatus] || HEALTH_LABELS.OK;
  const rowsHtml = (item.kardex || [])
    .map((k, idx) => {
      const inQty = k.deltaQty > 0 ? k.deltaQty : 0;
      const outQty = k.deltaQty < 0 ? Math.abs(k.deltaQty) : 0;
      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell">${escapeHtml(k.date)}</td>
          <td class="center-cell">${escapeHtml(DOC_TYPE_LABELS[k.docType] || k.docType)}</td>
          <td class="center-cell mono-code">${escapeHtml(k.serialNumber)}</td>
          <td class="desc-cell">
            <div class="strong">${escapeHtml(k.partyOrLocation || '---')}</div>
            ${k.remarks ? `<div class="row-subnote">${escapeHtml(k.remarks)}</div>` : ''}
          </td>
          ${cfg.includeWbsAndPtw ? `<td class="center-cell mono-code">${escapeHtml(k.wbsCode || '---')}</td>` : ''}
          <td class="num-cell" style="color:#065f46;font-weight:700;">${inQty > 0 ? `+${formatFaNumber(inQty)}` : '---'}</td>
          <td class="num-cell" style="color:#991b1b;font-weight:700;">${outQty > 0 ? `-${formatFaNumber(outQty)}` : '---'}</td>
          <td class="num-cell strong highlight-col">${formatFaNumber(k.runningBalance)}</td>
          ${cfg.includeFinancialColumns ? `<td class="num-cell">${k.unitPrice && k.unitPrice > 0 ? formatFaCurrency(k.unitPrice) : '---'}</td>` : ''}
          <td class="center-cell"><span class="status-text">${escapeHtml(k.statusLabel)}</span></td>
        </tr>
      `;
    })
    .join('');

  const colCount = 9 + (cfg.includeWbsAndPtw ? 1 : 0) + (cfg.includeFinancialColumns ? 1 : 0);

  const html = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. شناسنامه فنی، کنترلی و ارزش کالای کاردکس</div>
      <table class="project-spec-table" style="margin-bottom:0;">
        <tr>
          <td class="spec-lbl">نام کالا / مصالح</td>
          <td class="spec-val strong">${escapeHtml(item.materialName)} (${escapeHtml(item.materialType)})</td>
          <td class="spec-lbl">واحد سنجش / آستانه</td>
          <td class="spec-val">${escapeHtml(item.unit)} | <span class="type-tag" style="${healthCfg.style}">${escapeHtml(healthCfg.label)}</span></td>
        </tr>
        <tr>
          <td class="spec-lbl">جمع وارده QC / صادره</td>
          <td class="spec-val">وارده: ${formatFaNumber(item.approvedIn)} | صادره: ${formatFaNumber(item.totalOut)} | برگشت: ${formatFaNumber(item.totalReturned)} | تعدیل: ${formatFaNumber(item.stocktakingNet)}</td>
          <td class="spec-lbl">موجودی آزاد فعلی</td>
          <td class="spec-val strong mono-code">${formatFaNumber(item.remaining)} ${escapeHtml(item.unit)}</td>
        </tr>
        <tr>
          <td class="spec-lbl">نقطه سفارش / برآورد BOQ</td>
          <td class="spec-val">نقطه سفارش: ${item.minStockLevel > 0 ? formatFaNumber(item.minStockLevel) : 'تعیین‌نشده'} | برآورد BOQ: ${item.estimatedBoqQty > 0 ? formatFaNumber(item.estimatedBoqQty) : 'تعیین‌نشده'} | سقف پرت: ${formatFaNumber(item.wastageLimitPercent)}٪</td>
          <td class="spec-lbl">بهای میانگین / ارزش</td>
          <td class="spec-val mono-code">${formatFaCurrency(item.weightedAvgPrice)} ${escapeHtml(currency)} | ارزش: ${formatFaCurrency(item.inventoryValue)} ${escapeHtml(currency)}</td>
        </tr>
      </table>
    </section>

    <section class="block-gap">
      <div class="section-bar">۲. جدول گردش زمانی تراکنش‌ها و مانده لحظه‌ای کالا (${formatFaNumber((item.kardex || []).length)} تراکنش)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width:4%;">ردیف</th>
            <th style="width:8.5%;">تاریخ</th>
            <th style="width:12%;">نوع سند</th>
            <th style="width:10%;">شماره سند</th>
            <th>تامین‌کننده / مصرف‌کننده / محل دپو</th>
            ${cfg.includeWbsAndPtw ? '<th style="width:8%;">WBS</th>' : ''}
            <th style="width:8%;">وارده (+)</th>
            <th style="width:8%;">صادره (-)</th>
            <th style="width:9%;">مانده لحظه‌ای</th>
            ${cfg.includeFinancialColumns ? `<th style="width:9%;">بهای واحد (${escapeHtml(currency)})</th>` : ''}
            <th style="width:12%;">وضعیت / نتیجه</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || `<tr><td colspan="${colCount}" class="empty-cell">تراکنش موثری برای این کالا ثبت نشده است.</td></tr>`}
          <tr class="grand-row">
            <td colspan="${colCount - (cfg.includeFinancialColumns ? 3 : 2)}" style="text-align:left;">خلاصه نهایی کاردکس (${escapeHtml(item.materialName)}):</td>
            <td class="num-cell strong">${formatFaNumber(item.remaining)} ${escapeHtml(item.unit)}</td>
            ${cfg.includeFinancialColumns ? `<td class="num-cell strong">${formatFaCurrency(item.inventoryValue)} ${escapeHtml(currency)}</td>` : ''}
            <td class="center-cell strong">${item.onSiteEligible ? 'مشمول پای‌کار' : 'عادی'}</td>
          </tr>
        </tbody>
      </table>
    </section>
  `;

  return {
    title: `کاردکس تفصیلی گردش کالا — ${item.materialName}`,
    subTitle: `نوع: ${item.materialType} | واحد: ${item.unit} | مانده فعلی: ${formatFaNumber(item.remaining)} ${item.unit}`,
    docCode: `PMIS-MAT-KDX-${item.key.slice(0, 10).toUpperCase()}`,
    scopeText: `کاردکس ${item.materialName}`,
    html,
  };
};

// --- Report 5: Ledger & MRV / Stocktaking ---
const renderLedgerReport = (
  ws: ComputedMaterialsWorkspace,
  cfg: MaterialsReportConfig,
  currency: string,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const subMode = cfg.ledgerSubMode;

  if (subMode === 'MRV_SINGLE') {
    const rec = ws.targetMrv;
    if (!rec) {
      return {
        title: 'برگ رسمی برگشت مصالح از کارگاه به انبار (MRV)',
        subTitle: 'سندی ثبت نشده است',
        docCode: 'PMIS-MAT-MRV-000',
        scopeText: 'برگشت مصالح',
        html: `<div class="empty-box">هیچ سند برگشت مصالحی (MRV) در این پروژه ثبت نشده است.</div>`,
      };
    }
    const wfLabel = WorkflowService.getStatusLabel(rec);

    let totalVal = 0;
    const rowsHtml = (rec.items || [])
      .map((it, idx) => {
        const qty = Number(it.quantity) || 0;
        const matchedBal = findBalanceForItem(ws.input.balanceRows, it.materialName, it.unit);
        const unitPrice = Number(it.unitPrice) || matchedBal?.weightedAvgPrice || 0;
        const val = qty * unitPrice;
        totalVal += val;
        return `
          <tr>
            <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
            <td class="center-cell">${escapeHtml(it.materialType || '---')}</td>
            <td class="desc-cell"><div class="strong">${escapeHtml(it.materialName)}</div>${it.remarks ? `<div class="row-subnote">${escapeHtml(it.remarks)}</div>` : ''}</td>
            <td class="center-cell mono-code">${escapeHtml(it.wbsCode || rec.targetWbsCode || '---')}</td>
            <td class="num-cell strong highlight-col" style="color:#065f46;">+${formatFaNumber(qty)}</td>
            <td class="center-cell">${escapeHtml(it.unit)}</td>
            ${cfg.includeFinancialColumns ? `<td class="num-cell">${unitPrice > 0 ? formatFaCurrency(unitPrice) : '---'}</td><td class="num-cell strong">${val > 0 ? formatFaCurrency(val) : '---'}</td>` : ''}
          </tr>
        `;
      })
      .join('');
    const colCount = 6 + (cfg.includeFinancialColumns ? 2 : 0);

    const html = `
      <section class="keep-together block-gap">
        <div class="section-bar">۱. مشخصات برگ برگشت مصالح مازاد از کارگاه به انبار (MRV)</div>
        <table class="project-spec-table" style="margin-bottom:0;">
          <tr>
            <td class="spec-lbl">سریال برگشت (MRV)</td>
            <td class="spec-val mono-code">${escapeHtml(rec.serialNumber)}</td>
            <td class="spec-lbl">تاریخ برگشت</td>
            <td class="spec-val">${escapeHtml(rec.date)}</td>
          </tr>
          <tr>
            <td class="spec-lbl">برگشت‌دهنده / واحد</td>
            <td class="spec-val strong">${escapeHtml(rec.returnedBy || '---')}</td>
            <td class="spec-lbl">عطف به حواله (MIV)</td>
            <td class="spec-val mono-code">${escapeHtml(rec.linkedMivSerial || '---')}</td>
          </tr>
          <tr>
            <td class="spec-lbl">مبدا (جبهه کاری) / صورت‌جلسه</td>
            <td class="spec-val">${escapeHtml(rec.sourceLocation || 'کارگاه')}${rec.linkedMinuteNumber ? ` | ص.ج: <span class="mono-code">${escapeHtml(rec.linkedMinuteNumber)}</span>` : ''}</td>
            <td class="spec-lbl">انبار مقصد / وضعیت</td>
            <td class="spec-val">${escapeHtml(rec.storageLocation || 'انبار مرکزی')} | <strong>${escapeHtml(wfLabel)}</strong></td>
          </tr>
          ${rec.reason ? `<tr><td class="spec-lbl">علت برگشت مصالح</td><td class="spec-val" colspan="3">${escapeHtml(rec.reason)}</td></tr>` : ''}
        </table>
      </section>

      <section class="block-gap">
        <div class="section-bar">۲. ریز اقلام برگشتی و افزوده‌شده به موجودی آزاد انبار</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:5%;">ردیف</th>
              <th style="width:12%;">نوع</th>
              <th>شرح کالا / مصالح برگشتی</th>
              <th style="width:11%;">WBS</th>
              <th style="width:11%;">مقدار برگشتی</th>
              <th style="width:8%;">واحد</th>
              ${cfg.includeFinancialColumns ? `<th style="width:12%;">بهای انبار (${escapeHtml(currency)})</th><th style="width:13%;">ارزش برگشتی (${escapeHtml(currency)})</th>` : ''}
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || `<tr><td colspan="${colCount}" class="empty-cell">قلمی ثبت نشده است.</td></tr>`}
            ${
              cfg.includeFinancialColumns
                ? `<tr class="grand-row">
                    <td colspan="${colCount - 1}" style="text-align:left;">جمع کل ارزش مصالح برگشتی به انبار (${escapeHtml(currency)}):</td>
                    <td class="num-cell strong">${formatFaCurrency(totalVal)}</td>
                  </tr>`
                : ''
            }
          </tbody>
        </table>
      </section>

      ${renderCustodySignStrip([
        { title: 'تحویل‌دهنده از کارگاه', subtitle: 'امضاء سرپرست جبهه کاری', actor: rec.returnedBy },
        { title: 'انباردار تحویل‌گیرنده', subtitle: 'تایید سلامت فیزیکی و بازگشت به دپو', actor: rec.storageLocation },
        { title: 'کنترل کیفی / دفتر فنی', subtitle: 'تطبیق با حواله و WBS مبدا' },
      ])}
    `;
    return {
      title: `برگ رسمی برگشت مصالح به انبار (MRV) — سریال ${rec.serialNumber}`,
      subTitle: `مبدا: ${rec.sourceLocation || 'کارگاه'} ← مقصد: ${rec.storageLocation || 'انبار'} | وضعیت: ${wfLabel}`,
      docCode: `PMIS-MAT-MRV-${String(rec.serialNumber || rec.id).replace(/\s+/g, '-')}`,
      scopeText: `برگشت ${rec.serialNumber}`,
      html,
    };
  }

  if (subMode === 'STOCKTAKING_SINGLE') {
    const rec = ws.targetStocktaking;
    if (!rec) {
      return {
        title: 'صورت‌جلسه رسمی انبارگردانی و تعدیل موجودی',
        subTitle: 'سندی ثبت نشده است',
        docCode: 'PMIS-MAT-STK-000',
        scopeText: 'انبارگردانی',
        html: `<div class="empty-box">هیچ صورت‌جلسه انبارگردانی در این پروژه ثبت نشده است.</div>`,
      };
    }
    const wfLabel = WorkflowService.getStatusLabel(rec);

    let netDiffValue = 0;
    const rowsHtml = (rec.items || [])
      .map((it, idx) => {
        const diff = Number(it.diffQty) || 0;
        const matchedBal = findBalanceForItem(ws.input.balanceRows, it.materialName, it.unit);
        const unitPrice = matchedBal?.weightedAvgPrice || 0;
        const diffVal = diff * unitPrice;
        netDiffValue += diffVal;
        return `
          <tr>
            <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
            <td class="center-cell">${escapeHtml(it.materialType || '---')}</td>
            <td class="desc-cell"><div class="strong">${escapeHtml(it.materialName)}</div>${it.reason ? `<div class="row-subnote">علت: ${escapeHtml(it.reason)}</div>` : ''}</td>
            <td class="center-cell">${escapeHtml(it.unit)}</td>
            <td class="num-cell">${formatFaNumber(it.bookQty)}</td>
            <td class="num-cell strong">${formatFaNumber(it.countedQty)}</td>
            <td class="num-cell strong highlight-col" style="color:${diff > 0 ? '#065f46' : diff < 0 ? '#991b1b' : '#475569'};">
              ${diff > 0 ? `+${formatFaNumber(diff)}` : formatFaNumber(diff)}
            </td>
            ${cfg.includeFinancialColumns ? `<td class="num-cell">${formatFaCurrency(diffVal)}</td>` : ''}
          </tr>
        `;
      })
      .join('');
    const colCount = 7 + (cfg.includeFinancialColumns ? 1 : 0);

    const html = `
      <section class="keep-together block-gap">
        <div class="section-bar">۱. مشخصات صورت‌جلسه انبارگردانی و شمارش فیزیکی</div>
        <table class="project-spec-table" style="margin-bottom:0;">
          <tr>
            <td class="spec-lbl">سریال انبارگردانی</td>
            <td class="spec-val mono-code">${escapeHtml(rec.serialNumber)}</td>
            <td class="spec-lbl">تاریخ شمارش</td>
            <td class="spec-val">${escapeHtml(rec.date)}</td>
          </tr>
          <tr>
            <td class="spec-lbl">مسئول شمارش / تیم</td>
            <td class="spec-val strong">${escapeHtml(rec.countManager || '---')}</td>
            <td class="spec-lbl">محل انبار / وضعیت</td>
            <td class="spec-val">${escapeHtml(rec.storageLocation || 'انبار مرکزی')} | <strong>${escapeHtml(wfLabel)}</strong></td>
          </tr>
          ${rec.description ? `<tr><td class="spec-lbl">توضیحات جلسه شمارش</td><td class="spec-val" colspan="3">${escapeHtml(rec.description)}</td></tr>` : ''}
        </table>
      </section>

      <section class="block-gap">
        <div class="section-bar">۲. جدول تطبیق موجودی دفتری و شمارش فیزیکی (تعیین کسری و اضافی انبار)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:5%;">ردیف</th>
              <th style="width:11%;">نوع</th>
              <th>شرح کالا و علت مغایرت</th>
              <th style="width:8%;">واحد</th>
              <th style="width:11%;">موجودی دفتری</th>
              <th style="width:11%;">شمارش فیزیکی</th>
              <th style="width:12%;">اختلاف (کسری/اضافی)</th>
              ${cfg.includeFinancialColumns ? `<th style="width:14%;">ارزش مغایرت (${escapeHtml(currency)})</th>` : ''}
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || `<tr><td colspan="${colCount}" class="empty-cell">ردیفی ثبت نشده است.</td></tr>`}
            ${
              cfg.includeFinancialColumns
                ? `<tr class="grand-row">
                    <td colspan="${colCount - 1}" style="text-align:left;">خالص ارزش ریالی مغایرت انبارگردانی (${escapeHtml(currency)}):</td>
                    <td class="num-cell strong">${formatFaCurrency(netDiffValue)}</td>
                  </tr>`
                : ''
            }
          </tbody>
        </table>
      </section>

      ${renderCustodySignStrip([
        { title: 'مسئول انبارگردانی', subtitle: 'امضاء شمارشگر اول و ثبت ارقام', actor: rec.countManager },
        { title: 'انباردار پروژه', subtitle: 'تایید تطبیق چیدمان فیزیکی', actor: rec.storageLocation },
        { title: 'نماینده مالی / نظارت کارگاه', subtitle: 'تایید کسری یا اضافی دفتری' },
      ])}
    `;
    return {
      title: `صورت‌جلسه رسمی انبارگردانی — سریال ${rec.serialNumber}`,
      subTitle: `انبار: ${rec.storageLocation || 'مرکزی'} | تاریخ: ${rec.date} | وضعیت: ${wfLabel}`,
      docCode: `PMIS-MAT-STK-${String(rec.serialNumber || rec.id).replace(/\s+/g, '-')}`,
      scopeText: `انبارگردانی ${rec.serialNumber}`,
      html,
    };
  }

  if (subMode === 'MIV_LIST') {
    const list = ws.effectiveMivRows;

    let grandVal = 0;
    const rowsHtml = list
      .map((rec, idx) => {
        const val = (rec.items || []).reduce((s, it) => {
          const matchedBal = findBalanceForItem(ws.input.balanceRows, it.materialName, it.unit);
          const p = Number(it.unitPrice) || matchedBal?.weightedAvgPrice || 0;
          return s + (Number(it.quantity) || 0) * p;
        }, 0);
        grandVal += val;
        const itemsTxt = (rec.items || [])
          .map((i) => `${i.materialName} (${formatFaNumber(i.quantity)} ${i.unit}${i.wastageQty ? ` · پرت ${formatFaNumber(i.wastageQty)}` : ''})`)
          .join('، ');
        return `
          <tr>
            <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
            <td class="center-cell mono-code">${escapeHtml(rec.serialNumber)}</td>
            <td class="center-cell">${escapeHtml(rec.date)}</td>
            <td class="desc-cell"><div class="strong">${escapeHtml(rec.requestedBy)}</div><div class="row-subnote">${escapeHtml(rec.location || '---')}</div></td>
            ${cfg.includeWbsAndPtw ? `<td class="center-cell mono-code">${escapeHtml(rec.targetWbsCode || '---')}${rec.linkedPermitNumber ? `<div class="row-subnote">PTW: ${escapeHtml(rec.linkedPermitNumber)}</div>` : ''}</td>` : ''}
            <td class="desc-cell">${escapeHtml(itemsTxt || '---')}</td>
            ${cfg.includeFinancialColumns ? `<td class="num-cell strong">${val > 0 ? formatFaCurrency(val) : '---'}</td>` : ''}
            <td class="center-cell"><span class="status-text">${escapeHtml(WorkflowService.getStatusLabel(rec))}</span></td>
          </tr>
        `;
      })
      .join('');
    const colCount = 6 + (cfg.includeWbsAndPtw ? 1 : 0) + (cfg.includeFinancialColumns ? 1 : 0);

    return {
      title: 'دفتر تجمعی حواله‌های خروج و مصرف کارگاهی مصالح (MIV)',
      subTitle: `${formatFaNumber(list.length)} حواله ثبت‌شده در پروژه`,
      docCode: `PMIS-MAT-MIV-ALL`,
      scopeText: cfg.balanceScopeMode === 'ACTIVE_FILTERS' && cfg.activeFiltersSummary ? cfg.activeFiltersSummary : 'کل حواله‌های خروج',
      html: `
        <section class="block-gap">
          <div class="section-bar">فهرست جامع حواله‌های خروج مصالح از انبار (MIV Ledger)</div>
          <table class="formal-table compact-table">
            <thead>
              <tr>
                <th style="width:4%;">ردیف</th>
                <th style="width:10%;">شماره حواله</th>
                <th style="width:9%;">تاریخ</th>
                <th style="width:16%;">تحویل‌گیرنده و محل مصرف</th>
                ${cfg.includeWbsAndPtw ? '<th style="width:10%;">WBS / PTW</th>' : ''}
                <th>شرح اقلام مصرفی و پرت</th>
                ${cfg.includeFinancialColumns ? `<th style="width:12%;">ارزش برآوردی (${escapeHtml(currency)})</th>` : ''}
                <th style="width:12%;">وضعیت تایید</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || `<tr><td colspan="${colCount}" class="empty-cell">حواله‌ای ثبت نشده است.</td></tr>`}
              ${cfg.includeFinancialColumns ? `<tr class="grand-row"><td colspan="${colCount - 2}" style="text-align:left;">جمع کل ارزش حواله‌های فهرست (${escapeHtml(currency)}):</td><td class="num-cell strong">${formatFaCurrency(grandVal)}</td><td></td></tr>` : ''}
            </tbody>
          </table>
        </section>
      `,
    };
  }

  if (subMode === 'MRV_LIST') {
    const list = ws.effectiveMrvRows;
    const rowsHtml = list
      .map((rec, idx) => `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell mono-code">${escapeHtml(rec.serialNumber)}</td>
          <td class="center-cell">${escapeHtml(rec.date)}</td>
          <td class="desc-cell"><div class="strong">${escapeHtml(rec.returnedBy)}</div><div class="row-subnote">از ${escapeHtml(rec.sourceLocation || 'کارگاه')} به ${escapeHtml(rec.storageLocation || 'انبار')}</div></td>
          <td class="center-cell mono-code">${escapeHtml(rec.linkedMivSerial || '---')}${rec.linkedMinuteNumber ? `<div class="row-subnote">ص.ج: ${escapeHtml(rec.linkedMinuteNumber)}</div>` : ''}</td>
          <td class="desc-cell">${escapeHtml((rec.items || []).map((i) => `${i.materialName} (+${formatFaNumber(i.quantity)} ${i.unit})`).join('، '))}</td>
          <td class="center-cell"><span class="status-text">${escapeHtml(WorkflowService.getStatusLabel(rec))}</span></td>
        </tr>
      `)
      .join('');
    return {
      title: 'دفتر تجمعی برگشت مصالح از کارگاه به انبار (MRV)',
      subTitle: `${formatFaNumber(list.length)} سند برگشت ثبت‌شده`,
      docCode: 'PMIS-MAT-MRV-ALL',
      scopeText: cfg.balanceScopeMode === 'ACTIVE_FILTERS' && cfg.activeFiltersSummary ? cfg.activeFiltersSummary : 'کل اسناد برگشت مصالح',
      html: `
        <section class="block-gap">
          <div class="section-bar">فهرست جامع اسناد برگشت مصالح مازاد به انبار (MRV Ledger)</div>
          <table class="formal-table compact-table">
            <thead>
              <tr>
                <th style="width:5%;">ردیف</th>
                <th style="width:11%;">سریال برگشت</th>
                <th style="width:10%;">تاریخ</th>
                <th style="width:18%;">برگشت‌دهنده / مبدا و مقصد</th>
                <th style="width:11%;">عطف به MIV</th>
                <th>اقلام برگشتی</th>
                <th style="width:13%;">وضعیت سند</th>
              </tr>
            </thead>
            <tbody>${rowsHtml || '<tr><td colspan="7" class="empty-cell">برگ برگشت مصالحی ثبت نشده است.</td></tr>'}</tbody>
          </table>
        </section>
      `,
    };
  }

  if (subMode === 'STOCKTAKING_LIST') {
    const list = ws.effectiveStocktakingRows;
    const rowsHtml = list
      .map((rec, idx) => `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell mono-code">${escapeHtml(rec.serialNumber)}</td>
          <td class="center-cell">${escapeHtml(rec.date)}</td>
          <td class="desc-cell"><div class="strong">${escapeHtml(rec.countManager)}</div><div class="row-subnote">${escapeHtml(rec.storageLocation || '---')}</div></td>
          <td class="desc-cell">${escapeHtml((rec.items || []).map((i) => `${i.materialName}: دفتری ${formatFaNumber(i.bookQty)} ← شمارش ${formatFaNumber(i.countedQty)} (مغایرت ${i.diffQty > 0 ? `+${formatFaNumber(i.diffQty)}` : formatFaNumber(i.diffQty)})`).join(' | '))}</td>
          <td class="center-cell"><span class="status-text">${escapeHtml(WorkflowService.getStatusLabel(rec))}</span></td>
        </tr>
      `)
      .join('');
    return {
      title: 'دفتر تجمعی صورت‌جلسات انبارگردانی و مغایرت‌گیری',
      subTitle: `${formatFaNumber(list.length)} صورت‌جلسه شمارش ثبت‌شده`,
      docCode: 'PMIS-MAT-STK-ALL',
      scopeText: cfg.balanceScopeMode === 'ACTIVE_FILTERS' && cfg.activeFiltersSummary ? cfg.activeFiltersSummary : 'کل صورت‌جلسات انبارگردانی',
      html: `
        <section class="block-gap">
          <div class="section-bar">فهرست جامع صورت‌جلسات انبارگردانی و تعدیل دفتری</div>
          <table class="formal-table compact-table">
            <thead>
              <tr>
                <th style="width:5%;">ردیف</th>
                <th style="width:11%;">سریال</th>
                <th style="width:10%;">تاریخ</th>
                <th style="width:17%;">مسئول شمارش و انبار</th>
                <th>خلاصه اقلام و مغایرت‌ها</th>
                <th style="width:13%;">وضعیت سند</th>
              </tr>
            </thead>
            <tbody>${rowsHtml || '<tr><td colspan="6" class="empty-cell">سند انبارگردانی ثبت نشده است.</td></tr>'}</tbody>
          </table>
        </section>
      `,
    };
  }

  // Default: MRS_LIST
  const list = ws.effectiveMrsRows;
  let grandTotal = 0;
  const rowsHtml = list
    .map((rec, idx) => {
      const itemsSum = (rec.items || []).reduce(
        (s, it) => s + (Number(it.totalPrice) || (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0)),
        0,
      );
      const docTotal = Number(rec.invoiceAmount) > 0 && itemsSum === 0 ? Number(rec.invoiceAmount) : itemsSum;
      grandTotal += docTotal;
      const itemsDesc = (rec.items || [])
        .map((it) => `${it.materialName} (${formatFaNumber(it.quantity)} ${it.unit})`)
        .join('، ');
      const qcSummary = (rec.items || [])
        .map((it) => (QC_LABELS[it.qcStatus || 'APPROVED'] || QC_LABELS.APPROVED).label)
        .filter((v, i, a) => a.indexOf(v) === i)
        .join(' / ');

      const supplyBadge =
        rec.supplySource === 'EMPLOYER_FREE_ISSUE'
          ? ' <span class="type-tag" style="background:#f5f3ff;border-color:#8b5cf6;color:#5b21b6;">امانی کارفرما</span>'
          : rec.supplySource === 'COST_PLUS_REVOLVING'
            ? ' <span class="type-tag" style="background:#fffbeb;border-color:#f59e0b;color:#92400e;">تنخواه مدیریت پیمان</span>'
            : '';
      const billedBadge = rec.linkedStatementId
        ? ' <span class="type-tag" style="background:#eef2ff;border-color:#6366f1;color:#3730a3;">تسویه‌شده در ص.و</span>'
        : '';

      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell mono-code">${escapeHtml(rec.serialNumber)}</td>
          <td class="center-cell">${escapeHtml(rec.entryDate)}</td>
          <td class="desc-cell"><div class="strong">${escapeHtml(rec.supplierName || '---')}</div><div class="row-subnote">${escapeHtml(rec.storageLocation || 'انبار مرکزی')}</div></td>
          <td class="desc-cell">${escapeHtml(itemsDesc || '---')}${rec.isOnSitePayable ? ' <span class="type-tag" style="background:#ecfdf5;border-color:#10b981;color:#065f46;">پای‌کار</span>' : ''}${supplyBadge}${billedBadge}</td>
          ${cfg.includeQcDetails ? `<td class="center-cell"><span class="status-text">${escapeHtml(qcSummary || 'تایید کیفی')}</span></td>` : ''}
          ${cfg.includeFinancialColumns ? `<td class="center-cell mono-code">${escapeHtml(rec.invoiceNumber || '---')}</td><td class="num-cell strong">${docTotal > 0 ? formatFaCurrency(docTotal) : '---'}</td>` : ''}
          <td class="center-cell"><span class="status-text">${escapeHtml(WorkflowService.getStatusLabel(rec))}</span></td>
        </tr>
      `;
    })
    .join('');

  const colCount = 6 + (cfg.includeQcDetails ? 1 : 0) + (cfg.includeFinancialColumns ? 2 : 0);

  return {
    title: 'دفتر تجمعی قبوض ورود مصالح و کنترل کیفیت (MRS Ledger)',
    subTitle: `${formatFaNumber(list.length)} قبض ورود ثبت‌شده در پروژه`,
    docCode: 'PMIS-MAT-MRS-ALL',
    scopeText: cfg.balanceScopeMode === 'ACTIVE_FILTERS' && cfg.activeFiltersSummary ? cfg.activeFiltersSummary : 'کل قبوض ورود مصالح',
    html: `
      <section class="block-gap">
        <div class="section-bar">فهرست جامع قبوض ورود مصالح به انبار کارگاه (MRS)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:4%;">ردیف</th>
              <th style="width:9%;">سریال قبض</th>
              <th style="width:8.5%;">تاریخ ورود</th>
              <th style="width:15%;">تامین‌کننده و محل دپو</th>
              <th>شرح اقلام وارده</th>
              ${cfg.includeQcDetails ? '<th style="width:12%;">وضعیت QC</th>' : ''}
              ${cfg.includeFinancialColumns ? `<th style="width:9%;">شماره فاکتور</th><th style="width:11.5%;">ارزش قبض (${escapeHtml(currency)})</th>` : ''}
              <th style="width:12%;">وضعیت گردش کار</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || `<tr><td colspan="${colCount}" class="empty-cell">هیچ قبض ورودی یافت نشد.</td></tr>`}
            ${cfg.includeFinancialColumns ? `<tr class="grand-row"><td colspan="${colCount - 2}" style="text-align:left;">جمع کل ارزش ریالی قبوض ورود (${escapeHtml(currency)}):</td><td class="num-cell strong">${formatFaCurrency(grandTotal)}</td><td></td></tr>` : ''}
          </tbody>
        </table>
        ${cfg.includeFinancialColumns && grandTotal > 0 ? renderAmountWordsBar(grandTotal, currency, 'جمع کل ریالی قبوض ورود') : ''}
      </section>
    `,
  };
};

// --- Report 6: WBS, BOQ Variance, Wastage Control & On-Site Payable Materials ---
const renderWbsAnalyticsReport = (
  ws: ComputedMaterialsWorkspace,
  cfg: MaterialsReportConfig,
  currency: string,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const sections: string[] = [];
  let secIdx = 1;

  if (cfg.includeAnalyticBoqTable) {
    const rowsHtml = ws.boqWastageRows
      .map((r, idx) => `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell">${escapeHtml(r.materialType)}</td>
          <td class="desc-cell strong">${escapeHtml(r.materialName)}</td>
          <td class="center-cell">${escapeHtml(r.unit)}</td>
          <td class="num-cell">${r.estimatedBoqQty > 0 ? formatFaNumber(r.estimatedBoqQty) : '---'}</td>
          <td class="num-cell strong">${formatFaNumber(r.totalOut)}</td>
          <td class="num-cell" style="${r.isBoqExceeded ? 'color:#991b1b;font-weight:800;' : ''}">${r.boqUsagePercent !== null ? `${formatFaNumber(r.boqUsagePercent, 1)}٪` : '---'}</td>
          <td class="num-cell">${formatFaNumber(r.wastageQty)}</td>
          <td class="num-cell" style="${r.isWastageExceeded ? 'color:#991b1b;font-weight:800;background:#fef2f2;' : ''}">${formatFaNumber(r.actualWastagePercent, 2)}٪ / ${formatFaNumber(r.wastageLimitPercent)}٪</td>
          <td class="num-cell strong">${formatFaCurrency(r.consumedValue)}</td>
        </tr>
      `)
      .join('');
    sections.push(`
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(secIdx++)}. مقایسه مصرف خالص کارگاه (MIV-MRV) با برآورد (BOQ) و پایش پرت مجاز مصالح</div>
        <div class="sub-note-bar">اقلام دارای اضافه‌مصرف نسبت به BOQ: <strong>${formatFaNumber(ws.boqExceededCount)}</strong> قلم | اقلام دارای پرت فراتر از سقف مجاز: <strong>${formatFaNumber(ws.wastageExceededCount)}</strong> قلم${
          String(ws.input.project?.contractType || '').toUpperCase() === 'LUMP_SUM'
            ? ' | <strong>قرارداد سرجمع:</strong> صرفاً پایش داخلی بهای تمام‌شده پیمانکار (غیرقابل مطالبه مستقیم از کارفرما)'
            : String(ws.input.project?.contractType || '').toUpperCase() === 'COST_PLUS'
              ? ' | <strong>قرارداد مدیریت پیمان:</strong> مبنای استرداد هزینه کارفرما اسناد مثبته فاکتوردار تاییدشده (MRS) است'
              : ''
        }</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:4%;">ردیف</th>
              <th style="width:9%;">نوع</th>
              <th>شرح کالا</th>
              <th style="width:6%;">واحد</th>
              <th style="width:9%;">برآورد BOQ</th>
              <th style="width:9%;">مصرف خالص</th>
              <th style="width:8%;">٪ جذب BOQ</th>
              <th style="width:8%;">پرت واقعی</th>
              <th style="width:12%;">٪ پرت (به سقف مجاز)</th>
              <th style="width:12%;">ارزش مصرف (${escapeHtml(currency)})</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="10" class="empty-cell">داده‌ای ثبت نشده است.</td></tr>'}
            <tr class="grand-row">
              <td colspan="9" style="text-align:left;">جمع کل ارزش مصرف خالص مصالح (${escapeHtml(currency)}):</td>
              <td class="num-cell strong">${formatFaCurrency(ws.totalConsumedCost)}</td>
            </tr>
          </tbody>
        </table>
      </section>
    `);
  }

  if (cfg.includeAnalyticWbsTable) {
    const wbsHtml = ws.wbsRows
      .map((r, idx) => `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell mono-code">${escapeHtml(r.wbsCode)}</td>
          <td class="desc-cell"><div class="strong">${escapeHtml(r.wbsTitle)}</div><div class="row-subnote">${escapeHtml(r.materialsSummary)}</div></td>
          <td class="center-cell">${formatFaNumber(r.voucherCount)}</td>
          <td class="num-cell">${formatFaNumber(r.totalWastage)}</td>
          <td class="num-cell strong highlight-col">${formatFaCurrency(r.estimatedCost)}</td>
        </tr>
      `)
      .join('');
    sections.push(`
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(secIdx++)}. تفکیک هزینه و مصرف مصالح بر اساس کدهای ساختار شکست کار (WBS / CBS)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:5%;">ردیف</th>
              <th style="width:13%;">کد WBS</th>
              <th>عنوان بسته کاری / خلاصه مصالح مصرف‌شده</th>
              <th style="width:9%;">تعداد حواله</th>
              <th style="width:10%;">مجموع پرت</th>
              <th style="width:15%;">ارزش ریالی مصرف (${escapeHtml(currency)})</th>
            </tr>
          </thead>
          <tbody>
            ${wbsHtml || '<tr><td colspan="6" class="empty-cell">حواله مصرف تاییدشده با کد WBS یافت نشد.</td></tr>'}
            <tr class="grand-row">
              <td colspan="5" style="text-align:left;">جمع کل هزینه مصالح بر اساس WBS (${escapeHtml(currency)}):</td>
              <td class="num-cell strong">${formatFaCurrency(ws.totalWbsCost)}</td>
            </tr>
          </tbody>
        </table>
      </section>
    `);
  }

  if (cfg.includeAnalyticOnSiteTable) {
    const onSiteGov = resolveMaterialsOnSiteGovernance(ws.input.project);
    if (!onSiteGov.isAllowed) {
      sections.push(`
        <section class="block-gap">
          <div class="section-bar">${formatFaNumber(secIdx++)}. وضعیت مصالح پای‌کار (ماده ۳۷ شرایط عمومی پیمان)</div>
          <div style="border:1px solid #d6d3d1;background:#faf8f4;border-radius:8px;padding:12px 14px;font-size:11px;line-height:1.9;color:#44403c;">
            <strong>غیرفعال بر اساس نوع قرارداد:</strong> ${escapeHtml(onSiteGov.reason)}
          </div>
        </section>
      `);
    } else {
      const onSiteHtml = ws.onSiteRows
        .map((r, idx) => `
          <tr>
            <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
            <td class="center-cell">${escapeHtml(r.materialType)}</td>
            <td class="desc-cell"><div class="strong">${escapeHtml(r.materialName)}</div><div class="row-subnote">مبنا / قبض‌های MRS: ${escapeHtml(r.mrsSerials)}</div></td>
            <td class="center-cell">${escapeHtml(r.unit)}</td>
            <td class="num-cell">${formatFaNumber(r.approvedIn)}</td>
            <td class="num-cell">${formatFaNumber(r.totalOut)}</td>
            <td class="num-cell strong">${formatFaNumber(r.remaining)}</td>
            <td class="num-cell">${formatFaCurrency(r.weightedAvgPrice)}</td>
            <td class="num-cell strong highlight-col">${formatFaCurrency(r.onSiteValue)}</td>
          </tr>
        `)
        .join('');
      const art37Pct = onSiteGov.effectivePercent;
      const art37Cap = Math.round(ws.totalOnSiteValue * (art37Pct / 100));
      sections.push(`
        <section class="block-gap">
          <div class="section-bar">${formatFaNumber(secIdx++)}. خلاصه مصالح پای‌کار تاییدشده قابل درج در صورت‌وضعیت (ماده ۳۷ — ضریب ${formatFaNumber(art37Pct)}٪)</div>
          <table class="formal-table compact-table">
            <thead>
              <tr>
                <th style="width:4%;">ردیف</th>
                <th style="width:9%;">نوع</th>
                <th>شرح مصالح پای‌کار و قبض‌های مبنا</th>
                <th style="width:6%;">واحد</th>
                <th style="width:10%;">وارده تاییدشده</th>
                <th style="width:10%;">مصرف‌شده</th>
                <th style="width:10%;">مانده پای‌کار</th>
                <th style="width:11%;">بهای واحد (${escapeHtml(currency)})</th>
                <th style="width:13%;">ارزش پای‌کار (${escapeHtml(currency)})</th>
              </tr>
            </thead>
            <tbody>
              ${onSiteHtml || '<tr><td colspan="9" class="empty-cell">قلم مشمول مصالح پای‌کار تعریف نشده است.</td></tr>'}
              <tr class="grand-row">
                <td colspan="8" style="text-align:left;">جمع کل ارزش ناخالص مصالح پای‌کار (${escapeHtml(currency)}):</td>
                <td class="num-cell strong">${formatFaCurrency(ws.totalOnSiteValue)}</td>
              </tr>
              <tr class="grand-row" style="background:#fffbeb;">
                <td colspan="8" style="text-align:left;">سقف قابل پرداخت در صورت‌وضعیت طبق ماده ۳۷ (${formatFaNumber(art37Pct)}٪):</td>
                <td class="num-cell strong">${formatFaCurrency(art37Cap)}</td>
              </tr>
            </tbody>
          </table>
          ${ws.totalOnSiteValue > 0 ? renderAmountWordsBar(art37Cap, currency, `سقف قابل پرداخت مصالح پای‌کار (${formatFaNumber(art37Pct)}٪)`) : ''}
        </section>
      `);
    }
  }

  return {
    title: 'گزارش تحلیلی کنترل پرت، انحراف از برآورد (BOQ)، WBS و مصالح پای‌کار',
    subTitle: `ارزش مصرف WBS: ${formatFaCurrency(ws.totalWbsCost)} ${currency} | ارزش مصالح پای‌کار: ${formatFaCurrency(ws.totalOnSiteValue)} ${currency}`,
    docCode: `PMIS-MAT-ANL-${(ws.input.project?.contractNumber || ws.input.project?.id || '001').replace(/\s+/g, '-')}`,
    scopeText: 'تحلیل جامع مهندسی مصالح پروژه',
    html: sections.join('') || '<div class="empty-box">حداقل یک جدول تحلیلی را برای نمایش انتخاب کنید.</div>',
  };
};

// --- Master Assembler ---
export const buildOfficialMaterialsReportParts = (
  project: Project | undefined,
  ws: ComputedMaterialsWorkspace,
  config: MaterialsReportConfig,
): OfficialEstimateReportParts => {
  const currency = project?.currency || 'ریال';

  let rendered: { title: string; subTitle: string; docCode: string; scopeText: string; html: string };
  if (config.kind === 'MRS_SINGLE') {
    rendered = renderMrsSingleReport(ws, config, currency);
  } else if (config.kind === 'MIV_SINGLE') {
    rendered = renderMivSingleReport(ws, config, currency);
  } else if (config.kind === 'KARDEX') {
    rendered = renderKardexReport(ws, config, currency);
  } else if (config.kind === 'LEDGER_ALL') {
    rendered = renderLedgerReport(ws, config, currency);
  } else if (config.kind === 'WBS_ANALYTICS') {
    rendered = renderWbsAnalyticsReport(ws, config, currency);
  } else {
    rendered = renderBalanceReport(ws, config, currency);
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

// --- CSV / Excel Exporter ---
export const exportMaterialsReportCsv = (
  project: Project | undefined,
  ws: ComputedMaterialsWorkspace,
  config: MaterialsReportConfig,
): void => {
  const escapeCsvCell = (val: unknown) => {
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
    let str = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  let headers: string[] = [];
  const rows: (string | number)[][] = [];
  let filePrefix = 'Materials_Report';

  if (config.kind === 'MRS_SINGLE' && ws.targetMrs) {
    filePrefix = `MRS_${ws.targetMrs.serialNumber}`;
    headers = ['ردیف', 'سریال قبض', 'نوع مصالح', 'شرح کالا', 'شماره بچ', 'مقدار', 'واحد', 'وضعیت QC', 'شیت آزمایش', 'بهای واحد', 'مبلغ کل'];
    (ws.targetMrs.items || []).forEach((it, idx) => {
      const qty = Number(it.quantity) || 0;
      const u = Number(it.unitPrice) || 0;
      rows.push([
        idx + 1,
        ws.targetMrs!.serialNumber,
        it.materialType || '',
        it.materialName,
        it.batchOrHeatNo || '',
        qty,
        it.unit,
        (QC_LABELS[it.qcStatus || 'APPROVED'] || QC_LABELS.APPROVED).label,
        it.testSheetNo || '',
        u,
        Number(it.totalPrice) || qty * u,
      ]);
    });
  } else if (config.kind === 'MIV_SINGLE' && ws.targetMiv) {
    filePrefix = `MIV_${ws.targetMiv.serialNumber}`;
    headers = ['ردیف', 'شماره حواله', 'نوع مصالح', 'شرح کالا', 'کد WBS', 'مقدار حواله', 'پرت/افت', 'واحد', 'بهای میانگین واحد', 'ارزش مصرف'];
    (ws.targetMiv.items || []).forEach((it, idx) => {
      const qty = Number(it.quantity) || 0;
      const matchedBal = findBalanceForItem(ws.input.balanceRows, it.materialName, it.unit);
      const u = Number(it.unitPrice) || matchedBal?.weightedAvgPrice || 0;
      rows.push([
        idx + 1,
        ws.targetMiv!.serialNumber,
        it.materialType || '',
        it.materialName,
        it.wbsCode || ws.targetMiv!.targetWbsCode || '',
        qty,
        Number(it.wastageQty) || 0,
        it.unit,
        u,
        Math.round(qty * u),
      ]);
    });
  } else if (config.kind === 'KARDEX' && ws.targetBalanceItem) {
    filePrefix = `Kardex_${ws.targetBalanceItem.materialName}`;
    headers = ['ردیف', 'تاریخ', 'نوع سند', 'شماره سند', 'طرف حساب/محل', 'کد WBS', 'تغییر مقدار', 'مانده لحظه‌ای', 'واحد', 'بهای واحد', 'وضعیت'];
    (ws.targetBalanceItem.kardex || []).forEach((k, idx) => {
      rows.push([
        idx + 1,
        k.date,
        DOC_TYPE_LABELS[k.docType] || k.docType,
        k.serialNumber,
        k.partyOrLocation,
        k.wbsCode || '',
        k.deltaQty,
        k.runningBalance,
        k.unit,
        k.unitPrice || 0,
        k.statusLabel,
      ]);
    });
  } else if (config.kind === 'WBS_ANALYTICS') {
    filePrefix = 'Materials_WBS_BOQ_Analytics';
    headers = ['ردیف', 'نوع مصالح', 'شرح کالا', 'واحد', 'برآورد BOQ', 'مصرف واقعی', 'درصد جذب BOQ', 'پرت واقعی', 'درصد پرت واقعی', 'سقف پرت مجاز', 'ارزش مصرف'];
    ws.boqWastageRows.forEach((r, idx) => {
      rows.push([
        idx + 1,
        r.materialType,
        r.materialName,
        r.unit,
        r.estimatedBoqQty,
        r.totalOut,
        r.boqUsagePercent ?? '',
        r.wastageQty,
        r.actualWastagePercent,
        r.wastageLimitPercent,
        Math.round(r.consumedValue),
      ]);
    });
  } else if (config.kind === 'LEDGER_ALL') {
    filePrefix = `Materials_${config.ledgerSubMode}`;
    if (config.ledgerSubMode === 'MRV_SINGLE' && ws.targetMrv) {
      headers = ['ردیف', 'سریال MRV', 'شرح کالا', 'کد WBS', 'مقدار برگشتی', 'واحد', 'توضیحات'];
      (ws.targetMrv.items || []).forEach((it, idx) => {
        rows.push([idx + 1, ws.targetMrv!.serialNumber, it.materialName, it.wbsCode || '', it.quantity, it.unit, it.remarks || '']);
      });
    } else if (config.ledgerSubMode === 'STOCKTAKING_SINGLE' && ws.targetStocktaking) {
      headers = ['ردیف', 'سریال', 'نوع', 'شرح کالا', 'واحد', 'موجودی دفتری', 'شمارش فیزیکی', 'اختلاف', 'علت مغایرت'];
      (ws.targetStocktaking.items || []).forEach((it, idx) => {
        rows.push([idx + 1, ws.targetStocktaking!.serialNumber, it.materialType, it.materialName, it.unit, it.bookQty, it.countedQty, it.diffQty, it.reason || '']);
      });
    } else if (config.ledgerSubMode === 'MIV_LIST') {
      headers = ['ردیف', 'شماره حواله', 'تاریخ', 'تحویل‌گیرنده', 'محل مصرف', 'WBS', 'PTW', 'وضعیت'];
      ws.effectiveMivRows.forEach((r, idx) => {
        rows.push([idx + 1, r.serialNumber, r.date, r.requestedBy, r.location, r.targetWbsCode || '', r.linkedPermitNumber || '', WorkflowService.getStatusLabel(r)]);
      });
    } else if (config.ledgerSubMode === 'MRV_LIST') {
      headers = ['ردیف', 'سریال', 'تاریخ', 'برگشت‌دهنده', 'عطف به MIV', 'صورت‌جلسه', 'مبدا', 'مقصد', 'وضعیت'];
      ws.effectiveMrvRows.forEach((r, idx) => {
        rows.push([idx + 1, r.serialNumber, r.date, r.returnedBy, r.linkedMivSerial || '', r.linkedMinuteNumber || '', r.sourceLocation, r.storageLocation, WorkflowService.getStatusLabel(r)]);
      });
    } else if (config.ledgerSubMode === 'STOCKTAKING_LIST') {
      headers = ['ردیف', 'سریال', 'تاریخ', 'مسئول شمارش', 'محل انبار', 'تعداد اقلام', 'وضعیت'];
      ws.effectiveStocktakingRows.forEach((r, idx) => {
        rows.push([idx + 1, r.serialNumber, r.date, r.countManager, r.storageLocation, (r.items || []).length, WorkflowService.getStatusLabel(r)]);
      });
    } else {
      headers = ['ردیف', 'سریال قبض', 'تاریخ ورود', 'منبع تامین', 'تامین‌کننده', 'انبار', 'شماره فاکتور', 'مبلغ فاکتور', 'تسویه ص.و', 'وضعیت'];
      ws.effectiveMrsRows.forEach((r, idx) => {
        const srcLabel =
          r.supplySource === 'EMPLOYER_FREE_ISSUE'
            ? 'امانی کارفرما'
            : r.supplySource === 'COST_PLUS_REVOLVING'
              ? 'تنخواه مدیریت پیمان'
              : 'تامین پیمانکار';
        rows.push([idx + 1, r.serialNumber, r.entryDate, srcLabel, r.supplierName || '', r.storageLocation || '', r.invoiceNumber || '', r.invoiceAmount || 0, r.linkedStatementId || '', WorkflowService.getStatusLabel(r)]);
      });
    }
  } else {
    filePrefix = 'Materials_Balance';
    headers = ['ردیف', 'نوع', 'شرح کالا', 'واحد', 'وارده QC', 'قرنطینه', 'مردود', 'صادره MIV', 'برگشت MRV', 'انبارگردانی', 'مانده آزاد', 'بهای میانگین', 'ارزش موجودی', 'وضعیت آستانه'];
    ws.effectiveBalanceRows.forEach((r, idx) => {
      rows.push([
        idx + 1,
        r.materialType,
        r.materialName,
        r.unit,
        r.approvedIn,
        r.quarantineIn,
        r.rejectedIn,
        r.totalOut,
        r.totalReturned,
        r.stocktakingNet,
        r.remaining,
        Math.round(r.weightedAvgPrice),
        Math.round(r.inventoryValue),
        (HEALTH_LABELS[r.healthStatus] || HEALTH_LABELS.OK).label,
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
