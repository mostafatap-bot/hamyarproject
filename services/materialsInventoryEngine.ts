import { toJalaali } from 'jalaali-js';
import {
  DailyReport,
  DailyReportMaterial,
  EstimateItem,
  MaterialCatalogSetting,
  MivMaterialItem,
  MivRecord,
  MrsRecord,
  MrvRecord,
  StatementMaterialOnSiteItem,
  StocktakingRecord,
  WorkflowStatus,
} from '../types';
import { jalaliToDayNumber, parseShamsiDate, toEnglishDigits } from '../utils/dateUtils';
import { WorkflowService } from './workflowService';

export interface EngineKardexTransaction {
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

export interface FifoMaterialLot {
  mrsId: string;
  mrsItemId: string;
  serialNumber: string;
  entryDate: string;
  invoiceNumber?: string;
  materialName: string;
  materialType: string;
  unit: string;
  skuKey: string;
  unitPrice: number;
  originalQty: number;
  remainingQty: number;
  consumedQty: number;
  isOnSiteEligible: boolean;
}

export interface EngineMaterialBalanceRow {
  key: string;
  materialName: string;
  materialType: string;
  unit: string;
  approvedIn: number;
  quarantineIn: number;
  rejectedIn: number;
  totalOut: number;
  pendingMivOut: number;
  totalReturned: number;
  pendingMrvIn: number;
  stocktakingNet: number;
  remaining: number;
  wastageQty: number;
  weightedAvgPrice: number;
  inventoryValue: number;
  onSiteRemainingQty: number;
  onSiteValue: number;
  onSitePayableCap: number;
  totalInValue: number;
  minStockLevel: number;
  wastageLimitPercent: number;
  estimatedBoqQty: number;
  boqVarianceQty?: number;
  boqSource?: 'LINKED_BOQ' | 'CATALOG' | 'AUTO_ESTIMATE' | 'NONE';
  linkedBoqCodes?: string[];
  netConsumedCost?: number;
  onSiteEligible: boolean;
  healthStatus: 'OK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'QUARANTINE_ONLY';
  kardex: EngineKardexTransaction[];
  onSiteLots: FifoMaterialLot[];
}

export interface MaterialConsumptionCostEvent {
  date: string;
  epoch: number;
  amount: number; // + for MIV_OUT, - for MRV_IN
  skuKey: string;
  wbsCode?: string;
  serialNumber: string;
}

export interface InventoryComputationResult {
  balanceRows: EngineMaterialBalanceRow[];
  consumptionCostEvents?: MaterialConsumptionCostEvent[];
  financialStats: {
    totalInboundValue: number;
    invoicedInboundValue: number;
    nonInvoicedInboundValue: number;
    totalInventoryValue: number;
    totalOnSiteRemainingValue: number;
    totalOnSitePayableCeiling: number;
    onSitePayablePercent: number;
    mivGrossIssuedValue: number;
    mrvReturnedValue: number;
    netConsumedMaterialsCost: number;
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

export const roundQty = (n: number): number => Math.round((Number(n) || 0) * 1000) / 1000;

export const clampPercent = (pct?: number | null, fallback = 70): number => {
  const raw = pct === undefined || pct === null || Number.isNaN(Number(pct)) ? fallback : Number(pct);
  return Math.max(0, Math.min(100, raw));
};

export const normalizeMaterialText = (str?: string | null): string =>
  toEnglishDigits(String(str || ''))
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const normalizeMaterialName = (name?: string | null): string =>
  normalizeMaterialText(name).toLowerCase() || 'کالای بدون نام';

export const normalizeMaterialUnit = (unit?: string | null): string => {
  const cleaned = normalizeMaterialText(unit).toLowerCase();
  return cleaned || 'واحد';
};

export const makeMaterialSkuKey = (name?: string | null, unit?: string | null): string =>
  `${normalizeMaterialName(name)}::${normalizeMaterialUnit(unit)}`;

export const isMaterialDocApproved = (item: any): boolean => {
  const st = WorkflowService.getStatus(item);
  return (
    st === WorkflowStatus.APPROVED_INTERNAL ||
    st === WorkflowStatus.SENT_TO_CONSULTANT ||
    st === WorkflowStatus.IN_CONSULTANT_REVIEW ||
    st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
    st === WorkflowStatus.SENT_TO_EMPLOYER ||
    st === WorkflowStatus.IN_EMPLOYER_REVIEW ||
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    (st as any) === 'APPROVED' ||
    Boolean(item?.isFinalFrozen)
  );
};

export const isMaterialDocRejected = (item: any): boolean =>
  WorkflowService.getStatus(item) === WorkflowStatus.REJECTED;

export const getShamsiSortEpoch = (dateStr?: string | null): number => {
  const clean = normalizeMaterialText(dateStr).replace(/-/g, '/');
  if (!clean) return 0;

  // Handle Gregorian ISO dates (e.g. 2025-05-12 -> 2025/05/12) gracefully
  const simpleParts = clean.split('/').map((p) => parseInt(p, 10));
  if (
    simpleParts.length >= 3 &&
    Number.isFinite(simpleParts[0]) &&
    simpleParts[0] >= 1900 &&
    Number.isFinite(simpleParts[1]) &&
    Number.isFinite(simpleParts[2])
  ) {
    try {
      const j = toJalaali(simpleParts[0], simpleParts[1], simpleParts[2]);
      return jalaliToDayNumber(j.jy, j.jm, j.jd);
    } catch {
      return 0;
    }
  }

  const parsed = parseShamsiDate(clean);
  if (!parsed) return 0;
  return jalaliToDayNumber(parsed.year, parsed.month, parsed.day);
};

interface RawKardexEvent {
  effect: 'MRS_IN' | 'MRS_QUARANTINE' | 'MRS_REJECTED' | 'MIV_OUT' | 'MRV_IN' | 'STK_ADJ';
  epoch: number;
  typePriority: number; // 1=MRS, 2=MIV, 3=MRV, 4=STOCKTAKING
  seq: number;
  id: string;
  date: string;
  docType: 'MRS' | 'MIV' | 'MRV' | 'STOCKTAKING';
  serialNumber: string;
  partyOrLocation: string;
  wbsCode?: string;
  qcStatus?: string;
  deltaQty: number;
  unit: string;
  unitPrice: number;
  linePrice: number;
  statusLabel: string;
  remarks?: string;
  isOnSite?: boolean;
  mrsId?: string;
  mrsItemId?: string;
  invoiceNumber?: string;
  linkedMivSerial?: string;
}

const normalizeSerialRef = (s?: string | null): string =>
  normalizeMaterialText(s).toLowerCase();

export const resolveCatalogSettingForSku = (
  catalogList: MaterialCatalogSetting[],
  materialName: string,
  unit: string,
): MaterialCatalogSetting | undefined => {
  const targetSku = makeMaterialSkuKey(materialName, unit);
  const exact = catalogList.find((c) => makeMaterialSkuKey(c.materialName, c.unit) === targetSku);
  if (exact) return exact;

  // Safe fallback only if catalog row omitted a unit ('واحد')
  const targetName = normalizeMaterialName(materialName);
  return catalogList.find(
    (c) =>
      normalizeMaterialName(c.materialName) === targetName &&
      (!normalizeMaterialText(c.unit) || normalizeMaterialUnit(c.unit) === 'واحد'),
  );
};

export interface ComputeInventoryOptions {
  mrsList?: MrsRecord[];
  mivList?: MivRecord[];
  mrvList?: MrvRecord[];
  stocktakingList?: StocktakingRecord[];
  catalogList?: MaterialCatalogSetting[];
  estimates?: EstimateItem[];
  defaultOnSitePayablePercent?: number;
}

const normalizeBoqRef = (code?: string | null): string =>
  normalizeMaterialText(code).toLowerCase().replace(/\s+/g, '');

export const computeMaterialsInventory = ({
  mrsList = [],
  mivList = [],
  mrvList = [],
  stocktakingList = [],
  catalogList = [],
  estimates = [],
  defaultOnSitePayablePercent = 70,
}: ComputeInventoryOptions): InventoryComputationResult => {
  const payablePercent = clampPercent(defaultOnSitePayablePercent, 70);
  const validEstimates = (Array.isArray(estimates) ? estimates : []).filter(
    (e) => e && !(e as any).isArchived && Number(e.quantity || 0) > 0,
  );
  const estimateQtyByCode = new Map<string, number>();
  validEstimates.forEach((est) => {
    const c = normalizeBoqRef(est.code);
    if (c) {
      estimateQtyByCode.set(c, roundQty((estimateQtyByCode.get(c) || 0) + (Number(est.quantity) || 0)));
    }
  });

  interface Acc {
    key: string;
    materialName: string;
    materialType: string;
    unit: string;
    approvedIn: number;
    quarantineIn: number;
    rejectedIn: number;
    totalOut: number;
    pendingMivOut: number;
    totalReturned: number;
    pendingMrvIn: number;
    stocktakingNet: number;
    wastageQty: number;
    totalInValue: number;
    onSiteInQty: number;
    minStockFromMrs: number;
    wastageLimitFromMrs: number;
    events: RawKardexEvent[];
  }

  const map = new Map<string, Acc>();
  let seqCounter = 0;

  const getOrCreate = (name: string, type: string, unit: string): Acc => {
    const cleanName = normalizeMaterialText(name) || 'کالای بدون نام';
    const cleanUnit = normalizeMaterialText(unit) || 'واحد';
    const k = makeMaterialSkuKey(cleanName, cleanUnit);
    if (!map.has(k)) {
      map.set(k, {
        key: k,
        materialName: cleanName,
        materialType: normalizeMaterialText(type) || 'سایر',
        unit: cleanUnit,
        approvedIn: 0,
        quarantineIn: 0,
        rejectedIn: 0,
        totalOut: 0,
        pendingMivOut: 0,
        totalReturned: 0,
        pendingMrvIn: 0,
        stocktakingNet: 0,
        wastageQty: 0,
        totalInValue: 0,
        onSiteInQty: 0,
        minStockFromMrs: 0,
        wastageLimitFromMrs: 0,
        events: [],
      });
    }
    const acc = map.get(k)!;
    if (type && (!acc.materialType || acc.materialType === 'سایر')) {
      acc.materialType = normalizeMaterialText(type) || acc.materialType;
    }
    if (cleanUnit && (!acc.unit || acc.unit === 'واحد')) {
      acc.unit = cleanUnit;
    }
    return acc;
  };

  let totalInboundValue = 0;
  let invoicedInboundValue = 0;
  let nonInvoicedInboundValue = 0;
  let approvedQcCount = 0;
  let conditionalQcCount = 0;
  let pendingLabQcCount = 0;
  let rejectedQcCount = 0;

  // 1. Process MRS
  mrsList.forEach((rec) => {
    if ((rec as any).isArchived) return;
    const docRejected = isMaterialDocRejected(rec);

    (rec.items || []).forEach((it) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      const unitPrice = Math.max(0, Number(it.unitPrice) || 0);
      const linePrice = Math.max(0, Number(it.totalPrice) || qty * unitPrice);
      const qc = it.qcStatus || 'APPROVED';

      if (!docRejected) {
        if (qc === 'APPROVED') approvedQcCount++;
        else if (qc === 'CONDITIONAL') conditionalQcCount++;
        else if (qc === 'PENDING_LAB') pendingLabQcCount++;
        else if (qc === 'REJECTED') rejectedQcCount++;
      }

      const acc = getOrCreate(it.materialName, it.materialType, it.unit);
      if (it.minStockLevel && it.minStockLevel > acc.minStockFromMrs) {
        acc.minStockFromMrs = Number(it.minStockLevel);
      }
      if (it.wastagePercent && it.wastagePercent > acc.wastageLimitFromMrs) {
        acc.wastageLimitFromMrs = Number(it.wastagePercent);
      }

      if (qc === 'REJECTED') {
        if (!docRejected) acc.rejectedIn = roundQty(acc.rejectedIn + qty);
        acc.events.push({
          effect: 'MRS_REJECTED',
          epoch: getShamsiSortEpoch(rec.entryDate),
          typePriority: 1,
          seq: seqCounter++,
          id: `mrs-${rec.id}-${it.id}`,
          date: rec.entryDate,
          docType: 'MRS',
          serialNumber: rec.serialNumber,
          partyOrLocation: it.supplier || rec.supplierName || rec.storageLocation || 'انبار',
          wbsCode: it.wbsCode || rec.targetWbsCode,
          qcStatus: qc,
          deltaQty: 0,
          unit: acc.unit,
          unitPrice,
          linePrice,
          statusLabel: 'مردود کیفی (بدون ورود به موجودی آزاد)',
          remarks: it.testSheetNo ? `شیت: ${it.testSheetNo}` : undefined,
        });
        return;
      }

      if (qc === 'PENDING_LAB') {
        if (!docRejected) acc.quarantineIn = roundQty(acc.quarantineIn + qty);
        acc.events.push({
          effect: 'MRS_QUARANTINE',
          epoch: getShamsiSortEpoch(rec.entryDate),
          typePriority: 1,
          seq: seqCounter++,
          id: `mrs-${rec.id}-${it.id}`,
          date: rec.entryDate,
          docType: 'MRS',
          serialNumber: rec.serialNumber,
          partyOrLocation: it.supplier || rec.supplierName || rec.storageLocation || 'انبار قرنطینه',
          wbsCode: it.wbsCode || rec.targetWbsCode,
          qcStatus: qc,
          deltaQty: 0,
          unit: acc.unit,
          unitPrice,
          linePrice,
          statusLabel: 'قرنطینه QC (در انتظار تایید آزمایشگاه)',
          remarks: it.testSheetNo ? `شیت: ${it.testSheetNo}` : undefined,
        });
        return;
      }

      if (!docRejected) {
        acc.approvedIn = roundQty(acc.approvedIn + qty);
        acc.totalInValue += linePrice;
        totalInboundValue += linePrice;
        if (rec.hasInvoiceVoucher || rec.invoiceNumber) invoicedInboundValue += linePrice;
        else nonInvoicedInboundValue += linePrice;

        if (rec.isOnSitePayable || it.onSiteEligible) {
          acc.onSiteInQty = roundQty(acc.onSiteInQty + qty);
        }

        acc.events.push({
          effect: 'MRS_IN',
          epoch: getShamsiSortEpoch(rec.entryDate),
          typePriority: 1,
          seq: seqCounter++,
          id: `mrs-${rec.id}-${it.id}`,
          date: rec.entryDate,
          docType: 'MRS',
          serialNumber: rec.serialNumber,
          partyOrLocation: it.supplier || rec.supplierName || rec.storageLocation || 'انبار مرکزی',
          wbsCode: it.wbsCode || rec.targetWbsCode,
          qcStatus: qc,
          deltaQty: qty,
          unit: acc.unit,
          unitPrice,
          linePrice,
          statusLabel: WorkflowService.getStatusLabel(rec),
          remarks: it.testSheetNo ? `شیت: ${it.testSheetNo}` : undefined,
          isOnSite: Boolean(rec.isOnSitePayable || it.onSiteEligible),
          mrsId: rec.id,
          mrsItemId: it.id,
          invoiceNumber: rec.invoiceNumber,
        });
      }
    });
  });

  // 2. Process MIV
  mivList.forEach((rec) => {
    if ((rec as any).isArchived) return;
    const docApproved = isMaterialDocApproved(rec);
    const docRejected = isMaterialDocRejected(rec);

    (rec.items || []).forEach((it) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      const waste = Math.max(0, Number(it.wastageQty) || 0);
      const acc = getOrCreate(it.materialName, it.materialType || '', it.unit);

      if (docApproved) {
        acc.totalOut = roundQty(acc.totalOut + qty);
        acc.wastageQty = roundQty(acc.wastageQty + waste);
        acc.events.push({
          effect: 'MIV_OUT',
          epoch: getShamsiSortEpoch(rec.date),
          typePriority: 2,
          seq: seqCounter++,
          id: `miv-${rec.id}-${it.id}`,
          date: rec.date,
          docType: 'MIV',
          serialNumber: rec.serialNumber,
          partyOrLocation: `${rec.requestedBy || ''} ← ${rec.location || 'کارگاه'}`,
          wbsCode: it.wbsCode || rec.targetWbsCode,
          deltaQty: -qty,
          unit: acc.unit,
          unitPrice: Math.max(0, Number(it.unitPrice) || 0),
          linePrice: 0,
          statusLabel: WorkflowService.getStatusLabel(rec),
          remarks: [rec.linkedPermitNumber ? `PTW: ${rec.linkedPermitNumber}` : '', it.remarks || '']
            .filter(Boolean)
            .join(' | '),
        });
      } else if (!docRejected) {
        acc.pendingMivOut = roundQty(acc.pendingMivOut + qty);
      }
    });
  });

