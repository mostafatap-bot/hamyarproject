import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftCircle, History, ScrollText, Send, X } from 'lucide-react';
import { Project, WorkflowAction, WorkflowEvent } from '../../../../types';
import { OrganizationType, SystemUser } from '../../../../systemAdminTypes';
import { SystemAdminService } from '../../../../services/systemAdminService';
import { WorkflowService } from '../../../../services/workflowService';
import { HRService } from '../../../../services/hrService';
import { formatUserDisplayFormal } from '../../../utils/userFormatter';
import {
  SignaturePreviewCard,
  WorkflowHistoryParticipants,
} from '../../../components/common/WorkflowIdentityBadges';

export interface PlanningWorkflowConfirmPayload {
  comment: string;
  assigneeId?: string;
  assigneeName?: string;
  targetOrgId?: string;
  signature?: string;
  attachSignature?: boolean;
  roleKey?: string;
}

interface WorkflowActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  docCode?: string;
  action: WorkflowAction | null;
  currentUser: SystemUser | null;
  userOrgType?: OrganizationType;
  projectId: string;
  project?: Project;
  docItem?: any;
  workflowHistory?: WorkflowEvent[];
  onConfirm: (payload: PlanningWorkflowConfirmPayload) => void;
}

export const WorkflowActionModal: React.FC<WorkflowActionModalProps> = ({
  isOpen,
  onClose,
  title,
  docCode,
  action,
  currentUser,
  userOrgType,
  projectId,
  project,
  docItem,
  workflowHistory = [],
  onConfirm,
}) => {
  const [comment, setComment] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [attachSignature, setAttachSignature] = useState(true);
  const [showHistoryOnly, setShowHistoryOnly] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setComment('');
      setAssigneeId('');
      setAttachSignature(true);
      setShowHistoryOnly(!action);
    }
  }, [isOpen, action]);

  const safeHistory = useMemo(
    () => (Array.isArray(workflowHistory) ? workflowHistory.filter(Boolean) : []),
    [workflowHistory],
  );

  const candidateUsers = useMemo(() => {
    const allUsers = SystemAdminService.getUsers().filter(Boolean);
    const orgs = SystemAdminService.getOrganizations().filter(Boolean);
    const projectUsers = allUsers.filter((u) => {
      if (!u || u.id === currentUser?.id) return false;
      if (!SystemAdminService.canUserAccessProject(projectId, u)) return false;
      if (action === 'SEND_TO_CONSULTANT' || action === 'RETURN_TO_CONSULTANT') {
        const org = orgs.find((o) => o.id === u.orgId);
        return org?.type === OrganizationType.CONSULTANT;
      }
      if (action === 'SEND_TO_EMPLOYER') {
        const org = orgs.find((o) => o.id === u.orgId);
        return org?.type === OrganizationType.EMPLOYER;
      }
      if (action === 'RETURN_TO_CONTRACTOR' || action === 'SEND_TO_CONTRACTOR') {
        const org = orgs.find((o) => o.id === u.orgId);
        return org?.type === OrganizationType.CONTRACTOR;
      }
      if (action === 'SUBMIT' || action === 'RESUBMIT' || action === 'REASSIGN') {
        return u.orgId === currentUser?.orgId;
      }
      if (action === 'APPROVE' || action === 'REJECT') {
        return u.orgId === currentUser?.orgId;
      }
      return true;
    });
    return projectUsers;
  }, [action, currentUser, projectId]);

  if (!isOpen) return null;

  const isNoSignatureAction =
    action === 'REJECT' ||
    action === 'RETURN_TO_CONTRACTOR' ||
    action === 'RETURN_TO_CONSULTANT';

  const isInterOrg =
    action === 'SEND_TO_CONSULTANT' ||
    action === 'SEND_TO_EMPLOYER' ||
    action === 'FINAL_APPROVE';

  const needsAssignee =
    action === 'SUBMIT' ||
    action === 'RESUBMIT' ||
    action === 'REASSIGN' ||
    action === 'SEND_TO_CONSULTANT' ||
    action === 'SEND_TO_EMPLOYER' ||
    action === 'SEND_TO_CONTRACTOR' ||
    action === 'RETURN_TO_CONTRACTOR' ||
    action === 'RETURN_TO_CONSULTANT' ||
    action === 'REJECT' ||
    action === 'APPROVE';

  const requiresComment =
    action === 'REJECT' ||
    action === 'RETURN_TO_CONTRACTOR' ||
    action === 'RETURN_TO_CONSULTANT' ||
    action === 'UNFREEZE_BY_VARIATION';

  const isSubmitDisabled = (() => {
    if (!action || !currentUser) return true;
    const ut = String(currentUser?.jobTitle || '').trim();
    const ul = String(currentUser?.jobLevel || '').trim();
    const matchesRole = (str: string, roleName: string) =>
      String(str || '').replace(/ك/g, 'ک').replace(/ي/g, 'ی').includes(String(roleName || '').replace(/ك/g, 'ک').replace(/ي/g, 'ی'));
    const isPMOrWorkshopManager =
      currentUser?.role === 'SYSTEM_ADMIN' ||
      currentUser?.role === 'ORG_MANAGER' ||
      currentUser?.role === 'ORG_ADMIN' ||
      matchesRole(ut, 'مدیر پروژه') ||
      matchesRole(ul, 'مدیر پروژه') ||
      matchesRole(ut, 'مدیر طرح') ||
      matchesRole(ul, 'مدیر طرح') ||
      matchesRole(ut, 'نماینده') ||
      matchesRole(ul, 'نماینده') ||
      matchesRole(ut, 'مجری') ||
      matchesRole(ul, 'مجری') ||
      matchesRole(ut, 'سرپرست کارگاه') ||
      matchesRole(ul, 'سرپرست کارگاه') ||
      matchesRole(ut, 'سرپرست نظارت') ||
      matchesRole(ul, 'سرپرست نظارت') ||
      matchesRole(ut, 'رئیس کارگاه') ||
      matchesRole(ul, 'رئیس کارگاه') ||
      matchesRole(ut, 'مدیر کارگاه') ||
      matchesRole(ul, 'مدیر کارگاه') ||
      matchesRole(ut, 'ناظر مقیم') ||
      matchesRole(ul, 'ناظر مقیم');

    if (action === 'REJECT' && (!comment.trim() || !assigneeId)) {
      return true;
    }

    const actionsRequiringAssignee = [
      'SUBMIT',
      'RESUBMIT',
      'REASSIGN',
      'SEND_TO_CONSULTANT',
      'SEND_TO_EMPLOYER',
      'SEND_TO_CONTRACTOR',
      'RETURN_TO_CONTRACTOR',
      'RETURN_TO_CONSULTANT',
    ];

    if (action === 'APPROVE' && !isPMOrWorkshopManager && !assigneeId) {
      return true;
    }

    if (actionsRequiringAssignee.includes(action) && !assigneeId) {
      return true;
    }

    if (requiresComment && !comment.trim()) {
      return true;
    }

    return false;
  })();

  const hrSig = currentUser
    ? HRService.getUserSignature(currentUser) ||
      currentUser?.signature ||
      HRService.generateDefaultSignature(currentUser)
    : undefined;

  const resolveTargetOrgId = (userObj?: SystemUser): string | undefined => {
    const orgs = SystemAdminService.getOrganizations();
    const projOrgs = project
      ? SystemAdminService.resolveProjectParticipatingOrgs(project)
      : null;

    if (action === 'SEND_TO_CONSULTANT' || action === 'RETURN_TO_CONSULTANT') {
      return (
        userObj?.orgId ||
        projOrgs?.consultantOrg?.id ||
        project?.consultantOrgId ||
        orgs.find((o) => o.type === OrganizationType.CONSULTANT)?.id
      );
    }
    if (action === 'SEND_TO_EMPLOYER') {
      return (
        userObj?.orgId ||
        projOrgs?.employerOrg?.id ||
        project?.employerOrgId ||
        orgs.find((o) => o.type === OrganizationType.EMPLOYER)?.id
      );
    }
    if (action === 'RETURN_TO_CONTRACTOR' || action === 'SEND_TO_CONTRACTOR') {
      return (
        userObj?.orgId ||
        docItem?.ownerOrgId ||
        projOrgs?.contractorOrg?.id ||
        project?.contractorOrgId ||
        orgs.find((o) => o.type === OrganizationType.CONTRACTOR)?.id
      );
    }
    return userObj?.orgId || currentUser?.orgId;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitDisabled || !currentUser || !action) return;

    const userObj = candidateUsers.find((u) => u.id === assigneeId);
    const orgObj = userObj?.orgId
      ? SystemAdminService.getOrganization(userObj.orgId)
      : undefined;
    const assigneeName = userObj
      ? formatUserDisplayFormal(userObj, orgObj)
      : undefined;

    const selectedSignature =
      !isNoSignatureAction && attachSignature && hrSig ? hrSig : undefined;

    onConfirm({
      comment: comment.trim(),
      assigneeId: assigneeId || undefined,
      assigneeName,
      targetOrgId: resolveTargetOrgId(userObj),
      signature: selectedSignature,
      attachSignature: isNoSignatureAction ? false : Boolean(attachSignature),
      roleKey: HRService.getUserHRProfile(currentUser)?.roleKey,
    });
    setComment('');
    setAssigneeId('');
  };

  const submitBtnColorClass =
    action === 'REJECT' ||
    action === 'RETURN_TO_CONTRACTOR' ||
    action === 'RETURN_TO_CONSULTANT'
      ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-500/20'
      : action === 'UNFREEZE_BY_VARIATION'
      ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/20'
      : action === 'APPROVE' || action === 'FINAL_APPROVE'
      ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/20'
      : 'bg-stone-900 hover:bg-stone-800 dark:bg-amber-600 dark:hover:bg-amber-700 text-white shadow-stone-900/20';

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-stone-950/60 backdrop-blur-sm" dir="rtl">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-[2rem] shadow-2xl overflow-hidden text-right">
        <div className="flex items-center justify-between px-6 py-5 border-b border-stone-200 dark:border-slate-800">
          <div>
            <h3 className="text-base font-black text-stone-900 dark:text-white flex items-center gap-2">
              {!action && <ScrollText size={18} className="text-stone-600 dark:text-amber-500 shrink-0" />}
              <span>
                {action
                  ? WorkflowService.getActionLabel(action, userOrgType)
                  : 'تاریخچه تغییرات'}
              </span>
            </h3>
            <p className="text-xs font-bold text-stone-500 dark:text-slate-400 mt-0.5">
              {title}
              {docCode ? ` · شماره: ${docCode}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
          {action && (
            <div className="flex items-center gap-2 border-b border-stone-100 dark:border-slate-800 pb-3">
              <button
                type="button"
                onClick={() => setShowHistoryOnly(false)}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  !showHistoryOnly
                    ? 'bg-stone-900 text-white dark:bg-amber-600 dark:text-white shadow-sm'
                    : 'text-stone-500 dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800'
                }`}
              >
                اجرای اقدام گردش کار
              </button>
              <button
                type="button"
                onClick={() => setShowHistoryOnly(true)}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                  showHistoryOnly
                    ? 'bg-stone-900 text-white dark:bg-amber-600 dark:text-white shadow-sm'
                    : 'text-stone-500 dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800'
                }`}
              >
                <History size={14} />
                سوابق ارجاعات ({safeHistory.length})
              </button>
            </div>
          )}

          {action && !showHistoryOnly ? (
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              {needsAssignee && (
                <div>
                  <label className="block font-black text-stone-700 dark:text-slate-300 mb-1.5">
                    گیرنده / اقدام‌کننده بعدی
                    {action !== 'APPROVE' ? ' (اجباری)' : ''}
                  </label>
                  <select
                    value={assigneeId}
                    onChange={(e) => setAssigneeId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-stone-900 dark:text-slate-100 font-bold outline-none focus:border-amber-500"
                  >
                    <option value="">
                      {candidateUsers.length > 0
                        ? '-- انتخاب کاربر گیرنده --'
                        : 'هیچ کاربر مجازی در واحد مقصد یافت نشد'}
                    </option>
                    {(candidateUsers || []).filter(Boolean).map((u) => {
                      const org = u.orgId
                        ? SystemAdminService.getOrganization(u.orgId)
                        : undefined;
                      return (
                        <option key={u.id} value={u.id}>
                          {formatUserDisplayFormal(u, org)}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-black text-stone-700 dark:text-slate-300 mb-1.5">
                  {requiresComment
                    ? 'علت رد / عودت / بازگشایی (اجباری)'
                    : 'توضیحات / دستور کارشناسی (اختیاری)'}
                </label>
                <textarea
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="توضیحات فنی یا حقوقی جهت ثبت در تاریخچه گردش کار..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-stone-900 dark:text-slate-100 font-bold outline-none focus:border-amber-500"
                />
              </div>

              {!isNoSignatureAction && currentUser && (
                <div className="space-y-2 border-t border-stone-200 dark:border-slate-800 pt-4 mt-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={attachSignature}
                        onChange={(e) => setAttachSignature(e.target.checked)}
                        className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer accent-amber-600"
                      />
                      <span className="text-xs font-bold text-stone-800 dark:text-slate-200">
                        درج امضای الکترونیکی در گزارشات و سند
                      </span>
                    </label>
                    {isInterOrg ? (
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60">
                        الزامی (بین‌سازمانی)
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                        اختیاری (درون‌سازمانی)
                      </span>
                    )}
                  </div>

                  {attachSignature && (
                    <div className="p-3 bg-stone-50 dark:bg-slate-800/70 border border-stone-200 dark:border-slate-700 rounded-xl">
                      <SignaturePreviewCard user={currentUser} signature={hrSig} />
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 font-bold hover:bg-stone-200 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap shrink-0"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={isSubmitDisabled}
                  className={`px-5 py-2.5 rounded-xl font-black flex items-center gap-1.5 shadow-lg transition-all whitespace-nowrap shrink-0 ${
                    isSubmitDisabled
                      ? 'opacity-45 cursor-not-allowed bg-stone-400 text-white'
                      : `cursor-pointer ${submitBtnColorClass}`
                  }`}
                >
                  <Send size={14} />
                  تایید و انجام
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4 text-right" dir="rtl">
              {safeHistory.length === 0 ? (
                <p className="text-center text-xs font-bold text-stone-400 py-8">
                  هیچ سابقه‌ای ثبت نشده است.
                </p>
              ) : (
                [...safeHistory]
                  .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0))
                  .map((event, idx) => (
                    <div key={event.id || `wf-${idx}`} className="flex gap-4 relative">
                      <div className="flex flex-col items-center">
                        <div
                          className={`w-3 h-3 rounded-full z-10 ${
                            event.action === 'APPROVE' || event.action === 'FINAL_APPROVE'
                              ? 'bg-emerald-500'
                              : event.action === 'REJECT' ||
                                event.action === 'RETURN_TO_CONTRACTOR' ||
                                event.action === 'RETURN_TO_CONSULTANT'
                              ? 'bg-red-500'
                              : 'bg-amber-500'
                          }`}
                        />
                        {idx < safeHistory.length - 1 && (
                          <div className="w-0.5 flex-1 bg-stone-200 dark:bg-slate-700 my-1" />
                        )}
                      </div>
                      <div className="flex-1 pb-5 text-right" dir="rtl">
                        <div className="flex justify-between items-start gap-2 mb-1">
                          <span className="font-black text-stone-800 dark:text-slate-100 text-xs">
                            {WorkflowService.getActionLabel(event.action, undefined, event.actorUserId)}
                          </span>
                          <span className="text-[10px] text-stone-400 font-bold dir-ltr whitespace-nowrap">
                            {Number(event.timestamp) ? new Date(Number(event.timestamp)).toLocaleString('fa-IR') : '---'}
                          </span>
                        </div>
                        <WorkflowHistoryParticipants event={event} variant="amber" />
                        {event.comment && event.action !== 'EDIT' && (
                          <div className="text-[11px] text-stone-600 dark:text-slate-200 bg-stone-50 dark:bg-slate-800/70 p-2.5 rounded-xl border border-stone-200 dark:border-slate-700 italic mt-1.5">
                            <span className="block">"{event.comment}"</span>
                          </div>
                        )}
                        <div className="flex items-center gap-2 mt-1.5">
                          <span className="text-[9px] px-2 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-500 dark:text-slate-300 font-bold">
                            {WorkflowService.getStatusLabel(event.fromStatus)}
                          </span>
                          <ArrowLeftCircle size={10} className="text-stone-300 dark:text-slate-600" />
                          <span className="text-[9px] px-2 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-500 dark:text-slate-300 font-bold">
                            {WorkflowService.getStatusLabel(event.toStatus)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
