import React, { useState, useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { X, AlertTriangle, Plus, Trash2 } from 'lucide-react';
import {
  IncidentReport,
  IncidentType,
  INCIDENT_TYPE_LABELS,
  CorrectiveActionItem,
} from '../../types/hse';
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

interface IncidentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (incident: IncidentReport) => void | Promise<void>;
  initialIncident?: IncidentReport | null;
  projectId: string;
  currentUser: SystemUser | null;
}

interface IncidentFormValues {
  incidentNumber: string;
  incidentType: IncidentType;
  title: string;
  description: string;
  location: string;
  incidentDate: string;
  incidentTime: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  lostWorkDays: number;
  hasInjured: boolean;
  personnelId: string;
  injuredName: string;
  injuredRole: string;
  injuredCompany: string;
  injuryType: string;
  bodyPart: string;
  medicalTreatmentRequired: boolean;
  hospitalName: string;
  wbsCode: string;
  stoppageHours: number;
  stopWorkOrderIssued: boolean;
  socialSecurityReported48h: boolean;
  socialSecurityReportCode: string;
  immediateCauses: string;
  rootCauses: string;
}

export const IncidentModal: React.FC<IncidentModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialIncident,
  projectId,
  currentUser,
}) => {
  const [wbsActivities, setWbsActivities] = useState<Array<{ code: string; title: string }>>([]);
  const [hrPersonnelList, setHrPersonnelList] = useState<
    Array<{ id: string; fullName: string; role: string; company?: string }>
  >([]);
  const [correctiveActions, setCorrectiveActions] = useState<CorrectiveActionItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<IncidentFormValues>({
    mode: 'onSubmit',
    defaultValues: {
      incidentNumber: '',
      incidentType: 'NEAR_MISS',
      title: '',
      description: '',
      location: '',
      incidentDate: getTodayShamsi(),
      incidentTime: '10:30',
      severity: 'MEDIUM',
      lostWorkDays: 0,
      hasInjured: false,
      personnelId: '',
      injuredName: '',
      injuredRole: '',
      injuredCompany: '',
      injuryType: '',
      bodyPart: '',
      medicalTreatmentRequired: false,
      hospitalName: '',
      wbsCode: '',
      stoppageHours: 0,
      stopWorkOrderIssued: false,
      socialSecurityReported48h: false,
      socialSecurityReportCode: '',
      immediateCauses: '',
      rootCauses: '',
    },
  });

  const hasInjured = watch('hasInjured');
  const socialSecurityReported48h = watch('socialSecurityReported48h');
  const incidentDateVal = watch('incidentDate');

  useEffect(() => {
    if (isOpen) {
      try {
        const rawActs = localStorage.getItem('hamyar_planning_activities');
        const allActs = rawActs ? JSON.parse(rawActs) : [];
        const projActs = Array.isArray(allActs)
          ? allActs
              .filter((a: any) => String(a.projectId || '1') === String(projectId))
              .map((a: any) => ({
                code: String(a.code || a.cbsNodeId || ''),
                title: String(a.title || ''),
              }))
              .filter((a: any) => a.code)
          : [];
        setWbsActivities(projActs);
      } catch {
        setWbsActivities([]);
      }

      try {
        const rawPers =
          localStorage.getItem('hamyar_hr_personnel') ||
          localStorage.getItem('hamyar_personnel');
        const allPers = rawPers ? JSON.parse(rawPers) : [];
        const projPers = Array.isArray(allPers)
          ? allPers
              .filter((p: any) => !p.projectId || String(p.projectId) === String(projectId))
              .map((p: any) => ({
                id: String(p.id),
                fullName: String(
                  p.fullName || p.name || `${p.firstName || ''} ${p.lastName || ''}`
                ).trim(),
                role: String(p.role || p.jobTitle || p.position || 'پرسنل اجرایی'),
                company: String(p.contractorName || p.department || 'پیمانکار اصلی'),
              }))
              .filter((p: any) => p.fullName)
          : [];
        setHrPersonnelList(projPers);
      } catch {
        setHrPersonnelList([]);
      }
    }
  }, [isOpen, projectId]);

  useEffect(() => {
    if (!isOpen) return;
    const today = getTodayShamsi();
    if (initialIncident) {
      const imm = initialIncident.immediateCauses;
      const rc = initialIncident.rootCauses;
      reset({
        incidentNumber: initialIncident.incidentNumber,
        incidentType: initialIncident.incidentType,
        title: initialIncident.title,
        description: initialIncident.description,
        location: initialIncident.location || initialIncident.exactLocation || '',
        incidentDate: toEnglishDigits(
          initialIncident.incidentDate || initialIncident.date || today
        ),
        incidentTime: initialIncident.incidentTime || initialIncident.time || '10:30',
        severity: initialIncident.severity,
        lostWorkDays: initialIncident.lostWorkDays || 0,
        wbsCode: initialIncident.wbsCode || '',
        stoppageHours: initialIncident.stoppageHours || 0,
        stopWorkOrderIssued: initialIncident.stopWorkOrderIssued || false,
        socialSecurityReported48h: initialIncident.socialSecurityReported48h || false,
        socialSecurityReportCode: initialIncident.socialSecurityReportCode || '',
        personnelId:
          initialIncident.personnelId || initialIncident.injuredPerson?.personnelId || '',
        hasInjured: Boolean(initialIncident.injuredPerson),
        injuredName: initialIncident.injuredPerson?.fullName || '',
        injuredRole: initialIncident.injuredPerson?.jobRole || '',
        injuredCompany: initialIncident.injuredPerson?.contractor || '',
        injuryType: initialIncident.injuredPerson?.injuryType || '',
        bodyPart: initialIncident.injuredPerson?.bodyPart || '',
        medicalTreatmentRequired: initialIncident.medicalTreatmentRequired || false,
        hospitalName: initialIncident.hospitalName || '',
        immediateCauses: Array.isArray(imm) ? imm.join('\n') : imm || '',
        rootCauses: Array.isArray(rc) ? rc.join('\n') : rc || '',
      });
      setCorrectiveActions(initialIncident.correctiveActions || []);
    } else {
      reset({
        incidentType: 'NEAR_MISS',
        severity: 'MEDIUM',
        incidentDate: today,
        incidentTime: '10:30',
        incidentNumber: `INC-${Date.now().toString().slice(-4)}`,
        title: '',
        description: '',
        location: '',
        lostWorkDays: 0,
        wbsCode: '',
        stoppageHours: 0,
        stopWorkOrderIssued: false,
        socialSecurityReported48h: false,
        socialSecurityReportCode: '',
        hasInjured: false,
        personnelId: '',
        injuredName: '',
        injuredRole: '',
        injuredCompany: '',
        injuryType: '',
        bodyPart: '',
        medicalTreatmentRequired: false,
        hospitalName: '',
        immediateCauses: '',
        rootCauses: '',
      });
      setCorrectiveActions([
        {
          id: `capa_1`,
          action: 'برگزاری کارگاه بازآموزی ایمنی (TBM) برای کلیه پرسنل کارگاه',
          responsiblePerson: 'مسئول HSE پیمانکار',
          targetDate: today,
          status: 'PENDING',
        },
      ]);
    }
  }, [initialIncident, isOpen, reset]);

  const handleAddCapa = () => {
    setCorrectiveActions((prev) => [
      ...prev,
      {
        id: `capa_${Date.now()}`,
        action: '',
        responsiblePerson: '',
        targetDate: incidentDateVal || getTodayShamsi(),
        status: 'PENDING',
      },
    ]);
  };

  const handleRemoveCapa = (id: string) => {
    setCorrectiveActions((prev) => prev.filter((c) => c.id !== id));
  };

  const handleUpdateCapa = (
    id: string,
    field: keyof CorrectiveActionItem,
    val: string
  ) => {
    setCorrectiveActions((prev) =>
      prev.map((c) => (c.id === id ? { ...c, [field]: val } : c))
    );
  };

  const handleSelectHrPerson = (selId: string) => {
    setValue('personnelId', selId);
    const found = hrPersonnelList.find((p) => p.id === selId);
    if (found) {
      setValue('injuredName', found.fullName);
      setValue('injuredRole', found.role);
      setValue('injuredCompany', found.company || 'پیمانکار اصلی');
    }
  };

  const onSubmitForm = async (values: IncidentFormValues) => {
    setIsSaving(true);
    try {
      const matchedWbs = wbsActivities.find((w) => w.code === values.wbsCode);
      const actorOrgId = currentUser?.orgId || 'org-contractor';
      const actorOrg = SystemAdminService.getOrganization(actorOrgId);
      const actorLabel = currentUser
        ? formatUserDisplayFormal(currentUser, actorOrg)
        : 'مسئول ایمنی کارگاه';
      const existingHistory = Array.isArray(initialIncident?.workflowHistory)
        ? initialIncident.workflowHistory
        : [];

      const data: IncidentReport = {
        ...(initialIncident || {}),
        id: initialIncident ? initialIncident.id : `inc_${Date.now()}`,
        projectId,
        incidentNumber: values.incidentNumber.trim(),
        incidentType: values.incidentType,
        title: values.title.trim(),
        description: values.description.trim(),
        location: values.location.trim(),
        incidentDate: toEnglishDigits(values.incidentDate || getTodayShamsi()),
        date: toEnglishDigits(values.incidentDate || getTodayShamsi()),
        incidentTime: values.incidentTime,
        time: values.incidentTime,
        severity: values.severity,
        lostWorkDays: Number(values.lostWorkDays) || 0,
        wbsCode: values.wbsCode || undefined,
        wbsTitle: matchedWbs?.title || undefined,
        stoppageHours: Number(values.stoppageHours) || 0,
        stopWorkOrderIssued: values.stopWorkOrderIssued,
        socialSecurityReported48h: values.socialSecurityReported48h,
        socialSecurityReportCode: values.socialSecurityReportCode || undefined,
        personnelId: values.personnelId || undefined,
        injuredPerson: values.hasInjured
          ? {
              personnelId: values.personnelId || undefined,
              fullName: values.injuredName,
              jobRole: values.injuredRole,
              contractor: values.injuredCompany,
              injuryType: values.injuryType,
              bodyPart: values.bodyPart,
            }
          : undefined,
        medicalTreatmentRequired: values.medicalTreatmentRequired,
        hospitalName: values.hospitalName,
        reportedBy: initialIncident?.reportedBy || actorLabel,
        immediateCauses: values.immediateCauses,
        rootCauses: values.rootCauses,
        correctiveActions,
        module: 'hse',
        workflowStatus: initialIncident
          ? initialIncident.workflowStatus
          : WorkflowStatus.DRAFT,
        createdById: initialIncident
          ? initialIncident.createdById
          : currentUser?.id || 'admin',
        creatorName: initialIncident?.creatorName || actorLabel,
        ownerOrgId: initialIncident?.ownerOrgId || actorOrgId,
        currentOrgId: initialIncident?.currentOrgId || actorOrgId,
        workflowHistory: initialIncident
          ? [
              ...existingHistory,
              {
                id: Math.random().toString(36).slice(2, 11),
                timestamp: Date.now(),
                action: 'EDIT' as any,
                toStatus: initialIncident.workflowStatus,
                actorUserId: currentUser?.id || 'admin',
                actorName: actorLabel,
                actorOrgId,
                comment: 'ویرایش مشخصات گزارش حادثه / RCA',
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
                comment: 'ایجاد پیش‌نویس گزارش حادثه HSE',
              },
            ],
      };

      await Promise.resolve(onSave(data));
      appToast.success(
        initialIncident
          ? 'گزارش حادثه با موفقیت بروزرسانی شد.'
          : 'گزارش حادثه با موفقیت ثبت شد.'
      );
    } catch (err: any) {
      appToast.error(err?.message || 'خطا در ذخیره گزارش حادثه.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <MotionModal
      isOpen={isOpen}
      onClose={() => {
        if (!isSaving) onClose();
      }}
      overlayClassName="z-[160]"
      maxWidthClass="max-w-3xl"
      className="max-h-[92vh] flex flex-col overflow-hidden text-zinc-900 dark:text-zinc-50"
    >
      {/* Header */}
      <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0 bg-zinc-50/60 dark:bg-zinc-900/50">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <AlertTriangle size={20} />
          </div>
          <div>
            <h3 className="font-semibold text-sm md:text-base text-zinc-900 dark:text-zinc-50">
              {initialIncident
                ? 'ویرایش گزارش رویداد / حادثه'
                : 'ثبت گزارش حادثه و شبه‌حادثه (Incident Report)'}
            </h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              ثبت، تحلیل ریشه‌ای (RCA) و اقدامات اصلاحی پیشگیرانه (CAPA)
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          disabled={isSaving}
          className="h-8 w-8"
          title="بستن"
        >
          <X size={18} />
        </Button>
      </div>

      {/* Body */}
      <div className="p-6 overflow-y-auto custom-scrollbar">
        <MotionFormContainer>
          <form
            noValidate
            onSubmit={handleSubmit(onSubmitForm, () => {
              appToast.error('لطفاً فیلدهای الزامی مشخص‌شده را تکمیل نمایید.');
            })}
            className="space-y-5"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <FormField label="نوع رویداد (Classification)" htmlFor="inc-type" required>
                <Select id="inc-type" {...register('incidentType')}>
                  {Object.entries(INCIDENT_TYPE_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField
                label="شماره گزارش"
                htmlFor="inc-number"
                required
                error={errors.incidentNumber?.message}
              >
                <Input
                  id="inc-number"
                  type="text"
                  placeholder="مثال: INC-1042"
                  hasError={Boolean(errors.incidentNumber)}
                  {...register('incidentNumber', {
                    required: 'شماره گزارش الزامی است.',
                    validate: (v) => v.trim().length > 0 || 'شماره گزارش نمی‌تواند خالی باشد.',
                  })}
                />
              </FormField>

              <FormField label="شدت حادثه (Severity)" htmlFor="inc-severity" required>
                <Select id="inc-severity" {...register('severity')}>
                  <option value="LOW">خفیف (Low)</option>
                  <option value="MEDIUM">متوسط (Medium)</option>
                  <option value="HIGH">بالا / شدید (High)</option>
                  <option value="CRITICAL">بحرانی / فوت یا آسیب دائمی (Critical)</option>
                </Select>
              </FormField>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <FormField
                label="عنوان خلاصه رویداد"
                htmlFor="inc-title"
                required
                error={errors.title?.message}
                className="md:col-span-2"
              >
                <Input
                  id="inc-title"
                  type="text"
                  placeholder="مثال: لغزش جرثقیل متحرک در حین باربرداری تیرهای بتنی"
                  hasError={Boolean(errors.title)}
                  {...register('title', {
                    required: 'عنوان خلاصه رویداد الزامی است.',
                    minLength: {
                      value: 3,
                      message: 'عنوان رویداد باید حداقل ۳ کاراکتر باشد.',
                    },
                  })}
                />
              </FormField>

              <FormField
                label="محل وقوع"
                htmlFor="inc-location"
                required
                error={errors.location?.message}
              >
                <Input
                  id="inc-location"
                  type="text"
                  placeholder="مثال: کارگاه ساختمانی، زون غربی"
                  hasError={Boolean(errors.location)}
                  {...register('location', {
                    required: 'محل وقوع حادثه الزامی است.',
                  })}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <FormField label="تاریخ رویداد" htmlFor="inc-date">
                <Controller
                  control={control}
                  name="incidentDate"
                  render={({ field }) => (
                    <ShamsiDatePicker
                      value={field.value}
                      onChange={field.onChange}
                      placeholder="1403/02/10"
                      inputClassName="!h-9 !px-3 !bg-white dark:!bg-zinc-900 !border-zinc-200 dark:!border-zinc-800 !rounded-lg !text-xs !font-medium !text-zinc-900 dark:!text-zinc-50 !text-center"
                    />
                  )}
                />
              </FormField>

              <FormField label="ساعت وقوع" htmlFor="inc-time">
                <Input
                  id="inc-time"
                  type="text"
                  placeholder="10:30"
                  {...register('incidentTime')}
                />
              </FormField>

              <FormField label="روزهای کاری تلف شده (LTI Days)" htmlFor="inc-lti">
                <Input
                  id="inc-lti"
                  type="number"
                  min={0}
                  {...register('lostWorkDays', { valueAsNumber: true })}
                />
              </FormField>
            </div>

            <FormField
              label="شرح کامل نحوه وقوع رویداد"
              htmlFor="inc-desc"
              required
              error={errors.description?.message}
            >
              <Textarea
                id="inc-desc"
                rows={3}
                placeholder="شرح دقیق ماوقع، تجهیزات درگیر، شرایط محیطی..."
                hasError={Boolean(errors.description)}
                {...register('description', {
                  required: 'شرح کامل نحوه وقوع رویداد الزامی است.',
                  minLength: {
                    value: 5,
                    message: 'لطفاً شرح کامل‌تری (حداقل ۵ کاراکتر) وارد نمایید.',
                  },
                })}
              />
            </FormField>

            {/* Statutory & Schedule Impact Box */}
            <div className="border border-amber-200/80 dark:border-amber-800/50 rounded-xl p-4 bg-amber-50/40 dark:bg-amber-950/20 space-y-3.5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <FormField
                  label="فعالیت WBS مرتبط در برنامه زمان‌بندی"
                  htmlFor="inc-wbs"
                  className="md:col-span-2"
                >
                  <Select id="inc-wbs" {...register('wbsCode')}>
                    <option value="">-- انتخاب فعالیت WBS درگیر در حادثه --</option>
                    {wbsActivities.map((w) => (
                      <option key={w.code} value={w.code}>
                        [{w.code}] {w.title}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField label="ساعات توقف تحمیلی جبهه کاری" htmlFor="inc-stoppage">
                  <Input
                    id="inc-stoppage"
                    type="number"
                    min={0}
                    className="font-mono"
                    {...register('stoppageHours', { valueAsNumber: true })}
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <label className="flex items-center gap-2 cursor-pointer p-2.5 rounded-lg bg-white/90 dark:bg-zinc-900/80 border border-rose-200 dark:border-rose-900/50">
                  <input
                    type="checkbox"
                    {...register('stopWorkOrderIssued')}
                    className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 accent-rose-600"
                  />
                  <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                    صدور دستور توقف کار (SWO) طبق ماده ۲۱ پیمان و مسدودسازی فعالیت در گانت
                  </span>
                </label>

                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-white/90 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800">
                  <label className="flex items-center gap-2 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      {...register('socialSecurityReported48h')}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 accent-indigo-600"
                    />
                    <span className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                      ارسال گزارش ۴۸ ساعته ماده ۶۵ تامین اجتماعی
                    </span>
                  </label>
                  {socialSecurityReported48h && (
                    <Input
                      type="text"
                      placeholder="کد رهگیری سامانه..."
                      className="h-8 font-mono text-[11px]"
                      {...register('socialSecurityReportCode')}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Injured Person Info Box */}
            <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 bg-zinc-50/60 dark:bg-zinc-900/40 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    {...register('hasInjured')}
                    className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 accent-rose-600"
                  />
                  <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    حادثه دارای مصدوم انسانی بوده است (ثبت مشخصات مصدوم و اتصال به منابع انسانی)
                  </span>
                </label>

                {hasInjured && hrPersonnelList.length > 0 && (
                  <Select
                    value={watch('personnelId')}
                    onChange={(e) => handleSelectHrPerson(e.target.value)}
                    className="sm:w-64 h-8 text-[11px]"
                  >
                    <option value="">-- انتخاب از لیست پرسنل کارگاه (HR) --</option>
                    {hrPersonnelList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.role})
                      </option>
                    ))}
                  </Select>
                )}
              </div>

              {hasInjured && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                  <FormField label="نام و نام خانوادگی مصدوم" htmlFor="inc-inj-name">
                    <Input
                      id="inc-inj-name"
                      type="text"
                      placeholder="نام کامل فرد مصدوم"
                      {...register('injuredName')}
                    />
                  </FormField>
                  <FormField label="سمت / شغل" htmlFor="inc-inj-role">
                    <Input
                      id="inc-inj-role"
                      type="text"
                      placeholder="مثال: آرماتوربند / اپراتور"
                      {...register('injuredRole')}
                    />
                  </FormField>
                  <FormField label="پیمانکار مربوطه" htmlFor="inc-inj-company">
                    <Input
                      id="inc-inj-company"
                      type="text"
                      placeholder="نام شرکت یا پیمانکار جزء"
                      {...register('injuredCompany')}
                    />
                  </FormField>
                  <FormField label="نوع جراحت" htmlFor="inc-inj-type">
                    <Input
                      id="inc-inj-type"
                      type="text"
                      placeholder="مثال: کوفتگی، شکستگی، سوختگی سطحی"
                      {...register('injuryType')}
                    />
                  </FormField>
                  <FormField label="عضو آسیب‌دیده" htmlFor="inc-inj-body">
                    <Input
                      id="inc-inj-body"
                      type="text"
                      placeholder="مثال: مچ دست راست، پا"
                      {...register('bodyPart')}
                    />
                  </FormField>
                  <FormField label="مرکز درمانی / بیمارستان" htmlFor="inc-inj-hosp">
                    <Input
                      id="inc-inj-hosp"
                      type="text"
                      placeholder="مثال: بهداری کارگاه / بیمارستان امام"
                      {...register('hospitalName')}
                    />
                  </FormField>
                </div>
              )}
            </div>

            {/* Root Cause Analysis (RCA) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField
                label="علل مستقیم و بی‌واسطه (Immediate Causes)"
                htmlFor="inc-imm-causes"
              >
                <Textarea
                  id="inc-imm-causes"
                  rows={2}
                  placeholder="اعمال یا شرایط ناایمن مستقیم..."
                  {...register('immediateCauses')}
                />
              </FormField>
              <FormField
                label="علل ریشه‌ای و بنیادین (Root Causes - RCA)"
                htmlFor="inc-root-causes"
              >
                <Textarea
                  id="inc-root-causes"
                  rows={2}
                  placeholder="نقص در آموزش، ضعف در روش اجرایی، فقدان پایش نظارتی..."
                  {...register('rootCauses')}
                />
              </FormField>
            </div>

            {/* Corrective Actions Table (CAPA) */}
            <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 bg-zinc-50/60 dark:bg-zinc-900/40 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-xs text-zinc-900 dark:text-zinc-100">
                  اقدامات اصلاحی و پیشگیرانه مصوب (CAPA Action Items)
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleAddCapa}
                  leftIcon={<Plus size={14} />}
                  className="text-amber-600 dark:text-amber-400 hover:text-amber-700"
                >
                  افزودن اقدام
                </Button>
              </div>

              <div className="space-y-2 max-h-44 overflow-y-auto custom-scrollbar pr-0.5">
                {correctiveActions.map((capa, idx) => (
                  <div
                    key={capa.id || idx}
                    className="p-2.5 bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800 grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
                  >
                    <div className="md:col-span-4">
                      <Input
                        type="text"
                        value={capa.action}
                        onChange={(e) =>
                          handleUpdateCapa(capa.id, 'action', e.target.value)
                        }
                        placeholder="شرح اقدام اصلاحی..."
                        className="h-8 text-[11.5px]"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <Input
                        type="text"
                        value={capa.responsiblePerson}
                        onChange={(e) =>
                          handleUpdateCapa(
                            capa.id,
                            'responsiblePerson',
                            e.target.value
                          )
                        }
                        placeholder="مسئول اقدام..."
                        className="h-8 text-[11.5px]"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <ShamsiDatePicker
                        value={capa.targetDate}
                        onChange={(val) =>
                          handleUpdateCapa(capa.id, 'targetDate', val)
                        }
                        placeholder="مهلت اقدام"
                        inputClassName="!h-8 !px-2 !bg-white dark:!bg-zinc-900 !border-zinc-200 dark:!border-zinc-800 !rounded-lg !font-medium !text-[11px] !text-center"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <Select
                        value={capa.status}
                        onChange={(e) =>
                          handleUpdateCapa(capa.id, 'status', e.target.value)
                        }
                        className="h-8 text-[11px] px-2"
                      >
                        <option value="PENDING">در انتظار</option>
                        <option value="IN_PROGRESS">در حال انجام</option>
                        <option value="COMPLETED">تکمیل شده</option>
                      </Select>
                    </div>
                    <div className="md:col-span-1 flex justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => handleRemoveCapa(capa.id)}
                        className="h-8 w-8 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        title="حذف اقدام"
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-zinc-200 dark:border-zinc-800">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={isSaving}
              >
                انصراف
              </Button>
              <Button
                type="submit"
                variant="destructive"
                isLoading={isSaving}
                loadingText="در حال ثبت گزارش..."
              >
                {initialIncident ? 'بروزرسانی گزارش حادثه' : 'ثبت نهایی گزارش حادثه'}
              </Button>
            </div>
          </form>
        </MotionFormContainer>
      </div>
    </MotionModal>
  );
};
