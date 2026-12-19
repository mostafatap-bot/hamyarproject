import React, { useState, useMemo } from 'react';
import {
  Plus, Search, Mail, Send,
  History, Edit, Trash2, CheckCircle2,
  XCircle, Paperclip, ChevronLeft,
  ArrowLeftRight, Eye, MessageSquare, Reply, FileDown,
  Inbox, FolderOpen, FileEdit, RefreshCw, Share2, Stamp,
  ClipboardList, Lock, Globe, Printer
} from 'lucide-react';
import { OfficialLetter, Project, WorkflowStatus, WorkflowAction, LetterScope, LetterType } from '../../../types';
import { ModuleId, SystemUser, OrganizationType } from '../../../systemAdminTypes';
import { SystemAdminService } from '../../../services/systemAdminService';
import { WorkflowService } from '../../../services/workflowService';
import { NotificationService } from '../../../services/notificationService';
import { downloadOfficialLetterPdf, printOfficialLetter } from './OfficialLetterPrint';
import { isLetterRegisteredInSecretariat } from '../../utils/secretariatUtils';
import { WorkflowCustodyBadge, WorkflowActionToolbar } from '../workflow/WorkflowCustodyBadge';

export type CartableFolderId =
  | 'ALL'
  | 'INBOX_ACTION'
  | 'MY_DRAFTS'
  | 'IN_CIRCULATION'
  | 'SENT_OUTGOING'
  | 'TRANSCRIPTS_MARGINALIA';

export type DossierInitialTab = 'ACTIONS' | 'MARGINALIA' | 'CHAIN_HISTORY';

interface OfficialLettersListProps {
  letters: OfficialLetter[];
  projects: Project[];
  selectedProjectId: string;
  currentUser: SystemUser | null;
  highlightedRecordId?: string | null;
  onOpenNewModal: (mode?: 'OUTGOING' | 'INCOMING_EXTERNAL') => void;
  onOpenEditModal: (letter: OfficialLetter) => void;
  onDeleteLetter: (letterId: string) => void;
  onOpenWorkflowModal: (letter: OfficialLetter, action: WorkflowAction) => void;
  onOpenHistoryModal: (letter: OfficialLetter) => void;
  onOpenPreviewModal: (letter: OfficialLetter, initialTab?: DossierInitialTab) => void;
  onReplyLetter?: (letter: OfficialLetter) => void;
}

