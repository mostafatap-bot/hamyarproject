import * as XLSX from 'xlsx';
import {
  AdjustmentRecord,
  EstimateItem,
  ItemType,
  MetreRow,
  PriceList,
  PriceListItem,
  Project,
  ProjectMinute,
  Statement,
  VariationOrder,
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
  compareStatementsSequence,
  computeAdjustmentChapterValue,
  computeCostPlusFixedMonthlyFeeForStatement,
  computeRevisedContractBudget,
  computeStatementCustomLines,
  computeStatementMaterialsOnSiteAmount,
  computeStatementPaymentSummary,
  computeStatementStatutoryBreakdown,
  isMinuteAllowedInStatementStatus,
  isStatementActiveInChain,
  resolveAdjustmentNetAmount,
} from './financialCalculationEngine';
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
import { MultiplierResolver } from './minutesReportTemplate';

export type StatementReportKind =
  | 'SUMMARY_ALL'
  | 'SINGLE_COVER'
  | 'TEKSA_1_METRE'
  | 'TEKSA_2_SUMMARY_METRE'
  | 'TEKSA_3_FINANCIAL_ITEMS'
  | 'TEKSA_4_FINANCIAL_CHAPTERS'
  | 'TEKSA_5_FINANCIAL_BOOKS'
  | 'COMPARISON';

export type StatementsAllScope = 'ALL_PROJECT' | 'ACTIVE_FILTERS';
export type StatementsAllWorkflowFilter = 'ALL' | 'APPROVED_ONLY' | 'IN_REVIEW_AND_APPROVED';
export type TeksaViewStyle = 'TEKSA_STANDARD' | 'THREE_PARTY_AUDIT';
export type TeksaPeriodScope = 'CUMULATIVE' | 'CURRENT_PERIOD';
export type ComparisonChangeFilter = 'ALL' | 'NEW_ONLY' | 'INCREASE_ONLY' | 'DECREASE_ONLY';

export interface StatementsReportConfig {
  kind: StatementReportKind;
  orientation: OfficialPrintOrientation;
  // Summary All options
  allScopeMode: StatementsAllScope;
  allWorkflowFilter: StatementsAllWorkflowFilter;
  includeDeductionsColumns: boolean;
  includeAdjustmentColumns: boolean;
  // Teksa / Single options
  teksaViewStyle: TeksaViewStyle;
  teksaPeriodScope: TeksaPeriodScope;
  includeEstimateComparison: boolean;
  includeItemSubtotals: boolean;
  includeCoefficientsTable: boolean;
  includeMinutesList: boolean;
  includeStatutorySettlement: boolean;
  // Comparison options
  compareBaseStatementId: string; // 'AUTO_PREV' | statement.id | 'ESTIMATE'
  comparisonChangeFilter: ComparisonChangeFilter;
  // Shared
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export interface StatementBreakdownResult {
  statement: Statement;
  prevStmt: Statement | null;
  typeLabel: string;
  workflowLabel: string;
  workflowBucket: 'APPROVED' | 'IN_REVIEW' | 'DRAFT' | 'REJECTED';
  includedMinutes: ProjectMinute[];
  currentPeriodMinuteIds: Set<string>;
  previousMinuteIds: Set<string>;
  previousRaw: number;
  periodRaw: number;
  cumulativeRaw: number;
  previousCoeff: number;
  periodCoeff: number;
  cumulativeCoeff: number;
  contractor: { previous: number; current: number; cumulative: number };
  consultant: { previous: number; current: number; cumulative: number };
  employer: { previous: number; current: number; cumulative: number };
  applyDeductions: boolean;
  applyVat: boolean;
  insPct: number;
  perfPct: number;
  taxPct: number;
  advPct: number;
  vatPct: number;
  periodInsurance: number;
  periodPerformance: number;
  periodTax: number;
  periodAdvance: number;
  periodTotalDeductions: number;
  periodVat: number;
  periodNetPayable: number;
  cumInsurance: number;
  cumPerformance: number;
  cumTax: number;
  cumAdvance: number;
  cumTotalDeductions: number;
  cumVat: number;
  cumNetPayable: number;
  linkedAdjustmentAmount: number;
  linkedAdjustmentCount: number;
  chaptersCount: number;
  progressPercent: number;
  heldNewPriceCount: number;
  heldNewPriceRaw: number;
  heldNewPriceCoeff: number;
  materialsOnSitePrevious: number;
  materialsOnSitePeriod: number;
  materialsOnSiteCumulative: number;
  customDeductionsPrevious: number;
  customAdditionsPrevious: number;
  customDeductionsPeriod: number;
  customAdditionsPeriod: number;
  customDeductionsCumulative: number;
  customAdditionsCumulative: number;
  isFromFinancialSnapshot: boolean;
}

export interface TeksaMetreDetailRow {
  row: MetreRow;
  minuteNumber: string;
  minuteDate: string;
  minuteDesc: string;
  isCurrentPeriod: boolean;
  periodOriginLabel: string;
  priceListId: string;
  priceListTitle: string;
  chapterCode: string;
  chapterTitle: string;
  code: string;
  compositeKey: string;
  resolvedType: ItemType;
  count: number;
  length: number;
  width: number;
  height: number;
  metreMultiplier: number;
  finalQty: number;
  contractorQty: number;
  consultantQty: number;
  employerQty: number;
  isDeduction: boolean;
  hasAuditDiff: boolean;
  isPercentBasis?: boolean;
  basisLabel?: string;
  formattedFinalQty?: string;
  formattedContractorQty?: string;
  formattedConsultantQty?: string;
  formattedEmployerQty?: string;
}

export interface TeksaAggregatedItemRow {
  compositeKey: string;
  priceListId: string;
  priceListTitle: string;
  chapterCode: string;
  chapterTitle: string;
  code: string;
  desc: string;
  unit: string;
  resolvedType: ItemType;
  resolvedTypeLabel: string;
  independentCoefficient: number;
  effectiveMultiplier: number;
  unitPrice: number;
  estimateQty: number;
  estimateRaw: number;
  estimateCoeff: number;
  prevQty: number;
  currQty: number;
  cumQty: number;
  contractorQty: number;
  consultantQty: number;
  employerQty: number;
  prevRaw: number;
  currRaw: number;
  cumRaw: number;
  prevCoeff: number;
  currCoeff: number;
  cumCoeff: number;
  contractorRaw: number;
  contractorCoeff: number;
  consultantRaw: number;
  consultantCoeff: number;
  employerRaw: number;
  employerCoeff: number;
  deviationPercent: number; // % vs estimate
  hasAuditDiff: boolean;
  auditLabel: string;
  isPercentBasis?: boolean;
  basisLabel?: string;
  weightPercent?: number;
  formattedPrevQty?: string;
  formattedCurrQty?: string;
  formattedCumQty?: string;
  formattedEstimateQty?: string;
  formattedContractorQty?: string;
  formattedConsultantQty?: string;
  formattedEmployerQty?: string;
}

export interface TeksaChapterRow {
  priceListId: string;
  priceListTitle: string;
  chapterCode: string;
  chapterTitle: string;
  chapterCoeff: number;
  totalCoeffMultiplier: number;
  itemCount: number;
  estimateRaw: number;
  estimateCoeff: number;
  prevRaw: number;
  currRaw: number;
  cumRaw: number;
  prevCoeff: number;
  currCoeff: number;
  cumCoeff: number;
  contractorRaw: number;
  contractorCoeff: number;
  consultantRaw: number;
  consultantCoeff: number;
  employerRaw: number;
  employerCoeff: number;
  progressPercent: number;
  weightPercent?: number;
  items: TeksaAggregatedItemRow[];
}

export interface TeksaBookRow {
  priceListId: string;
  priceListTitle: string;
  bookCode?: string;
  disciplineLabel: string;
  itemCount: number;
  chapterCount: number;
  estimateCoeff: number;
  prevRaw: number;
  currRaw: number;
  cumRaw: number;
  prevCoeff: number;
  currCoeff: number;
  cumCoeff: number;
  normalCoeff: number;
  starredCoeff: number;
  invoiceCoeff: number;
  contractorCoeff: number;
  consultantCoeff: number;
  employerCoeff: number;
  progressPercent: number;
  sharePercent: number;
  weightPercent?: number;
  chapters: TeksaChapterRow[];
}

export interface ComparisonRow {
  compositeKey: string;
  priceListId: string;
  priceListTitle: string;
  chapterCode: string;
  chapterTitle: string;
  code: string;
  desc: string;
  unit: string;
  unitPrice: number;
  baseQty: number;
  currQty: number;
  diffQty: number;
  baseAmnt: number;
  currAmnt: number;
  diffAmnt: number;
  contractorDiffAmnt: number;
  changeKind: 'NEW' | 'INCREASE' | 'DECREASE' | 'REMOVED' | 'PRICE_CHANGE' | 'UNCHANGED';
  changeLabel: string;
  isPercentBasis?: boolean;
  basisLabel?: string;
}

export interface ComputedStatementWorkspace {
  isCbs: boolean;
  targetStatement: Statement;
  breakdown: StatementBreakdownResult;
  allBreakdowns: StatementBreakdownResult[];
  allProjectStatementsSorted: Statement[];
  metreDetailRows: TeksaMetreDetailRow[];
  aggregatedItems: TeksaAggregatedItemRow[];
  books: TeksaBookRow[];
  totalEstimateCoeff: number;
  normalTotals: { prevCoeff: number; currCoeff: number; cumCoeff: number; raw: number };
  starredTotals: { prevCoeff: number; currCoeff: number; cumCoeff: number; raw: number };
  invoiceTotals: { prevCoeff: number; currCoeff: number; cumCoeff: number; raw: number };
  coefficientsBreakdown: {
    regional: number;
    overhead: number;
    contractor: number;
    equipment: number;
    others: number;
    generalCoefficients: { name: string; value: number }[];
    baseMultiplier: number;
  };
  comparison: {
    baseLabel: string;
    baseStmt: Statement | null;
    isEstimateBaseline: boolean;
    baseTotalCoeff: number;
    currTotalCoeff: number;
    totalDiffCoeff: number;
    diffPercent: number;
    rows: ComparisonRow[];
    newCount: number;
    increaseCount: number;
    decreaseCount: number;
  };
  signatories: OfficialSignatoryBox[];
}

// =====================================================================
// Helpers: Persian Number to Words, Normalization, Discipline Chapters
// =====================================================================

const ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const TEENS = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const HUNDREDS = ['', 'یکصد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
const SCALES = ['', 'هزار', 'میلیون', 'میلیارد', 'تریلیون', 'کوادریلیون'];

const threeDigitsToPersian = (num: number): string => {
  const h = Math.floor(num / 100);
  const rem = num % 100;
  const parts: string[] = [];
  if (h > 0) parts.push(HUNDREDS[h]);
  if (rem >= 10 && rem < 20) {
    parts.push(TEENS[rem - 10]);
  } else {
    const t = Math.floor(rem / 10);
    const o = rem % 10;
    if (t > 0) parts.push(TENS[t]);
    if (o > 0) parts.push(ONES[o]);
  }
  return parts.join(' و ');
};

export const numberToPersianWords = (amount: number, unitLabel: string = 'ریال'): string => {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  if (rounded === 0) return `صفر ${unitLabel}`;
  const isNeg = rounded < 0;
  let absVal = Math.abs(rounded);
  const chunks: string[] = [];
  let scaleIdx = 0;

  while (absVal > 0 && scaleIdx < SCALES.length) {
    const group = absVal % 1000;
    if (group > 0) {
      const groupWords = threeDigitsToPersian(group);
      chunks.unshift(SCALES[scaleIdx] ? `${groupWords} ${SCALES[scaleIdx]}` : groupWords);
    }
    absVal = Math.floor(absVal / 1000);
    scaleIdx++;
  }

  const words = chunks.join(' و ');
  return `${isNeg ? 'منفی ' : ''}${words} ${unitLabel}`;
};

export const parsePersianNum = (val: unknown): number => {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const str = String(val ?? '0')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\d.-]/g, '');
  const n = parseInt(str, 10);
  return Number.isFinite(n) ? n : 0;
};

export const normalizeChapterCode = (rawCode?: string): string => {
  const cleaned = String(rawCode || '').replace(/\*/g, '').trim();
  if (!cleaned) return '00';
  if (/[.\-/_]/.test(cleaned)) {
    const seg = cleaned.split(/[.\-/_]+/)[0].replace(/\D/g, '');
    if (seg) return seg.padStart(2, '0').slice(0, 2);
  }
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length >= 2) return digits.slice(0, 2);
  if (digits.length === 1) return digits.padStart(2, '0');
  return '00';
};

export const getUnifiedPlId = (project: Project | undefined, plId?: string): string => {
  const rawId = plId && plId !== 'default' ? plId : 'default';
  if (rawId === 'default' && project?.priceLists && project.priceLists.length === 1) {
    return project.priceLists[0].id;
  }
  return rawId;
};

export const makeCompositeItemKey = (plId: string, itemCode: string): string =>
  `${plId}__${String(itemCode || '').trim().replace(/\s+/g, '')}`;

const CIVIL_CHAPTERS: Record<string, string> = {
  '01': 'عملیات تخریب',
  '02': 'عملیات خاکی با دست',
  '03': 'عملیات خاکی با ماشین',
  '04': 'عملیات بنایی با سنگ',
  '05': 'قالب‌بندی و چوب‌بست',
  '06': 'کارهای فولادی با میلگرد',
  '07': 'کارهای بتنی درجا',
  '08': 'بتن پیش‌ساخته و بلوک‌چینی',
  '09': 'کارهای فولادی سنگین',
  '10': 'سقف سبک بتنی',
  '11': 'آجرکاری و شفته‌ریزی',
  '12': 'بتن سبک و بتن مگر',
  '13': 'عایق‌کاری رطوبتی',
  '14': 'عایق‌کاری حرارتی و صوتی',
  '15': 'کارهای دست، ابزار و یراق',
  '16': 'کارهای فلزی سبک',
  '17': 'کارهای آلومینیومی',
  '18': 'کارهای چوبی',
  '19': 'کارهای پلاستیکی و پلیمری',
  '20': 'شیشه‌بری و نصب شیشه',
  '21': 'رنگ‌آمیزی',
  '22': 'کارهای آسفالتی',
  '23': 'درزگیری و بندکشی',
  '24': 'کاشی و سرامیک‌کاری',
  '25': 'موزاییک‌کاری',
  '26': 'سنگ‌کاری با سنگ پلاک',
  '27': 'کارهای سنگی با سنگ لاشه',
  '28': 'برچسب و پوشش‌های دیواری',
  '29': 'کارهای متفرقه ابنیه',
  '30': 'کارهای با مصالح پای‌کار / متفرقه',
};

const MECHANICAL_CHAPTERS: Record<string, string> = {
  '01': 'لوله‌کشی فولادی بدون درز و گالوانیزه',
  '02': 'لوله‌کشی چدنی و پلاستیکی و فاضلاب',
  '03': 'شیرآلات و لوازم بهداشتی',
  '04': 'عایق‌کاری حرارتی و برودتی لوله‌ها',
  '05': 'منابع، مخازن و دیگ‌های بخار و آبگرم',
  '06': 'تجهیزات موتورخانه و مبدل‌های حرارتی',
  '07': 'کانال‌کشی و تجهیزات تهویه مطبوع',
  '08': 'سیستم‌های سرمایشی و چیلرها',
  '09': 'سیستم‌های گرمایشی، فن‌کوئل و رادیاتور',
  '10': 'پمپ‌ها، بوسترپمپ و تجهیزات آتش‌نشانی',
  '11': 'لوله‌کشی گاز و سیستم‌های ویژه',
  '12': 'آزمایش، راه‌اندازی و تحویل',
};

const ELECTRICAL_CHAPTERS: Record<string, string> = {
  '01': 'لوله‌گذاری، سینی‌کشی و داکت',
  '02': 'سیم‌کشی و کابل‌کشی فشار ضعیف',
  '03': 'تابلوهای برق فشار ضعیف و کنترل',
  '04': 'تجهیزات روشنایی، کلید و پریز',
  '05': 'سیستم ارتینگ، هم‌بندی و صاعقه‌گیر',
  '06': 'کابل‌کشی و تجهیزات فشار متوسط',
  '07': 'پست برق، ترانسفورماتور و دیزل‌ژنراتور',
  '08': 'سیستم‌های اعلام حریق و جریان ضعیف',
  '09': 'شبکه، تلفن، دوربین و سیستم‌های هوشمند',
  '10': 'تست، بازرسی و راه‌اندازی تاسیسات برقی',
};

const ROAD_CHAPTERS: Record<string, string> = {
  '01': 'پاکسازی و تخریب مسیر',
  '02': 'عملیات خاکی راه و خاکبرداری',
  '03': 'عملیات سنگ‌برداری و ترانشه',
  '04': 'زهکشی و ابنیه فنی مسیر',
  '05': 'اساس و زیراساس (بیس و ساب‌بیس)',
  '06': 'پریم‌کوت، تک‌کوت و عملیات قیری',
  '07': 'آسفالت گرم و سرد و روسازی',
  '08': 'علائم، خط‌کشی و ایمنی راه',
  '09': 'محوطه‌سازی، جدول‌گذاری و پیاده‌روسازی',
};

const detectBookDiscipline = (
  priceList?: PriceList,
  plTitle?: string,
): 'MECHANICAL' | 'ELECTRICAL' | 'ROAD' | 'CIVIL' => {
  const disc = String(priceList?.discipline || '').toUpperCase();
  if (disc === 'MECHANICAL' || disc === 'ELECTRICAL' || disc === 'ROAD' || disc === 'CIVIL') {
    return disc;
  }
  const combined = `${priceList?.disciplineTitle || ''} ${priceList?.title || ''} ${plTitle || ''}`.toLowerCase();
  if (combined.includes('مکانیک') || combined.includes('تاسیسات حرارت') || combined.includes('لوله‌کشی') || combined.includes('mechanical')) {
    return 'MECHANICAL';
  }
  if (combined.includes('برق') || combined.includes('الکتریک') || combined.includes('روشنایی') || combined.includes('electrical')) {
    return 'ELECTRICAL';
  }
  if (combined.includes('راه') || combined.includes('باند') || combined.includes('جاده') || combined.includes('محوطه') || combined.includes('road')) {
    return 'ROAD';
  }
  return 'CIVIL';
};

export const getDisciplineChapterTitle = (
  chapterCode: string,
  priceList?: PriceList,
  plTitle?: string,
  sampleDescs?: string[],
): string => {
  const padded = chapterCode.padStart(2, '0');
  const disc = detectBookDiscipline(priceList, plTitle);

  if (disc === 'MECHANICAL') return MECHANICAL_CHAPTERS[padded] || `فصل ${padded} تاسیسات مکانیکی`;
  if (disc === 'ELECTRICAL') return ELECTRICAL_CHAPTERS[padded] || `فصل ${padded} تاسیسات برقی`;
  if (disc === 'ROAD') return ROAD_CHAPTERS[padded] || `فصل ${padded} راه و محوطه‌سازی`;

  if (sampleDescs && sampleDescs.length > 0 && (padded === '07' || padded === '08' || padded === '10' || padded === '12')) {
    const joined = sampleDescs.join(' ').toLowerCase();
    const hasPrecast = joined.includes('پیش‌ساخته') || joined.includes('پیش ساخته') || joined.includes('بلوک');
    const hasConcrete = joined.includes('بتن') || joined.includes('عیار') || joined.includes('مگر');
    if (hasConcrete && !hasPrecast) return 'کارهای بتنی درجا';
    if (hasPrecast) return 'بتن پیش‌ساخته و بلوک‌چینی';
  }

  return CIVIL_CHAPTERS[padded] || `عملیات فصل ${padded}`;
};

export const getStatementTypeLabel = (type?: Statement['statementType']): string => {
  if (type === 'FINAL_SUPPLEMENT') return 'متمم صورت‌وضعیت قطعی (ماده ۴۰)';
  if (type === 'FINAL') return 'صورت‌وضعیت قطعی';
  if (type === 'PRE_FINAL') return 'ماقبل قطعی';
  return 'موقت کارکرد';
};

const getStatementWorkflowBucket = (stmt: Statement): 'APPROVED' | 'IN_REVIEW' | 'DRAFT' | 'REJECTED' => {
  if (stmt.isFinalFrozen) return 'APPROVED';
  const st = WorkflowService.getStatus(stmt as any);
  if (
    st === WorkflowStatus.APPROVED_FINAL ||
    st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
    st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
    st === WorkflowStatus.APPROVED_INTERNAL ||
    (stmt.status as any) === 'APPROVED'
  ) {
    return 'APPROVED';
  }
  if (st === WorkflowStatus.REJECTED) return 'REJECTED';
  if (st === WorkflowStatus.DRAFT) return 'DRAFT';
  return 'IN_REVIEW';
};

// Format negative accounting number formally with parentheses or minus
const formatAccountingCurrency = (val: number): string => {
  const r = Math.round(Number.isFinite(val) ? val : 0);
  if (r < 0) return `(${Math.abs(r).toLocaleString('fa-IR')}-)`;
  return r.toLocaleString('fa-IR');
};

const formatSignedCurrency = (val: number): string => {
  const r = Math.round(Number.isFinite(val) ? val : 0);
  if (r > 0) return `+${r.toLocaleString('fa-IR')}`;
  if (r < 0) return `-${Math.abs(r).toLocaleString('fa-IR')}`;
  return '۰';
};

const formatSignedQty = (val: number): string => {
  const safe = Number.isFinite(val) ? val : 0;
  if (Math.abs(safe) < 0.0001) return '۰';
  const formatted = Number(safe.toFixed(3)).toLocaleString('fa-IR');
  return safe > 0 ? `+${formatted}` : formatted;
};

// =====================================================================
// Core Computation Engine for All Statement Reports
// =====================================================================

export interface ComputeStatementWorkspaceParams {
  targetStatement?: Statement | null;
  project: Project | undefined;
  selectedProjectId: string;
  statements: Statement[];
  minutes: ProjectMinute[];
  metres: MetreRow[];
  estimates: EstimateItem[];
  variations?: VariationOrder[];
  adjustments: AdjustmentRecord[];
  cbsNodes?: any[];
  config: StatementsReportConfig;
  checkItemVisibility: (item: any, type: 'minute' | 'statement' | 'metre' | 'estimate') => boolean;
  getRowEffectivePrice: (row: any) => number;
  getMultipliers: MultiplierResolver;
  findPriceListItem?: (code: string, priceListId?: string) => any;
  activeFilters?: {
    stmtStatusFilter: string;
    stmtAdjustmentFilter: string;
    searchTerm: string;
  };
}

