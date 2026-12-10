import { Project, WorkflowEvent, WorkflowStatus } from '../types';
import {
  EnvironmentalReport,
  ENVIRONMENTAL_ASPECT_LABELS,
  HseEquipmentAndMedicalCert,
  HseNcrAndSwoRecord,
  HsePlan,
  INCIDENT_TYPE_LABELS,
  IncidentReport,
  PERMIT_TYPE_LABELS,
  WeeklyMonthlyHseReport,
  WorkPermit,
} from '../types/hse';
import { HseService } from './hseService';
import { WorkflowService } from './workflowService';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  OfficialSignatoryBox,
  assembleOfficialReportParts,
  escapeHtml,
  formatFaCurrency,
  formatFaNumber,
  isBreakdownContractProject,
  getBreakdownContractTypeLabel,
  resolveAggregatedSignatories,
} from './officialReportTemplate';
import { formatSignatureDate } from '../src/utils/userFormatter';
import { toEnglishDigits } from '../utils/dateUtils';

export type HseReportKind =
  | 'SINGLE_PERMIT'
  | 'SINGLE_INCIDENT'
  | 'SINGLE_ENVIRONMENTAL'
  | 'SINGLE_PERIODIC'
  | 'SINGLE_PLAN'
  | 'SINGLE_NCR'
  | 'SINGLE_CERT'
  | 'PERMIT_REGISTER'
  | 'INCIDENT_REGISTER'
  | 'ENV_REGISTER'
  | 'NCR_CERT_REGISTER'
  | 'EXECUTIVE_HSE_DOSSIER';

export type HseScopeMode = 'ALL_PROJECT' | 'ACTIVE_FILTERS';
export type HseWorkflowFilter =
  | 'ALL'
  | 'APPROVED_ONLY'
  | 'OPEN_PENDING_ONLY'
  | 'REJECTED_OR_SWO';