  // 3. Process MRV
  mrvList.forEach((rec) => {
    if ((rec as any).isArchived) return;
    const docApproved = isMaterialDocApproved(rec);
    const docRejected = isMaterialDocRejected(rec);

    (rec.items || []).forEach((it) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      const acc = getOrCreate(it.materialName, it.materialType || '', it.unit);

      if (docApproved) {
        acc.totalReturned = roundQty(acc.totalReturned + qty);
        acc.events.push({
          effect: 'MRV_IN',
          epoch: getShamsiSortEpoch(rec.date),
          typePriority: 3,
          seq: seqCounter++,
          id: `mrv-${rec.id}-${it.id}`,
          date: rec.date,
          docType: 'MRV',
          serialNumber: rec.serialNumber,
          partyOrLocation: `برگشت از ${rec.sourceLocation || 'کارگاه'} ← ${rec.storageLocation || 'انبار'}`,
          wbsCode: it.wbsCode || rec.targetWbsCode,
          deltaQty: qty,
          unit: acc.unit,
          unitPrice: Math.max(0, Number((it as any).unitPrice) || 0),
          linePrice: 0,
          statusLabel: WorkflowService.getStatusLabel(rec),
          remarks: [
            rec.linkedMivSerial ? `عطف: ${rec.linkedMivSerial}` : '',
            rec.reason || '',
            it.remarks || '',
          ]
            .filter(Boolean)
            .join(' | '),
          linkedMivSerial: rec.linkedMivSerial,
        });
      } else if (!docRejected) {
        acc.pendingMrvIn = roundQty(acc.pendingMrvIn + qty);
      }
    });
  });

