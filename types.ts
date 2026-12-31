
import { OrganizationType, SystemUser } from './systemAdminTypes';
export type { SystemUser };

export enum UserRole {
  EMPLOYER = 'EMPLOYER', // کارفرما
  CONSULTANT = 'CONSULTANT', // مشاور
  CONTRACTOR = 'CONTRACTOR' // پیمانکار
}

export interface User {
  id: string;
  name: string;
  role: UserRole;
  email: string;
}

export interface PriceListItem {
  code: string;
  itemCode?: string;
  description: string;
  unit: string;
  price: number;
  priceListId?: string;
  priceListTitle?: string;
  weightPercent?: number; // درصد وزنی برای آیتم‌های ساختار شکست هزینه (CBS)
  quantity?: number; // مقدار فعالیت
  cbsNodeId?: string;
  cbsEntryBasis?: 'PERCENT' | 'QUANTITY';
}

export interface PriceList {
  id: string;
  title: string;
  year: string;
  type: string; 
  discipline?: string; // e.g. 'CIVIL' | 'MECHANICAL' | 'ELECTRICAL' | 'ROAD'
  disciplineTitle?: string; // e.g. 'ابنیه' | 'تاسیسات مکانیکی' | 'تاسیسات برقی'
  contractorCoefficient?: number; // ضریب پیشنهادی پیمانکار اختصاصی این رشته (مثلا 1.05 یا 0.95)
  fileName?: string;
  uploadDate: string;
  items?: PriceListItem[]; 
}

export interface ProjectResource {
  id: string;
  name: string;
  type: 'PRICE_LIST' | 'ESTIMATE' | 'CBS';
  uploadDate: string;
  fileSize?: string;
}

export interface GeneralCoefficient {
  id: string;
  name: string;
  value: number;
}

export interface ChapterCoefficient {
  id: string;
  chapterCode: string;
  priceListId?: string;
  multiplier: number;
}

export interface EstimateCoefficients {
  regional: number;      
  overhead: number;      
  contractor: number;    
  equipment: number;     
  others: number;        
  generalCoefficients?: GeneralCoefficient[]; 
  chapterCoefficients?: ChapterCoefficient[]; 
}

export interface ContractWarranty {
  id: string;
  type: 'PERFORMANCE_BOND' | 'ADVANCE_PAYMENT' | 'BID_BOND' | 'RETAINAGE' | 'INSURANCE_CAR' | 'THIRD_PARTY_INSURANCE';
  issuerBank: string;
  referenceNumber: string;
  amount: number;
  issueDate: string;
  expiryDate: string;
  status: 'ACTIVE' | 'EXPIRED' | 'RELEASED' | 'EXTENDED';
  description: string;
}

export interface ContractRevision {
  id: string;
  version: string;
  type: 'AMENDMENT' | 'TIME_EXTENSION' | 'PRICE_ADJUSTMENT' | 'SCOPE_CHANGE';
  date: string;
  approvedDate: string;
  changesDescription: string;
  amountDifference: number;
  durationDifference: number;
  status: 'DRAFT' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';
  orderNumber?: string;
  clauseRef?: string;
  sourceVariationId?: string;
  sourceOrigin?: 'MANUAL' | 'TECHNICAL_OFFICE_VARIATION';
  variationType?: BreakdownVariationType;
  gmpCeilingDelta?: number;
}

export interface CbsRevision {
  id: string;
  projectId?: string;
  version: string;
  date: string;
  author: string;
  changes: string;
  nodeCount: number;
  totalBudget: number;
  nodesSnapshot: any[]; // Use any[] temporarily to avoid circular dependency or import CbsNode if possible
}

export type ContractStatus = 
  | 'DRAFT' 
  | 'REGISTERED'
  | 'UNDER_REVIEW' 
  | 'APPROVED' 
  | 'ACTIVE' 
  | 'SUSPENDED' 
  | 'COMPLETED' 
  | 'CLOSED' 
  | 'TERMINATED' 
  | 'ARCHIVED';

export type ContractType = 'LUMP_SUM' | 'UNIT_PRICE' | 'EPC' | 'COST_PLUS' | 'CBS';

export interface CbsMappingItem {
  cbsCode: string;
  allocatedAmount: number;
  weightPercent: number; // وزن فیزیکی (Physical Weight %)
  financialWeightPercent?: number; // وزن مالی/ریالی (Financial Weight %)
  description?: string;
  unit?: string;
  quantity?: number;
  unitPrice?: number;
  baselineStartDate?: string;
  baselineEndDate?: string;
  durationDays?: number;
  predecessorCodes?: string; // e.g. "01FS+5d, 02SS"
  itemType?: 'NORMAL' | 'STARRED' | 'INVOICE';
  independentCoefficient?: number; // ضریب مستقل ردیف ستاره‌دار
  discipline?: string; // 'CIVIL' | 'MECHANICAL' | 'ELECTRICAL' | 'ROAD'
  disciplineTitle?: string;
  priceListId?: string;
  mappedBoqCodes?: string[]; // کدهای فصول یا ردیف‌های برآورد تخصیص یافته به این بسته کاری WBS
  earlyStartDate?: string;
  earlyFinishDate?: string;
  lateStartDate?: string;
  lateFinishDate?: string;
  totalFloatDays?: number;
  freeFloatDays?: number;
  isCriticalPath?: boolean;
  costCategory?: string;
  milestoneCondition?: string;
  costPlusFeePercent?: number;
  wbsCode?: string;
  activityId?: string;
  activityType?: 'NORMAL' | 'MILESTONE';
  linkedContractCode?: string;
  actualProgress?: number;
  isSummary?: boolean;
  constraintType?: 'ASAP' | 'SNET' | 'FNLT' | 'MSO' | 'MFO';
  constraintDate?: string;
  manHours?: number;
  isFeeExempt?: boolean;
  estimatedCeiling?: number;
  directCostAmount?: number;
  allocatedAmountWithFee?: number;
  costPlusBudgetMode?: 'DIRECT_COST' | 'FEE_INCLUSIVE';
  targetDate?: string;
}

export interface ContractAttachment {
  id: string;
  name: string;
  type: string;
  size: string;
  date: string;
  url?: string;
  category?: 'AGREEMENT' | 'PRICE_LIST' | 'WARRANTY_INSURANCE' | 'DRAWINGS' | 'AMENDMENT_MINUTES' | 'OTHER';
}

export interface ContractNote {
  id: string;
  author: string;
  text: string;
  date: string;
}

export interface ContractAuditLog {
  id: string;
  user: string;
  action: string;
  details: string;
  date: string;
}

export interface CbsContract {
  id: string;
  projectId: string;
  number: string;
  title: string;
  type: ContractType;
  status: ContractStatus;
  employer: string;
  contractor: string;
  consultant: string;
  employerOrgId?: string;
  contractorOrgId?: string;
  consultantOrgId?: string;
  issueDate: string;
  startDate: string;
  siteDeliveryDate?: string;
  tempDeliveryDate?: string;
  finalDeliveryDate?: string;
  guaranteePeriodMonths?: number;
  duration: number; // in days
  initialEndDate: string;
  currentEndDate: string;
  initialAmount: number;
  baseBudgetAmount?: number;
  currency: string;
  exchangeRate: number;
  paymentTerms: string;
  billingPeriod: string;
  adjustmentPeriod: string;
  advancePaymentPercent: number;
  advancePaymentAmount: number;
  advanceRetentionPercent: number;
  advancePaymentDeductionPercent?: number;
  goodPerformanceRetentionPercent: number;
  insurancePercent: number;
  taxPercent: number;
  isTaxExempt: boolean;
  includeVat?: boolean;
  vatPercent?: number;
  materialsOnSitePercent?: number;
  otherDeductions: string;
  specialConditions: string;
  cbsMapping: CbsMappingItem[];
  warranties: ContractWarranty[];
  revisions: ContractRevision[];
  attachments: ContractAttachment[];
  notes: ContractNote[];
  auditLogs: ContractAuditLog[];
  createdByUserId?: string;
  createdByUsername?: string;
  createdByOrgId?: string;
  createdByRole?: string;
  createdByJobLevel?: string;
  contractCoefficients?: { id: string; title: string; factor: number }[];
  managementFeePercent?: number;
  adjustmentBaseQuarter?: string;
  adjustmentBaseYear?: string;
  bidSubmissionDate?: string;
  cbsTerms?: Project['cbsTerms'];
  lumpSumTerms?: Project['lumpSumTerms'];
  costPlusTerms?: Project['costPlusTerms'];
  calendarConfig?: {
    workingDays: string[];
    dailyWorkHours: number;
    holidays?: string[];
    useIranianHolidays?: boolean;
  };
  scheduleActivities?: {
    id?: string;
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
    constraintType?: 'ASAP' | 'SNET' | 'FNLT' | 'MSO' | 'MFO';
    constraintDate?: string;
    manHours?: number;
    isSummary?: boolean;
  }[];
}

export type ContractApprovalStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export type ContractDiffSection =
  | 'BASIC_DATES'
  | 'STAKEHOLDERS'
  | 'FINANCIAL_DEDUCTIONS'
  | 'WARRANTIES'
  | 'REVISIONS'
  | 'WBS_ESTIMATE';

export interface ContractFieldDiff {
  id: string;
  section: ContractDiffSection;
  sectionLabel: string;
  fieldKey: string;
  fieldLabel: string;
  changeType: 'ADDED' | 'MODIFIED' | 'REMOVED';
  oldValue: string;
  newValue: string;
}

export type ContractChangeRequestType = 'EDIT' | 'ARCHIVE' | 'RESTORE';
export type ContractChangeRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ContractChangeRequest {
  id: string;
  projectId: string;
  contractNumber: string;
  projectTitle: string;
  requestType: ContractChangeRequestType;
  status: ContractChangeRequestStatus;
  requestedByUserId?: string;
  requestedByUsername: string;
  requestedByName: string;
  requestedByRole?: string;
  requestedAt: number;
  requestedShamsiDate: string;
  reason: string;
  diffs: ContractFieldDiff[];
  proposedProject?: Project;
  proposedSyncPayload?: {
    cbsContract?: CbsContract;
    syncedMapping?: CbsMappingItem[];
    financialCbsMapping?: CbsMappingItem[];
    normalizedEstimates?: EstimateItem[];
    planningActivities?: any[];
    preserveExistingEstimate?: boolean;
  };
  reviewedByUsername?: string;
  reviewedByName?: string;
  reviewedAt?: number;
  reviewedShamsiDate?: string;
  reviewNote?: string;
}

export interface ContractChangeAuditRecord {
  id: string;
  projectId: string;
  contractNumber: string;
  projectTitle: string;
  eventType:
    | 'CONTRACT_CREATED_PENDING'
    | 'CONTRACT_APPROVED'
    | 'CONTRACT_REJECTED'
    | 'DIRECT_EDIT'
    | 'EDIT_REQUEST_SUBMITTED'
    | 'EDIT_REQUEST_APPROVED'
    | 'EDIT_REQUEST_REJECTED'
    | 'DIRECT_ARCHIVE'
    | 'DIRECT_RESTORE'
    | 'ARCHIVE_REQUEST_APPROVED'
    | 'ARCHIVE_REQUEST_REJECTED'
    | 'RESTORE_REQUEST_APPROVED'
    | 'RESTORE_REQUEST_REJECTED'
    | 'HARD_DELETE'
    | 'BACKUP_EXPORT'
    | 'BACKUP_IMPORT';
  actorUsername: string;
  actorName: string;
  actorRole?: string;
  reviewedByName?: string;
  timestamp: number;
  shamsiDate: string;
  timeText: string;
  summary: string;
  reason?: string;
  reviewNote?: string;
  diffs: ContractFieldDiff[];
  requestId?: string;
}

export interface Project {
  id: string;
  title: string;
  contractNumber: string;
  employerName: string;
  consultantName: string;
  contractorName: string;
  employerOrgId?: string;
  consultantOrgId?: string;
  contractorOrgId?: string;
  status: 'ACTIVE' | 'PENDING' | 'COMPLETED' | 'ARCHIVED' | 'REGISTERED';
  previousStatus?: 'ACTIVE' | 'PENDING' | 'COMPLETED' | 'ARCHIVED' | 'REGISTERED';
  archivedAt?: number;
  archiveReason?: string;
  approvalStatus?: ContractApprovalStatus;
  submittedForApprovalAt?: number;
  submittedForApprovalBy?: string;
  approvedBy?: string;
  approvedAt?: number;
  approvedShamsiDate?: string;
  rejectionReason?: string;
  startDate: string;
  endDate: string;
  siteDeliveryDate: string;
  issueDate?: string;
  tempDeliveryDate?: string;
  finalDeliveryDate?: string;
  guaranteePeriodMonths?: number;
  contractType: string;
  priceLists: PriceList[]; 
  initialBudget: number;
  baseBudget?: number;
  resources: ProjectResource[];
  coefficients?: EstimateCoefficients;
  excelSearchResultsEstModal?: PriceListItem[]; 
  isSearchingEstModal?: boolean; 
  allowConsultantEmployerCreation?: boolean;
  createdByUserId?: string;
  createdByUsername?: string;
  createdByOrgId?: string;
  createdByRole?: string;
  createdByJobLevel?: string;
  createdAt?: number;
  updatedAt?: number;

