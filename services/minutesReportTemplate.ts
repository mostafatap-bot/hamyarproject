import {
  ItemType,
  MetreRow,
  Project,
  ProjectMinute,
  Statement,
  WorkPermit,
  WorkflowStatus,
} from '../types';
import { WorkflowService } from './workflowService';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  OfficialSignatoryBox,
  assembleOfficialReportParts,
  buildBreakdownHierarchyResolver,
  escapeHtml,
  formatFaCurrency,
  formatFaNumber,
  getBreakdownContractTypeLabel,
  getItemTypeFormalLabel,
  getPriceListDisplayTitle,
  isBreakdownContractProject,
  resolveAggregatedSignatories,
  resolveEstimateItemType,
} from './officialReportTemplate';

export type MinutePrintMode = 'FULL' | 'SUMMARY';
export type MinutesSummaryScope = 'ALL_PROJECT' | 'ACTIVE_FILTERS';
export type MinutesWorkflowFilter = 'ALL' | 'APPROVED_ONLY' | 'IN_REVIEW_AND_APPROVED';
export type MinutesBillingFilter = 'ALL' | 'BILLED' | 'UNBILLED';

export interface SingleMinuteReportConfig {
  mode: MinutePrintMode;
  orientation: OfficialPrintOrientation;
  includeDimensions: boolean;
  includeAuditComparison: boolean;
  includeCoefficientsTable: boolean;
  includeDigitalSignatures: boolean;
}

