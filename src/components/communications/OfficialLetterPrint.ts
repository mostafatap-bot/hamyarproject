import { OfficialLetter, Project } from '../../../types';
import { buildOfficialLetterReportParts } from '../../../services/dccOriginPrintDispatcher';
import {
  downloadOfficialReportPdf,
  triggerSynchronousNativePrint,
} from '../../../services/officialPdfExportService';

export const printOfficialLetter = (letter: OfficialLetter, project?: Project) => {
  const parts = buildOfficialLetterReportParts(letter, project, 'portrait', true);
  triggerSynchronousNativePrint({
    title: parts.title,
    docCode: parts.docCode,
    portalCss: parts.portalCss,
    bodyHtml: parts.bodyHtml,
    standaloneHtml: parts.standaloneHtml,
    orientation: 'portrait',
  });
};

export const downloadOfficialLetterPdf = async (
  letter: OfficialLetter,
  project?: Project,
): Promise<boolean> => {
  const parts = buildOfficialLetterReportParts(letter, project, 'portrait', true);
  return downloadOfficialReportPdf({
    title: parts.title,
    docCode: parts.docCode,
    portalCss: parts.portalCss,
    bodyHtml: parts.bodyHtml,
    standaloneHtml: parts.standaloneHtml,
    orientation: 'portrait',
  });
};


