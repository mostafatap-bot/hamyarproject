import { SystemUser, Organization, OrganizationType } from '../../systemAdminTypes';
import { SystemAdminService } from '../../services/systemAdminService';
import { GlobalCacheService } from '../../services/globalCacheService';
import { DatabaseBackupService } from '../../services/databaseBackupService';
import { safeSetStorage, safeGetStorage } from './safeStorage';
import { resolveFullUserIdentity } from './userFormatter';
import { formatShamsiDate } from '../../utils/dateUtils';

export type ChannelType =
  | 'GENERAL_CHANNEL'
  | 'INTERNAL_ORG_CHANNEL'
  | 'TOPIC_CHANNEL'
  | 'INTERNAL_DIRECT'
  | 'CROSS_ORG_DIRECT';

export type MessageCategoryTag =
  | 'NORMAL'
  | 'URGENT'
  | 'TECHNICAL'
  | 'HSE'
  | 'PROCUREMENT'
  | 'DIRECTIVE';

export interface MessageAttachment {
  name: string;
  size: number;
  type: 'IMAGE' | 'PDF' | 'EXCEL' | 'DOCUMENT';
  mimeType: string;
  url: string;
}

export interface LinkedDocumentRef {
  docType: 'LETTER' | 'MEETING';
  docId: string;
  docNumber: string;
  docTitle: string;
  docDate?: string;
}

export interface MessageReplyRef {
  id: string;
  senderName: string;
  senderRoleTitle?: string;
  senderOrgName?: string;
  content: string;
}

export interface ProjectMessage {
  id: string;
  conversationId: string;
  projectId: string;
  senderId: string;
  senderName: string;
  senderRoleTitle: string;
  senderOrgId: string;
  senderOrgName: string;
  senderOrgType: OrganizationType;
  content: string;
  timestamp: string;
  createdAt: number;
  categoryTag?: MessageCategoryTag;
  replyTo?: MessageReplyRef;
  attachment?: MessageAttachment;
  linkedDoc?: LinkedDocumentRef;
  isPinned?: boolean;
  readBy?: string[];
  isDeleted?: boolean;
  deletedAt?: number;
  deletedByName?: string;
  deletedByRole?: string;
  editedAt?: number;
}

export interface ProjectConversation {
  id: string;
  projectId: string;
  type: ChannelType;
  title: string;
  subtitle?: string;
  topicTag?: string;
  orgId?: string;
  creatorOrgId?: string;
  creatorOrgType?: OrganizationType;
  isCrossOrgChannel?: boolean;
  participantIds?: string[];
  participantNames?: string[];
  participantRoles?: string[];
  participantOrgIds?: string[];
  participantOrgNames?: string[];
  participantOrgTypes?: OrganizationType[];
  createdByUserId?: string;
  createdByName?: string;
  lastMessageText?: string;
  lastMessageTime?: string;
  lastReadByUser?: Record<string, number>;
  updatedAt: number;
  pinned?: boolean;
}

export const CONVOS_STORAGE_KEY = 'hamyar_communications_conversations_v2';
export const MSGS_STORAGE_KEY = 'hamyar_communications_messages_v2';
export const LEGACY_CHATS_STORAGE_KEY = 'hamyar_communications_chats';

/**
 * 15-minute self-delete window in milliseconds (15 * 60 * 1000)
 */
export const MESSAGE_SELF_DELETE_WINDOW_MS = 15 * 60 * 1000;

export const MESSAGE_CATEGORY_META: Record<
  MessageCategoryTag,
  { label: string; shortLabel: string; badgeClass: string; borderClass: string }
> = {
  NORMAL: {
    label: 'عادی / هماهنگی جاری',
    shortLabel: 'عادی',
    badgeClass: 'bg-stone-100 text-stone-700 border-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700',
    borderClass: 'border-stone-200 dark:border-stone-700',
  },
  URGENT: {
    label: 'فوری / توقف یا هشدار کارگاهی',
    shortLabel: 'فوری',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
    borderClass: 'border-rose-300 dark:border-rose-800',
  },
  DIRECTIVE: {
    label: 'دستور کار / ابلاغ اجرایی',
    shortLabel: 'دستور کار',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
    borderClass: 'border-amber-300 dark:border-amber-800',
  },
  TECHNICAL: {
    label: 'فنی، مهندسی و کنترل کیفیت',
    shortLabel: 'فنی و مهندسی',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
    borderClass: 'border-blue-300 dark:border-blue-800',
  },
  HSE: {
    label: 'ایمنی، بهداشت و محیط زیست (HSE)',
    shortLabel: 'ایمنی HSE',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
    borderClass: 'border-emerald-300 dark:border-emerald-800',
  },
  PROCUREMENT: {
    label: 'تدارکات، مصالح و ماشین‌آلات',
    shortLabel: 'تدارکات و مصالح',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800/70',
    borderClass: 'border-purple-300 dark:border-purple-800',
  },
};

