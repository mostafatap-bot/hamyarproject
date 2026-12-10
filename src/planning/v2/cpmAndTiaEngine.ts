import { CbsMappingItem } from '../../../types';
import {
  addDaysToShamsiDate,
  calculateIntervalsUnionAndOverlap,
  calculateShamsiDayDiff,
  dayNumberToJalali,
  getTodayShamsi,
  jalaliToDayNumber,
  parseShamsiDate,
} from '../../../utils/dateUtils';
import { calculateCpmNetwork } from '../../utils/cpmAndBoqWbsEngine';
import {
  AsPlannedVsAsBuiltRow,
  DelayEventLogV2,
  ScheduleNodeV2,
  TiaNetworkResult,
  TiaNodeImpactResult,
} from './types';

const toDayNum = (dateStr?: string, fallback?: number): number => {
  if (!dateStr) return fallback ?? jalaliToDayNumber(1404, 1, 1);
  const p = parseShamsiDate(dateStr);
  if (!p) return fallback ?? jalaliToDayNumber(1404, 1, 1);
  return jalaliToDayNumber(p.year, p.month, p.day);
};

const normKey = (v: any): string =>
  String(v || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim()
    .toLowerCase();

export const CpmAndTiaEngine = {
  /**
   * Executes full Forward/Backward CPM Pass on ScheduleNodeV2[],
   * computing Early/Late Start/Finish, Total Float, Free Float, Critical Path (TF <= 0),
   * and Near-Critical flags (0 < TF <= 10 days).
   */
  recalculateCpm(
    nodes: ScheduleNodeV2[],
    projectStartDate: string = '1404/01/01',
    projectEndDate: string = '1404/12/29',
    applyDatesToBaseline: boolean = false,
  ): ScheduleNodeV2[] {
    const safeNodes = (Array.isArray(nodes) ? nodes : []).filter((n) => Boolean(n && typeof n === 'object'));
    if (safeNodes.length === 0) return [];

    const cbsInput: CbsMappingItem[] = safeNodes.map((n) => ({
      cbsCode: String(n.code || ''),
      description: String(n.title || ''),
      allocatedAmount: Number(n.allocatedAmount || 0) || 0,
      weightPercent: Number(n.weightPercent || 0) || 0,
      financialWeightPercent: Number(n.financialWeightPercent ?? n.weightPercent ?? 0) || 0,
      baselineStartDate: n.baselineStartDate,
      baselineEndDate: n.baselineEndDate,
      durationDays: Number.isFinite(Number(n.durationDays)) ? Number(n.durationDays) : 1,
      predecessorCodes: n.predecessorCodes ? String(n.predecessorCodes) : '',
    }));

    const solved = calculateCpmNetwork(
      cbsInput,
      projectStartDate,
      projectEndDate,
      applyDatesToBaseline,
    );

    const solvedByCode = new Map<string, CbsMappingItem>();
    solved.forEach((it) => {
      solvedByCode.set(normKey(it.cbsCode), it);
    });

    return safeNodes.map((node, idx) => {
      const cpm = solved[idx] || solvedByCode.get(normKey(node.code));
      if (!cpm) return node;
      const tf = Number.isFinite(Number(cpm.totalFloatDays)) ? Number(cpm.totalFloatDays) : 0;
      const isCrit = Boolean(cpm.isCriticalPath);
      return {
        ...node,
        durationDays: cpm.durationDays || node.durationDays,
        earlyStartDate: cpm.earlyStartDate,
        earlyFinishDate: cpm.earlyFinishDate,
        lateStartDate: cpm.lateStartDate,
        lateFinishDate: cpm.lateFinishDate,
        totalFloatDays: tf,
        freeFloatDays: cpm.freeFloatDays,
        isCriticalPath: isCrit,
        isNearCritical: !isCrit && tf > 0 && tf <= 10,
        ...(applyDatesToBaseline
          ? {
              baselineStartDate: cpm.baselineStartDate || node.baselineStartDate,
              baselineEndDate: cpm.baselineEndDate || node.baselineEndDate,
            }
          : {}),
      };
    });
  },

  /**
   * Standard Time Impact Analysis (TIA - SCL / AACE / Art. 30):
   * Injects selected delay events onto their corresponding WBS nodes,
   * re-runs CPM network forward/backward pass, and calculates the TRUE
   * critical path project extension (Net EOT Days), separating Excusable Compensable,
   * Excusable Non-Compensable, Concurrent, and Contractor Non-Excusable days.
   */
  runTimeImpactAnalysis(params: {
    nodes: ScheduleNodeV2[];
    delayEvents: DelayEventLogV2[];
    projectStartDate: string;
    projectEndDate: string;
    dataDate?: string;
  }): {
    tiaResult: TiaNetworkResult;
    updatedDelayEvents: DelayEventLogV2[];
  } {
    const {
      nodes: rawNodes,
      delayEvents: rawDelayEvents,
      projectStartDate,
      projectEndDate,
      dataDate = getTodayShamsi(),
    } = params;

    const nodes = (Array.isArray(rawNodes) ? rawNodes : []).filter((n) => Boolean(n && typeof n === 'object'));
    const delayEvents = (Array.isArray(rawDelayEvents) ? rawDelayEvents : []).filter((e) => Boolean(e && typeof e === 'object'));

    const unionStats = calculateIntervalsUnionAndOverlap(
      delayEvents.map((e) => ({
        startDate: e.startDate,
        endDate: e.endDate,
        claimedDays: e.grossDays,
      })),
    );

    // Sum by legal responsibility category (accounting for calendar union per category)
    const compensableIntervals = delayEvents
      .filter((e) => e.responsibility === 'EXCUSABLE_COMPENSABLE')
      .map((e) => ({ startDate: e.startDate, endDate: e.endDate, claimedDays: e.grossDays }));
    const nonCompensableIntervals = delayEvents
      .filter((e) => e.responsibility === 'EXCUSABLE_NON_COMPENSABLE')
      .map((e) => ({ startDate: e.startDate, endDate: e.endDate, claimedDays: e.grossDays }));
    const concurrentIntervals = delayEvents
      .filter((e) => e.responsibility === 'CONCURRENT')
      .map((e) => ({ startDate: e.startDate, endDate: e.endDate, claimedDays: e.grossDays }));
    const contractorIntervals = delayEvents
      .filter((e) => e.responsibility === 'NON_EXCUSABLE_CONTRACTOR')
      .map((e) => ({ startDate: e.startDate, endDate: e.endDate, claimedDays: e.grossDays }));

    const compUnionDays = calculateIntervalsUnionAndOverlap(compensableIntervals).netDays;
    const nonCompUnionDays = calculateIntervalsUnionAndOverlap(nonCompensableIntervals).netDays;
    const concUnionDays = calculateIntervalsUnionAndOverlap(concurrentIntervals).netDays;
    const nonExcusableUnionDays = calculateIntervalsUnionAndOverlap(contractorIntervals).netDays;

    // If no WBS nodes exist yet, fall back to calendar union for Excusable delays
    if (!nodes || nodes.length === 0) {
      const excusableNet = calculateIntervalsUnionAndOverlap([
        ...compensableIntervals,
        ...nonCompensableIntervals,
      ]).netDays;
      const impactedEnd = addDaysToShamsiDate(projectEndDate, excusableNet);
      return {
        tiaResult: {
          dataDate,
          baselineNetworkFinishDate: projectEndDate,
          impactedNetworkFinishDate: impactedEnd,
          totalGrossDelayDays: unionStats.grossDays,
          unionCalendarDays: unionStats.netDays,
          overlapCalendarDays: unionStats.overlapDays,
          netCriticalPathEotDays: excusableNet,
          excusableCompensableDays: Math.min(compUnionDays, excusableNet),
          excusableNonCompensableDays: Math.max(0, excusableNet - compUnionDays),
          concurrentDays: concUnionDays,
          nonExcusableDays: nonExcusableUnionDays,
          nodeImpacts: [],
        },
        updatedDelayEvents: delayEvents.map((ev) => ({
          ...ev,
          baselineTotalFloatDays: 0,
          consumedFloatDays: 0,
          criticalImpactDays:
            ev.responsibility === 'EXCUSABLE_COMPENSABLE' ||
            ev.responsibility === 'EXCUSABLE_NON_COMPENSABLE'
              ? ev.grossDays
              : 0,
          isOnCriticalPath:
            ev.responsibility === 'EXCUSABLE_COMPENSABLE' ||
            ev.responsibility === 'EXCUSABLE_NON_COMPENSABLE',
        })),
      };
    }

    // 1. Baseline CPM Run
    const baselineCpm = this.recalculateCpm(nodes, projectStartDate, projectEndDate, false);
    const baselineMaxFinishDay = Math.max(
      toDayNum(projectStartDate),
      ...baselineCpm.map((n) => toDayNum(n.earlyFinishDate || n.baselineEndDate)),
    );
    const baselineNetworkFinishDate = dayNumberToJalali(baselineMaxFinishDay);

    // Group ONLY Excusable events (Compensable + Non-Compensable) onto target nodes
    const excusableDelayByNodeKey = new Map<string, number>();
    const excusableUnmappedIntervals: { startDate: string; endDate: string; claimedDays?: number }[] = [];

    delayEvents.forEach((ev) => {
      if (
        ev.responsibility !== 'EXCUSABLE_COMPENSABLE' &&
        ev.responsibility !== 'EXCUSABLE_NON_COMPENSABLE'
      ) {
        return;
      }
      const kCode = normKey(ev.activityCode);
      const kId = normKey(ev.activityId);
      const matched = baselineCpm.find(
        (n) => (kId && normKey(n.id) === kId) || (kCode && normKey(n.code) === kCode),
      );
      if (matched) {
        excusableDelayByNodeKey.set(
          matched.id,
          (excusableDelayByNodeKey.get(matched.id) || 0) + ev.grossDays,
        );
      } else {
        excusableUnmappedIntervals.push({
          startDate: ev.startDate,
          endDate: ev.endDate,
          claimedDays: ev.grossDays,
        });
      }
    });

    // 2. Injected Duration CPM Run
    const impactedInput = baselineCpm.map((n) => {
      const injected = excusableDelayByNodeKey.get(n.id) || 0;
      return {
        ...n,
        durationDays: Math.max(1, n.durationDays + injected),
      };
    });
    const impactedCpm = this.recalculateCpm(
      impactedInput,
      projectStartDate,
      projectEndDate,
      false,
    );
    const impactedMaxFinishDay = Math.max(
      baselineMaxFinishDay,
      ...impactedCpm.map((n) => toDayNum(n.earlyFinishDate || n.baselineEndDate)),
    );

    const networkPushDays = Math.max(0, impactedMaxFinishDay - baselineMaxFinishDay);
    const unmappedExcusableDays = calculateIntervalsUnionAndOverlap(
      excusableUnmappedIntervals,
    ).netDays;

    // Combine network critical path push with any unmapped project-wide delays (e.g. 5090 financial pause)
    const rawCombinedEot =
      networkPushDays > 0 && unmappedExcusableDays > 0
        ? Math.max(networkPushDays, unmappedExcusableDays)
        : networkPushDays + unmappedExcusableDays;

    const totalExcusableUnion = calculateIntervalsUnionAndOverlap([
      ...compensableIntervals,
      ...nonCompensableIntervals,
    ]).netDays;

    const netCriticalPathEotDays =
      excusableDelayByNodeKey.size > 0
        ? Math.min(totalExcusableUnion, rawCombinedEot)
        : unmappedExcusableDays;

    const impactedNetworkFinishDate = dayNumberToJalali(
      baselineMaxFinishDay + netCriticalPathEotDays,
    );

    const nodeImpacts: TiaNodeImpactResult[] = baselineCpm
      .filter((n) => (excusableDelayByNodeKey.get(n.id) || 0) > 0)
      .map((baseNode) => {
        const impNode = impactedCpm.find((x) => x.id === baseNode.id) || baseNode;
        const injected = excusableDelayByNodeKey.get(baseNode.id) || 0;
        const tf = Number(baseNode.totalFloatDays || 0);
        const push = Math.max(0, injected - tf);
        return {
          nodeId: baseNode.id,
          code: baseNode.code,
          title: baseNode.title,
          baselineEarlyFinish: baseNode.earlyFinishDate || baseNode.baselineEndDate,
          impactedEarlyFinish: impNode.earlyFinishDate || impNode.baselineEndDate,
          baselineTotalFloatDays: tf,
          injectedDelayDays: injected,
          criticalPushDays: push,
          becameCritical: Boolean(impNode.isCriticalPath || push > 0),
        };
      });

    // Allocate Net EOT cleanly between Compensable & Non-Compensable
    const excusableCompensableDays = Math.min(netCriticalPathEotDays, compUnionDays);
    const excusableNonCompensableDays = Math.max(
      0,
      Math.min(netCriticalPathEotDays - excusableCompensableDays, nonCompUnionDays),
    );

    const updatedDelayEvents = delayEvents.map((ev) => {
      const kCode = normKey(ev.activityCode);
      const kId = normKey(ev.activityId);
      const matched = baselineCpm.find(
        (n) => (kId && normKey(n.id) === kId) || (kCode && normKey(n.code) === kCode),
      );
      const tf = matched ? Number(matched.totalFloatDays || 0) : 0;
      const isExcusable =
        ev.responsibility === 'EXCUSABLE_COMPENSABLE' ||
        ev.responsibility === 'EXCUSABLE_NON_COMPENSABLE';
      const critImpact = isExcusable
        ? matched
          ? Math.max(0, ev.grossDays - tf)
          : ev.grossDays
        : 0;
      const consumedFloat = isExcusable && matched ? Math.min(tf, ev.grossDays) : 0;

      return {
        ...ev,
        baselineTotalFloatDays: tf,
        consumedFloatDays: consumedFloat,
        criticalImpactDays: critImpact,
        isOnCriticalPath: matched ? Boolean(matched.isCriticalPath || critImpact > 0) : isExcusable,
      };
    });

    return {
      tiaResult: {
        dataDate,
        baselineNetworkFinishDate,
        impactedNetworkFinishDate,
        totalGrossDelayDays: unionStats.grossDays,
        unionCalendarDays: unionStats.netDays,
        overlapCalendarDays: unionStats.overlapDays,
        netCriticalPathEotDays,
        excusableCompensableDays,
        excusableNonCompensableDays,
        concurrentDays: concUnionDays,
        nonExcusableDays: nonExcusableUnionDays,
        nodeImpacts,
      },
      updatedDelayEvents,
    };
  },

  /**
   * Produces standard As-Planned vs As-Built variance table across leaf activities.
   */
  computeAsPlannedVsAsBuilt(
    nodes: ScheduleNodeV2[],
    dataDate?: string,
  ): AsPlannedVsAsBuiltRow[] {
    const today = dataDate || getTodayShamsi();
    return (Array.isArray(nodes) ? nodes : [])
      .filter((n) => n && !n.isSummaryTask)
      .map((n) => {
        const bStart = n.originalBaselineStartDate || n.baselineStartDate || today;
        const bEnd = n.originalBaselineEndDate || n.baselineEndDate || bStart;
        const baseDur = n.originalDurationDays || Math.max(1, calculateShamsiDayDiff(bStart, bEnd));

        const aStart = n.actualStartDate || n.baselineStartDate || bStart;
        const aEnd =
          n.actualEndDate ||
          (Number(n.actualProgress || 0) >= 100
            ? bEnd
            : Number(n.actualProgress || 0) > 0 && compareShamsiDates(today, bEnd) > 0
            ? today
            : bEnd);
        const actualDur = Math.max(1, calculateShamsiDayDiff(aStart, aEnd));
        const endDiff = toDayNum(aEnd) - toDayNum(bEnd);

        return {
          nodeId: n.id,
          code: n.code || '',
          title: n.title || '',
          baselineStart: bStart,
          baselineEnd: bEnd,
          actualOrForecastStart: aStart,
          actualOrForecastEnd: aEnd,
          baselineDurationDays: baseDur,
          actualDurationDays: actualDur,
          varianceDays: Number.isFinite(endDiff) ? endDiff : 0,
          totalFloatDays: Number(n.totalFloatDays || 0),
          isCriticalPath: Boolean(n.isCriticalPath),
          actualProgress: Number(n.actualProgress || 0),
        };
      });
  },

  /**
   * Estimates standard Site Overhead Prolongation daily rate based on contract budget,
   * initial duration, and standard overhead factor (default 15% of contract value over duration).
   */
  calculateProlongationDailyOverheadRate(
    contractAmount: number,
    initialDurationDays: number,
    siteOverheadSharePercent: number = 15,
  ): number {
    if (!contractAmount || contractAmount <= 0 || !initialDurationDays || initialDurationDays <= 0) {
      return 0;
    }
    const ratio = Math.max(1, Math.min(35, siteOverheadSharePercent)) / 100;
    return Math.round((contractAmount * ratio) / initialDurationDays);
  },
};

function compareShamsiDates(a: string, b: string): number {
  const da = toDayNum(a, 0);
  const db = toDayNum(b, 0);
  return da < db ? -1 : da > db ? 1 : 0;
}
