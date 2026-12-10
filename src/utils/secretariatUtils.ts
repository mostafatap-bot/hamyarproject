import { OfficialLetter, LetterScope, WorkflowStatus } from '../../types';
import { OrganizationType, SystemUser } from '../../systemAdminTypes';

/**
 * Convert Persian/Arabic numerals to standard English numerals
 */
export const toEnglishDigits = (str: string): string => {
  if (!str) return '';
  return str
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
};

/**
 * Get current Shamsi year in English digits (e.g. "1403")
 */
export const getCurrentShamsiYearCode = (): string => {
  try {
    const todayFa = new Date().toLocaleDateString('fa-IR');
    const yearPart = toEnglishDigits(todayFa.split('/')[0] || '1403');
    return /^\d{4}$/.test(yearPart) ? yearPart : '1403';
  } catch {
    return '1403';
  }
};

/**
 * Generate a sequential, non-random Official Letter Number
 * Format: YYYY/ORG-SCOPE/SEQ (e.g. 1403/C-EXT/104)
 */
export const generateNextSequentialLetterNumber = (
  existingLetters: OfficialLetter[],
  scope: LetterScope = 'INTERNAL',
  orgType?: OrganizationType | string
): string => {
  const year = getCurrentShamsiYearCode();
  const orgCode =
    orgType === 'EMPLOYER'
      ? 'EMP'
      : orgType === 'CONSULTANT'
      ? 'CNS'
      : orgType === 'CONTRACTOR'
      ? 'CNT'
      : 'PRJ';
  const scopeCode = scope === 'EXTERNAL' ? 'EXT' : 'INT';

  let maxSeq = 100;
  for (const letter of existingLetters) {
    const rawNum = toEnglishDigits(letter.letterNumber || '');
    const match = rawNum.match(/(\d+)\s*$/);
    if (match) {
      const val = parseInt(match[1], 10);
      if (!isNaN(val) && val >= 100 && val < 999999 && val > maxSeq) {
        maxSeq = val;
      }
    }
  }

  return `${year}/${orgCode}-${scopeCode}/${maxSeq + 1}`;
};

/**
 * Generate the next sequential Secretariat Indicator Number (شماره ثبت دفتر اندیکاتور)
 * Format: YYYY-IND-XXXX (e.g. 1403-IND-1001)
 */
export const generateNextIndicatorNumber = (
  existingLetters: OfficialLetter[],
  prefix: 'IND' | 'IN' = 'IND'
): string => {
  const year = getCurrentShamsiYearCode();
  let maxSeq = 1000;

  for (const letter of existingLetters) {
    const candidates = [letter.indicatorNumber, letter.incomingIndicatorNumber].filter(Boolean) as string[];
    for (const c of candidates) {
      const normalized = toEnglishDigits(c);
      const match = normalized.match(/(\d+)\s*$/);
      if (match) {
        const val = parseInt(match[1], 10);
        if (!isNaN(val) && val >= 1000 && val < 999999 && val > maxSeq) {
          maxSeq = val;
        }
      }
    }
  }

  return `${year}-${prefix}-${maxSeq + 1}`;
};

/**
 * Check whether a letter is officially registered in the Secretariat Indicator Ledger
 * (Draft letters that have not been submitted/registered do not belong in the formal Indicator Ledger)
 */
export const isLetterRegisteredInSecretariat = (letter: OfficialLetter): boolean => {
  if (!letter) return false;
  if (letter.status !== WorkflowStatus.DRAFT) return true;
  return Boolean(letter.indicatorNumber && letter.indicatorNumber.trim() !== '');
};

/**
 * Parse Shamsi YYYY/MM/DD or timestamp to compute elapsed days accurately for SLA tracking
 */
export const calculateLetterElapsedDays = (letter: OfficialLetter): number => {
  if (letter.registeredAt && letter.registeredAt > 0) {
    return Math.max(1, Math.floor((Date.now() - letter.registeredAt) / (1000 * 60 * 60 * 24)));
  }
  const firstEventTs = letter.workflowHistory?.[0]?.timestamp;
  if (firstEventTs && firstEventTs > 0) {
    return Math.max(1, Math.floor((Date.now() - firstEventTs) / (1000 * 60 * 60 * 24)));
  }
  return 1;
};

/**
 * Check whether a user has direct official signing & external issuance authority
 * (Project Manager, Workshop Manager, Org Manager/Admin, or System Admin)
 */
export const isAuthorizedLetterSignatory = (user: SystemUser | null | undefined): boolean => {
  if (!user) return false;
  if (user.role === 'SYSTEM_ADMIN' || user.role === 'ORG_ADMIN' || user.role === 'ORG_MANAGER') {
    return true;
  }
  const title = (user.jobTitle || '').trim();
  const level = (user.jobLevel || '').trim();
  return (
    title.includes('مدیر پروژه') ||
    level.includes('مدیر پروژه') ||
    title.includes('سرپرست کارگاه') ||
    level.includes('سرپرست کارگاه') ||
    title.includes('مدیر طرح') ||
    title.includes('سرپرست نظارت') ||
    title.includes('مدیر عامل') ||
    user.username === 'c-pm' ||
    user.username === 'cs-pm' ||
    user.username === 'e-pm'
  );
};

/**
 * Return the list of signatory managers (Workshop Manager / Project Manager) in a given organization
 * for routing expert drafts for official signature.
 */
export const getOrganizationSignatoryManagers = (
  orgId: string | undefined,
  allUsers: SystemUser[],
  excludeUserId?: string
): SystemUser[] => {
  if (!orgId) return [];
  const orgMembers = allUsers.filter(
    (u) => u.orgId === orgId && u.isActive !== false && u.id !== excludeUserId
  );
  const managers = orgMembers.filter((u) => isAuthorizedLetterSignatory(u));
  return managers.length > 0 ? managers : orgMembers;
};
