import {
  EstimateItem,
  ItemType,
  MetreRow,
  Project,
  ProjectMinute,
  Statement,
  VariationOrder,
  WorkPermit,
  WorkflowStatus,
} from '../types';
import { WorkflowService } from './workflowService';
import {
  findMatchingBasePriceListItem,
  findMatchingEstimateForMetre,
  isBlockUnapprovedNewPricesInStatementsEnabled,
  isMetreRowUnapprovedNewPrice,
  isUnbudgetedBasePriceListAllowed,
} from './minutesMetreService';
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
export type MinutesWorkflowFilter =
  | 'ALL_VALID'
  | 'APPROVED_ONLY'
  | 'IN_REVIEW_AND_APPROVED'
  | 'ALL';
export type MinutesBillingFilter = 'ALL' | 'BILLED' | 'UNBILLED';
export type CumulativeMetreViewMode = 'AGGREGATED_ITEMS' | 'DETAILED_ROWS';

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
  isHeldForNewPrice?: boolean;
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
  payableRaw: number;
  payableWithCoeff: number;
  heldNewPriceCount: number;
  heldNewPriceRaw: number;
  heldNewPriceWithCoeff: number;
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
  validCount: number;
  excludedRejectedCount: number;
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
    priceListId: string;
    priceListTitle: string;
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
  RECTIFICATION: 'صورت‌جلسه اصلاحی / برگشت مقدار (+/-)',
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
  options?: {
    priceListId?: string;
    isUnbudgetedBasePriceListItem?: boolean;
    cbsNodeId?: string;
  },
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
    st === WorkflowStatus.APPROVED_BY_EMPLOYER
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
  estimates?: EstimateItem[];
  variations?: VariationOrder[];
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
  estimates = [],
  variations = [],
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
  let payableRaw = 0;
  let payableWithCoeff = 0;
  let heldNewPriceCount = 0;
  let heldNewPriceRaw = 0;
  let heldNewPriceWithCoeff = 0;
  let totalContractorWithCoeff = 0;
  let deductionRowCount = 0;
  let hasAudit = false;

  const shouldHoldUnapproved =
    !isCbs && isBlockUnapprovedNewPricesInStatementsEnabled(project);
  const allowUnbudgetedBase = !isCbs && isUnbudgetedBasePriceListAllowed(project);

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
      ? cbsResolver.resolveItem(code, m.description, m.wbsTitle, (m as any).cbsNodeId)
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

    const isUnbudgetedBase =
      allowUnbudgetedBase &&
      resolvedType === 'NORMAL' &&
      !findMatchingEstimateForMetre(estimates, selectedProjectId, code, m.priceListId) &&
      Boolean(findMatchingBasePriceListItem(project, code, m.priceListId));

    const multObj = getMultipliers(code, resolvedType, m.independentCoefficient, {
      isUnbudgetedBasePriceListItem: isUnbudgetedBase,
      priceListId: m.priceListId,
      cbsNodeId: (m as any).cbsNodeId,
    });
    const effectiveMultiplier = multObj.total;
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

    const isHeldForNewPrice =
      shouldHoldUnapproved &&
      isMetreRowUnapprovedNewPrice({
        row: m,
        estimates,
        variations,
        project,
        projectId: selectedProjectId,
      });

    if (isHeldForNewPrice) {
      heldNewPriceCount += 1;
      heldNewPriceRaw += rawAmount;
      heldNewPriceWithCoeff += coeffAmount;
    } else {
      payableRaw += rawAmount;
      payableWithCoeff += coeffAmount;
    }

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
      isHeldForNewPrice,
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
    Math.abs(totalRaw) > 0 ? totalWithCoeff / totalRaw : 1;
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
    payableRaw,
    payableWithCoeff,
    heldNewPriceCount,
    heldNewPriceRaw,
    heldNewPriceWithCoeff,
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