/**
 * Authoritatively checks whether a user is a Project Manager (مدیر پروژه) or Workshop Supervisor (سرپرست کارگاه)
 * in their organization (or System Admin).
 * Only these leaders can create channels and conduct cross-organization direct messaging.
 */
export const isSeniorSiteLeader = (user?: SystemUser | null): boolean => {
  if (!user) return false;
  if (
    user.role === 'SYSTEM_ADMIN' ||
    user.role === 'ORG_ADMIN' ||
    user.role === 'ORG_MANAGER'
  ) {
    return true;
  }
  const identity = resolveFullUserIdentity(user);
  const combined = `${identity.jobTitle || ''} ${user.jobTitle || ''} ${user.jobLevel || ''}`.trim();
  return (
    combined.includes('مدیر پروژه') ||
    combined.includes('سرپرست کارگاه') ||
    combined.includes('مدیر عامل') ||
    combined.includes('مدیرعامل') ||
    combined.includes('سرپرست نظارت') ||
    combined.includes('سرپرست دستگاه نظارت') ||
    combined.includes('نماینده کارفرما') ||
    combined.includes('مدیر طرح')
  );
};

/**
 * Checks whether the user is specifically an Employer Project Manager or Employer Workshop Supervisor
 * (or System Admin), granting them visibility to select members across ALL organizations of the project when creating a channel.
 */
export const isEmployerSiteLeader = (
  user?: SystemUser | null,
  orgs?: Organization[]
): boolean => {
  if (!user) return false;
  if (user.role === 'SYSTEM_ADMIN') return true;
  if (!isSeniorSiteLeader(user)) return false;

  const orgsList = orgs || SystemAdminService.getOrganizations();
  const userOrg = orgsList.find((o) => o.id === user.orgId);
  if (userOrg?.type === OrganizationType.EMPLOYER) return true;

  const identity = resolveFullUserIdentity(user);
  return identity.orgType === OrganizationType.EMPLOYER;
};

/**
 * Resolves the exact HR role title for a user without hardcoded demo IDs.
 */
export const getExactUserRoleTitle = (user?: SystemUser | null): string => {
  if (!user) return 'کارشناس پروژه';
  const identity = resolveFullUserIdentity(user);
  if (identity.jobTitle) return identity.jobTitle;
  if (user.role === 'SYSTEM_ADMIN') return 'مدیر کل سیستم';
  if (user.role === 'ORG_ADMIN') return 'مدیر پروژه';
  if (user.role === 'ORG_MANAGER') return 'سرپرست کارگاه';
  return 'کارشناس پروژه';
};

/**
 * Checks if a user is assigned to the given project (or if no explicit restriction exists).
 */
export const isUserInProject = (user: SystemUser, projectId: string): boolean => {
  if (!user || user.isActive === false) return false;
  if (user.role === 'SYSTEM_ADMIN') return true;
  if (!projectId) return true;
  if (!Array.isArray(user.projectIds) || user.projectIds.length === 0) {
    const org = SystemAdminService.getOrganization(user.orgId);
    if (org && Array.isArray((org as any).projectIds) && (org as any).projectIds.length > 0) {
      return (org as any).projectIds.map(String).includes(String(projectId));
    }
    return true;
  }
  return user.projectIds.map(String).includes(String(projectId));
};

/**
 * Determines whether `viewer` is the authoritative manager (creator) of `convo`.
 * - For TOPIC_CHANNEL: strictly `convo.createdByUserId === viewer.id` (or SYSTEM_ADMIN).
 * - For INTERNAL_ORG_CHANNEL: `convo.createdByUserId === viewer.id`, or if default org channel, the PM/Workshop Supervisor of that org.
 * - For GENERAL_CHANNEL: `convo.createdByUserId === viewer.id`, or the Employer PM / Workshop Supervisor.
 */
