import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FilePlus2,
  GitBranch,
  Plus,
  Printer,
  ScrollText,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  Project,
  WorkflowAction,
  WorkflowStatus,
} from '../../../../types';
import { OrganizationType, SystemUser } from '../../../../systemAdminTypes';
import { ShamsiDatePicker } from '../../../../components/ShamsiDatePicker';
import { WorkflowService } from '../../../../services/workflowService';
import { SystemAdminService } from '../../../../services/systemAdminService';
import { DatabaseBackupService } from '../../../../services/databaseBackupService';
import { DocumentCascadeService } from '../../../../services/documentCascadeService';
import { HseService } from '../../../../services/hseService';
import {
  addDaysToShamsiDate,
  calculateShamsiDayDiff,
  getTodayShamsi,
} from '../../../../utils/dateUtils';
import {
  Circular5090CalculationItem,
  ContractStrategySummary,
  CpmAndTiaEngine,
  DelayEventCategoryV2,
  DelayEventLogV2,
  DelayResponsibilityType,
  PlanningContractAdapter,
  PlanningV2Store,
  ProjectControlWorkspaceV2,
  TiaNetworkResult,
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

interface DelaysAndClaimsWorkspaceProps {
  projectId: string;
  project?: Project;
  workspace: ProjectControlWorkspaceV2;
  contractSummary: ContractStrategySummary;
  currentUser: SystemUser | null;
  userOrgType?: OrganizationType;
  canCreatePlanning: boolean;
  unreadRecordIds?: Set<string>;
  highlightedRecordId?: string | null;
  requestedSubTab?: 'DELAY_REGISTER_TIA' | 'EOT_CLAIMS';
  focusSubTabNonce?: number;
  onRecordOpened?: (recordId: string) => void;
  onWorkspaceChange: (ws: ProjectControlWorkspaceV2) => void;
  onShowToast: (msg: string) => void;
  onOpenPrintModal: (
    kind: 'SINGLE_DELAY_CLAIM' | 'DELAY_LOGS_REGISTER',
    targetId?: string,
  ) => void;
}

const RESPONSIBILITY_LABELS: Record<DelayResponsibilityType, string> = {
  EXCUSABLE_COMPENSABLE: 'مجاز و قابل جبران مالی (کارفرما / مالی ۵۰۹۰)',
  EXCUSABLE_NON_COMPENSABLE: 'مجاز غیرقابل جبران مالی (حوادث قهریه / جوی)',
  CONCURRENT: 'تاخیر همزمان (مشارکت طرفین / زمان بدون خسارت)',
  NON_EXCUSABLE_CONTRACTOR: 'غیرمجاز (مسئولیت پیمانکار)',
};

const CATEGORY_LABELS: Record<DelayEventCategoryV2, string> = {
  EMPLOYER_OBSTACLES: 'موانع کارفرما / تحویل زمین',
  FINANCIAL: 'تاخیر مالی و پرداخت صورت‌وضعیت (۵۰۹۰)',
  ENGINEERING_DESIGN: 'ابلاغ نقشه / طراحی مهندسی',
  CONTRACTUAL: 'دستورکار / تغییرات قراردادی (ماده ۲۹)',
  WEATHER_FORCE_MAJEURE: 'شرایط جوی و حوادث قهریه',
  PERMITS_LAND: 'اخذ مجوزها و انشعابات',
  TECHNICAL: 'مشکلات فنی و اجرایی کارگاه',
  MATERIALS: 'تامین مصالح و تجهیزات',
  QC_HOLD: 'ایست بازرسی و کنترل کیفیت',
  HSE_STOP: 'توقف ایمنی (HSE)',
};

export const DelaysAndClaimsWorkspace: React.FC<DelaysAndClaimsWorkspaceProps> = ({
  projectId,
  project,
  workspace,
  contractSummary,
  currentUser,
  userOrgType,
  canCreatePlanning,
  unreadRecordIds,
  highlightedRecordId,
  requestedSubTab,
  focusSubTabNonce,
  onRecordOpened,
  onWorkspaceChange,
  onShowToast,
  onOpenPrintModal,
}) => {
  const safeNodes = useMemo(
    () => (Array.isArray(workspace?.activeNodes) ? workspace.activeNodes.filter(Boolean) : []),
    [workspace?.activeNodes],
  );
  const safeDelayEvents = useMemo(
    () => (Array.isArray(workspace?.delayEvents) ? workspace.delayEvents.filter(Boolean) : []),
    [workspace?.delayEvents],
  );
  const safeClaims = useMemo(
    () => (Array.isArray(workspace?.claims) ? workspace.claims.filter(Boolean) : []),
    [workspace?.claims],
  );

  const [subTab, setSubTab] = useState<'DELAY_REGISTER_TIA' | 'EOT_CLAIMS'>('DELAY_REGISTER_TIA');
  const [selectedEventIds, setSelectedEventIds] = useState<string[]>(() =>
    safeDelayEvents.map((e) => e.id),
  );
  const [tiaResult, setTiaResult] = useState<TiaNetworkResult | null>(null);

  // Add/Edit Delay Event Modal
  const [editingDelay, setEditingDelay] = useState<DelayEventLogV2 | null>(null);

  // EOT Claim Modal
  const [isEotModalOpen, setIsEotModalOpen] = useState(false);
  const [eotTitle, setEotTitle] = useState('');
  const [eotPeriodTitle, setEotPeriodTitle] = useState('');
  const [eotIntro, setEotIntro] = useState('');
  const [eotConclusion, setEotConclusion] = useState('');
  const [eot5090Items, setEot5090Items] = useState<Circular5090CalculationItem[]>([]);

  // Workflow & delete modal state
  const [workflowClaim, setWorkflowClaim] = useState<UnifiedClaimDossierV2 | null>(null);
  const [workflowAction, setWorkflowAction] = useState<WorkflowAction | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'DELAY_EVENT' | 'EOT_CLAIM';
    id: string;
  } | null>(null);

  useEffect(() => {
    setSelectedEventIds(safeDelayEvents.map((e) => e.id));
    setTiaResult(null);
    setEditingDelay(null);
    setIsEotModalOpen(false);
    setWorkflowClaim(null);
    setWorkflowAction(null);
    setDeleteTarget(null);
  }, [projectId]);

  useEffect(() => {
    const validIds = new Set(safeDelayEvents.map((e) => e.id));
    setSelectedEventIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [safeDelayEvents]);

  const eotClaims = useMemo(
    () => safeClaims.filter((c) => c.claimKind === 'EOT_DELAY'),
    [safeClaims],
  );

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
    }
  }, [requestedSubTab, focusSubTabNonce]);

  useEffect(() => {
    if (
      highlightedRecordId &&
      eotClaims.some((c) => String(c.id) === String(highlightedRecordId))
    ) {
      setSubTab('EOT_CLAIMS');
    }
  }, [highlightedRecordId, eotClaims]);

  const [hseTick, setHseTick] = useState(0);
  useEffect(() => {
    const bump = () => setHseTick((t) => t + 1);
    window.addEventListener('hse-records-updated', bump);
    window.addEventListener('storage', bump);
    return () => {
      window.removeEventListener('hse-records-updated', bump);
      window.removeEventListener('storage', bump);
    };
  }, []);

  const dailyReportCandidates = useMemo(
    () => PlanningV2Store.extractDailyReportDelayCandidates(projectId, workspace),
    [projectId, workspace],
  );

  const hseStoppageCandidates = useMemo(() => {
    const existingRefs = new Set(
      safeDelayEvents
        .filter((e) => e.sourceType === 'HSE_SWO' && e.sourceRefId)
        .map((e) => String(e.sourceRefId)),
    );
    return HseService.getHseStoppageCandidates(projectId).filter(
      (c) => !existingRefs.has(String(c.sourceId)),
    );
  }, [projectId, safeDelayEvents, hseTick]);

  const handleImportDailyDelays = () => {
    if (dailyReportCandidates.length === 0) {
      onShowToast('رویداد توقف جدیدی در گزارش‌های روزانه تاییدشده یافت نشد.');
      return;
    }
    const nextEvents = [...safeDelayEvents, ...dailyReportCandidates];
    const saved = PlanningV2Store.saveWorkspace({
      ...workspace,
      delayEvents: nextEvents,
    });
    onWorkspaceChange(saved);
    setSelectedEventIds((prev) => [
      ...new Set([...prev, ...dailyReportCandidates.map((c) => c.id)]),
    ]);
    onShowToast(`${dailyReportCandidates.length} رویداد توقف کارگاهی از گزارش‌های روزانه به لیست تاخیرات اضافه شد.`);
  };

  const handleImportHseStoppages = () => {
    if (hseStoppageCandidates.length === 0) {
      onShowToast('رویداد توقف کار جدیدی از واحد HSE یافت نشد.');
      return;
    }
    const baseNum = safeDelayEvents.length;
    const newHseEvents: DelayEventLogV2[] = hseStoppageCandidates.map((c, idx) => {
      const matchedNode = safeNodes.find(
        (n) => c.wbsCode && String(n.code) === String(c.wbsCode),
      );
      const days = Math.max(1, c.suggestedDays || 1);
      const startDate = c.date || getTodayShamsi();
      const endDate = days > 1 ? addDaysToShamsiDate(startDate, days - 1) : startDate;
      return {
        id: `del-hse-${c.sourceId}`,
        projectId,
        eventCode: `DEL-HSE-${String(baseNum + idx + 1).padStart(3, '0')}`,
        title: c.title,
        activityId: matchedNode?.id,
        activityCode: matchedNode?.code || c.wbsCode,
        activityTitle: matchedNode?.title,
        startDate,
        endDate,
        grossDays: days,
        responsibility: 'EXCUSABLE_NON_COMPENSABLE',
        category: 'HSE_STOP',
        contractClauseRef: 'ماده ۲۱ و ماده ۳۰ شرایط عمومی پیمان',
        rootCause: `توقف عملیات به دلیل ایمنی HSE (${c.refNumber}) - ${c.stoppageHours} ساعت توقف ثبت‌شده`,
        sourceType: 'HSE_SWO',
        sourceRefId: c.sourceId,
        sourceLabel: c.refNumber,
        createdAt: new Date().toISOString(),
        createdById: currentUser?.id,
      };
    });
    const nextEvents = [...safeDelayEvents, ...newHseEvents];
    const saved = PlanningV2Store.saveWorkspace({
      ...workspace,
      delayEvents: nextEvents,
    });
    onWorkspaceChange(saved);
    setSelectedEventIds((prev) => [
      ...new Set([...prev, ...newHseEvents.map((ev) => ev.id)]),
    ]);
    onShowToast(`${newHseEvents.length} رویداد توقف کار ایمنی (HSE) به لیست تاخیرات اضافه شد.`);
  };

  const handleSaveDelayEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDelay) return;
    if (!editingDelay.title.trim()) {
      onShowToast('عنوان رویداد تاخیر الزامی است.');
      return;
    }
    const grossDays = Math.max(
      1,
      calculateShamsiDayDiff(editingDelay.startDate, editingDelay.endDate) + 1,
    );
    const act = safeNodes.find(
      (n) => n.id === editingDelay.activityId || n.code === editingDelay.activityCode,
    );
    const normalized: DelayEventLogV2 = {
      ...editingDelay,
      grossDays,
      activityId: act?.id || editingDelay.activityId,
      activityCode: act?.code || editingDelay.activityCode,
      activityTitle: act?.title || editingDelay.activityTitle,
    };
    const saved = PlanningV2Store.saveDelayEvent(projectId, normalized, project);
    onWorkspaceChange(saved);
    setSelectedEventIds((prev) =>
      prev.includes(normalized.id) ? prev : [...prev, normalized.id],
    );
    setEditingDelay(null);
    onShowToast('رویداد تاخیر ثبت و ذخیره شد.');
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === 'DELAY_EVENT') {
      const saved = PlanningV2Store.deleteDelayEvent(projectId, deleteTarget.id, project);
      onWorkspaceChange(saved);
      setSelectedEventIds((prev) => prev.filter((x) => x !== deleteTarget.id));
      DocumentCascadeService.afterDocumentDeleted({
        projectId,
        recordId: deleteTarget.id,
        affectedKeys: [`hamyar_planning_v2_${projectId}`, 'hamyar_projects'],
        eventsToDispatch: ['planning-reports-updated', 'delay-claims-updated', 'projects-updated'],
      });
      onShowToast('رویداد تاخیر حذف شد.');
    } else {
      const saved = PlanningV2Store.deleteClaimDossier(projectId, deleteTarget.id, project);
      onWorkspaceChange(saved);
      DocumentCascadeService.afterDocumentDeleted({
        projectId,
        recordId: deleteTarget.id,
        affectedKeys: [
          `hamyar_planning_v2_${projectId}`,
          'hamyar_delay_claims',
          'delay_claims_list',
          'hamyar_projects',
        ],
        eventsToDispatch: ['delay-claims-updated', 'planning-reports-updated', 'projects-updated'],
      });
      onShowToast('لایحه تاخیرات حذف شد.');
    }
    setDeleteTarget(null);
  };

  const handleRunTiaAnalysis = () => {
    const targetEvents = safeDelayEvents.filter((e) =>
      selectedEventIds.includes(e.id),
    );
    if (targetEvents.length === 0) {
      onShowToast('حداقل یک رویداد تاخیر را برای تحلیل مسیر بحرانی (TIA) انتخاب کنید.');
      return;
    }

    const res = CpmAndTiaEngine.runTimeImpactAnalysis({
      nodes: safeNodes,
      delayEvents: targetEvents,
      projectStartDate: contractSummary.initialStartDate,
      projectEndDate: contractSummary.effectiveEndDate,
      dataDate: getTodayShamsi(),
    });

    setTiaResult(res.tiaResult);
    const updatedMap = new Map(res.updatedDelayEvents.map((u) => [u.id, u]));
    const nextEvents = safeDelayEvents.map((ev) => updatedMap.get(ev.id) || ev);
    const saved = PlanningV2Store.saveWorkspace({
      ...workspace,
      delayEvents: nextEvents,
    });
    onWorkspaceChange(saved);
    onShowToast(
      `تحلیل TIA انجام شد: خالص تمدید مسیر بحرانی ${res.tiaResult.netCriticalPathEotDays} روز محاسبه گردید.`,
    );
  };

  const handleOpenCreateEotFromTia = () => {
    const budget = contractSummary.effectiveBAC || contractSummary.initialBudget || 1;
    const stmtRes = PlanningContractAdapter.extractApprovedStatementsFor5090(
      projectId,
      budget,
    );
    setEot5090Items(stmtRes.prebuilt5090Items);

    const nextNum = eotClaims.length + 1;
    setEotTitle(`لایحه تاخیرات و تمدید مدت پیمان دوره ${nextNum}`);
    setEotPeriodTitle(
      `از ${contractSummary.initialStartDate} تا ${getTodayShamsi()}`,
    );
    setEotIntro(
      'به استناد ماده ۳۰ شرایط عمومی پیمان و تحلیل شبکه مسیر بحرانی (Time Impact Analysis)، مستندات رویدادهای تاخیر و محاسبه خالص تمدید مدت پیمان به شرح زیر ارائه می‌گردد.',
    );
    setEotConclusion(
      'با عنایت به محاسبات فنی و مستندات کارگاهی، صدور الحاقیه تمدید مدت پیمان مورد تقاضا است.',
    );
    setIsEotModalOpen(true);
  };

  const handleCreateEotClaim = (e: React.FormEvent) => {
    e.preventDefault();
    const chosenEvents = safeDelayEvents.filter((ev) =>
      selectedEventIds.includes(ev.id),
    );
    if (chosenEvents.length === 0 && eot5090Items.length === 0) {
      onShowToast('هیچ رویداد تاخیر یا تاخیر پرداخت ۵۰۹۰ برای درج در لایحه انتخاب نشده است.');
      return;
    }

    const tia = CpmAndTiaEngine.runTimeImpactAnalysis({
      nodes: safeNodes,
      delayEvents: chosenEvents,
      projectStartDate: contractSummary.initialStartDate,
      projectEndDate: contractSummary.effectiveEndDate,
      dataDate: getTodayShamsi(),
    });

    const eventItems: UnifiedClaimItemV2[] = tia.updatedDelayEvents.map((ev) => ({
      id: `clm-it-${ev.id}`,
      title: ev.title,
      category: ev.category as any,
      startDate: ev.startDate,
      endDate: ev.endDate,
      grossDays: ev.grossDays,
      claimedDays: ev.criticalImpactDays ?? ev.grossDays,
      responsibility: ev.responsibility,
      impactType: ev.isOnCriticalPath ? 'CRITICAL_PATH' : 'NON_CRITICAL',
      sourceDelayEventId: ev.id,
      sourceType: ev.sourceType,
      sourceRefId: ev.sourceRefId,
      activityCode: ev.activityCode,
      activityTitle: ev.activityTitle,
      contractClauseRef: ev.contractClauseRef,
      rootCause: ev.rootCause,
    }));

    const items5090: UnifiedClaimItemV2[] = eot5090Items.map((c) => ({
      id: `clm-5090-${c.id}`,
      title: c.description || `تاخیر پرداخت صورت‌وضعیت ${c.statementNumber}`,
      category: 'FINANCIAL',
      startDate: c.approvedDueDate,
      endDate: c.actualPaymentDate,
      grossDays: c.latePaymentDays,
      claimedDays: c.justifiedDelayDays5090,
      responsibility: 'EXCUSABLE_COMPENSABLE',
      impactType: 'CRITICAL_PATH',
      sourceType: 'STATEMENT_PAYMENT_5090',
      sourceRefId: c.statementId,
      contractClauseRef: 'بخشنامه ۵۰۹۰ سازمان برنامه و بودجه',
      rootCause: `تاخیر ${Number(c.latePaymentDays || 0)} روزه در پرداخت مبلغ ${Number(c.statementAmount || 0).toLocaleString('fa-IR')} ریال`,
    }));

    const netDays =
      tia.tiaResult.netCriticalPathEotDays +
      eot5090Items.reduce((s, x) => s + Number(x.justifiedDelayDays5090 || 0), 0);
    const compDays =
      tia.tiaResult.excusableCompensableDays +
      eot5090Items.reduce((s, x) => s + Number(x.justifiedDelayDays5090 || 0), 0);

    const claimNumber = `EOT-${String(eotClaims.length + 1).padStart(3, '0')}`;
    const dossier: UnifiedClaimDossierV2 = {
      id: `v2-eot-${Date.now()}`,
      projectId,
      claimKind: 'EOT_DELAY',
      claimNumber,
      title: eotTitle.trim(),
      periodTitle: eotPeriodTitle.trim(),
      claimDate: getTodayShamsi(),
      targetPeriodStart: contractSummary.initialStartDate,
      targetPeriodEnd: getTodayShamsi(),
      preparedBy: currentUser?.fullName || currentUser?.username,
      contractorName: project?.contractorName,
      consultantName: project?.consultantName,
      employerName: project?.employerName,
      sourceDelayEventIds: chosenEvents.map((ev) => ev.id),
      items: [...eventItems, ...items5090],
      tiaAnalysis: tia.tiaResult,
      circular5090Items: eot5090Items,
      totalGrossDays: tia.tiaResult.totalGrossDelayDays,
      totalOverlapDays: tia.tiaResult.overlapCalendarDays,
      totalNetJustifiedDays: netDays,
      totalCompensableDays: compDays,
      totalNonCompensableDays: tia.tiaResult.excusableNonCompensableDays,
      requestedNewEndDate: addDaysToShamsiDate(contractSummary.effectiveEndDate, netDays),
      totalClaimedAmount: 0,
      introduction: eotIntro,
      conclusion: eotConclusion,
      status: WorkflowStatus.DRAFT,
      createdById: currentUser?.id,
      ownerOrgId: currentUser?.orgId,
      currentOrgId: currentUser?.orgId,
      createdAt: new Date().toISOString(),
    };

    const res = PlanningV2Store.saveClaimDossier(projectId, dossier, project);
    onWorkspaceChange(res.workspace);
    setIsEotModalOpen(false);
    setSubTab('EOT_CLAIMS');
    onShowToast(`لایحه تاخیرات ${claimNumber} با ${netDays} روز تمدید خالص ایجاد شد.`);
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

      const mergedClaim: UnifiedClaimDossierV2 = {
        ...workflowClaim,
        status: performed.status,
        assigneeId: performed.assigneeId,
        assigneeName: performed.assigneeName,
        currentOrgId: performed.currentOrgId,
        workflowHistory: performed.workflowHistory,
        isFinalFrozen: performed.isFinalFrozen,
      };

      const savedRes = PlanningV2Store.saveClaimDossier(projectId, mergedClaim, project);
      onWorkspaceChange(savedRes.workspace);

      SystemAdminService.addAuditLog({
        user: currentUser.id || 'admin',
        action: workflowAction,
        details: `تغییر وضعیت گردش کار به [${workflowAction}] برای سند: لایحه تاخیرات شماره ${mergedClaim.claimNumber || ''}${payload.assigneeId ? ` - ارجاع به: ${payload.assigneeName || payload.assigneeId}` : ''}`,
        source: 'کنترل و برنامه‌ریزی (لایحه تاخیرات EOT)',
        sourceType: 'PLANNING',
      });

      void DatabaseBackupService.flushPendingSync([
        `hamyar_planning_v2_${projectId}`,
        'hamyar_delay_claims',
        'delay_claims_list',
        'hamyar_cbs_contracts',
        'hamyar_projects',
      ]);

      setWorkflowClaim(null);
      setWorkflowAction(null);
      if (savedRes.contractSynced) {
        onShowToast(
          `لایحه تایید نهایی شد و الحاقیه تمدید مدت (+${mergedClaim.totalNetJustifiedDays} روز) به صورت خودکار در قرارداد ثبت گردید.`,
        );
      } else {
        onShowToast('گردش کار لایحه تاخیرات با موفقیت انجام شد.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در اجرای گردش کار لایحه');
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 rounded-[2rem] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 p-1.5 bg-stone-100/80 dark:bg-slate-800 rounded-2xl border border-stone-200/50 dark:border-slate-700 w-fit">
          <button
            type="button"
            onClick={() => setSubTab('DELAY_REGISTER_TIA')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'DELAY_REGISTER_TIA'
                ? 'bg-stone-900 text-white shadow-md dark:bg-amber-600'
                : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            دفتر رویدادهای تاخیر و تحلیل TIA ({safeDelayEvents.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('EOT_CLAIMS')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'EOT_CLAIMS'
                ? 'bg-stone-900 text-white shadow-md dark:bg-amber-600'
                : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            لوایح رسمی تمدید مدت پیمان - EOT ({eotClaims.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subTab === 'DELAY_REGISTER_TIA' ? (
            <>
              <button
                type="button"
                onClick={handleImportDailyDelays}
                className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles size={14} />
                استخراج از گزارش روزانه ({dailyReportCandidates.length})
              </button>
              <button
                type="button"
                onClick={handleImportHseStoppages}
                className="px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                title="استخراج دستورهای توقف کار (SWO) و توقفات حوادث از ماژول HSE"
              >
                <ShieldAlert size={14} />
                استخراج توقف کار HSE ({hseStoppageCandidates.length})
              </button>
              <button
                type="button"
                onClick={handleRunTiaAnalysis}
                className="px-3.5 py-2 rounded-xl bg-stone-900 dark:bg-slate-800 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
              >
                <GitBranch size={14} />
                تحلیل اثر زمانی (TIA)
              </button>
              <button
                type="button"
                onClick={() => onOpenPrintModal('DELAY_LOGS_REGISTER')}
                className="px-3 py-2 bg-stone-900 dark:bg-amber-600 text-white hover:bg-stone-800 dark:hover:bg-amber-500 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1.5 shadow-sm hover:shadow-md cursor-pointer whitespace-nowrap shrink-0"
                title="چاپ رسمی دفتر تاخیرات"
              >
                <Printer size={15} />
                <span>چاپ رسمی</span>
              </button>
              {canCreatePlanning && (
                <button
                  type="button"
                  onClick={() =>
                    setEditingDelay({
                      id: `del-${Date.now()}`,
                      projectId,
                      eventCode: `DEL-${String(safeDelayEvents.length + 1).padStart(3, '0')}`,
                      title: '',
                      startDate: getTodayShamsi(),
                      endDate: getTodayShamsi(),
                      grossDays: 1,
                      responsibility: 'EXCUSABLE_COMPENSABLE',
                      category: 'EMPLOYER_OBSTACLES',
                      contractClauseRef: 'ماده ۳۰ شرایط عمومی پیمان',
                      rootCause: '',
                      sourceType: 'MANUAL',
                      createdAt: new Date().toISOString(),
                    })
                  }
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
                >
                  <Plus size={14} />
                  ثبت رویداد تاخیر
                </button>
              )}
            </>
          ) : (
            canCreatePlanning && (
              <button
                type="button"
                onClick={handleOpenCreateEotFromTia}
                className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
              >
                <FilePlus2 size={14} />
                ایجاد لایحه تاخیرات (EOT)
              </button>
            )
          )}
        </div>
      </div>

      {subTab === 'DELAY_REGISTER_TIA' ? (
        <div className="space-y-6">
          {/* TIA Calculation Summary */}
          {tiaResult && (
            <div className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 rounded-[2rem] p-5 space-y-4 tabular-nums">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-black text-stone-900 dark:text-slate-100">
                    نتیجه تحلیل اثر زمانی شبکه (Time Impact Analysis - SCL / ماده ۳۰)
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                    پایان شبکه مبنا: {tiaResult.baselineNetworkFinishDate} · پایان جدید پس از تزریق تاخیرات: {tiaResult.impactedNetworkFinishDate}
                  </p>
                </div>
                {canCreatePlanning && (
                  <button
                    type="button"
                    onClick={handleOpenCreateEotFromTia}
                    className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <FilePlus2 size={14} />
                    تبدیل به لایحه رسمی تمدید مدت (EOT)
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 md:grid-cols-6 gap-4 text-xs">
                <div>
                  <span className="text-slate-500 block">ناخالص رویدادها</span>
                  <span className="text-lg font-bold font-mono">{tiaResult.totalGrossDelayDays} روز</span>
                </div>
                <div>
                  <span className="text-slate-500 block">همپوشانی تقویمی</span>
                  <span className="text-lg font-bold font-mono text-amber-600">{tiaResult.overlapCalendarDays} روز</span>
                </div>
                <div>
                  <span className="text-slate-500 block">خالص EOT مسیر بحرانی</span>
                  <span className="text-lg font-bold font-mono text-blue-600">{tiaResult.netCriticalPathEotDays} روز</span>
                </div>
                <div>
                  <span className="text-slate-500 block">مجاز قابل جبران مالی</span>
                  <span className="text-lg font-bold font-mono text-emerald-600">{tiaResult.excusableCompensableDays} روز</span>
                </div>
                <div>
                  <span className="text-slate-500 block">مجاز بدون خسارت</span>
                  <span className="text-lg font-bold font-mono text-slate-700 dark:text-slate-200">{tiaResult.excusableNonCompensableDays} روز</span>
                </div>
                <div>
                  <span className="text-slate-500 block">غیرمجاز / همزمان</span>
                  <span className="text-lg font-bold font-mono text-rose-600">
                    {tiaResult.nonExcusableDays} / {tiaResult.concurrentDays} روز
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Delay Events Table */}
          {safeDelayEvents.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
              <Clock size={34} className="mx-auto text-slate-300 dark:text-slate-600" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                هنوز رویداد تاخیری ثبت نشده است. می‌توانید مستقیماً توقفات ثبت‌شده در گزارش‌های روزانه کارگاه را استخراج کنید یا رویداد جدیدی ثبت نمایید.
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs tabular-nums">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="py-3 px-3 text-center">انتخاب</th>
                      <th className="py-3 px-4 font-semibold">کد / عنوان رویداد</th>
                      <th className="py-3 px-3 font-semibold">فعالیت WBS</th>
                      <th className="py-3 px-3 font-semibold text-center">بازه زمانی</th>
                      <th className="py-3 px-3 font-semibold text-center">مدت ناخالص</th>
                      <th className="py-3 px-3 font-semibold">مسئولیت حقوقی</th>
                      <th className="py-3 px-3 font-semibold text-center">اثر بحرانی TIA</th>
                      <th className="py-3 px-3 font-semibold text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {safeDelayEvents.map((ev) => {
                      const isChecked = selectedEventIds.includes(ev.id);
                      return (
                        <tr key={ev.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedEventIds([...selectedEventIds, ev.id]);
                                } else {
                                  setSelectedEventIds(selectedEventIds.filter((x) => x !== ev.id));
                                }
                              }}
                              className="cursor-pointer"
                            />
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              <span className="font-mono text-slate-500 ml-1.5">{ev.eventCode}</span>
                              {ev.title}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {CATEGORY_LABELS[ev.category] || ev.category || 'سایر'} · {ev.contractClauseRef || 'قراردادی'}
                              {ev.sourceLabel ? ` · منبع: ${ev.sourceLabel}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-[11px] text-slate-700 dark:text-slate-300">
                            {ev.activityCode ? `${ev.activityCode} - ${ev.activityTitle || ''}` : 'سطح کل پیمان'}
                          </td>
                          <td className="py-3 px-3 text-center font-mono text-[11px] whitespace-nowrap">
                            {ev.startDate || '---'} تا {ev.endDate || '---'}
                          </td>
                          <td className="py-3 px-3 text-center font-mono font-bold">
                            {ev.grossDays || 0} روز
                          </td>
                          <td className="py-3 px-3 text-[11px]">
                            <span
                              className={
                                ev.responsibility === 'NON_EXCUSABLE_CONTRACTOR'
                                  ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                  : ev.responsibility === 'EXCUSABLE_COMPENSABLE'
                                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                  : 'text-amber-600 dark:text-amber-400 font-semibold'
                              }
                            >
                              {RESPONSIBILITY_LABELS[ev.responsibility] || ev.responsibility || 'نامشخص'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-center font-mono">
                            {ev.criticalImpactDays !== undefined ? (
                              <span className="font-semibold text-blue-600 dark:text-blue-400">
                                {ev.criticalImpactDays} روز (TF: {ev.baselineTotalFloatDays || 0})
                              </span>
                            ) : (
                              <span className="text-slate-400">محاسبه‌نشده</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center">
                            {(canCreatePlanning || currentUser?.role === 'SYSTEM_ADMIN') && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({ kind: 'DELAY_EVENT', id: ev.id })
                                }
                                className="p-2 text-stone-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-all cursor-pointer"
                                title="حذف"
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* EOT Delay Claims Dossiers List */
        <div className="space-y-4">
          {eotClaims.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 rounded-[2rem] p-12 text-center space-y-3">
              <ShieldAlert size={34} className="mx-auto text-stone-300 dark:text-slate-600" />
              <p className="text-xs text-stone-500 dark:text-slate-400">
                هنوز هیچ لایحه تمدید مدت پیمانی (EOT) ثبت نشده است.
              </p>
              {canCreatePlanning && (
                <button
                  type="button"
                  onClick={handleOpenCreateEotFromTia}
                  className="px-4 py-2 rounded-xl bg-stone-900 dark:bg-amber-600 text-white text-xs font-black cursor-pointer"
                >
                  ایجاد اولین لایحه تاخیرات
                </button>
              )}
            </div>
          ) : (
            eotClaims.map((claim) => {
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
                        <span>تاریخ تنظیم: {claim.claimDate}</span>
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
                        {claim.contractSyncApplied && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                              <CheckCircle2 size={13} />
                              الحاقیه تمدید در قرارداد ثبت شده است
                            </span>
                          </>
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
                          onOpenPrintModal('SINGLE_DELAY_CLAIM', claim.id);
                        }}
                        className="px-3 py-2 bg-stone-900 dark:bg-amber-600 text-white hover:bg-stone-800 dark:hover:bg-amber-500 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1.5 shadow-sm hover:shadow-md cursor-pointer whitespace-nowrap shrink-0"
                        title="چاپ رسمی لایحه تاخیرات"
                      >
                        <Printer size={15} />
                        <span>چاپ رسمی</span>
                      </button>
                      {canDeleteClaim && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget({ kind: 'EOT_CLAIM', id: claim.id });
                          }}
                          className="p-3 text-stone-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-2xl transition-all shadow-sm hover:shadow-md cursor-pointer"
                          title="حذف"
                        >
                          <Trash2 size={18} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block">مجموع ناخالص</span>
                      <span className="font-mono font-bold">{claim.totalGrossDays || 0} روز</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">کسر همپوشانی</span>
                      <span className="font-mono font-bold text-amber-600">{claim.totalOverlapDays || 0} روز</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">خالص تمدید مجاز</span>
                      <span className="font-mono font-bold text-blue-600">{claim.totalNetJustifiedDays || 0} روز</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">قابل جبران / غیرقابل جبران</span>
                      <span className="font-mono font-semibold">
                        {claim.totalCompensableDays || 0} / {claim.totalNonCompensableDays || 0} روز
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">پایان جدید پیمان</span>
                      <span className="font-mono font-bold text-emerald-600">
                        {claim.requestedNewEndDate || '---'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Delay Event Modal */}
      {editingDelay && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <form
            onSubmit={handleSaveDelayEvent}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                ثبت رویداد تاخیر کارگاهی / قراردادی
              </h3>
              <button
                type="button"
                onClick={() => setEditingDelay(null)}
                className="p-1.5 rounded-lg text-slate-400 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">عنوان رویداد تاخیر</label>
              <input
                type="text"
                required
                value={editingDelay.title}
                onChange={(e) => setEditingDelay({ ...editingDelay, title: e.target.value })}
                placeholder="مثال: تاخیر در ابلاغ نقشه‌های اجرایی فونداسیون"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <ShamsiDatePicker
                  label="تاریخ شروع تاخیر"
                  value={editingDelay.startDate}
                  onChange={(d) => setEditingDelay({ ...editingDelay, startDate: d })}
                />
              </div>
              <div>
                <ShamsiDatePicker
                  label="تاریخ پایان تاخیر"
                  value={editingDelay.endDate}
                  onChange={(d) => setEditingDelay({ ...editingDelay, endDate: d })}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">مسئولیت حقوقی (TIA)</label>
                <select
                  value={editingDelay.responsibility}
                  onChange={(e) =>
                    setEditingDelay({
                      ...editingDelay,
                      responsibility: e.target.value as DelayResponsibilityType,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                >
                  {Object.entries(RESPONSIBILITY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">دسته‌بندی منشا</label>
                <select
                  value={editingDelay.category}
                  onChange={(e) =>
                    setEditingDelay({
                      ...editingDelay,
                      category: e.target.value as DelayEventCategoryV2,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">گره WBS متاثر</label>
                <select
                  value={editingDelay.activityId || ''}
                  onChange={(e) => setEditingDelay({ ...editingDelay, activityId: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                >
                  <option value="">سطح کل پیمان (بدون فعالیت خاص)</option>
                  {safeNodes
                    .filter((n) => !n.isSummaryTask)
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.code} - {n.title}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">استناد ماده قراردادی</label>
                <input
                  type="text"
                  value={editingDelay.contractClauseRef}
                  onChange={(e) =>
                    setEditingDelay({ ...editingDelay, contractClauseRef: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">علت ریشه‌ای و مستندات</label>
              <textarea
                rows={2}
                value={editingDelay.rootCause}
                onChange={(e) => setEditingDelay({ ...editingDelay, rootCause: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingDelay(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-blue-600 text-white font-semibold cursor-pointer"
              >
                ثبت رویداد تاخیر
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create EOT Claim Modal */}
      {isEotModalOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <form
            onSubmit={handleCreateEotClaim}
            className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                صدور لایحه رسمی تاخیرات و تمدید مدت پیمان (EOT)
              </h3>
              <button
                type="button"
                onClick={() => setIsEotModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">عنوان لایحه</label>
                <input
                  type="text"
                  required
                  value={eotTitle}
                  onChange={(e) => setEotTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">بازه دوره لایحه</label>
                <input
                  type="text"
                  required
                  value={eotPeriodTitle}
                  onChange={(e) => setEotPeriodTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
                />
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5 tabular-nums">
              <div className="font-semibold text-slate-800 dark:text-slate-100">
                اقلام منتخب: {selectedEventIds.length} رویداد تاخیر شبکه + {eot5090Items.length} فقره تاخیر پرداخت صورت‌وضعیت (بخشنامه ۵۰۹۰)
              </div>
              {eot5090Items.length > 0 && (
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  مجموع روزهای مجاز محاسبه‌شده ۵۰۹۰: {eot5090Items.reduce((s, x) => s + x.justifiedDelayDays5090, 0)} روز
                </div>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">مقدمه و مبانی حقوقی لایحه</label>
              <textarea
                rows={3}
                value={eotIntro}
                onChange={(e) => setEotIntro(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">نتیجه‌گیری و درخواست تمدید</label>
              <textarea
                rows={2}
                value={eotConclusion}
                onChange={(e) => setEotConclusion(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsEotModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white font-black cursor-pointer"
              >
                تنظیم و ذخیره لایحه EOT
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
      {deleteTarget && (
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
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-3 rounded-xl bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 font-bold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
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
