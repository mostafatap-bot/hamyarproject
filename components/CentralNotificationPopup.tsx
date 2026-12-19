import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Bell,
  BellOff,
  X,
  FileText,
  Send,
  CheckCircle,
  ArrowRight,
  Sparkles,
  Building2,
  User,
  Shield,
  Layers,
  FileCheck,
  FolderKanban,
  ChevronDown,
  ChevronUp,
  Inbox,
  Clock,
  Volume2,
  VolumeX,
  CheckCheck,
  Trash2,
  Search,
  Eye,
  EyeOff,
  AlertTriangle,
  MessageSquare,
  Filter,
  Briefcase,
  Check,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { EASE_SHADCN } from './ui/MotionPrimitives';
import {
  NotificationService,
  ExtendedNotification,
  ResolvedDocumentRouteInfo,
} from '../services/notificationService';
import { SystemAdminService } from '../services/systemAdminService';
import { resolveFullUserIdentity } from '../src/utils/userFormatter';

interface CentralNotificationPopupProps {
  isOpen?: boolean;
  onClose?: () => void;
  onNavigateToTab?: (tab: string, recordId?: string) => void;
  onNavigateToDocument?: (notification: any) => void;
}

type NotificationTabMode = 'unread' | 'all' | 'sent';
type ProjectScopeFilter = 'ALL_PROJECTS' | 'ACTIVE_PROJECT';
type ModuleCategoryFilter =
  | 'ALL'
  | 'COMMUNICATIONS'
  | 'TECHNICAL_OFFICE'
  | 'QUALITY_HSE'
  | 'PLANNING'
  | 'EXECUTION_ARCHIVE';

const MODULE_CATEGORY_OPTIONS: { id: ModuleCategoryFilter; label: string }[] = [
  { id: 'ALL', label: 'همه بخش‌ها' },
  { id: 'COMMUNICATIONS', label: 'مکاتبات و پیام‌رسان' },
  { id: 'TECHNICAL_OFFICE', label: 'دفتر فنی و پیمان' },
  { id: 'QUALITY_HSE', label: 'کیفیت و HSE' },
  { id: 'PLANNING', label: 'برنامه‌ریزی و دعاوی' },
  { id: 'EXECUTION_ARCHIVE', label: 'اجرا و آرشیو DCC' },
];

