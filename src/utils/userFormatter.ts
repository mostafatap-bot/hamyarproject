import { SystemUser, Organization, OrganizationType } from '../../systemAdminTypes';
import { SystemAdminService } from '../../services/systemAdminService';
import { HRService } from '../../services/hrService';

export interface ResolvedUserIdentity {
  userId?: string;
  fullName: string;
  jobTitle: string;
  orgName: string;
  orgId?: string;
  orgType?: OrganizationType;
  signature?: string;
  displayLabel: string;
}

const cleanPart = (val?: string | null): string => String(val || '').trim();

/**
 * Extracts raw name if a legacy string was stored like "علی رضایی (کارشناس)" or "علی رضایی - کارشناس - شرکت"
 */
const extractBaseName = (raw?: string): string => {
  const s = cleanPart(raw);
  if (!s) return '';
  const withoutParens = s.split('(')[0].trim();
  const firstDashPart = withoutParens.split(' - ')[0].trim();
  return firstDashPart || withoutParens || s;
};

/**
 * Formats a timestamp or date string into a clean Persian Shamsi date (e.g. ۱۴۰۴/۰۸/۲۸).
 */
export const formatSignatureDate = (tsOrDate?: number | string): string => {
  if (typeof tsOrDate === 'string' && tsOrDate.trim()) {
    const trimmed = tsOrDate.trim();
    // If already looks like a Shamsi date (contains /), return date portion
    if (trimmed.includes('/')) {
      return trimmed.split(/[،,\s]+/)[0] || trimmed;
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toLocaleDateString('fa-IR');
    }
    return trimmed;
  }
  if (typeof tsOrDate === 'number' && Number.isFinite(tsOrDate) && tsOrDate > 0) {
    return new Date(tsOrDate).toLocaleDateString('fa-IR');
  }
  return new Date().toLocaleDateString('fa-IR');
};

/**
 * Composes the canonical display string:
 * نام و نام خانوادگی - سمت دقیق - نام شرکت
 */
export const composeUserIdentityLabel = (
  fullName?: string,
  jobTitle?: string,
  orgName?: string,
): string => {
  const name = cleanPart(fullName);
  const title = cleanPart(jobTitle);
  const company = cleanPart(orgName);

  const parts: string[] = [];
  if (name) parts.push(name);
  if (title && title !== name) parts.push(title);
  if (company && company !== name && company !== title) parts.push(company);
  return parts.join(' - ');
};

/**
 * Authoritatively resolves a user's full name, exact HR job title, and organization/company name
 * from SystemAdminService + HRService (handling partial objects, user IDs, or legacy name strings).
 */
export const resolveFullUserIdentity = (
  userOrId?: (Partial<SystemUser> & { userId?: string; orgName?: string }) | string | null,
  fallback?: {
    name?: string;
    title?: string;
    orgId?: string;
    orgName?: string;
    orgType?: OrganizationType;
  },
): ResolvedUserIdentity => {
  const allUsers = SystemAdminService.getUsers();
  const allOrgs = SystemAdminService.getOrganizations();

  let matchedUser: SystemUser | undefined;
  let partialUser: (Partial<SystemUser> & { userId?: string; orgName?: string }) | undefined;

  if (typeof userOrId === 'string') {
    const key = cleanPart(userOrId);
    if (key) {
      matchedUser = allUsers.find(
        (u) =>
          u.id === key ||
          u.username === key ||
          cleanPart(u.fullName) === key ||
          cleanPart(u.fullName) === extractBaseName(key),
      );
    }
  } else if (userOrId && typeof userOrId === 'object') {
    partialUser = userOrId;
    const lookupId = cleanPart(userOrId.id || userOrId.userId);
    if (lookupId) {
      matchedUser = allUsers.find((u) => u.id === lookupId);
    }
    if (!matchedUser && userOrId.username) {
      matchedUser = allUsers.find((u) => u.username === userOrId.username);
    }
    if (!matchedUser && userOrId.fullName) {
      const base = extractBaseName(userOrId.fullName);
      matchedUser = allUsers.find(
        (u) => cleanPart(u.fullName) === base || cleanPart(u.fullName) === cleanPart(userOrId.fullName),
      );
    }
  }

  // Fallback name lookup if still unmatched
  if (!matchedUser && fallback?.name) {
    const base = extractBaseName(fallback.name);
    if (base) {
      matchedUser = allUsers.find(
        (u) => cleanPart(u.fullName) === base || u.username === base,
      );
    }
  }

  const lookupSource: any = matchedUser
    ? { ...partialUser, ...matchedUser }
    : partialUser || (fallback?.name ? { fullName: extractBaseName(fallback.name), orgId: fallback.orgId, jobTitle: fallback.title } : undefined);

  let hrProfile: ReturnType<typeof HRService.getUserHRProfile> | null = null;
  if (lookupSource) {
    try {
      hrProfile = HRService.getUserHRProfile(lookupSource);
    } catch {
      hrProfile = null;
    }
  }

  const resolvedOrgId =
    cleanPart(hrProfile?.orgId) ||
    cleanPart(matchedUser?.orgId) ||
    cleanPart(partialUser?.orgId) ||
    cleanPart(fallback?.orgId);

  const resolvedOrg =
    hrProfile?.organization ||
    (resolvedOrgId ? allOrgs.find((o) => o.id === resolvedOrgId) || SystemAdminService.getOrganization(resolvedOrgId) : undefined);

  const rawFullName =
    cleanPart(hrProfile?.fullName) ||
    cleanPart(matchedUser?.fullName) ||
    cleanPart(partialUser?.fullName) ||
    cleanPart(matchedUser?.username) ||
    cleanPart(partialUser?.username) ||
    extractBaseName(fallback?.name) ||
    cleanPart(fallback?.name);

  // Prioritize exact job title (سمت دقیق شغلی) from HR Dossier, then SystemUser, then fallback, then generic level
  const rawJobTitle =
    cleanPart(hrProfile?.jobTitle) ||
    cleanPart(matchedUser?.jobTitle) ||
    cleanPart(partialUser?.jobTitle) ||
    cleanPart(fallback?.title) ||
    cleanPart(hrProfile?.jobLevel) ||
    cleanPart(matchedUser?.jobLevel) ||
    cleanPart(partialUser?.jobLevel) ||
    (matchedUser?.role === 'SYSTEM_ADMIN' || partialUser?.role === 'SYSTEM_ADMIN'
      ? 'مدیر کل سیستم'
      : matchedUser?.role === 'ORG_ADMIN' || partialUser?.role === 'ORG_ADMIN'
        ? 'مدیر پروژه'
        : matchedUser?.role === 'ORG_MANAGER' || partialUser?.role === 'ORG_MANAGER'
          ? 'سرپرست کارگاه'
          : '');

  const rawOrgName =
    cleanPart(resolvedOrg?.name) ||
    cleanPart(partialUser?.orgName) ||
    cleanPart(fallback?.orgName) ||
    (matchedUser?.role === 'SYSTEM_ADMIN' || partialUser?.role === 'SYSTEM_ADMIN'
      ? 'مدیریت سامانه'
      : '');

  const displayLabel = composeUserIdentityLabel(rawFullName, rawJobTitle, rawOrgName) || cleanPart(fallback?.name) || 'کاربر سیستم';

  return {
    userId: matchedUser?.id || partialUser?.id || partialUser?.userId,
    fullName: rawFullName || cleanPart(fallback?.name) || 'کاربر سیستم',
    jobTitle: rawJobTitle,
    orgName: rawOrgName,
    orgId: resolvedOrgId || undefined,
    orgType: hrProfile?.orgType || resolvedOrg?.type || fallback?.orgType,
    signature: hrProfile?.signature || matchedUser?.signature || partialUser?.signature,
    displayLabel,
  };
};

