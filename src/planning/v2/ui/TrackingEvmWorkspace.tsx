import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FileCheck2,
  HardHat,
  Layers,
  Plus,
  Printer,
  RefreshCw,
  ScrollText,
  Search,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Project,
  SCurveDataPoint,
  WorkflowAction,
  WorkflowStatus,
} from '../../../../types';
import { OrganizationType, SystemUser } from '../../../../systemAdminTypes';
import SCurveChart from '../../../../components/evm/SCurveChart';
import { ShamsiDatePicker } from '../../../../components/ShamsiDatePicker';
import { WorkflowService } from '../../../../services/workflowService';
import { SystemAdminService } from '../../../../services/systemAdminService';
import { DatabaseBackupService } from '../../../../services/databaseBackupService';
import { DocumentCascadeService } from '../../../../services/documentCascadeService';
import {
  addDaysToShamsiDate,
  compareShamsiDates,
  getTodayShamsi,
} from '../../../../utils/dateUtils';
import {
  ContractRuleEngine,
  ContractStrategySummary,
  EvmSnapshotMetricsV2,
  NodeSourceCandidateV2,
  PeriodSnapshotV2,
  PlanningV2Store,
  ProgressCollectionMethod,
  ProgressInputMode,
  ProjectControlWorkspaceV2,
  SnapshotNodeEntryV2,
} from '../index';
import {
  PlanningWorkflowConfirmPayload,
  WorkflowActionModal,
} from './WorkflowActionModal';
import {
  WorkflowCustodyBadge,
  WorkflowActionToolbar,
  WorkflowPipelineStepper,
} from '../../../components/workflow/WorkflowCustodyBadge';

interface TrackingEvmWorkspaceProps {
  projectId: string;
  project?: Project;
  workspace: ProjectControlWorkspaceV2;
  contractSummary: ContractStrategySummary;
  evm: EvmSnapshotMetricsV2;
  currentUser: SystemUser | null;
  userOrgType?: OrganizationType;
  canCreatePlanning: boolean;
  unreadRecordIds?: Set<string>;
  highlightedRecordId?: string | null;
  requestedSubView?: 'OVERVIEW_SCURVE' | 'SNAPSHOTS';
  focusSubViewNonce?: number;
  onRecordOpened?: (recordId: string) => void;
  onWorkspaceChange: (ws: ProjectControlWorkspaceV2) => void;
  onSyncAll: () => void;
  onShowToast: (msg: string) => void;
  onOpenPrintModal: (
    kind: 'OVERALL_STATUS' | 'PROGRESS_REPORT' | 'PERIODIC_COMPARISON' | 'FORECASTING_TREND',
    targetId?: string,
  ) => void;
}

interface DraftRowState {
  cumulativePercent: number;
  deltaPercent: number;
  periodQuantity: number;
  cumulativeQuantity: number;
  sourceTag: SnapshotNodeEntryV2['sourceTag'];
  sourceRefLabel?: string;
  notes: string;
}

const PERIOD_TYPE_LABELS: Record<PeriodSnapshotV2['periodType'], string> = {
  DAILY: 'روزانه',
  WEEKLY: 'هفتگی',
  BIWEEKLY: 'دو هفته‌ای',
  MONTHLY: 'ماهانه',
};

const METHOD_META: Array<{
  id: ProgressCollectionMethod;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'STATEMENT_METRE',
    title: 'صورت‌وضعیت و متره دفتر فنی',
    subtitle: 'استخراج خودکار تجمعی از صورت‌وضعیت‌ها و متره‌های تاییدشده',
  },
  {
    id: 'DAILY_REPORTS',
    title: 'گزارش‌های روزانه کارگاه',
    subtitle: 'تجمیع خودکار عملکرد کارگاه در بازه تاریخ دوره',
  },
  {
    id: 'MANUAL_PERIODIC',
    title: 'ثبت دستی کنترل پروژه',
    subtitle: 'ورود دستی درصدی یا مقداری و اصلاح مقادیر دوره',
  },
  {
    id: 'HYBRID_RECONCILED',
    title: 'تلفیقی و تعدیل کارشناسی',
    subtitle: 'دریافت از منابع دفتر فنی/کارگاه همراه با امکان تعدیل کنترلی',
  },
];

const INPUT_MODE_LABELS: Record<ProgressInputMode, string> = {
  DELTA_PERCENT: 'درصد همین دوره (+٪)',
  CUMULATIVE_PERCENT: 'درصد تجمعی کل (٪)',
  EXECUTED_QUANTITY: 'حجم کارکرد همین دوره',
};

const METHOD_SHORT_LABELS: Record<ProgressCollectionMethod, string> = {
  STATEMENT_METRE: 'صورت‌وضعیت / متره',
  DAILY_REPORTS: 'گزارش روزانه',
  MANUAL_PERIODIC: 'ثبت دستی',
  HYBRID_RECONCILED: 'تلفیقی کارشناسی',
};

const formatBillionsOrRial = (amount: number): string => {
  const abs = Math.abs(amount);
  if (abs >= 1_000_000_000) {
    return `${(amount / 1_000_000_000).toFixed(2)} میلیارد ریال`;
  }
  if (abs >= 1_000_000) {
    return `${(amount / 1_000_000).toFixed(1)} میلیون ریال`;
  }
  return `${Math.round(amount).toLocaleString('fa-IR')} ریال`;
};

const round2 = (v: number): number => Math.round(v * 100) / 100;

const getPeriodDurationOffset = (periodType: PeriodSnapshotV2['periodType']): number => {
  switch (periodType) {
    case 'DAILY':
      return 0;
    case 'WEEKLY':
      return 6;
    case 'BIWEEKLY':
      return 13;
    case 'MONTHLY':
    default:
      return 29;
  }
};

const isSnapshotApproved = (s: PeriodSnapshotV2): boolean =>
  Boolean(
    s.isFinalFrozen ||
      s.status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
      s.status === WorkflowStatus.APPROVED_FINAL,
  );

