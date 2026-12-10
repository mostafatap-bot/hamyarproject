import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  DollarSign,
  FilePlus2,
  Plus,
  Printer,
  ScrollText,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  LossClaimCategory,
  Project,
  WorkflowAction,
  WorkflowStatus,
} from '../../../../types';
import { OrganizationType, SystemUser } from '../../../../systemAdminTypes';
import { WorkflowService } from '../../../../services/workflowService';
import { SystemAdminService } from '../../../../services/systemAdminService';
import { DatabaseBackupService } from '../../../../services/databaseBackupService';
import { DocumentCascadeService } from '../../../../services/documentCascadeService';
import { calculateShamsiDayDiff, getTodayShamsi } from '../../../../utils/dateUtils';
import {
  ContractStrategySummary,
  CpmAndTiaEngine,
  PlanningContractAdapter,
  PlanningV2Store,
  ProjectControlWorkspaceV2,
  UnifiedClaimDossierV2,
  UnifiedClaimItemV2,
} from '../index';
import {
  PlanningWorkflowConfirmPayload,
  WorkflowActionModal,
} from './WorkflowActionModal';
import {
  WorkflowCustodyBadge,
  WorkflowActionToolbar,
  WorkflowPipelineStepper,
} from '../../../components/workflow/WorkflowCustodyBadge';

interface LossClaimsWorkspaceProps {
  projectId: string;
  project?: Project;
  workspace: ProjectControlWorkspaceV2;
  contractSummary: ContractStrategySummary;
  currentUser: SystemUser | null;
  userOrgType?: OrganizationType;
  canCreatePlanning: boolean;
  unreadRecordIds?: Set<string>;
  highlightedRecordId?: string | null;
  onRecordOpened?: (recordId: string) => void;
  onWorkspaceChange: (ws: ProjectControlWorkspaceV2) => void;
  onShowToast: (msg: string) => void;
  onOpenPrintModal: (kind: 'SINGLE_LOSS_CLAIM', targetId?: string) => void;
}

const LOSS_CATEGORY_LABELS: Record<LossClaimCategory, string> = {
  SITE_OVERHEAD: 'جبران بالاسری کارگاهی و عمومی دوران تمدید (ماده ۳۰)',
  IDLE_EQUIPMENT_LABOR: 'خسارت توقف ماشین‌آلات و نیروی انسانی (بخشنامه ۵۴/۸۴۲)',
  FINANCIAL_INTEREST_5090: 'خسارت تاخیر تادیه پرداخت صورت‌وضعیت‌ها (بخشنامه ۵۰۹۰)',
  INFLATION_PRICE_DIFF: 'مابه‌التفاوت نرخ تورم و عدم پوشش تعدیل',
  SUSPENSION_TERMINATION: 'خسارات دوران تعلیق پیمان (ماده ۴۹)',
  OTHER_DAMAGES: 'سایر خسارات مستند پیمان',
};

const formatCurrency = (val: number): string => {
  const num = Number(val);
  if (!Number.isFinite(num)) return '۰ ریال';
  return `${Math.round(num).toLocaleString('fa-IR')} ریال`;
};

