import {
  DelayClaimCategory,
  LossClaimCategory,
  PlanningActivity,
  Project,
  WorkflowEvent,
  WorkflowStatus,
} from '../../../types';

export type PlanningContractFamily = 'FEHREST_BAHA' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS';

export type ContractProgressMode =
  | 'BOQ_WEIGHTED'
  | 'CBS_NODE_ROLLUP'
  | 'MILESTONE_QC_GATED'
  | 'COST_PLUS_BURN_RATE';

export type DelayResponsibilityType =
  | 'EXCUSABLE_COMPENSABLE'
  | 'EXCUSABLE_NON_COMPENSABLE'
  | 'NON_EXCUSABLE_CONTRACTOR'
  | 'CONCURRENT';

export type DelayEventSourceType =
  | 'MANUAL'
  | 'DAILY_REPORT'
  | 'QC_NCR'
  | 'HSE_SWO'
  | 'MRS_SHORTAGE'
  | 'STATEMENT_PAYMENT_5090'
  | 'CORRESPONDENCE';

export interface ContractStrategySummary {
  projectId: string;
  contractId?: string;
  contractNumber?: string;
  contractTitle?: string;
  contractType: PlanningContractFamily;
  contractTypeLabel: string;
  progressMode: ContractProgressMode;
  rulesOfCreditLabel: string;
  methodologySummary: string;
  hasValidBudget: boolean;
  initialBudget: number;
  approvedVariationsAmount: number;
  effectiveBAC: number;
  adjustmentAmount: number;
  variationPercent: number;
  ceilingThresholdLabel: string;
  isArticle29Applicable: boolean;
  isNear25Ceiling: boolean;
  isOver25Ceiling: boolean;
  costPlusFeePercent: number;
  costCeiling: number;
  directCostAC: number;
  managementFeeAC: number;
  gmpBurnRatePercent: number;
  isNearCostCeiling: boolean;
  isOverCostCeiling: boolean;
  initialStartDate: string;
  initialEndDate: string;
  effectiveEndDate: string;
  approvedEotDays: number;
  pendingEotDays: number;
  approvedCompensableDays: number;
  approvedNonCompensableDays: number;
  approvedLossClaimAmount: number;
  contractRevisionsCount: number;
  currency: string;
}

export interface NodeGateBlockerStatus {
  openQcNcrs: number;
  openHseNcrs: number;
  holdPointRfis: number;
  blockedMrs: number;
  activePermits: number;
  hasBlocker: boolean;
  blockerReasons: string[];
}

export interface ScheduleNodeV2 {
  id: string;
  projectId: string;
  code: string;
  title: string;
  parentCode?: string;
  level: number;
  isSummaryTask: boolean;
  cbsNodeId?: string;
  mappedBoqCodes?: string[];
  discipline?: string;
  disciplineTitle?: string;
  unit?: string;
  totalQuantity?: number;
  executedQuantity?: number;
  unitPrice?: number;
  allocatedAmount?: number;
  weightPercent: number;
  financialWeightPercent?: number;
  predecessorCodes?: string;
  baselineStartDate: string;
  baselineEndDate: string;
  actualStartDate?: string;
  actualEndDate?: string;
  durationDays: number;
  plannedProgress: number;
  actualProgress: number;
  earlyStartDate?: string;
  earlyFinishDate?: string;
  lateStartDate?: string;
  lateFinishDate?: string;
  totalFloatDays?: number;
  freeFloatDays?: number;
  isCriticalPath?: boolean;
  isNearCritical?: boolean;
  milestoneCondition?: string;
  requiresQcHoldGate?: boolean;
  qcGatePassed?: boolean;
  costCategory?: 'MATERIAL' | 'LABOR_SUBCONTRACTOR' | 'MACHINERY' | 'OVERHEAD_PETTY_CASH';
  status: PlanningActivity['status'];
  // Re-baseline & legal traceability
  originalBaselineStartDate?: string;
  originalBaselineEndDate?: string;
  originalDurationDays?: number;
  replanRevisionCount?: number;
  actualProgressAtReplan?: number;
  replanDate?: string;
  linkedVariationRef?: string;
  linkedEotRef?: string;
}

export type BaselineLegalTrigger =
  | 'INITIAL_CONTRACT'
  | 'ARTICLE_29_VARIATION'
  | 'ARTICLE_30_EOT'
  | 'MANUAL_SUPERVISOR_UNLOCK';