export const computeStatementWorkspace = (
  params: ComputeStatementWorkspaceParams,
): ComputedStatementWorkspace => {
  const {
    targetStatement,
    project,
    selectedProjectId,
    statements,
    minutes,
    metres,
    estimates,
    variations = [],
    adjustments,
    cbsNodes,
    config,
    checkItemVisibility,
    getRowEffectivePrice,
    getMultipliers,
    findPriceListItem,
    activeFilters,
  } = params;

  const isCbs = isBreakdownContractProject(project);
  const shouldHoldUnapprovedNewPrices =
    !isCbs && isBlockUnapprovedNewPricesInStatementsEnabled(project);

  const isRowHeldForNewPrice = (m: MetreRow): boolean =>
    shouldHoldUnapprovedNewPrices &&
    isMetreRowUnapprovedNewPrice({
      row: m,
      estimates,
      variations,
      project,
      projectId: selectedProjectId,
    });

  const isRowUnbudgetedBase = (m: MetreRow, resolvedType?: ItemType): boolean => {
    if (isCbs) return false;
    const t = String(resolvedType || m.itemType || 'NORMAL').toUpperCase();
    if (t === 'STARRED' || t === 'INVOICE') return false;
    if (!isUnbudgetedBasePriceListAllowed(project)) return false;
    if (findMatchingEstimateForMetre(estimates, selectedProjectId, m.itemCode, m.priceListId)) {
      return false;
    }
    return Boolean(findMatchingBasePriceListItem(project, m.itemCode, m.priceListId));
  };
  const cbsResolver = isCbs
    ? buildBreakdownHierarchyResolver(project, selectedProjectId, cbsNodes)
    : null;
  const projStmtsAll = statements
    .filter(
      (s) =>
        String(s.projectId) === String(selectedProjectId) &&
        !(s as any).isArchived &&
        checkItemVisibility(s, 'statement'),
    )
    .sort(compareStatementsSequence);

  // Active non-rejected statements eligible for cumulative billing chain
  const projStmtsActiveChain = projStmtsAll.filter((s) => isStatementActiveInChain(s));

  const stmtById = new Map(projStmtsAll.map((s) => [s.id, s]));
  const minuteById = new Map(minutes.map((m) => [m.id, m]));

  const isMinuteAllowedInStatement = (min?: ProjectMinute): boolean =>
    isMinuteAllowedInStatementStatus(min, isCbs);

  // Resolve cumulative minute IDs preserving statement provenance (excluding rejected/archived statements)
  const getCumulativeMinuteOriginMap = (stmt: Statement): Map<string, string> => {
    const originMap = new Map<string, string>(); // minuteId -> statement.number where first billed

    projStmtsActiveChain.forEach((s) => {
      if (s.id === stmt.id) return;
      if (compareStatementsSequence(s, stmt) < 0) {
        (s.selectedMinuteIds || []).forEach((mid) => {
          if (!originMap.has(mid)) {
            originMap.set(mid, s.number);
          }
        });
      }
    });

    (stmt.selectedMinuteIds || []).forEach((mid) => {
      originMap.set(mid, stmt.number);
    });

    return originMap;
  };

  const getPreviousStatementFor = (stmt: Statement): Statement | null => {
    let prev: Statement | null = null;
    for (const s of projStmtsActiveChain) {
      if (s.id === stmt.id) continue;
      if (compareStatementsSequence(s, stmt) < 0) {
        prev = s;
      }
    }
    return prev;
  };

  const computeTotalsForStatement = (stmt: Statement) => {
    const originMap = getCumulativeMinuteOriginMap(stmt);
    let totalRaw = 0;
    let totalCoeff = 0;
    let contractorCoeff = 0;
    let consultantCoeff = 0;
    let employerCoeff = 0;
    let heldNewPriceCount = 0;
    let heldNewPriceRaw = 0;
    let heldNewPriceCoeff = 0;
    const includedMinutes: ProjectMinute[] = [];
    const currentMinIds = new Set(stmt.selectedMinuteIds || []);
    const previousMinIds = new Set<string>();
    const chapterSet = new Set<string>();
    const chapterCoeffAll = new Map<string, number>();
    const chapterCoeffNoInv = new Map<string, number>();

    originMap.forEach((_, mid) => {
      const min = minuteById.get(mid);
      if (!isMinuteAllowedInStatement(min) || !min) return;
      includedMinutes.push(min);
      if (!currentMinIds.has(mid)) {
        previousMinIds.add(mid);
      }

      const rowMetres = metres.filter(
        (m) =>
          m.minuteId === mid &&
          String(m.projectId) === String(selectedProjectId) &&
          !(m as any).isArchived,
      );

      rowMetres.forEach((m) => {
        const up = getRowEffectivePrice(m);
        const mult =
          isCbs && project?.contractType !== 'COST_PLUS'
            ? 1
            : getMultipliers(m.itemCode, m.itemType, m.independentCoefficient, {
                isUnbudgetedBasePriceListItem: isRowUnbudgetedBase(m),
              }).total || 1;
        const effQty = Number(m.partialTotal || 0);
        const cQty = m.contractorTotal !== undefined ? Number(m.contractorTotal) : effQty;
        const consQty = m.consultantTotal !== undefined ? Number(m.consultantTotal) : cQty;
        const empQty = m.employerTotal !== undefined ? Number(m.employerTotal) : consQty;

        const rowRaw = effQty * up;
        const rowCoeff = rowRaw * mult;

        if (isRowHeldForNewPrice(m)) {
          heldNewPriceCount += 1;
          heldNewPriceRaw += rowRaw;
          heldNewPriceCoeff += rowCoeff;
          return;
        }

        totalRaw += rowRaw;
        totalCoeff += rowCoeff;
        contractorCoeff += cQty * up * mult;
        consultantCoeff += consQty * up * mult;
        employerCoeff += empQty * up * mult;

        const ch =
          isCbs && cbsResolver
            ? cbsResolver.resolveItem(m.itemCode, m.description, m.wbsTitle).headingCode
            : normalizeChapterCode(m.itemCode);
        chapterSet.add(ch);
        const plObj = project?.priceLists?.find((pl) => pl.id === getUnifiedPlId(project, m.priceListId));
        const discKey = detectBookDiscipline(plObj, m.description);
        const discComp = `${discKey}_${ch}`;
        chapterCoeffAll.set(ch, (chapterCoeffAll.get(ch) || 0) + rowCoeff);
        chapterCoeffAll.set(discComp, (chapterCoeffAll.get(discComp) || 0) + rowCoeff);
        const mType = resolveEstimateItemType(
          {
            code: m.itemCode,
            itemCode: m.itemCode,
            itemType: m.itemType,
            description: m.description,
            independentCoefficient: m.independentCoefficient,
            priceListId: m.priceListId,
          },
          findPriceListItem,
        );
        if (mType !== 'INVOICE') {
          chapterCoeffNoInv.set(ch, (chapterCoeffNoInv.get(ch) || 0) + rowCoeff);
          chapterCoeffNoInv.set(discComp, (chapterCoeffNoInv.get(discComp) || 0) + rowCoeff);
        }
      });
    });

    return {
      totalRaw,
      totalCoeff,
      contractorCoeff,
      consultantCoeff,
      employerCoeff,
      heldNewPriceCount,
      heldNewPriceRaw,
      heldNewPriceCoeff,
      includedMinutes,
      currentMinIds,
      previousMinIds,
      chaptersCount: chapterSet.size,
      originMap,
      chapterCoeffAll,
      chapterCoeffNoInv,
    };
  };

  const buildBreakdown = (stmt: Statement): StatementBreakdownResult => {
    const prevStmt = getPreviousStatementFor(stmt);
    const currT = computeTotalsForStatement(stmt);
    const prevT = prevStmt
      ? computeTotalsForStatement(prevStmt)
      : {
          totalRaw: 0,
          totalCoeff: 0,
          contractorCoeff: 0,
          consultantCoeff: 0,
          employerCoeff: 0,
          chapterCoeffAll: new Map<string, number>(),
          chapterCoeffNoInv: new Map<string, number>(),
        };

    const snap = stmt.financialSnapshot;
    const isFromFinancialSnapshot = Boolean(
      snap && Number.isFinite(snap.cumulativeGross),
    );

    const priorActiveForCustom = projStmtsActiveChain.filter(
      (s) => s.id !== stmt.id && compareStatementsSequence(s, stmt) < 0,
    );

    const isCostPlusProj = project?.contractType === 'COST_PLUS';
    let prevFixedMonthlyFee = 0;
    let periodFixedMonthlyFee = 0;
    if (isCostPlusProj && !isFromFinancialSnapshot) {
      periodFixedMonthlyFee = computeCostPlusFixedMonthlyFeeForStatement(
        project,
        stmt,
        currT.totalCoeff - prevT.totalCoeff !== 0 ||
          (Array.isArray(stmt.selectedMinuteIds) && stmt.selectedMinuteIds.length > 0),
      );
      priorActiveForCustom.forEach((ps) => {
        const psSt = String(ps.status || '').toUpperCase();
        if (psSt !== 'DRAFT' && psSt !== 'REJECTED') {
          prevFixedMonthlyFee += computeCostPlusFixedMonthlyFeeForStatement(
            project,
            ps,
            Number(ps.periodAmount ?? ps.cumulativeAmount ?? 0) !== 0 ||
              (Array.isArray(ps.selectedMinuteIds) && ps.selectedMinuteIds.length > 0),
          );
        }
      });
    }

    // NO Math.max(0, ...) clamping: preserve true positive or negative period corrections!
    const previousRaw = isFromFinancialSnapshot ? snap!.previousRaw : prevT.totalRaw;
    const cumulativeRaw = isFromFinancialSnapshot ? snap!.cumulativeRaw : currT.totalRaw;
    const periodRaw = isFromFinancialSnapshot ? snap!.periodRaw : cumulativeRaw - previousRaw;

    const previousCoeff = isFromFinancialSnapshot ? snap!.previousGross : prevT.totalCoeff + prevFixedMonthlyFee;
    const cumulativeCoeff = isFromFinancialSnapshot
      ? snap!.cumulativeGross
      : currT.totalCoeff + prevFixedMonthlyFee + periodFixedMonthlyFee;
    const periodCoeff = isFromFinancialSnapshot ? snap!.periodGross : cumulativeCoeff - previousCoeff;

    const contractor = isFromFinancialSnapshot
      ? snap!.contractor
      : {
          previous: prevT.contractorCoeff,
          current: currT.contractorCoeff - prevT.contractorCoeff,
          cumulative: currT.contractorCoeff,
        };
    const consultant = isFromFinancialSnapshot
      ? snap!.consultant
      : {
          previous: prevT.consultantCoeff,
          current: currT.consultantCoeff - prevT.consultantCoeff,
          cumulative: currT.consultantCoeff,
        };
    const employer = isFromFinancialSnapshot
      ? snap!.employer
      : {
          previous: prevT.employerCoeff,
          current: currT.employerCoeff - prevT.employerCoeff,
          cumulative: currT.employerCoeff,
        };

    const prevCustomAgg = priorActiveForCustom.reduce(
      (acc, ps) => {
        const c = computeStatementCustomLines(ps);
        acc.deductions += c.deductions;
        acc.additions += c.additions;
        return acc;
      },
      { deductions: 0, additions: 0 },
    );
    const currCustom = computeStatementCustomLines(stmt);

    const prevMgmtFeeForStat = isCostPlusProj
      ? Math.round(Math.max(0, previousCoeff - previousRaw))
      : undefined;
    const cumMgmtFeeForStat = isCostPlusProj
      ? Math.round(Math.max(0, cumulativeCoeff - cumulativeRaw))
      : undefined;

    const statutory = isFromFinancialSnapshot
      ? null
      : computeStatementStatutoryBreakdown({
          project,
          previousGross: previousCoeff,
          cumulativeGross: cumulativeCoeff,
          previousManagementFee: prevMgmtFeeForStat,
          cumulativeManagementFee: cumMgmtFeeForStat,
          statementType: stmt.statementType,
          applyStatutoryDeductions: stmt.applyStatutoryDeductions !== false,
          applyVat: stmt.applyVat !== false,
          previousMaterialsOnSite: prevStmt
            ? computeStatementMaterialsOnSiteAmount(prevStmt, project?.materialsOnSitePercent ?? 70)
            : 0,
          cumulativeMaterialsOnSite: computeStatementMaterialsOnSiteAmount(
            stmt,
            project?.materialsOnSitePercent ?? 70,
          ),
          previousCustomDeductions: prevCustomAgg.deductions,
          previousCustomAdditions: prevCustomAgg.additions,
          periodCustomDeductions: currCustom.deductions,
          periodCustomAdditions: currCustom.additions,
        });

    const applyDeductions = isFromFinancialSnapshot ? snap!.applyDed : statutory!.applyDed;
    const applyVat = isFromFinancialSnapshot ? snap!.applyVat : statutory!.applyVat;
    const insPct = isFromFinancialSnapshot ? snap!.insPct : statutory!.insPct;
    const perfPct = isFromFinancialSnapshot ? snap!.perfPct : statutory!.perfPct;
    const taxPct = isFromFinancialSnapshot ? snap!.taxPct : statutory!.taxPct;
    const advPct = isFromFinancialSnapshot ? snap!.advPct : statutory!.advPct;
    const vatPct = isFromFinancialSnapshot ? snap!.vatPct : statutory!.vatPct;

    const materialsOnSitePrevious = isFromFinancialSnapshot
      ? snap!.materialsOnSitePrevious
      : statutory!.materialsOnSitePrevious;
    const materialsOnSitePeriod = isFromFinancialSnapshot
      ? snap!.materialsOnSitePeriod
      : statutory!.materialsOnSitePeriod;
    const materialsOnSiteCumulative = isFromFinancialSnapshot
      ? snap!.materialsOnSiteCumulative
      : statutory!.materialsOnSiteCumulative;
    const customDeductionsPrevious = isFromFinancialSnapshot
      ? snap!.customDeductionsPrevious
      : statutory!.customDeductionsPrevious;
    const customAdditionsPrevious = isFromFinancialSnapshot
      ? snap!.customAdditionsPrevious
      : statutory!.customAdditionsPrevious;
    const customDeductionsPeriod = isFromFinancialSnapshot
      ? snap!.customDeductionsPeriod
      : statutory!.customDeductionsPeriod;
    const customAdditionsPeriod = isFromFinancialSnapshot
      ? snap!.customAdditionsPeriod
      : statutory!.customAdditionsPeriod;
    const customDeductionsCumulative = isFromFinancialSnapshot
      ? snap!.customDeductionsCumulative
      : statutory!.customDeductionsCumulative;
    const customAdditionsCumulative = isFromFinancialSnapshot
      ? snap!.customAdditionsCumulative
      : statutory!.customAdditionsCumulative;

    const periodInsurance = isFromFinancialSnapshot ? snap!.periodInsurance : statutory!.periodInsurance;
    const periodPerformance = isFromFinancialSnapshot ? snap!.periodPerformance : statutory!.periodPerformance;
    const periodTax = isFromFinancialSnapshot ? snap!.periodTax : statutory!.periodTax;
    const periodAdvance = isFromFinancialSnapshot ? snap!.periodAdvance : statutory!.periodAdvance;
    const periodTotalDeductions = isFromFinancialSnapshot ? snap!.periodTotalDeductions : statutory!.periodTotalDeductions;
    const periodVat = isFromFinancialSnapshot ? snap!.periodVat : statutory!.periodVat;
    const periodNetPayable = isFromFinancialSnapshot ? snap!.periodNetPayable : statutory!.periodNetPayable;

    const cumInsurance = isFromFinancialSnapshot ? snap!.cumInsurance : statutory!.cumInsurance;
    const cumPerformance = isFromFinancialSnapshot ? snap!.cumPerformance : statutory!.cumPerformance;
    const cumTax = isFromFinancialSnapshot ? snap!.cumTax : statutory!.cumTax;
    const cumAdvance = isFromFinancialSnapshot ? snap!.cumAdvance : statutory!.cumAdvance;
    const cumTotalDeductions = isFromFinancialSnapshot ? snap!.cumTotalDeductions : statutory!.cumTotalDeductions;
    const cumVat = isFromFinancialSnapshot ? snap!.cumVat : statutory!.cumVat;
    const cumNetPayable = isFromFinancialSnapshot ? snap!.cumNetPayable : statutory!.cumNetPayable;

    const linkedAdjs = adjustments.filter(
      (a) =>
        String(a.projectId) === String(selectedProjectId) &&
        a.statementId === stmt.id &&
        !(a as any).isArchived,
    );

    const computeAdjustmentRecordTotal = (rec: AdjustmentRecord): number => {
      if (
        rec.isFinalFrozen &&
        rec.financialSnapshot?.isFrozenSnapshot &&
        typeof rec.financialSnapshot.netPayableAdjustment === 'number' &&
        Number.isFinite(rec.financialSnapshot.netPayableAdjustment)
      ) {
        return Math.round(rec.financialSnapshot.netPayableAdjustment);
      }
      if (!rec.periods || rec.periods.length === 0) {
        return Math.round(resolveAdjustmentNetAmount(rec));
      }
      const exclInv = rec.excludeInvoiceItems !== false;
      const currCh = exclInv ? currT.chapterCoeffNoInv : currT.chapterCoeffAll;
      const prevCh = exclInv ? prevT.chapterCoeffNoInv : prevT.chapterCoeffAll;
      const periodChAmount = (rawChKey: string): number => {
        const trimmed = String(rawChKey || '').trim();
        if (trimmed.includes('_')) {
          const vCurr = currCh.get(trimmed);
          const vPrev = prevCh.get(trimmed);
          if (vCurr !== undefined || vPrev !== undefined) {
            return (vCurr || 0) - (vPrev || 0);
          }
          const bare = normalizeChapterCode(trimmed.split('_')[1] || '01');
          return (currCh.get(bare) || 0) - (prevCh.get(bare) || 0);
        }
        const norm = normalizeChapterCode(trimmed);
        return (currCh.get(norm) || 0) - (prevCh.get(norm) || 0);
      };

      const coeff = Number(rec.coefficient || 0.95);
      const totalDays = Number(rec.totalDays || 1) || 1;
      let sum = 0;
      rec.periods.forEach((period) => {
        const ratio = Number(period.days || 0) / totalDays;
        (period.indices || []).forEach((idx) => {
          const baseIdx = Number(idx.baseIndex || 0);
          if (!baseIdx) return;
          const perfIdx = Number(idx.performanceIndex || 0);
          const capIdx = Number(idx.capIndex || 0);
          const chAmount = periodChAmount(idx.chapterCode);
          const { val } = computeAdjustmentChapterValue({
            amount: chAmount,
            baseIdx,
            perfIdx,
            ratio,
            coeff,
            delayType: rec.delayType,
            capIdx: capIdx > 0 ? capIdx : undefined,
            starredBaseIndexOverride: idx.starredBaseIndex ?? rec.starredBaseIndexOverride,
          });
          sum += val;
        });
      });
      const deductedProv =
        rec.adjustmentType === 'FINAL' || rec.adjustmentType === 'DIFFERENTIAL'
          ? Math.round(Number(rec.deductedProvisionalAmount) || 0)
          : 0;
      const computed = Math.round(sum) - deductedProv;
      if (computed === 0) {
        const resolved = Math.round(resolveAdjustmentNetAmount(rec));
        if (resolved !== 0) return resolved;
      }
      return computed;
    };

    const linkedAdjustmentAmount = linkedAdjs.reduce(
      (sum, a) => sum + computeAdjustmentRecordTotal(a),
      0,
    );

    const revisedBudgetInfo = computeRevisedContractBudget(project, variations);
    const effectiveBudget =
      (isFromFinancialSnapshot && snap?.revisedContractBudget) ||
      revisedBudgetInfo.revisedBudget ||
      Number(project?.initialBudget || 0);
    const progressPercent =
      effectiveBudget > 0 ? (cumulativeCoeff / effectiveBudget) * 100 : 0;

    return {
      statement: stmt,
      prevStmt,
      typeLabel: getStatementTypeLabel(stmt.statementType),
      workflowLabel: WorkflowService.getStatusLabel(stmt as any),
      workflowBucket: getStatementWorkflowBucket(stmt),
      includedMinutes: currT.includedMinutes,
      currentPeriodMinuteIds: currT.currentMinIds,
      previousMinuteIds: currT.previousMinIds,
      previousRaw,
      periodRaw,
      cumulativeRaw,
      previousCoeff,
      periodCoeff,
      cumulativeCoeff,
      contractor,
      consultant,
      employer,
      applyDeductions,
      applyVat,
      insPct,
      perfPct,
      taxPct,
      advPct,
      vatPct,
      periodInsurance,
      periodPerformance,
      periodTax,
      periodAdvance,
      periodTotalDeductions,
      periodVat,
      periodNetPayable,
      cumInsurance,
      cumPerformance,
      cumTax,
      cumAdvance,
      cumTotalDeductions,
      cumVat,
      cumNetPayable,
      linkedAdjustmentAmount,
      linkedAdjustmentCount: linkedAdjs.length,
      chaptersCount: currT.chaptersCount,
      progressPercent,
      heldNewPriceCount: currT.heldNewPriceCount,
      heldNewPriceRaw: currT.heldNewPriceRaw,
      heldNewPriceCoeff: currT.heldNewPriceCoeff,
      materialsOnSitePrevious,
      materialsOnSitePeriod,
      materialsOnSiteCumulative,
      customDeductionsPrevious,
      customAdditionsPrevious,
      customDeductionsPeriod,
      customAdditionsPeriod,
      customDeductionsCumulative,
      customAdditionsCumulative,
      isFromFinancialSnapshot,
    };
  };

  // Determine filtered list for SUMMARY_ALL
  const filteredStmtsForSummary = projStmtsAll.filter((s) => {
    if (config.allScopeMode === 'ACTIVE_FILTERS' && activeFilters) {
      const bucket = getStatementWorkflowBucket(s);
      if (activeFilters.stmtStatusFilter === 'APPROVED' && bucket !== 'APPROVED') return false;
      if (activeFilters.stmtStatusFilter === 'DRAFT' && bucket !== 'DRAFT') return false;
      if (activeFilters.stmtStatusFilter === 'IN_REVIEW' && bucket !== 'IN_REVIEW') return false;

      if (activeFilters.stmtAdjustmentFilter !== 'ALL') {
        const hasAdj = adjustments.some(
          (a) => String(a.projectId) === String(selectedProjectId) && a.statementId === s.id,
        );
        if (activeFilters.stmtAdjustmentFilter === 'WITH_ADJ' && !hasAdj) return false;
        if (activeFilters.stmtAdjustmentFilter === 'WITHOUT_ADJ' && hasAdj) return false;
      }

      const q = activeFilters.searchTerm.trim().toLowerCase();
      if (q) {
        const match =
          String(s.number || '').toLowerCase().includes(q) ||
          String(s.description || '').toLowerCase().includes(q);
        if (!match) return false;
      }
    }

    const bucket = getStatementWorkflowBucket(s);
    if (config.allWorkflowFilter === 'APPROVED_ONLY' && bucket !== 'APPROVED') return false;
    if (
      config.allWorkflowFilter === 'IN_REVIEW_AND_APPROVED' &&
      bucket !== 'APPROVED' &&
      bucket !== 'IN_REVIEW'
    ) {
      return false;
    }

    return true;
  });

  const allBreakdowns = filteredStmtsForSummary.map(buildBreakdown);

  const effectiveTarget =
    targetStatement || projStmtsAll[projStmtsAll.length - 1] || ({
      id: 'empty',
      projectId: selectedProjectId,
      number: '---',
      date: '---',
      startDate: '---',
      endDate: '---',
      description: 'صورت‌وضعیتی ثبت نشده است',
      selectedMinuteIds: [],
      status: WorkflowStatus.DRAFT,
    } as Statement);

  const breakdown = buildBreakdown(effectiveTarget);

  // Build Estimate Lookup Map by Composite Key (${plId}__${code})
  const estimateLookup = new Map<
    string,
    {
      qty: number;
      raw: number;
      coeff: number;
      unitPrice: number;
      itemType: ItemType;
      independentCoef: number;
      chapterCode?: string;
      weightPercent?: number;
    }
  >();
  let totalEstimateCoeff = 0;

  if (!isCbs) {
    estimates
      .filter(
        (e) =>
          String(e.projectId) === String(selectedProjectId) &&
          !(e as any).isArchived &&
          checkItemVisibility(e, 'estimate'),
      )
      .forEach((e) => {
        const plId = getUnifiedPlId(project, e.priceListId);
        const key = makeCompositeItemKey(plId, e.code);
        const mult = getMultipliers(e.code, e.itemType, e.independentCoefficient).total || 1;
        const qty = Number(e.quantity || 0);
        const up = Number(e.unitPrice || 0);
        const raw = qty * up;
        const coeff = raw * mult;
        totalEstimateCoeff += coeff;

        const resolvedType = resolveEstimateItemType(e, findPriceListItem);
        const prev = estimateLookup.get(key);
        if (prev) {
          prev.qty += qty;
          prev.raw += raw;
          prev.coeff += coeff;
        } else {
          estimateLookup.set(key, {
            qty,
            raw,
            coeff,
            unitPrice: up,
            itemType: resolvedType,
            independentCoef: Number(e.independentCoefficient || 1),
          });
        }
      });
  } else if (cbsResolver) {
    // For CBS / Lump-Sum / Cost-Plus contracts, populate estimateLookup from cbsNodes leaf packages
    const cbsLeaves = cbsResolver.leafNodes;
    cbsLeaves.forEach((n: any) => {
      const code = String(n.code || '').trim();
      if (!code) return;
      const hInfo = cbsResolver.resolveItem(code, n.title);
      const key = makeCompositeItemKey(hInfo.rootId, code);
      const totalPrice = hInfo.nodeBudget;
      const qty = hInfo.nodeTargetQty;
      const up = hInfo.nodeUnitPrice;
      if (!estimateLookup.has(key)) {
        totalEstimateCoeff += totalPrice;
        estimateLookup.set(key, {
          qty,
          raw: totalPrice,
          coeff: totalPrice,
          unitPrice: up,
          itemType: 'NORMAL' as ItemType,
          independentCoef: 1,
          chapterCode: hInfo.headingCode,
          weightPercent: hInfo.nodeWeight,
        });
      }
    });
    // Also fallback to any estimate rows that might exist in CBS projects without cbsNodes
    estimates
      .filter(
        (e) =>
          String(e.projectId) === String(selectedProjectId) &&
          !(e as any).isArchived &&
          checkItemVisibility(e, 'estimate'),
      )
      .forEach((e) => {
        const hInfo = cbsResolver.resolveItem(e.code, e.description);
        const key = makeCompositeItemKey(hInfo.rootId, e.code);
        if (estimateLookup.has(key)) return;
        const qty = Number(e.quantity || 0) || 100;
        const up = Number(e.unitPrice || 0);
        const totalPrice = qty * up;
        totalEstimateCoeff += totalPrice;
        estimateLookup.set(key, {
          qty,
          raw: totalPrice,
          coeff: totalPrice,
          unitPrice: up,
          itemType: 'NORMAL' as ItemType,
          independentCoef: 1,
          chapterCode: hInfo.headingCode,
          weightPercent: Number((e as any).weightPercent || hInfo.nodeWeight || 0),
        });
      });
  }

  // Build Teksa Metre Detail Rows AND Aggregated Items (with Previous vs Current Period)
  const originMap = getCumulativeMinuteOriginMap(effectiveTarget);
  const metreDetailRows: TeksaMetreDetailRow[] = [];
  const itemAggMap = new Map<string, TeksaAggregatedItemRow>();
  const sampleDescByBookChapter = new Map<string, string[]>();

  const priceListMap = new Map<string, PriceList>();
  (project?.priceLists || []).forEach((pl) => priceListMap.set(pl.id, pl));

  const getPriceListObj = (plId: string): PriceList | undefined => priceListMap.get(plId);

  const cbsRootMetaMap = new Map<string, { code: string; title: string; weight: number; budget: number }>();
  const cbsHeadingMetaMap = new Map<string, { code: string; title: string; weight: number; budget: number }>();

  const processMinuteForStatement = (minId: string) => {
    const min = minuteById.get(minId);
    if (!isMinuteAllowedInStatement(min) || !min) return;
    const isCurrentPeriod = breakdown.currentPeriodMinuteIds.has(minId);
    const originStmtNum = originMap.get(minId) || effectiveTarget.number;
    const periodOriginLabel = isCurrentPeriod
      ? 'دوره جاری'
      : `تا دوره قبل (ص.و ${originStmtNum})`;

    const rowMetres = metres.filter(
      (m) =>
        m.minuteId === minId &&
        String(m.projectId) === String(selectedProjectId) &&
        !(m as any).isArchived,
    );

    rowMetres.forEach((m) => {
      // Exclude unapproved new-price items from payable Teksa 1-5 tables when statement hold is active
      if (isRowHeldForNewPrice(m)) return;

      const hInfo =
        isCbs && cbsResolver
          ? cbsResolver.resolveItem(m.itemCode, m.description, m.wbsTitle)
          : undefined;
      const isPercentBasis =
        isCbs && cbsResolver ? cbsResolver.isRowPercentBasis(m, hInfo) : false;

      const plId = isCbs && hInfo ? hInfo.rootId : getUnifiedPlId(project, m.priceListId);
      const plObj = getPriceListObj(plId);
      const plTitle =
        isCbs && hInfo ? hInfo.rootTitle : getPriceListDisplayTitle(project, plId);
      const chapterCode =
        isCbs && hInfo ? hInfo.headingCode : normalizeChapterCode(m.itemCode);
      const compositeKey = makeCompositeItemKey(plId, m.itemCode);

      if (isCbs && hInfo) {
        if (!cbsRootMetaMap.has(hInfo.rootId)) {
          cbsRootMetaMap.set(hInfo.rootId, {
            code: hInfo.rootCode,
            title: hInfo.rootTitle,
            weight: hInfo.rootWeight,
            budget: hInfo.rootBudget,
          });
        }
        const bcKey = `${hInfo.rootId}__${hInfo.headingCode}`;
        if (!cbsHeadingMetaMap.has(bcKey)) {
          cbsHeadingMetaMap.set(bcKey, {
            code: hInfo.headingCode,
            title: hInfo.headingTitle,
            weight: hInfo.headingWeight,
            budget: hInfo.headingBudget,
          });
        }
      }

      const descBucketKey = `${plId}__${chapterCode}`;
      if (!sampleDescByBookChapter.has(descBucketKey)) {
        sampleDescByBookChapter.set(descBucketKey, []);
      }
      sampleDescByBookChapter.get(descBucketKey)!.push(m.description || '');

      const chapterTitle =
        isCbs && hInfo
          ? hInfo.headingTitle
          : getDisciplineChapterTitle(
              chapterCode,
              plObj,
              plTitle,
              sampleDescByBookChapter.get(descBucketKey),
            );

      const up = getRowEffectivePrice(m);
      const resolvedType = resolveEstimateItemType(
        {
          code: m.itemCode,
          itemCode: m.itemCode,
          itemType: m.itemType,
          description: m.description,
          independentCoefficient: m.independentCoefficient,
          priceListId: m.priceListId,
        },
        findPriceListItem,
      );
      const multInfo = getMultipliers(m.itemCode, resolvedType, m.independentCoefficient, {
        isUnbudgetedBasePriceListItem: isRowUnbudgetedBase(m, resolvedType),
      });
      const effectiveMultiplier = multInfo.total || 1;

      const finalQty = Number(m.partialTotal || 0);
      const cQty = m.contractorTotal !== undefined ? Number(m.contractorTotal) : finalQty;
      const consQty = m.consultantTotal !== undefined ? Number(m.consultantTotal) : cQty;
      const empQty = m.employerTotal !== undefined ? Number(m.employerTotal) : consQty;
      const hasAuditDiff =
        Math.abs(consQty - cQty) > 0.0001 || Math.abs(empQty - consQty) > 0.0001;

      const unitLabel = String(m.unit || hInfo?.nodeUnit || '').trim();
      const basisLabel = isCbs
        ? isPercentBasis
          ? 'درصد وزنی'
          : unitLabel && unitLabel !== '---'
            ? unitLabel
            : 'مقداری'
        : unitLabel || '-';
      const fmtVal = (v: number) =>
        isCbs && cbsResolver
          ? cbsResolver.formatValue(v, isPercentBasis, unitLabel)
          : formatFaNumber(v);

      metreDetailRows.push({
        row: m,
        minuteNumber: min.number || '---',
        minuteDate: min.date || '---',
        minuteDesc: min.description || '',
        isCurrentPeriod,
        periodOriginLabel,
        priceListId: plId,
        priceListTitle: plTitle,
        chapterCode,
        chapterTitle,
        code: m.itemCode,
        compositeKey,
        resolvedType,
        count: Number(m.contractorCount ?? m.count ?? 1),
        length: Number(m.contractorLength ?? m.length ?? 1),
        width: Number(m.contractorWidth ?? m.width ?? 1),
        height: Number(m.contractorHeight ?? m.height ?? 1),
        metreMultiplier: Number(m.contractorMultiplier ?? m.multiplier ?? 1),
        finalQty,
        contractorQty: cQty,
        consultantQty: consQty,
        employerQty: empQty,
        isDeduction: Boolean(m.isDeduction || finalQty < 0),
        hasAuditDiff,
        isPercentBasis,
        basisLabel,
        formattedFinalQty: fmtVal(finalQty),
        formattedContractorQty: fmtVal(cQty),
        formattedConsultantQty: fmtVal(consQty),
        formattedEmployerQty: fmtVal(empQty),
      });

      const lineRaw = finalQty * up;
      const lineCoeff = lineRaw * effectiveMultiplier;
      const lineContRaw = cQty * up;
      const lineContCoeff = lineContRaw * effectiveMultiplier;
      const lineConsRaw = consQty * up;
      const lineConsCoeff = lineConsRaw * effectiveMultiplier;
      const lineEmpRaw = empQty * up;
      const lineEmpCoeff = lineEmpRaw * effectiveMultiplier;

      const estEntry = estimateLookup.get(compositeKey);
      const existing = itemAggMap.get(compositeKey);
      const contractBudget = Number(project?.initialBudget || 0);
      const pkgBudget = estEntry?.coeff || hInfo?.nodeBudget || 0;
      const pkgWeight =
        estEntry?.weightPercent ||
        hInfo?.nodeWeight ||
        (contractBudget > 0 && pkgBudget > 0 ? (pkgBudget / contractBudget) * 100 : 0);

      if (existing) {
        if (isCurrentPeriod) {
          existing.currQty += finalQty;
          existing.currRaw += lineRaw;
          existing.currCoeff += lineCoeff;
        } else {
          existing.prevQty += finalQty;
          existing.prevRaw += lineRaw;
          existing.prevCoeff += lineCoeff;
        }
        existing.cumQty += finalQty;
        existing.cumRaw += lineRaw;
        existing.cumCoeff += lineCoeff;

        existing.contractorQty += cQty;
        existing.contractorRaw += lineContRaw;
        existing.contractorCoeff += lineContCoeff;

        existing.consultantQty += consQty;
        existing.consultantRaw += lineConsRaw;
        existing.consultantCoeff += lineConsCoeff;

        existing.employerQty += empQty;
        existing.employerRaw += lineEmpRaw;
        existing.employerCoeff += lineEmpCoeff;

        if (existing.unitPrice === 0 && up > 0) existing.unitPrice = up;
        existing.chapterTitle = chapterTitle;
      } else {
        itemAggMap.set(compositeKey, {
          compositeKey,
          priceListId: plId,
          priceListTitle: plTitle,
          chapterCode,
          chapterTitle,
          code: m.itemCode,
          desc: m.description,
          unit: m.unit || hInfo?.nodeUnit || '-',
          resolvedType,
          resolvedTypeLabel: getItemTypeFormalLabel(resolvedType),
          independentCoefficient: Number(m.independentCoefficient || 1),
          effectiveMultiplier,
          unitPrice: up,
          estimateQty: estEntry?.qty || (isCbs ? (isPercentBasis ? 100 : hInfo?.nodeTargetQty || 0) : 0),
          estimateRaw: estEntry?.raw || hInfo?.nodeBudget || 0,
          estimateCoeff: pkgBudget,
          prevQty: isCurrentPeriod ? 0 : finalQty,
          currQty: isCurrentPeriod ? finalQty : 0,
          cumQty: finalQty,
          contractorQty: cQty,
          consultantQty: consQty,
          employerQty: empQty,
          prevRaw: isCurrentPeriod ? 0 : lineRaw,
          currRaw: isCurrentPeriod ? lineRaw : 0,
          cumRaw: lineRaw,
          prevCoeff: isCurrentPeriod ? 0 : lineCoeff,
          currCoeff: isCurrentPeriod ? lineCoeff : 0,
          cumCoeff: lineCoeff,
          contractorRaw: lineContRaw,
          contractorCoeff: lineContCoeff,
          consultantRaw: lineConsRaw,
          consultantCoeff: lineConsCoeff,
          employerRaw: lineEmpRaw,
          employerCoeff: lineEmpCoeff,
          deviationPercent: 0,
          hasAuditDiff: false,
          auditLabel: 'تطابق کامل',
          isPercentBasis,
          basisLabel,
          weightPercent: pkgWeight,
        });
      }
    });
  };

  originMap.forEach((_, minId) => processMinuteForStatement(minId));

  // Finalize audit labels, formatted CBS values, and estimate deviation percentages
  const aggregatedItems = Array.from(itemAggMap.values()).map((it) => {
    const isEmpDiff = Math.abs(it.employerQty - it.consultantQty) > 0.001;
    const isConsDiff = Math.abs(it.consultantQty - it.contractorQty) > 0.001;
    const deviationPercent =
      it.estimateQty > 0 ? ((it.cumQty - it.estimateQty) / it.estimateQty) * 100 : 0;
    const fmt = (v: number) =>
      isCbs && cbsResolver
        ? cbsResolver.formatValue(v, Boolean(it.isPercentBasis), it.unit)
        : formatFaNumber(v);
    return {
      ...it,
      deviationPercent,
      hasAuditDiff: isEmpDiff || isConsDiff,
      auditLabel: isEmpDiff ? 'اصلاح کارفرما' : isConsDiff ? 'اصلاح مشاور' : 'تطابق کامل',
      formattedPrevQty: fmt(it.prevQty),
      formattedCurrQty: fmt(it.currQty),
      formattedCumQty: fmt(it.cumQty),
      formattedEstimateQty: it.estimateQty > 0 ? fmt(it.estimateQty) : '---',
      formattedContractorQty: fmt(it.contractorQty),
      formattedConsultantQty: fmt(it.consultantQty),
      formattedEmployerQty: fmt(it.employerQty),
    };
  });

  // Sort items naturally by price list / root -> chapter / heading -> code
  aggregatedItems.sort((a, b) => {
    const rootA = cbsRootMetaMap.get(a.priceListId)?.code || a.priceListTitle;
    const rootB = cbsRootMetaMap.get(b.priceListId)?.code || b.priceListTitle;
    const plCmp = isCbs
      ? rootA.localeCompare(rootB, undefined, { numeric: true })
      : a.priceListTitle.localeCompare(b.priceListTitle, 'fa');
    if (plCmp !== 0) return plCmp;
    const chCmp = a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true });
    if (chCmp !== 0) return chCmp;
    return a.code.localeCompare(b.code, undefined, { numeric: true });
  });

  // Compute Estimate Chapter Totals per PriceList/Root + Chapter/Heading
  const estByBookChapter = new Map<string, { raw: number; coeff: number }>();
  const estByBook = new Map<string, number>();
  estimateLookup.forEach((estVal, compKey) => {
    const [plId, code] = compKey.split('__');
    const ch = isCbs && estVal.chapterCode ? estVal.chapterCode : normalizeChapterCode(code);
    const bcKey = `${plId}__${ch}`;
    const prevBc = estByBookChapter.get(bcKey) || { raw: 0, coeff: 0 };
    prevBc.raw += estVal.raw;
    prevBc.coeff += estVal.coeff;
    estByBookChapter.set(bcKey, prevBc);

    estByBook.set(plId, (estByBook.get(plId) || 0) + estVal.coeff);
  });

  // Project coefficients structure
  const projCoeffs: any = project?.coefficients || {};
  const regional = Number(projCoeffs.regional || 1);
  const overhead = Number(projCoeffs.overhead || 1);
  const contractorCoef = Number(projCoeffs.contractor || 1);
  const equipment = Number(projCoeffs.equipment || 1);
  const others = Number(projCoeffs.others || 1);
  const generalCoefficients: { name: string; value: number }[] = Array.isArray(
    projCoeffs.generalCoefficients,
  )
    ? projCoeffs.generalCoefficients.map((gc: any) => ({
        name: String(gc.name || 'ضریب عمومی'),
        value: Number(gc.value || 1),
      }))
    : [];

  let baseMultiplier = regional * overhead * contractorCoef * equipment * others;
  generalCoefficients.forEach((gc) => {
    baseMultiplier *= gc.value || 1;
  });

  // Group into Books -> Chapters -> Items
  const bookMap = new Map<string, TeksaBookRow>();
  let totalAllBooksCoeff = 0;

  const normalTotals = { prevCoeff: 0, currCoeff: 0, cumCoeff: 0, raw: 0 };
  const starredTotals = { prevCoeff: 0, currCoeff: 0, cumCoeff: 0, raw: 0 };
  const invoiceTotals = { prevCoeff: 0, currCoeff: 0, cumCoeff: 0, raw: 0 };

  aggregatedItems.forEach((it) => {
    totalAllBooksCoeff += it.cumCoeff;

    if (it.resolvedType === 'STARRED') {
      starredTotals.prevCoeff += it.prevCoeff;
      starredTotals.currCoeff += it.currCoeff;
      starredTotals.cumCoeff += it.cumCoeff;
      starredTotals.raw += it.cumRaw;
    } else if (it.resolvedType === 'INVOICE') {
      invoiceTotals.prevCoeff += it.prevCoeff;
      invoiceTotals.currCoeff += it.currCoeff;
      invoiceTotals.cumCoeff += it.cumCoeff;
      invoiceTotals.raw += it.cumRaw;
    } else {
      normalTotals.prevCoeff += it.prevCoeff;
      normalTotals.currCoeff += it.currCoeff;
      normalTotals.cumCoeff += it.cumCoeff;
      normalTotals.raw += it.cumRaw;
    }

    const contractBudgetSafe = Number(project?.initialBudget || 0);
    if (!bookMap.has(it.priceListId)) {
      const plObj = getPriceListObj(it.priceListId);
      const discCode = detectBookDiscipline(plObj, it.priceListTitle);
      const rootMeta = isCbs ? cbsRootMetaMap.get(it.priceListId) : undefined;
      const discLabel = isCbs
        ? 'بخش کلان ساختار شکست'
        : plObj?.disciplineTitle ||
          (discCode === 'MECHANICAL'
            ? 'تاسیسات مکانیکی'
            : discCode === 'ELECTRICAL'
              ? 'تاسیسات برقی'
              : discCode === 'ROAD'
                ? 'راه، محوطه و باند'
                : 'ابنیه و ساختمان');
      const bookEst =
        (isCbs ? rootMeta?.budget : 0) || estByBook.get(it.priceListId) || 0;
      const bookWeight = isCbs
        ? rootMeta?.weight || (contractBudgetSafe > 0 && bookEst > 0 ? (bookEst / contractBudgetSafe) * 100 : 0)
        : 0;
      bookMap.set(it.priceListId, {
        priceListId: it.priceListId,
        priceListTitle: it.priceListTitle,
        bookCode: isCbs ? rootMeta?.code || '' : undefined,
        disciplineLabel: discLabel,
        itemCount: 0,
        chapterCount: 0,
        estimateCoeff: bookEst,
        prevRaw: 0,
        currRaw: 0,
        cumRaw: 0,
        prevCoeff: 0,
        currCoeff: 0,
        cumCoeff: 0,
        normalCoeff: 0,
        starredCoeff: 0,
        invoiceCoeff: 0,
        contractorCoeff: 0,
        consultantCoeff: 0,
        employerCoeff: 0,
        progressPercent: 0,
        sharePercent: 0,
        weightPercent: bookWeight,
        chapters: [],
      });
    }

    const book = bookMap.get(it.priceListId)!;
    book.itemCount += 1;
    book.prevRaw += it.prevRaw;
    book.currRaw += it.currRaw;
    book.cumRaw += it.cumRaw;
    book.prevCoeff += it.prevCoeff;
    book.currCoeff += it.currCoeff;
    book.cumCoeff += it.cumCoeff;
    book.contractorCoeff += it.contractorCoeff;
    book.consultantCoeff += it.consultantCoeff;
    book.employerCoeff += it.employerCoeff;

    if (it.resolvedType === 'STARRED') book.starredCoeff += it.cumCoeff;
    else if (it.resolvedType === 'INVOICE') book.invoiceCoeff += it.cumCoeff;
    else book.normalCoeff += it.cumCoeff;

    let chap = book.chapters.find((c) => c.chapterCode === it.chapterCode);
    if (!chap) {
      // Normalized matching for chapter coefficient
      const chapMatch = (projCoeffs.chapterCoefficients || []).find(
        (cc: any) => normalizeChapterCode(cc.chapterCode) === it.chapterCode,
      );
      const chapterCoeff = isCbs ? 1 : chapMatch ? Number(chapMatch.multiplier || 1) : 1;
      const bcKey = `${it.priceListId}__${it.chapterCode}`;
      const bcEst = estByBookChapter.get(bcKey) || {
        raw: 0,
        coeff: 0,
      };
      const headMeta = isCbs ? cbsHeadingMetaMap.get(bcKey) : undefined;
      const chapEst = (isCbs ? headMeta?.budget : 0) || bcEst.coeff;
      const chapWeight = isCbs
        ? headMeta?.weight || (contractBudgetSafe > 0 && chapEst > 0 ? (chapEst / contractBudgetSafe) * 100 : 0)
        : 0;
      chap = {
        priceListId: it.priceListId,
        priceListTitle: it.priceListTitle,
        chapterCode: it.chapterCode,
        chapterTitle: it.chapterTitle,
        chapterCoeff,
        totalCoeffMultiplier: isCbs ? it.effectiveMultiplier || 1 : baseMultiplier * chapterCoeff,
        itemCount: 0,
        estimateRaw: chapEst || bcEst.raw,
        estimateCoeff: chapEst,
        prevRaw: 0,
        currRaw: 0,
        cumRaw: 0,
        prevCoeff: 0,
        currCoeff: 0,
        cumCoeff: 0,
        contractorRaw: 0,
        contractorCoeff: 0,
        consultantRaw: 0,
        consultantCoeff: 0,
        employerRaw: 0,
        employerCoeff: 0,
        progressPercent: 0,
        weightPercent: chapWeight,
        items: [],
      };
      book.chapters.push(chap);
    }

    chap.itemCount += 1;
    chap.prevRaw += it.prevRaw;
    chap.currRaw += it.currRaw;
    chap.cumRaw += it.cumRaw;
    chap.prevCoeff += it.prevCoeff;
    chap.currCoeff += it.currCoeff;
    chap.cumCoeff += it.cumCoeff;
    chap.contractorRaw += it.contractorRaw;
    chap.contractorCoeff += it.contractorCoeff;
    chap.consultantRaw += it.consultantRaw;
    chap.consultantCoeff += it.consultantCoeff;
    chap.employerRaw += it.employerRaw;
    chap.employerCoeff += it.employerCoeff;
    chap.items.push(it);
  });

  const books = Array.from(bookMap.values())
    .sort((a, b) =>
      isCbs
        ? String(a.bookCode || a.priceListTitle).localeCompare(
            String(b.bookCode || b.priceListTitle),
            undefined,
            { numeric: true },
          )
        : a.priceListTitle.localeCompare(b.priceListTitle, 'fa'),
    )
    .map((book) => {
      book.chapters.sort((a, b) =>
        a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true }),
      );
      book.chapters.forEach((ch) => {
        ch.progressPercent = ch.estimateCoeff > 0 ? (ch.cumCoeff / ch.estimateCoeff) * 100 : 0;
      });
      book.chapterCount = book.chapters.length;
      book.progressPercent =
        book.estimateCoeff > 0 ? (book.cumCoeff / book.estimateCoeff) * 100 : 0;
      book.sharePercent =
        totalAllBooksCoeff > 0 ? (book.cumCoeff / totalAllBooksCoeff) * 100 : 0;
      return book;
    });

  // Sort detail rows for Teksa Metre: priceList -> chapter -> itemCode -> minuteNumber
  metreDetailRows.sort((a, b) => {
    const plCmp = a.priceListTitle.localeCompare(b.priceListTitle, 'fa');
    if (plCmp !== 0) return plCmp;
    const chCmp = a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true });
    if (chCmp !== 0) return chCmp;
    const codeCmp = a.code.localeCompare(b.code, undefined, { numeric: true });
    if (codeCmp !== 0) return codeCmp;
    return parsePersianNum(a.minuteNumber) - parsePersianNum(b.minuteNumber);
  });

  // =====================================================================
  // Comparison Computation (with Composite Key + Selectable Baseline!)
  // =====================================================================
  const prevAutoStmt = getPreviousStatementFor(effectiveTarget);
  const isEstimateBaseline = config.compareBaseStatementId === 'ESTIMATE';
  const chosenBaseStmt =
    isEstimateBaseline
      ? null
      : config.compareBaseStatementId && config.compareBaseStatementId !== 'AUTO_PREV'
        ? stmtById.get(config.compareBaseStatementId) || prevAutoStmt
        : prevAutoStmt;

  const baseItemsMap = new Map<
    string,
    {
      priceListId: string;
      priceListTitle: string;
      chapterCode: string;
      chapterTitle: string;
      code: string;
      desc: string;
      unit: string;
      unitPrice: number;
      qty: number;
      coeffAmnt: number;
    }
  >();

  if (isEstimateBaseline) {
    if (isCbs && cbsResolver && cbsResolver.leafNodes.length > 0) {
      cbsResolver.leafNodes.forEach((n: any) => {
        const code = String(n.code || '').trim();
        if (!code) return;
        const hInfo = cbsResolver.resolveItem(code, n.title);
        const key = makeCompositeItemKey(hInfo.rootId, code);
        baseItemsMap.set(key, {
          priceListId: hInfo.rootId,
          priceListTitle: hInfo.rootTitle,
          chapterCode: hInfo.headingCode,
          chapterTitle: hInfo.headingTitle,
          code,
          desc: hInfo.nodeTitle || n.title || code,
          unit: hInfo.isNodePercentBased ? 'درصد' : hInfo.nodeUnit || '-',
          unitPrice: hInfo.nodeUnitPrice,
          qty: hInfo.nodeTargetQty,
          coeffAmnt: hInfo.nodeBudget,
        });
      });
    } else {
      estimates
        .filter(
          (e) =>
            String(e.projectId) === String(selectedProjectId) &&
            !(e as any).isArchived &&
            checkItemVisibility(e, 'estimate'),
        )
        .forEach((e) => {
          const hInfo =
            isCbs && cbsResolver ? cbsResolver.resolveItem(e.code, e.description) : undefined;
          const plId = isCbs && hInfo ? hInfo.rootId : getUnifiedPlId(project, e.priceListId);
          const plObj = getPriceListObj(plId);
          const plTitle =
            isCbs && hInfo ? hInfo.rootTitle : getPriceListDisplayTitle(project, plId);
          const ch = isCbs && hInfo ? hInfo.headingCode : normalizeChapterCode(e.code);
          const key = makeCompositeItemKey(plId, e.code);
          const mult = isCbs
            ? 1
            : getMultipliers(e.code, e.itemType, e.independentCoefficient).total || 1;
          const qty = Number(e.quantity || 0);
          const up = Number(e.unitPrice || 0);
          const amnt = qty * up * mult;
          const prev = baseItemsMap.get(key);
          if (prev) {
            prev.qty += qty;
            prev.coeffAmnt += amnt;
          } else {
            baseItemsMap.set(key, {
              priceListId: plId,
              priceListTitle: plTitle,
              chapterCode: ch,
              chapterTitle:
                isCbs && hInfo
                  ? hInfo.headingTitle
                  : getDisciplineChapterTitle(ch, plObj, plTitle, [e.description]),
              code: e.code,
              desc: e.description,
              unit: e.unit || '-',
              unitPrice: up,
              qty,
              coeffAmnt: amnt,
            });
          }
        });
    }
  } else if (chosenBaseStmt) {
    const baseOrigins = getCumulativeMinuteOriginMap(chosenBaseStmt);
    baseOrigins.forEach((_, mid) => {
      const min = minuteById.get(mid);
      if (!isMinuteAllowedInStatement(min) || !min) return;
      metres
        .filter(
          (m) =>
            m.minuteId === mid &&
            String(m.projectId) === String(selectedProjectId) &&
            !(m as any).isArchived,
        )
        .forEach((m) => {
          if (isRowHeldForNewPrice(m)) return;
          const hInfo =
            isCbs && cbsResolver
              ? cbsResolver.resolveItem(m.itemCode, m.description, m.wbsTitle)
              : undefined;
          const plId = isCbs && hInfo ? hInfo.rootId : getUnifiedPlId(project, m.priceListId);
          const plObj = getPriceListObj(plId);
          const plTitle =
            isCbs && hInfo ? hInfo.rootTitle : getPriceListDisplayTitle(project, plId);
          const ch = isCbs && hInfo ? hInfo.headingCode : normalizeChapterCode(m.itemCode);
          const key = makeCompositeItemKey(plId, m.itemCode);
          const up = getRowEffectivePrice(m);
          const mult = isCbs
            ? 1
            : getMultipliers(m.itemCode, m.itemType, m.independentCoefficient, {
                isUnbudgetedBasePriceListItem: isRowUnbudgetedBase(m),
              }).total || 1;
          const qty = Number(m.partialTotal || 0);
          const amnt = qty * up * mult;
          const prev = baseItemsMap.get(key);
          if (prev) {
            prev.qty += qty;
            prev.coeffAmnt += amnt;
          } else {
            baseItemsMap.set(key, {
              priceListId: plId,
              priceListTitle: plTitle,
              chapterCode: ch,
              chapterTitle:
                isCbs && hInfo
                  ? hInfo.headingTitle
                  : getDisciplineChapterTitle(ch, plObj, plTitle, [m.description]),
              code: m.itemCode,
              desc: m.description,
              unit: m.unit || '-',
              unitPrice: up,
              qty,
              coeffAmnt: amnt,
            });
          }
        });
    });
  }

  const currItemsMap = new Map(aggregatedItems.map((it) => [it.compositeKey, it]));
  const allComparisonKeys = new Set([...currItemsMap.keys(), ...baseItemsMap.keys()]);
  const comparisonRows: ComparisonRow[] = [];
  let baseTotalCoeff = 0;
  let currTotalCoeff = 0;
  let newCount = 0;
  let increaseCount = 0;
  let decreaseCount = 0;

  allComparisonKeys.forEach((key) => {
    const curr = currItemsMap.get(key);
    const base = baseItemsMap.get(key);
    const bQty = base?.qty || 0;
    const cQty = curr?.cumQty || 0;
    const bAmnt = base?.coeffAmnt || 0;
    const cAmnt = curr?.cumCoeff || 0;
    const diffQty = cQty - bQty;
    const diffAmnt = cAmnt - bAmnt;

    baseTotalCoeff += bAmnt;
    currTotalCoeff += cAmnt;

    if (Math.abs(diffQty) <= 0.0001 && Math.abs(diffAmnt) <= 1) return;

    let changeKind: ComparisonRow['changeKind'] = 'UNCHANGED';
    let changeLabel = 'بدون تغییر';

    if (Math.abs(bQty) <= 0.0001 && Math.abs(cQty) > 0.0001) {
      changeKind = 'NEW';
      changeLabel = isCbs ? 'بسته کاری جدید' : 'آیتم جدید';
      newCount++;
    } else if (Math.abs(cQty) <= 0.0001 && Math.abs(bQty) > 0.0001) {
      changeKind = 'REMOVED';
      changeLabel = 'حذف / صفر شده';
      decreaseCount++;
    } else if (diffQty > 0.0001) {
      changeKind = 'INCREASE';
      changeLabel = isCbs ? 'افزایش پیشرفت / مقدار' : 'افزایش مقدار';
      increaseCount++;
    } else if (diffQty < -0.0001) {
      changeKind = 'DECREASE';
      changeLabel = isCbs ? 'کاهش پیشرفت / مقدار' : 'کاهش مقدار';
      decreaseCount++;
    } else {
      changeKind = 'PRICE_CHANGE';
      changeLabel = isCbs ? 'تغییر ریالی' : 'تغییر ریالی / ضریب';
    }

    if (config.comparisonChangeFilter === 'NEW_ONLY' && changeKind !== 'NEW') return;
    if (config.comparisonChangeFilter === 'INCREASE_ONLY' && diffAmnt <= 0) return;
    if (config.comparisonChangeFilter === 'DECREASE_ONLY' && diffAmnt >= 0) return;

    const rowIsPct =
      isCbs
        ? curr?.isPercentBasis ??
          (String(base?.unit || '').includes('درصد') || String(base?.unit || '').includes('%'))
        : false;

    comparisonRows.push({
      compositeKey: key,
      priceListId: curr?.priceListId || base?.priceListId || 'default',
      priceListTitle:
        curr?.priceListTitle ||
        base?.priceListTitle ||
        (isCbs ? 'ساختار شکست پیمان' : 'فهرست بهای پیمان'),
      chapterCode: curr?.chapterCode || base?.chapterCode || '00',
      chapterTitle: curr?.chapterTitle || base?.chapterTitle || 'عملیات',
      code: curr?.code || base?.code || '',
      desc: curr?.desc || base?.desc || '',
      unit: curr?.unit || base?.unit || '-',
      unitPrice: curr?.unitPrice || base?.unitPrice || 0,
      baseQty: bQty,
      currQty: cQty,
      diffQty,
      baseAmnt: bAmnt,
      currAmnt: cAmnt,
      diffAmnt,
      contractorDiffAmnt: (curr?.contractorCoeff || 0) - bAmnt,
      changeKind,
      changeLabel,
      isPercentBasis: rowIsPct,
      basisLabel: isCbs ? (rowIsPct ? 'درصد وزنی' : curr?.unit || base?.unit || 'مقداری') : undefined,
    });
  });

  comparisonRows.sort((a, b) => {
    const plCmp = a.priceListTitle.localeCompare(b.priceListTitle, 'fa');
    if (plCmp !== 0) return plCmp;
    const chCmp = a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true });
    if (chCmp !== 0) return chCmp;
    return a.code.localeCompare(b.code, undefined, { numeric: true });
  });

  const totalDiffCoeff = currTotalCoeff - baseTotalCoeff;
  const diffPercent = baseTotalCoeff > 0 ? (totalDiffCoeff / baseTotalCoeff) * 100 : 0;
  const baseLabel = isEstimateBaseline
    ? isCbs
      ? 'مبلغ اولیه ساختار شکست پیمان'
      : 'برآورد منضم به پیمان (قرارداد اولیه)'
    : chosenBaseStmt
      ? `صورت‌وضعیت شماره ${chosenBaseStmt.number} (${chosenBaseStmt.endDate || chosenBaseStmt.date || '---'})`
      : 'فاقد صورت‌وضعیت قبلی (دوره اول)';

  // Resolve digital signatories cleanly
  const sigRecords =
    config.kind === 'SUMMARY_ALL'
      ? filteredStmtsForSummary
      : [effectiveTarget];
  const signatories = resolveAggregatedSignatories(
    sigRecords,
    project,
    config.includeDigitalSignatures,
  );

  return {
    isCbs,
    targetStatement: effectiveTarget,
    breakdown,
    allBreakdowns,
    allProjectStatementsSorted: projStmtsAll,
    metreDetailRows,
    aggregatedItems,
    books,
    totalEstimateCoeff,
    normalTotals,
    starredTotals,
    invoiceTotals,
    coefficientsBreakdown: {
      regional,
      overhead,
      contractor: contractorCoef,
      equipment,
      others,
      generalCoefficients,
      baseMultiplier,
    },
    comparison: {
      baseLabel,
      baseStmt: chosenBaseStmt,
      isEstimateBaseline,
      baseTotalCoeff,
      currTotalCoeff,
      totalDiffCoeff,
      diffPercent,
      rows: comparisonRows,
      newCount,
      increaseCount,
      decreaseCount,
    },
    signatories,
  };
};

