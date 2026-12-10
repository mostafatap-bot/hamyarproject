import { Project } from '../types';
import { DccDocument, DccTransmittal } from '../types/dcc';
import { DccService } from './dccService';
import { buildOfficialDccReportParts, DccReportConfig, DccReportKind } from './dccReportTemplate';
import { OfficialPrintOrientation, triggerSynchronousPortalPrint } from './officialReportTemplate';

export type { DccReportKind };

export const dccPrintService = {
  printDocumentSheet(
    doc: DccDocument,
    project?: Project,
    options?: { orientation?: OfficialPrintOrientation; includeHistory?: boolean },
  ): void {
    if (!doc) return;
    const allDocs = [doc];
    const kpis = DccService.getKpis(allDocs, doc.projectId, []);
    const config: DccReportConfig = {
      kind: 'SINGLE_DOCUMENT',
      orientation: options?.orientation || 'portrait',
      scopeMode: 'ALL_VISIBLE',
      selectedDocId: doc.id,
      includeWorkflowHistory: options?.includeHistory !== false,
      includeAttachmentsList: true,
      includeDigitalSignatures: true,
    };
    const parts = buildOfficialDccReportParts({
      project,
      docs: allDocs,
      transmittals: [],
      kpis,
      config,
    });
    triggerSynchronousPortalPrint(parts.portalCss, parts.bodyHtml, parts.title, parts.standaloneHtml, parts.docCode);
  },

  printTransmittalSheet(
    trn: DccTransmittal,
    docs: DccDocument[],
    project?: Project,
    orientation: OfficialPrintOrientation = 'portrait',
  ): void {
    if (!trn) return;
    const kpis = DccService.getKpis(docs, trn.projectId, [trn]);
    const config: DccReportConfig = {
      kind: 'SINGLE_TRANSMITTAL',
      orientation,
      scopeMode: 'ALL_VISIBLE',
      selectedTransmittalId: trn.id,
      includeWorkflowHistory: false,
      includeAttachmentsList: true,
      includeDigitalSignatures: true,
    };
    const parts = buildOfficialDccReportParts({
      project,
      docs,
      transmittals: [trn],
      kpis,
      config,
    });
    triggerSynchronousPortalPrint(parts.portalCss, parts.bodyHtml, parts.title, parts.standaloneHtml, parts.docCode);
  },

  printRegisterReport(
    kind: Exclude<DccReportKind, 'SINGLE_DOCUMENT' | 'SINGLE_TRANSMITTAL'>,
    docs: DccDocument[],
    transmittals: DccTransmittal[],
    project?: Project,
    orientation: OfficialPrintOrientation = 'landscape',
    activeFiltersSummary?: string,
  ): void {
    const kpis = DccService.getKpis(docs, project?.id, transmittals);
    const config: DccReportConfig = {
      kind,
      orientation,
      scopeMode: activeFiltersSummary ? 'ACTIVE_FILTERS' : 'ALL_VISIBLE',
      includeWorkflowHistory: false,
      includeAttachmentsList: false,
      includeDigitalSignatures: true,
      activeFiltersSummary,
    };
    const parts = buildOfficialDccReportParts({
      project,
      docs,
      transmittals,
      kpis,
      config,
    });
    triggerSynchronousPortalPrint(parts.portalCss, parts.bodyHtml, parts.title, parts.standaloneHtml, parts.docCode);
  },
};
