import { Project } from '../types';

export type CanonicalContractType = 'UNIT_PRICE' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS';

export interface ContractOperationalState {
  isArchived: boolean;
  isPendingApproval: boolean;
  isRejected: boolean;
  isBlockedForOperations: boolean;
  isReadOnly: boolean;
  badgeLabel: string;
  headline: string;
  description: string;
}

/**
 * Normalizes any persisted or UI contract type string into one of the 4 canonical patterns.
 */
export const normalizeContractType = (raw?: string | null): CanonicalContractType => {
  const val = String(raw || '').trim();
  const upper = val.toUpperCase();
  if (upper === 'CBS' || upper === 'EPC' || val.includes('ساختار شکست') || val.includes('طرح و ساخت')) {
    return 'CBS';
  }
  if (upper === 'LUMP_SUM' || val.includes('سرجمع') || val.includes('مقطوع')) {
    return 'LUMP_SUM';
  }
  if (upper === 'COST_PLUS' || val.includes('مدیریت پیمان') || val.includes('امانی') || val.includes('کارمزد')) {
    return 'COST_PLUS';
  }
  return 'UNIT_PRICE';
};

export const getContractOperationalState = (
  project?: Partial<Project> | null
): ContractOperationalState => {
  if (!project) {
    return {
      isArchived: false,
      isPendingApproval: false,
      isRejected: false,
      isBlockedForOperations: false,
      isReadOnly: false,
      badgeLabel: '',
      headline: '',
      description: '',
    };
  }

  const isArchived = project.status === 'ARCHIVED';
  const isPendingApproval = project.approvalStatus === 'PENDING_APPROVAL';
  const isRejected = project.approvalStatus === 'REJECTED';

  if (isPendingApproval) {
    return {
      isArchived,
      isPendingApproval: true,
      isRejected: false,
      isBlockedForOperations: true,
      isReadOnly: true,
      badgeLabel: 'در انتظار تأیید مدیر کل',
      headline: 'این قرارداد هنوز تأیید نهایی و ابلاغ شروع نشده است',
      description:
        'تا زمان بررسی و تأیید نهایی مدیر کل سیستم در کارتابل حاکمیت قراردادها، ثبت عملیات، صورت‌جلسه، صورت‌وضعیت، برنامه زمان‌بندی و سایر اسناد اجرایی روی این قرارداد قفل می‌باشد.',
    };
  }

  if (isRejected) {
    return {
      isArchived,
      isPendingApproval: false,
      isRejected: true,
      isBlockedForOperations: true,
      isReadOnly: true,
      badgeLabel: 'رد شده توسط مدیر کل',
      headline: 'شروع عملیات این قرارداد توسط مدیر کل سیستم رد شده است',
      description: project.rejectionReason
        ? `دلیل رد مدیر کل: «${project.rejectionReason}». لطفاً در بخش مدیریت قراردادها پیش‌نویس قرارداد را اصلاح و مجدداً جهت تأیید ارسال نمایید.`
        : 'برای شروع عملیات، ابتدا پیش‌نویس این قرارداد باید در بخش مدیریت قراردادها اصلاح و توسط مدیر کل تأیید نهایی شود.',
    };
  }

  if (isArchived) {
    return {
      isArchived: true,
      isPendingApproval: false,
      isRejected: false,
      isBlockedForOperations: false,
      isReadOnly: true,
      badgeLabel: 'بایگانی (فقط‌خواندنی)',
      headline: 'حالت آرشیو و فقط‌خواندنی (Read-Only)',
      description:
        'این قرارداد بایگانی شده است. مشاهده سوابق، فیلترها، گزارش‌ها و چاپ استاندارد مجاز است، اما ثبت، ویرایش، حذف یا تأیید اسناد جدید مسدود می‌باشد.',
    };
  }

  return {
    isArchived: false,
    isPendingApproval: false,
    isRejected: false,
    isBlockedForOperations: false,
    isReadOnly: false,
    badgeLabel: '',
    headline: '',
    description: '',
  };
};

export const loadStoredContracts = (): Project[] => {
  try {
    const raw = localStorage.getItem('hamyar_projects');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const getSelectedContractFromStorage = (): Project | null => {
  const projects = loadStoredContracts();
  if (projects.length === 0) return null;
  const selectedId = String(localStorage.getItem('hamyar_selected_project_id') || '').trim();
  if (selectedId) {
    const exact = projects.find((p) => String(p.id).trim() === selectedId);
    if (exact) return exact;
  }
  const firstActiveApproved = projects.find((p) => {
    const st = getContractOperationalState(p);
    return !st.isBlockedForOperations && !st.isArchived;
  });
  if (firstActiveApproved) return firstActiveApproved;
  const firstApproved = projects.find((p) => !getContractOperationalState(p).isBlockedForOperations);
  return firstApproved || projects[0] || null;
};

export const selectContractGlobally = (projectId: string) => {
  const pid = String(projectId || '').trim();
  if (!pid) return;
  try {
    localStorage.setItem('hamyar_selected_project_id', pid);
    localStorage.setItem('hamyar_active_project_id', pid);
  } catch {}
  window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: pid } }));
};
