import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { appToast } from '../../../components/ui';
import {
  MessageSquare,
  Send,
  Users,
  Search,
  Building2,
  ShieldCheck,
  Lock,
  Sparkles,
  Reply,
  X,
  Paperclip,
  Globe,
  UserCheck,
  AlertCircle,
  Hash,
  FileText,
  Image as ImageIcon,
  FileSpreadsheet,
  File as FileIcon,
  Download,
  Trash2,
  Eye,
  Plus,
  CheckCircle2,
  Pin,
  Copy,
  Printer,
  ArrowRight,
  Link2,
  Tag,
  ExternalLink,
  FolderKanban,
  Clock,
  UserPlus,
  CheckSquare,
  Square,
} from 'lucide-react';
import { Project, OfficialLetter } from '../../../types';
import { SystemUser, Organization, OrganizationType } from '../../../systemAdminTypes';
import { SystemAdminService } from '../../../services/systemAdminService';
import { NotificationService } from '../../../services/notificationService';
import { triggerSynchronousNativePrint } from '../../../services/officialPdfExportService';
import { formatShamsiDate } from '../../../utils/dateUtils';
import {
  MessageCategoryTag,
  MessageAttachment,
  LinkedDocumentRef,
  ProjectMessage,
  ProjectConversation,
  MESSAGE_CATEGORY_META,
  isSeniorSiteLeader,
  isEmployerSiteLeader,
  isChannelManagerForConversation,
  canUserAccessConversation,
  evaluateMessageDeletePermission,
  getExactUserRoleTitle,
  isUserInProject,
  getConversationDisplayForViewer,
  loadMessagingStore,
  saveMessagingStore,
  ensureProjectDefaultChannels,
  getConversationUnreadCount,
  compressAndEncodeAttachment,
} from '../../utils/projectMessagingService';

interface ProjectMessagingDashboardProps {
  selectedProjectId: string;
  projects: Project[];
  currentUser: SystemUser | null;
  highlightedConversationId?: string | null;
  letters?: OfficialLetter[];
  meetings?: any[];
  onNavigateToDocument?: (docType: 'LETTER' | 'MEETING', docId: string) => void;
}

const TOPIC_CHANNEL_TEMPLATES = [
  { title: 'سازه، بتن و ابنیه', topicTag: 'سازه و بتن', subtitle: 'هماهنگی قالب‌بندی، آرماتوربندی، بتن‌ریزی و کنترل ابعاد سازه' },
  { title: 'تاسیسات مکانیکی و برقی (MEP)', topicTag: 'تاسیسات MEP', subtitle: 'هماهنگی لوله‌کشی، کابل‌کشی، تجهیزات و تست‌های تاسیساتی' },
  { title: 'دفتر فنی، نقشه‌ها و صورت‌وضعیت', topicTag: 'دفتر فنی', subtitle: 'بررسی شاپ‌دراوینگ‌ها، دستورکارهای فنی، متره و صورت‌جلسات' },
  { title: 'ایمنی، بهداشت و محیط زیست (HSE)', topicTag: 'ایمنی HSE', subtitle: 'پایش مجوزهای کار، گزارش مخاطرات و انضباط ایمنی کارگاه' },
  { title: 'تدارکات، انبار و ماشین‌آلات', topicTag: 'تدارکات و مصالح', subtitle: 'پیگیری ورود مصالح، درخواست کالا (MRS) و وضعیت ماشین‌آلات' },
];

