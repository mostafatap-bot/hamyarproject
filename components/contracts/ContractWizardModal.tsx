import React, { useState, useMemo, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { ModalPortal } from '../ui';
import {
  FileText, Layers, DollarSign, ShieldCheck, Calendar, Upload, Download,
  Plus, Trash2, CheckCircle2, AlertTriangle, AlertCircle, ChevronRight,
  ChevronLeft, Sliders, Calculator, BarChart3, Clock, Check, X,
  FolderKanban, ArrowRightLeft, Edit3, RefreshCw, Landmark, History,
  Paperclip, BookOpen, Printer, MapPin, ChevronDown, ChevronUp, Sparkles,
  Eye, EyeOff, Play, Lock, Unlock, Link2, FileCode2, Undo2, Activity, GitMerge, FileSpreadsheet, Wand2, Search, Save
} from 'lucide-react';
import {
  ResponsiveContainer, ComposedChart, Area, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine
} from 'recharts';
import {
  CbsContract, CbsMappingItem, ContractType, Project, ContractWarranty, ContractRevision, PriceList,
  UnitPriceTerms, UnbudgetedBasePriceListPolicy
} from '../../types';
import { ShamsiDatePicker } from '../ShamsiDatePicker';
import {
  getTodayShamsi, parseShamsiDate, jalaliToDayNumber, addDaysToShamsiDate,
  calculateActivityPlannedProgress, getDaysInShamsiMonth
} from '../../utils/dateUtils';
import { SystemAdminService } from '../../services/systemAdminService';
import { OrganizationType } from '../../systemAdminTypes';
import {
  calculateCpmNetwork,
  detectScheduleCycles,
  analyzeScheduleHierarchy,
  rollupHierarchyAmounts,
  addWorkingDaysShamsi,
  diffWorkingDaysShamsi,
  CalendarScheduleOptions
} from '../../src/utils/cpmAndBoqWbsEngine';
import {
  parseMspXmlSchedule,
  parsePrimaveraXerSchedule,
  exportScheduleToMspXml,
  analyzeScheduleHealth
} from '../../src/utils/mspPrimaveraParser';
import EstimateExcelImportModal from '../../src/components/technical-office/EstimateExcelImportModal';
import {
  ParsedEstimateImportRow,
  downloadEstimateExcelTemplate,
} from '../../services/contractEstimateService';
import { escapeHtml } from '../../services/officialReportTemplate';
import { isRevisionApproved } from '../../services/contractLegalMetricsService';
import { buildContractDatasheetReportParts } from '../../services/dccOriginPrintDispatcher';

export interface UnitPriceEstimateRow {
  id: string;
  discipline: string;
  chapter: string;
  rowCode: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  itemType?: 'NORMAL' | 'STARRED' | 'INVOICE';
  independentCoefficient?: number;
  priceListId?: string;
}

export type CbsCostCategory =
  | ''
  | 'مهندسی (E)'
  | 'تدارکات و تجهیزات (P)'
  | 'اجرا و نصب (C)'
  | 'راه‌اندازی و تحویل (C&C)'
  | 'حمل، بیمه و بازرسی'
  | 'مدیریت طرح و بالاسری'
  | 'مواد و مصالح'
  | 'نیروی انسانی'
  | 'ماشین‌آلات و تجهیزات'
  | 'پیمانکاری جزء';

export interface CbsEstimateRow {
  id: string;
  wbsCode: string;
  cbsCode: string;
  workPackageTitle: string;
  costType: CbsCostCategory;
  unit?: string;
  quantity?: number;
  unitPrice?: number;
  approvedBudget: number;
}

export interface LumpSumMilestoneRow {
  id: string;
  milestoneCode: string;
  wbsCode?: string;
  description: string;
  weightPercent: number;
  targetDate?: string;
  paymentCondition: string;
}

export interface CostPlusSectionRow {
  id: string;
  sectionCode: string;
  sectionTitle: string;
  costCategory?: 'مصالح و تجهیزات' | 'نیروی انسانی و پیمانکاران جزء' | 'ماشین‌آلات و تجهیز کارگاه';
  estimatedCeiling: number;
  isFeeExempt?: boolean;
}

export interface ScheduleActivityRow {
  id: string;
  activityId: string;
  wbsCode: string;
  name: string;
  activityType: 'NORMAL' | 'MILESTONE';
  durationDays: number;
  startDate: string;
  endDate: string;
  predecessors: string;
  weightFactor: number;
  linkedContractCode: string;
  mappedBoqCodes?: string[];
  actualProgress?: number;
  constraintType?: 'ASAP' | 'SNET' | 'FNLT' | 'MSO' | 'MFO';
  constraintDate?: string;
  manHours?: number;
  isSummary?: boolean;
  earlyStartDate?: string;
  earlyFinishDate?: string;
  lateStartDate?: string;
  lateFinishDate?: string;
  totalFloatDays?: number;
  freeFloatDays?: number;
  isCriticalPath?: boolean;
  originalCbsCode?: string;
}

export interface ChapterSeasonCoefficientItem {
  id: string;
  chapterCode: string;
  chapterTitle: string;
  multiplier: number;
  description?: string;
}

export interface WizardAdvancedExtras {
  siteDeliveryDate?: string;
  issueDate?: string;
  guaranteePeriodMonths?: number;
  location?: string;
  isTaxExempt?: boolean;
  status?: Project['status'];
  projectType?: string;
  paymentTerms?: string;
  adjustmentBaseQuarter?: string;
  adjustmentBaseYear?: string;
  bidSubmissionDate?: string;
  calendarConfig?: {
    workingDays: string[];
    dailyWorkHours: number;
    holidays?: string[];
    useIranianHolidays?: boolean;
  };
  preserveExistingEstimate?: boolean;
  preserveCalendar?: boolean;
  preserveAdjustmentPeriod?: boolean;
  preserveWbsMapping?: boolean;
  preserveBoqEstimate?: boolean;
  preserveBaseBudget?: boolean;
  rawAdvancePaymentPercent?: number | string;
  rawAdvancePaymentDeductionPercent?: number | string;
  rawGoodPerformanceRetentionPercent?: number | string;
  rawInsurancePercent?: number | string;
  rawTaxPercent?: number | string;
  rawGuaranteePeriodMonths?: number | string;
  rawMaterialsOnSitePercent?: number | string;
  warranties: ContractWarranty[];
  revisions: ContractRevision[];
  attachments: { id: string; name: string; size: string; date: string; category: string; url?: string; tooLargeForPreview?: boolean }[];
  notes?: { id: string; author: string; text: string; date: string }[];
  priceLists: PriceList[];
  chapterCoefficients?: ChapterSeasonCoefficientItem[];
  costPlusDetails?: {
    feeModel: 'FLAT_PERCENT' | 'TIERED_BY_CATEGORY' | 'FIXED_FEE_PLUS_PERCENT';
    materialsFeePercent: number;
    laborFeePercent: number;
    machineryFeePercent: number;
    fixedMonthlyFeeAmount?: number;
    revolvingFundAmount: number;
    revolvingFundReplenishPercent?: number;
    gmpCeiling?: number;
    deductionsOnFeeOnly?: boolean;
    reimbursableCostsPolicy?: string;
    nonReimbursableCostsPolicy?: string;
  };
  lumpSumDetails?: {
    variationValuationBasis?: 'CONTRACT_BREAKDOWN' | 'BASE_PRICE_LIST' | 'AGREED_INVOICE';
    variationReferencePriceList: string;
    variationPlusMinusPercent?: number;
    variationCoefficient?: number;
    maxVariationCeilingPercent: number;
    adjustmentType?: 'FIXED_NO_ADJUSTMENT' | 'INDEX_BASED' | 'FORMULA_BASED';
    adjustmentFormulaNotes?: string;
    adjustmentFixedCoeff?: number;
    adjustmentDefaultCoeff?: number;
    hasForeignCurrencyPortion?: boolean;
    foreignCurrencyCode?: string;
    foreignCurrencyPortionPercent?: number;
    baseExchangeRate?: number;
    milestonePaymentPolicy?: string;
  };
  cbsDetails?: {
    isAdjustable: boolean;
    adjustmentIndexType: 'FIXED_NO_ADJUSTMENT' | 'INDEX_BASED' | 'FORMULA_BASED';
    maxVariationCeilingPercent: number;
    adjustmentFormulaNotes?: string;
    engineeringInsurancePercent?: number;
    procurementInsurancePercent?: number;
    constructionInsurancePercent?: number;
    liquidatedDamagesCapPercent?: number;
    hasForeignCurrencyPortion?: boolean;
    foreignCurrencyCode?: string;
    baseExchangeRate?: number;
    foreignCurrencyPortionPercent?: number;
    adjustmentFixedCoeff?: number;
    adjustmentEngWeight?: number;
    adjustmentProcWeight?: number;
    adjustmentConstWeight?: number;
    advancePaymentDeductionPercent: number;
    includeVat: boolean;
    vatPercent: number;
  };
  financialCbsMapping?: CbsMappingItem[];
  unitPriceDetails?: UnitPriceTerms;
}

interface ColumnMappingModalState {
  isOpen: boolean;
  targetStep: 'ESTIMATE' | 'SCHEDULE';
  excelHeaders: string[];
  rawRows: any[][];
  fieldDefs: { key: string; label: string; required?: boolean; optional?: boolean }[];
  selectedMap: Record<string, number>;
}

interface ContractWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedProjectId: string;
  activeProject?: Project;
  editingProject?: Project | null;
  activeCurrency: string;
  currentUser: any;
  onCompleteContract: (
    newContract: CbsContract,
    syncedMapping: CbsMappingItem[],
    estimateItemsForTechOffice: any[],
    planningActivitiesForSchedule: any[],
    advancedExtras?: WizardAdvancedExtras
  ) => void;
}

const WEEK_DAYS = [
  { id: 'SAT', label: 'شنبه' },
  { id: 'SUN', label: 'یکشنبه' },
  { id: 'MON', label: 'دوشنبه' },
  { id: 'TUE', label: 'سه‌شنبه' },
  { id: 'WED', label: 'چهارشنبه' },
  { id: 'THU', label: 'پنج‌شنبه' },
  { id: 'FRI', label: 'جمعه' },
];

const toEnglishDigits = (str: string): string =>
  String(str || '')
    .replace(/[۰-۹]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1776 + 48))
    .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1632 + 48));

const parseNumeric = (val: any, fallback = 0): number => {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'number') return isNaN(val) ? fallback : val;
  const cleaned = toEnglishDigits(String(val)).replace(/[^0-9.-]/g, '');
  const n = parseFloat(cleaned);
  return isNaN(n) ? fallback : n;
};

const formatThreeByThree = (val: number | string | undefined | null): string => {
  if (val === undefined || val === null || val === '') return '';
  const num = typeof val === 'number' ? val : parseNumeric(val, 0);
  if (!num && String(val) !== '0') return '';
  const isNeg = num < 0;
  const absFormatted = new Intl.NumberFormat('en-US').format(Math.abs(Math.round(num)));
  return isNeg ? `-${absFormatted}` : absFormatted;
};

const shamsiDiffDays = (startStr: string, endStr: string): number => {
  if (!startStr || !endStr) return 0;
  const s = parseShamsiDate(toEnglishDigits(startStr));
  const e = parseShamsiDate(toEnglishDigits(endStr));
  if (!s || !e) return 0;
  return jalaliToDayNumber(e.year, e.month, e.day) - jalaliToDayNumber(s.year, s.month, s.day);
};

export const ContractWizardModal: React.FC<ContractWizardModalProps> = ({
  isOpen,
  onClose,
  selectedProjectId,
  editingProject,
  onCompleteContract,
  currentUser,
}) => {
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);
  const [activeAdvancedDrawer, setActiveAdvancedDrawer] = useState<'NONE' | 'DEDUCTIONS' | 'WARRANTIES' | 'REVISIONS' | 'ATTACHMENTS'>('NONE');
  const [previewGridTab, setPreviewGridTab] = useState<'BREAKDOWN' | 'ISSUES'>('BREAKDOWN');
  const [showPassedChecks, setShowPassedChecks] = useState<boolean>(false);
  const [sCurveMode, setSCurveMode] = useState<'PERCENT' | 'CASHFLOW'>('PERCENT');
  const [ganttFilter, setGanttFilter] = useState<'ALL' | 'SUMMARY' | 'CRITICAL'>('ALL');
  const [step1NavError, setStep1NavError] = useState<string | null>(null);

  // STEP 1 STATE: Contract Basics, 4 Contract Types & Integrated Advanced Workspace Sections
  const [contractType, setContractType] = useState<'' | 'UNIT_PRICE' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS'>('');
  const [basics, setBasics] = useState({
    title: '',
    number: '',
    employer: '',
    contractor: '',
    consultant: '',
    employerOrgId: '',
    contractorOrgId: '',
    consultantOrgId: '',
    issueDate: '',
    siteDeliveryDate: '',
    startDate: '',
    endDate: '',
    location: '',
    currency: '' as '' | 'ریال' | 'تومان',
    initialAmount: 0,
    advancePaymentPercent: '' as number | string,
    advancePaymentDeductionPercent: '' as number | string,
    goodPerformanceRetentionPercent: '' as number | string,
    insurancePercent: '' as number | string,
    taxPercent: '' as number | string,
    isTaxExempt: false,
    includeVat: true,
    vatPercent: 10 as number | string,
    materialsOnSitePercent: '' as number | string,
    cbsIsAdjustable: false,
    guaranteePeriodMonths: '' as number | string,
    status: '' as '' | Project['status'],
    projectType: '',
    paymentTerms: '',
  });

  const registeredOrgs = useMemo(() => SystemAdminService.getOrganizations().filter(o => o.isActive !== false), [isOpen]);
  const allSystemUsers = useMemo(() => SystemAdminService.getUsers(), [isOpen]);
  const employerOrgs = useMemo(() => registeredOrgs.filter(o => o.type === OrganizationType.EMPLOYER), [registeredOrgs]);
  const consultantOrgs = useMemo(() => registeredOrgs.filter(o => o.type === OrganizationType.CONSULTANT), [registeredOrgs]);
  const contractorOrgs = useMemo(() => registeredOrgs.filter(o => o.type === OrganizationType.CONTRACTOR), [registeredOrgs]);

  const getOrgProjectManagerName = (orgId?: string) => {
    if (!orgId) return '';
    const pm = allSystemUsers.find(
      u => u.orgId === orgId && u.isActive && (u.role === 'ORG_ADMIN' || u.jobLevel === 'مدیر پروژه' || u.jobLevel === 'مدیر ارشد سازمان')
    );
    return pm ? (pm.fullName || pm.username) : '';
  };

  // Integrated Warranties & Insurances
  const [warranties, setWarranties] = useState<ContractWarranty[]>([]);
  const [newWarranty, setNewWarranty] = useState<{
    type: string;
    issuerBank: string;
    referenceNumber: string;
    amount: number;
    issueDate: string;
    expiryDate: string;
    status: ContractWarranty['status'];
    description: string;
  }>({
    type: '',
    issuerBank: '',
    referenceNumber: '',
    amount: 0,
    issueDate: '',
    expiryDate: '',
    status: 'ACTIVE',
    description: '',
  });

  // Integrated Revisions / Addendums & Article 29 (25% Legal Ceiling)
  const [revisions, setRevisions] = useState<ContractRevision[]>([]);
  const [newRevision, setNewRevision] = useState<{
    version: string;
    type: '' | ContractRevision['type'];
    changesDescription: string;
    amountDifference: number;
    durationDifference: number | string;
    date: string;
  }>({
    version: '',
    type: '',
    changesDescription: '',
    amountDifference: '' as any,
    durationDifference: '',
    date: '',
  });
  const [revisionSign, setRevisionSign] = useState<'POSITIVE' | 'NEGATIVE'>('POSITIVE');

  // Integrated Contract Attachments, Documents & Notes
  const [attachments, setAttachments] = useState<{ id: string; name: string; size: string; date: string; category: string; url?: string; tooLargeForPreview?: boolean }[]>([]);
  const [attachmentCategory, setAttachmentCategory] = useState<string>('');
  const contractDocInputRef = useRef<HTMLInputElement>(null);
  const [notes, setNotes] = useState<{ id: string; author: string; text: string; date: string }[]>([]);
  const [newNoteText, setNewNoteText] = useState('');

  // Step 1 Inline Validation, Edit-Mode Guards & Drawer Helpers
  const [step1InvalidFields, setStep1InvalidFields] = useState<Record<string, boolean>>({});
  const [showEditContractTypePicker, setShowEditContractTypePicker] = useState<boolean>(false);
  const [manualOrgEntry, setManualOrgEntry] = useState<{ employer: boolean; contractor: boolean; consultant: boolean }>({
    employer: false,
    contractor: false,
    consultant: false,
  });
  const [warrantyFormError, setWarrantyFormError] = useState<string | null>(null);
  const [revisionFormError, setRevisionFormError] = useState<string | null>(null);
  const [extendingWarrantyId, setExtendingWarrantyId] = useState<string | null>(null);
  const [extendingWarrantyDate, setExtendingWarrantyDate] = useState<string>('');

  // STEP 2 STATE: Financial Estimate (Dynamic per Contract Type + General & Seasonal/Chapter Coefficients + Base PriceList)
  const [coefficients, setCoefficients] = useState<{ id: string; title: string; factor: number }[]>([]);
  const [newCoeffTitle, setNewCoeffTitle] = useState('');
  const [newCoeffFactor, setNewCoeffFactor] = useState('');

  // Seasonal / Chapter Coefficients (ضرایب فصلی فهرست‌بها)
  const [chapterCoefficients, setChapterCoefficients] = useState<ChapterSeasonCoefficientItem[]>([]);
  const [newChapterCode, setNewChapterCode] = useState('');
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [newChapterMultiplier, setNewChapterMultiplier] = useState('');
  const [newChapterDesc, setNewChapterDesc] = useState('');

  // Integrated Base Price Lists (دفترچه‌های فهرست‌بهای پایه منضم به پیمان) for Unit-Price
  const [basePriceLists, setBasePriceLists] = useState<PriceList[]>([]);
  const [visiblePriceListTableIds, setVisiblePriceListTableIds] = useState<Record<string, boolean>>({});
  const [newPlTitle, setNewPlTitle] = useState('');
  const [newPlYear, setNewPlYear] = useState('');
  const basePriceListFileInputRef = useRef<HTMLInputElement>(null);

  // Step 2 Progressive-Disclosure Drawer & Table Search/Filter State
  const [activeStep2Drawer, setActiveStep2Drawer] = useState<
    null | 'COEFFS' | 'CHAPTERS' | 'ADJUSTMENT' | 'PRICELIST' | 'COST_PLUS_FEE' | 'LUMP_SUM_TERMS'
  >(null);
  const [step2SearchQuery, setStep2SearchQuery] = useState<string>('');
  const [step2TypeFilter, setStep2TypeFilter] = useState<string>('ALL');
  const [collapsedCbsRowIds, setCollapsedCbsRowIds] = useState<Record<string, boolean>>({});

  // Integrated Cost-Plus / MC Fee Structure & GMP Ceiling
  const [managementFeePercent, setManagementFeePercent] = useState<number | string>('');
  const [costPlusFeeModel, setCostPlusFeeModel] = useState<'' | 'FLAT_PERCENT' | 'TIERED_BY_CATEGORY' | 'FIXED_FEE_PLUS_PERCENT'>('');
  const [materialsFeePercent, setMaterialsFeePercent] = useState<number | string>('');
  const [laborFeePercent, setLaborFeePercent] = useState<number | string>('');
  const [machineryFeePercent, setMachineryFeePercent] = useState<number | string>('');
  const [fixedMonthlyFeeAmount, setFixedMonthlyFeeAmount] = useState<number>(0);
  const [revolvingFundAmount, setRevolvingFundAmount] = useState<number>(0);
  const [costPlusRevolvingReplenishPct, setCostPlusRevolvingReplenishPct] = useState<number | string>(70);
  const [costPlusGmpCeiling, setCostPlusGmpCeiling] = useState<number>(0);
  const [costPlusDeductionsOnFeeOnly, setCostPlusDeductionsOnFeeOnly] = useState<boolean>(false);
  const [costPlusReimbursablePolicy, setCostPlusReimbursablePolicy] = useState<string>('');
  const [costPlusNonReimbursablePolicy, setCostPlusNonReimbursablePolicy] = useState<string>('');

  // Adjustment Base Index (نشریه ۱۷۳۰۷۳) for Unit-Price, Adjustable CBS & Adjustable Lump-Sum
  const [adjustmentBaseQuarter, setAdjustmentBaseQuarter] = useState<string>('');
  const [adjustmentBaseYear, setAdjustmentBaseYear] = useState<string>('');
  const [bidSubmissionDate, setBidSubmissionDate] = useState<string>('');

  // Integrated Lump-Sum Variation & Adjustment Terms
  const [lumpSumValuationBasis, setLumpSumValuationBasis] = useState<'CONTRACT_BREAKDOWN' | 'BASE_PRICE_LIST' | 'AGREED_INVOICE'>('BASE_PRICE_LIST');
  const [lumpSumRefPriceList, setLumpSumRefPriceList] = useState<string>('');
  const [lumpSumVariationPlusMinusPct, setLumpSumVariationPlusMinusPct] = useState<number>(0);
  const [lumpSumVariationCoeff, setLumpSumVariationCoeff] = useState<number | string>(1);
  const [lumpSumMaxVariationPct, setLumpSumMaxVariationPct] = useState<number>(10);
  const [lumpSumAdjustmentType, setLumpSumAdjustmentType] = useState<'FIXED_NO_ADJUSTMENT' | 'INDEX_BASED' | 'FORMULA_BASED'>('FIXED_NO_ADJUSTMENT');
  const [lumpSumAdjustmentFormulaNotes, setLumpSumAdjustmentFormulaNotes] = useState<string>('');
  const [lumpSumAdjFixedCoeff, setLumpSumAdjFixedCoeff] = useState<number | string>('');
  const [lumpSumAdjDefaultCoeff, setLumpSumAdjDefaultCoeff] = useState<number | string>('');
  const [lumpSumHasForeignCurrency, setLumpSumHasForeignCurrency] = useState<boolean>(false);
  const [lumpSumForeignCurrencyCode, setLumpSumForeignCurrencyCode] = useState<string>('EUR');
  const [lumpSumForeignPortionPct, setLumpSumForeignPortionPct] = useState<number | string>('');
  const [lumpSumBaseExchangeRate, setLumpSumBaseExchangeRate] = useState<number | string>('');
  const [lumpSumMilestonePolicy, setLumpSumMilestonePolicy] = useState<string>('');

  // Integrated CBS / EPC (نشریه ۵۴۹۰) Contractual Terms
  const [cbsMaxVariationCeilingPct, setCbsMaxVariationCeilingPct] = useState<number>(20);
  const [cbsAdjustmentIndexType, setCbsAdjustmentIndexType] = useState<'FIXED_NO_ADJUSTMENT' | 'INDEX_BASED' | 'FORMULA_BASED'>('INDEX_BASED');
  const [cbsAdjustmentFormulaNotes, setCbsAdjustmentFormulaNotes] = useState<string>('');
  const [cbsEngineeringInsurancePct, setCbsEngineeringInsurancePct] = useState<number | string>('');
  const [cbsProcurementInsurancePct, setCbsProcurementInsurancePct] = useState<number | string>('');
  const [cbsConstructionInsurancePct, setCbsConstructionInsurancePct] = useState<number | string>('');
  const [cbsLiquidatedDamagesCapPct, setCbsLiquidatedDamagesCapPct] = useState<number | string>(10);
  const [cbsHasForeignCurrency, setCbsHasForeignCurrency] = useState<boolean>(false);
  const [cbsForeignCurrencyCode, setCbsForeignCurrencyCode] = useState<string>('EUR');
  const [cbsBaseExchangeRate, setCbsBaseExchangeRate] = useState<number | string>('');
  const [cbsForeignPortionPct, setCbsForeignPortionPct] = useState<number | string>('');
  const [cbsAdjFixedCoeff, setCbsAdjFixedCoeff] = useState<number | string>('');
  const [cbsAdjEngWeight, setCbsAdjEngWeight] = useState<number | string>('');
  const [cbsAdjProcWeight, setCbsAdjProcWeight] = useState<number | string>('');
  const [cbsAdjConstWeight, setCbsAdjConstWeight] = useState<number | string>('');

  // Integrated Unit-Price (فهرست‌بهایی) Contractual Terms for unbudgeted Base Price List items
  const [unitPriceBaseListPolicy, setUnitPriceBaseListPolicy] = useState<UnbudgetedBasePriceListPolicy>('REQUIRE_VARIATION_APPROVAL');
  const [unitPriceApplyCoeffs, setUnitPriceApplyCoeffs] = useState<boolean>(true);
  const [unitPriceCustomCoeff, setUnitPriceCustomCoeff] = useState<number>(1);
  const [unitPriceClauseRef, setUnitPriceClauseRef] = useState<string>('');
  const [unitPriceBlockUnapprovedInStatements, setUnitPriceBlockUnapprovedInStatements] = useState<boolean>(true);
  const [unitPriceApplyVatToMaterialsOnSite, setUnitPriceApplyVatToMaterialsOnSite] = useState<boolean>(true);
  const [unitPriceApplyStatutoryToMaterialsOnSite, setUnitPriceApplyStatutoryToMaterialsOnSite] = useState<boolean>(true);

  // Change-Control Guard for editing contracts with existing financial statements/minutes
  const [hasFinancialExecutionHistory, setHasFinancialExecutionHistory] = useState<boolean>(false);
  const [unlockEstimateEdit, setUnlockEstimateEdit] = useState<boolean>(false);

  const [unitPriceRows, setUnitPriceRows] = useState<UnitPriceEstimateRow[]>([]);
  const [cbsRows, setCbsRows] = useState<CbsEstimateRow[]>([]);
  const [lumpSumRows, setLumpSumRows] = useState<LumpSumMilestoneRow[]>([]);
  const [costPlusRows, setCostPlusRows] = useState<CostPlusSectionRow[]>([]);

  // STEP 3 STATE: Baseline Schedule, Working Calendar & MSP/Primavera CPM
  const [workingDays, setWorkingDays] = useState<string[]>([]);
  const [dailyWorkHours, setDailyWorkHours] = useState<number | string>('');
  const [useIranianHolidays, setUseIranianHolidays] = useState<boolean>(true);
  const [weightCalcMode, setWeightCalcMode] = useState<'BUDGET' | 'MAN_HOURS' | 'DURATION'>('BUDGET');
  const [scheduleRows, setScheduleRows] = useState<ScheduleActivityRow[]>([]);
  const [scheduleUndoStack, setScheduleUndoStack] = useState<ScheduleActivityRow[][]>([]);
  const [pendingConfirmGenerate, setPendingConfirmGenerate] = useState<boolean>(false);
  const [showAdvancedCpmCols, setShowAdvancedCpmCols] = useState<boolean>(true);
  const [mspImportFeedback, setMspImportFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // SMART COLUMN MAPPING MODAL STATE
  const [colMapModal, setColMapModal] = useState<ColumnMappingModalState>({
    isOpen: false,
    targetStep: 'ESTIMATE',
    excelHeaders: [],
    rawRows: [],
    fieldDefs: [],
    selectedMap: {},
  });
  const [isSmartBoqImportOpen, setIsSmartBoqImportOpen] = useState<boolean>(false);

  const estimateFileInputRef = useRef<HTMLInputElement>(null);
  const scheduleFileInputRef = useRef<HTMLInputElement>(null);
  const mspScheduleFileInputRef = useRef<HTMLInputElement>(null);

  // AUTO-SAVE DRAFT & CRASH RECOVERY STATE
  const draftStorageKey = useMemo(() => {
    const uid = String(currentUser?.id || currentUser?.username || 'user').trim();
    const scope = editingProject?.id ? `edit_${editingProject.id}` : 'new';
    return `hamyar_contract_wizard_draft_${uid}_${scope}`;
  }, [currentUser?.id, currentUser?.username, editingProject?.id]);

  const [recoverableDraft, setRecoverableDraft] = useState<{
    savedAt: number;
    savedTimeLabel: string;
    contractTitle: string;
    contractNumber: string;
    step: 1 | 2 | 3 | 4;
    payload: Record<string, any>;
  } | null>(null);
  const [lastAutoSavedTime, setLastAutoSavedTime] = useState<string | null>(null);
  const draftReadyForAutoSaveRef = useRef<boolean>(false);
  const initialHydratedSnapshotRef = useRef<{
    projectId: string;
    contractType: string;
    initialAmount: number;
    calendarKey: string;
    adjustmentKey: string;
    step2Key: string;
    coeffsKey: string;
    costPlusMetaKey: string;
    scheduleKey: string;
  } | null>(null);

  // Currency Conversion Handler (Rial <-> Toman)
  const handleCurrencyChange = (nextCurrency: '' | 'ریال' | 'تومان') => {
    const prevCurrency = basics.currency || 'ریال';
    if (
      (prevCurrency === 'ریال' && nextCurrency === 'تومان') ||
      (prevCurrency === 'تومان' && nextCurrency === 'ریال')
    ) {
      const factor = prevCurrency === 'ریال' && nextCurrency === 'تومان' ? 0.1 : 10;
      const scaleVal = (v: number) => (v ? Math.round(v * factor) : 0);

      setBasics((prev) => ({
        ...prev,
        currency: nextCurrency,
        initialAmount: scaleVal(Number(prev.initialAmount) || 0),
      }));
      setWarranties((prev) =>
        prev.map((w) => ({ ...w, amount: scaleVal(Number(w.amount) || 0) }))
      );
      setNewWarranty((prev) => ({
        ...prev,
        amount: scaleVal(Number(prev.amount) || 0),
      }));
      setRevisions((prev) =>
        prev.map((r) => ({ ...r, amountDifference: scaleVal(Number(r.amountDifference) || 0) }))
      );
      setNewRevision((prev) => ({
        ...prev,
        amountDifference: scaleVal(Number(prev.amountDifference) || 0),
      }));
      setFixedMonthlyFeeAmount((prev) => scaleVal(Number(prev) || 0));
      setRevolvingFundAmount((prev) => scaleVal(Number(prev) || 0));
      setCostPlusGmpCeiling((prev) => scaleVal(Number(prev) || 0));
      setUnitPriceRows((prev) =>
        prev.map((r) => ({ ...r, unitPrice: scaleVal(Number(r.unitPrice) || 0) }))
      );
      setCbsRows((prev) =>
        prev.map((r) => ({
          ...r,
          approvedBudget: scaleVal(Number(r.approvedBudget) || 0),
          unitPrice: r.unitPrice ? scaleVal(Number(r.unitPrice)) : r.unitPrice,
        }))
      );
      setCostPlusRows((prev) =>
        prev.map((r) => ({ ...r, estimatedCeiling: scaleVal(Number(r.estimatedCeiling) || 0) }))
      );
      setBasePriceLists((prev) =>
        prev.map((pl) => ({
          ...pl,
          items: (pl.items || []).map((it) => ({
            ...it,
            price: scaleVal(Number(it.price) || 0),
            ...((it as any).unitPrice !== undefined
              ? { unitPrice: scaleVal(Number((it as any).unitPrice) || 0) }
              : {}),
          })),
        }))
      );
    } else {
      setBasics((prev) => ({ ...prev, currency: nextCurrency }));
    }
  };

  // Hydrate Wizard when opened in Edit/Manage mode (editingProject) or reset ALL fields empty for New Contract
  useEffect(() => {
    if (!isOpen) return;
    setCurrentStep(1);
    setActiveAdvancedDrawer('NONE');
    setStep1NavError(null);
    setStep1InvalidFields({});
    setShowEditContractTypePicker(false);
    setWarrantyFormError(null);
    setRevisionFormError(null);
    setExtendingWarrantyId(null);
    setExtendingWarrantyDate('');

    if (editingProject) {
      const mappedType: 'UNIT_PRICE' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS' =
        editingProject.contractType === 'CBS'
          ? 'CBS'
          : editingProject.contractType === 'LUMP_SUM'
          ? 'LUMP_SUM'
          : editingProject.contractType === 'COST_PLUS'
          ? 'COST_PLUS'
          : 'UNIT_PRICE';

      const resolvedOrgs = SystemAdminService.resolveProjectParticipatingOrgs(editingProject);
      const resolvedEmployerName = editingProject.employerName || resolvedOrgs.employerOrg?.name || '';
      const resolvedContractorName = editingProject.contractorName || resolvedOrgs.contractorOrg?.name || '';
      const resolvedConsultantName = editingProject.consultantName || resolvedOrgs.consultantOrg?.name || '';
      const resolvedEmployerOrgId = editingProject.employerOrgId || resolvedOrgs.employerOrg?.id || '';
      const resolvedContractorOrgId = editingProject.contractorOrgId || resolvedOrgs.contractorOrg?.id || '';
      const resolvedConsultantOrgId = editingProject.consultantOrgId || resolvedOrgs.consultantOrg?.id || '';

      setContractType(mappedType);
      setManualOrgEntry({
        employer: Boolean(resolvedEmployerName && !resolvedEmployerOrgId),
        contractor: Boolean(resolvedContractorName && !resolvedContractorOrgId),
        consultant: Boolean(resolvedConsultantName && !resolvedConsultantOrgId),
      });
      const hydratedCbsIsAdjustable = Boolean(
        editingProject.cbsTerms?.isAdjustable ||
          (editingProject.adjustmentPeriod && !editingProject.adjustmentPeriod.includes('فاقد تعدیل'))
      );
      setCbsMaxVariationCeilingPct(
        editingProject.cbsTerms?.maxVariationCeilingPercent !== undefined &&
          Number.isFinite(Number(editingProject.cbsTerms.maxVariationCeilingPercent))
          ? Number(editingProject.cbsTerms.maxVariationCeilingPercent)
          : 20
      );
      const hydratedCbsAdjType =
        editingProject.cbsTerms?.adjustmentIndexType ||
        (hydratedCbsIsAdjustable ? 'INDEX_BASED' : 'FIXED_NO_ADJUSTMENT');
      const hydratedCbsFormulaNotes = editingProject.cbsTerms?.adjustmentFormulaNotes || '';
      setCbsAdjustmentIndexType(hydratedCbsAdjType);
      setCbsAdjustmentFormulaNotes(hydratedCbsFormulaNotes);
      setCbsEngineeringInsurancePct(
        editingProject.cbsTerms?.engineeringInsurancePercent !== undefined
          ? editingProject.cbsTerms.engineeringInsurancePercent
          : ''
      );
      setCbsProcurementInsurancePct(
        editingProject.cbsTerms?.procurementInsurancePercent !== undefined
          ? editingProject.cbsTerms.procurementInsurancePercent
          : ''
      );
      setCbsConstructionInsurancePct(
        editingProject.cbsTerms?.constructionInsurancePercent !== undefined
          ? editingProject.cbsTerms.constructionInsurancePercent
          : ''
      );
      setCbsLiquidatedDamagesCapPct(
        editingProject.cbsTerms?.liquidatedDamagesCapPercent !== undefined
          ? editingProject.cbsTerms.liquidatedDamagesCapPercent
          : 10
      );
      setCbsHasForeignCurrency(Boolean(editingProject.cbsTerms?.hasForeignCurrencyPortion));
      setCbsForeignCurrencyCode(editingProject.cbsTerms?.foreignCurrencyCode || 'EUR');
      setCbsBaseExchangeRate(
        editingProject.cbsTerms?.baseExchangeRate !== undefined &&
          Number(editingProject.cbsTerms.baseExchangeRate) > 0
          ? editingProject.cbsTerms.baseExchangeRate
          : ''
      );
      const hydratedCbsForeignPortionPct =
        editingProject.cbsTerms?.foreignCurrencyPortionPercent !== undefined
          ? editingProject.cbsTerms.foreignCurrencyPortionPercent
          : '';
      const hydratedCbsAdjFixedCoeff =
        editingProject.cbsTerms?.adjustmentFixedCoeff !== undefined
          ? editingProject.cbsTerms.adjustmentFixedCoeff
          : '';
      const hydratedCbsAdjEngWeight =
        editingProject.cbsTerms?.adjustmentEngWeight !== undefined
          ? editingProject.cbsTerms.adjustmentEngWeight
          : '';
      const hydratedCbsAdjProcWeight =
        editingProject.cbsTerms?.adjustmentProcWeight !== undefined
          ? editingProject.cbsTerms.adjustmentProcWeight
          : '';
      const hydratedCbsAdjConstWeight =
        editingProject.cbsTerms?.adjustmentConstWeight !== undefined
          ? editingProject.cbsTerms.adjustmentConstWeight
          : '';
      setCbsForeignPortionPct(hydratedCbsForeignPortionPct);
      setCbsAdjFixedCoeff(hydratedCbsAdjFixedCoeff);
      setCbsAdjEngWeight(hydratedCbsAdjEngWeight);
      setCbsAdjProcWeight(hydratedCbsAdjProcWeight);
      setCbsAdjConstWeight(hydratedCbsAdjConstWeight);

      setBasics({
        title: editingProject.title || '',
        number: editingProject.contractNumber || '',
        employer: resolvedEmployerName,
        contractor: resolvedContractorName,
        consultant: resolvedConsultantName,
        employerOrgId: resolvedEmployerOrgId,
        contractorOrgId: resolvedContractorOrgId,
        consultantOrgId: resolvedConsultantOrgId,
        issueDate: editingProject.issueDate || '',
        siteDeliveryDate: editingProject.siteDeliveryDate || '',
        startDate: editingProject.startDate || '',
        endDate: editingProject.endDate || '',
        location: editingProject.location || '',
        currency: (editingProject.currency as any) || 'ریال',
        initialAmount: Number(editingProject.initialBudget || 0),
        advancePaymentPercent: editingProject.advancePaymentPercent ?? '',
        advancePaymentDeductionPercent:
          editingProject.advancePaymentDeductionPercent ??
          editingProject.advancePaymentPercent ??
          '',
        goodPerformanceRetentionPercent:
          editingProject.goodPerformanceRetentionPercent ?? '',
        insurancePercent: editingProject.insurancePercent ?? '',
        taxPercent: editingProject.taxPercent ?? '',
        isTaxExempt: Boolean(editingProject.isTaxExempt),
        includeVat: Boolean(editingProject.includeVat),
        vatPercent: editingProject.vatPercent ?? 10,
        materialsOnSitePercent: editingProject.materialsOnSitePercent ?? '',
        cbsIsAdjustable: hydratedCbsIsAdjustable,
        guaranteePeriodMonths: editingProject.guaranteePeriodMonths ?? '',
        status: editingProject.status || 'ACTIVE',
        projectType: editingProject.projectType || '',
        paymentTerms: editingProject.paymentTerms || '',
      });

      setWarranties(Array.isArray(editingProject.warranties) ? editingProject.warranties : []);
      setRevisions(Array.isArray(editingProject.revisions) ? editingProject.revisions : []);
      setAttachments(
        Array.isArray(editingProject.attachmentsList)
          ? editingProject.attachmentsList.map((a: any, idx: number) => ({
              id: a.id || `att_${idx}`,
              name: a.name || 'فایل پیوست',
              size: a.size || '1.0 MB',
              date: a.date || getTodayShamsi(),
              category: a.category || a.type || 'موافقت‌نامه و شرایط خصوصی',
              url: a.url,
            }))
          : []
      );
      setNotes(Array.isArray(editingProject.notesList) ? editingProject.notesList : []);
      const existingPls = Array.isArray(editingProject.priceLists) ? editingProject.priceLists : [];
      setBasePriceLists(existingPls);
      // دفترچه‌های فهرست‌بهای پایه منضم به پیمان به صورت پیش‌فرض مخفی (جمع‌شده) باشند
      setVisiblePriceListTableIds({});

      const hydratedCoeffs: { id: string; title: string; factor: number }[] =
        editingProject.coefficients?.generalCoefficients && editingProject.coefficients.generalCoefficients.length > 0
          ? editingProject.coefficients.generalCoefficients.map((gc, idx) => ({
              id: gc.id || `gc_${idx}`,
              title: (gc as any).title || gc.name || `ضریب ${idx + 1}`,
              factor: Number(gc.value || 1),
            }))
          : [];
      setCoefficients(hydratedCoeffs);

      const hydratedChapterCoeffs: ChapterSeasonCoefficientItem[] =
        editingProject.coefficients?.chapterCoefficients && editingProject.coefficients.chapterCoefficients.length > 0
          ? editingProject.coefficients.chapterCoefficients.map((cc: any, idx: number) => ({
              id: cc.id || `cc_${idx}`,
              chapterCode: cc.chapterCode || '',
              chapterTitle: cc.chapterTitle || cc.chapterCode || '',
              multiplier: Number(cc.multiplier || 1),
              description: cc.description || '',
            }))
          : [];
      setChapterCoefficients(hydratedChapterCoeffs);

      let hydratedCpFeeModel: '' | 'FLAT_PERCENT' | 'TIERED_BY_CATEGORY' | 'FIXED_FEE_PLUS_PERCENT' = 'FLAT_PERCENT';
      let hydratedMgmtFee: number | string = '';
      let hydratedMatFee: number | string = '';
      let hydratedLabFee: number | string = '';
      let hydratedMachFee: number | string = '';
      let hydratedFixedMonthly = 0;
      let hydratedRevolving = 0;
      let hydratedRevolvingReplenish: number | string = 70;
      let hydratedGmp = 0;
      let hydratedDeductionsOnFeeOnly = false;
      let hydratedReimbursablePolicy = '';
      let hydratedNonReimbursablePolicy = '';
      if (editingProject.costPlusTerms) {
        hydratedCpFeeModel =
          editingProject.costPlusTerms.feeModel === 'TIERED_BY_CATEGORY'
            ? 'TIERED_BY_CATEGORY'
            : editingProject.costPlusTerms.feeModel === 'FIXED_FEE_PLUS_PERCENT'
            ? 'FIXED_FEE_PLUS_PERCENT'
            : 'FLAT_PERCENT';
        hydratedMgmtFee = editingProject.costPlusTerms.baseManagementFeePercent ?? '';
        hydratedMatFee = editingProject.costPlusTerms.materialsFeePercent ?? '';
        hydratedLabFee = editingProject.costPlusTerms.laborSubcontractorFeePercent ?? '';
        hydratedMachFee = editingProject.costPlusTerms.machineryEquipmentFeePercent ?? '';
        hydratedFixedMonthly = Number(editingProject.costPlusTerms.fixedMonthlyFeeAmount ?? 0);
        hydratedRevolving = Number(editingProject.costPlusTerms.revolvingFundAmount ?? 0);
        hydratedRevolvingReplenish = editingProject.costPlusTerms.revolvingFundReplenishPercent ?? 70;
        hydratedGmp = Number(editingProject.costPlusTerms.gmpCeiling ?? 0);
        hydratedDeductionsOnFeeOnly = Boolean(editingProject.costPlusTerms.deductionsOnFeeOnly);
        hydratedReimbursablePolicy = editingProject.costPlusTerms.reimbursableCostsPolicy || '';
        hydratedNonReimbursablePolicy = editingProject.costPlusTerms.nonReimbursableCostsPolicy || '';
        setCostPlusFeeModel(hydratedCpFeeModel);
        setManagementFeePercent(hydratedMgmtFee);
        setMaterialsFeePercent(hydratedMatFee);
        setLaborFeePercent(hydratedLabFee);
        setMachineryFeePercent(hydratedMachFee);
        setFixedMonthlyFeeAmount(hydratedFixedMonthly);
        setRevolvingFundAmount(hydratedRevolving);
        setCostPlusRevolvingReplenishPct(hydratedRevolvingReplenish);
        setCostPlusGmpCeiling(hydratedGmp);
        setCostPlusDeductionsOnFeeOnly(hydratedDeductionsOnFeeOnly);
        setCostPlusReimbursablePolicy(hydratedReimbursablePolicy);
        setCostPlusNonReimbursablePolicy(hydratedNonReimbursablePolicy);
      } else {
        setCostPlusFeeModel('FLAT_PERCENT');
        setManagementFeePercent('');
        setMaterialsFeePercent('');
        setLaborFeePercent('');
        setMachineryFeePercent('');
        setFixedMonthlyFeeAmount(0);
        setRevolvingFundAmount(0);
        setCostPlusRevolvingReplenishPct(70);
        setCostPlusGmpCeiling(0);
        setCostPlusDeductionsOnFeeOnly(false);
        setCostPlusReimbursablePolicy('');
        setCostPlusNonReimbursablePolicy('');
      }

      // Hydrate Lump-Sum Terms & Adjustment Base Quarter
      const hydratedLumpSumAdjType = editingProject.lumpSumTerms?.adjustmentType || 'FIXED_NO_ADJUSTMENT';
      if (editingProject.lumpSumTerms) {
        setLumpSumValuationBasis(editingProject.lumpSumTerms.variationValuationBasis || 'BASE_PRICE_LIST');
        setLumpSumRefPriceList(editingProject.lumpSumTerms.variationReferencePriceList || '');
        setLumpSumVariationPlusMinusPct(Number(editingProject.lumpSumTerms.variationPlusMinusPercent ?? 0));
        setLumpSumVariationCoeff(editingProject.lumpSumTerms.variationCoefficient ?? 1);
        setLumpSumMaxVariationPct(Number(editingProject.lumpSumTerms.maxVariationCeilingPercent ?? 10));
        setLumpSumAdjustmentType(hydratedLumpSumAdjType);
        setLumpSumAdjustmentFormulaNotes(editingProject.lumpSumTerms.adjustmentFormulaNotes || '');
        setLumpSumAdjFixedCoeff(
          editingProject.lumpSumTerms.adjustmentFixedCoeff !== undefined
            ? editingProject.lumpSumTerms.adjustmentFixedCoeff
            : ''
        );
        setLumpSumAdjDefaultCoeff(
          editingProject.lumpSumTerms.adjustmentDefaultCoeff !== undefined
            ? editingProject.lumpSumTerms.adjustmentDefaultCoeff
            : ''
        );
        setLumpSumHasForeignCurrency(Boolean(editingProject.lumpSumTerms.hasForeignCurrencyPortion));
        setLumpSumForeignCurrencyCode(editingProject.lumpSumTerms.foreignCurrencyCode || 'EUR');
        setLumpSumForeignPortionPct(
          editingProject.lumpSumTerms.foreignCurrencyPortionPercent !== undefined
            ? editingProject.lumpSumTerms.foreignCurrencyPortionPercent
            : ''
        );
        setLumpSumBaseExchangeRate(
          editingProject.lumpSumTerms.baseExchangeRate !== undefined
            ? editingProject.lumpSumTerms.baseExchangeRate
            : ''
        );
        setLumpSumMilestonePolicy(editingProject.lumpSumTerms.milestonePaymentPolicy || '');
      } else {
        setLumpSumValuationBasis('BASE_PRICE_LIST');
        setLumpSumRefPriceList('');
        setLumpSumVariationPlusMinusPct(0);
        setLumpSumVariationCoeff(1);
        setLumpSumMaxVariationPct(10);
        setLumpSumAdjustmentType('FIXED_NO_ADJUSTMENT');
        setLumpSumAdjustmentFormulaNotes('');
        setLumpSumAdjFixedCoeff('');
        setLumpSumAdjDefaultCoeff('');
        setLumpSumHasForeignCurrency(false);
        setLumpSumForeignCurrencyCode('EUR');
        setLumpSumForeignPortionPct('');
        setLumpSumBaseExchangeRate('');
        setLumpSumMilestonePolicy('');
      }
      const hydratedAdjQuarter = editingProject.adjustmentBaseQuarter || '';
      const hydratedAdjYear = editingProject.adjustmentBaseYear || '';
      setAdjustmentBaseQuarter(hydratedAdjQuarter);
      setAdjustmentBaseYear(hydratedAdjYear);
      setBidSubmissionDate(editingProject.bidSubmissionDate || '');

      // Hydrate Unit-Price contractual terms
      if (editingProject.unitPriceTerms) {
        setUnitPriceBaseListPolicy(
          editingProject.unitPriceTerms.unbudgetedBasePriceListPolicy || 'REQUIRE_VARIATION_APPROVAL'
        );
        setUnitPriceApplyCoeffs(
          editingProject.unitPriceTerms.applyContractCoefficientsToUnbudgetedBaseItems !== false
        );
        setUnitPriceCustomCoeff(
          Number(editingProject.unitPriceTerms.customUnbudgetedBaseCoefficient ?? 1) || 1
        );
        setUnitPriceClauseRef(editingProject.unitPriceTerms.clauseReference || '');
        setUnitPriceBlockUnapprovedInStatements(
          editingProject.unitPriceTerms.blockUnapprovedNewPricesInStatements !== false
        );
        setUnitPriceApplyVatToMaterialsOnSite(
          editingProject.unitPriceTerms.applyVatToMaterialsOnSite !== false
        );
        setUnitPriceApplyStatutoryToMaterialsOnSite(
          editingProject.unitPriceTerms.applyStatutoryToMaterialsOnSite !== false
        );
      } else {
        setUnitPriceBaseListPolicy('REQUIRE_VARIATION_APPROVAL');
        setUnitPriceApplyCoeffs(true);
        setUnitPriceCustomCoeff(1);
        setUnitPriceClauseRef('');
        setUnitPriceBlockUnapprovedInStatements(true);
        setUnitPriceApplyVatToMaterialsOnSite(true);
        setUnitPriceApplyStatutoryToMaterialsOnSite(true);
      }

      // Detect existing Technical Office financial history to guard baseline estimate overwrites
      const targetPid = String(editingProject.id).trim();
      let hasHistory = false;
      try {
        const stmts = JSON.parse(localStorage.getItem('hamyar_statements') || '[]');
        const mins = JSON.parse(localStorage.getItem('hamyar_minutes') || '[]');
        const cbsStmts = JSON.parse(localStorage.getItem('hamyar_cbs_statements') || '[]');
        const checkArr = (arr: any) => Array.isArray(arr) && arr.some((x: any) => String(x?.projectId || '').trim() === targetPid);
        hasHistory = checkArr(stmts) || checkArr(mins) || checkArr(cbsStmts);
      } catch {}
      setHasFinancialExecutionHistory(hasHistory);
      setUnlockEstimateEdit(!hasHistory);
      setMspImportFeedback(null);

      let matchingContract: CbsContract | undefined;
      try {
        const rawContracts = JSON.parse(localStorage.getItem('hamyar_cbs_contracts') || '[]');
        if (Array.isArray(rawContracts)) {
          matchingContract =
            rawContracts.find((c: any) => String(c.projectId).trim() === targetPid && (c.status === 'ACTIVE' || c.status === 'APPROVED')) ||
            rawContracts.find((c: any) => String(c.projectId).trim() === targetPid);
        }
      } catch {}

      const normalizeRawMapItem = (m: any, i: number): CbsMappingItem => {
        const cbsCode = String(m.cbsCode || m.wbsCode || m.code || `WBS-1.${i + 1}`).trim();
        const desc = String(m.description || m.wbsName || m.title || '').trim();
        const bStart = String(m.baselineStartDate || m.baselineStart || '').trim();
        const bEnd = String(m.baselineEndDate || m.baselineFinish || '').trim();
        const dur =
          m.activityType === 'MILESTONE' || Number(m.durationDays) === 0
            ? 0
            : Number(m.durationDays || (bStart && bEnd ? Math.max(1, shamsiDiffDays(bStart, bEnd)) : 30));
        return {
          ...m,
          cbsCode,
          wbsCode: String(m.wbsCode || cbsCode),
          description: desc,
          unit: m.unit || 'مقطوع',
          quantity: Number(m.quantity ?? 1) || 1,
          unitPrice: Number(m.unitPrice ?? 0),
          allocatedAmount: Number(m.allocatedAmount ?? m.budgetedCost ?? 0),
          weightPercent: Number(m.weightPercent ?? 0),
          financialWeightPercent: Number(m.financialWeightPercent ?? m.weightPercent ?? 0),
          baselineStartDate: bStart,
          baselineEndDate: bEnd,
          durationDays: dur,
          predecessorCodes: m.predecessorCodes || '',
          linkedContractCode: m.linkedContractCode || (Array.isArray(m.mappedBoqCodes) && m.mappedBoqCodes[0]) || cbsCode,
        };
      };

      const rawProjectMapping =
        Array.isArray(editingProject.wbsScheduleMapping) && editingProject.wbsScheduleMapping.length > 0
          ? editingProject.wbsScheduleMapping
          : Array.isArray(editingProject.cbsMapping) && editingProject.cbsMapping.length > 0
          ? editingProject.cbsMapping
          : Array.isArray(matchingContract?.cbsMapping) && matchingContract!.cbsMapping!.length > 0
          ? matchingContract!.cbsMapping!
          : [];

      let existingMapping: CbsMappingItem[] = rawProjectMapping.map(normalizeRawMapItem);

      // Load Step 2 BOQ / Estimate items separately so customized Step 3 WBS does not erase Step 2 financial rows
      let storedEstItems: any[] = Array.isArray(editingProject.boqEstimateItems)
        ? editingProject.boqEstimateItems.filter((e: any) => !(e as any).isArchived)
        : [];
      if (storedEstItems.length === 0) {
        try {
          const rawEst = JSON.parse(localStorage.getItem('hamyar_estimates') || '[]');
          if (Array.isArray(rawEst)) {
            storedEstItems = rawEst.filter((e: any) => String(e.projectId).trim() === targetPid && !e.isArchived);
          }
        } catch {}
      }

      if (existingMapping.length === 0) {
        if (mappedType === 'CBS' || mappedType === 'LUMP_SUM' || mappedType === 'COST_PLUS') {
          try {
            const rawNodes = JSON.parse(localStorage.getItem('hamyar_cbs_nodes') || '[]');
            const projNodes = Array.isArray(rawNodes)
              ? rawNodes.filter((n: any) => String(n.projectId).trim() === targetPid && !n.isArchived)
              : [];
            if (projNodes.length > 0) {
              const parentIds = new Set(projNodes.map((n: any) => n.parentId).filter(Boolean));
              const leafNodes = projNodes.filter((n: any) => !parentIds.has(n.id));
              const sourceNodes = leafNodes.length > 0 ? leafNodes : projNodes;
              existingMapping = sourceNodes.map((n: any) => ({
                cbsCode: String(n.code || ''),
                description: String(n.title || n.description || ''),
                unit: String(n.unit || 'بسته کاری'),
                quantity: Number(n.quantity || 1) || 1,
                unitPrice: Number(n.unitPrice || 0),
                allocatedAmount: Number(n.budget || n.totalPrice || 0),
                weightPercent: Number(n.weightPercent || 0),
                financialWeightPercent: Number(n.weightPercent || 0),
                baselineStartDate: editingProject.startDate || '',
                baselineEndDate: editingProject.endDate || '',
                durationDays: 180,
                costCategory: n.costCategory,
                milestoneCondition: n.milestoneCondition,
              }));
            }
          } catch {}
        }
        if (existingMapping.length === 0 && storedEstItems.length > 0) {
          existingMapping = storedEstItems.map((e: any) => ({
            cbsCode: String(e.code || e.itemCode || ''),
            description: String(e.description || ''),
            discipline: e.discipline || 'CIVIL',
            disciplineTitle: e.disciplineTitle || 'ابنیه',
            unit: String(e.unit || 'مترمکعب'),
            quantity: Number(e.quantity || 1) || 1,
            unitPrice: Number(e.unitPrice || 0),
            allocatedAmount: Number(e.total || (Number(e.quantity || 1) * Number(e.unitPrice || 0)) || 0),
            weightPercent: Number(e.weightPercent || 0),
            financialWeightPercent: Number(e.weightPercent || 0),
            baselineStartDate: editingProject.startDate || '',
            baselineEndDate: editingProject.endDate || '',
            durationDays: 180,
            itemType: e.itemType || 'NORMAL',
          }));
        }
      }

      let hydratedUnitRows: UnitPriceEstimateRow[] = [];
      let hydratedCbsRows: CbsEstimateRow[] = [];
      let hydratedLumpSumRows: LumpSumMilestoneRow[] = [];
      let hydratedCostPlusRows: CostPlusSectionRow[] = [];

      if (mappedType === 'UNIT_PRICE') {
        const unitSource = storedEstItems.length > 0 ? storedEstItems : existingMapping;
        hydratedUnitRows = unitSource.map((m: any, i: number) => ({
          id: m.id || `up_${targetPid}_${i + 1}`,
          discipline: m.discipline || '',
          chapter: m.disciplineTitle || '',
          rowCode: m.code || m.itemCode || m.cbsCode || '',
          description: m.description || '',
          unit: m.unit || '',
          quantity: Number(m.quantity ?? 0),
          unitPrice: Number(m.unitPrice ?? m.allocatedAmount ?? 0),
          itemType: m.itemType || 'NORMAL',
          independentCoefficient: m.independentCoefficient ? Number(m.independentCoefficient) : undefined,
          priceListId: m.priceListId || undefined,
        }));
        setUnitPriceRows(hydratedUnitRows);
        setCbsRows([]);
        setLumpSumRows([]);
        setCostPlusRows([]);
      } else if (mappedType === 'CBS') {
        // Hydrate Step 2 Financial CBS independently from Step 3 Schedule WBS:
        // Prefer editingProject.cbsMapping -> matchingContract.cbsMapping -> hamyar_cbs_nodes -> existingMapping
        let rawFinancialCbs: any[] =
          Array.isArray(editingProject.cbsMapping) && editingProject.cbsMapping.length > 0
            ? editingProject.cbsMapping.map(normalizeRawMapItem)
            : Array.isArray(matchingContract?.cbsMapping) && matchingContract!.cbsMapping!.length > 0
              ? matchingContract!.cbsMapping!.map(normalizeRawMapItem)
              : [];

        if (rawFinancialCbs.length === 0) {
          try {
            const rawNodes = JSON.parse(localStorage.getItem('hamyar_cbs_nodes') || '[]');
            const projNodes = Array.isArray(rawNodes)
              ? rawNodes.filter((n: any) => String(n.projectId).trim() === targetPid && !n.isArchived)
              : [];
            if (projNodes.length > 0) {
              rawFinancialCbs = projNodes.map((n: any) => ({
                id: n.id,
                cbsCode: String(n.code || ''),
                wbsCode: String(n.code || ''),
                description: String(n.title || n.description || ''),
                unit: String(n.unit || 'بسته کاری'),
                quantity: Number(n.quantity || 1) || 1,
                unitPrice: Number(n.unitPrice || 0),
                allocatedAmount: Number(n.budget || n.totalPrice || 0),
                weightPercent: Number(n.weightPercent || 0),
                financialWeightPercent: Number(n.weightPercent || 0),
                costCategory: n.costCategory,
              }));
            }
          } catch {}
        }

        const cbsHydrationSource = rawFinancialCbs.length > 0 ? rawFinancialCbs : existingMapping;
        hydratedCbsRows = cbsHydrationSource.map((m: any, i: number) => {
          const qty = Number(m.quantity || 1) || 1;
          const budget = Number(m.allocatedAmount || 0);
          const uPrice = Number(m.unitPrice || (qty > 0 ? Math.round(budget / qty) : budget));
          return {
            id: (m as any).id || `cbs_${targetPid}_${i + 1}`,
            wbsCode: m.wbsCode || m.cbsCode || `CBS-${i + 1}`,
            cbsCode: m.cbsCode || m.linkedContractCode || '',
            workPackageTitle: m.description || '',
            costType: (m.costCategory as CbsCostCategory) || 'اجرا و نصب (C)',
            unit: m.unit || 'بسته کاری',
            quantity: qty,
            unitPrice: uPrice,
            approvedBudget: budget,
          };
        });
        setCbsRows(hydratedCbsRows);
        setUnitPriceRows([]);
        setLumpSumRows([]);
        setCostPlusRows([]);
      } else if (mappedType === 'LUMP_SUM') {
        let rawFinancialLs: any[] =
          Array.isArray(editingProject.cbsMapping) && editingProject.cbsMapping.length > 0
            ? editingProject.cbsMapping.map(normalizeRawMapItem)
            : Array.isArray(matchingContract?.cbsMapping) && matchingContract!.cbsMapping!.length > 0
              ? matchingContract!.cbsMapping!.map(normalizeRawMapItem)
              : [];
        if (rawFinancialLs.length === 0) {
          try {
            const rawNodes = JSON.parse(localStorage.getItem('hamyar_cbs_nodes') || '[]');
            const projNodes = Array.isArray(rawNodes)
              ? rawNodes.filter((n: any) => String(n.projectId).trim() === targetPid && !n.isArchived)
              : [];
            if (projNodes.length > 0) {
              rawFinancialLs = projNodes.map((n: any) => ({
                id: n.id,
                cbsCode: String(n.code || ''),
                wbsCode: String(n.wbsCode || ''),
                targetDate: n.targetDate || '',
                description: String(n.title || n.description || ''),
                weightPercent: Number(n.weightPercent || 0),
                financialWeightPercent: Number(n.weightPercent || 0),
                milestoneCondition: n.milestoneCondition || '',
              }));
            }
          } catch {}
        }
        const lsSource = rawFinancialLs.length > 0 ? rawFinancialLs : existingMapping;
        hydratedLumpSumRows = lsSource.map((m: any, i: number) => ({
          id: (m as any).id || `ls_${targetPid}_${i + 1}`,
          milestoneCode: m.cbsCode || m.linkedContractCode || `M-${String(i + 1).padStart(2, '0')}`,
          wbsCode: m.wbsCode || '',
          targetDate: m.targetDate || m.baselineEndDate || '',
          description: m.description || '',
          weightPercent: Number(m.financialWeightPercent ?? m.weightPercent ?? 0),
          paymentCondition: m.milestoneCondition || '',
        }));
        setLumpSumRows(hydratedLumpSumRows);
        setUnitPriceRows([]);
        setCbsRows([]);
        setCostPlusRows([]);
      } else if (mappedType === 'COST_PLUS') {
        let rawFinancialCp: any[] =
          Array.isArray(editingProject.cbsMapping) && editingProject.cbsMapping.length > 0
            ? editingProject.cbsMapping.map(normalizeRawMapItem)
            : Array.isArray(matchingContract?.cbsMapping) && matchingContract!.cbsMapping!.length > 0
              ? matchingContract!.cbsMapping!.map(normalizeRawMapItem)
              : [];
        if (rawFinancialCp.length === 0) {
          try {
            const rawNodes = JSON.parse(localStorage.getItem('hamyar_cbs_nodes') || '[]');
            const projNodes = Array.isArray(rawNodes)
              ? rawNodes.filter((n: any) => String(n.projectId).trim() === targetPid && !n.isArchived)
              : [];
            if (projNodes.length > 0) {
              rawFinancialCp = projNodes.map((n: any) => ({
                id: n.id,
                cbsCode: String(n.code || ''),
                description: String(n.title || n.description || ''),
                costCategory: n.costCategory || 'نیروی انسانی و پیمانکاران جزء',
                allocatedAmount: Number(n.budget || n.totalPrice || 0),
                directCostAmount: n.directCostAmount,
                estimatedCeiling: n.directCostAmount ?? n.estimatedCeiling,
                costPlusBudgetMode: n.costPlusBudgetMode,
                costPlusFeePercent: n.costPlusFeePercent,
                isFeeExempt: Boolean(n.isFeeExempt),
              }));
            }
          } catch {}
        }
        const cpSource = rawFinancialCp.length > 0 ? rawFinancialCp : existingMapping;
        const resolveHydratedCpFeePct = (m: any): number => {
          if (m.isFeeExempt) return 0;
          if (m.costPlusFeePercent !== undefined && Number.isFinite(Number(m.costPlusFeePercent))) {
            return Number(m.costPlusFeePercent);
          }
          if (hydratedCpFeeModel === 'TIERED_BY_CATEGORY') {
            const cat = String(m.costCategory || '');
            if (cat.includes('ماشین') || cat.includes('تجهیز کارگاه')) return Number(hydratedMachFee || 0);
            if (cat.includes('مصالح') || cat.includes('تجهیزات')) return Number(hydratedMatFee || 0);
            return Number(hydratedLabFee || 0);
          }
          return Number(hydratedMgmtFee || 0);
        };
        hydratedCostPlusRows = cpSource.map((m: any, i: number) => {
          const rowFeePct = resolveHydratedCpFeePct(m);
          const resolvedCeiling =
            m.directCostAmount !== undefined && Number.isFinite(Number(m.directCostAmount))
              ? Number(m.directCostAmount)
              : m.estimatedCeiling !== undefined && Number.isFinite(Number(m.estimatedCeiling))
                ? Number(m.estimatedCeiling)
                : m.costPlusBudgetMode === 'DIRECT_COST'
                  ? Number(m.allocatedAmount || 0)
                  : rowFeePct > 0 && Number(m.allocatedAmount || 0) > 0
                    ? Math.round(Number(m.allocatedAmount) / (1 + rowFeePct / 100))
                    : Number(m.allocatedAmount || 0);
          return {
            id: (m as any).id || `cp_${targetPid}_${i + 1}`,
            sectionCode: m.cbsCode || m.linkedContractCode || `SEC-${String(i + 1).padStart(2, '0')}`,
            sectionTitle: m.description || '',
            costCategory: (m.costCategory as any) || 'نیروی انسانی و پیمانکاران جزء',
            estimatedCeiling: resolvedCeiling,
            isFeeExempt: Boolean(m.isFeeExempt),
          };
        });
        setCostPlusRows(hydratedCostPlusRows);
        setUnitPriceRows([]);
        setCbsRows([]);
        setLumpSumRows([]);
      } else {
        setUnitPriceRows([]);
        setCbsRows([]);
        setLumpSumRows([]);
        setCostPlusRows([]);
      }

      // Hydrate Step 3 Schedule Rows preserving stable IDs & MSP/Primavera CPM attributes
      let planningActsForProj: any[] = [];
      try {
        const rawActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
        if (Array.isArray(rawActs)) {
          planningActsForProj = rawActs.filter((a: any) => String(a.projectId).trim() === targetPid);
        }
      } catch {}

      const planningIdByCode = new Map<string, string>();
      planningActsForProj.forEach((pa: any) => {
        const k = toEnglishDigits(String(pa.code || pa.activityId || '')).trim().toLowerCase();
        if (k && pa.id) planningIdByCode.set(k, pa.id);
      });

      const contractScheduleActs = Array.isArray(matchingContract?.scheduleActivities)
        ? matchingContract!.scheduleActivities
        : [];

      const hasExplicitScheduleInMapping = existingMapping.some(
        (m) => Boolean(m.activityId || m.wbsCode || m.linkedContractCode || m.baselineStartDate)
      );

      let hydratedScheduleRows: ScheduleActivityRow[] = [];
      if (existingMapping.length > 0 && (hasExplicitScheduleInMapping || contractScheduleActs.length === 0)) {
        hydratedScheduleRows = existingMapping.map((m, i) => {
          const sDate = m.baselineStartDate || '';
          const eDate = m.baselineEndDate || '';
          const calcDur =
            m.activityType === 'MILESTONE' || m.durationDays === 0
              ? 0
              : sDate && eDate
              ? Math.max(1, shamsiDiffDays(sDate, eDate))
              : Number(m.durationDays || 30);
          const codeKey = toEnglishDigits(String(m.wbsCode || m.cbsCode || '')).trim().toLowerCase();
          const linkedMulti =
            Array.isArray(m.mappedBoqCodes) && m.mappedBoqCodes.length > 0
              ? m.mappedBoqCodes.join(', ')
              : m.linkedContractCode || m.cbsCode || '';
          return {
            id: (m as any).id || planningIdByCode.get(codeKey) || `act_${targetPid}_${i + 1}`,
            activityId: m.activityId || `A${1010 + i * 10}`,
            wbsCode: m.wbsCode || m.cbsCode || `WBS-1.${i + 1}`,
            originalCbsCode: m.cbsCode || undefined,
            name: m.description || '',
            activityType: (m.activityType || (m.durationDays === 0 ? 'MILESTONE' : 'NORMAL')) as 'NORMAL' | 'MILESTONE',
            durationDays: calcDur,
            startDate: sDate,
            endDate: eDate,
            predecessors: m.predecessorCodes || '',
            weightFactor: Number(m.weightPercent || 0),
            linkedContractCode: linkedMulti,
            mappedBoqCodes: m.mappedBoqCodes,
            actualProgress: Number(m.actualProgress || 0),
            constraintType: m.constraintType,
            constraintDate: m.constraintDate,
            manHours: m.manHours,
            isSummary: m.isSummary,
            earlyStartDate: m.earlyStartDate,
            earlyFinishDate: m.earlyFinishDate,
            lateStartDate: m.lateStartDate,
            lateFinishDate: m.lateFinishDate,
            totalFloatDays: m.totalFloatDays,
            freeFloatDays: m.freeFloatDays,
            isCriticalPath: m.isCriticalPath,
          };
        });
      } else if (contractScheduleActs.length > 0) {
        hydratedScheduleRows = contractScheduleActs.map((sa: any, i: number) => {
          const codeKey = toEnglishDigits(String(sa.wbsCode || sa.activityId || '')).trim().toLowerCase();
          return {
            id: sa.id || planningIdByCode.get(codeKey) || `act_${targetPid}_${i + 1}`,
            activityId: sa.activityId || `A${1010 + i * 10}`,
            wbsCode: sa.wbsCode || `WBS-1.${i + 1}`,
            name: sa.name || '',
            activityType: (sa.activityType || (sa.durationDays === 0 ? 'MILESTONE' : 'NORMAL')) as 'NORMAL' | 'MILESTONE',
            durationDays: Number(sa.durationDays ?? 30),
            startDate: sa.startDate || '',
            endDate: sa.endDate || '',
            predecessors: sa.predecessors || '',
            weightFactor: Number(sa.weightFactor || 0),
            linkedContractCode:
              Array.isArray(sa.mappedBoqCodes) && sa.mappedBoqCodes.length > 0
                ? sa.mappedBoqCodes.join(', ')
                : sa.linkedContractCode || '',
            mappedBoqCodes: sa.mappedBoqCodes,
            actualProgress: Number(sa.actualProgress || 0),
            constraintType: sa.constraintType,
            constraintDate: sa.constraintDate,
            manHours: sa.manHours,
            isSummary: sa.isSummary,
          };
        });
      } else if (planningActsForProj.length > 0) {
        hydratedScheduleRows = planningActsForProj.map((pa: any, i: number) => ({
          id: pa.id || `act_${targetPid}_${i + 1}`,
          activityId: pa.activityId || `A${1010 + i * 10}`,
          wbsCode: pa.code || `WBS-1.${i + 1}`,
          name: pa.title || '',
          activityType: (pa.activityType || (pa.durationDays === 0 ? 'MILESTONE' : 'NORMAL')) as 'NORMAL' | 'MILESTONE',
          durationDays: Number(pa.durationDays ?? 30),
          startDate: pa.baselineStartDate || '',
          endDate: pa.baselineEndDate || '',
          predecessors: pa.predecessorCodes || '',
          weightFactor: Number(pa.weightPercent || 0),
          linkedContractCode:
            Array.isArray(pa.mappedBoqCodes) && pa.mappedBoqCodes.length > 0
              ? pa.mappedBoqCodes.join(', ')
              : pa.cbsNodeId || pa.code || '',
          mappedBoqCodes: pa.mappedBoqCodes,
          actualProgress: Number(pa.actualProgress || 0),
          constraintType: pa.constraintType,
          constraintDate: pa.constraintDate,
          manHours: pa.manHours,
          isSummary: pa.isSummaryTask,
          earlyStartDate: pa.earlyStartDate,
          earlyFinishDate: pa.earlyFinishDate,
          lateStartDate: pa.lateStartDate,
          lateFinishDate: pa.lateFinishDate,
          totalFloatDays: pa.totalFloatDays,
          freeFloatDays: pa.freeFloatDays,
          isCriticalPath: pa.isCriticalPath,
        }));
      }
      setScheduleRows(hydratedScheduleRows);

      const savedCal = editingProject.calendarConfig || matchingContract?.calendarConfig;
      const hydratedWorkingDays =
        Array.isArray(savedCal?.workingDays) && savedCal!.workingDays.length > 0
          ? savedCal!.workingDays
          : ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'];
      const hydratedDailyWorkHours = savedCal?.dailyWorkHours || 8;
      const hydratedUseIranianHolidays = savedCal?.useIranianHolidays !== false;
      setWorkingDays(hydratedWorkingDays);
      setDailyWorkHours(hydratedDailyWorkHours);
      setUseIranianHolidays(hydratedUseIranianHolidays);

      // Capture immutable baseline snapshot of hydrated wizard data so saving without edits
      // never introduces phantom mutations in derived fields (calendar, adjustmentPeriod, WBS, BOQ, budget).
      const activeStep2Payload =
        mappedType === 'UNIT_PRICE'
          ? hydratedUnitRows
          : mappedType === 'CBS'
            ? hydratedCbsRows
            : mappedType === 'LUMP_SUM'
              ? hydratedLumpSumRows
              : hydratedCostPlusRows;

      initialHydratedSnapshotRef.current = {
        projectId: targetPid,
        contractType: mappedType,
        initialAmount: Number(editingProject.initialBudget || 0),
        calendarKey: JSON.stringify({
          workingDays: hydratedWorkingDays,
          dailyWorkHours: Number(hydratedDailyWorkHours) || 8,
          useIranianHolidays: hydratedUseIranianHolidays,
        }),
        adjustmentKey: JSON.stringify({
          contractType: mappedType,
          quarter: hydratedAdjQuarter,
          year: hydratedAdjYear,
          cbsIsAdjustable: hydratedCbsIsAdjustable,
          cbsAdjustmentIndexType: hydratedCbsAdjType,
          cbsAdjustmentFormulaNotes: hydratedCbsFormulaNotes,
          cbsAdjFixedCoeff: hydratedCbsAdjFixedCoeff,
          cbsAdjEngWeight: hydratedCbsAdjEngWeight,
          cbsAdjProcWeight: hydratedCbsAdjProcWeight,
          cbsAdjConstWeight: hydratedCbsAdjConstWeight,
          cbsForeignPortionPct: hydratedCbsForeignPortionPct,
          lumpSumAdjustmentType: hydratedLumpSumAdjType,
        }),
        step2Key: JSON.stringify(activeStep2Payload),
        coeffsKey: JSON.stringify({
          general: hydratedCoeffs,
          chapter: hydratedChapterCoeffs,
        }),
        costPlusMetaKey: JSON.stringify({
          feeModel: hydratedCpFeeModel,
          mgmt: hydratedMgmtFee,
          mat: hydratedMatFee,
          lab: hydratedLabFee,
          mach: hydratedMachFee,
          fixedMonthly: hydratedFixedMonthly,
          revolving: hydratedRevolving,
          revolvingReplenish: hydratedRevolvingReplenish,
          gmp: hydratedGmp,
          deductionsOnFeeOnly: hydratedDeductionsOnFeeOnly,
          reimbursablePolicy: hydratedReimbursablePolicy,
          nonReimbursablePolicy: hydratedNonReimbursablePolicy,
        }),
        scheduleKey: JSON.stringify(hydratedScheduleRows),
      };
    } else {
      initialHydratedSnapshotRef.current = null;
      const activeUser = currentUser || SystemAdminService.getCurrentUser();
      const creatorEmployerOrg = activeUser?.orgId
        ? employerOrgs.find(o => o.id === activeUser.orgId)
        : undefined;
      setContractType('');
      setBasics({
        title: '',
        number: '',
        employer: creatorEmployerOrg?.name || '',
        contractor: '',
        consultant: '',
        employerOrgId: creatorEmployerOrg?.id || '',
        contractorOrgId: '',
        consultantOrgId: '',
        issueDate: '',
        siteDeliveryDate: '',
        startDate: '',
        endDate: '',
        location: '',
        currency: 'ریال',
        initialAmount: 0,
        advancePaymentPercent: '',
        advancePaymentDeductionPercent: '',
        goodPerformanceRetentionPercent: '',
        insurancePercent: '',
        taxPercent: '',
        isTaxExempt: false,
        includeVat: true,
        vatPercent: 10,
        materialsOnSitePercent: '',
        cbsIsAdjustable: false,
        guaranteePeriodMonths: '',
        status: '',
        projectType: '',
        paymentTerms: '',
      });
      setWarranties([]);
      setNewWarranty({
        type: '',
        issuerBank: '',
        referenceNumber: '',
        amount: 0,
        issueDate: '',
        expiryDate: '',
        status: 'ACTIVE',
        description: '',
      });
      setRevisions([]);
      setNewRevision({
        version: '',
        type: '',
        changesDescription: '',
        amountDifference: 0,
        durationDifference: '',
        date: '',
      });
      setAttachments([]);
      setAttachmentCategory('');
      setNotes([]);
      setNewNoteText('');
      setCoefficients([]);
      setNewCoeffTitle('');
      setNewCoeffFactor('');
      setChapterCoefficients([]);
      setNewChapterCode('');
      setNewChapterTitle('');
      setNewChapterMultiplier('');
      setNewChapterDesc('');
      setBasePriceLists([]);
      setVisiblePriceListTableIds({});
      setNewPlTitle('');
      setNewPlYear('');
      setCostPlusFeeModel('');
      setManagementFeePercent('');
      setMaterialsFeePercent('');
      setLaborFeePercent('');
      setMachineryFeePercent('');
      setFixedMonthlyFeeAmount(0);
      setRevolvingFundAmount(0);
      setCostPlusRevolvingReplenishPct(70);
      setCostPlusGmpCeiling(0);
      setCostPlusDeductionsOnFeeOnly(false);
      setCostPlusReimbursablePolicy('');
      setCostPlusNonReimbursablePolicy('');
      setAdjustmentBaseQuarter('');
      setAdjustmentBaseYear('');
      setBidSubmissionDate('');
      setLumpSumValuationBasis('BASE_PRICE_LIST');
      setLumpSumRefPriceList('');
      setLumpSumVariationPlusMinusPct(0);
      setLumpSumVariationCoeff(1);
      setLumpSumMaxVariationPct(10);
      setLumpSumAdjustmentType('FIXED_NO_ADJUSTMENT');
      setLumpSumMilestonePolicy('');
      setCbsMaxVariationCeilingPct(20);
      setCbsAdjustmentIndexType('INDEX_BASED');
      setCbsAdjustmentFormulaNotes('');
      setCbsEngineeringInsurancePct('');
      setCbsProcurementInsurancePct('');
      setCbsConstructionInsurancePct('');
      setCbsLiquidatedDamagesCapPct(10);
      setCbsHasForeignCurrency(false);
      setCbsForeignCurrencyCode('EUR');
      setCbsBaseExchangeRate('');
      setUnitPriceBaseListPolicy('REQUIRE_VARIATION_APPROVAL');
      setUnitPriceApplyCoeffs(true);
      setUnitPriceCustomCoeff(1);
      setUnitPriceClauseRef('');
      setUnitPriceBlockUnapprovedInStatements(true);
      setUnitPriceApplyVatToMaterialsOnSite(true);
      setUnitPriceApplyStatutoryToMaterialsOnSite(true);
      setHasFinancialExecutionHistory(false);
      setUnlockEstimateEdit(true);
      setMspImportFeedback(null);
      setUnitPriceRows([]);
      setCbsRows([]);
      setLumpSumRows([]);
      setCostPlusRows([]);
      setWorkingDays(['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU']);
      setDailyWorkHours(8);
      setUseIranianHolidays(true);
      setScheduleRows([]);
      setManualOrgEntry({ employer: false, contractor: false, consultant: false });
    }
    setActiveStep2Drawer(null);
    setStep2SearchQuery('');
    setStep2TypeFilter('ALL');
    setLastAutoSavedTime(null);

    // Check for an existing auto-saved draft (< 7 days old) before enabling auto-save writes
    draftReadyForAutoSaveRef.current = false;
    try {
      const rawDraft = localStorage.getItem(draftStorageKey);
      if (rawDraft) {
        const parsed = JSON.parse(rawDraft);
        const maxAgeMs = 7 * 24 * 60 * 60 * 1000;
        if (parsed && parsed.savedAt && Date.now() - Number(parsed.savedAt) < maxAgeMs && parsed.payload) {
          setRecoverableDraft(parsed);
        } else {
          localStorage.removeItem(draftStorageKey);
          setRecoverableDraft(null);
          draftReadyForAutoSaveRef.current = true;
        }
      } else {
        setRecoverableDraft(null);
        draftReadyForAutoSaveRef.current = true;
      }
    } catch {
      setRecoverableDraft(null);
      draftReadyForAutoSaveRef.current = true;
    }
  }, [isOpen, editingProject, draftStorageKey]);

  const handleRestoreDraft = () => {
    if (!recoverableDraft?.payload) return;
    const d = recoverableDraft.payload;
    const isContractTypeMutable =
      !editingProject ||
      ((editingProject.approvalStatus === 'PENDING_APPROVAL' || editingProject.approvalStatus === 'REJECTED') &&
        !hasFinancialExecutionHistory);
    if (d.contractType !== undefined && isContractTypeMutable) setContractType(d.contractType);
    if (d.basics) setBasics((prev) => ({ ...prev, ...d.basics }));
    if (Array.isArray(d.warranties)) setWarranties(d.warranties);
    if (Array.isArray(d.revisions)) setRevisions(d.revisions);
    if (Array.isArray(d.notes)) setNotes(d.notes);
    if (Array.isArray(d.coefficients)) setCoefficients(d.coefficients);
    if (Array.isArray(d.chapterCoefficients)) setChapterCoefficients(d.chapterCoefficients);
    if (d.costPlusFeeModel !== undefined) setCostPlusFeeModel(d.costPlusFeeModel);
    if (d.managementFeePercent !== undefined) setManagementFeePercent(d.managementFeePercent);
    if (d.materialsFeePercent !== undefined) setMaterialsFeePercent(d.materialsFeePercent);
    if (d.laborFeePercent !== undefined) setLaborFeePercent(d.laborFeePercent);
    if (d.machineryFeePercent !== undefined) setMachineryFeePercent(d.machineryFeePercent);
    if (d.fixedMonthlyFeeAmount !== undefined) setFixedMonthlyFeeAmount(Number(d.fixedMonthlyFeeAmount) || 0);
    if (d.revolvingFundAmount !== undefined) setRevolvingFundAmount(Number(d.revolvingFundAmount) || 0);
    if (d.costPlusRevolvingReplenishPct !== undefined) setCostPlusRevolvingReplenishPct(d.costPlusRevolvingReplenishPct);
    if (d.costPlusGmpCeiling !== undefined) setCostPlusGmpCeiling(Number(d.costPlusGmpCeiling) || 0);
    if (typeof d.costPlusDeductionsOnFeeOnly === 'boolean') setCostPlusDeductionsOnFeeOnly(d.costPlusDeductionsOnFeeOnly);
    if (d.costPlusReimbursablePolicy !== undefined) setCostPlusReimbursablePolicy(d.costPlusReimbursablePolicy);
    if (d.costPlusNonReimbursablePolicy !== undefined) setCostPlusNonReimbursablePolicy(d.costPlusNonReimbursablePolicy);
    if (d.adjustmentBaseQuarter !== undefined) setAdjustmentBaseQuarter(d.adjustmentBaseQuarter);
    if (d.adjustmentBaseYear !== undefined) setAdjustmentBaseYear(d.adjustmentBaseYear);
    if (d.bidSubmissionDate !== undefined) setBidSubmissionDate(d.bidSubmissionDate);
    if (d.lumpSumValuationBasis) setLumpSumValuationBasis(d.lumpSumValuationBasis);
    if (d.lumpSumRefPriceList !== undefined) setLumpSumRefPriceList(d.lumpSumRefPriceList);
    if (d.lumpSumVariationPlusMinusPct !== undefined) setLumpSumVariationPlusMinusPct(Number(d.lumpSumVariationPlusMinusPct) || 0);
    if (d.lumpSumVariationCoeff !== undefined) setLumpSumVariationCoeff(d.lumpSumVariationCoeff);
    if (d.lumpSumMaxVariationPct !== undefined) setLumpSumMaxVariationPct(Number(d.lumpSumMaxVariationPct) || 10);
    if (d.lumpSumAdjustmentType) setLumpSumAdjustmentType(d.lumpSumAdjustmentType);
    if (d.lumpSumMilestonePolicy !== undefined) setLumpSumMilestonePolicy(d.lumpSumMilestonePolicy);
    if (Array.isArray(d.basePriceLists)) setBasePriceLists(d.basePriceLists);
    if (Array.isArray(d.attachments)) setAttachments(d.attachments);
    if (d.unitPriceBaseListPolicy) setUnitPriceBaseListPolicy(d.unitPriceBaseListPolicy);
    if (typeof d.unitPriceApplyCoeffs === 'boolean') setUnitPriceApplyCoeffs(d.unitPriceApplyCoeffs);
    if (d.unitPriceCustomCoeff !== undefined) setUnitPriceCustomCoeff(Number(d.unitPriceCustomCoeff) || 1);
    if (d.unitPriceClauseRef !== undefined) setUnitPriceClauseRef(d.unitPriceClauseRef);
    if (typeof d.unitPriceBlockUnapprovedInStatements === 'boolean') {
      setUnitPriceBlockUnapprovedInStatements(d.unitPriceBlockUnapprovedInStatements);
    }
    if (typeof d.unitPriceApplyVatToMaterialsOnSite === 'boolean') {
      setUnitPriceApplyVatToMaterialsOnSite(d.unitPriceApplyVatToMaterialsOnSite);
    }
    if (typeof d.unitPriceApplyStatutoryToMaterialsOnSite === 'boolean') {
      setUnitPriceApplyStatutoryToMaterialsOnSite(d.unitPriceApplyStatutoryToMaterialsOnSite);
    }
    if (Array.isArray(d.unitPriceRows)) setUnitPriceRows(d.unitPriceRows);
    if (Array.isArray(d.cbsRows)) setCbsRows(d.cbsRows);
    if (Array.isArray(d.lumpSumRows)) setLumpSumRows(d.lumpSumRows);
    if (Array.isArray(d.costPlusRows)) setCostPlusRows(d.costPlusRows);
    if (Array.isArray(d.scheduleRows)) setScheduleRows(d.scheduleRows);
    if (Array.isArray(d.workingDays) && d.workingDays.length > 0) setWorkingDays(d.workingDays);
    if (d.dailyWorkHours !== undefined) setDailyWorkHours(d.dailyWorkHours);
    if (typeof d.useIranianHolidays === 'boolean') setUseIranianHolidays(d.useIranianHolidays);
    if (recoverableDraft.step) setCurrentStep(recoverableDraft.step);
    setRecoverableDraft(null);
    draftReadyForAutoSaveRef.current = true;
    setLastAutoSavedTime(recoverableDraft.savedTimeLabel);
  };

  const handleDiscardDraft = () => {
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {}
    setRecoverableDraft(null);
    draftReadyForAutoSaveRef.current = true;
  };

  // Debounced auto-save draft (900ms) so browser reloads or accidental closes never lose wizard progress
  useEffect(() => {
    if (!isOpen || !draftReadyForAutoSaveRef.current || recoverableDraft) return;
    const hasMeaningfulInput = Boolean(
      contractType ||
        basics.title.trim() ||
        basics.number.trim() ||
        Number(basics.initialAmount || 0) > 0 ||
        unitPriceRows.length > 0 ||
        cbsRows.length > 0 ||
        lumpSumRows.length > 0 ||
        costPlusRows.length > 0 ||
        scheduleRows.length > 0 ||
        warranties.length > 0 ||
        revisions.length > 0
    );
    if (!hasMeaningfulInput) return;

    const timer = window.setTimeout(() => {
      try {
        const now = new Date();
        const savedTimeLabel = now.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
        const draftPayload = {
          savedAt: Date.now(),
          savedTimeLabel,
          contractTitle: basics.title || editingProject?.title || 'پیش‌نویس بدون عنوان',
          contractNumber: basics.number || editingProject?.contractNumber || '',
          step: currentStep,
          payload: {
            contractType,
            basics,
            warranties,
            revisions,
            notes,
            coefficients,
            chapterCoefficients,
            costPlusFeeModel,
            managementFeePercent,
            materialsFeePercent,
            laborFeePercent,
            machineryFeePercent,
            fixedMonthlyFeeAmount,
            revolvingFundAmount,
            costPlusRevolvingReplenishPct,
            costPlusGmpCeiling,
            costPlusDeductionsOnFeeOnly,
            costPlusReimbursablePolicy,
            costPlusNonReimbursablePolicy,
            adjustmentBaseQuarter,
            adjustmentBaseYear,
            bidSubmissionDate,
            lumpSumValuationBasis,
            lumpSumRefPriceList,
            lumpSumVariationPlusMinusPct,
            lumpSumVariationCoeff,
            lumpSumMaxVariationPct,
            lumpSumAdjustmentType,
            lumpSumMilestonePolicy,
            basePriceLists,
            attachments: attachments.map((a) => ({
              ...a,
              url: a.url && a.url.length <= 150_000 ? a.url : undefined,
            })),
            unitPriceBaseListPolicy,
            unitPriceApplyCoeffs,
            unitPriceCustomCoeff,
            unitPriceClauseRef,
            unitPriceBlockUnapprovedInStatements,
            unitPriceApplyVatToMaterialsOnSite,
            unitPriceApplyStatutoryToMaterialsOnSite,
            unitPriceRows,
            cbsRows,
            lumpSumRows,
            costPlusRows,
            scheduleRows,
            workingDays,
            dailyWorkHours,
            useIranianHolidays,
          },
        };
        localStorage.setItem(draftStorageKey, JSON.stringify(draftPayload));
        setLastAutoSavedTime(savedTimeLabel);
      } catch {}
    }, 900);

    return () => window.clearTimeout(timer);
  }, [
    isOpen,
    recoverableDraft,
    draftStorageKey,
    editingProject?.title,
    editingProject?.contractNumber,
    currentStep,
    contractType,
    basics,
    warranties,
    revisions,
    notes,
    coefficients,
    chapterCoefficients,
    costPlusFeeModel,
    managementFeePercent,
    materialsFeePercent,
    laborFeePercent,
    machineryFeePercent,
    fixedMonthlyFeeAmount,
    revolvingFundAmount,
    costPlusRevolvingReplenishPct,
    costPlusGmpCeiling,
    costPlusDeductionsOnFeeOnly,
    costPlusReimbursablePolicy,
    costPlusNonReimbursablePolicy,
    adjustmentBaseQuarter,
    adjustmentBaseYear,
    bidSubmissionDate,
    lumpSumVariationCoeff,
    lumpSumMilestonePolicy,
    lumpSumValuationBasis,
    lumpSumRefPriceList,
    lumpSumVariationPlusMinusPct,
    lumpSumMaxVariationPct,
    lumpSumAdjustmentType,
    basePriceLists,
    attachments,
    unitPriceBaseListPolicy,
    unitPriceApplyCoeffs,
    unitPriceCustomCoeff,
    unitPriceClauseRef,
    unitPriceBlockUnapprovedInStatements,
    unitPriceApplyVatToMaterialsOnSite,
    unitPriceApplyStatutoryToMaterialsOnSite,
    unitPriceRows,
    cbsRows,
    lumpSumRows,
    costPlusRows,
    scheduleRows,
    workingDays,
    dailyWorkHours,
    useIranianHolidays,
  ]);

  useEffect(() => {
    setActiveStep2Drawer(null);
    setStep2SearchQuery('');
    setStep2TypeFilter('ALL');
  }, [contractType]);

  // Article 29 (±25% Legal Ceiling & 10% Clause C New-Price Works) Live Calculation
  // Note: Price Adjustments (تعدیل) are legally excluded from the Article 29 ±25% ceiling under Nashriyeh 4311.
  const article29Metrics = useMemo(() => {
    const initAmt = Number(basics.initialAmount) || 0;
    const approvedRevs = revisions.filter((r) => isRevisionApproved(r));
    const totalDelta = approvedRevs.reduce((s, r) => s + (Number(r.amountDifference) || 0), 0);
    const art29Revs = approvedRevs.filter((r) => r.type !== 'PRICE_ADJUSTMENT');
    const adjustmentDelta = approvedRevs
      .filter((r) => r.type === 'PRICE_ADJUSTMENT')
      .reduce((s, r) => s + (Number(r.amountDifference) || 0), 0);
    const art29NetDelta = art29Revs.reduce((s, r) => s + (Number(r.amountDifference) || 0), 0);
    const positiveDelta = art29Revs
      .filter((r) => Number(r.amountDifference) > 0)
      .reduce((s, r) => s + Number(r.amountDifference), 0);
    const negativeDelta = art29Revs
      .filter((r) => Number(r.amountDifference) < 0)
      .reduce((s, r) => s + Math.abs(Number(r.amountDifference)), 0);
    const newWorkDelta = approvedRevs
      .filter((r) => r.type === 'SCOPE_CHANGE')
      .reduce((s, r) => s + Math.max(0, Number(r.amountDifference) || 0), 0);
    const totalExtDays = approvedRevs.reduce((s, r) => s + (Number(r.durationDifference) || 0), 0);
    const currentCeiling = initAmt + totalDelta;
    const article29Ceiling = initAmt + art29NetDelta;
    const positivePct = initAmt > 0 ? Number(((positiveDelta / initAmt) * 100).toFixed(1)) : 0;
    const negativePct = initAmt > 0 ? Number(((negativeDelta / initAmt) * 100).toFixed(1)) : 0;
    const newWorkPct = initAmt > 0 ? Number(((newWorkDelta / initAmt) * 100).toFixed(1)) : 0;
    const maxLegalCeiling = Math.round(initAmt * 1.25);
    const isPositiveOver25 = positivePct > 25;
    const isNegativeOver25 = negativePct > 25;
    const isNewWorkOver10 = newWorkPct > 10;
    const isOver25 = isPositiveOver25 || isNegativeOver25;
    const currentEndDate =
      totalExtDays !== 0 && basics.endDate ? addDaysToShamsiDate(basics.endDate, totalExtDays) : basics.endDate;
    return {
      initAmt,
      totalDelta,
      art29NetDelta,
      adjustmentDelta,
      positiveDelta,
      negativeDelta,
      positivePct,
      negativePct,
      newWorkDelta,
      newWorkPct,
      isNewWorkOver10,
      isPositiveOver25,
      isNegativeOver25,
      totalExtDays,
      currentEndDate,
      article29Ceiling,
      currentCeiling,
      maxLegalCeiling,
      isOver25,
    };
  }, [basics.initialAmount, basics.endDate, revisions]);

  // Warranties Expiry Alert Summary (Expired or Expiring within 30 days)
  const warrantyExpirySummary = useMemo(() => {
    const today = getTodayShamsi();
    let expiredCount = 0;
    let expiringSoonCount = 0;
    warranties.forEach((w) => {
      if (w.status === 'RELEASED' || !w.expiryDate) return;
      const daysLeft = shamsiDiffDays(today, w.expiryDate);
      if (daysLeft < 0) expiredCount += 1;
      else if (daysLeft <= 30) expiringSoonCount += 1;
    });
    return { expiredCount, expiringSoonCount };
  }, [warranties]);

  // Step 1 Chronological Milestone Soft Warning (non-blocking)
  const step1DateWarning = useMemo(() => {
    if (basics.issueDate && basics.siteDeliveryDate && shamsiDiffDays(basics.issueDate, basics.siteDeliveryDate) < 0) {
      return 'تاریخ تحویل کارگاه از تاریخ ابلاغ قرارداد جلوتر است؛ لطفاً ترتیب تاریخی نقاط عطف را بررسی کنید.';
    }
    if (basics.issueDate && basics.startDate && shamsiDiffDays(basics.issueDate, basics.startDate) < 0) {
      return 'تاریخ شروع پیمان قبل از تاریخ ابلاغ قرارداد ثبت شده است.';
    }
    return null;
  }, [basics.issueDate, basics.siteDeliveryDate, basics.startDate]);

  // Step 1 Validation Guard (used by both Top Stepper and Footer Next button)
  const validateStep1BeforeLeaving = (): boolean => {
    const invalid: Record<string, boolean> = {};
    const missingLabels: string[] = [];

    if (!contractType) {
      invalid.contractType = true;
      missingLabels.push('نوع قرارداد');
    }
    if (!basics.title.trim()) {
      invalid.title = true;
      missingLabels.push('عنوان قرارداد');
    }
    if (!basics.number.trim()) {
      invalid.number = true;
      missingLabels.push('شماره قرارداد');
    }
    if (!basics.employer.trim()) {
      invalid.employer = true;
      missingLabels.push('کارفرما');
    }
    if (!basics.contractor.trim()) {
      invalid.contractor = true;
      missingLabels.push('پیمانکار');
    }
    if (!basics.startDate) {
      invalid.startDate = true;
      missingLabels.push('تاریخ شروع');
    }
    if (!basics.endDate) {
      invalid.endDate = true;
      missingLabels.push('تاریخ پایان');
    }

    const datesInverted = Boolean(
      basics.startDate && basics.endDate && shamsiDiffDays(basics.startDate, basics.endDate) < 0
    );
    if (datesInverted) {
      invalid.endDate = true;
    }

    setStep1InvalidFields(invalid);

    if (missingLabels.length > 0) {
      setStep1NavError(`لطفاً فیلدهای الزامی گام ۱ را تکمیل نمایید: ${missingLabels.join('، ')}`);
      return false;
    }
    if (datesInverted) {
      setStep1NavError('تاریخ پایان پیمان نمی‌تواند قبل از تاریخ شروع پیمان باشد.');
      return false;
    }

    setStep1NavError(null);
    return true;
  };

  // Suggested legal warranty amount per Nashriyeh 4311 / Tender regulations
  const getSuggestedWarrantyAmount = (wType: string): number => {
    const base = Number(basics.initialAmount) || 0;
    if (base <= 0) return 0;
    if (wType === 'PERFORMANCE_BOND') return Math.round(base * 0.05);
    if (wType === 'ADVANCE_PAYMENT') {
      const pct = basics.advancePaymentPercent !== '' ? Number(basics.advancePaymentPercent) : 20;
      return Math.round((base * (Number.isNaN(pct) ? 20 : pct)) / 100);
    }
    if (wType === 'RETAINAGE') {
      const pct = basics.goodPerformanceRetentionPercent !== '' ? Number(basics.goodPerformanceRetentionPercent) : 10;
      return Math.round((base * (Number.isNaN(pct) ? 10 : pct)) / 100);
    }
    if (wType === 'BID_BOND') return Math.round(base * 0.05);
    if (wType === 'INSURANCE_CAR') return Math.round(base);
    return 0;
  };

  // Step 1 Attachment File Reader (stores DataURL for files <= 2MB so users can download/open them)
  const handleStep1AttachmentUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;
    const readFileAsDataUrl = (file: File): Promise<string | undefined> =>
      new Promise((resolve) => {
        if (file.size > MAX_PREVIEW_BYTES) {
          resolve(undefined);
          return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
        reader.onerror = () => resolve(undefined);
        reader.readAsDataURL(file);
      });

    const added = await Promise.all(
      Array.from(files).map(async (f, i) => {
        const dataUrl = await readFileAsDataUrl(f);
        return {
          id: `att_${Date.now()}_${i}`,
          name: f.name,
          size: `${(f.size / (1024 * 1024)).toFixed(2)} MB`,
          date: getTodayShamsi(),
          category: attachmentCategory || 'موافقت‌نامه و شرایط خصوصی',
          url: dataUrl,
          tooLargeForPreview: f.size > MAX_PREVIEW_BYTES,
        };
      })
    );
    setAttachments((prev) => [...prev, ...added]);
  };

  // Total Combined General Coefficient for Unit Price
  const totalUnitPriceCoefficient = useMemo(() => {
    return coefficients.reduce((acc, c) => acc * (Number(c.factor) || 1), 1);
  }, [coefficients]);

  // Extract 2-digit chapter code from rowCode (e.g. "010101" -> "01", "020202" -> "02", "10101" -> "01")
  const extractChapterCodeFromRowCode = (rawCode?: string): string => {
    if (!rawCode) return '';
    const digitsOnly = toEnglishDigits(String(rawCode)).replace(/[^0-9]/g, '');
    if (!digitsOnly) return '';
    if (digitsOnly.length === 5) {
      return digitsOnly.padStart(6, '0').slice(0, 2);
    }
    if (digitsOnly.length >= 2) {
      return digitsOnly.slice(0, 2);
    }
    return digitsOnly.padStart(2, '0');
  };

  const normalizeChapterCodeInput = (rawChapter?: string): string => {
    if (!rawChapter) return '';
    const digitsOnly = toEnglishDigits(String(rawChapter)).replace(/[^0-9]/g, '');
    if (!digitsOnly) return '';
    return digitsOnly.length === 1 ? digitsOnly.padStart(2, '0') : digitsOnly.slice(0, 2);
  };

  // Helper to get matching Chapter/Seasonal Coefficient for a Unit-Price row based on first 2 digits of rowCode
  const getRowChapterMultiplier = (row: UnitPriceEstimateRow): number => {
    if (chapterCoefficients.length === 0) return 1;
    const rowChCode = extractChapterCodeFromRowCode(row.rowCode);
    if (!rowChCode) return 1;
    const matched = chapterCoefficients.find((cc) => {
      const codeNorm = normalizeChapterCodeInput(cc.chapterCode);
      const titleNorm = normalizeChapterCodeInput(cc.chapterTitle);
      return codeNorm === rowChCode || titleNorm === rowChCode;
    });
    return matched ? Number(matched.multiplier) || 1 : 1;
  };

  // Helper: Unified Fehrest-Baha formula (matches financialCalculationEngine & TechnicalOffice)
  // - NORMAL: base * generalCoefficients * chapterMultiplier
  // - STARRED / INVOICE: base * (independentCoefficient || 1) [no general or chapter coefficients]
  const getUnitPriceRowTotal = (row: UnitPriceEstimateRow): number => {
    const base = (Number(row.quantity) || 0) * (Number(row.unitPrice) || 0);
    if (row.itemType === 'INVOICE' || row.itemType === 'STARRED') {
      const indCoef = Number(row.independentCoefficient);
      const effMult = Number.isFinite(indCoef) && indCoef > 0 ? indCoef : 1;
      return Math.round(base * effMult);
    }
    const chapMult = getRowChapterMultiplier(row);
    return Math.round(base * totalUnitPriceCoefficient * chapMult);
  };

  // Helper to get effective fee % for a Cost-Plus row (respecting isFeeExempt & FIXED_FEE_PLUS_PERCENT)
  const getCostPlusRowFeePct = (row: CostPlusSectionRow): number => {
    if (row.isFeeExempt) return 0;
    if (costPlusFeeModel === 'FLAT_PERCENT' || costPlusFeeModel === 'FIXED_FEE_PLUS_PERCENT') {
      return Math.max(0, Number(managementFeePercent) || 0);
    }
    if (costPlusFeeModel === 'TIERED_BY_CATEGORY') {
      if (row.costCategory === 'مصالح و تجهیزات') return Math.max(0, Number(materialsFeePercent) || 0);
      if (row.costCategory === 'ماشین‌آلات و تجهیز کارگاه') return Math.max(0, Number(machineryFeePercent) || 0);
      return Math.max(0, Number(laborFeePercent) || 0);
    }
    return Math.max(0, Number(managementFeePercent) || 0);
  };

  // Approximate contract duration in months for FIXED_FEE_PLUS_PERCENT Cost-Plus fee calculation
  const costPlusContractMonths = useMemo(() => {
    const diff = basics.startDate && basics.endDate ? shamsiDiffDays(basics.startDate, basics.endDate) : 365;
    const safeDays = Number.isFinite(diff) && diff > 0 ? diff : 365;
    return Math.max(1, Math.round(safeDays / 30));
  }, [basics.startDate, basics.endDate]);

  const costPlusFixedMonthlyFeeTotal = useMemo(() => {
    if (contractType !== 'COST_PLUS' || costPlusFeeModel !== 'FIXED_FEE_PLUS_PERCENT') return 0;
    const monthly = Math.max(0, Number(fixedMonthlyFeeAmount) || 0);
    return Math.round(monthly * costPlusContractMonths);
  }, [contractType, costPlusFeeModel, fixedMonthlyFeeAmount, costPlusContractMonths]);

  // Hierarchy rollup for CBS rows to prevent double-counting parent rows alongside children
  const cbsHierarchyRollup = useMemo(
    () =>
      rollupHierarchyAmounts(
        cbsRows.map((r) => ({ ...r, cbsCode: r.cbsCode || r.wbsCode })),
        (r) => Number(r.approvedBudget) || 0
      ),
    [cbsRows]
  );

  // Calculated Estimate Totals per Contract Type
  const estimateSummary = useMemo(() => {
    if (contractType === 'UNIT_PRICE') {
      const baseSum = unitPriceRows.reduce((s, r) => s + (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0), 0);
      const totalWithCoeffs = unitPriceRows.reduce((s, r) => s + getUnitPriceRowTotal(r), 0);
      return { baseSum, finalTotal: totalWithCoeffs, rowCount: unitPriceRows.length, totalWeight: 100 };
    }
    if (contractType === 'CBS') {
      const totalBudget = cbsHierarchyRollup.leafTotal;
      return {
        baseSum: totalBudget,
        finalTotal: totalBudget,
        rowCount: cbsRows.length,
        totalWeight: cbsRows.length > 0 && totalBudget > 0 ? 100 : 0,
      };
    }
    if (contractType === 'LUMP_SUM') {
      const totalWeight = lumpSumRows.reduce((s, r) => s + (Number(r.weightPercent) || 0), 0);
      const finalTotal = Math.round(((Number(basics.initialAmount) || 0) * totalWeight) / 100);
      return { baseSum: finalTotal, finalTotal, rowCount: lumpSumRows.length, totalWeight: Number(totalWeight.toFixed(2)) };
    }
    if (contractType === 'COST_PLUS') {
      const baseCeilingSum = costPlusRows.reduce((s, r) => s + Math.max(0, Number(r.estimatedCeiling) || 0), 0);
      const variableTotal = costPlusRows.reduce((s, r) => {
        const feePct = getCostPlusRowFeePct(r);
        return s + Math.round(Math.max(0, Number(r.estimatedCeiling) || 0) * (1 + feePct / 100));
      }, 0);
      const finalTotal = variableTotal + costPlusFixedMonthlyFeeTotal;
      return { baseSum: baseCeilingSum, finalTotal, rowCount: costPlusRows.length, totalWeight: 100 };
    }
    return { baseSum: 0, finalTotal: 0, rowCount: 0, totalWeight: 0 };
  }, [
    contractType,
    unitPriceRows,
    totalUnitPriceCoefficient,
    chapterCoefficients,
    cbsRows,
    cbsHierarchyRollup,
    lumpSumRows,
    basics.initialAmount,
    costPlusRows,
    managementFeePercent,
    costPlusFeeModel,
    materialsFeePercent,
    laborFeePercent,
    machineryFeePercent,
    costPlusFixedMonthlyFeeTotal,
  ]);

  const handleAddEstimateRow = () => {
    setStep2SearchQuery('');
    setStep2TypeFilter('ALL');
    if (contractType === 'UNIT_PRICE') {
      setUnitPriceRows((prev) => [
        ...prev,
        {
          id: `up_${Date.now()}`,
          discipline: '',
          chapter: '',
          rowCode: '',
          description: '',
          unit: '',
          quantity: 0,
          unitPrice: 0,
          itemType: 'NORMAL',
        },
      ]);
    } else if (contractType === 'CBS') {
      setCbsRows((prev) => [
        ...prev,
        {
          id: `cbs_${Date.now()}`,
          wbsCode: '',
          cbsCode: '',
          workPackageTitle: '',
          costType: '' as any,
          unit: 'بسته کاری',
          quantity: 1,
          unitPrice: 0,
          approvedBudget: 0,
        },
      ]);
    } else if (contractType === 'LUMP_SUM') {
      setLumpSumRows((prev) => [
        ...prev,
        {
          id: `ls_${Date.now()}`,
          milestoneCode: '',
          description: '',
          weightPercent: 0,
          paymentCondition: '',
        },
      ]);
    } else {
      setCostPlusRows((prev) => [
        ...prev,
        {
          id: `cp_${Date.now()}`,
          sectionCode: '',
          sectionTitle: '',
          costCategory: '' as any,
          estimatedCeiling: 0,
        },
      ]);
    }
  };

  const normalizedStep2Query = toEnglishDigits(step2SearchQuery).trim().toLowerCase();

  const filteredUnitPriceRows = useMemo(() => {
    return unitPriceRows.filter((row) => {
      const effectiveType = row.itemType || 'NORMAL';
      if (step2TypeFilter !== 'ALL' && effectiveType !== step2TypeFilter) return false;
      if (!normalizedStep2Query) return true;
      const hay = toEnglishDigits(`${row.rowCode} ${row.description} ${row.discipline} ${row.unit}`).toLowerCase();
      return hay.includes(normalizedStep2Query);
    });
  }, [unitPriceRows, step2TypeFilter, normalizedStep2Query]);

  const cbsSummaryRowIds = useMemo(() => {
    const ids: string[] = [];
    cbsRows.forEach((row, idx) => {
      const h = cbsHierarchyRollup.hierarchy[idx];
      if (h && !h.isLeaf && h.childIndices.length > 0) {
        ids.push(row.id);
      }
    });
    return ids;
  }, [cbsRows, cbsHierarchyRollup]);

  const cbsLeafCount = useMemo(
    () => cbsRows.filter((_, idx) => cbsHierarchyRollup.hierarchy[idx]?.isLeaf ?? true).length,
    [cbsRows, cbsHierarchyRollup]
  );

  const toggleCbsRowCollapse = (rowId: string) => {
    setCollapsedCbsRowIds((prev) => ({ ...prev, [rowId]: !prev[rowId] }));
  };

  const expandAllCbsRows = () => setCollapsedCbsRowIds({});

  const collapseAllCbsRows = () => {
    const next: Record<string, boolean> = {};
    cbsSummaryRowIds.forEach((id) => {
      next[id] = true;
    });
    setCollapsedCbsRowIds(next);
  };

  const handleAddCbsChildRow = (parentRow: CbsEstimateRow, parentIdx: number) => {
    const rawParentCode = toEnglishDigits(
      String(parentRow.cbsCode || parentRow.wbsCode || `${parentIdx + 1}`)
    ).trim();
    const baseCode = rawParentCode || `${parentIdx + 1}`;
    const usesZeroPad = /(?:^|\.)0\d+$/.test(baseCode);

    // Find next sequential child suffix under this parent
    const prefixWithDot = `${baseCode}.`;
    let maxChildNum = 0;
    cbsRows.forEach((r, idx) => {
      const code = toEnglishDigits(String(r.cbsCode || '')).trim();
      const isDirectHierarchyChild = cbsHierarchyRollup.hierarchy[idx]?.parentIndex === parentIdx;
      if (code.startsWith(prefixWithDot)) {
        const rest = code.slice(prefixWithDot.length);
        if (!rest.includes('.')) {
          const parsed = parseInt(rest, 10);
          if (Number.isFinite(parsed) && parsed > maxChildNum) maxChildNum = parsed;
        }
      } else if (isDirectHierarchyChild) {
        const lastSeg = code.split(/[.\-/_]+/).pop() || '';
        const parsed = parseInt(lastSeg, 10);
        if (Number.isFinite(parsed) && parsed > maxChildNum) maxChildNum = parsed;
      }
    });

    const nextSeq = maxChildNum + 1;
    const formattedSeq = usesZeroPad ? String(nextSeq).padStart(2, '0') : String(nextSeq);
    const nextCbsCode = `${baseCode}.${formattedSeq}`;
    const nextWbsCode = parentRow.wbsCode
      ? `${toEnglishDigits(parentRow.wbsCode).trim()}.${formattedSeq}`
      : `WBS-${nextCbsCode}`;

    // Find last descendant index so the new child inserts directly at the end of parent's subtree
    const collectSubtreeMaxIdx = (idx: number): number => {
      let maxIdx = idx;
      const children = cbsHierarchyRollup.hierarchy[idx]?.childIndices || [];
      children.forEach((cIdx) => {
        maxIdx = Math.max(maxIdx, collectSubtreeMaxIdx(cIdx));
      });
      return maxIdx;
    };
    const insertAfterIdx = collectSubtreeMaxIdx(parentIdx);

    const newChild: CbsEstimateRow = {
      id: `cbs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      wbsCode: nextWbsCode,
      cbsCode: nextCbsCode,
      workPackageTitle: '',
      costType: parentRow.costType || '',
      unit: 'بسته',
      quantity: 1,
      unitPrice: 0,
      approvedBudget: 0,
    };

    setCbsRows((prev) => [
      ...prev.slice(0, insertAfterIdx + 1),
      newChild,
      ...prev.slice(insertAfterIdx + 1),
    ]);
    setCollapsedCbsRowIds((prev) => {
      if (!prev[parentRow.id]) return prev;
      const next = { ...prev };
      delete next[parentRow.id];
      return next;
    });
  };

  const filteredCbsEntries = useMemo(() => {
    const hasActiveFilter = step2TypeFilter !== 'ALL' || Boolean(normalizedStep2Query);
    const isHiddenByCollapsedAncestor = (idx: number): boolean => {
      if (hasActiveFilter) return false;
      let cursor = cbsHierarchyRollup.hierarchy[idx]?.parentIndex ?? -1;
      let guard = 0;
      while (cursor >= 0 && guard < 16) {
        const ancestorRow = cbsRows[cursor];
        if (ancestorRow && collapsedCbsRowIds[ancestorRow.id]) return true;
        cursor = cbsHierarchyRollup.hierarchy[cursor]?.parentIndex ?? -1;
        guard += 1;
      }
      return false;
    };

    return cbsRows
      .map((row, origIdx) => ({ row, origIdx }))
      .filter(({ row, origIdx }) => {
        if (isHiddenByCollapsedAncestor(origIdx)) return false;
        if (step2TypeFilter !== 'ALL' && row.costType !== step2TypeFilter) return false;
        if (!normalizedStep2Query) return true;
        const hay = toEnglishDigits(`${row.wbsCode} ${row.cbsCode} ${row.workPackageTitle} ${row.costType}`).toLowerCase();
        return hay.includes(normalizedStep2Query);
      });
  }, [cbsRows, cbsHierarchyRollup, collapsedCbsRowIds, step2TypeFilter, normalizedStep2Query]);

  const filteredLumpSumRows = useMemo(() => {
    return lumpSumRows.filter((row) => {
      if (!normalizedStep2Query) return true;
      const hay = toEnglishDigits(`${row.milestoneCode} ${row.description} ${row.paymentCondition}`).toLowerCase();
      return hay.includes(normalizedStep2Query);
    });
  }, [lumpSumRows, normalizedStep2Query]);

  const filteredCostPlusRows = useMemo(() => {
    return costPlusRows.filter((row) => {
      if (step2TypeFilter === 'EXEMPT' && !row.isFeeExempt) return false;
      if (step2TypeFilter !== 'ALL' && step2TypeFilter !== 'EXEMPT' && row.costCategory !== step2TypeFilter) return false;
      if (!normalizedStep2Query) return true;
      const hay = toEnglishDigits(`${row.sectionCode} ${row.sectionTitle} ${row.costCategory || ''}`).toLowerCase();
      return hay.includes(normalizedStep2Query);
    });
  }, [costPlusRows, step2TypeFilter, normalizedStep2Query]);

  const step2Reconciliation = useMemo(() => {
    const step1Amt = Number(basics.initialAmount) || 0;
    const estAmt = Number(estimateSummary.finalTotal) || 0;
    const diff = estAmt - step1Amt;
    const diffPct = step1Amt > 0 ? Math.abs(diff / step1Amt) * 100 : estAmt > 0 ? 100 : 0;
    const isExactMatch = (step1Amt === 0 && estAmt === 0) || (step1Amt > 0 && Math.abs(diff) < 1);
    const isMatched =
      contractType === 'CBS'
        ? isExactMatch
        : (step1Amt === 0 && estAmt === 0) || (step1Amt > 0 && diffPct <= 1);
    return { step1Amt, estAmt, diff, diffPct, isMatched, isExactMatch };
  }, [basics.initialAmount, estimateSummary.finalTotal, contractType]);

  const toggleStep2Drawer = (
    drawer: 'COEFFS' | 'CHAPTERS' | 'ADJUSTMENT' | 'PRICELIST' | 'COST_PLUS_FEE' | 'LUMP_SUM_TERMS'
  ) => {
    setActiveStep2Drawer((prev) => (prev === drawer ? null : drawer));
  };

  // Step 2 Available Contract Codes for quick linking in Step 3
  const step2LinkableCodes = useMemo(() => {
    if (contractType === 'UNIT_PRICE') {
      return unitPriceRows
        .filter((r) => r.rowCode)
        .map((r) => ({ code: r.rowCode, label: `${r.rowCode} — ${r.description?.slice(0, 40) || ''}` }));
    }
    if (contractType === 'CBS') {
      return cbsRows
        .filter((r, idx) => (r.cbsCode || r.wbsCode) && (cbsHierarchyRollup.hierarchy[idx]?.isLeaf ?? true))
        .map((r) => ({ code: r.cbsCode || r.wbsCode, label: `${r.cbsCode || r.wbsCode} — ${r.workPackageTitle?.slice(0, 40) || ''}` }));
    }
    if (contractType === 'LUMP_SUM') {
      return lumpSumRows
        .filter((r) => r.milestoneCode)
        .map((r) => ({ code: r.milestoneCode, label: `${r.milestoneCode} — ${r.description?.slice(0, 40) || ''}` }));
    }
    if (contractType === 'COST_PLUS') {
      return costPlusRows
        .filter((r) => r.sectionCode)
        .map((r) => ({ code: r.sectionCode, label: `${r.sectionCode} — ${r.sectionTitle?.slice(0, 40) || ''}` }));
    }
    return [];
  }, [contractType, unitPriceRows, cbsRows, cbsHierarchyRollup, lumpSumRows, costPlusRows]);

  // Working-day Calendar Options shared by Step 3 edits, Live CPM, and Save
  const scheduleCalendarOptions = useMemo<CalendarScheduleOptions>(() => {
    const dayMap: Record<string, string> = {
      SAT: 'Sat',
      SUN: 'Sun',
      MON: 'Mon',
      TUE: 'Tue',
      WED: 'Wed',
      THU: 'Thu',
      FRI: 'Fri',
    };
    const mappedDays = (workingDays.length > 0 ? workingDays : ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'])
      .map((d) => dayMap[d.toUpperCase()] || d)
      .filter(Boolean);
    return {
      workingDays: mappedDays,
      dailyWorkHours: Number(dailyWorkHours) || 8,
      useIranianHolidays,
    };
  }, [workingDays, dailyWorkHours, useIranianHolidays]);

  // Schedule Hierarchy, Cycle Detection & Leaf-Only Total Weight
  const scheduleHierarchy = useMemo(
    () => analyzeScheduleHierarchy(scheduleRows.map((r) => ({ cbsCode: r.wbsCode || r.activityId }))),
    [scheduleRows]
  );

  const scheduleCycles = useMemo(
    () =>
      detectScheduleCycles(
        scheduleRows.map((r) => ({
          cbsCode: r.wbsCode,
          activityId: r.activityId,
          predecessors: r.predecessors,
        }))
      ),
    [scheduleRows]
  );

  const liveCpmRows = useMemo(() => {
    if (scheduleRows.length === 0) return [];
    const mapped: CbsMappingItem[] = scheduleRows.map((r) => ({
      cbsCode: r.wbsCode || r.activityId,
      wbsCode: r.wbsCode || r.activityId,
      activityId: r.activityId,
      description: r.name,
      allocatedAmount: 0,
      weightPercent: Number(r.weightFactor) || 0,
      activityType: r.activityType,
      durationDays: r.activityType === 'MILESTONE' ? 0 : Number(r.durationDays) || 1,
      baselineStartDate: r.startDate || basics.startDate || '1404/01/01',
      baselineEndDate: r.endDate || basics.endDate || '1404/12/29',
      predecessorCodes: r.predecessors && r.predecessors !== '-' ? r.predecessors : '',
      constraintType: r.constraintType,
      constraintDate: r.constraintDate,
    }));
    return calculateCpmNetwork(
      mapped,
      basics.startDate || scheduleRows[0]?.startDate || '1404/01/01',
      basics.endDate || scheduleRows[scheduleRows.length - 1]?.endDate || '1404/12/29',
      false,
      scheduleCalendarOptions
    );
  }, [scheduleRows, basics.startDate, basics.endDate, scheduleCalendarOptions]);

  // DCMA-14-inspired Schedule Health KPIs for Step 3 live review
  const scheduleHealth = useMemo(
    () => analyzeScheduleHealth(scheduleRows, liveCpmRows, basics.endDate),
    [scheduleRows, liveCpmRows, basics.endDate]
  );

  const scheduleSummary = useMemo(() => {
    const isSummaryAt = (idx: number) =>
      Boolean(scheduleRows[idx]?.isSummary) ||
      Boolean(scheduleHierarchy[idx] && !scheduleHierarchy[idx].isLeaf && scheduleHierarchy[idx].childIndices.length > 0);

    const leafRows = scheduleRows.filter((_, idx) => !isSummaryAt(idx));
    const totalWeight = Number(
      leafRows.reduce((s, r) => s + (Number(r.weightFactor) || 0), 0).toFixed(2)
    );
    const invalidDateRows = scheduleRows.filter(
      (r) => r.startDate && r.endDate && shamsiDiffDays(r.startDate, r.endDate) < 0
    );
    const outOfContractRangeRows = scheduleRows.filter((r, idx) => {
      if (isSummaryAt(idx)) return false;
      const beforeStart = basics.startDate && r.startDate && shamsiDiffDays(basics.startDate, r.startDate) < 0;
      const afterEnd = basics.endDate && r.endDate && shamsiDiffDays(r.endDate, basics.endDate) < 0;
      return Boolean(beforeStart || afterEnd);
    });
    const unlinkedLeafRows = leafRows.filter((r) => !String(r.linkedContractCode || '').trim());
    const missingWeightRows = leafRows.filter((r) => !r.weightFactor || Number(r.weightFactor) <= 0);
    const criticalCount = liveCpmRows.filter((c, idx) => !isSummaryAt(idx) && c.isCriticalPath).length;
    const summaryCount = scheduleRows.length - leafRows.length;
    return {
      totalWeight,
      leafCount: leafRows.length,
      summaryCount,
      criticalCount,
      invalidDateRows,
      outOfContractRangeRows,
      unlinkedLeafRows,
      missingWeightRows,
    };
  }, [scheduleRows, scheduleHierarchy, basics.startDate, basics.endDate, liveCpmRows]);

  // STEP 4 VALIDATION RULES (Comprehensive Contractual, Financial, Schedule & DCMA Checks)
  const step2CodeSet = useMemo(() => {
    const s = new Set<string>();
    step2LinkableCodes.forEach((c) => {
      const norm = toEnglishDigits(String(c.code || '')).trim().toLowerCase();
      if (norm) s.add(norm);
    });
    return s;
  }, [step2LinkableCodes]);

  const scheduleAuditMeta = useMemo(() => {
    const isSummaryAt = (idx: number) =>
      Boolean(scheduleRows[idx]?.isSummary) ||
      Boolean(scheduleHierarchy[idx] && !scheduleHierarchy[idx].isLeaf && scheduleHierarchy[idx].childIndices.length > 0);

    // Duplicate activityId detection
    const actIdCounts = new Map<string, number>();
    scheduleRows.forEach((r) => {
      const k = toEnglishDigits(String(r.activityId || '')).trim().toLowerCase();
      if (k) actIdCounts.set(k, (actIdCounts.get(k) || 0) + 1);
    });
    const duplicateActIds = Array.from(actIdCounts.entries())
      .filter(([, cnt]) => cnt > 1)
      .map(([k]) => k);

    // Duplicate estimate row codes detection
    const estCodeCounts = new Map<string, number>();
    const rawEstCodes: string[] =
      contractType === 'UNIT_PRICE'
        ? unitPriceRows.map((r) => r.rowCode)
        : contractType === 'CBS'
        ? cbsRows.map((r) => r.cbsCode || r.wbsCode)
        : contractType === 'LUMP_SUM'
        ? lumpSumRows.map((r) => r.milestoneCode)
        : contractType === 'COST_PLUS'
        ? costPlusRows.map((r) => r.sectionCode)
        : [];
    rawEstCodes.forEach((code) => {
      const k = toEnglishDigits(String(code || '')).trim().toLowerCase();
      if (k) estCodeCounts.set(k, (estCodeCounts.get(k) || 0) + 1);
    });
    const duplicateEstCodes = Array.from(estCodeCounts.entries())
      .filter(([, cnt]) => cnt > 1)
      .map(([k]) => k);

    // Broken contract link codes detection (tokens entered in Step 3 that don't exist in Step 2)
    const brokenLinkRows: { activityId: string; badTokens: string[] }[] = [];
    if (step2CodeSet.size > 0) {
      scheduleRows.forEach((r, idx) => {
        if (isSummaryAt(idx)) return;
        const raw = String(r.linkedContractCode || '').trim();
        if (!raw) return;
        const tokens = raw
          .split(/[,،;]+/)
          .map((t) => t.trim())
          .filter(Boolean);
        const bad = tokens.filter((t) => !step2CodeSet.has(toEnglishDigits(t).trim().toLowerCase()));
        if (bad.length > 0) {
          brokenLinkRows.push({ activityId: r.activityId || r.wbsCode || `#${idx + 1}`, badTokens: bad });
        }
      });
    }

    // Per-row diagnostic issues for Step 4 "موارد نیازمند بررسی" tab
    const brokenActSet = new Set(brokenLinkRows.map((b) => b.activityId));
    const dupActSet = new Set(duplicateActIds);
    const cycleSet = new Set(scheduleCycles.involvedIndices);

    const issueItems: {
      row: ScheduleActivityRow;
      index: number;
      isSummary: boolean;
      severity: 'ERROR' | 'WARN';
      reasons: string[];
    }[] = [];

    scheduleRows.forEach((r, idx) => {
      const isSum = isSummaryAt(idx);
      const reasons: string[] = [];
      let severity: 'ERROR' | 'WARN' = 'WARN';

      if (r.startDate && r.endDate && shamsiDiffDays(r.startDate, r.endDate) < 0) {
        reasons.push('تاریخ پایان قبل از شروع');
        severity = 'ERROR';
      }
      if (cycleSet.has(idx)) {
        reasons.push('حلقه منطقی پیش‌نیاز');
        severity = 'ERROR';
      }
      const normActId = toEnglishDigits(String(r.activityId || '')).trim().toLowerCase();
      if (normActId && dupActSet.has(normActId)) {
        reasons.push('کد فعالیت تکراری');
        severity = 'ERROR';
      }
      if (!isSum) {
        const beforeStart = basics.startDate && r.startDate && shamsiDiffDays(basics.startDate, r.startDate) < 0;
        const afterEnd = basics.endDate && r.endDate && shamsiDiffDays(r.endDate, basics.endDate) < 0;
        if (beforeStart || afterEnd) reasons.push('خارج از بازه پیمان');
        if (step2CodeSet.size > 0 && !String(r.linkedContractCode || '').trim()) {
          reasons.push('بدون اتصال به برآورد');
        }
        if (brokenActSet.has(r.activityId || r.wbsCode || `#${idx + 1}`)) {
          reasons.push('کد اتصال نامعتبر');
        }
        if (!r.weightFactor || Number(r.weightFactor) <= 0) {
          reasons.push('وزن صفر');
        }
      }

      if (reasons.length > 0) {
        issueItems.push({ row: r, index: idx, isSummary: isSum, severity, reasons });
      }
    });

    return { duplicateActIds, duplicateEstCodes, brokenLinkRows, issueItems };
  }, [
    scheduleRows,
    scheduleHierarchy,
    contractType,
    unitPriceRows,
    cbsRows,
    lumpSumRows,
    costPlusRows,
    step2CodeSet,
    scheduleCycles.involvedIndices,
    basics.startDate,
    basics.endDate,
  ]);

  const validationChecks = useMemo(() => {
    const checks: {
      id: string;
      title: string;
      status: 'PASS' | 'WARN' | 'ERROR';
      detail: string;
      actionLabel?: string;
      onFix?: () => void;
    }[] = [];

    // 1. Mandatory Step 1 Basics
    const missingBasics: string[] = [];
    if (!contractType) missingBasics.push('نوع قرارداد');
    if (!basics.title.trim()) missingBasics.push('عنوان قرارداد');
    if (!basics.number.trim()) missingBasics.push('شماره قرارداد');
    if (!basics.contractor.trim()) missingBasics.push('پیمانکار');
    if (!basics.startDate) missingBasics.push('تاریخ شروع');
    if (!basics.endDate) missingBasics.push('تاریخ پایان');
    const isContractDateInverted =
      basics.startDate && basics.endDate && shamsiDiffDays(basics.startDate, basics.endDate) < 0;

    if (missingBasics.length > 0 || isContractDateInverted) {
      checks.push({
        id: 'basics-required',
        title: isContractDateInverted
          ? 'تاریخ پایان پیمان قبل از تاریخ شروع است'
          : 'نقص اطلاعات الزامی شناسنامه قرارداد (گام ۱)',
        status: 'ERROR',
        detail: isContractDateInverted
          ? `تاریخ شروع (${basics.startDate}) از تاریخ پایان (${basics.endDate}) بزرگ‌تر است.`
          : `فیلدهای الزامی تکمیل نشده: ${missingBasics.join('، ')}.`,
        actionLabel: 'اصلاح در گام ۱',
        onFix: () => setCurrentStep(1),
      });
    } else {
      checks.push({
        id: 'basics-required',
        title: 'تکمیل مشخصات پایه و بازه زمانی پیمان',
        status: 'PASS',
        detail: `قرارداد «${basics.number}» از ${basics.startDate} تا ${basics.endDate} با مشخصات کامل ثبت شده است.`,
      });
    }

    // 2. Site delivery date consistency
    if (basics.siteDeliveryDate && basics.endDate && shamsiDiffDays(basics.siteDeliveryDate, basics.endDate) < 0) {
      checks.push({
        id: 'site-delivery-order',
        title: 'تاریخ تحویل زمین پس از تاریخ پایان پیمان است',
        status: 'WARN',
        detail: `تاریخ تحویل زمین (${basics.siteDeliveryDate}) از پایان قرارداد (${basics.endDate}) دیرتر ثبت شده است.`,
        actionLabel: 'اصلاح در گام ۱',
        onFix: () => setCurrentStep(1),
      });
    }

    // 3. Deductions & financial terms sanity
    const advPct = Number(basics.advancePaymentPercent) || 0;
    const retPct = Number(basics.goodPerformanceRetentionPercent) || 0;
    const insPct = Number(basics.insurancePercent) || 0;
    const taxPct = basics.isTaxExempt ? 0 : Number(basics.taxPercent) || 0;
    if (advPct > 40 || retPct > 20 || insPct + taxPct > 30) {
      checks.push({
        id: 'deductions-sanity',
        title: 'درصد کسورات یا پیش‌پرداخت خارج از عرف قراردادی',
        status: 'WARN',
        detail: `پیش‌پرداخت ${advPct}٪، حسن انجام کار ${retPct}٪، بیمه ${insPct}٪ و مالیات ${taxPct}٪ ثبت شده است؛ لطفاً بازبینی کنید.`,
        actionLabel: 'اصلاح در گام ۱',
        onFix: () => setCurrentStep(1),
      });
    }

    // 4. Estimate rows presence & duplicate codes
    if (estimateSummary.rowCount === 0) {
      checks.push({
        id: 'estimate-empty',
        title: 'هیچ ردیفی در برآورد مالی گام ۲ ثبت نشده است',
        status: 'ERROR',
        detail: 'برای ارتباط دقیق با دفتر فنی و صورت‌وضعیت‌ها، ثبت حداقل یک ردیف در برآورد مالی الزامی است.',
        actionLabel: 'اصلاح در گام ۲',
        onFix: () => setCurrentStep(2),
      });
    } else if (scheduleAuditMeta.duplicateEstCodes.length > 0) {
      checks.push({
        id: 'duplicate-estimate-codes',
        title: `وجود ${scheduleAuditMeta.duplicateEstCodes.length} کد تکراری در برآورد مالی`,
        status: 'ERROR',
        detail: `کدهای تکراری شناسایی‌شده: ${scheduleAuditMeta.duplicateEstCodes.slice(0, 5).join('، ')}. یکتا بودن کدها برای اتصال دقیق به زمان‌بندی و متره ضروری است.`,
        actionLabel: 'اصلاح در گام ۲',
        onFix: () => setCurrentStep(2),
      });
    }

    // 5. Lump Sum milestones weight = 100% (strict ±0.01% tolerance), positive initial amount, valid weight bounds
    if (contractType === 'LUMP_SUM') {
      const lsInitialAmt = Number(basics.initialAmount) || 0;
      if (lsInitialAmt <= 0) {
        checks.push({
          id: 'ls-initial-amount',
          title: 'مبلغ اولیه پیمان سرجمع باید بزرگ‌تر از صفر باشد',
          status: 'ERROR',
          detail: 'در قرارداد سرجمع، مبلغ هر مرحله از ضرب درصد وزنی در مبلغ اولیه پیمان محاسبه می‌شود؛ ابتدا مبلغ اولیه پیمان را در گام ۱ ثبت کنید.',
          actionLabel: 'ثبت در گام ۱',
          onFix: () => setCurrentStep(1),
        });
      }

      const invalidWeightRow = lumpSumRows.find(
        (r) => !Number.isFinite(Number(r.weightPercent)) || Number(r.weightPercent) < 0 || Number(r.weightPercent) > 100
      );
      if (invalidWeightRow) {
        checks.push({
          id: 'ls-weight-bounds',
          title: 'درصد وزنی نامعتبر در مراحل پرداخت سرجمع',
          status: 'ERROR',
          detail: `مرحله «${invalidWeightRow.description || invalidWeightRow.milestoneCode}» دارای درصد وزنی خارج از بازه مجاز ۰ تا ۱۰۰٪ است.`,
          actionLabel: 'اصلاح در گام ۲',
          onFix: () => setCurrentStep(2),
        });
      }

      const lsDiff = Math.abs(estimateSummary.totalWeight - 100);
      if (lsDiff <= 0.01 && lumpSumRows.length > 0 && !invalidWeightRow) {
        checks.push({
          id: 'ls-weight',
          title: 'تراز دقیق مجموع درصد مراحل پرداخت سرجمع (۱۰۰٪)',
          status: 'PASS',
          detail: `مجموع درصد وزنی ${lumpSumRows.length} مرحله پرداخت دقیقاً برابر ${estimateSummary.totalWeight}٪ است.`,
        });
      } else if (!invalidWeightRow) {
        checks.push({
          id: 'ls-weight',
          title: 'مغایرت مجموع مراحل پرداخت سرجمع با ۱۰۰٪',
          status: 'ERROR',
          detail: `مجموع درصد مراحل پرداخت ${estimateSummary.totalWeight}٪ است و باید با دقت ۱۰۰.۰۰٪ (حداکثر تلرانس ۰.۰۱٪) تراز باشد.`,
          actionLabel: 'تراز مراحل به ۱۰۰٪',
          onFix: () => {
            if (lumpSumRows.length === 0) return;
            const sum = lumpSumRows.reduce((s, r) => s + Math.max(0, Number(r.weightPercent) || 0), 0);
            let running = 0;
            setLumpSumRows((prev) =>
              prev.map((r, i) => {
                if (i === prev.length - 1) {
                  return { ...r, weightPercent: Number(Math.max(0, 100 - running).toFixed(2)) };
                }
                const w = sum > 0 ? Number(((Math.max(0, Number(r.weightPercent) || 0) / sum) * 100).toFixed(2)) : Number((100 / prev.length).toFixed(2));
                running += w;
                return { ...r, weightPercent: w };
              })
            );
          },
        });
      }

      if (lumpSumAdjustmentType !== 'FIXED_NO_ADJUSTMENT' && (!adjustmentBaseQuarter || !adjustmentBaseYear)) {
        checks.push({
          id: 'ls-adj-base',
          title: 'ثبت‌نشدن فصل و سال شاخص مبنای تعدیل سرجمع',
          status: 'WARN',
          detail: 'پیمان سرجمع مشمول تعدیل انتخاب شده اما فصل/سال شاخص مبنا در گام ۲ ثبت نشده است.',
          actionLabel: 'ثبت مبنای تعدیل',
          onFix: () => {
            setCurrentStep(2);
            setActiveStep2Drawer('ADJUSTMENT');
          },
        });
      }

      if (basics.startDate && basics.endDate) {
        const outOfRangeMilestone = lumpSumRows.find((r) => {
          const td = String(r.targetDate || '').trim();
          if (!td) return false;
          return shamsiDiffDays(basics.startDate, td) < 0 || shamsiDiffDays(td, basics.endDate) < 0;
        });
        if (outOfRangeMilestone) {
          checks.push({
            id: 'ls-target-date-bounds',
            title: 'خروج تاریخ هدف مرحله پرداخت از بازه زمانی پیمان',
            status: 'WARN',
            detail: `تاریخ هدف مرحله «${outOfRangeMilestone.description || outOfRangeMilestone.milestoneCode}» (${outOfRangeMilestone.targetDate}) خارج از بازه پیمان (${basics.startDate} تا ${basics.endDate}) است.`,
            actionLabel: 'اصلاح در گام ۲',
            onFix: () => setCurrentStep(2),
          });
        }
      }
    }

    // 6. Budget match (CBS enforces zero-tolerance matching Step 2; other types use smart relative tolerance: 0.05% or 1,000 units)
    const curLabel = basics.currency || 'ریال';
    const initialNumVal = Number(basics.initialAmount) || 0;
    const amountDiff = Math.abs(estimateSummary.finalTotal - initialNumVal);
    if (contractType === 'CBS') {
      if (estimateSummary.finalTotal > 0 && initialNumVal > 0 && amountDiff < 1) {
        checks.push({
          id: 'budget-match',
          title: 'تراز دقیق صفر-ریالی ساختار شکست هزینه (CBS) با مبلغ اولیه پیمان',
          status: 'PASS',
          detail: `جمع برگ‌های درخت CBS (${formatThreeByThree(estimateSummary.finalTotal)} ${curLabel}) دقیقاً با مبلغ اولیه پیمان تراز است.`,
        });
      } else if (estimateSummary.finalTotal > 0) {
        checks.push({
          id: 'budget-match',
          title: 'مغایرت تراز صفر-ریالی CBS با مبلغ اولیه پیمان',
          status: 'ERROR',
          detail: `در قرارداد CBS، جمع برگ‌های درخت مالی (${formatThreeByThree(estimateSummary.finalTotal)} ${curLabel}) باید دقیقاً برابر مبلغ گام ۱ (${formatThreeByThree(initialNumVal)} ${curLabel}) باشد. اختلاف فعلی: ${formatThreeByThree(Math.round(amountDiff))} ${curLabel}.`,
          actionLabel: 'همسان‌سازی مبلغ گام ۱',
          onFix: () => {
            setBasics((prev) => ({ ...prev, initialAmount: estimateSummary.finalTotal }));
          },
        });
      }
    } else {
      const tolerance = Math.max(1000, Math.round(estimateSummary.finalTotal * 0.0005));
      if (amountDiff <= tolerance && estimateSummary.finalTotal > 0) {
        checks.push({
          id: 'budget-match',
          title: 'تطابق مبلغ برآورد مالی با مبلغ اولیه قرارداد',
          status: 'PASS',
          detail: `جمع کل برآورد (${formatThreeByThree(estimateSummary.finalTotal)} ${curLabel}) با مبلغ اولیه پیمان همخوانی دارد.`,
        });
      } else if (estimateSummary.finalTotal > 0) {
        checks.push({
          id: 'budget-match',
          title: 'مغایرت جمع برآورد مالی با مبلغ اولیه پیمان',
          status: 'WARN',
          detail: `جمع برآورد ${formatThreeByThree(estimateSummary.finalTotal)} ${curLabel} اما مبلغ گام ۱ برابر ${formatThreeByThree(basics.initialAmount) || '0'} ${curLabel} است.`,
          actionLabel: 'همسان‌سازی مبلغ',
          onFix: () => {
            setBasics((prev) => ({ ...prev, initialAmount: estimateSummary.finalTotal }));
          },
        });
      }
    }

    // 7. Cost-Plus Fee Model, Bounds, Revolving Fund & Blocking GMP Ceiling Checks
    if (contractType === 'COST_PLUS') {
      if (!costPlusFeeModel) {
        checks.push({
          id: 'costplus-fee-model',
          title: 'مدل محاسبه حق‌الزحمه مدیریت پیمان انتخاب نشده است',
          status: 'ERROR',
          detail: 'انتخاب یکی از مدل‌های حق‌الزحمه (درصد واحد، درصد تفکیکی یا ثابت ماهانه + درصد) در گام ۲ الزامی است.',
          actionLabel: 'انتخاب مدل در گام ۲',
          onFix: () => {
            setCurrentStep(2);
            setActiveStep2Drawer('COST_PLUS_FEE');
          },
        });
      }

      const feeValuesToCheck =
        costPlusFeeModel === 'TIERED_BY_CATEGORY'
          ? [Number(materialsFeePercent || 0), Number(laborFeePercent || 0), Number(machineryFeePercent || 0)]
          : [Number(managementFeePercent || 0)];
      const hasInvalidFee = feeValuesToCheck.some((v) => !Number.isFinite(v) || v < 0 || v > 100);
      if (hasInvalidFee) {
        checks.push({
          id: 'costplus-fee-bounds',
          title: 'درصد حق‌الزحمه مدیریت پیمان خارج از بازه مجاز (۰ تا ۱۰۰٪)',
          status: 'ERROR',
          detail: 'کلیه نرخ‌های حق‌الزحمه مدیریت پیمان باید غیرمنفی و حداکثر ۱۰۰٪ باشند.',
          actionLabel: 'اصلاح در گام ۲',
          onFix: () => {
            setCurrentStep(2);
            setActiveStep2Drawer('COST_PLUS_FEE');
          },
        });
      }

      if (revolvingFundAmount > 0 && costPlusGmpCeiling > 0 && revolvingFundAmount > costPlusGmpCeiling) {
        checks.push({
          id: 'costplus-revolving-gmp',
          title: 'عبور سقف تنخواه گردان از سقف تضمین‌شده (GMP)',
          status: 'ERROR',
          detail: `مبلغ تنخواه گردان (${formatThreeByThree(revolvingFundAmount)} ${curLabel}) نمی‌تواند از سقف GMP (${formatThreeByThree(costPlusGmpCeiling)} ${curLabel}) بیشتر باشد.`,
          actionLabel: 'اصلاح تنخواه',
          onFix: () => {
            setCurrentStep(2);
            setActiveStep2Drawer('COST_PLUS_FEE');
          },
        });
      } else if (revolvingFundAmount > 0 && estimateSummary.finalTotal > 0 && revolvingFundAmount > estimateSummary.finalTotal) {
        checks.push({
          id: 'costplus-revolving-total',
          title: 'عبور سقف تنخواه گردان از جمع برآورد پیمان',
          status: 'ERROR',
          detail: `مبلغ تنخواه گردان (${formatThreeByThree(revolvingFundAmount)} ${curLabel}) از کل برآورد پیمان (${formatThreeByThree(estimateSummary.finalTotal)} ${curLabel}) بیشتر است.`,
          actionLabel: 'اصلاح تنخواه',
          onFix: () => {
            setCurrentStep(2);
            setActiveStep2Drawer('COST_PLUS_FEE');
          },
        });
      }

      if (costPlusGmpCeiling > 0 && estimateSummary.finalTotal > costPlusGmpCeiling) {
        checks.push({
          id: 'costplus-gmp',
          title: 'عبور برآورد مدیریت پیمان از سقف تضمین‌شده (GMP)',
          status: 'ERROR',
          detail: `جمع برآورد با کارمزد (${formatThreeByThree(estimateSummary.finalTotal)} ${curLabel}) از سقف تضمین‌شده GMP (${formatThreeByThree(costPlusGmpCeiling)} ${curLabel}) بیشتر است؛ پیش از ثبت باید بودجه بخش‌ها یا سقف GMP اصلاح شود.`,
          actionLabel: 'اصلاح در گام ۲',
          onFix: () => {
            setCurrentStep(2);
            setActiveStep2Drawer('COST_PLUS_FEE');
          },
        });
      }

      if (costPlusDeductionsOnFeeOnly && Number(basics.advancePaymentPercent || 0) > 0) {
        checks.push({
          id: 'costplus-advance-fee-conflict',
          title: 'تداخل پیش‌پرداخت درصدی با مبنای «کسور صرفاً بر کارمزد»',
          status: 'WARN',
          detail: `در این قرارداد پیش‌پرداخت (${basics.advancePaymentPercent}٪) از کل مبلغ پیمان محاسبه می‌شود اما استهلاک آن صرفاً از حق‌الزحمه مدیریت کسر می‌گردد که ممکن است تا پایان پیمان به طور کامل مستهلک نشود. در مدیریت پیمان، استفاده از تنخواه‌گردان به‌جای پیش‌پرداخت توصیه می‌شود.`,
          actionLabel: 'بررسی در گام ۱',
          onFix: () => setCurrentStep(1),
        });
      }
    }

    // 8. Schedule Weights & Presence
    if (scheduleRows.length === 0) {
      checks.push({
        id: 'sched-empty',
        title: 'برنامه زمان‌بندی مبنا در گام ۳ تعریف نشده است',
        status: 'WARN',
        detail: 'می‌توانید همین حالا ساختار برنامه زمان‌بندی را از روی برآورد گام ۲ تولید کنید.',
        actionLabel: 'تولید از برآورد',
        onFix: () => executeGenerateScheduleFromEstimate(),
      });
    } else {
      const schedWeightDiff = Math.abs(scheduleSummary.totalWeight - 100);
      if (schedWeightDiff <= 0.05 && scheduleSummary.leafCount > 0) {
        checks.push({
          id: 'sched-weight',
          title: 'تراز مجموع ضرایب وزنی برنامه زمان‌بندی (۱۰۰٪)',
          status: 'PASS',
          detail: `مجموع وزن ${scheduleSummary.leafCount} فعالیت برگ${scheduleSummary.summaryCount > 0 ? ` در ${scheduleSummary.summaryCount} سرفصل WBS` : ''} برابر ${scheduleSummary.totalWeight}٪ است.`,
        });
      } else {
        checks.push({
          id: 'sched-weight',
          title: 'عدم تراز مجموع وزن فعالیت‌های زمان‌بندی با ۱۰۰٪',
          status: 'ERROR',
          detail: `مجموع وزن فعالیت‌های برگ ${scheduleSummary.totalWeight}٪ است (اختلاف: ${schedWeightDiff.toFixed(2)}٪).`,
          actionLabel: 'تراز وزن به ۱۰۰٪',
          onFix: () => handleAutoCalculateScheduleWeights(weightCalcMode),
        });
      }
    }

    // 9. Duplicate Activity IDs
    if (scheduleAuditMeta.duplicateActIds.length > 0) {
      checks.push({
        id: 'duplicate-activity-ids',
        title: `وجود ${scheduleAuditMeta.duplicateActIds.length} کد فعالیت تکراری در زمان‌بندی`,
        status: 'ERROR',
        detail: `کدهای تکراری: ${scheduleAuditMeta.duplicateActIds.slice(0, 5).join('، ')}. تکرار کد باعث خطا در محاسبه پیش‌نیازها و CPM می‌شود.`,
        actionLabel: 'اصلاح در گام ۳',
        onFix: () => setCurrentStep(3),
      });
    }

    // 10. CPM Cycles
    if (scheduleCycles.hasCycle) {
      checks.push({
        id: 'cpm-cycles',
        title: 'خطای حلقه منطقی (Cycle) در پیش‌نیازها',
        status: 'ERROR',
        detail: `وابستگی دوری شناسایی شد: ${scheduleCycles.cyclePaths.slice(0, 3).join(' | ')}.`,
        actionLabel: 'اصلاح در گام ۳',
        onFix: () => setCurrentStep(3),
      });
    } else if (scheduleRows.length > 0) {
      checks.push({
        id: 'cpm-cycles',
        title: 'سلامت منطق شبکه CPM و مسیر بحرانی',
        status: 'PASS',
        detail: `بدون حلقه منطقی؛ ${scheduleSummary.criticalCount} فعالیت در مسیر بحرانی (TF ≤ 0) شناسایی شد.`,
      });
    }

    // 11. Date Ordering
    if (scheduleRows.length > 0) {
      if (scheduleSummary.invalidDateRows.length === 0) {
        checks.push({
          id: 'date-order',
          title: 'صحت توالی تاریخ شروع و پایان فعالیت‌ها',
          status: 'PASS',
          detail: 'در تمامی فعالیت‌ها تاریخ پایان مساوی یا پس از تاریخ شروع است.',
        });
      } else {
        checks.push({
          id: 'date-order',
          title: `تاریخ معکوس در ${scheduleSummary.invalidDateRows.length} فعالیت زمان‌بندی`,
          status: 'ERROR',
          detail: `در فعالیت‌های (${scheduleSummary.invalidDateRows.slice(0, 5).map((r) => r.activityId).join('، ')}) تاریخ پایان قبل از شروع است.`,
          actionLabel: 'اصلاح تاریخ‌ها',
          onFix: () => {
            setScheduleRows((prev) =>
              prev.map((r) => {
                if (r.startDate && r.endDate && shamsiDiffDays(r.startDate, r.endDate) < 0) {
                  if (r.activityType === 'MILESTONE') {
                    return { ...r, endDate: r.startDate, durationDays: 0 };
                  }
                  const dur = Math.max(1, Number(r.durationDays) || 20);
                  return { ...r, endDate: addWorkingDaysShamsi(r.startDate, dur, scheduleCalendarOptions), durationDays: dur };
                }
                return r;
              })
            );
          },
        });
      }
    }

    // 12. Broken Contract Links
    if (scheduleAuditMeta.brokenLinkRows.length > 0) {
      checks.push({
        id: 'broken-links',
        title: `کد اتصال نامعتبر در ${scheduleAuditMeta.brokenLinkRows.length} فعالیت`,
        status: 'WARN',
        detail: `کدهای ثبت‌شده در (${scheduleAuditMeta.brokenLinkRows
          .slice(0, 4)
          .map((b) => `${b.activityId}: ${b.badTokens.join(',')}`)
          .join(' | ')}) در برآورد گام ۲ یافت نشد.`,
        actionLabel: 'اصلاح در گام ۳',
        onFix: () => setCurrentStep(3),
      });
    }

    // 13. Unlinked Leaf Activities
    if (scheduleSummary.unlinkedLeafRows.length > 0 && estimateSummary.rowCount > 0) {
      checks.push({
        id: 'unlinked-acts',
        title: `${scheduleSummary.unlinkedLeafRows.length} فعالیت بدون اتصال به برآورد مالی`,
        status: 'WARN',
        detail: 'اتصال فعالیت‌ها به کد برآورد موجب محاسبه خودکار EVM و پیشرفت مالی از صورت‌وضعیت‌ها می‌شود.',
        actionLabel: 'اتصال خودکار',
        onFix: () => handleAutoLinkScheduleToEstimate(),
      });
    } else if (scheduleRows.length > 0 && estimateSummary.rowCount > 0 && scheduleAuditMeta.brokenLinkRows.length === 0) {
      checks.push({
        id: 'linked-all',
        title: 'اتصال کامل فعالیت‌های زمان‌بندی به برآورد مالی',
        status: 'PASS',
        detail: `تمامی ${scheduleSummary.leafCount} فعالیت برگ دارای کد معتبر متصل به گام ۲ هستند.`,
      });
    }

    // 14. Out of Contract Range / CPM Finish Variance
    if (
      scheduleSummary.outOfContractRangeRows.length > 0 ||
      (scheduleHealth.varianceDaysFromContract !== null && scheduleHealth.varianceDaysFromContract > 0)
    ) {
      const varianceText =
        scheduleHealth.varianceDaysFromContract !== null && scheduleHealth.varianceDaysFromContract > 0
          ? `پایان شبکه CPM (${scheduleHealth.projectedEndDate}) به میزان ${scheduleHealth.varianceDaysFromContract} روز از پایان قرارداد (${basics.endDate}) دیرتر است.`
          : `${scheduleSummary.outOfContractRangeRows.length} فعالیت خارج از بازه پیمان (${basics.startDate} تا ${basics.endDate}) قرار دارند.`;
      checks.push({
        id: 'date-contract-range',
        title: 'خروج برنامه زمان‌بندی از بازه زمانی قرارداد',
        status: 'WARN',
        detail: varianceText,
        actionLabel: 'اصلاح در گام ۳',
        onFix: () => setCurrentStep(3),
      });
    }

    // 15. DCMA Network Health (Open Ends & Hard Constraints)
    if (scheduleRows.length > 2 && (scheduleHealth.openEndsCount > 0 || scheduleHealth.hardConstraintsCount > 0)) {
      checks.push({
        id: 'dcma-health',
        title: 'نکات فنی منطق شبکه (استاندارد DCMA)',
        status: 'WARN',
        detail: `${scheduleHealth.openEndsCount} فعالیت دارای انتهای باز (${scheduleHealth.missingPredCount} بدون پیش‌نیاز، ${scheduleHealth.missingSuccCount} بدون پس‌نیاز) و ${scheduleHealth.hardConstraintsCount} قید سخت (MSO/MFO) وجود دارد.`,
        actionLabel: 'اصلاح در گام ۳',
        onFix: () => setCurrentStep(3),
      });
    }

    return checks;
  }, [
    contractType,
    basics,
    estimateSummary,
    scheduleAuditMeta,
    lumpSumRows,
    costPlusGmpCeiling,
    scheduleRows.length,
    scheduleSummary,
    scheduleCycles,
    scheduleHealth,
    weightCalcMode,
    scheduleCalendarOptions,
  ]);

  const validationSummary = useMemo(() => {
    const errors = validationChecks.filter((c) => c.status === 'ERROR');
    const warnings = validationChecks.filter((c) => c.status === 'WARN');
    const passed = validationChecks.filter((c) => c.status === 'PASS');
    return { errors, warnings, passed, canFinalSubmit: errors.length === 0 };
  }, [validationChecks]);

  // Financial Breakdown Table for Step 4 (replaces the empty ESTIMATE tab)
  const financialBreakdown = useMemo(() => {
    const total = Math.max(1, estimateSummary.finalTotal || Number(basics.initialAmount) || 0);
    if (contractType === 'UNIT_PRICE') {
      const map = new Map<string, { code: string; title: string; subtitle: string; count: number; baseAmount: number; finalAmount: number }>();
      unitPriceRows.forEach((r) => {
        const disc = (r.discipline || 'عمومی').trim();
        const ch = (r.chapter || extractChapterCodeFromRowCode(r.rowCode) || 'سایر فصول').trim();
        const key = `${disc}__${ch}`;
        const prev = map.get(key) || { code: ch, title: disc, subtitle: ch, count: 0, baseAmount: 0, finalAmount: 0 };
        prev.count += 1;
        prev.baseAmount += (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0);
        prev.finalAmount += getUnitPriceRowTotal(r);
        map.set(key, prev);
      });
      return Array.from(map.values()).map((it) => ({
        ...it,
        sharePct: Number(((it.finalAmount / total) * 100).toFixed(1)),
      }));
    }
    if (contractType === 'CBS') {
      const map = new Map<string, { code: string; title: string; subtitle: string; count: number; baseAmount: number; finalAmount: number }>();
      cbsRows.forEach((r, idx) => {
        const isLeaf = cbsHierarchyRollup.hierarchy[idx]?.isLeaf ?? true;
        if (!isLeaf) return;
        const cat = r.costType || 'سایر هزینه‌ها';
        const amt = cbsHierarchyRollup.effectiveAmounts[idx] ?? (Number(r.approvedBudget) || 0);
        const prev = map.get(cat) || { code: 'CBS', title: cat, subtitle: 'بسته‌های کاری برگ', count: 0, baseAmount: 0, finalAmount: 0 };
        prev.count += 1;
        prev.baseAmount += amt;
        prev.finalAmount += amt;
        map.set(cat, prev);
      });
      return Array.from(map.values()).map((it) => ({
        ...it,
        sharePct: Number(((it.finalAmount / total) * 100).toFixed(1)),
      }));
    }
    if (contractType === 'LUMP_SUM') {
      const baseAmt = Number(basics.initialAmount) || 0;
      return lumpSumRows.map((r, idx) => {
        const amt = Math.round((baseAmt * (Number(r.weightPercent) || 0)) / 100);
        return {
          code: r.milestoneCode || `M-${idx + 1}`,
          title: r.description || `مرحله ${idx + 1}`,
          subtitle: r.paymentCondition || 'شرط پرداخت ثبت نشده',
          count: 1,
          baseAmount: amt,
          finalAmount: amt,
          sharePct: Number(r.weightPercent) || 0,
        };
      });
    }
    if (contractType === 'COST_PLUS') {
      const map = new Map<string, { code: string; title: string; subtitle: string; count: number; baseAmount: number; finalAmount: number }>();
      costPlusRows.forEach((r) => {
        const cat = r.costCategory || 'سایر دسته‌ها';
        const base = Math.max(0, Number(r.estimatedCeiling) || 0);
        const feePct = getCostPlusRowFeePct(r);
        const withFee = Math.round(base * (1 + feePct / 100));
        const prev = map.get(cat) || { code: 'MC', title: cat, subtitle: r.isFeeExempt ? 'معاف از کارمزد' : `با کارمزد مدیریت`, count: 0, baseAmount: 0, finalAmount: 0 };
        prev.count += 1;
        prev.baseAmount += base;
        prev.finalAmount += withFee;
        map.set(cat, prev);
      });
      if (costPlusFixedMonthlyFeeTotal > 0) {
        map.set('__FIXED_MONTHLY_FEE__', {
          code: 'FIX',
          title: 'حق‌الزحمه ثابت ماهانه مدیریت پیمان',
          subtitle: `${costPlusContractMonths} ماه × ${Number(fixedMonthlyFeeAmount || 0).toLocaleString('fa-IR')}`,
          count: costPlusContractMonths,
          baseAmount: 0,
          finalAmount: costPlusFixedMonthlyFeeTotal,
        });
      }
      return Array.from(map.values()).map((it) => ({
        ...it,
        sharePct: Number(((it.finalAmount / total) * 100).toFixed(1)),
      }));
    }
    return [];
  }, [
    contractType,
    unitPriceRows,
    cbsRows,
    cbsHierarchyRollup,
    lumpSumRows,
    costPlusRows,
    estimateSummary.finalTotal,
    basics.initialAmount,
    totalUnitPriceCoefficient,
    chapterCoefficients,
    costPlusFeeModel,
    managementFeePercent,
    materialsFeePercent,
    laborFeePercent,
    machineryFeePercent,
    costPlusFixedMonthlyFeeTotal,
    costPlusContractMonths,
    fixedMonthlyFeeAmount,
  ]);

  // Smart Currency Scale for S-Curve Cashflow Chart
  const sCurveScale = useMemo(() => {
    const cur = basics.currency || 'ریال';
    const budget = Number(estimateSummary.finalTotal || basics.initialAmount || 0);
    if (budget >= 1e9) return { divisor: 1e9, unitLabel: `میلیارد ${cur}` };
    if (budget >= 1e6) return { divisor: 1e6, unitLabel: `میلیون ${cur}` };
    if (budget >= 1e3) return { divisor: 1e3, unitLabel: `هزار ${cur}` };
    return { divisor: 1, unitLabel: cur };
  }, [basics.currency, basics.initialAmount, estimateSummary.finalTotal]);

  // Real Shamsi Monthly S-Curve & Cashflow (PV) Generator for Step 4 ComposedChart
  const sCurveData = useMemo(() => {
    if (scheduleRows.length === 0) return [];
    const isSummaryAt = (idx: number) =>
      Boolean(scheduleRows[idx]?.isSummary) ||
      Boolean(scheduleHierarchy[idx] && !scheduleHierarchy[idx].isLeaf && scheduleHierarchy[idx].childIndices.length > 0);
    const leafRows = scheduleRows.filter((_, idx) => !isSummaryAt(idx));
    const evalRows = leafRows.length > 0 ? leafRows : scheduleRows;

    const startStr = basics.startDate || evalRows[0]?.startDate || '1404/01/01';
    const endStr = basics.endDate || evalRows[evalRows.length - 1]?.endDate || '1404/12/29';
    const parsedStart = parseShamsiDate(toEnglishDigits(startStr));
    const parsedEnd = parseShamsiDate(toEnglishDigits(endStr));

    const checkDates: { label: string; dateStr: string }[] = [{ label: startStr.slice(0, 7), dateStr: startStr }];
    if (parsedStart && parsedEnd) {
      let curY = parsedStart.year;
      let curM = parsedStart.month;
      let guard = 0;
      while ((curY < parsedEnd.year || (curY === parsedEnd.year && curM <= parsedEnd.month)) && guard < 120) {
        const lastDay = getDaysInShamsiMonth(curY, curM);
        const mEnd = `${curY}/${String(curM).padStart(2, '0')}/${String(lastDay).padStart(2, '0')}`;
        const clampedDate = shamsiDiffDays(mEnd, endStr) < 0 ? endStr : mEnd;
        const lbl = `${curY}/${String(curM).padStart(2, '0')}`;
        if (checkDates[checkDates.length - 1].dateStr !== clampedDate) {
          checkDates.push({ label: lbl, dateStr: clampedDate });
        }
        curM++;
        if (curM > 12) {
          curM = 1;
          curY++;
        }
        guard++;
      }
      if (checkDates[checkDates.length - 1].dateStr !== endStr) {
        checkDates.push({ label: endStr.slice(0, 7), dateStr: endStr });
      }
    } else {
      const totalDays = Math.max(30, shamsiDiffDays(startStr, endStr));
      for (let i = 1; i <= 10; i++) {
        const d = i === 10 ? endStr : addDaysToShamsiDate(startStr, Math.round((totalDays * i) / 10));
        checkDates.push({ label: d.slice(0, 7), dateStr: d });
      }
    }

    const totalW = evalRows.reduce((s, r) => s + (Number(r.weightFactor) || 0), 0) || 100;
    const contractBudget = Number(estimateSummary.finalTotal || basics.initialAmount || 0);
    let prevCum = 0;
    let prevCumCash = 0;

    return checkDates.map((pt, idx) => {
      let cumProgress = 0;
      if (idx > 0) {
        evalRows.forEach((act) => {
          if (!act.startDate || !act.endDate) return;
          const w = Number(act.weightFactor) || 0;
          if (w <= 0) return;
          let p = 0;
          if (act.activityType === 'MILESTONE' || Number(act.durationDays) === 0) {
            p = shamsiDiffDays(act.endDate, pt.dateStr) >= 0 ? 100 : 0;
          } else {
            p = calculateActivityPlannedProgress(act.startDate, act.endDate, pt.dateStr).plannedProgress;
          }
          cumProgress += (p * w) / totalW;
        });
      }

      const roundedCum = Number(Math.min(100, Math.max(0, cumProgress)).toFixed(1));
      const periodVal = Number(Math.max(0, roundedCum - prevCum).toFixed(1));
      const cumCashRaw = Math.round((contractBudget * roundedCum) / 100);
      const periodCashRaw = Math.max(0, cumCashRaw - prevCumCash);
      const cumCashScaled = Number((cumCashRaw / sCurveScale.divisor).toFixed(2));
      const periodCashScaled = Number((periodCashRaw / sCurveScale.divisor).toFixed(2));
      prevCum = roundedCum;
      prevCumCash = cumCashRaw;

      return {
        label: pt.label,
        plannedCumulative: roundedCum,
        periodPlanned: periodVal,
        cumCashflowScaled: cumCashScaled,
        periodCashflowScaled: periodCashScaled,
        cumCashflowRaw: cumCashRaw,
        periodCashflowRaw: periodCashRaw,
      };
    });
  }, [scheduleRows, scheduleHierarchy, basics.startDate, basics.endDate, basics.initialAmount, estimateSummary.finalTotal, sCurveScale.divisor]);

  // Executive 3-Sheet RTL Excel Summary Export (Step 4 Sign-Off Package)
  const handleExportExecutiveSummaryExcel = () => {
    const curLabel = basics.currency || 'ریال';
    const contractTypeLabel =
      contractType === 'UNIT_PRICE'
        ? 'فهرست‌بهایی (متر و برآورد)'
        : contractType === 'CBS'
        ? 'ساختار شکست هزینه (CBS)'
        : contractType === 'LUMP_SUM'
        ? 'مقطوع / سرجمع (Lump Sum)'
        : contractType === 'COST_PLUS'
        ? 'امانی / مدیریت پیمان (Cost-Plus)'
        : 'نامشخص';

    const wb = XLSX.utils.book_new();

    // Sheet 1: Contract Snapshot
    const summaryRows: any[][] = [
      ['شناسنامه اجرایی و خلاصه پرونده قرارداد', ''],
      ['عنوان قرارداد', basics.title || '—'],
      ['شماره قرارداد', basics.number || '—'],
      ['نوع پیمان', contractTypeLabel],
      ['کارفرما', basics.employer || '—'],
      ['پیمانکار', basics.contractor || '—'],
      ['مشاور / دستگاه نظارت', basics.consultant || '—'],
      ['تاریخ شروع پیمان', basics.startDate || '—'],
      ['تاریخ پایان پیمان', basics.endDate || '—'],
      ['مدت پیمان (روز تقویمی)', shamsiDiffDays(basics.startDate, basics.endDate) || 0],
      ['تاریخ تحویل زمین', basics.siteDeliveryDate || '—'],
      ['مبلغ اولیه پیمان (گام ۱)', `${formatThreeByThree(basics.initialAmount) || '0'} ${curLabel}`],
      ['جمع برآورد مالی محاسبه‌شده (گام ۲)', `${formatThreeByThree(estimateSummary.finalTotal) || '0'} ${curLabel}`],
      ['تعداد ردیف برآورد', estimateSummary.rowCount],
      ['پیش‌پرداخت / حسن انجام کار / بیمه / مالیات (٪)', `${basics.advancePaymentPercent || 0}% / ${basics.goodPerformanceRetentionPercent || 0}% / ${basics.insurancePercent || 0}% / ${basics.isTaxExempt ? 'معاف' : `${basics.taxPercent || 0}%`}`],
      ['تعداد فعالیت‌های زمان‌بندی (برگ / سرفصل)', `${scheduleSummary.leafCount} برگ / ${scheduleSummary.summaryCount} سرفصل`],
      ['تعداد فعالیت‌های بحرانی (CPM)', scheduleSummary.criticalCount],
      ['تاریخ پایان پیش‌بینی‌شده شبکه CPM', scheduleHealth.projectedEndDate || '—'],
      ['مجموع نفر-ساعت برآوردی', scheduleHealth.totalManHours],
      ...(contractType === 'LUMP_SUM'
        ? [
            ['سقف مجاز تغییرات سرجمع (بخشنامه ۶۴۰۵)', `±${lumpSumMaxVariationPct}%`],
            ['مبنای قیمت‌گذاری تغییرات / فهرست‌بهای مرجع', `${lumpSumValuationBasis === 'CONTRACT_BREAKDOWN' ? 'ریزبرآورد پیمان' : lumpSumValuationBasis === 'AGREED_INVOICE' ? 'فاکتور توافقی' : 'فهرست‌بهای پایه'}${lumpSumRefPriceList ? ` (${lumpSumRefPriceList})` : ''}`],
            ['ضریب تغییرات / پلاس‌ومینوس', `ضریب ${lumpSumVariationCoeff || 1} | ${lumpSumVariationPlusMinusPct || 0}%`],
            ['وضعیت تعدیل سرجمع', lumpSumAdjustmentType === 'FIXED_NO_ADJUSTMENT' ? 'مقطوع (فاقد تعدیل)' : `${lumpSumAdjustmentType === 'INDEX_BASED' ? 'شاخصی' : 'فرمولی'}${adjustmentBaseQuarter && adjustmentBaseYear ? ` — مبنا: ${adjustmentBaseQuarter} ${adjustmentBaseYear}` : ''}`],
          ]
        : contractType === 'COST_PLUS'
          ? [
              ['مدل حق‌الزحمه مدیریت پیمان', costPlusFeeModel === 'TIERED_BY_CATEGORY' ? `تفکیکی (مصالح ${materialsFeePercent || 0}% / دستمزد ${laborFeePercent || 0}% / ماشین‌آلات ${machineryFeePercent || 0}%)` : costPlusFeeModel === 'FIXED_FEE_PLUS_PERCENT' ? `ثابت ماهانه ${formatThreeByThree(fixedMonthlyFeeAmount) || '0'} ${curLabel} + ${managementFeePercent || 0}%` : `درصد واحد ${managementFeePercent || 0}%`],
              ['سقف تضمین‌شده (GMP)', costPlusGmpCeiling > 0 ? `${formatThreeByThree(costPlusGmpCeiling)} ${curLabel}` : 'ثبت نشده'],
              ['سقف تنخواه کارگاهی و حد شارژ مجدد', `${formatThreeByThree(revolvingFundAmount) || '0'} ${curLabel} (حد شارژ: ${costPlusRevolvingReplenishPct || 70}%)`],
              ['مبنای اعمال کسور قانونی و ارزش افزوده', costPlusDeductionsOnFeeOnly ? 'صرفاً روی حق‌الزحمه مدیریت پیمان' : 'روی کل ناخالص کارکرد'],
            ]
          : []),
      ['وضعیت اعتبارسنجی', `${validationSummary.errors.length} خطای بحرانی | ${validationSummary.warnings.length} هشدار | ${validationSummary.passed.length} تاییدشده`],
    ];
    const ws1 = XLSX.utils.aoa_to_sheet(summaryRows);
    ws1['!cols'] = [{ wch: 36 }, { wch: 48 }];
    (ws1 as any)['!views'] = [{ rightToLeft: true }];
    XLSX.utils.book_append_sheet(wb, ws1, 'شناسنامه_قرارداد');

    // Sheet 2: Financial Breakdown
    const finHeaders = ['کد / گروه', 'شرح بخش / دسته', 'توضیحات', 'تعداد ردیف', `مبلغ پایه (${curLabel})`, `مبلغ نهایی (${curLabel})`, 'سهم (٪)'];
    const finData = financialBreakdown.map((f) => [
      f.code,
      f.title,
      f.subtitle,
      f.count,
      f.baseAmount,
      f.finalAmount,
      f.sharePct,
    ]);
    const ws2 = XLSX.utils.aoa_to_sheet([finHeaders, ...finData]);
    ws2['!cols'] = [{ wch: 16 }, { wch: 28 }, { wch: 28 }, { wch: 12 }, { wch: 20 }, { wch: 20 }, { wch: 10 }];
    (ws2 as any)['!views'] = [{ rightToLeft: true }];
    XLSX.utils.book_append_sheet(wb, ws2, 'تفکیک_مالی');

    // Sheet 3: Monthly S-Curve & Cashflow
    const scHeaders = ['دوره (ماه شمسی)', 'پیشرفت دوره‌ای (٪)', 'پیشرفت تجمعی (٪)', `جریان نقدی دوره‌ای (${curLabel})`, `جریان نقدی تجمعی (${curLabel})`];
    const scData = sCurveData.map((pt) => [
      pt.label,
      pt.periodPlanned,
      pt.plannedCumulative,
      pt.periodCashflowRaw,
      pt.cumCashflowRaw,
    ]);
    const ws3 = XLSX.utils.aoa_to_sheet([scHeaders, ...scData]);
    ws3['!cols'] = [{ wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 24 }, { wch: 24 }];
    (ws3 as any)['!views'] = [{ rightToLeft: true }];
    XLSX.utils.book_append_sheet(wb, ws3, 'منحنی_SCurve');

    const safeNum = (basics.number || 'Contract').replace(/[^\w\u0600-\u06FF-]+/g, '_');
    XLSX.writeFile(wb, `خلاصه_پیمان_${safeNum}.xlsx`);
  };

  if (!isOpen) return null;

  // Upload Base PriceList Excel into Step 2 Library & Automatically Show Uploaded Table
  const handleUploadBasePriceListExcel = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rawRows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
        if (!rawRows || rawRows.length < 2) return;

        const normText = (val: any) =>
          toEnglishDigits(String(val ?? ''))
            .replace(/ي/g, 'ی')
            .replace(/ك/g, 'ک')
            .replace(/\u200c/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();

        const parsePriceNumber = (val: any): number => {
          if (typeof val === 'number') return isNaN(val) ? 0 : val;
          const s = toEnglishDigits(String(val ?? ''))
            .replace(/ریال|تومان|ريال/g, '')
            .replace(/,/g, '')
            .replace(/\s+/g, '')
            .replace(/[^0-9.-]/g, '');
          const n = parseFloat(s);
          return isNaN(n) ? 0 : n;
        };

        // Detect header row within first 10 rows
        let headerRowIdx = 0;
        for (let i = 0; i < Math.min(10, rawRows.length); i++) {
          const r = (rawRows[i] || []).map(normText);
          const hasHeaderKeywords = r.some(
            (c) =>
              c.includes('شرح') ||
              c.includes('بها') ||
              c.includes('فی') ||
              c.includes('مبلغ') ||
              c.includes('قیمت') ||
              c.includes('واحد') ||
              c.includes('شماره') ||
              c.includes('کد')
          );
          if (hasHeaderKeywords) {
            headerRowIdx = i;
            break;
          }
        }

        const headers = (rawRows[headerRowIdx] || []).map(normText);

        let priceIdx = headers.findIndex(
          (h) =>
            h.includes('بهای واحد') ||
            h.includes('مبلغ واحد') ||
            h.includes('قیمت واحد') ||
            h.includes('بها') ||
            h.includes('فی') ||
            h.includes('مبلغ') ||
            h.includes('قیمت') ||
            h.includes('ارزش') ||
            h.includes('unitprice') ||
            h.includes('unit price') ||
            h.includes('price') ||
            h.includes('rate')
        );

        let unitIdx = headers.findIndex(
          (h, idx) =>
            idx !== priceIdx &&
            !h.includes('بها') &&
            !h.includes('قیمت') &&
            !h.includes('مبلغ') &&
            !h.includes('فی') &&
            (h === 'واحد' || h.includes('واحد سنجش') || h.includes('واحد انداز') || h.includes('واحد') || h === 'unit')
        );

        let descIdx = headers.findIndex(
          (h, idx) =>
            idx !== priceIdx &&
            idx !== unitIdx &&
            (h.includes('شرح') || h.includes('عنوان') || h.includes('توضیحات') || h.includes('موضوع') || h.includes('description') || h.includes('title'))
        );

        let codeIdx = headers.findIndex(
          (h, idx) =>
            idx !== priceIdx &&
            idx !== unitIdx &&
            idx !== descIdx &&
            !h.includes('فصل') &&
            (h.includes('کد ردیف') ||
              h.includes('شماره ردیف') ||
              h.includes('شماره فهرست') ||
              h.includes('کد فهرست') ||
              h.includes('کد آیتم') ||
              h.includes('شماره آیتم') ||
              h.includes('کد') ||
              h.includes('شماره') ||
              h.includes('ردیف') ||
              h.includes('code') ||
              h.includes('item'))
        );

        if (codeIdx === -1) codeIdx = 0;
        if (descIdx === -1) descIdx = codeIdx === 0 ? 1 : 0;
        if (unitIdx === -1) unitIdx = Math.max(codeIdx, descIdx) + 1;
        if (priceIdx === -1) priceIdx = Math.max(codeIdx, descIdx, unitIdx) + 1;

        const dataRows = rawRows.slice(headerRowIdx + 1).filter((r) => {
          if (!Array.isArray(r) || r.length === 0) return false;
          const nonEmpty = r.filter((c) => c !== undefined && c !== null && String(c).trim() !== '');
          return nonEmpty.length >= 2;
        });

        const rawMultiplier = basics.currency === 'تومان' ? 0.1 : 1;

        const items = dataRows
          .map((r, idx) => {
            let rawCode = String(r[codeIdx] ?? '').trim();
            const digitsInCode = toEnglishDigits(rawCode).replace(/[^0-9]/g, '');
            if (digitsInCode.length > 0 && digitsInCode.length < 4) {
              const betterCol = r.findIndex((cell, cIdx) => {
                if (cIdx === descIdx || cIdx === unitIdx || cIdx === priceIdx) return false;
                const d = toEnglishDigits(String(cell ?? '').trim()).replace(/[^0-9]/g, '');
                return d.length === 5 || d.length === 6;
              });
              if (betterCol !== -1) {
                rawCode = String(r[betterCol] ?? '').trim();
              }
            }

            const cleanDigits = toEnglishDigits(rawCode).replace(/[^0-9]/g, '');
            const formattedCode =
              cleanDigits.length === 5
                ? cleanDigits.padStart(6, '0')
                : toEnglishDigits(rawCode) || `01010${idx + 1}`;

            const descVal = String(r[descIdx] || `ردیف فهرست‌بها ${idx + 1}`).trim();
            const unitVal = String(r[unitIdx] || 'مترمکعب').trim();

            let unitPriceVal = parsePriceNumber(r[priceIdx]);
            if (unitPriceVal === 0) {
              for (let c = r.length - 1; c >= 0; c--) {
                if (c === codeIdx || c === descIdx || c === unitIdx) continue;
                const candidate = parsePriceNumber(r[c]);
                if (candidate > 0) {
                  unitPriceVal = candidate;
                  break;
                }
              }
            }

            const convertedPrice = Math.round(unitPriceVal * rawMultiplier);
            const chCode = extractChapterCodeFromRowCode(formattedCode);

            return {
              id: `pli_${Date.now()}_${idx}`,
              code: formattedCode,
              rowCode: formattedCode,
              description: descVal,
              unit: unitVal,
              price: convertedPrice,
              unitPrice: convertedPrice,
              chapter: chCode ? `فصل ${chCode}` : '',
            };
          })
          .filter((it) => it.rowCode || it.description);

        if (items.length > 0) {
          const newId = `pl_${Date.now()}`;
          const newPl: PriceList = {
            id: newId,
            title: newPlTitle.trim() || file.name.replace(/\.[^/.]+$/, ''),
            type: 'BASE',
            year: newPlYear.trim() || '1403',
            fileName: file.name,
            uploadDate: getTodayShamsi(),
            items,
          };
          setBasePriceLists((prev) => [...prev, newPl]);
          // دفترچه بارگذاری‌شده به صورت پیش‌فرض مخفی (جمع‌شده) باشد تا جدول صفحه شلوغ نشود
          setVisiblePriceListTableIds((prev) => ({ ...prev, [newId]: false }));
          setActiveStep2Drawer('PRICELIST');
        }
      } catch (err) {
        console.error('Error reading base price list excel:', err);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  // Auto-lookup row description & unitPrice from uploaded Base PriceLists when rowCode changes
  const handleUnitPriceRowCodeChange = (rowId: string, newCode: string) => {
    const cleanCode = toEnglishDigits(newCode).trim();
    const isStarred = cleanCode.includes('*');
    const chCode = extractChapterCodeFromRowCode(cleanCode);
    let matchedDesc: string | undefined;
    let matchedUnit: string | undefined;
    let matchedPrice: number | undefined;

    for (const pl of basePriceLists) {
      const found = (pl.items || []).find(
        (it: any) =>
          toEnglishDigits(String(it.rowCode || it.code || '')).replace(/\*/g, '').trim() ===
          cleanCode.replace(/\*/g, '')
      );
      if (found) {
        matchedDesc = found.description;
        matchedUnit = found.unit;
        matchedPrice = Number((found as any).unitPrice ?? found.price ?? 0);
        break;
      }
    }

    setUnitPriceRows((prev) =>
      prev.map((r) =>
        r.id === rowId
          ? {
              ...r,
              rowCode: cleanCode,
              chapter: chCode ? `فصل ${chCode}` : '',
              itemType: isStarred ? 'STARRED' : r.itemType || 'NORMAL',
              ...(matchedDesc ? { description: matchedDesc } : {}),
              ...(matchedUnit ? { unit: matchedUnit } : {}),
              ...(matchedPrice !== undefined && matchedPrice > 0 ? { unitPrice: matchedPrice } : {}),
            }
          : r
      )
    );
  };

  // Save current schedule rows to Undo stack before any batch operation
  const pushScheduleUndo = (snapshot?: ScheduleActivityRow[]) => {
    const src = snapshot ?? scheduleRows;
    if (src.length === 0) return;
    setScheduleUndoStack((prev) => [...prev.slice(-9), src.map((r) => ({ ...r }))]);
  };

  const handleUndoSchedule = () => {
    if (scheduleUndoStack.length === 0) return;
    const prevSnap = scheduleUndoStack[scheduleUndoStack.length - 1];
    setScheduleUndoStack((prev) => prev.slice(0, -1));
    setScheduleRows(prevSnap);
    setPendingConfirmGenerate(false);
    setMspImportFeedback({
      type: 'success',
      message: 'تغییرات اخیر جدول زمان‌بندی با موفقیت به حالت قبلی بازگردانده شد.',
    });
  };

  // Pure helper: roll up WBS summary dates (Min Start / Max Finish), durations, man-hours & weights from children
  const rollupSummaryRowsList = (rows: ScheduleActivityRow[]): ScheduleActivityRow[] => {
    if (rows.length === 0) return rows;
    const next = rows.map((r) => ({ ...r }));
    const hierarchy = analyzeScheduleHierarchy(next.map((r) => ({ cbsCode: r.wbsCode || r.activityId })));
    const maxLvl = Math.max(1, ...hierarchy.map((h) => h.level));

    for (let lvl = maxLvl; lvl >= 1; lvl--) {
      hierarchy
        .filter((h) => h.level === lvl && h.childIndices.length > 0)
        .forEach((h) => {
          let minStartDay = Infinity;
          let minStartStr = '';
          let maxEndDay = -Infinity;
          let maxEndStr = '';
          let sumWeight = 0;
          let sumManHours = 0;

          h.childIndices.forEach((cIdx) => {
            const child = next[cIdx];
            if (!child) return;
            sumWeight += Number(child.weightFactor) || 0;
            sumManHours += Number(child.manHours) || 0;
            const ps = child.startDate ? parseShamsiDate(toEnglishDigits(child.startDate)) : null;
            if (ps) {
              const dn = jalaliToDayNumber(ps.year, ps.month, ps.day);
              if (dn < minStartDay) {
                minStartDay = dn;
                minStartStr = child.startDate;
              }
            }
            const pe = (child.endDate || child.startDate)
              ? parseShamsiDate(toEnglishDigits(child.endDate || child.startDate))
              : null;
            if (pe) {
              const dn = jalaliToDayNumber(pe.year, pe.month, pe.day);
              if (dn > maxEndDay) {
                maxEndDay = dn;
                maxEndStr = child.endDate || child.startDate;
              }
            }
          });

          const cur = next[h.index];
          const nextStart = minStartStr || cur.startDate;
          const nextEnd = maxEndStr || cur.endDate || nextStart;
          const nextDur =
            nextStart && nextEnd
              ? Math.max(1, diffWorkingDaysShamsi(nextStart, nextEnd, scheduleCalendarOptions))
              : cur.durationDays;

          next[h.index] = {
            ...cur,
            isSummary: true,
            startDate: nextStart,
            endDate: nextEnd,
            durationDays: nextDur,
            weightFactor: Number(sumWeight.toFixed(2)),
            manHours: sumManHours > 0 ? Math.round(sumManHours) : cur.manHours,
          };
        });
    }
    return next;
  };

  const handleRollupSummaryDates = () => {
    if (scheduleRows.length === 0) return;
    pushScheduleUndo();
    const rolled = rollupSummaryRowsList(scheduleRows);
    const summaryCnt = rolled.filter((r) => r.isSummary).length;
    setScheduleRows(rolled);
    setMspImportFeedback({
      type: 'success',
      message:
        summaryCnt > 0
          ? `بازه زمانی، مدت کاری و وزن ${summaryCnt} سرفصل WBS بر اساس زیرمجموعه‌ها تجمیع شد.`
          : 'سرفصل درختی WBS با کد نقطه‌ای (مثل 01 و 01.01) یافت نشد.',
    });
  };

  // Run Live CPM (F9) inside Step 3 (mode: analyze float only vs reschedule baseline dates)
  const handleRunLiveCpm = (applyDatesToBaseline: boolean = true) => {
    if (scheduleRows.length === 0) return;
    if (scheduleCycles.hasCycle) {
      setMspImportFeedback({
        type: 'error',
        message: `خطای حلقه منطقی در پیش‌نیازها: ${scheduleCycles.cyclePaths[0]} — ابتدا حلقه را اصلاح کنید.`,
      });
      return;
    }
    if (applyDatesToBaseline) {
      pushScheduleUndo();
    }
    const solved = calculateCpmNetwork(
      scheduleRows.map((r) => ({
        cbsCode: r.wbsCode || r.activityId,
        wbsCode: r.wbsCode || r.activityId,
        activityId: r.activityId,
        description: r.name,
        allocatedAmount: 0,
        weightPercent: Number(r.weightFactor) || 0,
        activityType: r.activityType,
        durationDays: r.activityType === 'MILESTONE' ? 0 : Number(r.durationDays) || 1,
        baselineStartDate: r.startDate || basics.startDate || '1404/01/01',
        baselineEndDate: r.endDate || basics.endDate || '1404/12/29',
        predecessorCodes: r.predecessors && r.predecessors !== '-' ? r.predecessors : '',
        constraintType: r.constraintType,
        constraintDate: r.constraintDate,
      })),
      basics.startDate || scheduleRows[0]?.startDate || '1404/01/01',
      basics.endDate || scheduleRows[scheduleRows.length - 1]?.endDate || '1404/12/29',
      applyDatesToBaseline,
      scheduleCalendarOptions
    );

    const updatedRows = scheduleRows.map((row, idx) => {
      const c = solved[idx];
      if (!c) return row;
      return {
        ...row,
        durationDays: c.durationDays ?? row.durationDays,
        startDate: applyDatesToBaseline ? c.earlyStartDate || row.startDate : row.startDate,
        endDate: applyDatesToBaseline ? c.earlyFinishDate || row.endDate : row.endDate,
        isSummary: c.isSummary,
        earlyStartDate: c.earlyStartDate,
        earlyFinishDate: c.earlyFinishDate,
        lateStartDate: c.lateStartDate,
        lateFinishDate: c.lateFinishDate,
        totalFloatDays: c.totalFloatDays,
        freeFloatDays: c.freeFloatDays,
        isCriticalPath: c.isCriticalPath,
      };
    });

    setScheduleRows(applyDatesToBaseline ? rollupSummaryRowsList(updatedRows) : updatedRows);
    setShowAdvancedCpmCols(true);
    const critCnt = solved.filter((c) => !c.isSummary && c.isCriticalPath).length;
    setMspImportFeedback({
      type: 'success',
      message: applyDatesToBaseline
        ? `زمان‌بندی شبکه CPM (F9) بر اساس تقویم کاری اجرا و تاریخ‌ها بروزرسانی شد (${critCnt} فعالیت بحرانی — قابل بازگشت با Undo).`
        : `تحلیل شناوری (TF/FF) و مسیر بحرانی بدون تغییر تاریخ‌های مبنا انجام شد (${critCnt} فعالیت بحرانی).`,
    });
  };

  // Auto-Link unlinked Schedule Leaf Activities to Step 2 Estimate codes by code/WBS/title similarity
  const handleAutoLinkScheduleToEstimate = () => {
    if (scheduleRows.length === 0 || step2LinkableCodes.length === 0) {
      setMspImportFeedback({
        type: 'error',
        message: 'برای اتصال خودکار باید هم در گام ۲ (برآورد) و هم در گام ۳ (زمان‌بندی) ردیف ثبت شده باشد.',
      });
      return;
    }

    pushScheduleUndo();
    const hierarchy = analyzeScheduleHierarchy(scheduleRows.map((r) => ({ cbsCode: r.wbsCode || r.activityId })));
    const normalizeFa = (s: string) =>
      toEnglishDigits(String(s || ''))
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
        .toLowerCase()
        .trim();

    const estCatalog = step2LinkableCodes.map((c) => {
      const tokens = normalizeFa(c.label)
        .split(/\s+/)
        .filter((t) => t.length >= 3);
      return { code: c.code, codeLow: c.code.trim().toLowerCase(), tokens };
    });

    let linkedNow = 0;
    const nextRows = scheduleRows.map((row, idx) => {
      const isSummary =
        Boolean(row.isSummary) || Boolean(hierarchy[idx] && !hierarchy[idx].isLeaf && hierarchy[idx].childIndices.length > 0);
      if (isSummary || String(row.linkedContractCode || '').trim()) return row;

      const wbsLow = String(row.wbsCode || '').trim().toLowerCase();
      const actLow = String(row.activityId || '').trim().toLowerCase();

      // 1. Exact code match
      const exact = estCatalog.find((e) => e.codeLow === wbsLow || e.codeLow === actLow);
      if (exact) {
        linkedNow++;
        return { ...row, linkedContractCode: exact.code };
      }

      // 2. For UNIT_PRICE: match chapter code inside activity name/wbs (e.g. "فصل 02")
      if (contractType === 'UNIT_PRICE') {
        const chMatch = toEnglishDigits(`${row.wbsCode} ${row.name}`).match(/(?:فصل|ch|chapter)?\s*(\d{2})\b/i);
        if (chMatch) {
          const ch = chMatch[1];
          const chapCodes = unitPriceRows
            .filter((u) => extractChapterCodeFromRowCode(u.rowCode) === ch)
            .map((u) => u.rowCode)
            .filter(Boolean);
          if (chapCodes.length > 0) {
            linkedNow++;
            return { ...row, linkedContractCode: chapCodes.join(', ') };
          }
        }
      }

      // 3. Keyword overlap with Step 2 descriptions
      const rowTokens = new Set(
        normalizeFa(row.name)
          .split(/\s+/)
          .filter((t) => t.length >= 3)
      );
      let bestCode = '';
      let bestScore = 0;
      estCatalog.forEach((e) => {
        let score = 0;
        e.tokens.forEach((tk) => {
          if (rowTokens.has(tk)) score++;
        });
        if (score > bestScore) {
          bestScore = score;
          bestCode = e.code;
        }
      });

      if (bestScore >= 1 && bestCode) {
        linkedNow++;
        return { ...row, linkedContractCode: bestCode };
      }
      return row;
    });

    setScheduleRows(nextRows);
    setMspImportFeedback({
      type: linkedNow > 0 ? 'success' : 'error',
      message:
        linkedNow > 0
          ? `اتصال هوشمند انجام شد: ${linkedNow} فعالیت به اقلام متناظر در برآورد گام ۲ متصل گردید.`
          : 'فعالیت بدون اتصالِ منطبق با عناوین/کدهای گام ۲ یافت نشد (می‌توانید کد اتصال را دستی انتخاب کنید).',
    });
  };

  // Direct Import of Microsoft Project XML (.xml) & Primavera P6 (.xer)
  const handleImportMspOrPrimaveraFile = (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const text = String(ev.target?.result || '');
        const defaultStart = basics.startDate || getTodayShamsi();
        const workHrs = Number(dailyWorkHours) || 8;
        const parsed =
          ext === 'xer'
            ? parsePrimaveraXerSchedule(text, defaultStart, workHrs)
            : parseMspXmlSchedule(text, defaultStart, workHrs);

        if (parsed.activities.length === 0) {
          setMspImportFeedback({
            type: 'error',
            message: 'هیچ فعالیت معتبری در فایل انتخاب‌شده یافت نشد.',
          });
          return;
        }

        pushScheduleUndo();

        const cpmSolved = calculateCpmNetwork(
          parsed.activities.map((a) => ({
            cbsCode: a.wbsCode || a.activityId,
            wbsCode: a.wbsCode || a.activityId,
            activityId: a.activityId,
            description: a.name,
            allocatedAmount: a.budgetAmount || 0,
            weightPercent: a.weightFactor,
            activityType: a.activityType,
            durationDays: a.durationDays,
            baselineStartDate: a.startDate,
            baselineEndDate: a.endDate,
            predecessorCodes: a.predecessors,
            constraintType: a.constraintType,
            constraintDate: a.constraintDate,
          })),
          basics.startDate || parsed.activities[0].startDate || defaultStart,
          basics.endDate || parsed.activities[parsed.activities.length - 1].endDate || defaultStart,
          false,
          scheduleCalendarOptions
        );

        const nextRows: ScheduleActivityRow[] = parsed.activities.map((a, idx) => ({
          id: a.id,
          activityId: a.activityId,
          wbsCode: a.wbsCode,
          name: a.name,
          activityType: a.activityType,
          durationDays: a.durationDays,
          startDate: a.startDate,
          endDate: a.endDate,
          predecessors: a.predecessors || '-',
          weightFactor: a.weightFactor,
          linkedContractCode: a.linkedContractCode || '',
          constraintType: a.constraintType,
          constraintDate: a.constraintDate,
          manHours: a.manHours,
          isSummary: Boolean(a.isSummary || cpmSolved[idx]?.isSummary),
          earlyStartDate: cpmSolved[idx]?.earlyStartDate,
          earlyFinishDate: cpmSolved[idx]?.earlyFinishDate,
          lateStartDate: cpmSolved[idx]?.lateStartDate,
          lateFinishDate: cpmSolved[idx]?.lateFinishDate,
          totalFloatDays: cpmSolved[idx]?.totalFloatDays,
          freeFloatDays: cpmSolved[idx]?.freeFloatDays,
          isCriticalPath: cpmSolved[idx]?.isCriticalPath,
        }));

        setScheduleRows(rollupSummaryRowsList(nextRows));
        setShowAdvancedCpmCols(true);
        const srcLabel = parsed.source === 'PRIMAVERA_XER' ? 'Primavera P6 (XER)' : 'Microsoft Project (XML)';
        setMspImportFeedback({
          type: 'success',
          message: `ورود موفق از ${srcLabel}: ${parsed.leafCount} فعالیت اجرایی، ${parsed.milestoneCount} مایلستون و ${parsed.summaryCount} سرفصل WBS بارگذاری شد. برای لینک خودکار به گام ۲ از دکمه «اتصال خودکار» استفاده کنید.`,
        });
      } catch (err: any) {
        setMspImportFeedback({
          type: 'error',
          message: err?.message || 'خطا در خواندن فایل MSP XML / Primavera XER.',
        });
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  // Export Current Schedule to Standard Microsoft Project XML (.xml)
  const handleExportScheduleMspXml = () => {
    if (scheduleRows.length === 0) {
      setMspImportFeedback({
        type: 'error',
        message: 'هیچ فعالیتی برای خروجی گرفتن وجود ندارد.',
      });
      return;
    }
    exportScheduleToMspXml(scheduleRows, {
      projectTitle: basics.title || 'برنامه زمان‌بندی مبنا',
      contractNumber: basics.number || 'Baseline',
      startDate: basics.startDate,
      endDate: basics.endDate,
      dailyWorkHours: Number(dailyWorkHours) || 8,
    });
    setMspImportFeedback({
      type: 'success',
      message: `فایل استاندارد Microsoft Project XML با ${scheduleRows.length} فعالیت دانلود شد.`,
    });
  };

  // Export Current Schedule with Full Live CPM Analysis (ES/EF/LS/LF/TF/Critical) to RTL Excel
  const handleExportScheduleCpmExcel = () => {
    if (scheduleRows.length === 0) {
      setMspImportFeedback({
        type: 'error',
        message: 'هیچ فعالیتی برای خروجی گرفتن وجود ندارد.',
      });
      return;
    }
    const rows = scheduleRows.map((r, idx) => {
      const c = liveCpmRows[idx];
      const h = scheduleHierarchy[idx];
      const isSum = Boolean(r.isSummary) || Boolean(h && !h.isLeaf && h.childIndices.length > 0);
      return {
        'ردیف': idx + 1,
        'کد فعالیت': r.activityId,
        'کد WBS': r.wbsCode,
        'سطح': isSum ? `سرفصل (سطح ${h?.level || 1})` : `فعالیت (سطح ${h?.level || 1})`,
        'نام فعالیت': r.name,
        'نوع': r.activityType === 'MILESTONE' ? 'مایلستون' : isSum ? 'سرفصل WBS' : 'عادی',
        'مدت (روز کاری)': r.activityType === 'MILESTONE' ? 0 : r.durationDays,
        'شروع مبنا': r.startDate,
        'پایان مبنا': r.endDate,
        'پیش‌نیازها': r.predecessors || '-',
        'قید زمانی': r.constraintType || 'ASAP',
        'تاریخ قید': r.constraintDate || '',
        'نفر-ساعت': r.manHours || 0,
        'شروع زودهنگام (ES)': c?.earlyStartDate || r.startDate,
        'پایان زودهنگام (EF)': c?.earlyFinishDate || r.endDate,
        'شروع دیرهنگام (LS)': c?.lateStartDate || r.startDate,
        'پایان دیرهنگام (LF)': c?.lateFinishDate || r.endDate,
        'شناوری کل (TF)': isSum ? '-' : (c?.totalFloatDays ?? 0),
        'مسیر بحرانی': isSum ? '-' : (c?.isCriticalPath ? 'بله (بحرانی)' : 'خیر'),
        'وزن (%)': r.weightFactor,
        'کد اتصال به برآورد': r.linkedContractCode || '',
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 7 }, { wch: 13 }, { wch: 14 }, { wch: 16 }, { wch: 36 }, { wch: 13 },
      { wch: 14 }, { wch: 13 }, { wch: 13 }, { wch: 18 }, { wch: 11 }, { wch: 13 },
      { wch: 12 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 13 },
      { wch: 14 }, { wch: 10 }, { wch: 24 },
    ];
    (ws as any)['!views'] = [{ rightToLeft: true }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'برنامه_زمانبندی_CPM');
    const safeNum = (basics.number || 'Contract').replace(/[^\w\u0600-\u06FF-]+/g, '_');
    XLSX.writeFile(wb, `Schedule_CPM_${safeNum}.xlsx`);
  };

  // Smart Auto-Weight Calculator for Step 3 (Leaf-Only with Summary Rollup + 3 Modes: Budget / Man-Hours / Duration)
  const handleAutoCalculateScheduleWeights = (mode: 'BUDGET' | 'MAN_HOURS' | 'DURATION') => {
    if (scheduleRows.length === 0) return;
    pushScheduleUndo();

    const hierarchy = analyzeScheduleHierarchy(scheduleRows.map((r) => ({ cbsCode: r.wbsCode || r.activityId })));
    const isSummaryArr = scheduleRows.map(
      (r, idx) => Boolean(r.isSummary) || (!hierarchy[idx].isLeaf && hierarchy[idx].childIndices.length > 0)
    );

    const budgetByCode = new Map<string, number>();
    if (contractType === 'CBS') {
      cbsRows.forEach((r, idx) => {
        const effAmt = cbsHierarchyRollup.effectiveAmounts[idx] ?? (Number(r.approvedBudget) || 0);
        if (r.cbsCode) budgetByCode.set(r.cbsCode.trim().toLowerCase(), effAmt);
        if (r.wbsCode) budgetByCode.set(r.wbsCode.trim().toLowerCase(), effAmt);
      });
    } else if (contractType === 'UNIT_PRICE') {
      unitPriceRows.forEach((r) => {
        const amt = getUnitPriceRowTotal(r);
        if (r.rowCode) budgetByCode.set(r.rowCode.trim().toLowerCase(), amt);
      });
    } else if (contractType === 'COST_PLUS') {
      costPlusRows.forEach((r) => {
        const feePct = getCostPlusRowFeePct(r);
        const amt = Math.round((Number(r.estimatedCeiling) || 0) * (1 + feePct / 100));
        if (r.sectionCode) budgetByCode.set(r.sectionCode.trim().toLowerCase(), amt);
      });
    } else if (contractType === 'LUMP_SUM') {
      lumpSumRows.forEach((r) => {
        const amt = ((Number(basics.initialAmount) || 0) * (Number(r.weightPercent) || 0)) / 100;
        if (r.milestoneCode) budgetByCode.set(r.milestoneCode.trim().toLowerCase(), amt);
      });
    }

    const leafIndices = scheduleRows.map((_, idx) => idx).filter((idx) => !isSummaryArr[idx]);
    if (leafIndices.length === 0) return;

    const rawValues = new Array<number>(scheduleRows.length).fill(0);
    let primaryMatchedCount = 0;
    let fallbackCount = 0;

    leafIndices.forEach((idx) => {
      const row = scheduleRows[idx];
      if (mode === 'MAN_HOURS') {
        const mh = Number(row.manHours) || 0;
        if (mh > 0) {
          rawValues[idx] = mh;
          primaryMatchedCount++;
          return;
        }
        fallbackCount++;
        rawValues[idx] = Math.max(1, Number(row.durationDays) || 1);
        return;
      }
      if (mode === 'BUDGET') {
        const tokens = String(row.linkedContractCode || '')
          .split(/[,،;]+/)
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean);
        let sumLinked = 0;
        tokens.forEach((tk) => {
          sumLinked += budgetByCode.get(tk) || 0;
        });
        if (sumLinked > 0) {
          rawValues[idx] = sumLinked;
          primaryMatchedCount++;
          return;
        }
        const byWbs = budgetByCode.get((row.wbsCode || '').trim().toLowerCase());
        if (byWbs && byWbs > 0) {
          rawValues[idx] = byWbs;
          primaryMatchedCount++;
          return;
        }
        if (contractType === 'CBS' && cbsRows[idx]) {
          rawValues[idx] = cbsHierarchyRollup.effectiveAmounts[idx] || 1;
          primaryMatchedCount++;
          return;
        }
        if (contractType === 'UNIT_PRICE' && unitPriceRows[idx]) {
          rawValues[idx] = Math.max(1, getUnitPriceRowTotal(unitPriceRows[idx]));
          primaryMatchedCount++;
          return;
        }
        if (contractType === 'COST_PLUS' && costPlusRows[idx]) {
          const cpRow = costPlusRows[idx];
          const cpFee = getCostPlusRowFeePct(cpRow);
          rawValues[idx] = Math.max(1, Math.round((Number(cpRow.estimatedCeiling) || 1) * (1 + cpFee / 100)));
          primaryMatchedCount++;
          return;
        }
        fallbackCount++;
      }
      rawValues[idx] = Math.max(1, Number(row.durationDays) || 1);
    });

    const totalRaw = leafIndices.reduce((s, idx) => s + rawValues[idx], 0) || leafIndices.length;
    const weights = new Array<number>(scheduleRows.length).fill(0);
    let runningWeight = 0;

    leafIndices.forEach((idx, pos) => {
      if (pos === leafIndices.length - 1) {
        weights[idx] = Number(Math.max(0, 100 - runningWeight).toFixed(2));
      } else {
        const w = Number(((rawValues[idx] / totalRaw) * 100).toFixed(2));
        weights[idx] = w;
        runningWeight += w;
      }
    });

    // Roll up summary row weights bottom-up
    const maxLvl = Math.max(1, ...hierarchy.map((h) => h.level));
    for (let lvl = maxLvl; lvl >= 1; lvl--) {
      hierarchy
        .filter((h) => h.level === lvl && h.childIndices.length > 0)
        .forEach((h) => {
          weights[h.index] = Number(
            h.childIndices.reduce((s, cIdx) => s + weights[cIdx], 0).toFixed(2)
          );
        });
    }

    setScheduleRows((prev) =>
      prev.map((row, idx) => ({
        ...row,
        isSummary: isSummaryArr[idx],
        weightFactor: weights[idx],
      }))
    );

    const modeTitle = mode === 'BUDGET' ? 'مبلغ بودجه' : mode === 'MAN_HOURS' ? 'نفر-ساعت' : 'مدت زمان';
    setMspImportFeedback({
      type: 'success',
      message:
        mode === 'DURATION'
          ? `وزن‌دهی ۱۰۰٪ بر اساس مدت زمان برای ${leafIndices.length} فعالیت برگ انجام شد.`
          : `وزن‌دهی ۱۰۰٪ بر اساس ${modeTitle} انجام شد (${primaryMatchedCount} فعالیت با مبنای اصلی${fallbackCount > 0 ? ` و ${fallbackCount} فعالیت با مدت زمان جایگزین` : ''}).`,
    });
  };

  // Sync Step 2 Estimate Rows -> Step 3 Schedule Activities (Smart Chapter Grouping for UNIT_PRICE, Hierarchy Rollup for CBS, 0-Day Milestones for LUMP_SUM)
  const executeGenerateScheduleFromEstimate = () => {
    setPendingConfirmGenerate(false);
    pushScheduleUndo();

    const startBase = basics.startDate || '1404/01/15';
    const totalWorkingDays = Math.max(
      20,
      diffWorkingDaysShamsi(basics.startDate || startBase, basics.endDate || addDaysToShamsiDate(startBase, 365), scheduleCalendarOptions) || 260
    );

    let generated: ScheduleActivityRow[] = [];
    if (contractType === 'CBS') {
      const leafIndices = cbsRows
        .map((_, idx) => idx)
        .filter((idx) => cbsHierarchyRollup.hierarchy[idx]?.isLeaf ?? true);
      const totalB = cbsHierarchyRollup.leafTotal || 1;
      const sliceDays = Math.max(10, Math.floor(totalWorkingDays / Math.max(1, leafIndices.length)));
      let runningW = 0;
      let leafOrder = 0;
      let prevLeafActId = '';

      generated = cbsRows.map((r, idx) => {
        const isLeaf = cbsHierarchyRollup.hierarchy[idx]?.isLeaf ?? true;
        const effAmt = cbsHierarchyRollup.effectiveAmounts[idx] || 0;
        if (!isLeaf) {
          return {
            id: `act_gen_${r.id || idx}`,
            activityId: `WBS-${idx + 1}`,
            wbsCode: r.cbsCode || r.wbsCode || `0${idx + 1}`,
            name: r.workPackageTitle,
            activityType: 'NORMAL',
            durationDays: totalWorkingDays,
            startDate: startBase,
            endDate: basics.endDate || addWorkingDaysShamsi(startBase, totalWorkingDays, scheduleCalendarOptions),
            predecessors: '-',
            weightFactor: Number(((effAmt / totalB) * 100).toFixed(2)),
            linkedContractCode: r.cbsCode || r.wbsCode,
            isSummary: true,
          };
        }
        const curLeafPos = leafOrder++;
        const sDate = addWorkingDaysShamsi(startBase, curLeafPos * sliceDays, scheduleCalendarOptions);
        const isLastLeaf = curLeafPos === leafIndices.length - 1;
        const eDate = isLastLeaf && basics.endDate ? basics.endDate : addWorkingDaysShamsi(sDate, sliceDays, scheduleCalendarOptions);
        const w = isLastLeaf
          ? Number(Math.max(0, 100 - runningW).toFixed(2))
          : Number(((effAmt / totalB) * 100).toFixed(2));
        runningW += w;
        const actId = `A${1010 + curLeafPos * 10}`;
        const pred = prevLeafActId || '-';
        prevLeafActId = actId;
        return {
          id: `act_gen_${r.id || idx}`,
          activityId: actId,
          wbsCode: r.cbsCode || r.wbsCode || `01.${String(idx + 1).padStart(2, '0')}`,
          name: r.workPackageTitle,
          activityType: 'NORMAL',
          durationDays: sliceDays,
          startDate: sDate,
          endDate: eDate,
          predecessors: pred,
          weightFactor: w,
          linkedContractCode: r.cbsCode || r.wbsCode,
          isSummary: false,
        };
      });
      generated = rollupSummaryRowsList(generated);
    } else if (contractType === 'UNIT_PRICE') {
      // Group UNIT_PRICE BOQ items cleanly by Discipline -> Chapter WBS Packages (MSP/P6 standard, avoids 200+ sequential BOQ lines)
      const discMap = new Map<
        string,
        Map<string, { chapterCode: string; title: string; codes: string[]; amount: number }>
      >();
      unitPriceRows.forEach((r) => {
        const disc = (r.discipline || 'ابنیه').trim();
        const ch = extractChapterCodeFromRowCode(r.rowCode) || '00';
        const chTitle = r.chapter || (ch !== '00' ? `فصل ${ch} (${disc})` : `اقلام عمومی (${disc})`);
        if (!discMap.has(disc)) discMap.set(disc, new Map());
        const chMap = discMap.get(disc)!;
        const existing = chMap.get(ch) || { chapterCode: ch, title: chTitle, codes: [], amount: 0 };
        if (r.rowCode && !existing.codes.includes(r.rowCode)) existing.codes.push(r.rowCode);
        existing.amount += getUnitPriceRowTotal(r);
        chMap.set(ch, existing);
      });

      const allLeafGroups: {
        discIdx: number;
        discName: string;
        chIdx: number;
        chapterCode: string;
        title: string;
        codes: string[];
        amount: number;
      }[] = [];

      let dIdx = 0;
      discMap.forEach((chMap, discName) => {
        dIdx++;
        let cIdx = 0;
        Array.from(chMap.values())
          .sort((a, b) => a.chapterCode.localeCompare(b.chapterCode, 'en', { numeric: true }))
          .forEach((g) => {
            cIdx++;
            allLeafGroups.push({
              discIdx: dIdx,
              discName,
              chIdx: cIdx,
              chapterCode: g.chapterCode,
              title: g.title,
              codes: g.codes,
              amount: g.amount,
            });
          });
      });

      const totalB = allLeafGroups.reduce((s, g) => s + g.amount, 0) || 1;
      const sliceDays = Math.max(10, Math.floor(totalWorkingDays / Math.max(1, allLeafGroups.length)));
      let runningW = 0;
      let leafPos = 0;
      let prevLeafActId = '';
      const addedDiscSummary = new Set<number>();

      allLeafGroups.forEach((g) => {
        const discWbs = String(g.discIdx).padStart(2, '0');
        if (!addedDiscSummary.has(g.discIdx)) {
          addedDiscSummary.add(g.discIdx);
          generated.push({
            id: `act_gen_disc_${g.discIdx}`,
            activityId: `WBS-${discWbs}`,
            wbsCode: discWbs,
            name: `عملیات رشته ${g.discName}`,
            activityType: 'NORMAL',
            durationDays: totalWorkingDays,
            startDate: startBase,
            endDate: basics.endDate || addWorkingDaysShamsi(startBase, totalWorkingDays, scheduleCalendarOptions),
            predecessors: '-',
            weightFactor: 0,
            linkedContractCode: '',
            isSummary: true,
          });
        }
        const curPos = leafPos++;
        const isLast = curPos === allLeafGroups.length - 1;
        const sDate = addWorkingDaysShamsi(startBase, curPos * sliceDays, scheduleCalendarOptions);
        const eDate =
          isLast && basics.endDate
            ? basics.endDate
            : addWorkingDaysShamsi(sDate, sliceDays, scheduleCalendarOptions);
        const w = isLast
          ? Number(Math.max(0, 100 - runningW).toFixed(2))
          : Number(((g.amount / totalB) * 100).toFixed(2));
        runningW += w;
        const actId = `A${1010 + curPos * 10}`;
        const pred = prevLeafActId ? `${prevLeafActId}FS` : '-';
        prevLeafActId = actId;

        generated.push({
          id: `act_gen_up_${g.discIdx}_${g.chapterCode}`,
          activityId: actId,
          wbsCode: `${discWbs}.${String(g.chIdx).padStart(2, '0')}`,
          name: g.codes.length === 1 ? (unitPriceRows.find((u) => u.rowCode === g.codes[0])?.description || g.title) : `${g.title} (${g.codes.length} ردیف)`,
          activityType: 'NORMAL',
          durationDays: sliceDays,
          startDate: sDate,
          endDate: eDate,
          predecessors: pred,
          weightFactor: w,
          linkedContractCode: g.codes.join(', '),
          isSummary: false,
        });
      });

      generated = rollupSummaryRowsList(generated);
    } else if (contractType === 'LUMP_SUM') {
      const stepDays = Math.max(10, Math.floor(totalWorkingDays / Math.max(1, lumpSumRows.length)));
      generated = lumpSumRows.map((r, idx) => {
        const targetDate =
          r.targetDate ||
          (idx === lumpSumRows.length - 1 && basics.endDate
            ? basics.endDate
            : addWorkingDaysShamsi(startBase, (idx + 1) * stepDays, scheduleCalendarOptions));
        return {
          id: `act_gen_${r.id || idx}`,
          activityId: `M${1010 + idx * 10}`,
          wbsCode: r.wbsCode || `01.${String(idx + 1).padStart(2, '0')}`,
          name: r.description,
          activityType: 'MILESTONE',
          durationDays: 0,
          startDate: targetDate,
          endDate: targetDate,
          predecessors: idx > 0 ? `M${1010 + (idx - 1) * 10}FS+${stepDays}d` : '-',
          weightFactor: Number(r.weightPercent) || 0,
          linkedContractCode: r.milestoneCode,
          isSummary: false,
        };
      });
    } else {
      const cpRowTotals = costPlusRows.map((r) => {
        const feePct = getCostPlusRowFeePct(r);
        return Math.round(Math.max(0, Number(r.estimatedCeiling) || 0) * (1 + feePct / 100));
      });
      const totalB = cpRowTotals.reduce((s, v) => s + v, 0) || 1;
      const sliceDays = Math.max(10, Math.floor(totalWorkingDays / Math.max(1, costPlusRows.length)));
      let runningW = 0;
      generated = costPlusRows.map((r, idx) => {
        const sDate = addWorkingDaysShamsi(startBase, idx * sliceDays, scheduleCalendarOptions);
        const eDate =
          idx === costPlusRows.length - 1 && basics.endDate
            ? basics.endDate
            : addWorkingDaysShamsi(sDate, sliceDays, scheduleCalendarOptions);
        const w =
          idx === costPlusRows.length - 1
            ? Number(Math.max(0, 100 - runningW).toFixed(2))
            : Number(((cpRowTotals[idx] / totalB) * 100).toFixed(2));
        runningW += w;
        return {
          id: `act_gen_${r.id || idx}`,
          activityId: `A${1010 + idx * 10}`,
          wbsCode: `01.${String(idx + 1).padStart(2, '0')}`,
          name: r.sectionTitle,
          activityType: 'NORMAL',
          durationDays: sliceDays,
          startDate: sDate,
          endDate: eDate,
          predecessors: idx > 0 ? `A${1010 + (idx - 1) * 10}FS` : '-',
          weightFactor: w,
          linkedContractCode: r.sectionCode,
          isSummary: false,
        };
      });
    }

    if (generated.length > 0) {
      setScheduleRows(generated);
      setMspImportFeedback({
        type: 'success',
        message:
          contractType === 'UNIT_PRICE'
            ? `${generated.length} ردیف زمان‌بندی (گروه‌بندی هوشمند بر اساس رشته و فصل فهرست‌بها) ساخته شد.`
            : `${generated.length} فعالیت زمان‌بندی بر اساس برآورد گام ۲ و تقویم کاری تولید شد.`,
      });
    } else {
      setMspImportFeedback({
        type: 'error',
        message: 'ابتدا اقلام برآورد را در گام ۲ ثبت کنید تا برنامه زمان‌بندی از روی آن تولید شود.',
      });
    }
  };

  const handleGenerateScheduleFromEstimate = () => {
    if (scheduleRows.length > 0 && !pendingConfirmGenerate) {
      setPendingConfirmGenerate(true);
      return;
    }
    executeGenerateScheduleFromEstimate();
  };

  // Download Smart 2-Sheet RTL Excel Template for Step 2 (Dynamic by Contract Type)
  const handleDownloadEstimateTemplate = () => {
    let rows: any[] = [];
    let sheetName = 'برآورد_مالی';
    let colWidths: { wch: number }[] = [];
    let guideRows: any[] = [];

    if (contractType === 'UNIT_PRICE') {
      sheetName = 'برآورد_فهرست_بها';
      rows = [
        {
          'رشته': 'ابنیه',
          'کد ردیف': '010101',
          'شرح آیتم': 'تخریب دیوارهای آجری با ملات ماسه سیمان',
          'نوع ردیف': 'پایه',
          'واحد': 'مترمکعب',
          'مقدار اولیه': 120,
          'بهای واحد': 1850000,
        },
        {
          'رشته': 'ابنیه',
          'کد ردیف': '020202',
          'شرح آیتم': 'خاکبرداری با ماشین در زمین‌های درجه ۲ و ۳',
          'نوع ردیف': 'پایه',
          'واحد': 'مترمکعب',
          'مقدار اولیه': 2500,
          'بهای واحد': 1200000,
        },
        {
          'رشته': 'ابنیه',
          'کد ردیف': '080105*',
          'شرح آیتم': 'بتن مسلح عیار ۴۰۰ با افزودنی فوق‌روان‌کننده (ردیف ستاره‌دار)',
          'نوع ردیف': 'ستاره‌دار',
          'واحد': 'مترمکعب',
          'مقدار اولیه': 650,
          'بهای واحد': 48000000,
        },
        {
          'رشته': 'تاسیسات مکانیکی',
          'کد ردیف': 'F-01',
          'شرح آیتم': 'خرید چیلر تراکمی اسکرو به صورت فاکتوری (بدون ضرایب پیمان)',
          'نوع ردیف': 'فاکتوری',
          'واحد': 'دستگاه',
          'مقدار اولیه': 2,
          'بهای واحد': 12500000000,
        },
      ];
      colWidths = [
        { wch: 18 }, { wch: 14 }, { wch: 48 }, { wch: 14 }, { wch: 14 }, { wch: 15 }, { wch: 20 },
      ];
      guideRows = [
        { 'ستون': 'رشته', 'توضیح و مقادیر مجاز': 'نام دفترچه فهرست‌بها مثل: ابنیه، تاسیسات مکانیکی، تاسیسات برقی، راه و باند' },
        { 'ستون': 'کد ردیف', 'توضیح و مقادیر مجاز': 'کد ۶ رقمی فهرست‌بها (۲ رقم اول شماره فصل را خودکار تشخیص می‌دهد). برای ستاره‌دار می‌توانید علامت * بگذارید.' },
        { 'ستون': 'نوع ردیف', 'توضیح و مقادیر مجاز': 'مقادیر مجاز: «پایه» (مشمول ضریب عمومی × فصل) | «ستاره‌دار» (فقط ضریب عمومی) | «فاکتوری» (بدون ضرایب)' },
        { 'ستون': 'بهای واحد', 'توضیح و مقادیر مجاز': `بهای واحد پایه بدون اعمال ضرایب پیمان (${basics.currency || 'ریال'})` },
      ];
    } else if (contractType === 'CBS') {
      sheetName = 'ساختار_شکست_هزینه_CBS';
      rows = [
        {
          'کد WBS': '01',
          'کد مرکز هزینه (CBS)': '01',
          'عنوان بسته کاری': 'عملیات سازه و ابنیه (سرفصل — جمع خودکار زیرمجموعه)',
          'نوع هزینه': 'مواد و مصالح',
          'واحد': 'بسته کاری',
          'مقدار': 1,
          'بهای واحد': 0,
          'بودجه مصوب': 0,
        },
        {
          'کد WBS': '01.01',
          'کد مرکز هزینه (CBS)': '01.01',
          'عنوان بسته کاری': 'تجهیز کارگاه و عملیات خاکی',
          'نوع هزینه': 'ماشین‌آلات و تجهیزات',
          'واحد': 'بسته کاری',
          'مقدار': 1,
          'بهای واحد': 10000000000,
          'بودجه مصوب': 10000000000,
        },
        {
          'کد WBS': '01.02',
          'کد مرکز هزینه (CBS)': '01.02',
          'عنوان بسته کاری': 'اسکلت بتنی و سازه اصلی',
          'نوع هزینه': 'مواد و مصالح',
          'واحد': 'مترمکعب',
          'مقدار': 1000,
          'بهای واحد': 25000000,
          'بودجه مصوب': 25000000000,
        },
        {
          'کد WBS': '02',
          'کد مرکز هزینه (CBS)': '02',
          'عنوان بسته کاری': 'تاسیسات مکانیکال و الکتریکال (سرفصل)',
          'نوع هزینه': 'پیمانکاری جزء',
          'واحد': 'بسته کاری',
          'مقدار': 1,
          'بهای واحد': 0,
          'بودجه مصوب': 0,
        },
        {
          'کد WBS': '02.01',
          'کد مرکز هزینه (CBS)': '02.01',
          'عنوان بسته کاری': 'اجرای سیستم تهویه، لوله‌کشی و برق قدرت',
          'نوع هزینه': 'پیمانکاری جزء',
          'واحد': 'بسته کاری',
          'مقدار': 1,
          'بهای واحد': 15000000000,
          'بودجه مصوب': 15000000000,
        },
      ];
      colWidths = [
        { wch: 12 }, { wch: 18 }, { wch: 46 }, { wch: 22 }, { wch: 14 }, { wch: 12 }, { wch: 18 }, { wch: 20 },
      ];
      guideRows = [
        { 'ستون': 'کد مرکز هزینه (CBS)', 'توضیح و مقادیر مجاز': 'برای ساختار درختی از کد نقطه‌ای استفاده کنید (مثل 01 برای سرفصل و 01.01 برای زیرمجموعه). مبلغ سرفصل خودکار از فرزندان جمع می‌شود.' },
        { 'ستون': 'نوع هزینه', 'توضیح و مقادیر مجاز': 'مقادیر مجاز: «مواد و مصالح» | «نیروی انسانی» | «ماشین‌آلات و تجهیزات» | «پیمانکاری جزء»' },
        { 'ستون': 'بودجه مصوب', 'توضیح و مقادیر مجاز': 'برای ردیف‌های سرفصل (دارای زیرمجموعه) مقدار 0 بگذارید تا دوبارشماری نشود.' },
      ];
    } else if (contractType === 'LUMP_SUM') {
      sheetName = 'مراحل_پرداخت_سرجمع';
      const sStart = basics.startDate || '1404/01/15';
      rows = [
        {
          'کد مرحله (Milestone)': 'M-01',
          'کد WBS': '01.01',
          'شرح مرحله کاری': 'تجهیز کارگاه و تصویب نقشه‌های اجرایی (Shop Drawings)',
          'درصد وزنی از کل قرارداد': 20,
          'تاریخ هدف': addWorkingDaysShamsi(sStart, 45, scheduleCalendarOptions),
          'شرط پرداخت': 'تایید صورت‌جلسه تجهیز کارگاه و نقشه‌های شاپ توسط مهندس مشاور',
        },
        {
          'کد مرحله (Milestone)': 'M-02',
          'کد WBS': '01.02',
          'شرح مرحله کاری': 'اتمام اسکلت، سقف‌ها و سفت‌کاری کامل',
          'درصد وزنی از کل قرارداد': 50,
          'تاریخ هدف': addWorkingDaysShamsi(sStart, 150, scheduleCalendarOptions),
          'شرط پرداخت': 'تایید آزمایش‌های کنترل کیفیت و تاییدیه RFI سازه',
        },
        {
          'کد مرحله (Milestone)': 'M-03',
          'کد WBS': '01.03',
          'شرح مرحله کاری': 'نصب تجهیزات، راه‌اندازی و تحویل موقت',
          'درصد وزنی از کل قرارداد': 30,
          'تاریخ هدف': basics.endDate || addWorkingDaysShamsi(sStart, 240, scheduleCalendarOptions),
          'شرط پرداخت': 'صدور صورت‌جلسه تحویل موقت و تحویل مستندات As-Built',
        },
      ];
      colWidths = [{ wch: 18 }, { wch: 12 }, { wch: 44 }, { wch: 22 }, { wch: 14 }, { wch: 46 }];
      guideRows = [
        { 'ستون': 'درصد وزنی از کل قرارداد', 'توضیح و مقادیر مجاز': 'مجموع درصد وزنی تمام مراحل پرداخت باید دقیقاً برابر ۱۰۰ باشد.' },
        { 'ستون': 'تاریخ هدف', 'توضیح و مقادیر مجاز': 'تاریخ شمسی به فرمت YYYY/MM/DD (مثال: 1404/06/15)' },
      ];
    } else {
      sheetName = 'بخش‌های_امانی_مدیریت_پیمان';
      rows = [
        {
          'کد بخش': 'SEC-01',
          'عنوان بخش اجرایی': 'خرید مصالح استراتژیک (میلگرد، سیمان، تجهیزات اصلی)',
          'دسته هزینه': 'مصالح و تجهیزات',
          'سقف بودجه برآوردی': 18000000000,
          'معاف از کارمزد': 'خیر',
        },
        {
          'کد بخش': 'SEC-02',
          'عنوان بخش اجرایی': 'دستمزد اجرا و قراردادهای پیمانکاری جزء سازه و تاسیسات',
          'دسته هزینه': 'نیروی انسانی و پیمانکاران جزء',
          'سقف بودجه برآوردی': 22000000000,
          'معاف از کارمزد': 'خیر',
        },
        {
          'کد بخش': 'SEC-03',
          'عنوان بخش اجرایی': 'هزینه‌های مستقیم کارفرما (عوارض شهرداری، انشعابات و بیمه مستقیم)',
          'دسته هزینه': 'ماشین‌آلات و تجهیز کارگاه',
          'سقف بودجه برآوردی': 5000000000,
          'معاف از کارمزد': 'بله',
        },
      ];
      colWidths = [{ wch: 14 }, { wch: 46 }, { wch: 28 }, { wch: 22 }, { wch: 16 }];
      guideRows = [
        { 'ستون': 'دسته هزینه', 'توضیح و مقادیر مجاز': 'مقادیر مجاز: «مصالح و تجهیزات» | «نیروی انسانی و پیمانکاران جزء» | «ماشین‌آلات و تجهیز کارگاه»' },
        { 'ستون': 'معاف از کارمزد', 'توضیح و مقادیر مجاز': '«بله» برای هزینه‌های مستقیم کارفرما که مشمول حق‌الزحمه مدیریت پیمان نیستند؛ در غیر این صورت «خیر».' },
      ];
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = colWidths;
    (ws as any)['!views'] = [{ rightToLeft: true }];

    const wsGuide = XLSX.utils.json_to_sheet(guideRows);
    wsGuide['!cols'] = [{ wch: 24 }, { wch: 85 }];
    (wsGuide as any)['!views'] = [{ rightToLeft: true }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.utils.book_append_sheet(wb, wsGuide, 'راهنمای_تکمیل');
    XLSX.writeFile(wb, `Template_${contractType || 'UNIT_PRICE'}_Estimate.xlsx`);
  };

  // Download Contract-Aware 2-Sheet RTL Excel Template for Step 3 (Standard MSP / P6 Baseline Schedule)
  const handleDownloadScheduleTemplate = () => {
    const startBase = basics.startDate || '1404/01/15';
    const d1End = addWorkingDaysShamsi(startBase, 30, scheduleCalendarOptions);
    const d2Start = addWorkingDaysShamsi(d1End, 1, scheduleCalendarOptions);
    const d2End = addWorkingDaysShamsi(d2Start, 75, scheduleCalendarOptions);
    const d3Start = addWorkingDaysShamsi(d2Start, 20, scheduleCalendarOptions);
    const d3End = addWorkingDaysShamsi(d3Start, 65, scheduleCalendarOptions);
    const mileDate = basics.endDate || d3End;

    // Pick realistic contract link codes based on actual Step 2 rows or contractType defaults
    const pickLink = (idx: number, fallback: string) => step2LinkableCodes[idx]?.code || fallback;
    const link1 =
      contractType === 'UNIT_PRICE'
        ? pickLink(0, '010101, 020202')
        : contractType === 'LUMP_SUM'
        ? pickLink(0, 'M-01')
        : contractType === 'COST_PLUS'
        ? pickLink(0, 'SEC-01')
        : pickLink(0, '01.01');
    const link2 =
      contractType === 'UNIT_PRICE'
        ? pickLink(1, '080105*')
        : contractType === 'LUMP_SUM'
        ? pickLink(1, 'M-02')
        : contractType === 'COST_PLUS'
        ? pickLink(1, 'SEC-02')
        : pickLink(1, '01.02');
    const link3 =
      contractType === 'UNIT_PRICE'
        ? pickLink(2, 'F-01')
        : contractType === 'LUMP_SUM'
        ? pickLink(2, 'M-03')
        : contractType === 'COST_PLUS'
        ? pickLink(2, 'SEC-03')
        : pickLink(2, '02.01');

    const rows = [
      {
        'کد فعالیت (Activity ID)': 'WBS-01',
        'کد ساختار شکست (WBS Code)': '01',
        'نام فعالیت': 'عملیات اجرایی اصلی پروژه (سرفصل WBS)',
        'نوع فعالیت': 'سرفصل',
        'مدت زمان (روز کاری)': diffWorkingDaysShamsi(startBase, d3End, scheduleCalendarOptions),
        'تاریخ شروع': startBase,
        'تاریخ پایان': d3End,
        'پیش‌نیازها (Predecessors)': '-',
        'قید زمانی (Constraint)': 'ASAP',
        'تاریخ قید': '',
        'نفر-ساعت (Man-Hours)': 0,
        'ضریب وزنی (Weight Factor)': 100,
        'کد اتصال به قرارداد (Linked Contract Code)': '',
      },
      {
        'کد فعالیت (Activity ID)': 'A1010',
        'کد ساختار شکست (WBS Code)': '01.01',
        'نام فعالیت': 'تجهیز کارگاه، نقشه‌های شاپ و عملیات خاکی',
        'نوع فعالیت': 'عادی',
        'مدت زمان (روز کاری)': 30,
        'تاریخ شروع': startBase,
        'تاریخ پایان': d1End,
        'پیش‌نیازها (Predecessors)': '-',
        'قید زمانی (Constraint)': 'SNET',
        'تاریخ قید': startBase,
        'نفر-ساعت (Man-Hours)': 1200,
        'ضریب وزنی (Weight Factor)': 20,
        'کد اتصال به قرارداد (Linked Contract Code)': link1,
      },
      {
        'کد فعالیت (Activity ID)': 'A1020',
        'کد ساختار شکست (WBS Code)': '01.02',
        'نام فعالیت': 'اجرای فونداسیون و اسکلت سازه اصلی',
        'نوع فعالیت': 'عادی',
        'مدت زمان (روز کاری)': 75,
        'تاریخ شروع': d2Start,
        'تاریخ پایان': d2End,
        'پیش‌نیازها (Predecessors)': 'A1010FS+2d',
        'قید زمانی (Constraint)': 'ASAP',
        'تاریخ قید': '',
        'نفر-ساعت (Man-Hours)': 4500,
        'ضریب وزنی (Weight Factor)': 50,
        'کد اتصال به قرارداد (Linked Contract Code)': link2,
      },
      {
        'کد فعالیت (Activity ID)': 'A1030',
        'کد ساختار شکست (WBS Code)': '01.03',
        'نام فعالیت': 'تاسیسات مکانیکال، الکتریکال و نازک‌کاری',
        'نوع فعالیت': 'عادی',
        'مدت زمان (روز کاری)': 65,
        'تاریخ شروع': d3Start,
        'تاریخ پایان': d3End,
        'پیش‌نیازها (Predecessors)': 'A1020SS+20d',
        'قید زمانی (Constraint)': 'ASAP',
        'تاریخ قید': '',
        'نفر-ساعت (Man-Hours)': 3100,
        'ضریب وزنی (Weight Factor)': 30,
        'کد اتصال به قرارداد (Linked Contract Code)': link3,
      },
      {
        'کد فعالیت (Activity ID)': 'M1040',
        'کد ساختار شکست (WBS Code)': '01.04',
        'نام فعالیت': 'تحویل موقت و پایان عملیات پیمان (مایلستون)',
        'نوع فعالیت': 'مایلستون',
        'مدت زمان (روز کاری)': 0,
        'تاریخ شروع': mileDate,
        'تاریخ پایان': mileDate,
        'پیش‌نیازها (Predecessors)': 'A1020FS, A1030FS',
        'قید زمانی (Constraint)': 'FNLT',
        'تاریخ قید': mileDate,
        'نفر-ساعت (Man-Hours)': 0,
        'ضریب وزنی (Weight Factor)': 0,
        'کد اتصال به قرارداد (Linked Contract Code)': contractType === 'LUMP_SUM' ? link3 : '',
      },
    ];

    const guideRows = [
      { 'ستون': 'کد ساختار شکست (WBS Code)', 'توضیح استاندارد MSP / Primavera P6': 'از کدگذاری نقطه‌ای (مثل 01 برای سرفصل و 01.01 برای فعالیت) استفاده کنید تا درخت WBS خودکار ساخته شود.' },
      { 'ستون': 'نوع فعالیت', 'توضیح استاندارد MSP / Primavera P6': 'مقادیر مجاز: «عادی» | «مایلستون» (مدت دقیقاً ۰ روز و تاریخ شروع = پایان) | «سرفصل» (جمع زیرمجموعه‌ها)' },
      { 'ستون': 'پیش‌نیازها (Predecessors)', 'توضیح استاندارد MSP / Primavera P6': 'پشتیبانی کامل از روابط FS, SS, FF, SF و Lag مثبت/منفی؛ مثال: A1010FS+2d یا چند پیش‌نیاز: A1010FS, A1020SS+10d' },
      { 'ستون': 'قید زمانی (Constraint)', 'توضیح استاندارد MSP / Primavera P6': 'مقادیر مجاز: ASAP (پیش‌فرض) | SNET (شروع نه زودتر از) | FNLT (پایان نه دیرتر از) | MSO (شروع اجباری در) | MFO (پایان اجباری در)' },
      { 'ستون': 'ضریب وزنی (Weight Factor)', 'توضیح استاندارد MSP / Primavera P6': 'مجموع ضریب وزنی فعالیت‌های برگ (غیرسرفصل) باید ۱۰۰٪ باشد. وزن سرفصل‌ها خودکار جمع می‌شود.' },
      { 'ستون': 'کد اتصال به قرارداد', 'توضیح استاندارد MSP / Primavera P6': 'کد متناظر از برآورد گام ۲ (برای اتصال همزمان چند کد فهرست‌بها از کاما استفاده کنید: 010101, 020202).' },
    ];

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 15 }, { wch: 16 }, { wch: 40 }, { wch: 12 }, { wch: 16 },
      { wch: 13 }, { wch: 13 }, { wch: 22 }, { wch: 14 }, { wch: 13 },
      { wch: 14 }, { wch: 14 }, { wch: 24 },
    ];
    (ws as any)['!views'] = [{ rightToLeft: true }];

    const wsGuide = XLSX.utils.json_to_sheet(guideRows);
    wsGuide['!cols'] = [{ wch: 26 }, { wch: 90 }];
    (wsGuide as any)['!views'] = [{ rightToLeft: true }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'برنامه_زمانبندی_مبنا');
    XLSX.utils.book_append_sheet(wb, wsGuide, 'راهنمای_تکمیل');
    XLSX.writeFile(wb, `Template_${contractType || 'Standard'}_Schedule.xlsx`);
  };

  // Parse Uploaded Excel File & Trigger Smart Column Mapper if headers don't match 100%
  const handleExcelUpload = (file: File, targetStep: 'ESTIMATE' | 'SCHEDULE') => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rawRows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1 });
        if (!rawRows || rawRows.length < 2) return;

        const headers = (rawRows[0] || []).map((h: any, idx: number) =>
          toEnglishDigits(String(h || `ستون ${idx + 1}`))
            .replace(/ي/g, 'ی')
            .replace(/ك/g, 'ک')
            .replace(/\u200c/g, ' ')
            .trim()
        );
        const dataRows = rawRows.slice(1).filter((r) => Array.isArray(r) && r.some((c) => c !== undefined && c !== null && String(c).trim() !== ''));

        let fieldDefs: { key: string; label: string; keywords: string[]; optional?: boolean }[] = [];
        if (targetStep === 'ESTIMATE') {
          if (contractType === 'UNIT_PRICE') {
            fieldDefs = [
              { key: 'discipline', label: 'رشته', keywords: ['رشته', 'دفترچه', 'discipline'] },
              { key: 'rowCode', label: 'کد ردیف', keywords: ['کد ردیف', 'شماره ردیف', 'کد فهرست', 'شماره فهرست', 'کد', 'ردیف', 'code', 'item'] },
              { key: 'description', label: 'شرح آیتم', keywords: ['شرح آیتم', 'شرح', 'عنوان', 'description'] },
              { key: 'itemType', label: 'نوع ردیف (پایه/ستاره‌دار/فاکتوری)', keywords: ['نوع ردیف', 'نوع آیتم', 'نوع', 'item type', 'type'], optional: true },
              { key: 'unitPrice', label: 'بهای واحد', keywords: ['بهای واحد', 'قیمت واحد', 'مبلغ واحد', 'بها', 'فی', 'قیمت', 'rate', 'unit price', 'price'] },
              { key: 'unit', label: 'واحد', keywords: ['واحد سنجش', 'واحد', 'unit'] },
              { key: 'quantity', label: 'مقدار اولیه', keywords: ['مقدار اولیه', 'مقدار', 'حجم', 'احجام', 'qty', 'quantity'] },
            ];
          } else if (contractType === 'CBS') {
            fieldDefs = [
              { key: 'wbsCode', label: 'کد WBS', keywords: ['کد wbs', 'wbs'] },
              { key: 'cbsCode', label: 'کد مرکز هزینه (CBS)', keywords: ['کد مرکز هزینه', 'cbs', 'کد هزینه', 'کد'] },
              { key: 'workPackageTitle', label: 'عنوان بسته کاری', keywords: ['عنوان بسته کاری', 'عنوان', 'شرح', 'بسته کاری'] },
              { key: 'costType', label: 'نوع هزینه', keywords: ['نوع هزینه', 'نوع', 'منبع'] },
              { key: 'unit', label: 'واحد', keywords: ['واحد سنجش', 'واحد', 'unit'], optional: true },
              { key: 'quantity', label: 'مقدار', keywords: ['مقدار', 'حجم', 'تعداد', 'qty', 'quantity'], optional: true },
              { key: 'unitPrice', label: 'بهای واحد', keywords: ['بهای واحد', 'نرخ واحد', 'فی', 'unit price'], optional: true },
              { key: 'approvedBudget', label: 'بودجه مصوب', keywords: ['بودجه مصوب', 'بودجه', 'مبلغ', 'budget', 'amount'] },
            ];
          } else if (contractType === 'LUMP_SUM') {
            fieldDefs = [
              { key: 'milestoneCode', label: 'کد مرحله (Milestone)', keywords: ['کد مرحله', 'milestone', 'کد'] },
              { key: 'wbsCode', label: 'کد WBS', keywords: ['کد wbs', 'wbs'], optional: true },
              { key: 'description', label: 'شرح مرحله کاری', keywords: ['شرح مرحله', 'شرح', 'عنوان'] },
              { key: 'weightPercent', label: 'درصد وزنی از کل قرارداد', keywords: ['درصد وزنی', 'وزن', 'درصد', 'weight'] },
              { key: 'targetDate', label: 'تاریخ هدف', keywords: ['تاریخ هدف', 'تاریخ', 'target date'], optional: true },
              { key: 'paymentCondition', label: 'شرط پرداخت', keywords: ['شرط پرداخت', 'شرط', 'تحویل'] },
            ];
          } else {
            fieldDefs = [
              { key: 'sectionCode', label: 'کد بخش', keywords: ['کد بخش', 'کد', 'code'] },
              { key: 'sectionTitle', label: 'عنوان بخش اجرایی', keywords: ['عنوان بخش', 'عنوان', 'شرح'] },
              { key: 'costCategory', label: 'دسته هزینه', keywords: ['دسته هزینه', 'دسته', 'نوع هزینه', 'category'], optional: true },
              { key: 'estimatedCeiling', label: 'سقف بودجه برآوردی', keywords: ['سقف بودجه', 'بودجه', 'سقف', 'مبلغ'] },
              { key: 'isFeeExempt', label: 'معاف از کارمزد', keywords: ['معاف', 'کارمزد', 'exempt'], optional: true },
            ];
          }
        } else {
          fieldDefs = [
            { key: 'activityId', label: 'کد فعالیت (Activity ID)', keywords: ['کد فعالیت', 'activity id', 'شناسه'] },
            { key: 'wbsCode', label: 'کد ساختار شکست (WBS Code)', keywords: ['کد ساختار شکست', 'wbs'] },
            { key: 'name', label: 'نام فعالیت', keywords: ['نام فعالیت', 'شرح', 'عنوان', 'activity name'] },
            { key: 'activityType', label: 'نوع فعالیت (عادی / مایلستون / سرفصل)', keywords: ['نوع فعالیت', 'نوع', 'type'] },
            { key: 'durationDays', label: 'مدت زمان (روز کاری)', keywords: ['مدت زمان', 'مدت', 'روز', 'duration'] },
            { key: 'startDate', label: 'تاریخ شروع', keywords: ['تاریخ شروع', 'شروع', 'start'] },
            { key: 'endDate', label: 'تاریخ پایان', keywords: ['تاریخ پایان', 'پایان', 'finish', 'end'] },
            { key: 'predecessors', label: 'پیش‌نیازها (Predecessors)', keywords: ['پیشنیاز', 'پیش‌نیاز', 'predecessor'] },
            { key: 'constraintType', label: 'قید زمانی (Constraint)', keywords: ['قید زمانی', 'قید', 'constraint'], optional: true },
            { key: 'constraintDate', label: 'تاریخ قید', keywords: ['تاریخ قید', 'constraint date'], optional: true },
            { key: 'manHours', label: 'نفر-ساعت (Man-Hours)', keywords: ['نفر ساعت', 'نفر-ساعت', 'man-hours', 'manhours', 'work'], optional: true },
            { key: 'weightFactor', label: 'ضریب وزنی (Weight Factor)', keywords: ['ضریب وزنی', 'وزن', 'weight'] },
            { key: 'linkedContractCode', label: 'کد اتصال به قرارداد', keywords: ['کد اتصال', 'قرارداد', 'cbs', 'linked'] },
          ];
        }

        const autoMap: Record<string, number> = {};
        const usedCols = new Set<number>();
        let requiredMatched = 0;
        const requiredCount = fieldDefs.filter((f) => !f.optional).length;

        fieldDefs.forEach((fd, fdIdx) => {
          const matchedCol = headers.findIndex((h, colIdx) => {
            if (usedCols.has(colIdx)) return false;
            const low = h.toLowerCase();
            if (fd.key === 'unit' && (low.includes('بها') || low.includes('قیمت') || low.includes('مبلغ') || low.includes('فی'))) {
              return false;
            }
            if (fd.key === 'constraintType' && low.includes('تاریخ')) {
              return false;
            }
            return fd.keywords.some((kw) => low.includes(kw.toLowerCase()));
          });
          if (matchedCol !== -1) {
            autoMap[fd.key] = matchedCol;
            usedCols.add(matchedCol);
            if (!fd.optional) requiredMatched++;
          } else {
            autoMap[fd.key] = fd.optional ? -1 : Math.min(fdIdx, headers.length - 1);
          }
        });

        if (requiredMatched < requiredCount) {
          setColMapModal({
            isOpen: true,
            targetStep,
            excelHeaders: headers,
            rawRows: dataRows,
            fieldDefs: fieldDefs.map((f) => ({ key: f.key, label: f.label })),
            selectedMap: autoMap,
          });
        } else {
          applyMappedExcelRows(targetStep, dataRows, autoMap);
        }
      } catch (err) {
        console.error('Excel read error:', err);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const applyMappedExcelRows = (
    targetStep: 'ESTIMATE' | 'SCHEDULE',
    dataRows: any[][],
    colMap: Record<string, number>
  ) => {
    const getCell = (r: any[], key: string) => {
      const idx = colMap[key];
      return idx !== undefined && idx >= 0 ? r[idx] : undefined;
    };

    if (targetStep === 'ESTIMATE') {
      if (contractType === 'UNIT_PRICE') {
        const parsed: UnitPriceEstimateRow[] = dataRows.map((r, i) => {
          const rawCode = toEnglishDigits(String(getCell(r, 'rowCode') || `01010${i + 1}`).trim());
          const digits = rawCode.replace(/[^0-9]/g, '');
          const code = digits.length === 5 && !rawCode.includes('*') ? digits.padStart(6, '0') : rawCode;
          const chCode = extractChapterCodeFromRowCode(code);
          const rawType = String(getCell(r, 'itemType') || '').trim().toLowerCase();
          const itemType: 'NORMAL' | 'STARRED' | 'INVOICE' =
            rawType.includes('فاکتور') || rawType.includes('invoice')
              ? 'INVOICE'
              : rawType.includes('ستاره') || rawType.includes('star') || code.includes('*')
              ? 'STARRED'
              : 'NORMAL';
          return {
            id: `up_imp_${Date.now()}_${i}`,
            discipline: String(getCell(r, 'discipline') || 'ابنیه').trim(),
            chapter: chCode ? `فصل ${chCode}` : '',
            rowCode: code,
            description: String(getCell(r, 'description') || `آیتم فهرست‌بها ${i + 1}`).trim(),
            unit: String(getCell(r, 'unit') || 'مترمکعب').trim(),
            quantity: parseNumeric(getCell(r, 'quantity'), 1),
            unitPrice: parseNumeric(getCell(r, 'unitPrice'), 0),
            itemType,
          };
        });
        if (parsed.length > 0) setUnitPriceRows(parsed);
      } else if (contractType === 'CBS') {
        const normalizeCbsCostType = (raw: string): CbsEstimateRow['costType'] => {
          const s = raw.replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();
          if (s.includes('انسانی') || s.includes('کارگر') || s.includes('دستمزد')) return 'نیروی انسانی';
          if (s.includes('ماشین') || s.includes('تجهیز')) return 'ماشین‌آلات و تجهیزات';
          if (s.includes('پیمانکار')) return 'پیمانکاری جزء';
          return 'مواد و مصالح';
        };
        const parsed: CbsEstimateRow[] = dataRows.map((r, i) => {
          const qty = parseNumeric(getCell(r, 'quantity'), 1) || 1;
          const uPrice = parseNumeric(getCell(r, 'unitPrice'), 0);
          const rawBudget = parseNumeric(getCell(r, 'approvedBudget'), 0);
          const budget = rawBudget > 0 ? rawBudget : qty * uPrice;
          return {
            id: `cbs_imp_${Date.now()}_${i}`,
            wbsCode: String(getCell(r, 'wbsCode') || `01.0${i + 1}`).trim(),
            cbsCode: String(getCell(r, 'cbsCode') || `01.0${i + 1}`).trim(),
            workPackageTitle: String(getCell(r, 'workPackageTitle') || `بسته کاری ${i + 1}`).trim(),
            costType: normalizeCbsCostType(String(getCell(r, 'costType') || 'مواد و مصالح')),
            unit: String(getCell(r, 'unit') || 'بسته کاری').trim(),
            quantity: qty,
            unitPrice: uPrice > 0 ? uPrice : (qty > 0 ? Math.round(budget / qty) : budget),
            approvedBudget: budget,
          };
        });
        if (parsed.length > 0) setCbsRows(parsed);
      } else if (contractType === 'LUMP_SUM') {
        const parsed: LumpSumMilestoneRow[] = dataRows.map((r, i) => ({
          id: `ls_imp_${Date.now()}_${i}`,
          milestoneCode: String(getCell(r, 'milestoneCode') || `M-0${i + 1}`).trim(),
          wbsCode: String(getCell(r, 'wbsCode') || '').trim() || undefined,
          description: String(getCell(r, 'description') || `مرحله پرداخت ${i + 1}`).trim(),
          weightPercent: parseNumeric(getCell(r, 'weightPercent'), 0),
          targetDate: toEnglishDigits(String(getCell(r, 'targetDate') || '').trim()) || undefined,
          paymentCondition: String(getCell(r, 'paymentCondition') || 'تایید دستگاه نظارت').trim(),
        }));
        if (parsed.length > 0) setLumpSumRows(parsed);
      } else {
        const normalizeCostCat = (raw: string): CostPlusSectionRow['costCategory'] => {
          const s = raw.replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();
          if (s.includes('مصالح') || s.includes('تجهیزات') && !s.includes('ماشین')) return 'مصالح و تجهیزات';
          if (s.includes('ماشین') || s.includes('کارگاه')) return 'ماشین‌آلات و تجهیز کارگاه';
          return 'نیروی انسانی و پیمانکاران جزء';
        };
        const parsed: CostPlusSectionRow[] = dataRows.map((r, i) => {
          const exemptRaw = String(getCell(r, 'isFeeExempt') || '').trim().toLowerCase();
          const isFeeExempt =
            exemptRaw === 'بله' ||
            exemptRaw === 'معاف' ||
            exemptRaw === 'yes' ||
            exemptRaw === 'true' ||
            exemptRaw === '1';
          return {
            id: `cp_imp_${Date.now()}_${i}`,
            sectionCode: String(getCell(r, 'sectionCode') || `SEC-0${i + 1}`).trim(),
            sectionTitle: String(getCell(r, 'sectionTitle') || `بخش اجرایی ${i + 1}`).trim(),
            costCategory: normalizeCostCat(String(getCell(r, 'costCategory') || '')),
            estimatedCeiling: parseNumeric(getCell(r, 'estimatedCeiling'), 0),
            isFeeExempt,
          };
        });
        if (parsed.length > 0) setCostPlusRows(parsed);
      }
    } else {
      pushScheduleUndo();
      const parsed: ScheduleActivityRow[] = dataRows.map((r, i) => {
        const rawType = String(getCell(r, 'activityType') || '').trim().toLowerCase();
        const isSummary = rawType.includes('سرفصل') || rawType.includes('summary') || rawType.includes('wbs');
        const isMilestone = !isSummary && (rawType.includes('مایلستون') || rawType.includes('milestone'));
        const sDate = toEnglishDigits(String(getCell(r, 'startDate') || basics.startDate || '1404/01/15').trim());
        const dur = isMilestone ? 0 : Math.max(1, parseNumeric(getCell(r, 'durationDays'), 15));
        const eDateRaw = toEnglishDigits(String(getCell(r, 'endDate') || '').trim());
        const eDate = isMilestone
          ? sDate
          : eDateRaw || addWorkingDaysShamsi(sDate, dur, scheduleCalendarOptions);

        const rawCstr = String(getCell(r, 'constraintType') || '').trim().toUpperCase();
        const validConstraints = ['ASAP', 'SNET', 'FNLT', 'MSO', 'MFO'] as const;
        const constraintType = (validConstraints as readonly string[]).includes(rawCstr)
          ? (rawCstr as ScheduleActivityRow['constraintType'])
          : 'ASAP';
        const constraintDate =
          constraintType !== 'ASAP'
            ? toEnglishDigits(String(getCell(r, 'constraintDate') || sDate).trim())
            : undefined;
        const manHours = parseNumeric(getCell(r, 'manHours'), 0);

        return {
          id: `sch_imp_${Date.now()}_${i}`,
          activityId: String(getCell(r, 'activityId') || `A${1010 + i * 10}`).trim(),
          wbsCode: String(getCell(r, 'wbsCode') || `01.${String(i + 1).padStart(2, '0')}`).trim(),
          name: String(getCell(r, 'name') || `فعالیت ${i + 1}`).trim(),
          activityType: isMilestone ? 'MILESTONE' : 'NORMAL',
          durationDays: dur,
          startDate: sDate,
          endDate: eDate,
          predecessors: String(getCell(r, 'predecessors') || '-').trim(),
          weightFactor: parseNumeric(getCell(r, 'weightFactor'), 0),
          linkedContractCode: String(getCell(r, 'linkedContractCode') || '').trim(),
          constraintType,
          constraintDate,
          manHours: manHours > 0 ? Math.round(manHours) : undefined,
          isSummary,
        };
      });
      if (parsed.length > 0) {
        const rolled = rollupSummaryRowsList(parsed);
        setScheduleRows(rolled);
        setMspImportFeedback({
          type: 'success',
          message: `${rolled.length} ردیف زمان‌بندی از فایل اکسل مطابق تقویم کاری بارگذاری شد.`,
        });
      }
    }
    setColMapModal((prev) => ({ ...prev, isOpen: false }));
  };

  // Print Official A4 Contract Preview in Step 4 using the unified Circular 5490 / 4311 official datasheet engine
  const handlePrintWizardPreview = () => {
    const previewInitialBudget =
      Number(basics.initialAmount) > 0
        ? Number(basics.initialAmount)
        : Number(estimateSummary.finalTotal) || 0;
    const previewDuration = Math.max(1, shamsiDiffDays(basics.startDate, basics.endDate) || 365);

    const previewCbsRollup =
      contractType === 'CBS'
        ? rollupHierarchyAmounts(
            cbsRows.map((r) => ({ ...r, cbsCode: r.cbsCode || r.wbsCode || '' })),
            (r) => Number(r.approvedBudget) || 0,
          )
        : null;

    const previewFinancialCbs: CbsMappingItem[] =
      contractType === 'CBS'
        ? cbsRows.map((r, idx) => {
            const hInfo = previewCbsRollup?.hierarchy[idx];
            const isSummary = Boolean(hInfo && !hInfo.isLeaf && hInfo.childIndices.length > 0);
            const effBudget = previewCbsRollup?.effectiveAmounts[idx] ?? (Number(r.approvedBudget) || 0);
            const denom = previewCbsRollup?.leafTotal || previewInitialBudget || 1;
            const wt = denom > 0 ? Number(((effBudget / denom) * 100).toFixed(2)) : 0;
            return {
              cbsCode: r.cbsCode || r.wbsCode || `CBS-${idx + 1}`,
              wbsCode: r.wbsCode || r.cbsCode || `CBS-${idx + 1}`,
              description: r.workPackageTitle || `بسته ${idx + 1}`,
              costCategory: r.costType || undefined,
              unit: isSummary ? 'سرفصل' : r.unit || 'بسته',
              quantity: isSummary ? 1 : Number(r.quantity || 1),
              unitPrice: isSummary ? effBudget : Number(r.unitPrice || effBudget),
              allocatedAmount: effBudget,
              weightPercent: wt,
              financialWeightPercent: wt,
              isSummary,
              baselineStartDate: basics.startDate,
              baselineEndDate: basics.endDate,
              durationDays: previewDuration,
            };
          })
        : contractType === 'LUMP_SUM'
          ? (() => {
              const lsTotalWeight = lumpSumRows.reduce((s, r) => s + (Number(r.weightPercent) || 0), 0);
              const absorbRem = lumpSumRows.length > 0 && Math.abs(lsTotalWeight - 100) <= 0.01;
              let runningAmt = 0;
              return lumpSumRows.map((r, idx) => {
                const isLast = idx === lumpSumRows.length - 1;
                const amt =
                  isLast && absorbRem
                    ? Math.max(0, previewInitialBudget - runningAmt)
                    : Math.round((previewInitialBudget * (Number(r.weightPercent) || 0)) / 100);
                runningAmt += amt;
                return {
                  cbsCode: r.milestoneCode || `M-0${idx + 1}`,
                  wbsCode: r.wbsCode ? String(r.wbsCode).trim() : undefined,
                  targetDate: r.targetDate ? String(r.targetDate).trim() : undefined,
                  description: r.description || `مرحله ${idx + 1}`,
                  milestoneCondition: r.paymentCondition || '',
                  unit: 'مرحله (Milestone)',
                  quantity: 1,
                  unitPrice: amt,
                  allocatedAmount: amt,
                  weightPercent: Number(r.weightPercent) || 0,
                  financialWeightPercent: Number(r.weightPercent) || 0,
                  baselineStartDate: basics.startDate,
                  baselineEndDate: r.targetDate || basics.endDate,
                  durationDays: 0,
                  activityType: 'MILESTONE' as const,
                };
              });
            })()
          : contractType === 'COST_PLUS'
            ? (() => {
                const cpDirectTotal = costPlusRows.reduce((s, r) => s + Math.max(0, Number(r.estimatedCeiling) || 0), 0);
                let runningW = 0;
                return costPlusRows.map((r, idx) => {
                  const isLast = idx === costPlusRows.length - 1;
                  const feePct = getCostPlusRowFeePct(r);
                  const directCost = Math.round(Math.max(0, Number(r.estimatedCeiling) || 0));
                  const amtWithFee = Math.round(directCost * (1 + feePct / 100));
                  const wt =
                    cpDirectTotal > 0
                      ? isLast
                        ? Number(Math.max(0, 100 - runningW).toFixed(2))
                        : Number(((directCost / cpDirectTotal) * 100).toFixed(2))
                      : 0;
                  runningW += wt;
                  return {
                    cbsCode: r.sectionCode || `SEC-0${idx + 1}`,
                    description: r.sectionTitle || `بخش ${idx + 1}`,
                    costCategory: r.costCategory || 'نیروی انسانی و پیمانکاران جزء',
                    costPlusFeePercent: feePct,
                    isFeeExempt: Boolean(r.isFeeExempt),
                    estimatedCeiling: directCost,
                    directCostAmount: directCost,
                    allocatedAmountWithFee: amtWithFee,
                    costPlusBudgetMode: 'DIRECT_COST' as const,
                    unit: 'سقف بودجه بخش',
                    quantity: 1,
                    unitPrice: directCost,
                    allocatedAmount: directCost,
                    weightPercent: wt,
                    financialWeightPercent: wt,
                    baselineStartDate: basics.startDate,
                    baselineEndDate: basics.endDate,
                    durationDays: previewDuration,
                  };
                });
              })()
            : [];

    const previewWbsMapping: CbsMappingItem[] = scheduleRows.map((s, idx) => ({
      cbsCode: s.wbsCode || s.activityId || `WBS-${idx + 1}`,
      wbsCode: s.wbsCode || s.activityId || `WBS-${idx + 1}`,
      activityId: s.activityId,
      description: s.name || `فعالیت ${idx + 1}`,
      weightPercent: Number(s.weightFactor) || 0,
      allocatedAmount: Math.round(((Number(s.weightFactor) || 0) / 100) * previewInitialBudget),
      baselineStartDate: s.startDate || basics.startDate,
      baselineEndDate: s.endDate || basics.endDate,
      durationDays: Number(s.durationDays) || 1,
      predecessorCodes: s.predecessors || '',
      linkedContractCode: s.linkedContractCode || '',
      isSummary: s.isSummary,
    }));

    const previewProject: Project = {
      id: editingProject ? String(editingProject.id) : `preview_${Date.now()}`,
      title: basics.title || 'پیش‌نویس پیمان',
      contractNumber: basics.number || 'DRAFT',
      contractType: (contractType || 'UNIT_PRICE') as ContractType,
      status: (basics.status as any) || 'DRAFT',
      approvalStatus: editingProject?.approvalStatus || 'PENDING_APPROVAL',
      employerName: basics.employer || '—',
      contractorName: basics.contractor || '—',
      consultantName: basics.consultant || '—',
      employerOrgId: basics.employerOrgId || undefined,
      contractorOrgId: basics.contractorOrgId || undefined,
      consultantOrgId: basics.consultantOrgId || undefined,
      issueDate: basics.issueDate || basics.startDate,
      siteDeliveryDate: basics.siteDeliveryDate || basics.startDate,
      startDate: basics.startDate,
      endDate: basics.endDate,
      location: basics.location || '',
      projectType: basics.projectType || '',
      initialBudget: previewInitialBudget,
      baseBudget: estimateSummary.baseSum > 0 ? estimateSummary.baseSum : previewInitialBudget,
      currency: (basics.currency as any) || 'ریال',
      paymentTerms: basics.paymentTerms || '',
      guaranteePeriodMonths:
        basics.guaranteePeriodMonths !== '' && !Number.isNaN(Number(basics.guaranteePeriodMonths))
          ? Number(basics.guaranteePeriodMonths)
          : 12,
      advancePaymentPercent:
        basics.advancePaymentPercent !== '' && !Number.isNaN(Number(basics.advancePaymentPercent))
          ? Number(basics.advancePaymentPercent)
          : 0,
      advancePaymentAmount: Math.round(
        (previewInitialBudget * (Number(basics.advancePaymentPercent) || 0)) / 100,
      ),
      advancePaymentDeductionPercent:
        basics.advancePaymentDeductionPercent !== '' && !Number.isNaN(Number(basics.advancePaymentDeductionPercent))
          ? Number(basics.advancePaymentDeductionPercent)
          : Number(basics.advancePaymentPercent) || 0,
      goodPerformanceRetentionPercent:
        basics.goodPerformanceRetentionPercent !== '' && !Number.isNaN(Number(basics.goodPerformanceRetentionPercent))
          ? Number(basics.goodPerformanceRetentionPercent)
          : 10,
      insurancePercent:
        basics.insurancePercent !== '' && !Number.isNaN(Number(basics.insurancePercent))
          ? Number(basics.insurancePercent)
          : 5,
      taxPercent:
        basics.taxPercent !== '' && !Number.isNaN(Number(basics.taxPercent))
          ? Number(basics.taxPercent)
          : 3,
      isTaxExempt: Boolean(basics.isTaxExempt),
      includeVat: Boolean(basics.includeVat),
      vatPercent: basics.includeVat
        ? basics.vatPercent !== '' && !Number.isNaN(Number(basics.vatPercent))
          ? Number(basics.vatPercent)
          : 10
        : 0,
      materialsOnSitePercent:
        basics.materialsOnSitePercent !== '' && !Number.isNaN(Number(basics.materialsOnSitePercent))
          ? Number(basics.materialsOnSitePercent)
          : 70,
      adjustmentBaseQuarter: adjustmentBaseQuarter || undefined,
      adjustmentBaseYear: adjustmentBaseYear || undefined,
      bidSubmissionDate: bidSubmissionDate || undefined,
      adjustmentPeriod:
        contractType === 'CBS' && basics.cbsIsAdjustable
          ? cbsAdjustmentIndexType === 'FORMULA_BASED'
            ? `تعدیل فرمولی EPC (نشریه ۵۴۹۰)${cbsAdjustmentFormulaNotes ? ` - ${cbsAdjustmentFormulaNotes}` : ''}`
            : `تعدیل شاخصی EPC (نشریه ۵۴۹۰)${adjustmentBaseQuarter && adjustmentBaseYear ? ` - مبنا: ${adjustmentBaseQuarter} ${adjustmentBaseYear}` : ''}`
          : contractType === 'UNIT_PRICE'
            ? `سه ماهه (شاخص تعدیل فهرست‌بها${adjustmentBaseQuarter && adjustmentBaseYear ? ` - مبنا: ${adjustmentBaseQuarter} ${adjustmentBaseYear}` : ''})`
            : contractType === 'LUMP_SUM' && lumpSumAdjustmentType !== 'FIXED_NO_ADJUSTMENT'
              ? `${lumpSumAdjustmentType === 'INDEX_BASED' ? 'تعدیل سرجمع بر اساس شاخص کل' : 'تعدیل سرجمع فرمولی'}${adjustmentBaseQuarter && adjustmentBaseYear ? ` - مبنا: ${adjustmentBaseQuarter} ${adjustmentBaseYear}` : ''}`
              : 'فاقد تعدیل',
      lumpSumTerms:
        contractType === 'LUMP_SUM'
          ? {
              variationValuationBasis: lumpSumValuationBasis,
              variationReferencePriceList: lumpSumRefPriceList.trim() || undefined,
              variationPlusMinusPercent: Number(lumpSumVariationPlusMinusPct) || 0,
              variationCoefficient:
                lumpSumVariationCoeff !== '' && !Number.isNaN(Number(lumpSumVariationCoeff))
                  ? Number(lumpSumVariationCoeff)
                  : 1,
              maxVariationCeilingPercent: Number(lumpSumMaxVariationPct) || 0,
              adjustmentType: lumpSumAdjustmentType,
              adjustmentFormulaNotes:
                lumpSumAdjustmentType === 'FORMULA_BASED' && lumpSumAdjustmentFormulaNotes.trim()
                  ? lumpSumAdjustmentFormulaNotes.trim()
                  : undefined,
              adjustmentFixedCoeff:
                lumpSumAdjustmentType === 'FORMULA_BASED' &&
                lumpSumAdjFixedCoeff !== '' &&
                !Number.isNaN(Number(lumpSumAdjFixedCoeff))
                  ? Math.max(0, Math.min(1, Number(lumpSumAdjFixedCoeff)))
                  : undefined,
              adjustmentDefaultCoeff:
                lumpSumAdjustmentType !== 'FIXED_NO_ADJUSTMENT' &&
                lumpSumAdjDefaultCoeff !== '' &&
                !Number.isNaN(Number(lumpSumAdjDefaultCoeff))
                  ? Math.max(0.01, Math.min(1, Number(lumpSumAdjDefaultCoeff)))
                  : undefined,
              hasForeignCurrencyPortion: Boolean(lumpSumHasForeignCurrency),
              foreignCurrencyCode: lumpSumHasForeignCurrency
                ? lumpSumForeignCurrencyCode.trim() || 'EUR'
                : undefined,
              foreignCurrencyPortionPercent:
                lumpSumHasForeignCurrency &&
                lumpSumForeignPortionPct !== '' &&
                !Number.isNaN(Number(lumpSumForeignPortionPct))
                  ? Math.max(0, Math.min(100, Number(lumpSumForeignPortionPct)))
                  : undefined,
              baseExchangeRate:
                lumpSumHasForeignCurrency &&
                lumpSumBaseExchangeRate !== '' &&
                Number(lumpSumBaseExchangeRate) > 0
                  ? Number(lumpSumBaseExchangeRate)
                  : undefined,
              milestonePaymentPolicy: lumpSumMilestonePolicy.trim() || undefined,
            }
          : undefined,
      costPlusTerms:
        contractType === 'COST_PLUS'
          ? {
              feeModel: (costPlusFeeModel as any) || 'FLAT_PERCENT',
              baseManagementFeePercent: Number(managementFeePercent) || 0,
              materialsFeePercent: Number(materialsFeePercent) || Number(managementFeePercent) || 0,
              laborSubcontractorFeePercent: Number(laborFeePercent) || Number(managementFeePercent) || 0,
              machineryEquipmentFeePercent: Number(machineryFeePercent) || Number(managementFeePercent) || 0,
              fixedMonthlyFeeAmount: Number(fixedMonthlyFeeAmount) || undefined,
              revolvingFundAmount: Number(revolvingFundAmount) || 0,
              revolvingFundReplenishPercent:
                costPlusRevolvingReplenishPct !== '' && !Number.isNaN(Number(costPlusRevolvingReplenishPct))
                  ? Number(costPlusRevolvingReplenishPct)
                  : 70,
              gmpCeiling: Number(costPlusGmpCeiling) || undefined,
              deductionsOnFeeOnly: Boolean(costPlusDeductionsOnFeeOnly),
              reimbursableCostsPolicy: costPlusReimbursablePolicy.trim() || undefined,
              nonReimbursableCostsPolicy: costPlusNonReimbursablePolicy.trim() || undefined,
            }
          : undefined,
      cbsTerms:
        contractType === 'CBS'
          ? {
              isAdjustable: Boolean(basics.cbsIsAdjustable),
              adjustmentIndexType: basics.cbsIsAdjustable
                ? cbsAdjustmentIndexType === 'FIXED_NO_ADJUSTMENT'
                  ? 'INDEX_BASED'
                  : cbsAdjustmentIndexType
                : 'FIXED_NO_ADJUSTMENT',
              maxVariationCeilingPercent: Number.isFinite(Number(cbsMaxVariationCeilingPct))
                ? Math.max(0, Number(cbsMaxVariationCeilingPct))
                : 20,
              adjustmentFormulaNotes: cbsAdjustmentFormulaNotes.trim() || undefined,
              engineeringInsurancePercent:
                cbsEngineeringInsurancePct !== '' && !Number.isNaN(Number(cbsEngineeringInsurancePct))
                  ? Number(cbsEngineeringInsurancePct)
                  : undefined,
              procurementInsurancePercent:
                cbsProcurementInsurancePct !== '' && !Number.isNaN(Number(cbsProcurementInsurancePct))
                  ? Number(cbsProcurementInsurancePct)
                  : undefined,
              constructionInsurancePercent:
                cbsConstructionInsurancePct !== '' && !Number.isNaN(Number(cbsConstructionInsurancePct))
                  ? Number(cbsConstructionInsurancePct)
                  : undefined,
              liquidatedDamagesCapPercent:
                cbsLiquidatedDamagesCapPct !== '' && !Number.isNaN(Number(cbsLiquidatedDamagesCapPct))
                  ? Number(cbsLiquidatedDamagesCapPct)
                  : 10,
              hasForeignCurrencyPortion: Boolean(cbsHasForeignCurrency),
              foreignCurrencyCode: cbsHasForeignCurrency ? cbsForeignCurrencyCode || 'EUR' : undefined,
              baseExchangeRate:
                cbsHasForeignCurrency && cbsBaseExchangeRate !== '' && Number(cbsBaseExchangeRate) > 0
                  ? Number(cbsBaseExchangeRate)
                  : undefined,
              foreignCurrencyPortionPercent:
                cbsHasForeignCurrency && cbsForeignPortionPct !== '' && !Number.isNaN(Number(cbsForeignPortionPct))
                  ? Math.max(0, Math.min(100, Number(cbsForeignPortionPct)))
                  : undefined,
              adjustmentFixedCoeff:
                cbsAdjFixedCoeff !== '' && !Number.isNaN(Number(cbsAdjFixedCoeff))
                  ? Math.max(0, Math.min(1, Number(cbsAdjFixedCoeff)))
                  : undefined,
              adjustmentEngWeight:
                cbsAdjEngWeight !== '' && !Number.isNaN(Number(cbsAdjEngWeight))
                  ? Math.max(0, Math.min(1, Number(cbsAdjEngWeight)))
                  : undefined,
              adjustmentProcWeight:
                cbsAdjProcWeight !== '' && !Number.isNaN(Number(cbsAdjProcWeight))
                  ? Math.max(0, Math.min(1, Number(cbsAdjProcWeight)))
                  : undefined,
              adjustmentConstWeight:
                cbsAdjConstWeight !== '' && !Number.isNaN(Number(cbsAdjConstWeight))
                  ? Math.max(0, Math.min(1, Number(cbsAdjConstWeight)))
                  : undefined,
            }
          : undefined,
      cbsMapping: previewFinancialCbs.length > 0 ? previewFinancialCbs : previewWbsMapping,
      wbsScheduleMapping: previewWbsMapping,
      warranties,
      revisions,
      priceLists: basePriceLists,
      resources: editingProject?.resources || [],
    };

    const parts = buildContractDatasheetReportParts(previewProject, 'portrait', false);
    const html = parts.standaloneHtml;
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-modals allow-same-origin');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
          if (iframe.parentNode) document.body.removeChild(iframe);
        }, 2000);
      }, 350);
    }
  };

  // FINAL SUBMIT (Step 4 -> Save Contract + Sync Estimate, CBS, Schedule & Advanced Workspace Extras)
  const handleFinalSubmit = () => {
    if (validationSummary.errors.length > 0) {
      setCurrentStep(4);
      return;
    }

    const durationDays = Math.max(1, shamsiDiffDays(basics.startDate, basics.endDate) || 365);
    const snap = initialHydratedSnapshotRef.current;
    const isSameEditingProject = Boolean(editingProject && snap && snap.projectId === String(editingProject.id).trim());

    const currentStep2Payload =
      contractType === 'UNIT_PRICE'
        ? unitPriceRows
        : contractType === 'CBS'
          ? cbsRows
          : contractType === 'LUMP_SUM'
            ? lumpSumRows
            : costPlusRows;
    const currentStep2Key = JSON.stringify(currentStep2Payload);
    const currentCoeffsKey = JSON.stringify({
      general: coefficients,
      chapter: chapterCoefficients,
    });
    const currentCostPlusMetaKey = JSON.stringify({
      feeModel: costPlusFeeModel,
      mgmt: managementFeePercent,
      mat: materialsFeePercent,
      lab: laborFeePercent,
      mach: machineryFeePercent,
      fixedMonthly: Number(fixedMonthlyFeeAmount) || 0,
      revolving: Number(revolvingFundAmount) || 0,
      revolvingReplenish: costPlusRevolvingReplenishPct,
      gmp: Number(costPlusGmpCeiling) || 0,
      deductionsOnFeeOnly: Boolean(costPlusDeductionsOnFeeOnly),
      reimbursablePolicy: costPlusReimbursablePolicy,
      nonReimbursablePolicy: costPlusNonReimbursablePolicy,
    });
    const currentCalendarKey = JSON.stringify({
      workingDays: workingDays.length > 0 ? workingDays : ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'],
      dailyWorkHours: Number(dailyWorkHours) || 8,
      useIranianHolidays,
    });
    const currentAdjustmentKey = JSON.stringify({
      contractType,
      quarter: adjustmentBaseQuarter,
      year: adjustmentBaseYear,
      cbsIsAdjustable: Boolean(basics.cbsIsAdjustable),
      cbsAdjustmentIndexType,
      cbsAdjustmentFormulaNotes,
      cbsAdjFixedCoeff,
      cbsAdjEngWeight,
      cbsAdjProcWeight,
      cbsAdjConstWeight,
      cbsForeignPortionPct,
      lumpSumAdjustmentType,
    });
    const currentScheduleKey = JSON.stringify(scheduleRows);

    const isStep2Unchanged = Boolean(
      isSameEditingProject &&
        snap!.contractType === contractType &&
        snap!.step2Key === currentStep2Key &&
        snap!.coeffsKey === currentCoeffsKey &&
        (contractType !== 'COST_PLUS' || snap!.costPlusMetaKey === currentCostPlusMetaKey)
    );
    const isScheduleUnchanged = Boolean(
      isSameEditingProject && snap!.scheduleKey === currentScheduleKey
    );
    const isCalendarUnchanged = Boolean(
      isSameEditingProject && snap!.calendarKey === currentCalendarKey
    );
    const isAdjustmentUnchanged = Boolean(
      isSameEditingProject && snap!.adjustmentKey === currentAdjustmentKey
    );

    const userEnteredInitialAmount = Number(basics.initialAmount) || 0;
    const wasInitialAmountEditedInStep1 = Boolean(
      editingProject &&
        userEnteredInitialAmount !== Number(editingProject.initialBudget || 0)
    );
    const finalContractAmount =
      isSameEditingProject && !wasInitialAmountEditedInStep1 && isStep2Unchanged
        ? Number(editingProject!.initialBudget || 0)
        : contractType === 'CBS'
          ? userEnteredInitialAmount > 0
            ? userEnteredInitialAmount
            : estimateSummary.finalTotal
          : wasInitialAmountEditedInStep1
            ? userEnteredInitialAmount
            : estimateSummary.finalTotal > 0
              ? estimateSummary.finalTotal
              : userEnteredInitialAmount;

    const targetProjIdStr = editingProject ? String(editingProject.id) : String(selectedProjectId);
    let step2Mapping: (CbsMappingItem & { _sourceId?: string })[] = [];

    if (contractType === 'UNIT_PRICE') {
      step2Mapping = unitPriceRows.map((r, idx) => {
        const autoCh = extractChapterCodeFromRowCode(r.rowCode);
        const rowAmt = getUnitPriceRowTotal(r);
        const finWeight = finalContractAmount > 0 ? Number(((rowAmt / finalContractAmount) * 100).toFixed(2)) : 0;
        return {
          _sourceId: r.id,
          cbsCode: r.rowCode || `UP-${idx + 1}`,
          description: r.description,
          discipline: r.discipline,
          disciplineTitle: autoCh ? `فصل ${autoCh}` : r.chapter || 'فصل 01',
          unit: r.unit,
          quantity: Number(r.quantity) || 1,
          unitPrice: Number(r.unitPrice) || 0,
          allocatedAmount: rowAmt,
          weightPercent: finWeight,
          financialWeightPercent: finWeight,
          baselineStartDate: basics.startDate,
          baselineEndDate: basics.endDate,
          durationDays,
          predecessorCodes: '',
          itemType: r.itemType || (r.rowCode.includes('*') ? 'STARRED' : 'NORMAL'),
        };
      });
    } else if (contractType === 'CBS') {
      const resolveCbsDiscipline = (costType?: string): { discipline: string; disciplineTitle: string } => {
        switch (String(costType || '').trim()) {
          case 'مهندسی (E)':
            return { discipline: 'ENGINEERING', disciplineTitle: 'مهندسی (E)' };
          case 'تدارکات و تجهیزات (P)':
            return { discipline: 'PROCUREMENT', disciplineTitle: 'تدارکات و تجهیزات (P)' };
          case 'اجرا و نصب (C)':
            return { discipline: 'CONSTRUCTION', disciplineTitle: 'اجرا و نصب (C)' };
          case 'راه‌اندازی و تحویل (C&C)':
            return { discipline: 'COMMISSIONING', disciplineTitle: 'راه‌اندازی و تحویل (C&C)' };
          case 'حمل، بیمه و بازرسی':
            return { discipline: 'LOGISTICS', disciplineTitle: 'حمل، بیمه و بازرسی' };
          case 'مدیریت طرح و بالاسری':
            return { discipline: 'MANAGEMENT', disciplineTitle: 'مدیریت طرح و بالاسری' };
          case 'مواد و مصالح':
            return { discipline: 'PROCUREMENT', disciplineTitle: 'مواد و مصالح' };
          case 'نیروی انسانی':
            return { discipline: 'CONSTRUCTION', disciplineTitle: 'نیروی انسانی' };
          case 'ماشین‌آلات و تجهیزات':
            return { discipline: 'EQUIPMENT', disciplineTitle: 'ماشین‌آلات و تجهیزات' };
          case 'پیمانکاری جزء':
            return { discipline: 'SUBCONTRACT', disciplineTitle: 'پیمانکاری جزء' };
          default:
            return { discipline: 'EPC_CBS', disciplineTitle: costType?.trim() || 'بسته کاری CBS' };
        }
      };

      const weightBase = cbsHierarchyRollup.leafTotal > 0 ? cbsHierarchyRollup.leafTotal : finalContractAmount;
      const leafIndices: number[] = [];
      step2Mapping = cbsRows.map((r, idx) => {
        const isSummary = !(cbsHierarchyRollup.hierarchy[idx]?.isLeaf ?? true);
        if (!isSummary) leafIndices.push(idx);
        const qty = Number(r.quantity || 1) || 1;
        const amt = cbsHierarchyRollup.effectiveAmounts[idx] ?? (Number(r.approvedBudget) || qty * (Number(r.unitPrice) || 0));
        const uPrice = Number(r.unitPrice || 0) > 0 ? Number(r.unitPrice) : qty > 0 ? Math.round(amt / qty) : amt;
        const finWeight = weightBase > 0 ? Number(((amt / weightBase) * 100).toFixed(2)) : 0;
        const disc = resolveCbsDiscipline(r.costType);
        return {
          _sourceId: r.id,
          cbsCode: r.cbsCode || r.wbsCode || `CBS-${idx + 1}`,
          wbsCode: r.wbsCode || r.cbsCode || `CBS-${idx + 1}`,
          description: r.workPackageTitle,
          discipline: disc.discipline,
          disciplineTitle: disc.disciplineTitle,
          costCategory: r.costType,
          unit: r.unit || 'بسته کاری',
          quantity: qty,
          unitPrice: uPrice,
          allocatedAmount: amt,
          weightPercent: finWeight,
          financialWeightPercent: finWeight,
          baselineStartDate: basics.startDate,
          baselineEndDate: basics.endDate,
          durationDays,
          predecessorCodes: '',
          isSummary,
        };
      });

      // Normalize leaf weights to exact 100.00% (eliminate ±0.01% rounding drift) and roll up parent summary weights
      if (weightBase > 0 && leafIndices.length > 0) {
        const leafWeightSum = leafIndices.reduce((s, li) => s + Number(step2Mapping[li].weightPercent || 0), 0);
        const drift = Number((100 - leafWeightSum).toFixed(2));
        if (Math.abs(drift) > 0 && Math.abs(drift) <= 0.5) {
          const lastPositiveLeaf =
            [...leafIndices].reverse().find((li) => Number(step2Mapping[li].allocatedAmount || 0) > 0) ??
            leafIndices[leafIndices.length - 1];
          const adjusted = Number(Math.max(0, Number(step2Mapping[lastPositiveLeaf].weightPercent || 0) + drift).toFixed(2));
          step2Mapping[lastPositiveLeaf].weightPercent = adjusted;
          step2Mapping[lastPositiveLeaf].financialWeightPercent = adjusted;
        }
        const maxCbsLvl = Math.max(1, ...cbsHierarchyRollup.hierarchy.map((h) => h.level));
        for (let lvl = maxCbsLvl; lvl >= 1; lvl--) {
          cbsHierarchyRollup.hierarchy
            .filter((h) => h.level === lvl && h.childIndices.length > 0)
            .forEach((h) => {
              const sumW = Number(
                h.childIndices
                  .reduce((s, cIdx) => s + Number(step2Mapping[cIdx]?.weightPercent || 0), 0)
                  .toFixed(2)
              );
              if (step2Mapping[h.index]) {
                step2Mapping[h.index].weightPercent = sumW;
                step2Mapping[h.index].financialWeightPercent = sumW;
              }
            });
        }
      }
    } else if (contractType === 'LUMP_SUM') {
      const lsTotalBase = Number(finalContractAmount || basics.initialAmount) || 0;
      const lsTotalWeight = lumpSumRows.reduce((s, r) => s + (Number(r.weightPercent) || 0), 0);
      const shouldAbsorbRemainder = lumpSumRows.length > 0 && Math.abs(lsTotalWeight - 100) <= 0.01;
      let runningLsAmt = 0;
      step2Mapping = lumpSumRows.map((r, idx) => {
        const isLast = idx === lumpSumRows.length - 1;
        const amt =
          isLast && shouldAbsorbRemainder
            ? Math.max(0, lsTotalBase - runningLsAmt)
            : Math.round((lsTotalBase * (Number(r.weightPercent) || 0)) / 100);
        runningLsAmt += amt;
        return {
          _sourceId: r.id,
          cbsCode: r.milestoneCode || `M-0${idx + 1}`,
          wbsCode: r.wbsCode ? String(r.wbsCode).trim() : undefined,
          targetDate: r.targetDate ? String(r.targetDate).trim() : undefined,
          description: r.description,
          milestoneCondition: r.paymentCondition,
          unit: 'مرحله (Milestone)',
          quantity: 1,
          unitPrice: amt,
          allocatedAmount: amt,
          weightPercent: Number(r.weightPercent) || 0,
          financialWeightPercent: Number(r.weightPercent) || 0,
          baselineStartDate: basics.startDate,
          baselineEndDate: r.targetDate || basics.endDate,
          durationDays: 0,
          activityType: 'MILESTONE',
          predecessorCodes: '',
        };
      });
    } else {
      const cpDirectTotal = costPlusRows.reduce((s, r) => s + Math.max(0, Number(r.estimatedCeiling) || 0), 0);
      let runningCpWeight = 0;
      step2Mapping = costPlusRows.map((r, idx) => {
        const isLast = idx === costPlusRows.length - 1;
        const feePct = getCostPlusRowFeePct(r);
        const directCost = Math.round(Math.max(0, Number(r.estimatedCeiling) || 0));
        const amtWithFee = Math.round(directCost * (1 + feePct / 100));
        const finWeight =
          cpDirectTotal > 0
            ? isLast
              ? Number(Math.max(0, 100 - runningCpWeight).toFixed(2))
              : Number(((directCost / cpDirectTotal) * 100).toFixed(2))
            : 0;
        runningCpWeight += finWeight;
        return {
          _sourceId: r.id,
          cbsCode: r.sectionCode || `SEC-0${idx + 1}`,
          description: r.sectionTitle,
          costCategory: r.costCategory || 'نیروی انسانی و پیمانکاران جزء',
          costPlusFeePercent: feePct,
          isFeeExempt: Boolean(r.isFeeExempt),
          estimatedCeiling: directCost,
          directCostAmount: directCost,
          allocatedAmountWithFee: amtWithFee,
          costPlusBudgetMode: 'DIRECT_COST' as const,
          unit: 'سقف بودجه بخش',
          quantity: 1,
          unitPrice: directCost,
          allocatedAmount: directCost,
          weightPercent: finWeight,
          financialWeightPercent: finWeight,
          baselineStartDate: basics.startDate,
          baselineEndDate: basics.endDate,
          durationDays,
          predecessorCodes: '',
        };
      });
    }

    const normMatchKey = (v: any) => toEnglishDigits(String(v || '')).trim().toLowerCase();
    const step2ByCode = new Map<string, CbsMappingItem>();
    step2Mapping.forEach((m) => {
      if (m.cbsCode) step2ByCode.set(normMatchKey(m.cbsCode), m);
      if (m.wbsCode && !step2ByCode.has(normMatchKey(m.wbsCode))) {
        step2ByCode.set(normMatchKey(m.wbsCode), m);
      }
    });

    // Step 3 scheduleRows is the authoritative WBS/Schedule list whenever populated,
    // preserving multi-code linking, constraints, man-hours, CPM fields, and summary rollup.
    // Prevent double-counting when multiple schedule activities link to the same CBS/Step 2 code!
    let unifiedMapping: CbsMappingItem[] = [];
    if (scheduleRows.length > 0) {
      const resolvedMatchesPerRow = scheduleRows.map((act, idx) => {
        const multiCodes = String(act.linkedContractCode || '')
          .split(/[,،;]+/)
          .map((t) => t.trim())
          .filter(Boolean);
        const matchedItems = multiCodes
          .map((tk) => step2ByCode.get(normMatchKey(tk)))
          .filter((x): x is CbsMappingItem => Boolean(x));

        const primaryLinkedKey = normMatchKey(multiCodes[0] || '');
        const wbsKey = normMatchKey(act.wbsCode);
        const actIdKey = normMatchKey(act.activityId);
        const matched =
          matchedItems[0] ||
          (primaryLinkedKey && step2ByCode.get(primaryLinkedKey)) ||
          (wbsKey && step2ByCode.get(wbsKey)) ||
          (actIdKey && step2ByCode.get(actIdKey)) ||
          (!primaryLinkedKey && scheduleRows.length === step2Mapping.length ? step2Mapping[idx] : undefined);

        const isSummary =
          Boolean(act.isSummary) ||
          Boolean(scheduleHierarchy[idx] && !scheduleHierarchy[idx].isLeaf && scheduleHierarchy[idx].childIndices.length > 0);
        const effItems = matchedItems.length > 0 ? matchedItems : matched ? [matched] : [];
        const effDur = act.activityType === 'MILESTONE' ? 0 : Math.max(1, Number(act.durationDays) || 1);
        return { multiCodes, matchedItems, matched, effItems, isSummary, effDur };
      });

      // Count how many non-summary, non-milestone activities reference each Step 2 CBS code
      const cbsCodeUsageMap = new Map<string, { indices: number[]; totalDur: number }>();
      resolvedMatchesPerRow.forEach((meta, idx) => {
        if (meta.isSummary || scheduleRows[idx].activityType === 'MILESTONE') return;
        const seenKeysForRow = new Set<string>();
        meta.effItems.forEach((it) => {
          const k = normMatchKey(it.cbsCode);
          if (!k || seenKeysForRow.has(k)) return;
          seenKeysForRow.add(k);
          const entry = cbsCodeUsageMap.get(k) || { indices: [], totalDur: 0 };
          entry.indices.push(idx);
          entry.totalDur += meta.effDur;
          cbsCodeUsageMap.set(k, entry);
        });
      });

      // Track LUMP_SUM milestone rows referencing codes NOT already allocated to normal activities, preventing double-counting
      const lumpSumMilestoneUsageMap = new Map<string, number[]>();
      if (contractType === 'LUMP_SUM') {
        resolvedMatchesPerRow.forEach((meta, idx) => {
          if (meta.isSummary || scheduleRows[idx].activityType !== 'MILESTONE') return;
          const k = normMatchKey(meta.matched?.cbsCode);
          if (!k || cbsCodeUsageMap.has(k)) return;
          const list = lumpSumMilestoneUsageMap.get(k) || [];
          list.push(idx);
          lumpSumMilestoneUsageMap.set(k, list);
        });
      }

      // Pre-compute exact pro-rated shares per (cbsCode, rowIndex) so remainder goes to last linked activity
      const proratedShareByCodeAndIdx = new Map<string, Map<number, number>>();
      cbsCodeUsageMap.forEach((usage, codeKey) => {
        const item = step2ByCode.get(codeKey);
        const totalAmt = Number(item?.allocatedAmountWithFee ?? item?.allocatedAmount ?? 0);
        const shareMap = new Map<number, number>();
        if (usage.indices.length <= 1) {
          if (usage.indices.length === 1) shareMap.set(usage.indices[0], totalAmt);
        } else {
          let running = 0;
          usage.indices.forEach((rowIdx, pos) => {
            const share =
              pos === usage.indices.length - 1
                ? Math.max(0, totalAmt - running)
                : Math.round((totalAmt * resolvedMatchesPerRow[rowIdx].effDur) / Math.max(1, usage.totalDur));
            running += share;
            shareMap.set(rowIdx, share);
          });
        }
        proratedShareByCodeAndIdx.set(codeKey, shareMap);
      });

      unifiedMapping = scheduleRows.map((act, idx) => {
        const { multiCodes, matched, effItems, isSummary } = resolvedMatchesPerRow[idx];
        const cpmMeta = liveCpmRows[idx];
        const sDate = act.startDate || matched?.baselineStartDate || basics.startDate;
        const eDate =
          act.activityType === 'MILESTONE'
            ? act.endDate || sDate
            : act.endDate || matched?.baselineEndDate || basics.endDate;
        const calcDur =
          act.activityType === 'MILESTONE'
            ? 0
            : Math.max(
                1,
                Number(act.durationDays) ||
                  (sDate && eDate ? diffWorkingDaysShamsi(sDate, eDate, scheduleCalendarOptions) : durationDays) ||
                  1
              );
        const weight =
          act.weightFactor !== undefined && act.weightFactor !== null && act.weightFactor !== 0
            ? Number(act.weightFactor)
            : Number(matched?.weightPercent || 0);

        let matchedAllocation = 0;
        if (!isSummary && act.activityType !== 'MILESTONE') {
          if (effItems.length > 0) {
            const seenForSum = new Set<string>();
            effItems.forEach((it) => {
              const k = normMatchKey(it.cbsCode);
              if (!k || seenForSum.has(k)) return;
              seenForSum.add(k);
              const share = proratedShareByCodeAndIdx.get(k)?.get(idx);
              matchedAllocation += share !== undefined ? share : Number(it.allocatedAmountWithFee ?? it.allocatedAmount ?? 0);
            });
          } else if (finalContractAmount > 0 && weight > 0) {
            matchedAllocation = Math.round((finalContractAmount * weight) / 100);
          }
        } else if (act.activityType === 'MILESTONE' && contractType === 'LUMP_SUM') {
          const mk = normMatchKey(matched?.cbsCode);
          if (mk && !cbsCodeUsageMap.has(mk)) {
            const mIndices = lumpSumMilestoneUsageMap.get(mk) || [];
            if (mIndices.length <= 1) {
              matchedAllocation = Number(matched?.allocatedAmount || 0);
            } else {
              const pos = mIndices.indexOf(idx);
              const totalMsAmt = Number(matched?.allocatedAmount || 0);
              const baseSplit = Math.floor(totalMsAmt / mIndices.length);
              matchedAllocation =
                pos === mIndices.length - 1
                  ? Math.max(0, totalMsAmt - baseSplit * (mIndices.length - 1))
                  : baseSplit;
            }
          }
        }

        const finWeight =
          finalContractAmount > 0 && matchedAllocation > 0
            ? Number(((matchedAllocation / finalContractAmount) * 100).toFixed(2))
            : weight;
        const resolvedCode = String(act.wbsCode || matched?.cbsCode || act.activityId || `WBS-1.${idx + 1}`).trim();
        const preservedCbsCode = String(act.originalCbsCode || matched?.cbsCode || resolvedCode).trim();
        const linkedCode = multiCodes[0] || String(matched?.cbsCode || '').trim();

        return {
          cbsCode: preservedCbsCode,
          wbsCode: resolvedCode,
          activityId: act.activityId || `A${1010 + idx * 10}`,
          activityType: act.activityType || (calcDur === 0 ? 'MILESTONE' : 'NORMAL'),
          isSummary,
          linkedContractCode: multiCodes.length > 0 ? multiCodes.join(', ') : linkedCode || resolvedCode,
          mappedBoqCodes: multiCodes.length > 0 ? multiCodes : matched?.mappedBoqCodes,
          description: act.name?.trim() || matched?.description || `فعالیت ${resolvedCode}`,
          discipline: matched?.discipline,
          disciplineTitle: matched?.disciplineTitle,
          costCategory: matched?.costCategory,
          milestoneCondition: matched?.milestoneCondition,
          costPlusFeePercent: matched?.costPlusFeePercent,
          isFeeExempt: matched?.isFeeExempt,
          estimatedCeiling: matched?.estimatedCeiling,
          itemType: matched?.itemType,
          unit: matched?.unit || (act.activityType === 'MILESTONE' ? 'مرحله' : 'مقطوع'),
          quantity: matched?.quantity || 1,
          unitPrice: matched?.unitPrice || matchedAllocation,
          allocatedAmount: matchedAllocation,
          weightPercent: weight,
          financialWeightPercent: finWeight,
          baselineStartDate: sDate,
          baselineEndDate: eDate,
          durationDays: calcDur,
          predecessorCodes: act.predecessors && act.predecessors !== '-' ? act.predecessors.trim() : '',
          constraintType: act.constraintType,
          constraintDate: act.constraintDate,
          manHours: act.manHours,
          earlyStartDate: cpmMeta?.earlyStartDate || act.earlyStartDate,
          earlyFinishDate: cpmMeta?.earlyFinishDate || act.earlyFinishDate,
          lateStartDate: cpmMeta?.lateStartDate || act.lateStartDate,
          lateFinishDate: cpmMeta?.lateFinishDate || act.lateFinishDate,
          totalFloatDays: cpmMeta?.totalFloatDays ?? act.totalFloatDays,
          freeFloatDays: cpmMeta?.freeFloatDays ?? act.freeFloatDays,
          isCriticalPath: cpmMeta?.isCriticalPath ?? act.isCriticalPath,
          actualProgress: Number(act.actualProgress || 0),
        };
      });

      const maxLvl = Math.max(1, ...scheduleHierarchy.map((h) => h.level));
      for (let lvl = maxLvl; lvl >= 1; lvl--) {
        scheduleHierarchy
          .filter((h) => h.level === lvl && h.childIndices.length > 0)
          .forEach((h) => {
            const sumAlloc = h.childIndices.reduce(
              (s, cIdx) => s + (Number(unifiedMapping[cIdx]?.allocatedAmount) || 0),
              0
            );
            const sumW = Number(
              h.childIndices
                .reduce((s, cIdx) => s + (Number(unifiedMapping[cIdx]?.weightPercent) || 0), 0)
                .toFixed(2)
            );
            const target = unifiedMapping[h.index];
            if (target) {
              target.isSummary = true;
              if (sumAlloc > 0) {
                target.allocatedAmount = sumAlloc;
                target.unitPrice = sumAlloc;
                target.financialWeightPercent =
                  finalContractAmount > 0 ? Number(((sumAlloc / finalContractAmount) * 100).toFixed(2)) : sumW;
              }
              target.weightPercent = sumW;
            }
          });
      }
    } else {
      unifiedMapping = step2Mapping.map(({ _sourceId, ...rest }) => rest);
    }

    const todayShamsi = getTodayShamsi();
    const planningActivitiesForSchedule = (scheduleRows.length > 0
      ? scheduleRows
      : unifiedMapping.map((m, idx) => ({
          id: `act_${targetProjIdStr}_${idx + 1}`,
          activityId: m.activityId || `A${1010 + idx * 10}`,
          wbsCode: m.cbsCode,
          name: m.description || '',
          activityType: (m.activityType || (m.durationDays === 0 ? 'MILESTONE' : 'NORMAL')) as 'NORMAL' | 'MILESTONE',
          durationDays: m.activityType === 'MILESTONE' ? 0 : Number(m.durationDays || durationDays),
          startDate: m.baselineStartDate || basics.startDate,
          endDate: m.baselineEndDate || basics.endDate,
          predecessors: m.predecessorCodes || '',
          weightFactor: Number(m.weightPercent || 0),
          linkedContractCode: m.cbsCode,
          actualProgress: Number(m.actualProgress || 0),
          constraintType: m.constraintType,
          constraintDate: m.constraintDate,
          manHours: m.manHours,
          isSummary: m.isSummary,
        }))
    ).map((act, idx) => {
      const auto = calculateActivityPlannedProgress(act.startDate, act.endDate, todayShamsi);
      const matchedMap =
        unifiedMapping.find((m) => normMatchKey(m.wbsCode || m.cbsCode) === normMatchKey(act.wbsCode)) ||
        unifiedMapping.find((m) => normMatchKey(m.linkedContractCode) === normMatchKey(act.linkedContractCode)) ||
        unifiedMapping[idx];
      const multiCodes = String(act.linkedContractCode || '')
        .split(/[,،;]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const cpmMeta = liveCpmRows[idx];
      // Preserve stable ID on edit so Daily Reports, Delay Events, and EVM links stay intact!
      const stableId =
        act.id && !act.id.startsWith('act_gen_')
          ? act.id
          : `act_${targetProjIdStr}_${normMatchKey(act.wbsCode || act.activityId || idx + 1) || idx + 1}`;
      return {
        id: stableId,
        projectId: targetProjIdStr,
        code: act.wbsCode || act.activityId || `WBS-1.${idx + 1}`,
        activityId: act.activityId,
        title: act.name,
        activityType: act.activityType,
        isSummaryTask: Boolean(act.isSummary || matchedMap?.isSummary),
        cbsNodeId: multiCodes[0] || matchedMap?.cbsCode || act.wbsCode,
        mappedBoqCodes: multiCodes.length > 0 ? multiCodes : matchedMap?.mappedBoqCodes,
        weightPercent: Number(act.weightFactor) || 0,
        financialWeightPercent: matchedMap?.financialWeightPercent ?? Number(act.weightFactor) ?? 0,
        baselineStartDate: act.startDate,
        baselineEndDate: act.endDate,
        durationDays: act.activityType === 'MILESTONE' ? 0 : Number(act.durationDays) || auto.totalDays || 30,
        predecessorCodes: act.predecessors !== '-' ? act.predecessors : '',
        constraintType: act.constraintType,
        constraintDate: act.constraintDate,
        manHours: act.manHours,
        earlyStartDate: cpmMeta?.earlyStartDate || matchedMap?.earlyStartDate,
        earlyFinishDate: cpmMeta?.earlyFinishDate || matchedMap?.earlyFinishDate,
        lateStartDate: cpmMeta?.lateStartDate || matchedMap?.lateStartDate,
        lateFinishDate: cpmMeta?.lateFinishDate || matchedMap?.lateFinishDate,
        totalFloatDays: cpmMeta?.totalFloatDays ?? matchedMap?.totalFloatDays,
        freeFloatDays: cpmMeta?.freeFloatDays ?? matchedMap?.freeFloatDays,
        isCriticalPath: cpmMeta?.isCriticalPath ?? matchedMap?.isCriticalPath ?? act.activityType === 'MILESTONE',
        plannedProgress: auto.plannedProgress,
        actualProgress: Number(act.actualProgress) || 0,
        status:
          (Number(act.actualProgress) || auto.plannedProgress) >= 100
            ? 'COMPLETED'
            : (Number(act.actualProgress) || auto.plannedProgress) > 0
            ? 'IN_PROGRESS'
            : 'NOT_STARTED',
        unit: matchedMap?.unit || (act.activityType === 'MILESTONE' ? 'مایلستون' : 'مقطوع'),
        totalQuantity: matchedMap?.quantity || 1,
        unitPrice: matchedMap?.unitPrice || 0,
        allocatedAmount: matchedMap?.allocatedAmount || 0,
      };
    });

    const preserveEstimate = Boolean(editingProject && hasFinancialExecutionHistory && !unlockEstimateEdit);
    const estimateSource = step2Mapping.length > 0 ? step2Mapping : unifiedMapping;
    const estimateItemsForTechOffice = preserveEstimate
      ? []
      : estimateSource.map((m, idx) => {
          const matchedSched =
            scheduleRows.find((s) =>
              String(s.linkedContractCode || '')
                .split(/[,،;]+/)
                .some((tk) => normMatchKey(tk) === normMatchKey(m.cbsCode))
            ) ||
            scheduleRows.find((s) => normMatchKey(s.wbsCode) === normMatchKey(m.cbsCode)) ||
            scheduleRows[idx];
          const srcId = (m as any)._sourceId;
          const stableEstId =
            srcId && !String(srcId).startsWith('up_imp_') && !String(srcId).startsWith('cbs_imp_')
              ? srcId
              : `est_${targetProjIdStr}_${normMatchKey(m.cbsCode || idx + 1) || idx + 1}`;
          const matchedUpRow = contractType === 'UNIT_PRICE' ? unitPriceRows[idx] : undefined;
          const resolvedPriceListId =
            matchedUpRow?.priceListId ||
            basePriceLists.find((pl) =>
              (pl.items || []).some(
                (it) => normMatchKey(it.code || (it as any).itemCode) === normMatchKey(m.cbsCode)
              )
            )?.id ||
            (matchedUpRow?.discipline
              ? basePriceLists.find(
                  (pl) =>
                    normMatchKey(pl.title) === normMatchKey(matchedUpRow.discipline) ||
                    normMatchKey(pl.disciplineTitle) === normMatchKey(matchedUpRow.discipline)
                )?.id
              : undefined) ||
            (basePriceLists.length === 1 ? basePriceLists[0]?.id : undefined);
          const qtyVal = Number(m.quantity) || 1;
          return {
            id: stableEstId,
            projectId: targetProjIdStr,
            priceListId: resolvedPriceListId,
            discipline: m.discipline || 'CIVIL',
            disciplineTitle: m.disciplineTitle || 'فصل 01',
            code: m.cbsCode,
            itemCode: m.cbsCode,
            description: m.description || '',
            unit: m.unit || 'مقطوع',
            quantity: qtyVal,
            originalContractQty: qtyVal,
            unitPrice:
              contractType === 'UNIT_PRICE'
                ? Number(matchedUpRow?.unitPrice ?? m.unitPrice) || 0
                : m.unitPrice || m.allocatedAmount || 0,
            total: m.allocatedAmount || 0,
            itemType: m.itemType || 'NORMAL',
            independentCoefficient:
              matchedUpRow?.independentCoefficient && Number(matchedUpRow.independentCoefficient) > 0
                ? Number(matchedUpRow.independentCoefficient)
                : undefined,
            isFeeExempt: Boolean(m.isFeeExempt),
            isSummary: Boolean(m.isSummary),
            weightPercent: m.weightPercent || 0,
            wbsCode: matchedSched?.wbsCode || m.wbsCode || m.cbsCode,
            wbsTitle: matchedSched?.name || m.description,
            isContractBaseline: true,
            status: 'APPROVED_BY_EMPLOYER',
            isFinalFrozen: true,
          };
        });

    const calendarConfigPayload = {
      workingDays: workingDays.length > 0 ? workingDays : ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'],
      dailyWorkHours: Number(dailyWorkHours) || 8,
      useIranianHolidays,
    };

    const financialCbsClean: CbsMappingItem[] = step2Mapping.map(({ _sourceId, ...rest }) => rest);

    const newContract: CbsContract = {
      id: editingProject ? `con-${editingProject.id}` : `con-${Date.now()}`,
      projectId: editingProject ? editingProject.id : String(selectedProjectId),
      number: basics.number,
      title: basics.title,
      type: (contractType || 'UNIT_PRICE') as ContractType,
      status: (basics.status as any) || 'ACTIVE',
      employer: basics.employer,
      contractor: basics.contractor,
      consultant: basics.consultant,
      employerOrgId: basics.employerOrgId || undefined,
      contractorOrgId: basics.contractorOrgId || undefined,
      consultantOrgId: basics.consultantOrgId || undefined,
      issueDate: basics.issueDate || basics.startDate,
      siteDeliveryDate: basics.siteDeliveryDate || basics.startDate,
      startDate: basics.startDate,
      duration: durationDays + article29Metrics.totalExtDays,
      initialEndDate: basics.endDate,
      currentEndDate: article29Metrics.currentEndDate || basics.endDate,
      guaranteePeriodMonths: (() => {
        const v = basics.guaranteePeriodMonths;
        return v !== '' && v !== undefined && v !== null && !Number.isNaN(Number(v)) ? Number(v) : 12;
      })(),
      initialAmount: finalContractAmount,
      baseBudgetAmount: estimateSummary.baseSum > 0 ? estimateSummary.baseSum : finalContractAmount,
      currency: basics.currency || 'ریال',
      exchangeRate:
        contractType === 'CBS' && cbsHasForeignCurrency && Number(cbsBaseExchangeRate) > 0
          ? Number(cbsBaseExchangeRate)
          : 1,
      cbsTerms:
        contractType === 'CBS'
          ? {
              isAdjustable: Boolean(basics.cbsIsAdjustable),
              adjustmentIndexType: basics.cbsIsAdjustable
                ? cbsAdjustmentIndexType === 'FIXED_NO_ADJUSTMENT'
                  ? 'INDEX_BASED'
                  : cbsAdjustmentIndexType
                : 'FIXED_NO_ADJUSTMENT',
              maxVariationCeilingPercent: Number.isFinite(Number(cbsMaxVariationCeilingPct))
                ? Math.max(0, Number(cbsMaxVariationCeilingPct))
                : 20,
              adjustmentFormulaNotes: cbsAdjustmentFormulaNotes.trim() || undefined,
              engineeringInsurancePercent:
                cbsEngineeringInsurancePct !== '' && !Number.isNaN(Number(cbsEngineeringInsurancePct))
                  ? Number(cbsEngineeringInsurancePct)
                  : undefined,
              procurementInsurancePercent:
                cbsProcurementInsurancePct !== '' && !Number.isNaN(Number(cbsProcurementInsurancePct))
                  ? Number(cbsProcurementInsurancePct)
                  : undefined,
              constructionInsurancePercent:
                cbsConstructionInsurancePct !== '' && !Number.isNaN(Number(cbsConstructionInsurancePct))
                  ? Number(cbsConstructionInsurancePct)
                  : undefined,
              liquidatedDamagesCapPercent:
                cbsLiquidatedDamagesCapPct !== '' && !Number.isNaN(Number(cbsLiquidatedDamagesCapPct))
                  ? Number(cbsLiquidatedDamagesCapPct)
                  : 10,
              hasForeignCurrencyPortion: Boolean(cbsHasForeignCurrency),
              foreignCurrencyCode: cbsHasForeignCurrency ? cbsForeignCurrencyCode || 'EUR' : undefined,
              baseExchangeRate:
                cbsHasForeignCurrency && cbsBaseExchangeRate !== '' && Number(cbsBaseExchangeRate) > 0
                  ? Number(cbsBaseExchangeRate)
                  : undefined,
              foreignCurrencyPortionPercent:
                cbsHasForeignCurrency && cbsForeignPortionPct !== '' && !Number.isNaN(Number(cbsForeignPortionPct))
                  ? Math.max(0, Math.min(100, Number(cbsForeignPortionPct)))
                  : undefined,
              adjustmentFixedCoeff:
                cbsAdjFixedCoeff !== '' && !Number.isNaN(Number(cbsAdjFixedCoeff))
                  ? Math.max(0, Math.min(1, Number(cbsAdjFixedCoeff)))
                  : undefined,
              adjustmentEngWeight:
                cbsAdjEngWeight !== '' && !Number.isNaN(Number(cbsAdjEngWeight))
                  ? Math.max(0, Math.min(1, Number(cbsAdjEngWeight)))
                  : undefined,
              adjustmentProcWeight:
                cbsAdjProcWeight !== '' && !Number.isNaN(Number(cbsAdjProcWeight))
                  ? Math.max(0, Math.min(1, Number(cbsAdjProcWeight)))
                  : undefined,
              adjustmentConstWeight:
                cbsAdjConstWeight !== '' && !Number.isNaN(Number(cbsAdjConstWeight))
                  ? Math.max(0, Math.min(1, Number(cbsAdjConstWeight)))
                  : undefined,
            }
          : undefined,
      lumpSumTerms:
        contractType === 'LUMP_SUM'
          ? {
              variationValuationBasis: lumpSumValuationBasis,
              variationReferencePriceList: lumpSumRefPriceList.trim() || undefined,
              variationPlusMinusPercent: Number(lumpSumVariationPlusMinusPct) || 0,
              variationCoefficient:
                lumpSumVariationCoeff !== '' && !Number.isNaN(Number(lumpSumVariationCoeff))
                  ? Number(lumpSumVariationCoeff)
                  : 1,
              maxVariationCeilingPercent: Number(lumpSumMaxVariationPct) || 0,
              adjustmentType: lumpSumAdjustmentType,
              adjustmentFormulaNotes:
                lumpSumAdjustmentType === 'FORMULA_BASED' && lumpSumAdjustmentFormulaNotes.trim()
                  ? lumpSumAdjustmentFormulaNotes.trim()
                  : undefined,
              adjustmentFixedCoeff:
                lumpSumAdjustmentType === 'FORMULA_BASED' &&
                lumpSumAdjFixedCoeff !== '' &&
                !Number.isNaN(Number(lumpSumAdjFixedCoeff))
                  ? Math.max(0, Math.min(1, Number(lumpSumAdjFixedCoeff)))
                  : undefined,
              adjustmentDefaultCoeff:
                lumpSumAdjustmentType !== 'FIXED_NO_ADJUSTMENT' &&
                lumpSumAdjDefaultCoeff !== '' &&
                !Number.isNaN(Number(lumpSumAdjDefaultCoeff))
                  ? Math.max(0.01, Math.min(1, Number(lumpSumAdjDefaultCoeff)))
                  : undefined,
              hasForeignCurrencyPortion: Boolean(lumpSumHasForeignCurrency),
              foreignCurrencyCode: lumpSumHasForeignCurrency
                ? lumpSumForeignCurrencyCode.trim() || 'EUR'
                : undefined,
              foreignCurrencyPortionPercent:
                lumpSumHasForeignCurrency &&
                lumpSumForeignPortionPct !== '' &&
                !Number.isNaN(Number(lumpSumForeignPortionPct))
                  ? Math.max(0, Math.min(100, Number(lumpSumForeignPortionPct)))
                  : undefined,
              baseExchangeRate:
                lumpSumHasForeignCurrency &&
                lumpSumBaseExchangeRate !== '' &&
                Number(lumpSumBaseExchangeRate) > 0
                  ? Number(lumpSumBaseExchangeRate)
                  : undefined,
              milestonePaymentPolicy: lumpSumMilestonePolicy.trim() || undefined,
            }
          : undefined,
      costPlusTerms:
        contractType === 'COST_PLUS'
          ? {
              feeModel: (costPlusFeeModel as any) || 'FLAT_PERCENT',
              baseManagementFeePercent: Number(managementFeePercent) || 0,
              materialsFeePercent: Number(materialsFeePercent) || Number(managementFeePercent) || 0,
              laborSubcontractorFeePercent: Number(laborFeePercent) || Number(managementFeePercent) || 0,
              machineryEquipmentFeePercent: Number(machineryFeePercent) || Number(managementFeePercent) || 0,
              fixedMonthlyFeeAmount: Number(fixedMonthlyFeeAmount) || undefined,
              revolvingFundAmount: Number(revolvingFundAmount) || 0,
              revolvingFundReplenishPercent:
                costPlusRevolvingReplenishPct !== '' && !Number.isNaN(Number(costPlusRevolvingReplenishPct))
                  ? Number(costPlusRevolvingReplenishPct)
                  : 70,
              gmpCeiling: Number(costPlusGmpCeiling) || undefined,
              deductionsOnFeeOnly: Boolean(costPlusDeductionsOnFeeOnly),
              reimbursableCostsPolicy: costPlusReimbursablePolicy.trim() || undefined,
              nonReimbursableCostsPolicy: costPlusNonReimbursablePolicy.trim() || undefined,
            }
          : undefined,
      paymentTerms: basics.paymentTerms,
      billingPeriod: contractType === 'LUMP_SUM' ? 'بر اساس تحقق مراحل (Milestones)' : 'ماهانه',
      adjustmentPeriod:
        contractType === 'UNIT_PRICE'
          ? `سه ماهه (شاخص تعدیل فهرست‌بها${adjustmentBaseQuarter && adjustmentBaseYear ? ` - مبنا: ${adjustmentBaseQuarter} ${adjustmentBaseYear}` : ''})`
          : contractType === 'CBS' && basics.cbsIsAdjustable
          ? cbsAdjustmentIndexType === 'FORMULA_BASED'
            ? `تعدیل فرمولی EPC (نشریه ۵۴۹۰)${cbsAdjustmentFormulaNotes ? ` - ${cbsAdjustmentFormulaNotes}` : ''}`
            : `تعدیل شاخصی EPC (نشریه ۵۴۹۰)${adjustmentBaseQuarter && adjustmentBaseYear ? ` - مبنا: ${adjustmentBaseQuarter} ${adjustmentBaseYear}` : ''}`
          : contractType === 'LUMP_SUM' && lumpSumAdjustmentType !== 'FIXED_NO_ADJUSTMENT'
          ? `${lumpSumAdjustmentType === 'INDEX_BASED' ? 'تعدیل سرجمع بر اساس شاخص کل' : 'تعدیل سرجمع فرمولی'}${adjustmentBaseQuarter && adjustmentBaseYear ? ` - مبنا: ${adjustmentBaseQuarter} ${adjustmentBaseYear}` : ''}`
          : 'فاقد تعدیل',
      adjustmentBaseQuarter: adjustmentBaseQuarter || undefined,
      adjustmentBaseYear: adjustmentBaseYear || undefined,
      bidSubmissionDate: bidSubmissionDate || undefined,
      advancePaymentPercent: (() => {
        const v = basics.advancePaymentPercent;
        return v !== '' && v !== undefined && v !== null && !Number.isNaN(Number(v)) ? Number(v) : 0;
      })(),
      advancePaymentAmount: (() => {
        const v = basics.advancePaymentPercent;
        const pct = v !== '' && v !== undefined && v !== null && !Number.isNaN(Number(v)) ? Number(v) : 0;
        return Math.round((finalContractAmount * pct) / 100);
      })(),
      advanceRetentionPercent: (() => {
        const d = basics.advancePaymentDeductionPercent;
        if (d !== '' && d !== undefined && d !== null && !Number.isNaN(Number(d))) return Number(d);
        const a = basics.advancePaymentPercent;
        return a !== '' && a !== undefined && a !== null && !Number.isNaN(Number(a)) ? Number(a) : 0;
      })(),
      advancePaymentDeductionPercent: (() => {
        const d = basics.advancePaymentDeductionPercent;
        if (d !== '' && d !== undefined && d !== null && !Number.isNaN(Number(d))) return Number(d);
        const a = basics.advancePaymentPercent;
        return a !== '' && a !== undefined && a !== null && !Number.isNaN(Number(a)) ? Number(a) : 0;
      })(),
      goodPerformanceRetentionPercent: (() => {
        const v = basics.goodPerformanceRetentionPercent;
        return v !== '' && v !== undefined && v !== null && !Number.isNaN(Number(v)) ? Number(v) : 10;
      })(),
      insurancePercent: (() => {
        const v = basics.insurancePercent;
        return v !== '' && v !== undefined && v !== null && !Number.isNaN(Number(v)) ? Number(v) : 5;
      })(),
      taxPercent: basics.isTaxExempt
        ? 0
        : basics.taxPercent !== '' && basics.taxPercent !== undefined && !Number.isNaN(Number(basics.taxPercent))
        ? Number(basics.taxPercent)
        : 3,
      isTaxExempt: Boolean(basics.isTaxExempt),
      includeVat: Boolean(basics.includeVat),
      vatPercent: basics.includeVat
        ? basics.vatPercent !== '' && basics.vatPercent !== undefined && !Number.isNaN(Number(basics.vatPercent))
          ? Number(basics.vatPercent)
          : 10
        : 0,
      materialsOnSitePercent: (() => {
        const v = basics.materialsOnSitePercent;
        const n = v !== '' && v !== undefined && v !== null && !Number.isNaN(Number(v)) ? Number(v) : 70;
        return Math.max(0, Math.min(100, n));
      })(),
      otherDeductions:
        contractType === 'CBS'
          ? 'طبق شرایط عمومی پیمان EPC (نشریه ۵۴۹۰)'
          : contractType === 'LUMP_SUM'
          ? 'طبق شرایط عمومی پیمان سرجمع (بخشنامه ۶۴۰۵)'
          : contractType === 'COST_PLUS'
          ? costPlusDeductionsOnFeeOnly
            ? 'طبق قرارداد مدیریت پیمان (مبنای کسور قانونی: صرفاً حق‌الزحمه مدیریت)'
            : 'طبق قرارداد مدیریت پیمان (مبنای کسور قانونی: کل ناخالص کارکرد)'
          : 'طبق شرایط عمومی پیمان (نشریه ۴۳۱۱)',
      specialConditions:
        contractType === 'UNIT_PRICE'
          ? `ضریب کل پیمان: ${totalUnitPriceCoefficient.toFixed(4)} (${coefficients.map((c) => `${c.title}: ${c.factor}`).join(' × ')})`
          : contractType === 'CBS'
          ? `پیمان EPC / CBS (نشریه ۵۴۹۰) | سقف تغییر محدوده: ±${cbsMaxVariationCeilingPct}٪ | سقف جریمه تأخیر: ${cbsLiquidatedDamagesCapPct !== '' ? cbsLiquidatedDamagesCapPct : 10}٪${cbsHasForeignCurrency ? ` | بخش ارزی: ${cbsForeignCurrencyCode}` : ''}`
          : contractType === 'LUMP_SUM'
          ? `پیمان سرجمع (بخشنامه ۶۴۰۵) | سقف تغییرات: ±${lumpSumMaxVariationPct}٪ | ضریب تغییرات: ${lumpSumVariationCoeff || 1}${lumpSumRefPriceList ? ` | مرجع: ${lumpSumRefPriceList}` : ''}${lumpSumAdjustmentType === 'FIXED_NO_ADJUSTMENT' ? ' | مقطوع بدون تعدیل' : ` | مشمول تعدیل${adjustmentBaseQuarter && adjustmentBaseYear ? ` (${adjustmentBaseQuarter} ${adjustmentBaseYear})` : ''}`}`
          : contractType === 'COST_PLUS'
          ? `مدیریت پیمان (${
              costPlusFeeModel === 'TIERED_BY_CATEGORY'
                ? `کارمزد تفکیکی: مصالح ${materialsFeePercent || 0}٪ / دستمزد ${laborFeePercent || 0}٪ / ماشین‌آلات ${machineryFeePercent || 0}٪`
                : costPlusFeeModel === 'FIXED_FEE_PLUS_PERCENT'
                ? `ثابت ماهانه ${Number(fixedMonthlyFeeAmount || 0).toLocaleString('fa-IR')} ${basics.currency || 'ریال'} + ${managementFeePercent || 0}٪`
                : `کارمزد ثابت ${managementFeePercent || 0}٪`
            })${costPlusGmpCeiling > 0 ? ` | سقف GMP: ${costPlusGmpCeiling.toLocaleString('fa-IR')}` : ''}${costPlusDeductionsOnFeeOnly ? ' | کسور قانونی صرفاً بر حق‌الزحمه' : ''}`
          : '',
      cbsMapping:
        (contractType === 'CBS' || contractType === 'LUMP_SUM' || contractType === 'COST_PLUS') &&
        financialCbsClean.length > 0
          ? financialCbsClean
          : unifiedMapping,
      contractCoefficients: contractType === 'UNIT_PRICE' ? coefficients : undefined,
      managementFeePercent: contractType === 'COST_PLUS' ? Number(managementFeePercent) || 0 : undefined,
      calendarConfig: calendarConfigPayload,
      scheduleActivities: scheduleRows.map((s) => ({
        id: s.id,
        activityId: s.activityId,
        wbsCode: s.wbsCode,
        name: s.name,
        activityType: s.activityType,
        durationDays: s.durationDays,
        startDate: s.startDate,
        endDate: s.endDate,
        predecessors: s.predecessors,
        weightFactor: s.weightFactor,
        linkedContractCode: s.linkedContractCode,
        mappedBoqCodes: String(s.linkedContractCode || '')
          .split(/[,،;]+/)
          .map((t) => t.trim())
          .filter(Boolean),
        constraintType: s.constraintType,
        constraintDate: s.constraintDate,
        manHours: s.manHours,
        isSummary: s.isSummary,
      })),
      warranties,
      revisions,
      attachments: attachments.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.category,
        size: a.size,
        date: a.date,
        url: a.url,
        uploadDate: a.date,
      })),
      notes,
      createdByUserId: currentUser?.id,
      createdByUsername: currentUser?.username,
      createdByOrgId: currentUser?.orgId,
      createdByRole: currentUser?.role,
      createdByJobLevel: currentUser?.jobLevel || currentUser?.jobTitle,
      auditLogs: [
        {
          id: `log-${Date.now()}`,
          user: currentUser?.username || 'مدیر پروژه',
          action: editingProject
            ? 'بروزرسانی پرونده پیمان'
            : 'ثبت قرارداد، برآورد و زمان‌بندی',
          details: `پیمان «${basics.title}» (${basics.number}) از نوع ${contractType} به مبلغ ${finalContractAmount.toLocaleString('fa-IR')} ${basics.currency || 'ریال'} همراه با ${financialCbsClean.length} ردیف برآورد، ${scheduleRows.length} فعالیت زمان‌بندی، ${warranties.length} سند تضمین و ${revisions.length} الحاقیه ذخیره شد.`,
          date: todayShamsi,
        },
      ],
    };

    const advancedExtras: WizardAdvancedExtras = {
      siteDeliveryDate: basics.siteDeliveryDate,
      issueDate: basics.issueDate,
      guaranteePeriodMonths: (() => {
        const v = basics.guaranteePeriodMonths;
        return v !== '' && v !== undefined && v !== null && !Number.isNaN(Number(v)) ? Number(v) : 12;
      })(),
      location: basics.location,
      isTaxExempt: basics.isTaxExempt,
      status: (basics.status as any) || 'ACTIVE',
      projectType: basics.projectType,
      paymentTerms: basics.paymentTerms,
      adjustmentBaseQuarter: adjustmentBaseQuarter || undefined,
      adjustmentBaseYear: adjustmentBaseYear || undefined,
      bidSubmissionDate: bidSubmissionDate || undefined,
      calendarConfig: calendarConfigPayload,
      preserveExistingEstimate: preserveEstimate,
      preserveCalendar: isCalendarUnchanged,
      preserveAdjustmentPeriod: isAdjustmentUnchanged,
      preserveWbsMapping: Boolean(isSameEditingProject && isStep2Unchanged && isScheduleUnchanged),
      preserveBoqEstimate: Boolean(isSameEditingProject && (preserveEstimate || isStep2Unchanged)),
      preserveBaseBudget: Boolean(isSameEditingProject && isStep2Unchanged && !wasInitialAmountEditedInStep1),
      rawAdvancePaymentPercent: basics.advancePaymentPercent,
      rawAdvancePaymentDeductionPercent: basics.advancePaymentDeductionPercent,
      rawGoodPerformanceRetentionPercent: basics.goodPerformanceRetentionPercent,
      rawInsurancePercent: basics.insurancePercent,
      rawTaxPercent: basics.taxPercent,
      rawMaterialsOnSitePercent: basics.materialsOnSitePercent,
      rawGuaranteePeriodMonths: basics.guaranteePeriodMonths,
      warranties,
      revisions,
      attachments,
      notes,
      priceLists: basePriceLists,
      chapterCoefficients,
      costPlusDetails: {
        feeModel: (costPlusFeeModel as any) || 'FLAT_PERCENT',
        materialsFeePercent: Number(materialsFeePercent) || 0,
        laborFeePercent: Number(laborFeePercent) || 0,
        machineryFeePercent: Number(machineryFeePercent) || 0,
        fixedMonthlyFeeAmount: Number(fixedMonthlyFeeAmount) || 0,
        revolvingFundAmount: Number(revolvingFundAmount) || 0,
        revolvingFundReplenishPercent:
          costPlusRevolvingReplenishPct !== '' && !Number.isNaN(Number(costPlusRevolvingReplenishPct))
            ? Number(costPlusRevolvingReplenishPct)
            : 70,
        gmpCeiling: Number(costPlusGmpCeiling) || 0,
        deductionsOnFeeOnly: Boolean(costPlusDeductionsOnFeeOnly),
        reimbursableCostsPolicy: costPlusReimbursablePolicy.trim() || undefined,
        nonReimbursableCostsPolicy: costPlusNonReimbursablePolicy.trim() || undefined,
      },
      lumpSumDetails: {
        variationValuationBasis: lumpSumValuationBasis,
        variationReferencePriceList: lumpSumRefPriceList,
        variationPlusMinusPercent: Number(lumpSumVariationPlusMinusPct) || 0,
        variationCoefficient:
          lumpSumVariationCoeff !== '' && !Number.isNaN(Number(lumpSumVariationCoeff))
            ? Number(lumpSumVariationCoeff)
            : 1,
        maxVariationCeilingPercent: Number(lumpSumMaxVariationPct) || 0,
        adjustmentType: lumpSumAdjustmentType,
        adjustmentFormulaNotes:
          lumpSumAdjustmentType === 'FORMULA_BASED' && lumpSumAdjustmentFormulaNotes.trim()
            ? lumpSumAdjustmentFormulaNotes.trim()
            : undefined,
        adjustmentFixedCoeff:
          lumpSumAdjustmentType === 'FORMULA_BASED' &&
          lumpSumAdjFixedCoeff !== '' &&
          !Number.isNaN(Number(lumpSumAdjFixedCoeff))
            ? Math.max(0, Math.min(1, Number(lumpSumAdjFixedCoeff)))
            : undefined,
        adjustmentDefaultCoeff:
          lumpSumAdjustmentType !== 'FIXED_NO_ADJUSTMENT' &&
          lumpSumAdjDefaultCoeff !== '' &&
          !Number.isNaN(Number(lumpSumAdjDefaultCoeff))
            ? Math.max(0.01, Math.min(1, Number(lumpSumAdjDefaultCoeff)))
            : undefined,
        hasForeignCurrencyPortion: Boolean(lumpSumHasForeignCurrency),
        foreignCurrencyCode: lumpSumHasForeignCurrency
          ? lumpSumForeignCurrencyCode.trim() || 'EUR'
          : undefined,
        foreignCurrencyPortionPercent:
          lumpSumHasForeignCurrency &&
          lumpSumForeignPortionPct !== '' &&
          !Number.isNaN(Number(lumpSumForeignPortionPct))
            ? Math.max(0, Math.min(100, Number(lumpSumForeignPortionPct)))
            : undefined,
        baseExchangeRate:
          lumpSumHasForeignCurrency &&
          lumpSumBaseExchangeRate !== '' &&
          Number(lumpSumBaseExchangeRate) > 0
            ? Number(lumpSumBaseExchangeRate)
            : undefined,
        milestonePaymentPolicy: lumpSumMilestonePolicy.trim() || undefined,
      },
      cbsDetails: {
        isAdjustable: Boolean(basics.cbsIsAdjustable),
        adjustmentIndexType: basics.cbsIsAdjustable
          ? cbsAdjustmentIndexType === 'FIXED_NO_ADJUSTMENT'
            ? 'INDEX_BASED'
            : cbsAdjustmentIndexType
          : 'FIXED_NO_ADJUSTMENT',
        maxVariationCeilingPercent: Number.isFinite(Number(cbsMaxVariationCeilingPct))
          ? Math.max(0, Number(cbsMaxVariationCeilingPct))
          : 20,
        adjustmentFormulaNotes: cbsAdjustmentFormulaNotes.trim() || undefined,
        engineeringInsurancePercent:
          cbsEngineeringInsurancePct !== '' && !Number.isNaN(Number(cbsEngineeringInsurancePct))
            ? Number(cbsEngineeringInsurancePct)
            : undefined,
        procurementInsurancePercent:
          cbsProcurementInsurancePct !== '' && !Number.isNaN(Number(cbsProcurementInsurancePct))
            ? Number(cbsProcurementInsurancePct)
            : undefined,
        constructionInsurancePercent:
          cbsConstructionInsurancePct !== '' && !Number.isNaN(Number(cbsConstructionInsurancePct))
            ? Number(cbsConstructionInsurancePct)
            : undefined,
        liquidatedDamagesCapPercent:
          cbsLiquidatedDamagesCapPct !== '' && !Number.isNaN(Number(cbsLiquidatedDamagesCapPct))
            ? Number(cbsLiquidatedDamagesCapPct)
            : 10,
        hasForeignCurrencyPortion: Boolean(cbsHasForeignCurrency),
        foreignCurrencyCode: cbsHasForeignCurrency ? cbsForeignCurrencyCode || 'EUR' : undefined,
        baseExchangeRate:
          cbsHasForeignCurrency && cbsBaseExchangeRate !== '' && Number(cbsBaseExchangeRate) > 0
            ? Number(cbsBaseExchangeRate)
            : undefined,
        foreignCurrencyPortionPercent:
          cbsHasForeignCurrency && cbsForeignPortionPct !== '' && !Number.isNaN(Number(cbsForeignPortionPct))
            ? Math.max(0, Math.min(100, Number(cbsForeignPortionPct)))
            : undefined,
        adjustmentFixedCoeff:
          cbsAdjFixedCoeff !== '' && !Number.isNaN(Number(cbsAdjFixedCoeff))
            ? Math.max(0, Math.min(1, Number(cbsAdjFixedCoeff)))
            : undefined,
        adjustmentEngWeight:
          cbsAdjEngWeight !== '' && !Number.isNaN(Number(cbsAdjEngWeight))
            ? Math.max(0, Math.min(1, Number(cbsAdjEngWeight)))
            : undefined,
        adjustmentProcWeight:
          cbsAdjProcWeight !== '' && !Number.isNaN(Number(cbsAdjProcWeight))
            ? Math.max(0, Math.min(1, Number(cbsAdjProcWeight)))
            : undefined,
        adjustmentConstWeight:
          cbsAdjConstWeight !== '' && !Number.isNaN(Number(cbsAdjConstWeight))
            ? Math.max(0, Math.min(1, Number(cbsAdjConstWeight)))
            : undefined,
        advancePaymentDeductionPercent: (() => {
          const d = basics.advancePaymentDeductionPercent;
          if (d !== '' && d !== undefined && d !== null && !Number.isNaN(Number(d))) return Number(d);
          const a = basics.advancePaymentPercent;
          return a !== '' && a !== undefined && a !== null && !Number.isNaN(Number(a)) ? Number(a) : 0;
        })(),
        includeVat: Boolean(basics.includeVat),
        vatPercent: basics.includeVat
          ? basics.vatPercent !== '' && basics.vatPercent !== undefined && !Number.isNaN(Number(basics.vatPercent))
            ? Number(basics.vatPercent)
            : 10
          : 0,
      },
      financialCbsMapping:
        (contractType === 'CBS' || contractType === 'LUMP_SUM' || contractType === 'COST_PLUS') &&
        financialCbsClean.length > 0
          ? financialCbsClean
          : undefined,
      unitPriceDetails:
        contractType === 'UNIT_PRICE'
          ? {
              unbudgetedBasePriceListPolicy: unitPriceBaseListPolicy,
              applyContractCoefficientsToUnbudgetedBaseItems: unitPriceApplyCoeffs,
              customUnbudgetedBaseCoefficient: unitPriceApplyCoeffs
                ? undefined
                : Number(unitPriceCustomCoeff) > 0
                  ? Number(unitPriceCustomCoeff)
                  : 1,
              clauseReference: unitPriceClauseRef.trim() || undefined,
              blockUnapprovedNewPricesInStatements: unitPriceBlockUnapprovedInStatements,
              applyVatToMaterialsOnSite: unitPriceApplyVatToMaterialsOnSite,
              applyStatutoryToMaterialsOnSite: unitPriceApplyStatutoryToMaterialsOnSite,
            }
          : undefined,
    };

    try {
      localStorage.removeItem(draftStorageKey);
    } catch {}
    setRecoverableDraft(null);
    setLastAutoSavedTime(null);

    onCompleteContract(
      newContract,
      unifiedMapping,
      estimateItemsForTechOffice,
      planningActivitiesForSchedule,
      advancedExtras
    );
  };

  const CONTRACT_TYPE_CARDS: {
    id: 'UNIT_PRICE' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS';
    title: string;
    subtitle: string;
    desc: string;
    icon: any;
  }[] = [
    {
      id: 'UNIT_PRICE',
      title: 'فهرست‌بهایی (Unit Price)',
      subtitle: 'آحادبها، دفترچه‌ها و ضرایب پیمان',
      desc: 'بر اساس ردیف‌ها و فصول فهرست‌بها، ردیف‌های ستاره‌دار و اعمال خودکار ضرایب پیمان.',
      icon: Calculator,
    },
    {
      id: 'CBS',
      title: 'ساختار شکست هزینه (CBS)',
      subtitle: 'بسته‌های کاری و مراکز هزینه',
      desc: 'بر اساس بسته‌های کاری، کدهای WBS/CBS و تفکیک بودجه منابع (مواد، نیروی انسانی، تجهیزات).',
      icon: Layers,
    },
    {
      id: 'LUMP_SUM',
      title: 'سرجمع / مقطوع (Lump Sum)',
      subtitle: 'مراحل پرداخت (Milestones)',
      desc: 'بر اساس مبلغ مقطوع کل قرارداد و تفکیک درصد وزنی و شروط تحقق مراحل پرداخت.',
      icon: DollarSign,
    },
    {
      id: 'COST_PLUS',
      title: 'مدیریت پیمان (Cost-Plus / MC)',
      subtitle: 'هزینه اجرایی + درصد حق‌الزحمه',
      desc: 'بر اساس سقف بودجه بخش‌های اجرایی به علاوه درصد حق‌الزحمه مدیریت پیمان (ثابت یا تفکیکی).',
      icon: ShieldCheck,
    },
  ];

  const STEPS = [
    { num: 1 as const, title: 'اطلاعات پایه، نوع پیمان و تضامین', subtitle: 'مشخصات، کسورات و اسناد پیمان' },
    { num: 2 as const, title: 'ثبت برآورد مالی قرارداد', subtitle: 'اکسل پویا، ضرایب و فهرست‌بها' },
    { num: 3 as const, title: 'ثبت برنامه زمان‌بندی مبنا', subtitle: 'تقویم، فعالیت‌ها و وزن‌ها' },
    { num: 4 as const, title: 'اعتبارسنجی و پیش‌نمایش', subtitle: 'کنترل سلامت، S-Curve و گانت' },
  ];

  return (
    <ModalPortal adaptiveTheme>
      <div
        className="fixed inset-0 z-[140] flex items-center justify-center p-2 sm:p-4 bg-stone-950/75 backdrop-blur-md animate-fadeIn text-right"
        dir="rtl"
        data-modal="true"
        role="dialog"
        aria-modal="true"
      >
      <div className="bg-[#f5f5f7] dark:bg-[#1c1c1e] w-full max-w-6xl rounded-[24px] border border-white/70 dark:border-white/15 shadow-[0_32px_90px_rgba(0,0,0,0.55)] flex flex-col max-h-[94vh] overflow-hidden">
        {/* TOP HEADER & STEPPER */}
        <div className="bg-[#1c1c1e]/95 dark:bg-[#161618]/95 backdrop-blur-3xl text-white px-6 py-4 border-b border-white/10 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-[13px] bg-gradient-to-b from-amber-400 to-amber-500 text-stone-950 flex items-center justify-center shadow-[0_4px_12px_rgba(217,119,6,0.35),inset_0_1px_0.5px_rgba(255,255,255,0.6)] border border-amber-300/40 shrink-0">
                <FolderKanban size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base md:text-lg font-black text-white tracking-tight">
                    {editingProject
                      ? `مدیریت و ویرایش پرونده پیمان: ${basics.title || editingProject.title}`
                      : 'ثبت قرارداد جدید، برآورد اولیه و برنامه زمان‌بندی مبنا'}
                  </h2>
                </div>
                <p className="text-[11px] text-stone-400 font-medium mt-0.5">
                  مدیریت مشخصات پایه، کسورات، تضامین، الحاقیه‌های ماده ۲۹، برآورد مالی پویا و برنامه زمان‌بندی پیمان
                </p>
              </div>
            </div>

            {/* Live Financial & Readiness Badge Strip + Window Controls */}
            <div className="flex items-center gap-3">
              <div className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.06] border border-white/10 text-[11px]">
                <span className="text-stone-400">مبلغ برآورد:</span>
                <span className="font-black text-amber-400">
                  {estimateSummary.finalTotal.toLocaleString('en-US')} {basics.currency || 'ریال'}
                </span>
                <span className="text-stone-600">|</span>
                <span className="text-stone-400">وزن زمان‌بندی:</span>
                <span className={`font-black ${Math.abs(scheduleSummary.totalWeight - 100) <= 0.01 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {scheduleSummary.totalWeight}٪
                </span>
              </div>

              <div className="flex items-center gap-2 px-2 py-1.5 rounded-full bg-white/[0.06] border border-white/10 group/wtraffic" dir="ltr">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-3.5 h-3.5 rounded-full bg-[#ff5f57] border border-[#e0443e] flex items-center justify-center text-[#4d0000] cursor-pointer"
                  title="بستن پنجره پیمان"
                >
                  <span className="opacity-80 group-hover/wtraffic:opacity-100 text-[9px] font-black leading-none">×</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  className="w-3.5 h-3.5 rounded-full bg-[#febc2e] border border-[#dea123] flex items-center justify-center text-[#5c3c00] cursor-pointer"
                  title="بازگشت به گام اول"
                >
                  <span className="opacity-0 group-hover/wtraffic:opacity-100 text-[9px] font-black leading-none">−</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (currentStep === 1 && !validateStep1BeforeLeaving()) return;
                    setCurrentStep(4);
                  }}
                  className="w-3.5 h-3.5 rounded-full bg-[#28c840] border border-[#1aab29] flex items-center justify-center text-[#003b00] cursor-pointer"
                  title="پیش‌نمایش کامل و داشبورد گام ۴"
                >
                  <span className="opacity-0 group-hover/wtraffic:opacity-100 text-[8px] font-black leading-none">+</span>
                </button>
              </div>
            </div>
          </div>

          {/* Stepper Bar */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            {STEPS.map((st) => {
              const isActive = currentStep === st.num;
              const isCompleted = currentStep > st.num;
              return (
                <button
                  key={st.num}
                  type="button"
                  onClick={() => {
                    if (currentStep === 1 && st.num > 1 && !validateStep1BeforeLeaving()) return;
                    setStep1NavError(null);
                    setCurrentStep(st.num);
                  }}
                  className={`flex items-center gap-3 p-2.5 rounded-2xl border text-right transition-all cursor-pointer ${
                    isActive
                      ? 'bg-amber-500 text-stone-950 border-amber-400 shadow-md'
                      : isCompleted
                      ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/50 hover:bg-emerald-900/50'
                      : 'bg-stone-800/70 text-stone-400 border-stone-700/70 hover:bg-stone-800'
                  }`}
                >
                  <div
                    className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-black shrink-0 ${
                      isActive
                        ? 'bg-stone-950 text-amber-400'
                        : isCompleted
                        ? 'bg-emerald-500 text-stone-950'
                        : 'bg-stone-700 text-stone-300'
                    }`}
                  >
                    {isCompleted ? <Check size={14} strokeWidth={3} /> : st.num}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black truncate">{st.title}</div>
                    <div className={`text-[10px] truncate ${isActive ? 'text-stone-900 font-bold' : 'text-stone-400'}`}>
                      {st.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* WIZARD BODY */}
        <div className="flex-1 overflow-y-auto p-5 md:p-7 space-y-6 bg-stone-50/50 dark:bg-slate-950/50">
          {recoverableDraft && (
            <div className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-700/70 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 text-amber-950 dark:text-amber-100 font-bold">
                <Clock size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  پیش‌نویس ذخیره‌شده خودکار از «<strong className="font-black">{recoverableDraft.contractTitle}</strong>»
                  {recoverableDraft.contractNumber ? ` (${recoverableDraft.contractNumber})` : ''} در ساعت{' '}
                  <span className="font-mono">{recoverableDraft.savedTimeLabel}</span> موجود است.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleRestoreDraft}
                  className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-stone-950 font-black cursor-pointer whitespace-nowrap"
                >
                  بازیابی پیش‌نویس
                </button>
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 font-bold cursor-pointer whitespace-nowrap"
                >
                  حذف پیش‌نویس
                </button>
              </div>
            </div>
          )}
          {/* ========================================================= */}
          {/* STEP 1: CONTRACT BASICS, 4 CARDS & INTEGRATED WORKSPACE   */}
          {/* ========================================================= */}
          {currentStep === 1 && (
            <div className="space-y-5 animate-fadeIn">
              {/* 1. Contract Type Selection (Compact & Protected in Edit Mode, 4 Cards in New Mode) */}
              {(() => {
                const activeTypeCard = CONTRACT_TYPE_CARDS.find((c) => c.id === contractType);
                const isProjectApproved = Boolean(
                  editingProject &&
                    editingProject.approvalStatus !== 'PENDING_APPROVAL' &&
                    editingProject.approvalStatus !== 'REJECTED'
                );
                const isContractTypeLocked = Boolean(
                  editingProject && (hasFinancialExecutionHistory || isProjectApproved)
                );
                const showCompactEditBar = Boolean(
                  editingProject && (!showEditContractTypePicker || isContractTypeLocked) && activeTypeCard
                );

                if (showCompactEditBar && activeTypeCard) {
                  const ActiveIcon = activeTypeCard.icon;
                  return (
                    <div className="bg-white dark:bg-slate-900 px-4 py-3 rounded-2xl border border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-amber-500 text-stone-950 flex items-center justify-center shrink-0">
                          <ActiveIcon size={18} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-black text-stone-900 dark:text-white">{activeTypeCard.title}</span>
                            <span className="text-stone-300 dark:text-slate-700">·</span>
                            <span className="font-bold text-amber-700 dark:text-amber-400">{activeTypeCard.subtitle}</span>
                          </div>
                          <p className="text-[11px] text-stone-500 dark:text-slate-400 truncate mt-0.5">
                            {activeTypeCard.desc}
                          </p>
                        </div>
                      </div>

                      {isContractTypeLocked ? (
                        <div
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-stone-500 dark:text-slate-400 whitespace-nowrap shrink-0"
                          title="برای جلوگیری از ناهماهنگی صورت‌وضعیت‌ها، تعدیل و ساختار شکست، تغییر الگوی قرارداد پس از تأیید نهایی یا شروع عملیات قفل شده است."
                        >
                          <Lock size={13} className="text-amber-600 shrink-0" />
                          <span>
                            {hasFinancialExecutionHistory
                              ? 'قفل شده (دارای سوابق اجرایی/مالی)'
                              : 'قفل شده (قرارداد تأیید نهایی شده است)'}
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowEditContractTypePicker(true)}
                          className="px-3 py-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <RefreshCw size={13} />
                          <span>تغییر نوع پیمان</span>
                        </button>
                      )}
                    </div>
                  );
                }

                return (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-stone-800 dark:text-slate-100">
                        ۱. انتخاب نوع پیمان *
                      </h3>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[11px] font-bold ${
                            step1InvalidFields.contractType
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-stone-500 dark:text-slate-400'
                          }`}
                        >
                          {activeTypeCard
                            ? `الگوی انتخابی: ${activeTypeCard.title}`
                            : 'لطفاً الگوی قراردادی را انتخاب کنید'}
                        </span>
                        {editingProject && showEditContractTypePicker && (
                          <button
                            type="button"
                            onClick={() => setShowEditContractTypePicker(false)}
                            className="text-[11px] font-bold text-stone-500 hover:text-stone-800 dark:hover:text-white cursor-pointer"
                          >
                            انصراف
                          </button>
                        )}
                      </div>
                    </div>

                    <div
                      className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-2xl transition-all ${
                        step1InvalidFields.contractType ? 'p-1.5 ring-2 ring-rose-400/70 bg-rose-50/40 dark:bg-rose-950/20' : ''
                      }`}
                    >
                      {CONTRACT_TYPE_CARDS.map((card) => {
                        const Icon = card.icon;
                        const selected = contractType === card.id;
                        return (
                          <button
                            key={card.id}
                            type="button"
                            disabled={isContractTypeLocked}
                            onClick={() => {
                              if (isContractTypeLocked) return;
                              setContractType(card.id);
                              setStep1InvalidFields((prev) => ({ ...prev, contractType: false }));
                              if (editingProject) setShowEditContractTypePicker(false);
                            }}
                            className={`p-4 rounded-2xl border text-right transition-all flex flex-col justify-between ${
                              isContractTypeLocked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                            } ${
                              selected
                                ? 'bg-amber-50/80 dark:bg-amber-950/30 border-2 border-amber-500'
                                : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-800 hover:border-amber-300 dark:hover:border-amber-700'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between mb-2.5">
                                <div
                                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                                    selected
                                      ? 'bg-amber-500 text-stone-950'
                                      : 'bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300'
                                  }`}
                                >
                                  <Icon size={18} />
                                </div>
                                <div
                                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                                    selected ? 'border-amber-600 bg-amber-500 text-stone-950' : 'border-stone-300 dark:border-slate-700'
                                  }`}
                                >
                                  {selected && <Check size={12} strokeWidth={3} />}
                                </div>
                              </div>
                              <div className="text-xs font-black text-stone-900 dark:text-white">{card.title}</div>
                              <div className="text-[10.5px] font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                                {card.subtitle}
                              </div>
                              <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                                {card.desc}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* 2. Basic Fields, Parties, Amount & Legal Dates Card */}
              <div className="bg-white dark:bg-slate-900 p-5 md:p-6 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-stone-100 dark:border-slate-800 pb-3.5">
                  <h3 className="text-sm font-black text-stone-800 dark:text-slate-100">
                    ۲. مشخصات پایه، ارکان و زمان‌بندی پیمان
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={basics.projectType}
                      onChange={(e) => setBasics({ ...basics, projectType: e.target.value })}
                      className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-700 dark:text-slate-200 cursor-pointer"
                      title="حوزه اجرایی پروژه"
                    >
                      <option value="">حوزه اجرایی پروژه...</option>
                      <option value="عمرانی و زیرساختی">عمرانی و زیرساختی</option>
                      <option value="ساختمانی و ابنیه">ساختمانی و ابنیه</option>
                      <option value="صنعتی و نفت/گاز">صنعتی و نفت/گاز</option>
                      <option value="تاسیساتی و آب/برق">تاسیساتی و آب/برق</option>
                      <option value="EPC (طراحی، تامین و ساخت)">طراحی، تأمین و اجرا (EPC)</option>
                    </select>

                    <select
                      value={basics.status}
                      onChange={(e) => setBasics({ ...basics, status: e.target.value as any })}
                      className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-slate-100 cursor-pointer"
                      title="وضعیت چرخه عمر پیمان"
                    >
                      <option value="">وضعیت پیمان...</option>
                      <option value="ACTIVE">ابلاغ و در حال اجرا</option>
                      <option value="REGISTERED">ثبت اولیه</option>
                      <option value="PENDING">تعلیق / رسیدگی</option>
                      <option value="COMPLETED">تحویل موقت / قطعی</option>
                      <option value="ARCHIVED">اختتام و بایگانی</option>
                    </select>
                  </div>
                </div>

                {/* Row 1: Contract Title & Number */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2 space-y-1">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 block">
                      عنوان پروژه / قرارداد *
                    </label>
                    <input
                      type="text"
                      value={basics.title}
                      onChange={(e) => {
                        setBasics({ ...basics, title: e.target.value });
                        if (step1InvalidFields.title) setStep1InvalidFields((prev) => ({ ...prev, title: false }));
                      }}
                      placeholder="مثال: عملیات اجرایی احداث مخزن و ایستگاه پمپاژ..."
                      className={`w-full px-3.5 py-2.5 bg-stone-50 dark:bg-slate-800 border rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500 ${
                        step1InvalidFields.title ? 'border-rose-500 ring-1 ring-rose-400/50' : 'border-stone-200 dark:border-slate-700'
                      }`}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 block">
                      شماره قرارداد *
                    </label>
                    <input
                      type="text"
                      value={basics.number}
                      onChange={(e) => {
                        setBasics({ ...basics, number: e.target.value });
                        if (step1InvalidFields.number) setStep1InvalidFields((prev) => ({ ...prev, number: false }));
                      }}
                      placeholder="مثال: CON-1404-101"
                      className={`w-full px-3.5 py-2.5 bg-stone-50 dark:bg-slate-800 border rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500 ${
                        step1InvalidFields.number ? 'border-rose-500 ring-1 ring-rose-400/50' : 'border-stone-200 dark:border-slate-700'
                      }`}
                    />
                  </div>
                </div>

                {/* Row 2: Three Parties (Unified Single-Control Selector / Manual Toggle) */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Employer */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-stone-600 dark:text-slate-300">
                        کارفرما *
                      </label>
                      {employerOrgs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextManual = !manualOrgEntry.employer;
                            setManualOrgEntry((prev) => ({ ...prev, employer: nextManual }));
                            if (nextManual) {
                              setBasics((prev) => ({ ...prev, employerOrgId: '' }));
                            }
                          }}
                          className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer whitespace-nowrap"
                        >
                          {manualOrgEntry.employer ? 'انتخاب از سامانه' : 'ورود دستی'}
                        </button>
                      )}
                    </div>
                    {employerOrgs.length > 0 && !manualOrgEntry.employer ? (
                      <select
                        value={basics.employerOrgId || ''}
                        onChange={(e) => {
                          const orgId = e.target.value;
                          const org = employerOrgs.find((o) => o.id === orgId);
                          setBasics({
                            ...basics,
                            employerOrgId: orgId,
                            employer: org ? org.name : '',
                          });
                          if (step1InvalidFields.employer) setStep1InvalidFields((prev) => ({ ...prev, employer: false }));
                        }}
                        className={`w-full px-3 py-2.5 bg-stone-50 dark:bg-slate-800 border rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer ${
                          step1InvalidFields.employer ? 'border-rose-500 ring-1 ring-rose-400/50' : 'border-stone-200 dark:border-slate-700'
                        }`}
                      >
                        <option value="">انتخاب سازمان کارفرما...</option>
                        {employerOrgs.map((org) => {
                          const pmName = getOrgProjectManagerName(org.id);
                          return (
                            <option key={org.id} value={org.id}>
                              {org.name}{pmName ? ` (${pmName})` : ''}
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={basics.employer}
                        onChange={(e) => {
                          setBasics({ ...basics, employer: e.target.value, employerOrgId: '' });
                          if (step1InvalidFields.employer) setStep1InvalidFields((prev) => ({ ...prev, employer: false }));
                        }}
                        placeholder="نام رسمی دستگاه اجرایی / کارفرما..."
                        className={`w-full px-3.5 py-2.5 bg-stone-50 dark:bg-slate-800 border rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500 ${
                          step1InvalidFields.employer ? 'border-rose-500 ring-1 ring-rose-400/50' : 'border-stone-200 dark:border-slate-700'
                        }`}
                      />
                    )}
                    {basics.employerOrgId && (
                      <div className="text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                        <Check size={11} className="shrink-0" />
                        <span className="truncate">
                          متصل به سامانه{getOrgProjectManagerName(basics.employerOrgId) ? ` · مدیر پروژه: ${getOrgProjectManagerName(basics.employerOrgId)}` : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Contractor */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-stone-600 dark:text-slate-300">
                        پیمانکار *
                      </label>
                      {contractorOrgs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextManual = !manualOrgEntry.contractor;
                            setManualOrgEntry((prev) => ({ ...prev, contractor: nextManual }));
                            if (nextManual) {
                              setBasics((prev) => ({ ...prev, contractorOrgId: '' }));
                            }
                          }}
                          className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer whitespace-nowrap"
                        >
                          {manualOrgEntry.contractor ? 'انتخاب از سامانه' : 'ورود دستی'}
                        </button>
                      )}
                    </div>
                    {contractorOrgs.length > 0 && !manualOrgEntry.contractor ? (
                      <select
                        value={basics.contractorOrgId || ''}
                        onChange={(e) => {
                          const orgId = e.target.value;
                          const org = contractorOrgs.find((o) => o.id === orgId);
                          setBasics({
                            ...basics,
                            contractorOrgId: orgId,
                            contractor: org ? org.name : '',
                          });
                          if (step1InvalidFields.contractor) setStep1InvalidFields((prev) => ({ ...prev, contractor: false }));
                        }}
                        className={`w-full px-3 py-2.5 bg-stone-50 dark:bg-slate-800 border rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer ${
                          step1InvalidFields.contractor ? 'border-rose-500 ring-1 ring-rose-400/50' : 'border-stone-200 dark:border-slate-700'
                        }`}
                      >
                        <option value="">انتخاب سازمان پیمانکار...</option>
                        {contractorOrgs.map((org) => {
                          const pmName = getOrgProjectManagerName(org.id);
                          return (
                            <option key={org.id} value={org.id}>
                              {org.name}{pmName ? ` (${pmName})` : ''}
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={basics.contractor}
                        onChange={(e) => {
                          setBasics({ ...basics, contractor: e.target.value, contractorOrgId: '' });
                          if (step1InvalidFields.contractor) setStep1InvalidFields((prev) => ({ ...prev, contractor: false }));
                        }}
                        placeholder="نام رسمی شرکت پیمانکار..."
                        className={`w-full px-3.5 py-2.5 bg-stone-50 dark:bg-slate-800 border rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500 ${
                          step1InvalidFields.contractor ? 'border-rose-500 ring-1 ring-rose-400/50' : 'border-stone-200 dark:border-slate-700'
                        }`}
                      />
                    )}
                    {basics.contractorOrgId && (
                      <div className="text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                        <Check size={11} className="shrink-0" />
                        <span className="truncate">
                          متصل به سامانه{getOrgProjectManagerName(basics.contractorOrgId) ? ` · مدیر پروژه: ${getOrgProjectManagerName(basics.contractorOrgId)}` : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Consultant */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-stone-600 dark:text-slate-300">
                        مهندس مشاور / نظارت
                      </label>
                      {consultantOrgs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextManual = !manualOrgEntry.consultant;
                            setManualOrgEntry((prev) => ({ ...prev, consultant: nextManual }));
                            if (nextManual) {
                              setBasics((prev) => ({ ...prev, consultantOrgId: '' }));
                            }
                          }}
                          className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer whitespace-nowrap"
                        >
                          {manualOrgEntry.consultant ? 'انتخاب از سامانه' : 'ورود دستی'}
                        </button>
                      )}
                    </div>
                    {consultantOrgs.length > 0 && !manualOrgEntry.consultant ? (
                      <select
                        value={basics.consultantOrgId || ''}
                        onChange={(e) => {
                          const orgId = e.target.value;
                          const org = consultantOrgs.find((o) => o.id === orgId);
                          setBasics({
                            ...basics,
                            consultantOrgId: orgId,
                            consultant: org ? org.name : '',
                          });
                        }}
                        className="w-full px-3 py-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        <option value="">انتخاب سازمان مشاور...</option>
                        {consultantOrgs.map((org) => {
                          const pmName = getOrgProjectManagerName(org.id);
                          return (
                            <option key={org.id} value={org.id}>
                              {org.name}{pmName ? ` (${pmName})` : ''}
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={basics.consultant}
                        onChange={(e) => setBasics({ ...basics, consultant: e.target.value, consultantOrgId: '' })}
                        placeholder="نام مهندس مشاور یا دستگاه نظارت..."
                        className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    )}
                    {basics.consultantOrgId && (
                      <div className="text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                        <Check size={11} className="shrink-0" />
                        <span className="truncate">
                          متصل به سامانه{getOrgProjectManagerName(basics.consultantOrgId) ? ` · مدیر پروژه: ${getOrgProjectManagerName(basics.consultantOrgId)}` : ''}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Row 3: Initial Contract Amount + Integrated Currency Selector + Location */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2 space-y-1">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 flex items-center justify-between gap-2">
                      <span>مبلغ اولیه قرارداد *</span>
                      <span className="text-[10.5px] font-medium text-stone-400">
                        تغییر واحد مالی کلیه مبالغ برآورد، تضامین و الحاقیه‌ها را خودکار تبدیل می‌کند
                      </span>
                    </label>
                    <div className="flex items-stretch gap-2">
                      <input
                        type="text"
                        value={formatThreeByThree(basics.initialAmount)}
                        onChange={(e) => {
                          const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                          setBasics({ ...basics, initialAmount: clean ? Number(clean) : 0 });
                        }}
                        placeholder="مثال: 50,000,000,000"
                        className="flex-1 px-3.5 py-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-black tabular-nums text-stone-900 dark:text-white ltr text-left focus:outline-none focus:border-amber-500"
                      />
                      <select
                        value={basics.currency || 'ریال'}
                        onChange={(e) => handleCurrencyChange(e.target.value as any)}
                        aria-label="واحد مالی قرارداد"
                        className="w-28 px-3 py-2.5 bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-black text-stone-800 dark:text-white cursor-pointer shrink-0"
                      >
                        <option value="ریال">ریال</option>
                        <option value="تومان">تومان</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 block">
                      محل اجرای پروژه
                    </label>
                    <input
                      type="text"
                      value={basics.location}
                      onChange={(e) => setBasics({ ...basics, location: e.target.value })}
                      placeholder="مثال: استان تهران، منطقه ۲۲"
                      className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* Row 4: Legal Dates & Live Contract Duration */}
                <div className="pt-3.5 border-t border-stone-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-black text-stone-700 dark:text-slate-200 flex items-center gap-1.5">
                      <Calendar size={14} className="text-amber-600" />
                      <span>تاریخ‌های قانونی و مدت پیمان (شمسی)</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold tabular-nums text-stone-600 dark:text-slate-300">
                      <span>
                        مدت اولیه:{' '}
                        <strong className="text-stone-900 dark:text-white">
                          {basics.startDate && basics.endDate
                            ? Math.max(0, shamsiDiffDays(basics.startDate, basics.endDate))
                            : 0}{' '}
                          روز
                        </strong>
                      </span>
                      {article29Metrics.totalExtDays !== 0 && basics.endDate && (
                        <>
                          <span className="text-stone-300 dark:text-slate-700">·</span>
                          <span className="text-blue-700 dark:text-blue-400">
                            پایان جاری با تمدید ({article29Metrics.totalExtDays > 0 ? `+${article29Metrics.totalExtDays}` : article29Metrics.totalExtDays} روز):{' '}
                            <strong className="font-mono">{article29Metrics.currentEndDate}</strong>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-stone-500 dark:text-slate-400 block">
                        تاریخ ابلاغ قرارداد
                      </label>
                      <ShamsiDatePicker
                        value={basics.issueDate}
                        onChange={(val) => setBasics({ ...basics, issueDate: val })}
                        placeholder="مثال: 1404/01/10"
                        inputClassName="!px-3.5 !py-2.5 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-xs !font-bold !text-stone-900 dark:!text-white"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-stone-500 dark:text-slate-400 block">
                        تاریخ تحویل کارگاه
                      </label>
                      <ShamsiDatePicker
                        value={basics.siteDeliveryDate}
                        onChange={(val) => setBasics({ ...basics, siteDeliveryDate: val })}
                        placeholder="مثال: 1404/01/15"
                        inputClassName="!px-3.5 !py-2.5 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-xs !font-bold !text-stone-900 dark:!text-white"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                        تاریخ شروع پیمان *
                      </label>
                      <ShamsiDatePicker
                        value={basics.startDate}
                        onChange={(val) => {
                          setBasics({ ...basics, startDate: val });
                          if (step1InvalidFields.startDate) setStep1InvalidFields((prev) => ({ ...prev, startDate: false }));
                        }}
                        placeholder="مثال: 1404/01/15"
                        inputClassName={`!px-3.5 !py-2.5 !bg-stone-50 dark:!bg-slate-800 !rounded-xl !text-xs !font-bold !text-stone-900 dark:!text-white ${
                          step1InvalidFields.startDate
                            ? '!border-rose-500'
                            : '!border-stone-200 dark:!border-slate-700'
                        }`}
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                        تاریخ پایان اولیه *
                      </label>
                      <ShamsiDatePicker
                        value={basics.endDate}
                        onChange={(val) => {
                          setBasics({ ...basics, endDate: val });
                          if (step1InvalidFields.endDate) setStep1InvalidFields((prev) => ({ ...prev, endDate: false }));
                        }}
                        placeholder="مثال: 1405/01/15"
                        inputClassName={`!px-3.5 !py-2.5 !bg-stone-50 dark:!bg-slate-800 !rounded-xl !text-xs !font-bold !text-stone-900 dark:!text-white ${
                          step1InvalidFields.endDate
                            ? '!border-rose-500'
                            : '!border-stone-200 dark:!border-slate-700'
                        }`}
                      />
                    </div>
                  </div>

                  {step1DateWarning && (
                    <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                      <AlertTriangle size={14} className="shrink-0" />
                      <span>{step1DateWarning}</span>
                    </div>
                  )}
                </div>

                {/* SUPPLEMENTARY CONTRACT DRAWERS (Deductions, Warranties, Revisions/Article 29, Attachments & Notes) */}
                <div className="pt-4 border-t border-stone-100 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-stone-700 dark:text-slate-200 flex items-center gap-1.5">
                      <Sliders size={14} className="text-amber-600" />
                      <span>بخش‌های تکمیلی پرونده پیمان</span>
                    </span>
                    {revisions.length > 0 && (
                      <span className="text-[11px] font-black tabular-nums text-amber-700 dark:text-amber-400">
                        سقف جاری با الحاقیه‌ها: {formatThreeByThree(article29Metrics.currentCeiling)} {basics.currency || 'ریال'}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveAdvancedDrawer(activeAdvancedDrawer === 'DEDUCTIONS' ? 'NONE' : 'DEDUCTIONS')}
                      className={`p-3 rounded-xl border text-right flex items-center justify-between gap-2 transition-all cursor-pointer ${
                        activeAdvancedDrawer === 'DEDUCTIONS'
                          ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-400 text-amber-900 dark:text-amber-300'
                          : 'bg-stone-50 dark:bg-slate-800/70 border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:border-stone-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Sliders size={15} className="text-amber-600 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-black truncate">کسورات قانونی و شرایط پرداخت</div>
                          <div className="text-[10.5px] text-stone-500 dark:text-slate-400 tabular-nums truncate">
                            پیش‌پرداخت {basics.advancePaymentPercent === '' ? 0 : basics.advancePaymentPercent}٪ · حسن‌کار{' '}
                            {basics.goodPerformanceRetentionPercent === '' ? 10 : basics.goodPerformanceRetentionPercent}٪
                          </div>
                        </div>
                      </div>
                      {activeAdvancedDrawer === 'DEDUCTIONS' ? <ChevronUp size={15} className="shrink-0" /> : <ChevronDown size={15} className="shrink-0" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveAdvancedDrawer(activeAdvancedDrawer === 'WARRANTIES' ? 'NONE' : 'WARRANTIES')}
                      className={`p-3 rounded-xl border text-right flex items-center justify-between gap-2 transition-all cursor-pointer ${
                        activeAdvancedDrawer === 'WARRANTIES'
                          ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-400 text-amber-900 dark:text-amber-300'
                          : 'bg-stone-50 dark:bg-slate-800/70 border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:border-stone-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Landmark size={15} className="text-amber-600 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-black truncate">تضامین بانکی و بیمه‌نامه‌ها</div>
                          <div className="text-[10.5px] text-stone-500 dark:text-slate-400 tabular-nums truncate">
                            {warranties.length} سند
                            {warrantyExpirySummary.expiredCount > 0 && (
                              <span className="text-rose-600 dark:text-rose-400 font-bold">
                                {' '}· {warrantyExpirySummary.expiredCount} منقضی
                              </span>
                            )}
                            {warrantyExpirySummary.expiringSoonCount > 0 && (
                              <span className="text-amber-700 dark:text-amber-400 font-bold">
                                {' '}· {warrantyExpirySummary.expiringSoonCount} نزدیک انقضا
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {activeAdvancedDrawer === 'WARRANTIES' ? <ChevronUp size={15} className="shrink-0" /> : <ChevronDown size={15} className="shrink-0" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveAdvancedDrawer(activeAdvancedDrawer === 'REVISIONS' ? 'NONE' : 'REVISIONS')}
                      className={`p-3 rounded-xl border text-right flex items-center justify-between gap-2 transition-all cursor-pointer ${
                        activeAdvancedDrawer === 'REVISIONS'
                          ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-400 text-amber-900 dark:text-amber-300'
                          : 'bg-stone-50 dark:bg-slate-800/70 border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:border-stone-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <History size={15} className="text-amber-600 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-black truncate">
                            {contractType === 'COST_PLUS'
                              ? 'الحاقیه‌ها و سقف GMP'
                              : contractType === 'LUMP_SUM'
                                ? 'الحاقیه‌ها و سقف تغییرات سرجمع'
                                : contractType === 'CBS'
                                  ? 'الحاقیه‌ها و سقف ساختار شکست'
                                  : 'الحاقیه‌ها و ماده ۲۹ (۲۵٪)'}
                          </div>
                          <div
                            className={`text-[10.5px] tabular-nums truncate ${
                              contractType !== 'COST_PLUS' &&
                              (article29Metrics.isOver25 || article29Metrics.isNewWorkOver10)
                                ? 'text-rose-600 dark:text-rose-400 font-bold'
                                : 'text-stone-500 dark:text-slate-400'
                            }`}
                          >
                            {revisions.length} الحاقیه · +{article29Metrics.positivePct}٪ / -{article29Metrics.negativePct}٪
                          </div>
                        </div>
                      </div>
                      {activeAdvancedDrawer === 'REVISIONS' ? <ChevronUp size={15} className="shrink-0" /> : <ChevronDown size={15} className="shrink-0" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveAdvancedDrawer(activeAdvancedDrawer === 'ATTACHMENTS' ? 'NONE' : 'ATTACHMENTS')}
                      className={`p-3 rounded-xl border text-right flex items-center justify-between gap-2 transition-all cursor-pointer ${
                        activeAdvancedDrawer === 'ATTACHMENTS'
                          ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-400 text-amber-900 dark:text-amber-300'
                          : 'bg-stone-50 dark:bg-slate-800/70 border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:border-stone-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Paperclip size={15} className="text-amber-600 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-black truncate">پیوست‌ها و یادداشت‌ها</div>
                          <div className="text-[10.5px] text-stone-500 dark:text-slate-400 tabular-nums truncate">
                            {attachments.length} فایل · {notes.length} یادداشت
                          </div>
                        </div>
                      </div>
                      {activeAdvancedDrawer === 'ATTACHMENTS' ? <ChevronUp size={15} className="shrink-0" /> : <ChevronDown size={15} className="shrink-0" />}
                    </button>
                  </div>

                  {/* Drawer 1: Legal Deductions & Payment Terms */}
                  {activeAdvancedDrawer === 'DEDUCTIONS' && (() => {
                    const initAmt = Number(basics.initialAmount) || 0;
                    const advPct = basics.advancePaymentPercent === '' ? 0 : Number(basics.advancePaymentPercent) || 0;
                    const retPct =
                      basics.goodPerformanceRetentionPercent === '' ? 10 : Number(basics.goodPerformanceRetentionPercent) || 0;
                    const advEquiv = Math.round((initAmt * advPct) / 100);
                    const retEquiv = Math.round((initAmt * retPct) / 100);
                    const curr = basics.currency || 'ریال';

                    return (
                      <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-4 animate-fadeIn">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                              پیش‌پرداخت (٪)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              value={basics.advancePaymentPercent}
                              onChange={(e) => {
                                const val = e.target.value === '' ? ('' as any) : Number(e.target.value);
                                setBasics((prev) => ({
                                  ...prev,
                                  advancePaymentPercent: val,
                                  advancePaymentDeductionPercent:
                                    prev.advancePaymentDeductionPercent === '' ? val : prev.advancePaymentDeductionPercent,
                                }));
                              }}
                              placeholder="پیش‌فرض: 0"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                            />
                            {initAmt > 0 && advPct > 0 && (
                              <div className="text-[10.5px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
                                معادل: {formatThreeByThree(advEquiv)} {curr}
                              </div>
                            )}
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                              استهلاک پیش‌پرداخت در دوره (٪)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              value={basics.advancePaymentDeductionPercent}
                              onChange={(e) =>
                                setBasics({
                                  ...basics,
                                  advancePaymentDeductionPercent: e.target.value === '' ? ('' as any) : Number(e.target.value),
                                })
                              }
                              placeholder="معادل درصد پیش‌پرداخت"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                              سپرده حسن انجام کار (٪)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              value={basics.goodPerformanceRetentionPercent}
                              onChange={(e) =>
                                setBasics({
                                  ...basics,
                                  goodPerformanceRetentionPercent: e.target.value === '' ? ('' as any) : Number(e.target.value),
                                })
                              }
                              placeholder="پیش‌فرض: 10"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                            />
                            {initAmt > 0 && retPct > 0 && (
                              <div className="text-[10.5px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
                                سقف سپرده: {formatThreeByThree(retEquiv)} {curr}
                              </div>
                            )}
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                              حق بیمه پیمان (٪)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.1"
                              value={basics.insurancePercent}
                              onChange={(e) =>
                                setBasics({
                                  ...basics,
                                  insurancePercent: e.target.value === '' ? ('' as any) : Number(e.target.value),
                                })
                              }
                              placeholder="پیش‌فرض: 5.3"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                            />
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300">مالیات تکلیفی (٪)</label>
                              <label className="flex items-center gap-1 text-[10.5px] font-bold text-amber-700 dark:text-amber-400 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={basics.isTaxExempt}
                                  onChange={(e) => setBasics({ ...basics, isTaxExempt: e.target.checked })}
                                  className="rounded accent-amber-500"
                                />
                                <span>معاف</span>
                              </label>
                            </div>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.1"
                              disabled={basics.isTaxExempt}
                              value={basics.isTaxExempt ? 0 : basics.taxPercent}
                              onChange={(e) =>
                                setBasics({ ...basics, taxPercent: e.target.value === '' ? ('' as any) : Number(e.target.value) })
                              }
                              placeholder="پیش‌فرض: 3"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums disabled:opacity-50"
                            />
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300">ارزش افزوده VAT (٪)</label>
                              <label className="flex items-center gap-1 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={basics.includeVat}
                                  onChange={(e) => setBasics({ ...basics, includeVat: e.target.checked })}
                                  className="rounded accent-emerald-500"
                                />
                                <span>مشمول</span>
                              </label>
                            </div>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              disabled={!basics.includeVat}
                              value={basics.includeVat ? basics.vatPercent : 0}
                              onChange={(e) =>
                                setBasics({ ...basics, vatPercent: e.target.value === '' ? ('' as any) : Number(e.target.value) })
                              }
                              placeholder="پیش‌فرض: 10"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums disabled:opacity-50"
                            />
                          </div>

                          {contractType !== 'LUMP_SUM' && contractType !== 'COST_PLUS' && (
                            <div className="space-y-1">
                              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                                مصالح پای‌کار — ماده ۳۷ (٪)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="1"
                                value={basics.materialsOnSitePercent}
                                onChange={(e) =>
                                  setBasics({
                                    ...basics,
                                    materialsOnSitePercent: e.target.value === '' ? ('' as any) : Number(e.target.value),
                                  })
                                }
                                placeholder="پیش‌فرض: 70"
                                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                              />
                            </div>
                          )}

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                              دوره تضمین (ماه)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={basics.guaranteePeriodMonths}
                              onChange={(e) =>
                                setBasics({
                                  ...basics,
                                  guaranteePeriodMonths: e.target.value === '' ? ('' as any) : Number(e.target.value),
                                })
                              }
                              placeholder="پیش‌فرض: 12"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                            />
                          </div>

                          {contractType === 'CBS' && (
                            <div className="sm:col-span-2 lg:col-span-4 p-4 bg-amber-50/50 dark:bg-slate-800/70 border border-amber-200/80 dark:border-slate-700 rounded-2xl space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/60 dark:border-slate-700 pb-2">
                                <div>
                                  <div className="text-xs font-black text-stone-800 dark:text-slate-100">
                                    ضوابط تخصصی پیمان EPC / CBS (نشریه ۵۴۹۰)
                                  </div>
                                  <div className="text-[10px] text-stone-500 dark:text-slate-400">
                                    سقف تغییر محدوده (ماده ۲۲)، الگوی تعدیل، جریمه تأخیر، بیمه تفکیکی E/P/C و بخش ارزی
                                  </div>
                                </div>
                                <label className="flex items-center gap-2 px-3 py-1.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={basics.cbsIsAdjustable}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setBasics({ ...basics, cbsIsAdjustable: checked });
                                      setCbsAdjustmentIndexType(checked ? (cbsAdjustmentIndexType === 'FIXED_NO_ADJUSTMENT' ? 'INDEX_BASED' : cbsAdjustmentIndexType) : 'FIXED_NO_ADJUSTMENT');
                                    }}
                                    className="w-4 h-4 rounded accent-amber-500 cursor-pointer"
                                  />
                                  <span className="text-[11px] font-black text-stone-700 dark:text-slate-200">پیمان مشمول تعدیل</span>
                                </label>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <div className="space-y-1">
                                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                                    سقف تغییر محدوده ماده ۲۲ (٪)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    step={0.5}
                                    value={cbsMaxVariationCeilingPct}
                                    onChange={(e) =>
                                      setCbsMaxVariationCeilingPct(
                                        e.target.value === '' ? 0 : Math.max(0, Number(e.target.value))
                                      )
                                    }
                                    placeholder="پیش‌فرض: 20"
                                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                                    سقف جریمه تأخیر (LD Cap ٪)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={50}
                                    step={0.5}
                                    value={cbsLiquidatedDamagesCapPct}
                                    onChange={(e) =>
                                      setCbsLiquidatedDamagesCapPct(
                                        e.target.value === '' ? '' : Math.max(0, Number(e.target.value))
                                      )
                                    }
                                    placeholder="پیش‌فرض: 10"
                                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                                    الگوی تعدیل قرارداد
                                  </label>
                                  <select
                                    disabled={!basics.cbsIsAdjustable}
                                    value={basics.cbsIsAdjustable ? cbsAdjustmentIndexType : 'FIXED_NO_ADJUSTMENT'}
                                    onChange={(e) => setCbsAdjustmentIndexType(e.target.value as any)}
                                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold disabled:opacity-50"
                                  >
                                    <option value="FIXED_NO_ADJUSTMENT">ثابت (فاقد تعدیل)</option>
                                    <option value="INDEX_BASED">تعدیل شاخصی (سازمان برنامه)</option>
                                    <option value="FORMULA_BASED">تعدیل فرمولی اختصاصی</option>
                                  </select>
                                </div>

                                <div className="flex items-center justify-between px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl self-end">
                                  <div>
                                    <div className="text-[11px] font-black text-stone-700 dark:text-slate-200">دارای بخش ارزی</div>
                                    <div className="text-[10px] text-stone-400">تجهیزات / لایسنس خارجی</div>
                                  </div>
                                  <input
                                    type="checkbox"
                                    checked={cbsHasForeignCurrency}
                                    onChange={(e) => setCbsHasForeignCurrency(e.target.checked)}
                                    className="w-4 h-4 rounded accent-amber-500 cursor-pointer"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                                    بیمه مهندسی E (٪)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={30}
                                    step={0.1}
                                    value={cbsEngineeringInsurancePct}
                                    onChange={(e) =>
                                      setCbsEngineeringInsurancePct(e.target.value === '' ? '' : Number(e.target.value))
                                    }
                                    placeholder="مثلاً 16.67"
                                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                                    بیمه تدارکات P (٪)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={30}
                                    step={0.1}
                                    value={cbsProcurementInsurancePct}
                                    onChange={(e) =>
                                      setCbsProcurementInsurancePct(e.target.value === '' ? '' : Number(e.target.value))
                                    }
                                    placeholder="مثلاً 0 (معاف/ترخیص)"
                                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                                    بیمه اجرا و نصب C (٪)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={30}
                                    step={0.1}
                                    value={cbsConstructionInsurancePct}
                                    onChange={(e) =>
                                      setCbsConstructionInsurancePct(e.target.value === '' ? '' : Number(e.target.value))
                                    }
                                    placeholder="مثلاً 7.8"
                                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                                  />
                                </div>

                                {cbsHasForeignCurrency && (
                                  <div className="grid grid-cols-3 gap-2">
                                    <div className="space-y-1">
                                      <label className="text-[10px] font-bold text-stone-600 dark:text-slate-300 block">ارز</label>
                                      <select
                                        value={cbsForeignCurrencyCode}
                                        onChange={(e) => setCbsForeignCurrencyCode(e.target.value)}
                                        className="w-full px-2 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                                      >
                                        <option value="EUR">EUR</option>
                                        <option value="USD">USD</option>
                                        <option value="CNY">CNY</option>
                                        <option value="AED">AED</option>
                                      </select>
                                    </div>
                                    <div className="space-y-1">
                                      <label className="text-[10px] font-bold text-stone-600 dark:text-slate-300 block">نرخ مبنا</label>
                                      <input
                                        type="number"
                                        min={0}
                                        value={cbsBaseExchangeRate}
                                        onChange={(e) =>
                                          setCbsBaseExchangeRate(e.target.value === '' ? '' : Number(e.target.value))
                                        }
                                        placeholder="ریال"
                                        className="w-full px-2 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                                      />
                                    </div>
                                    <div className="space-y-1">
                                      <label className="text-[10px] font-bold text-stone-600 dark:text-slate-300 block">سهم ارزی (٪)</label>
                                      <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        step="1"
                                        value={cbsForeignPortionPct}
                                        onChange={(e) =>
                                          setCbsForeignPortionPct(
                                            e.target.value === ''
                                              ? ''
                                              : Math.max(0, Math.min(100, Number(e.target.value)))
                                          )
                                        }
                                        placeholder="۰"
                                        className="w-full px-2 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                                      />
                                    </div>
                                  </div>
                                )}

                                {basics.cbsIsAdjustable && cbsAdjustmentIndexType === 'FORMULA_BASED' && (
                                  <div className="sm:col-span-2 lg:col-span-4 space-y-2.5 bg-indigo-50/50 dark:bg-indigo-950/20 p-3 rounded-xl border border-indigo-200/70 dark:border-indigo-800/60">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-[11px] font-black text-indigo-900 dark:text-indigo-200">
                                        ضرایب ساخت‌یافته فرمول تعدیل EPC (نشریه ۵۴۹۰)
                                      </span>
                                      <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 font-mono">
                                        سهم مشمول تعدیل: {(Math.max(0, 1 - (Number(cbsAdjFixedCoeff) || 0)) * 100).toFixed(0)}٪
                                      </span>
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                      <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-indigo-800 dark:text-indigo-300 block">
                                          ضریب ثابت غیرمشمول (a)
                                        </label>
                                        <input
                                          type="number"
                                          min={0}
                                          max={1}
                                          step="0.01"
                                          value={cbsAdjFixedCoeff}
                                          onChange={(e) =>
                                            setCbsAdjFixedCoeff(
                                              e.target.value === ''
                                                ? ''
                                                : Math.max(0, Math.min(1, Number(e.target.value)))
                                            )
                                          }
                                          placeholder="مثلاً 0.15"
                                          className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 rounded-xl text-xs font-bold tabular-nums"
                                        />
                                      </div>
                                      <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-sky-800 dark:text-sky-300 block">
                                          وزن مهندسی (b)
                                        </label>
                                        <input
                                          type="number"
                                          min={0}
                                          max={1}
                                          step="0.01"
                                          value={cbsAdjEngWeight}
                                          onChange={(e) =>
                                            setCbsAdjEngWeight(
                                              e.target.value === ''
                                                ? ''
                                                : Math.max(0, Math.min(1, Number(e.target.value)))
                                            )
                                          }
                                          placeholder="مثلاً 0.15"
                                          className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-700 rounded-xl text-xs font-bold tabular-nums"
                                        />
                                      </div>
                                      <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-violet-800 dark:text-violet-300 block">
                                          وزن تدارکات (c)
                                        </label>
                                        <input
                                          type="number"
                                          min={0}
                                          max={1}
                                          step="0.01"
                                          value={cbsAdjProcWeight}
                                          onChange={(e) =>
                                            setCbsAdjProcWeight(
                                              e.target.value === ''
                                                ? ''
                                                : Math.max(0, Math.min(1, Number(e.target.value)))
                                            )
                                          }
                                          placeholder="مثلاً 0.40"
                                          className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-violet-200 dark:border-violet-700 rounded-xl text-xs font-bold tabular-nums"
                                        />
                                      </div>
                                      <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-amber-800 dark:text-amber-300 block">
                                          وزن اجرا (d)
                                        </label>
                                        <input
                                          type="number"
                                          min={0}
                                          max={1}
                                          step="0.01"
                                          value={cbsAdjConstWeight}
                                          onChange={(e) =>
                                            setCbsAdjConstWeight(
                                              e.target.value === ''
                                                ? ''
                                                : Math.max(0, Math.min(1, Number(e.target.value)))
                                            )
                                          }
                                          placeholder="مثلاً 0.30"
                                          className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-700 rounded-xl text-xs font-bold tabular-nums"
                                        />
                                      </div>
                                    </div>
                                    <div className="space-y-1">
                                      <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                                        شرح فرمول تعدیل اختصاصی
                                      </label>
                                      <input
                                        type="text"
                                        value={cbsAdjustmentFormulaNotes}
                                        onChange={(e) => setCbsAdjustmentFormulaNotes(e.target.value)}
                                        placeholder="مثال: ضریب تعدیل ترکیبی بر اساس ۴۰٪ شاخص فولاد + ۳۰٪ تجهیزات + ۳۰٪ دستمزد..."
                                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                                      />
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          <div className={contractType === 'CBS' ? 'sm:col-span-2 lg:col-span-4 space-y-1' : 'sm:col-span-2 lg:col-span-4 space-y-1'}>
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                              نحوه و شرایط پرداخت پیمان
                            </label>
                            <input
                              type="text"
                              value={basics.paymentTerms}
                              onChange={(e) => setBasics({ ...basics, paymentTerms: e.target.value })}
                              placeholder="مثال: پرداخت صورت‌وضعیت‌های ماهانه ظرف ۱۵ روز پس از تأیید مهندس مشاور طبق ماده ۳۷ شرایط عمومی پیمان..."
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Drawer 2: Bank Warranties & Insurances */}
                  {activeAdvancedDrawer === 'WARRANTIES' && (() => {
                    const suggestedAmt = getSuggestedWarrantyAmount(newWarranty.type);
                    const todayShamsi = getTodayShamsi();
                    const warrantyTypeLabels: Record<string, string> = {
                      PERFORMANCE_BOND: 'انجام تعهدات',
                      ADVANCE_PAYMENT: 'پیش‌پرداخت',
                      RETAINAGE: 'حسن انجام کار',
                      BID_BOND: 'شرکت در مناقصه',
                      INSURANCE_CAR: 'بیمه‌نامه CAR',
                      THIRD_PARTY_INSURANCE: 'بیمه ثالث',
                    };

                    return (
                      <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-4 animate-fadeIn">
                        {/* Clean 3-Column Add Warranty Form */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">نوع تضمین / بیمه *</label>
                            <select
                              value={newWarranty.type}
                              onChange={(e) => {
                                setNewWarranty({ ...newWarranty, type: e.target.value as any });
                                setWarrantyFormError(null);
                              }}
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                            >
                              <option value="">انتخاب نوع تضمین...</option>
                              <option value="PERFORMANCE_BOND">ضمانت‌نامه انجام تعهدات (۵٪)</option>
                              <option value="ADVANCE_PAYMENT">ضمانت‌نامه پیش‌پرداخت</option>
                              <option value="RETAINAGE">ضمانت‌نامه حسن انجام کار (آزادسازی کسور)</option>
                              <option value="BID_BOND">ضمانت‌نامه شرکت در مناقصه</option>
                              <option value="INSURANCE_CAR">بیمه‌نامه تمام‌خطر پیمانکاران (CAR)</option>
                              <option value="THIRD_PARTY_INSURANCE">بیمه مسئولیت مدنی و ثالث</option>
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">بانک / شرکت بیمه‌گر *</label>
                            <input
                              type="text"
                              value={newWarranty.issuerBank}
                              onChange={(e) => {
                                setNewWarranty({ ...newWarranty, issuerBank: e.target.value });
                                setWarrantyFormError(null);
                              }}
                              placeholder="مثال: بانک ملت / بیمه ایران"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">شماره سند *</label>
                            <input
                              type="text"
                              value={newWarranty.referenceNumber}
                              onChange={(e) => {
                                setNewWarranty({ ...newWarranty, referenceNumber: e.target.value });
                                setWarrantyFormError(null);
                              }}
                              placeholder="مثال: BG-1404-8821"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                            />
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300">
                                مبلغ ({basics.currency || 'ریال'})
                              </label>
                              {suggestedAmt > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setNewWarranty((prev) => ({ ...prev, amount: suggestedAmt }))}
                                  className="text-[10.5px] font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer tabular-nums"
                                  title="درج مبلغ پیشنهادی مطابق درصد قانونی قرارداد"
                                >
                                  مبلغ پیشنهادی ({formatThreeByThree(suggestedAmt)})
                                </button>
                              )}
                            </div>
                            <input
                              type="text"
                              value={formatThreeByThree(newWarranty.amount)}
                              onChange={(e) => {
                                const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                                setNewWarranty({ ...newWarranty, amount: clean ? Number(clean) : 0 });
                              }}
                              placeholder="مثال: 2,500,000,000"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums ltr text-left"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">تاریخ صدور</label>
                            <ShamsiDatePicker
                              value={newWarranty.issueDate || ''}
                              onChange={(val) => setNewWarranty({ ...newWarranty, issueDate: val })}
                              placeholder="مثال: 1404/01/15"
                              inputClassName="!px-3 !py-2 !bg-white dark:!bg-slate-900 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-xs !font-bold"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">تاریخ سررسید / انقضا</label>
                            <ShamsiDatePicker
                              value={newWarranty.expiryDate || ''}
                              onChange={(val) => setNewWarranty({ ...newWarranty, expiryDate: val })}
                              placeholder="مثال: 1405/01/15"
                              inputClassName="!px-3 !py-2 !bg-white dark:!bg-slate-900 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-xs !font-bold"
                            />
                          </div>

                          <div className="sm:col-span-2 space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">توضیحات / شعبه صادرکننده</label>
                            <input
                              type="text"
                              value={newWarranty.description}
                              onChange={(e) => setNewWarranty({ ...newWarranty, description: e.target.value })}
                              placeholder="مثال: شعبه مرکزی تهران، کد ۱۲۰۴ — قابل تمدید به درخواست کارفرما"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              if (!newWarranty.type || !newWarranty.issuerBank.trim() || !newWarranty.referenceNumber.trim()) {
                                setWarrantyFormError('لطفاً نوع تضمین، نام بانک/بیمه‌گر و شماره سند را وارد نمایید.');
                                return;
                              }
                              setWarrantyFormError(null);
                              setWarranties((prev) => [
                                ...prev,
                                {
                                  id: `w_${Date.now()}`,
                                  type: (newWarranty.type as any) || 'PERFORMANCE_BOND',
                                  issuerBank: newWarranty.issuerBank.trim(),
                                  referenceNumber: newWarranty.referenceNumber.trim(),
                                  amount: Number(newWarranty.amount) || 0,
                                  issueDate: newWarranty.issueDate || basics.startDate || getTodayShamsi(),
                                  expiryDate: newWarranty.expiryDate || basics.endDate || '',
                                  status: 'ACTIVE',
                                  description: newWarranty.description.trim(),
                                },
                              ]);
                              setNewWarranty({
                                type: '',
                                issuerBank: '',
                                referenceNumber: '',
                                amount: 0,
                                issueDate: '',
                                expiryDate: '',
                                status: 'ACTIVE',
                                description: '',
                              });
                            }}
                            className="px-4 py-2 bg-stone-900 dark:bg-amber-500 hover:bg-stone-800 dark:hover:bg-amber-600 text-white dark:text-stone-950 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Plus size={14} />
                            <span>ثبت تضمین</span>
                          </button>
                        </div>

                        {warrantyFormError && (
                          <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                            <AlertCircle size={14} className="shrink-0" />
                            <span>{warrantyFormError}</span>
                          </div>
                        )}

                        {warranties.length > 0 && (
                          <div className="space-y-2">
                            {warranties.map((w) => {
                              const daysLeft =
                                w.status !== 'RELEASED' && w.expiryDate ? shamsiDiffDays(todayShamsi, w.expiryDate) : null;
                              const isExpired = daysLeft !== null && daysLeft < 0;
                              const isExpiringSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 30;
                              const isExtending = extendingWarrantyId === w.id;

                              return (
                                <div
                                  key={w.id}
                                  className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-xs space-y-2"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                      <span className="font-black text-amber-700 dark:text-amber-400">
                                        {warrantyTypeLabels[w.type] || 'تضمین'}
                                      </span>
                                      <span className="text-stone-300 dark:text-slate-700">·</span>
                                      <span className="font-bold text-stone-800 dark:text-slate-200">{w.issuerBank}</span>
                                      <span className="text-stone-500">شماره: {w.referenceNumber}</span>
                                      {w.issueDate && <span className="text-stone-500 font-mono text-[11px]">صدور: {w.issueDate}</span>}
                                      {w.expiryDate && (
                                        <span className="text-stone-600 dark:text-slate-300 font-mono text-[11px]">
                                          سررسید: {w.expiryDate}
                                        </span>
                                      )}
                                      <span className="font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                                        {formatThreeByThree(w.amount)} {basics.currency || 'ریال'}
                                      </span>
                                      {w.status === 'RELEASED' ? (
                                        <span className="text-[11px] font-bold text-stone-500">آزادشده</span>
                                      ) : isExpired ? (
                                        <span className="text-[11px] font-black text-rose-600 dark:text-rose-400 tabular-nums">
                                          منقضی‌شده ({Math.abs(daysLeft!)} روز قبل)
                                        </span>
                                      ) : isExpiringSoon ? (
                                        <span className="text-[11px] font-black text-amber-700 dark:text-amber-400 tabular-nums">
                                          نزدیک انقضا ({daysLeft} روز مانده)
                                        </span>
                                      ) : (
                                        <span
                                          className={`text-[11px] font-bold ${
                                            w.status === 'EXTENDED'
                                              ? 'text-blue-700 dark:text-blue-400'
                                              : 'text-emerald-700 dark:text-emerald-400'
                                          }`}
                                        >
                                          {w.status === 'EXTENDED' ? 'تمدیدشده' : 'فعال'}
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {w.status !== 'RELEASED' && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (isExtending) {
                                                setExtendingWarrantyId(null);
                                                setExtendingWarrantyDate('');
                                              } else {
                                                setExtendingWarrantyId(w.id);
                                                setExtendingWarrantyDate(
                                                  addDaysToShamsiDate(w.expiryDate || basics.endDate || todayShamsi, 180)
                                                );
                                              }
                                            }}
                                            className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-700 dark:text-blue-400 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                                          >
                                            تمدید
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setWarranties((prev) =>
                                                prev.map((item) => (item.id === w.id ? { ...item, status: 'RELEASED' } : item))
                                              )
                                            }
                                            className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                                          >
                                            آزادسازی
                                          </button>
                                        </>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setWarranties((prev) => prev.filter((item) => item.id !== w.id))}
                                        className="text-stone-400 hover:text-rose-600 cursor-pointer p-1"
                                        title="حذف تضمین"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  </div>

                                  {w.description && (
                                    <div className="text-[11px] text-stone-500 dark:text-slate-400">{w.description}</div>
                                  )}

                                  {isExtending && (
                                    <div className="pt-2 border-t border-stone-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                                      <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300">
                                        تاریخ سررسید جدید:
                                      </span>
                                      <div className="w-40">
                                        <ShamsiDatePicker
                                          value={extendingWarrantyDate}
                                          onChange={(val) => setExtendingWarrantyDate(val)}
                                          placeholder="1405/07/15"
                                          inputClassName="!px-2.5 !py-1.5 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-lg !text-xs !font-bold"
                                        />
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (!extendingWarrantyDate) return;
                                          setWarranties((prev) =>
                                            prev.map((item) =>
                                              item.id === w.id
                                                ? { ...item, status: 'EXTENDED', expiryDate: extendingWarrantyDate }
                                                : item
                                            )
                                          );
                                          setExtendingWarrantyId(null);
                                          setExtendingWarrantyDate('');
                                        }}
                                        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                                      >
                                        تأیید تمدید
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setExtendingWarrantyId(null);
                                          setExtendingWarrantyDate('');
                                        }}
                                        className="px-2.5 py-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 text-[11px] font-bold cursor-pointer"
                                      >
                                        انصراف
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Drawer 3: Revisions / Addendums & Article 29 (±25% + 10% Clause C) */}
                  {activeAdvancedDrawer === 'REVISIONS' && (() => {
                    const revTypeLabels: Record<string, string> = {
                      AMENDMENT: 'تغییر مقادیر (ماده ۲۹)',
                      TIME_EXTENSION: 'تمدید مدت (ماده ۳۰)',
                      SCOPE_CHANGE: 'کار جدید (بند ج ماده ۲۹)',
                      PRICE_ADJUSTMENT: 'تعدیل (خارج از سقف ماده ۲۹)',
                    };

                    return (
                      <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-4 animate-fadeIn">
                        {/* Upgraded Nashriyeh 4311 Article 29 Control Panel */}
                        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-black text-stone-800 dark:text-white">
                              کنترل سقف قانونی ماده ۲۹ شرایط عمومی پیمان (نشریه ۴۳۱۱)
                            </span>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                              <span className="font-black text-amber-700 dark:text-amber-400">
                                سقف جاری پیمان: {formatThreeByThree(article29Metrics.currentCeiling)} {basics.currency || 'ریال'}
                              </span>
                              {article29Metrics.totalExtDays !== 0 && basics.endDate && (
                                <>
                                  <span className="text-stone-300 dark:text-slate-700">·</span>
                                  <span className="font-bold text-blue-700 dark:text-blue-400">
                                    پایان جاری: {article29Metrics.currentEndDate} ({article29Metrics.totalExtDays > 0 ? `+${article29Metrics.totalExtDays}` : article29Metrics.totalExtDays} روز)
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            {/* Positive +25% Gauge */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] tabular-nums">
                                <span className="font-bold text-stone-600 dark:text-slate-300">افزایش مقادیر (سقف ۲۵٪)</span>
                                <span
                                  className={`font-black ${
                                    article29Metrics.isPositiveOver25
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : article29Metrics.positivePct >= 20
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                  }`}
                                >
                                  {article29Metrics.positivePct}٪ از ۲۵٪
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    article29Metrics.isPositiveOver25
                                      ? 'bg-rose-500'
                                      : article29Metrics.positivePct >= 20
                                      ? 'bg-amber-500'
                                      : 'bg-emerald-500'
                                  }`}
                                  style={{ width: `${Math.min(100, (article29Metrics.positivePct / 25) * 100)}%` }}
                                />
                              </div>
                            </div>

                            {/* Negative -25% Gauge */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] tabular-nums">
                                <span className="font-bold text-stone-600 dark:text-slate-300">کاهش مقادیر (سقف ۲۵٪)</span>
                                <span
                                  className={`font-black ${
                                    article29Metrics.isNegativeOver25
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : article29Metrics.negativePct >= 20
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-stone-700 dark:text-slate-200'
                                  }`}
                                >
                                  {article29Metrics.negativePct}٪ از ۲۵٪
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    article29Metrics.isNegativeOver25
                                      ? 'bg-rose-500'
                                      : article29Metrics.negativePct >= 20
                                      ? 'bg-amber-500'
                                      : 'bg-blue-500'
                                  }`}
                                  style={{ width: `${Math.min(100, (article29Metrics.negativePct / 25) * 100)}%` }}
                                />
                              </div>
                            </div>

                            {/* Clause C: 10% New-Price Works Gauge */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] tabular-nums">
                                <span className="font-bold text-stone-600 dark:text-slate-300">کارهای با قیمت جدید (بند ج · ۱۰٪)</span>
                                <span
                                  className={`font-black ${
                                    article29Metrics.isNewWorkOver10
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : article29Metrics.newWorkPct >= 8
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-stone-700 dark:text-slate-200'
                                  }`}
                                >
                                  {article29Metrics.newWorkPct}٪ از ۱۰٪
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    article29Metrics.isNewWorkOver10
                                      ? 'bg-rose-500'
                                      : article29Metrics.newWorkPct >= 8
                                      ? 'bg-amber-500'
                                      : 'bg-amber-400'
                                  }`}
                                  style={{ width: `${Math.min(100, (article29Metrics.newWorkPct / 10) * 100)}%` }}
                                />
                              </div>
                            </div>
                          </div>

                          {article29Metrics.adjustmentDelta !== 0 && (
                            <div className="text-[11px] text-stone-500 dark:text-slate-400 tabular-nums pt-1 border-t border-stone-100 dark:border-slate-800">
                              مجموع تعدیل و مابه‌التفاوت ثبت‌شده (خارج از شمول سقف ۲۵٪ ماده ۲۹):{' '}
                              <strong className="text-stone-800 dark:text-slate-200">
                                {article29Metrics.adjustmentDelta > 0 ? '+' : ''}
                                {formatThreeByThree(article29Metrics.adjustmentDelta)} {basics.currency || 'ریال'}
                              </strong>
                            </div>
                          )}
                        </div>

                        {/* Clean 2-Row 3-Column Add Revision Form (No Overlapping Input Badges) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                              شماره / عنوان ابلاغیه *
                            </label>
                            <input
                              type="text"
                              value={newRevision.version}
                              onChange={(e) => {
                                setNewRevision({ ...newRevision, version: e.target.value });
                                setRevisionFormError(null);
                              }}
                              placeholder="مثال: الحاقیه شماره ۱"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">نوع ابلاغیه</label>
                            <select
                              value={newRevision.type}
                              onChange={(e) => setNewRevision({ ...newRevision, type: e.target.value as any })}
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                            >
                              <option value="">انتخاب نوع ابلاغیه...</option>
                              <option value="AMENDMENT">تغییر مقادیر و مبلغ (ماده ۲۹)</option>
                              <option value="TIME_EXTENSION">تمدید مجاز مدت پیمان (ماده ۳۰)</option>
                              <option value="SCOPE_CHANGE">ابلاغ کار و قیمت جدید (بند ج ماده ۲۹)</option>
                              <option value="PRICE_ADJUSTMENT">تعدیل / مابه‌التفاوت (خارج از ماده ۲۹)</option>
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">تاریخ ابلاغیه</label>
                            <ShamsiDatePicker
                              value={newRevision.date || ''}
                              onChange={(val) => setNewRevision({ ...newRevision, date: val })}
                              placeholder="مثال: 1404/06/15"
                              inputClassName="!px-3 !py-2 !bg-white dark:!bg-slate-900 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-xs !font-bold"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">شرح مختصر تغییرات</label>
                            <input
                              type="text"
                              value={newRevision.changesDescription}
                              onChange={(e) => setNewRevision({ ...newRevision, changesDescription: e.target.value })}
                              placeholder="مثال: افزایش احجام بتن‌ریزی و تمدید مدت..."
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                            />
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300">
                                مبلغ تغییر ({basics.currency || 'ریال'})
                              </label>
                              <div className="inline-flex rounded-lg p-0.5 bg-stone-200/80 dark:bg-slate-800 border border-stone-300/60 dark:border-slate-700">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRevisionSign('POSITIVE');
                                    const absVal = Math.abs(Number(newRevision.amountDifference) || 0);
                                    setNewRevision({
                                      ...newRevision,
                                      amountDifference: absVal ? absVal : ('' as any),
                                    });
                                  }}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-black transition-all cursor-pointer ${
                                    revisionSign === 'POSITIVE'
                                      ? 'bg-emerald-600 text-white'
                                      : 'text-stone-600 dark:text-slate-400 hover:text-emerald-700'
                                  }`}
                                >
                                  + افزایش
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRevisionSign('NEGATIVE');
                                    const absVal = Math.abs(Number(newRevision.amountDifference) || 0);
                                    setNewRevision({
                                      ...newRevision,
                                      amountDifference: absVal ? -absVal : ('' as any),
                                    });
                                  }}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-black transition-all cursor-pointer ${
                                    revisionSign === 'NEGATIVE'
                                      ? 'bg-rose-600 text-white'
                                      : 'text-stone-600 dark:text-slate-400 hover:text-rose-600'
                                  }`}
                                >
                                  - کاهش
                                </button>
                              </div>
                            </div>
                            <input
                              type="text"
                              value={
                                newRevision.amountDifference === ('' as any) || newRevision.amountDifference === 0
                                  ? ''
                                  : formatThreeByThree(Math.abs(Number(newRevision.amountDifference)))
                              }
                              onChange={(e) => {
                                const raw = toEnglishDigits(e.target.value);
                                let nextSign = revisionSign;
                                if (raw.includes('-')) nextSign = 'NEGATIVE';
                                else if (raw.includes('+')) nextSign = 'POSITIVE';
                                setRevisionSign(nextSign);
                                const clean = raw.replace(/,/g, '').replace(/[^0-9]/g, '');
                                const num = clean
                                  ? nextSign === 'NEGATIVE'
                                    ? -Number(clean)
                                    : Number(clean)
                                  : ('' as any);
                                setNewRevision({ ...newRevision, amountDifference: num });
                              }}
                              placeholder={revisionSign === 'NEGATIVE' ? 'مبلغ کاهشی (مثال: 2,000,000,000)' : 'مبلغ افزایشی (مثال: 5,000,000,000)'}
                              className={`w-full px-3 py-2 bg-white dark:bg-slate-900 border rounded-xl text-xs font-bold tabular-nums ltr text-left transition-colors ${
                                revisionSign === 'NEGATIVE'
                                  ? 'border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                                  : 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                              }`}
                            />
                          </div>

                          <div className="flex items-end gap-2">
                            <div className="flex-1 space-y-1">
                              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">تمدید مدت (روز)</label>
                              <input
                                type="number"
                                value={newRevision.durationDifference}
                                onChange={(e) =>
                                  setNewRevision({
                                    ...newRevision,
                                    durationDifference: e.target.value === '' ? ('' as any) : Number(e.target.value),
                                  })
                                }
                                placeholder="مثال: 30"
                                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (!newRevision.version.trim()) {
                                  setRevisionFormError('لطفاً شماره یا عنوان ابلاغیه / الحاقیه را وارد نمایید.');
                                  return;
                                }
                                setRevisionFormError(null);
                                const rawAmt = Math.abs(Number(newRevision.amountDifference) || 0);
                                const signedAmt = revisionSign === 'NEGATIVE' ? -rawAmt : rawAmt;
                                const revDate = newRevision.date || getTodayShamsi();
                                setRevisions((prev) => [
                                  ...prev,
                                  {
                                    id: `rev_${Date.now()}`,
                                    version: newRevision.version.trim(),
                                    type: (newRevision.type as any) || 'AMENDMENT',
                                    date: revDate,
                                    approvedDate: revDate,
                                    changesDescription: newRevision.changesDescription.trim() || newRevision.version.trim(),
                                    amountDifference: signedAmt,
                                    durationDifference: Number(newRevision.durationDifference) || 0,
                                    status: 'APPROVED',
                                  },
                                ]);
                                setNewRevision({
                                  version: '',
                                  type: '' as any,
                                  changesDescription: '',
                                  amountDifference: '' as any,
                                  durationDifference: '' as any,
                                  date: '',
                                });
                                setRevisionSign('POSITIVE');
                              }}
                              className="px-4 py-2 bg-stone-900 dark:bg-amber-500 hover:bg-stone-800 dark:hover:bg-amber-600 text-white dark:text-stone-950 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Plus size={14} />
                              <span>ثبت الحاقیه</span>
                            </button>
                          </div>
                        </div>

                        {revisionFormError && (
                          <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                            <AlertCircle size={14} className="shrink-0" />
                            <span>{revisionFormError}</span>
                          </div>
                        )}

                        {revisions.length > 0 && (
                          <div className="space-y-2">
                            {revisions.map((rev) => {
                              const amt = Number(rev.amountDifference) || 0;
                              const isNeg = amt < 0;
                              const dur = Number(rev.durationDifference) || 0;
                              const isGmpRev =
                                contractType === 'COST_PLUS' &&
                                (String((rev as any).variationType || '').toUpperCase() === 'CEILING_AMENDMENT' ||
                                  ((rev as any).gmpCeilingDelta !== undefined && Number((rev as any).gmpCeilingDelta) !== 0));
                              const gmpDeltaVal = Number((rev as any).gmpCeilingDelta ?? amt);
                              return (
                                <div
                                  key={rev.id}
                                  className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-xs"
                                >
                                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                    <span className="font-black text-amber-700 dark:text-amber-400">{rev.version}</span>
                                    <span className="text-stone-300 dark:text-slate-700">·</span>
                                    <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
                                      {isGmpRev ? 'الحاقیه اصلاح سقف GMP' : (revTypeLabels[rev.type] || 'الحاقیه')}
                                    </span>
                                    {rev.date && (
                                      <span className="text-[11px] font-mono text-stone-400">{rev.date}</span>
                                    )}
                                    <span className="font-bold text-stone-800 dark:text-slate-200">{rev.changesDescription}</span>
                                    {amt !== 0 && (
                                      <span
                                        className={`font-black tabular-nums ${
                                          isNeg
                                            ? 'text-rose-600 dark:text-rose-400'
                                            : 'text-emerald-700 dark:text-emerald-400'
                                        }`}
                                      >
                                        {isNeg ? '-' : '+'}
                                        {formatThreeByThree(Math.abs(amt))} {basics.currency || 'ریال'}
                                      </span>
                                    )}
                                    {isGmpRev && gmpDeltaVal !== 0 && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-black tabular-nums">
                                        GMP: {gmpDeltaVal > 0 ? '+' : '-'}{formatThreeByThree(Math.abs(gmpDeltaVal))}
                                      </span>
                                    )}
                                    {dur !== 0 && (
                                      <span className="text-blue-700 dark:text-blue-400 font-bold tabular-nums">
                                        {dur > 0 ? `+${dur}` : dur} روز مدت
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setRevisions((prev) => prev.filter((item) => item.id !== rev.id))}
                                    className="text-stone-400 hover:text-rose-600 cursor-pointer p-1"
                                    title="حذف الحاقیه"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Drawer 4: Contract Attachments & Management Notes */}
                  {activeAdvancedDrawer === 'ATTACHMENTS' && (
                    <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-4 animate-fadeIn">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <select
                          value={attachmentCategory}
                          onChange={(e) => setAttachmentCategory(e.target.value)}
                          className="px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                        >
                          <option value="">انتخاب دسته‌بندی سند...</option>
                          <option value="موافقت‌نامه و شرایط خصوصی">موافقت‌نامه و شرایط خصوصی</option>
                          <option value="پیشنهاد قیمت و اسناد مناقصه">پیشنهاد قیمت و اسناد مناقصه</option>
                          <option value="دفترچه مشخصات فنی خصوصی">دفترچه مشخصات فنی خصوصی</option>
                          <option value="ابلاغیه و صورت‌جلسه تحویل کارگاه">ابلاغیه و صورت‌جلسه تحویل کارگاه</option>
                        </select>
                        <label className="px-4 py-2 bg-stone-900 dark:bg-amber-500 hover:bg-stone-800 dark:hover:bg-amber-600 text-white dark:text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                          <Upload size={14} />
                          <span>افزودن پیوست</span>
                          <input
                            ref={contractDocInputRef}
                            type="file"
                            multiple
                            onChange={(e) => {
                              void handleStep1AttachmentUpload(e.target.files);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                        <span className="text-[11px] text-stone-400">
                          فایل‌های تا ۲ مگابایت همراه با قابلیت دانلود مستقیم در پرونده ذخیره می‌شوند.
                        </span>
                      </div>

                      {attachments.length > 0 && (
                        <div className="space-y-1.5">
                          {attachments.map((att) => (
                            <div
                              key={att.id}
                              className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                                <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
                                  {att.category}
                                </span>
                                <span className="text-stone-300 dark:text-slate-700">·</span>
                                <span className="font-bold text-stone-800 dark:text-slate-200 truncate">{att.name}</span>
                                <span className="text-[10.5px] text-stone-400 tabular-nums">{att.size}</span>
                                <span className="text-[10.5px] text-stone-400 font-mono">{att.date}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {att.url ? (
                                  <a
                                    href={att.url}
                                    download={att.name}
                                    className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-400 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <Download size={12} />
                                    <span>دانلود</span>
                                  </a>
                                ) : att.tooLargeForPreview ? (
                                  <span className="text-[10.5px] text-stone-400">بدون پیش‌نمایش (حجم بالا)</span>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                                  className="text-stone-400 hover:text-rose-600 cursor-pointer p-1"
                                  title="حذف پیوست"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Quick Management Notes */}
                      <div className="pt-3 border-t border-stone-200/70 dark:border-slate-700 space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={newNoteText}
                            onChange={(e) => setNewNoteText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && newNoteText.trim()) {
                                e.preventDefault();
                                setNotes((prev) => [
                                  {
                                    id: `note_${Date.now()}`,
                                    author: currentUser?.username || 'مدیر پیمان',
                                    text: newNoteText.trim(),
                                    date: getTodayShamsi(),
                                  },
                                  ...prev,
                                ]);
                                setNewNoteText('');
                              }
                            }}
                            placeholder="ثبت یادداشت مدیریتی یا نکته کنترلی بر روی پرونده پیمان..."
                            className="flex-1 px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!newNoteText.trim()) return;
                              setNotes((prev) => [
                                {
                                  id: `note_${Date.now()}`,
                                  author: currentUser?.username || 'مدیر پیمان',
                                  text: newNoteText.trim(),
                                  date: getTodayShamsi(),
                                },
                                ...prev,
                              ]);
                              setNewNoteText('');
                            }}
                            className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black cursor-pointer whitespace-nowrap"
                          >
                            ثبت یادداشت
                          </button>
                        </div>
                        {notes.length > 0 && (
                          <div className="space-y-1.5">
                            {notes.map((n) => (
                              <div
                                key={n.id}
                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-xs"
                              >
                                <div>
                                  <span className="font-black text-amber-700 dark:text-amber-400 ml-2">
                                    {n.author} ({n.date}):
                                  </span>
                                  <span className="text-stone-700 dark:text-slate-200">{n.text}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setNotes((prev) => prev.filter((item) => item.id !== n.id))}
                                  className="text-stone-400 hover:text-rose-600 cursor-pointer p-1"
                                  title="حذف یادداشت"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* STEP 2: DYNAMIC FINANCIAL ESTIMATE (CLEAN WORKSPACE)      */}
          {/* ========================================================= */}
          {currentStep === 2 && (() => {
            const activeTypeCard = CONTRACT_TYPE_CARDS.find((c) => c.id === contractType);
            const currencyLabel = basics.currency || 'ریال';
            const costPlusFeeTotal = Math.max(0, estimateSummary.finalTotal - estimateSummary.baseSum);
            const costPlusOverGmp = costPlusGmpCeiling > 0 && estimateSummary.finalTotal > costPlusGmpCeiling;
            const lumpSumRemaining = Number((100 - estimateSummary.totalWeight).toFixed(2));
            const lumpSumProgressPct = Math.min(100, Math.max(0, estimateSummary.totalWeight));
            const adjustmentSummaryLabel =
              adjustmentBaseQuarter && adjustmentBaseYear
                ? `${adjustmentBaseQuarter} / ${adjustmentBaseYear}`
                : 'ثبت‌نشده';
            const lumpSumAdjLabel =
              lumpSumAdjustmentType === 'FIXED_NO_ADJUSTMENT'
                ? 'فاقد تعدیل'
                : lumpSumAdjustmentType === 'INDEX_BASED'
                ? 'تعدیل شاخصی'
                : 'فرمول اختصاصی';
            const costPlusModelLabel =
              costPlusFeeModel === 'TIERED_BY_CATEGORY'
                ? 'تفکیکی'
                : costPlusFeeModel === 'FIXED_FEE_PLUS_PERCENT'
                ? `ثابت ماهانه + ${managementFeePercent !== '' ? `${managementFeePercent}٪` : '۰٪'}`
                : managementFeePercent !== ''
                ? `ثابت ${managementFeePercent}٪`
                : 'تعیین‌نشده';

            const filteredCount =
              contractType === 'UNIT_PRICE'
                ? filteredUnitPriceRows.length
                : contractType === 'CBS'
                ? filteredCbsEntries.length
                : contractType === 'LUMP_SUM'
                ? filteredLumpSumRows.length
                : filteredCostPlusRows.length;
            const isFiltered = Boolean(normalizedStep2Query) || step2TypeFilter !== 'ALL';

            return (
              <div className="space-y-4 animate-fadeIn">
                {/* CHANGE-CONTROL GUARD BANNER (Only when editing contract with execution history) */}
                {editingProject && hasFinancialExecutionHistory && (
                  <div className="px-4 py-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5">
                        {unlockEstimateEdit ? <Unlock size={15} /> : <Lock size={15} />}
                      </div>
                      <div>
                        <h4 className="text-xs font-black text-amber-900 dark:text-amber-200">
                          قفل حفاظتی سوابق دفتر فنی
                        </h4>
                        <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                          {unlockEstimateEdit
                            ? 'قفل باز است؛ ذخیره تغییرات ردیف‌های برآورد دفتر فنی را بروزرسانی می‌کند.'
                            : 'این پیمان دارای سابقه صورت‌وضعیت است. ردیف‌های قبلی تا زمان باز کردن قفل تغییر نمی‌کنند.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setUnlockEstimateEdit((prev) => !prev)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer transition-colors ${
                        unlockEstimateEdit
                          ? 'bg-rose-600 hover:bg-rose-700 text-white'
                          : 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950'
                      }`}
                    >
                      {unlockEstimateEdit ? <Lock size={13} /> : <Unlock size={13} />}
                      <span>{unlockEstimateEdit ? 'قفل مجدد برآورد' : 'باز کردن قفل ویرایش'}</span>
                    </button>
                  </div>
                )}

                {/* 1. COMPACT LIVE FINANCIAL KPI STRIP */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 overflow-hidden">
                  <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x-0 lg:divide-x lg:divide-x-reverse divide-stone-100 dark:divide-slate-800">
                    {contractType === 'UNIT_PRICE' && (
                      <>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">جمع مبلغ پایه</div>
                          <div className="mt-1 text-sm font-black text-stone-900 dark:text-white tabular-nums">
                            {formatThreeByThree(estimateSummary.baseSum) || '0'}{' '}
                            <span className="text-[10px] font-bold text-stone-400">{currencyLabel}</span>
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">ضریب کل پیمان</div>
                          <div className="mt-1 flex items-baseline gap-2">
                            <span className="text-sm font-black text-stone-900 dark:text-white tabular-nums">
                              {totalUnitPriceCoefficient.toFixed(4)}
                            </span>
                            {chapterCoefficients.length > 0 && (
                              <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400">
                                · {chapterCoefficients.length} ضریب فصلی
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">جمع نهایی با ضرایب</div>
                          <div className="mt-1 text-sm font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatThreeByThree(estimateSummary.finalTotal) || '0'}{' '}
                            <span className="text-[10px] font-bold text-stone-400">{currencyLabel}</span>
                          </div>
                        </div>
                        <div className="px-4 py-3 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">تطابق با گام ۱</div>
                            {step2Reconciliation.isMatched ? (
                              <div className="mt-1 flex items-center gap-1 text-xs font-black text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 size={14} className="shrink-0" />
                                <span className="truncate">
                                  {step2Reconciliation.estAmt === 0 ? 'آماده ثبت' : 'منطبق با مبلغ پیمان'}
                                </span>
                              </div>
                            ) : (
                              <div className="mt-1 flex items-center gap-1 text-xs font-black text-amber-700 dark:text-amber-400 tabular-nums">
                                <AlertTriangle size={14} className="shrink-0" />
                                <span className="truncate">
                                  اختلاف: {formatThreeByThree(Math.abs(step2Reconciliation.diff))}
                                </span>
                              </div>
                            )}
                          </div>
                          {!step2Reconciliation.isMatched && estimateSummary.finalTotal > 0 && (
                            <button
                              type="button"
                              onClick={() => setBasics((prev) => ({ ...prev, initialAmount: estimateSummary.finalTotal }))}
                              className="px-2.5 py-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-stone-800 dark:text-slate-200 text-[11px] font-black whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                              title="بروزرسانی مبلغ اولیه گام ۱ با جمع نهایی برآورد"
                            >
                              همسان‌سازی با گام ۱
                            </button>
                          )}
                        </div>
                      </>
                    )}

                    {contractType === 'LUMP_SUM' && (
                      <>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">مبلغ کل پیمان</div>
                          <div className="mt-1 text-sm font-black text-stone-900 dark:text-white tabular-nums">
                            {formatThreeByThree(basics.initialAmount) || '0'}{' '}
                            <span className="text-[10px] font-bold text-stone-400">{currencyLabel}</span>
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">تعداد مراحل پرداخت</div>
                          <div className="mt-1 text-sm font-black text-stone-900 dark:text-white tabular-nums">
                            {lumpSumRows.length} <span className="text-[11px] font-bold text-stone-400">مرحله</span>
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">مبلغ پوشش‌داده‌شده</div>
                          <div className="mt-1 text-sm font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatThreeByThree(estimateSummary.finalTotal) || '0'}{' '}
                            <span className="text-[10px] font-bold text-stone-400">{currencyLabel}</span>
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="flex items-center justify-between text-[11px] font-bold">
                            <span className="text-stone-500 dark:text-slate-400">تراز درصد مراحل</span>
                            <span
                              className={`font-black tabular-nums ${
                                Math.abs(lumpSumRemaining) < 0.01
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : lumpSumRemaining < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {estimateSummary.totalWeight}٪ از ۱۰۰٪
                            </span>
                          </div>
                          <div className="mt-2 h-1.5 w-full rounded-full bg-stone-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                Math.abs(lumpSumRemaining) < 0.01
                                  ? 'bg-emerald-500'
                                  : lumpSumRemaining < 0
                                  ? 'bg-rose-500'
                                  : 'bg-amber-500'
                              }`}
                              style={{ width: `${lumpSumProgressPct}%` }}
                            />
                          </div>
                          <div className="mt-1 text-[10px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
                            {Math.abs(lumpSumRemaining) < 0.01
                              ? 'تکمیل (۱۰۰٪)'
                              : lumpSumRemaining > 0
                              ? `باقیمانده: ${lumpSumRemaining}٪`
                              : `مازاد: ${Math.abs(lumpSumRemaining)}٪`}
                          </div>
                        </div>
                      </>
                    )}

                    {contractType === 'COST_PLUS' && (
                      <>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">برآورد هزینه‌های مستقیم</div>
                          <div className="mt-1 text-sm font-black text-stone-900 dark:text-white tabular-nums">
                            {formatThreeByThree(estimateSummary.baseSum) || '0'}{' '}
                            <span className="text-[10px] font-bold text-stone-400">{currencyLabel}</span>
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
                            حق‌الزحمه مدیریت · {costPlusModelLabel}
                          </div>
                          <div className="mt-1 text-sm font-black text-amber-700 dark:text-amber-400 tabular-nums">
                            {formatThreeByThree(costPlusFeeTotal) || '0'}{' '}
                            <span className="text-[10px] font-bold text-stone-400">{currencyLabel}</span>
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">سقف تضمین‌شده (GMP)</div>
                          <div
                            className={`mt-1 text-sm font-black tabular-nums ${
                              costPlusOverGmp ? 'text-rose-600 dark:text-rose-400' : 'text-stone-900 dark:text-white'
                            }`}
                          >
                            {costPlusGmpCeiling > 0 ? formatThreeByThree(costPlusGmpCeiling) : 'تعیین‌نشده'}
                            {costPlusOverGmp && <span className="text-[10px] font-bold mr-1.5">(عبور از سقف)</span>}
                          </div>
                        </div>
                        <div className="px-4 py-3 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">جمع کل با کارمزد</div>
                            <div className="mt-1 text-sm font-black text-emerald-700 dark:text-emerald-400 tabular-nums truncate">
                              {formatThreeByThree(estimateSummary.finalTotal) || '0'}{' '}
                              <span className="text-[10px] font-bold text-stone-400">{currencyLabel}</span>
                            </div>
                          </div>
                          {!step2Reconciliation.isMatched && estimateSummary.finalTotal > 0 && (
                            <button
                              type="button"
                              onClick={() => setBasics((prev) => ({ ...prev, initialAmount: estimateSummary.finalTotal }))}
                              className="px-2.5 py-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-stone-800 dark:text-slate-200 text-[11px] font-black whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                            >
                              همسان‌سازی با گام ۱
                            </button>
                          )}
                        </div>
                      </>
                    )}

                    {contractType === 'CBS' && (
                      <>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">ساختار درختی CBS</div>
                          <div className="mt-1 text-sm font-black text-stone-900 dark:text-white tabular-nums">
                            {cbsLeafCount} <span className="text-[11px] font-bold text-stone-400">بسته اجرایی</span>
                            {cbsSummaryRowIds.length > 0 && (
                              <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400 mr-1.5">
                                · {cbsSummaryRowIds.length} سرفصل
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">جمع برگ‌های CBS</div>
                          <div className="mt-1 text-sm font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatThreeByThree(estimateSummary.finalTotal) || '0'}{' '}
                            <span className="text-[10px] font-bold text-stone-400">{currencyLabel}</span>
                          </div>
                        </div>
                        <div className="px-4 py-3">
                          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">وضعیت تعدیل</div>
                          <div className="mt-1 text-xs font-black text-stone-800 dark:text-slate-200">
                            {basics.cbsIsAdjustable ? `مشمول تعدیل · ${adjustmentSummaryLabel}` : 'ثابت (بدون تعدیل)'}
                          </div>
                        </div>
                        <div className="px-4 py-3 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">تراز دقیق با گام ۱</div>
                            {step2Reconciliation.isExactMatch ? (
                              <div className="mt-1 flex items-center gap-1 text-xs font-black text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 size={14} className="shrink-0" />
                                <span className="truncate">
                                  {step2Reconciliation.estAmt === 0 ? 'آماده ثبت' : 'تراز دقیق (اختلاف ۰)'}
                                </span>
                              </div>
                            ) : (
                              <div className="mt-1 flex items-center gap-1 text-xs font-black text-rose-600 dark:text-rose-400 tabular-nums">
                                <AlertTriangle size={14} className="shrink-0" />
                                <span className="truncate">
                                  اختلاف: {formatThreeByThree(Math.abs(step2Reconciliation.diff))}
                                </span>
                              </div>
                            )}
                          </div>
                          {!step2Reconciliation.isExactMatch && estimateSummary.finalTotal > 0 && (
                            <button
                              type="button"
                              onClick={() => setBasics((prev) => ({ ...prev, initialAmount: estimateSummary.finalTotal }))}
                              className="px-2.5 py-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-stone-800 dark:text-slate-200 text-[11px] font-black whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                            >
                              تطبیق مبلغ پیمان
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* ZERO-TOLERANCE CBS BUDGET RECONCILIATION BANNER */}
                {contractType === 'CBS' && cbsRows.length > 0 && (Number(basics.initialAmount) || 0) > 0 && (
                  <div
                    className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                      step2Reconciliation.isExactMatch
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/70'
                        : 'bg-rose-50/80 dark:bg-rose-950/25 border-rose-200 dark:border-rose-800/70'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {step2Reconciliation.isExactMatch ? (
                        <CheckCircle2 size={17} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle size={17} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div className="space-y-0.5 text-xs">
                        <div
                          className={`font-black ${
                            step2Reconciliation.isExactMatch
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-rose-800 dark:text-rose-300'
                          }`}
                        >
                          {step2Reconciliation.isExactMatch
                            ? 'تطابق ریالی کامل (Zero-Tolerance): جمع برگ‌های درخت CBS دقیقاً برابر با مبلغ اولیه پیمان است.'
                            : `عدم تراز مالی CBS (${step2Reconciliation.diff > 0 ? 'مازاد بر مبلغ پیمان' : 'کسری نسبت به مبلغ پیمان'}): اختلاف دقیق ${formatThreeByThree(Math.abs(step2Reconciliation.diff))} ${currencyLabel}`}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-bold text-stone-600 dark:text-slate-300 tabular-nums">
                          <span>مبلغ پیمان (گام ۱): {formatThreeByThree(step2Reconciliation.step1Amt)} {currencyLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>جمع بسته‌های اجرایی CBS: {formatThreeByThree(step2Reconciliation.estAmt)} {currencyLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            اختلاف: {step2Reconciliation.diff > 0 ? '+' : step2Reconciliation.diff < 0 ? '−' : ''}
                            {formatThreeByThree(Math.abs(step2Reconciliation.diff)) || '0'} {currencyLabel}
                          </span>
                        </div>
                      </div>
                    </div>

                    {!step2Reconciliation.isExactMatch && estimateSummary.finalTotal > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setBasics((prev) => ({
                            ...prev,
                            initialAmount: cbsHierarchyRollup.leafTotal,
                          }))
                        }
                        className="px-3.5 py-2 rounded-xl bg-stone-900 dark:bg-amber-500 hover:bg-stone-800 dark:hover:bg-amber-400 text-white dark:text-stone-950 text-xs font-black flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                      >
                        <RefreshCw size={13} />
                        <span>تطبیق مبلغ پیمان با جمع CBS</span>
                      </button>
                    )}
                  </div>
                )}

                {/* 2. PROGRESSIVE-DISCLOSURE SETTINGS BAR (Collapsed by Default) */}
                {(contractType === 'UNIT_PRICE' ||
                  contractType === 'COST_PLUS' ||
                  contractType === 'LUMP_SUM' ||
                  (contractType === 'CBS' && basics.cbsIsAdjustable)) && (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 overflow-hidden">
                    <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-stone-50/70 dark:bg-slate-800/40">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-black text-stone-500 dark:text-slate-400 flex items-center gap-1.5 ml-1">
                          <Sliders size={13} className="text-stone-400" />
                          <span>تنظیمات مالی:</span>
                        </span>

                        {contractType === 'UNIT_PRICE' && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleStep2Drawer('COEFFS')}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                                activeStep2Drawer === 'COEFFS'
                                  ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 border-stone-900 dark:border-amber-500'
                                  : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700 hover:border-stone-300'
                              }`}
                            >
                              <span>ضرایب پیمان ({totalUnitPriceCoefficient.toFixed(2)})</span>
                              {activeStep2Drawer === 'COEFFS' ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleStep2Drawer('CHAPTERS')}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                                activeStep2Drawer === 'CHAPTERS'
                                  ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 border-stone-900 dark:border-amber-500'
                                  : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700 hover:border-stone-300'
                              }`}
                            >
                              <span>ضرایب فصلی ({chapterCoefficients.length})</span>
                              {activeStep2Drawer === 'CHAPTERS' ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleStep2Drawer('ADJUSTMENT')}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                                activeStep2Drawer === 'ADJUSTMENT'
                                  ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 border-stone-900 dark:border-amber-500'
                                  : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700 hover:border-stone-300'
                              }`}
                            >
                              <span>مبنای تعدیل ({adjustmentSummaryLabel})</span>
                              {activeStep2Drawer === 'ADJUSTMENT' ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleStep2Drawer('PRICELIST')}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                                activeStep2Drawer === 'PRICELIST'
                                  ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 border-stone-900 dark:border-amber-500'
                                  : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700 hover:border-stone-300'
                              }`}
                            >
                              <BookOpen size={13} />
                              <span>
                                فهرست‌بهای پایه ({basePriceLists.length})
                                {unitPriceBaseListPolicy !== 'REQUIRE_VARIATION_APPROVAL' ? ' · پرداخت خارج از برآورد مجاز' : ''}
                              </span>
                              {activeStep2Drawer === 'PRICELIST' ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            </button>
                          </>
                        )}

                        {contractType === 'COST_PLUS' && (
                          <button
                            type="button"
                            onClick={() => toggleStep2Drawer('COST_PLUS_FEE')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                              activeStep2Drawer === 'COST_PLUS_FEE'
                                ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 border-stone-900 dark:border-amber-500'
                                : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700 hover:border-stone-300'
                            }`}
                          >
                            <span>تنظیمات حق‌الزحمه و سقف GMP</span>
                            {activeStep2Drawer === 'COST_PLUS_FEE' ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          </button>
                        )}

                        {contractType === 'LUMP_SUM' && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleStep2Drawer('LUMP_SUM_TERMS')}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                                activeStep2Drawer === 'LUMP_SUM_TERMS'
                                  ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 border-stone-900 dark:border-amber-500'
                                  : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700 hover:border-stone-300'
                              }`}
                            >
                              <span>شرایط تغییرات و تعدیل</span>
                              {activeStep2Drawer === 'LUMP_SUM_TERMS' ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            </button>

                            {lumpSumAdjustmentType !== 'FIXED_NO_ADJUSTMENT' && (
                              <button
                                type="button"
                                onClick={() => toggleStep2Drawer('ADJUSTMENT')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                                  activeStep2Drawer === 'ADJUSTMENT'
                                    ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 border-stone-900 dark:border-amber-500'
                                    : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700 hover:border-stone-300'
                                }`}
                              >
                                <span>مبنای تعدیل سرجمع ({adjustmentSummaryLabel})</span>
                                {activeStep2Drawer === 'ADJUSTMENT' ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                              </button>
                            )}
                          </>
                        )}

                        {contractType === 'CBS' && basics.cbsIsAdjustable && (
                          <button
                            type="button"
                            onClick={() => toggleStep2Drawer('ADJUSTMENT')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                              activeStep2Drawer === 'ADJUSTMENT'
                                ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 border-stone-900 dark:border-amber-500'
                                : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700 hover:border-stone-300'
                            }`}
                          >
                            <span>مبنای تعدیل CBS ({adjustmentSummaryLabel})</span>
                            {activeStep2Drawer === 'ADJUSTMENT' ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          </button>
                        )}
                      </div>

                      {/* Quiet summary metadata on the opposite side */}
                      <div className="text-[11px] text-stone-500 dark:text-slate-400 hidden sm:flex items-center gap-2">
                        {contractType === 'COST_PLUS' && (
                          <>
                            <span>مدل: {costPlusModelLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              تنخواه: {revolvingFundAmount > 0 ? formatThreeByThree(revolvingFundAmount) : '۰'}
                            </span>
                          </>
                        )}
                        {contractType === 'LUMP_SUM' && (
                          <>
                            <span>سقف تغییرات: {lumpSumMaxVariationPct}٪</span>
                            <span aria-hidden="true">·</span>
                            <span>{lumpSumAdjLabel}</span>
                          </>
                        )}
                        {contractType === 'UNIT_PRICE' && (
                          <span>{activeTypeCard?.title || 'فهرست‌بها'}</span>
                        )}
                      </div>
                    </div>

                    {/* ACTIVE DRAWER CONTENT */}
                    {activeStep2Drawer === 'COEFFS' && contractType === 'UNIT_PRICE' && (
                      <div className="p-4 border-t border-stone-200 dark:border-slate-800 space-y-4 animate-fadeIn">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-black text-stone-900 dark:text-white">ضرایب عمومی پیمان</h4>
                            <p className="text-[11px] text-stone-500 dark:text-slate-400">
                              حاصل‌ضرب ضرایب زیر (هم‌اکنون {totalUnitPriceCoefficient.toFixed(4)}) به صورت خودکار در ردیف‌های پایه و ستاره‌دار اعمال می‌شود.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveStep2Drawer(null)}
                            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
                            title="بستن"
                          >
                            <X size={15} />
                          </button>
                        </div>

                        {coefficients.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                            {coefficients.map((c) => (
                              <div
                                key={c.id}
                                className="p-2.5 rounded-xl bg-stone-50 dark:bg-slate-800/70 border border-stone-200/80 dark:border-slate-700 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-[11px] font-bold text-stone-600 dark:text-slate-300 truncate">
                                    {c.title}
                                  </div>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={c.factor}
                                    onChange={(e) =>
                                      setCoefficients((prev) =>
                                        prev.map((item) =>
                                          item.id === c.id ? { ...item, factor: Number(e.target.value) } : item
                                        )
                                      )
                                    }
                                    className="mt-1 w-full px-2 py-1 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black text-stone-900 dark:text-white tabular-nums"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setCoefficients((prev) => prev.filter((item) => item.id !== c.id))}
                                  className="p-1.5 text-stone-400 hover:text-rose-600 cursor-pointer"
                                  title="حذف ضریب"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={newCoeffTitle}
                            onChange={(e) => setNewCoeffTitle(e.target.value)}
                            placeholder="عنوان ضریب (مثال: ضریب بالاسری)"
                            className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold w-64"
                          />
                          <input
                            type="number"
                            step="0.01"
                            value={newCoeffFactor}
                            onChange={(e) => setNewCoeffFactor(e.target.value)}
                            placeholder="مقدار (مثال: 1.30)"
                            className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold w-32 tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!newCoeffTitle.trim()) return;
                              setCoefficients((prev) => [
                                ...prev,
                                { id: `c_${Date.now()}`, title: newCoeffTitle.trim(), factor: Number(newCoeffFactor) || 1 },
                              ]);
                              setNewCoeffTitle('');
                              setNewCoeffFactor('');
                            }}
                            className="px-3 py-1.5 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 rounded-lg text-xs font-black flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Plus size={13} />
                            <span>افزودن ضریب</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-stone-100 dark:border-slate-800">
                          <span className="text-[11px] font-bold text-stone-500 ml-1">ضرایب متداول:</span>
                          {[
                            { title: 'ضریب بالاسری', factor: 1.3 },
                            { title: 'ضریب منطقه‌ای', factor: 1.0 },
                            { title: 'ضریب طبقات', factor: 1.0 },
                            { title: 'ضریب پیشنهادی پیمانکار', factor: 1.0 },
                            { title: 'ضریب تجهیز کارگاه', factor: 1.04 },
                          ].map((preset) => (
                            <button
                              key={preset.title}
                              type="button"
                              onClick={() =>
                                setCoefficients((prev) =>
                                  prev.some((c) => c.title === preset.title)
                                    ? prev
                                    : [
                                        ...prev,
                                        {
                                          id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                                          title: preset.title,
                                          factor: preset.factor,
                                        },
                                      ]
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-950/50 text-stone-700 dark:text-slate-300 text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors"
                            >
                              + {preset.title} ({preset.factor})
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeStep2Drawer === 'CHAPTERS' && contractType === 'UNIT_PRICE' && (
                      <div className="p-4 border-t border-stone-200 dark:border-slate-800 space-y-3 animate-fadeIn">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-black text-stone-900 dark:text-white">ضرایب فصلی فهرست‌بها</h4>
                            <p className="text-[11px] text-stone-500 dark:text-slate-400">
                              سیستم بر اساس دو رقم اول کد هر ردیف (مثلاً 01 برای فصل اول) ضریب فصل را خودکار اعمال می‌کند.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveStep2Drawer(null)}
                            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
                            title="بستن"
                          >
                            <X size={15} />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={newChapterCode}
                            onChange={(e) => setNewChapterCode(e.target.value)}
                            placeholder="کد فصل (مثال: 01)"
                            className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold w-36 tabular-nums"
                          />
                          <input
                            type="text"
                            value={newChapterTitle}
                            onChange={(e) => setNewChapterTitle(e.target.value)}
                            placeholder="عنوان فصل (مثال: عملیات خاکی)"
                            className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold w-60"
                          />
                          <input
                            type="number"
                            step="0.01"
                            value={newChapterMultiplier}
                            onChange={(e) => setNewChapterMultiplier(e.target.value)}
                            placeholder="ضریب (مثال: 1.12)"
                            className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold w-32 tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!newChapterCode.trim() && !newChapterTitle.trim()) return;
                              const normCode = normalizeChapterCodeInput(
                                newChapterCode.trim() || String(chapterCoefficients.length + 1)
                              );
                              setChapterCoefficients((prev) => [
                                ...prev,
                                {
                                  id: `ch_${Date.now()}`,
                                  chapterCode: normCode || newChapterCode.trim(),
                                  chapterTitle: newChapterTitle.trim() || `فصل ${normCode}`,
                                  multiplier: Number(newChapterMultiplier) || 1,
                                },
                              ]);
                              setNewChapterCode('');
                              setNewChapterTitle('');
                              setNewChapterMultiplier('');
                            }}
                            className="px-3 py-1.5 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 rounded-lg text-xs font-black flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Plus size={13} />
                            <span>ثبت ضریب فصلی</span>
                          </button>
                        </div>

                        {chapterCoefficients.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                            {chapterCoefficients.map((ch) => (
                              <div
                                key={ch.id}
                                className="p-2.5 rounded-xl bg-stone-50 dark:bg-slate-800/70 border border-stone-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="font-black text-stone-800 dark:text-slate-200 truncate">
                                    فصل {normalizeChapterCodeInput(ch.chapterCode) || ch.chapterCode}
                                    {ch.chapterTitle && ch.chapterTitle !== ch.chapterCode ? ` · ${ch.chapterTitle}` : ''}
                                  </div>
                                  <div className="flex items-center gap-1.5 mt-1">
                                    <span className="text-[10px] text-stone-500">ضریب:</span>
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={ch.multiplier}
                                      onChange={(e) =>
                                        setChapterCoefficients((prev) =>
                                          prev.map((item) =>
                                            item.id === ch.id ? { ...item, multiplier: Number(e.target.value) } : item
                                          )
                                        )
                                      }
                                      className="w-20 px-2 py-0.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-md text-xs font-black text-amber-700 dark:text-amber-400 tabular-nums"
                                    />
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setChapterCoefficients((prev) => prev.filter((item) => item.id !== ch.id))}
                                  className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                                  title="حذف ضریب فصلی"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {activeStep2Drawer === 'ADJUSTMENT' &&
                      (contractType === 'UNIT_PRICE' ||
                        (contractType === 'CBS' && basics.cbsIsAdjustable) ||
                        (contractType === 'LUMP_SUM' && lumpSumAdjustmentType !== 'FIXED_NO_ADJUSTMENT')) && (
                        <div className="p-4 border-t border-stone-200 dark:border-slate-800 space-y-3 animate-fadeIn">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <h4 className="text-xs font-black text-stone-900 dark:text-white">
                                شاخص مبنای تعدیل (نشریه ۱۷۳۰۷۳)
                              </h4>
                              <p className="text-[11px] text-stone-500 dark:text-slate-400">
                                جهت محاسبه خودکار صورت‌وضعیت تعدیل در بخش دفتر فنی.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveStep2Drawer(null)}
                              className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
                              title="بستن"
                            >
                              <X size={15} />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block mb-1">
                                فصل مبنای تعدیل
                              </label>
                              <select
                                value={adjustmentBaseQuarter}
                                onChange={(e) => setAdjustmentBaseQuarter(e.target.value)}
                                className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              >
                                <option value="">انتخاب سه‌ماهه مبنا...</option>
                                <option value="Q1">سه‌ماهه اول (بهار)</option>
                                <option value="Q2">سه‌ماهه دوم (تابستان)</option>
                                <option value="Q3">سه‌ماهه سوم (پاییز)</option>
                                <option value="Q4">سه‌ماهه چهارم (زمستان)</option>
                              </select>
                            </div>
                            <div>
                              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block mb-1">
                                سال شاخص مبنا
                              </label>
                              <input
                                type="text"
                                value={adjustmentBaseYear}
                                onChange={(e) => setAdjustmentBaseYear(toEnglishDigits(e.target.value))}
                                placeholder="مثال: 1403"
                                className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block mb-1">
                                تاریخ تسلیم پیشنهاد قیمت
                              </label>
                              <ShamsiDatePicker
                                value={bidSubmissionDate}
                                placeholder="1403/11/15"
                                showClearButton={true}
                                onChange={(val) => setBidSubmissionDate(toEnglishDigits(val))}
                                inputClassName="!px-2.5 !py-1.5 !pr-8 !bg-stone-50 dark:!bg-slate-800 !border !border-stone-200 dark:!border-slate-700 !rounded-lg !text-xs !font-bold"
                              />
                            </div>
                          </div>

                          {contractType === 'LUMP_SUM' && (
                            <div className="pt-3 border-t border-stone-200/80 dark:border-slate-800 space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                {lumpSumAdjustmentType === 'FORMULA_BASED' && (
                                  <div>
                                    <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block mb-1">
                                      ضریب ثابت غیرمشمول تعدیل (a)
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={1}
                                      step="0.01"
                                      value={lumpSumAdjFixedCoeff}
                                      onChange={(e) => setLumpSumAdjFixedCoeff(e.target.value)}
                                      placeholder="مثال: 0.15"
                                      className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black ltr text-left tabular-nums"
                                    />
                                  </div>
                                )}
                                <div>
                                  <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block mb-1">
                                    ضریب قراردادی تعدیل (حداکثر ۱٫۰۰)
                                  </label>
                                  <input
                                    type="number"
                                    min={0.01}
                                    max={1}
                                    step="0.005"
                                    value={lumpSumAdjDefaultCoeff}
                                    onChange={(e) => setLumpSumAdjDefaultCoeff(e.target.value)}
                                    placeholder={lumpSumAdjustmentType === 'FORMULA_BASED' ? '1.00' : '0.95'}
                                    className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black ltr text-left tabular-nums"
                                  />
                                </div>
                                {lumpSumAdjustmentType === 'FORMULA_BASED' && (
                                  <div>
                                    <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block mb-1">
                                      شرح فرمول اختصاصی تعدیل سرجمع
                                    </label>
                                    <input
                                      type="text"
                                      value={lumpSumAdjustmentFormulaNotes}
                                      onChange={(e) => setLumpSumAdjustmentFormulaNotes(e.target.value)}
                                      placeholder="مثال: P = P0 * (0.15 + 0.85 * (I / I0))"
                                      className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-medium ltr text-left"
                                    />
                                  </div>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-3 pt-1">
                                <label className="flex items-center gap-2 text-xs font-bold text-stone-700 dark:text-slate-200 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={lumpSumHasForeignCurrency}
                                    onChange={(e) => setLumpSumHasForeignCurrency(e.target.checked)}
                                    className="w-4 h-4 accent-amber-600 rounded"
                                  />
                                  <span>قرارداد سرجمع دارای بخش ارزی (غیرمشمول تعدیل ریالی) است</span>
                                </label>
                                {lumpSumHasForeignCurrency && (
                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full">
                                    <div>
                                      <label className="text-[10px] font-bold text-stone-500 block mb-1">کد ارز</label>
                                      <input
                                        type="text"
                                        value={lumpSumForeignCurrencyCode}
                                        onChange={(e) => setLumpSumForeignCurrencyCode(e.target.value.toUpperCase())}
                                        placeholder="EUR / USD"
                                        className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black ltr text-left"
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10px] font-bold text-stone-500 block mb-1">سهم ارزی عمومی (٪)</label>
                                      <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        step="1"
                                        value={lumpSumForeignPortionPct}
                                        onChange={(e) => setLumpSumForeignPortionPct(e.target.value)}
                                        placeholder="مثال: 30"
                                        className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black ltr text-left tabular-nums"
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10px] font-bold text-stone-500 block mb-1">نرخ ارز مبنا (ریال)</label>
                                      <input
                                        type="number"
                                        min={0}
                                        value={lumpSumBaseExchangeRate}
                                        onChange={(e) => setLumpSumBaseExchangeRate(e.target.value)}
                                        placeholder="مثال: 500000"
                                        className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black ltr text-left tabular-nums"
                                      />
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                    {activeStep2Drawer === 'PRICELIST' && contractType === 'UNIT_PRICE' && (
                      <div className="p-4 border-t border-stone-200 dark:border-slate-800 space-y-3 animate-fadeIn">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-black text-stone-900 dark:text-white">
                              دفترچه‌های فهرست‌بهای پایه منضم به پیمان
                            </h4>
                            <p className="text-[11px] text-stone-500 dark:text-slate-400">
                              اختیاری: برای تکمیل خودکار شرح، واحد و بهای واحد هنگام تایپ کد ردیف در جدول برآورد.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveStep2Drawer(null)}
                            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
                            title="بستن"
                          >
                            <X size={15} />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={newPlTitle}
                            onChange={(e) => setNewPlTitle(e.target.value)}
                            placeholder="عنوان دفترچه (مثال: فهرست‌بهای ابنیه)"
                            className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold w-60"
                          />
                          <input
                            type="text"
                            value={newPlYear}
                            onChange={(e) => setNewPlYear(e.target.value)}
                            placeholder="سال (1403)"
                            className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold w-28 tabular-nums"
                          />
                          {/* Neutral styling so it never competes visually with the primary BOQ Excel upload */}
                          <label className="px-3 py-1.5 bg-stone-800 dark:bg-slate-700 hover:bg-stone-700 dark:hover:bg-slate-600 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors">
                            <Upload size={13} />
                            <span>بارگذاری دفترچه</span>
                            <input
                              ref={basePriceListFileInputRef}
                              type="file"
                              accept=".xlsx,.xls,.csv"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleUploadBasePriceListExcel(f);
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                          </label>
                        </div>

                        {basePriceLists.length > 0 && (
                          <div className="space-y-2 pt-1">
                            {basePriceLists.map((pl) => {
                              const isTableVisible = Boolean(visiblePriceListTableIds[pl.id]);
                              return (
                                <div
                                  key={pl.id}
                                  className="rounded-xl bg-stone-50/70 dark:bg-slate-800/50 border border-stone-200 dark:border-slate-700 overflow-hidden"
                                >
                                  <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 text-xs font-black text-stone-800 dark:text-slate-100">
                                      <BookOpen size={14} className="text-stone-500" />
                                      <span>
                                        {pl.title} {pl.year ? `(${pl.year})` : ''}
                                      </span>
                                      <span className="text-[11px] font-bold text-stone-500">
                                        · {(pl.items || []).length} ردیف
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setVisiblePriceListTableIds((prev) => ({
                                            ...prev,
                                            [pl.id]: !prev[pl.id],
                                          }))
                                        }
                                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-stone-600 dark:text-slate-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer hover:text-stone-900"
                                      >
                                        {isTableVisible ? <EyeOff size={13} /> : <Eye size={13} />}
                                        <span>{isTableVisible ? 'مخفی کردن' : 'مشاهده ردیف‌ها'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setBasePriceLists((prev) => prev.filter((item) => item.id !== pl.id))}
                                        className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                                        title="حذف دفترچه"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  </div>

                                  {isTableVisible && (pl.items || []).length > 0 && (
                                    <div className="max-h-56 overflow-y-auto border-t border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                                      <table className="w-full text-right text-xs">
                                        <thead className="bg-stone-50 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black sticky top-0">
                                          <tr>
                                            <th className="p-2 w-32">کد ردیف</th>
                                            <th className="p-2">شرح ردیف</th>
                                            <th className="p-2 w-24">واحد</th>
                                            <th className="p-2 w-36">بهای واحد ({currencyLabel})</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                          {(pl.items || []).map((it: any, idx: number) => {
                                            const rCode = it.rowCode || it.code || '';
                                            const uPrice = Number(it.unitPrice ?? it.price) || 0;
                                            const chDigit = extractChapterCodeFromRowCode(rCode);
                                            return (
                                              <tr key={idx} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40">
                                                <td className="p-2 font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                                                  <span className="ltr">{rCode}</span>
                                                  {chDigit && (
                                                    <span className="text-[10px] text-stone-400 mr-1.5">فصل {chDigit}</span>
                                                  )}
                                                </td>
                                                <td className="p-2 font-medium text-stone-800 dark:text-slate-200">{it.description}</td>
                                                <td className="p-2 text-stone-600 dark:text-slate-400">{it.unit}</td>
                                                <td className="p-2 font-black text-emerald-700 dark:text-emerald-400 ltr text-right tabular-nums">
                                                  {formatThreeByThree(uPrice) || '0'}
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Contractual Clause: Unbudgeted Base Price List Items */}
                        <div className="pt-3 mt-2 border-t border-stone-200 dark:border-slate-800 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h5 className="text-xs font-black text-stone-900 dark:text-white">
                                شرط قراردادی اقلام فهرست‌بهای پایه خارج از برآورد
                              </h5>
                              <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                                تعیین کنید اگر آیتمی در ردیف‌های برآورد منضم به پیمان نبود ولی در دفترچه‌های فهرست‌بهای پایه این قرارداد موجود بود، ملاک پرداخت چگونه باشد.
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                            {[
                              {
                                id: 'REQUIRE_VARIATION_APPROVAL' as UnbudgetedBasePriceListPolicy,
                                title: 'الزام تصویب در تغییر مقادیر',
                                subtitle: 'حالت سخت‌گیرانه — پیش‌فرض',
                                desc: 'کلیه ردیف‌های خارج از برآورد (حتی موجود در فهرست‌بهای پایه) تا پیش از مصوبه تغییر مقادیر با هشدار قراردادی ثبت می‌شوند.',
                              },
                              {
                                id: 'ALLOW_AT_BASE_PRICE_LIST' as UnbudgetedBasePriceListPolicy,
                                title: 'پرداخت با نرخ فهرست‌بهای پایه',
                                subtitle: 'مستقیم بدون نیاز به قیمت جدید',
                                desc: 'اقلام موجود در فهرست‌بهای پایه قرارداد با همان بهای واحد پایه قابل ثبت و پرداخت هستند؛ فقط اقلام ستاره‌دار مشمول قیمت جدید می‌شوند.',
                              },
                              {
                                id: 'ALLOW_WITH_ARTICLE29_TRACKING' as UnbudgetedBasePriceListPolicy,
                                title: 'مجاز با پایش سقف ۲۵٪ ماده ۲۹',
                                subtitle: 'توصیه‌شده برای پیمان‌های عمرانی',
                                desc: 'پرداخت با نرخ فهرست‌بهای پایه مجاز است و اقلام خارج از برآورد جهت شفافیت در سقف ۲۵٪ افزایش مقادیر (بند الف) تفکیک و پایش می‌شوند.',
                              },
                            ].map((opt) => {
                              const isSelected = unitPriceBaseListPolicy === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setUnitPriceBaseListPolicy(opt.id)}
                                  className={`p-3 rounded-xl border text-right transition-colors cursor-pointer flex flex-col justify-between gap-1.5 ${
                                    isSelected
                                      ? 'bg-amber-50/70 dark:bg-amber-500/10 border-amber-500 dark:border-amber-400'
                                      : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-700 hover:border-stone-300 dark:hover:border-slate-600'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div>
                                      <div className="text-xs font-black text-stone-900 dark:text-white">
                                        {opt.title}
                                      </div>
                                      <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
                                        {opt.subtitle}
                                      </div>
                                    </div>
                                    <span
                                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                                        isSelected
                                          ? 'border-amber-600 bg-amber-500 text-stone-950'
                                          : 'border-stone-300 dark:border-slate-600'
                                      }`}
                                    >
                                      {isSelected && <Check size={10} strokeWidth={3} />}
                                    </span>
                                  </div>
                                  <p className="text-[11px] leading-relaxed text-stone-600 dark:text-slate-300">
                                    {opt.desc}
                                  </p>
                                </button>
                              );
                            })}
                          </div>

                          {unitPriceBaseListPolicy !== 'REQUIRE_VARIATION_APPROVAL' && (
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
                              <div className="md:col-span-6 p-3 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-2">
                                <label className="flex items-center gap-2 text-xs font-bold text-stone-800 dark:text-slate-200 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={unitPriceApplyCoeffs}
                                    onChange={(e) => setUnitPriceApplyCoeffs(e.target.checked)}
                                    className="w-4 h-4 accent-amber-500 cursor-pointer"
                                  />
                                  <span>اعمال کامل ضرایب پیمان و ضریب فصل روی اقلام فهرست‌بهای پایه خارج از برآورد</span>
                                </label>
                                {!unitPriceApplyCoeffs && (
                                  <div className="flex items-center gap-2 pt-1">
                                    <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 whitespace-nowrap">
                                      ضریب اختصاصی اعمال‌شده:
                                    </label>
                                    <input
                                      type="number"
                                      step="0.001"
                                      min="0.01"
                                      value={unitPriceCustomCoeff}
                                      onChange={(e) =>
                                        setUnitPriceCustomCoeff(parseFloat(e.target.value) || 1)
                                      }
                                      className="w-28 px-2.5 py-1 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-mono font-black tabular-nums text-left dir-ltr"
                                    />
                                  </div>
                                )}
                              </div>

                              <div className="md:col-span-6 p-3 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-1.5">
                                <label className="text-[11px] font-bold text-stone-600 dark:text-slate-300 block">
                                  مرجع ماده / بند شرط خصوصی قرارداد (اختیاری)
                                </label>
                                <input
                                  type="text"
                                  value={unitPriceClauseRef}
                                  onChange={(e) => setUnitPriceClauseRef(e.target.value)}
                                  placeholder="مثال: بند ۳ ماده ۵ شرایط خصوصی پیمان"
                                  className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold text-stone-800 dark:text-slate-100"
                                />
                              </div>
                            </div>
                          )}

                          <div className="pt-1 space-y-2">
                            <label className="flex items-center gap-2 text-xs font-bold text-stone-800 dark:text-slate-200 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={unitPriceBlockUnapprovedInStatements}
                                onChange={(e) => setUnitPriceBlockUnapprovedInStatements(e.target.checked)}
                                className="w-4 h-4 accent-amber-500 cursor-pointer"
                              />
                              <span>
                                تعلیق مبلغ اقلام فاقد مصوبه قیمت جدید در صورت‌وضعیت (عدم احتساب در مبلغ قابل پرداخت تا تصویب سند تغییر مقادیر)
                              </span>
                            </label>
                            <label className="flex items-center gap-2 text-xs font-bold text-stone-800 dark:text-slate-200 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={unitPriceApplyStatutoryToMaterialsOnSite}
                                onChange={(e) => setUnitPriceApplyStatutoryToMaterialsOnSite(e.target.checked)}
                                className="w-4 h-4 accent-amber-500 cursor-pointer"
                              />
                              <span>
                                شمول کسورات قانونی (بیمه، حسن انجام کار، مالیات و استهلاک پیش‌پرداخت) روی مبلغ مصالح پای‌کار (ماده ۳۷)
                              </span>
                            </label>
                            <label className="flex items-center gap-2 text-xs font-bold text-stone-800 dark:text-slate-200 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={unitPriceApplyVatToMaterialsOnSite}
                                onChange={(e) => setUnitPriceApplyVatToMaterialsOnSite(e.target.checked)}
                                className="w-4 h-4 accent-amber-500 cursor-pointer"
                              />
                              <span>
                                شمول مالیات بر ارزش افزوده (VAT) روی مبلغ مصالح پای‌کار (ماده ۳۷)
                              </span>
                            </label>
                          </div>

                          {unitPriceBaseListPolicy !== 'REQUIRE_VARIATION_APPROVAL' && basePriceLists.length === 0 && (
                            <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                              توجه: برای فعال‌سازی عملی این شرط در دفتر فنی، حداقل یک دفترچه فهرست‌بهای پایه در بخش بالا بارگذاری نمایید.
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {activeStep2Drawer === 'COST_PLUS_FEE' && contractType === 'COST_PLUS' && (
                      <div className="p-4 border-t border-stone-200 dark:border-slate-800 space-y-4 animate-fadeIn">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-black text-stone-900 dark:text-white">
                              تنظیمات حق‌الزحمه مدیریت پیمان و سقف GMP
                            </h4>
                            <p className="text-[11px] text-stone-500 dark:text-slate-400">
                              مدل محاسبه کارمزد (ثابت یا تفکیکی) و سقف تعهد مالی پیمانکار را مشخص کنید.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveStep2Drawer(null)}
                            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
                            title="بستن"
                          >
                            <X size={15} />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          {/* Section A: Fee Structure */}
                          <div className="space-y-3">
                            <div className="text-[11px] font-black text-stone-700 dark:text-slate-200">
                              ۱. مدل و درصد حق‌الزحمه
                            </div>
                            <select
                              value={costPlusFeeModel}
                              onChange={(e) => setCostPlusFeeModel(e.target.value as any)}
                              className="w-full px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                            >
                              <option value="">انتخاب مدل حق‌الزحمه...</option>
                              <option value="FLAT_PERCENT">درصد واحد (ثابت برای کل هزینه‌ها)</option>
                              <option value="TIERED_BY_CATEGORY">درصد تفکیکی بر اساس دسته هزینه</option>
                              <option value="FIXED_FEE_PLUS_PERCENT">حق‌الزحمه ثابت ماهانه + درصد کارمزد</option>
                            </select>

                            {costPlusFeeModel !== 'TIERED_BY_CATEGORY' ? (
                              <div className={costPlusFeeModel === 'FIXED_FEE_PLUS_PERCENT' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
                                <div>
                                  <label className="text-[11px] font-bold text-stone-500 block mb-1">
                                    درصد حق‌الزحمه مدیریت پیمان (٪)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    step="0.5"
                                    value={managementFeePercent}
                                    onChange={(e) =>
                                      setManagementFeePercent(e.target.value === '' ? ('' as any) : Number(e.target.value))
                                    }
                                    placeholder="مثال: 12"
                                    className="w-full max-w-[160px] px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black text-amber-700 dark:text-amber-400 tabular-nums"
                                  />
                                </div>
                                {costPlusFeeModel === 'FIXED_FEE_PLUS_PERCENT' && (
                                  <div>
                                    <label className="text-[11px] font-bold text-stone-500 block mb-1">
                                      مبلغ ثابت ماهانه ({currencyLabel})
                                    </label>
                                    <input
                                      type="text"
                                      value={formatThreeByThree(fixedMonthlyFeeAmount)}
                                      onChange={(e) => {
                                        const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                                        setFixedMonthlyFeeAmount(clean ? Number(clean) : 0);
                                      }}
                                      placeholder="مثال: 150,000,000"
                                      className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left tabular-nums"
                                    />
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="grid grid-cols-3 gap-2.5">
                                <div>
                                  <label className="text-[11px] font-bold text-stone-500 block mb-1">مصالح (٪)</label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    step="0.5"
                                    value={materialsFeePercent}
                                    onChange={(e) =>
                                      setMaterialsFeePercent(e.target.value === '' ? ('' as any) : Number(e.target.value))
                                    }
                                    placeholder="8"
                                    className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black text-amber-700 dark:text-amber-400 tabular-nums"
                                  />
                                </div>
                                <div>
                                  <label className="text-[11px] font-bold text-stone-500 block mb-1">دستمزد (٪)</label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    step="0.5"
                                    value={laborFeePercent}
                                    onChange={(e) =>
                                      setLaborFeePercent(e.target.value === '' ? ('' as any) : Number(e.target.value))
                                    }
                                    placeholder="15"
                                    className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black text-amber-700 dark:text-amber-400 tabular-nums"
                                  />
                                </div>
                                <div>
                                  <label className="text-[11px] font-bold text-stone-500 block mb-1">ماشین‌آلات (٪)</label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    step="0.5"
                                    value={machineryFeePercent}
                                    onChange={(e) =>
                                      setMachineryFeePercent(e.target.value === '' ? ('' as any) : Number(e.target.value))
                                    }
                                    placeholder="10"
                                    className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black text-amber-700 dark:text-amber-400 tabular-nums"
                                  />
                                </div>
                              </div>
                            )}

                            <label className="flex items-start gap-2 pt-1 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={costPlusDeductionsOnFeeOnly}
                                onChange={(e) => setCostPlusDeductionsOnFeeOnly(e.target.checked)}
                                className="mt-0.5 w-3.5 h-3.5 rounded accent-amber-600"
                              />
                              <span className="text-[11px] font-bold text-stone-700 dark:text-slate-300 leading-relaxed">
                                اعمال کسور قانونی (بیمه، مالیات، حسن انجام کار، ارزش افزوده) صرفاً روی حق‌الزحمه مدیریت پیمان
                              </span>
                            </label>
                          </div>

                          {/* Section B: GMP & Revolving Fund */}
                          <div className="space-y-3 lg:border-r lg:border-stone-100 lg:dark:border-slate-800 lg:pr-4">
                            <div className="text-[11px] font-black text-stone-700 dark:text-slate-200">
                              ۲. سقف تضمین‌شده (GMP) و تنخواه گردان
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <label className="text-[11px] font-bold text-stone-500 block mb-1">
                                  سقف تضمین‌شده GMP ({currencyLabel})
                                </label>
                                <input
                                  type="text"
                                  value={formatThreeByThree(costPlusGmpCeiling)}
                                  onChange={(e) => {
                                    const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                                    setCostPlusGmpCeiling(clean ? Number(clean) : 0);
                                  }}
                                  placeholder="اختیاری"
                                  className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="text-[11px] font-bold text-stone-500 block mb-1">
                                  سقف تنخواه کارگاهی ({currencyLabel})
                                </label>
                                <input
                                  type="text"
                                  value={formatThreeByThree(revolvingFundAmount)}
                                  onChange={(e) => {
                                    const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                                    setRevolvingFundAmount(clean ? Number(clean) : 0);
                                  }}
                                  placeholder="مثال: 500,000,000"
                                  className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="text-[11px] font-bold text-stone-500 block mb-1">
                                  حد شارژ مجدد تنخواه (٪)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  step="5"
                                  value={costPlusRevolvingReplenishPct}
                                  onChange={(e) =>
                                    setCostPlusRevolvingReplenishPct(e.target.value === '' ? '' : Number(e.target.value))
                                  }
                                  placeholder="70"
                                  className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left tabular-nums"
                                />
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Section C: Reimbursable & Non-Reimbursable Policies */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-stone-100 dark:border-slate-800">
                          <div>
                            <label className="text-[11px] font-bold text-stone-500 block mb-1">
                              ضابطه هزینه‌های قابل بازپرداخت (Reimbursable Costs)
                            </label>
                            <textarea
                              rows={2}
                              value={costPlusReimbursablePolicy}
                              onChange={(e) => setCostPlusReimbursablePolicy(e.target.value)}
                              placeholder="مثال: کلیه خریدهای مستقیم مصالح، دستمزد کارگاهی و اجاره ماشین‌آلات با فاکتور رسمی و تأیید مشاور..."
                              className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-medium resize-none"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-stone-500 block mb-1">
                              ضابطه هزینه‌های غیرقابل بازپرداخت (Non-Reimbursable)
                            </label>
                            <textarea
                              rows={2}
                              value={costPlusNonReimbursablePolicy}
                              onChange={(e) => setCostPlusNonReimbursablePolicy(e.target.value)}
                              placeholder="مثال: هزینه‌های دفتر مرکزی مدیر پیمان، دوباره‌کاری ناشی از قصور، جرایم قانونی و هزینه‌های بدون مستند..."
                              className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-medium resize-none"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {activeStep2Drawer === 'LUMP_SUM_TERMS' && contractType === 'LUMP_SUM' && (
                      <div className="p-4 border-t border-stone-200 dark:border-slate-800 space-y-3 animate-fadeIn">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-black text-stone-900 dark:text-white">
                              شرایط تغییرات مقادیر و تعدیل پیمان سرجمع (بخشنامه ۶۴۰۵)
                            </h4>
                            <p className="text-[11px] text-stone-500 dark:text-slate-400">
                              مبنای قیمت‌گذاری کارهای جدید، ضریب تغییرات، سقف مجاز و نحوه پرداخت مراحل جهت ارجاع به دفتر فنی.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveStep2Drawer(null)}
                            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
                            title="بستن"
                          >
                            <X size={15} />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                          <div>
                            <label className="text-[11px] font-bold text-stone-500 block mb-1">مبنای قیمت‌گذاری تغییرات</label>
                            <select
                              value={lumpSumValuationBasis}
                              onChange={(e) => setLumpSumValuationBasis(e.target.value as any)}
                              className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                            >
                              <option value="BASE_PRICE_LIST">فهرست‌بهای پایه مرجع</option>
                              <option value="CONTRACT_BREAKDOWN">ریزبرآورد آنالیز پیمان</option>
                              <option value="AGREED_INVOICE">فاکتور توافقی / استعلام بها</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-stone-500 block mb-1">فهرست‌بهای مرجع</label>
                            <input
                              type="text"
                              value={lumpSumRefPriceList}
                              onChange={(e) => setLumpSumRefPriceList(e.target.value)}
                              placeholder="مثال: ابنیه ۱۴۰۳"
                              className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-stone-500 block mb-1">پلاس/مینوس تغییرات (٪)</label>
                            <input
                              type="number"
                              step="0.5"
                              value={lumpSumVariationPlusMinusPct}
                              onChange={(e) => setLumpSumVariationPlusMinusPct(Number(e.target.value) || 0)}
                              placeholder="0"
                              className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black ltr text-left tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-stone-500 block mb-1">ضریب کلی تغییرات</label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={lumpSumVariationCoeff}
                              onChange={(e) =>
                                setLumpSumVariationCoeff(e.target.value === '' ? '' : Number(e.target.value))
                              }
                              placeholder="1.00"
                              className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black ltr text-left tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-stone-500 block mb-1">سقف مجاز تغییرات (٪)</label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="1"
                              value={lumpSumMaxVariationPct}
                              onChange={(e) => setLumpSumMaxVariationPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                              placeholder="10"
                              className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black ltr text-left tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-stone-500 block mb-1">وضعیت تعدیل</label>
                            <select
                              value={lumpSumAdjustmentType}
                              onChange={(e) => setLumpSumAdjustmentType(e.target.value as any)}
                              className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                            >
                              <option value="FIXED_NO_ADJUSTMENT">مقطوع (فاقد تعدیل)</option>
                              <option value="INDEX_BASED">مشمول تعدیل شاخصی</option>
                              <option value="FORMULA_BASED">فرمول اختصاصی</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-end pt-1">
                          <div className="lg:col-span-2">
                            <label className="text-[11px] font-bold text-stone-500 block mb-1">
                              ضابطه پرداخت مراحل (Milestone Payment Policy)
                            </label>
                            <input
                              type="text"
                              value={lumpSumMilestonePolicy}
                              onChange={(e) => setLumpSumMilestonePolicy(e.target.value)}
                              placeholder="مثال: پرداخت هر مرحله منوط به تکمیل ۱۰۰٪ شرح کار، ارائه مستندات کنترل کیفیت و تأیید صورت‌جلسه تحویل مرحله توسط دستگاه نظارت"
                              className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-medium"
                            />
                          </div>
                          {lumpSumAdjustmentType !== 'FIXED_NO_ADJUSTMENT' && (
                            <button
                              type="button"
                              onClick={() => setActiveStep2Drawer('ADJUSTMENT')}
                              className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-black cursor-pointer transition-colors"
                            >
                              تنظیم دوره مبنای تعدیل ({adjustmentSummaryLabel})
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 3. HERO WORKSPACE: UNIFIED TOOLBAR + ESTIMATE TABLE */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 overflow-hidden">
                  {/* Unified Single-Row Table Toolbar */}
                  <div className="px-4 py-3 border-b border-stone-100 dark:border-slate-800 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
                    {/* Right Side: Title + Search + Quick Filter */}
                    <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                      <div className="flex items-center gap-2 text-xs shrink-0">
                        <span className="font-black text-stone-900 dark:text-white">جدول برآورد</span>
                        <span className="text-stone-300 dark:text-slate-700" aria-hidden="true">·</span>
                        <span className="font-bold text-stone-500 dark:text-slate-400 tabular-nums">
                          {isFiltered
                            ? `${filteredCount} از ${estimateSummary.rowCount} ردیف`
                            : `${estimateSummary.rowCount} ردیف`}
                        </span>
                      </div>

                      {estimateSummary.rowCount > 0 && (
                        <>
                          <div className="relative flex-1 sm:flex-initial sm:w-52">
                            <Search
                              size={14}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                            />
                            <input
                              type="text"
                              value={step2SearchQuery}
                              onChange={(e) => setStep2SearchQuery(e.target.value)}
                              placeholder="جستجو در کد یا شرح..."
                              className="w-full pr-8 pl-7 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-medium text-stone-800 dark:text-slate-100 placeholder:text-stone-400 focus:outline-none focus:border-amber-500"
                            />
                            {step2SearchQuery && (
                              <button
                                type="button"
                                onClick={() => setStep2SearchQuery('')}
                                className="absolute left-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
                                title="پاک کردن جستجو"
                              >
                                <X size={13} />
                              </button>
                            )}
                          </div>

                          {contractType === 'UNIT_PRICE' && (
                            <div className="flex items-center gap-0.5 p-0.5 bg-stone-100 dark:bg-slate-800 rounded-lg">
                              {[
                                { id: 'ALL', label: 'همه' },
                                { id: 'NORMAL', label: 'پایه' },
                                { id: 'STARRED', label: 'ستاره‌دار' },
                                { id: 'INVOICE', label: 'فاکتوری' },
                              ].map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setStep2TypeFilter(opt.id)}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                                    step2TypeFilter === opt.id
                                      ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          )}

                          {contractType === 'CBS' && (
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={step2TypeFilter}
                                onChange={(e) => setStep2TypeFilter(e.target.value)}
                                className="px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold text-stone-700 dark:text-slate-200"
                              >
                                <option value="ALL">همه فازها و انواع هزینه</option>
                                <optgroup label="فازهای استاندارد EPC / CBS (نشریه ۵۴۹۰)">
                                  <option value="مهندسی (E)">مهندسی (E)</option>
                                  <option value="تدارکات و تجهیزات (P)">تدارکات و تجهیزات (P)</option>
                                  <option value="اجرا و نصب (C)">اجرا و نصب (C)</option>
                                  <option value="راه‌اندازی و تحویل (C&C)">راه‌اندازی و تحویل (C&C)</option>
                                  <option value="حمل، بیمه و بازرسی">حمل، بیمه و بازرسی</option>
                                  <option value="مدیریت طرح و بالاسری">مدیریت طرح و بالاسری</option>
                                </optgroup>
                                <optgroup label="دسته‌بندی منابع (کلاسیک)">
                                  <option value="مواد و مصالح">مواد و مصالح</option>
                                  <option value="نیروی انسانی">نیروی انسانی</option>
                                  <option value="ماشین‌آلات و تجهیزات">ماشین‌آلات و تجهیزات</option>
                                  <option value="پیمانکاری جزء">پیمانکاری جزء</option>
                                </optgroup>
                              </select>
                              {cbsSummaryRowIds.length > 0 && (
                                <div className="inline-flex items-center rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 p-0.5 text-[11px] font-bold">
                                  <button
                                    type="button"
                                    onClick={expandAllCbsRows}
                                    className="px-2 py-1 rounded-md text-stone-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-900 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                                    title="باز کردن تمام سرفصل‌های درخت CBS"
                                  >
                                    باز کردن همه
                                  </button>
                                  <button
                                    type="button"
                                    onClick={collapseAllCbsRows}
                                    className="px-2 py-1 rounded-md text-stone-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-900 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                                    title="جمع کردن تمام سرفصل‌های درخت CBS"
                                  >
                                    جمع کردن همه
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          {contractType === 'COST_PLUS' && (
                            <select
                              value={step2TypeFilter}
                              onChange={(e) => setStep2TypeFilter(e.target.value)}
                              className="px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold text-stone-700 dark:text-slate-200"
                            >
                              <option value="ALL">همه بخش‌ها</option>
                              <option value="مصالح و تجهیزات">مصالح و تجهیزات</option>
                              <option value="نیروی انسانی و پیمانکاران جزء">نیروی انسانی و پیمانکاران جزء</option>
                              <option value="ماشین‌آلات و تجهیز کارگاه">ماشین‌آلات و تجهیز کارگاه</option>
                              <option value="EXEMPT">فقط معاف از کارمزد</option>
                            </select>
                          )}
                        </>
                      )}
                    </div>

                    {/* Left Side: Clean Non-Duplicate Actions */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {contractType === 'UNIT_PRICE' ? (
                        <button
                          type="button"
                          onClick={() => setIsSmartBoqImportOpen(true)}
                          className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-lg text-xs font-black flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                          title="ورود هوشمند اکسل با پیش‌نمایش، دانلود فایل نمونه، تکمیل خودکار از فهرست‌بهای پروژه و کنترل کدهای تکراری"
                        >
                          <Upload size={14} />
                          <span>ورود هوشمند اکسل (با پیش‌نمایش)</span>
                        </button>
                      ) : (
                        <>
                          <label
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              const file = e.dataTransfer.files?.[0];
                              if (file) handleExcelUpload(file, 'ESTIMATE');
                            }}
                            className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-lg text-xs font-black flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                            title="فایل اکسل را انتخاب کنید یا روی این دکمه رها نمایید"
                          >
                            <Upload size={14} />
                            <span>ورود اکسل</span>
                            <input
                              ref={estimateFileInputRef}
                              type="file"
                              accept=".xlsx,.xls,.csv"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleExcelUpload(f, 'ESTIMATE');
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                          </label>

                          <button
                            type="button"
                            onClick={handleDownloadEstimateTemplate}
                            className="px-3 py-2 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                          >
                            <Download size={14} className="text-stone-500" />
                            <span>نمونه اکسل</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={handleAddEstimateRow}
                        className="px-3 py-2 bg-stone-900 dark:bg-slate-700 hover:bg-stone-800 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                      >
                        <Plus size={14} />
                        <span>افزودن ردیف</span>
                      </button>
                    </div>
                  </div>

                  {/* EMPTY STATE (No rows yet) */}
                  {estimateSummary.rowCount === 0 ? (
                    <div className="p-8 sm:p-10">
                      <div className="max-w-xl mx-auto text-center space-y-5">
                        <div className="space-y-1">
                          <h4 className="text-sm font-black text-stone-900 dark:text-white">
                            هنوز ردیفی در برآورد مالی ثبت نشده است
                          </h4>
                          <p className="text-xs text-stone-500 dark:text-slate-400">
                            برای شروع، فایل اکسل برآورد ({activeTypeCard?.title || 'پیمان'}) را بارگذاری کنید یا اولین ردیف را به‌صورت دستی اضافه نمایید.
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-right">
                          <div
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (contractType === 'UNIT_PRICE') {
                                setIsSmartBoqImportOpen(true);
                                return;
                              }
                              const file = e.dataTransfer.files?.[0];
                              if (file) handleExcelUpload(file, 'ESTIMATE');
                            }}
                            onClick={() => {
                              if (contractType === 'UNIT_PRICE') {
                                setIsSmartBoqImportOpen(true);
                              } else {
                                estimateFileInputRef.current?.click();
                              }
                            }}
                            className="p-4 rounded-xl border border-dashed border-amber-400/80 dark:border-amber-600/60 bg-amber-50/40 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer transition-colors space-y-2"
                          >
                            <div className="flex items-center gap-2 text-xs font-black text-stone-900 dark:text-white">
                              <FileSpreadsheet size={16} className="text-amber-600 shrink-0" />
                              <span>
                                {contractType === 'UNIT_PRICE'
                                  ? 'ورود هوشمند فایل اکسل برآورد (با پیش‌نمایش)'
                                  : 'بارگذاری فایل اکسل برآورد'}
                              </span>
                            </div>
                            <p className="text-[11px] text-stone-500 dark:text-slate-400 leading-relaxed">
                              {contractType === 'UNIT_PRICE'
                                ? 'تشخیص خودکار ستون‌های فارسی، تکمیل خودکار از فهرست‌بها، کنترل ردیف تکراری و پیش‌نمایش قبل از ثبت.'
                                : 'فایل اکسل را اینجا بکشید و رها کنید یا کلیک نمایید (نگاشت هوشمند ستون‌ها).'}
                            </p>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (contractType === 'UNIT_PRICE') {
                                  downloadEstimateExcelTemplate();
                                } else {
                                  handleDownloadEstimateTemplate();
                                }
                              }}
                              className="text-[11px] font-black text-amber-700 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Download size={12} />
                              <span>دریافت نمونه اکسل استاندارد</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={handleAddEstimateRow}
                            className="p-4 rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/60 dark:bg-slate-800/40 hover:bg-stone-100/80 dark:hover:bg-slate-800 text-right cursor-pointer transition-colors space-y-2"
                          >
                            <div className="flex items-center gap-2 text-xs font-black text-stone-900 dark:text-white">
                              <Plus size={16} className="text-stone-700 dark:text-slate-300 shrink-0" />
                              <span>ثبت دستی اولین ردیف</span>
                            </div>
                            <p className="text-[11px] text-stone-500 dark:text-slate-400 leading-relaxed">
                              ردیف‌های برآورد را مستقیماً در جدول وارد و ویرایش کنید.
                            </p>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : filteredCount === 0 ? (
                    <div className="p-10 text-center space-y-2.5">
                      <p className="text-xs font-bold text-stone-600 dark:text-slate-300">
                        ردیفی مطابق با جستجو یا فیلتر انتخاب‌شده پیدا نشد.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setStep2SearchQuery('');
                          setStep2TypeFilter('ALL');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 text-stone-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                      >
                        پاک کردن فیلترها
                      </button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto max-h-[460px]">
                      {contractType === 'UNIT_PRICE' && (
                        <table className="w-full text-right text-xs">
                          <thead className="bg-stone-50 dark:bg-slate-800/90 text-stone-600 dark:text-slate-300 font-black sticky top-0 z-10 border-b border-stone-200 dark:border-slate-700">
                            <tr>
                              <th className="p-2.5">رشته</th>
                              <th className="p-2.5">کد ردیف</th>
                              <th className="p-2.5 min-w-[220px]">شرح آیتم</th>
                              <th className="p-2.5">نوع ردیف</th>
                              <th className="p-2.5">واحد</th>
                              <th className="p-2.5">مقدار</th>
                              <th className="p-2.5">بهای واحد</th>
                              <th className="p-2.5">مبلغ کل (با ضرایب)</th>
                              <th className="p-2.5 w-10"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {filteredUnitPriceRows.map((row) => {
                              const chMult = getRowChapterMultiplier(row);
                              const detectedChapter = extractChapterCodeFromRowCode(row.rowCode);
                              const totalRow = getUnitPriceRowTotal(row);
                              return (
                                <tr key={row.id} className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40">
                                  <td className="p-2">
                                    <input
                                      type="text"
                                      value={row.discipline}
                                      placeholder="ابنیه"
                                      onChange={(e) =>
                                        setUnitPriceRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, discipline: e.target.value } : r))
                                        )
                                      }
                                      className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                    />
                                  </td>
                                  <td className="p-2">
                                    <div className="space-y-0.5">
                                      <input
                                        type="text"
                                        value={row.rowCode}
                                        placeholder="010101"
                                        onChange={(e) => handleUnitPriceRowCodeChange(row.id, e.target.value)}
                                        className="w-28 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left tabular-nums"
                                      />
                                      {detectedChapter && (
                                        <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400">
                                          فصل {detectedChapter}
                                          {chMult !== 1 ? ` · ×${chMult}` : ''}
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                  <td className="p-2">
                                    <input
                                      type="text"
                                      value={row.description}
                                      placeholder="شرح آیتم فهرست‌بها..."
                                      onChange={(e) =>
                                        setUnitPriceRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, description: e.target.value } : r))
                                        )
                                      }
                                      className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                    />
                                  </td>
                                  <td className="p-2">
                                    <select
                                      value={row.itemType || 'NORMAL'}
                                      onChange={(e) =>
                                        setUnitPriceRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, itemType: e.target.value as any } : r))
                                        )
                                      }
                                      className="px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-[11px] font-bold"
                                    >
                                      <option value="NORMAL">پایه</option>
                                      <option value="STARRED">ستاره‌دار (*)</option>
                                      <option value="INVOICE">فاکتوری</option>
                                    </select>
                                  </td>
                                  <td className="p-2">
                                    <input
                                      type="text"
                                      value={row.unit}
                                      placeholder="مترمکعب"
                                      onChange={(e) =>
                                        setUnitPriceRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, unit: e.target.value } : r))
                                        )
                                      }
                                      className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                    />
                                  </td>
                                  <td className="p-2">
                                    <input
                                      type="number"
                                      value={row.quantity || ''}
                                      placeholder="0"
                                      onChange={(e) =>
                                        setUnitPriceRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, quantity: Number(e.target.value) } : r))
                                        )
                                      }
                                      className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold tabular-nums"
                                    />
                                  </td>
                                  <td className="p-2">
                                    <input
                                      type="text"
                                      value={formatThreeByThree(row.unitPrice)}
                                      placeholder="0"
                                      onChange={(e) => {
                                        const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                                        setUnitPriceRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, unitPrice: clean ? Number(clean) : 0 } : r))
                                        );
                                      }}
                                      className="w-32 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left tabular-nums"
                                    />
                                  </td>
                                  <td className="p-2 font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                                    <div>{formatThreeByThree(totalRow) || '0'}</div>
                                    {row.itemType === 'STARRED' && (
                                      <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                        {row.independentCoefficient && row.independentCoefficient !== 1
                                          ? `نرخ ستاره‌دار (×${row.independentCoefficient})`
                                          : 'توافقی (بدون ضریب پیمان)'}
                                      </div>
                                    )}
                                    {row.itemType === 'INVOICE' && (
                                      <div className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">بدون ضریب</div>
                                    )}
                                  </td>
                                  <td className="p-2">
                                    <button
                                      type="button"
                                      onClick={() => setUnitPriceRows((prev) => prev.filter((r) => r.id !== row.id))}
                                      className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                                      title="حذف ردیف"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}

                      {contractType === 'CBS' && (
                        <table className="w-full text-right text-xs">
                          <thead className="bg-stone-50 dark:bg-slate-800/90 text-stone-600 dark:text-slate-300 font-black sticky top-0 z-10 border-b border-stone-200 dark:border-slate-700">
                            <tr>
                              <th className="p-2.5">کد WBS</th>
                              <th className="p-2.5">کد CBS</th>
                              <th className="p-2.5 min-w-[220px]">عنوان بسته کاری</th>
                              <th className="p-2.5">نوع هزینه</th>
                              <th className="p-2.5">واحد</th>
                              <th className="p-2.5">مقدار</th>
                              <th className="p-2.5">بهای واحد</th>
                              <th className="p-2.5">بودجه مصوب ({currencyLabel})</th>
                              <th className="p-2.5">وزن</th>
                              <th className="p-2.5 w-20 text-center">عملیات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {filteredCbsEntries.map(({ row, origIdx }) => {
                              const hierarchyInfo = cbsHierarchyRollup.hierarchy[origIdx];
                              const isSummaryRow = Boolean(
                                hierarchyInfo && !hierarchyInfo.isLeaf && hierarchyInfo.childIndices.length > 0
                              );
                              const isCollapsed = Boolean(collapsedCbsRowIds[row.id]);
                              const effectiveAmount =
                                cbsHierarchyRollup.effectiveAmounts[origIdx] ?? (Number(row.approvedBudget) || 0);
                              const autoWeight =
                                estimateSummary.finalTotal > 0
                                  ? ((effectiveAmount / estimateSummary.finalTotal) * 100).toFixed(2)
                                  : '0.00';
                              const cbsDepth = Math.min(
                                4,
                                Math.max(
                                  0,
                                  hierarchyInfo?.level
                                    ? hierarchyInfo.level - 1
                                    : String(row.cbsCode || '').split('.').filter(Boolean).length - 1
                                )
                              );
                              return (
                                <tr
                                  key={row.id}
                                  className={`hover:bg-stone-50/80 dark:hover:bg-slate-800/40 ${
                                    isSummaryRow ? 'bg-amber-50/40 dark:bg-amber-950/15 font-black' : ''
                                  }`}
                                >
                                  <td className="p-2">
                                    <input
                                      type="text"
                                      value={row.wbsCode}
                                      placeholder="WBS-1.1"
                                      onChange={(e) =>
                                        setCbsRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, wbsCode: e.target.value } : r))
                                        )
                                      }
                                      className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                    />
                                  </td>
                                  <td className="p-2">
                                    <div className="space-y-0.5">
                                      <input
                                        type="text"
                                        value={row.cbsCode}
                                        placeholder="01.01"
                                        onChange={(e) =>
                                          setCbsRows((prev) =>
                                            prev.map((r) => (r.id === row.id ? { ...r, cbsCode: e.target.value } : r))
                                          )
                                        }
                                        className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left font-mono tabular-nums"
                                      />
                                      {isSummaryRow && (
                                        <div className="text-[10px] font-bold text-amber-700 dark:text-amber-400">
                                          سرفصل ({hierarchyInfo.childIndices.length} زیرمجموعه)
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                  <td className="p-2">
                                    <div
                                      className="flex items-center gap-1.5"
                                      style={{ paddingRight: `${cbsDepth * 16}px` }}
                                    >
                                      {isSummaryRow ? (
                                        <button
                                          type="button"
                                          onClick={() => toggleCbsRowCollapse(row.id)}
                                          className="p-0.5 rounded-md text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/40 shrink-0 cursor-pointer transition-colors"
                                          title={isCollapsed ? 'باز کردن زیرمجموعه‌ها' : 'بستن زیرمجموعه‌ها'}
                                          aria-label={isCollapsed ? 'باز کردن زیرمجموعه‌ها' : 'بستن زیرمجموعه‌ها'}
                                        >
                                          {isCollapsed ? <ChevronLeft size={14} /> : <ChevronDown size={14} />}
                                        </button>
                                      ) : cbsDepth > 0 ? (
                                        <span className="text-stone-300 dark:text-slate-600 select-none shrink-0 font-mono">
                                          └
                                        </span>
                                      ) : null}
                                      <input
                                        type="text"
                                        value={row.workPackageTitle}
                                        placeholder={isSummaryRow ? 'عنوان سرفصل CBS...' : 'عنوان بسته کاری...'}
                                        onChange={(e) =>
                                          setCbsRows((prev) =>
                                            prev.map((r) =>
                                              r.id === row.id ? { ...r, workPackageTitle: e.target.value } : r
                                            )
                                          )
                                        }
                                        className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                      />
                                    </div>
                                  </td>
                                  <td className="p-2">
                                    <select
                                      value={row.costType}
                                      onChange={(e) =>
                                        setCbsRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, costType: e.target.value as any } : r))
                                        )
                                      }
                                      className="px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                    >
                                      <option value="">انتخاب فاز / نوع...</option>
                                      <optgroup label="فازهای استاندارد EPC / CBS (نشریه ۵۴۹۰)">
                                        <option value="مهندسی (E)">مهندسی (E)</option>
                                        <option value="تدارکات و تجهیزات (P)">تدارکات و تجهیزات (P)</option>
                                        <option value="اجرا و نصب (C)">اجرا و نصب (C)</option>
                                        <option value="راه‌اندازی و تحویل (C&C)">راه‌اندازی و تحویل (C&C)</option>
                                        <option value="حمل، بیمه و بازرسی">حمل، بیمه و بازرسی</option>
                                        <option value="مدیریت طرح و بالاسری">مدیریت طرح و بالاسری</option>
                                      </optgroup>
                                      <optgroup label="دسته‌بندی منابع (کلاسیک)">
                                        <option value="مواد و مصالح">مواد و مصالح</option>
                                        <option value="نیروی انسانی">نیروی انسانی</option>
                                        <option value="ماشین‌آلات و تجهیزات">ماشین‌آلات و تجهیزات</option>
                                        <option value="پیمانکاری جزء">پیمانکاری جزء</option>
                                      </optgroup>
                                    </select>
                                  </td>
                                  <td className="p-2">
                                    <input
                                      type="text"
                                      value={row.unit || ''}
                                      placeholder="بسته"
                                      disabled={isSummaryRow}
                                      onChange={(e) =>
                                        setCbsRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, unit: e.target.value } : r))
                                        )
                                      }
                                      className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold disabled:opacity-50"
                                    />
                                  </td>
                                  <td className="p-2">
                                    <input
                                      type="number"
                                      min="0"
                                      step="any"
                                      value={isSummaryRow ? '' : row.quantity ?? ''}
                                      placeholder={isSummaryRow ? '—' : '1'}
                                      disabled={isSummaryRow}
                                      onChange={(e) => {
                                        const qty = e.target.value === '' ? 0 : Number(e.target.value);
                                        setCbsRows((prev) =>
                                          prev.map((r) => {
                                            if (r.id !== row.id) return r;
                                            const uPrice = Number(r.unitPrice || 0);
                                            const nextBudget = uPrice > 0 && qty > 0 ? Math.round(qty * uPrice) : r.approvedBudget;
                                            return { ...r, quantity: qty, approvedBudget: nextBudget };
                                          })
                                        );
                                      }}
                                      className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left tabular-nums disabled:opacity-50"
                                    />
                                  </td>
                                  <td className="p-2">
                                    <input
                                      type="text"
                                      value={isSummaryRow ? '' : formatThreeByThree(row.unitPrice)}
                                      placeholder={isSummaryRow ? 'خودکار' : '0'}
                                      disabled={isSummaryRow}
                                      onChange={(e) => {
                                        const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                                        const uPrice = clean ? Number(clean) : 0;
                                        setCbsRows((prev) =>
                                          prev.map((r) => {
                                            if (r.id !== row.id) return r;
                                            const qty = Number(r.quantity || 1) || 1;
                                            return {
                                              ...r,
                                              unitPrice: uPrice,
                                              approvedBudget: uPrice > 0 ? Math.round(qty * uPrice) : r.approvedBudget,
                                            };
                                          })
                                        );
                                      }}
                                      className="w-28 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left tabular-nums disabled:opacity-50"
                                    />
                                  </td>
                                  <td className="p-2">
                                    {isSummaryRow ? (
                                      <div
                                        className="w-36 px-2 py-1 bg-amber-100/70 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700 rounded-lg text-xs font-black text-amber-900 dark:text-amber-300 ltr text-left tabular-nums"
                                        title="مبلغ سرفصل به‌صورت خودکار از جمع زیرمجموعه‌ها محاسبه می‌شود"
                                      >
                                        {formatThreeByThree(effectiveAmount) || '0'}
                                      </div>
                                    ) : (
                                      <input
                                        type="text"
                                        value={formatThreeByThree(row.approvedBudget)}
                                        placeholder="0"
                                        onChange={(e) => {
                                          const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                                          const budgetVal = clean ? Number(clean) : 0;
                                          setCbsRows((prev) =>
                                            prev.map((r) => {
                                              if (r.id !== row.id) return r;
                                              const qty = Number(r.quantity || 1) || 1;
                                              return {
                                                ...r,
                                                approvedBudget: budgetVal,
                                                unitPrice: qty > 0 ? Math.round(budgetVal / qty) : budgetVal,
                                              };
                                            })
                                          );
                                        }}
                                        className="w-36 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left tabular-nums"
                                      />
                                    )}
                                  </td>
                                  <td className="p-2 font-black text-stone-700 dark:text-slate-300 tabular-nums">
                                    {autoWeight}٪
                                  </td>
                                  <td className="p-2">
                                    <div className="flex items-center justify-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => handleAddCbsChildRow(row, origIdx)}
                                        className="p-1 rounded-md text-stone-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer transition-colors"
                                        title="افزودن زیرمجموعه (Child Node) با کد سلسله‌مراتبی خودکار"
                                        aria-label="افزودن زیرمجموعه"
                                      >
                                        <Plus size={14} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setCbsRows((prev) => prev.filter((r) => r.id !== row.id))}
                                        className="p-1 rounded-md text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer transition-colors"
                                        title="حذف ردیف"
                                        aria-label="حذف ردیف"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}

                      {contractType === 'LUMP_SUM' && (
                        <table className="w-full text-right text-xs">
                          <thead className="bg-stone-50 dark:bg-slate-800/90 text-stone-600 dark:text-slate-300 font-black sticky top-0 z-10 border-b border-stone-200 dark:border-slate-700">
                            <tr>
                              <th className="p-2.5">کد مرحله</th>
                              <th className="p-2.5">کد WBS</th>
                              <th className="p-2.5 min-w-[200px]">شرح مرحله کاری</th>
                              <th className="p-2.5">درصد وزنی (٪)</th>
                              <th className="p-2.5">تاریخ هدف</th>
                              <th className="p-2.5 min-w-[190px]">شرط پرداخت</th>
                              <th className="p-2.5">مبلغ مرحله ({currencyLabel})</th>
                              <th className="p-2.5 w-10"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {(() => {
                              const lsInitAmt = Number(basics.initialAmount) || 0;
                              const lsAbsorbRem =
                                lumpSumRows.length > 0 && Math.abs(estimateSummary.totalWeight - 100) <= 0.01;
                              const exactAmountById = new Map<string, number>();
                              let runningLs = 0;
                              lumpSumRows.forEach((r, idx) => {
                                const isLast = idx === lumpSumRows.length - 1;
                                const amt =
                                  isLast && lsAbsorbRem
                                    ? Math.max(0, lsInitAmt - runningLs)
                                    : Math.round((lsInitAmt * (Number(r.weightPercent) || 0)) / 100);
                                runningLs += amt;
                                exactAmountById.set(r.id, amt);
                              });
                              return filteredLumpSumRows.map((row) => {
                                const stageAmount = exactAmountById.get(row.id) ?? 0;
                                return (
                                  <tr key={row.id} className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40">
                                    <td className="p-2">
                                      <input
                                        type="text"
                                        value={row.milestoneCode}
                                        placeholder="M-01"
                                        onChange={(e) =>
                                          setLumpSumRows((prev) =>
                                            prev.map((r) => (r.id === row.id ? { ...r, milestoneCode: e.target.value } : r))
                                          )
                                        }
                                        className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold tabular-nums"
                                      />
                                    </td>
                                    <td className="p-2">
                                      <input
                                        type="text"
                                        value={row.wbsCode || ''}
                                        placeholder="01.01"
                                        onChange={(e) =>
                                          setLumpSumRows((prev) =>
                                            prev.map((r) => (r.id === row.id ? { ...r, wbsCode: e.target.value } : r))
                                          )
                                        }
                                        className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-mono font-bold ltr text-left"
                                      />
                                    </td>
                                    <td className="p-2">
                                      <input
                                        type="text"
                                        value={row.description}
                                        placeholder="شرح مرحله کاری..."
                                        onChange={(e) =>
                                          setLumpSumRows((prev) =>
                                            prev.map((r) => (r.id === row.id ? { ...r, description: e.target.value } : r))
                                          )
                                        }
                                        className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                      />
                                    </td>
                                    <td className="p-2">
                                      <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        step="0.5"
                                        value={row.weightPercent || ''}
                                        placeholder="0"
                                        onChange={(e) =>
                                          setLumpSumRows((prev) =>
                                            prev.map((r) =>
                                              r.id === row.id ? { ...r, weightPercent: Number(e.target.value) } : r
                                            )
                                          )
                                        }
                                        className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold tabular-nums"
                                      />
                                    </td>
                                    <td className="p-2">
                                      <input
                                        type="text"
                                        value={row.targetDate || ''}
                                        placeholder="1404/06/31"
                                        onChange={(e) =>
                                          setLumpSumRows((prev) =>
                                            prev.map((r) =>
                                              r.id === row.id ? { ...r, targetDate: toEnglishDigits(e.target.value) } : r
                                            )
                                          )
                                        }
                                        className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-mono font-bold ltr text-left"
                                      />
                                    </td>
                                    <td className="p-2">
                                      <input
                                        type="text"
                                        value={row.paymentCondition}
                                        placeholder="شرط پرداخت مرحله..."
                                        onChange={(e) =>
                                          setLumpSumRows((prev) =>
                                            prev.map((r) =>
                                              r.id === row.id ? { ...r, paymentCondition: e.target.value } : r
                                            )
                                          )
                                        }
                                        className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                      />
                                    </td>
                                    <td className="p-2 font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                                      {formatThreeByThree(stageAmount) || '0'}
                                    </td>
                                    <td className="p-2">
                                      <button
                                        type="button"
                                        onClick={() => setLumpSumRows((prev) => prev.filter((r) => r.id !== row.id))}
                                        className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                                        title="حذف مرحله"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              });
                            })()}
                          </tbody>
                        </table>
                      )}

                      {contractType === 'COST_PLUS' && (
                        <table className="w-full text-right text-xs">
                          <thead className="bg-stone-50 dark:bg-slate-800/90 text-stone-600 dark:text-slate-300 font-black sticky top-0 z-10 border-b border-stone-200 dark:border-slate-700">
                            <tr>
                              <th className="p-2.5">کد بخش</th>
                              <th className="p-2.5 min-w-[220px]">عنوان بخش اجرایی</th>
                              <th className="p-2.5">دسته هزینه</th>
                              <th className="p-2.5">سقف بودجه ({currencyLabel})</th>
                              <th className="p-2.5 text-center">کارمزد</th>
                              <th className="p-2.5">حق‌الزحمه</th>
                              <th className="p-2.5">جمع کل بخش</th>
                              <th className="p-2.5 w-10"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {filteredCostPlusRows.map((row) => {
                              const effFeePct = getCostPlusRowFeePct(row);
                              const feeAmount = Math.round(((Number(row.estimatedCeiling) || 0) * effFeePct) / 100);
                              const rowTotal = (Number(row.estimatedCeiling) || 0) + feeAmount;
                              return (
                                <tr key={row.id} className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40">
                                  <td className="p-2">
                                    <input
                                      type="text"
                                      value={row.sectionCode}
                                      placeholder="SEC-01"
                                      onChange={(e) =>
                                        setCostPlusRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, sectionCode: e.target.value } : r))
                                        )
                                      }
                                      className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold tabular-nums"
                                    />
                                  </td>
                                  <td className="p-2">
                                    <input
                                      type="text"
                                      value={row.sectionTitle}
                                      placeholder="عنوان بخش اجرایی..."
                                      onChange={(e) =>
                                        setCostPlusRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, sectionTitle: e.target.value } : r))
                                        )
                                      }
                                      className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                    />
                                  </td>
                                  <td className="p-2">
                                    <select
                                      value={row.costCategory || ''}
                                      onChange={(e) =>
                                        setCostPlusRows((prev) =>
                                          prev.map((r) =>
                                            r.id === row.id ? { ...r, costCategory: e.target.value as any } : r
                                          )
                                        )
                                      }
                                      className="px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                    >
                                      <option value="">انتخاب دسته...</option>
                                      <option value="مصالح و تجهیزات">مصالح و تجهیزات</option>
                                      <option value="نیروی انسانی و پیمانکاران جزء">نیروی انسانی و پیمانکاران جزء</option>
                                      <option value="ماشین‌آلات و تجهیز کارگاه">ماشین‌آلات و تجهیز کارگاه</option>
                                    </select>
                                  </td>
                                  <td className="p-2">
                                    <input
                                      type="text"
                                      value={formatThreeByThree(row.estimatedCeiling)}
                                      placeholder="0"
                                      onChange={(e) => {
                                        const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                                        setCostPlusRows((prev) =>
                                          prev.map((r) =>
                                            r.id === row.id ? { ...r, estimatedCeiling: clean ? Number(clean) : 0 } : r
                                          )
                                        );
                                      }}
                                      className="w-36 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left tabular-nums"
                                    />
                                  </td>
                                  <td className="p-2 text-center">
                                    <label
                                      className="inline-flex items-center gap-1 cursor-pointer"
                                      title="هزینه‌های مستقیم کارفرما یا بدون کارمزد مدیریت"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={Boolean(row.isFeeExempt)}
                                        onChange={(e) =>
                                          setCostPlusRows((prev) =>
                                            prev.map((r) =>
                                              r.id === row.id ? { ...r, isFeeExempt: e.target.checked } : r
                                            )
                                          )
                                        }
                                        className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                                      />
                                      <span className="text-[10px] font-bold text-stone-500">
                                        {row.isFeeExempt ? 'معاف' : 'مشمول'}
                                      </span>
                                    </label>
                                  </td>
                                  <td className="p-2 font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                                    {formatThreeByThree(feeAmount) || '0'}{' '}
                                    <span className="text-[10px] text-stone-400">({effFeePct}٪)</span>
                                  </td>
                                  <td className="p-2 font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                                    {formatThreeByThree(rowTotal) || '0'}
                                  </td>
                                  <td className="p-2">
                                    <button
                                      type="button"
                                      onClick={() => setCostPlusRows((prev) => prev.filter((r) => r.id !== row.id))}
                                      className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                                      title="حذف بخش"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {/* Quiet Table Footer Note (CBS Tree Coding Hint, Lump-Sum Auto-Balance, or Cost-Plus GMP Summary) */}
                  {estimateSummary.rowCount > 0 && (contractType === 'CBS' || contractType === 'LUMP_SUM' || contractType === 'COST_PLUS') && (
                    <div className="px-4 py-2.5 border-t border-stone-100 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-slate-400">
                      {contractType === 'CBS' && (
                        <span>
                          راهنمای ساختار درختی: از کد نقطه‌ای مانند <span className="font-mono text-stone-700 dark:text-slate-300">01</span> و{' '}
                          <span className="font-mono text-stone-700 dark:text-slate-300">01.01</span> استفاده کنید تا سرفصل‌ها خودکار جمع‌بندی شوند.
                        </span>
                      )}
                      {contractType === 'LUMP_SUM' && (
                        <>
                          <span>مجموع درصد وزنی مراحل باید دقیقاً برابر ۱۰۰.۰۰٪ باشد (مابه التفاوت گردکردن روی آخرین مرحله تراز می‌شود).</span>
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`font-black tabular-nums ${
                                Math.abs(estimateSummary.totalWeight - 100) <= 0.01
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              مجموع فعلی: {estimateSummary.totalWeight}٪
                            </span>
                            {Math.abs(estimateSummary.totalWeight - 100) > 0.01 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const sum = lumpSumRows.reduce((s, r) => s + Math.max(0, Number(r.weightPercent) || 0), 0);
                                  let running = 0;
                                  setLumpSumRows((prev) =>
                                    prev.map((r, i) => {
                                      if (i === prev.length - 1) {
                                        return { ...r, weightPercent: Number(Math.max(0, 100 - running).toFixed(2)) };
                                      }
                                      const w =
                                        sum > 0
                                          ? Number(((Math.max(0, Number(r.weightPercent) || 0) / sum) * 100).toFixed(2))
                                          : Number((100 / prev.length).toFixed(2));
                                      running += w;
                                      return { ...r, weightPercent: w };
                                    })
                                  );
                                }}
                                className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-stone-950 text-[11px] font-black cursor-pointer transition-colors"
                              >
                                تراز خودکار به ۱۰۰٪
                              </button>
                            )}
                          </div>
                        </>
                      )}
                      {contractType === 'COST_PLUS' && (
                        <>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                            <span>
                              جمع هزینه مستقیم: <strong className="text-stone-800 dark:text-slate-200">{formatThreeByThree(estimateSummary.baseSum) || '0'}</strong>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              کل حق‌الزحمه{costPlusFixedMonthlyFeeTotal > 0 ? ` (شامل ${costPlusContractMonths} ماه ثابت)` : ''}:{' '}
                              <strong className="text-amber-700 dark:text-amber-400">{formatThreeByThree(costPlusFeeTotal) || '0'}</strong>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              جمع کل با کارمزد: <strong className="text-emerald-700 dark:text-emerald-400">{formatThreeByThree(estimateSummary.finalTotal) || '0'} {currencyLabel}</strong>
                            </span>
                          </div>
                          {costPlusGmpCeiling > 0 && (
                            <span
                              className={`font-black tabular-nums ${
                                costPlusOverGmp
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {costPlusOverGmp
                                ? `مازاد بر GMP: +${formatThreeByThree(estimateSummary.finalTotal - costPlusGmpCeiling)} ${currencyLabel}`
                                : `حاشیه امن تا GMP: ${formatThreeByThree(costPlusGmpCeiling - estimateSummary.finalTotal)} ${currencyLabel}`}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ========================================================= */}
          {/* STEP 3: BASELINE SCHEDULE IMPORT & CALENDAR CONFIG        */}
          {/* ========================================================= */}
          {currentStep === 3 && (
            <div className="space-y-5 animate-fadeIn">
              {/* Visual Calendar Configuration */}
              <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200 dark:border-slate-800 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-black text-stone-900 dark:text-white flex items-center gap-2">
                    <Calendar size={17} className="text-amber-500" />
                    <span>تنظیمات تقویم کاری پروژه (بدون نیاز به اکسل)</span>
                  </h3>
                  <p className="text-xs text-stone-500 mt-0.5">
                    روزهای کاری هفته و ساعات کارکرد روزانه کارگاه را مشخص نمایید.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {WEEK_DAYS.map((day) => {
                      const active = workingDays.includes(day.id);
                      return (
                        <button
                          key={day.id}
                          type="button"
                          onClick={() =>
                            setWorkingDays((prev) =>
                              prev.includes(day.id) ? prev.filter((d) => d !== day.id) : [...prev, day.id]
                            )
                          }
                          className={`px-3 py-1.5 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                            active
                              ? 'bg-amber-500 text-stone-950 border-amber-500 shadow-2xs'
                              : 'bg-stone-50 dark:bg-slate-800 text-stone-500 border-stone-200 dark:border-slate-700'
                          }`}
                        >
                          {day.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2 border-r border-stone-200 dark:border-slate-700 pr-3">
                    <span className="text-xs font-bold text-stone-600 dark:text-slate-300">ساعت کاری روزانه:</span>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={dailyWorkHours}
                      placeholder="8"
                      onChange={(e) => setDailyWorkHours(e.target.value === '' ? ('' as any) : Number(e.target.value))}
                      className="w-16 px-2.5 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-black text-center"
                    />
                    <span className="text-xs font-bold text-stone-500">ساعت</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setUseIranianHolidays((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black border transition-colors cursor-pointer ${
                      useIranianHolidays
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                        : 'bg-stone-50 dark:bg-slate-800 text-stone-500 border-stone-200 dark:border-slate-700'
                    }`}
                  >
                    {useIranianHolidays ? 'تعطیلات رسمی شمسی: فعال' : 'تعطیلات رسمی شمسی: غیرفعال'}
                  </button>
                </div>
              </div>

              {/* Single-Sheet Schedule Upload + MSP/Primavera + Live CPM F9 */}
              <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-3.5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <h4 className="text-xs font-black text-stone-900 dark:text-white flex items-center gap-2">
                      <Activity size={15} className="text-amber-500" />
                      <span>کمک‌یار زمان‌بندی و موتور CPM</span>
                    </h4>
                    <p className="text-[11px] text-stone-500">
                      محاسبات بر مبنای روزهای کاری تقویم بالا انجام می‌شود. می‌توانید فایل MS Project، Primavera یا اکسل وارد کرده، شبکه را تحلیل و خروجی استاندارد دریافت کنید.
                    </p>
                  </div>
                </div>

                {/* 3 Grouped Action Bars with Short, Clear Persian Labels */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5 pt-1">
                  {/* Group 1: CPM Engine & Weighting */}
                  <div className="xl:col-span-5 bg-stone-50/80 dark:bg-slate-800/40 border border-stone-200/80 dark:border-slate-700/70 rounded-xl p-2 space-y-1.5">
                    <div className="text-[10px] font-black text-stone-500 dark:text-slate-400 px-1">
                      موتور CPM و وزن‌دهی
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleRunLiveCpm(true)}
                        disabled={scheduleRows.length === 0 || scheduleCycles.hasCycle}
                        className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-45 text-white rounded-lg text-[11px] font-black flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors"
                        title="اجرای محاسبه Forward/Backward Pass و بروزرسانی تاریخ‌های شروع و پایان مبنا (مطابق F9 در MSP/P6)"
                      >
                        <Play size={13} />
                        <span>زمان‌بندی (F9)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRunLiveCpm(false)}
                        disabled={scheduleRows.length === 0 || scheduleCycles.hasCycle}
                        className="px-2.5 py-1.5 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 disabled:opacity-45 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-lg text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition-colors"
                        title="محاسبه شناوری کل (TF) و مسیر بحرانی بدون تغییر تاریخ‌های ثبت‌شده"
                      >
                        <Activity size={13} />
                        <span>تحلیل شناوری</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleGenerateScheduleFromEstimate}
                        className="px-2.5 py-1.5 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-lg text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition-colors"
                        title="ساخت هوشمند ساختار فعالیت‌های زمان‌بندی بر اساس برآورد مالی گام ۲"
                      >
                        <Wand2 size={13} />
                        <span>تولید از برآورد</span>
                      </button>

                      <div className="flex items-center bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-stone-200 dark:border-slate-700">
                        <select
                          value={weightCalcMode}
                          onChange={(e) => setWeightCalcMode(e.target.value as any)}
                          className="px-1.5 py-1 bg-transparent text-[11px] font-bold text-stone-700 dark:text-slate-200 outline-none"
                          title="مبنای محاسبه وزن فعالیت‌ها"
                        >
                          <option value="BUDGET">بودجه</option>
                          <option value="MAN_HOURS">نفر-ساعت</option>
                          <option value="DURATION">مدت</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleAutoCalculateScheduleWeights(weightCalcMode)}
                          disabled={scheduleRows.length === 0}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white rounded-md text-[11px] font-black flex items-center gap-1 cursor-pointer transition-colors"
                          title="محاسبه و نرمال‌سازی مجموع وزن فعالیت‌های برگ به دقیقاً ۱۰۰٪"
                        >
                          <Calculator size={12} />
                          <span>وزن‌دهی ۱۰۰٪</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Group 2: Smart Structure Tools */}
                  <div className="xl:col-span-3 bg-stone-50/80 dark:bg-slate-800/40 border border-stone-200/80 dark:border-slate-700/70 rounded-xl p-2 space-y-1.5">
                    <div className="text-[10px] font-black text-stone-500 dark:text-slate-400 px-1">
                      ابزارهای شبکه و ویرایش
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleAutoLinkScheduleToEstimate}
                        disabled={scheduleRows.length === 0}
                        className="px-2.5 py-1.5 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 disabled:opacity-45 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 rounded-lg text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition-colors"
                        title="اتصال خودکار فعالیت‌های فاقد کد به آیتم‌های برآورد گام ۲ بر اساس WBS و شباهت عنوان"
                      >
                        <GitMerge size={13} />
                        <span>اتصال خودکار</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleRollupSummaryDates}
                        disabled={scheduleRows.length === 0}
                        className="px-2.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-stone-100 disabled:opacity-45 text-stone-700 dark:text-slate-200 border border-stone-200 dark:border-slate-700 rounded-lg text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition-colors"
                        title="تجمیع تاریخ شروع/پایان، وزن و نفر-ساعت سرفصل‌های WBS از روی فعالیت‌های زیرمجموعه"
                      >
                        <Layers size={13} />
                        <span>تجمیع سرفصل‌ها</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleUndoSchedule}
                        disabled={scheduleUndoStack.length === 0}
                        className="px-2.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-amber-50 disabled:opacity-40 text-stone-700 dark:text-slate-200 border border-stone-200 dark:border-slate-700 rounded-lg text-[11px] font-black flex items-center gap-1 cursor-pointer transition-colors"
                        title="بازگردانی آخرین عملیات گروهی زمان‌بندی"
                      >
                        <Undo2 size={13} />
                        <span>بازگشت</span>
                        {scheduleUndoStack.length > 0 && (
                          <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px]">
                            {scheduleUndoStack.length}
                          </span>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Group 3: Import & Export */}
                  <div className="xl:col-span-4 bg-stone-50/80 dark:bg-slate-800/40 border border-stone-200/80 dark:border-slate-700/70 rounded-xl p-2 space-y-1.5">
                    <div className="text-[10px] font-black text-stone-500 dark:text-slate-400 px-1">
                      ورود و خروجی فایل
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <label
                        className="px-2.5 py-1.5 bg-stone-900 dark:bg-slate-700 hover:bg-stone-800 text-amber-400 rounded-lg text-[11px] font-black flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors"
                        title="ورود مستقیم برنامه زمان‌بندی از فایل MS Project (.xml) یا Primavera P6 (.xer)"
                      >
                        <FileCode2 size={13} />
                        <span>ورود MSP/P6</span>
                        <input
                          ref={mspScheduleFileInputRef}
                          type="file"
                          accept=".xml,.xer"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleImportMspOrPrimaveraFile(f);
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>

                      <label
                        className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-lg text-[11px] font-black flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors"
                        title="بارگذاری جدول زمان‌بندی از فایل اکسل (.xlsx / .csv)"
                      >
                        <Upload size={13} />
                        <span>ورود اکسل</span>
                        <input
                          ref={scheduleFileInputRef}
                          type="file"
                          accept=".xlsx,.xls,.csv"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleExcelUpload(f, 'SCHEDULE');
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={handleDownloadScheduleTemplate}
                        className="px-2.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-stone-100 text-stone-700 dark:text-slate-200 border border-stone-200 dark:border-slate-700 rounded-lg text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition-colors"
                        title="دانلود نمونه اکسل استاندارد ۲ شیته متناسب با نوع قرارداد فعلی"
                      >
                        <Download size={13} className="text-amber-600" />
                        <span>نمونه اکسل</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleExportScheduleMspXml}
                        disabled={scheduleRows.length === 0}
                        className="px-2.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-stone-100 disabled:opacity-45 text-stone-800 dark:text-slate-200 border border-stone-300 dark:border-slate-600 rounded-lg text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition-colors"
                        title="خروجی استاندارد MS Project XML (.xml) قابل باز کردن در MSP و Primavera P6"
                      >
                        <FileCode2 size={13} className="text-stone-600 dark:text-amber-400" />
                        <span>خروجی MSP</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleExportScheduleCpmExcel}
                        disabled={scheduleRows.length === 0}
                        className="px-2.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 disabled:opacity-45 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-lg text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition-colors"
                        title="خروجی اکسل کامل برنامه زمان‌بندی به همراه تاریخ‌های زودترین/دیرترین، شناوری (TF) و مسیر بحرانی"
                      >
                        <FileSpreadsheet size={13} />
                        <span>خروجی اکسل</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Inline Overwrite Confirmation for Generate from Step 2 */}
                {pendingConfirmGenerate && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-xs font-bold text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle size={16} className="shrink-0 text-amber-600" />
                      <span>
                        در جدول فعلی {scheduleRows.length} فعالیت ثبت شده است. آیا با ساختار تولیدشده از گام ۲ جایگزین شود؟ (امکان بازگشت با دکمه «بازگشت» وجود دارد)
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={executeGenerateScheduleFromEstimate}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black cursor-pointer"
                      >
                        بله، جایگزین شود
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingConfirmGenerate(false)}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-amber-300 dark:border-slate-700 text-stone-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                      >
                        انصراف
                      </button>
                    </div>
                  </div>
                )}

                {mspImportFeedback && (
                  <div
                    className={`px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between gap-2 ${
                      mspImportFeedback.type === 'success'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                    }`}
                  >
                    <span>{mspImportFeedback.message}</span>
                    <button
                      type="button"
                      onClick={() => setMspImportFeedback(null)}
                      className="p-1 hover:opacity-70 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}

                {scheduleCycles.hasCycle && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs font-bold text-rose-800 dark:text-rose-300 flex items-center gap-2">
                    <AlertCircle size={16} className="shrink-0" />
                    <span>
                      خطای حلقه منطقی در پیش‌نیازها (Circular Dependency): {scheduleCycles.cyclePaths.slice(0, 3).join(' | ')} — لطفاً پیش‌نیاز ردیف‌های قرمز را اصلاح کنید.
                    </span>
                  </div>
                )}
              </div>

              {/* DCMA-14 Schedule Health KPI Strip */}
              {scheduleRows.length > 0 && (
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
                  <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-stone-200 dark:border-slate-800">
                    <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400">پایان شبکه CPM</div>
                    <div className="mt-1 flex items-center justify-between gap-1">
                      <span className="text-xs font-black text-stone-900 dark:text-white ltr font-mono">
                        {scheduleHealth.projectedEndDate || '—'}
                      </span>
                      {scheduleHealth.varianceDaysFromContract !== null && (
                        <span
                          className={`text-[10px] font-black px-1.5 py-0.5 rounded-md ${
                            scheduleHealth.varianceDaysFromContract > 0
                              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                              : scheduleHealth.varianceDaysFromContract < 0
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-stone-100 text-stone-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {scheduleHealth.varianceDaysFromContract > 0
                            ? `+${scheduleHealth.varianceDaysFromContract} روز تاخیر`
                            : scheduleHealth.varianceDaysFromContract < 0
                            ? `${Math.abs(scheduleHealth.varianceDaysFromContract)} روز جلوتر`
                            : 'تراز با قرارداد'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-stone-200 dark:border-slate-800">
                    <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400">منطق شبکه (Open Ends)</div>
                    <div className="mt-1 flex items-baseline justify-between gap-1">
                      <span
                        className={`text-xs font-black ${
                          scheduleHealth.openEndsCount === 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {scheduleHealth.openEndsCount === 0 ? 'سالم (۰ باز)' : `${scheduleHealth.openEndsCount} فعالیت باز`}
                      </span>
                      <span className="text-[10px] text-stone-400">
                        {scheduleHealth.missingPredCount} پ‌ن • {scheduleHealth.missingSuccCount} پس‌ن
                      </span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-stone-200 dark:border-slate-800">
                    <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400">قیدهای زمانی</div>
                    <div className="mt-1 flex items-baseline justify-between gap-1">
                      <span
                        className={`text-xs font-black ${
                          scheduleHealth.hardConstraintsCount > 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {scheduleHealth.hardConstraintsCount} قید سخت
                      </span>
                      <span className="text-[10px] text-stone-400">{scheduleHealth.softConstraintsCount} قید نرم</span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-stone-200 dark:border-slate-800">
                    <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400">اتصال به برآورد مالی</div>
                    <div className="mt-1 flex items-baseline justify-between gap-1">
                      <span
                        className={`text-xs font-black ${
                          scheduleHealth.linkedPercent >= 80
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : scheduleHealth.linkedPercent >= 40
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {scheduleHealth.linkedPercent}٪ متصل
                      </span>
                      <span className="text-[10px] text-stone-400">
                        {scheduleHealth.linkedLeafCount}/{scheduleHealth.leafCount} برگ
                      </span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-stone-200 dark:border-slate-800 col-span-2 md:col-span-1">
                    <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400">مجموع نفر-ساعت و بحرانی</div>
                    <div className="mt-1 flex items-baseline justify-between gap-1">
                      <span className="text-xs font-black text-stone-900 dark:text-white">
                        {formatThreeByThree(scheduleHealth.totalManHours) || '0'} ساعت
                      </span>
                      <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                        {scheduleHealth.criticalPercent}٪ بحرانی
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Schedule Table */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 overflow-hidden">
                <div className="p-4 border-b border-stone-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-xs font-black text-stone-800 dark:text-white">
                      فعالیت‌های برنامه زمان‌بندی مبنا ({scheduleRows.length} ردیف)
                    </span>
                    <span
                      className={`text-xs font-black px-2.5 py-0.5 rounded-lg ${
                        Math.abs(scheduleSummary.totalWeight - 100) <= 0.05
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                      }`}
                    >
                      مجموع وزن فعالیت‌های برگ: {scheduleSummary.totalWeight}٪
                    </span>
                    {scheduleSummary.summaryCount > 0 && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {scheduleSummary.summaryCount} سرفصل WBS
                      </span>
                    )}
                    {scheduleRows.length > 0 && (
                      <span className="text-[11px] font-black px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
                        مسیر بحرانی: {scheduleSummary.criticalCount} فعالیت
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedCpmCols((prev) => !prev)}
                      className="px-3 py-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 text-stone-700 dark:text-slate-300 rounded-xl text-[11px] font-black flex items-center gap-1.5 cursor-pointer"
                    >
                      {showAdvancedCpmCols ? <EyeOff size={13} /> : <Eye size={13} />}
                      <span>{showAdvancedCpmCols ? 'بستن ستون‌های CPM' : 'ستون‌های CPM و نفر-ساعت'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setScheduleRows((prev) => [
                          ...prev,
                          {
                            id: `act_${Date.now()}`,
                            activityId: `A${(prev.length + 1) * 10 + 1000}`,
                            wbsCode: '',
                            name: '',
                            activityType: 'NORMAL',
                            durationDays: 10,
                            startDate: basics.startDate || '',
                            endDate: basics.startDate
                              ? addWorkingDaysShamsi(basics.startDate, 10, scheduleCalendarOptions)
                              : '',
                            predecessors: '',
                            weightFactor: 0,
                            linkedContractCode: '',
                            constraintType: 'ASAP',
                          },
                        ])
                      }
                      className="px-3.5 py-1.5 bg-stone-900 dark:bg-slate-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus size={14} />
                      <span>افزودن فعالیت</span>
                    </button>
                  </div>
                </div>

                {/* Datalist for quick multi-code BOQ/CBS/Milestone linking */}
                <datalist id="wiz-step2-codes">
                  {step2LinkableCodes.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </datalist>

                <div className="overflow-x-auto max-h-[340px]">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black sticky top-0 z-10">
                      <tr>
                        <th className="p-2.5">کد فعالیت</th>
                        <th className="p-2.5">کد WBS</th>
                        <th className="p-2.5 min-w-[180px]">نام فعالیت</th>
                        <th className="p-2.5">نوع</th>
                        <th className="p-2.5">مدت (روز کاری)</th>
                        <th className="p-2.5">تاریخ شروع</th>
                        <th className="p-2.5">تاریخ پایان</th>
                        <th className="p-2.5">پیش‌نیاز (FS/SS±Lag)</th>
                        {showAdvancedCpmCols && (
                          <>
                            <th className="p-2.5">نفر-ساعت</th>
                            <th className="p-2.5">قید زمانی</th>
                            <th className="p-2.5">شناوری (TF) / بحرانی</th>
                          </>
                        )}
                        <th className="p-2.5">وزن (٪)</th>
                        <th className="p-2.5">اتصال به برآورد</th>
                        <th className="p-2.5 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                      {scheduleRows.map((row, rowIdx) => {
                        const isDateInvalid =
                          row.startDate && row.endDate ? shamsiDiffDays(row.startDate, row.endDate) < 0 : false;
                        const hInfo = scheduleHierarchy[rowIdx];
                        const isSummaryRow =
                          Boolean(row.isSummary) || Boolean(hInfo && !hInfo.isLeaf && hInfo.childIndices.length > 0);
                        const isInCycle = scheduleCycles.involvedIndices.includes(rowIdx);
                        const cpmRow = liveCpmRows[rowIdx];
                        const tfVal = cpmRow?.totalFloatDays ?? row.totalFloatDays;
                        const isCrit = !isSummaryRow && Boolean(cpmRow?.isCriticalPath ?? row.isCriticalPath);

                        return (
                          <tr
                            key={row.id}
                            className={`hover:bg-stone-50/80 dark:hover:bg-slate-800/40 ${
                              isDateInvalid || isInCycle
                                ? 'bg-rose-50/70 dark:bg-rose-950/30'
                                : isSummaryRow
                                ? 'bg-slate-50/90 dark:bg-slate-800/50 font-black'
                                : ''
                            }`}
                          >
                            <td className="p-2">
                              <input
                                type="text"
                                value={row.activityId}
                                placeholder="A1010"
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, activityId: e.target.value } : r)))
                                }
                                className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left"
                              />
                            </td>
                            <td className="p-2">
                              <div className="space-y-0.5">
                                <input
                                  type="text"
                                  value={row.wbsCode}
                                  placeholder="01.01"
                                  onChange={(e) =>
                                    setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, wbsCode: e.target.value } : r)))
                                  }
                                  className="w-22 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left font-mono"
                                />
                                {isSummaryRow && (
                                  <span className="inline-block px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[9px] font-black">
                                    سرفصل WBS
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-2">
                              <div
                                className={`flex items-center gap-1 ${
                                  ['pr-0', 'pr-3', 'pr-6', 'pr-9'][Math.min(3, Math.max(0, (hInfo?.level || 1) - 1))]
                                }`}
                              >
                                {(hInfo?.level || 1) > 1 && (
                                  <span className="text-stone-400 dark:text-slate-500 text-xs select-none font-mono">
                                    └
                                  </span>
                                )}
                                <input
                                  type="text"
                                  value={row.name}
                                  placeholder="نام فعالیت اجرایی..."
                                  onChange={(e) =>
                                    setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r)))
                                  }
                                  className={`w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs ${
                                    isSummaryRow ? 'font-black text-stone-900 dark:text-white' : 'font-bold'
                                  }`}
                                />
                              </div>
                            </td>
                            <td className="p-2">
                              <select
                                value={row.activityType}
                                onChange={(e) => {
                                  const nextType = e.target.value as 'NORMAL' | 'MILESTONE';
                                  setScheduleRows((prev) =>
                                    prev.map((r) => {
                                      if (r.id !== row.id) return r;
                                      if (nextType === 'MILESTONE') {
                                        return { ...r, activityType: 'MILESTONE', durationDays: 0, endDate: r.startDate || r.endDate };
                                      }
                                      const nextDur = Math.max(1, Number(r.durationDays) || 1);
                                      const nextEnd = r.startDate
                                        ? addWorkingDaysShamsi(r.startDate, nextDur, scheduleCalendarOptions)
                                        : r.endDate;
                                      return { ...r, activityType: 'NORMAL', durationDays: nextDur, endDate: nextEnd };
                                    })
                                  );
                                }}
                                className="px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              >
                                <option value="NORMAL">عادی</option>
                                <option value="MILESTONE">مایلستون (۰ روز)</option>
                              </select>
                            </td>
                            <td className="p-2">
                              <input
                                type="number"
                                min={row.activityType === 'MILESTONE' ? 0 : 1}
                                value={row.activityType === 'MILESTONE' ? 0 : (row.durationDays || '')}
                                disabled={row.activityType === 'MILESTONE' || isSummaryRow}
                                placeholder="مدت"
                                onChange={(e) => {
                                  const newDur = Math.max(0, Number(e.target.value) || 0);
                                  setScheduleRows((prev) =>
                                    prev.map((r) => {
                                      if (r.id !== row.id) return r;
                                      const nextEnd =
                                        r.startDate && newDur > 0
                                          ? addWorkingDaysShamsi(r.startDate, newDur, scheduleCalendarOptions)
                                          : newDur === 0
                                          ? r.startDate
                                          : r.endDate;
                                      return { ...r, durationDays: newDur, endDate: nextEnd };
                                    })
                                  );
                                }}
                                className="w-16 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold disabled:opacity-50"
                              />
                            </td>
                            <td className="p-2 min-w-[126px]">
                              <ShamsiDatePicker
                                value={row.startDate}
                                placeholder="1404/01/15"
                                showClearButton={false}
                                onChange={(val) => {
                                  const newStart = toEnglishDigits(val);
                                  setScheduleRows((prev) =>
                                    prev.map((r) => {
                                      if (r.id !== row.id) return r;
                                      if (r.activityType === 'MILESTONE') {
                                        return { ...r, startDate: newStart, endDate: newStart, durationDays: 0 };
                                      }
                                      const diff = diffWorkingDaysShamsi(newStart, r.endDate, scheduleCalendarOptions);
                                      const autoDur =
                                        newStart.length >= 8 && r.endDate && r.endDate.length >= 8 && shamsiDiffDays(newStart, r.endDate) >= 0
                                          ? Math.max(1, diff)
                                          : r.durationDays;
                                      return { ...r, startDate: newStart, durationDays: autoDur };
                                    })
                                  );
                                }}
                                inputClassName="!px-2 !py-1 !pr-7 !pl-2 !bg-stone-50 dark:!bg-slate-800 !border !border-stone-200 dark:!border-slate-700 !rounded-lg !text-xs !font-bold text-center"
                              />
                            </td>
                            <td className="p-2 min-w-[126px]">
                              <ShamsiDatePicker
                                value={row.endDate}
                                placeholder="1404/02/15"
                                showClearButton={false}
                                onChange={(val) => {
                                  const newEnd = toEnglishDigits(val);
                                  setScheduleRows((prev) =>
                                    prev.map((r) => {
                                      if (r.id !== row.id) return r;
                                      if (r.activityType === 'MILESTONE') {
                                        return { ...r, startDate: newEnd, endDate: newEnd, durationDays: 0 };
                                      }
                                      const diff = diffWorkingDaysShamsi(r.startDate, newEnd, scheduleCalendarOptions);
                                      const autoDur =
                                        r.startDate && r.startDate.length >= 8 && newEnd.length >= 8 && shamsiDiffDays(r.startDate, newEnd) >= 0
                                          ? Math.max(1, diff)
                                          : r.durationDays;
                                      return { ...r, endDate: newEnd, durationDays: autoDur };
                                    })
                                  );
                                }}
                                inputClassName={`!px-2 !py-1 !pr-7 !pl-2 !border !rounded-lg !text-xs !font-bold text-center ${
                                  isDateInvalid
                                    ? '!bg-rose-100 !border-rose-500 !text-rose-800'
                                    : '!bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700'
                                }`}
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="text"
                                value={row.predecessors}
                                placeholder="A1010FS+2"
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, predecessors: e.target.value } : r)))
                                }
                                className={`w-24 px-2 py-1 border rounded-lg text-xs font-bold ltr text-left ${
                                  isInCycle
                                    ? 'bg-rose-100 border-rose-500 text-rose-800'
                                    : 'bg-stone-50 dark:bg-slate-800 border-stone-200 dark:border-slate-700'
                                }`}
                              />
                            </td>
                            {showAdvancedCpmCols && (
                              <>
                                <td className="p-2">
                                  <input
                                    type="number"
                                    min={0}
                                    step={10}
                                    value={row.manHours || ''}
                                    disabled={isSummaryRow || row.activityType === 'MILESTONE'}
                                    placeholder={isSummaryRow ? 'جمع' : '0'}
                                    onChange={(e) =>
                                      setScheduleRows((prev) =>
                                        prev.map((r) =>
                                          r.id === row.id ? { ...r, manHours: Math.max(0, Number(e.target.value) || 0) } : r
                                        )
                                      )
                                    }
                                    className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left disabled:opacity-55"
                                  />
                                </td>
                                <td className="p-2">
                                  <div className="flex flex-col gap-1">
                                    <select
                                      value={row.constraintType || 'ASAP'}
                                      disabled={isSummaryRow}
                                      onChange={(e) =>
                                        setScheduleRows((prev) =>
                                          prev.map((r) =>
                                            r.id === row.id
                                              ? {
                                                  ...r,
                                                  constraintType: e.target.value as any,
                                                  constraintDate:
                                                    e.target.value === 'ASAP'
                                                      ? ''
                                                      : r.constraintDate || r.startDate,
                                                }
                                              : r
                                          )
                                        )
                                      }
                                      className="w-20 px-1.5 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-[11px] font-bold ltr"
                                    >
                                      <option value="ASAP">ASAP</option>
                                      <option value="SNET">SNET</option>
                                      <option value="FNLT">FNLT</option>
                                      <option value="MSO">MSO</option>
                                      <option value="MFO">MFO</option>
                                    </select>
                                    {row.constraintType && row.constraintType !== 'ASAP' && (
                                      <input
                                        type="text"
                                        value={row.constraintDate || ''}
                                        placeholder="1404/03/01"
                                        onChange={(e) =>
                                          setScheduleRows((prev) =>
                                            prev.map((r) =>
                                              r.id === row.id ? { ...r, constraintDate: toEnglishDigits(e.target.value) } : r
                                            )
                                          )
                                        }
                                        className="w-20 px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded text-[10px] font-bold ltr text-center"
                                      />
                                    )}
                                  </div>
                                </td>
                                <td className="p-2">
                                  {isSummaryRow ? (
                                    <span className="text-[10px] text-slate-400 font-bold">سرفصل</span>
                                  ) : (
                                    <div className="flex flex-col items-start gap-0.5">
                                      <span
                                        className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                          isCrit
                                            ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                            : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                        }`}
                                      >
                                        {isCrit ? `بحرانی (TF: ${tfVal ?? 0})` : `TF: ${tfVal ?? 0} روز`}
                                      </span>
                                    </div>
                                  )}
                                </td>
                              </>
                            )}
                            <td className="p-2">
                              <input
                                type="number"
                                step="0.1"
                                value={isSummaryRow ? (row.weightFactor || '') : (row.weightFactor || '')}
                                disabled={isSummaryRow}
                                placeholder={isSummaryRow ? 'جمع' : 'وزن %'}
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, weightFactor: Number(e.target.value) } : r)))
                                }
                                className="w-18 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black text-emerald-700 dark:text-emerald-400 disabled:opacity-60"
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="text"
                                list="wiz-step2-codes"
                                value={row.linkedContractCode}
                                placeholder="کد (چند کد با ,)"
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, linkedContractCode: e.target.value } : r)))
                                }
                                className="w-28 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left"
                              />
                            </td>
                            <td className="p-2">
                              <button
                                type="button"
                                onClick={() => setScheduleRows((prev) => prev.filter((r) => r.id !== row.id))}
                                className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* STEP 4: EXECUTIVE SIGN-OFF, VALIDATION, S-CURVE & GANTT   */}
          {/* ========================================================= */}
          {currentStep === 4 && (() => {
            const curLabel = basics.currency || 'ریال';
            const contractTypeLabel =
              contractType === 'UNIT_PRICE'
                ? 'فهرست‌بهایی (متر و برآورد)'
                : contractType === 'CBS'
                ? 'ساختار شکست هزینه (CBS)'
                : contractType === 'LUMP_SUM'
                ? 'مقطوع / سرجمع (Lump Sum)'
                : contractType === 'COST_PLUS'
                ? 'امانی / مدیریت پیمان (Cost-Plus)'
                : 'انتخاب نشده';
            const contractCalendarDays = Math.max(0, shamsiDiffDays(basics.startDate, basics.endDate));
            const effectiveBudget = estimateSummary.finalTotal > 0 ? estimateSummary.finalTotal : Number(basics.initialAmount) || 0;

            // Compute Gantt timeline span so overdue activities visibly cross Contract Finish Line
            const ganttStartDate = basics.startDate || scheduleRows[0]?.startDate || '1404/01/01';
            const ganttContractEnd = basics.endDate || scheduleRows[scheduleRows.length - 1]?.endDate || ganttStartDate;
            const maxActEnd =
              scheduleHealth.projectedEndDate && shamsiDiffDays(ganttContractEnd, scheduleHealth.projectedEndDate) > 0
                ? scheduleHealth.projectedEndDate
                : ganttContractEnd;
            const ganttTotalSpan = Math.max(1, shamsiDiffDays(ganttStartDate, maxActEnd) || 365);
            const contractEndOffsetDays = Math.max(0, shamsiDiffDays(ganttStartDate, ganttContractEnd));
            const contractEndLinePct = Math.min(100, Math.max(5, Math.round((contractEndOffsetDays / ganttTotalSpan) * 100)));
            const ganttMidDate = addDaysToShamsiDate(ganttStartDate, Math.round(ganttTotalSpan / 2));

            const annotatedGanttRows = scheduleRows.map((act, idx) => {
              const hInfo = scheduleHierarchy[idx];
              const isSummaryRow =
                Boolean(act.isSummary) || Boolean(hInfo && !hInfo.isLeaf && hInfo.childIndices.length > 0);
              const cpmRow = liveCpmRows[idx];
              const isCrit = !isSummaryRow && Boolean(cpmRow?.isCriticalPath ?? act.isCriticalPath);
              const tfDays = cpmRow?.totalFloatDays ?? act.totalFloatDays;
              return { act, idx, hInfo, isSummaryRow, isCrit, tfDays };
            });

            const summaryGanttCount = annotatedGanttRows.filter((x) => x.isSummaryRow).length;
            const criticalGanttCount = annotatedGanttRows.filter((x) => x.isCrit).length;
            const filteredGanttRows = annotatedGanttRows.filter((x) => {
              if (ganttFilter === 'SUMMARY') return x.isSummaryRow;
              if (ganttFilter === 'CRITICAL') return x.isCrit;
              return true;
            });

            const summaryWbsRows = annotatedGanttRows.filter((x) => x.isSummaryRow);
            const nonPassedChecks = [...validationSummary.errors, ...validationSummary.warnings];

            return (
              <div className="space-y-5 animate-fadeIn">
                {/* 1. Readiness Gatekeeper Banner */}
                <div
                  className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    validationSummary.errors.length > 0
                      ? 'bg-rose-50/90 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800'
                      : validationSummary.warnings.length > 0
                      ? 'bg-amber-50/85 dark:bg-amber-950/35 border-amber-300 dark:border-amber-800'
                      : 'bg-emerald-50/85 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-800'
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-3">
                    <div
                      className={`p-2.5 rounded-xl shrink-0 ${
                        validationSummary.errors.length > 0
                          ? 'bg-rose-600 text-white'
                          : validationSummary.warnings.length > 0
                          ? 'bg-amber-500 text-stone-950'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {validationSummary.errors.length > 0 ? (
                        <AlertCircle size={20} />
                      ) : validationSummary.warnings.length > 0 ? (
                        <AlertTriangle size={20} />
                      ) : (
                        <ShieldCheck size={20} />
                      )}
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-stone-900 dark:text-white">
                        {validationSummary.errors.length > 0
                          ? `پرونده دارای ${validationSummary.errors.length} خطای بحرانی است — ثبت نهایی تا رفع خطاها قفل است`
                          : validationSummary.warnings.length > 0
                          ? `پرونده آماده ثبت است (${validationSummary.warnings.length} هشدار قابل بازبینی)`
                          : 'پرونده پیمان کاملاً استاندارد و آماده ثبت نهایی است'}
                      </h3>
                      <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] font-bold text-stone-600 dark:text-slate-300">
                        <span className="text-rose-700 dark:text-rose-300">{validationSummary.errors.length} خطای بحرانی</span>
                        <span>•</span>
                        <span className="text-amber-700 dark:text-amber-300">{validationSummary.warnings.length} هشدار</span>
                        <span>•</span>
                        <span className="text-emerald-700 dark:text-emerald-300">{validationSummary.passed.length} کنترل تاییدشده</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleExportExecutiveSummaryExcel}
                    className="px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-stone-100 dark:hover:bg-slate-800 text-stone-800 dark:text-white border border-stone-300 dark:border-slate-700 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0 shadow-2xs"
                    title="دریافت فایل اکسل ۳ شیته شامل شناسنامه پیمان، تفکیک مالی و منحنی S-Curve"
                  >
                    <FileSpreadsheet size={15} className="text-emerald-600" />
                    <span>خروجی خلاصه اکسل</span>
                  </button>
                </div>

                {/* 2. Executive Contract Snapshot (4 Key Sign-Off Cards) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                  {/* Card 1: Parties & Identity */}
                  <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black text-stone-500 dark:text-slate-400">شناسنامه پیمان</span>
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[10px] font-black">
                        {contractTypeLabel}
                      </span>
                    </div>
                    <div className="text-xs font-black text-stone-900 dark:text-white truncate" title={basics.title}>
                      {basics.title || 'بدون عنوان'}
                    </div>
                    <div className="space-y-1 text-[11px] text-stone-600 dark:text-slate-300">
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">شماره:</span>
                        <span className="font-bold ltr">{basics.number || '—'}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">کارفرما:</span>
                        <span className="font-bold truncate">{basics.employer || '—'}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">پیمانکار:</span>
                        <span className="font-bold truncate">{basics.contractor || '—'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Financial & Coefficients */}
                  <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black text-stone-500 dark:text-slate-400">مبلغ و شرایط مالی</span>
                      <DollarSign size={14} className="text-emerald-600" />
                    </div>
                    <div className="text-sm font-black text-emerald-700 dark:text-emerald-400">
                      {formatThreeByThree(effectiveBudget) || '0'}{' '}
                      <span className="text-[11px] font-bold">{curLabel}</span>
                    </div>
                    <div className="space-y-1 text-[11px] text-stone-600 dark:text-slate-300">
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">ساختار برآورد:</span>
                        <span className="font-bold">
                          {estimateSummary.rowCount} ردیف
                          {contractType === 'UNIT_PRICE' ? ` • ضریب ${totalUnitPriceCoefficient.toFixed(3)}` : ''}
                          {contractType === 'COST_PLUS'
                            ? ` • کارمزد ${
                                costPlusFeeModel === 'TIERED_BY_CATEGORY'
                                  ? 'تفکیکی'
                                  : costPlusFeeModel === 'FIXED_FEE_PLUS_PERCENT'
                                  ? `${managementFeePercent || 0}٪ + ثابت ماهانه`
                                  : `${managementFeePercent || 0}٪`
                              }`
                            : ''}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">پیش‌پرداخت / حسن‌انجام:</span>
                        <span className="font-bold">
                          {basics.advancePaymentPercent || 0}٪ / {basics.goodPerformanceRetentionPercent || 0}٪
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">بیمه / مالیات / VAT:</span>
                        <span className="font-bold">
                          {basics.insurancePercent || 0}٪ / {basics.isTaxExempt ? 'معاف' : `${basics.taxPercent || 0}٪`} / {basics.includeVat ? `${basics.vatPercent || 10}٪` : 'ندارد'}
                        </span>
                      </div>
                      {contractType === 'LUMP_SUM' && (
                        <div className="flex justify-between gap-2 pt-1 border-t border-stone-100 dark:border-slate-800">
                          <span className="text-stone-400">تغییرات / تعدیل:</span>
                          <span className="font-bold text-amber-700 dark:text-amber-400">
                            ±{lumpSumMaxVariationPct}٪ · {lumpSumAdjustmentType === 'FIXED_NO_ADJUSTMENT' ? 'مقطوع' : adjustmentBaseQuarter && adjustmentBaseYear ? `${adjustmentBaseQuarter} ${adjustmentBaseYear}` : 'مشمول تعدیل'}
                          </span>
                        </div>
                      )}
                      {contractType === 'COST_PLUS' && (
                        <div className="flex justify-between gap-2 pt-1 border-t border-stone-100 dark:border-slate-800">
                          <span className="text-stone-400">سقف GMP / کسور:</span>
                          <span className="font-bold text-amber-700 dark:text-amber-400">
                            {costPlusGmpCeiling > 0 ? formatThreeByThree(costPlusGmpCeiling) : 'بدون سقف'} · {costPlusDeductionsOnFeeOnly ? 'کسور بر کارمزد' : 'کسور بر ناخالص'}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card 3: Schedule & CPM Baseline */}
                  <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black text-stone-500 dark:text-slate-400">بازه زمانی و CPM</span>
                      <Clock size={14} className="text-amber-500" />
                    </div>
                    <div className="text-xs font-black text-stone-900 dark:text-white ltr text-right font-mono">
                      {basics.startDate || '—'}  ←  {basics.endDate || '—'}
                    </div>
                    <div className="space-y-1 text-[11px] text-stone-600 dark:text-slate-300">
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">مدت پیمان:</span>
                        <span className="font-bold">{contractCalendarDays > 0 ? `${contractCalendarDays} روز تقویمی` : '—'}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">پایان شبکه CPM:</span>
                        <span
                          className={`font-black ltr font-mono ${
                            scheduleHealth.varianceDaysFromContract && scheduleHealth.varianceDaysFromContract > 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {scheduleHealth.projectedEndDate || '—'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">مسیر بحرانی:</span>
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          {scheduleSummary.criticalCount} فعالیت ({scheduleHealth.criticalPercent}٪)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card 4: Calendar & Resources */}
                  <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black text-stone-500 dark:text-slate-400">تقویم، منابع و اتصال</span>
                      <Calendar size={14} className="text-sky-600" />
                    </div>
                    <div className="text-xs font-black text-stone-900 dark:text-white">
                      {workingDays.length > 0 ? workingDays.length : 6} روز کاری / {dailyWorkHours || 8} ساعت روزانه
                    </div>
                    <div className="space-y-1 text-[11px] text-stone-600 dark:text-slate-300">
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">ساختار فعالیت‌ها:</span>
                        <span className="font-bold">
                          {scheduleSummary.leafCount} برگ • {scheduleSummary.summaryCount} سرفصل
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">مجموع نفر-ساعت:</span>
                        <span className="font-bold">{formatThreeByThree(scheduleHealth.totalManHours) || '0'} ساعت</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-400">اتصال به برآورد:</span>
                        <span
                          className={`font-black ${
                            scheduleHealth.linkedPercent >= 80
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {scheduleHealth.linkedPercent}٪ ({scheduleHealth.linkedLeafCount}/{scheduleHealth.leafCount})
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Smart Validation Center (Errors & Warnings prominent, Passed collapsible) */}
                <div className="space-y-3">
                  {nonPassedChecks.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                      {nonPassedChecks.map((chk) => {
                        const isWarn = chk.status === 'WARN';
                        return (
                          <div
                            key={chk.id}
                            className={`p-3.5 rounded-2xl border flex flex-col justify-between gap-2.5 ${
                              isWarn
                                ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70'
                                : 'bg-rose-50/85 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800'
                            }`}
                          >
                            <div className="flex items-start gap-2.5">
                              <div
                                className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
                                  isWarn ? 'bg-amber-500 text-stone-950' : 'bg-rose-600 text-white'
                                }`}
                              >
                                {isWarn ? <AlertTriangle size={15} /> : <AlertCircle size={15} />}
                              </div>
                              <div className="min-w-0">
                                <h4 className="text-xs font-black text-stone-900 dark:text-white leading-snug">
                                  {chk.title}
                                </h4>
                                <p className="text-[11px] font-medium text-stone-600 dark:text-slate-300 mt-1 leading-relaxed">
                                  {chk.detail}
                                </p>
                              </div>
                            </div>

                            {chk.onFix && (
                              <button
                                type="button"
                                onClick={chk.onFix}
                                className={`self-end px-3 py-1.5 rounded-lg text-[11px] font-black transition-opacity hover:opacity-90 cursor-pointer ${
                                  isWarn
                                    ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-950'
                                    : 'bg-rose-600 text-white'
                                }`}
                              >
                                {chk.actionLabel || 'اصلاح'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Collapsible Passed Checks Toggle */}
                  {validationSummary.passed.length > 0 && (
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowPassedChecks((prev) => !prev)}
                        className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-black text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <CheckCircle2 size={15} className="text-emerald-600" />
                          <span>موارد تاییدشده ({validationSummary.passed.length})</span>
                        </span>
                        {showPassedChecks ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </button>

                      {showPassedChecks && (
                        <div className="p-3 pt-0 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 border-t border-stone-100 dark:border-slate-800">
                          {validationSummary.passed.map((chk) => (
                            <div
                              key={chk.id}
                              className="p-3 mt-2.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/60 flex items-start gap-2"
                            >
                              <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-0.5" />
                              <div>
                                <div className="text-[11px] font-black text-stone-900 dark:text-white">{chk.title}</div>
                                <div className="text-[10.5px] text-stone-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                                  {chk.detail}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 4. Analytical Section: Composed S-Curve + Smart Baseline CPM Gantt */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {/* Composed S-Curve & Monthly Cashflow Chart */}
                  <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-black text-stone-800 dark:text-white flex items-center gap-2">
                          <BarChart3 size={16} className="text-amber-500" />
                          <span>
                            {sCurveMode === 'PERCENT'
                              ? 'منحنی S-Curve ماهانه (دوره‌ای و تجمعی)'
                              : `جریان نقدی برنامه‌ای PV (${sCurveScale.unitLabel})`}
                          </span>
                        </h4>
                        <span className="text-[10.5px] font-bold text-stone-400">
                          بازه: {basics.startDate || '—'} الی {basics.endDate || '—'}
                        </span>
                      </div>

                      <div className="flex items-center bg-stone-100 dark:bg-slate-800 p-0.5 rounded-xl border border-stone-200 dark:border-slate-700">
                        <button
                          type="button"
                          onClick={() => setSCurveMode('PERCENT')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer transition-colors ${
                            sCurveMode === 'PERCENT'
                              ? 'bg-stone-900 text-amber-400 shadow-2xs'
                              : 'text-stone-600 dark:text-slate-300 hover:text-stone-900'
                          }`}
                        >
                          درصد پیشرفت
                        </button>
                        <button
                          type="button"
                          onClick={() => setSCurveMode('CASHFLOW')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer transition-colors ${
                            sCurveMode === 'CASHFLOW'
                              ? 'bg-stone-900 text-amber-400 shadow-2xs'
                              : 'text-stone-600 dark:text-slate-300 hover:text-stone-900'
                          }`}
                        >
                          جریان نقدی
                        </button>
                      </div>
                    </div>

                    {sCurveData.length === 0 ? (
                      <div className="h-56 flex flex-col items-center justify-center text-center text-xs text-stone-400 bg-stone-50 dark:bg-slate-800/40 rounded-xl border border-dashed border-stone-200 dark:border-slate-700">
                        <BarChart3 size={24} className="mb-2 opacity-50" />
                        <span>فعالیتی برای رسم منحنی S-Curve ثبت نشده است.</span>
                      </div>
                    ) : (
                      <div className="h-60 w-full" dir="ltr">
                        <ResponsiveContainer width="100%" height="100%">
                          <ComposedChart data={sCurveData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                            <defs>
                              <linearGradient id="wizSCurveGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.32} />
                                <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.02} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                            <YAxis
                              yAxisId="left"
                              domain={sCurveMode === 'PERCENT' ? [0, 100] : [0, 'auto']}
                              tick={{ fontSize: 10 }}
                              unit={sCurveMode === 'PERCENT' ? '%' : ''}
                            />
                            <YAxis
                              yAxisId="right"
                              orientation="right"
                              tick={{ fontSize: 10 }}
                              unit={sCurveMode === 'PERCENT' ? '%' : ''}
                            />
                            <Tooltip
                              formatter={(value: any, name: any, props: any) => {
                                if (sCurveMode === 'PERCENT') {
                                  if (name === 'تجمعی (%)') {
                                    const rawCash = props?.payload?.cumCashflowRaw;
                                    return [
                                      `${value}٪ (${formatThreeByThree(rawCash) || '0'} ${curLabel})`,
                                      'پیشرفت تجمعی',
                                    ];
                                  }
                                  return [`${value}٪`, 'پیشرفت ماهانه'];
                                }
                                if (name === `تجمعی (${sCurveScale.unitLabel})`) {
                                  return [`${value} ${sCurveScale.unitLabel} (${props?.payload?.plannedCumulative}٪)`, 'PV تجمعی'];
                                }
                                return [`${value} ${sCurveScale.unitLabel}`, 'PV ماهانه'];
                              }}
                            />
                            <Legend wrapperStyle={{ fontSize: '11px' }} />
                            <Bar
                              yAxisId="right"
                              dataKey={sCurveMode === 'PERCENT' ? 'periodPlanned' : 'periodCashflowScaled'}
                              name={sCurveMode === 'PERCENT' ? 'ماهانه (%)' : `ماهانه (${sCurveScale.unitLabel})`}
                              fill="#38bdf8"
                              fillOpacity={0.65}
                              radius={[4, 4, 0, 0]}
                              barSize={14}
                            />
                            <Area
                              yAxisId="left"
                              type="monotone"
                              dataKey={sCurveMode === 'PERCENT' ? 'plannedCumulative' : 'cumCashflowScaled'}
                              name={sCurveMode === 'PERCENT' ? 'تجمعی (%)' : `تجمعی (${sCurveScale.unitLabel})`}
                              stroke="#d97706"
                              strokeWidth={2.5}
                              fillOpacity={1}
                              fill="url(#wizSCurveGrad)"
                            />
                          </ComposedChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>

                  {/* Smart Baseline CPM Gantt Summary with Filters & Timeline Header */}
                  <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-black text-stone-800 dark:text-white flex items-center gap-2">
                        <Clock size={16} className="text-amber-500" />
                        <span>نمای خلاصه گانت چارت (Baseline CPM)</span>
                      </h4>

                      <div className="flex items-center bg-stone-100 dark:bg-slate-800 p-0.5 rounded-xl border border-stone-200 dark:border-slate-700">
                        <button
                          type="button"
                          onClick={() => setGanttFilter('SUMMARY')}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-black cursor-pointer transition-colors ${
                            ganttFilter === 'SUMMARY'
                              ? 'bg-stone-900 text-amber-400'
                              : 'text-stone-600 dark:text-slate-300'
                          }`}
                        >
                          سرفصل‌ها ({summaryGanttCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setGanttFilter('CRITICAL')}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-black cursor-pointer transition-colors ${
                            ganttFilter === 'CRITICAL'
                              ? 'bg-rose-600 text-white'
                              : 'text-stone-600 dark:text-slate-300'
                          }`}
                        >
                          بحرانی ({criticalGanttCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setGanttFilter('ALL')}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-black cursor-pointer transition-colors ${
                            ganttFilter === 'ALL'
                              ? 'bg-stone-900 text-amber-400'
                              : 'text-stone-600 dark:text-slate-300'
                          }`}
                        >
                          همه ({scheduleRows.length})
                        </button>
                      </div>
                    </div>

                    {/* Timeline Scale Header + Legend */}
                    <div className="flex items-center justify-between text-[10px] font-bold text-stone-500 bg-stone-50 dark:bg-slate-800/60 px-2.5 py-1.5 rounded-lg border border-stone-200/70 dark:border-slate-700/70">
                      <span className="ltr font-mono">{ganttStartDate}</span>
                      <span className="ltr font-mono text-stone-400">{ganttMidDate}</span>
                      <div className="flex items-center gap-2">
                        <span className="ltr font-mono text-stone-700 dark:text-slate-200">{maxActEnd}</span>
                        {shamsiDiffDays(ganttContractEnd, maxActEnd) > 0 && (
                          <span className="text-[9.5px] font-black text-rose-600">خط چین: پایان پیمان</span>
                        )}
                      </div>
                    </div>

                    {filteredGanttRows.length === 0 ? (
                      <div className="h-48 flex flex-col items-center justify-center text-center text-xs text-stone-400 bg-stone-50 dark:bg-slate-800/40 rounded-xl border border-dashed border-stone-200 dark:border-slate-700">
                        <Clock size={22} className="mb-2 opacity-50" />
                        <span>
                          {scheduleRows.length === 0
                            ? 'برنامه زمان‌بندی ثبت نشده است.'
                            : 'موردی با فیلتر انتخاب‌شده یافت نشد.'}
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                        {filteredGanttRows.map(({ act, hInfo, isSummaryRow, isCrit, tfDays }) => {
                          const offsetDays = Math.max(0, shamsiDiffDays(ganttStartDate, act.startDate));
                          const durDays =
                            act.activityType === 'MILESTONE'
                              ? 0
                              : Math.max(2, shamsiDiffDays(act.startDate, act.endDate) || act.durationDays || 10);
                          const rightPct = Math.min(95, Math.max(0, Math.round((offsetDays / ganttTotalSpan) * 100)));
                          const widthPct =
                            act.activityType === 'MILESTONE'
                              ? 2.5
                              : Math.min(100 - rightPct, Math.max(4, Math.round((durDays / ganttTotalSpan) * 100)));
                          const isOverdue = basics.endDate && act.endDate && shamsiDiffDays(basics.endDate, act.endDate) > 0;
                          const indentClass = ['pr-0', 'pr-2.5', 'pr-5', 'pr-7'][Math.min(3, Math.max(0, (hInfo?.level || 1) - 1))];

                          return (
                            <div key={act.id} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] gap-2">
                                <span
                                  className={`truncate max-w-[230px] ${indentClass} ${
                                    isSummaryRow ? 'font-black text-stone-900 dark:text-white' : 'font-bold text-stone-700 dark:text-slate-200'
                                  }`}
                                >
                                  <span className="text-amber-600 ml-1">{act.activityId}</span>
                                  {act.name}
                                </span>
                                <span className="text-[10px] text-stone-500 shrink-0 flex items-center gap-1.5">
                                  {isSummaryRow ? (
                                    <span className="px-1.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-black">WBS</span>
                                  ) : isCrit ? (
                                    <span className="px-1.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-black">بحرانی</span>
                                  ) : (
                                    <span>TF:{tfDays ?? 0}</span>
                                  )}
                                  <span className={isOverdue ? 'text-rose-600 font-black' : ''}>
                                    {act.startDate} تا {act.endDate} ({act.weightFactor}٪)
                                  </span>
                                </span>
                              </div>
                              <div className="w-full h-2.5 bg-stone-100 dark:bg-slate-800 rounded-full relative overflow-hidden">
                                {shamsiDiffDays(ganttContractEnd, maxActEnd) > 0 && (
                                  <div
                                    style={{ right: `${contractEndLinePct}%` }}
                                    className="absolute top-0 bottom-0 w-0.5 bg-rose-500/80 z-10"
                                    title={`تاریخ پایان قرارداد: ${ganttContractEnd}`}
                                  />
                                )}
                                <div
                                  style={{ right: `${rightPct}%`, width: `${widthPct}%` }}
                                  className={`absolute top-0 bottom-0 rounded-full ${
                                    isSummaryRow
                                      ? 'bg-slate-600'
                                      : act.activityType === 'MILESTONE'
                                      ? 'bg-purple-600'
                                      : isCrit
                                      ? 'bg-rose-600'
                                      : 'bg-amber-500'
                                  }`}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-stone-100 dark:border-slate-800 text-[10px] font-bold text-stone-500">
                      <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-600" />سرفصل WBS</span>
                      <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-600" />بحرانی</span>
                      <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" />عادی</span>
                      <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-purple-600" />مایلستون</span>
                    </div>
                  </div>
                </div>

                {/* 5. Structured Financial Breakdown & Issues Audit Tabs */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 overflow-hidden">
                  <div className="p-3.5 border-b border-stone-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-stone-50/70 dark:bg-slate-800/50">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewGridTab('BREAKDOWN')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer transition-colors ${
                          previewGridTab === 'BREAKDOWN'
                            ? 'bg-stone-900 text-amber-400'
                            : 'bg-white dark:bg-slate-900 text-stone-600 dark:text-slate-300 border border-stone-200 dark:border-slate-700'
                        }`}
                      >
                        تفکیک برآورد مالی ({financialBreakdown.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewGridTab('ISSUES')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer transition-colors flex items-center gap-1.5 ${
                          previewGridTab === 'ISSUES'
                            ? 'bg-stone-900 text-amber-400'
                            : 'bg-white dark:bg-slate-900 text-stone-600 dark:text-slate-300 border border-stone-200 dark:border-slate-700'
                        }`}
                      >
                        <span>
                          {scheduleAuditMeta.issueItems.length > 0 ? 'موارد نیازمند بررسی' : 'خلاصه سرفصل‌های زمانی'}
                        </span>
                        {scheduleAuditMeta.issueItems.length > 0 && (
                          <span className="px-1.5 py-0.2 rounded-md bg-rose-600 text-white text-[10px]">
                            {scheduleAuditMeta.issueItems.length}
                          </span>
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {previewGridTab === 'BREAKDOWN' ? (
                        <button
                          type="button"
                          onClick={() => setCurrentStep(2)}
                          className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 size={13} />
                          <span>ویرایش گام ۲</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCurrentStep(3)}
                          className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 size={13} />
                          <span>ویرایش گام ۳</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto max-h-64 p-3">
                    {previewGridTab === 'BREAKDOWN' ? (
                      financialBreakdown.length === 0 ? (
                        <div className="py-8 text-center text-xs text-stone-400">
                          ردیفی در برآورد مالی گام ۲ ثبت نشده است.
                        </div>
                      ) : (
                        <table className="w-full text-right text-xs">
                          <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black sticky top-0">
                            <tr>
                              <th className="p-2.5">کد / بخش</th>
                              <th className="p-2.5">عنوان گروه / مرحله</th>
                              <th className="p-2.5">توضیحات</th>
                              <th className="p-2.5 text-center">تعداد ردیف</th>
                              <th className="p-2.5">مبلغ پایه ({curLabel})</th>
                              <th className="p-2.5">مبلغ نهایی ({curLabel})</th>
                              <th className="p-2.5 w-32">سهم از کل</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {financialBreakdown.map((item, i) => (
                              <tr key={`${item.code}_${i}`} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40">
                                <td className="p-2 font-mono font-bold text-stone-600 dark:text-slate-300">{item.code}</td>
                                <td className="p-2 font-black text-stone-900 dark:text-white">{item.title}</td>
                                <td className="p-2 text-stone-500 dark:text-slate-400 max-w-[220px] truncate">{item.subtitle}</td>
                                <td className="p-2 text-center font-bold">{item.count}</td>
                                <td className="p-2 ltr text-left font-bold text-stone-600 dark:text-slate-300">
                                  {formatThreeByThree(item.baseAmount) || '0'}
                                </td>
                                <td className="p-2 ltr text-left font-black text-emerald-700 dark:text-emerald-400">
                                  {formatThreeByThree(item.finalAmount) || '0'}
                                </td>
                                <td className="p-2">
                                  <div className="flex items-center gap-2">
                                    <div className="flex-1 h-2 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                      <div
                                        style={{ width: `${Math.min(100, Math.max(0, item.sharePct))}%` }}
                                        className="h-full bg-amber-500 rounded-full"
                                      />
                                    </div>
                                    <span className="text-[11px] font-black text-stone-700 dark:text-slate-300 w-10 text-left">
                                      {item.sharePct}٪
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )
                    ) : scheduleAuditMeta.issueItems.length > 0 ? (
                      <>
                        <datalist id="wiz-step2-codes-s4">
                          {step2LinkableCodes.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.label}
                            </option>
                          ))}
                        </datalist>
                        <table className="w-full text-right text-xs">
                          <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black sticky top-0">
                            <tr>
                              <th className="p-2">کد فعالیت</th>
                              <th className="p-2">نام فعالیت</th>
                              <th className="p-2">بازه ثبت‌شده</th>
                              <th className="p-2">موارد نیازمند اصلاح</th>
                              <th className="p-2">وزن (٪)</th>
                              <th className="p-2">اتصال به برآورد</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {scheduleAuditMeta.issueItems.map(({ row: r, isSummary, severity, reasons }) => (
                              <tr
                                key={r.id}
                                className={
                                  severity === 'ERROR'
                                    ? 'bg-rose-50/50 dark:bg-rose-950/20'
                                    : 'bg-amber-50/40 dark:bg-amber-950/15'
                                }
                              >
                                <td className="p-2 font-mono font-bold ltr text-left">{r.activityId}</td>
                                <td className="p-2 font-bold text-stone-900 dark:text-white">{r.name || '—'}</td>
                                <td className="p-2 ltr text-left font-mono text-[11px] text-stone-600 dark:text-slate-300">
                                  {r.startDate || '—'} → {r.endDate || '—'}
                                </td>
                                <td className="p-2">
                                  <div className="flex flex-wrap gap-1">
                                    {reasons.map((rsn, idx) => (
                                      <span
                                        key={idx}
                                        className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                          severity === 'ERROR'
                                            ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                        }`}
                                      >
                                        {rsn}
                                      </span>
                                    ))}
                                  </div>
                                </td>
                                <td className="p-2">
                                  <input
                                    type="number"
                                    step="0.1"
                                    disabled={isSummary}
                                    value={r.weightFactor || ''}
                                    onChange={(e) =>
                                      setScheduleRows((prev) =>
                                        prev.map((item) =>
                                          item.id === r.id ? { ...item, weightFactor: Number(e.target.value) } : item
                                        )
                                      )
                                    }
                                    className="w-18 px-2 py-1 bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black text-emerald-700 disabled:opacity-50"
                                  />
                                </td>
                                <td className="p-2">
                                  <input
                                    type="text"
                                    list="wiz-step2-codes-s4"
                                    disabled={isSummary}
                                    value={r.linkedContractCode}
                                    placeholder="کد برآورد..."
                                    onChange={(e) =>
                                      setScheduleRows((prev) =>
                                        prev.map((item) =>
                                          item.id === r.id ? { ...item, linkedContractCode: e.target.value } : item
                                        )
                                      )
                                    }
                                    className="w-28 px-2 py-1 bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left disabled:opacity-50"
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </>
                    ) : (
                      <table className="w-full text-right text-xs">
                        <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black sticky top-0">
                          <tr>
                            <th className="p-2">کد WBS</th>
                            <th className="p-2">عنوان سرفصل / فعالیت</th>
                            <th className="p-2">تاریخ شروع</th>
                            <th className="p-2">تاریخ پایان</th>
                            <th className="p-2">مدت کاری (روز)</th>
                            <th className="p-2">وزن (٪)</th>
                            <th className="p-2">نفر-ساعت</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                          {(summaryWbsRows.length > 0 ? summaryWbsRows : annotatedGanttRows.slice(0, 15)).map(({ act, hInfo }) => (
                            <tr key={act.id} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40">
                              <td className="p-2 font-mono font-bold ltr text-left">{act.wbsCode || act.activityId}</td>
                              <td
                                className={`p-2 font-black text-stone-900 dark:text-white ${
                                  ['pr-0', 'pr-3', 'pr-6', 'pr-9'][Math.min(3, Math.max(0, (hInfo?.level || 1) - 1))]
                                }`}
                              >
                                {act.name}
                              </td>
                              <td className="p-2 font-mono">{act.startDate || '—'}</td>
                              <td className="p-2 font-mono">{act.endDate || '—'}</td>
                              <td className="p-2 font-bold">{act.durationDays || 0}</td>
                              <td className="p-2 font-black text-emerald-700 dark:text-emerald-400">{act.weightFactor || 0}٪</td>
                              <td className="p-2 font-bold">{formatThreeByThree(act.manHours) || '0'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

        {/* WIZARD FOOTER NAVIGATION */}
        <div className="px-6 py-3.5 bg-white dark:bg-slate-900 border-t border-stone-200 dark:border-slate-800 space-y-2 shrink-0">
          {step1NavError && currentStep === 1 && (
            <div className="px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertCircle size={14} />
                {step1NavError}
              </span>
              <button type="button" onClick={() => setStep1NavError(null)} className="cursor-pointer hover:opacity-75">
                <X size={14} />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div>
              {currentStep > 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    setStep1NavError(null);
                    setCurrentStep((prev) => (prev - 1) as any);
                  }}
                  className="px-4 py-2.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 text-stone-700 dark:text-slate-200 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <ChevronRight size={15} />
                  <span>مرحله قبل</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 text-stone-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                >
                  انصراف
                </button>
              )}
              {lastAutoSavedTime && (
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-stone-400 dark:text-slate-500 tabular-nums mr-1">
                  <Save size={12} />
                  <span>ذخیره خودکار پیش‌نویس: {lastAutoSavedTime}</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {editingProject && currentStep < 4 && (
                <button
                  type="button"
                  onClick={handleFinalSubmit}
                  disabled={!validationSummary.canFinalSubmit}
                  title={
                    !validationSummary.canFinalSubmit
                      ? `${validationSummary.errors.length} خطای بحرانی در گام ۴ نیازمند اصلاح است`
                      : 'ذخیره مستقیم تغییرات پرونده پیمان'
                  }
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md cursor-pointer transition-all"
                >
                  <CheckCircle2 size={15} />
                  <span>ذخیره تغییرات</span>
                </button>
              )}

              {currentStep < 4 ? (
                <button
                  type="button"
                  onClick={() => {
                    if (currentStep === 1 && !validateStep1BeforeLeaving()) return;
                    setStep1NavError(null);
                    setCurrentStep((prev) => (prev + 1) as any);
                  }}
                  className="px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md cursor-pointer transition-all"
                >
                  <span>مرحله بعد</span>
                  <ChevronLeft size={15} />
                </button>
              ) : (
                <div className="flex items-center gap-2.5">
                  {!validationSummary.canFinalSubmit && (
                    <span className="text-[11px] font-black text-rose-600 dark:text-rose-400">
                      {validationSummary.errors.length} خطای بحرانی نیازمند اصلاح
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleFinalSubmit}
                    disabled={!validationSummary.canFinalSubmit}
                    className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-stone-300 dark:disabled:bg-slate-700 disabled:text-stone-500 text-white rounded-xl text-xs font-black flex items-center gap-2 shadow-lg shadow-emerald-600/20 disabled:shadow-none cursor-pointer disabled:cursor-not-allowed transition-all"
                  >
                    {validationSummary.canFinalSubmit ? <CheckCircle2 size={16} /> : <Lock size={15} />}
                    <span>{editingProject ? 'ذخیره نهایی پیمان' : 'ثبت نهایی قرارداد'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* SMART COLUMN MAPPING MODAL */}
      {colMapModal.isOpen && (
        <div className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-3xl border border-stone-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="p-5 bg-stone-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ArrowRightLeft size={18} className="text-amber-400" />
                <div>
                  <h4 className="text-sm font-black">نگاشت هوشمند ستون‌های اکسل (Smart Column Mapping)</h4>
                  <p className="text-[10.5px] text-stone-300 mt-0.5">
                    ستون‌های فایل اکسل انتخابی خود را به فیلدهای استاندارد سیستم متصل نمایید.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setColMapModal((prev) => ({ ...prev, isOpen: false }))}
                className="text-stone-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[60vh] overflow-y-auto">
              {colMapModal.fieldDefs.map((fd) => (
                <div key={fd.key} className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-black text-stone-800 dark:text-slate-200">{fd.label}</span>
                    {fd.optional && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-stone-200/80 dark:bg-slate-700 text-stone-600 dark:text-slate-300">
                        اختیاری
                      </span>
                    )}
                  </div>
                  <select
                    value={colMapModal.selectedMap[fd.key] ?? -1}
                    onChange={(e) =>
                      setColMapModal((prev) => ({
                        ...prev,
                        selectedMap: { ...prev.selectedMap, [fd.key]: Number(e.target.value) },
                      }))
                    }
                    className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white min-w-[180px]"
                  >
                    <option value={-1}>— بدون نگاشت —</option>
                    {colMapModal.excelHeaders.map((hdr, idx) => (
                      <option key={idx} value={idx}>
                        ستون {idx + 1}: {hdr}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <div className="p-4 bg-stone-50 dark:bg-slate-800/60 border-t border-stone-200 dark:border-slate-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setColMapModal((prev) => ({ ...prev, isOpen: false }))}
                className="px-4 py-2 rounded-xl bg-stone-200 dark:bg-slate-700 text-stone-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => applyMappedExcelRows(colMapModal.targetStep, colMapModal.rawRows, colMapModal.selectedMap)}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-black cursor-pointer"
              >
                اعمال نگاشت و درون‌ریزی ({colMapModal.rawRows.length} ردیف)
              </button>
            </div>
          </div>
        </div>
      )}

      {isSmartBoqImportOpen && contractType === 'UNIT_PRICE' && (
        <EstimateExcelImportModal
          isOpen={isSmartBoqImportOpen}
          onClose={() => setIsSmartBoqImportOpen(false)}
          project={
            {
              ...(editingProject || ({} as any)),
              id: editingProject?.id || selectedProjectId || 'wizard_temp',
              title: basics.title || editingProject?.title || 'قرارداد جدید',
              contractNumber: basics.number || editingProject?.contractNumber || '',
              currency: (basics.currency || editingProject?.currency || 'ریال') as any,
              priceLists: basePriceLists,
            } as Project
          }
          projectId={editingProject?.id || selectedProjectId || 'wizard_temp'}
          existingEstimates={unitPriceRows.map((r) => ({
            id: r.id,
            projectId: editingProject?.id || selectedProjectId || 'wizard_temp',
            code: r.rowCode,
            description: r.description,
            unit: r.unit,
            quantity: r.quantity,
            unitPrice: r.unitPrice,
            total: r.quantity * r.unitPrice,
            itemType: r.itemType || 'NORMAL',
          }))}
          getMultiplierTotal={(code, itemType, indCoef) => {
            if (itemType === 'STARRED' || itemType === 'INVOICE') {
              return Number(indCoef || 1) || 1;
            }
            const baseMult = coefficients.reduce(
              (acc, c) => acc * (Number(c.factor) > 0 ? Number(c.factor) : 1),
              1,
            );
            const chCode = String(code || '').replace(/\D/g, '').slice(0, 2);
            const chMatch = chapterCoefficients.find(
              (c) => String(c.chapterCode || '').padStart(2, '0') === chCode,
            );
            const chMult = chMatch && Number(chMatch.multiplier) > 0 ? Number(chMatch.multiplier) : 1;
            return baseMult * chMult;
          }}
          onConfirmImport={(validItems: ParsedEstimateImportRow[]) => {
            const appended: UnitPriceEstimateRow[] = validItems.map((item, idx) => {
              const matchedPl = basePriceLists.find((p) => p.id === item.priceListId);
              const chDigits = String(item.code || '').replace(/\D/g, '').slice(0, 2);
              return {
                id: `up_smart_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                discipline: matchedPl?.title || 'عمومی / ابنیه',
                chapter: chDigits ? `فصل ${chDigits}` : 'سایر',
                rowCode: item.code,
                description: item.description,
                unit: item.unit || 'واحد',
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                itemType: item.itemType || 'NORMAL',
                independentCoefficient:
                  item.independentCoefficient && Number(item.independentCoefficient) > 0
                    ? Number(item.independentCoefficient)
                    : undefined,
                priceListId: item.priceListId || undefined,
              };
            });
            setUnitPriceRows((prev) => [...prev, ...appended]);
            setIsSmartBoqImportOpen(false);
          }}
        />
      )}
      </div>
    </ModalPortal>
  );
};