  // 4. Process Stocktaking
  stocktakingList.forEach((rec) => {
    if ((rec as any).isArchived) return;
    if (!isMaterialDocApproved(rec)) return;
    (rec.items || []).forEach((it) => {
      const diff = Number(it.diffQty) || 0;
      const acc = getOrCreate(it.materialName, it.materialType || '', it.unit);
      acc.stocktakingNet = roundQty(acc.stocktakingNet + diff);
      acc.events.push({
        effect: 'STK_ADJ',
        epoch: getShamsiSortEpoch(rec.date),
        typePriority: 4,
        seq: seqCounter++,
        id: `stk-${rec.id}-${it.id}`,
        date: rec.date,
        docType: 'STOCKTAKING',
        serialNumber: rec.serialNumber,
        partyOrLocation: `انبارگردانی: ${rec.storageLocation || 'انبار مرکزی'}`,
        deltaQty: diff,
        unit: acc.unit,
        unitPrice: 0,
        linePrice: 0,
        statusLabel: WorkflowService.getStatusLabel(rec),
        remarks: it.reason || `دفتری ${it.bookQty} ← شمارش ${it.countedQty}`,
      });
    });
  });

  // 5. Ensure all Catalog items exist as SKUs even before movement
  catalogList.forEach((cat) => {
    getOrCreate(cat.materialName, cat.materialType, cat.unit);
  });

  let totalInventoryValue = 0;
  let totalOnSiteRemainingValue = 0;
  let totalOnSitePayableCeiling = 0;
  let mivGrossIssuedValue = 0;
  let mrvReturnedValue = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  const consumptionCostEvents: MaterialConsumptionCostEvent[] = [];

