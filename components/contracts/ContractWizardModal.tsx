import React, { useState, useMemo, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  FileText, Layers, DollarSign, ShieldCheck, Calendar, Upload, Download,
  Plus, Trash2, CheckCircle2, AlertTriangle, AlertCircle, ChevronRight,
  ChevronLeft, Sliders, Calculator, BarChart3, Clock, Check, X,
  FolderKanban, ArrowRightLeft, Edit3, RefreshCw, Landmark, History,
  Paperclip, BookOpen, Printer, MapPin, ChevronDown, ChevronUp, Sparkles,
  Eye, EyeOff
} from 'lucide-react';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend
} from 'recharts';
import {
  CbsContract, CbsMappingItem, ContractType, Project, ContractWarranty, ContractRevision, PriceList
} from '../../types';
import { ShamsiDatePicker } from '../ShamsiDatePicker';
import {
  getTodayShamsi, parseShamsiDate, jalaliToDayNumber, addDaysToShamsiDate, calculateActivityPlannedProgress
} from '../../utils/dateUtils';
import { SystemAdminService } from '../../services/systemAdminService';
import { OrganizationType } from '../../systemAdminTypes';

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
}

export interface CbsEstimateRow {
  id: string;
  wbsCode: string;
  cbsCode: string;
  workPackageTitle: string;
  costType: 'مواد و مصالح' | 'نیروی انسانی' | 'ماشین‌آلات و تجهیزات' | 'پیمانکاری جزء';
  unit?: string;
  quantity?: number;
  unitPrice?: number;
  approvedBudget: number;
}

export interface LumpSumMilestoneRow {
  id: string;
  milestoneCode: string;
  description: string;
  weightPercent: number;
  paymentCondition: string;
}

export interface CostPlusSectionRow {
  id: string;
  sectionCode: string;
  sectionTitle: string;
  costCategory?: 'مصالح و تجهیزات' | 'نیروی انسانی و پیمانکاران جزء' | 'ماشین‌آلات و تجهیز کارگاه';
  estimatedCeiling: number;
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
  actualProgress?: number;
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
  warranties: ContractWarranty[];
  revisions: ContractRevision[];
  attachments: { id: string; name: string; size: string; date: string; category: string }[];
  notes?: { id: string; author: string; text: string; date: string }[];
  priceLists: PriceList[];
  chapterCoefficients?: ChapterSeasonCoefficientItem[];
  costPlusDetails?: {
    feeModel: 'FLAT_PERCENT' | 'TIERED_BY_CATEGORY';
    materialsFeePercent: number;
    laborFeePercent: number;
    machineryFeePercent: number;
    revolvingFundAmount: number;
  };
  lumpSumDetails?: {
    variationReferencePriceList: string;
    maxVariationCeilingPercent: number;
  };
  cbsDetails?: {
    isAdjustable: boolean;
    adjustmentIndexType: 'FIXED_NO_ADJUSTMENT' | 'INDEX_BASED' | 'FORMULA_BASED';
    advancePaymentDeductionPercent: number;
    includeVat: boolean;
    vatPercent: number;
  };
}

interface ColumnMappingModalState {
  isOpen: boolean;
  targetStep: 'ESTIMATE' | 'SCHEDULE';
  excelHeaders: string[];
  rawRows: any[][];
  fieldDefs: { key: string; label: string; required?: boolean }[];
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
  const [previewGridTab, setPreviewGridTab] = useState<'ESTIMATE' | 'SCHEDULE'>('ESTIMATE');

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
  const [attachments, setAttachments] = useState<{ id: string; name: string; size: string; date: string; category: string }[]>([]);
  const [attachmentCategory, setAttachmentCategory] = useState<string>('');
  const contractDocInputRef = useRef<HTMLInputElement>(null);
  const [notes, setNotes] = useState<{ id: string; author: string; text: string; date: string }[]>([]);
  const [newNoteText, setNewNoteText] = useState('');

  // STEP 2 STATE: Financial Estimate (Dynamic per Contract Type + General & Seasonal/Chapter Coefficients + Base PriceList)
  const [coefficients, setCoefficients] = useState<{ id: string; title: string; factor: number }[]>([]);
  const [newCoeffTitle, setNewCoeffTitle] = useState('');
  const [newCoeffFactor, setNewCoeffFactor] = useState('');

  // Seasonal / Chapter Coefficients (ضرایب فصلی فهرست‌بها)
  const [chapterCoefficients, setChapterCoefficients] = useState<ChapterSeasonCoefficientItem[]>([]);
  const [showChapterCoeffsSection, setShowChapterCoeffsSection] = useState<boolean>(false);
  const [newChapterCode, setNewChapterCode] = useState('');
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [newChapterMultiplier, setNewChapterMultiplier] = useState('');
  const [newChapterDesc, setNewChapterDesc] = useState('');

  // Integrated Base Price Lists (دفترچه‌های فهرست‌بهای پایه منضم به پیمان) for Unit-Price
  const [basePriceLists, setBasePriceLists] = useState<PriceList[]>([]);
  const [showPriceListLibrary, setShowPriceListLibrary] = useState(true);
  const [visiblePriceListTableIds, setVisiblePriceListTableIds] = useState<Record<string, boolean>>({});
  const [newPlTitle, setNewPlTitle] = useState('');
  const [newPlYear, setNewPlYear] = useState('');
  const basePriceListFileInputRef = useRef<HTMLInputElement>(null);

  // Integrated Cost-Plus / MC Fee Structure
  const [managementFeePercent, setManagementFeePercent] = useState<number | string>('');
  const [costPlusFeeModel, setCostPlusFeeModel] = useState<'' | 'FLAT_PERCENT' | 'TIERED_BY_CATEGORY'>('');
  const [materialsFeePercent, setMaterialsFeePercent] = useState<number | string>('');
  const [laborFeePercent, setLaborFeePercent] = useState<number | string>('');
  const [machineryFeePercent, setMachineryFeePercent] = useState<number | string>('');
  const [revolvingFundAmount, setRevolvingFundAmount] = useState<number>(0);

  // Integrated Lump-Sum Variation Terms
  const [lumpSumRefPriceList, setLumpSumRefPriceList] = useState<string>('');
  const [lumpSumMaxVariationPct, setLumpSumMaxVariationPct] = useState<number>(10);

  const [unitPriceRows, setUnitPriceRows] = useState<UnitPriceEstimateRow[]>([]);
  const [cbsRows, setCbsRows] = useState<CbsEstimateRow[]>([]);
  const [lumpSumRows, setLumpSumRows] = useState<LumpSumMilestoneRow[]>([]);
  const [costPlusRows, setCostPlusRows] = useState<CostPlusSectionRow[]>([]);

  // STEP 3 STATE: Baseline Schedule & Calendar Config
  const [workingDays, setWorkingDays] = useState<string[]>([]);
  const [dailyWorkHours, setDailyWorkHours] = useState<number | string>('');
  const [weightCalcMode, setWeightCalcMode] = useState<'BUDGET' | 'DURATION'>('BUDGET');
  const [scheduleRows, setScheduleRows] = useState<ScheduleActivityRow[]>([]);

  // SMART COLUMN MAPPING MODAL STATE
  const [colMapModal, setColMapModal] = useState<ColumnMappingModalState>({
    isOpen: false,
    targetStep: 'ESTIMATE',
    excelHeaders: [],
    rawRows: [],
    fieldDefs: [],
    selectedMap: {},
  });

  const estimateFileInputRef = useRef<HTMLInputElement>(null);
  const scheduleFileInputRef = useRef<HTMLInputElement>(null);

  // Currency Conversion Handler (Rial <-> Toman)
  const handleCurrencyChange = (nextCurrency: '' | 'ریال' | 'تومان') => {
    const prevCurrency = basics.currency;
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
      setRevolvingFundAmount((prev) => scaleVal(Number(prev) || 0));
      setUnitPriceRows((prev) =>
        prev.map((r) => ({ ...r, unitPrice: scaleVal(Number(r.unitPrice) || 0) }))
      );
      setCbsRows((prev) =>
        prev.map((r) => ({ ...r, approvedBudget: scaleVal(Number(r.approvedBudget) || 0) }))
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
      setContractType(mappedType);
      setBasics({
        title: editingProject.title || '',
        number: editingProject.contractNumber || '',
        employer: editingProject.employerName || resolvedOrgs.employerOrg?.name || '',
        contractor: editingProject.contractorName || resolvedOrgs.contractorOrg?.name || '',
        consultant: editingProject.consultantName || resolvedOrgs.consultantOrg?.name || '',
        employerOrgId: editingProject.employerOrgId || resolvedOrgs.employerOrg?.id || '',
        contractorOrgId: editingProject.contractorOrgId || resolvedOrgs.contractorOrg?.id || '',
        consultantOrgId: editingProject.consultantOrgId || resolvedOrgs.consultantOrg?.id || '',
        issueDate: editingProject.issueDate || editingProject.startDate || '',
        siteDeliveryDate: editingProject.siteDeliveryDate || editingProject.startDate || '',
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
          editingProject.goodPerformanceRetentionPercent ?? editingProject.performanceBondPercent ?? '',
        insurancePercent: editingProject.insurancePercent ?? '',
        taxPercent: editingProject.taxPercent ?? '',
        isTaxExempt: Boolean(editingProject.isTaxExempt),
        includeVat: editingProject.includeVat !== false,
        vatPercent: editingProject.vatPercent ?? 10,
        cbsIsAdjustable: Boolean(
          editingProject.cbsTerms?.isAdjustable ||
            (editingProject.adjustmentPeriod && !editingProject.adjustmentPeriod.includes('فاقد تعدیل'))
        ),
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
            }))
          : []
      );
      setNotes(Array.isArray(editingProject.notesList) ? editingProject.notesList : []);
      const existingPls = Array.isArray(editingProject.priceLists) ? editingProject.priceLists : [];
      setBasePriceLists(existingPls);
      const visMap: Record<string, boolean> = {};
      existingPls.forEach((p) => {
        visMap[p.id] = true;
      });
      setVisiblePriceListTableIds(visMap);

      if (editingProject.coefficients?.generalCoefficients && editingProject.coefficients.generalCoefficients.length > 0) {
        setCoefficients(
          editingProject.coefficients.generalCoefficients.map((gc, idx) => ({
            id: gc.id || `gc_${idx}`,
            title: (gc as any).title || gc.name || `ضریب ${idx + 1}`,
            factor: Number(gc.value || 1),
          }))
        );
      } else {
        setCoefficients([]);
      }

      if (editingProject.coefficients?.chapterCoefficients && editingProject.coefficients.chapterCoefficients.length > 0) {
        setChapterCoefficients(
          editingProject.coefficients.chapterCoefficients.map((cc: any, idx: number) => ({
            id: cc.id || `cc_${idx}`,
            chapterCode: cc.chapterCode || '',
            chapterTitle: cc.chapterTitle || cc.chapterCode || '',
            multiplier: Number(cc.multiplier || 1),
            description: cc.description || '',
          }))
        );
      } else {
        setChapterCoefficients([]);
      }

      if (editingProject.costPlusTerms) {
        setCostPlusFeeModel(
          editingProject.costPlusTerms.feeModel === 'TIERED_BY_CATEGORY' ? 'TIERED_BY_CATEGORY' : 'FLAT_PERCENT'
        );
        setManagementFeePercent(editingProject.costPlusTerms.baseManagementFeePercent ?? '');
        setMaterialsFeePercent(editingProject.costPlusTerms.materialsFeePercent ?? '');
        setLaborFeePercent(editingProject.costPlusTerms.laborSubcontractorFeePercent ?? '');
        setMachineryFeePercent(editingProject.costPlusTerms.machineryEquipmentFeePercent ?? '');
        setRevolvingFundAmount(Number(editingProject.costPlusTerms.revolvingFundAmount ?? 0));
      }

      const targetPid = String(editingProject.id).trim();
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
        const bStart = String(m.baselineStartDate || m.baselineStart || editingProject.startDate || '').trim();
        const bEnd = String(m.baselineEndDate || m.baselineFinish || editingProject.endDate || '').trim();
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

      if (mappedType === 'UNIT_PRICE') {
        const unitSource = storedEstItems.length > 0 ? storedEstItems : existingMapping;
        setUnitPriceRows(
          unitSource.map((m: any, i: number) => ({
            id: `up_edit_${i}`,
            discipline: m.discipline || '',
            chapter: m.disciplineTitle || '',
            rowCode: m.code || m.itemCode || m.cbsCode || '',
            description: m.description || '',
            unit: m.unit || '',
            quantity: Number(m.quantity || 1),
            unitPrice: Number(m.unitPrice || m.allocatedAmount || 0),
            itemType: m.itemType || 'NORMAL',
          }))
        );
      } else if (mappedType === 'CBS' && existingMapping.length > 0) {
        setCbsRows(
          existingMapping.map((m, i) => {
            const qty = Number(m.quantity || 1) || 1;
            const budget = Number(m.allocatedAmount || 0);
            const uPrice = Number(m.unitPrice || (qty > 0 ? Math.round(budget / qty) : budget));
            return {
              id: `cbs_edit_${i}`,
              wbsCode: m.wbsCode || m.cbsCode || `WBS-1.${i + 1}`,
              cbsCode: m.linkedContractCode || m.cbsCode || '',
              workPackageTitle: m.description || '',
              costType: (m.costCategory as any) || 'مواد و مصالح',
              unit: m.unit || 'بسته کاری',
              quantity: qty,
              unitPrice: uPrice,
              approvedBudget: budget,
            };
          })
        );
      } else if (mappedType === 'LUMP_SUM' && existingMapping.length > 0) {
        setLumpSumRows(
          existingMapping.map((m, i) => ({
            id: `ls_edit_${i}`,
            milestoneCode: m.linkedContractCode || m.cbsCode || '',
            description: m.description || '',
            weightPercent: Number(m.financialWeightPercent ?? m.weightPercent ?? 0),
            paymentCondition: m.milestoneCondition || '',
          }))
        );
      } else if (mappedType === 'COST_PLUS' && existingMapping.length > 0) {
        setCostPlusRows(
          existingMapping.map((m, i) => ({
            id: `cp_edit_${i}`,
            sectionCode: m.linkedContractCode || m.cbsCode || '',
            sectionTitle: m.description || '',
            costCategory: (m.costCategory as any) || 'نیروی انسانی و پیمانکاران جزء',
            estimatedCeiling: Number(m.allocatedAmount || 0),
          }))
        );
      }

      // Hydrate Step 3 Schedule Rows from authoritative mapping OR scheduleActivities / planning_activities
      let planningActsForProj: any[] = [];
      try {
        const rawActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
        if (Array.isArray(rawActs)) {
          planningActsForProj = rawActs.filter((a: any) => String(a.projectId).trim() === targetPid);
        }
      } catch {}

      const contractScheduleActs = Array.isArray(matchingContract?.scheduleActivities)
        ? matchingContract!.scheduleActivities
        : [];

      const hasExplicitScheduleInMapping = existingMapping.some(
        (m) => Boolean(m.activityId || m.wbsCode || m.linkedContractCode || m.baselineStartDate)
      );

      if (existingMapping.length > 0 && (hasExplicitScheduleInMapping || contractScheduleActs.length === 0)) {
        setScheduleRows(
          existingMapping.map((m, i) => {
            const sDate = m.baselineStartDate || editingProject.startDate || '';
            const eDate = m.baselineEndDate || editingProject.endDate || '';
            const calcDur =
              m.activityType === 'MILESTONE' || m.durationDays === 0
                ? 0
                : sDate && eDate
                ? Math.max(1, shamsiDiffDays(sDate, eDate))
                : Number(m.durationDays || 30);
            return {
              id: `act_edit_${i}`,
              activityId: m.activityId || `A${1010 + i * 10}`,
              wbsCode: m.wbsCode || m.cbsCode || `WBS-1.${i + 1}`,
              name: m.description || '',
              activityType: (m.activityType || (m.durationDays === 0 ? 'MILESTONE' : 'NORMAL')) as 'NORMAL' | 'MILESTONE',
              durationDays: calcDur,
              startDate: sDate,
              endDate: eDate,
              predecessors: m.predecessorCodes || '',
              weightFactor: Number(m.weightPercent || 0),
              linkedContractCode: m.linkedContractCode || (Array.isArray(m.mappedBoqCodes) && m.mappedBoqCodes[0]) || m.cbsCode || '',
              actualProgress: Number(m.actualProgress || 0),
            };
          })
        );
      } else if (contractScheduleActs.length > 0) {
        setScheduleRows(
          contractScheduleActs.map((sa: any, i: number) => ({
            id: `act_edit_${i}`,
            activityId: sa.activityId || `A${1010 + i * 10}`,
            wbsCode: sa.wbsCode || `WBS-1.${i + 1}`,
            name: sa.name || '',
            activityType: (sa.activityType || (sa.durationDays === 0 ? 'MILESTONE' : 'NORMAL')) as 'NORMAL' | 'MILESTONE',
            durationDays: Number(sa.durationDays ?? 30),
            startDate: sa.startDate || editingProject.startDate || '',
            endDate: sa.endDate || editingProject.endDate || '',
            predecessors: sa.predecessors || '',
            weightFactor: Number(sa.weightFactor || 0),
            linkedContractCode: sa.linkedContractCode || '',
            actualProgress: Number(sa.actualProgress || 0),
          }))
        );
      } else if (planningActsForProj.length > 0) {
        setScheduleRows(
          planningActsForProj.map((pa: any, i: number) => ({
            id: pa.id || `act_edit_${i}`,
            activityId: pa.activityId || `A${1010 + i * 10}`,
            wbsCode: pa.code || `WBS-1.${i + 1}`,
            name: pa.title || '',
            activityType: (pa.durationDays === 0 ? 'MILESTONE' : 'NORMAL') as 'NORMAL' | 'MILESTONE',
            durationDays: Number(pa.durationDays ?? 30),
            startDate: pa.baselineStartDate || editingProject.startDate || '',
            endDate: pa.baselineEndDate || editingProject.endDate || '',
            predecessors: pa.predecessorCodes || '',
            weightFactor: Number(pa.weightPercent || 0),
            linkedContractCode: pa.cbsNodeId || pa.code || '',
            actualProgress: Number(pa.actualProgress || 0),
          }))
        );
      } else {
        setScheduleRows([]);
      }

