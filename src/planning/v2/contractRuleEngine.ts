import {
  DailyReport,
  EstimateItem,
  MetreRow,
  PlanningActivity,
  WorkflowStatus,
} from '../../../types';
import { EvmEngineService } from '../../../services/evmEngineService';
import {
  addDaysToShamsiDate,
  calculateActivityPlannedProgress,
  calculateShamsiDayDiff,
  compareShamsiDates,
  getTodayShamsi,
  jalaliToDayNumber,
  parseShamsiDate,
} from '../../../utils/dateUtils';
import { calculateWbsActualProgressFromMetres } from '../../utils/cpmAndBoqWbsEngine';
import { PlanningContractAdapter } from './contractAdapter';
import {
  BaselineLegalTrigger,
  ContractStrategySummary,
  EvmSnapshotMetricsV2,
  ScheduleNodeV2,
} from './types';

const loadStorage = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw === 'undefined' || raw === 'null') return fallback;
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback)) {
      return (Array.isArray(parsed)
        ? parsed.filter((x) => x !== null && x !== undefined)
        : fallback) as unknown as T;
    }
    return parsed as T;
  } catch {
    return fallback;
  }
};

const loadCleanArray = <T extends Record<string, any>>(key: string): T[] => {
  const arr = loadStorage<any[]>(key, []);
  return Array.isArray(arr)
    ? arr.filter((item): item is T => Boolean(item && typeof item === 'object'))
    : [];
};

const safeNum = (v: any, fb = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
};