export const isChannelManagerForConversation = (
  convo?: ProjectConversation | null,
  viewer?: SystemUser | null,
  orgs?: Organization[]
): boolean => {
  if (!convo || !viewer) return false;
  if (viewer.role === 'SYSTEM_ADMIN') return true;

  if (convo.type === 'TOPIC_CHANNEL') {
    return Boolean(convo.createdByUserId && convo.createdByUserId === viewer.id);
  }

  if (convo.type === 'INTERNAL_ORG_CHANNEL') {
    if (convo.createdByUserId && convo.createdByUserId === viewer.id) return true;
    return convo.orgId === viewer.orgId && isSeniorSiteLeader(viewer);
  }

  if (convo.type === 'GENERAL_CHANNEL') {
    if (convo.createdByUserId && convo.createdByUserId === viewer.id) return true;
    return isEmployerSiteLeader(viewer, orgs);
  }

  // For Direct Messages, only the creator who initiated the DM can delete the conversation
  if (convo.type === 'INTERNAL_DIRECT' || convo.type === 'CROSS_ORG_DIRECT') {
    return Boolean(convo.createdByUserId && convo.createdByUserId === viewer.id);
  }

  return false;
};

/**
 * Strictly determines if a user is allowed to see and access a conversation based on organizational and membership governance:
 * 1. GENERAL_CHANNEL: visible to active project members (or explicit participantIds if customized).
 * 2. INTERNAL_ORG_CHANNEL: strictly visible ONLY to members of that specific organization (`viewer.orgId === convo.orgId`) who are members of the channel (`participantIds`). Never visible to other organizations!
 * 3. TOPIC_CHANNEL:
 *    - Visible ONLY to users explicitly listed in `convo.participantIds` (or `convo.createdByUserId`).
 *    - Furthermore, if the channel was created by a non-Employer organization (Consultant or Contractor), users from other organizations can NEVER see it.
 *    - If created by an Employer leader (`creatorOrgType === EMPLOYER`), users from other organizations can see it ONLY IF their user ID is explicitly in `convo.participantIds`.
 * 4. INTERNAL_DIRECT / CROSS_ORG_DIRECT: visible only to the participating users (`convo.participantIds`).
 */
export const canUserAccessConversation = (
  convo: ProjectConversation,
  viewer?: SystemUser | null,
  orgs?: Organization[]
): boolean => {
  if (!convo || !viewer) return false;
  if (viewer.role === 'SYSTEM_ADMIN') return true;

  if (convo.type === 'GENERAL_CHANNEL') {
    if (Array.isArray(convo.participantIds) && convo.participantIds.length > 0) {
      return (
        convo.participantIds.includes(viewer.id) ||
        convo.createdByUserId === viewer.id ||
        isEmployerSiteLeader(viewer, orgs)
      );
    }
    return true;
  }

  if (convo.type === 'INTERNAL_ORG_CHANNEL') {
    // Strictly isolated to the owning organization
    if (convo.orgId !== viewer.orgId) return false;
    if (convo.createdByUserId === viewer.id || isSeniorSiteLeader(viewer)) return true;
    if (Array.isArray(convo.participantIds) && convo.participantIds.length > 0) {
      return convo.participantIds.includes(viewer.id);
    }
    return true;
  }

  if (convo.type === 'TOPIC_CHANNEL') {
    const isCreator = convo.createdByUserId === viewer.id;
    const isExplicitMember =
      Array.isArray(convo.participantIds) && convo.participantIds.includes(viewer.id);

    // Must be creator or explicit member
    if (!isCreator && !isExplicitMember) return false;

    // Determine creator organization type
    const orgsList = orgs || SystemAdminService.getOrganizations();
    const creatorOrgId = convo.creatorOrgId || convo.orgId;
    const creatorOrg = creatorOrgId ? orgsList.find((o) => o.id === creatorOrgId) : undefined;
    const effectiveCreatorOrgType = convo.creatorOrgType || creatorOrg?.type;

    // If the channel belongs to a non-Employer organization (Consultant or Contractor),
    // no user from another organization may ever see it.
    if (
      effectiveCreatorOrgType &&
      effectiveCreatorOrgType !== OrganizationType.EMPLOYER &&
      creatorOrgId &&
      viewer.orgId !== creatorOrgId
    ) {
      return false;
    }

    return true;
  }

  if (convo.type === 'INTERNAL_DIRECT' || convo.type === 'CROSS_ORG_DIRECT') {
    return Boolean(
      convo.createdByUserId === viewer.id ||
        (Array.isArray(convo.participantIds) && convo.participantIds.includes(viewer.id))
    );
  }

  return false;
};