export interface HseReportConfig {
  kind: HseReportKind;
  orientation: OfficialPrintOrientation;
  scopeMode: HseScopeMode;
  workflowFilter: HseWorkflowFilter;
  selectedPermitId?: string;
  selectedIncidentId?: string;
  selectedEnvId?: string;
  selectedPeriodicId?: string;
  selectedPlanId?: string;
  selectedNcrId?: string;
  selectedCertId?: string;
  includeChecklists: boolean;
  includeContractualImpact: boolean;
  includeWorkflowHistory: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export interface HseWorkspaceInput {
  allPermits: WorkPermit[];
  filteredPermits: WorkPermit[];
  allIncidents: IncidentReport[];
  filteredIncidents: IncidentReport[];
  allEnvironmental: EnvironmentalReport[];
  filteredEnvironmental: EnvironmentalReport[];
  allPeriodic: WeeklyMonthlyHseReport[];
  filteredPeriodic: WeeklyMonthlyHseReport[];
  allPlans: HsePlan[];
  filteredPlans: HsePlan[];
  allNcrs: HseNcrAndSwoRecord[];
  filteredNcrs: HseNcrAndSwoRecord[];
  allCerts: HseEquipmentAndMedicalCert[];
  filteredCerts: HseEquipmentAndMedicalCert[];
}

export interface HseComputedWorkspace {
  contractBadge: string;
  targetPermit: WorkPermit | null;
  targetIncident: IncidentReport | null;
  targetEnv: EnvironmentalReport | null;
  targetPeriodic: WeeklyMonthlyHseReport | null;
  targetPlan: HsePlan | null;
  targetNcr: HseNcrAndSwoRecord | null;
  targetCert: HseEquipmentAndMedicalCert | null;
  scopedPermits: WorkPermit[];
  scopedIncidents: IncidentReport[];
  scopedEnvironmental: EnvironmentalReport[];
  scopedPeriodic: WeeklyMonthlyHseReport[];
  scopedPlans: HsePlan[];
  scopedNcrs: HseNcrAndSwoRecord[];
  scopedCerts: HseEquipmentAndMedicalCert[];
  totalSafeManHours: number;
  ltifr: number;
  activePermitsCount: number;
  openIncidentsCount: number;
  envComplianceRate: number;
  openNcrsCount: number;
  swoCount: number;
  totalArticle21Penalty: number;
  expiredCertsCount: number;
  expiringSoonCertsCount: number;
  signatories: OfficialSignatoryBox[];
  periodRangeLabel: string;
}

const getContractBadge = (project?: Project): string => {
  if (!project) return 'پیمان استاندارد HSE';
  if (isBreakdownContractProject(project)) {
    return getBreakdownContractTypeLabel(project);
  }
  return 'پیمان فهرست‌بها / نظام فنی و اجرایی';
};

const getRiskLevelLabel = (lvl?: string): string => {
  switch (String(lvl || '').toUpperCase()) {
    case 'CRITICAL':
      return 'بسیار بحرانی (Critical)';
    case 'HIGH':
      return 'بالا (High)';
    case 'MEDIUM':
      return 'متوسط (Medium)';
    case 'LOW':
      return 'پایین (Low)';
    default:
      return lvl || '---';
  }
};

const getSeverityLabel = (sev?: string): string => {
  switch (String(sev || '').toUpperCase()) {
    case 'FATALITY':
      return 'فوتی (Fatality)';
    case 'CRITICAL':
    case 'STOP_WORK_ORDER':
      return 'بحرانی / توقف کار (Critical / SWO)';
    case 'MAJOR':
    case 'MAJOR_ARTICLE_21':
      return 'شدید / ماده ۲۱ (Major)';
    case 'HIGH':
      return 'بالا (High)';
    case 'MODERATE':
    case 'MEDIUM':
      return 'متوسط (Moderate)';
    case 'MINOR':
    case 'MINOR_WARNING':
    case 'LOW':
      return 'جزئی / اخطار اولیه (Minor)';
    default:
      return sev || '---';
  }
};

const getPermitStatusLabel = (permit: WorkPermit): string => {
  const wf = WorkflowService.getStatusLabel(permit as any);
  switch (permit.validityStatus) {
    case 'ACTIVE':
      return `فعال و مجاز (${wf})`;
    case 'SUSPENDED_SWO':
    case 'SUSPENDED':
      return 'تعلیق‌شده با دستور توقف کار (SWO)';
    case 'CLOSED':
      return 'اتمام‌یافته و بسته‌شده';
    case 'EXPIRED':
      return 'منقضی‌شده';
    default:
      return wf || 'در انتظار بررسی';
  }
};

const getEnvComplianceLabel = (status?: string): string => {
  if (status === 'COMPLIANT') return 'منطبق با استاندارد (Compliant)';
  if (status === 'OBSERVATION') return 'نیازمند پایش / اصلاح جزئی';
  return 'عدم انطباق زیست‌محیطی (Non-Compliant)';
};

const getNcrStatusLabel = (ncr: HseNcrAndSwoRecord): string => {
  if (ncr.status === 'CLOSED') return 'بسته‌شده / مختومه';
  if (ncr.status === 'RECTIFIED_PENDING_INSPECTION') return 'رفع نقص شده (در انتظار بازرسی نهایی)';
  if (ncr.stopWorkOrderIssued) return 'باز — همراه با توقف کار (SWO)';
  return 'باز (نیازمند رفع نقص)';
};

const getCertCategoryLabel = (cat?: string): string => {
  const labels: Record<string, string> = {
    CRANE_LIFTING_THIRD_PARTY: 'گواهی بازرسی فنی جرثقیل / تاورکرین (شخص ثالث)',
    SCAFFOLD_GREEN_TAG: 'برچسب سبز بازرسی داربست (Scaffold Green Tag)',
    EARTH_SYSTEM_TEST: 'گواهی تست مقاومت چاه ارت و تابلوهای برق',
    FIRE_EXTINGUISHER_REFILL: 'گواهی شارژ و بازرسی کپسول‌های اطفاء حریق',
    OCCUPATIONAL_MEDICINE_92: 'پرونده معاینات طب کار پرسنل (ماده ۹۲ قانون کار)',
    HIGH_RISK_OPERATOR_LICENSE: 'گواهینامه مهارت ویژه اپراتور / ریگر / کار در ارتفاع',
  };
  return (cat && labels[cat]) || cat || 'گواهینامه ایمنی و سلامت';
};

const getCertValidityLabel = (cert: HseEquipmentAndMedicalCert): string => {
  const st = HseService.getCertificateValidityStatus(cert);
  if (st === 'REJECTED') return 'مردود / فاقد اعتبار';
  if (st === 'EXPIRED') return 'منقضی‌شده (نیازمند تمدید فوری)';
  if (st === 'EXPIRING_SOON') return 'در آستانه انقضا (کمتر از ۳۰ روز)';
  return 'معتبر (Valid)';
};

const isApprovedStatus = (item: any): boolean => {
  if (!item) return false;
  if (item.isFinalFrozen) return true;
  const wf = WorkflowService.getStatus(item);
  if (
    wf === WorkflowStatus.APPROVED_FINAL ||
    wf === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    wf === WorkflowStatus.APPROVED_BY_CONSULTANT ||
    wf === WorkflowStatus.APPROVED_INTERNAL
  ) {
    return true;
  }
  return (
    item.status === 'CLOSED' ||
    item.validityStatus === 'ACTIVE' ||
    item.validityStatus === 'CLOSED' ||
    item.status === 'VALID' ||
    item.complianceStatus === 'COMPLIANT'
  );
};

const isRejectedOrSwoStatus = (item: any): boolean => {
  if (!item) return false;
  const wf = WorkflowService.getStatus(item);
  if (wf === WorkflowStatus.REJECTED) return true;
  const certValidity =
    'expiryDate' in item && 'certType' in item
      ? HseService.getCertificateValidityStatus(item)
      : undefined;
  return (
    item.validityStatus === 'SUSPENDED_SWO' ||
    item.validityStatus === 'SUSPENDED' ||
    item.validityStatus === 'EXPIRED' ||
    item.stopWorkOrderIssued === true ||
    item.complianceStatus === 'NON_COMPLIANT' ||
    certValidity === 'EXPIRED' ||
    certValidity === 'REJECTED'
  );
};

const matchesWorkflowFilter = (item: any, filter: HseWorkflowFilter): boolean => {
  if (filter === 'ALL') return true;
  if (filter === 'APPROVED_ONLY') return isApprovedStatus(item);
  if (filter === 'REJECTED_OR_SWO') return isRejectedOrSwoStatus(item);
  return !isApprovedStatus(item);
};

const normalizeComparableDate = (raw?: string): string => {
  const clean = toEnglishDigits(String(raw || '')).trim();
  if (!clean) return '';
  const m = clean.match(/(\d{4})[/\-](\d{1,2})[/\-](\d{1,2})/);
  if (!m) return '';
  return `${m[1]}/${m[2].padStart(2, '0')}/${m[3].padStart(2, '0')}`;
};

export const computeHseWorkspace = (
  input: HseWorkspaceInput,
  config: HseReportConfig,
  project?: Project,
): HseComputedWorkspace => {
  const useFiltered = config.scopeMode === 'ACTIVE_FILTERS';
  const f = config.workflowFilter;

  const scopedPermits = (useFiltered ? input.filteredPermits : input.allPermits).filter((x) =>
    matchesWorkflowFilter(x, f),
  );
  const scopedIncidents = (useFiltered ? input.filteredIncidents : input.allIncidents).filter((x) =>
    matchesWorkflowFilter(x, f),
  );
  const scopedEnvironmental = (
    useFiltered ? input.filteredEnvironmental : input.allEnvironmental
  ).filter((x) => matchesWorkflowFilter(x, f));
  const scopedPeriodic = (useFiltered ? input.filteredPeriodic : input.allPeriodic).filter((x) =>
    matchesWorkflowFilter(x, f),
  );
  const scopedPlans = (useFiltered ? input.filteredPlans : input.allPlans).filter((x) =>
    matchesWorkflowFilter(x, f),
  );
  const scopedNcrs = (useFiltered ? input.filteredNcrs : input.allNcrs).filter((x) =>
    matchesWorkflowFilter(x, f),
  );
  const scopedCerts = (useFiltered ? input.filteredCerts : input.allCerts).filter((x) =>
    matchesWorkflowFilter(x, f),
  );

  const targetPermit =
    input.allPermits.find((p) => p.id === config.selectedPermitId) ||
    scopedPermits[0] ||
    input.allPermits[0] ||
    null;
  const targetIncident =
    input.allIncidents.find((i) => i.id === config.selectedIncidentId) ||
    scopedIncidents[0] ||
    input.allIncidents[0] ||
    null;
  const targetEnv =
    input.allEnvironmental.find((e) => e.id === config.selectedEnvId) ||
    scopedEnvironmental[0] ||
    input.allEnvironmental[0] ||
    null;
  const targetPeriodic =
    input.allPeriodic.find((r) => r.id === config.selectedPeriodicId) ||
    scopedPeriodic[0] ||
    input.allPeriodic[0] ||
    null;
  const targetPlan =
    input.allPlans.find((p) => p.id === config.selectedPlanId) ||
    scopedPlans[0] ||
    input.allPlans[0] ||
    null;
  const targetNcr =
    input.allNcrs.find((n) => n.id === config.selectedNcrId) ||
    scopedNcrs[0] ||
    input.allNcrs[0] ||
    null;
  const targetCert =
    input.allCerts.find((c) => c.id === config.selectedCertId) ||
    scopedCerts[0] ||
    input.allCerts[0] ||
    null;

  const projectStats = project?.id
    ? HseService.calculateHseStatistics(project.id)
    : HseService.calculateHseStatistics();

  const totalSafeManHours =
    scopedPeriodic.length > 0
      ? scopedPeriodic.reduce((sum, r) => sum + Number(r.kpiStats?.safeManHours || 0), 0)
      : projectStats.safeManHours;

  const ltiCount = scopedIncidents.filter(
    (i) => i.incidentType === 'LOST_TIME_INJURY' || i.lostWorkDays > 0,
  ).length;
  const ltifr =
    totalSafeManHours > 0
      ? Number(((ltiCount * 1_000_000) / totalSafeManHours).toFixed(2))
      : 0;

  const activePermitsCount = scopedPermits.filter((p) => p.validityStatus === 'ACTIVE').length;
  const openIncidentsCount = scopedIncidents.filter(
    (i) => i.workflowStatus !== WorkflowStatus.APPROVED_BY_EMPLOYER && i.workflowStatus !== WorkflowStatus.APPROVED_FINAL,
  ).length;

  const compliantEnv = scopedEnvironmental.filter((e) => e.complianceStatus === 'COMPLIANT').length;
  const envComplianceRate =
    scopedEnvironmental.length > 0
      ? Math.round((compliantEnv / scopedEnvironmental.length) * 100)
      : 100;

  const openNcrsCount = scopedNcrs.filter((n) => n.status !== 'CLOSED').length;
  const swoCount = scopedNcrs.filter((n) => n.stopWorkOrderIssued && n.status !== 'CLOSED').length;
  const totalArticle21Penalty = scopedNcrs.reduce(
    (sum, n) => sum + (Number(n.financialPenaltyAmount) || 0),
    0,
  );

  let expiredCertsCount = 0;
  let expiringSoonCertsCount = 0;
  scopedCerts.forEach((c) => {
    const st = HseService.getCertificateValidityStatus(c);
    if (st === 'EXPIRED' || st === 'REJECTED') expiredCertsCount++;
    else if (st === 'EXPIRING_SOON') expiringSoonCertsCount++;
  });

  const allDates: string[] = [];
  scopedPermits.forEach((x) => {
    const d = normalizeComparableDate(x.permitDate);
    if (d) allDates.push(d);
  });
  scopedIncidents.forEach((x) => {
    const d = normalizeComparableDate(x.incidentDate);
    if (d) allDates.push(d);
  });
  scopedEnvironmental.forEach((x) => {
    const d = normalizeComparableDate(x.reportDate);
    if (d) allDates.push(d);
  });
  scopedNcrs.forEach((x) => {
    const d = normalizeComparableDate(x.date);
    if (d) allDates.push(d);
  });
  allDates.sort();
  const periodRangeLabel =
    allDates.length >= 2
      ? `${allDates[0]} الی ${allDates[allDates.length - 1]}`
      : allDates.length === 1
        ? `مورخ ${allDates[0]}`
        : 'کل دوره جاری پروژه';

  let sigDocs: { workflowHistory?: WorkflowEvent[] }[] = [];
  switch (config.kind) {
    case 'SINGLE_PERMIT':
      sigDocs = targetPermit ? [targetPermit] : [];
      break;
    case 'SINGLE_INCIDENT':
      sigDocs = targetIncident ? [targetIncident] : [];
      break;
    case 'SINGLE_ENVIRONMENTAL':
      sigDocs = targetEnv ? [targetEnv] : [];
      break;
    case 'SINGLE_PERIODIC':
      sigDocs = targetPeriodic ? [targetPeriodic] : [];
      break;
    case 'SINGLE_PLAN':
      sigDocs = targetPlan ? [targetPlan] : [];
      break;
    case 'SINGLE_NCR':
      sigDocs = targetNcr ? [targetNcr] : [];
      break;
    case 'SINGLE_CERT':
      sigDocs = [];
      break;
    case 'PERMIT_REGISTER':
      sigDocs = scopedPermits;
      break;
    case 'INCIDENT_REGISTER':
      sigDocs = scopedIncidents;
      break;
    case 'ENV_REGISTER':
      sigDocs = scopedEnvironmental;
      break;
    case 'NCR_CERT_REGISTER':
      sigDocs = scopedNcrs;
      break;
    default:
      sigDocs = [
        ...scopedPermits,
        ...scopedIncidents,
        ...scopedEnvironmental,
        ...scopedPeriodic,
        ...scopedPlans,
        ...scopedNcrs,
      ];
      break;
  }

  const signatories = resolveAggregatedSignatories(
    sigDocs,
    project,
    config.includeDigitalSignatures,
  );

  return {
    contractBadge: getContractBadge(project),
    targetPermit,
    targetIncident,
    targetEnv,
    targetPeriodic,
    targetPlan,
    targetNcr,
    targetCert,
    scopedPermits,
    scopedIncidents,
    scopedEnvironmental,
    scopedPeriodic,
    scopedPlans,
    scopedNcrs,
    scopedCerts,
    totalSafeManHours,
    ltifr,
    activePermitsCount,
    openIncidentsCount,
    envComplianceRate,
    openNcrsCount,
    swoCount,
    totalArticle21Penalty,
    expiredCertsCount,
    expiringSoonCertsCount,
    signatories,
    periodRangeLabel,
  };
};

// --- SHARED SUB-SECTION: WORKFLOW HISTORY ---

const renderWorkflowHistorySection = (
  history: WorkflowEvent[] | undefined,
  sectionNum: number,
): string => {
  const list = Array.isArray(history) ? history : [];
  if (list.length === 0) return '';
  return `
    <section class="block-gap">
      <div class="section-bar">${formatFaNumber(sectionNum)}. سوابق گردش کار، ارجاعات و امضاهای ثبت‌شده (${formatFaNumber(list.length)} رویداد)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 14%;">تاریخ و زمان</th>
            <th style="width: 22%; text-align: right;">اقدام‌کننده / سمت</th>
            <th style="width: 18%;">نوع اقدام</th>
            <th style="width: 16%;">وضعیت مقصد</th>
            <th style="text-align: right;">شرح / دستور کار</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map(
              (ev, idx) => `
            <tr>
              <td class="num-cell">${formatFaNumber(idx + 1)}</td>
              <td class="center-cell mono-code">${escapeHtml(formatSignatureDate(ev.signatureDate || ev.timestamp))}</td>
              <td class="desc-cell strong">${escapeHtml(ev.actorName || '---')}${ev.actorTitle ? `<div class="row-subnote">${escapeHtml(ev.actorTitle)}</div>` : ''}</td>
              <td class="center-cell"><span class="type-tag">${escapeHtml(WorkflowService.getActionLabel(ev.action as any) || ev.action || '---')}</span></td>
              <td class="center-cell">${escapeHtml(WorkflowService.getStatusLabel(ev.toStatus) || '---')}</td>
              <td class="desc-cell">${escapeHtml(ev.comment || '---')}</td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </section>
  `;
};

// --- 1. SINGLE PERMIT ---

const buildSinglePermitHtml = (
  project: Project | undefined,
  data: HseComputedWorkspace,
  config: HseReportConfig,
): string => {
  const p = data.targetPermit;
  if (!p) return `<div class="empty-box">هیچ مجوز کار ایمنی (PTW) انتخاب نشده است.</div>`;
  let sec = 1;
  const parts: string[] = [];

  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. مشخصات فنی و اجرایی مجوز کار ایمن (Permit to Work)</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">شماره مجوز کار</td>
          <td class="spec-val mono-code">${escapeHtml(p.permitNumber || '---')}</td>
          <td class="spec-lbl">نوع مجوز (PTW Type)</td>
          <td class="spec-val"><strong>${escapeHtml(HseService.getPermitTypeLabel(p.permitType) || PERMIT_TYPE_LABELS[p.permitType as keyof typeof PERMIT_TYPE_LABELS] || p.permitType)}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">عنوان / موضوع کار</td>
          <td class="spec-val" colspan="3"><strong>${escapeHtml(p.title || '---')}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">موقعیت دقیق / جبهه کاری</td>
          <td class="spec-val">${escapeHtml(p.location || '---')}</td>
          <td class="spec-lbl">بازه تاریخ و ساعت اعتبار</td>
          <td class="spec-val">${escapeHtml(p.permitDate || '---')}${p.endDate ? ` تا ${escapeHtml(p.endDate)}` : ''} (${escapeHtml(p.startTime || '08:00')} الی ${escapeHtml(p.endTime || '17:00')})</td>
        </tr>
        <tr>
          <td class="spec-lbl">تیم / پیمانکار جزء مجری</td>
          <td class="spec-val">${escapeHtml(p.contractorSubcontractor || p.contractorName || project?.contractorName || '---')}</td>
          <td class="spec-lbl">تعداد نفرات درگیر</td>
          <td class="spec-val">${formatFaNumber(Number(p.workerCount ?? p.workersCount ?? 0))} نفر</td>
        </tr>
        <tr>
          <td class="spec-lbl">سطح ریسک ارزیابی‌شده</td>
          <td class="spec-val"><strong>${escapeHtml(getRiskLevelLabel(p.riskLevel))}</strong></td>
          <td class="spec-lbl">وضعیت مجوز و گردش کار</td>
          <td class="spec-val"><strong>${escapeHtml(getPermitStatusLabel(p))}</strong></td>
        </tr>
      </table>
      <div class="resolution-box">
        <strong>شرح تفصیلی عملیات و الزامات ایمنی کار:</strong> ${escapeHtml(p.description || '---')}
      </div>
    </section>
  `);

