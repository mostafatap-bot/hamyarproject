import {
  DccDocument,
  DccModule,
  DccDocumentType,
  DccKpis,
  DccAttachment,
  DccTransmittal,
  DccReviewCode,
  DrawingRecord,
} from '../types/dcc';
import { WorkflowStatus, WorkflowEvent, Project } from '../types';
import { SystemUser, OrganizationType } from '../systemAdminTypes';
import { SystemAdminService } from './systemAdminService';
import { HRService } from './hrService';
import { GlobalCacheService } from './globalCacheService';
import {
  getTodayShamsi,
  toEnglishDigits,
  addDaysToShamsiDate,
  calculateShamsiDayDiff,
  compareShamsiDates,
  isDatePassed,
} from '../utils/dateUtils';
import { DocumentCascadeService } from './documentCascadeService';
import { PlanningV2Store } from '../src/planning/v2/planningStore';

const DCC_DRAWINGS_KEY = 'hamyar_drawings';
const DCC_CUSTOM_KEY = 'hamyar_dcc_custom_docs';
const DCC_LEGACY_DOCS_KEY = 'hamyar_dcc_documents';
const DCC_TRANSMITTALS_KEY = 'hamyar_dcc_transmittals';

const DCC_SOURCE_KEYS = [
  'hamyar_projects',
  'hamyar_minutes',
  'hamyar_metres',
  'hamyar_estimates',
  'hamyar_cbs_statements',
  'hamyar_statements',
  'hamyar_deleted_statement_ids',
  'hamyar_cbs_nodes',
  'hamyar_variations',
  'hamyar_permits',
  'hamyar_qc_inspections',
  'hamyar_qc_ncrs',
  'hamyar_qc_lab_tests',
  'hamyar_qc_checklists',
  'hamyar_hse_work_permits',
  'hamyar_hse_incidents',
  'hamyar_hse_environmental',
  'hamyar_hse_periodic_reports',
  'hamyar_hse_plans',
  'hamyar_hse_ncrs',
  'hamyar_hse_certificates',
  'hamyar_delay_claims',
  'delay_claims_list',
  'hamyar_loss_claims',
  'loss_claims_list',
  'hamyar_planning_reports',
  'hamyar_daily_reports',
  'hamyar_official_letters',
  'hamyar_communications_letters',
  'hamyar_communications_meetings',
  'hamyar_meetings',
  'hamyar_project_meetings',
  DCC_DRAWINGS_KEY,
  'hamyar_adjustments',
  'hamyar_mrs',
  'hamyar_mivs',
  'hamyar_miv',
  'hamyar_mrvs',
  'hamyar_cbs_contracts',
  'hamyar_project_replans',
  DCC_CUSTOM_KEY,
  DCC_LEGACY_DOCS_KEY,
  'system_admin_users',
  'system_admin_organizations',
  'system_admin_access',
  'hamyar_hr_personnel',
];

const MINUTE_CATEGORY_LABELS_MAP: Record<string, string> = {
  WORK_VOLUME: 'احجام و کارکرد اجرایی',
  HIDDEN_WORK: 'عملیات پوشیده شدن (پنهان‌کار)',
  SITE_MATERIAL: 'حمل، دپو و مصالح پای‌کار',
  DEMOLITION: 'تخریب، برچیدن و بازسازی',
  EXTRA_ORDER: 'دستورکار و عملیات اضافی',
  PROGRESS_CBS: 'گواهی پیشرفت فیزیکی بسته‌های کاری (CBS)',
  MILESTONE_DELIVERY: 'تحقق مرحله پرداخت / تحویل مایلستون',
  COST_PLUS_EXPENSE: 'تأیید هزینه‌های اجرایی و فاکتورها (مدیریت پیمان)',
  WORK_STOP_RESUME: 'توقف / شروع مجدد عملیات',
  DISCREPANCY: 'مغایرت و دستورکار کارگاهی',
  SITE_HANDOVER: 'تحویل کارگاه / جبهه کاری',
  GENERAL: 'عمومی کارگاهی',
};

const MINUTE_DISCIPLINE_LABELS_MAP: Record<string, string> = {
  ALL: 'عمومی / جامع',
  CIVIL: 'ابنیه و سازه',
  MECHANICAL: 'تاسیسات مکانیکی',
  ELECTRICAL: 'تاسیسات برقی',
  ROAD: 'راه، محوطه و باند',
};

const extractCleanMinuteSubject = (rawDesc?: string): string => {
  const text = String(rawDesc || '').trim();
  if (!text) return '';
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';
  const nonBoilerplate = lines.find(
    (l) =>
      !l.startsWith('بدین‌وسیله گواهی می‌شود') &&
      !l.startsWith('مقادیر مصالح مشروحه زیر') &&
      !l.startsWith('مقادیر مصالح و تجهیزات مشروحه زیر'),
  );
  const chosen = nonBoilerplate || lines[0];
  return chosen.length > 110 ? `${chosen.slice(0, 107)}...` : chosen;
};

export const DCC_MODULE_LABELS: Record<DccModule, string> = {
  ALL: 'همه بخش‌ها',
  TECHNICAL_OFFICE: 'دفتر فنی و مهندسی',
  QUALITY_CONTROL: 'کنترل کیفیت (QC)',
  PLANNING: 'کنترل و برنامه‌ریزی',
  HSE: 'ایمنی و بهداشت (HSE)',
  EXECUTION: 'کارگاه و اجرا',
  COMMUNICATIONS: 'مکاتبات و جلسات',
  CONTRACTS: 'قراردادها و پیمان',
  CUSTOM_ARCHIVE: 'بایگانی مهندسی DCC',
};

export const DCC_DOCTYPE_LABELS: Record<DccDocumentType, string> = {
  MINUTE: 'صورتمجلس کارگاهی',
  STATEMENT: 'صورت‌وضعیت کارکرد',
  VARIATION_ORDER: 'دستور کار / تغییر مقادیر',
  ESTIMATE: 'برآورد و فهرست بها',
  MRS: 'درخواست خرید مصالح (MRS)',
  MIV: 'حواله خروج انبار (MIV)',
  MRV: 'برگشت مصالح به انبار (MRV)',
  PERMIT: 'مجوز عملیات اجرایی (دفتر فنی)',
  ADJUSTMENT: 'صورت‌وضعیت تعدیل',
  RFI: 'درخواست بازرسی فنی (RFI)',
  NCR: 'گزارش عدم انطباق (NCR)',
  LAB_TEST: 'شیت نتایج آزمایشگاه',
  QC_CHECKLIST: 'چک‌لیست کیفی / ITP',
  WORK_PERMIT: 'مجوز کار ایمنی (PTW)',
  INCIDENT_REPORT: 'گزارش حادثه / رویداد',
  ENVIRONMENTAL_REPORT: 'پایش زیست‌محیطی',
  HSE_PERIODIC_REPORT: 'گزارش ادواری HSE',
  HSE_PLAN: 'برنامه جامع سلامت و ایمنی',
  HSE_NCR_SWO: 'اخطار ایمنی ماده ۲۱ / توقف کار (SWO)',
  HSE_CERTIFICATE: 'گواهی فنی تجهیزات / طب کار (ماده ۹۲)',
  DAILY_REPORT: 'گزارش روزانه کارگاه',
  DELAY_LOG: 'گزارش تاخیر کارگاهی',
  DELAY_CLAIM: 'لایحه تاخیرات پیمان',
  LOSS_CLAIM: 'لایحه ادعای ضرر و زیان',
  PROGRESS_REPORT: 'گزارش پیشرفت فیزیکی',
  PLANNING_SNAPSHOT: 'پایش دوره‌ای کنترل پروژه',
  SCHEDULE_REPLAN: 'بازنگری برنامه زمان‌بندی (Replan)',
  OFFICIAL_LETTER: 'نامه رسمی اداری',
  MEETING_MINUTE: 'صورت‌جلسه کارگاهی / پروژه',
  CONTRACT: 'موافقت‌نامه و پیمان',
  SUBCONTRACT: 'قرارداد پیمانکار جزء',
  SHOP_DRAWING: 'نقشه کارگاهی (Shop Drawing)',
  AS_BUILT: 'نقشه چون‌ساخت (As-Built)',
  TRANSMITTAL: 'ترانسمیتال مهندسی',
  SUBMITTAL: 'سابمیتال تایید متریال (MAS)',
  SPECIFICATION: 'مشخصات فنی خصوصی',
  OTHER: 'سایر مدارک مهندسی',
};

const safeParse = <T>(key: string, fallback: T): T => {
  const val = GlobalCacheService.getParsed<T>(key, fallback);
  return Array.isArray(val) ? (val.slice() as unknown as T) : val;
};

const resolveItemFreshnessScore = (item: any): { ts: number; histLen: number } => {
  if (!item || typeof item !== 'object') return { ts: 0, histLen: 0 };
  const rawTs = item.updatedAt ?? item.lastModified ?? item.createdAt ?? 0;
  let ts = 0;
  if (typeof rawTs === 'number') {
    ts = rawTs;
  } else if (typeof rawTs === 'string' && rawTs.trim()) {
    const parsed = Date.parse(rawTs);
    if (!Number.isNaN(parsed)) ts = parsed;
  }
  const hist = Array.isArray(item.workflowHistory)
    ? item.workflowHistory
    : Array.isArray(item.history)
    ? item.history
    : [];
  if (hist.length > 0) {
    const lastHistTs = Number(hist[hist.length - 1]?.timestamp || 0);
    if (lastHistTs > ts) ts = lastHistTs;
  }
  return { ts, histLen: hist.length };
};

const mergeById = <T extends { id?: any }>(primary: T[], legacy: T[]): T[] => {
  const map = new Map<string, T>();
  [...(Array.isArray(legacy) ? legacy : []), ...(Array.isArray(primary) ? primary : [])].forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const k = item.id !== undefined && item.id !== null && String(item.id).trim() !== '' ? String(item.id) : `idx_${idx}`;
    const existing = map.get(k);
    if (!existing) {
      map.set(k, item);
      return;
    }
    const existingScore = resolveItemFreshnessScore(existing);
    const nextScore = resolveItemFreshnessScore(item);
    if (
      nextScore.ts > existingScore.ts ||
      (nextScore.ts === existingScore.ts && nextScore.histLen >= existingScore.histLen)
    ) {
      map.set(k, { ...existing, ...item });
    } else {
      map.set(k, { ...item, ...existing });
    }
  });
  return Array.from(map.values());
};

const normDate = (d?: any, fallback?: string): string => {
  const s = toEnglishDigits(String(d || '')).trim();
  if (s && /^\d{4}\/\d{1,2}\/\d{1,2}$/.test(s)) {
    const [y, m, day] = s.split('/');
    return `${y}/${m.padStart(2, '0')}/${day.padStart(2, '0')}`;
  }
  if (s && s.length >= 8) return s;
  return fallback || getTodayShamsi();
};

const resolveHistory = (raw: any): WorkflowEvent[] => {
  if (Array.isArray(raw?.workflowHistory)) return raw.workflowHistory;
  if (Array.isArray(raw?.history)) return raw.history;
  return [];
};

const normalizeOrgPlaceholder = (
  rawOrgId: string | undefined,
  participatingOrgs?: {
    employerOrg?: { id: string };
    consultantOrg?: { id: string };
    contractorOrg?: { id: string };
  },
): string | undefined => {
  if (!rawOrgId) return undefined;
  const trimmed = String(rawOrgId).trim();
  if (!trimmed || trimmed === 'SYSTEM') return undefined;
  const lower = trimmed.toLowerCase();
  if (lower === 'org-contractor' || lower === 'contractor') {
    return participatingOrgs?.contractorOrg?.id || trimmed;
  }
  if (lower === 'org-consultant' || lower === 'consultant') {
    return participatingOrgs?.consultantOrg?.id || trimmed;
  }
  if (lower === 'org-employer' || lower === 'employer') {
    return participatingOrgs?.employerOrg?.id || trimmed;
  }
  return trimmed;
};

const extractOrgGovernance = (
  raw: any,
  usersById: Map<string, SystemUser>,
  participatingOrgs?: {
    employerOrg?: { id: string };
    consultantOrg?: { id: string };
    contractorOrg?: { id: string };
  },
  defaultOwnerRole: 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER' | 'SESSION' = 'CONTRACTOR',
): {
  ownerOrgId?: string;
  currentOrgId?: string;
  createdById?: string;
  assigneeId?: string;
  assigneeName?: string;
  isFinalFrozen?: boolean;
} => {
  const hist = resolveHistory(raw);
  const createdById = raw?.createdById ? String(raw.createdById).trim() : undefined;
  let creatorFromUsers = createdById ? usersById.get(createdById) : undefined;
  if (!creatorFromUsers) {
    // IMPORTANT: Never include `raw?.inspector` or `raw?.consultant` here, because those hold the
    // Consultant reviewer's name and would misattribute a Contractor's draft document to the Consultant!
    const candidateNames = [
      raw?.creator,
      raw?.creatorName,
      raw?.createdBy,
      raw?.authorName,
      raw?.author,
      raw?.registeredBy,
      raw?.requestedBy,
      raw?.issuedBy,
      raw?.reporter,
      raw?.reportedBy,
      raw?.preparedBy,
      raw?.safetyOfficer,
      raw?.contractorDcc,
      raw?.senderName,
      raw?.sender,
      raw?.recordedBy,
      raw?.organizer,
    ]
      .map((s) => String(s || '').trim())
      .filter((s) => s.length >= 2);
    if (candidateNames.length > 0) {
      for (const u of usersById.values()) {
        const uFull = String(u.fullName || '').trim();
        const uUser = String(u.username || '').trim();
        if (
          candidateNames.some(
            (cn) =>
              (uFull && uFull.length >= 3 && (cn === uFull || cn.includes(uFull))) ||
              (uUser && cn.toLowerCase() === uUser.toLowerCase()),
          )
        ) {
          creatorFromUsers = u;
          break;
        }
      }
    }
  }

  const firstHistOrg = normalizeOrgPlaceholder(
    hist.find((e) => e?.actorOrgId)?.actorOrgId,
    participatingOrgs,
  );
  const lastHistEvt = [...hist].reverse().find((e) => e?.assigneeOrgId || e?.actorOrgId);
  const lastHistOrg = normalizeOrgPlaceholder(
    lastHistEvt?.assigneeOrgId || lastHistEvt?.actorOrgId,
    participatingOrgs,
  );

  const explicitOwnerOrgId = normalizeOrgPlaceholder(raw?.ownerOrgId, participatingOrgs);
  const explicitSenderOrgId = normalizeOrgPlaceholder(raw?.senderOrgId, participatingOrgs);
  const explicitCurrentOrgId = normalizeOrgPlaceholder(raw?.currentOrgId, participatingOrgs);
  const explicitReceiverOrgId = normalizeOrgPlaceholder(raw?.receiverOrgId, participatingOrgs);
  const creatorOrgId = normalizeOrgPlaceholder(creatorFromUsers?.orgId, participatingOrgs);

  let inferredRoleOrgId: string | undefined;
  if (createdById) {
    const cidLower = createdById.toLowerCase();
    if (cidLower.includes('contractor') || cidLower.startsWith('c-')) {
      inferredRoleOrgId = participatingOrgs?.contractorOrg?.id;
    } else if (cidLower.includes('consultant') || cidLower.startsWith('s-')) {
      inferredRoleOrgId = participatingOrgs?.consultantOrg?.id;
    } else if (cidLower.includes('employer') || cidLower.startsWith('e-')) {
      inferredRoleOrgId = participatingOrgs?.employerOrg?.id;
    }
  }

  if (!inferredRoleOrgId && !explicitOwnerOrgId && !explicitSenderOrgId && !firstHistOrg && !creatorOrgId) {
    if (defaultOwnerRole === 'CONTRACTOR' && participatingOrgs?.contractorOrg?.id) {
      inferredRoleOrgId = participatingOrgs.contractorOrg.id;
    } else if (defaultOwnerRole === 'CONSULTANT' && participatingOrgs?.consultantOrg?.id) {
      inferredRoleOrgId = participatingOrgs.consultantOrg.id;
    } else if (defaultOwnerRole === 'EMPLOYER' && participatingOrgs?.employerOrg?.id) {
      inferredRoleOrgId = participatingOrgs.employerOrg.id;
    }
  }

  const activeSessionUser = SystemAdminService.getCurrentUser();
  const rawStUpper = String(raw?.workflowStatus || raw?.status || 'DRAFT').toUpperCase();
  const isDraftOrInternal =
    rawStUpper === 'DRAFT' || rawStUpper === 'IN_REVIEW' || rawStUpper === 'APPROVED_INTERNAL';
  const fallbackSessionOrgId =
    !explicitOwnerOrgId &&
    !explicitSenderOrgId &&
    !firstHistOrg &&
    !creatorOrgId &&
    !inferredRoleOrgId &&
    isDraftOrInternal &&
    activeSessionUser?.orgId &&
    activeSessionUser.orgId !== 'SYSTEM'
      ? activeSessionUser.orgId
      : undefined;

  const ownerOrgId =
    explicitOwnerOrgId ||
    explicitSenderOrgId ||
    firstHistOrg ||
    creatorOrgId ||
    inferredRoleOrgId ||
    fallbackSessionOrgId ||
    undefined;

  const currentOrgId =
    explicitCurrentOrgId ||
    explicitReceiverOrgId ||
    lastHistOrg ||
    ownerOrgId ||
    undefined;

  return {
    ownerOrgId: ownerOrgId ? String(ownerOrgId) : undefined,
    currentOrgId: currentOrgId ? String(currentOrgId) : undefined,
    createdById: createdById || creatorFromUsers?.id || (fallbackSessionOrgId ? activeSessionUser?.id : undefined),
    assigneeId: raw?.assigneeId ? String(raw.assigneeId) : undefined,
    assigneeName: raw?.assigneeName ? String(raw.assigneeName) : undefined,
    isFinalFrozen: Boolean(raw?.isFinalFrozen),
  };
};

const parseRevNum = (rev: string): number => {
  const m = toEnglishDigits(String(rev || '')).match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
};

const mapApprovalStatusForCompare = (st: unknown, isFinalFrozen?: boolean): string => {
  if (isFinalFrozen) return 'APPROVED_FINAL';
  return String(st || WorkflowStatus.DRAFT).toUpperCase().trim();
};

const isExternalReviewStatus = (stUpper: string): boolean => {
  return (
    stUpper === 'SENT_TO_CONSULTANT' ||
    stUpper === 'IN_CONSULTANT_REVIEW' ||
    stUpper === 'SENT_TO_EMPLOYER' ||
    stUpper === 'IN_EMPLOYER_REVIEW' ||
    stUpper === 'REVIEW_BY_CONSULTANT' ||
    stUpper === 'REVIEW_BY_EMPLOYER' ||
    stUpper === 'RECTIFIED_PENDING_INSPECTION' ||
    stUpper === 'PENDING_REPLY'
  );
};