  const balanceRows: EngineMaterialBalanceRow[] = Array.from(map.values()).map((acc) => {
    const cat = resolveCatalogSettingForSku(catalogList, acc.materialName, acc.unit);
    const catalogStdPrice = Math.max(0, Number(cat?.standardUnitPrice || 0));

    // Sort Kardex chronologically by Shamsi calendar date -> docType priority -> sequence
    const sortedEvents = [...acc.events].sort(
      (a, b) => a.epoch - b.epoch || a.typePriority - b.typePriority || a.seq - b.seq,
    );

    let running = 0;
    let pricedPoolQty = 0;
    let pricedPoolCost = 0;
    let currentMovingAvg = 0;
    let lastKnownMovingAvg = catalogStdPrice;
    let skuMivCost = 0;
    let skuMrvReturnCost = 0;
    const mivPriceBySerial = new Map<string, number>();
    const fifoLots: FifoMaterialLot[] = [];

    const consumeFifo = (qtyToConsume: number) => {
      let rem = Math.max(0, qtyToConsume);
      for (const lot of fifoLots) {
        if (rem <= 0) break;
        if (lot.remainingQty <= 0) continue;
        const take = Math.min(rem, lot.remainingQty);
        lot.remainingQty = roundQty(lot.remainingQty - take);
        lot.consumedQty = roundQty(lot.consumedQty + take);
        rem = roundQty(rem - take);
      }
    };

    const restoreFifo = (qtyToRestore: number) => {
      let rem = Math.max(0, qtyToRestore);
      // Restore to most-recently-consumed lots first
      for (let i = fifoLots.length - 1; i >= 0 && rem > 0; i--) {
        const lot = fifoLots[i];
        if (lot.consumedQty <= 0) continue;
        const giveBack = Math.min(rem, lot.consumedQty);
        lot.consumedQty = roundQty(lot.consumedQty - giveBack);
        lot.remainingQty = roundQty(lot.remainingQty + giveBack);
        rem = roundQty(rem - giveBack);
      }
    };

    const kardex: EngineKardexTransaction[] = sortedEvents.map((ev) => {
      if (ev.effect === 'MRS_QUARANTINE' || ev.effect === 'MRS_REJECTED') {
        return {
          id: ev.id,
          date: ev.date,
          docType: ev.docType,
          serialNumber: ev.serialNumber,
          partyOrLocation: ev.partyOrLocation,
          wbsCode: ev.wbsCode,
          qcStatus: ev.qcStatus,
          deltaQty: 0,
          runningBalance: running,
          unit: ev.unit,
          unitPrice: ev.unitPrice,
          totalPrice: ev.linePrice,
          statusLabel: ev.statusLabel,
          remarks: ev.remarks,
        };
      }

      if (ev.effect === 'MRS_IN') {
        const qty = Math.max(0, ev.deltaQty);
        running = roundQty(running + qty);
        const effUnitPrice =
          ev.unitPrice > 0 ? ev.unitPrice : ev.linePrice > 0 && qty > 0 ? ev.linePrice / qty : 0;
        const effCost = ev.linePrice > 0 ? ev.linePrice : qty * effUnitPrice;

        if (effUnitPrice > 0 && qty > 0) {
          pricedPoolQty = roundQty(pricedPoolQty + qty);
          pricedPoolCost += effCost;
          currentMovingAvg = pricedPoolQty > 0 ? pricedPoolCost / pricedPoolQty : currentMovingAvg;
          lastKnownMovingAvg = currentMovingAvg;
        }

        fifoLots.push({
          mrsId: ev.mrsId || '',
          mrsItemId: ev.mrsItemId || '',
          serialNumber: ev.serialNumber,
          entryDate: ev.date,
          invoiceNumber: ev.invoiceNumber,
          materialName: acc.materialName,
          materialType: acc.materialType,
          unit: acc.unit,
          skuKey: acc.key,
          unitPrice: effUnitPrice > 0 ? Math.round(effUnitPrice) : 0,
          originalQty: qty,
          remainingQty: qty,
          consumedQty: 0,
          isOnSiteEligible: Boolean(cat?.onSiteEligible || ev.isOnSite),
        });

        return {
          id: ev.id,
          date: ev.date,
          docType: ev.docType,
          serialNumber: ev.serialNumber,
          partyOrLocation: ev.partyOrLocation,
          wbsCode: ev.wbsCode,
          qcStatus: ev.qcStatus,
          deltaQty: qty,
          runningBalance: running,
          unit: ev.unit,
          unitPrice: effUnitPrice > 0 ? Math.round(effUnitPrice) : 0,
          totalPrice: Math.round(effCost),
          statusLabel: ev.statusLabel,
          remarks: ev.remarks,
        };
      }

      if (ev.effect === 'MIV_OUT') {
        const qtyOut = Math.abs(ev.deltaQty);
        const appliedUnitPrice =
          currentMovingAvg > 0
            ? currentMovingAvg
            : lastKnownMovingAvg > 0
              ? lastKnownMovingAvg
              : ev.unitPrice > 0
                ? ev.unitPrice
                : catalogStdPrice;

        if (ev.serialNumber) {
          mivPriceBySerial.set(normalizeSerialRef(ev.serialNumber), appliedUnitPrice);
        }

        running = roundQty(running - qtyOut);
        const deductPriced = Math.min(qtyOut, pricedPoolQty);
        if (deductPriced > 0) {
          pricedPoolQty = roundQty(pricedPoolQty - deductPriced);
          pricedPoolCost =
            pricedPoolQty > 0 ? Math.max(0, pricedPoolCost - deductPriced * currentMovingAvg) : 0;
        }
        if (pricedPoolQty <= 0) {
          pricedPoolQty = 0;
          pricedPoolCost = 0;
          currentMovingAvg = 0;
        }

        consumeFifo(qtyOut);

        const txPrice = Math.round(appliedUnitPrice);
        const txTotal = Math.round(qtyOut * appliedUnitPrice);
        skuMivCost += txTotal;
        mivGrossIssuedValue += txTotal;
        if (txTotal > 0) {
          consumptionCostEvents.push({
            date: ev.date,
            epoch: ev.epoch,
            amount: txTotal,
            skuKey: acc.key,
            wbsCode: ev.wbsCode,
            serialNumber: ev.serialNumber,
          });
        }
        return {
          id: ev.id,
          date: ev.date,
          docType: ev.docType,
          serialNumber: ev.serialNumber,
          partyOrLocation: ev.partyOrLocation,
          wbsCode: ev.wbsCode,
          deltaQty: -qtyOut,
          runningBalance: running,
          unit: ev.unit,
          unitPrice: txPrice,
          totalPrice: txTotal,
          statusLabel: ev.statusLabel,
          remarks: ev.remarks,
        };
      }

      if (ev.effect === 'MRV_IN') {
        const qtyIn = Math.max(0, ev.deltaQty);
        const linkedPrice = ev.linkedMivSerial
          ? mivPriceBySerial.get(normalizeSerialRef(ev.linkedMivSerial))
          : undefined;
        const returnUnitPrice =
          linkedPrice && linkedPrice > 0
            ? linkedPrice
            : currentMovingAvg > 0
              ? currentMovingAvg
              : lastKnownMovingAvg > 0
                ? lastKnownMovingAvg
                : ev.unitPrice > 0
                  ? ev.unitPrice
                  : catalogStdPrice;

        running = roundQty(running + qtyIn);
        if (returnUnitPrice > 0 && qtyIn > 0) {
          pricedPoolQty = roundQty(pricedPoolQty + qtyIn);
          pricedPoolCost += qtyIn * returnUnitPrice;
          currentMovingAvg = pricedPoolQty > 0 ? pricedPoolCost / pricedPoolQty : currentMovingAvg;
          lastKnownMovingAvg = currentMovingAvg;
        }

        restoreFifo(qtyIn);

        const txPrice = Math.round(returnUnitPrice);
        const txTotal = Math.round(qtyIn * returnUnitPrice);
        skuMrvReturnCost += txTotal;
        mrvReturnedValue += txTotal;
        if (txTotal > 0) {
          consumptionCostEvents.push({
            date: ev.date,
            epoch: ev.epoch,
            amount: -txTotal,
            skuKey: acc.key,
            wbsCode: ev.wbsCode,
            serialNumber: ev.serialNumber,
          });
        }
        return {
          id: ev.id,
          date: ev.date,
          docType: ev.docType,
          serialNumber: ev.serialNumber,
          partyOrLocation: ev.partyOrLocation,
          wbsCode: ev.wbsCode,
          deltaQty: qtyIn,
          runningBalance: running,
          unit: ev.unit,
          unitPrice: txPrice,
          totalPrice: txTotal,
          statusLabel: ev.statusLabel,
          remarks: ev.remarks,
        };
      }

      // STK_ADJ
      const diff = ev.deltaQty;
      const adjUnitPrice =
        currentMovingAvg > 0
          ? currentMovingAvg
          : lastKnownMovingAvg > 0
            ? lastKnownMovingAvg
            : catalogStdPrice;
      running = roundQty(running + diff);

      if (diff > 0 && adjUnitPrice > 0) {
        pricedPoolQty = roundQty(pricedPoolQty + diff);
        pricedPoolCost += diff * adjUnitPrice;
        currentMovingAvg = pricedPoolQty > 0 ? pricedPoolCost / pricedPoolQty : currentMovingAvg;
        lastKnownMovingAvg = currentMovingAvg;
      } else if (diff < 0) {
        const absDiff = Math.abs(diff);
        const deductPriced = Math.min(absDiff, pricedPoolQty);
        if (deductPriced > 0) {
          pricedPoolQty = roundQty(pricedPoolQty - deductPriced);
          pricedPoolCost =
            pricedPoolQty > 0 ? Math.max(0, pricedPoolCost - deductPriced * currentMovingAvg) : 0;
        }
        if (pricedPoolQty <= 0) {
          pricedPoolQty = 0;
          pricedPoolCost = 0;
          currentMovingAvg = 0;
        }
        consumeFifo(absDiff);
      }

      const txPrice = Math.round(adjUnitPrice);
      return {
        id: ev.id,
        date: ev.date,
        docType: ev.docType,
        serialNumber: ev.serialNumber,
        partyOrLocation: ev.partyOrLocation,
        deltaQty: diff,
        runningBalance: running,
        unit: ev.unit,
        unitPrice: txPrice,
        totalPrice: Math.round(Math.abs(diff) * adjUnitPrice),
        statusLabel: ev.statusLabel,
        remarks: ev.remarks,
      };
    });

    const remaining = roundQty(acc.approvedIn + acc.totalReturned + acc.stocktakingNet - acc.totalOut);
    const weightedAvgPrice = Math.round(
      currentMovingAvg > 0 ? currentMovingAvg : lastKnownMovingAvg || catalogStdPrice || 0,
    );
    const inventoryValue = Math.round(Math.max(0, remaining) * weightedAvgPrice);
    totalInventoryValue += inventoryValue;

    const onSiteEligible = Boolean(cat?.onSiteEligible) || acc.onSiteInQty > 0;
    const eligibleLots = fifoLots.filter((lot) => lot.isOnSiteEligible && lot.remainingQty > 0);
    let onSiteRemainingQty = 0;
    let onSiteValue = 0;

    if (remaining > 0 && onSiteEligible) {
      if (cat?.onSiteEligible && eligibleLots.length === 0) {
        // Catalog marks item eligible without specific MRS lot tags
        onSiteRemainingQty = remaining;
        onSiteValue = inventoryValue;
      } else {
        const rawLotQty = eligibleLots.reduce((s, l) => s + l.remainingQty, 0);
        const rawLotVal = eligibleLots.reduce(
          (s, l) => s + l.remainingQty * (l.unitPrice > 0 ? l.unitPrice : weightedAvgPrice),
          0,
        );
        if (rawLotQty > remaining && rawLotQty > 0) {
          const capRatio = remaining / rawLotQty;
          onSiteRemainingQty = remaining;
          onSiteValue = Math.round(rawLotVal * capRatio);
        } else {
          onSiteRemainingQty = roundQty(rawLotQty);
          onSiteValue = Math.round(rawLotVal);
        }
      }
    }

    const onSitePayableCap = Math.round(onSiteValue * (payablePercent / 100));
    totalOnSiteRemainingValue += onSiteValue;
    totalOnSitePayableCeiling += onSitePayableCap;

    const minStockLevel = cat?.minStockLevel ?? acc.minStockFromMrs ?? 0;
    const wastageLimitPercent = cat?.wastageLimitPercent ?? acc.wastageLimitFromMrs ?? 5;
    const rawBomCoef = cat && cat.bomCoefficient !== undefined ? Number(cat.bomCoefficient) : 1;
    const bomCoef = Number.isFinite(rawBomCoef) && rawBomCoef > 0 ? rawBomCoef : 1;
    let estimatedBoqQty = 0;
    let boqSource: EngineMaterialBalanceRow['boqSource'] = 'NONE';

    if (Array.isArray(cat?.linkedBoqCodes) && cat!.linkedBoqCodes!.length > 0 && validEstimates.length > 0) {
      const sumLinked = cat!.linkedBoqCodes!.reduce(
        (s, c) => s + (estimateQtyByCode.get(normalizeBoqRef(c)) || 0),
        0,
      );
      if (sumLinked > 0) {
        estimatedBoqQty = roundQty(sumLinked * bomCoef);
        boqSource = 'LINKED_BOQ';
      }
    }

    if (estimatedBoqQty <= 0 && Number(cat?.estimatedBoqQty || 0) > 0) {
      estimatedBoqQty = roundQty(Number(cat!.estimatedBoqQty));
      boqSource = 'CATALOG';
    }

    if (estimatedBoqQty <= 0 && validEstimates.length > 0) {
      const targetName = normalizeMaterialName(acc.materialName);
      const targetUnit = normalizeMaterialUnit(acc.unit);
      if (targetName.length >= 3) {
        const autoSum = validEstimates.reduce((s, est) => {
          const desc = normalizeMaterialName(est.description);
          const estUnit = normalizeMaterialUnit(est.unit);
          if (desc.includes(targetName) && (estUnit === targetUnit || estUnit === 'واحد' || targetUnit === 'واحد')) {
            return s + (Number(est.quantity) || 0);
          }
          return s;
        }, 0);
        if (autoSum > 0) {
          estimatedBoqQty = roundQty(autoSum * bomCoef);
          boqSource = 'AUTO_ESTIMATE';
        }
      }
    }

    const netConsumedQty = Math.max(0, roundQty(acc.totalOut - acc.totalReturned));
    const boqVarianceQty = estimatedBoqQty > 0 ? roundQty(estimatedBoqQty - netConsumedQty) : 0;
    const netConsumedCost = Math.max(0, Math.round(skuMivCost - skuMrvReturnCost));

    let healthStatus: EngineMaterialBalanceRow['healthStatus'] = 'OK';
    if (remaining <= 0 && acc.quarantineIn > 0) {
      healthStatus = 'QUARANTINE_ONLY';
    } else if (remaining <= 0 && (acc.approvedIn > 0 || acc.totalOut > 0 || minStockLevel > 0)) {
      healthStatus = 'OUT_OF_STOCK';
      outOfStockCount++;
    } else if (minStockLevel > 0 && remaining <= minStockLevel) {
      healthStatus = 'LOW_STOCK';
      lowStockCount++;
    }

    return {
      key: acc.key,
      materialName: acc.materialName,
      materialType: acc.materialType,
      unit: acc.unit,
      approvedIn: acc.approvedIn,
      quarantineIn: acc.quarantineIn,
      rejectedIn: acc.rejectedIn,
      totalOut: acc.totalOut,
      pendingMivOut: acc.pendingMivOut,
      totalReturned: acc.totalReturned,
      pendingMrvIn: acc.pendingMrvIn,
      stocktakingNet: acc.stocktakingNet,
      remaining,
      wastageQty: acc.wastageQty,
      weightedAvgPrice,
      inventoryValue,
      onSiteRemainingQty,
      onSiteValue,
      onSitePayableCap,
      totalInValue: acc.totalInValue,
      minStockLevel,
      wastageLimitPercent,
      estimatedBoqQty,
      boqVarianceQty,
      boqSource,
      linkedBoqCodes: cat?.linkedBoqCodes,
      netConsumedCost,
      onSiteEligible,
      healthStatus,
      kardex,
      onSiteLots: eligibleLots,
    };
  });