/**
 * Evaluates whether `viewer` can delete a specific message (`msg`) in `convo` at timestamp `nowMs`:
 * - Channel Manager (`isChannelManagerForConversation`) can delete any message in their channel at any time.
 * - Message Sender (`msg.senderId === viewer.id`) can delete their own message ONLY within 15 minutes (`MESSAGE_SELF_DELETE_WINDOW_MS`) of `msg.createdAt`.
 * - After 15 minutes, regular senders cannot delete their message.
 */
export const evaluateMessageDeletePermission = (
  msg: ProjectMessage,
  convo?: ProjectConversation | null,
  viewer?: SystemUser | null,
  orgs?: Organization[],
  nowMs: number = Date.now()
): {
  canDelete: boolean;
  isChannelManagerOverride: boolean;
  isOwnMessage: boolean;
  remainingMs: number;
  remainingMinutesLabel: string;
  expiredForSender: boolean;
} => {
  if (!viewer || !msg || msg.isDeleted) {
    return {
      canDelete: false,
      isChannelManagerOverride: false,
      isOwnMessage: false,
      remainingMs: 0,
      remainingMinutesLabel: '',
      expiredForSender: false,
    };
  }

  const isManager = isChannelManagerForConversation(convo, viewer, orgs);
  const isOwn = msg.senderId === viewer.id;
  const elapsedMs = Math.max(0, nowMs - (msg.createdAt || 0));
  const remainingMs = Math.max(0, MESSAGE_SELF_DELETE_WINDOW_MS - elapsedMs);
  const withinWindow = remainingMs > 0;

  const remainingMin = Math.ceil(remainingMs / 60000);
  const remainingMinutesLabel =
    remainingMs > 0 ? `${remainingMin} دقیقه فرصت حذف` : 'منقضی‌شده (بیش از ۱۵ دقیقه)';

  if (isOwn && withinWindow) {
    return {
      canDelete: true,
      isChannelManagerOverride: false,
      isOwnMessage: true,
      remainingMs,
      remainingMinutesLabel,
      expiredForSender: false,
    };
  }

  if (isManager && (convo?.type === 'GENERAL_CHANNEL' || convo?.type === 'INTERNAL_ORG_CHANNEL' || convo?.type === 'TOPIC_CHANNEL')) {
    return {
      canDelete: true,
      isChannelManagerOverride: true,
      isOwnMessage: isOwn,
      remainingMs,
      remainingMinutesLabel: isOwn && !withinWindow ? 'حذف توسط مدیر کانال' : remainingMinutesLabel,
      expiredForSender: isOwn && !withinWindow,
    };
  }

  return {
    canDelete: false,
    isChannelManagerOverride: false,
    isOwnMessage: isOwn,
    remainingMs: 0,
    remainingMinutesLabel,
    expiredForSender: isOwn && !withinWindow,
  };
};

/**
 * Returns the perspective-aware conversation title & subtitle for the logged-in viewer.
 * Solves the Direct Message bug where User B saw their own name instead of User A's name.
 */