const buildCostPlusTermsNoteHtml = (project: Project | undefined): string => {
  if (!project || project.contractType !== 'COST_PLUS') return '';
  const feePct = Number(
    project.costPlusTerms?.baseManagementFeePercent ?? (project as any)?.managementFeePercent ?? 0,
  );
  const feeModelMap: Record<string, string> = {
    FLAT_PERCENT: 'درصد ثابت از هزینه‌های قابل قبول',
    TIERED_BY_CATEGORY: 'درصد پلکانی به تفکیک سرفصل هزینه',
    FIXED_FEE_PLUS_PERCENT: 'حق‌الزحمه ثابت بعلاوه درصد مدیریت',
  };
  const modelLabel =
    feeModelMap[String(project.costPlusTerms?.feeModel || '')] ||
    'پیمان امانی / مدیریت پیمان (Cost-Plus)';
  const feeText =
    feePct > 0
      ? ` | ضریب حق‌الزحمه مدیریت پیمان: <strong>${formatFaNumber(feePct, 2)}٪</strong>`
      : '';
  return `<div style="margin-top: 5px; font-size: 7.4pt; color: #0f766e; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 4px; padding: 4px 8px;"><strong>الزامات قرارداد امانی (Cost-Plus):</strong> مدل محاسبه: ${escapeHtml(modelLabel)}${feeText} — ارقام بر اساس هزینه‌های مستند و قابل بازپرداخت تنظیم شده است.</div>`;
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
  const isCostPlusReport = project?.contractType === 'COST_PLUS';
  const isLumpSumReport = project?.contractType === 'LUMP_SUM';

  const reportTitle = isCbs
    ? isCostPlusReport
      ? isFull
        ? `صورت‌جلسه رسمی تأیید هزینه‌های مستقیم و حق‌الزحمه مدیریت پیمان شماره ${minute.number}`
        : `روکش و خلاصه هزینه‌های مستقیم و حق‌الزحمه مدیریت پیمان شماره ${minute.number}`
      : isLumpSumReport
        ? isFull
          ? `صورت‌جلسه رسمی تحقق مراحل پرداخت قرارداد سرجمع شماره ${minute.number}`
          : `روکش و خلاصه مراحل پرداخت قرارداد سرجمع شماره ${minute.number}`
        : isFull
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
  const supersededBannerHtml = minute.isSuperseded
    ? `
      <div style="margin:0 0 8px 0; padding:8px 12px; border:1.5px solid #dc2626; background:#fef2f2; color:#991b1b; font-size:10.5px; font-weight:700; border-radius:4px;">
        ⚠ این صورت‌جلسه ابطال و جایگزین شده است (Superseded)${minute.supersededByMinuteNumber ? ` — جایگزین: صورت‌جلسه شماره ${escapeHtml(minute.supersededByMinuteNumber)}` : ''}${minute.supersededReason ? ` | علت ابطال: ${escapeHtml(minute.supersededReason)}` : ''}
      </div>
    `
    : '';
  const rectificationRowHtml =
    minute.isRectification || minute.rectifiesMinuteNumber || minute.originalWorkPeriod
      ? `
        <tr>
          <td class="spec-lbl">ارجاع اصلاحی / دوره واقعی</td>
          <td class="spec-val" colspan="3">
            <strong>صورت‌جلسه اصلاحی / برگشت مقدار (+/-)</strong>
            ${minute.rectifiesMinuteNumber ? ` | مرجع: صورت‌جلسه شماره <strong>${escapeHtml(minute.rectifiesMinuteNumber)}</strong>` : ''}
            ${minute.originalWorkPeriod ? ` | دوره/فصل واقعی وقوع عملیات (تعدیل): <strong>${escapeHtml(minute.originalWorkPeriod)}</strong>` : ''}
            ${minute.rectificationReason ? ` | علت اصلاح: ${escapeHtml(minute.rectificationReason)}` : ''}
          </td>
        </tr>
      `
      : '';

  const identityHtml = `
    <section class="keep-together block-gap">
      ${supersededBannerHtml}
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
        ${rectificationRowHtml}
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

  const totalCostPlusFee = isCostPlusReport ? data.totalWithCoeff - data.totalRaw : 0;

  const financialHtml = isCbs
    ? `
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sectionNum++)}. ${
        isCostPlusReport
          ? 'تراز مالی، تفکیک هزینه مستقیم و حق‌الزحمه مدیریت پیمان'
          : isLumpSumReport
            ? 'تراز مالی، سهم وزنی و خلاصه مراحل پرداخت قرارداد سرجمع'
            : 'تراز مالی، سهم وزنی و خلاصه سرفصل‌های ساختار شکست صورت‌جلسه'
      }</div>
      <table class="formal-table summary-kpi-table">
        <thead>
          <tr>
            <th>تعداد ردیف کارکرد</th>
            ${
              isCostPlusReport
                ? `
                  <th>جمع هزینه مستقیم (${escapeHtml(currency)})</th>
                  <th>حق‌الزحمه مدیریت (${escapeHtml(currency)})</th>
                  <th>مبلغ کل قابل پرداخت (${escapeHtml(currency)})</th>
                `
                : `
                  <th>مبلغ کل کارکرد تأییدشده (${escapeHtml(currency)})</th>
                  <th>سهم وزنی از کل پیمان</th>
                `
            }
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
            ${
              isCostPlusReport
                ? `
                  <td class="num-cell">${formatFaCurrency(data.totalRaw)}</td>
                  <td class="num-cell">${formatFaCurrency(totalCostPlusFee)}</td>
                  <td class="num-cell strong">${formatFaCurrency(data.totalWithCoeff)}</td>
                `
                : `
                  <td class="num-cell strong">${formatFaCurrency(data.totalWithCoeff)}</td>
                  <td class="num-cell strong">${contractBudgetSafe > 0 ? `${formatFaNumber(minuteContractSharePct, 3)}٪` : '---'}</td>
                `
            }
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
      ${buildCostPlusTermsNoteHtml(project)}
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

  const lumpSumMilestoneMetaByCode = new Map<string, { condition?: string; targetDate?: string }>();
  if (isLumpSumReport && project) {
    const rawMaps = [
      ...((project as any).wbsScheduleMapping || []),
      ...((project as any).cbsMapping || []),
    ];
    rawMaps.forEach((m: any) => {
      const c = String(m?.cbsCode || m?.code || '').trim();
      if (!c) return;
      lumpSumMilestoneMetaByCode.set(c, {
        condition: m?.milestoneCondition || undefined,
        targetDate: m?.targetDate || undefined,
      });
    });
  }

  const detailsHtml = isFull
    ? isCbs
      ? `
      <section class="block-gap">
        <div class="section-bar">${formatFaNumber(sectionNum++)}. ${
          isCostPlusReport
            ? 'جدول ریز هزینه‌های مستقیم قابل بازپرداخت و حق‌الزحمه مدیریت پیمان (به تفکیک سرفصل هزینه)'
            : isLumpSumReport
              ? 'جدول ریز پیشرفت مراحل پرداخت و مایلستون‌های قرارداد سرجمع'
              : 'جدول ریز کارکرد و پیشرفت بسته‌های کاری ساختار شکست (به تفکیک بخش کلان و سرفصل)'
        }</div>
        ${
          data.priceLists.length > 0
            ? data.priceLists
                .map((pl) => {
                  let rowIdx = 0;
                  return `
                    <div class="pricelist-block">
                      <div class="pricelist-banner">
                        <span>بخش کلان: ${escapeHtml(pl.priceListTitle)}</span>
                        <span>تعداد ردیف: ${formatFaNumber(pl.rowCount)} | ${isCostPlusReport ? 'جمع قابل بازپرداخت' : 'جمع کارکرد'}: ${formatFaCurrency(pl.coeffTotal)} ${escapeHtml(currency)}</span>
                      </div>
                      <table class="formal-table detail-table">
                        <thead>
                          <tr>
                            <th style="width: 4%;">ردیف</th>
                            <th style="width: 10%;">${isLumpSumReport ? 'کد مرحله' : isCostPlusReport ? 'کد سرفصل هزینه' : 'کد ساختار شکست'}</th>
                            <th style="text-align: right;">${isLumpSumReport ? 'شرح مرحله / مایلستون و شرط تحقق' : isCostPlusReport ? 'شرح هزینه مستقیم، سند مثبته و وضعیت حق‌الزحمه' : 'شرح بسته کاری / فعالیت و موقعیت اجرا'}</th>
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
                            <th style="width: 11%;">${isCostPlusReport ? 'هزینه واحد / درصد' : 'ارزش واحد / درصد'} (${escapeHtml(currency)})</th>
                            <th style="width: 13%;">${isCostPlusReport ? 'مبلغ قابل پرداخت' : 'مبلغ کارکرد'} (${escapeHtml(currency)})</th>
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
                                    subNotes.push(`${isCostPlusReport ? 'سند / محل' : 'موقعیت'}: ${escapeHtml(r.row.locationNote)}`);
                                  }
                                  if (r.row.wbsCode || r.row.wbsTitle) {
                                    subNotes.push(
                                      `ساختار کار: ${escapeHtml([r.row.wbsCode, r.row.wbsTitle].filter(Boolean).join(' - '))}`,
                                    );
                                  }
                                  if (isCostPlusReport) {
                                    const rowFeeAmt = r.coeffAmount - r.rawAmount;
                                    const rowFeePct = Number(((r.effectiveMultiplier - 1) * 100).toFixed(2));
                                    if (rowFeePct <= 0.001) {
                                      subNotes.push(`هزینه مستقیم: ${formatFaCurrency(r.rawAmount)} | معاف از حق‌الزحمه مدیریت پیمان (۰٪)`);
                                    } else {
                                      subNotes.push(
                                        `هزینه مستقیم: ${formatFaCurrency(r.rawAmount)} | حق‌الزحمه (${formatFaNumber(rowFeePct, 2)}٪): ${formatFaCurrency(rowFeeAmt)}`,
                                      );
                                    }
                                  }
                                  if (isLumpSumReport) {
                                    const msMeta = lumpSumMilestoneMetaByCode.get(String(r.code || '').trim());
                                    const msCond = (r.row as any).milestoneCondition || msMeta?.condition;
                                    const msDate = (r.row as any).targetDate || msMeta?.targetDate;
                                    if (msCond) {
                                      subNotes.push(`شرط تحقق مرحله: ${escapeHtml(msCond)}`);
                                    }
                                    if (msDate) {
                                      subNotes.push(`موعد هدف: ${escapeHtml(msDate)}`);
                                    }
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
              <td style="width: 40%; font-weight: 800;">جمع کل نهایی ${isCostPlusReport ? 'هزینه و حق‌الزحمه' : 'کارکرد'} صورت‌جلسه شماره ${escapeHtml(minute.number || '---')} (${formatFaNumber(data.totalRowCount)} ردیف):</td>
              ${
                isCostPlusReport
                  ? `
                    <td style="width: 28%; text-align: center;">
                      <span class="final-lbl">هزینه مستقیم / حق‌الزحمه:</span>
                      <strong class="num-inline">${formatFaCurrency(data.totalRaw)} / ${formatFaCurrency(totalCostPlusFee)}</strong>
                    </td>
                  `
                  : `
                    <td style="width: 28%; text-align: center;">
                      <span class="final-lbl">سهم وزنی از کل پیمان:</span>
                      <strong class="num-inline">${contractBudgetSafe > 0 ? `${formatFaNumber(minuteContractSharePct, 3)}٪` : '---'}</strong>
                    </td>
                  `
              }
              <td style="width: 32%; text-align: center;">
                <span class="final-lbl">${isCostPlusReport ? 'مبلغ کل قابل بازپرداخت:' : 'مبلغ نهایی کارکرد تأییدشده:'}</span>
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
                                  if (r.isHeldForNewPrice) {
                                    subNotes.push('معلق تا تصویب قیمت جدید / تغییر مقادیر');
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

  const heldSummaryHtml =
    !isCbs && data.heldNewPriceCount > 0
      ? `
      <section class="keep-together block-gap" style="border:1px solid #fecdd3; background:#fff1f2; border-radius:6px; padding:7px 11px; font-size:7.8pt; color:#9f1239;">
        <strong>تفکیک قراردادی پرداخت (معلق قیمت جدید):</strong>
        مبلغ قابل پرداخت فعلی در صورت‌وضعیت:
        <strong class="num-inline">${formatFaCurrency(data.payableWithCoeff)}</strong> ${escapeHtml(currency)}
        (خام: <span class="num-inline">${formatFaCurrency(data.payableRaw)}</span>)
        &nbsp;|&nbsp;
        معلق تا تصویب قیمت جدید (${formatFaNumber(data.heldNewPriceCount)} ردیف):
        <strong class="num-inline">${formatFaCurrency(data.heldNewPriceWithCoeff)}</strong> ${escapeHtml(currency)}
        (خام: <span class="num-inline">${formatFaCurrency(data.heldNewPriceRaw)}</span>)
      </section>
    `
      : '';

  const innerSectionsHtml = `
    ${identityHtml}
    ${coeffHtml}
    ${financialHtml}
    ${heldSummaryHtml}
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
  estimates?: EstimateItem[];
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
    minWorkflowFilter?: string;
    minCategoryFilter?: string;
    minDisciplineFilter?: string;
    minChapterFilter?: string;
    minLocationFilter?: string;
    searchTerm?: string;
  };
}

const resolveMetrePriceListId = (
  m: MetreRow,
  estimatePriceListByCode: Map<string, string>,
  fallbackPlId: string,
): string => {
  if (m.priceListId && String(m.priceListId).trim() !== '') {
    return String(m.priceListId);
  }
  const normCode = String(m.itemCode || '').trim();
  if (normCode && estimatePriceListByCode.has(normCode)) {
    return estimatePriceListByCode.get(normCode)!;
  }
  return fallbackPlId;
};

export const computeMinutesSummaryReportData = ({
  minutes,
  metres,
  statements,
  estimates = [],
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

  const defaultPlId =
    project?.priceLists && project.priceLists.length > 0
      ? project.priceLists[0].id
      : 'default';

  const estimatePriceListByCode = new Map<string, string>();
  estimates.forEach((est) => {
    if (
      est.projectId === selectedProjectId &&
      !(est as any).isArchived &&
      est.code &&
      est.priceListId
    ) {
      const norm = String(est.code).trim();
      if (!estimatePriceListByCode.has(norm)) {
        estimatePriceListByCode.set(norm, String(est.priceListId));
      }
    }
  });

  const filteredMinutes = minutes.filter((minRow) => {
    if (minRow.projectId !== selectedProjectId) return false;
    if ((minRow as any).isArchived) return false;
    if (!checkItemVisibility(minRow, 'minute')) return false;

    const bucket = getMinuteWorkflowBucket(minRow);
    const isSuperseded = Boolean((minRow as any).isSuperseded);
    if (config.workflowFilter === 'ALL_VALID' && (bucket === 'REJECTED' || isSuperseded)) return false;
    if (config.workflowFilter === 'APPROVED_ONLY' && (bucket !== 'APPROVED' || isSuperseded)) return false;
    if (
      config.workflowFilter === 'IN_REVIEW_AND_APPROVED' &&
      (isSuperseded || (bucket !== 'APPROVED' && bucket !== 'IN_REVIEW'))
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

      if (
        activeFilters.minWorkflowFilter &&
        activeFilters.minWorkflowFilter !== 'ALL' &&
        bucket !== activeFilters.minWorkflowFilter
      ) {
        return false;
      }

      if (
        activeFilters.minCategoryFilter &&
        activeFilters.minCategoryFilter !== 'ALL'
      ) {
        const cat = minRow.minuteCategory || 'WORK_VOLUME';
        if (cat !== activeFilters.minCategoryFilter) return false;
      }

      if (
        activeFilters.minDisciplineFilter &&
        activeFilters.minDisciplineFilter !== 'ALL'
      ) {
        const hasDiscipline = minMetres.some((m) => {
          const effPl = resolveMetrePriceListId(m, estimatePriceListByCode, defaultPlId);
          return effPl === activeFilters.minDisciplineFilter;
        });
        if (!hasDiscipline) return false;
      }

      if (activeFilters.minChapterFilter && activeFilters.minChapterFilter !== 'ALL') {
        const hasCh = minMetres.some((m) => {
          if (
            activeFilters.minDisciplineFilter &&
            activeFilters.minDisciplineFilter !== 'ALL'
          ) {
            const effPl = resolveMetrePriceListId(m, estimatePriceListByCode, defaultPlId);
            if (effPl !== activeFilters.minDisciplineFilter) return false;
          }
          return (
            (extractChapterFromRowCode(m.itemCode) || '00') ===
            activeFilters.minChapterFilter
          );
        });
        if (!hasCh) return false;
      }

      if (activeFilters.minLocationFilter && activeFilters.minLocationFilter !== 'ALL') {
        const loc = String(minRow.location || '').trim() || 'نامشخص';
        if (loc !== activeFilters.minLocationFilter) return false;
      }

      if (activeFilters.searchTerm && activeFilters.searchTerm.trim() !== '') {
        const term = activeFilters.searchTerm.trim().toLowerCase();
        const catLabel = (
          MINUTE_CATEGORY_LABELS[minRow.minuteCategory || 'WORK_VOLUME'] || ''
        ).toLowerCase();
        const discLabel = (
          MINUTE_DISCIPLINE_LABELS[minRow.discipline || 'ALL'] ||
          minRow.disciplineTitle ||
          ''
        ).toLowerCase();
        const matchesHeader =
          String(minRow.number || '').toLowerCase().includes(term) ||
          String(minRow.description || '').toLowerCase().includes(term) ||
          String(minRow.location || '').toLowerCase().includes(term) ||
          String(minRow.date || '').toLowerCase().includes(term) ||
          catLabel.includes(term) ||
          discLabel.includes(term);
        const matchesBoq = minMetres.some(
          (m) =>
            String(m.itemCode || '').toLowerCase().includes(term) ||
            String(m.description || '').toLowerCase().includes(term) ||
            String(m.locationNote || '').toLowerCase().includes(term),
        );
        if (!matchesHeader && !matchesBoq) return false;
      }
    }

    return true;
  });

  const sortedMinutes = [...filteredMinutes].sort((a, b) =>
    String(a.number || '').localeCompare(String(b.number || ''), undefined, {
      numeric: true,
    }),
  );

  // Detect whether contract has multiple price lists so chapter breakdown avoids cross-discipline collision
  const encounteredPlIds = new Set<string>();
  sortedMinutes.forEach((minRow) => {
    metres.forEach((m) => {
      if (
        m.minuteId === minRow.id &&
        m.projectId === selectedProjectId &&
        !(m as any).isArchived
      ) {
        encounteredPlIds.add(
          resolveMetrePriceListId(m, estimatePriceListByCode, defaultPlId),
        );
      }
    });
  });
  const hasMultiplePriceLists =
    !isCbs && ((project?.priceLists?.length || 0) > 1 || encounteredPlIds.size > 1);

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
  let validCount = 0;
  let excludedRejectedCount = 0;

  const byWorkflow = {
    APPROVED: { count: 0, raw: 0, coeff: 0 },
    IN_REVIEW: { count: 0, raw: 0, coeff: 0 },
    DRAFT: { count: 0, raw: 0, coeff: 0 },
    REJECTED: { count: 0, raw: 0, coeff: 0 },
  };

  const chapterMap = new Map<
    string,
    {
      priceListId: string;
      priceListTitle: string;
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
    const wfBucket = getMinuteWorkflowBucket(minRow);
    const isRejected = wfBucket === 'REJECTED';
    const isSuperseded = Boolean((minRow as any).isSuperseded);
    const isExcludedFromTotals = isRejected || isSuperseded;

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
    const minChapterKeysSet = new Set<string>();
    const minChapterLabelsSet = new Set<string>();

    minMetres.forEach((m) => {
      const up = Number(getRowEffectivePrice(m)) || 0;
      const mType = String(m.itemType || 'NORMAL').toUpperCase();
      const isUnbudgetedBase =
        !isCbs &&
        mType !== 'STARRED' &&
        mType !== 'INVOICE' &&
        isUnbudgetedBasePriceListAllowed(project) &&
        !findMatchingEstimateForMetre(estimates, selectedProjectId, m.itemCode, m.priceListId) &&
        Boolean(findMatchingBasePriceListItem(project, m.itemCode, m.priceListId));
      const mult = getMultipliers(m.itemCode, m.itemType, m.independentCoefficient, {
        isUnbudgetedBasePriceListItem: isUnbudgetedBase,
        priceListId: m.priceListId,
        cbsNodeId: (m as any).cbsNodeId,
      }).total;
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
          ? cbsResolver.resolveItem(m.itemCode, m.description, m.wbsTitle, (m as any).cbsNodeId)
          : undefined;
      const effPlId =
        isCbs && hInfo
          ? hInfo.rootId
          : resolveMetrePriceListId(m, estimatePriceListByCode, defaultPlId);
      const effPlTitle =
        isCbs && hInfo
          ? hInfo.rootTitle
          : getPriceListDisplayTitle(project, effPlId);

      const ch =
        isCbs && hInfo
          ? hInfo.headingCode
          : extractChapterFromRowCode(m.itemCode) || '00';
      const compositeKey = isCbs ? ch : `${effPlId}::${ch}`;
      const baseChLabel =
        ch === '00' ? 'اقلام عمومی / بدون فصل' : `فصل ${ch}`;
      const chTitle =
        isCbs && hInfo
          ? hInfo.headingTitle.includes(hInfo.headingCode)
            ? hInfo.headingTitle
            : `${hInfo.headingCode} — ${hInfo.headingTitle}`
          : hasMultiplePriceLists
            ? `${effPlTitle} — ${baseChLabel}`
            : baseChLabel;

      minChapterKeysSet.add(compositeKey);
      minChapterLabelsSet.add(isCbs ? ch : `ف${ch}`);

      // Exclude rejected or superseded minutes from financial chapter breakdown so valid totals stay pure
      if (!isExcludedFromTotals) {
        const chEntry = chapterMap.get(compositeKey) || {
          priceListId: effPlId,
          priceListTitle: effPlTitle,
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
        chapterMap.set(compositeKey, chEntry);
      }
    });

    if (!isExcludedFromTotals) {
      minChapterKeysSet.forEach((ck) => {
        const chEntry = chapterMap.get(ck);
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
    }

    if (!isSuperseded) {
      byWorkflow[wfBucket].count += 1;
      byWorkflow[wfBucket].raw += minRaw;
      byWorkflow[wfBucket].coeff += minCoeff;
    }

    if (isExcludedFromTotals) {
      excludedRejectedCount += 1;
    } else {
      validCount += 1;
      totalRaw += minRaw;
      totalWithCoeff += minCoeff;
      totalContractorWithCoeff += minContractorCoeff;
      totalMetreRows += minMetres.length;
      if (minHasAudit) auditedCount += 1;
    }

    let billingStatusLabel = isCbs ? 'فاقد ردیف کارکرد' : 'فاقد ریزمتره';
    if (isSuperseded) {
      billingStatusLabel = 'ابطال و جایگزین‌شده (خارج از جمع)';
    } else if (isRejected) {
      billingStatusLabel = 'عودت‌داده‌شده (خارج از جمع)';
    } else if (minMetres.length === 0) {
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
        minChapterLabelsSet.size > 0
          ? Array.from(minChapterLabelsSet)
              .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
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
    .sort((a, b) => {
      const plCmp = a.priceListTitle.localeCompare(b.priceListTitle, 'fa');
      if (plCmp !== 0) return plCmp;
      return a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true });
    })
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
    sortedMinutes.filter(
      (m) => getMinuteWorkflowBucket(m) !== 'REJECTED' && !(m as any).isSuperseded,
    ),
    project,
    config.includeDigitalSignatures,
  );

  return {
    isCbs,
    rows,
    totalCount: rows.length,
    validCount,
    excludedRejectedCount,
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
  if (config.workflowFilter === 'ALL_VALID') scopeParts.push('همه معتبر (بدون مردود)');
  else if (config.workflowFilter === 'APPROVED_ONLY') scopeParts.push('فقط تایید نهایی');
  else if (config.workflowFilter === 'IN_REVIEW_AND_APPROVED') scopeParts.push('قطعی و در جریان');
  else scopeParts.push('شامل عودت‌داده‌شده (خارج از جمع مالی)');
  if (config.billingFilter === 'BILLED') scopeParts.push('منظور شده در صورت‌وضعیت');
  else if (config.billingFilter === 'UNBILLED') scopeParts.push('آماده صورت‌وضعیت');

  let sectionNum = 1;
  const rejectedNoteHtml =
    data.excludedRejectedCount > 0
      ? `<div style="margin-top: 4px; font-size: 7.4pt; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; border-radius: 4px; padding: 4px 8px;">توجه کنترلی: ${formatFaNumber(data.excludedRejectedCount)} صورت‌جلسه عودت‌داده‌شده / نیازمند اصلاح در جدول نمایش داده شده اما از جمع کل مالی پیمان و تفکیک فصول مستثنی گردیده است.</div>`
      : '';

  // 1. Executive KPI & Workflow/Billing Breakdown
  const overviewHtml = isCbs
    ? `
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sectionNum++)}. تراز کل مالی، وضعیت منظور شدن در صورت‌وضعیت و وضعیت تایید صورت‌جلسات</div>
      <table class="formal-table summary-kpi-table">
        <thead>
          <tr>
            <th>صورت‌جلسات معتبر</th>
            <th>تعداد کل ردیف کارکرد</th>
            <th>جمع کل کارکرد معتبر (${escapeHtml(currency)})</th>
            <th>سهم وزنی از کل پیمان</th>
            <th>منظور در صورت‌وضعیت (${formatFaNumber(data.billedCount)} ص.ج)</th>
            <th>آماده صورت‌وضعیت (${formatFaNumber(data.unbilledCount)} ص.ج)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell strong">${formatFaNumber(data.validCount)}</td>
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
            { label: 'تایید نهایی و ابلاغ‌شده (قطعی)', item: data.byWorkflow.APPROVED, excluded: false },
            { label: 'در جریان بررسی و تایید بین کارفرما / مشاور', item: data.byWorkflow.IN_REVIEW, excluded: false },
            { label: 'پیش‌نویس داخلی در دست تنظیم', item: data.byWorkflow.DRAFT, excluded: false },
            { label: 'نیازمند اصلاح / عودت‌داده‌شده (خارج از جمع معتبر)', item: data.byWorkflow.REJECTED, excluded: true },
          ]
            .map((row) => {
              const share =
                !row.excluded && Math.abs(data.totalWithCoeff) > 0
                  ? (row.item.coeff / Math.abs(data.totalWithCoeff)) * 100
                  : 0;
              return `
                <tr${row.excluded ? ' style="color: #991b1b; background: #fef2f2;"' : ''}>
                  <td style="text-align: right; font-weight: 700;">${row.label}</td>
                  <td class="num-cell">${formatFaNumber(row.item.count)}</td>
                  <td class="num-cell strong">${formatFaCurrency(row.item.coeff)}</td>
                  <td class="num-cell">${row.excluded ? 'خارج از جمع' : `${formatFaNumber(share, 1)}٪`}</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
        <tfoot class="subtotal-footer">
          <tr class="grand-row">
            <td style="text-align: right;">جمع کل معتبر صورت‌جلسات گزارش</td>
            <td class="num-cell">${formatFaNumber(data.validCount)}</td>
            <td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>
            <td class="num-cell">۱۰۰٫۰٪</td>
          </tr>
        </tfoot>
      </table>
      ${rejectedNoteHtml}
      ${buildCostPlusTermsNoteHtml(project)}
    </section>
  `
    : `
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sectionNum++)}. تراز کل مالی، وضعیت منظور شدن در صورت‌وضعیت و وضعیت تایید صورت‌جلسات</div>
      <table class="formal-table summary-kpi-table">
        <thead>
          <tr>
            <th>صورت‌جلسات معتبر</th>
            <th>تعداد کل ردیف ریزمتره</th>
            <th>جمع پایه / خام معتبر (${escapeHtml(currency)})</th>
            <th>ضریب موثر میانگین</th>
            <th>جمع کل با ضرایب معتبر (${escapeHtml(currency)})</th>
            <th>منظور در صورت‌وضعیت (${formatFaNumber(data.billedCount)} ص.ج)</th>
            <th>آماده صورت‌وضعیت (${formatFaNumber(data.unbilledCount)} ص.ج)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell strong">${formatFaNumber(data.validCount)}</td>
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
            { label: 'تایید نهایی و ابلاغ‌شده (قطعی)', item: data.byWorkflow.APPROVED, excluded: false },
            { label: 'در جریان بررسی و تایید بین کارفرما / مشاور', item: data.byWorkflow.IN_REVIEW, excluded: false },
            { label: 'پیش‌نویس داخلی در دست تنظیم', item: data.byWorkflow.DRAFT, excluded: false },
            { label: 'نیازمند اصلاح / عودت‌داده‌شده (خارج از جمع معتبر)', item: data.byWorkflow.REJECTED, excluded: true },
          ]
            .map((row) => {
              const share =
                !row.excluded && Math.abs(data.totalWithCoeff) > 0
                  ? (row.item.coeff / Math.abs(data.totalWithCoeff)) * 100
                  : 0;
              return `
                <tr${row.excluded ? ' style="color: #991b1b; background: #fef2f2;"' : ''}>
                  <td style="text-align: right; font-weight: 700;">${row.label}</td>
                  <td class="num-cell">${formatFaNumber(row.item.count)}</td>
                  <td class="num-cell">${formatFaCurrency(row.item.raw)}</td>
                  <td class="num-cell strong">${formatFaCurrency(row.item.coeff)}</td>
                  <td class="num-cell">${row.excluded ? 'خارج' : `${formatFaNumber(share, 1)}٪`}</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
        <tfoot class="subtotal-footer">
          <tr class="grand-row">
            <td style="text-align: right;">جمع کل معتبر صورت‌جلسات گزارش</td>
            <td class="num-cell">${formatFaNumber(data.validCount)}</td>
            <td class="num-cell">${formatFaCurrency(data.totalRaw)}</td>
            <td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>
            <td class="num-cell">۱۰۰٫۰٪</td>
          </tr>
        </tfoot>
      </table>
      ${rejectedNoteHtml}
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
                      const isRowExcluded =
                        r.workflowBucket === 'REJECTED' || Boolean((r.minute as any).isSuperseded);
                      return `
                        <tr${isRowExcluded ? ' style="color: #991b1b; background: #fef2f2;"' : ''}>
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
                    <td colspan="5" style="text-align: left;">جمع کل معتبر صورت‌جلسات (${formatFaNumber(data.validCount)} مورد معتبر${data.excludedRejectedCount > 0 ? `؛ ${formatFaNumber(data.excludedRejectedCount)} عودت‌شده خارج از جمع` : ''}):</td>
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
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : '';
  }
  let str = String(val ?? '');
  // Neutralize Excel/CSV formula injection (=, +, @, tab, CR, or leading '-' unless plain finite number)
  const trimmedLeading = str.replace(/^[\s\u200c\u200f]+/, '');
  const isPlainNegativeNumber = /^-\d+(\.\d+)?$/.test(trimmedLeading);
  if (
    /^[=+@\t\r]/.test(str) ||
    (/^[=+@\t\r]/.test(trimmedLeading) && trimmedLeading.length > 0) ||
    ((str.startsWith('-') || trimmedLeading.startsWith('-')) && !isPlainNegativeNumber)
  ) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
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

export const buildSingleMinuteCsvExport = (
  project: Project | undefined,
  data: SingleMinuteComputedData,
): { filename: string; lines: string[] } => {
  const safeProj = (project?.title || 'project').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  const safeMin = String(data.minute.number || 'minute').replace(/[^\w\u0600-\u06FF-]+/g, '_');

  if (data.isCbs || isBreakdownContractProject(project)) {
    const isCpCsv = project?.contractType === 'COST_PLUS';
    const isLsCsv = project?.contractType === 'LUMP_SUM';

    if (isCpCsv) {
      const headers = [
        'ردیف',
        'بخش کلان هزینه',
        'سرفصل هزینه',
        'کد سرفصل هزینه',
        'شرح هزینه مستقیم',
        'شماره فاکتور / سند مثبته و موقعیت',
        'مبنای محاسبه',
        'ادعای پیمانکار',
        'تأیید مشاور',
        'تصویب کارفرما',
        'پیشرفت / مقدار نهایی',
        'هزینه واحد / درصد (ریال)',
        'هزینه مستقیم (ریال)',
        'درصد حق‌الزحمه (٪)',
        'مبلغ حق‌الزحمه (ریال)',
        'وضعیت معافیت حق‌الزحمه',
        'جمع قابل بازپرداخت (ریال)',
        'سهم از کل پیمان (٪)',
      ];
      const lines = [headers.map(escapeCsvCell).join(',')];
      let sumDirect = 0;
      let sumFee = 0;
      data.rows.forEach((r, idx) => {
        const feeAmt = r.coeffAmount - r.rawAmount;
        const feePct = Number(((r.effectiveMultiplier - 1) * 100).toFixed(2));
        const isExempt = feePct <= 0.001;
        sumDirect += r.rawAmount;
        sumFee += feeAmt;
        lines.push(
          [
            idx + 1,
            r.priceListTitle,
            r.chapterCode,
            r.code,
            r.row.description,
            r.row.locationNote || '',
            r.basisLabel || (r.isPercentBasis ? 'درصد هزینه' : r.row.unit || '-'),
            r.contractorQty,
            r.row.consultantTotal !== undefined ? r.consultantQty : '',
            r.row.employerTotal !== undefined ? r.employerQty : '',
            r.finalQty,
            Math.round(r.unitPrice),
            Math.round(r.rawAmount),
            feePct,
            Math.round(feeAmt),
            isExempt ? 'معاف از حق‌الزحمه (۰٪)' : 'مشمول حق‌الزحمه',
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
          `جمع کل صورت‌جلسه مدیریت پیمان شماره ${data.minute.number}`,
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
          Math.round(sumDirect),
          '',
          Math.round(sumFee),
          '',
          Math.round(data.totalWithCoeff),
          '',
        ]
          .map(escapeCsvCell)
          .join(','),
      );
      return { filename: `CostPlus_Minute_${safeMin}_${safeProj}.csv`, lines };
    }

    const lsMetaMap = new Map<string, string>();
    if (isLsCsv && project) {
      [...((project as any).wbsScheduleMapping || []), ...((project as any).cbsMapping || [])].forEach((m: any) => {
        const c = String(m?.cbsCode || m?.code || '').trim();
        if (c && m?.milestoneCondition) lsMetaMap.set(c, String(m.milestoneCondition));
      });
    }

    const headers = [
      'ردیف',
      isLsCsv ? 'بخش کلان سرجمع' : 'بخش کلان ساختار شکست',
      isLsCsv ? 'سرفصل مرحله' : 'سرفصل ساختار شکست',
      isLsCsv ? 'کد مرحله پرداخت' : 'کد ساختار شکست',
      isLsCsv ? 'شرح مرحله / مایلستون' : 'شرح بسته کاری / فعالیت',
      isLsCsv ? 'شماره تحویل / موقعیت' : 'موقعیت اجرا',
      ...(isLsCsv ? ['شرط تحقق مرحله'] : []),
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
          ...(isLsCsv ? [(r.row as any).milestoneCondition || lsMetaMap.get(String(r.code || '').trim()) || ''] : []),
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
        ...(isLsCsv ? [''] : []),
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
    return {
      filename: `${isLsCsv ? 'LumpSum' : 'CBS'}_Minute_${safeMin}_${safeProj}.csv`,
      lines,
    };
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
  return { filename: `Minute_${safeMin}_${safeProj}.csv`, lines };
};

export const exportSingleMinuteCsv = (
  project: Project | undefined,
  data: SingleMinuteComputedData,
): void => {
  const { filename, lines } = buildSingleMinuteCsvExport(project, data);
  downloadCsv(filename, lines);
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

// ============================================================================
// CUMULATIVE PROJECT RIZ METREH REPORT ENGINE (STANDARD OFFICIAL A4)
// ============================================================================

export interface CumulativeMetreReportConfig {
  viewMode: CumulativeMetreViewMode;
  orientation: OfficialPrintOrientation;
  scopeMode: MinutesSummaryScope;
  workflowFilter: MinutesWorkflowFilter;
  priceListFilter: string;
  includeEstimateComparison: boolean;
  includeChapterSummary: boolean;
  includeDimensions: boolean;
  includeAuditColumns: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export type CumulativeMetreOriginTag =
  | 'CONTRACT_ESTIMATE'
  | 'BASE_PRICE_LIST'
  | 'EXTRA_UNBUDGETED';

export interface CumulativeMetreAggregatedItem {
  key: string;
  priceListId: string;
  priceListTitle: string;
  chapterCode: string;
  chapterTitle: string;
  code: string;
  description: string;
  unit: string;
  resolvedType: ItemType;
  resolvedTypeLabel: string;
  rowCount: number;
  deductionCount: number;
  minuteNumbers: string[];
  totalQty: number;
  contractorQty: number;
  auditDiffQty: number;
  hasAudit: boolean;
  estimateQty: number | null;
  remainingQty: number | null;
  consumptionPct: number | null;
  isOverEstimate: boolean;
  originTag: CumulativeMetreOriginTag;
  originLabel: string;
  unitPrice: number;
  effectiveMultiplier: number;
  rawAmount: number;
  coeffAmount: number;
  contractorCoeffAmount: number;
  auditDiffAmount: number;
  isPercentBasis?: boolean;
  formattedTotalValue?: string;
}

export interface CumulativeMetreDetailedRow {
  row: MetreRow;
  minuteNumber: string;
  minuteDate: string;
  minuteWorkflowLabel: string;
  minuteLocation: string;
  priceListId: string;
  priceListTitle: string;
  chapterCode: string;
  chapterTitle: string;
  code: string;
  description: string;
  unit: string;
  resolvedType: ItemType;
  resolvedTypeLabel: string;
  count: number;
  length: number;
  width: number;
  height: number;
  metreMultiplier: number;
  finalQty: number;
  contractorQty: number;
  hasAudit: boolean;
  isDeduction: boolean;
  unitPrice: number;
  effectiveMultiplier: number;
  rawAmount: number;
  coeffAmount: number;
  contractorCoeffAmount: number;
  auditDiffAmount: number;
  originTag: CumulativeMetreOriginTag;
  originLabel: string;
  isPercentBasis?: boolean;
  formattedFinalValue?: string;
}

export interface CumulativeMetreChapterGroup {
  priceListId: string;
  priceListTitle: string;
  chapterCode: string;
  chapterTitle: string;
  chapterCoeff: number;
  aggregatedItems: CumulativeMetreAggregatedItem[];
  detailedRows: CumulativeMetreDetailedRow[];
  uniqueItemCount: number;
  rowCount: number;
  rawTotal: number;
  coeffTotal: number;
  contractorCoeffTotal: number;
  estimateCoeffTotal: number;
  sharePercent: number;
}

export interface CumulativeMetrePriceListGroup {
  priceListId: string;
  priceListTitle: string;
  chapters: CumulativeMetreChapterGroup[];
  uniqueItemCount: number;
  rowCount: number;
  rawTotal: number;
  coeffTotal: number;
  contractorCoeffTotal: number;
  estimateCoeffTotal: number;
}

export interface CumulativeMetreComputedData {
  isCbs: boolean;
  hasMultiplePriceLists: boolean;
  availablePriceLists: { id: string; title: string; rowCount: number }[];
  priceLists: CumulativeMetrePriceListGroup[];
  chapterSummary: CumulativeMetreChapterGroup[];
  allAggregatedItems: CumulativeMetreAggregatedItem[];
  allDetailedRows: CumulativeMetreDetailedRow[];
  includedMinutes: ProjectMinute[];
  includedMinuteCount: number;
  excludedRejectedMinuteCount: number;
  uniqueItemCount: number;
  totalRowCount: number;
  deductionRowCount: number;
  totalRaw: number;
  totalWithCoeff: number;
  payableRaw: number;
  payableWithCoeff: number;
  heldNewPriceCount: number;
  heldNewPriceRaw: number;
  heldNewPriceWithCoeff: number;
  totalContractorWithCoeff: number;
  totalAuditDiff: number;
  hasAudit: boolean;
  avgMultiplier: number;
  totalContractEstimateCoeff: number;
  overEstimateItemCount: number;
  baseFallbackItemCount: number;
  extraUnbudgetedItemCount: number;
  signatories: OfficialSignatoryBox[];
}

export interface ComputeCumulativeMetreParams {
  minutes: ProjectMinute[];
  metres: MetreRow[];
  statements: Statement[];
  estimates?: EstimateItem[];
  variations?: VariationOrder[];
  project: Project | undefined;
  selectedProjectId: string;
  config: CumulativeMetreReportConfig;
  cbsNodes?: any[];
  checkItemVisibility: (
    item: any,
    type: 'minute' | 'statement' | 'metre' | 'estimate',
  ) => boolean;
  getRowEffectivePrice: (row: any) => number;
  getMultipliers: MultiplierResolver;
  extractChapterFromRowCode: (itemCode?: string) => string;
  findPriceListItem?: (code: string, priceListId?: string) => any;
  activeFilters?: {
    minStatusFilter?: string;
    minWorkflowFilter?: string;
    minCategoryFilter?: string;
    minDisciplineFilter?: string;
    minChapterFilter?: string;
    minLocationFilter?: string;
    searchTerm?: string;
  };
}

export const computeCumulativeMetreReportData = ({
  minutes,
  metres,
  statements,
  estimates = [],
  variations = [],
  project,
  selectedProjectId,
  config,
  cbsNodes,
  checkItemVisibility,
  getRowEffectivePrice,
  getMultipliers,
  extractChapterFromRowCode,
  findPriceListItem,
  activeFilters,
}: ComputeCumulativeMetreParams): CumulativeMetreComputedData => {
  const isCbs = isBreakdownContractProject(project);
  const cbsResolver = isCbs
    ? buildBreakdownHierarchyResolver(project, selectedProjectId, cbsNodes)
    : null;
  const defaultPlId =
    project?.priceLists && project.priceLists.length > 0
      ? project.priceLists[0].id
      : 'default';

  const activeStatements = statements.filter(
    (s) => s.projectId === selectedProjectId && !(s as any).isArchived,
  );
  const billedMinuteIds = new Set<string>();
  activeStatements.forEach((stmt) => {
    (stmt.selectedMinuteIds || []).forEach((mId) => billedMinuteIds.add(mId));
  });

  // Build estimate lookup (by composite priceListId::code AND fallback by code)
  const estimateQtyByComposite = new Map<string, number>();
  const estimateCoeffByComposite = new Map<string, number>();
  const estimateQtyByCode = new Map<string, number>();
  const estimateCoeffByCode = new Map<string, number>();
  const estimatePriceListByCode = new Map<string, string>();
  let totalContractEstimateCoeff = 0;

  const visibleProjectEstimates = estimates.filter((est) => {
    if (est.projectId !== selectedProjectId || (est as any).isArchived) return false;
    if (!checkItemVisibility(est, 'estimate')) return false;
    return Boolean(String(est.code || '').trim());
  });

  // For CBS / breakdown contracts, hamyar_estimates often stores BOTH parent summary headings (e.g. "01")
  // and leaf work packages (e.g. "01.01"). Exclude parent headings from contract total summation so
  // totalContractEstimateCoeff is never double-counted.
  const cbsParentEstimateCodes = new Set<string>();
  if (isCbs) {
    const allEstCodes = visibleProjectEstimates
      .map((e) => String(e.code || '').trim())
      .filter(Boolean);
    allEstCodes.forEach((pCode) => {
      if (allEstCodes.some((cCode) => cCode !== pCode && cCode.startsWith(`${pCode}.`))) {
        cbsParentEstimateCodes.add(pCode);
      }
    });
    if (Array.isArray(cbsNodes) && cbsNodes.length > 0) {
      const parentIds = new Set(
        cbsNodes
          .filter((n: any) => n && !n.isArchived && n.parentId)
          .map((n: any) => String(n.parentId)),
      );
      cbsNodes.forEach((n: any) => {
        if (n && !n.isArchived && parentIds.has(String(n.id))) {
          const nc = String(n.code || '').trim();
          if (nc) cbsParentEstimateCodes.add(nc);
        }
      });
    }
  }

  visibleProjectEstimates.forEach((est) => {
    const normCode = String(est.code || '').trim();
    if (!normCode) return;
    if (isCbs && cbsParentEstimateCodes.has(normCode)) return;
    const estPl = String(est.priceListId || defaultPlId);
    const estQty = Number(est.quantity) || 0;
    const estPrice = Number(getRowEffectivePrice(est)) || 0;
    const estMult = isCbs
      ? 1
      : getMultipliers(normCode, est.itemType, est.independentCoefficient).total;
    const estCoeff = estQty * estPrice * estMult;
    totalContractEstimateCoeff += estCoeff;

    const compKey = `${estPl}::${normCode}`;
    estimateQtyByComposite.set(
      compKey,
      (estimateQtyByComposite.get(compKey) || 0) + estQty,
    );
    estimateCoeffByComposite.set(
      compKey,
      (estimateCoeffByComposite.get(compKey) || 0) + estCoeff,
    );
    estimateQtyByCode.set(normCode, (estimateQtyByCode.get(normCode) || 0) + estQty);
    estimateCoeffByCode.set(normCode, (estimateCoeffByCode.get(normCode) || 0) + estCoeff);
    if (!estimatePriceListByCode.has(normCode)) {
      estimatePriceListByCode.set(normCode, estPl);
    }
  });

  // 1. Filter valid parent minutes (always exclude REJECTED from cumulative physical quantities)
  let excludedRejectedMinuteCount = 0;
  const minuteMap = new Map<string, ProjectMinute>();
  const includedMinutes: ProjectMinute[] = [];

  minutes.forEach((minRow) => {
    if (minRow.projectId !== selectedProjectId) return;
    if ((minRow as any).isArchived) return;
    if (!checkItemVisibility(minRow, 'minute')) return;

    const bucket = getMinuteWorkflowBucket(minRow);
    if (bucket === 'REJECTED' || (minRow as any).isSuperseded) {
      excludedRejectedMinuteCount += 1;
      return;
    }
    if (config.workflowFilter === 'APPROVED_ONLY' && bucket !== 'APPROVED') return;
    if (
      config.workflowFilter === 'IN_REVIEW_AND_APPROVED' &&
      bucket !== 'APPROVED' &&
      bucket !== 'IN_REVIEW'
    ) {
      return;
    }

    const minMetres = metres.filter(
      (m) =>
        m.minuteId === minRow.id &&
        m.projectId === selectedProjectId &&
        !(m as any).isArchived,
    );
    const isBilled = billedMinuteIds.has(minRow.id);

    if (config.scopeMode === 'ACTIVE_FILTERS' && activeFilters) {
      if (activeFilters.minStatusFilter === 'BILLED' && !isBilled) return;
      if (
        activeFilters.minStatusFilter === 'UNBILLED' &&
        (isBilled || minMetres.length === 0)
      ) {
        return;
      }
      if (activeFilters.minStatusFilter === 'EMPTY_METRE' && minMetres.length > 0) {
        return;
      }
      if (
        activeFilters.minWorkflowFilter &&
        activeFilters.minWorkflowFilter !== 'ALL' &&
        bucket !== activeFilters.minWorkflowFilter
      ) {
        return;
      }
      if (
        activeFilters.minCategoryFilter &&
        activeFilters.minCategoryFilter !== 'ALL' &&
        (minRow.minuteCategory || 'WORK_VOLUME') !== activeFilters.minCategoryFilter
      ) {
        return;
      }
      if (
        activeFilters.minDisciplineFilter &&
        activeFilters.minDisciplineFilter !== 'ALL'
      ) {
        const hasPl = minMetres.some(
          (m) =>
            resolveMetrePriceListId(m, estimatePriceListByCode, defaultPlId) ===
            activeFilters.minDisciplineFilter,
        );
        if (!hasPl) return;
      }
      if (activeFilters.minChapterFilter && activeFilters.minChapterFilter !== 'ALL') {
        const hasCh = minMetres.some(
          (m) =>
            (extractChapterFromRowCode(m.itemCode) || '00') ===
            activeFilters.minChapterFilter,
        );
        if (!hasCh) return;
      }
      if (activeFilters.minLocationFilter && activeFilters.minLocationFilter !== 'ALL') {
        const loc = String(minRow.location || '').trim() || 'نامشخص';
        if (loc !== activeFilters.minLocationFilter) return;
      }
      if (activeFilters.searchTerm && activeFilters.searchTerm.trim() !== '') {
        const term = activeFilters.searchTerm.trim().toLowerCase();
        const matchesHeader =
          String(minRow.number || '').toLowerCase().includes(term) ||
          String(minRow.description || '').toLowerCase().includes(term) ||
          String(minRow.location || '').toLowerCase().includes(term) ||
          String(minRow.date || '').toLowerCase().includes(term);
        const matchesBoq = minMetres.some(
          (m) =>
            String(m.itemCode || '').toLowerCase().includes(term) ||
            String(m.description || '').toLowerCase().includes(term) ||
            String(m.locationNote || '').toLowerCase().includes(term),
        );
        if (!matchesHeader && !matchesBoq) return;
      }
    }

    minuteMap.set(minRow.id, minRow);
    includedMinutes.push(minRow);
  });

  // 2. Collect all eligible metre rows and build available price lists
  const plAvailabilityMap = new Map<
    string,
    { id: string; title: string; rowCount: number }
  >();
  const eligibleMetres: MetreRow[] = [];

  metres.forEach((m) => {
    if (m.projectId !== selectedProjectId) return;
    if ((m as any).isArchived) return;
    if (!checkItemVisibility(m, 'metre')) return;
    if (!m.minuteId || !minuteMap.has(m.minuteId)) return;

    const code = String(m.itemCode || '---').trim();
    const hInfo =
      isCbs && cbsResolver
        ? cbsResolver.resolveItem(code, m.description, m.wbsTitle, (m as any).cbsNodeId)
        : undefined;
    const effPlId =
      isCbs && hInfo
        ? hInfo.rootId
        : resolveMetrePriceListId(m, estimatePriceListByCode, defaultPlId);
    const effPlTitle =
      isCbs && hInfo
        ? hInfo.rootTitle.includes(hInfo.rootCode)
          ? hInfo.rootTitle
          : `${hInfo.rootCode} — ${hInfo.rootTitle}`
        : getPriceListDisplayTitle(project, effPlId);

    const existingPl = plAvailabilityMap.get(effPlId) || {
      id: effPlId,
      title: effPlTitle,
      rowCount: 0,
    };
    existingPl.rowCount += 1;
    plAvailabilityMap.set(effPlId, existingPl);

    if (
      config.priceListFilter &&
      config.priceListFilter !== 'ALL' &&
      effPlId !== config.priceListFilter
    ) {
      return;
    }

    eligibleMetres.push(m);
  });

  const availablePriceLists = Array.from(plAvailabilityMap.values()).sort((a, b) =>
    a.title.localeCompare(b.title, 'fa'),
  );
  const hasMultiplePriceLists = !isCbs && availablePriceLists.length > 1;

  // Sort eligible metres deterministically: PriceList -> Chapter -> Minute Number -> Code
  const sortedMetres = [...eligibleMetres].sort((a, b) => {
    const plA = resolveMetrePriceListId(a, estimatePriceListByCode, defaultPlId);
    const plB = resolveMetrePriceListId(b, estimatePriceListByCode, defaultPlId);
    if (plA !== plB) return plA.localeCompare(plB);
    const chA = extractChapterFromRowCode(a.itemCode) || '00';
    const chB = extractChapterFromRowCode(b.itemCode) || '00';
    if (chA !== chB) return chA.localeCompare(chB, undefined, { numeric: true });
    const minA = minuteMap.get(a.minuteId || '')?.number || '';
    const minB = minuteMap.get(b.minuteId || '')?.number || '';
    const minCmp = String(minA).localeCompare(String(minB), undefined, {
      numeric: true,
    });
    if (minCmp !== 0) return minCmp;
    return String(a.itemCode || '').localeCompare(String(b.itemCode || ''), undefined, {
      numeric: true,
    });
  });

  // 3. Build Detailed Rows AND Aggregated Items grouped by PriceList -> Chapter
  const basePolicyAllowed = isUnbudgetedBasePriceListAllowed(project);
  const allDetailedRows: CumulativeMetreDetailedRow[] = [];

  interface TempChapterBucket {
    priceListId: string;
    priceListTitle: string;
    chapterCode: string;
    chapterTitle: string;
    chapterCoeff: number;
    aggMap: Map<
      string,
      CumulativeMetreAggregatedItem & { minuteSet: Set<string> }
    >;
    detailedRows: CumulativeMetreDetailedRow[];
    rawTotal: number;
    coeffTotal: number;
    contractorCoeffTotal: number;
    estimateCoeffTotal: number;
  }

  const plGroupMap = new Map<
    string,
    {
      priceListId: string;
      priceListTitle: string;
      chaptersMap: Map<string, TempChapterBucket>;
      rawTotal: number;
      coeffTotal: number;
      contractorCoeffTotal: number;
      estimateCoeffTotal: number;
    }
  >();

  let totalRaw = 0;
  let totalWithCoeff = 0;
  let payableRaw = 0;
  let payableWithCoeff = 0;
  let heldNewPriceCount = 0;
  let heldNewPriceRaw = 0;
  let heldNewPriceWithCoeff = 0;
  let totalContractorWithCoeff = 0;
  let deductionRowCount = 0;
  let hasAudit = false;

  const shouldHoldUnapproved =
    !isCbs && isBlockUnapprovedNewPricesInStatementsEnabled(project);

  sortedMetres.forEach((m) => {
    const parentMinute = minuteMap.get(m.minuteId || '');
    const code = String(m.itemCode || '---').trim();
    const hInfo =
      isCbs && cbsResolver
        ? cbsResolver.resolveItem(code, m.description, m.wbsTitle, (m as any).cbsNodeId)
        : undefined;
    const isPercentBasis =
      isCbs && cbsResolver ? cbsResolver.isRowPercentBasis(m, hInfo) : false;

    const effPlId =
      isCbs && hInfo
        ? hInfo.rootId
        : resolveMetrePriceListId(m, estimatePriceListByCode, defaultPlId);
    const effPlTitle =
      isCbs && hInfo
        ? hInfo.rootTitle.includes(hInfo.rootCode)
          ? hInfo.rootTitle
          : `${hInfo.rootCode} — ${hInfo.rootTitle}`
        : getPriceListDisplayTitle(project, effPlId);

    const chapterCode =
      isCbs && hInfo
        ? hInfo.headingCode
        : extractChapterFromRowCode(code) || '00';
    const chapterTitle =
      isCbs && hInfo
        ? hInfo.headingTitle.includes(hInfo.headingCode)
          ? hInfo.headingTitle
          : `${hInfo.headingCode} — ${hInfo.headingTitle}`
        : chapterCode === '00'
          ? 'اقلام عمومی / بدون فصل'
          : `فصل ${chapterCode}`;

    const resolvedType = resolveEstimateItemType(
      {
        code,
        itemCode: code,
        itemType: m.itemType,
        description: m.description,
        independentCoefficient: m.independentCoefficient,
        priceListId: effPlId,
      },
      findPriceListItem,
    );

    // Determine contractual origin tag BEFORE computing multipliers so custom unbudgeted base coeff applies accurately
    const compKey = `${effPlId}::${code}`;
    const hasEstimate =
      estimateQtyByComposite.has(compKey) ||
      estimateQtyByCode.has(code) ||
      Boolean(isCbs && hInfo);
    const rawEstimateQty = estimateQtyByComposite.has(compKey)
      ? estimateQtyByComposite.get(compKey)!
      : estimateQtyByCode.has(code)
        ? estimateQtyByCode.get(code)!
        : isCbs && hInfo && Number((hInfo as any).leafNode?.quantity || 0) > 0
          ? Number((hInfo as any).leafNode.quantity)
          : null;
    // For CBS percent-basis rows (e.g. 40% out of 100%), compare against 100% rather than 1 package unit
    const estimateQty = isCbs && isPercentBasis ? 100 : rawEstimateQty;

    let originTag: CumulativeMetreOriginTag = 'CONTRACT_ESTIMATE';
    let originLabel = 'برآورد پیمان';
    if (!hasEstimate && !isCbs) {
      const baseHit = findMatchingBasePriceListItem(project, code, effPlId);
      if (baseHit && basePolicyAllowed) {
        originTag = 'BASE_PRICE_LIST';
        originLabel = 'فهرست‌بهای پایه (مجاز)';
      } else {
        originTag = 'EXTRA_UNBUDGETED';
        originLabel = 'خارج از برآورد';
      }
    }

    const multObj = getMultipliers(code, resolvedType, m.independentCoefficient, {
      isUnbudgetedBasePriceListItem:
        originTag === 'BASE_PRICE_LIST' && resolvedType === 'NORMAL',
      priceListId: m.priceListId,
      cbsNodeId: (m as any).cbsNodeId,
    });
    const effectiveMultiplier = multObj.total;
    const chapterCoeff = isCbs ? 1 : multObj.chapterCoeff || 1;
    const unitPrice = Number(getRowEffectivePrice(m)) || 0;
    const finalQty = Number(m.partialTotal) || 0;
    const contractorQty =
      m.contractorTotal !== undefined ? Number(m.contractorTotal) : finalQty;
    const rowHasAudit =
      m.consultantTotal !== undefined ||
      m.employerTotal !== undefined ||
      Math.abs(contractorQty - finalQty) > 0.0001;
    if (rowHasAudit) hasAudit = true;

    const isDeduction = finalQty < 0;
    if (isDeduction) deductionRowCount += 1;

    const rawAmount = finalQty * unitPrice;
    const coeffAmount = rawAmount * effectiveMultiplier;
    const contractorCoeffAmount = contractorQty * unitPrice * effectiveMultiplier;
    const auditDiffAmount = coeffAmount - contractorCoeffAmount;

    totalRaw += rawAmount;
    totalWithCoeff += coeffAmount;
    totalContractorWithCoeff += contractorCoeffAmount;

    const isHeldForNewPrice =
      shouldHoldUnapproved &&
      isMetreRowUnapprovedNewPrice({
        row: m,
        estimates,
        variations,
        project,
        projectId: selectedProjectId,
      });

    if (isHeldForNewPrice) {
      heldNewPriceCount += 1;
      heldNewPriceRaw += rawAmount;
      heldNewPriceWithCoeff += coeffAmount;
    } else {
      payableRaw += rawAmount;
      payableWithCoeff += coeffAmount;
    }

    const formattedFinalValue =
      isCbs && cbsResolver
        ? cbsResolver.formatValue(finalQty, isPercentBasis, m.unit, true)
        : formatFaNumber(finalQty, 2);

    const detailedRow: CumulativeMetreDetailedRow = {
      row: m,
      minuteNumber: parentMinute?.number || '---',
      minuteDate: parentMinute?.date || '---',
      minuteWorkflowLabel: parentMinute
        ? WorkflowService.getStatusLabel(parentMinute as any) || 'ثبت‌شده'
        : 'ثبت‌شده',
      minuteLocation: parentMinute?.location || m.locationNote || '',
      priceListId: effPlId,
      priceListTitle: effPlTitle,
      chapterCode,
      chapterTitle,
      code,
      description: String(m.description || '---').trim(),
      unit: String(m.unit || (isCbs && isPercentBasis ? 'درصد' : '---')).trim(),
      resolvedType,
      resolvedTypeLabel: getItemTypeFormalLabel(resolvedType),
      count: Number(m.count) || 0,
      length: Number(m.length) || 0,
      width: Number(m.width) || 0,
      height: Number(m.height) || 0,
      metreMultiplier: Number(m.multiplier) || 1,
      finalQty,
      contractorQty,
      hasAudit: rowHasAudit,
      isDeduction,
      unitPrice,
      effectiveMultiplier,
      rawAmount,
      coeffAmount,
      contractorCoeffAmount,
      auditDiffAmount,
      originTag,
      originLabel,
      isPercentBasis,
      formattedFinalValue,
    };
    allDetailedRows.push(detailedRow);

    // Put into PriceList -> Chapter group
    let plGroup = plGroupMap.get(effPlId);
    if (!plGroup) {
      plGroup = {
        priceListId: effPlId,
        priceListTitle: effPlTitle,
        chaptersMap: new Map(),
        rawTotal: 0,
        coeffTotal: 0,
        contractorCoeffTotal: 0,
        estimateCoeffTotal: 0,
      };
      plGroupMap.set(effPlId, plGroup);
    }
    plGroup.rawTotal += rawAmount;
    plGroup.coeffTotal += coeffAmount;
    plGroup.contractorCoeffTotal += contractorCoeffAmount;

    let chGroup = plGroup.chaptersMap.get(chapterCode);
    if (!chGroup) {
      chGroup = {
        priceListId: effPlId,
        priceListTitle: effPlTitle,
        chapterCode,
        chapterTitle,
        chapterCoeff,
        aggMap: new Map(),
        detailedRows: [],
        rawTotal: 0,
        coeffTotal: 0,
        contractorCoeffTotal: 0,
        estimateCoeffTotal: 0,
      };
      plGroup.chaptersMap.set(chapterCode, chGroup);
    }
    chGroup.detailedRows.push(detailedRow);
    chGroup.rawTotal += rawAmount;
    chGroup.coeffTotal += coeffAmount;
    chGroup.contractorCoeffTotal += contractorCoeffAmount;

    // Aggregate per (effPlId, code) — for STARRED/INVOICE without unique code, include description
    const aggKey =
      code && code !== '---'
        ? `${effPlId}::${code}`
        : `${effPlId}::${code}::${detailedRow.description}`;
    let agg = chGroup.aggMap.get(aggKey);
    if (!agg) {
      const estCoeff =
        estimateCoeffByComposite.get(compKey) ||
        estimateCoeffByCode.get(code) ||
        (isCbs && hInfo ? Number((hInfo as any).leafBudget || 0) : 0);
      if (estCoeff > 0) {
        chGroup.estimateCoeffTotal += estCoeff;
        plGroup.estimateCoeffTotal += estCoeff;
      }
      agg = {
        key: aggKey,
        priceListId: effPlId,
        priceListTitle: effPlTitle,
        chapterCode,
        chapterTitle,
        code,
        description: detailedRow.description,
        unit: detailedRow.unit,
        resolvedType,
        resolvedTypeLabel: detailedRow.resolvedTypeLabel,
        rowCount: 0,
        deductionCount: 0,
        minuteNumbers: [],
        minuteSet: new Set<string>(),
        totalQty: 0,
        contractorQty: 0,
        auditDiffQty: 0,
        hasAudit: false,
        estimateQty,
        remainingQty: null,
        consumptionPct: null,
        isOverEstimate: false,
        originTag,
        originLabel,
        unitPrice,
        effectiveMultiplier,
        rawAmount: 0,
        coeffAmount: 0,
        contractorCoeffAmount: 0,
        auditDiffAmount: 0,
        isPercentBasis,
      };
      chGroup.aggMap.set(aggKey, agg);
    }

    agg.rowCount += 1;
    if (isDeduction) agg.deductionCount += 1;
    if (parentMinute?.number) agg.minuteSet.add(String(parentMinute.number));
    agg.totalQty += finalQty;
    agg.contractorQty += contractorQty;
    if (rowHasAudit) agg.hasAudit = true;
    agg.rawAmount += rawAmount;
    agg.coeffAmount += coeffAmount;
    agg.contractorCoeffAmount += contractorCoeffAmount;
    agg.auditDiffAmount += auditDiffAmount;
  });

  // 4. Finalize aggregated items, consumption %, and chapter/book summaries
  const denomForShare = Math.abs(totalWithCoeff) > 0 ? Math.abs(totalWithCoeff) : 1;
  const allAggregatedItems: CumulativeMetreAggregatedItem[] = [];
  const chapterSummary: CumulativeMetreChapterGroup[] = [];
  let overEstimateItemCount = 0;
  let baseFallbackItemCount = 0;
  let extraUnbudgetedItemCount = 0;

  const priceLists: CumulativeMetrePriceListGroup[] = Array.from(plGroupMap.values())
    .sort((a, b) => a.priceListTitle.localeCompare(b.priceListTitle, 'fa'))
    .map((pl) => {
      let plUniqueItems = 0;
      let plRowCount = 0;

      const chapters: CumulativeMetreChapterGroup[] = Array.from(
        pl.chaptersMap.values(),
      )
        .sort((a, b) =>
          a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true }),
        )
        .map((ch) => {
          const aggregatedItems: CumulativeMetreAggregatedItem[] = Array.from(
            ch.aggMap.values(),
          )
            .sort((a, b) =>
              a.code.localeCompare(b.code, undefined, { numeric: true }),
            )
            .map(({ minuteSet, ...item }) => {
              const minuteNumbers = Array.from(minuteSet).sort((a, b) =>
                a.localeCompare(b, undefined, { numeric: true }),
              );
              const auditDiffQty = item.totalQty - item.contractorQty;
              const effectiveUnitPrice =
                Math.abs(item.totalQty) > 0.00001
                  ? item.rawAmount / item.totalQty
                  : item.unitPrice;
              const effectiveMult =
                Math.abs(item.rawAmount) > 0.00001
                  ? item.coeffAmount / item.rawAmount
                  : item.effectiveMultiplier;

              let remainingQty: number | null = null;
              let consumptionPct: number | null = null;
              let isOverEstimate = false;

              if (item.estimateQty !== null && item.estimateQty > 0) {
                remainingQty = item.estimateQty - item.totalQty;
                consumptionPct = (item.totalQty / item.estimateQty) * 100;
                isOverEstimate = item.totalQty > item.estimateQty + 0.0001;
              }
              if (isOverEstimate) overEstimateItemCount += 1;
              if (item.originTag === 'BASE_PRICE_LIST') baseFallbackItemCount += 1;
              if (item.originTag === 'EXTRA_UNBUDGETED') extraUnbudgetedItemCount += 1;

              const formattedTotalValue =
                isCbs && cbsResolver
                  ? cbsResolver.formatValue(item.totalQty, Boolean(item.isPercentBasis), item.unit, true)
                  : formatFaNumber(item.totalQty, 2);

              const finalized: CumulativeMetreAggregatedItem = {
                ...item,
                minuteNumbers,
                auditDiffQty,
                unitPrice: effectiveUnitPrice,
                effectiveMultiplier: effectiveMult,
                remainingQty,
                consumptionPct,
                isOverEstimate,
                formattedTotalValue,
              };
              allAggregatedItems.push(finalized);
              return finalized;
            });

          plUniqueItems += aggregatedItems.length;
          plRowCount += ch.detailedRows.length;

          const finalizedCh: CumulativeMetreChapterGroup = {
            priceListId: ch.priceListId,
            priceListTitle: ch.priceListTitle,
            chapterCode: ch.chapterCode,
            chapterTitle: ch.chapterTitle,
            chapterCoeff: ch.chapterCoeff,
            aggregatedItems,
            detailedRows: ch.detailedRows,
            uniqueItemCount: aggregatedItems.length,
            rowCount: ch.detailedRows.length,
            rawTotal: ch.rawTotal,
            coeffTotal: ch.coeffTotal,
            contractorCoeffTotal: ch.contractorCoeffTotal,
            estimateCoeffTotal: ch.estimateCoeffTotal,
            sharePercent: (ch.coeffTotal / denomForShare) * 100,
          };
          chapterSummary.push(finalizedCh);
          return finalizedCh;
        });

      return {
        priceListId: pl.priceListId,
        priceListTitle: pl.priceListTitle,
        chapters,
        uniqueItemCount: plUniqueItems,
        rowCount: plRowCount,
        rawTotal: pl.rawTotal,
        coeffTotal: pl.coeffTotal,
        contractorCoeffTotal: pl.contractorCoeffTotal,
        estimateCoeffTotal: pl.estimateCoeffTotal,
      };
    });

  const avgMultiplier = Math.abs(totalRaw) > 0 ? totalWithCoeff / totalRaw : 1;
  const totalAuditDiff = totalWithCoeff - totalContractorWithCoeff;
  const signatories = resolveAggregatedSignatories(
    includedMinutes,
    project,
    config.includeDigitalSignatures,
  );

  return {
    isCbs,
    hasMultiplePriceLists,
    availablePriceLists,
    priceLists,
    chapterSummary,
    allAggregatedItems,
    allDetailedRows,
    includedMinutes,
    includedMinuteCount: includedMinutes.length,
    excludedRejectedMinuteCount,
    uniqueItemCount: allAggregatedItems.length,
    totalRowCount: allDetailedRows.length,
    deductionRowCount,
    totalRaw,
    totalWithCoeff,
    payableRaw,
    payableWithCoeff,
    heldNewPriceCount,
    heldNewPriceRaw,
    heldNewPriceWithCoeff,
    totalContractorWithCoeff,
    totalAuditDiff,
    hasAudit,
    avgMultiplier,
    totalContractEstimateCoeff,
    overEstimateItemCount,
    baseFallbackItemCount,
    extraUnbudgetedItemCount,
    signatories,
  };
};

export const buildOfficialCumulativeMetreReportParts = (
  project: Project | undefined,
  data: CumulativeMetreComputedData,
  config: CumulativeMetreReportConfig,
): OfficialEstimateReportParts => {
  const isCbs = data.isCbs || isBreakdownContractProject(project);
  const currency = project?.currency || 'ریال';
  const contractNo = project?.contractNumber || '---';
  const docCode = `PMIS-CUMMETRE-${(contractNo !== '---' ? contractNo : project?.id || '001').replace(/\s+/g, '-')}`;
  const isAggregated = config.viewMode === 'AGGREGATED_ITEMS';

  const reportTitle = isCbs
    ? isAggregated
      ? 'گزارش تجمعی کارکرد کل پروژه (تجمیع ردیف‌های ساختار شکست)'
      : 'دفترچه ریز کارکرد کل صورت‌جلسات ساختار شکست پیمان'
    : isAggregated
      ? 'گزارش تجمعی ریزمتره کل پروژه (تجمیع به تفکیک دفترچه، فصل و کد آیتم)'
      : 'دفترچه ریز کامل متره کل پروژه (به تفکیک دفترچه، فصل و صورت‌جلسه)';

  const subTitle = isCbs
    ? `گزارش رسمی دفتر فنی (${getBreakdownContractTypeLabel(project)}) — تجمیع مقادیر و مبالغ کارکرد تاییدشده صورت‌جلسات`
    : 'گزارش رسمی دفتر فنی — تراز مقادیر اجرایی، مقایسه با برآورد پیمان و جمع ریالی به تفکیک دفترچه و فصل (بدون جمع جبری واحدهای ناهمگون)';

  const scopeParts: string[] = [];
  scopeParts.push(
    config.scopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
      ? config.activeFiltersSummary
      : 'کل صورت‌جلسات مجاز پروژه',
  );
  if (config.workflowFilter === 'APPROVED_ONLY') scopeParts.push('فقط صورت‌جلسات تایید نهایی');
  else if (config.workflowFilter === 'IN_REVIEW_AND_APPROVED')
    scopeParts.push('صورت‌جلسات قطعی و در جریان');
  else scopeParts.push('همه صورت‌جلسات معتبر (بدون مردود)');

  if (config.priceListFilter && config.priceListFilter !== 'ALL') {
    const chosenPl = data.availablePriceLists.find((p) => p.id === config.priceListFilter);
    if (chosenPl) scopeParts.push(`دفترچه: ${chosenPl.title}`);
  }

  let sectionNum = 1;
  const contractBudgetSafe =
    data.totalContractEstimateCoeff > 0
      ? data.totalContractEstimateCoeff
      : Number(project?.initialBudget || 0);
  const financialConsumptionPct =
    contractBudgetSafe > 0 ? (data.totalWithCoeff / contractBudgetSafe) * 100 : 0;

  const controlNotes: string[] = [];
  if (data.excludedRejectedMinuteCount > 0) {
    controlNotes.push(
      `${formatFaNumber(data.excludedRejectedMinuteCount)} صورت‌جلسه عودت‌داده‌شده به‌صورت خودکار از محاسبات تجمعی حذف شده است.`,
    );
  }
  if (data.overEstimateItemCount > 0 && !isCbs) {
    controlNotes.push(
      `${formatFaNumber(data.overEstimateItemCount)} آیتم دارای تجاوز از مقدار برآورد پیمان است.`,
    );
  }
  if (data.baseFallbackItemCount > 0 && !isCbs) {
    controlNotes.push(
      `${formatFaNumber(data.baseFallbackItemCount)} آیتم از فهرست‌بهای پایه قرارداد (خارج از برآورد اولیه و مجاز قراردادی) اجرا شده است.`,
    );
  }

  // 1. Executive KPI Summary
  const kpiHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sectionNum++)}. تراز کل تجمعی ${isCbs ? 'کارکرد' : 'ریزمتره'} پروژه</div>
      <table class="formal-table summary-kpi-table">
        <thead>
          <tr>
            <th>صورت‌جلسات مبنا</th>
            <th>تعداد آیتم یکتا</th>
            <th>تعداد کل ردیف متره</th>
            ${
              isCbs
                ? `
                  <th>جمع کل کارکرد (${escapeHtml(currency)})</th>
                  <th>درصد تحقق مالی از پیمان</th>
                `
                : `
                  <th>جمع پایه / خام (${escapeHtml(currency)})</th>
                  <th>ضریب موثر میانگین</th>
                  <th>جمع کل با ضرایب (${escapeHtml(currency)})</th>
                  <th>نسبت به برآورد پیمان</th>
                `
            }
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell strong">${formatFaNumber(data.includedMinuteCount)}</td>
            <td class="num-cell strong">${formatFaNumber(data.uniqueItemCount)}</td>
            <td class="num-cell strong">${formatFaNumber(data.totalRowCount)}${data.deductionRowCount > 0 ? ` (${formatFaNumber(data.deductionRowCount)} کسر)` : ''}</td>
            ${
              isCbs
                ? `
                  <td class="num-cell strong">${formatFaCurrency(data.totalWithCoeff)}</td>
                  <td class="num-cell strong">${contractBudgetSafe > 0 ? `${formatFaNumber(financialConsumptionPct, 1)}٪` : '---'}</td>
                `
                : `
                  <td class="num-cell strong">${formatFaCurrency(data.totalRaw)}</td>
                  <td class="num-cell">${formatFaNumber(data.avgMultiplier, 4)}</td>
                  <td class="num-cell strong">${formatFaCurrency(data.totalWithCoeff)}</td>
                  <td class="num-cell strong">${contractBudgetSafe > 0 ? `${formatFaNumber(financialConsumptionPct, 1)}٪` : '---'}</td>
                `
            }
          </tr>
        </tbody>
      </table>
      ${
        !isCbs && data.heldNewPriceCount > 0
          ? `<div style="margin-top: 5px; font-size: 7.5pt; color: #9f1239; background: #fff1f2; border: 1px solid #fecdd3; border-radius: 4px; padding: 5px 8px;"><strong>تفکیک قراردادی پرداخت (معلق قیمت جدید):</strong> مبلغ قابل پرداخت فعلی در صورت‌وضعیت: <strong class="num-inline">${formatFaCurrency(data.payableWithCoeff)}</strong> ${escapeHtml(currency)} (خام: <span class="num-inline">${formatFaCurrency(data.payableRaw)}</span>) &nbsp;|&nbsp; مبلغ معلق تا تصویب قیمت جدید (${formatFaNumber(data.heldNewPriceCount)} ردیف): <strong class="num-inline">${formatFaCurrency(data.heldNewPriceWithCoeff)}</strong> ${escapeHtml(currency)} (خام: <span class="num-inline">${formatFaCurrency(data.heldNewPriceRaw)}</span>)</div>`
          : ''
      }
      ${
        controlNotes.length > 0
          ? `<div style="margin-top: 5px; font-size: 7.4pt; color: #78350f; background: #fffbeb; border: 1px solid #fde68a; border-radius: 4px; padding: 4px 8px;">یادداشت کنترلی: ${controlNotes.map(escapeHtml).join(' | ')}</div>`
          : ''
      }
      ${isCbs ? buildCostPlusTermsNoteHtml(project) : ''}
    </section>
  `;

  // 2. Chapter Summary Table
  const chapterSummaryHtml =
    config.includeChapterSummary && data.chapterSummary.length > 0
      ? `
    <section class="keep-together block-gap">
      <div class="section-bar">${formatFaNumber(sectionNum++)}. ${
        isCbs
          ? 'خلاصه تجمعی کارکرد به تفکیک سرفصل‌های ساختار شکست'
          : 'خلاصه مالی تجمعی ریزمتره به تفکیک دفترچه و فصل فهرست‌بها'
      }</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            ${data.hasMultiplePriceLists ? `<th style="width: 22%; text-align: right;">دفترچه / رشته</th>` : ''}
            <th style="text-align: right;">${isCbs ? 'سرفصل ساختار شکست' : 'فصل فهرست‌بها'}</th>
            <th style="width: 9%;">آیتم یکتا</th>
            <th style="width: 9%;">ردیف متره</th>
            ${
              isCbs
                ? `<th style="width: 22%;">جمع کل کارکرد (${escapeHtml(currency)})</th>`
                : `
                  <th style="width: 17%;">جمع پایه / خام (${escapeHtml(currency)})</th>
                  <th style="width: 18%;">جمع با ضرایب (${escapeHtml(currency)})</th>
                `
            }
            <th style="width: 9%;">سهم ریالی</th>
          </tr>
        </thead>
        <tbody>
          ${data.chapterSummary
            .map(
              (ch, idx) => `
            <tr>
              <td class="num-cell">${formatFaNumber(idx + 1)}</td>
              ${
                data.hasMultiplePriceLists
                  ? `<td style="text-align: right;">${escapeHtml(ch.priceListTitle)}</td>`
                  : ''
              }
              <td style="text-align: right; font-weight: 700;">${escapeHtml(ch.chapterTitle)}</td>
              <td class="num-cell">${formatFaNumber(ch.uniqueItemCount)}</td>
              <td class="num-cell">${formatFaNumber(ch.rowCount)}</td>
              ${
                isCbs
                  ? `<td class="num-cell strong">${formatFaCurrency(ch.coeffTotal)}</td>`
                  : `
                    <td class="num-cell">${formatFaCurrency(ch.rawTotal)}</td>
                    <td class="num-cell strong">${formatFaCurrency(ch.coeffTotal)}</td>
                  `
              }
              <td class="num-cell">${formatFaNumber(ch.sharePercent, 1)}٪</td>
            </tr>
          `,
            )
            .join('')}
        </tbody>
        <tfoot class="subtotal-footer">
          <tr class="grand-row">
            <td colspan="${data.hasMultiplePriceLists ? 3 : 2}" style="text-align: left;">جمع کل تجمعی پروژه:</td>
            <td class="num-cell">${formatFaNumber(data.uniqueItemCount)}</td>
            <td class="num-cell">${formatFaNumber(data.totalRowCount)}</td>
            ${
              isCbs
                ? `<td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>`
                : `
                  <td class="num-cell">${formatFaCurrency(data.totalRaw)}</td>
                  <td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>
                `
            }
            <td class="num-cell">۱۰۰٫۰٪</td>
          </tr>
        </tfoot>
      </table>
    </section>
  `
      : '';

  // 3. Detailed / Aggregated Tables grouped by PriceList -> Chapter
  const showEstimateCols = config.includeEstimateComparison && !isCbs;
  const showAuditCols = config.includeAuditColumns && data.hasAudit;
  const showDimCols = config.includeDimensions && !isCbs && !isAggregated;

  const tablesHtml =
    data.priceLists.length === 0
      ? `<div class="empty-box">هیچ ردیف ریزمتره‌ای با فیلترهای انتخاب‌شده یافت نشد.</div>`
      : data.priceLists
          .map((pl) => {
            const plBanner = `
              <div class="section-bar" style="margin-top: 10px;">
                ${formatFaNumber(sectionNum++)}. ${escapeHtml(pl.priceListTitle)} — (${formatFaNumber(pl.uniqueItemCount)} آیتم یکتا / ${formatFaNumber(pl.rowCount)} ردیف متره)
              </div>
            `;

            const chaptersHtml = pl.chapters
              .map((ch) => {
                if (isAggregated) {
                  // Aggregated Item-by-Item View (NO heterogeneous unit summation in footer!)
                  const colCountBeforeMoney =
                    5 + (showEstimateCols ? 2 : 0) + (showAuditCols ? 1 : 0);

                  return `
                    <div class="block-gap" style="margin-top: 6px;">
                      <div style="font-size: 8.2pt; font-weight: 800; color: #1e293b; background: #f1f5f9; border: 1px solid #cbd5e1; border-bottom: 0; padding: 4px 8px; display: flex; justify-content: space-between;">
                        <span>${escapeHtml(ch.chapterTitle)}${!isCbs && Math.abs(ch.chapterCoeff - 1) > 0.0001 ? ` (ضریب فصل: ${formatFaNumber(ch.chapterCoeff, 3)})` : ''}</span>
                        <span style="font-weight: 700; color: #475569;">${formatFaNumber(ch.uniqueItemCount)} آیتم | ${formatFaNumber(ch.rowCount)} ردیف</span>
                      </div>
                      <table class="formal-table detail-table">
                        <thead>
                          <tr>
                            <th style="width: 3.5%;">ردیف</th>
                            <th style="width: 8%;">کد آیتم</th>
                            <th style="text-align: right;">شرح ردیف و صورت‌جلسات مرجع</th>
                            <th style="width: 5.5%;">واحد</th>
                            <th style="width: 8%;">مقدار تجمعی</th>
                            ${
                              showEstimateCols
                                ? `
                                  <th style="width: 7.5%;">مقدار برآورد</th>
                                  <th style="width: 6.5%;">درصد جذب</th>
                                `
                                : ''
                            }
                            ${showAuditCols ? `<th style="width: 7.5%;">ادعای پیمانکار</th>` : ''}
                            <th style="width: 9.5%;">بهای واحد (${escapeHtml(currency)})</th>
                            ${
                              isCbs
                                ? `<th style="width: 11.5%;">جمع کارکرد (${escapeHtml(currency)})</th>`
                                : `
                                  <th style="width: 10.5%;">مبلغ پایه (${escapeHtml(currency)})</th>
                                  <th style="width: 6%;">ضریب</th>
                                  <th style="width: 11.5%;">مبلغ با ضرایب (${escapeHtml(currency)})</th>
                                `
                            }
                          </tr>
                        </thead>
                        <tbody>
                          ${ch.aggregatedItems
                            .map((item, idx) => {
                              const minsPreview =
                                item.minuteNumbers.length > 6
                                  ? `${item.minuteNumbers.slice(0, 6).join('، ')} و ${formatFaNumber(item.minuteNumbers.length - 6)} مورد دیگر`
                                  : item.minuteNumbers.join('، ');
                              const metaNotes: string[] = [];
                              if (minsPreview) {
                                metaNotes.push(
                                  `ص.ج: ${escapeHtml(minsPreview)} (${formatFaNumber(item.rowCount)} ردیف)`,
                                );
                              }
                              if (item.originTag !== 'CONTRACT_ESTIMATE') {
                                metaNotes.push(escapeHtml(item.originLabel));
                              }
                              if (item.deductionCount > 0) {
                                metaNotes.push(
                                  `دارای ${formatFaNumber(item.deductionCount)} ردیف کاهشی/اصلاحی`,
                                );
                              }
                              const pctText =
                                item.consumptionPct !== null
                                  ? `${formatFaNumber(item.consumptionPct, 1)}٪`
                                  : '---';
                              const rowBgStyle =
                                item.totalQty < 0
                                  ? ' style="color: #991b1b; background: #fef2f2;"'
                                  : item.isOverEstimate
                                    ? ' style="background: #fffbeb;"'
                                    : '';

                              return `
                                <tr${rowBgStyle}>
                                  <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                                  <td class="num-cell strong" dir="ltr">${escapeHtml(item.code)}</td>
                                  <td class="desc-cell">
                                    <div>${escapeHtml(item.description)}</div>
                                    ${
                                      metaNotes.length > 0
                                        ? `<div class="row-subnote">${metaNotes.join(' | ')}</div>`
                                        : ''
                                    }
                                  </td>
                                  <td class="center-cell">${escapeHtml(item.unit)}</td>
                                  <td class="num-cell strong" dir="ltr">${item.formattedTotalValue || formatFaNumber(item.totalQty, 2)}</td>
                                  ${
                                    showEstimateCols
                                      ? `
                                        <td class="num-cell" dir="ltr">${item.estimateQty !== null ? formatFaNumber(item.estimateQty, 2) : '---'}</td>
                                        <td class="num-cell${item.isOverEstimate ? ' strong' : ''}" style="${item.isOverEstimate ? 'color:#b45309;' : ''}">${pctText}</td>
                                      `
                                      : ''
                                  }
                                  ${
                                    showAuditCols
                                      ? `<td class="num-cell" dir="ltr">${item.hasAudit ? formatFaNumber(item.contractorQty, 2) : '---'}</td>`
                                      : ''
                                  }
                                  <td class="num-cell">${formatFaCurrency(item.unitPrice)}</td>
                                  ${
                                    isCbs
                                      ? `<td class="num-cell strong">${formatFaCurrency(item.coeffAmount)}</td>`
                                      : `
                                        <td class="num-cell">${formatFaCurrency(item.rawAmount)}</td>
                                        <td class="num-cell">${formatFaNumber(item.effectiveMultiplier, 3)}</td>
                                        <td class="num-cell strong">${formatFaCurrency(item.coeffAmount)}</td>
                                      `
                                  }
                                </tr>
                              `;
                            })
                            .join('')}
                        </tbody>
                        <tfoot class="subtotal-footer">
                          <tr class="subtotal-row">
                            <td colspan="${colCountBeforeMoney}" style="text-align: left;">جمع ریالی ${escapeHtml(ch.chapterTitle)} (${formatFaNumber(ch.uniqueItemCount)} آیتم یکتا / ${formatFaNumber(ch.rowCount)} ردیف):</td>
                            <td class="center-cell">---</td>
                            ${
                              isCbs
                                ? `<td class="num-cell strong">${formatFaCurrency(ch.coeffTotal)}</td>`
                                : `
                                  <td class="num-cell">${formatFaCurrency(ch.rawTotal)}</td>
                                  <td class="center-cell">---</td>
                                  <td class="num-cell strong">${formatFaCurrency(ch.coeffTotal)}</td>
                                `
                            }
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  `;
                }

                // Detailed Book View (grouped by PriceList -> Chapter -> individual Riz Metreh rows with minute number & dimensions)
                const colCountBeforeUnitPrice =
                  6 + (showDimCols ? 5 : 0);
                return `
                  <div class="block-gap" style="margin-top: 6px;">
                    <div style="font-size: 8.2pt; font-weight: 800; color: #1e293b; background: #f1f5f9; border: 1px solid #cbd5e1; border-bottom: 0; padding: 4px 8px; display: flex; justify-content: space-between;">
                      <span>${escapeHtml(ch.chapterTitle)}</span>
                      <span style="font-weight: 700; color: #475569;">${formatFaNumber(ch.rowCount)} ردیف متره</span>
                    </div>
                    <table class="formal-table detail-table">
                      <thead>
                        <tr>
                          <th style="width: 3.5%;">ردیف</th>
                          <th style="width: 6.5%;">ش.ص.ج</th>
                          <th style="width: 7.5%;">کد آیتم</th>
                          <th style="text-align: right;">شرح عملیات و موقعیت</th>
                          <th style="width: 5%;">واحد</th>
                          ${
                            showDimCols
                              ? `
                                <th style="width: 4.5%;">تعداد</th>
                                <th style="width: 4.8%;">طول</th>
                                <th style="width: 4.8%;">عرض</th>
                                <th style="width: 4.8%;">ارتفاع</th>
                                <th style="width: 4.5%;">ضریب</th>
                              `
                              : ''
                          }
                          <th style="width: 7%;">مقدار جزئی</th>
                          <th style="width: 8.5%;">بهای واحد</th>
                          ${
                            isCbs
                              ? `<th style="width: 11%;">مبلغ کارکرد (${escapeHtml(currency)})</th>`
                              : `
                                <th style="width: 9.5%;">مبلغ پایه</th>
                                <th style="width: 10.5%;">مبلغ با ضرایب (${escapeHtml(currency)})</th>
                              `
                          }
                        </tr>
                      </thead>
                      <tbody>
                        ${ch.detailedRows
                          .map((r, idx) => {
                            const subParts: string[] = [];
                            if (r.minuteLocation) subParts.push(`موقعیت: ${escapeHtml(r.minuteLocation)}`);
                            if (r.minuteDate && r.minuteDate !== '---') subParts.push(`تاریخ: ${escapeHtml(r.minuteDate)}`);
                            if (r.isDeduction) subParts.push('کسر متره');
                            return `
                              <tr${r.isDeduction ? ' style="color: #991b1b; background: #fef2f2;"' : ''}>
                                <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                                <td class="num-cell strong">${escapeHtml(r.minuteNumber)}</td>
                                <td class="num-cell strong" dir="ltr">${escapeHtml(r.code)}</td>
                                <td class="desc-cell">
                                  <div>${escapeHtml(r.description)}</div>
                                  ${
                                    subParts.length > 0
                                      ? `<div class="row-subnote">${subParts.join(' | ')}</div>`
                                      : ''
                                  }
                                </td>
                                <td class="center-cell">${escapeHtml(r.unit)}</td>
                                ${
                                  showDimCols
                                    ? `
                                      <td class="num-cell">${r.count ? formatFaNumber(r.count, 2) : '---'}</td>
                                      <td class="num-cell">${r.length ? formatFaNumber(r.length, 2) : '---'}</td>
                                      <td class="num-cell">${r.width ? formatFaNumber(r.width, 2) : '---'}</td>
                                      <td class="num-cell">${r.height ? formatFaNumber(r.height, 2) : '---'}</td>
                                      <td class="num-cell">${Math.abs(r.metreMultiplier - 1) > 0.0001 ? formatFaNumber(r.metreMultiplier, 2) : '۱'}</td>
                                    `
                                    : ''
                                }
                                <td class="num-cell strong" dir="ltr">${r.formattedFinalValue || formatFaNumber(r.finalQty, 2)}</td>
                                <td class="num-cell">${formatFaCurrency(r.unitPrice)}</td>
                                ${
                                  isCbs
                                    ? `<td class="num-cell strong">${formatFaCurrency(r.coeffAmount)}</td>`
                                    : `
                                      <td class="num-cell">${formatFaCurrency(r.rawAmount)}</td>
                                      <td class="num-cell strong">${formatFaCurrency(r.coeffAmount)}</td>
                                    `
                                }
                              </tr>
                            `;
                          })
                          .join('')}
                      </tbody>
                      <tfoot class="subtotal-footer">
                        <tr class="subtotal-row">
                          <td colspan="${colCountBeforeUnitPrice}" style="text-align: left;">جمع ریالی ${escapeHtml(ch.chapterTitle)} (${formatFaNumber(ch.rowCount)} ردیف):</td>
                          <td class="center-cell">---</td>
                          ${
                            isCbs
                              ? `<td class="num-cell strong">${formatFaCurrency(ch.coeffTotal)}</td>`
                              : `
                                <td class="num-cell">${formatFaCurrency(ch.rawTotal)}</td>
                                <td class="num-cell strong">${formatFaCurrency(ch.coeffTotal)}</td>
                              `
                          }
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                `;
              })
              .join('');

            const plFooter =
              data.hasMultiplePriceLists
                ? `
                  <table class="formal-table compact-table" style="margin-top: 4px;">
                    <tbody>
                      <tr class="grand-row">
                        <td style="text-align: right; font-weight: 800;">جمع کل ${escapeHtml(pl.priceListTitle)} (${formatFaNumber(pl.uniqueItemCount)} آیتم یکتا / ${formatFaNumber(pl.rowCount)} ردیف)</td>
                        ${
                          isCbs
                            ? `<td class="num-cell strong" style="width: 24%;">${formatFaCurrency(pl.coeffTotal)} ${escapeHtml(currency)}</td>`
                            : `
                              <td class="num-cell" style="width: 22%;">پایه: ${formatFaCurrency(pl.rawTotal)}</td>
                              <td class="num-cell strong" style="width: 26%;">با ضرایب: ${formatFaCurrency(pl.coeffTotal)} ${escapeHtml(currency)}</td>
                            `
                        }
                      </tr>
                    </tbody>
                  </table>
                `
                : '';

            return `<section class="block-gap">${plBanner}${chaptersHtml}${plFooter}</section>`;
          })
          .join('');

  // 4. Grand Total Strip
  const grandStripHtml =
    data.totalRowCount > 0
      ? `
    <section class="keep-together block-gap" style="margin-top: 8px;">
      <table class="formal-table compact-table">
        <tbody>
          <tr class="grand-row">
            <td style="text-align: right; font-weight: 900;">جمع کل نهایی گزارش تجمعی ریزمتره پروژه (${formatFaNumber(data.includedMinuteCount)} صورت‌جلسه / ${formatFaNumber(data.uniqueItemCount)} آیتم یکتا / ${formatFaNumber(data.totalRowCount)} ردیف)</td>
            ${
              isCbs
                ? `<td class="num-cell strong" style="width: 26%;">${formatFaCurrency(data.totalWithCoeff)} ${escapeHtml(currency)}</td>`
                : `
                  <td class="num-cell" style="width: 22%;">جمع خام: ${formatFaCurrency(data.totalRaw)}</td>
                  <td class="num-cell strong" style="width: 26%;">جمع با ضرایب: ${formatFaCurrency(data.totalWithCoeff)} ${escapeHtml(currency)}</td>
                `
            }
          </tr>
        </tbody>
      </table>
    </section>
  `
      : '';

  const innerSectionsHtml = `
    ${kpiHtml}
    ${chapterSummaryHtml}
    ${tablesHtml}
    ${grandStripHtml}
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

export const exportCumulativeMetreCsv = (
  project: Project | undefined,
  data: CumulativeMetreComputedData,
  config: CumulativeMetreReportConfig,
): void => {
  const safeProj = (project?.title || 'project').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  const isCbs = data.isCbs || isBreakdownContractProject(project);

  if (config.viewMode === 'AGGREGATED_ITEMS') {
    if (isCbs) {
      const headers = [
        'ردیف',
        'بخش کلان ساختار شکست',
        'سرفصل ساختار شکست',
        'کد ساختار شکست',
        'شرح بسته کاری',
        'مبنا / واحد',
        'تعداد ردیف کارکرد',
        'صورت‌جلسات مرجع',
        'مقدار / درصد تجمعی',
        'ارزش واحد / درصد (ریال)',
        'جمع کارکرد (ریال)',
      ];
      const lines = [headers.map(escapeCsvCell).join(',')];
      data.allAggregatedItems.forEach((item, idx) => {
        lines.push(
          [
            idx + 1,
            item.priceListTitle,
            item.chapterTitle,
            item.code,
            item.description,
            item.isPercentBasis ? 'درصد وزنی' : item.unit,
            item.rowCount,
            item.minuteNumbers.join(' / '),
            item.isPercentBasis ? `${Number(item.totalQty.toFixed(2))}%` : Number(item.totalQty.toFixed(3)),
            Math.round(item.unitPrice),
            Math.round(item.coeffAmount),
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      });
      lines.push(
        [
          '',
          'جمع کل تجمعی ساختار شکست',
          '',
          '',
          `${data.uniqueItemCount} بسته یکتا`,
          '',
          data.totalRowCount,
          `${data.includedMinuteCount} صورت‌جلسه`,
          '',
          '',
          Math.round(data.totalWithCoeff),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
      downloadCsv(`Cumulative_CBS_Aggregated_${safeProj}.csv`, lines);
      return;
    }

    const headers = [
      'ردیف',
      'دفترچه / رشته',
      'فصل',
      'کد آیتم',
      'شرح آیتم',
      'واحد',
      'منشا قراردادی',
      'تعداد ردیف متره',
      'صورت‌جلسات مرجع',
      'مقدار تجمعی',
      'مقدار برآورد پیمان',
      'درصد جذب برآورد',
      'بهای واحد (ریال)',
      'مبلغ پایه / خام (ریال)',
      'ضریب موثر',
      'مبلغ با ضرایب (ریال)',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    data.allAggregatedItems.forEach((item, idx) => {
      lines.push(
        [
          idx + 1,
          item.priceListTitle,
          item.chapterTitle,
          item.code,
          item.description,
          item.unit,
          item.originLabel,
          item.rowCount,
          item.minuteNumbers.join(' / '),
          Number(item.totalQty.toFixed(3)),
          item.estimateQty !== null ? Number(item.estimateQty.toFixed(3)) : '',
          item.consumptionPct !== null ? `${item.consumptionPct.toFixed(1)}%` : '',
          Math.round(item.unitPrice),
          Math.round(item.rawAmount),
          item.effectiveMultiplier.toFixed(4),
          Math.round(item.coeffAmount),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
    lines.push(
      [
        '',
        'جمع کل تجمعی ریزمتره',
        '',
        '',
        `${data.uniqueItemCount} آیتم یکتا`,
        '',
        '',
        data.totalRowCount,
        `${data.includedMinuteCount} صورت‌جلسه`,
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
    downloadCsv(`Cumulative_RizMetreh_Aggregated_${safeProj}.csv`, lines);
    return;
  }

  if (isCbs) {
    const headers = [
      'ردیف',
      'بخش کلان ساختار شکست',
      'سرفصل ساختار شکست',
      'شماره صورت‌جلسه',
      'تاریخ صورت‌جلسه',
      'موقعیت',
      'کد ساختار شکست',
      'شرح ردیف کارکرد',
      'مبنا / واحد',
      'پیشرفت / مقدار کارکرد',
      'ارزش واحد / درصد (ریال)',
      'جمع کارکرد (ریال)',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    data.allDetailedRows.forEach((r, idx) => {
      lines.push(
        [
          idx + 1,
          r.priceListTitle,
          r.chapterTitle,
          r.minuteNumber,
          r.minuteDate,
          r.minuteLocation,
          r.code,
          r.description,
          r.isPercentBasis ? 'درصد وزنی' : r.unit,
          r.isPercentBasis ? `${Number(r.finalQty.toFixed(2))}%` : Number(r.finalQty.toFixed(3)),
          Math.round(r.unitPrice),
          Math.round(r.coeffAmount),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
    lines.push(
      [
        '',
        'جمع کل ردیف‌های کارکرد ساختار شکست',
        '',
        '',
        '',
        '',
        '',
        `${data.totalRowCount} ردیف`,
        '',
        '',
        '',
        Math.round(data.totalWithCoeff),
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    downloadCsv(`Cumulative_CBS_Detailed_${safeProj}.csv`, lines);
    return;
  }

  const headers = [
    'ردیف',
    'دفترچه / رشته',
    'فصل',
    'شماره صورت‌جلسه',
    'تاریخ صورت‌جلسه',
    'موقعیت',
    'کد آیتم',
    'شرح ردیف',
    'واحد',
    'تعداد',
    'طول',
    'عرض',
    'ارتفاع',
    'ضریب متره',
    'مقدار جزئی',
    'بهای واحد (ریال)',
    'مبلغ پایه / خام (ریال)',
    'ضریب موثر',
    'مبلغ با ضرایب (ریال)',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  data.allDetailedRows.forEach((r, idx) => {
    lines.push(
      [
        idx + 1,
        r.priceListTitle,
        r.chapterTitle,
        r.minuteNumber,
        r.minuteDate,
        r.minuteLocation,
        r.code,
        r.description,
        r.unit,
        r.count,
        r.length,
        r.width,
        r.height,
        r.metreMultiplier,
        Number(r.finalQty.toFixed(3)),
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
      'جمع کل ریزمتره',
      '',
      '',
      '',
      '',
      '',
      `${data.totalRowCount} ردیف`,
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
  downloadCsv(`Cumulative_RizMetreh_Detailed_${safeProj}.csv`, lines);
};