export const CentralNotificationPopup: React.FC<CentralNotificationPopupProps> = ({
  isOpen: propIsOpen,
  onClose: propOnClose,
  onNavigateToTab,
  onNavigateToDocument,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const isVisible = propIsOpen !== undefined ? propIsOpen : internalOpen;

  const [receivedNotifications, setReceivedNotifications] = useState<ExtendedNotification[]>([]);
  const [sentNotifications, setSentNotifications] = useState<ExtendedNotification[]>([]);
  const [activeTabMode, setActiveTabMode] = useState<NotificationTabMode>('unread');
  const [projectScope, setProjectScope] = useState<ProjectScopeFilter>('ALL_PROJECTS');
  const [categoryFilter, setCategoryFilter] = useState<ModuleCategoryFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [dismissedNotificationIds, setDismissedNotificationIds] = useState<Set<string>>(() => new Set());
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isSoundOn, setIsSoundOn] = useState(() => NotificationService.isSoundEnabled());
  const [isAutoPopupOn, setIsAutoPopupOn] = useState(() => NotificationService.isAutoPopupEnabled());
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    () => (typeof window !== 'undefined' ? localStorage.getItem('hamyar_selected_project_id') || '' : '')
  );

  // Non-intrusive 5-second live arrival toast banner
  const [liveArrivalToast, setLiveArrivalToast] = useState<ExtendedNotification | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const currentUser = SystemAdminService.getCurrentUser();
  const allProjects = SystemAdminService.getProjects();
  const allUsers = useMemo(() => {
    try {
      return SystemAdminService.getUsers();
    } catch {
      return [];
    }
  }, [isVisible, liveArrivalToast]);

  const clearToastTimer = () => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  };

  const triggerLiveArrivalToast = (notif: ExtendedNotification) => {
    clearToastTimer();
    setLiveArrivalToast(notif);
    toastTimerRef.current = window.setTimeout(() => {
      setLiveArrivalToast(null);
      toastTimerRef.current = null;
    }, 5500);
  };

  useEffect(() => {
    return () => clearToastTimer();
  }, []);

  const handleClose = () => {
    setConfirmClearAll(false);
    if (currentUser && receivedNotifications.some((n) => n.status === 'UNREAD')) {
      NotificationService.markAllAsRead(currentUser.id, currentUser.username);
      receivedNotifications.forEach((p) => {
        if (p.recordId && p.status === 'UNREAD') {
          NotificationService.markDocumentAsRead(p.recordId, currentUser.id, currentUser.username);
        }
      });
      reloadNotifications();
    }
    if (propOnClose) {
      propOnClose();
    }
    setInternalOpen(false);
  };

  useEffect(() => {
    if (!isVisible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isVisible]);

  const reloadNotifications = () => {
    const activeUser = SystemAdminService.getCurrentUser();
    if (!activeUser) return;
    const received = NotificationService.getUserNotifications(activeUser.id, activeUser.orgId);
    const sent = NotificationService.getSentNotifications(activeUser.id);
    setReceivedNotifications(received);
    setSentNotifications(sent);
    setActiveProjectId(localStorage.getItem('hamyar_selected_project_id') || '');
  };

  useEffect(() => {
    if (!currentUser) return;

    reloadNotifications();

    const handleNewNotification = (event: any) => {
      const notif: ExtendedNotification = event.detail;
      if (!notif || notif.isDeleted || NotificationService.isWorkshopChannelNotification(notif)) return;

      const myUserId = currentUser.id;
      const myOrgId = currentUser.orgId;

      if (notif.fromUserId === myUserId || notif.fromUserId === currentUser.username) {
        reloadNotifications();
        return;
      }

      const rawTo = String(notif.toUserId || '').trim();
      const targetList = rawTo.includes(',')
        ? rawTo.split(',').map((s) => s.trim().toLowerCase())
        : [rawTo.toLowerCase()];
      const myUserIdLower = String(myUserId || '').trim().toLowerCase();
      const myUnameLower = String(currentUser.username || '').trim().toLowerCase();
      const isSysAdmin = currentUser.role === 'SYSTEM_ADMIN' || myUnameLower === 'admin' || myUserIdLower === 'admin';
      const isRecipient =
        (myUserIdLower !== '' && targetList.includes(myUserIdLower)) ||
        (myUnameLower !== '' && targetList.includes(myUnameLower)) ||
        (isSysAdmin && (targetList.includes('system_admin') || targetList.includes('admin'))) ||
        (rawTo === 'ALL' && (!notif.orgId || notif.orgId === myOrgId || isSysAdmin));

      if (isRecipient && notif.fromUserId !== myUserId) {
        NotificationService.playNotificationSound();
        reloadNotifications();

        if (NotificationService.isAutoPopupEnabled() && !dismissedNotificationIds.has(notif.id)) {
          triggerLiveArrivalToast(notif);
        }
      }
    };

    const handleToggleEvent = () => {
      setInternalOpen((prev) => !prev);
    };

    const handleOpenEvent = (event?: Event) => {
      const customEv = event as CustomEvent<{ category?: ModuleCategoryFilter }>;
      if (customEv?.detail?.category) {
        setCategoryFilter(customEv.detail.category);
      }
      setLiveArrivalToast(null);
      setInternalOpen(true);
      reloadNotifications();
    };

    const handlePrefsSync = () => {
      setIsSoundOn(NotificationService.isSoundEnabled());
      setIsAutoPopupOn(NotificationService.isAutoPopupEnabled());
    };

    const handleProjectChanged = () => {
      setActiveProjectId(localStorage.getItem('hamyar_selected_project_id') || '');
    };

    const handleBroadcastMessage = (e: MessageEvent) => {
      if (e.data && e.data.type === 'NEW_NOTIFICATION' && e.data.notification) {
        handleNewNotification({ detail: e.data.notification });
      } else if (e.data && e.data.type === 'DOC_MARKED_READ') {
        reloadNotifications();
      }
    };

    window.addEventListener('hamyar_realtime_notification', handleNewNotification);
    window.addEventListener('notification-updated', reloadNotifications);
    window.addEventListener('hamyar_notification_sync', reloadNotifications);
    window.addEventListener('hamyar_notification_prefs_changed', handlePrefsSync);
    window.addEventListener('open-central-notifications', handleOpenEvent);
    window.addEventListener('toggle-online-docs-popup', handleToggleEvent);
    window.addEventListener('project-changed', handleProjectChanged);
    window.addEventListener('storage', reloadNotifications);

    let channel: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        channel = new BroadcastChannel('hamyar_notifications_channel');
        channel.onmessage = handleBroadcastMessage;
      } catch (err) {
        console.warn('BroadcastChannel error:', err);
      }
    }

    return () => {
      window.removeEventListener('hamyar_realtime_notification', handleNewNotification);
      window.removeEventListener('notification-updated', reloadNotifications);
      window.removeEventListener('hamyar_notification_sync', reloadNotifications);
      window.removeEventListener('hamyar_notification_prefs_changed', handlePrefsSync);
      window.removeEventListener('open-central-notifications', handleOpenEvent);
      window.removeEventListener('toggle-online-docs-popup', handleToggleEvent);
      window.removeEventListener('project-changed', handleProjectChanged);
      window.removeEventListener('storage', reloadNotifications);
      if (channel) channel.close();
    };
  }, [currentUser?.id, currentUser?.orgId]);

  const unreadPopups = useMemo(
    () =>
      receivedNotifications.filter(
        (n) => n.status === 'UNREAD' && !dismissedNotificationIds.has(n.id)
      ),
    [receivedNotifications, dismissedNotificationIds]
  );

  const totalUnreadCount = useMemo(
    () => receivedNotifications.filter((n) => n.status === 'UNREAD').length,
    [receivedNotifications]
  );

  const activeProjectUnreadCount = useMemo(
    () =>
      receivedNotifications.filter(
        (n) => n.status === 'UNREAD' && (!activeProjectId || String(n.projectId) === String(activeProjectId))
      ).length,
    [receivedNotifications, activeProjectId]
  );

  const handleToggleSound = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const nextState = !isSoundOn;
    setIsSoundOn(nextState);
    NotificationService.setSoundEnabled(nextState);
    if (nextState) {
      NotificationService.playChimeSound(true);
    }
  };

  const handleToggleAutoPopup = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const nextState = !isAutoPopupOn;
    setIsAutoPopupOn(nextState);
    NotificationService.setAutoPopupEnabled(nextState);
  };

  const handleMarkAllAsRead = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!currentUser) return;
    NotificationService.markAllAsRead(currentUser.id, currentUser.username);
    receivedNotifications.forEach((p) => {
      if (p.recordId && p.status === 'UNREAD') {
        NotificationService.markDocumentAsRead(p.recordId, currentUser.id, currentUser.username);
      }
    });
    reloadNotifications();
  };

  const handleConfirmClearAll = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!currentUser) return;
    NotificationService.clearAll(currentUser.id, currentUser.username);
    setDismissedNotificationIds(new Set());
    setConfirmClearAll(false);
    reloadNotifications();
  };

  const handleToggleSingleRead = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    NotificationService.toggleReadStatus(id);
    reloadNotifications();
  };

  const handleDeleteSingle = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    NotificationService.deleteNotification(id);
    reloadNotifications();
  };

  const dismissPopup = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    NotificationService.markAsRead(id);
    setDismissedNotificationIds((prev) => new Set([...prev, id]));
    reloadNotifications();
  };

  const handleOpenDocument = (popup: ExtendedNotification) => {
    setLiveArrivalToast(null);
    if (activeTabMode !== 'sent') {
      NotificationService.markAsRead(popup.id);
      if (popup.recordId) {
        NotificationService.markDocumentAsRead(popup.recordId, currentUser?.id || 'guest', currentUser?.username);
      }
      dismissPopup(popup.id);
    }

    if (popup.projectId) {
      localStorage.setItem('hamyar_selected_project_id', popup.projectId);
      window.dispatchEvent(new Event('project-changed'));
      window.dispatchEvent(new Event('storage'));
    }

    const docInfo = NotificationService.resolveDocumentInfo(
      popup.recordId,
      popup.module,
      popup.targetModuleTab,
      popup
    );
    const targetTab = docInfo.tab;

    try {
      sessionStorage.setItem(
        'hamyar_pending_open_doc',
        JSON.stringify({
          recordId: popup.recordId,
          module: popup.module,
          tab: targetTab,
          subTab: docInfo.subTab,
          projectId: popup.projectId,
        })
      );
    } catch {}

    if (onNavigateToDocument) {
      onNavigateToDocument(popup);
    } else if (onNavigateToTab) {
      onNavigateToTab(targetTab, popup.recordId);
    }

    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('hamyar_open_document', {
          detail: {
            recordId: popup.recordId,
            module: popup.module,
            tab: targetTab,
            subTab: docInfo.subTab,
            projectId: popup.projectId,
          },
        })
      );
      window.dispatchEvent(
        new CustomEvent('hamyar-notification-clicked', {
          detail: popup,
        })
      );
      window.dispatchEvent(new Event('notification-updated'));
      window.dispatchEvent(new CustomEvent('hamyar_notification_sync'));
      window.dispatchEvent(new Event('storage'));
    }, 120);

    handleClose();
  };

  const getModuleBadgeIcon = (tab: string) => {
    switch (tab) {
      case 'technical-office':
        return <Layers size={13} />;
      case 'quality-control':
        return <FileCheck size={13} />;
      case 'execution':
        return <Send size={13} />;
      case 'communications-chats':
        return <MessageSquare size={13} />;
      case 'communications':
      case 'communications-letters':
      case 'communications-meetings':
        return <FileText size={13} />;
      case 'cbs-statements':
        return <Layers size={13} />;
      case 'planning':
        return <Sparkles size={13} />;
      case 'projects':
        return <FileText size={13} />;
      case 'hse':
        return <Shield size={13} />;
      default:
        return <Bell size={13} />;
    }
  };

  const getActionBadge = (action?: string, type?: string) => {
    switch (action) {
      case 'FINAL_APPROVE':
        return {
          label: 'تایید نهایی کارفرما',
          cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
        };
      case 'APPROVE':
        return {
          label: 'تایید شده',
          cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
        };
      case 'SIGN':
        return {
          label: 'امضای دیجیتال سند',
          cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
        };
      case 'REJECT':
        return {
          label: 'نیاز به اصلاح / رد',
          cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
        };
      case 'RETURN_TO_CONTRACTOR':
        return {
          label: 'عودت به پیمانکار جهت اصلاح',
          cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
        };
      case 'RETURN_TO_CONSULTANT':
        return {
          label: 'عودت به مشاور جهت بازبینی',
          cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
        };
      case 'SEND_TO_CONSULTANT':
        return {
          label: 'ارسال به مهندس مشاور',
          cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
        };
      case 'SEND_TO_EMPLOYER':
        return {
          label: 'ارسال به کارفرما',
          cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
        };
      case 'SEND_TO_CONTRACTOR':
        return {
          label: 'ابلاغ به پیمانکار',
          cls: 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30',
        };
      case 'SUBMIT':
      case 'RESUBMIT':
        return {
          label: action === 'RESUBMIT' ? 'ارسال مجدد پس از اصلاح' : 'ارسال جهت بررسی',
          cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
        };
      case 'UNFREEZE_BY_VARIATION':
        return {
          label: 'بازگشایی سقف با دستور تغییر',
          cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30',
        };
      default:
        return {
          label: type === 'SYSTEM' ? 'اعلان سیستمی / پیام' : 'ارجاع سند',
          cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
        };
    }
  };

  const resolveSenderDetails = (notif: ExtendedNotification) => {
    if (notif.senderRoleName && notif.senderOrgName) {
      return {
        fullName: notif.fromUserName || notif.senderName || 'کاربر سیستم',
        roleName: notif.senderRoleName,
        orgName: notif.senderOrgName,
      };
    }
    const resolved = resolveFullUserIdentity(notif.fromUserId || notif.fromUserName);
    return {
      fullName: resolved.fullName || notif.fromUserName || 'کاربر سیستم',
      roleName: notif.senderRoleName || resolved.jobTitle || '',
      orgName: notif.senderOrgName || resolved.orgName || '',
    };
  };

  const resolveRecipientDetails = (notif: ExtendedNotification): { name: string; orgName: string } => {
    if (notif.toUserId === 'ALL') {
      return {
        name: 'همه اعضای مجاز سازمان',
        orgName: notif.targetOrgName || '',
      };
    }
    const matched = allUsers.find(
      (u) =>
        String(u.id) === String(notif.toUserId) ||
        u.username?.toLowerCase() === String(notif.toUserId).toLowerCase()
    );
    const resolved = resolveFullUserIdentity(matched || notif.toUserId);
    return {
      name: resolved.fullName || matched?.fullName || matched?.username || notif.toUserId,
      orgName: notif.targetOrgName || resolved.orgName || '',
    };
  };

  const formatTimestamp = (ts: number) => {
    try {
      const d = new Date(ts);
      const datePart = d.toLocaleDateString('fa-IR', { month: 'short', day: 'numeric' });
      const timePart = d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
      return `${datePart} - ${timePart}`;
    } catch {
      return '';
    }
  };

  const baseList: ExtendedNotification[] =
    activeTabMode === 'unread'
      ? unreadPopups
      : activeTabMode === 'all'
      ? receivedNotifications
      : sentNotifications;

  const q = searchQuery.trim().toLowerCase();

  const displayList = useMemo(() => {
    return baseList
      .filter((item) => {
        if (projectScope === 'ACTIVE_PROJECT' && activeProjectId) {
          if (item.projectId && String(item.projectId) !== String(activeProjectId)) {
            return false;
          }
        }
        if (categoryFilter !== 'ALL') {
          const info: ResolvedDocumentRouteInfo = NotificationService.resolveDocumentInfo(
            item.recordId,
            item.module,
            item.targetModuleTab,
            item
          );
          if (info.category !== categoryFilter) {
            return false;
          }
        }
        if (q) {
          const title = (item.documentTitle || '').toLowerCase();
          const msg = (item.message || '').toLowerCase();
          const code = (item.documentCode || item.documentNumber || '').toLowerCase();
          const sender = (item.fromUserName || '').toLowerCase();
          const senderOrg = (item.senderOrgName || '').toLowerCase();
          return (
            title.includes(q) ||
            msg.includes(q) ||
            code.includes(q) ||
            sender.includes(q) ||
            senderOrg.includes(q)
          );
        }
        return true;
      })
      .slice(0, 40);
  }, [baseList, projectScope, activeProjectId, categoryFilter, q]);

  const activeProjectTitle = useMemo(() => {
    if (!activeProjectId) return 'پروژه فعال';
    const found = allProjects.find((p) => String(p.id) === String(activeProjectId));
    return found?.name || (found as any)?.title || 'پروژه فعال';
  }, [allProjects, activeProjectId]);

  return (
    <>
      {/* Non-intrusive 5-second Live Arrival Toast (renders only when drawer is closed and new notification arrives) */}
      <AnimatePresence>
        {!isVisible && liveArrivalToast && (
          <motion.div
            key={liveArrivalToast.id || 'live-toast'}
            initial={{ opacity: 0, x: -24, scale: 0.97 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -20, scale: 0.97 }}
            transition={{ duration: 0.18, ease: EASE_SHADCN }}
            className="fixed top-16 left-3 sm:left-6 z-[9998] max-w-sm w-[calc(100vw-1.5rem)] font-['Vazirmatn'] select-none"
            dir="rtl"
          >
            {(() => {
              const toastDocInfo = NotificationService.resolveDocumentInfo(
                liveArrivalToast.recordId,
                liveArrivalToast.module,
                liveArrivalToast.targetModuleTab,
                liveArrivalToast
              );
              const senderInfo = resolveSenderDetails(liveArrivalToast);
              const actionBadge = getActionBadge(liveArrivalToast.action, liveArrivalToast.type);

              return (
                <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-shadcn-lg p-3.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold flex items-center gap-1 border ${toastDocInfo.badgeColor}`}
                      >
                        {getModuleBadgeIcon(toastDocInfo.tab)}
                        <span>{toastDocInfo.label}</span>
                      </span>
                      <span className={`px-2 py-0.5 rounded-md text-[9.5px] font-semibold border ${actionBadge.cls}`}>
                        {actionBadge.label}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (liveArrivalToast?.id) {
                          NotificationService.markAsRead(liveArrivalToast.id);
                        }
                        setLiveArrivalToast(null);
                      }}
                      className="p-1 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                      title="بستن اعلان آنی"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <div>
                    <h5 className="font-semibold text-xs text-zinc-900 dark:text-zinc-50 truncate">
                      {liveArrivalToast.documentTitle || 'ارجاع سند جدید'}
                    </h5>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2 mt-0.5">
                      {liveArrivalToast.message}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-[10px]">
                    <span className="text-zinc-600 dark:text-zinc-300 font-medium truncate">
                      از طرف: {senderInfo.fullName}
                      {senderInfo.orgName ? ` (${senderInfo.orgName})` : ''}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setLiveArrivalToast(null);
                          setInternalOpen(true);
                        }}
                        className="px-2 py-1 rounded-md bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-100 font-semibold cursor-pointer tabular-nums"
                      >
                        کارتابل ({totalUnreadCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenDocument(liveArrivalToast)}
                        className="px-2.5 py-1 rounded-md font-semibold cursor-pointer flex items-center gap-1 hover:opacity-95 transition-opacity"
                        style={{
                          backgroundColor: 'var(--primary-accent-color)',
                          color: 'var(--primary-accent-contrast, #ffffff)',
                        }}
                      >
                        <span>مشاهده</span>
                        <ArrowRight size={11} className="rotate-180" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Notification Center Drawer (renders only when explicitly opened) */}
      <AnimatePresence>
        {isVisible && (
          <motion.div
            key="notification-drawer"
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: EASE_SHADCN }}
            className="fixed top-16 left-3 sm:left-6 z-[9999] flex flex-col max-w-sm md:max-w-[440px] w-[calc(100vw-1.5rem)] pointer-events-none font-['Vazirmatn'] select-none"
            dir="rtl"
          >
            <div className="pointer-events-auto bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-shadcn-lg overflow-hidden flex flex-col">
            {/* Top Header Bar */}
            <div
              className="px-4 py-3 flex items-center justify-between gap-2 shadow-xs"
              style={{
                backgroundColor: 'var(--primary-accent-color)',
                color: 'var(--primary-accent-contrast, #ffffff)',
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-black/15 flex items-center justify-center shrink-0">
                  <Inbox size={17} />
                </div>
                <div className="truncate">
                  <h4 className="font-bold text-xs md:text-sm flex items-center gap-2">
                    <span>مرکز اعلان‌ها و کارتابل ارجاعات</span>
                    {totalUnreadCount > 0 && (
                      <span className="bg-[#ff3b30] text-white text-[10px] px-2 py-0.5 rounded-full font-bold font-mono shadow-xs">
                        {totalUnreadCount}
                      </span>
                    )}
                  </h4>
                  <p className="text-[10px] opacity-85 truncate">
                    {totalUnreadCount > 0
                      ? `${totalUnreadCount} سند خوانده‌نشده آماده بررسی`
                      : 'کلیه مکاتبات و اسناد ارجاعی به‌روز است'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {/* Sound Toggle */}
                <button
                  type="button"
                  onClick={handleToggleSound}
                  className="p-1.5 rounded-xl bg-black/15 hover:bg-black/25 transition-all cursor-pointer"
                  title={isSoundOn ? 'صدای اعلان فعال است (کلیک برای بی‌صدا کردن)' : 'صدای اعلان غیرفعال است'}
                >
                  {isSoundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
                </button>

                {/* Live Arrival Toast / DND Toggle */}
                <button
                  type="button"
                  onClick={handleToggleAutoPopup}
                  className={`p-1.5 rounded-xl transition-all cursor-pointer ${
                    isAutoPopupOn ? 'bg-black/15 hover:bg-black/25' : 'bg-black/35 ring-1 ring-white/40'
                  }`}
                  title={
                    isAutoPopupOn
                      ? 'اعلان آنی ۵ ثانیه‌ای فعال است (کلیک برای حالت مزاحم نشوید)'
                      : 'حالت مزاحم نشوید فعال است (عدم نمایش اعلان آنی)'
                  }
                >
                  {isAutoPopupOn ? <Bell size={15} /> : <BellOff size={15} />}
                </button>

                {/* Collapse / Expand */}
                <button
                  type="button"
                  onClick={() => setIsCollapsed(!isCollapsed)}
                  className="p-1.5 rounded-xl bg-black/15 hover:bg-black/25 transition-colors cursor-pointer"
                  title={isCollapsed ? 'باز کردن پنل' : 'جمع کردن پنل'}
                >
                  {isCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                </button>

                {/* Close Panel */}
                <button
                  type="button"
                  onClick={handleClose}
                  className="p-1.5 rounded-xl bg-black/15 hover:bg-black/25 transition-colors cursor-pointer"
                  title="بستن پنجره (Esc)"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {!isCollapsed && (
              <>
                {/* Segmented Mode Tabs + Filters */}
                <div className="px-3 pt-2.5 pb-2 bg-[#f5f5f7] dark:bg-[#242426] border-b border-stone-200/80 dark:border-white/10 space-y-2">
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-stone-200/75 dark:bg-black/35">
                    <button
                      type="button"
                      onClick={() => setActiveTabMode('unread')}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        activeTabMode === 'unread'
                          ? 'bg-white dark:bg-[#3a3a3c] text-[#1d1d1f] dark:text-white shadow-xs'
                          : 'text-[#6e6e73] dark:text-[#98989d] hover:text-[#1d1d1f] dark:hover:text-white'
                      }`}
                    >
                      <span>خوانده‌نشده</span>
                      {totalUnreadCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-mono bg-[#ff3b30] text-white">
                          {totalUnreadCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTabMode('all')}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                        activeTabMode === 'all'
                          ? 'bg-white dark:bg-[#3a3a3c] text-[#1d1d1f] dark:text-white shadow-xs'
                          : 'text-[#6e6e73] dark:text-[#98989d] hover:text-[#1d1d1f] dark:hover:text-white'
                      }`}
                    >
                      <span>همه دریافتی‌ها</span>
                      <span className="text-[9.5px] font-mono opacity-75">({receivedNotifications.length})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTabMode('sent')}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                        activeTabMode === 'sent'
                          ? 'bg-white dark:bg-[#3a3a3c] text-[#1d1d1f] dark:text-white shadow-xs'
                          : 'text-[#6e6e73] dark:text-[#98989d] hover:text-[#1d1d1f] dark:hover:text-white'
                      }`}
                    >
                      <span>ارسالی‌های من</span>
                      <span className="text-[9.5px] font-mono opacity-75">({sentNotifications.length})</span>
                    </button>
                  </div>

                  {/* Project Scope Toggle + Category Filter Bar */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="inline-flex items-center rounded-lg bg-stone-200/70 dark:bg-black/30 p-0.5 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => setProjectScope('ALL_PROJECTS')}
                          className={`px-2 py-1 rounded-md transition-all cursor-pointer ${
                            projectScope === 'ALL_PROJECTS'
                              ? 'bg-white dark:bg-[#3a3a3c] text-[#1d1d1f] dark:text-white shadow-2xs'
                              : 'text-[#6e6e73] dark:text-[#98989d]'
                          }`}
                        >
                          همه پروژه‌ها
                        </button>
                        <button
                          type="button"
                          onClick={() => setProjectScope('ACTIVE_PROJECT')}
                          className={`px-2 py-1 rounded-md transition-all cursor-pointer flex items-center gap-1 max-w-[180px] truncate ${
                            projectScope === 'ACTIVE_PROJECT'
                              ? 'bg-white dark:bg-[#3a3a3c] text-[#1d1d1f] dark:text-white shadow-2xs'
                              : 'text-[#6e6e73] dark:text-[#98989d]'
                          }`}
                          title={activeProjectTitle}
                        >
                          <FolderKanban size={11} className="text-amber-500 shrink-0" />
                          <span className="truncate">فقط پروژه فعال</span>
                          {activeProjectUnreadCount > 0 && (
                            <span className="font-mono text-[9px] opacity-80">({activeProjectUnreadCount})</span>
                          )}
                        </button>
                      </div>

                      {categoryFilter !== 'ALL' && (
                        <button
                          type="button"
                          onClick={() => setCategoryFilter('ALL')}
                          className="text-[10px] font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          حذف فیلتر بخش
                        </button>
                      )}
                    </div>

                    {/* Module Category Filter Buttons */}
                    <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
                      <Filter size={11} className="text-stone-400 shrink-0 ml-0.5" />
                      {MODULE_CATEGORY_OPTIONS.map((opt) => {
                        const isActive = categoryFilter === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setCategoryFilter(opt.id)}
                            className={`px-2 py-1 rounded-lg text-[10px] font-bold shrink-0 transition-all cursor-pointer border ${
                              isActive
                                ? 'bg-stone-900 text-amber-400 border-stone-900 dark:bg-amber-500 dark:text-stone-950 dark:border-amber-500'
                                : 'bg-white dark:bg-[#1c1c1e] text-[#6e6e73] dark:text-[#98989d] border-stone-200/80 dark:border-white/10 hover:text-[#1d1d1f] dark:hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Search & Quick Action Bar */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="relative flex-1">
                      <Search
                        size={13}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                      />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="جستجوی عنوان، کد سند، فرستنده یا سازمان..."
                        className="w-full pr-7 pl-2.5 py-1 text-[11px] font-medium rounded-lg bg-white dark:bg-[#1c1c1e] border border-stone-200/80 dark:border-white/10 text-[#1d1d1f] dark:text-white placeholder-stone-400 focus:outline-none"
                      />
                    </div>

                    {activeTabMode !== 'sent' && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={handleMarkAllAsRead}
                          disabled={totalUnreadCount === 0}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-[10.5px] transition-all ${
                            totalUnreadCount > 0
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer'
                              : 'opacity-40 cursor-not-allowed bg-stone-200/50 dark:bg-white/5 text-stone-400 border border-transparent'
                          }`}
                          title="علامت‌گذاری همه به عنوان خوانده‌شده"
                        >
                          <CheckCheck size={13} />
                          <span>خواندن همه</span>
                        </button>

                        {!confirmClearAll ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (receivedNotifications.length > 0) setConfirmClearAll(true);
                            }}
                            disabled={receivedNotifications.length === 0}
                            className={`flex items-center gap-1 px-2 py-1 rounded-lg font-bold text-[10.5px] transition-all ${
                              receivedNotifications.length > 0
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 hover:bg-rose-500/25 cursor-pointer'
                                : 'opacity-40 cursor-not-allowed bg-stone-200/50 dark:bg-white/5 text-stone-400 border border-transparent'
                            }`}
                            title="پاک‌سازی همه اعلان‌های دریافتی"
                          >
                            <Trash2 size={12} />
                          </button>
                        ) : (
                          <div className="flex items-center gap-1 bg-rose-500/15 border border-rose-500/40 rounded-lg px-1.5 py-0.5">
                            <button
                              type="button"
                              onClick={handleConfirmClearAll}
                              className="text-[10px] font-bold text-rose-700 dark:text-rose-300 hover:underline px-1 cursor-pointer"
                            >
                              حذف همه؟
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmClearAll(false);
                              }}
                              className="text-[10px] font-bold text-stone-500 dark:text-stone-400 px-1 cursor-pointer"
                            >
                              لغو
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Notification List Body */}
                <div className="p-3 space-y-2.5 max-h-[62vh] overflow-y-auto custom-scrollbar bg-white/60 dark:bg-[#1c1c1e]">
                  {displayList.length > 0 ? (
                    displayList.map((popup) => {
                      const docInfo = NotificationService.resolveDocumentInfo(
                        popup.recordId,
                        popup.module,
                        popup.targetModuleTab,
                        popup
                      );
                      const matchedProject = popup.projectId
                        ? allProjects.find((p) => String(p.id) === String(popup.projectId))
                        : null;
                      const projectName =
                        matchedProject?.name ||
                        (matchedProject as any)?.title ||
                        (popup.projectId ? `پروژه کد ${popup.projectId}` : 'پروژه عمومی');
                      const badgeIcon = getModuleBadgeIcon(docInfo.tab);
                      const actionBadge = getActionBadge(popup.action, popup.type);
                      const isSelected = selectedDocId === popup.id;
                      const isRead = popup.status === 'READ';
                      const docNumber = popup.documentCode || popup.documentNumber;
                      const senderInfo = resolveSenderDetails(popup);
                      const recipientInfo = resolveRecipientDetails(popup);

                      return (
                        <div
                          key={popup.id}
                          onClick={() => handleOpenDocument(popup)}
                          onMouseEnter={() => setSelectedDocId(popup.id)}
                          className="group/item cursor-pointer block"
                        >
                          <div
                            className={`border rounded-2xl p-3 transition-all duration-200 relative overflow-hidden group-hover/item:shadow-md ${
                              isSelected
                                ? 'bg-[var(--primary-accent-lighter)] border-[var(--primary-accent-border)]'
                                : isRead && activeTabMode !== 'sent'
                                ? 'bg-[#f5f5f7]/60 dark:bg-[#242426]/60 border-stone-200/60 dark:border-white/10 opacity-80'
                                : 'bg-white dark:bg-[#2c2c2e] border-stone-200/80 dark:border-white/10'
                            }`}
                          >
                            {/* Top Row: Module Badge, Priority/Action & Time */}
                            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold flex items-center gap-1 border ${docInfo.badgeColor}`}
                                >
                                  {badgeIcon}
                                  <span>{docInfo.label}</span>
                                </span>
                                <span className={`px-2 py-0.5 rounded-lg text-[9.5px] font-bold border ${actionBadge.cls}`}>
                                  {actionBadge.label}
                                </span>
                                {(popup.priority === 'URGENT' || popup.priority === 'HIGH') && (
                                  <span className="px-1.5 py-0.5 rounded-lg text-[9.5px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 flex items-center gap-0.5">
                                    <AlertTriangle size={10} />
                                    {popup.priority === 'URGENT' ? 'فوری' : 'مهم'}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1">
                                <span className="text-[9.5px] font-mono text-[#6e6e73] dark:text-[#98989d] flex items-center gap-1">
                                  <Clock size={10} />
                                  {formatTimestamp(popup.createdAt)}
                                </span>

                                {activeTabMode !== 'sent' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={(e) => handleToggleSingleRead(popup.id, e)}
                                      className="p-1 rounded-md text-stone-400 hover:text-stone-700 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                                      title={isRead ? 'علامت به عنوان خوانده‌نشده' : 'علامت به عنوان خوانده‌شده'}
                                    >
                                      {isRead ? <EyeOff size={12} /> : <Eye size={12} />}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) =>
                                        activeTabMode === 'unread'
                                          ? dismissPopup(popup.id, e)
                                          : handleDeleteSingle(popup.id, e)
                                      }
                                      className="p-1 rounded-md text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                                      title={activeTabMode === 'unread' ? 'بستن موقت از لیست جدیدها' : 'حذف اعلان'}
                                    >
                                      <X size={12} />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Project Name Row */}
                            <div className="flex items-center justify-between gap-2 px-2.5 py-1 bg-[#f5f5f7] dark:bg-black/25 text-[#1d1d1f] dark:text-[#e5e5ea] rounded-lg text-[10.5px] font-semibold mb-2">
                              <div className="flex items-center gap-1.5 truncate">
                                <FolderKanban size={12} className="text-amber-500 shrink-0" />
                                <span className="truncate">پروژه: {projectName}</span>
                              </div>
                              {docNumber && docNumber !== '---' && (
                                <span className="font-mono text-[9.5px] px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 shrink-0">
                                  کد: {docNumber}
                                </span>
                              )}
                            </div>

                            {/* Document Title & Message */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-[#1d1d1f] dark:text-white font-bold text-xs">
                                <div className="flex items-center gap-1.5 truncate">
                                  {!isRead && activeTabMode !== 'sent' && (
                                    <span className="w-2 h-2 rounded-full bg-[#ff3b30] shrink-0" />
                                  )}
                                  <span className="truncate">{popup.documentTitle || 'دریافت سند جدید'}</span>
                                </div>
                              </div>

                              <p className="text-[11px] text-[#6e6e73] dark:text-[#d1d1d6] leading-relaxed line-clamp-2">
                                {popup.message}
                              </p>

                              {/* Sender / Recipient Identity Info */}
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 text-[10px] text-[#6e6e73] dark:text-[#98989d]">
                                {activeTabMode === 'sent' ? (
                                  <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#1d1d1f] dark:text-[#e5e5ea]">
                                    <span className="inline-flex items-center gap-1">
                                      <User size={11} />
                                      گیرنده: {recipientInfo.name}
                                    </span>
                                    {recipientInfo.orgName && (
                                      <span className="inline-flex items-center gap-0.5 opacity-80">
                                        <Building2 size={10} />
                                        ({recipientInfo.orgName})
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#1d1d1f] dark:text-[#e5e5ea]">
                                    <span className="inline-flex items-center gap-1">
                                      <User size={11} />
                                      {senderInfo.fullName}
                                    </span>
                                    {senderInfo.roleName && (
                                      <span className="inline-flex items-center gap-0.5 text-stone-500 dark:text-stone-400">
                                        <Briefcase size={10} />
                                        {senderInfo.roleName}
                                      </span>
                                    )}
                                    {senderInfo.orgName && (
                                      <span className="inline-flex items-center gap-0.5 opacity-80">
                                        <Building2 size={10} />
                                        ({senderInfo.orgName})
                                      </span>
                                    )}
                                  </div>
                                )}

                                {activeTabMode === 'sent' && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-semibold ${
                                      isRead
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 semantic-amber'
                                    }`}
                                  >
                                    {isRead ? (
                                      <>
                                        <Check size={11} />
                                        <span>مشاهده‌شده توسط گیرنده</span>
                                      </>
                                    ) : (
                                      'در انتظار بررسی گیرنده'
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Quick Navigate Footer */}
                            <div className="mt-2.5 pt-2 border-t border-stone-200/60 dark:border-white/10 flex items-center justify-between text-xs font-bold">
                              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                باز کردن مستقیم در بخش {docInfo.label}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenDocument(popup);
                                }}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-bold transition-all shadow-2xs active:scale-95 cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--primary-accent-color)',
                                  color: 'var(--primary-accent-contrast, #ffffff)',
                                }}
                              >
                                <span>مشاهده سند</span>
                                <ArrowRight size={11} className="rotate-180" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    /* Empty State */
                    <div className="py-8 px-4 text-center space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                        <CheckCircle size={26} />
                      </div>
                      <div className="space-y-1">
                        <h5 className="font-bold text-xs md:text-sm text-[#1d1d1f] dark:text-white">
                          {activeTabMode === 'unread'
                            ? 'اسناد خوانده‌نشده‌ای با این فیلتر وجود ندارد'
                            : activeTabMode === 'all'
                            ? 'هیچ اعلان دریافتی‌ای با این فیلتر یافت نشد'
                            : 'هنوز سندی به سایر کاربران ارجاع نداده‌اید'}
                        </h5>
                        <p className="text-[11px] text-[#6e6e73] dark:text-[#98989d]">
                          {activeTabMode === 'unread' && receivedNotifications.length > 0
                            ? 'کلیه اسناد ارجاعی بررسی شده‌اند. برای مرور سوابق روی تب «همه دریافتی‌ها» کلیک کنید.'
                            : 'مکاتبات و اسناد ارجاع‌شده به محض ثبت، به صورت آنی در این کارتابل نمایش داده می‌شوند.'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {(categoryFilter !== 'ALL' || projectScope !== 'ALL_PROJECTS') && (
                          <button
                            type="button"
                            onClick={() => {
                              setCategoryFilter('ALL');
                              setProjectScope('ALL_PROJECTS');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/15 text-amber-700 dark:text-amber-300 rounded-xl text-xs font-bold transition-all cursor-pointer"
                          >
                            <span>نمایش همه پروژه‌ها و بخش‌ها</span>
                          </button>
                        )}
                        {activeTabMode === 'unread' && receivedNotifications.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setActiveTabMode('all')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#f2f2f7] hover:bg-[#e5e5ea] dark:bg-[#2c2c2e] dark:hover:bg-[#3a3a3c] text-[#1d1d1f] dark:text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
                          >
                            <Clock size={13} />
                            <span>نمایش همه اسناد دریافتی ({receivedNotifications.length})</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