export const getConversationDisplayForViewer = (
  convo: ProjectConversation,
  viewer?: SystemUser | null,
  allUsers?: SystemUser[],
  allOrgs?: Organization[]
): { title: string; subtitle: string; peerUser?: SystemUser; peerOrgType?: OrganizationType } => {
  if (
    (convo.type === 'INTERNAL_DIRECT' || convo.type === 'CROSS_ORG_DIRECT') &&
    Array.isArray(convo.participantIds) &&
    convo.participantIds.length > 0
  ) {
    const viewerId = viewer?.id || '';
    const peerIndex = convo.participantIds.findIndex((id) => id !== viewerId);
    const effectiveIdx = peerIndex >= 0 ? peerIndex : 0;
    const peerId = convo.participantIds[effectiveIdx];

    const usersList = allUsers || SystemAdminService.getUsers();
    const orgsList = allOrgs || SystemAdminService.getOrganizations();
    const peerUser = usersList.find((u) => u.id === peerId);

    if (peerUser) {
      const identity = resolveFullUserIdentity(peerUser);
      const peerOrg = orgsList.find((o) => o.id === peerUser.orgId);
      const roleTitle = identity.jobTitle || getExactUserRoleTitle(peerUser);
      const orgName = identity.orgName || peerOrg?.name || convo.participantOrgNames?.[effectiveIdx] || '';
      return {
        title: `${identity.fullName || peerUser.fullName} (${roleTitle})`,
        subtitle:
          convo.type === 'CROSS_ORG_DIRECT'
            ? `مکاتبه مستقیم بین‌سازمانی · ${orgName}`
            : `گفتگوی مستقیم درون‌سازمانی · ${orgName}`,
        peerUser,
        peerOrgType: identity.orgType || peerOrg?.type || convo.participantOrgTypes?.[effectiveIdx],
      };
    }

    const fallbackName = convo.participantNames?.[effectiveIdx] || convo.title;
    const fallbackRole = convo.participantRoles?.[effectiveIdx] || '';
    const fallbackOrg = convo.participantOrgNames?.[effectiveIdx] || convo.subtitle || '';
    return {
      title: fallbackRole && !fallbackName.includes(fallbackRole) ? `${fallbackName} (${fallbackRole})` : fallbackName,
      subtitle: fallbackOrg,
      peerOrgType: convo.participantOrgTypes?.[effectiveIdx],
    };
  }

  return {
    title: convo.title,
    subtitle: convo.subtitle || '',
  };
};

/**
 * Loads all conversations and messages, migrating any legacy `hamyar_communications_chats` records
 * and stripping any corrupted demo PDF base64 strings.
 */
export const loadMessagingStore = (): {
  conversations: ProjectConversation[];
  messages: ProjectMessage[];
} => {
  let conversations = safeGetStorage<ProjectConversation[]>(CONVOS_STORAGE_KEY, []);
  let messages = safeGetStorage<ProjectMessage[]>(MSGS_STORAGE_KEY, []);

  if (!Array.isArray(conversations)) conversations = [];
  if (!Array.isArray(messages)) messages = [];

  if (conversations.length === 0 && messages.length === 0) {
    const legacyChats = safeGetStorage<any[]>(LEGACY_CHATS_STORAGE_KEY, []);
    if (Array.isArray(legacyChats) && legacyChats.length > 0) {
      const restoredConvos: ProjectConversation[] = [];
      const restoredMsgs: ProjectMessage[] = [];
      legacyChats.forEach((item: any) => {
        if (item && item.id && item.type && item.title) {
          const { messages: embeddedMsgs, ...convoFields } = item;
          restoredConvos.push(convoFields as ProjectConversation);
          if (Array.isArray(embeddedMsgs)) {
            embeddedMsgs.forEach((m: any) => {
              if (m && m.id && m.conversationId) {
                restoredMsgs.push(m as ProjectMessage);
              }
            });
          }
        }
      });
      if (restoredConvos.length > 0) {
        conversations = restoredConvos;
        messages = restoredMsgs;
      }
    }
  }

  let sanitizedAny = false;
  messages = messages.map((m) => {
    if (
      m?.attachment?.url &&
      m.attachment.url.includes('JVBERi0xLjQKJcTl8uXr') &&
      m.attachment.url.length < 300
    ) {
      sanitizedAny = true;
      const { attachment: _badAttachment, ...rest } = m;
      return rest;
    }
    return m;
  });

  if (sanitizedAny) {
    saveMessagingStore(conversations, messages, false);
  }

  return { conversations, messages };
};

/**
 * Persists conversations and messages across v2 keys AND mirrors compact summaries to
 * `hamyar_communications_chats` so Dashboard counters, Cloud Backup/Restore, and Cascade Delete
 * remain 100% synchronized.
 */
