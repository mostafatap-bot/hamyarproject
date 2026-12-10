import {
  MrsRecord,
  Project,
  WorkflowEvent,
  WorkflowStatus,
} from '../types';
import {
  QCInspection,
  NonConformanceReport,
  QCLabTest,
  ITPPointType,
  NCRSeverity,
  NCRDisposition,
} from '../src/types/qc';
import { WorkflowService } from './workflowService';
import {
  QcService,
  QCContractType,
  ContractualQcAnalytics,
  LabComplianceStatus,
} from './qcService';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  OfficialSignatoryBox,
  assembleOfficialReportParts,
  escapeHtml,
  formatFaCurrency,
  formatFaNumber,
  resolveAggregatedSignatories,
} from './officialReportTemplate';
import { formatSignatureDate } from '../src/utils/userFormatter';

export type QcReportKind =
  | 'SINGLE_RFI'
  | 'SINGLE_NCR'
  | 'SINGLE_LAB'
  | 'RFI_REGISTER'
  | 'NCR_REGISTER'
  | 'LAB_MRS_SUMMARY'
  | 'EXECUTIVE_CONTRACTUAL';

export type QcScopeMode = 'ALL_PROJECT' | 'ACTIVE_FILTERS';
export type QcWorkflowFilter =
  | 'ALL'
  | 'APPROVED_ONLY'
  | 'OPEN_PENDING_ONLY'
  | 'REJECTED_NONCOMPLIANT';