// =====================================================================
// Shared Formal HTML Fragment Helpers (Teksa-Style Clean Engineering Tables)
// =====================================================================

const renderStatementSpecCard = (
  bd: StatementBreakdownResult,
  currency: string,
  extraInfo?: string,
): string => {
  const s = bd.statement;
  const revBadge =
    Number(s.revisionNumber || 0) > 0
      ? ` — <strong>نسخه تجدیدنظر Rev.${formatFaNumber(Number(s.revisionNumber))}</strong>`
      : '';
  const supersededBanner = s.isSuperseded
    ? `
      <div style="margin:6px 0 8px 0; padding:8px 12px; border:1.5px solid #dc2626; background:#fef2f2; color:#991b1b; font-size:10.5px; font-weight:700; border-radius:4px;">
        ⚠ این نسخه ابطال و جایگزین شده است (Superseded)${s.supersededByStatementNumber ? ` — جایگزین: صورت‌وضعیت شماره ${escapeHtml(s.supersededByStatementNumber)}` : ''}${s.supersededReason ? ` | علت: ${escapeHtml(s.supersededReason)}` : ''}
      </div>
    `
    : '';
  const revisionReferenceRow =
    s.revisesStatementNumber || s.revisionReason
      ? `
        <tr>
          <td class="spec-lbl">مرجع تجدیدنظر / متمم</td>
          <td class="spec-val" colspan="3">
            ${s.revisesStatementNumber ? `<strong>مرجع: صورت‌وضعیت شماره ${escapeHtml(s.revisesStatementNumber)}</strong>` : ''}
            ${s.revisesStatementNumber && s.revisionReason ? ' — ' : ''}
            ${s.revisionReason ? `علت مستند اصلاح: ${escapeHtml(s.revisionReason)}` : ''}
          </td>
        </tr>
      `
      : '';

  return `
    ${supersededBanner}
    <table class="project-spec-table" style="margin-top:-6px;">
      <tr>
        <td class="spec-lbl">شماره و نوع صورت‌وضعیت</td>
        <td class="spec-val"><strong>شماره ${escapeHtml(s.number)}</strong> — ${escapeHtml(bd.typeLabel)}${revBadge}</td>
        <td class="spec-lbl">بازه دوره کارکرد</td>
        <td class="spec-val">${escapeHtml(s.startDate || '---')} الی ${escapeHtml(s.endDate || '---')}</td>
      </tr>
      <tr>
        <td class="spec-lbl">تاریخ تنظیم / وضعیت</td>
        <td class="spec-val">${escapeHtml(s.date || '---')} | <strong>${escapeHtml(bd.workflowLabel)}</strong></td>
        <td class="spec-lbl">صورت‌جلسات و واحد پول</td>
        <td class="spec-val">${formatFaNumber(s.selectedMinuteIds?.length || 0)} صورت‌جلسه دوره (${formatFaNumber(bd.includedMinutes.length)} تجمعی) | ${escapeHtml(currency)}</td>
      </tr>
      ${revisionReferenceRow}
      ${
        s.description || extraInfo
          ? `
        <tr>
          <td class="spec-lbl">شرح / ملاحظات سند</td>
          <td class="spec-val" colspan="3">${escapeHtml(s.description || '---')}${extraInfo ? ` — <span style="color:#475569;">${escapeHtml(extraInfo)}</span>` : ''}</td>
        </tr>
      `
          : ''
      }
    </table>
  `;
};