export const saveMessagingStore = (
  conversations: ProjectConversation[],
  messages: ProjectMessage[],
  triggerSync = true
): boolean => {
  const okConvos = safeSetStorage(CONVOS_STORAGE_KEY, conversations);
  const okMsgs = safeSetStorage(MSGS_STORAGE_KEY, messages);

  try {
    const mirror = conversations.map((c) => {
      const convoMsgs = messages
        .filter((m) => m.conversationId === c.id)
        .slice(-30)
        .map((m) => {
          if (m.attachment && m.attachment.url && m.attachment.url.length > 35000) {
            return {
              ...m,
              attachment: { ...m.attachment, url: '' },
            };
          }
          return m;
        });
      return {
        ...c,
        messages: convoMsgs,
      };
    });
    safeSetStorage(LEGACY_CHATS_STORAGE_KEY, mirror);
  } catch {
    // ignore mirror error
  }

  GlobalCacheService.invalidateKeys([
    CONVOS_STORAGE_KEY,
    MSGS_STORAGE_KEY,
    LEGACY_CHATS_STORAGE_KEY,
  ]);

  if (triggerSync && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('messages-updated'));
    window.dispatchEvent(new Event('communications-updated'));
    window.dispatchEvent(new Event('dashboard-refresh'));
    try {
      DatabaseBackupService.triggerDebouncedSync(150);
    } catch {
      // ignore
    }
  }

  return okConvos && okMsgs;
};

/**
 * Ensures the active project has its canonical General Channel and Internal Organization Channels
 * with authoritative channel managers (`createdByUserId`) and explicit member lists (`participantIds`).
 */