export const LossClaimsWorkspace: React.FC<LossClaimsWorkspaceProps> = ({
  projectId,
  project,
  workspace,
  contractSummary,
  currentUser,
  userOrgType,
  canCreatePlanning,
  unreadRecordIds,
  highlightedRecordId,
  onRecordOpened,
  onWorkspaceChange,
  onShowToast,
  onOpenPrintModal,
}) => {
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [periodTitle, setPeriodTitle] = useState('');
  const [linkedEotClaimId, setLinkedEotClaimId] = useState('');
  const [overheadFactor, setOverheadFactor] = useState(15);
  const [items, setItems] = useState<UnifiedClaimItemV2[]>([]);
  const [intro, setIntro] = useState('');
  const [conclusion, setConclusion] = useState('');

  // Workflow & delete modal state
  const [workflowClaim, setWorkflowClaim] = useState<UnifiedClaimDossierV2 | null>(null);
  const [workflowAction, setWorkflowAction] = useState<WorkflowAction | null>(null);
  const [deleteClaimId, setDeleteClaimId] = useState<string | null>(null);

  useEffect(() => {
    setIsCreateModalOpen(false);
    setWorkflowClaim(null);
    setWorkflowAction(null);
    setDeleteClaimId(null);
    setItems([]);
  }, [projectId]);

  const safeClaims = useMemo(
    () => (Array.isArray(workspace?.claims) ? workspace.claims.filter(Boolean) : []),
    [workspace?.claims],
  );

  const lossClaims = useMemo(
    () => safeClaims.filter((c) => c.claimKind === 'FINANCIAL_LOSS'),
    [safeClaims],
  );

  const eotClaims = useMemo(
    () => safeClaims.filter((c) => c.claimKind === 'EOT_DELAY'),
    [safeClaims],
  );

  const initialDurationDays = useMemo(
    () =>
      Math.max(
        1,
        calculateShamsiDayDiff(
          contractSummary.initialStartDate,
          contractSummary.initialEndDate,
        ),
      ),
    [contractSummary.initialStartDate, contractSummary.initialEndDate],
  );

  const dailyOverheadRate = useMemo(
    () =>
      CpmAndTiaEngine.calculateProlongationDailyOverheadRate(
        contractSummary.effectiveBAC || contractSummary.initialBudget,
        initialDurationDays,
        overheadFactor,
      ),
    [
      contractSummary.effectiveBAC,
      contractSummary.initialBudget,
      initialDurationDays,
      overheadFactor,
    ],
  );

  const openCreateModal = () => {
    const nextIdx = lossClaims.length + 1;
    setTitle(`لایحه مالی و خسارت تاخیرات مجاز دوره ${nextIdx}`);
    setPeriodTitle(`تا تاریخ ${getTodayShamsi()}`);
    const defaultEot = eotClaims[0];
    setLinkedEotClaimId(defaultEot?.id || '');
    setItems([]);
    setIntro(
      'به استناد ماده ۳۰ شرایط عمومی پیمان، بخشنامه ۵۰۹۰ و بخشنامه ۵۴/۸۴۲ سازمان برنامه و بودجه، صورت محاسبه خسارات مالی ناشی از تطویل مدت پیمان و توقف منابع به شرح زیر ارائه می‌گردد.',
    );
    setConclusion(
      'تقاضا دارد پس از رسیدگی توسط مشاور محترم، مبلغ نهایی در صورت‌حساب خسارات مصوب و پرداخت گردد.',
    );
    setIsCreateModalOpen(true);
  };

  const handleAutoPopulateOverhead = () => {
    const chosenEot = eotClaims.find((c) => c.id === linkedEotClaimId);
    const compensableDays =
      chosenEot?.totalCompensableDays ??
      (contractSummary.approvedCompensableDays || contractSummary.approvedEotDays || 0);

    if (compensableDays <= 0) {
      onShowToast('روز تاخیر مجاز قابل جبران مالی برای محاسبه بالاسری یافت نشد.');
      return;
    }

    const totalAmt = Math.round(compensableDays * dailyOverheadRate);
    const newItem: UnifiedClaimItemV2 = {
      id: `loss-ovh-${Date.now()}`,
      title: `بالاسری کارگاهی دوران تمدید مجاز (${compensableDays} روز)`,
      category: 'SITE_OVERHEAD',
      startDate: contractSummary.initialEndDate,
      endDate: contractSummary.effectiveEndDate,
      grossDays: compensableDays,
      claimedDays: compensableDays,
      unit: 'روز',
      quantity: compensableDays,
      unitRate: dailyOverheadRate,
      totalClaimedAmount: totalAmt,
      contractClauseRef: 'ماده ۳۰ شرایط عمومی پیمان',
      rootCause: chosenEot
        ? `مستند به لایحه تاخیرات ${chosenEot.claimNumber}`
        : 'روزهای تمدید مدت مصوب پیمان',
      calculationBasis: `مبلغ پیمان × ${overheadFactor}٪ ÷ مدت اولیه (${initialDurationDays} روز) × ${compensableDays} روز`,
    };
    setItems((prev) => [...prev, newItem]);
    onShowToast('ردیف بالاسری دوران تمدید محاسبه و اضافه شد.');
  };

  const handleAutoPopulate54842 = () => {
    const idleList = PlanningContractAdapter.extractIdleResourcesFor54842(
      projectId,
      contractSummary.initialStartDate,
      getTodayShamsi(),
    );
    if (idleList.length === 0) {
      onShowToast('هیچ ماشین‌آلات متوقف یا نیروی معطل مستند در گزارش‌های روزانه یافت نشد.');
      return;
    }

    const mapped: UnifiedClaimItemV2[] = idleList.map((idle) => ({
      id: `loss-54842-${idle.id}-${Date.now()}`,
      title: idle.resourceTitle,
      category: 'IDLE_EQUIPMENT_LABOR',
      startDate: idle.dateFrom,
      endDate: idle.dateTo,
      grossDays: idle.daysOrHoursCount,
      claimedDays: idle.daysOrHoursCount,
      unit: idle.unit,
      quantity: idle.daysOrHoursCount,
      unitRate: idle.standbyRate,
      totalClaimedAmount: idle.totalAmount,
      sourceType: 'DAILY_REPORT',
      contractClauseRef: 'بخشنامه ۵۴/۸۴۲',
      rootCause: `گزارش‌های روزانه: ${Array.isArray(idle.dailyReportRefs) && idle.dailyReportRefs.length > 0 ? idle.dailyReportRefs.filter(Boolean).join('، ') : '—'}`,
      calculationBasis: `${Number(idle.daysOrHoursCount || 0)} ${idle.unit || 'روز'} × نرخ توقف ${Number(idle.standbyRate || 0).toLocaleString('fa-IR')} ریال`,
    }));

    setItems((prev) => [...prev, ...mapped]);
    onShowToast(`${mapped.length} ردیف بخواب ماشین‌آلات و نیروی انسانی از گزارش‌های روزانه استخراج شد.`);
  };

  const handleAutoPopulate5090 = () => {
    const budget = contractSummary.effectiveBAC || contractSummary.initialBudget || 1;
    const { prebuilt5090Items } = PlanningContractAdapter.extractApprovedStatementsFor5090(
      projectId,
      budget,
    );
    if (prebuilt5090Items.length === 0) {
      onShowToast('صورت‌وضعیت معوقه‌ای جهت محاسبه خسارت بخشنامه ۵۰۹۰ یافت نشد.');
      return;
    }

    const mapped: UnifiedClaimItemV2[] = prebuilt5090Items.map((c) => ({
      id: `loss-5090-${c.id}-${Date.now()}`,
      title: c.description || `خسارت تاخیر پرداخت صورت‌وضعیت ${c.statementNumber}`,
      category: 'FINANCIAL_INTEREST_5090',
      startDate: c.approvedDueDate,
      endDate: c.actualPaymentDate,
      grossDays: c.latePaymentDays,
      claimedDays: c.latePaymentDays,
      unit: 'روز تاخیر',
      quantity: c.latePaymentDays,
      unitRate:
        c.latePaymentDays > 0
          ? Math.round(c.financialCompensationAmount / c.latePaymentDays)
          : 0,
      totalClaimedAmount: c.financialCompensationAmount,
      sourceType: 'STATEMENT',
      sourceRefId: c.statementId,
      contractClauseRef: 'بخشنامه ۵۰۹۰ سازمان برنامه و بودجه',
      rootCause: `تاخیر پرداخت مبلغ ${Number(c.statementAmount || 0).toLocaleString('fa-IR')} ریال به مدت ${Number(c.latePaymentDays || 0)} روز`,
      calculationBasis: 'مبلغ صورت‌وضعیت × (روز تاخیر ÷ ۳۶۵) × نرخ خسارت ۵۰۹۰',
    }));

    setItems((prev) => [...prev, ...mapped]);
    onShowToast(`${mapped.length} فقره خسارت مالی بخشنامه ۵۰۹۰ از صورت‌وضعیت‌ها استخراج شد.`);
  };

  const handleAddManualItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `loss-man-${Date.now()}`,
        title: 'ردیف خسارت جدید',
        category: 'OTHER_DAMAGES',
        startDate: contractSummary.initialStartDate,
        endDate: getTodayShamsi(),
        grossDays: 1,
        claimedDays: 1,
        unit: 'فقره',
        quantity: 1,
        unitRate: 0,
        totalClaimedAmount: 0,
        contractClauseRef: 'ماده ۳۰ / توافق پیمان',
        rootCause: '',
        calculationBasis: '',
      },
    ]);
  };

  const handleSaveClaim = (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) {
      onShowToast('حداقل یک ردیف خسارت مالی اضافه یا استخراج نمایید.');
      return;
    }
    const totalClaimedAmount = items.reduce(
      (s, it) => s + Number(it.totalClaimedAmount || 0),
      0,
    );
    const chosenEot = eotClaims.find((c) => c.id === linkedEotClaimId);
    const claimNumber = `LOSS-${String(lossClaims.length + 1).padStart(3, '0')}`;

    const dossier: UnifiedClaimDossierV2 = {
      id: `v2-loss-${Date.now()}`,
      projectId,
      claimKind: 'FINANCIAL_LOSS',
      claimNumber,
      title: title.trim(),
      periodTitle: periodTitle.trim(),
      claimDate: getTodayShamsi(),
      targetPeriodStart: contractSummary.initialStartDate,
      targetPeriodEnd: getTodayShamsi(),
      preparedBy: currentUser?.fullName || currentUser?.username,
      contractorName: project?.contractorName,
      consultantName: project?.consultantName,
      employerName: project?.employerName,
      sourceDelayEventIds: [],
      linkedEotClaimId: chosenEot?.id,
      items,
      totalGrossDays: chosenEot?.totalGrossDays || 0,
      totalOverlapDays: chosenEot?.totalOverlapDays || 0,
      totalNetJustifiedDays:
        chosenEot?.totalNetJustifiedDays || contractSummary.approvedEotDays || 0,
      totalCompensableDays:
        chosenEot?.totalCompensableDays || contractSummary.approvedCompensableDays || 0,
      totalNonCompensableDays: chosenEot?.totalNonCompensableDays || 0,
      requestedNewEndDate: contractSummary.effectiveEndDate,
      totalClaimedAmount,
      introduction: intro,
      conclusion,
      status: WorkflowStatus.DRAFT,
      createdById: currentUser?.id,
      ownerOrgId: currentUser?.orgId,
      currentOrgId: currentUser?.orgId,
      createdAt: new Date().toISOString(),
    };

    const res = PlanningV2Store.saveClaimDossier(projectId, dossier, project);
    onWorkspaceChange(res.workspace);
    setIsCreateModalOpen(false);
    onShowToast(`لایحه ضرر و زیان ${claimNumber} با مبلغ ${formatCurrency(totalClaimedAmount)} ذخیره شد.`);
  };

  const handleConfirmWorkflow = (payload: PlanningWorkflowConfirmPayload) => {
    if (!workflowClaim || !workflowAction || !currentUser) return;
    try {
      const performed = WorkflowService.performAction(
        workflowClaim as any,
        workflowAction,
        currentUser,
        payload,
      ) as any;

      const updated: UnifiedClaimDossierV2 = {
        ...workflowClaim,
        status: performed.status,
        assigneeId: performed.assigneeId,
        assigneeName: performed.assigneeName,
        currentOrgId: performed.currentOrgId,
        workflowHistory: performed.workflowHistory,
        isFinalFrozen: performed.isFinalFrozen,
      };

      const res = PlanningV2Store.saveClaimDossier(projectId, updated, project);
      onWorkspaceChange(res.workspace);

      SystemAdminService.addAuditLog({
        user: currentUser.id || 'admin',
        action: workflowAction,
        details: `تغییر وضعیت گردش کار به [${workflowAction}] برای سند: لایحه ضرر و زیان شماره ${updated.claimNumber || ''}${payload.assigneeId ? ` - ارجاع به: ${payload.assigneeName || payload.assigneeId}` : ''}`,
        source: 'کنترل و برنامه‌ریزی (لایحه ضرر و زیان)',
        sourceType: 'PLANNING',
      });

      void DatabaseBackupService.flushPendingSync([
        `hamyar_planning_v2_${projectId}`,
        'hamyar_loss_claims',
        'loss_claims_list',
        'hamyar_projects',
      ]);

      setWorkflowClaim(null);
      setWorkflowAction(null);
      onShowToast('گردش کار لایحه ضرر و زیان با موفقیت انجام شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در اجرای گردش کار لایحه');
    }
  };

  const handleConfirmDeleteClaim = () => {
    if (!deleteClaimId) return;
    const deletedId = deleteClaimId;
    const saved = PlanningV2Store.deleteClaimDossier(projectId, deletedId, project);
    onWorkspaceChange(saved);
    DocumentCascadeService.afterDocumentDeleted({
      projectId,
      recordId: deletedId,
      affectedKeys: [
        `hamyar_planning_v2_${projectId}`,
        'hamyar_loss_claims',
        'loss_claims_list',
        'hamyar_projects',
      ],
      eventsToDispatch: ['loss-claims-updated', 'planning-reports-updated', 'projects-updated'],
    });
    setDeleteClaimId(null);
    onShowToast('لایحه ضرر و زیان حذف شد.');
  };

  return (
    <div className="space-y-6">
      {/* Header Strip */}
      <div className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 rounded-[2rem] p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm font-black text-stone-900 dark:text-slate-100">
            مدیریت لوایح مالی و ضرر و زیان (ماده ۳۰، بخشنامه ۵۰۹۰ و ۵۴/۸۴۲)
          </h2>
          <p className="text-xs text-stone-500 dark:text-slate-400">
            مجموع خسارت مصوب: {formatCurrency(contractSummary.approvedLossClaimAmount)} · نرخ روزانه بالاسری برآوردی ({overheadFactor}٪): {formatCurrency(dailyOverheadRate)}
          </p>
        </div>

        {canCreatePlanning && (
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
          >
            <FilePlus2 size={14} />
            تنظیم لایحه ضرر و زیان جدید
          </button>
        )}
      </div>

      {/* Claims List */}
      {lossClaims.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 rounded-[2rem] p-12 text-center space-y-3">
          <DollarSign size={34} className="mx-auto text-stone-300 dark:text-slate-600" />
          <p className="text-xs text-stone-500 dark:text-slate-400">
            هنوز لایحه ضرر و زیانی برای این پروژه تنظیم نشده است. می‌توانید مستقیماً از لوایح EOT مصوب، ماشین‌آلات متوقف گزارش روزانه و تاخیرات پرداخت ۵۰۹۰ استفاده کنید.
          </p>
          {canCreatePlanning && (
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 rounded-xl bg-stone-900 dark:bg-amber-600 text-white text-xs font-black cursor-pointer"
            >
              تنظیم اولین لایحه ضرر و زیان
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {lossClaims.map((claim) => {
            const availActions = currentUser
              ? WorkflowService.getAvailableActions(claim as any, currentUser, userOrgType)
              : [];
            const isUnread = unreadRecordIds?.has(String(claim.id)) ?? false;
            const isHighlighted = String(highlightedRecordId || '') === String(claim.id);
            const canDeleteClaim =
              currentUser?.role === 'SYSTEM_ADMIN'
                ? true
                : Boolean(
                    currentUser &&
                      !claim.isFinalFrozen &&
                      WorkflowService.canDelete(claim as any, currentUser),
                  );
            return (
              <div
                key={claim.id}
                id={`record-${claim.id}`}
                onClick={() => onRecordOpened?.(claim.id)}
                className={`bg-white dark:bg-slate-900 border rounded-[2rem] p-5 space-y-4 tabular-nums transition-all ${
                  isHighlighted
                    ? 'border-amber-500 ring-2 ring-amber-400/50 shadow-lg'
                    : isUnread
                    ? 'border-amber-400/70 dark:border-amber-600/60 shadow-sm'
                    : 'border-stone-200/80 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-stone-100 dark:border-slate-800 pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-slate-400">
                      <span className="font-mono font-bold text-stone-900 dark:text-slate-100">
                        {claim.claimNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>تاریخ: {claim.claimDate}</span>
                      <span aria-hidden="true">·</span>
                      <WorkflowPipelineStepper item={claim as any} mode="mini" />
                      <WorkflowCustodyBadge
                        item={claim as any}
                        currentUser={currentUser}
                        userOrgType={userOrgType}
                        showOnlyWhenLockedOrAssigned
                        compact
                      />
                      {isUnread && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-[10px] font-black">
                          جدید / خوانده‌نشده
                        </span>
                      )}
                    </div>
                    <h4 className="text-sm font-black text-stone-900 dark:text-slate-100">
                      {claim.title}
                    </h4>
                  </div>

                  <div
                    className="flex items-center justify-end gap-2 flex-wrap shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <WorkflowActionToolbar
                      item={claim as any}
                      currentUser={currentUser}
                      userOrgType={userOrgType}
                      onAction={(targetItem, act) => {
                        onRecordOpened?.(claim.id);
                        setWorkflowClaim(targetItem);
                        setWorkflowAction(act);
                      }}
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRecordOpened?.(claim.id);
                        setWorkflowClaim(claim);
                        setWorkflowAction(null);
                      }}
                      className="p-2 text-stone-400 hover:text-stone-600 dark:hover:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-lg transition-all cursor-pointer"
                      title={`تاریخچه (${claim.workflowHistory?.length || 0})`}
                    >
                      <ScrollText size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRecordOpened?.(claim.id);
                        onOpenPrintModal('SINGLE_LOSS_CLAIM', claim.id);
                      }}
                      className="px-3 py-2 bg-stone-900 dark:bg-amber-600 text-white hover:bg-stone-800 dark:hover:bg-amber-500 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1.5 shadow-sm hover:shadow-md cursor-pointer whitespace-nowrap shrink-0"
                      title="چاپ رسمی لایحه ضرر و زیان"
                    >
                      <Printer size={15} />
                      <span>چاپ رسمی</span>
                    </button>
                    {canDeleteClaim && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteClaimId(claim.id);
                        }}
                        className="p-3 text-stone-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-2xl transition-all shadow-sm hover:shadow-md cursor-pointer"
                        title="حذف"
                      >
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <span className="text-slate-500 block">مبلغ ادعایی پیمانکار</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5 block">
                      {formatCurrency(Number(claim.totalClaimedAmount || 0))}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">تایید مشاور</span>
                    <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 mt-0.5 block">
                      {claim.totalConsultantApprovedAmount !== undefined
                        ? formatCurrency(claim.totalConsultantApprovedAmount)
                        : 'در انتظار رسیدگی'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">تصویب کارفرما</span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5 block">
                      {claim.totalEmployerApprovedAmount !== undefined
                        ? formatCurrency(claim.totalEmployerApprovedAmount)
                        : 'در انتظار تصویب'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Financial Loss Claim Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <form
            onSubmit={handleSaveClaim}
            className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                تنظیم لایحه مالی و ضرر و زیان (با استخراج خودکار مستندات)
              </h3>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">عنوان لایحه مالی</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">لایحه تاخیرات مبنا (EOT)</label>
                  <select
                    value={linkedEotClaimId}
                    onChange={(e) => setLinkedEotClaimId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                  >
                    <option value="">انتخاب لایحه EOT</option>
                    {eotClaims.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.claimNumber} ({c.totalCompensableDays} روز قابل جبران)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ضریب بالاسری (٪)</label>
                  <input
                    type="number"
                    min={1}
                    max={35}
                    value={overheadFactor}
                    onChange={(e) => setOverheadFactor(Number(e.target.value) || 15)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono outline-none"
                  />
                </div>
              </div>

              {/* Smart Extract Toolbar */}
              <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={handleAutoPopulateOverhead}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles size={13} />
                  محاسبه بالاسری ماده ۳۰
                </button>
                <button
                  type="button"
                  onClick={handleAutoPopulate54842}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles size={13} />
                  استخراج بخواب ۵۴/۸۴۲ از کارگاه
                </button>
                <button
                  type="button"
                  onClick={handleAutoPopulate5090}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles size={13} />
                  استخراج تاخیر تادیه ۵۰۹۰
                </button>
                <button
                  type="button"
                  onClick={handleAddManualItem}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus size={13} />
                  ردیف دستی
                </button>
              </div>

              {/* Items Editor */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <table className="w-full text-right text-xs tabular-nums">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">شرح خسارت</th>
                      <th className="py-2.5 px-3 font-semibold">رده بخشنامه / ماده</th>
                      <th className="py-2.5 px-3 font-semibold text-center">مقدار</th>
                      <th className="py-2.5 px-3 font-semibold text-center">نرخ واحد (ریال)</th>
                      <th className="py-2.5 px-3 font-semibold text-center">جمع مبلغ (ریال)</th>
                      <th className="py-2.5 px-2 text-center">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400">
                          با دکمه‌های بالا اقلام خسارت را محاسبه یا به صورت دستی اضافه کنید.
                        </td>
                      </tr>
                    ) : (
                      items.map((it, idx) => (
                        <tr key={it.id}>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.title}
                              onChange={(e) =>
                                setItems(
                                  items.map((x, i) =>
                                    i === idx ? { ...x, title: e.target.value } : x,
                                  ),
                                )
                              }
                              className="w-full px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
                            />
                          </td>
                          <td className="p-2">
                            <select
                              value={it.category}
                              onChange={(e) =>
                                setItems(
                                  items.map((x, i) =>
                                    i === idx
                                      ? { ...x, category: e.target.value as LossClaimCategory }
                                      : x,
                                  ),
                                )
                              }
                              className="w-full px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
                            >
                              {Object.entries(LOSS_CATEGORY_LABELS).map(([k, lbl]) => (
                                <option key={k} value={k}>
                                  {lbl}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2 text-center">
                            <input
                              type="number"
                              value={it.quantity ?? 1}
                              onChange={(e) => {
                                const q = Number(e.target.value) || 0;
                                setItems(
                                  items.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          quantity: q,
                                          totalClaimedAmount: Math.round(q * (x.unitRate || 0)),
                                        }
                                      : x,
                                  ),
                                );
                              }}
                              className="w-20 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-center font-mono outline-none"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <input
                              type="number"
                              value={it.unitRate ?? 0}
                              onChange={(e) => {
                                const rate = Number(e.target.value) || 0;
                                setItems(
                                  items.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          unitRate: rate,
                                          totalClaimedAmount: Math.round((x.quantity || 1) * rate),
                                        }
                                      : x,
                                  ),
                                );
                              }}
                              className="w-28 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-center font-mono outline-none"
                            />
                          </td>
                          <td className="p-2 text-center font-mono font-bold">
                            {Number(it.totalClaimedAmount || 0).toLocaleString('fa-IR')}
                          </td>
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              onClick={() => setItems(items.filter((_, i) => i !== idx))}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between text-xs font-bold pt-2 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                <span>جمع کل مبلغ ادعایی لایحه:</span>
                <span className="font-mono text-base text-blue-600 dark:text-blue-400">
                  {formatCurrency(
                    items.reduce((s, it) => s + Number(it.totalClaimedAmount || 0), 0),
                  )}
                </span>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white text-xs font-black cursor-pointer"
              >
                ذخیره لایحه ضرر و زیان
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Workflow Modal */}
      <WorkflowActionModal
        isOpen={Boolean(workflowClaim)}
        onClose={() => {
          setWorkflowClaim(null);
          setWorkflowAction(null);
        }}
        title={workflowClaim?.title || ''}
        docCode={workflowClaim?.claimNumber}
        action={workflowAction}
        currentUser={currentUser}
        userOrgType={userOrgType}
        projectId={projectId}
        project={project}
        docItem={workflowClaim}
        workflowHistory={workflowClaim?.workflowHistory}
        onConfirm={handleConfirmWorkflow}
      />

      {/* Delete Confirmation Modal (matching TechnicalOffice) */}
      {deleteClaimId && (
        <div className="fixed inset-0 z-[170] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn" dir="rtl">
          <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-3xl shadow-2xl p-8 max-w-sm w-full text-center">
            <div className="w-16 h-16 bg-red-50 dark:bg-red-950/40 text-red-500 rounded-full mx-auto flex items-center justify-center mb-4">
              <AlertTriangle size={32} />
            </div>
            <h3 className="text-lg font-black text-stone-800 dark:text-white">حذف آیتم</h3>
            <p className="text-sm text-stone-500 dark:text-slate-400 mt-2">
              آیا از حذف این مورد اطمینان دارید؟ عملیات غیرقابل بازگشت است.
            </p>
            <div className="flex gap-4 mt-6">
              <button
                type="button"
                onClick={() => setDeleteClaimId(null)}
                className="flex-1 py-3 rounded-xl bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 font-bold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteClaim}
                className="flex-1 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
              >
                تایید و حذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
