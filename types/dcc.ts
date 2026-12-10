import { WorkflowStatus, WorkflowEvent } from '../types';

export type DccModule = 
  | 'ALL'
  | 'TECHNICAL_OFFICE'    // دفتر فنی (شامل نقشه‌های مهندسی و ازبیلت)
  | 'QUALITY_CONTROL'     // کنترل کیفیت
  | 'PLANNING'            // کنترل و برنامه‌ریزی
  | 'HSE'                 // ایمنی و بهداشت (HSE)
  | 'EXECUTION'           // اجرا و کارگاه
  | 'COMMUNICATIONS'      // مکاتبات فنی و اداری
  | 'CONTRACTS'           // مدیریت قراردادها و پیمان
  | 'CUSTOM_ARCHIVE';     // اسناد و مدارک بایگانی مهندسی DCC

export type DccDocumentType =
  | 'MINUTE'                // صورتمجلس کارگاهی
  | 'STATEMENT'             // صورت‌وضعیت
  | 'VARIATION_ORDER'       // دستور کار / تغییر مقادیر
  | 'ESTIMATE'              // برآورد و فهرست بها
  | 'MRS'                   // درخواست خرید مصالح
  | 'MIV'                   // حواله انبار
  | 'MRV'                   // برگشت مصالح به انبار (MRV)
  | 'PERMIT'                // مجوز عملیات اجرایی (دفتر فنی)
  | 'ADJUSTMENT'            // تعدیل آحاد بها
  | 'RFI'                   // درخواست بازرسی فنی (RFI)
  | 'NCR'                   // گزارش عدم انطباق (NCR)
  | 'LAB_TEST'              // نتایج آزمایشگاه
  | 'QC_CHECKLIST'          // چک‌لیست کیفی
  | 'WORK_PERMIT'           // پرمیت کار ایمنی (PTW)
  | 'INCIDENT_REPORT'       // گزارش حادثه
  | 'ENVIRONMENTAL_REPORT'  // پایش زیست‌محیطی
  | 'HSE_PERIODIC_REPORT'   // گزارش ادواری HSE
  | 'HSE_PLAN'              // برنامه جامع HSE
  | 'DAILY_REPORT'          // گزارش روزانه کارگاه
  | 'DELAY_LOG'             // گزارش تاخیرات
  | 'DELAY_CLAIM'           // لایحه تاخیرات
  | 'LOSS_CLAIM'            // لایحه ضرر و زیان
  | 'PROGRESS_REPORT'       // گزارش پیشرفت فیزیکی
  | 'PLANNING_SNAPSHOT'     // پایش و اسنپ‌شات دوره برنامه‌ریزی
  | 'OFFICIAL_LETTER'       // نامه رسمی اداری
  | 'MEETING_MINUTE'        // صورت‌جلسه جلسه پروژه
  | 'CONTRACT'              // قرارداد / موافقت‌نامه
  | 'SHOP_DRAWING'          // نقشه کارگاهی (Shop Drawing)
  | 'AS_BUILT'              // نقشه چون‌ساخت (As-Built)
  | 'TRANSMITTAL'           // ترانسمیتال مهندسی
  | 'SUBMITTAL'             // سابمیتال تایید مصالح (MAS)
  | 'SPECIFICATION'         // مشخصات فنی
  | 'HSE_NCR_SWO'           // اخطار ایمنی ماده ۲۱ / توقف کار (SWO)
  | 'HSE_CERTIFICATE'       // گواهی فنی تجهیزات / طب کار (ماده ۹۲)
  | 'SUBCONTRACT'           // قرارداد پیمانکار جزء
  | 'SCHEDULE_REPLAN'       // بازنگری برنامه زمان‌بندی (Replan)
  | 'OTHER';                // سایر اسناد

export type DccReviewCode =
  | 'CODE_A'          // Code A: Approved (مصوب بدون کامنت - مجاز به اجرا IFC)
  | 'CODE_B'          // Code B: Approved as Noted (مصوب مشروط به اعمال کامنت‌ها)
  | 'CODE_C'          // Code C: Revise & Resubmit (مردود - نیازمند اصلاح و ارسال مجدد)
  | 'CODE_D'          // Code D: For Information Only (صرفاً جهت اطلاع)
  | 'PENDING_REVIEW'; // در انتظار اظهارنظر مهندس مشاور