export interface MinutesSummaryReportConfig {
  mode: MinutePrintMode;
  orientation: OfficialPrintOrientation;
  scopeMode: MinutesSummaryScope;
  workflowFilter: MinutesWorkflowFilter;
  billingFilter: MinutesBillingFilter;
  includeAuditColumns: boolean;
  includeChapterBreakdown: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export interface MinuteMetreReportRow {
  row: MetreRow;
  code: string;
  chapterCode: string;
  priceListId: string;
  priceListTitle: string;
  resolvedType: ItemType;
  resolvedTypeLabel: string;
  count: number;
  length: number;
  width: number;
  height: number;
  metreMultiplier: number;
  finalQty: number;
  contractorQty: number;
  consultantQty: number;
  employerQty: number;
  hasAuditAdjustment: boolean;
  isDeduction: boolean;
  unitPrice: number;
  effectiveMultiplier: number;
  rawAmount: number;
  coeffAmount: number;
  contractorCoeffAmount: number;
  auditDiffAmount: number;
  weightPercent: number;
  isPercentBasis?: boolean;
  basisLabel?: string;
  formattedFinalValue?: string;
  formattedContractorValue?: string;
  formattedConsultantValue?: string;
  formattedEmployerValue?: string;
}

export interface MinuteChapterGroup {
  chapterCode: string;
  chapterTitle: string;
  chapterCoeff: number;
  rows: MinuteMetreReportRow[];
  rawTotal: number;
  coeffTotal: number;
  contractorCoeffTotal: number;
}

export interface MinutePriceListGroup {
  priceListId: string;
  priceListTitle: string;
  chapters: MinuteChapterGroup[];
  rowCount: number;
  rawTotal: number;
  coeffTotal: number;
  contractorCoeffTotal: number;
}

export interface MinuteChapterSummaryRow {
  priceListId: string;
  priceListTitle: string;
  chapterCode: string;
  chapterTitle: string;
  chapterCoeff: number;
  rowCount: number;
  rawTotal: number;
  coeffTotal: number;
  sharePercent: number;
}

export interface SingleMinuteComputedData {
  minute: ProjectMinute;
  isCbs: boolean;
  minuteCategoryLabel: string;
  disciplineLabel: string;
  workflowLabel: string;
  linkedPermitNumber: string;
  linkedStatementNumbers: string[];
  rows: MinuteMetreReportRow[];
  priceLists: MinutePriceListGroup[];
  chapterSummary: MinuteChapterSummaryRow[];
  totalRowCount: number;
  deductionRowCount: number;
  totalRaw: number;
  totalWithCoeff: number;
  totalContractorWithCoeff: number;
  totalAuditDiff: number;
  hasAudit: boolean;
  avgMultiplier: number;
  byType: {
    NORMAL: { count: number; raw: number; coeff: number; sharePercent: number };
    STARRED: { count: number; raw: number; coeff: number; sharePercent: number };
    INVOICE: { count: number; raw: number; coeff: number; sharePercent: number };
  };
  coefficientsBreakdown: {
    regional: number;
    overhead: number;
    contractor: number;
    equipment: number;
    others: number;
    generalCoefficients: { name: string; value: number }[];
    baseTotal: number;
    chapterCoefficients: { chapterCode: string; multiplier: number }[];
  };
  signatories: OfficialSignatoryBox[];
}

export interface MinutesSummaryRow {
  minute: ProjectMinute;
  categoryLabel: string;
  disciplineLabel: string;
  workflowLabel: string;
  workflowBucket: 'APPROVED' | 'IN_REVIEW' | 'DRAFT' | 'REJECTED';
  billingStatusLabel: string;
  linkedStatementNumbers: string[];
  chaptersText: string;
  rowCount: number;
  rawTotal: number;
  coeffTotal: number;
  contractorCoeffTotal: number;
  auditDiff: number;
  hasAudit: boolean;
  avgMultiplier: number;
}

export interface MinutesSummaryComputedData {
  isCbs: boolean;
  rows: MinutesSummaryRow[];
  totalCount: number;
  totalMetreRows: number;
  totalRaw: number;
  totalWithCoeff: number;
  totalContractorWithCoeff: number;
  totalAuditDiff: number;
  auditedCount: number;
  avgMultiplier: number;
  billedCount: number;
  billedCoeff: number;
  unbilledCount: number;
  unbilledCoeff: number;
  emptyMetreCount: number;
  byWorkflow: {
    APPROVED: { count: number; raw: number; coeff: number };
    IN_REVIEW: { count: number; raw: number; coeff: number };
    DRAFT: { count: number; raw: number; coeff: number };
    REJECTED: { count: number; raw: number; coeff: number };
  };
  chapterBreakdown: {
    chapterCode: string;
    chapterTitle: string;
    minuteCount: number;
    rowCount: number;
    rawTotal: number;
    coeffTotal: number;
    sharePercent: number;
  }[];
  locationBreakdown: {
    location: string;
    minuteCount: number;
    rowCount: number;
    rawTotal: number;
    coeffTotal: number;
    sharePercent: number;
  }[];
  signatories: OfficialSignatoryBox[];
}

export const MINUTE_CATEGORY_LABELS: Record<string, string> = {
  WORK_VOLUME: 'تایید احجام عملیات و کارکرد',
  HIDDEN_WORK: 'صورت‌جلسه کارهای پوشیده / مدفون',
  SITE_MATERIAL: 'صورت‌جلسه مصالح پای‌کار',
  DEMOLITION: 'صورت‌جلسه تخریب و اصلاح',
  EXTRA_ORDER: 'دستورکار و عملیات مازاد',
  PROGRESS_CBS: 'گواهی پیشرفت فیزیکی بسته‌های کاری (CBS)',
  MILESTONE_DELIVERY: 'تحقق مرحله پرداخت / تحویل مایلستون',
  COST_PLUS_EXPENSE: 'تأیید هزینه‌های اجرایی و فاکتورها (مدیریت پیمان)',
};

export const MINUTE_DISCIPLINE_LABELS: Record<string, string> = {
  ALL: 'عمومی / جامع',
  CIVIL: 'ابنیه و سازه',
  MECHANICAL: 'تاسیسات مکانیکی',
  ELECTRICAL: 'تاسیسات برقی',
  ROAD: 'راه، محوطه و باند',
};

export type MultiplierResolver = (
  itemCode: string,
  itemType?: ItemType,
  independentCoef?: number,
) => {
  total: number;
  base?: number;
  chapterCoeff?: number;
  chapterCode?: string;
  regional?: number;
  overhead?: number;
  contractor?: number;
  equipment?: number;
  others?: number;
};

export const isMinuteApprovedFinal = (m: ProjectMinute): boolean => {
  if (m.isFinalFrozen) return true;
  const st = WorkflowService.getStatus(m as any);
  return (
    st === WorkflowStatus.APPROVED_FINAL ||
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
    st === WorkflowStatus.APPROVED_INTERNAL
  );
};

const getMinuteWorkflowBucket = (
  m: ProjectMinute,
): 'APPROVED' | 'IN_REVIEW' | 'DRAFT' | 'REJECTED' => {
  if (isMinuteApprovedFinal(m)) return 'APPROVED';
  const st = WorkflowService.getStatus(m as any);
  if (st === WorkflowStatus.REJECTED) return 'REJECTED';
  if (st === WorkflowStatus.DRAFT) return 'DRAFT';
  return 'IN_REVIEW';
};

export interface ComputeSingleMinuteParams {
  minute: ProjectMinute;
  metres: MetreRow[];
  statements: Statement[];
  workPermits: WorkPermit[];
  project: Project | undefined;
  selectedProjectId: string;
  config: SingleMinuteReportConfig;
  cbsNodes?: any[];
  getRowEffectivePrice: (row: any) => number;
  getMultipliers: MultiplierResolver;
  extractChapterFromRowCode: (itemCode?: string) => string;
  findPriceListItem?: (code: string, priceListId?: string) => any;
}

export const computeSingleMinuteReportData = ({
  minute,
  metres,
  statements,
  workPermits,
  project,
  selectedProjectId,
  config,
  cbsNodes,
  getRowEffectivePrice,
  getMultipliers,
  extractChapterFromRowCode,
  findPriceListItem,
}: ComputeSingleMinuteParams): SingleMinuteComputedData => {
  const isCbs = isBreakdownContractProject(project);
  const cbsResolver = isCbs
    ? buildBreakdownHierarchyResolver(project, selectedProjectId, cbsNodes)
    : null;
  const associatedMetres = metres.filter(
    (m) =>
      m.minuteId === minute.id &&
      m.projectId === selectedProjectId &&
      !(m as any).isArchived,
  );

  const sortedMetres = [...associatedMetres].sort((a, b) => {
    const plA = String(a.priceListId || 'default');
    const plB = String(b.priceListId || 'default');
    if (plA !== plB) return plA.localeCompare(plB);
    const codeA = String(a.itemCode || '');
    const codeB = String(b.itemCode || '');
    return codeA.localeCompare(codeB, undefined, { numeric: true });
  });

  let totalRaw = 0;
  let totalWithCoeff = 0;
  let totalContractorWithCoeff = 0;
  let deductionRowCount = 0;
  let hasAudit = false;

  const byTypeCounts = {
    NORMAL: { count: 0, raw: 0, coeff: 0 },
    STARRED: { count: 0, raw: 0, coeff: 0 },
    INVOICE: { count: 0, raw: 0, coeff: 0 },
  };

  const plMap = new Map<
    string,
    {
      priceListId: string;
      priceListTitle: string;
      chaptersMap: Map<string, MinuteChapterGroup>;
      rowCount: number;
      rawTotal: number;
      coeffTotal: number;
      contractorCoeffTotal: number;
    }
  >();

  const rows: MinuteMetreReportRow[] = [];
  const contractBudget = Number(project?.initialBudget || 0) || 1;

  sortedMetres.forEach((m) => {
    const code = String(m.itemCode || '---').trim();
    const hInfo = cbsResolver
      ? cbsResolver.resolveItem(code, m.description, m.wbsTitle)
      : undefined;
    const isPercentBasis =
      isCbs && cbsResolver ? cbsResolver.isRowPercentBasis(m, hInfo) : false;

    const plId = isCbs && hInfo ? hInfo.rootId : m.priceListId || 'default';
    const plTitle =
      isCbs && hInfo
        ? hInfo.rootTitle.includes(hInfo.rootCode)
          ? hInfo.rootTitle
          : `${hInfo.rootCode} — ${hInfo.rootTitle}`
        : getPriceListDisplayTitle(project, plId);

    const resolvedType = resolveEstimateItemType(
      {
        code,
        itemCode: code,
        itemType: m.itemType,
        description: m.description,
        independentCoefficient: m.independentCoefficient,
        priceListId: m.priceListId || 'default',
      },
      findPriceListItem,
    );

    const multObj = getMultipliers(code, resolvedType, m.independentCoefficient);
    const effectiveMultiplier = isCbs ? 1 : multObj.total;
    const unitPrice = Number(getRowEffectivePrice(m)) || 0;
    const finalQty = Number(m.partialTotal) || 0;
    const contractorQty =
      m.contractorTotal !== undefined ? Number(m.contractorTotal) : finalQty;
    const consultantQty =
      m.consultantTotal !== undefined ? Number(m.consultantTotal) : contractorQty;
    const employerQty =
      m.employerTotal !== undefined ? Number(m.employerTotal) : consultantQty;

    const hasAuditAdjustment =
      m.consultantTotal !== undefined || m.employerTotal !== undefined;
    if (hasAuditAdjustment) hasAudit = true;

    const isDeduction = Boolean(m.isDeduction) || finalQty < 0;
    if (isDeduction) deductionRowCount += 1;

    const rawAmount = finalQty * unitPrice;
    const coeffAmount = rawAmount * effectiveMultiplier;
    const contractorCoeffAmount = contractorQty * unitPrice * effectiveMultiplier;
    const auditDiffAmount = coeffAmount - contractorCoeffAmount;
    const chapterCode =
      isCbs && hInfo ? hInfo.headingCode : extractChapterFromRowCode(code) || '00';
    const chapterTitleResolved =
      isCbs && hInfo
        ? hInfo.headingTitle.includes(hInfo.headingCode)
          ? hInfo.headingTitle
          : `${hInfo.headingCode} — ${hInfo.headingTitle}`
        : chapterCode === '00'
          ? 'اقلام عمومی / بدون فصل'
          : `فصل ${chapterCode}`;
    const weightPercent = isCbs ? (rawAmount / contractBudget) * 100 : 0;

    const unitLabel = String(m.unit || hInfo?.nodeUnit || '').trim();
    const basisLabel = isCbs
      ? isPercentBasis
        ? 'درصد وزنی'
        : unitLabel && unitLabel !== '---'
          ? `مقداری (${unitLabel})`
          : 'مقداری'
      : unitLabel || '---';

    const fmtVal = (v: number) =>
      isCbs && cbsResolver
        ? cbsResolver.formatValue(v, isPercentBasis, unitLabel)
        : formatFaNumber(v);

    totalRaw += rawAmount;
    totalWithCoeff += coeffAmount;
    totalContractorWithCoeff += contractorCoeffAmount;

    byTypeCounts[resolvedType].count += 1;
    byTypeCounts[resolvedType].raw += rawAmount;
    byTypeCounts[resolvedType].coeff += coeffAmount;

    const reportRow: MinuteMetreReportRow = {
      row: m,
      code,
      chapterCode,
      priceListId: plId,
      priceListTitle: plTitle,
      resolvedType,
      resolvedTypeLabel: getItemTypeFormalLabel(resolvedType),
      count: Number(m.count ?? 1),
      length: Number(m.length ?? 1),
      width: Number(m.width ?? 1),
      height: Number(m.height ?? 1),
      metreMultiplier: Number(m.multiplier ?? 1),
      finalQty,
      contractorQty,
      consultantQty,
      employerQty,
      hasAuditAdjustment,
      isDeduction,
      unitPrice,
      effectiveMultiplier,
      rawAmount,
      coeffAmount,
      contractorCoeffAmount,
      auditDiffAmount,
      weightPercent,
      isPercentBasis,
      basisLabel,
      formattedFinalValue: fmtVal(finalQty),
      formattedContractorValue: fmtVal(contractorQty),
      formattedConsultantValue:
        m.consultantTotal !== undefined ? fmtVal(consultantQty) : '---',
      formattedEmployerValue:
        m.employerTotal !== undefined ? fmtVal(employerQty) : '---',
    };
    rows.push(reportRow);

    if (!plMap.has(plId)) {
      plMap.set(plId, {
        priceListId: plId,
        priceListTitle: plTitle,
        chaptersMap: new Map(),
        rowCount: 0,
        rawTotal: 0,
        coeffTotal: 0,
        contractorCoeffTotal: 0,
      });
    }
    const plEntry = plMap.get(plId)!;
    plEntry.rowCount += 1;
    plEntry.rawTotal += rawAmount;
    plEntry.coeffTotal += coeffAmount;
    plEntry.contractorCoeffTotal += contractorCoeffAmount;

    if (!plEntry.chaptersMap.has(chapterCode)) {
      plEntry.chaptersMap.set(chapterCode, {
        chapterCode,
        chapterTitle: chapterTitleResolved,
        chapterCoeff: isCbs ? 1 : multObj.chapterCoeff || 1,
        rows: [],
        rawTotal: 0,
        coeffTotal: 0,
        contractorCoeffTotal: 0,
      });
    }
    const chEntry = plEntry.chaptersMap.get(chapterCode)!;
    chEntry.rows.push(reportRow);
    chEntry.rawTotal += rawAmount;
    chEntry.coeffTotal += coeffAmount;
    chEntry.contractorCoeffTotal += contractorCoeffAmount;
  });

  const priceLists: MinutePriceListGroup[] = Array.from(plMap.values()).map((pl) => ({
    priceListId: pl.priceListId,
    priceListTitle: pl.priceListTitle,
    rowCount: pl.rowCount,
    rawTotal: pl.rawTotal,
    coeffTotal: pl.coeffTotal,
    contractorCoeffTotal: pl.contractorCoeffTotal,
    chapters: Array.from(pl.chaptersMap.values()).sort((a, b) =>
      a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true }),
    ),
  }));

  const denomForShare = Math.abs(totalWithCoeff) > 0 ? Math.abs(totalWithCoeff) : 1;
  const chapterSummary: MinuteChapterSummaryRow[] = [];
  priceLists.forEach((pl) => {
    pl.chapters.forEach((ch) => {
      chapterSummary.push({
        priceListId: pl.priceListId,
        priceListTitle: pl.priceListTitle,
        chapterCode: ch.chapterCode,
        chapterTitle: ch.chapterTitle,
        chapterCoeff: ch.chapterCoeff,
        rowCount: ch.rows.length,
        rawTotal: ch.rawTotal,
        coeffTotal: ch.coeffTotal,
        sharePercent: (ch.coeffTotal / denomForShare) * 100,
      });
    });
  });

  const avgMultiplier =
    Math.abs(totalRaw) > 0 ? totalWithCoeff / totalRaw : isCbs ? 1 : 1;
  const totalAuditDiff = totalWithCoeff - totalContractorWithCoeff;

  const linkedStatements = statements.filter(
    (s) =>
      s.projectId === selectedProjectId &&
      !(s as any).isArchived &&
      s.selectedMinuteIds?.includes(minute.id),
  );
  const linkedStatementNumbers = linkedStatements.map((s) => s.number);

  const matchedPermit = minute.linkedPermitId
    ? workPermits.find((wp) => wp.id === minute.linkedPermitId)
    : undefined;
  const linkedPermitNumber = matchedPermit?.number || minute.linkedPermitId || '';

  const c = project?.coefficients;
  const regional = Number(c?.regional || 1);
  const overhead = Number(c?.overhead || 1);
  const contractor = Number(c?.contractor || 1);
  const equipment = Number(c?.equipment || 1);
  const others = Number(c?.others || 1);
  const generalCoefficients = (c?.generalCoefficients || []).map((gc) => ({
    name: gc.name,
    value: Number(gc.value || 1),
  }));
  let baseTotal = regional * overhead * contractor * equipment * others;
  generalCoefficients.forEach((gc) => {
    baseTotal *= gc.value || 1;
  });
  const chapterCoefficients = (c?.chapterCoefficients || []).map((cc) => ({
    chapterCode: cc.chapterCode,
    multiplier: Number(cc.multiplier || 1),
  }));

  const signatories = resolveAggregatedSignatories(
    [minute],
    project,
    config.includeDigitalSignatures,
  );

  return {
    minute,
    isCbs,
    minuteCategoryLabel:
      MINUTE_CATEGORY_LABELS[minute.minuteCategory || 'WORK_VOLUME'] ||
      'تایید احجام عملیات و کارکرد',
    disciplineLabel:
      MINUTE_DISCIPLINE_LABELS[minute.discipline || 'ALL'] ||
      minute.disciplineTitle ||
      'عمومی / جامع',
    workflowLabel: WorkflowService.getStatusLabel(minute as any) || 'ثبت‌شده',
    linkedPermitNumber,
    linkedStatementNumbers,
    rows,
    priceLists,
    chapterSummary,
    totalRowCount: rows.length,
    deductionRowCount,
    totalRaw,
    totalWithCoeff,
    totalContractorWithCoeff,
    totalAuditDiff,
    hasAudit,
    avgMultiplier,
    byType: {
      NORMAL: {
        ...byTypeCounts.NORMAL,
        sharePercent: (byTypeCounts.NORMAL.coeff / denomForShare) * 100,
      },
      STARRED: {
        ...byTypeCounts.STARRED,
        sharePercent: (byTypeCounts.STARRED.coeff / denomForShare) * 100,
      },
      INVOICE: {
        ...byTypeCounts.INVOICE,
        sharePercent: (byTypeCounts.INVOICE.coeff / denomForShare) * 100,
      },
    },
    coefficientsBreakdown: {
      regional,
      overhead,
      contractor,
      equipment,
      others,
      generalCoefficients,
      baseTotal,
      chapterCoefficients,
    },
    signatories,
  };
};