export interface ScheduleBaselineV2 {
  id: string;
  projectId: string;
  version: string;
  title: string;
  approvalDate: string;
  approvedBy?: string;
  legalTrigger: BaselineLegalTrigger;
  legalReferenceNumber?: string;
  approvedEotDaysApplied?: number;
  description?: string;
  totalBAC: number;
  status: 'DRAFT' | 'ACTIVE' | 'SUPERSEDED';
  isLocked: boolean;
  nodes: ScheduleNodeV2[];
  createdAt: string;
  createdById?: string;
}

export type ProgressCollectionMethod =
  | 'STATEMENT_METRE'
  | 'DAILY_REPORTS'
  | 'MANUAL_PERIODIC'
  | 'HYBRID_RECONCILED';

export type ProgressInputMode =
  | 'DELTA_PERCENT'
  | 'CUMULATIVE_PERCENT'
  | 'EXECUTED_QUANTITY';

export interface SnapshotNodeEntryV2 {
  nodeId: string;
  code: string;
  title: string;
  weightPercent: number;
  previousPlannedPercent: number;
  plannedPercent: number;
  previousActualPercent: number;
  actualPercent: number;
  deltaActualPercent: number;
  executedQuantity?: number;
  periodQuantity?: number;
  entryMode?: ProgressInputMode;
  sourceTag: 'STATEMENT' | 'DAILY_REPORT' | 'QC_GATE' | 'MANUAL' | 'RECONCILED';
  sourceRefLabel?: string;
  notes?: string;
}

export interface EvmSnapshotMetricsV2 {
  bac: number;
  pv: number;
  ev: number;
  ac: number;
  baseAC: number;
  statementsAC?: number;
  unbilledMaterialsAC?: number;
  unbilledMaterialsFeeAC?: number;
  contractorInternalMaterialsAC?: number;
  employerSuppliedInboundValue?: number;
  materialsInventoryValue?: number;
  adjustmentAmount: number;
  sv: number;
  cv: number;
  spi: number;
  cpi: number;
  eacStandard: number;
  eacCriticalRatio: number;
  eacRevised: number;
  vac: number;
  tcpi: number;
  directCostAC: number;
  managementFeeAC: number;
  gmpBurnRatePercent: number;
  forecastEndDate: string;
  scheduleVarianceDays: number;
  scheduleHealth: 'AHEAD' | 'ON_TRACK' | 'SLIGHT_DELAY' | 'CRITICAL_DELAY';
  costHealth: 'UNDER_BUDGET' | 'ON_BUDGET' | 'SLIGHT_OVER' | 'CRITICAL_OVER';
}

export interface PeriodSnapshotV2 {
  id: string;
  projectId: string;
  snapshotNumber: string;
  title: string;
  snapshotKind: 'PERIODIC_CONTROL' | 'REBASELINE_PROPOSAL';
  periodType: 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';
  progressMethod?: ProgressCollectionMethod;
  inputMode?: ProgressInputMode;
  appliedToLiveWbs?: boolean;
  dataDate: string;
  periodStartDate: string;
  periodEndDate: string;
  baselineVersion?: string;
  plannedPhysicalPercent: number;
  actualPhysicalPercent: number;
  variancePercent: number;
  plannedFinancialPercent: number;
  actualFinancialPercent: number;
  evm: EvmSnapshotMetricsV2;
  nodeEntries: SnapshotNodeEntryV2[];
  proposedNodes?: ScheduleNodeV2[];
  sourceSummary?: {
    syncedDailyReportsCount: number;
    approvedStatementsCount: number;
    openBlockersCount: number;
  };
  description?: string;
  delaysSummary?: string;
  correctiveActions?: string;
  legalTriggerRef?: string;
  recordedBy: string;
  recordedByRole?: string;
  createdAt: string;
  status: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
  isFinalFrozen?: boolean;
}

export type DelayEventCategoryV2 =
  | DelayClaimCategory
  | 'MATERIALS'
  | 'QC_HOLD'
  | 'HSE_STOP';

export interface DelayEventLogV2 {
  id: string;
  projectId: string;
  eventCode: string;
  title: string;
  activityId?: string;
  activityCode?: string;
  activityTitle?: string;
  startDate: string;
  endDate: string;
  grossDays: number;
  responsibility: DelayResponsibilityType;
  category: DelayEventCategoryV2;
  contractClauseRef: string;
  rootCause: string;
  correctiveAction?: string;
  sourceType: DelayEventSourceType;
  sourceRefId?: string;
  sourceLabel?: string;
  // TIA calculated metrics
  baselineTotalFloatDays?: number;
  consumedFloatDays?: number;
  criticalImpactDays?: number;
  isOnCriticalPath?: boolean;
  linkedClaimId?: string;
  createdAt: string;
  createdById?: string;
}

