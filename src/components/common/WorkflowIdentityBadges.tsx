import React from 'react';
import { CheckCircle, AlertTriangle, User, Send, Building2 } from 'lucide-react';
import { WorkflowEvent } from '../../../types';
import { SystemUser } from '../../../systemAdminTypes';
import {
  resolveWorkflowEventParticipants,
  resolveFullUserIdentity,
  formatSignatureDate,
} from '../../utils/userFormatter';

interface WorkflowHistoryParticipantsProps {
  event: WorkflowEvent | Record<string, any>;
  variant?: 'default' | 'amber';
}

/**
 * Standardized Sender + Recipient + Digital Signature identity renderer
 * for all Workflow History modals across the entire application.
 * Always displays: Full Name - Exact Job Title - Company Name (+ Signature & Date when signed).
 */
export const WorkflowHistoryParticipants: React.FC<WorkflowHistoryParticipantsProps> = ({
  event,
  variant = 'default',
}) => {
  const { actor, assignee, signatureDate } = resolveWorkflowEventParticipants(event);

  const recipientClasses =
    variant === 'amber'
      ? 'text-[10px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-lg w-fit mb-1.5 font-bold border border-amber-200/70 dark:border-amber-900/60 flex items-center gap-1.5'
      : 'text-[10px] text-indigo-900 dark:text-indigo-200 bg-indigo-50/80 dark:bg-indigo-950/40 px-2.5 py-1 rounded-lg w-fit mb-1.5 font-bold border border-indigo-200/70 dark:border-indigo-900/60 flex items-center gap-1.5';

  return (
    <div className="space-y-1 mb-1.5">
      <div className="text-[11px] text-stone-600 dark:text-slate-400 flex items-start gap-1.5 leading-snug">
        <User size={12} className="shrink-0 mt-0.5 text-stone-400" />
        <span>
          <span className="text-stone-500 dark:text-slate-400">فرستنده / اقدام‌کننده: </span>
          <span className="font-bold text-stone-800 dark:text-slate-100">
            {actor.displayLabel}
          </span>
        </span>
      </div>

      {assignee && assignee.displayLabel && (
        <div className={recipientClasses}>
          <Send size={11} className="shrink-0" />
          <span>گیرنده: {assignee.displayLabel}</span>
        </div>
      )}

      {event?.signature && (
        <div className="mt-1.5 p-2 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/60 flex items-center justify-between gap-3">
          <div className="min-w-0 text-[10px] space-y-0.5">
            <div className="font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
              <CheckCircle size={11} className="shrink-0" />
              <span>امضای الکترونیکی ثبت‌شده</span>
            </div>
            <div className="font-bold text-stone-800 dark:text-slate-200 truncate">
              {actor.fullName}
              {actor.jobTitle ? ` — ${actor.jobTitle}` : ''}
            </div>
            <div className="text-stone-600 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {actor.orgName && (
                <span className="inline-flex items-center gap-0.5 font-semibold">
                  <Building2 size={10} className="shrink-0 text-stone-400" />
                  {actor.orgName}
                </span>
              )}
              <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                تاریخ امضا: {signatureDate}
              </span>
            </div>
          </div>
          <div className="w-16 h-10 bg-white border border-emerald-200 rounded-lg p-1 flex items-center justify-center shrink-0">
            <img
              src={event.signature}
              alt="امضای کاربر"
              className="max-h-full max-w-full object-contain mix-blend-multiply"
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface SignaturePreviewCardProps {
  user?: Partial<SystemUser> | null;
  signature?: string | null;
  date?: string;
}

/**
 * Standardized signature preview block for Workflow Action modals.
 * Displays: Signature image + Full Name + Exact Job Title + Company Name + Today's Shamsi Signing Date.
 */
export const SignaturePreviewCard: React.FC<SignaturePreviewCardProps> = ({
  user,
  signature,
  date,
}) => {
  const identity = resolveFullUserIdentity(user || undefined);
  const sigImage = signature || identity.signature;
  const sigDate = formatSignatureDate(date);

  if (!sigImage) {
    return (
      <div className="flex items-start gap-2 text-rose-600 text-xs">
        <AlertTriangle size={15} className="shrink-0 mt-0.5" />
        <div>
          <p className="font-bold">امضای الکترونیکی شما در سیستم ثبت نشده است!</p>
          <p className="text-[10px] text-stone-500 dark:text-slate-400 mt-0.5">
            امضای پیش‌فرض سیستم همراه با نام، سمت دقیق، نام شرکت و تاریخ روز برای شما الصاق خواهد شد.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3">
      <div className="w-20 h-12 bg-white border border-stone-200 rounded-lg p-1 flex items-center justify-center shrink-0 shadow-xs">
        <img src={sigImage} alt="امضا" className="max-h-full max-w-full object-contain mix-blend-multiply" />
      </div>
      <div className="min-w-0 space-y-0.5 text-right">
        <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
          <CheckCircle size={13} className="shrink-0" />
          <span>امضای دیجیتال آماده الصاق است</span>
        </div>
        <div className="text-[11px] font-black text-stone-800 dark:text-slate-100 truncate">
          {identity.fullName}
          {identity.jobTitle ? ` — ${identity.jobTitle}` : ''}
        </div>
        <div className="text-[10px] text-stone-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {identity.orgName && <span className="font-bold text-stone-700 dark:text-slate-300">{identity.orgName}</span>}
          <span className="text-emerald-700 dark:text-emerald-400 font-bold">تاریخ امضا: {sigDate}</span>
        </div>
      </div>
    </div>
  );
};
