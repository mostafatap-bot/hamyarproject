import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  MessageSquare, Send, Users, User, Calendar, Plus, Trash2, 
  Check, X, FileText, CheckCircle, AlertCircle, AlertTriangle, RefreshCw, 
  Printer, ShieldAlert, Mail, Eye, Download, Reply,
  Edit3, Activity, ScrollText, ChevronLeft, Bell, ArrowLeftCircle, Paperclip,
  ArrowLeft, Building, CheckCircle2, UserCheck, CornerDownLeft, BookOpen, Layers,
  Lock, Info, FileDown, Stamp
} from 'lucide-react';
import { SystemAdminService } from '../services/systemAdminService';
import { Project, WorkflowStatus, WorkflowAction, WorkflowEvent, Notification, OfficialLetter, LetterMarginalia } from '../types';
import { SystemUser, OrganizationType } from '../systemAdminTypes';
import { WorkflowService } from '../services/workflowService';
import { HRService } from '../services/hrService';
import { formatShamsiDate } from '../utils/dateUtils';
import { NotificationService } from '../services/notificationService';
import { DatabaseBackupService } from '../services/databaseBackupService';
import { DocumentCascadeService } from '../services/documentCascadeService';
import { formatUserDisplayFormal, resolveFullUserIdentity, formatSignatureDate } from '../src/utils/userFormatter';
import { WorkflowHistoryParticipants, SignaturePreviewCard } from '../src/components/common/WorkflowIdentityBadges';
import { OfficialLettersList, DossierInitialTab } from '../src/components/communications/OfficialLettersList';
import { SecretariatDashboard } from '../src/components/communications/SecretariatDashboard';
import { OfficialLetterModal, OfficialLetterSavePayload } from '../src/components/communications/OfficialLetterModal';
import { printOfficialLetter, downloadOfficialLetterPdf } from '../src/components/communications/OfficialLetterPrint';
import { buildOfficialLetterReportParts } from '../services/dccOriginPrintDispatcher';
import { OfficialPrintPortal } from '../src/components/common/OfficialPrintPortal';
import { ProjectMeetingsDashboard } from '../src/components/communications/ProjectMeetingsDashboard';
import { ProjectMeetingModal, ProjectMeetingFormState } from '../src/components/communications/ProjectMeetingModal';
import { printMeetingMinutes, MeetingDecisionItem, MeetingAttendeeItem, MeetingPartiesStructure, MeetingOrgSignatures } from '../src/components/communications/MeetingMinutePrint';
import { saveMeetingsStorage, getMeetingsStorage, sanitizeMeetingRecord, safeSetStorage } from '../src/utils/safeStorage';
import { ProjectMessagingDashboard } from '../src/components/communications/ProjectMessagingDashboard';
import { generateNextIndicatorNumber, isLetterRegisteredInSecretariat } from '../src/utils/secretariatUtils';
import { appToast } from '../components/ui';
import { sanitizeReportHtml } from '../services/officialReportTemplate';

interface MeetingDecision {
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
  attendees: string[];
  attendeeList?: MeetingAttendeeItem[];
  absentees?: string[];
  decisions: string[];
  structuredDecisions?: MeetingDecisionItem[];
  nextMeetingDate?: string;
  nextMeetingLocation?: string;
  nextMeetingAgenda?: string;
  nextMeetingAgendas?: string[];
  recordedBy: string;
  notes?: string;
  tags?: string[];
  
  // Standard Workflow fields
  status: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
  isFinalFrozen?: boolean;
  sentToAllAttendees?: boolean;
  sentAt?: string;
  orgSignatures?: MeetingOrgSignatures;
  editorsLog?: string[];

  // Legacy fields (optional)
  approvals?: {
    employerApproved: boolean;
    consultantApproved: boolean;
    contractorApproved: boolean;
  };
  approvalComments?: {
    employerComment?: string;
    consultantComment?: string;
    contractorComment?: string;
  };
}

const MOCK_MEETINGS: MeetingDecision[] = [];

const MOCK_OFFICIAL_LETTERS: OfficialLetter[] = [];

// Workflow Modal Component
interface WorkflowModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  actionType: WorkflowAction | null;
  item: any;
  assignee: string;
  onAssigneeChange: (val: string) => void;
  comment: string;
  onCommentChange: (val: string) => void;
  currentUser: SystemUser | null;
  attachWorkflowSignature: boolean;
  setAttachWorkflowSignature: (val: boolean) => void;
}

