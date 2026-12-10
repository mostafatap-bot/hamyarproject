import {
  DelayClaim,
  LossClaim,
  PeriodicComparisonItem,
  PlanningActivity,
  PlanningDelayLog,
  PlanningProgressReport,
  Project,
} from '../types';
import {
  OfficialEstimateReportParts,
  triggerSynchronousPortalPrint,
} from './officialReportTemplate';
import {
  PlanningReportConfig,
  PlanningWorkspaceInput,
  buildOfficialPlanningReportParts,
  computePlanningWorkspace,
} from './planningReportTemplate';

interface PrintPeriodicReportParams {
  item: PeriodicComparisonItem;
  project?: Project | null;
  activities?: PlanningActivity[];
  currentUser?: any;
}

interface PrintOverallReportParams {
  comparisonItems?: PeriodicComparisonItem[];
  project?: Project | null;
  activities?: PlanningActivity[];
  currentUser?: any;
}

interface PrintProgressReportParams {
  report: PlanningProgressReport;
  project?: Project | null;
  activities?: PlanningActivity[];
}

interface PrintDelayClaimParams {
  claim: DelayClaim;
  project?: Project | null;
}

interface PrintLossClaimParams {
  claim: LossClaim;
  project?: Project | null;
}

interface PrintDelayLogsParams {
  delayLogs: PlanningDelayLog[];
  project?: Project | null;
  activities?: PlanningActivity[];
}

function dispatchOfficialPrint(parts: OfficialEstimateReportParts): void {
  triggerSynchronousPortalPrint(parts.portalCss, parts.bodyHtml, parts.title, parts.standaloneHtml, parts.docCode);
}

const buildEmptyWorkspace = (
  overrides: Partial<PlanningWorkspaceInput>,
): PlanningWorkspaceInput => ({
  activities: overrides.activities || [],
  comparisonItems: overrides.comparisonItems || [],
  progressReports: overrides.progressReports || [],
  delayLogs: overrides.delayLogs || [],
  delayClaims: overrides.delayClaims || [],
  lossClaims: overrides.lossClaims || [],
  ...overrides,
});

export const PlanningPrintService = {
  buildParts: (
    project: Project | null | undefined,
    workspaceInput: PlanningWorkspaceInput,
    config: PlanningReportConfig,
  ): OfficialEstimateReportParts => {
    const proj = project || undefined;
    const computed = computePlanningWorkspace(workspaceInput, config, proj);
    return buildOfficialPlanningReportParts(proj, computed, config);
  },

  printOfficialPeriodicReport: ({
    item,
    project,
    activities = [],
  }: PrintPeriodicReportParams) => {
    if (!item) return;
    const config: PlanningReportConfig = {
      kind: 'PERIODIC_COMPARISON',
      orientation: 'landscape',
      scopeMode: 'ALL_PROJECT',
      workflowFilter: 'ALL',
      selectedComparisonId: item.id,
      includeWbsTable: true,
      includeWorkflowHistory: false,
      includeDigitalSignatures: true,
    };
    const parts = PlanningPrintService.buildParts(
      project,
      buildEmptyWorkspace({
        activities,
        comparisonItems: [item],
        directComparisonItem: item,
      }),
      config,
    );
    dispatchOfficialPrint(parts);
  },

  printOfficialOverallStatusReport: ({
    comparisonItems = [],
    project,
    activities = [],
  }: PrintOverallReportParams) => {
    const config: PlanningReportConfig = {
      kind: 'OVERALL_STATUS',
      orientation: 'landscape',
      scopeMode: 'ALL_PROJECT',
      workflowFilter: 'ALL',
      includeWbsTable: true,
      includePeriodicHistory: true,
      includeEvmFinancials: true,
      includeDigitalSignatures: true,
    };
    const parts = PlanningPrintService.buildParts(
      project,
      buildEmptyWorkspace({
        activities,
        comparisonItems,
      }),
      config,
    );
    dispatchOfficialPrint(parts);
  },

  printOfficialProgressReport: ({
    report,
    project,
    activities = [],
  }: PrintProgressReportParams) => {
    if (!report) return;
    const config: PlanningReportConfig = {
      kind: 'PROGRESS_REPORT',
      orientation: 'portrait',
      scopeMode: 'ALL_PROJECT',
      workflowFilter: 'ALL',
      selectedProgressReportId: report.id,
      includeWorkflowHistory: true,
      includeDigitalSignatures: true,
    };
    const parts = PlanningPrintService.buildParts(
      project,
      buildEmptyWorkspace({
        activities,
        progressReports: [report],
        directProgressReport: report,
      }),
      config,
    );
    dispatchOfficialPrint(parts);
  },

  printOfficialDelayClaim: ({ claim, project }: PrintDelayClaimParams) => {
    if (!claim) return;
    const config: PlanningReportConfig = {
      kind: 'SINGLE_DELAY_CLAIM',
      orientation: 'portrait',
      scopeMode: 'ALL_PROJECT',
      workflowFilter: 'ALL',
      selectedDelayClaimId: claim.id,
      includeWorkflowHistory: false,
      includeDigitalSignatures: true,
    };
    const parts = PlanningPrintService.buildParts(
      project,
      buildEmptyWorkspace({
        delayClaims: [claim],
        directDelayClaim: claim,
      }),
      config,
    );
    dispatchOfficialPrint(parts);
  },

  printOfficialLossClaim: ({ claim, project }: PrintLossClaimParams) => {
    if (!claim) return;
    const config: PlanningReportConfig = {
      kind: 'SINGLE_LOSS_CLAIM',
      orientation: 'landscape',
      scopeMode: 'ALL_PROJECT',
      workflowFilter: 'ALL',
      selectedLossClaimId: claim.id,
      includeWorkflowHistory: false,
      includeDigitalSignatures: true,
    };
    const parts = PlanningPrintService.buildParts(
      project,
      buildEmptyWorkspace({
        lossClaims: [claim],
        directLossClaim: claim,
      }),
      config,
    );
    dispatchOfficialPrint(parts);
  },

  printOfficialDelayLogs: ({
    delayLogs,
    project,
    activities = [],
  }: PrintDelayLogsParams) => {
    const config: PlanningReportConfig = {
      kind: 'DELAY_LOGS_REGISTER',
      orientation: 'landscape',
      scopeMode: 'ALL_PROJECT',
      workflowFilter: 'ALL',
      includeDigitalSignatures: true,
    };
    const parts = PlanningPrintService.buildParts(
      project,
      buildEmptyWorkspace({
        activities,
        delayLogs,
      }),
      config,
    );
    dispatchOfficialPrint(parts);
  },
};
