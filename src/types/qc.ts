import { WorkflowStatus, WorkflowEvent } from '../../types';

export type QCInspectionStatus = 'APPROVED' | 'CONDITIONAL' | 'REJECTED' | 'PENDING' | 'PASSED' | 'FAILED' | 'IN_PROGRESS' | WorkflowStatus;
export type QCDiscipline = string;
export type NCRSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type NCRStatus = 'OPEN' | 'CORRECTIVE_ACTION' | 'VERIFICATION' | 'CLOSED' | WorkflowStatus;
export type LabTestType = 'CONCRETE_CUBE' | 'SOIL_PROCTOR' | 'STEEL_TENSILE' | 'WELD_NDT' | 'AGGREGATE' | 'CONCRETE_COMPRESSIVE' | 'ASPHALT_MARSHALL' | 'CONCRETE_SLUMP' | string;
export type ITPPointType = 'HOLD' | 'WITNESS' | 'REVIEW' | 'SURVEILLANCE';
export type NCRDisposition = 'PENDING' | 'REPAIR' | 'REWORK' | 'USE_AS_IS_DEDUCTION' | 'RETURN_TO_VENDOR';

export interface QCChecklistItem {
  id: string;
  title: string;
  isMandatory: boolean;
  status: 'PASSED' | 'FAILED' | 'NOT_APPLICABLE' | 'PENDING' | 'CONDITIONAL' | 'APPROVED' | 'REJECTED';
  remarks?: string;
}

export interface QCInspection {
  id: string;
  rfiNumber: string;
  projectId: string;
  title: string;
  discipline: QCDiscipline;
  location: string;
  contractor: string;
  inspector: string;
  requestDate: string;
  inspectionDate: string;
  status: QCInspectionStatus;
  workflowStatus?: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  createdById?: string;
  currentOrgId?: string;
  ownerOrgId?: string;
  isFinalFrozen?: boolean;
  workflowHistory?: WorkflowEvent[];
  checklists: QCChecklistItem[];
  description?: string;
  correctiveNotes?: string;
  inspectorComments?: string;
  createdAt: string;
  updatedAt?: number;

  // Engineering & ITP Fields
  itpPointType?: ITPPointType; // H: Hold Point, W: Witness Point, R: Review, S: Surveillance
  drawingNumber?: string; // شماره نقشه اجرایی / شاپ‌دراوینگ مرجع
  drawingRevision?: string; // ورژن نقشه (Rev)
  inspectedQuantity?: number; // مقدار / حجم کار بازرسی‌شده
  inspectedUnit?: string; // واحد سنجش (مترمکعب، مترمربع، تن...)

  // Cross-Module & 4-Contract-Type Links
  wbsCode?: string; // کد بسته کاری WBS/CBS یا مایلستون سرجمع یا مرکز هزینه مدیریت پیمان
  wbsTitle?: string;
  boqItemCode?: string; // ردیف فهرست‌بها
  boqItemDescription?: string;
  linkedPermitNumber?: string; // شماره مجوز کار (Work Permit) مرتبط
  linkedMinuteNumber?: string; // شماره صورتجلسه کارکرد مرتبط
  linkedMrsSerial?: string; // شماره قبض ورود مصالح (MRS) مرتبط
  milestoneCondition?: string; // شرط تحقق مایلستون (مخصوص سرجمع)
  deductionPercent?: number; // درصد کسر بها پیشنهادی در صورت تایید مشروط
}

export interface NonConformanceReport {
  id: string;
  ncrNumber: string;
  projectId: string;
  title: string;
  location: string;
  discipline: QCDiscipline;
  severity: NCRSeverity;
  issueDate: string;
  deadlineDate: string;
  issuedBy: string;
  responsibleParty: string;
  description: string;
  rootCause?: string;
  correctiveAction?: string;
  correctiveActionContractor?: string;
  correctiveActionConsultant?: string;
  correctiveActionEmployer?: string;
  preventiveAction?: string;
  status: NCRStatus;
  workflowStatus?: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  createdById?: string;
  currentOrgId?: string;
  ownerOrgId?: string;
  isFinalFrozen?: boolean;
  workflowHistory?: WorkflowEvent[];
  closedDate?: string;
  updatedAt?: number;

  // Technical Disposition & Contractual Impact
  disposition?: NCRDisposition; // حکم فنی: تعمیر، تخریب و اجرای مجدد، پذیرش با کسر بها، مرجوع به تامین‌کننده
  sourceRfiNumber?: string; // شماره RFI منشأ
  sourceLabTestNumber?: string; // شماره شیت آزمایش منشأ
  linkedMrsSerial?: string; // شماره قبض انبار MRS منشأ
  wbsCode?: string; // بسته کاری / مایلستون / مرکز هزینه آسیب‌دیده
  wbsTitle?: string;
  boqItemCode?: string; // ردیف فهرست‌بها مرتبط
  financialImpactAmount?: number; // برآورد ریالی خسارت / کسر بها / هزینه دوباره‌کاری
  deductionPercent?: number; // درصد کسر بها روی ردیف یا بسته کاری
  isReimbursableInCostPlus?: boolean; // در مدیریت پیمان: آیا هزینه دوباره‌کاری قابل پرداخت است یا غیرقابل استرداد (به حساب پیمانکار)؟
  blocksMilestonePayment?: boolean; // آیا تا زمان بسته شدن، مانع پرداخت مایلستون/صورت‌وضعیت است؟
  stoppageHours?: number; // ساعات توقف جبهه کاری ناشی از این عدم انطباق
}

export interface QCLabTest {
  id: string;
  testNumber: string;
  projectId: string;
  testType: LabTestType;
  sampleLocation: string;
  samplingDate: string;
  testDate: string;
  designSpecification: string;
  resultValue: string;
  isCompliant: boolean;
  complianceStatus?: 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING';
  consultantComplianceStatus?: 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING';
  employerComplianceStatus?: 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING';
  labName: string;
  approvedBy: string;
  notes?: string;
  workflowStatus?: WorkflowStatus;
  assigneeId?: string;
  assigneeName?: string;
  createdById?: string;
  currentOrgId?: string;
  ownerOrgId?: string;
  isFinalFrozen?: boolean;
  workflowHistory?: WorkflowEvent[];
  updatedAt?: number;

  // Specialized Lab & Supply Chain Fields
  specimenAgeDays?: number; // سن نمونه (مثلاً ۷، ۱۴، ۲۸، ۹۰ روزه)
  batchOrLotNumber?: string; // شماره بچینگ / تراک میکسر / شماره ذوب یا پارت محموله
  slumpOrTemp?: string; // اسلامپ و دمای بتن / رطوبت بهینه خاک
  linkedRfiNumber?: string; // شماره RFI مرتبط
  linkedMrsSerial?: string; // شماره قبض ورود مصالح (MRS) مرتبط
  linkedMrsItemId?: string; // شناسه قلم مشخص داخل محموله MRS جهت همگام‌سازی دقیق
  linkedMrsItemName?: string; // عنوان قلم مشخص داخل محموله MRS
  wbsCode?: string; // کد بسته کاری / مایلستون مرتبط
  boqItemCode?: string; // ردیف فهرست‌بها مرتبط
  labCostAmount?: number; // هزینه آزمایشگاه (ریال) - جهت ردیابی در مدیریت پیمان
}

export interface StandardQCChecklist {
  id: string;
  discipline: QCDiscipline;
  title: string;
  category: string;
  items: string[];
  itpPointType?: ITPPointType;
  referenceStandard?: string; // مثال: نشریه ۵۵، مبحث ۹ مقررات ملی، آیین‌نامه آبا
}