/**
 * Standardizes user display labels across the application.
 * Strictly includes: Full Name - Exact Job Title - Company Name
 * Automatically enriches missing exact job title or company name from HR & SystemAdmin.
 */
export const formatUserDisplay = (user?: Partial<SystemUser> | null, org?: Organization) => {
  if (!user) return '';
  const resolved = resolveFullUserIdentity(user, {
    name: user.fullName || user.username,
    title: user.jobTitle || user.jobLevel,
    orgId: org?.id || user.orgId,
    orgName: org?.name,
    orgType: org?.type,
  });
  return resolved.displayLabel;
};

/**
 * Standardized formal display:
 * Strictly: نام و نام خانوادگی - سمت دقیق - نام شرکت
 */
export const formatUserDisplayFormal = (user?: Partial<SystemUser> | null, org?: Organization) => {
  return formatUserDisplay(user, org);
};

/**
 * Resolves full sender (actor) and recipient (assignee) identities plus signature date
 * for any WorkflowEvent (both newly created and legacy records).
 */
export const resolveWorkflowEventParticipants = (event: any): {
  actor: ResolvedUserIdentity;
  assignee: ResolvedUserIdentity | null;
  signatureDate: string;
} => {
  const actor = resolveFullUserIdentity(event?.actorUserId || undefined, {
    name: event?.actorName,
    title: event?.actorTitle,
    orgId: event?.actorOrgId,
    orgName: event?.actorOrgName,
    orgType: event?.actorOrgType,
  });

  const assigneeIdRaw = cleanPart(event?.assigneeUserId || event?.targetUserId);
  const assigneeNameRaw = cleanPart(event?.assigneeName || event?.targetUserName);

  let assignee: ResolvedUserIdentity | null = null;
  if (assigneeIdRaw || assigneeNameRaw) {
    // Handle comma-separated multi-assignees cleanly
    if (assigneeIdRaw.includes(',')) {
      const ids = assigneeIdRaw.split(',').map((s) => s.trim()).filter(Boolean);
      const resolvedList = ids.map((id) => resolveFullUserIdentity(id));
      assignee = {
        userId: assigneeIdRaw,
        fullName: resolvedList.map((r) => r.fullName).join('، '),
        jobTitle: resolvedList.map((r) => r.jobTitle).filter(Boolean).join('، '),
        orgName: Array.from(new Set(resolvedList.map((r) => r.orgName).filter(Boolean))).join('، '),
        displayLabel: resolvedList.map((r) => r.displayLabel).join(' | '),
      };
    } else {
      assignee = resolveFullUserIdentity(assigneeIdRaw || undefined, {
        name: assigneeNameRaw,
        title: event?.assigneeTitle || event?.targetUserJobTitle,
        orgId: event?.assigneeOrgId || event?.targetOrgId,
        orgName: event?.assigneeOrgName || event?.targetOrgName,
      });
    }
  }

  const signatureDate = formatSignatureDate(event?.signatureDate || event?.timestamp);

  return { actor, assignee, signatureDate };
};