  if (config.includeContractualImpact) {
    const ppeList = (p.requiredPpe && p.requiredPpe.length > 0 ? p.requiredPpe : p.ppeRequired) || [];
    parts.push(`
      <section class="keep-together block-gap">
        <div class="section-bar">${formatFaNumber(sec++)}. پیوند قراردادی، ردیف WBS و الزامات اضطراری</div>
        <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
          <tr>
            <td class="spec-lbl">کد / فعالیت WBS</td>
            <td class="spec-val">${escapeHtml(p.wbsCode ? `${p.wbsCode}${p.wbsTitle ? ` — ${p.wbsTitle}` : ''}` : p.wbsTitle || '---')}</td>
            <td class="spec-lbl">مجوز اجرای فنی مرتبط</td>
            <td class="spec-val mono-code">${escapeHtml(p.linkedEngineeringPermitNumber || '---')}</td>
          </tr>
          <tr>
            <td class="spec-lbl">پایش دیده‌بان آتش (Fire Watch)</td>
            <td class="spec-val">${p.fireWatchRequired || p.fireWatch?.isRequired ? 'الزامی و مستقر در محل' : 'عدم نیاز'}</td>
            <td class="spec-lbl">ایزولاسیون انرژی (LOTO)</td>
            <td class="spec-val">${p.isolationRequired || p.isolationLoto?.isRequired ? 'اجرا و قفل‌گذاری شد' : 'عدم نیاز'}</td>
          </tr>
          <tr>
            <td class="spec-lbl">تجهیزات حفاظت فردی (PPE)</td>
            <td class="spec-val" colspan="3">${ppeList.length > 0 ? escapeHtml(ppeList.join(' | ')) : 'تجهیزات پایه کارگاهی'}</td>
          </tr>
        </table>
      </section>
    `);
  }

  if (config.includeChecklists) {
    const checks = Array.isArray(p.checklists) ? p.checklists : [];
    parts.push(`
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sec++)}. چک‌لیست کنترلی و پیش‌نیازهای شروع کار (${formatFaNumber(checks.length)} بند)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width: 6%;">ردیف</th>
              <th style="text-align: right;">شرح بند کنترلی ایمنی</th>
              <th style="width: 16%;">وضعیت انطباق</th>
              <th style="width: 28%; text-align: right;">ملاحظات و توضیحات</th>
            </tr>
          </thead>
          <tbody>
            ${
              checks.length > 0
                ? checks
                    .map(
                      (c, i) => `
                  <tr class="${c.status === 'NO' ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(i + 1)}</td>
                    <td class="desc-cell strong">${escapeHtml(c.question || '---')}</td>
                    <td class="center-cell"><span class="type-tag ${c.status === 'YES' ? 'type-invoice' : c.status === 'NO' ? 'type-deduction' : ''}">${c.status === 'YES' ? 'رعایت شد ✓' : c.status === 'NO' ? 'عدم رعایت ✕' : 'نامربوط (N/A)'}</span></td>
                    <td class="desc-cell">${escapeHtml(c.comments || '---')}</td>
                  </tr>`,
                    )
                    .join('')
                : `<tr><td colspan="4" class="empty-cell">بند چک‌لیستی برای این مجوز ثبت نشده است.</td></tr>`
            }
          </tbody>
        </table>
      </section>
    `);
  }

  if (p.gasTest?.performed) {
    parts.push(`
      <section class="keep-together block-gap">
        <div class="section-bar">${formatFaNumber(sec++)}. نتایج آزمون سنجش گاز و اتمسفر محیط کار</div>
        <table class="formal-table compact-table center-cells">
          <thead>
            <tr>
              <th>اکسیژن (O2%)</th>
              <th>گازهای قابل اشتعال (LEL%)</th>
              <th>مونوکسید کربن (CO ppm)</th>
              <th>سولفید هیدروژن (H2S ppm)</th>
              <th>آزمون‌گر</th>
              <th>ساعت آزمون</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="num-cell strong">${formatFaNumber(Number(p.gasTest.oxygenLevel ?? 0), 1)}٪</td>
              <td class="num-cell strong">${formatFaNumber(Number(p.gasTest.flammableGas ?? 0), 1)}٪</td>
              <td class="num-cell">${formatFaNumber(Number(p.gasTest.carbonMonoxide ?? 0))} ppm</td>
              <td class="num-cell">${formatFaNumber(Number(p.gasTest.hydrogenSulfide ?? 0))} ppm</td>
              <td>${escapeHtml(p.gasTest.testerName || '---')}</td>
              <td class="mono-code">${escapeHtml(p.gasTest.testTime || '---')}</td>
            </tr>
          </tbody>
        </table>
      </section>
    `);
  }

  if (config.includeWorkflowHistory) {
    parts.push(renderWorkflowHistorySection(p.workflowHistory, sec++));
  }

  return parts.join('');
};

// --- 2. SINGLE INCIDENT ---

