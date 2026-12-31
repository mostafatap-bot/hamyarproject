import * as XLSX from 'xlsx';
import {
  ContractChangeAuditRecord,
  ContractChangeRequest,
  ContractChangeRequestType,
  ContractDiffSection,
  ContractFieldDiff,
  ContractRevision,
  ContractWarranty,
  Project,
} from '../types';
import { SystemUser } from '../systemAdminTypes';
import { getTodayShamsi } from '../utils/dateUtils';
import { SystemAdminService } from './systemAdminService';
import { NotificationService } from './notificationService';
import { DatabaseBackupService } from './databaseBackupService';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  assembleOfficialReportParts,
  escapeHtml,
} from './officialReportTemplate';

export const CONTRACT_CHANGE_REQUESTS_KEY = 'hamyar_contract_change_requests';
export const CONTRACT_CHANGE_AUDITS_KEY = 'hamyar_contract_change_audits';

const SECTION_LABELS: Record<ContractDiffSection, string> = {
  BASIC_DATES: 'اطلاعات پایه و زمان‌بندی',
  STAKEHOLDERS: 'ارکان پیمان',
  FINANCIAL_DEDUCTIONS: 'مبالغ و کسورات قانونی',
  WARRANTIES: 'تضامین و بیمه‌نامه‌ها',
  REVISIONS: 'الحاقیه‌ها و تغییرات ماده ۲۹',
  WBS_ESTIMATE: 'ساختار شکست WBS و برآورد مالی',
};

const formatContractTypeLabel = (raw?: string): string => {
  switch (raw) {
    case 'LUMP_SUM':
      return 'سرجمع (مقطوع)';
    case 'COST_PLUS':
      return 'مدیریت پیمان';
    case 'CBS':
      return 'ساختار شکست هزینه (CBS)';
    case 'UNIT_PRICE':
    case 'فهرست بهایی':
      return 'فهرست بهایی';
    default:
      return raw || '—';
  }
};

const formatStatusLabel = (raw?: string): string => {
  switch (raw) {
    case 'ACTIVE':
      return 'جاری / در حال اجرا';
    case 'REGISTERED':
      return 'ثبت اولیه';
    case 'PENDING':
      return 'در انتظار / متوقف';
    case 'COMPLETED':
      return 'خاتمه‌یافته';
    case 'ARCHIVED':
      return 'بایگانی‌شده';
    default:
      return raw || '—';
  }
};

const formatWarrantyTypeFa = (raw?: string): string => {
  switch (raw) {
    case 'PERFORMANCE_BOND':
      return 'حسن انجام تعهدات';
    case 'ADVANCE_PAYMENT':
      return 'پیش‌پرداخت';
    case 'INSURANCE_CAR':
      return 'بیمه تمام‌خطر (CAR)';
    case 'THIRD_PARTY_INSURANCE':
      return 'بیمه مسئولیت مدنی';
    case 'BID_BOND':
      return 'شرکت در مناقصه';
    default:
      return 'استرداد کسورات';
  }
};

const formatMoney = (val: unknown, currency = 'ریال'): string => {
  const num = Number(val || 0);
  return `${Math.round(num).toLocaleString('fa-IR')} ${currency}`;
};

const formatPercent = (val: unknown): string => {
  if (val === undefined || val === null || val === '') return '—';
  return `${Number(val).toLocaleString('fa-IR')}٪`;
};

const normStr = (val: unknown): string => String(val ?? '').trim();

