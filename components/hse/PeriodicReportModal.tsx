import React, { useEffect, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { X, BarChart3, TrendingUp, RefreshCw } from 'lucide-react';
import { WeeklyMonthlyHseReport, HseKpiStats } from '../../types/hse';
import { HseService } from '../../services/hseService';
import { WorkflowStatus } from '../../types';
import { SystemUser } from '../../systemAdminTypes';
import { SystemAdminService } from '../../services/systemAdminService';
import { formatUserDisplayFormal } from '../../src/utils/userFormatter';
import { ShamsiDatePicker } from '../ShamsiDatePicker';
import { getTodayShamsi, toEnglishDigits } from '../../utils/dateUtils';
import {
  Button,
  FormField,
  Input,
  Select,
  Textarea,
  MotionModal,
  MotionFormContainer,
  appToast,
} from '../ui';

interface PeriodicReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (report: WeeklyMonthlyHseReport) => void;
  initialReport?: WeeklyMonthlyHseReport | null;
  projectId: string;
  currentUser: SystemUser | null;
}

interface PeriodicReportFormValues {
  reportType: 'WEEKLY' | 'MONTHLY';
  reportNumber: string;
  reportDate: string;
  periodStart: string;
  periodEnd: string;
  summary: string;
  highlights: string;
  challenges: string;
  plannedTrainings: string;
  safeManHours: number;
  ltifr: number;
  ltisr: number;
  permitsIssued: number;
  toolboxTalksCount: number;
  toolboxTalksAttendees: number;
  nearMissCount: number;
  firstAidCount: number;
  lostTimeIncidents: number;
  unsafeActsReported: number;
  unsafeConditionsReported: number;
  ppeComplianceRate: number;
}

