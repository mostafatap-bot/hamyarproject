import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileText,
  FolderKanban,
  History,
  Printer,
  Scale,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  ContractChangeAuditRecord,
  ContractChangeRequest,
  ContractWarranty,
  Project,
} from '../../types';
import {
  computeContractEvmSnapshot,
  computeGuaranteeAndRetentionStatus,
  ContractLegalFinancials,
  isRevisionApproved,
} from '../../services/contractLegalMetricsService';
import { getAuditEventTypeLabel } from '../../services/contractGovernanceService';
import {
  getUnbudgetedBasePolicyLabel,
  resolveUnbudgetedBasePriceListPolicy,
} from '../../services/minutesMetreService';
import {
  PortfolioCurrency,
  ProjectTimeEvmMetrics,
  WarrantyStatusInfo,
} from './ContractsPortfolioView';
import { rollupHierarchyAmounts } from '../../src/utils/cpmAndBoqWbsEngine';

const getCbsAdjustmentModeFa = (mode?: string, isAdjustable?: boolean): string => {
  if (mode === 'FORMULA_BASED') return 'فرمول تعدیل اختصاصی EPC';
  if (mode === 'INDEX_BASED') return 'شاخص‌های تعدیل سازمان برنامه (نشریه ۱۷۳۰۷۳)';
  if (mode === 'FIXED_NO_ADJUSTMENT') return 'مقطوع / فاقد تعدیل';
  return isAdjustable ? 'مشمول تعدیل (شاخص‌های رسمی)' : 'مقطوع / فاقد تعدیل';
};

type DrawerTab = 'overview' | 'financial' | 'warranties' | 'wbs' | 'governance';

interface Contract360DrawerProps {
  project: Project;
  fin: ContractLegalFinancials;
  tm: ProjectTimeEvmMetrics;
  isSystemAdmin: boolean;
  canCreate: boolean;
  changeRequests: ContractChangeRequest[];
  auditRecords: ContractChangeAuditRecord[];
  normalizeCurrencyUnit: (raw?: string) => PortfolioCurrency;
  getContractTypeLabel: (type?: string) => string;
  getContractStatusMeta: (status?: string) => { label: string; dotClass: string; textClass: string };
  getWarrantyStatusInfo: (w: ContractWarranty) => WarrantyStatusInfo;
  resolveParticipatingOrgs: (p: Project) => {
    employerOrg?: { name: string } | null;
    contractorOrg?: { name: string } | null;
    consultantOrg?: { name: string } | null;
  };
  onClose: () => void;
  onEditProject: (p: Project) => void;
  onPrintProject: (p: Project) => void;
  onExportBackup?: (p: Project) => void;
}

const getWarrantyTypeFa = (type?: string): string => {
  switch (type) {
    case 'PERFORMANCE_BOND':
      return 'ضمانت‌نامه انجام تعهدات';
    case 'ADVANCE_PAYMENT':
      return 'ضمانت‌نامه پیش‌پرداخت';
    case 'INSURANCE_CAR':
      return 'بیمه تمام‌خطر پیمانکاران (CAR)';
    case 'THIRD_PARTY_INSURANCE':
      return 'بیمه مسئولیت مدنی و شخص ثالث';
    case 'BID_BOND':
      return 'ضمانت‌نامه شرکت در مناقصه';
    default:
      return 'ضمانت‌نامه استرداد کسورات';
  }
};

const getRevisionTypeFa = (type?: string): string => {
  switch (type) {
    case 'TIME_EXTENSION':
      return 'تمدید مدت پیمان';
    case 'PRICE_ADJUSTMENT':
      return 'تعدیل آحاد بها';
    case 'SCOPE_CHANGE':
      return 'تغییر مقادیر / کار جدید';
    default:
      return 'الحاقیه قراردادی';
  }
};