  // Unified Contract additional fields
  paymentTerms?: string;
  billingPeriod?: string;
  adjustmentPeriod?: string;
  adjustmentBaseQuarter?: string;
  adjustmentBaseYear?: string;
  bidSubmissionDate?: string;
  calendarConfig?: {
    workingDays: string[];
    dailyWorkHours: number;
    holidays?: string[];
    useIranianHolidays?: boolean;
  };
  advancePaymentPercent?: number;
  advancePaymentAmount?: number;
  advanceRetentionPercent?: number;
  advancePaymentDeductionPercent?: number;
  goodPerformanceRetentionPercent?: number;
  insurancePercent?: number;
  taxPercent?: number;
  isTaxExempt?: boolean;
  includeVat?: boolean;
  vatPercent?: number;
  materialsOnSitePercent?: number;
  otherDeductions?: string;
  specialConditions?: string;
  financialProgress?: number;
  approvedCumulativeAmount?: number;
  approvedAdjustmentAmount?: number;
  warranties?: ContractWarranty[];
  revisions?: ContractRevision[];

  // CBS Specific project definition fields
  projectType?: string; // e.g. 'EPC', 'Industrial', 'Oil & Gas', 'Steel Plant', 'Infrastructure'
  location?: string;
  calendar?: string;
  currency?: string;
  uom?: string; // Unit of Measure (Base Unit)
  language?: string;
  timezone?: string;
  priceIndexPeriod?: string;
  performanceBondPercent?: number;
  
  // CBS project hierarchy structures
  areas?: string[];
  zones?: string[];
  facilities?: string[];
  disciplines?: string[];
  systems?: string[];
  subsystems?: string[];
  projectCodes?: string[];
  costCenters?: string[];
  cbsMapping?: CbsMappingItem[];
  wbsScheduleMapping?: CbsMappingItem[];
  boqEstimateItems?: EstimateItem[]; // جدول مستقل برآورد فهرست‌بها به تفکیک دفترچه‌ها برای قراردادهای فهرست‌بهایی
  
  // Custom metadata / notes / audit
  notesList?: { id: string; author: string; text: string; date: string }[];
  attachmentsList?: { id: string; name: string; size: string; date: string; purpose?: string; category?: string; url?: string }[];
  revisionHistoryList?: { id: string; version: string; author: string; changes: string; date: string }[];
  auditLogsList?: { id: string; user: string; action: string; details: string; date: string }[];
  // Lump-Sum (سرجمع) specialized contractual terms
  lumpSumTerms?: {
    variationValuationBasis?: 'CONTRACT_BREAKDOWN' | 'BASE_PRICE_LIST' | 'AGREED_INVOICE';
    variationReferencePriceList?: string;
    variationPlusMinusPercent?: number;
    variationCoefficient?: number;
    maxVariationCeilingPercent?: number;
    adjustmentType?: 'FIXED_NO_ADJUSTMENT' | 'INDEX_BASED' | 'FORMULA_BASED';
    adjustmentFormulaNotes?: string;
    adjustmentFixedCoeff?: number;
    adjustmentEngWeight?: number;
    adjustmentProcWeight?: number;
    adjustmentConstWeight?: number;
    adjustmentDefaultCoeff?: number;
    hasForeignCurrencyPortion?: boolean;
    foreignCurrencyCode?: string;
    foreignCurrencyPortionPercent?: number;
    baseExchangeRate?: number;
    milestonePaymentPolicy?: string;
  };

  // Cost-Plus / Management Contracting (مدیریت پیمان) specialized contractual terms
  costPlusTerms?: {
    feeModel?: 'FLAT_PERCENT' | 'TIERED_BY_CATEGORY' | 'FIXED_FEE_PLUS_PERCENT';
    baseManagementFeePercent?: number;
    materialsFeePercent?: number;
    laborSubcontractorFeePercent?: number;
    machineryEquipmentFeePercent?: number;
    fixedMonthlyFeeAmount?: number;
    revolvingFundAmount?: number;
    revolvingFundReplenishPercent?: number;
    gmpCeiling?: number;
    deductionsOnFeeOnly?: boolean;
    reimbursableCostsPolicy?: string;
    nonReimbursableCostsPolicy?: string;
  };

  cbsTerms?: {
    isAdjustable?: boolean;
    adjustmentIndexType?: 'FIXED_NO_ADJUSTMENT' | 'INDEX_BASED' | 'FORMULA_BASED';
    maxVariationCeilingPercent?: number;
    adjustmentFormulaNotes?: string;
    adjustmentFixedCoeff?: number;
    adjustmentEngWeight?: number;
    adjustmentProcWeight?: number;
    adjustmentConstWeight?: number;
    engineeringInsurancePercent?: number;
    procurementInsurancePercent?: number;
    constructionInsurancePercent?: number;
    liquidatedDamagesCapPercent?: number;
    hasForeignCurrencyPortion?: boolean;
    foreignCurrencyCode?: string;
    foreignCurrencyPortionPercent?: number;
    baseExchangeRate?: number;
  };

  // Unit-Price (فهرست‌بهایی) specialized contractual terms
  unitPriceTerms?: UnitPriceTerms;

  defaultSettings?: {
    allowOverBudget?: boolean;
    requireWorkflowApproval?: boolean;
    autoLockFrozenItems?: boolean;
    notifyOnStatusChange?: boolean;
  };
}

export type UnbudgetedBasePriceListPolicy =
  | 'REQUIRE_VARIATION_APPROVAL'
  | 'ALLOW_AT_BASE_PRICE_LIST'
  | 'ALLOW_WITH_ARTICLE29_TRACKING';

export interface UnitPriceTerms {
  /**
   * سیاست قراردادی برخورد با ردیف‌هایی که در برآورد منضم به پیمان نیستند
   * ولی در دفترچه‌های فهرست‌بهای پایه منضم به پیمان وجود دارند.
   */
  unbudgetedBasePriceListPolicy?: UnbudgetedBasePriceListPolicy;
  /** آیا ضرایب پیمان و ضریب فصل روی اقلام فهرست‌بهای پایه خارج از برآورد اعمال شود؟ */
  applyContractCoefficientsToUnbudgetedBaseItems?: boolean;
  /** ضریب اختصاصی در صورت غیرفعال بودن اعمال کامل ضرایب پیمان (پیش‌فرض ۱) */
  customUnbudgetedBaseCoefficient?: number;
  /** شماره بند / ماده شرط خصوصی در متن پیمان (اختیاری) */
  clauseReference?: string;
  /**
   * آیا اقلام خارج از برآورد / ستاره‌دار که هنوز مصوبه قیمت جدید و تغییر مقادیر ندارند
   * تا زمان تصویب نهایی در مبلغ قابل پرداخت صورت‌وضعیت معلق (مسدود) شوند؟ (پیش‌فرض: بله)
   */
  blockUnapprovedNewPricesInStatements?: boolean;
  /** آیا مالیات بر ارزش افزوده روی مبلغ مصالح پای‌کار (ماده ۳۷) اعمال شود؟ (پیش‌فرض: بله) */
  applyVatToMaterialsOnSite?: boolean;
  /** آیا کسورات قانونی (بیمه، حسن انجام کار، مالیات و پیش‌پرداخت) روی مصالح پای‌کار اعمال شود؟ (پیش‌فرض: بله) */
  applyStatutoryToMaterialsOnSite?: boolean;
}

export type ItemType = 'NORMAL' | 'STARRED' | 'INVOICE';

export interface EstimateItem {
  id: string;
  projectId: string;
  priceListId?: string;
  discipline?: string; // 'CIVIL' | 'MECHANICAL' | 'ELECTRICAL' | 'ROAD'
  disciplineTitle?: string;
  code: string;
  itemCode?: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  itemType?: ItemType; // New field
  independentCoefficient?: number; // New field
  weightPercent?: number; // CBS weight percent
  wbsCode?: string; // Optional linked Operational WBS Work Package code
  wbsTitle?: string;
  isFeeExempt?: boolean;
  isSummary?: boolean;

  // Phase 4A: Workflow
  status?: WorkflowStatus;
  assigneeId?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;

  // Phase 4B: Inter-Org
  ownerOrgId?: string;
  currentOrgId?: string;

  // Phase 4D: Freeze
  isFinalFrozen?: boolean;
  total?: number;

  // Phase 1 Estimate Governance: Baseline vs Variation Provenance (Nashriyeh 4311)
  originalContractQty?: number;
  isContractBaseline?: boolean;
  addedViaVariationId?: string;
  addedViaVariationNumber?: string;
  priceAnalysisRef?: string;
}

export interface MetreRow {
  id: string;
  projectId: string;
  minuteId?: string; 
  discipline?: string; // 'CIVIL' | 'MECHANICAL' | 'ELECTRICAL' | 'ROAD'
  disciplineTitle?: string;
  wbsCode?: string; // Optional linked Operational WBS Work Package code (e.g. 01.03 بتن مگر)
  wbsTitle?: string;
  itemCode: string;
  description: string;
  unit?: string;
  count: number;
  length: number;
  width: number;
  height: number;
  isArchived?: boolean;
  multiplier: number;
  partialTotal: number;
  searchResultItems?: PriceListItem[]; 
  isSearching?: boolean;
  itemType?: ItemType; // New field
  independentCoefficient?: number; // New field
  unitPrice?: number; // New field: Custom price for Starred/Invoice items in Metre
  priceListId?: string;
  isManualPartialTotal?: boolean;
  cbsNodeId?: string;
  cbsEntryBasis?: 'PERCENT' | 'QUANTITY';
  locationNote?: string;
  isDeduction?: boolean;

  // Audit Fields (Contractor vs Consultant vs Employer)
  contractorCount?: number;
  contractorLength?: number;
  contractorWidth?: number;
  contractorHeight?: number;
  contractorMultiplier?: number;
  contractorTotal?: number;

  consultantCount?: number;
  consultantLength?: number;
  consultantWidth?: number;
  consultantHeight?: number;
  consultantMultiplier?: number;
  consultantTotal?: number;
  consultantEditedBy?: string;
  consultantEditedAt?: string;

  employerCount?: number;
  employerLength?: number;
  employerWidth?: number;
  employerHeight?: number;
  employerMultiplier?: number;
  employerTotal?: number;
  employerEditedBy?: string;
  employerEditedAt?: string;
}

export enum WorkflowStatus {
  DRAFT = 'DRAFT',
  IN_REVIEW = 'IN_REVIEW',
  APPROVED_INTERNAL = 'APPROVED_INTERNAL',
  REJECTED = 'REJECTED',
  // Phase 4B: Inter-Org Statuses
  SENT_TO_CONSULTANT = 'SENT_TO_CONSULTANT',
  IN_CONSULTANT_REVIEW = 'IN_CONSULTANT_REVIEW',
  APPROVED_BY_CONSULTANT = 'APPROVED_BY_CONSULTANT', // New status
  SENT_TO_EMPLOYER = 'SENT_TO_EMPLOYER',
  IN_EMPLOYER_REVIEW = 'IN_EMPLOYER_REVIEW',
  APPROVED_BY_EMPLOYER = 'APPROVED_BY_EMPLOYER',
  APPROVED_FINAL = 'APPROVED_FINAL'
}

export type WorkflowAction = 
  | 'CREATE'
  | 'SUBMIT' 
  | 'REASSIGN' 
  | 'APPROVE' 
  | 'REJECT' 
  | 'RESUBMIT'
  | 'SIGN'
  | 'REPORT_SIGNATURE'
  // Phase 4B: Inter-Org Actions
  | 'SEND_TO_CONSULTANT'
  | 'SEND_TO_EMPLOYER'
  | 'SEND_TO_CONTRACTOR'
  | 'RETURN_TO_CONTRACTOR'
  | 'RETURN_TO_CONSULTANT'
  // Phase 4D: Freeze & Variation
  | 'FINAL_APPROVE'
  | 'UNFREEZE_BY_VARIATION'
  | 'EDIT';

