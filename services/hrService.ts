import { Personnel, PersonnelContractType, PersonnelPositionHistory, WorkflowStatus } from '../types';
import { SystemAdminService } from './systemAdminService';
import { OrganizationType, Organization, SystemUser } from '../systemAdminTypes';
import { safeSetStorage } from '../src/utils/safeStorage';
import { DatabaseBackupService } from './databaseBackupService';
import { GlobalCacheService } from './globalCacheService';

const HR_STORAGE_KEY = 'hamyar_hr_personnel';
const DELETED_PERSONNEL_KEY = 'hamyar_deleted_personnel';

export interface DeletedPersonnelTombstone {
  id: string;
  personnelCode?: string;
  nationalCode?: string;
  fullName?: string;
  deletedAt: number;
}

const requestImmediateSync = () => {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('hamyar_request_immediate_sync'));
    }
    void DatabaseBackupService.flushPendingSync([
      HR_STORAGE_KEY,
      DELETED_PERSONNEL_KEY,
      'system_admin_users',
      'hamyar_deleted_accounts'
    ]).catch(() => {});
  } catch {}
};

// Initial personnel list is empty by default
const INITIAL_PERSONNEL: Personnel[] = [];

export interface UserHRProfile {
  personnel?: Personnel;
  systemUser?: SystemUser;
  orgId: string;
  orgType: OrganizationType;
  organization?: Organization;
  jobLevel: string;
  jobTitle: string;
  department: string;
  fullName: string;
  photo?: string;
  signature?: string;
  roleKey: string;
}

export const toEnglishDigits = (val?: string): string => {
  if (!val) return '';
  return String(val)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim();
};

export const normalizeJobLevel = (level?: string): string => {
  const trimmed = (level || '').trim();
  if (trimmed === 'سرپرست کارگاه (مسئول پروژه)') {
    return 'سرپرست کارگاه';
  }
  return trimmed;
};

export const validateIranianNationalCode = (rawCode?: string): { valid: boolean; normalized: string; message?: string } => {
  const code = toEnglishDigits(rawCode).replace(/[\s-]/g, '');
  if (!code) return { valid: true, normalized: '' };
  if (!/^\d{10}$/.test(code)) {
    return { valid: false, normalized: code, message: 'کد ملی باید دقیقاً ۱۰ رقم عددی باشد.' };
  }
  if (/^(\d)\1{9}$/.test(code)) {
    return { valid: false, normalized: code, message: 'کد ملی واردشده معتبر نیست.' };
  }
  const check = Number(code[9]);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(code[i]) * (10 - i);
  }
  const rem = sum % 11;
  const expected = rem < 2 ? rem : 11 - rem;
  if (check !== expected) {
    return { valid: false, normalized: code, message: 'رقم کنترلی کد ملی صحیح نمی‌باشد.' };
  }
  return { valid: true, normalized: code };
};

export const validateIranianMobile = (rawMobile?: string): { valid: boolean; normalized: string; message?: string } => {
  const mobile = toEnglishDigits(rawMobile).replace(/[\s-]/g, '');
  if (!mobile) return { valid: true, normalized: '' };
  if (!/^09\d{9}$/.test(mobile)) {
    return { valid: false, normalized: mobile, message: 'شماره همراه باید ۱۱ رقم و با ۰۹ شروع شود.' };
  }
  return { valid: true, normalized: mobile };
};

export const validateEmailFormat = (rawEmail?: string): { valid: boolean; normalized: string; message?: string } => {
  const email = toEnglishDigits(rawEmail).trim();
  if (!email) return { valid: true, normalized: '' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, normalized: email, message: 'فرمت پست الکترونیک صحیح نیست.' };
  }
  return { valid: true, normalized: email };
};

export const calculatePersonnelCompleteness = (p: Personnel): { score: number; missing: string[] } => {
  const checks: { label: string; ok: boolean }[] = [
    { label: 'عکس پرسنلی', ok: Boolean(p.photo) },
    { label: 'کد ملی', ok: Boolean(p.nationalCode && p.nationalCode.trim()) },
    { label: 'شماره همراه', ok: Boolean(p.mobile && p.mobile.trim()) },
    { label: 'تحصیلات و رشته', ok: Boolean(p.educationDegree && p.fieldOfStudy?.trim()) },
    { label: 'قرارداد و بیمه', ok: Boolean(p.contractType && (p.insuranceNumber?.trim() || p.insuranceType === 'NONE')) },
    { label: 'سوابق کاری', ok: Boolean(p.workExperiences && p.workExperiences.length > 0) },
    { label: 'مهارت‌ها', ok: Boolean(p.skills && p.skills.length > 0) },
    { label: 'امضای الکترونیکی', ok: Boolean(p.signature) },
    { label: 'حساب کاربری سیستم', ok: Boolean(p.userId) },
  ];
  const passed = checks.filter((c) => c.ok).length;
  const missing = checks.filter((c) => !c.ok).map((c) => c.label);
  return {
    score: Math.round((passed / checks.length) * 100),
    missing,
  };
};

// Accurate Jalali (Shamsi) to Julian Day Number conversion for expiry comparisons
export const parseShamsiDateToJdn = (shamsiStr?: string): number | null => {
  if (!shamsiStr) return null;
  const clean = toEnglishDigits(shamsiStr).replace(/-/g, '/').trim();
  const match = clean.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) return null;
  const jy = parseInt(match[1], 10);
  const jm = parseInt(match[2], 10);
  const jd = parseInt(match[3], 10);
  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12 || jd < 1 || jd > 31) return null;

  const epbase = jy - (jy >= 0 ? 474 : 473);
  const epyear = 474 + (epbase % 2820);
  return (
    jd +
    (jm <= 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186) +
    Math.floor((epyear * 682 - 110) / 2816) +
    (epyear - 1) * 365 +
    Math.floor(epbase / 2820) * 1029983 +
    (1948320 - 1)
  );
};

export const getTodayShamsiJdn = (): number => {
  const faDate = toEnglishDigits(new Date().toLocaleDateString('fa-IR'));
  const parsed = parseShamsiDateToJdn(faDate);
  if (parsed !== null) return parsed;
  // Fallback from Gregorian Date
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return (
    d +
    Math.floor((153 * mm + 2) / 5) +
    365 * yy +
    Math.floor(yy / 4) -
    Math.floor(yy / 100) +
    Math.floor(yy / 400) -
    32045
  );
};

export type ExpiryStatusKind = 'EXPIRED' | 'EXPIRING_SOON' | 'VALID' | 'UNKNOWN';

export interface ExpiryCheckResult {
  status: ExpiryStatusKind;
  daysLeft: number | null;
  label: string;
}

export const getExpiryStatus = (expiryDate?: string, thresholdDays = 30): ExpiryCheckResult => {
  if (!expiryDate || !expiryDate.trim()) {
    return { status: 'UNKNOWN', daysLeft: null, label: 'نامشخص' };
  }
  const targetJdn = parseShamsiDateToJdn(expiryDate);
  if (targetJdn === null) {
    return { status: 'UNKNOWN', daysLeft: null, label: 'تاریخ نامعتبر' };
  }
  const todayJdn = getTodayShamsiJdn();
  const daysLeft = targetJdn - todayJdn;
  if (daysLeft < 0) {
    const overdue = Math.abs(daysLeft);
    return {
      status: 'EXPIRED',
      daysLeft,
      label: overdue === 0 ? 'امروز منقضی شده' : `منقضی شده (${overdue.toLocaleString('fa-IR')} روز پیش)`,
    };
  }
  if (daysLeft <= thresholdDays) {
    return {
      status: 'EXPIRING_SOON',
      daysLeft,
      label: daysLeft === 0 ? 'انقضا امروز' : `${daysLeft.toLocaleString('fa-IR')} روز تا انقضا`,
    };
  }
  return {
    status: 'VALID',
    daysLeft,
    label: `معتبر (${daysLeft.toLocaleString('fa-IR')} روز مانده)`,
  };
};

export interface PersonnelExpiryAlert {
  personnelId: string;
  personnelName: string;
  personnelCode: string;
  orgId: string;
  kind: 'CONTRACT' | 'CERTIFICATE';
  itemTitle: string;
  expiryDate: string;
  status: 'EXPIRED' | 'EXPIRING_SOON';
  daysLeft: number;
  label: string;
}