export const Contract360Drawer: React.FC<Contract360DrawerProps> = ({
  project,
  fin,
  tm,
  isSystemAdmin,
  canCreate,
  changeRequests,
  auditRecords,
  normalizeCurrencyUnit,
  getContractTypeLabel,
  getContractStatusMeta,
  getWarrantyStatusInfo,
  resolveParticipatingOrgs,
  onClose,
  onEditProject,
  onPrintProject,
  onExportBackup,
}) => {
  const [activeTab, setActiveTab] = useState<DrawerTab>('overview');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const cur = normalizeCurrencyUnit(project.currency);
  const statusMeta = getContractStatusMeta(project.status);
  const linkedOrgs = resolveParticipatingOrgs(project);
  const guarantee = useMemo(
    () => computeGuaranteeAndRetentionStatus(project, fin),
    [project, fin]
  );
  const evm = useMemo(
    () => computeContractEvmSnapshot(fin, tm.plannedProgress, tm.actualProgress),
    [fin, tm.plannedProgress, tm.actualProgress]
  );

  const isCbsContract = fin.canonicalType === 'CBS';
  const isLumpSumContract = fin.canonicalType === 'LUMP_SUM';
  const isCostPlusContract = fin.canonicalType === 'COST_PLUS';
  const cbsTerms = project.cbsTerms;
  const lumpSumTerms = project.lumpSumTerms;
  const costPlusTerms = project.costPlusTerms;

  const financialCbsList = useMemo(() => project.cbsMapping || [], [project.cbsMapping]);
  const cbsRollup = useMemo(
    () =>
      rollupHierarchyAmounts(
        financialCbsList.map((row) => ({ ...row, cbsCode: row.cbsCode || row.wbsCode || '' })),
        (row) => Number(row.allocatedAmount) || 0
      ),
    [financialCbsList]
  );

  const wbsList = useMemo(
    () =>
      project.wbsScheduleMapping && project.wbsScheduleMapping.length > 0
        ? project.wbsScheduleMapping
        : isCbsContract || isLumpSumContract || isCostPlusContract
          ? []
          : project.cbsMapping || [],
    [project.wbsScheduleMapping, project.cbsMapping, isCbsContract, isLumpSumContract, isCostPlusContract]
  );

  const projectRequests = useMemo(
    () => changeRequests.filter((r) => String(r.projectId) === String(project.id)),
    [changeRequests, project.id]
  );

  const projectAudits = useMemo(
    () => auditRecords.filter((a) => String(a.projectId) === String(project.id)),
    [auditRecords, project.id]
  );

  const approvalSummary =
    project.approvalStatus === 'PENDING_APPROVAL'
      ? 'در انتظار تأیید نهایی مدیر کل سیستم'
      : project.approvalStatus === 'REJECTED'
        ? `برگشت جهت اصلاح${project.rejectionReason ? ` — ${project.rejectionReason}` : ''}`
        : project.approvedBy
          ? `تأیید و ابلاغ‌شده توسط ${project.approvedBy}${project.approvedShamsiDate ? ` (${project.approvedShamsiDate})` : ''}`
          : 'تأیید و ابلاغ‌شده';

  const tabs: { id: DrawerTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'خلاصه و ارکان', icon: <Building2 size={13} /> },
    { id: 'financial', label: 'مالی و سقف قانونی', icon: <Scale size={13} /> },
    { id: 'warranties', label: 'تضامین و ماده ۳۵', icon: <ShieldCheck size={13} /> },
    {
      id: 'wbs',
      label: isCbsContract
        ? 'الحاقیه و CBS/WBS'
        : isLumpSumContract
          ? 'الحاقیه و مراحل / WBS'
          : isCostPlusContract
            ? 'الحاقیه و بودجه / WBS'
            : 'الحاقیه و WBS',
      icon: <FolderKanban size={13} />,
    },
    { id: 'governance', label: 'سابقه حاکمیت', icon: <History size={13} /> },
  ];

  const isArchived = project.status === 'ARCHIVED';

  return (
    <div
      className="fixed inset-0 z-[85] bg-stone-950/50 backdrop-blur-[2px] flex justify-end animate-fadeIn"
      dir="rtl"
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl h-full bg-white dark:bg-slate-900 border-r border-stone-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        aria-label="پرونده ۳۶۰ درجه قرارداد"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200 dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap text-[11px] font-bold text-stone-500 dark:text-slate-400">
              <span className="font-mono font-black text-amber-700 dark:text-amber-400">
                {project.contractNumber || `PRJ-${project.id}`}
              </span>
              <span aria-hidden="true">·</span>
              <span>{getContractTypeLabel(project.contractType)}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-black ${statusMeta.textClass}`}>{statusMeta.label}</span>
              <span aria-hidden="true">·</span>
              <span className="text-stone-400 dark:text-slate-500">نمای ۳۶۰ درجه (فقط خواندنی)</span>
            </div>
            <h3 className="text-base font-black text-stone-900 dark:text-white leading-snug">
              {project.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-stone-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            aria-label="بستن پرونده"
          >
            <X size={18} />
          </button>
        </div>

        {/* Action & Tab Bar */}
        <div className="px-6 py-2.5 border-b border-stone-100 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1 overflow-x-auto">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950'
                    : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-200/60 dark:hover:bg-slate-800'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onPrintProject(project)}
              className="px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-stone-50 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Printer size={13} />
              <span>چاپ A4</span>
            </button>
            {isSystemAdmin && onExportBackup && (
              <button
                type="button"
                onClick={() => onExportBackup(project)}
                className="px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-stone-50 dark:hover:bg-slate-700 text-amber-800 dark:text-amber-300 text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download size={13} />
                <span>پشتیبان</span>
              </button>
            )}
            {canCreate && !isArchived && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditProject(project);
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Edit3 size={13} />
                <span>
                  {!isSystemAdmin &&
                  project.approvalStatus !== 'PENDING_APPROVAL' &&
                  project.approvalStatus !== 'REJECTED'
                    ? 'درخواست ویرایش'
                    : 'ویرایش پرونده'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 text-right">
          {activeTab === 'overview' && (
            <>
              {/* Key KPIs Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-stone-200/80 dark:bg-slate-800 border border-stone-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="bg-white dark:bg-slate-900 p-3.5 space-y-1">
                  <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">سقف جاری پیمان</div>
                  <div className="text-sm font-black font-mono text-stone-900 dark:text-white tabular-nums">
                    {fin.currentCeiling.toLocaleString('fa-IR')}
                  </div>
                  <div className="text-[10px] font-bold text-stone-400 dark:text-slate-500">{cur}</div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-3.5 space-y-1">
                  <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">کارکرد تأییدشده نهایی</div>
                  <div className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {fin.certifiedWork.toLocaleString('fa-IR')}
                  </div>
                  <div className="text-[10px] font-bold text-stone-400 dark:text-slate-500 tabular-nums">
                    {fin.inProgressWork > 0
                      ? `+${fin.inProgressWork.toLocaleString('fa-IR')} در جریان`
                      : `مانده: ${fin.remainingBacklog.toLocaleString('fa-IR')}`}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-3.5 space-y-1">
                  <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">پیشرفت واقعی / برنامه</div>
                  <div className="text-sm font-black font-mono text-stone-900 dark:text-white tabular-nums">
                    {tm.actualProgress}٪ / {tm.plannedProgress}٪
                  </div>
                  <div className="text-[10px] font-mono font-black text-amber-700 dark:text-amber-400 tabular-nums">
                    SPI {tm.spi} · CPI {evm.cpi !== null ? evm.cpi : '—'}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-3.5 space-y-1">
                  <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">وضعیت قانونی سقف</div>
                  <div
                    className={`text-sm font-black font-mono tabular-nums ${
                      fin.isOver25
                        ? 'text-rose-600 dark:text-rose-400'
                        : fin.isNear25
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {fin.ceilingSummaryText}
                  </div>
                  <div className="text-[10px] font-bold text-stone-400 dark:text-slate-500 truncate">
                    {fin.legalShortBadge}
                  </div>
                </div>
              </div>

              {/* Governance & Approval Lineage */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-black text-stone-900 dark:text-white pb-1.5 border-b border-stone-100 dark:border-slate-800">
                  وضعیت حاکمیتی و چارچوب حقوقی پیمان
                </h4>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-stone-500 dark:text-slate-400 font-bold">وضعیت تأیید و ابلاغ:</dt>
                    <dd className="font-black text-stone-900 dark:text-white text-left">{approvalSummary}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-stone-500 dark:text-slate-400 font-bold">آیین‌نامه حاکم:</dt>
                    <dd className="font-bold text-stone-800 dark:text-slate-200 text-left">{fin.legalFrameworkLabel}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-stone-500 dark:text-slate-400 font-bold">محل اجرا / کارگاه:</dt>
                    <dd className="font-bold text-stone-800 dark:text-slate-200 text-left">{project.location || 'ثبت نشده'}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-stone-500 dark:text-slate-400 font-bold">وضعیت تعدیل:</dt>
                    <dd className="font-bold text-stone-800 dark:text-slate-200 text-left">
                      {fin.isAdjustmentAllowed
                        ? `مشمول تعدیل (${project.adjustmentBaseQuarter || '—'} ${project.adjustmentBaseYear || ''})`
                        : 'فاقد تعدیل'}
                    </dd>
                  </div>
                  {!['CBS', 'LUMP_SUM', 'COST_PLUS'].includes(String(project.contractType || '').toUpperCase()) && (
                    <div className="flex justify-between gap-2 sm:col-span-2 pt-1 border-t border-stone-100 dark:border-slate-800/80">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">
                        اقلام فهرست‌بهای پایه خارج از برآورد:
                      </dt>
                      <dd className="font-bold text-stone-800 dark:text-slate-200 text-left">
                        {getUnbudgetedBasePolicyLabel(resolveUnbudgetedBasePriceListPolicy(project))}
                        {project.unitPriceTerms?.clauseReference
                          ? ` (${project.unitPriceTerms.clauseReference})`
                          : ''}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              {/* Circular 5490 EPC / CBS Specialized Legal & Technical Terms */}
              {isCbsContract && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-black text-stone-900 dark:text-white pb-1.5 border-b border-stone-100 dark:border-slate-800">
                    ضوابط تخصصی پیمان EPC / CBS (نشریه ۵۴۹۰)
                  </h4>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs tabular-nums">
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">سقف دستورات تغییر (ماده ۲۲):</dt>
                      <dd className="font-mono font-black text-amber-700 dark:text-amber-400 text-left">
                        ±{fin.maxVariationCeilingPct}٪
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">سقف خسارت تأخیر (LD Cap):</dt>
                      <dd className="font-mono font-black text-stone-900 dark:text-white text-left">
                        {cbsTerms?.liquidatedDamagesCapPercent ?? 10}٪ مبلغ پیمان
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">روش تعدیل آحاد بها:</dt>
                      <dd className="font-bold text-stone-800 dark:text-slate-200 text-left">
                        {getCbsAdjustmentModeFa(cbsTerms?.adjustmentIndexType, fin.isAdjustmentAllowed)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">بخش ارزی پیمان:</dt>
                      <dd className="font-mono font-bold text-stone-800 dark:text-slate-200 text-left">
                        {cbsTerms?.hasForeignCurrencyPortion
                          ? `${cbsTerms.foreignCurrencyCode || 'EUR'}${
                              cbsTerms.baseExchangeRate
                                ? ` · نرخ مبنا: ${Number(cbsTerms.baseExchangeRate).toLocaleString('fa-IR')}`
                                : ''
                            }`
                          : 'تمام‌ریالی (فاقد بخش ارزی)'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 sm:col-span-2 pt-1 border-t border-stone-100 dark:border-slate-800/80">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">نرخ تفکیکی بیمه تأمین اجتماعی (E / P / C):</dt>
                      <dd className="font-mono font-bold text-stone-800 dark:text-slate-200 text-left">
                        مهندسی (E): {cbsTerms?.engineeringInsurancePercent !== undefined ? `${cbsTerms.engineeringInsurancePercent}٪` : `${fin.insurancePct}٪`}
                        {' · '}
                        تدارکات (P): {cbsTerms?.procurementInsurancePercent !== undefined ? `${cbsTerms.procurementInsurancePercent}٪` : `${fin.insurancePct}٪`}
                        {' · '}
                        اجرا (C): {cbsTerms?.constructionInsurancePercent !== undefined ? `${cbsTerms.constructionInsurancePercent}٪` : `${fin.insurancePct}٪`}
                      </dd>
                    </div>
                    {cbsTerms?.adjustmentFormulaNotes && (
                      <div className="flex justify-between gap-2 sm:col-span-2 pt-1 border-t border-stone-100 dark:border-slate-800/80">
                        <dt className="text-stone-500 dark:text-slate-400 font-bold shrink-0">فرمول / ضابطه تعدیل:</dt>
                        <dd className="font-bold text-stone-700 dark:text-slate-300 text-left">
                          {cbsTerms.adjustmentFormulaNotes}
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>
              )}

              {/* Lump-Sum Specialized Terms (Circular 6405) */}
              {isLumpSumContract && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-black text-stone-900 dark:text-white pb-1.5 border-b border-stone-100 dark:border-slate-800">
                    ضوابط تخصصی پیمان سرجمع (بخشنامه ۶۴۰۵)
                  </h4>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs tabular-nums">
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">مبنای قیمت‌گذاری تغییرات:</dt>
                      <dd className="font-bold text-stone-800 dark:text-slate-200 text-left">
                        {lumpSumTerms?.variationValuationBasis === 'CONTRACT_BREAKDOWN'
                          ? 'ریزبرآورد آنالیز پیمان'
                          : lumpSumTerms?.variationValuationBasis === 'AGREED_INVOICE'
                            ? 'فاکتور توافقی / استعلام بها'
                            : 'فهرست‌بهای پایه مرجع'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">فهرست‌بهای مرجع:</dt>
                      <dd className="font-bold text-stone-800 dark:text-slate-200 text-left">
                        {lumpSumTerms?.variationReferencePriceList || 'ثبت نشده'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">سقف مجاز تغییرات:</dt>
                      <dd className="font-mono font-black text-amber-700 dark:text-amber-400 text-left">
                        ±{Number(lumpSumTerms?.maxVariationCeilingPercent ?? fin.maxVariationCeilingPct)}٪
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">ضریب / پلاس‌ومینوس تغییرات:</dt>
                      <dd className="font-mono font-bold text-stone-800 dark:text-slate-200 text-left">
                        ضریب {Number(lumpSumTerms?.variationCoefficient ?? 1)} · {Number(lumpSumTerms?.variationPlusMinusPercent ?? 0)}٪
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">روش تعدیل سرجمع:</dt>
                      <dd className="font-bold text-stone-800 dark:text-slate-200 text-left">
                        {lumpSumTerms?.adjustmentType === 'INDEX_BASED'
                          ? 'شاخص کل سازمان برنامه'
                          : lumpSumTerms?.adjustmentType === 'FORMULA_BASED'
                            ? 'فرمول اختصاصی'
                            : 'مقطوع (فاقد تعدیل)'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">تعداد مراحل پرداخت:</dt>
                      <dd className="font-mono font-black text-stone-900 dark:text-white text-left">
                        {financialCbsList.length.toLocaleString('fa-IR')} مرحله
                      </dd>
                    </div>
                    {lumpSumTerms?.milestonePaymentPolicy && (
                      <div className="flex justify-between gap-2 sm:col-span-2 pt-1 border-t border-stone-100 dark:border-slate-800/80">
                        <dt className="text-stone-500 dark:text-slate-400 font-bold shrink-0">ضابطه پرداخت مراحل:</dt>
                        <dd className="font-bold text-stone-700 dark:text-slate-300 text-left">
                          {lumpSumTerms.milestonePaymentPolicy}
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>
              )}

              {/* Cost-Plus / Management Contracting Specialized Terms */}
              {isCostPlusContract && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-black text-stone-900 dark:text-white pb-1.5 border-b border-stone-100 dark:border-slate-800">
                    ضوابط تخصصی مدیریت پیمان (Cost-Plus / MC)
                  </h4>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs tabular-nums">
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">مدل حق‌الزحمه:</dt>
                      <dd className="font-bold text-stone-800 dark:text-slate-200 text-left">
                        {costPlusTerms?.feeModel === 'TIERED_BY_CATEGORY'
                          ? 'درصد تفکیکی بر اساس دسته هزینه'
                          : costPlusTerms?.feeModel === 'FIXED_FEE_PLUS_PERCENT'
                            ? 'ثابت ماهانه + درصد کارمزد'
                            : 'درصد واحد ثابت'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">نرخ حق‌الزحمه:</dt>
                      <dd className="font-mono font-black text-amber-700 dark:text-amber-400 text-left">
                        {costPlusTerms?.feeModel === 'TIERED_BY_CATEGORY'
                          ? `مصالح ${costPlusTerms.materialsFeePercent ?? 0}٪ · دستمزد ${costPlusTerms.laborSubcontractorFeePercent ?? 0}٪ · ماشین ${costPlusTerms.machineryEquipmentFeePercent ?? 0}٪`
                          : costPlusTerms?.feeModel === 'FIXED_FEE_PLUS_PERCENT'
                            ? `${costPlusTerms.baseManagementFeePercent ?? fin.managementFeePercent}٪ + ${Number(costPlusTerms.fixedMonthlyFeeAmount || 0).toLocaleString('fa-IR')} ${cur}/ماه`
                            : `${costPlusTerms?.baseManagementFeePercent ?? fin.managementFeePercent}٪`}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">سقف تضمین‌شده (GMP):</dt>
                      <dd className="font-mono font-black text-stone-900 dark:text-white text-left">
                        {fin.gmpCeiling > 0
                          ? `${fin.gmpCeiling.toLocaleString('fa-IR')} ${cur} (${fin.gmpUtilizationPct}٪)`
                          : 'تعیین نشده'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">تنخواه گردان / حد شارژ:</dt>
                      <dd className="font-mono font-bold text-stone-800 dark:text-slate-200 text-left">
                        {fin.revolvingFundAmount.toLocaleString('fa-IR')} {cur} ({Number(costPlusTerms?.revolvingFundReplenishPercent ?? 70)}٪)
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 sm:col-span-2 pt-1 border-t border-stone-100 dark:border-slate-800/80">
                      <dt className="text-stone-500 dark:text-slate-400 font-bold">مبنای کسور قانونی و VAT:</dt>
                      <dd className="font-black text-stone-900 dark:text-white text-left">
                        {costPlusTerms?.deductionsOnFeeOnly
                          ? 'صرفاً روی حق‌الزحمه مدیریت پیمان'
                          : 'روی کل ناخالص کارکرد (هزینه‌ها + حق‌الزحمه)'}
                      </dd>
                    </div>
                    {costPlusTerms?.reimbursableCostsPolicy && (
                      <div className="flex justify-between gap-2 sm:col-span-2 pt-1 border-t border-stone-100 dark:border-slate-800/80">
                        <dt className="text-stone-500 dark:text-slate-400 font-bold shrink-0">هزینه‌های قابل بازپرداخت:</dt>
                        <dd className="font-bold text-stone-700 dark:text-slate-300 text-left">
                          {costPlusTerms.reimbursableCostsPolicy}
                        </dd>
                      </div>
                    )}
                    {costPlusTerms?.nonReimbursableCostsPolicy && (
                      <div className="flex justify-between gap-2 sm:col-span-2 pt-1 border-t border-stone-100 dark:border-slate-800/80">
                        <dt className="text-stone-500 dark:text-slate-400 font-bold shrink-0">هزینه‌های غیرقابل بازپرداخت:</dt>
                        <dd className="font-bold text-stone-700 dark:text-slate-300 text-left">
                          {costPlusTerms.nonReimbursableCostsPolicy}
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>
              )}

              {/* Participating Organizations */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-black text-stone-900 dark:text-white pb-1.5 border-b border-stone-100 dark:border-slate-800">
                  ارکان سه‌گانه پیمان
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">کارفرما</div>
                    <div className="font-black text-stone-900 dark:text-white">
                      {project.employerName || linkedOrgs.employerOrg?.name || '—'}
                    </div>
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">پیمانکار</div>
                    <div className="font-black text-stone-900 dark:text-white">
                      {project.contractorName || linkedOrgs.contractorOrg?.name || '—'}
                    </div>
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">دستگاه نظارت / مشاور</div>
                    <div className="font-black text-stone-900 dark:text-white">
                      {project.consultantName || linkedOrgs.consultantOrg?.name || '—'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Timeline Milestones */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-black text-stone-900 dark:text-white pb-1.5 border-b border-stone-100 dark:border-slate-800 flex items-center gap-1.5">
                  <Calendar size={14} className="text-amber-600 dark:text-amber-400" />
                  <span>نقاط عطف زمانی پیمان</span>
                </h4>
                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs tabular-nums">
                  <div>
                    <dt className="text-[11px] font-bold text-stone-400 dark:text-slate-500">تاریخ ابلاغ</dt>
                    <dd className="font-mono font-black text-stone-800 dark:text-slate-100 mt-0.5">
                      {project.issueDate || project.startDate || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold text-stone-400 dark:text-slate-500">تحویل کارگاه</dt>
                    <dd className="font-mono font-black text-stone-800 dark:text-slate-100 mt-0.5">
                      {project.siteDeliveryDate || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold text-stone-400 dark:text-slate-500">مدت اولیه / تمدید مصوب</dt>
                    <dd className="font-mono font-black text-stone-800 dark:text-slate-100 mt-0.5">
                      {tm.initialDuration.toLocaleString('fa-IR')} روز
                      {tm.extensionDays > 0 ? ` (+${tm.extensionDays.toLocaleString('fa-IR')})` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold text-stone-400 dark:text-slate-500">پایان جاری پیمان</dt>
                    <dd className="font-mono font-black text-amber-700 dark:text-amber-400 mt-0.5">
                      {tm.currentEndDate || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold text-stone-400 dark:text-slate-500">تحویل موقت</dt>
                    <dd className="font-mono font-black text-stone-800 dark:text-slate-100 mt-0.5">
                      {project.tempDeliveryDate || 'انجام نشده'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold text-stone-400 dark:text-slate-500">تحویل قطعی</dt>
                    <dd className="font-mono font-black text-stone-800 dark:text-slate-100 mt-0.5">
                      {project.finalDeliveryDate || guarantee.expectedFinalDeliveryDate || 'انجام نشده'}
                    </dd>
                  </div>
                </dl>
              </div>
            </>
          )}

          {activeTab === 'financial' && (
            <>
              {/* Legal Ceiling Progress */}
              <div className="space-y-3 pb-4 border-b border-stone-100 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-black text-stone-900 dark:text-white">
                    کنترل سقف قانونی — {fin.legalFrameworkLabel}
                  </h4>
                  <span
                    className={`text-xs font-mono font-black tabular-nums ${
                      fin.isOver25
                        ? 'text-rose-600 dark:text-rose-400'
                        : fin.isNear25
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {fin.ceilingSummaryText}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-stone-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      fin.isOver25 ? 'bg-rose-500' : fin.isNear25 ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.min(100, fin.ceilingUsagePct)}%` }}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs tabular-nums pt-1">
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">مبلغ اولیه پیمان</div>
                    <div className="font-mono font-black text-stone-900 dark:text-white mt-0.5">
                      {fin.initialBudget.toLocaleString('fa-IR')} {cur}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">تغییرات مصوب (خالص)</div>
                    <div className="font-mono font-black text-stone-900 dark:text-white mt-0.5">
                      {fin.revisionsDelta >= 0 ? '+' : ''}
                      {fin.revisionsDelta.toLocaleString('fa-IR')} {cur}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">
                      {fin.canonicalType === 'COST_PLUS' ? 'سقف تضمین‌شده GMP' : 'سقف مجاز قانونی'}
                    </div>
                    <div className="font-mono font-black text-amber-700 dark:text-amber-400 mt-0.5">
                      {(fin.canonicalType === 'COST_PLUS' ? fin.gmpCeiling : fin.maxAllowedCeiling).toLocaleString('fa-IR')}{' '}
                      {cur}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">
                      {fin.canonicalType === 'COST_PLUS'
                        ? 'تنخواه کارگاهی / کارمزد'
                        : fin.showClauseC10
                          ? 'کار جدید بند ج (سقف ۱۰٪)'
                          : 'تعدیل ثبت‌شده'}
                    </div>
                    <div className="font-mono font-black text-stone-900 dark:text-white mt-0.5">
                      {fin.canonicalType === 'COST_PLUS'
                        ? `${fin.revolvingFundAmount.toLocaleString('fa-IR')} · ${fin.managementFeePercent}٪`
                        : fin.showClauseC10
                          ? `${fin.newWorkPct}٪ (${fin.newWorkDelta.toLocaleString('fa-IR')})`
                          : `${fin.adjustmentDelta.toLocaleString('fa-IR')} ${cur}`}
                    </div>
                  </div>
                </div>
              </div>

              {/* EVM & Billing Health */}
              <div className="space-y-3 pb-4 border-b border-stone-100 dark:border-slate-800">
                <h4 className="text-xs font-black text-stone-900 dark:text-white flex items-center gap-1.5">
                  <TrendingUp size={14} className="text-sky-600 dark:text-sky-400" />
                  <span>شاخص‌های ارزش کسب‌شده (EVM) و وضعیت صورت‌وضعیت‌ها</span>
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs tabular-nums">
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">ارزش کسب‌شده فیزیکی (EV)</div>
                    <div className="font-mono font-black text-stone-900 dark:text-white mt-0.5">
                      {evm.earnedValue.toLocaleString('fa-IR')} {cur}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">ارزش برنامه‌ای (PV)</div>
                    <div className="font-mono font-black text-stone-900 dark:text-white mt-0.5">
                      {evm.plannedValue.toLocaleString('fa-IR')} {cur}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">کارکرد تأییدشده نهایی (AC)</div>
                    <div className="font-mono font-black text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {evm.actualCertifiedCost.toLocaleString('fa-IR')} {cur}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">کارکرد در جریان رسیدگی (WIP)</div>
                    <div className="font-mono font-black text-amber-700 dark:text-amber-400 mt-0.5">
                      {evm.wipAmount.toLocaleString('fa-IR')} {cur}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">شکاف فیزیکی تأییدنشده (EV−AC)</div>
                    <div className="font-mono font-black text-stone-800 dark:text-slate-200 mt-0.5">
                      {evm.uncertifiedWorkGap.toLocaleString('fa-IR')} {cur}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">
                      شاخص هزینه (CPI · مبنای صورت‌وضعیت)
                    </div>
                    <div
                      className={`font-mono font-black mt-0.5 ${
                        evm.cpi === null
                          ? 'text-stone-400'
                          : evm.cpi >= 0.95
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : evm.cpi >= 0.85
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {evm.cpi !== null ? evm.cpi : 'بدون صورت‌وضعیت مصوب'}
                    </div>
                    {evm.billingCoverageRatio !== null && (
                      <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        نسبت پوشش صورت‌وضعیت (AC/EV): {Math.round(evm.billingCoverageRatio * 100)}٪
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Statutory Obligations (Separated Articles 34, 35, 36, 38 + VAT) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="text-xs font-black text-stone-900 dark:text-white">
                    تفکیک تضامین، کسورات قانونی و ارزش افزوده
                  </h4>
                  {fin.deductionsOnFeeOnly && (
                    <span className="text-[11px] font-black text-amber-700 dark:text-amber-400 tabular-nums">
                      مبنای کسور و VAT: صرفاً حق‌الزحمه ({Number(fin.statutoryDeductionBase || 0).toLocaleString('fa-IR')} {cur})
                    </span>
                  )}
                </div>
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] text-stone-500 dark:text-slate-400">
                      <th className="py-2 font-black">عنوان قانونی</th>
                      <th className="py-2 font-black text-center">نرخ</th>
                      <th className="py-2 font-black text-left">مبلغ مبنا ({cur})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800 tabular-nums">
                    <tr>
                      <td className="py-2.5 font-bold text-stone-800 dark:text-slate-200">ضمانت‌نامه انجام تعهدات (ماده ۳۴)</td>
                      <td className="py-2.5 text-center font-mono">{fin.performanceBondPct}٪</td>
                      <td className="py-2.5 text-left font-mono font-black">{fin.performanceBondAmount.toLocaleString('fa-IR')}</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 font-bold text-stone-800 dark:text-slate-200">کسور سپرده حسن انجام کار (ماده ۳۵)</td>
                      <td className="py-2.5 text-center font-mono">{fin.retentionPct}٪</td>
                      <td className="py-2.5 text-left font-mono font-black">{fin.retentionAmount.toLocaleString('fa-IR')}</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 font-bold text-stone-800 dark:text-slate-200">سقف پیش‌پرداخت (ماده ۳۶)</td>
                      <td className="py-2.5 text-center font-mono">{fin.advancePct}٪</td>
                      <td className="py-2.5 text-left font-mono font-black">{fin.advanceAmount.toLocaleString('fa-IR')}</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 font-bold text-stone-800 dark:text-slate-200">بیمه تأمین اجتماعی (ماده ۳۸)</td>
                      <td className="py-2.5 text-center font-mono">{fin.insurancePct}٪</td>
                      <td className="py-2.5 text-left font-mono font-black">{fin.insuranceAmount.toLocaleString('fa-IR')}</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 font-bold text-stone-800 dark:text-slate-200">مالیات بر ارزش افزوده (اضافه بر ناخالص، جدا از کسور)</td>
                      <td className="py-2.5 text-center font-mono">+{fin.vatPct}٪</td>
                      <td className="py-2.5 text-left font-mono font-black text-sky-700 dark:text-sky-400">
                        {fin.vatPct > 0 ? fin.vatAmount.toLocaleString('fa-IR') : 'غیرمشمول'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}

          {activeTab === 'warranties' && (
            <>
              {/* Article 35 Guarantee Period & Retention Release Tracker */}
              <div className="space-y-3 pb-4 border-b border-stone-100 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-black text-stone-900 dark:text-white">
                    پایش دوره تضمین و آزادسازی حسن انجام کار (ماده ۳۵)
                  </h4>
                  <span
                    className={`text-xs font-black ${
                      guarantee.phaseTone === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : guarantee.phaseTone === 'danger'
                          ? 'text-rose-600 dark:text-rose-400'
                          : guarantee.phaseTone === 'warning'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-sky-700 dark:text-sky-400'
                    }`}
                  >
                    {guarantee.phaseLabel}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs tabular-nums">
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">سپرده کسرشده تجمعی</div>
                    <div className="font-mono font-black text-stone-900 dark:text-white mt-0.5">
                      {guarantee.totalRetentionDeducted.toLocaleString('fa-IR')} {cur}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">آزادسازی ۵۰٪ اول (تحویل موقت)</div>
                    <div className="font-mono font-black text-stone-900 dark:text-white mt-0.5">
                      {guarantee.firstHalfReleasable.toLocaleString('fa-IR')} {cur}
                    </div>
                    <div className={`text-[10px] font-bold ${guarantee.firstHalfEligible ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-400'}`}>
                      {guarantee.firstHalfEligible ? 'واجد شرایط آزادسازی' : 'منوط به تحویل موقت'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">آزادسازی ۵۰٪ دوم (تحویل قطعی)</div>
                    <div className="font-mono font-black text-stone-900 dark:text-white mt-0.5">
                      {guarantee.secondHalfReleasable.toLocaleString('fa-IR')} {cur}
                    </div>
                    <div className={`text-[10px] font-bold ${guarantee.secondHalfEligible ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-400'}`}>
                      {guarantee.secondHalfEligible ? 'واجد شرایط آزادسازی' : `دوره تضمین: ${guarantee.guaranteeMonths.toLocaleString('fa-IR')} ماه`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-stone-400 dark:text-slate-500">مانده سپرده نزد کارفرما</div>
                    <div className="font-mono font-black text-amber-700 dark:text-amber-400 mt-0.5">
                      {guarantee.currentlyHeldRetention.toLocaleString('fa-IR')} {cur}
                    </div>
                  </div>
                </div>
              </div>

              {/* Active Warranties & CAR Insurance Policies */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-black text-stone-900 dark:text-white">
                  ضمانت‌نامه‌های بانکی و بیمه‌نامه‌های ثبت‌شده ({(project.warranties || []).length.toLocaleString('fa-IR')})
                </h4>
                {(project.warranties || []).length === 0 ? (
                  <p className="text-xs font-bold text-stone-400 dark:text-slate-500 py-6 text-center">
                    هنوز ضمانت‌نامه یا بیمه‌نامه‌ای برای این قرارداد ثبت نشده است.
                  </p>
                ) : (
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] text-stone-500 dark:text-slate-400">
                        <th className="py-2 font-black">نوع سند</th>
                        <th className="py-2 font-black">شماره و صادرکننده</th>
                        <th className="py-2 font-black">مبلغ ({cur})</th>
                        <th className="py-2 font-black text-center">سررسید</th>
                        <th className="py-2 font-black text-left">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800 tabular-nums">
                      {(project.warranties || []).map((w) => {
                        const info = getWarrantyStatusInfo(w);
                        return (
                          <tr key={w.id}>
                            <td className="py-2.5 font-bold text-stone-900 dark:text-white">{getWarrantyTypeFa(w.type)}</td>
                            <td className="py-2.5 text-stone-600 dark:text-slate-300">
                              <span className="font-mono">{w.referenceNumber || '—'}</span>
                              {w.issuerBank ? ` · ${w.issuerBank}` : ''}
                            </td>
                            <td className="py-2.5 font-mono font-black text-stone-900 dark:text-white">
                              {Number(w.amount || 0).toLocaleString('fa-IR')}
                            </td>
                            <td className="py-2.5 text-center font-mono">{w.expiryDate || '—'}</td>
                            <td
                              className={`py-2.5 text-left font-black ${
                                info.tone === 'expired'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : info.tone === 'warning'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : info.tone === 'valid'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-stone-400'
                              }`}
                            >
                              {info.label}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}

          {activeTab === 'wbs' && (
            <>
              {/* Revisions List */}
              <div className="space-y-2.5 pb-4 border-b border-stone-100 dark:border-slate-800">
                <h4 className="text-xs font-black text-stone-900 dark:text-white">
                  الحاقیه‌ها و تغییرات پیمان ({(project.revisions || []).length.toLocaleString('fa-IR')})
                </h4>
                {(project.revisions || []).length === 0 ? (
                  <p className="text-xs font-bold text-stone-400 dark:text-slate-500 py-4 text-center">
                    هیچ الحاقیه یا تمدید مدتی ثبت نشده است.
                  </p>
                ) : (
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] text-stone-500 dark:text-slate-400">
                        <th className="py-2 font-black">نسخه / نوع</th>
                        <th className="py-2 font-black">شرح</th>
                        <th className="py-2 font-black text-center">تغییر مبلغ</th>
                        <th className="py-2 font-black text-center">تمدید</th>
                        <th className="py-2 font-black text-left">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800 tabular-nums">
                      {(project.revisions || []).map((r) => {
                        const approved = isRevisionApproved(r);
                        const isCostPlusProj = project.contractType === 'COST_PLUS';
                        const isGmpAmend =
                          isCostPlusProj &&
                          (String((r as any).variationType || '').toUpperCase() === 'CEILING_AMENDMENT' ||
                            ((r as any).gmpCeilingDelta !== undefined && Number((r as any).gmpCeilingDelta) !== 0));
                        const amtDiff = Number(r.amountDifference || 0);
                        const gmpDiff = Number((r as any).gmpCeilingDelta ?? amtDiff);
                        const durDiff = Number(r.durationDifference || 0);
                        return (
                          <tr key={r.id}>
                            <td className="py-2.5 font-bold text-stone-900 dark:text-white">
                              {r.orderNumber || `نسخه ${r.version}`}
                              <div className="text-[10px] text-stone-400">
                                {isGmpAmend ? 'الحاقیه اصلاح سقف GMP' : getRevisionTypeFa(r.type)}
                              </div>
                            </td>
                            <td className="py-2.5 text-stone-600 dark:text-slate-300 max-w-[200px] truncate" title={r.changesDescription}>
                              {r.changesDescription || '—'}
                            </td>
                            <td className="py-2.5 text-center font-mono font-black">
                              <div>
                                {amtDiff > 0 ? '+' : ''}
                                {amtDiff.toLocaleString('fa-IR')}
                              </div>
                              {isGmpAmend && (
                                <div className="text-[10px] font-bold text-amber-700 dark:text-amber-400">
                                  GMP: {gmpDiff > 0 ? '+' : ''}
                                  {gmpDiff.toLocaleString('fa-IR')}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 text-center font-mono">
                              {durDiff !== 0
                                ? `${durDiff > 0 ? '+' : ''}${durDiff.toLocaleString('fa-IR')} روز`
                                : '—'}
                            </td>
                            <td className={`py-2.5 text-left font-black ${approved ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                              {approved ? 'مصوب' : 'در انتظار تأیید'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Financial CBS Tree Breakdown (Separated from Schedule WBS for CBS/EPC Contracts) */}
              {isCbsContract && (
                <div className="space-y-2.5 pb-4 border-b border-stone-100 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h4 className="text-xs font-black text-stone-900 dark:text-white">
                      ساختار شکست هزینه مالی (CBS — نشریه ۵۴۹۰) ({financialCbsList.length.toLocaleString('fa-IR')} ردیف)
                    </h4>
                    <span className="text-[11px] font-mono font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                      جمع بسته‌های اجرایی: {cbsRollup.leafTotal.toLocaleString('fa-IR')} {cur}
                    </span>
                  </div>
                  {financialCbsList.length === 0 ? (
                    <p className="text-xs font-bold text-stone-400 dark:text-slate-500 py-4 text-center">
                      ساختار شکست هزینه مالی CBS برای این قرارداد ثبت نشده است.
                    </p>
                  ) : (
                    <table className="w-full text-right text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] text-stone-500 dark:text-slate-400">
                          <th className="py-2 font-black">کد CBS</th>
                          <th className="py-2 font-black">سرفصل / بسته کاری</th>
                          <th className="py-2 font-black">فاز / نوع</th>
                          <th className="py-2 font-black text-center">وزن مالی</th>
                          <th className="py-2 font-black text-left">بودجه مصوب ({cur})</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-slate-800 tabular-nums">
                        {financialCbsList.slice(0, 80).map((row, idx) => {
                          const hInfo = cbsRollup.hierarchy[idx];
                          const isSummary = Boolean(
                            row.isSummary || (hInfo && !hInfo.isLeaf && hInfo.childIndices.length > 0)
                          );
                          const effAmt = cbsRollup.effectiveAmounts[idx] ?? Number(row.allocatedAmount || 0);
                          const depth = Math.min(
                            4,
                            Math.max(0, (hInfo?.level ? hInfo.level - 1 : String(row.cbsCode || '').split('.').filter(Boolean).length - 1))
                          );
                          const weightVal =
                            cbsRollup.leafTotal > 0
                              ? Number(((effAmt / cbsRollup.leafTotal) * 100).toFixed(2))
                              : Number(row.financialWeightPercent ?? row.weightPercent ?? 0);
                          return (
                            <tr
                              key={`${row.cbsCode || idx}`}
                              className={isSummary ? 'bg-amber-50/40 dark:bg-amber-950/15 font-black' : ''}
                            >
                              <td className="py-2 font-mono font-bold text-amber-700 dark:text-amber-400">
                                {row.cbsCode || '—'}
                              </td>
                              <td className="py-2 font-bold text-stone-800 dark:text-slate-200">
                                <div className="flex items-center gap-1" style={{ paddingRight: `${depth * 12}px` }}>
                                  {depth > 0 && <span className="text-stone-300 dark:text-slate-600 font-mono">└</span>}
                                  <span>{row.description || '—'}</span>
                                  {isSummary && (
                                    <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 mr-1">
                                      (سرفصل)
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 text-[11px] font-bold text-stone-500 dark:text-slate-400">
                                {row.costCategory || '—'}
                              </td>
                              <td className="py-2 text-center font-mono">{weightVal}٪</td>
                              <td className="py-2 text-left font-mono font-black">
                                {effAmt.toLocaleString('fa-IR')}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-stone-200 dark:border-slate-700 bg-stone-50/80 dark:bg-slate-800/50 font-black tabular-nums">
                          <td colSpan={3} className="py-2.5 text-stone-700 dark:text-slate-200">
                            جمع کل بسته‌های اجرایی (برگ‌های درخت CBS — بدون دوباره‌شماری سرفصل‌ها)
                          </td>
                          <td className="py-2.5 text-center font-mono text-emerald-700 dark:text-emerald-400">
                            {cbsRollup.leafTotal > 0 ? '۱۰۰٪' : '۰٪'}
                          </td>
                          <td className="py-2.5 text-left font-mono text-emerald-700 dark:text-emerald-400">
                            {cbsRollup.leafTotal.toLocaleString('fa-IR')}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  )}
                </div>
              )}

              {/* Lump-Sum Payment Milestones Breakdown */}
              {isLumpSumContract && (
                <div className="space-y-2.5 pb-4 border-b border-stone-100 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h4 className="text-xs font-black text-stone-900 dark:text-white">
                      جدول مراحل پرداخت پیمان سرجمع (Payment Milestones) ({financialCbsList.length.toLocaleString('fa-IR')} مرحله)
                    </h4>
                    <span className="text-[11px] font-mono font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                      جمع مراحل: {financialCbsList.reduce((s, r) => s + Number(r.allocatedAmount || 0), 0).toLocaleString('fa-IR')} {cur}
                    </span>
                  </div>
                  {financialCbsList.length === 0 ? (
                    <p className="text-xs font-bold text-stone-400 dark:text-slate-500 py-4 text-center">
                      مرحله پرداختی برای این قرارداد سرجمع ثبت نشده است.
                    </p>
                  ) : (
                    <table className="w-full text-right text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] text-stone-500 dark:text-slate-400">
                          <th className="py-2 font-black">کد مرحله</th>
                          <th className="py-2 font-black">شرح مرحله و شرط پرداخت</th>
                          <th className="py-2 font-black text-center">تاریخ هدف</th>
                          <th className="py-2 font-black text-center">وزن</th>
                          <th className="py-2 font-black text-left">مبلغ مرحله ({cur})</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-slate-800 tabular-nums">
                        {financialCbsList.map((m, idx) => (
                          <tr key={`${m.cbsCode || idx}`}>
                            <td className="py-2 font-mono font-bold text-amber-700 dark:text-amber-400">
                              {m.cbsCode || `M-0${idx + 1}`}
                            </td>
                            <td className="py-2 font-bold text-stone-800 dark:text-slate-200">
                              <div>{m.description || '—'}</div>
                              {m.milestoneCondition && (
                                <div className="text-[10px] font-normal text-stone-400 dark:text-slate-500">
                                  شرط: {m.milestoneCondition}
                                </div>
                              )}
                            </td>
                            <td className="py-2 text-center font-mono text-[11px] text-stone-500 dark:text-slate-400">
                              {m.targetDate || m.baselineEndDate || '—'}
                            </td>
                            <td className="py-2 text-center font-mono font-black">
                              {Number(m.weightPercent ?? m.financialWeightPercent ?? 0)}٪
                            </td>
                            <td className="py-2 text-left font-mono font-black text-emerald-700 dark:text-emerald-400">
                              {Number(m.allocatedAmount || 0).toLocaleString('fa-IR')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-stone-200 dark:border-slate-700 bg-stone-50/80 dark:bg-slate-800/50 font-black tabular-nums">
                          <td colSpan={3} className="py-2.5 text-stone-700 dark:text-slate-200">
                            جمع کل مراحل پرداخت پیمان سرجمع
                          </td>
                          <td className="py-2.5 text-center font-mono text-emerald-700 dark:text-emerald-400">
                            {Number(
                              financialCbsList.reduce((s, r) => s + Number(r.weightPercent ?? r.financialWeightPercent ?? 0), 0).toFixed(2)
                            )}٪
                          </td>
                          <td className="py-2.5 text-left font-mono text-emerald-700 dark:text-emerald-400">
                            {financialCbsList.reduce((s, r) => s + Number(r.allocatedAmount || 0), 0).toLocaleString('fa-IR')}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  )}
                </div>
              )}

              {/* Cost-Plus Financial Sections Breakdown */}
              {isCostPlusContract && (() => {
                const cpDirectSum = financialCbsList.reduce(
                  (s, r) => s + Number(r.directCostAmount ?? r.estimatedCeiling ?? r.allocatedAmount ?? 0),
                  0
                );
                const cpWithFeeSum = financialCbsList.reduce((s, r) => {
                  const direct = Number(r.directCostAmount ?? r.estimatedCeiling ?? r.allocatedAmount ?? 0);
                  const feePct = r.isFeeExempt ? 0 : Number(r.costPlusFeePercent ?? fin.managementFeePercent ?? 0);
                  const withFee = Number(r.allocatedAmountWithFee ?? Math.round(direct * (1 + feePct / 100)));
                  return s + withFee;
                }, 0);
                const cpFixedMonthly =
                  costPlusTerms?.feeModel === 'FIXED_FEE_PLUS_PERCENT'
                    ? Number(costPlusTerms.fixedMonthlyFeeAmount || 0)
                    : 0;
                const approxMonths = Math.max(1, Math.round((tm.initialDuration || 365) / 30));
                const fixedMonthlyTotal = cpFixedMonthly > 0 ? Math.round(cpFixedMonthly * approxMonths) : 0;
                const grandTotal = cpWithFeeSum + fixedMonthlyTotal;
                return (
                  <div className="space-y-2.5 pb-4 border-b border-stone-100 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h4 className="text-xs font-black text-stone-900 dark:text-white">
                        بودجه بخش‌های هزینه و کارمزد مدیریت پیمان ({financialCbsList.length.toLocaleString('fa-IR')} بخش)
                      </h4>
                      <span className="text-[11px] font-mono font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                        جمع با کارمزد: {grandTotal.toLocaleString('fa-IR')} {cur}
                      </span>
                    </div>
                    {financialCbsList.length === 0 ? (
                      <p className="text-xs font-bold text-stone-400 dark:text-slate-500 py-4 text-center">
                        بخشی برای بودجه مدیریت پیمان ثبت نشده است.
                      </p>
                    ) : (
                      <table className="w-full text-right text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] text-stone-500 dark:text-slate-400">
                            <th className="py-2 font-black">کد بخش</th>
                            <th className="py-2 font-black">عنوان و دسته هزینه</th>
                            <th className="py-2 font-black text-center">هزینه مستقیم</th>
                            <th className="py-2 font-black text-center">کارمزد</th>
                            <th className="py-2 font-black text-left">جمع با کارمزد ({cur})</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800 tabular-nums">
                          {financialCbsList.map((r, idx) => {
                            const direct = Number(r.directCostAmount ?? r.estimatedCeiling ?? r.allocatedAmount ?? 0);
                            const feePct = r.isFeeExempt ? 0 : Number(r.costPlusFeePercent ?? fin.managementFeePercent ?? 0);
                            const withFee = Number(r.allocatedAmountWithFee ?? Math.round(direct * (1 + feePct / 100)));
                            return (
                              <tr key={`${r.cbsCode || idx}`}>
                                <td className="py-2 font-mono font-bold text-amber-700 dark:text-amber-400">
                                  {r.cbsCode || `SEC-0${idx + 1}`}
                                </td>
                                <td className="py-2 font-bold text-stone-800 dark:text-slate-200">
                                  <div>{r.description || '—'}</div>
                                  <div className="text-[10px] font-normal text-stone-400 dark:text-slate-500">
                                    {r.costCategory || '—'}
                                  </div>
                                </td>
                                <td className="py-2 text-center font-mono">
                                  {direct.toLocaleString('fa-IR')}
                                </td>
                                <td className="py-2 text-center font-mono text-amber-700 dark:text-amber-400">
                                  {r.isFeeExempt ? 'معاف (۰٪)' : `${feePct}٪`}
                                </td>
                                <td className="py-2 text-left font-mono font-black text-emerald-700 dark:text-emerald-400">
                                  {withFee.toLocaleString('fa-IR')}
                                </td>
                              </tr>
                            );
                          })}
                          {fixedMonthlyTotal > 0 && (
                            <tr className="bg-amber-50/40 dark:bg-amber-950/20">
                              <td className="py-2 font-mono font-bold text-amber-700 dark:text-amber-400">FIXED</td>
                              <td className="py-2 font-bold text-stone-800 dark:text-slate-200">
                                حق‌الزحمه ثابت ماهانه ({cpFixedMonthly.toLocaleString('fa-IR')} × {approxMonths.toLocaleString('fa-IR')} ماه)
                              </td>
                              <td className="py-2 text-center font-mono">۰</td>
                              <td className="py-2 text-center font-mono">ثابت</td>
                              <td className="py-2 text-left font-mono font-black text-amber-700 dark:text-amber-400">
                                {fixedMonthlyTotal.toLocaleString('fa-IR')}
                              </td>
                            </tr>
                          )}
                        </tbody>
                        <tfoot>
                          <tr className="border-t-2 border-stone-200 dark:border-slate-700 bg-stone-50/80 dark:bg-slate-800/50 font-black tabular-nums">
                            <td colSpan={2} className="py-2.5 text-stone-700 dark:text-slate-200">
                              جمع کل برآورد مدیریت پیمان
                            </td>
                            <td className="py-2.5 text-center font-mono">
                              {cpDirectSum.toLocaleString('fa-IR')}
                            </td>
                            <td className="py-2.5 text-center font-mono text-amber-700 dark:text-amber-400">
                              {(grandTotal - cpDirectSum).toLocaleString('fa-IR')}
                            </td>
                            <td className="py-2.5 text-left font-mono text-emerald-700 dark:text-emerald-400">
                              {grandTotal.toLocaleString('fa-IR')}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    )}
                  </div>
                );
              })()}

              {/* Schedule WBS Breakdown */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-black text-stone-900 dark:text-white">
                    {isCbsContract || isLumpSumContract || isCostPlusContract
                      ? `ساختار شکست زمان‌بندی مبنا (WBS) (${wbsList.length.toLocaleString('fa-IR')} فعالیت)`
                      : `ساختار شکست کار و زمان‌بندی مبنا (${wbsList.length.toLocaleString('fa-IR')} ردیف)`}
                  </h4>
                  <span className={`text-[11px] font-black tabular-nums ${tm.isWbsBalanced ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    جمع وزن: {tm.wbsTotalWeight}٪ ({tm.isWbsBalanced ? 'تراز' : 'نیاز به تراز'})
                  </span>
                </div>
                {wbsList.length === 0 ? (
                  <p className="text-xs font-bold text-stone-400 dark:text-slate-500 py-4 text-center">
                    {isCbsContract || isLumpSumContract || isCostPlusContract
                      ? 'برنامه زمان‌بندی مبنا (WBS) جداگانه‌ای برای این قرارداد ثبت نشده است.'
                      : 'ساختار شکست WBS/CBS برای این قرارداد ثبت نشده است.'}
                  </p>
                ) : (
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] text-stone-500 dark:text-slate-400">
                        <th className="py-2 font-black">کد</th>
                        <th className="py-2 font-black">شرح فعالیت / فصل</th>
                        <th className="py-2 font-black text-center">وزن</th>
                        <th className="py-2 font-black text-left">مبلغ تخصیصی ({cur})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800 tabular-nums">
                      {wbsList.slice(0, 60).map((row, idx) => (
                        <tr key={`${row.cbsCode || idx}`}>
                          <td className="py-2 font-mono font-bold text-amber-700 dark:text-amber-400">{row.cbsCode || '—'}</td>
                          <td className="py-2 font-bold text-stone-800 dark:text-slate-200">{row.description || '—'}</td>
                          <td className="py-2 text-center font-mono">{Number(row.weightPercent || 0)}٪</td>
                          <td className="py-2 text-left font-mono font-black">
                            {Number(row.allocatedAmount || 0).toLocaleString('fa-IR')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}

          {activeTab === 'governance' && (
            <div className="space-y-5">
              {/* Open & Historical Change Requests */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-black text-stone-900 dark:text-white">
                  درخواست‌های تغییر و وضعیت ثبت‌شده ({projectRequests.length.toLocaleString('fa-IR')})
                </h4>
                {projectRequests.length === 0 ? (
                  <p className="text-xs font-bold text-stone-400 dark:text-slate-500 py-4 text-center">
                    درخواست تغییر یا بایگانی برای این قرارداد ثبت نشده است.
                  </p>
                ) : (
                  <div className="divide-y divide-stone-100 dark:divide-slate-800 border-t border-b border-stone-100 dark:border-slate-800">
                    {projectRequests.map((req) => (
                      <div key={req.id} className="py-3 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-black text-stone-900 dark:text-white">
                            {req.requestType === 'EDIT'
                              ? `درخواست ویرایش (${(req.diffs || []).length.toLocaleString('fa-IR')} فیلد)`
                              : req.requestType === 'ARCHIVE'
                                ? 'درخواست بایگانی پیمان'
                                : 'درخواست بازگردانی از بایگانی'}
                          </span>
                          <span
                            className={`text-[11px] font-black ${
                              req.status === 'APPROVED'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : req.status === 'REJECTED'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {req.status === 'APPROVED'
                              ? 'تأیید و اعمال شد'
                              : req.status === 'REJECTED'
                                ? 'رد شد'
                                : 'در انتظار بررسی مدیر کل'}
                          </span>
                        </div>
                        <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
                          ثبت‌کننده: {req.requestedByName} · تاریخ: {req.requestedShamsiDate}
                          {req.reviewedByName ? ` · بررسی: ${req.reviewedByName}` : ''}
                        </div>
                        {req.reason && (
                          <div className="text-[11px] text-stone-600 dark:text-slate-300">علت: {req.reason}</div>
                        )}
                        {req.reviewNote && (
                          <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                            یادداشت مدیر کل: {req.reviewNote}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* System Admin Detailed Audit Trail */}
              {isSystemAdmin ? (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-black text-stone-900 dark:text-white">
                    تاریخچه حسابرسی تغییرات ({projectAudits.length.toLocaleString('fa-IR')})
                  </h4>
                  {projectAudits.length === 0 ? (
                    <p className="text-xs font-bold text-stone-400 dark:text-slate-500 py-4 text-center">
                      رخداد حسابرسی برای این قرارداد ثبت نشده است.
                    </p>
                  ) : (
                    <div className="divide-y divide-stone-100 dark:divide-slate-800 border-t border-stone-100 dark:border-slate-800">
                      {projectAudits.slice(0, 25).map((rec) => (
                        <div key={rec.id} className="py-3 space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-black text-stone-900 dark:text-white">
                              {getAuditEventTypeLabel(rec.eventType)}
                            </span>
                            <span className="text-[11px] font-mono text-stone-400 tabular-nums">
                              {rec.shamsiDate} {rec.timeText || ''}
                            </span>
                          </div>
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
                            اقدام‌کننده: {rec.actorName}
                            {rec.reviewedByName ? ` · تأییدکننده: ${rec.reviewedByName}` : ''}
                          </div>
                          <div className="text-[11px] text-stone-600 dark:text-slate-300">{rec.summary}</div>
                          {rec.diffs && rec.diffs.length > 0 && (
                            <div className="pt-1 space-y-0.5 text-[11px]">
                              {rec.diffs.slice(0, 6).map((d) => (
                                <div key={d.id} className="text-stone-600 dark:text-slate-300">
                                  <span className="font-bold">{d.fieldLabel}:</span>{' '}
                                  <span className="text-rose-600 dark:text-rose-400 line-through">{d.oldValue}</span>{' '}
                                  ←{' '}
                                  <span className="text-emerald-700 dark:text-emerald-400 font-bold">{d.newValue}</span>
                                </div>
                              ))}
                              {rec.diffs.length > 6 && (
                                <div className="text-[10px] text-stone-400">
                                  و {(rec.diffs.length - 6).toLocaleString('fa-IR')} تغییر دیگر...
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-xs font-bold text-stone-500 dark:text-slate-400 py-3 border-t border-stone-100 dark:border-slate-800 flex items-center gap-2">
                  <Clock size={14} className="text-stone-400 shrink-0" />
                  <span>گزارش کامل حسابرسی تغییرات فیلدها صرفاً در کارتابل مدیر کل سیستم قابل مشاهده و چاپ است.</span>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