const WorkflowModal: React.FC<WorkflowModalProps> = ({
  isOpen, onClose, onConfirm, actionType, item, assignee, onAssigneeChange, comment, onCommentChange, currentUser,
  attachWorkflowSignature, setAttachWorkflowSignature
}) => {
  const users = SystemAdminService.getUsers();
  const orgs = SystemAdminService.getOrganizations();
  
  if (!isOpen || !actionType) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="p-6 border-b border-[#ece5d8] flex justify-between items-center bg-stone-50/50">
          <h3 className="font-black text-stone-800 flex items-center gap-2">
            <ShieldAlert size={20} className="text-amber-600" />
            تایید اقدام: {WorkflowService.getActionLabel(actionType)}
          </h3>
          <button onClick={onClose} className="p-2 hover:bg-white rounded-full transition-colors">
            <X size={20} />
          </button>
        </div>
        
        <div className="p-8 space-y-6">
          {(actionType === 'SUBMIT' || actionType === 'REASSIGN' || actionType === 'APPROVE' || actionType === 'SEND_TO_CONSULTANT' || actionType === 'SEND_TO_EMPLOYER' || actionType === 'SEND_TO_CONTRACTOR' || actionType === 'RETURN_TO_CONSULTANT' || actionType === 'RETURN_TO_CONTRACTOR' || actionType === 'REJECT') && (
            <div className="space-y-2">
              <label className="text-xs font-black text-stone-700 block">انتخاب گیرنده (ارجاع به):</label>
              <select
                value={assignee}
                onChange={(e) => onAssigneeChange(e.target.value)}
                className="w-full bg-[#faf8f4] border border-[#e5ded0] rounded-2xl px-4 py-3 text-sm font-bold text-stone-700 outline-none focus:border-amber-500"
              >
                <option value="">انتخاب کاربر...</option>
                {(() => {
                  const allOrgs = SystemAdminService.getOrganizations();
                  const employerOrgId = allOrgs.find(o => o.type === 'EMPLOYER')?.id || 'org-1';
                  const consultantOrgId = allOrgs.find(o => o.type === 'CONSULTANT')?.id || 'org-2';
                  const contractorOrgId = allOrgs.find(o => o.type === 'CONTRACTOR')?.id || 'org-3';

                  let filtered = users.filter(u => u.isActive !== false && u.id !== currentUser?.id && u.username !== currentUser?.username);

                  // 1. Determine target organization based on action
                  let targetOrgId = currentUser?.orgId;
                  if (actionType === 'SEND_TO_CONSULTANT' || actionType === 'RETURN_TO_CONSULTANT') {
                    targetOrgId = consultantOrgId;
                  } else if (actionType === 'SEND_TO_EMPLOYER') {
                    targetOrgId = employerOrgId;
                  } else if (actionType === 'RETURN_TO_CONTRACTOR' || actionType === 'SEND_TO_CONTRACTOR') {
                    targetOrgId = contractorOrgId;
                  } else if (actionType === 'REJECT') {
                    targetOrgId = currentUser?.orgId;
                  }

                  // 2. Filter users belonging to target organization
                  filtered = filtered.filter(u => u.orgId === targetOrgId);

                  // 3. Apply standard Technical Office hierarchy filtering
                  if (currentUser) {
                    const isSystemAdmin = currentUser.role === 'SYSTEM_ADMIN';
                    if (!isSystemAdmin) {
                      const ut = (currentUser.jobTitle || "").trim();
                      const ul = (currentUser.jobLevel || "").trim();
                      
                      const isCurrentUserPM = currentUser.role === 'ORG_ADMIN' || ut.includes('مدیر پروژه') || ul.includes('مدیر پروژه') || currentUser.username === 'e-pm' || currentUser.id === 'e-pm';
                      const isCurrentUserWorkshopManager = ut.includes('سرپرست کارگاه') || ul.includes('سرپرست کارگاه');
                      
                      const isExpertOrUnitSupervisor = (
                        ut.includes("کارشناس") || ul.includes("کارشناس") ||
                        ut.includes("سرپرست واحد") || ul.includes("سرپرست واحد")
                      );

                      filtered = filtered.filter(u => {
                        if (u.id === currentUser.id || (currentUser.username && u.username === currentUser.username)) {
                          return false;
                        }

                        const isSameOrg = u.orgId === currentUser.orgId;
                        const isTargetPM = u.role === 'ORG_ADMIN' || (u.jobTitle || '').includes('مدیر پروژه') || (u.jobLevel || '').includes('مدیر پروژه') || u.username === 'e-pm' || u.id === 'e-pm';
                        const isTargetWorkshopManager = (u.jobTitle || '').includes('سرپرست کارگاه') || (u.jobLevel || '').includes('سرپرست کارگاه');

                        // Rule: In all organizations, except for the Workshop Manager, no other users should see the Project Manager in the recipient section.
                        // Exception: Project Managers sending to another organization must see the other organization's Project Manager.
                        if (isTargetPM && !isCurrentUserWorkshopManager && !(isCurrentUserPM && !isSameOrg)) {
                          return false;
                        }

                        if (isSameOrg) {
                          if (isExpertOrUnitSupervisor) {
                            // Bypassing PM exclusion for minutes/communications tab to allow standard workflow assignment
                            return true;
                          }
                          if (isCurrentUserPM || isCurrentUserWorkshopManager) {
                            return true;
                          }
                          return !isTargetPM;
                        } else {
                          // Cross-organization visibility (only for Project Managers and Workshop Managers)
                          if (isCurrentUserPM || isCurrentUserWorkshopManager) {
                            return isTargetPM || isTargetWorkshopManager;
                          }
                          return false;
                        }
                      });
                    }
                  }

                  return filtered;
                })().map(u => (
                  <option key={u.id} value={u.id}>
                    {formatUserDisplayFormal(u, orgs.find(o => o.id === u.orgId) || SystemAdminService.getOrganization(u.orgId))}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-black text-stone-700 block">یادداشت و توضیحات:</label>
            <textarea
              value={comment}
              onChange={(e) => onCommentChange(e.target.value)}
              className="w-full bg-[#faf8f4] border border-[#e5ded0] rounded-2xl px-4 py-3 text-sm font-bold text-stone-700 outline-none focus:border-amber-500 min-h-[100px] resize-none"
              placeholder="توضیحات خود را اینجا بنویسید..."
            />
          </div>

          {/* Electronic Signature Toggle & Status Card */}
          {(() => {
            const uTitle = (currentUser?.jobTitle || '').trim();
            const uLevel = (currentUser?.jobLevel || '').trim();
            const isExpertOrUnitSupervisor = (
              uTitle.includes('کارشناس') || uLevel.includes('کارشناس') ||
              uTitle.includes('سرپرست واحد') || uLevel.includes('سرپرست واحد')
            ) && !uTitle.includes('مدیر پروژه') && !uLevel.includes('مدیر پروژه') && !uTitle.includes('سرپرست کارگاه') && !uLevel.includes('سرپرست کارگاه') && currentUser?.role !== 'ORG_MANAGER' && currentUser?.role !== 'ORG_ADMIN' && currentUser?.role !== 'SYSTEM_ADMIN';

            const isInterOrg =
              actionType === "SEND_TO_CONSULTANT" ||
              actionType === "SEND_TO_EMPLOYER" ||
              actionType === "FINAL_APPROVE";

            const isInternalDoc = item?.scope === 'INTERNAL' || !isInterOrg;

            const hrSig = HRService.getUserSignature(currentUser) || currentUser?.signature || HRService.generateDefaultSignature(currentUser);

            return (
              <div className="space-y-2 border-t border-[#e5ded0] pt-4 mt-2" dir="rtl">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={attachWorkflowSignature}
                      onChange={(e) => setAttachWorkflowSignature(e.target.checked)}
                      className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer accent-amber-600"
                    />
                    <span className="text-xs font-bold text-stone-800">
                      درج امضای الکترونیکی در سربرگ و سوابق اقدام
                    </span>
                  </label>
                  {isInterOrg ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                      الزامی (بین‌سازمانی)
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-200">
                      اختیاری (درون‌سازمانی)
                    </span>
                  )}
                </div>

                {attachWorkflowSignature && (
                  <div className="p-3 bg-[#faf8f4] border border-[#e5ded0] rounded-xl">
                    <SignaturePreviewCard user={currentUser} signature={hrSig} />
                  </div>
                )}
              </div>
            );
          })()}

          <div className="flex gap-4 pt-4">
            <button
              onClick={onClose}
              className="flex-1 py-3 rounded-2xl bg-stone-100 text-stone-600 font-bold hover:bg-stone-200 transition-colors"
            >
              انصراف
            </button>
            <button
              onClick={onConfirm}
              className="flex-1 py-3 rounded-2xl bg-amber-600 text-white font-black shadow-lg hover:bg-stone-900 transition-colors"
            >
              تایید و ثبت نهایی
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// Workflow History Modal Component
interface WorkflowHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  history: WorkflowEvent[];
  title: string;
}

const WorkflowHistoryModal: React.FC<WorkflowHistoryModalProps> = ({
  isOpen, onClose, history, title
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[200] flex items-center justify-center p-4 animate-fadeIn" dir="rtl">
      <div className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl max-h-[80vh] flex flex-col text-stone-700">
        <div className="p-6 border-b border-[#ece5d8] flex justify-between items-center bg-[#faf8f4]">
          <h3 className="font-black text-stone-800 flex items-center gap-2 text-sm md:text-base">
            <ScrollText size={20} className="text-stone-600" />
            تاریخچه تغییرات: {title}
          </h3>
          <button onClick={onClose} className="p-2 hover:bg-stone-200 rounded-full transition-colors text-stone-500">
            <X size={20} />
          </button>
        </div>
        
        <div className="p-6 overflow-y-auto flex-1 space-y-4 text-right" dir="rtl">
          {history.length === 0 ? (
            <div className="text-center text-stone-400 py-8 text-sm font-bold">هیچ سابقه‌ای یافت نشد.</div>
          ) : (
            [...history].sort((a, b) => b.timestamp - a.timestamp).map((event, idx) => (
                <div key={event.id} className="flex gap-4 relative">
                  <div className="flex flex-col items-center">
                    <div className={`w-3 h-3 rounded-full z-10 ${
                      event.action === 'APPROVE' ? 'bg-emerald-500' : 
                      event.action === 'REJECT' ? 'bg-red-500' : 'bg-amber-500'
                    }`} />
                    {idx < history.length - 1 && <div className="w-0.5 flex-1 bg-stone-200 my-1" />}
                  </div>
                  <div className="flex-1 pb-6 text-right" dir="rtl">
                    <div className="flex justify-between items-start mb-1">
                      <span className="font-black text-stone-800 text-xs">{WorkflowService.getActionLabel(event.action)}</span>
                      <span className="text-[10px] text-stone-400 font-bold dir-ltr">{new Date(event.timestamp).toLocaleString('fa-IR')}</span>
                    </div>
                    <WorkflowHistoryParticipants event={event} />
                    {event.comment && (
                      <div className="text-[10px] text-stone-600 bg-[#faf8f4] p-2.5 rounded-xl border border-[#ece5d8] italic">
                        "{event.comment}"
                      </div>
                    )}
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[9px] px-2 py-0.5 rounded bg-stone-100 text-stone-500">{WorkflowService.getStatusLabel(event.fromStatus)}</span>
                      <ArrowLeftCircle size={10} className="text-stone-300" />
                      <span className="text-[9px] px-2 py-0.5 rounded bg-stone-100 text-stone-500">{WorkflowService.getStatusLabel(event.toStatus)}</span>
                    </div>
                  </div>
                </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

// --- Marginalia Modal Component ---
interface MarginaliaModalProps {
  isOpen: boolean;
  onClose: () => void;
  letter: OfficialLetter | null;
  currentUser: SystemUser | null;
  onAddMarginalia: (note: string, targetUser?: { id: string; name: string; jobTitle?: string; orgName?: string }) => void;
  isReadOnly?: boolean;
}

const MarginaliaModal: React.FC<MarginaliaModalProps> = ({
  isOpen,
  onClose,
  letter,
  currentUser,
  onAddMarginalia,
  isReadOnly = false
}) => {
  const [note, setNote] = useState('');
  const [targetUserId, setTargetUserId] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);

  const allUsers = useMemo(() => SystemAdminService.getUsers(), []);
  const allOrgs = useMemo(() => SystemAdminService.getOrganizations(), []);

  // Permission calculation for registering new marginalia
  const marginaliaPermission = useMemo(() => {
    if (!currentUser || !letter) {
      return { allowed: false, reason: 'اطلاعات کاربر یا نامه نامعتبر است.' };
    }
    
    // System admin can always register marginalia and has all capabilities active
    if (currentUser.role === 'SYSTEM_ADMIN') {
      return { allowed: true, reason: '' };
    }

    if (isReadOnly) {
      return { 
        allowed: false, 
        reason: 'در بخش دبیرخانه و اندیکاتور، مشاهده سوابق هامش به صورت فقط خواندنی (نمایشی) می‌باشد.' 
      };
    }

    const userOrgId = currentUser.orgId;

    // Internal letter: only members of owner organization
    if (letter.scope === 'INTERNAL') {
      if (letter.ownerOrgId === userOrgId) {
        return { allowed: true, reason: '' };
      }
      return { 
        allowed: false, 
        reason: 'این نامه درون‌سازمانی متعلق به سازمان دیگری است و صرفاً قابل مشاهده می‌باشد.' 
      };
    }

    // External letter:
    if (letter.scope === 'EXTERNAL') {
      const senderOrgId = letter.ownerOrgId || letter.senderOrgId;
      const currentHolderOrgId = letter.currentOrgId || letter.ownerOrgId;

      // When the letter has been sent to another organization and is currently with that organization:
      // Users of the sender organization cannot register marginalia until returned.
      if (senderOrgId === userOrgId && currentHolderOrgId !== userOrgId) {
        return {
          allowed: false,
          reason: 'این نامه به سازمان دیگری ارسال گردیده و در جریان بررسی نزد آن سازمان است. تا زمانی که نامه مجدداً به صورت عودت‌شده به سازمان شما بازگردانده نشود، ثبت هامش جدید برای سازمان فرستنده امکان‌پذیر نبوده و فقط قابل مشاهده است.'
        };
      }

      // If user's org is currently the holder of the letter (e.g. receiver org, or returned to sender org, or initial draft):
      if (currentHolderOrgId === userOrgId) {
        return { allowed: true, reason: '' };
      }

      // Any other third-party org (e.g. transcript only):
      return {
        allowed: false,
        reason: 'این نامه در حال حاضر نزد سازمان شما قرار ندارد و صرفاً جهت استحضار و سوابق قابل مشاهده است.'
      };
    }

    return { allowed: true, reason: '' };
  }, [isReadOnly, currentUser, letter]);

  if (!isOpen || !letter) return null;

  const currentUserOrg = allOrgs.find(o => o.id === currentUser?.orgId);
  const senderDisplay = currentUser 
    ? `${currentUser.fullName}${currentUser.jobTitle ? ` (${currentUser.jobTitle})` : ''} - ${currentUserOrg?.name || 'سازمان مربوطه'}`
    : 'کاربر سیستم';

  const selectedTargetUser = allUsers.find(u => u.id === targetUserId);
  const selectedTargetOrg = selectedTargetUser ? allOrgs.find(o => o.id === selectedTargetUser.orgId) : undefined;

  const quickTemplates = [
    'جهت اقدام و پیگیری لازم',
    'جهت استحضار و اعلام نظر',
    'بررسی طبق مشخصات فنی و ضوابط پیمان و اعلام نتیجه',
    'پیرو مذاکرات، هماهنگی‌های میدانی به عمل آید',
    'ارجاع به واحد فنی جهت بازبینی و گزارش نهایی',
    'موافقت می‌شود، اقدام لازم معمول گردد'
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!marginaliaPermission.allowed) {
      setFormError(marginaliaPermission.reason);
      return;
    }

    if (!note.trim()) {
      setFormError('لطفاً متن هامش (پاراف) را وارد کنید.');
      return;
    }
    
    setFormError(null);
    let targetUserInfo: { id: string; name: string; jobTitle?: string; orgName?: string } | undefined = undefined;
    if (selectedTargetUser) {
      targetUserInfo = {
        id: selectedTargetUser.id,
        name: selectedTargetUser.fullName,
        jobTitle: selectedTargetUser.jobTitle || selectedTargetUser.jobLevel || undefined,
        orgName: selectedTargetOrg?.name || undefined
      };
    } else if (targetUserId === 'ALL') {
      targetUserInfo = {
        id: 'ALL',
        name: 'عمومی / کلیه ارکان و پرسنل مرتبط',
        jobTitle: undefined,
        orgName: undefined
      };
    }

    onAddMarginalia(note.trim(), targetUserInfo);
    setNote('');
    setTargetUserId('');
  };

  const marginaliaList = letter.marginalia || [];

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4 animate-fadeIn" dir="rtl">
      <div className="bg-white rounded-3xl w-full max-w-3xl overflow-hidden shadow-2xl max-h-[92vh] flex flex-col text-stone-700 border border-amber-900/20">
        {/* Modal Header */}
        <div className="p-5 border-b border-[#ece5d8] flex justify-between items-center bg-gradient-to-r from-[#faf8f4] to-[#f4eee4]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-700 shadow-xs">
              <MessageSquare size={22} />
            </div>
            <div>
              <h3 className="font-black text-stone-900 text-sm md:text-base">
                هامش و دستورات ارجاع نامه
              </h3>
              <p className="text-[11px] font-bold text-stone-500 mt-0.5">
                شماره نامه: <span className="font-mono text-amber-800 font-black">{letter.letterNumber}</span> • موضوع: {letter.subject}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-stone-200/70 rounded-full transition-colors text-stone-500">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-6 text-right custom-scrollbar">
          {/* History of Marginalia */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-stone-200/80 pb-2">
              <h4 className="font-black text-xs text-stone-700 flex items-center gap-1.5">
                <ScrollText size={15} className="text-amber-600" />
                سوابق هامش و دستورات ثبت شده بر روی نامه:
              </h4>
              <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full">
                {marginaliaList.length} مورد ثبت شده
              </span>
            </div>

            {marginaliaList.length === 0 ? (
              <div className="text-center py-7 text-stone-400 bg-stone-50 rounded-2xl text-xs font-bold border border-dashed border-stone-200">
                تاکنون هیچ هامشی بر روی این نامه ثبت نشده است. از فرم زیر می‌توانید هامش یا دستور ارجاع جدید ثبت نمایید.
              </div>
            ) : (
              <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1">
                {marginaliaList.map((m, idx) => (
                  <div key={m.id || idx} className="p-4 rounded-2xl bg-gradient-to-br from-[#faf8f4] to-[#f7f2e9] border border-[#e5ded0] shadow-xs space-y-2.5">
                    {/* Header: Sender -> Recipient + Date */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/70 pb-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {/* Sender */}
                        <span className="text-[10px] font-black bg-stone-200/80 text-stone-700 px-2 py-0.5 rounded-md">
                          صادرکننده (از):
                        </span>
                        <span className="text-stone-900 font-black">{m.userName}</span>
                        {m.userJobTitle && <span className="text-stone-600 text-[10px] font-bold">({m.userJobTitle})</span>}
                        {m.orgName && <span className="text-amber-800 text-[10px] font-black">• {m.orgName}</span>}

                        {/* Arrow */}
                        <div className="flex items-center text-amber-600 font-black mx-1 bg-amber-100/80 px-1.5 py-0.5 rounded-md text-[10px]">
                          <ArrowLeft size={12} className="inline ml-0.5" />
                          <span>به:</span>
                        </div>

                        {/* Recipient */}
                        <span className="text-amber-950 font-black">
                          {m.targetUserName || 'عمومی / کلیه همکاران'}
                        </span>
                        {m.targetUserJobTitle && <span className="text-stone-600 text-[10px] font-bold">({m.targetUserJobTitle})</span>}
                        {m.targetOrgName && <span className="text-amber-800 text-[10px] font-black">• {m.targetOrgName}</span>}
                      </div>

                      <div className="text-[10px] font-mono text-stone-600 bg-white px-2.5 py-0.5 rounded-full border border-stone-200 shadow-xs font-bold">
                        {m.date}
                      </div>
                    </div>

                    {/* Note Content */}
                    <div className="bg-white/90 p-3.5 rounded-xl border border-[#ece5d8] text-xs text-stone-800 font-black whitespace-pre-line leading-relaxed shadow-2xs">
                      {m.note}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Marginalia Form (if permitted) OR Read-Only Notice */}
          {marginaliaPermission.allowed ? (
            <form onSubmit={handleSubmit} className="space-y-4 pt-4 border-t border-stone-200">
              <div className="flex items-center justify-between">
                <h4 className="font-black text-xs text-stone-900 flex items-center gap-1.5">
                  <Edit3 size={15} className="text-amber-600" />
                  درج دستور، پاراف و هامش جدید:
                </h4>
              </div>

              {/* Sender & Recipient Box */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 bg-[#faf8f4] p-4 rounded-2xl border border-[#e5ded0]">
                {/* Sender (Current User) */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-black text-stone-600 flex items-center gap-1">
                    <User size={13} className="text-stone-500" />
                    صادرکننده هامش (از):
                  </label>
                  <div className="px-3 py-2 bg-white rounded-xl border border-stone-200 text-xs font-black text-stone-800 truncate shadow-2xs">
                    {senderDisplay}
                  </div>
                </div>

                {/* Target User Selector (Recipient) */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-black text-amber-900 flex items-center gap-1">
                    <UserCheck size={14} className="text-amber-600" />
                    <span>مخاطب هامش / ارجاع‌شونده (به):</span>
                    <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={targetUserId}
                    onChange={(e) => setTargetUserId(e.target.value)}
                    className="w-full px-3 py-2 bg-white rounded-xl border border-amber-300 text-xs font-bold text-stone-800 outline-none focus:ring-2 focus:ring-amber-400 focus:border-amber-500 shadow-2xs"
                  >
                    <option value="">-- انتخاب مخاطب هامش (یا عمومی) --</option>
                    <option value="ALL">عمومی / کلیه ارکان و پرسنل مرتبط پروژه</option>
                    {allOrgs.map(org => {
                      const orgMembers = allUsers.filter(u => u.orgId === org.id);
                      if (orgMembers.length === 0) return null;
                      const orgTypeLabel = org.type === 'EMPLOYER' ? 'کارفرما' : org.type === 'CONSULTANT' ? 'مشاور' : 'پیمانکار';
                      return (
                        <optgroup key={org.id} label={`🏢 سازمان: ${org.name} (${orgTypeLabel})`}>
                          {orgMembers.map(u => (
                            <option key={u.id} value={u.id}>
                              {formatUserDisplayFormal(u, org)}
                            </option>
                          ))}
                        </optgroup>
                      );
                    })}
                  </select>
                </div>
              </div>

              {/* Quick Templates */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-black text-stone-500 flex items-center gap-1">
                  <span>متن‌های آماده و پرکاربرد پاراف (کلیک جهت درج سریع):</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quickTemplates.map((tmpl, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setNote(prev => prev ? `${prev} - ${tmpl}` : tmpl)}
                      className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-amber-100 text-stone-700 hover:text-amber-900 border border-stone-200 transition-colors active:scale-95"
                    >
                      + {tmpl}
                    </button>
                  ))}
                </div>
              </div>

              {/* Text Area */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-black text-stone-700 block">
                  متن دستور، پاراف یا رهنمود هامش:
                </label>
                <textarea
                  value={note}
                  onChange={(e) => {
                    setNote(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  className="w-full bg-[#faf8f4] border border-[#e5ded0] rounded-2xl px-4 py-3 text-xs font-bold text-stone-800 outline-none focus:border-amber-500 min-h-[95px] resize-none shadow-inner"
                  placeholder="دستور، پاراف یا رهنمود رسمی خود را اینجا بنویسید..."
                />
                {formError && (
                  <p className="text-[11px] font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-1.5">
                    {formError}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl bg-stone-100 text-stone-600 font-bold hover:bg-stone-200 transition-colors text-xs"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-amber-600 text-white font-black hover:bg-amber-700 transition-all shadow-md text-xs flex items-center gap-1.5 active:scale-95"
                >
                  <Check size={16} />
                  ثبت و درج هامش بر روی نامه
                </button>
              </div>
            </form>
          ) : (
            <div className="pt-4 border-t border-stone-200">
              <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200/90 flex items-start gap-3 text-amber-950 shadow-xs">
                <div className="w-9 h-9 rounded-xl bg-amber-100/90 border border-amber-300 flex items-center justify-center text-amber-800 shrink-0 mt-0.5">
                  <Lock size={18} />
                </div>
                <div className="text-xs space-y-1 flex-1">
                  <div className="font-black text-amber-950 flex items-center gap-1.5">
                    <span>حالت فقط مشاهده هامش‌های نامه</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-200/70 text-amber-900 rounded-full">غیرفعال برای ثبت جدید</span>
                  </div>
                  <p className="text-[11.5px] font-medium text-amber-900/90 leading-relaxed text-justify">
                    {marginaliaPermission.reason}
                  </p>
                </div>
              </div>
              <div className="flex justify-end pt-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl bg-stone-900 text-white font-bold hover:bg-stone-800 transition-colors text-xs"
                >
                  بستن پنجره
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// --- Unified Letter Dossier Modal Component (پنجره پرونده جامع نامه) ---
interface LetterPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  letter: OfficialLetter | null;
  initialTab?: DossierInitialTab;
  allLetters?: OfficialLetter[];
  project: Project | null;
  currentUser?: SystemUser | null;
  onReply?: (letter: OfficialLetter) => void;
  onSelectRelatedLetter?: (letter: OfficialLetter) => void;
  onOpenWorkflowAction?: (letter: OfficialLetter, action: WorkflowAction) => void;
  onAddMarginaliaDirect?: (
    letterId: string,
    note: string,
    targetUser?: { id: string; name: string; jobTitle?: string; orgName?: string }
  ) => void;
}

const LetterPreviewModal: React.FC<LetterPreviewModalProps> = ({
  isOpen,
  onClose,
  letter,
  initialTab = 'ACTIONS',
  allLetters = [],
  project,
  currentUser,
  onReply,
  onSelectRelatedLetter,
  onOpenWorkflowAction,
  onAddMarginaliaDirect
}) => {
  const [activeDossierTab, setActiveDossierTab] = useState<DossierInitialTab>(initialTab);
  const [margNote, setMargNote] = useState('');
  const [margTargetUserId, setMargTargetUserId] = useState('');
  const [margError, setMargError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveDossierTab(initialTab || 'ACTIONS');
    }
  }, [isOpen, initialTab, letter?.id]);

  const allUsers = useMemo(() => SystemAdminService.getUsers(), [isOpen]);
  const allOrgs = useMemo(() => SystemAdminService.getOrganizations(), [isOpen]);

  const printParts = useMemo(
    () => (isOpen && letter ? buildOfficialLetterReportParts(letter, project || undefined, 'portrait', true) : null),
    [isOpen, letter, project]
  );

  if (!isOpen || !letter) return null;

  const senderOrg = SystemAdminService.getOrganization(letter.senderOrgId);
  const currentUserOrg = currentUser?.orgId ? SystemAdminService.getOrganization(currentUser.orgId) : undefined;
  const projectTitle = project ? project.title : 'پروژه عمرانی';
  const employerName = project?.employerName || (project as any)?.employer || 'کارفرما';
  const contractorName = project?.contractorName || (project as any)?.contractor || 'پیمانکار';

  const priorityLabel =
    letter.priority === 'INSTANT' ? 'آنی' :
    letter.priority === 'VERY_URGENT' ? 'خیلی فوری' :
    letter.priority === 'URGENT' ? 'فوری' : 'عادی';

  const confidentialityLabel =
    letter.confidentiality === 'HIGHLY_CONFIDENTIAL' ? 'به کلی سری' :
    letter.confidentiality === 'CONFIDENTIAL' ? 'محرمانه' : 'عادی';

  const letterTypeLabel =
    letter.letterType === 'TECHNICAL' ? 'نامه فنی و مهندسی' :
    letter.letterType === 'ADMINISTRATIVE' ? 'نامه اداری' :
    letter.letterType === 'FINANCIAL' ? 'نامه مالی و صورت‌وضعیت' :
    letter.letterType === 'CONTRACTUAL' ? 'نامه قراردادی و حقوقی' :
    letter.letterType === 'WORK_PERMIT_REQUEST' ? 'درخواست مجوز کارگاهی' :
    letter.letterType === 'SAFETY' ? 'نامه ایمنی و بهداشت (HSE)' : 'سایر مکاتبات';

  // Extract signatures from workflow history
  const signEvents = (letter.workflowHistory || []).filter(
    ev =>
      ev.action === 'APPROVE' ||
      ev.action === 'FINAL_APPROVE' ||
      ev.action === 'SIGN' ||
      ev.action === 'SUBMIT' ||
      ev.action === 'SEND_TO_CONSULTANT' ||
      ev.action === 'SEND_TO_EMPLOYER' ||
      ev.action === 'SEND_TO_CONTRACTOR' ||
      ev.action === 'RESUBMIT' ||
      Boolean(ev.signature)
  );

  const distinctSignatures: any[] = [];
  const seenActors = new Set<string>();
  for (const ev of [...signEvents].reverse()) {
    const actorKey = ev.actorUserId || ev.actorName;
    if (!seenActors.has(actorKey)) {
      seenActors.add(actorKey);
      const user = allUsers.find(u => u.id === ev.actorUserId || u.fullName === ev.actorName || u.username === ev.actorName);
      const identity = resolveFullUserIdentity({
        userId: ev.actorUserId,
        fullName: ev.actorName,
        jobTitle: ev.actorTitle,
        orgId: ev.actorOrgId,
        orgName: ev.actorOrgName
      });
      distinctSignatures.push({
        id: ev.id,
        actorUserId: ev.actorUserId,
        name: identity.fullName || ev.actorName,
        title: identity.jobTitle || user?.jobTitle || user?.jobLevel || ev.actorTitle || 'کارشناس مسئول',
        orgName: identity.orgName || senderOrg?.name || letter.senderOrgName || '',
        signature: ev.signature,
        date: formatSignatureDate(ev.signatureDate || ev.timestamp),
        role: user?.role
      });
    }
  }

  // Available workflow actions for currentUser
  const availableActions = currentUser
    ? WorkflowService.getAvailableActions(letter as any, currentUser, currentUserOrg?.type)
    : [];

  // Parent & Child letters in correspondence chain
  const parentLetter = letter.parentLetterId
    ? allLetters.find(l => l.id === letter.parentLetterId) || null
    : null;
  const childReplyLetters = allLetters.filter(l => l.parentLetterId === letter.id);

  // Can reply check
  const canReplyToLetter = (() => {
    if (!onReply || !currentUser) return false;
    if (letter.scope === 'INTERNAL') {
      return letter.ownerOrgId === currentUser.orgId && letter.status !== WorkflowStatus.DRAFT;
    }
    const isSender = currentUser.orgId === letter.ownerOrgId || currentUser.orgId === letter.senderOrgId || currentUser.id === letter.createdById;
    if (isSender) return false;
    const isRecipient =
      (letter.receiverOrgId && currentUser.orgId === letter.receiverOrgId) ||
      (letter.receiverUserId && currentUser.id === letter.receiverUserId) ||
      (letter.currentOrgId && currentUser.orgId === letter.currentOrgId) ||
      (!letter.receiverOrgId && (
        (letter.status === WorkflowStatus.SENT_TO_CONSULTANT && currentUserOrg?.type === OrganizationType.CONSULTANT) ||
        (letter.status === WorkflowStatus.SENT_TO_EMPLOYER && currentUserOrg?.type === OrganizationType.EMPLOYER)
      ));
    const isSent = letter.status !== WorkflowStatus.DRAFT && letter.status !== WorkflowStatus.APPROVED_INTERNAL && letter.status !== WorkflowStatus.REJECTED;
    return Boolean(isRecipient && isSent);
  })();

  // Marginalia permission check
  const canWriteMarginalia = (() => {
    if (!currentUser) return false;
    if (currentUser.role === 'SYSTEM_ADMIN') return true;
    const userOrgId = currentUser.orgId;
    if (letter.scope === 'INTERNAL') return letter.ownerOrgId === userOrgId;
    const senderOrgId = letter.ownerOrgId || letter.senderOrgId;
    const currentHolderOrgId = letter.currentOrgId || letter.ownerOrgId;
    if (senderOrgId === userOrgId && currentHolderOrgId !== userOrgId) return false;
    return currentHolderOrgId === userOrgId || letter.receiverOrgId === userOrgId;
  })();

  const quickParaphTemplates = [
    'جهت اقدام و پیگیری لازم',
    'جهت استحضار و اعلام نظر فنی',
    'بررسی طبق مشخصات فنی و ضوابط پیمان (نشریه ۴۳۱۱) و اعلام نتیجه',
    'ارجاع به واحد دفتر فنی جهت بازبینی و تهیه پیش‌نویس پاسخ',
    'موافقت می‌شود، اقدام لازم معمول گردد'
  ];

  const handleInlineMarginaliaSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddMarginaliaDirect) return;
    if (!margNote.trim()) {
      setMargError('لطفاً متن دستور یا هامش (پاراف) را وارد نمایید.');
      return;
    }
    setMargError(null);
    const targetUserObj = allUsers.find(u => u.id === margTargetUserId);
    const targetOrgObj = targetUserObj ? allOrgs.find(o => o.id === targetUserObj.orgId) : undefined;
    const targetPayload = targetUserObj
      ? {
          id: targetUserObj.id,
          name: targetUserObj.fullName,
          jobTitle: targetUserObj.jobTitle || targetUserObj.jobLevel || undefined,
          orgName: targetOrgObj?.name || undefined
        }
      : margTargetUserId === 'ALL'
      ? { id: 'ALL', name: 'عمومی / کلیه ارکان مرتبط پروژه' }
      : undefined;

    onAddMarginaliaDirect(letter.id, margNote.trim(), targetPayload);
    setMargNote('');
    setMargTargetUserId('');
  };

  return (
    <div className="fixed inset-0 bg-stone-950/75 backdrop-blur-md z-[200] flex items-center justify-center p-2 md:p-3 overflow-hidden animate-fadeIn text-right" dir="rtl">
      {printParts && (
        <OfficialPrintPortal
          portalCss={printParts.portalCss}
          bodyHtml={printParts.bodyHtml}
          title={printParts.title}
          enabled={isOpen}
        />
      )}
      <div className="bg-[#f3eee5] rounded-3xl w-full max-w-[1440px] h-[94vh] overflow-hidden shadow-2xl border border-stone-300 flex flex-col">
        
        {/* Top Dossier Header */}
        <div className="px-5 py-3.5 border-b border-stone-800 flex flex-wrap justify-between items-center gap-3 bg-stone-900 text-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-400/30 text-amber-400 flex items-center justify-center">
              <FileText size={20} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-white text-sm md:text-base">پرونده جامع مکاتبه رسمی و گردش کار دبیرخانه</span>
                <span className="text-xs font-mono font-black bg-stone-800 text-amber-300 px-2.5 py-0.5 rounded-lg border border-stone-700 dir-ltr">
                  {letter.letterNumber}
                </span>
                {letter.indicatorNumber ? (
                  <span className="text-[11px] font-mono font-black bg-emerald-500/20 text-emerald-300 px-2.5 py-0.5 rounded-lg border border-emerald-400/30">
                    اندیکاتور صادره: {letter.indicatorNumber}
                  </span>
                ) : !letter.incomingIndicatorNumber ? (
                  <span className="text-[11px] font-black bg-amber-500/20 text-amber-300 px-2.5 py-0.5 rounded-lg border border-amber-400/30">
                    پیش‌نویس (ثبت‌نشده در اندیکاتور)
                  </span>
                ) : null}
                {letter.incomingIndicatorNumber && (
                  <span className="text-[11px] font-mono font-black bg-sky-500/20 text-sky-300 px-2.5 py-0.5 rounded-lg border border-sky-400/30">
                    مهر اندیکاتور وارده: {letter.incomingIndicatorNumber}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-stone-400 font-bold mt-0.5 truncate max-w-2xl">
                موضوع: {letter.subject}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canReplyToLetter && onReply && (
              <button
                onClick={() => {
                  onClose();
                  onReply(letter);
                }}
                className="px-3.5 py-2 bg-amber-500 text-stone-950 rounded-xl hover:bg-amber-400 transition-colors flex items-center gap-1.5 text-xs font-black shadow-sm cursor-pointer"
              >
                <Reply size={15} />
                <span>ثبت نامه پاسخ رسمی (عطف خودکار)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void downloadOfficialLetterPdf(letter, project || undefined)}
              className="px-3.5 py-2 bg-emerald-600 text-white rounded-xl hover:bg-emerald-500 transition-colors flex items-center gap-1.5 text-xs font-black shadow-sm cursor-pointer"
              title="ذخیره مستقیم فایل PDF رسمی سربرگ نامه (A4)"
            >
              <Download size={15} />
              <span>ذخیره مستقیم PDF</span>
            </button>
            <button
              type="button"
              onClick={() => printOfficialLetter(letter, project || undefined)}
              className="px-4 py-2 bg-white text-stone-900 rounded-xl hover:bg-amber-400 transition-colors flex items-center gap-1.5 text-xs font-black shadow-sm cursor-pointer"
              title="چاپ مستقیم از طریق پنجره پرینت مرورگر بدون دانلود (Ctrl+P)"
            >
              <Printer size={15} />
              <span>چاپ رسمی</span>
            </button>
            <button onClick={onClose} className="p-2 hover:bg-stone-800 rounded-full transition-colors text-stone-400 hover:text-white cursor-pointer">
              <X size={20} />
            </button>
          </div>
        </div>

        {/* 2-Column Split Dossier Body */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          
          {/* RIGHT COLUMN: Official A4 Letter Sheet Preview (7 cols on lg) */}
          <div className="lg:col-span-7 overflow-y-auto p-3 sm:p-6 bg-stone-200/75 custom-scrollbar border-l border-stone-300">
            <div className="bg-white rounded-lg shadow-2xl border-2 border-slate-900 p-4 sm:p-6 max-w-[195mm] mx-auto min-h-[260mm] flex flex-col justify-between text-slate-900 text-right leading-relaxed select-text">
              <div>
                {/* 1. System Top Header */}
                <div className="flex items-center justify-between bg-slate-800 text-white px-3 py-1.5 rounded-t-md text-[10px] font-black mb-3">
                  <span>سامانه جامع مدیریت و کنترل پروژه‌های عمرانی (همیار پروژه)</span>
                  <span>سند رسمی مکاتبات و دبیرخانه فنی/اداری (A4)</span>
                </div>

                {/* 2. Letterhead Box */}
                <div className="flex flex-col sm:flex-row justify-between items-center border-[1.5px] border-slate-900 rounded-lg p-3 sm:p-4 mb-3 bg-slate-50/80 gap-3">
                  <div className="text-right flex-[1.2] w-full sm:w-auto">
                    <div className="text-base font-black text-slate-900">{senderOrg?.name || letter.senderOrgName || 'شرکت پروژه'}</div>
                    <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                      {letter.scope === 'INTERNAL' ? 'مکاتبات درون‌سازمانی' : 'مکاتبات رسمی برون‌سازمانی'} ({letterTypeLabel})
                    </div>
                  </div>

                  <div className="text-center flex-1">
                    <div className="text-[13px] font-black text-slate-900">بسمه تعالی</div>
                  </div>

                  <div className="text-right sm:border-r border-slate-300 sm:pr-3 sm:mr-3 text-[11px] flex-1 w-full sm:w-auto space-y-1">
                    <div className="flex justify-start gap-1.5"><span className="font-bold text-slate-500">شماره نامه:</span> <span className="font-black text-slate-900 font-mono dir-ltr">{letter.letterNumber || '---'}</span></div>
                    <div className="flex justify-start gap-1.5"><span className="font-bold text-slate-500">تاریخ:</span> <span className="font-black text-slate-900 font-mono">{letter.date || '---'}</span></div>
                    {letter.indicatorNumber && (
                      <div className="flex justify-start gap-1.5"><span className="font-bold text-slate-500">اندیکاتور صادره:</span> <span className="font-black text-slate-900 font-mono dir-ltr">{letter.indicatorNumber}</span></div>
                    )}
                    {letter.incomingIndicatorNumber && (
                      <div className="flex justify-start gap-1.5"><span className="font-bold text-slate-500">اندیکاتور وارده:</span> <span className="font-black text-emerald-800 font-mono dir-ltr">{letter.incomingIndicatorNumber}</span></div>
                    )}
                    <div className="flex justify-start gap-1.5"><span className="font-bold text-slate-500">پیوست:</span> <span className="font-black text-slate-900">{letter.hasAttachment || (letter.attachments && letter.attachments.length > 0) ? 'دارد' : 'ندارد'}</span></div>
                    <div className="flex justify-start gap-1.5"><span className="font-bold text-slate-500">اولویت / طبقه:</span> <span className="font-black text-slate-900">{priorityLabel} / {confidentialityLabel}</span></div>
                  </div>
                </div>

                {/* Graphical Destination Secretariat Registration Stamp for Incoming Letters */}
                {letter.incomingIndicatorNumber && (
                  <div className="mb-3 p-2.5 rounded-lg border-2 border-dashed border-emerald-700 bg-emerald-50/75 flex flex-wrap items-center justify-between gap-2 text-emerald-950 text-[11px]">
                    <div className="flex items-center gap-1.5 font-black">
                      <Stamp size={15} className="text-emerald-700" />
                      <span>مهر ثبت دبیرخانه مقصد (نامه وارده)</span>
                    </div>
                    <div className="flex items-center gap-4 font-bold">
                      <span>شماره ثبت وارده: <strong className="font-mono dir-ltr text-emerald-800">{letter.incomingIndicatorNumber}</strong></span>
                      <span>تاریخ ثبت ورود: <strong className="font-mono">{letter.incomingRegistrationDate || letter.date || '---'}</strong></span>
                    </div>
                  </div>
                )}

                {/* 3. Project Banner */}
                <div className="bg-slate-50 border border-slate-300 rounded-md p-2 text-[11px] mb-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div><strong className="text-slate-500">عنوان پروژه:</strong> <span className="font-extrabold text-slate-900">{projectTitle}</span></div>
                  <div><strong className="text-slate-500">کارفرما:</strong> <span className="font-extrabold text-slate-900">{employerName}</span></div>
                  <div><strong className="text-slate-500">پیمانکار/مشاور:</strong> <span className="font-extrabold text-slate-900">{contractorName}</span></div>
                </div>

                {/* 4. Recipient & Subject Section */}
                <div className="mb-4 pb-2.5 border-b-[1.5px] border-slate-900 flex flex-col gap-1">
                  {(letter.receiverOrgName || letter.receiverOrgId) ? (
                    <div className="font-black text-sm text-slate-900">
                      {letter.receiverOrgName || SystemAdminService.getOrganization(letter.receiverOrgId || '')?.name || ''}
                    </div>
                  ) : (letter.scope === 'INTERNAL' && senderOrg?.name ? (
                    <div className="font-black text-sm text-slate-900">
                      {senderOrg.name}
                    </div>
                  ) : null)}

                  <div className="font-black text-[13.5px] text-slate-900">
                    {letter.receiverJobTitle || letter.receiverTitle || 'مقام محترم گیرنده'}
                  </div>

                  {letter.receiverNameTitle && (
                    <div className="font-black text-[13px] text-slate-900">
                      {letter.receiverNameTitle}
                    </div>
                  )}

                  <div className="font-black text-[13.5px] text-slate-900 mt-1">
                    موضوع: {letter.subject || 'بدون موضوع'}
                  </div>
                  {letter.attentionTo && (
                    <div className="font-bold text-[11.5px] text-slate-600 mt-0.5">
                      (عطف به / پیرو: {letter.attentionTo})
                    </div>
                  )}
                </div>

                {/* 5. Letter Body Content */}
                <div
                  className="text-slate-800 leading-[2.1] text-justify min-h-[220px] font-normal select-text space-y-2.5"
                  style={{
                    fontFamily: `${letter.fontFamily || 'Vazirmatn'}, Tahoma, sans-serif`,
                    fontSize: letter.fontSize || '14px'
                  }}
                  dangerouslySetInnerHTML={{ __html: sanitizeReportHtml(letter.content || '') }}
                />

                {/* 6. Signatures Section */}
                {letter.scope === 'EXTERNAL' ? (
                  (() => {
                    const pmWmSigs = distinctSignatures.filter(sig => {
                      const t = (sig.title || '').toLowerCase();
                      const isPmWm = t.includes('مدیر پروژه') || t.includes('سرپرست کارگاه') || t.includes('مدیر طرح') || t.includes('سرپرست نظارت') || t.includes('مدیر عامل') || t.includes('رئیس کارگاه') || t.includes('مدیر کارگاه') || sig.role === 'ORG_ADMIN' || sig.role === 'ORG_MANAGER' || sig.role === 'SYSTEM_ADMIN';
                      return isPmWm && Boolean(sig.signature);
                    });

                    const sigsToRender = pmWmSigs.length > 0 ? pmWmSigs : distinctSignatures.filter(s => Boolean(s.signature));

                    if (sigsToRender.length > 0) {
                      return (
                        <div className="flex justify-center gap-10 text-center mt-9 pt-3.5">
                          {sigsToRender.map(sig => (
                            <div key={sig.id} className="flex flex-col items-center justify-between min-h-[110px] min-w-[180px]">
                              <div>
                                <div className="text-[13px] font-black text-slate-900">{sig.title}</div>
                                <div className="text-[12px] font-bold text-slate-700 mt-0.5">{sig.name}</div>
                                <div className="text-[10px] text-slate-500">{sig.orgName}</div>
                              </div>
                              <div className="h-[52px] flex items-center justify-center my-1">
                                {sig.signature ? (
                                  <img src={sig.signature} alt="امضا" className="max-h-[48px] max-w-[130px] object-contain" />
                                ) : (
                                  <div className="text-[10px] text-slate-400 border-b border-dotted border-slate-400 w-[100px] text-center">محل امضا</div>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500 font-mono">تاریخ امضا: {sig.date}</div>
                            </div>
                          ))}
                        </div>
                      );
                    }

                    return (
                      <div className="flex justify-center text-center mt-9 pt-3.5">
                        <div className="flex flex-col items-center justify-between min-h-[100px] min-w-[220px]">
                          <div className="text-[13px] font-black text-slate-900">سرپرست کارگاه / مدیر پروژه</div>
                          <div className="text-[11px] text-slate-600 mt-0.5">{senderOrg?.name || 'سازمان صادرکننده'}</div>
                          <div className="text-[10px] text-slate-400 border-b border-dotted border-slate-300 w-[140px] mt-5">محل امضا و مهر رسمی</div>
                        </div>
                      </div>
                    );
                  })()
                ) : distinctSignatures.length > 0 ? (
                  <div
                    className="grid gap-4 text-center mt-9 pt-3.5"
                    style={{ gridTemplateColumns: `repeat(${Math.min(distinctSignatures.length, 3)}, 1fr)` }}
                  >
                    {distinctSignatures.slice(0, 3).map(sig => (
                      <div key={sig.id} className="flex flex-col items-center justify-between min-h-[110px]">
                        <div>
                          <div className="text-[12px] font-black text-slate-900">{sig.title}</div>
                          <div className="text-[11px] font-bold text-slate-700 mt-0.5">{sig.name}</div>
                          <div className="text-[10px] text-slate-500">{sig.orgName}</div>
                        </div>
                        <div className="h-[52px] flex items-center justify-center my-1">
                          {sig.signature ? (
                            <img src={sig.signature} alt="امضا" className="max-h-[48px] max-w-[130px] object-contain" />
                          ) : (
                            <div className="text-[10px] text-slate-400 border-b border-dotted border-slate-400 w-[100px] text-center">محل امضا</div>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono">تاریخ امضا: {sig.date}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-8 text-center mt-10 pt-3.5">
                    <div className="flex flex-col items-center justify-between min-h-[95px]">
                      <div className="text-[12px] font-black text-slate-900">تنظیم‌کننده / کارشناس مسئول</div>
                      <div className="text-[11px] text-slate-600">{letter.senderUserFullName || 'نام کارشناس'}</div>
                      <div className="text-[10px] text-slate-400 border-b border-dotted border-slate-300 w-[120px] mt-5">محل امضا و مهر</div>
                    </div>
                    <div className="flex flex-col items-center justify-between min-h-[95px]">
                      <div className="text-[12px] font-black text-slate-900">مدیر پروژه / سرپرست کارگاه</div>
                      <div className="text-[11px] text-slate-600">{senderOrg?.name || 'سازمان صادرکننده'}</div>
                      <div className="text-[10px] text-slate-400 border-b border-dotted border-slate-300 w-[120px] mt-5">محل امضا و مهر</div>
                    </div>
                  </div>
                )}

                {/* 7. Transcripts (رونوشت) */}
                {letter.transcripts && letter.transcripts.length > 0 && (
                  <div className="mt-5 pt-2.5 border-t border-dashed border-slate-400 text-[11px] text-slate-700">
                    <div className="font-black text-slate-900 mb-1">رونوشت:</div>
                    <ul className="pr-4 space-y-0.5 list-disc">
                      {letter.transcripts.map(t => (
                        <li key={t.id}>
                          <strong className="font-black text-slate-900">{t.recipientName}</strong>
                          {t.roleOrJobTitle && <span> - {t.roleOrJobTitle}</span>}
                          {t.orgName && <span> ({t.orgName})</span>}
                          {t.note && <span>: {t.note}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* 8. Attachments (پیوست‌ها) */}
                {letter.attachments && letter.attachments.length > 0 && (
                  <div className="mt-3 text-[11px] text-slate-600 flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-slate-900">پیوست‌ها:</span>
                    {letter.attachments.map(a => (
                      <span key={a.id} className="inline-flex items-center gap-1 bg-slate-100 border border-slate-300 rounded px-2 py-0.5 text-[10px] text-slate-700">
                        <Paperclip size={11} className="text-slate-400" />
                        <span>{a.name}</span>
                        {a.dataUrl && (
                          <a href={a.dataUrl} download={a.name} className="text-amber-600 hover:text-amber-800 p-0.5" title="دانلود">
                            <Download size={11} />
                          </a>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* 9. Page Footer */}
              <div className="mt-7 pt-2 border-t border-slate-200 text-[9px] text-slate-400 flex justify-between items-center">
                <div>این سند به‌صورت دیجیتالی در سامانه جامع مدیریت پروژه‌های عمرانی صادر و ثبت گردیده است.</div>
                <div>برگه استاندارد A4</div>
              </div>
            </div>
          </div>

          {/* LEFT COLUMN: Integrated 3-Tab Secretariat Dossier Sidebar (5 cols on lg) */}
          <div className="lg:col-span-5 bg-white flex flex-col overflow-hidden">
            
            {/* 3 Dossier Sidebar Tabs */}
            <div className="grid grid-cols-3 gap-1.5 p-2.5 bg-[#faf8f4] border-b border-[#e5ded0] shrink-0">
              <button
                type="button"
                onClick={() => setActiveDossierTab('ACTIONS')}
                className={`py-2.5 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
                  activeDossierTab === 'ACTIONS'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                }`}
              >
                <CheckCircle2 size={14} />
                <span>اقدام، ارجاع و امضا</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveDossierTab('MARGINALIA')}
                className={`py-2.5 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
                  activeDossierTab === 'MARGINALIA'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                }`}
              >
                <MessageSquare size={14} />
                <span>هامش و پاراف ({(letter.marginalia || []).length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveDossierTab('CHAIN_HISTORY')}
                className={`py-2.5 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
                  activeDossierTab === 'CHAIN_HISTORY'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                }`}
              >
                <Layers size={14} />
                <span>زنجیره و سوابق</span>
              </button>
            </div>

            {/* Sidebar Tab Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
              
              {/* TAB 1: WORKFLOW ACTIONS, ROUTING, SLA & DIGITAL SIGNATURES */}
              {activeDossierTab === 'ACTIONS' && (
                <div className="space-y-4 animate-fadeIn">
                  
                  {/* Status & Current Holder Card */}
                  <div className="p-4 rounded-2xl bg-[#faf8f4] border border-[#e5ded0] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-stone-700">وضعیت جاری در دبیرخانه:</span>
                      <span className={`px-3 py-1 rounded-full text-xs font-black ${WorkflowService.getStatusColor(letter.status)}`}>
                        {WorkflowService.getStatusLabel(letter.status)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-stone-200/70 text-xs">
                      <div className="bg-white p-2.5 rounded-xl border border-stone-200">
                        <div className="text-[10px] font-bold text-stone-400">سازمان صادرکننده:</div>
                        <div className="font-black text-stone-800 mt-0.5">{letter.senderOrgName}</div>
                      </div>
                      <div className="bg-white p-2.5 rounded-xl border border-stone-200">
                        <div className="text-[10px] font-bold text-stone-400">مسئول / اقدام‌کننده فعلی:</div>
                        <div className="font-black text-amber-900 mt-0.5 truncate">
                          {letter.assigneeName || letter.receiverTitle || 'دبیرخانه مقصد'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Available Workflow Action Buttons */}
                  <div className="p-4 rounded-2xl bg-amber-50/50 border border-amber-200/80 space-y-3">
                    <div className="text-xs font-black text-amber-950 flex items-center justify-between">
                      <span>اقدامات رسمی قابل انجام توسط شما:</span>
                      <span className="text-[10px] font-bold text-stone-500">{currentUser?.fullName}</span>
                    </div>

                    {availableActions.length === 0 && !canReplyToLetter ? (
                      <div className="p-3.5 rounded-xl bg-white border border-stone-200 text-xs font-bold text-stone-500 leading-relaxed">
                        در حال حاضر اقدام گردش کار مستقیمی برای نقش شما روی این نامه فعال نیست. می‌توانید از تب «هامش و پاراف» دستور ارجاع ثبت نمایید.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2">
                        {availableActions.map((action) => (
                          <button
                            key={action}
                            type="button"
                            onClick={() => {
                              if (onOpenWorkflowAction) {
                                onOpenWorkflowAction(letter, action);
                              }
                            }}
                            className={`w-full py-2.5 px-4 rounded-xl font-black text-xs flex items-center justify-between shadow-xs transition-all cursor-pointer ${WorkflowService.getActionStyle(action)}`}
                          >
                            <span>{WorkflowService.getActionLabel(action, currentUserOrg?.type)}</span>
                            <ChevronLeft size={16} />
                          </button>
                        ))}

                        {canReplyToLetter && onReply && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onReply(letter);
                            }}
                            className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs flex items-center justify-between shadow-sm transition-all cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5">
                              <Reply size={15} />
                              <span>صدور نامه پاسخ رسمی به این مکاتبه (عطف خودکار)</span>
                            </span>
                            <ChevronLeft size={16} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Digital Signatures Recorded on Letter */}
                  <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-2.5">
                    <div className="text-xs font-black text-stone-800 flex items-center justify-between border-b border-stone-200 pb-2">
                      <span>امضاهای دیجیتال ثبت‌شده روی سند:</span>
                      <span className="text-[10px] font-bold bg-stone-200 text-stone-700 px-2 py-0.5 rounded-full">
                        {distinctSignatures.length} امضا
                      </span>
                    </div>

                    {distinctSignatures.length === 0 ? (
                      <div className="text-center py-4 text-xs font-bold text-stone-400">
                        هنوز امضای دیجیتالی روی این پیش‌نویس ثبت نشده است.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {distinctSignatures.map((sig) => (
                          <div key={sig.id} className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-stone-200 text-xs">
                            <div>
                              <div className="font-black text-stone-900">{sig.name}</div>
                              <div className="text-[10px] font-bold text-stone-500">
                                {sig.title} • {sig.orgName}
                              </div>
                              <div className="text-[9.5px] font-mono text-stone-400 mt-0.5">تاریخ امضا: {sig.date}</div>
                            </div>
                            {sig.signature && (
                              <img src={sig.signature} alt="امضا" className="h-10 max-w-[90px] object-contain border border-stone-100 rounded p-0.5 bg-stone-50" />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                </div>
              )}

              {/* TAB 2: INLINE MARGINALIA & PARAPH (هامش و دستورات ارجاع) */}
              {activeDossierTab === 'MARGINALIA' && (
                <div className="space-y-4 animate-fadeIn">
                  
                  {/* Inline Marginalia Registration Form */}
                  {canWriteMarginalia && onAddMarginaliaDirect ? (
                    <form onSubmit={handleInlineMarginaliaSubmit} className="p-4 rounded-2xl bg-[#faf8f4] border border-[#e5ded0] space-y-3">
                      <div className="text-xs font-black text-stone-900 flex items-center gap-1.5 border-b border-stone-200 pb-2">
                        <Edit3 size={15} className="text-amber-600" />
                        <span>ثبت فوری هامش و دستور ارجاع (پاراف):</span>
                      </div>

                      <div>
                        <label className="text-[11px] font-black text-stone-700 block mb-1">
                          مخاطب هامش / ارجاع‌شونده (به):
                        </label>
                        <select
                          value={margTargetUserId}
                          onChange={(e) => setMargTargetUserId(e.target.value)}
                          className="w-full px-3 py-2 bg-white rounded-xl border border-amber-300 text-xs font-bold text-stone-800 outline-none"
                        >
                          <option value="">-- انتخاب همکار / مخاطب هامش (یا عمومی) --</option>
                          <option value="ALL">عمومی / کلیه ارکان و پرسنل مرتبط پروژه</option>
                          {allOrgs.map(org => {
                            const orgMembers = allUsers.filter(u => u.orgId === org.id);
                            if (orgMembers.length === 0) return null;
                            return (
                              <optgroup key={org.id} label={`🏢 ${org.name}`}>
                                {orgMembers.map(u => (
                                  <option key={u.id} value={u.id}>
                                    {formatUserDisplayFormal(u, org)}
                                  </option>
                                ))}
                              </optgroup>
                            );
                          })}
                        </select>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {quickParaphTemplates.map((tmpl, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setMargNote(prev => prev ? `${prev} - ${tmpl}` : tmpl)}
                            className="text-[10px] font-bold px-2 py-1 rounded-lg bg-white hover:bg-amber-100 text-stone-700 hover:text-amber-900 border border-stone-200 transition-colors cursor-pointer"
                          >
                            + {tmpl}
                          </button>
                        ))}
                      </div>

                      <textarea
                        value={margNote}
                        onChange={(e) => {
                          setMargNote(e.target.value);
                          if (margError) setMargError(null);
                        }}
                        placeholder="متن دستور، پاراف یا رهنمود خود را بنویسید..."
                        className="w-full bg-white border border-stone-300 rounded-xl p-3 text-xs font-bold text-stone-800 outline-none focus:border-amber-500 min-h-[75px] resize-none"
                      />

                      {margError && (
                        <div className="text-[11px] font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-1.5">
                          {margError}
                        </div>
                      )}

                      <button
                        type="submit"
                        className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                      >
                        <Check size={15} />
                        <span>ثبت و ابلاغ هامش روی پرونده نامه</span>
                      </button>
                    </form>
                  ) : (
                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900 flex items-center gap-2">
                      <Lock size={16} className="shrink-0 text-amber-700" />
                      <span>این نامه هم‌اکنون نزد سازمان دیگری در جریان است و سوابق هامش به صورت فقط خواندنی نمایش داده می‌شود.</span>
                    </div>
                  )}

                  {/* Marginalia History List */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-black text-stone-700 flex items-center justify-between">
                      <span>سوابق هامش‌ها و دستورات ثبت‌شده:</span>
                      <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full">
                        {(letter.marginalia || []).length} مورد
                      </span>
                    </div>

                    {(!letter.marginalia || letter.marginalia.length === 0) ? (
                      <div className="text-center py-8 bg-stone-50 rounded-2xl border border-dashed border-stone-200 text-xs font-bold text-stone-400">
                        هنوز هامشی بر روی این نامه ثبت نشده است.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {letter.marginalia.map((m, idx) => (
                          <div key={m.id || idx} className="p-3.5 rounded-2xl bg-[#faf8f4] border border-[#e5ded0] space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] border-b border-stone-200/70 pb-1.5">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-black text-stone-900">{m.userName}</span>
                                {m.userJobTitle && <span className="text-stone-500 text-[10px]">({m.userJobTitle})</span>}
                                <span className="text-amber-700 font-black mx-1">← به:</span>
                                <span className="font-black text-amber-950">{m.targetUserName || 'عمومی / همکاران'}</span>
                              </div>
                              <span className="text-[10px] font-mono font-bold text-stone-500">{m.date}</span>
                            </div>
                            <div className="text-xs font-black text-stone-800 leading-relaxed whitespace-pre-line bg-white p-2.5 rounded-xl border border-stone-200/70">
                              {m.note}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                </div>
              )}

              {/* TAB 3: LETTER CHAIN (عطف/پیرو), CONTRACTUAL LINKS & WORKFLOW AUDIT TIMELINE */}
              {activeDossierTab === 'CHAIN_HISTORY' && (
                <div className="space-y-4 animate-fadeIn">
                  
                  {/* 1. Correspondence Thread / Chain (زنجیره عطف و پیرو) */}
                  <div className="p-4 rounded-2xl bg-[#faf8f4] border border-[#e5ded0] space-y-3">
                    <div className="text-xs font-black text-stone-800 flex items-center gap-1.5 border-b border-stone-200 pb-2">
                      <CornerDownLeft size={15} className="text-amber-600" />
                      <span>درخت زنجیره مکاتبات (نامه‌های عطف، پیرو و پاسخ):</span>
                    </div>

                    {parentLetter ? (
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-black text-stone-500">نامه مرجع (عطف / پیرو):</div>
                        <div
                          onClick={() => onSelectRelatedLetter && onSelectRelatedLetter(parentLetter)}
                          className="p-2.5 rounded-xl bg-white hover:bg-amber-50 border border-stone-200 hover:border-amber-300 transition-all cursor-pointer flex items-center justify-between gap-2"
                        >
                          <div className="truncate">
                            <div className="text-xs font-black text-stone-800 truncate">{parentLetter.subject}</div>
                            <div className="text-[10px] font-mono text-stone-500 mt-0.5">
                              شماره: {parentLetter.letterNumber} • تاریخ: {parentLetter.date}
                            </div>
                          </div>
                          <span className="text-[10px] font-black text-amber-700 shrink-0">مشاهده ←</span>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[11px] font-bold text-stone-400">
                        این نامه آغازگر زنجیره مکاتبه است (فاقد نامه مرجع قبلی).
                      </div>
                    )}

                    {childReplyLetters.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-stone-200/80">
                        <div className="text-[10px] font-black text-emerald-800">
                          نامه‌های پاسخ / پیرو صادرشده برای این نامه ({childReplyLetters.length} مورد):
                        </div>
                        {childReplyLetters.map(replyLet => (
                          <div
                            key={replyLet.id}
                            onClick={() => onSelectRelatedLetter && onSelectRelatedLetter(replyLet)}
                            className="p-2.5 rounded-xl bg-emerald-50/60 hover:bg-emerald-100/70 border border-emerald-200 transition-all cursor-pointer flex items-center justify-between gap-2"
                          >
                            <div className="truncate">
                              <div className="text-xs font-black text-emerald-950 truncate">{replyLet.subject}</div>
                              <div className="text-[10px] font-mono text-emerald-700 mt-0.5">
                                شماره: {replyLet.letterNumber} • تاریخ: {replyLet.date}
                              </div>
                            </div>
                            <span className="text-[10px] font-black text-emerald-800 shrink-0">مشاهده ←</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 2. Full Workflow History Timeline */}
                  <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-3">
                    <div className="text-xs font-black text-stone-800 border-b border-stone-200 pb-2">
                      خط زمانی گردش کار و مهرهای زمانی دبیرخانه:
                    </div>

                    {(!letter.workflowHistory || letter.workflowHistory.length === 0) ? (
                      <div className="text-center py-4 text-xs font-bold text-stone-400">
                        سابقه‌ای ثبت نشده است.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {[...letter.workflowHistory].sort((a, b) => b.timestamp - a.timestamp).map((event) => (
                          <div key={event.id} className="p-3 rounded-xl bg-white border border-stone-200 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="font-black text-stone-800 text-xs">{WorkflowService.getActionLabel(event.action)}</span>
                              <span className="text-[10px] font-mono text-stone-400 dir-ltr">
                                {new Date(event.timestamp).toLocaleString('fa-IR')}
                              </span>
                            </div>
                            <WorkflowHistoryParticipants event={event} />
                            {event.comment && (
                              <div className="text-[11px] font-bold text-stone-600 bg-[#faf8f4] p-2 rounded-lg border border-[#ece5d8]">
                                «{event.comment}»
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                </div>
              )}

            </div>
          </div>

        </div>

      </div>
    </div>
  );
};

interface CommunicationsProps {
  activeSubTab?: string;
  onSubTabChange?: (tabId: string) => void;
}

export default function Communications({ activeSubTab, onSubTabChange }: CommunicationsProps = {}) {
  const mapSubTabToLocal = (tab?: string): 'letters' | 'meetings' | 'chats' => {
    if (tab === 'communications-meetings' || tab === 'meetings') return 'meetings';
    if (tab === 'communications-chats' || tab === 'chats') return 'chats';
    return 'letters';
  };

  const [activeTab, setActiveTab] = useState<'letters' | 'meetings' | 'chats'>(() => {
    if (activeSubTab) return mapSubTabToLocal(activeSubTab);
    return 'letters';
  });

  const handleTabChange = (newTab: 'letters' | 'meetings' | 'chats') => {
    setActiveTab(newTab);
    if (onSubTabChange) {
      onSubTabChange(`communications-${newTab}`);
    }
  };

  useEffect(() => {
    if (activeSubTab) {
      setActiveTab(mapSubTabToLocal(activeSubTab));
    }
  }, [activeSubTab]);
  const [projects, setProjects] = useState<Project[]>(() => {
    try {
      const saved = localStorage.getItem("hamyar_projects");
      return saved && saved !== "undefined" ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });
  const [currentUser, setCurrentUser] = useState<SystemUser | null>(() => SystemAdminService.getCurrentUser());

  const accessibleProjects = useMemo(() => {
    return projects.filter(p => SystemAdminService.canUserAccessProject(p.id, currentUser));
  }, [projects, currentUser]);

  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    const saved = localStorage.getItem("hamyar_selected_project_id");
    if (saved && saved !== "undefined" && saved !== "null") return saved;
    return "1";
  });

  useEffect(() => {
    if (accessibleProjects.length > 0 && !accessibleProjects.some(p => String(p.id) === String(selectedProjectId))) {
      setSelectedProjectId(String(accessibleProjects[0].id));
    }
  }, [accessibleProjects, selectedProjectId]);

  useEffect(() => {
    localStorage.setItem("hamyar_selected_project_id", selectedProjectId);
  }, [selectedProjectId]);

  // Official Letters State
  const [letters, setLetters] = useState<OfficialLetter[]>(() => {
    try {
      const saved = localStorage.getItem('hamyar_official_letters');
      if (saved) {
        const parsed: OfficialLetter[] = JSON.parse(saved);
        const existingIds = new Set(parsed.map(l => l.id));
        const merged = [...parsed];
        for (const mock of MOCK_OFFICIAL_LETTERS) {
          if (!existingIds.has(mock.id)) {
            merged.push(mock);
          }
        }
        return merged;
      }
      localStorage.setItem('hamyar_official_letters', JSON.stringify(MOCK_OFFICIAL_LETTERS));
      return MOCK_OFFICIAL_LETTERS;
    } catch (e) {
      return MOCK_OFFICIAL_LETTERS;
    }
  });

  const isSystemAdmin = currentUser?.role === 'SYSTEM_ADMIN';

  const [isLetterModalOpen, setIsLetterModalOpen] = useState(false);
  const [editingLetter, setEditingLetter] = useState<OfficialLetter | null>(null);
  const [meetings, setMeetings] = useState<MeetingDecision[]>([]);

  // In-app Toast feedback (iframe-safe replacement for window.alert)
  const [commToast, setCommToast] = useState<{ text: string; type: 'error' | 'success' | 'info' } | null>(null);
  const showCommToast = (text: string, type: 'error' | 'success' | 'info' = 'info') => {
    if (type === 'success') appToast.success(text);
    else if (type === 'error') appToast.error(text);
    else appToast.info(text);
    setCommToast(null);
  };

  // Unified dual-key persistence helper for Official Letters
  const persistLettersToStorage = (updatedLetters: OfficialLetter[]) => {
    setLetters(updatedLetters);
    safeSetStorage('hamyar_official_letters', updatedLetters);
    safeSetStorage('hamyar_communications_letters', updatedLetters);
    try {
      localStorage.setItem('hamyar_official_letters', JSON.stringify(updatedLetters));
      localStorage.setItem('hamyar_communications_letters', JSON.stringify(updatedLetters));
    } catch {}
    window.dispatchEvent(new Event('letters-updated'));
    window.dispatchEvent(new Event('communications-updated'));
  };

  // Simulated current user
  const [simulatedUser, setSimulatedUser] = useState<{ id: string, name: string, role: 'EMPLOYER' | 'CONSULTANT' | 'CONTRACTOR' | 'SYSTEM_ADMIN', orgName: string }>({
    id: 'e-pm',
    name: 'مهندس رضایی',
    role: 'EMPLOYER',
    orgName: 'شرکت مهندسی الف'
  });

  const [userOrgType, setUserOrgType] = useState<OrganizationType | undefined>(undefined);
  const [orgUsers, setOrgUsers] = useState<SystemUser[]>([]);
  const [editingMeeting, setEditingMeeting] = useState<MeetingDecision | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [workflowModalOpen, setWorkflowModalOpen] = useState(false);
  const [workflowItem, setWorkflowItem] = useState<any>(null);
  const [workflowActionType, setWorkflowActionType] = useState<WorkflowAction | null>(null);
  const [workflowAssignee, setWorkflowAssignee] = useState("");
  const [workflowComment, setWorkflowComment] = useState("");
  const [attachWorkflowSignature, setAttachWorkflowSignature] = useState(true);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyItem, setHistoryItem] = useState<any>(null);

  // Marginalia Modal States
  const [isMarginaliaModalOpen, setIsMarginaliaModalOpen] = useState(false);
  const [marginaliaLetter, setMarginaliaLetter] = useState<OfficialLetter | null>(null);
  const [marginaliaReadOnly, setMarginaliaReadOnly] = useState(false);

  // Preview Modal States
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
  const [previewLetter, setPreviewLetter] = useState<OfficialLetter | null>(null);
  const [dossierInitialTab, setDossierInitialTab] = useState<DossierInitialTab>('ACTIONS');
  const [letterModalMode, setLetterModalMode] = useState<'OUTGOING' | 'INCOMING_EXTERNAL'>('OUTGOING');

  // Communications-specific Notifications State
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [highlightedRecordId, setHighlightedRecordId] = useState<string | null>(null);
  const unreadCount = React.useMemo(
    () => notifications.filter((n) => n.status === "UNREAD").length,
    [notifications]
  );

  // Load user communications-specific notifications
  useEffect(() => {
    if (currentUser) {
      setNotifications(
        NotificationService.getUserNotifications(currentUser.id).filter(
          (n) => n.module === "COMMUNICATIONS"
        ),
      );
    }
  }, [currentUser]);

  // Listen for notification updates
  useEffect(() => {
    const handleNotificationUpdate = () => {
      if (currentUser) {
        setNotifications(
          NotificationService.getUserNotifications(currentUser.id).filter(
            (n) => n.module === "COMMUNICATIONS"
          ),
        );
      }
    };
    window.addEventListener("notification-updated", handleNotificationUpdate);
    return () =>
      window.removeEventListener(
        "notification-updated",
        handleNotificationUpdate,
      );
  }, [currentUser]);

  // Listen for real-time document sync events from server / other online users
  useEffect(() => {
    const handleRemoteDataSync = () => {
      try {
        const rawLetters = localStorage.getItem('hamyar_official_letters');
        if (rawLetters) {
          const parsed = JSON.parse(rawLetters);
          if (Array.isArray(parsed)) {
            setLetters(parsed);
          }
        }
        const rawMeetings = localStorage.getItem('hamyar_communications_meetings') || localStorage.getItem('hamyar_meetings');
        if (rawMeetings) {
          const parsedM = JSON.parse(rawMeetings);
          if (Array.isArray(parsedM)) {
            setMeetings(parsedM);
          }
        }
      } catch (e) {
        console.warn('Error reloading communications from storage:', e);
      }
    };

    window.addEventListener('communications-updated', handleRemoteDataSync);
    window.addEventListener('meetings-updated', handleRemoteDataSync);
    window.addEventListener('hamyar_remote_sync_completed', handleRemoteDataSync);

    return () => {
      window.removeEventListener('communications-updated', handleRemoteDataSync);
      window.removeEventListener('meetings-updated', handleRemoteDataSync);
      window.removeEventListener('hamyar_remote_sync_completed', handleRemoteDataSync);
    };
  }, []);

  // Listen for project change event
  useEffect(() => {
    const handleProjectChanged = (e?: Event) => {
      const customEvent = e as CustomEvent<{ projectId: string }>;
      const newProjId = customEvent?.detail?.projectId || localStorage.getItem("hamyar_selected_project_id");
      if (newProjId) {
        setSelectedProjectId(newProjId);
      }
    };
    window.addEventListener("project-changed", handleProjectChanged);
    return () => window.removeEventListener("project-changed", handleProjectChanged);
  }, []);

  // Listen for URL query parameters on mount or navigation
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const recId = params.get('recordId');
    const tab = params.get('tab');
    const projId = params.get('projectId');
    if (projId) {
      setSelectedProjectId(projId);
    }
    if (tab === 'chats' || tab === 'communications-chats') {
      handleTabChange('chats');
      if (recId) {
        setHighlightedRecordId(recId);
        setTimeout(() => {
          setHighlightedRecordId(null);
          window.history.replaceState({}, '', window.location.pathname);
        }, 3500);
      }
      return;
    }
    if (recId) {
      const targetLetter = letters.find((l) => l.id === recId);
      if (targetLetter) {
        handleTabChange('letters');
        setHighlightedRecordId(recId);
        setTimeout(() => {
          const el = document.getElementById(`record-${recId}`);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 200);
        setTimeout(() => {
          setHighlightedRecordId(null);
          window.history.replaceState({}, '', window.location.pathname);
        }, 3500);
        return;
      }
      const targetMeeting = meetings.find((m) => m.id === recId);
      if (targetMeeting) {
        handleTabChange('meetings');
        setHighlightedRecordId(recId);
        setTimeout(() => {
          const el = document.getElementById(`record-${recId}`);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 200);
        setTimeout(() => {
          setHighlightedRecordId(null);
          window.history.replaceState({}, '', window.location.pathname);
        }, 3500);
      }
    }
  }, [letters, meetings]);

  // Listen for global notification clicks to navigate to specific letter, meeting, or chat
  useEffect(() => {
    const handleGlobalClick = (e: Event) => {
      const customEvent = e as CustomEvent<Notification>;
      const mod = customEvent.detail?.module;
      if (
        customEvent.detail &&
        (mod === "COMMUNICATIONS" || mod === "COMMUNICATIONS_MEETINGS" || mod === "COMMUNICATIONS_CHATS" || mod === "CHATS")
      ) {
        handleNotificationClick(customEvent.detail);
      }
    };
    window.addEventListener("hamyar-notification-clicked", handleGlobalClick);
    return () => {
      window.removeEventListener("hamyar-notification-clicked", handleGlobalClick);
    };
  }, [letters, meetings, currentUser]);

  const handleNotificationClick = (notification: Notification) => {
    if (currentUser) {
      if (
        notification.projectId &&
        currentUser.projectIds &&
        !currentUser.projectIds.includes(notification.projectId)
      ) {
        NotificationService.markAsRead(notification.id);
        showCommToast("دسترسی به این پروژه برای شما مجاز نیست.", "error");
        return;
      }
    }

    if (
      notification.module === 'COMMUNICATIONS_CHATS' ||
      notification.module === 'CHATS' ||
      (notification.deepLink && notification.deepLink.includes('tab=chats'))
    ) {
      NotificationService.markAsRead(notification.id);
      if (notification.recordId && currentUser) {
        NotificationService.markRecordAsRead(notification.recordId, currentUser.id);
      }
      setShowNotifications(false);
      if (notification.projectId) setSelectedProjectId(notification.projectId);
      handleTabChange('chats');
      setHighlightedRecordId(notification.recordId);
      setTimeout(() => setHighlightedRecordId(null), 3500);
      return;
    }

    // Check if letter exists
    const targetLetter = letters.find((l) => l.id === notification.recordId);
    if (targetLetter) {
      NotificationService.markAsRead(notification.id);
      if (notification.recordId && currentUser) {
        NotificationService.markRecordAsRead(notification.recordId, currentUser.id);
      }
      setShowNotifications(false);
      if (notification.projectId) setSelectedProjectId(notification.projectId);
      handleTabChange('letters');
      setHighlightedRecordId(notification.recordId);
      setTimeout(() => {
        const el = document.getElementById(`record-${notification.recordId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 200);
      setTimeout(() => setHighlightedRecordId(null), 3500);
      return;
    }

    const meeting = meetings.find((m) => m.id === notification.recordId);
    if (!meeting) {
      NotificationService.markAsRead(notification.id);
      showCommToast("این آیتم دیگر در دسترس نیست یا حذف شده است.", "error");
      return;
    }

    // Mark as read
    NotificationService.markAsRead(notification.id);
    if (notification.recordId && currentUser) {
      NotificationService.markRecordAsRead(notification.recordId, currentUser.id);
    }
    setShowNotifications(false);

    // Set project ID and tab without opening viewing popup
    if (notification.projectId) {
      setSelectedProjectId(notification.projectId);
    }
    handleTabChange('meetings');
    setHighlightedRecordId(notification.recordId);

    setTimeout(() => {
      const el = document.getElementById(`record-${notification.recordId}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 200);

    // Remove highlight after 3.5 seconds
    setTimeout(() => {
      setHighlightedRecordId(null);
    }, 3500);
  };

  const handleMarkAllRead = () => {
    if (currentUser) {
      notifications.forEach((n) => {
        if (n.status === "UNREAD") {
          NotificationService.markAsRead(n.id);
        }
      });
    }
  };

  const openWorkflowModal = (item: any, action: WorkflowAction) => {
    setWorkflowItem(item);
    setWorkflowActionType(action);
    setWorkflowAssignee("");
    setWorkflowComment("");
    setAttachWorkflowSignature(true);
    setWorkflowModalOpen(true);
  };

  const handleWorkflowAction = () => {
    if (!workflowItem || !workflowActionType || !currentUser) return;

    try {
      // Determine target org ID for inter-org actions
      let targetOrgId: string | undefined = undefined;
      const allOrgs = SystemAdminService.getOrganizations();
      const employerOrgId = allOrgs.find(o => o.type === 'EMPLOYER')?.id || 'org-1';
      const consultantOrgId = allOrgs.find(o => o.type === 'CONSULTANT')?.id || 'org-2';
      const contractorOrgId = allOrgs.find(o => o.type === 'CONTRACTOR')?.id || 'org-3';

      if (workflowActionType === 'SEND_TO_CONSULTANT') {
        targetOrgId = consultantOrgId;
      } else if (workflowActionType === 'SEND_TO_EMPLOYER') {
        targetOrgId = employerOrgId;
      } else if (workflowActionType === 'SEND_TO_CONTRACTOR') {
        targetOrgId = contractorOrgId;
      } else if (workflowActionType === 'RETURN_TO_CONTRACTOR') {
        targetOrgId = contractorOrgId;
      } else if (workflowActionType === 'RETURN_TO_CONSULTANT') {
        targetOrgId = consultantOrgId;
      } else if (workflowActionType === 'REJECT') {
        targetOrgId = currentUser?.orgId;
      }

      const assigneeUser = SystemAdminService.getUsers().find(u => u.id === workflowAssignee);
      const assigneeOrg = assigneeUser?.orgId ? SystemAdminService.getOrganization(assigneeUser.orgId) : undefined;
      const assigneeNameWithTitle = assigneeUser
        ? formatUserDisplayFormal(assigneeUser, assigneeOrg)
        : undefined;

      const updatedItemRaw = WorkflowService.performAction(
        workflowItem as any,
        workflowActionType,
        currentUser,
        {
          assigneeId: workflowAssignee,
          assigneeName: assigneeNameWithTitle,
          comment: workflowComment,
          targetOrgId: targetOrgId,
          attachSignature: attachWorkflowSignature,
          signature: attachWorkflowSignature ? (HRService.getUserSignature(currentUser) || currentUser?.signature || HRService.generateDefaultSignature(currentUser)) : undefined
        }
      );

      // Check if the item is an Official Letter
      const isLetter = !!(workflowItem.letterNumber || workflowItem.scope);
      if (isLetter) {
        const updatedLetter = updatedItemRaw as unknown as OfficialLetter;
        if (updatedLetter) {
          if (!updatedLetter.assigneeId) {
            updatedLetter.assigneeName = undefined;
          } else {
            updatedLetter.assigneeName = assigneeNameWithTitle;
          }

          // Standard Secretariat Rule: Assign sequential Indicator Number upon official submission/approval out of DRAFT
          if (updatedLetter.status !== WorkflowStatus.DRAFT && !updatedLetter.indicatorNumber) {
            updatedLetter.indicatorNumber = generateNextIndicatorNumber(letters, 'IND');
            updatedLetter.registeredAt = updatedLetter.registeredAt || Date.now();
          }

          // If external letter is sent across organizations, assign incoming secretariat indicator number for destination org
          const isInterOrgSend =
            workflowActionType === 'SEND_TO_CONSULTANT' ||
            workflowActionType === 'SEND_TO_EMPLOYER' ||
            workflowActionType === 'SEND_TO_CONTRACTOR';
          if (isInterOrgSend && !updatedLetter.incomingIndicatorNumber) {
            updatedLetter.incomingIndicatorNumber = generateNextIndicatorNumber(letters, 'IN');
            updatedLetter.incomingRegistrationDate = new Date().toLocaleDateString('fa-IR');
          }
        }
        const updatedLetters = letters.map(l => l.id === updatedLetter.id ? updatedLetter : l);
        persistLettersToStorage(updatedLetters);
        if (previewLetter?.id === updatedLetter.id) {
          setPreviewLetter(updatedLetter);
        }
        showCommToast(`اقدام «${WorkflowService.getActionLabel(workflowActionType)}» با موفقیت ثبت گردید.`, 'success');
      } else {
        const updatedItem = updatedItemRaw as unknown as MeetingDecision;

        if (updatedItem) {
          if (!updatedItem.assigneeId) {
            updatedItem.assigneeName = undefined;
          } else {
            updatedItem.assigneeName = assigneeNameWithTitle;
          }

          if (!updatedItem.approvals) {
            updatedItem.approvals = { employerApproved: false, consultantApproved: false, contractorApproved: false };
          }
          if (!updatedItem.approvalComments) {
            updatedItem.approvalComments = { employerComment: '', consultantComment: '', contractorComment: '' };
          }

          // Reset approvals if unfreezing or returning
          if (workflowActionType === 'UNFREEZE_BY_VARIATION') {
            updatedItem.approvals.employerApproved = false;
          } else if (workflowActionType === 'RETURN_TO_CONSULTANT') {
            updatedItem.approvals.consultantApproved = false;
          } else if (workflowActionType === 'RETURN_TO_CONTRACTOR') {
            updatedItem.approvals.contractorApproved = false;
          } else if (workflowActionType === 'FINAL_APPROVE') {
              // Also automatically set approval if final approve
              const currentOrgType = allOrgs.find(o => o.id === currentUser.orgId)?.type;
              if (currentOrgType === 'EMPLOYER') updatedItem.approvals.employerApproved = true;
              if (currentOrgType === 'CONSULTANT') updatedItem.approvals.consultantApproved = true;
              if (currentOrgType === 'CONTRACTOR') updatedItem.approvals.contractorApproved = true;
          }
        }

        const updatedMeetings = meetings.map(m => m.id === updatedItem.id ? updatedItem : m);
        setMeetings(updatedMeetings);
        saveMeetingsStorage(updatedMeetings);
        
        if (activeMeetingDetail?.id === updatedItem.id) {
          setActiveMeetingDetail(updatedItem);
        }
        showCommToast(`اقدام گردش کار صورت‌جلسه با موفقیت ثبت شد.`, 'success');
      }

      setWorkflowModalOpen(false);
      setWorkflowItem(null);
      setWorkflowActionType(null);
    } catch (error: any) {
      showCommToast(error?.message || 'خطا در انجام عملیات گردش کار', 'error');
    }
  };

  // Official Letter CRUD Handlers (Supports Outgoing DRAFT / SUBMIT_FOR_SIGNATURE / SIGN_AND_ISSUE + Incoming External REGISTER_INCOMING)
  const handleSaveLetter = (letterData: OfficialLetterSavePayload) => {
    const mode = letterData.submissionMode || (letterData.sendDirectly ? 'SIGN_AND_ISSUE' : 'DRAFT');
    const isDirectIssue = mode === 'SIGN_AND_ISSUE';
    const isSubmitForSignature = mode === 'SUBMIT_FOR_SIGNATURE';
    const isRegisterIncoming = mode === 'REGISTER_INCOMING';
    const shouldAttachSig = letterData.attachDigitalSignature !== false && !isRegisterIncoming;
    const targetSignatoryUserId = letterData.targetSignatoryUserId;

    const cleanedData: Partial<OfficialLetter> = { ...letterData };
    delete (cleanedData as any).sendDirectly;
    delete (cleanedData as any).submissionMode;
    delete (cleanedData as any).targetSignatoryUserId;
    delete (cleanedData as any).attachDigitalSignature;
    delete (cleanedData as any).isIncomingExternal;

    const allOrgs = SystemAdminService.getOrganizations();
    const allUsers = SystemAdminService.getUsers();
    const currentUserOrg = currentUser?.orgId ? allOrgs.find(o => o.id === currentUser.orgId) : undefined;
    const targetReceiverOrg = cleanedData.receiverOrgId ? allOrgs.find(o => o.id === cleanedData.receiverOrgId) : undefined;

    // Resolve digital signature image for currentUser
    const userSigImg = (currentUser && shouldAttachSig)
      ? (HRService.getUserSignature(currentUser) || currentUser.signature || HRService.generateDefaultSignature(currentUser))
      : undefined;

    // Resolve status & assignee based on submissionMode
    let targetStatus: WorkflowStatus = WorkflowStatus.DRAFT;
    let targetAssigneeId: string | undefined = cleanedData.receiverUserId;
    let targetAssigneeName: string | undefined = cleanedData.receiverUserName;

    if (isRegisterIncoming) {
      targetStatus = WorkflowStatus.IN_REVIEW;
    } else if (isSubmitForSignature) {
      targetStatus = WorkflowStatus.IN_REVIEW;
      const sigMgr = targetSignatoryUserId ? allUsers.find(u => u.id === targetSignatoryUserId) : undefined;
      if (sigMgr) {
        targetAssigneeId = sigMgr.id;
        targetAssigneeName = formatUserDisplayFormal(sigMgr, currentUserOrg);
      }
    } else if (isDirectIssue) {
      if (cleanedData.scope === 'EXTERNAL') {
        targetStatus = targetReceiverOrg?.type === OrganizationType.EMPLOYER
          ? WorkflowStatus.SENT_TO_EMPLOYER
          : WorkflowStatus.SENT_TO_CONSULTANT;
      } else {
        targetStatus = WorkflowStatus.IN_REVIEW;
      }
    }

    const createWorkflowEventForSubmission = (fromStat: WorkflowStatus, toStat: WorkflowStatus): WorkflowEvent | null => {
      if (!currentUser || mode === 'DRAFT') return null;
      const actionType: WorkflowAction = isRegisterIncoming
        ? 'SUBMIT'
        : isSubmitForSignature
        ? 'SUBMIT'
        : cleanedData.scope === 'EXTERNAL'
        ? (targetReceiverOrg?.type === OrganizationType.EMPLOYER ? 'SEND_TO_EMPLOYER' : 'SEND_TO_CONSULTANT')
        : 'SUBMIT';

      return {
        id: 'ev_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        action: actionType,
        fromStatus: fromStat,
        toStatus: toStat,
        actorName: currentUser.fullName,
        actorUserId: currentUser.id,
        actorTitle: currentUser.jobTitle || currentUser.jobLevel || 'کارشناس',
        actorOrgId: currentUser.orgId,
        actorOrgName: currentUserOrg?.name,
        assigneeUserId: targetAssigneeId,
        assigneeName: targetAssigneeName,
        assigneeOrgId: isSubmitForSignature || isRegisterIncoming ? currentUser.orgId : cleanedData.receiverOrgId,
        assigneeOrgName: isSubmitForSignature || isRegisterIncoming ? currentUserOrg?.name : cleanedData.receiverOrgName,
        comment: isRegisterIncoming
          ? 'ثبت نامه وارده در دفتر اندیکاتور دبیرخانه و ارجاع به کارتابل مسئول اقدام'
          : isSubmitForSignature
          ? 'تنظیم پیش‌نویس و ارسال جهت بررسی و امضای رسمی سرپرست کارگاه / مدیر پروژه'
          : 'امضای دیجیتال، ثبت در دفتر اندیکاتور و ارسال رسمی نامه',
        timestamp: Date.now(),
        signature: userSigImg,
        signatureDate: userSigImg ? new Date().toLocaleDateString('fa-IR') : undefined
      };
    };

    let savedLetterItem: OfficialLetter;
    let updatedLetters: OfficialLetter[];

    if (editingLetter && editingLetter.id) {
      updatedLetters = letters.map(l => {
        if (l.id === editingLetter.id) {
          const merged: OfficialLetter = { ...l, ...cleanedData } as OfficialLetter;
          if (isSubmitForSignature) {
            merged.status = WorkflowStatus.IN_REVIEW;
            merged.assigneeId = targetAssigneeId;
            merged.assigneeName = targetAssigneeName;
            const ev = createWorkflowEventForSubmission(l.status, WorkflowStatus.IN_REVIEW);
            if (ev) {
              merged.workflowHistory = [...(merged.workflowHistory || []), ev];
            }
          } else if (isDirectIssue) {
            merged.indicatorNumber = merged.indicatorNumber || generateNextIndicatorNumber(letters, 'IND');
            merged.registeredAt = merged.registeredAt || Date.now();
            const prevStatus = merged.status;
            merged.status = targetStatus;
            merged.assigneeId = targetAssigneeId;
            merged.assigneeName = targetAssigneeName;
            if (merged.scope === 'EXTERNAL' && cleanedData.receiverOrgId) {
              merged.currentOrgId = cleanedData.receiverOrgId;
            }
            if (merged.scope === 'EXTERNAL' && !merged.incomingIndicatorNumber) {
              merged.incomingIndicatorNumber = generateNextIndicatorNumber(letters, 'IN');
              merged.incomingRegistrationDate = new Date().toLocaleDateString('fa-IR');
            }
            const ev = createWorkflowEventForSubmission(prevStatus, targetStatus);
            if (ev) {
              merged.workflowHistory = [...(merged.workflowHistory || []), ev];
            }
          }
          return merged;
        }
        return l;
      });
      savedLetterItem = updatedLetters.find(l => l.id === editingLetter.id)!;
    } else {
      const assignedInd = isDirectIssue
        ? (cleanedData.indicatorNumber || generateNextIndicatorNumber(letters, 'IND'))
        : undefined;

      const assignedIncomingInd = isRegisterIncoming
        ? (cleanedData.incomingIndicatorNumber || generateNextIndicatorNumber(letters, 'IN'))
        : (isDirectIssue && cleanedData.scope === 'EXTERNAL')
        ? generateNextIndicatorNumber(letters, 'IN')
        : undefined;

      const newLetterItem: any = {
        id: 'let_' + Date.now(),
        ...cleanedData,
        indicatorNumber: assignedInd,
        registeredAt: (assignedInd || assignedIncomingInd) ? Date.now() : undefined,
        incomingIndicatorNumber: assignedIncomingInd,
        incomingRegistrationDate: assignedIncomingInd
          ? new Date().toLocaleDateString('fa-IR')
          : undefined,
        status: targetStatus,
        assigneeId: targetAssigneeId,
        assigneeName: targetAssigneeName,
        createdById: currentUser?.id,
        ownerOrgId: isRegisterIncoming
          ? (cleanedData.senderOrgId || 'EXTERNAL_ORG')
          : (currentUser?.orgId || cleanedData.senderOrgId || 'org-3'),
        currentOrgId: isRegisterIncoming
          ? (currentUser?.orgId || cleanedData.receiverOrgId || 'org-3')
          : (isDirectIssue && cleanedData.scope === 'EXTERNAL' && cleanedData.receiverOrgId)
          ? cleanedData.receiverOrgId
          : (currentUser?.orgId || cleanedData.senderOrgId || 'org-3'),
        workflowHistory: []
      };

      const initialized = currentUser
        ? WorkflowService.initializeRecord(newLetterItem, currentUser)
        : newLetterItem;

      initialized.status = targetStatus;
      initialized.assigneeId = targetAssigneeId;
      initialized.assigneeName = targetAssigneeName;
      if (isRegisterIncoming) {
        initialized.ownerOrgId = cleanedData.senderOrgId || 'EXTERNAL_ORG';
        initialized.currentOrgId = currentUser?.orgId || cleanedData.receiverOrgId || 'org-3';
      } else if (isDirectIssue && cleanedData.scope === 'EXTERNAL' && cleanedData.receiverOrgId) {
        initialized.currentOrgId = cleanedData.receiverOrgId;
      }

      const ev = createWorkflowEventForSubmission(WorkflowStatus.DRAFT, targetStatus);
      if (ev) {
        initialized.workflowHistory = [...(initialized.workflowHistory || []), ev];
      }

      savedLetterItem = initialized as OfficialLetter;
      updatedLetters = [savedLetterItem, ...letters];
    }

    // If this letter is a reply to a parent letter, mark the parent letter as answered
    if (savedLetterItem.parentLetterId) {
      updatedLetters = updatedLetters.map(l => {
        if (l.id === savedLetterItem.parentLetterId) {
          return {
            ...l,
            isAnswered: true,
            repliedByLetterNumber: savedLetterItem.letterNumber || l.repliedByLetterNumber
          };
        }
        return l;
      });
    }

    persistLettersToStorage(updatedLetters);
    showCommToast(
      isRegisterIncoming
        ? `نامه وارده شماره «${savedLetterItem.letterNumber}» با مهر اندیکاتور وارده «${savedLetterItem.incomingIndicatorNumber}» ثبت و به کارتابل «${targetAssigneeName || 'گیرنده'}» ارجاع شد.`
        : isDirectIssue
        ? `نامه رسمی شماره «${savedLetterItem.letterNumber}» با کد اندیکاتور «${savedLetterItem.indicatorNumber}» امضا، ثبت و ارسال گردید.`
        : isSubmitForSignature
        ? `نامه شماره «${savedLetterItem.letterNumber}» جهت بررسی و امضای رسمی به کارتابل «${targetAssigneeName || 'سرپرست کارگاه / مدیر پروژه'}» ارسال شد.`
        : `پیش‌نویس نامه شماره «${savedLetterItem.letterNumber}» ذخیره شد (ثبت اندیکاتور پس از امضا و ارسال نهایی انجام می‌شود).`,
      'success'
    );

    // Live broadcast and notification dispatch across all online clients
    if (currentUser && mode !== 'DRAFT') {
      const targetUser = isSubmitForSignature ? (targetAssigneeId || 'ALL') : (cleanedData.receiverUserId || 'ALL');
      const targetOrg = isSubmitForSignature || isRegisterIncoming ? (currentUser.orgId || '') : (cleanedData.receiverOrgId || '');
      const notifMsg = isRegisterIncoming
        ? `نامه وارده جدید به شماره «${savedLetterItem.letterNumber || ''}» (اندیکاتور وارده: ${savedLetterItem.incomingIndicatorNumber || ''}) در دبیرخانه ثبت و برای شما ارجاع گردید.`
        : isSubmitForSignature
        ? `پیش‌نویس نامه شماره «${savedLetterItem.letterNumber || ''}» توسط ${currentUser.fullName} جهت بررسی و امضای رسمی برای شما ارسال گردید.`
        : `نامه رسمی جدید به شماره «${savedLetterItem.letterNumber || ''}» (اندیکاتور: ${savedLetterItem.indicatorNumber || ''}) توسط ${currentUser.fullName} صادر و ارسال گردید.`;

      const notif = NotificationService.createNotification(
        'WORKFLOW',
        'SUBMIT',
        'COMMUNICATIONS',
        savedLetterItem,
        currentUser,
        targetUser,
        targetOrg,
        notifMsg
      );

      DatabaseBackupService.sendLiveNotification(notif, 'hamyar_official_letters', updatedLetters);
      DatabaseBackupService.triggerDebouncedSync(50);
    }

    setIsLetterModalOpen(false);
    setEditingLetter(null);
  };

  const handleDeleteLetter = (letterId: string) => {
    setDeleteLetterId(letterId);
  };

  const confirmDeleteLetter = () => {
    if (deleteLetterId) {
      const targetLetter = letters.find(l => l.id === deleteLetterId);
      const updatedLetters = letters.filter(l => l.id !== deleteLetterId);
      persistLettersToStorage(updatedLetters);
      DocumentCascadeService.afterDocumentDeleted({
        projectId: targetLetter?.projectId ? String(targetLetter.projectId) : undefined,
        recordId: String(deleteLetterId),
        relatedIds: targetLetter?.letterNumber ? [String(targetLetter.letterNumber)] : [],
        affectedKeys: ['hamyar_official_letters', 'hamyar_communications_letters'],
        eventsToDispatch: ['letters-updated'],
      });
      if (previewLetter?.id === deleteLetterId) {
        setPreviewLetter(null);
        setIsPreviewModalOpen(false);
      }
      setDeleteLetterId(null);
      showCommToast('نامه مورد نظر حذف گردید.', 'info');
    }
  };

  const handleReplyLetter = (parentLetter: OfficialLetter) => {
    const replyData: any = {
      projectId: parentLetter.projectId,
      parentLetterId: parentLetter.id,
      subject: `پاسخ به: ${parentLetter.subject}`,
      attentionTo: `پاسخ به نامه شماره ${parentLetter.letterNumber} مورخ ${parentLetter.date}`,
      receiverOrgId: parentLetter.senderOrgId,
      receiverOrgName: parentLetter.senderOrgName,
      receiverTitle: parentLetter.senderUserJobTitle || `مدیریت محترم ${parentLetter.senderOrgName}`,
      receiverJobTitle: parentLetter.senderUserJobTitle || '',
      receiverNameTitle: `جناب آقای ${parentLetter.senderUserFullName}`,
      scope: parentLetter.scope,
      letterType: parentLetter.letterType,
      contractClause: parentLetter.contractClause,
      wbsCode: parentLetter.wbsCode,
      wbsTitle: parentLetter.wbsTitle,
      linkedModule: parentLetter.linkedModule,
      linkedDocNumber: parentLetter.linkedDocNumber,
      content: `<p>احتراماً، بازگشت به نامه شماره <b>${parentLetter.letterNumber}</b> مورخ <b>${parentLetter.date}</b> در خصوص «${parentLetter.subject}»، به استحضار می‌رساند:</p><p><br></p>`,
      fontFamily: 'Vazirmatn',
      fontSize: '14px',
      attachments: [],
      transcripts: []
    };
    setEditingLetter(replyData);
    setIsLetterModalOpen(true);
  };

  const handleCreateLetterFromMeeting = (meeting: MeetingDecision) => {
    const decisionRowsHtml = (meeting.structuredDecisions && meeting.structuredDecisions.length > 0)
      ? meeting.structuredDecisions.map((d, idx) => `<li><b>بند ${idx + 1}:</b> ${d.description} — <i>مسئول پیگیری: ${d.actionParty || 'مشخص نشده'} (مهلت اقدام: ${d.deadline || 'فوری'})</i></li>`).join('')
      : (meeting.decisions || []).map((d, idx) => `<li><b>بند ${idx + 1}:</b> ${d}</li>`).join('');

    const momCode = meeting.minuteNumber || `MOM-${meeting.id.slice(-5)}`;
    const draftLetter: any = {
      projectId: meeting.projectId || selectedProjectId,
      subject: `ابلاغ رسمی مصوبات صورت‌جلسه: ${meeting.title}`,
      attentionTo: `پیرو جلسه مورخ ${meeting.date} (شماره صورت‌جلسه: ${momCode})`,
      scope: 'EXTERNAL',
      letterType: 'TECHNICAL',
      contractClause: 'ARTICLE_20',
      linkedModule: 'DCC',
      linkedDocNumber: momCode,
      requiresReply: true,
      replyDeadlineDays: 7,
      content: `<p><b>با سلام و احترام؛</b></p><p>پیرو تشکیل جلسه <b>«${meeting.title}»</b> در تاریخ <b>${meeting.date}</b> در محل ${meeting.location || 'پروژه'} به شماره صورت‌جلسه <b>${momCode}</b>، بدین‌وسیله اهم مصوبات و تصمیمات اتخاذ شده جهت استحضار و صدور دستور اقدام مقتضی در مهلت‌های مقرر به شرح ذیل رسماً ابلاغ می‌گردد:</p><ul>${decisionRowsHtml}</ul><p>خواهشمند است دستور فرمایید نتیجه اقدامات صورت‌گرفته حداکثر ظرف مهلت تعیین‌شده کتباً به اینجانب منعکس گردد.</p>`,
      fontFamily: 'Vazirmatn',
      fontSize: '14px',
      attachments: [
        {
          id: `att_mom_${meeting.id}`,
          name: `صورت‌جلسه_${momCode}.pdf`,
          size: 'سند سیستمی',
          type: 'application/pdf',
          uploadDate: new Date().toLocaleDateString('fa-IR')
        }
      ],
      transcripts: [
        { id: 'tr_mom_1', recipientName: 'مدیر محترم پروژه / کارفرما', note: 'جهت استحضار' },
        { id: 'tr_mom_2', recipientName: 'واحد کنترل پروژه و مدیریت اسناد (DCC)', note: 'جهت ثبت و پیگیری مصوبات' }
      ]
    };

    setEditingLetter(draftLetter);
    setActiveTab('letters');
    setIsLetterModalOpen(true);
  };

  const handleAddMarginaliaForLetter = (
    targetLetterId: string,
    note: string,
    targetUser?: { id: string; name: string; jobTitle?: string; orgName?: string }
  ) => {
    const baseLetter = letters.find(l => l.id === targetLetterId) || marginaliaLetter;
    if (!baseLetter || !currentUser) return;

    const userOrg = SystemAdminService.getOrganization(currentUser.orgId);
    const newMarginalia: LetterMarginalia = {
      id: 'marg_' + Date.now(),
      userId: currentUser.id,
      userName: currentUser.fullName,
      userJobTitle: currentUser.jobTitle || undefined,
      orgName: userOrg ? userOrg.name : undefined,
      targetUserId: targetUser?.id,
      targetUserName: targetUser?.name,
      targetUserJobTitle: targetUser?.jobTitle,
      targetOrgName: targetUser?.orgName,
      note: note,
      date: new Date().toLocaleDateString('fa-IR')
    };

    const updatedLetters = letters.map(l => {
      if (l.id === baseLetter.id) {
        const existingMarginalia = l.marginalia || [];
        return {
          ...l,
          marginalia: [...existingMarginalia, newMarginalia]
        };
      }
      return l;
    });

    persistLettersToStorage(updatedLetters);
    showCommToast('هامش و دستور ارجاع با موفقیت بر روی پرونده نامه ثبت گردید.', 'success');

    const updatedLetter = updatedLetters.find(l => l.id === baseLetter.id);
    if (updatedLetter) {
      if (marginaliaLetter?.id === updatedLetter.id) {
        setMarginaliaLetter(updatedLetter);
      }
      if (previewLetter?.id === updatedLetter.id) {
        setPreviewLetter(updatedLetter);
      }
    }

    if (targetUser?.id && targetUser.id !== currentUser.id) {
      const recipientUser = targetUser.id === 'admin'
        ? { id: 'admin', username: 'admin', fullName: 'مدیر کل سیستم', orgId: 'SYSTEM' }
        : targetUser.id === 'ALL'
          ? { id: 'ALL', username: 'ALL', fullName: 'کلیه کاربران و ارکان پروژه', orgId: '' }
          : SystemAdminService.getUsers().find(u => u.id === targetUser.id || u.username === targetUser.id);

      const targetId = targetUser.id;
      const targetOrgId = recipientUser ? (recipientUser as any).orgId || '' : '';
      const notifMsg = targetId === 'ALL'
        ? `یک دستور هامش (پاراف) جدید در نامه شماره «${baseLetter.letterNumber}» به صورت عمومی توسط ${currentUser.fullName} ثبت گردید.`
        : `یک دستور هامش (پاراف) جدید در نامه شماره «${baseLetter.letterNumber}» از طرف ${currentUser.fullName} برای شما ثبت و ارجاع گردید.`;

      const notif = NotificationService.createNotification(
        'WORKFLOW',
        'REASSIGN',
        'COMMUNICATIONS',
        updatedLetter || baseLetter,
        currentUser,
        targetId,
        targetOrgId,
        notifMsg
      );

      DatabaseBackupService.sendLiveNotification(notif, 'hamyar_official_letters', updatedLetters);
      DatabaseBackupService.triggerDebouncedSync(50);
    }
  };

  const handleAddMarginalia = (
    note: string,
    targetUser?: { id: string; name: string; jobTitle?: string; orgName?: string }
  ) => {
    if (!marginaliaLetter) return;
    handleAddMarginaliaForLetter(marginaliaLetter.id, note, targetUser);
  };

  useEffect(() => {
    const user = SystemAdminService.getCurrentUser();
    if (user) {
      setCurrentUser(user);
      const org = SystemAdminService.getOrganization(user.orgId);
      setUserOrgType(org?.type);
      
      let roleType: 'EMPLOYER' | 'CONSULTANT' | 'CONTRACTOR' | 'SYSTEM_ADMIN' = 'EMPLOYER';
      if (user.role === 'SYSTEM_ADMIN') {
        roleType = 'SYSTEM_ADMIN';
      } else if (org?.type === 'EMPLOYER') {
        roleType = 'EMPLOYER';
      } else if (org?.type === 'CONSULTANT') {
        roleType = 'CONSULTANT';
      } else if (org?.type === 'CONTRACTOR') {
        roleType = 'CONTRACTOR';
      }
      
      const level = (user.jobLevel || '').toString().trim();
      const title = (user.jobTitle || '').toString().trim();
      let formattedName = user.fullName;
      if (level) {
        formattedName += ` - ${level}`;
      }
      if (title && title !== level) {
        formattedName += ` - ${title}`;
      }

      setSimulatedUser({
        id: user.id,
        name: formattedName,
        role: roleType,
        orgName: org ? org.name : 'مدیریت سیستم'
      });
    }
    setOrgUsers(SystemAdminService.getUsers());
  }, []);

  // Meeting decision modal/form states
  const [isMeetingModalOpen, setIsMeetingModalOpen] = useState(false);
  const [activeMeetingDetail, setActiveMeetingDetail] = useState<MeetingDecision | null>(null);
  const [deleteMeetingId, setDeleteMeetingId] = useState<string | null>(null);
  const [deleteLetterId, setDeleteLetterId] = useState<string | null>(null);

  // Initialize and load data from localStorage
  useEffect(() => {
    // Load projects
    const rawProjects = localStorage.getItem('hamyar_projects');
    if (rawProjects) {
      try {
        const parsed = JSON.parse(rawProjects);
        const cleaned = Array.isArray(parsed)
          ? parsed.filter((p: any) => !String(p.title || p.name || '').includes('نیایش') && !String(p.title || p.name || '').includes('تصفیه‌خانه مرکزی') && !String(p.title || p.name || '').includes('تسویه خانه مرکزی'))
          : [];
        setProjects(cleaned);
        if (cleaned.length > 0 && !cleaned.some((p: any) => p.id === selectedProjectId)) {
          setSelectedProjectId(cleaned[0].id);
        }
      } catch (e) {
        console.error(e);
      }
    } else {
      setProjects([]);
    }

    // Load Meetings
    const loadedMeetings = getMeetingsStorage(MOCK_MEETINGS);
    setMeetings(loadedMeetings);
    if (!localStorage.getItem('hamyar_communications_meetings')) {
      saveMeetingsStorage(MOCK_MEETINGS);
    }

    // Default simulated user to matching logged-in system user if possible
    const currentSystemUser = SystemAdminService.getCurrentUser();
    if (currentSystemUser) {
      const org = SystemAdminService.getOrganization(currentSystemUser.orgId);
      let roleType: 'EMPLOYER' | 'CONSULTANT' | 'CONTRACTOR' | 'SYSTEM_ADMIN' = 'EMPLOYER';
      if (currentSystemUser.role === 'SYSTEM_ADMIN') {
        roleType = 'SYSTEM_ADMIN';
      } else if (org?.type === 'EMPLOYER') {
        roleType = 'EMPLOYER';
      } else if (org?.type === 'CONSULTANT') {
        roleType = 'CONSULTANT';
      } else if (org?.type === 'CONTRACTOR') {
        roleType = 'CONTRACTOR';
      }
      const level = (currentSystemUser.jobLevel || '').toString().trim();
      const title = (currentSystemUser.jobTitle || '').toString().trim();
      let formattedName = currentSystemUser.fullName;
      if (level) {
        formattedName += ` - ${level}`;
      }
      if (title && title !== level) {
        formattedName += ` - ${title}`;
      }
      setSimulatedUser({
        id: currentSystemUser.id,
        name: formattedName,
        role: roleType,
        orgName: org ? org.name : 'مدیریت سیستم'
      });
    }
  }, []);

  // Keep selected meeting detail updated or clear if no longer visible or projectId changed
  useEffect(() => {
    setActiveMeetingDetail(prev => {
      if (!prev) return null;
      const currentMeeting = meetings.find(m => m.id === prev.id);
      if (!currentMeeting || !checkMeetingVisibility(currentMeeting) || currentMeeting.projectId !== selectedProjectId) {
        return null;
      }
      if (JSON.stringify(currentMeeting) !== JSON.stringify(prev)) {
        return currentMeeting;
      }
      return prev;
    });
  }, [meetings, currentUser, selectedProjectId]);

  const activeProject = projects.find(p => p.id === selectedProjectId) || { title: 'پروژه نمونه' };

  const handleEditMeeting = (meet: MeetingDecision) => {
    setEditingMeeting(meet);
    setIsMeetingModalOpen(true);
  };

  const handleSaveProjectMeeting = (meetingData: ProjectMeetingFormState) => {
    try {
      if (editingMeeting) {
        const updated: MeetingDecision = {
          ...editingMeeting,
          title: meetingData.title,
          minuteNumber: meetingData.minuteNumber,
          meetingType: meetingData.meetingType,
          partiesStructure: meetingData.partiesStructure || 'TRIPARTITE',
          date: meetingData.date,
          time: meetingData.time,
          location: meetingData.location,
          chairperson: meetingData.chairperson,
          secretary: meetingData.secretary,
          agenda: meetingData.agenda,
          attendees: (meetingData.attendeeList || []).map(a => `${a.name} (${a.role || a.organization})`),
          attendeeList: meetingData.attendeeList,
          absentees: meetingData.absentees,
          decisions: (meetingData.structuredDecisions || []).map(d => d.description),
          structuredDecisions: meetingData.structuredDecisions,
          nextMeetingDate: meetingData.nextMeetingDate,
          nextMeetingLocation: meetingData.nextMeetingLocation,
          nextMeetingAgenda: meetingData.nextMeetingAgenda,
          nextMeetingAgendas: meetingData.nextMeetingAgendas,
          notes: meetingData.notes,
          tags: meetingData.tags,
          orgSignatures: meetingData.orgSignatures || editingMeeting.orgSignatures || {},
          isFinalFrozen: editingMeeting.isFinalFrozen || false,
          sentToAllAttendees: editingMeeting.sentToAllAttendees || false,
          editorsLog: currentUser 
            ? Array.from(new Set([...(editingMeeting.editorsLog || []), currentUser.id]))
            : (editingMeeting.editorsLog || []),
          workflowHistory: [
            ...(editingMeeting.workflowHistory || []),
            ...(currentUser ? [{
              id: 'hist_' + Date.now(),
              action: 'EDIT' as const,
              actorUserId: currentUser.id,
              actorName: currentUser.fullName,
              timestamp: Date.now(),
              comment: 'ویرایش و به‌روزرسانی اطلاعات صورت‌جلسه کارگاهی'
            }] : [])
          ]
        };

        const updatedMeetings = meetings.map(m => m.id === editingMeeting.id ? updated : m);
        setMeetings(updatedMeetings);
        saveMeetingsStorage(updatedMeetings);
        if (activeMeetingDetail?.id === editingMeeting.id) {
          setActiveMeetingDetail(updated);
        }
      } else {
        const newRecord: any = {
          id: 'meet_' + Date.now(),
          projectId: selectedProjectId,
          minuteNumber: meetingData.minuteNumber,
          title: meetingData.title,
          meetingType: meetingData.meetingType,
          partiesStructure: meetingData.partiesStructure || 'TRIPARTITE',
          date: meetingData.date,
          time: meetingData.time,
          location: meetingData.location || 'کارگاه پروژه',
          chairperson: meetingData.chairperson,
          secretary: meetingData.secretary,
          agenda: meetingData.agenda,
          attendees: (meetingData.attendeeList || []).map(a => `${a.name} (${a.role || a.organization})`),
          attendeeList: meetingData.attendeeList,
          absentees: meetingData.absentees,
          decisions: (meetingData.structuredDecisions || []).map(d => d.description),
          structuredDecisions: meetingData.structuredDecisions,
          nextMeetingDate: meetingData.nextMeetingDate,
          nextMeetingLocation: meetingData.nextMeetingLocation,
          nextMeetingAgenda: meetingData.nextMeetingAgenda,
          nextMeetingAgendas: meetingData.nextMeetingAgendas,
          notes: meetingData.notes,
          tags: meetingData.tags,
          orgSignatures: meetingData.orgSignatures || {},
          isFinalFrozen: false,
          sentToAllAttendees: false,
          recordedBy: currentUser ? currentUser.fullName : `${simulatedUser.name} (${simulatedUser.orgName})`,
          approvals: {
            employerApproved: false,
            consultantApproved: false,
            contractorApproved: false
          },
          approvalComments: {
            employerComment: '',
            consultantComment: '',
            contractorComment: ''
          }
        };

        if (currentUser) {
          const initialized = WorkflowService.initializeRecord(newRecord, currentUser);
          const updatedMeetings = [initialized as any, ...meetings];
          setMeetings(updatedMeetings);
          saveMeetingsStorage(updatedMeetings);
          setActiveMeetingDetail(initialized as any);
        } else {
          newRecord.status = WorkflowStatus.DRAFT;
          const updatedMeetings = [newRecord, ...meetings];
          setMeetings(updatedMeetings);
          saveMeetingsStorage(updatedMeetings);
          setActiveMeetingDetail(newRecord);
        }
      }
    } catch (err) {
      console.error('Error saving project meeting:', err);
    } finally {
      setIsMeetingModalOpen(false);
      setEditingMeeting(null);
    }
  };

  const handleUpdateDecisionStatus = (meetingId: string, decisionId: string, status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED', progress?: number) => {
    const updatedMeetings = meetings.map(m => {
      if (m.id === meetingId) {
        const baseDecisions = (m.structuredDecisions && m.structuredDecisions.length > 0)
          ? m.structuredDecisions
          : (m.decisions || []).map((d: string, idx: number) => ({
              id: `dec-${m.id}-${idx}`,
              itemNumber: idx + 1,
              description: d,
              actionParty: 'ارکان پروژه',
              deadline: m.date,
              priority: 'MEDIUM' as const,
              status: 'PENDING' as const
            }));
        const updatedDecs = baseDecisions.map((d, idx) => {
          if (d.id === decisionId || `dec-${m.id}-${idx}` === decisionId) {
            return {
              ...d,
              status,
              progress: progress !== undefined ? progress : (status === 'COMPLETED' ? 100 : status === 'IN_PROGRESS' ? 50 : 0)
            };
          }
          return d;
        });
        return { ...m, structuredDecisions: updatedDecs };
      }
      return m;
    });
    setMeetings(updatedMeetings);
    saveMeetingsStorage(updatedMeetings);
    if (activeMeetingDetail?.id === meetingId) {
      const found = updatedMeetings.find(m => m.id === meetingId);
      if (found) setActiveMeetingDetail(found);
    }
  };

  const handleDeleteMeeting = (meetId: string) => {
    setDeleteMeetingId(meetId);
  };

  const confirmDeleteMeeting = () => {
    if (deleteMeetingId) {
      const targetMeeting = meetings.find(m => m.id === deleteMeetingId);
      const updated = meetings.filter(m => m.id !== deleteMeetingId);
      setMeetings(updated);
      saveMeetingsStorage(updated);
      DocumentCascadeService.afterDocumentDeleted({
        projectId: targetMeeting?.projectId ? String(targetMeeting.projectId) : undefined,
        recordId: String(deleteMeetingId),
        relatedIds: targetMeeting?.minuteNumber ? [String(targetMeeting.minuteNumber)] : [],
        affectedKeys: ['hamyar_communications_meetings', 'hamyar_meetings'],
        eventsToDispatch: ['meetings-updated'],
      });
      if (activeMeetingDetail?.id === deleteMeetingId) {
        setActiveMeetingDetail(null);
      }
      setDeleteMeetingId(null);
      showCommToast('صورت‌جلسه مورد نظر حذف گردید.', 'info');
    }
  };

  const checkMeetingVisibility = (meet: MeetingDecision) => {
    if (!currentUser || !meet) return false;

    // System admins see everything
    if (currentUser.role === 'SYSTEM_ADMIN') return true;

    // When a document is final/frozen, users across all organizations are allowed to view it
    if (meet?.isFinalFrozen) return true;

    const hasNoOversightInfo =
      !meet.createdById &&
      !meet.assigneeId &&
      (!meet.workflowHistory || meet.workflowHistory.length === 0);
    if (hasNoOversightInfo) return true;

    // Creator and Assignee can always see
    if (
      meet.createdById === currentUser.id ||
      meet.assigneeId === currentUser.id
    ) {
      return true;
    }

    // Exception: Project Managers can see items within their organization OR items currently in their organization for circulation
    const isProjectManager =
      currentUser.role === 'ORG_ADMIN' ||
      (currentUser.jobTitle || '').includes('مدیر پروژه') ||
      (currentUser.jobLevel || '').includes('مدیر پروژه') ||
      currentUser.username === 'e-pm' ||
      currentUser.id === 'e-pm';

    const hasHistory = meet.workflowHistory && meet.workflowHistory.length > 0;

    // Can see if they are the owner OR if the item is currently with their organization and has circulation started
    if (
      isProjectManager &&
      (meet.ownerOrgId === currentUser.orgId || meet.currentOrgId === currentUser.orgId) &&
      hasHistory
    ) {
      return true;
    }

    // Participants in workflow history
    const history = meet.workflowHistory || [];
    return history.some(
      (ev: any) =>
        ev.assigneeUserId === currentUser.id ||
        ev.actorUserId === currentUser.id
    );
  };

  const handlePrint = (meeting: MeetingDecision) => {
    printMeetingMinutes(meeting, activeProject);
  };

  return (
    <div className="space-y-6 pb-12 text-right relative" dir="rtl">
      {/* In-App Toast Banner */}
      {commToast && (
        <div
          className={`fixed bottom-6 left-6 z-[300] flex items-center gap-2.5 px-5 py-3.5 rounded-2xl shadow-2xl border text-xs font-black animate-fadeIn ${
            commToast.type === 'error'
              ? 'bg-rose-900 text-white border-rose-700'
              : commToast.type === 'success'
              ? 'bg-emerald-900 text-white border-emerald-700'
              : 'bg-stone-900 text-amber-400 border-stone-700'
          }`}
        >
          <AlertCircle size={16} />
          <span>{commToast.text}</span>
          <button
            onClick={() => setCommToast(null)}
            className="mr-2 p-1 rounded-full hover:bg-white/10 transition-colors"
          >
            <X size={13} />
          </button>
        </div>
      )}
      {/* Header Bar */}
      <div className="bg-white p-8 rounded-[2.5rem] border border-stone-200 shadow-sm flex flex-col xl:flex-row justify-between items-center gap-8">
        <div className="flex items-center gap-6">
          <div className="w-16 h-16 bg-stone-900 rounded-[1.5rem] flex items-center justify-center text-amber-500 shadow-2xl shadow-stone-500/20">
            <MessageSquare size={32} />
          </div>
          <div>
            <h2 className="text-2xl font-black text-stone-900 tracking-tight">مرکز ارتباطات و مکاتبات پروژه</h2>
            <p className="text-stone-500 text-xs font-bold mt-1">مدیریت گفتگوهای تیمی، صورتجلسات کارگاهی و ابزارهای هماهنگی یکپارچه</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-black text-stone-400 uppercase tracking-widest">پروژه فعال:</span>
            <select
              value={selectedProjectId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedProjectId(val);
                localStorage.setItem("hamyar_selected_project_id", val);
                window.dispatchEvent(new Event('storage'));
                window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: val } }));
              }}
              className="text-xs font-black text-stone-900 outline-none bg-transparent border-b border-stone-200 pb-0.5 focus:border-amber-500 transition-colors"
            >
              {accessibleProjects.length === 0 ? (
                <option value="">هیچ پروژه مجازی یافت نشد</option>
              ) : (
                accessibleProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="relative border-r border-stone-200 pr-4 mr-2">
            <button
              onClick={() => {
                setShowNotifications(false);
                window.dispatchEvent(
                  new CustomEvent('open-central-notifications', {
                    detail: { category: 'COMMUNICATIONS' },
                  })
                );
              }}
              className="p-2 bg-white rounded-xl shadow-sm border border-stone-200 text-stone-400 hover:text-stone-900 hover:bg-stone-50 transition-all relative cursor-pointer"
              title="باز کردن کارتابل مرکزی اعلان‌های مکاتبات و پیام‌رسان"
            >
              <Bell size={18} />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 bg-amber-500 rounded-full border border-white"></span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* 3-Tab Navigation Bar */}
      <div className="bg-white p-2 rounded-2xl border border-stone-200 shadow-sm flex flex-wrap items-center gap-2">
        <button
          onClick={() => handleTabChange('letters')}
          className={`flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-black transition-all ${
            activeTab === 'letters'
              ? 'bg-stone-900 text-amber-400 shadow-md'
              : 'text-stone-600 hover:bg-stone-100'
          }`}
        >
          <Mail size={16} />
          <span>مکاتبات رسمی و نامه‌های فنی/اداری</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] ${activeTab === 'letters' ? 'bg-amber-500/20 text-amber-300' : 'bg-stone-100 text-stone-600'}`}>
            {letters.filter(l => String(l.projectId) === String(selectedProjectId)).length}
          </span>
        </button>

        <button
          onClick={() => handleTabChange('meetings')}
          className={`flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-black transition-all ${
            activeTab === 'meetings'
              ? 'bg-stone-900 text-amber-400 shadow-md'
              : 'text-stone-600 hover:bg-stone-100'
          }`}
        >
          <Users size={16} />
          <span>صورت‌جلسات کارگاهی و پیگیری مصوبات</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] ${activeTab === 'meetings' ? 'bg-amber-500/20 text-amber-300' : 'bg-stone-100 text-stone-600'}`}>
            {meetings.filter(m => String(m.projectId) === String(selectedProjectId)).length}
          </span>
        </button>

        <button
          onClick={() => handleTabChange('chats')}
          className={`flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-black transition-all ${
            activeTab === 'chats'
              ? 'bg-stone-900 text-amber-400 shadow-md'
              : 'text-stone-600 hover:bg-stone-100'
          }`}
        >
          <MessageSquare size={16} />
          <span>میز گفتگوی برخط عوامل پروژه</span>
        </button>
      </div>

      {activeTab === 'letters' && (
        <OfficialLettersList
          letters={letters}
          projects={projects}
          selectedProjectId={selectedProjectId}
          currentUser={currentUser}
          highlightedRecordId={highlightedRecordId}
          onOpenNewModal={(mode = 'OUTGOING') => {
            setEditingLetter(null);
            setLetterModalMode(mode);
            setIsLetterModalOpen(true);
          }}
          onOpenEditModal={(letter) => {
            setEditingLetter(letter);
            setLetterModalMode('OUTGOING');
            setIsLetterModalOpen(true);
          }}
          onDeleteLetter={handleDeleteLetter}
          onOpenWorkflowModal={openWorkflowModal}
          onOpenHistoryModal={(letter) => {
            setHistoryItem({
              ...letter,
              title: `نامه شماره ${letter.letterNumber || '---'} - ${letter.subject || ''}`
            });
            setHistoryModalOpen(true);
          }}
          onOpenPreviewModal={(letter, initialTab = 'ACTIONS') => {
            setPreviewLetter(letter);
            setDossierInitialTab(initialTab);
            setIsPreviewModalOpen(true);
          }}
          onReplyLetter={handleReplyLetter}
        />
      )}

      {activeTab === 'chats' && (
        <ProjectMessagingDashboard
          selectedProjectId={selectedProjectId}
          projects={projects}
          currentUser={currentUser}
          highlightedConversationId={highlightedRecordId}
          letters={letters}
          meetings={meetings}
          onNavigateToDocument={(docType, docId) => {
            if (docType === 'LETTER') {
              const found = letters.find((l) => l.id === docId);
              if (found) {
                setPreviewLetter(found);
                setDossierInitialTab('ACTIONS');
                setIsPreviewModalOpen(true);
              } else {
                handleTabChange('letters');
              }
            } else if (docType === 'MEETING') {
              const found = meetings.find((m) => m.id === docId);
              if (found) {
                handleTabChange('meetings');
                setActiveMeetingDetail(found);
              } else {
                handleTabChange('meetings');
              }
            }
          }}
        />
      )}

      {activeTab === 'meetings' && (
        <ProjectMeetingsDashboard
          meetings={meetings}
          projects={projects}
          selectedProjectId={selectedProjectId}
          currentUser={currentUser}
          userOrgType={userOrgType}
          activeProject={activeProject}
          activeMeetingDetail={activeMeetingDetail}
          setActiveMeetingDetail={setActiveMeetingDetail}
          highlightedRecordId={highlightedRecordId}
          onOpenNewMeeting={() => {
            setEditingMeeting(null);
            setIsMeetingModalOpen(true);
          }}
          onEditMeeting={handleEditMeeting}
          onDeleteMeeting={handleDeleteMeeting}
          onPrintMeeting={handlePrint}
          onOpenHistory={(meeting) => {
            setHistoryItem(meeting);
            setHistoryModalOpen(true);
          }}
          onOpenWorkflow={(meeting, action) => openWorkflowModal(meeting, action)}
          onUpdateMeeting={(updated) => {
            const updatedMeetings = meetings.map(m => m.id === updated.id ? updated : m);
            setMeetings(updatedMeetings);
            saveMeetingsStorage(updatedMeetings);
            if (activeMeetingDetail?.id === updated.id) {
              setActiveMeetingDetail(updated);
            }
          }}
          onUpdateDecisionStatus={handleUpdateDecisionStatus}
          onCreateLetterFromMeeting={handleCreateLetterFromMeeting}
        />
      )}

      {/* Project Meeting Modal Dialog */}
      {isMeetingModalOpen && (
        <ProjectMeetingModal
          isOpen={true}
          onClose={() => {
            setIsMeetingModalOpen(false);
            setEditingMeeting(null);
          }}
          onSave={handleSaveProjectMeeting}
          initialMeeting={editingMeeting}
          activeProject={activeProject}
          currentUser={currentUser}
        />
      )}

      {deleteMeetingId && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn" dir="rtl">
          <div className="bg-white rounded-3xl shadow-2xl p-8 max-w-sm text-center">
            <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full mx-auto flex items-center justify-center mb-4">
              <AlertCircle size={32}/>
            </div>
            <h3 className="text-lg font-black text-stone-800">حذف صورتجلسه</h3>
            <p className="text-sm text-stone-500 mt-2">آیا مایل به حذف این صورتجلسه/تصمیم هستید؟ این عملیات غیرقابل بازگشت است.</p>
            <div className="flex gap-4 mt-6">
              <button onClick={() => setDeleteMeetingId(null)} className="flex-1 py-3 rounded-xl bg-stone-100 text-stone-700 font-bold hover:bg-stone-200 transition-colors">انصراف</button>
              <button onClick={confirmDeleteMeeting} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700 transition-colors">تایید و حذف</button>
            </div>
          </div>
        </div>
      )}

      {deleteLetterId && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn" dir="rtl">
          <div className="bg-white rounded-3xl shadow-2xl p-8 max-w-sm text-center">
            <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full mx-auto flex items-center justify-center mb-4">
              <AlertCircle size={32}/>
            </div>
            <h3 className="text-lg font-black text-stone-800">حذف نامه اداری / فنی</h3>
            <p className="text-sm text-stone-500 mt-2">آیا از حذف این نامه اطمینان دارید؟ این عملیات غیرقابل بازگشت است.</p>
            <div className="flex gap-4 mt-6">
              <button onClick={() => setDeleteLetterId(null)} className="flex-1 py-3 rounded-xl bg-stone-100 text-stone-700 font-bold hover:bg-stone-200 transition-colors">انصراف</button>
              <button onClick={confirmDeleteLetter} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700 transition-colors">تایید و حذف</button>
            </div>
          </div>
        </div>
      )}

      {/* Workflow Modal */}
      {workflowModalOpen && workflowItem && (
        <WorkflowModal
          isOpen={workflowModalOpen}
          onClose={() => setWorkflowModalOpen(false)}
          onConfirm={handleWorkflowAction}
          actionType={workflowActionType}
          item={workflowItem}
          assignee={workflowAssignee}
          onAssigneeChange={setWorkflowAssignee}
          comment={workflowComment}
          onCommentChange={setWorkflowComment}
          currentUser={currentUser}
          attachWorkflowSignature={attachWorkflowSignature}
          setAttachWorkflowSignature={setAttachWorkflowSignature}
        />
      )}

      {/* Workflow History Modal */}
      {historyModalOpen && historyItem && (
        <WorkflowHistoryModal
          isOpen={historyModalOpen}
          onClose={() => setHistoryModalOpen(false)}
          history={historyItem.workflowHistory || []}
          title={historyItem.title}
        />
      )}

      {/* Official Letter Modal */}
      {isLetterModalOpen && (
        <OfficialLetterModal
          key={editingLetter && editingLetter.id ? editingLetter.id : `new-letter-${letterModalMode}`}
          isOpen={isLetterModalOpen}
          onClose={() => {
            setIsLetterModalOpen(false);
            setEditingLetter(null);
          }}
          onSave={handleSaveLetter}
          initialLetter={editingLetter}
          initialRegistrationMode={letterModalMode}
          currentUser={currentUser}
          selectedProjectId={selectedProjectId}
          projects={projects}
          existingLetters={letters}
        />
      )}

      {/* Unified Letter Dossier Modal */}
      {isPreviewModalOpen && (
        <LetterPreviewModal
          isOpen={isPreviewModalOpen}
          onClose={() => {
            setIsPreviewModalOpen(false);
            setPreviewLetter(null);
          }}
          letter={previewLetter}
          initialTab={dossierInitialTab}
          allLetters={letters}
          project={projects.find(p => String(p.id) === String(selectedProjectId)) || null}
          currentUser={currentUser}
          onReply={handleReplyLetter}
          onSelectRelatedLetter={(related) => setPreviewLetter(related)}
          onOpenWorkflowAction={(targetLet, act) => openWorkflowModal(targetLet, act)}
          onAddMarginaliaDirect={handleAddMarginaliaForLetter}
        />
      )}

    </div>
  );
}
