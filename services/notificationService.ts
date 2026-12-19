import { Notification, WorkflowAction } from '../types';
import { SystemUser } from '../systemAdminTypes';
import { SystemAdminService } from './systemAdminService';
import { DatabaseBackupService } from './databaseBackupService';
import { GlobalCacheService } from './globalCacheService';
import { resolveFullUserIdentity } from '../src/utils/userFormatter';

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

const STORAGE_KEY = 'hamyar_notifications';
const CHANNEL_NAME = 'hamyar_notifications_channel';
const SOUND_ENABLED_KEY = 'hamyar_notification_sound_enabled';
const DND_ENABLED_KEY = 'hamyar_notifications_dnd';
const TOMBSTONE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface SendDocumentParams {
  type?: 'WORKFLOW' | 'SYSTEM';
  action?: WorkflowAction;
  module:
    | 'MINUTES'
    | 'STATEMENTS'
    | 'CBS_STATEMENTS'
    | 'ESTIMATES'
    | 'PERMITS'
    | 'MATERIALS'
    | 'VARIATIONS'
    | 'ADJUSTMENT'
    | 'EXECUTION'
    | 'COMMUNICATIONS'
    | 'COMMUNICATIONS_MEETINGS'
    | 'COMMUNICATIONS_CHATS'
    | 'DCC'
    | 'QC'
    | 'HSE'
    | string;
  item: any;
  actor: SystemUser;
  targetUserId: string;
  targetOrgId?: string;
  message?: string;
  documentTitle?: string;
  documentCode?: string;
  priority?: 'NORMAL' | 'HIGH' | 'URGENT';
  targetModuleTab?: string;
}

export type ExtendedNotification = Notification & {
  documentType?: string;
  documentCode?: string;
  documentTitle?: string;
  documentNumber?: string;
  targetModuleTab?: string;
  senderName?: string;
  senderRoleName?: string;
  senderOrgName?: string;
  targetOrgName?: string;
  targetRoleName?: string;
  actionLabel?: string;
  statusLabel?: string;
  statusColor?: string;
  isDocumentRead?: boolean;
  readByUserIds?: string[];
  deletedByUserIds?: string[];
  updatedAt?: number;
  readAt?: number;
  deletedAt?: number;
  isDeleted?: boolean;
};

export interface ResolvedDocumentRouteInfo {
  tab: string;
  subTab: string;
  category: 'COMMUNICATIONS' | 'TECHNICAL_OFFICE' | 'QUALITY_HSE' | 'PLANNING' | 'EXECUTION_ARCHIVE';
  label: string;
  badgeColor: string;
}

export class NotificationService {
  private static audioCtx: AudioContext | null = null;
  private static lastChimeAt = 0;

  private static getRawNotifications(): ExtendedNotification[] {
    return GlobalCacheService.getParsedArray<ExtendedNotification>(STORAGE_KEY, []);
  }

  public static isWorkshopChannelNotification(
    n: Partial<ExtendedNotification> | null | undefined
  ): boolean {
    if (!n) return false;
    const mod = String(n.module || '').toUpperCase();
    const tab = String(n.targetModuleTab || '').toUpperCase();
    const deepLink = String(n.deepLink || '');
    const isChatNotif =
      mod === 'COMMUNICATIONS_CHATS' ||
      mod === 'CHATS' ||
      tab === 'CHATS' ||
      deepLink.includes('tab=chats');

    if (!isChatNotif) return false;

    // Broadcast channel notifications are never private direct messages
    if (n.toUserId === 'ALL') return true;

    const recId = String(n.recordId || '').trim();
    const recLower = recId.toLowerCase();

    // Direct message IDs always start with 'dm_'; check explicit channel prefixes first
    if (
      recLower === 'general' ||
      recLower.startsWith('general_') ||
      recLower.startsWith('internal_') ||
      recLower.startsWith('topic_') ||
      recLower.startsWith('chan_')
    ) {
      return true;
    }

    // Cross-check against stored conversations to be 100% accurate for all channel types
    if (recId) {
      try {
        const convos = GlobalCacheService.getParsedArray<any>(
          'hamyar_communications_conversations_v2',
          []
        );
        const matched = convos.find((c: any) => String(c?.id || '') === recId);
        if (matched && matched.type) {
          return matched.type !== 'INTERNAL_DIRECT' && matched.type !== 'CROSS_ORG_DIRECT';
        }
      } catch {
        // ignore storage lookup failures
      }
    }

    // Fallback text check for legacy deleted channels
    if (!recLower.startsWith('dm_')) {
      const combinedText = `${n.documentTitle || ''} ${n.message || ''}`;
      if (combinedText.includes('کانال')) return true;
    }

    return false;
  }

  private static getNotifications(): ExtendedNotification[] {
    return this.getRawNotifications().filter(
      (n) => !n?.isDeleted && !this.isWorkshopChannelNotification(n)
    );
  }