const renderWaterfallSettlementTable = (
  bd: StatementBreakdownResult,
  project: Project | undefined,
  currency: string,
): string => {
  const isTaxExempt = Boolean(project?.isTaxExempt);
  const isCbs = isBreakdownContractProject(project);
  return `
    <section class="keep-together block-gap">
      <div class="section-bar">برگ تسویه‌حساب، کسورات قانونی پیمان و خالص قابل پرداخت صورت‌وضعیت (بر اساس ضوابط مالی قرارداد)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width:36px;">ردیف</th>
            <th>شرح ردیف مالی و کسورات قانونی</th>
            <th style="width:72px;">نرخ قرارداد</th>
            <th style="width:135px;">تجمعی تا دوره قبل (${escapeHtml(currency)})</th>
            <th style="width:140px; background:#e2e8f0;">کارکرد دوره جاری (${escapeHtml(currency)})</th>
            <th style="width:145px;">تجمعی تا پایان دوره (${escapeHtml(currency)})</th>
          </tr>
        </thead>
        <tbody>
          <tr style="background:#f8fafc; font-weight:700;">
            <td class="center-cell">۱</td>
            <td class="desc-cell"><strong>${
              isCbs
                ? 'مبلغ ناخالص کارکرد ساختار شکست (تأییدشده)'
                : 'مبلغ ناخالص کارکرد با اعمال ضرایب پیمان'
            }</strong></td>
            <td class="center-cell">۱۰۰٪</td>
            <td class="num-cell">${formatAccountingCurrency(bd.previousCoeff)}</td>
            <td class="num-cell highlight-col strong">${formatAccountingCurrency(bd.periodCoeff)}</td>
            <td class="num-cell strong">${formatAccountingCurrency(bd.cumulativeCoeff)}</td>
          </tr>
          <tr>
            <td class="center-cell">۲</td>
            <td class="desc-cell">کسر می‌شود: سپرده حسن انجام کار (ماده ۳۵ شرایط عمومی پیمان)</td>
            <td class="center-cell">${formatFaNumber(bd.perfPct)}٪-</td>
            <td class="num-cell">${bd.applyDeductions ? `(${formatFaCurrency(bd.cumPerformance - bd.periodPerformance)})` : '۰'}</td>
            <td class="num-cell highlight-col">${bd.applyDeductions ? `(${formatFaCurrency(bd.periodPerformance)})` : '۰'}</td>
            <td class="num-cell">${bd.applyDeductions ? `(${formatFaCurrency(bd.cumPerformance)})` : '۰'}</td>
          </tr>
          <tr>
            <td class="center-cell">۳</td>
            <td class="desc-cell">کسر می‌شود: حق بیمه تامین اجتماعی پیمان (ماده ۳۸)</td>
            <td class="center-cell">${formatFaNumber(bd.insPct)}٪-</td>
            <td class="num-cell">${bd.applyDeductions ? `(${formatFaCurrency(bd.cumInsurance - bd.periodInsurance)})` : '۰'}</td>
            <td class="num-cell highlight-col">${bd.applyDeductions ? `(${formatFaCurrency(bd.periodInsurance)})` : '۰'}</td>
            <td class="num-cell">${bd.applyDeductions ? `(${formatFaCurrency(bd.cumInsurance)})` : '۰'}</td>
          </tr>
          ${
            bd.taxPct > 0
              ? `
            <tr>
              <td class="center-cell">۴</td>
              <td class="desc-cell">کسر می‌شود: مالیات تکلیفی قرارداد</td>
              <td class="center-cell">${formatFaNumber(bd.taxPct)}٪-</td>
              <td class="num-cell">(${formatFaCurrency(bd.cumTax - bd.periodTax)})</td>
              <td class="num-cell highlight-col">(${formatFaCurrency(bd.periodTax)})</td>
              <td class="num-cell">(${formatFaCurrency(bd.cumTax)})</td>
            </tr>
          `
              : ''
          }
          ${
            bd.advPct > 0
              ? `
            <tr>
              <td class="center-cell">۵</td>
              <td class="desc-cell">کسر می‌شود: استهلاک پیش‌پرداخت (ماده ۳۶)</td>
              <td class="center-cell">${formatFaNumber(bd.advPct)}٪-</td>
              <td class="num-cell">(${formatFaCurrency(bd.cumAdvance - bd.periodAdvance)})</td>
              <td class="num-cell highlight-col">(${formatFaCurrency(bd.periodAdvance)})</td>
              <td class="num-cell">(${formatFaCurrency(bd.cumAdvance)})</td>
            </tr>
          `
              : ''
          }
          ${
            bd.materialsOnSiteCumulative > 0 || bd.materialsOnSitePrevious > 0
              ? `
            <tr>
              <td class="center-cell">م۳۷</td>
              <td class="desc-cell">اضافه/تعدیل می‌شود: مصالح پای کار تاییدشده (ماده ۳۷ نشریه ۴۳۱۱)</td>
              <td class="center-cell">پای‌کار</td>
              <td class="num-cell">${formatAccountingCurrency(bd.materialsOnSitePrevious)}</td>
              <td class="num-cell highlight-col">${formatAccountingCurrency(bd.materialsOnSitePeriod)}</td>
              <td class="num-cell">${formatAccountingCurrency(bd.materialsOnSiteCumulative)}</td>
            </tr>
          `
              : ''
          }
          <tr>
            <td class="center-cell">${bd.taxPct > 0 || bd.advPct > 0 ? '۶' : '۴'}</td>
            <td class="desc-cell">اضافه می‌شود: مالیات و عوارض بر ارزش افزوده (VAT)</td>
            <td class="center-cell">${isTaxExempt ? 'معاف' : `${formatFaNumber(bd.vatPct)}٪+`}</td>
            <td class="num-cell">${formatAccountingCurrency(bd.cumVat - bd.periodVat)}</td>
            <td class="num-cell highlight-col">${formatAccountingCurrency(bd.periodVat)}</td>
            <td class="num-cell">${formatAccountingCurrency(bd.cumVat)}</td>
          </tr>
          ${
            bd.customDeductionsCumulative > 0 || bd.customDeductionsPeriod > 0
              ? `
            <tr>
              <td class="center-cell">ک</td>
              <td class="desc-cell">کسر می‌شود: کسورات موردی و قراردادی (جریمه تاخیر ماده ۵۰ / خسارت کنترل کیفیت / علی‌الحساب)</td>
              <td class="center-cell">موردی-</td>
              <td class="num-cell">(${formatFaCurrency(bd.customDeductionsPrevious)})</td>
              <td class="num-cell highlight-col">(${formatFaCurrency(bd.customDeductionsPeriod)})</td>
              <td class="num-cell">(${formatFaCurrency(bd.customDeductionsCumulative)})</td>
            </tr>
          `
              : ''
          }
          ${
            bd.customAdditionsCumulative > 0 || bd.customAdditionsPeriod > 0
              ? `
            <tr>
              <td class="center-cell">ا</td>
              <td class="desc-cell">اضافه می‌شود: اضافات موردی و قراردادی مصوب</td>
              <td class="center-cell">موردی+</td>
              <td class="num-cell">${formatAccountingCurrency(bd.customAdditionsPrevious)}</td>
              <td class="num-cell highlight-col">${formatAccountingCurrency(bd.customAdditionsPeriod)}</td>
              <td class="num-cell">${formatAccountingCurrency(bd.customAdditionsCumulative)}</td>
            </tr>
          `
              : ''
          }
        </tbody>
        <tfoot>
          <tr class="grand-total-row">
            <td colspan="3" style="text-align:right; padding:6px 10px;">خالص مبلغ قابل پرداخت صورت‌وضعیت پس از کسورات قانونی، ارزش افزوده و اقلام قراردادی:</td>
            <td class="num-cell">${formatAccountingCurrency(bd.cumNetPayable - bd.periodNetPayable)}</td>
            <td class="num-cell" style="background:#0f172a; color:#ffffff; font-size:9.5pt;">${formatAccountingCurrency(bd.periodNetPayable)}</td>
            <td class="num-cell">${formatAccountingCurrency(bd.cumNetPayable)}</td>
          </tr>
        </tfoot>
      </table>
      <div class="sub-note-bar" style="border-top:none; padding:6px 10px; font-weight:700;">
        مبلغ خالص قابل پرداخت دوره جاری به حروف: <span style="color:#0f172a; font-weight:800;">${escapeHtml(numberToPersianWords(bd.periodNetPayable, currency))}</span>
        ${!bd.applyDeductions ? ' <span style="color:#b45309;">(تنظیم‌شده در حالت بدون اعمال کسورات قانونی)</span>' : ''}
        ${project?.contractType === 'COST_PLUS' && (project as any)?.costPlusTerms?.deductionsOnFeeOnly ? ' <span style="color:#0369a1;">(مبنای محاسبه کسورات قانونی و ارزش افزوده صرفاً حق‌الزحمه مدیریت پیمان)</span>' : ''}
        ${bd.isFromFinancialSnapshot ? ' <span style="color:#047857;">(استناد به مبالغ منجمدشده تایید نهایی)</span>' : ''}
      </div>
    </section>
  `;
};

const renderCoefficientsWaterfallSection = (
  workspace: ComputedStatementWorkspace,
  currency: string,
): string => {
  const cb = workspace.coefficientsBreakdown;
  const activeCoeffs: { name: string; value: number }[] = [
    { name: 'ضریب منطقه‌ای', value: cb.regional },
    { name: 'ضریب بالاسری', value: cb.overhead },
    { name: 'ضریب پیشنهادی پیمانکار (پلوس/مینوس)', value: cb.contractor },
    { name: 'ضریب تجهیز کارگاه', value: cb.equipment },
    { name: 'سایر ضرایب عمومی', value: cb.others },
    ...cb.generalCoefficients,
  ];

  return `
    <section class="keep-together block-gap">
      <div class="section-bar">آنالیز اعمال ضرایب پیمان و تفکیک نوع ردیف‌ها (عادی، ستاره‌دار، فاکتوری)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th>شرح ضریب / گروه اقلام</th>
            <th style="width:95px;">مقدار ضریب</th>
            <th style="width:145px;">تجمعی تا دوره قبل (${escapeHtml(currency)})</th>
            <th style="width:145px;">دوره جاری (${escapeHtml(currency)})</th>
            <th style="width:155px;">تجمعی تا پایان دوره (${escapeHtml(currency)})</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="desc-cell">جمع مبلغ پایه (خام) کل اقلام کارکرد</td>
            <td class="num-cell">۱.۰۰۰۰</td>
            <td class="num-cell">${formatAccountingCurrency(workspace.breakdown.previousRaw)}</td>
            <td class="num-cell">${formatAccountingCurrency(workspace.breakdown.periodRaw)}</td>
            <td class="num-cell strong">${formatAccountingCurrency(workspace.breakdown.cumulativeRaw)}</td>
          </tr>
          <tr>
            <td class="desc-cell">اقلام پایه فهرست‌بها (مشمول ضرایب پیمان: ${activeCoeffs.filter((a) => a.value !== 1).map((a) => `${escapeHtml(a.name)} (${a.value})`).join(' × ') || 'بدون ضریب مازاد'})</td>
            <td class="num-cell">${cb.baseMultiplier.toFixed(4)}</td>
            <td class="num-cell">${formatAccountingCurrency(workspace.normalTotals.prevCoeff)}</td>
            <td class="num-cell">${formatAccountingCurrency(workspace.normalTotals.currCoeff)}</td>
            <td class="num-cell strong">${formatAccountingCurrency(workspace.normalTotals.cumCoeff)}</td>
          </tr>
          <tr>
            <td class="desc-cell">اقلام ستاره‌دار (قیمت توافقی با ضریب مستقل)</td>
            <td class="center-cell">مستقل</td>
            <td class="num-cell">${formatAccountingCurrency(workspace.starredTotals.prevCoeff)}</td>
            <td class="num-cell">${formatAccountingCurrency(workspace.starredTotals.currCoeff)}</td>
            <td class="num-cell strong">${formatAccountingCurrency(workspace.starredTotals.cumCoeff)}</td>
          </tr>
          <tr>
            <td class="desc-cell">اقلام فاکتوری / قیمت جدید</td>
            <td class="center-cell">مستقل</td>
            <td class="num-cell">${formatAccountingCurrency(workspace.invoiceTotals.prevCoeff)}</td>
            <td class="num-cell">${formatAccountingCurrency(workspace.invoiceTotals.currCoeff)}</td>
            <td class="num-cell strong">${formatAccountingCurrency(workspace.invoiceTotals.cumCoeff)}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="grand-total-row">
            <td colspan="2" style="text-align:right; padding:5px 10px;">جمع کل ناخالص با اعمال کلیه ضرایب:</td>
            <td class="num-cell">${formatAccountingCurrency(workspace.breakdown.previousCoeff)}</td>
            <td class="num-cell">${formatAccountingCurrency(workspace.breakdown.periodCoeff)}</td>
            <td class="num-cell">${formatAccountingCurrency(workspace.breakdown.cumulativeCoeff)}</td>
          </tr>
        </tfoot>
      </table>
    </section>
  `;
};

// =====================================================================
// Report Builders (1. SUMMARY_ALL, 2. SINGLE_COVER, 3..7 TEKSA 1..5, 8. COMPARISON)
// =====================================================================