  return {
    balanceRows,
    consumptionCostEvents,
    financialStats: {
      totalInboundValue,
      invoicedInboundValue,
      nonInvoicedInboundValue,
      totalInventoryValue,
      totalOnSiteRemainingValue,
      totalOnSitePayableCeiling,
      onSitePayablePercent: payablePercent,
      mivGrossIssuedValue: Math.round(mivGrossIssuedValue),
      mrvReturnedValue: Math.round(mrvReturnedValue),
      netConsumedMaterialsCost: Math.max(0, Math.round(mivGrossIssuedValue - mrvReturnedValue)),
    },
    qcStats: {
      approvedQcCount,
      conditionalQcCount,
      pendingLabQcCount,
      rejectedQcCount,
    },
    healthStats: {
      totalItemsCount: balanceRows.length,
      lowStockCount,
      outOfStockCount,
      mrvCount: mrvList.length,
      stocktakingCount: stocktakingList.length,
    },
  };
};

export const resolveInventorySkuForItem = (
  balanceRows: EngineMaterialBalanceRow[],
  materialName?: string | null,
  unit?: string | null,
): {
  row?: EngineMaterialBalanceRow;
  unitMismatch: boolean;
  matchingRows: EngineMaterialBalanceRow[];
} => {
  const cleanName = normalizeMaterialName(materialName);
  const cleanUnitText = normalizeMaterialText(unit);
  const matchingRows = balanceRows.filter((b) => normalizeMaterialName(b.materialName) === cleanName);

  if (!materialName || !cleanName || matchingRows.length === 0) {
    return { row: undefined, unitMismatch: false, matchingRows: [] };
  }

  if (cleanUnitText) {
    const exactKey = makeMaterialSkuKey(materialName, unit);
    const exact = matchingRows.find((b) => b.key === exactKey);
    if (exact) return { row: exact, unitMismatch: false, matchingRows };
    return { row: undefined, unitMismatch: true, matchingRows };
  }

  // Unit left blank (legacy record): only auto-resolve if unambiguous single SKU
  return {
    row: matchingRows.length === 1 ? matchingRows[0] : undefined,
    unitMismatch: false,
    matchingRows,
  };
};

export const validateMivBeforeSave = (
  items: Partial<MivMaterialItem>[],
  balanceRows: EngineMaterialBalanceRow[],
  projectMiv: MivRecord[],
  editingDocId?: string | null,
): { ok: boolean; requestedBySku?: Map<string, number>; error?: string } => {
  if (!items || items.length === 0 || items.every((i) => !i.materialName?.trim())) {
    return { ok: false, error: 'حداقل یک ردیف کالای مصرفی باید انتخاب شود.' };
  }

  const requestedBySku = new Map<string, number>();

  for (let idx = 0; idx < items.length; idx++) {
    const it = items[idx];
    const rowLabel = (idx + 1).toLocaleString('fa-IR');
    const qty = Number(it.quantity);
    const waste = Number(it.wastageQty || 0);

    if (!it.materialName?.trim() || !Number.isFinite(qty) || qty <= 0) {
      return {
        ok: false,
        error: `در ردیف ${rowLabel}، انتخاب کالا و مقدار خروجی معتبر (>0) الزامی است.`,
      };
    }
    if (!Number.isFinite(waste) || waste < 0) {
      return {
        ok: false,
        error: `در ردیف ${rowLabel}، مقدار پرت/افت مصالح نمی‌تواند منفی باشد.`,
      };
    }

    const res = resolveInventorySkuForItem(balanceRows, it.materialName, it.unit);
    if (res.unitMismatch) {
      const allowedUnits = res.matchingRows.map((r) => r.unit).join(' / ');
      return {
        ok: false,
        error: `در ردیف ${rowLabel}، واحد «${it.unit || '---'}» با واحد ثبت‌شده در انبار برای «${it.materialName}» (${allowedUnits}) همخوانی ندارد.`,
      };
    }
    if (!res.row) {
      return {
        ok: false,
        error: `در ردیف ${rowLabel}، کالای «${it.materialName}» با واحد متناظر در موجودی انبار یافت نشد.`,
      };
    }

    requestedBySku.set(res.row.key, roundQty((requestedBySku.get(res.row.key) || 0) + qty));
  }

  const oldNonRejectedMiv = editingDocId
    ? projectMiv.find((m) => m.id === editingDocId && !isMaterialDocRejected(m))
    : undefined;

  for (const [skuKey, reqQty] of requestedBySku.entries()) {
    const stockRow = balanceRows.find((b) => b.key === skuKey);
    if (!stockRow) continue;
    const oldQtyInThisDoc =
      oldNonRejectedMiv?.items
        ?.filter((x) => {
          const xSku = makeMaterialSkuKey(x.materialName, x.unit || stockRow.unit);
          return xSku === skuKey;
        })
        .reduce((s, x) => s + (Number(x.quantity) || 0), 0) || 0;

    const availableApproved = Math.max(
      0,
      roundQty(stockRow.remaining - stockRow.pendingMivOut + oldQtyInThisDoc),
    );
    if (reqQty > availableApproved) {
      const qInfo =
        stockRow.quarantineIn > 0
          ? ` (توجه: ${stockRow.quarantineIn.toLocaleString('fa-IR')} ${stockRow.unit} در قرنطینه آزمایشگاه است و تا تایید QC قابل خروج نیست)`
          : '';
      return {
        ok: false,
        error: `خطای قفل QC و موجودی انبار: مقدار درخواستی برای «${stockRow.materialName} (${stockRow.unit})» (${reqQty.toLocaleString('fa-IR')}) بیشتر از موجودی آزاد قابل برداشت (${availableApproved.toLocaleString('fa-IR')} ${stockRow.unit}) است.${qInfo}`,
      };
    }
  }

  return { ok: true, requestedBySku };
};

export const validateMrvBeforeSave = (
  items: { materialName?: string; unit?: string; quantity?: number }[],
  balanceRows: EngineMaterialBalanceRow[],
  projectMrv: MrvRecord[],
  editingDocId?: string | null,
): { ok: boolean; requestedBySku?: Map<string, number>; error?: string } => {
  if (!items || items.length === 0 || items.every((i) => !i.materialName?.trim())) {
    return { ok: false, error: 'تمامی ردیف‌های برگشتی باید دارای کالا و مقدار معتبر (>0) باشند.' };
  }

  const requestedBySku = new Map<string, number>();

  for (let idx = 0; idx < items.length; idx++) {
    const it = items[idx];
    const rowLabel = (idx + 1).toLocaleString('fa-IR');
    const qty = Number(it.quantity);

    if (!it.materialName?.trim() || !Number.isFinite(qty) || qty <= 0) {
      return {
        ok: false,
        error: `در ردیف ${rowLabel}، انتخاب کالا و مقدار برگشتی معتبر (>0) الزامی است.`,
      };
    }

    const res = resolveInventorySkuForItem(balanceRows, it.materialName, it.unit);
    if (res.unitMismatch) {
      const allowedUnits = res.matchingRows.map((r) => r.unit).join(' / ');
      return {
        ok: false,
        error: `در ردیف ${rowLabel}، واحد «${it.unit || '---'}» با واحد ثبت‌شده در انبار برای «${it.materialName}» (${allowedUnits}) همخوانی ندارد.`,
      };
    }
    if (!res.row) {
      return {
        ok: false,
        error: `در ردیف ${rowLabel}، کالای «${it.materialName}» با واحد متناظر در انبار یافت نشد.`,
      };
    }

    requestedBySku.set(res.row.key, roundQty((requestedBySku.get(res.row.key) || 0) + qty));
  }

  const oldNonRejectedMrv = editingDocId
    ? projectMrv.find((m) => m.id === editingDocId && !isMaterialDocRejected(m))
    : undefined;

  for (const [skuKey, reqQty] of requestedBySku.entries()) {
    const stockRow = balanceRows.find((b) => b.key === skuKey);
    if (!stockRow) continue;

    if (stockRow.totalOut <= 0) {
      return {
        ok: false,
        error: `خطای کنترل برگشت مصالح: برای «${stockRow.materialName} (${stockRow.unit})» هیچ حواله خروج تاییدشده‌ای (MIV) ثبت نشده است؛ امکان ثبت برگشت از مصرف وجود ندارد.`,
      };
    }

    const ownPriorQty =
      oldNonRejectedMrv?.items
        ?.filter((x) => makeMaterialSkuKey(x.materialName, x.unit || stockRow.unit) === skuKey)
        .reduce((s, x) => s + (Number(x.quantity) || 0), 0) || 0;

    const maxReturnable = Math.max(
      0,
      roundQty(stockRow.totalOut - stockRow.totalReturned - stockRow.pendingMrvIn + ownPriorQty),
    );

    if (reqQty > maxReturnable) {
      return {
        ok: false,
        error: `خطای کنترل سقف برگشت (MRV): مقدار برگشتی درخواستی برای «${stockRow.materialName} (${stockRow.unit})» (${reqQty.toLocaleString('fa-IR')}) بیشتر از خالص مصالح قابل برگشت (${maxReturnable.toLocaleString('fa-IR')} از کل خروجی ${stockRow.totalOut.toLocaleString('fa-IR')} ${stockRow.unit}) است.`,
      };
    }
  }

  return { ok: true, requestedBySku };
};