export const PeriodicReportModal: React.FC<PeriodicReportModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialReport,
  projectId,
  currentUser,
}) => {
  const [isFetchingKpis, setIsFetchingKpis] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<PeriodicReportFormValues>({
    defaultValues: {
      reportType: 'MONTHLY',
      reportNumber: '',
      reportDate: '',
      periodStart: '',
      periodEnd: '',
      summary: '',
      highlights: '',
      challenges: '',
      plannedTrainings: '',
      safeManHours: 0,
      ltifr: 0,
      ltisr: 0,
      permitsIssued: 0,
      toolboxTalksCount: 0,
      toolboxTalksAttendees: 0,
      nearMissCount: 0,
      firstAidCount: 0,
      lostTimeIncidents: 0,
      unsafeActsReported: 0,
      unsafeConditionsReported: 0,
      ppeComplianceRate: 100,
    },
  });

  const computeLiveKpis = () => {
    const liveStats = HseService.getProjectHseStats(projectId);
    const projectPermits = HseService.getWorkPermits(projectId);
    const projectNcrs = HseService.getHseNcrs(projectId);

    // Real PPE compliance calculation from checklists + Article 21 PPE violations (no fake fallback)
    let checklistYes = 0;
    let checklistTotal = 0;
    projectPermits.forEach((p) => {
      (p.checklists || []).forEach((chk) => {
        if (chk.status === 'N_A') return;
        checklistTotal += 1;
        if (chk.status === 'YES' || chk.isChecked) checklistYes += 1;
      });
    });
    const ppeViolationCount = projectNcrs.filter(
      (n) => n.category === 'PPE_VIOLATION' && n.status !== 'CLOSED',
    ).length;
    const computedPpe =
      checklistTotal > 0
        ? Math.max(0, Math.round((checklistYes / checklistTotal) * 100) - ppeViolationCount * 5)
        : Math.max(0, 100 - ppeViolationCount * 10);

    return {
      safeManHours: liveStats.safeManHoursSinceLastLti || liveStats.totalManHours || 0,
      ltifr: parseFloat(liveStats.ltifr) || 0,
      ltisr: parseFloat(liveStats.ltisr) || 0,
      permitsIssued: liveStats.activePermitsCount + liveStats.pendingPermitsCount,
      toolboxTalksCount: liveStats.tbmSessionsCount || 0,
      toolboxTalksAttendees: liveStats.tbmAttendeesCount || 0,
      nearMissCount: liveStats.nearMissCount || 0,
      firstAidCount: liveStats.firstAidCount || 0,
      lostTimeIncidents: liveStats.ltiCount || 0,
      unsafeActsReported: ppeViolationCount,
      unsafeConditionsReported: liveStats.openHseNcrCount || 0,
      ppeComplianceRate: computedPpe,
    };
  };

  const handleAutoFetchKpis = async (silent = false) => {
    setIsFetchingKpis(true);
    try {
      const kpis = computeLiveKpis();
      (Object.keys(kpis) as Array<keyof typeof kpis>).forEach((key) => {
        setValue(key, kpis[key]);
      });
      if (!silent) {
        appToast.info('آمار شاخص‌های HSE از داده‌های زنده پروژه بروزرسانی شد.');
      }
    } finally {
      setIsFetchingKpis(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    if (initialReport) {
      reset({
        reportType: initialReport.reportType,
        reportNumber: initialReport.reportNumber,
        reportDate: toEnglishDigits(initialReport.reportDate || getTodayShamsi()),
        periodStart: toEnglishDigits(initialReport.periodStart || initialReport.startDate || getTodayShamsi()),
        periodEnd: toEnglishDigits(initialReport.periodEnd || initialReport.endDate || getTodayShamsi()),
        summary: initialReport.summary || '',
        highlights: initialReport.highlights || initialReport.keyHighlights || '',
        challenges: initialReport.challenges || initialReport.challengesAndRisks || '',
        plannedTrainings: initialReport.plannedTrainings || initialReport.plannedTrainingsNextPeriod || '',
        safeManHours: initialReport.kpiStats?.safeManHours || 0,
        ltifr: initialReport.kpiStats?.ltifr || 0,
        ltisr: initialReport.kpiStats?.ltisr || 0,
        permitsIssued: initialReport.kpiStats?.permitsIssued || 0,
        toolboxTalksCount: initialReport.kpiStats?.toolboxTalksCount || 0,
        toolboxTalksAttendees: initialReport.kpiStats?.toolboxTalksAttendees || 0,
        nearMissCount: initialReport.kpiStats?.nearMissCount || 0,
        firstAidCount: initialReport.kpiStats?.firstAidCount || 0,
        lostTimeIncidents: initialReport.kpiStats?.lostTimeIncidents || 0,
        unsafeActsReported: initialReport.kpiStats?.unsafeActsReported || 0,
        unsafeConditionsReported: initialReport.kpiStats?.unsafeConditionsReported || 0,
        ppeComplianceRate: initialReport.kpiStats?.ppeComplianceRate ?? 100,
      });
    } else {
      const today = getTodayShamsi();
      const parts = today.split('/');
      const monthStart = parts.length === 3 ? `${parts[0]}/${parts[1]}/01` : today;
      const liveKpis = computeLiveKpis();
      reset({
        reportType: 'MONTHLY',
        reportDate: today,
        reportNumber: `REP-M-${Date.now().toString().slice(-4)}`,
        periodStart: monthStart,
        periodEnd: today,
        summary: '',
        highlights: '',
        challenges: '',
        plannedTrainings: '',
        ...liveKpis,
      });
    }
  }, [initialReport, isOpen, projectId, reset]);

  const onSubmit = async (values: PeriodicReportFormValues) => {
    const actorOrgId = currentUser?.orgId || 'org-contractor';
    const actorOrg = SystemAdminService.getOrganization(actorOrgId);
    const actorLabel = currentUser
      ? formatUserDisplayFormal(currentUser, actorOrg)
      : 'مسئول ایمنی کارگاه';
    const existingHistory = Array.isArray(initialReport?.workflowHistory)
      ? initialReport.workflowHistory
      : [];

    const kpiStats: HseKpiStats = {
      safeManHours: Number(values.safeManHours) || 0,
      totalManHours: Number(values.safeManHours) || 0,
      lostTimeIncidents: Number(values.lostTimeIncidents) || 0,
      ltifr: Number(values.ltifr) || 0,
      ltisr: Number(values.ltisr) || 0,
      nearMissCount: Number(values.nearMissCount) || 0,
      firstAidCount: Number(values.firstAidCount) || 0,
      permitsIssued: Number(values.permitsIssued) || 0,
      toolboxTalksCount: Number(values.toolboxTalksCount) || 0,
      toolboxTalksAttendees: Number(values.toolboxTalksAttendees) || 0,
      unsafeActsReported: Number(values.unsafeActsReported) || 0,
      unsafeConditionsReported: Number(values.unsafeConditionsReported) || 0,
      ppeComplianceRate: Number(values.ppeComplianceRate) || 0,
    };

    const data: WeeklyMonthlyHseReport = {
      ...(initialReport || {}),
      id: initialReport ? initialReport.id : `rep_${Date.now()}`,
      projectId,
      reportNumber: values.reportNumber.trim(),
      reportType: values.reportType,
      reportDate: toEnglishDigits(values.reportDate || getTodayShamsi()),
      periodStart: toEnglishDigits(values.periodStart),
      periodEnd: toEnglishDigits(values.periodEnd),
      startDate: toEnglishDigits(values.periodStart),
      endDate: toEnglishDigits(values.periodEnd),
      kpiStats,
      summary: values.summary.trim(),
      highlights: values.highlights.trim(),
      challenges: values.challenges.trim(),
      plannedTrainings: values.plannedTrainings.trim(),
      module: 'hse',
      workflowStatus: initialReport ? initialReport.workflowStatus : WorkflowStatus.DRAFT,
      createdById: initialReport ? initialReport.createdById : (currentUser?.id || 'admin'),
      creatorName: initialReport?.creatorName || actorLabel,
      ownerOrgId: initialReport?.ownerOrgId || actorOrgId,
      currentOrgId: initialReport?.currentOrgId || actorOrgId,
      workflowHistory: initialReport
        ? [
            ...existingHistory,
            {
              id: Math.random().toString(36).slice(2, 11),
              timestamp: Date.now(),
              action: 'EDIT' as any,
              toStatus: initialReport.workflowStatus,
              actorUserId: currentUser?.id || 'admin',
              actorName: actorLabel,
              actorOrgId,
              comment: 'ویرایش گزارش دوره‌ای HSE',
            },
          ]
        : [
            {
              id: Math.random().toString(36).slice(2, 11),
              timestamp: Date.now(),
              action: 'CREATE',
              toStatus: WorkflowStatus.DRAFT,
              actorUserId: currentUser?.id || 'admin',
              actorName: actorLabel,
              actorOrgId,
              comment: 'ایجاد پیش‌نویس گزارش دوره‌ای HSE',
            },
          ],
    };

    try {
      await Promise.resolve(onSave(data));
      appToast.success(
        initialReport
          ? 'گزارش دوره‌ای HSE با موفقیت بروزرسانی شد.'
          : 'گزارش دوره‌ای HSE با موفقیت ثبت شد.',
      );
    } catch (err: any) {
      appToast.error(err?.message || 'خطا در ثبت گزارش دوره‌ای HSE.');
    }
  };

  return (
    <MotionModal
      isOpen={isOpen}
      onClose={onClose}
      overlayClassName="z-[160] bg-black/60 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto"
      maxWidthClass="max-w-3xl"
      className="max-h-[92vh] overflow-y-auto p-6 space-y-5"
    >
      <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-black">
            <BarChart3 size={22} />
          </div>
          <div>
            <h3 className="font-black text-base md:text-lg text-stone-900 dark:text-white">
              {initialReport ? 'ویرایش گزارش دوره‌ای HSE' : 'ثبت گزارش دوره‌ای ایمنی و بهداشت (هفتگی / ماهانه)'}
            </h3>
            <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              پایش شاخص‌های عملکردی کلیدی (KPIs)، نفر-ساعت کارکرد ایمن و ضرایب حوادث
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="بستن"
        >
          <X size={20} />
        </Button>
      </div>

      <MotionFormContainer>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <FormField label="نوع دوره گزارش" htmlFor="rep-type">
              <Select id="rep-type" {...register('reportType')}>
                <option value="MONTHLY">گزارش ماهانه (Monthly HSE Report)</option>
                <option value="WEEKLY">گزارش هفتگی (Weekly HSE Report)</option>
              </Select>
            </FormField>

            <FormField
              label="شماره گزارش"
              htmlFor="rep-number"
              required
              error={errors.reportNumber?.message}
            >
              <Input
                id="rep-number"
                type="text"
                placeholder="مثال: REP-M-1042"
                hasError={!!errors.reportNumber}
                {...register('reportNumber', {
                  validate: (v) => v.trim().length > 0 || 'شماره گزارش الزامی است.',
                })}
              />
            </FormField>

            <FormField
              label="از تاریخ (شروع دوره)"
              required
              error={errors.periodStart?.message}
            >
              <Controller
                control={control}
                name="periodStart"
                rules={{ validate: (v) => v.trim().length > 0 || 'تاریخ شروع دوره الزامی است.' }}
                render={({ field }) => (
                  <ShamsiDatePicker
                    value={field.value}
                    onChange={field.onChange}
                    placeholder="1403/02/01"
                    required
                    inputClassName="!text-center"
                  />
                )}
              />
            </FormField>

            <FormField
              label="تا تاریخ (پایان دوره)"
              required
              error={errors.periodEnd?.message}
            >
              <Controller
                control={control}
                name="periodEnd"
                rules={{ validate: (v) => v.trim().length > 0 || 'تاریخ پایان دوره الزامی است.' }}
                render={({ field }) => (
                  <ShamsiDatePicker
                    value={field.value}
                    onChange={field.onChange}
                    placeholder="1403/02/31"
                    required
                    inputClassName="!text-center"
                  />
                )}
              />
            </FormField>
          </div>

          {/* KPI Dashboard inputs */}
          <div className="border border-stone-200 dark:border-slate-700 rounded-xl p-4 bg-stone-50/50 dark:bg-slate-800/40 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-200 dark:border-slate-700 pb-2.5">
              <span className="font-black text-xs text-stone-800 dark:text-white flex items-center gap-1.5">
                <TrendingUp size={16} className="text-amber-600" />
                ورود مقادیر شاخص‌های عملکردی کلیدی (HSE KPIs - استاندارد OSHA / ISO 45001):
              </span>
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={isFetchingKpis}
                loadingText="در حال دریافت..."
                leftIcon={<RefreshCw size={13} />}
                onClick={() => handleAutoFetchKpis(false)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                فراخوانی خودکار آمار از گزارشات روزانه، پرمیت‌ها و حوادث
              </Button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <FormField label="نفر-ساعت ایمن (بدون حادثه)" htmlFor="kpi-safeManHours">
                <Input
                  id="kpi-safeManHours"
                  type="number"
                  className="font-mono"
                  {...register('safeManHours', { valueAsNumber: true })}
                />
              </FormField>

              <FormField label="نرخ تکرار حادثه (LTIFR)" htmlFor="kpi-ltifr">
                <Input
                  id="kpi-ltifr"
                  type="number"
                  step="0.01"
                  className="font-mono"
                  {...register('ltifr', { valueAsNumber: true })}
                />
              </FormField>

              <FormField label="تعداد پرمیت‌های کار صادرشده" htmlFor="kpi-permits">
                <Input
                  id="kpi-permits"
                  type="number"
                  className="font-mono"
                  {...register('permitsIssued', { valueAsNumber: true })}
                />
              </FormField>

              <FormField label="تعداد جلسات آموزشی TBM" htmlFor="kpi-tbmCount">
                <Input
                  id="kpi-tbmCount"
                  type="number"
                  className="font-mono"
                  {...register('toolboxTalksCount', { valueAsNumber: true })}
                />
              </FormField>

              <FormField label="نفرات آموزش‌دیده در TBM" htmlFor="kpi-tbmAttendees">
                <Input
                  id="kpi-tbmAttendees"
                  type="number"
                  className="font-mono"
                  {...register('toolboxTalksAttendees', { valueAsNumber: true })}
                />
              </FormField>

              <FormField label="شبه‌حوادث ثبت‌شده (Near Miss)" htmlFor="kpi-nearMiss">
                <Input
                  id="kpi-nearMiss"
                  type="number"
                  className="font-mono"
                  {...register('nearMissCount', { valueAsNumber: true })}
                />
              </FormField>

              <FormField label="حوادث ناتوان‌کننده (LTI)" htmlFor="kpi-lti">
                <Input
                  id="kpi-lti"
                  type="number"
                  className="font-mono"
                  {...register('lostTimeIncidents', { valueAsNumber: true })}
                />
              </FormField>

              <FormField label="درصد انطباق PPE کارگران (%)" htmlFor="kpi-ppe">
                <Input
                  id="kpi-ppe"
                  type="number"
                  className="font-mono"
                  {...register('ppeComplianceRate', { valueAsNumber: true })}
                />
              </FormField>
            </div>
          </div>

          <FormField
            label="خلاصه وضعیت و اهم رویدادهای HSE در این دوره"
            htmlFor="rep-summary"
            required
            error={errors.summary?.message}
          >
            <Textarea
              id="rep-summary"
              rows={3}
              placeholder="شرح کلی از بازرسی‌ها، ممیزی‌ها، اقدامات اصلاحی و عملکرد پیمانکاران..."
              hasError={!!errors.summary}
              {...register('summary', {
                validate: (v) => v.trim().length > 0 || 'خلاصه عملکرد HSE دوره الزامی است.',
              })}
            />
          </FormField>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <FormField label="دستاوردهای برجسته دوره" htmlFor="rep-highlights">
              <Textarea
                id="rep-highlights"
                rows={2}
                placeholder="مثال: صفر بودن حوادث در بتن‌ریزی سنگین..."
                {...register('highlights')}
              />
            </FormField>

            <FormField label="چالش‌ها و ریسک‌های جاری" htmlFor="rep-challenges">
              <Textarea
                id="rep-challenges"
                rows={2}
                placeholder="مثال: نیاز به ارتقای داربست‌های مدولار..."
                {...register('challenges')}
              />
            </FormField>

            <FormField label="برنامه‌های آموزشی دوره آتی" htmlFor="rep-trainings">
              <Textarea
                id="rep-trainings"
                rows={2}
                placeholder="مثال: آموزش کار در ارتفاع برای پیمانکاران جدید..."
                {...register('plannedTrainings')}
              />
            </FormField>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-stone-200 dark:border-slate-800">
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
              variant="primary"
              isLoading={isSubmitting}
              loadingText="در حال ثبت..."
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {initialReport ? 'بروزرسانی گزارش دوره‌ای' : 'ثبت نهایی گزارش دوره‌ای'}
            </Button>
          </div>
        </form>
      </MotionFormContainer>
    </MotionModal>
  );
};
