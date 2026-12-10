import { Project } from '../types';
import {
  buildOfficialHseReportParts,
  computeHseWorkspace,
  HseReportConfig,
  HseReportKind,
  HseWorkspaceInput,
} from './hseReportTemplate';
import { triggerSynchronousPortalPrint } from './officialReportTemplate';

export type HseDocumentType =
  | 'PERMIT'
  | 'INCIDENT'
  | 'ENVIRONMENTAL'
  | 'PERIODIC'
  | 'PLAN'
  | 'NCR'
  | 'CERT'
  | 'COMPREHENSIVE';

const TYPE_TO_KIND: Record<HseDocumentType, HseReportKind> = {
  PERMIT: 'SINGLE_PERMIT',
  INCIDENT: 'SINGLE_INCIDENT',
  ENVIRONMENTAL: 'SINGLE_ENVIRONMENTAL',
  PERIODIC: 'SINGLE_PERIODIC',
  PLAN: 'SINGLE_PLAN',
  NCR: 'SINGLE_NCR',
  CERT: 'SINGLE_CERT',
  COMPREHENSIVE: 'EXECUTIVE_HSE_DOSSIER',
};

export function handlePrintOfficialHse(
  type: HseDocumentType,
  data: any,
  currentProject: Project | null | undefined,
): void {
  if (!data) return;

  const kind = TYPE_TO_KIND[type] || 'EXECUTIVE_HSE_DOSSIER';
  const isComp = kind === 'EXECUTIVE_HSE_DOSSIER';

  const permitsList = isComp && Array.isArray(data.permitsList) ? data.permitsList : type === 'PERMIT' ? [data] : [];
  const incidentsList = isComp && Array.isArray(data.incidentsList) ? data.incidentsList : type === 'INCIDENT' ? [data] : [];
  const envList = isComp && Array.isArray(data.environmentalList) ? data.environmentalList : type === 'ENVIRONMENTAL' ? [data] : [];
  const periodicList = type === 'PERIODIC' ? [data] : [];
  const planList = type === 'PLAN' ? [data] : [];
  const ncrList = type === 'NCR' ? [data] : [];
  const certList = type === 'CERT' ? [data] : [];

  const workspaceInput: HseWorkspaceInput = {
    allPermits: permitsList,
    filteredPermits: permitsList,
    allIncidents: incidentsList,
    filteredIncidents: incidentsList,
    allEnvironmental: envList,
    filteredEnvironmental: envList,
    allPeriodic: periodicList,
    filteredPeriodic: periodicList,
    allPlans: planList,
    filteredPlans: planList,
    allNcrs: ncrList,
    filteredNcrs: ncrList,
    allCerts: certList,
    filteredCerts: certList,
  };

  const config: HseReportConfig = {
    kind,
    orientation: isComp ? 'landscape' : 'portrait',
    scopeMode: 'ALL_PROJECT',
    workflowFilter: 'ALL',
    selectedPermitId: type === 'PERMIT' ? data.id : undefined,
    selectedIncidentId: type === 'INCIDENT' ? data.id : undefined,
    selectedEnvId: type === 'ENVIRONMENTAL' ? data.id : undefined,
    selectedPeriodicId: type === 'PERIODIC' ? data.id : undefined,
    selectedPlanId: type === 'PLAN' ? data.id : undefined,
    selectedNcrId: type === 'NCR' ? data.id : undefined,
    selectedCertId: type === 'CERT' ? data.id : undefined,
    includeChecklists: true,
    includeContractualImpact: true,
    includeWorkflowHistory: true,
    includeDigitalSignatures: true,
  };

  const computed = computeHseWorkspace(
    workspaceInput,
    config,
    currentProject || undefined,
  );
  const parts = buildOfficialHseReportParts(
    currentProject || undefined,
    computed,
    config,
  );

  triggerSynchronousPortalPrint(parts.portalCss, parts.bodyHtml, parts.title, parts.standaloneHtml, parts.docCode);
}
