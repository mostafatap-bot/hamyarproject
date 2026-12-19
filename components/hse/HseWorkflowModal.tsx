import React, { useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { WorkflowAction, Project } from '../../types';
import { SystemUser } from '../../systemAdminTypes';
import { WorkflowService } from '../../services/workflowService';
import { SystemAdminService } from '../../services/systemAdminService';
import { HRService } from '../../services/hrService';
import { SignaturePreviewCard } from '../../src/components/common/WorkflowIdentityBadges';
import {
  WorkflowApprovalModeSelector,
  WorkflowDecisionHeader,
  WorkflowRecipientCards,
  WorkflowQuickCommentChips,
} from '../../src/components/workflow/WorkflowCustodyBadge';
import {
  Button,
  FormField,
  Textarea,
  MotionModal,
  MotionFormContainer,
  appToast,
} from '../ui';

interface HseWorkflowModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  actionType: WorkflowAction | null;
  item: any;
  assignee: string;
  onAssigneeChange: (val: string) => void;
  comment: string;
  onCommentChange: (val: string) => void;
  currentUser: SystemUser | null;
  attachWorkflowSignature: boolean;
  setAttachWorkflowSignature: (val: boolean) => void;
  currentProject?: Project | null;
}

export const HseWorkflowModal: React.FC<HseWorkflowModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  actionType,
  item,
  assignee,
  onAssigneeChange,
  comment,
  onCommentChange,
  currentUser,
  attachWorkflowSignature,
  setAttachWorkflowSignature,
  currentProject,
}) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [touchedSubmit, setTouchedSubmit] = useState(false);

  const { isPM, isWorkshopManager } = WorkflowService.getUserRoleFlags(currentUser);
  const isPMOrWorkshopManager =
    isPM || isWorkshopManager || currentUser?.role === 'SYSTEM_ADMIN';

  const isRequiresAssignee = Boolean(
    actionType &&
      ([
        'SUBMIT',
        'RESUBMIT',
        'REASSIGN',
        'SEND_TO_CONSULTANT',
        'SEND_TO_EMPLOYER',
        'SEND_TO_CONTRACTOR',
        'RETURN_TO_CONTRACTOR',
        'RETURN_TO_CONSULTANT',
        'REJECT',
      ].includes(actionType as string) ||
        (actionType === 'APPROVE' && !isPMOrWorkshopManager))
  );

  const isCommentRequired = Boolean(
    actionType &&
      [
        'REJECT',
        'RETURN_TO_CONTRACTOR',
        'RETURN_TO_CONSULTANT',
        'UNFREEZE_BY_VARIATION',
      ].includes(actionType as string)
  );

  const recipientResolution = actionType
    ? WorkflowService.getEligibleRecipientsForAction(
        item,
        actionType,
        currentUser,
        currentProject?.id || item?.projectId
      )
    : { users: [] };
  const targetUsers = recipientResolution.users;

  const hrSig =
    HRService.getUserSignature(currentUser) ||
    currentUser?.signature ||
    HRService.generateDefaultSignature(currentUser);
  const isNoSignatureAction =
    actionType === 'REJECT' ||
    actionType === 'RETURN_TO_CONTRACTOR' ||
    actionType === 'RETURN_TO_CONSULTANT';

  const userOrgType = currentUser
    ? SystemAdminService.getOrganization(currentUser.orgId)?.type
    : undefined;
  const actionLabel = actionType
    ? WorkflowService.getActionLabel(actionType, userOrgType, currentUser?.id)
    : '';

  const assigneeError =
    touchedSubmit && isRequiresAssignee && !assignee
      ? 'انتخاب گیرنده یا ارجاع‌شونده برای این اقدام الزامی است.'
      : undefined;
  const commentError =
    (touchedSubmit || comment.length > 0) && isCommentRequired && !comment.trim()
      ? 'برای اقدامات رد، عودت یا بازگشایی، ثبت توضیحات الزامی می‌باشد.'
      : undefined;

  const isConfirmDisabled =
    (isRequiresAssignee && !assignee) || (isCommentRequired && !comment.trim());

  const handleConfirmClick = async () => {
    setTouchedSubmit(true);
    if (isConfirmDisabled) {
      appToast.error('لطفاً فیلدهای الزامی گردش کار را تکمیل نمایید.');
      return;
    }
    setIsSubmitting(true);
    try {
      await Promise.resolve(onConfirm());
      appToast.success(`اقدام «${actionLabel}» با موفقیت ثبت شد.`);
      setTouchedSubmit(false);
    } catch (err: any) {
      appToast.error(err?.message || 'خطا در ثبت اقدام گردش کار.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <MotionModal
      isOpen={Boolean(isOpen && actionType)}
      onClose={() => {
        if (isSubmitting) return;
        setTouchedSubmit(false);
        onClose();
      }}
      overlayClassName="z-[150]"
      maxWidthClass="max-w-lg"
      className="overflow-hidden text-zinc-900 dark:text-zinc-50"
    >
      {actionType && (
        <>
          <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex justify-between items-center bg-zinc-50/70 dark:bg-zinc-900/50">
            <h3 className="font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2 text-sm md:text-base">
              <ShieldAlert size={18} className="text-amber-600 shrink-0" />
              <span>تایید اقدام گردش کار: {actionLabel}</span>
            </h3>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => {
                setTouchedSubmit(false);
                onClose();
              }}
              disabled={isSubmitting}
              className="h-8 w-8"
              title="بستن"
            >
              <X size={16} />
            </Button>
          </div>

          <MotionFormContainer className="p-5 sm:p-6 space-y-4 max-h-[80vh] overflow-y-auto custom-scrollbar">
            <WorkflowDecisionHeader item={item} action={actionType} />

            {(isRequiresAssignee || actionType === 'APPROVE') && (
              <div className="space-y-3">
                <WorkflowApprovalModeSelector
                  action={actionType}
                  currentUser={currentUser}
                  userOrgType={userOrgType}
                  hasAssigneeSelected={Boolean(assignee)}
                  onSelectFinalInternalApproval={() => onAssigneeChange('')}
                  onSelectStepReferral={() => {
                    if (!assignee && targetUsers.length > 0) {
                      onAssigneeChange(targetUsers[0].id);
                    }
                  }}
                />

                {!(actionType === 'APPROVE' && isPMOrWorkshopManager && !assignee) && (
                  <FormField error={assigneeError}>
                    <WorkflowRecipientCards
                      users={targetUsers}
                      selectedUserId={assignee}
                      onSelect={(id) => onAssigneeChange(id)}
                      action={actionType}
                    />
                  </FormField>
                )}
              </div>
            )}

            <div className="space-y-2">
              <WorkflowQuickCommentChips
                action={actionType}
                currentComment={comment}
                onSelectChip={(next) => onCommentChange(next)}
              />
              <FormField
                label="توضیحات و هامش (دستور کار / ملاحظات ایمنی)"
                htmlFor="hse-workflow-comment"
                required={isCommentRequired}
                error={commentError}
              >
                <Textarea
                  id="hse-workflow-comment"
                  value={comment}
                  onChange={(e) => onCommentChange(e.target.value)}
                  rows={3}
                  hasError={Boolean(commentError)}
                  placeholder={
                    isCommentRequired
                      ? 'درج دلیل و شرح دقیق اشکال/عودت یا بازگشایی الزامی است...'
                      : 'توضیحات و ملاحظات نظارتی خود را اینجا ثبت فرمایید...'
                  }
                />
              </FormField>
            </div>

            {!isNoSignatureAction && (
              <div className="space-y-2.5 border-t border-zinc-200 dark:border-zinc-800 pt-3.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={attachWorkflowSignature}
                      onChange={(e) => setAttachWorkflowSignature(e.target.checked)}
                      className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer accent-amber-600"
                    />
                    <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      درج امضای الکترونیکی دیجیتال در سوابق و فرم چاپی
                    </span>
                  </label>
                  <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                    تایید رسمی
                  </span>
                </div>

                {attachWorkflowSignature && (
                  <div className="p-3 bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 rounded-xl">
                    <SignaturePreviewCard user={currentUser} signature={hrSig} />
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setTouchedSubmit(false);
                  onClose();
                }}
                disabled={isSubmitting}
              >
                انصراف
              </Button>
              <Button
                type="button"
                variant={isNoSignatureAction ? 'destructive' : 'primary'}
                onClick={handleConfirmClick}
                disabled={isConfirmDisabled}
                isLoading={isSubmitting}
                loadingText="در حال ثبت اقدام..."
              >
                تایید و ثبت اقدام
              </Button>
            </div>
          </MotionFormContainer>
        </>
      )}
    </MotionModal>
  );
};