export interface WorkflowEvent {
  id: string;
  timestamp: number;
  action: WorkflowAction;
  fromStatus?: WorkflowStatus;
  toStatus?: WorkflowStatus;
  actorUserId: string;
  actorName: string;
  actorTitle?: string;
  actorOrgId?: string;
  actorOrgName?: string;
  actorOrgType?: OrganizationType;
  roleKey?: string;
  assigneeUserId?: string;
  assigneeName?: string;
  assigneeTitle?: string;
  assigneeOrgId?: string;
  assigneeOrgName?: string;
  comment?: string;
  signature?: string; // Electronic signature of the actor at the time of signing
  signatureDate?: string; // Persian Shamsi signing date (تاریخ امضا)
  role?: string;
}

// Phase 4C: Notification System
export interface Notification {
  id: string;
  type: 'WORKFLOW' | 'SYSTEM';
  action: WorkflowAction;
  module: 'MINUTES' | 'STATEMENTS' | 'ESTIMATES' | 'PERMITS' | 'MATERIALS' | 'VARIATIONS' | 'ADJUSTMENT' | 'EXECUTION' | 'COMMUNICATIONS' | 'DCC' | 'QC' | string;
  recordId: string;
  projectId: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  orgId: string;
  status: 'UNREAD' | 'READ';
  createdAt: number;
  deepLink: string;
  message: string;
  documentTitle?: string;
  documentCode?: string;
  priority?: 'NORMAL' | 'HIGH' | 'URGENT';
}

export interface ProjectMinute {
  id: string;
  projectId: string;
  number: string;
  date: string;
  description: string;
  location: string;
  discipline?: string; // e.g. 'CIVIL' | 'MECHANICAL' | 'ELECTRICAL' | 'ROAD' | 'ALL'
  disciplineTitle?: string;

  // Engineering & Site Metadata
  minuteCategory?: 'WORK_VOLUME' | 'HIDDEN_WORK' | 'SITE_MATERIAL' | 'DEMOLITION' | 'EXTRA_ORDER' | 'RECTIFICATION' | 'PROGRESS_CBS' | 'MILESTONE_DELIVERY' | 'COST_PLUS_EXPENSE';
  drawingRef?: string;
  elevationOrAxis?: string;
  linkedPermitId?: string;
  sketchRef?: string;
  qcSheetRef?: string;

  // Legal Rectification (Amendment / Delta) & Superseding Audit Trail
  isRectification?: boolean; // صورت‌جلسه اصلاحی / برگشت مقدار (مجاز به ثبت مقادیر منفی در ریزمتره)
  rectifiesMinuteId?: string; // شناسه صورت‌جلسه مرجع که اصلاح یا جایگزین می‌شود
  rectifiesMinuteNumber?: string; // شماره صورت‌جلسه مرجع
  rectificationReason?: string; // علت مستند فنی/حقوقی اصلاح
  originalWorkPeriod?: string; // دوره / فصل واقعی وقوع عملیات (جهت اعمال شاخص صحیح در تعدیل)
  isSuperseded?: boolean; // ابطال و جایگزین‌شده (خارج از محاسبات و غیرقابل ویرایش)
  supersededByMinuteId?: string;
  supersededByMinuteNumber?: string;
  supersededAt?: string;
  supersededBy?: string;
  supersededReason?: string;
  
  // Phase 4A: Workflow
  status?: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;

  // Phase 4B: Inter-Org
  ownerOrgId?: string;
  currentOrgId?: string;

  // Phase 4D: Freeze
  isFinalFrozen?: boolean;
  cbsBasisMode?: 'PERCENT' | 'QUANTITY';
}

export interface ApprovalDetail {
  isApproved: boolean;
  comment: string;
  date?: string;
  userId?: string;
  userName?: string;
  userRole?: string;
  signature?: string; // Electronic signature base64 data URL
  assignedUserId?: string;
  assignedUserName?: string;
  assignedUserDepartment?: string;
  approvalStatus?: 'PENDING' | 'APPROVED_TECH' | 'APPROVED_NO_CLASH' | 'REJECTED';
  decidedAt?: number;
  reopenedByManager?: boolean;
}

export type WorkPermitCategory =
  | 'GENERAL'
  | 'CONCRETING'
  | 'REBAR_FORMWORK'
  | 'STEEL_STRUCTURE'
  | 'EXCAVATION'
  | 'PIPING_MECHANICAL'
  | 'ELECTRICAL'
  | 'ASPHALT_ROAD'
  | 'FINISHING_INSULATION'
  | 'COMMISSIONING'
  | 'HOT_WORK'
  | 'HEIGHT'
  | 'CONFINED_SPACE'
  | 'LIFTING'
  | 'NIGHT_WORK'
  | 'CHEMICAL';

export interface WorkPermitChecklistResponse {
  id: string;
  question: string;
  status: 'YES' | 'NO' | 'N_A';
  comment?: string;
  checkedBy?: string;
  checkedAt?: string;
  isMandatory?: boolean;
}

export interface WorkPermitExtensionRecord {
  id: string;
  extendedAt: string;
  previousEndDate?: string;
  previousEndTime: string;
  requestedEndDate?: string;
  requestedEndTime?: string;
  newEndTime: string;
  newDate?: string;
  isDateModifiedByConsultant?: boolean;
  reason: string;
  consultantComment?: string;
  requestedBy?: string;
  extendedBy: string;
}

export interface WorkPermitExtensionRequest {
  id: string;
  status: 'PENDING_CONSULTANT' | 'APPROVED' | 'MODIFIED_AND_APPROVED' | 'REJECTED';
  requestedAt: string;
  requestedByUserId?: string;
  requestedByName: string;
  previousEndDate: string;
  previousEndTime: string;
  requestedEndDate: string;
  requestedEndTime: string;
  reason: string;
  decidedAt?: string;
  decidedByUserId?: string;
  decidedByName?: string;
  approvedEndDate?: string;
  approvedEndTime?: string;
  isDateModifiedByConsultant?: boolean;
  consultantComment?: string;
  contractorNotifiedOfModification?: boolean;
}

export interface WorkPermitCloseOut {
  isClosed: boolean;
  closedDate?: string;
  closedTime?: string;
  closedAt?: string;
  closedBy?: string;
  originalEndDate?: string;
  originalEndTime?: string;
  // Engineering handover checks
  executedPerIfc?: boolean;
  qcInspectionPassed?: boolean;
  asBuiltUpdated?: boolean;
  readyForMetre?: boolean;
  // Legacy safety close-out compatibility
  siteCleanAndSafe?: boolean;
  lotoRemoved?: boolean;
  noSmolderingFire?: boolean;
  barriersRestored?: boolean;
  remarks?: string;
}

export interface WorkPermitSurveyControl {
  isVerified?: boolean;
  benchmarkRef?: string;
  designElevation?: string;
  coordinatesRef?: string;
  surveyorName?: string;
  verifiedAt?: string;
}

export interface WorkPermitClashClearance {
  civilCleared?: boolean;
  electricalCleared?: boolean;
  mechanicalCleared?: boolean;
  instrumentationCleared?: boolean;
  embeddedItemsNote?: string;
}

export interface WorkPermitGasTest {
  isRequired?: boolean;
  performed?: boolean;
  oxygenLevel?: number;
  flammableGas?: number;
  carbonMonoxide?: number;
  hydrogenSulfide?: number;
  testedAt?: string;
  testerName?: string;
  calibrationDeviceNo?: string;
  status?: 'SAFE' | 'UNSAFE';
}

export interface WorkPermitLoto {
  isRequired?: boolean;
  isApplied?: boolean;
  tagNumbers?: string;
  lockNumbers?: string;
  isolationPoint?: string;
  isolatedBy?: string;
  zeroEnergyVerified?: boolean;
}

export interface WorkPermitFireWatch {
  isRequired?: boolean;
  watcherName?: string;
  extinguisherType?: string;
  extinguisherCount?: number;
}

export interface WorkPermitConcretingSpecs {
  volumeM3?: number;
  concreteGrade?: string;
  slumpTarget?: string;
  batchingPlant?: string;
  pumpRequired?: boolean;
  vibratorCount?: number;
  linkedRfiNumber?: string;
}

export interface WorkPermit {
  id: string;
  projectId: string;
  number: string;
  date: string;
  endDate?: string;
  location: string;
  description: string;

  // Categorization, risk & time validity
  category?: WorkPermitCategory;
  operationTypeCustom?: string; // نوع آزاد عملیات مهندسی (نوشتاری دلخواه کاربر)
  supervisorConditions?: string; // شروط و دستورات اجرایی دستگاه نظارت/مشاور
  disciplineRoutingStage?: 'DRAFT' | 'CONTRACTOR_DISCIPLINES' | 'CONTRACTOR_MANAGER' | 'CONSULTANT_MANAGER_INBOX' | 'CONSULTANT_DISCIPLINES' | 'CONSULTANT_MANAGER' | 'ISSUED';
  prerequisitePermitId?: string; // شناسه مجوز کار مرحله پیش‌نیاز (عملیات قبلی)
  prerequisitePermitNumber?: string; // شماره مجوز کار مرحله پیش‌نیاز
  checklistDefinedByConsultant?: boolean; // آیا چک‌لیست این عملیات توسط مهندس مشاور تعریف/تایید شده است؟
  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  startTime?: string;
  endTime?: string;
  validityStatus?: 'VALID' | 'EXPIRED' | 'EXTENDED' | 'SUSPENDED' | 'CLOSED';
  wbsNodeId?: string; // Link to WBS/CBS activity or Milestone
  wbsCode?: string;

  // Engineering documentation, location geometry & HSE Safe Work Permit linkage
  linkedRfiNumber?: string;
  linkedDrawingNumber?: string;
  drawingRevision?: string;
  methodStatementRef?: string;
  estimateItemCode?: string;
  linkedMaterialRef?: string;
  axisRange?: string;
  elevationLevel?: string;
  estimatedVolume?: number;
  volumeUnit?: string;
  requiredQcTests?: string;
  surveyControl?: WorkPermitSurveyControl;
  clashClearance?: WorkPermitClashClearance;

  // Direct link to HSE Module Safe Work Permit
  requiresHsePermit?: boolean;
  linkedHsePermitId?: string;
  linkedHsePermitNumber?: string;

  // Execution metadata
  subcontractorName?: string;
  permitReceiverName?: string;
  workerCount?: number;
  authorizedWorkers?: string;
  linkedMachineName?: string;
  operatorCertVerified?: boolean;
  requiredDisciplines?: string[];

  // Checklist & Legacy/Technical Controls
  checklistResponses?: WorkPermitChecklistResponse[];
  requiredPpe?: string[];
  gasTest?: WorkPermitGasTest;
  isolationLoto?: WorkPermitLoto;
  fireWatch?: WorkPermitFireWatch;
  concretingSpecs?: WorkPermitConcretingSpecs;
  categorySpecs?: Record<string, any>;
  linkedMinuteId?: string;
  linkedMinuteNumber?: string;
  emergencyPlan?: string;
  attachmentNotes?: string;

  // Extensions, Stop Work Order (SWO) & Close-out Handover
  originalEndDate?: string;
  extensionRequest?: WorkPermitExtensionRequest;
  extensionHistory?: WorkPermitExtensionRecord[];
  suspensionReason?: string;
  lastSuspensionReason?: string;
  suspendedBy?: string;
  suspendedAt?: string;
  resumeReason?: string;
  resumedBy?: string;
  resumedAt?: string;
  closeOut?: WorkPermitCloseOut;

  // Contractor Disciplines
  contractorDcc: ApprovalDetail;
  contractorSurveyor: ApprovalDetail;
  contractorHse: ApprovalDetail;
  contractorCivil: ApprovalDetail;
  contractorElectrical: ApprovalDetail;
  contractorMechanical: ApprovalDetail;

  // Consultant Disciplines
  consultantDcc: ApprovalDetail;
  consultantSurveyor: ApprovalDetail;
  consultantHse: ApprovalDetail;
  consultantCivil: ApprovalDetail;
  consultantElectrical: ApprovalDetail;
  consultantMechanical: ApprovalDetail;

  // Employer Disciplines
  employerDcc?: ApprovalDetail;
  employerSurveyor?: ApprovalDetail;
  employerHse?: ApprovalDetail;
  employerCivil?: ApprovalDetail;
  employerElectrical?: ApprovalDetail;
  employerMechanical?: ApprovalDetail;

  // New Organizational Approvals (3 Organizations x 3 Roles)
  contractorExpertApproval?: ApprovalDetail;     // کارشناس پیمانکار
  contractorUnitHeadApproval?: ApprovalDetail;    // سرپرست واحد پیمانکار
  contractorSiteManagerApproval?: ApprovalDetail;  // سرپرست کارگاه پیمانکار

