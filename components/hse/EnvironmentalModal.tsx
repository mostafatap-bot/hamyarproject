import React, { useState, useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { X, Trees } from 'lucide-react';
import {
  EnvironmentalReport,
  EnvironmentalAspect,
  ENVIRONMENTAL_ASPECT_LABELS,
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

interface EnvironmentalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (report: EnvironmentalReport) => void | Promise<void>;
  initialReport?: EnvironmentalReport | null;
  projectId: string;
  currentUser: SystemUser | null;
}

interface EnvironmentalFormValues {
  reportNumber: string;
  aspect: EnvironmentalAspect;
  title: string;
  location: string;
  reportDate: string;
  inspectorName: string;
  complianceStatus: 'COMPLIANT' | 'NON_COMPLIANT' | 'OBSERVATION';
  observations: string;
  recommendedActions: string;
  hazardousWasteTons: number;
  generalWasteTons: number;
  recycledPercentage: number;
  dustSuppressionSprays: number;
  dripTraysCount: number;
  averageDecibels: number;
}

export const EnvironmentalModal: React.FC<EnvironmentalModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialReport,
  projectId,
  currentUser,
}) => {
  const [isSaving, setIsSaving] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<EnvironmentalFormValues>({
    mode: 'onSubmit',
    defaultValues: {
      reportNumber: '',
      aspect: 'WASTE_MANAGEMENT',
      title: '',
      location: '',
      reportDate: getTodayShamsi(),
      inspectorName: '',
      complianceStatus: 'COMPLIANT',
      observations: '',
      recommendedActions: '',
      hazardousWasteTons: 0,
      generalWasteTons: 0,
      recycledPercentage: 0,
      dustSuppressionSprays: 0,
      dripTraysCount: 0,
      averageDecibels: 65,
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    const today = getTodayShamsi();
    if (initialReport) {
      reset({
        reportNumber: initialReport.reportNumber,
        aspect: initialReport.aspect,
        title: initialReport.title,
        location: initialReport.location,
        reportDate: toEnglishDigits(
          initialReport.reportDate || initialReport.date || today
        ),
        inspectorName: initialReport.inspectorName || '',
        complianceStatus: initialReport.complianceStatus || 'COMPLIANT',
        observations: initialReport.observations || '',
        recommendedActions: initialReport.recommendedActions || '',
        hazardousWasteTons: initialReport.wasteMetrics?.hazardousWasteTons ?? 0,
        generalWasteTons: initialReport.wasteMetrics?.generalWasteTons ?? 0,
        recycledPercentage: initialReport.wasteMetrics?.recycledPercentage ?? 0,
        dustSuppressionSprays:
          initialReport.airDustStats?.waterSprayingCount ?? 0,
        dripTraysCount: initialReport.spillStats?.dripTrayCount ?? 0,
        averageDecibels: initialReport.noiseStats?.dayNoiseDb ?? 65,
      });
    } else {
      reset({
        aspect: 'WASTE_MANAGEMENT',
        complianceStatus: 'COMPLIANT',
        reportDate: today,
        reportNumber: `ENV-${Date.now().toString().slice(-4)}`,
        title: '',
        location: '',
        inspectorName:
          currentUser?.fullName ||
          currentUser?.username ||
          'کارشناس محیط زیست کارگاه',
        observations: '',
        recommendedActions: '',
        hazardousWasteTons: 0,
        generalWasteTons: 0,
        recycledPercentage: 0,
        dustSuppressionSprays: 0,
        dripTraysCount: 0,
        averageDecibels: 65,
      });
    }
  }, [initialReport, isOpen, currentUser, reset]);

  const onSubmitForm = async (values: EnvironmentalFormValues) => {
    setIsSaving(true);
    try {
      const actorOrgId = currentUser?.orgId || 'org-contractor';
      const actorOrg = SystemAdminService.getOrganization(actorOrgId);
      const actorLabel = currentUser
        ? formatUserDisplayFormal(currentUser, actorOrg)
        : 'کارشناس محیط زیست کارگاه';
      const existingHistory = Array.isArray(initialReport?.workflowHistory)
        ? initialReport.workflowHistory
        : [];

      const noiseVal = Number(values.averageDecibels) || 0;
      const data: EnvironmentalReport = {
        ...(initialReport || {}),
        id: initialReport ? initialReport.id : `env_${Date.now()}`,
        projectId,
        reportNumber: values.reportNumber.trim(),
        aspect: values.aspect,
        title: values.title.trim(),
        location: values.location.trim(),
        reportDate: toEnglishDigits(values.reportDate || getTodayShamsi()),
        date: toEnglishDigits(values.reportDate || getTodayShamsi()),
        inspectorName: values.inspectorName.trim() || actorLabel,
        complianceStatus: values.complianceStatus,
        observations: values.observations.trim(),
        recommendedActions: values.recommendedActions.trim(),
        wasteMetrics: {
          hazardousWasteTons: Number(values.hazardousWasteTons) || 0,
          generalWasteTons: Number(values.generalWasteTons) || 0,
          recycledPercentage: Number(values.recycledPercentage) || 0,
        },
        airDustStats: {
          dustControlMethod:
            initialReport?.airDustStats?.dustControlMethod ||
            'آب‌پاشی و مهار گرد و غبار',
          waterSprayingCount: Number(values.dustSuppressionSprays) || 0,
          machineryEmissionTest:
            initialReport?.airDustStats?.machineryEmissionTest || 'PASSED',
          airQualityIndex: initialReport?.airDustStats?.airQualityIndex,
        },
        spillStats: {
          dripTrayCount: Number(values.dripTraysCount) || 0,
          fuelStorageInspected:
            initialReport?.spillStats?.fuelStorageInspected ?? true,
          spillKitsReady: initialReport?.spillStats?.spillKitsReady ?? true,
          spillsRecorded: initialReport?.spillStats?.spillsRecorded ?? 0,
        },
        noiseStats: {
          dayNoiseDb: noiseVal,
          nightNoiseDb:
            initialReport?.noiseStats?.nightNoiseDb ??
            Math.max(0, noiseVal - 8),
          standardLimitDb: initialReport?.noiseStats?.standardLimitDb ?? 85,
          complianceStatus: noiseVal > 85 ? 'EXCEEDED' : 'COMPLIANT',
        },
        module: 'hse',
        workflowStatus: initialReport
          ? initialReport.workflowStatus
          : WorkflowStatus.DRAFT,
        createdById: initialReport
          ? initialReport.createdById
          : currentUser?.id || 'admin',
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
                comment: 'ویرایش گزارش پایش زیست‌محیطی',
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
                comment: 'ایجاد پیش‌نویس گزارش پایش زیست‌محیطی (ISO 14001)',
              },
            ],
      };

      await Promise.resolve(onSave(data));
      appToast.success(
        initialReport
          ? 'گزارش پایش محیط زیست با موفقیت بروزرسانی شد.'
          : 'گزارش پایش محیط زیست با موفقیت ثبت شد.'
      );
    } catch (err: any) {
      appToast.error(err?.message || 'خطا در ثبت گزارش محیط زیست.');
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
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Trees size={20} />
          </div>
          <div>
            <h3 className="font-semibold text-sm md:text-base text-zinc-900 dark:text-zinc-50">
              {initialReport
                ? 'ویرایش گزارش پایش محیط زیست'
                : 'ثبت گزارش پایش و ارزیابی محیط زیست (ISO 14001)'}
            </h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              پایش آلاینده‌ها، مدیریت پسماند، کنترل گرد و غبار و حفاظت از منابع طبیعی کارگاه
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
              <FormField label="جنبه زیست‌محیطی (Aspect)" htmlFor="env-aspect" required>
                <Select id="env-aspect" {...register('aspect')}>
                  {Object.entries(ENVIRONMENTAL_ASPECT_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField
                label="شماره گزارش"
                htmlFor="env-number"
                required
                error={errors.reportNumber?.message}
              >
                <Input
                  id="env-number"
                  type="text"
                  placeholder="مثال: ENV-2041"
                  hasError={Boolean(errors.reportNumber)}
                  {...register('reportNumber', {
                    required: 'شماره گزارش الزامی است.',
                  })}
                />
              </FormField>

              <FormField label="وضعیت انطباق" htmlFor="env-status" required>
                <Select id="env-status" {...register('complianceStatus')}>
                  <option value="COMPLIANT">منطبق و رضایت‌بخش (Compliant)</option>
                  <option value="OBSERVATION">مشاهده و نیاز به بهبود (Observation)</option>
                  <option value="NON_COMPLIANT">عدم انطباق زیست‌محیطی (Non-Compliant)</option>
                </Select>
              </FormField>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <FormField
                label="عنوان بازرسی / پایش"
                htmlFor="env-title"
                required
                error={errors.title?.message}
                className="md:col-span-2"
              >
                <Input
                  id="env-title"
                  type="text"
                  placeholder="مثال: پایش آلاینده‌های هوا و آب‌پاشی محوطه سنگ‌شکن"
                  hasError={Boolean(errors.title)}
                  {...register('title', {
                    required: 'عنوان بازرسی / پایش الزامی است.',
                    minLength: {
                      value: 3,
                      message: 'عنوان باید حداقل ۳ کاراکتر باشد.',
                    },
                  })}
                />
              </FormField>

              <FormField
                label="محل کارگاهی"
                htmlFor="env-location"
                required
                error={errors.location?.message}
              >
                <Input
                  id="env-location"
                  type="text"
                  placeholder="مثال: تاسیسات سنگ‌شکن و دپوی خاک"
                  hasError={Boolean(errors.location)}
                  {...register('location', {
                    required: 'محل کارگاهی الزامی است.',
                  })}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField
                label="نام کارشناس / بازرس محیط زیست"
                htmlFor="env-inspector"
                required
                error={errors.inspectorName?.message}
              >
                <Input
                  id="env-inspector"
                  type="text"
                  placeholder="نام و نام خانوادگی بازرس"
                  hasError={Boolean(errors.inspectorName)}
                  {...register('inspectorName', {
                    required: 'نام بازرس الزامی است.',
                  })}
                />
              </FormField>

              <FormField label="تاریخ بازرسی" htmlFor="env-date">
                <Controller
                  control={control}
                  name="reportDate"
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
            </div>

            {/* Environmental Indicators Strip */}
            <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 bg-zinc-50/60 dark:bg-zinc-900/40 space-y-3">
              <span className="font-semibold text-xs text-zinc-900 dark:text-zinc-100 block">
                شاخص‌های کمی پایش زیست‌محیطی دوره
              </span>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3.5">
                <FormField label="پسماند خطرناک تولیدی (تن)" htmlFor="env-haz-waste">
                  <Input
                    id="env-haz-waste"
                    type="number"
                    step="0.05"
                    className="font-mono"
                    {...register('hazardousWasteTons', { valueAsNumber: true })}
                  />
                </FormField>
                <FormField label="پسماند عادی و ساختمانی (تن)" htmlFor="env-gen-waste">
                  <Input
                    id="env-gen-waste"
                    type="number"
                    step="0.1"
                    className="font-mono"
                    {...register('generalWasteTons', { valueAsNumber: true })}
                  />
                </FormField>
                <FormField label="درصد بازیافت پسماند (%)" htmlFor="env-recycled">
                  <Input
                    id="env-recycled"
                    type="number"
                    min={0}
                    max={100}
                    className="font-mono"
                    {...register('recycledPercentage', { valueAsNumber: true })}
                  />
                </FormField>
                <FormField label="تعداد نوبت آب‌پاشی خاک" htmlFor="env-sprays">
                  <Input
                    id="env-sprays"
                    type="number"
                    min={0}
                    className="font-mono"
                    {...register('dustSuppressionSprays', { valueAsNumber: true })}
                  />
                </FormField>
                <FormField label="تعداد سینی قطره‌گیر فعال" htmlFor="env-drip">
                  <Input
                    id="env-drip"
                    type="number"
                    min={0}
                    className="font-mono"
                    {...register('dripTraysCount', { valueAsNumber: true })}
                  />
                </FormField>
                <FormField label="تراز متوسط صوت محیطی (dB)" htmlFor="env-noise">
                  <Input
                    id="env-noise"
                    type="number"
                    min={0}
                    className="font-mono"
                    {...register('averageDecibels', { valueAsNumber: true })}
                  />
                </FormField>
              </div>
            </div>

            <FormField
              label="شرح دقیق مشاهدات میدانی و شرایط محیطی"
              htmlFor="env-obs"
              required
              error={errors.observations?.message}
            >
              <Textarea
                id="env-obs"
                rows={3}
                placeholder="شرح پایش پسماندها، نشت روغن یا سوخت، غلظت گرد و غبار، نحوه نگهداری مواد..."
                hasError={Boolean(errors.observations)}
                {...register('observations', {
                  required: 'شرح مشاهدات میدانی و زیست‌محیطی الزامی است.',
                  minLength: {
                    value: 5,
                    message: 'لطفاً شرح کامل‌تری (حداقل ۵ کاراکتر) وارد نمایید.',
                  },
                })}
              />
            </FormField>

            <FormField
              label="اقدامات اصلاحی و توصیه‌های زیست‌محیطی"
              htmlFor="env-rec"
            >
              <Textarea
                id="env-rec"
                rows={2}
                placeholder="دستورالعمل‌های اصلاحی لازم برای عوامل اجرایی..."
                {...register('recommendedActions')}
              />
            </FormField>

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
                variant="primary"
                isLoading={isSaving}
                loadingText="در حال ثبت گزارش..."
                className="bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white dark:bg-emerald-600 dark:hover:bg-emerald-500 dark:text-white dark:border-emerald-600"
              >
                {initialReport ? 'بروزرسانی گزارش محیط زیست' : 'ثبت نهایی گزارش محیط زیست'}
              </Button>
            </div>
          </form>
        </MotionFormContainer>
      </div>
    </MotionModal>
  );
};