export const buildOfficialSingleMinuteReportParts = (
  project: Project | undefined,
  data: SingleMinuteComputedData,
  config: SingleMinuteReportConfig,
): OfficialEstimateReportParts => {
  const { minute, isCbs } = data;
  const currency = project?.currency || 'ریال';
  const contractNo = project?.contractNumber || '---';
  const cleanMinNo = String(minute.number || minute.id || '001').replace(/\s+/g, '-');
  const docCode = `PMIS-MIN-${(contractNo !== '---' ? contractNo : project?.id || '001').replace(/\s+/g, '-')}-${cleanMinNo}`;
  const isFull = config.mode === 'FULL';

  const reportTitle = isCbs
    ? isFull
      ? `صورت‌جلسه رسمی پیشرفت و کارکرد ساختار شکست شماره ${minute.number}`
      : `روکش و خلاصه سرفصل‌های صورت‌جلسه ساختار شکست شماره ${minute.number}`
    : isFull
      ? `صورت‌جلسه رسمی کارگاهی و ریزمتره احجام عملیات شماره ${minute.number}`
      : `خلاصه مدیریتی صورت‌جلسه کارگاهی شماره ${minute.number}`;
  const subTitle = isCbs
    ? `${getBreakdownContractTypeLabel(project)} — دفتر فنی و نظارت کارگاهی`
    : 'قراردادهای فهرست‌بهایی — دفتر فنی، متره و نظارت کارگاهی';

  const scopeParts = [data.workflowLabel];
  if (data.linkedStatementNumbers.length > 0) {
    scopeParts.push(`منظور در ص.و ${data.linkedStatementNumbers.join('، ')}`);
  } else if (data.totalRowCount > 0) {
    scopeParts.push('آماده صورت‌وضعیت');
  }

  let sectionNum = 1;

  // 1. Minute Engineering & Site Identity Block + Resolution
  const identityHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sectionNum++)}. شناسنامه مهندسی، کارگاهی و وضعیت صورت‌جلسه</div>
      <table class="project-spec-table" style="margin-bottom: 0; border-top: none;">
        <tr>
          <td class="spec-lbl">شماره صورت‌جلسه</td>
          <td class="spec-val strong">${escapeHtml(minute.number || '---')}</td>
          <td class="spec-lbl">تاریخ تنظیم / ابلاغ</td>
          <td class="spec-val">${escapeHtml(minute.date || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">دسته‌بندی کارگاهی</td>
          <td class="spec-val strong">${escapeHtml(data.minuteCategoryLabel)}</td>
          <td class="spec-lbl">رشته تخصصی</td>
          <td class="spec-val">${escapeHtml(data.disciplineLabel)}</td>
        </tr>
        <tr>
          <td class="spec-lbl">محل / جبهه اجرا</td>
          <td class="spec-val">${escapeHtml(minute.location || '---')}</td>
          <td class="spec-lbl">وضعیت تایید / صورت‌وضعیت</td>
          <td class="spec-val">${escapeHtml(data.workflowLabel)} | ${
            data.linkedStatementNumbers.length > 0
              ? `منظور در صورت‌وضعیت ${escapeHtml(data.linkedStatementNumbers.join('، '))}`
              : 'آماده منظور شدن در صورت‌وضعیت'
          }</td>
        </tr>
        <tr>
          <td class="spec-lbl">مرجع نقشه و کروکی</td>
          <td class="spec-val">${
            minute.drawingRef || minute.sketchRef
              ? `${minute.drawingRef ? `نقشه: ${escapeHtml(minute.drawingRef)}` : ''}${minute.drawingRef && minute.sketchRef ? ' | ' : ''}${minute.sketchRef ? `کروکی: ${escapeHtml(minute.sketchRef)}` : ''}`
              : '---'
          }</td>
          <td class="spec-lbl">محور / تراز / مجوز / QC</td>
          <td class="spec-val">${
            [
              minute.elevationOrAxis ? `محور/تراز: ${escapeHtml(minute.elevationOrAxis)}` : '',
              data.linkedPermitNumber ? `مجوز: ${escapeHtml(data.linkedPermitNumber)}` : '',
              minute.qcSheetRef ? `برگه QC: ${escapeHtml(minute.qcSheetRef)}` : '',
            ]
              .filter(Boolean)
              .join(' | ') || '---'
          }</td>
        </tr>
      </table>
      <div class="resolution-box">
        <strong>شرح موضوع و مفاد مصوبه صورت‌جلسه:</strong>
        ${escapeHtml(minute.description || '---')}
      </div>
    </section>
  `;

  // 2. Coefficients Table (for unit price contracts when enabled)
  const coeff = data.coefficientsBreakdown;
  const coeffHtml =
    !isCbs && config.includeCoefficientsTable
      ? `
        <section class="keep-together block-gap">
          <div class="section-bar">${formatFaNumber(sectionNum++)}. جدول ضرایب پیمان اعمال‌شده بر صورت‌جلسه</div>
          <table class="formal-table center-cells compact-table">
            <thead>
              <tr>
                <th>ضریب منطقه‌ای</th>
                <th>ضریب بالاسری</th>
                <th>ضریب پیشنهادی پیمانکار</th>
                <th>ضریب تجهیز کارگاه</th>
                <th>سایر ضرایب</th>
                ${coeff.generalCoefficients.map((gc) => `<th>${escapeHtml(gc.name)}</th>`).join('')}
                <th class="highlight-col">حاصل‌ضرب ضرایب عمومی پایه</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="num-cell">${formatFaNumber(coeff.regional, 4)}</td>
                <td class="num-cell">${formatFaNumber(coeff.overhead, 4)}</td>
                <td class="num-cell">${formatFaNumber(coeff.contractor, 4)}</td>
                <td class="num-cell">${formatFaNumber(coeff.equipment, 4)}</td>
                <td class="num-cell">${formatFaNumber(coeff.others, 4)}</td>
                ${coeff.generalCoefficients.map((gc) => `<td class="num-cell">${formatFaNumber(gc.value, 4)}</td>`).join('')}
                <td class="num-cell strong highlight-col">${formatFaNumber(coeff.baseTotal, 4)}</td>
              </tr>
            </tbody>
          </table>
          ${
            coeff.chapterCoefficients.length > 0
              ? `
                <div class="sub-note-bar">
                  <strong>ضرایب اختصاصی فصول:</strong>
                  ${coeff.chapterCoefficients
                    .map(
                      (cc) =>
                        `فصل ${escapeHtml(cc.chapterCode)}: <span class="num-inline">${formatFaNumber(cc.multiplier, 4)}</span>`,
                    )
                    .join(' &nbsp;|&nbsp; ')}
                </div>
              `
              : ''
          }
        </section>
      `
      : '';

  // 3. Financial & Audit Balance Summary
  const contractBudgetSafe = Number(project?.initialBudget || 0);
  const minuteContractSharePct =
    contractBudgetSafe > 0 ? (data.totalWithCoeff / contractBudgetSafe) * 100 : 0;

  const financialHtml = isCbs
    ? `
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sectionNum++)}. تراز مالی، سهم وزنی و خلاصه سرفصل‌های ساختار شکست صورت‌جلسه</div>
      <table class="formal-table summary-kpi-table">
        <thead>
          <tr>
            <th>تعداد ردیف کارکرد</th>
            <th>مبلغ کل کارکرد تأییدشده (${escapeHtml(currency)})</th>
            <th>سهم وزنی از کل پیمان</th>
            ${
              data.hasAudit
                ? `
                  <th>مبلغ ادعایی پیمانکار (${escapeHtml(currency)})</th>
                  <th>اختلاف رسیدگی (${escapeHtml(currency)})</th>
                `
                : `<th>وضعیت درج در صورت‌وضعیت</th>`
            }
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell strong">${formatFaNumber(data.totalRowCount)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.totalWithCoeff)}</td>
            <td class="num-cell strong">${contractBudgetSafe > 0 ? `${formatFaNumber(minuteContractSharePct, 3)}٪` : '---'}</td>
            ${
              data.hasAudit
                ? `
                  <td class="num-cell">${formatFaCurrency(data.totalContractorWithCoeff)}</td>
                  <td class="num-cell strong" dir="ltr">${data.totalAuditDiff > 0 ? '+' : ''}${formatFaCurrency(data.totalAuditDiff)}</td>
                `
                : `<td class="center-cell strong">${
                    data.linkedStatementNumbers.length > 0
                      ? `منظور در ص.و ${escapeHtml(data.linkedStatementNumbers.join('، '))}`
                      : data.totalRowCount > 0
                        ? 'آماده صورت‌وضعیت'
                        : 'فاقد ردیف کارکرد'
                  }</td>`
            }
          </tr>
        </tbody>
      </table>

      ${
        data.chapterSummary.length > 0
          ? `
            <table class="formal-table compact-table" style="margin-top: 6px;">
              <thead>
                <tr>
                  <th style="width: 5%;">ردیف</th>
                  <th style="width: 26%; text-align: right;">بخش کلان ساختار شکست</th>
                  <th style="width: 26%; text-align: right;">سرفصل ساختار شکست</th>
                  <th style="width: 9%;">تعداد ردیف</th>
                  <th style="width: 18%;">مبلغ کارکرد (${escapeHtml(currency)})</th>
                  <th style="width: 8%;">سهم در ص.ج</th>
                  <th style="width: 8%;">سهم از پیمان</th>
                </tr>
              </thead>
              <tbody>
                ${data.chapterSummary
                  .map((ch, idx) => {
                    const chContractShare =
                      contractBudgetSafe > 0 ? (ch.coeffTotal / contractBudgetSafe) * 100 : 0;
                    return `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td style="text-align: right; font-weight: 600;">${escapeHtml(ch.priceListTitle)}</td>
                    <td style="text-align: right; font-weight: 700;">${escapeHtml(ch.chapterTitle)}</td>
                    <td class="num-cell">${formatFaNumber(ch.rowCount)}</td>
                    <td class="num-cell strong">${formatFaCurrency(ch.coeffTotal)}</td>
                    <td class="num-cell">${formatFaNumber(ch.sharePercent, 2)}٪</td>
                    <td class="num-cell">${contractBudgetSafe > 0 ? `${formatFaNumber(chContractShare, 2)}٪` : '---'}</td>
                  </tr>
                `;
                  })
                  .join('')}
              </tbody>
              <tfoot class="subtotal-footer">
                <tr class="grand-row">
                  <td colspan="3" style="text-align: left;">جمع کل خلاصه سرفصل‌های این صورت‌جلسه:</td>
                  <td class="num-cell">${formatFaNumber(data.totalRowCount)}</td>
                  <td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>
                  <td class="num-cell">۱۰۰٫۰۰٪</td>
                  <td class="num-cell">${contractBudgetSafe > 0 ? `${formatFaNumber(minuteContractSharePct, 2)}٪` : '---'}</td>
                </tr>
              </tfoot>
            </table>
          `
          : ''
      }
    </section>
  `
    : `
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sectionNum++)}. تراز مالی، خلاصه حسابرسی و ترکیب اقلام صورت‌جلسه</div>
      <table class="formal-table summary-kpi-table">
        <thead>
          <tr>
            <th>تعداد ردیف ریزمتره</th>
            <th>جمع پایه / خام (${escapeHtml(currency)})</th>
            <th>ضریب موثر میانگین</th>
            <th>مبلغ کل تاییدشده با ضرایب (${escapeHtml(currency)})</th>
            ${
              data.hasAudit
                ? `
                  <th>مبلغ پیشنهادی پیمانکار (${escapeHtml(currency)})</th>
                  <th>تعدیل / اختلاف حسابرسی (${escapeHtml(currency)})</th>
                `
                : `<th>اقلام کسورات</th>`
            }
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell strong">${formatFaNumber(data.totalRowCount)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.totalRaw)}</td>
            <td class="num-cell">${formatFaNumber(data.avgMultiplier, 4)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.totalWithCoeff)}</td>
            ${
              data.hasAudit
                ? `
                  <td class="num-cell">${formatFaCurrency(data.totalContractorWithCoeff)}</td>
                  <td class="num-cell strong" dir="ltr">${data.totalAuditDiff > 0 ? '+' : ''}${formatFaCurrency(data.totalAuditDiff)}</td>
                `
                : `<td class="num-cell">${formatFaNumber(data.deductionRowCount)} ردیف</td>`
            }
          </tr>
        </tbody>
      </table>

      ${
        data.chapterSummary.length > 0
          ? `
            <table class="formal-table compact-table" style="margin-top: 6px;">
              <thead>
                <tr>
                  <th style="width: 5%;">ردیف</th>
                  <th style="width: 24%; text-align: right;">فهرست‌بها</th>
                  <th style="width: 12%;">فصل</th>
                  <th style="width: 9%;">تعداد ردیف</th>
                  <th style="width: 17%;">جمع پایه / خام (${escapeHtml(currency)})</th>
                  <th style="width: 9%;">ضریب فصل</th>
                  <th style="width: 16%;">جمع با ضرایب (${escapeHtml(currency)})</th>
                  <th style="width: 8%;">سهم وزنی</th>
                </tr>
              </thead>
              <tbody>
                ${data.chapterSummary
                  .map(
                    (ch, idx) => `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td style="text-align: right; font-weight: 600;">${escapeHtml(ch.priceListTitle)}</td>
                    <td class="num-cell strong">${escapeHtml(ch.chapterTitle)}</td>
                    <td class="num-cell">${formatFaNumber(ch.rowCount)}</td>
                    <td class="num-cell">${formatFaCurrency(ch.rawTotal)}</td>
                    <td class="num-cell">${formatFaNumber(ch.chapterCoeff, 3)}</td>
                    <td class="num-cell strong">${formatFaCurrency(ch.coeffTotal)}</td>
                    <td class="num-cell">${formatFaNumber(ch.sharePercent, 2)}٪</td>
                  </tr>
                `,
                  )
                  .join('')}
              </tbody>
              <tfoot class="subtotal-footer">
                <tr class="grand-row">
                  <td colspan="3" style="text-align: left;">جمع کل خلاصه فصول این صورت‌جلسه:</td>
                  <td class="num-cell">${formatFaNumber(data.totalRowCount)}</td>
                  <td class="num-cell">${formatFaCurrency(data.totalRaw)}</td>
                  <td class="num-cell">${formatFaNumber(data.avgMultiplier, 4)}</td>
                  <td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>
                  <td class="num-cell">۱۰۰٫۰۰٪</td>
                </tr>
              </tfoot>
            </table>
          `
          : ''
      }
    </section>
  `;

  // 4. Detailed Table
  const showDims = isCbs ? false : config.includeDimensions;
  const showAuditCols = config.includeAuditComparison && data.hasAudit;

  const colsBeforeRaw =
    5 + (showDims ? 5 : 0) + (showAuditCols ? 1 : 0) + 2;
  const totalTableCols = colsBeforeRaw + 3;

  // CBS Detail columns:
  // ردیف (1) + کد ساختار شکست (2) + شرح بسته کاری (3) + مبنا/واحد (4)
  // + [ادعای پیمانکار (5), تایید مشاور (6), تصویب کارفرما (7)] OR [پیشرفت / مقدار نهایی (5)]
  // + ارزش واحد/درصد + مبلغ کارکرد + سهم از پیمان
  const cbsColsBeforeAmount = 4 + (showAuditCols ? 3 : 1) + 1;
  const cbsTotalCols = cbsColsBeforeAmount + 2;

  const detailsHtml = isFull
    ? isCbs
      ? `
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sectionNum++)}. جدول ریز کارکرد و پیشرفت بسته‌های کاری ساختار شکست (به تفکیک بخش کلان و سرفصل)</div>
        ${
          data.priceLists.length > 0
            ? data.priceLists
                .map((pl) => {
                  let rowIdx = 0;
                  return `
                    <div class="pricelist-block">
                      <div class="pricelist-banner">
                        <span>بخش کلان: ${escapeHtml(pl.priceListTitle)}</span>
                        <span>تعداد ردیف: ${formatFaNumber(pl.rowCount)} | جمع کارکرد: ${formatFaCurrency(pl.coeffTotal)} ${escapeHtml(currency)}</span>
                      </div>
                      <table class="formal-table detail-table">
                        <thead>
                          <tr>
                            <th style="width: 4%;">ردیف</th>
                            <th style="width: 10%;">کد ساختار شکست</th>
                            <th style="text-align: right;">شرح بسته کاری / فعالیت و موقعیت اجرا</th>
                            <th style="width: 9%;">مبنا / واحد</th>
                            ${
                              showAuditCols
                                ? `
                                  <th style="width: 8%;">ادعای پیمانکار</th>
                                  <th style="width: 8%;">تأیید مشاور</th>
                                  <th style="width: 8%;">تصویب کارفرما</th>
                                `
                                : `<th style="width: 10%;">پیشرفت / مقدار نهایی</th>`
                            }
                            <th style="width: 11%;">ارزش واحد / درصد (${escapeHtml(currency)})</th>
                            <th style="width: 13%;">مبلغ کارکرد (${escapeHtml(currency)})</th>
                            <th style="width: 7%;">سهم از پیمان</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${pl.chapters
                            .map((ch) => {
                              const chSharePct =
                                contractBudgetSafe > 0
                                  ? (ch.coeffTotal / contractBudgetSafe) * 100
                                  : 0;
                              const chapterDivider = `
                                <tr class="chapter-divider-row">
                                  <td colspan="${cbsTotalCols}">
                                    <div class="chapter-divider-flex">
                                      <span>سرفصل: ${escapeHtml(ch.chapterTitle)} — ${formatFaNumber(ch.rows.length)} ردیف کارکرد</span>
                                      <span>جمع سرفصل: ${formatFaCurrency(ch.coeffTotal)} ${escapeHtml(currency)}</span>
                                    </div>
                                  </td>
                                </tr>
                              `;

                              const itemRows = ch.rows
                                .map((r) => {
                                  rowIdx += 1;
                                  const subNotes: string[] = [];
                                  if (r.row.locationNote) {
                                    subNotes.push(`موقعیت: ${escapeHtml(r.row.locationNote)}`);
                                  }
                                  if (r.row.wbsCode || r.row.wbsTitle) {
                                    subNotes.push(
                                      `ساختار کار: ${escapeHtml([r.row.wbsCode, r.row.wbsTitle].filter(Boolean).join(' - '))}`,
                                    );
                                  }
                                  if (r.isDeduction) {
                                    subNotes.push('ردیف کاهشی / اصلاحی');
                                  }

                                  return `
                                    <tr class="${r.isDeduction ? 'deduction-row' : ''}">
                                      <td class="num-cell">${formatFaNumber(rowIdx)}</td>
                                      <td class="num-cell mono-code" dir="ltr">${escapeHtml(r.code)}</td>
                                      <td class="desc-cell">
                                        <div>${escapeHtml(r.row.description)}</div>
                                        ${
                                          subNotes.length > 0
                                            ? `<div class="row-subnote">${subNotes.join(' | ')}</div>`
                                            : ''
                                        }
                                      </td>
                                      <td class="center-cell">${escapeHtml(r.basisLabel || '---')}</td>
                                      ${
                                        showAuditCols
                                          ? `
                                            <td class="num-cell">${escapeHtml(r.formattedContractorValue || '---')}</td>
                                            <td class="num-cell">${escapeHtml(r.formattedConsultantValue || '---')}</td>
                                            <td class="num-cell strong">${escapeHtml(r.formattedEmployerValue !== '---' ? r.formattedEmployerValue || '' : r.formattedFinalValue || '---')}</td>
                                          `
                                          : `<td class="num-cell strong">${escapeHtml(r.formattedFinalValue || formatFaNumber(r.finalQty))}</td>`
                                      }
                                      <td class="num-cell">${formatFaCurrency(r.unitPrice)}</td>
                                      <td class="num-cell strong">${formatFaCurrency(r.coeffAmount)}</td>
                                      <td class="num-cell">${contractBudgetSafe > 0 ? `${formatFaNumber(r.weightPercent, 3)}٪` : '---'}</td>
                                    </tr>
                                  `;
                                })
                                .join('');

                              const chapterSubtotal = `
                                <tr class="chapter-subtotal-row">
                                  <td colspan="${cbsColsBeforeAmount}" style="text-align: left;">جمع جزء سرفصل ${escapeHtml(ch.chapterTitle)}:</td>
                                  <td class="num-cell">${formatFaCurrency(ch.coeffTotal)}</td>
                                  <td class="num-cell">${contractBudgetSafe > 0 ? `${formatFaNumber(chSharePct, 2)}٪` : '---'}</td>
                                </tr>
                              `;

                              return chapterDivider + itemRows + chapterSubtotal;
                            })
                            .join('')}
                        </tbody>
                        <tfoot class="subtotal-footer">
                          <tr class="grand-row">
                            <td colspan="${cbsColsBeforeAmount}" style="text-align: left;">جمع کل بخش ${escapeHtml(pl.priceListTitle)}:</td>
                            <td class="num-cell">${formatFaCurrency(pl.coeffTotal)}</td>
                            <td class="num-cell">${contractBudgetSafe > 0 ? `${formatFaNumber((pl.coeffTotal / contractBudgetSafe) * 100, 2)}٪` : '---'}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  `;
                })
                .join('')
            : `<div class="empty-box">هیچ ردیف کارکردی برای این صورت‌جلسه ثبت نشده است.</div>`
        }

        <table class="formal-table final-grand-table" style="margin-top: 10px;">
          <tbody>
            <tr class="final-grand-row">
              <td style="width: 44%; font-weight: 800;">جمع کل نهایی کارکرد صورت‌جلسه شماره ${escapeHtml(minute.number || '---')} (${formatFaNumber(data.totalRowCount)} ردیف کارکرد):</td>
              <td style="width: 24%; text-align: center;">
                <span class="final-lbl">سهم وزنی از کل پیمان:</span>
                <strong class="num-inline">${contractBudgetSafe > 0 ? `${formatFaNumber(minuteContractSharePct, 3)}٪` : '---'}</strong>
              </td>
              <td style="width: 32%; text-align: center;">
                <span class="final-lbl">مبلغ نهایی کارکرد تأییدشده:</span>
                <strong class="num-inline">${formatFaCurrency(data.totalWithCoeff)} ${escapeHtml(currency)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    `
      : `
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sectionNum++)}. جدول تفصیلی ریز متره و محاسبات احجام عملیات (به تفکیک فهرست‌بها و فصل)</div>
        ${
          data.priceLists.length > 0
            ? data.priceLists
                .map((pl) => {
                  let rowIdx = 0;
                  return `
                    <div class="pricelist-block">
                      <div class="pricelist-banner">
                        <span>فهرست‌بها: ${escapeHtml(pl.priceListTitle)}</span>
                        <span>تعداد ردیف: ${formatFaNumber(pl.rowCount)} | جمع کارکرد: ${formatFaCurrency(pl.coeffTotal)} ${escapeHtml(currency)}</span>
                      </div>
                      <table class="formal-table detail-table">
                        <thead>
                          <tr>
                            <th style="width: 3.5%;">ردیف</th>
                            <th style="width: 8.5%;">کد ردیف</th>
                            <th style="width: 9%;">نوع</th>
                            <th style="text-align: right;">شرح عملیات، مشخصات و محل دقیق</th>
                            <th style="width: 5%;">واحد</th>
                            ${
                              showDims
                                ? `
                                  <th style="width: 4.5%;">تعداد</th>
                                  <th style="width: 4.5%;">طول</th>
                                  <th style="width: 4.5%;">عرض</th>
                                  <th style="width: 4.5%;">ارتفاع</th>
                                  <th style="width: 4.5%;">ضریب متره</th>
                                `
                                : ''
                            }
                            <th style="width: 7%;">مقدار نهایی</th>
                            ${showAuditCols ? `<th style="width: 8%;">مقدار پیمانکار</th>` : ''}
                            <th style="width: 8.5%;">بهای واحد (${escapeHtml(currency)})</th>
                            <th style="width: 9.5%;">مبلغ پایه / خام</th>
                            <th style="width: 5.5%;">ضریب موثر</th>
                            <th style="width: 10.5%;">مبلغ با ضرایب (${escapeHtml(currency)})</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${pl.chapters
                            .map((ch) => {
                              const chapterDivider = `
                                <tr class="chapter-divider-row">
                                  <td colspan="${totalTableCols}">
                                    <div class="chapter-divider-flex">
                                      <span>${escapeHtml(ch.chapterTitle)} — ${formatFaNumber(ch.rows.length)} ردیف</span>
                                      <span>ضریب فصل: ${formatFaNumber(ch.chapterCoeff, 3)}</span>
                                    </div>
                                  </td>
                                </tr>
                              `;

                              const itemRows = ch.rows
                                .map((r) => {
                                  rowIdx += 1;
                                  const typeTag = r.isDeduction
                                    ? `<span class="type-tag type-deduction">کسورات</span>`
                                    : `<span class="type-tag ${
                                        r.resolvedType === 'STARRED'
                                          ? 'type-starred'
                                          : r.resolvedType === 'INVOICE'
                                            ? 'type-invoice'
                                            : 'type-normal'
                                      }">${escapeHtml(r.resolvedTypeLabel)}</span>`;

                                  const subNotes: string[] = [];
                                  if (r.row.locationNote) {
                                    subNotes.push(`موقعیت: ${escapeHtml(r.row.locationNote)}`);
                                  }
                                  if (r.row.wbsCode || r.row.wbsTitle) {
                                    subNotes.push(
                                      `WBS: ${escapeHtml([r.row.wbsCode, r.row.wbsTitle].filter(Boolean).join(' - '))}`,
                                    );
                                  }
                                  if (r.row.independentCoefficient && r.row.independentCoefficient !== 1) {
                                    subNotes.push(
                                      `ضریب مستقل: ${formatFaNumber(r.row.independentCoefficient, 4)}`,
                                    );
                                  }

                                  const rowClass = r.isDeduction
                                    ? 'deduction-row'
                                    : r.resolvedType !== 'NORMAL'
                                      ? 'tinted-special-row'
                                      : '';

                                  return `
                                    <tr class="${rowClass}">
                                      <td class="num-cell">${formatFaNumber(rowIdx)}</td>
                                      <td class="num-cell mono-code" dir="ltr">${escapeHtml(r.code)}</td>
                                      <td class="center-cell">${typeTag}</td>
                                      <td class="desc-cell">
                                        <div>${escapeHtml(r.row.description)}</div>
                                        ${
                                          subNotes.length > 0
                                            ? `<div class="row-subnote">${subNotes.join(' | ')}</div>`
                                            : ''
                                        }
                                      </td>
                                      <td class="center-cell">${escapeHtml(r.row.unit || '---')}</td>
                                      ${
                                        showDims
                                          ? `
                                            <td class="num-cell">${formatFaNumber(r.count)}</td>
                                            <td class="num-cell">${formatFaNumber(r.length)}</td>
                                            <td class="num-cell">${formatFaNumber(r.width)}</td>
                                            <td class="num-cell">${formatFaNumber(r.height)}</td>
                                            <td class="num-cell">${formatFaNumber(r.metreMultiplier)}</td>
                                          `
                                          : ''
                                      }
                                      <td class="num-cell strong">${formatFaNumber(r.finalQty)}</td>
                                      ${
                                        showAuditCols
                                          ? `<td class="num-cell">${
                                              r.hasAuditAdjustment
                                                ? formatFaNumber(r.contractorQty)
                                                : '---'
                                            }</td>`
                                          : ''
                                      }
                                      <td class="num-cell">${formatFaCurrency(r.unitPrice)}</td>
                                      <td class="num-cell">${formatFaCurrency(r.rawAmount)}</td>
                                      <td class="num-cell">${formatFaNumber(r.effectiveMultiplier, 3)}</td>
                                      <td class="num-cell strong">${formatFaCurrency(r.coeffAmount)}</td>
                                    </tr>
                                  `;
                                })
                                .join('');

                              const chapterSubtotal = `
                                <tr class="chapter-subtotal-row">
                                  <td colspan="${colsBeforeRaw}" style="text-align: left;">جمع جزء ${escapeHtml(ch.chapterTitle)}:</td>
                                  <td class="num-cell">${formatFaCurrency(ch.rawTotal)}</td>
                                  <td class="num-cell">---</td>
                                  <td class="num-cell">${formatFaCurrency(ch.coeffTotal)}</td>
                                </tr>
                              `;

                              return chapterDivider + itemRows + chapterSubtotal;
                            })
                            .join('')}
                        </tbody>
                        <tfoot class="subtotal-footer">
                          <tr class="grand-row">
                            <td colspan="${colsBeforeRaw}" style="text-align: left;">جمع کل ${escapeHtml(pl.priceListTitle)}:</td>
                            <td class="num-cell">${formatFaCurrency(pl.rawTotal)}</td>
                            <td class="num-cell">${formatFaNumber(Math.abs(pl.rawTotal) > 0 ? pl.coeffTotal / pl.rawTotal : 1, 4)}</td>
                            <td class="num-cell">${formatFaCurrency(pl.coeffTotal)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  `;
                })
                .join('')
            : `<div class="empty-box">هیچ قلم ریزمتره‌ای برای این صورت‌جلسه ثبت نشده است.</div>`
        }

        <table class="formal-table final-grand-table" style="margin-top: 10px;">
          <tbody>
            <tr class="final-grand-row">
              <td style="width: 44%; font-weight: 800;">جمع کل نهایی صورت‌جلسه شماره ${escapeHtml(minute.number || '---')} (${formatFaNumber(data.totalRowCount)} ردیف):</td>
              <td style="width: 28%; text-align: center;">
                <span class="final-lbl">مبلغ پایه (خام):</span>
                <strong class="num-inline">${formatFaCurrency(data.totalRaw)} ${escapeHtml(currency)}</strong>
              </td>
              <td style="width: 28%; text-align: center;">
                <span class="final-lbl">مبلغ نهایی با ضرایب:</span>
                <strong class="num-inline">${formatFaCurrency(data.totalWithCoeff)} ${escapeHtml(currency)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    `
    : '';

  const innerSectionsHtml = `
    ${identityHtml}
    ${coeffHtml}
    ${financialHtml}
    ${detailsHtml}
  `;

  return assembleOfficialReportParts({
    project,
    reportTitle,
    subTitle,
    docCode,
    scopeText: scopeParts.join(' · '),
    orientation: config.orientation,
    innerSectionsHtml,
    signatories: data.signatories,
  });
};

