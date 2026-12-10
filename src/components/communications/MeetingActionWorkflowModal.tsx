import React, { useState, useEffect } from 'react';
import {
  X,
  Check,
  AlertCircle,
  Send,
  CornerUpLeft,
  UserX,
  FileCheck,
  ArrowRightLeft,
  PenTool,
  CheckCircle2,
  Unlock,
} from 'lucide-react';
import { SystemUser, WorkflowAction } from '../../../types';
import { HRService } from '../../../services/hrService';
import { SystemAdminService } from '../../../services/systemAdminService';
import { MeetingMinuteRecord } from './ProjectMeetingsDashboard';
import { getAttendeeMatchScore } from '../../utils/meetingUtils';
import { compressSignature } from '../../utils/safeStorage';
import { formatUserDisplayFormal } from '../../utils/userFormatter';
import { SignaturePreviewCard } from '../common/WorkflowIdentityBadges';

export interface MeetingActionWorkflowModalProps {
  isOpen: boolean;
  onClose: () => void;
  meeting: MeetingMinuteRecord | null;
  actionType: WorkflowAction | 'SEND_TO_ATTENDEES' | 'SIGN_AS_ATTENDEE' | 'UNFREEZE';
  currentUser: SystemUser | null;
  onConfirm: (payload: {
    actionType: any;
    comment: string;
    assigneeId?: string;
    assigneeName?: string;
    attachSignature: boolean;
    signatureDataUrl?: string;
    asRole?: 'WORKSHOP_MANAGER' | 'PROJECT_MANAGER' | 'ATTENDEE';
  }) => void;
}

const isUserInAttendeesList = (
  m: MeetingMinuteRecord | null,
  user: SystemUser | null,
): boolean => {
  if (!m || !user) return false;

  const attList = m.attendeeList || [];
  const foundInList = attList.find((a) => getAttendeeMatchScore(a, user) > 0);
  if (foundInList) {
    return foundInList.attendanceStatus !== 'ABSENT';
  }

  const attNames = m.attendees || [];
  return attNames.some(
    (name) =>
      typeof name === 'string' && getAttendeeMatchScore({ name } as any, user) > 0,
  );
};