export const buildOfficialStatementReportParts = (
  project: Project | undefined,
  workspace: ComputedStatementWorkspace,
  config: StatementsReportConfig,
): OfficialEstimateReportParts => {
  const currency = project?.currency || 'ریال';
  const budget = Number(project?.initialBudget || 0);
  const { breakdown, targetStatement } = workspace;
  const isCbs = workspace.isCbs || isBreakdownContractProject(project);

  // -----------------------------------------------------------------
  // MODE 1: چاپ رسمی کل صورت‌وضعیت‌ها (SUMMARY_ALL)
  // -----------------------------------------------------------------
  if (config.kind === 'SUMMARY_ALL') {
    const rows = workspace.allBreakdowns;
    const approvedRows = rows.filter((r) => r.workflowBucket === 'APPROVED');
    const inReviewRows = rows.filter((r) => r.workflowBucket === 'IN_REVIEW');
    const latestRow = rows[rows.length - 1];
    const approvedLatest = approvedRows[approvedRows.length - 1];

    const totalPeriodRaw = rows.reduce((s, r) => s + r.periodRaw, 0);
    const totalPeriodCoeff = rows.reduce((s, r) => s + r.periodCoeff, 0);
    const totalPeriodNet = rows.reduce((s, r) => s + r.periodNetPayable, 0);
    const totalAdj = rows.reduce((s, r) => s + r.linkedAdjustmentAmount, 0);
    const approvedCumCoeff = approvedLatest ? approvedLatest.cumulativeCoeff : 0;
    const totalCumCoeff = latestRow ? latestRow.cumulativeCoeff : 0;
    const remainingBudget = budget > 0 ? budget - totalCumCoeff : 0;
    const progressPct = budget > 0 ? (totalCumCoeff / budget) * 100 : 0;

    const kpiHtml = `
      <table class="kpi-strip">
        <tr>
          <td>
            <div class="kpi-label">تعداد صورت‌وضعیت‌ها</div>
            <div class="kpi-val">${formatFaNumber(rows.length)} سند</div>
            <div class="kpi-sub">${formatFaNumber(approvedRows.length)} قطعی / ${formatFaNumber(inReviewRows.length)} در جریان</div>
          </td>
          <td>
            <div class="kpi-label">مبلغ کل پیمان (${escapeHtml(currency)})</div>
            <div class="kpi-val">${budget > 0 ? formatFaCurrency(budget) : '---'}</div>
            <div class="kpi-sub">مانده اعتبار: ${budget > 0 ? formatAccountingCurrency(remainingBudget) : '---'}</div>
          </td>
          <td>
            <div class="kpi-label">کارکرد مصوب نهایی</div>
            <div class="kpi-val">${formatFaCurrency(approvedCumCoeff)}</div>
            <div class="kpi-sub">${budget > 0 ? `${formatFaNumber((approvedCumCoeff / budget) * 100, 1)}٪ از پیمان` : '---'}</div>
          </td>
          <td>
            <div class="kpi-label">تجمعی کل کارکرد (${escapeHtml(currency)})</div>
            <div class="kpi-val">${formatFaCurrency(totalCumCoeff)}</div>
            <div class="kpi-sub">پیشرفت ریالی کل: ${formatFaNumber(progressPct, 1)}٪</div>
          </td>
          <td>
            <div class="kpi-label">جمع خالص قابل پرداخت</div>
            <div class="kpi-val">${formatAccountingCurrency(totalPeriodNet)}</div>
            <div class="kpi-sub">${
              isCbs && !config.includeAdjustmentColumns
                ? `خالص کسورات و VAT: ${formatAccountingCurrency(totalPeriodNet - totalPeriodCoeff)}`
                : `جمع تعدیل‌های مرتبط: ${formatAccountingCurrency(totalAdj)}`
            }</div>
          </td>
        </tr>
      </table>
    `;

    const ledgerHtml = `
      <section class="block-gap">
        <div class="section-bar">${
          isCbs
            ? 'فهرست جامع و تراز مالی دوره‌ای صورت‌وضعیت‌های ساختار شکست (کارکرد قبلی، دوره جاری، تجمعی و کسورات)'
            : 'فهرست جامع و تراز مالی دوره‌ای صورت‌وضعیت‌های پروژه (با لحاظ کارکرد قبلی، دوره جاری، تجمعی و کسورات)'
        }</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:28px;">ردیف</th>
              <th style="width:52px;">شماره</th>
              <th style="width:74px;">نوع سند</th>
              <th style="width:110px;">بازه دوره</th>
              <th>شرح دوره کارکرد</th>
              <th style="width:52px;">${isCbs ? 'ص.ج / سرفصل' : 'ص.ج / فصل'}</th>
              <th style="width:92px;">تجمعی قبلی</th>
              <th style="width:96px; background:#cbd5e1;">کارکرد ناخالص دوره</th>
              <th style="width:98px;">تجمعی کل</th>
              ${config.includeDeductionsColumns ? '<th style="width:92px;">کسورات / VAT دوره</th><th style="width:98px;">خالص پرداختی دوره</th>' : ''}
              ${config.includeAdjustmentColumns ? '<th style="width:84px;">تعدیل مرتبط</th>' : ''}
              <th style="width:54px;">پیشرفت</th>
              <th style="width:82px;">وضعیت</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length === 0
                ? `<tr><td colspan="${config.includeDeductionsColumns ? 14 : 12}" class="center-cell" style="padding:18px;">هیچ صورت‌وضعیتی مطابق فیلترهای انتخابی یافت نشد.</td></tr>`
                : rows
                    .map((r, idx) => {
                      const s = r.statement;
                      const netDedAndVat = r.periodVat - r.periodTotalDeductions;
                      return `
                        <tr class="${r.periodCoeff < 0 ? 'deduction-row' : ''}">
                          <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                          <td class="center-cell strong mono-code">${escapeHtml(s.number)}</td>
                          <td class="center-cell">${escapeHtml(r.typeLabel)}</td>
                          <td class="center-cell" style="font-size:7.3pt;">${escapeHtml(s.startDate || '---')}<br/>تا ${escapeHtml(s.endDate || '---')}</td>
                          <td class="desc-cell">${escapeHtml(s.description || `صورت‌وضعیت شماره ${s.number}`)}</td>
                          <td class="center-cell">${formatFaNumber(s.selectedMinuteIds?.length || 0)} / ${formatFaNumber(r.chaptersCount)}</td>
                          <td class="num-cell">${formatAccountingCurrency(r.previousCoeff)}</td>
                          <td class="num-cell highlight-col strong">${formatAccountingCurrency(r.periodCoeff)}</td>
                          <td class="num-cell strong">${formatAccountingCurrency(r.cumulativeCoeff)}</td>
                          ${
                            config.includeDeductionsColumns
                              ? `<td class="num-cell">${formatAccountingCurrency(netDedAndVat)}</td><td class="num-cell strong">${formatAccountingCurrency(r.periodNetPayable)}</td>`
                              : ''
                          }
                          ${
                            config.includeAdjustmentColumns
                              ? `<td class="num-cell">${r.linkedAdjustmentCount > 0 ? formatAccountingCurrency(r.linkedAdjustmentAmount) : '---'}</td>`
                              : ''
                          }
                          <td class="num-cell">${budget > 0 ? `${formatFaNumber(r.progressPercent, 1)}٪` : '---'}</td>
                          <td class="center-cell status-text">${escapeHtml(r.workflowLabel)}</td>
                        </tr>
                      `;
                    })
                    .join('')
            }
          </tbody>
          ${
            rows.length > 0
              ? `
            <tfoot>
              <tr class="grand-total-row">
                <td colspan="6" style="text-align:right; padding:6px 10px;">${
                  isCbs
                    ? `جمع کل کارکرد و پرداختی دوره‌ها (${formatFaNumber(rows.length)} صورت‌وضعیت)`
                    : `جمع کل کارکرد و پرداختی دوره‌ها (${formatFaNumber(rows.length)} صورت‌وضعیت) — جمع خام دوره‌ها: ${formatAccountingCurrency(totalPeriodRaw)} ${escapeHtml(currency)}`
                }</td>
                <td class="num-cell">---</td>
                <td class="num-cell">${formatAccountingCurrency(totalPeriodCoeff)}</td>
                <td class="num-cell">${formatAccountingCurrency(totalCumCoeff)}</td>
                ${
                  config.includeDeductionsColumns
                    ? `<td class="num-cell">${formatAccountingCurrency(totalPeriodNet - totalPeriodCoeff)}</td><td class="num-cell">${formatAccountingCurrency(totalPeriodNet)}</td>`
                    : ''
                }
                ${
                  config.includeAdjustmentColumns
                    ? `<td class="num-cell">${formatAccountingCurrency(totalAdj)}</td>`
                    : ''
                }
                <td class="num-cell">${budget > 0 ? `${formatFaNumber(progressPct, 1)}٪` : '---'}</td>
                <td class="center-cell">قطعی: ${formatFaNumber(approvedRows.length)}</td>
              </tr>
            </tfoot>
          `
              : ''
          }
        </table>
      </section>
    `;

    const scopeParts: string[] = [];
    scopeParts.push(
      config.allScopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
        ? `فیلترهای فعال (${config.activeFiltersSummary})`
        : 'کل صورت‌وضعیت‌های پیمان',
    );
    if (config.allWorkflowFilter === 'APPROVED_ONLY') scopeParts.push('فقط تایید نهایی');
    else if (config.allWorkflowFilter === 'IN_REVIEW_AND_APPROVED') scopeParts.push('جاری و تاییدشده');

    return assembleOfficialReportParts({
      project,
      reportTitle: 'گزارش جامع وضعیت مالی و تراز دوره‌ای صورت‌وضعیت‌ها',
      subTitle: isCbs
        ? 'جمع‌بندی کارکرد ساختار شکست، کسورات قانونی و خالص قابل پرداخت پیمان'
        : 'جمع‌بندی کارکرد ناخالص، کسورات قانونی، خالص قابل پرداخت و تعدیل‌های مرتبط پیمان',
      docCode: 'TO-STMT-ALL',
      scopeText: scopeParts.join(' | '),
      orientation: config.orientation,
      innerSectionsHtml: `${kpiHtml}${ledgerHtml}`,
      signatories: workspace.signatories,
    });
  }

  // -----------------------------------------------------------------
  // MODE 2: چاپ رسمی صورت‌وضعیت تکی (SINGLE_COVER — روکش جامع صورت‌وضعیت)
  // -----------------------------------------------------------------
  if (config.kind === 'SINGLE_COVER') {
    const kpiHtml = `
      <table class="kpi-strip">
        <tr>
          <td>
            <div class="kpi-label">تجمعی تا دوره قبل (${escapeHtml(currency)})</div>
            <div class="kpi-val">${formatAccountingCurrency(breakdown.previousCoeff)}</div>
            <div class="kpi-sub">${breakdown.prevStmt ? `مربوط به ص.و شماره ${escapeHtml(breakdown.prevStmt.number)}` : 'دوره اول پیمان'}</div>
          </td>
          <td>
            <div class="kpi-label">کارکرد ناخالص این دوره</div>
            <div class="kpi-val">${formatAccountingCurrency(breakdown.periodCoeff)}</div>
            <div class="kpi-sub">${
              isCbs
                ? budget > 0
                  ? `سهم دوره از پیمان: ${formatFaNumber((breakdown.periodCoeff / budget) * 100, 2)}٪`
                  : 'مبنای ساختار شکست پیمان'
                : `مبلغ خام دوره: ${formatAccountingCurrency(breakdown.periodRaw)}`
            }</div>
          </td>
          <td>
            <div class="kpi-label">کارکرد تجمعی تا پایان دوره</div>
            <div class="kpi-val">${formatAccountingCurrency(breakdown.cumulativeCoeff)}</div>
            <div class="kpi-sub">${budget > 0 ? `${formatFaNumber(breakdown.progressPercent, 1)}٪ از مبلغ پیمان` : '---'}</div>
          </td>
          <td>
            <div class="kpi-label">خالص قابل پرداخت دوره جاری</div>
            <div class="kpi-val">${formatAccountingCurrency(breakdown.periodNetPayable)}</div>
            <div class="kpi-sub">کسور دوره: ${formatFaCurrency(breakdown.periodTotalDeductions)} | VAT: ${formatFaCurrency(breakdown.periodVat)}</div>
          </td>
        </tr>
      </table>
    `;

    const threePartyMatrixHtml = `
      <section class="keep-together block-gap">
        <div class="section-bar">${
          isCbs
            ? `تراز تطبیقی مبالغ کارکرد به تفکیک ارکان پیمان (${escapeHtml(currency)})`
            : `تراز تطبیقی مبالغ کارکرد با ضرایب به تفکیک ارکان پیمان (${escapeHtml(currency)})`
        }</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th>رکن رسیدگی‌کننده</th>
              <th style="width:150px;">تجمعی تا دوره قبل</th>
              <th style="width:150px; background:#e2e8f0;">کارکرد دوره جاری</th>
              <th style="width:150px;">کارکرد تجمعی کل</th>
              <th style="width:130px;">اختلاف با ملاک عمل</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="desc-cell strong">۱. ادعای پیمانکار (تنظیم‌کننده)</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.contractor.previous)}</td>
              <td class="num-cell highlight-col">${formatAccountingCurrency(breakdown.contractor.current)}</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.contractor.cumulative)}</td>
              <td class="num-cell">${formatSignedCurrency(breakdown.contractor.cumulative - breakdown.cumulativeCoeff)}</td>
            </tr>
            <tr>
              <td class="desc-cell strong">۲. رسیدگی دستگاه نظارت (مشاور)</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.consultant.previous)}</td>
              <td class="num-cell highlight-col">${formatAccountingCurrency(breakdown.consultant.current)}</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.consultant.cumulative)}</td>
              <td class="num-cell">${formatSignedCurrency(breakdown.consultant.cumulative - breakdown.cumulativeCoeff)}</td>
            </tr>
            <tr>
              <td class="desc-cell strong">۳. تصویب و ابلاغ کارفرما</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.employer.previous)}</td>
              <td class="num-cell highlight-col">${formatAccountingCurrency(breakdown.employer.current)}</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.employer.cumulative)}</td>
              <td class="num-cell">${formatSignedCurrency(breakdown.employer.cumulative - breakdown.cumulativeCoeff)}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="grand-total-row">
              <td style="text-align:right; padding:5px 10px;">مبلغ ملاک عمل نهایی صورت‌وضعیت شماره ${escapeHtml(targetStatement.number)}</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.previousCoeff)}</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.periodCoeff)}</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.cumulativeCoeff)}</td>
              <td class="num-cell">۰</td>
            </tr>
          </tfoot>
        </table>
      </section>
    `;

    const booksHtml = isCbs
      ? `
      <section class="keep-together block-gap">
        <div class="section-bar">خلاصه مالی کارکرد به تفکیک بخش‌های کلان ساختار شکست (سطح ریشه)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:30px;">ردیف</th>
              <th>کد و عنوان بخش کلان</th>
              <th style="width:58px;">وزن (٪)</th>
              <th style="width:118px;">مبلغ مصوب بخش</th>
              <th style="width:110px;">تجمعی قبلی</th>
              <th style="width:112px;">کارکرد دوره جاری</th>
              <th style="width:118px;">کارکرد تجمعی کل</th>
              <th style="width:60px;">تحقق</th>
              <th style="width:56px;">سهم</th>
            </tr>
          </thead>
          <tbody>
            ${
              workspace.books.length === 0
                ? '<tr><td colspan="9" class="center-cell">ردیف کارکردی در این صورت‌وضعیت ثبت نشده است.</td></tr>'
                : workspace.books
                    .map(
                      (b, idx) => `
                  <tr>
                    <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="desc-cell">${b.bookCode ? `<span class="mono-code" style="color:#475569;">${escapeHtml(b.bookCode)}</span> — ` : ''}<strong>${escapeHtml(b.priceListTitle)}</strong></td>
                    <td class="num-cell">${b.weightPercent && b.weightPercent > 0 ? `${formatFaNumber(b.weightPercent, 2)}٪` : '---'}</td>
                    <td class="num-cell">${b.estimateCoeff > 0 ? formatFaCurrency(b.estimateCoeff) : '---'}</td>
                    <td class="num-cell">${formatAccountingCurrency(b.prevCoeff)}</td>
                    <td class="num-cell highlight-col strong">${formatAccountingCurrency(b.currCoeff)}</td>
                    <td class="num-cell strong">${formatAccountingCurrency(b.cumCoeff)}</td>
                    <td class="num-cell">${b.estimateCoeff > 0 ? `${formatFaNumber(b.progressPercent, 1)}٪` : '---'}</td>
                    <td class="num-cell">${formatFaNumber(b.sharePercent, 1)}٪</td>
                  </tr>
                `,
                    )
                    .join('')
            }
          </tbody>
        </table>
      </section>
    `
      : `
      <section class="keep-together block-gap">
        <div class="section-bar">خلاصه مالی کارکرد به تفکیک دفترچه‌های فهرست‌بها و رشته‌های پیمان</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:32px;">ردیف</th>
              <th>دفترچه فهرست‌بها / رشته</th>
              <th style="width:120px;">برآورد پیمان</th>
              <th style="width:115px;">تجمعی قبلی</th>
              <th style="width:115px;">کارکرد دوره جاری</th>
              <th style="width:120px;">کارکرد تجمعی کل</th>
              <th style="width:66px;">پیشرفت</th>
              <th style="width:60px;">سهم</th>
            </tr>
          </thead>
          <tbody>
            ${
              workspace.books.length === 0
                ? '<tr><td colspan="8" class="center-cell">ردیف متره‌ای در این صورت‌وضعیت ثبت نشده است.</td></tr>'
                : workspace.books
                    .map(
                      (b, idx) => `
                  <tr>
                    <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="desc-cell"><strong>${escapeHtml(b.priceListTitle)}</strong> <span style="color:#475569; font-size:7.5pt;">(${escapeHtml(b.disciplineLabel)})</span></td>
                    <td class="num-cell">${b.estimateCoeff > 0 ? formatFaCurrency(b.estimateCoeff) : '---'}</td>
                    <td class="num-cell">${formatAccountingCurrency(b.prevCoeff)}</td>
                    <td class="num-cell highlight-col strong">${formatAccountingCurrency(b.currCoeff)}</td>
                    <td class="num-cell strong">${formatAccountingCurrency(b.cumCoeff)}</td>
                    <td class="num-cell">${b.estimateCoeff > 0 ? `${formatFaNumber(b.progressPercent, 1)}٪` : '---'}</td>
                    <td class="num-cell">${formatFaNumber(b.sharePercent, 1)}٪</td>
                  </tr>
                `,
                    )
                    .join('')
            }
          </tbody>
        </table>
      </section>
    `;

    const allChapters = workspace.books.flatMap((b) => b.chapters);
    const chaptersHtml = isCbs
      ? `
      <section class="keep-together block-gap">
        <div class="section-bar">خلاصه مالی سرفصل‌های ساختار شکست در صورت‌وضعیت شماره ${escapeHtml(targetStatement.number)}</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:62px;">کد سرفصل</th>
              <th>شرح سرفصل ساختار شکست</th>
              <th style="width:115px;">مبلغ مصوب سرفصل</th>
              <th style="width:110px;">تجمعی قبلی</th>
              <th style="width:110px;">دوره جاری</th>
              <th style="width:115px;">تجمعی کل</th>
              <th style="width:62px;">تحقق</th>
            </tr>
          </thead>
          <tbody>
            ${
              allChapters.length === 0
                ? '<tr><td colspan="7" class="center-cell">سرفصلی ثبت نشده است.</td></tr>'
                : allChapters
                    .map(
                      (ch) => `
                  <tr>
                    <td class="center-cell strong mono-code">${escapeHtml(ch.chapterCode)}</td>
                    <td class="desc-cell">${escapeHtml(ch.chapterTitle)} <span style="color:#64748b; font-size:7.2pt;">(${escapeHtml(ch.priceListTitle)})</span></td>
                    <td class="num-cell">${ch.estimateCoeff > 0 ? formatFaCurrency(ch.estimateCoeff) : '---'}</td>
                    <td class="num-cell">${formatAccountingCurrency(ch.prevCoeff)}</td>
                    <td class="num-cell highlight-col strong">${formatAccountingCurrency(ch.currCoeff)}</td>
                    <td class="num-cell strong">${formatAccountingCurrency(ch.cumCoeff)}</td>
                    <td class="num-cell">${ch.estimateCoeff > 0 ? `${formatFaNumber(ch.progressPercent, 1)}٪` : '---'}</td>
                  </tr>
                `,
                    )
                    .join('')
            }
          </tbody>
        </table>
      </section>
    `
      : `
      <section class="keep-together block-gap">
        <div class="section-bar">خلاصه فصول فهرست‌بها در صورت‌وضعیت شماره ${escapeHtml(targetStatement.number)}</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:45px;">فصل</th>
              <th>شرح فصل</th>
              <th style="width:110px;">برآورد فصل</th>
              <th style="width:105px;">تجمعی قبلی</th>
              <th style="width:105px;">دوره جاری</th>
              <th style="width:110px;">تجمعی کل</th>
              <th style="width:65px;">ضریب کل</th>
              <th style="width:60px;">تحقق</th>
            </tr>
          </thead>
          <tbody>
            ${
              allChapters.length === 0
                ? '<tr><td colspan="8" class="center-cell">فصلی ثبت نشده است.</td></tr>'
                : allChapters
                    .map(
                      (ch) => `
                  <tr>
                    <td class="center-cell strong mono-code">${escapeHtml(ch.chapterCode)}</td>
                    <td class="desc-cell">${escapeHtml(ch.chapterTitle)} <span style="color:#64748b; font-size:7.2pt;">(${escapeHtml(ch.priceListTitle)})</span></td>
                    <td class="num-cell">${ch.estimateCoeff > 0 ? formatFaCurrency(ch.estimateCoeff) : '---'}</td>
                    <td class="num-cell">${formatAccountingCurrency(ch.prevCoeff)}</td>
                    <td class="num-cell highlight-col strong">${formatAccountingCurrency(ch.currCoeff)}</td>
                    <td class="num-cell strong">${formatAccountingCurrency(ch.cumCoeff)}</td>
                    <td class="num-cell">${ch.totalCoeffMultiplier.toFixed(4)}</td>
                    <td class="num-cell">${ch.estimateCoeff > 0 ? `${formatFaNumber(ch.progressPercent, 1)}٪` : '---'}</td>
                  </tr>
                `,
                    )
                    .join('')
            }
          </tbody>
        </table>
      </section>
    `;

    const minutesHtml = config.includeMinutesList
      ? `
        <section class="block-gap">
          <div class="section-bar">${
            isCbs
              ? 'فهرست صورت‌جلسات پیشرفت و کارکرد پیوست (دوره جاری و تجمعی)'
              : 'فهرست صورت‌جلسات پیوست و مبنای کارکرد (دوره جاری و تجمعی)'
          }</div>
          <table class="formal-table compact-table">
            <thead>
              <tr>
                <th style="width:32px;">ردیف</th>
                <th style="width:72px;">شماره ص.ج</th>
                <th style="width:75px;">تاریخ</th>
                <th style="width:85px;">دوره شمول</th>
                <th>موضوع صورت‌جلسه و موقعیت اجرا</th>
                ${isCbs ? '' : `<th style="width:110px;">مبلغ خام (${escapeHtml(currency)})</th>`}
                <th style="width:125px;">${isCbs ? `مبلغ کارکرد (${escapeHtml(currency)})` : `مبلغ با ضرایب (${escapeHtml(currency)})`}</th>
              </tr>
            </thead>
            <tbody>
              ${
                breakdown.includedMinutes.length === 0
                  ? `<tr><td colspan="${isCbs ? 6 : 7}" class="center-cell">صورت‌جلسه‌ای به این صورت‌وضعیت متصل نیست.</td></tr>`
                  : breakdown.includedMinutes
                      .map((m, idx) => {
                        const isCurr = breakdown.currentPeriodMinuteIds.has(m.id);
                        const mRows = workspace.metreDetailRows.filter((r) => r.row.minuteId === m.id);
                        const mRaw = mRows.reduce((sum, r) => {
                          const item = workspace.aggregatedItems.find((a) => a.compositeKey === r.compositeKey);
                          if (isCbs && item?.isPercentBasis && item.estimateCoeff > 0) {
                            return sum + (r.finalQty / 100) * item.estimateCoeff;
                          }
                          return sum + r.finalQty * (item?.unitPrice || 0);
                        }, 0);
                        const mCoeff = mRows.reduce((sum, r) => {
                          const item = workspace.aggregatedItems.find((a) => a.compositeKey === r.compositeKey);
                          if (isCbs) {
                            if (item?.isPercentBasis && item.estimateCoeff > 0) {
                              return sum + (r.finalQty / 100) * item.estimateCoeff;
                            }
                            return sum + r.finalQty * (item?.unitPrice || 0);
                          }
                          return sum + r.finalQty * (item?.unitPrice || 0) * (item?.effectiveMultiplier || 1);
                        }, 0);
                        return `
                          <tr>
                            <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                            <td class="center-cell strong mono-code">${escapeHtml(m.number)}</td>
                            <td class="center-cell">${escapeHtml(m.date || '---')}</td>
                            <td class="center-cell">${isCurr ? '<span class="type-tag">دوره جاری</span>' : 'تجمعی قبلی'}</td>
                            <td class="desc-cell">${escapeHtml(m.description || '---')}${m.location ? ` <span style="color:#475569;">(${escapeHtml(m.location)})</span>` : ''}</td>
                            ${isCbs ? '' : `<td class="num-cell">${formatAccountingCurrency(mRaw)}</td>`}
                            <td class="num-cell strong">${formatAccountingCurrency(mCoeff)}</td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </section>
      `
      : '';

    const heldNewPriceNoticeHtml =
      !isCbs && breakdown.heldNewPriceCount > 0
        ? `
        <section class="keep-together block-gap" style="border:1px solid #fecdd3; background:#fff1f2; border-radius:6px; padding:8px 12px; font-size:8.2pt; color:#9f1239;">
          <div style="font-weight:800; margin-bottom:2px;">تذکر قراردادی — اقلام معلق تا تصویب قیمت جدید / تغییر مقادیر:</div>
          <div>
            تعداد <strong>${formatFaNumber(breakdown.heldNewPriceCount)}</strong> ردیف ریزمتره به مبلغ خام
            <strong class="num-inline">${formatFaCurrency(breakdown.heldNewPriceRaw)}</strong> ${escapeHtml(currency)}
            و مبلغ با ضرایب
            <strong class="num-inline">${formatFaCurrency(breakdown.heldNewPriceCoeff)}</strong> ${escapeHtml(currency)}
            به دلیل فقدان مصوبه قیمت جدید / تغییر مقادیر، مطابق شرایط پیمان در تعلیق قرار گرفته و از مبالغ قابل پرداخت این صورت‌وضعیت کسر شده است.
          </div>
        </section>
      `
        : '';

    const sections = [
      renderStatementSpecCard(breakdown, currency),
      kpiHtml,
      heldNewPriceNoticeHtml,
      config.includeStatutorySettlement ? renderWaterfallSettlementTable(breakdown, project, currency) : '',
      threePartyMatrixHtml,
      booksHtml,
      chaptersHtml,
      !isCbs && config.includeCoefficientsTable ? renderCoefficientsWaterfallSection(workspace, currency) : '',
      minutesHtml,
    ]
      .filter(Boolean)
      .join('');

    return assembleOfficialReportParts({
      project,
      reportTitle: `برگ روکش رسمی صورت‌وضعیت شماره ${targetStatement.number}`,
      subTitle: `${breakdown.typeLabel} — بازه ${targetStatement.startDate || '---'} الی ${targetStatement.endDate || '---'}`,
      docCode: `TO-STMT-${targetStatement.number}`,
      scopeText: 'روکش جامع و تسویه‌حساب پیمان',
      orientation: config.orientation,
      innerSectionsHtml: sections,
      signatories: workspace.signatories,
    });
  }

  // -----------------------------------------------------------------
  // MODE 3: گزارش ۱ — ریزمتره / ریز کارکرد تفصیلی صورت‌وضعیت (TEKSA_1_METRE)
  // -----------------------------------------------------------------
  if (config.kind === 'TEKSA_1_METRE') {
    const filteredRows =
      config.teksaPeriodScope === 'CURRENT_PERIOD'
        ? workspace.metreDetailRows.filter((r) => r.isCurrentPeriod)
        : workspace.metreDetailRows;

    const isAudit = config.teksaViewStyle === 'THREE_PARTY_AUDIT';
    const byBook = new Map<string, TeksaMetreDetailRow[]>();
    filteredRows.forEach((r) => {
      if (!byBook.has(r.priceListId)) byBook.set(r.priceListId, []);
      byBook.get(r.priceListId)!.push(r);
    });

    const bookBlocks = Array.from(byBook.entries())
      .map(([plId, rows]) => {
        const matchedBook = workspace.books.find((b) => b.priceListId === plId);
        const plTitle = isCbs
          ? `${matchedBook?.bookCode ? `${matchedBook.bookCode} — ` : ''}${rows[0]?.priceListTitle || matchedBook?.priceListTitle || 'ساختار شکست پیمان'}`
          : rows[0]?.priceListTitle || getPriceListDisplayTitle(project, plId);
        // Group consecutive rows by itemCode to inject Item Subtotal Row
        const codeGroups: {
          code: string;
          chapterCode: string;
          chapterTitle: string;
          unit: string;
          isPercentBasis: boolean;
          basisLabel: string;
          rows: TeksaMetreDetailRow[];
        }[] = [];
        rows.forEach((r) => {
          const last = codeGroups[codeGroups.length - 1];
          if (last && last.code === r.code) {
            last.rows.push(r);
          } else {
            codeGroups.push({
              code: r.code,
              chapterCode: r.chapterCode,
              chapterTitle: r.chapterTitle,
              unit: r.row.unit || '-',
              isPercentBasis: Boolean(r.isPercentBasis),
              basisLabel: r.basisLabel || r.row.unit || '-',
              rows: [r],
            });
          }
        });

        let rowCounter = 0;
        let lastCh = '';
        const tbodyHtml = codeGroups
          .map((cg) => {
            let chDivider = '';
            if (cg.chapterCode !== lastCh) {
              lastCh = cg.chapterCode;
              const colSpan = isCbs ? (isAudit ? 10 : 8) : isAudit ? 15 : 13;
              chDivider = `
                <tr class="chapter-divider-row">
                  <td colspan="${colSpan}">
                    <div class="chapter-divider-flex">
                      <span>${isCbs ? 'سرفصل ساختار شکست' : 'فصل'} ${escapeHtml(cg.chapterCode)}: ${escapeHtml(cg.chapterTitle)}</span>
                    </div>
                  </td>
                </tr>
              `;
            }

            const rowsHtml = cg.rows
              .map((r) => {
                rowCounter++;
                const finalDisplay = isCbs
                  ? r.isDeduction
                    ? `(${r.isPercentBasis ? `${formatFaNumber(Math.abs(r.finalQty), 2)}٪` : formatFaNumber(Math.abs(r.finalQty))}-)`
                    : r.formattedFinalQty || (r.isPercentBasis ? `${formatFaNumber(r.finalQty, 2)}٪` : formatFaNumber(r.finalQty))
                  : r.isDeduction
                    ? `(${formatFaNumber(Math.abs(r.finalQty))}-)`
                    : formatFaNumber(r.finalQty);
                const cDisplay = isCbs ? r.formattedContractorQty || (r.isPercentBasis ? `${formatFaNumber(r.contractorQty, 2)}٪` : formatFaNumber(r.contractorQty)) : formatFaNumber(r.contractorQty);
                const sDisplay = isCbs ? r.formattedConsultantQty || (r.isPercentBasis ? `${formatFaNumber(r.consultantQty, 2)}٪` : formatFaNumber(r.consultantQty)) : formatFaNumber(r.consultantQty);
                const eDisplay = isCbs ? r.formattedEmployerQty || (r.isPercentBasis ? `${formatFaNumber(r.employerQty, 2)}٪` : formatFaNumber(r.employerQty)) : formatFaNumber(r.employerQty);

                return `
                  <tr class="${r.isDeduction ? 'deduction-row' : ''}">
                    <td class="center-cell">${formatFaNumber(rowCounter)}</td>
                    <td class="center-cell mono-code">${escapeHtml(r.code)}</td>
                    <td class="desc-cell">
                      ${escapeHtml(r.row.description || '---')}
                      ${r.row.locationNote ? `<div class="row-subnote">موقعیت: ${escapeHtml(r.row.locationNote)}</div>` : ''}
                    </td>
                    <td class="center-cell">ص.ج ${escapeHtml(r.minuteNumber)}</td>
                    <td class="center-cell" style="font-size:7pt;">${escapeHtml(r.periodOriginLabel)}</td>
                    <td class="center-cell">${escapeHtml(isCbs ? r.basisLabel || r.row.unit || '-' : r.row.unit || '-')}</td>
                    ${
                      isCbs
                        ? ''
                        : `
                    <td class="num-cell">${formatFaNumber(r.count)}</td>
                    <td class="num-cell">${formatFaNumber(r.length)}</td>
                    <td class="num-cell">${formatFaNumber(r.width)}</td>
                    <td class="num-cell">${formatFaNumber(r.height)}</td>
                    <td class="num-cell">${formatFaNumber(r.metreMultiplier)}</td>
                    `
                    }
                    <td class="num-cell strong">${finalDisplay}</td>
                    ${
                      isAudit
                        ? `
                      <td class="num-cell">${cDisplay}</td>
                      <td class="num-cell">${sDisplay}</td>
                      <td class="num-cell">${eDisplay}</td>
                    `
                        : `<td class="center-cell">${r.isDeduction ? '<span class="type-tag type-deduction">کسورات</span>' : r.isCurrentPeriod ? '<span class="type-tag">دوره جاری</span>' : 'قبلی'}</td>`
                    }
                  </tr>
                `;
              })
              .join('');

            const prevSum = cg.rows.filter((x) => !x.isCurrentPeriod).reduce((s, x) => s + x.finalQty, 0);
            const currSum = cg.rows.filter((x) => x.isCurrentPeriod).reduce((s, x) => s + x.finalQty, 0);
            const totSum = prevSum + currSum;
            const fmtSum = (val: number) =>
              isCbs && cg.isPercentBasis ? `${formatFaNumber(val, 2)}٪` : formatFaNumber(val);

            const subtotalRow = config.includeItemSubtotals
              ? `
                <tr class="chapter-subtotal-row">
                  <td colspan="${isCbs ? 6 : 11}" style="text-align:left; padding:4px 10px;">
                    ${isCbs ? 'جمع کل بسته کاری' : 'جمع کل آیتم'} <span class="mono-code">${escapeHtml(cg.code)}</span> (${escapeHtml(isCbs ? cg.basisLabel : cg.unit)}) — قبلی: ${fmtSum(prevSum)} | این دوره: ${fmtSum(currSum)}
                  </td>
                  <td class="num-cell strong">${fmtSum(totSum)}</td>
                  <td colspan="${isAudit ? 3 : 1}" class="center-cell">${escapeHtml(isCbs ? cg.basisLabel : cg.unit)}</td>
                </tr>
              `
              : '';

            return `${chDivider}${rowsHtml}${subtotalRow}`;
          })
          .join('');

        return `
          <div class="pricelist-block">
            <div class="pricelist-banner">
              <span>${isCbs ? 'بخش کلان:' : 'دفترچه فهرست‌بها:'} ${escapeHtml(plTitle)}</span>
              <span>تعداد سطرهای کارکرد: ${formatFaNumber(rows.length)} ردیف</span>
            </div>
            <table class="formal-table">
              <thead>
                <tr>
                  <th style="width:28px;">ردیف</th>
                  <th style="width:68px;">${isCbs ? 'کد ساختار شکست' : 'شماره فهرست'}</th>
                  <th>${isCbs ? 'شرح بسته کاری و موقعیت اجرا' : 'شرح ریزمتره و موقعیت اجرا'}</th>
                  <th style="width:52px;">ص.ج</th>
                  <th style="width:66px;">دوره</th>
                  <th style="width:${isCbs ? '64px' : '36px'};">${isCbs ? 'مبنا / واحد' : 'واحد'}</th>
                  ${
                    isCbs
                      ? ''
                      : `
                  <th style="width:40px;">تعداد</th>
                  <th style="width:40px;">طول</th>
                  <th style="width:40px;">عرض</th>
                  <th style="width:40px;">ارتفاع</th>
                  <th style="width:42px;">ضریب</th>
                  `
                  }
                  <th style="width:72px;">${isCbs ? 'پیشرفت / مقدار' : 'مقدار جزء'}</th>
                  ${
                    isAudit
                      ? '<th style="width:58px;">پیمانکار</th><th style="width:58px;">مشاور</th><th style="width:58px;">کارفرما</th>'
                      : '<th style="width:56px;">وضعیت</th>'
                  }
                </tr>
              </thead>
              <tbody>
                ${tbodyHtml}
              </tbody>
            </table>
          </div>
        `;
      })
      .join('');

    const emptyNotice =
      byBook.size === 0
        ? '<div class="sub-note-bar" style="border-top:1px solid #94a3b8; text-align:center; padding:18px;">هیچ ردیف کارکردی در دامنه انتخاب‌شده برای این صورت‌وضعیت یافت نشد.</div>'
        : '';

    return assembleOfficialReportParts({
      project,
      reportTitle: isCbs
        ? 'گزارش (۱) — ریز کارکرد ردیف‌ها (به تفکیک صورت‌جلسات)'
        : 'گزارش تخصصی (۱) — ریزمتره تفصیلی صورت‌وضعیت',
      subTitle: `صورت‌وضعیت شماره ${targetStatement.number} | ${config.teksaPeriodScope === 'CURRENT_PERIOD' ? 'فقط کارکرد دوره جاری' : 'کارکرد تجمعی کل تا پایان دوره'}`,
      docCode: `TO-STMT-1-${targetStatement.number}`,
      scopeText: config.teksaPeriodScope === 'CURRENT_PERIOD' ? 'دوره جاری' : 'تجمعی کل',
      orientation: config.orientation,
      innerSectionsHtml: `${renderStatementSpecCard(breakdown, currency)}${bookBlocks || emptyNotice}`,
      signatories: workspace.signatories,
    });
  }

  // -----------------------------------------------------------------
  // MODE 4: گزارش ۲ — خلاصه متره و کارکرد (TEKSA_2_SUMMARY_METRE)
  // -----------------------------------------------------------------
  if (config.kind === 'TEKSA_2_SUMMARY_METRE') {
    const isAudit = config.teksaViewStyle === 'THREE_PARTY_AUDIT';
    const items =
      config.teksaPeriodScope === 'CURRENT_PERIOD'
        ? workspace.aggregatedItems.filter((it) => Math.abs(it.currQty) > 0.0001)
        : workspace.aggregatedItems;

    const bookBlocks = workspace.books
      .map((book) => {
        const bookItems = items.filter((it) => it.priceListId === book.priceListId);
        if (bookItems.length === 0) return '';

        let lastCh = '';
        let rowNum = 0;
        const colSpan = 5 + (config.includeEstimateComparison ? 2 : 0) + 3 + (isAudit ? 3 : 0);

        const rowsHtml = bookItems
          .map((it) => {
            rowNum++;
            let chRow = '';
            if (it.chapterCode !== lastCh) {
              lastCh = it.chapterCode;
              chRow = `
                <tr class="chapter-divider-row">
                  <td colspan="${colSpan}">
                    <div class="chapter-divider-flex">
                      <span>${isCbs ? 'سرفصل ساختار شکست' : 'فصل'} ${escapeHtml(it.chapterCode)}: ${escapeHtml(it.chapterTitle)}</span>
                    </div>
                  </td>
                </tr>
              `;
            }

            if (isCbs) {
              const targetDisp =
                it.formattedEstimateQty ||
                (it.isPercentBasis ? '۱۰۰٪' : it.estimateQty > 0 ? formatFaNumber(it.estimateQty) : '---');
              const prevDisp = it.formattedPrevQty || (it.isPercentBasis ? `${formatFaNumber(it.prevQty, 2)}٪` : formatFaNumber(it.prevQty));
              const currDisp = it.formattedCurrQty || (it.isPercentBasis ? `${formatFaNumber(it.currQty, 2)}٪` : formatFaNumber(it.currQty));
              const cumDisp = it.formattedCumQty || (it.isPercentBasis ? `${formatFaNumber(it.cumQty, 2)}٪` : formatFaNumber(it.cumQty));
              const remCell = it.isPercentBasis
                ? `${formatFaNumber(it.cumQty, 1)}٪ (مانده ${formatFaNumber(Math.max(0, 100 - it.cumQty), 1)}٪)`
                : it.estimateQty > 0
                  ? `${formatFaNumber((it.cumQty / it.estimateQty) * 100, 1)}٪ (مانده ${formatFaNumber(it.estimateQty - it.cumQty)})`
                  : '---';

              return `
                ${chRow}
                <tr>
                  <td class="center-cell">${formatFaNumber(rowNum)}</td>
                  <td class="center-cell mono-code">${escapeHtml(it.code)}</td>
                  <td class="desc-cell">${escapeHtml(it.desc)}</td>
                  <td class="center-cell">${escapeHtml(it.basisLabel || it.unit)}</td>
                  <td class="num-cell">${it.weightPercent && it.weightPercent > 0 ? `${formatFaNumber(it.weightPercent, 2)}٪` : '---'}</td>
                  ${config.includeEstimateComparison ? `<td class="num-cell">${targetDisp}</td>` : ''}
                  <td class="num-cell">${prevDisp}</td>
                  <td class="num-cell highlight-col strong">${currDisp}</td>
                  <td class="num-cell strong">${cumDisp}</td>
                  ${config.includeEstimateComparison ? `<td class="num-cell">${remCell}</td>` : ''}
                  ${
                    isAudit
                      ? `
                    <td class="num-cell">${it.formattedContractorQty || (it.isPercentBasis ? `${formatFaNumber(it.contractorQty, 2)}٪` : formatFaNumber(it.contractorQty))}</td>
                    <td class="num-cell">${it.formattedConsultantQty || (it.isPercentBasis ? `${formatFaNumber(it.consultantQty, 2)}٪` : formatFaNumber(it.consultantQty))}</td>
                    <td class="num-cell">${it.formattedEmployerQty || (it.isPercentBasis ? `${formatFaNumber(it.employerQty, 2)}٪` : formatFaNumber(it.employerQty))}</td>
                  `
                      : ''
                  }
                </tr>
              `;
            }

            const tagClass =
              it.resolvedType === 'STARRED'
                ? 'type-tag type-starred'
                : it.resolvedType === 'INVOICE'
                  ? 'type-tag type-invoice'
                  : 'type-tag';

            return `
              ${chRow}
              <tr>
                <td class="center-cell">${formatFaNumber(rowNum)}</td>
                <td class="center-cell mono-code">${escapeHtml(it.code)}</td>
                <td class="center-cell"><span class="${tagClass}">${it.resolvedType === 'NORMAL' ? 'پایه' : it.resolvedType === 'STARRED' ? 'ستاره‌دار' : 'فاکتوری'}</span></td>
                <td class="desc-cell">${escapeHtml(it.desc)}</td>
                <td class="center-cell">${escapeHtml(it.unit)}</td>
                ${config.includeEstimateComparison ? `<td class="num-cell">${it.estimateQty > 0 ? formatFaNumber(it.estimateQty) : '---'}</td>` : ''}
                <td class="num-cell">${formatFaNumber(it.prevQty)}</td>
                <td class="num-cell highlight-col strong">${formatFaNumber(it.currQty)}</td>
                <td class="num-cell strong">${formatFaNumber(it.cumQty)}</td>
                ${
                  config.includeEstimateComparison
                    ? `<td class="num-cell">${it.estimateQty > 0 ? `${formatSignedQty(it.cumQty - it.estimateQty)} (${formatFaNumber(it.deviationPercent, 1)}٪)` : '---'}</td>`
                    : ''
                }
                ${
                  isAudit
                    ? `
                  <td class="num-cell">${formatFaNumber(it.contractorQty)}</td>
                  <td class="num-cell">${formatFaNumber(it.consultantQty)}</td>
                  <td class="num-cell">${formatFaNumber(it.employerQty)}</td>
                `
                    : ''
                }
              </tr>
            `;
          })
          .join('');

        return `
          <div class="pricelist-block">
            <div class="pricelist-banner">
              <span>${
                isCbs
                  ? `خلاصه پیشرفت بخش کلان: ${book.bookCode ? `${escapeHtml(book.bookCode)} — ` : ''}${escapeHtml(book.priceListTitle)}`
                  : `خلاصه متره دفترچه فهرست‌بها: ${escapeHtml(book.priceListTitle)}`
              }</span>
              <span>${isCbs ? `تعداد بسته‌های کاری: ${formatFaNumber(bookItems.length)} بسته` : `تعداد کدهای تجمیع‌شده: ${formatFaNumber(bookItems.length)} آیتم`}</span>
            </div>
            <table class="formal-table">
              <thead>
                ${
                  isCbs
                    ? `
                <tr>
                  <th style="width:28px;">ردیف</th>
                  <th style="width:70px;">کد ساختار شکست</th>
                  <th>شرح بسته کاری</th>
                  <th style="width:62px;">مبنا / واحد</th>
                  <th style="width:54px;">وزن پیمان</th>
                  ${config.includeEstimateComparison ? '<th style="width:74px;">سقف / هدف پیمان</th>' : ''}
                  <th style="width:70px;">تا دوره قبل</th>
                  <th style="width:74px; background:#cbd5e1;">این دوره</th>
                  <th style="width:76px;">تجمعی کل</th>
                  ${config.includeEstimateComparison ? '<th style="width:92px;">تحقق / مانده</th>' : ''}
                  ${isAudit ? '<th style="width:62px;">پیمانکار</th><th style="width:62px;">مشاور</th><th style="width:62px;">کارفرما</th>' : ''}
                </tr>
                `
                    : `
                <tr>
                  <th style="width:28px;">ردیف</th>
                  <th style="width:65px;">شماره فهرست</th>
                  <th style="width:55px;">نوع</th>
                  <th>شرح مختصر ردیف فهرست‌بها</th>
                  <th style="width:42px;">واحد</th>
                  ${config.includeEstimateComparison ? '<th style="width:74px;">مقدار برآورد</th>' : ''}
                  <th style="width:74px;">مقدار دوره قبل</th>
                  <th style="width:78px; background:#cbd5e1;">مقدار این دوره</th>
                  <th style="width:80px;">مقدار کل تجمعی</th>
                  ${config.includeEstimateComparison ? '<th style="width:88px;">انحراف از برآورد</th>' : ''}
                  ${isAudit ? '<th style="width:65px;">پیمانکار</th><th style="width:65px;">مشاور</th><th style="width:65px;">کارفرما</th>' : ''}
                </tr>
                `
                }
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        `;
      })
      .filter(Boolean)
      .join('');

    return assembleOfficialReportParts({
      project,
      reportTitle: isCbs
        ? 'گزارش (۲) — خلاصه پیشرفت فیزیکی و مقداری ردیف‌ها'
        : 'گزارش تخصصی (۲) — خلاصه متره صورت‌وضعیت',
      subTitle: isCbs
        ? `تلفیق پیشرفت و مقادیر بسته‌های کاری ساختار شکست به تفکیک دوره قبل، دوره جاری و تجمعی کل — صورت‌وضعیت شماره ${targetStatement.number}`
        : `تجمیع مقادیر هم‌کد به تفکیک دوره قبل، این دوره، کل تجمعی و مقایسه با برآورد منضم به پیمان — صورت‌وضعیت شماره ${targetStatement.number}`,
      docCode: `TO-STMT-2-${targetStatement.number}`,
      scopeText: `${formatFaNumber(items.length)} ${isCbs ? 'بسته کاری یکتا' : 'ردیف یکتا'}`,
      orientation: config.orientation,
      innerSectionsHtml: `${renderStatementSpecCard(breakdown, currency)}${bookBlocks || '<div class="sub-note-bar" style="border-top:1px solid #94a3b8; text-align:center; padding:18px;">ردیفی یافت نشد.</div>'}`,
      signatories: workspace.signatories,
    });
  }

  // -----------------------------------------------------------------
  // MODE 5: گزارش ۳ — برگه مالی اقلام (TEKSA_3_FINANCIAL_ITEMS)
  // -----------------------------------------------------------------
  if (config.kind === 'TEKSA_3_FINANCIAL_ITEMS') {
    const isAudit = config.teksaViewStyle === 'THREE_PARTY_AUDIT';

    const bookBlocks = workspace.books
      .map((book) => {
        const chapBlocks = book.chapters
          .map((ch) => {
            const visibleItems =
              config.teksaPeriodScope === 'CURRENT_PERIOD'
                ? ch.items.filter((i) => Math.abs(i.currCoeff) > 0.01 || Math.abs(i.currQty) > 0.0001)
                : ch.items;
            if (visibleItems.length === 0) return '';

            if (isCbs) {
              return `
                <div style="margin-top:8px;">
                  <div class="chapter-divider-row" style="border:1px solid #334155; background:#f1f5f9; padding:5px 10px; font-weight:800; font-size:8.3pt; display:flex; justify-content:space-between;">
                    <span>سرفصل ${escapeHtml(ch.chapterCode)}: ${escapeHtml(ch.chapterTitle)}</span>
                    <span>${formatFaNumber(visibleItems.length)} بسته کاری</span>
                  </div>
                  <table class="formal-table">
                    <thead>
                      <tr>
                        <th style="width:26px;">ردیف</th>
                        <th style="width:68px;">کد ساختار شکست</th>
                        <th>شرح بسته کاری</th>
                        <th style="width:62px;">مبنا / واحد</th>
                        <th style="width:94px;">مبلغ مصوب (${escapeHtml(currency)})</th>
                        <th style="width:72px;">پیشرفت / مقدار کل</th>
                        <th style="width:92px;">مبلغ تا دوره قبل</th>
                        <th style="width:96px; background:#cbd5e1;">مبلغ این دوره</th>
                        <th style="width:100px;">مبلغ تجمعی کل</th>
                        <th style="width:52px;">تحقق</th>
                        ${isAudit ? '<th style="width:86px;">ادعای پیمانکار</th><th style="width:86px;">تأیید مشاور</th>' : ''}
                      </tr>
                    </thead>
                    <tbody>
                      ${visibleItems
                        .map((it, idx) => {
                          const cumDisp = it.formattedCumQty || (it.isPercentBasis ? `${formatFaNumber(it.cumQty, 2)}٪` : formatFaNumber(it.cumQty));
                          const itemProg =
                            it.estimateCoeff > 0
                              ? `${formatFaNumber((it.cumCoeff / it.estimateCoeff) * 100, 1)}٪`
                              : it.isPercentBasis
                                ? `${formatFaNumber(it.cumQty, 1)}٪`
                                : '---';
                          return `
                        <tr>
                          <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                          <td class="center-cell mono-code">${escapeHtml(it.code)}</td>
                          <td class="desc-cell">${escapeHtml(it.desc)}</td>
                          <td class="center-cell">${escapeHtml(it.basisLabel || it.unit)}</td>
                          <td class="num-cell">${it.estimateCoeff > 0 ? formatFaCurrency(it.estimateCoeff) : '---'}</td>
                          <td class="num-cell strong">${cumDisp}</td>
                          <td class="num-cell">${formatAccountingCurrency(it.prevCoeff)}</td>
                          <td class="num-cell highlight-col strong">${formatAccountingCurrency(it.currCoeff)}</td>
                          <td class="num-cell strong">${formatAccountingCurrency(it.cumCoeff)}</td>
                          <td class="num-cell">${itemProg}</td>
                          ${
                            isAudit
                              ? `<td class="num-cell">${formatAccountingCurrency(it.contractorCoeff)}</td><td class="num-cell">${formatAccountingCurrency(it.consultantCoeff)}</td>`
                              : ''
                          }
                        </tr>
                      `;
                        })
                        .join('')}
                    </tbody>
                    <tfoot>
                      <tr class="chapter-subtotal-row">
                        <td colspan="4" style="text-align:left; padding:5px 8px;">جمع مالی سرفصل ${escapeHtml(ch.chapterCode)}:</td>
                        <td class="num-cell">${ch.estimateCoeff > 0 ? formatFaCurrency(ch.estimateCoeff) : '---'}</td>
                        <td class="center-cell">---</td>
                        <td class="num-cell">${formatAccountingCurrency(ch.prevCoeff)}</td>
                        <td class="num-cell strong">${formatAccountingCurrency(ch.currCoeff)}</td>
                        <td class="num-cell strong">${formatAccountingCurrency(ch.cumCoeff)}</td>
                        <td class="num-cell">${ch.estimateCoeff > 0 ? `${formatFaNumber(ch.progressPercent, 1)}٪` : '---'}</td>
                        ${
                          isAudit
                            ? `<td class="num-cell">${formatAccountingCurrency(ch.contractorCoeff)}</td><td class="num-cell">${formatAccountingCurrency(ch.consultantCoeff)}</td>`
                            : ''
                        }
                      </tr>
                    </tfoot>
                  </table>
                </div>
              `;
            }

            return `
              <div style="margin-top:8px;">
                <div class="chapter-divider-row" style="border:1px solid #334155; background:#f1f5f9; padding:5px 10px; font-weight:800; font-size:8.3pt; display:flex; justify-content:space-between;">
                  <span>فصل ${escapeHtml(ch.chapterCode)}: ${escapeHtml(ch.chapterTitle)}</span>
                  <span>ضریب موثر فصل: <span class="num-inline">${ch.totalCoeffMultiplier.toFixed(4)}</span> | ${formatFaNumber(visibleItems.length)} آیتم</span>
                </div>
                <table class="formal-table">
                  <thead>
                    <tr>
                      <th style="width:26px;">ردیف</th>
                      <th style="width:60px;">کد آیتم</th>
                      <th>شرح ردیف فهرست‌بها</th>
                      <th style="width:36px;">واحد</th>
                      <th style="width:74px;">بهای واحد</th>
                      <th style="width:48px;">ضریب</th>
                      <th style="width:62px;">مقدار قبل</th>
                      <th style="width:64px;">مقدار دوره</th>
                      <th style="width:66px;">مقدار کل</th>
                      <th style="width:94px;">مبلغ تا دوره قبل</th>
                      <th style="width:98px; background:#cbd5e1;">مبلغ این دوره</th>
                      <th style="width:102px;">مبلغ تجمعی کل</th>
                      ${isAudit ? '<th style="width:88px;">ادعای پیمانکار</th><th style="width:88px;">تایید مشاور</th>' : ''}
                    </tr>
                  </thead>
                  <tbody>
                    ${visibleItems
                      .map(
                        (it, idx) => `
                      <tr>
                        <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                        <td class="center-cell mono-code">
                          ${escapeHtml(it.code)}
                          ${it.resolvedType !== 'NORMAL' ? `<div style="font-size:6.8pt; font-weight:700;">(${it.resolvedType === 'STARRED' ? 'ستاره‌دار' : 'فاکتوری'})</div>` : ''}
                        </td>
                        <td class="desc-cell">${escapeHtml(it.desc)}</td>
                        <td class="center-cell">${escapeHtml(it.unit)}</td>
                        <td class="num-cell">${formatFaCurrency(it.unitPrice)}</td>
                        <td class="num-cell">${it.effectiveMultiplier.toFixed(3)}</td>
                        <td class="num-cell">${formatFaNumber(it.prevQty)}</td>
                        <td class="num-cell">${formatFaNumber(it.currQty)}</td>
                        <td class="num-cell strong">${formatFaNumber(it.cumQty)}</td>
                        <td class="num-cell">${formatAccountingCurrency(it.prevCoeff)}</td>
                        <td class="num-cell highlight-col strong">${formatAccountingCurrency(it.currCoeff)}</td>
                        <td class="num-cell strong">${formatAccountingCurrency(it.cumCoeff)}</td>
                        ${
                          isAudit
                            ? `<td class="num-cell">${formatAccountingCurrency(it.contractorCoeff)}</td><td class="num-cell">${formatAccountingCurrency(it.consultantCoeff)}</td>`
                            : ''
                        }
                      </tr>
                    `,
                      )
                      .join('')}
                  </tbody>
                  <tfoot>
                    <tr class="chapter-subtotal-row">
                      <td colspan="9" style="text-align:left; padding:5px 8px;">جمع مالی فصل ${escapeHtml(ch.chapterCode)} (خام کل: ${formatAccountingCurrency(ch.cumRaw)} ${escapeHtml(currency)}):</td>
                      <td class="num-cell">${formatAccountingCurrency(ch.prevCoeff)}</td>
                      <td class="num-cell strong">${formatAccountingCurrency(ch.currCoeff)}</td>
                      <td class="num-cell strong">${formatAccountingCurrency(ch.cumCoeff)}</td>
                      ${
                        isAudit
                          ? `<td class="num-cell">${formatAccountingCurrency(ch.contractorCoeff)}</td><td class="num-cell">${formatAccountingCurrency(ch.consultantCoeff)}</td>`
                          : ''
                      }
                    </tr>
                  </tfoot>
                </table>
              </div>
            `;
          })
          .filter(Boolean)
          .join('');

        if (!chapBlocks) return '';
        return `
          <div class="pricelist-block">
            <div class="section-bar">${
              isCbs
                ? `بخش کلان: ${book.bookCode ? `${escapeHtml(book.bookCode)} — ` : ''}${escapeHtml(book.priceListTitle)} — جمع تجمعی: ${formatAccountingCurrency(book.cumCoeff)} ${escapeHtml(currency)}`
                : `دفترچه فهرست‌بها: ${escapeHtml(book.priceListTitle)} — جمع تجمعی با ضرایب: ${formatAccountingCurrency(book.cumCoeff)} ${escapeHtml(currency)}`
            }</div>
            ${chapBlocks}
          </div>
        `;
      })
      .filter(Boolean)
      .join('');

    const sections = [
      renderStatementSpecCard(breakdown, currency),
      bookBlocks || '<div class="sub-note-bar" style="border-top:1px solid #94a3b8; text-align:center; padding:18px;">ردیف مالی یافت نشد.</div>',
      config.includeStatutorySettlement ? renderWaterfallSettlementTable(breakdown, project, currency) : '',
    ]
      .filter(Boolean)
      .join('');

    return assembleOfficialReportParts({
      project,
      reportTitle: isCbs
        ? 'گزارش (۳) — خلاصه مالی بسته‌های کاری (ردیف‌ها)'
        : 'گزارش تخصصی (۳) — برگه مالی اقلام صورت‌وضعیت',
      subTitle: isCbs
        ? `محاسبات ریالی بسته‌های کاری ساختار شکست به تفکیک دوره قبل، دوره جاری، تجمعی کل و تسویه‌حساب — صورت‌وضعیت شماره ${targetStatement.number}`
        : `محاسبات ریالی تک‌تک آیتم‌ها به تفکیک قبلی، این دوره، تجمعی کل و تسویه‌حساب — صورت‌وضعیت شماره ${targetStatement.number}`,
      docCode: `TO-STMT-3-${targetStatement.number}`,
      scopeText: config.teksaPeriodScope === 'CURRENT_PERIOD' ? (isCbs ? 'بسته‌های فعال دوره' : 'اقلام فعال دوره') : isCbs ? 'کل بسته‌های تجمعی' : 'کل اقلام تجمعی',
      orientation: config.orientation,
      innerSectionsHtml: sections,
      signatories: workspace.signatories,
    });
  }

  // -----------------------------------------------------------------
  // MODE 6: گزارش ۴ — برگه مالی فصول و سرفصل‌ها (TEKSA_4_FINANCIAL_CHAPTERS)
  // -----------------------------------------------------------------
  if (config.kind === 'TEKSA_4_FINANCIAL_CHAPTERS') {
    const isAudit = config.teksaViewStyle === 'THREE_PARTY_AUDIT';

    const bookBlocks = workspace.books
      .map((book) => {
        if (book.chapters.length === 0) return '';
        if (isCbs) {
          return `
            <div class="pricelist-block">
              <div class="pricelist-banner">
                <span>خلاصه مالی سرفصل‌های بخش کلان: ${book.bookCode ? `${escapeHtml(book.bookCode)} — ` : ''}${escapeHtml(book.priceListTitle)}</span>
                <span>تعداد سرفصل‌های دارای کارکرد: ${formatFaNumber(book.chapters.length)} سرفصل</span>
              </div>
              <table class="formal-table compact-table">
                <thead>
                  <tr>
                    <th style="width:60px;">کد سرفصل</th>
                    <th>شرح سرفصل ساختار شکست</th>
                    <th style="width:52px;">وزن (٪)</th>
                    ${config.includeEstimateComparison ? '<th style="width:102px;">مبلغ مصوب سرفصل</th>' : ''}
                    <th style="width:96px;">تجمعی قبلی</th>
                    <th style="width:100px; background:#cbd5e1;">مبلغ این دوره</th>
                    <th style="width:104px;">مبلغ تجمعی کل</th>
                    ${config.includeEstimateComparison ? '<th style="width:52px;">تحقق</th><th style="width:96px;">مانده ریالی</th>' : ''}
                    ${isAudit ? '<th style="width:88px;">ادعای پیمانکار</th><th style="width:88px;">تأیید مشاور</th><th style="width:88px;">تصویب کارفرما</th>' : ''}
                  </tr>
                </thead>
                <tbody>
                  ${book.chapters
                    .map(
                      (ch) => `
                    <tr>
                      <td class="center-cell strong mono-code">${escapeHtml(ch.chapterCode)}</td>
                      <td class="desc-cell strong">${escapeHtml(ch.chapterTitle)}</td>
                      <td class="num-cell">${ch.weightPercent && ch.weightPercent > 0 ? `${formatFaNumber(ch.weightPercent, 2)}٪` : '---'}</td>
                      ${config.includeEstimateComparison ? `<td class="num-cell">${ch.estimateCoeff > 0 ? formatFaCurrency(ch.estimateCoeff) : '---'}</td>` : ''}
                      <td class="num-cell">${formatAccountingCurrency(ch.prevCoeff)}</td>
                      <td class="num-cell highlight-col strong">${formatAccountingCurrency(ch.currCoeff)}</td>
                      <td class="num-cell strong">${formatAccountingCurrency(ch.cumCoeff)}</td>
                      ${
                        config.includeEstimateComparison
                          ? `<td class="num-cell">${ch.estimateCoeff > 0 ? `${formatFaNumber(ch.progressPercent, 1)}٪` : '---'}</td><td class="num-cell">${ch.estimateCoeff > 0 ? formatAccountingCurrency(ch.estimateCoeff - ch.cumCoeff) : '---'}</td>`
                          : ''
                      }
                      ${
                        isAudit
                          ? `<td class="num-cell">${formatAccountingCurrency(ch.contractorCoeff)}</td><td class="num-cell">${formatAccountingCurrency(ch.consultantCoeff)}</td><td class="num-cell">${formatAccountingCurrency(ch.employerCoeff)}</td>`
                          : ''
                      }
                    </tr>
                  `,
                    )
                    .join('')}
                </tbody>
                <tfoot>
                  <tr class="grand-total-row">
                    <td colspan="2" style="text-align:right; padding:5px 10px;">جمع کل سرفصل‌های ${escapeHtml(book.priceListTitle)}:</td>
                    <td class="num-cell">${book.weightPercent && book.weightPercent > 0 ? `${formatFaNumber(book.weightPercent, 2)}٪` : '---'}</td>
                    ${config.includeEstimateComparison ? `<td class="num-cell">${book.estimateCoeff > 0 ? formatFaCurrency(book.estimateCoeff) : '---'}</td>` : ''}
                    <td class="num-cell">${formatAccountingCurrency(book.prevCoeff)}</td>
                    <td class="num-cell">${formatAccountingCurrency(book.currCoeff)}</td>
                    <td class="num-cell">${formatAccountingCurrency(book.cumCoeff)}</td>
                    ${
                      config.includeEstimateComparison
                        ? `<td class="num-cell">${book.estimateCoeff > 0 ? `${formatFaNumber(book.progressPercent, 1)}٪` : '---'}</td><td class="num-cell">${book.estimateCoeff > 0 ? formatAccountingCurrency(book.estimateCoeff - book.cumCoeff) : '---'}</td>`
                        : ''
                    }
                    ${
                      isAudit
                        ? `<td class="num-cell">${formatAccountingCurrency(book.contractorCoeff)}</td><td class="num-cell">${formatAccountingCurrency(book.consultantCoeff)}</td><td class="num-cell">${formatAccountingCurrency(book.employerCoeff)}</td>`
                        : ''
                    }
                  </tr>
                </tfoot>
              </table>
            </div>
          `;
        }

        return `
          <div class="pricelist-block">
            <div class="pricelist-banner">
              <span>خلاصه مالی فصول فهرست‌بها: ${escapeHtml(book.priceListTitle)}</span>
              <span>تعداد فصول دارای کارکرد: ${formatFaNumber(book.chapters.length)} فصل</span>
            </div>
            <table class="formal-table compact-table">
              <thead>
                <tr>
                  <th style="width:42px;">فصل</th>
                  <th>شرح فصل فهرست‌بها</th>
                  ${config.includeEstimateComparison ? '<th style="width:102px;">مبلغ برآورد فصل</th>' : ''}
                  <th style="width:98px;">تجمعی قبلی (با ضریب)</th>
                  <th style="width:102px; background:#cbd5e1;">مبلغ این دوره (با ضریب)</th>
                  <th style="width:106px;">مبلغ تجمعی کل</th>
                  <th style="width:54px;">ضریب فصل</th>
                  ${config.includeEstimateComparison ? '<th style="width:54px;">تحقق</th>' : ''}
                  ${isAudit ? '<th style="width:94px;">ادعای پیمانکار</th><th style="width:94px;">تایید مشاور</th><th style="width:94px;">ابلاغ کارفرما</th>' : ''}
                </tr>
              </thead>
              <tbody>
                ${book.chapters
                  .map(
                    (ch) => `
                  <tr>
                    <td class="center-cell strong mono-code">${escapeHtml(ch.chapterCode)}</td>
                    <td class="desc-cell strong">${escapeHtml(ch.chapterTitle)}</td>
                    ${config.includeEstimateComparison ? `<td class="num-cell">${ch.estimateCoeff > 0 ? formatFaCurrency(ch.estimateCoeff) : '---'}</td>` : ''}
                    <td class="num-cell">${formatAccountingCurrency(ch.prevCoeff)}</td>
                    <td class="num-cell highlight-col strong">${formatAccountingCurrency(ch.currCoeff)}</td>
                    <td class="num-cell strong">${formatAccountingCurrency(ch.cumCoeff)}</td>
                    <td class="num-cell">${ch.totalCoeffMultiplier.toFixed(4)}</td>
                    ${config.includeEstimateComparison ? `<td class="num-cell">${ch.estimateCoeff > 0 ? `${formatFaNumber(ch.progressPercent, 1)}٪` : '---'}</td>` : ''}
                    ${
                      isAudit
                        ? `<td class="num-cell">${formatAccountingCurrency(ch.contractorCoeff)}</td><td class="num-cell">${formatAccountingCurrency(ch.consultantCoeff)}</td><td class="num-cell">${formatAccountingCurrency(ch.employerCoeff)}</td>`
                        : ''
                    }
                  </tr>
                `,
                  )
                  .join('')}
              </tbody>
              <tfoot>
                <tr class="grand-total-row">
                  <td colspan="2" style="text-align:right; padding:5px 10px;">جمع کل فصول ${escapeHtml(book.priceListTitle)} (خام کل: ${formatAccountingCurrency(book.cumRaw)}):</td>
                  ${config.includeEstimateComparison ? `<td class="num-cell">${book.estimateCoeff > 0 ? formatFaCurrency(book.estimateCoeff) : '---'}</td>` : ''}
                  <td class="num-cell">${formatAccountingCurrency(book.prevCoeff)}</td>
                  <td class="num-cell">${formatAccountingCurrency(book.currCoeff)}</td>
                  <td class="num-cell">${formatAccountingCurrency(book.cumCoeff)}</td>
                  <td class="center-cell">---</td>
                  ${config.includeEstimateComparison ? `<td class="num-cell">${book.estimateCoeff > 0 ? `${formatFaNumber(book.progressPercent, 1)}٪` : '---'}</td>` : ''}
                  ${
                    isAudit
                      ? `<td class="num-cell">${formatAccountingCurrency(book.contractorCoeff)}</td><td class="num-cell">${formatAccountingCurrency(book.consultantCoeff)}</td><td class="num-cell">${formatAccountingCurrency(book.employerCoeff)}</td>`
                      : ''
                  }
                </tr>
              </tfoot>
            </table>
          </div>
        `;
      })
      .filter(Boolean)
      .join('');

    const sections = [
      renderStatementSpecCard(breakdown, currency),
      bookBlocks || `<div class="sub-note-bar" style="border-top:1px solid #94a3b8; text-align:center; padding:18px;">${isCbs ? 'سرفصلی یافت نشد.' : 'فصلی یافت نشد.'}</div>`,
      !isCbs && config.includeCoefficientsTable ? renderCoefficientsWaterfallSection(workspace, currency) : '',
    ]
      .filter(Boolean)
      .join('');

    return assembleOfficialReportParts({
      project,
      reportTitle: isCbs
        ? 'گزارش (۴) — خلاصه مالی سرفصل‌های ساختار شکست'
        : 'گزارش تخصصی (۴) — برگه مالی فصول فهرست‌بها',
      subTitle: isCbs
        ? `تراز مالی سرفصل‌ها و گروه‌های اصلی ساختار شکست به تفکیک دوره قبل، دوره جاری و تجمعی کل — صورت‌وضعیت شماره ${targetStatement.number}`
        : `تراز مالی فصول پیمان با اعمال ضرایب عمومی، فصلی و مقایسه دوره قبل / جاری / تجمعی — صورت‌وضعیت شماره ${targetStatement.number}`,
      docCode: `TO-STMT-4-${targetStatement.number}`,
      scopeText: isAudit ? 'تطبیقی سه‌جانبه' : 'قالب رسمی استاندارد',
      orientation: config.orientation,
      innerSectionsHtml: sections,
      signatories: workspace.signatories,
    });
  }

  // -----------------------------------------------------------------
  // MODE 7: گزارش ۵ — برگه مالی دفترچه‌ها / بخش‌های کلان (سطح ریشه) (TEKSA_5_FINANCIAL_BOOKS)
  // -----------------------------------------------------------------
  if (config.kind === 'TEKSA_5_FINANCIAL_BOOKS') {
    const isAudit = config.teksaViewStyle === 'THREE_PARTY_AUDIT';
    const totalRootWeight = workspace.books.reduce((s, b) => s + (b.weightPercent || 0), 0);

    const booksHtml = isCbs
      ? `
      <section class="block-gap">
        <div class="section-bar">تراز کلی بخش‌های کلان ساختار شکست (سطح ریشه) (${escapeHtml(currency)})</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:28px;">ردیف</th>
              <th style="width:62px;">کد بخش</th>
              <th>عنوان بخش کلان ساختار شکست</th>
              <th style="width:74px;">سرفصل / ردیف</th>
              <th style="width:58px;">وزن در پیمان</th>
              ${config.includeEstimateComparison ? '<th style="width:104px;">مبلغ مصوب بخش</th>' : ''}
              <th style="width:96px;">تجمعی قبلی</th>
              <th style="width:102px; background:#cbd5e1;">کارکرد این دوره</th>
              <th style="width:106px;">تجمعی تا پایان دوره</th>
              ${config.includeEstimateComparison ? '<th style="width:54px;">تحقق</th>' : ''}
              <th style="width:58px;">سهم از کارکرد</th>
              ${isAudit ? '<th style="width:92px;">ادعای پیمانکار</th><th style="width:92px;">تأیید مشاور</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${
              workspace.books.length === 0
                ? '<tr><td colspan="12" class="center-cell">بخش کلانی ثبت نشده است.</td></tr>'
                : workspace.books
                    .map(
                      (b, idx) => `
                  <tr>
                    <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell strong mono-code">${escapeHtml(b.bookCode || formatFaNumber(idx + 1))}</td>
                    <td class="desc-cell strong">${escapeHtml(b.priceListTitle)}</td>
                    <td class="center-cell">${formatFaNumber(b.chapterCount)} / ${formatFaNumber(b.itemCount)}</td>
                    <td class="num-cell">${b.weightPercent && b.weightPercent > 0 ? `${formatFaNumber(b.weightPercent, 2)}٪` : '---'}</td>
                    ${config.includeEstimateComparison ? `<td class="num-cell">${b.estimateCoeff > 0 ? formatFaCurrency(b.estimateCoeff) : '---'}</td>` : ''}
                    <td class="num-cell">${formatAccountingCurrency(b.prevCoeff)}</td>
                    <td class="num-cell highlight-col strong">${formatAccountingCurrency(b.currCoeff)}</td>
                    <td class="num-cell strong">${formatAccountingCurrency(b.cumCoeff)}</td>
                    ${config.includeEstimateComparison ? `<td class="num-cell">${b.estimateCoeff > 0 ? `${formatFaNumber(b.progressPercent, 1)}٪` : '---'}</td>` : ''}
                    <td class="num-cell">${formatFaNumber(b.sharePercent, 1)}٪</td>
                    ${
                      isAudit
                        ? `<td class="num-cell">${formatAccountingCurrency(b.contractorCoeff)}</td><td class="num-cell">${formatAccountingCurrency(b.consultantCoeff)}</td>`
                        : ''
                    }
                  </tr>
                `,
                    )
                    .join('')
            }
          </tbody>
          <tfoot>
            <tr class="grand-total-row">
              <td colspan="4" style="text-align:right; padding:6px 10px;">جمع کل بخش‌های کلان ساختار شکست — صورت‌وضعیت شماره ${escapeHtml(targetStatement.number)}:</td>
              <td class="num-cell">${totalRootWeight > 0 ? `${formatFaNumber(totalRootWeight, 2)}٪` : '۱۰۰٪'}</td>
              ${config.includeEstimateComparison ? `<td class="num-cell">${workspace.totalEstimateCoeff > 0 ? formatFaCurrency(workspace.totalEstimateCoeff) : '---'}</td>` : ''}
              <td class="num-cell">${formatAccountingCurrency(breakdown.previousCoeff)}</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.periodCoeff)}</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.cumulativeCoeff)}</td>
              ${config.includeEstimateComparison ? `<td class="num-cell">${budget > 0 ? `${formatFaNumber(breakdown.progressPercent, 1)}٪` : '---'}</td>` : ''}
              <td class="center-cell">۱۰۰٪</td>
              ${
                isAudit
                  ? `<td class="num-cell">${formatAccountingCurrency(breakdown.contractor.cumulative)}</td><td class="num-cell">${formatAccountingCurrency(breakdown.consultant.cumulative)}</td>`
                  : ''
              }
            </tr>
          </tfoot>
        </table>
      </section>
    `
      : `
      <section class="block-gap">
        <div class="section-bar">تراز کلی دفترچه‌های فهرست‌بها و رشته‌های پیمان (${escapeHtml(currency)})</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:28px;">ردیف</th>
              <th>عنوان دفترچه فهرست‌بها</th>
              <th style="width:82px;">رشته</th>
              ${config.includeEstimateComparison ? '<th style="width:105px;">برآورد دفترچه</th>' : ''}
              <th style="width:98px;">تجمعی قبلی</th>
              <th style="width:104px; background:#cbd5e1;">کارکرد این دوره</th>
              <th style="width:108px;">تجمعی تا پایان دوره</th>
              <th style="width:92px;">ستاره‌دار و فاکتوری</th>
              ${config.includeEstimateComparison ? '<th style="width:54px;">پیشرفت</th>' : ''}
              <th style="width:52px;">سهم</th>
              ${isAudit ? '<th style="width:95px;">ادعای پیمانکار</th><th style="width:95px;">تایید مشاور</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${
              workspace.books.length === 0
                ? '<tr><td colspan="12" class="center-cell">دفترچه‌ای یافت نشد.</td></tr>'
                : workspace.books
                    .map(
                      (b, idx) => `
                  <tr>
                    <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="desc-cell strong">${escapeHtml(b.priceListTitle)}</td>
                    <td class="center-cell">${escapeHtml(b.disciplineLabel)}</td>
                    ${config.includeEstimateComparison ? `<td class="num-cell">${b.estimateCoeff > 0 ? formatFaCurrency(b.estimateCoeff) : '---'}</td>` : ''}
                    <td class="num-cell">${formatAccountingCurrency(b.prevCoeff)}</td>
                    <td class="num-cell highlight-col strong">${formatAccountingCurrency(b.currCoeff)}</td>
                    <td class="num-cell strong">${formatAccountingCurrency(b.cumCoeff)}</td>
                    <td class="num-cell">${formatAccountingCurrency(b.starredCoeff + b.invoiceCoeff)}</td>
                    ${config.includeEstimateComparison ? `<td class="num-cell">${b.estimateCoeff > 0 ? `${formatFaNumber(b.progressPercent, 1)}٪` : '---'}</td>` : ''}
                    <td class="num-cell">${formatFaNumber(b.sharePercent, 1)}٪</td>
                    ${
                      isAudit
                        ? `<td class="num-cell">${formatAccountingCurrency(b.contractorCoeff)}</td><td class="num-cell">${formatAccountingCurrency(b.consultantCoeff)}</td>`
                        : ''
                    }
                  </tr>
                `,
                    )
                    .join('')
            }
          </tbody>
          <tfoot>
            <tr class="grand-total-row">
              <td colspan="3" style="text-align:right; padding:6px 10px;">جمع کل دفترچه‌های فهرست‌بهای صورت‌وضعیت شماره ${escapeHtml(targetStatement.number)}:</td>
              ${config.includeEstimateComparison ? `<td class="num-cell">${workspace.totalEstimateCoeff > 0 ? formatFaCurrency(workspace.totalEstimateCoeff) : '---'}</td>` : ''}
              <td class="num-cell">${formatAccountingCurrency(breakdown.previousCoeff)}</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.periodCoeff)}</td>
              <td class="num-cell">${formatAccountingCurrency(breakdown.cumulativeCoeff)}</td>
              <td class="num-cell">${formatAccountingCurrency(workspace.starredTotals.cumCoeff + workspace.invoiceTotals.cumCoeff)}</td>
              ${config.includeEstimateComparison ? `<td class="num-cell">${budget > 0 ? `${formatFaNumber(breakdown.progressPercent, 1)}٪` : '---'}</td>` : ''}
              <td class="center-cell">۱۰۰٪</td>
              ${
                isAudit
                  ? `<td class="num-cell">${formatAccountingCurrency(breakdown.contractor.cumulative)}</td><td class="num-cell">${formatAccountingCurrency(breakdown.consultant.cumulative)}</td>`
                  : ''
              }
            </tr>
          </tfoot>
        </table>
      </section>
    `;

    const sections = [
      renderStatementSpecCard(breakdown, currency),
      booksHtml,
      !isCbs && config.includeCoefficientsTable ? renderCoefficientsWaterfallSection(workspace, currency) : '',
      config.includeStatutorySettlement ? renderWaterfallSettlementTable(breakdown, project, currency) : '',
    ]
      .filter(Boolean)
      .join('');

    return assembleOfficialReportParts({
      project,
      reportTitle: isCbs
        ? 'گزارش (۵) — خلاصه مالی بخش‌های کلان ساختار شکست (سطح ریشه)'
        : 'گزارش تخصصی (۵) — برگه مالی دفترچه‌ها و روکش نهایی صورت‌وضعیت',
      subTitle: isCbs
        ? `تراز کلان بخش‌های اصلی ساختار شکست پیمان، سهم وزنی، درصد تحقق و تسویه‌حساب نهایی — صورت‌وضعیت شماره ${targetStatement.number}`
        : `تراز رشته‌های فهرست‌بها، تفکیک اقلام ستاره‌دار/فاکتوری و تسویه‌حساب نهایی — صورت‌وضعیت شماره ${targetStatement.number}`,
      docCode: `TO-STMT-5-${targetStatement.number}`,
      scopeText: isCbs
        ? `${formatFaNumber(workspace.books.length)} بخش کلان ساختار شکست`
        : `${formatFaNumber(workspace.books.length)} دفترچه فهرست‌بها`,
      orientation: config.orientation,
      innerSectionsHtml: sections,
      signatories: workspace.signatories,
    });
  }

  // -----------------------------------------------------------------
  // MODE 8: مقایسه با صورت‌وضعیت قبلی / مبنا (COMPARISON)
  // -----------------------------------------------------------------
  const comp = workspace.comparison;
  const kpiCompHtml = `
    <table class="kpi-strip">
      <tr>
        <td>
          <div class="kpi-label">صورت‌وضعیت مبنا (پایه مقایسه)</div>
          <div class="kpi-val">${formatAccountingCurrency(comp.baseTotalCoeff)}</div>
          <div class="kpi-sub">${escapeHtml(comp.baseLabel)}</div>
        </td>
        <td>
          <div class="kpi-label">صورت‌وضعیت فعلی</div>
          <div class="kpi-val">${formatAccountingCurrency(comp.currTotalCoeff)}</div>
          <div class="kpi-sub">شماره ${escapeHtml(targetStatement.number)} (${escapeHtml(targetStatement.endDate || targetStatement.date || '---')})</div>
        </td>
        <td>
          <div class="kpi-label">${isCbs ? 'خالص اختلاف ریالی' : 'خالص اختلاف ریالی (با ضرایب)'}</div>
          <div class="kpi-val">${formatSignedCurrency(comp.totalDiffCoeff)}</div>
          <div class="kpi-sub">درصد تغییر: ${comp.baseTotalCoeff > 0 ? `${comp.diffPercent >= 0 ? '+' : ''}${formatFaNumber(comp.diffPercent, 2)}٪` : '---'}</div>
        </td>
        <td>
          <div class="kpi-label">${isCbs ? 'خلاصه وضعیت بسته‌های کاری' : 'خلاصه وضعیت اقلام'}</div>
          <div class="kpi-val">${formatFaNumber(comp.rows.length)} ردیف دارای تغییر</div>
          <div class="kpi-sub">${formatFaNumber(comp.newCount)} جدید / ${formatFaNumber(comp.increaseCount)} افزایشی / ${formatFaNumber(comp.decreaseCount)} کاهشی</div>
        </td>
      </tr>
    </table>
  `;

  const byBookComp = new Map<string, ComparisonRow[]>();
  comp.rows.forEach((r) => {
    if (!byBookComp.has(r.priceListId)) byBookComp.set(r.priceListId, []);
    byBookComp.get(r.priceListId)!.push(r);
  });

  const compTablesHtml = Array.from(byBookComp.entries())
    .map(([plId, rows]) => {
      const plTitle = rows[0]?.priceListTitle || getPriceListDisplayTitle(project, plId);
      const sumBase = rows.reduce((s, r) => s + r.baseAmnt, 0);
      const sumCurr = rows.reduce((s, r) => s + r.currAmnt, 0);
      const sumDiff = rows.reduce((s, r) => s + r.diffAmnt, 0);

      return `
        <div class="pricelist-block">
          <div class="pricelist-banner">
            <span>${isCbs ? 'مقایسه بسته‌های کاری بخش کلان:' : 'مقایسه اقلام فهرست‌بها:'} ${escapeHtml(plTitle)}</span>
            <span>${formatFaNumber(rows.length)} ردیف دارای تغییر</span>
          </div>
          <table class="formal-table">
            <thead>
              <tr>
                <th style="width:28px;">ردیف</th>
                <th style="width:${isCbs ? '68px' : '62px'};">${isCbs ? 'کد ساختار شکست' : 'کد آیتم'}</th>
                <th style="width:68px;">نوع تغییر</th>
                <th>${isCbs ? 'شرح بسته کاری و سرفصل' : 'شرح عملیات و فصل'}</th>
                <th style="width:${isCbs ? '60px' : '38px'};">${isCbs ? 'مبنا / واحد' : 'واحد'}</th>
                <th style="width:68px;">${isCbs ? 'مبنا' : 'مقدار مبنا'}</th>
                <th style="width:68px;">${isCbs ? 'فعلی' : 'مقدار فعلی'}</th>
                <th style="width:72px;">${isCbs ? 'اختلاف' : 'اختلاف مقدار'}</th>
                <th style="width:94px;">${isCbs ? 'مبلغ مبنا' : 'مبلغ مبنا (با ضریب)'}</th>
                <th style="width:94px;">${isCbs ? 'مبلغ فعلی' : 'مبلغ فعلی (با ضریب)'}</th>
                <th style="width:102px; background:#cbd5e1;">اختلاف مبلغ (${escapeHtml(currency)})</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map((r, idx) => {
                  const tagCls =
                    r.changeKind === 'NEW'
                      ? 'type-tag type-invoice'
                      : r.changeKind === 'DECREASE' || r.changeKind === 'REMOVED'
                        ? 'type-tag type-deduction'
                        : 'type-tag';
                  const fmtCompVal = (v: number) =>
                    isCbs && r.isPercentBasis ? `${formatFaNumber(v, 2)}٪` : formatFaNumber(v);
                  const fmtCompDiff = (v: number) =>
                    isCbs && r.isPercentBasis
                      ? `${v > 0 ? '+' : v < 0 ? '-' : ''}${formatFaNumber(Math.abs(v), 2)}٪`
                      : formatSignedQty(v);
                  return `
                    <tr class="${r.diffAmnt < 0 ? 'deduction-row' : ''}">
                      <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                      <td class="center-cell mono-code">${escapeHtml(r.code)}</td>
                      <td class="center-cell"><span class="${tagCls}">${escapeHtml(r.changeLabel)}</span></td>
                      <td class="desc-cell">${escapeHtml(r.desc)}<div class="row-subnote">${isCbs ? 'سرفصل' : 'فصل'} ${escapeHtml(r.chapterCode)}: ${escapeHtml(r.chapterTitle)}</div></td>
                      <td class="center-cell">${escapeHtml(isCbs ? r.basisLabel || r.unit : r.unit)}</td>
                      <td class="num-cell">${fmtCompVal(r.baseQty)}</td>
                      <td class="num-cell">${fmtCompVal(r.currQty)}</td>
                      <td class="num-cell strong">${fmtCompDiff(r.diffQty)}</td>
                      <td class="num-cell">${formatAccountingCurrency(r.baseAmnt)}</td>
                      <td class="num-cell">${formatAccountingCurrency(r.currAmnt)}</td>
                      <td class="num-cell highlight-col strong">${formatSignedCurrency(r.diffAmnt)}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
            <tfoot>
              <tr class="grand-total-row">
                <td colspan="8" style="text-align:right; padding:5px 10px;">${
                  isCbs
                    ? `جمع کل مقایسه در این بخش کلان (${escapeHtml(currency)}):`
                    : `جمع کل مقایسه در این دفترچه (${escapeHtml(currency)}):`
                }</td>
                <td class="num-cell">${formatAccountingCurrency(sumBase)}</td>
                <td class="num-cell">${formatAccountingCurrency(sumCurr)}</td>
                <td class="num-cell">${formatSignedCurrency(sumDiff)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;
    })
    .join('');

  return assembleOfficialReportParts({
    project,
    reportTitle: `گزارش رسمی مقایسه صورت‌وضعیت شماره ${targetStatement.number}`,
    subTitle: `مبنای مقایسه: ${comp.baseLabel}`,
    docCode: `TO-COMP-STMT-${targetStatement.number}`,
    scopeText: `${formatFaNumber(comp.rows.length)} ردیف دارای تغییر`,
    orientation: config.orientation,
    innerSectionsHtml: `${renderStatementSpecCard(breakdown, currency, `مبنای مقایسه: ${comp.baseLabel}`)}${kpiCompHtml}${compTablesHtml || '<div class="sub-note-bar" style="border-top:1px solid #94a3b8; text-align:center; padding:18px;">هیچ اختلاف مقدار یا مبلغی بین این دو سند وجود ندارد.</div>'}`,
    signatories: workspace.signatories,
  });
};

// =====================================================================
// Excel / CSV Exports for Statements & Teksa Reports
// =====================================================================

const sanitizeSpreadsheetCellText = (v: unknown): string | number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = String(v ?? '');
  if (!s) return '';
  // Neutralize CSV/Excel formula injection (=, +, -, @, tab, CR) unless it is a pure numeric literal
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s.trim())) {
    return `'${s}`;
  }
  return s;
};