export const DCC_REVIEW_CODE_LABELS: Record<DccReviewCode, string> = {
  CODE_A: 'Code A - مصوب قطعی (IFC)',
  CODE_B: 'Code B - تایید مشروط (با کامنت)',
  CODE_C: 'Code C - مردود (اصلاح و ارسال مجدد)',
  CODE_D: 'Code D - صرفاً جهت اطلاع',
  PENDING_REVIEW: 'در انتظار بررسی مشاور'
};

export interface DccAttachment {
  id: string;
  name: string;
  size?: string;
  fileType?: string;
  uploadDate?: string;
  uploadedBy?: string;
  dataUrl?: string;
  fileContent?: string;
  downloadUrl?: string;
}

/**
 * Technical Office Engineering Drawing / Submittal / As-Built Record (stored in `hamyar_drawings`)
 */
export interface DrawingRecord {
  id: string;
  projectId: string;
  projectName?: string;
  drawingNumber: string;
  title: string;
  documentType: 'SHOP_DRAWING' | 'AS_BUILT' | 'SUBMITTAL' | 'SPECIFICATION' | 'OTHER';
  discipline: string;
  revision: string;
  documentDate: string;
  registrationDate?: string;
  sheetSize?: string;
  scale?: string;
  wbsCode?: string;
  wbsTitle?: string;
  transmittalNumber?: string;
  reviewCode?: DccReviewCode;
  consultantReviewNote?: string;
  isSuperseded?: boolean;
  supersededByRev?: string;
  slaAllowedDays?: number;
  description?: string;
  attachments?: DccAttachment[];
  tags?: string[];
  // Workflow & Organizational Confidentiality Governance
  status: WorkflowStatus | string;
  workflowStatus?: WorkflowStatus | string;
  ownerOrgId?: string;
  currentOrgId?: string;
  createdById?: string;
  authorName?: string;
  authorRole?: string;
  assigneeId?: string;
  assigneeName?: string;
  isFinalFrozen?: boolean;
  workflowHistory: WorkflowEvent[];
  module?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface DccDocument {
  id: string;
  projectId: string;
  projectName: string;
  documentNumber: string;         // شماره سند (کد منحصر به فرد DCC)
  title: string;                  // عنوان مدرک
  module: DccModule;              // بخش زیرمجموعه
  moduleLabel: string;            // نام فارسی بخش
  documentType: DccDocumentType;  // نوع مدرک
  documentTypeLabel: string;      // برچسب فارسی نوع مدرک
  discipline: string;             // دیسیپلین مهندسی (سازه، معماری، تاسیسات، سیویل، ...)
  revision: string;               // شماره ویرایش (Rev 00, Rev 01, ...)
  documentDate: string;           // تاریخ صدور / موثر سند (شمسی)
  registrationDate: string;       // تاریخ ثبت در سیستم (شمسی)
  authorName: string;             // کارشناس / ثبت‌کننده
  authorRole?: string;            // سمت کارشناس
  contractorName?: string;        // پیمانکار
  consultantName?: string;        // دستگاه نظارت / مشاور
  employerName?: string;          // کارفرما
  status: WorkflowStatus | string;// وضعیت گردش کار
  statusLabel: string;            // برچسب فارسی وضعیت
  statusBadgeColor: string;       // استایل رنگی وضعیت
  workflowHistory: WorkflowEvent[]; // تاریخچه گردش کار
  description?: string;           // شرح و خلاصه سند
  attachments: DccAttachment[];   // ضمائم و مدارک پیوست
  tags: string[];                 // برچسب‌ها و تگ‌های جستجو
  sourceKey: string;              // کلید منبع داده در localStorage
  rawItem?: any;                  // داده خام مرجع جهت چاپ اختصاصی
  isCustomArchived?: boolean;     // آیا مستقیما در بایگانی/نقشه‌های مهندسی ثبت شده است؟
  // Organization Ownership & Confidentiality Governance
  ownerOrgId?: string;
  currentOrgId?: string;
  createdById?: string;
  assigneeId?: string;
  assigneeName?: string;
  isFinalFrozen?: boolean;
  senderOrgId?: string;
  receiverOrgId?: string;
  transcripts?: any[];
  // ISO 19650 & Article 20 General Conditions Governance Fields
  wbsCode?: string;               // کد فعالیت WBS مرتبط در برنامه زمان‌بندی
  wbsTitle?: string;              // عنوان فعالیت WBS
  transmittalNumber?: string;     // شماره برگه ارسال مدارک (Transmittal No)
  reviewCode?: DccReviewCode;     // کد بررسی مهندسی مشاور (Code A/B/C/D)
  isIfcApproved?: boolean;        // آیا ابلاغ جهت اجرا (Issued For Construction - IFC) شده است؟
  isSuperseded?: boolean;         // آیا با صدور ویرایش جدید منسوخ (Superseded) شده است؟
  supersededByRev?: string;       // منسوخ شده توسط کدام ویرایش؟
  slaAllowedDays?: number;        // مهلت قراردادی بررسی مشاور (پیش‌فرض ۱۴ روز طبق ماده ۲۰)
  elapsedReviewDays?: number;     // روزهای سپری شده در گردش بررسی برون‌سازمانی
  sentToConsultantAt?: number;    // زمان ارسال به مشاور (ms)
  isOverdueSla?: boolean;         // آیا مهلت بررسی مشاور منقضی شده و مستند تاخیر مجاز (۵۰۹۰) است؟
}

export interface DccTransmittal {
  id: string;
  projectId: string;
  projectName: string;
  transmittalNumber: string;      // e.g. TRN-PRJ1-1404-001
  title?: string;
  issueDate: string;
  issueTimestamp?: number;
  senderOrg: string;              // نام سازمان فرستنده
  senderOrgId?: string;
  receiverOrg: string;            // نام سازمان گیرنده
  receiverOrgId?: string;
  purpose: 'FOR_APPROVAL' | 'FOR_CONSTRUCTION_IFC' | 'FOR_COMMENTS' | 'FOR_INFORMATION' | 'AS_BUILT_HANDOVER';
  purposeLabel?: string;
  wbsCode?: string;
  slaDeadlineDate?: string;       // مهلت ۱۴ روزه پاسخگویی طبق ماده ۲۰ پیمان
  slaDeadlineDays?: number;
  elapsedDays?: number;
  documentIds?: string[];         // لیست شناسه مدارک منضم به ترانسمیتال
  documentNumbers: string[];      // لیست شماره مدارک منضم
  replyStatus?: 'PENDING_REPLY' | 'REPLIED_APPROVED' | 'REPLIED_WITH_COMMENTS' | 'OVERDUE_SLA';
  status?: 'PENDING_REPLY' | 'REPLIED_APPROVED' | 'REPLIED_WITH_COMMENTS' | 'OVERDUE_SLA';
  replyDate?: string;
  consultantComment?: string;
  notes?: string;
  createdBy?: string;
  createdAt?: string;
  isAutoGenerated?: boolean;      // آیا به صورت خودکار از گردش مکاتبات/اسناد بین سازمانی تولید شده است؟
  sourceModule?: DccModule;
  actionType?: string;
}

export interface DccFilterState {
  projectId: string;
  module: DccModule | 'ALL';
  documentType: DccDocumentType | 'ALL';
  status: string; // 'ALL' or specific status
  discipline: string; // 'ALL' or specific
  startDate: string;
  endDate: string;
  searchQuery: string;
  hasAttachmentOnly: boolean;
}

export interface DccKpis {
  totalCount: number;
  approvedCount: number;
  pendingCount: number;
  rejectedCount: number;
  draftCount?: number;
  attachmentsCount: number;
  ifcCount: number;
  supersededCount: number;
  overdueSlaCount: number;
  transmittalsCount: number;
  overdueTransmittalsCount?: number;
  asBuiltReadinessPercent: number;
  contractorCourtCount?: number;
  consultantCourtCount?: number;
  employerCourtCount?: number;
  moduleDistribution: { [key in DccModule]?: number };
}