export const ProjectMessagingDashboard: React.FC<ProjectMessagingDashboardProps> = ({
  selectedProjectId,
  projects,
  currentUser,
  highlightedConversationId,
  letters = [],
  meetings = [],
  onNavigateToDocument,
}) => {
  const [users, setUsers] = useState<SystemUser[]>(() => SystemAdminService.getUsers());
  const [orgs, setOrgs] = useState<Organization[]>(() => SystemAdminService.getOrganizations());
  const [conversations, setConversations] = useState<ProjectConversation[]>([]);
  const [messages, setMessages] = useState<ProjectMessage[]>([]);
  const [activeConvoId, setActiveConvoId] = useState<string>('');
  const [mobileView, setMobileView] = useState<'LIST' | 'CHAT'>('LIST');
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Filter & Search States
  const [searchQuery, setSearchQuery] = useState('');
  const [inChatSearchQuery, setInChatSearchQuery] = useState('');
  const [isInChatSearchOpen, setIsInChatSearchOpen] = useState(false);
  const [activeTabFilter, setActiveTabFilter] = useState<'ALL' | 'CHANNELS' | 'INTERNAL' | 'CROSS_ORG'>('ALL');
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<MessageCategoryTag | 'ALL'>('ALL');

  // Composer States
  const [messageText, setMessageText] = useState('');
  const [selectedCategoryTag, setSelectedCategoryTag] = useState<MessageCategoryTag>('NORMAL');
  const [replyToMsg, setReplyToMsg] = useState<ProjectMessage | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<MessageAttachment | null>(null);
  const [pendingLinkedDoc, setPendingLinkedDoc] = useState<LinkedDocumentRef | null>(null);
  const [isCompressingFile, setIsCompressingFile] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Modals & Popovers
  const [isNewChatModalOpen, setIsNewChatModalOpen] = useState(false);
  const [newChatModalTab, setNewChatModalTab] = useState<'DIRECT' | 'TOPIC_CHANNEL'>('DIRECT');
  const [newChannelTitle, setNewChannelTitle] = useState('');
  const [newChannelSubtitle, setNewChannelSubtitle] = useState('');
  const [newChannelTopicTag, setNewChannelTopicTag] = useState('فنی و اجرایی');
  const [selectedNewChannelMemberIds, setSelectedNewChannelMemberIds] = useState<string[]>([]);
  const [memberPickerSearch, setMemberPickerSearch] = useState('');

  // Manage Channel Members Modal (View / Edit by Channel Manager)
  const [isMembersModalOpen, setIsMembersModalOpen] = useState(false);
  const [editingChannelMemberIds, setEditingChannelMemberIds] = useState<string[]>([]);
  const [editMemberSearch, setEditMemberSearch] = useState('');

  const [isDocLinkModalOpen, setIsDocLinkModalOpen] = useState(false);
  const [docLinkTab, setDocLinkTab] = useState<'LETTER' | 'MEETING'>('LETTER');
  const [docSearchQuery, setDocSearchQuery] = useState('');

  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(null);
  const [toast, setToast] = useState<{ text: string; type: 'error' | 'success' | 'info' } | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  const [deleteConfirmModal, setDeleteConfirmModal] = useState<{
    isOpen: boolean;
    mode: 'DELETE_CONVO' | 'CLEAR_MESSAGES' | 'DELETE_MESSAGE';
    targetId: string;
    title: string;
    description: string;
    warning?: string;
  } | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const showToast = useCallback((text: string, type: 'error' | 'success' | 'info' = 'info') => {
    if (type === 'success') appToast.success(text);
    else if (type === 'error') appToast.error(text);
    else appToast.info(text);
    setToast(null);
  }, []);

  useEffect(() => {
    if (!toast) return;
    if (toast.type === 'success') appToast.success(toast.text);
    else if (toast.type === 'error') appToast.error(toast.text);
    else appToast.info(toast.text);
    setToast(null);
  }, [toast]);

  // 15-second tick to update the 15-minute self-delete window countdowns live
  useEffect(() => {
    const interval = setInterval(() => {
      setNowTick(Date.now());
    }, 15000);
    return () => clearInterval(interval);
  }, []);

  // Reload users & organizations dynamically whenever HR or SystemAdmin updates
  useEffect(() => {
    const refreshDirectory = () => {
      setUsers(SystemAdminService.getUsers());
      setOrgs(SystemAdminService.getOrganizations());
    };
    refreshDirectory();
    window.addEventListener('users-updated', refreshDirectory);
    window.addEventListener('hr-updated', refreshDirectory);
    window.addEventListener('organizations-updated', refreshDirectory);
    return () => {
      window.removeEventListener('users-updated', refreshDirectory);
      window.removeEventListener('hr-updated', refreshDirectory);
      window.removeEventListener('organizations-updated', refreshDirectory);
    };
  }, []);

  const currentOrg = useMemo(() => {
    if (!currentUser) return null;
    return orgs.find((o) => o.id === currentUser.orgId) || null;
  }, [currentUser, orgs]);

  const currentProject = useMemo(() => {
    return projects.find((p) => String(p.id) === String(selectedProjectId)) || projects[0] || null;
  }, [projects, selectedProjectId]);

  const currentUserIsLeader = useMemo(() => isSeniorSiteLeader(currentUser), [currentUser]);
  const currentUserIsEmployerLeader = useMemo(
    () => isEmployerSiteLeader(currentUser, orgs),
    [currentUser, orgs]
  );

  // Eligible project users that the current leader is allowed to add to a channel:
  // - Employer PM / Workshop Supervisor: ALL active users across ALL project organizations.
  // - Consultant or Contractor PM / Workshop Supervisor: ONLY active users in their OWN organization.
  const eligibleChannelCandidateUsers = useMemo(() => {
    if (!currentUser) return [];
    const pid = String(selectedProjectId || '1');
    return users.filter((u) => {
      if (u.isActive === false || u.role === 'SYSTEM_ADMIN') return false;
      if (!isUserInProject(u, pid)) return false;
      if (currentUserIsEmployerLeader) return true;
      return u.orgId === currentUser.orgId;
    });
  }, [users, currentUser, selectedProjectId, currentUserIsEmployerLeader]);

  // Group eligible candidate users by organization for clean structured selection
  const candidateOrgsWithUsers = useMemo(() => {
    const map = new Map<string, { org: Organization; members: SystemUser[] }>();
    orgs.forEach((org) => {
      if (!org || org.id === 'SYSTEM') return;
      if (!currentUserIsEmployerLeader && org.id !== currentUser?.orgId) return;
      const members = eligibleChannelCandidateUsers.filter((u) => u.orgId === org.id);
      if (members.length > 0) {
        map.set(org.id, { org, members });
      }
    });
    return Array.from(map.values());
  }, [orgs, eligibleChannelCandidateUsers, currentUserIsEmployerLeader, currentUser]);

  // When opening New Channel tab, pre-select current user + their organization's members by default
  const initializeNewChannelMembers = useCallback(() => {
    if (!currentUser) return;
    const sameOrgIds = eligibleChannelCandidateUsers
      .filter((u) => u.orgId === currentUser.orgId)
      .map((u) => u.id);
    const initialSet = new Set<string>([currentUser.id, ...sameOrgIds]);
    setSelectedNewChannelMemberIds(Array.from(initialSet));
    setMemberPickerSearch('');
  }, [currentUser, eligibleChannelCandidateUsers]);

  // Load store and ensure project-isolated default channels exist whenever project or orgs change
  const syncAndEnsureChannels = useCallback(() => {
    const pid = String(selectedProjectId || '1');
    const loaded = loadMessagingStore();
    const ensured = ensureProjectDefaultChannels(pid, loaded.conversations, loaded.messages, orgs);
    if (ensured.changed) {
      saveMessagingStore(ensured.conversations, ensured.messages, false);
    }
    setConversations(ensured.conversations);
    setMessages(ensured.messages);

    setActiveConvoId((prevId) => {
      const existingConvo = ensured.conversations.find(
        (c) => c.id === prevId && String(c.projectId) === pid
      );
      if (existingConvo && canUserAccessConversation(existingConvo, currentUser, orgs)) {
        return prevId;
      }
      return ensured.generalChannelId;
    });
  }, [selectedProjectId, orgs, currentUser]);

  useEffect(() => {
    syncAndEnsureChannels();
  }, [syncAndEnsureChannels]);

  // Cross-tab & remote sync listener
  useEffect(() => {
    const handleExternalSync = () => {
      const loaded = loadMessagingStore();
      setConversations(loaded.conversations);
      setMessages(loaded.messages);
    };
    window.addEventListener('storage', handleExternalSync);
    window.addEventListener('hamyar_remote_sync_completed', handleExternalSync);
    window.addEventListener('hamyar_database_restored', handleExternalSync);
    return () => {
      window.removeEventListener('storage', handleExternalSync);
      window.removeEventListener('hamyar_remote_sync_completed', handleExternalSync);
      window.removeEventListener('hamyar_database_restored', handleExternalSync);
    };
  }, []);

  // Activate conversation when deep-linked from NotificationService (only if user has access)
  useEffect(() => {
    if (!highlightedConversationId) return;
    const target = conversations.find((c) => c.id === highlightedConversationId);
    if (target && canUserAccessConversation(target, currentUser, orgs)) {
      setActiveConvoId(target.id);
      setMobileView('CHAT');
    }
  }, [highlightedConversationId, conversations, currentUser, orgs]);

  // Mark active conversation as read for currentUser when opened or when new messages arrive in it
  useEffect(() => {
    if (!activeConvoId || !currentUser) return;
    const activeConvo = conversations.find((c) => c.id === activeConvoId);
    if (!activeConvo) return;

    const unreadCount = getConversationUnreadCount(activeConvo, messages, currentUser.id);
    if (unreadCount === 0) return;

    const nowTs = Date.now();
    const updatedConvos = conversations.map((c) => {
      if (c.id !== activeConvoId) return c;
      return {
        ...c,
        lastReadByUser: {
          ...(c.lastReadByUser || {}),
          [currentUser.id]: nowTs,
        },
      };
    });

    const updatedMsgs = messages.map((m) => {
      if (m.conversationId !== activeConvoId || m.senderId === currentUser.id) return m;
      const existingReadBy = Array.isArray(m.readBy) ? m.readBy : [];
      if (existingReadBy.includes(currentUser.id)) return m;
      return {
        ...m,
        readBy: [...existingReadBy, currentUser.id],
      };
    });

    setConversations(updatedConvos);
    setMessages(updatedMsgs);
    saveMessagingStore(updatedConvos, updatedMsgs, false);
    NotificationService.markRecordAsRead(activeConvoId, currentUser.id);
  }, [activeConvoId, currentUser, conversations, messages]);

  // Filter visible conversations strictly by project AND `canUserAccessConversation`
  const visibleConversations = useMemo(() => {
    if (!currentUser) return [];
    const pid = String(selectedProjectId || '1');

    return conversations
      .filter((c) => {
        if (String(c.projectId) !== pid) return false;
        return canUserAccessConversation(c, currentUser, orgs);
      })
      .filter((c) => {
        if (activeTabFilter === 'CHANNELS') {
          return (
            c.type === 'GENERAL_CHANNEL' ||
            c.type === 'INTERNAL_ORG_CHANNEL' ||
            c.type === 'TOPIC_CHANNEL'
          );
        }
        if (activeTabFilter === 'INTERNAL') {
          const isInternalTopic =
            c.type === 'TOPIC_CHANNEL' && !c.isCrossOrgChannel && c.orgId === currentUser.orgId;
          return (
            c.type === 'INTERNAL_ORG_CHANNEL' ||
            c.type === 'INTERNAL_DIRECT' ||
            isInternalTopic
          );
        }
        if (activeTabFilter === 'CROSS_ORG') {
          const isCrossOrgTopic = c.type === 'TOPIC_CHANNEL' && Boolean(c.isCrossOrgChannel);
          return c.type === 'CROSS_ORG_DIRECT' || isCrossOrgTopic;
        }
        return true;
      })
      .filter((c) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.trim().toLowerCase();
        const display = getConversationDisplayForViewer(c, currentUser, users, orgs);
        return (
          display.title.toLowerCase().includes(q) ||
          display.subtitle.toLowerCase().includes(q) ||
          (c.lastMessageText || '').toLowerCase().includes(q) ||
          (c.topicTag || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.type === 'GENERAL_CHANNEL' && b.type !== 'GENERAL_CHANNEL') return -1;
        if (b.type === 'GENERAL_CHANNEL' && a.type !== 'GENERAL_CHANNEL') return 1;
        if (a.pinned && !b.pinned) return -1;
        if (b.pinned && !a.pinned) return 1;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
  }, [
    conversations,
    currentUser,
    selectedProjectId,
    activeTabFilter,
    searchQuery,
    users,
    orgs,
  ]);

  const activeConvo = useMemo(() => {
    const found = conversations.find((c) => c.id === activeConvoId);
    if (found && canUserAccessConversation(found, currentUser, orgs)) {
      return found;
    }
    return visibleConversations[0] || null;
  }, [conversations, activeConvoId, visibleConversations, currentUser, orgs]);

  const activeConvoIsManager = useMemo(() => {
    return isChannelManagerForConversation(activeConvo, currentUser, orgs);
  }, [activeConvo, currentUser, orgs]);

  const activeConvoDisplay = useMemo(() => {
    if (!activeConvo) return { title: '', subtitle: '' };
    return getConversationDisplayForViewer(activeConvo, currentUser, users, orgs);
  }, [activeConvo, currentUser, users, orgs]);

  const activeConvoMemberObjects = useMemo(() => {
    if (!activeConvo) return [];
    const ids = Array.isArray(activeConvo.participantIds) ? activeConvo.participantIds : [];
    if (ids.length === 0) return [];
    return ids
      .map((uid) => users.find((u) => u.id === uid))
      .filter((u): u is SystemUser => Boolean(u));
  }, [activeConvo, users]);

  const activeConvoAllMessages = useMemo(() => {
    if (!activeConvo) return [];
    return messages
      .filter((m) => m.conversationId === activeConvo.id)
      .sort((a, b) => a.createdAt - b.createdAt);
  }, [messages, activeConvo]);

  const pinnedMessages = useMemo(() => {
    return activeConvoAllMessages.filter((m) => m.isPinned && !m.isDeleted);
  }, [activeConvoAllMessages]);

  const activeMessages = useMemo(() => {
    return activeConvoAllMessages
      .filter((m) => {
        if (activeCategoryFilter !== 'ALL') {
          return (m.categoryTag || 'NORMAL') === activeCategoryFilter;
        }
        return true;
      })
      .filter((m) => {
        if (!inChatSearchQuery.trim()) return true;
        const q = inChatSearchQuery.trim().toLowerCase();
        return (
          (m.content || '').toLowerCase().includes(q) ||
          (m.senderName || '').toLowerCase().includes(q) ||
          (m.senderRoleTitle || '').toLowerCase().includes(q) ||
          (m.attachment?.name || '').toLowerCase().includes(q) ||
          (m.linkedDoc?.docTitle || '').toLowerCase().includes(q) ||
          (m.linkedDoc?.docNumber || '').toLowerCase().includes(q)
        );
      });
  }, [activeConvoAllMessages, activeCategoryFilter, inChatSearchQuery]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConvo?.id, activeConvoAllMessages.length]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 130)}px`;
  }, [messageText]);

  const totalProjectUnread = useMemo(() => {
    if (!currentUser) return 0;
    return visibleConversations.reduce(
      (acc, c) => acc + getConversationUnreadCount(c, messages, currentUser.id),
      0
    );
  }, [visibleConversations, messages, currentUser]);

  // Process file upload
  const processFileAttachment = useCallback(
    async (file: File) => {
      setIsCompressingFile(true);
      try {
        const result = await compressAndEncodeAttachment(file);
        if (result.error) {
          showToast(result.error, 'error');
        } else if (result.attachment) {
          setPendingAttachment(result.attachment);
          showToast(`فایل «${result.attachment.name}» آماده ارسال شد.`, 'success');
        }
      } finally {
        setIsCompressingFile(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    },
    [showToast]
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFileAttachment(file);
    }
  };

  const handlePasteInComposer = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          e.preventDefault();
          const namedFile = new File(
            [blob],
            `site_capture_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jpg`,
            { type: blob.type || 'image/jpeg' }
          );
          processFileAttachment(namedFile);
          return;
        }
      }
    }
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      processFileAttachment(file);
    }
  };

  const handleDownloadAttachment = (att: MessageAttachment) => {
    if (!att.url) {
      showToast('فایل پیوست در حافظه محلی موجود نیست.', 'error');
      return;
    }
    try {
      const a = document.createElement('a');
      a.href = att.url;
      a.download = att.name || 'attachment';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      showToast('خطا در دانلود فایل پیوست.', 'error');
    }
  };

  // Send message with NotificationService dispatch to channel members
  const handleSendMessage = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (
      (!messageText.trim() && !pendingAttachment && !pendingLinkedDoc) ||
      !currentUser ||
      !activeConvo
    ) {
      return;
    }

    if (!canUserAccessConversation(activeConvo, currentUser, orgs)) {
      showToast('شما عضو این کانال نیستید.', 'error');
      return;
    }

    if (activeConvo.type === 'CROSS_ORG_DIRECT' && !currentUserIsLeader) {
      showToast(
        'ارسال پیام مستقیم بین‌سازمانی صرفاً در صلاحیت مدیر پروژه و سرپرست کارگاه است.',
        'error'
      );
      return;
    }

    const nowTs = Date.now();
    setNowTick(nowTs);
    const shamsiDate = formatShamsiDate(new Date(nowTs).toISOString());
    const timeStr = new Date(nowTs).toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    });

    const senderRole = getExactUserRoleTitle(currentUser);
    const senderOrgName =
      currentOrg?.name ||
      (currentUser.role === 'SYSTEM_ADMIN' ? 'مدیریت کل سامانه' : 'سازمان پروژه');
    const senderOrgType = currentOrg?.type || OrganizationType.EMPLOYER;

    const fallbackSummary = pendingAttachment
      ? `[پیوست: ${pendingAttachment.name}]`
      : pendingLinkedDoc
      ? `[ارجاع به ${pendingLinkedDoc.docType === 'LETTER' ? 'نامه' : 'صورت‌جلسه'} شماره ${pendingLinkedDoc.docNumber}]`
      : '';

    const finalContent = messageText.trim() || fallbackSummary;

    const newMsg: ProjectMessage = {
      id: `msg_${nowTs}_${Math.random().toString(36).substring(2, 7)}`,
      conversationId: activeConvo.id,
      projectId: String(selectedProjectId || '1'),
      senderId: currentUser.id,
      senderName: currentUser.fullName,
      senderRoleTitle: senderRole,
      senderOrgId: currentUser.orgId,
      senderOrgName,
      senderOrgType,
      content: finalContent,
      timestamp: `${shamsiDate} · ${timeStr}`,
      createdAt: nowTs,
      categoryTag: selectedCategoryTag,
      readBy: [currentUser.id],
      replyTo: replyToMsg
        ? {
            id: replyToMsg.id,
            senderName: replyToMsg.senderName,
            senderRoleTitle: replyToMsg.senderRoleTitle,
            senderOrgName: replyToMsg.senderOrgName,
            content: replyToMsg.content,
          }
        : undefined,
      attachment: pendingAttachment || undefined,
      linkedDoc: pendingLinkedDoc || undefined,
    };

    const updatedMsgs = [...messages, newMsg];
    const previewSnippet =
      selectedCategoryTag !== 'NORMAL'
        ? `[${MESSAGE_CATEGORY_META[selectedCategoryTag].shortLabel}] ${finalContent}`
        : finalContent;

    const updatedConvos = conversations.map((c) => {
      if (c.id !== activeConvo.id) return c;
      return {
        ...c,
        lastMessageText: `${currentUser.fullName}: ${previewSnippet}`,
        lastMessageTime: `${shamsiDate} · ${timeStr}`,
        updatedAt: nowTs,
        lastReadByUser: {
          ...(c.lastReadByUser || {}),
          [currentUser.id]: nowTs,
        },
      };
    });

    const savedOk = saveMessagingStore(updatedConvos, updatedMsgs, true);
    if (!savedOk) {
      showToast('حافظه مرورگر پر شده است؛ لطفاً پیوست‌های حجیم قدیمی را پاکسازی کنید.', 'error');
      return;
    }

    setMessages(updatedMsgs);
    setConversations(updatedConvos);
    setMessageText('');
    setReplyToMsg(null);
    setPendingAttachment(null);
    setPendingLinkedDoc(null);
    setSelectedCategoryTag('NORMAL');

    // Notify ONLY direct/private message peers (never send notifications for channels)
    try {
      if (
        (activeConvo.type === 'INTERNAL_DIRECT' ||
          activeConvo.type === 'CROSS_ORG_DIRECT') &&
        Array.isArray(activeConvo.participantIds)
      ) {
        const priorityLevel =
          selectedCategoryTag === 'URGENT'
            ? 'URGENT'
            : selectedCategoryTag === 'DIRECTIVE'
            ? 'HIGH'
            : 'NORMAL';
        const notifMsg = `پیام خصوصی جدید از ${currentUser.fullName}: ${finalContent.slice(0, 90)}`;

        activeConvo.participantIds
          .filter((pid) => pid !== currentUser.id)
          .forEach((targetUserId) => {
            const targetUser = users.find((u) => u.id === targetUserId);
            NotificationService.sendDocumentNotification({
              type: 'SYSTEM',
              module: 'COMMUNICATIONS_CHATS',
              item: {
                id: activeConvo.id,
                projectId: String(selectedProjectId || '1'),
                title: `پیام خصوصی از ${currentUser.fullName}`,
                conversationType: activeConvo.type,
              },
              actor: currentUser,
              targetUserId,
              targetOrgId: targetUser?.orgId,
              message: notifMsg,
              documentTitle: `پیام خصوصی از ${currentUser.fullName}${
                selectedCategoryTag !== 'NORMAL'
                  ? ` (${MESSAGE_CATEGORY_META[selectedCategoryTag].shortLabel})`
                  : ''
              }`,
              priority: priorityLevel,
            });
          });
      }
    } catch {
      // non-fatal notification error
    }
  };

  // Start or resume a Direct Message scoped strictly to the current project
  const handleStartDirectMessage = (targetUser: SystemUser) => {
    if (!currentUser) return;
    const pid = String(selectedProjectId || '1');
    const isSameOrg = targetUser.orgId === currentUser.orgId;
    const targetIsLeader = isSeniorSiteLeader(targetUser);

    if (!isSameOrg && (!currentUserIsLeader || !targetIsLeader)) {
      showToast(
        'مکاتبه مستقیم بین‌سازمانی فقط بین مدیران پروژه و سرپرستان کارگاه ارکان مجاز است.',
        'error'
      );
      return;
    }

    const existing = conversations.find(
      (c) =>
        String(c.projectId) === pid &&
        (c.type === 'INTERNAL_DIRECT' || c.type === 'CROSS_ORG_DIRECT') &&
        c.participantIds?.includes(currentUser.id) &&
        c.participantIds?.includes(targetUser.id)
    );

    if (existing) {
      setActiveConvoId(existing.id);
      setIsNewChatModalOpen(false);
      setMobileView('CHAT');
      return;
    }

    const targetOrg = orgs.find((o) => o.id === targetUser.orgId);
    const targetRole = getExactUserRoleTitle(targetUser);
    const currentRole = getExactUserRoleTitle(currentUser);
    const nowTs = Date.now();
    const shamsiDate = formatShamsiDate(new Date(nowTs).toISOString());

    const newConvo: ProjectConversation = {
      id: `dm_${pid}_${nowTs}_${Math.random().toString(36).substring(2, 6)}`,
      projectId: pid,
      type: isSameOrg ? 'INTERNAL_DIRECT' : 'CROSS_ORG_DIRECT',
      title: `${targetUser.fullName} (${targetRole})`,
      subtitle: isSameOrg
        ? `گفتگوی مستقیم درون‌سازمانی · ${targetOrg?.name || ''}`
        : `مکاتبه مستقیم بین‌سازمانی · ${targetOrg?.name || ''}`,
      orgId: isSameOrg ? currentUser.orgId : undefined,
      creatorOrgId: currentUser.orgId,
      creatorOrgType: currentOrg?.type,
      participantIds: [currentUser.id, targetUser.id],
      participantNames: [currentUser.fullName, targetUser.fullName],
      participantRoles: [currentRole, targetRole],
      participantOrgIds: [currentUser.orgId, targetUser.orgId],
      participantOrgNames: [
        currentOrg?.name || 'سازمان',
        targetOrg?.name || 'سازمان',
      ],
      participantOrgTypes: [
        currentOrg?.type || OrganizationType.EMPLOYER,
        targetOrg?.type || OrganizationType.CONTRACTOR,
      ],
      createdByUserId: currentUser.id,
      createdByName: currentUser.fullName,
      lastMessageText: 'گفتگوی مستقیم ایجاد شد',
      lastMessageTime: shamsiDate,
      lastReadByUser: { [currentUser.id]: nowTs },
      updatedAt: nowTs,
    };

    const updated = [newConvo, ...conversations];
    setConversations(updated);
    saveMessagingStore(updated, messages, true);
    setActiveConvoId(newConvo.id);
    setIsNewChatModalOpen(false);
    setMobileView('CHAT');
    showToast(`گفتگوی مستقیم با «${targetUser.fullName}» ایجاد شد.`, 'success');
  };

  // Toggle member selection in New Channel form
  const toggleNewChannelMemberId = (userId: string) => {
    if (userId === currentUser?.id) return; // Creator is always a member
    setSelectedNewChannelMemberIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const toggleWholeOrgInNewChannel = (orgMembers: SystemUser[]) => {
    const memberIds = orgMembers.map((u) => u.id);
    const allSelected = memberIds.every((id) => selectedNewChannelMemberIds.includes(id));
    if (allSelected) {
      setSelectedNewChannelMemberIds((prev) =>
        prev.filter((id) => id === currentUser?.id || !memberIds.includes(id))
      );
    } else {
      const merged = new Set([...selectedNewChannelMemberIds, ...memberIds]);
      if (currentUser) merged.add(currentUser.id);
      setSelectedNewChannelMemberIds(Array.from(merged));
    }
  };

  // Create a Channel with explicit member selection (Strictly by PM or Workshop Supervisor)
  const handleCreateTopicChannel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    if (!currentUserIsLeader) {
      showToast(
        'ایجاد کانال صرفاً در صلاحیت مدیر پروژه و سرپرست کارگاه هر سازمان است.',
        'error'
      );
      return;
    }
    if (!newChannelTitle.trim()) {
      showToast('لطفاً عنوان کانال را وارد نمایید.', 'error');
      return;
    }

    // Ensure creator is included and validate selected users against organizational scope
    const allowedIds = new Set(eligibleChannelCandidateUsers.map((u) => u.id));
    allowedIds.add(currentUser.id);

    const finalMemberIds = Array.from(
      new Set([
        currentUser.id,
        ...selectedNewChannelMemberIds.filter((id) => allowedIds.has(id)),
      ])
    );

    if (finalMemberIds.length === 0) {
      showToast('حداقل یک عضو برای ایجاد کانال باید انتخاب شود.', 'error');
      return;
    }

    const memberObjects = finalMemberIds
      .map((id) => users.find((u) => u.id === id))
      .filter((u): u is SystemUser => Boolean(u));

    const distinctOrgIds = Array.from(new Set(memberObjects.map((u) => u.orgId).filter(Boolean)));
    const hasCrossOrgMembers = distinctOrgIds.some((oid) => oid !== currentUser.orgId);

    // Enforce: only Employer leader can include members from other organizations
    if (hasCrossOrgMembers && !currentUserIsEmployerLeader) {
      showToast(
        'افزودن کاربران سایر سازمان‌ها به کانال صرفاً در صلاحیت مدیر پروژه و سرپرست کارگاه کارفرما است.',
        'error'
      );
      return;
    }

    const pid = String(selectedProjectId || '1');
    const nowTs = Date.now();
    const shamsiDate = formatShamsiDate(new Date(nowTs).toISOString());

    const newConvo: ProjectConversation = {
      id: `topic_${pid}_${nowTs}_${Math.random().toString(36).substring(2, 6)}`,
      projectId: pid,
      type: 'TOPIC_CHANNEL',
      title: newChannelTitle.trim(),
      subtitle:
        newChannelSubtitle.trim() ||
        `${hasCrossOrgMembers ? 'کانال مشترک بین‌سازمانی' : `کانال درون‌سازمانی ${currentOrg?.name || ''}`} · مدیر کانال: ${currentUser.fullName}`,
      topicTag: newChannelTopicTag.trim() || 'فنی و اجرایی',
      orgId: currentUser.orgId,
      creatorOrgId: currentUser.orgId,
      creatorOrgType: currentOrg?.type || OrganizationType.EMPLOYER,
      isCrossOrgChannel: hasCrossOrgMembers,
      participantIds: finalMemberIds,
      participantNames: memberObjects.map((u) => u.fullName),
      participantRoles: memberObjects.map((u) => getExactUserRoleTitle(u)),
      participantOrgIds: distinctOrgIds,
      createdByUserId: currentUser.id,
      createdByName: `${currentUser.fullName} (${getExactUserRoleTitle(currentUser)})`,
      lastMessageText: `کانال «${newChannelTitle.trim()}» با ${finalMemberIds.length} عضو ایجاد شد.`,
      lastMessageTime: shamsiDate,
      lastReadByUser: { [currentUser.id]: nowTs },
      updatedAt: nowTs,
      pinned: false,
    };

    const updated = [newConvo, ...conversations];
    setConversations(updated);
    saveMessagingStore(updated, messages, true);
    setActiveConvoId(newConvo.id);
    setNewChannelTitle('');
    setNewChannelSubtitle('');
    setIsNewChatModalOpen(false);
    setMobileView('CHAT');
    showToast(
      `کانال «${newConvo.title}» با ${finalMemberIds.length} عضو انتخاب‌شده ایجاد گردید.`,
      'success'
    );
  };

  // Open Channel Members Modal (View for members, Edit for Channel Manager)
  const handleOpenMembersModal = () => {
    if (!activeConvo) return;
    setEditingChannelMemberIds(
      Array.isArray(activeConvo.participantIds) ? [...activeConvo.participantIds] : []
    );
    setEditMemberSearch('');
    setIsMembersModalOpen(true);
  };

  // Save updated member list by Channel Manager
  const handleSaveChannelMembers = () => {
    if (!activeConvo || !currentUser || !activeConvoIsManager) return;

    const allowedIds = new Set(eligibleChannelCandidateUsers.map((u) => u.id));
    allowedIds.add(currentUser.id);
    if (activeConvo.createdByUserId) allowedIds.add(activeConvo.createdByUserId);

    const finalMemberIds = Array.from(
      new Set([
        activeConvo.createdByUserId || currentUser.id,
        ...editingChannelMemberIds.filter((id) => allowedIds.has(id)),
      ])
    );

    const memberObjects = finalMemberIds
      .map((id) => users.find((u) => u.id === id))
      .filter((u): u is SystemUser => Boolean(u));

    const distinctOrgIds = Array.from(new Set(memberObjects.map((u) => u.orgId).filter(Boolean)));
    const hasCrossOrgMembers = distinctOrgIds.some(
      (oid) => oid !== (activeConvo.creatorOrgId || activeConvo.orgId || currentUser.orgId)
    );

    const updatedConvos = conversations.map((c) => {
      if (c.id !== activeConvo.id) return c;
      return {
        ...c,
        isCrossOrgChannel: hasCrossOrgMembers,
        participantIds: finalMemberIds,
        participantNames: memberObjects.map((u) => u.fullName),
        participantRoles: memberObjects.map((u) => getExactUserRoleTitle(u)),
        participantOrgIds: distinctOrgIds,
        updatedAt: Date.now(),
      };
    });

    setConversations(updatedConvos);
    saveMessagingStore(updatedConvos, messages, true);
    setIsMembersModalOpen(false);
    showToast(`لیست اعضای کانال (${finalMemberIds.length} نفر) بروزرسانی شد.`, 'success');
  };

  // Toggle Pin on a Message
  const handleTogglePinMessage = (msg: ProjectMessage) => {
    if (msg.isDeleted) return;
    const nextPinned = !msg.isPinned;
    const updatedMsgs = messages.map((m) =>
      m.id === msg.id ? { ...m, isPinned: nextPinned } : m
    );
    setMessages(updatedMsgs);
    saveMessagingStore(conversations, updatedMsgs, true);
    showToast(
      nextPinned ? 'پیام در نوار سنجاق‌شده‌های کانال ثبت شد.' : 'پیام از حالت سنجاق خارج شد.',
      'info'
    );
  };

  // Copy Message Text
  const handleCopyMessageText = (msg: ProjectMessage) => {
    if (!msg.content || msg.isDeleted) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(msg.content).then(() => {
        showToast('متن پیام در حافظه کپی شد.', 'success');
      });
    }
  };

  // Jump to referenced reply message
  const scrollToMessageById = (msgId: string) => {
    const el = document.getElementById(`chat-msg-${msgId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(msgId);
      setTimeout(() => setHighlightedMsgId(null), 2600);
    } else {
      showToast('پیام مرجع در فیلتر فعلی یافت نشد.', 'info');
    }
  };

  // Permissions:
  // 1. Delete Channel: ONLY the creator manager of that channel (`createdByUserId === currentUser.id`)
  const canDeleteConversation = (convo?: ProjectConversation | null): boolean => {
    if (!convo || !currentUser) return false;
    if (convo.type === 'GENERAL_CHANNEL' || convo.type === 'INTERNAL_ORG_CHANNEL') {
      return false;
    }
    return isChannelManagerForConversation(convo, currentUser, orgs);
  };

  // 2. Clear All Channel Messages: ONLY the manager of that channel
  const canClearConversationHistory = (convo?: ProjectConversation | null): boolean => {
    if (!convo || !currentUser) return false;
    return isChannelManagerForConversation(convo, currentUser, orgs);
  };

  const requestDeleteConversation = (convo: ProjectConversation, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!canDeleteConversation(convo)) {
      showToast('حذف کانال صرفاً در اختیار مدیر ایجادکننده همان کانال است.', 'error');
      return;
    }
    const display = getConversationDisplayForViewer(convo, currentUser, users, orgs);
    setDeleteConfirmModal({
      isOpen: true,
      mode: 'DELETE_CONVO',
      targetId: convo.id,
      title: 'حذف کامل کانال / گفتگو توسط مدیر ایجادکننده',
      description: `آیا از حذف کامل «${display.title}» و کلیه سوابق پیام‌های داخل آن اطمینان دارید؟`,
      warning: 'این عملیات فقط توسط مدیر ایجادکننده مجاز بوده و غیرقابل بازگشت است.',
    });
  };

  const requestClearConversationMessages = (convo: ProjectConversation, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!canClearConversationHistory(convo)) {
      showToast('پاکسازی کل چت‌های کانال صرفاً در اختیار مدیر کانال است.', 'error');
      return;
    }
    const display = getConversationDisplayForViewer(convo, currentUser, users, orgs);
    setDeleteConfirmModal({
      isOpen: true,
      mode: 'CLEAR_MESSAGES',
      targetId: convo.id,
      title: 'پاکسازی تمام چت‌های کانال توسط مدیر کانال',
      description: `آیا از پاکسازی تمامی پیام‌های موجود در «${display.title}» اطمینان دارید؟`,
      warning: 'کانال و اعضای آن حفظ می‌شوند اما تمام پیام‌های فعلی کانال پاک خواهند شد.',
    });
  };

  const requestSoftDeleteMessage = (msg: ProjectMessage, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const perm = evaluateMessageDeletePermission(msg, activeConvo, currentUser, orgs, Date.now());
    if (!perm.canDelete) {
      if (perm.expiredForSender) {
        showToast(
          'مهلت ۱۵ دقیقه‌ای حذف پیام به پایان رسیده است؛ پس از ۱۵ دقیقه فقط مدیر کانال امکان پاکسازی دارد.',
          'error'
        );
      } else {
        showToast('شما مجوز حذف این پیام را ندارید.', 'error');
      }
      return;
    }

    setDeleteConfirmModal({
      isOpen: true,
      mode: 'DELETE_MESSAGE',
      targetId: msg.id,
      title: perm.isChannelManagerOverride
        ? 'حذف پیام توسط مدیر کانال'
        : `حذف پیام شخصی (${perm.remainingMinutesLabel})`,
      description: 'آیا از حذف محتوای این پیام و فایل پیوست آن اطمینان دارید؟',
      warning:
        'طبق استاندارد مستندسازی کارگاهی، زمان حذف و نام حذف‌کننده به‌صورت اثر ممیزی جایگزین متن پیام خواهد شد.',
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteConfirmModal || !currentUser) return;
    const { mode, targetId } = deleteConfirmModal;
    const pid = String(selectedProjectId || '1');

    if (mode === 'DELETE_CONVO') {
      const targetConvo = conversations.find((c) => c.id === targetId);
      if (!canDeleteConversation(targetConvo)) {
        showToast('فقط مدیر ایجادکننده کانال مجاز به حذف کانال است.', 'error');
        setDeleteConfirmModal(null);
        return;
      }

      const updatedConvos = conversations.filter((c) => c.id !== targetId);
      const updatedMsgs = messages.filter((m) => m.conversationId !== targetId);
      setConversations(updatedConvos);
      setMessages(updatedMsgs);
      saveMessagingStore(updatedConvos, updatedMsgs, true);

      if (activeConvoId === targetId) {
        const fallbackGeneral =
          updatedConvos.find((c) => String(c.projectId) === pid && c.type === 'GENERAL_CHANNEL')
            ?.id || `general_${pid}`;
        setActiveConvoId(fallbackGeneral);
      }
      showToast('کانال با موفقیت حذف شد.', 'success');
    } else if (mode === 'CLEAR_MESSAGES') {
      const targetConvo = conversations.find((c) => c.id === targetId);
      if (!canClearConversationHistory(targetConvo)) {
        showToast('فقط مدیر کانال مجاز به پاکسازی تمام چت‌های کانال است.', 'error');
        setDeleteConfirmModal(null);
        return;
      }

      const updatedMsgs = messages.filter((m) => m.conversationId !== targetId);
      const updatedConvos = conversations.map((c) =>
        c.id === targetId
          ? {
              ...c,
              lastMessageText: `کلیه چت‌های کانال توسط مدیر کانال (${currentUser.fullName}) پاکسازی شد`,
              lastMessageTime: formatShamsiDate(new Date().toISOString()),
              updatedAt: Date.now(),
            }
          : c
      );
      setMessages(updatedMsgs);
      setConversations(updatedConvos);
      saveMessagingStore(updatedConvos, updatedMsgs, true);
      setReplyToMsg(null);
      showToast('تمامی چت‌های کانال توسط مدیر کانال پاکسازی شد.', 'success');
    } else if (mode === 'DELETE_MESSAGE') {
      const targetMsg = messages.find((m) => m.id === targetId);
      if (!targetMsg) {
        setDeleteConfirmModal(null);
        return;
      }
      const perm = evaluateMessageDeletePermission(
        targetMsg,
        activeConvo,
        currentUser,
        orgs,
        Date.now()
      );
      if (!perm.canDelete) {
        showToast(
          'مهلت ۱۵ دقیقه‌ای حذف پیام به پایان رسیده است و پیام دیگر قابل حذف نیست.',
          'error'
        );
        setDeleteConfirmModal(null);
        return;
      }

      const actorRole = getExactUserRoleTitle(currentUser);
      const nowTs = Date.now();
      const updatedMsgs = messages.map((m) => {
        if (m.id !== targetId) return m;
        return {
          ...m,
          content: perm.isChannelManagerOverride
            ? `این پیام توسط مدیر کانال (${currentUser.fullName} - ${actorRole}) حذف گردید.`
            : `این پیام توسط فرستنده (${currentUser.fullName}) در بازه مجاز ۱۵ دقیقه‌ای حذف گردید.`,
          attachment: undefined,
          linkedDoc: undefined,
          isPinned: false,
          isDeleted: true,
          deletedAt: nowTs,
          deletedByName: currentUser.fullName,
          deletedByRole: actorRole,
        };
      });

      const remainingInConvo = updatedMsgs
        .filter((m) => m.conversationId === targetMsg.conversationId)
        .sort((a, b) => a.createdAt - b.createdAt);
      const lastMsg = remainingInConvo[remainingInConvo.length - 1];
      const updatedConvos = conversations.map((c) => {
        if (c.id !== targetMsg.conversationId) return c;
        return {
          ...c,
          lastMessageText: lastMsg
            ? lastMsg.isDeleted
              ? 'پیام حذف شده'
              : `${lastMsg.senderName}: ${lastMsg.content}`
            : 'بدون پیام',
        };
      });

      setMessages(updatedMsgs);
      setConversations(updatedConvos);
      saveMessagingStore(updatedConvos, updatedMsgs, true);
      if (replyToMsg?.id === targetId) setReplyToMsg(null);
      showToast('پیام با موفقیت حذف شد.', 'success');
    }

    setDeleteConfirmModal(null);
  };

  // Export & Print Official A4 Channel Transcript
  const handlePrintTranscript = () => {
    if (!activeConvo) return;
    const display = getConversationDisplayForViewer(activeConvo, currentUser, users, orgs);
    const projectTitle = currentProject?.title || 'پروژه عمرانی';
    const contractNum = (currentProject as any)?.contractNumber || '---';
    const employerName = currentProject?.employerName || (currentProject as any)?.employer || 'کارفرما';
    const consultantName = (currentProject as any)?.consultantName || (currentProject as any)?.consultant || 'مشاور';
    const contractorName = currentProject?.contractorName || (currentProject as any)?.contractor || 'پیمانکار';
    const printDate = formatShamsiDate(new Date().toISOString());

    const portalCss = `
      @page { size: A4 portrait; margin: 12mm; }
      @media print {
        body * { visibility: hidden; }
        #hamyar-official-print-root, #hamyar-official-print-root * { visibility: visible; }
        #hamyar-official-print-root { position: absolute; inset: 0; width: 100%; }
      }
      .transcript-sheet {
        font-family: Tahoma, Vazirmatn, Arial, sans-serif;
        direction: rtl;
        color: #0f172a;
        background: #ffffff;
        border: 2px solid #0f172a;
        padding: 14px 18px;
      }
      .transcript-header {
        border-bottom: 2px solid #0f172a;
        padding-bottom: 10px;
        margin-bottom: 12px;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .transcript-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 11px;
      }
      .transcript-table th, .transcript-table td {
        border: 1px solid #334155;
        padding: 6px 8px;
        text-align: right;
        vertical-align: top;
      }
      .transcript-table th {
        background: #f1f5f9;
        font-weight: bold;
      }
    `;

    const rowsHtml =
      activeMessages.length === 0
        ? `<tr><td colspan="5" style="text-align:center;padding:18px;">هیچ پیامی در این گفتگو ثبت نشده است.</td></tr>`
        : activeMessages
            .map((m, idx) => {
              const catLabel = MESSAGE_CATEGORY_META[m.categoryTag || 'NORMAL']?.shortLabel || 'عادی';
              const refStr = m.linkedDoc
                ? `<div style="font-size:10px;color:#1e40af;margin-top:3px;">ارجاع: ${m.linkedDoc.docType === 'LETTER' ? 'نامه' : 'صورت‌جلسه'} شماره ${m.linkedDoc.docNumber} (${m.linkedDoc.docTitle})</div>`
                : '';
              const attStr = m.attachment
                ? `<div style="font-size:10px;color:#047857;margin-top:3px;">پیوست: ${m.attachment.name}</div>`
                : '';
              return `
                <tr>
                  <td style="width:36px;text-align:center;">${idx + 1}</td>
                  <td style="width:115px;font-family:monospace;">${m.timestamp}</td>
                  <td style="width:170px;">
                    <div style="font-weight:bold;">${m.senderName}</div>
                    <div style="font-size:10px;color:#475569;">${m.senderRoleTitle} · ${m.senderOrgName}</div>
                  </td>
                  <td style="width:85px;text-align:center;font-weight:bold;">${catLabel}</td>
                  <td>
                    <div style="white-space:pre-wrap;line-height:1.6;">${m.content}</div>
                    ${refStr}
                    ${attStr}
                  </td>
                </tr>
              `;
            })
            .join('');

    const bodyHtml = `
      <div class="transcript-sheet" dir="rtl">
        <div style="text-align:center;font-weight:bold;font-size:12px;margin-bottom:4px;">بسمه تعالی</div>
        <div class="transcript-header">
          <div>
            <div style="font-size:15px;font-weight:900;">گزارش رسمی سوابق مکاتبات پیام‌رسان کارگاهی</div>
            <div style="font-size:11px;margin-top:4px;">پروژه: <strong>${projectTitle}</strong> | شماره پیمان: <strong>${contractNum}</strong></div>
            <div style="font-size:10px;color:#334155;margin-top:2px;">کارفرما: ${employerName} | مشاور: ${consultantName} | پیمانکار: ${contractorName}</div>
          </div>
          <div style="text-align:left;font-size:11px;">
            <div>تاریخ استخراج: <strong>${printDate}</strong></div>
            <div>تعداد پیام‌ها: <strong>${activeMessages.length} رکورد</strong></div>
          </div>
        </div>
        <div style="background:#f8fafc;border:1px solid #cbd5e1;padding:8px 12px;margin-bottom:12px;font-size:11px;">
          <div><strong>عنوان کانال / گفتگو:</strong> ${display.title} | <strong>مدیر کانال:</strong> ${activeConvo.createdByName || 'مدیریت پروژه'}</div>
          <div style="color:#475569;margin-top:2px;"><strong>شرح:</strong> ${display.subtitle}</div>
        </div>
        <table class="transcript-table">
          <thead>
            <tr>
              <th>ردیف</th>
              <th>تاریخ و ساعت</th>
              <th>فرستنده و جایگاه سازمانی</th>
              <th>طبقه‌بندی</th>
              <th>شرح پیام، ارجاعات و پیوست‌ها</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;

    triggerSynchronousNativePrint({
      title: `گزارش_گفتگوی_کارگاهی_${display.title}`,
      portalCss,
      bodyHtml,
    });
  };

  // Directory of colleagues for Direct Messages
  const internalColleagues = useMemo(() => {
    if (!currentUser) return [];
    const pid = String(selectedProjectId || '1');
    return users.filter(
      (u) =>
        u.isActive !== false &&
        u.id !== currentUser.id &&
        u.orgId === currentUser.orgId &&
        isUserInProject(u, pid)
    );
  }, [users, currentUser, selectedProjectId]);

  const crossOrgManagers = useMemo(() => {
    if (!currentUser) return [];
    const pid = String(selectedProjectId || '1');
    return users.filter(
      (u) =>
        u.isActive !== false &&
        u.id !== currentUser.id &&
        u.orgId !== currentUser.orgId &&
        u.role !== 'SYSTEM_ADMIN' &&
        isSeniorSiteLeader(u) &&
        isUserInProject(u, pid)
    );
  }, [users, currentUser, selectedProjectId]);

  // Project letters and meetings for Document Reference Linking Modal
  const projectLetters = useMemo(() => {
    const pid = String(selectedProjectId || '1');
    const q = docSearchQuery.trim().toLowerCase();
    return letters
      .filter((l) => String(l.projectId) === pid)
      .filter((l) => {
        if (!q) return true;
        return (
          (l.subject || '').toLowerCase().includes(q) ||
          (l.letterNumber || '').toLowerCase().includes(q) ||
          (l.senderOrgName || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [letters, selectedProjectId, docSearchQuery]);

  const projectMeetings = useMemo(() => {
    const pid = String(selectedProjectId || '1');
    const q = docSearchQuery.trim().toLowerCase();
    return meetings
      .filter((m) => String(m.projectId) === pid)
      .filter((m) => {
        if (!q) return true;
        return (
          (m.title || '').toLowerCase().includes(q) ||
          (m.minuteNumber || '').toLowerCase().includes(q) ||
          (m.location || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [meetings, selectedProjectId, docSearchQuery]);

  const getOrgBadgeStyle = (type?: OrganizationType) => {
    switch (type) {
      case OrganizationType.EMPLOYER:
        return 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70';
      case OrganizationType.CONSULTANT:
        return 'bg-blue-50 text-blue-900 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70';
      case OrganizationType.CONTRACTOR:
        return 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70';
      default:
        return 'bg-stone-100 text-stone-700 border-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700';
    }
  };

  const getOrgTypeLabel = (type?: OrganizationType) => {
    switch (type) {
      case OrganizationType.EMPLOYER:
        return 'کارفرما';
      case OrganizationType.CONSULTANT:
        return 'مشاور';
      case OrganizationType.CONTRACTOR:
        return 'پیمانکار';
      default:
        return 'ستاد / مدیریت';
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const getDatePartFromTimestamp = (timestampStr: string, createdAt: number): string => {
    if (timestampStr && timestampStr.includes('/')) {
      return timestampStr.split(/[·•\s]+/)[0].trim();
    }
    return formatShamsiDate(new Date(createdAt || Date.now()).toISOString());
  };

  const quickReplyPresets = [
    { label: 'تایید دستور کار', text: 'موارد ابلاغی بررسی و جهت اجرا در جبهه کاری تایید گردید.', tag: 'DIRECTIVE' as MessageCategoryTag },
    { label: 'اعلام آمادگی بازرسی (RFI)', text: 'مقطع کاری آماده بازدید و کنترل مهندس ناظر مقیم می‌باشد.', tag: 'TECHNICAL' as MessageCategoryTag },
    { label: 'هشدار ایمنی کارگاه (HSE)', text: 'لطفاً نسبت به رعایت الزامات ایمنی و ایمن‌سازی محل عملیات پیش از ادامه کار اقدام فوری به عمل آید.', tag: 'HSE' as MessageCategoryTag },
    { label: 'پیگیری تامین مصالح', text: 'لطفاً وضعیت ارسال و تخلیه محموله مصالح درخواستی کارگاه را اعلام فرمایید.', tag: 'PROCUREMENT' as MessageCategoryTag },
  ];

  return (
    <div className="space-y-4 select-none" dir="rtl">
      {/* Top Governance & Project Context Bar */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-stone-900 dark:bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0 border border-stone-800 dark:border-amber-500/30">
            <ShieldCheck size={22} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400 font-bold">
              <span className="text-stone-900 dark:text-stone-100 font-black text-sm">
                پیام‌رسان مهندسی و هماهنگی کارگاه
              </span>
              <span aria-hidden="true">·</span>
              <span>پروژه: {currentProject?.title || 'پروژه فعال'}</span>
              {totalProjectUnread > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-700 dark:text-amber-400 font-black tabular-nums">
                    {totalProjectUnread} پیام خوانده‌نشده
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-stone-600 dark:text-stone-400 mt-1 leading-relaxed">
              ایجاد کانال صرفاً توسط <span className="font-black text-stone-900 dark:text-stone-200">مدیر پروژه و سرپرست کارگاه</span> مجاز است. کانال‌های درون‌سازمانی فقط برای اعضای همان کانال قابل مشاهده بوده و حذف پیام شخصی حداکثر تا <span className="font-black text-amber-700 dark:text-amber-400">۱۵ دقیقه پس از ارسال</span> امکان‌پذیر است.
            </p>
          </div>
        </div>

        {/* Logged-in User Identity & New Conversation / Channel CTA */}
        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-stone-100 dark:border-stone-800">
          {currentUser && (
            <div className="flex items-center gap-2.5 text-right">
              <div className="w-9 h-9 rounded-xl bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 flex items-center justify-center font-black text-stone-700 dark:text-stone-200 text-xs">
                {currentUser.fullName.substring(0, 2)}
              </div>
              <div>
                <div className="text-xs font-black text-stone-900 dark:text-stone-100">
                  {currentUser.fullName}
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 font-bold">
                  {getExactUserRoleTitle(currentUser)} · {currentOrg?.name || 'مدیریت سامانه'}
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            {currentUserIsLeader && (
              <button
                type="button"
                onClick={() => {
                  initializeNewChannelMembers();
                  setNewChatModalTab('TOPIC_CHANNEL');
                  setIsNewChatModalOpen(true);
                }}
                className="px-3.5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
              >
                <FolderKanban size={15} />
                <span>ایجاد کانال جدید</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setNewChatModalTab('DIRECT');
                setIsNewChatModalOpen(true);
              }}
              className="px-3.5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-stone-800 dark:hover:bg-stone-700 text-white text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
            >
              <Plus size={15} />
              <span>گفتگوی مستقیم</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Right Column (RTL): Conversations Directory Sidebar */}
        <div
          className={`lg:col-span-4 bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 flex flex-col h-[680px] overflow-hidden ${
            mobileView === 'CHAT' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Sidebar Header & Segmented Filter Tabs */}
          <div className="p-4 border-b border-stone-200 dark:border-stone-800 space-y-3 bg-stone-50/60 dark:bg-stone-900/80">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-stone-900 dark:text-stone-100 text-sm flex items-center gap-2">
                <MessageSquare size={17} className="text-amber-600" />
                <span>فهرست کانال‌ها و گفتگوهای شما</span>
                <span className="text-xs text-stone-400 font-mono tabular-nums">
                  ({visibleConversations.length})
                </span>
              </h3>
              {currentUserIsLeader && (
                <button
                  type="button"
                  onClick={() => {
                    initializeNewChannelMembers();
                    setNewChatModalTab('TOPIC_CHANNEL');
                    setIsNewChatModalOpen(true);
                  }}
                  className="text-[11px] font-black text-amber-700 dark:text-amber-400 hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  title="ایجاد کانال و افزودن اعضا"
                >
                  <UserPlus size={13} />
                  <span>+ کانال جدید</span>
                </button>
              )}
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search
                size={15}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جستجوی نام کانال، همکار یا موضوع..."
                className="w-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl pr-9 pl-7 py-2 text-xs font-bold text-stone-800 dark:text-stone-100 placeholder:text-stone-400 outline-none focus:border-amber-500 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Segmented Filter Control */}
            <div className="grid grid-cols-4 gap-1 bg-stone-200/70 dark:bg-stone-800 p-1 rounded-xl">
              {[
                { id: 'ALL', label: 'همه' },
                { id: 'CHANNELS', label: 'کانال‌ها' },
                { id: 'INTERNAL', label: 'درون‌سازمانی' },
                { id: 'CROSS_ORG', label: 'بین‌سازمانی' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTabFilter(tab.id as any)}
                  className={`py-1.5 rounded-lg text-[11px] font-black transition-all cursor-pointer whitespace-nowrap ${
                    activeTabFilter === tab.id
                      ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-amber-400 shadow-2xs'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Conversations List */}
          <div className="flex-1 overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800/70">
            {visibleConversations.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <MessageSquare size={28} className="mx-auto text-stone-300 dark:text-stone-600" />
                <p className="text-xs font-bold text-stone-500 dark:text-stone-400">
                  کانال یا گفتگویی که عضو آن باشید در این فیلتر یافت نشد.
                </p>
              </div>
            ) : (
              visibleConversations.map((convo) => {
                const isActive = activeConvo?.id === convo.id;
                const display = getConversationDisplayForViewer(convo, currentUser, users, orgs);
                const unreadCount = getConversationUnreadCount(convo, messages, currentUser?.id);
                const allowDelete = canDeleteConversation(convo);
                const isMyManagedChannel = isChannelManagerForConversation(convo, currentUser, orgs);
                const memberCount = Array.isArray(convo.participantIds)
                  ? convo.participantIds.length
                  : 0;

                return (
                  <div
                    key={convo.id}
                    onClick={() => {
                      setActiveConvoId(convo.id);
                      setMobileView('CHAT');
                    }}
                    className={`w-full text-right p-3.5 transition-colors flex items-start gap-3 cursor-pointer group ${
                      isActive
                        ? 'bg-amber-50/80 dark:bg-amber-950/30'
                        : 'hover:bg-stone-50 dark:hover:bg-stone-800/50'
                    }`}
                  >
                    {/* Channel / Contact Icon */}
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 font-black text-xs border ${
                        convo.type === 'GENERAL_CHANNEL'
                          ? 'bg-stone-900 text-amber-400 border-stone-800'
                          : convo.type === 'TOPIC_CHANNEL'
                          ? convo.isCrossOrgChannel
                            ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                            : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800'
                          : convo.type === 'INTERNAL_ORG_CHANNEL'
                          ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800'
                          : convo.type === 'CROSS_ORG_DIRECT'
                          ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                          : 'bg-stone-100 text-stone-700 border-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700'
                      }`}
                    >
                      {convo.type === 'GENERAL_CHANNEL' ? (
                        <Globe size={18} />
                      ) : convo.type === 'TOPIC_CHANNEL' ? (
                        <Hash size={17} />
                      ) : convo.type === 'INTERNAL_ORG_CHANNEL' ? (
                        <Building2 size={17} />
                      ) : convo.type === 'CROSS_ORG_DIRECT' ? (
                        <ShieldCheck size={17} />
                      ) : (
                        <UserCheck size={17} />
                      )}
                    </div>

                    {/* Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h4
                          className={`text-xs truncate ${
                            isActive || unreadCount > 0
                              ? 'font-black text-stone-950 dark:text-white'
                              : 'font-bold text-stone-800 dark:text-stone-200'
                          }`}
                        >
                          {display.title}
                        </h4>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {unreadCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-600 text-white text-[10px] font-black tabular-nums">
                              {unreadCount}
                            </span>
                          )}
                          {allowDelete && (
                            <button
                              type="button"
                              onClick={(e) => requestDeleteConversation(convo, e)}
                              className="opacity-0 group-hover:opacity-100 p-1 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-all cursor-pointer"
                              title="حذف کانال (ویژه مدیر ایجادکننده)"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-stone-500 dark:text-stone-400 font-semibold mt-0.5 truncate">
                        <span>
                          {convo.type === 'GENERAL_CHANNEL'
                            ? 'کانال عمومی کارگاه'
                            : convo.type === 'TOPIC_CHANNEL'
                            ? convo.isCrossOrgChannel
                              ? 'کانال مشترک بین‌سازمانی (کارفرما)'
                              : 'کانال تخصصی درون‌سازمانی'
                            : convo.type === 'INTERNAL_ORG_CHANNEL'
                            ? 'کانال رسمی درون‌سازمانی'
                            : convo.type === 'CROSS_ORG_DIRECT'
                            ? 'مکاتبه مستقیم بین‌سازمانی'
                            : 'گفتگوی مستقیم داخلی'}
                        </span>
                        {memberCount > 0 && !convo.type.includes('DIRECT') && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{memberCount} عضو</span>
                          </>
                        )}
                        {isMyManagedChannel && !convo.type.includes('DIRECT') && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 dark:text-amber-400 font-black">
                              مدیر کانال
                            </span>
                          </>
                        )}
                      </div>

                      {convo.lastMessageText && (
                        <p
                          className={`text-[11px] truncate mt-1 ${
                            unreadCount > 0
                              ? 'font-black text-stone-900 dark:text-stone-100'
                              : 'font-medium text-stone-500 dark:text-stone-400'
                          }`}
                        >
                          {convo.lastMessageText}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Left Column (RTL): Active Chat Window */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={handleDropFile}
          className={`lg:col-span-8 bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 flex flex-col h-[680px] overflow-hidden relative ${
            mobileView === 'LIST' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {isDraggingOver && (
            <div className="absolute inset-0 z-30 bg-amber-500/15 dark:bg-amber-500/20 backdrop-blur-xs border-2 border-dashed border-amber-600 rounded-2xl flex flex-col items-center justify-center gap-2 pointer-events-none">
              <Paperclip size={34} className="text-amber-700 dark:text-amber-300" />
              <span className="text-sm font-black text-amber-950 dark:text-amber-100">
                فایل یا تصویر کارگاهی را برای پیوست رها کنید
              </span>
            </div>
          )}

          {activeConvo ? (
            <>
              {/* Chat Header */}
              <div className="px-4 py-3 border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-900 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setMobileView('LIST')}
                      className="lg:hidden p-2 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 cursor-pointer shrink-0"
                      title="بازگشت به لیست گفتگوها"
                    >
                      <ArrowRight size={16} />
                    </button>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-black text-stone-900 dark:text-stone-100 text-sm truncate">
                          {activeConvoDisplay.title}
                        </h3>
                        {activeConvoIsManager && !activeConvo.type.includes('DIRECT') && (
                          <span className="text-[10px] font-black text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/70 px-2 py-0.5 rounded-md border border-amber-300 dark:border-amber-800">
                            شما مدیر این کانال هستید
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-bold text-stone-500 dark:text-stone-400 truncate mt-0.5">
                        {activeConvoDisplay.subtitle}
                        {activeConvo.createdByName && !activeConvo.type.includes('DIRECT')
                          ? ` · ایجادکننده: ${activeConvo.createdByName}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  {/* Header Utility Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* View / Manage Channel Members Button */}
                    {!activeConvo.type.includes('DIRECT') && (
                      <button
                        type="button"
                        onClick={handleOpenMembersModal}
                        className="px-2.5 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 text-[11px] font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        title={
                          activeConvoIsManager
                            ? 'مشاهده و مدیریت اعضای کانال (افزودن یا حذف عضو)'
                            : 'مشاهده فهرست اعضای حاضر در کانال'
                        }
                      >
                        <Users size={14} className="text-amber-600" />
                        <span className="tabular-nums">
                          اعضا ({activeConvoMemberObjects.length})
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setIsInChatSearchOpen((prev) => !prev);
                        if (isInChatSearchOpen) setInChatSearchQuery('');
                      }}
                      className={`p-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        isInChatSearchOpen
                          ? 'bg-amber-100 border-amber-300 text-amber-900 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-300'
                          : 'bg-white dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100'
                      }`}
                      title="جستجو در متن پیام‌های این گفتگو"
                    >
                      <Search size={15} />
                    </button>

                    <button
                      type="button"
                      onClick={handlePrintTranscript}
                      className="px-2.5 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 text-[11px] font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      title="چاپ و استخراج گزارش رسمی سوابق گفتگو (A4)"
                    >
                      <Printer size={14} />
                      <span className="hidden sm:inline">چاپ سوابق (A4)</span>
                    </button>

                    {/* Clear All Channel Messages — strictly ONLY for Channel Manager */}
                    {canClearConversationHistory(activeConvo) &&
                      activeConvoAllMessages.length > 0 && (
                        <button
                          type="button"
                          onClick={(e) => requestClearConversationMessages(activeConvo, e)}
                          className="px-2.5 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:text-amber-700 hover:border-amber-300 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                          title="پاکسازی تمام چت‌های کانال (ویژه مدیر کانال)"
                        >
                          <Trash2 size={13} />
                          <span className="hidden md:inline">پاکسازی چت‌ها</span>
                        </button>
                      )}

                    {/* Delete Channel — strictly ONLY for Creator Manager */}
                    {canDeleteConversation(activeConvo) && (
                      <button
                        type="button"
                        onClick={(e) => requestDeleteConversation(activeConvo, e)}
                        className="px-2.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white text-[11px] font-black flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                        title="حذف کامل کانال (ویژه مدیر ایجادکننده)"
                      >
                        <Trash2 size={13} />
                        <span className="hidden md:inline">حذف کانال</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Category Filter Strip + In-Chat Search Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-stone-200/60 dark:border-stone-800">
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    <span className="text-[10px] font-bold text-stone-400 ml-1 whitespace-nowrap">
                      فیلتر موضوعی:
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveCategoryFilter('ALL')}
                      className={`px-2 py-1 rounded-lg text-[10px] font-black transition-colors cursor-pointer whitespace-nowrap ${
                        activeCategoryFilter === 'ALL'
                          ? 'bg-stone-900 text-white dark:bg-amber-500 dark:text-stone-950'
                          : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200'
                      }`}
                    >
                      همه ({activeConvoAllMessages.length})
                    </button>
                    {(Object.keys(MESSAGE_CATEGORY_META) as MessageCategoryTag[])
                      .filter((k) => k !== 'NORMAL')
                      .map((catKey) => {
                        const count = activeConvoAllMessages.filter(
                          (m) => m.categoryTag === catKey
                        ).length;
                        return (
                          <button
                            key={catKey}
                            type="button"
                            onClick={() =>
                              setActiveCategoryFilter((prev) =>
                                prev === catKey ? 'ALL' : catKey
                              )
                            }
                            className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                              activeCategoryFilter === catKey
                                ? 'bg-stone-900 text-white dark:bg-amber-500 dark:text-stone-950'
                                : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200'
                            }`}
                          >
                            {MESSAGE_CATEGORY_META[catKey].shortLabel}
                            {count > 0 ? ` (${count})` : ''}
                          </button>
                        );
                      })}
                  </div>

                  {isInChatSearchOpen && (
                    <div className="relative w-full sm:w-60">
                      <input
                        type="text"
                        value={inChatSearchQuery}
                        onChange={(e) => setInChatSearchQuery(e.target.value)}
                        placeholder="جستجو در پیام‌های این کانال..."
                        autoFocus
                        className="w-full bg-white dark:bg-stone-800 border border-amber-300 dark:border-amber-700 rounded-lg px-3 py-1 text-xs font-bold text-stone-800 dark:text-stone-100 outline-none"
                      />
                      {inChatSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setInChatSearchQuery('')}
                          className="absolute left-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Pinned Messages Banner */}
                {pinnedMessages.length > 0 && (
                  <div className="bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                    <div
                      onClick={() =>
                        scrollToMessageById(pinnedMessages[pinnedMessages.length - 1].id)
                      }
                      className="flex items-center gap-2 min-w-0 cursor-pointer flex-1"
                    >
                      <Pin size={14} className="text-amber-700 dark:text-amber-400 shrink-0" />
                      <div className="min-w-0 text-right">
                        <div className="text-[10px] font-black text-amber-900 dark:text-amber-300">
                          پیام سنجاق‌شده ({pinnedMessages.length} مورد) ·{' '}
                          {pinnedMessages[pinnedMessages.length - 1].senderName}
                        </div>
                        <p className="text-xs font-bold text-stone-700 dark:text-stone-200 truncate">
                          {pinnedMessages[pinnedMessages.length - 1].content}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleTogglePinMessage(pinnedMessages[pinnedMessages.length - 1])
                      }
                      className="p-1 rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 text-[10px] font-bold shrink-0 cursor-pointer"
                      title="برداشتن سنجاق"
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}
              </div>

              {/* Messages Feed */}
              <div
                className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#faf8f4] dark:bg-stone-950"
                dir="rtl"
              >
                {activeMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-stone-200/70 dark:bg-stone-800 text-stone-500 dark:text-stone-400 flex items-center justify-center">
                      <MessageSquare size={24} />
                    </div>
                    <h4 className="font-black text-stone-700 dark:text-stone-200 text-sm">
                      هنوز پیامی در این کانال ثبت نشده است
                    </h4>
                    <p className="text-xs text-stone-500 dark:text-stone-400 max-w-sm leading-relaxed">
                      می‌توانید دستور کار، گزارش میدانی، تصویر کارگاهی یا ارجاع به نامه و صورت‌جلسه رسمی را ثبت و ارسال نمایید.
                    </p>
                  </div>
                ) : (
                  activeMessages.map((msg, idx) => {
                    const isMe = currentUser?.id === msg.senderId;
                    const msgDateStr = getDatePartFromTimestamp(msg.timestamp, msg.createdAt);
                    const prevMsg = idx > 0 ? activeMessages[idx - 1] : null;
                    const prevDateStr = prevMsg
                      ? getDatePartFromTimestamp(prevMsg.timestamp, prevMsg.createdAt)
                      : null;
                    const showDateSeparator = idx === 0 || msgDateStr !== prevDateStr;
                    const catTag = msg.categoryTag || 'NORMAL';
                    const catMeta = MESSAGE_CATEGORY_META[catTag] || MESSAGE_CATEGORY_META.NORMAL;
                    const isHighlighted = highlightedMsgId === msg.id;

                    // Evaluate 15-minute self-delete window & channel manager override
                    const delPerm = evaluateMessageDeletePermission(
                      msg,
                      activeConvo,
                      currentUser,
                      orgs,
                      nowTick
                    );

                    return (
                      <React.Fragment key={msg.id}>
                        {showDateSeparator && (
                          <div className="flex items-center justify-center my-3">
                            <span className="px-3 py-1 rounded-lg bg-stone-200/80 dark:bg-stone-800 text-stone-700 dark:text-stone-300 text-[11px] font-black font-mono tabular-nums">
                              {msgDateStr}
                            </span>
                          </div>
                        )}

                        <div
                          id={`chat-msg-${msg.id}`}
                          className={`flex w-full ${
                            isMe ? 'justify-start' : 'justify-end'
                          } transition-all ${
                            isHighlighted
                              ? 'ring-2 ring-amber-500 rounded-2xl p-1 bg-amber-100/40 dark:bg-amber-900/20'
                              : ''
                          }`}
                        >
                          <div className="max-w-[88%] sm:max-w-[76%] flex flex-col text-right">
                            {/* Sender Identity Header */}
                            <div className="flex flex-wrap items-center gap-1.5 mb-1 px-1 text-[11px]">
                              <span className="font-black text-stone-900 dark:text-stone-100">
                                {isMe ? 'شما' : msg.senderName}
                              </span>
                              <span aria-hidden="true" className="text-stone-400">
                                ·
                              </span>
                              <span className="font-bold text-stone-600 dark:text-stone-400">
                                {msg.senderRoleTitle}
                              </span>
                              <span aria-hidden="true" className="text-stone-400">
                                ·
                              </span>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${getOrgBadgeStyle(
                                  msg.senderOrgType
                                )}`}
                              >
                                {getOrgTypeLabel(msg.senderOrgType)}: {msg.senderOrgName}
                              </span>

                              {catTag !== 'NORMAL' && !msg.isDeleted && (
                                <span
                                  className={`text-[10px] font-black px-1.5 py-0.5 rounded border ${catMeta.badgeClass}`}
                                >
                                  {catMeta.shortLabel}
                                </span>
                              )}

                              {msg.isPinned && !msg.isDeleted && (
                                <span className="text-[10px] font-black text-amber-700 dark:text-amber-400 flex items-center gap-0.5">
                                  <Pin size={11} />
                                  <span>سنجاق‌شده</span>
                                </span>
                              )}
                            </div>

                            {/* Message Bubble */}
                            <div
                              className={`relative rounded-2xl p-3.5 shadow-2xs border text-right transition-colors ${
                                msg.isDeleted
                                  ? 'bg-stone-100 dark:bg-stone-900 border-stone-200 dark:border-stone-800 text-stone-500 dark:text-stone-400 italic'
                                  : isMe
                                  ? 'bg-stone-900 dark:bg-amber-950/70 text-white border-stone-800 dark:border-amber-800/80 rounded-tr-xs'
                                  : 'bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-100 border-stone-200 dark:border-stone-800 rounded-tl-xs'
                              }`}
                            >
                              {/* Reply Reference Box */}
                              {msg.replyTo && !msg.isDeleted && (
                                <button
                                  type="button"
                                  onClick={() => scrollToMessageById(msg.replyTo!.id)}
                                  className={`w-full text-right mb-2.5 p-2 rounded-xl text-[11px] border transition-colors cursor-pointer block ${
                                    isMe
                                      ? 'bg-stone-800/90 border-amber-500/40 text-stone-200 hover:bg-stone-800'
                                      : 'bg-stone-100 dark:bg-stone-800 border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-200/70'
                                  }`}
                                >
                                  <div className="font-black text-amber-500 flex items-center gap-1 mb-0.5">
                                    <Reply size={11} />
                                    <span>پاسخ به {msg.replyTo.senderName}</span>
                                    {msg.replyTo.senderRoleTitle && (
                                      <span className="text-[10px] opacity-80">
                                        ({msg.replyTo.senderRoleTitle})
                                      </span>
                                    )}
                                  </div>
                                  <p className="truncate opacity-90">{msg.replyTo.content}</p>
                                </button>
                              )}

                              {/* Official Linked Project Document Card */}
                              {msg.linkedDoc && !msg.isDeleted && (
                                <div
                                  className={`mb-2.5 p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                                    isMe
                                      ? 'bg-stone-800 border-stone-700 text-amber-300'
                                      : 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-950 dark:text-amber-200'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <Link2 size={15} className="shrink-0 text-amber-500" />
                                    <div className="min-w-0 text-right">
                                      <div className="text-[10px] font-black opacity-85">
                                        ارجاع به{' '}
                                        {msg.linkedDoc.docType === 'LETTER'
                                          ? 'نامه رسمی پروژه'
                                          : 'صورت‌جلسه کارگاهی'}{' '}
                                        · شماره {msg.linkedDoc.docNumber}
                                      </div>
                                      <div className="text-xs font-black truncate">
                                        {msg.linkedDoc.docTitle}
                                      </div>
                                    </div>
                                  </div>
                                  {onNavigateToDocument && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onNavigateToDocument(
                                          msg.linkedDoc!.docType,
                                          msg.linkedDoc!.docId
                                        )
                                      }
                                      className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-[10px] font-black flex items-center gap-1 shrink-0 cursor-pointer"
                                    >
                                      <span>مشاهده سند</span>
                                      <ExternalLink size={11} />
                                    </button>
                                  )}
                                </div>
                              )}

                              {/* Attachment Rendering */}
                              {msg.attachment && !msg.isDeleted && (
                                <div className="mb-2.5">
                                  {msg.attachment.type === 'IMAGE' && msg.attachment.url ? (
                                    <div className="rounded-xl overflow-hidden border border-white/15 bg-black/10">
                                      <img
                                        src={msg.attachment.url}
                                        alt={msg.attachment.name}
                                        referrerPolicy="no-referrer"
                                        onClick={() =>
                                          setPreviewImage({
                                            url: msg.attachment!.url,
                                            name: msg.attachment!.name,
                                          })
                                        }
                                        className="max-h-60 w-full object-cover cursor-pointer hover:opacity-95 transition-opacity"
                                      />
                                      <div
                                        className={`px-2.5 py-1.5 flex items-center justify-between text-[10px] font-bold ${
                                          isMe
                                            ? 'bg-stone-800 text-stone-300'
                                            : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300'
                                        }`}
                                      >
                                        <span className="truncate max-w-[180px]">
                                          {msg.attachment.name}
                                        </span>
                                        <div className="flex items-center gap-2 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setPreviewImage({
                                                url: msg.attachment!.url,
                                                name: msg.attachment!.name,
                                              })
                                            }
                                            className="hover:underline flex items-center gap-0.5 cursor-pointer"
                                          >
                                            <Eye size={12} />
                                            <span>بزرگ‌نمایی</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDownloadAttachment(msg.attachment!)}
                                            className="hover:underline flex items-center gap-0.5 cursor-pointer"
                                          >
                                            <Download size={12} />
                                            <span>دانلود</span>
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  ) : (
                                    <div
                                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-3 ${
                                        isMe
                                          ? 'bg-stone-800 border-stone-700 text-stone-100'
                                          : 'bg-stone-50 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-100'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <div
                                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                            msg.attachment.type === 'PDF'
                                              ? 'bg-rose-500/20 text-rose-500'
                                              : msg.attachment.type === 'EXCEL'
                                              ? 'bg-emerald-500/20 text-emerald-500'
                                              : 'bg-blue-500/20 text-blue-500'
                                          }`}
                                        >
                                          {msg.attachment.type === 'PDF' ? (
                                            <FileText size={18} />
                                          ) : msg.attachment.type === 'EXCEL' ? (
                                            <FileSpreadsheet size={18} />
                                          ) : (
                                            <FileIcon size={18} />
                                          )}
                                        </div>
                                        <div className="min-w-0 text-right">
                                          <div className="text-xs font-black truncate">
                                            {msg.attachment.name}
                                          </div>
                                          <div className="text-[10px] opacity-75 font-mono tabular-nums">
                                            {formatFileSize(msg.attachment.size)} ·{' '}
                                            {msg.attachment.type}
                                          </div>
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => handleDownloadAttachment(msg.attachment!)}
                                        className="p-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 transition-colors shrink-0 cursor-pointer"
                                        title="دانلود فایل پیوست"
                                      >
                                        <Download size={14} />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Message Body Text */}
                              <p
                                className="text-xs font-semibold leading-relaxed whitespace-pre-wrap break-words text-right"
                                dir="rtl"
                              >
                                {msg.content}
                              </p>

                              {/* Footer: Timestamp + 15-Minute Self-Delete Status + Action Bar */}
                              <div
                                className={`flex flex-wrap items-center justify-between gap-2 mt-2 pt-1.5 border-t text-[10px] ${
                                  isMe
                                    ? 'border-stone-800 dark:border-amber-800/50 text-stone-400'
                                    : 'border-stone-100 dark:border-stone-800 text-stone-400'
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-mono tabular-nums">{msg.timestamp}</span>
                                  {!msg.isDeleted && isMe && delPerm.remainingMs > 0 && (
                                    <span
                                      className="flex items-center gap-0.5 text-[9.5px] text-amber-400 font-bold tabular-nums"
                                      title="مهلت باقی‌مانده برای حذف پیام توسط شما (حداکثر ۱۵ دقیقه پس از ارسال)"
                                    >
                                      <Clock size={10} />
                                      <span>{delPerm.remainingMinutesLabel}</span>
                                    </span>
                                  )}
                                  {!msg.isDeleted &&
                                    isMe &&
                                    delPerm.expiredForSender &&
                                    !delPerm.isChannelManagerOverride && (
                                      <span
                                        className="flex items-center gap-0.5 text-[9.5px] opacity-65"
                                        title="بیش از ۱۵ دقیقه از ارسال پیام گذشته و امکان حذف شخصی قفل شده است"
                                      >
                                        <Lock size={10} />
                                        <span>ثبت قطعی (گذشت ۱۵ دقیقه)</span>
                                      </span>
                                    )}
                                </div>

                                {!msg.isDeleted && (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReplyToMsg(msg);
                                        textareaRef.current?.focus();
                                      }}
                                      className="px-1.5 py-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 flex items-center gap-1 transition-colors cursor-pointer"
                                      title="پاسخ به این پیام"
                                    >
                                      <Reply size={11} />
                                      <span>پاسخ</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleTogglePinMessage(msg)}
                                      className={`p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer ${
                                        msg.isPinned ? 'text-amber-500' : ''
                                      }`}
                                      title={msg.isPinned ? 'حذف سنجاق' : 'سنجاق کردن پیام مهم'}
                                    >
                                      <Pin size={11} />
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleCopyMessageText(msg)}
                                      className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
                                      title="کپی متن پیام"
                                    >
                                      <Copy size={11} />
                                    </button>

                                    {delPerm.canDelete && (
                                      <button
                                        type="button"
                                        onClick={(e) => requestSoftDeleteMessage(msg, e)}
                                        className="px-1.5 py-0.5 rounded hover:bg-rose-500/20 text-rose-400 hover:text-rose-500 flex items-center gap-0.5 transition-colors cursor-pointer"
                                        title={
                                          delPerm.isChannelManagerOverride
                                            ? 'حذف پیام با اختیار مدیر کانال'
                                            : `حذف پیام (${delPerm.remainingMinutesLabel})`
                                        }
                                      >
                                        <Trash2 size={11} />
                                        <span>حذف</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Quick Engineering Presets & Category Tag Selector */}
              <div className="px-4 py-2 bg-stone-50 dark:bg-stone-900 border-t border-stone-200 dark:border-stone-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 overflow-x-auto">
                  <span className="text-[10px] font-black text-stone-500 dark:text-stone-400 flex items-center gap-1 ml-1 whitespace-nowrap">
                    <Tag size={11} />
                    <span>برچسب پیام:</span>
                  </span>
                  {(Object.keys(MESSAGE_CATEGORY_META) as MessageCategoryTag[]).map((catKey) => (
                    <button
                      key={catKey}
                      type="button"
                      onClick={() => setSelectedCategoryTag(catKey)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-all cursor-pointer whitespace-nowrap ${
                        selectedCategoryTag === catKey
                          ? `${MESSAGE_CATEGORY_META[catKey].badgeClass} ring-1 ring-amber-500 font-black`
                          : 'bg-white dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-400 hover:bg-stone-100'
                      }`}
                    >
                      {MESSAGE_CATEGORY_META[catKey].shortLabel}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 overflow-x-auto">
                  <Sparkles size={12} className="text-amber-600 shrink-0 ml-0.5" />
                  {quickReplyPresets.map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setMessageText((prev) =>
                          prev ? `${prev}\n${preset.text}` : preset.text
                        );
                        setSelectedCategoryTag(preset.tag);
                        textareaRef.current?.focus();
                      }}
                      className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white dark:bg-stone-800 hover:bg-amber-50 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      + {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Active Reply / Attachment / Linked Document Preview Strip */}
              {(replyToMsg || pendingAttachment || pendingLinkedDoc) && (
                <div className="px-4 py-2 bg-amber-50/90 dark:bg-stone-800 border-t border-amber-200 dark:border-stone-700 flex flex-col gap-1.5">
                  {replyToMsg && (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Reply size={14} className="text-amber-600 shrink-0" />
                        <div className="truncate">
                          <span className="font-black text-amber-900 dark:text-amber-400 ml-1.5">
                            در پاسخ به {replyToMsg.senderName}:
                          </span>
                          <span className="text-stone-700 dark:text-stone-300 font-medium">
                            {replyToMsg.content}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyToMsg(null)}
                        className="p-1 hover:bg-amber-200/60 dark:hover:bg-stone-700 rounded-lg text-stone-500 cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  )}

                  {pendingLinkedDoc && (
                    <div className="flex items-center justify-between gap-2 text-xs bg-white dark:bg-stone-900 px-3 py-1.5 rounded-xl border border-amber-200 dark:border-stone-700">
                      <div className="flex items-center gap-2 min-w-0">
                        <Link2 size={14} className="text-amber-600 shrink-0" />
                        <span className="font-black text-stone-900 dark:text-stone-100 truncate">
                          ارجاع به{' '}
                          {pendingLinkedDoc.docType === 'LETTER' ? 'نامه رسمی' : 'صورت‌جلسه'} شماره{' '}
                          {pendingLinkedDoc.docNumber}: {pendingLinkedDoc.docTitle}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPendingLinkedDoc(null)}
                        className="p-1 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg text-stone-500 cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  )}

                  {pendingAttachment && (
                    <div className="flex items-center justify-between gap-2 text-xs bg-white dark:bg-stone-900 px-3 py-1.5 rounded-xl border border-amber-200 dark:border-stone-700">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {pendingAttachment.type === 'IMAGE' ? (
                          <img
                            src={pendingAttachment.url}
                            alt={pendingAttachment.name}
                            referrerPolicy="no-referrer"
                            className="w-8 h-8 rounded-lg object-cover border border-stone-200 shrink-0"
                          />
                        ) : (
                          <FileText size={16} className="text-amber-600 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-black text-stone-800 dark:text-stone-100 truncate">
                            {pendingAttachment.name}
                          </div>
                          <div className="text-[10px] text-stone-500 font-mono tabular-nums">
                            {formatFileSize(pendingAttachment.size)} · آماده ارسال
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPendingAttachment(null)}
                        className="p-1 hover:bg-rose-50 text-stone-400 hover:text-rose-600 rounded-lg cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Multiline Smart Composer Input Bar */}
              <form
                onSubmit={handleSendMessage}
                className="p-3 bg-white dark:bg-stone-900 border-t border-stone-200 dark:border-stone-800 flex items-end gap-2"
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileInputChange}
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv"
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={isCompressingFile}
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-amber-100 dark:hover:bg-stone-700 hover:text-amber-800 border border-stone-200 dark:border-stone-700 transition-colors shrink-0 cursor-pointer"
                  title="پیوست تصویر کارگاهی (با فشرده‌سازی خودکار) یا فایل PDF/Excel"
                >
                  <Paperclip size={17} />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDocSearchQuery('');
                    setIsDocLinkModalOpen(true);
                  }}
                  className="p-2.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-amber-100 dark:hover:bg-stone-700 hover:text-amber-800 border border-stone-200 dark:border-stone-700 transition-colors shrink-0 cursor-pointer"
                  title="ارجاع به نامه رسمی یا صورت‌جلسه پروژه"
                >
                  <Link2 size={17} />
                </button>

                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  onPaste={handlePasteInComposer}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder={`پیام خود را در «${activeConvoDisplay.title}» بنویسید... (Enter = ارسال، Shift+Enter = خط جدید، Ctrl+V = چسباندن تصویر)`}
                  className="flex-1 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-stone-800 dark:text-stone-100 placeholder:text-stone-400 outline-none focus:border-amber-500 focus:bg-white dark:focus:bg-stone-900 transition-all resize-none max-h-32 leading-relaxed"
                />

                <button
                  type="submit"
                  disabled={
                    (!messageText.trim() && !pendingAttachment && !pendingLinkedDoc) ||
                    isCompressingFile
                  }
                  className="px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-amber-600 dark:hover:bg-amber-500 disabled:opacity-40 text-white text-xs font-black flex items-center gap-1.5 transition-all shrink-0 cursor-pointer shadow-xs"
                >
                  <Send size={15} />
                  <span>ارسال</span>
                </button>
              </form>
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-stone-400 p-8 text-center">
              <MessageSquare size={40} className="mb-2 opacity-30" />
              <p className="text-sm font-black">یک کانال یا گفتگو را از فهرست سمت راست انتخاب نمایید</p>
            </div>
          )}
        </div>
      </div>

      {/* Modal 1: New Direct Chat OR Create Channel with Member Selection */}
      {isNewChatModalOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-950/65 backdrop-blur-xs animate-fadeIn"
          dir="rtl"
          onClick={() => setIsNewChatModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-stone-900 rounded-3xl w-full max-w-3xl overflow-hidden shadow-2xl border border-stone-200 dark:border-stone-800 flex flex-col max-h-[88vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between bg-stone-50 dark:bg-stone-900">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center border border-amber-500/25">
                  <Users size={20} />
                </div>
                <div>
                  <h3 className="font-black text-stone-900 dark:text-stone-100 text-sm md:text-base">
                    ایجاد کانال کارگاهی (با انتخاب اعضا) یا گفتگوی مستقیم
                  </h3>
                  <p className="text-[11px] font-bold text-stone-500 dark:text-stone-400 mt-0.5">
                    پروژه فعال: {currentProject?.title || '---'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewChatModalOpen(false)}
                className="p-2 hover:bg-stone-200 dark:hover:bg-stone-800 rounded-full text-stone-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Mode Switcher */}
            <div className="px-6 pt-4">
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-stone-100 dark:bg-stone-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setNewChatModalTab('DIRECT')}
                  className={`py-2 rounded-lg text-xs font-black transition-all cursor-pointer ${
                    newChatModalTab === 'DIRECT'
                      ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-amber-400 shadow-2xs'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  گفتگوی مستقیم دوطرفه
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedNewChannelMemberIds.length === 0) {
                      initializeNewChannelMembers();
                    }
                    setNewChatModalTab('TOPIC_CHANNEL');
                  }}
                  className={`py-2 rounded-lg text-xs font-black transition-all cursor-pointer ${
                    newChatModalTab === 'TOPIC_CHANNEL'
                      ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-amber-400 shadow-2xs'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  ایجاد کانال و افزودن کاربران
                </button>
              </div>
            </div>

            {newChatModalTab === 'DIRECT' ? (
              <div className="p-6 overflow-y-auto space-y-6 flex-1">
                {/* Section 1: Internal Organization Colleagues */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-stone-200 dark:border-stone-800 pb-2">
                    <h4 className="font-black text-xs text-stone-800 dark:text-stone-200 flex items-center gap-1.5">
                      <Building2 size={15} className="text-blue-600" />
                      <span>
                        همکاران درون‌سازمانی شما در این پروژه ({currentOrg?.name || 'سازمان شما'})
                      </span>
                    </h4>
                    <span className="text-[11px] font-bold text-blue-700 dark:text-blue-400">
                      آزاد برای تمام اعضای سازمان
                    </span>
                  </div>

                  {internalColleagues.length === 0 ? (
                    <div className="text-center py-4 text-xs text-stone-400 font-bold bg-stone-50 dark:bg-stone-800/50 rounded-xl">
                      همکار دیگری در سازمان شما برای این پروژه ثبت نشده است.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {internalColleagues.map((u) => {
                        const roleTitle = getExactUserRoleTitle(u);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => handleStartDirectMessage(u)}
                            className="p-3 rounded-2xl border border-stone-200 dark:border-stone-700 hover:border-blue-400 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-all flex items-center justify-between text-right group cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 font-black text-xs flex items-center justify-center shrink-0">
                                {u.fullName.substring(0, 2)}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-black text-stone-900 dark:text-stone-100 truncate">
                                  {u.fullName}
                                </div>
                                <div className="text-[10px] font-bold text-stone-500 dark:text-stone-400 truncate mt-0.5">
                                  {roleTitle}
                                </div>
                              </div>
                            </div>
                            <span className="text-[10px] font-black text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/80 px-2.5 py-1 rounded-lg shrink-0">
                              گفتگو
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Section 2: Cross-Organization Senior Managers */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-stone-200 dark:border-stone-800 pb-2">
                    <h4 className="font-black text-xs text-stone-800 dark:text-stone-200 flex items-center gap-1.5">
                      <ShieldCheck size={15} className="text-amber-600" />
                      <span>مدیران پروژه و سرپرستان کارگاه سایر ارکان پروژه (بین‌سازمانی)</span>
                    </h4>
                    <span
                      className={`text-[11px] font-bold ${
                        currentUserIsLeader
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {currentUserIsLeader
                        ? 'مجاز برای جایگاه سازمانی شما'
                        : 'ویژه مدیر پروژه و سرپرست کارگاه'}
                    </span>
                  </div>

                  {!currentUserIsLeader ? (
                    <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 flex items-start gap-3 text-amber-950 dark:text-amber-200">
                      <Lock size={18} className="text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="text-xs space-y-1">
                        <div className="font-black">
                          محدودیت پروتکل مکاتبات مستقیم بین‌سازمانی
                        </div>
                        <p className="text-[11px] leading-relaxed opacity-90">
                          حساب کاربری شما دارای جایگاه «{getExactUserRoleTitle(currentUser)}» است.
                          گفتگوی خصوصی بین‌سازمانی مختص مدیر پروژه و سرپرست کارگاه هر سازمان است.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {crossOrgManagers.map((u) => {
                        const uOrg = orgs.find((o) => o.id === u.orgId);
                        const roleTitle = getExactUserRoleTitle(u);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => handleStartDirectMessage(u)}
                            className="p-3 rounded-2xl border border-stone-200 dark:border-stone-700 hover:border-amber-400 hover:bg-amber-50/40 dark:hover:bg-amber-950/30 transition-all flex items-center justify-between text-right group cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-300 font-black text-xs flex items-center justify-center shrink-0">
                                {u.fullName.substring(0, 2)}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-black text-stone-900 dark:text-stone-100 truncate">
                                  {u.fullName}
                                </div>
                                <div className="text-[10px] font-bold text-stone-600 dark:text-stone-400 truncate mt-0.5">
                                  {roleTitle} · {uOrg?.name || ''}
                                </div>
                              </div>
                            </div>
                            <span className="text-[10px] font-black text-amber-800 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-950 px-2.5 py-1 rounded-lg shrink-0">
                              گفتگو
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleCreateTopicChannel}
                className="p-6 space-y-4 overflow-y-auto flex-1"
              >
                {!currentUserIsLeader ? (
                  <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
                    <Lock size={18} className="shrink-0 text-amber-600" />
                    <span>
                      ایجاد کانال جدید صرفاً توسط مدیر پروژه و سرپرست کارگاه هر سازمان امکان‌پذیر است.
                    </span>
                  </div>
                ) : (
                  <>
                    {/* Scope Notice */}
                    <div className="p-3 rounded-2xl bg-stone-50 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700 text-xs flex items-start gap-2.5">
                      <ShieldCheck size={17} className="text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <div className="font-black text-stone-900 dark:text-stone-100">
                          {currentUserIsEmployerLeader
                            ? 'دسترسی مدیر پروژه / سرپرست کارگاه کارفرما (ایجاد کانال درون‌سازمانی یا مشترک بین‌سازمانی)'
                            : `دسترسی مدیر پروژه / سرپرست کارگاه ${currentOrg?.name || ''} (ایجاد کانال اختصاصی درون‌سازمانی)`}
                        </div>
                        <p className="text-[11px] text-stone-600 dark:text-stone-400">
                          {currentUserIsEmployerLeader
                            ? 'شما می‌توانید از تمامی سازمان‌های پروژه (کارفرما، مشاور و پیمانکار) کاربر انتخاب و عضو کانال نمایید. فقط کاربران انتخاب‌شده قادر به مشاهده این کانال خواهند بود.'
                            : 'شما می‌توانید اعضای مورد نظر از سازمان خودتان را به این کانال اضافه کنید. این کانال صرفاً برای اعضای انتخاب‌شده قابل مشاهده است و سایر سازمان‌ها آن را نخواهند دید.'}
                        </p>
                      </div>
                    </div>

                    {/* Templates */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-black text-stone-700 dark:text-stone-300 block">
                        الگوهای آماده عنوان کانال (اختیاری):
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {TOPIC_CHANNEL_TEMPLATES.map((tpl, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              setNewChannelTitle(tpl.title);
                              setNewChannelTopicTag(tpl.topicTag);
                              setNewChannelSubtitle(tpl.subtitle);
                            }}
                            className="px-2.5 py-1 rounded-xl bg-stone-100 dark:bg-stone-800 hover:bg-amber-100 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-[11px] font-bold border border-stone-200 dark:border-stone-700 transition-colors cursor-pointer"
                          >
                            + {tpl.title}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Title & Topic */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-xs font-black text-stone-700 dark:text-stone-300 block">
                          عنوان کانال: *
                        </label>
                        <input
                          type="text"
                          required
                          value={newChannelTitle}
                          onChange={(e) => setNewChannelTitle(e.target.value)}
                          placeholder="مثال: هماهنگی اجرای سازه - زون ۱"
                          className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3.5 py-2 text-xs font-bold text-stone-900 dark:text-stone-100 outline-none focus:border-amber-500"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-black text-stone-700 dark:text-stone-300 block">
                          محور تخصصی:
                        </label>
                        <input
                          type="text"
                          value={newChannelTopicTag}
                          onChange={(e) => setNewChannelTopicTag(e.target.value)}
                          placeholder="مثال: سازه و بتن"
                          className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3.5 py-2 text-xs font-bold text-stone-900 dark:text-stone-100 outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-black text-stone-700 dark:text-stone-300 block">
                        شرح و هدف کانال:
                      </label>
                      <input
                        type="text"
                        value={newChannelSubtitle}
                        onChange={(e) => setNewChannelSubtitle(e.target.value)}
                        placeholder="شرح مختصر دامنه هماهنگی این کانال..."
                        className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3.5 py-2 text-xs font-bold text-stone-900 dark:text-stone-100 outline-none focus:border-amber-500"
                      />
                    </div>

                    {/* Member Selection Directory */}
                    <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-stone-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-black text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
                          <UserPlus size={15} className="text-amber-600" />
                          <span>
                            انتخاب اعضای مجاز به مشاهده و مشارکت در کانال (
                            {selectedNewChannelMemberIds.length} نفر انتخاب شده):
                          </span>
                        </label>
                        <div className="relative w-56">
                          <Search
                            size={13}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400"
                          />
                          <input
                            type="text"
                            value={memberPickerSearch}
                            onChange={(e) => setMemberPickerSearch(e.target.value)}
                            placeholder="جستجوی نام یا سمت کاربر..."
                            className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg pr-7 pl-2 py-1 text-[11px] font-bold text-stone-800 dark:text-stone-100 outline-none focus:border-amber-500"
                          />
                        </div>
                      </div>

                      <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                        {candidateOrgsWithUsers.map(({ org, members }) => {
                          const q = memberPickerSearch.trim().toLowerCase();
                          const filteredMembers = members.filter((m) => {
                            if (!q) return true;
                            const role = getExactUserRoleTitle(m);
                            return (
                              m.fullName.toLowerCase().includes(q) ||
                              role.toLowerCase().includes(q)
                            );
                          });
                          if (filteredMembers.length === 0) return null;

                          const allOrgSelected = filteredMembers.every((m) =>
                            selectedNewChannelMemberIds.includes(m.id)
                          );

                          return (
                            <div
                              key={org.id}
                              className="p-3 rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50/50 dark:bg-stone-800/40 space-y-2"
                            >
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`text-[10px] font-black px-2 py-0.5 rounded border ${getOrgBadgeStyle(
                                      org.type
                                    )}`}
                                  >
                                    {getOrgTypeLabel(org.type)}
                                  </span>
                                  <span className="text-xs font-black text-stone-900 dark:text-stone-100">
                                    {org.name}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => toggleWholeOrgInNewChannel(filteredMembers)}
                                  className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                                >
                                  {allOrgSelected ? 'لغو انتخاب همه اعضای این سازمان' : 'انتخاب تمام اعضای این سازمان'}
                                </button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {filteredMembers.map((u) => {
                                  const isCreatorSelf = u.id === currentUser?.id;
                                  const isChecked =
                                    isCreatorSelf || selectedNewChannelMemberIds.includes(u.id);
                                  const roleTitle = getExactUserRoleTitle(u);

                                  return (
                                    <button
                                      key={u.id}
                                      type="button"
                                      onClick={() => toggleNewChannelMemberId(u.id)}
                                      className={`p-2 rounded-xl border text-right flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                        isChecked
                                          ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-stone-900 dark:text-stone-100'
                                          : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-400 hover:bg-stone-100'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        {isChecked ? (
                                          <CheckSquare
                                            size={15}
                                            className="text-amber-600 shrink-0"
                                          />
                                        ) : (
                                          <Square size={15} className="text-stone-400 shrink-0" />
                                        )}
                                        <div className="min-w-0">
                                          <div className="text-xs font-black truncate">
                                            {u.fullName}{' '}
                                            {isCreatorSelf ? '(شما - مدیر کانال)' : ''}
                                          </div>
                                          <div className="text-[10px] font-bold opacity-80 truncate">
                                            {roleTitle}
                                          </div>
                                        </div>
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                      <button
                        type="button"
                        onClick={() => setIsNewChatModalOpen(false)}
                        className="px-4 py-2.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 text-xs font-bold cursor-pointer"
                      >
                        انصراف
                      </button>
                      <button
                        type="submit"
                        className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <Plus size={15} />
                        <span>
                          ایجاد کانال ({selectedNewChannelMemberIds.length} عضو)
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal 2: View & Manage Channel Members (Add/Remove Members by Channel Creator Manager) */}
      {isMembersModalOpen && activeConvo && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-950/65 backdrop-blur-xs animate-fadeIn"
          dir="rtl"
          onClick={() => setIsMembersModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-stone-900 rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl border border-stone-200 dark:border-stone-800 flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between bg-stone-50 dark:bg-stone-900">
              <div className="flex items-center gap-2.5">
                <Users size={19} className="text-amber-600" />
                <div>
                  <h3 className="font-black text-stone-900 dark:text-stone-100 text-sm">
                    {activeConvoIsManager
                      ? `مدیریت اعضای کانال «${activeConvo.title}»`
                      : `فهرست اعضای حاضر در «${activeConvo.title}»`}
                  </h3>
                  <p className="text-[11px] font-bold text-stone-500 dark:text-stone-400 mt-0.5">
                    مدیر ایجادکننده کانال: {activeConvo.createdByName || 'مدیریت پروژه'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMembersModalOpen(false)}
                className="p-1.5 hover:bg-stone-200 dark:hover:bg-stone-800 rounded-full text-stone-500 cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {activeConvoIsManager && activeConvo.type === 'TOPIC_CHANNEL' ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-stone-700 dark:text-stone-300">
                      افزودن یا حذف اعضای مجاز کانال ({editingChannelMemberIds.length} نفر انتخاب شده):
                    </span>
                    <div className="relative w-56">
                      <Search
                        size={13}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400"
                      />
                      <input
                        type="text"
                        value={editMemberSearch}
                        onChange={(e) => setEditMemberSearch(e.target.value)}
                        placeholder="جستجوی نام کاربر..."
                        className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg pr-7 pl-2 py-1 text-[11px] font-bold text-stone-800 dark:text-stone-100 outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-3">
                    {candidateOrgsWithUsers.map(({ org, members }) => {
                      const q = editMemberSearch.trim().toLowerCase();
                      const filtered = members.filter(
                        (m) =>
                          !q ||
                          m.fullName.toLowerCase().includes(q) ||
                          getExactUserRoleTitle(m).toLowerCase().includes(q)
                      );
                      if (filtered.length === 0) return null;

                      return (
                        <div
                          key={org.id}
                          className="p-3 rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50/50 dark:bg-stone-800/40 space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded border ${getOrgBadgeStyle(
                                org.type
                              )}`}
                            >
                              {getOrgTypeLabel(org.type)}
                            </span>
                            <span className="text-xs font-black text-stone-900 dark:text-stone-100">
                              {org.name}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {filtered.map((u) => {
                              const isCreator =
                                u.id === activeConvo.createdByUserId || u.id === currentUser?.id;
                              const isChecked =
                                isCreator || editingChannelMemberIds.includes(u.id);

                              return (
                                <button
                                  key={u.id}
                                  type="button"
                                  onClick={() => {
                                    if (isCreator) return;
                                    setEditingChannelMemberIds((prev) =>
                                      prev.includes(u.id)
                                        ? prev.filter((id) => id !== u.id)
                                        : [...prev, u.id]
                                    );
                                  }}
                                  className={`p-2 rounded-xl border text-right flex items-center gap-2 transition-colors cursor-pointer ${
                                    isChecked
                                      ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-stone-900 dark:text-stone-100'
                                      : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-400'
                                  }`}
                                >
                                  {isChecked ? (
                                    <CheckSquare size={15} className="text-amber-600 shrink-0" />
                                  ) : (
                                    <Square size={15} className="text-stone-400 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <div className="text-xs font-black truncate">
                                      {u.fullName} {isCreator ? '(مدیر کانال)' : ''}
                                    </div>
                                    <div className="text-[10px] font-bold opacity-80 truncate">
                                      {getExactUserRoleTitle(u)}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {activeConvoMemberObjects.map((u) => {
                    const uOrg = orgs.find((o) => o.id === u.orgId);
                    const isCreator = u.id === activeConvo.createdByUserId;
                    return (
                      <div
                        key={u.id}
                        className="p-3 rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50/50 dark:bg-stone-800/40 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-black text-stone-900 dark:text-stone-100 truncate">
                            {u.fullName}
                          </div>
                          <div className="text-[10px] font-bold text-stone-500 dark:text-stone-400 truncate mt-0.5">
                            {getExactUserRoleTitle(u)} · {uOrg?.name || ''}
                          </div>
                        </div>
                        {isCreator && (
                          <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-black shrink-0">
                            مدیر کانال
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-stone-200 dark:border-stone-800 flex justify-end gap-2 bg-stone-50 dark:bg-stone-900">
              <button
                type="button"
                onClick={() => setIsMembersModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-stone-200/70 dark:bg-stone-800 text-stone-700 dark:text-stone-300 text-xs font-bold cursor-pointer"
              >
                بستن
              </button>
              {activeConvoIsManager && activeConvo.type === 'TOPIC_CHANNEL' && (
                <button
                  type="button"
                  onClick={handleSaveChannelMembers}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black cursor-pointer"
                >
                  ذخیره تغییرات اعضا
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Link Project Official Letter or Meeting Minute */}
      {isDocLinkModalOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-950/65 backdrop-blur-xs animate-fadeIn"
          dir="rtl"
          onClick={() => setIsDocLinkModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-stone-900 rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl border border-stone-200 dark:border-stone-800 flex flex-col max-h-[82vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between bg-stone-50 dark:bg-stone-900">
              <div className="flex items-center gap-2.5">
                <Link2 size={19} className="text-amber-600" />
                <h3 className="font-black text-stone-900 dark:text-stone-100 text-sm">
                  ارجاع و پیوست سند رسمی پروژه به پیام
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDocLinkModalOpen(false)}
                className="p-1.5 hover:bg-stone-200 dark:hover:bg-stone-800 rounded-full text-stone-500 cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="p-4 space-y-3 border-b border-stone-100 dark:border-stone-800">
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-stone-100 dark:bg-stone-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setDocLinkTab('LETTER')}
                  className={`py-2 rounded-lg text-xs font-black transition-all cursor-pointer ${
                    docLinkTab === 'LETTER'
                      ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-amber-400 shadow-2xs'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  نامه‌های رسمی ({projectLetters.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDocLinkTab('MEETING')}
                  className={`py-2 rounded-lg text-xs font-black transition-all cursor-pointer ${
                    docLinkTab === 'MEETING'
                      ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-amber-400 shadow-2xs'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  صورت‌جلسات کارگاهی ({projectMeetings.length})
                </button>
              </div>

              <div className="relative">
                <Search
                  size={14}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400"
                />
                <input
                  type="text"
                  value={docSearchQuery}
                  onChange={(e) => setDocSearchQuery(e.target.value)}
                  placeholder="جستجوی شماره یا موضوع سند..."
                  className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl pr-8 pl-3 py-2 text-xs font-bold text-stone-800 dark:text-stone-100 outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="p-4 overflow-y-auto flex-1 space-y-2">
              {docLinkTab === 'LETTER' ? (
                projectLetters.length === 0 ? (
                  <div className="text-center py-8 text-xs font-bold text-stone-400">
                    نامه رسمی در این پروژه یافت نشد.
                  </div>
                ) : (
                  projectLetters.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        setPendingLinkedDoc({
                          docType: 'LETTER',
                          docId: l.id,
                          docNumber: l.letterNumber || '---',
                          docTitle: l.subject || 'نامه رسمی',
                          docDate: l.date,
                        });
                        setIsDocLinkModalOpen(false);
                      }}
                      className="w-full text-right p-3 rounded-xl border border-stone-200 dark:border-stone-700 hover:border-amber-500 hover:bg-amber-50/40 dark:hover:bg-amber-950/30 transition-all flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-black text-stone-900 dark:text-stone-100 truncate">
                          {l.subject}
                        </div>
                        <div className="text-[11px] font-bold text-stone-500 dark:text-stone-400 mt-0.5">
                          شماره نامه: <span className="font-mono">{l.letterNumber || '---'}</span> ·
                          تاریخ: {l.date || '---'}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-300 text-[11px] font-black shrink-0">
                        انتخاب
                      </span>
                    </button>
                  ))
                )
              ) : projectMeetings.length === 0 ? (
                <div className="text-center py-8 text-xs font-bold text-stone-400">
                  صورت‌جلسه‌ای در این پروژه یافت نشد.
                </div>
              ) : (
                projectMeetings.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setPendingLinkedDoc({
                        docType: 'MEETING',
                        docId: m.id,
                        docNumber: m.minuteNumber || '---',
                        docTitle: m.title || 'صورت‌جلسه کارگاهی',
                        docDate: m.date,
                      });
                      setIsDocLinkModalOpen(false);
                    }}
                    className="w-full text-right p-3 rounded-xl border border-stone-200 dark:border-stone-700 hover:border-amber-500 hover:bg-amber-50/40 dark:hover:bg-amber-950/30 transition-all flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-black text-stone-900 dark:text-stone-100 truncate">
                        {m.title}
                      </div>
                      <div className="text-[11px] font-bold text-stone-500 dark:text-stone-400 mt-0.5">
                        شماره صورت‌جلسه:{' '}
                        <span className="font-mono">{m.minuteNumber || '---'}</span> · تاریخ:{' '}
                        {m.date || '---'}
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-300 text-[11px] font-black shrink-0">
                      انتخاب
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: Image Lightbox Preview */}
      {previewImage &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-stone-950/85 backdrop-blur-md animate-fadeIn"
            onClick={() => setPreviewImage(null)}
            dir="rtl"
          >
            <div
              className="relative max-w-4xl w-full max-h-[90vh] flex flex-col items-center"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-full flex items-center justify-between bg-stone-900/90 text-white px-4 py-3 rounded-t-2xl border border-white/10">
                <div className="flex items-center gap-2 truncate">
                  <ImageIcon size={16} className="text-amber-400 shrink-0" />
                  <span className="text-xs font-bold truncate">{previewImage.name}</span>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={previewImage.url}
                    download={previewImage.name}
                    className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-black flex items-center gap-1.5 transition-all"
                  >
                    <Download size={14} />
                    <span>دانلود تصویر</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setPreviewImage(null)}
                    className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
              <img
                src={previewImage.url}
                alt={previewImage.name}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[80vh] rounded-b-2xl object-contain shadow-2xl border border-white/15 bg-stone-950"
              />
            </div>
          </div>,
          document.body
        )}

      {/* Modal 5: Unified Delete Confirmation Modal */}
      {deleteConfirmModal &&
        deleteConfirmModal.isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-stone-950/70 backdrop-blur-xs animate-fadeIn"
            onClick={() => setDeleteConfirmModal(null)}
            dir="rtl"
          >
            <div
              className="bg-white dark:bg-stone-900 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-stone-200 dark:border-stone-800 flex flex-col gap-4 text-right"
              onClick={(e) => e.stopPropagation()}
              dir="rtl"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center font-black shrink-0 border border-rose-200 dark:border-rose-800">
                    <Trash2 size={20} />
                  </div>
                  <div>
                    <h3 className="font-black text-stone-900 dark:text-stone-100 text-base">
                      {deleteConfirmModal.title}
                    </h3>
                    <span className="text-[11px] font-bold text-stone-500 dark:text-stone-400">
                      تایید عملیات ممیزی و حذف
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteConfirmModal(null)}
                  className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <p className="text-stone-700 dark:text-stone-300 text-xs font-semibold leading-relaxed">
                {deleteConfirmModal.description}
              </p>

              {deleteConfirmModal.warning && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 rounded-2xl border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 text-[11px] font-bold flex items-start gap-2">
                  <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                  <span>{deleteConfirmModal.warning}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-stone-100 dark:border-stone-800 mt-1">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmModal(null)}
                  className="px-4 py-2.5 rounded-xl text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 text-xs font-bold transition-all cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black transition-all shadow-xs flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 size={14} />
                  <span>بله، انجام شود</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Toast Notification */}
      {toast &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[99999] px-5 py-3 rounded-2xl shadow-2xl border text-xs font-black flex items-center gap-2.5 animate-fadeIn ${
              toast.type === 'error'
                ? 'bg-rose-600 text-white border-rose-700'
                : toast.type === 'success'
                ? 'bg-emerald-600 text-white border-emerald-700'
                : 'bg-stone-900 text-white border-stone-800'
            }`}
            dir="rtl"
          >
            {toast.type === 'success' ? (
              <CheckCircle2 size={16} className="shrink-0" />
            ) : (
              <AlertCircle size={16} className="shrink-0" />
            )}
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 hover:bg-white/20 rounded mr-2 cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>,
          document.body
        )}
    </div>
  );
};
