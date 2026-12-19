import React, { useState, useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { X, ShieldCheck, Plus, Trash2 } from 'lucide-react';
import { HsePlan, HsePlanRiskItem, HseEmergencyScenario } from '../../types/hse';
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
  Textarea,
  MotionModal,
  MotionFormContainer,
  appToast,
} from '../ui';

interface HsePlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (plan: HsePlan) => void | Promise<void>;
  initialPlan?: HsePlan | null;
  projectId: string;
  currentUser: SystemUser | null;
}

interface HsePlanFormValues {
  planNumber: string;
  title: string;
  revision: string;
  revisionDate: string;
  policyStatement: string;
  scope: string;
  emergencyAssemblyPoint: string;
  emergencyPhone: string;
  hospitalSupport: string;
}

export const HsePlanModal: React.FC<HsePlanModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialPlan,
  projectId,
  currentUser,
}) => {
  const [riskMatrix, setRiskMatrix] = useState<HsePlanRiskItem[]>([]);
  const [emergencyScenarios, setEmergencyScenarios] = useState<HseEmergencyScenario[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<HsePlanFormValues>({
    mode: 'onSubmit',
    defaultValues: {
      planNumber: '',
      title: '',
      revision: '1.0',
      revisionDate: getTodayShamsi(),
      policyStatement: '',
      scope: '',
      emergencyAssemblyPoint: 'میدان ورودی شماره ۱ کارگاه',
      emergencyPhone: '021-88997766',
      hospitalSupport: 'بیمارستان شهید فیاض‌بخش (فاصله ۱۰ دقیقه)',
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    const today = getTodayShamsi();
    if (initialPlan) {
      reset({
        planNumber: initialPlan.planNumber,
        title: initialPlan.title,
        revision: initialPlan.revision,
        revisionDate: toEnglishDigits(initialPlan.revisionDate || today),
        policyStatement: initialPlan.policyStatement,
        scope: initialPlan.scope || '',
        emergencyAssemblyPoint:
          initialPlan.emergencyAssemblyPoint || 'میدان ورودی شماره ۱ کارگاه',
        emergencyPhone: initialPlan.emergencyPhone || '021-88997766',
        hospitalSupport: initialPlan.hospitalSupport || 'بیمارستان پشتیبان',
      });
      setRiskMatrix(initialPlan.riskMatrix || []);
      setEmergencyScenarios(initialPlan.emergencyScenarios || []);
    } else {
      reset({
        revision: '1.0',
        revisionDate: today,
        planNumber: `HSE-PLAN-${Date.now().toString().slice(-4)}`,
        title: 'برنامه جامع مدیریت بهداشت، ایمنی و محیط زیست پروژه',
        policyStatement:
          'تعهد به صیانت کامل از نیروی انسانی، حذف کامل حوادث ناتوان‌کننده (Zero LTI)، پیشگیری از هرگونه آلودگی آب و خاک و انطباق ۱۰۰ درصدی با الزامات قانونی وزارت کار و استانداردهای ISO 45001 و ISO 14001.',
        scope:
          'کلیه کارگاه‌ها، انبارها، جبهه‌های کاری خطوط انتقال، سازه‌های بتنی و ماشین‌آلات سنگین پروژه.',
        emergencyAssemblyPoint: 'میدان ورودی شماره ۱ کارگاه',
        emergencyPhone: '021-88997766',
        hospitalSupport: 'بیمارستان شهید فیاض‌بخش (فاصله ۱۰ دقیقه)',
      });
      setRiskMatrix([
        {
          id: 'rm_1',
          activity: 'کار در ارتفاع و اجرای داربست‌بندی',
          hazard: 'سقوط افراد یا سقوط اشیاء و ابزارآلات',
          initialRisk: 'بحرانی (Critical)',
          controlMeasure:
            'استفاده از هارنس فول‌بادی، نصب توری ایمنی (Safety Net) و مهاربندی صددرصد لوله‌های داربست',
          residualRisk: 'کم‌خطر (Low)',
        },
        {
          id: 'rm_2',
          activity: 'گودبرداری عمیق و کانال‌کنی خطوط انتقال',
          hazard: 'ریزش دیواره گود و مدفون شدن کارگران',
          initialRisk: 'بسیار بالا (High)',
          controlMeasure:
            'اجرای سازه نگهبان، شیب‌بندی استاندارد (Shoring) و پایش مستمر دیواره‌ها',
          residualRisk: 'متوسط (Medium)',
        },
        {
          id: 'rm_3',
          activity: 'جوشکاری و برشکاری در نزدیکی مخازن سوخت',
          hazard: 'اشتعال گازها، آتش‌سوزی و انفجار',
          initialRisk: 'بحرانی (Critical)',
          controlMeasure:
            'اخذ پرمیت گرم، حضور دائمی دیده‌بان آتش، ایزولاسیون کامل و تست گاز مستمر LEL',
          residualRisk: 'کم‌خطر (Low)',
        },
      ]);
      setEmergencyScenarios([
        {
          id: 'sc_1',
          scenarioName: 'آتش‌سوزی و انفجار در مخازن سوخت و روغن',
          responseProcedure:
            'قطع فوری جریان سوخت و برق، تخلیه نفرات، استقرار اکیپ اطفای حریق کارگاه با پودر خشک و فوم، تماس همزمان با ۱۲۵',
          assemblyPoint: 'نقطه تجمع شماره ۱ (جنب درب شرقی کارگاه)',
        },
        {
          id: 'sc_2',
          scenarioName: 'سقوط کارگر از ارتفاع و آسیب نخاعی',
          responseProcedure:
            'عدم تکان دادن مصدوم، تثبیت گردن با کولار، حضور پزشک بهیار کارگاه و اعزام با آمبولانس اختصاصی به بیمارستان',
          assemblyPoint: 'بهداری مرکزی کارگاه',
        },
      ]);
    }
  }, [initialPlan, isOpen, reset]);

  const handleAddRiskItem = () => {
    setRiskMatrix((prev) => [
      ...prev,
      {
        id: `rm_${Date.now()}`,
        activity: '',
        hazard: '',
        initialRisk: 'بسیار بالا (High)',
        controlMeasure: '',
        residualRisk: 'کم‌خطر (Low)',
      },
    ]);
  };

  const handleRemoveRiskItem = (id: string) => {
    setRiskMatrix((prev) => prev.filter((r) => r.id !== id));
  };

  const handleUpdateRiskItem = (
    id: string,
    field: keyof HsePlanRiskItem,
    val: string
  ) => {
    setRiskMatrix((prev) =>
      prev.map((r) => (r.id === id ? { ...r, [field]: val } : r))
    );
  };

  const onSubmitForm = async (values: HsePlanFormValues) => {
    setIsSaving(true);
    try {
      const actorOrgId = currentUser?.orgId || 'org-contractor';
      const actorOrg = SystemAdminService.getOrganization(actorOrgId);
      const actorLabel = currentUser
        ? formatUserDisplayFormal(currentUser, actorOrg)
        : 'مسئول ایمنی کارگاه';
      const existingHistory = Array.isArray(initialPlan?.workflowHistory)
        ? initialPlan.workflowHistory
        : [];

      const planData: HsePlan = {
        ...(initialPlan || {}),
        id: initialPlan ? initialPlan.id : `plan_${Date.now()}`,
        projectId,
        planNumber: values.planNumber.trim(),
        title: values.title.trim(),
        revision: values.revision.trim() || '1.0',
        revisionDate: toEnglishDigits(values.revisionDate || getTodayShamsi()),
        policyStatement: values.policyStatement.trim(),
        scope: values.scope.trim(),
        emergencyAssemblyPoint: values.emergencyAssemblyPoint,
        emergencyPhone: values.emergencyPhone,
        hospitalSupport: values.hospitalSupport,
        riskMatrix,
        emergencyScenarios,
        module: 'hse',
        workflowStatus: initialPlan
          ? initialPlan.workflowStatus
          : WorkflowStatus.DRAFT,
        createdById: initialPlan
          ? initialPlan.createdById
          : currentUser?.id || 'admin',
        creatorName: initialPlan?.creatorName || actorLabel,
        ownerOrgId: initialPlan?.ownerOrgId || actorOrgId,
        currentOrgId: initialPlan?.currentOrgId || actorOrgId,
        workflowHistory: initialPlan
          ? [
              ...existingHistory,
              {
                id: Math.random().toString(36).slice(2, 11),
                timestamp: Date.now(),
                action: 'EDIT' as any,
                toStatus: initialPlan.workflowStatus,
                actorUserId: currentUser?.id || 'admin',
                actorName: actorLabel,
                actorOrgId,
                comment: 'ویرایش سند برنامه جامع HSE Plan',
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
                comment: 'ایجاد پیش‌نویس برنامه جامع HSE Plan',
              },
            ],
      };

      await Promise.resolve(onSave(planData));
      appToast.success(
        initialPlan
          ? 'سند برنامه جامع HSE Plan با موفقیت بروزرسانی شد.'
          : 'سند برنامه جامع HSE Plan با موفقیت ثبت شد.'
      );
    } catch (err: any) {
      appToast.error(err?.message || 'خطا در ذخیره سند HSE Plan.');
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
      maxWidthClass="max-w-4xl"
      className="max-h-[92vh] flex flex-col overflow-hidden text-zinc-900 dark:text-zinc-50"
    >
      {/* Header */}
      <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0 bg-zinc-50/60 dark:bg-zinc-900/50">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <ShieldCheck size={20} />
          </div>
          <div>
            <h3 className="font-semibold text-sm md:text-base text-zinc-900 dark:text-zinc-50">
              {initialPlan
                ? 'ویرایش سند برنامه جامع HSE پروژه'
                : 'تدوین و ثبت برنامه جامع مدیریت HSE (HSE Plan)'}
            </h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              برنامه راهبردی بر مبنای استانداردهای بین‌المللی ISO 45001 و OHSAS 18001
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
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <FormField
                label="عنوان سند HSE Plan"
                htmlFor="plan-title"
                required
                error={errors.title?.message}
                className="md:col-span-5"
              >
                <Input
                  id="plan-title"
                  type="text"
                  placeholder="عنوان برنامه جامع ایمنی و بهداشت پروژه"
                  hasError={Boolean(errors.title)}
                  {...register('title', {
                    required: 'عنوان سند HSE Plan الزامی است.',
                  })}
                />
              </FormField>

              <FormField
                label="شماره سند"
                htmlFor="plan-number"
                required
                error={errors.planNumber?.message}
                className="md:col-span-3"
              >
                <Input
                  id="plan-number"
                  type="text"
                  placeholder="HSE-PLAN-1001"
                  hasError={Boolean(errors.planNumber)}
                  {...register('planNumber', {
                    required: 'شماره سند الزامی است.',
                  })}
                />
              </FormField>

              <FormField
                label="ویرایش (Revision)"
                htmlFor="plan-rev"
                className="md:col-span-2"
              >
                <Input
                  id="plan-rev"
                  type="text"
                  placeholder="1.0"
                  {...register('revision')}
                />
              </FormField>

              <FormField
                label="تاریخ بازنگری / تدوین"
                htmlFor="plan-date"
                className="md:col-span-2"
              >
                <Controller
                  control={control}
                  name="revisionDate"
                  render={({ field }) => (
                    <ShamsiDatePicker
                      value={field.value}
                      onChange={field.onChange}
                      placeholder="1403/02/15"
                      inputClassName="!h-9 !px-2 !bg-white dark:!bg-zinc-900 !border-zinc-200 dark:!border-zinc-800 !rounded-lg !text-xs !font-medium !text-zinc-900 dark:!text-zinc-50 !text-center"
                    />
                  )}
                />
              </FormField>
            </div>

            <FormField
              label="خط‌مشی و بیانیه رسمی HSE سازمان و پروژه (Policy Statement)"
              htmlFor="plan-policy"
              required
              error={errors.policyStatement?.message}
            >
              <Textarea
                id="plan-policy"
                rows={3}
                placeholder="بیانیه تعهد مدیریت به ایمنی، بهداشت و حفاظت از محیط زیست..."
                hasError={Boolean(errors.policyStatement)}
                {...register('policyStatement', {
                  required: 'خط‌مشی و بیانیه رسمی HSE الزامی است.',
                  minLength: {
                    value: 10,
                    message: 'خط‌مشی باید حداقل ۱۰ کاراکتر باشد.',
                  },
                })}
              />
            </FormField>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <FormField
                label="محل نقطه تجمع اضطراری (Assembly Point)"
                htmlFor="plan-assembly"
              >
                <Input
                  id="plan-assembly"
                  type="text"
                  placeholder="محل امن تجمع پرسنل در شرایط اضطراری"
                  {...register('emergencyAssemblyPoint')}
                />
              </FormField>
              <FormField label="تلفن بحران و امداد کارگاه" htmlFor="plan-phone">
                <Input
                  id="plan-phone"
                  type="text"
                  dir="ltr"
                  placeholder="021-88997766"
                  className="font-mono text-left"
                  {...register('emergencyPhone')}
                />
              </FormField>
              <FormField
                label="بیمارستان و مرکز درمانی پشتیبان"
                htmlFor="plan-hospital"
              >
                <Input
                  id="plan-hospital"
                  type="text"
                  placeholder="نام بیمارستان و فاصله زمانی"
                  {...register('hospitalSupport')}
                />
              </FormField>
            </div>

            {/* Risk Matrix Table */}
            <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 bg-zinc-50/60 dark:bg-zinc-900/40 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-xs text-zinc-900 dark:text-zinc-100">
                  ماتریس شناسایی خطرات و ارزیابی ریسک فعالیت‌های کلیدی (Risk Assessment Matrix)
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleAddRiskItem}
                  leftIcon={<Plus size={14} />}
                  className="text-amber-600 dark:text-amber-400 hover:text-amber-700"
                >
                  افزودن فعالیت و ارزیابی
                </Button>
              </div>

              <div className="space-y-2.5 max-h-56 overflow-y-auto custom-scrollbar pr-0.5">
                {riskMatrix.map((rm, idx) => (
                  <div
                    key={rm.id || idx}
                    className="p-3 bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        فعالیت شماره {idx + 1}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => handleRemoveRiskItem(rm.id)}
                        className="h-7 w-7 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        title="حذف ردیف"
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                      <div className="md:col-span-3">
                        <Input
                          type="text"
                          value={rm.activity}
                          onChange={(e) =>
                            handleUpdateRiskItem(rm.id, 'activity', e.target.value)
                          }
                          placeholder="نام فعالیت اجرایی..."
                          className="h-8 text-[11.5px]"
                        />
                      </div>
                      <div className="md:col-span-3">
                        <Input
                          type="text"
                          value={rm.hazard}
                          onChange={(e) =>
                            handleUpdateRiskItem(rm.id, 'hazard', e.target.value)
                          }
                          placeholder="خطرات احتمالی..."
                          className="h-8 text-[11.5px]"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <Input
                          type="text"
                          value={rm.initialRisk}
                          onChange={(e) =>
                            handleUpdateRiskItem(rm.id, 'initialRisk', e.target.value)
                          }
                          placeholder="ریسک اولیه..."
                          className="h-8 text-[11.5px] text-rose-600 dark:text-rose-400"
                        />
                      </div>
                      <div className="md:col-span-3">
                        <Input
                          type="text"
                          value={rm.controlMeasure}
                          onChange={(e) =>
                            handleUpdateRiskItem(
                              rm.id,
                              'controlMeasure',
                              e.target.value
                            )
                          }
                          placeholder="اقدامات کنترلی و پیشگیرانه..."
                          className="h-8 text-[11.5px]"
                        />
                      </div>
                      <div className="md:col-span-1">
                        <Input
                          type="text"
                          value={rm.residualRisk}
                          onChange={(e) =>
                            handleUpdateRiskItem(rm.id, 'residualRisk', e.target.value)
                          }
                          placeholder="باقی‌مانده"
                          className="h-8 text-[11.5px] text-emerald-600 dark:text-emerald-400"
                        />
                      </div>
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
                variant="primary"
                isLoading={isSaving}
                loadingText="در حال ثبت سند..."
              >
                {initialPlan ? 'بروزرسانی سند HSE Plan' : 'ثبت رسمی سند HSE Plan'}
              </Button>
            </div>
          </form>
        </MotionFormContainer>
      </div>
    </MotionModal>
  );
};