export const ensureProjectDefaultChannels = (
  projectId: string,
  existingConvos: ProjectConversation[],
  existingMsgs: ProjectMessage[],
  orgs: Organization[]
): {
  conversations: ProjectConversation[];
  messages: ProjectMessage[];
  changed: boolean;
  generalChannelId: string;
} => {
  const pid = String(projectId || '1').trim();
  const canonicalGeneralId = `general_${pid}`;
  const allUsers = SystemAdminService.getUsers();
  const projectUsers = allUsers.filter((u) => u.isActive !== false && isUserInProject(u, pid));

  const employerOrg = orgs.find((o) => o.type === OrganizationType.EMPLOYER);
  const employerLeader =
    projectUsers.find((u) => u.orgId === employerOrg?.id && isSeniorSiteLeader(u)) ||
    projectUsers.find((u) => isEmployerSiteLeader(u, orgs));

  let updatedConvos = [...existingConvos];
  const updatedMsgs = [...existingMsgs];
  let changed = false;

  // Migrate any legacy unprefixed 'general' channel belonging to this project
  const legacyGeneralIdx = updatedConvos.findIndex(
    (c) => c.id === 'general' && String(c.projectId) === pid
  );
  if (legacyGeneralIdx >= 0) {
    updatedConvos[legacyGeneralIdx] = {
      ...updatedConvos[legacyGeneralIdx],
      id: canonicalGeneralId,
    };
    for (let i = 0; i < updatedMsgs.length; i++) {
      if (updatedMsgs[i].conversationId === 'general' && String(updatedMsgs[i].projectId) === pid) {
        updatedMsgs[i] = { ...updatedMsgs[i], conversationId: canonicalGeneralId };
      }
    }
    changed = true;
  }

  // Ensure General Channel for this project exists
  const generalIdx = updatedConvos.findIndex(
    (c) => String(c.projectId) === pid && c.type === 'GENERAL_CHANNEL'
  );
  if (generalIdx === -1) {
    const now = Date.now();
    updatedConvos.unshift({
      id: canonicalGeneralId,
      projectId: pid,
      type: 'GENERAL_CHANNEL',
      title: 'کانال عمومی هماهنگی کارگاه',
      subtitle: 'اطلاع‌رسانی عمومی، هماهنگی جبهه‌های کاری و دستورالعمل‌های مشترک کلیه ارکان پروژه',
      orgId: employerOrg?.id,
      creatorOrgId: employerOrg?.id,
      creatorOrgType: OrganizationType.EMPLOYER,
      isCrossOrgChannel: true,
      createdByUserId: employerLeader?.id,
      createdByName: employerLeader?.fullName || 'مدیر پروژه کارفرما',
      participantIds: projectUsers.map((u) => u.id),
      lastMessageText: 'کانال رسمی هماهنگی عمومی کارگاه فعال است.',
      lastMessageTime: formatShamsiDate(new Date(now).toISOString()),
      updatedAt: now,
      pinned: true,
    });
    changed = true;
  } else if (!updatedConvos[generalIdx].createdByUserId && employerLeader) {
    updatedConvos[generalIdx] = {
      ...updatedConvos[generalIdx],
      createdByUserId: employerLeader.id,
      createdByName: employerLeader.fullName,
      creatorOrgId: employerOrg?.id,
      creatorOrgType: OrganizationType.EMPLOYER,
    };
    changed = true;
  }

  // Ensure Internal Organization Channels exist for each real organization in the system
  const realOrgs = orgs.filter((o) => o && o.id && o.id !== 'SYSTEM');
  realOrgs.forEach((org, idx) => {
    const canonicalOrgChannelId = `internal_${pid}_${org.id}`;
    const legacyOrgChannelId = `internal_${org.id}`;

    const legacyIdx = updatedConvos.findIndex(
      (c) => c.id === legacyOrgChannelId && String(c.projectId) === pid
    );
    if (legacyIdx >= 0) {
      updatedConvos[legacyIdx] = {
        ...updatedConvos[legacyIdx],
        id: canonicalOrgChannelId,
        orgId: org.id,
      };
      for (let i = 0; i < updatedMsgs.length; i++) {
        if (
          updatedMsgs[i].conversationId === legacyOrgChannelId &&
          String(updatedMsgs[i].projectId) === pid
        ) {
          updatedMsgs[i] = { ...updatedMsgs[i], conversationId: canonicalOrgChannelId };
        }
      }
      changed = true;
    }

    const orgMembers = projectUsers.filter((u) => u.orgId === org.id);
    const orgLeader = orgMembers.find((u) => isSeniorSiteLeader(u));

    const existingOrgChannelIdx = updatedConvos.findIndex(
      (c) =>
        String(c.projectId) === pid &&
        c.type === 'INTERNAL_ORG_CHANNEL' &&
        c.orgId === org.id
    );

    if (existingOrgChannelIdx === -1) {
      const orgRoleTitle =
        org.type === OrganizationType.EMPLOYER
          ? 'کارفرما'
          : org.type === OrganizationType.CONSULTANT
          ? 'مشاور و دستگاه نظارت'
          : 'پیمانکار اجرایی';

      const now = Date.now() - (idx + 1) * 1000;
      updatedConvos.push({
        id: canonicalOrgChannelId,
        projectId: pid,
        type: 'INTERNAL_ORG_CHANNEL',
        title: `کانال داخلی ${org.name}`,
        subtitle: `هماهنگی تخصصی و تبادل مستندات درون‌سازمانی (${orgRoleTitle})`,
        orgId: org.id,
        creatorOrgId: org.id,
        creatorOrgType: org.type,
        isCrossOrgChannel: false,
        createdByUserId: orgLeader?.id,
        createdByName: orgLeader?.fullName || `مدیر ${org.name}`,
        participantIds: orgMembers.map((u) => u.id),
        lastMessageText: `فضای گفتگوی اختصاصی اعضای ${org.name}`,
        lastMessageTime: formatShamsiDate(new Date(now).toISOString()),
        updatedAt: now,
        pinned: true,
      });
      changed = true;
    } else {
      const existingCh = updatedConvos[existingOrgChannelIdx];
      if (!existingCh.createdByUserId && orgLeader) {
        updatedConvos[existingOrgChannelIdx] = {
          ...existingCh,
          createdByUserId: orgLeader.id,
          createdByName: orgLeader.fullName,
          creatorOrgId: org.id,
          creatorOrgType: org.type,
          participantIds:
            Array.isArray(existingCh.participantIds) && existingCh.participantIds.length > 0
              ? existingCh.participantIds
              : orgMembers.map((u) => u.id),
        };
        changed = true;
      }
    }
  });

  // Ensure any legacy TOPIC_CHANNEL has participantIds & creatorOrgId populated so it works seamlessly with strict member visibility
  updatedConvos = updatedConvos.map((c) => {
    if (c.type === 'TOPIC_CHANNEL' && (!Array.isArray(c.participantIds) || c.participantIds.length === 0)) {
      const creatorUser = allUsers.find((u) => u.id === c.createdByUserId);
      const creatorOrg = creatorUser ? orgs.find((o) => o.id === creatorUser.orgId) : employerOrg;
      const defaultMembers =
        creatorOrg?.type === OrganizationType.EMPLOYER
          ? projectUsers.map((u) => u.id)
          : projectUsers.filter((u) => u.orgId === creatorOrg?.id).map((u) => u.id);
      changed = true;
      return {
        ...c,
        orgId: c.orgId || creatorOrg?.id,
        creatorOrgId: c.creatorOrgId || creatorOrg?.id,
        creatorOrgType: c.creatorOrgType || creatorOrg?.type,
        participantIds: defaultMembers,
      };
    }
    return c;
  });

  const activeGeneral =
    updatedConvos.find((c) => String(c.projectId) === pid && c.type === 'GENERAL_CHANNEL')?.id ||
    canonicalGeneralId;

  return {
    conversations: updatedConvos,
    messages: updatedMsgs,
    changed,
    generalChannelId: activeGeneral,
  };
};