export interface QcReportConfig {
  kind: QcReportKind;
  orientation: OfficialPrintOrientation;
  scopeMode: QcScopeMode;
  workflowFilter: QcWorkflowFilter;
  selectedRfiId?: string;
  selectedNcrId?: string;
  selectedLabId?: string;
  includeChecklists: boolean;
  includeContractualImpact: boolean;
  includeWorkflowHistory: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export interface QcWbsOptionMeta {
  code: string;
  title: string;
  weightPercent?: number;
  milestoneCondition?: string;
  allocatedAmount?: number;
}

export interface QcWorkspaceInput {
  contractType: QCContractType;
  allInspections: QCInspection[];
  filteredInspections: QCInspection[];
  allNcrs: NonConformanceReport[];
  filteredNcrs: NonConformanceReport[];
  allLabTests: QCLabTest[];
  filteredLabTests: QCLabTest[];
  mrsRecords: MrsRecord[];
  wbsOptions: QcWbsOptionMeta[];
}

export interface QcComputedWorkspace {
  contractType: QCContractType;
  contractBadge: string;
  targetRfi: QCInspection | null;
  targetNcr: NonConformanceReport | null;
  targetLab: QCLabTest | null;
  scopedInspections: QCInspection[];
  scopedNcrs: NonConformanceReport[];
  scopedLabTests: QCLabTest[];
  mrsRecords: MrsRecord[];
  analytics: ContractualQcAnalytics;
  labStats: ReturnType<typeof QcService.calculateLabComplianceStats>;
  signatories: OfficialSignatoryBox[];
  periodRangeLabel: string;
}

// --- FORMAL PERSIAN LABEL HELPERS ---

export const getQcDisciplineLabel = (disc?: string): string => {
  const map: Record<string, string> = {
    CIVIL: 'ابنیه و ساختمان',
    CONCRETE: 'بتن و سازه بتنی',
    REBAR: 'آرماتوربندی و قالب‌بندی',
    STEEL: 'اسکلت فلزی',
    WELDING: 'جوشکاری و NDT',
    EARTHWORK: 'خاکبرداری و زیرسازی',
    STRUCTURAL: 'سازه و فونداسیون',
    MECHANICAL: 'تاسیسات مکانیکی',
    ELECTRICAL: 'تاسیسات برقی',
    ARCHITECTURAL: 'معماری و نازک‌کاری',
    PIPING: 'لوله‌کشی و پایپینگ',
    ROAD: 'راه‌سازی و آسفالت',
    WATER: 'آب و فاضلاب',
    INSTRUMENTATION: 'ابزار دقیق',
    SAFETY: 'ایمنی و HSE',
  };
  const key = String(disc || '').toUpperCase().trim();
  return map[key] || disc || 'عمومی';
};

export const getItpPointLabel = (pt?: ITPPointType | string): string => {
  switch (String(pt || '').toUpperCase()) {
    case 'HOLD':
    case 'HOLD_POINT':
      return 'نقطه توقف اجباری (H - Hold Point)';
    case 'WITNESS':
    case 'WITNESS_POINT':
      return 'نقطه شاهد (W - Witness Point)';
    case 'REVIEW':
      return 'بازبینی مدارک (R - Review)';
    case 'SURVEILLANCE':
      return 'پایش دوره‌ای (S - Surveillance)';
    default:
      return 'بازرسی استاندارد (Witness)';
  }
};

export const getItpPointShortLabel = (pt?: ITPPointType | string): string => {
  switch (String(pt || '').toUpperCase()) {
    case 'HOLD':
    case 'HOLD_POINT':
      return 'Hold (H)';
    case 'WITNESS':
    case 'WITNESS_POINT':
      return 'Witness (W)';
    case 'REVIEW':
      return 'Review (R)';
    case 'SURVEILLANCE':
      return 'Surv. (S)';
    default:
      return 'Witness (W)';
  }
};

export const getRfiStatusLabel = (insp: QCInspection): string => {
  if (insp.isFinalFrozen || insp.workflowStatus === WorkflowStatus.APPROVED_BY_EMPLOYER || insp.workflowStatus === WorkflowStatus.APPROVED_FINAL) {
    return 'تایید نهایی و قطعی';
  }
  const st = String(insp.status || '').toUpperCase();
  if (st === 'APPROVED' || st === 'PASSED') return 'تاییدشده (منطبق)';
  if (st === 'CONDITIONAL') return 'تایید مشروط با ملاحظات';
  if (st === 'REJECTED' || st === 'FAILED') return 'عدم تایید (مردود)';
  if (st === 'IN_PROGRESS') return 'در حال بازرسی';
  return WorkflowService.getStatusLabel(insp.workflowStatus || (insp.status as any)) || 'در انتظار بررسی';
};

export const getNcrStatusLabel = (ncr: NonConformanceReport): string => {
  if (ncr.isFinalFrozen || ncr.status === 'CLOSED' || ncr.workflowStatus === WorkflowStatus.APPROVED_BY_EMPLOYER || ncr.workflowStatus === WorkflowStatus.APPROVED_FINAL) {
    return 'بسته‌شده / مختومه (تایید نهایی)';
  }
  if (ncr.status === 'VERIFICATION') return 'در انتظار راستی‌آزمایی نهایی';
  if (ncr.status === 'CORRECTIVE_ACTION') return 'در حال اجرای اقدام اصلاحی';
  if (ncr.status === 'OPEN') return 'باز (نیازمند اقدام)';
  return WorkflowService.getStatusLabel(ncr.workflowStatus || (ncr.status as any)) || 'باز';
};

export const getNcrSeverityLabel = (sev?: NCRSeverity | string): string => {
  switch (String(sev || '').toUpperCase()) {
    case 'CRITICAL':
      return 'بسیار حاد (بحرانی)';
    case 'HIGH':
      return 'حاد (بالا)';
    case 'MEDIUM':
      return 'متوسط';
    case 'LOW':
      return 'جزئی (پایین)';
    default:
      return 'متوسط';
  }
};

export const getNcrDispositionLabel = (disp?: NCRDisposition | string): string => {
  const norm = QcService.normalizeNcrDisposition(disp);
  switch (norm) {
    case 'REPAIR':
      return 'اصلاح / تعمیر مهندسی (Repair)';
    case 'REWORK':
      return 'تخریب و اجرای مجدد (Rework)';
    case 'USE_AS_IS_DEDUCTION':
      return 'پذیرش با کسر بها (Use As-Is / Deduction)';
    case 'RETURN_TO_VENDOR':
      return 'مرجوع به تامین‌کننده (Return to Vendor)';
    default:
      return 'در انتظار تعیین تکلیف فنی';
  }
};

export const getLabTestTypeLabel = (raw?: string): string => {
  const norm = QcService.normalizeLabTestType(raw);
  const map: Record<string, string> = {
    CONCRETE_COMPRESSIVE: 'آزمایش مقاومت فشاری بتن (۷ / ۲۸ / ۹۰ روزه)',
    CONCRETE_CUBE: 'آزمایش مقاومت فشاری نمونه‌های بتن',
    CONCRETE_SLUMP: 'آزمایش اسلامپ، دما و هوای بتن تازه',
    STEEL_TENSILE: 'آزمایش کشش، خمش و تقویم میلگرد',
    SOIL_PROCTOR: 'آزمایش دانسیته صحرایی و تراکم خاک',
    AGGREGATE: 'آزمایش دانه‌بندی و ارزش ماسه‌ای مصالح سنگی',
    WELD_NDT: 'آزمایش‌های غیرمخرب جوش (VT/PT/MT/UT/RT)',
    ASPHALT_MARSHALL: 'آزمایش مارشال، درصد قیر و تراکم آسفالت',
  };
  return map[norm] || norm || 'آزمایش تخصصی کارگاهی';
};

export const getLabComplianceLabel = (status?: LabComplianceStatus | string): string => {
  switch (String(status || '').toUpperCase()) {
    case 'COMPLIANT':
      return 'منطبق و مورد تایید';
    case 'CONDITIONAL':
      return 'تایید مشروط';
    case 'NON_COMPLIANT':
      return 'عدم انطباق (مردود)';
    default:
      return 'در انتظار اعلام نظر';
  }
};

export const getMrsQcStatusLabel = (status?: string): string => {
  switch (String(status || '').toUpperCase()) {
    case 'APPROVED':
      return 'تایید کیفی (آزادسازی مصرف)';
    case 'CONDITIONAL':
      return 'تایید مشروط';
    case 'REJECTED':
      return 'مردود / قرنطینه (ممنوعیت مصرف)';
    default:
      return 'در انتظار بازرسی / آزمایش (قرنطینه)';
  }
};

const getChecklistItemStatusLabel = (status?: string): string => {
  switch (String(status || '').toUpperCase()) {
    case 'PASSED':
    case 'APPROVED':
      return 'تایید (Pass)';
    case 'FAILED':
    case 'REJECTED':
      return 'عدم تایید (Fail)';
    case 'CONDITIONAL':
      return 'تایید مشروط';
    case 'NOT_APPLICABLE':
      return 'موضوعیت ندارد (N/A)';
    default:
      return 'در انتظار بررسی';
  }
};

const getContractKindBadge = (ct: QCContractType): string => {
  return QcService.getContractProfile(ct).label;
};

// --- WORKFLOW FILTERING ---

const filterRfisByWorkflow = (list: QCInspection[], wf: QcWorkflowFilter): QCInspection[] => {
  if (wf === 'ALL') return list;
  if (wf === 'APPROVED_ONLY') return list.filter((i) => QcService.isRfiApproved(i));
  if (wf === 'REJECTED_NONCOMPLIANT') {
    return list.filter((i) => {
      const st = String(i.status || '').toUpperCase();
      return st === 'REJECTED' || st === 'FAILED' || st === 'CONDITIONAL' || i.workflowStatus === WorkflowStatus.REJECTED;
    });
  }
  return list.filter((i) => !QcService.isRfiApproved(i));
};

const filterNcrsByWorkflow = (list: NonConformanceReport[], wf: QcWorkflowFilter): NonConformanceReport[] => {
  if (wf === 'ALL') return list;
  if (wf === 'APPROVED_ONLY') return list.filter((n) => !QcService.isNcrOpen(n));
  if (wf === 'REJECTED_NONCOMPLIANT') {
    return list.filter(
      (n) =>
        QcService.isNcrOpen(n) &&
        (n.severity === 'CRITICAL' || n.severity === 'HIGH' || Boolean(n.blocksMilestonePayment) || QcService.isNcrOverdue(n)),
    );
  }
  return list.filter((n) => QcService.isNcrOpen(n));
};

const filterLabsByWorkflow = (list: QCLabTest[], wf: QcWorkflowFilter): QCLabTest[] => {
  if (wf === 'ALL') return list;
  if (wf === 'APPROVED_ONLY') {
    return list.filter((l) => QcService.getEffectiveLabCompliance(l) === 'COMPLIANT');
  }
  if (wf === 'REJECTED_NONCOMPLIANT') {
    return list.filter((l) => {
      const eff = QcService.getEffectiveLabCompliance(l);
      return eff === 'NON_COMPLIANT' || eff === 'CONDITIONAL';
    });
  }
  return list.filter((l) => QcService.getEffectiveLabCompliance(l) === 'PENDING');
};

// --- WORKSPACE COMPUTATION ---

export const computeQcWorkspace = (
  input: QcWorkspaceInput,
  config: QcReportConfig,
  project?: Project,
): QcComputedWorkspace => {
  const baseRfis =
    config.scopeMode === 'ACTIVE_FILTERS' ? input.filteredInspections : input.allInspections;
  const baseNcrs =
    config.scopeMode === 'ACTIVE_FILTERS' ? input.filteredNcrs : input.allNcrs;
  const baseLabs =
    config.scopeMode === 'ACTIVE_FILTERS' ? input.filteredLabTests : input.allLabTests;

  const scopedInspections = filterRfisByWorkflow(baseRfis, config.workflowFilter);
  const scopedNcrs = filterNcrsByWorkflow(baseNcrs, config.workflowFilter);
  const scopedLabTests = filterLabsByWorkflow(baseLabs, config.workflowFilter);

  const targetRfi =
    input.allInspections.find((r) => r.id === config.selectedRfiId) ||
    scopedInspections[0] ||
    input.allInspections[0] ||
    null;

  const targetNcr =
    input.allNcrs.find((n) => n.id === config.selectedNcrId) ||
    scopedNcrs[0] ||
    input.allNcrs[0] ||
    null;

  const targetLab =
    input.allLabTests.find((l) => l.id === config.selectedLabId) ||
    scopedLabTests[0] ||
    input.allLabTests[0] ||
    null;

  const analytics = QcService.computeContractualQcAnalytics({
    contractType: input.contractType,
    inspections: scopedInspections,
    ncrs: scopedNcrs,
    labTests: scopedLabTests,
    mrsRecords: input.mrsRecords,
    wbsOptions: input.wbsOptions,
  });

  const labStats = QcService.calculateLabComplianceStats(scopedLabTests);

  // Collect date range across scoped records
  const allDates: string[] = [];
  scopedInspections.forEach((i) => {
    const d = QcService.normalizeShamsiComparable(i.inspectionDate || i.requestDate);
    if (d) allDates.push(d);
  });
  scopedNcrs.forEach((n) => {
    const d = QcService.normalizeShamsiComparable(n.issueDate);
    if (d) allDates.push(d);
  });
  scopedLabTests.forEach((l) => {
    const d = QcService.normalizeShamsiComparable(l.testDate || l.samplingDate);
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
  if (config.kind === 'SINGLE_RFI') {
    sigDocs = targetRfi ? [targetRfi] : [];
  } else if (config.kind === 'SINGLE_NCR') {
    sigDocs = targetNcr ? [targetNcr] : [];
  } else if (config.kind === 'SINGLE_LAB') {
    sigDocs = targetLab ? [targetLab] : [];
  } else if (config.kind === 'RFI_REGISTER') {
    sigDocs = scopedInspections;
  } else if (config.kind === 'NCR_REGISTER') {
    sigDocs = scopedNcrs;
  } else if (config.kind === 'LAB_MRS_SUMMARY') {
    sigDocs = scopedLabTests;
  } else {
    sigDocs = [...scopedInspections, ...scopedNcrs, ...scopedLabTests];
  }

  const signatories = resolveAggregatedSignatories(
    sigDocs,
    project,
    config.includeDigitalSignatures,
  );

  return {
    contractType: input.contractType,
    contractBadge: getContractKindBadge(input.contractType),
    targetRfi,
    targetNcr,
    targetLab,
    scopedInspections,
    scopedNcrs,
    scopedLabTests,
    mrsRecords: input.mrsRecords,
    analytics,
    labStats,
    signatories,
    periodRangeLabel,
  };
};

// --- SHARED SUB-SECTION: WORKFLOW AUDIT HISTORY ---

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

// --- 1. SINGLE RFI REPORT ---

const buildSingleRfiHtml = (
  project: Project | undefined,
  data: QcComputedWorkspace,
  config: QcReportConfig,
): string => {
  const rfi = data.targetRfi;
  if (!rfi) {
    return `<div class="empty-box">هیچ درخواست بازرسی کیفی (RFI) برای نمایش انتخاب نشده است.</div>`;
  }

  const profile = data.analytics.profile;
  const ct = data.contractType;
  let sec = 1;
  const parts: string[] = [];

  // 1. General & Engineering Spec Table
  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. شناسنامه فنی و مشخصات درخواست بازرسی کیفی (RFI / ITP)</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">شماره درخواست (RFI No)</td>
          <td class="spec-val mono-code">${escapeHtml(rfi.rfiNumber || '---')}</td>
          <td class="spec-lbl">نوع نقطه کنترلی (ITP Point)</td>
          <td class="spec-val"><strong>${escapeHtml(getItpPointLabel(rfi.itpPointType))}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">موضوع و شرح بازرسی</td>
          <td class="spec-val" colspan="3"><strong>${escapeHtml(rfi.title || '---')}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">رشته / گرایش تخصصی</td>
          <td class="spec-val">${escapeHtml(getQcDisciplineLabel(rfi.discipline))}</td>
          <td class="spec-lbl">موقعیت / جبهه کاری (Location)</td>
          <td class="spec-val">${escapeHtml(rfi.location || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">تاریخ درخواست پیمانکار</td>
          <td class="spec-val">${escapeHtml(rfi.requestDate || '---')}</td>
          <td class="spec-lbl">تاریخ انجام بازرسی</td>
          <td class="spec-val">${escapeHtml(rfi.inspectionDate || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">پیمانکار / اکیپ اجرا</td>
          <td class="spec-val">${escapeHtml(rfi.contractor || project?.contractorName || '---')}</td>
          <td class="spec-lbl">بازرس / دستگاه نظارت</td>
          <td class="spec-val">${escapeHtml(rfi.inspector || project?.consultantName || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">شماره نقشه اجرایی (DCC / Rev)</td>
          <td class="spec-val mono-code">${escapeHtml(rfi.drawingNumber || '---')}${rfi.drawingRevision ? ` (Rev: ${escapeHtml(rfi.drawingRevision)})` : ''}</td>
          <td class="spec-lbl">حجم / مقدار بازرسی‌شده</td>
          <td class="spec-val">${rfi.inspectedQuantity ? `${formatFaNumber(rfi.inspectedQuantity, 2)} ${escapeHtml(rfi.inspectedUnit || '')}` : '---'}</td>
        </tr>
        <tr>
          <td class="spec-lbl">نتیجه و وضعیت نهایی بازرسی</td>
          <td class="spec-val" colspan="3"><strong>${escapeHtml(getRfiStatusLabel(rfi))}</strong></td>
        </tr>
      </table>
    </section>
  `);

  // 2. Contractual & Cross-Module Traceability
  if (config.includeContractualImpact) {
    parts.push(`
      <section class="keep-together block-gap">
        <div class="section-bar">${formatFaNumber(sec++)}. پیوند قراردادی و ردیابی بین‌بخشی (${escapeHtml(profile.shortLabel)})</div>
        <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
          <tr>
            <td class="spec-lbl">${escapeHtml(profile.wbsAnchorLabel.replace(/:$/, ''))}</td>
            <td class="spec-val">${escapeHtml(rfi.wbsCode || '---')}${rfi.wbsTitle ? ` — ${escapeHtml(rfi.wbsTitle)}` : ''}</td>
            <td class="spec-lbl">${ct === 'FEHREST_BAHA' ? 'ردیف فهرست‌بها (BOQ)' : 'کد مرجع فنی / ردیف'}</td>
            <td class="spec-val mono-code">${escapeHtml(rfi.boqItemCode || '---')}${rfi.boqItemDescription ? ` — ${escapeHtml(rfi.boqItemDescription)}` : ''}</td>
          </tr>
          <tr>
            <td class="spec-lbl">شماره مجوز کار مرتبط (Permit)</td>
            <td class="spec-val mono-code">${escapeHtml(rfi.linkedPermitNumber || '---')}</td>
            <td class="spec-lbl">شماره صورتجلسه کارکرد مرتبط</td>
            <td class="spec-val mono-code">${escapeHtml(rfi.linkedMinuteNumber || '---')}</td>
          </tr>
          <tr>
            <td class="spec-lbl">سریال قبض مصالح ورودی (MRS)</td>
            <td class="spec-val mono-code">${escapeHtml(rfi.linkedMrsSerial || '---')}</td>
            <td class="spec-lbl">${ct === 'LUMP_SUM' ? 'شرط تحقق مایلستون پرداخت' : 'درصد کسر بهای مشروط'}</td>
            <td class="spec-val">${
              ct === 'LUMP_SUM'
                ? escapeHtml(rfi.milestoneCondition || '---')
                : Number(rfi.deductionPercent || 0) > 0
                  ? `${formatFaNumber(Number(rfi.deductionPercent), 1)}٪`
                  : 'بدون کسر بها'
            }</td>
          </tr>
        </table>
        <div class="sub-note-bar">
          <strong>مبنای حقوقی و قراردادی (${escapeHtml(profile.shortLabel)}):</strong> ${escapeHtml(profile.rfiGuidance)}
        </div>
      </section>
    `);
  }

  // 3. Checklist Table
  if (config.includeChecklists) {
    const checks = Array.isArray(rfi.checklists) ? rfi.checklists : [];
    const passedCnt = checks.filter((c) => c.status === 'PASSED' || c.status === 'APPROVED').length;
    const failedCnt = checks.filter((c) => c.status === 'FAILED' || c.status === 'REJECTED').length;
    const condCnt = checks.filter((c) => c.status === 'CONDITIONAL').length;

    parts.push(`
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sec++)}. جدول ارزیابی بندهای چک‌لیست کنترلی (کل: ${formatFaNumber(checks.length)} | تایید: ${formatFaNumber(passedCnt)} | مشروط: ${formatFaNumber(condCnt)} | مردود: ${formatFaNumber(failedCnt)})</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width: 5%;">ردیف</th>
              <th style="text-align: right;">شرح بند کنترلی و معیار پذیرش</th>
              <th style="width: 11%;">الزام بند</th>
              <th style="width: 16%;">وضعیت انطباق</th>
              <th style="width: 26%; text-align: right;">ملاحظات و مستندات فنی</th>
            </tr>
          </thead>
          <tbody>
            ${
              checks.length > 0
                ? checks
                    .map((chk, idx) => {
                      const isFail = chk.status === 'FAILED' || chk.status === 'REJECTED';
                      const isPass = chk.status === 'PASSED' || chk.status === 'APPROVED';
                      const isCond = chk.status === 'CONDITIONAL';
                      return `
                    <tr class="${isFail ? 'deduction-row' : ''}">
                      <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                      <td class="desc-cell strong">${escapeHtml(chk.title || '---')}</td>
                      <td class="center-cell"><span class="type-tag ${chk.isMandatory ? 'type-starred' : ''}">${chk.isMandatory ? 'الزامی' : 'اختیاری'}</span></td>
                      <td class="center-cell"><span class="type-tag ${isPass ? 'type-invoice' : isFail ? 'type-deduction' : isCond ? 'type-starred' : ''}">${escapeHtml(getChecklistItemStatusLabel(chk.status))}</span></td>
                      <td class="desc-cell">${escapeHtml(chk.remarks || '---')}</td>
                    </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="5" class="empty-cell">بند چک‌لیستی برای این درخواست بازرسی ثبت نشده است.</td></tr>`
            }
          </tbody>
        </table>
      </section>
    `);
  }

  // 4. Technical Notes & Inspector Directives
  if (rfi.description || rfi.inspectorComments || rfi.correctiveNotes) {
    parts.push(`
      <section class="keep-together block-gap">
        <div class="section-bar">${formatFaNumber(sec++)}. توضیحات اجرایی، نظرات دستگاه نظارت و دستورات اصلاحی</div>
        <div class="resolution-box">
          ${rfi.description ? `<div style="margin-bottom: 6px;"><strong>توضیحات تکمیلی درخواست:</strong> ${escapeHtml(rfi.description)}</div>` : ''}
          ${rfi.inspectorComments ? `<div style="margin-bottom: 6px;"><strong>نظر و دستورکار دستگاه نظارت:</strong> ${escapeHtml(rfi.inspectorComments)}</div>` : ''}
          ${rfi.correctiveNotes ? `<div><strong>ملاحظات اصلاحی / شروط پذیرش:</strong> ${escapeHtml(rfi.correctiveNotes)}</div>` : ''}
        </div>
      </section>
    `);
  }

  // 5. Workflow History
  if (config.includeWorkflowHistory) {
    parts.push(renderWorkflowHistorySection(rfi.workflowHistory, sec++));
  }

  return parts.join('');
};

// --- 2. SINGLE NCR REPORT ---

const buildSingleNcrHtml = (
  project: Project | undefined,
  data: QcComputedWorkspace,
  config: QcReportConfig,
): string => {
  const ncr = data.targetNcr;
  if (!ncr) {
    return `<div class="empty-box">هیچ گزارش عدم انطباقی (NCR) برای نمایش انتخاب نشده است.</div>`;
  }

  const currency = project?.currency || 'ریال';
  const profile = data.analytics.profile;
  const ct = data.contractType;
  const isOverdue = QcService.isNcrOverdue(ncr);
  let sec = 1;
  const parts: string[] = [];

  // 1. NCR Identification
  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. شناسنامه گزارش عدم انطباق (NCR) و ردیابی منشأ</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">شماره عدم انطباق (NCR No)</td>
          <td class="spec-val mono-code">${escapeHtml(ncr.ncrNumber || '---')}</td>
          <td class="spec-lbl">شدت و رده‌بندی نقص</td>
          <td class="spec-val"><strong>${escapeHtml(getNcrSeverityLabel(ncr.severity))}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">عنوان عدم انطباق</td>
          <td class="spec-val" colspan="3"><strong>${escapeHtml(ncr.title || '---')}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">گرایش / رشته فنی</td>
          <td class="spec-val">${escapeHtml(getQcDisciplineLabel(ncr.discipline))}</td>
          <td class="spec-lbl">موقعیت و جبهه کاری</td>
          <td class="spec-val">${escapeHtml(ncr.location || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">تاریخ صدور NCR</td>
          <td class="spec-val">${escapeHtml(ncr.issueDate || '---')}</td>
          <td class="spec-lbl">مهلت اقدام اصلاحی (Deadline)</td>
          <td class="spec-val">${escapeHtml(ncr.deadlineDate || '---')}${isOverdue ? ' — <strong style="color:#991b1b;">(دارای تاخیر / معوق)</strong>' : ''}</td>
        </tr>
        <tr>
          <td class="spec-lbl">صادرکننده گزارش</td>
          <td class="spec-val">${escapeHtml(ncr.issuedBy || '---')}</td>
          <td class="spec-lbl">طرف مسئول / پیمانکار</td>
          <td class="spec-val">${escapeHtml(ncr.responsibleParty || project?.contractorName || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">حکم فنی (Disposition)</td>
          <td class="spec-val"><strong>${escapeHtml(getNcrDispositionLabel(ncr.disposition))}</strong></td>
          <td class="spec-lbl">وضعیت پرونده</td>
          <td class="spec-val"><strong>${escapeHtml(getNcrStatusLabel(ncr))}</strong>${ncr.closedDate ? ` (تاریخ اختتام: ${escapeHtml(ncr.closedDate)})` : ''}</td>
        </tr>
        <tr>
          <td class="spec-lbl">مستندات منشأ (RFI / Lab / MRS)</td>
          <td class="spec-val mono-code" colspan="3">
            RFI: ${escapeHtml(ncr.sourceRfiNumber || '---')} &nbsp;|&nbsp;
            شیت آزمایش: ${escapeHtml(ncr.sourceLabTestNumber || '---')} &nbsp;|&nbsp;
            قبض مصالح MRS: ${escapeHtml(ncr.linkedMrsSerial || '---')}
          </td>
        </tr>
      </table>
    </section>
  `);

  // 2. Contractual, Financial & Schedule Impact
  if (config.includeContractualImpact) {
    parts.push(`
      <section class="keep-together block-gap">
        <div class="section-bar">${formatFaNumber(sec++)}. اثرات قراردادی، مالی، کسر بها و توقف عملیات (${escapeHtml(profile.shortLabel)})</div>
        <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
          <tr>
            <td class="spec-lbl">${escapeHtml(profile.wbsAnchorLabel.replace(/:$/, ''))}</td>
            <td class="spec-val">${escapeHtml(ncr.wbsCode || '---')}${ncr.wbsTitle ? ` — ${escapeHtml(ncr.wbsTitle)}` : ''}</td>
            <td class="spec-lbl">ردیف فهرست‌بها (BOQ)</td>
            <td class="spec-val mono-code">${escapeHtml(ncr.boqItemCode || '---')}</td>
          </tr>
          <tr>
            <td class="spec-lbl">برآورد ریالی خسارت / دوباره‌کاری</td>
            <td class="spec-val"><strong>${formatFaCurrency(ncr.financialImpactAmount || 0)} ${escapeHtml(currency)}</strong></td>
            <td class="spec-lbl">درصد کسر بهای پیشنهادی/مصوب</td>
            <td class="spec-val">${Number(ncr.deductionPercent || 0) > 0 ? `${formatFaNumber(Number(ncr.deductionPercent), 1)}٪` : 'صفر (بدون کسر بها)'}</td>
          </tr>
          <tr>
            <td class="spec-lbl">ساعات توقف جبهه کاری</td>
            <td class="spec-val">${formatFaNumber(ncr.stoppageHours || 0, 1)} ساعت</td>
            <td class="spec-lbl">وضعیت مسدودسازی صورت‌وضعیت / مایلستون</td>
            <td class="spec-val"><strong>${ncr.blocksMilestonePayment ? 'مسدودکننده پرداخت تا زمان رفع نقص و اختتام' : 'عدم مسدودسازی مستقیم پرداخت'}</strong></td>
          </tr>
          ${
            ct === 'COST_PLUS'
              ? `<tr>
                  <td class="spec-lbl">تکلیف استرداد هزینه در مدیریت پیمان</td>
                  <td class="spec-val" colspan="3"><strong>${
                    ncr.isReimbursableInCostPlus
                      ? 'قابل استرداد (ناشی از دستور تغییر / تغییر نقشه کارفرما)'
                      : 'غیرقابل استرداد — به عهده پیمانکار و خارج از مبنای محاسبه کارمزد مدیریت پیمان'
                  }</strong></td>
                </tr>`
              : ''
          }
        </table>
        <div class="sub-note-bar">
          <strong>ضابطه قراردادی (${escapeHtml(profile.legalReference)}):</strong> ${escapeHtml(profile.ncrGuidance)}
        </div>
      </section>
    `);
  }

  // 3. Description & Root Cause
  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. شرح دقیق عدم انطباق و تحلیل علت ریشه‌ای (Root Cause Analysis)</div>
      <div class="resolution-box">
        <div style="margin-bottom: 8px;"><strong>شرح فنی عدم انطباق:</strong><br/>${escapeHtml(ncr.description || 'ثبت نشده')}</div>
        <div style="border-top: 1px dashed #cbd5e1; padding-top: 6px;"><strong>تحلیل علت ریشه‌ای بروز عیب (RCA):</strong><br/>${escapeHtml(ncr.rootCause || 'ثبت نشده')}</div>
      </div>
    </section>
  `);

  // 4. 3-Organization Corrective Actions & CAPA
  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. اقدامات اصلاحی سه‌جانبه و اقدام پیشگیرانه (CAPA)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 24%; text-align: right;">رکن پروژه / مرحله</th>
            <th style="text-align: right;">شرح پیشنهاد، دستور کار فنی و اقدام مصوب</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="desc-cell strong">پیشنهاد اقدام اصلاحی پیمانکار</td>
            <td class="desc-cell">${escapeHtml(ncr.correctiveActionContractor || '---')}</td>
          </tr>
          <tr>
            <td class="desc-cell strong">نظر و دستور فنی دستگاه نظارت (مشاور)</td>
            <td class="desc-cell">${escapeHtml(ncr.correctiveActionConsultant || '---')}</td>
          </tr>
          <tr>
            <td class="desc-cell strong">نظر و ابلاغ کارفرما / مدیریت طرح</td>
            <td class="desc-cell">${escapeHtml(ncr.correctiveActionEmployer || '---')}</td>
          </tr>
          <tr class="grand-row">
            <td class="desc-cell strong">اقدام اصلاحی نهایی مصوب (Final CA)</td>
            <td class="desc-cell">${escapeHtml(ncr.correctiveAction || '---')}</td>
          </tr>
          <tr>
            <td class="desc-cell strong">اقدام پیشگیرانه جهت جلوگیری از تکرار (PA)</td>
            <td class="desc-cell">${escapeHtml(ncr.preventiveAction || '---')}</td>
          </tr>
        </tbody>
      </table>
    </section>
  `);

  // 5. Workflow History
  if (config.includeWorkflowHistory) {
    parts.push(renderWorkflowHistorySection(ncr.workflowHistory, sec++));
  }

  return parts.join('');
};

// --- 3. SINGLE LAB TEST SHEET REPORT ---

const buildSingleLabHtml = (
  project: Project | undefined,
  data: QcComputedWorkspace,
  config: QcReportConfig,
): string => {
  const lab = data.targetLab;
  if (!lab) {
    return `<div class="empty-box">هیچ شیت آزمایشگاهی برای نمایش انتخاب نشده است.</div>`;
  }

  const currency = project?.currency || 'ریال';
  const profile = data.analytics.profile;
  const effectiveStatus = QcService.getEffectiveLabCompliance(lab);
  const consultantDecision =
    lab.consultantComplianceStatus ||
    (!lab.employerComplianceStatus ? lab.complianceStatus : undefined) ||
    'PENDING';
  const employerDecision = lab.employerComplianceStatus || 'PENDING';

  let sec = 1;
  const parts: string[] = [];

  // 1. Lab Sample Identification
  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. شناسنامه نمونه و مشخصات آزمایشگاهی</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">شماره شیت آزمایش (Lab No)</td>
          <td class="spec-val mono-code">${escapeHtml(lab.testNumber || '---')}</td>
          <td class="spec-lbl">نوع و استاندارد آزمایش</td>
          <td class="spec-val"><strong>${escapeHtml(getLabTestTypeLabel(lab.testType))}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">محل نمونه‌برداری / عضو سازه‌ای</td>
          <td class="spec-val" colspan="3">${escapeHtml(lab.sampleLocation || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">تاریخ نمونه‌برداری</td>
          <td class="spec-val">${escapeHtml(lab.samplingDate || '---')}</td>
          <td class="spec-lbl">تاریخ آزمون / جواب آزمایشگاه</td>
          <td class="spec-val">${escapeHtml(lab.testDate || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">نام آزمایشگاه ذی‌صلاح</td>
          <td class="spec-val">${escapeHtml(lab.labName || '---')}</td>
          <td class="spec-lbl">مسئول فنی آزمایشگاه</td>
          <td class="spec-val">${escapeHtml(lab.approvedBy || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">سن نمونه (روز)</td>
          <td class="spec-val">${lab.specimenAgeDays ? `${formatFaNumber(lab.specimenAgeDays)} روزه` : '---'}</td>
          <td class="spec-lbl">شماره بچ / تراک / پارت ذوب</td>
          <td class="spec-val mono-code">${escapeHtml(lab.batchOrLotNumber || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">اسلامپ / دما / رطوبت کارگاهی</td>
          <td class="spec-val">${escapeHtml(lab.slumpOrTemp || '---')}</td>
          <td class="spec-lbl">هزینه مستقیم آزمایشگاه</td>
          <td class="spec-val">${Number(lab.labCostAmount || 0) > 0 ? `${formatFaCurrency(Number(lab.labCostAmount))} ${escapeHtml(currency)}` : 'ثبت نشده'}</td>
        </tr>
      </table>
    </section>
  `);

  // 2. Contractual & Supply-Chain Traceability
  if (config.includeContractualImpact) {
    parts.push(`
      <section class="keep-together block-gap">
        <div class="section-bar">${formatFaNumber(sec++)}. ردیابی زنجیره مصالح (MRS) و پیوند قراردادی (${escapeHtml(profile.shortLabel)})</div>
        <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
          <tr>
            <td class="spec-lbl">شماره RFI مرتبط</td>
            <td class="spec-val mono-code">${escapeHtml(lab.linkedRfiNumber || '---')}</td>
            <td class="spec-lbl">شماره قبض ورود مصالح (MRS)</td>
            <td class="spec-val mono-code">${escapeHtml(lab.linkedMrsSerial || '---')}${lab.linkedMrsItemName ? ` — قلم: ${escapeHtml(lab.linkedMrsItemName)}` : ''}</td>
          </tr>
          <tr>
            <td class="spec-lbl">${escapeHtml(profile.wbsAnchorLabel.replace(/:$/, ''))}</td>
            <td class="spec-val">${escapeHtml(lab.wbsCode || '---')}</td>
            <td class="spec-lbl">ردیف فهرست‌بها (BOQ)</td>
            <td class="spec-val mono-code">${escapeHtml(lab.boqItemCode || '---')}</td>
          </tr>
        </table>
        <div class="sub-note-bar">
          <strong>ضابطه قراردادی آزمایشگاه:</strong> ${escapeHtml(profile.labGuidance)}
        </div>
      </section>
    `);
  }

  // 3. Specification vs Results & 3-Tier Compliance Decision
  parts.push(`
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sec++)}. مقایسه معیار طراحی با نتیجه آزمون و تصمیم نهایی انطباق</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 28%; text-align: right;">شاخص ارزیابی</th>
            <th style="text-align: right;">مقدار / شرح ثبت‌شده</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="desc-cell strong">معیار و مشخصات فنی طراحی (Design Spec)</td>
            <td class="desc-cell">${escapeHtml(lab.designSpecification || '---')}</td>
          </tr>
          <tr>
            <td class="desc-cell strong">نتیجه اندازه‌گیری‌شده آزمایشگاه (Measured Result)</td>
            <td class="desc-cell strong">${escapeHtml(lab.resultValue || '---')}</td>
          </tr>
          <tr>
            <td class="desc-cell strong">نظر انطباق دستگاه نظارت (مشاور)</td>
            <td class="desc-cell"><span class="type-tag ${consultantDecision === 'COMPLIANT' ? 'type-invoice' : consultantDecision === 'NON_COMPLIANT' ? 'type-deduction' : consultantDecision === 'CONDITIONAL' ? 'type-starred' : ''}">${escapeHtml(getLabComplianceLabel(consultantDecision))}</span></td>
          </tr>
          <tr>
            <td class="desc-cell strong">نظر انطباق کارفرما / مدیریت طرح</td>
            <td class="desc-cell"><span class="type-tag ${employerDecision === 'COMPLIANT' ? 'type-invoice' : employerDecision === 'NON_COMPLIANT' ? 'type-deduction' : employerDecision === 'CONDITIONAL' ? 'type-starred' : ''}">${escapeHtml(getLabComplianceLabel(employerDecision))}</span></td>
          </tr>
          <tr class="grand-row">
            <td class="desc-cell strong">نتیجه نهایی و موثر انطباق کیفی</td>
            <td class="desc-cell"><strong>${escapeHtml(getLabComplianceLabel(effectiveStatus))}</strong></td>
          </tr>
        </tbody>
      </table>
      ${
        lab.notes
          ? `<div class="sub-note-bar"><strong>ملاحظات و توضیحات تکمیلی شیت آزمایش:</strong> ${escapeHtml(lab.notes)}</div>`
          : ''
      }
    </section>
  `);

  // 4. Workflow History
  if (config.includeWorkflowHistory) {
    parts.push(renderWorkflowHistorySection(lab.workflowHistory, sec++));
  }

  return parts.join('');
};

// --- 4. RFI / ITP REGISTER ---

const buildRfiRegisterHtml = (data: QcComputedWorkspace): string => {
  const a = data.analytics;
  const list = data.scopedInspections;

  const kpiHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. خلاصه وضعیت بازرسی‌های کیفی و شاخص تحویل بی‌نقص (FTR) — ${escapeHtml(data.periodRangeLabel)}</div>
      <div class="kpi-grid-4" style="margin-top: 6px;">
        <div class="kpi-box">
          <div class="kpi-lbl">کل درخواست‌های بازرسی (RFI)</div>
          <div class="kpi-val">${formatFaNumber(a.totalRfis)} پرونده</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">تاییدشده / مشروط</div>
          <div class="kpi-val">${formatFaNumber(a.approvedRfis)} تایید | ${formatFaNumber(a.conditionalRfis)} مشروط</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">مردود / در انتظار بررسی</div>
          <div class="kpi-val">${formatFaNumber(a.rejectedRfis)} مردود | ${formatFaNumber(a.pendingRfis)} منتظر</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">نرخ تحویل بی‌نقص بار اول (FTR)</div>
          <div class="kpi-val">${formatFaNumber(a.ftrRate)}٪ (${formatFaNumber(a.openHoldPoints.length)} نقطه توقف باز)</div>
        </div>
      </div>
    </section>
  `;

  const tableHtml = `
    <section class="block-gap">
      <div class="section-bar">۲. دفتر ثبت جامع درخواست‌های بازرسی کیفی (RFI / ITP Register) — ${formatFaNumber(list.length)} رکورد</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="width: 11%;">شماره RFI</th>
            <th style="width: 8%;">تاریخ</th>
            <th style="width: 8%;">نقطه ITP</th>
            <th style="text-align: right;">موضوع بازرسی و موقعیت اجرایی</th>
            <th style="width: 10%;">گرایش</th>
            <th style="width: 11%;">نقشه / پیوند قراردادی</th>
            <th style="width: 9%;">حجم کار</th>
            <th style="width: 8%;">چک‌لیست</th>
            <th style="width: 12%;">وضعیت نهایی</th>
          </tr>
        </thead>
        <tbody>
          ${
            list.length > 0
              ? list
                  .map((insp, idx) => {
                    const chks = Array.isArray(insp.checklists) ? insp.checklists : [];
                    const passed = chks.filter((c) => c.status === 'PASSED' || c.status === 'APPROVED').length;
                    const isHoldOpen = insp.itpPointType === 'HOLD' && !QcService.isRfiApproved(insp);
                    const anchor = [insp.wbsCode, insp.boqItemCode].filter(Boolean).join(' / ');
                    return `
                  <tr class="${isHoldOpen ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell mono-code">${escapeHtml(insp.rfiNumber || '---')}</td>
                    <td class="num-cell">${escapeHtml(insp.inspectionDate || insp.requestDate || '---')}</td>
                    <td class="center-cell"><span class="type-tag ${insp.itpPointType === 'HOLD' ? 'type-deduction' : ''}">${escapeHtml(getItpPointShortLabel(insp.itpPointType))}</span></td>
                    <td class="desc-cell strong">${escapeHtml(insp.title || '---')}<div class="row-subnote">${escapeHtml(insp.location || '---')}${insp.linkedPermitNumber ? ` | مجوز: ${escapeHtml(insp.linkedPermitNumber)}` : ''}</div></td>
                    <td class="center-cell">${escapeHtml(getQcDisciplineLabel(insp.discipline))}</td>
                    <td class="center-cell mono-code">${escapeHtml(anchor || '---')}${insp.drawingNumber ? `<div class="row-subnote">${escapeHtml(insp.drawingNumber)}${insp.drawingRevision ? ` R${escapeHtml(insp.drawingRevision)}` : ''}</div>` : ''}</td>
                    <td class="num-cell">${insp.inspectedQuantity ? `${formatFaNumber(insp.inspectedQuantity, 1)} ${escapeHtml(insp.inspectedUnit || '')}` : '---'}</td>
                    <td class="num-cell">${chks.length > 0 ? `${formatFaNumber(passed)}/${formatFaNumber(chks.length)}` : '---'}</td>
                    <td class="center-cell"><span class="status-text">${escapeHtml(getRfiStatusLabel(insp))}</span></td>
                  </tr>`;
                  })
                  .join('')
              : `<tr><td colspan="10" class="empty-cell">هیچ درخواست بازرسی کیفی در این دامنه یافت نشد.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `;

  const holdSection =
    a.openHoldPoints.length > 0
      ? `
    <section class="keep-together block-gap">
      <div class="section-bar">۳. فهرست نقاط توقف اجباری باز (Open ITP Hold Points — نیازمند تایید پیش از ادامه عملیات)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 13%;">شماره RFI</th>
            <th style="text-align: right;">موضوع نقطه توقف</th>
            <th style="width: 18%; text-align: right;">موقعیت</th>
            <th style="width: 15%;">کد WBS / BOQ</th>
            <th style="width: 16%;">وضعیت جاری</th>
          </tr>
        </thead>
        <tbody>
          ${a.openHoldPoints
            .map(
              (hp, idx) => `
            <tr class="deduction-row">
              <td class="num-cell">${formatFaNumber(idx + 1)}</td>
              <td class="center-cell mono-code">${escapeHtml(hp.rfiNumber)}</td>
              <td class="desc-cell strong">${escapeHtml(hp.title)}</td>
              <td class="desc-cell">${escapeHtml(hp.location || '---')}</td>
              <td class="center-cell mono-code">${escapeHtml(hp.wbsCode || hp.boqItemCode || '---')}</td>
              <td class="center-cell">${escapeHtml(getRfiStatusLabel(hp))}</td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </section>
  `
      : '';

  return `${kpiHtml}${tableHtml}${holdSection}`;
};

// --- 5. NCR REGISTER ---

const buildNcrRegisterHtml = (
  project: Project | undefined,
  data: QcComputedWorkspace,
): string => {
  const currency = project?.currency || 'ریال';
  const a = data.analytics;
  const ct = data.contractType;
  const list = data.scopedNcrs;

  const kpiHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. شاخص‌های کلان گزارش‌های عدم انطباق و اثرات مالی (${escapeHtml(data.contractBadge)})</div>
      <div class="kpi-grid-4" style="margin-top: 6px;">
        <div class="kpi-box">
          <div class="kpi-lbl">کل عدم انطباق‌ها (باز / مختومه)</div>
          <div class="kpi-val">${formatFaNumber(list.length)} (${formatFaNumber(a.openNcrs.length)} باز / ${formatFaNumber(list.length - a.openNcrs.length)} بسته)</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">معوق / مسدودکننده پرداخت</div>
          <div class="kpi-val">${formatFaNumber(a.overdueNcrs.length)} معوق | ${formatFaNumber(a.blockingNcrs.length)} مسدودکننده</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">${ct === 'COST_PLUS' ? 'دوباره‌کاری غیرقابل استرداد' : 'برآورد کل خسارت / کسر بها'}</div>
          <div class="kpi-val">${formatFaCurrency(ct === 'COST_PLUS' ? a.nonReimbursableReworkTotal : a.totalFinancialImpact)} ${escapeHtml(currency)}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">مجموع ساعات توقف ناشی از NCR</div>
          <div class="kpi-val">${formatFaNumber(a.totalStoppageHours, 1)} ساعت</div>
        </div>
      </div>
    </section>
  `;

  const tableHtml = `
    <section class="block-gap">
      <div class="section-bar">۲. دفتر ثبت جامع گزارش‌های عدم انطباق (NCR & CAPA Register) — ${formatFaNumber(list.length)} پرونده</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="width: 10%;">شماره NCR</th>
            <th style="width: 8%;">صدور / مهلت</th>
            <th style="width: 9%;">شدت</th>
            <th style="text-align: right;">عنوان عدم انطباق و موقعیت</th>
            <th style="width: 12%;">حکم فنی</th>
            <th style="width: 10%;">WBS / BOQ</th>
            <th style="width: 12%;">اثر مالی (${escapeHtml(currency)})</th>
            <th style="width: 7%;">توقف</th>
            <th style="width: 11%;">وضعیت</th>
          </tr>
        </thead>
        <tbody>
          ${
            list.length > 0
              ? list
                  .map((ncr, idx) => {
                    const isOver = QcService.isNcrOverdue(ncr);
                    const anchor = [ncr.wbsCode, ncr.boqItemCode].filter(Boolean).join(' / ');
                    const costTag =
                      ct === 'COST_PLUS'
                        ? ncr.isReimbursableInCostPlus
                          ? 'قابل استرداد'
                          : 'غیرقابل استرداد'
                        : Number(ncr.deductionPercent || 0) > 0
                          ? `کسر بها: ${formatFaNumber(Number(ncr.deductionPercent), 1)}٪`
                          : '';
                    return `
                  <tr class="${isOver || ncr.blocksMilestonePayment ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell mono-code">${escapeHtml(ncr.ncrNumber)}</td>
                    <td class="num-cell">${escapeHtml(ncr.issueDate || '---')}<div class="row-subnote">${escapeHtml(ncr.deadlineDate || '---')}${isOver ? ' (معوق)' : ''}</div></td>
                    <td class="center-cell"><span class="type-tag ${ncr.severity === 'CRITICAL' || ncr.severity === 'HIGH' ? 'type-deduction' : ncr.severity === 'MEDIUM' ? 'type-starred' : ''}">${escapeHtml(getNcrSeverityLabel(ncr.severity))}</span></td>
                    <td class="desc-cell strong">${escapeHtml(ncr.title)}<div class="row-subnote">${escapeHtml(ncr.location || '---')}${ncr.sourceRfiNumber ? ` | RFI: ${escapeHtml(ncr.sourceRfiNumber)}` : ''}${ncr.sourceLabTestNumber ? ` | Lab: ${escapeHtml(ncr.sourceLabTestNumber)}` : ''}</div></td>
                    <td class="center-cell">${escapeHtml(getNcrDispositionLabel(ncr.disposition))}</td>
                    <td class="center-cell mono-code">${escapeHtml(anchor || '---')}${ncr.blocksMilestonePayment ? '<div class="row-subnote">مسدودکننده</div>' : ''}</td>
                    <td class="num-cell strong">${formatFaCurrency(ncr.financialImpactAmount || 0)}${costTag ? `<div class="row-subnote">${escapeHtml(costTag)}</div>` : ''}</td>
                    <td class="num-cell">${formatFaNumber(ncr.stoppageHours || 0, 1)} س</td>
                    <td class="center-cell"><span class="status-text">${escapeHtml(getNcrStatusLabel(ncr))}</span></td>
                  </tr>`;
                  })
                  .join('')
              : `<tr><td colspan="10" class="empty-cell">هیچ گزارش عدم انطباقی در این دامنه ثبت نشده است.</td></tr>`
          }
        </tbody>
        ${
          list.length > 0
            ? `<tfoot class="subtotal-footer">
                <tr class="grand-row">
                  <td colspan="7" style="text-align: left;">جمع کل اثرات مالی و توقفات ثبت‌شده در این دفتر:</td>
                  <td class="num-cell">${formatFaCurrency(a.totalFinancialImpact)}</td>
                  <td class="num-cell">${formatFaNumber(a.totalStoppageHours, 1)} س</td>
                  <td class="center-cell">${formatFaNumber(a.openNcrs.length)} باز</td>
                </tr>
              </tfoot>`
            : ''
        }
      </table>
    </section>
  `;

  return `${kpiHtml}${tableHtml}`;
};

// --- 6. LAB & MRS QUARANTINE SUMMARY ---

const buildLabMrsSummaryHtml = (
  project: Project | undefined,
  data: QcComputedWorkspace,
): string => {
  const currency = project?.currency || 'ریال';
  const ls = data.labStats;
  const a = data.analytics;
  const labs = data.scopedLabTests;

  const allMrsItems: Array<{
    serialNumber: string;
    date: string;
    supplierName: string;
    materialName: string;
    quantity: number;
    unit: string;
    qcStatus: string;
    testSheetNo?: string;
  }> = [];
  data.mrsRecords.forEach((mrs) => {
    (mrs.items || []).forEach((it) => {
      allMrsItems.push({
        serialNumber: mrs.serialNumber,
        date: mrs.entryDate || '---',
        supplierName: mrs.supplierName || it.supplier || '---',
        materialName: it.materialName,
        quantity: it.quantity,
        unit: it.unit,
        qcStatus: it.qcStatus || 'PENDING_LAB',
        testSheetNo: it.testSheetNo,
      });
    });
  });

  const kpiHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. شاخص‌های انطباق آزمایشگاه و کنترل کیفیت مصالح ورودی کارگاه (MRS)</div>
      <div class="kpi-grid-4" style="margin-top: 6px;">
        <div class="kpi-box">
          <div class="kpi-lbl">نرخ انطباق قطعی آزمایش‌ها</div>
          <div class="kpi-val">${formatFaNumber(ls.passRate)}٪ (${formatFaNumber(ls.passed)} از ${formatFaNumber(ls.evaluated)} ارزیابی‌شده)</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">تفکیک نتایج آزمایشگاه</div>
          <div class="kpi-val">${formatFaNumber(ls.conditional)} مشروط | ${formatFaNumber(ls.failed)} مردود | ${formatFaNumber(ls.pending)} منتظر</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">مجموع هزینه مستقیم آزمایشگاه</div>
          <div class="kpi-val">${formatFaCurrency(a.totalLabCost)} ${escapeHtml(currency)}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">اقلام مصالح در قرنطینه / منتظر QC</div>
          <div class="kpi-val">${formatFaNumber(a.quarantinedMrsItems.length)} قلم از کل ${formatFaNumber(allMrsItems.length)} قلم</div>
        </div>
      </div>
    </section>
  `;

  const labTableHtml = `
    <section class="block-gap">
      <div class="section-bar">۲. دفتر ثبت نتایج آزمایشگاهی و کنترل مواد (${formatFaNumber(labs.length)} شیت آزمایش)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 4%;">ردیف</th>
            <th style="width: 11%;">شماره شیت</th>
            <th style="width: 8%;">تاریخ آزمون</th>
            <th style="width: 17%; text-align: right;">نوع آزمایش و آزمایشگاه</th>
            <th style="text-align: right;">محل نمونه‌برداری / بچ / سن</th>
            <th style="width: 18%; text-align: right;">معیار طرح در برابر نتیجه</th>
            <th style="width: 11%;">پیوند RFI / MRS</th>
            <th style="width: 10%;">هزینه (${escapeHtml(currency)})</th>
            <th style="width: 11%;">انطباق نهایی</th>
          </tr>
        </thead>
        <tbody>
          ${
            labs.length > 0
              ? labs
                  .map((lab, idx) => {
                    const eff = QcService.getEffectiveLabCompliance(lab);
                    const batchInfo = [
                      lab.specimenAgeDays ? `سن ${formatFaNumber(lab.specimenAgeDays)} روز` : '',
                      lab.batchOrLotNumber ? `بچ: ${lab.batchOrLotNumber}` : '',
                    ]
                      .filter(Boolean)
                      .join(' | ');
                    return `
                  <tr class="${eff === 'NON_COMPLIANT' ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell mono-code">${escapeHtml(lab.testNumber)}</td>
                    <td class="num-cell">${escapeHtml(lab.testDate || lab.samplingDate || '---')}</td>
                    <td class="desc-cell strong">${escapeHtml(getLabTestTypeLabel(lab.testType))}<div class="row-subnote">${escapeHtml(lab.labName || '---')}</div></td>
                    <td class="desc-cell">${escapeHtml(lab.sampleLocation || '---')}${batchInfo ? `<div class="row-subnote">${escapeHtml(batchInfo)}</div>` : ''}</td>
                    <td class="desc-cell"><strong>${escapeHtml(lab.resultValue || '---')}</strong><div class="row-subnote">معیار: ${escapeHtml(lab.designSpecification || '---')}</div></td>
                    <td class="center-cell mono-code">${escapeHtml(lab.linkedRfiNumber || '---')}${lab.linkedMrsSerial ? `<div class="row-subnote">MRS: ${escapeHtml(lab.linkedMrsSerial)}</div>` : ''}</td>
                    <td class="num-cell">${Number(lab.labCostAmount || 0) > 0 ? formatFaCurrency(Number(lab.labCostAmount)) : '---'}</td>
                    <td class="center-cell"><span class="type-tag ${eff === 'COMPLIANT' ? 'type-invoice' : eff === 'NON_COMPLIANT' ? 'type-deduction' : eff === 'CONDITIONAL' ? 'type-starred' : ''}">${escapeHtml(getLabComplianceLabel(eff))}</span></td>
                  </tr>`;
                  })
                  .join('')
              : `<tr><td colspan="9" class="empty-cell">هیچ شیت آزمایشگاهی در این دامنه ثبت نشده است.</td></tr>`
          }
        </tbody>
        ${
          labs.length > 0 && a.totalLabCost > 0
            ? `<tfoot class="subtotal-footer">
                <tr class="grand-row">
                  <td colspan="7" style="text-align: left;">جمع کل هزینه‌های مستقیم آزمایشگاهی:</td>
                  <td class="num-cell">${formatFaCurrency(a.totalLabCost)}</td>
                  <td class="center-cell">${formatFaNumber(ls.passRate)}٪ انطباق</td>
                </tr>
              </tfoot>`
            : ''
        }
      </table>
    </section>
  `;

  const mrsTableHtml = `
    <section class="block-gap">
      <div class="section-bar">۳. وضعیت کنترل کیفیت و قرنطینه مصالح ورودی کارگاه (MRS Inspection Queue — ${formatFaNumber(allMrsItems.length)} قلم)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 12%;">سریال قبض MRS</th>
            <th style="width: 9%;">تاریخ ورود</th>
            <th style="width: 18%; text-align: right;">تامین‌کننده</th>
            <th style="text-align: right;">شرح مصالح ورودی</th>
            <th style="width: 11%;">مقدار / واحد</th>
            <th style="width: 12%;">شماره شیت آزمایش</th>
            <th style="width: 16%;">وضعیت تایید کیفی</th>
          </tr>
        </thead>
        <tbody>
          ${
            allMrsItems.length > 0
              ? allMrsItems
                  .map((item, idx) => {
                    const isBlocked = item.qcStatus === 'REJECTED' || item.qcStatus === 'PENDING_LAB';
                    return `
                  <tr class="${item.qcStatus === 'REJECTED' ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell mono-code">${escapeHtml(item.serialNumber)}</td>
                    <td class="num-cell">${escapeHtml(item.date)}</td>
                    <td class="desc-cell">${escapeHtml(item.supplierName)}</td>
                    <td class="desc-cell strong">${escapeHtml(item.materialName)}</td>
                    <td class="num-cell">${formatFaNumber(item.quantity, 2)} ${escapeHtml(item.unit)}</td>
                    <td class="center-cell mono-code">${escapeHtml(item.testSheetNo || '---')}</td>
                    <td class="center-cell"><span class="type-tag ${item.qcStatus === 'APPROVED' ? 'type-invoice' : item.qcStatus === 'REJECTED' ? 'type-deduction' : isBlocked ? 'type-starred' : ''}">${escapeHtml(getMrsQcStatusLabel(item.qcStatus))}</span></td>
                  </tr>`;
                  })
                  .join('')
              : `<tr><td colspan="8" class="empty-cell">هیچ محموله ورودی (MRS) برای این پروژه ثبت نشده است.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `;

  return `${kpiHtml}${labTableHtml}${mrsTableHtml}`;
};

// --- 7. EXECUTIVE CONTRACTUAL QC DOSSIER (4 CONTRACT TYPES) ---

const buildExecutiveContractualHtml = (
  project: Project | undefined,
  data: QcComputedWorkspace,
): string => {
  const currency = project?.currency || 'ریال';
  const a = data.analytics;
  const ls = data.labStats;
  const ct = data.contractType;
  const profile = a.profile;

  const execHeader = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. کارنامه جامع مدیریتی و شاخص‌های کلیدی کنترل کیفیت (${escapeHtml(profile.label)})</div>
      <div class="sub-note-bar" style="margin-top: 0; border-top: none;">
        <strong>مرجع حقوقی و قراردادی حاکم:</strong> ${escapeHtml(profile.legalReference)}<br/>
        <span>${escapeHtml(profile.ncrGuidance)}</span>
      </div>
      <div class="kpi-grid-4" style="margin-top: 6px;">
        <div class="kpi-box">
          <div class="kpi-lbl">نرخ تحویل بی‌نقص (FTR)</div>
          <div class="kpi-val">${formatFaNumber(a.ftrRate)}٪ (${formatFaNumber(a.approvedRfis)}/${formatFaNumber(a.totalRfis)} RFI)</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">نقاط توقف اجباری باز (Hold Points)</div>
          <div class="kpi-val">${formatFaNumber(a.openHoldPoints.length)} مورد فعال</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">عدم انطباق‌های باز / معوق</div>
          <div class="kpi-val">${formatFaNumber(a.openNcrs.length)} باز (${formatFaNumber(a.overdueNcrs.length)} معوق)</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">نرخ انطباق قطعی آزمایشگاه</div>
          <div class="kpi-val">${formatFaNumber(ls.passRate)}٪ (${formatFaNumber(ls.failed)} مردود)</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">برآورد خسارت / کسر بهای NCR</div>
          <div class="kpi-val">${formatFaCurrency(a.totalFinancialImpact)} ${escapeHtml(currency)}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">مجموع ساعات توقف کیفی</div>
          <div class="kpi-val">${formatFaNumber(a.totalStoppageHours, 1)} ساعت</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">${ct === 'COST_PLUS' ? 'دوباره‌کاری غیرقابل استرداد' : 'هزینه مستقیم آزمایشگاه'}</div>
          <div class="kpi-val">${formatFaCurrency(ct === 'COST_PLUS' ? a.nonReimbursableReworkTotal : a.totalLabCost)} ${escapeHtml(currency)}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-lbl">اقلام مصالح در قرنطینه (MRS)</div>
          <div class="kpi-val">${formatFaNumber(a.quarantinedMrsItems.length)} قلم</div>
        </div>
      </div>
    </section>
  `;

  // Section 2: Specialized Contractual Impact Section
  let specializedSection = '';
  if (ct === 'COST_PLUS') {
    const netCostPlusReimbursable = a.reimbursableReworkTotal + a.totalLabCost;
    specializedSection = `
      <section class="keep-together block-gap">
        <div class="section-bar">۲. تحلیل مالی تخصصی مدیریت پیمان (تفکیک هزینه‌های قابل استرداد در برابر قصور پیمانکار)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width: 5%;">ردیف</th>
              <th style="text-align: right;">سرفصل مالی کنترل کیفیت و دوباره‌کاری</th>
              <th style="width: 14%;">تعداد پرونده</th>
              <th style="width: 22%;">مبلغ (${escapeHtml(currency)})</th>
              <th style="width: 26%; text-align: right;">اثر بر صورت‌وضعیت و کارمزد</th>
            </tr>
          </thead>
          <tbody>
            <tr class="deduction-row">
              <td class="num-cell">۱</td>
              <td class="desc-cell strong">هزینه دوباره‌کاری ناشی از قصور پیمانکار (غیرقابل استرداد)</td>
              <td class="num-cell">${formatFaNumber(a.nonReimbursableNcrsCount)}</td>
              <td class="num-cell strong">${formatFaCurrency(a.nonReimbursableReworkTotal)}</td>
              <td class="desc-cell">به عهده پیمانکار و خارج از پایه کارمزد مدیریت پیمان</td>
            </tr>
            <tr>
              <td class="num-cell">۲</td>
              <td class="desc-cell strong">هزینه اصلاحات ناشی از دستور تغییر کارفرما (قابل استرداد)</td>
              <td class="num-cell">${formatFaNumber(data.scopedNcrs.filter((n) => n.isReimbursableInCostPlus).length)}</td>
              <td class="num-cell">${formatFaCurrency(a.reimbursableReworkTotal)}</td>
              <td class="desc-cell">قابل درج در صورت‌وضعیت با اسناد مثبته</td>
            </tr>
            <tr>
              <td class="num-cell">۳</td>
              <td class="desc-cell strong">هزینه‌های مستقیم خدمات آزمایشگاهی ثبت‌شده</td>
              <td class="num-cell">${formatFaNumber(data.scopedLabTests.filter((l) => Number(l.labCostAmount || 0) > 0).length)}</td>
              <td class="num-cell">${formatFaCurrency(a.totalLabCost)}</td>
              <td class="desc-cell">هزینه مستقیم کارگاهی قابل بازپرداخت</td>
            </tr>
          </tbody>
          <tfoot class="subtotal-footer">
            <tr class="grand-row">
              <td colspan="3" style="text-align: left;">جمع کل هزینه‌های کیفی قابل استرداد (آزمایشگاه + اصلاحات مصوب):</td>
              <td class="num-cell">${formatFaCurrency(netCostPlusReimbursable)}</td>
              <td class="desc-cell">کسر غیرقابل استرداد: ${formatFaCurrency(a.nonReimbursableReworkTotal)}</td>
            </tr>
          </tfoot>
        </table>
      </section>
    `;
  } else if (ct === 'FEHREST_BAHA') {
    specializedSection = `
      <section class="keep-together block-gap">
        <div class="section-bar">۲. ماتریس ردیف‌های فهرست‌بها (BOQ) دارای کسر بها یا منع پذیرش کارکرد (ماده ۳۲ شرایط عمومی پیمان)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width: 5%;">ردیف</th>
              <th style="width: 12%;">شماره NCR</th>
              <th style="width: 13%;">ردیف BOQ</th>
              <th style="text-align: right;">شرح عدم انطباق و حکم فنی</th>
              <th style="width: 11%;">درصد کسر بها</th>
              <th style="width: 17%;">برآورد کسر بها (${escapeHtml(currency)})</th>
              <th style="width: 13%;">وضعیت</th>
            </tr>
          </thead>
          <tbody>
            ${
              a.deductionNcrs.length > 0
                ? a.deductionNcrs
                    .map(
                      (n, idx) => `
                  <tr class="deduction-row">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell mono-code">${escapeHtml(n.ncrNumber)}</td>
                    <td class="center-cell mono-code">${escapeHtml(n.boqItemCode || '---')}</td>
                    <td class="desc-cell strong">${escapeHtml(n.title)}<div class="row-subnote">${escapeHtml(getNcrDispositionLabel(n.disposition))}</div></td>
                    <td class="num-cell strong">${Number(n.deductionPercent || 0) > 0 ? `${formatFaNumber(Number(n.deductionPercent), 1)}٪` : '---'}</td>
                    <td class="num-cell strong">${formatFaCurrency(n.financialImpactAmount || 0)}</td>
                    <td class="center-cell">${escapeHtml(getNcrStatusLabel(n))}</td>
                  </tr>`,
                    )
                    .join('')
                : `<tr><td colspan="7" class="empty-cell">در حال حاضر هیچ ردیف فهرست‌بهایی دارای کسر بها یا خسارت مالی کیفی ثبت نشده است.</td></tr>`
            }
          </tbody>
        </table>
      </section>
    `;
  } else {
    specializedSection = `
      <section class="keep-together block-gap">
        <div class="section-bar">۲. ماتریس گیت‌های کیفی و ${ct === 'LUMP_SUM' ? 'مایلستون‌های پرداخت' : 'گره‌های ساختار شکست (CBS / WBS)'} تحت تاثیر</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width: 5%;">ردیف</th>
              <th style="width: 13%;">کد گره / مرحله</th>
              <th style="text-align: right;">عنوان بسته کاری / مایلستون</th>
              <th style="width: 10%;">وزن قراردادی</th>
              <th style="width: 10%;">NCR باز</th>
              <th style="width: 11%;">Hold Point باز</th>
              <th style="width: 16%;">اثر مالی (${escapeHtml(currency)})</th>
              <th style="width: 14%;">وضعیت گیت پرداخت</th>
            </tr>
          </thead>
          <tbody>
            ${
              a.impactedWbsNodes.length > 0
                ? a.impactedWbsNodes
                    .map(
                      (node, idx) => `
                  <tr class="${node.isBlocked ? 'deduction-row' : ''}">
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell mono-code">${escapeHtml(node.code)}</td>
                    <td class="desc-cell strong">${escapeHtml(node.title)}</td>
                    <td class="num-cell">${node.weightPercent > 0 ? `${formatFaNumber(node.weightPercent, 2)}٪` : '---'}</td>
                    <td class="num-cell strong">${formatFaNumber(node.openNcrs)}</td>
                    <td class="num-cell strong">${formatFaNumber(node.pendingHoldPoints)}</td>
                    <td class="num-cell">${formatFaCurrency(node.financialImpact)}</td>
                    <td class="center-cell"><span class="type-tag ${node.isBlocked ? 'type-deduction' : 'type-starred'}">${node.isBlocked ? 'مسدود (Blocked)' : 'تحت پایش'}</span></td>
                  </tr>`,
                    )
                    .join('')
                : `<tr><td colspan="8" class="empty-cell">در حال حاضر هیچ گره ساختاری یا مایلستون پرداختی توسط موانع کیفی مسدود نشده است.</td></tr>`
            }
          </tbody>
        </table>
      </section>
    `;
  }

  // Section 3: Critical Blockers Watchlist
  const watchlistRows: Array<{
    type: string;
    code: string;
    title: string;
    anchor: string;
    detail: string;
  }> = [];

  a.openHoldPoints.forEach((hp) => {
    watchlistRows.push({
      type: 'نقطه توقف ITP',
      code: hp.rfiNumber,
      title: hp.title,
      anchor: hp.wbsCode || hp.boqItemCode || hp.location || '---',
      detail: `در انتظار تایید Hold Point (${getRfiStatusLabel(hp)})`,
    });
  });

  a.blockingNcrs.forEach((n) => {
    watchlistRows.push({
      type: QcService.isNcrOverdue(n) ? 'NCR معوق و مسدودکننده' : 'NCR بحرانی/مسدودکننده',
      code: n.ncrNumber,
      title: n.title,
      anchor: n.wbsCode || n.boqItemCode || n.location || '---',
      detail: `${getNcrSeverityLabel(n.severity)} | مهلت: ${n.deadlineDate || '---'}`,
    });
  });

  a.quarantinedMrsItems
    .filter((q) => q.qcStatus === 'REJECTED')
    .forEach((q) => {
      watchlistRows.push({
        type: 'مصالح مردود MRS',
        code: q.serialNumber,
        title: `${q.materialName} (${formatFaNumber(q.quantity, 1)} ${q.unit})`,
        anchor: q.supplierName,
        detail: `ممنوعیت مصرف در کارگاه${q.testSheetNo ? ` — شیت ${q.testSheetNo}` : ''}`,
      });
    });

  const watchlistHtml = `
    <section class="block-gap">
      <div class="section-bar">۳. فهرست هشدارهای بحرانی و موانع کیفی نیازمند تصمیم مدیریت (${formatFaNumber(watchlistRows.length)} مورد)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 17%;">نوع هشدار</th>
            <th style="width: 13%;">کد سند</th>
            <th style="text-align: right;">موضوع و شرح مانع</th>
            <th style="width: 16%;">موقعیت / کد قراردادی</th>
            <th style="width: 24%; text-align: right;">توضیح وضعیت</th>
          </tr>
        </thead>
        <tbody>
          ${
            watchlistRows.length > 0
              ? watchlistRows
                  .map(
                    (w, idx) => `
                <tr class="deduction-row">
                  <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                  <td class="center-cell"><span class="type-tag type-deduction">${escapeHtml(w.type)}</span></td>
                  <td class="center-cell mono-code">${escapeHtml(w.code)}</td>
                  <td class="desc-cell strong">${escapeHtml(w.title)}</td>
                  <td class="center-cell mono-code">${escapeHtml(w.anchor)}</td>
                  <td class="desc-cell">${escapeHtml(w.detail)}</td>
                </tr>`,
                  )
                  .join('')
              : `<tr><td colspan="6" class="empty-cell">در حال حاضر هیچ مانع کیفی بحرانی، نقطه توقف باز یا مصالح مردود فعالی وجود ندارد.</td></tr>`
          }
        </tbody>
      </table>
    </section>
  `;

  return `${execHeader}${specializedSection}${watchlistHtml}`;
};

// --- MAIN REPORT PARTS ASSEMBLER ---

export const buildOfficialQcReportParts = (
  project: Project | undefined,
  data: QcComputedWorkspace,
  config: QcReportConfig,
): OfficialEstimateReportParts => {
  const safeContractCode = (project?.contractNumber || project?.id || '001').replace(/\s+/g, '-');

  const scopeBase =
    config.scopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
      ? config.activeFiltersSummary
      : 'کل پرونده‌های مجاز کنترل کیفیت پروژه';

  const workflowLabel =
    config.workflowFilter === 'APPROVED_ONLY'
      ? 'فقط موارد تاییدشده / مختومه'
      : config.workflowFilter === 'OPEN_PENDING_ONLY'
        ? 'فقط موارد باز / در انتظار'
        : config.workflowFilter === 'REJECTED_NONCOMPLIANT'
          ? 'فقط موارد مردود / بحرانی / مشروط'
          : 'همه وضعیت‌ها';

  let reportTitle = '';
  let subTitle = '';
  let docCode = '';
  let scopeText = `${scopeBase} (${workflowLabel})`;
  let innerSectionsHtml = '';

  if (config.kind === 'SINGLE_RFI') {
    const rNo = data.targetRfi?.rfiNumber || '000';
    reportTitle = 'فرم رسمی درخواست بازرسی کیفی (RFI / ITP)';
    subTitle = `${data.contractBadge} — شماره درخواست: ${rNo} مورخ ${data.targetRfi?.inspectionDate || data.targetRfi?.requestDate || '---'}`;
    docCode = `PMIS-QC-RFI-${rNo.replace(/\s+/g, '-')}`;
    scopeText = `پرونده تکی RFI شماره ${rNo}`;
    innerSectionsHtml = buildSingleRfiHtml(project, data, config);
  } else if (config.kind === 'SINGLE_NCR') {
    const nNo = data.targetNcr?.ncrNumber || '000';
    reportTitle = 'فرم رسمی گزارش عدم انطباق و اقدام اصلاحی (NCR / CAPA)';
    subTitle = `${data.contractBadge} — شماره پرونده: ${nNo} مورخ ${data.targetNcr?.issueDate || '---'}`;
    docCode = `PMIS-QC-NCR-${nNo.replace(/\s+/g, '-')}`;
    scopeText = `پرونده تکی NCR شماره ${nNo}`;
    innerSectionsHtml = buildSingleNcrHtml(project, data, config);
  } else if (config.kind === 'SINGLE_LAB') {
    const lNo = data.targetLab?.testNumber || '000';
    reportTitle = 'شیت رسمی نتایج آزمایشگاه و کنترل کیفیت مصالح';
    subTitle = `${data.contractBadge} — شماره شیت: ${lNo} مورخ ${data.targetLab?.testDate || data.targetLab?.samplingDate || '---'}`;
    docCode = `PMIS-QC-LAB-${lNo.replace(/\s+/g, '-')}`;
    scopeText = `شیت آزمایشگاهی شماره ${lNo}`;
    innerSectionsHtml = buildSingleLabHtml(project, data, config);
  } else if (config.kind === 'RFI_REGISTER') {
    reportTitle = 'دفتر ثبت جامع بازرسی‌های کیفی و نقاط توقف (RFI / ITP Register)';
    subTitle = `${data.contractBadge} — بازه ${data.periodRangeLabel}`;
    docCode = `PMIS-QC-REG-RFI-${safeContractCode}`;
    innerSectionsHtml = buildRfiRegisterHtml(data);
  } else if (config.kind === 'NCR_REGISTER') {
    reportTitle = 'دفتر ثبت جامع عدم انطباق‌ها، تأخیرات و اثرات مالی (NCR Register)';
    subTitle = `${data.contractBadge} — بازه ${data.periodRangeLabel}`;
    docCode = `PMIS-QC-REG-NCR-${safeContractCode}`;
    innerSectionsHtml = buildNcrRegisterHtml(project, data);
  } else if (config.kind === 'LAB_MRS_SUMMARY') {
    reportTitle = 'گزارش جامع آزمایشگاه، انطباق فنی و قرنطینه مصالح ورودی (Lab / MRS)';
    subTitle = `${data.contractBadge} — بازه ${data.periodRangeLabel}`;
    docCode = `PMIS-QC-LAB-MRS-${safeContractCode}`;
    innerSectionsHtml = buildLabMrsSummaryHtml(project, data);
  } else {
    reportTitle = 'گزارش جامع مدیریتی و قراردادی کنترل کیفیت پروژه (QC Executive Dossier)';
    subTitle = `${data.contractBadge} — پایش ریسک کیفی، نقاط توقف و اثرات مالی پیمان`;
    docCode = `PMIS-QC-EXEC-${safeContractCode}`;
    innerSectionsHtml = buildExecutiveContractualHtml(project, data);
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

// --- CSV / EXCEL EXPORT (UTF-8 BOM, TAILORED TO ACTIVE TAB) ---

const escapeCsvCell = (val: unknown): string => {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const exportQcReportCsv = (
  project: Project | undefined,
  data: QcComputedWorkspace,
  config: QcReportConfig,
): void => {
  const lines: string[] = [];
  const safeName = (project?.title || 'qc').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  let filename = `QC_Report_${safeName}.csv`;

  if (config.kind === 'SINGLE_RFI' && data.targetRfi) {
    const rfi = data.targetRfi;
    filename = `QC_RFI_${(rfi.rfiNumber || '001').replace(/[^\w\u0600-\u06FF-]+/g, '_')}_${safeName}.csv`;
    lines.push(['ردیف', 'شماره RFI', 'عنوان بند چک‌لیست', 'الزامی', 'وضعیت انطباق', 'ملاحظات'].map(escapeCsvCell).join(','));
    (rfi.checklists || []).forEach((chk, idx) => {
      lines.push(
        [
          idx + 1,
          rfi.rfiNumber,
          chk.title,
          chk.isMandatory ? 'الزامی' : 'اختیاری',
          getChecklistItemStatusLabel(chk.status),
          chk.remarks || '---',
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'SINGLE_NCR' && data.targetNcr) {
    const ncr = data.targetNcr;
    filename = `QC_NCR_${(ncr.ncrNumber || '001').replace(/[^\w\u0600-\u06FF-]+/g, '_')}_${safeName}.csv`;
    lines.push(['فیلد', 'مقدار'].map(escapeCsvCell).join(','));
    const pairs: [string, unknown][] = [
      ['شماره NCR', ncr.ncrNumber],
      ['عنوان', ncr.title],
      ['شدت', getNcrSeverityLabel(ncr.severity)],
      ['حکم فنی', getNcrDispositionLabel(ncr.disposition)],
      ['تاریخ صدور', ncr.issueDate],
      ['مهلت اصلاح', ncr.deadlineDate],
      ['موقعیت', ncr.location],
      ['کد WBS/CBS/مایلستون', ncr.wbsCode || '---'],
      ['ردیف BOQ', ncr.boqItemCode || '---'],
      ['برآورد خسارت / کسر بها', ncr.financialImpactAmount || 0],
      ['درصد کسر بها', ncr.deductionPercent || 0],
      ['ساعات توقف', ncr.stoppageHours || 0],
      ['مسدودکننده پرداخت', ncr.blocksMilestonePayment ? 'بله' : 'خیر'],
      ['شرح عدم انطباق', ncr.description],
      ['علت ریشه‌ای', ncr.rootCause || '---'],
      ['اقدام اصلاحی مصوب', ncr.correctiveAction || '---'],
      ['اقدام پیشگیرانه (CAPA)', ncr.preventiveAction || '---'],
      ['وضعیت', getNcrStatusLabel(ncr)],
    ];
    pairs.forEach(([k, v]) => lines.push([k, v].map(escapeCsvCell).join(',')));
  } else if (config.kind === 'SINGLE_LAB' && data.targetLab) {
    const lab = data.targetLab;
    filename = `QC_LAB_${(lab.testNumber || '001').replace(/[^\w\u0600-\u06FF-]+/g, '_')}_${safeName}.csv`;
    lines.push(['فیلد', 'مقدار'].map(escapeCsvCell).join(','));
    const pairs: [string, unknown][] = [
      ['شماره شیت', lab.testNumber],
      ['نوع آزمایش', getLabTestTypeLabel(lab.testType)],
      ['محل نمونه‌برداری', lab.sampleLocation],
      ['تاریخ نمونه‌برداری', lab.samplingDate],
      ['تاریخ آزمون', lab.testDate],
      ['آزمایشگاه', lab.labName],
      ['سن نمونه (روز)', lab.specimenAgeDays || '---'],
      ['شماره بچ/پارت', lab.batchOrLotNumber || '---'],
      ['معیار طراحی', lab.designSpecification],
      ['نتیجه آزمایش', lab.resultValue],
      ['شماره RFI مرتبط', lab.linkedRfiNumber || '---'],
      ['سریال MRS مرتبط', lab.linkedMrsSerial || '---'],
      ['قلم مصالح MRS', lab.linkedMrsItemName || '---'],
      ['هزینه آزمایشگاه', lab.labCostAmount || 0],
      ['انطباق نهایی', getLabComplianceLabel(QcService.getEffectiveLabCompliance(lab))],
    ];
    pairs.forEach(([k, v]) => lines.push([k, v].map(escapeCsvCell).join(',')));
  } else if (config.kind === 'RFI_REGISTER') {
    filename = `QC_RFI_Register_${safeName}.csv`;
    lines.push(
      ['ردیف', 'شماره RFI', 'تاریخ', 'نقطه ITP', 'عنوان بازرسی', 'گرایش', 'موقعیت', 'نقشه/Rev', 'کد WBS/CBS', 'ردیف BOQ', 'مقدار', 'واحد', 'شماره مجوز', 'وضعیت']
        .map(escapeCsvCell)
        .join(','),
    );
    data.scopedInspections.forEach((insp, idx) => {
      lines.push(
        [
          idx + 1,
          insp.rfiNumber,
          insp.inspectionDate || insp.requestDate,
          getItpPointShortLabel(insp.itpPointType),
          insp.title,
          getQcDisciplineLabel(insp.discipline),
          insp.location,
          insp.drawingNumber ? `${insp.drawingNumber}${insp.drawingRevision ? ` R${insp.drawingRevision}` : ''}` : '---',
          insp.wbsCode || '---',
          insp.boqItemCode || '---',
          insp.inspectedQuantity || 0,
          insp.inspectedUnit || '---',
          insp.linkedPermitNumber || '---',
          getRfiStatusLabel(insp),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'NCR_REGISTER') {
    filename = `QC_NCR_Register_${safeName}.csv`;
    lines.push(
      ['ردیف', 'شماره NCR', 'تاریخ صدور', 'مهلت اصلاح', 'شدت', 'عنوان', 'موقعیت', 'حکم فنی', 'کد WBS/CBS', 'ردیف BOQ', 'اثر مالی', 'درصد کسر بها', 'ساعت توقف', 'مسدودکننده پرداخت', 'قابل استرداد (مدیریت پیمان)', 'وضعیت']
        .map(escapeCsvCell)
        .join(','),
    );
    data.scopedNcrs.forEach((ncr, idx) => {
      lines.push(
        [
          idx + 1,
          ncr.ncrNumber,
          ncr.issueDate,
          ncr.deadlineDate,
          getNcrSeverityLabel(ncr.severity),
          ncr.title,
          ncr.location,
          getNcrDispositionLabel(ncr.disposition),
          ncr.wbsCode || '---',
          ncr.boqItemCode || '---',
          ncr.financialImpactAmount || 0,
          ncr.deductionPercent || 0,
          ncr.stoppageHours || 0,
          ncr.blocksMilestonePayment ? 'بله' : 'خیر',
          ncr.isReimbursableInCostPlus ? 'بله' : 'خیر',
          getNcrStatusLabel(ncr),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  } else if (config.kind === 'LAB_MRS_SUMMARY') {
    filename = `QC_Lab_MRS_Summary_${safeName}.csv`;
    lines.push(
      ['بخش', 'شماره سند', 'تاریخ', 'نوع / نام مصالح', 'محل / تامین‌کننده', 'معیار / مقدار', 'نتیجه / شیت', 'هزینه آزمایشگاه', 'وضعیت انطباق']
        .map(escapeCsvCell)
        .join(','),
    );
    data.scopedLabTests.forEach((lab) => {
      lines.push(
        [
          'آزمایشگاه',
          lab.testNumber,
          lab.testDate || lab.samplingDate,
          getLabTestTypeLabel(lab.testType),
          lab.sampleLocation,
          lab.designSpecification,
          lab.resultValue,
          lab.labCostAmount || 0,
          getLabComplianceLabel(QcService.getEffectiveLabCompliance(lab)),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
    data.mrsRecords.forEach((mrs) => {
      (mrs.items || []).forEach((it) => {
        lines.push(
          [
            'مصالح MRS',
            mrs.serialNumber,
            mrs.entryDate || '---',
            it.materialName,
            mrs.supplierName || it.supplier || '---',
            `${it.quantity} ${it.unit}`,
            it.testSheetNo || '---',
            0,
            getMrsQcStatusLabel(it.qcStatus),
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      });
    });
  } else {
    filename = `QC_Executive_Contractual_${safeName}.csv`;
    lines.push(['شاخص / ردیف', 'مقدار / شرح', 'جزئیات'].map(escapeCsvCell).join(','));
    const a = data.analytics;
    const summaryRows: [string, unknown, string][] = [
      ['تیپ قرارداد', a.profile.label, a.profile.legalReference],
      ['نرخ تحویل بی‌نقص (FTR)', `${a.ftrRate}%`, `${a.approvedRfis} تایید از ${a.totalRfis} RFI`],
      ['نقاط توقف اجباری باز (Hold Points)', a.openHoldPoints.length, a.openHoldPoints.map((x) => x.rfiNumber).join(' | ') || '---'],
      ['عدم انطباق‌های باز', a.openNcrs.length, `${a.overdueNcrs.length} معوق | ${a.blockingNcrs.length} مسدودکننده`],
      ['نرخ انطباق آزمایشگاه', `${data.labStats.passRate}%`, `${data.labStats.passed} منطبق | ${data.labStats.conditional} مشروط | ${data.labStats.failed} مردود`],
      ['جمع برآورد خسارت / کسر بها', a.totalFinancialImpact, project?.currency || 'ریال'],
      ['جمع ساعات توقف کیفی', a.totalStoppageHours, 'ساعت'],
      ['دوباره‌کاری غیرقابل استرداد (مدیریت پیمان)', a.nonReimbursableReworkTotal, project?.currency || 'ریال'],
      ['هزینه مستقیم آزمایشگاه', a.totalLabCost, project?.currency || 'ریال'],
      ['اقلام مصالح در قرنطینه MRS', a.quarantinedMrsItems.length, 'قلم'],
    ];
    summaryRows.forEach((r) => lines.push(r.map(escapeCsvCell).join(',')));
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
