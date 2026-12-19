import React, { useState, useMemo } from 'react';
import {
  X,
  Printer,
  Send,
  Lock,
  Unlock,
  Clock,
  FileText,
  PenTool,
  ShieldCheck,
  Edit3,
  FileDown,
} from 'lucide-react';
import { Project, SystemUser, WorkflowStatus } from '../../../types';
import { HRService } from '../../../services/hrService';
import { SystemAdminService } from '../../../services/systemAdminService';
import { OfficialPrintPortal } from '../common/OfficialPrintPortal';
import { buildMeetingMinuteReportParts } from '../../../services/dccOriginPrintDispatcher';
import { MeetingMinuteRecord } from './ProjectMeetingsDashboard';
import {
  printMeetingMinutes,
  downloadMeetingMinutePdf,
  MeetingAttendeeItem,
} from './MeetingMinutePrint';
import { GuestSignaturePadModal } from './GuestSignaturePadModal';
import { getAttendeeMatchScore } from '../../utils/meetingUtils';
import {
  resolveFullUserIdentity,
  formatSignatureDate,
} from '../../utils/userFormatter';

export interface MeetingPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  meeting: MeetingMinuteRecord | null;
  activeProject?: Project | any;
  currentUser: SystemUser | null;
  onPrint: (meeting: any) => void;
  onSendToAllAttendees: (meeting: any) => void;
  onOpenSignModal: (meeting: any) => void;
  onOpenWorkflow: (meeting: any, action: any) => void;
  onUnlockMeeting: (meeting: any) => void;
  onSignManualGuest?: (
    meeting: MeetingMinuteRecord,
    attendeeIndex: number,
    signatureDataUrl: string,
  ) => void;
}

const normalizeMatchText = (val?: string): string =>
  String(val || '')
    .replace(/[\u200C\u200B]/g, ' ')
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/^(مهندس|دکتر|آقای|خانم|سرکار\s+خانم|استاد)\s+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const formatMeetingSigDateTime = (raw?: string | number): string => {
  if (!raw) return '';
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (trimmed.includes('/')) return trimmed;
  }
  return formatSignatureDate(raw);
};

const getCompactSignersGridClass = (count: number): string => {
  if (count <= 1) return 'grid-cols-1 max-w-[230px]';
  if (count === 2) return 'grid-cols-2';
  if (count === 3) return 'grid-cols-2 sm:grid-cols-3';
  return 'grid-cols-2 sm:grid-cols-4';
};

