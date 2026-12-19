import React, { useState, useRef, useEffect } from 'react';
import {
  Lock,
  CheckCircle2,
  UserCheck,
  Building2,
  Send,
  ShieldCheck,
  ChevronDown,
  RotateCcw,
  ArrowLeftRight,
  Rocket,
  AlertTriangle,
  MessageSquareQuote,
  Sparkles,
  User,
  Check,
  Clock,
  FileCheck2,
  Loader2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { WorkflowService } from '../../../services/workflowService';
import { SystemAdminService } from '../../../services/systemAdminService';
import { SystemUser, OrganizationType } from '../../../systemAdminTypes';
import { WorkflowAction, WorkflowStatus } from '../../../types';
import { formatUserDisplayFormal } from '../../utils/userFormatter';
import { BUTTON_TAP_EFFECT, SPRING_UNIFIED } from '../../../components/ui';

// ============================================================================
// 1. LIVE CUSTODY & INTERACTIVE LOCK PILL
// ============================================================================
interface WorkflowCustodyBadgeProps {
  item: any;
  currentUser?: SystemUser | null;
  userOrgType?: OrganizationType | string;
  showOnlyWhenLockedOrAssigned?: boolean;
  compact?: boolean;
  className?: string;
}

export const WorkflowCustodyBadge: React.FC<WorkflowCustodyBadgeProps> = ({
  item,
  currentUser,
  userOrgType,
  showOnlyWhenLockedOrAssigned = false,
  compact = false,
  className = '',
}) => {
  if (!item) return null;
  const info = WorkflowService.getCustodyInfo(
    item,
    currentUser,
    userOrgType as OrganizationType | undefined,
  );

  if (
    showOnlyWhenLockedOrAssigned &&
    info.canAct &&
    !info.assigneeName &&
    !info.isFinalFrozen
  ) {
    return null;
  }

  const history: any[] = Array.isArray(item.workflowHistory) ? item.workflowHistory : [];
  const lastEvent = history.length > 0 ? history[history.length - 1] : null;

  const toneClasses: Record<typeof info.badgeTone, string> = {
    emerald:
      'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60',
    amber:
      'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60',
    indigo:
      'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/60',
    purple:
      'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/60',
    rose:
      'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/60',
    slate:
      'bg-stone-100 dark:bg-slate-800/80 text-stone-600 dark:text-slate-300 border-stone-200 dark:border-slate-700',
  };

  const tooltipLines = [
    info.lockReasonText || info.custodyBadgeText,
    lastEvent?.actorName ? `آخرین اقدام: ${lastEvent.actorName}` : '',
    lastEvent?.timestamp ? `زمان: ${lastEvent.timestamp}` : '',
    lastEvent?.comment ? `هامش: «${lastEvent.comment}»` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <div
      className={`inline-flex items-center gap-1 ${
        compact ? 'px-1.5 py-0.5 text-[9.5px]' : 'px-2 py-0.5 text-[10px]'
      } rounded-md border font-bold leading-tight max-w-[240px] truncate ${toneClasses[info.badgeTone]} ${className}`}
      title={tooltipLines}
    >
      {info.isFinalFrozen ? (
        <CheckCircle2 size={11} className="shrink-0" />
      ) : !info.canAct ? (
        <Lock size={10} className="shrink-0 opacity-80" />
      ) : info.isAssignedToMe ? (
        <UserCheck size={11} className="shrink-0" />
      ) : (
        <Building2 size={10} className="shrink-0 opacity-80" />
      )}
      <span className="truncate">{info.custodyBadgeText}</span>
    </div>
  );
};

// ============================================================================
// 2. VISUAL 4-STAGE PIPELINE STEPPER (Mini for Tables & Full for Modal)
// ============================================================================
interface WorkflowPipelineStepperProps {
  item: any;
  mode?: 'mini' | 'full';
  className?: string;
}

export const WorkflowPipelineStepper: React.FC<WorkflowPipelineStepperProps> = ({
  item,
  mode = 'mini',
  className = '',
}) => {
  if (!item) return null;
  const status = String(WorkflowService.getStatus(item) || '');
  const isTechWorkPermit =
    'contractorDcc' in item ||
    String(item.module || '').toUpperCase() === 'PERMITS';

  const isRejected =
    status === WorkflowStatus.REJECTED ||
    status === 'REJECTED_BY_CONSULTANT' ||
    status === 'REJECTED_BY_EMPLOYER';

  // For Work Permits, Consultant is the final workflow stage and Consultant approval ends the workflow
  const isFinalApproved = isTechWorkPermit
    ? Boolean(item.isFinalFrozen) ||
      status === WorkflowStatus.APPROVED_BY_CONSULTANT ||
      status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
      status === 'APPROVED'
    : Boolean(item.isFinalFrozen) ||
      status === WorkflowStatus.APPROVED_BY_EMPLOYER ||
      status === 'APPROVED';

  let activeStage = 0;
  if (status === WorkflowStatus.DRAFT) {
    activeStage = 0;
  } else if (
    status === WorkflowStatus.IN_REVIEW ||
    status === 'SUBMITTED' ||
    status === 'PENDING_CONTRACTOR_PM' ||
    status === WorkflowStatus.APPROVED_INTERNAL ||
    status === WorkflowStatus.REJECTED ||
    status === 'REJECTED_BY_CONSULTANT'
  ) {
    activeStage = 1;
  } else if (
    status === WorkflowStatus.SENT_TO_CONSULTANT ||
    status === WorkflowStatus.IN_CONSULTANT_REVIEW ||
    status === 'PENDING_CONSULTANT' ||
    status === WorkflowStatus.APPROVED_BY_CONSULTANT ||
    status === 'REJECTED_BY_EMPLOYER'
  ) {
    activeStage = 2;
  } else if (
    status === WorkflowStatus.SENT_TO_EMPLOYER ||
    status === WorkflowStatus.IN_EMPLOYER_REVIEW ||
    status === 'PENDING_EMPLOYER' ||
    isFinalApproved
  ) {
    activeStage = isTechWorkPermit ? 2 : 3;
  }

  const stages = isTechWorkPermit
    ? [
        { key: 'DRAFT', shortLabel: 'ثبت', fullLabel: '۱. ثبت درخواست' },
        { key: 'CONTRACTOR', shortLabel: 'پیمانکار', fullLabel: '۲. دیسیپلین‌های پیمانکار' },
        { key: 'CONSULTANT', shortLabel: 'تایید نهایی مشاور', fullLabel: '۳. تایید نهایی مشاور' },
      ]
    : [
        { key: 'DRAFT', shortLabel: 'ثبت', fullLabel: '۱. ثبت و پیش‌نویس' },
        { key: 'CONTRACTOR', shortLabel: 'پیمانکار', fullLabel: '۲. بررسی پیمانکار' },
        { key: 'CONSULTANT', shortLabel: 'مشاور', fullLabel: '۳. مهندس مشاور' },
        { key: 'EMPLOYER', shortLabel: 'کارفرما', fullLabel: '۴. تصویب کارفرما' },
      ];

  if (mode === 'mini') {
    return (
      <div
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-stone-50/90 dark:bg-slate-800/70 border border-stone-200/70 dark:border-slate-700/70 ${className}`}
        title={
          isTechWorkPermit && isFinalApproved
            ? 'تایید نهایی مهندس مشاور (پایان گردش سند مجوز کار)'
            : `ایستگاه فعلی گردش کار: ${stages[activeStage]?.fullLabel}${isRejected ? ' (عودت/نیاز به اصلاح)' : ''}`
        }
      >
        {stages.map((st, idx) => {
          const isDone = isFinalApproved || idx < activeStage;
          const isCurrent = !isFinalApproved && idx === activeStage;
          const isLastCompletedPermitStage =
            isTechWorkPermit && isFinalApproved && idx === stages.length - 1;
          return (
            <React.Fragment key={st.key}>
              <div className="flex items-center gap-0.5">
                <span
                  className={`w-2 h-2 rounded-full transition-all ${
                    isDone
                      ? 'bg-emerald-500'
                      : isCurrent
                        ? isRejected
                          ? 'bg-rose-500 ring-2 ring-rose-200 dark:ring-rose-900'
                          : 'bg-amber-500 ring-2 ring-amber-200 dark:ring-amber-900'
                        : 'bg-stone-300 dark:bg-slate-600'
                  }`}
                />
                {(isCurrent || isLastCompletedPermitStage) && (
                  <span
                    className={`text-[9px] font-black ${
                      isLastCompletedPermitStage
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : isRejected
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-stone-700 dark:text-slate-200'
                    }`}
                  >
                    {st.shortLabel}
                  </span>
                )}
              </div>
              {idx < stages.length - 1 && (
                <span
                  className={`w-2 h-[1.5px] ${
                    idx < activeStage || isFinalApproved
                      ? 'bg-emerald-400'
                      : 'bg-stone-200 dark:bg-slate-700'
                  }`}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={`p-3 rounded-2xl bg-stone-50 dark:bg-slate-800/70 border border-stone-200/80 dark:border-slate-700 ${className}`}
      dir="rtl"
    >
      <div className={`grid ${isTechWorkPermit ? 'grid-cols-3' : 'grid-cols-4'} gap-1.5`}>
        {stages.map((st, idx) => {
          const isDone = isFinalApproved || idx < activeStage;
          const isCurrent = !isFinalApproved && idx === activeStage;
          return (
            <div
              key={st.key}
              className={`flex flex-col items-center text-center p-1.5 rounded-xl border transition-all ${
                isDone
                  ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
                  : isCurrent
                    ? isRejected
                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 shadow-xs'
                      : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 shadow-xs'
                    : 'bg-white/60 dark:bg-slate-900/40 border-stone-200/60 dark:border-slate-800 text-stone-400 dark:text-slate-500'
              }`}
            >
              <div className="flex items-center justify-center mb-1">
                {isDone ? (
                  <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-black">
                    <Check size={12} />
                  </span>
                ) : isCurrent ? (
                  <span
                    className={`w-5 h-5 rounded-full text-white flex items-center justify-center text-[10px] font-black ${
                      isRejected ? 'bg-rose-600' : 'bg-amber-600'
                    }`}
                  >
                    {idx + 1}
                  </span>
                ) : (
                  <span className="w-5 h-5 rounded-full bg-stone-200 dark:bg-slate-700 text-stone-500 dark:text-slate-400 flex items-center justify-center text-[10px] font-bold">
                    {idx + 1}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-black leading-tight">{st.fullLabel}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// 3. SMART SPLIT-ACTION BUTTON TOOLBAR FOR TABLES
// ============================================================================
interface WorkflowActionToolbarProps {
  item: any;
  currentUser: SystemUser | null;
  userOrgType?: OrganizationType;
  onAction: (item: any, action: WorkflowAction) => void;
  size?: 'xs' | 'sm';
  showLockPillWhenEmpty?: boolean;
}

const ACTION_PRIORITY: WorkflowAction[] = [
  'SEND_TO_CONSULTANT',
  'SEND_TO_EMPLOYER',
  'FINAL_APPROVE',
  'APPROVE',
  'SUBMIT',
  'RESUBMIT',
  'SEND_TO_CONTRACTOR',
  'REASSIGN',
  'RETURN_TO_CONTRACTOR',
  'RETURN_TO_CONSULTANT',
  'REJECT',
  'UNFREEZE_BY_VARIATION',
];

const INTER_ORG_ACTIONS = new Set<WorkflowAction>([
  'SEND_TO_CONSULTANT',
  'SEND_TO_EMPLOYER',
  'SEND_TO_CONTRACTOR',
  'RETURN_TO_CONTRACTOR',
  'RETURN_TO_CONSULTANT',
  'FINAL_APPROVE',
]);

export const WorkflowActionToolbar: React.FC<WorkflowActionToolbarProps> = ({
  item,
  currentUser,
  userOrgType,
  onAction,
  size = 'xs',
  showLockPillWhenEmpty = false,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<WorkflowAction | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const triggerAction = async (act: WorkflowAction) => {
    if (busyAction) return;
    setMenuOpen(false);
    setBusyAction(act);
    try {
      await Promise.resolve(onAction(item, act));
    } finally {
      setBusyAction(null);
    }
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  if (!currentUser || !item) return null;

  const rawActions = WorkflowService.getAvailableActions(item, currentUser, userOrgType);
  if (rawActions.length === 0) {
    if (showLockPillWhenEmpty) {
      return (
        <WorkflowCustodyBadge
          item={item}
          currentUser={currentUser}
          userOrgType={userOrgType}
          showOnlyWhenLockedOrAssigned
          compact
        />
      );
    }
    return null;
  }

  // Sort actions so the most constructive forward action is Primary CTA
  const sorted = [...rawActions].sort((a, b) => {
    const idxA = ACTION_PRIORITY.indexOf(a);
    const idxB = ACTION_PRIORITY.indexOf(b);
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
  });

  const primaryAction = sorted[0];
  const secondaryActions = sorted.slice(1);
  const isPrimaryInterOrg = INTER_ORG_ACTIONS.has(primaryAction);

  const getActionIcon = (act: WorkflowAction) => {
    switch (act) {
      case 'SEND_TO_CONSULTANT':
      case 'SEND_TO_EMPLOYER':
      case 'SEND_TO_CONTRACTOR':
        return <Rocket size={12} className="shrink-0" />;
      case 'APPROVE':
      case 'FINAL_APPROVE':
        return <CheckCircle2 size={12} className="shrink-0" />;
      case 'SUBMIT':
      case 'RESUBMIT':
        return <Send size={11} className="shrink-0" />;
      case 'REASSIGN':
        return <ArrowLeftRight size={11} className="shrink-0" />;
      case 'REJECT':
      case 'RETURN_TO_CONTRACTOR':
      case 'RETURN_TO_CONSULTANT':
        return <RotateCcw size={11} className="shrink-0" />;
      default:
        return <Sparkles size={11} className="shrink-0" />;
    }
  };

  const getPrimaryStyle = (act: WorkflowAction) => {
    if (act === 'SEND_TO_CONSULTANT' || act === 'SEND_TO_EMPLOYER') {
      return 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs ring-1 ring-indigo-500/40';
    }
    if (act === 'FINAL_APPROVE' || act === 'APPROVE') {
      return 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs';
    }
    if (act === 'SUBMIT' || act === 'RESUBMIT') {
      return 'bg-sky-600 hover:bg-sky-700 text-white shadow-xs';
    }
    if (act === 'REJECT' || act === 'RETURN_TO_CONTRACTOR' || act === 'RETURN_TO_CONSULTANT') {
      return 'bg-rose-600 hover:bg-rose-700 text-white shadow-xs';
    }
    return WorkflowService.getActionStyle(act);
  };

  const padClass = size === 'xs' ? 'px-2.5 py-1 text-[10px]' : 'px-3 py-1.5 text-[11px]';

  return (
    <div
      ref={containerRef}
      className="relative inline-flex items-center"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="inline-flex items-stretch rounded-lg overflow-visible shadow-2xs">
        <motion.button
          type="button"
          whileTap={BUTTON_TAP_EFFECT}
          transition={SPRING_UNIFIED}
          disabled={!!busyAction}
          onClick={() => triggerAction(primaryAction)}
          title={
            isPrimaryInterOrg
              ? `ابلاغ رسمی برون‌سازمانی: ${WorkflowService.getActionLabel(primaryAction, userOrgType, currentUser.id)}`
              : `گردش درون‌سازمانی: ${WorkflowService.getActionLabel(primaryAction, userOrgType, currentUser.id)}`
          }
          className={`inline-flex items-center gap-1.5 font-black transition-all cursor-pointer disabled:opacity-60 disabled:pointer-events-none whitespace-nowrap ${padClass} ${
            secondaryActions.length > 0 ? 'rounded-r-lg' : 'rounded-lg'
          } ${getPrimaryStyle(primaryAction)}`}
        >
          {busyAction === primaryAction ? (
            <Loader2 size={12} className="shrink-0 animate-spin" />
          ) : (
            getActionIcon(primaryAction)
          )}
          <span>{WorkflowService.getActionLabel(primaryAction, userOrgType, currentUser.id)}</span>
          {isPrimaryInterOrg && (
            <span className="px-1 py-0.2 rounded bg-white/20 text-[8.5px] font-black">
              رسمی
            </span>
          )}
        </motion.button>

        {secondaryActions.length > 0 && (
          <motion.button
            type="button"
            whileTap={BUTTON_TAP_EFFECT}
            transition={SPRING_UNIFIED}
            disabled={!!busyAction}
            onClick={() => setMenuOpen((prev) => !prev)}
            title="سایر اقدامات گردش کار (رد، عودت، ارجاع به همکار)"
            className={`px-1.5 flex items-center justify-center rounded-l-lg border-r border-white/25 transition-all cursor-pointer disabled:opacity-60 ${getPrimaryStyle(
              primaryAction,
            )}`}
          >
            <ChevronDown
              size={13}
              className={`transition-transform duration-200 ${menuOpen ? 'rotate-180' : ''}`}
            />
          </motion.button>
        )}
      </div>

      <AnimatePresence>
        {menuOpen && secondaryActions.length > 0 && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -4 }}
            transition={SPRING_UNIFIED}
            className="absolute left-0 top-full mt-1.5 z-[120] min-w-[195px] bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-stone-200 dark:border-slate-700 p-1.5 space-y-1 text-right"
            dir="rtl"
          >
            <div className="px-2.5 py-1 text-[9.5px] font-black text-stone-400 dark:text-slate-500 border-b border-stone-100 dark:border-slate-800">
              سایر اقدامات مجاز کارتابل
            </div>
            {secondaryActions.map((act) => {
              const isInter = INTER_ORG_ACTIONS.has(act);
              const isNegative =
                act === 'REJECT' ||
                act === 'RETURN_TO_CONTRACTOR' ||
                act === 'RETURN_TO_CONSULTANT';
              return (
                <motion.button
                  key={act}
                  type="button"
                  whileTap={BUTTON_TAP_EFFECT}
                  transition={SPRING_UNIFIED}
                  disabled={!!busyAction}
                  onClick={() => triggerAction(act)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                    isNegative
                      ? 'text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                      : isInter
                        ? 'text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                        : 'text-stone-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    {busyAction === act ? (
                      <Loader2 size={11} className="shrink-0 animate-spin" />
                    ) : (
                      getActionIcon(act)
                    )}
                    <span>{WorkflowService.getActionLabel(act, userOrgType, currentUser.id)}</span>
                  </span>
                  <span
                    className={`text-[9px] px-1.5 py-0.5 rounded font-black ${
                      isInter
                        ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                        : 'bg-stone-100 dark:bg-slate-800 text-stone-500 dark:text-slate-400'
                    }`}
                  >
                    {isInter ? 'بین‌سازمانی' : 'داخلی'}
                  </span>
                </motion.button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

// ============================================================================
// 4. TWO-MODE APPROVAL SELECTOR FOR PM / WORKSHOP MANAGER
// ============================================================================
interface WorkflowApprovalModeSelectorProps {
  action: WorkflowAction | null;
  currentUser?: SystemUser | null;
  userOrgType?: OrganizationType | string;
  hasAssigneeSelected: boolean;
  onSelectFinalInternalApproval: () => void;
  onSelectStepReferral: () => void;
}

export const WorkflowApprovalModeSelector: React.FC<WorkflowApprovalModeSelectorProps> = ({
  action,
  currentUser,
  hasAssigneeSelected,
  onSelectFinalInternalApproval,
  onSelectStepReferral,
}) => {
  if (action !== 'APPROVE' || !currentUser) return null;
  const roleFlags = WorkflowService.getUserRoleFlags(currentUser);
  if (!roleFlags.isPMOrWorkshopManager && !roleFlags.isSystemAdmin) return null;

  return (
    <div className="mb-3 p-3 rounded-xl bg-stone-50 dark:bg-slate-800/70 border border-stone-200 dark:border-slate-700 space-y-2 text-right">
      <div className="text-[11px] font-black text-stone-700 dark:text-slate-200 flex items-center gap-1.5">
        <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
        نوع تایید مدیریتی (مدیر پروژه / سرپرست کارگاه):
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onSelectFinalInternalApproval}
          className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
            !hasAssigneeSelected
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 ring-1 ring-emerald-400'
              : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-700 hover:border-stone-300'
          }`}
        >
          <div className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
            <CheckCircle2 size={13} className="shrink-0" />
            ۱. تایید نهایی داخلی سازمان
          </div>
          <div className="text-[10px] text-stone-500 dark:text-slate-400 mt-1 leading-relaxed">
            بستن بررسی داخلی و فعال‌سازی دکمه ارسال رسمی به سازمان بعدی / تصویب نهایی
          </div>
        </button>

        <button
          type="button"
          onClick={onSelectStepReferral}
          className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
            hasAssigneeSelected
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700 ring-1 ring-amber-400'
              : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-700 hover:border-stone-300'
          }`}
        >
          <div className="text-xs font-black text-amber-800 dark:text-amber-300 flex items-center gap-1">
            <Send size={13} className="shrink-0" />
            ۲. تایید مرحله‌ای و ارجاع داخلی
          </div>
          <div className="text-[10px] text-stone-500 dark:text-slate-400 mt-1 leading-relaxed">
            ثبت تایید شما و ارجاع کارتابل به نفر دیگر در همین سازمان جهت ادامه بررسی
          </div>
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 5. ENTERPRISE DECISION PANEL HEADER (4-Stage Stepper + Last Comment + Inter-Org Warning)
// ============================================================================
interface WorkflowDecisionHeaderProps {
  item: any;
  action: WorkflowAction | null;
  batchCount?: number;
}

export const WorkflowDecisionHeader: React.FC<WorkflowDecisionHeaderProps> = ({
  item,
  action,
  batchCount,
}) => {
  if (!item || !action) return null;

  const history: any[] = Array.isArray(item.workflowHistory) ? item.workflowHistory : [];
  const lastEvent = history.length > 0 ? history[history.length - 1] : null;
  const isInterOrg = INTER_ORG_ACTIONS.has(action);

  const getInterOrgNotice = () => {
    switch (action) {
      case 'SEND_TO_CONSULTANT':
        return 'ابلاغ رسمی برون‌سازمانی: با ثبت این اقدام، سند از کارتابل سازمان پیمانکار خارج شده، قفل می‌گردد و رسماً در کارتابل مهندس مشاور ثبت می‌شود.';
      case 'SEND_TO_EMPLOYER':
        return 'ابلاغ رسمی برون‌سازمانی: با ثبت این اقدام، سند از کارتابل شما خارج شده و جهت تصویب نهایی به کارتابل مدیریت کارفرما ابلاغ می‌گردد.';
      case 'RETURN_TO_CONTRACTOR':
        return 'عودت رسمی بین‌سازمانی: با ثبت این اقدام، سند جهت اصلاح و رفع نقص رسماً به کارتابل مدیریت پیمانکار بازگردانده می‌شود.';
      case 'RETURN_TO_CONSULTANT':
        return 'عودت رسمی بین‌سازمانی: با ثبت این اقدام، سند جهت بازنگری مجدد رسماً به کارتابل مهندس مشاور عودت داده می‌شود.';
      case 'FINAL_APPROVE':
        return 'تصویب نهایی و انجماد سند (Final Freeze): با ثبت این اقدام، سند به صورت قطعی تصویب شده و در برابر هرگونه ویرایش قفل می‌گردد.';
      default:
        return '';
    }
  };

  return (
    <div className="space-y-3" dir="rtl">
      <WorkflowPipelineStepper item={item} mode="full" />

      {/* Last Referral & Comment Card */}
      {lastEvent && !batchCount && (
        <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/50 text-right space-y-1">
          <div className="flex items-center justify-between gap-2 text-[10px] font-black text-amber-800 dark:text-amber-300">
            <span className="flex items-center gap-1">
              <MessageSquareQuote size={13} className="shrink-0" />
              آخرین ارجاع: {lastEvent.actorName || 'کاربر سیستم'}
            </span>
            {lastEvent.timestamp && (
              <span className="inline-flex items-center gap-1 font-mono text-[9.5px] text-amber-700/80 dark:text-amber-400">
                <Clock size={10} />
                {lastEvent.timestamp}
              </span>
            )}
          </div>
          <div className="text-[11px] font-bold text-stone-700 dark:text-slate-200 leading-relaxed">
            {lastEvent.comment
              ? `«${lastEvent.comment}»`
              : 'بدون ثبت هامش متنی (ارجاع سیستمی)'}
          </div>
        </div>
      )}

      {/* Official Inter-Organizational Handoff Banner */}
      {isInterOrg && (
        <div className="p-3 rounded-2xl bg-indigo-50/90 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 flex items-start gap-2.5 text-right">
          <AlertTriangle size={16} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div className="text-[11px] font-bold leading-relaxed">
            {getInterOrgNotice()}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 6. VISUAL RECIPIENT AVATAR CARDS
// ============================================================================
interface WorkflowRecipientCardsProps {
  users: SystemUser[];
  selectedUserId: string;
  onSelect: (userId: string) => void;
  action: WorkflowAction | null;
  label?: string;
}

export const WorkflowRecipientCards: React.FC<WorkflowRecipientCardsProps> = ({
  users,
  selectedUserId,
  onSelect,
  action,
  label,
}) => {
  if (!action) return null;

  const defaultLabel =
    action === 'SEND_TO_CONSULTANT'
      ? 'انتخاب گیرنده رسمی در مهندس مشاور (مدیر پروژه / سرپرست کارگاه):'
      : action === 'SEND_TO_EMPLOYER'
        ? 'انتخاب گیرنده رسمی در کارفرما (مدیر پروژه / سرپرست کارگاه):'
        : action === 'RETURN_TO_CONTRACTOR'
          ? 'انتخاب گیرنده در پیمانکار (مدیر پروژه / سرپرست کارگاه):'
          : action === 'RETURN_TO_CONSULTANT'
            ? 'انتخاب گیرنده در مهندس مشاور:'
            : action === 'REJECT'
              ? 'انتخاب دریافت‌کننده سند رد شده جهت اصلاح:'
              : 'انتخاب گیرنده بعدی در کارتابل سازمان:';

  return (
    <div className="space-y-2 text-right" dir="rtl">
      <div className="flex items-center justify-between">
        <label className="text-xs font-black text-stone-700 dark:text-slate-300">
          {label || defaultLabel}
        </label>
        <span className="text-[10px] font-bold text-stone-400">
          {users.length.toLocaleString('fa-IR')} نفر واجد شرایط
        </span>
      </div>

      {users.length === 0 ? (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[11px] font-bold text-rose-700 dark:text-rose-300">
          کاربر واجد شرایطی در سازمان مقصد برای این پروژه یافت نشد.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-1.5 max-h-48 overflow-y-auto p-1.5 bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 rounded-2xl">
          {users.map((u, idx) => {
            const isSelected = selectedUserId === u.id;
            const org = u.orgId ? SystemAdminService.getOrganization(u.orgId) : undefined;
            const formalName = formatUserDisplayFormal(u, org);
            const isRecommended = idx === 0;

            return (
              <button
                key={u.id}
                type="button"
                onClick={() => onSelect(u.id)}
                className={`w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-500 ring-1 ring-amber-400 shadow-2xs'
                    : 'bg-white dark:bg-slate-900 border-stone-200/80 dark:border-slate-700 hover:border-stone-300'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 font-black text-xs ${
                      isSelected
                        ? 'bg-amber-600 text-white'
                        : 'bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300'
                    }`}
                  >
                    <User size={15} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-stone-900 dark:text-white truncate">
                      {formalName}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-bold text-stone-500 dark:text-slate-400">
                      <span>{u.jobTitle || u.jobLevel || 'کارشناس پروژه'}</span>
                      {org?.name && <span>· {org.name}</span>}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isRecommended && (
                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[9px] font-black">
                      پیشنهادی
                    </span>
                  )}
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                      isSelected
                        ? 'bg-amber-600 border-amber-600 text-white'
                        : 'border-stone-300 dark:border-slate-600'
                    }`}
                  >
                    {isSelected && <Check size={11} />}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 7. QUICK ENGINEERING COMMENT CHIPS
// ============================================================================
interface WorkflowQuickCommentChipsProps {
  action: WorkflowAction | null;
  currentComment: string;
  onSelectChip: (nextComment: string) => void;
}

export const WorkflowQuickCommentChips: React.FC<WorkflowQuickCommentChipsProps> = ({
  action,
  currentComment,
  onSelectChip,
}) => {
  if (!action) return null;

  const getChipsForAction = (act: WorkflowAction): string[] => {
    switch (act) {
      case 'APPROVE':
      case 'FINAL_APPROVE':
        return [
          'مورد تایید است، جهت استحضار و بهره‌برداری.',
          'کنترل گردید؛ منطبق با نقشه‌های مصوب و مشخصات فنی پیمان.',
          'از نظر این واحد بلامانع است.',
          'تایید مشروط؛ رعایت ملاحظات ایمنی و اجرایی الزامی است.',
        ];
      case 'SEND_TO_CONSULTANT':
      case 'SEND_TO_EMPLOYER':
        return [
          'پس از کنترل و تایید داخلی، جهت بررسی و دستور به حضور ارسال می‌گردد.',
          'مدارک و مستندات فنی پیوست تکمیل بوده و جهت تصویب ایفاد می‌گردد.',
          'طبق ضوابط پیمان بررسی شد و جهت تایید نهایی تقدیم می‌گردد.',
        ];
      case 'REJECT':
      case 'RETURN_TO_CONTRACTOR':
      case 'RETURN_TO_CONSULTANT':
        return [
          'مغایرت مقادیر و محاسبات با نقشه‌های کارگاهی؛ لطفاً اصلاح و مجدداً ارسال شود.',
          'نقص مدارک و مستندات پیوست؛ پس از تکمیل پیوست‌ها ارسال فرمایید.',
          'عدم انطباق با مشخصات فنی و استانداردهای پیمان؛ نیازمند بازنگری.',
          'نیاز به تکمیل امضاها و کنترل مجدد سرپرست واحد.',
        ];
      case 'SUBMIT':
      case 'RESUBMIT':
      case 'REASSIGN':
      default:
        return [
          'جهت بررسی، کنترل فنی و اعلام نظر ارجاع می‌گردد.',
          'اصلاحات مورد نظر اعمال گردید؛ جهت بازبینی مجدد ارسال می‌شود.',
          'لطفاً در اسرع وقت بررسی و اقدام فرمایید.',
        ];
    }
  };

  const chips = getChipsForAction(action);

  const handleChipClick = (chip: string) => {
    if (!currentComment.trim()) {
      onSelectChip(chip);
    } else if (!currentComment.includes(chip)) {
      onSelectChip(`${currentComment.trim()} — ${chip}`);
    }
  };

  return (
    <div className="space-y-1.5 text-right" dir="rtl">
      <div className="text-[10px] font-black text-stone-400 dark:text-slate-500 flex items-center gap-1">
        <FileCheck2 size={11} />
        قالب‌های آماده هامش مهندسی (با کلیک درج می‌شود):
      </div>
      <div className="flex flex-wrap gap-1.5">
        {chips.map((chip) => (
          <motion.button
            key={chip}
            type="button"
            whileTap={BUTTON_TAP_EFFECT}
            transition={SPRING_UNIFIED}
            onClick={() => handleChipClick(chip)}
            className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-amber-50 dark:bg-slate-800 dark:hover:bg-amber-950/40 text-stone-700 hover:text-amber-800 dark:text-slate-300 dark:hover:text-amber-300 border border-stone-200/80 hover:border-amber-300 dark:border-slate-700 text-[10px] font-bold transition-all cursor-pointer text-right"
          >
            + {chip}
          </motion.button>
        ))}
      </div>
    </div>
  );
};