const normKey = (v: any): string =>
  String(v || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim()
    .toLowerCase();

const isStatementActiveOrApproved = (s: any): boolean => {
  if (!s) return false;
  if (s.isFinalFrozen) return true;
  const st = s.workflowStatus || s.status;
  return (
    st !== WorkflowStatus.DRAFT &&
    st !== WorkflowStatus.REJECTED &&
    st !== 'DRAFT' &&
    st !== 'REJECTED'
  );
};

export interface WeightedProgressResultV2 {
  plannedPercent: number;
  actualPercent: number;
  financialPlannedPercent: number;
  financialActualPercent: number;
  leafCount: number;
  totalWeight: number;
  isWeightNormalized: boolean;
}

export interface RebaselineLegalityCheckResult {
  allowed: boolean;
  reason?: string;
  requiresSupervisorUnlock: boolean;
}

export interface NodeSourceCandidateV2 {
  nodeId: string;
  statementPercent: number;
  statementQty: number;
  statementRefLabel?: string;
  dailyPeriodDeltaPercent: number;
  dailyPeriodQty: number;
  dailyCumulativePercent: number;
  dailyCumulativeQty: number;
  dailyReportsCount: number;
  dailyCost: number;
  milestoneVerified: boolean;
  qcGatePassed: boolean;
  maxAllowedPercent: number;
}

export const ContractRuleEngine = {
  /**
   * Computes planned progress of each ScheduleNodeV2 as of a target Data Date,
   * respects post-replan interpolation, and enforces contract-type Rules of Credit
   * (especially Lump-Sum QC Hold Point 95% cap before inspection approval).
   */
  evaluateNodesAsOfDate(
    nodes: ScheduleNodeV2[],
    contractSummary: ContractStrategySummary,
    dataDate?: string,
  ): ScheduleNodeV2[] {
    const refDate = dataDate || getTodayShamsi();
    const projectId = contractSummary.projectId;
    const safeNodes = (Array.isArray(nodes) ? nodes : []).filter((n) => Boolean(n && typeof n === 'object'));

    return safeNodes.map((node) => {
      const autoPlan = calculateActivityPlannedProgress(
        node.baselineStartDate,
        node.baselineEndDate,
        refDate,
      );

      let plannedProgress = autoPlan.plannedProgress;
      if (
        node.replanRevisionCount &&
        node.replanRevisionCount > 0 &&
        node.actualProgressAtReplan !== undefined
      ) {
        const baseProg = Math.min(
          100,
          Math.max(0, Number(node.actualProgressAtReplan) || 0),
        );
        plannedProgress = Math.min(
          100,
          Math.round(
            (baseProg + (100 - baseProg) * (autoPlan.plannedProgress / 100)) * 10,
          ) / 10,
        );
      }

      let effectiveActual = Math.min(
        100,
        Math.max(0, Number(node.actualProgress) || 0),
      );

      let qcGatePassed = node.qcGatePassed;
      if (contractSummary.contractType === 'LUMP_SUM') {
        qcGatePassed = PlanningContractAdapter.hasPassedQcMilestoneGate(
          projectId,
          node,
        );
        if (effectiveActual > 95 && !qcGatePassed) {
          effectiveActual = 95;
        }
      }

      const status: PlanningActivity['status'] =
        effectiveActual >= 100
          ? 'COMPLETED'
          : effectiveActual < plannedProgress - 10 && plannedProgress > 0
          ? 'DELAYED'
          : effectiveActual > 0
          ? 'IN_PROGRESS'
          : 'NOT_STARTED';

      return {
        ...node,
        plannedProgress,
        actualProgress: Math.round(effectiveActual * 100) / 100,
        qcGatePassed,
        durationDays: node.durationDays || autoPlan.totalDays || 1,
        status,
      };
    });
  },

  /**
   * Synchronizes actual progress onto WBS/Schedule nodes from verified sources:
   * - Approved/active Statements & Metres (BOQ / CBS / Lump-Sum)
   * - Non-draft, non-rejected Daily Reports (Execution)
   * Enforces contract-specific Rules of Credit without ever overwriting higher verified progress silently.
   */
  syncActualProgressFromSources(
    nodes: ScheduleNodeV2[],
    projectId: string,
    contractSummary: ContractStrategySummary,
  ): {
    nodes: ScheduleNodeV2[];
    syncedDailyReportsCount: number;
    approvedStatementsCount: number;
  } {
    const pId = String(projectId ?? '').trim();
    const safeNodes = (Array.isArray(nodes) ? nodes : []).filter((n) => Boolean(n && typeof n === 'object'));
    const estimates = loadCleanArray<EstimateItem>('hamyar_estimates').filter(
      (e) => String(e.projectId || '1').trim() === pId,
    );
    const metres = loadCleanArray<MetreRow>('hamyar_metres').filter(
      (m) => String(m.projectId || '1').trim() === pId && !m.isArchived,
    );

    // 1. BOQ & Metre progress via cpmAndBoqWbsEngine
    const asActivities: PlanningActivity[] = safeNodes.map((n) => ({
      id: n.id,
      projectId: n.projectId,
      code: n.code,
      title: n.title,
      cbsNodeId: n.cbsNodeId,
      weightPercent: n.weightPercent,
      financialWeightPercent: n.financialWeightPercent,
      discipline: n.discipline,
      disciplineTitle: n.disciplineTitle,
      mappedBoqCodes: Array.isArray(n.mappedBoqCodes) ? n.mappedBoqCodes : undefined,
      baselineStartDate: n.baselineStartDate,
      baselineEndDate: n.baselineEndDate,
      durationDays: n.durationDays,
      plannedProgress: n.plannedProgress,
      actualProgress: n.actualProgress,
      status: n.status,
      unit: n.unit,
      totalQuantity: n.totalQuantity,
      unitPrice: n.unitPrice,
      allocatedAmount: n.allocatedAmount,
      executedQuantity: n.executedQuantity,
    }));

    const metreSynced =
      contractSummary.contractType === 'FEHREST_BAHA' ||
      contractSummary.contractType === 'CBS' ||
      contractSummary.contractType === 'LUMP_SUM' ||
      contractSummary.contractType === 'COST_PLUS'
        ? calculateWbsActualProgressFromMetres(asActivities, estimates, metres, pId)
        : asActivities;

    const metreProgressById = new Map<string, number>();
    const metreQtyById = new Map<string, number>();
    metreSynced.forEach((a) => {
      if (!a) return;
      metreProgressById.set(a.id, safeNum(a.actualProgress, 0));
      if (a.executedQuantity !== undefined) {
        metreQtyById.set(a.id, safeNum(a.executedQuantity, 0));
      }
    });

    // 2. Statements cumulative mapping (including CBS `values` array synced from Technical Office)
    const statements = [
      ...loadCleanArray<any>('hamyar_statements'),
      ...loadCleanArray<any>('hamyar_cbs_statements'),
      ...loadCleanArray<any>('hamyar_contractor_statements'),
      ...loadCleanArray<any>('hamyar_progress_statements'),
      ...loadCleanArray<any>('hamyar_price_list_statements'),
    ].filter(
      (s) =>
        s &&
        String(s.projectId || '1').trim() === pId &&
        isStatementActiveOrApproved(s),
    );

    const stmtNodeProgress = new Map<string, number>();
    const stmtNodeQty = new Map<string, number>();
    statements.forEach((stmt) => {
      const items = Array.isArray(stmt.values) && stmt.values.length > 0
        ? stmt.values
        : Array.isArray(stmt.items)
        ? stmt.items
        : Array.isArray(stmt.nodes)
        ? stmt.nodes
        : Array.isArray(stmt.cbsItems)
        ? stmt.cbsItems
        : [];
      items.forEach((it: any) => {
        if (!it || typeof it !== 'object') return;
        const keys = Array.from(
          new Set(
            [
              normKey(it.cbsNodeId),
              normKey(it.cbsId),
              normKey(it.cbsCode),
              normKey(it.wbsCode),
              normKey(it.code),
              normKey(it.itemCode),
            ].filter(Boolean),
          ),
        );
        if (keys.length === 0) return;
        const pct = safeNum(
          it.cumulativeProgressPercent ??
            it.employerProgressPercent ??
            it.consultantProgressPercent ??
            it.currentProgressPercent ??
            it.progressPercent ??
            it.actualProgress ??
            it.cumulativePercent ??
            0,
          0,
        );
        const qty = safeNum(it.cumulativeQuantity ?? it.cumulativeQty ?? it.currentQuantity ?? it.currentQty ?? it.quantity ?? 0, 0);
        keys.forEach((k) => {
          if (pct > 0) {
            stmtNodeProgress.set(k, Math.max(stmtNodeProgress.get(k) || 0, Math.min(100, pct)));
          }
          if (qty > 0) {
            stmtNodeQty.set(k, Math.max(stmtNodeQty.get(k) || 0, qty));
          }
        });
      });
    });

    // 3. Verified Daily Reports (Execution)
    const dailyReports = loadCleanArray<DailyReport>('hamyar_daily_reports').filter(
      (r) =>
        String(r.projectId || '1').trim() === pId &&
        r.status !== WorkflowStatus.DRAFT &&
        r.status !== WorkflowStatus.REJECTED,
    );

    const dailyProgressByKey = new Map<string, number>();
    const dailyQtyByKey = new Map<string, number>();
    const dailyCostByKey = new Map<string, number>();
    const milestoneVerifiedByKey = new Set<string>();

    dailyReports.forEach((rep) => {
      (Array.isArray(rep.workItems) ? rep.workItems : []).forEach((wi) => {
        if (!wi || typeof wi !== 'object') return;
        const keys = Array.from(
          new Set([normKey(wi.cbsNodeId), normKey(wi.itemCode)].filter(Boolean)),
        );
        keys.forEach((k) => {
          if (wi.nodeProgressPercent !== undefined && Number(wi.nodeProgressPercent) > 0) {
            dailyProgressByKey.set(
              k,
              Math.min(100, (dailyProgressByKey.get(k) || 0) + safeNum(wi.nodeProgressPercent, 0)),
            );
          }
          if (wi.quantity && Number(wi.quantity) > 0) {
            dailyQtyByKey.set(k, (dailyQtyByKey.get(k) || 0) + safeNum(wi.quantity, 0));
          }
          if (wi.actualCost && Number(wi.actualCost) > 0) {
            dailyCostByKey.set(k, (dailyCostByKey.get(k) || 0) + safeNum(wi.actualCost, 0));
          }
          if (wi.milestoneStatus === 'VERIFIED' || wi.milestoneStatus === 'ACHIEVED') {
            milestoneVerifiedByKey.add(k);
          }
        });
      });
    });

    // 4. Reconcile per node respecting Contract Strategy
    const updatedNodes = safeNodes.map((node) => {
      const keys = Array.from(
        new Set([normKey(node.id), normKey(node.code), normKey(node.cbsNodeId)].filter(Boolean)),
      );

      let candidatePct = Number(node.actualProgress || 0);
      const fromMetres = metreProgressById.get(node.id) || 0;
      if (fromMetres > candidatePct) candidatePct = fromMetres;

      let bestQty = Math.max(Number(node.executedQuantity || 0), metreQtyById.get(node.id) || 0);

      keys.forEach((k) => {
        const sPct = stmtNodeProgress.get(k);
        if (sPct !== undefined && sPct > candidatePct) candidatePct = sPct;

        const dPct = dailyProgressByKey.get(k);
        if (dPct !== undefined && dPct > candidatePct) candidatePct = dPct;

        const qtySum = Math.max(stmtNodeQty.get(k) || 0, dailyQtyByKey.get(k) || 0);
        if (qtySum > bestQty) bestQty = qtySum;
        if (qtySum > 0 && node.totalQuantity && node.totalQuantity > 0) {
          const byQty = Math.min(100, (qtySum / node.totalQuantity) * 100);
          if (byQty > candidatePct) candidatePct = byQty;
        }

        if (contractSummary.contractType === 'COST_PLUS' && node.allocatedAmount && node.allocatedAmount > 0) {
          const costSum = dailyCostByKey.get(k) || 0;
          if (costSum > 0) {
            const byCost = Math.min(100, (costSum / node.allocatedAmount) * 100);
            if (byCost > candidatePct) candidatePct = byCost;
          }
        }
      });

      if (contractSummary.contractType === 'LUMP_SUM') {
        const qcPassed =
          PlanningContractAdapter.hasPassedQcMilestoneGate(pId, node) ||
          keys.some((k) => milestoneVerifiedByKey.has(k));
        if (candidatePct > 95 && !qcPassed) {
          candidatePct = 95;
        }
      }

      return {
        ...node,
        executedQuantity: bestQty > 0 ? Math.round(bestQty * 100) / 100 : node.executedQuantity,
        actualProgress: Math.round(Math.min(100, Math.max(0, candidatePct)) * 100) / 100,
      };
    });

    return {
      nodes: updatedNodes,
      syncedDailyReportsCount: dailyReports.length,
      approvedStatementsCount: statements.length,
    };
  },

  /**
   * Collects per-node candidate physical progress broken down cleanly by source
   * (Statements & Metres vs Daily Reports inside period vs QC Gates) for Multi-Method Entry.
   */
  collectSourceCandidatesForPeriod(
    nodes: ScheduleNodeV2[],
    projectId: string,
    contractSummary: ContractStrategySummary,
    periodStartDate?: string,
    periodEndDate?: string,
  ): {
    byNodeId: Record<string, NodeSourceCandidateV2>;
    approvedStatementsCount: number;
    periodDailyReportsCount: number;
    totalDailyReportsCount: number;
  } {
    const pId = String(projectId ?? '').trim();
    const safeNodes = (Array.isArray(nodes) ? nodes : []).filter((n) => Boolean(n && typeof n === 'object'));
    const estimates = loadCleanArray<EstimateItem>('hamyar_estimates').filter(
      (e) => String(e.projectId || '1').trim() === pId,
    );
    const allMetres = loadCleanArray<MetreRow>('hamyar_metres').filter(
      (m) => String(m.projectId || '1').trim() === pId && !m.isArchived,
    );
    const filteredMetres = periodEndDate
      ? allMetres.filter((m: any) => !m.date || compareShamsiDates(String(m.date), periodEndDate) <= 0)
      : allMetres;

    const asActivities: PlanningActivity[] = safeNodes.map((n) => ({
      id: n.id,
      projectId: n.projectId,
      code: n.code,
      title: n.title,
      cbsNodeId: n.cbsNodeId,
      weightPercent: n.weightPercent,
      financialWeightPercent: n.financialWeightPercent,
      discipline: n.discipline,
      disciplineTitle: n.disciplineTitle,
      mappedBoqCodes: Array.isArray(n.mappedBoqCodes) ? n.mappedBoqCodes : undefined,
      baselineStartDate: n.baselineStartDate,
      baselineEndDate: n.baselineEndDate,
      durationDays: n.durationDays,
      plannedProgress: n.plannedProgress,
      actualProgress: 0,
      status: n.status,
      unit: n.unit,
      totalQuantity: n.totalQuantity,
      unitPrice: n.unitPrice,
      allocatedAmount: n.allocatedAmount,
      executedQuantity: n.executedQuantity,
    }));

    const metreSynced =
      contractSummary.contractType === 'FEHREST_BAHA' ||
      contractSummary.contractType === 'CBS' ||
      contractSummary.contractType === 'LUMP_SUM' ||
      contractSummary.contractType === 'COST_PLUS'
        ? calculateWbsActualProgressFromMetres(asActivities, estimates, filteredMetres, pId)
        : asActivities;

    const metrePctById = new Map<string, number>();
    const metreQtyById = new Map<string, number>();
    metreSynced.forEach((a) => {
      if (!a) return;
      metrePctById.set(a.id, safeNum(a.actualProgress, 0));
      metreQtyById.set(a.id, safeNum(a.executedQuantity, 0));
    });

    const statements = [
      ...loadCleanArray<any>('hamyar_statements'),
      ...loadCleanArray<any>('hamyar_cbs_statements'),
      ...loadCleanArray<any>('hamyar_contractor_statements'),
      ...loadCleanArray<any>('hamyar_progress_statements'),
      ...loadCleanArray<any>('hamyar_price_list_statements'),
    ].filter((s) => {
      if (!s || String(s.projectId || '1').trim() !== pId || !isStatementActiveOrApproved(s)) {
        return false;
      }
      const sDate = s.statementDate || s.endDate || s.date || s.approvalDate;
      if (periodEndDate && sDate && compareShamsiDates(String(sDate), periodEndDate) > 0) {
        return false;
      }
      return true;
    });

    const stmtPctByKey = new Map<string, number>();
    const stmtQtyByKey = new Map<string, number>();
    const stmtRefByKey = new Map<string, string>();
    statements.forEach((stmt) => {
      const refNum = stmt.statementNumber || stmt.number || stmt.title || 'صورت‌وضعیت';
      const items = Array.isArray(stmt.values) && stmt.values.length > 0
        ? stmt.values
        : Array.isArray(stmt.items)
        ? stmt.items
        : Array.isArray(stmt.nodes)
        ? stmt.nodes
        : Array.isArray(stmt.cbsItems)
        ? stmt.cbsItems
        : [];
      items.forEach((it: any) => {
        if (!it || typeof it !== 'object') return;
        const keys = Array.from(
          new Set(
            [
              normKey(it.cbsNodeId),
              normKey(it.cbsId),
              normKey(it.cbsCode),
              normKey(it.wbsCode),
              normKey(it.code),
              normKey(it.itemCode),
            ].filter(Boolean),
          ),
        );
        const pct = safeNum(
          it.cumulativeProgressPercent ??
            it.employerProgressPercent ??
            it.consultantProgressPercent ??
            it.currentProgressPercent ??
            it.progressPercent ??
            it.actualProgress ??
            it.cumulativePercent ??
            0,
          0,
        );
        const qty = safeNum(it.cumulativeQuantity ?? it.cumulativeQty ?? it.currentQuantity ?? it.currentQty ?? it.quantity ?? 0, 0);
        keys.forEach((k) => {
          if (pct > (stmtPctByKey.get(k) || 0)) {
            stmtPctByKey.set(k, Math.min(100, pct));
            stmtRefByKey.set(k, String(refNum));
          }
          if (qty > 0) {
            stmtQtyByKey.set(k, Math.max(stmtQtyByKey.get(k) || 0, qty));
            if (!stmtRefByKey.has(k)) stmtRefByKey.set(k, String(refNum));
          }
        });
      });
    });

    const dailyReports = loadCleanArray<DailyReport>('hamyar_daily_reports').filter((r) => {
      if (
        String(r.projectId || '1').trim() !== pId ||
        r.status === WorkflowStatus.DRAFT ||
        r.status === WorkflowStatus.REJECTED
      ) {
        return false;
      }
      if (periodEndDate && r.date && compareShamsiDates(String(r.date), periodEndDate) > 0) {
        return false;
      }
      return true;
    });

    const periodReports = dailyReports.filter((r) => {
      if (!periodStartDate || !r.date) return true;
      return compareShamsiDates(String(r.date), periodStartDate) >= 0;
    });

    const dailyCumPct = new Map<string, number>();
    const dailyCumQty = new Map<string, number>();
    const dailyCumCost = new Map<string, number>();
    const dailyPerPct = new Map<string, number>();
    const dailyPerQty = new Map<string, number>();
    const dailyCountByKey = new Map<string, number>();
    const milestoneVerified = new Set<string>();

    const ingestReports = (list: DailyReport[], targetPct: Map<string, number>, targetQty: Map<string, number>, trackMeta: boolean) => {
      list.forEach((rep) => {
        const seenKeysInReport = new Set<string>();
        (Array.isArray(rep.workItems) ? rep.workItems : []).forEach((wi) => {
          if (!wi || typeof wi !== 'object') return;
          const keys = Array.from(
            new Set([normKey(wi.cbsNodeId), normKey(wi.itemCode)].filter(Boolean)),
          );
          keys.forEach((k) => {
            if (wi.nodeProgressPercent !== undefined && Number(wi.nodeProgressPercent) > 0) {
              targetPct.set(
                k,
                Math.min(100, (targetPct.get(k) || 0) + safeNum(wi.nodeProgressPercent, 0)),
              );
            }
            if (wi.quantity && Number(wi.quantity) > 0) {
              targetQty.set(k, (targetQty.get(k) || 0) + safeNum(wi.quantity, 0));
            }
            if (trackMeta) {
              if (!seenKeysInReport.has(k)) {
                seenKeysInReport.add(k);
                dailyCountByKey.set(k, (dailyCountByKey.get(k) || 0) + 1);
              }
              if (wi.actualCost && Number(wi.actualCost) > 0) {
                dailyCumCost.set(k, (dailyCumCost.get(k) || 0) + safeNum(wi.actualCost, 0));
              }
              if (wi.milestoneStatus === 'VERIFIED' || wi.milestoneStatus === 'ACHIEVED') {
                milestoneVerified.add(k);
              }
            }
          });
        });
      });
    };

    ingestReports(dailyReports, dailyCumPct, dailyCumQty, true);
    ingestReports(periodReports, dailyPerPct, dailyPerQty, false);

    const byNodeId: Record<string, NodeSourceCandidateV2> = {};
    safeNodes.forEach((node) => {
      const keys = Array.from(
        new Set(
          [
            normKey(node.id),
            normKey(node.code),
            normKey(node.cbsNodeId),
            ...(Array.isArray(node.mappedBoqCodes) ? node.mappedBoqCodes : []).map(normKey),
          ].filter(Boolean),
        ),
      );

      let stmtPct = metrePctById.get(node.id) || 0;
      let stmtQty = metreQtyById.get(node.id) || 0;
      let stmtRef = stmtPct > 0 ? 'متره دفتر فنی' : undefined;

      let dCumPct = 0;
      let dCumQty = 0;
      let dPerPct = 0;
      let dPerQty = 0;
      let dCount = 0;
      let dCost = 0;
      let mVerified = false;

      keys.forEach((k) => {
        const sp = stmtPctByKey.get(k) || 0;
        const sq = stmtQtyByKey.get(k) || 0;
        if (sp > stmtPct) {
          stmtPct = sp;
          stmtRef = stmtRefByKey.get(k) || stmtRef;
        }
        if (sq > stmtQty) stmtQty = sq;
        if (sq > 0 && node.totalQuantity && node.totalQuantity > 0) {
          const byStmtQty = Math.min(100, (sq / node.totalQuantity) * 100);
          if (byStmtQty > stmtPct) {
            stmtPct = byStmtQty;
            stmtRef = stmtRefByKey.get(k) || stmtRef;
          }
        }

        dCumPct = Math.max(dCumPct, dailyCumPct.get(k) || 0);
        dCumQty = Math.max(dCumQty, dailyCumQty.get(k) || 0);
        dPerPct = Math.max(dPerPct, dailyPerPct.get(k) || 0);
        dPerQty = Math.max(dPerQty, dailyPerQty.get(k) || 0);
        dCount = Math.max(dCount, dailyCountByKey.get(k) || 0);
        dCost = Math.max(dCost, dailyCumCost.get(k) || 0);
        if (milestoneVerified.has(k)) mVerified = true;
      });

      if (dCumQty > 0 && node.totalQuantity && node.totalQuantity > 0) {
        dCumPct = Math.max(dCumPct, Math.min(100, (dCumQty / node.totalQuantity) * 100));
      }
      if (dPerQty > 0 && node.totalQuantity && node.totalQuantity > 0) {
        dPerPct = Math.max(dPerPct, Math.min(100, (dPerQty / node.totalQuantity) * 100));
      }
      if (contractSummary.contractType === 'COST_PLUS' && node.allocatedAmount && node.allocatedAmount > 0 && dCost > 0) {
        dCumPct = Math.max(dCumPct, Math.min(100, (dCost / node.allocatedAmount) * 100));
      }

      const qcPassed =
        contractSummary.contractType === 'LUMP_SUM'
          ? PlanningContractAdapter.hasPassedQcMilestoneGate(pId, node) || mVerified
          : true;
      const maxAllowedPercent = contractSummary.contractType === 'LUMP_SUM' && !qcPassed ? 95 : 100;

      byNodeId[node.id] = {
        nodeId: node.id,
        statementPercent: Math.round(Math.min(maxAllowedPercent, stmtPct) * 100) / 100,
        statementQty: Math.round(stmtQty * 100) / 100,
        statementRefLabel: stmtRef,
        dailyPeriodDeltaPercent: Math.round(Math.min(100, dPerPct) * 100) / 100,
        dailyPeriodQty: Math.round(dPerQty * 100) / 100,
        dailyCumulativePercent: Math.round(Math.min(maxAllowedPercent, dCumPct) * 100) / 100,
        dailyCumulativeQty: Math.round(dCumQty * 100) / 100,
        dailyReportsCount: dCount,
        dailyCost: Math.round(dCost),
        milestoneVerified: mVerified,
        qcGatePassed: qcPassed,
        maxAllowedPercent,
      };
    });

    return {
      byNodeId,
      approvedStatementsCount: statements.length,
      periodDailyReportsCount: periodReports.length,
      totalDailyReportsCount: dailyReports.length,
    };
  },

  /**
   * Computes leaf-only weighted progress (physical and financial) without summary double-counting.
   */
  computeWeightedProgress(
    nodes: ScheduleNodeV2[],
    contractSummary?: ContractStrategySummary,
  ): WeightedProgressResultV2 {
    if (!Array.isArray(nodes) || nodes.length === 0) {
      return {
        plannedPercent: 0,
        actualPercent: 0,
        financialPlannedPercent: 0,
        financialActualPercent: 0,
        leafCount: 0,
        totalWeight: 0,
        isWeightNormalized: true,
      };
    }

    const cleanNodes = nodes.filter((n) => Boolean(n && typeof n === 'object'));
    if (cleanNodes.length === 0) {
      return {
        plannedPercent: 0,
        actualPercent: 0,
        financialPlannedPercent: 0,
        financialActualPercent: 0,
        leafCount: 0,
        totalWeight: 0,
        isWeightNormalized: true,
      };
    }

    const leaves = EvmEngineService.getLeafActivities(
      cleanNodes.filter((n) => !n.isSummaryTask),
    );
    const evalList = leaves.length > 0 ? leaves : EvmEngineService.getLeafActivities(cleanNodes);

    let sumPhysicalW = 0;
    let sumFinancialW = 0;
    let weightedPlan = 0;
    let weightedActual = 0;
    let weightedFinPlan = 0;
    let weightedFinActual = 0;

    evalList.forEach((n) => {
      const pw = Math.max(0, Number(n.weightPercent) || 0);
      const fw = Math.max(0, Number(n.financialWeightPercent ?? n.weightPercent) || 0);
      const p = Math.min(100, Math.max(0, Number(n.plannedProgress) || 0));
      let a = Math.min(100, Math.max(0, Number(n.actualProgress) || 0));

      if (
        contractSummary?.contractType === 'LUMP_SUM' &&
        a > 95 &&
        !n.qcGatePassed &&
        !PlanningContractAdapter.hasPassedQcMilestoneGate(contractSummary.projectId, n)
      ) {
        a = 95;
      }

      sumPhysicalW += pw;
      sumFinancialW += fw;
      weightedPlan += p * pw;
      weightedActual += a * pw;
      weightedFinPlan += p * fw;
      weightedFinActual += a * fw;
    });

    const pDiv = sumPhysicalW > 0 ? sumPhysicalW : 1;
    const fDiv = sumFinancialW > 0 ? sumFinancialW : pDiv;

    return {
      plannedPercent: Math.min(100, Math.round((weightedPlan / pDiv) * 100) / 100),
      actualPercent: Math.min(100, Math.round((weightedActual / pDiv) * 100) / 100),
      financialPlannedPercent: Math.min(100, Math.round((weightedFinPlan / fDiv) * 100) / 100),
      financialActualPercent: Math.min(100, Math.round((weightedFinActual / fDiv) * 100) / 100),
      leafCount: evalList.length,
      totalWeight: Math.round(sumPhysicalW * 100) / 100,
      isWeightNormalized: Math.abs(sumPhysicalW - 100) <= 1,
    };
  },

  /**
   * Computes complete EVM metrics + 3 EAC scenarios + Forecast Completion Date & Schedule Variance Days.
   */
  computeEvmAndForecast(
    nodes: ScheduleNodeV2[],
    contractSummary: ContractStrategySummary,
    dataDate?: string,
  ): EvmSnapshotMetricsV2 {
    const refDate = dataDate || getTodayShamsi();
    const weighted = this.computeWeightedProgress(nodes, contractSummary);
    const acData = EvmEngineService.fetchACFromApprovedStatements(contractSummary.projectId);

    const bac =
      contractSummary.contractType === 'COST_PLUS' && contractSummary.costCeiling > 0
        ? contractSummary.costCeiling
        : contractSummary.effectiveBAC;

    const pv = EvmEngineService.calculatePV(bac, weighted.financialPlannedPercent);
    const ev = EvmEngineService.calculateEV(bac, weighted.financialActualPercent);
    const ac = acData.totalAC;

    const std = EvmEngineService.calculateEvmIndices({
      bac,
      pv,
      ev,
      ac,
      forecastMethod: 'STANDARD',
    });
    const cr = EvmEngineService.calculateEvmIndices({
      bac,
      pv,
      ev,
      ac,
      forecastMethod: 'CRITICAL_RATIO',
    });
    const rev = EvmEngineService.calculateEvmIndices({
      bac,
      pv,
      ev,
      ac,
      forecastMethod: 'REVISED_BUDGET',
    });

    // Time Forecast (Earned Schedule approximation): remainingDuration / max(0.25, SPI)
    const startP = parseShamsiDate(contractSummary.initialStartDate);
    const endP = parseShamsiDate(contractSummary.effectiveEndDate);
    const nowP = parseShamsiDate(refDate);

    let forecastEndDate = contractSummary.effectiveEndDate;
    let scheduleVarianceDays = 0;

    if (startP && endP && nowP) {
      const totalContractDays = Math.max(
        1,
        jalaliToDayNumber(endP.year, endP.month, endP.day) -
          jalaliToDayNumber(startP.year, startP.month, startP.day),
      );
      const elapsedDays = Math.max(
        0,
        jalaliToDayNumber(nowP.year, nowP.month, nowP.day) -
          jalaliToDayNumber(startP.year, startP.month, startP.day),
      );
      const remainingWorkRatio = Math.max(0, 1 - weighted.actualPercent / 100);
      const spiFloor = Math.max(0.25, std.spi || 1);
      const forecastedRemainingDays = Math.round((totalContractDays * remainingWorkRatio) / spiFloor);
      const projectedTotalFromToday = elapsedDays + forecastedRemainingDays;
      const forecastDateRaw = addDaysToShamsiDate(
        contractSummary.initialStartDate,
        projectedTotalFromToday,
      );
      forecastEndDate = forecastDateRaw;
      const effEndDays = jalaliToDayNumber(endP.year, endP.month, endP.day);
      const startDays = jalaliToDayNumber(startP.year, startP.month, startP.day);
      scheduleVarianceDays = startDays + projectedTotalFromToday - effEndDays;
    }

    return {
      bac: safeNum(bac, 0),
      pv: safeNum(pv, 0),
      ev: safeNum(ev, 0),
      ac: safeNum(ac, 0),
      baseAC: safeNum(acData.baseAC, 0),
      statementsAC: safeNum(acData.statementsAC ?? acData.baseAC, 0),
      unbilledMaterialsAC: safeNum(acData.unbilledMaterialsAC, 0),
      unbilledMaterialsFeeAC: safeNum(acData.unbilledMaterialsFeeAC, 0),
      contractorInternalMaterialsAC: safeNum(acData.contractorInternalMaterialsAC, 0),
      employerSuppliedInboundValue: safeNum(acData.employerSuppliedInboundValue, 0),
      materialsInventoryValue: safeNum(acData.materialsInventoryValue, 0),
      adjustmentAmount: safeNum(contractSummary.adjustmentAmount || acData.adjustmentAmount, 0),
      sv: safeNum(std.sv, 0),
      cv: safeNum(std.cv, 0),
      spi: safeNum(std.spi, 1),
      cpi: safeNum(std.cpi, 0),
      eacStandard: safeNum(std.eac, safeNum(bac, 0)),
      eacCriticalRatio: safeNum(cr.eac, safeNum(bac, 0)),
      eacRevised: safeNum(rev.eac, safeNum(bac, 0)),
      vac: safeNum(std.vac, 0),
      tcpi: safeNum(std.tcpi, 1),
      directCostAC: safeNum(acData.directCostAC, 0),
      managementFeeAC: safeNum(acData.managementFeeAC, 0),
      gmpBurnRatePercent: safeNum(contractSummary.gmpBurnRatePercent, 0),
      forecastEndDate: forecastEndDate || '---',
      scheduleVarianceDays: safeNum(scheduleVarianceDays, 0),
      scheduleHealth: std.status.scheduleStatus,
      costHealth: std.status.costStatus,
    };
  },

  /**
   * PMBOK + Technical/Executive System Re-baseline Governance Rule:
   * Prohibits unapproved baseline changes unless backed by Contract Art. 29 Variation,
   * Art. 30 EOT, Contract Expiry, or explicit Consultant/Employer unlock.
   */
  validateBaselineChangeLegality(params: {
    trigger: BaselineLegalTrigger;
    contractSummary: ContractStrategySummary;
    legalReferenceNumber?: string;
    canSupervisorUnlock: boolean;
    isContractExpired: boolean;
    isSupervisorUnlocked: boolean;
  }): RebaselineLegalityCheckResult {
    const {
      trigger,
      contractSummary,
      legalReferenceNumber,
      canSupervisorUnlock,
      isContractExpired,
      isSupervisorUnlocked,
    } = params;

    if (trigger === 'INITIAL_CONTRACT') {
      return { allowed: true, requiresSupervisorUnlock: false };
    }

    if (trigger === 'ARTICLE_30_EOT') {
      if (contractSummary.approvedEotDays <= 0 && !legalReferenceNumber?.trim()) {
        return {
          allowed: false,
          requiresSupervisorUnlock: false,
          reason:
            'تغییر خط مبنا به استناد ماده ۳۰ مستلزم داشتن لایحه تاخیرات تاییدشده (EOT) یا شماره ابلاغیه رسمی تمدید است.',
        };
      }
      return { allowed: true, requiresSupervisorUnlock: false };
    }

    if (trigger === 'ARTICLE_29_VARIATION') {
      if (
        contractSummary.approvedVariationsAmount === 0 &&
        !legalReferenceNumber?.trim()
      ) {
        return {
          allowed: false,
          requiresSupervisorUnlock: false,
          reason:
            'تغییر خط مبنا به استناد ماده ۲۹ مستلزم ابلاغیه تغییر مقادیر / الحاقیه مصوب در دفتر فنی یا شماره دستورکار است.',
        };
      }
      return { allowed: true, requiresSupervisorUnlock: false };
    }

    // MANUAL_SUPERVISOR_UNLOCK
    if (isContractExpired || isSupervisorUnlocked || canSupervisorUnlock) {
      return { allowed: true, requiresSupervisorUnlock: false };
    }

    return {
      allowed: false,
      requiresSupervisorUnlock: true,
      reason:
        'تا پیش از اتمام مدت قرارداد، اصلاح خط مبنا (Re-baseline) برای پیمانکار قفل است؛ فقط با ابلاغیه ماده ۲۹/۳۰ یا بازگشایی قفل توسط مشاور و کارفرما مجاز است.',
    };
  },
};