export interface ExtractStatementOnSiteParams {
  projectMrs: MrsRecord[];
  projectMiv: MivRecord[];
  projectMrv: MrvRecord[];
  projectStocktaking: StocktakingRecord[];
  projectCatalog: MaterialCatalogSetting[];
  defaultPayablePercent?: number;
  existingTitles?: Set<string>;
}

export interface ExtractStatementOnSiteResult {
  items: StatementMaterialOnSiteItem[];
  skippedQuarantineCount: number;
  skippedConsumedCount: number;
  skippedIneligibleCount: number;
  payablePercentUsed: number;
}

export const extractRemainingOnSiteLotsForStatement = ({
  projectMrs,
  projectMiv,
  projectMrv,
  projectStocktaking,
  projectCatalog,
  defaultPayablePercent = 70,
  existingTitles = new Set<string>(),
}: ExtractStatementOnSiteParams): ExtractStatementOnSiteResult => {
  const pct = clampPercent(defaultPayablePercent, 70);
  const inv = computeMaterialsInventory({
    mrsList: projectMrs,
    mivList: projectMiv,
    mrvList: projectMrv,
    stocktakingList: projectStocktaking,
    catalogList: projectCatalog,
    defaultOnSitePayablePercent: pct,
  });

  // Track diagnostics for transparent feedback to Technical Office user
  let skippedQuarantineCount = 0;
  let skippedIneligibleCount = 0;
  let skippedConsumedCount = 0;

  const eligibleSkuSet = new Set<string>();
  const lotRemainingByMrsItemId = new Map<string, FifoMaterialLot>();
  const avgPriceBySku = new Map<string, number>();

  inv.balanceRows.forEach((row) => {
    avgPriceBySku.set(row.key, row.weightedAvgPrice || 0);
    if (row.onSiteEligible) eligibleSkuSet.add(row.key);
    row.onSiteLots.forEach((lot) => {
      if (lot.mrsItemId) lotRemainingByMrsItemId.set(`${lot.mrsId}::${lot.mrsItemId}`, lot);
    });
  });

  const imported: StatementMaterialOnSiteItem[] = [];
  const seenTitles = new Set<string>(existingTitles);

  projectMrs.forEach((rec) => {
    if ((rec as any).isArchived || isMaterialDocRejected(rec)) return;
    (rec.items || []).forEach((it) => {
      const qc = it.qcStatus || 'APPROVED';
      const skuKey = makeMaterialSkuKey(it.materialName, it.unit);
      const cat = resolveCatalogSettingForSku(projectCatalog, it.materialName, it.unit);
      const isMarkedEligible =
        Boolean(rec.isOnSitePayable) || Boolean(it.onSiteEligible) || Boolean(cat?.onSiteEligible);

      if (!isMarkedEligible) {
        skippedIneligibleCount++;
        return;
      }

      if (qc === 'PENDING_LAB' || qc === 'REJECTED') {
        skippedQuarantineCount++;
        return;
      }

      const lot = lotRemainingByMrsItemId.get(`${rec.id}::${it.id}`);
      const remainingLotQty = lot ? roundQty(lot.remainingQty) : 0;
      if (remainingLotQty <= 0) {
        skippedConsumedCount++;
        return;
      }

      const title = `${normalizeMaterialText(it.materialName || it.materialType || 'مصالح')} (قبض ${rec.serialNumber})`;
      if (seenTitles.has(title)) return;
      seenTitles.add(title);

      const unitPrice = Number(it.unitPrice || 0) || avgPriceBySku.get(skuKey) || 0;
      const totalAmount = Math.round(remainingLotQty * unitPrice * (pct / 100));

      imported.push({
        id: `mos_mrs_${rec.id}_${it.id}`,
        title,
        unit: normalizeMaterialText(it.unit) || 'عدد',
        quantity: remainingLotQty,
        unitPrice,
        payablePercent: pct,
        totalAmount,
        note: rec.invoiceNumber
          ? `فاکتور: ${rec.invoiceNumber} | مانده از ${Number(it.quantity || 0).toLocaleString('fa-IR')}`
          : `قبض ورود MRS ${rec.serialNumber} (مانده پای‌کار)`,
      });
    });
  });

  return {
    items: imported,
    skippedQuarantineCount,
    skippedConsumedCount,
    skippedIneligibleCount,
    payablePercentUsed: pct,
  };
};

// --- Package 3 Helpers: BOQ/BOM Catalog Sync, EVM AC Materials Cost, and Execution Hard-Stops ---

const MATERIAL_CATEGORY_HINTS: Array<{ type: string; keywords: string[]; onSiteDefault?: boolean }> = [
  { type: 'سیمان', keywords: ['سیمان'] },
  { type: 'آرماتور', keywords: ['آرماتور', 'میلگرد', 'فولاد', 'تور سیمی'], onSiteDefault: true },
  { type: 'تیرآهن', keywords: ['تیرآهن', 'پروفیل', 'ورق فولادی', 'اسکلت فلزی', 'نبشی', 'ناودانی'], onSiteDefault: true },
  { type: 'بتن آماده', keywords: ['بتن آماده', 'بتن'] },
  { type: 'شن و ماسه', keywords: ['شن', 'ماسه', 'بیس', 'ساب‌بیس', 'ساب بیس', 'مخلوط کوهی'] },
  { type: 'آجر/بلوک', keywords: ['آجر', 'بلوک', 'سفال', 'هبلکس'], onSiteDefault: true },
  { type: 'لوله و اتصالات', keywords: ['لوله', 'زانو', 'سه‌راهی', 'شیرآلات', 'پلی‌اتیلن', 'چدن', 'فلنج'], onSiteDefault: true },
  { type: 'کابل و تجهیزات برقی', keywords: ['کابل', 'سیم برق', 'سینی کابل', 'تابلو برق'], onSiteDefault: true },
  { type: 'قیر و ایزوگام', keywords: ['قیر', 'ایزوگام', 'عایق رطوبتی'], onSiteDefault: true },
  { type: 'گچ', keywords: ['گچ', 'پودر گچ'] },
  { type: 'رنگ و مصالح تکمیلی', keywords: ['رنگ', 'سرامیک', 'کاشی', 'سنگ پلاک', 'موزاییک'], onSiteDefault: true },
];