const buildSingleIncidentHtml = (
  project: Project | undefined,
  data: HseComputedWorkspace,
  config: HseReportConfig,
): string => {
  const inc = data.targetIncident;
  if (!inc) return `<div class="empty-box">هیچ گزارش حادثه‌ای انتخاب نشده است.</div>`;
  const currency = project?.currency || 'ریال';
  let sec = 1;
  const parts: string[] = [];

  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. مشخصات گزارش حادثه / شبه‌حادثه کارگاهی</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">شماره گزارش حادثه</td>
          <td class="spec-val mono-code">${escapeHtml(inc.incidentNumber || '---')}</td>
          <td class="spec-lbl">طبقه‌بندی رویداد</td>
          <td class="spec-val"><strong>${escapeHtml(INCIDENT_TYPE_LABELS[inc.incidentType as keyof typeof INCIDENT_TYPE_LABELS] || inc.incidentType)}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">عنوان واقعه</td>
          <td class="spec-val" colspan="3"><strong>${escapeHtml(inc.title || '---')}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">تاریخ و ساعت وقوع</td>
          <td class="spec-val">${escapeHtml(inc.incidentDate || '---')} — ساعت ${escapeHtml(inc.incidentTime || '---')}</td>
          <td class="spec-lbl">محل دقیق رخداد</td>
          <td class="spec-val">${escapeHtml(inc.location || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">سطح شدت حادثه</td>
          <td class="spec-val"><strong>${escapeHtml(getSeverityLabel(inc.severity))}</strong></td>
          <td class="spec-lbl">روزهای کاری ازدست‌رفته (LWD)</td>
          <td class="spec-val">${formatFaNumber(Number(inc.lostWorkDays || 0))} روز</td>
        </tr>
        <tr>
          <td class="spec-lbl">توقف عملیات کارگاهی</td>
          <td class="spec-val">${inc.stopWorkOrderIssued || Number(inc.stoppageHours || 0) > 0 ? `بله (${formatFaNumber(Number(inc.stoppageHours || 0))} ساعت)` : 'خیر'}</td>
          <td class="spec-lbl">وضعیت پرونده</td>
          <td class="spec-val"><strong>${escapeHtml(WorkflowService.getStatusLabel(inc as any))}</strong></td>
        </tr>
      </table>
      <div class="resolution-box">
        <strong>شرح تفصیلی واقعه:</strong> ${escapeHtml(inc.description || '---')}
      </div>
    </section>
  `);

  if (inc.injuredPerson?.fullName || config.includeContractualImpact) {
    parts.push(`
      <section class="keep-together block-gap">
        <div class="section-bar">${formatFaNumber(sec++)}. اطلاعات فردی آسیب‌دیده و اثرات مالی / اجرایی</div>
        <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
          <tr>
            <td class="spec-lbl">نام فرد درگیر / آسیب‌دیده</td>
            <td class="spec-val">${escapeHtml(inc.injuredPerson?.fullName || '---')}${inc.injuredPerson?.jobRole ? ` (${escapeHtml(inc.injuredPerson.jobRole)})` : ''}</td>
            <td class="spec-lbl">نوع آسیب / بخش بدن</td>
            <td class="spec-val">${escapeHtml(inc.injuredPerson?.injuryType || '---')}${inc.injuredPerson?.bodyPart ? ` — ${escapeHtml(inc.injuredPerson.bodyPart)}` : ''}</td>
          </tr>
          <tr>
            <td class="spec-lbl">درمان پزشکی / بیمارستان</td>
            <td class="spec-val">${inc.medicalTreatmentRequired ? `اعزام به مرکز درمانی${inc.hospitalName ? ` (${escapeHtml(inc.hospitalName)})` : ''}` : 'درمان سرپایی در کارگاه / بدون نیاز'}</td>
            <td class="spec-lbl">برآورد خسارت تجهیزات</td>
            <td class="spec-val">${formatFaCurrency(Number(inc.equipmentDamageCost || 0))} ${escapeHtml(currency)}</td>
          </tr>
        </table>
      </section>
    `);
  }

  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. تحلیل علل مستقیم و ریشه‌ای (RCA)</div>
      <div class="resolution-box">
        <div><strong>علل بی‌واسطه (Immediate Causes):</strong> ${Array.isArray(inc.immediateCauses) && inc.immediateCauses.length > 0 ? escapeHtml(inc.immediateCauses.join(' | ')) : '---'}</div>
        <div style="margin-top: 6px;"><strong>علل ریشه‌ای (Root Causes):</strong> ${Array.isArray(inc.rootCauses) && inc.rootCauses.length > 0 ? escapeHtml(inc.rootCauses.join(' | ')) : '---'}</div>
      </div>
    </section>
  `);

  const capas = Array.isArray(inc.correctiveActions) ? inc.correctiveActions : [];
  parts.push(`
    <section class="block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. اقدامات اصلاحی و پیشگیرانه (CAPA)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 6%;">ردیف</th>
            <th style="text-align: right;">شرح اقدام اصلاحی</th>
            <th style="width: 22%;">مسئول پیگیری</th>
            <th style="width: 14%;">مهلت اجرا</th>
            <th style="width: 15%;">وضعیت</th>
          </tr>
        </thead>
        <tbody>
          ${
            capas.length > 0
              ? capas
                  .map(
                    (c, i) => `
                <tr>
                  <td class="num-cell">${formatFaNumber(i + 1)}</td>
                  <td class="desc-cell strong">${escapeHtml(c.action || '---')}</td>
                  <td class="center-cell">${escapeHtml(c.responsiblePerson || '---')}</td>
                  <td class="center-cell mono-code">${escapeHtml(c.targetDate || '---')}</td>
                  <td class="center-cell"><span class="type-tag ${c.status === 'COMPLETED' ? 'type-invoice' : 'type-starred'}">${c.status === 'COMPLETED' ? 'انجام‌شده' : 'در حال پیگیری'}</span></td>
                </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="5" class="empty-cell">اقدام اصلاحی ثبت نشده است.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `);

  if (config.includeWorkflowHistory) {
    parts.push(renderWorkflowHistorySection(inc.workflowHistory, sec++));
  }

  return parts.join('');
};

// --- 3. SINGLE ENVIRONMENTAL ---

const buildSingleEnvHtml = (
  _project: Project | undefined,
  data: HseComputedWorkspace,
  config: HseReportConfig,
): string => {
  const env = data.targetEnv;
  if (!env) return `<div class="empty-box">هیچ گزارش زیست‌محیطی انتخاب نشده است.</div>`;
  let sec = 1;
  const parts: string[] = [];

  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. شناسنامه پایش و بازرسی زیست‌محیطی (ISO 14001)</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">شماره گزارش</td>
          <td class="spec-val mono-code">${escapeHtml(env.reportNumber || '---')}</td>
          <td class="spec-lbl">جنبه زیست‌محیطی</td>
          <td class="spec-val"><strong>${escapeHtml(ENVIRONMENTAL_ASPECT_LABELS[env.aspect] || env.aspect)}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">عنوان پایش</td>
          <td class="spec-val" colspan="3"><strong>${escapeHtml(env.title || '---')}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">تاریخ گزارش</td>
          <td class="spec-val">${escapeHtml(env.reportDate || '---')}</td>
          <td class="spec-lbl">موقعیت / زون</td>
          <td class="spec-val">${escapeHtml(env.location || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">بازرس محیط زیست</td>
          <td class="spec-val">${escapeHtml(env.inspectorName || '---')}</td>
          <td class="spec-lbl">وضعیت انطباق</td>
          <td class="spec-val"><strong>${escapeHtml(getEnvComplianceLabel(env.complianceStatus))}</strong></td>
        </tr>
      </table>
      <div class="resolution-box">
        <div><strong>مشاهدات میدانی:</strong> ${escapeHtml(env.observations || '---')}</div>
        <div style="margin-top: 6px;"><strong>توصیه‌ها و اقدامات پیشگیرانه:</strong> ${escapeHtml(env.recommendedActions || '---')}</div>
      </div>
    </section>
  `);

  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. شاخص‌های کمی مدیریت پسماند، گردوغبار، نشت و تراز صوتی</div>
      <table class="formal-table compact-table center-cells">
        <thead>
          <tr>
            <th>پسماند عادی (کیلوگرم)</th>
            <th>نخاله ساختمانی (تن)</th>
            <th>پسماند ویژه (کیلوگرم)</th>
            <th>نوبت آب‌پاشی معابر</th>
            <th>تعداد سینی قطره‌گیر</th>
            <th>تراز صوتی روزانه (dB)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell">${formatFaNumber(Number(env.wasteStats?.regularWasteKg || 0))}</td>
            <td class="num-cell">${formatFaNumber(Number(env.wasteStats?.constructionWasteTons || 0), 1)}</td>
            <td class="num-cell">${formatFaNumber(Number(env.wasteStats?.hazardousWasteKg || 0))}</td>
            <td class="num-cell">${formatFaNumber(Number(env.airDustStats?.waterSprayingCount || 0))}</td>
            <td class="num-cell">${formatFaNumber(Number(env.spillStats?.dripTrayCount || 0))}</td>
            <td class="num-cell">${formatFaNumber(Number(env.noiseStats?.dayNoiseDb || 0))} dB</td>
          </tr>
        </tbody>
      </table>
    </section>
  `);

  if (config.includeWorkflowHistory) {
    parts.push(renderWorkflowHistorySection(env.workflowHistory, sec++));
  }

  return parts.join('');
};

// --- 4. SINGLE PERIODIC REPORT ---

const buildSinglePeriodicHtml = (
  _project: Project | undefined,
  data: HseComputedWorkspace,
  config: HseReportConfig,
): string => {
  const rep = data.targetPeriodic;
  if (!rep) return `<div class="empty-box">هیچ گزارش دوره‌ای انتخاب نشده است.</div>`;
  const kpi = rep.kpiStats || ({} as NonNullable<WeeklyMonthlyHseReport['kpiStats']>);
  let sec = 1;
  const parts: string[] = [];

  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. مشخصات گزارش دوره‌ای عملکرد HSE (${rep.reportType === 'MONTHLY' ? 'ماهانه' : 'هفتگی'})</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">شماره گزارش</td>
          <td class="spec-val mono-code">${escapeHtml(rep.reportNumber || '---')}</td>
          <td class="spec-lbl">بازه گزارش</td>
          <td class="spec-val">${escapeHtml(rep.periodStart || rep.startDate || '---')} الی ${escapeHtml(rep.periodEnd || rep.endDate || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">عنوان دوره</td>
          <td class="spec-val" colspan="3"><strong>${escapeHtml(rep.periodName || `گزارش ${rep.reportType === 'MONTHLY' ? 'ماهانه' : 'هفتگی'} ${rep.reportNumber}`)}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">تهیه‌کننده</td>
          <td class="spec-val">${escapeHtml(rep.creatorName || '---')}</td>
          <td class="spec-lbl">وضعیت گردش کار</td>
          <td class="spec-val"><strong>${escapeHtml(WorkflowService.getStatusLabel(rep as any) || '---')}</strong></td>
        </tr>
      </table>
    </section>
  `);

  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. شاخص‌های کلیدی عملکرد (HSE KPIs)</div>
      <table class="formal-table compact-table center-cells">
        <thead>
          <tr>
            <th>نفر-ساعت ایمن (Safe Man-Hours)</th>
            <th>نرخ تکرار حادثه (LTIFR)</th>
            <th>پرمیت‌های صادرشده</th>
            <th>جلسات TBM (نفرات)</th>
            <th>اعمال/شرایط ناایمن</th>
            <th>شبه‌حادثه / کمک اولیه</th>
            <th>حوادث LTI</th>
            <th>نرخ رعایت PPE</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell strong">${formatFaNumber(Number(kpi.safeManHours ?? rep.safeManHoursPeriod ?? 0))}</td>
            <td class="num-cell strong">${formatFaNumber(Number(kpi.ltifr ?? rep.ltifr ?? 0), 2)}</td>
            <td class="num-cell">${formatFaNumber(Number(kpi.permitsIssued ?? rep.permitsIssuedCount ?? 0))}</td>
            <td class="num-cell">${formatFaNumber(Number(kpi.toolboxTalksCount ?? rep.tbmCount ?? 0))} (${formatFaNumber(Number(kpi.toolboxTalksAttendees ?? rep.tbmAttendeesTotal ?? 0))})</td>
            <td class="num-cell">${formatFaNumber(Number(kpi.unsafeActsReported ?? rep.unsafeActsIdentified ?? 0))} / ${formatFaNumber(Number(kpi.unsafeConditionsReported ?? rep.unsafeConditionsIdentified ?? 0))}</td>
            <td class="num-cell">${formatFaNumber(Number(kpi.nearMissCount ?? rep.nearMissesCount ?? 0))} / ${formatFaNumber(Number(kpi.firstAidCount ?? rep.firstAidCount ?? 0))}</td>
            <td class="num-cell">${formatFaNumber(Number(kpi.lostTimeIncidents ?? rep.ltiCount ?? 0))}</td>
            <td class="num-cell strong">${formatFaNumber(Number(kpi.ppeComplianceRate ?? rep.ppeCompliancePercentage ?? 100))}٪</td>
          </tr>
        </tbody>
      </table>
      <div class="resolution-box">
        <div><strong>خلاصه مدیریتی و نکات کلیدی دوره:</strong> ${escapeHtml(rep.summary || rep.highlights || '---')}</div>
        ${rep.challenges ? `<div style="margin-top: 6px;"><strong>چالش‌ها و ریسک‌های ایمنی:</strong> ${escapeHtml(rep.challenges)}</div>` : ''}
        ${rep.plannedTrainings ? `<div style="margin-top: 6px;"><strong>برنامه آموزش‌های پیش‌رو:</strong> ${escapeHtml(rep.plannedTrainings)}</div>` : ''}
      </div>
    </section>
  `);

  if (config.includeWorkflowHistory) {
    parts.push(renderWorkflowHistorySection(rep.workflowHistory, sec++));
  }

  return parts.join('');
};

// --- 5. SINGLE HSE PLAN ---

const buildSinglePlanHtml = (
  _project: Project | undefined,
  data: HseComputedWorkspace,
  config: HseReportConfig,
): string => {
  const plan = data.targetPlan;
  if (!plan) return `<div class="empty-box">هیچ طرح جامع HSE انتخاب نشده است.</div>`;
  const matrix = Array.isArray(plan.riskMatrix) ? plan.riskMatrix : [];
  let sec = 1;
  const parts: string[] = [];

  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. شناسنامه سند برنامه جامع مدیریت HSE پروژه (Project HSE Plan)</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">کد سند طرح</td>
          <td class="spec-val mono-code">${escapeHtml(plan.planNumber || '---')}</td>
          <td class="spec-lbl">نسخه و تاریخ بازنگری</td>
          <td class="spec-val">${escapeHtml(plan.revision || '1.0')} — مورخ ${escapeHtml(plan.revisionDate || plan.approvalDate || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">عنوان سند</td>
          <td class="spec-val" colspan="3"><strong>${escapeHtml(plan.title || '---')}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">تنظیم‌کننده سند</td>
          <td class="spec-val">${escapeHtml(plan.creatorName || '---')}</td>
          <td class="spec-lbl">وضعیت تصویب</td>
          <td class="spec-val"><strong>${escapeHtml(WorkflowService.getStatusLabel(plan as any) || '---')}</strong></td>
        </tr>
      </table>
      <div class="resolution-box">
        <div><strong>خط‌مشی و بیانیه HSE پروژه:</strong> ${escapeHtml(plan.policyStatement || '---')}</div>
        <div style="margin-top: 6px;"><strong>نقطه تجمع و تماس اضطراری:</strong> ${escapeHtml(plan.emergencyAssemblyPoint || '---')} | تلفن بحران: ${escapeHtml(plan.emergencyPhone || '---')} | بیمارستان پشتیبان: ${escapeHtml(plan.hospitalSupport || '---')}</div>
        ${plan.environmentalPlanSummary ? `<div style="margin-top: 6px;"><strong>خلاصه طرح مدیریت زیست‌محیطی:</strong> ${escapeHtml(plan.environmentalPlanSummary)}</div>` : ''}
      </div>
    </section>
  `);

  parts.push(`
    <section class="block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. ماتریس شناسایی خطرات و ارزیابی ریسک (Risk Matrix — ${formatFaNumber(matrix.length)} ردیف)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 22%; text-align: right;">فعالیت کارگاهی</th>
            <th style="width: 22%; text-align: right;">خطر شناسایی‌شده</th>
            <th style="width: 12%;">ریسک اولیه</th>
            <th style="text-align: right;">اقدامات کنترلی</th>
            <th style="width: 12%;">ریسک باقی‌مانده</th>
          </tr>
        </thead>
        <tbody>
          ${
            matrix.length > 0
              ? matrix
                  .map(
                    (r, i) => `
                <tr>
                  <td class="num-cell">${formatFaNumber(i + 1)}</td>
                  <td class="desc-cell strong">${escapeHtml(r.activity || '---')}</td>
                  <td class="desc-cell">${escapeHtml(r.hazard || '---')}</td>
                  <td class="center-cell"><span class="type-tag type-deduction">${escapeHtml(r.initialRisk || '---')}</span></td>
                  <td class="desc-cell">${escapeHtml(r.controlMeasure || '---')}</td>
                  <td class="center-cell"><span class="type-tag type-invoice">${escapeHtml(r.residualRisk || '---')}</span></td>
                </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="6" class="empty-cell">ردیف ریسکی در این طرح ثبت نشده است.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `);

  if (config.includeWorkflowHistory) {
    parts.push(renderWorkflowHistorySection(plan.workflowHistory, sec++));
  }

  return parts.join('');
};

// --- 6. SINGLE HSE NCR / SWO ---

const buildSingleNcrHtml = (
  project: Project | undefined,
  data: HseComputedWorkspace,
  config: HseReportConfig,
): string => {
  const ncr = data.targetNcr;
  if (!ncr) return `<div class="empty-box">هیچ اخطار ایمنی / دستور توقف کاری انتخاب نشده است.</div>`;
  const currency = project?.currency || 'ریال';
  let sec = 1;
  const parts: string[] = [];

  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. برگه اخطار ایمنی، عدم انطباق و دستور توقف کار (ماده ۲۱ شرایط عمومی پیمان)</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">شماره اخطار (NCR/SWO)</td>
          <td class="spec-val mono-code">${escapeHtml(ncr.ncrNumber || '---')}</td>
          <td class="spec-lbl">سطح شدت و بحران</td>
          <td class="spec-val"><strong>${escapeHtml(getSeverityLabel(ncr.severity))}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">موضوع و شرح نقض ایمنی</td>
          <td class="spec-val" colspan="3"><strong>${escapeHtml(ncr.title || '---')}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">تاریخ صدور اخطار</td>
          <td class="spec-val">${escapeHtml(ncr.date || '---')}</td>
          <td class="spec-lbl">مهلت قانونی رفع نقص</td>
          <td class="spec-val">${escapeHtml(ncr.deadlineDate || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">جبهه کاری / موقعیت</td>
          <td class="spec-val">${escapeHtml(ncr.location || '---')}</td>
          <td class="spec-lbl">فعالیت WBS مسدودشده</td>
          <td class="spec-val mono-code">${escapeHtml(ncr.wbsCode ? `${ncr.wbsCode}${ncr.wbsTitle ? ` — ${ncr.wbsTitle}` : ''}` : '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">دستور توقف کار (SWO)</td>
          <td class="spec-val"><strong>${ncr.stopWorkOrderIssued ? 'صادر شده — عملیات متوقف است' : 'خیر'}</strong></td>
          <td class="spec-lbl">جریمه مالی ماده ۲۱</td>
          <td class="spec-val"><strong>${formatFaCurrency(Number(ncr.financialPenaltyAmount || 0))} ${escapeHtml(currency)}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">صادرکننده اخطار</td>
          <td class="spec-val">${escapeHtml(ncr.issuedBy || '---')}</td>
          <td class="spec-lbl">وضعیت پرونده و گردش کار</td>
          <td class="spec-val"><strong>${escapeHtml(getNcrStatusLabel(ncr))} (${escapeHtml(WorkflowService.getStatusLabel(ncr as any))})</strong></td>
        </tr>
      </table>
      <div class="resolution-box">
        <div><strong>شرح عدم انطباق و مستندات بازرس:</strong> ${escapeHtml(ncr.description || '---')}</div>
        ${ncr.correctiveActionRequired ? `<div style="margin-top: 6px;"><strong>اقدام اصلاحی الزامی:</strong> ${escapeHtml(ncr.correctiveActionRequired)}</div>` : ''}
        ${ncr.rectifiedDate ? `<div style="margin-top: 6px;"><strong>گزارش رفع نقص:</strong> مورخ ${escapeHtml(ncr.rectifiedDate)} توسط ${escapeHtml(ncr.rectifiedBy || '---')}</div>` : ''}
        ${ncr.closedDate ? `<div style="margin-top: 4px;"><strong>تایید و بستن نهایی پرونده:</strong> مورخ ${escapeHtml(ncr.closedDate)} توسط ${escapeHtml(ncr.closedBy || '---')}</div>` : ''}
      </div>
    </section>
  `);

  if (config.includeWorkflowHistory) {
    parts.push(renderWorkflowHistorySection(ncr.workflowHistory, sec++));
  }

  return parts.join('');
};