export const OfficialLettersList: React.FC<OfficialLettersListProps> = ({
  letters,
  projects,
  selectedProjectId,
  currentUser,
  highlightedRecordId,
  onOpenNewModal,
  onOpenEditModal,
  onDeleteLetter,
  onOpenWorkflowModal,
  onOpenHistoryModal,
  onOpenPreviewModal,
  onReplyLetter
}) => {
  const [activeFolder, setActiveFolder] = useState<CartableFolderId>('ALL');
  const [scopeFilter, setScopeFilter] = useState<'ALL' | LetterScope>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | LetterType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | WorkflowStatus>('ALL');

  const canCreateLetter = useMemo(
    () => (currentUser ? SystemAdminService.checkPermission(currentUser.id, ModuleId.COMMUNICATIONS, 'create') : false),
    [currentUser]
  );

  const [unreadRecordIds, setUnreadRecordIds] = useState<Set<string>>(() => {
    return currentUser ? NotificationService.getUnreadRecordIds(currentUser.id) : new Set();
  });

  React.useEffect(() => {
    const updateUnread = () => {
      if (currentUser) {
        setUnreadRecordIds(NotificationService.getUnreadRecordIds(currentUser.id));
      }
    };
    window.addEventListener('notification-updated', updateUnread);
    return () => window.removeEventListener('notification-updated', updateUnread);
  }, [currentUser]);

  const handleRowClick = (letterId: string) => {
    if (currentUser && unreadRecordIds.has(String(letterId))) {
      NotificationService.markRecordAsRead(String(letterId), currentUser.id);
      setUnreadRecordIds(prev => {
        const next = new Set(prev);
        next.delete(String(letterId));
        return next;
      });
    }
  };

  const currentOrg = currentUser ? SystemAdminService.getOrganization(currentUser.orgId) : undefined;
  const isSystemAdmin = currentUser?.role === 'SYSTEM_ADMIN';

  const activeProject = useMemo(() => {
    return projects.find(p => String(p.id) === String(selectedProjectId));
  }, [projects, selectedProjectId]);

  // Helper: Check if current user or user's org is a transcript or marginalia recipient on a letter
  const isTranscriptOrMarginaliaForUser = (letter: OfficialLetter): boolean => {
    if (!currentUser) return false;
    const hasTranscript = (letter.transcripts || []).some(t =>
      (t.userId && t.userId === currentUser.id) ||
      (t.orgId && t.orgId === currentUser.orgId) ||
      (currentOrg?.name && t.orgName && (t.orgName === currentOrg.name || t.orgName.includes(currentOrg.name))) ||
      (currentUser.fullName && t.recipientName && t.recipientName.includes(currentUser.fullName))
    );
    const hasMarginalia = (letter.marginalia || []).some(m =>
      m.targetUserId === currentUser.id ||
      m.targetUserId === 'ALL' ||
      m.userId === currentUser.id ||
      (currentOrg?.name && m.targetOrgName === currentOrg.name)
    );
    return hasTranscript || hasMarginalia;
  };

  // Base accessible letters for the active project & RBAC visibility
  const accessibleLetters = useMemo(() => {
    const allUsers = SystemAdminService.getUsers();
    const myOrgName = (currentOrg?.name || '').trim();
    return letters.filter(letter => {
      if (String(letter.projectId) !== String(selectedProjectId)) return false;

      if (isSystemAdmin) return true;
      if (!currentUser) return false;
      if (!SystemAdminService.canUserAccessProject(letter.projectId, currentUser)) return false;

      const uOrgId = String(currentUser.orgId || '');
      const creatorUser = letter.createdById
        ? allUsers.find(u => String(u.id) === String(letter.createdById))
        : undefined;
      const isCreatedByMyOrg = Boolean(uOrgId && creatorUser?.orgId && String(creatorUser.orgId) === uOrgId);
      const isOwner =
        Boolean(uOrgId) &&
        (String(letter.ownerOrgId || '') === uOrgId ||
          String(letter.senderOrgId || '') === uOrgId ||
          isCreatedByMyOrg ||
          (myOrgName && Boolean(letter.senderOrgName) && letter.senderOrgName.includes(myOrgName)));
      const isCcOrMarg = isTranscriptOrMarginaliaForUser(letter);

      if (letter.scope === 'INTERNAL') {
        const isInMyOrgHistory =
          Boolean(uOrgId) &&
          (letter.workflowHistory || []).some(
            (ev: any) => String(ev?.actorOrgId || '') === uOrgId || String(ev?.assigneeOrgId || '') === uOrgId,
          );
        if (!isOwner && !isCcOrMarg && !isInMyOrgHistory && letter.assigneeId !== currentUser.id) {
          return false;
        }
        return true;
      }

      // External / official project letters
      if (WorkflowService.isDocumentFinalized(letter)) return true;

      const isReceiverOrg =
        Boolean(uOrgId) &&
        (String(letter.receiverOrgId || '') === uOrgId ||
          (myOrgName && Boolean(letter.receiverOrgName) && letter.receiverOrgName.includes(myOrgName)));
      const isCurrentOrg = Boolean(uOrgId && String(letter.currentOrgId || '') === uOrgId);
      const isAssignee = letter.assigneeId === currentUser.id || letter.receiverUserId === currentUser.id;
      const isInOrgHistory =
        Boolean(uOrgId) &&
        (letter.workflowHistory || []).some(
          (ev: any) => String(ev?.actorOrgId || '') === uOrgId || String(ev?.assigneeOrgId || '') === uOrgId,
        );

      return isOwner || isReceiverOrg || isCurrentOrg || isAssignee || isCcOrMarg || isInOrgHistory;
    });
  }, [letters, selectedProjectId, currentUser, isSystemAdmin, currentOrg]);

  // Helper: Check if a letter belongs to a specific Cartable Folder
  const matchesCartableFolder = (letter: OfficialLetter, folder: CartableFolderId): boolean => {
    if (folder === 'ALL') return true;

    const userOrgId = currentUser?.orgId;
    const userId = currentUser?.id;

    if (folder === 'INBOX_ACTION') {
      const isDirectAssignee = Boolean(userId && (letter.assigneeId === userId || letter.receiverUserId === userId));
      const isIncomingToMyOrg =
        Boolean(userOrgId) &&
        (letter.receiverOrgId === userOrgId || letter.currentOrgId === userOrgId) &&
        letter.ownerOrgId !== userOrgId &&
        letter.status !== WorkflowStatus.DRAFT;
      const hasAvailableWorkflowAction =
        currentUser ? WorkflowService.getAvailableActions(letter as any, currentUser, currentOrg?.type).length > 0 : false;
      return isDirectAssignee || isIncomingToMyOrg || (hasAvailableWorkflowAction && letter.status !== WorkflowStatus.DRAFT);
    }

    if (folder === 'MY_DRAFTS') {
      return letter.status === WorkflowStatus.DRAFT && !isLetterRegisteredInSecretariat(letter);
    }

    if (folder === 'IN_CIRCULATION') {
      return letter.status === WorkflowStatus.IN_REVIEW || letter.status === WorkflowStatus.APPROVED_INTERNAL;
    }

    if (folder === 'SENT_OUTGOING') {
      const isMyOrgSender = isSystemAdmin || (userOrgId && (letter.ownerOrgId === userOrgId || letter.senderOrgId === userOrgId));
      return Boolean(isMyOrgSender && isLetterRegisteredInSecretariat(letter) && !letter.incomingIndicatorNumber);
    }

    if (folder === 'TRANSCRIPTS_MARGINALIA') {
      return isTranscriptOrMarginaliaForUser(letter);
    }

    return true;
  };

  // Compute badge counts for each Cartable Folder
  const folderCounts = useMemo(() => {
    const counts: Record<CartableFolderId, number> = {
      ALL: accessibleLetters.length,
      INBOX_ACTION: 0,
      MY_DRAFTS: 0,
      IN_CIRCULATION: 0,
      SENT_OUTGOING: 0,
      TRANSCRIPTS_MARGINALIA: 0,
    };

    for (const l of accessibleLetters) {
      if (matchesCartableFolder(l, 'INBOX_ACTION')) counts.INBOX_ACTION++;
      if (matchesCartableFolder(l, 'MY_DRAFTS')) counts.MY_DRAFTS++;
      if (matchesCartableFolder(l, 'IN_CIRCULATION')) counts.IN_CIRCULATION++;
      if (matchesCartableFolder(l, 'SENT_OUTGOING')) counts.SENT_OUTGOING++;
      if (matchesCartableFolder(l, 'TRANSCRIPTS_MARGINALIA')) counts.TRANSCRIPTS_MARGINALIA++;
    }

    return counts;
  }, [accessibleLetters, currentUser, currentOrg, isSystemAdmin]);

  // Final filtered letters based on active cartable folder + dropdown filters + search query
  const filteredLetters = useMemo(() => {
    return accessibleLetters.filter(letter => {
      if (!matchesCartableFolder(letter, activeFolder)) return false;
      if (scopeFilter !== 'ALL' && letter.scope !== scopeFilter) return false;
      if (typeFilter !== 'ALL' && letter.letterType !== typeFilter) return false;
      if (statusFilter !== 'ALL' && letter.status !== statusFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchesSubj = (letter.subject || '').toLowerCase().includes(q);
        const matchesNum = (letter.letterNumber || '').toLowerCase().includes(q);
        const matchesInd = (letter.indicatorNumber || '').toLowerCase().includes(q);
        const matchesInInd = (letter.incomingIndicatorNumber || '').toLowerCase().includes(q);
        const matchesRecv = (letter.receiverTitle || '').toLowerCase().includes(q);
        const matchesSender = (letter.senderUserFullName || '').toLowerCase().includes(q);
        const matchesOrg = (letter.senderOrgName || '').toLowerCase().includes(q);
        if (!matchesSubj && !matchesNum && !matchesInd && !matchesInInd && !matchesRecv && !matchesSender && !matchesOrg) {
          return false;
        }
      }

      return true;
    });
  }, [accessibleLetters, activeFolder, scopeFilter, typeFilter, statusFilter, searchQuery]);

  const CARTABLE_FOLDERS: {
    id: CartableFolderId;
    label: string;
    icon: React.ReactNode;
    activeClass: string;
    badgeClass: string;
  }[] = [
    {
      id: 'ALL',
      label: 'همه مکاتبات مجاز',
      icon: <FolderOpen size={15} />,
      activeClass: 'bg-stone-900 text-white border-stone-900 shadow-sm',
      badgeClass: 'bg-stone-200 text-stone-800'
    },
    {
      id: 'INBOX_ACTION',
      label: 'کارتابل ورودی و اقدام من',
      icon: <Inbox size={15} />,
      activeClass: 'bg-amber-600 text-white border-amber-600 shadow-sm',
      badgeClass: 'bg-amber-100 text-amber-900'
    },
    {
      id: 'MY_DRAFTS',
      label: 'پیش‌نویس‌ها (ثبت‌نشده)',
      icon: <FileEdit size={15} />,
      activeClass: 'bg-stone-800 text-amber-300 border-stone-800 shadow-sm',
      badgeClass: 'bg-stone-200 text-stone-700'
    },
    {
      id: 'IN_CIRCULATION',
      label: 'در جریان بررسی و امضا',
      icon: <RefreshCw size={15} />,
      activeClass: 'bg-indigo-600 text-white border-indigo-600 shadow-sm',
      badgeClass: 'bg-indigo-100 text-indigo-800'
    },
    {
      id: 'SENT_OUTGOING',
      label: 'نامه‌های صادره و ثبت‌شده',
      icon: <Send size={15} />,
      activeClass: 'bg-emerald-700 text-white border-emerald-700 shadow-sm',
      badgeClass: 'bg-emerald-100 text-emerald-800'
    },
    {
      id: 'TRANSCRIPTS_MARGINALIA',
      label: 'رونوشت‌ها و هامش‌های من',
      icon: <Share2 size={15} />,
      activeClass: 'bg-purple-700 text-white border-purple-700 shadow-sm',
      badgeClass: 'bg-purple-100 text-purple-800'
    }
  ];

  return (
    <div className="space-y-5">
      {/* Top Header & Smart Cartable Folders */}
      <div className="bg-white rounded-3xl p-5 border border-stone-200 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-black">
              <Mail size={24} />
            </div>
            <div>
              <h2 className="font-black text-stone-800 text-lg md:text-xl flex items-center gap-2">
                <span>کارتابل مکاتبات رسمی، فنی و اداری</span>
                <span className="text-xs bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full font-bold">
                  {filteredLetters.length} نامه
                </span>
              </h2>
              <p className="text-xs text-stone-500 font-bold mt-0.5">
                تفکیک استاندارد دبیرخانه (کارتابل ورودی و اقدام، پیش‌نویس، در جریان امضا، صادره و رونوشت/هامش)
              </p>
            </div>
          </div>

          {canCreateLetter && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => onOpenNewModal('INCOMING_EXTERNAL')}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-emerald-50 text-emerald-800 border border-emerald-200 font-black hover:bg-emerald-600 hover:text-white shadow-2xs transition-all text-xs shrink-0 cursor-pointer"
                title="ثبت نامه وارده دریافتی از سازمان‌های خارج از سامانه و درج مهر ثبت دبیرخانه"
              >
                <Stamp size={15} />
                <span>ثبت نامه وارده (خارج از سامانه)</span>
              </button>
              <button
                onClick={() => onOpenNewModal('OUTGOING')}
                className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-amber-600 text-white font-black hover:bg-stone-900 shadow-md transition-all text-xs shrink-0 cursor-pointer"
              >
                <Plus size={16} />
                <span>تدوین و ارسال نامه رسمی جدید (A4)</span>
              </button>
            </div>
          )}
        </div>

        {/* Smart Cartable Folders Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-2 border-t border-stone-100 no-scrollbar">
          {CARTABLE_FOLDERS.map(folder => {
            const isActive = activeFolder === folder.id;
            const count = folderCounts[folder.id];
            return (
              <button
                key={folder.id}
                type="button"
                onClick={() => setActiveFolder(folder.id)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs font-black border transition-all shrink-0 cursor-pointer ${
                  isActive
                    ? folder.activeClass
                    : 'bg-[#faf8f4] text-stone-700 border-[#e5ded0] hover:bg-stone-100'
                }`}
              >
                {folder.icon}
                <span>{folder.label}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                  isActive ? 'bg-white/20 text-white' : folder.badgeClass
                }`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Secondary Filters and Search */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-stone-100">
          {/* Search Box */}
          <div className="relative">
            <Search size={16} className="absolute right-3 top-3 text-stone-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو در موضوع، شماره نامه، اندیکاتور، گیرنده یا فرستنده..."
              className="w-full bg-[#faf8f4] border border-[#e5ded0] rounded-xl pr-9 pl-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
            />
          </div>

          {/* Scope Filter */}
          <div>
            <select
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value as any)}
              className="w-full bg-[#faf8f4] border border-[#e5ded0] rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
            >
              <option value="ALL">همه دامنه‌ها (درون و برون‌سازمانی)</option>
              <option value="INTERNAL">فقط نامه‌های درون‌سازمانی</option>
              <option value="EXTERNAL">فقط نامه‌های برون‌سازمانی</option>
            </select>
          </div>

          {/* Type Filter */}
          <div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as any)}
              className="w-full bg-[#faf8f4] border border-[#e5ded0] rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
            >
              <option value="ALL">همه انواع نامه‌ها</option>
              <option value="TECHNICAL">نامه‌های فنی و مهندسی</option>
              <option value="ADMINISTRATIVE">نامه‌های اداری و عمومی</option>
              <option value="FINANCIAL">نامه‌های مالی و صورت‌وضعیت</option>
              <option value="CONTRACTUAL">نامه‌های قراردادی و حقوقی</option>
              <option value="WORK_PERMIT_REQUEST">درخواست‌های مجوز کارگاهی</option>
              <option value="SAFETY">نامه‌های ایمنی و بهداشت (HSE)</option>
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="w-full bg-[#faf8f4] border border-[#e5ded0] rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
            >
              <option value="ALL">همه وضعیت‌های گردش کار</option>
              <option value={WorkflowStatus.DRAFT}>پیش‌نویس (DRAFT)</option>
              <option value={WorkflowStatus.IN_REVIEW}>در حال بررسی درون‌سازمانی</option>
              <option value={WorkflowStatus.APPROVED_INTERNAL}>تایید شده درون‌سازمانی</option>
              <option value={WorkflowStatus.SENT_TO_CONSULTANT}>ارسال شده به مشاور</option>
              <option value={WorkflowStatus.SENT_TO_EMPLOYER}>ارسال شده به کارفرما</option>
              <option value={WorkflowStatus.APPROVED_BY_EMPLOYER}>تایید نهایی کارفرما</option>
              <option value={WorkflowStatus.REJECTED}>رد شده / عودت</option>
            </select>
          </div>
        </div>
      </div>

      {/* Letters List / Table */}
      {filteredLetters.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-stone-200 text-stone-400 space-y-3">
          <Mail size={40} className="mx-auto text-stone-300" />
          <div className="font-black text-stone-700 text-base">در این پوشه کارتابل نامه‌ای یافت نشد</div>
          <p className="text-xs text-stone-400 max-w-sm mx-auto">
            با توجه به پوشه انتخابی یا فیلترهای جستجو، نامه‌ای برای نمایش وجود ندارد. می‌توانید پوشه کارتابل را به «همه مکاتبات مجاز» تغییر دهید.
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            {activeFolder !== 'ALL' && (
              <button
                onClick={() => setActiveFolder('ALL')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-100 text-stone-700 font-black hover:bg-stone-200 text-xs cursor-pointer"
              >
                نمایش همه مکاتبات مجاز
              </button>
            )}
            {canCreateLetter && (
              <button
                onClick={() => onOpenNewModal('OUTGOING')}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-amber-50 text-amber-700 font-black hover:bg-amber-100 border border-amber-200 text-xs cursor-pointer"
              >
                <Plus size={14} />
                <span>تدوین نامه رسمی جدید</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-stone-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-[#faf8f4] border-b border-[#e5ded0] text-[11px] font-black text-stone-600">
                  <th className="p-3.5 pr-5">شماره، تاریخ و اندیکاتور</th>
                  <th className="p-3.5">موضوع و عطف / پیرو مکاتبه</th>
                  <th className="p-3.5">دامنه و نوع</th>
                  <th className="p-3.5">فرستنده / سازمان</th>
                  <th className="p-3.5">گیرنده اصلی</th>
                  <th className="p-3.5 text-center">پیوست / رونوشت</th>
                  <th className="p-3.5 text-center">وضعیت گردش کار و مسئول جاری</th>
                  <th className="p-3.5 text-center pl-5">پرونده جامع و عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-xs">
                {filteredLetters.map(letter => {
                  const statusLabel = WorkflowService.getStatusLabel(letter.status);
                  const statusColor = WorkflowService.getStatusColor(letter.status);
                  const isUnread = unreadRecordIds.has(String(letter.id));
                  const hasCcOrMarg = isTranscriptOrMarginaliaForUser(letter);

                  return (
                    <tr
                      key={letter.id}
                      id={`record-${letter.id}`}
                      onClick={() => handleRowClick(letter.id)}
                      onDoubleClick={() => onOpenPreviewModal(letter, 'ACTIONS')}
                      className={`transition-all duration-500 cursor-pointer ${
                        isUnread ? 'bg-amber-100/50 dark:bg-amber-950/30 border-r-4 border-r-amber-500 shadow-xs ring-1 ring-amber-400/30' : ''
                      } ${
                        highlightedRecordId === letter.id
                          ? 'bg-yellow-100/80 dark:bg-yellow-950/50 scale-[1.005] shadow-md z-10 relative ring-2 ring-amber-400'
                          : 'hover:bg-stone-50/80'
                      }`}
                    >
                      {/* Number & Date & Indicator */}
                      <td className="p-3.5 pr-5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-black text-stone-800 text-xs dir-ltr text-right">{letter.letterNumber}</span>
                          {isUnread && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-500/20 text-amber-700 border border-amber-500/30">
                              جدید
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-stone-400 font-bold mt-0.5">{letter.date}</div>
                        <div className="flex flex-col gap-1 mt-1">
                          {letter.indicatorNumber ? (
                            <div className="text-[9px] text-stone-700 bg-stone-100 border border-stone-200 px-1.5 py-0.5 rounded w-fit font-mono font-bold">
                              صادره: {letter.indicatorNumber}
                            </div>
                          ) : !letter.incomingIndicatorNumber ? (
                            <div className="text-[9px] text-amber-700 bg-amber-50 border border-dashed border-amber-300 px-1.5 py-0.5 rounded w-fit font-bold">
                              پیش‌نویس (بدون اندیکاتور)
                            </div>
                          ) : null}
                          {letter.incomingIndicatorNumber && (
                            <div className="text-[9px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded w-fit font-mono font-bold">
                              مهر وارده: {letter.incomingIndicatorNumber}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Subject & Attention To */}
                      <td className="p-3.5 max-w-[320px]">
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRowClick(letter.id);
                            onOpenPreviewModal(letter, 'ACTIONS');
                          }}
                          className="font-black text-stone-800 hover:text-amber-700 transition-colors truncate"
                          title={letter.subject}
                        >
                          {letter.subject}
                        </div>
                        {letter.attentionTo && (
                          <div className="text-[10px] text-stone-500 font-bold truncate mt-0.5" title={letter.attentionTo}>
                            عطف به: {letter.attentionTo}
                          </div>
                        )}
                        {hasCcOrMarg && (
                          <div className="mt-1">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black bg-purple-50 text-purple-700 border border-purple-200">
                              <ClipboardList size={10} />
                              <span>دارای رونوشت/هامش برای شما</span>
                            </span>
                          </div>
                        )}
                      </td>

                      {/* Scope & Type */}
                      <td className="p-3.5">
                        <div className="flex flex-col gap-1 items-start">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                            letter.scope === 'INTERNAL'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : 'bg-purple-50 text-purple-700 border border-purple-200'
                          }`}>
                            {letter.scope === 'INTERNAL' ? (
                              <>
                                <Lock size={10} />
                                <span>درون‌سازمانی</span>
                              </>
                            ) : (
                              <>
                                <Globe size={10} />
                                <span>برون‌سازمانی</span>
                              </>
                            )}
                          </span>
                          <span className="text-[10px] text-stone-500 font-bold">
                            {letter.letterType === 'TECHNICAL' ? 'فنی و مهندسی' :
                             letter.letterType === 'ADMINISTRATIVE' ? 'اداری و عمومی' :
                             letter.letterType === 'FINANCIAL' ? 'مالی و صورت‌وضعیت' :
                             letter.letterType === 'CONTRACTUAL' ? 'قراردادی' :
                             letter.letterType === 'WORK_PERMIT_REQUEST' ? 'مجوز کارگاه' :
                             letter.letterType === 'SAFETY' ? 'ایمنی (HSE)' : 'سایر'}
                          </span>
                        </div>
                      </td>

                      {/* Sender */}
                      <td className="p-3.5">
                        <div className="font-bold text-stone-800">{letter.senderUserFullName}</div>
                        <div className="text-[10px] text-stone-400 font-bold">{letter.senderOrgName}</div>
                      </td>

                      {/* Receiver */}
                      <td className="p-3.5 max-w-[200px]">
                        <div className="font-bold text-stone-800 truncate" title={letter.receiverTitle}>
                          {letter.receiverJobTitle || letter.receiverTitle}
                        </div>
                        {letter.receiverNameTitle && (
                          <div className="text-[10px] text-stone-600 font-bold truncate">{letter.receiverNameTitle}</div>
                        )}
                        {letter.receiverOrgName && (
                          <div className="text-[10px] text-stone-400 truncate">{letter.receiverOrgName}</div>
                        )}
                      </td>

                      {/* Attachments & Transcripts */}
                      <td className="p-3.5 text-center">
                        <div className="flex flex-col items-center gap-1">
                          {letter.attachments && letter.attachments.length > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 font-bold text-[10px]" title={`${letter.attachments.length} فایل پیوست`}>
                              <Paperclip size={11} className="text-amber-600" />
                              <span>{letter.attachments.length} پیوست</span>
                            </span>
                          ) : (
                            <span className="text-stone-300 text-[10px]">بدون پیوست</span>
                          )}
                          {letter.transcripts && letter.transcripts.length > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 font-bold text-[9.5px]">
                              <span>{letter.transcripts.length} رونوشت</span>
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Workflow Status & Current Assignee */}
                      <td className="p-3.5 text-center space-y-1">
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-black inline-block ${statusColor}`}>
                          {statusLabel}
                        </span>
                        <WorkflowCustodyBadge
                          item={letter as any}
                          currentUser={currentUser}
                          userOrgType={currentOrg?.type}
                          showOnlyWhenLockedOrAssigned
                          compact
                        />
                      </td>

                      {/* Actions */}
                      <td className="p-3.5 text-center pl-5 align-middle" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-col items-center justify-center gap-1.5">
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            {/* Dynamic Smart Split-Button Workflow Actions */}
                            <WorkflowActionToolbar
                              item={letter as any}
                              currentUser={currentUser}
                              userOrgType={currentOrg?.type}
                              onAction={(targetLetter, action) => onOpenWorkflowModal(targetLetter, action)}
                            />

                            {/* Primary Unified Dossier Button */}
                            <button
                              onClick={() => {
                                handleRowClick(letter.id);
                                onOpenPreviewModal(letter, 'ACTIONS');
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-stone-900 text-white hover:bg-amber-600 transition-colors flex items-center gap-1 text-[10px] font-black shadow-xs cursor-pointer"
                              title="باز کردن پرونده جامع نامه (برگه A4، اقدام، امضا، هامش و زنجیره عطف/پیرو)"
                            >
                              <Eye size={13} />
                              <span>پرونده نامه</span>
                            </button>
                          </div>

                          <div className="flex items-center justify-center gap-1">
                            {/* Direct Native Browser Print Button */}
                            <button
                              type="button"
                              onClick={() => {
                                printOfficialLetter(letter, activeProject);
                              }}
                              className="p-1.5 rounded-lg bg-stone-100 text-stone-800 hover:bg-amber-100 hover:text-stone-950 transition-colors border border-stone-300 cursor-pointer"
                              title="چاپ رسمی مستقیم با پرینتر مرورگر (A4)"
                            >
                              <Printer size={14} />
                            </button>

                            {/* Direct A4 PDF Download Button */}
                            <button
                              type="button"
                              onClick={() => {
                                void downloadOfficialLetterPdf(letter, activeProject);
                              }}
                              className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors border border-emerald-200 cursor-pointer"
                              title="ذخیره مستقیم PDF رسمی سربرگ نامه (A4)"
                            >
                              <FileDown size={14} />
                            </button>

                            {/* Marginalia Button -> Directly opens Unified Dossier on MARGINALIA tab */}
                            <button
                              onClick={() => {
                                handleRowClick(letter.id);
                                onOpenPreviewModal(letter, 'MARGINALIA');
                              }}
                              className={`p-1.5 rounded-lg transition-colors border relative cursor-pointer ${
                                letter.marginalia && letter.marginalia.length > 0
                                  ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100 font-black shadow-xs'
                                  : 'bg-stone-100 text-stone-700 hover:bg-[#faf8f4] hover:text-amber-700 border-stone-200'
                              }`}
                              title="مشاهده و ثبت هامش و پاراف در پرونده جامع نامه"
                            >
                              <MessageSquare size={14} />
                              {letter.marginalia && letter.marginalia.length > 0 && (
                                <span className="absolute -top-1.5 -right-1.5 bg-amber-600 text-white text-[9px] font-black w-4 h-4 rounded-full flex items-center justify-center border border-white shadow-xs">
                                  {letter.marginalia.length}
                                </span>
                              )}
                            </button>

                            {/* Standard Workflow History Button -> Opens WorkflowHistoryModal like all other modules */}
                            <button
                              onClick={() => {
                                handleRowClick(letter.id);
                                onOpenHistoryModal(letter);
                              }}
                              className="p-1.5 rounded-lg bg-stone-100 text-stone-700 hover:bg-stone-200 transition-colors border border-stone-200 cursor-pointer"
                              title="تاریخچه تغییرات و گردش کار"
                            >
                              <History size={14} />
                            </button>

                            {/* Reply Button - For recipient of external letter */}
                            {(() => {
                              if (!onReplyLetter || !currentUser || letter.scope !== 'EXTERNAL') return null;
                              const isSender = currentUser.orgId === letter.ownerOrgId || currentUser.orgId === letter.senderOrgId || currentUser.id === letter.createdById;
                              if (isSender && !letter.incomingIndicatorNumber) return null;

                              const isRecipient = (letter.receiverOrgId && currentUser.orgId === letter.receiverOrgId) ||
                                (letter.receiverUserId && currentUser.id === letter.receiverUserId) ||
                                (letter.currentOrgId && currentUser.orgId === letter.currentOrgId) ||
                                (!letter.receiverOrgId && (
                                  (letter.status === WorkflowStatus.SENT_TO_CONSULTANT && currentOrg?.type === OrganizationType.CONSULTANT) ||
                                  (letter.status === WorkflowStatus.SENT_TO_EMPLOYER && currentOrg?.type === OrganizationType.EMPLOYER)
                                ));

                              const isSent = letter.status !== WorkflowStatus.DRAFT && letter.status !== WorkflowStatus.APPROVED_INTERNAL && letter.status !== WorkflowStatus.REJECTED;
                              if (!isRecipient || !isSent) return null;

                              return (
                                <button
                                  onClick={() => onReplyLetter(letter)}
                                  className="p-1.5 rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 transition-colors border border-amber-200 shadow-xs cursor-pointer"
                                  title="ثبت نامه پاسخ رسمی (عطف/پیرو خودکار)"
                                >
                                  <Reply size={14} />
                                </button>
                              );
                            })()}

                            {/* Edit / Delete strictly restricted by WorkflowService & Secretariat Registration Rules */}
                            {currentUser && WorkflowService.canEdit(letter as any, currentUser) && (letter.status === WorkflowStatus.DRAFT || currentUser.role === 'SYSTEM_ADMIN') && (
                              <button
                                onClick={() => onOpenEditModal(letter)}
                                className="p-1.5 rounded-lg bg-stone-100 text-stone-700 hover:text-emerald-600 hover:bg-emerald-50 transition-colors shadow-xs cursor-pointer"
                                title="ویرایش در استودیو نامه"
                              >
                                <Edit size={14} />
                              </button>
                            )}

                            {currentUser && (currentUser.role === 'SYSTEM_ADMIN' || (!isLetterRegisteredInSecretariat(letter) && WorkflowService.canDelete(letter as any, currentUser))) && (
                              <button
                                onClick={() => onDeleteLetter(letter.id)}
                                className="p-1.5 rounded-lg bg-stone-100 text-stone-700 hover:text-red-600 hover:bg-red-50 transition-colors shadow-xs cursor-pointer"
                                title="حذف پیش‌نویس"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