export interface ComputeMinutesSummaryParams {
  minutes: ProjectMinute[];
  metres: MetreRow[];
  statements: Statement[];
  project: Project | undefined;
  selectedProjectId: string;
  config: MinutesSummaryReportConfig;
  cbsNodes?: any[];
  checkItemVisibility: (item: any, type: 'minute' | 'statement' | 'metre' | 'estimate') => boolean;
  getRowEffectivePrice: (row: any) => number;
  getMultipliers: MultiplierResolver;
  extractChapterFromRowCode: (itemCode?: string) => string;
  activeFilters?: {
    minStatusFilter?: string;
    minChapterFilter?: string;
    minLocationFilter?: string;
    searchTerm?: string;
  };
}

export const computeMinutesSummaryReportData = ({
  minutes,
  metres,
  statements,
  project,
  selectedProjectId,
  config,
  cbsNodes,
  checkItemVisibility,
  getRowEffectivePrice,
  getMultipliers,
  extractChapterFromRowCode,
  activeFilters,
}: ComputeMinutesSummaryParams): MinutesSummaryComputedData => {
  const isCbs = isBreakdownContractProject(project);
  const cbsResolver = isCbs
    ? buildBreakdownHierarchyResolver(project, selectedProjectId, cbsNodes)
    : null;
  const activeStatements = statements.filter(
    (s) => s.projectId === selectedProjectId && !(s as any).isArchived,
  );
  const minuteToStatementsMap = new Map<string, Statement[]>();
  activeStatements.forEach((stmt) => {
    (stmt.selectedMinuteIds || []).forEach((mId) => {
      const list = minuteToStatementsMap.get(mId) || [];
      list.push(stmt);
      minuteToStatementsMap.set(mId, list);
    });
  });

  const filteredMinutes = minutes.filter((minRow) => {
    if (minRow.projectId !== selectedProjectId) return false;
    if ((minRow as any).isArchived) return false;
    if (!checkItemVisibility(minRow, 'minute')) return false;

    const bucket = getMinuteWorkflowBucket(minRow);
    if (config.workflowFilter === 'APPROVED_ONLY' && bucket !== 'APPROVED') return false;
    if (
      config.workflowFilter === 'IN_REVIEW_AND_APPROVED' &&
      bucket !== 'APPROVED' &&
      bucket !== 'IN_REVIEW'
    ) {
      return false;
    }

    const minMetres = metres.filter(
      (m) =>
        m.minuteId === minRow.id &&
        m.projectId === selectedProjectId &&
        !(m as any).isArchived,
    );
    const linkedStmts = minuteToStatementsMap.get(minRow.id) || [];
    const isBilled = linkedStmts.length > 0;

    if (config.billingFilter === 'BILLED' && !isBilled) return false;
    if (config.billingFilter === 'UNBILLED' && (isBilled || minMetres.length === 0)) {
      return false;
    }

    if (config.scopeMode === 'ACTIVE_FILTERS' && activeFilters) {
      if (activeFilters.minStatusFilter === 'BILLED' && !isBilled) return false;
      if (
        activeFilters.minStatusFilter === 'UNBILLED' &&
        (isBilled || minMetres.length === 0)
      ) {
        return false;
      }
      if (activeFilters.minStatusFilter === 'EMPTY_METRE' && minMetres.length > 0) {
        return false;
      }

      if (activeFilters.minChapterFilter && activeFilters.minChapterFilter !== 'ALL') {
        const hasCh = minMetres.some(
          (m) =>
            (extractChapterFromRowCode(m.itemCode) || '00') ===
            activeFilters.minChapterFilter,
        );
        if (!hasCh) return false;
      }

      if (activeFilters.minLocationFilter && activeFilters.minLocationFilter !== 'ALL') {
        const loc = String(minRow.location || '').trim() || 'نامشخص';
        if (loc !== activeFilters.minLocationFilter) return false;
      }

      if (activeFilters.searchTerm && activeFilters.searchTerm.trim() !== '') {
        const term = activeFilters.searchTerm.trim().toLowerCase();
        if (!JSON.stringify(minRow).toLowerCase().includes(term)) return false;
      }
    }

    return true;
  });

  const sortedMinutes = [...filteredMinutes].sort((a, b) =>
    String(a.number || '').localeCompare(String(b.number || ''), undefined, {
      numeric: true,
    }),
  );

  let totalRaw = 0;
  let totalWithCoeff = 0;
  let totalContractorWithCoeff = 0;
  let totalMetreRows = 0;
  let auditedCount = 0;
  let billedCount = 0;
  let billedCoeff = 0;
  let unbilledCount = 0;
  let unbilledCoeff = 0;
  let emptyMetreCount = 0;

  const byWorkflow = {
    APPROVED: { count: 0, raw: 0, coeff: 0 },
    IN_REVIEW: { count: 0, raw: 0, coeff: 0 },
    DRAFT: { count: 0, raw: 0, coeff: 0 },
    REJECTED: { count: 0, raw: 0, coeff: 0 },
  };

  const chapterMap = new Map<
    string,
    {
      chapterCode: string;
      chapterTitle: string;
      minuteCount: number;
      rowCount: number;
      rawTotal: number;
      coeffTotal: number;
    }
  >();

  const locationMap = new Map<
    string,
    {
      location: string;
      minuteCount: number;
      rowCount: number;
      rawTotal: number;
      coeffTotal: number;
    }
  >();

  const rows: MinutesSummaryRow[] = [];

  sortedMinutes.forEach((minRow) => {
    const minMetres = metres.filter(
      (m) =>
        m.minuteId === minRow.id &&
        m.projectId === selectedProjectId &&
        !(m as any).isArchived,
    );
    const linkedStmts = minuteToStatementsMap.get(minRow.id) || [];
    const linkedStatementNumbers = linkedStmts.map((s) => s.number);

    let minRaw = 0;
    let minCoeff = 0;
    let minContractorCoeff = 0;
    let minHasAudit = false;
    const minChaptersSet = new Set<string>();

    minMetres.forEach((m) => {
      const up = Number(getRowEffectivePrice(m)) || 0;
      const mult = isCbs
        ? 1
        : getMultipliers(m.itemCode, m.itemType, m.independentCoefficient).total;
      const qty = Number(m.partialTotal) || 0;
      const cQty = m.contractorTotal !== undefined ? Number(m.contractorTotal) : qty;
      if (m.consultantTotal !== undefined || m.employerTotal !== undefined) {
        minHasAudit = true;
      }
      const lineRaw = qty * up;
      const lineCoeff = lineRaw * mult;
      const cLineCoeff = cQty * up * mult;

      minRaw += lineRaw;
      minCoeff += lineCoeff;
      minContractorCoeff += cLineCoeff;

      const hInfo =
        isCbs && cbsResolver
          ? cbsResolver.resolveItem(m.itemCode, m.description, m.wbsTitle)
          : undefined;
      const ch =
        isCbs && hInfo ? hInfo.headingCode : extractChapterFromRowCode(m.itemCode) || '00';
      const chTitle =
        isCbs && hInfo
          ? hInfo.headingTitle.includes(hInfo.headingCode)
            ? hInfo.headingTitle
            : `${hInfo.headingCode} — ${hInfo.headingTitle}`
          : ch === '00'
            ? 'اقلام عمومی / بدون فصل'
            : `فصل ${ch}`;
      minChaptersSet.add(ch);
      const chEntry = chapterMap.get(ch) || {
        chapterCode: ch,
        chapterTitle: chTitle,
        minuteCount: 0,
        rowCount: 0,
        rawTotal: 0,
        coeffTotal: 0,
      };
      chEntry.rowCount += 1;
      chEntry.rawTotal += lineRaw;
      chEntry.coeffTotal += lineCoeff;
      chapterMap.set(ch, chEntry);
    });

    minChaptersSet.forEach((ch) => {
      const chEntry = chapterMap.get(ch);
      if (chEntry) chEntry.minuteCount += 1;
    });

    const locKey = String(minRow.location || '').trim() || 'ثبت‌نشده';
    const locEntry = locationMap.get(locKey) || {
      location: locKey,
      minuteCount: 0,
      rowCount: 0,
      rawTotal: 0,
      coeffTotal: 0,
    };
    locEntry.minuteCount += 1;
    locEntry.rowCount += minMetres.length;
    locEntry.rawTotal += minRaw;
    locEntry.coeffTotal += minCoeff;
    locationMap.set(locKey, locEntry);

    const wfBucket = getMinuteWorkflowBucket(minRow);
    byWorkflow[wfBucket].count += 1;
    byWorkflow[wfBucket].raw += minRaw;
    byWorkflow[wfBucket].coeff += minCoeff;

    totalRaw += minRaw;
    totalWithCoeff += minCoeff;
    totalContractorWithCoeff += minContractorCoeff;
    totalMetreRows += minMetres.length;
    if (minHasAudit) auditedCount += 1;

    let billingStatusLabel = isCbs ? 'فاقد ردیف کارکرد' : 'فاقد ریزمتره';
    if (minMetres.length === 0) {
      emptyMetreCount += 1;
    } else if (linkedStatementNumbers.length > 0) {
      billedCount += 1;
      billedCoeff += minCoeff;
      billingStatusLabel = `منظور در ص.و ${linkedStatementNumbers.join('، ')}`;
    } else {
      unbilledCount += 1;
      unbilledCoeff += minCoeff;
      billingStatusLabel = 'آماده صورت‌وضعیت';
    }

    const auditDiff = minCoeff - minContractorCoeff;
    const avgMult = Math.abs(minRaw) > 0 ? minCoeff / minRaw : 1;

    rows.push({
      minute: minRow,
      categoryLabel:
        MINUTE_CATEGORY_LABELS[minRow.minuteCategory || 'WORK_VOLUME'] ||
        (isCbs ? 'گواهی پیشرفت و کارکرد' : 'احجام عملیات'),
      disciplineLabel:
        MINUTE_DISCIPLINE_LABELS[minRow.discipline || 'ALL'] ||
        minRow.disciplineTitle ||
        'عمومی',
      workflowLabel: WorkflowService.getStatusLabel(minRow as any) || 'ثبت‌شده',
      workflowBucket: wfBucket,
      billingStatusLabel,
      linkedStatementNumbers,
      chaptersText:
        minChaptersSet.size > 0
          ? Array.from(minChaptersSet)
              .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
              .map((c) => (isCbs ? c : `ف${c}`))
              .join('، ')
          : '---',
      rowCount: minMetres.length,
      rawTotal: minRaw,
      coeffTotal: minCoeff,
      contractorCoeffTotal: minContractorCoeff,
      auditDiff,
      hasAudit: minHasAudit,
      avgMultiplier: avgMult,
    });
  });

  const denomForShare = Math.abs(totalWithCoeff) > 0 ? Math.abs(totalWithCoeff) : 1;

  const chapterBreakdown = Array.from(chapterMap.values())
    .sort((a, b) => a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true }))
    .map((ch) => ({
      ...ch,
      sharePercent: (ch.coeffTotal / denomForShare) * 100,
    }));

  const locationBreakdown = Array.from(locationMap.values())
    .sort((a, b) => b.coeffTotal - a.coeffTotal)
    .map((loc) => ({
      ...loc,
      sharePercent: (loc.coeffTotal / denomForShare) * 100,
    }));

  const avgMultiplier = Math.abs(totalRaw) > 0 ? totalWithCoeff / totalRaw : 1;
  const totalAuditDiff = totalWithCoeff - totalContractorWithCoeff;

  const signatories = resolveAggregatedSignatories(
    sortedMinutes,
    project,
    config.includeDigitalSignatures,
  );

  return {
    isCbs,
    rows,
    totalCount: rows.length,
    totalMetreRows,
    totalRaw,
    totalWithCoeff,
    totalContractorWithCoeff,
    totalAuditDiff,
    auditedCount,
    avgMultiplier,
    billedCount,
    billedCoeff,
    unbilledCount,
    unbilledCoeff,
    emptyMetreCount,
    byWorkflow,
    chapterBreakdown,
    locationBreakdown,
    signatories,
  };
};