/**
 * Calculates unread message count for a specific conversation and user.
 */
export const getConversationUnreadCount = (
  convo: ProjectConversation,
  messages: ProjectMessage[],
  userId?: string
): number => {
  if (!userId) return 0;
  const lastReadTs = convo.lastReadByUser?.[userId] || 0;
  return messages.filter(
    (m) =>
      m.conversationId === convo.id &&
      !m.isDeleted &&
      m.senderId !== userId &&
      m.createdAt > lastReadTs &&
      !(Array.isArray(m.readBy) && m.readBy.includes(userId))
  ).length;
};

/**
 * Client-side image compressor for site photos so users can attach high-res smartphone camera photos
 * without exhausting browser localStorage quota (~80–140 KB output).
 */
export const compressAndEncodeAttachment = async (
  file: File
): Promise<{ attachment?: MessageAttachment; error?: string }> => {
  const fileName = file.name || 'attachment';
  const ext = fileName.split('.').pop()?.toLowerCase() || '';

  const isImg =
    file.type.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext);
  const isPdf = file.type === 'application/pdf' || ext === 'pdf';
  const isExcel =
    file.type.includes('spreadsheet') ||
    file.type.includes('excel') ||
    ['xls', 'xlsx', 'csv'].includes(ext);

  if (isImg) {
    if (file.size > 15 * 1024 * 1024) {
      return { error: 'حجم تصویر انتخاب‌شده بیش از ۱۵ مگابایت است.' };
    }
    try {
      const compressedDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر'));
        reader.onload = () => {
          const img = new Image();
          img.onerror = () => reject(new Error('فرمت تصویر نامعتبر است'));
          img.onload = () => {
            const MAX_DIM = 1400;
            let { width, height } = img;
            if (width > MAX_DIM || height > MAX_DIM) {
              if (width > height) {
                height = Math.round((height * MAX_DIM) / width);
                width = MAX_DIM;
              } else {
                width = Math.round((width * MAX_DIM) / height);
                height = MAX_DIM;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(reader.result as string);
              return;
            }
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.76);
            resolve(dataUrl);
          };
          img.src = reader.result as string;
        };
        reader.readAsDataURL(file);
      });

      const approxBytes = Math.round((compressedDataUrl.length * 3) / 4);
      return {
        attachment: {
          name: fileName,
          size: approxBytes,
          type: 'IMAGE',
          mimeType: 'image/jpeg',
          url: compressedDataUrl,
        },
      };
    } catch {
      return { error: 'خطا در پردازش و فشرده‌سازی تصویر کارگاهی.' };
    }
  }

  const MAX_DOC_BYTES = 1.5 * 1024 * 1024;
  if (file.size > MAX_DOC_BYTES) {
    return {
      error:
        'حجم فایل‌های سندی (PDF / Excel / Word) در پیام‌رسان حداکثر ۱.۵ مگابایت است. برای اسناد حجیم‌تر از بخش آرشیو اسناد (DCC) یا مکاتبات رسمی استفاده نمایید.',
    };
  }

  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('خطا در خواندن فایل'));
      reader.onload = () => resolve(reader.result as string);
      reader.readAsDataURL(file);
    });

    const attType: MessageAttachment['type'] = isPdf
      ? 'PDF'
      : isExcel
      ? 'EXCEL'
      : 'DOCUMENT';

    return {
      attachment: {
        name: fileName,
        size: file.size,
        type: attType,
        mimeType: file.type || 'application/octet-stream',
        url: dataUrl,
      },
    };
  } catch {
    return { error: 'خطا در بارگذاری فایل پیوست.' };
  }
};
