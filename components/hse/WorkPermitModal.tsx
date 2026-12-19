import React, { useState, useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import {
  X,
  ShieldAlert,
  CheckCircle2,
  Settings,
  ListChecks,
  Check,
  Plus,
} from 'lucide-react';
import {
  WorkPermit,
  WorkPermitType,
  WorkPermitChecklistItem,
  CustomPermitType,
} from '../../types/hse';
import { HseService } from '../../services/hseService';
import { WorkflowStatus } from '../../types';
import { SystemUser } from '../../systemAdminTypes';
import { SystemAdminService } from '../../services/systemAdminService';
import { formatUserDisplayFormal } from '../../src/utils/userFormatter';
import { PermitTypesManagerModal } from './PermitTypesManagerModal';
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

interface WorkPermitModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (permit: WorkPermit) => void | Promise<void>;
  initialPermit?: WorkPermit | null;
  projectId: string;
  currentUser: SystemUser | null;
}

interface WorkPermitFormValues {
  permitType: WorkPermitType;
  permitNumber: string;
  location: string;
  description: string;
  permitDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  contractorSubcontractor: string;
  workerCount: number;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  gasTestPerformed: boolean;
  oxygenLevel: number;
  flammableGas: number;
  carbonMonoxide: number;
  hydrogenSulfide: number;
  isolationRequired: boolean;
  fireWatchRequired: boolean;
  emergencyEvacuationPlan: boolean;
  wbsCode: string;
  wbsTitle: string;
  linkedMachineName: string;
  operatorCertVerified: boolean;
  validityStatus: 'ACTIVE' | 'EXPIRED' | 'SUSPENDED' | 'SUSPENDED_SWO' | 'CLOSED';
}

