import { WorkflowStatus, WorkflowAction, WorkflowEvent, ProjectMinute, Statement, FreezeVariationRequest, EstimateItem, WorkPermit, VariationOrder, MrsRecord, MivRecord, AdjustmentRecord, DailyReport, PlanningProgressReport, DelayClaim, LossClaim, OfficialLetter } from '../types';
import type { QCInspection, NonConformanceReport, QCLabTest } from '../src/types/qc';
import { SystemUser, OrganizationType, ModuleId, Organization } from '../systemAdminTypes';
import { NotificationService } from './notificationService';
import { SystemAdminService } from './systemAdminService';
import { HRService } from './hrService';
import { formatUserDisplay, formatUserDisplayFormal, resolveFullUserIdentity, formatSignatureDate } from '../src/utils/userFormatter';
import { DccService } from './dccService';

const safeRandomUUID = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

type WorkflowItem = ProjectMinute | Statement | EstimateItem | WorkPermit | VariationOrder | MrsRecord | MivRecord | AdjustmentRecord | DailyReport | QCInspection | NonConformanceReport | QCLabTest | PlanningProgressReport | DelayClaim | LossClaim | OfficialLetter | Record<string, any>;

export interface WorkflowCustodyInfo {
  status: WorkflowStatus;
  statusLabel: string;
  currentOrgId?: string;
  currentOrgName: string;
  currentOrgType?: OrganizationType;
  assigneeId?: string;
  assigneeName: string;
  isInUserOrg: boolean;
  isAssignedToMe: boolean;
  isLockedForSender: boolean;
  isFinalFrozen: boolean;
  canAct: boolean;
  custodyBadgeText: string;
  lockReasonText?: string;
  badgeTone: 'emerald' | 'amber' | 'indigo' | 'purple' | 'slate' | 'rose';
}

export interface WorkflowRecipientResolution {
  users: SystemUser[];
  targetOrg?: Organization;
  targetOrgId?: string;
  defaultAssigneeId: string;
  isInterOrg: boolean;
  requiresAssignee: boolean;
  allowTwoModeApprove: boolean;
}

const normPersianRoleText = (str?: string): string =>
  String(str || '')
    .replace(/ك/g, 'ک')
    .replace(/ي/g, 'ی')
    .trim();

const matchesPersianRole = (str: string | undefined, roleName: string): boolean => {
  if (!str) return false;
  return normPersianRoleText(str).includes(normPersianRoleText(roleName));
};