  consultantExpertApproval?: ApprovalDetail;     // کارشناس مشاور/نظارت
  consultantUnitHeadApproval?: ApprovalDetail;    // سرپرست واحد مشاور/نظارت
  consultantSiteManagerApproval?: ApprovalDetail;  // سرپرست کارگاه مشاور/نظارت

  employerExpertApproval?: ApprovalDetail;       // کارشناس کارفرما
  employerUnitHeadApproval?: ApprovalDetail;      // سرپرست واحد کارفرما
  employerSiteManagerApproval?: ApprovalDetail;    // سرپرست کارگاه کارفرما

  // Final Approvals
  contractorManagerApproved: boolean;
  supervisorManagerApproved: boolean;
  status: WorkflowStatus; // Unified status
  workflowStatus?: WorkflowStatus;
  updatedAt?: number;

  // Phase 4A: Workflow
  assigneeId?: string;
  assigneeName?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;

  // Phase 4B: Inter-Org
  ownerOrgId?: string;
  currentOrgId?: string;

  // Phase 4D: Freeze & Module
  isFinalFrozen?: boolean;
  module?: string;
}

export interface StatementMaterialOnSiteItem {
  id: string;
  title: string;
  unit?: string;
  quantity: number;
  unitPrice: number;
  payablePercent: number; // نرخ پرداخت مصالح پای کار طبق ماده ۳۷ (معمولاً ۷۰٪ تا ۸۵٪)
  totalAmount: number;
  note?: string;
}

export type StatementCustomLineCategory =
  | 'DELAY_PENALTY'
  | 'QC_NCR_DEDUCTION'
  | 'ON_ACCOUNT_PAYMENT'
  | 'SUBCONTRACTOR_DEDUCTION'
  | 'OTHER_DEDUCTION'
  | 'OTHER_ADDITION';

export interface StatementCustomLineItem {
  id: string;
  category: StatementCustomLineCategory;
  title: string;
  kind: 'DEDUCTION' | 'ADDITION';
  amount: number;
  referenceNo?: string;
  note?: string;
}

export interface StatementFinancialSnapshot {
  frozenAt: string;
  frozenBy?: string;
  previousRaw: number;
  periodRaw: number;
  cumulativeRaw: number;
  previousGross: number;
  periodGross: number;
  cumulativeGross: number;
  contractor: { previous: number; current: number; cumulative: number };
  consultant: { previous: number; current: number; cumulative: number };
  employer: { previous: number; current: number; cumulative: number };
  materialsOnSitePrevious: number;
  materialsOnSitePeriod: number;
  materialsOnSiteCumulative: number;
  customDeductionsPrevious: number;
  customAdditionsPrevious: number;
  customDeductionsPeriod: number;
  customAdditionsPeriod: number;
  customDeductionsCumulative: number;
  customAdditionsCumulative: number;
  applyDed: boolean;
  applyVat: boolean;
  contractIncludesVat: boolean;
  insPct: number;
  perfPct: number;
  taxPct: number;
  advPct: number;
  vatPct: number;
  totalDedPct: number;
  advanceCap: number;
  remainingAdvanceBalance: number;
  isAdvanceFullyRecovered: boolean;
  prevInsurance: number;
  prevPerformance: number;
  prevTax: number;
  prevAdvance: number;
  prevTotalDeductions: number;
  prevVat: number;
  prevNetPayable: number;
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
  revisedContractBudget?: number;
  contractCoefficientsSnapshot?: Project['coefficients'];
}

export type StatementPaymentMethod =
  | 'BANK_TRANSFER'
  | 'TREASURY_BILL'
  | 'CHEQUE'
  | 'OFFSET';

export type StatementPaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID';

export interface StatementPaymentRecord {
  id: string;
  date: string; // Persian Shamsi payment date (YYYY/MM/DD)
  amount: number;
  method: StatementPaymentMethod;
  referenceNo?: string; // شماره حواله / چک / اسناد خزانه اسلامی
  maturityDate?: string; // تاریخ سررسید (ویژه اسناد خزانه اسلامی اخزا / چک)
  note?: string;
  recordedBy?: string;
  recordedAt?: string;
}

export interface Statement {
  id: string;
  projectId: string;
  number: string;
  date: string;
  startDate: string;
  endDate: string;
  description: string;
  selectedMinuteIds: string[]; // IDs of minutes included in this statement
  status: WorkflowStatus | 'DRAFT' | 'PENDING' | 'APPROVED'; // Backward compatibility
  statementType?: 'INTERIM' | 'PRE_FINAL' | 'FINAL' | 'FINAL_SUPPLEMENT';
  applyStatutoryDeductions?: boolean;
  applyVat?: boolean;

  // Official Revision & Superseding Audit Trail (Article 37 / Article 40)
  revisionNumber?: number; // 0 = نسخه اصلی، 1 = تجدیدنظر اول (Rev.1)، ...
  revisesStatementId?: string; // شناسه صورت‌وضعیت مرجع که تجدیدنظر یا متمم شده
  revisesStatementNumber?: string; // شماره صورت‌وضعیت مرجع
  revisionReason?: string; // علت مستند قانونی/فنی تجدیدنظر یا متمم قطعی
  isSuperseded?: boolean; // نسخه قبلی باطل/جایگزین‌شده (خارج از زنجیره تجمعی)
  supersededByStatementId?: string;
  supersededByStatementNumber?: string;
  supersededAt?: string;
  supersededBy?: string;
  supersededReason?: string;

  // Article 37 Materials on Site & Contractual Deductions/Additions
  materialsOnSiteItems?: StatementMaterialOnSiteItem[];
  materialsOnSiteCumulativeAmount?: number;
  customLineItems?: StatementCustomLineItem[];

  // Persisted headline totals & Immutable Final Approval Snapshot
  cumulativeAmount?: number;
  periodAmount?: number;
  netPayableAmount?: number;
  financialSnapshot?: StatementFinancialSnapshot;

  // Article 37 & Circular 5090 Payment / Treasury Tracking
  paymentRecords?: StatementPaymentRecord[];
  paidAmount?: number;
  paymentStatus?: StatementPaymentStatus;
  paymentDueDate?: string;
  lastPaymentDate?: string;
  
  // Phase 4A: Workflow
  assigneeId?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;

  // Phase 4B: Inter-Org
  ownerOrgId?: string;
  currentOrgId?: string;

  // Phase 4D: Freeze
  isFinalFrozen?: boolean;
  values?: any[];
}

// --- MRS: Material Receipt Slip (Inbound) ---
export interface MrsMaterialItem {
  id: string; 
  materialType: string; // e.g., Cement, Steel, Sand
  materialName: string; // Detail description
  quantity: number;
  unit: string;
  supplier: string;
  unitPrice?: number; // ارزش واحد (مخصوص مدیریت پیمان و ارزش‌گذاری انبار)
  totalPrice?: number; // مبلغ کل قلم
  qcStatus?: 'APPROVED' | 'CONDITIONAL' | 'REJECTED' | 'PENDING_LAB'; // وضعیت کنترل کیفیت
  testSheetNo?: string; // شماره شیت آزمایشگاه / گواهی استاندارد
  wbsCode?: string; // کد فعالیت یا بسته هزینه ساختار شکست
  batchOrHeatNo?: string; // شماره بچ / پارت تولید کارخانه
  minStockLevel?: number; // نقطه سفارش اختصاصی
  wastagePercent?: number; // درصد پرت مجاز
  onSiteEligible?: boolean; // مشمول مصالح پای‌کار صورت‌وضعیت
}

export type MaterialSupplySource = 'CONTRACTOR' | 'EMPLOYER_FREE_ISSUE' | 'COST_PLUS_REVOLVING';

export interface MrsRecord {
  id: string;
  projectId: string;
  serialNumber: string; // شماره سریال قبض
  entryDate: string;
  entryTime: string;
  
  items: MrsMaterialItem[]; 
  
  // Transport Info
  driverName: string;
  plateNumber: string;
  vehicleType: string;
  waybillNumber?: string; // شماره بارنامه رسمی
  weighbridgeNumber?: string; // شماره قبض باسکول کارگاهی
  attachmentNote?: string; // شرح پیوست‌ها (گواهی استاندارد/تست میل/فاکتور)
  
  // Financial & Contract Specifics (Cost-Plus, Lump Sum, CBS, Unit-Rate)
  supplySource?: MaterialSupplySource; // منبع تامین مصالح (پیمانکار / امانی کارفرما / تنخواه مدیریت پیمان)
  invoiceNumber?: string; // شماره فاکتور یا سند مثبته
  invoiceAmount?: number; // مبلغ کل فاکتور خرید
  supplierName?: string; // فروشنده / کارخانه
  hasInvoiceVoucher?: boolean; // آیا ضمیمه فاکتور دارد؟
  targetWbsCode?: string; // بسته هزینه / ردیف پیمان متناظر
  isOnSitePayable?: boolean; // مصالح پای‌کار قابل درج در صورت‌وضعیت
  linkedStatementId?: string; // شناسه صورت‌وضعیت مرتبط
  linkedMinuteNumber?: string; // شماره صورت‌جلسه اجرا مرتبط

  // Approvals
  techOfficeApproval?: ApprovalDetail; // دفتر فنی پیمانکار
  siteManagerApproval?: ApprovalDetail; // سرپرست کارگاه پیمانکار
  supervisorApproval?: ApprovalDetail; // دستگاه نظارت

  // New Organizational Approvals (3 Organizations x 3 Roles)
  contractorExpertApproval?: ApprovalDetail;     // کارشناس پیمانکار
  contractorUnitHeadApproval?: ApprovalDetail;    // سرپرست واحد پیمانکار
  contractorSiteManagerApproval?: ApprovalDetail;  // سرپرست کارگاه پیمانکار

  consultantExpertApproval?: ApprovalDetail;     // کارشناس مشاور/نظارت
  consultantUnitHeadApproval?: ApprovalDetail;    // سرپرست واحد مشاور/نظارت
  consultantSiteManagerApproval?: ApprovalDetail;  // سرپرست کارگاه مشاور/نظارت

  employerExpertApproval?: ApprovalDetail;       // کارشناس کارفرما
  employerUnitHeadApproval?: ApprovalDetail;      // سرپرست واحد کارفرما
  employerSiteManagerApproval?: ApprovalDetail;    // سرپرست کارگاه کارفرما
  
  status: WorkflowStatus;
  storageLocation: string; // محل دپو

  // Phase 4A: Workflow
  assigneeId?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;

  // Phase 4B: Inter-Org
  ownerOrgId?: string;
  currentOrgId?: string;

  // Phase 4D: Freeze
  isFinalFrozen?: boolean;
}

// --- MIV: Material Issue Voucher (Outbound) ---
export interface MivMaterialItem {
  id: string;
  materialType?: string; // Added field
  materialName: string; // Must match incoming material
  quantity: number;
  unit: string;
  remarks?: string;
  wbsCode?: string; // بسته کاری مصرف کننده
  wastageQty?: number; // مقدار پرت/افت حین اجرا
  unitPrice?: number; // بهای میانگین موزون در زمان خروج
}

export interface MivRecord {
  id: string;
  projectId: string;
  serialNumber: string;
  date: string;
  requestedBy: string; // پیمانکار جزء / سرپرست اجرا
  location: string; // محل مصرف
  description: string; // شرح کار
  targetWbsCode?: string; // بسته کاری یا مرحله متناظر
  linkedPermitNumber?: string; // شماره مجوز کار (PTW) مرتبط
  linkedMinuteNumber?: string; // شماره صورت‌جلسه اجرا مرتبط
  
  items: MivMaterialItem[];

  // Approvals
  warehouseManagerApproval: ApprovalDetail; // انباردار
  siteManagerApproval: ApprovalDetail; // سرپرست کارگاه
  
  // New Organizational Approvals (3 Organizations x 3 Roles)
  contractorExpertApproval?: ApprovalDetail;     // کارشناس پیمانکار
  contractorUnitHeadApproval?: ApprovalDetail;    // سرپرست واحد پیمانکار
  contractorSiteManagerApproval?: ApprovalDetail;  // سرپرست کارگاه پیمانکار

  consultantExpertApproval?: ApprovalDetail;     // کارشناس مشاور/نظارت
  consultantUnitHeadApproval?: ApprovalDetail;    // سرپرست واحد مشاور/نظارت
  consultantSiteManagerApproval?: ApprovalDetail;  // سرپرست کارگاه مشاور/نظارت

  employerExpertApproval?: ApprovalDetail;       // کارشناس کارفرما
  employerUnitHeadApproval?: ApprovalDetail;      // سرپرست واحد کارفرما
  employerSiteManagerApproval?: ApprovalDetail;    // سرپرست کارگاه کارفرما

  status: WorkflowStatus;

