import { WorkflowStatus, WorkflowEvent, Project } from '../../../types';
import { buildMeetingMinuteReportParts } from '../../../services/dccOriginPrintDispatcher';
import {
  downloadOfficialReportPdf,
  triggerSynchronousNativePrint,
} from '../../../services/officialPdfExportService';

export type MeetingPartiesStructure = 
  | 'TRIPARTITE' 
  | 'BIPARTITE_EMPLOYER_CONTRACTOR' 
  | 'BIPARTITE_CONSULTANT_CONTRACTOR' 
  | 'BIPARTITE_EMPLOYER_CONSULTANT';

export interface MeetingDecisionItem {
  id?: string;
  itemNumber?: number;
  description: string;
  actionParty: string;
  actionPartyOrgType?: 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER' | 'OTHER';
  deadline?: string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status?: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'OVERDUE' | 'CANCELLED';
  progress?: number;
  notes?: string;
}

export interface MeetingAttendeeItem {
  id?: string;
  userId?: string;
  personnelId?: string;
  name: string;
  organization?: string;
  orgType?: 'EMPLOYER' | 'CONSULTANT' | 'CONTRACTOR' | 'SUB_CONTRACTOR' | 'GUEST';
  role?: string;
  attendanceStatus?: 'PRESENT' | 'EXCUSED' | 'ABSENT';
  isManagerOrSupervisor?: boolean;
  requiresSignature?: boolean;
  isManualGuest?: boolean;
  signature?: string;
  signed?: boolean;
  signedAt?: string;
  comment?: string;
}

export interface ManagerSignatureInfo {
  userId?: string;
  name?: string;
  jobTitle?: string;
  signed: boolean;
  signedAt?: string;
  signature?: string;
  comment?: string;
}

export interface OrgManagerSignatures {
  workshopManager?: ManagerSignatureInfo;
  projectManager?: ManagerSignatureInfo;
}

export interface MeetingOrgSignatures {
  contractor?: OrgManagerSignatures;
  consultant?: OrgManagerSignatures;
  employer?: OrgManagerSignatures;
}

export interface PrintableMeetingData {
  id: string;
  projectId: string;
  minuteNumber?: string;
  title: string;
  meetingType?: string;
  partiesStructure?: MeetingPartiesStructure;
  date: string;
  time?: string;
  location: string;
  chairperson?: string;
  secretary?: string;
  agenda?: string[];
  decisions: string[];
  structuredDecisions?: MeetingDecisionItem[];
  attendees: string[];
  attendeeList?: MeetingAttendeeItem[];
  absentees?: string[];
  nextMeetingDate?: string;
  nextMeetingLocation?: string;
  nextMeetingAgenda?: string;
  nextMeetingAgendas?: string[];
  recordedBy?: string;
  notes?: string;
  status: WorkflowStatus;
  workflowHistory?: WorkflowEvent[];
  isFinalFrozen?: boolean;
  frozenAt?: string;
  unfrozenAt?: string;
  unfreezeReason?: string;
  unfrozenBy?: string;
  orgSignatures?: MeetingOrgSignatures;
  approvals?: {
    employerApproved: boolean;
    consultantApproved: boolean;
    contractorApproved: boolean;
  };
  approvalComments?: {
    employerComment?: string;
    consultantComment?: string;
    contractorComment?: string;
    contractorApproved?: boolean;
  };
}

export const printMeetingMinutes = (
  meeting: PrintableMeetingData,
  activeProject?: Project | any,
) => {
  const parts = buildMeetingMinuteReportParts(meeting, activeProject, 'portrait', true);
  triggerSynchronousNativePrint({
    title: parts.title,
    docCode: parts.docCode,
    portalCss: parts.portalCss,
    bodyHtml: parts.bodyHtml,
    standaloneHtml: parts.standaloneHtml,
    orientation: 'portrait',
  });
};

export const downloadMeetingMinutePdf = async (
  meeting: PrintableMeetingData,
  activeProject?: Project | any,
): Promise<boolean> => {
  const parts = buildMeetingMinuteReportParts(meeting, activeProject, 'portrait', true);
  return downloadOfficialReportPdf({
    title: parts.title,
    docCode: parts.docCode,
    portalCss: parts.portalCss,
    bodyHtml: parts.bodyHtml,
    standaloneHtml: parts.standaloneHtml,
    orientation: 'portrait',
  });
};