export const buildOfficialMinutesSummaryReportParts = (
  project: Project | undefined,
  data: MinutesSummaryComputedData,
  config: MinutesSummaryReportConfig,
): OfficialEstimateReportParts => {
  const isCbs = data.isCbs || isBreakdownContractProject(project);
  const currency = project?.currency || 'ریال';
  const contractNo = project?.contractNumber || '---';
  const docCode = `PMIS-MINSUM-${(contractNo !== '---' ? contractNo : project?.id || '001').replace(/\s+/g, '-')}`;
  const isFull = config.mode === 'FULL';
  const contractBudgetSafe = Number(project?.initialBudget || 0);
  const totalContractSharePct =
    contractBudgetSafe > 0 ? (data.totalWithCoeff / contractBudgetSafe) * 100 : 0;

  const reportTitle = isCbs
    ? isFull
      ? 'گزارش جامع وضعیت و فهرست صورت‌جلسات ساختار شکست پیمان'
      : 'خلاصه مدیریتی و تراز سرفصل‌های صورت‌جلسات ساختار شکست'
    : isFull
      ? 'گزارش جامع وضعیت و فهرست صورت‌جلسات کارگاهی پیمان'
      : 'خلاصه مدیریتی و تراز کنترلی صورت‌جلسات کارگاهی';
  const subTitle = isCbs
    ? `گزارش کنترلی دفتر فنی (${getBreakdownContractTypeLabel(project)}) — تراز صورت‌جلسات قطعی، در جریان، صورت‌وضعیت‌شده و سرفصل‌های ساختار شکست`
    : 'گزارش کنترلی دفتر فنی — تراز صورت‌جلسات قطعی، در جریان، صورت‌وضعیت‌شده و فصول فهرست‌بها';

  const scopeParts: string[] = [];
  scopeParts.push(
    config.scopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
      ? config.activeFiltersSummary
      : 'کل صورت‌جلسات مجاز پروژه',
  );
  if (config.workflowFilter === 'APPROVED_ONLY') scopeParts.push('فقط تایید نهایی');
  else if (config.workflowFilter === 'IN_REVIEW_AND_APPROVED') scopeParts.push('قطعی و در جریان');
  if (config.billingFilter === 'BILLED') scopeParts.push('منظور شده در صورت‌وضعیت');
  else if (config.billingFilter === 'UNBILLED') scopeParts.push('آماده صورت‌وضعیت');

  let sectionNum = 1;

  // 1. Executive KPI & Workflow/Billing Breakdown
  const overviewHtml = isCbs
    ? `
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sectionNum++)}. تراز کل مالی، وضعیت منظور شدن در صورت‌وضعیت و وضعیت تایید صورت‌جلسات</div>
      <table class="formal-table summary-kpi-table">
        <thead>
          <tr>
            <th>تعداد صورت‌جلسات</th>
            <th>تعداد کل ردیف کارکرد</th>
            <th>جمع کل کارکرد (${escapeHtml(currency)})</th>
            <th>سهم وزنی از کل پیمان</th>
            <th>منظور در صورت‌وضعیت (${formatFaNumber(data.billedCount)} ص.ج)</th>
            <th>آماده صورت‌وضعیت (${formatFaNumber(data.unbilledCount)} ص.ج)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell strong">${formatFaNumber(data.totalCount)}</td>
            <td class="num-cell strong">${formatFaNumber(data.totalMetreRows)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.totalWithCoeff)}</td>
            <td class="num-cell strong">${contractBudgetSafe > 0 ? `${formatFaNumber(totalContractSharePct, 2)}٪` : '---'}</td>
            <td class="num-cell strong">${formatFaCurrency(data.billedCoeff)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.unbilledCoeff)}</td>
          </tr>
        </tbody>
      </table>

      <table class="formal-table compact-table" style="margin-top: 6px;">
        <thead>
          <tr>
            <th style="width: 44%; text-align: right;">وضعیت در گردش‌کار و تایید سازمانی</th>
            <th style="width: 16%;">تعداد صورت‌جلسه</th>
            <th style="width: 28%;">مبلغ کارکرد (${escapeHtml(currency)})</th>
            <th style="width: 12%;">سهم ریالی</th>
          </tr>
        </thead>
        <tbody>
          ${[
            { label: 'تایید نهایی و ابلاغ‌شده (قطعی)', item: data.byWorkflow.APPROVED },
            { label: 'در جریان بررسی و تایید بین کارفرما / مشاور', item: data.byWorkflow.IN_REVIEW },
            { label: 'پیش‌نویس داخلی در دست تنظیم', item: data.byWorkflow.DRAFT },
            { label: 'نیازمند اصلاح / عودت‌داده‌شده', item: data.byWorkflow.REJECTED },
          ]
            .map((row) => {
              const share =
                Math.abs(data.totalWithCoeff) > 0
                  ? (row.item.coeff / Math.abs(data.totalWithCoeff)) * 100
                  : 0;
              return `
                <tr>
                  <td style="text-align: right; font-weight: 700;">${row.label}</td>
                  <td class="num-cell">${formatFaNumber(row.item.count)}</td>
                  <td class="num-cell strong">${formatFaCurrency(row.item.coeff)}</td>
                  <td class="num-cell">${formatFaNumber(share, 1)}٪</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
        <tfoot class="subtotal-footer">
          <tr class="grand-row">
            <td style="text-align: right;">جمع کل صورت‌جلسات گزارش</td>
            <td class="num-cell">${formatFaNumber(data.totalCount)}</td>
            <td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>
            <td class="num-cell">۱۰۰٫۰٪</td>
          </tr>
        </tfoot>
      </table>
    </section>
  `
    : `
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sectionNum++)}. تراز کل مالی، وضعیت منظور شدن در صورت‌وضعیت و وضعیت تایید صورت‌جلسات</div>
      <table class="formal-table summary-kpi-table">
        <thead>
          <tr>
            <th>تعداد صورت‌جلسات</th>
            <th>تعداد کل ردیف ریزمتره</th>
            <th>جمع پایه / خام (${escapeHtml(currency)})</th>
            <th>ضریب موثر میانگین</th>
            <th>جمع کل با ضرایب (${escapeHtml(currency)})</th>
            <th>منظور در صورت‌وضعیت (${formatFaNumber(data.billedCount)} ص.ج)</th>
            <th>آماده صورت‌وضعیت (${formatFaNumber(data.unbilledCount)} ص.ج)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell strong">${formatFaNumber(data.totalCount)}</td>
            <td class="num-cell strong">${formatFaNumber(data.totalMetreRows)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.totalRaw)}</td>
            <td class="num-cell">${formatFaNumber(data.avgMultiplier, 4)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.totalWithCoeff)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.billedCoeff)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.unbilledCoeff)}</td>
          </tr>
        </tbody>
      </table>

      <table class="formal-table compact-table" style="margin-top: 6px;">
        <thead>
          <tr>
            <th style="width: 34%; text-align: right;">وضعیت در گردش‌کار و تایید سازمانی</th>
            <th style="width: 14%;">تعداد صورت‌جلسه</th>
            <th style="width: 22%;">جمع پایه / خام (${escapeHtml(currency)})</th>
            <th style="width: 22%;">جمع با ضرایب (${escapeHtml(currency)})</th>
            <th style="width: 8%;">سهم ریالی</th>
          </tr>
        </thead>
        <tbody>
          ${[
            { label: 'تایید نهایی و ابلاغ‌شده (قطعی)', item: data.byWorkflow.APPROVED },
            { label: 'در جریان بررسی و تایید بین کارفرما / مشاور', item: data.byWorkflow.IN_REVIEW },
            { label: 'پیش‌نویس داخلی در دست تنظیم', item: data.byWorkflow.DRAFT },
            { label: 'نیازمند اصلاح / عودت‌داده‌شده', item: data.byWorkflow.REJECTED },
          ]
            .map((row) => {
              const share =
                Math.abs(data.totalWithCoeff) > 0
                  ? (row.item.coeff / Math.abs(data.totalWithCoeff)) * 100
                  : 0;
              return `
                <tr>
                  <td style="text-align: right; font-weight: 700;">${row.label}</td>
                  <td class="num-cell">${formatFaNumber(row.item.count)}</td>
                  <td class="num-cell">${formatFaCurrency(row.item.raw)}</td>
                  <td class="num-cell strong">${formatFaCurrency(row.item.coeff)}</td>
                  <td class="num-cell">${formatFaNumber(share, 1)}٪</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
        <tfoot class="subtotal-footer">
          <tr class="grand-row">
            <td style="text-align: right;">جمع کل صورت‌جلسات گزارش</td>
            <td class="num-cell">${formatFaNumber(data.totalCount)}</td>
            <td class="num-cell">${formatFaCurrency(data.totalRaw)}</td>
            <td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>
            <td class="num-cell">۱۰۰٫۰٪</td>
          </tr>
        </tfoot>
      </table>
    </section>
  `;

  // 2. Chapters/Headings & Locations Breakdown
  const breakdownHtml = config.includeChapterBreakdown
    ? `
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sectionNum++)}. ${
          isCbs
            ? 'خلاصه عملکرد صورت‌جلسات به تفکیک سرفصل‌های ساختار شکست و جبهه‌های کاری'
            : 'خلاصه عملکرد صورت‌جلسات به تفکیک فصول فهرست‌بها و جبهه‌های کاری'
        }</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 4px;">
          <table class="formal-table compact-table">
            <thead>
              <tr>
                <th style="text-align: right;">${isCbs ? 'سرفصل ساختار شکست' : 'فصل فهرست‌بها'}</th>
                <th style="width: 15%;">ص.ج</th>
                <th style="width: 15%;">ردیف</th>
                <th style="width: 32%;">${isCbs ? `مبلغ کارکرد (${escapeHtml(currency)})` : `مبلغ با ضرایب (${escapeHtml(currency)})`}</th>
                <th style="width: 14%;">سهم</th>
              </tr>
            </thead>
            <tbody>
              ${
                data.chapterBreakdown.length > 0
                  ? data.chapterBreakdown
                      .map(
                        (ch) => `
                    <tr>
                      <td style="text-align: right; font-weight: 700;">${escapeHtml(ch.chapterTitle)}</td>
                      <td class="num-cell">${formatFaNumber(ch.minuteCount)}</td>
                      <td class="num-cell">${formatFaNumber(ch.rowCount)}</td>
                      <td class="num-cell strong">${formatFaCurrency(ch.coeffTotal)}</td>
                      <td class="num-cell">${formatFaNumber(ch.sharePercent, 1)}٪</td>
                    </tr>
                  `,
                      )
                      .join('')
                  : `<tr><td colspan="5" class="empty-cell">${isCbs ? 'اطلاعات سرفصلی ثبت نشده است' : 'اطلاعات فصلی ثبت نشده است'}</td></tr>`
              }
            </tbody>
          </table>

          <table class="formal-table compact-table">
            <thead>
              <tr>
                <th style="text-align: right;">جبهه کاری / موقعیت اجرا</th>
                <th style="width: 15%;">ص.ج</th>
                <th style="width: 15%;">ردیف</th>
                <th style="width: 32%;">${isCbs ? `مبلغ کارکرد (${escapeHtml(currency)})` : `مبلغ با ضرایب (${escapeHtml(currency)})`}</th>
                <th style="width: 14%;">سهم</th>
              </tr>
            </thead>
            <tbody>
              ${
                data.locationBreakdown.length > 0
                  ? data.locationBreakdown
                      .map(
                        (loc) => `
                    <tr>
                      <td style="text-align: right; font-weight: 700;">${escapeHtml(loc.location)}</td>
                      <td class="num-cell">${formatFaNumber(loc.minuteCount)}</td>
                      <td class="num-cell">${formatFaNumber(loc.rowCount)}</td>
                      <td class="num-cell strong">${formatFaCurrency(loc.coeffTotal)}</td>
                      <td class="num-cell">${formatFaNumber(loc.sharePercent, 1)}٪</td>
                    </tr>
                  `,
                      )
                      .join('')
                  : `<tr><td colspan="5" class="empty-cell">موقعیتی ثبت نشده است</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </section>
    `
    : '';

  // 3. Detailed List of Minutes
  const showAudit = config.includeAuditColumns && data.auditedCount > 0;
  const detailsHtml = isFull
    ? `
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sectionNum++)}. ${
          isCbs
            ? 'فهرست جامع صورت‌جلسات ساختار شکست پیمان'
            : 'فهرست جامع صورت‌جلسات کارگاهی پیمان'
        }</div>
        ${
          data.rows.length > 0
            ? `
              <table class="formal-table detail-table">
                <thead>
                  <tr>
                    <th style="width: 4%;">ردیف</th>
                    <th style="width: 8%;">شماره</th>
                    <th style="width: 8%;">تاریخ</th>
                    <th style="width: 11%;">نوع / رشته</th>
                    <th style="text-align: right;">${
                      isCbs
                        ? 'شرح مصوبه، محل اجرا و سرفصل‌های درگیر'
                        : 'شرح مصوبه، محل اجرا و فصول درگیر'
                    }</th>
                    <th style="width: 6%;">${isCbs ? 'ردیف کارکرد' : 'ریزمتره'}</th>
                    <th style="width: 10.5%;">وضعیت تایید</th>
                    <th style="width: 11.5%;">وضعیت صورت‌وضعیت</th>
                    ${
                      isCbs
                        ? `<th style="width: 13%;">مبلغ کارکرد (${escapeHtml(currency)})</th>`
                        : `
                          <th style="width: 10.5%;">مبلغ خام (${escapeHtml(currency)})</th>
                          <th style="width: 11.5%;">مبلغ با ضرایب (${escapeHtml(currency)})</th>
                        `
                    }
                    ${
                      showAudit
                        ? `
                          <th style="width: 10%;">ادعای پیمانکار</th>
                          <th style="width: 9%;">اختلاف رسیدگی</th>
                        `
                        : ''
                    }
                  </tr>
                </thead>
                <tbody>
                  ${data.rows
                    .map((r, idx) => {
                      const subNotes: string[] = [];
                      if (r.minute.location) {
                        subNotes.push(`موقعیت: ${escapeHtml(r.minute.location)}`);
                      }
                      if (r.chaptersText !== '---') {
                        subNotes.push(
                          `${isCbs ? 'سرفصل‌ها' : 'فصول'}: ${escapeHtml(r.chaptersText)}`,
                        );
                      }
                      return `
                        <tr>
                          <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                          <td class="num-cell strong">${escapeHtml(r.minute.number)}</td>
                          <td class="num-cell">${escapeHtml(r.minute.date)}</td>
                          <td class="center-cell status-text">
                            <div>${escapeHtml(r.categoryLabel)}</div>
                            <div style="color:#475569;font-size:6.8pt;">${escapeHtml(r.disciplineLabel)}</div>
                          </td>
                          <td class="desc-cell">
                            <div>${escapeHtml(r.minute.description)}</div>
                            ${
                              subNotes.length > 0
                                ? `<div class="row-subnote">${subNotes.join(' | ')}</div>`
                                : ''
                            }
                          </td>
                          <td class="num-cell">${formatFaNumber(r.rowCount)}</td>
                          <td class="center-cell status-text">${escapeHtml(r.workflowLabel)}</td>
                          <td class="center-cell status-text">${escapeHtml(r.billingStatusLabel)}</td>
                          ${
                            isCbs
                              ? `<td class="num-cell strong">${formatFaCurrency(r.coeffTotal)}</td>`
                              : `
                                <td class="num-cell">${formatFaCurrency(r.rawTotal)}</td>
                                <td class="num-cell strong">${formatFaCurrency(r.coeffTotal)}</td>
                              `
                          }
                          ${
                            showAudit
                              ? `
                                <td class="num-cell">${r.hasAudit ? formatFaCurrency(r.contractorCoeffTotal) : '---'}</td>
                                <td class="num-cell strong" dir="ltr">${r.hasAudit ? `${r.auditDiff > 0 ? '+' : ''}${formatFaCurrency(r.auditDiff)}` : '---'}</td>
                              `
                              : ''
                          }
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
                <tfoot class="subtotal-footer">
                  <tr class="grand-row">
                    <td colspan="5" style="text-align: left;">جمع کل صورت‌جلسات فهرست‌شده (${formatFaNumber(data.totalCount)} مورد):</td>
                    <td class="num-cell">${formatFaNumber(data.totalMetreRows)}</td>
                    <td colspan="2" class="center-cell">---</td>
                    ${
                      isCbs
                        ? `<td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>`
                        : `
                          <td class="num-cell">${formatFaCurrency(data.totalRaw)}</td>
                          <td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>
                        `
                    }
                    ${
                      showAudit
                        ? `
                          <td class="num-cell">${formatFaCurrency(data.totalContractorWithCoeff)}</td>
                          <td class="num-cell" dir="ltr">${data.totalAuditDiff > 0 ? '+' : ''}${formatFaCurrency(data.totalAuditDiff)}</td>
                        `
                        : ''
                    }
                  </tr>
                </tfoot>
              </table>
            `
            : `<div class="empty-box">هیچ صورت‌جلسه‌ای با فیلترهای انتخاب‌شده یافت نشد.</div>`
        }
      </section>
    `
    : '';

  const innerSectionsHtml = `
    ${overviewHtml}
    ${breakdownHtml}
    ${detailsHtml}
  `;

  return assembleOfficialReportParts({
    project,
    reportTitle,
    subTitle,
    docCode,
    scopeText: scopeParts.join(' · '),
    orientation: config.orientation,
    innerSectionsHtml,
    signatories: data.signatories,
  });
};

const escapeCsvCell = (val: unknown): string => {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const downloadCsv = (filename: string, lines: string[]) => {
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

export const exportSingleMinuteCsv = (
  project: Project | undefined,
  data: SingleMinuteComputedData,
): void => {
  const safeProj = (project?.title || 'project').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  const safeMin = String(data.minute.number || 'minute').replace(/[^\w\u0600-\u06FF-]+/g, '_');

  if (data.isCbs || isBreakdownContractProject(project)) {
    const headers = [
      'ردیف',
      'بخش کلان ساختار شکست',
      'سرفصل ساختار شکست',
      'کد ساختار شکست',
      'شرح بسته کاری / فعالیت',
      'موقعیت اجرا',
      'مبنای محاسبه',
      'ادعای پیمانکار',
      'تأیید مشاور',
      'تصویب کارفرما',
      'پیشرفت / مقدار نهایی',
      'ارزش واحد / درصد (ریال)',
      'مبلغ کارکرد (ریال)',
      'سهم وزنی از پیمان (٪)',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    data.rows.forEach((r, idx) => {
      lines.push(
        [
          idx + 1,
          r.priceListTitle,
          r.chapterCode,
          r.code,
          r.row.description,
          r.row.locationNote || '',
          r.basisLabel || (r.isPercentBasis ? 'درصد وزنی' : r.row.unit || '-'),
          r.contractorQty,
          r.row.consultantTotal !== undefined ? r.consultantQty : '',
          r.row.employerTotal !== undefined ? r.employerQty : '',
          r.finalQty,
          Math.round(r.unitPrice),
          Math.round(r.coeffAmount),
          r.weightPercent.toFixed(3),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
    lines.push(
      [
        '',
        `جمع کل صورت‌جلسه شماره ${data.minute.number}`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        Math.round(data.totalWithCoeff),
        '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    downloadCsv(`CBS_Minute_${safeMin}_${safeProj}.csv`, lines);
    return;
  }

  const headers = [
    'ردیف',
    'فهرست بها',
    'فصل',
    'کد ردیف',
    'نوع آیتم',
    'کسورات',
    'شرح عملیات',
    'موقعیت',
    'واحد',
    'تعداد',
    'طول',
    'عرض',
    'ارتفاع',
    'ضریب متره',
    'مقدار نهایی',
    'مقدار پیمانکار',
    'بهای واحد (ریال)',
    'مبلغ خام (ریال)',
    'ضریب موثر',
    'مبلغ با ضرایب (ریال)',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  data.rows.forEach((r, idx) => {
    lines.push(
      [
        idx + 1,
        r.priceListTitle,
        r.chapterCode,
        r.code,
        r.resolvedTypeLabel,
        r.isDeduction ? 'بله' : 'خیر',
        r.row.description,
        r.row.locationNote || '',
        r.row.unit || '-',
        r.count,
        r.length,
        r.width,
        r.height,
        r.metreMultiplier,
        r.finalQty,
        r.contractorQty,
        Math.round(r.unitPrice),
        Math.round(r.rawAmount),
        r.effectiveMultiplier.toFixed(4),
        Math.round(r.coeffAmount),
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  });

  lines.push(
    [
      '',
      `جمع کل صورت‌جلسه شماره ${data.minute.number}`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      Math.round(data.totalRaw),
      data.avgMultiplier.toFixed(4),
      Math.round(data.totalWithCoeff),
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  downloadCsv(`Minute_${safeMin}_${safeProj}.csv`, lines);
};

export const exportMinutesSummaryCsv = (
  project: Project | undefined,
  data: MinutesSummaryComputedData,
): void => {
  const safeProj = (project?.title || 'project').replace(/[^\w\u0600-\u06FF-]+/g, '_');

  if (data.isCbs || isBreakdownContractProject(project)) {
    const headers = [
      'ردیف',
      'شماره صورت‌جلسه',
      'تاریخ',
      'نوع صورت‌جلسه',
      'رشته',
      'محل اجرا',
      'شرح مصوبه',
      'سرفصل‌های درگیر',
      'تعداد ردیف کارکرد',
      'وضعیت تایید',
      'وضعیت صورت‌وضعیت',
      'مبلغ کارکرد (ریال)',
      'مبلغ ادعایی پیمانکار (ریال)',
      'اختلاف رسیدگی (ریال)',
    ];

    const lines = [headers.map(escapeCsvCell).join(',')];

    data.rows.forEach((r, idx) => {
      lines.push(
        [
          idx + 1,
          r.minute.number,
          r.minute.date,
          r.categoryLabel,
          r.disciplineLabel,
          r.minute.location || '',
          r.minute.description,
          r.chaptersText,
          r.rowCount,
          r.workflowLabel,
          r.billingStatusLabel,
          Math.round(r.coeffTotal),
          r.hasAudit ? Math.round(r.contractorCoeffTotal) : Math.round(r.coeffTotal),
          r.hasAudit ? Math.round(r.auditDiff) : 0,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });

    lines.push(
      [
        '',
        'جمع کل صورت‌جلسات',
        '',
        '',
        '',
        '',
        '',
        '',
        data.totalMetreRows,
        '',
        '',
        Math.round(data.totalWithCoeff),
        Math.round(data.totalContractorWithCoeff),
        Math.round(data.totalAuditDiff),
      ]
        .map(escapeCsvCell)
        .join(','),
    );

    downloadCsv(`CBS_Minutes_Summary_${safeProj}.csv`, lines);
    return;
  }

  const headers = [
    'ردیف',
    'شماره صورت‌جلسه',
    'تاریخ',
    'نوع کارگاهی',
    'رشته',
    'محل اجرا',
    'شرح مصوبه',
    'فصول درگیر',
    'تعداد ردیف ریزمتره',
    'وضعیت تایید',
    'وضعیت صورت‌وضعیت',
    'مبلغ پایه / خام (ریال)',
    'ضریب موثر',
    'مبلغ با ضرایب (ریال)',
    'مبلغ پیشنهادی پیمانکار (ریال)',
    'اختلاف حسابرسی (ریال)',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  data.rows.forEach((r, idx) => {
    lines.push(
      [
        idx + 1,
        r.minute.number,
        r.minute.date,
        r.categoryLabel,
        r.disciplineLabel,
        r.minute.location || '',
        r.minute.description,
        r.chaptersText,
        r.rowCount,
        r.workflowLabel,
        r.billingStatusLabel,
        Math.round(r.rawTotal),
        r.avgMultiplier.toFixed(4),
        Math.round(r.coeffTotal),
        r.hasAudit ? Math.round(r.contractorCoeffTotal) : Math.round(r.coeffTotal),
        r.hasAudit ? Math.round(r.auditDiff) : 0,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  });

  lines.push(
    [
      '',
      'جمع کل صورت‌جلسات',
      '',
      '',
      '',
      '',
      '',
      '',
      data.totalMetreRows,
      '',
      '',
      Math.round(data.totalRaw),
      data.avgMultiplier.toFixed(4),
      Math.round(data.totalWithCoeff),
      Math.round(data.totalContractorWithCoeff),
      Math.round(data.totalAuditDiff),
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  downloadCsv(`Minutes_Summary_${safeProj}.csv`, lines);
};