export const getPersonnelExpiryAlerts = (p: Personnel, thresholdDays = 30): PersonnelExpiryAlert[] => {
  if (p.employmentStatus === 'TERMINATED') return [];
  const alerts: PersonnelExpiryAlert[] = [];

  if (p.contractType !== 'PERMANENT' && p.contractEndDate) {
    const res = getExpiryStatus(p.contractEndDate, thresholdDays);
    if ((res.status === 'EXPIRED' || res.status === 'EXPIRING_SOON') && res.daysLeft !== null) {
      alerts.push({
        personnelId: p.id,
        personnelName: p.fullName,
        personnelCode: p.personnelCode,
        orgId: p.orgId,
        kind: 'CONTRACT',
        itemTitle: `قرارداد کار (${getContractTypeLabel(p.contractType)})`,
        expiryDate: p.contractEndDate,
        status: res.status,
        daysLeft: res.daysLeft,
        label: res.label,
      });
    }
  }

  (p.certificates || []).forEach((cert) => {
    if (!cert.expiryDate) return;
    const res = getExpiryStatus(cert.expiryDate, thresholdDays);
    if ((res.status === 'EXPIRED' || res.status === 'EXPIRING_SOON') && res.daysLeft !== null) {
      alerts.push({
        personnelId: p.id,
        personnelName: p.fullName,
        personnelCode: p.personnelCode,
        orgId: p.orgId,
        kind: 'CERTIFICATE',
        itemTitle: cert.title || 'گواهینامه تخصصی / ایمنی',
        expiryDate: cert.expiryDate,
        status: res.status,
        daysLeft: res.daysLeft,
        label: res.label,
      });
    }
  });

  return alerts.sort((a, b) => a.daysLeft - b.daysLeft);
};

export const getPortfolioExpirySummary = (list: Personnel[], thresholdDays = 30) => {
  const alerts: PersonnelExpiryAlert[] = [];
  let expiredPersonnelCount = 0;
  let expiringSoonPersonnelCount = 0;

  list.forEach((p) => {
    const pAlerts = getPersonnelExpiryAlerts(p, thresholdDays);
    if (pAlerts.length > 0) {
      alerts.push(...pAlerts);
      if (pAlerts.some((a) => a.status === 'EXPIRED')) {
        expiredPersonnelCount++;
      } else {
        expiringSoonPersonnelCount++;
      }
    }
  });

  alerts.sort((a, b) => a.daysLeft - b.daysLeft);
  return {
    expiredCount: alerts.filter((a) => a.status === 'EXPIRED').length,
    expiringSoonCount: alerts.filter((a) => a.status === 'EXPIRING_SOON').length,
    expiredPersonnelCount,
    expiringSoonPersonnelCount,
    alerts,
  };
};

export const getContractTypeLabel = (ct?: PersonnelContractType | string): string => {
  switch (ct) {
    case 'PERMANENT':
      return 'دائمی / رسمی';
    case 'FIXED_TERM':
      return 'مدت معین';
    case 'PROJECT_BASED':
      return 'پروژه‌ای';
    case 'CONSULTING':
      return 'مشاوره‌ای / پاره‌وقت';
    case 'DAILY_WAGE':
      return 'روزمزد / کارگاهی';
    default:
      return 'تعیین نشده';
  }
};

export const getInsuranceTypeLabel = (it?: string): string => {
  switch (it) {
    case 'TAMIN':
      return 'بیمه تأمین اجتماعی';
    case 'OTHER':
      return 'بیمه تکمیلی / سایر';
    case 'NONE':
      return 'فاقد بیمه';
    default:
      return 'ثبت نشده';
  }
};

export const getCertificateCategoryLabel = (cat?: string): string => {
  switch (cat) {
    case 'HSE':
      return 'ایمنی و بهداشت (HSE)';
    case 'TECHNICAL':
      return 'تخصصی و فنی مهندسی';
    case 'MANAGEMENT':
      return 'مدیریت پروژه و کنترل';
    case 'INSURANCE':
      return 'بیمه‌ای و کارگزینی';
    default:
      return 'سایر مدارک';
  }
};

export const getAttachmentCategoryLabel = (cat?: string): string => {
  switch (cat) {
    case 'ID_CARD':
      return 'کارت ملی';
    case 'BIRTH_CERT':
      return 'شناسنامه';
    case 'EDUCATION':
      return 'مدرک تحصیلی';
    case 'CONTRACT':
      return 'نسخه قرارداد';
    case 'INSURANCE':
      return 'سوابق / دفترچه بیمه';
    case 'HSE_CERT':
      return 'گواهینامه ایمنی / تخصصی';
    default:
      return 'سایر مدارک';
  }
};