export const TrackingEvmWorkspace: React.FC<TrackingEvmWorkspaceProps> = ({
  projectId,
  project,
  workspace,
  contractSummary,
  evm,
  currentUser,
  userOrgType,
  canCreatePlanning,
  unreadRecordIds,
  highlightedRecordId,
  requestedSubView,
  focusSubViewNonce,
  onRecordOpened,
  onWorkspaceChange,
  onSyncAll,
  onShowToast,
  onOpenPrintModal,
}) => {
  const [subView, setSubView] = useState<'OVERVIEW_SCURVE' | 'SNAPSHOTS'>('OVERVIEW_SCURVE');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DRAFT' | 'IN_REVIEW' | 'APPROVED'>('ALL');
  const [includeDraftsInCurve, setIncludeDraftsInCurve] = useState(false);
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);

  const safeNum = (v: any, fb = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fb;
  };

  const safeSnapshots = useMemo(
    () => (Array.isArray(workspace?.snapshots) ? workspace.snapshots.filter(Boolean) : []),
    [workspace?.snapshots],
  );
  const safeNodes = useMemo(
    () => (Array.isArray(workspace?.activeNodes) ? workspace.activeNodes.filter(Boolean) : []),
    [workspace?.activeNodes],
  );

  useEffect(() => {
    if (requestedSubView) {
      setSubView(requestedSubView);
    }
  }, [requestedSubView, focusSubViewNonce]);

  useEffect(() => {
    if (
      highlightedRecordId &&
      safeSnapshots.some((s) => String(s.id) === String(highlightedRecordId))
    ) {
      setSubView('SNAPSHOTS');
    }
  }, [highlightedRecordId, safeSnapshots]);

  // Multi-Method Snapshot recording & editing state
  const [editingSnapshotId, setEditingSnapshotId] = useState<string | null>(null);
  const [snapTitle, setSnapTitle] = useState('');
  const [snapKind, setSnapKind] = useState<PeriodSnapshotV2['snapshotKind']>('PERIODIC_CONTROL');
  const [snapPeriodType, setSnapPeriodType] = useState<PeriodSnapshotV2['periodType']>('MONTHLY');
  const [progressMethod, setProgressMethod] = useState<ProgressCollectionMethod>('MANUAL_PERIODIC');
  const [inputMode, setInputMode] = useState<ProgressInputMode>('DELTA_PERCENT');
  const [snapPeriodStart, setSnapPeriodStart] = useState(() => contractSummary.initialStartDate);
  const [snapDataDate, setSnapDataDate] = useState(() => getTodayShamsi());
  const [snapDesc, setSnapDesc] = useState('');
  const [snapDelays, setSnapDelays] = useState('');
  const [snapActions, setSnapActions] = useState('');
  const [wbsSearchQuery, setWbsSearchQuery] = useState('');
  const [showOnlyActiveInPeriod, setShowOnlyActiveInPeriod] = useState(false);
  const [draftRows, setDraftRows] = useState<Record<string, DraftRowState>>({});
  const [sourceCandidates, setSourceCandidates] = useState<Record<string, NodeSourceCandidateV2>>({});
  const [sourceMeta, setSourceMeta] = useState({
    approvedStatementsCount: 0,
    periodDailyReportsCount: 0,
    totalDailyReportsCount: 0,
  });

  // Workflow & delete modal state
  const [workflowTarget, setWorkflowTarget] = useState<PeriodSnapshotV2 | null>(null);
  const [workflowAction, setWorkflowAction] = useState<WorkflowAction | null>(null);
  const [deleteTargetSnapId, setDeleteTargetSnapId] = useState<string | null>(null);

  useEffect(() => {
    setIsRecordModalOpen(false);
    setEditingSnapshotId(null);
    setWorkflowTarget(null);
    setWorkflowAction(null);
    setDeleteTargetSnapId(null);
    setDraftRows({});
    setSourceCandidates({});
    setSnapPeriodStart(contractSummary.initialStartDate);
    setSnapDataDate(getTodayShamsi());
  }, [projectId]);

  const leafNodes = useMemo(
    () => safeNodes.filter((n) => !n.isSummaryTask),
    [safeNodes],
  );

  const weighted = useMemo(
    () => ContractRuleEngine.computeWeightedProgress(safeNodes, contractSummary),
    [safeNodes, contractSummary],
  );

  // Determine official prior baseline snapshot relative to snapDataDate
  const priorBaselineSnapshot = useMemo(() => {
    const validPrior = safeSnapshots
      .filter(
        (s) =>
          s.id !== editingSnapshotId &&
          s.status !== WorkflowStatus.REJECTED &&
          compareShamsiDates(s.dataDate, snapDataDate) < 0,
      )
      .sort((a, b) => compareShamsiDates(b.dataDate, a.dataDate));
    return validPrior.find(isSnapshotApproved) || validPrior[0] || null;
  }, [safeSnapshots, editingSnapshotId, snapDataDate]);

  const priorEntryByNodeId = useMemo(() => {
    const map = new Map<string, SnapshotNodeEntryV2>();
    if (Array.isArray(priorBaselineSnapshot?.nodeEntries)) {
      priorBaselineSnapshot.nodeEntries.forEach((e) => {
        if (e?.nodeId) map.set(e.nodeId, e);
      });
    }
    return map;
  }, [priorBaselineSnapshot]);

  // Helper to get prior cumulative percent & qty for a node
  const getPriorForNode = (nodeId: string, fallbackActual: number, fallbackQty?: number) => {
    const entry = priorEntryByNodeId.get(nodeId);
    if (entry) {
      return {
        prevPercent: Number(entry.actualPercent || 0),
        prevQty: Number(entry.executedQuantity || 0),
      };
    }
    // If no prior snapshots exist at all, start from 0 for period delta OR live actual only if no snapshots exist
    const hasAnyApproved = safeSnapshots.some(
      (s) => s.id !== editingSnapshotId && isSnapshotApproved(s),
    );
    return {
      prevPercent: hasAnyApproved ? 0 : Number(fallbackActual || 0),
      prevQty: hasAnyApproved ? 0 : Number(fallbackQty || 0),
    };
  };

  // Compute source candidates dynamically whenever modal open, period dates or activeNodes change
  const refreshCandidatesForPeriod = (
    pStart: string,
    pEnd: string,
    methodToApply?: ProgressCollectionMethod,
  ) => {
    const res = ContractRuleEngine.collectSourceCandidatesForPeriod(
      safeNodes,
      projectId,
      contractSummary,
      pStart,
      pEnd,
    );
    setSourceCandidates(res.byNodeId);
    setSourceMeta({
      approvedStatementsCount: res.approvedStatementsCount,
      periodDailyReportsCount: res.periodDailyReportsCount,
      totalDailyReportsCount: res.totalDailyReportsCount,
    });

    if (methodToApply) {
      applyMethodDefaultsToRows(methodToApply, res.byNodeId);
    }
  };

  const applyMethodDefaultsToRows = (
    method: ProgressCollectionMethod,
    candidatesMap: Record<string, NodeSourceCandidateV2>,
  ) => {
    const next: Record<string, DraftRowState> = {};
    leafNodes.forEach((node) => {
      const cand = candidatesMap[node.id];
      const maxCap = cand?.maxAllowedPercent ?? 100;
      const { prevPercent, prevQty } = getPriorForNode(
        node.id,
        node.actualProgress,
        node.executedQuantity,
      );
      const prevRow = draftRows[node.id];

      if (method === 'STATEMENT_METRE') {
        const stmtPct = Math.min(maxCap, cand?.statementPercent ?? prevPercent);
        const stmtQty = cand?.statementQty || prevQty;
        const deltaPct = round2(stmtPct - prevPercent);
        next[node.id] = {
          cumulativePercent: round2(stmtPct),
          deltaPercent: deltaPct,
          periodQuantity: round2(Math.max(0, stmtQty - prevQty)),
          cumulativeQuantity: round2(stmtQty),
          sourceTag: 'STATEMENT',
          sourceRefLabel: cand?.statementRefLabel || 'صورت‌وضعیت / متره دفتر فنی',
          notes: prevRow?.notes || '',
        };
      } else if (method === 'DAILY_REPORTS') {
        const dailyCum = cand?.dailyCumulativePercent || 0;
        const dailyPerDelta = cand?.dailyPeriodDeltaPercent || 0;
        // Prefer cumulative daily reports if larger, otherwise prev + period delta
        const targetCum = Math.min(
          maxCap,
          dailyCum > prevPercent ? dailyCum : Math.min(maxCap, prevPercent + dailyPerDelta),
        );
        const targetQty =
          cand?.dailyCumulativeQty && cand.dailyCumulativeQty > prevQty
            ? cand.dailyCumulativeQty
            : prevQty + (cand?.dailyPeriodQty || 0);
        next[node.id] = {
          cumulativePercent: round2(targetCum),
          deltaPercent: round2(targetCum - prevPercent),
          periodQuantity: round2(cand?.dailyPeriodQty || Math.max(0, targetQty - prevQty)),
          cumulativeQuantity: round2(targetQty),
          sourceTag: 'DAILY_REPORT',
          sourceRefLabel:
            cand?.dailyReportsCount > 0
              ? `${cand.dailyReportsCount} گزارش روزانه کارگاه`
              : 'بدون گزارش روزانه در بازه',
          notes: prevRow?.notes || '',
        };
      } else if (method === 'HYBRID_RECONCILED') {
        const stmtPct = cand?.statementPercent || 0;
        const dailyPct = cand?.dailyCumulativePercent || 0;
        const bestAuto = Math.min(maxCap, Math.max(prevPercent, stmtPct, dailyPct));
        const bestSourceLabel =
          stmtPct >= dailyPct && stmtPct > 0
            ? cand?.statementRefLabel || 'صورت‌وضعیت / متره'
            : dailyPct > 0
            ? `${cand?.dailyReportsCount || 0} گزارش روزانه`
            : 'پایه قبلی (تعدیل کارشناسی)';
        const bestQty = Math.max(
          prevQty,
          cand?.statementQty || 0,
          cand?.dailyCumulativeQty || 0,
        );
        next[node.id] = {
          cumulativePercent: round2(bestAuto),
          deltaPercent: round2(bestAuto - prevPercent),
          periodQuantity: round2(Math.max(0, bestQty - prevQty)),
          cumulativeQuantity: round2(bestQty),
          sourceTag: 'RECONCILED',
          sourceRefLabel: bestSourceLabel,
          notes: prevRow?.notes || '',
        };
      } else {
        // MANUAL_PERIODIC: default starts cleanly at prior cumulative with 0 period delta
        next[node.id] = {
          cumulativePercent: round2(Math.min(maxCap, prevPercent)),
          deltaPercent: 0,
          periodQuantity: 0,
          cumulativeQuantity: round2(prevQty),
          sourceTag: 'MANUAL',
          sourceRefLabel: 'ورود دستی کنترل پروژه',
          notes: prevRow?.notes || '',
        };
      }
    });
    setDraftRows(next);
  };

  // Update S-Curve strictly with approved snapshots by default (or all non-rejected when toggled)
  const draftSnapshotsCount = useMemo(
    () =>
      safeSnapshots.filter(
        (s) => !isSnapshotApproved(s) && s.status !== WorkflowStatus.REJECTED,
      ).length,
    [safeSnapshots],
  );

  const scurveData: SCurveDataPoint[] = useMemo(() => {
    const pts: SCurveDataPoint[] = [
      {
        date: contractSummary.initialStartDate,
        periodLabel: 'شروع پیمان',
        plannedPercent: 0,
        actualPercent: 0,
        actualCostPercent: 0,
        pvAmount: 0,
        evAmount: 0,
        acAmount: 0,
        spi: 1,
        cpi: 1,
      },
    ];

    const snapsForCurve = safeSnapshots.filter((snap) => {
      if (snap.status === WorkflowStatus.REJECTED) return false;
      if (includeDraftsInCurve) return true;
      return isSnapshotApproved(snap);
    });

    snapsForCurve.forEach((snap) => {
      const snapEvm = snap.evm || ({} as any);
      const bac = safeNum(snapEvm.bac, safeNum(evm.bac, 1)) || 1;
      const acVal = safeNum(snapEvm.ac, 0);
      pts.push({
        date: snap.dataDate,
        periodLabel: `${snap.snapshotNumber || '---'}${!isSnapshotApproved(snap) ? ' (پیش‌نویس)' : ''}`,
        plannedPercent: safeNum(snap.plannedPhysicalPercent, 0),
        actualPercent: safeNum(snap.actualPhysicalPercent, 0),
        actualCostPercent: bac > 0 ? Math.round((acVal / bac) * 1000) / 10 : 0,
        pvAmount: safeNum(snapEvm.pv, 0),
        evAmount: safeNum(snapEvm.ev, 0),
        acAmount: acVal,
        spi: safeNum(snapEvm.spi, 1),
        cpi: safeNum(snapEvm.cpi, 1),
        sv: safeNum(snapEvm.sv, 0),
        cv: safeNum(snapEvm.cv, 0),
      });
    });

    const today = getTodayShamsi();
    if (!pts.some((p) => p.date === today)) {
      const bac = safeNum(evm.bac, 1) || 1;
      const acVal = safeNum(evm.ac, 0);
      pts.push({
        date: today,
        periodLabel: 'وضعیت روز (تاییدشده)',
        plannedPercent: safeNum(weighted.plannedPercent, 0),
        actualPercent: safeNum(weighted.actualPercent, 0),
        actualCostPercent: bac > 0 ? Math.round((acVal / bac) * 1000) / 10 : 0,
        pvAmount: safeNum(evm.pv, 0),
        evAmount: safeNum(evm.ev, 0),
        acAmount: acVal,
        spi: safeNum(evm.spi, 1),
        cpi: safeNum(evm.cpi, 1),
        sv: safeNum(evm.sv, 0),
        cv: safeNum(evm.cv, 0),
      });
    }

    return pts;
  }, [safeSnapshots, includeDraftsInCurve, contractSummary.initialStartDate, evm, weighted]);

  const filteredSnapshots = useMemo(() => {
    return safeSnapshots.filter((s) => {
      if (statusFilter === 'DRAFT') {
        return s.status === WorkflowStatus.DRAFT || s.status === WorkflowStatus.REJECTED;
      }
      if (statusFilter === 'APPROVED') {
        return isSnapshotApproved(s);
      }
      if (statusFilter === 'IN_REVIEW') {
        return (
          s.status !== WorkflowStatus.DRAFT &&
          s.status !== WorkflowStatus.REJECTED &&
          !isSnapshotApproved(s)
        );
      }
      return true;
    });
  }, [safeSnapshots, statusFilter]);

  const suggestPeriodDates = (
    pType: PeriodSnapshotV2['periodType'],
    excludeSnapId: string | null = null,
  ) => {
    const validSnaps = safeSnapshots
      .filter((s) => s.id !== excludeSnapId && s.status !== WorkflowStatus.REJECTED)
      .sort((a, b) => compareShamsiDates(b.dataDate, a.dataDate));
    const lastSnap = validSnaps[0];
    const start = lastSnap
      ? addDaysToShamsiDate(lastSnap.dataDate, 1)
      : contractSummary.initialStartDate;
    const offset = getPeriodDurationOffset(pType);
    const end = addDaysToShamsiDate(start, offset);
    return { start, end };
  };

  const openRecordModal = (initialMethod: ProgressCollectionMethod = 'MANUAL_PERIODIC') => {
    const defaultType: PeriodSnapshotV2['periodType'] = 'MONTHLY';
    const { start, end } = suggestPeriodDates(defaultType, null);

    setEditingSnapshotId(null);
    setSnapKind('PERIODIC_CONTROL');
    setSnapPeriodType(defaultType);
    setProgressMethod(initialMethod);
    setInputMode(initialMethod === 'MANUAL_PERIODIC' ? 'DELTA_PERCENT' : 'CUMULATIVE_PERCENT');
    setSnapPeriodStart(start);
    setSnapDataDate(end);
    setSnapTitle(`گزارش پیشرفت ${PERIOD_TYPE_LABELS[defaultType]} - ${end}`);
    setSnapDesc('');
    setSnapDelays('');
    setSnapActions('');
    setWbsSearchQuery('');
    setShowOnlyActiveInPeriod(false);

    const candRes = ContractRuleEngine.collectSourceCandidatesForPeriod(
      safeNodes,
      projectId,
      contractSummary,
      start,
      end,
    );
    setSourceCandidates(candRes.byNodeId);
    setSourceMeta({
      approvedStatementsCount: candRes.approvedStatementsCount,
      periodDailyReportsCount: candRes.periodDailyReportsCount,
      totalDailyReportsCount: candRes.totalDailyReportsCount,
    });

    // Apply defaults right away based on freshly gathered candidates
    const initRows: Record<string, DraftRowState> = {};
    const validPrior = safeSnapshots
      .filter(
        (s) =>
          s.status !== WorkflowStatus.REJECTED &&
          compareShamsiDates(s.dataDate, end) < 0,
      )
      .sort((a, b) => compareShamsiDates(b.dataDate, a.dataDate));
    const prevSnap = validPrior.find(isSnapshotApproved) || validPrior[0];
    const prevMap = new Map<string, SnapshotNodeEntryV2>();
    (Array.isArray(prevSnap?.nodeEntries) ? prevSnap.nodeEntries : []).filter(Boolean).forEach((e) => prevMap.set(e.nodeId, e));
    const hasAnyApproved = safeSnapshots.some(isSnapshotApproved);

    leafNodes.forEach((node) => {
      const cand = candRes.byNodeId[node.id];
      const maxCap = cand?.maxAllowedPercent ?? 100;
      const pEntry = prevMap.get(node.id);
      const prevPercent = pEntry
        ? Number(pEntry.actualPercent || 0)
        : hasAnyApproved
        ? 0
        : Number(node.actualProgress || 0);
      const prevQty = pEntry
        ? Number(pEntry.executedQuantity || 0)
        : hasAnyApproved
        ? 0
        : Number(node.executedQuantity || 0);

      if (initialMethod === 'STATEMENT_METRE') {
        const stmtPct = Math.min(maxCap, cand?.statementPercent ?? prevPercent);
        const stmtQty = cand?.statementQty || prevQty;
        initRows[node.id] = {
          cumulativePercent: round2(stmtPct),
          deltaPercent: round2(stmtPct - prevPercent),
          periodQuantity: round2(Math.max(0, stmtQty - prevQty)),
          cumulativeQuantity: round2(stmtQty),
          sourceTag: 'STATEMENT',
          sourceRefLabel: cand?.statementRefLabel || 'صورت‌وضعیت / متره دفتر فنی',
          notes: '',
        };
      } else if (initialMethod === 'DAILY_REPORTS') {
        const dCum = cand?.dailyCumulativePercent || 0;
        const dPer = cand?.dailyPeriodDeltaPercent || 0;
        const targetCum = Math.min(
          maxCap,
          dCum > prevPercent ? dCum : Math.min(maxCap, prevPercent + dPer),
        );
        const targetQty =
          cand?.dailyCumulativeQty && cand.dailyCumulativeQty > prevQty
            ? cand.dailyCumulativeQty
            : prevQty + (cand?.dailyPeriodQty || 0);
        initRows[node.id] = {
          cumulativePercent: round2(targetCum),
          deltaPercent: round2(targetCum - prevPercent),
          periodQuantity: round2(cand?.dailyPeriodQty || Math.max(0, targetQty - prevQty)),
          cumulativeQuantity: round2(targetQty),
          sourceTag: 'DAILY_REPORT',
          sourceRefLabel:
            cand?.dailyReportsCount > 0
              ? `${cand.dailyReportsCount} گزارش روزانه کارگاه`
              : 'بدون گزارش روزانه در بازه',
          notes: '',
        };
      } else if (initialMethod === 'HYBRID_RECONCILED') {
        const stmtPct = cand?.statementPercent || 0;
        const dailyPct = cand?.dailyCumulativePercent || 0;
        const bestAuto = Math.min(maxCap, Math.max(prevPercent, stmtPct, dailyPct));
        const bestQty = Math.max(
          prevQty,
          cand?.statementQty || 0,
          cand?.dailyCumulativeQty || 0,
        );
        initRows[node.id] = {
          cumulativePercent: round2(bestAuto),
          deltaPercent: round2(bestAuto - prevPercent),
          periodQuantity: round2(Math.max(0, bestQty - prevQty)),
          cumulativeQuantity: round2(bestQty),
          sourceTag: 'RECONCILED',
          sourceRefLabel:
            stmtPct >= dailyPct && stmtPct > 0
              ? cand?.statementRefLabel || 'صورت‌وضعیت / متره'
              : dailyPct > 0
              ? `${cand?.dailyReportsCount || 0} گزارش روزانه`
              : 'پایه قبلی (تعدیل کارشناسی)',
          notes: '',
        };
      } else {
        initRows[node.id] = {
          cumulativePercent: round2(Math.min(maxCap, prevPercent)),
          deltaPercent: 0,
          periodQuantity: 0,
          cumulativeQuantity: round2(prevQty),
          sourceTag: 'MANUAL',
          sourceRefLabel: 'ورود دستی کنترل پروژه',
          notes: '',
        };
      }
    });
    setDraftRows(initRows);
    setIsRecordModalOpen(true);
  };

  const openEditSnapshotModal = (snap: PeriodSnapshotV2) => {
    setEditingSnapshotId(snap.id);
    setSnapTitle(snap.title);
    setSnapKind(snap.snapshotKind || 'PERIODIC_CONTROL');
    setSnapPeriodType(snap.periodType || 'MONTHLY');
    setProgressMethod(snap.progressMethod || 'MANUAL_PERIODIC');
    setInputMode(snap.inputMode || 'DELTA_PERCENT');
    setSnapPeriodStart(snap.periodStartDate || contractSummary.initialStartDate);
    setSnapDataDate(snap.dataDate);
    setSnapDesc(snap.description || '');
    setSnapDelays(snap.delaysSummary || '');
    setSnapActions(snap.correctiveActions || '');
    setWbsSearchQuery('');
    setShowOnlyActiveInPeriod(false);

    const candRes = ContractRuleEngine.collectSourceCandidatesForPeriod(
      safeNodes,
      projectId,
      contractSummary,
      snap.periodStartDate || contractSummary.initialStartDate,
      snap.dataDate,
    );
    setSourceCandidates(candRes.byNodeId);
    setSourceMeta({
      approvedStatementsCount: candRes.approvedStatementsCount,
      periodDailyReportsCount: candRes.periodDailyReportsCount,
      totalDailyReportsCount: candRes.totalDailyReportsCount,
    });

    const entryMap = new Map<string, SnapshotNodeEntryV2>();
    (Array.isArray(snap.nodeEntries) ? snap.nodeEntries : []).filter(Boolean).forEach((e) => entryMap.set(e.nodeId, e));

    const editRows: Record<string, DraftRowState> = {};
    leafNodes.forEach((node) => {
      const existing = entryMap.get(node.id);
      if (existing) {
        editRows[node.id] = {
          cumulativePercent: round2(existing.actualPercent),
          deltaPercent: round2(existing.deltaActualPercent),
          periodQuantity: round2(existing.periodQuantity || 0),
          cumulativeQuantity: round2(existing.executedQuantity || 0),
          sourceTag: existing.sourceTag,
          sourceRefLabel: existing.sourceRefLabel,
          notes: existing.notes || '',
        };
      } else {
        editRows[node.id] = {
          cumulativePercent: round2(node.actualProgress),
          deltaPercent: 0,
          periodQuantity: 0,
          cumulativeQuantity: round2(node.executedQuantity || 0),
          sourceTag: 'MANUAL',
          sourceRefLabel: 'ورود دستی کنترل پروژه',
          notes: '',
        };
      }
    });
    setDraftRows(editRows);
    setIsRecordModalOpen(true);
  };

  // Row input update handlers for MANUAL_PERIODIC & HYBRID_RECONCILED
  const updateNodeRowInput = (
    nodeId: string,
    totalQuantity: number | undefined,
    value: number,
  ) => {
    const node = leafNodes.find((n) => n.id === nodeId);
    if (!node) return;
    const cand = sourceCandidates[nodeId];
    const maxCap = cand?.maxAllowedPercent ?? 100;
    const { prevPercent, prevQty } = getPriorForNode(
      nodeId,
      node.actualProgress,
      node.executedQuantity,
    );
    const currentRow = draftRows[nodeId] || {
      cumulativePercent: prevPercent,
      deltaPercent: 0,
      periodQuantity: 0,
      cumulativeQuantity: prevQty,
      sourceTag: progressMethod === 'HYBRID_RECONCILED' ? 'RECONCILED' : 'MANUAL',
      notes: '',
    };

    const safeVal = Number.isFinite(value) ? value : 0;
    let nextCum = currentRow.cumulativePercent;
    let nextDelta = currentRow.deltaPercent;
    let nextPerQty = currentRow.periodQuantity;
    let nextCumQty = currentRow.cumulativeQuantity;

    if (inputMode === 'DELTA_PERCENT') {
      nextCum = Math.min(maxCap, Math.max(0, prevPercent + safeVal));
      nextDelta = round2(nextCum - prevPercent);
      if (totalQuantity && totalQuantity > 0) {
        nextCumQty = round2((nextCum / 100) * totalQuantity);
        nextPerQty = round2(nextCumQty - prevQty);
      }
    } else if (inputMode === 'CUMULATIVE_PERCENT') {
      nextCum = Math.min(maxCap, Math.max(0, safeVal));
      nextDelta = round2(nextCum - prevPercent);
      if (totalQuantity && totalQuantity > 0) {
        nextCumQty = round2((nextCum / 100) * totalQuantity);
        nextPerQty = round2(nextCumQty - prevQty);
      }
    } else if (inputMode === 'EXECUTED_QUANTITY') {
      if (totalQuantity && totalQuantity > 0) {
        nextPerQty = safeVal;
        nextCumQty = Math.min(totalQuantity, Math.max(0, prevQty + safeVal));
        nextCum = Math.min(maxCap, Math.max(0, (nextCumQty / totalQuantity) * 100));
        nextDelta = round2(nextCum - prevPercent);
      } else {
        // Fallback to percent delta when no totalQuantity exists
        nextCum = Math.min(maxCap, Math.max(0, prevPercent + safeVal));
        nextDelta = round2(nextCum - prevPercent);
      }
    }

    setDraftRows((prev) => ({
      ...prev,
      [nodeId]: {
        ...currentRow,
        cumulativePercent: round2(nextCum),
        deltaPercent: round2(nextDelta),
        periodQuantity: round2(nextPerQty),
        cumulativeQuantity: round2(nextCumQty),
        sourceTag: progressMethod === 'HYBRID_RECONCILED' ? 'RECONCILED' : 'MANUAL',
        sourceRefLabel:
          progressMethod === 'HYBRID_RECONCILED'
            ? 'تعدیل کارشناسی کنترل پروژه'
            : 'ثبت دستی کنترل پروژه',
      },
    }));
  };

  // Real-time preview metrics before saving snapshot
  const livePreview = useMemo(() => {
    if (!isRecordModalOpen || leafNodes.length === 0) {
      return {
        plannedPercent: weighted.plannedPercent,
        prevActualPercent: weighted.actualPercent,
        newActualPercent: weighted.actualPercent,
        periodDeltaPercent: 0,
        spi: evm.spi,
      };
    }

    try {
      const tempNodes = leafNodes.map((node) => {
        const row = draftRows[node.id];
        return {
          ...node,
          actualProgress: row ? row.cumulativePercent : node.actualProgress,
          executedQuantity: row ? row.cumulativeQuantity : node.executedQuantity,
        };
      });

      const evalAtDate = ContractRuleEngine.evaluateNodesAsOfDate(
        tempNodes,
        contractSummary,
        snapDataDate,
      );
      const wNew = ContractRuleEngine.computeWeightedProgress(evalAtDate, contractSummary);

      const priorNodes = leafNodes.map((node) => {
        const { prevPercent } = getPriorForNode(
          node.id,
          node.actualProgress,
          node.executedQuantity,
        );
        return {
          ...node,
          actualProgress: prevPercent,
        };
      });
      const wPrior = ContractRuleEngine.computeWeightedProgress(priorNodes, contractSummary);
      const evmPreview = ContractRuleEngine.computeEvmAndForecast(
        evalAtDate,
        contractSummary,
        snapDataDate,
      );

      return {
        plannedPercent: safeNum(wNew.plannedPercent, 0),
        prevActualPercent: safeNum(wPrior.actualPercent, 0),
        newActualPercent: safeNum(wNew.actualPercent, 0),
        periodDeltaPercent: round2(safeNum(wNew.actualPercent, 0) - safeNum(wPrior.actualPercent, 0)),
        spi: safeNum(evmPreview.spi, 1),
      };
    } catch {
      return {
        plannedPercent: safeNum(weighted.plannedPercent, 0),
        prevActualPercent: safeNum(weighted.actualPercent, 0),
        newActualPercent: safeNum(weighted.actualPercent, 0),
        periodDeltaPercent: 0,
        spi: safeNum(evm.spi, 1),
      };
    }
  }, [
    isRecordModalOpen,
    leafNodes,
    draftRows,
    contractSummary,
    snapDataDate,
    weighted,
    evm.spi,
  ]);

  // Sequence & Overlap check banner
  const periodValidationWarning = useMemo(() => {
    if (!isRecordModalOpen) return null;
    if (compareShamsiDates(snapPeriodStart, snapDataDate) > 0) {
      return 'تاریخ شروع دوره نباید بعد از تاریخ پایان (مبنای دوره) باشد.';
    }
    const overlapping = safeSnapshots.find(
      (s) =>
        s.id !== editingSnapshotId &&
        s.status !== WorkflowStatus.REJECTED &&
        ((compareShamsiDates(snapPeriodStart, s.periodEndDate || s.dataDate) <= 0 &&
          compareShamsiDates(snapDataDate, s.periodStartDate || s.dataDate) >= 0) ||
          s.dataDate === snapDataDate),
    );
    if (overlapping) {
      return `هم‌پوشانی بازه یا تاریخ مبنای مشترک با گزارش ${overlapping.snapshotNumber} (${overlapping.periodStartDate} تا ${overlapping.dataDate}).`;
    }
    return null;
  }, [
    isRecordModalOpen,
    snapPeriodStart,
    snapDataDate,
    safeSnapshots,
    editingSnapshotId,
  ]);

  const evaluatedPlanMapAtDataDate = useMemo(() => {
    const evaluated = ContractRuleEngine.evaluateNodesAsOfDate(
      leafNodes,
      contractSummary,
      snapDataDate,
    );
    const map = new Map<string, number>();
    evaluated.forEach((n) => map.set(n.id, n.plannedProgress));
    return map;
  }, [leafNodes, contractSummary, snapDataDate]);

  const displayedModalNodes = useMemo(() => {
    const q = wbsSearchQuery.trim().toLowerCase();
    return leafNodes.filter((n) => {
      if (q) {
        const hit =
          String(n.code ?? '').toLowerCase().includes(q) ||
          String(n.title ?? '').toLowerCase().includes(q) ||
          String(n.disciplineTitle || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (showOnlyActiveInPeriod) {
        const row = draftRows[n.id];
        const planAtDate = evaluatedPlanMapAtDataDate.get(n.id) ?? n.plannedProgress;
        const hasChange = row && Math.abs(row.deltaPercent) > 0.001;
        const hasPlanWindow =
          compareShamsiDates(n.baselineStartDate, snapDataDate) <= 0 &&
          compareShamsiDates(n.baselineEndDate, snapPeriodStart) >= 0;
        return Boolean(hasChange || hasPlanWindow || planAtDate > 0);
      }
      return true;
    });
  }, [
    leafNodes,
    wbsSearchQuery,
    showOnlyActiveInPeriod,
    draftRows,
    evaluatedPlanMapAtDataDate,
    snapDataDate,
    snapPeriodStart,
  ]);

  const handleSaveSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    if (compareShamsiDates(snapPeriodStart, snapDataDate) > 0) {
      onShowToast('تاریخ شروع دوره نمی‌تواند بزرگ‌تر از تاریخ پایان دوره باشد.');
      return;
    }

    const nodeEntriesOverride: SnapshotNodeEntryV2[] = leafNodes.map((n) => {
      const row = draftRows[n.id];
      const { prevPercent } = getPriorForNode(n.id, n.actualProgress, n.executedQuantity);
      const prevPlan = priorEntryByNodeId.get(n.id)?.plannedPercent ?? 0;
      const plannedAtDate = evaluatedPlanMapAtDataDate.get(n.id) ?? n.plannedProgress;
      const cumPct = row ? round2(row.cumulativePercent) : round2(n.actualProgress);

      return {
        nodeId: n.id,
        code: n.code,
        title: n.title,
        weightPercent: n.weightPercent,
        previousPlannedPercent: prevPlan,
        plannedPercent: plannedAtDate,
        previousActualPercent: round2(prevPercent),
        actualPercent: cumPct,
        deltaActualPercent: round2(cumPct - prevPercent),
        executedQuantity: row?.cumulativeQuantity ?? n.executedQuantity,
        periodQuantity: row?.periodQuantity,
        entryMode: inputMode,
        sourceTag:
          row?.sourceTag ||
          (progressMethod === 'STATEMENT_METRE'
            ? 'STATEMENT'
            : progressMethod === 'DAILY_REPORTS'
            ? 'DAILY_REPORT'
            : progressMethod === 'HYBRID_RECONCILED'
            ? 'RECONCILED'
            : 'MANUAL'),
        sourceRefLabel: row?.sourceRefLabel,
        notes: row?.notes?.trim() || undefined,
      };
    });

    const proposedNodes =
      snapKind === 'REBASELINE_PROPOSAL'
        ? safeNodes.map((n) => {
            const row = draftRows[n.id];
            if (!row || n.isSummaryTask) return n;
            return {
              ...n,
              actualProgress: round2(row.cumulativePercent),
              executedQuantity: row.cumulativeQuantity,
            };
          })
        : undefined;

    const res = PlanningV2Store.recordPeriodSnapshot(
      projectId,
      {
        snapshotId: editingSnapshotId || undefined,
        title: snapTitle.trim() || `گزارش دوره ${snapPeriodStart} تا ${snapDataDate}`,
        snapshotKind: snapKind,
        periodType: snapPeriodType,
        progressMethod,
        inputMode,
        periodStartDate: snapPeriodStart,
        periodEndDate: snapDataDate,
        dataDate: snapDataDate,
        recordedBy: currentUser?.fullName || currentUser?.username || 'کنترل پروژه',
        recordedByRole: currentUser?.jobTitle,
        createdById: currentUser?.id,
        ownerOrgId: currentUser?.orgId,
        description: snapDesc.trim() || undefined,
        delaysSummary: snapDelays.trim() || undefined,
        correctiveActions: snapActions.trim() || undefined,
        nodeEntriesOverride,
        proposedNodes,
        applyToActiveNodes: false,
      },
      project,
    );

    void DatabaseBackupService.flushPendingSync([
      `hamyar_planning_v2_${projectId}`,
      'hamyar_planning_reports',
      'hamyar_projects',
    ]);

    onWorkspaceChange(res.workspace);
    setIsRecordModalOpen(false);
    setEditingSnapshotId(null);
    setSubView('SNAPSHOTS');
    onShowToast(
      `گزارش دوره ${res.snapshot.snapshotNumber} در وضعیت پیش‌نویس ثبت شد (پس از تایید کارفرما بر روی برنامه رسمی تثبیت می‌شود).`,
    );
  };

  const handleConfirmDeleteSnapshot = () => {
    if (!deleteTargetSnapId) return;
    const deletedId = deleteTargetSnapId;
    const saved = PlanningV2Store.deleteSnapshot(projectId, deletedId, project);
    DocumentCascadeService.afterDocumentDeleted({
      projectId,
      recordId: deletedId,
      affectedKeys: [
        `hamyar_planning_v2_${projectId}`,
        'hamyar_planning_reports',
        'hamyar_projects',
      ],
      eventsToDispatch: ['planning-reports-updated', 'projects-updated', 'wbs-updated'],
    });
    onWorkspaceChange(saved);
    setDeleteTargetSnapId(null);
    onShowToast('گزارش دوره‌ای حذف شد.');
  };

  const handleConfirmWorkflow = (payload: PlanningWorkflowConfirmPayload) => {
    if (!workflowTarget || !workflowAction || !currentUser) return;
    try {
      const updatedDoc = WorkflowService.performAction(
        workflowTarget as any,
        workflowAction,
        currentUser,
        payload,
      ) as any;

      const updatedSnap: PeriodSnapshotV2 = {
        ...workflowTarget,
        status: updatedDoc.status,
        assigneeId: updatedDoc.assigneeId,
        assigneeName: updatedDoc.assigneeName,
        workflowHistory: updatedDoc.workflowHistory,
        currentOrgId: updatedDoc.currentOrgId,
        isFinalFrozen: updatedDoc.isFinalFrozen,
      };

      const nextSnapshots = safeSnapshots.map((s) =>
        s.id === updatedSnap.id ? updatedSnap : s,
      );

      let saved = PlanningV2Store.saveWorkspace({
        ...workspace,
        snapshots: nextSnapshots,
      });

      if (isSnapshotApproved(updatedSnap)) {
        saved = PlanningV2Store.applyApprovedSnapshotToWorkspace(
          saved,
          updatedSnap,
          project,
        );
      }

      onWorkspaceChange(saved);

      SystemAdminService.addAuditLog({
        user: currentUser.id || 'admin',
        action: workflowAction,
        details: `تغییر وضعیت گردش کار به [${workflowAction}] برای سند: گزارش کنترل پروژه شماره ${updatedSnap.snapshotNumber || ''}${payload.assigneeId ? ` - ارجاع به: ${payload.assigneeName || payload.assigneeId}` : ''}`,
        source: 'کنترل و برنامه‌ریزی (گزارش دوره‌ای EVM)',
        sourceType: 'PLANNING',
      });

      void DatabaseBackupService.flushPendingSync([
        `hamyar_planning_v2_${projectId}`,
        'hamyar_planning_reports',
        'hamyar_projects',
      ]);

      setWorkflowTarget(null);
      setWorkflowAction(null);
      onShowToast(
        isSnapshotApproved(updatedSnap)
          ? 'گزارش دوره‌ای تایید نهایی شد و پیشرفت رسمی روی ساختار شکست و منحنی S تثبیت گردید.'
          : 'گردش کار گزارش دوره‌ای با موفقیت انجام شد.',
      );
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در اجرای گردش کار');
    }
  };

  const isAutoMethod =
    progressMethod === 'STATEMENT_METRE' || progressMethod === 'DAILY_REPORTS';

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 rounded-[2rem] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 p-1.5 bg-stone-100/80 dark:bg-slate-800 rounded-2xl border border-stone-200/50 dark:border-slate-700 w-fit">
          <button
            type="button"
            onClick={() => setSubView('OVERVIEW_SCURVE')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              subView === 'OVERVIEW_SCURVE'
                ? 'bg-stone-900 text-white shadow-md dark:bg-amber-600'
                : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            داشبورد EVM، پیش‌بینی اتمام و منحنی S
          </button>
          <button
            type="button"
            onClick={() => setSubView('SNAPSHOTS')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              subView === 'SNAPSHOTS'
                ? 'bg-stone-900 text-white shadow-md dark:bg-amber-600'
                : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            دفتر یکپارچه پایش و گزارش‌های دوره‌ای ({safeSnapshots.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSyncAll}
            className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw size={14} />
            همگام‌سازی فوری منابع پروژه
          </button>
          <button
            type="button"
            onClick={() => onOpenPrintModal('FORECASTING_TREND')}
            className="px-3 py-2 bg-stone-800 dark:bg-slate-800 text-white hover:bg-stone-700 dark:hover:bg-slate-700 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1.5 shadow-sm hover:shadow-md cursor-pointer whitespace-nowrap shrink-0"
            title="گزارش پیش‌بینی و روند"
          >
            <Printer size={15} />
            <span>پیش‌بینی و روند</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenPrintModal('OVERALL_STATUS')}
            className="px-3 py-2 bg-stone-900 dark:bg-amber-600 text-white hover:bg-stone-800 dark:hover:bg-amber-500 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1.5 shadow-sm hover:shadow-md cursor-pointer whitespace-nowrap shrink-0"
            title="چاپ رسمی گزارش جامع EVM"
          >
            <Printer size={15} />
            <span>چاپ رسمی</span>
          </button>
          {canCreatePlanning && (
            <button
              type="button"
              onClick={() => openRecordModal('MANUAL_PERIODIC')}
              className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
            >
              <Plus size={14} />
              ثبت پیشرفت دوره‌ای جدید
            </button>
          )}
        </div>
      </div>

      {/* Primary KPI Grid (Aligned with Contract Family) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">
            پیشرفت فیزیکی رسمی و برنامه‌ای
          </span>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              {weighted.actualPercent}٪
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              برنامه‌ای: {weighted.plannedPercent}٪
            </span>
          </div>
          <div className="text-xs font-semibold flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-slate-500">شاخص SPI</span>
            <span
              className={
                evm.spi >= 0.95
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : evm.spi >= 0.85
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {safeNum(evm.spi, 1).toFixed(2)} ({safeNum(evm.spi, 1) >= 1 ? 'پیشرو/مطابق' : 'تاخیر برنامه'})
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">
            شاخص عملکرد هزینه (CPI) و انحراف (CV)
          </span>
          <div className="flex items-baseline justify-between">
            <span
              className={`text-2xl font-bold ${
                safeNum(evm.cpi, 1) >= 0.95
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : safeNum(evm.cpi, 1) >= 0.85
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {safeNum(evm.cpi, 1).toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 font-mono">TCPI: {safeNum(evm.tcpi, 1).toFixed(2)}</span>
          </div>
          <div className="text-xs flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-slate-500">انحراف هزینه (CV)</span>
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
              {formatBillionsOrRial(evm.cv)}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">
            پیش‌بینی اتمام زمانی (Forecast Completion)
          </span>
          <div className="text-2xl font-bold font-mono text-slate-900 dark:text-slate-100">
            {evm.forecastEndDate}
          </div>
          <div className="text-xs flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-slate-500">انحراف از پایان پیمان</span>
            <span
              className={`font-semibold ${
                evm.scheduleVarianceDays > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {evm.scheduleVarianceDays > 0
                ? `+${evm.scheduleVarianceDays} روز دیرکرد احتمالی`
                : `${Math.abs(evm.scheduleVarianceDays)} روز زودتر/مطابق`}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">
            {contractSummary.contractType === 'COST_PLUS'
              ? 'نرخ مصرف سقف هزینه (GMP Burn Rate)'
              : contractSummary.contractType === 'FEHREST_BAHA'
              ? 'پایش سقف ۲۵٪ ماده ۲۹ و تعدیل'
              : 'بودجه موثر (BAC) و برآورد نهایی (EAC)'}
          </span>
          {contractSummary.contractType === 'COST_PLUS' ? (
            <>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                {evm.gmpBurnRatePercent}٪
              </div>
              <div className="text-xs text-slate-500 pt-1 border-t border-slate-100 dark:border-slate-800">
                هزینه مستقیم: {formatBillionsOrRial(evm.directCostAC)} · حق‌الزحمه: {formatBillionsOrRial(evm.managementFeeAC)}
              </div>
            </>
          ) : (
            <>
              <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100">
                {formatBillionsOrRial(evm.eacStandard)}
              </div>
              <div className="text-xs text-slate-500 pt-1 border-t border-slate-100 dark:border-slate-800 flex justify-between">
                <span>BAC: {formatBillionsOrRial(evm.bac)}</span>
                {contractSummary.isArticle29Applicable && (
                  <span>ماده ۲۹: {contractSummary.variationPercent}٪</span>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {subView === 'OVERVIEW_SCURVE' ? (
        <div className="space-y-6">
          {/* 3-Scenario EAC Comparison */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
              ماتریس ارزش کسب‌شده و سناریوهای پیش‌بینی هزینه در اتمام (EAC)
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-6 gap-4 text-xs tabular-nums">
              <div>
                <span className="text-slate-500 block">ارزش برنامه‌ای (PV)</span>
                <span className="font-mono font-bold text-blue-600 dark:text-blue-400 mt-1 block">
                  {formatBillionsOrRial(evm.pv)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">ارزش حاصله (EV)</span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-1 block">
                  {formatBillionsOrRial(evm.ev)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">هزینه واقعی (AC)</span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-1 block">
                  {formatBillionsOrRial(evm.ac)}
                </span>
                {Number(evm.unbilledMaterialsAC || 0) > 0 && (
                  <span
                    className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold block mt-0.5"
                    title="مصالح تاییدشده پس از آخرین صورت‌وضعیت (یا پیش از صدور اولین صورت‌وضعیت)"
                  >
                    {Number(evm.unbilledMaterialsFeeAC || 0) > 0
                      ? `شامل ${formatBillionsOrRial(evm.unbilledMaterialsAC || 0)} مصالح فاکتوردار (با ${formatBillionsOrRial(evm.unbilledMaterialsFeeAC || 0)} حق‌الزحمه)`
                      : `شامل ${formatBillionsOrRial(evm.unbilledMaterialsAC || 0)} مصالح صورت‌وضعیت‌نشده`}
                  </span>
                )}
                {Number(evm.contractorInternalMaterialsAC || 0) > 0 && (
                  <span
                    className="text-[10px] text-slate-600 dark:text-slate-400 font-semibold block mt-0.5"
                    title="در قرارداد سرجمع، مصرف داخلی انبار پیمانکار خارج از AC قراردادی کارفرما نمایش داده می‌شود"
                  >
                    مصرف داخلی پیمانکار: {formatBillionsOrRial(evm.contractorInternalMaterialsAC || 0)} (خارج از AC کارفرما)
                  </span>
                )}
                {Number(evm.employerSuppliedInboundValue || 0) > 0 && (
                  <span
                    className="text-[10px] text-violet-700 dark:text-violet-400 font-semibold block mt-0.5"
                    title="مصالح امانی کارفرما در محاسبه AC و بهای تمام‌شده پیمانکار ایزوله شده‌اند"
                  >
                    امانی کارفرما: {formatBillionsOrRial(evm.employerSuppliedInboundValue || 0)} (ایزوله مالی)
                  </span>
                )}
              </div>
              <div>
                <span className="text-slate-500 block">EAC استاندارد (BAC/CPI)</span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-1 block">
                  {formatBillionsOrRial(evm.eacStandard)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">EAC بحرانی (SPI×CPI)</span>
                <span className="font-mono font-bold text-amber-600 dark:text-amber-400 mt-1 block">
                  {formatBillionsOrRial(evm.eacCriticalRatio)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">انحراف بودجه اتمام (VAC)</span>
                <span
                  className={`font-mono font-bold mt-1 block ${
                    evm.vac >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatBillionsOrRial(evm.vac)}
                </span>
              </div>
            </div>
          </div>

          {/* Interactive S-Curve with Draft vs Official Toggle */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <CheckCircle2 size={14} className="text-emerald-600" />
                <span>
                  پیش‌فرض منحنی فقط بر اساس دوره‌های <strong>تایید نهایی</strong> نمایش داده می‌شود
                  {draftSnapshotsCount > 0 && ` (${draftSnapshotsCount} دوره پیش‌نویس/در جریان بررسی)`}
                </span>
              </div>
              {draftSnapshotsCount > 0 && (
                <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200 select-none">
                  <input
                    type="checkbox"
                    checked={includeDraftsInCurve}
                    onChange={(e) => setIncludeDraftsInCurve(e.target.checked)}
                    className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                  />
                  نمایش دوره‌های پیش‌نویس در منحنی
                </label>
              )}
            </div>
            <SCurveChart
              data={scurveData}
              bac={evm.bac}
              projectTitle={project?.title}
            />
          </div>
        </div>
      ) : (
        /* Unified Snapshot Ledger */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              {(
                [
                  { id: 'ALL', label: 'همه دوره‌ها' },
                  { id: 'DRAFT', label: 'پیش‌نویس / اصلاحی' },
                  { id: 'IN_REVIEW', label: 'در جریان بررسی' },
                  { id: 'APPROVED', label: 'تایید نهایی' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                    statusFilter === st.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {canCreatePlanning && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => openRecordModal('STATEMENT_METRE')}
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <FileCheck2 size={13} />
                  دوره از صورت‌وضعیت
                </button>
                <button
                  type="button"
                  onClick={() => openRecordModal('DAILY_REPORTS')}
                  className="px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <HardHat size={13} />
                  دوره از گزارش روزانه
                </button>
                <button
                  type="button"
                  onClick={() => openRecordModal('MANUAL_PERIODIC')}
                  className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <SlidersHorizontal size={13} />
                  ثبت دستی / تلفیقی
                </button>
              </div>
            )}
          </div>

          {filteredSnapshots.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 rounded-[2rem] p-12 text-center space-y-3">
              <TrendingUp size={32} className="mx-auto text-stone-300 dark:text-slate-600" />
              <p className="text-xs text-stone-500 dark:text-slate-400">
                هنوز گزارش دوره‌ای در این فیلتر ثبت نشده است.
              </p>
              {canCreatePlanning && (
                <button
                  type="button"
                  onClick={() => openRecordModal('MANUAL_PERIODIC')}
                  className="px-4 py-2 rounded-xl bg-stone-900 dark:bg-amber-600 text-white text-xs font-black cursor-pointer"
                >
                  ثبت اولین دوره پیشرفت پروژه
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredSnapshots.map((snap) => {
                const availActions = currentUser
                  ? WorkflowService.getAvailableActions(
                      snap as any,
                      currentUser,
                      userOrgType,
                    )
                  : [];
                const canDelete =
                  currentUser?.role === 'SYSTEM_ADMIN'
                    ? true
                    : Boolean(
                        currentUser &&
                          !snap.isFinalFrozen &&
                          WorkflowService.canDelete(snap as any, currentUser),
                      );
                const canEditDraft =
                  canCreatePlanning &&
                  !snap.isFinalFrozen &&
                  (snap.status === WorkflowStatus.DRAFT ||
                    snap.status === WorkflowStatus.REJECTED);
                const isUnread = unreadRecordIds?.has(String(snap.id)) ?? false;
                const isHighlighted = String(highlightedRecordId || '') === String(snap.id);
                const isOfficial = isSnapshotApproved(snap) || snap.appliedToLiveWbs;

                return (
                  <div
                    key={snap.id}
                    id={`record-${snap.id}`}
                    onClick={() => onRecordOpened?.(snap.id)}
                    className={`bg-white dark:bg-slate-900 border rounded-[2rem] p-5 space-y-4 tabular-nums transition-all ${
                      isHighlighted
                        ? 'border-amber-500 ring-2 ring-amber-400/50 shadow-lg'
                        : isUnread
                        ? 'border-amber-400/70 dark:border-amber-600/60 shadow-sm'
                        : 'border-stone-200/80 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-stone-100 dark:border-slate-800 pb-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-slate-400">
                          <span className="font-mono font-bold text-stone-800 dark:text-slate-200">
                            {snap.snapshotNumber}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            بازه: {snap.periodStartDate || '---'} تا {snap.dataDate || '---'} ({PERIOD_TYPE_LABELS[snap.periodType] || snap.periodType || 'دوره‌ای'})
                          </span>
                          {snap.progressMethod && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[11px]">
                                {METHOD_SHORT_LABELS[snap.progressMethod] || snap.progressMethod}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <WorkflowPipelineStepper item={snap as any} mode="mini" />
                          <WorkflowCustodyBadge
                            item={snap as any}
                            currentUser={currentUser}
                            userOrgType={userOrgType}
                            showOnlyWhenLockedOrAssigned
                            compact
                          />
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                              isOfficial
                                ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300'
                                : 'bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-400'
                            }`}
                          >
                            {isOfficial
                              ? 'تثبیت‌شده روی برنامه رسمی'
                              : 'پیش‌نویس (اعمال‌نشده روی برنامه)'}
                          </span>
                          {isUnread && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-[10px] font-black">
                              جدید / خوانده‌نشده
                            </span>
                          )}
                        </div>
                        <h4 className="text-sm font-black text-stone-900 dark:text-slate-100">
                          {snap.title}
                        </h4>
                      </div>

                      <div
                        className="flex items-center justify-end gap-2 flex-wrap shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <WorkflowActionToolbar
                          item={snap as any}
                          currentUser={currentUser}
                          userOrgType={userOrgType}
                          onAction={(targetItem, act) => {
                            onRecordOpened?.(snap.id);
                            setWorkflowTarget(targetItem);
                            setWorkflowAction(act);
                          }}
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRecordOpened?.(snap.id);
                            setWorkflowTarget(snap);
                            setWorkflowAction(null);
                          }}
                          className="p-2 text-stone-400 hover:text-stone-600 dark:hover:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-lg transition-all cursor-pointer"
                          title={`تاریخچه (${snap.workflowHistory?.length || 0})`}
                        >
                          <ScrollText size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRecordOpened?.(snap.id);
                            onOpenPrintModal('PROGRESS_REPORT', snap.id);
                          }}
                          className="px-3 py-2 bg-stone-900 dark:bg-amber-600 text-white hover:bg-stone-800 dark:hover:bg-amber-500 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1.5 shadow-sm hover:shadow-md cursor-pointer whitespace-nowrap shrink-0"
                          title="چاپ رسمی گزارش پیشرفت دوره"
                        >
                          <Printer size={15} />
                          <span>چاپ رسمی</span>
                        </button>
                        {canEditDraft && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRecordOpened?.(snap.id);
                              openEditSnapshotModal(snap);
                            }}
                            className="p-3 text-stone-400 hover:text-stone-900 dark:hover:text-white hover:bg-[#faf8f4] dark:hover:bg-slate-800 rounded-2xl transition-all shadow-sm hover:shadow-md cursor-pointer"
                            title="ویرایش"
                          >
                            <Edit3 size={18} />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteTargetSnapId(snap.id);
                            }}
                            className="p-3 text-stone-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-2xl transition-all shadow-sm hover:shadow-md cursor-pointer"
                            title="حذف"
                          >
                            <Trash2 size={18} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
                      <div>
                        <span className="text-slate-500 block">برنامه‌ای</span>
                        <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                          {snap.plannedPhysicalPercent}٪
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">واقعی تجمعی</span>
                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {snap.actualPhysicalPercent}٪
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">انحراف</span>
                        <span
                          className={`font-mono font-bold ${
                            snap.variancePercent < 0 ? 'text-rose-600' : 'text-emerald-600'
                          }`}
                        >
                          {snap.variancePercent}٪
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">SPI</span>
                        <span className="font-mono font-bold">{safeNum(snap.evm?.spi, 1).toFixed(2)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">CPI</span>
                        <span className="font-mono font-bold">{safeNum(snap.evm?.cpi, 1).toFixed(2)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">پایان پیش‌بینی‌شده</span>
                        <span className="font-mono font-semibold">{snap.evm?.forecastEndDate || '---'}</span>
                      </div>
                    </div>

                    {(snap.description || snap.delaysSummary || snap.correctiveActions) && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <div>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 block mb-0.5">خلاصه وضعیت:</span>
                          <p>{snap.description || '—'}</p>
                        </div>
                        <div>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 block mb-0.5">گلوگاه‌ها و تاخیرات:</span>
                          <p>{snap.delaysSummary || '—'}</p>
                        </div>
                        <div>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 block mb-0.5">اقدامات جبرانی:</span>
                          <p>{snap.correctiveActions || '—'}</p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Multi-Method Physical Progress Entry Studio Modal */}
      {isRecordModalOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-3 sm:p-5 bg-slate-950/65 backdrop-blur-sm">
          <form
            onSubmit={handleSaveSnapshot}
            className="w-full max-w-6xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[94vh]"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-stone-900 dark:bg-amber-600 text-white flex items-center justify-center">
                  <Activity size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100">
                    {editingSnapshotId
                      ? 'ویرایش دوره پیشرفت فیزیکی و شاخص‌های EVM'
                      : 'ثبت پیشرفت فیزیکی دوره‌ای (چندروشی)'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    سند در وضعیت پیش‌نویس ذخیره می‌شود و پس از تایید نهایی کارفرما بر روی برنامه رسمی و منحنی S تثبیت خواهد شد.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRecordModalOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-5 text-xs flex-1">
              {/* Step 1: Period Framing & Cadence */}
              <div className="bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-bold text-slate-700 dark:text-slate-300 ml-1">تناوب دوره:</span>
                    {(['DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY'] as const).map((pt) => (
                      <button
                        key={pt}
                        type="button"
                        onClick={() => {
                          setSnapPeriodType(pt);
                          if (!editingSnapshotId) {
                            const { start, end } = suggestPeriodDates(pt, null);
                            setSnapPeriodStart(start);
                            setSnapDataDate(end);
                            setSnapTitle(`گزارش پیشرفت ${PERIOD_TYPE_LABELS[pt]} - ${end}`);
                            refreshCandidatesForPeriod(start, end, progressMethod);
                          }
                        }}
                        className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                          snapPeriodType === pt
                            ? 'bg-stone-900 text-white dark:bg-amber-600'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {PERIOD_TYPE_LABELS[pt]}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-600 dark:text-slate-300">نوع سند:</span>
                    <select
                      value={snapKind}
                      onChange={(e) => setSnapKind(e.target.value as PeriodSnapshotV2['snapshotKind'])}
                      className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold text-slate-900 dark:text-slate-100 outline-none"
                    >
                      <option value="PERIODIC_CONTROL">گزارش و ثبت پیشرفت دوره‌ای</option>
                      <option value="REBASELINE_PROPOSAL">پیشنهاد بازنگری خط مبنا (Re-baseline)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                  <div className="md:col-span-2">
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      عنوان گزارش دوره
                    </label>
                    <input
                      type="text"
                      required
                      value={snapTitle}
                      onChange={(e) => setSnapTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                    />
                  </div>
                  <div>
                    <ShamsiDatePicker
                      label="تاریخ شروع دوره"
                      value={snapPeriodStart}
                      onChange={(val) => {
                        setSnapPeriodStart(val);
                        refreshCandidatesForPeriod(val, snapDataDate, isAutoMethod ? progressMethod : undefined);
                      }}
                    />
                  </div>
                  <div>
                    <ShamsiDatePicker
                      label="تاریخ پایان / مبنای دوره (Data Date)"
                      value={snapDataDate}
                      onChange={(val) => {
                        setSnapDataDate(val);
                        refreshCandidatesForPeriod(snapPeriodStart, val, isAutoMethod ? progressMethod : undefined);
                      }}
                    />
                  </div>
                </div>

                {periodValidationWarning && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 font-semibold">
                    <AlertTriangle size={15} className="shrink-0" />
                    <span>{periodValidationWarning}</span>
                  </div>
                )}
              </div>

              {/* Step 2: Progress Collection Method Selector */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-black text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Layers size={15} className="text-amber-600" />
                    روش محاسبه و ورود پیشرفت فیزیکی دوره:
                  </span>
                  <button
                    type="button"
                    onClick={() => refreshCandidatesForPeriod(snapPeriodStart, snapDataDate, progressMethod)}
                    className="px-3 py-1 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw size={12} />
                    بارگذاری مجدد از دفتر فنی ({sourceMeta.approvedStatementsCount}) و کارگاه ({sourceMeta.periodDailyReportsCount} گزارش در بازه)
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {METHOD_META.map((m) => {
                    const active = progressMethod === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setProgressMethod(m.id);
                          if (m.id === 'STATEMENT_METRE' || m.id === 'DAILY_REPORTS') {
                            setInputMode('CUMULATIVE_PERCENT');
                          }
                          applyMethodDefaultsToRows(m.id, sourceCandidates);
                        }}
                        className={`text-right p-3 rounded-2xl border transition-all cursor-pointer ${
                          active
                            ? 'bg-stone-900 text-white border-stone-900 dark:bg-amber-600 dark:border-amber-600 shadow-md'
                            : 'bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="font-black text-xs">{m.title}</div>
                        <div
                          className={`text-[11px] mt-1 leading-snug ${
                            active ? 'text-stone-200 dark:text-amber-50' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {m.subtitle}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 3: Live Summary Preview Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-stone-900 dark:bg-slate-800 text-white rounded-2xl p-4 tabular-nums">
                <div>
                  <span className="text-[11px] text-stone-300 block">برنامه‌ای تا مبنا</span>
                  <span className="text-base font-black font-mono text-sky-300">
                    {livePreview.plannedPercent}٪
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-stone-300 block">واقعی تاییدشده قبلی</span>
                  <span className="text-base font-black font-mono text-stone-200">
                    {livePreview.prevActualPercent}٪
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-stone-300 block">پیشرفت همین دوره</span>
                  <span
                    className={`text-base font-black font-mono ${
                      livePreview.periodDeltaPercent >= 0 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {livePreview.periodDeltaPercent >= 0 ? '+' : ''}
                    {livePreview.periodDeltaPercent}٪
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-stone-300 block">پیشرفت تجمعی جدید</span>
                  <span className="text-base font-black font-mono text-amber-300">
                    {livePreview.newActualPercent}٪
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-stone-300 block">شاخص SPI پیش‌بینی دوره</span>
                  <span className="text-base font-black font-mono">
                    {safeNum(livePreview?.spi, 1).toFixed(2)}
                  </span>
                </div>
              </div>

              {/* Step 4: Input Mode & Search Controls + Full WBS Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      حالت ورود مقدار:
                    </span>
                    {(['DELTA_PERCENT', 'CUMULATIVE_PERCENT', 'EXECUTED_QUANTITY'] as const).map(
                      (mode) => (
                        <button
                          key={mode}
                          type="button"
                          disabled={isAutoMethod}
                          onClick={() => setInputMode(mode)}
                          className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                            isAutoMethod
                              ? 'opacity-50 cursor-not-allowed'
                              : 'cursor-pointer'
                          } ${
                            inputMode === mode
                              ? 'bg-stone-900 text-white dark:bg-amber-600'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {INPUT_MODE_LABELS[mode]}
                        </button>
                      ),
                    )}
                    {isAutoMethod && (
                      <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                        (محاسبه خودکار؛ برای اصلاح دستی حالت «تلفیقی کارشناسی» را انتخاب کنید)
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showOnlyActiveInPeriod}
                        onChange={(e) => setShowOnlyActiveInPeriod(e.target.checked)}
                        className="rounded border-slate-300 text-amber-600"
                      />
                      فقط فعالیت‌های فعال/تغییریافته دوره
                    </label>
                    <div className="relative">
                      <Search
                        size={13}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        type="text"
                        placeholder="جستجو در ردیف‌های WBS..."
                        value={wbsSearchQuery}
                        onChange={(e) => setWbsSearchQuery(e.target.value)}
                        className="pr-8 pl-3 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs outline-none w-52"
                      />
                    </div>
                  </div>
                </div>

                {displayedModalNodes.length === 0 ? (
                  <div className="p-8 text-center text-slate-500">
                    هیچ ردیف فعالی در ساختار شکست برای این فیلتر یافت نشد.
                  </div>
                ) : (
                  <div className="max-h-80 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-right border-collapse tabular-nums">
                      <thead className="bg-slate-100/80 dark:bg-slate-800/90 sticky top-0 z-10 text-[11px] text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="py-2.5 px-3 font-bold">کد و عنوان ردیف WBS</th>
                          <th className="py-2.5 px-2 font-bold text-center">وزن</th>
                          <th className="py-2.5 px-2 font-bold text-center">برنامه‌ای</th>
                          <th className="py-2.5 px-2 font-bold text-center">تجمعی قبلی</th>
                          <th className="py-2.5 px-3 font-bold text-center">
                            {isAutoMethod
                              ? 'تجمعی خودکار (٪)'
                              : INPUT_MODE_LABELS[inputMode]}
                          </th>
                          <th className="py-2.5 px-2 font-bold text-center">تجمعی جدید</th>
                          <th className="py-2.5 px-3 font-bold">منبع / وضعیت</th>
                          <th className="py-2.5 px-3 font-bold">توضیح ردیف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {displayedModalNodes.map((n) => {
                          const cand = sourceCandidates[n.id];
                          const maxCap = cand?.maxAllowedPercent ?? 100;
                          const isQcLocked =
                            contractSummary.contractType === 'LUMP_SUM' &&
                            cand &&
                            !cand.qcGatePassed;
                          const { prevPercent, prevQty } = getPriorForNode(
                            n.id,
                            n.actualProgress,
                            n.executedQuantity,
                          );
                          const plannedAtDate = evaluatedPlanMapAtDataDate.get(n.id) ?? n.plannedProgress;
                          const row = draftRows[n.id] || {
                            cumulativePercent: prevPercent,
                            deltaPercent: 0,
                            periodQuantity: 0,
                            cumulativeQuantity: prevQty,
                            sourceTag: 'MANUAL' as const,
                            notes: '',
                          };

                          const hasTotalQty = Boolean(n.totalQuantity && n.totalQuantity > 0);
                          const inputDisplayVal = isAutoMethod
                            ? row.cumulativePercent
                            : inputMode === 'DELTA_PERCENT'
                            ? row.deltaPercent
                            : inputMode === 'CUMULATIVE_PERCENT'
                            ? row.cumulativePercent
                            : hasTotalQty
                            ? row.periodQuantity
                            : row.deltaPercent;

                          return (
                            <tr
                              key={n.id}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                            >
                              <td className="py-2.5 px-3 max-w-[230px]">
                                <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                                  <span className="font-mono text-slate-500 ml-1.5">{n.code}</span>
                                  {n.title}
                                </div>
                                {hasTotalQty && (
                                  <div className="text-[10px] text-slate-500 mt-0.5">
                                    مقدار کل: {safeNum(n.totalQuantity).toLocaleString('fa-IR')} {n.unit || ''} · کارکرد فعلی: {safeNum(row.cumulativeQuantity).toLocaleString('fa-IR')}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-slate-600 dark:text-slate-300">
                                {round2(n.weightPercent)}٪
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-blue-600 dark:text-blue-400">
                                {round2(plannedAtDate)}٪
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-slate-500">
                                {round2(prevPercent)}٪
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                {isAutoMethod ? (
                                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                    {row.cumulativePercent}٪
                                  </span>
                                ) : (
                                  <div className="inline-flex items-center gap-1">
                                    <input
                                      type="number"
                                      step="0.5"
                                      min={inputMode === 'CUMULATIVE_PERCENT' ? 0 : -100}
                                      max={
                                        inputMode === 'EXECUTED_QUANTITY' && hasTotalQty
                                          ? n.totalQuantity
                                          : maxCap
                                      }
                                      value={inputDisplayVal}
                                      onChange={(e) =>
                                        updateNodeRowInput(
                                          n.id,
                                          n.totalQuantity,
                                          Number(e.target.value),
                                        )
                                      }
                                      className="w-20 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-center font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-amber-500"
                                    />
                                    <span className="text-[10px] text-slate-500">
                                      {inputMode === 'EXECUTED_QUANTITY' && hasTotalQty
                                        ? n.unit || 'واحد'
                                        : '٪'}
                                    </span>
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-center">
                                <span className="font-mono font-black text-slate-900 dark:text-slate-100">
                                  {round2(row.cumulativePercent)}٪
                                </span>
                                <span
                                  className={`block text-[10px] font-mono ${
                                    row.deltaPercent > 0
                                      ? 'text-emerald-600'
                                      : row.deltaPercent < 0
                                      ? 'text-rose-600'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  ({row.deltaPercent >= 0 ? '+' : ''}
                                  {round2(row.deltaPercent)}٪)
                                </span>
                              </td>
                              <td className="py-2.5 px-3">
                                <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  {row.sourceRefLabel || 'دستی'}
                                </span>
                                {isQcLocked && (
                                  <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                    سقف ۹۵٪ (بدون تایید QC)
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="text"
                                  placeholder="یادداشت..."
                                  value={row.notes}
                                  onChange={(e) =>
                                    setDraftRows((prev) => ({
                                      ...prev,
                                      [n.id]: {
                                        ...row,
                                        notes: e.target.value,
                                      },
                                    }))
                                  }
                                  className="w-28 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] outline-none"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Step 5: Narratives */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    شرح عملکرد دوره
                  </label>
                  <textarea
                    rows={2}
                    value={snapDesc}
                    onChange={(e) => setSnapDesc(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    خلاصه تاخیرات و موانع
                  </label>
                  <textarea
                    rows={2}
                    value={snapDelays}
                    onChange={(e) => setSnapDelays(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    اقدامات اصلاحی و جبرانی
                  </label>
                  <textarea
                    rows={2}
                    value={snapActions}
                    onChange={(e) => setSnapActions(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-stone-50/70 dark:bg-slate-800/40 shrink-0">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                پس از ذخیره پیش‌نویس، می‌توانید گزارش دوره را در گردش کار برای تایید مشاور و کارفرما ارسال کنید.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsRecordModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white text-xs font-black cursor-pointer"
                >
                  {editingSnapshotId
                    ? 'ذخیره تغییرات پیش‌نویس'
                    : 'ثبت گزارش دوره در پیش‌نویس و محاسبه EVM'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Workflow Modal */}
      <WorkflowActionModal
        isOpen={Boolean(workflowTarget)}
        onClose={() => {
          setWorkflowTarget(null);
          setWorkflowAction(null);
        }}
        title={workflowTarget?.title || ''}
        docCode={workflowTarget?.snapshotNumber}
        action={workflowAction}
        currentUser={currentUser}
        userOrgType={userOrgType}
        projectId={projectId}
        project={project}
        docItem={workflowTarget}
        workflowHistory={workflowTarget?.workflowHistory}
        onConfirm={handleConfirmWorkflow}
      />

      {/* Delete Confirmation Modal (matching TechnicalOffice) */}
      {deleteTargetSnapId && (
        <div className="fixed inset-0 z-[170] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn" dir="rtl">
          <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-3xl shadow-2xl p-8 max-w-sm w-full text-center">
            <div className="w-16 h-16 bg-red-50 dark:bg-red-950/40 text-red-500 rounded-full mx-auto flex items-center justify-center mb-4">
              <AlertTriangle size={32} />
            </div>
            <h3 className="text-lg font-black text-stone-800 dark:text-white">حذف آیتم</h3>
            <p className="text-sm text-stone-500 dark:text-slate-400 mt-2">
              آیا از حذف این مورد اطمینان دارید؟ عملیات غیرقابل بازگشت است.
            </p>
            <div className="flex gap-4 mt-6">
              <button
                type="button"
                onClick={() => setDeleteTargetSnapId(null)}
                className="flex-1 py-3 rounded-xl bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 font-bold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteSnapshot}
                className="flex-1 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
              >
                تایید و حذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