  private static saveNotifications(notifications: ExtendedNotification[]) {
    try {
      const now = Date.now();
      const pruned = notifications.filter(
        (n) => !n?.isDeleted || now - Number(n.deletedAt || n.updatedAt || 0) < TOMBSTONE_RETENTION_MS
      );
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pruned));
      GlobalCacheService.invalidate(STORAGE_KEY);
    } catch (error) {
      console.error('Error saving notifications:', error);
    }
  }

  private static getActiveUserIdentifiers(explicitUserId?: string, explicitUsername?: string): {
    userId: string;
    username: string;
    orgId: string;
  } {
    const activeUser = SystemAdminService.getCurrentUser();
    const userId = explicitUserId || activeUser?.id || '';
    const username =
      explicitUsername ||
      activeUser?.username ||
      (typeof window !== 'undefined' ? localStorage.getItem('current_username') || '' : '');
    const orgId =
      activeUser?.orgId ||
      (typeof window !== 'undefined' ? localStorage.getItem('user_org_id') || '' : '');
    return { userId, username, orgId };
  }

  public static isNotificationDeletedForUser(
    n: ExtendedNotification,
    userId: string,
    username?: string
  ): boolean {
    if (!n || n.isDeleted) return true;
    if (Array.isArray(n.deletedByUserIds) && n.deletedByUserIds.length > 0) {
      if (userId && n.deletedByUserIds.includes(userId)) return true;
      if (username && n.deletedByUserIds.includes(username)) return true;
    }
    return false;
  }

  public static isNotificationReadForUser(
    n: ExtendedNotification,
    userId: string,
    username?: string
  ): boolean {
    if (!n) return true;
    if (Array.isArray(n.readByUserIds)) {
      if (userId && n.readByUserIds.includes(userId)) return true;
      if (username && n.readByUserIds.includes(username)) return true;
      if (n.toUserId === 'ALL') return false;
    }
    if (n.toUserId === 'ALL') {
      return false;
    }
    return n.status === 'READ';
  }

  private static applyReadForUser(
    n: ExtendedNotification,
    userId: string,
    username: string,
    nowTs: number
  ): boolean {
    const isAlreadyRead = this.isNotificationReadForUser(n, userId, username);
    if (isAlreadyRead) return false;

    const existingSet = new Set<string>(Array.isArray(n.readByUserIds) ? n.readByUserIds : []);
    if (userId) existingSet.add(userId);
    if (username) existingSet.add(username);
    n.readByUserIds = Array.from(existingSet);

    if (n.toUserId !== 'ALL') {
      n.status = 'READ';
    }
    n.readAt = nowTs;
    n.updatedAt = nowTs;
    return true;
  }

  private static applyUnreadForUser(
    n: ExtendedNotification,
    userId: string,
    username: string,
    nowTs: number
  ): boolean {
    const isCurrentlyRead = this.isNotificationReadForUser(n, userId, username);
    if (!isCurrentlyRead) return false;

    if (Array.isArray(n.readByUserIds)) {
      n.readByUserIds = n.readByUserIds.filter((id) => id !== userId && id !== username);
    }
    if (n.toUserId !== 'ALL') {
      n.status = 'UNREAD';
    }
    n.updatedAt = nowTs;
    return true;
  }

  private static applyDeleteForUser(
    n: ExtendedNotification,
    userId: string,
    username: string,
    nowTs: number
  ): boolean {
    if (this.isNotificationDeletedForUser(n, userId, username)) return false;

    if (n.toUserId === 'ALL') {
      const existingDel = new Set<string>(Array.isArray(n.deletedByUserIds) ? n.deletedByUserIds : []);
      if (userId) existingDel.add(userId);
      if (username) existingDel.add(username);
      n.deletedByUserIds = Array.from(existingDel);
      this.applyReadForUser(n, userId, username, nowTs);
      n.updatedAt = nowTs;
      return true;
    }

    n.isDeleted = true;
    n.deletedAt = nowTs;
    n.updatedAt = nowTs;
    n.status = 'READ';
    return true;
  }

  private static isRecipientForUser(
    n: ExtendedNotification,
    userId: string,
    username: string,
    orgId?: string
  ): boolean {
    if (!n || this.isNotificationDeletedForUser(n, userId, username)) return false;
    if (this.isWorkshopChannelNotification(n)) return false;
    if (n.fromUserId === userId || (username && n.fromUserId === username)) {
      return false;
    }
    const rawTo = String(n.toUserId || '').trim();
    const rawToLower = rawTo.toLowerCase();
    const uidLower = String(userId || '').trim().toLowerCase();
    const unameLower = String(username || '').trim().toLowerCase();

    if (
      (uidLower && rawToLower === uidLower) ||
      (unameLower && rawToLower === unameLower)
    ) {
      return true;
    }

    const resolveIsSystemAdmin = (): boolean => {
      if (uidLower === 'admin' || unameLower === 'admin') return true;
      const allUsers = SystemAdminService.getUsers();
      const matched = allUsers.find(
        (u) =>
          String(u.id || '').trim().toLowerCase() === uidLower ||
          (unameLower !== '' && String(u.username || '').trim().toLowerCase() === unameLower)
      );
      if (matched?.role === 'SYSTEM_ADMIN') return true;
      try {
        const curUser = SystemAdminService.getCurrentUser();
        if (
          curUser &&
          curUser.role === 'SYSTEM_ADMIN' &&
          (String(curUser.id || '').trim().toLowerCase() === uidLower ||
            (unameLower !== '' && String(curUser.username || '').trim().toLowerCase() === unameLower))
        ) {
          return true;
        }
      } catch {}
      return false;
    };

    if (rawToLower === 'system_admin' && resolveIsSystemAdmin()) {
      return true;
    }

    if (rawTo.includes(',')) {
      const targets = rawTo.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (
        (uidLower && targets.includes(uidLower)) ||
        (unameLower && targets.includes(unameLower)) ||
        (targets.includes('system_admin') && resolveIsSystemAdmin())
      ) {
        return true;
      }
    }
    if (rawTo === 'ALL') {
      const allUsers = SystemAdminService.getUsers();
      const matchedUser = allUsers.find(
        (u) => u.id === userId || (username && u.username === username)
      );
      const isSystemAdmin = matchedUser?.role === 'SYSTEM_ADMIN' || resolveIsSystemAdmin();
      const effectiveOrgId = orgId || matchedUser?.orgId || '';

      if (n.orgId && effectiveOrgId && n.orgId !== effectiveOrgId && !isSystemAdmin) {
        return false;
      }

      if (n.projectId && matchedUser && !isSystemAdmin) {
        if (!SystemAdminService.canUserAccessProject(n.projectId, matchedUser)) {
          return false;
        }
      }

      return true;
    }
    return false;
  }

  private static normalizeForUser(
    n: ExtendedNotification,
    userId: string,
    username?: string
  ): ExtendedNotification {
    const isRead = this.isNotificationReadForUser(n, userId, username);
    return {
      ...n,
      status: isRead ? 'READ' : 'UNREAD',
    };
  }

  /**
   * Generates a clean URL / deepLink based on the module and recordId
   */
  public static buildDeepLink(module: string, recordId: string, projectId?: string, item?: any): string {
    const pId = projectId ? `&projectId=${projectId}` : '';
    const upper = (module || '').toUpperCase();
    switch (upper) {
      case 'CBS_STATEMENTS':
        return `/cbs-statements?tab=details&recordId=${recordId}${pId}`;
      case 'STATEMENTS':
        if (item && 'values' in item && Array.isArray(item.values)) {
          return `/cbs-statements?tab=details&recordId=${recordId}${pId}`;
        }
        return `/technical-office?tab=statements&recordId=${recordId}${pId}`;
      case 'MINUTES':
        return `/technical-office?tab=minutes&recordId=${recordId}${pId}`;
      case 'ESTIMATES':
        return `/technical-office?tab=estimate&recordId=${recordId}${pId}`;
      case 'PERMITS':
        return `/technical-office?tab=permits&recordId=${recordId}${pId}`;
      case 'DRAWINGS':
        return `/technical-office?tab=drawings&recordId=${recordId}${pId}`;
      case 'MATERIALS':
      case 'MRS':
      case 'MIV':
      case 'MRV':
      case 'STOCKTAKING':
        return `/technical-office?tab=materials&recordId=${recordId}${pId}`;
      case 'VARIATIONS':
        return `/technical-office?tab=variation&recordId=${recordId}${pId}`;
      case 'ADJUSTMENT':
        return `/technical-office?tab=adjustment&recordId=${recordId}${pId}`;
      case 'EXECUTION':
        return `/execution?tab=reports&recordId=${recordId}${pId}`;
      case 'COMMUNICATIONS':
        return `/communications?tab=letters&recordId=${recordId}${pId}`;
      case 'COMMUNICATIONS_MEETINGS':
      case 'MEETINGS':
        return `/communications?tab=meetings&recordId=${recordId}${pId}`;
      case 'COMMUNICATIONS_CHATS':
      case 'CHATS':
        return `/communications?tab=chats&recordId=${recordId}${pId}`;
      case 'QC':
      case 'QUALITY_CONTROL': {
        if (item?.rfiNumber) return `/quality-control?tab=inspections&recordId=${recordId}${pId}`;
        if (item?.testNumber) return `/quality-control?tab=lab-tests&recordId=${recordId}${pId}`;
        return `/quality-control?tab=ncrs&recordId=${recordId}${pId}`;
      }
      case 'HSE': {
        if (item?.incidentType) return `/hse?tab=INCIDENTS&recordId=${recordId}${pId}`;
        if (item?.environmentalAspect || item?.aspect) return `/hse?tab=ENVIRONMENTAL&recordId=${recordId}${pId}`;
        if (item?.kpiStats) return `/hse?tab=PERIODIC&recordId=${recordId}${pId}`;
        if (item?.hsePolicy || item?.policyStatement) return `/hse?tab=PLAN&recordId=${recordId}${pId}`;
        return `/hse?tab=PERMITS&recordId=${recordId}${pId}`;
      }
      case 'DCC':
      case 'CUSTOM_ARCHIVE':
        return `/dcc-archive?tab=archive&recordId=${recordId}${pId}`;
      case 'PLANNING':
      case 'PLANNING_TRACKING':
      case 'PROGRESS_TRACKING':
        return `/planning?tab=gantt&recordId=${recordId}${pId}`;
      case 'PLANNING_REPORTS':
        return `/planning?tab=reports&recordId=${recordId}${pId}`;
      case 'DELAY_CLAIMS':
        return `/planning?tab=delays&recordId=${recordId}${pId}`;
      case 'LOSS_CLAIMS':
        return `/planning?tab=loss_claims&recordId=${recordId}${pId}`;
      case 'PROJECTS':
      case 'CONTRACTS': {
        const projSubTab = item?.targetSubTab || item?.targetModuleTab || 'registry';
        return `/projects?tab=${projSubTab}&recordId=${recordId}${pId}`;
      }
      default:
        return `/technical-office?tab=${module.toLowerCase()}&recordId=${recordId}${pId}`;
    }
  }

  /**
   * Sound alert using Web Audio API (smooth modern chime with shared AudioContext & debounce)
   */
  public static playChimeSound(force = false) {
    try {
      if (typeof window === 'undefined') return;
      if (!force) {
        const soundPref = localStorage.getItem(SOUND_ENABLED_KEY);
        if (soundPref === 'false') return;
        const nowMs = Date.now();
        if (nowMs - this.lastChimeAt < 750) return;
        this.lastChimeAt = nowMs;
      }

      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;

      if (!this.audioCtx || this.audioCtx.state === 'closed') {
        this.audioCtx = new AudioContextClass();
      }
      const ctx = this.audioCtx;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(587.33, now); // D5
      gain1.gain.setValueAtTime(0.14, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.35);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(880.0, now + 0.1); // A5
      gain2.gain.setValueAtTime(0.18, now + 0.1);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.1);
      osc2.stop(now + 0.55);
    } catch {
      // Audio playback fails gracefully if user has not interacted
    }
  }

  public static isSoundEnabled(): boolean {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem(SOUND_ENABLED_KEY) !== 'false';
  }

  public static setSoundEnabled(enabled: boolean) {
    if (typeof window === 'undefined') return;
    localStorage.setItem(SOUND_ENABLED_KEY, enabled ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent('hamyar_notification_prefs_changed'));
  }

  public static isAutoPopupEnabled(): boolean {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem(DND_ENABLED_KEY) !== 'true';
  }

  public static setAutoPopupEnabled(enabled: boolean) {
    if (typeof window === 'undefined') return;
    localStorage.setItem(DND_ENABLED_KEY, enabled ? 'false' : 'true');
    window.dispatchEvent(new CustomEvent('hamyar_notification_prefs_changed'));
  }

  /**
   * Dispatches real-time events across the window and to other tabs via BroadcastChannel
   */
  public static broadcastNotification(notification: Notification) {
    window.dispatchEvent(new CustomEvent('notification-received', { detail: notification }));
    window.dispatchEvent(new CustomEvent('hamyar_realtime_notification', { detail: notification }));
    window.dispatchEvent(new Event('notification-updated'));

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(CHANNEL_NAME);
        channel.postMessage({ type: 'NEW_NOTIFICATION', notification });
        channel.close();
      }
    } catch (e) {
      console.warn('BroadcastChannel error:', e);
    }
  }

  /**
   * Handles incoming live notifications received from server polling
   */
  public static handleIncomingRealtimeNotifications(newNotifs: Notification[]) {
    if (!newNotifs || newNotifs.length === 0) return;
    const existing = this.getRawNotifications();
    const existingMap = new Map(existing.map((n) => [n.id, n]));
    const { userId: currentUserId, username: currentUsername, orgId: currentOrgId } =
      this.getActiveUserIdentifiers();

    const reallyNew: ExtendedNotification[] = [];
    newNotifs.forEach((notif: ExtendedNotification) => {
      if (notif?.isDeleted) return;
      const localExisting = existingMap.get(notif.id);
      if (!localExisting) {
        // Only treat as unread/new if not already marked read for this user
        if (!this.isNotificationReadForUser(notif, currentUserId, currentUsername)) {
          reallyNew.push(notif);
        }
        existing.unshift(notif);
        existingMap.set(notif.id, notif);
      } else {
        // Merge readByUserIds so a stale server poll never un-reads a notification the user already saw
        const mergedRead = Array.from(
          new Set([
            ...(Array.isArray(localExisting.readByUserIds) ? localExisting.readByUserIds : []),
            ...(Array.isArray(notif.readByUserIds) ? notif.readByUserIds : []),
          ]),
        );
        localExisting.readByUserIds = mergedRead;
        if (this.isNotificationReadForUser(localExisting, currentUserId, currentUsername) && localExisting.toUserId !== 'ALL') {
          localExisting.status = 'READ';
        }
      }
    });

    if (reallyNew.length > 0) {
      this.saveNotifications(existing);

      const forMe = reallyNew.filter(
        (n) =>
          this.isRecipientForUser(n, currentUserId, currentUsername, currentOrgId) &&
          !this.isNotificationReadForUser(n, currentUserId, currentUsername),
      );

      if (forMe.length > 0) {
        this.playChimeSound();
        forMe.forEach((n) => {
          this.broadcastNotification(this.normalizeForUser(n, currentUserId, currentUsername));
        });
      }

      window.dispatchEvent(new Event('notification-updated'));
    }
  }

  private static resolveOrganizationName(orgId?: string, targetUserId?: string): string {
    try {
      const allOrgs = SystemAdminService.getOrganizations();
      if (orgId) {
        const foundOrg = allOrgs.find((o) => o.id === orgId);
        if (foundOrg?.name) return foundOrg.name;
      }
      if (targetUserId && targetUserId !== 'ALL') {
        const targetIdentity = resolveFullUserIdentity(targetUserId);
        if (targetIdentity.orgName) return targetIdentity.orgName;
      }
    } catch {}
    return '';
  }

  /**
   * Universal method to send any document to another user online
   */
  static sendDocumentNotification(params: SendDocumentParams): Notification {
    const {
      type = 'WORKFLOW',
      action = 'REASSIGN',
      module,
      item,
      actor,
      targetUserId,
      targetOrgId,
      message,
      documentTitle,
      documentCode,
      priority = 'NORMAL',
      targetModuleTab,
    } = params;

    const notifications = this.getRawNotifications();
    const itemId = item?.id || item?.serialNumber || item?.number || safeRandomUUID();
    const projectId = item?.projectId || localStorage.getItem('hamyar_selected_project_id') || '';

    // Never persist or broadcast Workshop Messenger channel notifications (only private direct messages)
    const modUpper = String(module || '').toUpperCase();
    if (modUpper === 'COMMUNICATIONS_CHATS' || modUpper === 'CHATS') {
      const convoType = String(item?.conversationType || '');
      const isExplicitChannel =
        Boolean(convoType) &&
        convoType !== 'INTERNAL_DIRECT' &&
        convoType !== 'CROSS_ORG_DIRECT';
      if (
        isExplicitChannel ||
        this.isWorkshopChannelNotification({
          module,
          recordId: String(itemId),
          toUserId: targetUserId,
          documentTitle,
          message,
        })
      ) {
        return {
          id: safeRandomUUID(),
          type,
          action,
          module,
          recordId: itemId,
          projectId,
          fromUserId: actor.id,
          fromUserName: actor.fullName || actor.username,
          toUserId: targetUserId,
          orgId: targetOrgId || actor.orgId || '',
          status: 'READ',
          createdAt: Date.now(),
          message: message || '',
          priority,
        } as Notification;
      }
    }

    const deepLink = this.buildDeepLink(module, itemId, projectId, item);
    const actorIdentity = resolveFullUserIdentity(actor);
    const senderFullName = actorIdentity.fullName || actor.fullName || actor.username;
    const senderRoleName = actorIdentity.jobTitle || '';
    const senderOrgName = actorIdentity.orgName || '';
    const effectiveTargetOrgId = targetOrgId || actor.orgId || '';
    const targetOrgName = this.resolveOrganizationName(effectiveTargetOrgId, targetUserId);

    const docName =
      documentTitle ||
      item?.title ||
      item?.subject ||
      item?.description ||
      (item?.letterNumber ? `نامه شماره ${item.letterNumber}` : undefined) ||
      (item?.number ? `سند شماره ${item.number}` : `سند شناسه ${itemId}`);

    const docCode = documentCode || item?.letterNumber || item?.number || item?.code || '';

    const finalMessage =
      message ||
      `سند «${docName}» توسط ${senderFullName} به شما ارجاع گردید.`;

    const nowTs = Date.now();

    // Auto-mark any previous unread notifications on this same record for the acting user as read
    notifications.forEach((existingNotif) => {
      if (
        String(existingNotif.recordId) === String(itemId) &&
        this.isRecipientForUser(existingNotif, actor.id, actor.username || '', actor.orgId)
      ) {
        this.applyReadForUser(existingNotif, actor.id, actor.username || '', nowTs);
      }
    });

    const newNotification: ExtendedNotification = {
      id: safeRandomUUID(),
      type,
      action,
      module,
      recordId: itemId,
      projectId,
      fromUserId: actor.id,
      fromUserName: senderFullName,
      senderName: senderFullName,
      senderRoleName,
      senderOrgName,
      toUserId: targetUserId,
      orgId: effectiveTargetOrgId,
      targetOrgName,
      status: 'UNREAD',
      readByUserIds: [],
      deletedByUserIds: [],
      createdAt: nowTs,
      updatedAt: nowTs,
      deepLink,
      message: finalMessage,
      documentTitle: docName,
      documentCode: docCode,
      targetModuleTab: targetModuleTab || item?.targetModuleTab || item?.targetSubTab,
      priority,
    };

    notifications.unshift(newNotification);
    this.saveNotifications(notifications);

    this.broadcastNotification(newNotification);

    // Attach document snapshot if available for instant synchronization
    const docKey = this.getDocumentKeyForModule(module, item);
    let docData: any = undefined;
    if (docKey) {
      try {
        const raw = localStorage.getItem(docKey);
        if (raw) docData = JSON.parse(raw);
        if (Array.isArray(docData) && item) {
          const itemIdStr = String(item.id || item.serialNumber || item.number || '');
          if (itemIdStr) {
            const idx = docData.findIndex((d: any) => String(d.id || d.serialNumber || d.number) === itemIdStr);
            if (idx >= 0) {
              docData[idx] = item;
            } else {
              docData.unshift(item);
            }
          }
        }
      } catch {}
    }

    DatabaseBackupService.sendLiveNotification(newNotification, docKey, docData);
    DatabaseBackupService.triggerDebouncedSync(30);
    void DatabaseBackupService.flushPendingSync([STORAGE_KEY]);

    return newNotification;
  }

  private static getDocumentKeyForModule(module: string, item?: any): string | undefined {
    const mod = (module || '').toUpperCase();
    if (mod === 'COMMUNICATIONS') return 'hamyar_official_letters';
    if (mod === 'COMMUNICATIONS_MEETINGS' || mod === 'MEETINGS') return 'hamyar_communications_meetings';
    if (mod === 'COMMUNICATIONS_CHATS' || mod === 'CHATS') return 'hamyar_communications_conversations_v2';
    if (mod === 'MINUTES') return 'hamyar_minutes';
    if (mod === 'CBS_STATEMENTS') return 'hamyar_cbs_statements';
    if (mod === 'STATEMENTS') {
      if (item && 'values' in item && Array.isArray(item.values)) return 'hamyar_cbs_statements';
      return 'hamyar_statements';
    }
    if (mod === 'DCC' || mod === 'DRAWINGS' || mod === 'CUSTOM_ARCHIVE') return 'hamyar_drawings';
    if (mod === 'ESTIMATES') return 'hamyar_estimates';
    if (mod === 'VARIATIONS') return 'hamyar_variations';
    if (mod === 'ADJUSTMENT') return 'hamyar_adjustments';
    if (mod === 'PERMITS') return 'hamyar_permits';
    if (mod === 'MIV') return 'hamyar_mivs';
    if (mod === 'MRV') return 'hamyar_mrvs';
    if (mod === 'STOCKTAKING') return 'hamyar_stocktaking';
    if (mod === 'MRS') return 'hamyar_mrs';
    if (mod === 'MATERIALS') {
      if (item && 'requestedBy' in item) return 'hamyar_mivs';
      if (item && 'returnedBy' in item) return 'hamyar_mrvs';
      if (item && 'countManager' in item) return 'hamyar_stocktaking';
      return 'hamyar_mrs';
    }
    if (mod === 'HSE') return 'hamyar_hse_records';
    if (mod === 'QC' || mod === 'QUALITY_CONTROL') return 'hamyar_quality_control';
    if (mod === 'EXECUTION') return 'hamyar_daily_reports';
    if (mod === 'PLANNING') return 'hamyar_planning_activities';
    if (mod === 'PLANNING_REPORTS') return 'hamyar_planning_reports';
    if (mod === 'PLANNING_TRACKING' || mod === 'PROGRESS_TRACKING') return 'hamyar_progress_trackings';
    if (mod === 'DELAY_CLAIMS') return 'delay_claims_list';
    if (mod === 'LOSS_CLAIMS') return 'hamyar_loss_claims';
    return undefined;
  }

  /**
   * Backward-compatible createNotification
   */
  static createNotification(
    type: 'WORKFLOW' | 'SYSTEM',
    action: WorkflowAction,
    module: any,
    item: any,
    actor: SystemUser,
    targetUserId: string,
    targetOrgId: string,
    message: string
  ) {
    const notifications = this.getRawNotifications();
    const itemId = item?.id || safeRandomUUID();
    const projectId = item?.projectId || localStorage.getItem('hamyar_selected_project_id') || '';
    const deepLink = this.buildDeepLink(module, itemId, projectId, item);
    const modUpper = String(module || '').toUpperCase();

    const actorIdentity = resolveFullUserIdentity(actor);
    const senderFullName = actorIdentity.fullName || actor.fullName || actor.username;
    const senderRoleName = actorIdentity.jobTitle || '';
    const senderOrgName = actorIdentity.orgName || '';
    const targetOrgName = this.resolveOrganizationName(targetOrgId, targetUserId);

    const docCode =
      item?.drawingNumber ||
      item?.serialNumber ||
      item?.rfiNumber ||
      item?.ncrNumber ||
      item?.testNumber ||
      item?.letterNumber ||
      item?.snapshotNumber ||
      item?.claimNumber ||
      item?.reportNumber ||
      item?.recordNumber ||
      item?.permitNumber ||
      item?.sessionNumber ||
      item?.minuteNumber ||
      item?.number ||
      item?.code ||
      item?.itemCode ||
      '';

    let docName = '';
    if (item?.permitType || (item?.module === 'hse' && item?.permitNumber)) {
      const pNum = item.permitNumber || item.number || docCode;
      const sub = item.title || item.location || '';
      docName = `مجوز کار ایمنی (HSE PTW) شماره ${pNum}${sub ? ` (${sub})` : ''}`;
    } else if (item?.incidentType) {
      const sub = item.title || item.location || item.description || '';
      docName = `گزارش حادثه HSE شماره ${docCode}${sub ? ` (${sub})` : ''}`;
    } else if (item?.environmentalAspect || item?.aspect) {
      const sub = item.title || item.location || '';
      docName = `گزارش پایش محیط زیست (HSE) شماره ${docCode}${sub ? ` (${sub})` : ''}`;
    } else if (item?.kpiStats) {
      const sub = item.reportTitle || item.title || '';
      docName = `گزارش دوره‌ای HSE${sub ? ` (${sub})` : ''}`;
    } else if (item?.hsePolicy || item?.policyStatement) {
      const sub = item.title || '';
      docName = `برنامه جامع HSE${sub ? ` (${sub})` : ''}`;
    } else if (item?.rfiNumber) {
      const sub = item.title || item.location || '';
      docName = `برگه بازرسی RFI شماره ${item.rfiNumber}${sub ? ` (${sub})` : ''}`;
    } else if (item?.ncrNumber) {
      const sub = item.title || item.description || '';
      docName = `گزارش عدم انطباق NCR شماره ${item.ncrNumber}${sub ? ` (${sub})` : ''}`;
    } else if (item?.testNumber) {
      const sub = item.sampleLocation || item.title || '';
      docName = `آزمایش کنترل کیفی شماره ${item.testNumber}${sub ? ` (${sub})` : ''}`;
    } else if (modUpper === 'DRAWINGS' || item?.drawingNumber) {
      const sub = item?.title || item?.subject || '';
      docName = `نقشه / مدرک مهندسی ${item?.drawingNumber || docCode}${sub ? ` (${sub})` : ''}`;
    } else if (modUpper === 'VARIATIONS') {
      const num = item?.number || docCode;
      const sub = item?.description || item?.title || '';
      docName = `تغییر مقادیر پیمان${num ? ` شماره ${num}` : ''}${sub ? ` (${sub})` : ''}`;
    } else if (modUpper === 'ADJUSTMENT' || item?.periods) {
      const num = item?.number || docCode;
      const sub = item?.description || '';
      docName = `صورت‌وضعیت تعدیل${num ? ` شماره ${num}` : ''}${sub ? ` (${sub})` : ''}`;
    } else if (modUpper === 'CBS_STATEMENTS' || (item?.values && Array.isArray(item.values))) {
      const num = item?.number || docCode;
      const sub = item?.description || '';
      docName = `صورت‌وضعیت CBS${num ? ` شماره ${num}` : ''}${sub ? ` (${sub})` : ''}`;
    } else if (modUpper === 'STATEMENTS') {
      const num = item?.number || docCode;
      const sub = item?.description || (item?.startDate ? `دوره ${item.startDate} تا ${item.endDate || ''}` : '');
      docName = `صورت‌وضعیت فهرست‌بهایی${num ? ` شماره ${num}` : ''}${sub ? ` (${sub})` : ''}`;
    } else if (modUpper === 'ESTIMATES') {
      const codeVal = item?.code || docCode;
      const sub = item?.description || item?.title || '';
      docName = `برآورد پیمان${codeVal ? ` کد ${codeVal}` : ''}${sub ? ` (${sub})` : ''}`;
    } else if (modUpper === 'PERMITS' || item?.contractorDcc || item?.permitNumber) {
      const pNum = item?.permitNumber || item?.number || docCode;
      const sub = item?.location || item?.description || '';
      docName = `مجوز عملیات اجرایی${pNum ? ` شماره ${pNum}` : ''}${sub ? ` (${sub})` : ''}`;
    } else if (modUpper === 'MATERIALS' || modUpper === 'MRS' || modUpper === 'MIV' || modUpper === 'MRV' || modUpper === 'STOCKTAKING') {
      const ser = item?.serialNumber || docCode;
      if (item?.requestedBy || modUpper === 'MIV') {
        docName = `حواله خروج مصالح (MIV)${ser ? ` شماره ${ser}` : ''}${item?.location ? ` (${item.location})` : ''}`;
      } else if (item?.returnedBy || modUpper === 'MRV') {
        docName = `برگ برگشت مصالح (MRV)${ser ? ` شماره ${ser}` : ''}${item?.sourceLocation ? ` (${item.sourceLocation})` : ''}`;
      } else if (item?.countManager || modUpper === 'STOCKTAKING') {
        docName = `صورت‌جلسه انبارگردانی${ser ? ` شماره ${ser}` : ''}${item?.storageLocation ? ` (${item.storageLocation})` : ''}`;
      } else {
        docName = `سند ورود مصالح (MRS)${ser ? ` شماره ${ser}` : ''}${item?.supplierName ? ` (${item.supplierName})` : ''}`;
      }
    } else if (modUpper === 'MINUTES') {
      const num = item?.minuteNumber || item?.number || docCode;
      const sub = item?.title || item?.subject || item?.description || '';
      docName = `صورت‌جلسه دفتر فنی${num ? ` شماره ${num}` : ''}${sub ? ` (${sub})` : ''}`;
    } else if (item?.claimKind === 'FINANCIAL_LOSS') {
      const sub = item.title ? ` (${item.title})` : '';
      docName = `لایحه ضرر و زیان ${docCode}${sub}`;
    } else if (item?.claimKind === 'EOT_DELAY' || item?.totalNetJustifiedDays !== undefined) {
      const sub = item.title ? ` (${item.title})` : '';
      docName = `لایحه تاخیرات و تمدید مدت ${docCode}${sub}`;
    } else if (
      item?.snapshotNumber ||
      item?.plannedPhysicalPercent !== undefined ||
      item?.reportingPeriod ||
      item?.totalWeightedPlannedProgress !== undefined ||
      item?.totalWeightedActualProgress !== undefined
    ) {
      const p = item.title || item.periodLabel || item.periodType || item.reportingPeriod || 'دوره‌ای';
      const d = item.dataDate || item.date ? ` مورخ ${item.dataDate || item.date}` : '';
      docName = `گزارش کنترل و پیشرفت ${p}${d}${docCode ? ` (${docCode})` : ''}`;
    } else if (item?.reportNumber) {
      const sub = item.date || '';
      docName = `گزارش روزانه شماره ${item.reportNumber}${sub ? ` مورخ ${sub}` : ''}`;
    } else if (item?.letterNumber) {
      const sub = item.title || item.subject || '';
      docName = `نامه شماره ${item.letterNumber}${sub ? ` (${sub})` : ''}`;
    } else if (item?.sessionNumber) {
      const sub = item.title || item.subject || '';
      docName = `صورت‌جلسه کارگاهی شماره ${item.sessionNumber}${sub ? ` (${sub})` : ''}`;
    } else if (item?.minuteNumber || item?.number) {
      const num = item?.minuteNumber || item?.number;
      const sub = item.title || item.subject || item.description || '';
      docName = `سند شماره ${num}${sub ? ` (${sub})` : ''}`;
    } else if (item?.title || item?.subject || item?.description) {
      docName = item.title || item.subject || item.description;
    } else {
      docName = docCode ? `سند شماره ${docCode}` : `سند ${itemId}`;
    }

    const nowTs = Date.now();

    // Auto-mark any previous unread notifications on this same record for the acting user as read
    notifications.forEach((existingNotif) => {
      if (
        String(existingNotif.recordId) === String(itemId) &&
        this.isRecipientForUser(existingNotif, actor.id, actor.username || '', actor.orgId)
      ) {
        this.applyReadForUser(existingNotif, actor.id, actor.username || '', nowTs);
      }
    });

    const newNotification: ExtendedNotification = {
      id: safeRandomUUID(),
      type,
      action,
      module,
      recordId: itemId,
      projectId,
      fromUserId: actor.id,
      fromUserName: senderFullName,
      senderName: senderFullName,
      senderRoleName,
      senderOrgName,
      toUserId: targetUserId,
      orgId: targetOrgId,
      targetOrgName,
      status: 'UNREAD',
      readByUserIds: [],
      deletedByUserIds: [],
      createdAt: nowTs,
      updatedAt: nowTs,
      deepLink,
      message,
      documentTitle: docName,
      documentCode: docCode,
    };

    notifications.unshift(newNotification);
    this.saveNotifications(notifications);

    this.broadcastNotification(newNotification);

    // Attach document snapshot if available for instant synchronization
    const docKey = this.getDocumentKeyForModule(module, item);
    let docData: any = undefined;
    if (docKey) {
      try {
        const raw = localStorage.getItem(docKey);
        if (raw) docData = JSON.parse(raw);
        if (Array.isArray(docData) && item && !item?.__isBatchSummary) {
          const itemIdStr = String(item.id || item.serialNumber || item.number || '');
          if (itemIdStr) {
            const idx = docData.findIndex((d: any) => String(d.id || d.serialNumber || d.number) === itemIdStr);
            if (idx >= 0) {
              docData[idx] = item;
            } else {
              docData.unshift(item);
            }
            localStorage.setItem(docKey, JSON.stringify(docData));
            GlobalCacheService.invalidate(docKey);
          }
        }
      } catch {}
    }

    DatabaseBackupService.sendLiveNotification(newNotification, docKey, docData);
    DatabaseBackupService.triggerDebouncedSync(30);
    void DatabaseBackupService.flushPendingSync([STORAGE_KEY]);
  }

  static getUserNotifications(userId: string, orgId?: string): ExtendedNotification[] {
    const notifications = this.getNotifications();
    const { username: currentUsername, orgId: fallbackOrgId } = this.getActiveUserIdentifiers(userId);
    const effectiveOrgId = orgId || fallbackOrgId;

    return notifications
      .filter((n) => this.isRecipientForUser(n, userId, currentUsername, effectiveOrgId))
      .map((n) => this.normalizeForUser(n, userId, currentUsername))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  static getSentNotifications(userId: string): ExtendedNotification[] {
    const notifications = this.getNotifications();
    const { username: currentUsername } = this.getActiveUserIdentifiers(userId);
    return notifications
      .filter((n) => n.fromUserId === userId || (currentUsername && n.fromUserId === currentUsername))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  static isDocumentRead(documentId: string, userId: string, username?: string): boolean {
    const notifications = this.getNotifications();
    const { username: currentUsername, orgId } = this.getActiveUserIdentifiers(userId, username);
    const unread = notifications.some(
      (n) =>
        this.isRecipientForUser(n, userId, currentUsername, orgId) &&
        !this.isNotificationReadForUser(n, userId, currentUsername) &&
        (String(n.recordId) === String(documentId) || String(n.id) === String(documentId))
    );
    return !unread;
  }

  static isDocumentUnread(documentId: string, userId: string, createdById?: string, username?: string): boolean {
    const { username: currentUsername, orgId } = this.getActiveUserIdentifiers(userId, username);
    if (createdById === userId || (currentUsername && createdById === currentUsername)) return false;
    const notifications = this.getNotifications();
    return notifications.some(
      (n) =>
        this.isRecipientForUser(n, userId, currentUsername, orgId) &&
        !this.isNotificationReadForUser(n, userId, currentUsername) &&
        (String(n.recordId) === String(documentId) || String(n.id) === String(documentId))
    );
  }

  static markDocumentAsRead(documentId: string, userId: string, username?: string): void {
    const notifications = this.getRawNotifications();
    const { username: currentUsername, orgId } = this.getActiveUserIdentifiers(userId, username);
    const nowTs = Date.now();
    let updated = false;
    notifications.forEach((n) => {
      if (!this.isRecipientForUser(n, userId, currentUsername, orgId)) return;
      const isDoc = String(n.recordId) === String(documentId) || String(n.id) === String(documentId);
      if (isDoc && this.applyReadForUser(n, userId, currentUsername, nowTs)) {
        updated = true;
      }
    });
    if (updated) {
      this.saveNotifications(notifications);
      window.dispatchEvent(new Event('notification-updated'));
      DatabaseBackupService.triggerDebouncedSync(80);
      void DatabaseBackupService.flushPendingSync([STORAGE_KEY]);
    }
  }

  static resolveDocumentInfo(
    documentId: string,
    moduleName: string,
    _targetModuleTab?: string,
    notificationObj?: any
  ): ResolvedDocumentRouteInfo {
    const notifications = this.getNotifications();
    const related =
      notificationObj ||
      notifications.find(
        (n) =>
          (String(n.recordId) === String(documentId) || String(n.id) === String(documentId)) &&
          (!moduleName || String(n.module).toUpperCase() === String(moduleName).toUpperCase())
      );

    const mod = (moduleName || related?.module || '').toUpperCase();
    const title = (related?.documentTitle || related?.message || '').toUpperCase();
    const code = (related?.documentCode || '').toUpperCase();

    let tab = 'technical-office';
    let subTab = 'minutes';
    let category: ResolvedDocumentRouteInfo['category'] = 'TECHNICAL_OFFICE';
    let label = 'سند دفتر فنی';
    let badgeColor =
      'bg-stone-100 text-stone-800 dark:bg-stone-950/60 dark:text-stone-300 border-stone-200/50 dark:border-stone-900/50';

    // 1. Explicit module-first classification (authoritative — prevents keywords like "ابلاغیه" or "نامه" inside titles from hijacking Technical Office documents)
    if (mod === 'PROJECTS' || mod === 'CONTRACTS') {
      const resolvedSubTab =
        _targetModuleTab ||
        related?.targetModuleTab ||
        (related?.deepLink && related.deepLink.includes('tab=governance') ? 'governance' : 'registry');
      return {
        tab: 'projects',
        subTab: resolvedSubTab,
        category: 'EXECUTION_ARCHIVE',
        label: 'مدیریت قراردادها',
        badgeColor:
          'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200/50 dark:border-indigo-900/50',
      };
    }

    if (mod === 'COMMUNICATIONS_CHATS' || mod === 'CHATS') {
      return {
        tab: 'communications-chats',
        subTab: 'chats',
        category: 'COMMUNICATIONS',
        label: 'پیام خصوصی کارگاهی',
        badgeColor:
          'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200/50 dark:border-amber-900/50',
      };
    }

    if (mod === 'COMMUNICATIONS_MEETINGS' || mod === 'MEETINGS') {
      return {
        tab: 'communications-meetings',
        subTab: 'meetings',
        category: 'COMMUNICATIONS',
        label: 'صورت‌جلسه کارگاهی',
        badgeColor:
          'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200/50 dark:border-blue-900/50',
      };
    }

    if (mod === 'VARIATIONS') {
      return {
        tab: 'technical-office',
        subTab: 'variation',
        category: 'TECHNICAL_OFFICE',
        label: 'تغییر مقادیر پیمان',
        badgeColor:
          'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 border-purple-200/50 dark:border-purple-900/50',
      };
    }

    if (mod === 'ADJUSTMENT') {
      return {
        tab: 'technical-office',
        subTab: 'adjustment',
        category: 'TECHNICAL_OFFICE',
        label: 'صورت‌وضعیت تعدیل',
        badgeColor:
          'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200/50 dark:border-indigo-900/50',
      };
    }

    if (mod === 'ESTIMATES') {
      return {
        tab: 'technical-office',
        subTab: 'estimate',
        category: 'TECHNICAL_OFFICE',
        label: 'برآورد پیمان',
        badgeColor:
          'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200/50 dark:border-amber-900/50',
      };
    }

    if (mod === 'PERMITS') {
      return {
        tab: 'technical-office',
        subTab: 'permits',
        category: 'TECHNICAL_OFFICE',
        label: 'مجوز عملیات اجرایی',
        badgeColor:
          'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300 border-cyan-200/50 dark:border-cyan-900/50',
      };
    }

    if (mod === 'DRAWINGS') {
      return {
        tab: 'technical-office',
        subTab: 'drawings',
        category: 'TECHNICAL_OFFICE',
        label: 'نقشه‌ها و مدارک مهندسی',
        badgeColor:
          'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200/50 dark:border-amber-900/50',
      };
    }

    if (mod === 'MINUTES') {
      return {
        tab: 'technical-office',
        subTab: 'minutes',
        category: 'TECHNICAL_OFFICE',
        label: 'صورت‌جلسه دفتر فنی',
        badgeColor:
          'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200/50 dark:border-sky-900/50',
      };
    }

    if (mod === 'CBS_STATEMENTS') {
      return {
        tab: 'cbs-statements',
        subTab: 'details',
        category: 'TECHNICAL_OFFICE',
        label: 'صورت‌وضعیت CBS',
        badgeColor:
          'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border-teal-200/50 dark:border-teal-900/50',
      };
    }

    if (mod === 'STATEMENTS') {
      let isCbsRecord = title.includes('CBS');
      if (!isCbsRecord && documentId) {
        try {
          const cbsList = GlobalCacheService.getParsedArray<any>('hamyar_cbs_statements', []);
          if (cbsList.some((s: any) => String(s?.id) === String(documentId))) {
            isCbsRecord = true;
          }
        } catch {}
      }
      if (isCbsRecord) {
        return {
          tab: 'cbs-statements',
          subTab: 'details',
          category: 'TECHNICAL_OFFICE',
          label: 'صورت‌وضعیت CBS',
          badgeColor:
            'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border-teal-200/50 dark:border-teal-900/50',
        };
      }
      return {
        tab: 'technical-office',
        subTab: 'statements',
        category: 'TECHNICAL_OFFICE',
        label: 'صورت‌وضعیت فهرست‌بهایی',
        badgeColor:
          'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border-teal-200/50 dark:border-teal-900/50',
      };
    }

    if (mod === 'MATERIALS' || mod === 'MRS' || mod === 'MIV' || mod === 'MRV' || mod === 'STOCKTAKING') {
      let matLabel = 'مدیریت مصالح کارگاهی';
      if (mod === 'MIV' || title.includes('MIV') || title.includes('حواله خروج')) {
        matLabel = 'حواله خروج مصالح (MIV)';
      } else if (mod === 'MRV' || title.includes('MRV') || title.includes('برگشت مصالح')) {
        matLabel = 'برگ برگشت مصالح (MRV)';
      } else if (mod === 'STOCKTAKING' || title.includes('انبارگردانی')) {
        matLabel = 'صورت‌جلسه انبارگردانی';
      } else if (mod === 'MRS' || title.includes('MRS') || title.includes('ورود مصالح')) {
        matLabel = 'سند ورود مصالح (MRS)';
      }
      return {
        tab: 'technical-office',
        subTab: 'materials',
        category: 'TECHNICAL_OFFICE',
        label: matLabel,
        badgeColor:
          'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200/50 dark:border-emerald-900/50',
      };
    }

    if (mod === 'DELAY_CLAIMS') {
      return {
        tab: 'planning',
        subTab: 'delays',
        category: 'PLANNING',
        label: 'لایحه تاخیرات (EOT)',
        badgeColor:
          'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200/50 dark:border-amber-900/50',
      };
    }

    if (mod === 'LOSS_CLAIMS') {
      return {
        tab: 'planning',
        subTab: 'loss_claims',
        category: 'PLANNING',
        label: 'لایحه ادعای ضرر و زیان',
        badgeColor:
          'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200/50 dark:border-rose-900/50',
      };
    }

    if (mod === 'PLANNING' || mod === 'PLANNING_REPORTS' || mod === 'PLANNING_TRACKING' || mod === 'PROGRESS_TRACKING') {
      return {
        tab: 'planning',
        subTab: mod === 'PLANNING' ? 'gantt' : 'reports',
        category: 'PLANNING',
        label: mod === 'PLANNING_REPORTS' ? 'گزارش پایش و پیشرفت دوره‌ای' : 'برنامه‌ریزی و کنترل پروژه',
        badgeColor:
          'bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-950/60 dark:text-fuchsia-300 border-fuchsia-200/50 dark:border-fuchsia-900/50',
      };
    }

    if (mod === 'EXECUTION') {
      return {
        tab: 'execution',
        subTab: 'reports',
        category: 'EXECUTION_ARCHIVE',
        label: 'گزارش روزانه کارگاه',
        badgeColor:
          'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200/50 dark:border-rose-900/50',
      };
    }

    if (mod === 'DCC' || mod === 'CUSTOM_ARCHIVE') {
      return {
        tab: 'dcc-archive',
        subTab: 'archive',
        category: 'EXECUTION_ARCHIVE',
        label: 'بایگانی اسناد DCC',
        badgeColor:
          'bg-stone-100 text-stone-800 dark:bg-stone-950/60 dark:text-stone-300 border-stone-200/50 dark:border-stone-900/50',
      };
    }

    if (mod === 'COMMUNICATIONS') {
      if (title.includes('صورت‌جلسه کارگاهی') || title.includes('جلسه کارگاهی')) {
        return {
          tab: 'communications-meetings',
          subTab: 'meetings',
          category: 'COMMUNICATIONS',
          label: 'صورت‌جلسه کارگاهی',
          badgeColor:
            'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200/50 dark:border-blue-900/50',
        };
      }
      return {
        tab: 'communications-letters',
        subTab: 'letters',
        category: 'COMMUNICATIONS',
        label: 'نامه رسمی اداری',
        badgeColor:
          'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200/50 dark:border-blue-900/50',
      };
    }

    // 2. Text-based fallback heuristics (for HSE/QC sub-tabs or legacy notifications without explicit module)
    if (
      title.includes('مجوز کار') ||
      title.includes('PTW') ||
      title.includes('پرمیت') ||
      code.startsWith('PTW') ||
      title.includes('مجوز عملیات') ||
      title.includes('عملیات اجرایی')
    ) {
      if (title.includes('ایمنی') || title.includes('HSE') || code.startsWith('PTW') || mod === 'HSE') {
        tab = 'hse';
        subTab = 'PERMITS';
        category = 'QUALITY_HSE';
        label = 'مجوز کار ایمنی (PTW)';
        badgeColor =
          'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300 border-green-200/50 dark:border-green-900/50';
      } else {
        tab = 'technical-office';
        subTab = 'permits';
        category = 'TECHNICAL_OFFICE';
        label = 'مجوز عملیات اجرایی';
        badgeColor =
          'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300 border-cyan-200/50 dark:border-cyan-900/50';
      }
    } else if (title.includes('حادثه') || code.startsWith('INC')) {
      tab = 'hse';
      subTab = 'INCIDENTS';
      category = 'QUALITY_HSE';
      label = 'گزارش حادثه HSE';
      badgeColor =
        'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300 border-red-200/50 dark:border-red-900/50';
    } else if (title.includes('محیط زیست') || title.includes('زیست') || code.startsWith('ENV') || title.includes('پایش')) {
      tab = 'hse';
      subTab = 'ENVIRONMENTAL';
      category = 'QUALITY_HSE';
      label = 'گزارش پایش محیط زیست';
      badgeColor =
        'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300 border-green-200/50 dark:border-green-900/50';
    } else if (
      title.includes('دوره‌ای') ||
      title.includes('گزارش هفتگی') ||
      title.includes('گزارش ماهانه') ||
      code.startsWith('REP') ||
      title.includes('پایش دوره‌ای')
    ) {
      tab = 'hse';
      subTab = 'PERIODIC';
      category = 'QUALITY_HSE';
      label = 'گزارش دوره‌ای HSE';
      badgeColor =
        'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300 border-green-200/50 dark:border-green-900/50';
    } else if (title.includes('برنامه جامع') || title.includes('HSE PLAN') || title.includes('برنامه HSE')) {
      tab = 'hse';
      subTab = 'PLAN';
      category = 'QUALITY_HSE';
      label = 'برنامه جامع HSE';
      badgeColor =
        'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300 border-green-200/50 dark:border-green-900/50';
    } else if (title.includes('گزارش روزانه') || code.startsWith('DAILY') || title.includes('روزانه کارگاه')) {
      tab = 'execution';
      subTab = 'reports';
      category = 'EXECUTION_ARCHIVE';
      label = 'گزارش روزانه کارگاه';
      badgeColor =
        'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200/50 dark:border-rose-900/50';
    } else if (title.includes('RFI') || code.startsWith('RFI') || title.includes('برگه بازرسی') || title.includes('بازرسی کار')) {
      tab = 'quality-control';
      subTab = 'inspections';
      category = 'QUALITY_HSE';
      label = 'برگه بازرسی RFI';
      badgeColor =
        'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200/50 dark:border-orange-900/50';
    } else if (title.includes('NCR') || code.startsWith('NCR') || title.includes('عدم انطباق')) {
      tab = 'quality-control';
      subTab = 'ncrs';
      category = 'QUALITY_HSE';
      label = 'گزارش عدم انطباق NCR';
      badgeColor =
        'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200/50 dark:border-orange-900/50';
    } else if (
      title.includes('آزمایش کنترل کیفی') ||
      title.includes('آزمایش کیفی') ||
      code.startsWith('LAB') ||
      title.includes('نتایج آزمایش')
    ) {
      tab = 'quality-control';
      subTab = 'lab-tests';
      category = 'QUALITY_HSE';
      label = 'آزمایش کنترل کیفی';
      badgeColor =
        'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200/50 dark:border-orange-900/50';
    } else if (title.includes('تغییر مقادیر') || title.includes('تغییر احجام') || code.startsWith('VAR')) {
      tab = 'technical-office';
      subTab = 'variation';
      category = 'TECHNICAL_OFFICE';
      label = 'تغییر مقادیر پیمان';
      badgeColor =
        'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 border-purple-200/50 dark:border-purple-900/50';
    } else if (title.includes('تعدیل') || code.startsWith('ADJ')) {
      tab = 'technical-office';
      subTab = 'adjustment';
      category = 'TECHNICAL_OFFICE';
      label = 'صورت‌وضعیت تعدیل';
      badgeColor =
        'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200/50 dark:border-indigo-900/50';
    } else if (title.includes('برآورد پیمان') || title.includes('برآورد مالی') || code.startsWith('EST')) {
      tab = 'technical-office';
      subTab = 'estimate';
      category = 'TECHNICAL_OFFICE';
      label = 'برآورد پیمان';
      badgeColor =
        'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200/50 dark:border-amber-900/50';
    } else if (title.includes('صورت‌وضعیت CBS') || title.includes('CBS')) {
      tab = 'cbs-statements';
      subTab = 'details';
      category = 'TECHNICAL_OFFICE';
      label = 'صورت‌وضعیت CBS';
      badgeColor =
        'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border-teal-200/50 dark:border-teal-900/50';
    } else if (title.includes('صورت وضعیت') || title.includes('صورت‌وضعیت')) {
      tab = 'technical-office';
      subTab = 'statements';
      category = 'TECHNICAL_OFFICE';
      label = 'صورت‌وضعیت فهرست‌بهایی';
      badgeColor =
        'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border-teal-200/50 dark:border-teal-900/50';
    } else if (title.includes('MIV') || title.includes('حواله خروج') || title.includes('خروج مصالح')) {
      tab = 'technical-office';
      subTab = 'materials';
      category = 'TECHNICAL_OFFICE';
      label = 'حواله خروج مصالح (MIV)';
      badgeColor =
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200/50 dark:border-emerald-900/50';
    } else if (title.includes('MRV') || title.includes('برگشت مصالح')) {
      tab = 'technical-office';
      subTab = 'materials';
      category = 'TECHNICAL_OFFICE';
      label = 'برگ برگشت مصالح (MRV)';
      badgeColor =
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200/50 dark:border-emerald-900/50';
    } else if (title.includes('انبارگردانی')) {
      tab = 'technical-office';
      subTab = 'materials';
      category = 'TECHNICAL_OFFICE';
      label = 'صورت‌جلسه انبارگردانی';
      badgeColor =
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200/50 dark:border-emerald-900/50';
    } else if (title.includes('MRS') || title.includes('ورود مصالح') || title.includes('رسید مصالح')) {
      tab = 'technical-office';
      subTab = 'materials';
      category = 'TECHNICAL_OFFICE';
      label = 'سند ورود مصالح (MRS)';
      badgeColor =
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200/50 dark:border-emerald-900/50';
    } else if (
      title.includes('صورت‌جلسه کارگاهی') ||
      title.includes('صورت جلسه') ||
      title.includes('جلسه کارگاهی') ||
      code.startsWith('MIN')
    ) {
      tab = 'communications-meetings';
      subTab = 'meetings';
      category = 'COMMUNICATIONS';
      label = 'صورت‌جلسه کارگاهی';
      badgeColor =
        'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200/50 dark:border-blue-900/50';
    } else if (title.includes('پیام‌رسان') || title.includes('پیام مستقیم')) {
      tab = 'communications-chats';
      subTab = 'chats';
      category = 'COMMUNICATIONS';
      label = 'پیام خصوصی کارگاهی';
      badgeColor =
        'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200/50 dark:border-amber-900/50';
    } else if (title.includes('نامه') || code.startsWith('LET') || title.includes('مکاتبات')) {
      tab = 'communications-letters';
      subTab = 'letters';
      category = 'COMMUNICATIONS';
      label = 'نامه رسمی اداری';
      badgeColor =
        'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200/50 dark:border-blue-900/50';
    } else if (title.includes('لایحه تاخیر') || title.includes('EOT') || code.startsWith('EOT')) {
      tab = 'planning';
      subTab = 'delays';
      category = 'PLANNING';
      label = 'لایحه تاخیرات (EOT)';
      badgeColor =
        'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200/50 dark:border-amber-900/50';
    } else if (title.includes('ضرر و زیان') || code.startsWith('LOSS')) {
      tab = 'planning';
      subTab = 'loss_claims';
      category = 'PLANNING';
      label = 'لایحه ادعای ضرر و زیان';
      badgeColor =
        'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200/50 dark:border-rose-900/50';
    } else if (
      title.includes('پیشرفت') ||
      title.includes('کنترل پروژه') ||
      title.includes('کنترل و پیشرفت') ||
      title.includes('EVM') ||
      title.includes('WBS') ||
      code.startsWith('PT') ||
      code.startsWith('PRG') ||
      code.startsWith('SNP')
    ) {
      tab = 'planning';
      subTab = 'reports';
      category = 'PLANNING';
      label = 'گزارش پایش و پیشرفت دوره‌ای';
      badgeColor =
        'bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-950/60 dark:text-fuchsia-300 border-fuchsia-200/50 dark:border-fuchsia-900/50';
    } else if (mod === 'HSE') {
      tab = 'hse';
      subTab = 'PERMITS';
      category = 'QUALITY_HSE';
      label = 'سند ایمنی و بهداشت (HSE)';
      badgeColor =
        'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300 border-green-200/50 dark:border-green-900/50';
    } else if (mod === 'QC' || mod === 'QUALITY_CONTROL') {
      tab = 'quality-control';
      subTab = 'ncrs';
      category = 'QUALITY_HSE';
      label = 'سند کنترل کیفیت (QC)';
      badgeColor =
        'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200/50 dark:border-orange-900/50';
    }

    return { tab, subTab, category, label, badgeColor };
  }

  static playNotificationSound(force = false): void {
    this.playChimeSound(force);
  }

  static getUnreadCount(userId: string, orgId?: string): number {
    return this.getUserNotifications(userId, orgId).filter((n) => n.status === 'UNREAD').length;
  }

  static getUnreadCountsPerModule(userId: string, orgId?: string, _role?: string): Record<string, number> {
    const unread = this.getUserNotifications(userId, orgId).filter((n) => n.status === 'UNREAD');

    const counts: Record<string, number> = {
      'projects': 0,
      'project-definition': 0,
      'technical-office': 0,
      'cbs-statements': 0,
      'execution': 0,
      'quality-control': 0,
      'planning': 0,
      'hse': 0,
      'dcc-archive': 0,
      'hr-personnel': 0,
      'org-users': 0,
      'admin-orgs': 0,
      'communications-secretariat': 0,
      'communications-letters': 0,
      'communications-meetings': 0,
      'communications-chats': 0,
    };

    unread.forEach((n) => {
      const info = this.resolveDocumentInfo(n.recordId, n.module, n.targetModuleTab, n);
      if (info?.tab && counts[info.tab] !== undefined) {
        counts[info.tab]++;
      } else {
        const mod = (n.module || '').toUpperCase();
        if (mod === 'PROJECTS' || mod === 'CONTRACTS') {
          counts['projects']++;
        } else if (mod === 'COMMUNICATIONS') {
          counts['communications-letters']++;
        } else if (mod === 'COMMUNICATIONS_MEETINGS' || mod === 'MEETINGS') {
          counts['communications-meetings']++;
        } else if (mod === 'COMMUNICATIONS_CHATS' || mod === 'CHATS') {
          counts['communications-chats']++;
        } else {
          counts['technical-office']++;
        }
      }
    });

    return counts;
  }

  static markAsRead(notificationId: string) {
    const notifications = this.getRawNotifications();
    const { userId, username, orgId } = this.getActiveUserIdentifiers();
    const index = notifications.findIndex((n) => n.id === notificationId && !n.isDeleted);
    if (index !== -1) {
      const nowTs = Date.now();
      const targetNotif = notifications[index];
      let changed = this.applyReadForUser(targetNotif, userId, username, nowTs);
      // Also mark all notifications belonging to the same document/recordId as read for this user
      if (targetNotif.recordId) {
        notifications.forEach((n) => {
          if (
            String(n.recordId) === String(targetNotif.recordId) &&
            this.isRecipientForUser(n, userId, username, orgId) &&
            this.applyReadForUser(n, userId, username, nowTs)
          ) {
            changed = true;
          }
        });
      }
      if (changed) {
        this.saveNotifications(notifications);
        window.dispatchEvent(new Event('notification-updated'));
        DatabaseBackupService.triggerDebouncedSync(80);
        void DatabaseBackupService.flushPendingSync([STORAGE_KEY]);
      }
    }
  }

  static toggleReadStatus(notificationId: string) {
    const notifications = this.getRawNotifications();
    const { userId, username } = this.getActiveUserIdentifiers();
    const index = notifications.findIndex((n) => n.id === notificationId && !n.isDeleted);
    if (index !== -1) {
      const nowTs = Date.now();
      const target = notifications[index];
      const currentlyRead = this.isNotificationReadForUser(target, userId, username);
      if (currentlyRead) {
        this.applyUnreadForUser(target, userId, username, nowTs);
      } else {
        this.applyReadForUser(target, userId, username, nowTs);
      }
      this.saveNotifications(notifications);
      window.dispatchEvent(new Event('notification-updated'));
      DatabaseBackupService.triggerDebouncedSync(80);
      void DatabaseBackupService.flushPendingSync([STORAGE_KEY]);
    }
  }

  static deleteNotification(notificationId: string) {
    const notifications = this.getRawNotifications();
    const { userId, username } = this.getActiveUserIdentifiers();
    const index = notifications.findIndex((n) => n.id === notificationId);
    if (index !== -1) {
      const nowTs = Date.now();
      if (this.applyDeleteForUser(notifications[index], userId, username, nowTs)) {
        this.saveNotifications(notifications);
        window.dispatchEvent(new Event('notification-updated'));
        window.dispatchEvent(new CustomEvent('hamyar_notification_sync'));
        DatabaseBackupService.triggerDebouncedSync(80);
        void DatabaseBackupService.flushPendingSync([STORAGE_KEY]);
      }
    }
  }

  static deleteNotificationsByRecordId(recordId: string, relatedIds: string[] = []) {
    const targetIds = new Set(
      [recordId, ...(relatedIds || [])]
        .filter(Boolean)
        .map((id) => String(id).trim())
    );
    if (targetIds.size === 0) return;

    const notifications = this.getRawNotifications();
    const nowTs = Date.now();
    let changed = false;

    notifications.forEach((n) => {
      if (n.isDeleted) return;
      const recId = n.recordId ? String(n.recordId).trim() : '';
      if (recId && targetIds.has(recId)) {
        n.isDeleted = true;
        n.deletedAt = nowTs;
        n.updatedAt = nowTs;
        n.status = 'READ';
        changed = true;
      }
    });

    if (changed) {
      this.saveNotifications(notifications);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('notification-updated'));
        window.dispatchEvent(new CustomEvent('hamyar_notification_sync'));
      }
      DatabaseBackupService.triggerDebouncedSync(80);
      void DatabaseBackupService.flushPendingSync([STORAGE_KEY]);
    }
  }

  static deleteNotificationsByProjectId(projectId: string) {
    const pId = String(projectId || '').trim();
    if (!pId) return;

    const notifications = this.getRawNotifications();
    const nowTs = Date.now();
    let changed = false;

    notifications.forEach((n) => {
      if (n.isDeleted) return;
      if (String(n.projectId || '').trim() === pId) {
        n.isDeleted = true;
        n.deletedAt = nowTs;
        n.updatedAt = nowTs;
        n.status = 'READ';
        changed = true;
      }
    });

    if (changed) {
      this.saveNotifications(notifications);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('notification-updated'));
        window.dispatchEvent(new CustomEvent('hamyar_notification_sync'));
      }
      DatabaseBackupService.triggerDebouncedSync(80);
      void DatabaseBackupService.flushPendingSync([STORAGE_KEY]);
    }
  }

  static markAllAsRead(userId: string, username?: string) {
    const notifications = this.getRawNotifications();
    const { username: currentUsername, orgId } = this.getActiveUserIdentifiers(userId, username);
    const nowTs = Date.now();
    let updated = false;
    notifications.forEach((n) => {
      if (!this.isRecipientForUser(n, userId, currentUsername, orgId)) return;
      if (this.applyReadForUser(n, userId, currentUsername, nowTs)) {
        updated = true;
      }
    });

    if (updated) {
      this.saveNotifications(notifications);
      window.dispatchEvent(new Event('notification-updated'));
      window.dispatchEvent(new CustomEvent('hamyar_notification_sync'));
      DatabaseBackupService.triggerDebouncedSync(80);
      void DatabaseBackupService.flushPendingSync([STORAGE_KEY]);
    }
  }

  static clearAll(userId: string, username?: string) {
    const notifications = this.getRawNotifications();
    const { username: currentUsername, orgId } = this.getActiveUserIdentifiers(userId, username);
    const nowTs = Date.now();
    let changed = false;
    notifications.forEach((n) => {
      if (!this.isRecipientForUser(n, userId, currentUsername, orgId)) return;
      if (this.applyDeleteForUser(n, userId, currentUsername, nowTs)) {
        changed = true;
      }
    });
    if (changed) {
      this.saveNotifications(notifications);
      window.dispatchEvent(new Event('notification-updated'));
      window.dispatchEvent(new CustomEvent('hamyar_notification_sync'));
      DatabaseBackupService.triggerDebouncedSync(80);
      void DatabaseBackupService.flushPendingSync([STORAGE_KEY]);
    }
  }

  static getUnreadRecordIds(userId: string): Set<string> {
    const unread = this.getUserNotifications(userId).filter((n) => n.status === 'UNREAD');
    const ids = new Set<string>();
    unread.forEach((n) => {
      if (n.recordId) {
        ids.add(String(n.recordId));
      }
    });
    return ids;
  }

  static isRecordUnread(recordId: string, userId: string): boolean {
    return this.getUserNotifications(userId).some(
      (n) => n.status === 'UNREAD' && String(n.recordId) === String(recordId)
    );
  }

  static markRecordAsRead(recordId: string, userId: string) {
    const notifications = this.getRawNotifications();
    const { username: currentUsername, orgId } = this.getActiveUserIdentifiers(userId);
    const nowTs = Date.now();
    let updated = false;
    notifications.forEach((n) => {
      if (!this.isRecipientForUser(n, userId, currentUsername, orgId)) return;
      if (String(n.recordId) === String(recordId) && this.applyReadForUser(n, userId, currentUsername, nowTs)) {
        updated = true;
      }
    });
    if (updated) {
      this.saveNotifications(notifications);
      window.dispatchEvent(new Event('notification-updated'));
      DatabaseBackupService.triggerDebouncedSync(80);
      void DatabaseBackupService.flushPendingSync([STORAGE_KEY]);
    }
  }

  /**
   * Subscribes to real-time incoming notifications for a given user
   */
  static subscribeToOnlineNotifications(
    currentUserId: string,
    onNewNotification: (notification: Notification) => void,
    onListUpdated?: () => void
  ): () => void {
    const { username: currentUsername, orgId: currentOrgId } =
      this.getActiveUserIdentifiers(currentUserId);

    const handleCustomEvent = (e: Event) => {
      const customEvent = e as CustomEvent<ExtendedNotification>;
      const notif = customEvent.detail;
      if (notif && this.isRecipientForUser(notif, currentUserId, currentUsername, currentOrgId)) {
        onNewNotification(this.normalizeForUser(notif, currentUserId, currentUsername));
      }
      if (onListUpdated) onListUpdated();
    };

    const handleUpdateEvent = () => {
      if (onListUpdated) onListUpdated();
    };

    window.addEventListener('notification-received', handleCustomEvent);
    window.addEventListener('notification-updated', handleUpdateEvent);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(CHANNEL_NAME);
        channel.onmessage = (event) => {
          if (event.data?.type === 'NEW_NOTIFICATION' && event.data?.notification) {
            const notif: ExtendedNotification = event.data.notification;
            if (this.isRecipientForUser(notif, currentUserId, currentUsername, currentOrgId)) {
              onNewNotification(this.normalizeForUser(notif, currentUserId, currentUsername));
            }
            if (onListUpdated) onListUpdated();
          }
        };
      }
    } catch (e) {
      console.warn('BroadcastChannel subscription error:', e);
    }

    const handleStorageEvent = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY && event.newValue) {
        if (onListUpdated) onListUpdated();
      }
    };
    window.addEventListener('storage', handleStorageEvent);

    return () => {
      window.removeEventListener('notification-received', handleCustomEvent);
      window.removeEventListener('notification-updated', handleUpdateEvent);
      window.removeEventListener('storage', handleStorageEvent);
      if (channel) {
        try {
          channel.close();
        } catch {}
      }
    };
  }
}

// Auto-register listener for incoming real-time notifications
if (typeof window !== 'undefined' && !(window as any).__hamyarNotifIncomingHooked) {
  (window as any).__hamyarNotifIncomingHooked = true;
  window.addEventListener('hamyar_incoming_realtime_notifications', (e: any) => {
    if (e && Array.isArray(e.detail)) {
      NotificationService.handleIncomingRealtimeNotifications(e.detail);
    }
  });
}