export const HRService = {
  getDeletedPersonnelTombstones: (): DeletedPersonnelTombstone[] => {
    return GlobalCacheService.getParsedArray<DeletedPersonnelTombstone>(DELETED_PERSONNEL_KEY, []);
  },

  isPersonnelTombstoned: (p: any, tombstones: DeletedPersonnelTombstone[]): boolean => {
    if (!p || !Array.isArray(tombstones) || tombstones.length === 0) return false;
    const pId = String(p.id || '').trim();
    const pCode = toEnglishDigits(p.personnelCode).toLowerCase();
    const pNat = toEnglishDigits(p.nationalCode).replace(/[\s-]/g, '');
    const pUpdatedAt = Number(p.updatedAt || 0);

    return tombstones.some(t => {
      if (!t) return false;
      const matches =
        (t.id && pId && String(t.id).trim() === pId) ||
        (t.personnelCode && pCode && toEnglishDigits(t.personnelCode).toLowerCase() === pCode) ||
        (t.nationalCode && pNat && toEnglishDigits(t.nationalCode).replace(/[\s-]/g, '') === pNat);
      if (!matches) return false;
      return !(pUpdatedAt > Number(t.deletedAt || 0));
    });
  },

  recordDeletedPersonnelTombstones: (items: Array<Partial<Personnel>>) => {
    if (!items || items.length === 0) return;
    try {
      const existing = HRService.getDeletedPersonnelTombstones();
      const map = new Map<string, DeletedPersonnelTombstone>();
      existing.forEach(t => {
        if (t?.id) map.set(String(t.id), t);
      });
      const now = Date.now();
      items.forEach(p => {
        if (!p?.id) return;
        map.set(String(p.id), {
          id: String(p.id),
          personnelCode: toEnglishDigits(p.personnelCode),
          nationalCode: toEnglishDigits(p.nationalCode).replace(/[\s-]/g, ''),
          fullName: p.fullName,
          deletedAt: now
        });
      });
      const merged = Array.from(map.values())
        .sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0))
        .slice(0, 500);
      localStorage.setItem(DELETED_PERSONNEL_KEY, JSON.stringify(merged));
    } catch {}
  },

  getPersonnelList: (orgId?: string): Personnel[] => {
    const cached = GlobalCacheService.getComputed<Personnel[]>(
      'hr_personnel_normalized',
      [HR_STORAGE_KEY, DELETED_PERSONNEL_KEY],
      () => {
        try {
          const parsed = GlobalCacheService.getParsed<any>(HR_STORAGE_KEY, []);
          let list: Personnel[] = Array.isArray(parsed) ? parsed.slice() : [];

          // Remove legacy mock demo seed personnel if present, purge tombstoned personnel, and normalize jobLevel
          let modified = false;
          if (list.some(p => p.id && p.id.startsWith('hr-'))) {
            list = list.filter(p => !p.id.startsWith('hr-'));
            modified = true;
          }

          const tombstones = HRService.getDeletedPersonnelTombstones();
          if (tombstones.length > 0) {
            const beforeCount = list.length;
            list = list.filter(p => !HRService.isPersonnelTombstoned(p, tombstones));
            if (list.length !== beforeCount) {
              modified = true;
            }
          }

          list = list.map(p => {
            const normalizedLevel = normalizeJobLevel(p.jobLevel);
            if (normalizedLevel !== p.jobLevel) {
              modified = true;
              return { ...p, jobLevel: normalizedLevel };
            }
            return p;
          });
          if (modified) {
            safeSetStorage(HR_STORAGE_KEY, list);
          }

          return list;
        } catch (e) {
          console.error('Error loading HR personnel:', e);
          return [];
        }
      }
    );

    if (orgId && orgId !== 'ALL') {
      return cached.filter(p => p.orgId === orgId);
    }
    return cached.slice();
  },

  getPersonnelById: (id: string): Personnel | undefined => {
    if (!id) return undefined;
    const byId = GlobalCacheService.getComputed<Map<string, Personnel>>(
      'hr_personnel_by_id',
      [HR_STORAGE_KEY, DELETED_PERSONNEL_KEY],
      () => {
        const map = new Map<string, Personnel>();
        HRService.getPersonnelList().forEach((p) => {
          if (p?.id) map.set(p.id, p);
        });
        return map;
      }
    );
    return byId.get(id);
  },

  getPersonnelByOrg: (orgId: string): Personnel[] => {
    if (!orgId || orgId === 'ALL') {
      return HRService.getPersonnelList();
    }
    return HRService.getPersonnelList(orgId);
  },

  getPersonnelByUserId: (userId: string): Personnel | undefined => {
    if (!userId) return undefined;
    const byUserId = GlobalCacheService.getComputed<Map<string, Personnel>>(
      'hr_personnel_by_user_id',
      [HR_STORAGE_KEY, DELETED_PERSONNEL_KEY],
      () => {
        const map = new Map<string, Personnel>();
        HRService.getPersonnelList().forEach((p) => {
          if (p?.userId) map.set(p.userId, p);
        });
        return map;
      }
    );
    return byUserId.get(userId);
  },

  // Get list of personnel in an org who DO NOT have a system user account assigned yet
  // Or if currently editing a user, include the personnel currently assigned to that user
  getAvailablePersonnelForUserCreation: (orgId: string, currentPersonnelId?: string): Personnel[] => {
    const isAllOrgs = !orgId || orgId === 'ALL';
    const list = isAllOrgs ? HRService.getPersonnelList() : HRService.getPersonnelList(orgId);
    const orgUsers = isAllOrgs
      ? SystemAdminService.getUsers().filter(u => u.orgId !== 'SYSTEM' && u.role !== 'SYSTEM_ADMIN')
      : SystemAdminService.getUsersByOrg(orgId);
    const userIds = new Set(orgUsers.map(u => String(u.id)));
    const linkedPersonnelIds = new Set(orgUsers.map(u => u.personnelId).filter(Boolean).map(String));

    return list.filter(p => {
      // Must be active employee
      if (p.employmentStatus !== 'ACTIVE') return false;
      if (p.id === currentPersonnelId) return true;
      const hasActiveUserLink =
        (p.userId && userIds.has(String(p.userId))) ||
        linkedPersonnelIds.has(String(p.id));
      return !hasActiveUserLink;
    });
  },

  canManagePersonnel: (currentUserRole?: string | null, targetPersonnel?: Personnel): boolean => {
    const currentUser = SystemAdminService.getCurrentUser();
    const role = currentUserRole || currentUser?.role || localStorage.getItem('user_role');
    
    // Allow SYSTEM_ADMIN, ORG_ADMIN (مدیر پروژه / مدیر ارشد سازمان), ORG_MANAGER (سرپرست کارگاه)
    const isAllowedToManage = role === 'SYSTEM_ADMIN' || role === 'ORG_ADMIN' || role === 'ORG_MANAGER' ||
      currentUser?.jobLevel === 'سرپرست کارگاه' || currentUser?.jobLevel === 'سرپرست کارگاه (مسئول پروژه)' ||
      currentUser?.jobLevel === 'مدیر پروژه' || currentUser?.jobLevel === 'مدیر ارشد سازمان' ||
      currentUser?.jobTitle === 'سرپرست کارگاه' || currentUser?.jobTitle === 'مدیر پروژه';

    if (!isAllowedToManage) {
      return false;
    }

    // If targetPersonnel is specified
    if (targetPersonnel) {
      const users = SystemAdminService.getUsers();
      const linkedUser = (targetPersonnel.userId ? users.find(u => u.id === targetPersonnel.userId) : null) ||
                         users.find(u => u.personnelId === targetPersonnel.id);

      // Only SYSTEM_ADMIN can manage ORG_ADMIN (مدیر ارشد سازمان / مدیر پروژه)
      if (linkedUser && linkedUser.role === 'ORG_ADMIN') {
        return role === 'SYSTEM_ADMIN';
      }

      if (targetPersonnel.jobLevel === 'مدیر ارشد سازمان' || targetPersonnel.jobLevel === 'مدیر پروژه') {
        return role === 'SYSTEM_ADMIN';
      }

      // If current user is Workshop Supervisor (and not SYSTEM_ADMIN):
      const isWorkshopSupervisor = role === 'ORG_MANAGER' || 
        currentUser?.jobLevel === 'سرپرست کارگاه' || currentUser?.jobLevel === 'سرپرست کارگاه (مسئول پروژه)' ||
        currentUser?.jobTitle === 'سرپرست کارگاه';

      if (isWorkshopSupervisor && role !== 'SYSTEM_ADMIN') {
        // Workshop Supervisor CANNOT edit or delete their OWN dossier
        const isSelf = (currentUser?.id && targetPersonnel.userId === currentUser.id) ||
                       (currentUser?.personnelId && targetPersonnel.id === currentUser.personnelId) ||
                       (currentUser?.username && targetPersonnel.personnelCode && targetPersonnel.personnelCode.toLowerCase() === currentUser.username.toLowerCase());
        if (isSelf) {
          return false;
        }

        // Workshop Supervisor cannot manage another Workshop Supervisor dossier either
        if (targetPersonnel.jobLevel === 'سرپرست کارگاه' || targetPersonnel.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') {
          return false;
        }
      }
    }

    return true;
  },

  savePersonnel: (personnel: Personnel): Personnel => {
    personnel = {
      ...personnel,
      jobLevel: normalizeJobLevel(personnel.jobLevel) || personnel.jobLevel
    };
    const currentUser = SystemAdminService.getCurrentUser();
    const role = currentUser?.role || localStorage.getItem('user_role');
    const isSystemAdmin = role === 'SYSTEM_ADMIN';

    // 1. Only SYSTEM_ADMIN can define or edit ORG_ADMIN / مدیر پروژه
    if (personnel.jobLevel === 'مدیر ارشد سازمان' || personnel.jobLevel === 'مدیر پروژه') {
      if (!isSystemAdmin) {
        throw new Error('تعریف یا ویرایش پرونده پرسنلی مدیر ارشد سازمان (مدیر پروژه) فقط توسط مدیر کل سیستم امکان‌پذیر است.');
      }
    }

    // 2. Only Project Managers (ORG_ADMIN / مدیر پروژه) of the org or SYSTEM_ADMIN can register/set Workshop Supervisor
    if (personnel.jobLevel === 'سرپرست کارگاه' || personnel.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') {
      const isProjectManagerOrAdmin = isSystemAdmin || role === 'ORG_ADMIN' ||
        currentUser?.jobLevel === 'مدیر پروژه' || currentUser?.jobLevel === 'مدیر ارشد سازمان' ||
        currentUser?.jobTitle === 'مدیر پروژه' || currentUser?.jobTitle === 'مدیر ارشد سازمان';

      if (!isProjectManagerOrAdmin) {
        throw new Error('فقط مدیر پروژه سازمان یا مدیر کل سیستم مجاز به ثبت، تعریف یا انتساب سمت سرپرست کارگاه در منابع انسانی می‌باشد.');
      }
    }

    // 3. Workshop Supervisor cannot edit their own dossier
    const isWorkshopSupervisor = role === 'ORG_MANAGER' ||
      currentUser?.jobLevel === 'سرپرست کارگاه' || currentUser?.jobLevel === 'سرپرست کارگاه (مسئول پروژه)' ||
      currentUser?.jobTitle === 'سرپرست کارگاه';

    if (isWorkshopSupervisor && !isSystemAdmin) {
      const isSelf = (currentUser?.id && personnel.userId === currentUser.id) ||
                     (currentUser?.personnelId && personnel.id === currentUser.personnelId) ||
                     (currentUser?.username && personnel.personnelCode && personnel.personnelCode.toLowerCase() === currentUser.username.toLowerCase());
      if (isSelf) {
        throw new Error('سرپرست کارگاه مجاز به ویرایش یا تغییر پرونده پرسنلی خود نمی‌باشد.');
      }
    }

    if (!HRService.canManagePersonnel(role, personnel)) {
      throw new Error('شما دسترسی لازم برای ویرایش یا تغییر این پرونده پرسنلی را ندارید.');
    }

    const list = HRService.getPersonnelList();

    // Normalize & validate identity/contact fields
    const normalizedPersonnelCode = toEnglishDigits(personnel.personnelCode);
    if (!normalizedPersonnelCode) {
      throw new Error('ورود کد پرسنلی الزامی است.');
    }
    const duplicateCode = list.find(
      p => p.id !== personnel.id && toEnglishDigits(p.personnelCode).toLowerCase() === normalizedPersonnelCode.toLowerCase()
    );
    if (duplicateCode) {
      throw new Error(`کد پرسنلی «${normalizedPersonnelCode}» قبلاً برای «${duplicateCode.fullName}» ثبت شده است.`);
    }

    const natCheck = validateIranianNationalCode(personnel.nationalCode);
    if (!natCheck.valid) {
      throw new Error(natCheck.message || 'کد ملی نامعتبر است.');
    }
    if (natCheck.normalized) {
      const duplicateNat = list.find(
        p => p.id !== personnel.id && toEnglishDigits(p.nationalCode).replace(/[\s-]/g, '') === natCheck.normalized
      );
      if (duplicateNat) {
        throw new Error(`کد ملی «${natCheck.normalized}» قبلاً برای «${duplicateNat.fullName}» ثبت شده است.`);
      }
    }

    const mobileCheck = validateIranianMobile(personnel.mobile);
    if (!mobileCheck.valid) {
      throw new Error(mobileCheck.message || 'شماره همراه نامعتبر است.');
    }

    const emailCheck = validateEmailFormat(personnel.email);
    if (!emailCheck.valid) {
      throw new Error(emailCheck.message || 'پست الکترونیک نامعتبر است.');
    }

    // 4. Project Manager can define at most ONE Workshop Supervisor per organization (bypassed for SYSTEM_ADMIN)
    if ((personnel.jobLevel === 'سرپرست کارگاه' || personnel.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') && !isSystemAdmin) {
      const existingSupervisor = list.find(p => 
        p.id !== personnel.id &&
        p.orgId === personnel.orgId &&
        (p.jobLevel === 'سرپرست کارگاه' || p.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') &&
        p.employmentStatus !== 'TERMINATED'
      );
      if (existingSupervisor) {
        throw new Error(`برای این سازمان قبلاً «${existingSupervisor.fullName}» به عنوان سرپرست کارگاه تعریف شده است. مدیر پروژه حداکثر می‌تواند یک سرپرست کارگاه تعریف نماید.`);
      }
    }
    const index = list.findIndex(p => p.id === personnel.id);
    const prevRecord = index >= 0 ? list[index] : undefined;
    const todayShamsi = new Date().toLocaleDateString('fa-IR');
    const actorName = currentUser?.fullName || currentUser?.username || 'مدیر سیستم';

    // Track automatic position & contract history
    const history: PersonnelPositionHistory[] = Array.isArray(personnel.positionHistory)
      ? [...personnel.positionHistory]
      : (Array.isArray(prevRecord?.positionHistory) ? [...prevRecord.positionHistory] : []);

    const makeHistoryId = () =>
      'hist-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);

    if (!prevRecord) {
      if (history.length === 0) {
        history.push({
          id: makeHistoryId(),
          date: personnel.hireDate || todayShamsi,
          changeType: 'HIRE',
          toJobLevel: personnel.jobLevel,
          toDepartment: personnel.department || 'عمومی',
          note: `ثبت اولیه پرونده در سمت ${personnel.jobLevel}`,
          actorName,
        });
      }
    } else {
      if (prevRecord.jobLevel !== personnel.jobLevel || (prevRecord.department || '') !== (personnel.department || '')) {
        history.unshift({
          id: makeHistoryId(),
          date: todayShamsi,
          changeType: prevRecord.jobLevel !== personnel.jobLevel ? 'PROMOTION' : 'TRANSFER',
          fromJobLevel: prevRecord.jobLevel,
          toJobLevel: personnel.jobLevel,
          fromDepartment: prevRecord.department,
          toDepartment: personnel.department,
          note:
            prevRecord.jobLevel !== personnel.jobLevel
              ? `تغییر سمت از «${prevRecord.jobLevel}» به «${personnel.jobLevel}»`
              : `انتقال واحد از «${prevRecord.department || 'عمومی'}» به «${personnel.department || 'عمومی'}»`,
          actorName,
        });
      }
      if (prevRecord.employmentStatus !== personnel.employmentStatus) {
        const statusLbl = (s?: string) =>
          s === 'ACTIVE' ? 'شاغل (فعال)' : s === 'ON_LEAVE' ? 'مرخصی / تعلیق' : 'قطع همکاری';
        history.unshift({
          id: makeHistoryId(),
          date: todayShamsi,
          changeType: 'STATUS_CHANGE',
          note: `تغییر وضعیت اشتغال از «${statusLbl(prevRecord.employmentStatus)}» به «${statusLbl(personnel.employmentStatus)}»`,
          actorName,
        });
      }
      if (
        personnel.contractEndDate &&
        prevRecord.contractEndDate !== personnel.contractEndDate
      ) {
        history.unshift({
          id: makeHistoryId(),
          date: todayShamsi,
          changeType: 'CONTRACT_RENEWAL',
          note: prevRecord.contractEndDate
            ? `تمدید / تغییر تاریخ پایان قرارداد از ${prevRecord.contractEndDate} به ${personnel.contractEndDate}`
            : `ثبت تاریخ پایان قرارداد: ${personnel.contractEndDate}`,
          actorName,
        });
      }
    }

    // Ensure fullName is computed
    const fullName = personnel.fullName?.trim() || `${personnel.firstName.trim()} ${personnel.lastName.trim()}`;
    const updatedPersonnel: Personnel = {
      ...personnel,
      personnelCode: normalizedPersonnelCode,
      nationalCode: natCheck.normalized,
      mobile: mobileCheck.normalized,
      email: emailCheck.normalized,
      fullName,
      positionHistory: history.slice(0, 40),
      createdAt: personnel.createdAt || todayShamsi,
      updatedAt: Date.now()
    };

    if (index >= 0) {
      list[index] = updatedPersonnel;
    } else {
      list.push(updatedPersonnel);
    }

    safeSetStorage(HR_STORAGE_KEY, list);

    // Clear any matching deletion tombstone when intentionally creating/updating this personnel
    try {
      const tombstones = HRService.getDeletedPersonnelTombstones();
      if (tombstones.length > 0) {
        const pIdStr = String(updatedPersonnel.id || '').trim();
        const pCodeLow = normalizedPersonnelCode.toLowerCase();
        const pNatNorm = (natCheck.normalized || '').replace(/[\s-]/g, '');
        const filteredTombstones = tombstones.filter(t => {
          if (!t) return false;
          if (t.id && String(t.id).trim() === pIdStr) return false;
          if (t.personnelCode && toEnglishDigits(t.personnelCode).toLowerCase() === pCodeLow) return false;
          if (pNatNorm && t.nationalCode && toEnglishDigits(t.nationalCode).replace(/[\s-]/g, '') === pNatNorm) return false;
          return true;
        });
        if (filteredTombstones.length !== tombstones.length) {
          localStorage.setItem(DELETED_PERSONNEL_KEY, JSON.stringify(filteredTombstones));
        }
      }
    } catch {}

    // Synchronize signature, avatar, employment termination lock, and user data if linked to a system user
    try {
      const users = SystemAdminService.getUsers();
      const normName = (s?: string) => (s || '').replace(/[\u200C\u200B]/g, ' ').trim().toLowerCase();
      const linkedUser = users.find(u => 
        (updatedPersonnel.userId && u.id === updatedPersonnel.userId) ||
        u.personnelId === updatedPersonnel.id ||
        (updatedPersonnel.personnelCode && (u.username === updatedPersonnel.personnelCode || u.username === `user_${updatedPersonnel.personnelCode}`)) ||
        (updatedPersonnel.fullName && u.fullName && normName(u.fullName) === normName(updatedPersonnel.fullName) && u.orgId === updatedPersonnel.orgId)
      );
      if (linkedUser) {
        linkedUser.orgId = updatedPersonnel.orgId;
        linkedUser.personnelId = updatedPersonnel.id;
        linkedUser.fullName = updatedPersonnel.fullName;
        linkedUser.jobLevel = updatedPersonnel.jobLevel;
        linkedUser.jobTitle = updatedPersonnel.jobTitle || '';
        linkedUser.department = updatedPersonnel.department || '';
        linkedUser.mobile = updatedPersonnel.mobile;
        linkedUser.email = updatedPersonnel.email;
        linkedUser.avatar = updatedPersonnel.photo;
        linkedUser.signature = updatedPersonnel.signature;
        linkedUser.signatureDate = updatedPersonnel.signatureDate;
        if (updatedPersonnel.employmentStatus === 'TERMINATED') {
          linkedUser.isActive = false;
        }
        if (updatedPersonnel.projectIds && updatedPersonnel.projectIds.length > 0) {
          linkedUser.projectIds = updatedPersonnel.projectIds;
        }
        try {
          SystemAdminService.saveUser(linkedUser);
        } catch (saveUserErr) {
          // Ensure avatar, termination state & profile fields still persist on the linked user record even if role/project validation differs
          const rawUsers = localStorage.getItem('system_admin_users');
          if (rawUsers) {
            const parsedUsers = JSON.parse(rawUsers);
            if (Array.isArray(parsedUsers)) {
              const uIdx = parsedUsers.findIndex((u: any) => u.id === linkedUser.id);
              if (uIdx >= 0) {
                parsedUsers[uIdx] = {
                  ...parsedUsers[uIdx],
                  avatar: updatedPersonnel.photo,
                  personnelId: updatedPersonnel.id,
                  isActive: updatedPersonnel.employmentStatus === 'TERMINATED' ? false : parsedUsers[uIdx].isActive,
                };
                localStorage.setItem('system_admin_users', JSON.stringify(parsedUsers));
              }
            }
          }
          console.warn('Fallback user sync applied:', saveUserErr);
        }
      }
    } catch (err) {
      console.warn('Could not sync user with personnel changes:', err);
    }

    // Dispatch live profile sync events & immediate server sync
    try {
      window.dispatchEvent(new Event('hr-personnel-updated'));
      window.dispatchEvent(new Event('users-updated'));
      window.dispatchEvent(new Event('user-changed'));
    } catch (e) {}
    requestImmediateSync();

    // Audit log
    SystemAdminService.addAuditLog({
      action: index >= 0 ? 'UPDATE_PERSONNEL' : 'CREATE_PERSONNEL',
      details: `${index >= 0 ? 'ویرایش' : 'ثبت'} پرسنل ${fullName} (کد: ${updatedPersonnel.personnelCode}) در منابع انسانی${updatedPersonnel.employmentStatus === 'TERMINATED' ? ' (قطع همکاری و مسدودسازی اکانت)' : ''}`,
      source: 'منابع انسانی',
      sourceType: 'HR'
    });

    return updatedPersonnel;
  },

  // Get user's registered electronic signature
  getSignatureByUserId: (userId?: string): string | undefined => {
    if (!userId) return undefined;
    const personnel = HRService.getPersonnelByUserId(userId);
    if (personnel?.signature) {
      return personnel.signature;
    }
    const users = SystemAdminService.getUsers();
    const u = users.find(user => user.id === userId);
    return u?.signature;
  },

  // Get personnel's registered electronic signature
  getSignatureByPersonnelId: (personnelId?: string): string | undefined => {
    if (!personnelId) return undefined;
    const personnel = HRService.getPersonnelById(personnelId);
    return personnel?.signature;
  },

  // Generate a distinct, realistic Persian electronic signature SVG data URL
  generateDefaultSignature: (user?: { fullName?: string; username?: string; jobTitle?: string } | null): string => {
    const name = user?.fullName || user?.username || 'امضاء';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 70" width="180" height="70">
      <path d="M 20,45 Q 50,15 80,40 T 130,35 Q 155,25 165,48 Q 135,58 95,54 Q 50,58 20,45 Z" fill="none" stroke="#1e3a8a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 35,30 Q 65,10 95,28 Q 125,46 150,22" fill="none" stroke="#2563eb" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M 45,50 C 75,62 115,62 145,46" fill="none" stroke="#1d4ed8" stroke-width="1.8" stroke-linecap="round"/>
      <text x="90" y="65" font-family="Tahoma, Arial, sans-serif" font-size="11" font-weight="bold" fill="#1e3a8a" text-anchor="middle">${name}</text>
    </svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  },

  // General resolver for user / actor signature - HR Personnel dossier is primary source of truth
  getUserSignature: (user?: { id?: string; username?: string; fullName?: string; personnelId?: string; signature?: string } | null): string | undefined => {
    if (!user) return undefined;

    const normName = (s?: string) => {
      if (!s) return '';
      return s
        .replace(/[\u200C\u200B]/g, ' ')
        .replace(/[ي]/g, 'ی')
        .replace(/[ك]/g, 'ک')
        .replace(/[آأإ]/g, 'ا')
        .replace(/الله/g, 'اله')
        .replace(/^(مهندس|دکتر|آقای|خانم|سرکار\s+خانم|استاد)\s+/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    };

    // 1. Query HR Personnel dossier FIRST by personnelId
    if (user.personnelId) {
      const sig = HRService.getSignatureByPersonnelId(user.personnelId);
      if (sig) return sig;
    }

    // 2. Query HR Personnel dossier by userId
    if (user.id) {
      const pByUserId = HRService.getPersonnelByUserId(user.id);
      if (pByUserId?.signature) return pByUserId.signature;

      const sig = HRService.getSignatureByUserId(user.id);
      if (sig) return sig;

      const sysUser = SystemAdminService.getUsers().find(u => u.id === user.id || u.username === user.username);
      if (sysUser?.signature) return sysUser.signature;
    }

    // 3. Query HR Personnel dossier by normalized fullName
    if (user.fullName) {
      const targetNorm = normName(user.fullName);
      if (targetNorm) {
        const pList = HRService.getPersonnelList();
        const pMatch = pList.find(item => normName(item.fullName) === targetNorm);
        if (pMatch?.signature) return pMatch.signature;

        const sysUsers = SystemAdminService.getUsers();
        const uMatch = sysUsers.find(u => normName(u.fullName) === targetNorm);
        if (uMatch?.signature) return uMatch.signature;
      }
    }

    // 4. Fallback to signature directly on user object if HR search yielded nothing
    if (user.signature) {
      return user.signature;
    }

    // 5. Fallback to auto-generated official digital signature SVG
    return HRService.generateDefaultSignature(user);
  },

  // Save/register user electronic signature into user/personnel record
  saveUserSignature: (userId: string, signature: string): void => {
    if (!userId || !signature) return;
    const users = SystemAdminService.getUsers();
    const targetUser = users.find(u => u.id === userId || u.username === userId);
    if (targetUser) {
      targetUser.signature = signature;
      SystemAdminService.saveUser(targetUser);
    }
    const personnel = HRService.getPersonnelByUserId(userId);
    if (personnel) {
      personnel.signature = signature;
      const list = HRService.getPersonnelList();
      const idx = list.findIndex(p => p.id === personnel.id);
      if (idx >= 0) {
        list[idx].signature = signature;
        localStorage.setItem(HR_STORAGE_KEY, JSON.stringify(list));
      }
    }
  },

  deletePersonnel: (id: string, options?: { deleteLinkedAccount?: boolean }): boolean => {
    const target = HRService.getPersonnelById(id);
    if (!target) return false;

    if (!HRService.canManagePersonnel(undefined, target)) {
      if (target.jobLevel === 'مدیر ارشد سازمان' || target.jobLevel === 'مدیر پروژه') {
        throw new Error('حذف پرونده پرسنلی مدیر ارشد سازمان فقط توسط مدیر کل سیستم امکان‌پذیر است.');
      }
      throw new Error('شما مجاز به حذف این پرونده پرسنلی نمی‌باشید.');
    }

    const currentUser = SystemAdminService.getCurrentUser();
    const currentUserRole = currentUser?.role || localStorage.getItem('user_role');

    const users = SystemAdminService.getUsers();
    const linkedUser = users.find(u => (target.userId && u.id === target.userId) || u.personnelId === target.id);
    let deletedLinkedAccount = false;

    if (linkedUser) {
      const wantsAccountDelete = options?.deleteLinkedAccount === true;
      if (wantsAccountDelete) {
        if (linkedUser.id === currentUser?.id || linkedUser.username.trim().toLowerCase() === currentUser?.username?.trim().toLowerCase()) {
          throw new Error('حذف حساب کاربری متصل به خودتان امکان‌پذیر نیست.');
        }
        if (linkedUser.role === 'ORG_ADMIN' && currentUserRole !== 'SYSTEM_ADMIN') {
          throw new Error('حذف حساب مدیر ارشد سازمان فقط توسط مدیر کل سیستم امکان‌پذیر است.');
        }
        SystemAdminService.deleteUser(linkedUser.id, { skipPersonnelUnlink: true });
        deletedLinkedAccount = true;
      } else {
        if (linkedUser.isActive && currentUserRole !== 'SYSTEM_ADMIN') {
          throw new Error(`این پرسنل دارای حساب کاربری فعال (${linkedUser.username}) در سامانه می‌باشد. گزینه حذف هم‌زمان حساب کاربری را انتخاب کنید یا ابتدا حساب را حذف نمایید.`);
        }
        linkedUser.personnelId = undefined;
        if (currentUserRole === 'SYSTEM_ADMIN' && linkedUser.role !== 'SYSTEM_ADMIN') {
          linkedUser.isActive = false;
        }
        try {
          SystemAdminService.saveUser(linkedUser);
        } catch {
          try {
            const rawUsers = localStorage.getItem('system_admin_users');
            if (rawUsers) {
              const parsedUsers = JSON.parse(rawUsers);
              if (Array.isArray(parsedUsers)) {
                const uIdx = parsedUsers.findIndex((u: any) => u.id === linkedUser.id);
                if (uIdx >= 0) {
                  parsedUsers[uIdx] = {
                    ...parsedUsers[uIdx],
                    personnelId: undefined,
                    isActive: currentUserRole === 'SYSTEM_ADMIN' && parsedUsers[uIdx].role !== 'SYSTEM_ADMIN' ? false : parsedUsers[uIdx].isActive,
                  };
                  localStorage.setItem('system_admin_users', JSON.stringify(parsedUsers));
                }
              }
            }
          } catch {}
        }
      }
    }

    // Record persistent tombstone BEFORE removing so remote poll/sync can never resurrect this personnel
    HRService.recordDeletedPersonnelTombstones([target]);

    const list = HRService.getPersonnelList().filter(p => p.id !== id);
    localStorage.setItem(HR_STORAGE_KEY, JSON.stringify(list));

    try {
      window.dispatchEvent(new Event('hr-personnel-updated'));
      window.dispatchEvent(new Event('users-updated'));
      window.dispatchEvent(new Event('user-changed'));
    } catch {}
    requestImmediateSync();

    SystemAdminService.addAuditLog({
      action: 'DELETE_PERSONNEL',
      details: `حذف پرونده پرسنلی ${target.fullName} (کد: ${target.personnelCode})${deletedLinkedAccount && linkedUser ? ` همراه با حذف کامل حساب کاربری (${linkedUser.username})` : ''}`,
      source: 'منابع انسانی',
      sourceType: 'HR'
    });

    return true;
  },

  deleteAllPersonnel: (orgId?: string): boolean => {
    const currentUser = SystemAdminService.getCurrentUser();
    const currentUserRole = currentUser?.role || localStorage.getItem('user_role');
    if (currentUserRole !== 'SYSTEM_ADMIN') {
      throw new Error('حذف کلیه پرونده‌های پرسنلی فقط توسط مدیر کل سیستم امکان‌پذیر است.');
    }

    const allPersonnel = HRService.getPersonnelList();
    let remainingPersonnel: Personnel[] = [];
    let removedPersonnel: Personnel[] = [];

    if (orgId && orgId !== 'ALL') {
      remainingPersonnel = allPersonnel.filter(p => p.orgId !== orgId);
      removedPersonnel = allPersonnel.filter(p => p.orgId === orgId);
    } else {
      remainingPersonnel = [];
      removedPersonnel = allPersonnel;
    }

    HRService.recordDeletedPersonnelTombstones(removedPersonnel);

    // Unlink personnelId from users
    const users = SystemAdminService.getUsers();
    let usersUpdated = false;
    const remainingPersonnelIds = new Set(remainingPersonnel.map(p => p.id));

    users.forEach(u => {
      if (u.personnelId && !remainingPersonnelIds.has(u.personnelId)) {
        u.personnelId = undefined;
        usersUpdated = true;
      }
    });

    if (usersUpdated) {
      localStorage.setItem('system_admin_users', JSON.stringify(users));
    }

    localStorage.setItem(HR_STORAGE_KEY, JSON.stringify(remainingPersonnel));

    try {
      window.dispatchEvent(new Event('hr-personnel-updated'));
      window.dispatchEvent(new Event('users-updated'));
    } catch {}
    requestImmediateSync();

    SystemAdminService.addAuditLog({
      action: 'DELETE_ALL_PERSONNEL',
      details: orgId && orgId !== 'ALL'
        ? `حذف تمامی پرونده‌های پرسنلی سازمان ${orgId} توسط مدیر کل سیستم`
        : 'حذف تمامی پرونده‌های پرسنلی ثبت‌شده در سامانه توسط مدیر کل سیستم',
      source: 'منابع انسانی',
      sourceType: 'HR'
    });

    return true;
  },

  // Link a SystemUser to a Personnel record
  linkUserToPersonnel: (personnelId: string, userId: string): void => {
    const list = HRService.getPersonnelList();
    const target = list.find(p => p.id === personnelId);
    if (target) {
      // Clear userId from any previous personnel that might have held this userId
      list.forEach(p => {
        if (p.userId === userId && p.id !== personnelId) {
          p.userId = undefined;
        }
      });
      target.userId = userId;
      localStorage.setItem(HR_STORAGE_KEY, JSON.stringify(list));
      try {
        window.dispatchEvent(new Event('hr-personnel-updated'));
        window.dispatchEvent(new Event('users-updated'));
      } catch {}
    }
  },

  // Unlink personnel from system user
  unlinkPersonnelByUserId: (userId: string): void => {
    const list = HRService.getPersonnelList();
    let updated = false;
    list.forEach(p => {
      if (p.userId === userId) {
        p.userId = undefined;
        updated = true;
      }
    });
    if (updated) {
      localStorage.setItem(HR_STORAGE_KEY, JSON.stringify(list));
      try {
        window.dispatchEvent(new Event('hr-personnel-updated'));
        window.dispatchEvent(new Event('users-updated'));
      } catch {}
    }
  },

  // Synchronize existing personnel of an organization to a new project
  syncOrgPersonnelToNewProject: (orgId: string, projectId: string): void => {
    if (!orgId || !projectId) return;
    try {
      const data = localStorage.getItem(HR_STORAGE_KEY);
      if (!data) return;
      let list: Personnel[] = JSON.parse(data);
      let changed = false;
      const targetPId = String(projectId).trim();

      list = list.map(p => {
        if (p.orgId === orgId) {
          const currentPids = (p.projectIds && p.projectIds.length > 0)
            ? p.projectIds.map(String)
            : (p.projectId ? [String(p.projectId)] : []);

          if (!currentPids.includes(targetPId)) {
            changed = true;
            return {
              ...p,
              projectId: p.projectId || targetPId,
              projectIds: Array.from(new Set([...currentPids, targetPId]))
            };
          }
        }
        return p;
      });

      if (changed) {
        localStorage.setItem(HR_STORAGE_KEY, JSON.stringify(list));
      }
    } catch (e) {
      console.error('Error syncing personnel to new project in HRService:', e);
    }
  },

  // Authoritative resolver for User / Actor HR Profile, Organization, Job Title & RoleKey (backed by Global Cache State)
  getUserHRProfile: (userOrActor?: any, currentProject?: any): UserHRProfile => {
    if (!userOrActor) {
      return {
        orgId: 'org-3',
        orgType: OrganizationType.CONTRACTOR,
        jobLevel: 'کارشناس',
        jobTitle: 'کارشناس دفتر فنی',
        department: 'دفتر فنی',
        fullName: 'کارشناس پیمانکار',
        roleKey: 'contractor_tech'
      };
    }

    const inputId = userOrActor.id || userOrActor.actorUserId || userOrActor.userId || '';
    const inputUsername = userOrActor.username || userOrActor.actorUsername || '';
    const inputName = userOrActor.fullName || userOrActor.actorName || userOrActor.name || '';
    const inputPersonnelId = userOrActor.personnelId || '';
    const inputOrgId = userOrActor.orgId || userOrActor.actorOrgId || '';
    const inputOrgType = userOrActor.orgType || userOrActor.actorOrgType || '';
    const inputTitle = userOrActor.jobTitle || userOrActor.actorTitle || '';
    const inputLevel = userOrActor.jobLevel || '';
    const inputRoleKey = userOrActor.roleKey || '';
    const projCacheKey = currentProject
      ? `${currentProject.id || ''}|${currentProject.employerOrgId || ''}|${currentProject.consultantOrgId || ''}|${currentProject.contractorOrgId || ''}`
      : '';

    const profileCacheKey = `hr_profile::${inputId}|${inputUsername}|${inputPersonnelId}|${inputName}|${inputOrgId}|${inputOrgType}|${inputTitle}|${inputLevel}|${inputRoleKey}|${projCacheKey}`;

    return GlobalCacheService.getComputed<UserHRProfile>(
      profileCacheKey,
      [HR_STORAGE_KEY, DELETED_PERSONNEL_KEY, 'system_admin_users', 'hamyar_deleted_accounts', 'system_admin_organizations', 'hamyar_projects'],
      () => {
        const norm = (s?: string) => {
          if (!s) return '';
          return s
            .replace(/[\u200C\u200B]/g, ' ')
            .replace(/[ي]/g, 'ی')
            .replace(/[ك]/g, 'ک')
            .replace(/[آأإ]/g, 'ا')
            .replace(/ة/g, 'ه')
            .replace(/الله/g, 'اله')
            .replace(/^(مهندس|دکتر|آقای|خانم|سرکار\s+خانم|استاد)\s+/gi, '')
            .replace(/\s*\([^)]*\)\s*/g, ' ')
            .replace(/\s*-\s*.*$/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
        };

        const inputNormName = norm(inputName);
        const allPersonnel = HRService.getPersonnelList();
        const allUsers = SystemAdminService.getUsers();

    // 1. Search System Users first by exact ID / username so we know linked personnelId & orgId
    let matchedUser: SystemUser | undefined = undefined;
    if (inputId) {
      matchedUser = allUsers.find(u => u.id === inputId);
    }
    if (!matchedUser && inputUsername) {
      matchedUser = allUsers.find(u => u.username && u.username.trim().toLowerCase() === String(inputUsername).trim().toLowerCase());
    }
    if (!matchedUser && inputPersonnelId) {
      matchedUser = allUsers.find(u => u.personnelId === inputPersonnelId);
    }
    if (!matchedUser && inputNormName) {
      if (inputOrgId) {
        matchedUser = allUsers.find(u => u.orgId === inputOrgId && (norm(u.fullName) === inputNormName || norm(u.username) === inputNormName));
      }
      if (!matchedUser) {
        matchedUser = allUsers.find(u => norm(u.fullName) === inputNormName || norm(u.username) === inputNormName);
      }
    }

    // 2. Search HR Personnel Dossier (Highest authority for organization, jobLevel, jobTitle, and signature)
    let matchedPersonnel: Personnel | undefined = undefined;
    const effectivePersonnelId = inputPersonnelId || matchedUser?.personnelId;
    const effectiveUserId = inputId || matchedUser?.id;
    const effectiveUsername = inputUsername || matchedUser?.username;
    const preferredOrgId = inputOrgId || matchedUser?.orgId;

    if (effectivePersonnelId) {
      matchedPersonnel = allPersonnel.find(p => p.id === effectivePersonnelId);
    }
    if (!matchedPersonnel && effectiveUserId) {
      matchedPersonnel = allPersonnel.find(p => p.userId === effectiveUserId || p.id === effectiveUserId);
    }
    if (!matchedPersonnel && effectiveUsername) {
      const cleanCode = String(effectiveUsername).replace(/^user_/i, '').trim();
      matchedPersonnel = allPersonnel.find(
        p => p.personnelCode === effectiveUsername || p.personnelCode === cleanCode || p.id === effectiveUsername
      );
    }
    if (!matchedPersonnel && inputNormName) {
      if (preferredOrgId) {
        matchedPersonnel = allPersonnel.find(p => p.orgId === preferredOrgId && norm(p.fullName) === inputNormName);
      }
      if (!matchedPersonnel) {
        matchedPersonnel = allPersonnel.find(p => norm(p.fullName) === inputNormName);
      }
      if (!matchedPersonnel) {
        const parts = inputNormName.split(' ').filter(p => p.length >= 2);
        if (parts.length >= 2) {
          if (preferredOrgId) {
            matchedPersonnel = allPersonnel.find(p => {
              if (p.orgId !== preferredOrgId) return false;
              const pNorm = norm(p.fullName);
              return parts.every(part => pNorm.includes(part));
            });
          }
          if (!matchedPersonnel) {
            matchedPersonnel = allPersonnel.find(p => {
              const pNorm = norm(p.fullName);
              return parts.every(part => pNorm.includes(part));
            });
          }
        }
      }
    }
    if (!matchedPersonnel && matchedUser?.fullName) {
      const userNorm = norm(matchedUser.fullName);
      matchedPersonnel =
        allPersonnel.find(p => p.orgId === matchedUser!.orgId && norm(p.fullName) === userNorm) ||
        allPersonnel.find(p => norm(p.fullName) === userNorm);
    }

    // If matchedPersonnel was found first and matchedUser was not yet resolved, link back to user
    if (matchedPersonnel && !matchedUser) {
      matchedUser =
        (matchedPersonnel.userId ? allUsers.find(u => u.id === matchedPersonnel!.userId) : undefined) ||
        allUsers.find(u => u.personnelId === matchedPersonnel!.id);
    }

    // 3. Extract identity details (HR Dossier > SystemUser > Passed Object)
    const fullName =
      matchedPersonnel?.fullName ||
      matchedUser?.fullName ||
      inputName ||
      matchedUser?.username ||
      inputUsername ||
      'کارشناس';
    const rawJobLevel = normalizeJobLevel(
      matchedPersonnel?.jobLevel ||
      matchedUser?.jobLevel ||
      userOrActor.jobLevel ||
      ''
    );
    const rawJobTitle = (
      matchedPersonnel?.jobTitle ||
      matchedUser?.jobTitle ||
      userOrActor.jobTitle ||
      userOrActor.actorTitle ||
      rawJobLevel ||
      ''
    ).trim();
    const department = (
      matchedPersonnel?.department ||
      matchedUser?.department ||
      userOrActor.department ||
      ''
    ).trim();

    // 4. Resolve Organization and OrgType
    let orgId = matchedPersonnel?.orgId || matchedUser?.orgId || inputOrgId;
    if (!orgId) {
      const curUser = SystemAdminService.getCurrentUser();
      if (curUser && (curUser.id === inputId || curUser.username === inputUsername || norm(curUser.fullName) === inputNormName)) {
        orgId = curUser.orgId;
      }
    }
    if (!orgId) {
      orgId = sessionStorage.getItem('user_org_id') || localStorage.getItem('user_org_id') || undefined;
    }

    let organization = orgId ? SystemAdminService.getOrganization(orgId) : undefined;
    let orgType: OrganizationType | undefined = undefined;

    // Check explicit project role bindings first if currentProject is provided
    if (currentProject && orgId) {
      if (currentProject.consultantOrgId && String(currentProject.consultantOrgId) === String(orgId)) {
        orgType = OrganizationType.CONSULTANT;
      } else if (currentProject.employerOrgId && String(currentProject.employerOrgId) === String(orgId)) {
        orgType = OrganizationType.EMPLOYER;
      } else if (currentProject.contractorOrgId && String(currentProject.contractorOrgId) === String(orgId)) {
        orgType = OrganizationType.CONTRACTOR;
      }
    }

    if (!orgType) {
      orgType = organization?.type || (inputOrgType as OrganizationType);
    }

    if (!orgType && orgId) {
      if (orgId === 'org-1') orgType = OrganizationType.EMPLOYER;
      else if (orgId === 'org-2') orgType = OrganizationType.CONSULTANT;
      else if (orgId === 'org-3') orgType = OrganizationType.CONTRACTOR;
    }

    if (!orgType && organization?.name) {
      const orgNameLower = organization.name.toLowerCase();
      if (currentProject?.consultantName && norm(organization.name) === norm(currentProject.consultantName)) {
        orgType = OrganizationType.CONSULTANT;
      } else if (currentProject?.employerName && norm(organization.name) === norm(currentProject.employerName)) {
        orgType = OrganizationType.EMPLOYER;
      } else if (currentProject?.contractorName && norm(organization.name) === norm(currentProject.contractorName)) {
        orgType = OrganizationType.CONTRACTOR;
      } else if (orgNameLower.includes('مشاور') || orgNameLower.includes('نظارت')) {
        orgType = OrganizationType.CONSULTANT;
      } else if (orgNameLower.includes('کارفرما') || orgNameLower.includes('مدیریت و برنامه‌ریزی') || orgNameLower.includes('دستگاه اجرایی')) {
        orgType = OrganizationType.EMPLOYER;
      } else if (orgNameLower.includes('پیمانکار') || orgNameLower.includes('ساختمان') || orgNameLower.includes('سازه') || orgNameLower.includes('نوین ساخت')) {
        orgType = OrganizationType.CONTRACTOR;
      }
    }

    if (!orgType && orgId) {
      try {
        const prjs = GlobalCacheService.getParsed<any[]>('hamyar_projects', []);
        if (Array.isArray(prjs) && prjs.length > 0) {
          if (prjs.some((p: any) => String(p.consultantOrgId) === String(orgId))) {
            orgType = OrganizationType.CONSULTANT;
          } else if (prjs.some((p: any) => String(p.employerOrgId) === String(orgId))) {
            orgType = OrganizationType.EMPLOYER;
          } else if (prjs.some((p: any) => String(p.contractorOrgId) === String(orgId))) {
            orgType = OrganizationType.CONTRACTOR;
          }
        }
      } catch (e) {}
    }

    if (!orgType) {
      const fullText = (fullName + ' ' + rawJobTitle + ' ' + department + ' ' + (userOrActor.actorTitle || '')).toLowerCase();
      if (fullText.includes('مشاور') || fullText.includes('دستگاه نظارت') || fullText.includes('مهندسین مشاور') || fullText.includes('ناظر')) {
        orgType = OrganizationType.CONSULTANT;
      } else if (fullText.includes('کارفرما') || fullText.includes('دستگاه اجرایی') || fullText.includes('مدیریت و برنامه‌ریزی')) {
        orgType = OrganizationType.EMPLOYER;
      } else if (fullText.includes('پیمانکار') || fullText.includes('مجری') || fullText.includes('کارگاه') || fullText.includes('نوین ساخت')) {
        orgType = OrganizationType.CONTRACTOR;
      } else {
        orgType = OrganizationType.CONTRACTOR;
      }
    }

    if (!orgId) {
      if (orgType === OrganizationType.CONTRACTOR) orgId = 'org-3';
      else if (orgType === OrganizationType.CONSULTANT) orgId = 'org-2';
      else if (orgType === OrganizationType.EMPLOYER) orgId = 'org-1';
      else orgId = 'org-3';
      organization = SystemAdminService.getOrganization(orgId);
    }

    // 5. Photo & Signature resolution
    const fallbackPhotoFromHR = allPersonnel.find(p =>
      Boolean(p.photo) && (
        (effectivePersonnelId && p.id === effectivePersonnelId) ||
        (effectiveUserId && p.userId === effectiveUserId) ||
        (effectiveUsername && (p.personnelCode === effectiveUsername || p.personnelCode === String(effectiveUsername).replace(/^user_/i, '').trim())) ||
        (inputNormName && norm(p.fullName) === inputNormName)
      )
    )?.photo;
    const photo = matchedPersonnel?.photo || matchedUser?.avatar || userOrActor.avatar || userOrActor.photo || fallbackPhotoFromHR;
    let signature = matchedPersonnel?.signature || matchedUser?.signature || userOrActor.signature;
    if (!signature) {
      signature = HRService.getUserSignature({ id: effectiveUserId, fullName, username: effectiveUsername });
    }

    // 6. Strict RoleKey Determination based on OrgType and Job Level / Job Title
    // Priority:
    //   1) Explicit HR jobLevel ('کارشناس'/'کارشناس ارشد'/'تکنسین' vs 'سرپرست واحد' vs 'سرپرست کارگاه'/'مدیر پروژه'/'مدیر ارشد سازمان')
    //   2) Explicit jobTitle / actorTitle keywords
    //   3) SystemUser role ('ORG_ADMIN' / 'ORG_MANAGER' / 'SYSTEM_ADMIN') ONLY when jobLevel and jobTitle are not explicitly set
    const levelClean = rawJobLevel;
    const titleAndLevel = (rawJobTitle + ' ' + rawJobLevel + ' ' + (userOrActor.actorTitle || '')).toLowerCase();
    const userRoleUpper = (matchedUser?.role || userOrActor.role || '').toUpperCase();

    const isExplicitTechLevel =
      levelClean === 'کارشناس' ||
      levelClean === 'کارشناس ارشد' ||
      levelClean === 'تکنسین';

    const isExplicitUnitHeadLevel =
      levelClean === 'سرپرست واحد';

    const isExplicitSiteOrPmLevel =
      levelClean === 'سرپرست کارگاه' ||
      levelClean === 'سرپرست کارگاه (مسئول پروژه)' ||
      levelClean === 'مدیر پروژه' ||
      levelClean === 'مدیر ارشد سازمان';

    const hasUnitHeadKeywords =
      titleAndLevel.includes('سرپرست واحد') ||
      titleAndLevel.includes('سرپرست دفتر') ||
      titleAndLevel.includes('رئیس واحد') ||
      titleAndLevel.includes('رئیس دفتر') ||
      titleAndLevel.includes('مدیر دفتر') ||
      titleAndLevel.includes('مسئول دفتر فنی') ||
      titleAndLevel.includes('سرپرست گروه') ||
      titleAndLevel.includes('رئیس گروه') ||
      titleAndLevel.includes('مدیر واحد') ||
      titleAndLevel.includes('مدیر گروه') ||
      titleAndLevel.includes('رئیس اداره');

    const hasSiteOrPmKeywords =
      titleAndLevel.includes('سرپرست کارگاه') ||
      titleAndLevel.includes('مدیر پروژه') ||
      titleAndLevel.includes('مدیر ارشد') ||
      titleAndLevel.includes('رئیس کارگاه') ||
      titleAndLevel.includes('مدیر کارگاه') ||
      titleAndLevel.includes('مدیر طرح') ||
      titleAndLevel.includes('رئیس دستگاه نظارت') ||
      titleAndLevel.includes('سرپرست عالی نظارت') ||
      titleAndLevel.includes('مدیر نظارت') ||
      (titleAndLevel.includes('سرپرست نظارت') && !titleAndLevel.includes('سرپرست واحد')) ||
      titleAndLevel.includes('نماینده کارفرما') ||
      titleAndLevel.includes('نماینده مجاز') ||
      titleAndLevel.includes('مجری طرح');

    const isFallbackManagerRole =
      !isExplicitTechLevel &&
      !isExplicitUnitHeadLevel &&
      !hasUnitHeadKeywords &&
      (userRoleUpper === 'ORG_ADMIN' || userRoleUpper === 'ORG_MANAGER' || userRoleUpper === 'SYSTEM_ADMIN');

    let tier: 'TECH' | 'HEAD' | 'SITE_PM' = 'TECH';
    if (isExplicitSiteOrPmLevel) {
      tier = 'SITE_PM';
    } else if (isExplicitUnitHeadLevel) {
      tier = 'HEAD';
    } else if (isExplicitTechLevel) {
      tier = 'TECH';
    } else if (hasUnitHeadKeywords) {
      tier = 'HEAD';
    } else if (hasSiteOrPmKeywords || isFallbackManagerRole) {
      tier = 'SITE_PM';
    } else if (userOrActor.roleKey && typeof userOrActor.roleKey === 'string') {
      const rk = userOrActor.roleKey;
      if (rk.endsWith('_head') || rk === 'permit_head') tier = 'HEAD';
      else if (rk === 'contractor_site' || rk === 'permit_site' || rk === 'consultant' || rk === 'consultant_site' || rk === 'permit_consultant' || rk === 'employer' || rk === 'employer_site') tier = 'SITE_PM';
      else tier = 'TECH';
    }

    let roleKey = 'contractor_tech';
    if (orgType === OrganizationType.CONTRACTOR) {
      roleKey = tier === 'SITE_PM' ? 'contractor_site' : tier === 'HEAD' ? 'contractor_head' : 'contractor_tech';
    } else if (orgType === OrganizationType.CONSULTANT) {
      roleKey = tier === 'SITE_PM' ? 'consultant' : tier === 'HEAD' ? 'consultant_head' : 'consultant_tech';
    } else if (orgType === OrganizationType.EMPLOYER) {
      roleKey = tier === 'SITE_PM' ? 'employer' : tier === 'HEAD' ? 'employer_head' : 'employer_tech';
    }

    const defaultTitleByRoleKey: Record<string, string> = {
      contractor_tech: 'کارشناس دفتر فنی پیمانکار',
      contractor_head: 'سرپرست واحد فنی پیمانکار',
      contractor_site: 'سرپرست کارگاه / مدیر پروژه پیمانکار',
      consultant_tech: 'کارشناس / ناظر مقیم مشاور',
      consultant_head: 'سرپرست واحد نظارت مشاور',
      consultant: 'سرپرست نظارت / مدیر پروژه مشاور',
      employer_tech: 'کارشناس بررسی‌کننده کارفرما',
      employer_head: 'سرپرست واحد فنی کارفرما',
      employer: 'مدیر طرح / نماینده کارفرما',
    };

    const resolvedJobLevel =
      rawJobLevel ||
      (tier === 'SITE_PM' ? 'مدیر پروژه / سرپرست کارگاه' : tier === 'HEAD' ? 'سرپرست واحد' : 'کارشناس');
    const resolvedJobTitle =
      rawJobTitle || defaultTitleByRoleKey[roleKey] || resolvedJobLevel;

        return {
          personnel: matchedPersonnel,
          systemUser: matchedUser,
          orgId,
          orgType,
          organization,
          jobLevel: resolvedJobLevel,
          jobTitle: resolvedJobTitle,
          department: department || 'دفتر فنی و مهندسی',
          fullName,
          photo,
          signature,
          roleKey
        };
      },
      ['current_username', 'user_org_id']
    );
  },

  // Authoritative 1-to-1 matcher for whether a workflow event belongs to a specific signature box (one of the 9 boxes)
  matchWorkflowEventToRole: (e: any, targetRoleKey: string, currentProject?: any): boolean => {
    if (!e || !targetRoleKey) return false;

    const nonSigningActions = [
      'REJECT',
      'RETURN_TO_CONTRACTOR',
      'RETURN_TO_CONSULTANT',
      'EDIT',
      'MODIFY',
      'UNFREEZE_BY_VARIATION',
    ];
    if (nonSigningActions.includes(e.action)) return false;
    if (e.action === 'REASSIGN' && !e.signature) return false;

    const normalizeSlotRoleKey = (rk?: string): string => {
      if (!rk) return '';
      if (rk === 'permit_expert' || rk === 'reporter') return 'contractor_tech';
      if (rk === 'permit_head') return 'contractor_head';
      if (rk === 'permit_site' || rk === 'contractor_manager') return 'contractor_site';
      if (rk === 'permit_consultant' || rk === 'consultant_site') return 'consultant';
      if (rk === 'employer_site') return 'employer';
      return rk;
    };

    const normalizedTarget = normalizeSlotRoleKey(targetRoleKey);

    const profile = HRService.getUserHRProfile({
      id: e.actorUserId,
      username: e.actorName,
      fullName: e.actorName,
      actorName: e.actorName,
      actorTitle: e.actorTitle,
      actorOrgId: e.actorOrgId,
      actorOrgType: e.actorOrgType,
      roleKey: e.roleKey
    }, currentProject);

    const actorOrgType = profile.orgType;
    const isConsultantOrg =
      actorOrgType === OrganizationType.CONSULTANT ||
      (currentProject?.consultantOrgId && String(profile.orgId) === String(currentProject.consultantOrgId));
    const isEmployerOrg =
      actorOrgType === OrganizationType.EMPLOYER ||
      (currentProject?.employerOrgId && String(profile.orgId) === String(currentProject.employerOrgId));
    const isContractorOrg = !isConsultantOrg && !isEmployerOrg;

    // 1. Strict Organization Discipline: An actor from one organization CANNOT occupy another organization's box
    if (normalizedTarget.startsWith('consultant')) {
      if (!isConsultantOrg) return false;
    } else if (normalizedTarget.startsWith('employer')) {
      if (!isEmployerOrg) return false;
    } else if (normalizedTarget.startsWith('contractor')) {
      if (!isContractorOrg) return false;
    }

    // 2. Strict Role / Position Discipline:
    // If the actor has a resolved HR dossier or SystemUser account, their authoritative roleKey from HR/Users
    // uniquely determines which of the 3 boxes in their organization they belong to.
    if (profile.personnel || profile.systemUser) {
      return profile.roleKey === normalizedTarget;
    }

    // 3. If the event explicitly recorded a valid roleKey within the same organization, honor it
    const normalizedEventRole = normalizeSlotRoleKey(e.roleKey);
    if (normalizedEventRole) {
      return normalizedEventRole === normalizedTarget;
    }

    // 4. Otherwise rely on the profile roleKey derived from actorTitle / jobLevel + organization
    return profile.roleKey === normalizedTarget;
  }
};