export const MeetingActionWorkflowModal: React.FC<MeetingActionWorkflowModalProps> = ({
  isOpen,
  onClose,
  meeting,
  actionType,
  currentUser,
  onConfirm,
}) => {
  const isUserAttendee = meeting ? isUserInAttendeesList(meeting, currentUser) : false;

  const isNoSignatureAction =
    actionType === 'REJECT' ||
    actionType === 'REASSIGN' ||
    actionType === 'RETURN_TO_CONTRACTOR' ||
    actionType === 'RETURN_TO_CONSULTANT' ||
    actionType === 'UNFREEZE';

  const willAutoSign =
    isUserAttendee &&
    !isNoSignatureAction &&
    (actionType === 'SIGN_AS_ATTENDEE' ||
      actionType === 'SEND_TO_ATTENDEES' ||
      actionType === 'APPROVE' ||
      actionType === 'FINAL_APPROVE');

  const [comment, setComment] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setComment('');
    setAssigneeId('');
    setValidationError(null);
  }, [isOpen, actionType, meeting?.id]);

  if (!isOpen || !meeting) return null;

  const users = SystemAdminService.getUsers();
  const orgs = SystemAdminService.getOrganizations();

  const hrSig =
    HRService.getUserSignature(currentUser) ||
    currentUser?.signature ||
    HRService.generateDefaultSignature(currentUser);
  const userSignature = hrSig
    ? compressSignature(hrSig, currentUser?.fullName) || hrSig
    : undefined;

  let modalTitle = 'عملیات گردش کار صورت‌جلسه';
  let confirmBtnText = 'ثبت اقدام';
  let confirmBtnColor = 'bg-stone-900 hover:bg-stone-800 text-white';
  let IconComponent = Send;
  let showAssignee = false;

  switch (actionType) {
    case 'SUBMIT':
    case 'SEND_TO_CONSULTANT':
    case 'SEND_TO_EMPLOYER':
      modalTitle =
        actionType === 'SEND_TO_EMPLOYER'
          ? 'ارسال صورت‌جلسه به کارفرما'
          : actionType === 'SEND_TO_CONSULTANT'
            ? 'ارسال صورت‌جلسه به مهندس مشاور'
            : 'ارسال صورت‌جلسه';
      confirmBtnText = 'تایید و ارسال رسمی';
      confirmBtnColor = 'bg-blue-600 hover:bg-blue-700 text-white';
      IconComponent = Send;
      break;

    case 'APPROVE':
    case 'FINAL_APPROVE':
      modalTitle =
        actionType === 'FINAL_APPROVE'
          ? 'تصویب و ابلاغ قطعی صورت‌جلسه'
          : 'تایید صورت‌جلسه و ثبت امضا';
      confirmBtnText = 'تایید و ثبت امضای رسمی';
      confirmBtnColor = 'bg-emerald-600 hover:bg-emerald-700 text-white';
      IconComponent = FileCheck;
      break;

    case 'REJECT':
      modalTitle = 'رد صورت‌جلسه';
      confirmBtnText = 'رد قطعی صورت‌جلسه';
      confirmBtnColor = 'bg-red-600 hover:bg-red-700 text-white';
      IconComponent = UserX;
      break;

    case 'RETURN_TO_CONTRACTOR':
    case 'RETURN_TO_CONSULTANT':
      modalTitle =
        actionType === 'RETURN_TO_CONTRACTOR'
          ? 'عودت صورت‌جلسه به پیمانکار جهت اصلاح'
          : 'عودت صورت‌جلسه به مشاور جهت بازبینی';
      confirmBtnText = 'عودت صورت‌جلسه';
      confirmBtnColor = 'bg-amber-600 hover:bg-amber-700 text-white';
      IconComponent = CornerUpLeft;
      break;

    case 'REASSIGN':
      modalTitle = 'ارجاع صورت‌جلسه به کارشناس / همکار';
      confirmBtnText = 'ثبت ارجاع';
      confirmBtnColor = 'bg-purple-600 hover:bg-purple-700 text-white';
      IconComponent = ArrowRightLeft;
      showAssignee = true;
      break;

    case 'SEND_TO_ATTENDEES':
      modalTitle = 'ارسال رسمی به کلیه حاضرین جهت ثبت امضا';
      confirmBtnText = isUserAttendee
        ? 'ثبت امضای من و ارسال به حاضرین'
        : 'ارسال سراسری به حاضرین';
      confirmBtnColor = 'bg-amber-500 hover:bg-amber-400 text-stone-950 font-black';
      IconComponent = Send;
      break;

    case 'SIGN_AS_ATTENDEE':
      modalTitle = 'ثبت امضای دیجیتال در صورت‌جلسه';
      confirmBtnText = 'تایید و درج امضای دیجیتال';
      confirmBtnColor = 'bg-emerald-600 hover:bg-emerald-700 text-white';
      IconComponent = PenTool;
      break;

    case 'UNFREEZE':
      modalTitle = 'رفع قفل و بازگشایی صورت‌جلسه (دستگاه کارفرما)';
      confirmBtnText = 'تایید رفع قفل و بازگشایی';
      confirmBtnColor = 'bg-amber-600 hover:bg-amber-700 text-white';
      IconComponent = Unlock;
      break;
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (actionType === 'REASSIGN' && !assigneeId) {
      setValidationError('لطفاً گیرنده ارجاع را انتخاب فرمایید.');
      return;
    }

    if (actionType === 'UNFREEZE' && !comment.trim()) {
      setValidationError('لطفاً دلیل بازگشایی قفل صورت‌جلسه را بنویسید.');
      return;
    }

    const selectedUser = users.find((u) => u.id === assigneeId);

    try {
      onConfirm({
        actionType,
        comment: comment.trim(),
        assigneeId: selectedUser?.id,
        assigneeName: selectedUser
          ? formatUserDisplayFormal(
              selectedUser,
              orgs.find((o) => o.id === selectedUser.orgId),
            )
          : undefined,
        attachSignature: willAutoSign,
        signatureDataUrl: willAutoSign ? userSignature : undefined,
        asRole: 'ATTENDEE',
      });
    } catch (error) {
      console.error('Error submitting meeting action workflow:', error);
    } finally {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/60 backdrop-blur-xs p-4 animate-fadeIn"
      dir="rtl"
    >
      <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-stone-200 overflow-hidden">
        {/* Header */}
        <div className="bg-stone-900 text-white p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
              <IconComponent size={20} />
            </div>
            <div>
              <h3 className="font-black text-sm text-white">{modalTitle}</h3>
              <p className="text-[11px] text-stone-400 mt-0.5">
                سند: {meeting.minuteNumber || 'MOM-PRJ'} - {meeting.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-white/10 rounded-full text-stone-400 hover:text-white transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {validationError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-bold flex items-center gap-2">
              <AlertCircle size={16} className="text-red-600 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          {actionType === 'SEND_TO_ATTENDEES' && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 leading-relaxed font-bold">
              با ارسال صورت‌جلسه به حاضرین، سند از حالت پیش‌نویس خارج شده و متن آن{' '}
              <strong>غیرقابل ویرایش</strong> می‌گردد.
              {isUserAttendee && (
                <span className="block mt-1 text-emerald-800">
                  ✓ چون شما نیز در فهرست حاضرین این جلسه هستید، امضای دیجیتال شما هم‌زمان ثبت خواهد شد.
                </span>
              )}
            </div>
          )}

          {actionType === 'UNFREEZE' && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 leading-relaxed font-bold">
              با رفع قفل توسط کارفرما، صورت‌جلسه به حالت پیش‌نویس بازگشته و امکان ویرایش مجدد و ارسال دوباره به حاضرین فراهم می‌شود.
            </div>
          )}

          {actionType === 'SIGN_AS_ATTENDEE' && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-950 leading-relaxed font-bold flex items-center gap-2">
              <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
              <span>
                با تأیید این پنجره، امضای دیجیتال شما با سمت سازمانی ثبت‌شده در چارت پروژه پای صورت‌جلسه درج می‌شود. پس از تکمیل امضای کلیه حاضرین، سند به‌صورت خودکار مصوب و قفل خواهد شد.
              </span>
            </div>
          )}

          {showAssignee && (
            <div>
              <label className="text-xs font-black text-stone-700 block mb-1">
                انتخاب گیرنده ارجاع <span className="text-red-500">*</span>
              </label>
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs font-bold text-stone-900 outline-none focus:border-amber-500"
                required
              >
                <option value="">-- انتخاب کاربر / مسئول --</option>
                {users.map((u) => {
                  const uOrg = orgs.find((o) => o.id === u.orgId);
                  return (
                    <option key={u.id} value={u.id}>
                      {formatUserDisplayFormal(u, uOrg)}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {/* Auto Signature Preview Card (No redundant checkboxes or role questions) */}
          {willAutoSign && (
            <div className="p-3 bg-stone-50 border border-stone-200 rounded-2xl space-y-1.5">
              <div className="text-[11px] font-black text-stone-700 flex items-center justify-between">
                <span>امضای دیجیتال قابل درج در سند:</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                  درج خودکار با تایید
                </span>
              </div>
              <SignaturePreviewCard user={currentUser} signature={hrSig} />
            </div>
          )}

          {/* Optional Remark / Note */}
          <div>
            <label className="text-xs font-black text-stone-700 block mb-1">
              یادداشت / هامش {actionType === 'UNFREEZE' ? <span className="text-red-500">*</span> : '(اختیاری)'}
            </label>
            <textarea
              placeholder={
                actionType === 'UNFREEZE'
                  ? 'علت بازگشایی قفل صورت‌جلسه را بنویسید...'
                  : 'توضیح یا ملاحظه اختیاری پیرامون امضا یا ارسال...'
              }
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={2}
              className="w-full p-3 bg-stone-50 border border-stone-200 rounded-xl text-xs font-bold text-stone-900 outline-none focus:bg-white focus:border-amber-500"
              required={actionType === 'UNFREEZE'}
            />
          </div>

          {/* Buttons */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              className={`px-5 py-2.5 rounded-xl text-xs font-black shadow-md transition-all flex items-center gap-2 cursor-pointer ${confirmBtnColor}`}
            >
              <Check size={16} />
              <span>{confirmBtnText}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
