import React, { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import {
  X,
  Check,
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
import {
  Button,
  FormField,
  Select,
  Textarea,
  MotionModal,
  MotionFormContainer,
  appToast,
} from '../../../components/ui';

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
  }) => void | Promise<void>;
}

interface MeetingActionFormValues {
  assigneeId: string;
  comment: string;
}

const isUserInAttendeesList = (
  m: MeetingMinuteRecord | null,
  user: SystemUser | null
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
      typeof name === 'string' && getAttendeeMatchScore({ name } as any, user) > 0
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
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<MeetingActionFormValues>({
    defaultValues: { assigneeId: '', comment: '' },
    mode: 'onSubmit',
  });

  useEffect(() => {
    if (isOpen) {
      reset({ assigneeId: '', comment: '' });
    }
  }, [isOpen, actionType, meeting?.id, reset]);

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
  let confirmVariant: 'primary' | 'destructive' = 'primary';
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
      IconComponent = Send;
      break;

    case 'APPROVE':
    case 'FINAL_APPROVE':
      modalTitle =
        actionType === 'FINAL_APPROVE'
          ? 'تصویب و ابلاغ قطعی صورت‌جلسه'
          : 'تایید صورت‌جلسه و ثبت امضا';
      confirmBtnText = 'تایید و ثبت امضای رسمی';
      IconComponent = FileCheck;
      break;

    case 'REJECT':
      modalTitle = 'رد صورت‌جلسه';
      confirmBtnText = 'رد قطعی صورت‌جلسه';
      confirmVariant = 'destructive';
      IconComponent = UserX;
      break;

    case 'RETURN_TO_CONTRACTOR':
    case 'RETURN_TO_CONSULTANT':
      modalTitle =
        actionType === 'RETURN_TO_CONTRACTOR'
          ? 'عودت صورت‌جلسه به پیمانکار جهت اصلاح'
          : 'عودت صورت‌جلسه به مشاور جهت بازبینی';
      confirmBtnText = 'عودت صورت‌جلسه';
      confirmVariant = 'destructive';
      IconComponent = CornerUpLeft;
      break;

    case 'REASSIGN':
      modalTitle = 'ارجاع صورت‌جلسه به کارشناس / همکار';
      confirmBtnText = 'ثبت ارجاع';
      IconComponent = ArrowRightLeft;
      showAssignee = true;
      break;

    case 'SEND_TO_ATTENDEES':
      modalTitle = 'ارسال رسمی به کلیه حاضرین جهت ثبت امضا';
      confirmBtnText = isUserAttendee
        ? 'ثبت امضای من و ارسال به حاضرین'
        : 'ارسال سراسری به حاضرین';
      IconComponent = Send;
      break;

    case 'SIGN_AS_ATTENDEE':
      modalTitle = 'ثبت امضای دیجیتال در صورت‌جلسه';
      confirmBtnText = 'تایید و درج امضای دیجیتال';
      IconComponent = PenTool;
      break;

    case 'UNFREEZE':
      modalTitle = 'رفع قفل و بازگشایی صورت‌جلسه (دستگاه کارفرما)';
      confirmBtnText = 'تایید رفع قفل و بازگشایی';
      IconComponent = Unlock;
      break;
  }

  const onSubmitForm = async (values: MeetingActionFormValues) => {
    const selectedUser = users.find((u) => u.id === values.assigneeId);
    setIsSubmitting(true);
    try {
      await Promise.resolve(
        onConfirm({
          actionType,
          comment: values.comment.trim(),
          assigneeId: selectedUser?.id,
          assigneeName: selectedUser
            ? formatUserDisplayFormal(
                selectedUser,
                orgs.find((o) => o.id === selectedUser.orgId)
              )
            : undefined,
          attachSignature: willAutoSign,
          signatureDataUrl: willAutoSign ? userSignature : undefined,
          asRole: 'ATTENDEE',
        })
      );
      appToast.success(`${modalTitle} با موفقیت انجام شد.`);
      onClose();
    } catch (error: any) {
      console.error('Error submitting meeting action workflow:', error);
      appToast.error(error?.message || 'خطا در ثبت اقدام صورت‌جلسه.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <MotionModal
      isOpen={Boolean(isOpen && meeting)}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      overlayClassName="z-[80]"
      maxWidthClass="max-w-lg"
      className="overflow-hidden text-zinc-900 dark:text-zinc-50"
    >
      {meeting && (
        <>
          {/* Header */}
          <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 flex items-center justify-between">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-200 dark:border-amber-900/60 shrink-0">
                <IconComponent size={19} />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-sm text-zinc-900 dark:text-zinc-50 truncate">
                  {modalTitle}
                </h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                  سند: {meeting.minuteNumber || 'MOM-PRJ'} - {meeting.title}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              disabled={isSubmitting}
              className="h-8 w-8 shrink-0"
              title="بستن"
            >
              <X size={16} />
            </Button>
          </div>

          {/* Body Form */}
          <MotionFormContainer>
            <form
              noValidate
              onSubmit={handleSubmit(onSubmitForm)}
              className="p-6 space-y-4"
            >
              {actionType === 'SEND_TO_ATTENDEES' && (
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl text-xs text-amber-950 dark:text-amber-200 leading-relaxed font-medium">
                  با ارسال صورت‌جلسه به حاضرین، سند از حالت پیش‌نویس خارج شده و متن آن{' '}
                  <strong>غیرقابل ویرایش</strong> می‌گردد.
                  {isUserAttendee && (
                    <span className="block mt-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                      چون شما نیز در فهرست حاضرین این جلسه هستید، امضای دیجیتال شما هم‌زمان ثبت خواهد شد.
                    </span>
                  )}
                </div>
              )}

              {actionType === 'UNFREEZE' && (
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl text-xs text-amber-950 dark:text-amber-200 leading-relaxed font-medium">
                  با رفع قفل توسط کارفرما، صورت‌جلسه به حالت پیش‌نویس بازگشته و امکان ویرایش مجدد و ارسال دوباره به حاضرین فراهم می‌شود.
                </div>
              )}

              {actionType === 'SIGN_AS_ATTENDEE' && (
                <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 rounded-xl text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed font-medium flex items-start gap-2.5">
                  <CheckCircle2 size={17} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    با تأیید این پنجره، امضای دیجیتال شما با سمت سازمانی ثبت‌شده در چارت پروژه پای صورت‌جلسه درج می‌شود. پس از تکمیل امضای کلیه حاضرین، سند به‌صورت خودکار مصوب و قفل خواهد شد.
                  </span>
                </div>
              )}

              {showAssignee && (
                <FormField
                  label="انتخاب گیرنده ارجاع"
                  htmlFor="meeting-action-assignee"
                  required
                  error={errors.assigneeId?.message}
                >
                  <Select
                    id="meeting-action-assignee"
                    hasError={Boolean(errors.assigneeId)}
                    {...register('assigneeId', {
                      validate: (val) =>
                        actionType !== 'REASSIGN' ||
                        Boolean(val) ||
                        'لطفاً گیرنده ارجاع را انتخاب فرمایید.',
                    })}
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
                  </Select>
                </FormField>
              )}

              {/* Auto Signature Preview Card */}
              {willAutoSign && (
                <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl space-y-2">
                  <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 flex items-center justify-between">
                    <span>امضای دیجیتال قابل درج در سند</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                      درج خودکار با تایید
                    </span>
                  </div>
                  <SignaturePreviewCard user={currentUser} signature={hrSig} />
                </div>
              )}

              {/* Remark / Note */}
              <FormField
                label={actionType === 'UNFREEZE' ? 'علت بازگشایی و هامش' : 'یادداشت / هامش (اختیاری)'}
                htmlFor="meeting-action-comment"
                required={actionType === 'UNFREEZE'}
                error={errors.comment?.message}
              >
                <Textarea
                  id="meeting-action-comment"
                  rows={2}
                  hasError={Boolean(errors.comment)}
                  placeholder={
                    actionType === 'UNFREEZE'
                      ? 'علت بازگشایی قفل صورت‌جلسه را بنویسید...'
                      : 'توضیح یا ملاحظه اختیاری پیرامون امضا یا ارسال...'
                  }
                  {...register('comment', {
                    validate: (val) =>
                      actionType !== 'UNFREEZE' ||
                      val.trim().length > 0 ||
                      'لطفاً دلیل بازگشایی قفل صورت‌جلسه را بنویسید.',
                  })}
                />
              </FormField>

              {/* Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onClose}
                  disabled={isSubmitting}
                >
                  انصراف
                </Button>
                <Button
                  type="submit"
                  variant={confirmVariant}
                  isLoading={isSubmitting}
                  loadingText="در حال ثبت اقدام..."
                  leftIcon={<Check size={15} />}
                >
                  {confirmBtnText}
                </Button>
              </div>
            </form>
          </MotionFormContainer>
        </>
      )}
    </MotionModal>
  );
};