const formatNowTime = (): string => {
  try {
    return new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

export const getAuditEventTypeLabel = (eventType: ContractChangeAuditRecord['eventType']): string => {
  switch (eventType) {
    case 'CONTRACT_CREATED_PENDING':
      return 'ثبت قرارداد جدید (منتظر تأیید مدیر کل)';
    case 'CONTRACT_APPROVED':
      return 'تأیید نهایی و ابلاغ شروع پیمان';
    case 'CONTRACT_REJECTED':
      return 'رد و برگشت قرارداد جدید جهت اصلاح';
    case 'DIRECT_EDIT':
      return 'ویرایش مستقیم پیمان (مدیر کل)';
    case 'EDIT_REQUEST_SUBMITTED':
      return 'ارسال درخواست ویرایش پیمان';
    case 'EDIT_REQUEST_APPROVED':
      return 'تأیید و اعمال درخواست ویرایش پیمان';
    case 'EDIT_REQUEST_REJECTED':
      return 'رد درخواست ویرایش پیمان';
    case 'DIRECT_ARCHIVE':
      return 'بایگانی مستقیم پیمان (مدیر کل)';
    case 'DIRECT_RESTORE':
      return 'بازگردانی مستقیم از بایگانی (مدیر کل)';
    case 'ARCHIVE_REQUEST_APPROVED':
      return 'تأیید درخواست بایگانی پیمان';
    case 'ARCHIVE_REQUEST_REJECTED':
      return 'رد درخواست بایگانی پیمان';
    case 'RESTORE_REQUEST_APPROVED':
      return 'تأیید درخواست بازگردانی از بایگانی';
    case 'RESTORE_REQUEST_REJECTED':
      return 'رد درخواست بازگردانی از بایگانی';
    case 'HARD_DELETE':
      return 'حذف قطعی پیمان (با رمز مدیر کل)';
    case 'BACKUP_EXPORT':
      return 'تهیه پشتیبان قرارداد (با رمز مدیر کل)';
    case 'BACKUP_IMPORT':
      return 'بازیابی پشتیبان قرارداد (با رمز مدیر کل)';
    default:
      return eventType;
  }
};

export const ContractGovernanceService = {
  /**
   * Legacy contracts without `approvalStatus` are treated as already approved.
   */
  isProjectApproved: (project?: Project | null): boolean => {
    if (!project) return false;
    return project.approvalStatus !== 'PENDING_APPROVAL' && project.approvalStatus !== 'REJECTED';
  },

  /**
   * Computes exact structured field-level differences between two snapshots of a contract
   * across all 6 functional areas.
   */
  computeProjectDiff: (oldProj: Project, newProj: Project): ContractFieldDiff[] => {
    const diffs: ContractFieldDiff[] = [];
    let seq = 1;
    const oldCur = oldProj.currency || 'ریال';
    const newCur = newProj.currency || 'ریال';

    const pushDiff = (
      section: ContractDiffSection,
      fieldKey: string,
      fieldLabel: string,
      changeType: 'ADDED' | 'MODIFIED' | 'REMOVED',
      oldValue: string,
      newValue: string,
    ) => {
      diffs.push({
        id: `diff_${section}_${fieldKey}_${seq++}`,
        section,
        sectionLabel: SECTION_LABELS[section],
        fieldKey,
        fieldLabel,
        changeType,
        oldValue: oldValue || '—',
        newValue: newValue || '—',
      });
    };

    const compareScalar = (
      section: ContractDiffSection,
      fieldKey: string,
      fieldLabel: string,
      oldVal: unknown,
      newVal: unknown,
      formatter?: (v: unknown) => string,
    ) => {
      const a = normStr(oldVal);
      const b = normStr(newVal);
      if (a === b) return;
      const fmt = formatter || ((v: unknown) => normStr(v) || '—');
      pushDiff(section, fieldKey, fieldLabel, 'MODIFIED', fmt(oldVal), fmt(newVal));
    };

    const compareNumber = (
      section: ContractDiffSection,
      fieldKey: string,
      fieldLabel: string,
      oldVal: unknown,
      newVal: unknown,
      formatter?: (v: number, isNew: boolean) => string,
    ) => {
      const a = Number(oldVal ?? 0);
      const b = Number(newVal ?? 0);
      if (Math.abs(a - b) < 0.0001) return;
      const fmt = formatter || ((v: number) => v.toLocaleString('fa-IR'));
      pushDiff(section, fieldKey, fieldLabel, 'MODIFIED', fmt(a, false), fmt(b, true));
    };

    // 1. BASIC_DATES
    compareScalar('BASIC_DATES', 'title', 'عنوان قرارداد', oldProj.title, newProj.title);
    compareScalar('BASIC_DATES', 'contractNumber', 'شماره قرارداد', oldProj.contractNumber, newProj.contractNumber);
    compareScalar(
      'BASIC_DATES',
      'contractType',
      'الگوی قراردادی',
      oldProj.contractType,
      newProj.contractType,
      (v) => formatContractTypeLabel(String(v || '')),
    );
    compareScalar('BASIC_DATES', 'projectType', 'حوزه اجرایی پروژه', oldProj.projectType, newProj.projectType);
    compareScalar('BASIC_DATES', 'location', 'محل اجرای کارگاه', oldProj.location, newProj.location);
    compareScalar(
      'BASIC_DATES',
      'status',
      'وضعیت پیمان',
      oldProj.status,
      newProj.status,
      (v) => formatStatusLabel(String(v || '')),
    );
    compareScalar('BASIC_DATES', 'issueDate', 'تاریخ ابلاغ قرارداد', oldProj.issueDate, newProj.issueDate);
    compareScalar('BASIC_DATES', 'siteDeliveryDate', 'تاریخ تحویل کارگاه', oldProj.siteDeliveryDate, newProj.siteDeliveryDate);
    compareScalar('BASIC_DATES', 'startDate', 'تاریخ شروع پیمان', oldProj.startDate, newProj.startDate);
    compareScalar('BASIC_DATES', 'endDate', 'تاریخ پایان اولیه', oldProj.endDate, newProj.endDate);
    compareScalar('BASIC_DATES', 'tempDeliveryDate', 'تاریخ تحویل موقت', oldProj.tempDeliveryDate, newProj.tempDeliveryDate);
    compareScalar('BASIC_DATES', 'finalDeliveryDate', 'تاریخ تحویل قطعی', oldProj.finalDeliveryDate, newProj.finalDeliveryDate);
    compareScalar('BASIC_DATES', 'bidSubmissionDate', 'تاریخ تسلیم پیشنهاد قیمت', oldProj.bidSubmissionDate, newProj.bidSubmissionDate);
    compareNumber(
      'BASIC_DATES',
      'guaranteePeriodMonths',
      'مدت دوره تضمین (ماه)',
      oldProj.guaranteePeriodMonths ?? 12,
      newProj.guaranteePeriodMonths ?? 12,
      (v) => `${v.toLocaleString('fa-IR')} ماه`,
    );
    compareScalar('BASIC_DATES', 'calendar', 'تقویم کاری کارگاه', oldProj.calendar, newProj.calendar);
    compareScalar('BASIC_DATES', 'paymentTerms', 'شرایط پرداخت پیمان', oldProj.paymentTerms, newProj.paymentTerms);

    // Calendar config granular check (if label didn't already show a diff)
    const oldCalCfg = oldProj.calendarConfig;
    const newCalCfg = newProj.calendarConfig;
    if (normStr(oldProj.calendar) === normStr(newProj.calendar) && (oldCalCfg || newCalCfg)) {
      const fmtCalCfg = (cfg?: Project['calendarConfig']) => {
        if (!cfg) return 'پیش‌فرض کارگاه';
        const days = Array.isArray(cfg.workingDays) ? cfg.workingDays.join('، ') : '—';
        return `${days} | روزانه ${Number(cfg.dailyWorkHours || 8).toLocaleString('fa-IR')} ساعت | تعطیلات رسمی: ${cfg.useIranianHolidays !== false ? 'بله' : 'خیر'}`;
      };
      if (oldCalCfg && newCalCfg) {
        const oldKey = JSON.stringify({
          d: [...(oldCalCfg.workingDays || [])].sort(),
          h: Number(oldCalCfg.dailyWorkHours || 8),
          ih: oldCalCfg.useIranianHolidays !== false,
        });
        const newKey = JSON.stringify({
          d: [...(newCalCfg.workingDays || [])].sort(),
          h: Number(newCalCfg.dailyWorkHours || 8),
          ih: newCalCfg.useIranianHolidays !== false,
        });
        if (oldKey !== newKey) {
          pushDiff(
            'BASIC_DATES',
            'calendarConfig',
            'تنظیمات روزها و ساعات کاری تقویم',
            'MODIFIED',
            fmtCalCfg(oldCalCfg),
            fmtCalCfg(newCalCfg),
          );
        }
      }
    }

    // Attachments & Notes diffs
    const oldAtts = Array.isArray(oldProj.attachmentsList) ? oldProj.attachmentsList : [];
    const newAtts = Array.isArray(newProj.attachmentsList) ? newProj.attachmentsList : [];
    const normAttSig = (a: any) =>
      `${normStr(a.name || 'فایل پیوست')}|${normStr(a.category || a.type || 'موافقت‌نامه و شرایط خصوصی')}`;
    const oldAttSig = oldAtts.map(normAttSig).sort().join(' ; ');
    const newAttSig = newAtts.map(normAttSig).sort().join(' ; ');
    if (oldAttSig !== newAttSig) {
      pushDiff(
        'BASIC_DATES',
        'attachmentsList',
        'اسناد و پیوست‌های پیمان',
        'MODIFIED',
        `${oldAtts.length.toLocaleString('fa-IR')} سند${oldAtts.length > 0 ? ` (${oldAtts.slice(0, 3).map((a: any) => a.name).join('، ')})` : ''}`,
        `${newAtts.length.toLocaleString('fa-IR')} سند${newAtts.length > 0 ? ` (${newAtts.slice(0, 3).map((a: any) => a.name).join('، ')})` : ''}`,
      );
    }

    const oldNotes = Array.isArray(oldProj.notesList) ? oldProj.notesList : [];
    const newNotes = Array.isArray(newProj.notesList) ? newProj.notesList : [];
    const oldNoteSig = oldNotes.map((n: any) => `${normStr(n.id)}|${normStr(n.text)}`).join(' ; ');
    const newNoteSig = newNotes.map((n: any) => `${normStr(n.id)}|${normStr(n.text)}`).join(' ; ');
    if (oldNoteSig !== newNoteSig) {
      pushDiff(
        'BASIC_DATES',
        'notesList',
        'یادداشت‌ها و توضیحات پرونده پیمان',
        'MODIFIED',
        `${oldNotes.length.toLocaleString('fa-IR')} یادداشت`,
        `${newNotes.length.toLocaleString('fa-IR')} یادداشت`,
      );
    }

    // 2. STAKEHOLDERS
    compareScalar('STAKEHOLDERS', 'employerName', 'نام کارفرما', oldProj.employerName, newProj.employerName);
    compareScalar('STAKEHOLDERS', 'contractorName', 'نام پیمانکار', oldProj.contractorName, newProj.contractorName);
    compareScalar('STAKEHOLDERS', 'consultantName', 'نام دستگاه نظارت / مشاور', oldProj.consultantName, newProj.consultantName);
    const oldResolvedOrgs = SystemAdminService.resolveProjectParticipatingOrgs(oldProj);
    const newResolvedOrgs = SystemAdminService.resolveProjectParticipatingOrgs(newProj);
    const oldEmpOrgId = normStr(oldProj.employerOrgId || oldResolvedOrgs.employerOrg?.id);
    const newEmpOrgId = normStr(newProj.employerOrgId || newResolvedOrgs.employerOrg?.id);
    if (normStr(oldProj.employerName) === normStr(newProj.employerName) && oldEmpOrgId !== newEmpOrgId) {
      compareScalar(
        'STAKEHOLDERS',
        'employerOrgId',
        'سازمان متصل کارفرما',
        oldResolvedOrgs.employerOrg?.name || oldEmpOrgId,
        newResolvedOrgs.employerOrg?.name || newEmpOrgId,
      );
    }
    const oldCtrOrgId = normStr(oldProj.contractorOrgId || oldResolvedOrgs.contractorOrg?.id);
    const newCtrOrgId = normStr(newProj.contractorOrgId || newResolvedOrgs.contractorOrg?.id);
    if (normStr(oldProj.contractorName) === normStr(newProj.contractorName) && oldCtrOrgId !== newCtrOrgId) {
      compareScalar(
        'STAKEHOLDERS',
        'contractorOrgId',
        'سازمان متصل پیمانکار',
        oldResolvedOrgs.contractorOrg?.name || oldCtrOrgId,
        newResolvedOrgs.contractorOrg?.name || newCtrOrgId,
      );
    }
    const oldConOrgId = normStr(oldProj.consultantOrgId || oldResolvedOrgs.consultantOrg?.id);
    const newConOrgId = normStr(newProj.consultantOrgId || newResolvedOrgs.consultantOrg?.id);
    if (normStr(oldProj.consultantName) === normStr(newProj.consultantName) && oldConOrgId !== newConOrgId) {
      compareScalar(
        'STAKEHOLDERS',
        'consultantOrgId',
        'سازمان متصل دستگاه نظارت',
        oldResolvedOrgs.consultantOrg?.name || oldConOrgId,
        newResolvedOrgs.consultantOrg?.name || newConOrgId,
      );
    }

    // 3. FINANCIAL_DEDUCTIONS
    compareScalar('FINANCIAL_DEDUCTIONS', 'currency', 'واحد پول پیمان', oldCur, newCur);
    compareNumber(
      'FINANCIAL_DEDUCTIONS',
      'initialBudget',
      'مبلغ اولیه پیمان',
      oldProj.initialBudget,
      newProj.initialBudget,
      (v, isNew) => formatMoney(v, isNew ? newCur : oldCur),
    );
    compareNumber(
      'FINANCIAL_DEDUCTIONS',
      'baseBudget',
      'مبلغ پایه برآورد (پیش از ضرایب)',
      oldProj.baseBudget ?? oldProj.initialBudget,
      newProj.baseBudget ?? newProj.initialBudget,
      (v, isNew) => formatMoney(v, isNew ? newCur : oldCur),
    );
    compareNumber(
      'FINANCIAL_DEDUCTIONS',
      'advancePaymentPercent',
      'درصد پیش‌پرداخت',
      oldProj.advancePaymentPercent ?? 0,
      newProj.advancePaymentPercent ?? 0,
      (v) => formatPercent(v),
    );
    compareNumber(
      'FINANCIAL_DEDUCTIONS',
      'advancePaymentDeductionPercent',
      'درصد استهلاک پیش‌پرداخت',
      oldProj.advancePaymentDeductionPercent ?? oldProj.advancePaymentPercent ?? 0,
      newProj.advancePaymentDeductionPercent ?? newProj.advancePaymentPercent ?? 0,
      (v) => formatPercent(v),
    );
    compareNumber(
      'FINANCIAL_DEDUCTIONS',
      'performanceBondPercent',
      'ضمانت‌نامه انجام تعهدات (ماده ۳۴)',
      oldProj.performanceBondPercent ?? 5,
      newProj.performanceBondPercent ?? 5,
      (v) => formatPercent(v),
    );
    compareNumber(
      'FINANCIAL_DEDUCTIONS',
      'goodPerformanceRetentionPercent',
      'سپرده حسن انجام کار (ماده ۳۵)',
      oldProj.goodPerformanceRetentionPercent ?? 10,
      newProj.goodPerformanceRetentionPercent ?? 10,
      (v) => formatPercent(v),
    );
    compareNumber(
      'FINANCIAL_DEDUCTIONS',
      'insurancePercent',
      'نرخ بیمه تأمین اجتماعی',
      oldProj.insurancePercent ?? 5,
      newProj.insurancePercent ?? 5,
      (v) => formatPercent(v),
    );
    compareNumber(
      'FINANCIAL_DEDUCTIONS',
      'taxPercent',
      'نرخ مالیات تکلیفی',
      oldProj.isTaxExempt ? 0 : (oldProj.taxPercent ?? 3),
      newProj.isTaxExempt ? 0 : (newProj.taxPercent ?? 3),
      (v) => (v === 0 ? 'معاف (۰٪)' : formatPercent(v)),
    );
    compareNumber(
      'FINANCIAL_DEDUCTIONS',
      'materialsOnSitePercent',
      'درصد قابل پرداخت مصالح پای‌کار (ماده ۳۷)',
      oldProj.materialsOnSitePercent ?? 70,
      newProj.materialsOnSitePercent ?? 70,
      (v) => formatPercent(v),
    );
    if (Boolean(oldProj.includeVat) !== Boolean(newProj.includeVat)) {
      pushDiff(
        'FINANCIAL_DEDUCTIONS',
        'includeVat',
        'مشمولیت مالیات ارزش افزوده (VAT)',
        'MODIFIED',
        oldProj.includeVat ? `مشمول (${oldProj.vatPercent ?? 10}٪)` : 'غیرمشمول',
        newProj.includeVat ? `مشمول (${newProj.vatPercent ?? 10}٪)` : 'غیرمشمول',
      );
    } else if (oldProj.includeVat && Number(oldProj.vatPercent ?? 10) !== Number(newProj.vatPercent ?? 10)) {
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'vatPercent',
        'نرخ ارزش افزوده (VAT)',
        oldProj.vatPercent ?? 10,
        newProj.vatPercent ?? 10,
        (v) => formatPercent(v),
      );
    }
    compareScalar(
      'FINANCIAL_DEDUCTIONS',
      'adjustmentBaseQuarter',
      'فصل/سه‌ماهه مبنای تعدیل',
      `${oldProj.adjustmentBaseQuarter || ''} ${oldProj.adjustmentBaseYear || ''}`.trim(),
      `${newProj.adjustmentBaseQuarter || ''} ${newProj.adjustmentBaseYear || ''}`.trim(),
    );
    compareScalar('FINANCIAL_DEDUCTIONS', 'adjustmentPeriod', 'دوره تعدیل', oldProj.adjustmentPeriod, newProj.adjustmentPeriod);

    // General Coefficients summary
    const oldCoeffs = (oldProj.coefficients?.generalCoefficients || [])
      .map((c) => `${normStr((c as any).title || c.name)}: ${Number(c.value || 1)}`)
      .join(' | ');
    const newCoeffs = (newProj.coefficients?.generalCoefficients || [])
      .map((c) => `${normStr((c as any).title || c.name)}: ${Number(c.value || 1)}`)
      .join(' | ');
    if (oldCoeffs !== newCoeffs) {
      pushDiff(
        'FINANCIAL_DEDUCTIONS',
        'generalCoefficients',
        'ضرایب عمومی پیمان',
        'MODIFIED',
        oldCoeffs || 'بدون ضریب',
        newCoeffs || 'بدون ضریب',
      );
    }

    // Chapter Coefficients summary
    const oldChapCoeffs = (oldProj.coefficients?.chapterCoefficients || [])
      .map((c: any) => `فصل ${normStr(c.chapterCode || c.chapterNumber || c.chapterTitle)}: ${Number(c.multiplier ?? c.coefficient ?? 1)}`)
      .join(' | ');
    const newChapCoeffs = (newProj.coefficients?.chapterCoefficients || [])
      .map((c: any) => `فصل ${normStr(c.chapterCode || c.chapterNumber || c.chapterTitle)}: ${Number(c.multiplier ?? c.coefficient ?? 1)}`)
      .join(' | ');
    if (oldChapCoeffs !== newChapCoeffs) {
      pushDiff(
        'FINANCIAL_DEDUCTIONS',
        'chapterCoefficients',
        'ضرایب فصول فهرست‌بها',
        'MODIFIED',
        oldChapCoeffs || 'بدون ضریب فصل',
        newChapCoeffs || 'بدون ضریب فصل',
      );
    }

    // Unit-Price specific contractual governance terms
    const isOldUnitPrice =
      !oldProj.contractType || oldProj.contractType === 'فهرست بهایی' || (oldProj.contractType as string) === 'UNIT_PRICE';
    const isNewUnitPrice =
      !newProj.contractType || newProj.contractType === 'فهرست بهایی' || (newProj.contractType as string) === 'UNIT_PRICE';
    if (isOldUnitPrice || isNewUnitPrice) {
      const formatUnbudgetedPolicyFa = (p?: unknown): string => {
        switch (String(p || 'REQUIRE_VARIATION_APPROVAL')) {
          case 'ALLOW_AT_BASE_PRICE_LIST':
            return 'مجاز با نرخ فهرست‌بهای پایه منضم';
          case 'ALLOW_WITH_ARTICLE29_TRACKING':
            return 'مجاز با فهرست‌بهای پایه + ثبت پایش ماده ۲۹';
          default:
            return 'الزام به تصویب قیمت جدید و تغییر مقادیر';
        }
      };
      const oldPolicy = oldProj.unitPriceTerms?.unbudgetedBasePriceListPolicy || 'REQUIRE_VARIATION_APPROVAL';
      const newPolicy = newProj.unitPriceTerms?.unbudgetedBasePriceListPolicy || 'REQUIRE_VARIATION_APPROVAL';
      compareScalar(
        'FINANCIAL_DEDUCTIONS',
        'unitPriceUnbudgetedPolicy',
        'سیاست قراردادی اقلام خارج از برآورد فهرست‌بها',
        oldPolicy,
        newPolicy,
        formatUnbudgetedPolicyFa,
      );

      const oldApplyCoeffs = oldProj.unitPriceTerms?.applyContractCoefficientsToUnbudgetedBaseItems !== false;
      const newApplyCoeffs = newProj.unitPriceTerms?.applyContractCoefficientsToUnbudgetedBaseItems !== false;
      if (oldApplyCoeffs !== newApplyCoeffs) {
        pushDiff(
          'FINANCIAL_DEDUCTIONS',
          'unitPriceApplyCoeffsToUnbudgeted',
          'اعمال ضرایب پیمان روی اقلام خارج از برآورد فهرست‌بها',
          'MODIFIED',
          oldApplyCoeffs ? 'اعمال کامل ضرایب پیمان' : `ضریب اختصاصی (${oldProj.unitPriceTerms?.customUnbudgetedBaseCoefficient ?? 1})`,
          newApplyCoeffs ? 'اعمال کامل ضرایب پیمان' : `ضریب اختصاصی (${newProj.unitPriceTerms?.customUnbudgetedBaseCoefficient ?? 1})`,
        );
      } else if (!oldApplyCoeffs) {
        compareNumber(
          'FINANCIAL_DEDUCTIONS',
          'unitPriceCustomUnbudgetedCoeff',
          'ضریب اختصاصی اقلام خارج از برآورد فهرست‌بها',
          oldProj.unitPriceTerms?.customUnbudgetedBaseCoefficient ?? 1,
          newProj.unitPriceTerms?.customUnbudgetedBaseCoefficient ?? 1,
        );
      }

      compareScalar(
        'FINANCIAL_DEDUCTIONS',
        'unitPriceClauseRef',
        'ماده / بند شرط خصوصی اقلام خارج از برآورد',
        oldProj.unitPriceTerms?.clauseReference || '',
        newProj.unitPriceTerms?.clauseReference || '',
      );

      const oldBlockUnapproved = oldProj.unitPriceTerms?.blockUnapprovedNewPricesInStatements !== false;
      const newBlockUnapproved = newProj.unitPriceTerms?.blockUnapprovedNewPricesInStatements !== false;
      if (oldBlockUnapproved !== newBlockUnapproved) {
        pushDiff(
          'FINANCIAL_DEDUCTIONS',
          'unitPriceBlockUnapproved',
          'تعلیق اقلام قیمت جدید تصویب‌نشده در صورت‌وضعیت',
          'MODIFIED',
          oldBlockUnapproved ? 'فعال (مسدود تا تصویب)' : 'غیرفعال',
          newBlockUnapproved ? 'فعال (مسدود تا تصویب)' : 'غیرفعال',
        );
      }
    }

    // Cost-Plus specific terms
    if (oldProj.contractType === 'COST_PLUS' || newProj.contractType === 'COST_PLUS') {
      const normalizeFeeModel = (m?: unknown): string => {
        const raw = String(m || 'FLAT_PERCENT').trim().toUpperCase();
        return raw === 'FIXED_PERCENTAGE' ? 'FLAT_PERCENT' : raw;
      };
      const formatFeeModelFa = (m?: unknown): string => {
        switch (normalizeFeeModel(m)) {
          case 'FLAT_PERCENT':
            return 'درصد ثابت روی کل هزینه‌ها';
          case 'TIERED_BY_CATEGORY':
            return 'درصد تفکیکی (مصالح / دستمزد / ماشین‌آلات)';
          case 'FIXED_FEE_PLUS_PERCENT':
            return 'حق‌الزحمه ثابت ماهانه + درصد کارمزد';
          default:
            return String(m || '—');
        }
      };
      compareScalar(
        'FINANCIAL_DEDUCTIONS',
        'costPlusFeeModel',
        'مدل محاسبه حق‌الزحمه مدیریت پیمان',
        normalizeFeeModel(oldProj.costPlusTerms?.feeModel),
        normalizeFeeModel(newProj.costPlusTerms?.feeModel),
        formatFeeModelFa,
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'baseManagementFeePercent',
        'درصد حق‌الزحمه مدیریت پیمان',
        oldProj.costPlusTerms?.baseManagementFeePercent ?? 0,
        newProj.costPlusTerms?.baseManagementFeePercent ?? 0,
        (v) => formatPercent(v),
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'fixedMonthlyFeeAmount',
        'حق‌الزحمه ثابت ماهانه مدیریت پیمان',
        oldProj.costPlusTerms?.fixedMonthlyFeeAmount ?? 0,
        newProj.costPlusTerms?.fixedMonthlyFeeAmount ?? 0,
        (v, isNew) => (v > 0 ? formatMoney(v, isNew ? newCur : oldCur) : 'ندارد'),
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'revolvingFundAmount',
        'مبلغ تنخواه‌گردان اولیه مدیریت پیمان',
        oldProj.costPlusTerms?.revolvingFundAmount ?? 0,
        newProj.costPlusTerms?.revolvingFundAmount ?? 0,
        (v, isNew) => (v > 0 ? formatMoney(v, isNew ? newCur : oldCur) : 'ندارد'),
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'materialsFeePercent',
        'درصد کارمزد مصالح (مدیریت پیمان)',
        oldProj.costPlusTerms?.materialsFeePercent ?? 0,
        newProj.costPlusTerms?.materialsFeePercent ?? 0,
        (v) => formatPercent(v),
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'laborSubcontractorFeePercent',
        'درصد کارمزد پیمانکاران جزء و دستمزد',
        oldProj.costPlusTerms?.laborSubcontractorFeePercent ?? 0,
        newProj.costPlusTerms?.laborSubcontractorFeePercent ?? 0,
        (v) => formatPercent(v),
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'machineryEquipmentFeePercent',
        'درصد کارمزد ماشین‌آلات و تجهیزات',
        oldProj.costPlusTerms?.machineryEquipmentFeePercent ?? 0,
        newProj.costPlusTerms?.machineryEquipmentFeePercent ?? 0,
        (v) => formatPercent(v),
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'gmpCeiling',
        'سقف تضمین‌شده هزینه (GMP)',
        oldProj.costPlusTerms?.gmpCeiling ?? 0,
        newProj.costPlusTerms?.gmpCeiling ?? 0,
        (v, isNew) => (v > 0 ? formatMoney(v, isNew ? newCur : oldCur) : 'تعیین نشده'),
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'revolvingFundReplenishPercent',
        'نصاب شارژ مجدد تنخواه کارگاهی (٪)',
        oldProj.costPlusTerms?.revolvingFundReplenishPercent ?? 0,
        newProj.costPlusTerms?.revolvingFundReplenishPercent ?? 0,
        (v) => (v > 0 ? formatPercent(v) : 'تعیین نشده'),
      );
      if (Boolean(oldProj.costPlusTerms?.deductionsOnFeeOnly) !== Boolean(newProj.costPlusTerms?.deductionsOnFeeOnly)) {
        compareScalar(
          'FINANCIAL_DEDUCTIONS',
          'costPlusDeductionsOnFeeOnly',
          'مبنای اعمال کسورات قانونی و ارزش افزوده (مدیریت پیمان)',
          oldProj.costPlusTerms?.deductionsOnFeeOnly ? 'صرفاً روی حق‌الزحمه مدیریت پیمان' : 'روی کل ناخالص (هزینه‌های مستقیم + حق‌الزحمه)',
          newProj.costPlusTerms?.deductionsOnFeeOnly ? 'صرفاً روی حق‌الزحمه مدیریت پیمان' : 'روی کل ناخالص (هزینه‌های مستقیم + حق‌الزحمه)',
        );
      }
      compareScalar(
        'FINANCIAL_DEDUCTIONS',
        'reimbursableCostsPolicy',
        'مصادیق هزینه‌های قابل بازپرداخت (مدیریت پیمان)',
        oldProj.costPlusTerms?.reimbursableCostsPolicy || '',
        newProj.costPlusTerms?.reimbursableCostsPolicy || '',
      );
      compareScalar(
        'FINANCIAL_DEDUCTIONS',
        'nonReimbursableCostsPolicy',
        'مصادیق هزینه‌های غیرقابل قبول (مدیریت پیمان)',
        oldProj.costPlusTerms?.nonReimbursableCostsPolicy || '',
        newProj.costPlusTerms?.nonReimbursableCostsPolicy || '',
      );
    }

    // Lump-Sum specific terms (بخشنامه ۶۴۰۵)
    if (oldProj.contractType === 'LUMP_SUM' || newProj.contractType === 'LUMP_SUM') {
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'lumpSumMaxVariationCeilingPercent',
        'سقف قانونی تغییر کار سرجمع (٪)',
        oldProj.lumpSumTerms?.maxVariationCeilingPercent ?? 10,
        newProj.lumpSumTerms?.maxVariationCeilingPercent ?? 10,
        (v) => formatPercent(v),
      );
      compareScalar(
        'FINANCIAL_DEDUCTIONS',
        'lumpSumAdjustmentType',
        'وضعیت تعدیل قرارداد سرجمع',
        oldProj.lumpSumTerms?.adjustmentType || 'FIXED_NO_ADJUSTMENT',
        newProj.lumpSumTerms?.adjustmentType || 'FIXED_NO_ADJUSTMENT',
        (v) =>
          String(v) === 'INDEX_BASED'
            ? 'مشمول تعدیل شاخصی سرجمع'
            : String(v) === 'FORMULA_BASED'
              ? 'مشمول تعدیل فرمول اختصاصی'
              : 'مقطوع (بدون تعدیل)',
      );
      compareScalar(
        'FINANCIAL_DEDUCTIONS',
        'lumpSumVariationValuationBasis',
        'مبنای قیمت‌گذاری تغییرات سرجمع',
        oldProj.lumpSumTerms?.variationValuationBasis || 'BASE_PRICE_LIST',
        newProj.lumpSumTerms?.variationValuationBasis || 'BASE_PRICE_LIST',
        (v) =>
          String(v) === 'CONTRACT_BREAKDOWN'
            ? 'ریزبرآورد آنالیز پیمان'
            : String(v) === 'AGREED_INVOICE'
              ? 'فاکتور توافقی / استعلام بها'
              : 'فهرست‌بهای پایه مرجع',
      );
      compareScalar(
        'FINANCIAL_DEDUCTIONS',
        'lumpSumVariationReferencePriceList',
        'فهرست‌بهای مرجع تغییرات سرجمع',
        oldProj.lumpSumTerms?.variationReferencePriceList || '',
        newProj.lumpSumTerms?.variationReferencePriceList || '',
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'lumpSumVariationPlusMinusPercent',
        'ضریب پلوس/مینوس تغییرات سرجمع (٪)',
        oldProj.lumpSumTerms?.variationPlusMinusPercent ?? 0,
        newProj.lumpSumTerms?.variationPlusMinusPercent ?? 0,
        (v) => formatPercent(v),
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'lumpSumVariationCoefficient',
        'ضریب تعدیل تغییر مقادیر سرجمع',
        oldProj.lumpSumTerms?.variationCoefficient ?? 1,
        newProj.lumpSumTerms?.variationCoefficient ?? 1,
        (v) => String(v),
      );
      compareScalar(
        'FINANCIAL_DEDUCTIONS',
        'lumpSumMilestonePaymentPolicy',
        'سیاست پرداخت مراحل سرجمع',
        oldProj.lumpSumTerms?.milestonePaymentPolicy || '',
        newProj.lumpSumTerms?.milestonePaymentPolicy || '',
      );
    }

    // CBS / EPC specific terms (نشریه ۵۴۹۰)
    if (oldProj.contractType === 'CBS' || newProj.contractType === 'CBS') {
      const oldCbs = oldProj.cbsTerms || {};
      const newCbs = newProj.cbsTerms || {};
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'cbsMaxVariationCeilingPercent',
        'سقف قانونی تغییر محدوده EPC / CBS (نشریه ۵۴۹۰ - ٪)',
        oldCbs.maxVariationCeilingPercent ?? 20,
        newCbs.maxVariationCeilingPercent ?? 20,
        (v) => formatPercent(v),
      );
      if (Boolean(oldCbs.isAdjustable) !== Boolean(newCbs.isAdjustable)) {
        pushDiff(
          'FINANCIAL_DEDUCTIONS',
          'cbsIsAdjustable',
          'شمول تعدیل در قرارداد EPC / CBS',
          'MODIFIED',
          oldCbs.isAdjustable ? 'مشمول تعدیل' : 'فاقد تعدیل',
          newCbs.isAdjustable ? 'مشمول تعدیل' : 'فاقد تعدیل',
        );
      }
      const formatCbsAdjType = (v: any) =>
        v === 'INDEX_BASED'
          ? 'تعدیل شاخصی'
          : v === 'FORMULA_BASED'
            ? 'تعدیل فرمولی'
            : 'ثابت (فاقد تعدیل)';
      compareScalar(
        'FINANCIAL_DEDUCTIONS',
        'cbsAdjustmentIndexType',
        'الگوی تعدیل قرارداد EPC / CBS',
        oldCbs.adjustmentIndexType || (oldCbs.isAdjustable ? 'INDEX_BASED' : 'FIXED_NO_ADJUSTMENT'),
        newCbs.adjustmentIndexType || (newCbs.isAdjustable ? 'INDEX_BASED' : 'FIXED_NO_ADJUSTMENT'),
        formatCbsAdjType,
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'cbsLiquidatedDamagesCapPercent',
        'سقف جریمه تأخیر EPC (٪)',
        oldCbs.liquidatedDamagesCapPercent ?? 10,
        newCbs.liquidatedDamagesCapPercent ?? 10,
        (v) => formatPercent(v),
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'cbsEngineeringInsurancePercent',
        'نرخ بیمه بخش مهندسی E (٪)',
        oldCbs.engineeringInsurancePercent ?? 0,
        newCbs.engineeringInsurancePercent ?? 0,
        (v) => formatPercent(v),
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'cbsProcurementInsurancePercent',
        'نرخ بیمه بخش تدارکات P (٪)',
        oldCbs.procurementInsurancePercent ?? 0,
        newCbs.procurementInsurancePercent ?? 0,
        (v) => formatPercent(v),
      );
      compareNumber(
        'FINANCIAL_DEDUCTIONS',
        'cbsConstructionInsurancePercent',
        'نرخ بیمه بخش اجرا C (٪)',
        oldCbs.constructionInsurancePercent ?? 0,
        newCbs.constructionInsurancePercent ?? 0,
        (v) => formatPercent(v),
      );
      if (Boolean(oldCbs.hasForeignCurrencyPortion) !== Boolean(newCbs.hasForeignCurrencyPortion)) {
        pushDiff(
          'FINANCIAL_DEDUCTIONS',
          'cbsHasForeignCurrencyPortion',
          'بخش ارزی قرارداد EPC / CBS',
          'MODIFIED',
          oldCbs.hasForeignCurrencyPortion ? `دارد (${oldCbs.foreignCurrencyCode || 'EUR'})` : 'ندارد (ریالی)',
          newCbs.hasForeignCurrencyPortion ? `دارد (${newCbs.foreignCurrencyCode || 'EUR'})` : 'ندارد (ریالی)',
        );
      }
      if (oldCbs.hasForeignCurrencyPortion || newCbs.hasForeignCurrencyPortion) {
        compareScalar(
          'FINANCIAL_DEDUCTIONS',
          'cbsForeignCurrencyCode',
          'ارز پایه بخش ارزی EPC',
          oldCbs.foreignCurrencyCode || '',
          newCbs.foreignCurrencyCode || '',
        );
        compareNumber(
          'FINANCIAL_DEDUCTIONS',
          'cbsBaseExchangeRate',
          'نرخ تسعیر مبنای بخش ارزی EPC',
          oldCbs.baseExchangeRate ?? 0,
          newCbs.baseExchangeRate ?? 0,
          (v) => `${Number(v || 0).toLocaleString('fa-IR')} ریال`,
        );
      }
    }

    // 4. WARRANTIES
    const oldWarranties = oldProj.warranties || [];
    const newWarranties = newProj.warranties || [];
    const warrantyKey = (w: ContractWarranty, idx: number) =>
      String(w.id || w.referenceNumber || `w_${idx}`);
    const oldWMap = new Map<string, ContractWarranty>();
    oldWarranties.forEach((w, idx) => oldWMap.set(warrantyKey(w, idx), w));
    const newWMap = new Map<string, ContractWarranty>();
    newWarranties.forEach((w, idx) => newWMap.set(warrantyKey(w, idx), w));

    const summarizeWarranty = (w: ContractWarranty, cur: string) =>
      `${formatWarrantyTypeFa(w.type)} | شماره: ${w.referenceNumber || '—'} | ${w.issuerBank || '—'} | مبلغ: ${formatMoney(w.amount, cur)} | انقضا: ${w.expiryDate || '—'}`;

    newWMap.forEach((nw, k) => {
      const ow = oldWMap.get(k);
      if (!ow) {
        pushDiff(
          'WARRANTIES',
          `warranty_add_${k}`,
          `افزودن تضمین (${formatWarrantyTypeFa(nw.type)})`,
          'ADDED',
          '—',
          summarizeWarranty(nw, newCur),
        );
      } else {
        const oldText = summarizeWarranty(ow, oldCur);
        const newText = summarizeWarranty(nw, newCur);
        if (
          oldText !== newText ||
          ow.status !== nw.status ||
          normStr(ow.issueDate) !== normStr(nw.issueDate) ||
          normStr(ow.description) !== normStr(nw.description)
        ) {
          pushDiff(
            'WARRANTIES',
            `warranty_mod_${k}`,
            `ویرایش تضمین (${formatWarrantyTypeFa(nw.type)} · ${nw.referenceNumber || ow.referenceNumber || '—'})`,
            'MODIFIED',
            `${oldText} [${ow.status || 'ACTIVE'}]`,
            `${newText} [${nw.status || 'ACTIVE'}]`,
          );
        }
      }
    });
    oldWMap.forEach((ow, k) => {
      if (!newWMap.has(k)) {
        pushDiff(
          'WARRANTIES',
          `warranty_rem_${k}`,
          `حذف تضمین (${formatWarrantyTypeFa(ow.type)})`,
          'REMOVED',
          summarizeWarranty(ow, oldCur),
          'حذف شد',
        );
      }
    });

    // 5. REVISIONS
    const oldRevs = oldProj.revisions || [];
    const newRevs = newProj.revisions || [];
    const revKey = (r: ContractRevision, idx: number) =>
      String(r.id || `${r.version}_${r.orderNumber || idx}`);
    const oldRMap = new Map<string, ContractRevision>();
    oldRevs.forEach((r, idx) => oldRMap.set(revKey(r, idx), r));
    const newRMap = new Map<string, ContractRevision>();
    newRevs.forEach((r, idx) => newRMap.set(revKey(r, idx), r));

    const summarizeRev = (r: ContractRevision, cur: string) =>
      `نسخه ${r.version} | شماره: ${r.orderNumber || '—'} | مبلغ: ${formatMoney(r.amountDifference, cur)} | تمدید: ${Number(r.durationDifference || 0).toLocaleString('fa-IR')} روز | ${r.changesDescription || '—'}`;

    newRMap.forEach((nr, k) => {
      const or = oldRMap.get(k);
      if (!or) {
        pushDiff(
          'REVISIONS',
          `rev_add_${k}`,
          `افزودن الحاقیه / دستورکار (${nr.orderNumber || `نسخه ${nr.version}`})`,
          'ADDED',
          '—',
          summarizeRev(nr, newCur),
        );
      } else {
        const oldText = summarizeRev(or, oldCur);
        const newText = summarizeRev(nr, newCur);
        if (
          oldText !== newText ||
          or.type !== nr.type ||
          normStr(or.date) !== normStr(nr.date) ||
          normStr((or as any).status) !== normStr((nr as any).status)
        ) {
          pushDiff(
            'REVISIONS',
            `rev_mod_${k}`,
            `ویرایش الحاقیه (${nr.orderNumber || `نسخه ${nr.version}`})`,
            'MODIFIED',
            oldText,
            newText,
          );
        }
      }
    });
    oldRMap.forEach((or, k) => {
      if (!newRMap.has(k)) {
        pushDiff(
          'REVISIONS',
          `rev_rem_${k}`,
          `حذف الحاقیه (${or.orderNumber || `نسخه ${or.version}`})`,
          'REMOVED',
          summarizeRev(or, oldCur),
          'حذف شد',
        );
      }
    });

    // 6. WBS_ESTIMATE
    const isCbsGovernanceContract = oldProj.contractType === 'CBS' || newProj.contractType === 'CBS';

    // 6A. Independent Financial CBS diff for CBS/EPC contracts so schedule WBS never masks CBS edits
    if (isCbsGovernanceContract) {
      const oldFinCbs = oldProj.cbsMapping || [];
      const newFinCbs = newProj.cbsMapping || [];
      const sumLeafOrAll = (rows: any[]) => {
        const leaves = rows.filter((r) => !r.isSummary);
        const src = leaves.length > 0 ? leaves : rows;
        return src.reduce((s, r) => s + Number(r.allocatedAmount || 0), 0);
      };
      const oldFinTotal = sumLeafOrAll(oldFinCbs);
      const newFinTotal = sumLeafOrAll(newFinCbs);

      if (oldFinCbs.length !== newFinCbs.length || Math.abs(oldFinTotal - newFinTotal) > 1) {
        pushDiff(
          'WBS_ESTIMATE',
          'cbs_financial_summary',
          'تعداد و جمع مبلغ ساختار شکست هزینه مالی (CBS)',
          'MODIFIED',
          `${oldFinCbs.length.toLocaleString('fa-IR')} ردیف · جمع ${formatMoney(oldFinTotal, oldCur)}`,
          `${newFinCbs.length.toLocaleString('fa-IR')} ردیف · جمع ${formatMoney(newFinTotal, newCur)}`,
        );
      }

      const cbsRowKey = (r: any, idx: number) => String(r.cbsCode || r.id || `cbs_${idx}`);
      const oldCbsMap = new Map<string, any>();
      oldFinCbs.forEach((r, idx) => oldCbsMap.set(cbsRowKey(r, idx), r));
      const newCbsMap = new Map<string, any>();
      newFinCbs.forEach((r, idx) => newCbsMap.set(cbsRowKey(r, idx), r));

      let cbsDiffCount = 0;
      const MAX_CBS_DIFFS = 35;

      newCbsMap.forEach((nr, k) => {
        if (cbsDiffCount >= MAX_CBS_DIFFS) return;
        const or = oldCbsMap.get(k);
        if (!or) {
          cbsDiffCount++;
          pushDiff(
            'WBS_ESTIMATE',
            `cbs_add_${k}`,
            `افزودن ردیف مالی CBS (${nr.cbsCode || k})`,
            'ADDED',
            '—',
            `${nr.description || '—'} · ${nr.costCategory || '—'} · وزن ${Number(nr.weightPercent || 0)}٪ · ${formatMoney(nr.allocatedAmount, newCur)}`,
          );
        } else {
          const oldParts: string[] = [];
          const newParts: string[] = [];
          if (normStr(or.description) !== normStr(nr.description)) {
            oldParts.push(`شرح: ${or.description || '—'}`);
            newParts.push(`شرح: ${nr.description || '—'}`);
          }
          if (normStr(or.costCategory) !== normStr(nr.costCategory)) {
            oldParts.push(`فاز/نوع: ${or.costCategory || '—'}`);
            newParts.push(`فاز/نوع: ${nr.costCategory || '—'}`);
          }
          if (Math.abs(Number(or.allocatedAmount || 0) - Number(nr.allocatedAmount || 0)) > 1) {
            oldParts.push(`بودجه: ${formatMoney(or.allocatedAmount, oldCur)}`);
            newParts.push(`بودجه: ${formatMoney(nr.allocatedAmount, newCur)}`);
          }
          if (Math.abs(Number(or.weightPercent || 0) - Number(nr.weightPercent || 0)) > 0.05) {
            oldParts.push(`وزن: ${Number(or.weightPercent || 0)}٪`);
            newParts.push(`وزن: ${Number(nr.weightPercent || 0)}٪`);
          }
          if (oldParts.length > 0) {
            cbsDiffCount++;
            pushDiff(
              'WBS_ESTIMATE',
              `cbs_mod_${k}`,
              `تغییر ردیف مالی CBS (${nr.cbsCode || k} · ${nr.description || or.description || ''})`,
              'MODIFIED',
              oldParts.join(' | '),
              newParts.join(' | '),
            );
          }
        }
      });

      oldCbsMap.forEach((or, k) => {
        if (cbsDiffCount >= MAX_CBS_DIFFS) return;
        if (!newCbsMap.has(k)) {
          cbsDiffCount++;
          pushDiff(
            'WBS_ESTIMATE',
            `cbs_rem_${k}`,
            `حذف ردیف مالی CBS (${or.cbsCode || k})`,
            'REMOVED',
            `${or.description || '—'} · ${formatMoney(or.allocatedAmount, oldCur)}`,
            'حذف شد',
          );
        }
      });
    }

    // 6B. Schedule WBS diff
    const oldWbs = isCbsGovernanceContract
      ? (oldProj.wbsScheduleMapping || [])
      : (oldProj.wbsScheduleMapping?.length ? oldProj.wbsScheduleMapping : (oldProj.cbsMapping || []));
    const newWbs = isCbsGovernanceContract
      ? (newProj.wbsScheduleMapping || [])
      : (newProj.wbsScheduleMapping?.length ? newProj.wbsScheduleMapping : (newProj.cbsMapping || []));

    const oldWbsTotal = oldWbs
      .filter((w) => !w.isSummary)
      .reduce((s, w) => s + Number(w.allocatedAmount || 0), 0);
    const newWbsTotal = newWbs
      .filter((w) => !w.isSummary)
      .reduce((s, w) => s + Number(w.allocatedAmount || 0), 0);

    if (oldWbs.length !== newWbs.length || Math.abs(oldWbsTotal - newWbsTotal) > 1) {
      pushDiff(
        'WBS_ESTIMATE',
        'wbs_summary',
        isCbsGovernanceContract
          ? 'تعداد و جمع مبلغ فعالیت‌های برنامه زمان‌بندی (WBS)'
          : 'تعداد و جمع مبلغ ردیف‌های ساختار شکست (WBS/CBS)',
        'MODIFIED',
        `${oldWbs.length.toLocaleString('fa-IR')} ردیف · جمع ${formatMoney(oldWbsTotal, oldCur)}`,
        `${newWbs.length.toLocaleString('fa-IR')} ردیف · جمع ${formatMoney(newWbsTotal, newCur)}`,
      );
    }

    const wbsKey = (w: any, idx: number) => String(w.wbsCode || w.activityId || w.cbsCode || w.id || `row_${idx}`);
    const oldWbsMap = new Map<string, any>();
    oldWbs.forEach((w, idx) => oldWbsMap.set(wbsKey(w, idx), w));
    const newWbsMap = new Map<string, any>();
    newWbs.forEach((w, idx) => newWbsMap.set(wbsKey(w, idx), w));

    let wbsRowDiffCount = 0;
    const MAX_DETAILED_WBS_DIFFS = 35;

    newWbsMap.forEach((nw, k) => {
      if (wbsRowDiffCount >= MAX_DETAILED_WBS_DIFFS) return;
      const ow = oldWbsMap.get(k);
      if (!ow) {
        wbsRowDiffCount++;
        pushDiff(
          'WBS_ESTIMATE',
          `wbs_add_${k}`,
          `افزودن ردیف WBS (${nw.wbsCode || nw.cbsCode || k})`,
          'ADDED',
          '—',
          `${nw.description || '—'} · وزن ${Number(nw.weightPercent || 0)}٪ · ${formatMoney(nw.allocatedAmount, newCur)}`,
        );
      } else {
        const changedPartsOld: string[] = [];
        const changedPartsNew: string[] = [];
        if (normStr(ow.description) !== normStr(nw.description)) {
          changedPartsOld.push(`شرح: ${ow.description || '—'}`);
          changedPartsNew.push(`شرح: ${nw.description || '—'}`);
        }
        if (Math.abs(Number(ow.allocatedAmount || 0) - Number(nw.allocatedAmount || 0)) > 1) {
          changedPartsOld.push(`مبلغ: ${formatMoney(ow.allocatedAmount, oldCur)}`);
          changedPartsNew.push(`مبلغ: ${formatMoney(nw.allocatedAmount, newCur)}`);
        }
        if (Math.abs(Number(ow.weightPercent || 0) - Number(nw.weightPercent || 0)) > 0.05) {
          changedPartsOld.push(`وزن: ${Number(ow.weightPercent || 0)}٪`);
          changedPartsNew.push(`وزن: ${Number(nw.weightPercent || 0)}٪`);
        }
        if (
          normStr(ow.baselineStartDate) !== normStr(nw.baselineStartDate) ||
          normStr(ow.baselineEndDate) !== normStr(nw.baselineEndDate)
        ) {
          changedPartsOld.push(`بازه: ${ow.baselineStartDate || '—'} تا ${ow.baselineEndDate || '—'}`);
          changedPartsNew.push(`بازه: ${nw.baselineStartDate || '—'} تا ${nw.baselineEndDate || '—'}`);
        }
        if (changedPartsOld.length > 0) {
          wbsRowDiffCount++;
          pushDiff(
            'WBS_ESTIMATE',
            `wbs_mod_${k}`,
            `تغییر ردیف WBS (${nw.wbsCode || nw.cbsCode || k} · ${nw.description || ow.description || ''})`,
            'MODIFIED',
            changedPartsOld.join(' | '),
            changedPartsNew.join(' | '),
          );
        }
      }
    });

    oldWbsMap.forEach((ow, k) => {
      if (wbsRowDiffCount >= MAX_DETAILED_WBS_DIFFS) return;
      if (!newWbsMap.has(k)) {
        wbsRowDiffCount++;
        pushDiff(
          'WBS_ESTIMATE',
          `wbs_rem_${k}`,
          `حذف ردیف WBS (${ow.wbsCode || ow.cbsCode || k})`,
          'REMOVED',
          `${ow.description || '—'} · ${formatMoney(ow.allocatedAmount, oldCur)}`,
          'حذف شد',
        );
      }
    });

    // BOQ Estimate items count, total & row-level check
    const oldBoq = oldProj.boqEstimateItems || [];
    const newBoq = newProj.boqEstimateItems || [];
    const getBoqItemTotal = (i: any) =>
      Number(i.total ?? i.totalPrice ?? (Number(i.quantity || 0) * Number(i.unitPrice || 0)));
    const oldBoqTotal = oldBoq.reduce((s, i: any) => s + getBoqItemTotal(i), 0);
    const newBoqTotal = newBoq.reduce((s, i: any) => s + getBoqItemTotal(i), 0);
    if (oldBoq.length !== newBoq.length || Math.abs(oldBoqTotal - newBoqTotal) > 1) {
      pushDiff(
        'WBS_ESTIMATE',
        'boq_summary',
        'جدول ردیف‌های برآورد فهرست‌بها (BOQ)',
        'MODIFIED',
        `${oldBoq.length.toLocaleString('fa-IR')} ردیف · جمع ${formatMoney(oldBoqTotal, oldCur)}`,
        `${newBoq.length.toLocaleString('fa-IR')} ردیف · جمع ${formatMoney(newBoqTotal, newCur)}`,
      );
    }

    const boqRowKey = (item: any, idx: number) =>
      String(item.id || `${normStr(item.code || item.itemCode)}_${idx}`);
    const oldBoqMap = new Map<string, any>();
    oldBoq.forEach((it, idx) => oldBoqMap.set(boqRowKey(it, idx), it));
    const newBoqMap = new Map<string, any>();
    newBoq.forEach((it, idx) => newBoqMap.set(boqRowKey(it, idx), it));

    let boqDetailCount = 0;
    const MAX_DETAILED_BOQ_DIFFS = 35;
    newBoqMap.forEach((ni, k) => {
      if (boqDetailCount >= MAX_DETAILED_BOQ_DIFFS) return;
      const oi = oldBoqMap.get(k);
      const nCode = normStr(ni.code || ni.itemCode) || k;
      if (!oi) {
        boqDetailCount++;
        pushDiff(
          'WBS_ESTIMATE',
          `boq_add_${k}`,
          `افزودن ردیف برآورد (${nCode})`,
          'ADDED',
          '—',
          `${ni.description || '—'} · مقدار ${Number(ni.quantity || 0).toLocaleString('fa-IR')} · بها ${formatMoney(ni.unitPrice, newCur)}`,
        );
      } else {
        const oldParts: string[] = [];
        const newParts: string[] = [];
        if (normStr(oi.code || oi.itemCode) !== normStr(ni.code || ni.itemCode)) {
          oldParts.push(`کد: ${oi.code || oi.itemCode || '—'}`);
          newParts.push(`کد: ${ni.code || ni.itemCode || '—'}`);
        }
        if (normStr(oi.description) !== normStr(ni.description)) {
          oldParts.push(`شرح: ${oi.description || '—'}`);
          newParts.push(`شرح: ${ni.description || '—'}`);
        }
        if (normStr(oi.unit) !== normStr(ni.unit)) {
          oldParts.push(`واحد: ${oi.unit || '—'}`);
          newParts.push(`واحد: ${ni.unit || '—'}`);
        }
        if (Math.abs(Number(oi.quantity || 0) - Number(ni.quantity || 0)) > 0.0001) {
          oldParts.push(`مقدار: ${Number(oi.quantity || 0).toLocaleString('fa-IR')}`);
          newParts.push(`مقدار: ${Number(ni.quantity || 0).toLocaleString('fa-IR')}`);
        }
        if (Math.abs(Number(oi.unitPrice || 0) - Number(ni.unitPrice || 0)) > 0.5) {
          oldParts.push(`بهای واحد: ${formatMoney(oi.unitPrice, oldCur)}`);
          newParts.push(`بهای واحد: ${formatMoney(ni.unitPrice, newCur)}`);
        }
        if (normStr(oi.itemType || 'NORMAL') !== normStr(ni.itemType || 'NORMAL')) {
          oldParts.push(`نوع: ${oi.itemType || 'NORMAL'}`);
          newParts.push(`نوع: ${ni.itemType || 'NORMAL'}`);
        }
        if (oldParts.length > 0) {
          boqDetailCount++;
          pushDiff(
            'WBS_ESTIMATE',
            `boq_mod_${k}`,
            `تغییر ردیف برآورد (${nCode})`,
            'MODIFIED',
            oldParts.join(' | '),
            newParts.join(' | '),
          );
        }
      }
    });
    oldBoqMap.forEach((oi, k) => {
      if (boqDetailCount >= MAX_DETAILED_BOQ_DIFFS) return;
      if (!newBoqMap.has(k)) {
        boqDetailCount++;
        const oCode = normStr(oi.code || oi.itemCode) || k;
        pushDiff(
          'WBS_ESTIMATE',
          `boq_rem_${k}`,
          `حذف ردیف برآورد (${oCode})`,
          'REMOVED',
          `${oi.description || '—'} · مقدار ${Number(oi.quantity || 0).toLocaleString('fa-IR')}`,
          'حذف شد',
        );
      }
    });

    // Attached Base Price Lists check
    const oldPls = Array.isArray(oldProj.priceLists) ? oldProj.priceLists : [];
    const newPls = Array.isArray(newProj.priceLists) ? newProj.priceLists : [];
    const plKey = (pl: any, idx: number) => String(pl.id || pl.title || `pl_${idx}`);
    const oldPlMap = new Map<string, any>();
    oldPls.forEach((pl, idx) => oldPlMap.set(plKey(pl, idx), pl));
    const newPlMap = new Map<string, any>();
    newPls.forEach((pl, idx) => newPlMap.set(plKey(pl, idx), pl));

    newPlMap.forEach((npl, k) => {
      const opl = oldPlMap.get(k);
      const nCount = Array.isArray(npl.items) ? npl.items.length : 0;
      if (!opl) {
        pushDiff(
          'WBS_ESTIMATE',
          `pl_add_${k}`,
          `افزودن دفترچه فهرست‌بهای پایه (${npl.title || 'بدون عنوان'})`,
          'ADDED',
          '—',
          `${npl.title || '—'} (${npl.year || '—'}) · ${nCount.toLocaleString('fa-IR')} ردیف`,
        );
      } else {
        const oCount = Array.isArray(opl.items) ? opl.items.length : 0;
        if (
          normStr(opl.title) !== normStr(npl.title) ||
          normStr(opl.year) !== normStr(npl.year) ||
          oCount !== nCount
        ) {
          pushDiff(
            'WBS_ESTIMATE',
            `pl_mod_${k}`,
            `ویرایش دفترچه فهرست‌بهای پایه (${npl.title || opl.title || '—'})`,
            'MODIFIED',
            `${opl.title || '—'} (${opl.year || '—'}) · ${oCount.toLocaleString('fa-IR')} ردیف`,
            `${npl.title || '—'} (${npl.year || '—'}) · ${nCount.toLocaleString('fa-IR')} ردیف`,
          );
        }
      }
    });
    oldPlMap.forEach((opl, k) => {
      if (!newPlMap.has(k)) {
        const oCount = Array.isArray(opl.items) ? opl.items.length : 0;
        pushDiff(
          'WBS_ESTIMATE',
          `pl_rem_${k}`,
          `حذف دفترچه فهرست‌بهای پایه (${opl.title || 'بدون عنوان'})`,
          'REMOVED',
          `${opl.title || '—'} (${opl.year || '—'}) · ${oCount.toLocaleString('fa-IR')} ردیف`,
          'حذف شد',
        );
      }
    });

    return diffs;
  },

  getChangeRequests: (): ContractChangeRequest[] => {
    try {
      const raw = localStorage.getItem(CONTRACT_CHANGE_REQUESTS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveChangeRequests: (list: ContractChangeRequest[]) => {
    try {
      localStorage.setItem(CONTRACT_CHANGE_REQUESTS_KEY, JSON.stringify(list));
      window.dispatchEvent(new Event('contract-governance-updated'));
      void DatabaseBackupService.flushPendingSync([CONTRACT_CHANGE_REQUESTS_KEY]).catch(() => {});
    } catch (e) {
      console.error('Failed to save contract change requests:', e);
    }
  },

  getPendingRequestForProject: (
    projectId: string,
    requestType?: ContractChangeRequestType,
  ): ContractChangeRequest | undefined => {
    return ContractGovernanceService.getChangeRequests().find(
      (r) =>
        String(r.projectId) === String(projectId) &&
        r.status === 'PENDING' &&
        (!requestType || r.requestType === requestType),
    );
  },

  getAuditRecords: (): ContractChangeAuditRecord[] => {
    try {
      const raw = localStorage.getItem(CONTRACT_CHANGE_AUDITS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  appendAuditRecord: (
    record: Omit<ContractChangeAuditRecord, 'id' | 'timestamp' | 'shamsiDate' | 'timeText'>,
  ): ContractChangeAuditRecord => {
    const entry: ContractChangeAuditRecord = {
      ...record,
      id: `caudit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      shamsiDate: getTodayShamsi(),
      timeText: formatNowTime(),
    };
    const current = ContractGovernanceService.getAuditRecords();
    const updated = [entry, ...current].slice(0, 1000);
    try {
      localStorage.setItem(CONTRACT_CHANGE_AUDITS_KEY, JSON.stringify(updated));
      window.dispatchEvent(new Event('contract-governance-updated'));
      void DatabaseBackupService.flushPendingSync([CONTRACT_CHANGE_AUDITS_KEY]).catch(() => {});
    } catch (e) {
      console.error('Failed to persist contract audit record:', e);
    }
    return entry;
  },

  notifySystemAdmins: (params: {
    actor: SystemUser | any;
    project: Pick<Project, 'id' | 'title' | 'contractNumber'>;
    documentTitle: string;
    message: string;
    priority?: 'NORMAL' | 'HIGH' | 'URGENT';
  }) => {
    try {
      const allUsers = SystemAdminService.getUsers();
      const actorObj: SystemUser = params.actor || {
        id: 'system',
        username: 'system',
        fullName: 'کاربر سامانه',
        role: 'USER',
        isActive: true,
        projectIds: [],
        permissions: [],
      };
      const actorIdLower = String(actorObj.id || '').trim().toLowerCase();
      const actorUnameLower = String(actorObj.username || '').trim().toLowerCase();

      // Build deduplicated recipient list that ALWAYS includes the built-in root System Admin ('admin')
      // because 'admin' is a virtual built-in account and is not stored in system_admin_users.
      const recipientMap = new Map<string, { id: string; username: string; orgId: string }>();
      recipientMap.set('admin', { id: 'admin', username: 'admin', orgId: 'SYSTEM' });

      allUsers
        .filter((u) => u.role === 'SYSTEM_ADMIN' && u.isActive !== false)
        .forEach((u) => {
          const uid = String(u.id || u.username || '').trim();
          const uname = String(u.username || '').trim();
          if (!uid) return;
          const key = uid.toLowerCase();
          if (key === 'admin' || uname.toLowerCase() === 'admin') {
            recipientMap.set('admin', {
              id: uid,
              username: uname || 'admin',
              orgId: u.orgId || 'SYSTEM',
            });
          } else {
            recipientMap.set(key, {
              id: uid,
              username: uname,
              orgId: u.orgId || 'SYSTEM',
            });
          }
        });

      recipientMap.forEach((admin) => {
        const adminIdLower = admin.id.toLowerCase();
        const adminUnameLower = admin.username.toLowerCase();
        if (
          (actorIdLower && adminIdLower === actorIdLower) ||
          (actorUnameLower && adminUnameLower && adminUnameLower === actorUnameLower)
        ) {
          return;
        }
        NotificationService.sendDocumentNotification({
          type: 'WORKFLOW',
          action: 'SUBMIT',
          module: 'PROJECTS',
          targetModuleTab: 'governance',
          item: {
            id: params.project.id,
            projectId: params.project.id,
            title: params.project.title,
            number: params.project.contractNumber,
            targetSubTab: 'governance',
            targetModuleTab: 'governance',
          },
          actor: actorObj,
          targetUserId: admin.id,
          targetOrgId: admin.orgId || 'SYSTEM',
          documentTitle: params.documentTitle,
          documentCode: params.project.contractNumber || `PRJ-${params.project.id}`,
          message: params.message,
          priority: params.priority || 'HIGH',
        });
      });
    } catch (e) {
      console.error('Failed to notify system admins:', e);
    }
  },

  notifyUserByIdOrUsername: (params: {
    actor: SystemUser | any;
    targetUserId?: string;
    targetUsername?: string;
    project: Pick<Project, 'id' | 'title' | 'contractNumber'>;
    documentTitle: string;
    message: string;
    action?: 'APPROVE' | 'REJECT';
    targetSubTab?: 'registry' | 'my_requests';
  }) => {
    try {
      const allUsers = SystemAdminService.getUsers();
      const target = allUsers.find(
        (u) =>
          (params.targetUserId && String(u.id) === String(params.targetUserId)) ||
          (params.targetUsername &&
            String(u.username || '').toLowerCase() === String(params.targetUsername).toLowerCase()),
      );
      const resolvedTargetId = target?.id || params.targetUserId || params.targetUsername || '';
      if (!resolvedTargetId) return;
      const actorIdLower = String(params.actor?.id || '').trim().toLowerCase();
      const actorUnameLower = String(params.actor?.username || '').trim().toLowerCase();
      if (
        resolvedTargetId.toLowerCase() === actorIdLower ||
        (target?.username && target.username.toLowerCase() === actorUnameLower)
      ) {
        return;
      }
      const resolvedSubTab = params.targetSubTab || 'registry';
      NotificationService.sendDocumentNotification({
        type: 'WORKFLOW',
        action: params.action || 'APPROVE',
        module: 'PROJECTS',
        targetModuleTab: resolvedSubTab,
        item: {
          id: params.project.id,
          projectId: params.project.id,
          title: params.project.title,
          number: params.project.contractNumber,
          targetSubTab: resolvedSubTab,
          targetModuleTab: resolvedSubTab,
        },
        actor: params.actor,
        targetUserId: resolvedTargetId,
        targetOrgId: target?.orgId || '',
        documentTitle: params.documentTitle,
        documentCode: params.project.contractNumber || `PRJ-${params.project.id}`,
        message: params.message,
        priority: 'HIGH',
      });
    } catch (e) {
      console.error('Failed to notify contract requester:', e);
    }
  },

  submitChangeRequest: (params: {
    project: Project;
    requestType: ContractChangeRequestType;
    actor: SystemUser | any;
    reason: string;
    diffs: ContractFieldDiff[];
    proposedProject?: Project;
    proposedSyncPayload?: ContractChangeRequest['proposedSyncPayload'];
  }): { ok: boolean; request?: ContractChangeRequest; error?: string } => {
    const existing = ContractGovernanceService.getPendingRequestForProject(
      params.project.id,
      params.requestType,
    );
    if (existing) {
      return {
        ok: false,
        error:
          params.requestType === 'EDIT'
            ? 'برای این قرارداد هم‌اکنون یک درخواست ویرایش در انتظار بررسی مدیر کل ثبت شده است. تا تعیین تکلیف آن امکان ثبت درخواست جدید وجود ندارد.'
            : 'برای این قرارداد هم‌اکنون یک درخواست تغییر وضعیت در انتظار بررسی مدیر کل وجود دارد.',
      };
    }

    const actorName = params.actor?.fullName || params.actor?.username || 'مدیر پروژه';
    const actorUsername = params.actor?.username || 'user';
    const request: ContractChangeRequest = {
      id: `creq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      projectId: params.project.id,
      contractNumber: params.project.contractNumber || `PRJ-${params.project.id}`,
      projectTitle: params.project.title,
      requestType: params.requestType,
      status: 'PENDING',
      requestedByUserId: params.actor?.id,
      requestedByUsername: actorUsername,
      requestedByName: actorName,
      requestedByRole: params.actor?.jobTitle || params.actor?.jobLevel || params.actor?.role,
      requestedAt: Date.now(),
      requestedShamsiDate: getTodayShamsi(),
      reason: params.reason.trim(),
      diffs: params.diffs,
      proposedProject: params.proposedProject,
      proposedSyncPayload: params.proposedSyncPayload,
    };

    const list = ContractGovernanceService.getChangeRequests();
    ContractGovernanceService.saveChangeRequests([request, ...list]);

    const actionText =
      params.requestType === 'EDIT'
        ? `درخواست ویرایش پیمان (${params.diffs.length.toLocaleString('fa-IR')} فیلد تغییریافته)`
        : params.requestType === 'ARCHIVE'
          ? 'درخواست بایگانی کردن پیمان'
          : 'درخواست بازگردانی پیمان از بایگانی';

    ContractGovernanceService.appendAuditRecord({
      projectId: params.project.id,
      contractNumber: request.contractNumber,
      projectTitle: params.project.title,
      eventType: 'EDIT_REQUEST_SUBMITTED',
      actorUsername,
      actorName,
      actorRole: request.requestedByRole,
      summary: `${actionText} برای بررسی به مدیر کل سیستم ارسال شد.`,
      reason: request.reason,
      diffs: params.diffs,
      requestId: request.id,
    });

    ContractGovernanceService.notifySystemAdmins({
      actor: params.actor,
      project: params.project,
      documentTitle: `${actionText} — ${params.project.title}`,
      message: `${actorName} ${actionText} برای قرارداد «${params.project.title}» (${request.contractNumber}) ارسال کرد. علت: ${request.reason}`,
      priority: 'HIGH',
    });

    return { ok: true, request };
  },

  resolveChangeRequest: (
    requestId: string,
    decision: 'APPROVED' | 'REJECTED',
    adminUser: SystemUser | any,
    reviewNote?: string,
  ): ContractChangeRequest | null => {
    const list = ContractGovernanceService.getChangeRequests();
    const target = list.find((r) => r.id === requestId);
    if (!target || target.status !== 'PENDING') return null;

    const adminName = adminUser?.fullName || adminUser?.username || 'مدیر کل سیستم';
    const updatedReq: ContractChangeRequest = {
      ...target,
      status: decision,
      reviewedByUsername: adminUser?.username || 'admin',
      reviewedByName: adminName,
      reviewedAt: Date.now(),
      reviewedShamsiDate: getTodayShamsi(),
      reviewNote: reviewNote?.trim() || undefined,
    };

    ContractGovernanceService.saveChangeRequests(
      list.map((r) => (r.id === requestId ? updatedReq : r)),
    );

    const eventType: ContractChangeAuditRecord['eventType'] =
      target.requestType === 'EDIT'
        ? decision === 'APPROVED'
          ? 'EDIT_REQUEST_APPROVED'
          : 'EDIT_REQUEST_REJECTED'
        : target.requestType === 'ARCHIVE'
          ? decision === 'APPROVED'
            ? 'ARCHIVE_REQUEST_APPROVED'
            : 'ARCHIVE_REQUEST_REJECTED'
          : decision === 'APPROVED'
            ? 'RESTORE_REQUEST_APPROVED'
            : 'RESTORE_REQUEST_REJECTED';

    ContractGovernanceService.appendAuditRecord({
      projectId: target.projectId,
      contractNumber: target.contractNumber,
      projectTitle: target.projectTitle,
      eventType,
      actorUsername: target.requestedByUsername,
      actorName: target.requestedByName,
      actorRole: target.requestedByRole,
      reviewedByName: adminName,
      summary:
        decision === 'APPROVED'
          ? `درخواست ${target.requestType === 'EDIT' ? 'ویرایش' : target.requestType === 'ARCHIVE' ? 'بایگانی' : 'بازگردانی'} توسط ${adminName} تأیید و روی پیمان اعمال شد.`
          : `درخواست ${target.requestType === 'EDIT' ? 'ویرایش' : target.requestType === 'ARCHIVE' ? 'بایگانی' : 'بازگردانی'} توسط ${adminName} رد شد.`,
      reason: target.reason,
      reviewNote: updatedReq.reviewNote,
      diffs: target.diffs,
      requestId: target.id,
    });

    ContractGovernanceService.notifyUserByIdOrUsername({
      actor: adminUser,
      targetUserId: target.requestedByUserId,
      targetUsername: target.requestedByUsername,
      project: {
        id: target.projectId,
        title: target.projectTitle,
        contractNumber: target.contractNumber,
      },
      documentTitle:
        decision === 'APPROVED'
          ? `تأیید درخواست تغییر پیمان — ${target.projectTitle}`
          : `رد درخواست تغییر پیمان — ${target.projectTitle}`,
      message:
        decision === 'APPROVED'
          ? `درخواست شما برای پیمان «${target.projectTitle}» توسط مدیر کل سیستم تأیید و اعمال شد.`
          : `درخواست شما برای پیمان «${target.projectTitle}» توسط مدیر کل سیستم رد شد.${updatedReq.reviewNote ? ` علت: ${updatedReq.reviewNote}` : ''}`,
      action: decision === 'APPROVED' ? 'APPROVE' : 'REJECT',
      targetSubTab: 'my_requests',
    });

    return updatedReq;
  },

  /**
   * Builds an Official A4 Print / PDF Change Audit Report strictly for SYSTEM_ADMIN.
   */
  buildContractChangeAuditReportParts: (
    records: ContractChangeAuditRecord[],
    filterSummary: string,
    orientation: OfficialPrintOrientation = 'landscape',
    referenceProject?: Project,
  ): OfficialEstimateReportParts => {
    const totalEvents = records.length;
    const totalFieldDiffs = records.reduce((s, r) => s + (r.diffs?.length || 0), 0);
    const approvedCount = records.filter(
      (r) =>
        r.eventType === 'CONTRACT_APPROVED' ||
        r.eventType === 'EDIT_REQUEST_APPROVED' ||
        r.eventType === 'ARCHIVE_REQUEST_APPROVED' ||
        r.eventType === 'RESTORE_REQUEST_APPROVED',
    ).length;
    const rejectedCount = records.filter(
      (r) =>
        r.eventType === 'CONTRACT_REJECTED' ||
        r.eventType === 'EDIT_REQUEST_REJECTED' ||
        r.eventType === 'ARCHIVE_REQUEST_REJECTED' ||
        r.eventType === 'RESTORE_REQUEST_REJECTED',
    ).length;
    const directAdminCount = records.filter(
      (r) =>
        r.eventType === 'DIRECT_EDIT' ||
        r.eventType === 'DIRECT_ARCHIVE' ||
        r.eventType === 'DIRECT_RESTORE' ||
        r.eventType === 'HARD_DELETE',
    ).length;

    const rowsHtml = records
      .map((rec, idx) => {
        const diffItemsHtml =
          rec.diffs && rec.diffs.length > 0
            ? rec.diffs
                .map(
                  (d) => `
                <div style="padding:3px 0; border-bottom:1px dashed #e2e8f0; font-size:9.5px; line-height:1.6;">
                  <strong>[${escapeHtml(d.sectionLabel)}] ${escapeHtml(d.fieldLabel)}:</strong>
                  <span style="color:#b91c1c; text-decoration:line-through; margin-left:4px;">${escapeHtml(d.oldValue)}</span>
                  <span style="color:#64748b; font-weight:700;">←</span>
                  <span style="color:#047857; font-weight:700; margin-right:4px;">${escapeHtml(d.newValue)}</span>
                </div>
              `,
                )
                .join('')
            : `<span style="color:#64748b; font-size:9.5px;">${escapeHtml(rec.summary)}</span>`;

        return `
          <tr>
            <td class="center-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
            <td class="center-cell" style="white-space:nowrap;">${escapeHtml(rec.shamsiDate)}${rec.timeText ? `<br/><span style="font-size:8.5px;color:#64748b;">${escapeHtml(rec.timeText)}</span>` : ''}</td>
            <td class="desc-cell">
              <strong>${escapeHtml(rec.projectTitle)}</strong><br/>
              <span class="mono-code" style="font-size:9px; color:#b45309;">${escapeHtml(rec.contractNumber)}</span>
            </td>
            <td class="center-cell"><strong>${escapeHtml(getAuditEventTypeLabel(rec.eventType))}</strong></td>
            <td class="center-cell">
              ${escapeHtml(rec.actorName)}
              ${rec.reviewedByName ? `<br/><span style="font-size:8.5px;color:#0f766e;">تأیید/بررسی: ${escapeHtml(rec.reviewedByName)}</span>` : ''}
            </td>
            <td class="desc-cell">
              ${diffItemsHtml}
              ${rec.reason ? `<div style="margin-top:3px; font-size:9px; color:#475569;"><strong>علت درخواست:</strong> ${escapeHtml(rec.reason)}</div>` : ''}
              ${rec.reviewNote ? `<div style="margin-top:2px; font-size:9px; color:#9a3412;"><strong>یادداشت مدیر کل:</strong> ${escapeHtml(rec.reviewNote)}</div>` : ''}
            </td>
          </tr>
        `;
      })
      .join('');

    const innerSectionsHtml = `
      <section class="keep-together block-gap">
        <div class="section-bar">۱. خلاصه مدیریتی حسابرسی تغییرات قراردادها (گزارش محرمانه مدیر کل سیستم)</div>
        <table class="formal-table compact-table">
          <tbody>
            <tr>
              <td class="spec-lbl">محدوده فیلتر گزارش</td>
              <td class="spec-val strong">${escapeHtml(filterSummary || 'کل قراردادهای سامانه')}</td>
              <td class="spec-lbl">تعداد کل رخدادهای ثبت‌شده</td>
              <td class="spec-val strong">${totalEvents.toLocaleString('fa-IR')} رخداد (${totalFieldDiffs.toLocaleString('fa-IR')} تغییر جزئی فیلد)</td>
            </tr>
            <tr>
              <td class="spec-lbl">درخواست‌های تأییدشده / ردشده</td>
              <td class="spec-val">تأییدشده: ${approvedCount.toLocaleString('fa-IR')} | ردشده: ${rejectedCount.toLocaleString('fa-IR')}</td>
              <td class="spec-lbl">اقدامات مستقیم مدیر کل</td>
              <td class="spec-val">${directAdminCount.toLocaleString('fa-IR')} مورد</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="block-gap">
        <div class="section-bar">۲. ریز گزارش دقیق تغییرات، درخواست‌ها و تفاوت مقادیر (مقدار قبلی ← مقدار جدید)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:32px;">ردیف</th>
              <th style="width:76px;">تاریخ و زمان</th>
              <th style="width:140px;">پیمان و شماره قرارداد</th>
              <th style="width:115px;">نوع رخداد حاکمیتی</th>
              <th style="width:105px;">اقدام‌کننده / بررسی‌کننده</th>
              <th>جزئیات دقیق تغییرات (بخش · فیلد · مقدار قبلی ← مقدار جدید)</th>
            </tr>
          </thead>
          <tbody>
            ${
              rowsHtml ||
              '<tr><td colspan="6" class="center-cell">هیچ رخداد تغییری در بازه فیلترشده ثبت نشده است.</td></tr>'
            }
          </tbody>
        </table>
      </section>
    `;

    const dummyProject: Project = referenceProject || ({
      id: 'all',
      title: 'گزارش جامع حسابرسی تغییرات قراردادها',
      contractNumber: `AUDIT-${getTodayShamsi().replace(/\//g, '')}`,
      employerName: 'مدیریت کل سامانه همیار',
      consultantName: 'واحد حاکمیت و کنترل پروژه',
      contractorName: 'کل پیمانکاران',
      status: 'ACTIVE',
      startDate: getTodayShamsi(),
      endDate: getTodayShamsi(),
      siteDeliveryDate: getTodayShamsi(),
      contractType: 'فهرست بهایی',
      priceLists: [],
      initialBudget: 0,
      resources: [],
    } as Project);

    return assembleOfficialReportParts({
      project: dummyProject,
      reportTitle: 'گزارش رسمی حسابرسی تغییرات و مجوزهای قراردادها (انحصاری مدیر کل سیستم)',
      subTitle: `محدوده گزارش: ${filterSummary || 'کل قراردادها'} | تاریخ تهیه: ${getTodayShamsi()}`,
      docCode: `GOV-AUDIT-${getTodayShamsi().replace(/\//g, '')}`,
      scopeText: 'گزارش حاکمیتی مدیر کل سیستم',
      orientation,
      innerSectionsHtml,
      signatories: [],
    });
  },

  /**
   * Exports exact field-level change audit log to Excel strictly for SYSTEM_ADMIN.
   */
  exportContractChangeAuditExcel: (records: ContractChangeAuditRecord[]): void => {
    const rows: Record<string, any>[] = [];
    records.forEach((rec, idx) => {
      if (rec.diffs && rec.diffs.length > 0) {
        rec.diffs.forEach((d) => {
          rows.push({
            'ردیف رخداد': idx + 1,
            'تاریخ شمسی': rec.shamsiDate,
            'ساعت': rec.timeText || '',
            'شماره قرارداد': rec.contractNumber,
            'عنوان قرارداد': rec.projectTitle,
            'نوع رخداد': getAuditEventTypeLabel(rec.eventType),
            'درخواست‌کننده / اقدام‌کننده': rec.actorName,
            'تأیید / بررسی‌کننده': rec.reviewedByName || '—',
            'بخش تغییریافته': d.sectionLabel,
            'فیلد تغییریافته': d.fieldLabel,
            'نوع تغییر': d.changeType === 'ADDED' ? 'افزوده‌شده' : d.changeType === 'REMOVED' ? 'حذف‌شده' : 'ویرایش‌شده',
            'مقدار قبلی': d.oldValue,
            'مقدار جدید': d.newValue,
            'علت درخواست': rec.reason || '',
            'یادداشت مدیر کل': rec.reviewNote || '',
          });
        });
      } else {
        rows.push({
          'ردیف رخداد': idx + 1,
          'تاریخ شمسی': rec.shamsiDate,
          'ساعت': rec.timeText || '',
          'شماره قرارداد': rec.contractNumber,
          'عنوان قرارداد': rec.projectTitle,
          'نوع رخداد': getAuditEventTypeLabel(rec.eventType),
          'درخواست‌کننده / اقدام‌کننده': rec.actorName,
          'تأیید / بررسی‌کننده': rec.reviewedByName || '—',
          'بخش تغییریافته': 'عمومی',
          'فیلد تغییریافته': '—',
          'نوع تغییر': 'رخداد حاکمیتی',
          'مقدار قبلی': '—',
          'مقدار جدید': rec.summary,
          'علت درخواست': rec.reason || '',
          'یادداشت مدیر کل': rec.reviewNote || '',
        });
      }
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!views'] = [{ rightToLeft: true }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'گزارش تغییرات قراردادها');
    XLSX.writeFile(wb, `Contract_Change_Audit_${getTodayShamsi().replace(/\//g, '-')}.xlsx`);
  },
};