export const WorkPermitModal: React.FC<WorkPermitModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialPermit,
  projectId,
  currentUser,
}) => {
  const [permitTypeList, setPermitTypeList] = useState<CustomPermitType[]>([]);
  const [isManagerModalOpen, setIsManagerModalOpen] = useState(false);
  const [checklists, setChecklists] = useState<WorkPermitChecklistItem[]>([]);
  const [requiredPpe, setRequiredPpe] = useState<string[]>([
    'کلاه ایمنی استاندارد',
    'کفش ایمنی پنجه فولادی',
    'عینک ایمنی و شیلد محافظ',
    'دستکش چرمی نسوز',
  ]);
  const [wbsActivities, setWbsActivities] = useState<
    Array<{ code: string; title: string }>
  >([]);
  const [isSaving, setIsSaving] = useState(false);

  const availablePpeOptions = [
    'کلاه ایمنی استاندارد',
    'کفش ایمنی پنجه فولادی',
    'عینک ایمنی و شیلد محافظ',
    'دستکش چرمی نسوز',
    'کمربند ایمنی و هارنس کامل (Full Body)',
    'ماسک تنفسی با فیلتر گاز و ذرات',
    'گوشی و ایرماف صداگیر',
    'جلیقه شبرنگ ایمنی',
    'لباس ضد اسید و مواد شیمیایی',
  ];

  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<WorkPermitFormValues>({
    mode: 'onSubmit',
    defaultValues: {
      permitType: 'HOT_WORK',
      permitNumber: '',
      location: '',
      description: '',
      permitDate: getTodayShamsi(),
      endDate: getTodayShamsi(),
      startTime: '08:00',
      endTime: '17:00',
      contractorSubcontractor: '',
      workerCount: 4,
      riskLevel: 'HIGH',
      gasTestPerformed: false,
      oxygenLevel: 20.9,
      flammableGas: 0,
      carbonMonoxide: 0,
      hydrogenSulfide: 0,
      isolationRequired: true,
      fireWatchRequired: true,
      emergencyEvacuationPlan: true,
      wbsCode: '',
      wbsTitle: '',
      linkedMachineName: '',
      operatorCertVerified: true,
      validityStatus: 'ACTIVE',
    },
  });

  const permitType = watch('permitType');
  const gasTestPerformed = watch('gasTestPerformed');

  const reloadPermitTypes = () => {
    const types = HseService.getPermitTypes();
    setPermitTypeList(types);
  };

  useEffect(() => {
    if (isOpen) {
      reloadPermitTypes();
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
    }
  }, [isOpen, projectId]);

  useEffect(() => {
    if (!isOpen) return;
    const today = getTodayShamsi();
    if (initialPermit) {
      reset({
        permitType: initialPermit.permitType,
        permitNumber: initialPermit.permitNumber,
        location: initialPermit.location,
        description: initialPermit.description,
        permitDate: toEnglishDigits(
          initialPermit.permitDate || initialPermit.startDate || today
        ),
        endDate: toEnglishDigits(initialPermit.endDate || ''),
        startTime: initialPermit.startTime || '08:00',
        endTime: initialPermit.endTime || '17:00',
        contractorSubcontractor: initialPermit.contractorSubcontractor || '',
        workerCount: initialPermit.workerCount || initialPermit.workersCount || 4,
        riskLevel: initialPermit.riskLevel || 'HIGH',
        wbsCode: initialPermit.wbsCode || '',
        wbsTitle: initialPermit.wbsTitle || '',
        linkedMachineName: initialPermit.linkedMachineName || '',
        operatorCertVerified: initialPermit.operatorCertVerified ?? true,
        validityStatus: initialPermit.validityStatus || 'ACTIVE',
        gasTestPerformed: Boolean(initialPermit.gasTest?.performed),
        oxygenLevel: initialPermit.gasTest?.oxygenLevel ?? 20.9,
        flammableGas: initialPermit.gasTest?.flammableGas ?? 0,
        carbonMonoxide: initialPermit.gasTest?.carbonMonoxide ?? 0,
        hydrogenSulfide: initialPermit.gasTest?.hydrogenSulfide ?? 0,
        isolationRequired: Boolean(initialPermit.isolationRequired),
        fireWatchRequired: Boolean(initialPermit.fireWatchRequired),
        emergencyEvacuationPlan: Boolean(initialPermit.emergencyEvacuationPlan),
      });
      setChecklists(initialPermit.checklists || []);
      setRequiredPpe(initialPermit.requiredPpe || initialPermit.ppeRequired || []);
    } else {
      reset({
        permitType: 'HOT_WORK',
        permitDate: today,
        endDate: today,
        permitNumber: `PTW-${Date.now().toString().slice(-4)}`,
        location: '',
        description: '',
        startTime: '08:00',
        endTime: '17:00',
        contractorSubcontractor: '',
        workerCount: 4,
        riskLevel: 'HIGH',
        wbsCode: '',
        wbsTitle: '',
        linkedMachineName: '',
        operatorCertVerified: true,
        validityStatus: 'ACTIVE',
        gasTestPerformed: false,
        oxygenLevel: 20.9,
        flammableGas: 0,
        carbonMonoxide: 0,
        hydrogenSulfide: 0,
        isolationRequired: true,
        fireWatchRequired: true,
        emergencyEvacuationPlan: true,
      });
      setRequiredPpe([
        'کلاه ایمنی استاندارد',
        'کفش ایمنی پنجه فولادی',
        'عینک ایمنی و شیلد محافظ',
        'دستکش چرمی نسوز',
      ]);
      const defaultChecklists =
        HseService.getDefaultChecklistForPermitType('HOT_WORK');
      setChecklists(defaultChecklists);
    }
  }, [initialPermit, isOpen, reset]);

  const handlePermitTypeChange = (newType: WorkPermitType) => {
    setValue('permitType', newType);
    if (!initialPermit) {
      const defaultChecklists =
        HseService.getDefaultChecklistForPermitType(newType);
      setChecklists(defaultChecklists);

      const typeDef = permitTypeList.find((t) => t.code === newType);
      if (typeDef) {
        if (typeDef.requiresGasTest) setValue('gasTestPerformed', true);
        if (typeDef.requiresFireWatch) setValue('fireWatchRequired', true);
        if (typeDef.requiresIsolation) setValue('isolationRequired', true);
        if (typeDef.defaultPpe && typeDef.defaultPpe.length > 0) {
          setRequiredPpe(typeDef.defaultPpe);
        }
      } else {
        if (newType === 'CONFINED_SPACE' || newType === 'HOT_WORK') {
          setValue('gasTestPerformed', true);
        }
        if (newType === 'HOT_WORK') {
          setValue('fireWatchRequired', true);
        }
      }
    }
  };

  const handleChecklistChange = (id: string, status: 'YES' | 'NO' | 'N_A') => {
    setChecklists((prev) =>
      prev.map((c) => (c.id === id ? { ...c, status } : c))
    );
  };

  const togglePpe = (ppe: string) => {
    setRequiredPpe((prev) =>
      prev.includes(ppe) ? prev.filter((p) => p !== ppe) : [...prev, ppe]
    );
  };

  const onSubmitForm = async (values: WorkPermitFormValues) => {
    setIsSaving(true);
    try {
      const matchedWbs = wbsActivities.find((w) => w.code === values.wbsCode);
      const actorOrgId = currentUser?.orgId || 'org-contractor';
      const actorOrg = SystemAdminService.getOrganization(actorOrgId);
      const actorLabel = currentUser
        ? formatUserDisplayFormal(currentUser, actorOrg)
        : 'مسئول ایمنی کارگاه';

      const existingHistory = Array.isArray(initialPermit?.workflowHistory)
        ? initialPermit.workflowHistory
        : [];

      const permitData: WorkPermit = {
        ...(initialPermit || {}),
        id: initialPermit ? initialPermit.id : `ptw_${Date.now()}`,
        projectId,
        permitNumber: values.permitNumber.trim(),
        permitType: values.permitType,
        location: values.location.trim(),
        description: values.description.trim(),
        permitDate: toEnglishDigits(values.permitDate || getTodayShamsi()),
        startDate: toEnglishDigits(values.permitDate || getTodayShamsi()),
        endDate: values.endDate ? toEnglishDigits(values.endDate) : undefined,
        startTime: values.startTime,
        endTime: values.endTime,
        contractorSubcontractor: values.contractorSubcontractor,
        workerCount: Number(values.workerCount) || 1,
        workersCount: Number(values.workerCount) || 1,
        riskLevel: values.riskLevel,
        wbsCode: values.wbsCode || undefined,
        wbsTitle: matchedWbs?.title || values.wbsTitle || undefined,
        linkedMachineName: values.linkedMachineName || undefined,
        operatorCertVerified: values.operatorCertVerified,
        validityStatus: values.validityStatus,
        checklists,
        gasTest: {
          performed: values.gasTestPerformed,
          oxygenLevel: Number(values.oxygenLevel) || 20.9,
          flammableGas: Number(values.flammableGas) || 0,
          carbonMonoxide: Number(values.carbonMonoxide) || 0,
          hydrogenSulfide: Number(values.hydrogenSulfide) || 0,
          testedAt: values.startTime || '08:00',
          testerName: actorLabel,
        },
        requiredPpe,
        ppeRequired: requiredPpe,
        isolationRequired: values.isolationRequired,
        fireWatchRequired: values.fireWatchRequired,
        emergencyEvacuationPlan: values.emergencyEvacuationPlan,
        module: 'hse',
        workflowStatus: initialPermit
          ? initialPermit.workflowStatus
          : WorkflowStatus.DRAFT,
        createdById: initialPermit
          ? initialPermit.createdById
          : currentUser?.id || 'admin',
        creatorName: initialPermit?.creatorName || actorLabel,
        ownerOrgId: initialPermit?.ownerOrgId || actorOrgId,
        currentOrgId: initialPermit?.currentOrgId || actorOrgId,
        workflowHistory: initialPermit
          ? [
              ...existingHistory,
              {
                id: Math.random().toString(36).slice(2, 11),
                timestamp: Date.now(),
                action: 'EDIT' as any,
                toStatus: initialPermit.workflowStatus,
                actorUserId: currentUser?.id || 'admin',
                actorName: actorLabel,
                actorOrgId,
                comment: 'ویرایش مشخصات مجوز کار ایمن (PTW)',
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
                comment: 'ایجاد پیش‌نویس مجوز کار ایمن (HSE PTW)',
              },
            ],
      };

      await Promise.resolve(onSave(permitData));
      appToast.success(
        initialPermit
          ? 'مجوز کار ایمن (PTW) با موفقیت بروزرسانی شد.'
          : 'مجوز کار ایمن (PTW) با موفقیت ثبت شد.'
      );
    } catch (err: any) {
      appToast.error(err?.message || 'خطا در ذخیره مجوز کار.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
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
            <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <ShieldAlert size={20} />
            </div>
            <div>
              <h3 className="font-semibold text-sm md:text-base text-zinc-900 dark:text-zinc-50">
                {initialPermit
                  ? 'ویرایش مجوز کار ایمن (Work Permit)'
                  : 'صدور مجوز کار ایمن جدید (PTW)'}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                فرم استاندارد و چک‌لیست اقدامات کنترلی پیشگیرانه HSE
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
              {/* Top Form Fields */}
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="ptw-type"
                      className="text-xs font-semibold text-zinc-700 dark:text-zinc-300"
                    >
                      نوع پرمیت ایمنی
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsManagerModalOpen(true)}
                      className="text-[10.5px] text-amber-700 dark:text-amber-400 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <ListChecks size={12} />
                      چک‌لیست‌ها
                    </button>
                  </div>
                  <Select
                    id="ptw-type"
                    value={permitType}
                    onChange={(e) =>
                      handlePermitTypeChange(e.target.value as WorkPermitType)
                    }
                  >
                    {permitTypeList.map((typeItem) => (
                      <option key={typeItem.code} value={typeItem.code}>
                        {typeItem.label}
                      </option>
                    ))}
                  </Select>
                </div>

                <FormField
                  label="شماره مجوز (PTW No)"
                  htmlFor="ptw-number"
                  required
                  error={errors.permitNumber?.message}
                >
                  <Input
                    id="ptw-number"
                    type="text"
                    placeholder="PTW-1001"
                    hasError={Boolean(errors.permitNumber)}
                    {...register('permitNumber', {
                      required: 'شماره مجوز کار الزامی است.',
                    })}
                  />
                </FormField>

                <FormField label="تاریخ شروع مجوز" htmlFor="ptw-start-date">
                  <Controller
                    control={control}
                    name="permitDate"
                    render={({ field }) => (
                      <ShamsiDatePicker
                        value={field.value}
                        onChange={field.onChange}
                        placeholder="1404/01/01"
                        inputClassName="!h-9 !px-2 !bg-white dark:!bg-zinc-900 !border-zinc-200 dark:!border-zinc-800 !rounded-lg !text-xs !font-medium !text-zinc-900 dark:!text-zinc-50 !text-center"
                      />
                    )}
                  />
                </FormField>

                <FormField label="تاریخ پایان اعتبار" htmlFor="ptw-end-date">
                  <Controller
                    control={control}
                    name="endDate"
                    render={({ field }) => (
                      <ShamsiDatePicker
                        value={field.value}
                        onChange={field.onChange}
                        placeholder="1404/01/01"
                        inputClassName="!h-9 !px-2 !bg-white dark:!bg-zinc-900 !border-zinc-200 dark:!border-zinc-800 !rounded-lg !text-xs !font-medium !text-zinc-900 dark:!text-zinc-50 !text-center"
                      />
                    )}
                  />
                </FormField>

                <FormField label="سطح ریسک" htmlFor="ptw-risk">
                  <Select id="ptw-risk" {...register('riskLevel')}>
                    <option value="LOW">کم‌خطر (Low)</option>
                    <option value="MEDIUM">متوسط (Medium)</option>
                    <option value="HIGH">پرخطر و بحرانی (High)</option>
                    <option value="CRITICAL">بسیار پرخطر (Critical)</option>
                  </Select>
                </FormField>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
                <FormField
                  label="محل دقیق عملیات / زون"
                  htmlFor="ptw-location"
                  required
                  error={errors.location?.message}
                >
                  <Input
                    id="ptw-location"
                    type="text"
                    placeholder="مثال: مخزن هوایی، ایستگاه پمپاژ"
                    hasError={Boolean(errors.location)}
                    {...register('location', {
                      required: 'موقعیت دقیق عملیات الزامی است.',
                    })}
                  />
                </FormField>

                <FormField label="پیمانکار / مجری کار" htmlFor="ptw-contractor">
                  <Input
                    id="ptw-contractor"
                    type="text"
                    placeholder="مثال: شرکت پیمانکاری ساختمانی"
                    {...register('contractorSubcontractor')}
                  />
                </FormField>

                <FormField label="تعداد نفرات کارگری" htmlFor="ptw-workers">
                  <Input
                    id="ptw-workers"
                    type="number"
                    min={1}
                    {...register('workerCount', { valueAsNumber: true })}
                  />
                </FormField>

                <FormField label="ساعت مجاز کارکرد">
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="text"
                      placeholder="08:00"
                      className="text-center font-mono px-2"
                      {...register('startTime')}
                    />
                    <span className="text-xs text-zinc-500">تا</span>
                    <Input
                      type="text"
                      placeholder="17:00"
                      className="text-center font-mono px-2"
                      {...register('endTime')}
                    />
                  </div>
                </FormField>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5 p-4 bg-amber-50/40 dark:bg-amber-950/20 rounded-xl border border-amber-200/70 dark:border-amber-800/50">
                <FormField
                  label="بسته کاری / فعالیت مرتبط در برنامه زمان‌بندی (WBS Gate)"
                  htmlFor="ptw-wbs"
                  className="md:col-span-2"
                >
                  <Select id="ptw-wbs" {...register('wbsCode')}>
                    <option value="">
                      -- انتخاب فعالیت WBS مرتبط (جهت آزادسازی گیت ۳۰ روزه) --
                    </option>
                    {wbsActivities.map((w) => (
                      <option key={w.code} value={w.code}>
                        [{w.code}] {w.title}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField
                  label="دستگاه / ماشین‌آلات پرخطر مرتبط"
                  htmlFor="ptw-machine"
                >
                  <Input
                    id="ptw-machine"
                    type="text"
                    placeholder="مثال: تاورکرین ۱، جرثقیل ۲۵ تن"
                    {...register('linkedMachineName')}
                  />
                </FormField>

                <FormField label="وضعیت اعتبار پرمیت" htmlFor="ptw-validity">
                  <Select id="ptw-validity" {...register('validityStatus')}>
                    <option value="ACTIVE">فعال و معتبر (Active)</option>
                    <option value="SUSPENDED">معلق / متوقف (Suspended)</option>
                    <option value="EXPIRED">منقضی شده (Expired)</option>
                    <option value="CLOSED">بسته شده پس از اتمام کار (Closed)</option>
                  </Select>
                </FormField>

                <div className="md:col-span-4 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      {...register('operatorCertVerified')}
                      className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 accent-emerald-600"
                    />
                    <span className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                      گواهی سلامت فنی شخص ثالث ماشین‌آلات (Third-Party Certificate) و کارت مهارت/طب کار اپراتور بررسی و تایید شد (الزام مبحث ۱۲ و ماده ۹۲ قانون کار)
                    </span>
                  </label>
                </div>
              </div>

              <FormField
                label="شرح دقیق فرآیند کاری و تجهیزات مورد استفاده"
                htmlFor="ptw-desc"
                required
                error={errors.description?.message}
              >
                <Textarea
                  id="ptw-desc"
                  rows={3}
                  placeholder="مثال: برشکاری لوله‌های فولادی قطر ۸۰۰ با دستگاه هوابرش در ارتفاع ۴ متری با رعایت مهاربندی کامل..."
                  hasError={Boolean(errors.description)}
                  {...register('description', {
                    required: 'شرح دقیق فرآیند کاری الزامی است.',
                    minLength: {
                      value: 5,
                      message: 'لطفاً شرح کامل‌تری (حداقل ۵ کاراکتر) وارد نمایید.',
                    },
                  })}
                />
              </FormField>

              {/* CHECKLIST ITEMS SECTION */}
              <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 bg-zinc-50/60 dark:bg-zinc-900/40 space-y-3">
                <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
                  <span className="font-semibold text-xs text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                    <CheckCircle2 size={15} className="text-emerald-600" />
                    چک‌لیست تخصصی اقدامات ایمنی و کنترل ریسک (
                    {HseService.getPermitTypeLabel(permitType)})
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsManagerModalOpen(true)}
                    leftIcon={<Settings size={12} />}
                    className="h-7 text-[11px] text-amber-700 dark:text-amber-400"
                  >
                    مدیریت بندهای چک‌لیست
                  </Button>
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto custom-scrollbar pr-0.5">
                  {checklists.map((chk, idx) => (
                    <div
                      key={chk.id || idx}
                      className="p-2.5 bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 flex-1">
                        <span className="w-5 h-5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center text-[10px] font-semibold shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-medium text-zinc-800 dark:text-zinc-200 leading-snug">
                          {chk.question}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 self-end md:self-auto">
                        <button
                          type="button"
                          onClick={() => handleChecklistChange(chk.id, 'YES')}
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                            chk.status === 'YES'
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                          }`}
                        >
                          <span>رعایت شد</span>
                          <Check size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleChecklistChange(chk.id, 'NO')}
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                            chk.status === 'NO'
                              ? 'bg-rose-600 text-white shadow-2xs'
                              : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-rose-50 dark:hover:bg-rose-950/50'
                          }`}
                        >
                          <span>عدم رعایت</span>
                          <X size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleChecklistChange(chk.id, 'N_A')}
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold transition-colors cursor-pointer ${
                            chk.status === 'N_A'
                              ? 'bg-zinc-700 text-white shadow-2xs'
                              : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                          }`}
                        >
                          نامربوط (N/A)
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Gas Test & Additional Safety Controls */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* Gas Test Box */}
                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 bg-zinc-50/60 dark:bg-zinc-900/40 space-y-2.5">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      {...register('gasTestPerformed')}
                      className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer accent-amber-600"
                    />
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      نیاز به آزمایش سنجش گاز اتمسفر (Gas Test)
                    </span>
                  </label>

                  {gasTestPerformed && (
                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <FormField label="اکسیژن O2 (۱۹.۵-۲۳.۵%)">
                        <Input
                          type="number"
                          step="0.1"
                          className="h-8 font-mono text-xs"
                          {...register('oxygenLevel', { valueAsNumber: true })}
                        />
                      </FormField>
                      <FormField label="گازهای مشتعل LEL (زیر ۵%)">
                        <Input
                          type="number"
                          className="h-8 font-mono text-xs"
                          {...register('flammableGas', { valueAsNumber: true })}
                        />
                      </FormField>
                      <FormField label="مونوکسید کربن CO (ppm)">
                        <Input
                          type="number"
                          className="h-8 font-mono text-xs"
                          {...register('carbonMonoxide', { valueAsNumber: true })}
                        />
                      </FormField>
                      <FormField label="سولفید هیدروژن H2S (ppm)">
                        <Input
                          type="number"
                          className="h-8 font-mono text-xs"
                          {...register('hydrogenSulfide', { valueAsNumber: true })}
                        />
                      </FormField>
                    </div>
                  )}
                </div>

                {/* Special Controls Box */}
                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 bg-zinc-50/60 dark:bg-zinc-900/40 space-y-2">
                  <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 block">
                    کنترل‌های ایمنی خاص
                  </span>
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        {...register('isolationRequired')}
                        className="w-3.5 h-3.5 rounded text-amber-600 focus:ring-amber-500 accent-amber-600"
                      />
                      <span className="text-[11.5px] font-medium text-zinc-700 dark:text-zinc-300">
                        قفل‌گذاری و برچسب‌زنی ایمنی (LOTO / ایزولاسیون انرژی)
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        {...register('fireWatchRequired')}
                        className="w-3.5 h-3.5 rounded text-amber-600 focus:ring-amber-500 accent-amber-600"
                      />
                      <span className="text-[11.5px] font-medium text-zinc-700 dark:text-zinc-300">
                        حضور دیده‌بان آتش (Fire Watch) و کپسول آماده
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        {...register('emergencyEvacuationPlan')}
                        className="w-3.5 h-3.5 rounded text-amber-600 focus:ring-amber-500 accent-amber-600"
                      />
                      <span className="text-[11.5px] font-medium text-zinc-700 dark:text-zinc-300">
                        تفهیم برنامه خروج اضطراری و نقطه تجمع به نفرات
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              {/* PPE Selection Chips */}
              <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 bg-zinc-50/60 dark:bg-zinc-900/40 space-y-2.5">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 block">
                  تجهیزات حفاظت فردی (PPE) الزامی برای این مجوز
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {availablePpeOptions.map((ppe) => {
                    const isSelected = requiredPpe.includes(ppe);
                    return (
                      <button
                        key={ppe}
                        type="button"
                        onClick={() => togglePpe(ppe)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 border ${
                          isSelected
                            ? 'bg-zinc-900 text-zinc-50 border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-2xs'
                            : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {isSelected ? <Check size={12} /> : <Plus size={12} />}
                        <span>{ppe}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Footer Actions */}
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
                  loadingText="در حال ثبت مجوز..."
                >
                  {initialPermit ? 'بروزرسانی مجوز کار' : 'ثبت اولیه پرمیت کار'}
                </Button>
              </div>
            </form>
          </MotionFormContainer>
        </div>
      </MotionModal>

      <PermitTypesManagerModal
        isOpen={isManagerModalOpen}
        onClose={() => {
          setIsManagerModalOpen(false);
          reloadPermitTypes();
        }}
        onSelectPermitType={(code) =>
          handlePermitTypeChange(code as WorkPermitType)
        }
      />
    </>
  );
};
