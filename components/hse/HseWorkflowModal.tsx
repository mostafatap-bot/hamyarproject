import React from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { WorkflowAction, Project } from '../../types';
import { OrganizationType, SystemUser } from '../../systemAdminTypes';
import { WorkflowService } from '../../services/workflowService';
import { SystemAdminService } from '../../services/systemAdminService';
import { HRService } from '../../services/hrService';
import { formatUserDisplayFormal } from '../../src/utils/userFormatter';
import { SignaturePreviewCard } from '../../src/components/common/WorkflowIdentityBadges';
import {
  WorkflowApprovalModeSelector,
  WorkflowDecisionHeader,
  WorkflowRecipientCards,
  WorkflowQuickCommentChips,
} from '../../src/components/workflow/WorkflowCustodyBadge';

interface HseWorkflowModalProps {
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
  if (!isOpen || !actionType) return null;

  const { isPM, isWorkshopManager } = WorkflowService.getUserRoleFlags(currentUser);
  const isPMOrWorkshopManager =
    isPM || isWorkshopManager || currentUser?.role === 'SYSTEM_ADMIN';

  const isRequiresAssignee =
    [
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
    (actionType === 'APPROVE' && !isPMOrWorkshopManager);

  const isCommentRequired = [
    'REJECT',
    'RETURN_TO_CONTRACTOR',
    'RETURN_TO_CONSULTANT',
    'UNFREEZE_BY_VARIATION',
  ].includes(actionType as string);

  const recipientResolution = WorkflowService.getEligibleRecipientsForAction(
    item,
    actionType,
    currentUser,
    currentProject?.id || item?.projectId,
  );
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
  const actionLabel = WorkflowService.getActionLabel(
    actionType,
    userOrgType,
    currentUser?.id,
  );
  const isConfirmDisabled =
    (isRequiresAssignee && !assignee) || (isCommentRequired && !comment.trim());

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs animate-fadeIn"
      dir="rtl"
    >
      <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden border border-stone-200 dark:border-slate-800">
        <div className="p-5 border-b border-stone-200 dark:border-slate-800 flex justify-between items-center bg-stone-50/70 dark:bg-slate-800/50">
          <h3 className="font-black text-stone-800 dark:text-white flex items-center gap-2 text-sm md:text-base">
            <ShieldAlert size={20} className="text-amber-600" />
            تایید اقدام گردش کار: {actionLabel}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-2 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-full transition-colors text-stone-500 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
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
                <WorkflowRecipientCards
                  users={targetUsers}
                  selectedUserId={assignee}
                  onSelect={(id) => onAssigneeChange(id)}
                  action={actionType}
                />
              )}
            </div>
          )}

          <div className="space-y-2">
            <WorkflowQuickCommentChips
              action={actionType}
              currentComment={comment}
              onSelectChip={(next) => onCommentChange(next)}
            />
            <label className="text-xs font-black text-stone-700 dark:text-slate-300 block">
              توضیحات و هامش (دستور کار / ملاحظات ایمنی){isCommentRequired ? ' *' : ''}:
            </label>
            <textarea
              value={comment}
              onChange={(e) => onCommentChange(e.target.value)}
              rows={3}
              placeholder={
                isCommentRequired
                  ? 'درج دلیل و شرح دقیق اشکال/عودت یا بازگشایی الزامی است...'
                  : 'توضیحات و ملاحظات نظارتی خود را اینجا ثبت فرمایید...'
              }
              className="w-full bg-stone-50 dark:bg-slate-800 border border-stone-300 dark:border-slate-700 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-stone-800 dark:text-slate-200 outline-none focus:border-amber-500 resize-none"
            />
            {isCommentRequired && !comment.trim() && (
              <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                برای اقدامات رد، عودت یا بازگشایی، ثبت توضیحات الزامی می‌باشد.
              </p>
            )}
          </div>

          {!isNoSignatureAction && (
            <div className="space-y-2 border-t border-stone-200 dark:border-slate-800 pt-3">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={attachWorkflowSignature}
                    onChange={(e) => setAttachWorkflowSignature(e.target.checked)}
                    className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer accent-amber-600"
                  />
                  <span className="text-xs font-bold text-stone-800 dark:text-slate-200">
                    درج امضای الکترونیکی دیجیتال در سوابق و فرم چاپی
                  </span>
                </label>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                  تایید رسمی
                </span>
              </div>

              {attachWorkflowSignature && (
                <div className="p-3 bg-stone-50 dark:bg-slate-800/80 border border-stone-200 dark:border-slate-700 rounded-xl">
                  <SignaturePreviewCard user={currentUser} signature={hrSig} />
                </div>
              )}
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-600 dark:text-slate-300 font-bold text-xs transition-colors cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={isConfirmDisabled}
              className={`flex-1 py-2.5 rounded-xl font-black text-xs shadow-md transition-all text-white ${
                isConfirmDisabled
                  ? 'bg-stone-300 dark:bg-slate-700 text-stone-500 cursor-not-allowed shadow-none'
                  : 'bg-amber-600 hover:bg-amber-700 active:scale-95 cursor-pointer'
              }`}
            >
              تایید و ثبت اقدام
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