  // Phase 4A: Workflow
  assigneeId?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;

  // Phase 4B: Inter-Org
  ownerOrgId?: string;
  currentOrgId?: string;

  // Phase 4D: Freeze
  isFinalFrozen?: boolean;
}

// --- MRV: Material Return Voucher (Site to Warehouse) ---
export interface MrvRecord {
  id: string;
  projectId: string;
  serialNumber: string;
  date: string;
  returnedBy: string;
  sourceLocation: string;
  storageLocation: string;
  targetWbsCode?: string;
  linkedMivSerial?: string;
  linkedMinuteNumber?: string;
  reason?: string;
  items: MivMaterialItem[];

  contractorExpertApproval?: ApprovalDetail;
  contractorUnitHeadApproval?: ApprovalDetail;
  contractorSiteManagerApproval?: ApprovalDetail;
  consultantExpertApproval?: ApprovalDetail;
  consultantUnitHeadApproval?: ApprovalDetail;
  consultantSiteManagerApproval?: ApprovalDetail;
  employerExpertApproval?: ApprovalDetail;
  employerUnitHeadApproval?: ApprovalDetail;
  employerSiteManagerApproval?: ApprovalDetail;

  status: WorkflowStatus;
  assigneeId?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
  isFinalFrozen?: boolean;
}

// --- Warehouse Stocktaking & Physical Adjustment ---
export interface StocktakingItem {
  id: string;
  materialType: string;
  materialName: string;
  unit: string;
  bookQty: number;
  countedQty: number;
  diffQty: number;
  reason?: string;
}

export interface StocktakingRecord {
  id: string;
  projectId: string;
  serialNumber: string;
  date: string;
  countManager: string;
  storageLocation: string;
  description?: string;
  items: StocktakingItem[];

  status: WorkflowStatus;
  assigneeId?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
  isFinalFrozen?: boolean;
}

// --- Material Catalog & Threshold Settings ---
export interface MaterialCatalogSetting {
  id: string;
  projectId: string;
  materialName: string;
  materialType: string;
  unit: string;
  minStockLevel: number;
  wastageLimitPercent: number;
  estimatedBoqQty: number;
  linkedBoqCodes?: string[];
  bomCoefficient?: number;
  standardUnitPrice: number;
  onSiteEligible: boolean;
}

// --- Variation Order Types ---
export interface VariationItem {
  code: string;
  itemCode?: string;
  description: string;
  unit: string;
  unitPrice: number;
  itemType: ItemType;
  independentCoefficient: number;
  
  originalQty: number; // مقدار اولیه پیمان
  contractorQty?: number; // مقدار ادعایی پیمانکار
  consultantQty?: number; // مقدار تایید شده مشاور
  employerQty?: number; // مقدار تایید نهایی کارفرما (مبنای جدید)
  originalWeightFactor?: number; // درصد وزنی اولیه
  weightFactor?: number; // درصد وزنی جدید/ادعایی
  contractorWeightFactor?: number;
  consultantWeightFactor?: number;
  employerWeightFactor?: number;
  originalAmount?: number; // مبلغ اولیه ردیف (برای ردیف‌های مقطوع یا محاسبه دقیق)
  contractorAmount?: number; // مبلغ پیشنهادی پیمانکار
  consultantAmount?: number; // مبلغ بررسی مشاور
  employerAmount?: number; // مبلغ مصوب کارفرما
  isLumpSumRow?: boolean; // ردیف مقطوع / بر حسب مبلغ بدون وابستگی به مقدار
  isNewItem?: boolean; // ردیف جدید اضافه‌شده در تغییر مقادیر (قابل ویرایش کد، شرح، واحد و بهای واحد توسط ارکان پروژه)
  priceListId?: string;
  priceAnalysisRef?: string; // شماره صورتجلسه آنالیز بها برای ردیف‌های ستاره‌دار / فاکتوری (بند ج ماده ۲۹)
  isBasePriceListClauseItem?: boolean; // ردیف فهرست‌بهای پایه فاقد برآورد اولیه (مشمول بند قرارداد فهرست‌بها)
  baseIndexPeriod?: string; // دوره شاخص مبنای اختصاصی ردیف جدید (زمان توافق قیمت جدید / ابلاغ VO)
  baseIndexOverride?: number; // شاخص مبنای اختصاصی ردیف جدید
  costCategory?: string; // دسته هزینه در قرارداد مدیریت پیمان (مصالح / دستمزد / ماشین‌آلات)
  isFeeExempt?: boolean; // آیا ردیف از حق‌الزحمه مدیریت پیمان معاف است؟
  costPlusFeePercent?: number; // درصد حق‌الزحمه اختصاصی ردیف در مدیریت پیمان
  milestoneCondition?: string; // شرط تحقق مرحله پرداخت در قرارداد سرجمع
  targetDate?: string; // تاریخ هدف / موعد تحویل مرحله
}

export type BreakdownVariationType =
  | 'QUANTITY_CHANGE'
  | 'BUDGET_REALLOCATION'
  | 'NEW_WORK_PACKAGE'
  | 'SCOPE_OMISSION'
  | 'CEILING_AMENDMENT';

export interface VariationOrder {
  id: string;
  projectId: string;
  number: string;
  date: string;
  description: string;
  status: WorkflowStatus; // Unified status
  items: VariationItem[];
  variationType?: BreakdownVariationType;
  directiveNumber?: string;
  technicalJustification?: string;
  baseIndexPeriod?: string; // دوره شاخص مبنای تغییر مقادیر / ابلاغ کار جدید
  timeImpactDays?: number;
  consultantTimeImpactDays?: number;
  employerTimeImpactDays?: number;
  durationDifference?: number;
  gmpCeilingDelta?: number; // مبلغ اصلاح سقف تضمین‌شده GMP در الحاقیه‌های CEILING_AMENDMENT مدیریت پیمان

  // Phase 4A: Workflow
  assigneeId?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;

  // Phase 4B: Inter-Org
  ownerOrgId?: string;
  currentOrgId?: string;

  // Phase 4D: Freeze
  isFinalFrozen?: boolean;
}

// Phase 4D: Freeze Variation
export interface FreezeVariationRequest {
  id: string;
  parentRecordId: string; // ID of the frozen Minute or Statement
  reason: string;
  createdById: string;
  createdAt: number;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
}

// --- Adjustment Module Types ---
export interface ChapterPeriodIndex {
  chapterCode: string;
  baseIndex: number;
  performanceIndex: number;
  capIndex?: number; // شاخص سقف مجاز / متوسط دوران مجاز در حالت تاخیر غیرمجاز (بند ۱-۸ بخشنامه)
  discipline?: string; // e.g., 'CIVIL' | 'MECHANICAL' | 'ELECTRICAL' | 'ROAD'
  disciplineTitle?: string; // e.g., 'ابنیه' | 'تاسیسات مکانیکی' | 'تاسیسات برقی'
  chapterTitle?: string; // e.g., 'عملیات تخریب' | 'لوله‌های فولادی'
  starredBaseIndex?: number; // شاخص مبنای اختصاصی اقلام ستاره‌دار همین فصل (I₀*)
  isStarredCustomBase?: boolean; // آیا دارای شاخص مبنای اختصاصی (اقلام ستاره‌دار/قیمت جدید) است؟
  customBasePeriodTitle?: string; // عنوان دوره شاخص مبنای اختصاصی
}

export interface AdjustmentPeriod {
  id: string;
  title: string;
  days: number;
  indices: ChapterPeriodIndex[];
}

export interface AdjustmentSnapshotChapterLine {
  periodId: string;
  chapterCode: string;
  disciplineKey: string;
  prevCumulativeWork: number;
  currCumulativeWork: number;
  periodWorkAmount: number;
  excludedForeignAmount?: number;
  starredPortionAmount: number;
  baseIndex: number;
  performanceIndex: number;
  capIndex?: number;
  starredBaseIndex?: number;
  effectivePerfIndex: number;
  adjustableFactor?: number;
  adjustmentAmount: number;
}

export interface AdjustmentFinancialSnapshot {
  grossAdjustment: number;
  deductedProvisional: number;
  netPayableAdjustment: number;
  totalBaseWorkAmount: number;
  excludedInvoiceAmount: number;
  excludedForeignTotalAmount?: number;
  starredTotalAmount: number;
  weightedAverageK: number;
  weightedIndexGrowthPercent: number;
  adjustmentMode?: 'UNIT_PRICE_INDEX' | 'CBS_INDEX' | 'CBS_FORMULA_EPC' | 'DISABLED';
  formulaFixedCoeff?: number;
  chapterLines: AdjustmentSnapshotChapterLine[];
  capturedAt: string;
  frozenAt?: string;
  frozenBy?: string;
  isFrozenSnapshot: boolean;
}

export interface AdjustmentRecord {
  id: string;
  projectId: string;
  statementId: string;
  number: string;
  date: string;
  description: string;
  coefficient: number; // e.g., 0.95
  status: WorkflowStatus;
  isMultiPeriod: boolean;
  totalDays: number;
  periods: AdjustmentPeriod[];
  selectedRootCodes?: string[];
  baseIndexPeriod?: string; // دوره شاخص مبنای پیمان (مثلاً سه‌ماهه اول ۱۴۰۳)
  excludeInvoiceItems?: boolean; // حذف خودکار اقلام فاکتوری طبق بخشنامه تعدیل
  delayType?: 'ON_TIME' | 'AUTHORIZED_DELAY' | 'UNAUTHORIZED_DELAY'; // وضعیت مدت پیمان (در مدت اولیه / تاخیر مجاز / تاخیر غیرمجاز)
  adjustmentType?: 'PROVISIONAL' | 'FINAL' | 'DIFFERENTIAL'; // نوع تعدیل: علی‌الحساب (موقت) | قطعی | مابه‌التفاوت قطعی و موقت
  linkedProvisionalAdjustmentId?: string; // شناسه تعدیل علی‌الحساب قبلی همین صورت‌وضعیت
  deductedProvisionalAmount?: number; // مبلغ تعدیل علی‌الحساب کسر شده در تعدیل قطعی
  starredBaseIndexOverride?: number; // شاخص مبنای اختصاصی اقلام ستاره‌دار (مقدار پیش‌فرض کل سند)
  starredBasePeriodTitle?: string; // دوره شاخص مبنای اقلام ستاره‌دار
  recordedStatementNetAmount?: number; // مبلغ کارکرد خالص صورت‌وضعیت در زمان ثبت (جهت پایش همگام‌سازی)
  cbsFormulaParams?: {
    fixedCoeff?: number;
    engWeight?: number;
    procWeight?: number;
    constWeight?: number;
    excludeForeignPortion?: boolean;
    foreignCurrencyPortionPercent?: number;
  };
  financialSnapshot?: AdjustmentFinancialSnapshot; // اسنپ‌شات مالی تثبیت‌شده در زمان ثبت و تایید نهایی/قفل

  // Finance & Treasury payment tracking (Phase 2)
  netPayableAmount?: number;
  paymentRecords?: StatementPaymentRecord[];
  paidAmount?: number;
  paymentStatus?: StatementPaymentStatus;
  paymentDueDate?: string;
  lastPaymentDate?: string;

  // Workflow fields
  assigneeId?: string;
  workflowHistory: WorkflowEvent[];
  createdById: string;
  ownerOrgId: string;
  currentOrgId: string;
  isFinalFrozen?: boolean;
  frozenAt?: string;
  frozenBy?: string;
}

// --- Finance & Accounting Module Types (Phase 2) ---
export type FinanceBondType =
  | 'TENDER'            // ضمانت‌نامه شرکت در مناقصه
  | 'PERFORMANCE'       // ضمانت‌نامه انجام تعهدات (ماده ۳۴)
  | 'ADVANCE'           // ضمانت‌نامه پیش‌پرداخت (ماده ۳۶)
  | 'RETENTION_RELEASE'; // ضمانت‌نامه آزادسازی سپرده حسن انجام کار (ماده ۳۵)

export type FinanceBondStatus =
  | 'ACTIVE'
  | 'EXTENDED'
  | 'RELEASED'
  | 'EXPIRED';