// --- 7. SINGLE CERTIFICATE ---

const buildSingleCertHtml = (
  _project: Project | undefined,
  data: HseComputedWorkspace,
  config: HseReportConfig,
): string => {
  const cert = data.targetCert;
  if (!cert) return `<div class="empty-box">هیچ گواهینامه سلامت یا معاینه پزشکی انتخاب نشده است.</div>`;
  let sec = 1;
  const parts: string[] = [];

  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. شناسنامه گواهینامه سلامت تجهیزات / معاینه شغلی (ماده ۹۲ قانون کار)</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">شماره گواهینامه</td>
          <td class="spec-val mono-code">${escapeHtml(cert.certNumber || '---')}</td>
          <td class="spec-lbl">طبقه‌بندی گواهینامه</td>
          <td class="spec-val"><strong>${escapeHtml(getCertCategoryLabel(cert.certType))}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">نام تجهیز / پرسنل مشمول</td>
          <td class="spec-val" colspan="3"><strong>${escapeHtml(cert.subjectName || '---')}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">تاریخ صدور</td>
          <td class="spec-val">${escapeHtml(cert.issueDate || '---')}</td>
          <td class="spec-lbl">تاریخ انقضا</td>
          <td class="spec-val">${escapeHtml(cert.expiryDate || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">مرجع صادرکننده (شخص ثالث / طب کار)</td>
          <td class="spec-val">${escapeHtml(cert.issuerOrganization || '---')}</td>
          <td class="spec-lbl">وضعیت اعتبار کنونی</td>
          <td class="spec-val"><strong>${escapeHtml(getCertValidityLabel(cert))}</strong></td>
        </tr>
        ${
          cert.resistanceOhmOrCapacity
            ? `<tr><td class="spec-lbl">مشخصه فنی / ظرفیت / اهم</td><td class="spec-val" colspan="3">${escapeHtml(cert.resistanceOhmOrCapacity)}</td></tr>`
            : ''
        }
      </table>
      <div class="resolution-box">
        <strong>نتیجه معاینه، حدود مجاز و ملاحظات فنی:</strong> ${escapeHtml(cert.notes || '---')}
      </div>
    </section>
  `);

  if (config.includeWorkflowHistory && Array.isArray((cert as any).workflowHistory)) {
    parts.push(renderWorkflowHistorySection((cert as any).workflowHistory, sec++));
  }

  return parts.join('');
};

// --- 8. REGISTERS & EXECUTIVE DOSSIER ---

const buildPermitRegisterHtml = (data: HseComputedWorkspace): string => `
  <section class="block-gap">
    <div class="section-bar">دفتر ثبت جامع مجوزهای کار ایمن (PTW Register — ${formatFaNumber(data.scopedPermits.length)} فقره)</div>
    <table class="formal-table compact-table">
      <thead>
        <tr>
          <th style="width: 5%;">ردیف</th>
          <th style="width: 13%;">شماره پرمیت</th>
          <th style="width: 11%;">تاریخ صدور</th>
          <th style="width: 15%;">نوع مجوز</th>
          <th style="text-align: right;">عنوان عملیات و موقعیت</th>
          <th style="width: 10%;">ریسک</th>
          <th style="width: 8%;">نفرات</th>
          <th style="width: 18%;">وضعیت</th>
        </tr>
      </thead>
      <tbody>
        ${
          data.scopedPermits.length > 0
            ? data.scopedPermits
                .map(
                  (p, i) => `
              <tr class="${p.validityStatus === 'SUSPENDED_SWO' || p.validityStatus === 'SUSPENDED' || p.validityStatus === 'EXPIRED' ? 'deduction-row' : ''}">
                <td class="num-cell">${formatFaNumber(i + 1)}</td>
                <td class="center-cell mono-code">${escapeHtml(p.permitNumber)}</td>
                <td class="center-cell mono-code">${escapeHtml(p.permitDate || p.startDate || '---')}</td>
                <td class="center-cell">${escapeHtml(HseService.getPermitTypeLabel(p.permitType))}</td>
                <td class="desc-cell strong">${escapeHtml(p.title || p.description)}<div class="row-subnote">${escapeHtml(p.location || '---')}</div></td>
                <td class="center-cell">${escapeHtml(getRiskLevelLabel(p.riskLevel))}</td>
                <td class="num-cell">${formatFaNumber(Number(p.workerCount ?? p.workersCount ?? 0))}</td>
                <td class="center-cell">${escapeHtml(getPermitStatusLabel(p))}</td>
              </tr>`,
                )
                .join('')
            : `<tr><td colspan="8" class="empty-cell">مجوزی در این محدوده یافت نشد.</td></tr>`
        }
      </tbody>
    </table>
  </section>
`;

const buildIncidentRegisterHtml = (project: Project | undefined, data: HseComputedWorkspace): string => {
  const currency = project?.currency || 'ریال';
  const totalLwd = data.scopedIncidents.reduce((s, x) => s + Number(x.lostWorkDays || 0), 0);
  const totalDamage = data.scopedIncidents.reduce((s, x) => s + Number(x.equipmentDamageCost || 0), 0);
  return `
    <section class="block-gap">
      <div class="section-bar">دفتر ثبت جامع حوادث، شبه‌حوادث و توقفات ایمنی (${formatFaNumber(data.scopedIncidents.length)} مورد)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 13%;">کد حادثه</th>
            <th style="width: 11%;">تاریخ</th>
            <th style="width: 16%;">نوع رویداد</th>
            <th style="text-align: right;">شرح و موقعیت</th>
            <th style="width: 11%;">شدت</th>
            <th style="width: 9%;">LWD (روز)</th>
            <th style="width: 14%;">برآورد خسارت (${escapeHtml(currency)})</th>
          </tr>
        </thead>
        <tbody>
          ${
            data.scopedIncidents.length > 0
              ? data.scopedIncidents
                  .map(
                    (inc, i) => `
                <tr class="${inc.severity === 'HIGH' || inc.incidentType === 'FATALITY' ? 'deduction-row' : ''}">
                  <td class="num-cell">${formatFaNumber(i + 1)}</td>
                  <td class="center-cell mono-code">${escapeHtml(inc.incidentNumber)}</td>
                  <td class="center-cell mono-code">${escapeHtml(inc.incidentDate)}</td>
                  <td class="center-cell">${escapeHtml(INCIDENT_TYPE_LABELS[inc.incidentType as keyof typeof INCIDENT_TYPE_LABELS] || inc.incidentType)}</td>
                  <td class="desc-cell strong">${escapeHtml(inc.title)}<div class="row-subnote">${escapeHtml(inc.location || '---')}</div></td>
                  <td class="center-cell">${escapeHtml(getSeverityLabel(inc.severity))}</td>
                  <td class="num-cell">${formatFaNumber(Number(inc.lostWorkDays || 0))}</td>
                  <td class="num-cell">${formatFaCurrency(Number(inc.equipmentDamageCost || 0))}</td>
                </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="8" class="empty-cell">حادثه یا شبه‌حادثه‌ای در این محدوده ثبت نشده است.</td></tr>`
          }
        </tbody>
        ${
          data.scopedIncidents.length > 0
            ? `<tfoot class="subtotal-footer"><tr class="grand-row"><td colspan="6" class="desc-cell">جمع کل روزهای کاری تلف‌شده و خسارت مالی ثبت‌شده</td><td class="num-cell">${formatFaNumber(totalLwd)}</td><td class="num-cell">${formatFaCurrency(totalDamage)}</td></tr></tfoot>`
            : ''
        }
      </table>
    </section>
  `;
};

const buildEnvRegisterHtml = (data: HseComputedWorkspace): string => `
  <section class="block-gap">
    <div class="section-bar">دفتر ثبت جامع پایش‌های زیست‌محیطی و مدیریت پسماند (${formatFaNumber(data.scopedEnvironmental.length)} گزارش)</div>
    <table class="formal-table compact-table">
      <thead>
        <tr>
          <th style="width: 5%;">ردیف</th>
          <th style="width: 13%;">کد گزارش</th>
          <th style="width: 11%;">تاریخ</th>
          <th style="width: 16%;">جنبه زیست‌محیطی</th>
          <th style="text-align: right;">عنوان و مشاهدات</th>
          <th style="width: 15%;">بازرس</th>
          <th style="width: 18%;">وضعیت انطباق</th>
        </tr>
      </thead>
      <tbody>
        ${
          data.scopedEnvironmental.length > 0
            ? data.scopedEnvironmental
                .map(
                  (e, i) => `
              <tr class="${e.complianceStatus === 'NON_COMPLIANT' ? 'deduction-row' : ''}">
                <td class="num-cell">${formatFaNumber(i + 1)}</td>
                <td class="center-cell mono-code">${escapeHtml(e.reportNumber)}</td>
                <td class="center-cell mono-code">${escapeHtml(e.reportDate)}</td>
                <td class="center-cell">${escapeHtml(ENVIRONMENTAL_ASPECT_LABELS[e.aspect] || e.aspect)}</td>
                <td class="desc-cell strong">${escapeHtml(e.title)}<div class="row-subnote">${escapeHtml(e.location || '---')}</div></td>
                <td class="center-cell">${escapeHtml(e.inspectorName || '---')}</td>
                <td class="center-cell">${escapeHtml(getEnvComplianceLabel(e.complianceStatus))}</td>
              </tr>`,
                )
                .join('')
            : `<tr><td colspan="7" class="empty-cell">گزارش زیست‌محیطی در این محدوده ثبت نشده است.</td></tr>`
        }
      </tbody>
    </table>
  </section>
`;

const buildNcrCertRegisterHtml = (project: Project | undefined, data: HseComputedWorkspace): string => {
  const currency = project?.currency || 'ریال';
  return `
    <section class="block-gap">
      <div class="section-bar">۱. دفتر ثبت اخطارهای ایمنی (HSE NCR) و دستورات توقف کار ماده ۲۱ (${formatFaNumber(data.scopedNcrs.length)} مورد)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 13%;">شماره NCR</th>
            <th style="width: 10%;">تاریخ صدور</th>
            <th style="text-align: right;">موضوع نقض و موقعیت</th>
            <th style="width: 11%;">شدت</th>
            <th style="width: 10%;">توقف کار (SWO)</th>
            <th style="width: 14%;">جریمه ماده ۲۱ (${escapeHtml(currency)})</th>
            <th style="width: 16%;">وضعیت</th>
          </tr>
        </thead>
        <tbody>
          ${
            data.scopedNcrs.length > 0
              ? data.scopedNcrs
                  .map(
                    (n, i) => `
                <tr class="${n.stopWorkOrderIssued && n.status !== 'CLOSED' ? 'deduction-row' : ''}">
                  <td class="num-cell">${formatFaNumber(i + 1)}</td>
                  <td class="center-cell mono-code">${escapeHtml(n.ncrNumber)}</td>
                  <td class="center-cell mono-code">${escapeHtml(n.date)}</td>
                  <td class="desc-cell strong">${escapeHtml(n.title)}<div class="row-subnote">${escapeHtml(n.location || '---')}</div></td>
                  <td class="center-cell">${escapeHtml(getSeverityLabel(n.severity))}</td>
                  <td class="center-cell">${n.stopWorkOrderIssued ? 'بله (SWO)' : 'خیر'}</td>
                  <td class="num-cell">${formatFaCurrency(Number(n.financialPenaltyAmount || 0))}</td>
                  <td class="center-cell">${escapeHtml(getNcrStatusLabel(n))}</td>
                </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="8" class="empty-cell">موردی ثبت نشده است.</td></tr>`
          }
        </tbody>
        ${
          data.scopedNcrs.length > 0
            ? `<tfoot class="subtotal-footer"><tr class="grand-row"><td colspan="6" class="desc-cell">جمع جرایم مالی ماده ۲۱ در پرونده‌های فوق</td><td class="num-cell">${formatFaCurrency(data.totalArticle21Penalty)}</td><td class="center-cell">${formatFaNumber(data.openNcrsCount)} باز</td></tr></tfoot>`
            : ''
        }
      </table>
    </section>

    <section class="block-gap">
      <div class="section-bar">۲. دفتر ثبت گواهینامه‌های سلامت تجهیزات و معاینات طب کار ماده ۹۲ (${formatFaNumber(data.scopedCerts.length)} فقره)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 14%;">شماره گواهی</th>
            <th style="width: 22%;">طبقه‌بندی</th>
            <th style="text-align: right;">نام تجهیز / پرسنل</th>
            <th style="width: 11%;">تاریخ صدور</th>
            <th style="width: 11%;">تاریخ انقضا</th>
            <th style="width: 17%;">وضعیت اعتبار</th>
          </tr>
        </thead>
        <tbody>
          ${
            data.scopedCerts.length > 0
              ? data.scopedCerts
                  .map((c, i) => {
                    const st = HseService.getCertificateValidityStatus(c);
                    return `
                <tr class="${st === 'EXPIRED' || st === 'REJECTED' ? 'deduction-row' : ''}">
                  <td class="num-cell">${formatFaNumber(i + 1)}</td>
                  <td class="center-cell mono-code">${escapeHtml(c.certNumber)}</td>
                  <td class="center-cell">${escapeHtml(getCertCategoryLabel(c.certType))}</td>
                  <td class="desc-cell strong">${escapeHtml(c.subjectName)}</td>
                  <td class="center-cell mono-code">${escapeHtml(c.issueDate)}</td>
                  <td class="center-cell mono-code">${escapeHtml(c.expiryDate)}</td>
                  <td class="center-cell">${escapeHtml(getCertValidityLabel(c))}</td>
                </tr>`;
                  })
                  .join('')
              : `<tr><td colspan="7" class="empty-cell">گواهینامه‌ای ثبت نشده است.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `;
};

const buildExecutiveHseDossierHtml = (
  project: Project | undefined,
  data: HseComputedWorkspace,
): string => {
  const currency = project?.currency || 'ریال';
  const expiredOrSoonCerts = data.scopedCerts.filter((c) => {
    const st = HseService.getCertificateValidityStatus(c);
    return st === 'EXPIRED' || st === 'EXPIRING_SOON' || st === 'REJECTED';
  });
  const openSwos = data.scopedNcrs.filter((n) => n.status !== 'CLOSED' && (n.stopWorkOrderIssued || n.severity === 'STOP_WORK_ORDER'));

  return `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. خلاصه شاخص‌های کلان ایمنی، بهداشت و محیط زیست پروژه (Executive HSE KPIs)</div>
      <table class="formal-table compact-table center-cells">
        <thead>
          <tr>
            <th>نفر-ساعت ایمن بدون حادثه</th>
            <th>ضریب تکرار حوادث (LTIFR)</th>
            <th>پرمیت‌های فعال / کل</th>
            <th>حوادث کل / باز</th>
            <th>انطباق زیست‌محیطی</th>
            <th>اخطارهای SWO فعال</th>
            <th>جمع جرایم ماده ۲۱ (${escapeHtml(currency)})</th>
            <th>گواهی‌های منقضی/آستانه انقضا</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell strong">${formatFaNumber(data.totalSafeManHours)}</td>
            <td class="num-cell strong">${formatFaNumber(data.ltifr, 2)}</td>
            <td class="num-cell">${formatFaNumber(data.activePermitsCount)} / ${formatFaNumber(data.scopedPermits.length)}</td>
            <td class="num-cell">${formatFaNumber(data.scopedIncidents.length)} / ${formatFaNumber(data.openIncidentsCount)}</td>
            <td class="num-cell strong">${formatFaNumber(data.envComplianceRate)}٪</td>
            <td class="num-cell strong">${formatFaNumber(data.swoCount)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.totalArticle21Penalty)}</td>
            <td class="num-cell">${formatFaNumber(data.expiredCertsCount)} منقضی / ${formatFaNumber(data.expiringSoonCertsCount)} نزدیک</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="block-gap">
      <div class="section-bar">۲. فهرست هشدارهای بحرانی، دستورات توقف کار (SWO) و گواهی‌های منقضی نیازمند اقدام فوری</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 18%;">نوع هشدار</th>
            <th style="width: 14%;">کد مدرک</th>
            <th style="text-align: right;">موضوع و جبهه کاری</th>
            <th style="width: 24%; text-align: right;">وضعیت و اثر قراردادی</th>
          </tr>
        </thead>
        <tbody>
          ${
            openSwos.length === 0 && expiredOrSoonCerts.length === 0
              ? `<tr><td colspan="5" class="empty-cell">در حال حاضر هیچ دستور توقف کار فعال یا گواهینامه منقضی‌شده‌ای وجود ندارد.</td></tr>`
              : [
                  ...openSwos.map(
                    (n, idx) => `
                  <tr class="deduction-row">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell"><span class="type-tag type-deduction">${n.stopWorkOrderIssued ? 'توقف کار ماده ۲۱ (SWO)' : 'اخطار بحرانی HSE'}</span></td>
                    <td class="center-cell mono-code">${escapeHtml(n.ncrNumber)}</td>
                    <td class="desc-cell strong">${escapeHtml(n.title)} — ${escapeHtml(n.location || '---')}</td>
                    <td class="desc-cell">${escapeHtml(getNcrStatusLabel(n))} | جریمه: ${formatFaCurrency(Number(n.financialPenaltyAmount || 0))} ${escapeHtml(currency)}</td>
                  </tr>`,
                  ),
                  ...expiredOrSoonCerts.map(
                    (c, idx) => `
                  <tr class="${HseService.getCertificateValidityStatus(c) === 'EXPIRED' ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(openSwos.length + idx + 1)}</td>
                    <td class="center-cell"><span class="type-tag type-starred">اعتبار گواهی ماده ۹۲</span></td>
                    <td class="center-cell mono-code">${escapeHtml(c.certNumber)}</td>
                    <td class="desc-cell strong">${escapeHtml(c.subjectName)}</td>
                    <td class="desc-cell">${escapeHtml(getCertValidityLabel(c))} — انقضا: ${escapeHtml(c.expiryDate)}</td>
                  </tr>`,
                  ),
                ].join('')
          }
        </tbody>
      </table>
    </section>

    ${buildPermitRegisterHtml({ ...data, scopedPermits: data.scopedPermits.slice(0, 12) })}
    ${buildIncidentRegisterHtml(project, { ...data, scopedIncidents: data.scopedIncidents.slice(0, 10) })}
  `;
};

// --- MAIN REPORT BUILDER ---

export const buildOfficialHseReportParts = (
  project: Project | undefined,
  data: HseComputedWorkspace,
  config: HseReportConfig,
): OfficialEstimateReportParts => {
  const safeContractCode = (project?.contractNumber || project?.id || '001').replace(/\s+/g, '-');
  const scopeBase =
    config.scopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
      ? config.activeFiltersSummary
      : 'کل اسناد و سوابق HSE پروژه';
  const workflowLabel =
    config.workflowFilter === 'APPROVED_ONLY'
      ? 'فقط اسناد تاییدشده / مختومه'
      : config.workflowFilter === 'OPEN_PENDING_ONLY'
        ? 'فقط اسناد باز / در انتظار'
        : config.workflowFilter === 'REJECTED_OR_SWO'
          ? 'فقط موارد ردشده / توقف کار / منقضی'
          : 'همه وضعیت‌ها';

  let reportTitle = '';
  let subTitle = '';
  let docCode = '';
  let scopeText = `${scopeBase} (${workflowLabel})`;
  let innerSectionsHtml = '';

  switch (config.kind) {
    case 'SINGLE_PERMIT': {
      const no = data.targetPermit?.permitNumber || '000';
      reportTitle = 'مجوز رسمی انجام کار ایمن (Permit to Work - PTW)';
      subTitle = `${data.contractBadge} — شماره مجوز: ${no} مورخ ${data.targetPermit?.permitDate || '---'}`;
      docCode = `PMIS-HSE-PTW-${no.replace(/\s+/g, '-')}`;
      scopeText = `مجوز کار شماره ${no}`;
      innerSectionsHtml = buildSinglePermitHtml(project, data, config);
      break;
    }
    case 'SINGLE_INCIDENT': {
      const no = data.targetIncident?.incidentNumber || '000';
      reportTitle = 'فرم رسمی گزارش، ریشه‌یابی و اقدام اصلاحی حادثه (Incident / RCA)';
      subTitle = `${data.contractBadge} — کد رویداد: ${no} مورخ ${data.targetIncident?.incidentDate || '---'}`;
      docCode = `PMIS-HSE-INC-${no.replace(/\s+/g, '-')}`;
      scopeText = `پرونده حادثه شماره ${no}`;
      innerSectionsHtml = buildSingleIncidentHtml(project, data, config);
      break;
    }
    case 'SINGLE_ENVIRONMENTAL': {
      const no = data.targetEnv?.reportNumber || '000';
      reportTitle = 'فرم رسمی بازرسی و پایش شاخص‌های زیست‌محیطی (ISO 14001)';
      subTitle = `${data.contractBadge} — شماره گزارش: ${no} مورخ ${data.targetEnv?.reportDate || '---'}`;
      docCode = `PMIS-HSE-ENV-${no.replace(/\s+/g, '-')}`;
      scopeText = `گزارش محیط زیست شماره ${no}`;
      innerSectionsHtml = buildSingleEnvHtml(project, data, config);
      break;
    }
    case 'SINGLE_PERIODIC': {
      const no = data.targetPeriodic?.reportNumber || '000';
      reportTitle = `گزارش رسمی عملکرد دوره‌ای HSE (${data.targetPeriodic?.reportType === 'MONTHLY' ? 'ماهانه' : 'هفتگی'})`;
      subTitle = `${data.contractBadge} — دوره ${data.targetPeriodic?.periodStart || data.targetPeriodic?.startDate || '---'} الی ${data.targetPeriodic?.periodEnd || data.targetPeriodic?.endDate || '---'}`;
      docCode = `PMIS-HSE-REP-${no.replace(/\s+/g, '-')}`;
      scopeText = `گزارش دوره‌ای شماره ${no}`;
      innerSectionsHtml = buildSinglePeriodicHtml(project, data, config);
      break;
    }
    case 'SINGLE_PLAN': {
      const no = data.targetPlan?.planNumber || '000';
      reportTitle = 'سند رسمی برنامه جامع مدیریت بهداشت، ایمنی و محیط زیست (HSE Plan)';
      subTitle = `${data.contractBadge} — کد طرح: ${no} (ویرایش ${data.targetPlan?.revision || '1.0'})`;
      docCode = `PMIS-HSE-PLN-${no.replace(/\s+/g, '-')}`;
      scopeText = `طرح جامع HSE شماره ${no}`;
      innerSectionsHtml = buildSinglePlanHtml(project, data, config);
      break;
    }
    case 'SINGLE_NCR': {
      const no = data.targetNcr?.ncrNumber || '000';
      reportTitle = 'اخطاریه رسمی ایمنی، عدم انطباق و دستور توقف کار (HSE NCR / SWO)';
      subTitle = `${data.contractBadge} — ماده ۲۱ شرایط عمومی پیمان — کد: ${no}`;
      docCode = `PMIS-HSE-NCR-${no.replace(/\s+/g, '-')}`;
      scopeText = `پرونده اخطار ایمنی شماره ${no}`;
      innerSectionsHtml = buildSingleNcrHtml(project, data, config);
      break;
    }
    case 'SINGLE_CERT': {
      const no = data.targetCert?.certNumber || '000';
      reportTitle = 'سند گواهینامه ایمنی تجهیزات و معاینات سلامت شغلی (ماده ۹۲)';
      subTitle = `${data.contractBadge} — شماره گواهینامه: ${no} — انقضا: ${data.targetCert?.expiryDate || '---'}`;
      docCode = `PMIS-HSE-CRT-${no.replace(/\s+/g, '-')}`;
      scopeText = `گواهینامه شماره ${no}`;
      innerSectionsHtml = buildSingleCertHtml(project, data, config);
      break;
    }
    case 'PERMIT_REGISTER':
      reportTitle = 'دفتر ثبت جامع مجوزهای کار ایمن کارگاهی (PTW Register)';
      subTitle = `${data.contractBadge} — بازه ${data.periodRangeLabel}`;
      docCode = `PMIS-HSE-REG-PTW-${safeContractCode}`;
      innerSectionsHtml = buildPermitRegisterHtml(data);
      break;
    case 'INCIDENT_REGISTER':
      reportTitle = 'دفتر ثبت جامع حوادث، شبه‌حوادث و توقفات کارگاهی';
      subTitle = `${data.contractBadge} — بازه ${data.periodRangeLabel}`;
      docCode = `PMIS-HSE-REG-INC-${safeContractCode}`;
      innerSectionsHtml = buildIncidentRegisterHtml(project, data);
      break;
    case 'ENV_REGISTER':
      reportTitle = 'دفتر ثبت جامع پایش‌های زیست‌محیطی و پسماند (ISO 14001)';
      subTitle = `${data.contractBadge} — بازه ${data.periodRangeLabel}`;
      docCode = `PMIS-HSE-REG-ENV-${safeContractCode}`;
      innerSectionsHtml = buildEnvRegisterHtml(data);
      break;
    case 'NCR_CERT_REGISTER':
      reportTitle = 'دفتر ثبت اخطارهای ایمنی (ماده ۲۱) و گواهینامه‌های سلامت (ماده ۹۲)';
      subTitle = `${data.contractBadge} — بازه ${data.periodRangeLabel}`;
      docCode = `PMIS-HSE-REG-NCR-${safeContractCode}`;
      innerSectionsHtml = buildNcrCertRegisterHtml(project, data);
      break;
    default:
      reportTitle = 'کارنامه جامع و مدیریتی بهداشت، ایمنی و محیط زیست (HSE Executive Dossier)';
      subTitle = `${data.contractBadge} — پایش عملکرد، ریسک‌ها و توقفات پیمان`;
      docCode = `PMIS-HSE-EXEC-${safeContractCode}`;
      innerSectionsHtml = buildExecutiveHseDossierHtml(project, data);
      break;
  }

  return assembleOfficialReportParts({
    project,
    reportTitle,
    subTitle,
    docCode,
    scopeText,
    orientation: config.orientation,
    innerSectionsHtml,
    signatories: data.signatories,
  });
};

// --- CSV / EXCEL EXPORT (UTF-8 BOM) ---

const escapeCsvCell = (val: unknown): string => {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const exportHseReportCsv = (
  project: Project | undefined,
  data: HseComputedWorkspace,
  config: HseReportConfig,
): void => {
  const lines: string[] = [];
  const safeName = (project?.title || 'hse').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  let filename = `HSE_Report_${safeName}.csv`;

  if (config.kind === 'SINGLE_PERMIT' && data.targetPermit) {
    const p = data.targetPermit;
    filename = `HSE_PTW_${(p.permitNumber || '001').replace(/[^\w\u0600-\u06FF-]+/g, '_')}_${safeName}.csv`;
    lines.push(['ردیف', 'شماره پرمیت', 'شرح بند چک‌لیست', 'وضعیت', 'توضیحات'].map(escapeCsvCell).join(','));
    (p.checklists || []).forEach((c, i) => {
      lines.push([i + 1, p.permitNumber, c.question, c.status, c.comments || '---'].map(escapeCsvCell).join(','));
    });
  } else if (config.kind === 'PERMIT_REGISTER') {
    filename = `HSE_Permits_${safeName}.csv`;
    lines.push(['ردیف', 'شماره پرمیت', 'تاریخ', 'انقضا', 'نوع مجوز', 'عنوان', 'موقعیت', 'ریسک', 'نفرات', 'وضعیت'].map(escapeCsvCell).join(','));
    data.scopedPermits.forEach((p, i) => {
      lines.push([i + 1, p.permitNumber, p.permitDate || p.startDate || '---', p.endDate || '---', HseService.getPermitTypeLabel(p.permitType), p.title || p.description, p.location, getRiskLevelLabel(p.riskLevel), p.workerCount ?? p.workersCount ?? 0, getPermitStatusLabel(p)].map(escapeCsvCell).join(','));
    });
  } else if (config.kind === 'INCIDENT_REGISTER' || config.kind === 'SINGLE_INCIDENT') {
    filename = `HSE_Incidents_${safeName}.csv`;
    lines.push(['ردیف', 'شماره حادثه', 'تاریخ', 'نوع رویداد', 'عنوان', 'موقعیت', 'شدت', 'روزهای تلف‌شده', 'خسارت مالی'].map(escapeCsvCell).join(','));
    const list = config.kind === 'SINGLE_INCIDENT' && data.targetIncident ? [data.targetIncident] : data.scopedIncidents;
    list.forEach((inc, i) => {
      lines.push([i + 1, inc.incidentNumber, inc.incidentDate, INCIDENT_TYPE_LABELS[inc.incidentType], inc.title, inc.location, getSeverityLabel(inc.severity), inc.lostWorkDays || 0, inc.equipmentDamageCost || 0].map(escapeCsvCell).join(','));
    });
  } else if (config.kind === 'ENV_REGISTER' || config.kind === 'SINGLE_ENVIRONMENTAL') {
    filename = `HSE_Environmental_${safeName}.csv`;
    lines.push(['ردیف', 'شماره گزارش', 'تاریخ', 'جنبه', 'عنوان', 'موقعیت', 'بازرس', 'وضعیت انطباق'].map(escapeCsvCell).join(','));
    const list = config.kind === 'SINGLE_ENVIRONMENTAL' && data.targetEnv ? [data.targetEnv] : data.scopedEnvironmental;
    list.forEach((e, i) => {
      lines.push([i + 1, e.reportNumber, e.reportDate, ENVIRONMENTAL_ASPECT_LABELS[e.aspect] || e.aspect, e.title, e.location, e.inspectorName, getEnvComplianceLabel(e.complianceStatus)].map(escapeCsvCell).join(','));
    });
  } else if (config.kind === 'NCR_CERT_REGISTER' || config.kind === 'SINGLE_NCR' || config.kind === 'SINGLE_CERT') {
    filename = `HSE_NCR_Certs_${safeName}.csv`;
    lines.push(['بخش', 'شماره سند', 'عنوان', 'تاریخ صدور', 'مهلت / انقضا', 'توقف کار / دسته‌بندی', 'جریمه مالی', 'وضعیت'].map(escapeCsvCell).join(','));
    const ncrs = config.kind === 'SINGLE_NCR' && data.targetNcr ? [data.targetNcr] : config.kind === 'SINGLE_CERT' ? [] : data.scopedNcrs;
    const certs = config.kind === 'SINGLE_CERT' && data.targetCert ? [data.targetCert] : config.kind === 'SINGLE_NCR' ? [] : data.scopedCerts;
    ncrs.forEach((n) => {
      lines.push(['HSE NCR', n.ncrNumber, n.title, n.date, n.deadlineDate, n.stopWorkOrderIssued ? 'SWO' : 'عادی', n.financialPenaltyAmount || 0, getNcrStatusLabel(n)].map(escapeCsvCell).join(','));
    });
    certs.forEach((c) => {
      lines.push(['گواهی ماده ۹۲', c.certNumber, c.subjectName, c.issueDate, c.expiryDate, getCertCategoryLabel(c.certType), 0, getCertValidityLabel(c)].map(escapeCsvCell).join(','));
    });
  } else {
    filename = `HSE_Executive_${safeName}.csv`;
    lines.push(['شاخص', 'مقدار', 'واحد / جزئیات'].map(escapeCsvCell).join(','));
    [
      ['نفر-ساعت ایمن بدون حادثه', data.totalSafeManHours, 'ساعت'],
      ['نرخ تکرار حادثه (LTIFR)', data.ltifr, 'شاخص'],
      ['مجوزهای فعال کار', data.activePermitsCount, `از ${data.scopedPermits.length} پرمیت`],
      ['حوادث ثبت‌شده', data.scopedIncidents.length, `${data.openIncidentsCount} باز`],
      ['انطباق زیست‌محیطی', `${data.envComplianceRate}%`, `${data.scopedEnvironmental.length} پایش`],
      ['توقف کار ماده ۲۱ فعال', data.swoCount, `${data.openNcrsCount} اخطار باز`],
      ['جمع جرایم ماده ۲۱', data.totalArticle21Penalty, project?.currency || 'ریال'],
      ['گواهینامه‌های منقضی', data.expiredCertsCount, `${data.expiringSoonCertsCount} در آستانه انقضا`],
    ].forEach((r) => lines.push(r.map(escapeCsvCell).join(',')));
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