export const WorkflowService = {
  // Standardized role checks across all workflow methods
  getUserRoleFlags: (user?: SystemUser | null) => {
    if (!user) {
      return {
        isSystemAdmin: false,
        isOrgManager: false,
        isPM: false,
        isWorkshopManager: false,
        isUnitSupervisor: false,
        isSupervisor: false,
        isExpert: false,
        isPMOrWorkshopManager: false,
        isAuthority: false,
      };
    }
    const isSystemAdmin = user.role === 'SYSTEM_ADMIN';
    const isOrgManager = user.role === 'ORG_MANAGER' || user.role === 'ORG_ADMIN';
    const t = normPersianRoleText(user.jobTitle);
    const l = normPersianRoleText(user.jobLevel);

    const isPM =
      matchesPersianRole(t, 'مدیر پروژه') ||
      matchesPersianRole(l, 'مدیر پروژه') ||
      matchesPersianRole(t, 'مدیر طرح') ||
      matchesPersianRole(l, 'مدیر طرح') ||
      matchesPersianRole(t, 'نماینده') ||
      matchesPersianRole(l, 'نماینده') ||
      matchesPersianRole(t, 'مجری') ||
      matchesPersianRole(l, 'مجری') ||
      isOrgManager ||
      user.role === 'ORG_ADMIN';

    const isWorkshopManager =
      matchesPersianRole(t, 'سرپرست کارگاه') ||
      matchesPersianRole(l, 'سرپرست کارگاه') ||
      matchesPersianRole(t, 'سرپرست نظارت') ||
      matchesPersianRole(l, 'سرپرست نظارت') ||
      matchesPersianRole(t, 'رئیس کارگاه') ||
      matchesPersianRole(l, 'رئیس کارگاه') ||
      matchesPersianRole(t, 'مدیر کارگاه') ||
      matchesPersianRole(l, 'مدیر کارگاه') ||
      matchesPersianRole(t, 'ناظر مقیم') ||
      matchesPersianRole(l, 'ناظر مقیم') ||
      user.role === 'ORG_MANAGER';

    const isUnitSupervisor =
      matchesPersianRole(t, 'سرپرست واحد') ||
      matchesPersianRole(l, 'سرپرست واحد') ||
      matchesPersianRole(t, 'سرپرست دفتر') ||
      matchesPersianRole(l, 'سرپرست دفتر');

    const isSupervisor =
      isWorkshopManager ||
      isUnitSupervisor ||
      matchesPersianRole(t, 'سرپرست') ||
      matchesPersianRole(l, 'سرپرست');

    const isExpert =
      matchesPersianRole(t, 'کارشناس') ||
      matchesPersianRole(l, 'کارشناس');

    const isPMOrWorkshopManager = isSystemAdmin || isPM || isWorkshopManager || isOrgManager;
    const isAuthority = isPMOrWorkshopManager || isUnitSupervisor || isSupervisor;

    return {
      isSystemAdmin,
      isOrgManager,
      isPM,
      isWorkshopManager,
      isUnitSupervisor,
      isSupervisor,
      isExpert,
      isPMOrWorkshopManager,
      isAuthority,
    };
  },

  // Deterministic document classification replacing fragile duck-typing
  resolveDocumentProfile: (item: WorkflowItem | null | undefined) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, any>;
    const rawMod = String(obj.module || '').toUpperCase();

    const isHseNcr =
      'ncrNumber' in obj &&
      (String(obj.ncrNumber || '').startsWith('HSE-') ||
        String(obj.ncrNumber || '').startsWith('SWO-') ||
        'stopWorkOrderIssued' in obj ||
        rawMod === 'HSE');

    const isHse =
      isHseNcr ||
      'permitType' in obj ||
      'incidentType' in obj ||
      'hseReportType' in obj ||
      'environmentalAspect' in obj ||
      'aspect' in obj ||
      'kpiStats' in obj ||
      'hsePlanSection' in obj ||
      'hsePolicy' in obj ||
      'policyStatement' in obj ||
      'certType' in obj ||
      rawMod === 'HSE' ||
      'permitNumber' in obj ||
      'incidentNumber' in obj ||
      ('planNumber' in obj && !('periodType' in obj)) ||
      String(obj.reportNumber || '').startsWith('HSE-');

    const isPlanning =
      'snapshotNumber' in obj ||
      'snapshotKind' in obj ||
      'plannedPhysicalPercent' in obj ||
      'claimKind' in obj ||
      'plannedPhysicalProgress' in obj ||
      'totalNetJustifiedDays' in obj ||
      'reportingPeriod' in obj ||
      'totalWeightedPlannedProgress' in obj ||
      'activityEntries' in obj ||
      ('periodType' in obj && 'planNumber' in obj) ||
      rawMod === 'PLANNING' ||
      rawMod === 'PLANNING_REPORTS' ||
      rawMod === 'DELAY_CLAIMS' ||
      rawMod === 'LOSS_CLAIMS';

    const isExecution = 'reportNumber' in obj && !isHse && !isPlanning;
    const isMeetingMinute = ('attendees' in obj || 'decisions' in obj || 'recordedBy' in obj) && !isPlanning;
    const isLetter = 'scope' in obj || 'letterNumber' in obj || 'receiverOrgId' in obj || 'letterType' in obj;
    const isDrawing = 'drawingNumber' in obj || rawMod === 'DRAWINGS';
    const isTechWorkPermit = 'contractorDcc' in obj || rawMod === 'PERMITS';
    const isQC = !isHseNcr && ('rfiNumber' in obj || 'ncrNumber' in obj || 'testNumber' in obj);
    const isEstimate = 'unitPrice' in obj && 'quantity' in obj;
    const isStatement = ('startDate' in obj || 'values' in obj) && !isPlanning && !isHse;
    const isAdjustment = 'periods' in obj;
    const isMaterials =
      'entryDate' in obj ||
      'requestedBy' in obj ||
      'returnedBy' in obj ||
      'countManager' in obj ||
      rawMod === 'MATERIALS';
    const isVariation = 'items' in obj && !isMaterials && !isStatement;
    const isTechMinute =
      !isTechWorkPermit &&
      !isQC &&
      !isHse &&
      !isExecution &&
      !isPlanning &&
      !isLetter &&
      !isMeetingMinute &&
      !isDrawing &&
      !isEstimate &&
      !isStatement &&
      !isAdjustment &&
      !isMaterials &&
      !isVariation &&
      ('number' in obj || 'cbsBasisMode' in obj || 'location' in obj);

    let moduleId = ModuleId.TECHNICAL_OFFICE;
    if (isExecution) {
      moduleId = ModuleId.EXECUTION;
    } else if (isPlanning) {
      moduleId = ModuleId.PLANNING;
    } else if (isMeetingMinute || isLetter) {
      moduleId = ModuleId.COMMUNICATIONS;
    } else if (isStatement) {
      moduleId = ModuleId.CBS_STATEMENTS;
    } else if (isQC) {
      moduleId = ModuleId.QUALITY_CONTROL;
    } else if (isHse) {
      moduleId = ModuleId.HSE;
    }

    return {
      isHseNcr,
      isHse,
      isPlanning,
      isExecution,
      isMeetingMinute,
      isTechMinute,
      isLetter,
      isDrawing,
      isTechWorkPermit,
      isQC,
      isEstimate,
      isStatement,
      isAdjustment,
      isMaterials,
      isVariation,
      moduleId,
    };
  },

  // Determines whether a document has reached a finalized/approved state
  isDocumentFinalized: (item: any): boolean => {
    if (!item) return false;
    if (Boolean(item.isFinalFrozen)) return true;

    const profile = WorkflowService.resolveDocumentProfile(item);
    const rawCandidates = [
      item.workflowStatus,
      item.status,
      WorkflowService.getStatus(item),
    ]
      .filter(Boolean)
      .map((s) => String(s).trim().toUpperCase());

    if (profile.isTechWorkPermit && rawCandidates.includes('APPROVED_BY_CONSULTANT')) {
      return true;
    }

    const FINAL_STATUSES = new Set([
      'APPROVED_BY_EMPLOYER',
      'APPROVED_FINAL',
      'FINAL_APPROVED',
      'APPROVED',
      'FINALIZED',
      'PAID',
      'CLOSED',
      'VERIFIED',
      'PASSED',
    ]);

    return rawCandidates.some((st) => FINAL_STATUSES.has(st));
  },

  // Unified visibility rule across modules:
  // Ensures any user (including newly created organization users) with project access sees:
  // 1) All finalized/approved project documents
  // 2) All documents registered/owned by their organization or currently in their organization's court
  // 3) All documents officially transmitted to or involving their organization in workflow status/history
  // 4) All documents directly involving them (creator, assignee, or history participant)
  isDocumentVisibleToUser: (
    item: any,
    user?: SystemUser | null,
    options?: { projectId?: string; includeArchived?: boolean },
  ): boolean => {
    if (!item || !user) return false;
    if (!options?.includeArchived && item.isArchived) return false;
    if (user.role === 'SYSTEM_ADMIN') return true;

    const effectiveProjectId = String(options?.projectId || item.projectId || '').trim();
    if (effectiveProjectId && effectiveProjectId !== 'ALL') {
      if (!SystemAdminService.canUserAccessProject(effectiveProjectId, user)) {
        return false;
      }
    }

    // 1. All finalized/approved documents are visible to every user with access to the project
    if (WorkflowService.isDocumentFinalized(item)) {
      return true;
    }

    const userId = String(user.id || '');
    const uOrgId = String(user.orgId || '');
    const userOrgType = uOrgId ? SystemAdminService.getOrganization(uOrgId)?.type : undefined;

    // 2. Direct personal involvement (creator or assignee)
    if (item.createdById && String(item.createdById) === userId) return true;
    if (item.assigneeId) {
      const assignees = String(item.assigneeId)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (assignees.includes(userId)) return true;
    }

    // 3. Organization ownership or active court (registered by or currently in user's organization)
    if (uOrgId) {
      if (item.ownerOrgId && String(item.ownerOrgId) === uOrgId) return true;
      if (item.currentOrgId && String(item.currentOrgId) === uOrgId) return true;
      if (item.senderOrgId && String(item.senderOrgId) === uOrgId) return true;
      if (item.receiverOrgId && String(item.receiverOrgId) === uOrgId) return true;

      // Placeholder org IDs ('org-contractor', 'org-consultant', 'org-employer')
      const ownerLower = String(item.ownerOrgId || '').toLowerCase();
      const currentLower = String(item.currentOrgId || '').toLowerCase();
      const creatorLower = String(item.createdById || '').toLowerCase();
      if (
        userOrgType === OrganizationType.CONTRACTOR &&
        (ownerLower === 'org-contractor' ||
          currentLower === 'org-contractor' ||
          creatorLower.includes('contractor'))
      ) {
        return true;
      }
      if (
        userOrgType === OrganizationType.CONSULTANT &&
        (ownerLower === 'org-consultant' ||
          currentLower === 'org-consultant' ||
          creatorLower.includes('consultant'))
      ) {
        return true;
      }
      if (
        userOrgType === OrganizationType.EMPLOYER &&
        (ownerLower === 'org-employer' ||
          currentLower === 'org-employer' ||
          creatorLower.includes('employer'))
      ) {
        return true;
      }

      // If creator belongs to the same organization as the viewing user
      if (item.createdById) {
        const allUsers = SystemAdminService.getUsers();
        const creatorUser = allUsers.find((u) => String(u.id) === String(item.createdById));
        if (creatorUser?.orgId && String(creatorUser.orgId) === uOrgId) return true;
      }
    }

    // 4. Current workflow status reached user's organization tier
    const statusUpper = String(WorkflowService.getStatus(item) || item.workflowStatus || item.status || '')
      .trim()
      .toUpperCase();

    if (userOrgType === OrganizationType.CONSULTANT) {
      if (
        statusUpper === 'SENT_TO_CONSULTANT' ||
        statusUpper === 'IN_CONSULTANT_REVIEW' ||
        statusUpper === 'APPROVED_BY_CONSULTANT' ||
        statusUpper === 'SENT_TO_EMPLOYER' ||
        statusUpper === 'IN_EMPLOYER_REVIEW' ||
        statusUpper === 'APPROVED_BY_EMPLOYER' ||
        statusUpper === 'APPROVED_FINAL'
      ) {
        return true;
      }
      // If a contractor-owned document has been returned to the contractor (REJECTED) or is back in contractor court,
      // remove it from the Consultant user's cartable until the contractor re-submits it to Consultant.
      if (
        statusUpper === 'REJECTED' ||
        statusUpper === 'DRAFT' ||
        statusUpper === 'IN_REVIEW' ||
        statusUpper === 'APPROVED_INTERNAL'
      ) {
        return false;
      }
    } else if (userOrgType === OrganizationType.EMPLOYER) {
      if (
        statusUpper === 'SENT_TO_EMPLOYER' ||
        statusUpper === 'IN_EMPLOYER_REVIEW' ||
        statusUpper === 'APPROVED_BY_EMPLOYER' ||
        statusUpper === 'APPROVED_FINAL'
      ) {
        return true;
      }
    } else if (userOrgType === OrganizationType.CONTRACTOR) {
      if (
        statusUpper === 'APPROVED_BY_EMPLOYER' ||
        statusUpper === 'APPROVED_FINAL' ||
        (!item.ownerOrgId &&
          (statusUpper === 'DRAFT' ||
            statusUpper === 'IN_REVIEW' ||
            statusUpper === 'APPROVED_INTERNAL' ||
            statusUpper === 'REJECTED'))
      ) {
        return true;
      }
    }

    // 5. Workflow history involves this user or this user's organization
    const history: any[] = Array.isArray(item.workflowHistory) ? item.workflowHistory : [];
    for (const ev of history) {
      if (!ev) continue;
      if (ev.actorUserId && String(ev.actorUserId) === userId) return true;
      if (
        ev.assigneeUserId &&
        String(ev.assigneeUserId)
          .split(',')
          .map((s) => s.trim())
          .includes(userId)
      ) {
        return true;
      }
      if (uOrgId) {
        if (ev.actorOrgId && String(ev.actorOrgId) === uOrgId) return true;
        if (ev.assigneeOrgId && String(ev.assigneeOrgId) === uOrgId) return true;
      }

      const act = String(ev.action || '').toUpperCase();
      const toSt = String(ev.toStatus || '').toUpperCase();
      if (userOrgType === OrganizationType.CONSULTANT) {
        if (
          act === 'SEND_TO_CONSULTANT' ||
          act === 'RETURN_TO_CONSULTANT' ||
          act === 'SEND_TO_EMPLOYER' ||
          act === 'FINAL_APPROVE' ||
          toSt === 'SENT_TO_CONSULTANT' ||
          toSt === 'IN_CONSULTANT_REVIEW' ||
          toSt === 'APPROVED_BY_CONSULTANT' ||
          toSt === 'SENT_TO_EMPLOYER' ||
          toSt === 'IN_EMPLOYER_REVIEW' ||
          toSt === 'APPROVED_BY_EMPLOYER' ||
          toSt === 'APPROVED_FINAL'
        ) {
          return true;
        }
      } else if (userOrgType === OrganizationType.EMPLOYER) {
        if (
          act === 'SEND_TO_EMPLOYER' ||
          act === 'FINAL_APPROVE' ||
          act === 'RETURN_TO_CONSULTANT' ||
          toSt === 'SENT_TO_EMPLOYER' ||
          toSt === 'IN_EMPLOYER_REVIEW' ||
          toSt === 'APPROVED_BY_EMPLOYER' ||
          toSt === 'APPROVED_FINAL'
        ) {
          return true;
        }
      } else if (userOrgType === OrganizationType.CONTRACTOR) {
        if (
          act === 'SEND_TO_CONTRACTOR' ||
          act === 'RETURN_TO_CONTRACTOR' ||
          act === 'FINAL_APPROVE' ||
          toSt === 'APPROVED_BY_EMPLOYER' ||
          toSt === 'APPROVED_FINAL'
        ) {
          return true;
        }
      }
    }

    // 6. Legacy items without org/user metadata remain visible to project members
    if (
      !item.ownerOrgId &&
      !item.currentOrgId &&
      !item.createdById &&
      !item.assigneeId &&
      history.length === 0
    ) {
      return true;
    }

    return false;
  },

  // Project-aware resolution of the target organization for any workflow action
  resolveTargetOrgForAction: (
    item: WorkflowItem | null | undefined,
    action: WorkflowAction,
    actor?: SystemUser | null,
    explicitProjectId?: string,
  ): Organization | undefined => {
    const orgs = SystemAdminService.getOrganizations();
    const projectId = String(
      explicitProjectId ||
        (item as any)?.projectId ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('hamyar_selected_project_id') : '') ||
        '',
    ).trim();

    let projectObj: any = undefined;
    try {
      const allProjects = DccService.getProjects();
      if (projectId && projectId !== 'ALL') {
        projectObj = allProjects.find((p) => String(p.id) === projectId);
      }
      if (!projectObj && allProjects.length > 0) {
        projectObj = allProjects[0];
      }
    } catch {}

    const participating = SystemAdminService.resolveProjectParticipatingOrgs(
      projectObj || (projectId && projectId !== 'ALL' ? { id: projectId } : {}),
    );

    if (action === 'SEND_TO_CONSULTANT' || action === 'RETURN_TO_CONSULTANT') {
      if ((item as any)?.receiverOrgId && ('letterNumber' in (item || {}) || 'scope' in (item || {}))) {
        const letterTarget = orgs.find((o) => o.id === (item as any).receiverOrgId);
        if (letterTarget && letterTarget.type === OrganizationType.CONSULTANT) return letterTarget;
      }
      return (
        participating.consultantOrg ||
        orgs.find((o) => o.type === OrganizationType.CONSULTANT)
      );
    }

    if (action === 'SEND_TO_EMPLOYER') {
      if ((item as any)?.receiverOrgId && ('letterNumber' in (item || {}) || 'scope' in (item || {}))) {
        const letterTarget = orgs.find((o) => o.id === (item as any).receiverOrgId);
        if (letterTarget && letterTarget.type === OrganizationType.EMPLOYER) return letterTarget;
      }
      return (
        participating.employerOrg ||
        orgs.find((o) => o.type === OrganizationType.EMPLOYER)
      );
    }

    if (action === 'RETURN_TO_CONTRACTOR' || action === 'SEND_TO_CONTRACTOR') {
      const rawOwnerOrgId = String((item as any)?.ownerOrgId || '').trim();
      if (rawOwnerOrgId && rawOwnerOrgId !== 'org-contractor') {
        const ownerOrg = orgs.find((o) => o.id === rawOwnerOrgId);
        if (ownerOrg && ownerOrg.type === OrganizationType.CONTRACTOR) {
          return ownerOrg;
        }
      }
      return (
        participating.contractorOrg ||
        (rawOwnerOrgId ? orgs.find((o) => o.id === rawOwnerOrgId) : undefined) ||
        orgs.find((o) => o.type === OrganizationType.CONTRACTOR)
      );
    }

    // Intra-organizational actions stay in the document's current org or actor's org
    const currentOrgId = (item as any)?.currentOrgId || actor?.orgId || (item as any)?.ownerOrgId;
    return currentOrgId ? orgs.find((o) => o.id === currentOrgId) : undefined;
  },

  // Centralized project-aware recipient list & smart default assignee resolver
  getEligibleRecipientsForAction: (
    item: WorkflowItem | null | undefined,
    action: WorkflowAction,
    actor: SystemUser | null | undefined,
    explicitProjectId?: string,
  ): WorkflowRecipientResolution => {
    const isInterOrg = [
      'SEND_TO_CONSULTANT',
      'SEND_TO_EMPLOYER',
      'SEND_TO_CONTRACTOR',
      'RETURN_TO_CONTRACTOR',
      'RETURN_TO_CONSULTANT',
    ].includes(action);

    const roleFlags = WorkflowService.getUserRoleFlags(actor);
    const targetOrg = WorkflowService.resolveTargetOrgForAction(item, action, actor, explicitProjectId);
    const targetOrgId = targetOrg?.id || actor?.orgId;
    const projectId = String(
      explicitProjectId ||
        (item as any)?.projectId ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('hamyar_selected_project_id') : '') ||
        '',
    ).trim();

    const allActiveUsers = SystemAdminService.getUsers().filter((u) => u.isActive !== false);

    // Filter to target organization
    let orgPool = targetOrgId
      ? allActiveUsers.filter((u) => u.orgId === targetOrgId)
      : allActiveUsers;

    // Filter by project access (with fallback if none explicitly mapped)
    if (projectId && projectId !== 'ALL') {
      const projectFiltered = orgPool.filter((u) =>
        SystemAdminService.canUserAccessProject(projectId, u),
      );
      if (projectFiltered.length > 0) {
        orgPool = projectFiltered;
      }
    }

    let eligibleUsers: SystemUser[] = [];
    if (isInterOrg) {
      // Inter-org transfers strictly target Project Managers and Workshop Managers of the receiving organization
      const pmAndWmPool = orgPool.filter((u) => {
        const flags = WorkflowService.getUserRoleFlags(u);
        return flags.isPM || flags.isWorkshopManager || flags.isOrgManager;
      });
      eligibleUsers = pmAndWmPool.length > 0 ? pmAndWmPool : orgPool;
    } else {
      // Intra-org transfers exclude the actor themselves (unless System Admin testing)
      eligibleUsers = orgPool.filter((u) => (roleFlags.isSystemAdmin ? true : u.id !== actor?.id));
    }

    // Sort: Workshop Managers -> Project Managers -> Unit Supervisors -> Experts
    const rankUser = (u: SystemUser): number => {
      const f = WorkflowService.getUserRoleFlags(u);
      if (f.isWorkshopManager && !f.isPM) return 1;
      if (f.isPM) return 2;
      if (f.isUnitSupervisor || f.isSupervisor) return 3;
      return 4;
    };
    eligibleUsers = [...eligibleUsers].sort((a, b) => rankUser(a) - rankUser(b));

    const allowTwoModeApprove =
      action === 'APPROVE' && (roleFlags.isPMOrWorkshopManager || roleFlags.isSystemAdmin);

    const isEstimate = !!(item && 'unitPrice' in item && 'quantity' in item);
    const isLetter = !!(item && ('letterNumber' in item || 'scope' in item));
    const isAdjustmentItem = !!(item && 'periods' in item);
    const isWorkPermitItem = !!(
      item &&
      ('contractorDcc' in item || (item as any).module === 'PERMITS' || (item as any).module === 'permits')
    );
    const requiresAssignee =
      (action === 'SUBMIT' && !isEstimate) ||
      action === 'REASSIGN' ||
      (action === 'APPROVE' && isAdjustmentItem && !allowTwoModeApprove) ||
      (action === 'RETURN_TO_CONTRACTOR' && isWorkPermitItem) ||
      ((action === 'SEND_TO_CONSULTANT' ||
        action === 'SEND_TO_EMPLOYER' ||
        action === 'SEND_TO_CONTRACTOR') &&
        !isLetter);

    // Smart default assignee resolution
    let defaultAssigneeId = '';
    if (action === 'APPROVE' && allowTwoModeApprove) {
      // For PM / Workshop Manager, default is Mode A (Final Internal Approval without assignee)
      defaultAssigneeId = '';
    } else if (action === 'APPROVE' && isAdjustmentItem && roleFlags.isExpert && eligibleUsers.length > 0) {
      // For Consultant / Employer Experts approving an Adjustment upward, default to their Unit Supervisor (or top manager)
      const unitSupervisor = eligibleUsers.find((u) => WorkflowService.getUserRoleFlags(u).isUnitSupervisor);
      defaultAssigneeId = unitSupervisor ? unitSupervisor.id : eligibleUsers[0].id;
    } else if (action === 'REJECT') {
      // Default to the previous sender in the same organization or the document creator
      const history: any[] = Array.isArray((item as any)?.workflowHistory)
        ? (item as any).workflowHistory
        : [];
      for (let i = history.length - 1; i >= 0; i--) {
        const ev = history[i];
        if (
          ev?.actorUserId &&
          ev.actorUserId !== actor?.id &&
          eligibleUsers.some((u) => u.id === ev.actorUserId)
        ) {
          defaultAssigneeId = ev.actorUserId;
          break;
        }
      }
      if (!defaultAssigneeId && (item as any)?.createdById) {
        const creatorInPool = eligibleUsers.find((u) => u.id === (item as any).createdById);
        if (creatorInPool) defaultAssigneeId = creatorInPool.id;
      }
    } else if (isInterOrg || action === 'SUBMIT' || action === 'REASSIGN' || action === 'APPROVE') {
      if (eligibleUsers.length > 0) {
        defaultAssigneeId = eligibleUsers[0].id;
      }
    }

    return {
      users: eligibleUsers,
      targetOrg,
      targetOrgId,
      defaultAssigneeId,
      isInterOrg,
      requiresAssignee,
      allowTwoModeApprove,
    };
  },

  // Live Custody & Lock Status Resolver for UI Tables
  getCustodyInfo: (
    item: WorkflowItem | null | undefined,
    user: SystemUser | null | undefined,
    userOrgType?: OrganizationType,
  ): WorkflowCustodyInfo => {
    const status = WorkflowService.getStatus(item);
    const statusLabel = WorkflowService.getStatusLabel(item);
    const isFinalFrozen = !!(item as any)?.isFinalFrozen;
    const rawCurrentOrgId = (item as any)?.currentOrgId || (item as any)?.ownerOrgId;
    const orgObj = rawCurrentOrgId ? SystemAdminService.getOrganization(rawCurrentOrgId) : undefined;
    const currentOrgName =
      orgObj?.name ||
      (status === WorkflowStatus.SENT_TO_CONSULTANT ||
      status === WorkflowStatus.IN_CONSULTANT_REVIEW ||
      status === WorkflowStatus.APPROVED_BY_CONSULTANT
        ? 'مهندسین مشاور'
        : status === WorkflowStatus.SENT_TO_EMPLOYER ||
          status === WorkflowStatus.IN_EMPLOYER_REVIEW ||
          status === WorkflowStatus.APPROVED_BY_EMPLOYER
        ? 'کارفرما'
        : 'پیمانکار');

    const rawAssigneeId = String((item as any)?.assigneeId || '').trim();
    const assigneeIds = rawAssigneeId
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const isAssignedToMe = !!(user && assigneeIds.includes(user.id));

    let assigneeName = String((item as any)?.assigneeName || '').trim();
    if (!assigneeName && assigneeIds.length > 0) {
      const allUsers = SystemAdminService.getUsers();
      assigneeName = assigneeIds
        .map((id) => {
          const u = allUsers.find((usr) => usr.id === id);
          return u ? `${u.fullName}${u.jobTitle ? ` (${u.jobTitle})` : ''}` : '';
        })
        .filter(Boolean)
        .join('، ');
    }

    const isInUserOrg = !!(
      user &&
      (user.role === 'SYSTEM_ADMIN' || !rawCurrentOrgId || rawCurrentOrgId === user.orgId)
    );

    const availableActions = user
      ? WorkflowService.getAvailableActions(item as any, user, userOrgType)
      : [];
    const canAct = availableActions.length > 0;
    const isLockedForSender = !!(
      item &&
      user &&
      !canAct &&
      WorkflowService.isWorkPermitLockedForSender(item, user)
    );

    const isTechWorkPermitDoc = WorkflowService.resolveDocumentProfile(item).isTechWorkPermit;
    const isPermitConsultantFinal =
      isTechWorkPermitDoc &&
      (isFinalFrozen ||
        status === WorkflowStatus.APPROVED_BY_CONSULTANT ||
        status === WorkflowStatus.APPROVED_BY_EMPLOYER);

    let custodyBadgeText = '';
    let lockReasonText: string | undefined = undefined;
    let badgeTone: WorkflowCustodyInfo['badgeTone'] = 'slate';

    if (isPermitConsultantFinal) {
      custodyBadgeText = 'تایید نهایی مشاور (پایان گردش سند)';
      badgeTone = 'emerald';
    } else if (isFinalFrozen) {
      custodyBadgeText = 'تایید نهایی کارفرما (مختومه / قطعی)';
      badgeTone = 'emerald';
    } else if (isAssignedToMe && isInUserOrg) {
      custodyBadgeText = 'در کارتابل شما (منتظر اقدام)';
      badgeTone = 'amber';
    } else if (canAct) {
      if (
        status === WorkflowStatus.APPROVED_INTERNAL ||
        status === WorkflowStatus.APPROVED_BY_CONSULTANT ||
        status === WorkflowStatus.APPROVED_BY_EMPLOYER
      ) {
        custodyBadgeText = 'تایید داخلی شد — آماده ارسال برون‌سازمانی';
        badgeTone = 'emerald';
      } else {
        custodyBadgeText = assigneeName
          ? `در کارتابل: ${assigneeName}`
          : `در کارتابل ${currentOrgName} (آماده بررسی)`;
        badgeTone = 'amber';
      }
    } else if (!isInUserOrg) {
      custodyBadgeText = assigneeName
        ? `در کارتابل ${currentOrgName}: ${assigneeName}`
        : `در کارتابل سازمان: ${currentOrgName}`;
      lockReasonText = `ارسال‌شده به ${currentOrgName} — خارج از کارتابل سازمان شما`;
      badgeTone =
        orgObj?.type === OrganizationType.EMPLOYER
          ? 'purple'
          : orgObj?.type === OrganizationType.CONSULTANT
          ? 'indigo'
          : 'slate';
    } else if (assigneeName) {
      custodyBadgeText = `در کارتابل: ${assigneeName}`;
      lockReasonText = isLockedForSender
        ? `ارسال‌شده توسط شما به ${assigneeName}`
        : `ارجاع‌شده به ${assigneeName}`;
      badgeTone = 'indigo';
    } else {
      custodyBadgeText = `در کارتابل مدیریت ${currentOrgName}`;
      lockReasonText = isLockedForSender
        ? 'ارسال‌شده توسط شما — در انتظار بررسی سرپرست کارگاه / مدیر پروژه'
        : 'در انتظار بررسی سرپرست کارگاه / مدیر پروژه';
      badgeTone = 'slate';
    }

    return {
      status,
      statusLabel,
      currentOrgId: rawCurrentOrgId,
      currentOrgName,
      currentOrgType: orgObj?.type,
      assigneeId: rawAssigneeId || undefined,
      assigneeName,
      isInUserOrg,
      isAssignedToMe,
      isLockedForSender,
      isFinalFrozen: isFinalFrozen || isPermitConsultantFinal,
      canAct: isPermitConsultantFinal ? false : canAct,
      custodyBadgeText,
      lockReasonText,
      badgeTone,
    };
  },
  // Helper to safely get the chronologically last event without relying on array indexing
  getLastEvent: (history: any[] | undefined): any | null => {
    if (!history || history.length === 0) return null;
    let latest = history[0];
    for (const ev of history) {
      if (ev && ev.timestamp > latest.timestamp) {
        latest = ev;
      }
    }
    return latest;
  },

  // Helper to safely get the chronologically last workflow transition / handover event (excluding edits, updates, unfreeze)
  getLastHandoverEvent: (history: any[] | undefined): any | null => {
    if (!history || history.length === 0) return null;
    const handoverEvents = history.filter(
      (ev) => ev && ev.action !== 'UNFREEZE_BY_VARIATION' && ev.action !== 'EDIT' && (ev.action as string) !== 'MODIFY'
    );
    if (handoverEvents.length === 0) return null;
    let latest = handoverEvents[0];
    for (const ev of handoverEvents) {
      if (ev && ev.timestamp >= latest.timestamp) {
        latest = ev;
      }
    }
    return latest;
  },

  // Strict sender lockout for Technical Office Work Permits:
  // Once a user sends/forwards/returns/submits a Work Permit in any way, they lose
  // edit/delete/action access and must only see History & Print/Preview until it returns to them.
  isWorkPermitLockedForSender: (
    item: WorkflowItem | null | undefined,
    user: SystemUser | null | undefined,
  ): boolean => {
    if (!item || !user) return false;
    if (user.role === 'SYSTEM_ADMIN') return false;

    const isTechWorkPermit =
      'contractorDcc' in item ||
      (item as any).module === 'PERMITS' ||
      (item as any).module === 'permits';

    if (isTechWorkPermit) {
      if ((item as any).isFinalFrozen) return true;
      const status = WorkflowService.getStatus(item);
      if (
        status === WorkflowStatus.APPROVED_BY_CONSULTANT ||
        status === WorkflowStatus.APPROVED_BY_EMPLOYER
      ) {
        return true;
      }

      const userOrgType = SystemAdminService.getOrganization(user.orgId)?.type;
      const itemCurrentOrgId = (item as any).currentOrgId || (item as any).ownerOrgId;
      const isSameOrgOrPlaceholder =
        !itemCurrentOrgId ||
        !user.orgId ||
        itemCurrentOrgId === user.orgId ||
        (itemCurrentOrgId === 'org-contractor' && userOrgType === OrganizationType.CONTRACTOR) ||
        (itemCurrentOrgId === 'org-consultant' && userOrgType === OrganizationType.CONSULTANT);
      if (!isSameOrgOrPlaceholder) {
        return true;
      }

      const roleFlags = WorkflowService.getUserRoleFlags(user);
      if (roleFlags.isPMOrWorkshopManager || roleFlags.isOrgManager) {
        return false;
      }

      const p: any = item;
      const isConsultantStage =
        status === WorkflowStatus.SENT_TO_CONSULTANT ||
        status === WorkflowStatus.IN_CONSULTANT_REVIEW;
      const isContractorStage =
        status === WorkflowStatus.DRAFT ||
        status === WorkflowStatus.IN_REVIEW ||
        status === WorkflowStatus.APPROVED_INTERNAL ||
        status === WorkflowStatus.REJECTED;
      const hasPendingDisciplineForUser =
        userOrgType === OrganizationType.CONSULTANT
          ? isConsultantStage &&
            p.disciplineRoutingStage === 'CONSULTANT_DISCIPLINES' &&
            [
              p.consultantDcc,
              p.consultantSurveyor,
              p.consultantCivil,
              p.consultantMechanical,
              p.consultantElectrical,
              p.consultantHse,
            ].some((d) => d && !d.isApproved && d.approvalStatus !== 'REJECTED' && d.assignedUserId === user.id)
          : isContractorStage &&
            !(status === WorkflowStatus.REJECTED && p.disciplineRoutingStage === 'CONTRACTOR_MANAGER') &&
            [
              p.contractorDcc,
              p.contractorSurveyor,
              p.contractorCivil,
              p.contractorMechanical,
              p.contractorElectrical,
              p.contractorHse,
            ].some((d) => d && !d.isApproved && d.approvalStatus !== 'REJECTED' && d.assignedUserId === user.id);

      if (hasPendingDisciplineForUser) {
        return false;
      }

      const assigneeIds = String((item as any).assigneeId || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (assigneeIds.includes(user.id)) {
        return false;
      }

      if (
        (status === WorkflowStatus.DRAFT ||
          (status === WorkflowStatus.REJECTED && p.disciplineRoutingStage !== 'CONTRACTOR_MANAGER')) &&
        (item as any).createdById === user.id
      ) {
        return false;
      }
    }

    const history: any[] = Array.isArray((item as any).workflowHistory)
      ? (item as any).workflowHistory
      : [];
    if (history.length === 0) return false;

    const nonHandoverActions = new Set([
      'CREATE',
      'SAVE',
      'UPDATE',
      'EDIT',
      'MODIFY',
      'CREATE_DAILY_REPORT',
      'EDIT_DAILY_REPORT',
      'LAB_COMPLIANCE_UPDATE',
      'CHECKLIST_EVAL',
    ]);

    const isSendOrHandoverEvent = (ev: any): boolean => {
      if (!ev || !ev.action) return false;
      const act = String(ev.action);
      if (nonHandoverActions.has(act) || act === 'UNFREEZE_BY_VARIATION') return false;
      if (
        act === 'APPROVE' &&
        !ev.assigneeUserId &&
        (ev.toStatus === WorkflowStatus.APPROVED_INTERNAL ||
          ev.toStatus === WorkflowStatus.APPROVED_BY_CONSULTANT)
      ) {
        return false;
      }
      return true;
    };

    const indexed = history
      .map((ev, idx) => ({ ev, idx, ts: Number(ev?.timestamp || 0) }))
      .filter((x) => x.ev && x.ev.action)
      .sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.idx - b.idx));

    let myLastSendPos = -1;
    for (let i = 0; i < indexed.length; i++) {
      const ev = indexed[i].ev;
      if (ev.actorUserId === user.id && isSendOrHandoverEvent(ev)) {
        myLastSendPos = i;
      }
    }

    if (myLastSendPos === -1) return false;

    let lastHandoverPos = -1;
    let lastHandoverEv: any = null;
    for (let i = 0; i < indexed.length; i++) {
      const ev = indexed[i].ev;
      if (isSendOrHandoverEvent(ev) || ev.action === 'UNFREEZE_BY_VARIATION') {
        lastHandoverPos = i;
        lastHandoverEv = ev;
      }
    }

    if (lastHandoverPos <= myLastSendPos || !lastHandoverEv) {
      return true;
    }

    if (lastHandoverEv.action === 'UNFREEZE_BY_VARIATION' && lastHandoverEv.actorUserId === user.id) {
      return false;
    }

    if (lastHandoverEv.actorUserId === user.id) {
      return true;
    }

    if ((item as any).isFinalFrozen) {
      return true;
    }

    const itemCurrentOrgId = (item as any).currentOrgId || (item as any).ownerOrgId;
    if (itemCurrentOrgId && user.orgId && itemCurrentOrgId !== user.orgId) {
      return true;
    }

    const assigneeIds = String((item as any).assigneeId || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (assigneeIds.length > 0) {
      return !assigneeIds.includes(user.id);
    }

    const isReturnAction =
      lastHandoverEv.action === 'RETURN_TO_CONTRACTOR' ||
      lastHandoverEv.action === 'RETURN_TO_CONSULTANT' ||
      lastHandoverEv.action === 'REJECT';
    if (isReturnAction) {
      const isCreator = (item as any).createdById === user.id;
      const isManagerOrPM =
        user.role === 'ORG_ADMIN' ||
        user.role === 'ORG_MANAGER' ||
        (user.jobTitle || '').includes('مدیر پروژه') ||
        (user.jobLevel || '').includes('مدیر پروژه') ||
        (user.jobTitle || '').includes('سرپرست کارگاه') ||
        (user.jobLevel || '').includes('سرپرست کارگاه');
      if (isCreator || isManagerOrPM) {
        return false;
      }
    }

    return true;
  },

  // Helper to map styles of actions
  getActionStyle: (action: string): string => {
    switch (action) {
      case 'APPROVE':
        return 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200';
      case 'SIGN':
        return 'bg-emerald-600 text-white hover:bg-emerald-700 font-bold shadow-sm';
      case 'FINAL_APPROVE':
        return 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200';
      case 'REJECT':
        return 'bg-red-100 text-red-700 hover:bg-red-200';
      case 'SEND_TO_CONSULTANT':
        return 'bg-indigo-100 text-indigo-700 hover:bg-indigo-200';
      case 'SEND_TO_EMPLOYER':
        return 'bg-purple-100 text-purple-700 hover:bg-purple-200';
      case 'RETURN_TO_CONTRACTOR':
      case 'RETURN_TO_CONSULTANT':
        return 'bg-orange-100 text-orange-700 hover:bg-orange-200';
      case 'UNFREEZE_BY_VARIATION':
        return 'bg-amber-100 text-amber-700 hover:bg-amber-200';
      default:
        return 'bg-blue-100 text-blue-700 hover:bg-blue-200';
    }
  },

  // Helper to map labels of actions
  getActionLabel: (action: string, userOrgType?: string, actorUserId?: string, isAdjustment?: boolean): string => {
    let finalOrgType = userOrgType;
    let actorUser: SystemUser | undefined = undefined;

    if (actorUserId) {
      if (actorUserId === 'admin') {
        // System Admin
      } else {
        const users = SystemAdminService.getUsers();
        actorUser = users.find(u => u.id === actorUserId);
        if (actorUser) {
          const org = SystemAdminService.getOrganizations().find(o => o.id === actorUser!.orgId);
          if (org) {
            finalOrgType = org.type;
          }
        }
      }
    }

    switch (action) {
      case 'CREATE':
        return 'ایجاد پیش‌نویس';
      case 'SUBMIT':
        return 'ارسال';
      case 'SIGN':
        return 'امضای سند';
      case 'REPORT_SIGNATURE':
        return 'امضای گزارش';
      case 'APPROVE':
        if (isAdjustment && (finalOrgType === 'CONSULTANT' || finalOrgType === 'EMPLOYER')) {
          return 'تایید';
        }
        if (actorUser) {
          const t = (actorUser.jobTitle || "").trim();
          const l = (actorUser.jobLevel || "").trim();
          const isPMOrWM = t.includes("مدیر پروژه") || t.includes("سرپرست کارگاه") || l.includes("مدیر پروژه") || l.includes("سرپرست کارگاه");
          if (isPMOrWM) return "تایید و ارجاع";
        }
        return 'تایید';
      case 'FINAL_APPROVE':
        return 'تایید نهایی';
      case 'REJECT':
        return 'رد';
      case 'REASSIGN':
        return 'ارجاع';
      case 'RESUBMIT':
        return 'ارسال مجدد';
      case 'SEND_TO_CONSULTANT':
        return 'ارسال به مشاور';
      case 'SEND_TO_EMPLOYER':
        return 'ارسال به کارفرما';
      case 'SEND_TO_CONTRACTOR':
        return 'ارسال به پیمانکار';
      case 'RETURN_TO_CONTRACTOR':
        return 'عودت به پیمانکار';
      case 'RETURN_TO_CONSULTANT':
        return 'عودت به مشاور';
      case 'UNFREEZE_BY_VARIATION':
        return 'بازگشایی و رفع قفل';
      case 'EDIT':
        return 'ویرایش اطلاعات سند';
      default:
        return action;
    }
  },

  // Helper to get current status (default to DRAFT)
  getStatus: (item?: WorkflowItem | null): WorkflowStatus => {
    if (!item) return WorkflowStatus.DRAFT;
    if ((item as any).workflowStatus) return (item as any).workflowStatus;
    if (!('status' in item) || !(item as any).status) return WorkflowStatus.DRAFT;
    const st = (item as any).status;
    // Handle legacy statuses for Statement
    if (st === 'PENDING') return WorkflowStatus.IN_REVIEW;
    if (st === 'APPROVED') return WorkflowStatus.APPROVED_INTERNAL;
    if (st === 'SUBMITTED') return WorkflowStatus.IN_REVIEW;
    return st as WorkflowStatus;
  },

  // Helper to map labels of statuses
  getStatusLabel: (statusOrItem?: WorkflowStatus | WorkflowItem | null): string => {
    if (!statusOrItem) return 'پیش‌نویس';
    let status: WorkflowStatus;
    let isFinalFrozen = false;
    let isTechWorkPermit = false;
    let isAdjustmentDoc = false;
    let hasHistory = false;
    
    if (typeof statusOrItem === 'string') {
      status = statusOrItem as WorkflowStatus;
    } else {
      status = WorkflowService.getStatus(statusOrItem);
      isFinalFrozen = !!(statusOrItem as any)?.isFinalFrozen;
      const docProf = WorkflowService.resolveDocumentProfile(statusOrItem);
      isTechWorkPermit = docProf.isTechWorkPermit;
      isAdjustmentDoc = docProf.isAdjustment;
      hasHistory = Array.isArray((statusOrItem as any)?.workflowHistory) && (statusOrItem as any).workflowHistory.length > 0;
    }

    if (
      isTechWorkPermit &&
      (isFinalFrozen ||
        status === WorkflowStatus.APPROVED_BY_CONSULTANT ||
        status === ('APPROVED_BY_EMPLOYER' as any))
    ) {
      return 'تایید نهایی مشاور (صادر شده)';
    }

    const isVariationDoc =
      typeof statusOrItem !== 'string' &&
      Boolean(WorkflowService.resolveDocumentProfile(statusOrItem).isVariation);
    const isMinuteOrStmtOrVoDoc =
      typeof statusOrItem !== 'string' &&
      Boolean(
        WorkflowService.resolveDocumentProfile(statusOrItem).isTechMinute ||
          WorkflowService.resolveDocumentProfile(statusOrItem).isStatement ||
          isVariationDoc,
      );

    if (
      (isAdjustmentDoc || isMinuteOrStmtOrVoDoc) &&
      !isFinalFrozen &&
      (hasHistory || isVariationDoc) &&
      status === WorkflowStatus.APPROVED_BY_EMPLOYER
    ) {
      return 'تایید اولیه کارفرما (در انتظار تصویب نهایی)';
    }

    if (String(status).toUpperCase() === 'FROZEN') return 'تایید نهایی / منجمد (Frozen)';
    if (isFinalFrozen || status === ('APPROVED_BY_EMPLOYER' as any) || status === ('APPROVED_FINAL' as any) || status === ('APPROVED' as any)) return 'تایید نهایی / قطعی (Frozen)';
    if (status === WorkflowStatus.REJECTED) return 'عودت داده شده (نیاز به بازنگری)';

    switch (status) {
      case WorkflowStatus.DRAFT:
        return 'پیش‌نویس';
      case WorkflowStatus.IN_REVIEW:
        return 'در بررسی داخلی (پیمانکار)';
      case WorkflowStatus.APPROVED_INTERNAL:
        return 'تایید داخلی / آماده ارسال';
      case WorkflowStatus.SENT_TO_CONSULTANT:
        return 'ارسال به مشاور';
      case WorkflowStatus.IN_CONSULTANT_REVIEW:
        return 'در بررسی مشاور';
      case WorkflowStatus.APPROVED_BY_CONSULTANT:
        return 'تایید مشاور / آماده ارسال به کارفرما';
      case WorkflowStatus.SENT_TO_EMPLOYER:
        return 'ارسال به کارفرما';
      case WorkflowStatus.IN_EMPLOYER_REVIEW:
        return 'در بررسی کارفرما / تایید نهایی';
      default:
        return status;
    }
  },

  // Helper to map colors of statuses
  getStatusColor: (statusOrItem?: WorkflowStatus | WorkflowItem | null): string => {
    if (!statusOrItem) return 'slate';
    let status: WorkflowStatus;
    let isFinalFrozen = false;
    let isPendingFinalAdj = false;

    if (typeof statusOrItem === 'string') {
      status = statusOrItem as WorkflowStatus;
    } else {
      status = WorkflowService.getStatus(statusOrItem);
      isFinalFrozen = !!(statusOrItem as any)?.isFinalFrozen;
      const docProf = WorkflowService.resolveDocumentProfile(statusOrItem);
      const hasHistory = Array.isArray((statusOrItem as any)?.workflowHistory) && (statusOrItem as any).workflowHistory.length > 0;
      isPendingFinalAdj =
        (docProf.isAdjustment || docProf.isVariation) &&
        !isFinalFrozen &&
        hasHistory &&
        status === WorkflowStatus.APPROVED_BY_EMPLOYER;
    }

    if (isPendingFinalAdj) return 'purple';
    if (isFinalFrozen || status === ('APPROVED_BY_EMPLOYER' as any) || status === ('APPROVED' as any)) return 'emerald';
    if (status === WorkflowStatus.REJECTED) return 'red';

    switch (status) {
      case WorkflowStatus.DRAFT:
        return 'slate';
      case WorkflowStatus.IN_REVIEW:
        return 'blue';
      case WorkflowStatus.APPROVED_INTERNAL:
        return 'emerald';
      case WorkflowStatus.SENT_TO_CONSULTANT:
      case WorkflowStatus.IN_CONSULTANT_REVIEW:
        return 'indigo';
      case WorkflowStatus.SENT_TO_EMPLOYER:
      case WorkflowStatus.IN_EMPLOYER_REVIEW:
        return 'purple';
      case WorkflowStatus.APPROVED_BY_CONSULTANT:
        return 'emerald';
      default:
        return 'slate';
    }
  },

  // Helper to map Tailwind styles based on status color
  getStatusStyle: (statusOrItem?: WorkflowStatus | WorkflowItem | null): string => {
    if (!statusOrItem) return 'bg-slate-100 text-slate-600';
    const color = WorkflowService.getStatusColor(statusOrItem);
    switch (color) {
      case 'emerald': return 'bg-emerald-100 text-emerald-700';
      case 'red': return 'bg-red-100 text-red-700';
      case 'slate': return 'bg-slate-100 text-slate-600';
      case 'blue': return 'bg-blue-100 text-blue-700';
      case 'indigo': return 'bg-indigo-100 text-indigo-700';
      case 'purple': return 'bg-purple-100 text-purple-700';
      case 'amber': return 'bg-amber-100 text-amber-700';
      default: return 'bg-slate-100 text-slate-600';
    }
  },

  // Check if a user has permission to modify/act on an item assigned to a user
  canUserModifyAssignedItem: (item: WorkflowItem, user: SystemUser): boolean => {
    if (!item || typeof item !== 'object' || !user) return false;
    if (user.role === 'SYSTEM_ADMIN') return true;
    const rawAssignee = typeof item.assigneeId === 'string' ? item.assigneeId : String(item.assigneeId || '');
    if (!rawAssignee.trim()) return true;

    const assignees = rawAssignee.split(',').map(id => id.trim()).filter(Boolean);
    if (assignees.length === 0) return true;
    return assignees.includes(user.id);
  },

  // Get available actions for a user on an item
  getAvailableActions: (item: WorkflowItem, user: SystemUser, userOrgType?: OrganizationType): WorkflowAction[] => {
    if (!item || typeof item !== 'object' || !user) return [];
    const isSystemAdmin = user.role === 'SYSTEM_ADMIN';
    const isHseNcrItem =
      'ncrNumber' in item &&
      (String((item as any).ncrNumber || '').startsWith('HSE-') ||
        String((item as any).ncrNumber || '').startsWith('SWO-') ||
        'stopWorkOrderIssued' in item ||
        (item as any).module === 'hse' ||
        (item as any).module === 'HSE');
    const isHseDoc =
      isHseNcrItem ||
      'permitType' in item ||
      'incidentType' in item ||
      'hseReportType' in item ||
      'environmentalAspect' in item ||
      'aspect' in item ||
      'kpiStats' in item ||
      'hsePlanSection' in item ||
      'hsePolicy' in item ||
      'policyStatement' in item ||
      (item as any).module === 'hse' ||
      (item as any).module === 'HSE' ||
      'permitNumber' in item ||
      'incidentNumber' in item ||
      ('planNumber' in item && !('periodType' in item)) ||
      String((item as any).reportNumber || '').startsWith('HSE-');
    const isTechWorkPermit = 'contractorDcc' in item || (item as any).module === 'PERMITS';
    const isDrawingDoc = 'drawingNumber' in item || (item as any).module === 'DRAWINGS';
    const isQcDoc = !isHseNcrItem && ('rfiNumber' in item || 'ncrNumber' in item || 'testNumber' in item);
    if (!isSystemAdmin && (isTechWorkPermit || isDrawingDoc || isQcDoc || isHseDoc) && WorkflowService.isWorkPermitLockedForSender(item, user)) {
      return [];
    }
    const isOrgManager = user.role === 'ORG_MANAGER' || user.role === 'ORG_ADMIN';
    const t = (user.jobTitle || "").trim();
    const l = (user.jobLevel || "").trim();

    // Helper for robust string matching (handles Persian and Arabic characters)
    const matchesRole = (str: string, roleName: string) => {
      if (!str) return false;
      const normalized = str.replace(/ك/g, 'ک').replace(/ي/g, 'ی');
      const target = roleName.replace(/ك/g, 'ک').replace(/ي/g, 'ی');
      return normalized.includes(target);
    };

    const isPM = matchesRole(t, "مدیر پروژه") || matchesRole(l, "مدیر پروژه") || matchesRole(t, "مدیر طرح") || matchesRole(l, "مدیر طرح") || matchesRole(t, "نماینده") || matchesRole(l, "نماینده") || matchesRole(t, "مجری") || matchesRole(l, "مجری") || isOrgManager || user.role === 'ORG_ADMIN';
    const isProjectManager = isPM;
    const isWorkshopManager = matchesRole(t, "سرپرست کارگاه") || matchesRole(l, "سرپرست کارگاه") || matchesRole(t, "سرپرست نظارت") || matchesRole(l, "سرپرست نظارت") || matchesRole(t, "رئیس کارگاه") || matchesRole(l, "رئیس کارگاه") || matchesRole(t, "مدیر کارگاه") || matchesRole(l, "مدیر کارگاه") || matchesRole(t, "ناظر مقیم") || matchesRole(l, "ناظر مقیم") || user.role === 'ORG_MANAGER';
    const isUnitSupervisor = matchesRole(t, "سرپرست واحد") || matchesRole(l, "سرپرست واحد");
    const isSupervisor = isWorkshopManager || isUnitSupervisor || matchesRole(t, "سرپرست") || matchesRole(l, "سرپرست");
    const isExpert = matchesRole(t, "کارشناس") || matchesRole(l, "کارشناس");
    
    // Check if current assignee is a Workshop Manager (سرپرست کارگاه)
    let isAssignedToWorkshopManager = false;
    if (item.assigneeId) {
      const users = SystemAdminService.getUsers();
      const assignee = users.find(u => u.id === item.assigneeId);
      if (assignee) {
        const at = (assignee.jobTitle || "").trim();
        const al = (assignee.jobLevel || "").trim();
        isAssignedToWorkshopManager = matchesRole(at, "سرپرست کارگاه") || matchesRole(al, "سرپرست کارگاه");
      }
    }

    const itemCurrentOrgId = item.currentOrgId || item.ownerOrgId;
    const isInUserOrg = isSystemAdmin || (itemCurrentOrgId ? itemCurrentOrgId === user.orgId : true);

    if (!isInUserOrg) return [];

    // Authority Logic: 
    // 1. System Admin always has authority.
    // 2. Org Managers have authority UNLESS they are also PMs (then they follow PM rules) or there is no assignee.
    // 3. PMs ONLY have authority if the item is assigned to a Workshop Manager in their org or there is no assignee.
    const isOrgAuthority = isSystemAdmin || 
                           (isOrgManager && (!isPM || isAssignedToWorkshopManager || !item.assigneeId)) ||
                           (isPM && itemCurrentOrgId === user.orgId && (isAssignedToWorkshopManager || !item.assigneeId));

    const isPMOrWorkshopManager = isSystemAdmin || isPM || isWorkshopManager || isOrgManager;

    const isAuthority = isOrgAuthority || isPM || isWorkshopManager || isUnitSupervisor;

    // Basic checks - handle missing isActive as true for backward compatibility
    if (user.isActive === false) return [];

    // Phase 4D: Final Freeze Check
    // Note: Final-approved Technical Minutes, Statements & Adjustments must NEVER be raw-unfrozen
    // (to protect cumulative chain integrity, immutable financialSnapshot, payment records, and provisional deductions).
    // Corrections must go through the Legal Rectification / Official Revision (Rev.N) or Differential Adjustment workflow.
    if (item?.isFinalFrozen) {
      const frozenProfile = WorkflowService.resolveDocumentProfile(item);
      if (frozenProfile.isTechMinute || frozenProfile.isStatement || frozenProfile.isAdjustment) {
        return [];
      }
      const isEmployerPMOrWM = (userOrgType === OrganizationType.EMPLOYER || isSystemAdmin) && 
                                (isSystemAdmin || isOrgManager || isPM || 
                                 t.includes("سرپرست کارگاه") || l.includes("سرپرست کارگاه"));
      
      if (isEmployerPMOrWM) {
        return ['UNFREEZE_BY_VARIATION'];
      }
      return [];
    }

    const status = WorkflowService.getStatus(item);
    const actions: WorkflowAction[] = [];
    const isCreator = item.createdById === user.id;
    const isAssignee = typeof item.assigneeId === 'string'
      ? item.assigneeId.split(',').map(id => id.trim()).includes(user.id)
      : false;
    const isEstimate = 'unitPrice' in item && 'quantity' in item;

    // Strict rule: only the active assignee (recipient) can perform actions.
    // If the item has an assignee, no one else can act on it (except SYSTEM_ADMIN).
    // If it has no assignee (e.g., draft), only the creator can act on it (if draft), 
    // or the authorities/higher-level users of the current organization of the document can act on it.
    if (isEstimate && !isSystemAdmin) {
      if (item.assigneeId) {
        if (!isAssignee) {
          return [];
        }
      } else {
        if (status === WorkflowStatus.DRAFT) {
          if (item.createdById !== user.id) {
            return [];
          }
        } else {
          const uTitle = (user.jobTitle || "").trim();
          const uLevel = (user.jobLevel || "").trim();
          const isSupervisorOrManagerOrPM = 
            uTitle.includes("سرپرست واحد") || uLevel.includes("سرپرست واحد") ||
            uTitle.includes("سرپرست کارگاه") || uLevel.includes("سرپرست کارگاه") ||
            uTitle.includes("مدیر پروژه") || uLevel.includes("مدیر پروژه") ||
            user.role === 'ORG_MANAGER' || user.role === 'ORG_ADMIN';

          const itemCurrentOrgId = (item as any).currentOrgId || (item as any).ownerOrgId;
          const isInCurrentOrg = itemCurrentOrgId ? itemCurrentOrgId === user.orgId : true;

          if (!isSupervisorOrManagerOrPM || !isInCurrentOrg) {
            return [];
          }
        }
      }
    }


    const profile = WorkflowService.resolveDocumentProfile(item);
    const {
      isHseNcr,
      isHse,
      isPlanning,
      isExecution,
      isMeetingMinute: isMinute,
      isTechMinute,
      isStatement,
      isVariation,
      isAdjustment,
      isQC,
      isLetter,
      isDrawing,
      moduleId,
    } = profile;
    const cleanAssigneeId = String(item.assigneeId || '').trim();

    // 1. If explicitly assigned to someone, ONLY that assignee (or System Admin, or Site/Project Manager on a Technical Work Permit in their organization's court) can see/perform actions.
    if (
      cleanAssigneeId &&
      !WorkflowService.canUserModifyAssignedItem(item, user) &&
      !(profile.isTechWorkPermit && isInUserOrg && isPMOrWorkshopManager)
    ) {
      return [];
    } else if (!cleanAssigneeId) {
      // 2. If NO assignee is set (i.e. unassigned in the organization's court):
      //    In non-DRAFT statuses, ONLY the organization's authorities (PM, Workshop Manager, Unit Supervisor, Org Manager, or System Admin) can act.
      //    This prevents ordinary experts in a receiving organization from acting on unassigned org-inbox documents before a manager assigns them.
      if (status !== WorkflowStatus.DRAFT && !isAuthority && !isSystemAdmin) {
        return [];
      }
    }

    const isMrsQcSpecialist =
      'entryDate' in item &&
      !('periods' in item) &&
      !('permitNumber' in item) &&
      (userOrgType === OrganizationType.CONSULTANT ||
        userOrgType === OrganizationType.EMPLOYER ||
        SystemAdminService.getOrganization(user.orgId)?.type === OrganizationType.CONSULTANT ||
        SystemAdminService.getOrganization(user.orgId)?.type === OrganizationType.EMPLOYER) &&
      (SystemAdminService.checkPermission(user.id, ModuleId.QUALITY_CONTROL, 'edit') ||
        SystemAdminService.checkPermission(user.id, ModuleId.QUALITY_CONTROL, 'approve'));

    const canView =
      SystemAdminService.checkPermission(user.id, moduleId, 'view') || isMrsQcSpecialist;
    if (!canView) return [];

    const canCreate = SystemAdminService.checkPermission(user.id, moduleId, 'create');
    const canEdit =
      SystemAdminService.checkPermission(user.id, moduleId, 'edit') ||
      (isMrsQcSpecialist &&
        SystemAdminService.checkPermission(user.id, ModuleId.QUALITY_CONTROL, 'edit'));
    const canSend =
      SystemAdminService.checkPermission(user.id, moduleId, 'send') || isMrsQcSpecialist;
    let canApprove =
      SystemAdminService.checkPermission(user.id, moduleId, 'approve') ||
      (isMrsQcSpecialist &&
        SystemAdminService.checkPermission(user.id, ModuleId.QUALITY_CONTROL, 'approve'));
    let canReject =
      SystemAdminService.checkPermission(user.id, moduleId, 'reject') ||
      (isMrsQcSpecialist &&
        SystemAdminService.checkPermission(user.id, ModuleId.QUALITY_CONTROL, 'reject'));
    let canFinalApprove = SystemAdminService.checkPermission(user.id, moduleId, 'finalApprove');

    const explicitPerm = (user.permissions || []).find((p: any) => p.moduleId === moduleId);
    const isReadOnlyInModule =
      !isSystemAdmin &&
      !isMrsQcSpecialist &&
      canView &&
      !canCreate &&
      !canEdit &&
      !canSend &&
      !canApprove &&
      !canReject &&
      !canFinalApprove;

    if (isReadOnlyInModule) {
      return [];
    }

    // Strict override for Employer's Expert and Unit Supervisor
    const resolvedOrgType = userOrgType || SystemAdminService.getOrganization(user.orgId)?.type;
    // Any user receiving a document should have the APPROVE (Confirm) and REJECT (Reject/Return) buttons active for internal workflow, unless explicitly disabled in Permission Matrix.
    if (isAssignee) {
      if (explicitPerm?.canApprove !== false) canApprove = true;
      if (explicitPerm?.canReject !== false) canReject = true;
    }

    if (isLetter && isPMOrWorkshopManager && isInUserOrg) {
      if (explicitPerm?.canApprove !== false) canApprove = true;
    }

    if (resolvedOrgType === OrganizationType.EMPLOYER && !isSystemAdmin) {
      if (isExpert || isUnitSupervisor) {
        canFinalApprove = false;
      }
    }

    // For Estimate items, if explicitly assigned to the user, activate approval unless explicitly disabled
    if (isEstimate && isAssignee) {
      if (explicitPerm?.canApprove !== false) canApprove = true;
    }

    const isWorkPermitForLockout =
      'contractorDcc' in item ||
      (item as any).module === 'PERMITS' ||
      (item as any).module === 'permits';

    // Unified sender lockout rule: once a user performs a handover action (submit, reassign, send, reject, return, or approve with assignee),
    // they lose active custody and cannot perform any more actions unless it is explicitly assigned back to them
    // OR they are an org authority (PM / Workshop Manager) who just performed an internal APPROVE and now needs to execute external transfer.
    if (!isSystemAdmin && (item.workflowHistory || []).length > 0) {
      const lastEvent = WorkflowService.getLastHandoverEvent(item.workflowHistory);
      if (lastEvent && lastEvent.actorUserId === user.id && lastEvent.action !== 'UNFREEZE_BY_VARIATION') {
        if (!isAssignee && !(isWorkPermitForLockout && isInUserOrg && (isPMOrWorkshopManager || isOrgAuthority))) {
          const isDraftSave =
            status === WorkflowStatus.DRAFT &&
            (lastEvent.action === 'CREATE' ||
              lastEvent.action === 'SAVE' ||
              lastEvent.action === 'UPDATE' ||
              lastEvent.action === 'CREATE_DAILY_REPORT' ||
              lastEvent.action === 'EDIT_DAILY_REPORT');

          const isInternalApprovedPendingSend =
            (status === WorkflowStatus.APPROVED_INTERNAL ||
              status === WorkflowStatus.APPROVED_BY_CONSULTANT ||
              status === WorkflowStatus.APPROVED_BY_EMPLOYER) &&
            isInUserOrg &&
            (isPMOrWorkshopManager || isOrgAuthority) &&
            (lastEvent.action === 'APPROVE' || lastEvent.action === 'SIGN');

          if (!isDraftSave && !isInternalApprovedPendingSend) {
            return [];
          }
        }
      }
    }

    switch (status) {
      case WorkflowStatus.DRAFT:
        // For Adjustments, an unassigned DRAFT owned by a creator belongs exclusively to that creator (or System Admin)
        // until submitted or explicitly reassigned — preventing non-creator supervisors/managers from prematurely approving or hijacking it.
        if (isAdjustment && !cleanAssigneeId && item.createdById && !isCreator && !isSystemAdmin) {
          break;
        }

        // In DRAFT, if unassigned: Creator, org authority, or user with create/send/edit in current org can submit/reassign
        if (
          isCreator ||
          isAssignee ||
          isSystemAdmin ||
          isOrgAuthority ||
          isAuthority ||
          (!item.createdById && (canSend || canCreate || canEdit))
        ) {
          if (!actions.includes('SUBMIT')) actions.push('SUBMIT');
          if (!actions.includes('REASSIGN')) actions.push('REASSIGN');
        }

        // Allow APPROVE in DRAFT only if user has approval rights AND is authority/manager/assignee (NOT expert)
        const isActorPMOrWMInDraft = isSystemAdmin || isProjectManager || isWorkshopManager || isOrgManager;
        if ((isAssignee || isAuthority || isSystemAdmin || isActorPMOrWMInDraft) && (canApprove || isActorPMOrWMInDraft) && !isExpert) {
          if (!actions.includes('APPROVE')) actions.push('APPROVE');
        }
        break;

      case WorkflowStatus.IN_REVIEW:
        {
          // Assignee (or org authority when unassigned) can Approve, Reject, Reassign
          const isActorPMOrWMInReview = isSystemAdmin || isProjectManager || isWorkshopManager || isOrgManager;
          if (isAssignee || isSystemAdmin || (!cleanAssigneeId && (isAuthority || isOrgAuthority || isActorPMOrWMInReview))) {
            if (canApprove || isActorPMOrWMInReview) actions.push('APPROVE');
            if (canReject && (isAssignee || isAuthority || isActorPMOrWMInReview)) actions.push('REJECT');
            if (canEdit || canSend || isExpert || isAssignee) actions.push('REASSIGN');
          }
        }
        break;

      case WorkflowStatus.REJECTED:
        const wasReturnedFromExternal = (item.workflowHistory || []).some((ev: any) => 
          ev.action === 'RETURN_TO_CONTRACTOR' || ev.action === 'RETURN_TO_CONSULTANT'
        );

        // If returned from external and NO assignee is set, ONLY ProjectManager, WorkshopManager, or Admin can act!
        if (wasReturnedFromExternal && !cleanAssigneeId && !isSystemAdmin && !isPMOrWorkshopManager) {
           break;
        }

        // If explicitly assigned, ONLY the Assignee or Admin can act!
        if (cleanAssigneeId && !isAssignee && !isSystemAdmin) {
           break;
        }

        if ((isCreator || isAssignee || isPMOrWorkshopManager || !item.createdById || isSystemAdmin || (isEstimate && userOrgType === OrganizationType.CONTRACTOR)) && (canSend || canCreate || canEdit)) {
          actions.push('SUBMIT');
          if (!actions.includes('REASSIGN')) actions.push('REASSIGN');
        }

        // Add APPROVE if supervisor/authority wants to move it up (or back to review)
        if (canApprove && (isAssignee || isAuthority || isSystemAdmin) && !isExpert) {
          if (!actions.includes('APPROVE')) {
            actions.push('APPROVE');
          }
        }

        // Add REJECT if supervisor/authority wants to return it internally within the same org
        if (canReject && (isAuthority || isAssignee)) {
          actions.push('REJECT');
        }
        break;
        
      case WorkflowStatus.APPROVED_INTERNAL:
        {
          const isLetter = 'letterNumber' in item || 'scope' in item;
          if (isLetter) {
            // Cross-organization sending for letters
            // Restrict SEND actions to PM or Workshop Manager (as requested by user)
            const isActorPMOrWM = isSystemAdmin || isProjectManager || isWorkshopManager || isOrgManager;
            if (isActorPMOrWM) {
              const orgType = userOrgType || SystemAdminService.getOrganization(user.orgId)?.type;
              if (orgType === OrganizationType.CONTRACTOR) {
                actions.push('SEND_TO_CONSULTANT');
                actions.push('SEND_TO_EMPLOYER');
              } else if (orgType === OrganizationType.CONSULTANT) {
                actions.push('SEND_TO_CONTRACTOR');
                actions.push('SEND_TO_EMPLOYER');
              } else if (orgType === OrganizationType.EMPLOYER) {
                actions.push('SEND_TO_CONTRACTOR');
                actions.push('SEND_TO_CONSULTANT');
              }
              actions.push('REJECT'); // To return internally
            }
          } else {
            // Standard logic for non-letter items (e.g., minutes/decisions/HSE/Execution/Planning/Drawings etc.)
            if (isSystemAdmin || (isPMOrWorkshopManager && (resolvedOrgType === OrganizationType.CONTRACTOR || userOrgType === OrganizationType.CONTRACTOR || (item as any).scope === 'EXTERNAL' || isExecution || isPlanning || isHse || isDrawing))) {
              actions.push('SEND_TO_CONSULTANT');
              if (resolvedOrgType !== OrganizationType.CONTRACTOR && userOrgType !== OrganizationType.CONTRACTOR) {
                actions.push('SEND_TO_EMPLOYER');
              }
              actions.push('REJECT');
            }
          }
        }
        break;

      // Phase 4B: Consultant Actions
      case WorkflowStatus.SENT_TO_CONSULTANT:
      case WorkflowStatus.IN_CONSULTANT_REVIEW:
        if (isAssignee || isSystemAdmin || isOrgManager || isAuthority || (isEstimate && !item.assigneeId) || isMinute || isStatement || isQC || isHse || isExecution || isPlanning || isDrawing) {
           if (isSystemAdmin || resolvedOrgType === OrganizationType.CONSULTANT || userOrgType === OrganizationType.CONSULTANT) {
             // 1. Reassign (Top-Down or Bottom-Up)
             if (canEdit || canSend) actions.push('REASSIGN');

             // 2. Internal Reject (within Consultant org before approval)
             if (canReject) {
               actions.push('REJECT');
             }

             // 3. Approve (PM / Workshop Manager approval unlocks SEND_TO_EMPLOYER & RETURN_TO_CONTRACTOR;
             //    Assigned Consultant Experts on Adjustments may also perform internal upward APPROVE to their supervisor/manager)
             const isConsultantAuthority = isSystemAdmin || isProjectManager || isWorkshopManager || isOrgManager || isAuthority;
             const isAssignedAdjConsultantExpert = isAdjustment && isAssignee && (canEdit || canSend);
             if (canApprove || isConsultantAuthority || isAssignedAdjConsultantExpert) {
               actions.push('APPROVE');
             }
           }
        }
        break;
        
      case WorkflowStatus.APPROVED_BY_CONSULTANT:
        // Only Consultant Manager / Project Manager / Site Manager can Send to Employer, Return to Contractor or Reject after Consultant approval
        if (isSystemAdmin || (isPMOrWorkshopManager && (resolvedOrgType === OrganizationType.CONSULTANT || userOrgType === OrganizationType.CONSULTANT))) {
          if (isLetter) {
            actions.push('SEND_TO_CONTRACTOR');
          }
          actions.push('SEND_TO_EMPLOYER');
          const isConsultantPMOrWorkshopManager = isSystemAdmin || isProjectManager || isWorkshopManager || isOrgManager;
          if (isConsultantPMOrWorkshopManager && !isLetter) {
            actions.push('RETURN_TO_CONTRACTOR');
          }
          actions.push('REJECT');
        }
        break;

      // --- Employer Workflow ---
      case WorkflowStatus.SENT_TO_EMPLOYER:
      case WorkflowStatus.IN_EMPLOYER_REVIEW:
        if (isAssignee || isSystemAdmin || isOrgManager || isAuthority || (isEstimate && !item.assigneeId) || isMinute || isStatement || isQC || isHse || isExecution || isPlanning || isDrawing) {
             if (isSystemAdmin || resolvedOrgType === OrganizationType.EMPLOYER || userOrgType === OrganizationType.EMPLOYER) {
                  // 1. Reassign (Top-Down or Bottom-Up)
                  if (canEdit || canSend) actions.push('REASSIGN');

                  // 2. Internal Reject (within Employer org before approval)
                  if (canReject) {
                    actions.push('REJECT');
                  }

                  // 3. Approve (Internal/Employer PM or WM review approval -> unlocks RETURN_TO_CONSULTANT & FINAL_APPROVE;
                  //    Assigned Employer Experts on Adjustments may also perform internal upward APPROVE to their supervisor/manager)
                  const isEmployerAuthority = isSystemAdmin || isProjectManager || isWorkshopManager || isOrgManager || isAuthority;
                  const isAssignedAdjEmployerExpert = isAdjustment && isAssignee && (canEdit || canSend);
                  if (canApprove || isEmployerAuthority || isAssignedAdjEmployerExpert) {
                       actions.push('APPROVE');
                  }
             }
        }
        break;

      case WorkflowStatus.APPROVED_BY_EMPLOYER:
        if (isAdjustment) {
          // Once Employer Site Manager / PM approves an Adjustment (Stage 15 -> APPROVED_BY_EMPLOYER),
          // ONLY Employer PM / Workshop Manager / Org Manager (or System Admin) may finalize (FINAL_APPROVE),
          // return to consultant, reassign, or reject — blocking Unit Supervisors (eHead) from interfering.
          const isEmployerPMOrWMForAdj = isSystemAdmin || isProjectManager || isWorkshopManager || isOrgManager;
          if (isEmployerPMOrWMForAdj && (isSystemAdmin || resolvedOrgType === OrganizationType.EMPLOYER || userOrgType === OrganizationType.EMPLOYER)) {
            if (canEdit || canSend) actions.push('REASSIGN');
            actions.push('RETURN_TO_CONSULTANT');
            if (canReject) actions.push('REJECT');
            if (canFinalApprove || isPMOrWorkshopManager) actions.push('FINAL_APPROVE');
          }
          break;
        }
        if (isAssignee || isSystemAdmin || isOrgManager || isAuthority || (isEstimate && !item.assigneeId) || isMinute || isStatement || isVariation || isQC || isHse || isExecution || isPlanning || isDrawing) {
             if (isSystemAdmin || resolvedOrgType === OrganizationType.EMPLOYER || userOrgType === OrganizationType.EMPLOYER) {
                  if (canEdit || canSend) actions.push('REASSIGN');

                  const isEmployerPMOrWorkshopManager = isSystemAdmin || isProjectManager || isWorkshopManager || isOrgManager;
                  if (isEmployerPMOrWorkshopManager) {
                    actions.push('RETURN_TO_CONSULTANT');
                  }
                  if (canReject) {
                    actions.push('REJECT');
                  }

                  if (isEmployerPMOrWorkshopManager && (canFinalApprove || isPMOrWorkshopManager)) {
                       actions.push('FINAL_APPROVE');
                  }
             }
        }
        break;
    }

    // Ensure all bulk actions (APPROVE, REJECT, REASSIGN, RETURN_TO_*, FINAL_APPROVE, SEND_TO_*) are available for Estimates when assigned to the user or within authorities
    if (isEstimate) {
      if (isAssignee || !item.assigneeId) {
        const uTitle = (user.jobTitle || "").trim();
        const uLevel = (user.jobLevel || "").trim();
        
        const isSupervisorOrManagerOrPM = 
          uTitle.includes("سرپرست") || uLevel.includes("سرپرست") ||
          uTitle.includes("مدیر پروژه") || uLevel.includes("مدیر پروژه") ||
          isPMOrWorkshopManager ||
          isSystemAdmin;
          
        if (isSupervisorOrManagerOrPM) {
          const estActions: WorkflowAction[] = [];
          if (canReject) estActions.push('REJECT');
          if (canEdit || canSend) estActions.push('REASSIGN');
          
          if (resolvedOrgType === OrganizationType.EMPLOYER || userOrgType === OrganizationType.EMPLOYER) {
            if (status === WorkflowStatus.APPROVED_BY_EMPLOYER) {
              if (canFinalApprove || isPMOrWorkshopManager || isSystemAdmin) {
                estActions.push('FINAL_APPROVE');
              }
              if (isPMOrWorkshopManager || isSystemAdmin) {
                estActions.push('RETURN_TO_CONSULTANT');
              }
            } else {
              if (canApprove || isPMOrWorkshopManager || isSystemAdmin) {
                estActions.push('APPROVE');
              }
            }
          } else if (resolvedOrgType === OrganizationType.CONSULTANT || userOrgType === OrganizationType.CONSULTANT) {
            if (status === WorkflowStatus.APPROVED_BY_CONSULTANT) {
              if (isPMOrWorkshopManager || isSystemAdmin) {
                estActions.push('RETURN_TO_CONTRACTOR');
              }
              if (canSend || isPMOrWorkshopManager || isSystemAdmin) {
                estActions.push('SEND_TO_EMPLOYER');
              }
            } else if (canApprove || isPMOrWorkshopManager || isSystemAdmin) {
              estActions.push('APPROVE');
            }
          } else {
            if (status === WorkflowStatus.APPROVED_INTERNAL) {
              if (canSend || isPMOrWorkshopManager || isSystemAdmin) {
                estActions.push('SEND_TO_CONSULTANT');
              }
            } else if (canApprove || isPMOrWorkshopManager || isSystemAdmin) {
              estActions.push('APPROVE');
            }
          }
          return estActions;
        }
      }
    }

    let finalActions = actions;

    // Work Permit 6/6 Discipline Rules for Standard WorkflowActionToolbar
    if (isWorkPermitForLockout) {
      const permitDiscKeys = ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'];
      const allContractorDiscApproved = permitDiscKeys.every((k) =>
        Boolean((item as any)[`contractor${k}`]?.isApproved),
      );
      const allConsultantDiscApproved = permitDiscKeys.every((k) =>
        Boolean((item as any)[`consultant${k}`]?.isApproved),
      );

      const isContractorPhase =
        status === WorkflowStatus.DRAFT ||
        status === WorkflowStatus.IN_REVIEW ||
        status === WorkflowStatus.APPROVED_INTERNAL ||
        status === WorkflowStatus.REJECTED;

      const isContractorSideActor =
        isSystemAdmin ||
        resolvedOrgType === OrganizationType.CONTRACTOR ||
        userOrgType === OrganizationType.CONTRACTOR;

      if (isContractorPhase) {
        if (allContractorDiscApproved && isContractorSideActor && (isPMOrWorkshopManager || isOrgManager || isSystemAdmin)) {
          // Ensure SEND_TO_CONSULTANT is the primary action once 6/6 contractor disciplines are approved
          finalActions = ['SEND_TO_CONSULTANT'];
          if (canReject) {
            finalActions.push('REJECT');
          }
        } else {
          // Discipline engineers are assigned and approved directly inside the Work Permit form (Section 3);
          // do not show a redundant generic SUBMIT / REASSIGN modal button in the table row.
          finalActions = [];
        }
      }

      if (status === WorkflowStatus.SENT_TO_CONSULTANT || status === WorkflowStatus.IN_CONSULTANT_REVIEW) {
        const isConsultantSideActor =
          isSystemAdmin ||
          resolvedOrgType === OrganizationType.CONSULTANT ||
          userOrgType === OrganizationType.CONSULTANT;
        // Remove generic REASSIGN / SUBMIT / internal REJECT / APPROVE / FINAL_APPROVE from WorkflowActionToolbar
        // because Consultant discipline engineers are assigned inside Section 3 of the form,
        // the dedicated "تایید نهایی مشاور و صدور مجوز" button is rendered directly when 6/6 disciplines are approved,
        // and returning a Work Permit from Consultant uses RETURN_TO_CONTRACTOR.
        finalActions = finalActions.filter(
          (a) =>
            a !== 'REASSIGN' &&
            a !== 'SUBMIT' &&
            a !== 'REJECT' &&
            a !== 'APPROVE' &&
            a !== 'FINAL_APPROVE',
        );
        if (isConsultantSideActor && (isPMOrWorkshopManager || isOrgManager || isSystemAdmin)) {
          if (!finalActions.includes('RETURN_TO_CONTRACTOR')) {
            finalActions.push('RETURN_TO_CONTRACTOR');
          }
        }
      }
    }

    // Rule: Only PM and Workshop Manager can see external communication buttons (Send/Return),
    // AND they are strictly hidden BEFORE internal approval across ALL organizations & documents.
    const externalActions: WorkflowAction[] = [
      'SEND_TO_CONSULTANT', 
      'SEND_TO_EMPLOYER', 
      'RETURN_TO_CONTRACTOR', 
      'RETURN_TO_CONSULTANT'
    ];

    const isWorkPermitReadyForExternalSend =
      isWorkPermitForLockout &&
      ((['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'].every((k) =>
        Boolean((item as any)[`contractor${k}`]?.isApproved),
      ) &&
        (status === WorkflowStatus.DRAFT ||
          status === WorkflowStatus.IN_REVIEW ||
          status === WorkflowStatus.APPROVED_INTERNAL ||
          status === WorkflowStatus.REJECTED)) ||
        status === WorkflowStatus.SENT_TO_CONSULTANT ||
        status === WorkflowStatus.IN_CONSULTANT_REVIEW);

    const isApprovedStateForExternalTransfer =
      isWorkPermitReadyForExternalSend ||
      status === WorkflowStatus.APPROVED_INTERNAL ||
      status === WorkflowStatus.APPROVED_BY_CONSULTANT ||
      status === WorkflowStatus.APPROVED_BY_EMPLOYER;

    if (!isApprovedStateForExternalTransfer) {
      finalActions = finalActions.filter(a => !externalActions.includes(a));
    }

    if (!isPMOrWorkshopManager) {
      finalActions = finalActions.filter(a => !externalActions.includes(a));
    }

    // Role-based restrictions for FINAL_APPROVE & external actions: strictly PM / Workshop Manager / Org Manager / System Admin (not Unit Supervisors)
    if (!isPMOrWorkshopManager) {
      const restrictedActions: WorkflowAction[] = [
        'FINAL_APPROVE',
        ...externalActions
      ];
      finalActions = finalActions.filter(a => !restrictedActions.includes(a));
    }

    if (isExpert && !isPMOrWorkshopManager && !isLetter) {
      const isConsultantOrEmployer = resolvedOrgType === OrganizationType.CONSULTANT || resolvedOrgType === OrganizationType.EMPLOYER;
      finalActions = finalActions.filter(a => {
        if (a === 'REJECT' && isConsultantOrEmployer) return true;
        return a !== 'REJECT' && a !== 'RETURN_TO_CONTRACTOR' && a !== 'RETURN_TO_CONSULTANT';
      });
    }

    const isEmployerExpert = (resolvedOrgType === OrganizationType.EMPLOYER || userOrgType === OrganizationType.EMPLOYER) && !isSystemAdmin && !isPMOrWorkshopManager && (
      t.includes('کارشناس') || l.includes('کارشناس')
    );
    if (isEmployerExpert && !isLetter) {
      finalActions = finalActions.filter(a => {
        if (a === 'REJECT') return true;
        return a !== 'FINAL_APPROVE' && 
               a !== 'RETURN_TO_CONTRACTOR' && 
               a !== 'RETURN_TO_CONSULTANT';
      });
    }

    finalActions = finalActions.filter(a => a !== 'RESUBMIT');

    // Strict requirement: In Technical Office, Statements (both CBS and Unit-Price), Estimates, and project documents,
    // Contractor roles (including Project Manager and Workshop Manager) should NEVER be able to send directly to Employer.
    // They must send to Consultant (SEND_TO_CONSULTANT).
    if (!isSystemAdmin && (resolvedOrgType === OrganizationType.CONTRACTOR || userOrgType === OrganizationType.CONTRACTOR)) {
      if (!isLetter) {
        finalActions = finalActions.filter(a => a !== 'SEND_TO_EMPLOYER');
      }
    }

    if (isLetter) {
      finalActions = finalActions.filter(a => a !== 'RETURN_TO_CONTRACTOR' && a !== 'RETURN_TO_CONSULTANT');
    }

    const isWorkPermitItem =
      'contractorDcc' in item ||
      (item as any).module === 'PERMITS' ||
      (item as any).module === 'permits';
    if (isWorkPermitItem) {
      // Consultant is the final workflow station for Work Permits:
      // 1. Once approved by Consultant (or frozen), workflow is complete and no further workflow actions exist.
      // 2. Employer organization is strictly Read-Only on Work Permits.
      // 3. Work Permits are never sent to Employer (SEND_TO_EMPLOYER is never allowed).
      if (
        Boolean((item as any).isFinalFrozen) ||
        status === WorkflowStatus.APPROVED_BY_CONSULTANT ||
        status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
        (item as any).disciplineRoutingStage === 'ISSUED'
      ) {
        return [];
      }
      if (
        !isSystemAdmin &&
        (resolvedOrgType === OrganizationType.EMPLOYER || userOrgType === OrganizationType.EMPLOYER)
      ) {
        return [];
      }
      finalActions = finalActions.filter(
        (a) => a !== 'SEND_TO_EMPLOYER' && a !== 'RETURN_TO_CONSULTANT' && a !== 'UNFREEZE_BY_VARIATION',
      );

      const allContractorDisciplinesApproved = Boolean(
        (item as any).contractorDcc?.isApproved &&
          (item as any).contractorSurveyor?.isApproved &&
          (item as any).contractorCivil?.isApproved &&
          (item as any).contractorMechanical?.isApproved &&
          (item as any).contractorElectrical?.isApproved &&
          (item as any).contractorHse?.isApproved
      );
      const allConsultantDisciplinesApproved = Boolean(
        (item as any).consultantDcc?.isApproved &&
          (item as any).consultantSurveyor?.isApproved &&
          (item as any).consultantCivil?.isApproved &&
          (item as any).consultantMechanical?.isApproved &&
          (item as any).consultantElectrical?.isApproved &&
          (item as any).consultantHse?.isApproved
      );
      const isStrictSiteOrProjectManager =
        isSystemAdmin || isOrgManager || isProjectManager || isWorkshopManager;

      if (resolvedOrgType === OrganizationType.CONTRACTOR || userOrgType === OrganizationType.CONTRACTOR) {
        if (!allContractorDisciplinesApproved) {
          finalActions = finalActions.filter((a) => a !== 'SEND_TO_CONSULTANT' && a !== 'APPROVE');
        } else if (isStrictSiteOrProjectManager) {
          if (
            status === WorkflowStatus.IN_REVIEW ||
            status === WorkflowStatus.APPROVED_INTERNAL ||
            status === WorkflowStatus.DRAFT ||
            status === WorkflowStatus.REJECTED
          ) {
            if (!finalActions.includes('SEND_TO_CONSULTANT')) {
              finalActions.push('SEND_TO_CONSULTANT');
            }
          }
        } else {
          finalActions = finalActions.filter((a) => a !== 'SEND_TO_CONSULTANT' && a !== 'APPROVE');
        }
      } else if (resolvedOrgType === OrganizationType.CONSULTANT || userOrgType === OrganizationType.CONSULTANT) {
        if (!allConsultantDisciplinesApproved) {
          finalActions = finalActions.filter(
            (a) => a !== 'APPROVE' && a !== 'SEND_TO_EMPLOYER' && a !== 'FINAL_APPROVE'
          );
        } else if (isStrictSiteOrProjectManager) {
          if (
            status === WorkflowStatus.SENT_TO_CONSULTANT ||
            status === WorkflowStatus.IN_CONSULTANT_REVIEW
          ) {
            if (!finalActions.includes('APPROVE')) {
              finalActions.push('APPROVE');
            }
            if (!finalActions.includes('RETURN_TO_CONTRACTOR')) {
              finalActions.push('RETURN_TO_CONTRACTOR');
            }
          }
        } else {
          finalActions = finalActions.filter(
            (a) => a !== 'APPROVE' && a !== 'SEND_TO_EMPLOYER' && a !== 'FINAL_APPROVE'
          );
        }
      }
    }

    return finalActions;
  },

  // Perform an action
  performAction: (
    item: WorkflowItem, 
    action: WorkflowAction, 
    actor: SystemUser, 
    payload?: { 
      assigneeId?: string; 
      assigneeName?: string; 
      comment?: string; 
      targetOrgId?: string;
      signature?: string;
      attachSignature?: boolean;
      roleKey?: string;
      suppressNotification?: boolean;
    }
  ): WorkflowItem => {
    const userOrgType = SystemAdminService.getOrganization(actor.orgId)?.type;
    const allowedActions = WorkflowService.getAvailableActions(item, actor, userOrgType);
    
    if (!allowedActions.includes(action)) {
      const status = WorkflowService.getStatus(item);
      throw new Error(`شما مجاز به انجام اقدام "${WorkflowService.getActionLabel(action)}" در وضعیت فعلی این سند (${status}) نیستید یا سطح دسترسی لازم را ندارید.`);
    }

    const isSystemAdmin = actor.role === 'SYSTEM_ADMIN';
    const isActorManager = actor.role === 'ORG_MANAGER' || actor.role === 'ORG_ADMIN';
    const tActor = (actor.jobTitle || '').trim();
    const lActor = (actor.jobLevel || '').trim();
    const matchesActorRole = (str: string, roleName: string) => {
      if (!str) return false;
      return str.replace(/ك/g, 'ک').replace(/ي/g, 'ی').includes(roleName.replace(/ك/g, 'ک').replace(/ي/g, 'ی'));
    };
    const isActorWithAuthority =
      isSystemAdmin ||
      isActorManager ||
      matchesActorRole(tActor, 'مدیر پروژه') ||
      matchesActorRole(lActor, 'مدیر پروژه') ||
      matchesActorRole(tActor, 'مدیر طرح') ||
      matchesActorRole(lActor, 'مدیر طرح') ||
      matchesActorRole(tActor, 'نماینده') ||
      matchesActorRole(lActor, 'نماینده') ||
      matchesActorRole(tActor, 'مجری') ||
      matchesActorRole(lActor, 'مجری') ||
      matchesActorRole(tActor, 'سرپرست کارگاه') ||
      matchesActorRole(lActor, 'سرپرست کارگاه') ||
      matchesActorRole(tActor, 'سرپرست نظارت') ||
      matchesActorRole(lActor, 'سرپرست نظارت') ||
      matchesActorRole(tActor, 'رئیس کارگاه') ||
      matchesActorRole(lActor, 'رئیس کارگاه') ||
      matchesActorRole(tActor, 'مدیر کارگاه') ||
      matchesActorRole(lActor, 'مدیر کارگاه') ||
      matchesActorRole(tActor, 'ناظر مقیم') ||
      matchesActorRole(lActor, 'ناظر مقیم');
    const itemCurrentOrgId = (item as any).currentOrgId || (item as any).ownerOrgId;
    
    // Inter-Org Lock: Cannot perform action if item is not in user's org
    if (!isSystemAdmin && itemCurrentOrgId && itemCurrentOrgId !== actor.orgId) {
      throw new Error(`سند جاری در سازمان شما (OrgId: ${actor.orgId}) قرار ندارد و در سازمان ${itemCurrentOrgId} است.`);
    }

    // Strict Rule: External letters (نامه‌های برون‌سازمانی) can strictly only be signed and sent by Project Manager or Workshop Manager
    const isExternalLetter = (item as any).scope === 'EXTERNAL';
    if (isExternalLetter && !isSystemAdmin) {
      const isPM = actor.role === 'ORG_MANAGER' || actor.role === 'ORG_ADMIN' || tActor.includes('مدیر پروژه') || lActor.includes('مدیر پروژه') || tActor.includes('مدیر طرح') || lActor.includes('مدیر طرح');
      const isWM = tActor.includes('سرپرست کارگاه') || lActor.includes('سرپرست کارگاه') || tActor.includes('سرپرست نظارت') || lActor.includes('سرپرست نظارت') || tActor.includes('رئیس کارگاه') || lActor.includes('رئیس کارگاه') || tActor.includes('مدیر کارگاه') || lActor.includes('مدیر کارگاه');
      if (!isPM && !isWM) {
        if (action === 'SIGN' || action === 'SEND_TO_CONSULTANT' || action === 'SEND_TO_EMPLOYER' || action === 'FINAL_APPROVE') {
          throw new Error('امضا و ارسال نامه‌های برون‌سازمانی انحصاراً توسط سرپرست کارگاه یا مدیر پروژه مجاز می‌باشد.');
        }
      }
    }

    // Validate assignee org consistency for intra-org actions (prevents cross-org deadlock where assigneeId
    // belongs to another organization while currentOrgId remains in actor's org).
    const isIntraOrgAssignmentAction =
      action === 'SUBMIT' || action === 'RESUBMIT' || action === 'REASSIGN' || action === 'APPROVE';
    if (!isSystemAdmin && isIntraOrgAssignmentAction && payload?.assigneeId) {
      const assigneeUser = SystemAdminService.getUsers().find(u => u.id === payload?.assigneeId);
      if (assigneeUser && assigneeUser.orgId && assigneeUser.orgId !== actor.orgId) {
        throw new Error(
          'در اقدامات ارجاع و تایید داخلی، گیرنده باید از کاربران هم‌سازمان شما باشد؛ برای ارسال به سازمان بعدی پس از تایید داخلی از گزینه ارسال به مشاور یا کارفرما استفاده نمایید.'
        );
      }
    }

    const currentStatus = WorkflowService.getStatus(item);
    let nextStatus = currentStatus;
    let nextOrgId = (item as any).currentOrgId || (item as any).ownerOrgId; // Default to current
    
    const isEstimate = 'unitPrice' in item && 'quantity' in item;
    const isLetter = 'letterNumber' in item || 'scope' in item;

    // State transitions
    switch (action) {
      case 'SUBMIT':
      case 'RESUBMIT':
        if (!payload?.assigneeId && !isEstimate) throw new Error('Assignee is required for Submit/Resubmit');
        if (userOrgType === OrganizationType.CONSULTANT && nextOrgId === actor.orgId) {
          nextStatus = WorkflowStatus.IN_CONSULTANT_REVIEW;
        } else if (userOrgType === OrganizationType.EMPLOYER && nextOrgId === actor.orgId) {
          nextStatus = WorkflowStatus.IN_EMPLOYER_REVIEW;
        } else {
          nextStatus = WorkflowStatus.IN_REVIEW;
        }
        break;
      case 'REASSIGN':
        if (!payload?.assigneeId) throw new Error('Assignee is required for Reassign');
        if (currentStatus === WorkflowStatus.DRAFT) {
          nextStatus = WorkflowStatus.IN_REVIEW;
        } else if (currentStatus === WorkflowStatus.SENT_TO_CONSULTANT) {
          nextStatus = WorkflowStatus.IN_CONSULTANT_REVIEW;
        } else if (currentStatus === WorkflowStatus.SENT_TO_EMPLOYER) {
          nextStatus = WorkflowStatus.IN_EMPLOYER_REVIEW;
        } else {
          nextStatus = currentStatus;
        }
        break;
      case 'APPROVE':
        // For Adjustment records, non-manager roles (Experts & Unit Supervisors) MUST select an intra-org recipient
        // so internal review approval routes upward cleanly and never unlocks external send or final approval.
        if ('periods' in item && !isActorWithAuthority && !payload?.assigneeId) {
          throw new Error('برای تایید کارشناسی یا سرپرست واحد، انتخاب گیرنده بعدی در سازمان (سرپرست واحد یا سرپرست کارگاه) الزامی است.');
        }
        // For letters approved by an authority (PM / Workshop Manager / Org Manager):
        // It always achieves internal approval (APPROVED_INTERNAL / APPROVED_BY_CONSULTANT)
        // so that the Send to Consultant / Send to Employer buttons can be unlocked!
        if (isLetter && isActorWithAuthority) {
          if (userOrgType === OrganizationType.CONSULTANT) {
            nextStatus = WorkflowStatus.APPROVED_BY_CONSULTANT;
          } else {
            nextStatus = WorkflowStatus.APPROVED_INTERNAL;
          }
        } else if (payload?.assigneeId) {
          if (currentStatus === WorkflowStatus.REJECTED || currentStatus === WorkflowStatus.DRAFT) {
            if (userOrgType === OrganizationType.CONSULTANT) {
              nextStatus = WorkflowStatus.IN_CONSULTANT_REVIEW;
            } else if (userOrgType === OrganizationType.EMPLOYER) {
              nextStatus = WorkflowStatus.IN_EMPLOYER_REVIEW;
            } else {
              nextStatus = WorkflowStatus.IN_REVIEW;
            }
          } else if (currentStatus === WorkflowStatus.SENT_TO_CONSULTANT) {
            nextStatus = WorkflowStatus.IN_CONSULTANT_REVIEW;
          } else if (currentStatus === WorkflowStatus.SENT_TO_EMPLOYER) {
            nextStatus = WorkflowStatus.IN_EMPLOYER_REVIEW;
          }
            // Otherwise status remains the same (e.g. IN_REVIEW), just assignee changes
        } else {
             // No assignee provided.
             if (currentStatus === WorkflowStatus.DRAFT || currentStatus === WorkflowStatus.IN_REVIEW || currentStatus === WorkflowStatus.REJECTED) {
                if (userOrgType === OrganizationType.CONSULTANT) {
                   if (isActorWithAuthority) {
                      nextStatus = WorkflowStatus.APPROVED_BY_CONSULTANT;
                   } else {
                      nextStatus = WorkflowStatus.IN_CONSULTANT_REVIEW;
                   }
                } else if (userOrgType === OrganizationType.EMPLOYER) {
                   if (isActorWithAuthority) {
                      nextStatus = isLetter ? WorkflowStatus.APPROVED_INTERNAL : WorkflowStatus.APPROVED_BY_EMPLOYER;
                   } else {
                      nextStatus = WorkflowStatus.IN_EMPLOYER_REVIEW;
                   }
                } else {
                   if (isActorWithAuthority) {
                      nextStatus = WorkflowStatus.APPROVED_INTERNAL;
                   } else {
                      nextStatus = WorkflowStatus.IN_REVIEW;
                   }
                }
             } else if (currentStatus === WorkflowStatus.SENT_TO_CONSULTANT || currentStatus === WorkflowStatus.IN_CONSULTANT_REVIEW) {
                 // Consultant Logic:
                 // If Manager approves without assignee -> Final Consultant Approval
                 if (isActorWithAuthority) {
                     nextStatus = WorkflowStatus.APPROVED_BY_CONSULTANT;
                 } else {
                     // Expert approves -> Internal (Stay in Review)
                     nextStatus = WorkflowStatus.IN_CONSULTANT_REVIEW;
                 }
             } else if (currentStatus === WorkflowStatus.SENT_TO_EMPLOYER || currentStatus === WorkflowStatus.IN_EMPLOYER_REVIEW) {
                 // Employer Logic:
                 // If Manager/PM/WM approves without assignee -> APPROVED_BY_EMPLOYER (unlocks RETURN_TO_CONSULTANT & FINAL_APPROVE)
                 if (isActorWithAuthority) {
                     nextStatus = WorkflowStatus.APPROVED_BY_EMPLOYER;
                 } else {
                     nextStatus = WorkflowStatus.IN_EMPLOYER_REVIEW;
                 }
             }
        }
        break;

      case 'FINAL_APPROVE':
        // Phase 4D: Final Freeze
        if (userOrgType !== OrganizationType.EMPLOYER && !isSystemAdmin) {
          throw new Error('تایید نهایی فقط توسط کارفرما یا مدیر سیستم امکان‌پذیر است.');
        }
        // Permission check is already done in getAvailableActions via canFinalApprove
        if (itemCurrentOrgId !== actor.orgId && !isSystemAdmin) {
          throw new Error('تایید نهایی فقط در سازمان کارفرما امکان‌پذیر است.');
        }
        if ((item as any).isFinalFrozen) {
          throw new Error('سند قبلاً قطعی شده است.');
        }
        // Keep the canonical employer-approved status (APPROVED_BY_EMPLOYER + isFinalFrozen: true)
        // for Adjustments, Technical Minutes, Statements, Estimates, and Variations instead of reverting to APPROVED_INTERNAL.
        const finalProfile = WorkflowService.resolveDocumentProfile(item);
        nextStatus =
          'periods' in item ||
          finalProfile.isTechMinute ||
          finalProfile.isStatement ||
          finalProfile.isAdjustment ||
          finalProfile.isEstimate ||
          finalProfile.isVariation
            ? WorkflowStatus.APPROVED_BY_EMPLOYER
            : WorkflowStatus.APPROVED_INTERNAL;
        break;
      case 'UNFREEZE_BY_VARIATION': {
        // Phase 4D: Unfreeze
        if (!(item as any).isFinalFrozen) throw new Error('سند فریز نشده است.');

        const unfreezeProfile = WorkflowService.resolveDocumentProfile(item);
        if (unfreezeProfile.isTechMinute || unfreezeProfile.isStatement || unfreezeProfile.isAdjustment) {
          throw new Error(
            unfreezeProfile.isAdjustment
              ? 'بازگشایی مستقیم صورت‌وضعیت تعدیل تایید نهایی‌شده مجاز نیست (جهت حفظ اسنپ‌شات مالی، سوابق پرداخت و زنجیره کسر علی‌الحساب). برای هرگونه اصلاح یا تسویه بعدی، صورت‌وضعیت تعدیل «مابه‌التفاوت» صادر نمایید.'
              : 'بازگشایی مستقیم صورت‌جلسات و صورت‌وضعیت‌های تایید نهایی‌شده مجاز نیست. لطفاً از دکمه «اصلاح قانونی» (صورت‌جلسه اصلاحی +/-، نسخه تجدیدنظر Rev یا متمم قطعی ماده ۴۰) استفاده نمایید.',
          );
        }
        
        // Strict Permission Check: Only Employer Manager/Admin or System Admin or Employer Authority (e.g. Project Manager, Workshop Supervisor)
        if (userOrgType !== OrganizationType.EMPLOYER && !isSystemAdmin) throw new Error('بازگشایی فقط توسط کارفرما یا مدیر سیستم امکان‌پذیر است.');
        
        const isActorPMOrWM = isSystemAdmin || 
                         actor.role === 'ORG_MANAGER' || actor.role === 'ORG_ADMIN' ||
                         (actor.jobTitle || '').includes('مدیر پروژه') || (actor.jobLevel || '').includes('مدیر پروژه') ||
                         (actor.jobTitle || '').includes('سرپرست کارگاه') || (actor.jobLevel || '').includes('سرپرست کارگاه');

        if (!isActorPMOrWM) throw new Error('بازگشایی فقط توسط مدیران ارشد، مدیر پروژه، سرپرست کارگاه یا مدیر سیستم امکان‌پذیر است.');
        
        if (itemCurrentOrgId !== actor.orgId && !isSystemAdmin) throw new Error('بازگشایی فقط در سازمان کارفرما یا برای مدیر سیستم امکان‌پذیر است.');
        if (!payload?.comment?.trim()) throw new Error('دلیل بازگشایی الزامی است.');

        nextStatus = WorkflowStatus.IN_EMPLOYER_REVIEW; // Send back to employer review to allow edits
        break;
      }
      case 'REJECT':
        nextStatus = WorkflowStatus.REJECTED;
        if (!payload?.comment?.trim()) throw new Error('Comment is required for Reject');
        if (payload?.targetOrgId) {
          nextOrgId = payload.targetOrgId;
        } else if (
          ('contractorDcc' in item || (item as any).module === 'PERMITS' || (item as any).module === 'permits') &&
          userOrgType === OrganizationType.CONSULTANT
        ) {
          const projectContractorOrg = WorkflowService.resolveTargetOrgForAction(item, 'RETURN_TO_CONTRACTOR', actor);
          nextOrgId = projectContractorOrg?.id || (item as any).ownerOrgId || nextOrgId;
        }
        break;

      // Phase 4B Actions (Project-Aware Target Organization Resolution)
      case 'SEND_TO_CONSULTANT': {
        nextStatus = WorkflowStatus.SENT_TO_CONSULTANT;
        const projectConsultantOrg = WorkflowService.resolveTargetOrgForAction(item, action, actor);
        const resolvedConsultantTarget =
          projectConsultantOrg?.id ||
          payload?.targetOrgId ||
          (isLetter ? (item as any).receiverOrgId : undefined);
        if (!resolvedConsultantTarget) throw new Error('سازمان مهندسین مشاور برای این پروژه تعریف نشده است.');
        if (!payload?.assigneeId && !isLetter && !isEstimate) {
          const fallbackRec = WorkflowService.getEligibleRecipientsForAction(item, action, actor);
          if (fallbackRec.defaultAssigneeId) {
            payload = { ...payload, assigneeId: fallbackRec.defaultAssigneeId };
          } else {
            throw new Error('انتخاب گیرنده در سازمان مشاور الزامی است.');
          }
        }
        nextOrgId = resolvedConsultantTarget;
        break;
      }

      case 'SEND_TO_EMPLOYER': {
        nextStatus = WorkflowStatus.SENT_TO_EMPLOYER;
        const projectEmployerOrg = WorkflowService.resolveTargetOrgForAction(item, action, actor);
        const resolvedEmployerTarget =
          projectEmployerOrg?.id ||
          payload?.targetOrgId ||
          (isLetter ? (item as any).receiverOrgId : undefined);
        if (!resolvedEmployerTarget) throw new Error('سازمان کارفرما برای این پروژه تعریف نشده است.');
        if (!payload?.assigneeId && !isLetter && !isEstimate) {
          const fallbackRec = WorkflowService.getEligibleRecipientsForAction(item, action, actor);
          if (fallbackRec.defaultAssigneeId) {
            payload = { ...payload, assigneeId: fallbackRec.defaultAssigneeId };
          } else {
            throw new Error('انتخاب گیرنده در سازمان کارفرما الزامی است.');
          }
        }
        nextOrgId = resolvedEmployerTarget;
        break;
      }

      case 'SEND_TO_CONTRACTOR': {
        nextStatus = WorkflowStatus.IN_REVIEW;
        const projectContractorOrg = WorkflowService.resolveTargetOrgForAction(item, action, actor);
        const resolvedContractorTarget =
          projectContractorOrg?.id ||
          payload?.targetOrgId ||
          (isLetter ? (item as any).receiverOrgId : undefined);
        if (!resolvedContractorTarget) throw new Error('سازمان پیمانکار برای این پروژه تعریف نشده است.');
        if (!payload?.assigneeId && !isLetter && !isEstimate) {
          const fallbackRec = WorkflowService.getEligibleRecipientsForAction(item, action, actor);
          if (fallbackRec.defaultAssigneeId) {
            payload = { ...payload, assigneeId: fallbackRec.defaultAssigneeId };
          } else {
            throw new Error('انتخاب گیرنده در سازمان پیمانکار الزامی است.');
          }
        }
        nextOrgId = resolvedContractorTarget;
        break;
      }

      case 'RETURN_TO_CONTRACTOR': {
        nextStatus = WorkflowStatus.REJECTED;
        const projectContractorOrg = WorkflowService.resolveTargetOrgForAction(item, action, actor);
        const ownerOrgId = (item as any).ownerOrgId;
        const validOwnerOrg =
          ownerOrgId && ownerOrgId !== 'org-contractor' ? ownerOrgId : undefined;
        nextOrgId =
          projectContractorOrg?.id ||
          payload?.targetOrgId ||
          validOwnerOrg ||
          ownerOrgId;
        if (!payload?.comment?.trim()) throw new Error('ثبت علت عودت به پیمانکار الزامی است.');
        const isWorkPermitReturn =
          'contractorDcc' in item ||
          (item as any).module === 'PERMITS' ||
          (item as any).module === 'permits';
        if (isWorkPermitReturn && !payload?.assigneeId) {
          const fallbackRec = WorkflowService.getEligibleRecipientsForAction(item, action, actor);
          if (fallbackRec.defaultAssigneeId) {
            payload = { ...payload, assigneeId: fallbackRec.defaultAssigneeId };
          }
        }
        break;
      }

      case 'SIGN':
        if (isLetter && (item as any).scope === 'EXTERNAL') {
          nextStatus = WorkflowStatus.APPROVED_INTERNAL;
        } else {
          nextStatus = currentStatus;
        }
        break;

      case 'RETURN_TO_CONSULTANT': {
        nextStatus = WorkflowStatus.IN_CONSULTANT_REVIEW;
        const projectConsultantOrg = WorkflowService.resolveTargetOrgForAction(item, action, actor);
        const resolvedConsultantId = projectConsultantOrg?.id || payload?.targetOrgId;
        if (!resolvedConsultantId) throw new Error('سازمان مهندسین مشاور برای عودت یافت نشد.');
        nextOrgId = resolvedConsultantId;
        if (!payload?.comment?.trim()) throw new Error('ثبت علت عودت به مشاور الزامی است.');
        break;
      }
    }

    // Authoritative resolution of Actor Identity, Organization, and Job Title from HR Dossier
    const hrProfile = HRService.getUserHRProfile(actor);
    const actorOrg = hrProfile.organization || (actor.orgId ? SystemAdminService.getOrganization(actor.orgId) : undefined);
    const actorName = formatUserDisplayFormal({ ...actor, fullName: hrProfile.fullName || actor.fullName }, actorOrg);
    
    const orgType = hrProfile.orgType || actorOrg?.type || (actor as any)?.orgType;
    const titleLower = ((hrProfile.jobTitle || actor.jobTitle || '') + ' ' + (hrProfile.jobLevel || actor.jobLevel || '')).toLowerCase();

    let resolvedRoleKey = (payload as any)?.roleKey || hrProfile.roleKey;
    const actorRoleUpper = (actor?.role || '').toUpperCase();
    if (!resolvedRoleKey) {
      if (orgType === OrganizationType.CONTRACTOR) {
        if (titleLower.includes('سرپرست کارگاه') || titleLower.includes('مدیر پروژه') || titleLower.includes('رئیس کارگاه') || titleLower.includes('مدیر کارگاه') || actorRoleUpper === 'ORG_ADMIN' || actorRoleUpper === 'ORG_MANAGER') {
          resolvedRoleKey = 'contractor_site';
        } else if (titleLower.includes('سرپرست واحد') || titleLower.includes('سرپرست دفتر') || titleLower.includes('رئیس دفتر') || titleLower.includes('مدیر دفتر') || titleLower.includes('رئیس واحد') || titleLower.includes('سرپرست دفتر فنی')) {
          resolvedRoleKey = 'contractor_head';
        } else {
          resolvedRoleKey = 'contractor_tech';
        }
      } else if (orgType === OrganizationType.CONSULTANT) {
        if (titleLower.includes('سرپرست واحد') || titleLower.includes('سرپرست گروه') || titleLower.includes('رئیس گروه') || titleLower.includes('مدیر واحد') || titleLower.includes('رئیس دفتر') || titleLower.includes('سرپرست دفتر فنی') || titleLower.includes('مسئول دفتر فنی')) {
          resolvedRoleKey = 'consultant_head';
        } else if (titleLower.includes('سرپرست نظارت') || titleLower.includes('سرپرست کارگاه') || titleLower.includes('مدیر پروژه') || titleLower.includes('مدیر نظارت') || titleLower.includes('رئیس نظارت') || titleLower.includes('مشاور') || titleLower.includes('رئیس کارگاه') || titleLower.includes('مدیر کارگاه') || titleLower.includes('ناظر مقیم') || actorRoleUpper === 'ORG_ADMIN' || actorRoleUpper === 'ORG_MANAGER') {
          resolvedRoleKey = 'consultant';
        } else {
          resolvedRoleKey = 'consultant_tech';
        }
      } else if (orgType === OrganizationType.EMPLOYER) {
        if (titleLower.includes('سرپرست کارگاه') || titleLower.includes('مدیر پروژه') || titleLower.includes('مدیر طرح') || titleLower.includes('نماینده') || titleLower.includes('مجری') || titleLower.includes('رئیس کارگاه') || titleLower.includes('مدیر کارگاه') || titleLower.includes('مدیر عامل') || titleLower.includes('کارفرما') || actorRoleUpper === 'ORG_ADMIN' || actorRoleUpper === 'ORG_MANAGER') {
          resolvedRoleKey = 'employer';
        } else if (titleLower.includes('سرپرست واحد') || titleLower.includes('مدیر گروه') || titleLower.includes('رئیس اداره') || titleLower.includes('سرپرست گروه') || titleLower.includes('مدیر واحد') || titleLower.includes('سرپرست دفتر') || titleLower.includes('رئیس دفتر')) {
          resolvedRoleKey = 'employer_head';
        } else {
          resolvedRoleKey = 'employer_tech';
        }
      } else {
        // Fallback ONLY when organization type is undefined
        resolvedRoleKey = 'contractor_tech';
      }
    }

    // Determine if this action requires a signature
    const isContractor = orgType === OrganizationType.CONTRACTOR || resolvedRoleKey?.startsWith('contractor') || resolvedRoleKey?.startsWith('permit') || (orgType !== OrganizationType.CONSULTANT && orgType !== OrganizationType.EMPLOYER && !titleLower.includes('مشاور') && !titleLower.includes('ناظر') && !titleLower.includes('کارفرما'));
    const isConsultant = !isContractor && (orgType === OrganizationType.CONSULTANT || resolvedRoleKey?.startsWith('consultant') || titleLower.includes('مشاور') || titleLower.includes('ناظر'));
    const isEmployer = !isContractor && !isConsultant && (orgType === OrganizationType.EMPLOYER || resolvedRoleKey?.startsWith('employer') || titleLower.includes('کارفرما'));

    let requiresSignature = false;
    if (action === 'REJECT') {
      requiresSignature = false;
    } else if (action === 'REASSIGN') {
      requiresSignature = true;
    } else if (isContractor) {
      const isExpert = resolvedRoleKey === 'contractor_tech' || resolvedRoleKey === 'permit_expert';
      const isHead = resolvedRoleKey === 'contractor_head' || resolvedRoleKey === 'permit_head';
      const isSite = resolvedRoleKey === 'contractor_site' || resolvedRoleKey === 'permit_site';
      
      if (isExpert) {
        requiresSignature = ['SUBMIT', 'RESUBMIT', 'APPROVE', 'SIGN', 'REPORT_SIGNATURE'].includes(action);
      } else if (isHead) {
        requiresSignature = ['APPROVE', 'SIGN', 'REPORT_SIGNATURE', 'SUBMIT', 'RESUBMIT'].includes(action);
      } else if (isSite) {
        requiresSignature = ['SEND_TO_CONSULTANT', 'APPROVE', 'SIGN', 'REPORT_SIGNATURE', 'SUBMIT', 'RESUBMIT'].includes(action);
      } else {
        requiresSignature = ['SUBMIT', 'RESUBMIT', 'SEND_TO_CONSULTANT', 'APPROVE', 'SIGN', 'REPORT_SIGNATURE'].includes(action);
      }
    } else if (isConsultant) {
      requiresSignature = ['APPROVE', 'SEND_TO_EMPLOYER', 'RETURN_TO_CONTRACTOR', 'SIGN', 'REPORT_SIGNATURE', 'SUBMIT', 'RESUBMIT'].includes(action);
    } else if (isEmployer) {
      requiresSignature = ['APPROVE', 'FINAL_APPROVE', 'RETURN_TO_CONSULTANT', 'SIGN', 'REPORT_SIGNATURE', 'SUBMIT', 'RESUBMIT'].includes(action);
    }

    let actorSignature: string | undefined = undefined;
    if (action === 'REJECT') {
      actorSignature = undefined;
    } else if (payload && ('attachSignature' in payload || 'signature' in payload)) {
      // User or UI explicitly provided payload parameters for signature attachment
      if (payload.attachSignature === false) {
        actorSignature = undefined;
      } else if (payload.signature && typeof payload.signature === 'string' && payload.signature.trim().length > 0) {
        actorSignature = payload.signature;
      } else {
        actorSignature = hrProfile.signature || HRService.getUserSignature(actor) || actor?.signature || HRService.generateDefaultSignature(actor);
      }
    } else if (requiresSignature) {
      actorSignature = hrProfile.signature || HRService.getUserSignature(actor) || actor?.signature || HRService.generateDefaultSignature(actor);
    }

    const now = Date.now();
    const actorIdentity = resolveFullUserIdentity(actor, {
      name: hrProfile.fullName || actor.fullName || actorName,
      title: hrProfile.jobTitle || actor.jobTitle || hrProfile.jobLevel || actor.jobLevel,
      orgId: hrProfile.orgId || actor.orgId,
      orgName: actorOrg?.name,
      orgType,
    });

    const rawAssigneeId = (payload?.assigneeId || '').trim();
    const rawAssigneeName = (payload?.assigneeName || '').trim();
    let resolvedAssignee: ReturnType<typeof resolveFullUserIdentity> | null = null;
    if (rawAssigneeId.includes(',')) {
      const ids = rawAssigneeId.split(',').map((s) => s.trim()).filter(Boolean);
      const list = ids.map((id) => resolveFullUserIdentity(id));
      resolvedAssignee = {
        userId: rawAssigneeId,
        fullName: list.map((r) => r.fullName).join('، '),
        jobTitle: list.map((r) => r.jobTitle).filter(Boolean).join('، '),
        orgName: Array.from(new Set(list.map((r) => r.orgName).filter(Boolean))).join('، '),
        displayLabel: list.map((r) => r.displayLabel).join(' | '),
      };
    } else if (rawAssigneeId || rawAssigneeName) {
      resolvedAssignee = resolveFullUserIdentity(rawAssigneeId || undefined, {
        name: rawAssigneeName || undefined,
      });
    }

    const finalSignature =
      action === 'REJECT' || payload?.attachSignature === false
        ? undefined
        : actorSignature || hrProfile.signature;

    const event: WorkflowEvent = {
        id: safeRandomUUID(),
        timestamp: now,
        action,
        fromStatus: currentStatus,
        toStatus: nextStatus,
        actorUserId: actor.id,
        actorName: actorIdentity.fullName,
        actorTitle: actorIdentity.jobTitle || (actor.role === 'ORG_ADMIN' ? 'مدیر پروژه' : (actor.role === 'ORG_MANAGER' ? 'سرپرست کارگاه' : actorOrg?.name)) || 'کاربر سیستم',
        actorOrgId: actorIdentity.orgId || hrProfile.orgId || actor.orgId,
        actorOrgName: actorIdentity.orgName || actorOrg?.name || undefined,
        actorOrgType: orgType,
        roleKey: resolvedRoleKey,
        role: actor.role,
        assigneeUserId: payload?.assigneeId,
        assigneeName: resolvedAssignee?.displayLabel || payload?.assigneeName,
        assigneeTitle: resolvedAssignee?.jobTitle || undefined,
        assigneeOrgId: resolvedAssignee?.orgId || undefined,
        assigneeOrgName: resolvedAssignee?.orgName || undefined,
        comment: payload?.comment,
        signature: finalSignature,
        signatureDate: finalSignature ? formatSignatureDate(now) : undefined,
    };

    // Update item
    const updatedItem = { ...item } as any;
    if ('ncrNumber' in item) {
      if (action === 'REJECT') {
        updatedItem.status = 'REJECTED';
      }
    } else {
      updatedItem.status = nextStatus;
    }
    updatedItem.workflowStatus = nextStatus;
    updatedItem.currentOrgId = nextOrgId;
    updatedItem.updatedAt = now;
    
    // Phase 4D: Freeze logic
    if (action === 'FINAL_APPROVE') {
      updatedItem.isFinalFrozen = true;
    } else if (action === 'UNFREEZE_BY_VARIATION') {
      updatedItem.isFinalFrozen = false;
      updatedItem.assigneeId = actor.id; // Assign to the person who unfroze it
    }

    if (action === 'SUBMIT' || action === 'RESUBMIT' || action === 'REASSIGN' || 
        action === 'SEND_TO_CONSULTANT' || action === 'SEND_TO_EMPLOYER' || action === 'SEND_TO_CONTRACTOR') {
      updatedItem.assigneeId = payload?.assigneeId;
    } else if (action === 'APPROVE') {
        // If assignee provided, set it. If not, clear it (Approved Internal)
        updatedItem.assigneeId = payload?.assigneeId;
    } else if (action === 'RETURN_TO_CONTRACTOR' || action === 'RETURN_TO_CONSULTANT') {
      updatedItem.assigneeId = payload?.assigneeId || undefined;
    } else if (action === 'REJECT') {
      updatedItem.assigneeId = payload?.assigneeId || undefined;
    } else if (action === 'FINAL_APPROVE') {
        updatedItem.assigneeId = undefined; // Clear assignee
    }

    if (!updatedItem.assigneeId) {
      updatedItem.assigneeName = undefined;
    } else if (action === 'UNFREEZE_BY_VARIATION') {
      updatedItem.assigneeName = actorIdentity.displayLabel;
    } else if (resolvedAssignee) {
      updatedItem.assigneeName = resolvedAssignee.displayLabel;
    } else if (payload?.assigneeName) {
      updatedItem.assigneeName = payload.assigneeName;
    }

    let historyCopy = [...(item.workflowHistory || []), event];

    if (payload && payload.attachSignature === false && action !== 'REASSIGN') {
      // If the actor explicitly executes a non-reassign action without attaching a signature, clear any existing signatures of this actor
      historyCopy = historyCopy.map(entry => {
        if (entry.id === event.id) return entry;
        const isSameActor = entry.actorUserId === actor.id;
        if (isSameActor) {
          return { ...entry, signature: undefined };
        }
        return entry;
      });
    }

    if (action === 'RETURN_TO_CONTRACTOR') {
      // When a document is returned to the contractor, clear ALL signatures in history except the current return action
      historyCopy = historyCopy.map(entry => {
        if (entry.id === event.id) return entry;
        return { ...entry, signature: undefined };
      });
    } else if (action === 'RETURN_TO_CONSULTANT') {
      // When a document is returned to the consultant, clear all consultant and employer signatures, keep contractor signatures
      historyCopy = historyCopy.map(entry => {
        if (entry.id === event.id) return entry;
        const isConsultant = entry.roleKey?.startsWith('consultant') ||
                             entry.roleKey?.startsWith('permit_consultant') ||
                             entry.actorOrgType === OrganizationType.CONSULTANT;
                             
        const isEmployer = entry.roleKey?.startsWith('employer') ||
                           entry.roleKey?.startsWith('permit_employer') ||
                           entry.actorOrgType === OrganizationType.EMPLOYER;
                           
        if (isConsultant || isEmployer) {
          return { ...entry, signature: undefined };
        }
        return entry;
      });
    } else if (action === 'REJECT') {
      // Internal rejection: only clear signatures of the actor's own organization
      const actorOrgType = actorOrg?.type;

      historyCopy = historyCopy.map(entry => {
        if (entry.id === event.id) return entry;
        const isContractorEntry = entry.roleKey?.startsWith('contractor_') ||
                                  entry.roleKey?.startsWith('permit_expert') ||
                                  entry.roleKey?.startsWith('permit_head') ||
                                  entry.roleKey?.startsWith('permit_site') ||
                                  entry.actorOrgType === OrganizationType.CONTRACTOR ||
                                  (!entry.actorOrgType && !entry.roleKey?.startsWith('consultant') && !entry.roleKey?.startsWith('employer') && !entry.roleKey?.startsWith('permit_consultant') && !entry.roleKey?.startsWith('permit_employer'));

        const isConsultantEntry = entry.roleKey?.startsWith('consultant') ||
                                  entry.roleKey?.startsWith('permit_consultant') ||
                                  entry.actorOrgType === OrganizationType.CONSULTANT;

        const isEmployerEntry = entry.roleKey?.startsWith('employer') ||
                                entry.roleKey?.startsWith('permit_employer') ||
                                entry.actorOrgType === OrganizationType.EMPLOYER;

        if (actorOrgType === OrganizationType.EMPLOYER) {
          // Rejection inside Employer: only clear Employer's own signatures
          if (isEmployerEntry) {
            return { ...entry, signature: undefined };
          }
        } else if (actorOrgType === OrganizationType.CONSULTANT) {
          // Rejection inside Consultant: only clear Consultant's own signatures (and Employer's if any exist)
          if (isConsultantEntry || isEmployerEntry) {
            return { ...entry, signature: undefined };
          }
        } else {
          // Rejection inside Contractor: only clear Contractor's own signatures
          if (isContractorEntry) {
            return { ...entry, signature: undefined };
          }
        }
        return entry;
      });
    }

    updatedItem.workflowHistory = historyCopy;

    // Auto-synchronize organizational approvals & discipline routing on Work Permits & 9-role documents
    const hasNineRoleApprovals =
      'contractorDcc' in item ||
      'contractorExpertApproval' in item ||
      (item as any).module === 'PERMITS' ||
      (item as any).module === 'permits';
    if (hasNineRoleApprovals) {
      const stampDetail = {
        isApproved: true,
        comment: payload?.comment || 'تایید سیستمی در گردش کار',
        date: formatSignatureDate(now),
        userId: actor.id,
        userName: actorIdentity.fullName || actor.fullName || actor.username,
        userRole: actorIdentity.jobTitle || actor.jobTitle || actor.role,
        signature: finalSignature,
      };
      const resetDetail = (prev?: any) => ({
        isApproved: false,
        comment: prev?.comment || '',
        assignedUserId: prev?.assignedUserId,
        assignedUserName: prev?.assignedUserName,
        assignedUserDepartment: prev?.assignedUserDepartment,
        approvalStatus: 'PENDING' as const,
      });

      const isApproveOrForward = [
        'SUBMIT',
        'RESUBMIT',
        'APPROVE',
        'SEND_TO_CONSULTANT',
        'SEND_TO_EMPLOYER',
        'FINAL_APPROVE',
        'SIGN',
      ].includes(action);

      if (isApproveOrForward) {
        if (isContractor) {
          if (resolvedRoleKey === 'contractor_site' || resolvedRoleKey === 'permit_site' || action === 'SEND_TO_CONSULTANT') {
            updatedItem.contractorSiteManagerApproval = stampDetail;
            if ('contractorManagerApproved' in updatedItem) {
              updatedItem.contractorManagerApproved = true;
            }
            if (action === 'SEND_TO_CONSULTANT') {
              updatedItem.disciplineRoutingStage = 'CONSULTANT_MANAGER_INBOX';
            }
          } else if (resolvedRoleKey === 'contractor_head' || resolvedRoleKey === 'permit_head') {
            updatedItem.contractorUnitHeadApproval = stampDetail;
          } else {
            updatedItem.contractorExpertApproval = stampDetail;
          }
        } else if (isConsultant) {
          if (
            resolvedRoleKey === 'consultant' ||
            resolvedRoleKey === 'permit_consultant' ||
            action === 'APPROVE' ||
            action === 'SEND_TO_EMPLOYER' ||
            action === 'FINAL_APPROVE'
          ) {
            updatedItem.consultantSiteManagerApproval = stampDetail;
            if ('supervisorManagerApproved' in updatedItem) {
              updatedItem.supervisorManagerApproved = true;
            }
            updatedItem.disciplineRoutingStage = 'ISSUED';
          } else if (resolvedRoleKey === 'consultant_head' || resolvedRoleKey === 'permit_consultant_head') {
            updatedItem.consultantUnitHeadApproval = stampDetail;
          } else {
            updatedItem.consultantExpertApproval = stampDetail;
          }
        } else if (isEmployer) {
          if (resolvedRoleKey === 'employer' || resolvedRoleKey === 'permit_employer' || action === 'FINAL_APPROVE') {
            updatedItem.employerSiteManagerApproval = stampDetail;
          } else if (resolvedRoleKey === 'employer_head' || resolvedRoleKey === 'permit_employer_head') {
            updatedItem.employerUnitHeadApproval = stampDetail;
          } else {
            updatedItem.employerExpertApproval = stampDetail;
          }
        }
      } else if (action === 'RETURN_TO_CONTRACTOR') {
        updatedItem.contractorSiteManagerApproval = resetDetail(updatedItem.contractorSiteManagerApproval);
        updatedItem.consultantExpertApproval = resetDetail(updatedItem.consultantExpertApproval);
        updatedItem.consultantUnitHeadApproval = resetDetail(updatedItem.consultantUnitHeadApproval);
        updatedItem.consultantSiteManagerApproval = resetDetail(updatedItem.consultantSiteManagerApproval);
        updatedItem.employerExpertApproval = resetDetail(updatedItem.employerExpertApproval);
        updatedItem.employerUnitHeadApproval = resetDetail(updatedItem.employerUnitHeadApproval);
        updatedItem.employerSiteManagerApproval = resetDetail(updatedItem.employerSiteManagerApproval);
        if ('contractorDcc' in updatedItem) {
          ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'].forEach((k) => {
            updatedItem[`consultant${k}`] = resetDetail(updatedItem[`consultant${k}`]);
          });
          updatedItem.disciplineRoutingStage = 'CONTRACTOR_MANAGER';
        }
        if ('contractorManagerApproved' in updatedItem) updatedItem.contractorManagerApproved = false;
        if ('supervisorManagerApproved' in updatedItem) updatedItem.supervisorManagerApproved = false;
        if ((item as any)?.id) {
          NotificationService.markDocumentAsRead(String((item as any).id), actor.id, actor.username);
        }
      } else if (action === 'RETURN_TO_CONSULTANT') {
        updatedItem.consultantSiteManagerApproval = resetDetail(updatedItem.consultantSiteManagerApproval);
        updatedItem.employerExpertApproval = resetDetail(updatedItem.employerExpertApproval);
        updatedItem.employerUnitHeadApproval = resetDetail(updatedItem.employerUnitHeadApproval);
        updatedItem.employerSiteManagerApproval = resetDetail(updatedItem.employerSiteManagerApproval);
        if ('supervisorManagerApproved' in updatedItem) updatedItem.supervisorManagerApproved = false;
      } else if (action === 'REJECT') {
        if (isEmployer) {
          updatedItem.employerExpertApproval = resetDetail(updatedItem.employerExpertApproval);
          updatedItem.employerUnitHeadApproval = resetDetail(updatedItem.employerUnitHeadApproval);
          updatedItem.employerSiteManagerApproval = resetDetail(updatedItem.employerSiteManagerApproval);
        } else if (isConsultant) {
          updatedItem.consultantExpertApproval = resetDetail(updatedItem.consultantExpertApproval);
          updatedItem.consultantUnitHeadApproval = resetDetail(updatedItem.consultantUnitHeadApproval);
          updatedItem.consultantSiteManagerApproval = resetDetail(updatedItem.consultantSiteManagerApproval);
          if ('contractorDcc' in updatedItem) {
            ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'].forEach((k) => {
              updatedItem[`consultant${k}`] = resetDetail(updatedItem[`consultant${k}`]);
            });
            updatedItem.disciplineRoutingStage = 'CONTRACTOR_MANAGER';
          }
          if ('supervisorManagerApproved' in updatedItem) updatedItem.supervisorManagerApproved = false;
          if ((item as any)?.id) {
            NotificationService.markDocumentAsRead(String((item as any).id), actor.id, actor.username);
          }
        } else {
          updatedItem.contractorExpertApproval = resetDetail(updatedItem.contractorExpertApproval);
          updatedItem.contractorUnitHeadApproval = resetDetail(updatedItem.contractorUnitHeadApproval);
          updatedItem.contractorSiteManagerApproval = resetDetail(updatedItem.contractorSiteManagerApproval);
          if ('contractorDcc' in updatedItem) {
            ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'].forEach((k) => {
              updatedItem[`contractor${k}`] = resetDetail(updatedItem[`contractor${k}`]);
            });
          }
          if ('contractorManagerApproved' in updatedItem) updatedItem.contractorManagerApproved = false;
        }
      }
    }

    // Preserve/update Review Code for Engineering Drawings when provided or decided externally
    const isDrawingActionItem = 'drawingNumber' in item || (item as any).module === 'DRAWINGS';
    if (isDrawingActionItem) {
      if ((payload as any)?.reviewCode) {
        updatedItem.reviewCode = (payload as any).reviewCode;
      } else if (action === 'FINAL_APPROVE') {
        updatedItem.reviewCode = updatedItem.reviewCode === 'CODE_B' ? 'CODE_B' : 'CODE_A';
      } else if (action === 'RETURN_TO_CONTRACTOR') {
        updatedItem.reviewCode = 'CODE_C';
      } else if (action === 'SEND_TO_CONSULTANT' || action === 'SEND_TO_EMPLOYER') {
        updatedItem.reviewCode = 'PENDING_REVIEW';
      }
    }

    // Automatically record/update Inter-Organizational Transmittal Log in DCC
    if (
      ['SEND_TO_CONSULTANT', 'SEND_TO_EMPLOYER', 'RETURN_TO_CONTRACTOR', 'RETURN_TO_CONSULTANT', 'FINAL_APPROVE'].includes(action)
    ) {
      const targetOrgIdForTrn = nextOrgId || payload?.targetOrgId || (item as any).ownerOrgId;
      const targetOrgObj = targetOrgIdForTrn ? SystemAdminService.getOrganization(targetOrgIdForTrn) : undefined;
      const docCodeForTrn =
        (item as any).drawingNumber ||
        (item as any).documentNumber ||
        (item as any).rfiNumber ||
        (item as any).ncrNumber ||
        (item as any).testNumber ||
        (item as any).letterNumber ||
        (item as any).snapshotNumber ||
        (item as any).claimNumber ||
        (item as any).reportNumber ||
        (item as any).permitNumber ||
        (item as any).minuteNumber ||
        (item as any).number ||
        (item as any).code ||
        String((item as any).id || '');
      const docTitleForTrn =
        (item as any).title ||
        (item as any).subject ||
        (item as any).description ||
        `سند شماره ${docCodeForTrn}`;

      DccService.recordAutoTransmittalFromWorkflow({
        projectId: String((item as any).projectId || '1'),
        documentId: String((item as any).id || ''),
        documentNumber: String(docCodeForTrn),
        documentTitle: String(docTitleForTrn),
        wbsCode: (item as any).wbsCode,
        action,
        senderOrgId: actorIdentity.orgId || actor.orgId,
        senderOrgName: actorIdentity.orgName || actorOrg?.name || 'سازمان مبدا',
        receiverOrgId: targetOrgIdForTrn,
        receiverOrgName: targetOrgObj?.name || (action === 'SEND_TO_CONSULTANT' ? 'مهندسین مشاور' : action === 'SEND_TO_EMPLOYER' ? 'کارفرما' : 'پیمانکار'),
        actorName: actorIdentity.fullName || actorName,
        comment: payload?.comment,
        reviewCode: updatedItem.reviewCode,
      });
    }

    // Phase 4C: Trigger Notifications for All Workflow Actions & Recipients
    if (!payload?.suppressNotification) {
    try {
      let module: 'STATEMENTS' | 'CBS_STATEMENTS' | 'MINUTES' | 'ESTIMATES' | 'PERMITS' | 'MATERIALS' | 'VARIATIONS' | 'ADJUSTMENT' | 'DRAWINGS' | 'EXECUTION' | 'COMMUNICATIONS' | 'QC' | 'HSE' | 'PLANNING' | 'CLAIMS' = 'MINUTES';
      let messagePrefix = 'صورت‌جلسه';

      const isTechWorkPermit =
        'contractorDcc' in item ||
        (item as any)?.module === 'PERMITS' ||
        (item as any)?.module === 'permits';

      const isItemHseNcr =
        'ncrNumber' in item &&
        (String((item as any).ncrNumber || '').startsWith('HSE-') ||
          String((item as any).ncrNumber || '').startsWith('SWO-') ||
          'stopWorkOrderIssued' in item ||
          (item as any)?.module === 'hse' ||
          (item as any)?.module === 'HSE');
      const isItemHse =
        !isTechWorkPermit && (
          isItemHseNcr ||
          'permitType' in item ||
          'incidentType' in item ||
          'environmentalAspect' in item ||
          'aspect' in item ||
          'kpiStats' in item ||
          'hsePolicy' in item ||
          'policyStatement' in item ||
          (item as any)?.module === 'hse' ||
          (item as any)?.module === 'HSE' ||
          ('permitNumber' in item && !('contractorDcc' in item)) ||
          'incidentNumber' in item ||
          ('planNumber' in item && !('periodType' in item)) ||
          String((item as any).reportNumber || '').startsWith('HSE-')
        );

      if (isItemHse) {
        module = 'HSE' as any;
        if (isItemHseNcr) {
          messagePrefix = 'اخطار ایمنی و عدم انطباق HSE (ماده ۲۱)';
        } else if ('permitType' in item || 'permitNumber' in item) {
          messagePrefix = 'مجوز کار ایمنی (HSE PTW)';
        } else if ('incidentType' in item || 'incidentNumber' in item) {
          messagePrefix = 'گزارش حادثه HSE';
        } else if ('environmentalAspect' in item || 'aspect' in item) {
          messagePrefix = 'گزارش زیست‌محیطی HSE';
        } else if ('kpiStats' in item || 'hseReportType' in item) {
          messagePrefix = 'گزارش دوره‌ای HSE';
        } else {
          messagePrefix = 'برنامه جامع HSE';
        }
      } else if ((item as any)?.rfiNumber) {
        module = 'QC';
        messagePrefix = 'برگه بازرسی RFI';
      } else if ((item as any)?.ncrNumber) {
        module = 'QC';
        messagePrefix = 'گزارش عدم انطباق NCR';
      } else if ((item as any)?.testNumber) {
        module = 'QC';
        messagePrefix = 'آزمایش کنترل کیفی';
      } else if ('rfiNumber' in item) {
        module = 'QC';
        messagePrefix = 'برگه بازرسی RFI';
      } else if ('ncrNumber' in item) {
        module = 'QC';
        messagePrefix = 'گزارش عدم انطباق NCR';
      } else if ('testNumber' in item) {
        module = 'QC';
        messagePrefix = 'آزمایش کنترل کیفی';
      } else if ('values' in item && Array.isArray((item as any).values)) {
        module = 'CBS_STATEMENTS';
        messagePrefix = 'صورت‌وضعیت CBS';
      } else if ('startDate' in item) {
        module = 'STATEMENTS';
        messagePrefix = 'صورت‌وضعیت فهرست‌بهایی';
      } else if ('unitPrice' in item && 'quantity' in item) {
        module = 'ESTIMATES';
        messagePrefix = 'برآورد پیمان';
      } else if ('drawingNumber' in item || (item as any).module === 'DRAWINGS') {
        module = 'DRAWINGS';
        messagePrefix = 'نقشه / مدرک مهندسی';
      } else if (isTechWorkPermit) {
        module = 'PERMITS';
        messagePrefix = 'مجوز عملیات اجرایی';
      } else if ('entryDate' in item) {
        module = 'MATERIALS';
        messagePrefix = 'سند ورود مصالح (MRS)';
      } else if ('requestedBy' in item) {
        module = 'MATERIALS';
        messagePrefix = 'حواله خروج مصالح (MIV)';
      } else if ('returnedBy' in item) {
        module = 'MATERIALS';
        messagePrefix = 'برگ برگشت مصالح (MRV)';
      } else if ('countManager' in item) {
        module = 'MATERIALS';
        messagePrefix = 'صورت‌جلسه انبارگردانی';
      } else if ('periods' in item) {
        module = 'ADJUSTMENT';
        messagePrefix = 'صورت‌وضعیت تعدیل';
      } else if (
        'claimKind' in item ||
        (item as any).module === 'DELAY_CLAIMS' ||
        (item as any).module === 'LOSS_CLAIMS' ||
        'totalNetJustifiedDays' in item
      ) {
        if ((item as any).claimKind === 'FINANCIAL_LOSS' || (item as any).module === 'LOSS_CLAIMS' || 'linkedEotClaimId' in item) {
          module = 'LOSS_CLAIMS' as any;
          messagePrefix = 'لایحه ضرر و زیان';
        } else {
          module = 'DELAY_CLAIMS' as any;
          messagePrefix = 'لایحه تاخیرات (EOT)';
        }
      } else if (
        'snapshotNumber' in item ||
        'snapshotKind' in item ||
        'plannedPhysicalPercent' in item ||
        'reportingPeriod' in item ||
        'totalWeightedPlannedProgress' in item ||
        'totalWeightedActualProgress' in item ||
        'activityEntries' in item ||
        'plannedPhysicalProgress' in item ||
        ('periodType' in item && 'planNumber' in item) ||
        (item as any).module === 'PLANNING' ||
        (item as any).module === 'planning' ||
        (item as any).module === 'PLANNING_REPORTS'
      ) {
        module = 'PLANNING_REPORTS' as any;
        messagePrefix = 'گزارش پایش و پیشرفت دوره‌ای';
      } else if ('items' in item && !('entryDate' in item) && !('requestedBy' in item) && !('returnedBy' in item) && !('countManager' in item)) {
        module = 'VARIATIONS';
        messagePrefix = 'تغییر مقادیر و احجام';
      } else if ('reportNumber' in item) {
        module = 'EXECUTION';
        messagePrefix = 'گزارش روزانه کارگاه';
      } else if ('letterNumber' in item || 'scope' in item) {
        module = 'COMMUNICATIONS';
        messagePrefix = 'نامه رسمی';
      } else if ('recordedBy' in item || 'decisions' in item || 'attendees' in item) {
        module = 'COMMUNICATIONS';
        messagePrefix = 'صورت‌جلسه کارگاهی';
      } else if ('claimType' in item || 'lossType' in item || 'delayType' in item) {
        module = 'CLAIMS' as any;
        messagePrefix = 'ادعای مالی و زمانی';
      }

      const docCode =
        (item as any).drawingNumber ||
        (item as any).serialNumber ||
        (item as any).rfiNumber ||
        (item as any).ncrNumber ||
        (item as any).testNumber ||
        (item as any).letterNumber ||
        (item as any).snapshotNumber ||
        (item as any).claimNumber ||
        (item as any).reportNumber ||
        (item as any).recordNumber ||
        (item as any).permitNumber ||
        (item as any).sessionNumber ||
        (item as any).minuteNumber ||
        (item as any).number ||
        (item as any).code ||
        '';

      const rawTitle = (item as any).title || (item as any).subject || (item as any).description ||
        ((item as any).reportingPeriod ? `پیشرفت دوره‌ای ${(item as any).reportingPeriod} مورخ ${(item as any).date || ''}` : '');
      const itemTitle = docCode
        ? `${messagePrefix} شماره ${docCode}${rawTitle ? ` (${rawTitle})` : ''}`
        : (rawTitle ? `${messagePrefix}: ${rawTitle}` : `${messagePrefix} شناسه ${(item as any).id}`);

      const actionLabel = WorkflowService.getActionLabel(action, actorOrg?.type, actor.id) || action;
      const commentNote = payload?.comment ? ` (توضیح: ${payload.comment})` : '';

      const parseAssigneeIds = (raw?: string): string[] =>
        String(raw || '')
          .split(',')
          .map((s) => s.trim())
          .filter((s) => Boolean(s) && s !== actor.id);

      // Registry to accumulate all unique recipients and their customized messages
      const recipientsMap = new Map<string, { orgId: string; message: string }>();
      const allUsers = SystemAdminService.getUsers();
      const itemProjectId = String(item.projectId || updatedItem.projectId || '').trim();

      const isTechWorkPermitNotif =
        'contractorDcc' in item ||
        (item as any).module === 'PERMITS' ||
        (item as any).module === 'permits';

      // 1. Direct Assignee(s) — supports both single and comma-separated multi-expert referrals
      const directAssigneeIds = parseAssigneeIds(payload?.assigneeId);

      if (isTechWorkPermitNotif && action === 'RETURN_TO_CONTRACTOR') {
        // For returned Work Permits, route notifications STRICTLY to Contractor Site Manager / Project Manager(s),
        // NEVER to ordinary discipline experts or the original specialist creator.
        const contractorOrgId =
          updatedItem.currentOrgId && updatedItem.currentOrgId !== 'org-contractor'
            ? updatedItem.currentOrgId
            : WorkflowService.resolveTargetOrgForAction(item, action, actor)?.id ||
              (item as any).ownerOrgId;

        const contractorManagers = allUsers.filter((u) => {
          if (u.isActive === false) return false;
          if (u.id === actor.id) return false;
          const uOrg = u.orgId ? SystemAdminService.getOrganization(u.orgId) : undefined;
          const matchesOrg =
            contractorOrgId && contractorOrgId !== 'org-contractor'
              ? u.orgId === contractorOrgId
              : uOrg?.type === OrganizationType.CONTRACTOR;
          if (!matchesOrg) return false;
          if (itemProjectId && !SystemAdminService.canUserAccessProject(itemProjectId, u)) {
            return false;
          }
          const flags = WorkflowService.getUserRoleFlags(u);
          return flags.isPM || flags.isWorkshopManager || flags.isOrgManager;
        });

        // Include explicitly selected Contractor manager(s) first
        directAssigneeIds.forEach((uid) => {
          const assigneeUser = allUsers.find((u) => u.id === uid);
          if (!assigneeUser) return;
          const flags = WorkflowService.getUserRoleFlags(assigneeUser);
          const uOrg = assigneeUser.orgId ? SystemAdminService.getOrganization(assigneeUser.orgId) : undefined;
          if (
            uOrg?.type === OrganizationType.CONTRACTOR &&
            (flags.isPM || flags.isWorkshopManager || flags.isOrgManager)
          ) {
            recipientsMap.set(uid, {
              orgId: assigneeUser.orgId || contractorOrgId || actor.orgId,
              message: `${itemTitle} توسط ${actor.fullName || actor.username} (${actorOrg?.name || 'مشاور'}) جهت اصلاح به کارتابل مدیریت پیمانکار عودت داده شد.${commentNote}`,
            });
          }
        });

        // Ensure all Contractor Site Managers / Project Managers on the project receive the return notice
        contractorManagers.forEach((mgr) => {
          if (!recipientsMap.has(mgr.id)) {
            recipientsMap.set(mgr.id, {
              orgId: mgr.orgId || contractorOrgId || actor.orgId,
              message: `${itemTitle} توسط ${actor.fullName || actor.username} (${actorOrg?.name || 'مشاور'}) جهت اصلاح به کارتابل مدیریت پیمانکار عودت داده شد.${commentNote}`,
            });
          }
        });
      } else {
        directAssigneeIds.forEach((uid) => {
          const assigneeUser = allUsers.find((u) => u.id === uid);
          recipientsMap.set(uid, {
            orgId: assigneeUser?.orgId || updatedItem.currentOrgId || payload?.targetOrgId || actor.orgId,
            message: `${itemTitle} با اقدام «${actionLabel}» توسط ${actor.fullName || actor.username} به شما ارجاع گردید.${commentNote}`
          });
        });

        // 2. Organization-level routing (ارسال به ارکان پروژه: مشاور، کارفرما، پیمانکار)
        const targetOrgId = payload?.targetOrgId || (updatedItem.currentOrgId && updatedItem.currentOrgId !== actor.orgId ? updatedItem.currentOrgId : undefined);
        if (targetOrgId && targetOrgId !== actor.orgId) {
          const targetOrgUsers = allUsers.filter((u) => {
            if (u.isActive === false) return false;
            if (u.id === actor.id) return false;
            if (u.orgId !== targetOrgId) return false;
            if (itemProjectId && !SystemAdminService.canUserAccessProject(itemProjectId, u)) {
              return false;
            }
            return true;
          });

          // If no explicit individual assignee was chosen, notify users of that target recipient organization
          if (directAssigneeIds.length === 0) {
            targetOrgUsers.forEach((u) => {
              if (!recipientsMap.has(u.id)) {
                recipientsMap.set(u.id, {
                  orgId: targetOrgId,
                  message: `${itemTitle} از طرف ${actorOrg?.name || actor.fullName} با اقدام «${actionLabel}» به کارتابل سازمان شما ارسال گردید.${commentNote}`
                });
              }
            });
          }
        }

        // 2B. Intra-Org Internal Approval without explicit assignee (Mode A: تایید نهایی داخلی)
        // Automatically notify Project Managers / Org Managers in the same org (ready for external dispatch / final step) + creator
        if (
          action === 'APPROVE' &&
          directAssigneeIds.length === 0 &&
          (!targetOrgId || targetOrgId === actor.orgId)
        ) {
          const internalManagers = allUsers.filter((u) => {
            if (u.isActive === false) return false;
            if (u.id === actor.id) return false;
            if (u.orgId !== actor.orgId) return false;
            if (itemProjectId && !SystemAdminService.canUserAccessProject(itemProjectId, u)) {
              return false;
            }
            const flags = WorkflowService.getUserRoleFlags(u);
            return flags.isPM || flags.isOrgManager || flags.isWorkshopManager;
          });

          internalManagers.forEach((mgr) => {
            if (!recipientsMap.has(mgr.id)) {
              recipientsMap.set(mgr.id, {
                orgId: actor.orgId,
                message: `${itemTitle} توسط ${actor.fullName || actor.username} تایید نهایی داخلی شد و آماده اقدام/ارسال مرحله بعدی است.${commentNote}`
              });
            }
          });

          const creatorId = item.createdById || (item as any).ownerUserId || (item as any).registeredBy;
          if (creatorId && creatorId !== actor.id && !recipientsMap.has(creatorId)) {
            recipientsMap.set(creatorId, {
              orgId: (item as any).ownerOrgId || actor.orgId,
              message: `${itemTitle} توسط ${actor.fullName || actor.username} تایید داخلی گردید.${commentNote}`
            });
          }
        }

        // 3. Return / Reject Routing (عودت یا رد سند به سمت ایجادکننده و اقدام‌کنندگان قبلی)
        if (action === 'RETURN_TO_CONTRACTOR' || action === 'RETURN_TO_CONSULTANT' || action === 'REJECT') {
          const creatorId = item.createdById || (item as any).ownerUserId || (item as any).registeredBy;
          if (creatorId && creatorId !== actor.id && !recipientsMap.has(creatorId)) {
            recipientsMap.set(creatorId, {
              orgId: (item as any).ownerOrgId || actor.orgId,
              message: `${itemTitle} با اقدام «${actionLabel}» توسط ${actor.fullName || actor.username} رد/عودت شد.${commentNote}`
            });
          }

          // Notify the previous actor who submitted or handed over this document
          if (item.workflowHistory && Array.isArray(item.workflowHistory)) {
            for (let i = item.workflowHistory.length - 1; i >= 0; i--) {
              const ev = item.workflowHistory[i];
              if (ev?.actorUserId && ev.actorUserId !== actor.id && !recipientsMap.has(ev.actorUserId)) {
                recipientsMap.set(ev.actorUserId, {
                  orgId: (item as any).ownerOrgId || actor.orgId,
                  message: `${itemTitle} توسط ${actor.fullName || actor.username} به مرحله قبلی عودت داده شد.${commentNote}`
                });
                break;
              }
            }
          }
        }
      }

      // 4. Final Approval Routing (تصویب نهایی سند)
      if ((action as string) === 'FINAL_APPROVE') {
        const creatorId = item.createdById || (item as any).ownerUserId;
        if (creatorId && creatorId !== actor.id && !recipientsMap.has(creatorId)) {
          recipientsMap.set(creatorId, {
            orgId: (item as any).ownerOrgId || actor.orgId,
            message: `${itemTitle} به طور قطعی توسط ${actor.fullName || actor.username} تصویب و ابلاغ گردید.${commentNote}`
          });
        }

        // On Final Approval, notify key participants in history
        if (item.workflowHistory && Array.isArray(item.workflowHistory)) {
          item.workflowHistory.forEach((ev: any) => {
            if (ev?.actorUserId && ev.actorUserId !== actor.id && !recipientsMap.has(ev.actorUserId)) {
              recipientsMap.set(ev.actorUserId, {
                orgId: (item as any).ownerOrgId || actor.orgId,
                message: `${itemTitle} به صورت نهایی تصویب و ابلاغ گردید.`
              });
            }
          });
        }
      }

      // 5. Unfreeze / Variation Release Routing (رفع قفل با ابلاغیه تغییرات)
      if (action === 'UNFREEZE_BY_VARIATION') {
        const creatorId = item.createdById || (item as any).ownerUserId;
        if (creatorId && creatorId !== actor.id && !recipientsMap.has(creatorId)) {
          recipientsMap.set(creatorId, {
            orgId: (item as any).ownerOrgId || actor.orgId,
            message: `${itemTitle} با ابلاغیه تغییرات توسط ${actor.fullName || actor.username} رفع قفل شد.`
          });
        }
      }

      // 6. Fallback if still empty but updatedItem has designated assignee(s)
      if (recipientsMap.size === 0 && updatedItem.assigneeId) {
        parseAssigneeIds(updatedItem.assigneeId).forEach((uid) => {
          const assigneeUser = allUsers.find((u) => u.id === uid);
          recipientsMap.set(uid, {
            orgId: assigneeUser?.orgId || updatedItem.currentOrgId || actor.orgId,
            message: `${itemTitle} با اقدام «${actionLabel}» توسط ${actor.fullName || actor.username} به شما ارجاع شد.${commentNote}`
          });
        });
      }

      // Dispatch notifications to all computed recipients
      recipientsMap.forEach((info, targetUserId) => {
        if (targetUserId && targetUserId !== actor.id) {
          NotificationService.createNotification(
            'WORKFLOW',
            action,
            module,
            updatedItem,
            actor,
            targetUserId,
            info.orgId,
            info.message
          );
        }
      });

    } catch (error) {
      console.error('Failed to send notification', error);
    }
    }

    return updatedItem;
  },

  // Transition alias for performAction
  transition: (
    item: any,
    action: WorkflowAction,
    actor: SystemUser,
    comment?: string,
    assigneeId?: string,
    attachSignature?: boolean
  ): any => {
    return WorkflowService.performAction(item, action, actor, {
      comment,
      assigneeId,
      attachSignature: attachSignature !== false
    });
  },
  
  // Check if item is editable
  canEdit: (item: WorkflowItem, user: SystemUser): boolean => {
    if (!item || typeof item !== 'object' || !user) return false;
    const isSystemAdmin = user.role === 'SYSTEM_ADMIN';
    if (isSystemAdmin) return true;

    const isHseNcrEdit =
      'ncrNumber' in item &&
      (String((item as any).ncrNumber || '').startsWith('HSE-') ||
        String((item as any).ncrNumber || '').startsWith('SWO-') ||
        'stopWorkOrderIssued' in item ||
        (item as any).module === 'hse' ||
        (item as any).module === 'HSE');
    const isHseDocEdit =
      isHseNcrEdit ||
      'permitType' in item ||
      'incidentType' in item ||
      'hseReportType' in item ||
      'environmentalAspect' in item ||
      'aspect' in item ||
      'kpiStats' in item ||
      'hsePlanSection' in item ||
      'policyStatement' in item ||
      (item as any).module === 'hse' ||
      (item as any).module === 'HSE' ||
      'permitNumber' in item ||
      'incidentNumber' in item ||
      ('planNumber' in item && !('periodType' in item)) ||
      String((item as any).reportNumber || '').startsWith('HSE-');
    const isTechWorkPermit = 'contractorDcc' in item || (item as any).module === 'PERMITS';
    const isDrawingEdit = 'drawingNumber' in item || (item as any).module === 'DRAWINGS';
    const isQcDoc = !isHseNcrEdit && ('rfiNumber' in item || 'ncrNumber' in item || 'testNumber' in item);
    if ((isTechWorkPermit || isDrawingEdit || isQcDoc || isHseDocEdit) && WorkflowService.isWorkPermitLockedForSender(item, user)) {
      return false;
    }
    const status = WorkflowService.getStatus(item);
    const isAssignee = typeof item.assigneeId === 'string'
      ? item.assigneeId.split(',').map(id => id.trim()).includes(user.id)
      : false;

    const isOrgManager = user.role === 'ORG_MANAGER' || user.role === 'ORG_ADMIN';

    // Letter receiver edit restriction (Only the creator organization is allowed to edit their letters)
    if ('scope' in item) {
      if (item.ownerOrgId && item.ownerOrgId !== user.orgId) {
        return false;
      }
    }

    const isCreator = item.createdById === user.id;
    const itemCurrentOrgId = item.currentOrgId || item.ownerOrgId || '';
    const userOrgTypeForEdit = SystemAdminService.getOrganization(user.orgId)?.type;
    const isInUserOrg =
      !itemCurrentOrgId ||
      itemCurrentOrgId === user.orgId ||
      (isTechWorkPermit &&
        ((itemCurrentOrgId === 'org-contractor' && userOrgTypeForEdit === OrganizationType.CONTRACTOR) ||
          (itemCurrentOrgId === 'org-consultant' && userOrgTypeForEdit === OrganizationType.CONSULTANT)));

    // Work Permit Bypass for Employer (strictly only for Technical Office Work Permits, not any item with 'location'):
    if (isTechWorkPermit && !item?.isFinalFrozen) {
      const isEmployerUser = userOrgTypeForEdit === 'EMPLOYER';
      if (isEmployerUser && isInUserOrg) {
        if (item.assigneeId && !isAssignee) {
          return false;
        }
        if ((item.workflowHistory || []).length > 0) {
          const lastEvent = WorkflowService.getLastHandoverEvent(item.workflowHistory);
          if (lastEvent && lastEvent.actorUserId === user.id && lastEvent.action !== 'UNFREEZE_BY_VARIATION') {
            if (!isAssignee) {
              return false;
            }
          }
        }
        const canEditPerm = SystemAdminService.checkPermission(user.id, ModuleId.TECHNICAL_OFFICE, 'edit');
        if (canEditPerm) {
          return true;
        }
      }
    }

    // Work Permit active custody rules for Contractor & Consultant (Site Manager / PM and assigned discipline engineers)
    if (isTechWorkPermit && !item?.isFinalFrozen && isInUserOrg) {
      if (
        status !== WorkflowStatus.APPROVED_BY_CONSULTANT &&
        status !== WorkflowStatus.APPROVED_BY_EMPLOYER
      ) {
        const roleFlagsForPermit = WorkflowService.getUserRoleFlags(user);
        if (roleFlagsForPermit.isPMOrWorkshopManager || roleFlagsForPermit.isOrgManager) {
          return true;
        }
        const p: any = item;
        const isPendingDisciplineAssignee =
          userOrgTypeForEdit === OrganizationType.CONSULTANT
            ? p.disciplineRoutingStage === 'CONSULTANT_DISCIPLINES' &&
              [
                p.consultantDcc,
                p.consultantSurveyor,
                p.consultantCivil,
                p.consultantMechanical,
                p.consultantElectrical,
                p.consultantHse,
              ].some((d) => d && !d.isApproved && d.approvalStatus !== 'REJECTED' && d.assignedUserId === user.id)
            : !(status === WorkflowStatus.REJECTED && p.disciplineRoutingStage === 'CONTRACTOR_MANAGER') &&
              [
                p.contractorDcc,
                p.contractorSurveyor,
                p.contractorCivil,
                p.contractorMechanical,
                p.contractorElectrical,
                p.contractorHse,
              ].some((d) => d && !d.isApproved && d.approvalStatus !== 'REJECTED' && d.assignedUserId === user.id);

        if (isPendingDisciplineAssignee || isAssignee) {
          return true;
        }
      }
    }

    // Last actor lockout: once a user performs an action, they lose edit custody unless it is assigned back to them
    if (!isSystemAdmin && (item.workflowHistory || []).length > 0) {
      const lastEvent = WorkflowService.getLastHandoverEvent(item.workflowHistory);
      if (lastEvent && lastEvent.actorUserId === user.id && lastEvent.action !== 'UNFREEZE_BY_VARIATION') {
        if (!isAssignee) {
          return false;
        }
      }
    }

    const docProfile = WorkflowService.resolveDocumentProfile(item);
    const targetModule = docProfile.moduleId;
    const canEditPerm = SystemAdminService.checkPermission(user.id, targetModule, 'edit');

    // RULE: If explicitly assigned to the user within their organization's court, allow editing ONLY if their module permission grants edit (prevents VIEW_ONLY bypass)
    if (isAssignee && isInUserOrg && !item?.isFinalFrozen) {
      if (canEditPerm) return true;
      const isMrsDoc = 'entryDate' in item && !('periods' in item) && !('permitNumber' in item);
      if (
        isMrsDoc &&
        (userOrgTypeForEdit === OrganizationType.CONSULTANT ||
          userOrgTypeForEdit === OrganizationType.EMPLOYER) &&
        (SystemAdminService.checkPermission(user.id, ModuleId.QUALITY_CONTROL, 'edit') ||
          SystemAdminService.checkPermission(user.id, ModuleId.QUALITY_CONTROL, 'approve') ||
          SystemAdminService.checkPermission(user.id, ModuleId.TECHNICAL_OFFICE, 'approve'))
      ) {
        return true;
      }
      return false;
    }

    const isEstimate = 'unitPrice' in item && 'quantity' in item;
    if (isEstimate) {
      if (item.assigneeId && !isAssignee) {
        return false;
      }
      if (status !== WorkflowStatus.DRAFT && status !== WorkflowStatus.REJECTED) {
        return false;
      }
      if (status === WorkflowStatus.REJECTED) {
        if (item.assigneeId) {
          return item.assigneeId === user.id;
        }
        return item.createdById === user.id;
      }
      return item.createdById === user.id;
    }

    const roleFlags = WorkflowService.getUserRoleFlags(user);
    const isPM = roleFlags.isPM;

    let isAssignedToWorkshopManager = false;
    if (item.assigneeId) {
      const users = SystemAdminService.getUsers();
      const assignee = users.find((u) => u.id === item.assigneeId);
      if (assignee) {
        const assigneeFlags = WorkflowService.getUserRoleFlags(assignee);
        isAssignedToWorkshopManager = assigneeFlags.isWorkshopManager;
      }
    }

    const isOrgAuthority =
      isSystemAdmin ||
      (isOrgManager && (!isPM || isAssignedToWorkshopManager || !item.assigneeId)) ||
      (isPM && itemCurrentOrgId === user.orgId && (isAssignedToWorkshopManager || !item.assigneeId)) ||
      (roleFlags.isWorkshopManager && !item.assigneeId);

    const isExecution = docProfile.isExecution;

    if (item?.isFinalFrozen) return false;
    if (itemCurrentOrgId && itemCurrentOrgId !== user.orgId) return false;
    if (!isInUserOrg) return false;

    if (!canEditPerm) return false;

    // Explicit assignee lockdown: when assigned to someone, nobody else can edit
    if (item.assigneeId && !WorkflowService.canUserModifyAssignedItem(item, user)) {
      return false;
    }

    const wasReturnedFromExternal = (item.workflowHistory || []).some(
      (ev: any) =>
        ev.action === 'RETURN_TO_CONTRACTOR' ||
        ev.action === 'RETURN_TO_CONSULTANT',
    );

    if (status === WorkflowStatus.DRAFT || status === WorkflowStatus.REJECTED) {
      if (wasReturnedFromExternal) {
        return isOrgAuthority || isAssignee || isSystemAdmin;
      }
      if (status === WorkflowStatus.DRAFT) {
        // For Adjustments, unassigned DRAFT with a creator is strictly editable by its creator (or System Admin above)
        if (docProfile.isAdjustment && !item.assigneeId && item.createdById) {
          return isCreator;
        }
        return (
          (isCreator && !item.assigneeId) ||
          isAssignee ||
          isOrgAuthority ||
          !item.createdById
        );
      } else {
        return isOrgAuthority || isAssignee || (isCreator && !item.assigneeId) || isSystemAdmin;
      }
    }

    if (
      status === WorkflowStatus.IN_REVIEW ||
      status === WorkflowStatus.APPROVED_INTERNAL ||
      status === WorkflowStatus.IN_CONSULTANT_REVIEW ||
      status === WorkflowStatus.APPROVED_BY_CONSULTANT ||
      status === WorkflowStatus.IN_EMPLOYER_REVIEW ||
      status === WorkflowStatus.SENT_TO_CONSULTANT ||
      status === WorkflowStatus.SENT_TO_EMPLOYER
    ) {
      // In active review statuses, ONLY the explicit assignee (handled above) or org authority when unassigned may edit.
      // Creator who already submitted the document CANNOT edit while it is in someone else's review custody.
      return !item.assigneeId && isOrgAuthority;
    }

    return false;
  },

  // Check if item is deletable
  canDelete: (item: any, user: SystemUser | null): boolean => {
    if (!user) return false;
    const isSystemAdmin = user.role === 'SYSTEM_ADMIN';
    if (isSystemAdmin) return true;
    if (!item || typeof item !== 'object') return false;

    const docProfile = WorkflowService.resolveDocumentProfile(item);
    const {
      isHse: isHseDocDel,
      isTechWorkPermit,
      isDrawing: isDrawingDel,
      isQC: isQcDoc,
      isEstimate,
      isTechMinute,
      isAdjustment,
      isExecution,
      isLetter,
      moduleId: targetModule,
    } = docProfile;

    if ((isTechWorkPermit || isDrawingDel || isQcDoc || isHseDocDel) && WorkflowService.isWorkPermitLockedForSender(item, user)) {
      return false;
    }

    const isAssignee = typeof item.assigneeId === 'string'
      ? item.assigneeId.split(',').map((id: string) => id.trim()).includes(user.id)
      : false;

    const status = WorkflowService.getStatus(item);

    // Last actor lockout: if they performed the last handover action and it is not assigned back to them, they cannot delete
    if ((item.workflowHistory || []).length > 0) {
      const lastEvent = WorkflowService.getLastHandoverEvent(item.workflowHistory);
      if (lastEvent && lastEvent.actorUserId === user.id && lastEvent.action !== 'UNFREEZE_BY_VARIATION') {
        if (!isAssignee) {
          return false;
        }
      }
    }

    if (item?.isFinalFrozen) return false;

    const itemCurrentOrgId = item.currentOrgId || item.ownerOrgId;
    const userOrgTypeForDel = SystemAdminService.getOrganization(user.orgId)?.type;
    const isInUserOrgForDel =
      !itemCurrentOrgId ||
      itemCurrentOrgId === user.orgId ||
      (isTechWorkPermit &&
        ((itemCurrentOrgId === 'org-contractor' && userOrgTypeForDel === OrganizationType.CONTRACTOR) ||
          (itemCurrentOrgId === 'org-consultant' && userOrgTypeForDel === OrganizationType.CONSULTANT)));
    if (!isInUserOrgForDel) {
      return false;
    }

    // Dedicated custody rule for Technical Office Work Permits:
    // Contractor Site Manager / Project Manager / Org Manager can ALWAYS delete a DRAFT, IN_REVIEW, or RETURNED (REJECTED)
    // Work Permit while it is in Contractor's court (even if assigned to the other Contractor manager).
    if (isTechWorkPermit) {
      if (userOrgTypeForDel !== OrganizationType.CONTRACTOR) {
        return false;
      }
      if (
        status === WorkflowStatus.DRAFT ||
        status === WorkflowStatus.IN_REVIEW ||
        status === WorkflowStatus.REJECTED
      ) {
        const permitRoleFlags = WorkflowService.getUserRoleFlags(user);
        if (permitRoleFlags.isPMOrWorkshopManager || permitRoleFlags.isOrgManager) {
          return true;
        }
        if (status === WorkflowStatus.DRAFT && (!item.createdById || item.createdById === user.id)) {
          return true;
        }
      }
      return false;
    }

    if (isEstimate) {
      if (status !== WorkflowStatus.DRAFT) return false;
      return item.createdById === user.id;
    }

    // Specific check for true Technical Office Minutes (not every item with 'location')
    if (isTechMinute) {
      const isUserPM = (user.jobTitle || '').includes('مدیر پروژه') || (user.jobLevel || '').includes('مدیر پروژه');
      if (isUserPM) {
        if (item.assigneeId) {
          if (!isAssignee) return false;
        } else if (status !== WorkflowStatus.DRAFT || item.createdById !== user.id) {
          return false;
        }
      }
    }

    if (isAdjustment) {
      if (status !== WorkflowStatus.DRAFT && status !== WorkflowStatus.REJECTED) {
        return false;
      }
      // An unassigned DRAFT adjustment owned by a creator can only be deleted by its creator (or System Admin above)
      if (status === WorkflowStatus.DRAFT && !item.assigneeId && item.createdById && item.createdById !== user.id) {
        return false;
      }
    }

    if (docProfile.isMaterials) {
      const matRoleFlags = WorkflowService.getUserRoleFlags(user);
      const isMatOrgAuthority = matRoleFlags.isPMOrWorkshopManager || matRoleFlags.isOrgManager;
      if (status === WorkflowStatus.DRAFT && !item.assigneeId && item.createdById && item.createdById !== user.id && !isMatOrgAuthority) {
        return false;
      }
    }

    // Internally approved documents (APPROVED_INTERNAL / APPROVED_BY_CONSULTANT / APPROVED_BY_EMPLOYER)
    // cannot be deleted directly without first rejecting them back to DRAFT/REJECTED.
    const allowedStatuses = [
      WorkflowStatus.DRAFT,
      WorkflowStatus.IN_REVIEW,
      WorkflowStatus.REJECTED,
    ];

    if (!allowedStatuses.includes(status)) return false;

    // Explicit assignee lockdown
    if (item.assigneeId && !WorkflowService.canUserModifyAssignedItem(item, user)) {
      return false;
    }

    const roleFlags = WorkflowService.getUserRoleFlags(user);
    const isOrgAuthority = roleFlags.isPMOrWorkshopManager;

    if (isExecution && status === WorkflowStatus.DRAFT && (!item.createdById || item.createdById === user.id || isOrgAuthority)) {
      return SystemAdminService.checkPermission(user.id, targetModule, 'delete');
    }

    const userOrgType = SystemAdminService.getOrganization(user.orgId)?.type;
    let allowExceptions = false;
    try {
      const savedProjs = localStorage.getItem('hamyar_projects');
      if (savedProjs) {
        const projs = JSON.parse(savedProjs);
        const currentProj = projs.find((p: any) => p.id === item.projectId);
        allowExceptions = !!currentProj?.allowConsultantEmployerCreation;
      }
    } catch {}

    if (!isLetter && !isQcDoc && !isHseDocDel && userOrgType !== OrganizationType.CONTRACTOR) {
      if (!allowExceptions && item.ownerOrgId !== user.orgId) return false;
    }

    const wasReturnedFromExternal = (item.workflowHistory || []).some(
      (ev: any) => ev.action === 'RETURN_TO_CONTRACTOR' || ev.action === 'RETURN_TO_CONSULTANT',
    );

    if (status === WorkflowStatus.REJECTED && wasReturnedFromExternal) {
      if (!roleFlags.isPMOrWorkshopManager && !isAssignee) return false;
    }

    if (status !== WorkflowStatus.DRAFT && status !== WorkflowStatus.REJECTED) {
      if (!roleFlags.isAuthority) {
        return false;
      }
    }

    return SystemAdminService.checkPermission(user.id, targetModule, 'delete');
  },

  // Initialize a new record with workflow metadata
  initializeRecord: (item: any, user: SystemUser): any => {
    return {
      ...item,
      status: WorkflowStatus.DRAFT,
      createdById: user.id,
      ownerOrgId: user.orgId,
      currentOrgId: user.orgId,
      workflowHistory: []
    };
  }
};