export interface FinanceBankBond {
  id: string;
  projectId: string;
  bondType: FinanceBondType;
  bondNumber: string; // شماره ضمانت‌نامه بانکی
  issuingBank: string; // نام بانک و شعبه صادرکننده
  amount: number; // مبلغ ضمانت‌نامه (ریال)
  issueDate: string; // تاریخ صدور (شمسی YYYY/MM/DD)
  expiryDate: string; // تاریخ سررسید (شمسی YYYY/MM/DD)
  status: FinanceBondStatus;
  beneficiary?: string; // ذینفع (کارفرما)
  note?: string;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type FinanceTaxRecordKind =
  | 'SSO_INSURANCE'    // بیمه تامین اجتماعی (ماده ۳۸)
  | 'WITHHOLDING_TAX'  // مالیات تکلیفی پیمانکاری
  | 'VAT_RETURN';      // مالیات بر ارزش افزوده (فصلی/صورت‌وضعیت)

export type FinanceTaxRecordStatus =
  | 'PENDING'   // در انتظار واریز / اخذ مفاصا
  | 'PAID'      // واریز شده به سازمان مربوطه
  | 'CLEARED';  // مفاصاحساب نهایی صادر شد

export interface FinanceTaxClearanceRecord {
  id: string;
  projectId: string;
  kind: FinanceTaxRecordKind;
  statementId?: string; // شناسه صورت‌وضعیت مرتبط (اختیاری)
  statementNumber?: string;
  workshopRowCode?: string; // کد کارگاه / ردیف پیمان تامین اجتماعی
  periodTitle: string; // دوره (مثلاً صورت‌وضعیت شماره ۳ / فصل پاییز ۱۴۰۴)
  amount: number; // مبلغ واریزی یا تسویه‌شده (ریال)
  paymentDate: string; // تاریخ واریز یا صدور مفاصاحساب (شمسی)
  receiptNo?: string; // شماره فیش / شماره نامه مفاصاحساب ماده ۳۸
  status: FinanceTaxRecordStatus;
  note?: string;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

// --- Finance & Accounting Phase 3: Double-Entry Contracting Ledger & Job Costing ---
export type FinanceAccountCategory =
  | 'ASSET'       // دارایی‌ها
  | 'LIABILITY'   // بدهی‌ها
  | 'REVENUE'     // درآمد پیمان
  | 'COST'        // بهای تمام‌شده پیمان
  | 'EXPENSE';    // هزینه‌های مالی و عمومی

export interface FinanceChartAccount {
  code: string;
  name: string;
  category: FinanceAccountCategory;
  normalSide: 'DEBIT' | 'CREDIT';
  description?: string;
}

export interface FinanceJournalLine {
  id: string;
  accountCode: string;
  accountName: string;
  description?: string;
  debit: number;
  credit: number;
  costCenter?: string; // کد کارگاه / مرکز هزینه / WBS
}

export type FinanceJournalStatus = 'DRAFT' | 'POSTED';

export type FinanceJournalSourceType =
  | 'MANUAL'
  | 'STATEMENT_APPROVAL'
  | 'DISBURSEMENT'
  | 'EXPENSE'
  | 'TAX_REMITTANCE';

export interface FinanceJournalEntry {
  id: string;
  projectId: string;
  voucherNumber: string; // شماره سند حسابداری (مثلاً V-1404-001)
  date: string; // تاریخ سند (شمسی YYYY/MM/DD)
  description: string;
  status: FinanceJournalStatus;
  sourceType: FinanceJournalSourceType;
  sourceRefKey?: string; // کلید یکتا برای جلوگیری از سند تکراری روی یک صورت‌وضعیت/پرداخت/هزینه
  lines: FinanceJournalLine[];
  totalDebit: number;
  totalCredit: number;
  createdBy?: string;
  createdAt?: string;
  postedBy?: string;
  postedAt?: string;
  updatedAt?: string;
}

export type FinanceExpenseCategory =
  | 'LABOR'          // دستمزد و نیروی انسانی کارگاه
  | 'MATERIALS'      // مصالح، آهن‌آلات، بتن و تجهیزات
  | 'MACHINERY'      // اجاره، تعمیرات و سوخت ماشین‌آلات
  | 'SUBCONTRACTOR'  // پیمانکاران جزء و دستمزدی
  | 'SITE_OVERHEAD'  // سربار کارگاه و هزینه‌های جاری تنخواه
  | 'BOND_BANK_FEE'; // کارمزد بانک و تمدید ضمانت‌نامه

export type FinanceExpensePaymentSource =
  | 'PETTY_CASH'     // تنخواه کارگاه
  | 'COMPANY_BANK'   // حساب بانکی شرکت
  | 'CREDIT_PAYABLE'; // نسیه / حساب‌های پرداختنی

export type FinanceExpenseStatus = 'DRAFT' | 'APPROVED' | 'PAID';

export interface FinanceExpenseRecord {
  id: string;
  projectId: string;
  expenseDate: string; // تاریخ هزینه (شمسی YYYY/MM/DD)
  category: FinanceExpenseCategory;
  title: string; // شرح هزینه / بابت
  vendorName?: string; // طرف حساب / فروشنده / پیمانکار جزء
  invoiceNo?: string; // شماره فاکتور یا قبض
  costCenter?: string; // کد WBS / جبهه کاری / مرکز هزینه
  paymentSource: FinanceExpensePaymentSource;
  amount: number; // مبلغ کل (ریال)
  status: FinanceExpenseStatus;
  linkedJournalId?: string; // شناسه سند حسابداری صادرشده
  note?: string;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

// --- Execution Module Types (Daily Reports) ---
export interface DailyReportLabor {
  id: string;
  role: string; // e.g., Master Mason, Worker, Welder, Surveyor, Supervisor
  count: number;
  workHours: number;
  organization: string; // Contractor, Consultant, Subcontractor name
  location?: string; // جبهه کاری / زون
  dailyWageCost?: number; // هزینه دستمزد روزانه (مخصوص مدیریت پیمان)
  voucherRef?: string; // شماره لیست/سند مثبته (مخصوص مدیریت پیمان)
}

export interface DailyReportMachine {
  id: string;
  machineType: string; // e.g., Excavator, Loader, Tower Crane, Concrete Mixer
  count: number;
  activeHours: number;
  standbyHours: number;
  status: 'ACTIVE' | 'STANDBY' | 'BREAKDOWN' | 'REPAIR';
  location?: string; // جبهه کاری
  dailyRentalCost?: number; // هزینه اجاره/کارکرد روزانه (مخصوص مدیریت پیمان)
  voucherRef?: string; // شماره سند/فاکتور مثبته
}

export interface DailyReportMaterial {
  id: string;
  materialName: string; // e.g., Cement, Steel, Sand, Gravel
  receivedQty: number; // Received today
  consumedQty: number; // Consumed today
  unit: string;
  mivSerial?: string; // شماره حواله خروج MIV مرتبط
  mrsSerial?: string; // شماره قبض ورود MRS مرتبط
  location?: string; // محل مصرف در کارگاه
  directCost?: number; // مبلغ هزینه مستقیم (مخصوص مدیریت پیمان)
  invoiceRef?: string; // شماره فاکتور خرید
}

export interface DailyReportWorkItem {
  id: string;
  itemCode: string; // Can map to PriceList item, CBS Code, Lump-Sum Milestone, or Cost-Plus Center
  description: string;
  unit: string;
  quantity: number; // Done today
  location: string; // Specific station or floor or zone
  cbsNodeId?: string; // Mapped approved CBS / WBS structure node ID
  nodeProgressPercent?: number; // Node-level physical progress % (0-100%) executed today for this specific CBS/Milestone node
  weightPercent?: number; // Project-level weighted progress % executed today (= nodeProgressPercent * node.weightPercent / 100)
  priceListId?: string;
  permitNumber?: string; // شماره مجوز کار (Work Permit) مرتبط
  milestoneCondition?: string; // شرط تحقق مرحله (مخصوص سرجمع)
  milestoneStatus?: 'IN_PROGRESS' | 'ACHIEVED' | 'VERIFIED'; // وضعیت تحقق مایلستون (مخصوص سرجمع)
  costCategory?: 'MATERIAL' | 'LABOR_SUBCONTRACTOR' | 'MACHINERY' | 'OVERHEAD_PETTY_CASH'; // رده هزینه (مخصوص مدیریت پیمان)
  actualCost?: number; // مبلغ هزینه واقعی انجام‌شده امروز (مخصوص مدیریت پیمان)
  costPlusFeePercent?: number; // درصد حق‌الزحمه مدیریت پیمان
  invoiceRef?: string; // شماره فاکتور / سند مثبته هزینه (مخصوص مدیریت پیمان)
}

export interface DailyReportProblem {
  id: string;
  description: string;
  category: 'TECHNICAL' | 'MATERIAL' | 'MACHINERY' | 'WEATHER' | 'ADMINISTRATIVE' | 'HSE' | 'EMPLOYER_DELAY';
  impact: 'LOW' | 'MEDIUM' | 'HIGH';
  resolved: boolean;
  stoppageHours?: number; // ساعات توقف تحمیلی ناشی از این مانع (مبنای لایحه تاخیرات)
}

export interface DailyReportPhoto {
  id: string;
  caption: string;
  location?: string;
  category: 'PROGRESS' | 'QUALITY' | 'HSE' | 'OBSTACLE' | 'MATERIAL';
  dataUrl: string;
  takenDate?: string;
}

export interface DailyReport {
  id: string;
  projectId: string;
  reportNumber: string; // e.g., "1405-04-01" or unique running counter
  date: string; // Persian date string e.g., "1405/04/01"
  weather: string; // Clear, Rainy, Snowy, Dust, etc.
  minTemp?: number;
  maxTemp?: number;
  dayShift: 'DAY' | 'NIGHT' | 'BOTH';
  
  // Professional Operational & HSE Fields
  effectiveWorkHours?: number; // ساعات کارکرد مفید کارگاه در این روز
  stoppageHours?: number; // ساعات توقف کارگاه (جوی / قهری / کارفرمایی)
  stoppageReason?: string; // علت توقف کارگاه (جهت استناد در لایحه تاخیرات)
  hseStatus?: 'SAFE' | 'NEAR_MISS' | 'MINOR_INCIDENT' | 'MAJOR_INCIDENT'; // وضعیت ایمنی روز
  toolboxTalkCount?: number; // تعداد نفرات شرکت‌کننده در جلسه ایمنی صبحگاهی (TBT)
  visitorsLog?: string; // بازدیدکنندگان رسمی و دستورات کارگاهی (کارفرما / مشاور)
  linkedPermitIds?: string[]; // مجوزهای کار فعال در این روز
  
  // Sections
  labor: DailyReportLabor[];
  machinery: DailyReportMachine[];
  materials: DailyReportMaterial[];
  workItems: DailyReportWorkItem[];
  problems: DailyReportProblem[];
  photos?: DailyReportPhoto[];
  
  // General details
  preparedBy: string; // User Name who created this
  description?: string; // Comments