export const extractBoqSuggestionsForCatalog = (params: {
  projectId: string;
  estimates: EstimateItem[];
  existingCatalog: MaterialCatalogSetting[];
  balanceRows: EngineMaterialBalanceRow[];
}): {
  mergedCatalog: MaterialCatalogSetting[];
  addedCount: number;
  updatedCount: number;
} => {
  const { projectId, estimates, existingCatalog, balanceRows } = params;
  const projEstimates = (Array.isArray(estimates) ? estimates : []).filter(
    (e) =>
      e &&
      String(e.projectId) === String(projectId) &&
      !(e as any).isArchived &&
      Number(e.quantity || 0) > 0,
  );

  const nextCatalog: MaterialCatalogSetting[] = existingCatalog.map((c) => ({ ...c }));
  let addedCount = 0;
  let updatedCount = 0;

  const findCatIdx = (name: string, unit: string) =>
    nextCatalog.findIndex((c) => makeMaterialSkuKey(c.materialName, c.unit) === makeMaterialSkuKey(name, unit));

  // 1. Ensure any active balance SKU matches linked/auto BOQ and enters catalog cleanly
  balanceRows.forEach((b) => {
    const idx = findCatIdx(b.materialName, b.unit);
    if (idx === -1 && b.estimatedBoqQty > 0) {
      nextCatalog.push({
        id: `cat-boq-${Math.random().toString(36).slice(2, 9)}`,
        projectId,
        materialName: b.materialName,
        materialType: b.materialType || 'سایر',
        unit: b.unit,
        minStockLevel: b.minStockLevel || 0,
        wastageLimitPercent: b.wastageLimitPercent || 5,
        estimatedBoqQty: b.estimatedBoqQty,
        linkedBoqCodes: b.linkedBoqCodes,
        standardUnitPrice: b.weightedAvgPrice || 0,
        onSiteEligible: b.onSiteEligible,
      });
      addedCount++;
    } else if (idx !== -1 && b.estimatedBoqQty > 0 && nextCatalog[idx].estimatedBoqQty !== b.estimatedBoqQty) {
      nextCatalog[idx].estimatedBoqQty = b.estimatedBoqQty;
      updatedCount++;
    }
  });

  // 2. Scan Unit-Price estimates for material-supply BOQ rows not yet represented
  projEstimates.forEach((est) => {
    const descClean = normalizeMaterialText(est.description);
    const unitClean = normalizeMaterialText(est.unit) || 'واحد';
    const qty = roundQty(Number(est.quantity || 0));
    if (!descClean || qty <= 0) return;

    const hint = MATERIAL_CATEGORY_HINTS.find((h) => h.keywords.some((kw) => descClean.includes(kw)));
    const isMaterialHint =
      Boolean(hint) ||
      descClean.includes('تهیه و حمل') ||
      descClean.includes('تهیه مصالح') ||
      est.itemType === 'INVOICE';
    if (!isMaterialHint) return;

    // Check if an existing catalog row already links this BOQ code or matches name+unit
    const estCodeNorm = normalizeBoqRef(est.code);
    const alreadyLinked = nextCatalog.find(
      (c) =>
        Array.isArray(c.linkedBoqCodes) &&
        estCodeNorm &&
        c.linkedBoqCodes.some((lc) => normalizeBoqRef(lc) === estCodeNorm),
    );
    if (alreadyLinked) return;

    const exactIdx = findCatIdx(descClean, unitClean);
    if (exactIdx !== -1) {
      const target = nextCatalog[exactIdx];
      const codes = new Set([...(target.linkedBoqCodes || [])]);
      if (est.code) codes.add(est.code);
      target.linkedBoqCodes = Array.from(codes);
      if (target.estimatedBoqQty <= 0) {
        target.estimatedBoqQty = qty;
        updatedCount++;
      }
      if (target.standardUnitPrice <= 0 && Number(est.unitPrice || 0) > 0) {
        target.standardUnitPrice = Math.round(Number(est.unitPrice));
      }
      return;
    }

    // Short readable name capped cleanly while keeping full BOQ link
    const shortName = descClean.length > 52 ? `${descClean.slice(0, 50).trim()}…` : descClean;
    const shortIdx = findCatIdx(shortName, unitClean);
    if (shortIdx !== -1) return;

    nextCatalog.push({
      id: `cat-est-${est.id || Math.random().toString(36).slice(2, 9)}`,
      projectId,
      materialName: shortName,
      materialType: hint?.type || 'سایر',
      unit: unitClean,
      minStockLevel: Math.max(1, Math.round(qty * 0.1)),
      wastageLimitPercent: 5,
      estimatedBoqQty: qty,
      linkedBoqCodes: est.code ? [est.code] : [],
      bomCoefficient: 1,
      standardUnitPrice: Math.round(Number(est.unitPrice || 0)),
      onSiteEligible: Boolean(hint?.onSiteDefault),
    });
    addedCount++;
  });

  return { mergedCatalog: nextCatalog, addedCount, updatedCount };
};

export interface MaterialsEvmActualCostResult {
  totalNetConsumedCost: number;
  unbilledConsumedCost: number;
  totalInventoryValue: number;
  invoicedInboundValue: number;
  mivGrossIssuedValue: number;
  mrvReturnedValue: number;
  unbilledVoucherCount: number;
}

export const computeMaterialsActualCostForEvm = (params: {
  projectId: string;
  mrsList: MrsRecord[];
  mivList: MivRecord[];
  mrvList: MrvRecord[];
  stocktakingList?: StocktakingRecord[];
  catalogList?: MaterialCatalogSetting[];
  estimates?: EstimateItem[];
  latestApprovedStatementDate?: string | null;
  approvedStatementsCount?: number;
}): MaterialsEvmActualCostResult => {
  const pId = String(params.projectId || '').trim();
  const pMrs = (params.mrsList || []).filter((m) => m && String(m.projectId || '').trim() === pId);
  const pMiv = (params.mivList || []).filter((m) => m && String(m.projectId || '').trim() === pId);
  const pMrv = (params.mrvList || []).filter((m) => m && String(m.projectId || '').trim() === pId);
  const pStk = (params.stocktakingList || []).filter((m) => m && String(m.projectId || '').trim() === pId);
  const pCat = (params.catalogList || []).filter((m) => m && String(m.projectId || '').trim() === pId);
  const pEst = (params.estimates || []).filter((m) => m && String(m.projectId || '').trim() === pId);

  const inv = computeMaterialsInventory({
    mrsList: pMrs,
    mivList: pMiv,
    mrvList: pMrv,
    stocktakingList: pStk,
    catalogList: pCat,
    estimates: pEst,
  });

  const cutoffEpoch =
    params.approvedStatementsCount && params.approvedStatementsCount > 0 && params.latestApprovedStatementDate
      ? getShamsiSortEpoch(params.latestApprovedStatementDate)
      : 0;

  let unbilledRaw = 0;
  const unbilledSerials = new Set<string>();
  (inv.consumptionCostEvents || []).forEach((ev) => {
    if (cutoffEpoch <= 0 || ev.epoch > cutoffEpoch) {
      unbilledRaw += ev.amount;
      if (ev.serialNumber) unbilledSerials.add(ev.serialNumber);
    }
  });

  return {
    totalNetConsumedCost: inv.financialStats.netConsumedMaterialsCost,
    unbilledConsumedCost: Math.max(0, Math.round(unbilledRaw)),
    totalInventoryValue: inv.financialStats.totalInventoryValue,
    invoicedInboundValue: inv.financialStats.invoicedInboundValue,
    mivGrossIssuedValue: inv.financialStats.mivGrossIssuedValue,
    mrvReturnedValue: inv.financialStats.mrvReturnedValue,
    unbilledVoucherCount: unbilledSerials.size,
  };
};

export interface ExecutionMaterialQuotaRow {
  key: string;
  materialName: string;
  unit: string;
  approvedQty: number;
  returnedQty: number;
  netIssuedQuota: number;
  consumedQty: number;
  remainingQty: number;
}

export interface ExecutionMrsMaterialRow {
  key: string;
  materialName: string;
  unit: string;
  inboundQty: number;
  quarantineQty: number;
  serials: string[];
}