      setWorkingDays(
        Array.isArray(matchingContract?.calendarConfig?.workingDays) && matchingContract!.calendarConfig!.workingDays.length > 0
          ? matchingContract!.calendarConfig!.workingDays
          : ['SAT', 'SUN', 'MON', 'TUE', 'WED']
      );
      setDailyWorkHours(matchingContract?.calendarConfig?.dailyWorkHours || 8);
    } else {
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
        currency: '',
        initialAmount: 0,
        advancePaymentPercent: '',
        advancePaymentDeductionPercent: '',
        goodPerformanceRetentionPercent: '',
        insurancePercent: '',
        taxPercent: '',
        isTaxExempt: false,
        includeVat: true,
        vatPercent: 10,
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
      setRevolvingFundAmount(0);
      setUnitPriceRows([]);
      setCbsRows([]);
      setLumpSumRows([]);
      setCostPlusRows([]);
      setWorkingDays([]);
      setDailyWorkHours('');
      setScheduleRows([]);
    }
  }, [isOpen, editingProject]);

  // Article 29 (±25% Legal Ceiling) Live Calculation
  const article29Metrics = useMemo(() => {
    const initAmt = Number(basics.initialAmount) || 0;
    const totalDelta = revisions.reduce((s, r) => s + (Number(r.amountDifference) || 0), 0);
    const positiveDelta = revisions
      .filter((r) => Number(r.amountDifference) > 0)
      .reduce((s, r) => s + Number(r.amountDifference), 0);
    const negativeDelta = revisions
      .filter((r) => Number(r.amountDifference) < 0)
      .reduce((s, r) => s + Math.abs(Number(r.amountDifference)), 0);
    const totalExtDays = revisions.reduce((s, r) => s + (Number(r.durationDifference) || 0), 0);
    const currentCeiling = initAmt + totalDelta;
    const positivePct = initAmt > 0 ? Number(((positiveDelta / initAmt) * 100).toFixed(1)) : 0;
    const negativePct = initAmt > 0 ? Number(((negativeDelta / initAmt) * 100).toFixed(1)) : 0;
    const maxLegalCeiling = Math.round(initAmt * 1.25);
    const isOver25 = positivePct > 25 || negativePct > 25;
    return {
      initAmt,
      totalDelta,
      positivePct,
      negativePct,
      totalExtDays,
      currentCeiling,
      maxLegalCeiling,
      isOver25,
    };
  }, [basics.initialAmount, revisions]);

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

  // Helper to get effective fee % for a Cost-Plus row
  const getCostPlusRowFeePct = (row: CostPlusSectionRow): number => {
    if (costPlusFeeModel === 'FLAT_PERCENT') return Number(managementFeePercent) || 0;
    if (row.costCategory === 'مصالح و تجهیزات') return Number(materialsFeePercent) || 0;
    if (row.costCategory === 'ماشین‌آلات و تجهیز کارگاه') return Number(machineryFeePercent) || 0;
    return Number(laborFeePercent) || 0;
  };

  // Calculated Estimate Totals per Contract Type
  const estimateSummary = useMemo(() => {
    if (contractType === 'UNIT_PRICE') {
      const baseSum = unitPriceRows.reduce((s, r) => s + (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0), 0);
      const totalWithCoeffs = unitPriceRows.reduce((s, r) => {
        const chapMult = getRowChapterMultiplier(r);
        return s + Math.round((Number(r.quantity) || 0) * (Number(r.unitPrice) || 0) * totalUnitPriceCoefficient * chapMult);
      }, 0);
      return { baseSum, finalTotal: totalWithCoeffs, rowCount: unitPriceRows.length, totalWeight: 100 };
    }
    if (contractType === 'CBS') {
      const totalBudget = cbsRows.reduce((s, r) => s + (Number(r.approvedBudget) || 0), 0);
      return { baseSum: totalBudget, finalTotal: totalBudget, rowCount: cbsRows.length, totalWeight: 100 };
    }
    if (contractType === 'LUMP_SUM') {
      const totalWeight = lumpSumRows.reduce((s, r) => s + (Number(r.weightPercent) || 0), 0);
      const finalTotal = Math.round(((Number(basics.initialAmount) || 0) * totalWeight) / 100);
      return { baseSum: finalTotal, finalTotal, rowCount: lumpSumRows.length, totalWeight: Number(totalWeight.toFixed(2)) };
    }
    if (contractType === 'COST_PLUS') {
      const baseCeilingSum = costPlusRows.reduce((s, r) => s + (Number(r.estimatedCeiling) || 0), 0);
      const finalTotal = costPlusRows.reduce((s, r) => {
        const feePct = getCostPlusRowFeePct(r);
        return s + Math.round((Number(r.estimatedCeiling) || 0) * (1 + feePct / 100));
      }, 0);
      return { baseSum: baseCeilingSum, finalTotal, rowCount: costPlusRows.length, totalWeight: 100 };
    }
    return { baseSum: 0, finalTotal: 0, rowCount: 0, totalWeight: 0 };
  }, [
    contractType,
    unitPriceRows,
    totalUnitPriceCoefficient,
    chapterCoefficients,
    cbsRows,
    lumpSumRows,
    basics.initialAmount,
    costPlusRows,
    managementFeePercent,
    costPlusFeeModel,
    materialsFeePercent,
    laborFeePercent,
    machineryFeePercent,
  ]);

  // Schedule Total Weight & Date Validations
  const scheduleSummary = useMemo(() => {
    const totalWeight = Number(
      scheduleRows.reduce((s, r) => s + (Number(r.weightFactor) || 0), 0).toFixed(2)
    );
    const invalidDateRows = scheduleRows.filter((r) => r.startDate && r.endDate && shamsiDiffDays(r.startDate, r.endDate) < 0);
    const missingWeightRows = scheduleRows.filter((r) => !r.weightFactor || Number(r.weightFactor) <= 0);
    return {
      totalWeight,
      invalidDateRows,
      missingWeightRows,
    };
  }, [scheduleRows]);

  // STEP 4 VALIDATION RULES
  const validationChecks = useMemo(() => {
    const checks: {
      id: string;
      title: string;
      status: 'PASS' | 'WARN' | 'ERROR';
      detail: string;
      actionLabel?: string;
      onFix?: () => void;
    }[] = [];

    const schedWeightDiff = Math.abs(scheduleSummary.totalWeight - 100);
    if (schedWeightDiff <= 0.01 && scheduleRows.length > 0) {
      checks.push({
        id: 'sched-weight',
        title: 'کنترل مجموع ضرایب وزنی برنامه زمان‌بندی (۱۰۰٪)',
        status: 'PASS',
        detail: `مجموع ضرایب وزنی ${scheduleRows.length} فعالیت زمان‌بندی دقیقاً برابر ${scheduleSummary.totalWeight}٪ است.`,
      });
    } else {
      checks.push({
        id: 'sched-weight',
        title: 'عدم تراز مجموع ضرایب وزنی برنامه زمان‌بندی با ۱۰۰٪',
        status: 'ERROR',
        detail: `مجموع ضرایب وزنی فعالیت‌ها در حال حاضر ${scheduleSummary.totalWeight}٪ است (اختلاف با ۱۰۰٪: ${schedWeightDiff.toFixed(2)}٪).`,
        actionLabel: 'نرمال‌سازی خودکار به ۱۰۰٪',
        onFix: () => handleAutoCalculateScheduleWeights(weightCalcMode),
      });
    }

    if (contractType === 'LUMP_SUM') {
      const lsDiff = Math.abs(estimateSummary.totalWeight - 100);
      if (lsDiff <= 0.01 && lumpSumRows.length > 0) {
        checks.push({
          id: 'ls-weight',
          title: 'کنترل مجموع درصد وزنی مراحل پرداخت سرجمع (Milestones)',
          status: 'PASS',
          detail: `مجموع درصد وزنی مراحل پرداخت قرارداد سرجمع برابر ${estimateSummary.totalWeight}٪ است.`,
        });
      } else {
        checks.push({
          id: 'ls-weight',
          title: 'مغایرت مجموع درصد وزنی مراحل پرداخت سرجمع با ۱۰۰٪',
          status: 'ERROR',
          detail: `مجموع درصد مراحل پرداخت ${estimateSummary.totalWeight}٪ است و باید برابر ۱۰۰٪ باشد.`,
          actionLabel: 'تراز خودکار مراحل به ۱۰۰٪',
          onFix: () => {
            if (lumpSumRows.length === 0) return;
            const sum = lumpSumRows.reduce((s, r) => s + (Number(r.weightPercent) || 0), 0);
            let running = 0;
            setLumpSumRows((prev) =>
              prev.map((r, i) => {
                if (i === prev.length - 1) {
                  return { ...r, weightPercent: Number(Math.max(0, 100 - running).toFixed(2)) };
                }
                const w = sum > 0 ? Number(((r.weightPercent / sum) * 100).toFixed(2)) : Number((100 / prev.length).toFixed(2));
                running += w;
                return { ...r, weightPercent: w };
              })
            );
          },
        });
      }
    }

    if (scheduleSummary.invalidDateRows.length === 0) {
      checks.push({
        id: 'date-order',
        title: 'کنترل صحت توالی تاریخ‌های شروع و پایان فعالیت‌ها',
        status: 'PASS',
        detail: 'در تمامی فعالیت‌های برنامه زمان‌بندی، تاریخ پایان مساوی یا پس از تاریخ شروع است.',
      });
    } else {
      checks.push({
        id: 'date-order',
        title: `خطای منطقی تاریخ در ${scheduleSummary.invalidDateRows.length} فعالیت زمان‌بندی`,
        status: 'ERROR',
        detail: `در فعالیت‌های (${scheduleSummary.invalidDateRows.map((r) => r.activityId).join('، ')}) تاریخ پایان قبل از تاریخ شروع ثبت شده است.`,
        actionLabel: 'اصلاح خودکار تاریخ‌های معکوس',
        onFix: () => {
          setScheduleRows((prev) =>
            prev.map((r) => {
              if (r.startDate && r.endDate && shamsiDiffDays(r.startDate, r.endDate) < 0) {
                const dur = Math.max(1, Number(r.durationDays) || 30);
                return { ...r, endDate: addDaysToShamsiDate(r.startDate, dur), durationDays: dur };
              }
              return r;
            })
          );
        },
      });
    }

    const curLabel = basics.currency || 'ریال';
    const amountDiff = Math.abs(estimateSummary.finalTotal - (Number(basics.initialAmount) || 0));
    if (amountDiff <= 1000 && estimateSummary.finalTotal > 0) {
      checks.push({
        id: 'budget-match',
        title: 'تطابق مبلغ کل برآورد مالی (گام ۲) با مبلغ اولیه قرارداد (گام ۱)',
        status: 'PASS',
        detail: `جمع کل محاسبه‌شده برآورد (${formatThreeByThree(estimateSummary.finalTotal)} ${curLabel}) با مبلغ قرارداد همخوانی کامل دارد.`,
      });
    } else {
      checks.push({
        id: 'budget-match',
        title: 'مغایرت جمع برآورد مالی با مبلغ اولیه ثبت‌شده در گام ۱',
        status: 'WARN',
        detail: `جمع برآورد مالی ${formatThreeByThree(estimateSummary.finalTotal) || '0'} ${curLabel} است اما مبلغ گام ۱ برابر ${formatThreeByThree(basics.initialAmount) || '0'} ${curLabel} وارد شده است.`,
        actionLabel: 'بروزرسانی مبلغ قرارداد با جمع برآورد',
        onFix: () => {
          setBasics((prev) => ({ ...prev, initialAmount: estimateSummary.finalTotal }));
        },
      });
    }

    return checks;
  }, [scheduleSummary, scheduleRows.length, contractType, estimateSummary, lumpSumRows, basics.initialAmount, basics.currency, weightCalcMode]);

  // S-Curve Data Generator for Step 4 Preview
  const sCurveData = useMemo(() => {
    if (scheduleRows.length === 0) return [];
    const startStr = basics.startDate || scheduleRows[0]?.startDate || '1404/01/01';
    const endStr = basics.endDate || scheduleRows[scheduleRows.length - 1]?.endDate || '1404/12/29';
    const totalDays = Math.max(30, shamsiDiffDays(startStr, endStr));
    const steps = 10;
    const points: { label: string; plannedCumulative: number; periodPlanned: number }[] = [];
    let prevCum = 0;

    for (let i = 0; i <= steps; i++) {
      const dayOffset = Math.round((totalDays * i) / steps);
      const pointDate = i === 0 ? startStr : i === steps ? endStr : addDaysToShamsiDate(startStr, dayOffset);
      const totalW = scheduleRows.reduce((s, r) => s + (Number(r.weightFactor) || 0), 0) || 100;
      let cumProgress = 0;

      scheduleRows.forEach((act) => {
        if (!act.startDate || !act.endDate) return;
        const w = Number(act.weightFactor) || 0;
        const p = calculateActivityPlannedProgress(act.startDate, act.endDate, pointDate).plannedProgress;
        cumProgress += (p * w) / totalW;
      });

      const roundedCum = i === steps ? 100 : Number(Math.min(100, Math.max(0, cumProgress)).toFixed(1));
      const periodVal = Number(Math.max(0, roundedCum - prevCum).toFixed(1));
      prevCum = roundedCum;

      points.push({
        label: pointDate.slice(0, 7),
        plannedCumulative: roundedCum,
        periodPlanned: periodVal,
      });
    }
    return points;
  }, [scheduleRows, basics.startDate, basics.endDate]);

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
          setVisiblePriceListTableIds((prev) => ({ ...prev, [newId]: true }));
          setShowPriceListLibrary(true);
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

  // Smart Auto-Weight Calculator for Step 3
  const handleAutoCalculateScheduleWeights = (mode: 'BUDGET' | 'DURATION') => {
    if (scheduleRows.length === 0) return;

    const budgetByCode = new Map<string, number>();
    if (contractType === 'CBS') {
      cbsRows.forEach((r) => {
        budgetByCode.set(r.cbsCode.trim().toLowerCase(), Number(r.approvedBudget) || 0);
        budgetByCode.set(r.wbsCode.trim().toLowerCase(), Number(r.approvedBudget) || 0);
      });
    } else if (contractType === 'UNIT_PRICE') {
      unitPriceRows.forEach((r) => {
        const amt = (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0) * totalUnitPriceCoefficient;
        budgetByCode.set(r.rowCode.trim().toLowerCase(), amt);
      });
    } else if (contractType === 'COST_PLUS') {
      costPlusRows.forEach((r) => {
        budgetByCode.set(r.sectionCode.trim().toLowerCase(), Number(r.estimatedCeiling) || 0);
      });
    } else if (contractType === 'LUMP_SUM') {
      lumpSumRows.forEach((r) => {
        const amt = ((Number(basics.initialAmount) || 0) * (Number(r.weightPercent) || 0)) / 100;
        budgetByCode.set(r.milestoneCode.trim().toLowerCase(), amt);
      });
    }

    const rawValues = scheduleRows.map((row, idx) => {
      if (mode === 'BUDGET') {
        const byLink = budgetByCode.get((row.linkedContractCode || '').trim().toLowerCase());
        const byWbs = budgetByCode.get((row.wbsCode || '').trim().toLowerCase());
        if (byLink && byLink > 0) return byLink;
        if (byWbs && byWbs > 0) return byWbs;
        if (contractType === 'CBS' && cbsRows[idx]) return Number(cbsRows[idx].approvedBudget) || 1;
        if (contractType === 'UNIT_PRICE' && unitPriceRows[idx]) {
          return (Number(unitPriceRows[idx].quantity) || 0) * (Number(unitPriceRows[idx].unitPrice) || 0);
        }
        if (contractType === 'COST_PLUS' && costPlusRows[idx]) return Number(costPlusRows[idx].estimatedCeiling) || 1;
      }
      return Math.max(1, Number(row.durationDays) || 1);
    });

    const totalRaw = rawValues.reduce((s, v) => s + v, 0) || scheduleRows.length;
    let runningWeight = 0;

    const updated = scheduleRows.map((row, idx) => {
      if (idx === scheduleRows.length - 1) {
        const finalW = Number(Math.max(0, 100 - runningWeight).toFixed(2));
        return { ...row, weightFactor: finalW };
      }
      const w = Number(((rawValues[idx] / totalRaw) * 100).toFixed(2));
      runningWeight += w;
      return { ...row, weightFactor: w };
    });

    setScheduleRows(updated);
  };

  // Sync Step 2 Estimate Rows -> Step 3 Schedule Activities with 1 click
  const handleGenerateScheduleFromEstimate = () => {
    const startBase = basics.startDate || '1404/01/15';
    const totalContractDays = Math.max(30, shamsiDiffDays(basics.startDate, basics.endDate) || 365);

    let generated: ScheduleActivityRow[] = [];
    if (contractType === 'CBS') {
      const totalB = cbsRows.reduce((s, r) => s + (Number(r.approvedBudget) || 0), 0) || 1;
      const sliceDays = Math.max(15, Math.floor(totalContractDays / Math.max(1, cbsRows.length)));
      let runningW = 0;
      generated = cbsRows.map((r, idx) => {
        const sDate = addDaysToShamsiDate(startBase, idx * sliceDays);
        const eDate = idx === cbsRows.length - 1 ? basics.endDate : addDaysToShamsiDate(sDate, sliceDays);
        const w = idx === cbsRows.length - 1
          ? Number(Math.max(0, 100 - runningW).toFixed(2))
          : Number((((Number(r.approvedBudget) || 0) / totalB) * 100).toFixed(2));
        runningW += w;
        return {
          id: `act_gen_${idx}`,
          activityId: `A${1010 + idx * 10}`,
          wbsCode: r.wbsCode || `WBS-1.${idx + 1}`,
          name: r.workPackageTitle,
          activityType: 'NORMAL',
          durationDays: sliceDays,
          startDate: sDate,
          endDate: eDate,
          predecessors: idx > 0 ? `A${1010 + (idx - 1) * 10}` : '-',
          weightFactor: w,
          linkedContractCode: r.cbsCode,
        };
      });
    } else if (contractType === 'UNIT_PRICE') {
      const totalB = unitPriceRows.reduce((s, r) => s + (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0), 0) || 1;
      const sliceDays = Math.max(15, Math.floor(totalContractDays / Math.max(1, unitPriceRows.length)));
      let runningW = 0;
      generated = unitPriceRows.map((r, idx) => {
        const sDate = addDaysToShamsiDate(startBase, idx * sliceDays);
        const eDate = idx === unitPriceRows.length - 1 ? basics.endDate : addDaysToShamsiDate(sDate, sliceDays);
        const rowAmt = (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0);
        const w = idx === unitPriceRows.length - 1
          ? Number(Math.max(0, 100 - runningW).toFixed(2))
          : Number(((rowAmt / totalB) * 100).toFixed(2));
        runningW += w;
        return {
          id: `act_gen_${idx}`,
          activityId: `A${1010 + idx * 10}`,
          wbsCode: `WBS-1.${idx + 1}`,
          name: r.description,
          activityType: 'NORMAL',
          durationDays: sliceDays,
          startDate: sDate,
          endDate: eDate,
          predecessors: idx > 0 ? `A${1010 + (idx - 1) * 10}` : '-',
          weightFactor: w,
          linkedContractCode: r.rowCode,
        };
      });
    } else if (contractType === 'LUMP_SUM') {
      const sliceDays = Math.max(15, Math.floor(totalContractDays / Math.max(1, lumpSumRows.length)));
      generated = lumpSumRows.map((r, idx) => {
        const sDate = addDaysToShamsiDate(startBase, idx * sliceDays);
        const eDate = idx === lumpSumRows.length - 1 ? basics.endDate : addDaysToShamsiDate(sDate, sliceDays);
        return {
          id: `act_gen_${idx}`,
          activityId: `M${1010 + idx * 10}`,
          wbsCode: `WBS-1.${idx + 1}`,
          name: r.description,
          activityType: 'MILESTONE',
          durationDays: sliceDays,
          startDate: sDate,
          endDate: eDate,
          predecessors: idx > 0 ? `M${1010 + (idx - 1) * 10}` : '-',
          weightFactor: Number(r.weightPercent) || 0,
          linkedContractCode: r.milestoneCode,
        };
      });
    } else {
      const totalB = costPlusRows.reduce((s, r) => s + (Number(r.estimatedCeiling) || 0), 0) || 1;
      const sliceDays = Math.max(15, Math.floor(totalContractDays / Math.max(1, costPlusRows.length)));
      let runningW = 0;
      generated = costPlusRows.map((r, idx) => {
        const sDate = addDaysToShamsiDate(startBase, idx * sliceDays);
        const eDate = idx === costPlusRows.length - 1 ? basics.endDate : addDaysToShamsiDate(sDate, sliceDays);
        const w = idx === costPlusRows.length - 1
          ? Number(Math.max(0, 100 - runningW).toFixed(2))
          : Number((((Number(r.estimatedCeiling) || 0) / totalB) * 100).toFixed(2));
        runningW += w;
        return {
          id: `act_gen_${idx}`,
          activityId: `A${1010 + idx * 10}`,
          wbsCode: `WBS-1.${idx + 1}`,
          name: r.sectionTitle,
          activityType: 'NORMAL',
          durationDays: sliceDays,
          startDate: sDate,
          endDate: eDate,
          predecessors: idx > 0 ? `A${1010 + (idx - 1) * 10}` : '-',
          weightFactor: w,
          linkedContractCode: r.sectionCode,
        };
      });
    }

    if (generated.length > 0) {
      setScheduleRows(generated);
    }
  };

  // Download Excel Template for Step 2 (Dynamic by Contract Type)
  const handleDownloadEstimateTemplate = () => {
    let rows: any[] = [];
    let sheetName = 'Financial_Estimate';

    if (contractType === 'UNIT_PRICE') {
      sheetName = 'UnitPrice_BOQ';
      rows = [
        {
          'رشته': 'ابنیه',
          'کد ردیف': '010101',
          'شرح آیتم': 'تخریب دیوارهای آجری با ملات ماسه سیمان',
          'واحد': 'مترمکعب',
          'مقدار اولیه': 120,
          'بهای واحد': 1850000,
        },
        {
          'رشته': 'ابنیه',
          'کد ردیف': '020202',
          'شرح آیتم': 'خاکبرداری با ماشین در زمین‌های درجه ۲ و ۳',
          'واحد': 'مترمکعب',
          'مقدار اولیه': 2500,
          'بهای واحد': 1200000,
        },
      ];
    } else if (contractType === 'CBS') {
      sheetName = 'CBS_Budget';
      rows = [
        {
          'کد WBS': 'WBS-1.1',
          'کد مرکز هزینه (CBS)': '01.01',
          'عنوان بسته کاری': 'تجهیز کارگاه و عملیات خاکی',
          'نوع هزینه': 'ماشین‌آلات و تجهیزات',
          'واحد': 'بسته کاری',
          'مقدار': 1,
          'بهای واحد': 10000000000,
          'بودجه مصوب': 10000000000,
        },
        {
          'کد WBS': 'WBS-1.2',
          'کد مرکز هزینه (CBS)': '01.02',
          'عنوان بسته کاری': 'اسکلت بتنی و سازه اصلی',
          'نوع هزینه': 'مواد و مصالح',
          'واحد': 'مترمکعب',
          'مقدار': 1000,
          'بهای واحد': 25000000,
          'بودجه مصوب': 25000000000,
        },
      ];
    } else if (contractType === 'LUMP_SUM') {
      sheetName = 'LumpSum_Milestones';
      rows = [
        {
          'کد مرحله (Milestone)': 'M-01',
          'شرح مرحله کاری': 'تجهیز کارگاه و تکمیل نقشه‌های شاپ',
          'درصد وزنی از کل قرارداد': 20,
          'شرط پرداخت': 'تایید صورت‌جلسه تجهیز کارگاه توسط مهندس مشاور',
        },
        {
          'کد مرحله (Milestone)': 'M-02',
          'شرح مرحله کاری': 'اتمام اسکلت و سفت‌کاری',
          'درصد وزنی از کل قرارداد': 50,
          'شرط پرداخت': 'تایید آزمایش‌های کنترل کیفیت و RFI سازه',
        },
        {
          'کد مرحله (Milestone)': 'M-03',
          'شرح مرحله کاری': 'نصب تجهیزات، راه‌اندازی و تحویل موقت',
          'درصد وزنی از کل قرارداد': 30,
          'شرط پرداخت': 'صدور صورت‌جلسه تحویل موقت',
        },
      ];
    } else {
      sheetName = 'CostPlus_Sections';
      rows = [
        {
          'کد بخش': 'SEC-01',
          'عنوان بخش اجرایی': 'بخش عملیات ابنیه و سازه بتنی',
          'سقف بودجه برآوردی': 18000000000,
        },
        {
          'کد بخش': 'SEC-02',
          'عنوان بخش اجرایی': 'بخش تجهیزات مکانیکال و الکتریکال',
          'سقف بودجه برآوردی': 22000000000,
        },
      ];
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, `Template_${contractType}_Estimate.xlsx`);
  };

  // Download Excel Template for Step 3 (Baseline Schedule)
  const handleDownloadScheduleTemplate = () => {
    const rows = [
      {
        'کد فعالیت (Activity ID)': 'A1010',
        'کد ساختار شکست (WBS Code)': 'WBS-1.1',
        'نام فعالیت': 'تجهیز کارگاه و عملیات خاکی',
        'نوع فعالیت': 'عادی',
        'مدت زمان (روز)': 60,
        'تاریخ شروع': basics.startDate || '1404/01/15',
        'تاریخ پایان': '1404/03/15',
        'پیش‌نیازها (Predecessors)': '-',
        'ضریب وزنی (Weight Factor)': 20,
        'کد اتصال به قرارداد (Linked Contract Code)': 'CBS-101',
      },
      {
        'کد فعالیت (Activity ID)': 'A1020',
        'کد ساختار شکست (WBS Code)': 'WBS-1.2',
        'نام فعالیت': 'اجرای فونداسیون و سازه اصلی',
        'نوع فعالیت': 'عادی',
        'مدت زمان (روز)': 150,
        'تاریخ شروع': '1404/03/16',
        'تاریخ پایان': '1404/08/15',
        'پیش‌نیازها (Predecessors)': 'A1010',
        'ضریب وزنی (Weight Factor)': 50,
        'کد اتصال به قرارداد (Linked Contract Code)': 'CBS-102',
      },
      {
        'کد فعالیت (Activity ID)': 'A1030',
        'کد ساختار شکست (WBS Code)': 'WBS-1.3',
        'نام فعالیت': 'نصب تجهیزات، تست و تحویل موقت',
        'نوع فعالیت': 'مایلستون',
        'مدت زمان (روز)': 130,
        'تاریخ شروع': '1404/08/16',
        'تاریخ پایان': basics.endDate || '1404/12/25',
        'پیش‌نیازها (Predecessors)': 'A1020',
        'ضریب وزنی (Weight Factor)': 30,
        'کد اتصال به قرارداد (Linked Contract Code)': 'CBS-103',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Baseline_Schedule');
    XLSX.writeFile(wb, 'Template_Baseline_Schedule.xlsx');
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

        let fieldDefs: { key: string; label: string; keywords: string[] }[] = [];
        if (targetStep === 'ESTIMATE') {
          if (contractType === 'UNIT_PRICE') {
            fieldDefs = [
              { key: 'discipline', label: 'رشته', keywords: ['رشته', 'discipline'] },
              { key: 'rowCode', label: 'کد ردیف', keywords: ['کد ردیف', 'شماره ردیف', 'کد فهرست', 'شماره فهرست', 'کد', 'ردیف', 'code', 'item'] },
              { key: 'description', label: 'شرح آیتم', keywords: ['شرح آیتم', 'شرح', 'عنوان', 'description'] },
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
              { key: 'unit', label: 'واحد', keywords: ['واحد سنجش', 'واحد', 'unit'] },
              { key: 'quantity', label: 'مقدار', keywords: ['مقدار', 'حجم', 'تعداد', 'qty', 'quantity'] },
              { key: 'unitPrice', label: 'بهای واحد', keywords: ['بهای واحد', 'نرخ واحد', 'فی', 'unit price'] },
              { key: 'approvedBudget', label: 'بودجه مصوب', keywords: ['بودجه مصوب', 'بودجه', 'مبلغ', 'budget', 'amount'] },
            ];
          } else if (contractType === 'LUMP_SUM') {
            fieldDefs = [
              { key: 'milestoneCode', label: 'کد مرحله (Milestone)', keywords: ['کد مرحله', 'milestone', 'کد'] },
              { key: 'description', label: 'شرح مرحله کاری', keywords: ['شرح مرحله', 'شرح', 'عنوان'] },
              { key: 'weightPercent', label: 'درصد وزنی از کل قرارداد', keywords: ['درصد وزنی', 'وزن', 'درصد', 'weight'] },
              { key: 'paymentCondition', label: 'شرط پرداخت', keywords: ['شرط پرداخت', 'شرط', 'تحویل'] },
            ];
          } else {
            fieldDefs = [
              { key: 'sectionCode', label: 'کد بخش', keywords: ['کد بخش', 'کد', 'code'] },
              { key: 'sectionTitle', label: 'عنوان بخش اجرایی', keywords: ['عنوان بخش', 'عنوان', 'شرح'] },
              { key: 'estimatedCeiling', label: 'سقف بودجه برآوردی', keywords: ['سقف بودجه', 'بودجه', 'سقف', 'مبلغ'] },
            ];
          }
        } else {
          fieldDefs = [
            { key: 'activityId', label: 'کد فعالیت (Activity ID)', keywords: ['کد فعالیت', 'activity id', 'شناسه'] },
            { key: 'wbsCode', label: 'کد ساختار شکست (WBS Code)', keywords: ['کد ساختار شکست', 'wbs'] },
            { key: 'name', label: 'نام فعالیت', keywords: ['نام فعالیت', 'شرح', 'عنوان', 'activity name'] },
            { key: 'activityType', label: 'نوع فعالیت (عادی / مایلستون)', keywords: ['نوع فعالیت', 'نوع', 'type'] },
            { key: 'durationDays', label: 'مدت زمان (روز)', keywords: ['مدت زمان', 'مدت', 'روز', 'duration'] },
            { key: 'startDate', label: 'تاریخ شروع', keywords: ['تاریخ شروع', 'شروع', 'start'] },
            { key: 'endDate', label: 'تاریخ پایان', keywords: ['تاریخ پایان', 'پایان', 'finish', 'end'] },
            { key: 'predecessors', label: 'پیش‌نیازها (Predecessors)', keywords: ['پیشنیاز', 'پیش‌نیاز', 'predecessor'] },
            { key: 'weightFactor', label: 'ضریب وزنی (Weight Factor)', keywords: ['ضریب وزنی', 'وزن', 'weight'] },
            { key: 'linkedContractCode', label: 'کد اتصال به قرارداد', keywords: ['کد اتصال', 'قرارداد', 'cbs', 'linked'] },
          ];
        }

        const autoMap: Record<string, number> = {};
        const usedCols = new Set<number>();
        let exactMatches = 0;

        fieldDefs.forEach((fd, fdIdx) => {
          const matchedCol = headers.findIndex((h, colIdx) => {
            if (usedCols.has(colIdx)) return false;
            const low = h.toLowerCase();
            if (fd.key === 'unit' && (low.includes('بها') || low.includes('قیمت') || low.includes('مبلغ') || low.includes('فی'))) {
              return false;
            }
            return fd.keywords.some((kw) => low.includes(kw.toLowerCase()));
          });
          if (matchedCol !== -1) {
            autoMap[fd.key] = matchedCol;
            usedCols.add(matchedCol);
            exactMatches++;
          } else {
            autoMap[fd.key] = Math.min(fdIdx, headers.length - 1);
          }
        });

        if (exactMatches < fieldDefs.length) {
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
    if (targetStep === 'ESTIMATE') {
      if (contractType === 'UNIT_PRICE') {
        const parsed: UnitPriceEstimateRow[] = dataRows.map((r, i) => {
          const rawCode = toEnglishDigits(String(r[colMap.rowCode] || `01010${i + 1}`).trim());
          const digits = rawCode.replace(/[^0-9]/g, '');
          const code = digits.length === 5 ? digits.padStart(6, '0') : rawCode;
          const chCode = extractChapterCodeFromRowCode(code);
          return {
            id: `up_imp_${Date.now()}_${i}`,
            discipline: String(r[colMap.discipline] || 'ابنیه').trim(),
            chapter: chCode ? `فصل ${chCode}` : '',
            rowCode: code,
            description: String(r[colMap.description] || `آیتم فهرست‌بها ${i + 1}`).trim(),
            unit: String(r[colMap.unit] || 'مترمکعب').trim(),
            quantity: parseNumeric(r[colMap.quantity], 1),
            unitPrice: parseNumeric(r[colMap.unitPrice], 0),
            itemType: code.includes('*') ? 'STARRED' : 'NORMAL',
          };
        });
        if (parsed.length > 0) setUnitPriceRows(parsed);
      } else if (contractType === 'CBS') {
        const parsed: CbsEstimateRow[] = dataRows.map((r, i) => {
          const qty = parseNumeric(r[colMap.quantity], 1) || 1;
          const uPrice = parseNumeric(r[colMap.unitPrice], 0);
          const rawBudget = parseNumeric(r[colMap.approvedBudget], 0);
          const budget = rawBudget > 0 ? rawBudget : qty * uPrice;
          return {
            id: `cbs_imp_${Date.now()}_${i}`,
            wbsCode: String(r[colMap.wbsCode] || `WBS-1.${i + 1}`).trim(),
            cbsCode: String(r[colMap.cbsCode] || `01.0${i + 1}`).trim(),
            workPackageTitle: String(r[colMap.workPackageTitle] || `بسته کاری ${i + 1}`).trim(),
            costType: (String(r[colMap.costType] || 'مواد و مصالح').trim() as any) || 'مواد و مصالح',
            unit: String(r[colMap.unit] || 'بسته کاری').trim(),
            quantity: qty,
            unitPrice: uPrice > 0 ? uPrice : (qty > 0 ? Math.round(budget / qty) : budget),
            approvedBudget: budget,
          };
        });
        if (parsed.length > 0) setCbsRows(parsed);
      } else if (contractType === 'LUMP_SUM') {
        const parsed: LumpSumMilestoneRow[] = dataRows.map((r, i) => ({
          id: `ls_imp_${Date.now()}_${i}`,
          milestoneCode: String(r[colMap.milestoneCode] || `M-0${i + 1}`).trim(),
          description: String(r[colMap.description] || `مرحله پرداخت ${i + 1}`).trim(),
          weightPercent: parseNumeric(r[colMap.weightPercent], 0),
          paymentCondition: String(r[colMap.paymentCondition] || 'تایید دستگاه نظارت').trim(),
        }));
        if (parsed.length > 0) setLumpSumRows(parsed);
      } else {
        const parsed: CostPlusSectionRow[] = dataRows.map((r, i) => ({
          id: `cp_imp_${Date.now()}_${i}`,
          sectionCode: String(r[colMap.sectionCode] || `SEC-0${i + 1}`).trim(),
          sectionTitle: String(r[colMap.sectionTitle] || `بخش اجرایی ${i + 1}`).trim(),
          costCategory: 'نیروی انسانی و پیمانکاران جزء',
          estimatedCeiling: parseNumeric(r[colMap.estimatedCeiling], 0),
        }));
        if (parsed.length > 0) setCostPlusRows(parsed);
      }
    } else {
      const parsed: ScheduleActivityRow[] = dataRows.map((r, i) => {
        const rawType = String(r[colMap.activityType] || '').trim();
        const isMilestone = rawType.includes('مایلستون') || rawType.toLowerCase().includes('milestone');
        const sDate = toEnglishDigits(String(r[colMap.startDate] || basics.startDate || '1404/01/15').trim());
        const dur = parseNumeric(r[colMap.durationDays], isMilestone ? 0 : 30);
        const eDateRaw = toEnglishDigits(String(r[colMap.endDate] || '').trim());
        const eDate = eDateRaw || addDaysToShamsiDate(sDate, dur);
        return {
          id: `sch_imp_${Date.now()}_${i}`,
          activityId: String(r[colMap.activityId] || `A${1010 + i * 10}`).trim(),
          wbsCode: String(r[colMap.wbsCode] || `WBS-1.${i + 1}`).trim(),
          name: String(r[colMap.name] || `فعالیت ${i + 1}`).trim(),
          activityType: isMilestone ? 'MILESTONE' : 'NORMAL',
          durationDays: dur,
          startDate: sDate,
          endDate: eDate,
          predecessors: String(r[colMap.predecessors] || '-').trim(),
          weightFactor: parseNumeric(r[colMap.weightFactor], 0),
          linkedContractCode: String(r[colMap.linkedContractCode] || '').trim(),
        };
      });
      if (parsed.length > 0) setScheduleRows(parsed);
    }
    setColMapModal((prev) => ({ ...prev, isOpen: false }));
  };

  // Print Official A4 Contract Preview in Step 4
  const handlePrintWizardPreview = () => {
    const html = `<!DOCTYPE html>
      <html lang="fa" dir="rtl">
      <head>
        <meta charset="UTF-8" />
        <title>شناسنامه رسمی پیمان - ${basics.number}</title>
        <style>
          body { font-family: Tahoma, Vazir, sans-serif; direction: rtl; padding: 28px; color: #1c1917; line-height: 1.6; }
          .header { border-bottom: 3px solid #d97706; padding-bottom: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center; }
          .title { font-size: 18px; font-weight: bold; }
          .box { border: 1px solid #d6d3d1; border-radius: 10px; padding: 14px; margin-bottom: 16px; }
          .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; font-size: 12px; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 10px; }
          th, td { border: 1px solid #d6d3d1; padding: 6px 8px; text-align: right; }
          th { background: #f5f5f4; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="title">شناسنامه رسمی پیمان، برآورد اولیه و برنامه زمان‌بندی مبنا</div>
            <div style="font-size:12px;color:#57534e;">عنوان: ${basics.title} | شماره: ${basics.number}</div>
          </div>
          <div style="font-size:12px;font-weight:bold;">تاریخ چاپ: ${getTodayShamsi()}</div>
        </div>
        <div class="box">
          <div class="grid">
            <div><strong>کارفرما:</strong> ${basics.employer}</div>
            <div><strong>پیمانکار:</strong> ${basics.contractor}</div>
            <div><strong>مشاور:</strong> ${basics.consultant}</div>
            <div><strong>الگوی پیمان:</strong> ${contractType}</div>
            <div><strong>تاریخ شروع و پایان:</strong> ${basics.startDate} الی ${basics.endDate}</div>
            <div><strong>مبلغ کل برآورد:</strong> ${estimateSummary.finalTotal.toLocaleString('fa-IR')} ${basics.currency}</div>
          </div>
        </div>
        <div class="box">
          <strong>برنامه زمان‌بندی خط مبنا (${scheduleRows.length} فعالیت - مجموع وزن: ${scheduleSummary.totalWeight}٪)</strong>
          <table>
            <thead>
              <tr><th>کد</th><th>کد WBS</th><th>نام فعالیت</th><th>شروع</th><th>پایان</th><th>مدت</th><th>وزن (٪)</th></tr>
            </thead>
            <tbody>
              ${scheduleRows.map((r) => `<tr><td>${r.activityId}</td><td>${r.wbsCode}</td><td>${r.name}</td><td>${r.startDate}</td><td>${r.endDate}</td><td>${r.durationDays}</td><td>${r.weightFactor}%</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </body>
      </html>`;
    const iframe = document.createElement('iframe');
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
        setTimeout(() => document.body.removeChild(iframe), 2000);
      }, 300);
    }
  };

  // FINAL SUBMIT (Step 4 -> Save Contract + Sync Estimate, CBS, Schedule & Advanced Workspace Extras)
  const handleFinalSubmit = () => {
    const durationDays = Math.max(1, shamsiDiffDays(basics.startDate, basics.endDate) || 365);
    const userEnteredInitialAmount = Number(basics.initialAmount) || 0;
    const wasInitialAmountEditedInStep1 =
      editingProject &&
      userEnteredInitialAmount > 0 &&
      userEnteredInitialAmount !== Number(editingProject.initialBudget || 0);
    const finalContractAmount = wasInitialAmountEditedInStep1
      ? userEnteredInitialAmount
      : estimateSummary.finalTotal > 0
      ? estimateSummary.finalTotal
      : userEnteredInitialAmount;

    const targetProjIdStr = editingProject ? String(editingProject.id) : String(selectedProjectId);
    let step2Mapping: CbsMappingItem[] = [];

    if (contractType === 'UNIT_PRICE') {
      step2Mapping = unitPriceRows.map((r, idx) => {
        const chMult = getRowChapterMultiplier(r);
        const autoCh = extractChapterCodeFromRowCode(r.rowCode);
        const rowAmt = Math.round((Number(r.quantity) || 0) * (Number(r.unitPrice) || 0) * totalUnitPriceCoefficient * chMult);
        const finWeight = finalContractAmount > 0 ? Number(((rowAmt / finalContractAmount) * 100).toFixed(2)) : 0;
        return {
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
      step2Mapping = cbsRows.map((r, idx) => {
        const qty = Number(r.quantity || 1) || 1;
        const amt = Number(r.approvedBudget) || qty * (Number(r.unitPrice) || 0);
        const uPrice = Number(r.unitPrice || 0) > 0 ? Number(r.unitPrice) : qty > 0 ? Math.round(amt / qty) : amt;
        const finWeight = finalContractAmount > 0 ? Number(((amt / finalContractAmount) * 100).toFixed(2)) : 0;
        return {
          cbsCode: r.cbsCode || r.wbsCode || `CBS-${idx + 1}`,
          wbsCode: r.wbsCode || r.cbsCode || `WBS-1.${idx + 1}`,
          description: r.workPackageTitle,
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
        };
      });
    } else if (contractType === 'LUMP_SUM') {
      step2Mapping = lumpSumRows.map((r, idx) => {
        const amt = Math.round(((Number(finalContractAmount || basics.initialAmount) || 0) * (Number(r.weightPercent) || 0)) / 100);
        return {
          cbsCode: r.milestoneCode || `M-0${idx + 1}`,
          description: r.description,
          milestoneCondition: r.paymentCondition,
          unit: 'مرحله (Milestone)',
          quantity: 1,
          unitPrice: amt,
          allocatedAmount: amt,
          weightPercent: Number(r.weightPercent) || 0,
          financialWeightPercent: Number(r.weightPercent) || 0,
          baselineStartDate: basics.startDate,
          baselineEndDate: basics.endDate,
          durationDays,
          predecessorCodes: '',
        };
      });
    } else {
      step2Mapping = costPlusRows.map((r, idx) => {
        const feePct = getCostPlusRowFeePct(r);
        const amt = Math.round((Number(r.estimatedCeiling) || 0) * (1 + feePct / 100));
        const finWeight = finalContractAmount > 0 ? Number(((amt / finalContractAmount) * 100).toFixed(2)) : 0;
        return {
          cbsCode: r.sectionCode || `SEC-0${idx + 1}`,
          description: r.sectionTitle,
          costCategory: r.costCategory || 'نیروی انسانی و پیمانکاران جزء',
          costPlusFeePercent: feePct,
          unit: 'سقف بودجه بخش',
          quantity: 1,
          unitPrice: amt,
          allocatedAmount: amt,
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
    // ensuring additions, deletions, renames, weights, dates, and predecessors NEVER vanish on save/reopen.
    let unifiedMapping: CbsMappingItem[] = [];
    if (scheduleRows.length > 0) {
      unifiedMapping = scheduleRows.map((act, idx) => {
        const linkedKey = normMatchKey(act.linkedContractCode);
        const wbsKey = normMatchKey(act.wbsCode);
        const actIdKey = normMatchKey(act.activityId);
        const matched =
          (linkedKey && step2ByCode.get(linkedKey)) ||
          (wbsKey && step2ByCode.get(wbsKey)) ||
          (actIdKey && step2ByCode.get(actIdKey)) ||
          (!linkedKey && scheduleRows.length === step2Mapping.length ? step2Mapping[idx] : undefined);

        const sDate = act.startDate || matched?.baselineStartDate || basics.startDate;
        const eDate = act.endDate || matched?.baselineEndDate || basics.endDate;
        const calcDur =
          act.activityType === 'MILESTONE'
            ? 0
            : Math.max(1, Number(act.durationDays) || (sDate && eDate ? shamsiDiffDays(sDate, eDate) : durationDays) || 1);
        const weight =
          act.weightFactor !== undefined && act.weightFactor !== null && act.weightFactor !== 0
            ? Number(act.weightFactor)
            : Number(matched?.weightPercent || 0);

        // Compute allocated amount: either sum of BOQ items pointing to this WBS, matched amount, or weighted share
        const matchedAllocation =
          matched?.allocatedAmount ??
          (finalContractAmount > 0 && weight > 0 ? Math.round((finalContractAmount * weight) / 100) : 0);
        const finWeight =
          finalContractAmount > 0 && matchedAllocation > 0
            ? Number(((matchedAllocation / finalContractAmount) * 100).toFixed(2))
            : weight;
        const resolvedCode = String(act.wbsCode || matched?.cbsCode || act.activityId || `WBS-1.${idx + 1}`).trim();
        const linkedCode = String(act.linkedContractCode || matched?.cbsCode || '').trim();

        return {
          cbsCode: resolvedCode,
          wbsCode: resolvedCode,
          activityId: act.activityId || `A${1010 + idx * 10}`,
          activityType: act.activityType || (calcDur === 0 ? 'MILESTONE' : 'NORMAL'),
          linkedContractCode: linkedCode || resolvedCode,
          mappedBoqCodes: linkedCode ? [linkedCode] : matched?.mappedBoqCodes,
          description: act.name?.trim() || matched?.description || `فعالیت ${resolvedCode}`,
          discipline: matched?.discipline,
          disciplineTitle: matched?.disciplineTitle,
          costCategory: matched?.costCategory,
          milestoneCondition: matched?.milestoneCondition,
          costPlusFeePercent: matched?.costPlusFeePercent,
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
          actualProgress: Number(act.actualProgress || 0),
        };
      });
    } else {
      unifiedMapping = step2Mapping;
    }

    const todayShamsi = getTodayShamsi();
    const planningActivitiesForSchedule = (scheduleRows.length > 0
      ? scheduleRows
      : unifiedMapping.map((m, idx) => ({
          id: `act_auto_${idx}`,
          activityId: `A${1010 + idx * 10}`,
          wbsCode: m.cbsCode,
          name: m.description || '',
          activityType: (m.durationDays === 0 ? 'MILESTONE' : 'NORMAL') as 'NORMAL' | 'MILESTONE',
          durationDays: Number(m.durationDays || durationDays),
          startDate: m.baselineStartDate || basics.startDate,
          endDate: m.baselineEndDate || basics.endDate,
          predecessors: m.predecessorCodes || '',
          weightFactor: Number(m.weightPercent || 0),
          linkedContractCode: m.cbsCode,
          actualProgress: Number(m.actualProgress || 0),
        }))
    ).map((act, idx) => {
      const auto = calculateActivityPlannedProgress(act.startDate, act.endDate, todayShamsi);
      const matchedMap =
        unifiedMapping.find((m) => normMatchKey(m.wbsCode || m.cbsCode) === normMatchKey(act.wbsCode)) ||
        unifiedMapping.find((m) => normMatchKey(m.linkedContractCode) === normMatchKey(act.linkedContractCode)) ||
        unifiedMapping[idx];
      return {
        id: `act_wiz_${Date.now()}_${idx}`,
        projectId: targetProjIdStr,
        code: act.wbsCode || act.activityId || `WBS-1.${idx + 1}`,
        activityId: act.activityId,
        title: act.name,
        cbsNodeId: act.linkedContractCode || matchedMap?.cbsCode || act.wbsCode,
        mappedBoqCodes: act.linkedContractCode ? [act.linkedContractCode] : matchedMap?.mappedBoqCodes,
        weightPercent: Number(act.weightFactor) || 0,
        baselineStartDate: act.startDate,
        baselineEndDate: act.endDate,
        durationDays: act.activityType === 'MILESTONE' ? 0 : Number(act.durationDays) || auto.totalDays || 30,
        predecessorCodes: act.predecessors !== '-' ? act.predecessors : '',
        plannedProgress: auto.plannedProgress,
        actualProgress: Number(act.actualProgress) || 0,
        isCriticalPath: act.activityType === 'MILESTONE',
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

    const estimateSource = step2Mapping.length > 0 ? step2Mapping : unifiedMapping;
    const estimateItemsForTechOffice = estimateSource.map((m, idx) => {
      const matchedSched =
        scheduleRows.find((s) => normMatchKey(s.linkedContractCode) === normMatchKey(m.cbsCode)) ||
        scheduleRows.find((s) => normMatchKey(s.wbsCode) === normMatchKey(m.cbsCode)) ||
        scheduleRows[idx];
      return {
        id: `est_wiz_${Date.now()}_${idx}`,
        projectId: targetProjIdStr,
        discipline: m.discipline || 'CIVIL',
        disciplineTitle: m.disciplineTitle || 'فصل 01',
        code: m.cbsCode,
        itemCode: m.cbsCode,
        description: m.description || '',
        unit: m.unit || 'مقطوع',
        quantity: m.quantity || 1,
        unitPrice:
          contractType === 'UNIT_PRICE'
            ? Number(unitPriceRows[idx]?.unitPrice ?? m.unitPrice) || 0
            : m.unitPrice || m.allocatedAmount || 0,
        total: m.allocatedAmount || 0,
        itemType: m.itemType || 'NORMAL',
        weightPercent: m.weightPercent || 0,
        wbsCode: matchedSched?.wbsCode || m.wbsCode || m.cbsCode,
        wbsTitle: matchedSched?.name || m.description,
      };
    });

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
      currentEndDate:
        article29Metrics.totalExtDays > 0
          ? addDaysToShamsiDate(basics.endDate, article29Metrics.totalExtDays)
          : basics.endDate,
      guaranteePeriodMonths: Number(basics.guaranteePeriodMonths) || 12,
      initialAmount: finalContractAmount,
      baseBudgetAmount: estimateSummary.baseSum > 0 ? estimateSummary.baseSum : finalContractAmount,
      currency: basics.currency || 'ریال',
      exchangeRate: 1,
      paymentTerms: basics.paymentTerms,
      billingPeriod: contractType === 'LUMP_SUM' ? 'بر اساس تحقق مراحل (Milestones)' : 'ماهانه',
      adjustmentPeriod:
        contractType === 'UNIT_PRICE'
          ? 'سه ماهه (شاخص تعدیل فهرست‌بها)'
          : contractType === 'CBS' && basics.cbsIsAdjustable
          ? 'تعدیل‌پذیر بر اساس شاخص مصوب / آحاد بها'
          : 'فاقد تعدیل',
      advancePaymentPercent: Number(basics.advancePaymentPercent) || 0,
      advancePaymentAmount: Math.round((finalContractAmount * (Number(basics.advancePaymentPercent) || 0)) / 100),
      advanceRetentionPercent: Number(basics.advancePaymentPercent) || 10,
      advancePaymentDeductionPercent:
        basics.advancePaymentDeductionPercent !== '' && basics.advancePaymentDeductionPercent !== undefined
          ? Number(basics.advancePaymentDeductionPercent)
          : Number(basics.advancePaymentPercent) || 0,
      goodPerformanceRetentionPercent: Number(basics.goodPerformanceRetentionPercent) || 10,
      insurancePercent: Number(basics.insurancePercent) || 5.3,
      taxPercent: basics.isTaxExempt ? 0 : (basics.taxPercent !== '' && basics.taxPercent !== undefined ? Number(basics.taxPercent) : 3),
      isTaxExempt: Boolean(basics.isTaxExempt),
      includeVat: Boolean(basics.includeVat),
      vatPercent: basics.includeVat ? (basics.vatPercent !== '' && basics.vatPercent !== undefined ? Number(basics.vatPercent) : 10) : 0,
      otherDeductions: 'طبق شرایط عمومی پیمان (نشریه ۴۳۱۱)',
      specialConditions:
        contractType === 'UNIT_PRICE'
          ? `ضریب کل پیمان: ${totalUnitPriceCoefficient.toFixed(4)} (${coefficients.map((c) => `${c.title}: ${c.factor}`).join(' × ')})`
          : contractType === 'COST_PLUS'
          ? `مدیریت پیمان با حق‌الزحمه ${managementFeePercent}٪`
          : '',
      cbsMapping: unifiedMapping,
      contractCoefficients: contractType === 'UNIT_PRICE' ? coefficients : undefined,
      managementFeePercent: contractType === 'COST_PLUS' ? Number(managementFeePercent) || 0 : undefined,
      calendarConfig: { workingDays, dailyWorkHours: Number(dailyWorkHours) || 8 },
      scheduleActivities: scheduleRows.map((s) => ({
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
      })),
      warranties,
      revisions,
      attachments: attachments.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.category,
        size: a.size,
        date: a.date,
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
          details: `پیمان «${basics.title}» (${basics.number}) از نوع ${contractType} به مبلغ ${finalContractAmount.toLocaleString('fa-IR')} ${basics.currency || 'ریال'} همراه با ${unifiedMapping.length} ردیف برآورد، ${scheduleRows.length} فعالیت زمان‌بندی، ${warranties.length} سند تضمین و ${revisions.length} الحاقیه ذخیره شد.`,
          date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').slice(0, 5),
        },
      ],
    };

    const advancedExtras: WizardAdvancedExtras = {
      siteDeliveryDate: basics.siteDeliveryDate,
      issueDate: basics.issueDate,
      guaranteePeriodMonths: Number(basics.guaranteePeriodMonths) || 0,
      location: basics.location,
      isTaxExempt: basics.isTaxExempt,
      status: (basics.status as any) || 'ACTIVE',
      projectType: basics.projectType,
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
        revolvingFundAmount: Number(revolvingFundAmount) || 0,
      },
      lumpSumDetails: {
        variationReferencePriceList: lumpSumRefPriceList,
        maxVariationCeilingPercent: Number(lumpSumMaxVariationPct) || 0,
      },
      cbsDetails: {
        isAdjustable: Boolean(basics.cbsIsAdjustable),
        adjustmentIndexType: basics.cbsIsAdjustable ? 'INDEX_BASED' : 'FIXED_NO_ADJUSTMENT',
        advancePaymentDeductionPercent:
          basics.advancePaymentDeductionPercent !== '' && basics.advancePaymentDeductionPercent !== undefined
            ? Number(basics.advancePaymentDeductionPercent)
            : Number(basics.advancePaymentPercent) || 0,
        includeVat: Boolean(basics.includeVat),
        vatPercent: basics.includeVat ? (basics.vatPercent !== '' && basics.vatPercent !== undefined ? Number(basics.vatPercent) : 10) : 0,
      },
    };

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
                  onClick={() => setCurrentStep(4)}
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
                  onClick={() => setCurrentStep(st.num)}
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
          {/* ========================================================= */}
          {/* STEP 1: CONTRACT BASICS, 4 CARDS & INTEGRATED WORKSPACE   */}
          {/* ========================================================= */}
          {currentStep === 1 && (
            <div className="space-y-6 animate-fadeIn">
              {/* 4 Selectable Contract Type Cards */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-stone-800 dark:text-slate-100">
                    ۱. انتخاب نوع قرارداد (فرم‌های برآورد و زمان‌بندی به صورت پویا بر اساس انتخاب شما تغییر می‌کنند)
                  </h3>
                  <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                    الگوی انتخابی: {CONTRACT_TYPE_CARDS.find((c) => c.id === contractType)?.title || 'انتخاب نشده (لطفا یک گزینه را انتخاب کنید)'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {CONTRACT_TYPE_CARDS.map((card) => {
                    const Icon = card.icon;
                    const selected = contractType === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => setContractType(card.id)}
                        className={`p-4 rounded-2xl border text-right transition-all flex flex-col justify-between cursor-pointer ${
                          selected
                            ? 'bg-amber-50/90 dark:bg-amber-950/30 border-2 border-amber-500 shadow-md'
                            : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-800 hover:border-amber-300'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-3">
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                                selected
                                  ? 'bg-amber-500 text-stone-950 shadow-sm'
                                  : 'bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300'
                              }`}
                            >
                              <Icon size={20} />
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
                          <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-2 leading-relaxed">
                            {card.desc}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Clean Basic Fields Card */}
              <div className="bg-white dark:bg-slate-900 p-5 md:p-6 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 dark:border-slate-800 pb-3">
                  <h3 className="text-sm font-black text-stone-800 dark:text-slate-100">
                    ۲. مشخصات پایه، ارکان و مبلغ اولیه قرارداد
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={basics.projectType}
                      onChange={(e) => setBasics({ ...basics, projectType: e.target.value })}
                      className="px-2.5 py-1 bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-700 dark:text-slate-200"
                      title="حوزه / گروه پروژه"
                    >
                      <option value="">انتخاب گروه پروژه...</option>
                      <option value="عمرانی و زیرساختی">پروژه عمرانی و زیرساختی</option>
                      <option value="ساختمانی و ابنیه">پروژه ساختمانی و ابنیه</option>
                      <option value="صنعتی و نفت/گاز">پروژه صنعتی و نفت/گاز</option>
                      <option value="تاسیساتی و آب/برق">پروژه تاسیساتی و آب/برق</option>
                      <option value="EPC (طراحی، تامین و ساخت)">پیمان EPC</option>
                    </select>

                    <select
                      value={basics.status}
                      onChange={(e) => setBasics({ ...basics, status: e.target.value as any })}
                      className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-black text-emerald-800 dark:text-emerald-300"
                      title="وضعیت چرخه عمر پیمان"
                    >
                      <option value="">انتخاب وضعیت پیمان...</option>
                      <option value="ACTIVE">وضعیت: ابلاغ و در حال اجرا</option>
                      <option value="REGISTERED">وضعیت: ثبت اولیه</option>
                      <option value="PENDING">وضعیت: تعلیق / رسیدگی</option>
                      <option value="COMPLETED">وضعیت: تحویل موقت / قطعی</option>
                      <option value="ARCHIVED">وضعیت: اختتام و بایگانی</option>
                    </select>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-bold text-stone-500">واحد مالی:</span>
                      <select
                        value={basics.currency}
                        onChange={(e) => handleCurrencyChange(e.target.value as any)}
                        className="px-3 py-1 bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-black text-stone-800 dark:text-white"
                      >
                        <option value="">انتخاب واحد مالی...</option>
                        <option value="ریال">ریال</option>
                        <option value="تومان">تومان</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2 space-y-1">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 block">
                      عنوان پروژه / قرارداد *
                    </label>
                    <input
                      type="text"
                      value={basics.title}
                      onChange={(e) => setBasics({ ...basics, title: e.target.value })}
                      placeholder="مثال: عملیات اجرایی احداث مخزن و ایستگاه پمپاژ..."
                      className="w-full px-4 py-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 block">
                      شماره قرارداد *
                    </label>
                    <input
                      type="text"
                      value={basics.number}
                      onChange={(e) => setBasics({ ...basics, number: e.target.value })}
                      placeholder="مثال: CON-1404-101"
                      className="w-full px-4 py-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 block">
                      سازمان کارفرما (و تخصیص به مدیر پروژه کارفرما) *
                    </label>
                    {employerOrgs.length > 0 && (
                      <select
                        value={basics.employerOrgId || ''}
                        onChange={(e) => {
                          const orgId = e.target.value;
                          const org = employerOrgs.find(o => o.id === orgId);
                          setBasics({
                            ...basics,
                            employerOrgId: orgId,
                            employer: org ? org.name : basics.employer,
                          });
                        }}
                        className="w-full px-3 py-2 bg-amber-50/70 dark:bg-slate-800 border border-amber-300 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        <option value="">-- انتخاب از سازمان‌های کارفرمای ثبت‌شده در سامانه --</option>
                        {employerOrgs.map(org => {
                          const pmName = getOrgProjectManagerName(org.id);
                          return (
                            <option key={org.id} value={org.id}>
                              {org.name}{pmName ? ` (مدیر پروژه: ${pmName})` : ''}
                            </option>
                          );
                        })}
                      </select>
                    )}
                    <input
                      type="text"
                      value={basics.employer}
                      onChange={(e) => setBasics({ ...basics, employer: e.target.value })}
                      placeholder="نام رسمی دستگاه اجرایی / کارفرما..."
                      className="w-full px-4 py-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                    {basics.employerOrgId && (
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 block">
                        ✓ اتصال خودکار قرارداد به این سازمان کارفرما و مدیر پروژه آن
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 block">
                      سازمان پیمانکار (و تخصیص به مدیر پروژه پیمانکار) *
                    </label>
                    {contractorOrgs.length > 0 && (
                      <select
                        value={basics.contractorOrgId || ''}
                        onChange={(e) => {
                          const orgId = e.target.value;
                          const org = contractorOrgs.find(o => o.id === orgId);
                          setBasics({
                            ...basics,
                            contractorOrgId: orgId,
                            contractor: org ? org.name : basics.contractor,
                          });
                        }}
                        className="w-full px-3 py-2 bg-blue-50/70 dark:bg-slate-800 border border-blue-300 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        <option value="">-- انتخاب از سازمان‌های پیمانکار ثبت‌شده در سامانه --</option>
                        {contractorOrgs.map(org => {
                          const pmName = getOrgProjectManagerName(org.id);
                          return (
                            <option key={org.id} value={org.id}>
                              {org.name}{pmName ? ` (مدیر پروژه: ${pmName})` : ''}
                            </option>
                          );
                        })}
                      </select>
                    )}
                    <input
                      type="text"
                      value={basics.contractor}
                      onChange={(e) => setBasics({ ...basics, contractor: e.target.value })}
                      placeholder="نام رسمی شرکت پیمانکار..."
                      className="w-full px-4 py-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                    {basics.contractorOrgId && (
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 block">
                        ✓ اتصال خودکار قرارداد به این سازمان پیمانکار و مدیر پروژه آن
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 block">
                      سازمان مهندسین مشاور / نظارت (و تخصیص به مدیر پروژه مشاور)
                    </label>
                    {consultantOrgs.length > 0 && (
                      <select
                        value={basics.consultantOrgId || ''}
                        onChange={(e) => {
                          const orgId = e.target.value;
                          const org = consultantOrgs.find(o => o.id === orgId);
                          setBasics({
                            ...basics,
                            consultantOrgId: orgId,
                            consultant: org ? org.name : basics.consultant,
                          });
                        }}
                        className="w-full px-3 py-2 bg-purple-50/70 dark:bg-slate-800 border border-purple-300 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        <option value="">-- انتخاب از سازمان‌های مشاور ثبت‌شده در سامانه --</option>
                        {consultantOrgs.map(org => {
                          const pmName = getOrgProjectManagerName(org.id);
                          return (
                            <option key={org.id} value={org.id}>
                              {org.name}{pmName ? ` (مدیر پروژه: ${pmName})` : ''}
                            </option>
                          );
                        })}
                      </select>
                    )}
                    <input
                      type="text"
                      value={basics.consultant}
                      onChange={(e) => setBasics({ ...basics, consultant: e.target.value })}
                      placeholder="نام مهندس مشاور یا دستگاه نظارت..."
                      className="w-full px-4 py-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                    {basics.consultantOrgId && (
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 block">
                        ✓ اتصال خودکار قرارداد به این سازمان مشاور و مدیر پروژه آن
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 block">
                      تاریخ شروع پیمان (شمسی) *
                    </label>
                    <ShamsiDatePicker
                      value={basics.startDate}
                      onChange={(val) => setBasics({ ...basics, startDate: val })}
                      placeholder="مثال: 1404/01/15"
                      inputClassName="!px-4 !py-2.5 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-xs !font-bold !text-stone-900 dark:!text-white"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 block">
                      تاریخ پایان پیمان (شمسی) *
                    </label>
                    <ShamsiDatePicker
                      value={basics.endDate}
                      onChange={(val) => setBasics({ ...basics, endDate: val })}
                      placeholder="مثال: 1405/01/15"
                      inputClassName="!px-4 !py-2.5 !bg-stone-50 dark:!bg-slate-800 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-xs !font-bold !text-stone-900 dark:!text-white"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-stone-600 dark:text-slate-300 flex items-center justify-between">
                      <span>مبلغ اولیه قرارداد ({basics.currency || 'ریال / تومان'}) *</span>
                      <span className="text-[10px] font-bold text-amber-600">
                        مدت: {basics.startDate && basics.endDate ? Math.max(1, shamsiDiffDays(basics.startDate, basics.endDate)) : 0} روز
                      </span>
                    </label>
                    <input
                      type="text"
                      value={formatThreeByThree(basics.initialAmount)}
                      onChange={(e) => {
                        const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                        setBasics({ ...basics, initialAmount: clean ? Number(clean) : 0 });
                      }}
                      placeholder="مثال: 50,000,000,000"
                      className="w-full px-4 py-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-black text-stone-900 dark:text-white ltr text-left focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* INTEGRATED ADVANCED WORKSPACE DRAWERS (Deductions, Warranties, Revisions/Article 29, Documents & Notes) */}
                <div className="pt-4 border-t border-stone-100 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-stone-700 dark:text-slate-200 flex items-center gap-1.5">
                      <Sparkles size={14} className="text-amber-500" />
                      <span>امکانات پیشرفته پرونده پیمان (روی هر کارت کلیک کنید تا باز شود)</span>
                    </span>
                    {revisions.length > 0 && (
                      <span className="text-[11px] font-black text-amber-700 dark:text-amber-400">
                        سقف جاری با الحاقیه‌ها: {formatThreeByThree(article29Metrics.currentCeiling)} {basics.currency || 'ریال'}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveAdvancedDrawer(activeAdvancedDrawer === 'DEDUCTIONS' ? 'NONE' : 'DEDUCTIONS')}
                      className={`p-3 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
                        activeAdvancedDrawer === 'DEDUCTIONS'
                          ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 text-amber-900 dark:text-amber-300 shadow-xs'
                          : 'bg-stone-50 dark:bg-slate-800/70 border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Sliders size={15} className="text-amber-600 shrink-0" />
                        <div>
                          <div className="text-xs font-black">کسورات قانونی و نقاط عطف</div>
                          <div className="text-[10px] text-stone-500">
                            پیش‌پرداخت {basics.advancePaymentPercent || 0}٪ | حسن‌کار {basics.goodPerformanceRetentionPercent || 0}٪
                          </div>
                        </div>
                      </div>
                      {activeAdvancedDrawer === 'DEDUCTIONS' ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveAdvancedDrawer(activeAdvancedDrawer === 'WARRANTIES' ? 'NONE' : 'WARRANTIES')}
                      className={`p-3 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
                        activeAdvancedDrawer === 'WARRANTIES'
                          ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 text-amber-900 dark:text-amber-300 shadow-xs'
                          : 'bg-stone-50 dark:bg-slate-800/70 border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Landmark size={15} className="text-amber-600 shrink-0" />
                        <div>
                          <div className="text-xs font-black">تضامین بانکی و بیمه‌نامه‌ها</div>
                          <div className="text-[10px] text-stone-500">{warranties.length} سند تضمین و بیمه</div>
                        </div>
                      </div>
                      {activeAdvancedDrawer === 'WARRANTIES' ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveAdvancedDrawer(activeAdvancedDrawer === 'REVISIONS' ? 'NONE' : 'REVISIONS')}
                      className={`p-3 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
                        activeAdvancedDrawer === 'REVISIONS'
                          ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 text-amber-900 dark:text-amber-300 shadow-xs'
                          : 'bg-stone-50 dark:bg-slate-800/70 border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <History size={15} className="text-amber-600 shrink-0" />
                        <div>
                          <div className="text-xs font-black">الحاقیه‌ها و ماده ۲۹ (۲۵٪)</div>
                          <div className="text-[10px] text-stone-500">
                            {revisions.length} الحاقیه | تراز: +{article29Metrics.positivePct}٪
                          </div>
                        </div>
                      </div>
                      {activeAdvancedDrawer === 'REVISIONS' ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveAdvancedDrawer(activeAdvancedDrawer === 'ATTACHMENTS' ? 'NONE' : 'ATTACHMENTS')}
                      className={`p-3 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
                        activeAdvancedDrawer === 'ATTACHMENTS'
                          ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 text-amber-900 dark:text-amber-300 shadow-xs'
                          : 'bg-stone-50 dark:bg-slate-800/70 border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Paperclip size={15} className="text-amber-600 shrink-0" />
                        <div>
                          <div className="text-xs font-black">اسناد پیوست و یادداشت‌ها</div>
                          <div className="text-[10px] text-stone-500">
                            {attachments.length} فایل | {notes.length} یادداشت
                          </div>
                        </div>
                      </div>
                      {activeAdvancedDrawer === 'ATTACHMENTS' ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                  </div>

                  {/* Drawer 1: Legal Deductions & Contract Milestones */}
                  {activeAdvancedDrawer === 'DEDUCTIONS' && (
                    <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-4 animate-fadeIn">
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div>
                          <label className="text-[11px] font-bold text-stone-500 block mb-1">پیش‌پرداخت (٪)</label>
                          <input
                            type="number"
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
                            placeholder="مثال: 20"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-stone-500 block mb-1">استهلاک پیش‌پرداخت در دوره (٪)</label>
                          <input
                            type="number"
                            value={basics.advancePaymentDeductionPercent}
                            onChange={(e) => setBasics({ ...basics, advancePaymentDeductionPercent: e.target.value === '' ? ('' as any) : Number(e.target.value) })}
                            placeholder="مثال: 20"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-stone-500 block mb-1">سپرده حسن انجام کار (٪)</label>
                          <input
                            type="number"
                            value={basics.goodPerformanceRetentionPercent}
                            onChange={(e) => setBasics({ ...basics, goodPerformanceRetentionPercent: e.target.value === '' ? ('' as any) : Number(e.target.value) })}
                            placeholder="مثال: 10"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-stone-500 block mb-1">حق بیمه پیمان (٪)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={basics.insurancePercent}
                            onChange={(e) => setBasics({ ...basics, insurancePercent: e.target.value === '' ? ('' as any) : Number(e.target.value) })}
                            placeholder="مثال: 5"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-bold text-stone-500">مالیات تکلیفی (٪)</label>
                            <label className="flex items-center gap-1 text-[10px] font-bold text-amber-700 cursor-pointer">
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
                            step="0.1"
                            disabled={basics.isTaxExempt}
                            value={basics.isTaxExempt ? 0 : basics.taxPercent}
                            onChange={(e) => setBasics({ ...basics, taxPercent: e.target.value === '' ? ('' as any) : Number(e.target.value) })}
                            placeholder="مثال: 3"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold disabled:opacity-50"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-bold text-stone-500">ارزش افزوده VAT (٪)</label>
                            <label className="flex items-center gap-1 text-[10px] font-bold text-emerald-700 cursor-pointer">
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
                            step="0.5"
                            disabled={!basics.includeVat}
                            value={basics.includeVat ? basics.vatPercent : 0}
                            onChange={(e) => setBasics({ ...basics, vatPercent: e.target.value === '' ? ('' as any) : Number(e.target.value) })}
                            placeholder="مثال: 10"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold disabled:opacity-50"
                          />
                        </div>
                        {contractType === 'CBS' && (
                          <div className="flex items-center justify-between px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl">
                            <div>
                              <div className="text-[11px] font-black text-stone-700 dark:text-slate-200">پیمان مشمول تعدیل</div>
                              <div className="text-[9px] text-stone-400">فعال‌سازی بخش تعدیل در دفتر فنی</div>
                            </div>
                            <input
                              type="checkbox"
                              checked={basics.cbsIsAdjustable}
                              onChange={(e) => setBasics({ ...basics, cbsIsAdjustable: e.target.checked })}
                              className="w-4 h-4 rounded accent-amber-500 cursor-pointer"
                            />
                          </div>
                        )}
                        <div>
                          <label className="text-[11px] font-bold text-stone-500 block mb-1">تاریخ ابلاغ قرارداد</label>
                          <ShamsiDatePicker
                            value={basics.issueDate}
                            onChange={(val) => setBasics({ ...basics, issueDate: val })}
                            placeholder="مثال: 1404/01/10"
                            inputClassName="!px-3 !py-2 !bg-white dark:!bg-slate-900 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-xs !font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-stone-500 block mb-1">تاریخ تحویل کارگاه</label>
                          <ShamsiDatePicker
                            value={basics.siteDeliveryDate}
                            onChange={(val) => setBasics({ ...basics, siteDeliveryDate: val })}
                            placeholder="مثال: 1404/01/15"
                            inputClassName="!px-3 !py-2 !bg-white dark:!bg-slate-900 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-xs !font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-stone-500 block mb-1">دوره تضمین (ماه)</label>
                          <input
                            type="number"
                            value={basics.guaranteePeriodMonths}
                            onChange={(e) => setBasics({ ...basics, guaranteePeriodMonths: e.target.value === '' ? ('' as any) : Number(e.target.value) })}
                            placeholder="مثال: 12"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-stone-500 block mb-1">محل اجرای پروژه</label>
                          <input
                            type="text"
                            value={basics.location}
                            onChange={(e) => setBasics({ ...basics, location: e.target.value })}
                            placeholder="مثال: استان تهران، منطقه ۲۲"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Drawer 2: Bank Warranties & Insurances */}
                  {activeAdvancedDrawer === 'WARRANTIES' && (
                    <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-4 animate-fadeIn">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
                        <div>
                          <label className="text-[10px] font-bold text-stone-500 block mb-1">نوع تضمین / بیمه</label>
                          <select
                            value={newWarranty.type}
                            onChange={(e) => setNewWarranty({ ...newWarranty, type: e.target.value as any })}
                            className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          >
                            <option value="">انتخاب نوع تضمین...</option>
                            <option value="PERFORMANCE_BOND">ضمانت‌نامه انجام تعهدات</option>
                            <option value="ADVANCE_PAYMENT">ضمانت‌نامه پیش‌پرداخت</option>
                            <option value="RETAINAGE">ضمانت‌نامه حسن انجام کار (آزادسازی کسور)</option>
                            <option value="BID_BOND">ضمانت‌نامه شرکت در مناقصه</option>
                            <option value="INSURANCE_CAR">بیمه‌نامه تمام‌خطر پیمانکاران (CAR)</option>
                            <option value="THIRD_PARTY_INSURANCE">بیمه مسئولیت مدنی و ثالث</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-stone-500 block mb-1">بانک / شرکت بیمه‌گر</label>
                          <input
                            type="text"
                            value={newWarranty.issuerBank}
                            onChange={(e) => setNewWarranty({ ...newWarranty, issuerBank: e.target.value })}
                            placeholder="مثال: بانک ملت / بیمه ایران"
                            className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-stone-500 block mb-1">شماره سند</label>
                          <input
                            type="text"
                            value={newWarranty.referenceNumber}
                            onChange={(e) => setNewWarranty({ ...newWarranty, referenceNumber: e.target.value })}
                            placeholder="مثال: BG-1404-8821"
                            className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-stone-500 block mb-1">مبلغ ({basics.currency || 'ریال'})</label>
                          <input
                            type="text"
                            value={formatThreeByThree(newWarranty.amount)}
                            onChange={(e) => {
                              const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                              setNewWarranty({ ...newWarranty, amount: clean ? Number(clean) : 0 });
                            }}
                            placeholder="مثال: 2,500,000,000"
                            className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold ltr text-left"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-stone-500 block mb-1">تاریخ سررسید / انقضا</label>
                          <ShamsiDatePicker
                            value={newWarranty.expiryDate || ''}
                            onChange={(val) => setNewWarranty({ ...newWarranty, expiryDate: val })}
                            placeholder="مثال: 1405/01/15"
                            inputClassName="!px-2.5 !py-2 !bg-white dark:!bg-slate-900 !border-stone-200 dark:!border-slate-700 !rounded-xl !text-xs !font-bold"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (!newWarranty.issuerBank || !newWarranty.referenceNumber) return;
                            setWarranties((prev) => [
                              ...prev,
                              {
                                id: `w_${Date.now()}`,
                                type: (newWarranty.type as any) || 'PERFORMANCE_BOND',
                                issuerBank: newWarranty.issuerBank || '',
                                referenceNumber: newWarranty.referenceNumber || '',
                                amount: Number(newWarranty.amount) || 0,
                                issueDate: newWarranty.issueDate || basics.startDate,
                                expiryDate: newWarranty.expiryDate || basics.endDate,
                                status: 'ACTIVE',
                                description: newWarranty.description || '',
                              },
                            ]);
                            setNewWarranty({
                              type: '' as any,
                              issuerBank: '',
                              referenceNumber: '',
                              amount: '' as any,
                              issueDate: '',
                              expiryDate: '',
                              status: 'ACTIVE',
                              description: '',
                            });
                          }}
                          className="px-3.5 py-2 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Plus size={14} />
                          <span>ثبت تضمین</span>
                        </button>
                      </div>

                      {warranties.length > 0 && (
                        <div className="space-y-1.5">
                          {warranties.map((w) => (
                            <div
                              key={w.id}
                              className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-3">
                                <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 font-bold text-[10px]">
                                  {w.type === 'PERFORMANCE_BOND'
                                    ? 'انجام تعهدات'
                                    : w.type === 'ADVANCE_PAYMENT'
                                    ? 'پیش‌پرداخت'
                                    : w.type === 'RETAINAGE'
                                    ? 'حسن انجام کار'
                                    : w.type === 'BID_BOND'
                                    ? 'شرکت در مناقصه'
                                    : w.type === 'THIRD_PARTY_INSURANCE'
                                    ? 'بیمه ثالث'
                                    : 'بیمه‌نامه CAR'}
                                </span>
                                <span className="font-bold text-stone-800 dark:text-slate-200">{w.issuerBank}</span>
                                <span className="text-stone-500">شماره: {w.referenceNumber}</span>
                                <span className="text-stone-500">سررسید: {w.expiryDate}</span>
                                <span className="font-black text-emerald-700">
                                  {formatThreeByThree(w.amount)} {basics.currency || 'ریال'}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-black ${
                                    w.status === 'RELEASED'
                                      ? 'bg-stone-100 text-stone-500'
                                      : w.status === 'EXTENDED'
                                      ? 'bg-blue-50 text-blue-700'
                                      : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  {w.status === 'RELEASED' ? 'آزادشده' : w.status === 'EXTENDED' ? 'تمدیدشده' : 'فعال'}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {w.status !== 'RELEASED' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setWarranties((prev) =>
                                          prev.map((item) =>
                                            item.id === w.id
                                              ? {
                                                  ...item,
                                                  status: 'EXTENDED',
                                                  expiryDate: addDaysToShamsiDate(item.expiryDate || basics.endDate, 180),
                                                }
                                              : item
                                          )
                                        )
                                      }
                                      className="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[10px] font-black cursor-pointer"
                                      title="تمدید ۶ ماهه ضمانت‌نامه"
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
                                      className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-black cursor-pointer"
                                      title="آزادسازی ضمانت‌نامه"
                                    >
                                      آزادسازی
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setWarranties((prev) => prev.filter((item) => item.id !== w.id))}
                                  className="text-stone-400 hover:text-rose-600 cursor-pointer p-1"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Drawer 3: Revisions / Addendums & Article 29 (25% Legal Ceiling) */}
                  {activeAdvancedDrawer === 'REVISIONS' && (
                    <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-4 animate-fadeIn">
                      {/* Visual Article 29 Gauge Bar */}
                      <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-black text-stone-800 dark:text-white">
                            کنترل هوشمند سقف قانونی ۲۵٪ تغییر مقادیر (ماده ۲۹ شرایط عمومی پیمان)
                          </span>
                          <div className="flex items-center gap-3 text-[11px]">
                            <span className={article29Metrics.isOver25 ? 'text-rose-600 font-black' : 'text-emerald-600 font-black'}>
                              افزایش: {article29Metrics.positivePct}٪ از ۲۵٪ | کاهش: {article29Metrics.negativePct}٪
                            </span>
                            <span className="text-stone-400">|</span>
                            <span className="text-amber-600 font-black">
                              سقف جاری پیمان: {formatThreeByThree(article29Metrics.currentCeiling)} {basics.currency || 'ریال'}
                            </span>
                          </div>
                        </div>
                        <div className="w-full h-2 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              article29Metrics.isOver25
                                ? 'bg-rose-500'
                                : article29Metrics.positivePct >= 20
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                            }`}
                            style={{ width: `${Math.min(100, (article29Metrics.positivePct / 25) * 100)}%` }}
                          />
                        </div>
                      </div>

                      {/* Simple Form to Add Revision / Addendum */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
                        <div>
                          <label className="text-[10px] font-bold text-stone-500 block mb-1">شماره / عنوان ابلاغیه</label>
                          <input
                            type="text"
                            value={newRevision.version}
                            onChange={(e) => setNewRevision({ ...newRevision, version: e.target.value })}
                            placeholder="مثال: الحاقیه شماره ۱"
                            className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-stone-500 block mb-1">نوع ابلاغیه</label>
                          <select
                            value={newRevision.type}
                            onChange={(e) => setNewRevision({ ...newRevision, type: e.target.value as any })}
                            className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          >
                            <option value="">انتخاب نوع ابلاغیه...</option>
                            <option value="AMENDMENT">تغییر مقادیر و مبلغ (ماده ۲۹)</option>
                            <option value="TIME_EXTENSION">تمدید مجاز مدت پیمان (ماده ۳۰)</option>
                            <option value="SCOPE_CHANGE">ابلاغ کار و قیمت جدید</option>
                            <option value="PRICE_ADJUSTMENT">تعدیل / مابه‌التفاوت</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-stone-500 block mb-1">شرح مختصر تغییرات</label>
                          <input
                            type="text"
                            value={newRevision.changesDescription}
                            onChange={(e) => setNewRevision({ ...newRevision, changesDescription: e.target.value })}
                            placeholder="مثال: افزایش احجام بتن‌ریزی..."
                            className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <label className="text-[10px] font-bold text-stone-500">مبلغ تغییر ({basics.currency || 'ریال'})</label>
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
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-black transition-all cursor-pointer ${
                                  revisionSign === 'POSITIVE'
                                    ? 'bg-emerald-600 text-white shadow-xs'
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
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-black transition-all cursor-pointer ${
                                  revisionSign === 'NEGATIVE'
                                    ? 'bg-rose-600 text-white shadow-xs'
                                    : 'text-stone-600 dark:text-slate-400 hover:text-rose-600'
                                }`}
                              >
                                - کاهش
                              </button>
                            </div>
                          </div>
                          <div className="relative flex items-center">
                            <span
                              className={`absolute right-2.5 px-1.5 py-0.5 rounded text-[10px] font-black pointer-events-none ${
                                revisionSign === 'NEGATIVE'
                                  ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                  : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {revisionSign === 'NEGATIVE' ? 'منفی (-)' : 'مثبت (+)'}
                            </span>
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
                              placeholder="مثال: 5,000,000,000"
                              className={`w-full pr-16 pl-2.5 py-2 bg-white dark:bg-slate-900 border rounded-xl text-xs font-bold ltr text-left transition-colors ${
                                revisionSign === 'NEGATIVE'
                                  ? 'border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                                  : 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                              }`}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-stone-500 block mb-1">تمدید مدت (روز)</label>
                          <input
                            type="number"
                            value={newRevision.durationDifference}
                            onChange={(e) => setNewRevision({ ...newRevision, durationDifference: e.target.value === '' ? ('' as any) : Number(e.target.value) })}
                            placeholder="مثال: 30"
                            className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (!newRevision.version.trim()) return;
                            const rawAmt = Math.abs(Number(newRevision.amountDifference) || 0);
                            const signedAmt = revisionSign === 'NEGATIVE' ? -rawAmt : rawAmt;
                            setRevisions((prev) => [
                              ...prev,
                              {
                                id: `rev_${Date.now()}`,
                                version: newRevision.version,
                                type: (newRevision.type as any) || 'AMENDMENT',
                                date: newRevision.date || getTodayShamsi(),
                                approvedDate: newRevision.date || getTodayShamsi(),
                                changesDescription: newRevision.changesDescription || newRevision.version,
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
                          className="px-3.5 py-2 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Plus size={14} />
                          <span>ثبت الحاقیه</span>
                        </button>
                      </div>

                      {revisions.length > 0 && (
                        <div className="space-y-1.5">
                          {revisions.map((rev) => {
                            const isNeg = Number(rev.amountDifference) < 0;
                            return (
                              <div
                                key={rev.id}
                                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-xs"
                              >
                                <div className="flex flex-wrap items-center gap-3">
                                  <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 font-black text-[10px]">
                                    {rev.version}
                                  </span>
                                  <span className="font-bold text-stone-800 dark:text-slate-200">{rev.changesDescription}</span>
                                  <span
                                    className={`px-2 py-0.5 rounded-lg font-black flex items-center gap-1 ${
                                      isNeg
                                        ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60'
                                        : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60'
                                    }`}
                                  >
                                    <span>{isNeg ? 'کاهش مبلغ (-):' : 'افزایش مبلغ (+):'}</span>
                                    <span className="ltr">
                                      {isNeg ? '-' : '+'}
                                      {formatThreeByThree(Math.abs(Number(rev.amountDifference) || 0))}
                                    </span>
                                    <span>{basics.currency || 'ریال'}</span>
                                  </span>
                                  {Number(rev.durationDifference) > 0 && (
                                    <span className="text-blue-600 font-bold">
                                      +{rev.durationDifference} روز تمدید
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setRevisions((prev) => prev.filter((item) => item.id !== rev.id))}
                                  className="text-stone-400 hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Drawer 4: Contract Attachments & Management Notes */}
                  {activeAdvancedDrawer === 'ATTACHMENTS' && (
                    <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-4 animate-fadeIn">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <select
                          value={attachmentCategory}
                          onChange={(e) => setAttachmentCategory(e.target.value)}
                          className="px-3 py-2 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                        >
                          <option value="">انتخاب دسته‌بندی سند...</option>
                          <option value="موافقت‌نامه و شرایط خصوصی">موافقت‌نامه و شرایط خصوصی</option>
                          <option value="پیشنهاد قیمت و اسناد مناقصه">پیشنهاد قیمت و اسناد مناقصه</option>
                          <option value="دفترچه مشخصات فنی خصوصی">دفترچه مشخصات فنی خصوصی</option>
                          <option value="ابلاغیه و صورت‌جلسه تحویل کارگاه">ابلاغیه و صورت‌جلسه تحویل کارگاه</option>
                        </select>
                        <label className="px-4 py-2 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer">
                          <Upload size={14} />
                          <span>انتخاب و پیوست فایل اسناد پیمان</span>
                          <input
                            ref={contractDocInputRef}
                            type="file"
                            multiple
                            onChange={(e) => {
                              const files = e.target.files;
                              if (!files || files.length === 0) return;
                              const added = Array.from(files).map((f, i) => ({
                                id: `att_${Date.now()}_${i}`,
                                name: f.name,
                                size: `${(f.size / (1024 * 1024)).toFixed(2)} MB`,
                                date: getTodayShamsi(),
                                category: attachmentCategory || 'موافقت‌نامه و شرایط خصوصی',
                              }));
                              setAttachments((prev) => [...prev, ...added]);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>

                      {attachments.length > 0 && (
                        <div className="space-y-1.5">
                          {attachments.map((att) => (
                            <div
                              key={att.id}
                              className="flex items-center justify-between p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-xs"
                            >
                              <div className="flex items-center gap-3">
                                <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-600 font-bold text-[10px]">
                                  {att.category}
                                </span>
                                <span className="font-bold text-stone-800 dark:text-slate-200">{att.name}</span>
                                <span className="text-[10px] text-stone-400">{att.size}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                                className="text-stone-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 size={14} />
                              </button>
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
                            className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black cursor-pointer"
                          >
                            ثبت یادداشت
                          </button>
                        </div>
                        {notes.length > 0 && (
                          <div className="space-y-1.5">
                            {notes.map((n) => (
                              <div
                                key={n.id}
                                className="flex items-center justify-between p-2 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-xs"
                              >
                                <div>
                                  <span className="font-black text-amber-700 ml-2">{n.author} ({n.date}):</span>
                                  <span className="text-stone-700 dark:text-slate-200">{n.text}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setNotes((prev) => prev.filter((item) => item.id !== n.id))}
                                  className="text-stone-400 hover:text-rose-600 cursor-pointer"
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
          {/* STEP 2: DYNAMIC FINANCIAL ESTIMATE IMPORT                 */}
          {/* ========================================================= */}
          {currentStep === 2 && (
            <div className="space-y-5 animate-fadeIn">
              {/* Top Bar: Template Download & Drag-and-Drop Excel Upload */}
              <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200 dark:border-slate-800 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-400">
                      الگوی فعال: {CONTRACT_TYPE_CARDS.find((c) => c.id === contractType)?.title || 'انتخاب نشده'}
                    </span>
                    <h3 className="text-sm font-black text-stone-900 dark:text-white">
                      ثبت برآورد مالی پیمان
                    </h3>
                  </div>
                  <p className="text-xs text-stone-500 dark:text-slate-400">
                    فایل اکسل برآورد را بارگذاری کنید یا ردیف‌ها را مستقیماً در جدول زیر مدیریت نمایید. در صورت تفاوت نام ستون‌های اکسل، پنجره هوشمند نگاشت ستون‌ها باز می‌شود.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadEstimateTemplate}
                    className="px-4 py-2.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 text-stone-800 dark:text-slate-200 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <Download size={15} className="text-amber-600" />
                    <span>دانلود فایل اکسل نمونه ({contractType || 'UNIT_PRICE'})</span>
                  </button>

                  <label
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleExcelUpload(file, 'ESTIMATE');
                    }}
                    className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer shadow-sm transition-colors"
                  >
                    <Upload size={15} />
                    <span>کشیدن و رها کردن یا انتخاب اکسل برآورد</span>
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
                </div>
              </div>

              {/* SPECIALIZED SECTION FOR UNIT_PRICE: CONTRACT COEFFICIENTS, CHAPTER/SEASONAL COEFFICIENTS & BASE PRICELIST LIBRARY */}
              {contractType === 'UNIT_PRICE' && (
                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-black text-stone-800 dark:text-slate-100">
                        ضرایب پیمان فهرست‌بهایی، ضرایب فصلی و دفترچه‌های پایه منضم به پیمان
                      </h4>
                      <p className="text-[11px] text-stone-500">
                        حاصل‌ضرب ضرایب عمومی پیمان و ضریب فصل مربوطه به صورت خودکار در مبلغ پایه هر ردیف فهرست‌بها ضرب می‌شود.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowChapterCoeffsSection((prev) => !prev)}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors ${
                          showChapterCoeffsSection
                            ? 'bg-amber-500 text-stone-950 border-amber-500'
                            : 'bg-stone-100 dark:bg-slate-800 hover:bg-amber-50 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700'
                        }`}
                      >
                        {showChapterCoeffsSection ? <EyeOff size={14} /> : <Eye size={14} />}
                        <span>
                          {showChapterCoeffsSection
                            ? 'مخفی کردن ضریب فصلی'
                            : `فعال‌سازی / نمایش ضریب فصلی (${chapterCoefficients.length})`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowPriceListLibrary(!showPriceListLibrary)}
                        className="px-3 py-1.5 rounded-xl bg-stone-100 dark:bg-slate-800 hover:bg-amber-50 text-stone-700 dark:text-slate-200 border border-stone-200 dark:border-slate-700 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                      >
                        <BookOpen size={14} className="text-amber-600" />
                        <span>دفترچه‌های فهرست‌بهای پایه ({basePriceLists.length})</span>
                      </button>
                      <div className="px-3.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-black text-emerald-800 dark:text-emerald-300">
                        ضریب کل پیمان: {totalUnitPriceCoefficient.toFixed(4)}
                      </div>
                    </div>
                  </div>

                  {/* General Contract Coefficients */}
                  {coefficients.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {coefficients.map((c) => (
                        <div
                          key={c.id}
                          className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/80 border border-stone-200/80 dark:border-slate-700 flex items-center justify-between gap-2"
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
                              className="mt-1 w-full px-2.5 py-1 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black text-stone-900 dark:text-white"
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

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100 dark:border-slate-800">
                    <input
                      type="text"
                      value={newCoeffTitle}
                      onChange={(e) => setNewCoeffTitle(e.target.value)}
                      placeholder="عنوان ضریب پیمان (مثال: ضریب بالاسری، منطقه‌ای یا طبقات)"
                      className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold w-72"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={newCoeffFactor}
                      onChange={(e) => setNewCoeffFactor(e.target.value)}
                      placeholder="ضریب (مثال: 1.30)"
                      className="px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold w-32"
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
                      className="px-3.5 py-1.5 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus size={14} />
                      <span>افزودن ضریب پیمان</span>
                    </button>
                  </div>

                  {/* Collapsible Chapter / Seasonal Coefficients Section (بخش ثبت ضریب فصلی) */}
                  {showChapterCoeffsSection && (
                    <div className="p-4 rounded-2xl bg-amber-50/50 dark:bg-slate-800/50 border border-amber-200/80 dark:border-slate-700 space-y-3 animate-fadeIn">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h5 className="text-xs font-black text-stone-800 dark:text-slate-100">
                            بخش ثبت ضریب فصلی فهرست‌بها (تشخیص خودکار بر اساس ۲ رقم اول کد ردیف: مثال 010101 = فصل 01)
                          </h5>
                          <p className="text-[11px] text-stone-500">
                            ضریب اختصاصی هر فصل را ثبت کنید؛ سیستم بر اساس دو رقم اول کد هر ردیف (مثال: 01 برای فصل اول، 02 برای فصل دوم) ضریب فصل را در برآورد، ریزمتره، صورت‌جلسات، صورت‌وضعیت و تعدیل اعمال می‌کند.
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                            {chapterCoefficients.length} ضریب فصلی ثبت شده
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowChapterCoeffsSection(false)}
                            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-stone-600 dark:text-slate-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer hover:text-rose-600"
                          >
                            <EyeOff size={13} />
                            <span>مخفی کردن</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={newChapterCode}
                          onChange={(e) => setNewChapterCode(e.target.value)}
                          placeholder="شماره دو رقمی فصل (مثال: 01 یا 02)"
                          className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold w-52"
                        />
                        <input
                          type="text"
                          value={newChapterTitle}
                          onChange={(e) => setNewChapterTitle(e.target.value)}
                          placeholder="عنوان فصل (مثال: عملیات خاکی با ماشین)"
                          className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold w-64"
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={newChapterMultiplier}
                          onChange={(e) => setNewChapterMultiplier(e.target.value)}
                          placeholder="ضریب فصل (مثال: 1.12)"
                          className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold w-36"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!newChapterCode.trim() && !newChapterTitle.trim()) return;
                            const normCode = normalizeChapterCodeInput(newChapterCode.trim() || String(chapterCoefficients.length + 1));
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
                          className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus size={14} />
                          <span>ثبت ضریب فصلی</span>
                        </button>
                      </div>

                      {chapterCoefficients.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                          {chapterCoefficients.map((ch) => (
                            <div
                              key={ch.id}
                              className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-black text-stone-800 dark:text-slate-200 truncate">
                                  فصل {normalizeChapterCodeInput(ch.chapterCode) || ch.chapterCode}{' '}
                                  {ch.chapterTitle && ch.chapterTitle !== ch.chapterCode ? `— ${ch.chapterTitle}` : ''}
                                </div>
                                <div className="flex items-center gap-1.5 mt-1">
                                  <span className="text-[10px] text-stone-500">ضریب فصل:</span>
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
                                    className="w-20 px-2 py-0.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black text-amber-700 dark:text-amber-400"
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

                  {/* Collapsible Base PriceList Library + Uploaded Booklet Table with Eye Toggle */}
                  {showPriceListLibrary && (
                    <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-3 animate-fadeIn">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-black text-stone-800 dark:text-slate-100">
                          بارگذاری دفترچه فهرست‌بهای پایه مرجع (پس از آپلود، جدول ردیف‌های ثبت‌شده نمایش داده می‌شود و با دکمه چشم قابل نمایش/عدم نمایش است)
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={newPlTitle}
                          onChange={(e) => setNewPlTitle(e.target.value)}
                          placeholder="عنوان فهرست‌بها (مثال: فهرست‌بهای ابنیه)"
                          className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold w-60"
                        />
                        <input
                          type="text"
                          value={newPlYear}
                          onChange={(e) => setNewPlYear(e.target.value)}
                          placeholder="سال (مثال: 1403)"
                          className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold w-28"
                        />
                        <label className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer">
                          <Upload size={14} />
                          <span>آپلود اکسل دفترچه فهرست‌بها</span>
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
                        <div className="space-y-3 pt-2">
                          {basePriceLists.map((pl) => {
                            const isTableVisible = Boolean(visiblePriceListTableIds[pl.id]);
                            return (
                              <div
                                key={pl.id}
                                className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 overflow-hidden"
                              >
                                <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-stone-100/70 dark:bg-slate-800/70">
                                  <div className="flex items-center gap-2 text-xs font-black text-stone-800 dark:text-slate-100">
                                    <BookOpen size={14} className="text-amber-600" />
                                    <span>
                                      {pl.title} {pl.year ? `(${pl.year})` : ''} — {(pl.items || []).length} ردیف ثبت شده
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
                                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition-colors ${
                                        isTableVisible
                                          ? 'bg-amber-500/15 border-amber-400 text-amber-800 dark:text-amber-300'
                                          : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-700 text-stone-600 dark:text-slate-300'
                                      }`}
                                      title={isTableVisible ? 'عدم نمایش جدول فهرست‌بها' : 'نمایش جدول فهرست‌بها'}
                                    >
                                      {isTableVisible ? <EyeOff size={14} /> : <Eye size={14} />}
                                      <span>{isTableVisible ? 'عدم نمایش جدول' : 'نمایش جدول'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setBasePriceLists((prev) => prev.filter((item) => item.id !== pl.id))}
                                      className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                                      title="حذف دفترچه فهرست‌بها"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                </div>

                                {isTableVisible && (pl.items || []).length > 0 && (
                                  <div className="max-h-60 overflow-y-auto border-t border-stone-200 dark:border-slate-700">
                                    <table className="w-full text-right text-xs">
                                      <thead className="bg-stone-50 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black sticky top-0">
                                        <tr>
                                          <th className="p-2 w-36">کد ردیف</th>
                                          <th className="p-2">شرح ردیف فهرست‌بها</th>
                                          <th className="p-2 w-28">واحد</th>
                                          <th className="p-2 w-40">بهای واحد ({basics.currency || 'ریال'})</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                        {(pl.items || []).map((it: any, idx: number) => {
                                          const rCode = it.rowCode || it.code || '';
                                          const uPrice = Number(it.unitPrice ?? it.price) || 0;
                                          const chDigit = extractChapterCodeFromRowCode(rCode);
                                          return (
                                            <tr key={idx} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40">
                                              <td className="p-2 font-bold text-amber-700 dark:text-amber-400">
                                                <div className="flex items-center gap-1.5">
                                                  <span className="ltr">{rCode}</span>
                                                  {chDigit && (
                                                    <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-500 dark:text-slate-400 text-[10px]">
                                                      فصل {chDigit}
                                                    </span>
                                                  )}
                                                </div>
                                              </td>
                                              <td className="p-2 font-medium text-stone-800 dark:text-slate-200">{it.description}</td>
                                              <td className="p-2 text-stone-600 dark:text-slate-400">{it.unit}</td>
                                              <td className="p-2 font-black text-emerald-700 dark:text-emerald-400 ltr text-right">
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
                    </div>
                  )}
                </div>
              )}

              {/* SPECIALIZED SECTION FOR COST_PLUS: MANAGEMENT FEE % & TIERED OPTIONS */}
              {contractType === 'COST_PLUS' && (
                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div>
                      <h4 className="text-xs font-black text-stone-800 dark:text-slate-100">
                        مدل و درصد حق‌الزحمه مدیریت پیمان (Cost-Plus / MC)
                      </h4>
                      <p className="text-[11px] text-stone-500 mt-0.5">
                        می‌توانید یک درصد حق‌الزحمه واحد یا درصد تفکیکی بر اساس ماهیت هزینه (مصالح، نیروی انسانی، ماشین‌آلات) تعریف کنید.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={costPlusFeeModel}
                        onChange={(e) => setCostPlusFeeModel(e.target.value as any)}
                        className="px-3 py-2 bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-black"
                      >
                        <option value="">انتخاب مدل حق‌الزحمه...</option>
                        <option value="FLAT_PERCENT">درصد حق‌الزحمه واحد (ثابت)</option>
                        <option value="TIERED_BY_CATEGORY">درصد تفکیکی بر اساس نوع هزینه</option>
                      </select>
                    </div>
                  </div>

                  {costPlusFeeModel !== 'TIERED_BY_CATEGORY' ? (
                    <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-stone-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-stone-600 dark:text-slate-300">درصد حق‌الزحمه مدیریت پیمان:</span>
                        <input
                          type="number"
                          step="0.5"
                          value={managementFeePercent}
                          onChange={(e) => setManagementFeePercent(e.target.value === '' ? ('' as any) : Number(e.target.value))}
                          placeholder="مثال: 12"
                          className="w-24 px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-sm font-black text-center text-amber-600"
                        />
                        <span className="text-xs font-black text-stone-700 dark:text-slate-300">درصد (٪)</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-stone-600 dark:text-slate-300">سقف تنخواه گردان کارگاهی ({basics.currency || 'ریال'}):</span>
                        <input
                          type="text"
                          value={formatThreeByThree(revolvingFundAmount)}
                          onChange={(e) => {
                            const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                            setRevolvingFundAmount(clean ? Number(clean) : 0);
                          }}
                          placeholder="مثال: 500,000,000"
                          className="w-40 px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold ltr text-left"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-stone-100 dark:border-slate-800">
                      <div>
                        <label className="text-[11px] font-bold text-stone-500 block mb-1">کارمزد خرید مصالح و تجهیزات (٪)</label>
                        <input
                          type="number"
                          step="0.5"
                          value={materialsFeePercent}
                          onChange={(e) => setMaterialsFeePercent(e.target.value === '' ? ('' as any) : Number(e.target.value))}
                          placeholder="مثال: 8"
                          className="w-full px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-black text-amber-600"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-stone-500 block mb-1">کارمزد دستمزد و پیمانکاران جزء (٪)</label>
                        <input
                          type="number"
                          step="0.5"
                          value={laborFeePercent}
                          onChange={(e) => setLaborFeePercent(e.target.value === '' ? ('' as any) : Number(e.target.value))}
                          placeholder="مثال: 15"
                          className="w-full px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-black text-amber-600"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-stone-500 block mb-1">کارمزد ماشین‌آلات و تجهیز کارگاه (٪)</label>
                        <input
                          type="number"
                          step="0.5"
                          value={machineryFeePercent}
                          onChange={(e) => setMachineryFeePercent(e.target.value === '' ? ('' as any) : Number(e.target.value))}
                          placeholder="مثال: 10"
                          className="w-full px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-black text-amber-600"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-stone-500 block mb-1">سقف تنخواه گردان ({basics.currency || 'ریال'})</label>
                        <input
                          type="text"
                          value={formatThreeByThree(revolvingFundAmount)}
                          onChange={(e) => {
                            const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                            setRevolvingFundAmount(clean ? Number(clean) : 0);
                          }}
                          placeholder="مثال: 500,000,000"
                          className="w-full px-3 py-1.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold ltr text-left"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* DYNAMIC ESTIMATE DATA TABLE */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 overflow-hidden">
                <div className="p-4 border-b border-stone-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-black text-stone-800 dark:text-white">
                      جدول اقلام برآورد ({estimateSummary.rowCount} ردیف)
                    </span>
                    <span className="text-xs font-black text-emerald-700 dark:text-emerald-400">
                      جمع کل برآورد: {formatThreeByThree(estimateSummary.finalTotal) || '0'} {basics.currency || 'ریال'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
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
                      }}
                      className="px-3.5 py-1.5 bg-stone-900 dark:bg-slate-800 hover:bg-stone-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus size={14} />
                      <span>افزودن ردیف جدید</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-[340px]">
                  {contractType === 'UNIT_PRICE' && (
                    <table className="w-full text-right text-xs">
                      <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black sticky top-0">
                        <tr>
                          <th className="p-2.5">رشته</th>
                          <th className="p-2.5">کد ردیف</th>
                          <th className="p-2.5 min-w-[200px]">شرح آیتم</th>
                          <th className="p-2.5">نوع ردیف</th>
                          <th className="p-2.5">واحد</th>
                          <th className="p-2.5">مقدار اولیه</th>
                          <th className="p-2.5">بهای واحد</th>
                          <th className="p-2.5">مبلغ کل (با ضرایب)</th>
                          <th className="p-2.5 w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                        {unitPriceRows.map((row) => {
                          const chMult = getRowChapterMultiplier(row);
                          const detectedChapter = extractChapterCodeFromRowCode(row.rowCode);
                          const totalRow = Math.round(
                            (Number(row.quantity) || 0) *
                              (Number(row.unitPrice) || 0) *
                              totalUnitPriceCoefficient *
                              chMult
                          );
                          return (
                            <tr key={row.id} className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40">
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={row.discipline}
                                  placeholder="مثال: ابنیه"
                                  onChange={(e) =>
                                    setUnitPriceRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, discipline: e.target.value } : r)))
                                  }
                                  className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                              </td>
                              <td className="p-2">
                                <div className="space-y-1">
                                  <input
                                    type="text"
                                    value={row.rowCode}
                                    placeholder="مثال: 010101"
                                    onChange={(e) => handleUnitPriceRowCodeChange(row.id, e.target.value)}
                                    className="w-28 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left"
                                  />
                                  {detectedChapter && (
                                    <div className="text-[10px] font-bold text-amber-700 dark:text-amber-400">
                                      فصل {detectedChapter}
                                      {chMult !== 1 ? ` (ضریب: ${chMult})` : ''}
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
                                    setUnitPriceRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, description: e.target.value } : r)))
                                  }
                                  className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                              </td>
                              <td className="p-2">
                                <select
                                  value={row.itemType || 'NORMAL'}
                                  onChange={(e) =>
                                    setUnitPriceRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, itemType: e.target.value as any } : r)))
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
                                    setUnitPriceRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, unit: e.target.value } : r)))
                                  }
                                  className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  value={row.quantity || ''}
                                  placeholder="مقدار"
                                  onChange={(e) =>
                                    setUnitPriceRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, quantity: Number(e.target.value) } : r)))
                                  }
                                  className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={formatThreeByThree(row.unitPrice)}
                                  placeholder="بهای واحد"
                                  onChange={(e) => {
                                    const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                                    setUnitPriceRows((prev) =>
                                      prev.map((r) => (r.id === row.id ? { ...r, unitPrice: clean ? Number(clean) : 0 } : r))
                                    );
                                  }}
                                  className="w-32 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left"
                                />
                              </td>
                              <td className="p-2 font-black text-emerald-700 dark:text-emerald-400">
                                {formatThreeByThree(totalRow) || '0'}
                              </td>
                              <td className="p-2">
                                <button
                                  type="button"
                                  onClick={() => setUnitPriceRows((prev) => prev.filter((r) => r.id !== row.id))}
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
                  )}

                  {contractType === 'CBS' && (
                    <div className="space-y-2">
                      <div className="px-3 py-2 bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-800/40 rounded-xl text-[11px] font-bold text-amber-800 dark:text-amber-300">
                        راهنمای کدینگ درختی: برای ایجاد ساختار سلسله‌مراتبی در دفتر فنی، کد مرکز هزینه (CBS) را با فرمت نقطه‌ای مانند <span className="font-mono mx-1">01</span>، <span className="font-mono mx-1">01.01</span>، <span className="font-mono mx-1">01.02</span> وارد کنید.
                      </div>
                      <table className="w-full text-right text-xs">
                        <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black sticky top-0">
                          <tr>
                            <th className="p-2.5">کد WBS</th>
                            <th className="p-2.5">کد مرکز هزینه (CBS)</th>
                            <th className="p-2.5 min-w-[200px]">عنوان بسته کاری</th>
                            <th className="p-2.5">نوع هزینه</th>
                            <th className="p-2.5">واحد</th>
                            <th className="p-2.5">مقدار</th>
                            <th className="p-2.5">بهای واحد</th>
                            <th className="p-2.5">بودجه مصوب ({basics.currency || 'ریال'})</th>
                            <th className="p-2.5">درصد وزنی خودکار</th>
                            <th className="p-2.5 w-10"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                          {cbsRows.map((row) => {
                            const autoWeight =
                              estimateSummary.finalTotal > 0
                                ? (((Number(row.approvedBudget) || 0) / estimateSummary.finalTotal) * 100).toFixed(2)
                                : '0.00';
                            return (
                              <tr key={row.id} className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40">
                                <td className="p-2">
                                  <input
                                    type="text"
                                    value={row.wbsCode}
                                    placeholder="مثال: WBS-1.1"
                                    onChange={(e) =>
                                      setCbsRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, wbsCode: e.target.value } : r)))
                                    }
                                    className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                  />
                                </td>
                                <td className="p-2">
                                  <input
                                    type="text"
                                    value={row.cbsCode}
                                    placeholder="مثال: 01.01"
                                    onChange={(e) =>
                                      setCbsRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, cbsCode: e.target.value } : r)))
                                    }
                                    className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left font-mono"
                                  />
                                </td>
                                <td className="p-2">
                                  <input
                                    type="text"
                                    value={row.workPackageTitle}
                                    placeholder="عنوان بسته کاری..."
                                    onChange={(e) =>
                                      setCbsRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, workPackageTitle: e.target.value } : r)))
                                    }
                                    className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                  />
                                </td>
                                <td className="p-2">
                                  <select
                                    value={row.costType}
                                    onChange={(e) =>
                                      setCbsRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, costType: e.target.value as any } : r)))
                                    }
                                    className="px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                  >
                                    <option value="">انتخاب نوع هزینه...</option>
                                    <option value="مواد و مصالح">مواد و مصالح</option>
                                    <option value="نیروی انسانی">نیروی انسانی</option>
                                    <option value="ماشین‌آلات و تجهیزات">ماشین‌آلات و تجهیزات</option>
                                    <option value="پیمانکاری جزء">پیمانکاری جزء</option>
                                  </select>
                                </td>
                                <td className="p-2">
                                  <input
                                    type="text"
                                    value={row.unit || ''}
                                    placeholder="بسته کاری"
                                    onChange={(e) =>
                                      setCbsRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, unit: e.target.value } : r)))
                                    }
                                    className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                  />
                                </td>
                                <td className="p-2">
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    value={row.quantity ?? ''}
                                    placeholder="1"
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
                                    className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left"
                                  />
                                </td>
                                <td className="p-2">
                                  <input
                                    type="text"
                                    value={formatThreeByThree(row.unitPrice)}
                                    placeholder="بهای واحد"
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
                                    className="w-28 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left"
                                  />
                                </td>
                                <td className="p-2">
                                  <input
                                    type="text"
                                    value={formatThreeByThree(row.approvedBudget)}
                                    placeholder="بودجه مصوب"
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
                                    className="w-36 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left"
                                  />
                                </td>
                                <td className="p-2 font-black text-amber-700 dark:text-amber-400">
                                  {autoWeight}٪
                                </td>
                                <td className="p-2">
                                  <button
                                    type="button"
                                    onClick={() => setCbsRows((prev) => prev.filter((r) => r.id !== row.id))}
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
                  )}

                  {contractType === 'LUMP_SUM' && (
                    <table className="w-full text-right text-xs">
                      <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black sticky top-0">
                        <tr>
                          <th className="p-2.5">کد مرحله (Milestone)</th>
                          <th className="p-2.5 min-w-[200px]">شرح مرحله کاری</th>
                          <th className="p-2.5">درصد وزنی از کل قرارداد (٪)</th>
                          <th className="p-2.5 min-w-[200px]">شرط پرداخت</th>
                          <th className="p-2.5">مبلغ محاسبه‌شده مرحله ({basics.currency || 'ریال'})</th>
                          <th className="p-2.5 w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                        {lumpSumRows.map((row) => {
                          const stageAmount = Math.round(((Number(basics.initialAmount) || 0) * (Number(row.weightPercent) || 0)) / 100);
                          return (
                            <tr key={row.id} className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40">
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={row.milestoneCode}
                                  placeholder="مثال: M-01"
                                  onChange={(e) =>
                                    setLumpSumRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, milestoneCode: e.target.value } : r)))
                                  }
                                  className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={row.description}
                                  placeholder="شرح مرحله کاری..."
                                  onChange={(e) =>
                                    setLumpSumRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, description: e.target.value } : r)))
                                  }
                                  className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  step="0.5"
                                  value={row.weightPercent || ''}
                                  placeholder="درصد وزنی"
                                  onChange={(e) =>
                                    setLumpSumRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, weightPercent: Number(e.target.value) } : r)))
                                  }
                                  className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={row.paymentCondition}
                                  placeholder="شرط پرداخت مرحله..."
                                  onChange={(e) =>
                                    setLumpSumRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, paymentCondition: e.target.value } : r)))
                                  }
                                  className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                              </td>
                              <td className="p-2 font-black text-emerald-700 dark:text-emerald-400">
                                {formatThreeByThree(stageAmount) || '0'}
                              </td>
                              <td className="p-2">
                                <button
                                  type="button"
                                  onClick={() => setLumpSumRows((prev) => prev.filter((r) => r.id !== row.id))}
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
                  )}

                  {contractType === 'COST_PLUS' && (
                    <table className="w-full text-right text-xs">
                      <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black sticky top-0">
                        <tr>
                          <th className="p-2.5">کد بخش</th>
                          <th className="p-2.5 min-w-[200px]">عنوان بخش اجرایی</th>
                          <th className="p-2.5">دسته هزینه</th>
                          <th className="p-2.5">سقف بودجه برآوردی ({basics.currency || 'ریال'})</th>
                          <th className="p-2.5">حق‌الزحمه مدیریت</th>
                          <th className="p-2.5">جمع کل بخش (با حق‌الزحمه)</th>
                          <th className="p-2.5 w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                        {costPlusRows.map((row) => {
                          const effFeePct = getCostPlusRowFeePct(row);
                          const feeAmount = Math.round(((Number(row.estimatedCeiling) || 0) * effFeePct) / 100);
                          const rowTotal = (Number(row.estimatedCeiling) || 0) + feeAmount;
                          return (
                            <tr key={row.id} className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40">
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={row.sectionCode}
                                  placeholder="مثال: SEC-01"
                                  onChange={(e) =>
                                    setCostPlusRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, sectionCode: e.target.value } : r)))
                                  }
                                  className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={row.sectionTitle}
                                  placeholder="عنوان بخش اجرایی..."
                                  onChange={(e) =>
                                    setCostPlusRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, sectionTitle: e.target.value } : r)))
                                  }
                                  className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                              </td>
                              <td className="p-2">
                                <select
                                  value={row.costCategory || ''}
                                  onChange={(e) =>
                                    setCostPlusRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, costCategory: e.target.value as any } : r)))
                                  }
                                  className="px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                >
                                  <option value="">انتخاب دسته هزینه...</option>
                                  <option value="مصالح و تجهیزات">مصالح و تجهیزات</option>
                                  <option value="نیروی انسانی و پیمانکاران جزء">نیروی انسانی و پیمانکاران جزء</option>
                                  <option value="ماشین‌آلات و تجهیز کارگاه">ماشین‌آلات و تجهیز کارگاه</option>
                                </select>
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={formatThreeByThree(row.estimatedCeiling)}
                                  placeholder="سقف بودجه برآوردی"
                                  onChange={(e) => {
                                    const clean = toEnglishDigits(e.target.value).replace(/,/g, '').replace(/[^0-9]/g, '');
                                    setCostPlusRows((prev) =>
                                      prev.map((r) => (r.id === row.id ? { ...r, estimatedCeiling: clean ? Number(clean) : 0 } : r))
                                    );
                                  }}
                                  className="w-36 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold ltr text-left"
                                />
                              </td>
                              <td className="p-2 font-bold text-amber-700 dark:text-amber-400">
                                {formatThreeByThree(feeAmount) || '0'} ({effFeePct}٪)
                              </td>
                              <td className="p-2 font-black text-emerald-700 dark:text-emerald-400">
                                {formatThreeByThree(rowTotal) || '0'}
                              </td>
                              <td className="p-2">
                                <button
                                  type="button"
                                  onClick={() => setCostPlusRows((prev) => prev.filter((r) => r.id !== row.id))}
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
                  )}
                </div>
              </div>
            </div>
          )}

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
                </div>
              </div>

              {/* Single-Sheet Schedule Upload + Smart Helpers */}
              <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200 dark:border-slate-800 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h4 className="text-xs font-black text-stone-900 dark:text-white">
                    کمک‌یار هوشمند برنامه زمان‌بندی و محاسبه خودکار ضرایب وزنی
                  </h4>
                  <p className="text-[11px] text-stone-500">
                    با تغییر دستی تاریخ شروع و پایان هر فعالیت، مدت زمان (روز) به صورت خودکار و استاندارد محاسبه می‌شود.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleGenerateScheduleFromEstimate}
                    className="px-3.5 py-2 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw size={14} />
                    <span>تولید خودکار فعالیت‌ها از برآورد گام ۲</span>
                  </button>

                  <div className="flex items-center bg-stone-100 dark:bg-slate-800 p-1 rounded-xl border border-stone-200 dark:border-slate-700">
                    <select
                      value={weightCalcMode}
                      onChange={(e) => setWeightCalcMode(e.target.value as any)}
                      className="px-2 py-1 bg-transparent text-xs font-bold text-stone-700 dark:text-slate-200 outline-none"
                    >
                      <option value="BUDGET">بر اساس مبلغ بودجه</option>
                      <option value="DURATION">بر اساس مدت زمان</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleAutoCalculateScheduleWeights(weightCalcMode)}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-2xs"
                    >
                      <Calculator size={13} />
                      <span>محاسبه خودکار وزن فعالیت‌ها (۱۰۰٪)</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleDownloadScheduleTemplate}
                    className="px-3.5 py-2 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 text-stone-700 dark:text-slate-200 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={14} className="text-amber-600" />
                    <span>اکسل نمونه زمان‌بندی</span>
                  </button>

                  <label className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-2xs">
                    <Upload size={14} />
                    <span>بارگذاری اکسل زمان‌بندی</span>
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
                </div>
              </div>

              {/* Schedule Table */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 overflow-hidden">
                <div className="p-4 border-b border-stone-100 dark:border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-black text-stone-800 dark:text-white">
                      فعالیت‌های برنامه زمان‌بندی مبنا ({scheduleRows.length} فعالیت)
                    </span>
                    <span
                      className={`text-xs font-black px-2.5 py-0.5 rounded-lg ${
                        Math.abs(scheduleSummary.totalWeight - 100) <= 0.01
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                      }`}
                    >
                      مجموع ضرایب وزنی: {scheduleSummary.totalWeight}٪
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setScheduleRows((prev) => [
                        ...prev,
                        {
                          id: `act_${Date.now()}`,
                          activityId: '',
                          wbsCode: '',
                          name: '',
                          activityType: 'NORMAL',
                          durationDays: 0,
                          startDate: '',
                          endDate: '',
                          predecessors: '',
                          weightFactor: 0,
                          linkedContractCode: '',
                        },
                      ])
                    }
                    className="px-3.5 py-1.5 bg-stone-900 dark:bg-slate-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>افزودن فعالیت</span>
                  </button>
                </div>

                <div className="overflow-x-auto max-h-[320px]">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black sticky top-0">
                      <tr>
                        <th className="p-2.5">کد فعالیت</th>
                        <th className="p-2.5">کد WBS</th>
                        <th className="p-2.5 min-w-[190px]">نام فعالیت</th>
                        <th className="p-2.5">نوع فعالیت</th>
                        <th className="p-2.5">مدت (روز)</th>
                        <th className="p-2.5">تاریخ شروع</th>
                        <th className="p-2.5">تاریخ پایان</th>
                        <th className="p-2.5">پیش‌نیازها</th>
                        <th className="p-2.5">ضریب وزنی (٪)</th>
                        <th className="p-2.5">کد اتصال به قرارداد</th>
                        <th className="p-2.5 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                      {scheduleRows.map((row) => {
                        const isDateInvalid =
                          row.startDate && row.endDate ? shamsiDiffDays(row.startDate, row.endDate) < 0 : false;
                        return (
                          <tr
                            key={row.id}
                            className={`hover:bg-stone-50/80 dark:hover:bg-slate-800/40 ${
                              isDateInvalid ? 'bg-rose-50/60 dark:bg-rose-950/30' : ''
                            }`}
                          >
                            <td className="p-2">
                              <input
                                type="text"
                                value={row.activityId}
                                placeholder="مثال: A1010"
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, activityId: e.target.value } : r)))
                                }
                                className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="text"
                                value={row.wbsCode}
                                placeholder="مثال: WBS-1.1"
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, wbsCode: e.target.value } : r)))
                                }
                                className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="text"
                                value={row.name}
                                placeholder="نام فعالیت اجرایی..."
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r)))
                                }
                                className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              />
                            </td>
                            <td className="p-2">
                              <select
                                value={row.activityType}
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, activityType: e.target.value as any } : r)))
                                }
                                className="px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              >
                                <option value="NORMAL">عادی</option>
                                <option value="MILESTONE">مایلستون</option>
                              </select>
                            </td>
                            <td className="p-2">
                              <input
                                type="number"
                                value={row.durationDays || ''}
                                placeholder="مدت"
                                onChange={(e) => {
                                  const newDur = Number(e.target.value) || 0;
                                  setScheduleRows((prev) =>
                                    prev.map((r) => {
                                      if (r.id !== row.id) return r;
                                      const nextEnd =
                                        r.startDate && newDur > 0 ? addDaysToShamsiDate(r.startDate, newDur) : r.endDate;
                                      return { ...r, durationDays: newDur, endDate: nextEnd };
                                    })
                                  );
                                }}
                                className="w-16 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              />
                            </td>
                            <td className="p-2 min-w-[130px]">
                              <ShamsiDatePicker
                                value={row.startDate}
                                placeholder="1404/01/15"
                                showClearButton={false}
                                onChange={(val) => {
                                  const newStart = toEnglishDigits(val);
                                  setScheduleRows((prev) =>
                                    prev.map((r) => {
                                      if (r.id !== row.id) return r;
                                      const diff = shamsiDiffDays(newStart, r.endDate);
                                      const autoDur =
                                        newStart.length >= 8 && r.endDate && r.endDate.length >= 8 && diff >= 0
                                          ? Math.max(1, diff)
                                          : r.durationDays;
                                      return { ...r, startDate: newStart, durationDays: autoDur };
                                    })
                                  );
                                }}
                                inputClassName="!px-2 !py-1 !pr-7 !pl-2 !bg-stone-50 dark:!bg-slate-800 !border !border-stone-200 dark:!border-slate-700 !rounded-lg !text-xs !font-bold text-center"
                              />
                            </td>
                            <td className="p-2 min-w-[130px]">
                              <ShamsiDatePicker
                                value={row.endDate}
                                placeholder="1404/02/15"
                                showClearButton={false}
                                onChange={(val) => {
                                  const newEnd = toEnglishDigits(val);
                                  setScheduleRows((prev) =>
                                    prev.map((r) => {
                                      if (r.id !== row.id) return r;
                                      const diff = shamsiDiffDays(r.startDate, newEnd);
                                      const autoDur =
                                        r.startDate && r.startDate.length >= 8 && newEnd.length >= 8 && diff >= 0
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
                                placeholder="مثال: A1010"
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, predecessors: e.target.value } : r)))
                                }
                                className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="number"
                                step="0.1"
                                value={row.weightFactor || ''}
                                placeholder="وزن %"
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, weightFactor: Number(e.target.value) } : r)))
                                }
                                className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black text-emerald-700 dark:text-emerald-400"
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="text"
                                value={row.linkedContractCode}
                                placeholder="کد ردیف/بخش"
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, linkedContractCode: e.target.value } : r)))
                                }
                                className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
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
          {/* STEP 4: SMART VALIDATION, EDITABLE GRID, S-CURVE & GANTT   */}
          {/* ========================================================= */}
          {currentStep === 4 && (
            <div className="space-y-6 animate-fadeIn">
              {/* 1. Smart Validation Status Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {validationChecks.map((chk) => {
                  const isPass = chk.status === 'PASS';
                  const isWarn = chk.status === 'WARN';
                  return (
                    <div
                      key={chk.id}
                      className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                        isPass
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70'
                          : isWarn
                          ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70'
                          : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/70'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <div
                          className={`p-2 rounded-xl shrink-0 ${
                            isPass
                              ? 'bg-emerald-500 text-white'
                              : isWarn
                              ? 'bg-amber-500 text-stone-950'
                              : 'bg-rose-600 text-white'
                          }`}
                        >
                          {isPass ? <CheckCircle2 size={18} /> : isWarn ? <AlertTriangle size={18} /> : <AlertCircle size={18} />}
                        </div>
                        <div>
                          <h4 className="text-xs font-black text-stone-900 dark:text-white">{chk.title}</h4>
                          <p className="text-[11px] font-medium text-stone-600 dark:text-slate-300 mt-1 leading-relaxed">
                            {chk.detail}
                          </p>
                        </div>
                      </div>

                      {chk.onFix && (
                        <button
                          type="button"
                          onClick={chk.onFix}
                          className="self-end px-3 py-1.5 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-950 text-[11px] font-black hover:opacity-90 transition-opacity cursor-pointer"
                        >
                          {chk.actionLabel || 'اصلاح خودکار'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 2. S-Curve Chart & Summary Gantt Preview */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* S-Curve Preview */}
                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black text-stone-800 dark:text-white flex items-center gap-2">
                      <BarChart3 size={16} className="text-amber-500" />
                      <span>منحنی S-Curve پیشرفت برنامه‌ای تجمعی</span>
                    </h4>
                    <span className="text-[11px] font-bold text-stone-500">
                      {basics.startDate} الی {basics.endDate}
                    </span>
                  </div>

                  <div className="h-56 w-full" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={sCurveData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="wizSCurveGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} unit="%" />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Area
                          type="monotone"
                          dataKey="plannedCumulative"
                          name="پیشرفت تجمعی برنامه‌ای (%)"
                          stroke="#d97706"
                          strokeWidth={2.5}
                          fillOpacity={1}
                          fill="url(#wizSCurveGrad)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Summary Gantt Preview */}
                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black text-stone-800 dark:text-white flex items-center gap-2">
                      <Clock size={16} className="text-amber-500" />
                      <span>نمای خلاصه گانت چارت فعالیت‌ها (Baseline Gantt)</span>
                    </h4>
                    <span className="text-[11px] font-bold text-stone-500">
                      {scheduleRows.length} فعالیت
                    </span>
                  </div>

                  <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                    {scheduleRows.map((act) => {
                      const totalSpan = Math.max(1, shamsiDiffDays(basics.startDate, basics.endDate) || 365);
                      const offsetDays = Math.max(0, shamsiDiffDays(basics.startDate, act.startDate));
                      const durDays = Math.max(5, shamsiDiffDays(act.startDate, act.endDate) || act.durationDays || 15);
                      const rightPct = Math.min(92, Math.max(0, Math.round((offsetDays / totalSpan) * 100)));
                      const widthPct = Math.min(100 - rightPct, Math.max(6, Math.round((durDays / totalSpan) * 100)));

                      return (
                        <div key={act.id} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-stone-800 dark:text-slate-200 truncate max-w-[220px]">
                              <span className="text-amber-600 ml-1">{act.activityId}</span>
                              {act.name}
                            </span>
                            <span className="text-[10px] text-stone-500">
                              {act.startDate} تا {act.endDate} ({act.weightFactor}٪)
                            </span>
                          </div>
                          <div className="w-full h-3 bg-stone-100 dark:bg-slate-800 rounded-full relative overflow-hidden">
                            <div
                              style={{ right: `${rightPct}%`, width: `${widthPct}%` }}
                              className={`absolute top-0 bottom-0 rounded-full ${
                                act.activityType === 'MILESTONE' ? 'bg-purple-600' : 'bg-amber-500'
                              }`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 3. Inline Editable Data Grid for Quick Error Correction */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200 dark:border-slate-800 overflow-hidden">
                <div className="p-3.5 border-b border-stone-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-stone-50/70 dark:bg-slate-800/50">
                  <div className="flex items-center gap-2">
                    <Edit3 size={15} className="text-amber-600" />
                    <span className="text-xs font-black text-stone-800 dark:text-white">
                      جدول ویرایش سریع درجا (بدون نیاز به آپلود مجدد اکسل)
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewGridTab('ESTIMATE')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer transition-colors ${
                        previewGridTab === 'ESTIMATE'
                          ? 'bg-stone-900 text-amber-400'
                          : 'bg-white dark:bg-slate-900 text-stone-600 dark:text-slate-300'
                      }`}
                    >
                      برآورد مالی گام ۲ ({estimateSummary.rowCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewGridTab('SCHEDULE')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer transition-colors ${
                        previewGridTab === 'SCHEDULE'
                          ? 'bg-stone-900 text-amber-400'
                          : 'bg-white dark:bg-slate-900 text-stone-600 dark:text-slate-300'
                      }`}
                    >
                      برنامه زمان‌بندی گام ۳ ({scheduleRows.length})
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-56 p-3">
                  {previewGridTab === 'SCHEDULE' ? (
                    <table className="w-full text-right text-xs">
                      <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 font-black">
                        <tr>
                          <th className="p-2">کد فعالیت</th>
                          <th className="p-2">نام فعالیت</th>
                          <th className="p-2">تاریخ شروع</th>
                          <th className="p-2">تاریخ پایان</th>
                          <th className="p-2">مدت (روز)</th>
                          <th className="p-2">ضریب وزنی (٪)</th>
                          <th className="p-2">پیشرفت واقعی (٪)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                        {scheduleRows.map((r) => (
                          <tr key={r.id}>
                            <td className="p-1.5 font-bold">{r.activityId}</td>
                            <td className="p-1.5">
                              <input
                                type="text"
                                value={r.name}
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((item) => (item.id === r.id ? { ...item, name: e.target.value } : item)))
                                }
                                className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="text"
                                value={r.startDate}
                                onChange={(e) => {
                                  const newStart = toEnglishDigits(e.target.value);
                                  setScheduleRows((prev) =>
                                    prev.map((item) => {
                                      if (item.id !== r.id) return item;
                                      const diff = shamsiDiffDays(newStart, item.endDate);
                                      const autoDur =
                                        newStart.length >= 8 && item.endDate && item.endDate.length >= 8 && diff >= 0
                                          ? Math.max(1, diff)
                                          : item.durationDays;
                                      return { ...item, startDate: newStart, durationDays: autoDur };
                                    })
                                  );
                                }}
                                className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="text"
                                value={r.endDate}
                                onChange={(e) => {
                                  const newEnd = toEnglishDigits(e.target.value);
                                  setScheduleRows((prev) =>
                                    prev.map((item) => {
                                      if (item.id !== r.id) return item;
                                      const diff = shamsiDiffDays(item.startDate, newEnd);
                                      const autoDur =
                                        item.startDate && item.startDate.length >= 8 && newEnd.length >= 8 && diff >= 0
                                          ? Math.max(1, diff)
                                          : item.durationDays;
                                      return { ...item, endDate: newEnd, durationDays: autoDur };
                                    })
                                  );
                                }}
                                className="w-24 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                value={r.durationDays}
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((item) => (item.id === r.id ? { ...item, durationDays: Number(e.target.value) } : item)))
                                }
                                className="w-16 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                step="0.1"
                                value={r.weightFactor}
                                onChange={(e) =>
                                  setScheduleRows((prev) => prev.map((item) => (item.id === r.id ? { ...item, weightFactor: Number(e.target.value) } : item)))
                                }
                                className="w-20 px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-black text-emerald-700"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={r.actualProgress ?? 0}
                                onChange={(e) =>
                                  setScheduleRows((prev) =>
                                    prev.map((item) =>
                                      item.id === r.id ? { ...item, actualProgress: Math.min(100, Math.max(0, Number(e.target.value))) } : item
                                    )
                                  )
                                }
                                className="w-20 px-2 py-1 bg-amber-50/70 dark:bg-slate-800 border border-amber-200 dark:border-slate-700 rounded-lg text-xs font-black text-amber-700"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="text-xs text-stone-600 dark:text-slate-300 flex items-center justify-between p-2">
                      <span>
                        تعداد ردیف‌های برآورد ثبت‌شده در گام ۲: <strong>{estimateSummary.rowCount} ردیف</strong> | جمع کل محاسبه‌شده:{' '}
                        <strong className="text-emerald-700 dark:text-emerald-400">
                          {formatThreeByThree(estimateSummary.finalTotal) || '0'} {basics.currency || 'ریال'}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setCurrentStep(2)}
                        className="px-3 py-1.5 bg-amber-500/15 text-amber-800 dark:text-amber-300 rounded-xl font-black cursor-pointer"
                      >
                        بازگشت به جدول کامل گام ۲ جهت ویرایش جزئیات
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* WIZARD FOOTER NAVIGATION */}
        <div className="px-6 py-4 bg-white dark:bg-slate-900 border-t border-stone-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div>
            {currentStep > 1 ? (
              <button
                type="button"
                onClick={() => setCurrentStep((prev) => (prev - 1) as any)}
                className="px-4 py-2.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 text-stone-700 dark:text-slate-200 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <ChevronRight size={15} />
                <span>مرحله قبلی</span>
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
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {editingProject && currentStep < 4 && (
              <button
                type="button"
                onClick={handleFinalSubmit}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md cursor-pointer transition-all"
              >
                <CheckCircle2 size={15} />
                <span>ذخیره سریع تغییرات پیمان</span>
              </button>
            )}

            {currentStep < 4 ? (
              <button
                type="button"
                onClick={() => {
                  if (currentStep === 1 && (!basics.title.trim() || !basics.number.trim() || !basics.contractor.trim())) {
                    alert('لطفاً عنوان قرارداد، شماره قرارداد و نام پیمانکار را در مرحله ۱ تکمیل نمایید.');
                    return;
                  }
                  setCurrentStep((prev) => (prev + 1) as any);
                }}
                className="px-6 py-2.5 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black flex items-center gap-2 shadow-md cursor-pointer transition-all"
              >
                <span>ادامه و رفتن به مرحله {currentStep + 1}</span>
                <ChevronLeft size={15} />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinalSubmit}
                className="px-7 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-2 shadow-lg shadow-emerald-600/20 cursor-pointer transition-all"
              >
                <CheckCircle2 size={17} />
                <span>
                  {editingProject
                    ? 'ذخیره تغییرات و بروزرسانی پرونده پیمان'
                    : 'تایید و ثبت نهایی قرارداد، برآورد و زمان‌بندی'}
                </span>
              </button>
            )}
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
                  <span className="text-xs font-black text-stone-800 dark:text-slate-200">{fd.label}</span>
                  <select
                    value={colMapModal.selectedMap[fd.key] ?? 0}
                    onChange={(e) =>
                      setColMapModal((prev) => ({
                        ...prev,
                        selectedMap: { ...prev.selectedMap, [fd.key]: Number(e.target.value) },
                      }))
                    }
                    className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white min-w-[180px]"
                  >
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
    </div>
  );
};