const downloadCsv = (filename: string, headers: string[], rows: (string | number)[][]) => {
  const esc = (v: unknown) => {
    const s = String(sanitizeSpreadsheetCellText(v));
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportStatementReportCsv = (
  project: Project | undefined,
  workspace: ComputedStatementWorkspace,
  config: StatementsReportConfig,
): void => {
  const safeProj = (project?.title || 'project').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  const stmtNo = workspace.targetStatement.number || '00';
  const isCbs = workspace.isCbs || isBreakdownContractProject(project);

  if (config.kind === 'SUMMARY_ALL') {
    const headers = isCbs
      ? [
          'ردیف',
          'شماره صورت‌وضعیت',
          'نوع سند',
          'شروع دوره',
          'پایان دوره',
          'شرح',
          'تجمعی قبلی',
          'کارکرد ناخالص دوره',
          'تجمعی کل',
          'مجموع کسورات دوره',
          'ارزش افزوده دوره',
          'خالص قابل پرداخت دوره',
          'پرداخت‌شده',
          'مانده مطالبات',
          'وضعیت پرداخت',
          'پیشرفت (٪)',
          'وضعیت',
        ]
      : [
          'ردیف',
          'شماره صورت‌وضعیت',
          'نوع سند',
          'شروع دوره',
          'پایان دوره',
          'شرح',
          'تجمعی قبلی',
          'کارکرد ناخالص دوره',
          'مصالح پای‌کار دوره (م۳۷)',
          'تجمعی کل',
          'مجموع کسورات قانونی دوره',
          'کسورات موردی دوره',
          'اضافات موردی دوره',
          'ارزش افزوده دوره',
          'خالص قابل پرداخت دوره',
          'پرداخت‌شده',
          'مانده مطالبات',
          'وضعیت پرداخت',
          'تعدیل مرتبط',
          'پیشرفت (٪)',
          'وضعیت',
        ];
    const payLabel = (st: string) =>
      st === 'PAID' ? 'تسویه‌شده' : st === 'PARTIAL' ? 'پرداخت جزئی' : 'پرداخت‌نشده';
    const rows = workspace.allBreakdowns.map((b, i) => {
      const pay = computeStatementPaymentSummary(b.statement, b.periodNetPayable);
      return isCbs
        ? [
            i + 1,
            b.statement.number,
            b.typeLabel,
            b.statement.startDate || '',
            b.statement.endDate || '',
            b.statement.description || '',
            Math.round(b.previousCoeff),
            Math.round(b.periodCoeff),
            Math.round(b.cumulativeCoeff),
            Math.round(b.periodTotalDeductions),
            Math.round(b.periodVat),
            Math.round(b.periodNetPayable),
            Math.round(pay.paidAmount),
            Math.round(pay.remainingPayable),
            payLabel(pay.paymentStatus),
            b.progressPercent.toFixed(2),
            b.workflowLabel,
          ]
        : [
            i + 1,
            b.statement.number,
            b.typeLabel,
            b.statement.startDate || '',
            b.statement.endDate || '',
            b.statement.description || '',
            Math.round(b.previousCoeff),
            Math.round(b.periodCoeff),
            Math.round(b.materialsOnSitePeriod),
            Math.round(b.cumulativeCoeff),
            Math.round(b.periodTotalDeductions),
            Math.round(b.customDeductionsPeriod),
            Math.round(b.customAdditionsPeriod),
            Math.round(b.periodVat),
            Math.round(b.periodNetPayable),
            Math.round(pay.paidAmount),
            Math.round(pay.remainingPayable),
            payLabel(pay.paymentStatus),
            Math.round(b.linkedAdjustmentAmount),
            b.progressPercent.toFixed(2),
            b.workflowLabel,
          ];
    });
    downloadCsv(`${isCbs ? 'CBS_' : ''}Statements_Summary_${safeProj}.csv`, headers, rows);
    return;
  }

  if (config.kind === 'TEKSA_1_METRE') {
    const detailRows =
      config.teksaPeriodScope === 'CURRENT_PERIOD'
        ? workspace.metreDetailRows.filter((r) => r.isCurrentPeriod)
        : workspace.metreDetailRows;
    if (isCbs) {
      const headers = [
        'ردیف',
        'بخش کلان',
        'سرفصل ساختار شکست',
        'کد ساختار شکست',
        'شرح بسته کاری',
        'صورت‌جلسه',
        'دوره',
        'مبنا / واحد',
        'پیشرفت / مقدار ملاک',
        'ادعای پیمانکار',
        'تأیید مشاور',
        'تصویب کارفرما',
      ];
      const rows = detailRows.map((r, i) => [
        i + 1,
        r.priceListTitle,
        `${r.chapterCode} - ${r.chapterTitle}`,
        r.code,
        r.row.description,
        r.minuteNumber,
        r.periodOriginLabel,
        r.basisLabel || r.row.unit || '',
        r.formattedFinalQty || r.finalQty,
        r.formattedContractorQty || r.contractorQty,
        r.formattedConsultantQty || r.consultantQty,
        r.formattedEmployerQty || r.employerQty,
      ]);
      downloadCsv(`CBS_1_DetailProgress_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
      return;
    }
    const headers = [
      'ردیف',
      'دفترچه',
      'فصل',
      'شماره فهرست',
      'شرح',
      'صورت‌جلسه',
      'دوره',
      'واحد',
      'تعداد',
      'طول',
      'عرض',
      'ارتفاع',
      'ضریب',
      'مقدار جزء',
      'پیمانکار',
      'مشاور',
      'کارفرما',
    ];
    const rows = detailRows.map((r, i) => [
      i + 1,
      r.priceListTitle,
      r.chapterCode,
      r.code,
      r.row.description,
      r.minuteNumber,
      r.periodOriginLabel,
      r.row.unit || '',
      r.count,
      r.length,
      r.width,
      r.height,
      r.metreMultiplier,
      r.finalQty,
      r.contractorQty,
      r.consultantQty,
      r.employerQty,
    ]);
    downloadCsv(`Teksa1_Metre_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
    return;
  }

  if (config.kind === 'TEKSA_2_SUMMARY_METRE') {
    if (isCbs) {
      const headers = [
        'ردیف',
        'بخش کلان',
        'سرفصل ساختار شکست',
        'کد ساختار شکست',
        'شرح بسته کاری',
        'مبنا / واحد',
        'وزن پیمان (٪)',
        'سقف / هدف پیمان',
        'تا دوره قبل',
        'این دوره',
        'تجمعی کل',
      ];
      const rows = workspace.aggregatedItems.map((it, i) => [
        i + 1,
        it.priceListTitle,
        `${it.chapterCode} - ${it.chapterTitle}`,
        it.code,
        it.desc,
        it.basisLabel || it.unit,
        it.weightPercent ? it.weightPercent.toFixed(2) : '',
        it.formattedEstimateQty || (it.isPercentBasis ? '100%' : it.estimateQty),
        it.formattedPrevQty || it.prevQty,
        it.formattedCurrQty || it.currQty,
        it.formattedCumQty || it.cumQty,
      ]);
      downloadCsv(`CBS_2_SummaryProgress_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
      return;
    }
    const headers = [
      'ردیف',
      'دفترچه',
      'فصل',
      'کد آیتم',
      'نوع',
      'شرح',
      'واحد',
      'مقدار برآورد',
      'مقدار تا دوره قبل',
      'مقدار این دوره',
      'مقدار کل تجمعی',
      'انحراف از برآورد (٪)',
    ];
    const rows = workspace.aggregatedItems.map((it, i) => [
      i + 1,
      it.priceListTitle,
      it.chapterCode,
      it.code,
      it.resolvedTypeLabel,
      it.desc,
      it.unit,
      it.estimateQty,
      it.prevQty,
      it.currQty,
      it.cumQty,
      it.deviationPercent.toFixed(2),
    ]);
    downloadCsv(`Teksa2_SummaryMetre_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
    return;
  }

  if (config.kind === 'TEKSA_4_FINANCIAL_CHAPTERS') {
    if (isCbs) {
      const headers = [
        'بخش کلان',
        'کد سرفصل',
        'شرح سرفصل ساختار شکست',
        'وزن (٪)',
        'مبلغ مصوب سرفصل',
        'تجمعی قبلی',
        'دوره جاری',
        'تجمعی کل',
        'تحقق (٪)',
        'مانده ریالی',
      ];
      const rows = workspace.books.flatMap((b) =>
        b.chapters.map((ch) => [
          b.priceListTitle,
          ch.chapterCode,
          ch.chapterTitle,
          ch.weightPercent ? ch.weightPercent.toFixed(2) : '',
          Math.round(ch.estimateCoeff),
          Math.round(ch.prevCoeff),
          Math.round(ch.currCoeff),
          Math.round(ch.cumCoeff),
          ch.progressPercent.toFixed(2),
          ch.estimateCoeff > 0 ? Math.round(ch.estimateCoeff - ch.cumCoeff) : '',
        ]),
      );
      downloadCsv(`CBS_4_HeadingsFinancial_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
      return;
    }
    const headers = [
      'دفترچه',
      'شماره فصل',
      'شرح فصل',
      'برآورد فصل',
      'تجمعی قبلی',
      'دوره جاری',
      'تجمعی کل',
      'ضریب فصل',
      'تحقق (٪)',
    ];
    const rows = workspace.books.flatMap((b) =>
      b.chapters.map((ch) => [
        b.priceListTitle,
        ch.chapterCode,
        ch.chapterTitle,
        Math.round(ch.estimateCoeff),
        Math.round(ch.prevCoeff),
        Math.round(ch.currCoeff),
        Math.round(ch.cumCoeff),
        ch.totalCoeffMultiplier.toFixed(4),
        ch.progressPercent.toFixed(2),
      ]),
    );
    downloadCsv(`Teksa4_Chapters_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
    return;
  }

  if (config.kind === 'TEKSA_5_FINANCIAL_BOOKS') {
    if (isCbs) {
      const headers = [
        'کد بخش',
        'عنوان بخش کلان ساختار شکست',
        'تعداد سرفصل',
        'تعداد بسته کاری',
        'وزن در پیمان (٪)',
        'مبلغ مصوب بخش',
        'تجمعی قبلی',
        'این دوره',
        'تجمعی کل',
        'تحقق (٪)',
        'سهم از کارکرد (٪)',
      ];
      const rows = workspace.books.map((b, i) => [
        b.bookCode || i + 1,
        b.priceListTitle,
        b.chapterCount,
        b.itemCount,
        b.weightPercent ? b.weightPercent.toFixed(2) : '',
        Math.round(b.estimateCoeff),
        Math.round(b.prevCoeff),
        Math.round(b.currCoeff),
        Math.round(b.cumCoeff),
        b.progressPercent.toFixed(2),
        b.sharePercent.toFixed(2),
      ]);
      downloadCsv(`CBS_5_RootSections_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
      return;
    }
    const headers = [
      'دفترچه',
      'رشته',
      'برآورد',
      'تجمعی قبلی',
      'این دوره',
      'تجمعی کل',
      'ستاره‌دار و فاکتوری',
      'پیشرفت (٪)',
      'سهم (٪)',
    ];
    const rows = workspace.books.map((b) => [
      b.priceListTitle,
      b.disciplineLabel,
      Math.round(b.estimateCoeff),
      Math.round(b.prevCoeff),
      Math.round(b.currCoeff),
      Math.round(b.cumCoeff),
      Math.round(b.starredCoeff + b.invoiceCoeff),
      b.progressPercent.toFixed(2),
      b.sharePercent.toFixed(2),
    ]);
    downloadCsv(`Teksa5_Books_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
    return;
  }

  if (config.kind === 'COMPARISON') {
    if (isCbs) {
      const headers = [
        'ردیف',
        'بخش کلان',
        'سرفصل ساختار شکست',
        'کد ساختار شکست',
        'نوع تغییر',
        'شرح بسته کاری',
        'مبنا / واحد',
        'مبنا',
        'فعلی',
        'اختلاف',
        'مبلغ مبنا',
        'مبلغ فعلی',
        'اختلاف مبلغ',
      ];
      const rows = workspace.comparison.rows.map((r, i) => [
        i + 1,
        r.priceListTitle,
        `${r.chapterCode} - ${r.chapterTitle}`,
        r.code,
        r.changeLabel,
        r.desc,
        r.basisLabel || r.unit,
        r.isPercentBasis ? `${r.baseQty}%` : r.baseQty,
        r.isPercentBasis ? `${r.currQty}%` : r.currQty,
        r.isPercentBasis ? `${r.diffQty}%` : r.diffQty,
        Math.round(r.baseAmnt),
        Math.round(r.currAmnt),
        Math.round(r.diffAmnt),
      ]);
      downloadCsv(`CBS_Comparison_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
      return;
    }
    const headers = [
      'ردیف',
      'دفترچه',
      'فصل',
      'کد آیتم',
      'نوع تغییر',
      'شرح',
      'واحد',
      'مقدار مبنا',
      'مقدار فعلی',
      'اختلاف مقدار',
      'مبلغ مبنا',
      'مبلغ فعلی',
      'اختلاف مبلغ',
    ];
    const rows = workspace.comparison.rows.map((r, i) => [
      i + 1,
      r.priceListTitle,
      r.chapterCode,
      r.code,
      r.changeLabel,
      r.desc,
      r.unit,
      r.baseQty,
      r.currQty,
      r.diffQty,
      Math.round(r.baseAmnt),
      Math.round(r.currAmnt),
      Math.round(r.diffAmnt),
    ]);
    downloadCsv(`Statement_Comparison_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
    return;
  }

  if (config.kind === 'SINGLE_COVER') {
    const bd = workspace.breakdown;
    const pay = computeStatementPaymentSummary(bd.statement, bd.periodNetPayable);
    const payLabel =
      pay.paymentStatus === 'PAID'
        ? 'تسویه‌شده'
        : pay.paymentStatus === 'PARTIAL'
          ? 'پرداخت جزئی'
          : 'پرداخت‌نشده';
    const currency = project?.currency || 'ریال';
    const prevPerf = bd.applyDeductions ? bd.cumPerformance - bd.periodPerformance : 0;
    const prevIns = bd.applyDeductions ? bd.cumInsurance - bd.periodInsurance : 0;
    const prevTax = bd.applyDeductions ? bd.cumTax - bd.periodTax : 0;
    const prevAdv = bd.applyDeductions ? bd.cumAdvance - bd.periodAdvance : 0;
    const prevTotalDed = bd.applyDeductions ? bd.cumTotalDeductions - bd.periodTotalDeductions : 0;
    const prevVat = bd.cumVat - bd.periodVat;
    const prevNet = bd.cumNetPayable - bd.periodNetPayable;
    const prevGrossTotal = bd.previousCoeff + bd.materialsOnSitePrevious;
    const periodGrossTotal = bd.periodCoeff + bd.materialsOnSitePeriod;
    const cumGrossTotal = bd.cumulativeCoeff + bd.materialsOnSiteCumulative;

    const headers = [
      'بخش',
      'ردیف',
      'شرح ردیف مالی / مشخصات',
      'نرخ / مبنا',
      `تجمعی تا دوره قبل (${currency})`,
      `دوره جاری (${currency})`,
      `تجمعی تا پایان دوره (${currency})`,
      'توضیحات',
    ];

    const rows: (string | number)[][] = [
      [
        'مشخصات پیمان و سند',
        '۱',
        `پروژه: ${project?.title || '---'}`,
        project?.contractNumber || '---',
        '',
        '',
        '',
        isCbs ? 'قرارداد ساختار شکست (CBS)' : 'قرارداد فهرست‌بهایی',
      ],
      [
        'مشخصات پیمان و سند',
        '۲',
        `صورت‌وضعیت شماره ${bd.statement.number} (${bd.typeLabel})`,
        `${bd.statement.startDate || '---'} الی ${bd.statement.endDate || '---'}`,
        '',
        '',
        '',
        `${bd.workflowLabel} | ${bd.isFromFinancialSnapshot ? 'مبالغ منجمدشده (Snapshot)' : 'محاسبه زنده'}`,
      ],
    ];

    if (!isCbs) {
      rows.push([
        'مشخصات پیمان و سند',
        '۳',
        'ضریب ترکیبی پایه پیمان و پیشرفت ریالی',
        workspace.coefficientsBreakdown.baseMultiplier.toFixed(4),
        '',
        '',
        '',
        `پیشرفت مالی: ${bd.progressPercent.toFixed(2)}٪`,
      ]);
      rows.push([
        'تسویه‌حساب روکش',
        '۰',
        'مبلغ خام کارکرد (بدون ضرایب پیمان)',
        'پایه',
        Math.round(bd.previousRaw),
        Math.round(bd.periodRaw),
        Math.round(bd.cumulativeRaw),
        '',
      ]);
    }

    rows.push([
      'تسویه‌حساب روکش',
      '۱',
      isCbs
        ? 'مبلغ ناخالص کارکرد ساختار شکست (تأییدشده)'
        : 'مبلغ ناخالص کارکرد با اعمال ضرایب پیمان',
      '100%',
      Math.round(bd.previousCoeff),
      Math.round(bd.periodCoeff),
      Math.round(bd.cumulativeCoeff),
      '',
    ]);

    if (!isCbs || bd.materialsOnSiteCumulative !== 0 || bd.materialsOnSitePrevious !== 0) {
      rows.push([
        'تسویه‌حساب روکش',
        'م۳۷',
        'مصالح پای کار تاییدشده (ماده ۳۷ نشریه ۴۳۱۱)',
        'پای‌کار',
        Math.round(bd.materialsOnSitePrevious),
        Math.round(bd.materialsOnSitePeriod),
        Math.round(bd.materialsOnSiteCumulative),
        '',
      ]);
      rows.push([
        'تسویه‌حساب روکش',
        'جمع ناخالص',
        'جمع کل کارکرد ناخالص و مصالح پای کار',
        '',
        Math.round(prevGrossTotal),
        Math.round(periodGrossTotal),
        Math.round(cumGrossTotal),
        '',
      ]);
    }

    rows.push(
      [
        'کسورات قانونی',
        '۲',
        'کسر سپرده حسن انجام کار (ماده ۳۵)',
        `${bd.perfPct}%`,
        -Math.round(prevPerf),
        -Math.round(bd.applyDeductions ? bd.periodPerformance : 0),
        -Math.round(bd.applyDeductions ? bd.cumPerformance : 0),
        bd.applyDeductions ? 'اعمال‌شده' : 'غیرفعال',
      ],
      [
        'کسورات قانونی',
        '۳',
        'کسر حق بیمه تامین اجتماعی (ماده ۳۸)',
        `${bd.insPct}%`,
        -Math.round(prevIns),
        -Math.round(bd.applyDeductions ? bd.periodInsurance : 0),
        -Math.round(bd.applyDeductions ? bd.cumInsurance : 0),
        bd.applyDeductions ? 'اعمال‌شده' : 'غیرفعال',
      ],
      [
        'کسورات قانونی',
        '۴',
        'کسر مالیات تکلیفی قرارداد',
        `${bd.taxPct}%`,
        -Math.round(prevTax),
        -Math.round(bd.applyDeductions ? bd.periodTax : 0),
        -Math.round(bd.applyDeductions ? bd.cumTax : 0),
        project?.isTaxExempt ? 'معاف از مالیات' : bd.applyDeductions ? 'اعمال‌شده' : 'غیرفعال',
      ],
      [
        'کسورات قانونی',
        '۵',
        'کسر استهلاک پیش‌پرداخت (ماده ۳۶)',
        `${bd.advPct}%`,
        -Math.round(prevAdv),
        -Math.round(bd.applyDeductions ? bd.periodAdvance : 0),
        -Math.round(bd.applyDeductions ? bd.cumAdvance : 0),
        bd.applyDeductions ? 'اعمال‌شده' : 'غیرفعال',
      ],
      [
        'کسورات قانونی',
        'جمع کسور',
        'مجموع کسورات قانونی پیمان',
        `${(bd.perfPct + bd.insPct + bd.taxPct + bd.advPct).toFixed(2)}%`,
        -Math.round(prevTotalDed),
        -Math.round(bd.applyDeductions ? bd.periodTotalDeductions : 0),
        -Math.round(bd.applyDeductions ? bd.cumTotalDeductions : 0),
        '',
      ],
      [
        'ارزش افزوده',
        '۶',
        'اضافه مالیات و عوارض بر ارزش افزوده (VAT)',
        `${bd.vatPct}%`,
        Math.round(prevVat),
        Math.round(bd.periodVat),
        Math.round(bd.cumVat),
        bd.applyVat ? 'اعمال‌شده' : 'غیرفعال / معاف',
      ],
    );

    if (
      bd.customDeductionsCumulative !== 0 ||
      bd.customDeductionsPeriod !== 0 ||
      bd.customAdditionsCumulative !== 0 ||
      bd.customAdditionsPeriod !== 0
    ) {
      rows.push(
        [
          'اقلام موردی پیمان',
          'ک',
          'کسورات موردی و قراردادی (ماده ۵۰ / کنترل کیفیت / علی‌الحساب)',
          'موردی-',
          -Math.round(bd.customDeductionsPrevious),
          -Math.round(bd.customDeductionsPeriod),
          -Math.round(bd.customDeductionsCumulative),
          '',
        ],
        [
          'اقلام موردی پیمان',
          'ا',
          'اضافات موردی و قراردادی مصوب',
          'موردی+',
          Math.round(bd.customAdditionsPrevious),
          Math.round(bd.customAdditionsPeriod),
          Math.round(bd.customAdditionsCumulative),
          '',
        ],
      );
    }

    rows.push(
      [
        'خالص قابل پرداخت',
        'نهایی',
        'مبلغ خالص قابل پرداخت صورت‌وضعیت',
        'خالص',
        Math.round(prevNet),
        Math.round(bd.periodNetPayable),
        Math.round(bd.cumNetPayable),
        '',
      ],
      [
        'ممیزی سه‌جانبه',
        '۱',
        'ادعای پیمانکار (تنظیم‌کننده)',
        'پیمانکار',
        Math.round(bd.contractor.previous),
        Math.round(bd.contractor.current),
        Math.round(bd.contractor.cumulative),
        '',
      ],
      [
        'ممیزی سه‌جانبه',
        '۲',
        'رسیدگی دستگاه نظارت (مشاور)',
        'مشاور',
        Math.round(bd.consultant.previous),
        Math.round(bd.consultant.current),
        Math.round(bd.consultant.cumulative),
        `اختلاف دوره با پیمانکار: ${Math.round(bd.consultant.current - bd.contractor.current)}`,
      ],
      [
        'ممیزی سه‌جانبه',
        '۳',
        'تصویب نهایی کارفرما',
        'کارفرما',
        Math.round(bd.employer.previous),
        Math.round(bd.employer.current),
        Math.round(bd.employer.cumulative),
        `اختلاف دوره با پیمانکار: ${Math.round(bd.employer.current - bd.contractor.current)}`,
      ],
      [
        'وضعیت پرداخت و تعدیل',
        '۱',
        'پرداختی ثبت‌شده و مانده مطالبات دوره جاری',
        payLabel,
        0,
        Math.round(pay.paidAmount),
        Math.round(pay.remainingPayable),
        `ستون دوره=پرداخت‌شده | ستون تجمعی=مانده قابل پرداخت | تعدیل مرتبط: ${Math.round(bd.linkedAdjustmentAmount)}`,
      ],
    );

    if (!isCbs && bd.heldNewPriceCount > 0) {
      rows.push([
        'اقلام معلق قیمت جدید',
        'تذکر',
        `تعداد ${bd.heldNewPriceCount} ردیف فاقد مصوبه قیمت جدید (معلق)`,
        'معلق',
        0,
        Math.round(bd.heldNewPriceCoeff),
        Math.round(bd.heldNewPriceCoeff),
        `مبلغ خام معلق: ${Math.round(bd.heldNewPriceRaw)}`,
      ]);
    }

    downloadCsv(`${isCbs ? 'CBS' : 'Statement'}_Cover_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
    return;
  }

  // TEKSA_3_FINANCIAL_ITEMS
  if (isCbs) {
    const headers = [
      'ردیف',
      'بخش کلان',
      'سرفصل ساختار شکست',
      'کد ساختار شکست',
      'شرح بسته کاری',
      'مبنا / واحد',
      'مبلغ مصوب',
      'پیشرفت / مقدار کل',
      'مبلغ تا دوره قبل',
      'مبلغ این دوره',
      'مبلغ تجمعی کل',
    ];
    const rows = workspace.aggregatedItems.map((it, i) => [
      i + 1,
      it.priceListTitle,
      `${it.chapterCode} - ${it.chapterTitle}`,
      it.code,
      it.desc,
      it.basisLabel || it.unit,
      Math.round(it.estimateCoeff),
      it.formattedCumQty || it.cumQty,
      Math.round(it.prevCoeff),
      Math.round(it.currCoeff),
      Math.round(it.cumCoeff),
    ]);
    downloadCsv(`CBS_3_ItemsFinancial_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
    return;
  }

  const headers = [
    'ردیف',
    'دفترچه',
    'فصل',
    'کد آیتم',
    'نوع',
    'شرح',
    'واحد',
    'بهای واحد',
    'ضریب',
    'مقدار قبلی',
    'مقدار دوره',
    'مقدار کل',
    'مبلغ قبلی (با ضریب)',
    'مبلغ دوره (با ضریب)',
    'مبلغ تجمعی (با ضریب)',
  ];
  const rows = workspace.aggregatedItems.map((it, i) => [
    i + 1,
    it.priceListTitle,
    it.chapterCode,
    it.code,
    it.resolvedTypeLabel,
    it.desc,
    it.unit,
    Math.round(it.unitPrice),
    it.effectiveMultiplier.toFixed(4),
    it.prevQty,
    it.currQty,
    it.cumQty,
    Math.round(it.prevCoeff),
    Math.round(it.currCoeff),
    Math.round(it.cumCoeff),
  ]);
  downloadCsv(`Teksa3_Financial_Stmt${stmtNo}_${safeProj}.csv`, headers, rows);
};

/**
 * Multi-sheet RTL Excel workbook export (.xlsx) for all statements, payment vouchers, and latest chapter summary.
 */
export const exportStatementsSummaryExcelWorkbook = (params: {
  project?: Project;
  statements: Statement[];
  breakdowns: {
    statement: Statement;
    previousGross: number;
    periodGross: number;
    cumulativeGross: number;
    materialsOnSitePeriod: number;
    materialsOnSiteCumulative: number;
    customDeductionsPeriod: number;
    customAdditionsPeriod: number;
    periodInsurance: number;
    periodPerformance: number;
    periodTax: number;
    periodAdvance: number;
    periodTotalDeductions: number;
    periodVat: number;
    periodNetPayable: number;
    chapters: { chapterCode: string; chapterTitle?: string; rowCount: number; periodCoeffAmount: number; coeffAmount: number }[];
  }[];
  revisedContractBudget: number;
  adjustments: AdjustmentRecord[];
}): void => {
  const { project, breakdowns, revisedContractBudget, adjustments } = params;
  const safeProj = (project?.title || 'project').replace(/[^\w\u0600-\u06FF-]+/g, '_').slice(0, 40);
  const currency = project?.currency || 'ریال';
  const methodLabel = (m?: string) =>
    m === 'TREASURY_BILL'
      ? 'اسناد خزانه اسلامی (اخزا)'
      : m === 'CHEQUE'
        ? 'چک بانکی'
        : m === 'OFFSET'
          ? 'تهاتر / پایاپای'
          : 'حواله بانکی';
  const payStatusLabel = (st: string) =>
    st === 'PAID' ? 'تسویه‌شده' : st === 'PARTIAL' ? 'پرداخت جزئی' : 'پرداخت‌نشده';

  const wb = XLSX.utils.book_new();

  // Sheet 1: Statements Ledger & Receivables
  const s1Headers = [
    'ردیف',
    'شماره صورت‌وضعیت',
    'نوع سند',
    'بازه دوره',
    'شرح',
    `تجمعی قبلی (${currency})`,
    `ناخالص دوره (${currency})`,
    `مصالح پای‌کار دوره (${currency})`,
    `تجمعی کل (${currency})`,
    `سپرده بیمه دوره (${currency})`,
    `حسن انجام کار دوره (${currency})`,
    `مالیات تکلیفی دوره (${currency})`,
    `استهلاک پیش‌پرداخت (${currency})`,
    `کسورات موردی دوره (${currency})`,
    `اضافات موردی دوره (${currency})`,
    `ارزش افزوده دوره (${currency})`,
    `خالص قابل پرداخت دوره (${currency})`,
    `پرداخت‌شده (${currency})`,
    `مانده مطالبات (${currency})`,
    'وضعیت پرداخت',
    'تاخیر پرداخت ۵۰۹۰ (روز)',
    `تعدیل مرتبط (${currency})`,
    'پیشرفت مالی (٪)',
    'اسنپ‌شات منجمد',
  ];

  const s1Rows = breakdowns.map((item, idx) => {
    const st = item.statement;
    const pay = computeStatementPaymentSummary(st, item.periodNetPayable);
    const linkedAdj = adjustments.find(
      (a) => a.projectId === st.projectId && a.statementId === st.id && !(a as any).isArchived,
    );
    const pct =
      revisedContractBudget > 0
        ? Number(((item.cumulativeGross / revisedContractBudget) * 100).toFixed(2))
        : 0;
    return [
      idx + 1,
      sanitizeSpreadsheetCellText(st.number),
      getStatementTypeLabel(st.statementType),
      sanitizeSpreadsheetCellText(`${st.startDate || ''} الی ${st.endDate || ''}`),
      sanitizeSpreadsheetCellText(st.description || ''),
      Math.round(item.previousGross),
      Math.round(item.periodGross),
      Math.round(item.materialsOnSitePeriod),
      Math.round(item.cumulativeGross),
      Math.round(item.periodInsurance),
      Math.round(item.periodPerformance),
      Math.round(item.periodTax),
      Math.round(item.periodAdvance),
      Math.round(item.customDeductionsPeriod),
      Math.round(item.customAdditionsPeriod),
      Math.round(item.periodVat),
      Math.round(item.periodNetPayable),
      Math.round(pay.paidAmount),
      Math.round(pay.remainingPayable),
      payStatusLabel(pay.paymentStatus),
      pay.overdueDays,
      Math.round(Number((linkedAdj as any)?.adjustmentAmount || 0)),
      pct,
      st.financialSnapshot ? 'بله (ثبت‌شده)' : 'خیر',
    ];
  });

  const ws1 = XLSX.utils.aoa_to_sheet([s1Headers, ...s1Rows]);
  (ws1 as any)['!views'] = [{ rightToLeft: true }];
  ws1['!cols'] = s1Headers.map((_, i) => ({ wch: i === 4 ? 32 : i === 3 ? 22 : 17 }));
  XLSX.utils.book_append_sheet(wb, ws1, 'خلاصه صورت‌وضعیت‌ها');

  // Sheet 2: Payment Vouchers & Treasury Bills
  const s2Headers = [
    'ردیف',
    'شماره صورت‌وضعیت',
    'تاریخ پرداخت',
    'روش پرداخت',
    'شماره حواله / سند خزانه / چک',
    `مبلغ پرداختی (${currency})`,
    'توضیحات',
    'ثبت‌کننده',
  ];
  const s2Rows: (string | number)[][] = [];
  breakdowns.forEach((item) => {
    const recs = Array.isArray(item.statement.paymentRecords)
      ? item.statement.paymentRecords
      : [];
    recs.forEach((rec) => {
      s2Rows.push([
        s2Rows.length + 1,
        sanitizeSpreadsheetCellText(item.statement.number),
        sanitizeSpreadsheetCellText(rec.date || ''),
        methodLabel(rec.method),
        sanitizeSpreadsheetCellText(rec.referenceNo || ''),
        Math.round(Number(rec.amount || 0)),
        sanitizeSpreadsheetCellText(rec.note || ''),
        sanitizeSpreadsheetCellText(rec.recordedBy || ''),
      ]);
    });
  });
  const ws2 = XLSX.utils.aoa_to_sheet([
    s2Headers,
    ...(s2Rows.length > 0 ? s2Rows : [['', 'هنوز پرداختی ثبت نشده است', '', '', '', 0, '', '']]),
  ]);
  (ws2 as any)['!views'] = [{ rightToLeft: true }];
  ws2['!cols'] = [
    { wch: 8 },
    { wch: 18 },
    { wch: 15 },
    { wch: 24 },
    { wch: 24 },
    { wch: 20 },
    { wch: 30 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, ws2, 'ریز پرداخت‌ها و خزانه');

  // Sheet 3: Latest Statement Chapter Breakdown
  const latest = breakdowns.length > 0 ? breakdowns[breakdowns.length - 1] : null;
  const s3Headers = [
    'ردیف',
    'کد فصل / سرفصل',
    'عنوان',
    'تعداد ردیف',
    `کارکرد این دوره (${currency})`,
    `کارکرد تجمعی (${currency})`,
  ];
  const s3Rows = latest
    ? latest.chapters.map((ch, idx) => [
        idx + 1,
        sanitizeSpreadsheetCellText(ch.chapterCode),
        sanitizeSpreadsheetCellText(ch.chapterTitle || `فصل ${ch.chapterCode}`),
        ch.rowCount,
        Math.round(ch.periodCoeffAmount),
        Math.round(ch.coeffAmount),
      ])
    : [];
  const ws3 = XLSX.utils.aoa_to_sheet([s3Headers, ...s3Rows]);
  (ws3 as any)['!views'] = [{ rightToLeft: true }];
  ws3['!cols'] = [{ wch: 8 }, { wch: 16 }, { wch: 32 }, { wch: 14 }, { wch: 22 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, ws3, 'خلاصه فصول آخرین دوره');

  XLSX.writeFile(wb, `Statements_Report_${safeProj}.xlsx`);
};