  // Workflow / Signatures
  status: WorkflowStatus;
  assigneeId?: string;
  isFinalFrozen?: boolean;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
}

// --- Planning & Control Module Types ---
export interface PlanningActivity {
  id: string;
  projectId: string;
  code: string;
  title: string;
  cbsNodeId?: string;
  weightPercent: number; // درصد وزنی فیزیکی
  financialWeightPercent?: number; // درصد وزنی مالی / ریالی
  discipline?: string;
  disciplineTitle?: string;
  mappedBoqCodes?: string[]; // کدهای برآورد مرتبط
  baselineStartDate: string;
  baselineEndDate: string;
  actualStartDate?: string;
  actualEndDate?: string;
  durationDays: number;
  plannedProgress: number; // 0-100
  actualProgress: number; // 0-100
  isCriticalPath?: boolean;
  earlyStartDate?: string;
  earlyFinishDate?: string;
  lateStartDate?: string;
  lateFinishDate?: string;
  totalFloatDays?: number;
  freeFloatDays?: number;
  isSummaryTask?: boolean;
  parentCode?: string;
  level?: number;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'DELAYED';
  predecessorCodes?: string;
  unit?: string;
  totalQuantity?: number;
  unitPrice?: number;
  allocatedAmount?: number;
  // Replan history fields
  originalBaselineStartDate?: string;
  originalBaselineEndDate?: string;
  originalDurationDays?: number;
  revisedStartDate?: string;
  revisedEndDate?: string;
  replanRevisionCount?: number;
  actualProgressAtReplan?: number;
  replanDate?: string;
  claimedProgress?: number;
  executedQuantity?: number;
  activityType?: 'NORMAL' | 'MILESTONE';
  constraintType?: 'ASAP' | 'SNET' | 'FNLT' | 'MSO' | 'MFO';
  constraintDate?: string;
  manHours?: number;
}

export interface ReplanActivityEntry {
  activityId: string;
  code: string;
  title: string;
  originalStartDate: string;
  originalEndDate: string;
  originalDuration: number;
  actualProgressAtReplan: number;
  remainingProgress: number;
  revisedStartDate: string;
  revisedEndDate: string;
  revisedDuration: number;
  extensionDays: number;
  weightPercent: number;
}

export interface ReplanRecord {
  id: string;
  projectId: string;
  revisionNumber: number;
  replanDate: string; // تاریخ روز ثبت بازبرنامه‌ریزی
  contractEndDateOriginal: string; // تاریخ پایان قرارداد اولیه
  newProjectedEndDate: string; // تاریخ جدید اتمام پروژه
  totalExtensionDays: number; // کل روزهای تمدید زمان نسبت به پایان قبلی
  approvedNoticeNumber?: string; // شماره ابلاغیه تمدید یا مصوبه
  reason: string; // علت بازبرنامه‌ریزی
  recordedBy: string;
  recordedByRole?: string;
  affectedActivitiesCount: number;
  activityEntries: ReplanActivityEntry[];
  createdAt: string;
}

// --- Project Control & EVM Schema Models ---
export interface BaselineActivity {
  id: string;
  code: string;
  title: string;
  cbsNodeId?: string;
  weightPercent: number; // درصد وزنی بر اساس هزینه یا حجم کار
  plannedStartDate: string;
  plannedEndDate: string;
  durationDays: number;
  bac: number; // Budget at Completion for this activity
  unit?: string;
  totalQuantity?: number;
  unitPrice?: number;
  isCriticalPath?: boolean;
}

export interface ProjectBaseline {
  id: string;
  projectId: string;
  version: string; // e.g. "BL-01", "BL-02"
  title: string;
  approvalDate: string;
  approvedBy?: string;
  description?: string;
  totalBAC: number; // مجموع بودجه مصوب کل پروژه
  status: 'ACTIVE' | 'SUPERSEDED' | 'DRAFT';
  isLocked: boolean;
  activities: BaselineActivity[];
  createdAt: string;
  createdById?: string;
}

export interface ActivityProgressEntry {
  activityId: string;
  activityCode: string;
  activityTitle: string;
  weightPercent: number;
  previousProgress: number; // 0-100%
  currentProgress: number; // 0-100%
  progressDelta: number; // current - previous
  executedQuantity?: number;
  notes?: string;
}

export interface ProgressTrackingRecord {
  id: string;
  projectId: string;
  recordNumber: string;
  date: string; // تاریخ ثبت پیشرفت (مثلا 1405/04/31)
  recordedBy: string;
  recordedByRole: string;
  reportingPeriod: 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';
  totalWeightedPlannedProgress: number; // درصد پیشرفت برنامه‌ای تجمیعی
  totalWeightedActualProgress: number; // درصد پیشرفت واقعی تجمیعی
  activityEntries: ActivityProgressEntry[];
  siteObservations?: string;
  status: 'SUBMITTED' | 'APPROVED' | 'DRAFT';
  createdAt: string;

  // Workflow fields
  workflowStatus?: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
  isFinalFrozen?: boolean;
}

export interface ActivityPlanEntry {
  activityId: string;
  activityCode: string;
  activityTitle: string;
  weightPercent: number;
  previousPlannedProgress: number; // 0-100%
  currentPlannedProgress: number; // 0-100%
  plannedDelta: number;
  actualProgressAtPeriod?: number; // 0-100%
  variancePercent?: number; // actual - planned
  notes?: string;
}

export interface PeriodicPlanRecord {
  id: string;
  projectId: string;
  planNumber: string;
  title: string;
  date: string; // تاریخ مبنای برنامه
  periodType: 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';
  recordedBy: string;
  recordedByRole: string;
  totalWeightedPlannedProgress: number; // درصد برنامه‌ای کل وزن‌دار
  totalWeightedActualProgress?: number; // درصد واقعی ثبت شده در همین دوره
  overallVariance?: number; // انحراف کل (واقعی - برنامه‌ای)
  activityEntries: ActivityPlanEntry[];
  revisionReason?: string;
  status: 'APPROVED' | 'SUBMITTED' | 'DRAFT';
  createdAt: string;

  // Workflow fields
  workflowStatus?: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
  isFinalFrozen?: boolean;
}

export interface PeriodicComparisonItem {
  id: string;
  date: string;
  periodType: 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';
  periodLabel: string;
  planTitle: string;
  plannedPercent: number;
  actualPercent: number;
  variance: number; // actual - planned
  spi: number; // actual / planned
  status: 'AHEAD' | 'ON_TRACK' | 'SLIGHT_DELAY' | 'CRITICAL_DELAY';
  planRecord?: PeriodicPlanRecord;
  trackingRecord?: ProgressTrackingRecord;
}

export interface EvmPeriodCalculation {
  id: string;
  projectId: string;
  periodDate: string; // e.g. "1405/04/30"
  periodName: string; // e.g. "تیر ۱۴۰۵"
  bac: number; // Budget at Completion (بودجه کل)
  pv: number; // Planned Value (ارزش برنامه‌ریزی شده در این دوره)
  ev: number; // Earned Value (ارزش حاصله/کسب شده در این دوره)
  ac: number; // Actual Cost (هزینه واقعی از صورت وضعیت‌های تایید شده در این دوره)
  cumulativePv: number; // ارزش برنامه‌ای انباشته تا این دوره
  cumulativeEv: number; // ارزش حاصله انباشته تا این دوره
  cumulativeAc: number; // هزینه واقعی انباشته تا این دوره
  plannedProgressPercent: number; // درصد برنامه‌ای تجمیعی (0-100)
  actualProgressPercent: number; // درصد واقعی تجمیعی (0-100)
  financialProgressPercent: number; // درصد مالی واقعی تجمیعی (AC / BAC)
  spi: number; // Schedule Performance Index (EV / PV)
  cpi: number; // Cost Performance Index (EV / AC)
  sv: number; // Schedule Variance (EV - PV)
  cv: number; // Cost Variance (EV - AC)
  eac: number; // Estimate at Completion (BAC / CPI)
  vac: number; // Variance at Completion (BAC - EAC)
  tcpi: number; // To-Complete Performance Index ((BAC - EV) / (BAC - AC))
  approvedStatementIds?: string[]; // IDs of approved statements contributing to AC
  calculatedAt: string;
}

export interface SCurveDataPoint {
  date: string;
  periodLabel: string;
  plannedPercent: number; // PV (%)
  actualPercent: number; // EV (%)
  actualCostPercent?: number; // AC (%)
  pvAmount: number; // PV (Toman)
  evAmount: number; // EV (Toman)
  acAmount?: number; // AC (Toman)
  spi?: number;
  cpi?: number;
  sv?: number;
  cv?: number;
  isMilestone?: boolean;
  milestoneTitle?: string;
}

export interface PlanningProgressReport {
  id: string;
  projectId: string;
  reportNumber: string;
  reportTitle: string;
  reportType?: 'PERIODIC_PROGRESS' | 'REBASELINE';
  periodStartDate: string;
  periodEndDate: string;
  plannedPhysicalProgress: number;
  actualPhysicalProgress: number;
  plannedFinancialProgress: number;
  actualFinancialProgress: number;
  ev: number; // Earned Value
  pv: number; // Planned Value
  ac: number; // Actual Cost
  cpi: number; // Cost Performance Index
  spi: number; // Schedule Performance Index
  description?: string;
  delaysSummary?: string;
  correctiveActions?: string;
  proposedActivities?: PlanningActivity[]; // For re-baselining proposals
  versionTag?: string;