export const MeetingPreviewModal: React.FC<MeetingPreviewModalProps> = ({
  isOpen,
  onClose,
  meeting,
  activeProject,
  currentUser,
  onSendToAllAttendees,
  onOpenSignModal,
  onUnlockMeeting,
  onSignManualGuest,
}) => {
  const [guestPadTarget, setGuestPadTarget] = useState<{
    index: number;
    attendee: MeetingAttendeeItem;
  } | null>(null);

  const printParts = useMemo(
    () =>
      isOpen && meeting
        ? buildMeetingMinuteReportParts(
            meeting as any,
            activeProject || undefined,
            'portrait',
            true,
          )
        : null,
    [isOpen, meeting, activeProject],
  );

  if (!isOpen || !meeting) return null;

  const projectTitle = activeProject?.title || 'پروژه عمرانی';
  const employerName =
    activeProject?.employerName ||
    (activeProject as any)?.employer ||
    'دستگاه اجرایی و کارفرما';
  const consultantName =
    activeProject?.consultantName ||
    (activeProject as any)?.consultant ||
    'دستگاه نظارت و مشاور';
  const contractorName =
    activeProject?.contractorName ||
    (activeProject as any)?.contractor ||
    'سازمان پیمانکار';

  const isLocked =
    Boolean(meeting.isFinalFrozen) ||
    meeting.status === WorkflowStatus.APPROVED_FINAL;
  const isDraft = !isLocked && !meeting.sentToAllAttendees;

  const orgs = SystemAdminService.getOrganizations();
  const userOrg = currentUser
    ? orgs.find((o) => o.id === currentUser.orgId)
    : null;
  const isEmployer =
    (currentUser as any)?.orgType === 'EMPLOYER' || userOrg?.type === 'EMPLOYER';
  const userTitle = (currentUser?.jobTitle || '').toLowerCase();
  const isManagerOrSupervisor =
    userTitle.includes('مدیر پروژه') ||
    userTitle.includes('سرپرست') ||
    currentUser?.role === 'ORG_MANAGER' ||
    currentUser?.role === 'ORG_ADMIN' ||
    currentUser?.role === 'SYSTEM_ADMIN';
  const canUnlock = isLocked && isEmployer && isManagerOrSupervisor;

  const attendeesList: MeetingAttendeeItem[] =
    meeting.attendeeList && meeting.attendeeList.length > 0
      ? meeting.attendeeList
      : (meeting.attendees || []).map((att) => ({
          id: undefined,
          userId: undefined,
          name: att,
          role: 'نماینده حاضر',
          organization: att.includes('کارفرما')
            ? employerName
            : att.includes('مشاور')
              ? consultantName
              : contractorName,
          attendanceStatus: 'PRESENT' as const,
          requiresSignature: true,
          isManualGuest: false,
          signed: false,
        }));

  const isManualGuestAttendee = (att: MeetingAttendeeItem) =>
    Boolean(att.isManualGuest) ||
    (!att.userId && att.requiresSignature === false);

  const getAttendeeOrgType = (
    att: MeetingAttendeeItem,
  ): 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER' | 'OTHER' => {
    if (att.orgType === 'CONTRACTOR' || att.orgType === 'SUB_CONTRACTOR')
      return 'CONTRACTOR';
    if (att.orgType === 'CONSULTANT') return 'CONSULTANT';
    if (att.orgType === 'EMPLOYER') return 'EMPLOYER';
    if (att.orgType === 'GUEST') return 'OTHER';
    const org = (att.organization || '').toLowerCase();
    const role = (att.role || '').toLowerCase();
    if (
      org.includes('پیمانکار') ||
      (contractorName && org.includes(contractorName.toLowerCase())) ||
      role.includes('پیمانکار')
    )
      return 'CONTRACTOR';
    if (
      org.includes('مشاور') ||
      org.includes('نظارت') ||
      (consultantName && org.includes(consultantName.toLowerCase())) ||
      role.includes('مشاور') ||
      role.includes('ناظر')
    )
      return 'CONSULTANT';
    if (
      org.includes('کارفرما') ||
      (employerName && org.includes(employerName.toLowerCase())) ||
      role.includes('کارفرما')
    )
      return 'EMPLOYER';
    return 'OTHER';
  };

  const presentAttendeesWithIndex = attendeesList
    .map((att, idx) => ({ att, idx }))
    .filter(({ att }) => att.attendanceStatus !== 'ABSENT');

  const contractorAtts = presentAttendeesWithIndex.filter(
    ({ att }) => getAttendeeOrgType(att) === 'CONTRACTOR',
  );
  const consultantAtts = presentAttendeesWithIndex.filter(
    ({ att }) => getAttendeeOrgType(att) === 'CONSULTANT',
  );
  const employerAtts = presentAttendeesWithIndex.filter(
    ({ att }) => getAttendeeOrgType(att) === 'EMPLOYER',
  );
  const otherAtts = presentAttendeesWithIndex.filter(
    ({ att }) => getAttendeeOrgType(att) === 'OTHER',
  );

  const participatingNames = [
    employerAtts.length > 0 ? 'کارفرما' : null,
    consultantAtts.length > 0 ? 'مشاور' : null,
    contractorAtts.length > 0 ? 'پیمانکار' : null,
  ].filter(Boolean) as string[];

  const structureTitle =
    participatingNames.length > 0
      ? `صورت‌جلسه رسمی کارگاهی (${participatingNames.join(' - ')})`
      : 'صورت‌جلسه رسمی کارگاهی و پیگیری مصوبات';

  const meetingTypeLabel =
    meeting.meetingType === 'SITE_COORDINATION'
      ? 'هماهنگی کارگاهی و اجرایی'
      : meeting.meetingType === 'TECHNICAL'
        ? 'فنی و مهندسی'
        : meeting.meetingType === 'EXECUTIVE'
          ? 'مدیریتی و کارفرمایی'
          : meeting.meetingType === 'HSE'
            ? 'کمیته ایمنی، بهداشت و محیط‌زیست (HSE)'
            : meeting.meetingType === 'CLAIM_DISPUTE'
              ? 'بررسی ادعا و حل اختلاف'
              : meeting.meetingType === 'HANDOVER'
                ? 'تحویل موقت / قطعی و راه‌اندازی'
                : meeting.meetingType || 'هماهنگی عمومی پروژه';

  const signableAttendees = attendeesList.filter(
    (a) =>
      a.attendanceStatus !== 'ABSENT' &&
      a.requiresSignature !== false &&
      !a.isManualGuest,
  );
  const signedAttendeesCount = signableAttendees.filter((a) => a.signed).length;
  const totalAttendeesCount = signableAttendees.length;

  const currentUserAttendee = attendeesList.find(
    (a: any) => getAttendeeMatchScore(a, currentUser) > 0,
  );
  const isUserRegisteredAttendee =
    !!currentUserAttendee && currentUserAttendee.attendanceStatus !== 'ABSENT';
  const userCanSign =
    !isLocked &&
    Boolean(meeting.sentToAllAttendees) &&
    !!currentUser &&
    isUserRegisteredAttendee &&
    !currentUserAttendee.signed;

  const isCreator =
    meeting.createdById === currentUser?.id ||
    (meeting.recordedBy &&
      currentUser?.fullName &&
      (meeting.recordedBy.includes(currentUser.fullName) ||
        currentUser.fullName.includes(meeting.recordedBy))) ||
    (meeting.secretary &&
      currentUser?.fullName &&
      meeting.secretary.includes(currentUser.fullName));

  const canSendToAttendees =
    !isLocked &&
    !meeting.sentToAllAttendees &&
    !!currentUser &&
    (isCreator || currentUser.role === 'SYSTEM_ADMIN');

  const canCaptureGuestSignature =
    !isLocked &&
    Boolean(onSignManualGuest) &&
    !!currentUser &&
    (isCreator || isManagerOrSupervisor || currentUser.role === 'SYSTEM_ADMIN');

  const decisions =
    meeting.structuredDecisions && meeting.structuredDecisions.length > 0
      ? meeting.structuredDecisions
      : (meeting.decisions || []).map((d, i) => ({
          id: `dec-${i}`,
          itemNumber: i + 1,
          description: d,
          actionParty: 'ارکان ذیربط پروژه',
          deadline: meeting.date,
          priority: 'MEDIUM' as const,
          status: 'PENDING' as const,
        }));

  const minuteNum =
    meeting.minuteNumber ||
    `MOM-${String(meeting.id || '').replace('meet_', '').substring(0, 6)}`;
  const docCode = `MOM-${minuteNum.replace(/\s+/g, '-')}`;

  const resolveOrgSignatureFallback = (
    att: MeetingAttendeeItem,
    group: 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER' | 'OTHER',
    resolvedUserId?: string,
    resolvedName?: string,
    resolvedRole?: string,
  ): { signed?: boolean; signature?: string; signedAt?: string } | null => {
    const orgSigs: any = meeting.orgSignatures;
    if (!orgSigs || typeof orgSigs !== 'object') return null;

    const orgKey =
      group === 'EMPLOYER'
        ? 'employer'
        : group === 'CONSULTANT'
          ? 'consultant'
          : group === 'CONTRACTOR'
            ? 'contractor'
            : null;
    if (!orgKey || !orgSigs[orgKey]) return null;

    const slots = [
      { key: 'projectManager', data: orgSigs[orgKey]?.projectManager },
      { key: 'workshopManager', data: orgSigs[orgKey]?.workshopManager },
    ].filter((s) => s.data && (s.data.signed || s.data.signature));

    if (slots.length === 0) return null;

    const targetId = att.userId || resolvedUserId;
    const targetNormName = normalizeMatchText(resolvedName || att.name);
    const roleLower = `${att.role || ''} ${resolvedRole || ''}`.toLowerCase();

    for (const slot of slots) {
      if (targetId && slot.data.userId && slot.data.userId === targetId) {
        return slot.data;
      }
      const slotNormName = normalizeMatchText(slot.data.name);
      if (targetNormName && slotNormName && slotNormName === targetNormName) {
        return slot.data;
      }
      if (
        slot.key === 'projectManager' &&
        (roleLower.includes('مدیر پروژه') || roleLower.includes('مدیرپروژه'))
      ) {
        return slot.data;
      }
      if (
        slot.key === 'workshopManager' &&
        (roleLower.includes('سرپرست کارگاه') ||
          roleLower.includes('رئیس کارگاه') ||
          roleLower.includes('سرپرست نظارت') ||
          roleLower.includes('ناظر مقیم'))
      ) {
        return slot.data;
      }
    }
    return null;
  };

  const resolveAttendeeDisplay = (att: MeetingAttendeeItem) => {
    const isGuest = isManualGuestAttendee(att);
    const orgGroup = getAttendeeOrgType(att);
    const identity = !isGuest
      ? resolveFullUserIdentity(
          {
            id: att.userId,
            userId: att.userId,
            personnelId: att.personnelId,
            fullName: att.name,
            jobTitle: att.role,
            orgName: att.organization,
          },
          {
            name: att.name,
            title: att.role,
            orgName: att.organization,
          },
        )
      : null;

    const signerName = isGuest
      ? att.name || 'مدعو جلسه'
      : identity?.fullName || att.name || 'نماینده حاضر';
    const roleTitle = isGuest
      ? att.role || 'مدعو / کارشناس مهمان'
      : identity?.jobTitle || att.role || 'نماینده رسمی';
    const orgName = isGuest
      ? att.organization || 'مدعو خارج از چارت'
      : identity?.orgName ||
        att.organization ||
        (orgGroup === 'EMPLOYER'
          ? employerName
          : orgGroup === 'CONSULTANT'
            ? consultantName
            : orgGroup === 'CONTRACTOR'
              ? contractorName
              : 'ارکان پروژه');

    const orgSigMatch = !isGuest
      ? resolveOrgSignatureFallback(
          att,
          orgGroup,
          identity?.userId,
          signerName,
          roleTitle,
        )
      : null;

    const isSigned =
      Boolean(att.signed) ||
      Boolean(orgSigMatch?.signed) ||
      (isLocked && !isGuest);

    const effectiveSig = isGuest
      ? att.signed
        ? att.signature
        : undefined
      : att.signature ||
        orgSigMatch?.signature ||
        identity?.signature ||
        HRService.getUserSignature({
          id: att.userId || identity?.userId,
          personnelId: att.personnelId,
          fullName: signerName,
          signature: att.signature,
        });

    const signedAtText = formatMeetingSigDateTime(
      att.signedAt || orgSigMatch?.signedAt,
    );

    return {
      isGuest,
      orgGroup,
      signerName,
      roleTitle,
      orgName,
      isSigned,
      effectiveSig,
      signedAtText,
    };
  };

  const pillarColumns: {
    key: string;
    title: string;
    shortLabel: string;
    subTitle: string;
    items: { att: MeetingAttendeeItem; idx: number }[];
  }[] = [];

  if (contractorAtts.length > 0) {
    pillarColumns.push({
      key: 'contractor',
      title: 'نمایندگان پیمانکار',
      shortLabel: 'رکن پیمانکار',
      subTitle: contractorName,
      items: contractorAtts,
    });
  }
  if (consultantAtts.length > 0) {
    pillarColumns.push({
      key: 'consultant',
      title: 'نمایندگان مهندس مشاور و نظارت',
      shortLabel: 'رکن مشاور و نظارت',
      subTitle: consultantName,
      items: consultantAtts,
    });
  }
  if (employerAtts.length > 0) {
    pillarColumns.push({
      key: 'employer',
      title: 'نمایندگان کارفرما',
      shortLabel: 'رکن کارفرما',
      subTitle: employerName,
      items: employerAtts,
    });
  }
  if (otherAtts.length > 0) {
    pillarColumns.push({
      key: 'other',
      title: 'سایر حاضرین و مدعوین',
      shortLabel: 'مدعو جلسه',
      subTitle: 'اعضای مدعو و مهمان خارج از چارت',
      items: otherAtts,
    });
  }

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-stone-950/75 backdrop-blur-md p-2 md:p-4 overflow-hidden animate-fadeIn text-right"
      dir="rtl"
    >
      {printParts && (
        <OfficialPrintPortal
          portalCss={printParts.portalCss}
          bodyHtml={printParts.bodyHtml}
          title={printParts.title}
          enabled={isOpen}
        />
      )}

      <div className="bg-[#f3eee5] rounded-3xl w-full max-w-[1160px] h-[94vh] flex flex-col shadow-2xl border border-stone-300 overflow-hidden">
        {/* Top Official Dossier Header Bar */}
        <div className="bg-stone-900 text-white px-5 py-3.5 border-b border-stone-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30 shrink-0">
              <FileText size={20} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-white text-sm md:text-base">
                  پرونده رسمی صورت‌جلسه و پیش‌نمایش چاپی (A4)
                </span>
                <span
                  className="text-xs font-mono font-black bg-stone-800 text-amber-300 px-2.5 py-0.5 rounded-lg border border-stone-700"
                  dir="ltr"
                >
                  {minuteNum}
                </span>
                {isLocked ? (
                  <span className="text-[11px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-lg flex items-center gap-1">
                    <Lock size={11} /> مصوب نهایی و قفل‌شده
                  </span>
                ) : isDraft ? (
                  <span className="text-[11px] font-black bg-stone-700 text-stone-200 border border-stone-600 px-2 py-0.5 rounded-lg flex items-center gap-1">
                    <Edit3 size={11} /> پیش‌نویس (ارسال‌نشده)
                  </span>
                ) : (
                  <span className="text-[11px] font-black bg-amber-500/20 text-amber-300 border border-amber-400/30 px-2 py-0.5 rounded-lg flex items-center gap-1">
                    <Clock size={11} /> در جریان امضا ({signedAttendeesCount} از{' '}
                    {totalAttendeesCount})
                  </span>
                )}
              </div>
              <p className="text-[11px] text-stone-400 font-bold mt-0.5 truncate max-w-2xl">
                موضوع: {meeting.title}
              </p>
            </div>
          </div>

          {/* Primary Top Action Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {canSendToAttendees && (
              <button
                type="button"
                onClick={() => onSendToAllAttendees(meeting)}
                className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-stone-950 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Send size={15} />
                <span>ارسال به حاضرین جهت امضا</span>
              </button>
            )}

            {userCanSign && (
              <button
                type="button"
                onClick={() => onOpenSignModal(meeting)}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <PenTool size={15} />
                <span>ثبت امضای من</span>
              </button>
            )}

            {canUnlock && (
              <button
                type="button"
                onClick={() => onUnlockMeeting(meeting)}
                className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-stone-950 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Unlock size={14} />
                <span>رفع قفل (کارفرما)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void downloadMeetingMinutePdf(meeting as any, activeProject)}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
              title="ذخیره مستقیم فایل PDF رسمی صورت‌جلسه (A4)"
            >
              <FileDown size={15} />
              <span>ذخیره مستقیم PDF</span>
            </button>

            <button
              type="button"
              onClick={() => printMeetingMinutes(meeting as any, activeProject)}
              className="px-4 py-2 bg-white hover:bg-amber-400 text-stone-900 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
              title="چاپ مستقیم از طریق پنجره پرینت مرورگر بدون دانلود (Ctrl+P)"
            >
              <Printer size={15} />
              <span>چاپ رسمی</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 hover:bg-stone-800 rounded-full text-stone-400 hover:text-white transition-colors cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Status Info Strip */}
        {isLocked ? (
          <div className="bg-emerald-50 border-b border-emerald-200 px-5 py-2 flex items-center justify-between text-xs text-emerald-900 font-bold shrink-0">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
              <span>
                امضای ۱۰۰٪ اعضای سیستمی حاضر تکمیل شده و این صورت‌جلسه به‌عنوان{' '}
                <strong>سند قطعی و نافذ</strong> قفل گردیده است.
              </span>
            </div>
          </div>
        ) : (
          <div className="bg-amber-50/90 border-b border-amber-200/80 px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 font-bold shrink-0">
            <div className="flex items-center gap-2">
              <Clock size={15} className="text-amber-600 shrink-0" />
              <span>
                {isDraft ? (
                  <>
                    این صورت‌جلسه در حالت <strong>پیش‌نویس</strong> است. برای شروع فرآیند امضای دیجیتال حاضرین، دکمه{' '}
                    <strong>«ارسال به حاضرین جهت امضا»</strong> را کلیک کنید.
                  </>
                ) : (
                  <>
                    در انتظار تکمیل امضای اعضای سیستمی حاضر ({signedAttendeesCount} از{' '}
                    {totalAttendeesCount} امضا ثبت شده است). برای مدعوین دستی خارج از سامانه می‌توانید از دکمه{' '}
                    <strong>«دریافت امضای مدعو»</strong> استفاده کنید یا نسخه چاپی را جهت امضای فیزیکی پرینت بگیرید.
                  </>
                )}
              </span>
            </div>
          </div>
        )}

        {/* Print-Preview Desk with Authentic Centered A4 Sheet (WYSIWYG) */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-stone-200/80 custom-scrollbar">
          <div className="bg-white rounded-md shadow-2xl border-[2.5px] border-slate-900 p-4 sm:p-6 max-w-[196mm] mx-auto min-h-[260mm] flex flex-col justify-between text-slate-900 text-right select-text">
            <div>
              {/* 1. Official Top System Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold text-slate-600 border-b border-slate-300 pb-1.5 mb-2.5">
                <span>
                  سامانه جامع مدیریت و کنترل پروژه‌های عمرانی (همیار پروژه)
                </span>
                <span>فرم رسمی صورت‌جلسه کارگاهی و پیگیری مصوبات (A4)</span>
              </div>

              {/* 2. Official 3-Column Header Box */}
              <div className="grid grid-cols-1 md:grid-cols-12 border-[1.5px] border-slate-900 rounded-md bg-slate-50/90 mb-3 overflow-hidden text-[11px]">
                <div className="md:col-span-4 p-2.5 border-b md:border-b-0 md:border-l border-slate-300 space-y-1 leading-relaxed">
                  <div>
                    <strong className="text-slate-600">پروژه: </strong>
                    <span className="font-extrabold text-slate-900">
                      {projectTitle}
                    </span>
                  </div>
                  <div>
                    <strong className="text-slate-600">کارفرما: </strong>
                    <span className="font-bold text-slate-800">
                      {employerName}
                    </span>
                  </div>
                  <div>
                    <strong className="text-slate-600">مشاور: </strong>
                    <span className="font-bold text-slate-800">
                      {consultantName}
                    </span>
                  </div>
                  <div>
                    <strong className="text-slate-600">پیمانکار: </strong>
                    <span className="font-bold text-slate-800">
                      {contractorName}
                    </span>
                  </div>
                </div>

                <div className="md:col-span-4 p-2.5 border-b md:border-b-0 md:border-l border-slate-300 flex flex-col items-center justify-center text-center">
                  <div className="text-[11px] font-extrabold text-slate-600 mb-0.5">
                    بسمه تعالی
                  </div>
                  <div className="text-[13px] font-black text-slate-900 leading-snug">
                    {structureTitle}
                  </div>
                  <div className="text-[11px] font-extrabold text-blue-900 mt-1">
                    موضوع: {meeting.title || 'جلسه هماهنگی کارگاهی'}
                  </div>
                </div>

                <div className="md:col-span-4 p-2.5 space-y-1">
                  <div className="flex justify-between items-center border-b border-dashed border-slate-300 pb-0.5">
                    <span className="text-slate-600 font-bold">
                      شماره صورت‌جلسه:
                    </span>
                    <strong className="font-mono text-slate-900" dir="ltr">
                      {minuteNum}
                    </strong>
                  </div>
                  <div className="flex justify-between items-center border-b border-dashed border-slate-300 pb-0.5">
                    <span className="text-slate-600 font-bold">
                      تاریخ و ساعت:
                    </span>
                    <strong className="text-slate-900">
                      {meeting.date || '---'} ({meeting.time || '۰۹:۳۰'})
                    </strong>
                  </div>
                  <div className="flex justify-between items-center border-b border-dashed border-slate-300 pb-0.5">
                    <span className="text-slate-600 font-bold">محل تشکیل:</span>
                    <strong className="text-slate-900">
                      {meeting.location || 'کارگاه پروژه'}
                    </strong>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-600 font-bold">نوع جلسه:</span>
                    <strong className="text-slate-900">{meetingTypeLabel}</strong>
                  </div>
                </div>
              </div>

              {/* Section 1: Meeting Governance & Document Status */}
              <section className="mb-3">
                <div className="bg-slate-900 text-white text-[11px] font-black px-3 py-1 rounded-t">
                  ۱. ارکان اداره جلسه و وضعیت سند
                </div>
                <table className="w-full border-collapse border-[1.5px] border-slate-900 text-[11px]">
                  <tbody>
                    <tr>
                      <td className="bg-slate-100 font-extrabold text-slate-700 px-2 py-1.5 border border-slate-500 w-[16%]">
                        رئیس / مدیر جلسه
                      </td>
                      <td className="font-bold text-slate-900 px-2 py-1.5 border border-slate-500 w-[18%]">
                        {meeting.chairperson || 'نماینده کارفرما / مشاور'}
                      </td>
                      <td className="bg-slate-100 font-extrabold text-slate-700 px-2 py-1.5 border border-slate-500 w-[16%]">
                        دبیر / تنظیم‌کننده
                      </td>
                      <td className="font-bold text-slate-900 px-2 py-1.5 border border-slate-500 w-[18%]">
                        {meeting.secretary || meeting.recordedBy || 'دفتر فنی پروژه'}
                      </td>
                      <td className="bg-slate-100 font-extrabold text-slate-700 px-2 py-1.5 border border-slate-500 w-[15%]">
                        وضعیت نهایی سند
                      </td>
                      <td className="font-black text-slate-900 px-2 py-1.5 border border-slate-500 w-[17%]">
                        {isLocked
                          ? 'مصوب قطعی و قفل‌شده'
                          : isDraft
                            ? 'پیش‌نویس'
                            : 'در جریان امضا و تایید'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </section>

              {/* Section 2: Agenda */}
              {meeting.agenda && meeting.agenda.length > 0 && (
                <section className="mb-3">
                  <div className="bg-slate-900 text-white text-[11px] font-black px-3 py-1 rounded-t">
                    ۲. دستور کار و محورهای مورد بحث جلسه ({meeting.agenda.length}{' '}
                    بند)
                  </div>
                  <div className="border-[1.5px] border-t-0 border-slate-900 bg-slate-50/70 px-3 py-2 text-[11px] font-bold text-slate-800 space-y-1 leading-relaxed">
                    {meeting.agenda.map((ag, idx) => (
                      <div key={idx}>
                        {(idx + 1).toLocaleString('fa-IR')}. {ag}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Section 3: Attendees Table & Signatures Status */}
              <section className="mb-3">
                <div className="bg-slate-900 text-white text-[11px] font-black px-3 py-1 rounded-t flex items-center justify-between">
                  <span>
                    ۳. فهرست حاضرین در جلسه و وضعیت امضا (
                    {presentAttendeesWithIndex.length} نفر حاضر)
                  </span>
                  <span className="text-[10px] font-bold text-amber-300">
                    امضای سیستمی: {signedAttendeesCount} از {totalAttendeesCount}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse border-[1.5px] border-slate-900 text-[11px]">
                    <thead>
                      <tr className="bg-slate-200 text-slate-900 font-black">
                        <th className="p-1.5 border border-slate-900 text-center w-9">
                          ردیف
                        </th>
                        <th className="p-1.5 border border-slate-900 text-right">
                          نام و نام خانوادگی
                        </th>
                        <th className="p-1.5 border border-slate-900 text-center">
                          سمت سازمانی / نقش
                        </th>
                        <th className="p-1.5 border border-slate-900 text-center">
                          سازمان / رکن
                        </th>
                        <th className="p-1.5 border border-slate-900 text-center w-20">
                          حضور
                        </th>
                        <th className="p-1.5 border border-slate-900 text-center w-44">
                          وضعیت امضا
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {attendeesList.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="p-3 text-center text-slate-500 border border-slate-500"
                          >
                            حاضرین ثبت نشده‌اند
                          </td>
                        </tr>
                      ) : (
                        attendeesList.map((att, idx) => {
                          const {
                            isGuest,
                            signerName,
                            roleTitle,
                            orgName,
                            isSigned,
                            effectiveSig,
                            signedAtText,
                          } = resolveAttendeeDisplay(att);
                          const isAbsent = att.attendanceStatus === 'ABSENT';
                          const isCurrentUserRow =
                            currentUser &&
                            !isGuest &&
                            getAttendeeMatchScore(att as any, currentUser) > 0;

                          return (
                            <tr
                              key={att.id || idx}
                              className={
                                isCurrentUserRow ? 'bg-amber-50/50' : 'bg-white'
                              }
                            >
                              <td className="p-1.5 border border-slate-500 text-center font-bold">
                                {(idx + 1).toLocaleString('fa-IR')}
                              </td>
                              <td className="p-1.5 border border-slate-500 font-black text-slate-900">
                                <span>{signerName}</span>
                                {isGuest && (
                                  <span className="mr-1.5 inline-block text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-300">
                                    مدعو دستی
                                  </span>
                                )}
                              </td>
                              <td className="p-1.5 border border-slate-500 text-center font-bold text-slate-700">
                                {roleTitle}
                              </td>
                              <td className="p-1.5 border border-slate-500 text-center font-bold text-slate-700">
                                {orgName}
                              </td>
                              <td className="p-1.5 border border-slate-500 text-center font-extrabold">
                                {isAbsent
                                  ? 'غایب'
                                  : att.attendanceStatus === 'EXCUSED'
                                    ? 'غیبت موجه'
                                    : 'حاضر'}
                              </td>
                              <td className="p-1.5 border border-slate-500 text-center">
                                {isAbsent ? (
                                  <span className="inline-block px-2 py-0.5 rounded text-[9.5px] font-black bg-red-100 text-red-800 border border-red-300">
                                    غایب (عدم حضور)
                                  </span>
                                ) : isSigned ? (
                                  <div className="flex flex-col items-center justify-center gap-0.5">
                                    {effectiveSig && (
                                      <img
                                        src={effectiveSig}
                                        alt="امضا"
                                        className="max-h-7 max-w-[90px] object-contain"
                                      />
                                    )}
                                    <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                                      {isGuest
                                        ? `✓ امضا شده (در محل جلسه)${signedAtText ? ` - ${signedAtText}` : ''}`
                                        : `✓ امضا شده${signedAtText ? ` (${signedAtText})` : ''}`}
                                    </span>
                                  </div>
                                ) : isGuest ? (
                                  <div className="flex flex-col items-center gap-1">
                                    <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-slate-100 text-slate-700 border border-slate-300">
                                      امضای فیزیکی (نسخه چاپی)
                                    </span>
                                    {canCaptureGuestSignature && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setGuestPadTarget({
                                            index: idx,
                                            attendee: att,
                                          })
                                        }
                                        className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-stone-950 text-[9.5px] font-black flex items-center gap-1 cursor-pointer"
                                      >
                                        <PenTool size={10} />
                                        <span>دریافت امضای مدعو</span>
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex flex-col items-center gap-1">
                                    <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                                      در انتظار امضا
                                    </span>
                                    {isCurrentUserRow && userCanSign && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenSignModal(meeting)}
                                        className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[9.5px] font-black flex items-center gap-1 cursor-pointer"
                                      >
                                        <PenTool size={10} />
                                        <span>ثبت امضای من</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Section 4: Decisions & Action Items Table */}
              <section className="mb-3">
                <div className="bg-slate-900 text-white text-[11px] font-black px-3 py-1 rounded-t">
                  ۴. تصمیمات، تکالیف و مصوبات لازم‌الاجرا ({decisions.length}{' '}
                  بند)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse border-[1.5px] border-slate-900 text-[11px]">
                    <thead>
                      <tr className="bg-slate-200 text-slate-900 font-black">
                        <th className="p-1.5 border border-slate-900 text-center w-9">
                          بند
                        </th>
                        <th className="p-1.5 border border-slate-900 text-right">
                          شرح مصوبه و اقدام توافق‌شده
                        </th>
                        <th className="p-1.5 border border-slate-900 text-center w-36">
                          مسئول پیگیری / اقدام
                        </th>
                        <th className="p-1.5 border border-slate-900 text-center w-24">
                          مهلت اقدام
                        </th>
                        <th className="p-1.5 border border-slate-900 text-center w-16">
                          اولویت
                        </th>
                        <th className="p-1.5 border border-slate-900 text-center w-20">
                          وضعیت
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {decisions.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="p-3 text-center text-slate-500 border border-slate-500"
                          >
                            مصوبه‌ای ثبت نشده است
                          </td>
                        </tr>
                      ) : (
                        decisions.map((dec, idx) => (
                          <tr key={dec.id || idx} className="bg-white">
                            <td className="p-1.5 border border-slate-500 text-center font-black">
                              {(dec.itemNumber || idx + 1).toLocaleString(
                                'fa-IR',
                              )}
                            </td>
                            <td className="p-1.5 border border-slate-500 font-bold text-slate-900 leading-relaxed">
                              {dec.description}
                            </td>
                            <td className="p-1.5 border border-slate-500 text-center font-extrabold text-slate-800">
                              {dec.actionParty || 'ارکان پروژه'}
                            </td>
                            <td className="p-1.5 border border-slate-500 text-center font-bold">
                              {dec.deadline || meeting.date}
                            </td>
                            <td className="p-1.5 border border-slate-500 text-center font-bold">
                              {dec.priority === 'CRITICAL'
                                ? 'بحرانی'
                                : dec.priority === 'HIGH'
                                  ? 'فوری'
                                  : dec.priority === 'LOW'
                                    ? 'عادی'
                                    : 'متوسط'}
                            </td>
                            <td className="p-1.5 border border-slate-500 text-center font-extrabold">
                              {dec.status === 'COMPLETED'
                                ? 'انجام شد'
                                : dec.status === 'IN_PROGRESS'
                                  ? 'در حال انجام'
                                  : 'در دست اقدام'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Section 5: Next Meeting & Notes */}
              {(meeting.nextMeetingDate ||
                meeting.notes ||
                (meeting as any).nextMeetingAgendas?.length ||
                meeting.nextMeetingAgenda) && (
                <section className="mb-3">
                  <div className="bg-slate-900 text-white text-[11px] font-black px-3 py-1 rounded-t">
                    ۵. برنامه جلسه آتی و ملاحظات تکمیلی
                  </div>
                  <div className="border-[1.5px] border-t-0 border-slate-900 bg-slate-50/70 px-3 py-2 text-[11px] font-bold text-slate-800 space-y-1 leading-relaxed">
                    {meeting.nextMeetingDate && (
                      <div>
                        <strong>تاریخ جلسه آتی: </strong>
                        {meeting.nextMeetingDate}
                        {meeting.nextMeetingLocation
                          ? ` — محل تشکیل: ${meeting.nextMeetingLocation}`
                          : ''}
                      </div>
                    )}
                    {(meeting as any).nextMeetingAgendas &&
                    (meeting as any).nextMeetingAgendas.length > 0 ? (
                      <div>
                        <strong>دستور کار جلسه آتی: </strong>
                        {(meeting as any).nextMeetingAgendas
                          .map((ag: string, idx: number) => `${idx + 1}. ${ag}`)
                          .join(' | ')}
                      </div>
                    ) : meeting.nextMeetingAgenda ? (
                      <div>
                        <strong>دستور کار جلسه آتی: </strong>
                        {meeting.nextMeetingAgenda}
                      </div>
                    ) : null}
                    {meeting.notes && (
                      <div>
                        <strong>ملاحظات دبیرخانه: </strong>
                        {meeting.notes}
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* Section 6: Official Compact 4-Column Unified Signature Boxes (100% WYSIWYG A4) */}
              <section className="mb-2">
                <div className="bg-slate-900 text-white text-[11px] font-black px-3 py-1 rounded-t">
                  ۶. تاییدات و امضای رسمی نمایندگان ارکان جلسه ({structureTitle})
                </div>
                {(() => {
                  const flatSigners = pillarColumns.flatMap((col) =>
                    col.items.map(({ att, idx }) => ({
                      att,
                      idx,
                      pillarLabel:
                        col.key === 'contractor'
                          ? 'نماینده پیمانکار'
                          : col.key === 'consultant'
                            ? 'نماینده مشاور و نظارت'
                            : col.key === 'employer'
                              ? 'نماینده کارفرما'
                              : 'مدعو جلسه',
                    })),
                  );
                  return (
                    <div
                      className={`grid ${getCompactSignersGridClass(flatSigners.length)} gap-2 mt-2`}
                    >
                      {flatSigners.map(({ att, idx, pillarLabel }) => {
                        const {
                          isGuest,
                          signerName,
                          roleTitle,
                          orgName,
                          isSigned,
                          effectiveSig,
                          signedAtText,
                        } = resolveAttendeeDisplay(att);
                        const shortDate = signedAtText
                          ? formatSignatureDate(signedAtText)
                          : '';

                        return (
                          <div
                            key={att.id || idx}
                            className="border-[1.5px] border-slate-900 rounded-md overflow-hidden bg-white text-center flex flex-col justify-between min-h-[118px]"
                          >
                            {/* 1. Pillar & Company Header */}
                            <div className="bg-slate-100 border-b border-slate-900 px-1.5 py-1">
                              <div className="text-[9px] font-black text-slate-900 leading-tight break-words">
                                {isGuest ? 'مدعو جلسه' : pillarLabel}
                              </div>
                              <div className="text-[8px] font-bold text-slate-700 leading-tight break-words mt-0.5">
                                {orgName}
                              </div>
                            </div>

                            {/* 2. Exact HR Job Title */}
                            <div className="bg-slate-50/60 border-b border-dotted border-slate-300 px-1.5 py-1">
                              <div className="text-[8.5px] font-extrabold text-slate-800 leading-tight break-words">
                                {roleTitle}
                              </div>
                            </div>

                            {/* 3. Contained Signature Area */}
                            <div className="flex-1 flex flex-col items-center justify-center px-1.5 py-1.5 min-h-[50px] w-full overflow-hidden">
                              {isSigned ? (
                                effectiveSig ? (
                                  <img
                                    src={effectiveSig}
                                    alt={`امضای ${signerName}`}
                                    className="block max-w-full max-h-[44px] w-auto h-auto object-contain mx-auto"
                                  />
                                ) : (
                                  <span className="text-[8.5px] font-black text-emerald-800 bg-emerald-50 border border-emerald-300 px-1.5 py-0.5 rounded">
                                    {isGuest
                                      ? '✓ امضا در جلسه'
                                      : '✓ امضای الکترونیک'}
                                  </span>
                                )
                              ) : isGuest ? (
                                <div className="space-y-1 w-full">
                                  <div className="text-[8px] font-bold text-slate-600 border border-dashed border-slate-400 rounded py-1.5 px-1 bg-slate-50/80">
                                    محل مهر و امضای فیزیکی
                                  </div>
                                  {canCaptureGuestSignature && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setGuestPadTarget({
                                          index: idx,
                                          attendee: att,
                                        })
                                      }
                                      className="w-full py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-950 text-[8px] font-black cursor-pointer transition-colors"
                                    >
                                      + ثبت امضای لمسی
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <div className="text-[8.5px] font-bold text-slate-400 py-1">
                                  محل مهر و امضا
                                </div>
                              )}
                            </div>

                            {/* 4. Full Representative Name & Compact Date */}
                            <div className="bg-slate-50/80 border-t border-dotted border-slate-300 px-1.5 py-1">
                              <div className="text-[9.5px] font-black text-slate-900 leading-tight break-words">
                                {signerName}
                              </div>
                              {isSigned ? (
                                <div className="text-[8px] font-bold text-emerald-800 mt-0.5 font-mono">
                                  ✓ {shortDate || 'امضا شده'}
                                </div>
                              ) : (
                                <div className="text-[7.5px] font-bold text-slate-500 mt-0.5">
                                  {isGuest ? 'امضای فیزیکی' : 'در انتظار امضا'}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </section>
            </div>

            {/* Official A4 Bottom Footer */}
            <div className="mt-4 pt-2 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[9.5px] font-bold text-slate-500">
              <span>
                این صورت‌جلسه در دبیرخانه فنی و سامانه مدیریت پروژه‌های عمرانی ثبت و امضاهای دیجیتال آن راستی‌آزمایی گردیده است.
              </span>
              <span className="font-mono" dir="ltr">
                {docCode}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Live Guest Signature Pad Modal */}
      {guestPadTarget && (
        <GuestSignaturePadModal
          isOpen={true}
          onClose={() => setGuestPadTarget(null)}
          guestName={guestPadTarget.attendee.name}
          guestRole={guestPadTarget.attendee.role}
          guestOrganization={guestPadTarget.attendee.organization}
          initialSignature={guestPadTarget.attendee.signature}
          onSaveSignature={(dataUrl) => {
            if (onSignManualGuest) {
              onSignManualGuest(meeting, guestPadTarget.index, dataUrl);
            }
          }}
        />
      )}
    </div>
  );
};