export const DccService = {
  // Get all registered projects (NO mock fallback)
  getProjects: (): Project[] => {
    return safeParse<Project[]>('hamyar_projects', []);
  },

  // Get project name by ID
  getProjectName: (projectId: string, projectsList?: Project[]): string => {
    const list = projectsList || DccService.getProjects();
    const found = list.find((p) => String(p.id) === String(projectId));
    return found ? found.title || 'پروژه عمومی' : 'پروژه عمومی';
  },

  // Helper to map workflow & domain statuses to localized text and crisp rectangular badge styling
  resolveStatusInfo: (status: any, isFinalFrozen?: boolean): { label: string; badgeColor: string } => {
    const effective = isFinalFrozen ? WorkflowStatus.APPROVED_FINAL : status;
    const upper = String(effective || WorkflowStatus.DRAFT).toUpperCase().trim();
    switch (upper) {
      case WorkflowStatus.APPROVED_FINAL:
      case 'APPROVED_FINAL':
      case 'APPROVED':
      case 'PASS':
      case 'VALID':
      case 'VERIFIED':
      case 'CLOSED':
        return {
          label: upper === 'VERIFIED' || upper === 'CLOSED' ? 'تایید و مختومه‌شده' : 'تایید نهایی / مصوب',
          badgeColor:
            'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800',
        };
      case WorkflowStatus.APPROVED_BY_EMPLOYER:
      case 'APPROVED_BY_EMPLOYER':
        return {
          label: 'تایید کارفرما',
          badgeColor:
            'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border-teal-300 dark:border-teal-800',
        };
      case WorkflowStatus.APPROVED_BY_CONSULTANT:
      case 'APPROVED_BY_CONSULTANT':
        return {
          label: 'تایید دستگاه نظارت',
          badgeColor:
            'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border-sky-300 dark:border-sky-800',
        };
      case WorkflowStatus.APPROVED_INTERNAL:
      case 'APPROVED_INTERNAL':
        return {
          label: 'تایید داخلی سازمان',
          badgeColor:
            'bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-300 dark:border-blue-800',
        };
      case 'CONDITIONAL':
        return {
          label: 'تایید مشروط با اصلاحات',
          badgeColor:
            'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 dark:border-amber-800',
        };
      case 'EXPIRING_SOON':
        return {
          label: 'نزدیک به انقضا',
          badgeColor:
            'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 dark:border-amber-800',
        };
      case WorkflowStatus.IN_CONSULTANT_REVIEW:
      case 'IN_CONSULTANT_REVIEW':
      case WorkflowStatus.SENT_TO_CONSULTANT:
      case 'SENT_TO_CONSULTANT':
        return {
          label: 'در جریان بررسی مشاور',
          badgeColor:
            'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 dark:border-amber-800',
        };
      case WorkflowStatus.IN_EMPLOYER_REVIEW:
      case 'IN_EMPLOYER_REVIEW':
      case WorkflowStatus.SENT_TO_EMPLOYER:
      case 'SENT_TO_EMPLOYER':
        return {
          label: 'در جریان بررسی کارفرما',
          badgeColor:
            'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-300 dark:border-indigo-800',
        };
      case 'RECTIFIED_PENDING_INSPECTION':
        return {
          label: 'رفع نقص شده · در انتظار تایید ناظر',
          badgeColor:
            'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 dark:border-amber-800',
        };
      case WorkflowStatus.IN_REVIEW:
      case 'IN_REVIEW':
      case 'PENDING':
      case 'OPEN':
        return {
          label: upper === 'OPEN' ? 'باز / نیازمند اقدام' : 'در جریان بررسی داخلی',
          badgeColor:
            'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 dark:border-amber-800',
        };
      case WorkflowStatus.REJECTED:
      case 'REJECTED':
      case 'FAIL':
      case 'EXPIRED':
        return {
          label: upper === 'EXPIRED' ? 'منقضی شده' : 'مردود / نیاز به اصلاح',
          badgeColor:
            'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-300 dark:border-rose-800',
        };
      case WorkflowStatus.DRAFT:
      case 'DRAFT':
      default:
        return {
          label: 'پیش‌نویس اولیه',
          badgeColor:
            'bg-stone-100 text-stone-700 dark:bg-slate-800 dark:text-slate-300 border-stone-300 dark:border-slate-700',
        };
    }
  },

  /**
   * Main aggregator method: pulls records across all project sub-modules (backed by Global Cache State).
   * Note: This returns raw project documents; UI layers MUST pass results through `getVisibleDocuments` /
   * `isDocumentVisibleToUserOrg` to enforce strict organizational confidentiality walls.
   */
  getAllDocuments: (selectedProjectId?: string): DccDocument[] => {
    const cacheProjectKey = selectedProjectId && selectedProjectId !== 'ALL' ? String(selectedProjectId) : 'ALL';
    const dynamicPlanningKeys = DccService.getProjects().map((p) => `hamyar_planning_v2_${p.id}`);
    const cacheDeps = [...DCC_SOURCE_KEYS, ...dynamicPlanningKeys];
    const sessionDeps = ['current_user_id', 'current_username', 'user_org_id', 'user_role'];

    const cached = GlobalCacheService.getComputed<DccDocument[]>(
      `dcc_all_docs::${cacheProjectKey}`,
      cacheDeps,
      () => {
        const projects = DccService.getProjects();
        const projectsById = new Map<string, Project>();
        const participatingOrgsByProjId = new Map<
          string,
          ReturnType<typeof SystemAdminService.resolveProjectParticipatingOrgs>
        >();
        projects.forEach((p) => {
          if (p?.id !== undefined) {
            const pid = String(p.id);
            projectsById.set(pid, p);
            participatingOrgsByProjId.set(pid, SystemAdminService.resolveProjectParticipatingOrgs(p));
          }
        });
        const defaultProjId = projects[0]?.id ? String(projects[0].id) : '1';
        const getProjOrgs = (pid: string) =>
          participatingOrgsByProjId.get(String(pid)) ||
          participatingOrgsByProjId.get(defaultProjId) ||
          SystemAdminService.resolveProjectParticipatingOrgs({ id: pid });

        const docs: DccDocument[] = [];
        const defaultDate = getTodayShamsi();
        const usersList = SystemAdminService.getUsers();
        const usersById = new Map<string, SystemUser>();
        usersList.forEach((u) => {
          if (u?.id) usersById.set(String(u.id), u);
        });

        const resolveCreatorDisplay = (raw: any, gov: { createdById?: string }, fallbackLabel: string) => {
          const explicit =
            raw?.creator ||
            raw?.creatorName ||
            raw?.createdBy ||
            raw?.authorName ||
            raw?.author ||
            raw?.registeredBy ||
            raw?.issuedBy ||
            raw?.requestedBy ||
            raw?.preparedBy ||
            raw?.reporter ||
            raw?.reportedBy ||
            raw?.senderName;
          if (explicit && String(explicit).trim()) {
            const creatorUser = gov.createdById ? usersById.get(String(gov.createdById)) : undefined;
            return {
              authorName: String(explicit).trim(),
              authorRole: raw?.authorRole || creatorUser?.jobTitle || creatorUser?.jobLevel || undefined,
            };
          }
          const creatorUser = gov.createdById ? usersById.get(String(gov.createdById)) : undefined;
          if (creatorUser) {
            return {
              authorName: creatorUser.fullName || creatorUser.username || fallbackLabel,
              authorRole: creatorUser.jobTitle || creatorUser.jobLevel || undefined,
            };
          }
          return { authorName: fallbackLabel, authorRole: raw?.authorRole || undefined };
        };

        const allMetres = safeParse<any[]>('hamyar_metres', []);
        const allEstimates = safeParse<any[]>('hamyar_estimates', []);

        const computeMetreRowsTotal = (rows: any[], proj?: Project): { rawSum: number; coeffSum: number } => {
          let rawSum = 0;
          let coeffSum = 0;
          const c = proj?.coefficients;
          const baseMult = c
            ? (Number(c.regional || 1) *
                Number(c.overhead || 1) *
                Number(c.contractor || 1) *
                Number(c.equipment || 1) *
                Number(c.others || 1) *
                (c.generalCoefficients || []).reduce((acc, g) => acc * Number(g.value || 1), 1))
            : 1;
          rows.forEach((r) => {
            if (!r || r.isArchived) return;
            const code = String(r.itemCode || r.code || '').trim();
            const cleanC = code.replace(/\*/g, '').trim().toLowerCase();
            let unitPrice = Number(r.unitPrice || 0);
            if (!(unitPrice > 1) && proj) {
              const est = allEstimates.find(
                (e) =>
                  String(e.projectId) === String(proj.id) &&
                  !e.isArchived &&
                  (String(e.code) === code || String(e.code || '').replace(/\*/g, '').trim().toLowerCase() === cleanC),
              );
              if (est && Number(est.unitPrice) > 0) unitPrice = Number(est.unitPrice);
              else if (Array.isArray(proj.priceLists)) {
                for (const pl of proj.priceLists) {
                  const found = (pl.items || []).find((it) => String(it.code) === code);
                  if (found && Number(found.price) > 0) {
                    unitPrice = Number(found.price);
                    break;
                  }
                }
              }
            }
            const qty = Number(r.partialTotal ?? r.quantity ?? 0) || 0;
            const rawVal = qty * unitPrice;
            const isStarredOrInv =
              r.itemType === 'STARRED' || r.itemType === 'INVOICE' || code.includes('*');
            const mult =
              proj?.contractType === 'CBS'
                ? 1
                : isStarredOrInv
                ? Number(r.independentCoefficient || 1)
                : baseMult;
            rawSum += rawVal;
            coeffSum += rawVal * mult;
          });
          return { rawSum, coeffSum };
        };

        // 1. Technical Office: Minutes (صورتمجلس کارگاهی و ریزمتره)
        const minutes = safeParse<any[]>('hamyar_minutes', []);
        minutes.forEach((m) => {
          if (!m || m.isArchived) return;
          const pId = String(m.projectId || defaultProjId);
          const proj = projectsById.get(pId);
          const rawSt = mapApprovalStatusForCompare(m.workflowStatus || m.status, m.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, m.isFinalFrozen);
          const gov = extractOrgGovernance(m, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(m, gov, 'کارشناس دفتر فنی');

          const minuteMetres = allMetres.filter(
            (r) => r && String(r.minuteId) === String(m.id) && !r.isArchived,
          );
          const effectiveRows =
            minuteMetres.length > 0
              ? minuteMetres
              : Array.isArray(m.rows)
              ? m.rows
              : [];
          const { rawSum, coeffSum } = computeMetreRowsTotal(effectiveRows, proj);

          const catLabel =
            MINUTE_CATEGORY_LABELS_MAP[String(m.minuteCategory || 'WORK_VOLUME')] ||
            'احجام و کارکرد اجرایی';
          const discLabel =
            MINUTE_DISCIPLINE_LABELS_MAP[String(m.discipline || '')] ||
            m.disciplineTitle ||
            m.discipline ||
            'سیویل / ابنیه';
          const cleanSubject =
            String(m.subject || m.title || '').trim() || extractCleanMinuteSubject(m.description);
          const firstMetreSummary =
            effectiveRows.length > 0
              ? effectiveRows
                  .slice(0, 2)
                  .map((r: any) => String(r.description || r.itemCode || '').trim())
                  .filter(Boolean)
                  .join('، ')
              : '';

          let resolvedTitle = '';
          if (cleanSubject) {
            resolvedTitle =
              m.location && !cleanSubject.includes(String(m.location).trim())
                ? `${cleanSubject} (${m.location})`
                : cleanSubject;
          } else if (firstMetreSummary) {
            resolvedTitle = `صورتمجلس ${catLabel}${m.number ? ` شماره ${m.number}` : ''}${m.location ? ` - ${m.location}` : ''}: ${firstMetreSummary}`;
          } else {
            resolvedTitle = `صورتمجلس ${catLabel}${m.number ? ` شماره ${m.number}` : ''}${m.location ? ` - موقعیت: ${m.location}` : ''}`;
          }

          const detailParts: string[] = [];
          if (m.description && String(m.description).trim()) {
            detailParts.push(String(m.description).trim());
          }
          const specParts: string[] = [];
          specParts.push(`نوع: ${catLabel}`);
          if (m.location) specParts.push(`موقعیت: ${m.location}`);
          if (m.elevationOrAxis) specParts.push(`تراز/محور: ${m.elevationOrAxis}`);
          specParts.push(`تعداد ردیف ریزمتره: ${effectiveRows.length.toLocaleString('fa-IR')} ردیف`);
          if (coeffSum > 0) {
            specParts.push(`مبلغ با ضریب: ${Math.round(coeffSum).toLocaleString('fa-IR')} ریال`);
          }
          detailParts.push(specParts.join(' | '));

          docs.push({
            id: `minute_${m.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: m.minuteNumber || m.number || `MIN-${m.id}`,
            title: resolvedTitle,
            module: 'TECHNICAL_OFFICE',
            moduleLabel: DCC_MODULE_LABELS.TECHNICAL_OFFICE,
            documentType: 'MINUTE',
            documentTypeLabel: DCC_DOCTYPE_LABELS.MINUTE,
            discipline: discLabel,
            revision: m.revision || 'Rev 00',
            documentDate: normDate(m.date, defaultDate),
            registrationDate: normDate(m.createdAt || m.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: m.contractor || proj?.contractorName || 'شرکت پیمانکار',
            consultantName: m.consultant || m.supervisor || proj?.consultantName || 'مهندسین مشاور',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: m.wbsCode,
            wbsTitle: m.wbsTitle,
            workflowHistory: resolveHistory(m),
            description: detailParts.join('\n'),
            attachments: Array.isArray(m.attachments) ? m.attachments : [],
            tags: ['صورتمجلس', catLabel, discLabel, m.location].filter(Boolean),
            sourceKey: 'hamyar_minutes',
            rawItem: {
              ...m,
              rows: effectiveRows,
              rawAmount: Math.round(rawSum),
              totalAmount: Math.round(coeffSum),
            },
            ...gov,
          });
        });

        // 2. Technical Office: Estimates & BOQ Items (`hamyar_estimates`)
        allEstimates.forEach((est) => {
          if (!est || est.isArchived) return;
          const pId = String(est.projectId || defaultProjId);
          const proj = projectsById.get(pId);
          const rawSt = mapApprovalStatusForCompare(est.workflowStatus || est.status, est.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, est.isFinalFrozen);
          const gov = extractOrgGovernance(est, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(est, gov, 'کارشناس متره و برآورد');
          const estQty = Number(est.quantity || 0);
          const estUnitPrice = Number(est.unitPrice || 0);
          const estTotal = Number(est.total || estQty * estUnitPrice || 0);
          const estCode = String(est.code || est.itemCode || '').trim();
          const estDesc = String(est.description || est.title || '').trim();

          docs.push({
            id: `est_${est.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: estCode ? `EST-${estCode}` : `EST-${est.id}`,
            title: `برآورد و فهرست بها${estCode ? ` (${estCode})` : ''}: ${estDesc || 'آیتم برآورد پیمان'}`,
            module: 'TECHNICAL_OFFICE',
            moduleLabel: DCC_MODULE_LABELS.TECHNICAL_OFFICE,
            documentType: 'ESTIMATE',
            documentTypeLabel: DCC_DOCTYPE_LABELS.ESTIMATE,
            discipline: est.chapter || 'متره و برآورد پیمان',
            revision: est.revision || 'Rev 00',
            documentDate: normDate(est.date || est.createdAt, defaultDate),
            registrationDate: normDate(est.createdAt || est.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: proj?.contractorName || 'شرکت پیمانکار',
            consultantName: proj?.consultantName || 'مهندسین مشاور',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: est.wbsCode || estCode,
            workflowHistory: resolveHistory(est),
            description: `کد فهرست بها: ${estCode || '-'} | مقدار برآوردی: ${estQty.toLocaleString('fa-IR')} ${est.unit || ''} | بهای واحد: ${estUnitPrice.toLocaleString('fa-IR')} ریال | مبلغ کل: ${Math.round(estTotal).toLocaleString('fa-IR')} ریال`,
            attachments: Array.isArray(est.attachments) ? est.attachments : [],
            tags: ['برآورد', 'فهرست بها', estCode, est.itemType].filter(Boolean),
            sourceKey: 'hamyar_estimates',
            rawItem: est,
            ...gov,
          });
        });

        // 3. Technical Office: Statements (صورت‌وضعیت‌های CBS و عادی بدون تکرار)
        const deletedStmtIds = new Set<string>(
          safeParse<string[]>('hamyar_deleted_statement_ids', []).map((id) => String(id)),
        );
        const cbsStmts = safeParse<any[]>('hamyar_cbs_statements', [])
          .filter((s) => s && !deletedStmtIds.has(String(s.id)))
          .map((s) => ({
            ...s,
            __resolvedSourceKey: 'hamyar_cbs_statements',
          }));
        const regStmts = safeParse<any[]>('hamyar_statements', [])
          .filter((s) => s && !deletedStmtIds.has(String(s.id)))
          .map((s) => ({
            ...s,
            __resolvedSourceKey: 'hamyar_statements',
          }));
        const mergedStmts = mergeById(regStmts, cbsStmts);
        mergedStmts.forEach((s) => {
          if (!s || s.isArchived || deletedStmtIds.has(String(s.id))) return;
          const pId = String(s.projectId || defaultProjId);
          const proj = projectsById.get(pId);
          const rawSt = mapApprovalStatusForCompare(s.workflowStatus || s.status, s.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, s.isFinalFrozen);
          const gov = extractOrgGovernance(s, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(s, gov, 'سرپرست دفتر فنی');

          let stmtAmount = Number(s.totalAmount || s.grossAmount || s.netPayable || 0);
          if (!(stmtAmount > 0) && Array.isArray(s.selectedMinuteIds) && s.selectedMinuteIds.length > 0) {
            const stmtMetres = allMetres.filter(
              (r) => r && !r.isArchived && s.selectedMinuteIds.includes(r.minuteId),
            );
            stmtAmount = Math.round(computeMetreRowsTotal(stmtMetres, proj).coeffSum);
          }

          const stmtDescClean = String(s.title || s.description || '').trim();
          const stmtTypeLbl = s.type === 'FINAL' || s.statementType === 'FINAL' ? 'قطعی' : 'موقت کارکرد';
          const stmtTitle = stmtDescClean
            ? `صورت‌وضعیت ${stmtTypeLbl} شماره ${s.number || s.period || ''} — ${stmtDescClean}`
            : `صورت‌وضعیت ${stmtTypeLbl} شماره ${s.number || s.period || ''} (دوره ${s.startDate || '-'} الی ${s.endDate || '-'})`;

          docs.push({
            id: `stmt_${s.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: s.number ? `STMT-${s.number}` : `STMT-${s.period || s.id}`,
            title: stmtTitle,
            module: 'TECHNICAL_OFFICE',
            moduleLabel: DCC_MODULE_LABELS.TECHNICAL_OFFICE,
            documentType: 'STATEMENT',
            documentTypeLabel: DCC_DOCTYPE_LABELS.STATEMENT,
            discipline: 'امور مالی و پیمان',
            revision: s.revision || 'Rev 00',
            documentDate: normDate(s.endDate || s.issueDate || s.date, defaultDate),
            registrationDate: normDate(s.createdAt || s.startDate || s.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: s.contractor || proj?.contractorName || 'پیمانکار مجری',
            consultantName: s.consultant || proj?.consultantName || 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(s),
            description: `${stmtDescClean ? `${stmtDescClean} | ` : ''}بازه کارکرد از ${s.startDate || '-'} تا ${s.endDate || '-'} | مبلغ کارکرد با ضریب: ${stmtAmount.toLocaleString('fa-IR')} ریال`,
            attachments: Array.isArray(s.attachments) ? s.attachments : [],
            tags: ['صورت‌وضعیت', stmtTypeLbl, 'کارکرد مالی'].filter(Boolean),
            sourceKey: s.__resolvedSourceKey || 'hamyar_statements',
            rawItem: { ...s, totalAmount: stmtAmount },
            ...gov,
          });
        });

        // 4. Technical Office: Variations (دستور کارها و تغییر مقادیر)
        const variations = safeParse<any[]>('hamyar_variations', []);
        variations.forEach((v) => {
          if (!v || v.isArchived) return;
          const pId = String(v.projectId || defaultProjId);
          const proj = projectsById.get(pId);
          const rawSt = mapApprovalStatusForCompare(v.workflowStatus || v.status, v.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, v.isFinalFrozen);
          const gov = extractOrgGovernance(v, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(v, gov, 'مهندس ناظر / دفتر فنی');
          const varSubject = String(v.title || v.subject || v.description || '').trim();
          const varTitle = varSubject
            ? `دستورکار و تغییر مقادیر شماره ${v.orderNumber || v.number || ''}: ${varSubject}`
            : `دستورکار و ابلاغیه تغییر مقادیر شماره ${v.orderNumber || v.number || v.id}`;

          docs.push({
            id: `var_${v.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: v.orderNumber || v.number || `VO-${v.id}`,
            title: varTitle,
            module: 'TECHNICAL_OFFICE',
            moduleLabel: DCC_MODULE_LABELS.TECHNICAL_OFFICE,
            documentType: 'VARIATION_ORDER',
            documentTypeLabel: DCC_DOCTYPE_LABELS.VARIATION_ORDER,
            discipline: v.discipline || 'دفتر فنی و پیمان (ماده ۲۹)',
            revision: v.revision || 'Rev 00',
            documentDate: normDate(v.date || v.issueDate, defaultDate),
            registrationDate: normDate(v.createdAt || v.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: v.contractor || proj?.contractorName || 'پیمانکار',
            consultantName: v.consultant || proj?.consultantName || 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(v),
            description:
              v.description ||
              `تغییرات ابلاغی مقادیر منضم به پیمان شامل ${Array.isArray(v.items) ? v.items.length.toLocaleString('fa-IR') : 0} ردیف`,
            attachments: Array.isArray(v.attachments) ? v.attachments : [],
            tags: ['تغییر مقادیر', 'دستور کار', 'ماده ۲۹ پیمان'].filter(Boolean),
            sourceKey: 'hamyar_variations',
            rawItem: v,
            ...gov,
          });
        });

        // 5. Technical Office: Engineering Execution Work Permits (`hamyar_permits`)
        const execPermits = safeParse<any[]>('hamyar_permits', []);
        execPermits.forEach((ep) => {
          if (!ep || ep.isArchived) return;
          const pId = String(ep.projectId || defaultProjId);
          const proj = projectsById.get(pId);
          const rawSt = mapApprovalStatusForCompare(ep.workflowStatus || ep.status, ep.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, ep.isFinalFrozen);
          const gov = extractOrgGovernance(ep, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(ep, gov, 'مسئول اجرایی پیمانکار');
          const epSubject =
            String(ep.title || ep.operationType || ep.description || ep.location || ep.category || '').trim() ||
            `شماره ${ep.number || ep.permitNumber || ep.id}`;
          docs.push({
            id: `ep_${ep.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: ep.number || ep.permitNumber || `PER-${ep.id}`,
            title: `مجوز عملیات اجرایی: ${epSubject}`,
            module: 'TECHNICAL_OFFICE',
            moduleLabel: DCC_MODULE_LABELS.TECHNICAL_OFFICE,
            documentType: 'PERMIT',
            documentTypeLabel: DCC_DOCTYPE_LABELS.PERMIT,
            discipline: ep.category || 'دفتر فنی و اجرا',
            revision: 'Rev 00',
            documentDate: normDate(ep.date, defaultDate),
            registrationDate: normDate(ep.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: proj?.contractorName || 'پیمانکار',
            consultantName: proj?.consultantName || 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: ep.wbsCode,
            workflowHistory: resolveHistory(ep),
            description: `موقعیت: ${ep.location || '-'} | نقشه مبنا: ${ep.linkedDrawingNumber || '-'} | شرح: ${ep.description || '-'}`,
            attachments: Array.isArray(ep.attachments) ? ep.attachments : [],
            tags: ['مجوز عملیات', ep.category, ep.wbsCode, ep.linkedDrawingNumber].filter(Boolean),
            sourceKey: 'hamyar_permits',
            rawItem: ep,
            ...gov,
          });
        });

        // 6. Quality Control: RFIs (`hamyar_qc_inspections`)
        const inspections = safeParse<any[]>('hamyar_qc_inspections', []);
        inspections.forEach((insp) => {
          const pId = String(insp.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(insp.workflowStatus || insp.status, insp.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, insp.isFinalFrozen);
          const gov = extractOrgGovernance(insp, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(insp, gov, insp.requestedBy || 'کارشناس کنترل کیفیت پیمانکار');
          docs.push({
            id: `rfi_${insp.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: insp.rfiNumber || `RFI-${insp.id}`,
            title: `درخواست بازرسی فنی: ${insp.activityTitle || insp.title || insp.discipline}${insp.location ? ` (${insp.location})` : ''}`,
            module: 'QUALITY_CONTROL',
            moduleLabel: DCC_MODULE_LABELS.QUALITY_CONTROL,
            documentType: 'RFI',
            documentTypeLabel: DCC_DOCTYPE_LABELS.RFI,
            discipline: insp.discipline || 'کنترل کیفیت',
            revision: insp.revision || 'Rev 00',
            documentDate: normDate(insp.inspectionDate || insp.requestDate, defaultDate),
            registrationDate: normDate(insp.requestDate, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: insp.contractor || 'پیمانکار',
            consultantName: insp.inspector || 'دستگاه نظارت مقیم',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: insp.wbsCode,
            wbsTitle: insp.wbsTitle,
            workflowHistory: resolveHistory(insp),
            description: `موقعیت و زون: ${insp.location || 'کارگاه اصلی'} | نقشه مرجع: ${insp.drawingRef || insp.drawingNumber || '-'} | شرح: ${insp.description || ''}`,
            attachments: Array.isArray(insp.attachments) ? insp.attachments : [],
            tags: ['RFI', 'بازرسی فنی', insp.discipline, insp.wbsCode].filter(Boolean),
            sourceKey: 'hamyar_qc_inspections',
            rawItem: insp,
            ...gov,
          });
        });

        // 7. Quality Control: NCRs (`hamyar_qc_ncrs`)
        const ncrs = safeParse<any[]>('hamyar_qc_ncrs', []);
        ncrs.forEach((ncr) => {
          const pId = String(ncr.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(ncr.workflowStatus || ncr.status, ncr.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, ncr.isFinalFrozen);
          const gov = extractOrgGovernance(ncr, usersById, getProjOrgs(pId), 'CONSULTANT');
          const creatorInfo = resolveCreatorDisplay(ncr, gov, ncr.issuedBy || 'دستگاه نظارت مقیم');
          docs.push({
            id: `ncr_${ncr.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: ncr.ncrNumber || `NCR-${ncr.id}`,
            title: `گزارش عدم انطباق کیفی: ${ncr.subject || ncr.title || ncr.discipline}${ncr.location ? ` (${ncr.location})` : ''}`,
            module: 'QUALITY_CONTROL',
            moduleLabel: DCC_MODULE_LABELS.QUALITY_CONTROL,
            documentType: 'NCR',
            documentTypeLabel: DCC_DOCTYPE_LABELS.NCR,
            discipline: ncr.discipline || 'کنترل کیفیت',
            revision: ncr.revision || 'Rev 00',
            documentDate: normDate(ncr.issueDate, defaultDate),
            registrationDate: normDate(ncr.issueDate, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: ncr.responsibleParty || ncr.contractor || 'پیمانکار',
            consultantName: ncr.issuedBy || 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: ncr.wbsCode,
            wbsTitle: ncr.wbsTitle,
            workflowHistory: resolveHistory(ncr),
            description: `شدت: ${ncr.severity || 'متوسط'} | مهلت رفع نقص: ${ncr.deadlineDate || '-'} | شرح: ${ncr.description || ''}${ncr.correctiveAction ? ` | اقدام اصلاحی: ${ncr.correctiveAction}` : ''}`,
            attachments: Array.isArray(ncr.attachments) ? ncr.attachments : [],
            tags: ['NCR', 'عدم انطباق', ncr.severity, ncr.discipline].filter(Boolean),
            sourceKey: 'hamyar_qc_ncrs',
            rawItem: ncr,
            ...gov,
          });
        });

        // 8. Quality Control: Lab Tests (`hamyar_qc_lab_tests`)
        const labTests = safeParse<any[]>('hamyar_qc_lab_tests', []);
        labTests.forEach((lab) => {
          const pId = String(lab.projectId || defaultProjId);
          const effCompliance =
            lab.employerComplianceStatus && lab.employerComplianceStatus !== 'PENDING'
              ? lab.employerComplianceStatus
              : lab.consultantComplianceStatus && lab.consultantComplianceStatus !== 'PENDING'
              ? lab.consultantComplianceStatus
              : lab.complianceStatus ||
                (lab.result === 'PASS' ? 'COMPLIANT' : lab.result === 'FAIL' ? 'NON_COMPLIANT' : 'PENDING');
          const fallbackSt =
            effCompliance === 'COMPLIANT'
              ? 'APPROVED_FINAL'
              : effCompliance === 'NON_COMPLIANT'
              ? 'REJECTED'
              : effCompliance === 'CONDITIONAL'
              ? 'CONDITIONAL'
              : 'DRAFT';
          const rawSt = mapApprovalStatusForCompare(lab.workflowStatus || lab.status || fallbackSt, lab.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, lab.isFinalFrozen);
          const gov = extractOrgGovernance(lab, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(lab, gov, lab.labName || 'آزمایشگاه مکانیک خاک و بتن');
          const sampleLoc = lab.sampleLocation || lab.sampleDescription || '';
          const batchNo = lab.batchOrLotNumber || lab.batchNumber || '-';
          const compLabel =
            effCompliance === 'COMPLIANT'
              ? 'منطبق (مورد تایید)'
              : effCompliance === 'NON_COMPLIANT'
              ? 'عدم انطباق (مردود)'
              : effCompliance === 'CONDITIONAL'
              ? 'تایید مشروط'
              : 'در انتظار بررسی';
          docs.push({
            id: `lab_${lab.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: lab.testNumber || `LAB-${lab.id}`,
            title: `شیت آزمایشگاه (${lab.testType || 'تست مقاومت'}): ${sampleLoc || lab.designSpecification || 'نمونه کارگاهی'}`,
            module: 'QUALITY_CONTROL',
            moduleLabel: DCC_MODULE_LABELS.QUALITY_CONTROL,
            documentType: 'LAB_TEST',
            documentTypeLabel: DCC_DOCTYPE_LABELS.LAB_TEST,
            discipline: lab.testType || 'مقاومت مصالح و ژئوتکنیک',
            revision: 'Rev 00',
            documentDate: normDate(lab.testDate || lab.samplingDate, defaultDate),
            registrationDate: normDate(lab.samplingDate, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: lab.contractor || 'پیمانکار',
            consultantName: lab.inspector || lab.approvedBy || 'مهندس ناظر',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: lab.wbsCode,
            workflowHistory: resolveHistory(lab),
            description: `محل نمونه‌برداری: ${sampleLoc || '-'} | پارت/بچ: ${batchNo} | مشخصه طرح: ${lab.designSpecification || '-'} | نتیجه آزمون: ${lab.resultValue || '-'} | وضعیت: ${compLabel}`,
            attachments: Array.isArray(lab.attachments) ? lab.attachments : [],
            tags: ['آزمایشگاه', lab.testType, compLabel].filter(Boolean),
            sourceKey: 'hamyar_qc_lab_tests',
            rawItem: lab,
            ...gov,
          });
        });

        // 8-B. Quality Control: Standard QC Checklists / ITP (`hamyar_qc_checklists`)
        const qcChecklists = safeParse<any[]>('hamyar_qc_checklists', []);
        qcChecklists.forEach((chk) => {
          const pId = String(chk.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(chk.workflowStatus || chk.status || WorkflowStatus.APPROVED_FINAL, chk.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, chk.isFinalFrozen);
          const gov = extractOrgGovernance(chk, usersById, getProjOrgs(pId), 'CONTRACTOR');
          docs.push({
            id: `chk_${chk.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: chk.code || chk.checklistNumber || `ITP-${chk.id}`,
            title: chk.title || chk.name || 'چک‌لیست استاندارد کنترل کیفیت (ITP)',
            module: 'QUALITY_CONTROL',
            moduleLabel: DCC_MODULE_LABELS.QUALITY_CONTROL,
            documentType: 'QC_CHECKLIST',
            documentTypeLabel: DCC_DOCTYPE_LABELS.QC_CHECKLIST,
            discipline: chk.discipline || 'کنترل کیفیت و بازرسی',
            revision: chk.revision || 'Rev 00',
            documentDate: normDate(chk.date || chk.createdAt, defaultDate),
            registrationDate: normDate(chk.createdAt || chk.date, defaultDate),
            authorName: chk.createdBy || 'تضمین کیفیت پروژه',
            contractorName: 'پیمانکار',
            consultantName: 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(chk),
            description: `شامل ${Array.isArray(chk.items) ? chk.items.length : 0} بند کنترلی استاندارد`,
            attachments: Array.isArray(chk.attachments) ? chk.attachments : [],
            tags: ['ITP', 'چک‌لیست کیفی', chk.discipline].filter(Boolean),
            sourceKey: 'hamyar_qc_checklists',
            rawItem: chk,
            ...gov,
          });
        });

        // 9. HSE: Work Permits (PTW), Incidents, Environmental, Periodic Reports, Plans, Safety NCRs, Certificates
        const hsePermits = safeParse<any[]>('hamyar_hse_work_permits', []);
        hsePermits.forEach((ptw) => {
          const pId = String(ptw.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(ptw.workflowStatus || ptw.status, ptw.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, ptw.isFinalFrozen);
          const gov = extractOrgGovernance(ptw, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(ptw, gov, ptw.safetyOfficer || ptw.contractorDcc || 'افسر ایمنی کارگاه');
          docs.push({
            id: `ptw_${ptw.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: ptw.permitNumber || `PTW-${ptw.id}`,
            title: `مجوز کار ایمنی: ${ptw.title || ptw.permitTypeLabel || ptw.permitType || 'پرمیت کارگاه'}${ptw.location ? ` (${ptw.location})` : ''}`,
            module: 'HSE',
            moduleLabel: DCC_MODULE_LABELS.HSE,
            documentType: 'WORK_PERMIT',
            documentTypeLabel: DCC_DOCTYPE_LABELS.WORK_PERMIT,
            discipline: 'ایمنی و حفاظت فنی',
            revision: 'Rev 00',
            documentDate: normDate(ptw.permitDate || ptw.startDate, defaultDate),
            registrationDate: normDate(ptw.permitDate || ptw.startDate, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: ptw.contractorName || ptw.contractor || 'پیمانکار',
            consultantName: ptw.supervisorName || ptw.supervisorConsultant || 'ناظر HSE مشاور',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: ptw.wbsCode,
            wbsTitle: ptw.wbsTitle,
            workflowHistory: resolveHistory(ptw),
            description: `${ptw.description ? `${ptw.description} | ` : ''}بازه اعتبار: ${ptw.startTime || ''} تا ${ptw.endTime || ''} | ریسک: ${ptw.riskLevel || 'متوسط'} | محدوده: ${ptw.location || ''}`,
            attachments: Array.isArray(ptw.attachments) ? ptw.attachments : [],
            tags: ['HSE', 'پرمیت کار', ptw.permitType, ptw.wbsCode].filter(Boolean),
            sourceKey: 'hamyar_hse_work_permits',
            rawItem: ptw,
            ...gov,
          });
        });

        const incidents = safeParse<any[]>('hamyar_hse_incidents', []);
        incidents.forEach((inc) => {
          const pId = String(inc.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(inc.workflowStatus || inc.status, inc.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, inc.isFinalFrozen);
          const gov = extractOrgGovernance(inc, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(inc, gov, inc.reportedBy || 'کارشناس HSE');
          docs.push({
            id: `inc_${inc.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: inc.incidentNumber || `INC-${inc.id}`,
            title: `گزارش حادثه / رویداد: ${inc.title || inc.incidentType}`,
            module: 'HSE',
            moduleLabel: DCC_MODULE_LABELS.HSE,
            documentType: 'INCIDENT_REPORT',
            documentTypeLabel: DCC_DOCTYPE_LABELS.INCIDENT_REPORT,
            discipline: 'ایمنی و مدیریت بحران',
            revision: 'Rev 00',
            documentDate: normDate(inc.incidentDate || inc.date, defaultDate),
            registrationDate: normDate(inc.incidentDate || inc.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: inc.contractor || 'پیمانکار',
            consultantName: inc.consultant || 'مشاور HSE',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: inc.wbsCode,
            wbsTitle: inc.wbsTitle,
            workflowHistory: resolveHistory(inc),
            description: `مکان حادثه: ${inc.exactLocation || inc.location || ''} | شدت: ${inc.severity || ''}${inc.description ? ` | شرح: ${inc.description}` : ''}`,
            attachments: Array.isArray(inc.attachments) ? inc.attachments : [],
            tags: ['HSE', 'حادثه', inc.severity, inc.wbsCode].filter(Boolean),
            sourceKey: 'hamyar_hse_incidents',
            rawItem: inc,
            ...gov,
          });
        });

        const envReports = safeParse<any[]>('hamyar_hse_environmental', []);
        envReports.forEach((env) => {
          const pId = String(env.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(env.workflowStatus || env.status, env.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, env.isFinalFrozen);
          const gov = extractOrgGovernance(env, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(env, gov, env.inspectorName || env.inspector || 'کارشناس محیط زیست');
          docs.push({
            id: `env_${env.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: env.reportNumber || `ENV-${env.id}`,
            title: `پایش زیست‌محیطی: ${env.title || 'بازرسی دوره‌ای محیط‌زیست'}${env.location ? ` (${env.location})` : ''}`,
            module: 'HSE',
            moduleLabel: DCC_MODULE_LABELS.HSE,
            documentType: 'ENVIRONMENTAL_REPORT',
            documentTypeLabel: DCC_DOCTYPE_LABELS.ENVIRONMENTAL_REPORT,
            discipline: 'محیط زیست کارگاه',
            revision: 'Rev 00',
            documentDate: normDate(env.reportDate || env.date, defaultDate),
            registrationDate: normDate(env.reportDate || env.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: env.contractor || 'پیمانکار',
            consultantName: env.consultant || 'مشاور',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(env),
            description: `${env.observations || env.findingsAndObservations || 'وضعیت انطباق جنبه‌های محیط‌زیستی در کارگاه و اکیپ‌ها'}${env.location ? ` | موقعیت: ${env.location}` : ''}`,
            attachments: Array.isArray(env.attachments) ? env.attachments : [],
            tags: ['محیط زیست', 'پایش', 'HSE'],
            sourceKey: 'hamyar_hse_environmental',
            rawItem: env,
            ...gov,
          });
        });

        const hseReports = safeParse<any[]>('hamyar_hse_periodic_reports', []);
        hseReports.forEach((rep) => {
          const pId = String(rep.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(rep.workflowStatus || rep.status, rep.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, rep.isFinalFrozen);
          const gov = extractOrgGovernance(rep, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(rep, gov, rep.preparedBy || 'مدیر HSE کارگاه');
          docs.push({
            id: `hse_rep_${rep.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: rep.reportNumber || `HSE-REP-${rep.id}`,
            title: `گزارش ادواری جامع HSE: ${rep.periodName || rep.title || 'دوره ماهیانه/هفتگی'}`,
            module: 'HSE',
            moduleLabel: DCC_MODULE_LABELS.HSE,
            documentType: 'HSE_PERIODIC_REPORT',
            documentTypeLabel: DCC_DOCTYPE_LABELS.HSE_PERIODIC_REPORT,
            discipline: 'مدیریت ایمنی و سلامت',
            revision: 'Rev 00',
            documentDate: normDate(rep.endDate || rep.periodEnd || rep.reportDate || rep.startDate, defaultDate),
            registrationDate: normDate(rep.reportDate || rep.startDate || rep.periodStart, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: rep.contractor || 'پیمانکار',
            consultantName: rep.consultant || 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(rep),
            description: `${rep.summary ? `${rep.summary} | ` : ''}نفر-ساعت کارکرد بدون حادثه: ${(rep.safeManHoursPeriod || rep.kpiStats?.safeManHours || rep.safeManHours || 0).toLocaleString('fa-IR')} ساعت`,
            attachments: Array.isArray(rep.attachments) ? rep.attachments : [],
            tags: ['HSE', 'گزارش ادواری', 'شاخص‌های ایمنی'],
            sourceKey: 'hamyar_hse_periodic_reports',
            rawItem: rep,
            ...gov,
          });
        });

        const hsePlans = safeParse<any[]>('hamyar_hse_plans', []);
        hsePlans.forEach((plan) => {
          const pId = String(plan.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(plan.workflowStatus || plan.status, plan.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, plan.isFinalFrozen);
          const gov = extractOrgGovernance(plan, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(plan, gov, plan.author || 'سرپرست ایمنی');
          docs.push({
            id: `hse_plan_${plan.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: plan.planNumber || `HSE-PLAN-${plan.id}`,
            title: plan.title || 'برنامه جامع سلامت، ایمنی و محیط زیست (HSE Plan)',
            module: 'HSE',
            moduleLabel: DCC_MODULE_LABELS.HSE,
            documentType: 'HSE_PLAN',
            documentTypeLabel: DCC_DOCTYPE_LABELS.HSE_PLAN,
            discipline: 'طرح ایمنی و بهداشت',
            revision: plan.version || plan.revision || 'Rev 00',
            documentDate: normDate(plan.effectiveDate || plan.revisionDate, defaultDate),
            registrationDate: normDate(plan.effectiveDate || plan.revisionDate, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: plan.contractor || 'پیمانکار',
            consultantName: plan.consultant || 'مشاور',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(plan),
            description: plan.policyStatement || 'شامل اهداف کیفی، خط‌مشی ایمنی، ماتریس شناسایی خطرات و کنترل ریسک‌ها',
            attachments: Array.isArray(plan.attachments) ? plan.attachments : [],
            tags: ['HSE Plan', 'برنامه ایمنی', 'خط‌مشی'],
            sourceKey: 'hamyar_hse_plans',
            rawItem: plan,
            ...gov,
          });
        });

        const hseNcrs = safeParse<any[]>('hamyar_hse_ncrs', []);
        hseNcrs.forEach((hn) => {
          const pId = String(hn.projectId || defaultProjId);
          const fallback = hn.status === 'CLOSED' ? 'APPROVED_FINAL' : hn.workflowStatus || hn.status || 'IN_REVIEW';
          const rawSt = mapApprovalStatusForCompare(fallback, hn.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, hn.isFinalFrozen);
          const gov = extractOrgGovernance(hn, usersById, getProjOrgs(pId), 'CONSULTANT');
          const creatorInfo = resolveCreatorDisplay(hn, gov, hn.issuedBy || 'افسر ارشد HSE');
          docs.push({
            id: `hse_ncr_${hn.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: hn.ncrNumber || `HSE-NCR-${hn.id}`,
            title: `${hn.stopWorkOrderIssued ? 'دستور توقف کار (SWO): ' : 'اخطار ایمنی ماده ۲۱: '}${hn.title}`,
            module: 'HSE',
            moduleLabel: DCC_MODULE_LABELS.HSE,
            documentType: 'HSE_NCR_SWO',
            documentTypeLabel: DCC_DOCTYPE_LABELS.HSE_NCR_SWO,
            discipline: 'ایمنی و حفاظت کارگاه (مبحث ۱۲)',
            revision: 'Rev 00',
            documentDate: normDate(hn.date, defaultDate),
            registrationDate: normDate(hn.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: 'پیمانکار',
            consultantName: 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: hn.wbsCode,
            workflowHistory: resolveHistory(hn),
            description: `موقعیت: ${hn.location || ''} | اقدام اصلاحی: ${hn.correctiveActionRequired || ''}`,
            attachments: Array.isArray(hn.attachments) ? hn.attachments : [],
            tags: ['اخطار ماده ۲۱', hn.stopWorkOrderIssued ? 'SWO' : 'NCR ایمنی', hn.wbsCode].filter(Boolean),
            sourceKey: 'hamyar_hse_ncrs',
            rawItem: hn,
            ...gov,
          });
        });

        const hseCerts = safeParse<any[]>('hamyar_hse_certificates', []);
        hseCerts.forEach((hc) => {
          const pId = String(hc.projectId || defaultProjId);
          const certSt =
            hc.status === 'VALID'
              ? 'VALID'
              : hc.status === 'EXPIRING_SOON'
              ? 'EXPIRING_SOON'
              : hc.status === 'EXPIRED'
              ? 'EXPIRED'
              : hc.workflowStatus || hc.status || 'VALID';
          const statusInfo = DccService.resolveStatusInfo(certSt, hc.isFinalFrozen);
          const gov = extractOrgGovernance(hc, usersById, getProjOrgs(pId), 'CONTRACTOR');
          docs.push({
            id: `hse_cert_${hc.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: hc.certNumber || `CERT-${hc.id}`,
            title: `گواهی سلامت فنی / طب کار: ${hc.subjectName}`,
            module: 'HSE',
            moduleLabel: DCC_MODULE_LABELS.HSE,
            documentType: 'HSE_CERTIFICATE',
            documentTypeLabel: DCC_DOCTYPE_LABELS.HSE_CERTIFICATE,
            discipline: 'بازرسی فنی تجهیزات و طب کار (ماده ۹۲)',
            revision: 'Rev 00',
            documentDate: normDate(hc.issueDate, defaultDate),
            registrationDate: normDate(hc.issueDate, defaultDate),
            authorName: hc.issuerOrganization || 'شرکت بازرسی فنی شخص ثالث',
            contractorName: 'پیمانکار',
            consultantName: 'دستگاه نظارت',
            status: certSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(hc),
            description: `مرجع صادرکننده: ${hc.issuerOrganization || ''} | تاریخ انقضا: ${hc.expiryDate || ''}`,
            attachments: Array.isArray(hc.attachments) ? hc.attachments : [],
            tags: ['گواهی فنی', 'طب کار ماده ۹۲', hc.subjectName].filter(Boolean),
            sourceKey: 'hamyar_hse_certificates',
            rawItem: hc,
            ...gov,
          });
        });

        // 10. Planning: Delay Claims, Loss Claims, Legacy Reports, Planning V2 Snapshots & Dossiers
        const delayClaims = mergeById(
          safeParse<any[]>('hamyar_delay_claims', []),
          safeParse<any[]>('delay_claims_list', []),
        );
        const claimSeenIds = new Set<string>();
        delayClaims.forEach((dc) => {
          claimSeenIds.add(String(dc.id));
          const pId = String(dc.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(dc.workflowStatus || dc.status, dc.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, dc.isFinalFrozen);
          const gov = extractOrgGovernance(dc, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(dc, gov, dc.preparedBy || 'کارشناس برنامه‌ریزی و ادعا');
          docs.push({
            id: `dc_${dc.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: dc.claimNumber || `CLAIM-DEL-${dc.id}`,
            title: dc.claimTitle || dc.title || `لایحه تاخیرات دوره ${dc.periodTitle || ''}`,
            module: 'PLANNING',
            moduleLabel: DCC_MODULE_LABELS.PLANNING,
            documentType: 'DELAY_CLAIM',
            documentTypeLabel: DCC_DOCTYPE_LABELS.DELAY_CLAIM,
            discipline: 'برنامه‌ریزی و امور قراردادها',
            revision: dc.revision || 'Rev 00',
            documentDate: normDate(dc.claimDate || dc.endDate, defaultDate),
            registrationDate: normDate(dc.claimDate, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: dc.contractor || 'پیمانکار',
            consultantName: dc.consultant || 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(dc),
            description: `میزان تاخیر مجاز درخواستی: ${dc.requestedExtensionDays || dc.totalNetJustifiedDays || 0} روز تقویمی`,
            attachments: Array.isArray(dc.attachments) ? dc.attachments : [],
            tags: ['لایحه تاخیرات', 'بخشنامه ۵۰۹۰', 'ادعا', 'تمدید پیمان'],
            sourceKey: 'hamyar_delay_claims',
            rawItem: dc,
            ...gov,
          });
        });

        const lossClaims = mergeById(
          safeParse<any[]>('hamyar_loss_claims', []),
          safeParse<any[]>('loss_claims_list', []),
        );
        lossClaims.forEach((lc) => {
          claimSeenIds.add(String(lc.id));
          const pId = String(lc.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(lc.workflowStatus || lc.status, lc.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, lc.isFinalFrozen);
          const gov = extractOrgGovernance(lc, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(lc, gov, lc.preparedBy || 'کارشناس ادعا و امور قراردادها');
          docs.push({
            id: `lc_${lc.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: lc.claimNumber || `CLAIM-LOSS-${lc.id}`,
            title: lc.claimTitle || lc.title || `لایحه ادعای ضرر و زیان دوره ${lc.periodTitle || ''}`,
            module: 'PLANNING',
            moduleLabel: DCC_MODULE_LABELS.PLANNING,
            documentType: 'LOSS_CLAIM',
            documentTypeLabel: DCC_DOCTYPE_LABELS.LOSS_CLAIM,
            discipline: 'امور حقوقی و مالی پیمان',
            revision: lc.revision || 'Rev 00',
            documentDate: normDate(lc.claimDate || lc.endDate, defaultDate),
            registrationDate: normDate(lc.claimDate, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: lc.contractor || 'پیمانکار',
            consultantName: lc.consultant || 'مشاور',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(lc),
            description: `مبلغ خسارت مطالبه شده: ${(lc.totalClaimAmount || lc.financialAmount || 0).toLocaleString('fa-IR')} ریال`,
            attachments: Array.isArray(lc.attachments) ? lc.attachments : [],
            tags: ['ضرر و زیان', 'ادعا', 'خسارت تعلیق'],
            sourceKey: 'hamyar_loss_claims',
            rawItem: lc,
            ...gov,
          });
        });

        const progReports = safeParse<any[]>('hamyar_planning_reports', []);
        const snapshotSeenIds = new Set<string>();
        progReports.forEach((pr) => {
          snapshotSeenIds.add(String(pr.id));
          const pId = String(pr.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(pr.workflowStatus || pr.status, pr.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, pr.isFinalFrozen);
          const gov = extractOrgGovernance(pr, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(pr, gov, pr.reporter || 'مدیر برنامه‌ریزی و کنترل پروژه');
          docs.push({
            id: `pr_${pr.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: pr.reportNumber || `PROG-${pr.id}`,
            title: pr.title || `گزارش پیشرفت فیزیکی دوره ${pr.periodTitle || ''}`,
            module: 'PLANNING',
            moduleLabel: DCC_MODULE_LABELS.PLANNING,
            documentType: 'PROGRESS_REPORT',
            documentTypeLabel: DCC_DOCTYPE_LABELS.PROGRESS_REPORT,
            discipline: 'کنترل پروژه و EVM',
            revision: 'Rev 00',
            documentDate: normDate(pr.reportDate || pr.date, defaultDate),
            registrationDate: normDate(pr.reportDate || pr.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: pr.contractor || 'پیمانکار',
            consultantName: pr.consultant || 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(pr),
            description: `پیشرفت واقعی: ${pr.actualProgress || 0}% | پیشرفت برنامه‌ای: ${pr.plannedProgress || 0}%`,
            attachments: Array.isArray(pr.attachments) ? pr.attachments : [],
            tags: ['پیشرفت فیزیکی', 'EVM', 'برنامه‌ریزی'],
            sourceKey: 'hamyar_planning_reports',
            rawItem: pr,
            ...gov,
          });
        });

        // Planning V2 Workspace Snapshots & Claim Dossiers
        projects.forEach((proj) => {
          try {
            const pIdStr = String(proj.id);
            const ws = PlanningV2Store.loadWorkspace(pIdStr);
            (ws.snapshots || []).forEach((snap: any) => {
              if (!snap || snapshotSeenIds.has(String(snap.id))) return;
              snapshotSeenIds.add(String(snap.id));
              const rawSt = mapApprovalStatusForCompare(snap.workflowStatus || snap.status, snap.isFinalFrozen);
              const statusInfo = DccService.resolveStatusInfo(rawSt, snap.isFinalFrozen);
              const gov = extractOrgGovernance(snap, usersById, getProjOrgs(pIdStr), 'CONTRACTOR');
              const creatorInfo = resolveCreatorDisplay(snap, gov, snap.authorName || 'مهندس برنامه‌ریزی و کنترل پروژه');
              docs.push({
                id: `snp_${snap.id}`,
                projectId: pIdStr,
                projectName: proj.title || DccService.getProjectName(pIdStr, projects),
                documentNumber: snap.snapshotNumber || `SNP-${snap.id}`,
                title: snap.title || `پایش دوره‌ای پروژه (${snap.reportingPeriod || snap.snapshotDate || ''})`,
                module: 'PLANNING',
                moduleLabel: DCC_MODULE_LABELS.PLANNING,
                documentType: 'PLANNING_SNAPSHOT',
                documentTypeLabel: DCC_DOCTYPE_LABELS.PLANNING_SNAPSHOT,
                discipline: 'کنترل پروژه (EVM / CPM)',
                revision: 'Rev 00',
                documentDate: normDate(snap.snapshotDate || snap.endDate, defaultDate),
                registrationDate: normDate(snap.createdAt || snap.snapshotDate, defaultDate),
                authorName: creatorInfo.authorName,
                authorRole: creatorInfo.authorRole,
                contractorName: proj.contractorName || 'پیمانکار',
                consultantName: proj.consultantName || 'دستگاه نظارت',
                status: rawSt,
                statusLabel: statusInfo.label,
                statusBadgeColor: statusInfo.badgeColor,
                workflowHistory: resolveHistory(snap),
                description: `پیشرفت برنامه‌ای: ${Number(snap.plannedPhysicalPercent || 0).toFixed(1)}% | پیشرفت واقعی: ${Number(snap.actualPhysicalPercent || 0).toFixed(1)}%`,
                attachments: Array.isArray(snap.attachments) ? snap.attachments : [],
                tags: ['پایش پیشرفت', 'Planning V2', 'EVM'],
                sourceKey: 'hamyar_planning_reports',
                rawItem: snap,
                ...gov,
              });
            });
            (ws.claims || []).forEach((cd: any) => {
              if (!cd || claimSeenIds.has(String(cd.id))) return;
              claimSeenIds.add(String(cd.id));
              const isLoss = cd.claimKind === 'FINANCIAL_LOSS';
              const rawSt = mapApprovalStatusForCompare(cd.workflowStatus || cd.status, cd.isFinalFrozen);
              const statusInfo = DccService.resolveStatusInfo(rawSt, cd.isFinalFrozen);
              const gov = extractOrgGovernance(cd, usersById, getProjOrgs(pIdStr), 'CONTRACTOR');
              const creatorInfo = resolveCreatorDisplay(cd, gov, cd.authorName || 'کارشناس ادعا');
              docs.push({
                id: `${isLoss ? 'lc' : 'dc'}_${cd.id}`,
                projectId: pIdStr,
                projectName: proj.title || DccService.getProjectName(pIdStr, projects),
                documentNumber: cd.claimNumber || `${isLoss ? 'LOSS' : 'EOT'}-${cd.id}`,
                title: cd.title || (isLoss ? 'لایحه ضرر و زیان' : 'لایحه تمدید مدت پیمان (EOT)'),
                module: 'PLANNING',
                moduleLabel: DCC_MODULE_LABELS.PLANNING,
                documentType: isLoss ? 'LOSS_CLAIM' : 'DELAY_CLAIM',
                documentTypeLabel: isLoss ? DCC_DOCTYPE_LABELS.LOSS_CLAIM : DCC_DOCTYPE_LABELS.DELAY_CLAIM,
                discipline: 'ادعاهای پیمانی و زمان‌بندی',
                revision: 'Rev 00',
                documentDate: normDate(cd.endDate || cd.createdAt, defaultDate),
                registrationDate: normDate(cd.createdAt || cd.startDate, defaultDate),
                authorName: creatorInfo.authorName,
                authorRole: creatorInfo.authorRole,
                contractorName: proj.contractorName || 'پیمانکار',
                consultantName: proj.consultantName || 'مهندسین مشاور',
                status: rawSt,
                statusLabel: statusInfo.label,
                statusBadgeColor: statusInfo.badgeColor,
                workflowHistory: resolveHistory(cd),
                description: isLoss
                  ? `ادعای مالی: ${Number(cd.financialAmount || 0).toLocaleString('fa-IR')} ریال`
                  : `تمدید مجاز خالص: ${cd.totalNetJustifiedDays || 0} روز`,
                attachments: Array.isArray(cd.attachments) ? cd.attachments : [],
                tags: ['ادعا', isLoss ? 'ضرر و زیان' : 'تاخیرات EOT'],
                sourceKey: isLoss ? 'hamyar_loss_claims' : 'hamyar_delay_claims',
                rawItem: cd,
                ...gov,
              });
            });
          } catch {
            // Skip malformed V2 workspace gracefully
          }
        });

        // 11. Execution: Daily Reports (`hamyar_daily_reports`)
        const dailyReports = safeParse<any[]>('hamyar_daily_reports', []);
        dailyReports.forEach((dr) => {
          const pId = String(dr.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(dr.workflowStatus || dr.status, dr.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, dr.isFinalFrozen);
          const gov = extractOrgGovernance(dr, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(dr, gov, dr.reporter || dr.author || 'سرپرست کارگاه');
          const workersCount =
            Number(dr.totalWorkers || 0) ||
            (Array.isArray(dr.manpower)
              ? dr.manpower.reduce((sum: number, mp: any) => sum + Number(mp?.count || 0), 0)
              : 0);
          const workItemsCount = Array.isArray(dr.workItems) ? dr.workItems.length : 0;
          const weatherLabel = dr.weather || dr.weatherCondition || 'عادی';
          const drNotes = String(dr.generalNotes || dr.description || '').trim();
          docs.push({
            id: `daily_${dr.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: dr.reportNumber ? `DAILY-${dr.reportNumber}` : `DAILY-${dr.id}`,
            title: `گزارش روزانه کارگاه مورخ ${dr.date || ''}${drNotes ? ` — ${drNotes.slice(0, 60)}` : ''}`,
            module: 'EXECUTION',
            moduleLabel: DCC_MODULE_LABELS.EXECUTION,
            documentType: 'DAILY_REPORT',
            documentTypeLabel: DCC_DOCTYPE_LABELS.DAILY_REPORT,
            discipline: 'اجرا و عملیات کارگاهی',
            revision: 'Rev 00',
            documentDate: normDate(dr.date, defaultDate),
            registrationDate: normDate(dr.createdAt || dr.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: dr.contractor || 'شرکت پیمانکار',
            consultantName: dr.consultant || 'ناظر مقیم',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(dr),
            description: `وضعیت جوی: ${weatherLabel} | نفرات: ${workersCount} نفر | فعالیت‌های اجرایی: ${workItemsCount} مورد${drNotes ? ` | توضیحات: ${drNotes}` : ''}`,
            attachments: Array.isArray(dr.attachments) ? dr.attachments : [],
            tags: ['گزارش روزانه', 'اجرا', 'کارگاه'],
            sourceKey: 'hamyar_daily_reports',
            rawItem: dr,
            ...gov,
          });
        });

        // 12. Communications: Official Letters & Project Meetings
        const letters = mergeById(
          safeParse<any[]>('hamyar_official_letters', []),
          safeParse<any[]>('hamyar_communications_letters', []),
        );
        letters.forEach((letItem) => {
          const pId = String(letItem.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(letItem.workflowStatus || letItem.status, letItem.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, letItem.isFinalFrozen);
          const gov = extractOrgGovernance(letItem, usersById, getProjOrgs(pId), 'SESSION');
          const creatorInfo = resolveCreatorDisplay(letItem, gov, letItem.sender || letItem.senderName || 'دبیرخانه پروژه');
          docs.push({
            id: `let_${letItem.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: letItem.letterNumber || `LET-${letItem.id}`,
            title: letItem.subject || 'نامه اداری بدون موضوع',
            module: 'COMMUNICATIONS',
            moduleLabel: DCC_MODULE_LABELS.COMMUNICATIONS,
            documentType: 'OFFICIAL_LETTER',
            documentTypeLabel: DCC_DOCTYPE_LABELS.OFFICIAL_LETTER,
            discipline: 'مکاتبات اداری و حقوقی',
            revision: 'Rev 00',
            documentDate: normDate(letItem.date, defaultDate),
            registrationDate: normDate(letItem.createdAt || letItem.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: letItem.contractor || 'پیمانکار',
            consultantName: letItem.receiver || letItem.receiverName || 'گیرنده نامه',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(letItem),
            description: `فرستنده: ${letItem.sender || letItem.senderName || '-'} | گیرنده: ${letItem.receiver || letItem.receiverName || '-'}`,
            attachments: Array.isArray(letItem.attachments) ? letItem.attachments : [],
            tags: ['مکاتبات', 'نامه رسمی', letItem.classification || 'عادی'].filter(Boolean),
            sourceKey: 'hamyar_official_letters',
            rawItem: letItem,
            senderOrgId: letItem.senderOrgId,
            receiverOrgId: letItem.receiverOrgId,
            transcripts: Array.isArray(letItem.transcripts) ? letItem.transcripts : undefined,
            ...gov,
          });
        });

        const meetings = mergeById(
          safeParse<any[]>('hamyar_communications_meetings', []),
          safeParse<any[]>('hamyar_meetings', []),
        );
        meetings.forEach((mt) => {
          const pId = String(mt.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(mt.workflowStatus || mt.status, mt.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, mt.isFinalFrozen);
          const gov = extractOrgGovernance(mt, usersById, getProjOrgs(pId), 'SESSION');
          const creatorInfo = resolveCreatorDisplay(mt, gov, mt.recordedBy || mt.organizer || 'دبیر جلسه');
          docs.push({
            id: `mtg_${mt.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: mt.sessionNumber || mt.minuteNumber || `MTG-${mt.id}`,
            title: mt.title || mt.subject || 'صورت‌جلسه نشست فنی پروژه',
            module: 'COMMUNICATIONS',
            moduleLabel: DCC_MODULE_LABELS.COMMUNICATIONS,
            documentType: 'MEETING_MINUTE',
            documentTypeLabel: DCC_DOCTYPE_LABELS.MEETING_MINUTE,
            discipline: 'مکاتبات و جلسات پروژه',
            revision: 'Rev 00',
            documentDate: normDate(mt.date, defaultDate),
            registrationDate: normDate(mt.createdAt || mt.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: 'پیمانکار',
            consultantName: 'مشاور',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(mt),
            description: `تعداد مصوبات: ${Array.isArray(mt.decisions) ? mt.decisions.length : 0} بند | مکان: ${mt.location || 'دفتر کارگاه'}`,
            attachments: Array.isArray(mt.attachments) ? mt.attachments : [],
            tags: ['صورت‌جلسه جلسه', 'مصوبات'].filter(Boolean),
            sourceKey: 'hamyar_communications_meetings',
            rawItem: mt,
            ...gov,
          });
        });

        // 13. Contracts & Projects: Main Contracts (قراردادهای اصلی)
        projects.forEach((proj) => {
          const pId = String(proj.id);
          docs.push({
            id: `proj_contract_${proj.id}`,
            projectId: pId,
            projectName: proj.title || 'پروژه پیمان',
            documentNumber: proj.contractNumber || `CTR-${proj.id}`,
            title: `موافقت‌نامه و پیمان اصلی: ${proj.title}`,
            module: 'CONTRACTS',
            moduleLabel: DCC_MODULE_LABELS.CONTRACTS,
            documentType: 'CONTRACT',
            documentTypeLabel: DCC_DOCTYPE_LABELS.CONTRACT,
            discipline: 'حقوقی و پیمان',
            revision: 'Rev 00',
            documentDate: normDate(proj.startDate, defaultDate),
            registrationDate: normDate(proj.startDate, defaultDate),
            authorName: proj.employerName || 'کارفرما',
            contractorName: proj.contractorName || 'پیمانکار اصلی',
            consultantName: proj.consultantName || 'مهندسین مشاور',
            status: 'APPROVED_FINAL',
            statusLabel: 'ابلاغ شده و معتبر',
            statusBadgeColor:
              'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800',
            workflowHistory: [
              {
                id: `ev_${proj.id}`,
                action: 'FINAL_APPROVE',
                fromStatus: WorkflowStatus.DRAFT,
                toStatus: WorkflowStatus.APPROVED_FINAL,
                actorUserId: 'admin',
                actorName: proj.employerName || 'کارفرما',
                timestamp: 0,
                comment: 'انعقاد قرارداد و ابلاغ شروع عملیات پیمان',
              },
            ],
            description: `مبلغ اولیه پیمان: ${(proj.initialBudget || 0).toLocaleString('fa-IR')} ریال`,
            attachments: [],
            tags: ['قرارداد', 'موافقت‌نامه', 'پیمان اصلی'],
            sourceKey: 'hamyar_projects',
            rawItem: proj,
            isFinalFrozen: true,
          });
        });

        // 14. Technical Office: Drawings (`hamyar_drawings`), Adjustments (`hamyar_adjustments`)
        const drawings = safeParse<any[]>(DCC_DRAWINGS_KEY, []);
        drawings.forEach((dwg) => {
          const pId = String(dwg.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(dwg.workflowStatus || dwg.status, dwg.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, dwg.isFinalFrozen);
          const gov = extractOrgGovernance(dwg, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(dwg, gov, dwg.authorName || dwg.designer || dwg.author || 'واحد طراحی و دفتر فنی');
          const rawDocType = String(dwg.documentType || dwg.type || '').toUpperCase();
          let docType: DccDocumentType = 'SHOP_DRAWING';
          if (rawDocType === 'AS_BUILT' || String(dwg.title || '').includes('چون‌ساخت')) docType = 'AS_BUILT';
          else if (rawDocType === 'SUBMITTAL') docType = 'SUBMITTAL';
          else if (rawDocType === 'SPECIFICATION') docType = 'SPECIFICATION';
          else if (rawDocType === 'OTHER') docType = 'OTHER';

          docs.push({
            id: `dwg_${dwg.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: dwg.drawingNumber || dwg.code || dwg.number || `DWG-${dwg.id}`,
            title: dwg.title || 'نقشه کارگاهی / مدرک مهندسی',
            module: 'TECHNICAL_OFFICE',
            moduleLabel: DCC_MODULE_LABELS.TECHNICAL_OFFICE,
            documentType: docType,
            documentTypeLabel: DCC_DOCTYPE_LABELS[docType],
            discipline: dwg.discipline || 'سازه و ابنیه',
            revision: dwg.revision || 'Rev 00',
            documentDate: normDate(dwg.documentDate || dwg.date || dwg.issueDate, defaultDate),
            registrationDate: normDate(dwg.registrationDate || dwg.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: 'پیمانکار',
            consultantName: 'مهندسین مشاور',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: dwg.wbsCode,
            wbsTitle: dwg.wbsTitle,
            transmittalNumber: dwg.transmittalNumber,
            reviewCode: dwg.reviewCode,
            slaAllowedDays: dwg.slaAllowedDays || 14,
            workflowHistory: resolveHistory(dwg),
            description: dwg.description || `نقشه مهندسی دیسیپلین ${dwg.discipline || 'سازه'}`,
            attachments: Array.isArray(dwg.attachments) ? dwg.attachments : [],
            tags: Array.isArray(dwg.tags) ? dwg.tags : ['نقشه', docType, dwg.discipline].filter(Boolean),
            sourceKey: DCC_DRAWINGS_KEY,
            rawItem: dwg,
            ...gov,
          });
        });

        const adjustments = safeParse<any[]>('hamyar_adjustments', []);
        adjustments.forEach((adj) => {
          const pId = String(adj.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(adj.workflowStatus || adj.status, adj.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, adj.isFinalFrozen);
          const gov = extractOrgGovernance(adj, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(adj, gov, 'سرپرست دفتر فنی');
          docs.push({
            id: `adj_${adj.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: adj.number ? `ADJ-${adj.number}` : `ADJ-${adj.id}`,
            title: adj.title || adj.description || `صورت‌وضعیت تعدیل آحاد بها شماره ${adj.number || ''}`,
            module: 'TECHNICAL_OFFICE',
            moduleLabel: DCC_MODULE_LABELS.TECHNICAL_OFFICE,
            documentType: 'ADJUSTMENT',
            documentTypeLabel: DCC_DOCTYPE_LABELS.ADJUSTMENT,
            discipline: 'تعدیل و شاخص‌های فصلی (بخشنامه ۱۷۳۰)',
            revision: 'Rev 00',
            documentDate: normDate(adj.date, defaultDate),
            registrationDate: normDate(adj.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: 'پیمانکار',
            consultantName: 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(adj),
            description: adj.description || `تعدیل دوره بر اساس شاخص‌های سازمان برنامه و بودجه`,
            attachments: Array.isArray(adj.attachments) ? adj.attachments : [],
            tags: ['تعدیل', 'شاخص فصلی', 'دفتر فنی'],
            sourceKey: 'hamyar_adjustments',
            rawItem: adj,
            ...gov,
          });
        });

        // 15. Materials & Procurement: MRS (`hamyar_mrs`), MIV (`hamyar_mivs`/`hamyar_miv`), MRV (`hamyar_mrvs`)
        const mrsList = safeParse<any[]>('hamyar_mrs', []);
        mrsList.forEach((mrs) => {
          const pId = String(mrs.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(mrs.workflowStatus || mrs.status, mrs.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, mrs.isFinalFrozen);
          const gov = extractOrgGovernance(mrs, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(mrs, gov, mrs.requestedBy || mrs.receiver || 'سرپرست تدارکات / انبار');
          const firstMrsItemNames =
            Array.isArray(mrs.items) && mrs.items.length > 0
              ? mrs.items.map((it: any) => it.materialName).filter(Boolean).join('، ')
              : '';
          const mrsItemsSummary =
            Array.isArray(mrs.items) && mrs.items.length > 0
              ? mrs.items
                  .map((it: any) => `${it.materialName || 'کالا'} (${it.quantity || 0} ${it.unit || ''})`)
                  .join('، ')
              : `${mrs.quantity || ''} ${mrs.unit || ''}`.trim();
          docs.push({
            id: `mrs_${mrs.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: mrs.serialNumber || mrs.mrsNumber || mrs.number || `MRS-${mrs.id}`,
            title: `رسید ورود مصالح (MRS): ${mrs.materialName || firstMrsItemNames || mrs.description || mrs.title || mrs.supplierName || 'محموله کارگاهی'}`,
            module: 'TECHNICAL_OFFICE',
            moduleLabel: DCC_MODULE_LABELS.TECHNICAL_OFFICE,
            documentType: 'MRS',
            documentTypeLabel: DCC_DOCTYPE_LABELS.MRS,
            discipline: 'تدارکات، انبار و کنترل کیفی مصالح',
            revision: 'Rev 00',
            documentDate: normDate(mrs.entryDate || mrs.requestDate || mrs.date, defaultDate),
            registrationDate: normDate(mrs.entryDate || mrs.requestDate || mrs.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: 'پیمانکار',
            consultantName: 'کنترل کیفیت مشاور',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: mrs.wbsCode,
            workflowHistory: resolveHistory(mrs),
            description: `${mrs.supplierName ? `تامین‌کننده: ${mrs.supplierName} | ` : ''}اقلام: ${mrsItemsSummary || '-'} | وضعیت QC: ${mrs.qcStatus || 'در بررسی'}${mrs.description ? ` | شرح: ${mrs.description}` : ''}`,
            attachments: Array.isArray(mrs.attachments) ? mrs.attachments : [],
            tags: ['MRS', 'مصالح', mrs.materialName || firstMrsItemNames].filter(Boolean),
            sourceKey: 'hamyar_mrs',
            rawItem: mrs,
            ...gov,
          });
        });

        const mivList = mergeById(safeParse<any[]>('hamyar_mivs', []), safeParse<any[]>('hamyar_miv', []));
        mivList.forEach((miv) => {
          const pId = String(miv.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(miv.workflowStatus || miv.status || WorkflowStatus.APPROVED_FINAL, miv.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, miv.isFinalFrozen);
          const gov = extractOrgGovernance(miv, usersById, getProjOrgs(pId), 'CONTRACTOR');
          const creatorInfo = resolveCreatorDisplay(miv, gov, miv.issuedBy || miv.requestedBy || 'رئیس انبار کارگاه');
          const firstItemName =
            Array.isArray(miv.items) && miv.items.length > 0
              ? miv.items.map((it: any) => it.materialName).filter(Boolean).join('، ')
              : '';
          docs.push({
            id: `miv_${miv.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: miv.serialNumber || miv.mivNumber || miv.number || `MIV-${miv.id}`,
            title: `حواله خروج و مصرف انبار (MIV): ${miv.materialName || firstItemName || miv.description || miv.title || ''}`,
            module: 'TECHNICAL_OFFICE',
            moduleLabel: DCC_MODULE_LABELS.TECHNICAL_OFFICE,
            documentType: 'MIV',
            documentTypeLabel: DCC_DOCTYPE_LABELS.MIV,
            discipline: 'انبار کارگاه و کنترل مصرف',
            revision: 'Rev 00',
            documentDate: normDate(miv.issueDate || miv.date, defaultDate),
            registrationDate: normDate(miv.issueDate || miv.date, defaultDate),
            authorName: creatorInfo.authorName,
            authorRole: creatorInfo.authorRole,
            contractorName: miv.subcontractor || miv.requestedBy || 'پیمانکار جزء مصرف‌کننده',
            consultantName: 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: miv.wbsCode || miv.targetWbsCode,
            workflowHistory: resolveHistory(miv),
            description: `محل مصرف: ${miv.zone || miv.location || 'کارگاه'} | تحویل‌گیرنده: ${miv.receiver || miv.requestedBy || ''}${miv.description ? ` | شرح: ${miv.description}` : ''}`,
            attachments: Array.isArray(miv.attachments) ? miv.attachments : [],
            tags: ['MIV', 'حواله انبار', miv.materialName || firstItemName].filter(Boolean),
            sourceKey: 'hamyar_mivs',
            rawItem: miv,
            ...gov,
          });
        });

        const mrvList = safeParse<any[]>('hamyar_mrvs', []);
        mrvList.forEach((mrv) => {
          const pId = String(mrv.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(mrv.workflowStatus || mrv.status || WorkflowStatus.APPROVED_FINAL, mrv.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, mrv.isFinalFrozen);
          const gov = extractOrgGovernance(mrv, usersById, getProjOrgs(pId), 'CONTRACTOR');
          docs.push({
            id: `mrv_${mrv.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: mrv.serialNumber || mrv.number || `MRV-${mrv.id}`,
            title: `برگشت مصالح به انبار (MRV): ${mrv.materialName || mrv.title || ''}`,
            module: 'TECHNICAL_OFFICE',
            moduleLabel: DCC_MODULE_LABELS.TECHNICAL_OFFICE,
            documentType: 'MRV',
            documentTypeLabel: DCC_DOCTYPE_LABELS.MRV,
            discipline: 'انبار کارگاه',
            revision: 'Rev 00',
            documentDate: normDate(mrv.date, defaultDate),
            registrationDate: normDate(mrv.date, defaultDate),
            authorName: mrv.returnedBy || 'سرپرست کارگاه',
            contractorName: 'پیمانکار',
            consultantName: 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(mrv),
            description: mrv.reason || 'سند برگشت مصالح مازاد به انبار کارگاه',
            attachments: Array.isArray(mrv.attachments) ? mrv.attachments : [],
            tags: ['MRV', 'برگشت مصالح'],
            sourceKey: 'hamyar_mrvs',
            rawItem: mrv,
            ...gov,
          });
        });

        // 16. Subcontracts (`hamyar_cbs_contracts` - excluding main project contracts already represented in section 13) & Schedule Replans (`hamyar_project_replans`)
        const mainProjectIds = new Set(projects.map((p) => String(p.id)));
        const subcontracts = safeParse<any[]>('hamyar_cbs_contracts', []);
        subcontracts.forEach((sc) => {
          const pId = String(sc.projectId || defaultProjId);
          // Skip main project contracts (mirrored 1-to-1 in hamyar_cbs_contracts) so they don't appear as duplicate "پیمان جزء" entries
          if (
            mainProjectIds.has(pId) &&
            (String(sc.id) === `con-${pId}` ||
              String(sc.id) === `con_${pId}` ||
              sc.type === 'UNIT_PRICE' ||
              sc.type === 'LUMP_SUM' ||
              sc.type === 'COST_PLUS' ||
              sc.type === 'CBS' ||
              sc.type === 'EPC')
          ) {
            return;
          }
          const rawSt = mapApprovalStatusForCompare(sc.workflowStatus || sc.status || 'APPROVED_FINAL', sc.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, sc.isFinalFrozen);
          const gov = extractOrgGovernance(sc, usersById, getProjOrgs(pId), 'CONTRACTOR');
          docs.push({
            id: `subc_${sc.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: sc.contractNumber || sc.number || `SUB-CTR-${sc.id}`,
            title: `پیمان جزء / دستمزدی: ${sc.title || sc.contractorName || sc.contractor || ''}`,
            module: 'CONTRACTS',
            moduleLabel: DCC_MODULE_LABELS.CONTRACTS,
            documentType: 'SUBCONTRACT',
            documentTypeLabel: DCC_DOCTYPE_LABELS.SUBCONTRACT,
            discipline: 'امور پیمانکاران جزء و قراردادها',
            revision: 'Rev 00',
            documentDate: normDate(sc.startDate, defaultDate),
            registrationDate: normDate(sc.startDate, defaultDate),
            authorName: 'مدیریت قراردادها',
            contractorName: sc.contractorName || sc.contractor || 'پیمانکار جزء',
            consultantName: 'دستگاه نظارت',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            wbsCode: sc.cbsCode,
            workflowHistory: resolveHistory(sc),
            description: `مبلغ قرارداد جزء: ${(sc.totalAmount || sc.initialAmount || sc.amount || 0).toLocaleString('fa-IR')} ریال`,
            attachments: Array.isArray(sc.attachments) ? sc.attachments : [],
            tags: ['پیمانکار جزء', 'قرارداد', sc.contractorName || sc.contractor].filter(Boolean),
            sourceKey: 'hamyar_cbs_contracts',
            rawItem: sc,
            ...gov,
          });
        });

        const replans = safeParse<any[]>('hamyar_project_replans', []);
        replans.forEach((rp) => {
          const pId = String(rp.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare(rp.workflowStatus || rp.status || 'APPROVED_FINAL', rp.isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, rp.isFinalFrozen);
          const gov = extractOrgGovernance(rp, usersById, getProjOrgs(pId), 'CONTRACTOR');
          docs.push({
            id: `replan_${rp.id}`,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentNumber: rp.letterNumber || `REPLAN-${rp.revisionNumber || rp.id}`,
            title: `ابلاغ بازنگری برنامه زمان‌بندی (Baseline Rev.${rp.revisionNumber || 1}): ${rp.title || ''}`,
            module: 'PLANNING',
            moduleLabel: DCC_MODULE_LABELS.PLANNING,
            documentType: 'SCHEDULE_REPLAN',
            documentTypeLabel: DCC_DOCTYPE_LABELS.SCHEDULE_REPLAN,
            discipline: 'برنامه‌ریزی و کنترل پروژه (ماده ۳۰ پیمان)',
            revision: `Rev 0${rp.revisionNumber || 1}`,
            documentDate: normDate(rp.replanDate, defaultDate),
            registrationDate: normDate(rp.replanDate, defaultDate),
            authorName: rp.approvedBy || 'مدیر کنترل پروژه',
            contractorName: 'پیمانکار',
            consultantName: 'مهندسین مشاور',
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            workflowHistory: resolveHistory(rp),
            description: `تمدید مجاز مصوب: +${rp.extensionDaysGranted || 0} روز | تاریخ پایان جدید: ${rp.newContractEndDate || ''}`,
            attachments: Array.isArray(rp.attachments) ? rp.attachments : [],
            tags: ['Replan', 'خط مبنا', 'ماده ۳۰ پیمان'],
            sourceKey: 'hamyar_project_replans',
            rawItem: rp,
            ...gov,
          });
        });

        // 17. Legacy Custom DCC Archive (`hamyar_dcc_custom_docs` & `hamyar_dcc_documents`) — deduplicated
        const seenCustom = new Set<string>();
        const customPrimary = safeParse<DccDocument[]>(DCC_CUSTOM_KEY, []);
        const customLegacy = safeParse<DccDocument[]>(DCC_LEGACY_DOCS_KEY, []);
        [...customPrimary, ...customLegacy].forEach((cd) => {
          if (!cd || !cd.id) return;
          const k = String(cd.id);
          if (seenCustom.has(k)) return;
          seenCustom.add(k);
          const pId = String(cd.projectId || defaultProjId);
          const rawSt = mapApprovalStatusForCompare((cd as any).workflowStatus || cd.status, (cd as any).isFinalFrozen);
          const statusInfo = DccService.resolveStatusInfo(rawSt, (cd as any).isFinalFrozen);
          const gov = extractOrgGovernance(cd, usersById, getProjOrgs(pId), 'CONTRACTOR');
          docs.push({
            ...cd,
            projectId: pId,
            projectName: DccService.getProjectName(pId, projects),
            documentDate: normDate(cd.documentDate, defaultDate),
            registrationDate: normDate(cd.registrationDate || cd.documentDate, defaultDate),
            status: rawSt,
            statusLabel: statusInfo.label,
            statusBadgeColor: statusInfo.badgeColor,
            isCustomArchived: true,
            sourceKey: DCC_CUSTOM_KEY,
            workflowHistory: resolveHistory(cd),
            attachments: Array.isArray(cd.attachments) ? cd.attachments : [],
            ...gov,
          });
        });

        // Project scoping
        let result = docs;
        if (selectedProjectId && selectedProjectId !== 'ALL') {
          result = result.filter((d) => String(d.projectId) === String(selectedProjectId));
        }

        // ISO 19650 Revision Control, Superseded Detection, IFC Flag & Article 20 SLA Calculation
        const byDocNumber = new Map<string, DccDocument[]>();
        result.forEach((doc) => {
          const baseCode = `${doc.projectId}__${String(doc.documentNumber || '').trim().toUpperCase()}`;
          if (!byDocNumber.has(baseCode)) byDocNumber.set(baseCode, []);
          byDocNumber.get(baseCode)!.push(doc);
        });

        byDocNumber.forEach((group) => {
          if (group.length > 1) {
            group.sort((a, b) => parseRevNum(b.revision) - parseRevNum(a.revision));
            const latestRev = group[0].revision;
            group.forEach((d, idx) => {
              if (idx > 0) {
                d.isSuperseded = true;
                d.supersededByRev = latestRev;
                d.isIfcApproved = false;
              }
            });
          }
        });

        const todayShamsi = getTodayShamsi();
        result.forEach((doc) => {
          const st = String(doc.status).toUpperCase();
          const isApproved =
            st.includes('APPROV') ||
            st === 'PASS' ||
            st === 'VALID' ||
            st === 'VERIFIED' ||
            st === 'CLOSED';
          const isRejected = st.includes('REJECT') || st === 'FAIL' || st === 'EXPIRED';
          const isExternalReview = isExternalReviewStatus(st);

          if (!doc.reviewCode) {
            if (isApproved) doc.reviewCode = st.includes('CONDITIONAL') ? 'CODE_B' : 'CODE_A';
            else if (isRejected) doc.reviewCode = 'CODE_C';
            else if (isExternalReview) doc.reviewCode = 'PENDING_REVIEW';
          }

          const isEngineeringDeliverable = [
            'SHOP_DRAWING',
            'AS_BUILT',
            'SPECIFICATION',
            'SUBMITTAL',
            'WORK_PERMIT',
            'HSE_PLAN',
            'PERMIT',
          ].includes(doc.documentType);

          // Strict IFC Gate: Only non-superseded engineering deliverables with CODE_A (or final approval without conditional/rejection code)
          const hasIfcCode =
            doc.reviewCode === 'CODE_A' ||
            (isApproved &&
              doc.reviewCode !== 'CODE_B' &&
              doc.reviewCode !== 'CODE_C' &&
              doc.reviewCode !== 'CODE_D');
          doc.isIfcApproved = !doc.isSuperseded && isEngineeringDeliverable && hasIfcCode;

          // Article 20 General Conditions SLA (Default 14 calendar days ONLY while under Consultant / Employer external review)
          const allowedSla = doc.slaAllowedDays || 14;
          doc.slaAllowedDays = allowedSla;

          if (isExternalReview && !doc.isSuperseded) {
            const hist = Array.isArray(doc.workflowHistory) ? doc.workflowHistory : [];
            const extSendEvt = [...hist]
              .reverse()
              .find((ev) =>
                ['SEND_TO_CONSULTANT', 'SEND_TO_EMPLOYER', 'RETURN_TO_CONSULTANT'].includes(String(ev.action || '')),
              );
            let elapsed = 0;
            if (extSendEvt?.timestamp && extSendEvt.timestamp > 0) {
              doc.sentToConsultantAt = extSendEvt.timestamp;
              elapsed = Math.max(0, Math.floor((Date.now() - extSendEvt.timestamp) / (1000 * 60 * 60 * 24)));
            } else if (doc.documentDate) {
              elapsed = Math.max(0, calculateShamsiDayDiff(doc.documentDate, todayShamsi));
            }
            doc.elapsedReviewDays = elapsed;
            doc.isOverdueSla = elapsed > allowedSla;
          } else {
            doc.elapsedReviewDays = undefined;
            doc.isOverdueSla = false;
          }
        });

        // Sort chronologically (newest first by Shamsi date)
        return result.sort((a, b) => compareShamsiDates(b.documentDate || '', a.documentDate || ''));
      },
      sessionDeps,
    );

    return cached.slice();
  },

  /**
   * STRICT ORGANIZATIONAL CONFIDENTIALITY WALL
   * Determines whether a given document in DCC Archive may be seen by `user`.
   * - SYSTEM_ADMIN sees everything.
   * - Any organization sees:
   *   1) Documents it owns (`ownerOrgId === user.orgId`), including internal drafts/reviews.
   *   2) Documents currently sitting in its org (`currentOrgId === user.orgId`).
   *   3) Documents explicitly transmitted/addressed to it via `workflowHistory` or `senderOrgId`/`receiverOrgId`/`transcripts`.
   *   4) Signed Project Contract Charters (`hamyar_projects`).
   * - NEVER leaks internal `DRAFT` / internal `IN_REVIEW` documents belonging to another organization.
   */
  isDocumentVisibleToUserOrg: (doc: DccDocument, user?: SystemUser | null): boolean => {
    if (!doc) return false;
    if (!user) return false;
    if (user.role === 'SYSTEM_ADMIN') return true;
    if (!user.orgId) return false;

    if (!SystemAdminService.canUserAccessProject(doc.projectId, user)) {
      return false;
    }

    // Shared Project Main Contract dossier
    if (doc.sourceKey === 'hamyar_projects') return true;

    // Finalized / Approved documents are visible to every user with access to this project
    const docStatusUpperEarly = String(doc.status || '').trim().toUpperCase();
    if (
      Boolean(doc.isFinalFrozen) ||
      docStatusUpperEarly === 'APPROVED_FINAL' ||
      docStatusUpperEarly === 'APPROVED_BY_EMPLOYER' ||
      docStatusUpperEarly === 'FINAL_APPROVED' ||
      docStatusUpperEarly === 'APPROVED' ||
      docStatusUpperEarly === 'FINALIZED' ||
      docStatusUpperEarly === 'PAID' ||
      docStatusUpperEarly === 'CLOSED' ||
      docStatusUpperEarly === 'VERIFIED' ||
      docStatusUpperEarly === 'PASSED'
    ) {
      return true;
    }

    const uOrgId = String(user.orgId);
    const userOrgType = SystemAdminService.getOrganization(uOrgId)?.type;

    // Own organization or currently resting in user's organization court
    if (doc.ownerOrgId && String(doc.ownerOrgId) === uOrgId) return true;
    if (doc.currentOrgId && String(doc.currentOrgId) === uOrgId) return true;
    if (doc.createdById && String(doc.createdById) === String(user.id)) return true;

    // Support placeholder org IDs ('org-contractor', 'org-consultant', 'org-employer')
    const ownerLower = String(doc.ownerOrgId || '').toLowerCase();
    const currentLower = String(doc.currentOrgId || '').toLowerCase();
    if (
      userOrgType === OrganizationType.CONTRACTOR &&
      (ownerLower === 'org-contractor' ||
        currentLower === 'org-contractor' ||
        String(doc.createdById || '').toLowerCase().includes('contractor'))
    ) {
      return true;
    }
    if (
      userOrgType === OrganizationType.CONSULTANT &&
      (ownerLower === 'org-consultant' ||
        currentLower === 'org-consultant' ||
        String(doc.createdById || '').toLowerCase().includes('consultant'))
    ) {
      return true;
    }
    if (
      userOrgType === OrganizationType.EMPLOYER &&
      (ownerLower === 'org-employer' ||
        currentLower === 'org-employer' ||
        String(doc.createdById || '').toLowerCase().includes('employer'))
    ) {
      return true;
    }

    // Check if createdById or authorName belongs to the same organization as the viewing user
    const allUsers = SystemAdminService.getUsers();
    if (doc.createdById) {
      const creatorUser = allUsers.find((u) => String(u.id) === String(doc.createdById));
      if (creatorUser?.orgId && String(creatorUser.orgId) === uOrgId) return true;
    }
    if (doc.authorName) {
      const authorClean = String(doc.authorName).trim();
      if (
        (user.fullName && authorClean === String(user.fullName).trim()) ||
        (user.username && authorClean.toLowerCase() === String(user.username).trim().toLowerCase())
      ) {
        return true;
      }
      const matchedAuthor = allUsers.find(
        (u) =>
          String(u.orgId) === uOrgId &&
          ((u.fullName && String(u.fullName).trim() === authorClean) ||
            (u.username && String(u.username).trim().toLowerCase() === authorClean.toLowerCase())),
      );
      if (matchedAuthor) return true;
    }

    // Communications letters/meetings explicit sender/receiver/transcripts
    if (doc.senderOrgId && String(doc.senderOrgId) === uOrgId) return true;
    if (doc.receiverOrgId && String(doc.receiverOrgId) === uOrgId) return true;
    if (
      Array.isArray(doc.transcripts) &&
      doc.transcripts.some(
        (t: any) =>
          String(t) === String(user.id) ||
          String(t) === uOrgId ||
          String(t?.userId || '') === String(user.id) ||
          String(t?.orgId || '') === uOrgId,
      )
    ) {
      return true;
    }

    const hist = Array.isArray(doc.workflowHistory) ? doc.workflowHistory : [];
    const docStatusUpper = String(doc.status || '').toUpperCase();

    // Check current document status directly (in case workflowHistory was not populated on status change)
    if (userOrgType === OrganizationType.CONSULTANT) {
      if (
        docStatusUpper === 'SENT_TO_CONSULTANT' ||
        docStatusUpper === 'IN_CONSULTANT_REVIEW' ||
        docStatusUpper === 'APPROVED_BY_CONSULTANT' ||
        docStatusUpper === 'SENT_TO_EMPLOYER' ||
        docStatusUpper === 'IN_EMPLOYER_REVIEW' ||
        docStatusUpper === 'APPROVED_BY_EMPLOYER' ||
        docStatusUpper === 'APPROVED_FINAL'
      ) {
        return true;
      }
    } else if (userOrgType === OrganizationType.EMPLOYER) {
      if (
        docStatusUpper === 'SENT_TO_EMPLOYER' ||
        docStatusUpper === 'IN_EMPLOYER_REVIEW' ||
        docStatusUpper === 'APPROVED_BY_EMPLOYER' ||
        docStatusUpper === 'APPROVED_FINAL'
      ) {
        return true;
      }
    } else if (userOrgType === OrganizationType.CONTRACTOR) {
      if (docStatusUpper === 'APPROVED_FINAL' || docStatusUpper === 'APPROVED_BY_EMPLOYER') {
        return true;
      }
    }

    // Check workflow events targeting this organization or user
    for (const evt of hist) {
      if (!evt) continue;
      if (evt.actorOrgId && String(evt.actorOrgId) === uOrgId) return true;
      if (evt.assigneeOrgId && String(evt.assigneeOrgId) === uOrgId) return true;
      if (evt.assigneeUserId && String(evt.assigneeUserId).split(',').map((s) => s.trim()).includes(String(user.id))) {
        return true;
      }

      const act = String(evt.action || '');
      const toSt = String(evt.toStatus || '');

      if (userOrgType === OrganizationType.CONSULTANT) {
        if (
          act === 'SEND_TO_CONSULTANT' ||
          act === 'RETURN_TO_CONSULTANT' ||
          act === 'SEND_TO_EMPLOYER' ||
          act === 'FINAL_APPROVE' ||
          toSt === WorkflowStatus.SENT_TO_CONSULTANT ||
          toSt === WorkflowStatus.IN_CONSULTANT_REVIEW ||
          toSt === WorkflowStatus.APPROVED_BY_CONSULTANT ||
          toSt === WorkflowStatus.SENT_TO_EMPLOYER ||
          toSt === WorkflowStatus.IN_EMPLOYER_REVIEW ||
          toSt === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          toSt === WorkflowStatus.APPROVED_FINAL
        ) {
          return true;
        }
      } else if (userOrgType === OrganizationType.EMPLOYER) {
        if (
          act === 'SEND_TO_EMPLOYER' ||
          act === 'FINAL_APPROVE' ||
          act === 'RETURN_TO_CONSULTANT' ||
          toSt === WorkflowStatus.SENT_TO_EMPLOYER ||
          toSt === WorkflowStatus.IN_EMPLOYER_REVIEW ||
          toSt === WorkflowStatus.APPROVED_BY_EMPLOYER ||
          toSt === WorkflowStatus.APPROVED_FINAL
        ) {
          return true;
        }
      } else if (userOrgType === OrganizationType.CONTRACTOR) {
        if (
          act === 'SEND_TO_CONTRACTOR' ||
          act === 'RETURN_TO_CONTRACTOR' ||
          act === 'FINAL_APPROVE' ||
          toSt === WorkflowStatus.APPROVED_FINAL
        ) {
          return true;
        }
      }
    }

    // Legacy or newly created documents before org tracking with no ownerOrgId/currentOrgId/history:
    if (!doc.ownerOrgId && !doc.currentOrgId && hist.length === 0) {
      return true;
    }

    return false;
  },

  /**
   * Returns all DCC documents strictly filtered by the user's organizational confidentiality boundary.
   */
  getVisibleDocuments: (selectedProjectId?: string, user?: SystemUser | null): DccDocument[] => {
    const activeUser = user === undefined ? SystemAdminService.getCurrentUser() : user;
    const all = DccService.getAllDocuments(selectedProjectId);
    return all.filter((doc) => DccService.isDocumentVisibleToUserOrg(doc, activeUser));
  },

  /**
   * Resolves the origin module navigation target for a read-only DCC document
   * so users can jump directly to the authoritative module to edit or advance workflow.
   */
  resolveOriginModuleTarget: (
    doc: DccDocument,
  ): { mainTab: string; subTab: string; recordId: string; label: string } => {
    const rawId = String(doc.rawItem?.id || doc.id || '').replace(
      /^(min_|minute_|cbs_|stmt_|var_|ep_|est_|rfi_|ncr_|lab_|chk_|ptw_|inc_|env_|hse_rep_|hse_plan_|hse_ncr_|hse_cert_|dc_|lc_|pr_|snp_|daily_|let_|mtg_|dwg_|adj_|mrs_|miv_|mrv_|subc_|replan_|proj_contract_)/,
      '',
    );

    switch (doc.documentType) {
      case 'ESTIMATE':
        return { mainTab: 'technical-office', subTab: 'estimate', recordId: rawId, label: 'دفتر فنی · برآورد' };
      case 'MINUTE':
        return { mainTab: 'technical-office', subTab: 'minutes', recordId: rawId, label: 'دفتر فنی · صورت‌جلسات' };
      case 'STATEMENT':
        if (doc.sourceKey === 'hamyar_cbs_statements') {
          return { mainTab: 'cbs-statements', subTab: 'details', recordId: rawId, label: 'صورت‌وضعیت CBS' };
        }
        return { mainTab: 'technical-office', subTab: 'statements', recordId: rawId, label: 'دفتر فنی · صورت‌وضعیت' };
      case 'VARIATION_ORDER':
        return { mainTab: 'technical-office', subTab: 'variation', recordId: rawId, label: 'دفتر فنی · تغییر مقادیر' };
      case 'PERMIT':
        return { mainTab: 'technical-office', subTab: 'permits', recordId: rawId, label: 'دفتر فنی · مجوز عملیات' };
      case 'ADJUSTMENT':
        return { mainTab: 'technical-office', subTab: 'adjustment', recordId: rawId, label: 'دفتر فنی · تعدیل' };
      case 'SHOP_DRAWING':
      case 'AS_BUILT':
      case 'SUBMITTAL':
      case 'SPECIFICATION':
      case 'OTHER':
        return { mainTab: 'technical-office', subTab: 'drawings', recordId: rawId, label: 'دفتر فنی · نقشه‌ها و مدارک' };
      case 'MRS':
      case 'MIV':
      case 'MRV':
        return { mainTab: 'technical-office', subTab: 'materials', recordId: rawId, label: 'دفتر فنی · مصالح و انبار' };
      case 'RFI':
        return { mainTab: 'quality-control', subTab: 'inspections', recordId: rawId, label: 'کنترل کیفیت · RFI' };
      case 'NCR':
        return { mainTab: 'quality-control', subTab: 'ncrs', recordId: rawId, label: 'کنترل کیفیت · NCR' };
      case 'LAB_TEST':
        return { mainTab: 'quality-control', subTab: 'lab', recordId: rawId, label: 'کنترل کیفیت · آزمایشگاه' };
      case 'QC_CHECKLIST':
        return { mainTab: 'quality-control', subTab: 'checklists', recordId: rawId, label: 'کنترل کیفیت · چک‌لیست ITP' };
      case 'WORK_PERMIT':
        return { mainTab: 'hse', subTab: 'PERMITS', recordId: rawId, label: 'ایمنی HSE · مجوز کار PTW' };
      case 'INCIDENT_REPORT':
        return { mainTab: 'hse', subTab: 'INCIDENTS', recordId: rawId, label: 'ایمنی HSE · گزارش حادثه' };
      case 'ENVIRONMENTAL_REPORT':
        return { mainTab: 'hse', subTab: 'ENVIRONMENTAL', recordId: rawId, label: 'ایمنی HSE · پایش محیط زیست' };
      case 'HSE_PERIODIC_REPORT':
        return { mainTab: 'hse', subTab: 'PERIODIC', recordId: rawId, label: 'ایمنی HSE · گزارش ادواری' };
      case 'HSE_PLAN':
        return { mainTab: 'hse', subTab: 'PLAN', recordId: rawId, label: 'ایمنی HSE · برنامه ایمنی' };
      case 'HSE_NCR_SWO':
        return { mainTab: 'hse', subTab: 'NCRS', recordId: rawId, label: 'ایمنی HSE · اخطار ماده ۲۱' };
      case 'HSE_CERTIFICATE':
        return { mainTab: 'hse', subTab: 'CERTIFICATES', recordId: rawId, label: 'ایمنی HSE · گواهی فنی/طب کار' };
      case 'DAILY_REPORT':
        return { mainTab: 'execution', subTab: 'reports', recordId: rawId, label: 'کارگاه و اجرا · گزارش روزانه' };
      case 'DELAY_CLAIM':
        return { mainTab: 'planning', subTab: 'delays', recordId: rawId, label: 'کنترل پروژه · لایحه تاخیرات' };
      case 'LOSS_CLAIM':
        return { mainTab: 'planning', subTab: 'loss_claims', recordId: rawId, label: 'کنترل پروژه · ضرر و زیان' };
      case 'PROGRESS_REPORT':
      case 'PLANNING_SNAPSHOT':
      case 'SCHEDULE_REPLAN':
        return { mainTab: 'planning', subTab: 'reports', recordId: rawId, label: 'کنترل پروژه · پایش پیشرفت' };
      case 'OFFICIAL_LETTER':
        return { mainTab: 'communications-letters', subTab: 'letters', recordId: rawId, label: 'مکاتبات · دبیرخانه نامه‌ها' };
      case 'MEETING_MINUTE':
        return { mainTab: 'communications-meetings', subTab: 'meetings', recordId: rawId, label: 'مکاتبات · صورت‌جلسات' };
      case 'SUBCONTRACT':
        return { mainTab: 'cbs-contracts', subTab: 'contracts', recordId: rawId, label: 'پیمانکاران جزء و قراردادها' };
      case 'CONTRACT':
      default:
        return { mainTab: 'projects', subTab: 'projects', recordId: rawId, label: 'تعریف پروژه و قرارداد اصلی' };
    }
  },

  // =========================================================================
  // ENGINEERING DRAWINGS MANAGEMENT (Hosted in Technical Office -> hamyar_drawings)
  // =========================================================================
  getDrawings: (projectId?: string): DrawingRecord[] => {
    const raw = safeParse<DrawingRecord[]>(DCC_DRAWINGS_KEY, []);
    const customLegacy = safeParse<any[]>(DCC_CUSTOM_KEY, []);

    // Include custom-archived drawings if any exist with engineering doc types so nothing is lost
    const mappedLegacy: DrawingRecord[] = customLegacy
      .filter((cd) => cd && ['SHOP_DRAWING', 'AS_BUILT', 'SUBMITTAL', 'SPECIFICATION'].includes(cd.documentType))
      .filter((cd) => !raw.some((r) => String(r.id) === String(cd.id)))
      .map((cd) => ({
        id: String(cd.id),
        projectId: String(cd.projectId || '1'),
        projectName: cd.projectName,
        drawingNumber: cd.documentNumber || cd.id,
        title: cd.title || 'مدرک مهندسی',
        documentType: cd.documentType || 'SHOP_DRAWING',
        discipline: cd.discipline || 'سازه و ابنیه',
        revision: cd.revision || 'Rev 00',
        documentDate: cd.documentDate || getTodayShamsi(),
        registrationDate: cd.registrationDate || cd.documentDate || getTodayShamsi(),
        wbsCode: cd.wbsCode,
        wbsTitle: cd.wbsTitle,
        transmittalNumber: cd.transmittalNumber,
        reviewCode: cd.reviewCode,
        slaAllowedDays: cd.slaAllowedDays || 14,
        description: cd.description,
        attachments: cd.attachments || [],
        tags: cd.tags || [],
        status: cd.status || WorkflowStatus.DRAFT,
        workflowStatus: cd.workflowStatus || cd.status || WorkflowStatus.DRAFT,
        ownerOrgId: cd.ownerOrgId,
        currentOrgId: cd.currentOrgId,
        createdById: cd.createdById,
        authorName: cd.authorName,
        authorRole: cd.authorRole,
        assigneeId: cd.assigneeId,
        assigneeName: cd.assigneeName,
        isFinalFrozen: Boolean(cd.isFinalFrozen),
        workflowHistory: Array.isArray(cd.workflowHistory) ? cd.workflowHistory : [],
        module: 'DRAWINGS',
      }));

    const combined = [...raw, ...mappedLegacy];
    const filtered =
      projectId && projectId !== 'ALL'
        ? combined.filter((d) => String(d.projectId) === String(projectId))
        : combined;

    // Auto-compute superseded state across revisions of same drawingNumber
    const byNum = new Map<string, DrawingRecord[]>();
    filtered.forEach((d) => {
      const k = `${d.projectId}__${String(d.drawingNumber || '').trim().toUpperCase()}`;
      if (!byNum.has(k)) byNum.set(k, []);
      byNum.get(k)!.push(d);
    });
    byNum.forEach((grp) => {
      if (grp.length > 1) {
        grp.sort((a, b) => parseRevNum(b.revision) - parseRevNum(a.revision));
        const latestRev = grp[0].revision;
        grp.forEach((d, idx) => {
          d.isSuperseded = idx > 0;
          d.supersededByRev = idx > 0 ? latestRev : undefined;
        });
      }
    });

    return filtered.sort((a, b) => compareShamsiDates(b.documentDate || '', a.documentDate || ''));
  },

  /**
   * Returns latest/IFC drawings for Work Permits & QC RFI dropdown pickers
   */
  getApprovedOrLatestDrawings: (projectId?: string): DccDocument[] => {
    const docs = DccService.getAllDocuments(projectId);
    return docs.filter((d) =>
      ['SHOP_DRAWING', 'AS_BUILT', 'SUBMITTAL', 'SPECIFICATION'].includes(d.documentType),
    );
  },

  saveDrawing: (data: Partial<DrawingRecord>): DrawingRecord => {
    const list = safeParse<DrawingRecord[]>(DCC_DRAWINGS_KEY, []);
    const today = getTodayShamsi();
    const currentUser = SystemAdminService.getCurrentUser();
    const hrProfile = HRService.getUserHRProfile(currentUser);
    const authorName = hrProfile.fullName || currentUser?.fullName || currentUser?.username || 'مهندس دفتر فنی';

    const existingIdx = data.id ? list.findIndex((d) => String(d.id) === String(data.id)) : -1;
    const existing = existingIdx >= 0 ? list[existingIdx] : undefined;

    const initialHistory: WorkflowEvent[] = existing?.workflowHistory?.length
      ? existing.workflowHistory
      : [
          {
            id: `ev_${Date.now()}`,
            action: 'CREATE',
            fromStatus: WorkflowStatus.DRAFT,
            toStatus: ((data.workflowStatus || data.status) as WorkflowStatus) || WorkflowStatus.DRAFT,
            actorUserId: currentUser?.id || 'tech_user',
            actorName: authorName,
            actorTitle: hrProfile.jobTitle || hrProfile.jobLevel || currentUser?.jobTitle || 'کارشناس دفتر فنی',
            actorOrgId: hrProfile.orgId || currentUser?.orgId,
            actorOrgType: hrProfile.orgType,
            roleKey: hrProfile.roleKey,
            signature: hrProfile.signature || HRService.getUserSignature(currentUser),
            timestamp: Date.now(),
            comment: 'ثبت نقشه / مدرک مهندسی در دفتر فنی پروژه',
          },
        ];

    const record: DrawingRecord = {
      ...(existing || {}),
      id: data.id || `drw_${Date.now()}`,
      projectId: String(data.projectId || existing?.projectId || '1'),
      projectName: DccService.getProjectName(String(data.projectId || existing?.projectId || '1')),
      drawingNumber: data.drawingNumber || existing?.drawingNumber || `SHP-${Date.now().toString().slice(-5)}`,
      title: data.title || existing?.title || 'نقشه اجرایی بدون عنوان',
      documentType: data.documentType || existing?.documentType || 'SHOP_DRAWING',
      discipline: data.discipline || existing?.discipline || 'سازه و ابنیه',
      revision: data.revision || existing?.revision || 'Rev 00',
      documentDate: normDate(data.documentDate || existing?.documentDate, today),
      registrationDate: normDate(existing?.registrationDate || data.registrationDate, today),
      sheetSize: data.sheetSize ?? existing?.sheetSize,
      scale: data.scale ?? existing?.scale,
      wbsCode: data.wbsCode ?? existing?.wbsCode,
      wbsTitle: data.wbsTitle ?? existing?.wbsTitle,
      transmittalNumber: data.transmittalNumber ?? existing?.transmittalNumber,
      reviewCode: data.reviewCode ?? existing?.reviewCode ?? 'PENDING_REVIEW',
      consultantReviewNote: data.consultantReviewNote ?? existing?.consultantReviewNote,
      slaAllowedDays: data.slaAllowedDays || existing?.slaAllowedDays || 14,
      description: data.description ?? existing?.description ?? '',
      attachments: data.attachments !== undefined ? data.attachments : existing?.attachments || [],
      tags: data.tags !== undefined ? data.tags : existing?.tags || ['دفتر فنی', 'نقشه مهندسی'],
      status: data.workflowStatus || data.status || existing?.status || WorkflowStatus.DRAFT,
      workflowStatus: data.workflowStatus || data.status || existing?.workflowStatus || WorkflowStatus.DRAFT,
      ownerOrgId: data.ownerOrgId || existing?.ownerOrgId || hrProfile.orgId || currentUser?.orgId,
      currentOrgId: data.currentOrgId || existing?.currentOrgId || hrProfile.orgId || currentUser?.orgId,
      createdById: data.createdById || existing?.createdById || currentUser?.id,
      authorName: data.authorName || existing?.authorName || authorName,
      authorRole: data.authorRole || existing?.authorRole || currentUser?.jobTitle || 'کارشناس دفتر فنی',
      assigneeId: data.assigneeId !== undefined ? data.assigneeId : existing?.assigneeId,
      assigneeName: data.assigneeName !== undefined ? data.assigneeName : existing?.assigneeName,
      isFinalFrozen: data.isFinalFrozen !== undefined ? data.isFinalFrozen : Boolean(existing?.isFinalFrozen),
      workflowHistory: data.workflowHistory || initialHistory,
      module: 'DRAWINGS',
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.unshift(record);
    }

    localStorage.setItem(DCC_DRAWINGS_KEY, JSON.stringify(list));
    GlobalCacheService.invalidateKeys([DCC_DRAWINGS_KEY]);

    SystemAdminService.addAuditLog({
      user: authorName,
      action: existingIdx >= 0 ? 'DRAWING_UPDATE' : 'DRAWING_REGISTER',
      details: `${existingIdx >= 0 ? 'به‌روزرسانی' : 'ثبت'} نقشه/مدرک مهندسی شماره ${record.drawingNumber} (${record.title}) - ویرایش ${record.revision}`,
      source: `دفتر فنی - ${record.projectName}`,
      sourceType: 'TECHNICAL_OFFICE',
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('drawings-updated'));
      window.dispatchEvent(new CustomEvent('dcc-documents-updated'));
    }
    return record;
  },

  createNextDrawingRevision: (drawing: DrawingRecord): DrawingRecord => {
    const match = toEnglishDigits(String(drawing.revision || 'Rev 00')).match(/(\d+)/);
    const nextNum = match ? parseInt(match[1], 10) + 1 : 1;
    const nextRevStr = `Rev ${String(nextNum).padStart(2, '0')}`;
    const currentUser = SystemAdminService.getCurrentUser();
    const hrProfile = HRService.getUserHRProfile(currentUser);

    return DccService.saveDrawing({
      projectId: drawing.projectId,
      drawingNumber: drawing.drawingNumber,
      title: drawing.title,
      documentType: drawing.documentType,
      discipline: drawing.discipline,
      revision: nextRevStr,
      sheetSize: drawing.sheetSize,
      scale: drawing.scale,
      status: WorkflowStatus.DRAFT,
      workflowStatus: WorkflowStatus.DRAFT,
      reviewCode: 'PENDING_REVIEW',
      ownerOrgId: hrProfile.orgId || currentUser?.orgId || drawing.ownerOrgId,
      currentOrgId: hrProfile.orgId || currentUser?.orgId || drawing.ownerOrgId,
      createdById: currentUser?.id,
      wbsCode: drawing.wbsCode,
      wbsTitle: drawing.wbsTitle,
      description: `بازنگری و صدور ویرایش جدید (${nextRevStr}) جایگزین ویرایش ${drawing.revision} — ${drawing.description || ''}`,
      attachments: drawing.attachments || [],
      tags: Array.from(new Set([...(drawing.tags || []), nextRevStr])),
    });
  },

  deleteDrawing: (id: string): boolean => {
    const list = safeParse<DrawingRecord[]>(DCC_DRAWINGS_KEY, []);
    const target = list.find((d) => String(d.id) === String(id));
    const filtered = list.filter((d) => String(d.id) !== String(id));
    localStorage.setItem(DCC_DRAWINGS_KEY, JSON.stringify(filtered));

    // Also remove if it resided in hamyar_dcc_custom_docs fallback
    const customList = safeParse<any[]>(DCC_CUSTOM_KEY, []);
    const nextCustom = customList.filter((c) => String(c.id) !== String(id));
    if (nextCustom.length !== customList.length) {
      localStorage.setItem(DCC_CUSTOM_KEY, JSON.stringify(nextCustom));
    }

    DocumentCascadeService.cascadeOnDrawingDeleted(String(target?.projectId || ''), target || { id });
    return true;
  },

  // Compatibility alias (kept for any legacy reference; direct edits disabled in DCC Archive UI)
  saveCustomDocument: (data: Partial<DccDocument>): DccDocument => {
    const drw = DccService.saveDrawing({
      id: data.id,
      projectId: data.projectId,
      drawingNumber: data.documentNumber,
      title: data.title,
      documentType: (data.documentType as any) || 'SHOP_DRAWING',
      discipline: data.discipline,
      revision: data.revision,
      documentDate: data.documentDate,
      wbsCode: data.wbsCode,
      wbsTitle: data.wbsTitle,
      transmittalNumber: data.transmittalNumber,
      reviewCode: data.reviewCode,
      slaAllowedDays: data.slaAllowedDays,
      description: data.description,
      attachments: data.attachments,
      tags: data.tags,
      status: (data.status as any) || WorkflowStatus.DRAFT,
      workflowStatus: (data.status as any) || WorkflowStatus.DRAFT,
      workflowHistory: data.workflowHistory,
    });
    const stInfo = DccService.resolveStatusInfo(drw.status, drw.isFinalFrozen);
    return {
      id: `dwg_${drw.id}`,
      projectId: drw.projectId,
      projectName: drw.projectName || DccService.getProjectName(drw.projectId),
      documentNumber: drw.drawingNumber,
      title: drw.title,
      module: 'TECHNICAL_OFFICE',
      moduleLabel: DCC_MODULE_LABELS.TECHNICAL_OFFICE,
      documentType: drw.documentType,
      documentTypeLabel: DCC_DOCTYPE_LABELS[drw.documentType],
      discipline: drw.discipline,
      revision: drw.revision,
      documentDate: drw.documentDate,
      registrationDate: drw.registrationDate || drw.documentDate,
      authorName: drw.authorName || 'کارشناس دفتر فنی',
      status: drw.status,
      statusLabel: stInfo.label,
      statusBadgeColor: stInfo.badgeColor,
      workflowHistory: drw.workflowHistory,
      description: drw.description,
      attachments: drw.attachments || [],
      tags: drw.tags || [],
      sourceKey: DCC_DRAWINGS_KEY,
      ownerOrgId: drw.ownerOrgId,
      currentOrgId: drw.currentOrgId,
      createdById: drw.createdById,
      rawItem: drw,
    };
  },

  deleteCustomDocument: (id: string): boolean => {
    return DccService.deleteDrawing(id);
  },

  // Delete any DCC-indexed document (used ONLY by authorized origin modules or SYSTEM_ADMIN)
  deleteAnyDocumentForAdmin: (doc: DccDocument): boolean => {
    if (!doc) return false;
    if (doc.sourceKey === DCC_DRAWINGS_KEY || doc.sourceKey === DCC_CUSTOM_KEY) {
      const rawId = String(doc.rawItem?.id || doc.id || '').replace(/^dwg_/, '');
      return DccService.deleteDrawing(rawId);
    }

    const rawId = String(doc.rawItem?.id || doc.id || '').replace(
      /^(min_|minute_|cbs_|stmt_|var_|ep_|est_|rfi_|ncr_|lab_|chk_|ptw_|inc_|env_|hse_rep_|hse_plan_|hse_ncr_|hse_cert_|dc_|lc_|pr_|snp_|daily_|let_|mtg_|dwg_|adj_|mrs_|miv_|mrv_|subc_|replan_)/,
      '',
    );

    if (!rawId) return false;

    if (doc.sourceKey === 'hamyar_planning_reports' || doc.sourceKey === 'hamyar_delay_claims' || doc.sourceKey === 'hamyar_loss_claims') {
      const pId = String(doc.projectId || doc.rawItem?.projectId || '').trim();
      if (doc.sourceKey === 'hamyar_planning_reports' && pId) {
        PlanningV2Store.deleteSnapshot(pId, rawId);
      } else if ((doc.sourceKey === 'hamyar_delay_claims' || doc.sourceKey === 'hamyar_loss_claims') && pId) {
        PlanningV2Store.deleteClaimDossier(pId, rawId);
      }
    }

    const keysToClean: string[] = doc.sourceKey ? [doc.sourceKey] : [];
    if (doc.sourceKey === 'hamyar_delay_claims') keysToClean.push('delay_claims_list');
    if (doc.sourceKey === 'hamyar_loss_claims') keysToClean.push('loss_claims_list');
    if (doc.sourceKey === 'hamyar_official_letters') keysToClean.push('hamyar_communications_letters');
    if (doc.sourceKey === 'hamyar_communications_meetings') keysToClean.push('hamyar_meetings');
    if (doc.sourceKey === 'hamyar_statements' || doc.sourceKey === 'hamyar_cbs_statements') {
      keysToClean.push(doc.sourceKey === 'hamyar_statements' ? 'hamyar_cbs_statements' : 'hamyar_statements');
      try {
        const delRaw = localStorage.getItem('hamyar_deleted_statement_ids');
        const delArr = delRaw ? JSON.parse(delRaw) : [];
        localStorage.setItem(
          'hamyar_deleted_statement_ids',
          JSON.stringify(Array.from(new Set([...(Array.isArray(delArr) ? delArr : []), rawId]))),
        );
        keysToClean.push('hamyar_deleted_statement_ids');
      } catch {}
    }

    keysToClean.forEach((k) => {
      const arr = safeParse<any[]>(k, []);
      if (arr.length > 0) {
        const next = arr.filter((item) => String(item?.id || '') !== rawId);
        if (next.length !== arr.length) {
          localStorage.setItem(k, JSON.stringify(next));
        }
      }
    });

    if (doc.sourceKey === 'hamyar_hse_incidents' && doc.rawItem) {
      DocumentCascadeService.cascadeOnHseIncidentDeleted(doc.projectId, doc.rawItem);
    } else if (doc.sourceKey === 'hamyar_qc_lab_tests' && doc.rawItem) {
      DocumentCascadeService.cascadeOnQcLabTestDeleted(doc.projectId, doc.rawItem);
    } else if (doc.sourceKey === 'hamyar_qc_inspections' && doc.rawItem) {
      DocumentCascadeService.cascadeOnQcRfiDeleted(doc.projectId, doc.rawItem);
    } else if (doc.sourceKey === 'hamyar_mrs' && doc.rawItem) {
      DocumentCascadeService.cascadeOnMrsDeleted(doc.projectId, doc.rawItem);
    } else if (doc.sourceKey === 'hamyar_variations') {
      DocumentCascadeService.cascadeOnVariationDeleted(doc.projectId, rawId);
    } else {
      DocumentCascadeService.afterDocumentDeleted({
        projectId: doc.projectId,
        recordId: rawId,
        relatedIds: [doc.id, doc.documentNumber].filter(Boolean),
        affectedKeys: keysToClean,
        eventsToDispatch: [
          'projects-updated',
          'cbs-contracts-updated',
          'cbs-statements-updated',
          'statements-updated',
          'estimates-updated',
          'minutes-updated',
          'adjustments-updated',
          'qc-updated',
          'hse-records-updated',
          'permits-updated',
          'materials-updated',
          'daily-reports-updated',
          'planning-reports-updated',
          'delay-claims-updated',
          'loss-claims-updated',
          'letters-updated',
          'meetings-updated',
          'drawings-updated',
        ],
        resyncPlanning: doc.module === 'PLANNING' || doc.module === 'TECHNICAL_OFFICE',
      });
    }

    return true;
  },

  // =========================================================================
  // AUTOMATIC INTER-ORGANIZATIONAL TRANSMITTALS (Read-Only in DCC Archive)
  // =========================================================================

  /**
   * Automatically creates or updates an auditable Transmittal Sheet (`hamyar_dcc_transmittals`)
   * whenever an engineering document moves across organizational boundaries in `WorkflowService.performAction`.
   */
  recordAutoTransmittalFromWorkflow: (params: {
    projectId: string;
    documentId: string;
    documentNumber: string;
    documentTitle: string;
    wbsCode?: string;
    action: string;
    senderOrgId?: string;
    senderOrgName?: string;
    receiverOrgId?: string;
    receiverOrgName?: string;
    actorName: string;
    comment?: string;
    reviewCode?: DccReviewCode;
  }): void => {
    try {
      const pId = String(params.projectId || '1');
      const today = getTodayShamsi();
      const all = safeParse<DccTransmittal[]>(DCC_TRANSMITTALS_KEY, []);

      // If this is a reply/return from Consultant or Employer, mark previous open transmittal as replied
      if (
        ['RETURN_TO_CONTRACTOR', 'RETURN_TO_CONSULTANT', 'FINAL_APPROVE', 'SEND_TO_EMPLOYER'].includes(params.action)
      ) {
        const openIdx = all.findIndex(
          (t) =>
            String(t.projectId) === pId &&
            (t.documentNumbers?.includes(params.documentNumber) || t.documentIds?.includes(params.documentId)) &&
            t.replyStatus === 'PENDING_REPLY',
        );
        if (openIdx >= 0) {
          const isApprovedReply =
            params.action === 'FINAL_APPROVE' ||
            params.action === 'SEND_TO_EMPLOYER' ||
            params.reviewCode === 'CODE_A';
          all[openIdx] = {
            ...all[openIdx],
            replyStatus: isApprovedReply ? 'REPLIED_APPROVED' : 'REPLIED_WITH_COMMENTS',
            status: isApprovedReply ? 'REPLIED_APPROVED' : 'REPLIED_WITH_COMMENTS',
            replyDate: today,
            consultantComment: params.comment || all[openIdx].consultantComment,
          };
        }
      }

      // Generate new outgoing transmittal for formal inter-org dispatches
      if (
        ['SEND_TO_CONSULTANT', 'SEND_TO_EMPLOYER', 'RETURN_TO_CONTRACTOR', 'RETURN_TO_CONSULTANT', 'FINAL_APPROVE'].includes(
          params.action,
        )
      ) {
        const seq = String(all.filter((t) => String(t.projectId) === pId).length + 1).padStart(3, '0');
        const year = today.slice(0, 4);
        const trnNumber = `TRN-P${pId}-${year}-${seq}`;

        const purpose: DccTransmittal['purpose'] =
          params.action === 'FINAL_APPROVE'
            ? 'FOR_CONSTRUCTION_IFC'
            : params.action === 'RETURN_TO_CONTRACTOR' || params.action === 'RETURN_TO_CONSULTANT'
            ? 'FOR_COMMENTS'
            : 'FOR_APPROVAL';

        const purposeLabels: Record<DccTransmittal['purpose'], string> = {
          FOR_APPROVAL: 'جهت بررسی و تصویب (For Approval)',
          FOR_CONSTRUCTION_IFC: 'ابلاغ جهت اجرا (Issued For Construction)',
          FOR_COMMENTS: 'اعلام نظر و اصلاح (For Comments)',
          FOR_INFORMATION: 'صرفاً جهت استحضار (For Information)',
          AS_BUILT_HANDOVER: 'تحویل مدارک چون‌ساخت (As-Built Handover)',
        };

        const isFinalNotice = params.action === 'FINAL_APPROVE' || params.action === 'RETURN_TO_CONTRACTOR';
        const initialReplyStatus: DccTransmittal['replyStatus'] =
          params.action === 'FINAL_APPROVE'
            ? 'REPLIED_APPROVED'
            : isFinalNotice
            ? 'REPLIED_WITH_COMMENTS'
            : 'PENDING_REPLY';

        const newTrn: DccTransmittal = {
          id: `trn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          projectId: pId,
          projectName: DccService.getProjectName(pId),
          transmittalNumber: trnNumber,
          title: `ارسال رسمی مدرک ${params.documentNumber}: ${params.documentTitle}`,
          issueDate: today,
          issueTimestamp: Date.now(),
          senderOrg: params.senderOrgName || 'سازمان مبدا',
          senderOrgId: params.senderOrgId,
          receiverOrg: params.receiverOrgName || 'سازمان مقصد',
          receiverOrgId: params.receiverOrgId,
          purpose,
          purposeLabel: purposeLabels[purpose],
          wbsCode: params.wbsCode,
          slaDeadlineDays: 14,
          slaDeadlineDate: addDaysToShamsiDate(today, 14),
          elapsedDays: 0,
          documentIds: [params.documentId],
          documentNumbers: [params.documentNumber],
          replyStatus: initialReplyStatus,
          status: initialReplyStatus,
          consultantComment: params.comment,
          notes: `تولید خودکار از گردش کار (${params.action}) توسط ${params.actorName}`,
          createdBy: params.actorName,
          createdAt: new Date().toISOString(),
          isAutoGenerated: true,
          actionType: params.action,
        };
        all.unshift(newTrn);
      }

      localStorage.setItem(DCC_TRANSMITTALS_KEY, JSON.stringify(all));
      GlobalCacheService.invalidateKeys([DCC_TRANSMITTALS_KEY]);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('dcc-documents-updated'));
      }
    } catch (err) {
      console.warn('[DccService] Auto-transmittal recording skipped:', err);
    }
  },

  getTransmittals: (projectId?: string): DccTransmittal[] => {
    const raw = safeParse<DccTransmittal[]>(DCC_TRANSMITTALS_KEY, []);
    const today = getTodayShamsi();
    const allLiveDocs = DccService.getAllDocuments(projectId);
    const liveDocByRawId = new Map<string, DccDocument>();
    const liveDocByNum = new Map<string, DccDocument>();

    allLiveDocs.forEach((d) => {
      liveDocByRawId.set(String(d.id), d);
      if (d.rawItem?.id !== undefined) {
        liveDocByRawId.set(String(d.rawItem.id), d);
      }
      if (d.documentNumber) {
        liveDocByNum.set(`${d.projectId}__${String(d.documentNumber).trim().toUpperCase()}`, d);
      }
    });

    // Keep auto-generated transmittals synchronized with live documents:
    // - Filter out auto-generated transmittals whose target document was completely deleted
    // - Sync updated documentNumber / title / WBS if the document was edited in its origin module
    const synchronized = raw.filter((t) => {
      if (!t || typeof t !== 'object') return false;
      if (!t.isAutoGenerated) return true;
      const docIds = Array.isArray(t.documentIds) ? t.documentIds : [];
      const docNums = Array.isArray(t.documentNumbers) ? t.documentNumbers : [];
      if (docIds.length === 0 && docNums.length === 0) return true;

      const hasLiveMatch =
        docIds.some((id) => liveDocByRawId.has(String(id))) ||
        docNums.some((num) =>
          liveDocByNum.has(`${t.projectId}__${String(num || '').trim().toUpperCase()}`),
        );

      // If filtering by a specific project and this transmittal belongs to another project, keep it for now
      if (projectId && projectId !== 'ALL' && String(t.projectId) !== String(projectId)) {
        return false;
      }
      return hasLiveMatch;
    });

    const enriched = synchronized.map((t) => {
      const baseDate = normDate(t.issueDate, today);
      const deadline = normDate(t.slaDeadlineDate || addDaysToShamsiDate(baseDate, t.slaDeadlineDays || 14), today);
      const elapsedDays = t.issueTimestamp
        ? Math.max(0, Math.floor((Date.now() - t.issueTimestamp) / (1000 * 60 * 60 * 24)))
        : Math.max(0, calculateShamsiDayDiff(baseDate, today));
      const isPending = (t.replyStatus || t.status || 'PENDING_REPLY') === 'PENDING_REPLY';
      const isOverdue = isPending && isDatePassed(deadline, today) && elapsedDays > (t.slaDeadlineDays || 14);
      const effectiveStatus = isOverdue ? 'OVERDUE_SLA' : t.replyStatus || t.status || 'PENDING_REPLY';

      // Resolve live document numbers & title if document was edited in origin module
      const firstLinkedDoc =
        (Array.isArray(t.documentIds) && t.documentIds.map((id) => liveDocByRawId.get(String(id))).find(Boolean)) ||
        (Array.isArray(t.documentNumbers) &&
          t.documentNumbers
            .map((num) => liveDocByNum.get(`${t.projectId}__${String(num || '').trim().toUpperCase()}`))
            .find(Boolean));

      const syncedNumbers =
        Array.isArray(t.documentIds) && t.documentIds.length > 0
          ? t.documentIds.map((id, idx) => {
              const live = liveDocByRawId.get(String(id));
              return live?.documentNumber || t.documentNumbers?.[idx] || String(id);
            })
          : t.documentNumbers;

      const syncedTitle =
        t.isAutoGenerated && firstLinkedDoc
          ? `ارسال رسمی مدرک ${firstLinkedDoc.documentNumber}: ${firstLinkedDoc.title}`
          : t.title;

      return {
        ...t,
        title: syncedTitle,
        wbsCode: firstLinkedDoc?.wbsCode || t.wbsCode,
        documentNumbers: syncedNumbers,
        issueDate: baseDate,
        slaDeadlineDate: deadline,
        elapsedDays,
        replyStatus: effectiveStatus,
        status: effectiveStatus,
      };
    });

    const filtered =
      projectId && projectId !== 'ALL'
        ? enriched.filter((t) => String(t.projectId) === String(projectId))
        : enriched;

    return filtered.sort((a, b) => compareShamsiDates(b.issueDate || '', a.issueDate || ''));
  },

  /**
   * Filters Transmittals by strict organization confidentiality (only transmittals sent by/to user's org or linked to visible docs)
   */
  getVisibleTransmittals: (
    projectId?: string,
    user?: SystemUser | null,
    visibleDocs?: DccDocument[],
  ): DccTransmittal[] => {
    const activeUser = user === undefined ? SystemAdminService.getCurrentUser() : user;
    const all = DccService.getTransmittals(projectId);
    if (!activeUser) return [];
    if (activeUser.role === 'SYSTEM_ADMIN') return all;
    if (!activeUser.orgId) return [];

    const uOrgId = String(activeUser.orgId);
    const uOrgName = SystemAdminService.getOrganization(uOrgId)?.name || '';
    const visibleDocNums = new Set(
      (visibleDocs || DccService.getVisibleDocuments(projectId, activeUser)).map((d) =>
        String(d.documentNumber || '').trim().toUpperCase(),
      ),
    );
    const visibleDocIds = new Set(
      (visibleDocs || DccService.getVisibleDocuments(projectId, activeUser)).map((d) => String(d.id)),
    );

    return all.filter((tr) => {
      if (!SystemAdminService.canUserAccessProject(tr.projectId, activeUser)) return false;
      if (tr.senderOrgId && String(tr.senderOrgId) === uOrgId) return true;
      if (tr.receiverOrgId && String(tr.receiverOrgId) === uOrgId) return true;
      if (uOrgName && (tr.senderOrg?.includes(uOrgName) || tr.receiverOrg?.includes(uOrgName))) return true;
      if (Array.isArray(tr.documentIds) && tr.documentIds.some((id) => visibleDocIds.has(String(id)))) return true;
      if (
        Array.isArray(tr.documentNumbers) &&
        tr.documentNumbers.some((num) => visibleDocNums.has(String(num).trim().toUpperCase()))
      ) {
        return true;
      }
      return false;
    });
  },

  // Legacy write helpers kept only for backward compatibility
  saveTransmittal: (transmittal: DccTransmittal): void => {
    const all = safeParse<DccTransmittal[]>(DCC_TRANSMITTALS_KEY, []);
    const idx = all.findIndex((t) => t.id === transmittal.id);
    if (idx >= 0) all[idx] = transmittal;
    else all.unshift(transmittal);
    localStorage.setItem(DCC_TRANSMITTALS_KEY, JSON.stringify(all));
    GlobalCacheService.invalidateKeys([DCC_TRANSMITTALS_KEY]);
    window.dispatchEvent(new CustomEvent('dcc-documents-updated'));
  },

  deleteTransmittal: (id: string): void => {
    const existing = safeParse<DccTransmittal[]>(DCC_TRANSMITTALS_KEY, []);
    const target = existing.find((t) => t.id === id);
    const all = existing.filter((t) => t.id !== id);
    localStorage.setItem(DCC_TRANSMITTALS_KEY, JSON.stringify(all));
    DocumentCascadeService.afterDocumentDeleted({
      projectId: target?.projectId,
      recordId: id,
      relatedIds: target?.transmittalNumber ? [target.transmittalNumber] : [],
      affectedKeys: [DCC_TRANSMITTALS_KEY],
    });
  },

  // Calculate high-level DCC KPIs (Article 20 SLA, ISO 19650 IFC/Superseded, Article 39 As-Built Handover Readiness)
  getKpis: (docs: DccDocument[], projectId?: string, visibleTransmittals?: DccTransmittal[]): DccKpis => {
    let approvedCount = 0;
    let pendingCount = 0;
    let rejectedCount = 0;
    let draftCount = 0;
    let attachmentsCount = 0;
    let ifcCount = 0;
    let supersededCount = 0;
    let overdueSlaCount = 0;
    let shopDrawingCount = 0;
    let asBuiltCount = 0;
    let approvedAsBuiltCount = 0;
    let passedLabCount = 0;
    let totalLabCount = 0;
    let closedNcrCount = 0;
    let totalNcrCount = 0;
    let contractorCourtCount = 0;
    let consultantCourtCount = 0;
    let employerCourtCount = 0;
    const moduleDistribution: { [key in DccModule]?: number } = {};

    const orgTypeMap = new Map<string, OrganizationType>();
    SystemAdminService.getOrganizations().forEach((o) => orgTypeMap.set(String(o.id), o.type));

    docs.forEach((d) => {
      const st = String(d.status).toUpperCase();
      if (st.includes('APPROV') || st === 'PASS' || st === 'VALID' || st === 'VERIFIED' || st === 'CLOSED') {
        approvedCount++;
      } else if (st.includes('REJECT') || st === 'FAIL' || st === 'EXPIRED') {
        rejectedCount++;
      } else if (st.includes('DRAFT')) {
        draftCount++;
        pendingCount++;
      } else {
        pendingCount++;
      }

      if (d.attachments && d.attachments.length > 0) {
        attachmentsCount += d.attachments.length;
      }
      if (d.isIfcApproved) ifcCount++;
      if (d.isSuperseded) supersededCount++;
      if (d.isOverdueSla) overdueSlaCount++;
      if (d.documentType === 'SHOP_DRAWING') shopDrawingCount++;
      if (d.documentType === 'AS_BUILT') {
        asBuiltCount++;
        if (st.includes('APPROV')) approvedAsBuiltCount++;
      }
      if (d.documentType === 'LAB_TEST') {
        totalLabCount++;
        if (st.includes('APPROV') || st === 'PASS') passedLabCount++;
      }
      if (d.documentType === 'NCR' || d.documentType === 'HSE_NCR_SWO') {
        totalNcrCount++;
        if (st.includes('APPROV') || st === 'CLOSED' || st === 'VERIFIED') closedNcrCount++;
      }

      const curOrgType = d.currentOrgId ? orgTypeMap.get(String(d.currentOrgId)) : undefined;
      if (curOrgType === OrganizationType.CONSULTANT || st.includes('CONSULTANT')) {
        consultantCourtCount++;
      } else if (curOrgType === OrganizationType.EMPLOYER || st.includes('EMPLOYER')) {
        employerCourtCount++;
      } else {
        contractorCourtCount++;
      }

      moduleDistribution[d.module] = (moduleDistribution[d.module] || 0) + 1;
    });

    const transmittalsList = visibleTransmittals || DccService.getTransmittals(projectId);
    const transmittalsCount = transmittalsList.length;
    const overdueTransmittalsCount = transmittalsList.filter((t) => t.replyStatus === 'OVERDUE_SLA').length;

    // Article 39 Composite Readiness: As-Built drawings ratio (50%), Passed Lab Tests (25%), Closed NCRs (25%)
    const asBuiltRatio =
      shopDrawingCount > 0
        ? Math.min(1, approvedAsBuiltCount / shopDrawingCount)
        : asBuiltCount > 0
        ? approvedAsBuiltCount / asBuiltCount
        : 0;
    const labRatio = totalLabCount > 0 ? passedLabCount / totalLabCount : 1;
    const ncrRatio = totalNcrCount > 0 ? closedNcrCount / totalNcrCount : 1;
    const hasHandoverData = shopDrawingCount > 0 || asBuiltCount > 0 || totalLabCount > 0 || totalNcrCount > 0;
    const asBuiltReadinessPercent = hasHandoverData
      ? Math.round((asBuiltRatio * 0.5 + labRatio * 0.25 + ncrRatio * 0.25) * 100)
      : 0;

    return {
      totalCount: docs.length,
      approvedCount,
      pendingCount,
      rejectedCount,
      draftCount,
      attachmentsCount,
      ifcCount,
      supersededCount,
      overdueSlaCount,
      transmittalsCount,
      overdueTransmittalsCount,
      asBuiltReadinessPercent,
      contractorCourtCount,
      consultantCourtCount,
      employerCourtCount,
      moduleDistribution,
    };
  },

  // Export Master Document Register (MDR) to UTF-8 BOM CSV
  exportMdrCsv: (docs: DccDocument[], projectName: string) => {
    const headers = [
      'ردیف',
      'پروژه',
      'کد و شماره سند (DCC Code)',
      'عنوان سند و مدرک',
      'بخش / واحد',
      'نوع مدرک',
      'دیسیپلین',
      'ویرایش (Rev)',
      'وضعیت اعتبار ویرایش (IFC / Superseded)',
      'کد بررسی مشاور (Code A/B/C/D)',
      'کد فعالیت WBS',
      'شماره ترانسمیتال',
      'تاریخ سند',
      'صادرکننده / کارشناس',
      'وضعیت گردش کار',
      'روز توقف نزد مشاور/کارفرما',
      'تعداد پیوست‌ها',
      'شرح و توضیحات',
    ];

    const rows = docs.map((d, index) => [
      index + 1,
      `"${(d.projectName || '').replace(/"/g, '""')}"`,
      `"${(d.documentNumber || '').replace(/"/g, '""')}"`,
      `"${(d.title || '').replace(/"/g, '""')}"`,
      `"${(d.moduleLabel || '').replace(/"/g, '""')}"`,
      `"${(d.documentTypeLabel || '').replace(/"/g, '""')}"`,
      `"${(d.discipline || '').replace(/"/g, '""')}"`,
      `"${(d.revision || '').replace(/"/g, '""')}"`,
      `"${d.isSuperseded ? `منسوخ شده (جایگزین با ${d.supersededByRev})` : d.isIfcApproved ? 'معتبر جهت اجرا (IFC)' : 'جاری'}"`,
      `"${d.reviewCode || '-'}"`,
      `"${d.wbsCode || '-'}"`,
      `"${d.transmittalNumber || '-'}"`,
      `"${(d.documentDate || '').replace(/"/g, '""')}"`,
      `"${(d.authorName || '').replace(/"/g, '""')}"`,
      `"${(d.statusLabel || '').replace(/"/g, '""')}"`,
      d.elapsedReviewDays !== undefined ? d.elapsedReviewDays : '-',
      d.attachments ? d.attachments.length : 0,
      `"${(d.description || '').replace(/"/g, '""')}"`,
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const sanitizedName = (projectName || 'DCC_MDR').replace(/\s+/g, '_');
    link.href = url;
    link.setAttribute('download', `MDR_Register_${sanitizedName}_${getTodayShamsi().replace(/\//g, '-')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