  // Workflow / Organizational approvals
  status: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
  isFinalFrozen?: boolean;
}

export type DelayClaimCategory = 
  | 'TECHNICAL'            // فنی، اجرایی و کارگاهی
  | 'CONTRACTUAL'          // قراردادی، حقوقی و ابلاغی
  | 'FINANCIAL'            // مالی، تاخیر در پرداخت مطالبات و پیش‌پرداخت (بخشنامه ۵۰۹۰)
  | 'ENGINEERING_DESIGN'   // طراحی، مهندسی و تاخیر در ابلاغ نقشه‌ها/دتایل‌ها
  | 'EMPLOYER_OBSTACLES'   // معارضین، موانع اجرایی و تاخیرات کارفرما/مشاور
  | 'WEATHER_FORCE_MAJEURE'// شرایط نامساعد جوی و حوادث قهریه
  | 'PERMITS_LAND';        // مجوزها، واگذاری زمین و انشعابات

export interface DelayClaimItem {
  id: string;
  claimId?: string;
  title: string;
  category: DelayClaimCategory;
  startDate: string; // YYYY/MM/DD
  endDate: string;   // YYYY/MM/DD
  grossDays: number; // روزهای ناخالص
  overlapDaysWithPrior?: number;
  claimedDays: number; // روزهای ادعا شده
  approvedDays?: number; // روزهای تایید شده توسط مشاور/کارفرما
  unjustifiedDays?: number;
  status?: 'JUSTIFIED' | 'UNJUSTIFIED' | 'PARTIALLY_JUSTIFIED';
  isJustified?: boolean; // آیا مجاز است (Excusable)
  isCompensable?: boolean; // آیا مشمول خسارت مالی/تسریع است
  impactType: 'CRITICAL_PATH' | 'NON_CRITICAL' | 'PARTIAL';
  sourceType?: 'MANUAL' | 'DAILY_REPORT' | 'CORRESPONDENCE' | 'FINANCIAL_5090' | 'METEOROLOGY';
  sourceRefId?: string; // Daily report ID, Letter ID, etc.
  sourceDailyReportDate?: string;
  activityCode?: string;
  activityTitle?: string;
  contractClauseRef: string; // استناد به ماده ۳۰ شرایط عمومی پیمان / بخشنامه ۵۰۹۰ / ماده ۴۳ و ...
  rootCause: string; // شرح علت و منشأ تاخیر
  impactDescription?: string; // تحلیل اثرات بر مسیر بحرانی و سایر فعالیت‌ها
  contractorActions?: string; // مکاتبات و اقدامات پیشگیرانه پیمانکار
  description?: string;
  attachedDocumentRefs?: string[];
  attachments?: { id: string; name: string; type?: string; size?: string; date?: string }[];
}

export interface DelayClaim {
  id: string;
  projectId: string;
  claimNumber: string; // e.g. EOT-1404-01
  title: string;
  periodTitle: string; // e.g. لایحه تاخیرات دوره اول (شروع پروژه تا پایان نیمسال اول ۱۴۰۴)
  claimDate: string;
  preparedBy?: string;
  contractorName?: string;
  employerName?: string;
  consultantName?: string;
  targetPeriodStart: string;
  targetPeriodEnd: string;
  contractSummary?: {
    contractNumber?: string;
    contractTitle?: string;
    contractDate?: string;
    siteHandoverDate?: string;
    initialDurationDays?: number;
    initialEndDate?: string;
    currentEndDate?: string;
    approvedEndDate?: string;
    previousExtensionDays?: number;
    initialContractAmount?: number;
    contractAmount?: number;
    latestContractAmount?: number;
  };
  items: DelayClaimItem[];
  totalGrossDays: number; // مجموع ناخالص روزهای تاخیر
  totalOverlapDays: number; // مجموع روزهای همپوشانی بازه‌ها
  totalNetJustifiedDays: number; // خالص روزهای مجاز قابل تمدید
  totalUnjustifiedDays: number; // روزهای غیرمجاز (در صورت وجود)
  requestedNewEndDate: string; // تاریخ پایان تمدید شده پیشنهادی
  introduction: string; // مقدمه و مشخصات عمومی لایحه
  technicalSummary?: string; // خلاصه ادعاهای فنی و اجرایی
  contractualSummary?: string; // خلاصه ادعاهای قراردادی و مهندسی
  financial5090Summary?: string; // خلاصه تاخیرات پرداخت و بخشنامه ۵۰۹۰
  methodology?: string;
  conclusion: string; // جمع‌بندی و درخواست صدور الحاقیه تمدید مدت پیمان
  status: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
  isFinalFrozen?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PlanningDelayLog {
  id: string;
  projectId: string;
  activityCode: string;
  activityTitle: string;
  delayDays: number;
  category: 'WEATHER' | 'MATERIALS' | 'FINANCIAL' | 'TECHNICAL' | 'EMPLOYER_DELAY' | 'CONTRACTOR_DELAY';
  rootCause: string;
  impactAnalysis: string;
  correctiveAction: string;
  date: string;
}

export type LossClaimCategory =
  | 'SITE_OVERHEAD'          // هزینه‌های بالاسری عمومی و اختصاصی کارگاه در ایام تاخیر مجاز
  | 'IDLE_EQUIPMENT_LABOR'   // خسارت بخواب ماشین‌آلات و نیروی انسانی معطل (بخشنامه ۵۴/۸۴۲)
  | 'FINANCIAL_INTEREST_5090' // تاخیر در پرداخت صورت‌وضعیت‌ها و پیش‌پرداخت‌ها (بخشنامه ۵۰۹۰)
  | 'INFLATION_PRICE_DIFF'   // مابه‌التفاوت نرخ تورم، مصالح و عدم پوشش کامل تعدیل
  | 'SUSPENSION_TERMINATION' // خسارات تعلیق پیمان (ماده ۴۹) یا خاتمه پیمان
  | 'OTHER_DAMAGES';         // سایر خسارات مستند مالی

export interface LossClaimItem {
  id: string;
  claimId?: string;
  title: string;
  category: LossClaimCategory;
  startDate?: string;
  endDate?: string;
  daysCount?: number;
  unit: string;
  quantity: number;
  unitRate: number;
  totalClaimedAmount: number;
  consultantApprovedAmount?: number;
  employerApprovedAmount?: number;
  contractClauseRef: string;
  rootCause: string;
  calculationBasis: string;
  sourceType?: 'MANUAL' | 'DAILY_REPORT' | 'STATEMENT' | 'ADJUSTMENT' | 'DELAY_CLAIM';
  sourceRefId?: string;
  description?: string;
  attachedDocumentRefs?: string[];
}

export interface LossClaim {
  id: string;
  projectId: string;
  claimNumber: string;
  title: string;
  periodTitle: string;
  claimDate: string;
  preparedBy?: string;
  contractorName?: string;
  employerName?: string;
  consultantName?: string;
  targetPeriodStart: string;
  targetPeriodEnd: string;
  contractSummary?: {
    contractNumber?: string;
    contractTitle?: string;
    initialContractAmount?: number;
    latestContractAmount?: number;
    approvedDelayDays?: number;
    dailyOverheadRate?: number;
  };
  items: LossClaimItem[];
  totalClaimedAmount: number;
  totalConsultantApprovedAmount?: number;
  totalEmployerApprovedAmount?: number;
  introduction: string;
  legalBasisSummary?: string;
  calculationMethodology?: string;
  conclusion: string;
  status: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  workflowHistory?: WorkflowEvent[];
  createdById?: string;
  ownerOrgId?: string;
  currentOrgId?: string;
  isFinalFrozen?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface BudgetNode {
  id: string;
  code: string;
  itemCode?: string;
  title: string;
  level: number;
  parentId?: string;
  baselineAmount: number;
  currentAmount: number;
  forecastAmount: number;
  approvedAmount: number;
  contractedAmount?: number;
  actualAmount?: number;
  currency: string;
  status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
}

export interface BudgetRevision {
  id: string;
  projectId: string;
  version: string;
  title: string;
  description: string;
  date: string;
  author: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  totalIncrease: number;
  totalDecrease: number;
  netChange: number;
  items: any[];
  workflowHistory: any[];
}

export interface WorkExperience {
  id: string;
  jobTitle: string; // عنوان شغل / سمت
  companyName: string; // نام شرکت / سازمان / کارفرما / پروژه
  startDate?: string; // تاریخ شروع
  endDate?: string; // تاریخ پایان یا «در حال اشتغال»
  description?: string; // شرح وظایف، تجارب و دستاوردها
}

export interface PersonnelSkill {
  id: string;
  title: string; // عنوان مهارت / تخصص / نرم‌افزار
  level: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'EXPERT'; // سطح تسلط: مقدماتی، متوسط، پیشرفته، متخصص
  description?: string; // سابقه کار یا توضیحات تکمیلی
}

export type PersonnelContractType =
  | 'PERMANENT'
  | 'FIXED_TERM'
  | 'PROJECT_BASED'
  | 'CONSULTING'
  | 'DAILY_WAGE';

export interface PersonnelCertificate {
  id: string;
  title: string; // عنوان گواهینامه / دوره (مثلاً گواهینامه ایمنی کار در ارتفاع)
  category: 'HSE' | 'TECHNICAL' | 'MANAGEMENT' | 'INSURANCE' | 'OTHER';
  issuer?: string; // مرجع صادرکننده
  certificateNumber?: string;
  issueDate?: string; // تاریخ صدور شمسی
  expiryDate?: string; // تاریخ انقضا شمسی
  notes?: string;
}

export interface PersonnelAttachment {
  id: string;
  title: string; // عنوان مدرک (مثلاً تصویر کارت ملی)
  category: 'ID_CARD' | 'BIRTH_CERT' | 'EDUCATION' | 'CONTRACT' | 'INSURANCE' | 'HSE_CERT' | 'OTHER';
  fileName: string;
  fileType: string;
  fileSize?: number;
  dataUrl: string;
  uploadDate: string;
}

export interface PersonnelPositionHistory {
  id: string;
  date: string;
  changeType: 'HIRE' | 'PROMOTION' | 'TRANSFER' | 'STATUS_CHANGE' | 'CONTRACT_RENEWAL';
  fromJobLevel?: string;
  toJobLevel?: string;
  fromDepartment?: string;
  toDepartment?: string;
  fromProjectNames?: string;
  toProjectNames?: string;
  note?: string;
  actorName?: string;
}

export interface Personnel {
  id: string;
  personnelCode: string;
  nationalCode?: string;
  firstName: string;
  lastName: string;
  fullName: string;
  fatherName?: string; // نام پدر
  birthCertificateNumber?: string; // شماره شناسنامه
  maritalStatus?: 'SINGLE' | 'MARRIED'; // وضعیت تاهل: مجرد / متاهل
  militaryStatus?: 'COMPLETED' | 'PERMANENT_EXEMPTION' | 'EDUCATIONAL_EXEMPTION' | 'MEDICAL_EXEMPTION' | 'SUBJECT' | 'EXEMPT_FEMALE'; // وضعیت نظام وظیفه
  educationDegree?: 'BELOW_DIPLOMA' | 'DIPLOMA' | 'ASSOCIATE' | 'BACHELOR' | 'MASTER' | 'DOCTORATE'; // مدرک تحصیلی
  fieldOfStudy?: string; // رشته تحصیلی
  university?: string; // دانشگاه / موسسه آموزشی
  graduationDate?: string; // تاریخ فارغ‌التحصیلی
  workExperiences?: WorkExperience[]; // سوابق کاری
  skills?: PersonnelSkill[]; // مهارت‌ها و تخصص‌ها
  contractType?: PersonnelContractType; // نوع قرارداد
  contractNumber?: string; // شماره قرارداد
  contractStartDate?: string; // تاریخ شروع قرارداد
  contractEndDate?: string; // تاریخ پایان قرارداد
  insuranceType?: 'TAMIN' | 'OTHER' | 'NONE'; // نوع بیمه
  insuranceNumber?: string; // شماره بیمه
  certificates?: PersonnelCertificate[]; // گواهینامه‌های تخصصی و ایمنی HSE
  attachments?: PersonnelAttachment[]; // مدارک و ضمائم پرونده پرسنلی
  positionHistory?: PersonnelPositionHistory[]; // تاریخچه انتساب، ترفیع و تغییرات قرارداد
  photo?: string; // عکس پرسنلی کاربر (Base64 data URL)
  signature?: string; // تصویر / وکتور امضای الکترونیکی (Base64 data URL)
  signatureDate?: string; // تاریخ ثبت یا ویرایش امضای الکترونیکی
  orgId: string;
  projectId?: string;
  projectIds?: string[];
  jobLevel: string;
  jobTitle?: string;
  department?: string;
  mobile?: string;
  email?: string;
  gender?: 'male' | 'female';
  employmentStatus: 'ACTIVE' | 'ON_LEAVE' | 'TERMINATED';
  hireDate?: string;
  notes?: string;
  userId?: string;
  createdAt?: string;
  updatedAt?: number;
}

// --- Official Correspondence & Technical/Administrative Letters ---
export type LetterScope = 'INTERNAL' | 'EXTERNAL';
export type LetterType = 'TECHNICAL' | 'ADMINISTRATIVE' | 'FINANCIAL' | 'WORK_PERMIT_REQUEST' | 'CONTRACTUAL' | 'SAFETY' | 'OTHER';
export type LetterPriority = 'NORMAL' | 'URGENT' | 'VERY_URGENT' | 'INSTANT';
export type LetterConfidentiality = 'NORMAL' | 'CONFIDENTIAL' | 'HIGHLY_CONFIDENTIAL';

export interface LetterAttachment {
  id: string;
  name: string;
  size: string;
  type: string;
  dataUrl?: string;
  uploadDate: string;
}

export interface LetterTranscript {
  id: string;
  userId?: string; // شناسه کاربر گیرنده رونوشت در سامانه
  orgId?: string; // شناسه سازمان گیرنده رونوشت در سامانه
  recipientName: string; // نام یا سمت گیرنده رونوشت
  orgName?: string; // نام سازمان / شرکت
  roleOrJobTitle?: string; // سمت یا واحد
  note?: string; // یادداشت رونوشت (جهت استحضار، جهت اقدام، ...)
}

export interface LetterMarginalia {
  id: string;
  userId: string;
  userName: string;
  userJobTitle?: string;
  orgName?: string;
  targetUserId?: string; // شناسه کاربر گیرنده / مخاطب هامش
  targetUserName?: string; // نام کاربر گیرنده / مخاطب هامش
  targetUserJobTitle?: string; // سمت کاربر گیرنده
  targetOrgName?: string; // سازمان کاربر گیرنده
  note: string; // متن هامش
  date: string; // تاریخ شمسی هامش
}

export interface OfficialLetter {
  id: string;
  projectId: string;
  letterNumber: string; // شماره نامه
  indicatorNumber?: string; // شماره ثبت اندیکاتور (صادره / داخلی)
  incomingIndicatorNumber?: string; // شماره ثبت اندیکاتور وارده در دبیرخانه مقصد
  incomingRegistrationDate?: string; // تاریخ ثبت وارده در دبیرخانه مقصد
  registeredAt?: number; // زمان ثبت رسمی در دبیرخانه (Timestamp)
  date: string; // تاریخ شمسی نامه
  subject: string; // موضوع نامه
  scope: LetterScope; // 'INTERNAL' | 'EXTERNAL' (درون‌سازمانی / برون‌سازمانی)
  letterType: LetterType; // نوع نامه (فنی، اداری، مالی و ...)
  priority: LetterPriority; // اولویت
  confidentiality: LetterConfidentiality; // محرمانگی
  
  // Recipient info
  receiverTitle: string; // مخاطب / گیرنده اصلی نامه (ترکیب سمت و نام)
  receiverNameTitle?: string; // عنوان / نام مخاطب (مانند: جناب آقای مهندس احمدی)
  receiverJobTitle?: string; // سمت گیرنده (مانند: سرپرست محترم کارگاه)
  receiverOrgId?: string;
  receiverOrgName?: string;
  receiverUserId?: string;
  receiverUserName?: string;
  attentionTo?: string; // عطف به / پیرو شماره نامه قبلی
  
  // Content & Typography
  content: string; // محتوای نامه (شامل متن، جدول و پاراگراف‌ها)
  fontFamily: string; // فونت قلم نامه
  fontSize: string; // اندازه فونت
  
  // Sender info
  senderOrgId: string;
  senderOrgName: string;
  senderUserFullName: string;
  senderUserJobTitle?: string;
  
  // Attachments and Transcripts
  hasAttachment: boolean;
  attachments?: LetterAttachment[];
  transcripts?: LetterTranscript[];
  
  // Standard Workflow fields
  status: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  workflowHistory: WorkflowEvent[];
  createdById: string;
  ownerOrgId: string;
  currentOrgId: string;
  isFinalFrozen?: boolean;
  marginalia?: LetterMarginalia[];

  // Cross-Module & Nashrieh 4311 Contractual Governance Fields
  wbsCode?: string;               // کد فعالیت WBS مرتبط
  wbsTitle?: string;              // عنوان فعالیت WBS
  linkedModule?: string;          // ماژول مرتبط (دفتر فنی، QC، HSE، DCC، برنامه‌ریزی، قراردادها)
  linkedDocNumber?: string;       // شماره سند مرتبط (RFI، NCR، صورت‌وضعیت، ترانسمیتال، پرمیت و ...)
  contractClause?: string;        // ماده قانونی شرایط عمومی پیمان (نشریه ۴۳۱۱ - مواد ۲۰، ۲۱، ۲۸، ۲۹، ۳۰، ۳۷، ۳۹)
  requiresReply?: boolean;        // آیا نامه نیازمند پاسخ رسمی است؟
  replyDeadlineDays?: number;     // مهلت قانونی پاسخگویی (روز - مثلاً ۱۴ روز ماده ۲۰ یا ۱۰ روز ماده ۳۷)
  parentLetterId?: string;        // شناسه نامه مرجع (در صورت پاسخ/پیرو)
  isAnswered?: boolean;           // آیا به این نامه پاسخ رسمی داده شده است؟
  repliedByLetterNumber?: string; // شماره نامه پاسخ‌دهنده
}