export const computeExecutionMaterialQuotas = (params: {
  projectId: string;
  mrsList: MrsRecord[];
  mivList: MivRecord[];
  mrvList: MrvRecord[];
  reports: DailyReport[];
  editingReportId?: string | null;
}): {
  mivQuotas: ExecutionMaterialQuotaRow[];
  mrsMaterials: ExecutionMrsMaterialRow[];
  quotaBySku: Map<string, ExecutionMaterialQuotaRow>;
  mrsBySku: Map<string, ExecutionMrsMaterialRow>;
} => {
  const pId = String(params.projectId || '').trim();
  const approvedMivs = (params.mivList || []).filter(
    (m) => m && String(m.projectId) === pId && !(m as any).isArchived && isMaterialDocApproved(m),
  );
  const approvedMrvs = (params.mrvList || []).filter(
    (m) => m && String(m.projectId) === pId && !(m as any).isArchived && isMaterialDocApproved(m),
  );
  const approvedMrs = (params.mrsList || []).filter(
    (m) => m && String(m.projectId) === pId && !(m as any).isArchived && isMaterialDocApproved(m),
  );

  // Build MRS approved + quarantine SKU map
  const mrsBySku = new Map<string, ExecutionMrsMaterialRow>();
  approvedMrs.forEach((m) => {
    (m.items || []).forEach((it) => {
      if (!it.materialName?.trim()) return;
      const qc = it.qcStatus || 'APPROVED';
      if (qc === 'REJECTED') return;
      const cleanName = normalizeMaterialText(it.materialName);
      const cleanUnit = normalizeMaterialText(it.unit) || 'واحد';
      const sku = makeMaterialSkuKey(cleanName, cleanUnit);
      if (!mrsBySku.has(sku)) {
        mrsBySku.set(sku, {
          key: sku,
          materialName: cleanName,
          unit: cleanUnit,
          inboundQty: 0,
          quarantineQty: 0,
          serials: [],
        });
      }
      const entry = mrsBySku.get(sku)!;
      const qty = Math.max(0, Number(it.quantity) || 0);
      if (qc === 'PENDING_LAB') entry.quarantineQty = roundQty(entry.quarantineQty + qty);
      else entry.inboundQty = roundQty(entry.inboundQty + qty);
      if (m.serialNumber && !entry.serials.includes(m.serialNumber)) {
        entry.serials.push(m.serialNumber);
      }
    });
  });

  // Aggregate MIV by composite normalized SKU
  const mivAgg = new Map<string, { materialName: string; unit: string; approvedQty: number }>();
  approvedMivs.forEach((m) => {
    (m.items || []).forEach((it) => {
      if (!it.materialName?.trim()) return;
      const cleanName = normalizeMaterialText(it.materialName);
      const cleanUnit = normalizeMaterialText(it.unit) || 'واحد';
      const sku = makeMaterialSkuKey(cleanName, cleanUnit);
      if (!mivAgg.has(sku)) {
        mivAgg.set(sku, { materialName: cleanName, unit: cleanUnit, approvedQty: 0 });
      }
      mivAgg.get(sku)!.approvedQty = roundQty(
        mivAgg.get(sku)!.approvedQty + Math.max(0, Number(it.quantity) || 0),
      );
    });
  });

  // Resolve legacy unitless items safely to matching single MIV SKU
  const resolveMivSku = (matName?: string | null, unit?: string | null): string => {
    const cleanUnit = normalizeMaterialText(unit);
    if (cleanUnit) return makeMaterialSkuKey(matName, cleanUnit);
    const targetName = normalizeMaterialName(matName);
    const matches = Array.from(mivAgg.entries()).filter(
      ([, v]) => normalizeMaterialName(v.materialName) === targetName,
    );
    if (matches.length === 1) return matches[0][0];
    return makeMaterialSkuKey(matName, 'واحد');
  };

  // Aggregate MRV returns by SKU
  const mrvAgg = new Map<string, number>();
  approvedMrvs.forEach((m) => {
    (m.items || []).forEach((it) => {
      if (!it.materialName?.trim()) return;
      const sku = resolveMivSku(it.materialName, it.unit);
      mrvAgg.set(sku, roundQty((mrvAgg.get(sku) || 0) + Math.max(0, Number(it.quantity) || 0)));
    });
  });

  // Aggregate consumed quantities across active non-rejected Daily Reports (excluding editingReportId)
  const consumedAgg = new Map<string, number>();
  (params.reports || [])
    .filter(
      (r) =>
        r &&
        String(r.projectId) === pId &&
        r.status !== WorkflowStatus.REJECTED &&
        (!params.editingReportId || String(r.id) !== String(params.editingReportId)),
    )
    .forEach((r) => {
      (r.materials || []).forEach((m) => {
        if (!m.materialName?.trim()) return;
        const sku = resolveMivSku(m.materialName, m.unit);
        consumedAgg.set(
          sku,
          roundQty((consumedAgg.get(sku) || 0) + Math.max(0, Number(m.consumedQty) || 0)),
        );
      });
    });

  const quotaBySku = new Map<string, ExecutionMaterialQuotaRow>();
  const mivQuotas: ExecutionMaterialQuotaRow[] = Array.from(mivAgg.entries()).map(([sku, m]) => {
    const returnedQty = mrvAgg.get(sku) || 0;
    const netIssuedQuota = Math.max(0, roundQty(m.approvedQty - returnedQty));
    const consumedQty = consumedAgg.get(sku) || 0;
    const remainingQty = Math.max(0, roundQty(netIssuedQuota - consumedQty));
    const row: ExecutionMaterialQuotaRow = {
      key: sku,
      materialName: m.materialName,
      unit: m.unit,
      approvedQty: m.approvedQty,
      returnedQty,
      netIssuedQuota,
      consumedQty,
      remainingQty,
    };
    quotaBySku.set(sku, row);
    return row;
  });

  return {
    mivQuotas,
    mrsMaterials: Array.from(mrsBySku.values()),
    quotaBySku,
    mrsBySku,
  };
};

export const validateDailyReportMaterialsBeforeSave = (params: {
  formMaterials: DailyReportMaterial[];
  projectId: string;
  mrsList: MrsRecord[];
  mivList: MivRecord[];
  mrvList: MrvRecord[];
  reports: DailyReport[];
  editingReportId?: string | null;
  contractType?: string;
}): { ok: boolean; error?: string; quotas: ExecutionMaterialQuotaRow[] } => {
  const { mivQuotas, quotaBySku, mrsBySku } = computeExecutionMaterialQuotas(params);
  const rows = params.formMaterials || [];
  const requestedConsumeBySku = new Map<string, { qty: number; label: string; unit: string }>();

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const rowNum = (idx + 1).toLocaleString('fa-IR');
    const name = normalizeMaterialText(row.materialName);
    const unit = normalizeMaterialText(row.unit);
    const received = Number(row.receivedQty || 0);
    const consumed = Number(row.consumedQty || 0);

    if (!Number.isFinite(received) || received < 0 || !Number.isFinite(consumed) || consumed < 0) {
      return {
        ok: false,
        error: `در ردیف ${rowNum} بخش مصالح، مقدار وارده یا مصرفی نمی‌تواند منفی باشد.`,
        quotas: mivQuotas,
      };
    }

    if ((received > 0 || consumed > 0) && !name) {
      return {
        ok: false,
        error: `در ردیف ${rowNum} بخش مصالح، وارد کردن نام کالا الزامی است.`,
        quotas: mivQuotas,
      };
    }

    if (consumed <= 0 || !name) continue;

    // Resolve matching MIV SKU
    const exactSku = makeMaterialSkuKey(name, unit);
    let mivMatch = unit ? quotaBySku.get(exactSku) : undefined;
    const sameNameMivs = mivQuotas.filter(
      (q) => normalizeMaterialName(q.materialName) === normalizeMaterialName(name),
    );

    if (!mivMatch && sameNameMivs.length > 0) {
      if (!unit && sameNameMivs.length === 1) {
        mivMatch = sameNameMivs[0];
      } else if (unit) {
        const allowedUnits = sameNameMivs.map((q) => q.unit).join(' / ');
        return {
          ok: false,
          error: `عدم انطباق واحد مصالح در ردیف ${rowNum}: واحد «${unit}» با واحد حواله MIV تاییدشده برای «${name}» (${allowedUnits}) مطابقت ندارد.`,
          quotas: mivQuotas,
        };
      }
    }

    if (!mivMatch) {
      // Allow Cost-Plus direct invoiced purchase only when invoiceRef & directCost are explicitly supplied
      const isCostPlusDirectPurchase =
        params.contractType === 'COST_PLUS' &&
        Number(row.directCost || 0) > 0 &&
        Boolean((row.invoiceRef || '').trim());

      if (isCostPlusDirectPurchase) continue;

      const mrsMatch =
        mrsBySku.get(exactSku) ||
        Array.from(mrsBySku.values()).find(
          (m) => normalizeMaterialName(m.materialName) === normalizeMaterialName(name),
        );

      if (mrsMatch && mrsMatch.quarantineQty > 0 && mrsMatch.inboundQty <= 0) {
        return {
          ok: false,
          error: `قفل کنترل کیفی و انبار (ردیف ${rowNum}): کالای «${name}» در انبار در وضعیت قرنطینه آزمایشگاهی (QC) است و هنوز حواله خروج MIV تاییدشده ندارد.`,
          quotas: mivQuotas,
        };
      }

      return {
        ok: false,
        error: `قفل حواله خروج انبار (ردیف ${rowNum}): برای مصرف «${name}${unit ? ` (${unit})` : ''}» هیچ حواله خروج تاییدشده‌ای (MIV) در انبار ثبت نشده است. ابتدا حواله MIV صادر و تایید نمایید.`,
        quotas: mivQuotas,
      };
    }

    const prevReq = requestedConsumeBySku.get(mivMatch.key);
    requestedConsumeBySku.set(mivMatch.key, {
      qty: roundQty((prevReq?.qty || 0) + consumed),
      label: mivMatch.materialName,
      unit: mivMatch.unit,
    });
  }

  // Enforce cumulative quota across all rows in this daily report
  for (const [sku, req] of requestedConsumeBySku.entries()) {
    const quota = quotaBySku.get(sku);
    if (!quota) continue;
    if (req.qty > quota.remainingQty) {
      return {
        ok: false,
        error: `قفل سقف سهمیه MIV: مجموع مصرف درخواستی برای «${req.label} (${req.unit})» (${req.qty.toLocaleString('fa-IR')}) بیشتر از مانده مجاز حواله‌های تاییدشده پس از کسر برگشتی MRV و گزارش‌های قبلی (${quota.remainingQty.toLocaleString('fa-IR')} ${req.unit}) است.`,
        quotas: mivQuotas,
      };
    }
  }

  return { ok: true, quotas: mivQuotas };
};