export interface TiaNodeImpactResult {
  nodeId: string;
  code: string;
  title: string;
  baselineEarlyFinish: string;
  impactedEarlyFinish: string;
  baselineTotalFloatDays: number;
  injectedDelayDays: number;
  criticalPushDays: number;
  becameCritical: boolean;
}

export interface TiaNetworkResult {
  dataDate: string;
  baselineNetworkFinishDate: string;
  impactedNetworkFinishDate: string;
  totalGrossDelayDays: number;
  unionCalendarDays: number;
  overlapCalendarDays: number;
  netCriticalPathEotDays: number;
  excusableCompensableDays: number;
  excusableNonCompensableDays: number;
  concurrentDays: number;
  nonExcusableDays: number;
  nodeImpacts: TiaNodeImpactResult[];
}

export interface AsPlannedVsAsBuiltRow {
  nodeId: string;
  code: string;
  title: string;
  baselineStart: string;
  baselineEnd: string;
  actualOrForecastStart: string;
  actualOrForecastEnd: string;
  baselineDurationDays: number;
  actualDurationDays: number;
  varianceDays: number;
  totalFloatDays: number;
  isCriticalPath: boolean;
  actualProgress: number;
}

export interface Circular5090CalculationItem {
  id: string;
  statementId?: string;
  statementNumber: string;
  statementAmount: number;
  approvedDueDate: string;
  actualPaymentDate: string;
  latePaymentDays: number;
  contractAmountBasis: number;
  justifiedDelayDays5090: number;
  financialCompensationAmount: number;
  description?: string;
}

export interface Circular54842IdleResourceItem {
  id: string;
  resourceKind: 'MACHINERY' | 'LABOR';
  resourceTitle: string;
  dateFrom: string;
  dateTo: string;
  daysOrHoursCount: number;
  unit: string;
  standbyRate: number;
  totalAmount: number;
  dailyReportRefs: string[];
}

export interface UnifiedClaimItemV2 {
  id: string;
  title: string;
  category: DelayClaimCategory | LossClaimCategory;
  startDate: string;
  endDate: string;
  grossDays: number;
  claimedDays: number;
  approvedDays?: number;
  responsibility?: DelayResponsibilityType;
  impactType?: 'CRITICAL_PATH' | 'NON_CRITICAL' | 'PARTIAL';
  sourceDelayEventId?: string;
  sourceType?: string;
  sourceRefId?: string;
  activityCode?: string;
  activityTitle?: string;
  contractClauseRef: string;
  rootCause: string;
  calculationBasis?: string;
  unit?: string;
  quantity?: number;
  unitRate?: number;
  totalClaimedAmount?: number;
  consultantApprovedAmount?: number;
  employerApprovedAmount?: number;
  description?: string;
}

export interface UnifiedClaimDossierV2 {
  id: string;
  projectId: string;
  claimKind: 'EOT_DELAY' | 'FINANCIAL_LOSS';
  claimNumber: string;
  title: string;
  periodTitle: string;
  claimDate: string;
  targetPeriodStart: string;
  targetPeriodEnd: string;
  preparedBy?: string;
  contractorName?: string;
  consultantName?: string;
  employerName?: string;
  sourceDelayEventIds: string[];
  linkedEotClaimId?: string;
  items: UnifiedClaimItemV2[];
  tiaAnalysis?: TiaNetworkResult;
  circular5090Items?: Circular5090CalculationItem[];
  circular54842Items?: Circular54842IdleResourceItem[];
  // Totals for EOT
  totalGrossDays: number;
  totalOverlapDays: number;
  totalNetJustifiedDays: number;
  totalCompensableDays: number;
  totalNonCompensableDays: number;
  requestedNewEndDate: string;
  // Totals for Financial Loss
  totalClaimedAmount: number;
  totalConsultantApprovedAmount?: number;
  totalEmployerApprovedAmount?: number;
  // Narratives
  introduction: string;
  legalBasisSummary?: string;
  calculationMethodology?: string;
  conclusion: string;
  // Bidirectional Contract Sync status
  contractSyncApplied?: boolean;
  syncedContractRevisionId?: string;
  syncedContractAt?: string;
  // Workflow
  status: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
  isFinalFrozen?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface ProjectControlWorkspaceV2 {
  version: 2;
  projectId: string;
  activeNodes: ScheduleNodeV2[];
  baselines: ScheduleBaselineV2[];
  snapshots: PeriodSnapshotV2[];
  delayEvents: DelayEventLogV2[];
  claims: UnifiedClaimDossierV2[];
  migratedFromLegacyAt?: string;
  lastUpdatedAt: string;
}
